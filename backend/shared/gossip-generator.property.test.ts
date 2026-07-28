import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { ALL_ACTIONS, NPC_IDS, arbNpcActionType, arbNpcId, arbTimestamp } from '@shared/test/arbitraries';
import { GOSSIP_MATRIX, GOSSIP_TEMPLATES } from '@shared/types/agent-message';
import type { AgentMessage } from '@shared/types/agent-message';
import type { NpcId } from '@shared/types/npc-action';

import { generateGossip } from './gossip-generator';

/**
 * Tests de propiedad del sistema multi-agente. Los generadores recorren los 3 NPCs y las
 * 12 acciones, asi que las dos ramas (hay gossip / no hay gossip) quedan cubiertas por
 * construccion y no por casos elegidos a mano.
 *
 * Las expectativas se derivan de `GOSSIP_MATRIX` y `GOSSIP_TEMPLATES`, nunca de "marin" y
 * "aldor" escritos a mano: si la matriz cambia, los tests siguen siendo correctos.
 */

/** Destinos legitimos de un emisor, sin repeticiones y sin auto-envio. */
function expectedTargets(sourceNpc: NpcId): NpcId[] {
  return [...new Set(matrixTargets(sourceNpc))].filter((target) => target !== sourceNpc);
}

/** Lectura de la matriz con el tipo ensanchado a `NpcId[]` (kaelen tiene lista vacia). */
function matrixTargets(sourceNpc: NpcId): readonly NpcId[] {
  return GOSSIP_MATRIX[sourceNpc];
}

const ALL_TEMPLATE_VALUES: readonly (string | null)[] = Object.values(GOSSIP_TEMPLATES);

// Feature: la-gema-del-sol, Property 17: Inter-Agent Gossip Delivery Integrity
describe('Property 17: Inter-Agent Gossip Delivery Integrity', () => {
  /**
   * Para CUALQUIER accion con plantilla no nula cuyo emisor tenga destinos en la matriz,
   * se produce exactamente UN AgentMessage por destino listado, con todos sus campos
   * fijados. Y el complemento: plantilla nula O emisor sin destinos => array vacio (nunca
   * `null`), de modo que el llamador puede iterar sin comprobar nulos.
   *
   * El determinismo tambien se afirma aqui: mismas entradas con el mismo timestamp
   * inyectado producen una salida identica y el contenido sale de `GOSSIP_TEMPLATES`, lo
   * que descarta una segunda llamada al Motor_IA (Requisito 20.2).
   *
   * Alcance deliberado: esta propiedad cubre la GENERACION. La otra mitad del enunciado
   * (el gossip pendiente se incluye en el siguiente prompt del destinatario y despues se
   * limpia para no repetirse, Requisitos 20.3/20.7) vive en `prompt-builder.ts` y se
   * verifica con las Properties 13 y 22, cuyo modulo aun no existe (tarea 8.2).
   *
   * **Validates: Requirements 20.1, 20.2, 20.6, 20.7**
   */
  it('emite exactamente un mensaje por destino listado, o un array vacio en el complemento', () => {
    fc.assert(
      fc.property(arbNpcId, arbNpcActionType, arbTimestamp, (sourceNpc, action, timestamp) => {
        const template = GOSSIP_TEMPLATES[action];
        const targets = expectedTargets(sourceNpc);
        const messages = generateGossip(sourceNpc, action, timestamp);

        expect(Array.isArray(messages)).toBe(true);

        // Complemento: sin plantilla o sin destinos no hay nada que contar.
        if (template === null || targets.length === 0) {
          expect(messages).toEqual([]);
          return;
        }

        // Exactamente uno por destino, en la misma cardinalidad que la matriz.
        expect(messages).toHaveLength(targets.length);
        expect(messages.map((message) => message.targetNpc)).toEqual(targets);

        for (const targetNpc of targets) {
          const forTarget = messages.filter((message) => message.targetNpc === targetNpc);
          expect(forTarget).toHaveLength(1);

          const expected: AgentMessage = {
            sourceNpc,
            targetNpc,
            content: template,
            action,
            timestamp,
            delivered: false,
          };
          expect(forTarget[0]).toEqual(expected);
        }

        // El contenido es la constante de plantilla, no texto generado.
        for (const message of messages) {
          expect(message.content).toBe(template);
          expect(ALL_TEMPLATE_VALUES).toContain(message.content);
        }

        // Determinismo: una interaccion, cero inferencia, salida reproducible.
        expect(generateGossip(sourceNpc, action, timestamp)).toEqual(messages);
      }),
    );
  });
});

// Feature: la-gema-del-sol, Property 18: Gossip Matrix Enforcement
describe('Property 18: Gossip Matrix Enforcement', () => {
  /**
   * La matriz es la unica fuente de verdad sobre quien escucha a quien: todo mensaje
   * producido apunta a un destino listado en `GOSSIP_MATRIX[sourceNpc]` y nada mas.
   * Kaelen esta aislado, asi que no aparece como destino de ningun emisor ni produce
   * mensajes cuando es emisor. Tampoco existe auto-envio.
   *
   * **Validates: Requirements 20.6, 20.7**
   */
  it('solo produce mensajes hacia destinos listados en la matriz, nunca a Kaelen ni a si mismo', () => {
    fc.assert(
      fc.property(arbNpcId, arbNpcActionType, arbTimestamp, (sourceNpc, action, timestamp) => {
        const allowedTargets = matrixTargets(sourceNpc);
        const messages = generateGossip(sourceNpc, action, timestamp);

        for (const message of messages) {
          expect(message.sourceNpc).toBe(sourceNpc);
          expect(allowedTargets).toContain(message.targetNpc);
          expect(message.targetNpc).not.toBe(sourceNpc);
        }

        // Un NPC sin destinos en la matriz (Kaelen hoy) nunca emite, con ninguna accion.
        if (allowedTargets.length === 0) {
          expect(messages).toEqual([]);
        }

        // Ningun emisor, con ninguna accion, alcanza a un NPC que no lo escucha.
        for (const candidate of NPC_IDS) {
          if (allowedTargets.includes(candidate)) continue;
          expect(messages.some((message) => message.targetNpc === candidate)).toBe(false);
        }

        // Barrido completo emisor x accion: los destinos alcanzables son exactamente la
        // union de la matriz, y quien no es destino de nadie nunca recibe nada.
        const reachedTargets = new Set<NpcId>();
        for (const anySource of NPC_IDS) {
          for (const anyAction of ALL_ACTIONS) {
            for (const message of generateGossip(anySource, anyAction, timestamp)) {
              expect(matrixTargets(anySource)).toContain(message.targetNpc);
              reachedTargets.add(message.targetNpc);
            }
          }
        }
        const matrixUnion = new Set(NPC_IDS.flatMap((npcId) => expectedTargets(npcId)));
        expect([...reachedTargets].sort()).toEqual([...matrixUnion].sort());
        for (const npcId of NPC_IDS) {
          if (matrixUnion.has(npcId)) continue;
          expect(reachedTargets.has(npcId)).toBe(false);
        }
      }),
    );
  });
});
