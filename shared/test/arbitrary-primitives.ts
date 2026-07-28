import fc from 'fast-check';

import type { InventoryItem, NpcActionType, NpcId, NpcMood } from '@shared/types/index';

export const NPC_IDS: readonly NpcId[] = ['marin', 'aldor', 'kaelen'];

export const NPC_MOODS: readonly NpcMood[] = [
  'neutral',
  'pleased',
  'annoyed',
  'suspicious',
  'angry',
];

/** Union completa de acciones: incluye acciones que NO pertenecen a cada NPC. */
export const ALL_ACTIONS: readonly NpcActionType[] = [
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
];

export const ITEM_IDS: readonly InventoryItem['id'][] = ['antorcha', 'gema_del_sol'];

export const arbNpcId: fc.Arbitrary<NpcId> = fc.constantFrom(...NPC_IDS);

export const arbNpcMood: fc.Arbitrary<NpcMood> = fc.constantFrom(...NPC_MOODS);

export const arbNpcActionType: fc.Arbitrary<NpcActionType> = fc.constantFrom(...ALL_ACTIONS);

export const arbItemId: fc.Arbitrary<InventoryItem['id']> = fc.constantFrom(...ITEM_IDS);

/** Oro dentro y alrededor del rango valido [0, 10], para ejercitar el clamp. */
export const arbGold: fc.Arbitrary<number> = fc.integer({ min: -5, max: 20 });

export const arbValidGold: fc.Arbitrary<number> = fc.integer({ min: 0, max: 10 });

/** Confianza dentro y alrededor del rango valido [0, 100]. */
export const arbTrust: fc.Arbitrary<number> = fc.integer({ min: -30, max: 130 });

export const arbValidTrust: fc.Arbitrary<number> = fc.integer({ min: 0, max: 100 });

/** Delta ya saneado por response-parser: entero en [-15, +15]. */
export const arbSanitizedTrustDelta: fc.Arbitrary<number> = fc.integer({ min: -15, max: 15 });

/** trust_change tal como puede llegar del modelo, sin sanear pero serializable a JSON. */
export const arbJsonSafeTrustChange: fc.Arbitrary<number> = fc.oneof(
  { arbitrary: arbSanitizedTrustDelta, weight: 2 },
  { arbitrary: fc.integer({ min: -1000, max: 1000 }), weight: 2 },
  { arbitrary: fc.double({ min: -1000, max: 1000, noNaN: true, noDefaultInfinity: true }), weight: 2 },
  { arbitrary: fc.constantFrom(-15.5, 15.5, -16, 16, 0.4, -0.4, 99999, -99999), weight: 1 },
);

/** trust_change incluyendo valores no serializables (NaN / Infinity). */
export const arbTrustChange: fc.Arbitrary<number> = fc.oneof(
  { arbitrary: arbJsonSafeTrustChange, weight: 4 },
  {
    arbitrary: fc.constantFrom(
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      -0,
    ),
    weight: 1,
  },
);

export const arbDialogue: fc.Arbitrary<string> = fc.string({ maxLength: 280 });

export const arbMemoryText: fc.Arbitrary<string> = fc.string({ maxLength: 200 });

/** Ruido unicode arbitrario (emojis, surrogates, texto no latino). */
export const arbUnicodeNoise: fc.Arbitrary<string> = fc.oneof(
  fc.string({ unit: 'binary', maxLength: 200 }),
  fc.string({ unit: 'grapheme', maxLength: 100 }),
);

/** Valor desconocido cualquiera, tal como puede aparecer dentro de `params`. */
export const arbUnknownValue: fc.Arbitrary<unknown> = fc.anything();

/** Valor "casi numerico": lo que el modelo suele poner donde deberia ir un entero. */
export const arbNumberishValue: fc.Arbitrary<unknown> = fc.oneof(
  fc.integer({ min: -20, max: 50 }),
  fc.double({ min: -20, max: 50, noNaN: true, noDefaultInfinity: true }),
  fc.string({ maxLength: 6 }),
  fc.boolean(),
  fc.constant(null),
  fc.constant(undefined),
  fc.constantFrom<unknown>('3', '8', 3.5, -1, 0),
);

export const arbTimestamp: fc.Arbitrary<number> = fc.integer({
  min: 1_600_000_000_000,
  max: 1_900_000_000_000,
});
