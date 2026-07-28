import type { AgentMessage, GossipSentEvent } from './agent-message';
import type { NpcActionType, NpcId, NpcMood } from './npc-action';
import type { Riddle } from './riddle';

export interface GameState {
  sessionId: string;
  currentMap: 'pueblo' | 'mazmorra';
  playerGold: number;
  inventory: InventoryItem[];
  gateOpen: boolean;
  gameStatus: 'playing' | 'won' | 'lost';
  loseReason?: string;
  npcs: Record<NpcId, NpcState>;
  stats: SessionStats;
  createdAt: number;
  updatedAt: number;
  ttl: number;
}

export interface NpcState {
  trust: number;
  mood: NpcMood;
  messageCount: number;
  /** Resumenes de memoria acumulados por NPC. */
  memory: string[];
  /** Marin: la antorcha ya fue vendida o regalada. */
  hasSold?: boolean;
  /** Marin: precio autoritativo de la antorcha usado por `sell_item`. */
  currentPrice?: number;
  /** Kaelen: acertijo activo (contiene `resolved` y `failedAttempts`). */
  activeRiddle?: Riddle;
  /** El NPC rechazo seguir interactuando (Accion_Terminal). */
  terminated?: boolean;
  /** Mensajes entre agentes pendientes de entrega a este NPC. */
  pendingGossip: AgentMessage[];
  /**
   * Ultima respuesta ya entregada para este NPC, guarda de idempotencia (Requisito 12.2).
   * Se persiste en el item `NPC#{npcId}` y es de uso exclusivo del Backend: una entrega
   * duplicada con el mismo `clientMessageSeq` se contesta con este contenido, sin una
   * segunda invocacion al Motor_IA y sin mutar el Estado_Juego. Nunca viaja al frontend.
   */
  lastResponse?: StoredNpcResponse;
}

/**
 * Respuesta persistida de una interaccion ya procesada. No guarda el Estado_Juego: al
 * responder una entrega duplicada, el estado que se devuelve es el que ya esta en la
 * tabla, que es precisamente el resultado de esa interaccion.
 */
export interface StoredNpcResponse {
  /** Secuencia del cliente que produjo esta respuesta. */
  clientMessageSeq: number;
  dialogue: string;
  action: NpcActionType;
  params: Record<string, unknown>;
  mood: NpcMood;
  trustChange: number;
  gossipSent?: GossipSentEvent;
}
// NOTA: el historial de conversacion NO forma parte de NpcState. Vive exclusivamente
// en el item de DynamoDB SK=`HISTORY#{npcId}` (unica fuente de verdad) y lo carga
// aparte handle-message para pasarlo al prompt-builder. Asi se evitan dos copias
// divergentes de la misma conversacion.

export interface ConversationMessage {
  role: 'player' | 'npc';
  text: string;
  timestamp: number;
}

export interface InventoryItem {
  id: 'antorcha' | 'gema_del_sol';
  name: string;
  icon: string;
}

export interface SessionStats {
  /** Cuenta mensajes del jugador (los fallbacks quedan excluidos). */
  totalMessages: number;
  startTime: number;
  favorableActions: Array<{ npcId: NpcId; action: NpcActionType }>;
}
