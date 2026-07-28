import type { NpcActionType, NpcMood } from './npc-action';

export interface NpcResponse {
  dialogue: string;
  action: NpcActionType;
  params: Record<string, unknown>;
  mood: NpcMood;
  trust_change: number;
  memory: string;
}
