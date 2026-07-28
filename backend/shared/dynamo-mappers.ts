import type { ConversationMessage, GameState, NpcState } from '@shared/types/game-state';
import type { NpcId } from '@shared/types/npc-action';

/**
 * Mapeadores item <-> tipo compartido del single-table design (design.md > Data Models).
 *
 * Esquema de claves, unica fuente de verdad:
 *   PK = `SESSION#{sessionId}`, SK = `STATE` | `NPC#{npcId}` | `HISTORY#{npcId}`
 *
 * El historial vive SOLO en `HISTORY#{npcId}`: ni el item de estado ni el item de NPC
 * lo duplican (Requisito 12.3).
 */

export const SESSION_TTL_SECONDS = 60 * 60;

/** Ultimos 20 mensajes por NPC (design.md > Data Models). */
export const HISTORY_LIMIT = 20;

export const NPC_IDS: readonly NpcId[] = ['marin', 'aldor', 'kaelen'];

export const STATE_SK = 'STATE';

export type DynamoItem = Record<string, unknown>;

export const sessionPk = (sessionId: string): string => `SESSION#${sessionId}`;
export const npcSk = (npcId: NpcId): string => `NPC#${npcId}`;
export const historySk = (npcId: NpcId): string => `HISTORY#${npcId}`;

/** TTL de DynamoDB en segundos epoch: ahora + 60 minutos (Requisito 12.6). */
export function computeTtl(nowMs: number): number {
  return Math.floor(nowMs / 1000) + SESSION_TTL_SECONDS;
}

/**
 * `ttl` se escribe en TODOS los items de la sesion, no solo en `STATE`: DynamoDB borra
 * item a item, asi que sin este atributo los items de NPC e historial sobrevivirian a
 * la expiracion de la sesion.
 */
export function toStateItem(state: GameState, nowMs: number): DynamoItem {
  const item: DynamoItem = {
    PK: sessionPk(state.sessionId),
    SK: STATE_SK,
    currentMap: state.currentMap,
    playerGold: state.playerGold,
    inventory: state.inventory,
    gateOpen: state.gateOpen,
    gameStatus: state.gameStatus,
    stats: state.stats,
    createdAt: state.createdAt,
    updatedAt: nowMs,
    ttl: computeTtl(nowMs),
  };
  if (state.loseReason !== undefined) item.loseReason = state.loseReason;
  return item;
}

export function toNpcItem(
  sessionId: string,
  npcId: NpcId,
  npc: NpcState,
  nowMs: number,
): DynamoItem {
  const item: DynamoItem = {
    PK: sessionPk(sessionId),
    SK: npcSk(npcId),
    trust: npc.trust,
    mood: npc.mood,
    messageCount: npc.messageCount,
    memory: npc.memory,
    pendingGossip: npc.pendingGossip,
    ttl: computeTtl(nowMs),
  };
  // Los opcionales se omiten en vez de escribirse como undefined (DynamoDB los rechaza).
  if (npc.hasSold !== undefined) item.hasSold = npc.hasSold;
  if (npc.currentPrice !== undefined) item.currentPrice = npc.currentPrice;
  if (npc.activeRiddle !== undefined) item.activeRiddle = npc.activeRiddle;
  if (npc.terminated !== undefined) item.terminated = npc.terminated;
  // Guarda de idempotencia (Requisito 12.2): la ultima respuesta entregada vive en el
  // item del propio NPC, junto al `messageCount` que la condition expression compara.
  if (npc.lastResponse !== undefined) item.lastResponse = npc.lastResponse;
  return item;
}

export function toHistoryItem(
  sessionId: string,
  npcId: NpcId,
  messages: readonly ConversationMessage[],
  nowMs: number,
): DynamoItem {
  return {
    PK: sessionPk(sessionId),
    SK: historySk(npcId),
    messages: messages.slice(-HISTORY_LIMIT),
    ttl: computeTtl(nowMs),
  };
}

/** Forma persistida del item de estado; la tabla solo la escribe este cliente. */
type StoredStateItem = Omit<GameState, 'sessionId' | 'npcs'>;
type StoredNpcItem = NpcState;
type StoredHistoryItem = { messages?: ConversationMessage[] };

export function fromStateItem(sessionId: string, item: DynamoItem): Omit<GameState, 'npcs'> {
  const stored = item as unknown as StoredStateItem;
  const state: Omit<GameState, 'npcs'> = {
    sessionId,
    currentMap: stored.currentMap,
    playerGold: stored.playerGold,
    inventory: stored.inventory ?? [],
    gateOpen: stored.gateOpen,
    gameStatus: stored.gameStatus,
    stats: stored.stats,
    createdAt: stored.createdAt,
    updatedAt: stored.updatedAt,
    ttl: stored.ttl,
  };
  return stored.loseReason === undefined ? state : { ...state, loseReason: stored.loseReason };
}

export function fromNpcItem(item: DynamoItem): NpcState {
  const stored = item as unknown as StoredNpcItem;
  const npc: NpcState = {
    trust: stored.trust,
    mood: stored.mood,
    messageCount: stored.messageCount,
    memory: stored.memory ?? [],
    pendingGossip: stored.pendingGossip ?? [],
  };
  if (stored.hasSold !== undefined) npc.hasSold = stored.hasSold;
  if (stored.currentPrice !== undefined) npc.currentPrice = stored.currentPrice;
  if (stored.activeRiddle !== undefined) npc.activeRiddle = stored.activeRiddle;
  if (stored.terminated !== undefined) npc.terminated = stored.terminated;
  if (stored.lastResponse !== undefined) npc.lastResponse = stored.lastResponse;
  return npc;
}

export function fromHistoryItem(item: DynamoItem): ConversationMessage[] {
  return (item as unknown as StoredHistoryItem).messages ?? [];
}

/** Devuelve el `npcId` de un SK `NPC#...` o `HISTORY#...`, o `null` si no es valido. */
function npcIdFromSk(sk: string, prefix: 'NPC#' | 'HISTORY#'): NpcId | null {
  if (!sk.startsWith(prefix)) return null;
  const candidate = sk.slice(prefix.length);
  return NPC_IDS.find((npcId) => npcId === candidate) ?? null;
}

export interface SessionSnapshot {
  state: GameState;
  /** Unica fuente del historial: los items `HISTORY#{npcId}`. */
  history: Record<NpcId, ConversationMessage[]>;
}

/**
 * Reconstruye el snapshot desde los items devueltos por la Query. Una sesion incompleta
 * (sin `STATE` o sin alguno de los tres `NPC#`) se trata como inexistente para que el
 * llamador cree una nueva (Requisito 12.5).
 */
export function buildSnapshot(sessionId: string, items: DynamoItem[]): SessionSnapshot | null {
  let stateItem: DynamoItem | undefined;
  const npcs: Partial<Record<NpcId, NpcState>> = {};
  const history: Record<NpcId, ConversationMessage[]> = { marin: [], aldor: [], kaelen: [] };

  for (const item of items) {
    const sk = typeof item.SK === 'string' ? item.SK : '';
    if (sk === STATE_SK) {
      stateItem = item;
      continue;
    }
    const npcOwner = npcIdFromSk(sk, 'NPC#');
    if (npcOwner !== null) {
      npcs[npcOwner] = fromNpcItem(item);
      continue;
    }
    const historyOwner = npcIdFromSk(sk, 'HISTORY#');
    if (historyOwner !== null) history[historyOwner] = fromHistoryItem(item);
  }

  if (stateItem === undefined) return null;
  const { marin, aldor, kaelen } = npcs;
  if (marin === undefined || aldor === undefined || kaelen === undefined) return null;

  return {
    state: { ...fromStateItem(sessionId, stateItem), npcs: { marin, aldor, kaelen } },
    history,
  };
}
