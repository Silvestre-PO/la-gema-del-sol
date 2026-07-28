// Barrel export de los tipos y constantes compartidos entre frontend y backend.

export type {
  AldorAction,
  KaelenAction,
  MarinAction,
  NpcActionType,
  NpcId,
  NpcMood,
} from './npc-action';

export type { Riddle } from './riddle';

export type {
  ConversationMessage,
  GameState,
  InventoryItem,
  NpcState,
  SessionStats,
  StoredNpcResponse,
} from './game-state';

export type { NpcResponse } from './npc-response';

export type {
  GetStateResponse,
  InitSessionResponse,
  SendMessageRequest,
  SendMessageResponse,
} from './api-contracts';

export type { AgentMessage, GossipSentEvent } from './agent-message';
export { GOSSIP_MATRIX, GOSSIP_TEMPLATES } from './agent-message';
