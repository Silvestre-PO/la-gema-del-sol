import { describe, expect, it } from 'vitest';

import type { GameState, NpcState } from '@shared/types/game-state';
import type { NpcId } from '@shared/types/npc-action';

import {
  ALDOR_MESSAGE_LIMIT,
  KAELEN_FAILED_ATTEMPTS_LIMIT,
  MARIN_MESSAGE_LIMIT,
  SESSION_MESSAGE_CAP,
  checkNpcLimit,
  checkSessionCap,
  isBlocked,
} from './interaction-limiter';

/** Ejemplos concretos de frontera. Las properties 6 y 23 viven en la tarea 4.10. */

function npc(patch: Partial<NpcState> = {}): NpcState {
  return { trust: 50, mood: 'neutral', messageCount: 0, memory: [], pendingGossip: [], ...patch };
}

function state(counts: Partial<Record<NpcId, number>>, gateOpen = false): GameState {
  return {
    sessionId: 's',
    currentMap: 'pueblo',
    playerGold: 10,
    inventory: [],
    gateOpen,
    gameStatus: 'playing',
    npcs: {
      marin: npc({ messageCount: counts.marin ?? 0 }),
      aldor: npc({ messageCount: counts.aldor ?? 0 }),
      kaelen: npc({ messageCount: counts.kaelen ?? 0 }),
    },
    stats: { totalMessages: 0, startTime: 0, favorableActions: [] },
    createdAt: 0,
    updatedAt: 0,
    ttl: 0,
  };
}

const OPEN = { gateOpen: true };
const CLOSED = { gateOpen: false };

describe('checkNpcLimit', () => {
  it('no limita a Marin en el mensaje anterior al limite', () => {
    const result = checkNpcLimit('marin', npc({ messageCount: MARIN_MESSAGE_LIMIT - 1 }), CLOSED);

    expect(result.limited).toBe(false);
    expect(result.forcedAction).toBeUndefined();
  });

  it('fuerza refuse_sale con disparador message_limit al alcanzar los 10 mensajes', () => {
    const result = checkNpcLimit('marin', npc({ messageCount: MARIN_MESSAGE_LIMIT }), CLOSED);

    expect(result).toEqual({
      limited: true,
      forcedAction: 'refuse_sale',
      refusalTrigger: 'message_limit',
    });
  });

  it('no limita a Marin si ya vendio o regalo la antorcha', () => {
    const resolved = npc({ messageCount: MARIN_MESSAGE_LIMIT + 5, hasSold: true });

    expect(checkNpcLimit('marin', resolved, CLOSED).limited).toBe(false);
  });

  it('fuerza attack_player al alcanzar los 8 mensajes con el porton cerrado', () => {
    const result = checkNpcLimit('aldor', npc({ messageCount: ALDOR_MESSAGE_LIMIT }), CLOSED);

    expect(result).toEqual({ limited: true, forcedAction: 'attack_player' });
  });

  it('no ataca cuando el porton ya esta abierto', () => {
    const past = npc({ messageCount: ALDOR_MESSAGE_LIMIT + 3 });

    expect(checkNpcLimit('aldor', past, OPEN).limited).toBe(false);
  });

  it('fuerza refuse de Kaelen al tercer intento fallido', () => {
    const riddle = {
      riddleText: 'r',
      expectedAnswer: 'a',
      resolved: false,
      failedAttempts: KAELEN_FAILED_ATTEMPTS_LIMIT,
    };

    expect(checkNpcLimit('kaelen', npc({ activeRiddle: riddle }), CLOSED)).toEqual({
      limited: true,
      forcedAction: 'refuse',
    });
  });

  it('no limita a Kaelen sin acertijo activo ni con acertijo resuelto', () => {
    const solved = { riddleText: 'r', expectedAnswer: 'a', resolved: true, failedAttempts: 9 };

    expect(checkNpcLimit('kaelen', npc(), CLOSED).limited).toBe(false);
    expect(checkNpcLimit('kaelen', npc({ activeRiddle: solved }), CLOSED).limited).toBe(false);
  });
});

describe('checkSessionCap', () => {
  it('suma los tres contadores y no topa por debajo de 21', () => {
    expect(checkSessionCap(state({ marin: 9, aldor: 8, kaelen: 3 }))).toEqual({
      capped: false,
      total: 20,
    });
  });

  it('topa exactamente en 21 mensajes totales', () => {
    expect(checkSessionCap(state({ marin: 10, aldor: 8, kaelen: 3 }))).toEqual({
      capped: true,
      total: SESSION_MESSAGE_CAP,
    });
  });
});

describe('isBlocked', () => {
  it('bloquea solo con terminated === true', () => {
    expect(isBlocked(npc({ terminated: true }))).toBe(true);
    expect(isBlocked(npc({ terminated: false }))).toBe(false);
    expect(isBlocked(npc({ hasSold: true }))).toBe(false);
  });
});
