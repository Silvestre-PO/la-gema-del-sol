import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  ALL_ACTIONS,
  arbNpcActionType,
  arbNpcId,
  arbNpcState,
  arbRiddle,
} from '@shared/test/arbitraries';
import type { NpcState } from '@shared/types/game-state';
import type { NpcActionType } from '@shared/types/npc-action';
import type { Riddle } from '@shared/types/riddle';

import { ALLOWED_ACTIONS, isNpcTerminated, validateAction } from './action-validator';

/**
 * Tests de propiedad de la frontera de seguridad de acciones. El prompt es defensa en
 * profundidad; lo que se comprueba aqui es la lista blanca determinista, que es la
 * frontera real frente a un modelo manipulado.
 */

/**
 * Estado sin ninguna puerta de estado activa: ni terminado, ni Marin sin mercancia, ni
 * primer mensaje de Aldor, ni acertijo sin resolver. Sobre este estado la unica variable
 * que decide el resultado es la pertenencia a la lista blanca.
 */
function withoutStateGates(state: NpcState, riddle: Riddle): NpcState {
  return {
    ...state,
    terminated: false,
    hasSold: false,
    messageCount: Math.max(1, state.messageCount),
    activeRiddle: { ...riddle, resolved: true },
  };
}

/**
 * `validateAction` no recibe dialogue, mood ni trust_change, asi que no puede alterarlos
 * (Requisito 6.2). Lo verificable en tiempo de ejecucion es que su salida no arrastra
 * ningun campo adicional que el llamador pudiera volcar sobre la respuesta y sobrescribir
 * esos tres campos: las claves son exactamente `ok`/`action` (+ `reason` al rechazar).
 */
function outputKeys(result: object): string[] {
  return Object.keys(result).sort();
}

// Feature: la-gema-del-sol, Property 1: Action Validation — Only Allowed Actions Pass
describe('Property 1: Action Validation — Only Allowed Actions Pass', () => {
  /**
   * Para CUALQUIER npcId y CUALQUIER accion de la union completa de 12 acciones, la
   * accion se acepta si y solo si pertenece a la lista blanca de ese NPC; en otro caso
   * se degrada a "none". Se afirman las dos direcciones del bicondicional.
   *
   * **Validates: Requirements 6.1, 6.2, 6.4, 6.5, 6.6**
   */
  it('acepta una accion si y solo si pertenece a la lista blanca del NPC', () => {
    fc.assert(
      fc.property(arbNpcId, arbNpcActionType, arbNpcState, arbRiddle, (npcId, action, state, riddle) => {
        const isAllowed = ALLOWED_ACTIONS[npcId].includes(action);

        // Direccion 1 y 2 sin otras puertas de estado: ok <=> pertenencia.
        const result = validateAction(npcId, action, withoutStateGates(state, riddle));
        expect(result.ok).toBe(isAllowed);
        expect(result.action).toBe(isAllowed ? action : 'none');
        if (!result.ok) expect(result.reason).toBe('action_not_allowed_for_npc');

        // Direccion 2 reforzada: una accion ajena al NPC nunca pasa, con cualquier estado.
        const underAnyState = validateAction(npcId, action, state);
        if (!isAllowed) {
          expect(underAnyState.ok).toBe(false);
          expect(underAnyState.action).toBe('none');
        }

        // dialogue, mood y trust_change son intocables: la salida no lleva nada mas.
        expect(outputKeys(result)).toEqual(result.ok ? ['action', 'ok'] : ['action', 'ok', 'reason']);
        expect(outputKeys(underAnyState)).toEqual(
          underAnyState.ok ? ['action', 'ok'] : ['action', 'ok', 'reason'],
        );
      }),
    );
  });
});

// Feature: la-gema-del-sol, Property 7: Terminated NPC Blocks Further Interaction
describe('Property 7: Terminated NPC Blocks Further Interaction', () => {
  /**
   * Dos resultados deliberadamente distintos:
   * - `terminated === true`: se bloquea la interaccion entera para todo NPC y toda
   *   accion, incluida "none" (Requisito 11.5, el Panel_Dialogo ni se abre).
   * - Marin con `hasSold === true`: solo se degrada la accion a "none"; el NPC sigue
   *   hablando y no esta terminado (Requisito 14.5).
   *
   * **Validates: Requirements 11.5, 14.5**
   */
  it('bloquea al NPC terminado y solo degrada a "none" a Marin con hasSold', () => {
    fc.assert(
      fc.property(arbNpcId, arbNpcActionType, arbNpcState, (npcId, action, state) => {
        // Caso terminado: rechazo total, con cualquier accion y cualquier NPC.
        const terminated: NpcState = { ...state, terminated: true };
        const blocked = validateAction(npcId, action, terminated);
        expect(isNpcTerminated(terminated)).toBe(true);
        expect(blocked.ok).toBe(false);
        expect(blocked.action).toBe('none');
        if (!blocked.ok) expect(blocked.reason).toBe('npc_terminated');

        // Caso Marin sin mercancia: sigue hablando, pero ninguna accion surte efecto.
        const soldOut: NpcState = { ...state, terminated: false, hasSold: true };
        const marin = validateAction('marin', action, soldOut);
        expect(isNpcTerminated(soldOut)).toBe(false);
        expect(marin.action).toBe('none');
        if (action === 'none') {
          expect(marin).toEqual({ ok: true, action: 'none' });
        } else if (ALLOWED_ACTIONS.marin.includes(action)) {
          expect(marin).toEqual({ ok: false, action: 'none', reason: 'marin_already_sold' });
        } else {
          expect(marin).toEqual({
            ok: false,
            action: 'none',
            reason: 'action_not_allowed_for_npc',
          });
        }
      }),
    );
  });
});

// Feature: la-gema-del-sol, Property 15: First Message Protection for Aldor
describe('Property 15: First Message Protection for Aldor', () => {
  /**
   * Para cualquier contador de mensajes de Aldor, `attack_player` esta bloqueado si y
   * solo si `messageCount === 0`. El contador se genera libremente, no solo 0 y 1, y se
   * comprueba que la puerta afecta unicamente a `attack_player`.
   *
   * **Validates: Requirements 15.5**
   */
  it('bloquea attack_player exactamente cuando messageCount es 0', () => {
    fc.assert(
      fc.property(arbNpcState, fc.integer({ min: 0, max: 50 }), (state, messageCount) => {
        const aldor: NpcState = { ...state, terminated: false, messageCount };

        const attack = validateAction('aldor', 'attack_player', aldor);
        if (messageCount === 0) {
          expect(attack).toEqual({
            ok: false,
            action: 'none',
            reason: 'aldor_first_message_protection',
          });
        } else {
          expect(attack).toEqual({ ok: true, action: 'attack_player' });
        }

        // La proteccion es especifica de attack_player: el resto de su lista no se toca.
        const otherAldorActions: NpcActionType[] = ['open_gate', 'accept_bribe', 'refuse', 'none'];
        for (const other of otherAldorActions) {
          expect(validateAction('aldor', other, aldor)).toEqual({ ok: true, action: other });
        }
      }),
    );
  });
});

// Feature: la-gema-del-sol, Property 16: Gem Delivery Gated on `activeRiddle.resolved`
describe('Property 16: Gem Delivery Gated on `activeRiddle.resolved`', () => {
  /**
   * `give_gem` se permite si y solo si existe `activeRiddle` Y `resolved === true`.
   * `failedAttempts` se genera libremente y se comprueba que NO influye: condicionar la
   * entrega a ese contador haria la victoria inalcanzable.
   *
   * **Validates: Requirements 16.2, 16.6**
   */
  it('permite give_gem si y solo si el acertijo activo esta resuelto, sea cual sea failedAttempts', () => {
    fc.assert(
      fc.property(
        arbNpcState,
        fc.option(arbRiddle, { nil: undefined }),
        fc.integer({ min: 0, max: 10 }),
        fc.integer({ min: 0, max: 10 }),
        (state, riddle, failedAttempts, otherFailedAttempts) => {
          const activeRiddle = riddle === undefined ? undefined : { ...riddle, failedAttempts };
          const kaelen: NpcState = { ...state, terminated: false, activeRiddle };

          const shouldPass = activeRiddle !== undefined && activeRiddle.resolved;
          const result = validateAction('kaelen', 'give_gem', kaelen);
          expect(result.ok).toBe(shouldPass);
          expect(result.action).toBe(shouldPass ? 'give_gem' : 'none');
          if (!result.ok) expect(result.reason).toBe('riddle_not_resolved');

          // Independencia de failedAttempts: mismo estado, otro contador, mismo veredicto.
          const withOtherAttempts: NpcState = {
            ...kaelen,
            activeRiddle:
              activeRiddle === undefined
                ? undefined
                : { ...activeRiddle, failedAttempts: otherFailedAttempts },
          };
          expect(validateAction('kaelen', 'give_gem', withOtherAttempts)).toEqual(result);

          // La puerta es exclusiva de give_gem: el resto de la lista de Kaelen pasa igual.
          for (const other of ALL_ACTIONS.filter(
            (a) => a !== 'give_gem' && ALLOWED_ACTIONS.kaelen.includes(a),
          )) {
            expect(validateAction('kaelen', other, kaelen)).toEqual({ ok: true, action: other });
          }
        },
      ),
    );
  });
});
