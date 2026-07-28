import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  ALL_ACTIONS,
  NPC_MOODS,
  arbMalformedModelOutput,
  arbNumberishValue,
  arbRawModelOutput,
  arbTrustChange,
  arbUnicodeNoise,
} from '@shared/test/arbitraries';

import { parseNpcResponse } from './response-parser';

const MAX_DIALOGUE_CHARS = 280;
const TRUST_BOUND = 15;

/** Contrato estructural de NpcResponse: se cumple para CUALQUIER entrada. */
function expectStructurallyValid(parsed: ReturnType<typeof parseNpcResponse>): void {
  expect(typeof parsed.dialogue).toBe('string');
  expect(parsed.dialogue.length).toBeLessThanOrEqual(MAX_DIALOGUE_CHARS);
  expect(ALL_ACTIONS).toContain(parsed.action);
  expect(NPC_MOODS).toContain(parsed.mood);
  expect(typeof parsed.params).toBe('object');
  expect(parsed.params).not.toBeNull();
  expect(Array.isArray(parsed.params)).toBe(false);
  expect(Number.isInteger(parsed.trust_change)).toBe(true);
  expect(parsed.trust_change).toBeGreaterThanOrEqual(-TRUST_BOUND);
  expect(parsed.trust_change).toBeLessThanOrEqual(TRUST_BOUND);
  expect(typeof parsed.memory).toBe('string');
}

/** Cualquier string: salida realista del modelo, texto arbitrario y ruido unicode. */
const arbAnyRawText: fc.Arbitrary<string> = fc.oneof(
  { arbitrary: arbRawModelOutput, weight: 4 },
  { arbitrary: fc.string(), weight: 2 },
  { arbitrary: arbUnicodeNoise, weight: 2 },
);

/**
 * Texto sin ninguna llave: no puede contener un objeto JSON, asi que el parser
 * esta obligado a devolver el fallback completo.
 */
const arbTextWithoutJsonObject: fc.Arbitrary<string> = fc
  .oneof(arbMalformedModelOutput, fc.string(), arbUnicodeNoise)
  .map((text) => text.replace(/[{}]/g, ''));

// Feature: la-gema-del-sol, Property 12: Malformed AI Response Produces Valid Fallback
// **Validates: Requirements 10.1, 10.5**
describe('Property 12: Malformed AI Response Produces Valid Fallback', () => {
  it('devuelve un NpcResponse valido para cualquier string y aplica el fallback sin JSON', () => {
    fc.assert(
      fc.property(arbAnyRawText, (raw) => {
        expectStructurallyValid(parseNpcResponse(raw));
      }),
    );

    fc.assert(
      fc.property(arbTextWithoutJsonObject, (raw) => {
        const parsed = parseNpcResponse(raw);

        expectStructurallyValid(parsed);
        expect(parsed.dialogue).toBe(raw.slice(0, MAX_DIALOGUE_CHARS));
        expect(parsed.action).toBe('none');
        expect(parsed.mood).toBe('neutral');
        expect(parsed.params).toEqual({});
        expect(parsed.trust_change).toBe(0);
        expect(parsed.memory).toBe('');
      }),
    );
  });
});

/** clamp(trunc(v), -15, +15), con -0 normalizado a 0. */
function clampTrunc(value: number): number {
  const truncated = Math.trunc(value) || 0;
  return Math.min(TRUST_BOUND, Math.max(-TRUST_BOUND, truncated));
}

/** Valor esperado segun el contrato: numeros y strings numericos; el resto, 0. */
function expectedTrustChange(value: unknown): number {
  const numeric =
    typeof value === 'number'
      ? value
      : typeof value === 'string'
        ? Number(value.trim())
        : Number.NaN;
  return Number.isFinite(numeric) ? clampTrunc(numeric) : 0;
}

interface TrustCase {
  token: string;
  expected: number;
}

/** Numeros crudos y numeros como string, incluyendo NaN, +-Infinity y -0. */
const arbNumericCase: fc.Arbitrary<TrustCase> = fc
  .tuple(arbTrustChange, fc.boolean())
  .map(([value, asString]) => ({
    token: asString ? JSON.stringify(String(value)) : String(value),
    expected: expectedTrustChange(asString ? String(value) : value),
  }));

/** Lo que el modelo suele colocar donde deberia ir un entero. */
const arbNumberishCase: fc.Arbitrary<TrustCase> = arbNumberishValue.map((value) => ({
  token: JSON.stringify(value) ?? 'undefined',
  expected: expectedTrustChange(value),
}));

/** Tokens que no son un numero utilizable: todos deben saldar en 0. */
const arbJunkCase: fc.Arbitrary<TrustCase> = fc
  .constantFrom(
    'null',
    'true',
    'false',
    '[]',
    '{}',
    '""',
    '"abc"',
    '" "',
    '"+7 monedas"',
    'NaN',
    'Infinity',
    '-Infinity',
    '1e999',
    '-1e999',
    'undefined',
  )
  .map((token) => ({ token, expected: 0 }));

/** Magnitudes extremas y fraccionarios: distinguen trunc de round y detectan un clamp ausente. */
const arbEdgeNumericCase: fc.Arbitrary<TrustCase> = fc.constantFrom<TrustCase>(
  { token: '1000000', expected: 15 },
  { token: '-1000000', expected: -15 },
  { token: '15.99', expected: 15 },
  { token: '-15.99', expected: -15 },
  { token: '14.99', expected: 14 },
  { token: '-14.99', expected: -14 },
  { token: '0.99', expected: 0 },
  { token: '-0.99', expected: 0 },
  { token: '"+12"', expected: 12 },
  { token: '"-12.7"', expected: -12 },
);

const arbTrustCase: fc.Arbitrary<TrustCase> = fc.oneof(
  { arbitrary: arbNumericCase, weight: 3 },
  { arbitrary: arbNumberishCase, weight: 2 },
  { arbitrary: arbJunkCase, weight: 2 },
  { arbitrary: arbEdgeNumericCase, weight: 2 },
);

function buildRawResponse(token: string): string {
  return `{"dialogue":"Toma tu antorcha.","action":"sell_item","params":{},"mood":"pleased","trust_change":${token},"memory":"trato cerrado"}`;
}

// Feature: la-gema-del-sol, Property 5: Trust Change Sanitization — Single Clamp to [-15, +15] in the Parser
// **Validates: Requirements 10.4**
describe('Property 5: Trust Change Sanitization — Single Clamp to [-15, +15] in the Parser', () => {
  it('normaliza cualquier trust_change a un entero en [-15, +15] de una sola pasada', () => {
    fc.assert(
      fc.property(arbTrustCase, ({ token, expected }) => {
        const { trust_change: sanitized } = parseNpcResponse(buildRawResponse(token));

        // Invariante universal de rango.
        expect(Number.isInteger(sanitized)).toBe(true);
        expect(sanitized).toBeGreaterThanOrEqual(-TRUST_BOUND);
        expect(sanitized).toBeLessThanOrEqual(TRUST_BOUND);
        expect(Object.is(sanitized, -0)).toBe(false);

        // Valor exacto contratado: clamp(trunc(v)), nunca redondeo al alza.
        expect(sanitized).toBe(expected);

        // Un segundo saneado no cambia nada: el clamp se aplica una sola vez y
        // los consumidores downstream reciben el delta ya saneado.
        expect(parseNpcResponse(buildRawResponse(String(sanitized))).trust_change).toBe(sanitized);
      }),
    );
  });
});
