import type { GossipSentEvent } from './agent-message';
import type { ConversationMessage, GameState } from './game-state';
import type { NpcActionType, NpcId, NpcMood } from './npc-action';

export interface SendMessageRequest {
  sessionId: string;
  npcId: NpcId;
  /** Revalidado en el servidor: 1-280 caracteres despues del trim. */
  message: string;
  /** Guarda de idempotencia contra entregas duplicadas. */
  clientMessageSeq: number;
}

export interface SendMessageResponse {
  dialogue: string;
  action: NpcActionType;
  params: Record<string, unknown>;
  mood: NpcMood;
  trustChange: number;
  newState: Partial<GameState>;
  /** Evento de comunicacion entre agentes para el badge de la UI (Requisito 20.5). */
  gossipSent?: GossipSentEvent;
}

export interface InitSessionResponse {
  sessionId: string;
  state: GameState;
}

export interface GetStateResponse {
  /** Sesion efectiva: distinta de la solicitada cuando el backend creo una nueva. */
  sessionId: string;
  state: GameState;
  /** Historial por NPC para restaurar el Panel_Dialogo (Requisito 12.4). */
  history: Record<NpcId, ConversationMessage[]>;
  /** `true` si la sesion solicitada no existia o expiro y hubo que crear otra. */
  isNewSession: boolean;
}
