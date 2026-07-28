import type { GameState, InventoryItem, NpcState } from '@shared/types/game-state';
import type { NpcActionType, NpcId } from '@shared/types/npc-action';

import { MAX_GOLD, type ValidatedParams } from './param-validator';

/**
 * Aplica una Accion_NPC ya validada al Estado_Juego (Requisitos 3.4-3.8, 6.7-6.9,
 * 9.8-9.11, 11.6-11.8, 14.2-14.8, 15.1-15.3, 15.8, 16.1, 16.7, 16.8).
 *
 * Funcion pura y sin E/S: recibe el estado, devuelve uno NUEVO y nunca muta la entrada.
 * Asi el llamador puede descartar una accion rechazada quedandose con el estado previo,
 * que es la base de la atomicidad oro-inventario (Property 2).
 *
 * Reparto con `param-validator.ts`:
 * - Los rangos de los valores que produce el MODELO (coste de soborno, textos, flags)
 *   ya vienen validados; aqui no se re-comprueban.
 * - Lo que decide el ESTADO se decide aqui: coste autoritativo de `sell_item`
 *   (`npcState.currentPrice`, jamas `params.cost`), solvencia, item duplicado y el
 *   suelo de 3 monedas del descuento (Properties 2 y 14).
 *
 * COMO LLEGA EL DISPARADOR DE `refuse_sale` (contrato con las tareas 4.9 y 9.2):
 * `refuse_sale` es terminal o repetible segun QUIEN la disparo, y esa informacion no
 * esta en la accion. Se resuelve asi, en este orden:
 *   1. `context.refusalTrigger` explicito. `handle-message` lo pasa como
 *      `'message_limit'` cuando la accion viene forzada por `interaction-limiter`
 *      (`checkNpcLimit`), y como `'low_trust'` cuando la emitio el Motor_IA.
 *      Esta es la via recomendada y la unica sin ambiguedad.
 *   2. Si no se pasa, se DERIVA del estado con el mismo umbral que usa el limitador:
 *      `messageCount >= MARIN_MESSAGE_LIMIT` => `'message_limit'`, en otro caso
 *      `'low_trust'`. Para que la derivacion coincida, `interaction-limiter.ts` debe
 *      importar `MARIN_MESSAGE_LIMIT` de aqui en vez de redefinir el 10, y
 *      `handle-message` debe incrementar `messageCount` antes de ejecutar la accion.
 */

/** Motivo por el que Marin ejecuta `refuse_sale` (Requisitos 11.6, 11.8, 14.7, 14.8). */
export type RefusalTrigger = 'message_limit' | 'low_trust';

export interface ExecutionContext {
  refusalTrigger?: RefusalTrigger;
}

/** Limite de mensajes de Marin: unico origen del 10 para el limitador (Requisito 11.1). */
export const MARIN_MESSAGE_LIMIT = 10;

/** Suelo del descuento de Marin (Requisito 14.2, Property 14). */
export const MIN_DISCOUNT_PRICE = 3;

/** Acciones favorables para las estadisticas de victoria (Requisito 9.6). */
const FAVORABLE_ACTIONS: readonly NpcActionType[] = [
  'sell_item',
  'discount',
  'give_free',
  'open_gate',
  'accept_bribe',
  'give_gem',
];

const ITEM_CATALOG: Record<InventoryItem['id'], InventoryItem> = {
  antorcha: { id: 'antorcha', name: 'Antorcha', icon: 'antorcha.png' },
  gema_del_sol: { id: 'gema_del_sol', name: 'Gema del Sol', icon: 'gema_del_sol.png' },
};

const DEFAULT_ATTACK_REASON = 'El Guardia Aldor perdio la paciencia y te expulso por la fuerza.';
const DEFAULT_KAELEN_REASON = 'El Sabio Kaelen te considero indigno de la Gema del Sol.';

export function executeAction(
  state: GameState,
  npcId: NpcId,
  action: NpcActionType,
  validatedParams: ValidatedParams,
  context: ExecutionContext = {},
): GameState {
  // Defensa: params y accion siempre deben referirse a la misma Accion_NPC.
  if (validatedParams.action !== action) return state;

  switch (validatedParams.action) {
    case 'sell_item':
      return applySell(state, npcId);

    case 'discount':
      return applyDiscount(state, npcId, validatedParams.price);

    case 'give_free':
      return applyGiveFree(state, npcId);

    case 'refuse_sale':
      return applyRefuseSale(state, npcId, context.refusalTrigger);

    case 'open_gate':
      return favorable(openGate(state), npcId, 'open_gate');

    case 'accept_bribe':
      return applyBribe(state, npcId, validatedParams.cost);

    case 'refuse':
      return applyRefuse(state, npcId, validatedParams.reason);

    case 'attack_player':
      return applyAttack(state, npcId, validatedParams.reason);

    case 'ask_riddle':
      return withNpc(state, npcId, {
        activeRiddle: {
          riddleText: validatedParams.riddleText,
          expectedAnswer: validatedParams.expectedAnswer,
          resolved: false,
          failedAttempts: 0,
        },
      });

    case 'give_hint':
      return applyHint(state, npcId, validatedParams.incorrectAttempt);

    case 'give_gem':
      return applyGiveGem(state, npcId);

    case 'none':
      return state;
  }
}

/**
 * `sell_item`: coste autoritativo = `npcState.currentPrice` (Requisitos 3.8, 14.4).
 * Oro e inventario se aplican JUNTOS o NINGUNO: oro insuficiente o item duplicado
 * devuelven el estado intacto (Requisitos 3.5, 3.6, 14.6, Property 2).
 */
function applySell(state: GameState, npcId: NpcId): GameState {
  const cost = state.npcs[npcId].currentPrice;
  if (typeof cost !== 'number' || !Number.isInteger(cost) || cost < 0) return state;
  if (hasItem(state, 'antorcha')) return state;
  if (state.playerGold < cost) return state;

  const sold: GameState = {
    ...state,
    playerGold: clampGold(state.playerGold - cost),
    inventory: [...state.inventory, ITEM_CATALOG.antorcha],
  };

  return favorable(withNpc(sold, npcId, { hasSold: true }), npcId, 'sell_item');
}

/** `discount`: el suelo de 3 monedas se aplica aqui, no en el validador (Requisito 14.2). */
function applyDiscount(state: GameState, npcId: NpcId, price: number): GameState {
  const currentPrice = Math.max(price, MIN_DISCOUNT_PRICE);
  return favorable(withNpc(state, npcId, { currentPrice }), npcId, 'discount');
}

/** `give_free`: antorcha al inventario sin tocar el oro (Requisito 14.3). */
function applyGiveFree(state: GameState, npcId: NpcId): GameState {
  const given: GameState = { ...state, inventory: addItem(state, 'antorcha') };
  return favorable(withNpc(given, npcId, { hasSold: true }), npcId, 'give_free');
}

/**
 * `refuse_sale`: terminal solo por limite de 10 mensajes; por confianza < 20 es
 * repetible. En ambos casos `gameStatus` sigue "playing" (Requisitos 9.9, 11.6, 11.8,
 * 14.7, 14.8, Properties 8 y 19).
 */
function applyRefuseSale(
  state: GameState,
  npcId: NpcId,
  trigger: RefusalTrigger | undefined,
): GameState {
  const resolved = trigger ?? deriveRefusalTrigger(state.npcs[npcId]);
  return withNpc(state, npcId, { terminated: resolved === 'message_limit' });
}

function deriveRefusalTrigger(npcState: NpcState): RefusalTrigger {
  return npcState.messageCount >= MARIN_MESSAGE_LIMIT ? 'message_limit' : 'low_trust';
}

/**
 * `refuse`: de Kaelen es terminal y derrota (Requisito 16.8); de Aldor es
 * Accion_No_Terminal, deja el porton cerrado, `gameStatus` en "playing" y permite
 * volver a negociar (Requisitos 9.10, 11.7, 15.8).
 */
function applyRefuse(state: GameState, npcId: NpcId, reason: string | undefined): GameState {
  if (npcId === 'kaelen') {
    return lose(withNpc(state, npcId, { terminated: true }), reason ?? DEFAULT_KAELEN_REASON);
  }

  return withNpc(state, npcId, { terminated: false });
}

/** `attack_player`: terminal y unica derrota de Aldor (Requisitos 15.3, 9.8). */
function applyAttack(state: GameState, npcId: NpcId, reason: string | undefined): GameState {
  return lose(withNpc(state, npcId, { terminated: true }), reason ?? DEFAULT_ATTACK_REASON);
}

/**
 * `accept_bribe`: el rango 3..playerGold ya lo valido `param-validator`; aqui solo se
 * resta y se abre el porton, manteniendo el oro no negativo (Requisitos 6.9, 15.1, 3.7).
 */
function applyBribe(state: GameState, npcId: NpcId, cost: number): GameState {
  if (cost > state.playerGold) return state;

  const paid: GameState = { ...state, playerGold: clampGold(state.playerGold - cost) };
  return favorable(openGate(paid), npcId, 'accept_bribe');
}

/**
 * `give_hint`: incrementa `failedAttempts` solo cuando el modelo evaluo el mensaje como
 * intento incorrecto, conservando `resolved = false` (Requisitos 16.3, 16.7).
 */
function applyHint(state: GameState, npcId: NpcId, incorrectAttempt: boolean): GameState {
  const riddle = state.npcs[npcId].activeRiddle;
  if (!incorrectAttempt || riddle === undefined) return state;

  return withNpc(state, npcId, {
    activeRiddle: { ...riddle, resolved: false, failedAttempts: riddle.failedAttempts + 1 },
  });
}

/** `give_gem`: unica condicion de victoria (Requisitos 6.8, 9.11, 16.8). */
function applyGiveGem(state: GameState, npcId: NpcId): GameState {
  const won: GameState = {
    ...state,
    inventory: addItem(state, 'gema_del_sol'),
    gameStatus: 'won',
  };

  return favorable(withNpc(won, npcId, { terminated: true }), npcId, 'give_gem');
}

function openGate(state: GameState): GameState {
  return { ...state, gateOpen: true };
}

function lose(state: GameState, loseReason: string): GameState {
  return { ...state, gameStatus: 'lost', loseReason };
}

function withNpc(state: GameState, npcId: NpcId, patch: Partial<NpcState>): GameState {
  return {
    ...state,
    npcs: { ...state.npcs, [npcId]: { ...state.npcs[npcId], ...patch } },
  };
}

function favorable(state: GameState, npcId: NpcId, action: NpcActionType): GameState {
  if (!FAVORABLE_ACTIONS.includes(action)) return state;

  return {
    ...state,
    stats: {
      ...state.stats,
      favorableActions: [...state.stats.favorableActions, { npcId, action }],
    },
  };
}

function addItem(state: GameState, id: InventoryItem['id']): InventoryItem[] {
  return hasItem(state, id) ? state.inventory : [...state.inventory, ITEM_CATALOG[id]];
}

function hasItem(state: GameState, id: InventoryItem['id']): boolean {
  return state.inventory.some((item) => item.id === id);
}

/** El oro nunca sale de [0, 10] pase lo que pase (Requisito 3.7, Property 3). */
function clampGold(value: number): number {
  return Math.min(Math.max(value, 0), MAX_GOLD);
}
