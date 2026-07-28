import type { SendMessageResponse } from '@shared/types/api-contracts';
import type { ConversationMessage, GameState, StoredNpcResponse } from '@shared/types/game-state';
import type { NpcId } from '@shared/types/npc-action';

import { FALLBACK_RESPONSES, LIMIT_MOODS, LIMIT_RESPONSES } from '../prompts/fallback-responses';
import { validateAction } from './action-validator';
import { invokeBedrock } from './bedrock-client';
import { DuplicateInteractionError, type SessionStore } from './dynamo-client';
import { type NpcLimitCheck, checkNpcLimit, checkSessionCap, isBlocked } from './interaction-limiter';
import { type Resolution, applyResolution, toClientState } from './interaction-state';
import type { Logger } from './logger';
import { type ValidatedParams, validateParams } from './param-validator';
import { buildPrompt } from './prompt-builder';
import { parseNpcResponse } from './response-parser';
import { forcedParams } from './terminal-actions';

/**
 * Orquestacion de una interaccion completa, sin nada de HTTP (Requisitos 5.1, 5.2, 6.1-6.3,
 * 10.1-10.3, 10.6, 12.2, 19.1-19.5, 20.1, 22.5-22.7).
 *
 * EL ORDEN ES NORMATIVO: sesion -> idempotencia -> NPC terminado -> tope de Sesion ->
 * limite del NPC -> prompt -> Motor_IA -> parseo -> accion -> params -> ejecucion ->
 * confianza -> gossip -> persistencia -> log. Todo lo que puede rechazar la peticion
 * ocurre ANTES de `invoke`, de modo que un rechazo jamas cuesta una inferencia
 * (Requisitos 22.6, 22.7).
 *
 * El mensaje llega YA validado por `message-validator` desde el borde HTTP.
 */

export interface InteractionRequest {
  sessionId: string;
  npcId: NpcId;
  /** Ya recortado y validado a 1-280 caracteres. */
  message: string;
  clientMessageSeq: number;
}

export interface InteractionDeps {
  store: SessionStore;
  logger: Logger;
  /** Invocacion del Motor_IA. Inyectable: los tests corren sin AWS. */
  invoke?: (prompt: string) => Promise<string>;
  now?: () => number;
}

export interface InteractionErrorBody {
  /** Texto para el jugador. Nunca detalles tecnicos (Requisito 10.x). */
  error: string;
  reason: string;
}

export type InteractionOutcome =
  | { statusCode: 200; body: SendMessageResponse }
  | { statusCode: 404 | 409 | 429 | 500; body: InteractionErrorBody };

const SESSION_MISSING = 'Tu partida ya no existe. Empieza una nueva.';
const NPC_DONE = 'Ese habitante ya no desea hablar contigo.';
const SESSION_CAPPED = 'Los habitantes ya no tienen más que decirte.';
const SAVE_FAILED = 'No se pudo guardar tu progreso. Inténtalo de nuevo.';
const DUPLICATE_MESSAGE = 'Ese mensaje ya fue enviado.';

export async function runInteraction(
  request: InteractionRequest,
  deps: InteractionDeps,
): Promise<InteractionOutcome> {
  const { sessionId, npcId, clientMessageSeq } = request;
  const now = deps.now ?? Date.now;
  const invoke = deps.invoke ?? ((prompt: string) => invokeBedrock(prompt));
  const startedAt = now();

  const snapshot = await deps.store.getSession(sessionId);
  if (snapshot === null) {
    deps.logger.rejection({ sessionId, npcId, reason: 'session_not_found' });
    return reject(404, SESSION_MISSING, 'session_not_found');
  }

  const { state } = snapshot;
  const npcState = state.npcs[npcId];
  const history: readonly ConversationMessage[] = snapshot.history[npcId];

  // Entrega duplicada: se contesta con la respuesta ya almacenada, sin invocar al
  // Motor_IA y sin mutar el estado (Requisito 12.2).
  const replay = replayStored(state, npcId, clientMessageSeq);
  if (replay !== null) {
    deps.logger.rejection({ sessionId, npcId, reason: 'duplicate_client_message_seq' });
    return replay;
  }

  if (isBlocked(npcState)) {
    deps.logger.rejection({ sessionId, npcId, reason: 'npc_terminated' });
    return reject(409, NPC_DONE, 'npc_terminated');
  }

  const cap = checkSessionCap(state);
  if (cap.capped) {
    deps.logger.rejection({ sessionId, npcId, reason: 'session_cap_reached' });
    return reject(429, SESSION_CAPPED, 'session_cap_reached');
  }

  const limit = checkNpcLimit(npcId, npcState, state);
  const resolution = limit.limited
    ? forcedResolution(npcId, limit)
    : await resolveWithModel(request, state, history, invoke, deps.logger);

  // Doble fallo del Motor_IA: respuesta en personaje y CERO escritura, asi que el
  // contador, la confianza y el humor quedan intactos (Requisitos 10.3, 10.6, 19.x).
  if (resolution === null) {
    deps.logger.interaction({
      sessionId,
      npcId,
      resolvedAction: 'none',
      trustChange: 0,
      latencyMs: now() - startedAt,
    });
    return {
      statusCode: 200,
      body: {
        dialogue: FALLBACK_RESPONSES[npcId],
        action: 'none',
        params: {},
        mood: npcState.mood,
        trustChange: 0,
        newState: toClientState(state),
      },
    };
  }

  const applied = applyResolution({
    state,
    npcId,
    resolution,
    clientMessageSeq,
    playerMessage: request.message,
    history,
    now: now(),
  });

  try {
    await deps.store.updateAfterInteraction({
      sessionId,
      npcId,
      clientMessageSeq,
      state: applied.state,
      history: applied.history,
      ...(applied.gossipTargetNpcId === undefined
        ? {}
        : { gossipTargetNpcId: applied.gossipTargetNpcId }),
    });
  } catch (error) {
    if (error instanceof DuplicateInteractionError) {
      deps.logger.rejection({ sessionId, npcId, reason: 'duplicate_client_message_seq' });
      return replayAfterConflict(request, deps.store);
    }
    deps.logger.error({ sessionId, npcId, error });
    return reject(500, SAVE_FAILED, 'persistence_failed');
  }

  deps.logger.interaction({
    sessionId,
    npcId,
    resolvedAction: resolution.action,
    trustChange: resolution.trustChange,
    latencyMs: now() - startedAt,
  });

  return {
    statusCode: 200,
    body: toResponse(applied.storedResponse, applied.state),
  };
}

/**
 * Camino con inferencia: prompt -> Motor_IA -> parseo -> lista blanca de acciones ->
 * validacion de params. Devuelve `null` cuando el Motor_IA falla en los dos intentos.
 */
async function resolveWithModel(
  request: InteractionRequest,
  state: GameState,
  history: readonly ConversationMessage[],
  invoke: (prompt: string) => Promise<string>,
  logger: Logger,
): Promise<Resolution | null> {
  const npcState = state.npcs[request.npcId];
  const prompt = buildPrompt(
    request.npcId,
    state,
    npcState,
    history,
    npcState.pendingGossip,
    request.message,
  );

  let raw: string;
  try {
    raw = await invoke(prompt);
  } catch (error) {
    logger.error({ sessionId: request.sessionId, npcId: request.npcId, error });
    return null;
  }

  const parsed = parseNpcResponse(raw);
  const checked = validateAction(request.npcId, parsed.action, npcState);
  const paramCheck = validateParams(checked.action, parsed.params, state, npcState);
  // Params invalidos degradan la accion a "none" conservando dialogue, mood y
  // trust_change (Requisitos 10.5, 22.5).
  const params: ValidatedParams = paramCheck.ok ? paramCheck.params : { action: 'none' };

  return {
    dialogue: parsed.dialogue,
    action: params.action,
    params,
    mood: parsed.mood,
    trustChange: parsed.trust_change,
    memory: parsed.memory,
    // Un `refuse_sale` emitido por el modelo siempre es por confianza baja: el que viene
    // del limite lo produce `forcedResolution` (Requisito 11.8).
    ...(params.action === 'refuse_sale' ? { refusalTrigger: 'low_trust' as const } : {}),
  };
}

/** Accion_Terminal forzada por el limite del NPC, sin inferencia (Requisitos 11.1-11.3). */
function forcedResolution(npcId: NpcId, limit: Extract<NpcLimitCheck, { limited: true }>): Resolution {
  return {
    dialogue: LIMIT_RESPONSES[npcId],
    action: limit.forcedAction,
    params: forcedParams(npcId, limit.forcedAction),
    mood: LIMIT_MOODS[npcId],
    trustChange: 0,
    memory: '',
    ...(limit.refusalTrigger === undefined ? {} : { refusalTrigger: limit.refusalTrigger }),
  };
}

/** Respuesta almacenada para esa misma secuencia, o `null` si la entrega es nueva. */
function replayStored(
  state: GameState,
  npcId: NpcId,
  clientMessageSeq: number,
): InteractionOutcome | null {
  const stored: StoredNpcResponse | undefined = state.npcs[npcId].lastResponse;
  if (stored === undefined || stored.clientMessageSeq !== clientMessageSeq) return null;

  return { statusCode: 200, body: toResponse(stored, state) };
}

/**
 * La condition expression de `clientMessageSeq` cancelo la transaccion: otra entrega
 * gano la carrera. Se relee la sesion para contestar con la respuesta que si se guardo.
 */
async function replayAfterConflict(
  request: InteractionRequest,
  store: SessionStore,
): Promise<InteractionOutcome> {
  const snapshot = await store.getSession(request.sessionId);
  const replay =
    snapshot === null
      ? null
      : replayStored(snapshot.state, request.npcId, request.clientMessageSeq);

  return replay ?? reject(409, DUPLICATE_MESSAGE, 'duplicate_client_message_seq');
}

function toResponse(stored: StoredNpcResponse, state: GameState): SendMessageResponse {
  return {
    dialogue: stored.dialogue,
    action: stored.action,
    params: stored.params,
    mood: stored.mood,
    trustChange: stored.trustChange,
    newState: toClientState(state),
    ...(stored.gossipSent === undefined ? {} : { gossipSent: stored.gossipSent }),
  };
}

function reject(
  statusCode: 404 | 409 | 429 | 500,
  error: string,
  reason: string,
): InteractionOutcome {
  return { statusCode, body: { error, reason } };
}
