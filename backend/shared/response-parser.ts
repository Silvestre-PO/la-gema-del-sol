import type { NpcActionType, NpcMood } from '@shared/types/npc-action';
import type { NpcResponse } from '@shared/types/npc-response';

// El Motor_IA es entrada NO confiable: este modulo nunca lanza excepciones y
// devuelve siempre un NpcResponse valido (Property 12).
// Es tambien el UNICO lugar donde trust_change se limita a [-15, +15]
// (Property 5): trust-calculator solo acota el resultado a [0, 100].

const MAX_DIALOGUE_CHARS = 280;
const TRUST_CHANGE_BOUND = 15;

const KNOWN_ACTIONS = new Set<string>([
  'sell_item',
  'discount',
  'give_free',
  'refuse_sale',
  'open_gate',
  'accept_bribe',
  'refuse',
  'attack_player',
  'ask_riddle',
  'give_hint',
  'give_gem',
  'none',
]);

const VALID_MOODS = new Set<string>(['neutral', 'pleased', 'annoyed', 'suspicious', 'angry']);

export function parseNpcResponse(rawText: string): NpcResponse {
  const raw = typeof rawText === 'string' ? rawText : '';
  const parsed = extractJsonObject(raw);

  if (parsed === null) {
    return {
      dialogue: toDialogue(raw),
      action: 'none',
      mood: 'neutral',
      params: {},
      trust_change: 0,
      memory: '',
    };
  }

  return {
    dialogue: readDialogue(parsed['dialogue'], raw),
    action: readAction(parsed['action']),
    params: isPlainObject(parsed['params']) ? parsed['params'] : {},
    mood: readMood(parsed['mood']),
    trust_change: readTrustChange(parsed['trust_change']),
    memory: typeof parsed['memory'] === 'string' ? parsed['memory'] : '',
  };
}

/**
 * Intenta JSON.parse directo y, si falla, extrae el primer objeto JSON
 * balanceado del texto (el modelo suele envolver el JSON en prosa o en vallas
 * markdown). El escaneo es lineal y consciente de strings/escapes, por lo que
 * no puede colgarse ni lanzar con entradas patologicas.
 */
function extractJsonObject(raw: string): Record<string, unknown> | null {
  const direct = tryParse(raw);
  if (direct !== null) return direct;

  const start = raw.indexOf('{');
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < raw.length; i += 1) {
    const char = raw[i];

    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }

    if (char === '"') inString = true;
    else if (char === '{') depth += 1;
    else if (char === '}') {
      depth -= 1;
      if (depth === 0) return tryParse(raw.slice(start, i + 1));
    }
  }

  return null;
}

function tryParse(text: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(text);
    return isPlainObject(value) ? value : null;
  } catch {
    return null;
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readDialogue(value: unknown, raw: string): string {
  if (typeof value === 'string' && value.trim().length > 0) return toDialogue(value);
  return toDialogue(raw);
}

// El dialogue contratado es de 280 chars como maximo (Req 5.2): un texto mas
// largo (incluido el raw del fallback) se recorta a un prefijo de 280 chars
// antes de llegar al jugador.
function toDialogue(text: string): string {
  return text.length > MAX_DIALOGUE_CHARS ? text.slice(0, MAX_DIALOGUE_CHARS) : text;
}

// Solo se comprueba que la accion exista; la lista blanca por NPC es
// responsabilidad de action-validator.ts.
function readAction(value: unknown): NpcActionType {
  return typeof value === 'string' && KNOWN_ACTIONS.has(value) ? (value as NpcActionType) : 'none';
}

function readMood(value: unknown): NpcMood {
  return typeof value === 'string' && VALID_MOODS.has(value) ? (value as NpcMood) : 'neutral';
}

// Acepta numeros y strings numericos. Redondeo hacia cero (Math.trunc), de modo
// que un valor fraccionario nunca aumenta su magnitud. NaN e Infinity -> 0.
function readTrustChange(value: unknown): number {
  const numeric = typeof value === 'number' ? value : typeof value === 'string' ? Number(value.trim()) : Number.NaN;
  if (!Number.isFinite(numeric)) return 0;

  const integer = Math.trunc(numeric) || 0; // normaliza -0 a 0
  if (integer > TRUST_CHANGE_BOUND) return TRUST_CHANGE_BOUND;
  if (integer < -TRUST_CHANGE_BOUND) return -TRUST_CHANGE_BOUND;
  return integer;
}
