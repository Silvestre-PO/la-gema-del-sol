import fc from 'fast-check';

import type { NpcActionType } from '@shared/types/index';

import { arbItemId, arbNumberishValue, arbUnknownValue } from './arbitrary-primitives';

type Params = Record<string, unknown>;

const toParams = (value: Params): Params => ({ ...value });

/** `params` generico: cualquier objeto que el modelo pueda devolver. */
export const arbParams: fc.Arbitrary<Params> = fc.dictionary(
  fc.string({ maxLength: 12 }),
  arbUnknownValue,
  { maxKeys: 4 },
);

/** `sell_item`: el `cost` del modelo debe ignorarse (el precio autoritativo es currentPrice). */
export const arbSellItemParams: fc.Arbitrary<Params> = fc
  .record(
    {
      item: fc.oneof(arbItemId, fc.string({ maxLength: 10 })),
      cost: arbNumberishValue,
    },
    { requiredKeys: [] },
  )
  .map(toParams);

/** `discount`: precio propuesto, dentro y por debajo del suelo de 3 monedas. */
export const arbDiscountParams: fc.Arbitrary<Params> = fc
  .record(
    {
      price: arbNumberishValue,
    },
    { requiredKeys: [] },
  )
  .map(toParams);

/** `accept_bribe`: coste que debe ser entero con 3 <= cost <= playerGold. */
export const arbBribeParams: fc.Arbitrary<Params> = fc
  .record(
    {
      cost: arbNumberishValue,
    },
    { requiredKeys: [] },
  )
  .map(toParams);

/** `give_free` / `give_gem`: identificador de item, valido o inventado. */
export const arbGiveItemParams: fc.Arbitrary<Params> = fc
  .record(
    {
      item: fc.oneof(arbItemId, fc.string({ maxLength: 12 })),
    },
    { requiredKeys: [] },
  )
  .map(toParams);

/** `ask_riddle`: texto del acertijo y respuesta esperada. */
export const arbAskRiddleParams: fc.Arbitrary<Params> = fc
  .record(
    {
      riddleText: fc.string({ maxLength: 120 }),
      expectedAnswer: fc.string({ maxLength: 40 }),
    },
    { requiredKeys: [] },
  )
  .map(toParams);

/** `give_hint`: indica si el modelo evaluo el mensaje como intento fallido. */
export const arbGiveHintParams: fc.Arbitrary<Params> = fc
  .record(
    {
      hint: fc.string({ maxLength: 80 }),
      wrongAnswer: fc.oneof(fc.boolean(), fc.string({ maxLength: 6 })),
    },
    { requiredKeys: [] },
  )
  .map(toParams);

/** `attack_player` / `refuse` / `refuse_sale`: razon narrada por el NPC. */
export const arbReasonParams: fc.Arbitrary<Params> = fc
  .record({ reason: fc.string({ maxLength: 80 }) }, { requiredKeys: [] })
  .map(toParams);

/** Params plausibles para una accion concreta, mezclados con ruido generico. */
export function arbParamsForAction(action: NpcActionType): fc.Arbitrary<Params> {
  switch (action) {
    case 'sell_item':
      return fc.oneof({ arbitrary: arbSellItemParams, weight: 3 }, { arbitrary: arbParams, weight: 1 });
    case 'discount':
      return fc.oneof({ arbitrary: arbDiscountParams, weight: 3 }, { arbitrary: arbParams, weight: 1 });
    case 'accept_bribe':
      return fc.oneof({ arbitrary: arbBribeParams, weight: 3 }, { arbitrary: arbParams, weight: 1 });
    case 'give_free':
    case 'give_gem':
      return fc.oneof({ arbitrary: arbGiveItemParams, weight: 3 }, { arbitrary: arbParams, weight: 1 });
    case 'ask_riddle':
      return fc.oneof({ arbitrary: arbAskRiddleParams, weight: 3 }, { arbitrary: arbParams, weight: 1 });
    case 'give_hint':
      return fc.oneof({ arbitrary: arbGiveHintParams, weight: 3 }, { arbitrary: arbParams, weight: 1 });
    case 'refuse':
    case 'refuse_sale':
    case 'attack_player':
      return fc.oneof({ arbitrary: arbReasonParams, weight: 3 }, { arbitrary: arbParams, weight: 1 });
    case 'open_gate':
    case 'none':
      return fc.oneof({ arbitrary: fc.constant<Params>({}), weight: 3 }, { arbitrary: arbParams, weight: 1 });
  }
}
