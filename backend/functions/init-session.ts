import { randomUUID } from 'node:crypto';

import type { APIGatewayProxyResult } from 'aws-lambda';

import { createInitialGameState } from '@shared/game/initial-state';
import type { InitSessionResponse } from '@shared/types/api-contracts';

import { type SessionStore, createDynamoClient } from '../shared/dynamo-client';
import { jsonResponse } from '../shared/http-response';
import { type Logger, createLogger } from '../shared/logger';

/**
 * POST /session/init: crea una sesion nueva con el estado canonico inicial y la persiste
 * (Requisitos 3.1, 3.2, 7.1, 9.5, 12.1, 14.1, 20.7).
 *
 * El estado inicial NO se construye aqui: lo produce `@shared/game/initial-state`, la
 * misma fuente que usan la restauracion de sesiones y el arranque local del frontend.
 */

const GENERIC_ERROR_BODY = { error: 'No se pudo crear la sesion' } as const;

export interface InitSessionDeps {
  /** Persistencia inyectable: los tests corren sin AWS. */
  store?: SessionStore;
  logger?: Logger;
  newSessionId?: () => string;
  now?: () => number;
  env?: NodeJS.ProcessEnv;
}

export function createInitSessionHandler(
  deps: InitSessionDeps = {},
): () => Promise<APIGatewayProxyResult> {
  const newSessionId = deps.newSessionId ?? randomUUID;
  const now = deps.now ?? Date.now;
  const env = deps.env ?? process.env;
  const logger = deps.logger ?? createLogger();
  // La resolucion del store se aplaza al primer uso para que la ausencia de configuracion
  // no rompa la carga del modulo.
  let store = deps.store;

  return async function handleInitSession(): Promise<APIGatewayProxyResult> {
    const sessionId = newSessionId();

    try {
      store ??= createDynamoClient();
      const state = createInitialGameState(sessionId, now());
      await store.createSession(sessionId, state);

      const body: InitSessionResponse = { sessionId, state };
      return jsonResponse(200, body, env);
    } catch (error) {
      logger.error({ sessionId, error });
      // El cliente nunca recibe detalles tecnicos ni stack.
      return jsonResponse(500, GENERIC_ERROR_BODY, env);
    }
  };
}

export const handler = createInitSessionHandler();
