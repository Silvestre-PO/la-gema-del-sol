import fc from 'fast-check';

import type {
  AgentMessage,
  ConversationMessage,
  GameState,
  InventoryItem,
  NpcState,
  Riddle,
  SessionStats,
} from '@shared/types/index';

import {
  arbDialogue,
  arbGold,
  arbItemId,
  arbNpcActionType,
  arbNpcId,
  arbNpcMood,
  arbTimestamp,
  arbTrust,
} from './arbitrary-primitives';

export const arbRiddle: fc.Arbitrary<Riddle> = fc.record({
  riddleText: fc.string({ minLength: 1, maxLength: 120 }),
  expectedAnswer: fc.string({ minLength: 1, maxLength: 40 }),
  resolved: fc.boolean(),
  // Dentro y alrededor del limite de 3 intentos fallidos.
  failedAttempts: fc.integer({ min: 0, max: 5 }),
});

export const arbInventoryItem: fc.Arbitrary<InventoryItem> = arbItemId.map((id) => ({
  id,
  name: id === 'antorcha' ? 'Antorcha' : 'Gema del Sol',
  icon: `${id}.png`,
}));

export const arbInventory: fc.Arbitrary<InventoryItem[]> = fc.uniqueArray(arbInventoryItem, {
  maxLength: 2,
  selector: (item) => item.id,
});

export const arbAgentMessage: fc.Arbitrary<AgentMessage> = fc.record({
  sourceNpc: arbNpcId,
  targetNpc: arbNpcId,
  content: fc.string({ maxLength: 120 }),
  action: arbNpcActionType,
  timestamp: arbTimestamp,
  delivered: fc.boolean(),
});

export const arbConversationMessage: fc.Arbitrary<ConversationMessage> = fc.record({
  role: fc.constantFrom<ConversationMessage['role']>('player', 'npc'),
  text: arbDialogue,
  timestamp: arbTimestamp,
});

/** Historial tal como se carga del item HISTORY#{npcId} (maximo 20 mensajes). */
export const arbConversationHistory: fc.Arbitrary<ConversationMessage[]> = fc.array(
  arbConversationMessage,
  { maxLength: 20 },
);

/**
 * Historial que puede desbordar la ventana de 20 mensajes que ve el modelo. Sirve para
 * ejercitar el recorte del prompt-builder y cualquier consumidor que trunque historial.
 */
export const arbOverflowingConversationHistory: fc.Arbitrary<ConversationMessage[]> = fc.array(
  arbConversationMessage,
  { maxLength: 32 },
);

export const arbNpcState: fc.Arbitrary<NpcState> = fc.record(
  {
    trust: arbTrust,
    mood: arbNpcMood,
    messageCount: fc.integer({ min: 0, max: 15 }),
    memory: fc.array(fc.string({ maxLength: 60 }), { maxLength: 5 }),
    hasSold: fc.boolean(),
    currentPrice: fc.integer({ min: -5, max: 20 }),
    activeRiddle: arbRiddle,
    terminated: fc.boolean(),
    pendingGossip: fc.array(arbAgentMessage, { maxLength: 3 }),
  },
  { requiredKeys: ['trust', 'mood', 'messageCount', 'memory', 'pendingGossip'] },
);

export const arbSessionStats: fc.Arbitrary<SessionStats> = fc.record({
  totalMessages: fc.integer({ min: 0, max: 25 }),
  startTime: arbTimestamp,
  favorableActions: fc.array(
    fc.record({ npcId: arbNpcId, action: arbNpcActionType }),
    { maxLength: 5 },
  ),
});

export const arbGameState: fc.Arbitrary<GameState> = fc.record(
  {
    sessionId: fc.uuid(),
    currentMap: fc.constantFrom<GameState['currentMap']>('pueblo', 'mazmorra'),
    playerGold: arbGold,
    inventory: arbInventory,
    gateOpen: fc.boolean(),
    gameStatus: fc.constantFrom<GameState['gameStatus']>('playing', 'won', 'lost'),
    loseReason: fc.string({ maxLength: 80 }),
    npcs: fc.record({ marin: arbNpcState, aldor: arbNpcState, kaelen: arbNpcState }),
    stats: arbSessionStats,
    createdAt: arbTimestamp,
    updatedAt: arbTimestamp,
    ttl: arbTimestamp,
  },
  {
    requiredKeys: [
      'sessionId',
      'currentMap',
      'playerGold',
      'inventory',
      'gateOpen',
      'gameStatus',
      'npcs',
      'stats',
      'createdAt',
      'updatedAt',
      'ttl',
    ],
  },
);

/** Estado en curso: util para propiedades que parten de una partida jugable. */
export const arbPlayingGameState: fc.Arbitrary<GameState> = arbGameState.map((state) => ({
  ...state,
  gameStatus: 'playing' as const,
  loseReason: undefined,
}));
