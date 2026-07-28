import type { AgentMessage } from '@shared/types/agent-message';
import type { ConversationMessage, GameState, NpcState } from '@shared/types/game-state';
import type { NpcId } from '@shared/types/npc-action';

import { BASE_PROMPT } from '../prompts/base-prompt';
import { NPC_STATIC_PROMPTS } from '../prompts/npc-prompt-registry';
import {
  buildGossipBlock,
  buildHistoryBlock,
  buildPlayerInputBlock,
} from './prompt-sections';
import { buildSituationBlock } from './prompt-situation';

/**
 * Constructor de prompts: compone los 9 bloques de `.kiro/steering/npc-prompts.md`
 * (Requisitos 5.6, 7.5-7.8, 11.4, 20.3, 20.4, 22.3, 22.4; Properties 13 y 22).
 *
 * ORDEN: el array `blocks` ES el orden. 1 base, 2 personaje, 3 situacion, 4 confianza,
 * 5 acciones, 6 reglas, 7 gossip, 8 historial, 9 input del jugador. Solo se filtran las
 * cadenas vacias (el bloque 7 cuando no hay gossip), lo que no puede reordenar nada, y el
 * bloque 9 es siempre el ultimo elemento porque nada se anade tras el.
 *
 * SEGURIDAD: los bloques 1, 2, 4, 5 y 6 se COPIAN tal cual desde `prompts/`, sin
 * interpolar nada; el mensaje del jugador solo aparece dentro de la region delimitada del
 * bloque 9, y ahi entra saneado de los dos delimitadores. Ninguna regla del sistema, lista
 * de ACCIONES PERMITIDAS ni parte del contrato JSON se deriva de su texto.
 *
 * Funcion pura: sin E/S y sin reloj. El historial y el gossip pendiente los carga
 * `handle-message` desde DynamoDB (`HISTORY#{npcId}` y `NPC#{npcId}`) y los pasa como
 * argumentos, de modo que el mismo estado produce siempre el mismo prompt.
 */
export function buildPrompt(
  npcId: NpcId,
  gameState: GameState,
  npcState: NpcState,
  history: readonly ConversationMessage[],
  pendingGossip: readonly AgentMessage[],
  playerMessage: string,
): string {
  const staticPrompt = NPC_STATIC_PROMPTS[npcId];

  const blocks: string[] = [
    BASE_PROMPT,
    staticPrompt.character,
    buildSituationBlock(npcId, gameState, npcState),
    staticPrompt.trust,
    staticPrompt.actions,
    staticPrompt.rules,
    buildGossipBlock(npcId, pendingGossip),
    buildHistoryBlock(npcId, history),
    buildPlayerInputBlock(playerMessage),
  ];

  return blocks.filter((block) => block.length > 0).join('\n\n');
}
