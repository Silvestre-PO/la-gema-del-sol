import type { GameState, InventoryItem, NpcState } from '@shared/types/game-state';
import type { NpcActionType } from '@shared/types/npc-action';

/**
 * Frontera de seguridad para los `params` del Motor_IA (Requisitos 22.5, 10.5, 15.6, 15.7, 3.8).
 *
 * El prompt es defensa en profundidad; esta lista blanca es la defensa real. Ningun
 * valor producido por el modelo llega al Estado_Juego sin pasar por aqui. El resultado
 * es una union discriminada por accion: `action-executor.ts` recibe datos ya estrechados
 * y no puede leer por accidente un campo sin validar (Properties 20 y 24).
 *
 * Reparto de responsabilidades con el executor (importante para que no discrepen):
 * - `accept_bribe`: el coste lo produce el MODELO, asi que su rango completo
 *   (entero, 3 <= cost <= playerGold) se valida AQUI. El executor solo resta.
 * - `sell_item`: el coste lo produce el ESTADO (`npcState.currentPrice`), asi que aqui
 *   solo se comprueba que ese precio sea sano. La solvencia (`playerGold >= currentPrice`)
 *   y el item duplicado son decision del EXECUTOR, porque forman parte de su atomicidad
 *   oro-inventario (Property 2): comprobarlas aqui las separaria de la escritura.
 * - `discount`: aqui se exige un precio numerico en rango; el suelo de 3 lo aplica el
 *   EXECUTOR (Property 14), que es quien escribe `currentPrice`.
 *
 * No se coercionan strings numericos: un `cost: "5"` se rechaza. El contrato JSON del
 * prompt pide numeros, y aceptar strings abriria la puerta a valores como "5e9" o " 5 ".
 */

type KnownItemId = InventoryItem['id'];

const KNOWN_ITEM_IDS: readonly KnownItemId[] = ['antorcha', 'gema_del_sol'];

/** Minimo de soborno aceptable (Requisito 15.1). */
export const MIN_BRIBE_COST = 3;

/** Oro maximo de la partida: acota tambien precios y costes (Requisito 3.7). */
export const MAX_GOLD = 10;

const MAX_RIDDLE_CHARS = 500;
const MAX_ANSWER_CHARS = 120;
const MAX_TEXT_CHARS = 280;

/** Motivos de rechazo: cadenas estables para el logger estructurado. */
export type ParamRejectionReason =
  | 'unknown_action'
  | 'unknown_item'
  | 'invalid_current_price'
  | 'cost_missing_or_not_a_number'
  | 'cost_not_an_integer'
  | 'cost_below_minimum'
  | 'cost_above_player_gold'
  | 'invalid_player_gold'
  | 'price_missing_or_not_a_number'
  | 'price_out_of_range'
  | 'riddle_text_invalid'
  | 'expected_answer_invalid'
  | 'hint_invalid'
  | 'reason_invalid';

/**
 * Params ya validados, uno por accion. Cada variante lleva SOLO los campos que esa
 * accion necesita legitimamente; lo que el modelo enviara de mas se descarta aqui.
 */
export type ValidatedParams =
  | { action: 'sell_item'; item: KnownItemId; cost: number }
  | { action: 'discount'; price: number }
  | { action: 'give_free'; item: KnownItemId }
  | { action: 'refuse_sale' }
  | { action: 'open_gate' }
  | { action: 'accept_bribe'; cost: number }
  | { action: 'refuse'; reason?: string }
  | { action: 'attack_player'; reason?: string }
  | { action: 'ask_riddle'; riddleText: string; expectedAnswer: string }
  | { action: 'give_hint'; hint?: string; incorrectAttempt: boolean }
  | { action: 'give_gem'; item: 'gema_del_sol' }
  | { action: 'none' };

export type ParamValidation =
  | { ok: true; params: ValidatedParams }
  | { ok: false; reason: ParamRejectionReason };

/**
 * Valida los `params` del modelo contra el esquema de la accion.
 *
 * En caso de rechazo el llamador (`handle-message`) sustituye la accion por `"none"` y
 * deja el estado intacto, conservando dialogue, mood y trust_change.
 */
export function validateParams(
  action: NpcActionType,
  params: Record<string, unknown>,
  gameState: GameState,
  npcState: NpcState,
): ParamValidation {
  const raw: Record<string, unknown> = isPlainObject(params) ? params : {};

  switch (action) {
    case 'none':
      return ok({ action: 'none' });

    case 'refuse_sale':
      return ok({ action: 'refuse_sale' });

    case 'open_gate':
      return ok({ action: 'open_gate' });

    case 'refuse':
      return withOptionalReason(action, raw['reason']);

    case 'attack_player':
      return withOptionalReason(action, raw['reason']);

    case 'sell_item':
      return validateSellItem(raw, npcState);

    case 'give_free':
      return validateItemOnly(raw);

    case 'discount':
      return validateDiscount(raw);

    case 'accept_bribe':
      return validateBribe(raw, gameState);

    case 'ask_riddle':
      return validateRiddle(raw);

    case 'give_hint':
      return validateHint(raw);

    case 'give_gem':
      return ok({ action: 'give_gem', item: 'gema_del_sol' });

    default:
      return fail('unknown_action');
  }
}

/**
 * `sell_item`: el `cost` de los params se IGNORA por completo (Requisitos 3.8, 14.4).
 * El unico coste autoritativo es `npcState.currentPrice`, y aqui solo se comprueba que
 * exista y sea un entero dentro de la economia [1, 10]. Solvencia y duplicado: executor.
 */
function validateSellItem(raw: Record<string, unknown>, npcState: NpcState): ParamValidation {
  const item = readItem(raw['item']);
  if (item === null) return fail('unknown_item');
  if (item !== 'antorcha') return fail('unknown_item');

  const price = npcState.currentPrice;
  if (typeof price !== 'number' || !Number.isInteger(price) || price < 1 || price > MAX_GOLD) {
    return fail('invalid_current_price');
  }

  return ok({ action: 'sell_item', item, cost: price });
}

/** `give_free`: la unica mercancia de Marin es la antorcha. */
function validateItemOnly(raw: Record<string, unknown>): ParamValidation {
  const item = readItem(raw['item']);
  if (item === null || item !== 'antorcha') return fail('unknown_item');
  return ok({ action: 'give_free', item });
}

/**
 * `discount`: precio numerico obligatorio, dentro de [0, MAX_GOLD]. Se redondea a
 * moneda entera porque la economia no maneja fracciones; el suelo de 3 lo aplica el
 * executor (Property 14). Acepta las claves `price` y `new_price`.
 */
function validateDiscount(raw: Record<string, unknown>): ParamValidation {
  const value = raw['price'] ?? raw['new_price'];
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fail('price_missing_or_not_a_number');
  }
  if (value < 0 || value > MAX_GOLD) return fail('price_out_of_range');

  return ok({ action: 'discount', price: Math.round(value) });
}

/**
 * `accept_bribe`: entero con 3 <= cost <= playerGold (Requisitos 15.6, 15.7, Property 20).
 * Rechaza no numeros, NaN, Infinity, fracciones, costes por debajo del minimo y costes
 * por encima del oro actual. Con menos de 3 monedas ningun coste es valido.
 */
function validateBribe(raw: Record<string, unknown>, gameState: GameState): ParamValidation {
  const gold = gameState.playerGold;
  if (typeof gold !== 'number' || !Number.isInteger(gold) || gold < 0) {
    return fail('invalid_player_gold');
  }

  const cost = raw['cost'];
  if (typeof cost !== 'number' || !Number.isFinite(cost)) {
    return fail('cost_missing_or_not_a_number');
  }
  if (!Number.isInteger(cost)) return fail('cost_not_an_integer');
  if (cost < MIN_BRIBE_COST) return fail('cost_below_minimum');
  if (cost > gold) return fail('cost_above_player_gold');

  return ok({ action: 'accept_bribe', cost });
}

/**
 * `ask_riddle`: texto y respuesta esperada obligatorios; un acertijo vacio corromperia
 * la puerta de `give_gem`. Acepta las claves del contrato (`riddleText`/`expectedAnswer`)
 * y sus alias cortos (`riddle`/`answer`).
 */
function validateRiddle(raw: Record<string, unknown>): ParamValidation {
  const riddleText = readText(raw['riddleText'] ?? raw['riddle'], MAX_RIDDLE_CHARS);
  if (riddleText === null) return fail('riddle_text_invalid');

  const expectedAnswer = readText(raw['expectedAnswer'] ?? raw['answer'], MAX_ANSWER_CHARS);
  if (expectedAnswer === null) return fail('expected_answer_invalid');

  return ok({ action: 'ask_riddle', riddleText, expectedAnswer });
}

/**
 * `give_hint`: la pista viaja tambien en el dialogue, asi que es opcional; lo que si
 * se normaliza es `incorrectAttempt`, la senal que el executor usa para incrementar
 * `failedAttempts` (Requisitos 16.3, 16.7). Por defecto true: el Sabio da pistas
 * precisamente ante un intento fallido.
 */
function validateHint(raw: Record<string, unknown>): ParamValidation {
  const hintValue = raw['hint'];
  const hint = hintValue === undefined ? undefined : readText(hintValue, MAX_TEXT_CHARS);
  if (hint === null) return fail('hint_invalid');

  const flag = raw['incorrectAttempt'] ?? raw['incorrect_attempt'];
  if (flag !== undefined && typeof flag !== 'boolean') return fail('hint_invalid');

  return ok({ action: 'give_hint', hint, incorrectAttempt: flag ?? true });
}

/** `refuse` y `attack_player`: la razon es opcional, pero si viene debe ser texto sano. */
function withOptionalReason(
  action: 'refuse' | 'attack_player',
  value: unknown,
): ParamValidation {
  if (value === undefined) return ok({ action });

  const reason = readText(value, MAX_TEXT_CHARS);
  if (reason === null) return fail('reason_invalid');

  return ok({ action, reason });
}

function readItem(value: unknown): KnownItemId | null {
  if (value === undefined) return 'antorcha';
  if (typeof value !== 'string') return null;

  const id = value.trim().toLowerCase();
  return KNOWN_ITEM_IDS.includes(id as KnownItemId) ? (id as KnownItemId) : null;
}

function readText(value: unknown, maxChars: number): string | null {
  if (typeof value !== 'string') return null;

  const text = value.trim();
  if (text.length === 0 || text.length > maxChars) return null;

  return text;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function ok(params: ValidatedParams): ParamValidation {
  return { ok: true, params };
}

function fail(reason: ParamRejectionReason): ParamValidation {
  return { ok: false, reason };
}
