import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createInitialGameState } from '@shared/test/initial-state';
import type { ConversationMessage } from '@shared/types/game-state';

import {
  DuplicateInteractionError,
  SessionPersistenceError,
  createDynamoClient,
} from './dynamo-client';
import { SESSION_TTL_SECONDS, computeTtl } from './dynamo-mappers';
import type { DynamoPort } from './dynamo-port';

const TABLE = 'LaGemaDelSol-Sessions-test';
const SESSION_ID = 'a1b2c3d4-0000-4000-8000-000000000000';
const NOW_MS = 1_700_000_000_000;
const EXPECTED_TTL = computeTtl(NOW_MS);

type PortMocks = {
  port: DynamoPort;
  query: ReturnType<typeof vi.fn>;
  batchWrite: ReturnType<typeof vi.fn>;
  transactWrite: ReturnType<typeof vi.fn>;
};

function createPortMocks(): PortMocks {
  const query = vi.fn().mockResolvedValue({ $metadata: {}, Items: [] });
  const batchWrite = vi.fn().mockResolvedValue({ $metadata: {} });
  const transactWrite = vi.fn().mockResolvedValue({ $metadata: {} });
  return { port: { query, batchWrite, transactWrite }, query, batchWrite, transactWrite };
}

const sleep = vi.fn().mockResolvedValue(undefined);

function createClient(mocks: PortMocks) {
  return createDynamoClient({
    port: mocks.port,
    tableName: TABLE,
    now: () => NOW_MS,
    retry: { sleep, random: () => 0.5 },
  });
}

function throttlingError(): Error {
  return Object.assign(new Error('throttled'), {
    name: 'ThrottlingException',
    $metadata: { httpStatusCode: 400 },
  });
}

function conditionFailedError(): Error {
  return Object.assign(new Error('cancelled'), {
    name: 'TransactionCanceledException',
    CancellationReasons: [{ Code: 'None' }, { Code: 'ConditionalCheckFailed' }, { Code: 'None' }],
  });
}

const history: ConversationMessage[] = [
  { role: 'player', text: 'Hola, que vendes?', timestamp: NOW_MS },
  { role: 'npc', text: 'Tengo una antorcha magica.', timestamp: NOW_MS + 2 },
];

beforeEach(() => {
  sleep.mockClear();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('getSession', () => {
  it('reconstruye estado, NPCs e historial a partir de los tres tipos de item', async () => {
    const mocks = createPortMocks();
    mocks.query.mockResolvedValue({
      $metadata: {},
      Items: [
        {
          PK: `SESSION#${SESSION_ID}`,
          SK: 'STATE',
          currentMap: 'mazmorra',
          playerGold: 4,
          inventory: [{ id: 'antorcha', name: 'Antorcha', icon: 'antorcha.png' }],
          gateOpen: true,
          gameStatus: 'playing',
          stats: { totalMessages: 3, startTime: NOW_MS, favorableActions: [] },
          createdAt: NOW_MS,
          updatedAt: NOW_MS,
          ttl: EXPECTED_TTL,
        },
        {
          PK: `SESSION#${SESSION_ID}`,
          SK: 'NPC#marin',
          trust: 62,
          mood: 'pleased',
          messageCount: 2,
          memory: ['El aventurero pidio descuento'],
          pendingGossip: [],
          hasSold: true,
          currentPrice: 5,
          terminated: false,
        },
        { PK: `SESSION#${SESSION_ID}`, SK: 'NPC#aldor', trust: 50, mood: 'neutral', messageCount: 1, memory: [], pendingGossip: [] },
        { PK: `SESSION#${SESSION_ID}`, SK: 'NPC#kaelen', trust: 50, mood: 'neutral', messageCount: 0, memory: [], pendingGossip: [] },
        { PK: `SESSION#${SESSION_ID}`, SK: 'HISTORY#marin', messages: history },
        { PK: `SESSION#${SESSION_ID}`, SK: 'HISTORY#aldor', messages: [] },
        { PK: `SESSION#${SESSION_ID}`, SK: 'HISTORY#kaelen', messages: [] },
      ],
    });

    const snapshot = await createClient(mocks).getSession(SESSION_ID);

    expect(mocks.query).toHaveBeenCalledWith(
      expect.objectContaining({
        TableName: TABLE,
        KeyConditionExpression: '#pk = :pk',
        ExpressionAttributeValues: { ':pk': `SESSION#${SESSION_ID}` },
      }),
    );
    expect(snapshot?.state.sessionId).toBe(SESSION_ID);
    expect(snapshot?.state.playerGold).toBe(4);
    expect(snapshot?.state.npcs.marin).toMatchObject({ trust: 62, hasSold: true, currentPrice: 5 });
    expect(snapshot?.state.npcs.kaelen.messageCount).toBe(0);
    // El historial solo sale de los items HISTORY#, nunca del item de estado o de NPC.
    expect(snapshot?.history.marin).toEqual(history);
    expect(snapshot?.history.aldor).toEqual([]);
  });

  it('devuelve null cuando la sesion no existe o esta incompleta', async () => {
    const mocks = createPortMocks();
    expect(await createClient(mocks).getSession(SESSION_ID)).toBeNull();
  });
});

describe('createSession', () => {
  it('escribe STATE + 3 NPC# + 3 HISTORY# con ttl de 60 minutos', async () => {
    const mocks = createPortMocks();
    await createClient(mocks).createSession(SESSION_ID, createInitialGameState(SESSION_ID, NOW_MS));

    const requests = mocks.batchWrite.mock.calls[0]?.[0].RequestItems[TABLE];
    expect(requests).toHaveLength(7);
    const items = requests.map((request: { PutRequest: { Item: Record<string, unknown> } }) => request.PutRequest.Item);
    expect(items.map((item: Record<string, unknown>) => item.SK)).toEqual([
      'STATE',
      'NPC#marin',
      'HISTORY#marin',
      'NPC#aldor',
      'HISTORY#aldor',
      'NPC#kaelen',
      'HISTORY#kaelen',
    ]);
    for (const item of items) {
      expect(item.PK).toBe(`SESSION#${SESSION_ID}`);
      expect(item.ttl).toBe(Math.floor(NOW_MS / 1000) + SESSION_TTL_SECONDS);
    }
    expect(items[1]).toMatchObject({ trust: 50, messageCount: 0, currentPrice: 8, pendingGossip: [] });
    expect(items[2]).toMatchObject({ messages: [] });
  });
});

describe('updateAfterInteraction', () => {
  const baseUpdate = () => ({
    sessionId: SESSION_ID,
    npcId: 'marin' as const,
    clientMessageSeq: 2,
    state: createInitialGameState(SESSION_ID, NOW_MS),
    history,
  });

  it('escribe STATE, NPC# e HISTORY# con la condition expression de idempotencia', async () => {
    const mocks = createPortMocks();
    await createClient(mocks).updateAfterInteraction(baseUpdate());

    const transactItems = mocks.transactWrite.mock.calls[0]?.[0].TransactItems;
    expect(transactItems).toHaveLength(3);
    expect(transactItems[0].Put.Item.SK).toBe('STATE');
    expect(transactItems[0].Put.Item.ttl).toBe(EXPECTED_TTL);
    expect(transactItems[1].Put).toMatchObject({
      ConditionExpression: 'attribute_exists(PK) AND messageCount = :seq',
      ExpressionAttributeValues: { ':seq': 2 },
    });
    expect(transactItems[1].Put.Item.SK).toBe('NPC#marin');
    expect(transactItems[2].Put.Item).toMatchObject({ SK: 'HISTORY#marin', messages: history });
  });

  it('anade el item del NPC destinatario cuando hay gossip', async () => {
    const mocks = createPortMocks();
    await createClient(mocks).updateAfterInteraction({
      ...baseUpdate(),
      gossipTargetNpcId: 'aldor',
    });

    const transactItems = mocks.transactWrite.mock.calls[0]?.[0].TransactItems;
    expect(transactItems).toHaveLength(4);
    expect(transactItems[3].Put.Item.SK).toBe('NPC#aldor');
    expect(transactItems[3].Put.ConditionExpression).toBeUndefined();
  });

  it('propaga DuplicateInteractionError sin reintentar cuando falla la condition', async () => {
    const mocks = createPortMocks();
    mocks.transactWrite.mockRejectedValue(conditionFailedError());

    await expect(createClient(mocks).updateAfterInteraction(baseUpdate())).rejects.toBeInstanceOf(
      DuplicateInteractionError,
    );
    expect(mocks.transactWrite).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('reintenta una vez con backoff y full jitter ante throttling', async () => {
    const mocks = createPortMocks();
    mocks.transactWrite.mockRejectedValueOnce(throttlingError()).mockResolvedValue({ $metadata: {} });

    await createClient(mocks).updateAfterInteraction(baseUpdate());

    expect(mocks.transactWrite).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledTimes(1);
    // full jitter con random()=0.5 sobre la base de 200 ms.
    expect(sleep).toHaveBeenCalledWith(100);
  });

  it('propaga un error de persistencia tras fallar el segundo intento', async () => {
    const mocks = createPortMocks();
    mocks.transactWrite.mockRejectedValue(throttlingError());

    await expect(createClient(mocks).updateAfterInteraction(baseUpdate())).rejects.toBeInstanceOf(
      SessionPersistenceError,
    );
    expect(mocks.transactWrite).toHaveBeenCalledTimes(2);
  });
});
