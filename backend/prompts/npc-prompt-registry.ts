import type { NpcId } from '@shared/types/npc-action';

import { ALDOR_PROMPT } from './aldor-prompt';
import type { NpcStaticPrompt } from './base-prompt';
import { KAELEN_PROMPT } from './kaelen-prompt';
import { MARIN_PROMPT } from './marin-prompt';

/**
 * Unico indice de los bloques estaticos por NPC (2, 4, 5 y 6). El prompt-builder resuelve
 * la plantilla desde aqui, de modo que un `npcId` nuevo obliga a registrar su prompt en
 * este mapa y no puede acabar componiendo un prompt sin personaje ni acciones.
 */
export const NPC_STATIC_PROMPTS: Record<NpcId, NpcStaticPrompt> = Object.freeze({
  marin: MARIN_PROMPT,
  aldor: ALDOR_PROMPT,
  kaelen: KAELEN_PROMPT,
});
