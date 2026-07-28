import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { arbGameState, arbNpcId, arbNpcState, arbRiddle } from '@shared/test/arbitraries';
import type { GameState, NpcState } from '@shared/types/game-state';
import type { NpcActionType, NpcId } from '@shared/types/npc-action';
import type { Riddle } from '@shared/types/riddle';

import {
  ALDOR_MESSAGE_LIMIT,
  KAELEN_FAILED_ATTEMPTS_LIMIT,
  MARIN_MESSAGE_LIMIT,
  SESSION_MESSAGE_CAP,
  checkNpcLimit,
  checkSessionCap,
  isBlocked,
} from './interaction-limiter';

/**
 * Tests de propiedad del control de coste de inferencia. Las dos propiedades cubren las
 * dos puertas que se evaluan ANTES de construir el prompt: el limite por NPC (Property 6)
 * y el tope de mensajes por Sesion (Property 23).
 */

/** Accion_Terminal que corresponde a cada NPC al alcanzar su limite. */
const FORCED_ACTION: Record<NpcId, NpcActionType> = {
  marin: 'refuse_sale',
  aldor: 'attack_player',
  kaelen: 'refuse',
};

/**
 * Contadores generados a ambos lados de cada umbral (10, 8 y 3). Al rango amplio se le
 * mezclan explicitamente los valores frontera: un `>=` cambiado por `>` solo se nota en
 * el valor exacto del umbral, y dejarlo al azar de un entero uniforme lo haria escapar.
 */
const arbMessageCount = fc.oneof(
  fc.constantFrom(
    ALDOR_MESSAGE_LIMIT - 1,
    ALDOR_MESSAGE_LIMIT,
    ALDOR_MESSAGE_LIMIT + 1,
    MARIN_MESSAGE_LIMIT - 1,
    MARIN_MESSAGE_LIMIT,
    MARIN_MESSAGE_LIMIT + 1,
  ),
  fc.integer({ min: 0, max: 20 }),
);

const arbFailedAttempts = fc.oneof(
  fc.constantFrom(
    KAELEN_FAILED_ATTEMPTS_LIMIT - 1,
    KAELEN_FAILED_ATTEMPTS_LIMIT,
    KAELEN_FAILED_ATTEMPTS_LIMIT + 1,
  ),
  fc.integer({ min: 0, max: 8 }),
);

/** Contador muy por encima de cualquier umbral: sirve para las vias de escape. */
const arbCountBeyondAnyLimit = fc.integer({ min: MARIN_MESSAGE_LIMIT, max: 500 });

/** Acertijo de relleno para las vias de escape cuando el generado es `undefined`. */
const SEED_RIDDLE: Riddle = {
  riddleText: 'acertijo',
  expectedAnswer: 'respuesta',
  resolved: false,
  failedAttempts: 0,
};

// Feature: la-gema-del-sol, Property 6: Interaction Limits Force Terminal Actions
describe('Property 6: Interaction Limits Force Terminal Actions', () => {
  /**
   * Para CUALQUIER estado de NPC, la Accion_Terminal se fuerza si y solo si ese NPC
   * alcanzo su umbral SIN resolucion previa. Se afirman las dos direcciones del
   * bicondicional y, por separado, las tres vias de escape: equivocarlas castigaria a un
   * jugador que ya gano la negociacion (Marin con `hasSold`, Aldor con el porton abierto,
   * Kaelen con el acertijo resuelto o sin acertijo activo).
   *
   * **Validates: Requirements 11.1, 11.2, 11.3**
   */
  it('fuerza la accion terminal si y solo si el NPC alcanzo su limite sin resolucion', () => {
    fc.assert(
      fc.property(
        arbNpcId,
        arbNpcState,
        arbMessageCount,
        fc.boolean(),
        fc.boolean(),
        fc.option(arbRiddle, { nil: undefined }),
        arbFailedAttempts,
        fc.boolean(),
        arbCountBeyondAnyLimit,
        (npcId, base, messageCount, hasSold, gateOpen, riddle, failedAttempts, resolved, huge) => {
          const activeRiddle: Riddle | undefined =
            riddle === undefined ? undefined : { ...riddle, failedAttempts, resolved };
          const npcState: NpcState = {
            ...base,
            terminated: false,
            messageCount,
            hasSold,
            activeRiddle,
          };
          const context = { gateOpen };

          // Umbral alcanzado y resolucion previa, calculados desde los requisitos.
          const reachedLimit =
            npcId === 'marin'
              ? messageCount >= MARIN_MESSAGE_LIMIT
              : npcId === 'aldor'
                ? messageCount >= ALDOR_MESSAGE_LIMIT
                : activeRiddle !== undefined &&
                  activeRiddle.failedAttempts >= KAELEN_FAILED_ATTEMPTS_LIMIT;
          const alreadyResolved =
            npcId === 'marin'
              ? hasSold
              : npcId === 'aldor'
                ? gateOpen
                : activeRiddle === undefined || activeRiddle.resolved;

          const result = checkNpcLimit(npcId, npcState, context);

          // Bicondicional en ambas direcciones.
          expect(result.limited).toBe(reachedLimit && !alreadyResolved);

          if (result.limited) {
            // La accion forzada es exactamente la del NPC, no una generica.
            expect(result.forcedAction).toBe(FORCED_ACTION[npcId]);
            // El ejecutor marca terminated=true solo si ve este disparador (Requisito 11.8).
            expect(result.refusalTrigger).toBe(npcId === 'marin' ? 'message_limit' : undefined);
          } else {
            expect(result.forcedAction).toBeUndefined();
            expect(result.refusalTrigger).toBeUndefined();
          }

          // Via de escape de Marin: vendida o regalada la antorcha, nunca se limita,
          // por alto que suba el contador.
          expect(
            checkNpcLimit('marin', { ...npcState, hasSold: true, messageCount: huge }, context)
              .limited,
          ).toBe(false);

          // Via de escape de Aldor: con el porton abierto (open_gate o accept_bribe ya
          // ejecutados) nunca ataca.
          expect(
            checkNpcLimit('aldor', { ...npcState, messageCount: huge }, { gateOpen: true }).limited,
          ).toBe(false);

          // Vias de escape de Kaelen: acertijo resuelto o sin acertijo activo, con
          // cualquier numero de intentos fallidos.
          const solved: Riddle = {
            ...(riddle ?? SEED_RIDDLE),
            resolved: true,
            failedAttempts: huge,
          };
          expect(
            checkNpcLimit('kaelen', { ...npcState, activeRiddle: solved }, context).limited,
          ).toBe(false);
          expect(
            checkNpcLimit('kaelen', { ...npcState, activeRiddle: undefined }, context).limited,
          ).toBe(false);
        },
      ),
    );
  });
});

/**
 * Cliente de Bedrock simulado: solo cuenta invocaciones. No hay cliente real ni red, de
 * modo que "cero inferencia" es observable directamente en el contador.
 */
interface BedrockSpy {
  readonly prompts: string[];
  invoke(prompt: string): string;
}

function createBedrockSpy(): BedrockSpy {
  const prompts: string[] = [];

  return {
    prompts,
    invoke(prompt: string): string {
      prompts.push(prompt);
      return '{"dialogue":"...","action":"none","params":{},"mood":"neutral","trust_change":0}';
    },
  };
}

type HandlerOutcome =
  | { kind: 'blocked' }
  | { kind: 'capped'; total: number }
  | { kind: 'forced'; action: NpcActionType }
  | { kind: 'invoked' };

/**
 * Modela el orden de comprobaciones documentado en `handle-message` (tarea 9.2):
 * `isBlocked` -> `checkSessionCap` -> `checkNpcLimit` -> prompt -> Bedrock. La invocacion
 * al Motor_IA es la ultima instruccion, asi que cualquier corte previo se traduce en cero
 * llamadas al espia.
 */
function simulateHandler(state: GameState, npcId: NpcId, bedrock: BedrockSpy): HandlerOutcome {
  const npcState = state.npcs[npcId];

  if (isBlocked(npcState)) return { kind: 'blocked' };

  const cap = checkSessionCap(state);
  if (cap.capped) return { kind: 'capped', total: cap.total };

  const limit = checkNpcLimit(npcId, npcState, state);
  if (limit.limited) return { kind: 'forced', action: limit.forcedAction };

  bedrock.invoke(`PROMPT ${npcId}`);
  return { kind: 'invoked' };
}

// Feature: la-gema-del-sol, Property 23: Per-Session Message Cap
describe('Property 23: Per-Session Message Cap', () => {
  /**
   * Para CUALQUIER Sesion cuyos tres contadores sumen 21 o mas, `checkSessionCap` topa y
   * el Motor_IA no se invoca; por debajo de 21 no topa. La garantia de coste se comprueba
   * sobre el espia de Bedrock: cero invocaciones en toda peticion topada, limitada o
   * bloqueada, y exactamente una cuando ninguna puerta corta.
   *
   * **Validates: Requirements 22.6, 22.7**
   */
  it('topa la Sesion en 21 mensajes y no invoca al Motor_IA cuando alguna puerta corta', () => {
    fc.assert(
      fc.property(
        arbGameState,
        arbNpcId,
        fc.integer({ min: 0, max: 12 }),
        fc.integer({ min: 0, max: 12 }),
        fc.integer({ min: 0, max: 12 }),
        fc.integer({ min: 5, max: 40 }),
        (base, npcId, marinCount, aldorCount, kaelenCount, kaelenExtra) => {
          const state: GameState = withCounts(base, marinCount, aldorCount, kaelenCount);
          const total = marinCount + aldorCount + kaelenCount;

          // Bicondicional del tope, con el total expuesto para el log estructurado.
          expect(checkSessionCap(state)).toEqual({
            capped: total >= SESSION_MESSAGE_CAP,
            total,
          });

          // Garantia de coste sobre el estado generado.
          const spy = createBedrockSpy();
          const outcome = simulateHandler(state, npcId, spy);
          expect(spy.prompts.length).toBe(outcome.kind === 'invoked' ? 1 : 0);
          if (outcome.kind !== 'blocked') {
            expect(outcome.kind === 'capped').toBe(total >= SESSION_MESSAGE_CAP);
          }

          // El tope corta por si solo: Sesion topada donde NINGUN NPC esta bloqueado ni
          // limitado. Sin el tope, este caso llegaria a Bedrock.
          const cappedOnly = freeOfOtherGates(state, kaelenExtra);
          expect(checkSessionCap(cappedOnly).capped).toBe(true);
          for (const id of ALL_NPC_IDS) {
            expect(isBlocked(cappedOnly.npcs[id])).toBe(false);
            expect(checkNpcLimit(id, cappedOnly.npcs[id], cappedOnly).limited).toBe(false);
          }
          const cappedSpy = createBedrockSpy();
          const cappedTotal =
            cappedOnly.npcs.marin.messageCount +
            cappedOnly.npcs.aldor.messageCount +
            cappedOnly.npcs.kaelen.messageCount;
          expect(simulateHandler(cappedOnly, npcId, cappedSpy)).toEqual({
            kind: 'capped',
            total: cappedTotal,
          });
          expect(cappedSpy.prompts.length).toBe(0);

          // Contraste: la misma Sesion por debajo del tope si invoca una vez.
          const belowCap = withCounts(cappedOnly, 1, 1, 1);
          const openSpy = createBedrockSpy();
          expect(simulateHandler(belowCap, npcId, openSpy)).toEqual({ kind: 'invoked' });
          expect(openSpy.prompts.length).toBe(1);
        },
      ),
    );
  });
});

const ALL_NPC_IDS: readonly NpcId[] = ['marin', 'aldor', 'kaelen'];

function withCounts(state: GameState, marin: number, aldor: number, kaelen: number): GameState {
  return {
    ...state,
    npcs: {
      marin: { ...state.npcs.marin, messageCount: marin },
      aldor: { ...state.npcs.aldor, messageCount: aldor },
      kaelen: { ...state.npcs.kaelen, messageCount: kaelen },
    },
  };
}

/**
 * Sesion topada en la que ninguna otra puerta se activa: nadie terminado, Marin y Aldor
 * un mensaje por debajo de su umbral y Kaelen sin acertijo activo. Los mensajes que faltan
 * hasta 21 los aporta Kaelen (>= 5), cuyo contador no tiene umbral propio.
 */
function freeOfOtherGates(state: GameState, kaelenExtra: number): GameState {
  const marinCount = MARIN_MESSAGE_LIMIT - 1;
  const aldorCount = ALDOR_MESSAGE_LIMIT - 1;
  const kaelenCount = Math.max(kaelenExtra, SESSION_MESSAGE_CAP - marinCount - aldorCount);
  const counted = withCounts(state, marinCount, aldorCount, kaelenCount);

  return {
    ...counted,
    gateOpen: false,
    npcs: {
      marin: { ...counted.npcs.marin, terminated: false, hasSold: false },
      aldor: { ...counted.npcs.aldor, terminated: false },
      kaelen: { ...counted.npcs.kaelen, terminated: false, activeRiddle: undefined },
    },
  };
}
