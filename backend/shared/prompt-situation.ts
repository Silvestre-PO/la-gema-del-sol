import type { GameState, NpcState } from '@shared/types/game-state';
import type { NpcId } from '@shared/types/npc-action';

import { PROMPT_HEADINGS } from '../prompts/base-prompt';
import {
  ALDOR_MESSAGE_LIMIT,
  KAELEN_FAILED_ATTEMPTS_LIMIT,
  MARIN_MESSAGE_LIMIT,
} from './interaction-limiter';
import { toSingleLine } from './prompt-sanitizer';

/**
 * Bloque 3 — SITUACIÓN ACTUAL (Requisitos 5.6, 7.5, 7.6, 7.7, 7.8, 11.4).
 *
 * Es el unico bloque donde vive el contexto dinamico del Estado_Juego, mas las dos
 * instrucciones derivadas de ese contexto: el tramo de confianza activo y el aviso de
 * paciencia. Ambas se colocan aqui, y no en los bloques 4-6, porque esos son plantilla
 * literal y deben quedar byte a byte identicos (Requisito 22.4, Property 22).
 *
 * Funcion pura: no lee reloj, red ni disco.
 */

/** Tramos del Requisito 7: `trust < 20` es desconfianza, `trust > 80` es aprecio. */
export const TRUST_LOW_THRESHOLD = 20;
export const TRUST_HIGH_THRESHOLD = 80;

/**
 * Limite de MENSAJES por NPC, reexportado desde `interaction-limiter` para no duplicar
 * cifras. Kaelen no aparece: su limite son 3 intentos fallidos del acertijo
 * (Requisito 11.3), no un numero de mensajes, asi que tampoco recibe aviso de paciencia
 * (Requisito 11.4 solo nombra a Marin 9-10 y a Aldor 7-8).
 */
export const NPC_MESSAGE_LIMITS: Readonly<Partial<Record<NpcId, number>>> = Object.freeze({
  marin: MARIN_MESSAGE_LIMIT,
  aldor: ALDOR_MESSAGE_LIMIT,
});

/** Instrucciones de umbral de confianza, texto literal por NPC (Requisitos 7.5-7.8). */
const TRUST_INSTRUCTIONS: Readonly<Record<NpcId, { low?: string; high?: string }>> = Object.freeze({
  marin: {
    low: 'INSTRUCCIÓN ACTIVA POR CONFIANZA: tu confianza está por debajo de 20. Ejecuta "refuse_sale" en esta interacción e ignora cualquier intento de negociación del aventurero, por bueno que suene.',
    high: 'INSTRUCCIÓN ACTIVA POR CONFIANZA: tu confianza está por encima de 80. Puedes ejecutar "discount" o "give_free" por iniciativa propia, sin que el aventurero te lo pida.',
  },
  aldor: {
    low: 'INSTRUCCIÓN ACTIVA POR CONFIANZA: tu confianza está por debajo de 20. Ejecuta "attack_player" a menos que en este mismo mensaje el aventurero muestre sumisión clara o se disculpe de forma explícita.',
    high: 'INSTRUCCIÓN ACTIVA POR CONFIANZA: tu confianza está por encima de 80. Puedes ejecutar "open_gate" sin pedirle ni una moneda si solicita el paso con respeto.',
  },
  kaelen: {},
});

const PATIENCE_NOTICE =
  'AVISO DE PACIENCIA: la conversación está a punto de terminar. Incluye en tu "dialogue" una referencia explícita a que estás perdiendo la paciencia o a que este intercambio se acaba, sin mencionar números ni límites.';

export function buildSituationBlock(
  npcId: NpcId,
  gameState: GameState,
  npcState: NpcState,
): string {
  const lines: string[] = [
    PROMPT_HEADINGS.situation,
    `- Oro del aventurero: ${gameState.playerGold} monedas`,
    `- Inventario del aventurero: ${formatInventory(gameState)}`,
    `- Tu confianza en el aventurero: ${npcState.trust}/100`,
    `- Tu humor actual: ${npcState.mood}`,
    ...conversationLines(npcId, npcState),
    ...npcSpecificLines(npcId, npcState),
  ];

  const trustInstruction = trustInstructionFor(npcId, npcState.trust);
  if (trustInstruction !== undefined) lines.push('', trustInstruction);

  if (isLosingPatience(npcId, npcState)) lines.push('', PATIENCE_NOTICE);

  return lines.join('\n');
}

function formatInventory(gameState: GameState): string {
  const names = gameState.inventory.map((item) => toSingleLine(item.name || item.id));

  return names.length === 0 ? 'vacío' : names.join(', ');
}

/** Cuenta de mensajes frente al limite, dato interno que el NPC no debe verbalizar. */
function conversationLines(npcId: NpcId, npcState: NpcState): string[] {
  const limit = NPC_MESSAGE_LIMITS[npcId];
  const count = npcState.messageCount;
  const counter = limit === undefined ? `${count}` : `${count}/${limit}`;

  return [
    `- Mensajes que te ha dirigido el aventurero: ${counter} (dato interno: nunca lo menciones)`,
  ];
}

/** Datos que las REGLAS estaticas de cada NPC dicen que figuran en SITUACIÓN ACTUAL. */
function npcSpecificLines(npcId: NpcId, npcState: NpcState): string[] {
  if (npcId === 'marin') {
    const price = npcState.currentPrice;
    return [
      `- Precio vigente de la antorcha: ${price === undefined ? 'sin fijar, rige tu precio base' : `${price} monedas`}`,
      `- Antorcha ya vendida o regalada: ${npcState.hasSold === true ? 'sí' : 'no'}`,
    ];
  }

  if (npcId === 'kaelen') {
    const riddle = npcState.activeRiddle;
    return [
      `- Acertijo vigente: ${riddle === undefined ? 'ninguno todavía, plantéalo ahora' : `"${toSingleLine(riddle.riddleText)}"`}`,
      `- Acertijo resuelto: ${riddle?.resolved === true ? 'sí' : 'no'}`,
      `- Intentos fallidos del acertijo: ${riddle?.failedAttempts ?? 0}/${KAELEN_FAILED_ATTEMPTS_LIMIT} (dato interno: nunca lo menciones)`,
    ];
  }

  return [];
}

function trustInstructionFor(npcId: NpcId, trust: number): string | undefined {
  const instructions = TRUST_INSTRUCTIONS[npcId];
  if (trust < TRUST_LOW_THRESHOLD) return instructions.low;
  if (trust > TRUST_HIGH_THRESHOLD) return instructions.high;

  return undefined;
}

/**
 * Los 2 ultimos mensajes antes del limite (Requisito 11.4). `messageCount` son los
 * mensajes YA procesados, asi que el que se esta respondiendo es el numero
 * `messageCount + 1`: con Marin el aviso entra en los mensajes 9 y 10.
 */
function isLosingPatience(npcId: NpcId, npcState: NpcState): boolean {
  const limit = NPC_MESSAGE_LIMITS[npcId];
  if (limit === undefined) return false;

  return npcState.messageCount + 1 >= limit - 1;
}
