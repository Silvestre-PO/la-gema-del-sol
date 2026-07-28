import type { GameState, NpcState } from '@shared/types/game-state';
import type { NpcActionType, NpcId } from '@shared/types/npc-action';

import { MARIN_MESSAGE_LIMIT, type RefusalTrigger } from './action-executor';
import { isNpcTerminated } from './action-validator';

/**
 * Limites de interaccion por NPC y tope de mensajes por Sesion (Requisitos 11.1, 11.2,
 * 11.3, 11.5, 22.6, 22.7).
 *
 * Funciones puras, sin E/S. Las tres comprobaciones estan pensadas para ejecutarse
 * ANTES de construir el prompt e invocar a Bedrock, de modo que una peticion bloqueada,
 * limitada o topada cuesta CERO inferencia (Property 23). El orden en `handle-message`
 * es: `isBlocked` -> `checkSessionCap` -> `checkNpcLimit` -> prompt -> Bedrock.
 *
 * CONTADORES (Requisito 10.6): este modulo solo LEE `npcState.messageCount` y
 * `activeRiddle.failedAttempts`; incrementarlos es responsabilidad de `handle-message`,
 * que ademas NO incrementa `messageCount` en las respuestas de fallback. Asi un fallback
 * nunca consume paciencia del NPC ni cupo de la Sesion.
 *
 * SEMANTICA DEL CONTADOR: `messageCount` es el numero de mensajes del jugador YA
 * procesados por ese NPC. Por eso el limite se evalua como `>=`: con `messageCount === 10`
 * Marin ya "alcanzo 10 mensajes" y la peticion entrante se fuerza sin inferencia. El
 * mensaje numero 10 si recibe respuesta real del Motor_IA, que es lo que hace posible la
 * instruccion de "perder la paciencia" de los mensajes 9-10 (Requisito 11.4).
 */

/** Limite de Marin (10). Se REEXPORTA desde `action-executor` en lugar de redefinir el
 * literal: el ejecutor deriva de ese mismo umbral el disparador `message_limit` de
 * `refuse_sale` y ambos modulos jamas deben discrepar (Requisitos 11.1, 11.6). */
export { MARIN_MESSAGE_LIMIT };

/** Limite de mensajes de Aldor antes de forzar `attack_player` (Requisito 11.2). */
export const ALDOR_MESSAGE_LIMIT = 8;

/** Intentos fallidos del acertijo antes de forzar el `refuse` de Kaelen (Requisito 11.3). */
export const KAELEN_FAILED_ATTEMPTS_LIMIT = 3;

/**
 * Umbral por NPC, unica fuente para el tope de Sesion y para el "N/limite" que muestra
 * el prompt-builder. El de Kaelen cuenta intentos fallidos, no mensajes.
 */
export const NPC_LIMITS: Record<NpcId, number> = {
  marin: MARIN_MESSAGE_LIMIT,
  aldor: ALDOR_MESSAGE_LIMIT,
  kaelen: KAELEN_FAILED_ATTEMPTS_LIMIT,
};

/** Tope de mensajes por Sesion: 21 = 10 + 8 + 3 (Requisitos 22.6, 22.7). */
export const SESSION_MESSAGE_CAP =
  MARIN_MESSAGE_LIMIT + ALDOR_MESSAGE_LIMIT + KAELEN_FAILED_ATTEMPTS_LIMIT;

/**
 * Resultado de `checkNpcLimit`. La rama `limited: true` siempre trae `forcedAction`, y
 * cuando esa accion es el `refuse_sale` de Marin trae tambien `refusalTrigger`, que vale
 * SIEMPRE `'message_limit'`: un `refuse_sale` forzado aqui no puede venir de confianza
 * baja. `handle-message` pasa ese valor tal cual en el `ExecutionContext`, y asi el
 * ejecutor marca `terminated = true` sin tener que re-derivar nada (Requisito 11.8).
 *
 * Los `?: undefined` de la rama negativa permiten leer `result.forcedAction` sin estrechar
 * el tipo, manteniendo el estrechamiento disponible para quien lo quiera.
 */
export type NpcLimitCheck =
  | { limited: false; forcedAction?: undefined; refusalTrigger?: undefined }
  | { limited: true; forcedAction: NpcActionType; refusalTrigger?: RefusalTrigger };

/** Resultado de `checkSessionCap`. `total` se registra en el log estructurado. */
export interface SessionCapCheck {
  capped: boolean;
  total: number;
}

/**
 * Contexto de resolucion que NO vive en `NpcState`.
 *
 * Por que se ensancha la firma: la resolucion de Marin si esta en su propio estado
 * (`hasSold`, que el ejecutor pone a true tanto en `sell_item` como en `give_free`), pero
 * la de Aldor es `gateOpen`, que es global. `gateOpen` solo lo puede activar `open_gate` o
 * `accept_bribe`, asi que leerlo equivale exactamente a "ya ejecuto una de las dos".
 * Deducirlo del `NpcState` de Aldor seria imposible y forzar `attack_player` a un jugador
 * que ya cruzo el porton seria un fallo grave, de modo que se pide el estado global.
 * `GameState` satisface estructuralmente este tipo: el llamador pasa el `gameState` a secas.
 */
export type ResolutionContext = Pick<GameState, 'gateOpen'>;

/**
 * NPC bloqueado: no habla y el Panel_Dialogo no llega a abrirse (Requisito 11.5).
 * Delega en `action-validator.isNpcTerminated`, que es la unica definicion del criterio
 * `terminated === true`. Se comprueba antes de todo lo demas.
 */
export { isNpcTerminated as isBlocked };

/**
 * Fuerza la Accion_Terminal cuando el NPC alcanzo su limite sin resolucion previa,
 * ignorando cualquier accion que el Motor_IA hubiera generado (Property 6).
 */
export function checkNpcLimit(
  npcId: NpcId,
  npcState: NpcState,
  context: ResolutionContext,
): NpcLimitCheck {
  switch (npcId) {
    // Marin: 10 mensajes sin `sell_item` ni `give_free`. Ambas acciones dejan
    // `hasSold = true`, asi que ese unico flag cubre las dos resoluciones (Requisito 11.1).
    case 'marin':
      if (npcState.hasSold === true) return NOT_LIMITED;
      if (npcState.messageCount < MARIN_MESSAGE_LIMIT) return NOT_LIMITED;
      return { limited: true, forcedAction: 'refuse_sale', refusalTrigger: 'message_limit' };

    // Aldor: 8 mensajes sin `open_gate` ni `accept_bribe`; el porton abierto es la huella
    // de ambas (Requisito 11.2). El ataque acaba la partida, no admite disparador.
    case 'aldor':
      if (context.gateOpen) return NOT_LIMITED;
      if (npcState.messageCount < ALDOR_MESSAGE_LIMIT) return NOT_LIMITED;
      return { limited: true, forcedAction: 'attack_player' };

    // Kaelen: 3 intentos fallidos del acertijo activo. Un acertijo ya resuelto nunca
    // fuerza el rechazo, aunque hubiera fallos previos (Requisitos 11.3, 16.2).
    case 'kaelen': {
      const riddle = npcState.activeRiddle;
      if (riddle === undefined || riddle.resolved) return NOT_LIMITED;
      if (riddle.failedAttempts < KAELEN_FAILED_ATTEMPTS_LIMIT) return NOT_LIMITED;
      return { limited: true, forcedAction: 'refuse' };
    }

    default:
      return NOT_LIMITED;
  }
}

/**
 * Tope de la Sesion: suma de los tres contadores por NPC (Requisitos 22.6, 22.7).
 * Se usan los contadores del Estado_Juego y no `stats.totalMessages`, que es una
 * estadistica de presentacion. Al llegar a 21 la peticion se rechaza con 429 sin
 * invocar al Motor_IA (Property 23).
 */
export function checkSessionCap(gameState: GameState): SessionCapCheck {
  const total = NPC_IDS.reduce((sum, npcId) => sum + messageCountOf(gameState, npcId), 0);

  return { capped: total >= SESSION_MESSAGE_CAP, total };
}

const NPC_IDS: readonly NpcId[] = ['marin', 'aldor', 'kaelen'];

const NOT_LIMITED: NpcLimitCheck = { limited: false };

/** Un NPC ausente del estado cuenta como 0 mensajes, nunca como NaN. */
function messageCountOf(gameState: GameState, npcId: NpcId): number {
  const count = gameState.npcs[npcId]?.messageCount;

  return typeof count === 'number' && Number.isFinite(count) && count > 0 ? count : 0;
}
