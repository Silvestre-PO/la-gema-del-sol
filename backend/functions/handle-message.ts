import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';

import type { NpcId } from '@shared/types/npc-action';

import { type SessionStore, createDynamoClient } from '../shared/dynamo-client';
import { jsonResponse } from '../shared/http-response';
import {
  type InteractionRequest,
  runInteraction,
} from '../shared/interaction-pipeline';
import { type Logger, createLogger } from '../shared/logger';
import { validateBodySize, validateMessage } from '../shared/message-validator';

/**
 * POST /message: borde HTTP de la interaccion con un NPC.
 *
 * Aqui vive SOLO el borde: tamano del body, parseo del evento, validacion del mensaje,
 * codigos de estado y CORS. La orquestacion (limites, prompt, Motor_IA, ejecucion,
 * persistencia) esta en `interaction-pipeline`, que es puro respecto a API Gateway y por
 * eso se puede probar sin fabricar eventos (Requisitos 4.7, 22.2, 22.8).
 *
 * El body se mide ANTES de parsearlo y el mensaje se valida ANTES de tocar DynamoDB o
 * Bedrock: un 400 nunca cuesta una inferencia.
 */

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const NPC_IDS: readonly NpcId[] = ['marin', 'aldor', 'kaelen'];

const GENERIC_ERROR_BODY = { error: 'No se pudo procesar tu mensaje' } as const;

export interface HandleMessageDeps {
  /** Persistencia inyectable: los tests corren sin AWS. */
  store?: SessionStore;
  logger?: Logger;
  /** Invocacion del Motor_IA inyectable: los tests no gastan inferencia. */
  invoke?: (prompt: string) => Promise<string>;
  now?: () => number;
  env?: NodeJS.ProcessEnv;
}

type HandleMessageHandler = (event: APIGatewayProxyEvent) => Promise<APIGatewayProxyResult>;

type BadRequest = { ok: false; reason: string };
type ParsedRequest = { ok: true; request: InteractionRequest };

export function createHandleMessageHandler(deps: HandleMessageDeps = {}): HandleMessageHandler {
  const env = deps.env ?? process.env;
  const logger = deps.logger ?? createLogger();
  // La resolucion del store se aplaza al primer uso para que la ausencia de configuracion
  // no rompa la carga del modulo.
  let store = deps.store;

  return async function handleMessage(event): Promise<APIGatewayProxyResult> {
    const parsed = parseRequest(event);
    if (!parsed.ok) {
      logger.rejection({ sessionId: 'unknown', reason: parsed.reason });
      return jsonResponse(400, { error: 'Mensaje inválido', reason: parsed.reason }, env);
    }

    const { request } = parsed;
    try {
      store ??= createDynamoClient();
      const outcome = await runInteraction(request, {
        store,
        logger,
        ...(deps.invoke === undefined ? {} : { invoke: deps.invoke }),
        ...(deps.now === undefined ? {} : { now: deps.now }),
      });

      return jsonResponse(outcome.statusCode, outcome.body, env);
    } catch (error) {
      logger.error({ sessionId: request.sessionId, npcId: request.npcId, error });
      // El jugador nunca recibe detalles tecnicos ni stack.
      return jsonResponse(500, GENERIC_ERROR_BODY, env);
    }
  };
}

/**
 * Valida el evento completo antes de cualquier E/S. El orden importa: primero el tamano
 * del body crudo (para no parsear 10 MB), luego el JSON, luego los campos.
 */
function parseRequest(event: APIGatewayProxyEvent): ParsedRequest | BadRequest {
  const size = validateBodySize(event.body);
  if (!size.ok) return { ok: false, reason: size.reason };

  let body: unknown;
  try {
    body = JSON.parse(event.body as string);
  } catch {
    return { ok: false, reason: 'body_not_json' };
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return { ok: false, reason: 'body_not_an_object' };
  }

  const fields = body as Record<string, unknown>;

  const sessionId = typeof fields['sessionId'] === 'string' ? fields['sessionId'].trim() : '';
  if (!UUID_V4.test(sessionId)) return { ok: false, reason: 'invalid_session_id' };

  const npcId = fields['npcId'];
  if (typeof npcId !== 'string' || !NPC_IDS.includes(npcId as NpcId)) {
    return { ok: false, reason: 'invalid_npc_id' };
  }

  const seq = fields['clientMessageSeq'];
  if (typeof seq !== 'number' || !Number.isInteger(seq) || seq < 0) {
    return { ok: false, reason: 'invalid_client_message_seq' };
  }

  const message = validateMessage(fields['message']);
  if (!message.ok) return { ok: false, reason: message.reason };

  return {
    ok: true,
    request: { sessionId, npcId: npcId as NpcId, message: message.message, clientMessageSeq: seq },
  };
}

export const handler: HandleMessageHandler = createHandleMessageHandler();
