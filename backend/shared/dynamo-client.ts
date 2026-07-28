import type { TransactWriteCommandInput } from '@aws-sdk/lib-dynamodb';
import type { ConversationMessage, GameState, NpcState } from '@shared/types/game-state';
import type { NpcId } from '@shared/types/npc-action';

import {
  type DynamoItem,
  NPC_IDS,
  type SessionSnapshot,
  buildSnapshot,
  sessionPk,
  toHistoryItem,
  toNpcItem,
  toStateItem,
} from './dynamo-mappers';
import { type DynamoPort, createDocumentPort, readTableName } from './dynamo-port';
import { type RetryOptions, isConditionalCheckFailed, withRetry } from './dynamo-retry';

/**
 * Acceso a la tabla de sesiones (Requisitos 12.1, 12.2, 12.3, 12.6, 12.7, 21.2).
 *
 * Idempotencia (Requisito 12.2): `updateAfterInteraction` condiciona la escritura del
 * item `NPC#{npcId}` a que el `messageCount` almacenado siga siendo igual al
 * `clientMessageSeq` de la peticion. `clientMessageSeq` es el numero de mensajes que el
 * cliente ya habia entregado para ese NPC, asi que en la primera entrega coincide con el
 * contador persistido y la transaccion pasa; una entrega duplicada llega con el contador
 * ya incrementado, la condition expression falla y la transaccion COMPLETA se cancela sin
 * mutar nada (se propaga `DuplicateInteractionError`).
 */

export type { SessionSnapshot };

export interface InteractionUpdate {
  sessionId: string;
  npcId: NpcId;
  /** Guarda de idempotencia: mensajes ya entregados para este NPC. */
  clientMessageSeq: number;
  /** Estado completo ya actualizado (incluye el gossip pendiente del destinatario). */
  state: GameState;
  history: readonly ConversationMessage[];
  /** Destinatario del gossip generado, si hubo (design.md > Access Patterns 2). */
  gossipTargetNpcId?: NpcId;
}

export interface SessionStore {
  getSession(sessionId: string): Promise<SessionSnapshot | null>;
  createSession(sessionId: string, initialState: GameState): Promise<void>;
  updateAfterInteraction(update: InteractionUpdate): Promise<void>;
}

export interface DynamoClientOptions {
  port?: DynamoPort;
  tableName?: string;
  now?: () => number;
  retry?: RetryOptions;
}

/** La persistencia fallo en los dos intentos (Requisito 12.7). */
export class SessionPersistenceError extends Error {
  constructor(message: string, cause?: unknown) {
    super(message, { cause });
    this.name = 'SessionPersistenceError';
  }
}

/** Entrega duplicada detectada por la condition expression de `clientMessageSeq`. */
export class DuplicateInteractionError extends Error {
  constructor(sessionId: string, npcId: NpcId, clientMessageSeq: number) {
    super(`Entrega duplicada ignorada: ${sessionId}/${npcId} seq=${clientMessageSeq}`);
    this.name = 'DuplicateInteractionError';
  }
}

export function createDynamoClient(options: DynamoClientOptions = {}): SessionStore {
  const port = options.port ?? createDocumentPort();
  const tableName = options.tableName ?? readTableName();
  const now = options.now ?? Date.now;
  const retry = options.retry ?? {};

  async function getSession(sessionId: string): Promise<SessionSnapshot | null> {
    try {
      const output = await withRetry(
        () =>
          port.query({
            TableName: tableName,
            KeyConditionExpression: '#pk = :pk',
            ExpressionAttributeNames: { '#pk': 'PK' },
            ExpressionAttributeValues: { ':pk': sessionPk(sessionId) },
            ConsistentRead: true,
          }),
        { operation: 'getSession', sessionId },
        retry,
      );
      return buildSnapshot(sessionId, output.Items ?? []);
    } catch (error) {
      throw new SessionPersistenceError(`No se pudo leer la sesion ${sessionId}`, error);
    }
  }

  async function createSession(sessionId: string, initialState: GameState): Promise<void> {
    const nowMs = now();
    const items: DynamoItem[] = [toStateItem({ ...initialState, sessionId }, nowMs)];
    for (const npcId of NPC_IDS) {
      items.push(toNpcItem(sessionId, npcId, initialState.npcs[npcId], nowMs));
      items.push(toHistoryItem(sessionId, npcId, [], nowMs));
    }

    try {
      await withRetry(
        async () => {
          const output = await port.batchWrite({
            RequestItems: { [tableName]: items.map((Item) => ({ PutRequest: { Item } })) },
          });
          const unprocessed = output.UnprocessedItems?.[tableName] ?? [];
          // Los Put son idempotentes: reescribir el lote completo es seguro.
          if (unprocessed.length > 0) throw new Error('BatchWriteItem dejo items sin procesar');
        },
        { operation: 'createSession', sessionId },
        retry,
      );
    } catch (error) {
      throw new SessionPersistenceError(`No se pudo crear la sesion ${sessionId}`, error);
    }
  }

  async function updateAfterInteraction(update: InteractionUpdate): Promise<void> {
    const { sessionId, npcId, clientMessageSeq } = update;
    const nowMs = now();
    const npcState: NpcState = update.state.npcs[npcId];

    const transactItems: NonNullable<TransactWriteCommandInput['TransactItems']> = [
      { Put: { TableName: tableName, Item: toStateItem({ ...update.state, sessionId }, nowMs) } },
      {
        Put: {
          TableName: tableName,
          Item: toNpcItem(sessionId, npcId, npcState, nowMs),
          // El item debe existir y su contador seguir en el valor que el cliente vio.
          ConditionExpression: 'attribute_exists(PK) AND messageCount = :seq',
          ExpressionAttributeValues: { ':seq': clientMessageSeq },
        },
      },
      { Put: { TableName: tableName, Item: toHistoryItem(sessionId, npcId, update.history, nowMs) } },
    ];

    const targetNpcId = update.gossipTargetNpcId;
    if (targetNpcId !== undefined && targetNpcId !== npcId) {
      transactItems.push({
        Put: {
          TableName: tableName,
          Item: toNpcItem(sessionId, targetNpcId, update.state.npcs[targetNpcId], nowMs),
        },
      });
    }

    try {
      await withRetry(
        () => port.transactWrite({ TransactItems: transactItems }),
        { operation: 'updateAfterInteraction', sessionId, npcId },
        retry,
      );
    } catch (error) {
      if (isConditionalCheckFailed(error)) {
        throw new DuplicateInteractionError(sessionId, npcId, clientMessageSeq);
      }
      throw new SessionPersistenceError(`No se pudo guardar el progreso de ${sessionId}`, error);
    }
  }

  return { getSession, createSession, updateAfterInteraction };
}
