import type { GossipSentEvent } from '@shared/types/agent-message';
import type {
  ConversationMessage,
  GameState,
  NpcState,
  StoredNpcResponse,
} from '@shared/types/game-state';
import type { NpcActionType, NpcId, NpcMood } from '@shared/types/npc-action';

import { type RefusalTrigger, executeAction } from './action-executor';
import { computeTtl } from './dynamo-mappers';
import { generateGossip } from './gossip-generator';
import type { ValidatedParams } from './param-validator';
import { applyTrustChange } from './trust-calculator';

/**
 * Transicion de estado de UNA interaccion ya resuelta: contador -> accion -> confianza
 * -> gossip (Requisitos 6.3, 7.2, 10.6, 12.2, 19.3, 20.1).
 *
 * Funcion pura, sin E/S ni reloj propio: recibe el estado leido, devuelve el estado a
 * persistir. Ese orden es el del propio `tasks.md` y no es intercambiable: el contador se
 * incrementa ANTES de ejecutar la accion (el ejecutor deriva de `messageCount` el
 * disparador de `refuse_sale` cuando el llamador no lo pasa explicito) y el gossip se
 * genera DESPUES, sobre la accion ya resuelta.
 *
 * Las respuestas de fallback no pasan por aqui: no incrementan el contador y no tocan
 * confianza ni humor (Requisitos 10.6, 19.x), asi que simplemente no producen escritura.
 */

/** Resumenes de memoria conservados por NPC; acota el tamano del item de DynamoDB. */
export const MEMORY_LIMIT = 10;

/** Resultado del turno, ya saneado: nada de aqui proviene sin validar del Motor_IA. */
export interface Resolution {
  dialogue: string;
  action: NpcActionType;
  params: ValidatedParams;
  mood: NpcMood;
  trustChange: number;
  memory: string;
  /** Explicito para `refuse_sale`: decide si el rechazo es terminal (Requisito 11.8). */
  refusalTrigger?: RefusalTrigger;
}

export interface ApplyResolutionInput {
  state: GameState;
  npcId: NpcId;
  resolution: Resolution;
  clientMessageSeq: number;
  playerMessage: string;
  history: readonly ConversationMessage[];
  now: number;
}

export interface AppliedInteraction {
  state: GameState;
  history: ConversationMessage[];
  /** Destinatario del gossip generado, si hubo (design.md > Access Patterns 2). */
  gossipTargetNpcId?: NpcId;
  gossipSent?: GossipSentEvent;
  storedResponse: StoredNpcResponse;
}

export function applyResolution(input: ApplyResolutionInput): AppliedInteraction {
  const { state, npcId, resolution, now } = input;

  const counted = countMessage(state, npcId, now);
  const executed = executeAction(counted, npcId, resolution.action, resolution.params, {
    refusalTrigger: resolution.refusalTrigger,
  });

  // La matriz permite a lo sumo un destino por emisor, asi que el gossip generado viaja
  // en un unico item extra de la transaccion.
  const gossip = generateGossip(npcId, resolution.action, now);
  const target = gossip[0]?.targetNpc;

  const storedResponse: StoredNpcResponse = {
    clientMessageSeq: input.clientMessageSeq,
    dialogue: resolution.dialogue,
    action: resolution.action,
    params: toClientParams(resolution.params),
    mood: resolution.mood,
    trustChange: resolution.trustChange,
    ...(target === undefined ? {} : { gossipSent: { source: npcId, target } }),
  };

  const npc = executed.npcs[npcId];
  const speaker = withNpc(executed, npcId, {
    trust: applyTrustChange(npc.trust, resolution.trustChange),
    mood: resolution.mood,
    memory: appendMemory(npc.memory, resolution.memory),
    // El gossip incluido en el prompt ya fue entregado: se limpia en la misma
    // transaccion para no repetirlo (Requisito 20.3).
    pendingGossip: [],
    lastResponse: storedResponse,
  });

  const withGossip =
    target === undefined
      ? speaker
      : withNpc(speaker, target, {
          pendingGossip: [...speaker.npcs[target].pendingGossip, ...gossip],
        });

  return {
    state: withGossip,
    history: appendHistory(input.history, input.playerMessage, resolution.dialogue, now),
    ...(target === undefined ? {} : { gossipTargetNpcId: target, gossipSent: storedResponse.gossipSent }),
    storedResponse,
  };
}

/** Params que ve el jugador: los ya validados, sin el discriminante interno. */
export function toClientParams(params: ValidatedParams): Record<string, unknown> {
  const { action: _discriminant, ...rest } = params;
  return rest;
}

/** El estado que viaja al frontend nunca lleva la guarda de idempotencia del servidor. */
export function toClientState(state: GameState): GameState {
  const npcs = { ...state.npcs };
  for (const npcId of Object.keys(npcs) as NpcId[]) {
    const { lastResponse: _stored, ...rest } = npcs[npcId];
    npcs[npcId] = rest;
  }
  return { ...state, npcs };
}

function countMessage(state: GameState, npcId: NpcId, now: number): GameState {
  const counted = withNpc(state, npcId, { messageCount: state.npcs[npcId].messageCount + 1 });

  return {
    ...counted,
    stats: { ...counted.stats, totalMessages: counted.stats.totalMessages + 1 },
    updatedAt: now,
    ttl: computeTtl(now),
  };
}

function appendHistory(
  history: readonly ConversationMessage[],
  playerMessage: string,
  dialogue: string,
  now: number,
): ConversationMessage[] {
  return [
    ...history,
    { role: 'player', text: playerMessage, timestamp: now },
    { role: 'npc', text: dialogue, timestamp: now },
  ];
}

function appendMemory(memory: readonly string[], entry: string): string[] {
  const trimmed = entry.trim();
  if (trimmed.length === 0) return [...memory];

  return [...memory, trimmed].slice(-MEMORY_LIMIT);
}

function withNpc(state: GameState, npcId: NpcId, patch: Partial<NpcState>): GameState {
  return { ...state, npcs: { ...state.npcs, [npcId]: { ...state.npcs[npcId], ...patch } } };
}
