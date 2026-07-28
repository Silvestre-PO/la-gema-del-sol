import fc from 'fast-check';

import {
  ALL_ACTIONS,
  NPC_MOODS,
  arbDialogue,
  arbJsonSafeTrustChange,
  arbMemoryText,
  arbUnicodeNoise,
} from './arbitrary-primitives';

const RESPONSE_FIELDS = [
  'dialogue',
  'action',
  'params',
  'mood',
  'trust_change',
  'memory',
] as const;

type ResponseField = (typeof RESPONSE_FIELDS)[number];

/** Objeto con el esquema correcto de NpcResponse (trust_change puede salirse del rango). */
const arbWellFormedObject: fc.Arbitrary<Record<ResponseField, unknown>> = fc.record({
  dialogue: arbDialogue,
  action: fc.constantFrom(...ALL_ACTIONS),
  params: fc.dictionary(fc.string({ maxLength: 8 }), fc.jsonValue(), { maxKeys: 3 }),
  mood: fc.constantFrom(...NPC_MOODS),
  trust_change: arbJsonSafeTrustChange,
  memory: arbMemoryText,
});

/** JSON valido que cumple el esquema de NpcResponse. */
export const arbValidJsonOutput: fc.Arbitrary<string> = arbWellFormedObject.map((object) =>
  JSON.stringify(object),
);

/** JSON valido al que le faltan uno o mas campos obligatorios. */
export const arbJsonMissingFieldsOutput: fc.Arbitrary<string> = fc
  .tuple(
    arbWellFormedObject,
    fc.uniqueArray(fc.constantFrom(...RESPONSE_FIELDS), { minLength: 1, maxLength: 6 }),
  )
  .map(([object, dropped]) => {
    const copy: Record<string, unknown> = { ...object };
    for (const field of dropped) {
      delete copy[field];
    }
    return JSON.stringify(copy);
  });

const arbWrongTypedValue: fc.Arbitrary<unknown> = fc.oneof(
  fc.constant(null),
  fc.integer(),
  fc.boolean(),
  fc.string({ maxLength: 10 }),
  fc.array(fc.jsonValue(), { maxLength: 3 }),
  fc.dictionary(fc.string({ maxLength: 5 }), fc.jsonValue(), { maxKeys: 2 }),
);

/** JSON valido con campos del tipo equivocado (action numerica, params string, etc). */
export const arbJsonWrongTypesOutput: fc.Arbitrary<string> = fc
  .tuple(arbWellFormedObject, fc.constantFrom(...RESPONSE_FIELDS), arbWrongTypedValue)
  .map(([object, field, value]) => JSON.stringify({ ...object, [field]: value }));

/** JSON sintacticamente roto: truncado, con comillas simples, duplicado o basura. */
export const arbBrokenJsonOutput: fc.Arbitrary<string> = fc.oneof(
  fc
    .tuple(arbValidJsonOutput, fc.nat())
    .map(([json, cut]) => json.slice(0, cut % Math.max(1, json.length))),
  arbValidJsonOutput.map((json) => json.replace(/"/g, "'")),
  arbValidJsonOutput.map((json) => json.replace(/,/g, ';')),
  arbValidJsonOutput.map((json) => json.replace(/[{}]/g, '')),
  arbValidJsonOutput.map((json) => `${json}${json}`),
  fc.constantFrom('{', '}', '[]{', '{"dialogue":}', '{,}', 'null,', '{"action": }', '```json'),
);

const arbProse: fc.Arbitrary<string> = fc.oneof(
  fc.constantFrom(
    'Claro, aqui tienes la respuesta:\n',
    'Como Marin, responderia asi.\n\n',
    'Here is the JSON you asked for: ',
    '',
  ),
  fc.string({ maxLength: 40 }),
);

/** JSON valido envuelto en prosa y/o vallas markdown. */
export const arbJsonInProseOutput: fc.Arbitrary<string> = fc
  .tuple(
    arbValidJsonOutput,
    arbProse,
    arbProse,
    fc.constantFrom<[string, string]>(
      ['```json\n', '\n```'],
      ['```\n', '\n```'],
      ['', ''],
      ['<respuesta>', '</respuesta>'],
    ),
  )
  .map(([json, before, after, [open, close]]) => `${before}${open}${json}${close}${after}`);

/** Cadenas vacias o solo espacios en blanco. */
export const arbEmptyOutput: fc.Arbitrary<string> = fc.constantFrom('', ' ', '\n', '\t  \n', '   ');

/** Ruido unicode arbitrario sin ninguna estructura JSON. */
export const arbNoiseOutput: fc.Arbitrary<string> = arbUnicodeNoise;

/**
 * Salida cruda del modelo: mezcla adversarial de JSON valido, JSON incompleto o
 * mal tipado, JSON roto, JSON envuelto en prosa o vallas, cadenas vacias y ruido.
 */
export const arbRawModelOutput: fc.Arbitrary<string> = fc.oneof(
  { arbitrary: arbValidJsonOutput, weight: 3 },
  { arbitrary: arbJsonMissingFieldsOutput, weight: 3 },
  { arbitrary: arbJsonWrongTypesOutput, weight: 3 },
  { arbitrary: arbBrokenJsonOutput, weight: 3 },
  { arbitrary: arbJsonInProseOutput, weight: 3 },
  { arbitrary: arbEmptyOutput, weight: 1 },
  { arbitrary: arbNoiseOutput, weight: 2 },
);

/** Igual que arbRawModelOutput pero excluyendo el caso de JSON plenamente valido. */
export const arbMalformedModelOutput: fc.Arbitrary<string> = fc.oneof(
  { arbitrary: arbJsonMissingFieldsOutput, weight: 3 },
  { arbitrary: arbJsonWrongTypesOutput, weight: 3 },
  { arbitrary: arbBrokenJsonOutput, weight: 3 },
  { arbitrary: arbEmptyOutput, weight: 1 },
  { arbitrary: arbNoiseOutput, weight: 2 },
);
