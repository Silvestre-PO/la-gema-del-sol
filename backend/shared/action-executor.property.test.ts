import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  arbDiscountParams,
  arbInventory,
  arbNpcActionType,
  arbNpcId,
  arbNpcState,
  arbParamsForAction,
  arbPlayingGameState,
  arbValidGold,
  createInitialGameState,
} from '@shared/test/arbitraries';
import type { GameState } from '@shared/types/game-state';
import type { NpcActionType, NpcId } from '@shared/types/npc-action';

import {
  MARIN_MESSAGE_LIMIT,
  MIN_DISCOUNT_PRICE,
  type RefusalTrigger,
  executeAction,
} from './action-executor';
import { validateAction } from './action-validator';
import { MAX_GOLD, validateParams } from './param-validator';

/**
 * Tests de propiedad del ejecutor de estado. El ejecutor es el UNICO componente que
 * escribe en el Estado_Juego, asi que aqui viven las invariantes de economia, porton,
 * fin de partida y terminalidad.
 *
 * Dos niveles de prueba, usados a proposito segun lo que afirma cada propiedad:
 * - Nivel ejecutor: se le pasan `ValidatedParams` directamente. Sirve para lo que el
 *   ejecutor decide por si mismo (coste autoritativo, suelo del descuento).
 * - Nivel tuberia (`runPipeline`): `validateAction` -> `validateParams` -> `executeAction`,
 *   el mismo orden que `handle-message`. Necesario para las propiedades que hablan de
 *   pares (npcId, accion), porque la pertenencia de una accion a un NPC la decide la
 *   lista blanca, no el ejecutor.
 */

interface PipelineResult {
  state: GameState;
  resolvedAction: NpcActionType;
}

/** Tuberia real de una interaccion: lista blanca, params y ejecucion. */
function runPipeline(
  state: GameState,
  npcId: NpcId,
  action: NpcActionType,
  rawParams: Record<string, unknown>,
): PipelineResult {
  const npcState = state.npcs[npcId];
  const resolved = validateAction(npcId, action, npcState).action;

  const params = validateParams(resolved, rawParams, state, npcState);
  // Params rechazados: la accion pasa a "none" y el estado queda intacto.
  if (!params.ok) return { state, resolvedAction: 'none' };

  return { state: executeAction(state, npcId, resolved, params.params), resolvedAction: resolved };
}

const arbStep = fc
  .record({ npcId: arbNpcId, action: arbNpcActionType })
  .chain(({ npcId, action }) => arbParamsForAction(action).map((params) => ({ npcId, action, params })));

function itemIds(state: GameState): string[] {
  return state.inventory.map((item) => item.id);
}

// Feature: la-gema-del-sol, Property 2: Sell Transaction Atomicity at the Authoritative Price
describe('Property 2: Sell Transaction Atomicity at the Authoritative Price', () => {
  /**
   * El coste de `sell_item` es SIEMPRE `npcState.currentPrice`; el `cost` que envia el
   * modelo se descarta. Se comprueba generando dos costes de modelo distintos para el
   * mismo estado y exigiendo resultados identicos. Oro e inventario se mueven juntos o
   * ninguno: oro insuficiente o antorcha duplicada dejan AMBOS intactos.
   *
   * **Validates: Requirements 3.4, 3.5, 3.6, 3.8, 14.4, 14.6**
   */
  it('cobra currentPrice, ignora params.cost y mueve oro e inventario juntos o ninguno', () => {
    fc.assert(
      fc.property(
        arbPlayingGameState,
        arbNpcState,
        arbValidGold,
        arbInventory,
        fc.option(fc.integer({ min: -5, max: 20 }), { nil: undefined }),
        fc.integer({ min: -20, max: 50 }),
        fc.integer({ min: -20, max: 50 }),
        (base, marin, gold, inventory, currentPrice, modelCost, otherModelCost) => {
          const before: GameState = {
            ...base,
            playerGold: gold,
            inventory,
            npcs: { ...base.npcs, marin: { ...marin, currentPrice, hasSold: false } },
          };
          const snapshot = structuredClone(before);

          const after = executeAction(before, 'marin', 'sell_item', {
            action: 'sell_item',
            item: 'antorcha',
            cost: modelCost,
          });

          const priceIsSane =
            typeof currentPrice === 'number' && Number.isInteger(currentPrice) && currentPrice >= 0;
          const alreadyOwned = inventory.some((item) => item.id === 'antorcha');
          const shouldSell = priceIsSane && !alreadyOwned && gold >= currentPrice;

          if (shouldSell) {
            // Ambos efectos, y el descuento es exactamente currentPrice.
            expect(after.playerGold).toBe(gold - currentPrice);
            expect(itemIds(after)).toEqual([...itemIds(before), 'antorcha']);
            expect(after.npcs.marin.hasSold).toBe(true);
            expect(after.stats.favorableActions).toEqual([
              ...before.stats.favorableActions,
              { npcId: 'marin', action: 'sell_item' },
            ]);
          } else {
            // Ningun efecto: ni oro, ni inventario, ni bandera de venta.
            expect(after.playerGold).toBe(gold);
            expect(after.inventory).toEqual(inventory);
            expect(after.npcs.marin.hasSold).toBe(false);
            expect(after.stats.favorableActions).toEqual(before.stats.favorableActions);
          }

          // El coste del modelo es irrelevante: otro valor produce el mismo estado.
          const withOtherCost = executeAction(before, 'marin', 'sell_item', {
            action: 'sell_item',
            item: 'antorcha',
            cost: otherModelCost,
          });
          expect(withOtherCost).toEqual(after);

          // Funcion pura: el estado de entrada no se toca.
          expect(before).toEqual(snapshot);
        },
      ),
    );
  });
});

// Feature: la-gema-del-sol, Property 3: Gold Invariant — Always in [0, 10]
describe('Property 3: Gold Invariant — Always in [0, 10]', () => {
  /**
   * Secuencia arbitraria de acciones (cualquier par npcId/accion, con params generados
   * como los devolveria el modelo) aplicada al estado inicial con 10 monedas: tras CADA
   * paso el oro sigue siendo un entero dentro de [0, 10]. Se omite `validateAction` a
   * proposito para que el ejecutor reciba tambien pares que la lista blanca filtraria:
   * la invariante de economia no debe depender de esa lista.
   *
   * **Validates: Requirements 3.7**
   */
  it('mantiene playerGold entero dentro de [0, 10] tras cualquier secuencia de acciones', () => {
    fc.assert(
      fc.property(fc.array(arbStep, { minLength: 1, maxLength: 12 }), (steps) => {
        let state = createInitialGameState('sesion-propiedad-3');
        expect(state.playerGold).toBe(MAX_GOLD);

        for (const step of steps) {
          const npcState = state.npcs[step.npcId];
          const params = validateParams(step.action, step.params, state, npcState);
          if (!params.ok) continue;

          state = executeAction(state, step.npcId, step.action, params.params);

          expect(Number.isInteger(state.playerGold)).toBe(true);
          expect(state.playerGold).toBeGreaterThanOrEqual(0);
          expect(state.playerGold).toBeLessThanOrEqual(MAX_GOLD);
        }
      }),
    );
  });
});

// Feature: la-gema-del-sol, Property 8: Exact Win and Loss Sets
describe('Property 8: Exact Win and Loss Sets', () => {
  /**
   * Conjunto de derrota exactamente {Aldor attack_player, Kaelen refuse} y de victoria
   * exactamente {Kaelen give_gem}; cualquier otro par deja `gameStatus` en "playing".
   * Se evalua sobre la accion RESUELTA por la tuberia, porque una accion ajena al NPC
   * nunca llega al ejecutor.
   *
   * **Validates: Requirements 9.8, 9.9, 9.10, 9.11, 6.7, 6.8, 15.3, 16.8**
   */
  it('solo Aldor attack_player y Kaelen refuse pierden, y solo Kaelen give_gem gana', () => {
    fc.assert(
      fc.property(
        arbPlayingGameState,
        arbValidGold,
        arbNpcId,
        arbNpcActionType,
        fc.dictionary(fc.string({ maxLength: 8 }), fc.integer({ min: -5, max: 20 }), { maxKeys: 2 }),
        (base, gold, npcId, action, noise) => {
          const before: GameState = { ...base, playerGold: gold };
          const params = { ...noise, cost: 3, price: 4, item: 'antorcha' };

          const { state: after, resolvedAction } = runPipeline(before, npcId, action, params);

          const isLoss =
            (npcId === 'aldor' && resolvedAction === 'attack_player') ||
            (npcId === 'kaelen' && resolvedAction === 'refuse');
          const isWin = npcId === 'kaelen' && resolvedAction === 'give_gem';

          if (isLoss) {
            expect(after.gameStatus).toBe('lost');
            expect(after.loseReason).toBeTruthy();
          } else if (isWin) {
            expect(after.gameStatus).toBe('won');
            expect(itemIds(after)).toContain('gema_del_sol');
          } else {
            expect(after.gameStatus).toBe('playing');
          }
        },
      ),
    );
  });

  /**
   * Refuerzo del punto explicito de la propiedad: los rechazos de Marin (con cualquiera
   * de sus dos disparadores) y el de Aldor jamas cambian `gameStatus`.
   *
   * **Validates: Requirements 9.9, 9.10**
   */
  it('refuse_sale de Marin y refuse de Aldor nunca cambian gameStatus', () => {
    fc.assert(
      fc.property(
        arbPlayingGameState,
        fc.constantFrom<RefusalTrigger>('message_limit', 'low_trust'),
        (base, trigger) => {
          const marin = executeAction(base, 'marin', 'refuse_sale', { action: 'refuse_sale' }, { refusalTrigger: trigger });
          expect(marin.gameStatus).toBe('playing');
          expect(marin.loseReason).toBeUndefined();

          const aldor = executeAction(base, 'aldor', 'refuse', { action: 'refuse' });
          expect(aldor.gameStatus).toBe('playing');
          expect(aldor.gateOpen).toBe(base.gateOpen);
        },
      ),
    );
  });
});

// Feature: la-gema-del-sol, Property 9: Gate Controls Map Transition
describe('Property 9: Gate Controls Map Transition', () => {
  /**
   * `gateOpen` es la unica condicion de la transicion Pueblo -> Mazmorra, y el ejecutor
   * es su unico escritor. Por tanto la propiedad se verifica sobre esa bandera: solo
   * `open_gate` y `accept_bribe` la ponen a true, ninguna accion la vuelve a false, y
   * mientras siga false la transicion esta bloqueada sea cual sea la accion previa.
   *
   * **Validates: Requirements 1.3, 1.5**
   */
  it('solo open_gate y accept_bribe abren el porton, y nunca se vuelve a cerrar', () => {
    fc.assert(
      fc.property(
        arbPlayingGameState,
        arbValidGold,
        arbNpcId,
        arbNpcActionType,
        fc.integer({ min: -5, max: 20 }),
        (base, gold, npcId, action, bribeCost) => {
          const before: GameState = { ...base, playerGold: gold, currentMap: 'pueblo' };

          const { state: after, resolvedAction } = runPipeline(before, npcId, action, {
            cost: bribeCost,
            item: 'antorcha',
            price: 5,
          });

          const opened =
            resolvedAction === 'open_gate' ||
            (resolvedAction === 'accept_bribe' && after.playerGold < before.playerGold);

          expect(after.gateOpen).toBe(before.gateOpen || opened);
          // Nunca se cierra un porton ya abierto.
          if (before.gateOpen) expect(after.gateOpen).toBe(true);
          // Sin accion de apertura, el porton cerrado sigue cerrado: transicion bloqueada.
          if (!before.gateOpen && !opened) expect(after.gateOpen).toBe(false);
          expect(after.currentMap).toBe('pueblo');
        },
      ),
    );
  });
});

// Feature: la-gema-del-sol, Property 14: Discount Price Floor
describe('Property 14: Discount Price Floor', () => {
  /**
   * Para cualquier precio propuesto en los params, `currentPrice` resultante es
   * max(precio, 3) y nunca baja de 3 monedas. Se prueba al nivel del ejecutor (que es
   * quien aplica el suelo) y tambien a traves de `validateParams`, que redondea a
   * moneda entera antes de pasarselo.
   *
   * **Validates: Requirements 14.2**
   */
  it('fija currentPrice en max(precio, 3) para cualquier precio propuesto', () => {
    fc.assert(
      fc.property(
        arbPlayingGameState,
        fc.double({ min: -50, max: 50, noNaN: true, noDefaultInfinity: true }),
        (base, price) => {
          const after = executeAction(base, 'marin', 'discount', { action: 'discount', price });

          expect(after.npcs.marin.currentPrice).toBe(Math.max(price, MIN_DISCOUNT_PRICE));
          expect(after.npcs.marin.currentPrice).toBeGreaterThanOrEqual(MIN_DISCOUNT_PRICE);
        },
      ),
    );
  });

  /**
   * Misma garantia por la tuberia completa: params validos producen un precio entero
   * con suelo 3; params rechazados dejan `currentPrice` intacto.
   *
   * **Validates: Requirements 14.2**
   */
  it('nunca deja currentPrice por debajo de 3 pasando por la validacion de params', () => {
    fc.assert(
      fc.property(arbPlayingGameState, arbNpcState, arbDiscountParams, (base, marin, rawParams) => {
        const before: GameState = {
          ...base,
          npcs: { ...base.npcs, marin: { ...marin, terminated: false, hasSold: false } },
        };

        const { state: after, resolvedAction } = runPipeline(before, 'marin', 'discount', rawParams);

        const proposed = rawParams['price'];
        if (resolvedAction === 'discount' && typeof proposed === 'number') {
          expect(after.npcs.marin.currentPrice).toBe(
            Math.max(Math.round(proposed), MIN_DISCOUNT_PRICE),
          );
          expect(after.npcs.marin.currentPrice).toBeGreaterThanOrEqual(MIN_DISCOUNT_PRICE);
        } else {
          expect(after.npcs.marin.currentPrice).toBe(before.npcs.marin.currentPrice);
        }
      }),
    );
  });
});

// Feature: la-gema-del-sol, Property 19: Refusal Terminality — Terminal vs Non-Terminal Refusals
describe('Property 19: Refusal Terminality — Terminal vs Non-Terminal Refusals', () => {
  /**
   * `terminated` se pone a true SOLO en el refuse_sale de Marin disparado por el limite
   * de 10 mensajes y en el refuse de Kaelen. El refuse de Aldor y el refuse_sale de
   * Marin por confianza baja dejan `terminated` en false, y este ultimo es repetible.
   *
   * **Validates: Requirements 11.6, 11.7, 11.8, 14.7, 14.8, 15.8**
   */
  it('solo el limite de mensajes de Marin y el refuse de Kaelen terminan al NPC', () => {
    fc.assert(
      fc.property(
        arbPlayingGameState,
        fc.constantFrom<RefusalTrigger>('message_limit', 'low_trust'),
        fc.integer({ min: 0, max: 30 }),
        (base, trigger, messageCount) => {
          const before: GameState = {
            ...base,
            npcs: {
              ...base.npcs,
              marin: { ...base.npcs.marin, messageCount, terminated: false },
              aldor: { ...base.npcs.aldor, terminated: false },
              kaelen: { ...base.npcs.kaelen, terminated: false },
            },
          };

          const marin = executeAction(
            before,
            'marin',
            'refuse_sale',
            { action: 'refuse_sale' },
            { refusalTrigger: trigger },
          );
          expect(marin.npcs.marin.terminated).toBe(trigger === 'message_limit');

          // Sin disparador explicito se deriva del contador con el mismo umbral que el limitador.
          const derived = executeAction(before, 'marin', 'refuse_sale', { action: 'refuse_sale' });
          expect(derived.npcs.marin.terminated).toBe(messageCount >= MARIN_MESSAGE_LIMIT);

          // Aldor: rechazo no terminal, repetible y sin abrir el porton.
          const aldorOnce = executeAction(before, 'aldor', 'refuse', { action: 'refuse' });
          const aldorTwice = executeAction(aldorOnce, 'aldor', 'refuse', { action: 'refuse' });
          expect(aldorOnce.npcs.aldor.terminated).toBe(false);
          expect(aldorTwice.npcs.aldor.terminated).toBe(false);

          // Kaelen: rechazo terminal.
          const kaelen = executeAction(before, 'kaelen', 'refuse', { action: 'refuse' });
          expect(kaelen.npcs.kaelen.terminated).toBe(true);
        },
      ),
    );
  });

  /**
   * Repetibilidad del rechazo por confianza baja: aplicarlo varias veces nunca acaba
   * terminando a Marin, asi el jugador puede seguir negociando en la misma sesion.
   *
   * **Validates: Requirements 14.8**
   */
  it('permite repetir el refuse_sale por confianza baja sin terminar a Marin', () => {
    fc.assert(
      fc.property(arbPlayingGameState, fc.integer({ min: 1, max: 5 }), (base, repeats) => {
        let state: GameState = {
          ...base,
          npcs: { ...base.npcs, marin: { ...base.npcs.marin, terminated: false } },
        };

        for (let i = 0; i < repeats; i += 1) {
          state = executeAction(
            state,
            'marin',
            'refuse_sale',
            { action: 'refuse_sale' },
            { refusalTrigger: 'low_trust' },
          );
          expect(state.npcs.marin.terminated).toBe(false);
          expect(state.gameStatus).toBe('playing');
        }
      }),
    );
  });
});
