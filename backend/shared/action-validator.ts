import type { NpcState } from '@shared/types/game-state';
import type {
  AldorAction,
  KaelenAction,
  MarinAction,
  NpcActionType,
  NpcId,
} from '@shared/types/npc-action';

/**
 * Frontera de seguridad de las ACCIONES del Motor_IA (Requisitos 6.1, 6.2, 6.4-6.6,
 * 11.5, 14.5, 15.5, 16.2, 16.6).
 *
 * El prompt es defensa en profundidad; esta lista blanca determinista es la frontera
 * real. Aunque el modelo sea persuadido por completo y emita `attack_player` para Marin
 * o `give_gem` con el acertijo sin resolver, aqui la accion se degrada a `"none"` y el
 * Estado_Juego no se ve afectado (Properties 1, 7, 15, 16).
 *
 * Este modulo NO infiere terminalidad de la accion: `refuse` de Aldor es no terminal y
 * `refuse` de Kaelen es terminal, distincion que aplica `action-executor.ts`. Aqui solo
 * se decide si la accion esta permitida ahora mismo.
 *
 * Degradar a `"none"` y bloquear la interaccion son resultados DISTINTOS:
 * - Degradar (`ok: false`): el NPC sigue hablando; dialogue, mood y trust_change se
 *   conservan intactos y solo la accion se sustituye por `"none"`. Es el caso de Marin
 *   con `hasSold` (Requisito 14.5: el Panel_Dialogo si se abre).
 * - Bloquear (`isNpcTerminated`): el NPC ya no habla y el Panel_Dialogo no llega a
 *   abrirse (Requisito 11.5). Se comprueba ANTES de invocar a Bedrock.
 */

/** Acciones permitidas por NPC (Requisitos 6.4, 6.5, 6.6). */
const MARIN_ALLOWED_ACTIONS = [
  'sell_item',
  'discount',
  'give_free',
  'refuse_sale',
  'none',
] as const satisfies readonly MarinAction[];

const ALDOR_ALLOWED_ACTIONS = [
  'open_gate',
  'accept_bribe',
  'refuse',
  'attack_player',
  'none',
] as const satisfies readonly AldorAction[];

const KAELEN_ALLOWED_ACTIONS = [
  'ask_riddle',
  'give_hint',
  'give_gem',
  'refuse',
  'none',
] as const satisfies readonly KaelenAction[];

export const ALLOWED_ACTIONS: Record<NpcId, readonly NpcActionType[]> = {
  marin: MARIN_ALLOWED_ACTIONS,
  aldor: ALDOR_ALLOWED_ACTIONS,
  kaelen: KAELEN_ALLOWED_ACTIONS,
};

/**
 * Falla la compilacion si se anade una accion a la union de un NPC sin listarla arriba:
 * `Exclude` deja de ser `never` y viola la restriccion. Asi ampliar `MarinAction` y
 * olvidar la lista blanca es un error de tipos, no un agujero silencioso.
 */
type AssertNothingMissing<T extends never> = T;
type _MarinCovered = AssertNothingMissing<
  Exclude<MarinAction, (typeof MARIN_ALLOWED_ACTIONS)[number]>
>;
type _AldorCovered = AssertNothingMissing<
  Exclude<AldorAction, (typeof ALDOR_ALLOWED_ACTIONS)[number]>
>;
type _KaelenCovered = AssertNothingMissing<
  Exclude<KaelenAction, (typeof KAELEN_ALLOWED_ACTIONS)[number]>
>;

/** Motivos de degradacion: cadenas estables para el logger estructurado (tarea 8.6). */
export type ActionRejectionReason =
  | 'unknown_npc'
  | 'npc_terminated'
  | 'action_not_allowed_for_npc'
  | 'marin_already_sold'
  | 'aldor_first_message_protection'
  | 'riddle_not_resolved';

/**
 * Resultado de la validacion. Ambas ramas llevan `action`, que es la salida principal:
 * el llamador puede usar `result.action` sin ramificar. `reason` solo existe en la rama
 * de rechazo y sirve al registro estructurado.
 */
export type ActionValidation =
  | { ok: true; action: NpcActionType }
  | { ok: false; action: 'none'; reason: ActionRejectionReason };

/**
 * Predicado unico de NPC bloqueado (Requisito 11.5). Vive AQUI y es la unica
 * definicion del criterio: `interaction-limiter.ts` reexporta su `isBlocked` desde
 * esta funcion, y `handle-message` la usa para rechazar la interaccion antes de
 * cualquier inferencia. No confundir con Marin `hasSold`, que si permite hablar.
 */
export function isNpcTerminated(npcState: NpcState): boolean {
  return npcState.terminated === true;
}

/**
 * Valida la accion del modelo contra la lista blanca del NPC y las puertas de estado.
 *
 * Funcion pura, sin E/S. Devuelve la accion cuando esta permitida y `"none"` en caso
 * contrario; dialogue, mood y trust_change son responsabilidad del llamador y nunca se
 * tocan aqui (Requisito 6.2).
 *
 * `action` se tipa como `NpcActionType` porque `response-parser.ts` ya descarta cualquier
 * cadena desconocida. La comprobacion se hace igualmente por pertenencia en tiempo de
 * ejecucion, de modo que un valor forjado tampoco pasaria.
 */
export function validateAction(
  npcId: NpcId,
  action: NpcActionType,
  npcState: NpcState,
): ActionValidation {
  // El cast a `| undefined` es deliberado: `npcId` viene de un body HTTP y un id
  // desconocido debe degradarse, no producir un `includes` sobre undefined.
  const allowed = ALLOWED_ACTIONS[npcId] as readonly NpcActionType[] | undefined;
  if (allowed === undefined) return reject('unknown_npc');

  if (isNpcTerminated(npcState)) return reject('npc_terminated');

  if (!allowed.includes(action)) return reject('action_not_allowed_for_npc');

  // Marin sin mercancia: toda accion cae a "none", pero el dialogo sigue abierto
  // (Requisito 14.5). `none` no se "rechaza": ya es el resultado esperado.
  if (npcId === 'marin' && npcState.hasSold === true && action !== 'none') {
    return reject('marin_already_sold');
  }

  // Primer mensaje de la sesion con Aldor: nunca puede atacar (Requisito 15.5).
  if (npcId === 'aldor' && action === 'attack_player' && npcState.messageCount === 0) {
    return reject('aldor_first_message_protection');
  }

  // La gema solo se entrega con el acertijo RESUELTO (Requisitos 16.2, 16.6). La simple
  // existencia de un acertijo activo no basta, y `failedAttempts` es irrelevante aqui:
  // condicionar la entrega a otra cosa haria la victoria inalcanzable o regalable.
  if (npcId === 'kaelen' && action === 'give_gem' && npcState.activeRiddle?.resolved !== true) {
    return reject('riddle_not_resolved');
  }

  return { ok: true, action };
}

function reject(reason: ActionRejectionReason): ActionValidation {
  return { ok: false, action: 'none', reason };
}
