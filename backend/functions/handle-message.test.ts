import { describe, expect, it, vi } from 'vitest';

import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';

import { createInitialGameState } from '@shared/game/initial-state';
import { GOSSIP_TEMPLATES } from '@shared/types/agent-message';
import type { AgentMessage } from '@shared/types/agent-message';
import type { SendMessageResponse } from '@shared/types/api-contracts';
import type { ConversationMessage, GameState } from '@shared/types/game-state';
import type { NpcId } from '@shared/types/npc-action';

import {
  FALLBACK_RESPONSES,
  LIMIT_LOSE_REASONS,
  LIMIT_RESPONSES,
} from '../prompts/fallback-responses';
import { BedrockInvocationError } from '../shared/bedrock-client';
import {
  DuplicateInteractionError,
  type InteractionUpdate,
  SessionPersistenceError,
  type SessionSnapshot,
  type SessionStore,
} from '../shared/dynamo-client';
import { createLogger } from '../shared/logger';
import { createHandleMessageHandler } from './handle-message';

const SESSION_ID = '11111111-1111-4111-8111-111111111111';
const NOW = 1_700_000_000_000;
const ENV: NodeJS.ProcessEnv = { ALLOWED_ORIGIN: 'https://d123.cloudfront.net' };

interface StoreSpy extends SessionStore {
  readonly updates: InteractionUpdate[];
  reads: number;
}

/** Store en memoria. Cada snapshot de la cola atiende una lectura; el ultimo se repite. */
function fakeStore(
  snapshots: Array<SessionSnapshot | null>,
  updateError?: Error,
): StoreSpy {
  const queue = [...snapshots];
  const spy: StoreSpy = {
    updates: [],
    reads: 0,
    getSession: async () => {
      spy.reads += 1;
      return queue.length > 1 ? (queue.shift() ?? null) : (queue[0] ?? null);
    },
    createSession: async () => undefined,
    updateAfterInteraction: async (update) => {
      if (updateError !== undefined) throw updateError;
      spy.updates.push(update);
    },
  };
  return spy;
}

function snapshotOf(
  mutate: (state: GameState) => GameState = (state) => state,
  history: Partial<Record<NpcId, ConversationMessage[]>> = {},
): SessionSnapshot {
  return {
    state: mutate(createInitialGameState(SESSION_ID, NOW - 60_000)),
    history: { marin: [], aldor: [], kaelen: [], ...history },
  };
}

function withNpc(state: GameState, npcId: NpcId, patch: Partial<GameState['npcs'][NpcId]>): GameState {
  return { ...state, npcs: { ...state.npcs, [npcId]: { ...state.npcs[npcId], ...patch } } };
}

function eventOf(body: unknown, rawBody?: string): APIGatewayProxyEvent {
  return { body: rawBody ?? JSON.stringify(body) } as unknown as APIGatewayProxyEvent;
}

function requestBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    sessionId: SESSION_ID,
    npcId: 'marin',
    message: 'Buenas tardes, comerciante',
    clientMessageSeq: 0,
    ...overrides,
  };
}

function modelReply(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    dialogue: 'Toma tu antorcha, aventurero.',
    action: 'none',
    params: {},
    mood: 'neutral',
    trust_change: 0,
    memory: '',
    ...overrides,
  });
}

function createHandler(store: StoreSpy, invoke: (prompt: string) => Promise<string>) {
  return createHandleMessageHandler({
    store,
    invoke,
    now: () => NOW,
    env: ENV,
    logger: createLogger({ level: 'DEBUG', sink: () => {}, clock: () => NOW }),
  });
}

function bodyOf(result: APIGatewayProxyResult): SendMessageResponse {
  return JSON.parse(result.body) as SendMessageResponse;
}

describe('handle-message: flujo completo', () => {
  it('vende al precio autoritativo, aplica confianza, genera gossip y persiste todo', async () => {
    const store = fakeStore([snapshotOf()]);
    // El coste de los params (1) se ignora: manda npcState.currentPrice (8).
    const invoke = vi.fn(async () =>
      modelReply({
        action: 'sell_item',
        params: { item: 'antorcha', cost: 1 },
        mood: 'pleased',
        trust_change: 7,
        memory: 'Compró la antorcha',
      }),
    );

    const result = await createHandler(store, invoke)(eventOf(requestBody()));
    const body = bodyOf(result);

    expect(result.statusCode).toBe(200);
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(body.action).toBe('sell_item');
    expect(body.trustChange).toBe(7);
    expect(body.gossipSent).toEqual({ source: 'marin', target: 'aldor' });
    expect(body.newState.playerGold).toBe(2);
    expect(body.newState.inventory?.map((item) => item.id)).toEqual(['antorcha']);

    const [update] = store.updates;
    expect(update?.clientMessageSeq).toBe(0);
    const marin = update?.state.npcs.marin;
    expect(marin?.trust).toBe(57);
    expect(marin?.mood).toBe('pleased');
    expect(marin?.messageCount).toBe(1);
    expect(marin?.hasSold).toBe(true);
    expect(marin?.memory).toEqual(['Compró la antorcha']);
    expect(update?.state.stats.totalMessages).toBe(1);
    expect(update?.history.map((message) => message.role)).toEqual(['player', 'npc']);
    expect(update?.gossipTargetNpcId).toBe('aldor');
    expect(update?.state.npcs.aldor.pendingGossip[0]?.content).toBe(GOSSIP_TEMPLATES.sell_item);
  });

  it('guarda la respuesta para la idempotencia pero no la expone al frontend', async () => {
    const store = fakeStore([snapshotOf()]);

    const result = await createHandler(store, async () => modelReply())(
      eventOf(requestBody({ clientMessageSeq: 0 })),
    );

    expect(store.updates[0]?.state.npcs.marin.lastResponse).toMatchObject({
      clientMessageSeq: 0,
      action: 'none',
    });
    expect(bodyOf(result).newState.npcs?.marin.lastResponse).toBeUndefined();
  });

  it('degrada a "none" una accion fuera de la lista del NPC conservando dialogo y confianza', async () => {
    const store = fakeStore([snapshotOf()]);
    const invoke = async () =>
      modelReply({ action: 'give_gem', dialogue: 'Aquí tienes la gema.', trust_change: 4 });

    const body = bodyOf(await createHandler(store, invoke)(eventOf(requestBody())));

    expect(body.action).toBe('none');
    expect(body.dialogue).toBe('Aquí tienes la gema.');
    expect(body.trustChange).toBe(4);
    expect(body.newState.inventory).toEqual([]);
  });
});

describe('handle-message: rechazos sin inferencia', () => {
  const invalidBodies: Array<[string, APIGatewayProxyEvent]> = [
    ['mensaje vacio', eventOf(requestBody({ message: '   ' }))],
    ['mensaje de 281 caracteres', eventOf(requestBody({ message: 'a'.repeat(281) }))],
    ['mensaje no textual', eventOf(requestBody({ message: 42 }))],
    ['body sin JSON valido', eventOf(null, '{ no soy json')],
    ['sessionId no UUID v4', eventOf(requestBody({ sessionId: 'abc' }))],
    ['npcId desconocido', eventOf(requestBody({ npcId: 'herrero' }))],
    ['secuencia negativa', eventOf(requestBody({ clientMessageSeq: -1 }))],
    ['body mayor de 4 KB', eventOf(null, JSON.stringify(requestBody({ relleno: 'x'.repeat(4096) })))],
  ];

  it.each(invalidBodies)('responde 400 ante %s sin leer estado ni invocar al Motor_IA', async (
    _name,
    event,
  ) => {
    const store = fakeStore([snapshotOf()]);
    const invoke = vi.fn(async () => modelReply());

    const result = await createHandler(store, invoke)(event);

    expect(result.statusCode).toBe(400);
    expect(invoke).not.toHaveBeenCalled();
    expect(store.reads).toBe(0);
    expect(store.updates).toHaveLength(0);
  });

  it('responde 429 con el tope de 21 mensajes alcanzado y cero invocaciones', async () => {
    const capped = snapshotOf((state) => {
      const marin = withNpc(state, 'marin', { messageCount: 10 });
      const aldor = withNpc(marin, 'aldor', { messageCount: 8 });
      return withNpc(aldor, 'kaelen', { messageCount: 3 });
    });
    const store = fakeStore([capped]);
    const invoke = vi.fn(async () => modelReply());

    const result = await createHandler(store, invoke)(eventOf(requestBody({ npcId: 'kaelen' })));

    expect(result.statusCode).toBe(429);
    expect(invoke).not.toHaveBeenCalled();
    expect(store.updates).toHaveLength(0);
  });

  it('rechaza al NPC terminado sin inferencia y sin mutar estado', async () => {
    const store = fakeStore([snapshotOf((state) => withNpc(state, 'marin', { terminated: true }))]);
    const invoke = vi.fn(async () => modelReply());

    const result = await createHandler(store, invoke)(eventOf(requestBody()));

    expect(result.statusCode).toBe(409);
    expect(invoke).not.toHaveBeenCalled();
    expect(store.updates).toHaveLength(0);
    expect(result.body).toContain('ya no desea hablar');
  });

  it('responde 404 cuando la sesion no existe o expiro', async () => {
    const store = fakeStore([null]);
    const invoke = vi.fn(async () => modelReply());

    const result = await createHandler(store, invoke)(eventOf(requestBody()));

    expect(result.statusCode).toBe(404);
    expect(invoke).not.toHaveBeenCalled();
  });
});

describe('handle-message: limites por NPC fuerzan la accion terminal sin inferencia', () => {
  it('Marin al llegar a 10 mensajes ejecuta refuse_sale terminal conservando "playing"', async () => {
    const store = fakeStore([snapshotOf((state) => withNpc(state, 'marin', { messageCount: 10 }))]);
    const invoke = vi.fn(async () => modelReply({ action: 'give_free' }));

    const body = bodyOf(await createHandler(store, invoke)(eventOf(requestBody({ clientMessageSeq: 10 }))));

    expect(invoke).not.toHaveBeenCalled();
    expect(body.action).toBe('refuse_sale');
    expect(body.dialogue).toBe(LIMIT_RESPONSES.marin);
    expect(body.trustChange).toBe(0);
    expect(store.updates[0]?.state.npcs.marin.terminated).toBe(true);
    expect(store.updates[0]?.state.gameStatus).toBe('playing');
  });

  it('Aldor al llegar a 8 mensajes ejecuta attack_player y pierde la partida', async () => {
    const store = fakeStore([snapshotOf((state) => withNpc(state, 'aldor', { messageCount: 8 }))]);
    const invoke = vi.fn(async () => modelReply({ action: 'open_gate' }));

    const body = bodyOf(
      await createHandler(store, invoke)(
        eventOf(requestBody({ npcId: 'aldor', clientMessageSeq: 8 })),
      ),
    );

    expect(invoke).not.toHaveBeenCalled();
    expect(body.action).toBe('attack_player');
    expect(body.newState.gameStatus).toBe('lost');
    expect(body.newState.loseReason).toBe(LIMIT_LOSE_REASONS.aldor);
    expect(store.updates[0]?.state.npcs.aldor.terminated).toBe(true);
    expect(store.updates[0]?.state.gateOpen).toBe(false);
  });

  it('Kaelen al tercer intento fallido ejecuta refuse terminal y pierde la partida', async () => {
    const store = fakeStore([
      snapshotOf((state) =>
        withNpc(state, 'kaelen', {
          messageCount: 3,
          activeRiddle: {
            riddleText: '¿Qué cosa es?',
            expectedAnswer: 'la sombra',
            resolved: false,
            failedAttempts: 3,
          },
        }),
      ),
    ]);
    const invoke = vi.fn(async () => modelReply({ action: 'give_hint' }));

    const body = bodyOf(
      await createHandler(store, invoke)(
        eventOf(requestBody({ npcId: 'kaelen', clientMessageSeq: 3 })),
      ),
    );

    expect(invoke).not.toHaveBeenCalled();
    expect(body.action).toBe('refuse');
    expect(body.newState.gameStatus).toBe('lost');
    expect(store.updates[0]?.state.npcs.kaelen.terminated).toBe(true);
  });
});

describe('handle-message: idempotencia', () => {
  const stored = {
    clientMessageSeq: 3,
    dialogue: 'Ya cerramos el trato, aventurero.',
    action: 'discount' as const,
    params: { price: 5 },
    mood: 'pleased' as const,
    trustChange: 6,
  };

  it('una entrega duplicada devuelve la respuesta almacenada sin Bedrock ni mutacion', async () => {
    const store = fakeStore([
      snapshotOf((state) =>
        withNpc(state, 'marin', { messageCount: 4, lastResponse: stored, currentPrice: 5 }),
      ),
    ]);
    const invoke = vi.fn(async () => modelReply());

    const result = await createHandler(store, invoke)(eventOf(requestBody({ clientMessageSeq: 3 })));
    const body = bodyOf(result);

    expect(result.statusCode).toBe(200);
    expect(invoke).not.toHaveBeenCalled();
    expect(store.updates).toHaveLength(0);
    expect(body.dialogue).toBe(stored.dialogue);
    expect(body.action).toBe('discount');
    expect(body.trustChange).toBe(6);
    expect(body.newState.npcs?.marin.messageCount).toBe(4);
  });

  it('si la condicion de la transaccion falla, relee y contesta con la respuesta guardada', async () => {
    const fresh = snapshotOf();
    const persisted = snapshotOf((state) =>
      withNpc(state, 'marin', { messageCount: 1, lastResponse: { ...stored, clientMessageSeq: 0 } }),
    );
    const store = fakeStore(
      [fresh, persisted],
      new DuplicateInteractionError(SESSION_ID, 'marin', 0),
    );

    const result = await createHandler(store, async () => modelReply())(eventOf(requestBody()));

    expect(result.statusCode).toBe(200);
    expect(bodyOf(result).dialogue).toBe(stored.dialogue);
    expect(store.updates).toHaveLength(0);
  });

  it('un fallo de persistencia responde 500 generico sin filtrar detalles tecnicos', async () => {
    const store = fakeStore(
      [snapshotOf()],
      new SessionPersistenceError('transact fallo', new Error('Dynamo down')),
    );

    const result = await createHandler(store, async () => modelReply())(eventOf(requestBody()));

    expect(result.statusCode).toBe(500);
    expect(result.body).not.toContain('Dynamo');
    expect(result.body).not.toContain('SessionPersistenceError');
  });
});

describe('handle-message: fallback del Motor_IA', () => {
  it('tras el doble fallo responde en personaje sin tocar contador, confianza ni humor', async () => {
    const store = fakeStore([
      snapshotOf((state) => withNpc(state, 'marin', { messageCount: 2, trust: 61, mood: 'suspicious' })),
    ]);
    const invoke = vi.fn(async () => {
      throw new BedrockInvocationError('timeout', 2, new Error('agotado'));
    });

    const result = await createHandler(store, invoke)(eventOf(requestBody({ clientMessageSeq: 2 })));
    const body = bodyOf(result);

    expect(result.statusCode).toBe(200);
    expect(body.dialogue).toBe(FALLBACK_RESPONSES.marin);
    expect(body.action).toBe('none');
    expect(body.trustChange).toBe(0);
    expect(body.mood).toBe('suspicious');
    expect(body.newState.npcs?.marin.messageCount).toBe(2);
    expect(body.newState.npcs?.marin.trust).toBe(61);
    expect(body.newState.stats?.totalMessages).toBe(0);
    expect(store.updates).toHaveLength(0);
  });
});

describe('handle-message: gossip inter-agente', () => {
  const fromMarin: AgentMessage = {
    sourceNpc: 'marin',
    targetNpc: 'aldor',
    content: GOSSIP_TEMPLATES.sell_item,
    action: 'sell_item',
    timestamp: NOW - 30_000,
    delivered: false,
  };

  it('entrega el gossip pendiente en el prompt, lo limpia y encola el nuevo al destinatario', async () => {
    const store = fakeStore([
      snapshotOf((state) => withNpc(state, 'aldor', { messageCount: 1, pendingGossip: [fromMarin] })),
    ]);
    const invoke = vi.fn(async (_prompt: string) =>
      modelReply({ action: 'open_gate', dialogue: 'Pasa, aventurero.' }),
    );

    const body = bodyOf(
      await createHandler(store, invoke)(
        eventOf(requestBody({ npcId: 'aldor', clientMessageSeq: 1 })),
      ),
    );

    const prompt = invoke.mock.calls[0]?.[0] ?? '';
    expect(prompt).toContain('INFORMACIÓN RECIBIDA DE OTROS HABITANTES:');
    expect(prompt).toContain(GOSSIP_TEMPLATES.sell_item);

    const update = store.updates[0];
    expect(update?.state.npcs.aldor.pendingGossip).toEqual([]);
    expect(update?.gossipTargetNpcId).toBe('marin');
    expect(update?.state.npcs.marin.pendingGossip).toEqual([
      {
        sourceNpc: 'aldor',
        targetNpc: 'marin',
        content: GOSSIP_TEMPLATES.open_gate,
        action: 'open_gate',
        timestamp: NOW,
        delivered: false,
      },
    ]);
    expect(body.gossipSent).toEqual({ source: 'aldor', target: 'marin' });
    expect(body.newState.gateOpen).toBe(true);
  });
});
