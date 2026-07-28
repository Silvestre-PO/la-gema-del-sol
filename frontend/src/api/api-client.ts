import { getClientConfig } from '../config';

import type { NpcId } from '@shared/types/npc-action';
import type {
  GetStateResponse,
  InitSessionResponse,
  SendMessageRequest,
  SendMessageResponse,
} from '@shared/types/api-contracts';

/** Error descriptivo mapeado desde códigos HTTP conocidos. */
export interface ApiError {
  code: 'invalid_message' | 'rate_limited' | 'network' | 'unknown';
  message: string;
}

/** Contadores monotónicos de clientMessageSeq por NPC. */
const seqCounters: Map<NpcId, number> = new Map();

/** Reinicia los contadores de secuencia (para nuevas sesiones). */
export function resetSeqCounters(): void {
  seqCounters.clear();
}

function nextSeq(npcId: NpcId): number {
  const current = seqCounters.get(npcId) ?? 0;
  const next = current + 1;
  seqCounters.set(npcId, next);
  return next;
}

function getBaseUrl(): string {
  return getClientConfig().apiBaseUrl;
}

function mapHttpError(status: number): ApiError {
  if (status === 400) {
    return { code: 'invalid_message', message: 'Mensaje inválido.' };
  }
  if (status === 429) {
    return {
      code: 'rate_limited',
      message: 'Los habitantes ya no tienen más que decirte.',
    };
  }
  return { code: 'unknown', message: `Error inesperado (${status}).` };
}

/**
 * Crea una nueva sesión en el backend.
 */
export async function initSession(): Promise<InitSessionResponse> {
  const url = `${getBaseUrl()}/session/init`;

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  });

  if (!res.ok) {
    throw mapHttpError(res.status);
  }

  resetSeqCounters();
  return res.json() as Promise<InitSessionResponse>;
}

/**
 * Envía un mensaje del jugador a un NPC.
 * Incrementa automáticamente el clientMessageSeq para el NPC indicado.
 */
export async function sendMessage(
  request: Omit<SendMessageRequest, 'clientMessageSeq'>,
): Promise<SendMessageResponse> {
  const url = `${getBaseUrl()}/message`;
  const seq = nextSeq(request.npcId);

  const body: SendMessageRequest = {
    ...request,
    clientMessageSeq: seq,
  };

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    // En error, revertimos el seq para que el reenvío use el mismo número.
    seqCounters.set(request.npcId, seq - 1);
    throw mapHttpError(res.status);
  }

  return res.json() as Promise<SendMessageResponse>;
}

/**
 * Recupera el estado actual de una sesión existente.
 */
export async function getState(sessionId: string): Promise<GetStateResponse> {
  const url = `${getBaseUrl()}/session/state?sessionId=${encodeURIComponent(sessionId)}`;

  const res = await fetch(url, { method: 'GET' });

  if (!res.ok) {
    throw mapHttpError(res.status);
  }

  return res.json() as Promise<GetStateResponse>;
}
