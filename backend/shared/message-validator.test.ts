import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { arbUnicodeNoise, arbUnknownValue } from '@shared/test/arbitraries';

import {
  MAX_BODY_BYTES,
  MAX_MESSAGE_LENGTH,
  MIN_MESSAGE_LENGTH,
  validateBodySize,
  validateMessage,
} from './message-validator';

describe('validateMessage', () => {
  it('acepta un mensaje normal y devuelve la version recortada', () => {
    expect(validateMessage('  Hola, que vendes?  ')).toEqual({
      ok: true,
      message: 'Hola, que vendes?',
    });
  });

  it('acepta los limites 1 y 280 tras el trim', () => {
    expect(validateMessage('a')).toEqual({ ok: true, message: 'a' });
    const atLimit = 'x'.repeat(MAX_MESSAGE_LENGTH);
    expect(validateMessage(` ${atLimit} `)).toEqual({ ok: true, message: atLimit });
  });

  it('rechaza vacio y solo espacios', () => {
    expect(validateMessage('')).toEqual({ ok: false, reason: 'empty_message' });
    expect(validateMessage('   \t\n  ')).toEqual({ ok: false, reason: 'empty_message' });
  });

  it('rechaza 281 caracteres tras el trim', () => {
    expect(validateMessage('x'.repeat(MAX_MESSAGE_LENGTH + 1))).toEqual({
      ok: false,
      reason: 'message_too_long',
    });
  });

  it('rechaza cualquier entrada que no sea string', () => {
    for (const raw of [null, undefined, 42, {}, [], true]) {
      expect(validateMessage(raw)).toEqual({ ok: false, reason: 'not_a_string' });
    }
  });
});

describe('validateBodySize', () => {
  it('acepta un body dentro del limite', () => {
    expect(validateBodySize('{"message":"hola"}')).toEqual({ ok: true });
  });

  it('rechaza un body ausente o vacio', () => {
    expect(validateBodySize(null)).toEqual({ ok: false, reason: 'body_missing' });
    expect(validateBodySize(undefined)).toEqual({ ok: false, reason: 'body_missing' });
    expect(validateBodySize('')).toEqual({ ok: false, reason: 'body_missing' });
  });

  it('rechaza un body que supera 4 KB medido en bytes UTF-8', () => {
    expect(validateBodySize('a'.repeat(MAX_BODY_BYTES))).toEqual({ ok: true });
    expect(validateBodySize('a'.repeat(MAX_BODY_BYTES + 1))).toEqual({
      ok: false,
      reason: 'body_too_large',
    });
    // 2049 caracteres de 2 bytes = 4098 bytes, aunque solo sean 2049 caracteres.
    expect(validateBodySize('ñ'.repeat(MAX_BODY_BYTES / 2 + 1))).toEqual({
      ok: false,
      reason: 'body_too_large',
    });
  });
});

// Feature: la-gema-del-sol, Property 21: Server-Side Message Length Validation
//
// Oraculo independiente: cada caso generado viene con la longitud esperada tras el
// trim (medida en unidades de codigo UTF-16, igual que el `maxlength` del frontend),
// calculada por el generador y no por el validador. Asi la asercion no repite la
// implementacion.
type MessageCase = { raw: unknown; expectedLength: number | undefined };

/**
 * Tokens sin espacios al inicio ni al final, mezclando BMP y plano astral. Los
 * emojis ocupan 2 unidades UTF-16, de modo que un nucleo de 280 unidades tiene
 * menos de 280 code points: es lo que hace verificable la decision de medir en
 * unidades UTF-16 y no en code points.
 */
const CORE_TOKENS = ['a', 'Z', '9', 'ñ', 'é', '漢', 'Ω', '🌞', '💎', '🔥', 'a b', '¿', '.'];

/** Espacios de todas las clases que `String.prototype.trim` elimina. */
const WHITESPACE_UNITS = [' ', '\t', '\n', '\r', '\f', '\u000b', '\u00a0', '\u2028', '\u3000'];

/** Construye una cadena de exactamente `length` unidades de codigo UTF-16. */
function buildCore(offset: number, length: number): string {
  let out = '';
  let index = offset;
  while (out.length < length) {
    const token = CORE_TOKENS[index % CORE_TOKENS.length] ?? 'a';
    out += out.length + token.length <= length ? token : 'a'.repeat(length - out.length);
    index += 1;
  }
  return out;
}

/** Relleno de espacios: desde nada hasta 300, para forzar el orden trim-y-luego-medir. */
const arbPadding: fc.Arbitrary<string> = fc.oneof(
  fc.constant(''),
  fc.array(fc.constantFrom(...WHITESPACE_UNITS), { maxLength: 8 }).map((units) => units.join('')),
  fc.integer({ min: 1, max: 300 }).map((count) => ' '.repeat(count)),
);

/** Longitudes objetivo: ambos lados de los dos limites, mas un barrido amplio. */
const arbTargetLength: fc.Arbitrary<number> = fc.oneof(
  {
    arbitrary: fc.constantFrom(
      0,
      MIN_MESSAGE_LENGTH,
      MIN_MESSAGE_LENGTH + 1,
      MAX_MESSAGE_LENGTH - 1,
      MAX_MESSAGE_LENGTH,
      MAX_MESSAGE_LENGTH + 1,
      MAX_MESSAGE_LENGTH + 2,
      290,
    ),
    weight: 3,
  },
  { arbitrary: fc.integer({ min: 0, max: 400 }), weight: 2 },
);

const arbPaddedCase: fc.Arbitrary<MessageCase> = fc
  .tuple(arbPadding, fc.nat({ max: 20 }), arbTargetLength, arbPadding)
  .map(([left, offset, length, right]) => {
    const core = buildCore(offset, length);
    return { raw: `${left}${core}${right}`, expectedLength: core.length };
  });

const arbNoiseCase: fc.Arbitrary<MessageCase> = arbUnicodeNoise.map((raw) => ({
  raw,
  expectedLength: raw.trim().length,
}));

/** El validador recibe `unknown` porque el valor viene de un body HTTP ya parseado. */
const arbNonStringCase: fc.Arbitrary<MessageCase> = arbUnknownValue.map((raw) => ({
  raw,
  expectedLength: typeof raw === 'string' ? raw.trim().length : undefined,
}));

const arbNamedCase: fc.Arbitrary<MessageCase> = fc.constantFrom<MessageCase[]>(
  { raw: `${' '.repeat(300)}hola${' '.repeat(300)}`, expectedLength: 4 },
  { raw: 'x'.repeat(290), expectedLength: 290 },
  { raw: `${'🌞'.repeat(140)}a`, expectedLength: MAX_MESSAGE_LENGTH + 1 },
  { raw: '🌞'.repeat(140), expectedLength: MAX_MESSAGE_LENGTH },
  { raw: '   \t\n  ', expectedLength: 0 },
  { raw: '', expectedLength: 0 },
);

describe('Property 21: Server-Side Message Length Validation', () => {
  it('acepta si y solo si la longitud tras el trim esta en [1, 280] y devuelve el texto recortado', () => {
    const arbCase = fc.oneof(
      { arbitrary: arbPaddedCase, weight: 5 },
      { arbitrary: arbNamedCase, weight: 2 },
      { arbitrary: arbNoiseCase, weight: 2 },
      { arbitrary: arbNonStringCase, weight: 2 },
    );

    fc.assert(
      fc.property(arbCase, ({ raw, expectedLength }) => {
        // No debe lanzar nunca: cualquier tipo de entrada produce un resultado.
        const result = validateMessage(raw);

        if (expectedLength === undefined) {
          expect(result).toEqual({ ok: false, reason: 'not_a_string' });
          return;
        }

        const shouldAccept =
          expectedLength >= MIN_MESSAGE_LENGTH && expectedLength <= MAX_MESSAGE_LENGTH;
        expect(result.ok).toBe(shouldAccept);

        if (result.ok) {
          // Solo la version recortada puede llegar al constructor de prompts.
          expect(result.message).toBe((raw as string).trim());
          expect(result.message).toBe(result.message.trim());
          expect(result.message.length).toBe(expectedLength);
        } else {
          expect(result.reason).toBe(
            expectedLength < MIN_MESSAGE_LENGTH ? 'empty_message' : 'message_too_long',
          );
        }
      }),
    );
  });
});
