import { randomUUID } from 'node:crypto';

import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';

import { createInitialGameState } from '@shared/game/initial-state';
import type { GetStateResponse } from '@shared/types/api-contracts';
import type { ConversationMessage } from '@shared/types/game-state';
import type { NpcId } from '@shared/types/npc-action';

import { type SessionStore, createDynamoClient } from '../shared/dynamo-client';
import { jsonResponse } from '../shared/http-response';
import { type Logger, createLogger } from '../shared/logger';

/**
 * GET /session/state: restaura la partida de un sessionId (Requisitos 12.4, 12.5).
 *
 * Cuando la sesion no existe o expiro se crea una nueva y se devuelve su sessionId con
 * `isNewSession: true`, para que el frontend reemplace el valor de localStorage y reinicie
 * la partida. El estado inicial NO se construye aqui: lo produce
 * `@shared/game/initial-state`, la misma fuente que usa `init-session`.
 */

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const GENERIC_ERROR_BODY = { error: 'No se pudo recuperar la partida' } as const;

export interface GetStateDeps {
  /** Persistencia inyectable: los tests corren sin AWS. */
  store?: SessionStore;
  logger?: Logger;
  newSessionId?: () => string;
  now?: () => number;
  env?: NodeJS.ProcessEnv;
}

type GetStateHandler = (event: APIGatewayProxyEvent) => Promise<APIGatewayProxyResult>;

const emptyHistory = (): Record<NpcId, ConversationMessage[]> => ({
  marin: [],
  aldor: [],
  kaelen: [],
});

/** sessionId de la peticion, o `null` si falta o no tiene formato UUID v4. */
function readSessionId(event: APIGatewayProxyEvent): string | null {
  const raw = event.queryStringParameters?.['sessionId'] ?? event.pathParameters?.['sessionId'];
  const candidate = raw?.trim() ?? '';
  return UUID_V4.test(candidate) ? candidate : null;
}

export function createGetStateHandler(deps: GetStateDeps = {}): GetStateHandler {
  const newSessionId = deps.newSessionId ?? randomUUID;
  const now = deps.now ?? Date.now;
  const env = deps.env ?? process.env;
  const logger = deps.logger ?? createLogger();
  // La resolucion del store se aplaza al primer uso para que la ausencia de configuracion
  // no rompa la carga del modulo.
  let store = deps.store;

  return async function handleGetState(event): Promise<APIGatewayProxyResult> {
    const requestedId = readSessionId(event);
    if (requestedId === null) {
      logger.rejection({ sessionId: 'unknown', reason: 'invalid_session_id' });
      return jsonResponse(400, { error: 'sessionId ausente o con formato invalido' }, env);
    }

    try {
      store ??= createDynamoClient();
      const snapshot = await store.getSession(requestedId);
      if (snapshot !== null) {
        const body: GetStateResponse = {
          sessionId: requestedId,
          state: snapshot.state,
          history: snapshot.history,
          isNewSession: false,
        };
        return jsonResponse(200, body, env);
      }

      const freshId = newSessionId();
      const state = createInitialGameState(freshId, now());
      await store.createSession(freshId, state);

      const body: GetStateResponse = {
        sessionId: freshId,
        state,
        history: emptyHistory(),
        isNewSession: true,
      };
      return jsonResponse(200, body, env);
    } catch (error) {
      logger.error({ sessionId: requestedId, error });
      // El cliente nunca recibe detalles tecnicos ni stack.
      return jsonResponse(500, GENERIC_ERROR_BODY, env);
    }
  };
}

export const handler: GetStateHandler = createGetStateHandler();
