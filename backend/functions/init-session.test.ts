import { describe, expect, it, vi } from 'vitest';

import type { GameState } from '@shared/types/game-state';

import { SessionPersistenceError, type SessionStore } from '../shared/dynamo-client';
import { createLogger } from '../shared/logger';
import { createInitSessionHandler } from './init-session';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const NOW_MS = 1_700_000_000_000;
const ORIGIN = 'https://d123abc.cloudfront.net';

function createStore(overrides: Partial<SessionStore> = {}) {
  const createSession = vi.fn<SessionStore['createSession']>().mockResolvedValue(undefined);
  const store: SessionStore = {
    getSession: vi.fn<SessionStore['getSession']>().mockResolvedValue(null),
    createSession,
    updateAfterInteraction: vi.fn<SessionStore['updateAfterInteraction']>().mockResolvedValue(undefined),
    ...overrides,
  };
  return { store, createSession };
}

function createHandler(store: SessionStore, sink: (line: string) => void = () => {}) {
  return createInitSessionHandler({
    store,
    now: () => NOW_MS,
    env: { ALLOWED_ORIGIN: ORIGIN },
    logger: createLogger({ sink, clock: () => NOW_MS }),
  });
}

describe('init-session', () => {
  it('devuelve y persiste el estado canonico inicial', async () => {
    const { store, createSession } = createStore();

    const result = await createHandler(store)();

    expect(result.statusCode).toBe(200);
    const body = JSON.parse(result.body) as { sessionId: string; state: GameState };
    expect(body.state).toEqual({
      sessionId: body.sessionId,
      currentMap: 'pueblo',
      playerGold: 10,
      inventory: [],
      gateOpen: false,
      gameStatus: 'playing',
      npcs: {
        marin: {
          trust: 50,
          mood: 'neutral',
          messageCount: 0,
          memory: [],
          terminated: false,
          pendingGossip: [],
          hasSold: false,
          currentPrice: 8,
        },
        aldor: {
          trust: 50,
          mood: 'neutral',
          messageCount: 0,
          memory: [],
          terminated: false,
          pendingGossip: [],
        },
        kaelen: {
          trust: 50,
          mood: 'neutral',
          messageCount: 0,
          memory: [],
          terminated: false,
          pendingGossip: [],
        },
      },
      stats: { totalMessages: 0, startTime: NOW_MS, favorableActions: [] },
      createdAt: NOW_MS,
      updatedAt: NOW_MS,
      ttl: Math.floor(NOW_MS / 1000) + 60 * 60,
    });
    expect(body.state.npcs.kaelen.activeRiddle).toBeUndefined();
    expect(createSession).toHaveBeenCalledWith(body.sessionId, body.state);
  });

  it('genera un sessionId con formato UUID v4', async () => {
    const { store } = createStore();

    const result = await createHandler(store)();

    const { sessionId } = JSON.parse(result.body) as { sessionId: string };
    expect(sessionId).toMatch(UUID_V4);
  });

  it('genera sessionIds distintos en llamadas sucesivas', async () => {
    const { store } = createStore();
    const handler = createHandler(store);

    const ids = await Promise.all(
      [1, 2, 3].map(async () => {
        const result = await handler();
        return (JSON.parse(result.body) as { sessionId: string }).sessionId;
      }),
    );

    expect(new Set(ids).size).toBe(3);
  });

  it('restringe el origen CORS al configurado, sin comodin', async () => {
    const { store } = createStore();

    const result = await createHandler(store)();

    expect(result.headers?.['Access-Control-Allow-Origin']).toBe(ORIGIN);
    expect(JSON.stringify(result.headers)).not.toContain('"*"');
  });

  it('ante fallo de persistencia responde 500 generico y loguea el error', async () => {
    const failure = new SessionPersistenceError('No se pudo crear la sesion s-1');
    const { store } = createStore({
      createSession: vi.fn<SessionStore['createSession']>().mockRejectedValue(failure),
    });
    const lines: string[] = [];

    const result = await createHandler(store, (line) => lines.push(line))();

    expect(result.statusCode).toBe(500);
    expect(JSON.parse(result.body)).toEqual({ error: 'No se pudo crear la sesion' });
    expect(result.body).not.toContain('stack');
    expect(result.body).not.toContain('SessionPersistenceError');
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0] ?? '{}')).toMatchObject({
      level: 'ERROR',
      event: 'error',
      error: 'SessionPersistenceError: No se pudo crear la sesion s-1',
    });
  });
});
