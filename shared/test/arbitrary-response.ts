import fc from 'fast-check';

import type { NpcResponse } from '@shared/types/index';

import { arbParams, arbParamsForAction } from './arbitrary-params';
import {
  arbDialogue,
  arbMemoryText,
  arbNpcActionType,
  arbNpcMood,
  arbSanitizedTrustDelta,
  arbTrustChange,
} from './arbitrary-primitives';

/** NpcResponse arbitrario: accion de cualquier NPC y trust_change sin sanear. */
export const arbNpcResponse: fc.Arbitrary<NpcResponse> = fc.record({
  dialogue: arbDialogue,
  action: arbNpcActionType,
  params: arbParams,
  mood: arbNpcMood,
  trust_change: arbTrustChange,
  memory: arbMemoryText,
});

/** NpcResponse ya saneada: trust_change entero en [-15, +15] y params coherentes. */
export const arbSanitizedNpcResponse: fc.Arbitrary<NpcResponse> = arbNpcActionType.chain((action) =>
  fc.record({
    dialogue: arbDialogue,
    action: fc.constant(action),
    params: arbParamsForAction(action),
    mood: arbNpcMood,
    trust_change: arbSanitizedTrustDelta,
    memory: arbMemoryText,
  }),
);
