// Punto de entrada unico de generadores fast-check y helpers para los tests de
// propiedad. Todo test de propiedad importa desde aqui.

export {
  ALL_ACTIONS,
  ITEM_IDS,
  NPC_IDS,
  NPC_MOODS,
  arbDialogue,
  arbGold,
  arbItemId,
  arbJsonSafeTrustChange,
  arbMemoryText,
  arbNpcActionType,
  arbNpcId,
  arbNpcMood,
  arbNumberishValue,
  arbSanitizedTrustDelta,
  arbTimestamp,
  arbTrust,
  arbTrustChange,
  arbUnicodeNoise,
  arbUnknownValue,
  arbValidGold,
  arbValidTrust,
} from './arbitrary-primitives';

export {
  arbAgentMessage,
  arbConversationHistory,
  arbConversationMessage,
  arbGameState,
  arbInventory,
  arbInventoryItem,
  arbNpcState,
  arbOverflowingConversationHistory,
  arbPlayingGameState,
  arbRiddle,
  arbSessionStats,
} from './arbitrary-state';

export {
  arbAskRiddleParams,
  arbBribeParams,
  arbDiscountParams,
  arbGiveHintParams,
  arbGiveItemParams,
  arbParams,
  arbParamsForAction,
  arbReasonParams,
  arbSellItemParams,
} from './arbitrary-params';

export { arbNpcResponse, arbSanitizedNpcResponse } from './arbitrary-response';

export {
  arbBrokenJsonOutput,
  arbEmptyOutput,
  arbJsonInProseOutput,
  arbJsonMissingFieldsOutput,
  arbJsonWrongTypesOutput,
  arbMalformedModelOutput,
  arbNoiseOutput,
  arbRawModelOutput,
  arbValidJsonOutput,
} from './arbitrary-raw-output';

export {
  INITIAL_GOLD,
  INITIAL_TRUST,
  MARIN_INITIAL_PRICE,
  SESSION_TTL_SECONDS,
  createInitialGameState,
  createInitialNpcState,
} from './initial-state';

export { MIN_PROPERTY_RUNS } from './setup-fast-check';
