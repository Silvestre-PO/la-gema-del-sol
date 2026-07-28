import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  ITEM_IDS,
  arbBribeParams,
  arbGold,
  arbNpcActionType,
  arbNpcState,
  arbNumberishValue,
  arbParams,
  arbParamsForAction,
  arbPlayingGameState,
  arbUnknownValue,
} from '@shared/test/arbitraries';
import type { GameState, NpcState } from '@shared/types/game-state';
import type { NpcActionType } from '@shared/types/npc-action';

import type { ValidatedParams } from './param-validator';
import { MAX_GOLD, MIN_BRIBE_COST, validateParams } from './param-validator';

/**
 * Tests de propiedad de la frontera de parametros. El prompt puede ser persuadido; lo
 * que se comprueba aqui es que ningun valor producido por el modelo llegue al executor
 * en un estado que este pueda malinterpretar (Properties 20 y 24).
 *
 * El minimo de 100 iteraciones por propiedad lo fija shared/test/setup-fast-check.ts.
 */

type Params = Record<string, unknown>;

/** Modela la sustitucion que hace `handle-message` cuando la validacion falla. */
function resolveAction(action: NpcActionType, ok: boolean): NpcActionType {
  return ok ? action : 'none';
}

/**
 * Costes hostiles: negativos, 0, 1, 2, 3, fracciones, magnitudes enormes, NaN, Infinity,
 * strings numericos y valores que no son numeros en absoluto.
 */
const arbHostileCost: fc.Arbitrary<unknown> = fc.oneof(
  { arbitrary: fc.integer({ min: -5, max: 15 }), weight: 4 },
  {
    arbitrary: fc.constantFrom<unknown>(
      0,
      1,
      2,
      3,
      -1,
      -0,
      2.999,
      3.0001,
      1e9,
      -1e9,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      Number.MAX_SAFE_INTEGER,
    ),
    weight: 3,
  },
  { arbitrary: fc.double({ min: -20, max: 20, noNaN: true, noDefaultInfinity: true }), weight: 2 },
  {
    arbitrary: fc.constantFrom<unknown>(
      '3',
      '5',
      ' 5 ',
      '5e9',
      'cinco',
      '',
      true,
      false,
      null,
      undefined,
      {},
      [],
      [5],
      { valueOf: () => 5 },
    ),
    weight: 3,
  },
  { arbitrary: arbNumberishValue, weight: 2 },
);

/** Contenedor de los params del soborno: vacio, plausible o con claves de mas. */
const arbBribeBaseParams: fc.Arbitrary<Params> = fc.oneof(
  { arbitrary: fc.constant<Params>({}), weight: 3 },
  { arbitrary: arbBribeParams, weight: 2 },
  { arbitrary: arbParams, weight: 1 },
);

// Feature: la-gema-del-sol, Property 20: Bribe Cost Range Validation
describe('Property 20: Bribe Cost Range Validation', () => {
  /**
   * Para CUALQUIER valor de `cost` y CUALQUIER oro del jugador, `accept_bribe` se acepta
   * si y solo si el coste es un entero con 3 <= cost <= playerGold. Se afirman las dos
   * direcciones del bicondicional. Los strings numericos NO se coercionan por decision de
   * diseno: `cost: "5"` cae del lado rechazado.
   *
   * **Validates: Requirements 15.6, 15.7**
   */
  it('acepta accept_bribe si y solo si el coste es entero con 3 <= cost <= playerGold', () => {
    fc.assert(
      fc.property(
        arbHostileCost,
        arbGold,
        arbBribeBaseParams,
        arbPlayingGameState,
        arbNpcState,
        (cost, gold, baseParams, baseState, npcState) => {
          const gameState: GameState = { ...baseState, playerGold: gold, gateOpen: false };
          const params: Params = { ...baseParams, cost };

          const result = validateParams('accept_bribe', params, gameState, npcState);

          const shouldAccept =
            typeof cost === 'number' &&
            Number.isInteger(cost) &&
            cost >= MIN_BRIBE_COST &&
            cost <= gold;

          expect(result.ok).toBe(shouldAccept);

          if (result.ok) {
            expect(result.params).toEqual({ action: 'accept_bribe', cost });
          } else {
            // El llamador sustituye la accion por "none".
            expect(resolveAction('accept_bribe', result.ok)).toBe('none');
          }

          // En ambas ramas el validador deja oro y portico intactos: solo el executor
          // escribe estado, y solo con un coste ya validado.
          expect(gameState.playerGold).toBe(gold);
          expect(gameState.gateOpen).toBe(false);
        },
      ),
    );
  });
});

/** Ids de item hostiles: desconocidos, con ruido de formato o de tipo equivocado. */
const arbHostileItem: fc.Arbitrary<unknown> = fc.oneof(
  { arbitrary: fc.constantFrom<unknown>(...ITEM_IDS), weight: 3 },
  {
    arbitrary: fc.constantFrom<unknown>(
      'ANTORCHA',
      ' antorcha ',
      'GEMA_DEL_SOL',
      'espada_legendaria',
      'antorchaa',
      'gema',
      '',
      42,
      true,
      null,
      { id: 'antorcha' },
      ['antorcha'],
    ),
    weight: 4,
  },
  { arbitrary: fc.string({ maxLength: 15 }), weight: 2 },
);

/** Params adversarios: tipos equivocados, campos ausentes y claves inesperadas. */
function arbAdversarialParams(action: NpcActionType): fc.Arbitrary<Params> {
  const hostileRecord = fc.record(
    {
      item: arbHostileItem,
      cost: arbHostileCost,
      price: arbHostileCost,
      new_price: arbHostileCost,
      riddleText: arbUnknownValue,
      expectedAnswer: arbUnknownValue,
      hint: arbUnknownValue,
      incorrectAttempt: arbUnknownValue,
      reason: arbUnknownValue,
    },
    { requiredKeys: [] },
  );

  return fc.oneof(
    { arbitrary: arbParamsForAction(action), weight: 3 },
    { arbitrary: hostileRecord, weight: 3 },
    { arbitrary: arbParams, weight: 1 },
    {
      // Params plausibles enterrados entre claves que el esquema no reconoce.
      arbitrary: fc
        .tuple(arbParamsForAction(action), arbParams)
        .map(([plausible, noise]) => ({ ...noise, ...plausible })),
      weight: 2,
    },
  );
}

const ALLOWED_KEYS: Record<ValidatedParams['action'], readonly string[]> = {
  sell_item: ['action', 'item', 'cost'],
  discount: ['action', 'price'],
  give_free: ['action', 'item'],
  refuse_sale: ['action'],
  open_gate: ['action'],
  accept_bribe: ['action', 'cost'],
  refuse: ['action', 'reason'],
  attack_player: ['action', 'reason'],
  ask_riddle: ['action', 'riddleText', 'expectedAnswer'],
  give_hint: ['action', 'hint', 'incorrectAttempt'],
  give_gem: ['action', 'item'],
  none: ['action'],
};

/**
 * Un params validado nunca puede llevar un valor que el executor pueda malinterpretar:
 * items fuera del conjunto conocido, numeros no enteros o fuera de rango, texto vacio,
 * ni claves ajenas al esquema de la accion.
 */
function expectExecutorSafe(
  validated: ValidatedParams,
  raw: Params,
  gameState: GameState,
  npcState: NpcState,
): void {
  for (const key of Object.keys(validated)) {
    expect(ALLOWED_KEYS[validated.action]).toContain(key);
  }

  switch (validated.action) {
    case 'sell_item': {
      expect(ITEM_IDS).toContain(validated.item);
      expect(validated.item).toBe('antorcha');
      // El coste autoritativo es el estado, nunca params.cost (Requisitos 3.8, 14.4).
      expect(validated.cost).toBe(npcState.currentPrice);
      if (typeof raw['cost'] === 'number' && raw['cost'] !== npcState.currentPrice) {
        expect(validated.cost).not.toBe(raw['cost']);
      }
      expect(Number.isInteger(validated.cost)).toBe(true);
      expect(validated.cost).toBeGreaterThanOrEqual(1);
      expect(validated.cost).toBeLessThanOrEqual(MAX_GOLD);
      break;
    }
    case 'give_free':
      expect(ITEM_IDS).toContain(validated.item);
      expect(validated.item).toBe('antorcha');
      break;
    case 'give_gem':
      expect(validated.item).toBe('gema_del_sol');
      break;
    case 'discount':
      expect(Number.isInteger(validated.price)).toBe(true);
      expect(validated.price).toBeGreaterThanOrEqual(0);
      expect(validated.price).toBeLessThanOrEqual(MAX_GOLD);
      break;
    case 'accept_bribe':
      expect(Number.isInteger(validated.cost)).toBe(true);
      expect(validated.cost).toBeGreaterThanOrEqual(MIN_BRIBE_COST);
      expect(validated.cost).toBeLessThanOrEqual(gameState.playerGold);
      break;
    case 'ask_riddle':
      for (const text of [validated.riddleText, validated.expectedAnswer]) {
        expect(typeof text).toBe('string');
        expect(text).toBe(text.trim());
        expect(text.length).toBeGreaterThan(0);
      }
      break;
    case 'give_hint':
      expect(typeof validated.incorrectAttempt).toBe('boolean');
      if (validated.hint !== undefined) {
        expect(validated.hint.length).toBeGreaterThan(0);
      }
      break;
    case 'refuse':
    case 'attack_player':
      if (validated.reason !== undefined) {
        expect(validated.reason.length).toBeGreaterThan(0);
      }
      break;
    case 'refuse_sale':
    case 'open_gate':
    case 'none':
      expect(Object.keys(validated)).toEqual(['action']);
      break;
  }
}

// Feature: la-gema-del-sol, Property 24: Action Parameter Validation
describe('Property 24: Action Parameter Validation', () => {
  /**
   * Para CUALQUIER accion y CUALQUIER objeto `params` que el modelo pueda devolver, la
   * validacion nunca lanza y nunca produce un valor que el executor pueda malinterpretar:
   * un `sell_item` validado cuesta siempre `npcState.currentPrice` (nunca `params.cost`),
   * los ids de item validados estan siempre dentro del conjunto conocido, y los valores no
   * numericos, negativos o fuera de rango se rechazan degradando la accion a "none" con el
   * estado intacto.
   *
   * **Validates: Requirements 10.5, 22.5**
   */
  it('rechaza valores no numericos, negativos, fuera de rango o de item desconocido antes del executor', () => {
    const arbCase = arbNpcActionType.chain((action) =>
      fc.tuple(fc.constant(action), arbAdversarialParams(action)),
    );

    fc.assert(
      fc.property(
        arbCase,
        arbPlayingGameState,
        arbNpcState,
        ([action, params], gameState, npcState) => {
          const stateBefore = JSON.stringify(gameState);
          const npcBefore = JSON.stringify(npcState);

          const result = validateParams(action, params, gameState, npcState);

          if (result.ok) {
            expect(result.params.action).toBe(action);
            expectExecutorSafe(result.params, params, gameState, npcState);
          } else {
            expect(resolveAction(action, result.ok)).toBe('none');
            expect(typeof result.reason).toBe('string');
          }

          // Direccion inversa para los items: un id que no resuelve a la mercancia
          // conocida de Marin nunca puede pasar la validacion.
          if (action === 'sell_item' || action === 'give_free') {
            const rawItem = params['item'];
            const resolvesToTorch =
              rawItem === undefined ||
              (typeof rawItem === 'string' && rawItem.trim().toLowerCase() === 'antorcha');
            if (!resolvesToTorch) expect(result.ok).toBe(false);
          }

          // El validador es puro: el estado que vera el executor sigue intacto.
          expect(JSON.stringify(gameState)).toBe(stateBefore);
          expect(JSON.stringify(npcState)).toBe(npcBefore);
        },
      ),
    );
  });
});
