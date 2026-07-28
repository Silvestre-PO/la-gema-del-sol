import { GOSSIP_MATRIX, GOSSIP_TEMPLATES } from '@shared/types/agent-message';
import type { AgentMessage } from '@shared/types/agent-message';
import type { NpcActionType, NpcId } from '@shared/types/npc-action';

/**
 * Sistema multi-agente: convierte una accion ya ejecutada en gossip para otros NPCs
 * (Requisitos 20.1, 20.2, 20.6; Properties 17 y 18).
 *
 * Dos decisiones de diseno importantes:
 * - **Determinista, sin inferencia.** El contenido sale de `GOSSIP_TEMPLATES`, nunca de
 *   una segunda llamada al Motor_IA (Requisito 20.2). Una interaccion = una invocacion,
 *   asi la latencia y el coste quedan acotados.
 * - **Puro, sin reloj propio.** El `timestamp` se inyecta como parametro (por defecto
 *   `Date.now()`), de modo que la funcion es totalmente determinista cuando el llamador
 *   lo pasa y sigue siendo comoda de usar cuando no.
 *
 * La matriz es la unica fuente de verdad sobre quien escucha a quien: solo se emiten
 * mensajes hacia los destinos listados en `GOSSIP_MATRIX[sourceNpc]`, cualquier otro se
 * descarta en silencio. Kaelen no aparece como destino de nadie ni tiene destinos
 * propios, asi que nunca envia ni recibe gossip.
 *
 * Devuelve `[]` (nunca `null`) cuando no hay nada que contar, para que el llamador
 * (`handle-message`) pueda iterar sin comprobar nulos.
 */
export function generateGossip(
  sourceNpc: NpcId,
  action: NpcActionType,
  timestamp: number = Date.now(),
): AgentMessage[] {
  const content = GOSSIP_TEMPLATES[action];
  if (content === null) return [];

  const targets = GOSSIP_MATRIX[sourceNpc];
  if (targets.length === 0) return [];

  const seen = new Set<NpcId>();
  const messages: AgentMessage[] = [];

  for (const targetNpc of targets) {
    // Un destino repetido o el propio emisor no producen un mensaje extra: Property 17
    // exige exactamente uno por destino listado.
    if (targetNpc === sourceNpc || seen.has(targetNpc)) continue;
    seen.add(targetNpc);

    messages.push({
      sourceNpc,
      targetNpc,
      content,
      action,
      timestamp,
      // `delivered` lo pone en true el prompt-builder al consumir el gossip pendiente.
      delivered: false,
    });
  }

  return messages;
}
