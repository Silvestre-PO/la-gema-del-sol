/**
 * Integration tests para los Lambda handlers.
 *
 * A diferencia de los tests unitarios (handle-message.test.ts, init-session.test.ts,
 * dynamo-client.test.ts), estos tests ejercitan el flujo completo a traves de ambos
 * handlers con un store en memoria compartido, verificando:
 *
 * 1. Session CRUD: init → message → verificar TTL y atomicidad de TransactWriteItems
 * 2. Idempotencia: clientMessageSeq duplicado no invoca al Motor_IA
 * 3. Rechazo antes de inferencia: mensajes invalidos (oversized, whitespace-only)
 * 4. Session cap: 429 con cero invocaciones de Bedrock
 *
 * Validates: Requirements 12.2, 12.7, 22.2, 22.6, 22.7
 */

import { describe, expect, it, vi } from 'vitest';

import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';

import { SESSION_TTL_SECONDS, createInitialGameState } from '@shared/game/initial-state';
import type { SendMessageResponse } from '@shared/types/api-contracts';
import type { ConversationMessage, GameState } from '@shared/types/game-state';
import type { NpcId } from '@shared/types/npc-action';

import type { InteractionUpdate, SessionStore } from '../shared/dynamo-client';
import { createLogger } from '../shared/logger';
import { createHandleMessageHandler } from './handle-message';
import { createInitSessionHandler } from './init-session';

const NOW = 1_700_000_000_000;
const ORIGIN = 'https://d123.cloudfront.net';
const ENV: NodeJS.ProcessEnv = { ALLOWED_ORIGIN: ORIGIN };

// --- In-memory store que simula DynamoDB con atomicidad y TTL ---

interface InMemorySession {
  state: GameState;
  history: Record<NpcId, ConversationMessage[]>;
}

function createInMemoryStore(): SessionStore & { sessions: Map<string, InMemorySession> } {
  const sessions = new Map<string, InMemorySession>();

  return {
    sessions,
    async getSession(sessionId) {
      const session = sessions.get(sessionId);
      if (!session) return null;
      return {
        state: structuredClone(session.state),
        history: structuredClone(session.history),
      };
    },
    async createSession(sessionId, initialState) {
      sessions.set(sessionId, {
        state: structuredClone(initialState),
        history: { marin: [], aldor: [], kaelen: [] },
      });
    },
    async updateAfterInteraction(update: InteractionUpdate) {
      const session = sessions.get(update.sessionId);
      if (!session) throw new Error('Session not found');
      // Simula la condition expression de idempotencia
      const currentCount = session.state.npcs[update.npcId].messageCount;
      if (currentCount !== update.clientMessageSeq) {
        const { DuplicateInteractionError } = await import('../shared/dynamo-client');
        throw new DuplicateInteractionError(update.sessionId, update.npcId, update.clientMessageSeq);
      }
      // Escritura atomica: todo o nada
      session.state = structuredClone(update.state);
      session.history[update.npcId] = structuredClone(update.history) as ConversationMessage[];
    },
  };
}

function eventOf(body: unknown): APIGatewayProxyEvent {
  return { body: JSON.stringify(body) } as unknown as APIGatewayProxyEvent;
}

function modelReply(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    dialogue: '¡Bienvenido, aventurero!',
    action: 'none',
    params: {},
    mood: 'neutral',
    trust_change: 5,
    memory: 'Saludo inicial',
    ...overrides,
  });
}

describe('Lambda Integration: Session CRUD con TTL y atomicidad', () => {
  it('init-session crea una sesion con TTL correcto y handle-message la lee y actualiza atomicamente', async () => {
    const store = createInMemoryStore();
    const invoke = vi.fn(async () => modelReply());

    // 1. Crear sesion via init-session
    const initHandler = createInitSessionHandler({
      store,
      now: () => NOW,
      env: ENV,
      logger: createLogger({ level: 'DEBUG', sink: () => {}, clock: () => NOW }),
    });
    const initResult = await initHandler();
    expect(initResult.statusCode).toBe(200);

    const { sessionId, state: initState } = JSON.parse(initResult.body);
    expect(sessionId).toBeDefined();

    // Verificar TTL en el estado persistido
    const expectedTtl = Math.floor(NOW / 1000) + SESSION_TTL_SECONDS;
    expect(initState.ttl).toBe(expectedTtl);

    // Verificar que el store contiene la sesion
    const persisted = store.sessions.get(sessionId);
    expect(persisted).toBeDefined();
    expect(persisted!.state.playerGold).toBe(10);
    expect(persisted!.state.npcs.marin.trust).toBe(50);

    // 2. Enviar un mensaje via handle-message
    const msgHandler = createHandleMessageHandler({
      store,
      invoke,
      now: () => NOW + 1000,
      env: ENV,
      logger: createLogger({ level: 'DEBUG', sink: () => {}, clock: () => NOW }),
    });

    const msgResult = await msgHandler(eventOf({
      sessionId,
      npcId: 'marin',
      message: 'Hola comerciante, que vendes?',
      clientMessageSeq: 0,
    }));

    expect(msgResult.statusCode).toBe(200);
    expect(invoke).toHaveBeenCalledTimes(1);

    // 3. Verificar que la actualizacion atomica se aplico
    const updated = store.sessions.get(sessionId)!;
    expect(updated.state.npcs.marin.messageCount).toBe(1);
    expect(updated.state.npcs.marin.trust).toBe(55); // 50 + 5
    expect(updated.state.stats.totalMessages).toBe(1);
    expect(updated.history.marin).toHaveLength(2); // player + npc
    expect(updated.history.marin[0]?.role).toBe('player');
    expect(updated.history.marin[1]?.role).toBe('npc');
  });

  it('multiples interacciones con distintos NPCs mantienen estado consistente', async () => {
    const store = createInMemoryStore();
    let callCount = 0;
    const invoke = vi.fn(async () => {
      callCount++;
      return modelReply({ trust_change: callCount * 2 });
    });

    const initHandler = createInitSessionHandler({
      store,
      now: () => NOW,
      env: ENV,
      logger: createLogger({ level: 'DEBUG', sink: () => {}, clock: () => NOW }),
    });
    const { sessionId } = JSON.parse((await initHandler()).body);

    const msgHandler = createHandleMessageHandler({
      store,
      invoke,
      now: () => NOW + 1000,
      env: ENV,
      logger: createLogger({ level: 'DEBUG', sink: () => {}, clock: () => NOW }),
    });

    // Enviar a Marin
    await msgHandler(eventOf({
      sessionId,
      npcId: 'marin',
      message: 'Hola Marin',
      clientMessageSeq: 0,
    }));

    // Enviar a Aldor
    await msgHandler(eventOf({
      sessionId,
      npcId: 'aldor',
      message: 'Hola Aldor',
      clientMessageSeq: 0,
    }));

    const state = store.sessions.get(sessionId)!.state;
    expect(state.npcs.marin.messageCount).toBe(1);
    expect(state.npcs.aldor.messageCount).toBe(1);
    expect(state.npcs.kaelen.messageCount).toBe(0);
    expect(state.stats.totalMessages).toBe(2);
    // Trust calculado por cada respuesta individual
    expect(state.npcs.marin.trust).toBe(52); // 50 + 2
    expect(state.npcs.aldor.trust).toBe(54); // 50 + 4
  });
});

describe('Lambda Integration: Idempotencia de clientMessageSeq', () => {
  it('entrega duplicada devuelve la respuesta almacenada sin segunda invocacion de Bedrock', async () => {
    const store = createInMemoryStore();
    const invoke = vi.fn(async () => modelReply({ dialogue: 'Primera respuesta' }));

    const initHandler = createInitSessionHandler({
      store,
      now: () => NOW,
      env: ENV,
      logger: createLogger({ level: 'DEBUG', sink: () => {}, clock: () => NOW }),
    });
    const { sessionId } = JSON.parse((await initHandler()).body);

    const msgHandler = createHandleMessageHandler({
      store,
      invoke,
      now: () => NOW + 1000,
      env: ENV,
      logger: createLogger({ level: 'DEBUG', sink: () => {}, clock: () => NOW }),
    });

    // Primera entrega: invoca Motor_IA
    const first = await msgHandler(eventOf({
      sessionId,
      npcId: 'marin',
      message: 'Hola',
      clientMessageSeq: 0,
    }));
    expect(first.statusCode).toBe(200);
    expect(invoke).toHaveBeenCalledTimes(1);
    const firstBody = JSON.parse(first.body) as SendMessageResponse;

    // Segunda entrega (duplicada): NO invoca Motor_IA
    const second = await msgHandler(eventOf({
      sessionId,
      npcId: 'marin',
      message: 'Hola',
      clientMessageSeq: 0,
    }));
    expect(second.statusCode).toBe(200);
    expect(invoke).toHaveBeenCalledTimes(1); // Sin llamada adicional
    const secondBody = JSON.parse(second.body) as SendMessageResponse;

    // Misma respuesta
    expect(secondBody.dialogue).toBe(firstBody.dialogue);
    expect(secondBody.action).toBe(firstBody.action);
    expect(secondBody.trustChange).toBe(firstBody.trustChange);

    // Estado no mutado por el duplicado
    const state = store.sessions.get(sessionId)!.state;
    expect(state.npcs.marin.messageCount).toBe(1);
  });
});

describe('Lambda Integration: Rechazo de mensajes invalidos sin inferencia', () => {
  it('mensaje de solo espacios se rechaza con 400 sin invocar Motor_IA ni leer sesion', async () => {
    const store = createInMemoryStore();
    const invoke = vi.fn(async () => modelReply());

    const initHandler = createInitSessionHandler({
      store,
      now: () => NOW,
      env: ENV,
      logger: createLogger({ level: 'DEBUG', sink: () => {}, clock: () => NOW }),
    });
    const { sessionId } = JSON.parse((await initHandler()).body);

    const msgHandler = createHandleMessageHandler({
      store,
      invoke,
      now: () => NOW,
      env: ENV,
      logger: createLogger({ level: 'DEBUG', sink: () => {}, clock: () => NOW }),
    });

    const result = await msgHandler(eventOf({
      sessionId,
      npcId: 'marin',
      message: '     ',
      clientMessageSeq: 0,
    }));

    expect(result.statusCode).toBe(400);
    expect(invoke).not.toHaveBeenCalled();
    // El estado no fue tocado
    const state = store.sessions.get(sessionId)!.state;
    expect(state.npcs.marin.messageCount).toBe(0);
  });

  it('mensaje oversized (>280 chars) se rechaza con 400 sin invocar Motor_IA', async () => {
    const store = createInMemoryStore();
    const invoke = vi.fn(async () => modelReply());

    const initHandler = createInitSessionHandler({
      store,
      now: () => NOW,
      env: ENV,
      logger: createLogger({ level: 'DEBUG', sink: () => {}, clock: () => NOW }),
    });
    const { sessionId } = JSON.parse((await initHandler()).body);

    const msgHandler = createHandleMessageHandler({
      store,
      invoke,
      now: () => NOW,
      env: ENV,
      logger: createLogger({ level: 'DEBUG', sink: () => {}, clock: () => NOW }),
    });

    const result = await msgHandler(eventOf({
      sessionId,
      npcId: 'marin',
      message: 'x'.repeat(281),
      clientMessageSeq: 0,
    }));

    expect(result.statusCode).toBe(400);
    expect(invoke).not.toHaveBeenCalled();
    // El estado no fue tocado
    const state = store.sessions.get(sessionId)!.state;
    expect(state.npcs.marin.messageCount).toBe(0);
  });
});

describe('Lambda Integration: Session cap (21 mensajes) devuelve 429', () => {
  it('sesion que alcanzo el cap responde 429 sin invocar Motor_IA', async () => {
    const store = createInMemoryStore();
    const invoke = vi.fn(async () => modelReply());

    // Crear sesion y saturar los contadores manualmente
    const initHandler = createInitSessionHandler({
      store,
      now: () => NOW,
      env: ENV,
      logger: createLogger({ level: 'DEBUG', sink: () => {}, clock: () => NOW }),
    });
    const { sessionId } = JSON.parse((await initHandler()).body);

    // Simular que la sesion ya alcanzo el cap (10 + 8 + 3 = 21)
    const session = store.sessions.get(sessionId)!;
    session.state.npcs.marin.messageCount = 10;
    session.state.npcs.marin.terminated = true;
    session.state.npcs.aldor.messageCount = 8;
    session.state.npcs.aldor.terminated = true;
    session.state.npcs.kaelen.messageCount = 3;
    session.state.npcs.kaelen.terminated = true;

    const msgHandler = createHandleMessageHandler({
      store,
      invoke,
      now: () => NOW + 5000,
      env: ENV,
      logger: createLogger({ level: 'DEBUG', sink: () => {}, clock: () => NOW }),
    });

    // Intentar enviar un mensaje mas — todos los NPCs tienen el cap
    const result = await msgHandler(eventOf({
      sessionId,
      npcId: 'marin',
      message: 'Un mensaje mas',
      clientMessageSeq: 10,
    }));

    // Debe ser rechazado: o 409 (terminated) o 429 (capped) — ambos sin inferencia
    expect([409, 429]).toContain(result.statusCode);
    expect(invoke).not.toHaveBeenCalled();
  });

  it('sesion con 21 mensajes totales distribuidos — ultimo mensaje rechazado con 429', async () => {
    const store = createInMemoryStore();
    const invoke = vi.fn(async () => modelReply());

    const initHandler = createInitSessionHandler({
      store,
      now: () => NOW,
      env: ENV,
      logger: createLogger({ level: 'DEBUG', sink: () => {}, clock: () => NOW }),
    });
    const { sessionId } = JSON.parse((await initHandler()).body);

    // Marin: 10 mensajes, Aldor: 8, Kaelen: 3 — total 21 = cap
    const session = store.sessions.get(sessionId)!;
    session.state.npcs.marin.messageCount = 10;
    session.state.npcs.marin.hasSold = true;
    session.state.npcs.aldor.messageCount = 8;
    session.state.npcs.kaelen.messageCount = 3;

    const msgHandler = createHandleMessageHandler({
      store,
      invoke,
      now: () => NOW + 5000,
      env: ENV,
      logger: createLogger({ level: 'DEBUG', sink: () => {}, clock: () => NOW }),
    });

    const result = await msgHandler(eventOf({
      sessionId,
      npcId: 'aldor',
      message: 'Un intento mas',
      clientMessageSeq: 8,
    }));

    expect(result.statusCode).toBe(429);
    expect(invoke).not.toHaveBeenCalled();
    // Estado no mutado
    expect(store.sessions.get(sessionId)!.state.npcs.aldor.messageCount).toBe(8);
  });
});
