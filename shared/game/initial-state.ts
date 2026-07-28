import type { GameState, NpcId, NpcState } from '../types/index';

/**
 * Fuente unica del estado canonico inicial de una sesion, compartida por la Lambda
 * `init-session`, la restauracion de `get-state`, el arranque local del frontend y los
 * tests (Requisitos 3.1, 3.2, 7.1, 9.5, 12.1, 14.1).
 */

export const INITIAL_GOLD = 10;
export const INITIAL_TRUST = 50;
export const MARIN_INITIAL_PRICE = 8;
export const SESSION_TTL_SECONDS = 60 * 60;

/** Estado canonico inicial de un NPC (Requisitos 7.1, 14.1). */
export function createInitialNpcState(npcId: NpcId): NpcState {
  const base: NpcState = {
    trust: INITIAL_TRUST,
    mood: 'neutral',
    messageCount: 0,
    memory: [],
    terminated: false,
    pendingGossip: [],
  };

  return npcId === 'marin'
    ? { ...base, hasSold: false, currentPrice: MARIN_INITIAL_PRICE }
    : base;
}

/**
 * Estado canonico inicial de una sesion: valor de referencia para la Propiedad 11
 * (Requisitos 3.1, 3.2, 7.1, 9.5, 14.1).
 */
export function createInitialGameState(sessionId: string, now = 0): GameState {
  return {
    sessionId,
    currentMap: 'pueblo',
    playerGold: INITIAL_GOLD,
    inventory: [],
    gateOpen: false,
    gameStatus: 'playing',
    npcs: {
      marin: createInitialNpcState('marin'),
      aldor: createInitialNpcState('aldor'),
      kaelen: createInitialNpcState('kaelen'),
    },
    stats: {
      totalMessages: 0,
      startTime: now,
      favorableActions: [],
    },
    createdAt: now,
    updatedAt: now,
    // DynamoDB espera el TTL en segundos epoch.
    ttl: Math.floor(now / 1000) + SESSION_TTL_SECONDS,
  };
}
