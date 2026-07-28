import { describe, expect, it } from 'vitest';

import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';

import { createInitialGameState } from '@shared/game/initial-state';
import type { GetStateResponse } from '@shared/types/api-contracts';
import type { GameState } from '@shared/types/game-state';

import {
  type InteractionUpdate,
  SessionPersistenceError,
  type SessionSnapshot,
  type SessionStore,
} from '../shared/dynamo-client';
import { type Logger, createLogger } from '../shared/logger';
import { createGetStateHandler } from './get-state';

const EXISTING_ID = '11111111-1111-4111-8111-111111111111';
const FRESH_ID = '22222222-2222-4222-8222-222222222222';
const ORIGIN = 'https://d123.cloudfront.net';
const ENV: NodeJS.ProcessEnv = { ALLOWED_ORIGIN: ORIGIN };

function eventWith(sessionId?: string): APIGatewayProxyEvent {
  const queryStringParameters = sessionId === undefined ? null : { sessionId };
  return { queryStringParameters, pathParameters: null } as unknown as APIGatewayProxyEvent;
}

interface StoreSpy extends SessionStore {
  readonly created: Array<{ sessionId: string; state: GameState }>;
}

function fakeStore(snapshot: SessionSnapshot | null, failure?: Error): StoreSpy {
  const created: Array<{ sessionId: string; state: GameState }> = [];
  return {
    created,
    getSession: async () => {
      if (failure !== undefined) throw failure;
      return snapshot;
    },
    createSession: async (sessionId: string, state: GameState) => {
      created.push({ sessionId, state });
    },
    updateAfterInteraction: async (_update: InteractionUpdate) => undefined,
  };
}

function recordingLogger(lines: string[]): Logger {
  return createLogger({ level: 'DEBUG', sink: (line) => lines.push(line), clock: () => 0 });
}

function bodyOf(result: APIGatewayProxyResult): GetStateResponse {
  return JSON.parse(result.body) as GetStateResponse;
}

function savedSnapshot(): SessionSnapshot {
  const state = createInitialGameState(EXISTING_ID, 1_000);
  return {
    state: { ...state, playerGold: 2, gateOpen: true, currentMap: 'mazmorra' },
    history: {
      marin: [{ role: 'player', text: 'hola', timestamp: 1_000 }],
      aldor: [],
      kaelen: [],
    },
  };
}

describe('get-state', () => {
  it('devuelve el GameState y el historial intactos de una sesion existente', async () => {
    const snapshot = savedSnapshot();
    const store = fakeStore(snapshot);
    const handler = createGetStateHandler({ store, env: ENV, logger: recordingLogger([]) });

    const result = await handler(eventWith(EXISTING_ID));
    const body = bodyOf(result);

    expect(result.statusCode).toBe(200);
    expect(body.sessionId).toBe(EXISTING_ID);
    expect(body.isNewSession).toBe(false);
    expect(body.state).toEqual(snapshot.state);
    expect(body.history).toEqual(snapshot.history);
    expect(store.created).toHaveLength(0);
  });

  it('crea una sesion nueva y devuelve el nuevo sessionId cuando la sesion falta o expiro', async () => {
    const store = fakeStore(null);
    const handler = createGetStateHandler({
      store,
      env: ENV,
      logger: recordingLogger([]),
      newSessionId: () => FRESH_ID,
      now: () => 5_000,
    });

    const result = await handler(eventWith(EXISTING_ID));
    const body = bodyOf(result);

    expect(result.statusCode).toBe(200);
    expect(body.isNewSession).toBe(true);
    expect(body.sessionId).toBe(FRESH_ID);
    expect(body.sessionId).not.toBe(EXISTING_ID);
    expect(body.state).toEqual(createInitialGameState(FRESH_ID, 5_000));
    expect(body.history).toEqual({ marin: [], aldor: [], kaelen: [] });
    expect(store.created).toEqual([{ sessionId: FRESH_ID, state: body.state }]);
  });

  it('responde 400 sin tocar la persistencia si el sessionId falta o es invalido', async () => {
    const store = fakeStore(savedSnapshot());
    const handler = createGetStateHandler({ store, env: ENV, logger: recordingLogger([]) });
    const invalid = [
      eventWith(),
      eventWith('   '),
      eventWith('no-es-uuid'),
      eventWith('11111111-1111-1111-8111-111111111111'),
    ];

    for (const event of invalid) {
      const result = await handler(event);
      expect(result.statusCode).toBe(400);
      expect(bodyOf(result).sessionId).toBeUndefined();
    }
    expect(store.created).toHaveLength(0);
  });

  it('maneja un fallo de persistencia con 500 y sin filtrar detalles tecnicos', async () => {
    const failure = new SessionPersistenceError('fallo de lectura', new Error('Dynamo down'));
    const lines: string[] = [];
    const handler = createGetStateHandler({
      store: fakeStore(null, failure),
      env: ENV,
      logger: recordingLogger(lines),
    });

    const result = await handler(eventWith(EXISTING_ID));

    expect(result.statusCode).toBe(500);
    expect(result.body).not.toContain('Dynamo');
    expect(result.body).not.toContain('SessionPersistenceError');
    expect(lines.join('\n')).toContain(EXISTING_ID);
  });

  it('emite el origen CORS del entorno y nunca el comodin', async () => {
    const handler = createGetStateHandler({
      store: fakeStore(savedSnapshot()),
      env: ENV,
      logger: recordingLogger([]),
    });

    const headers = (await handler(eventWith(EXISTING_ID))).headers ?? {};

    expect(headers['Access-Control-Allow-Origin']).toBe(ORIGIN);
    expect(Object.values(headers)).not.toContain('*');
  });
});
