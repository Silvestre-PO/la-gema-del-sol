/**
 * Reactive game-state store (simple subscription pattern, no external framework).
 * Holds `GameState` locally, updated via `updateFromResponse` after each backend call.
 * Evaluates win/lose transitions after each update.
 *
 * Requirements: 3.3, 9.1, 9.2, 9.3, 9.7
 */
import type { GameState, NpcId, NpcMood, SendMessageResponse } from '@shared/types';

// --- Types ---

export type GameStateListener = (state: GameState) => void;

export type GameStatusTransition = {
  from: 'playing';
  to: 'won' | 'lost';
  reason?: string;
};

export type TransitionListener = (transition: GameStatusTransition) => void;

// --- Canonical initial state factory ---

export function createInitialState(sessionId: string): GameState {
  const now = Date.now();
  const npcDefaults = (extras: Partial<GameState['npcs'][NpcId]> = {}): GameState['npcs'][NpcId] => ({
    trust: 50,
    mood: 'neutral' as NpcMood,
    messageCount: 0,
    memory: [],
    terminated: false,
    pendingGossip: [],
    ...extras,
  });

  return {
    sessionId,
    currentMap: 'pueblo',
    playerGold: 10,
    inventory: [],
    gateOpen: false,
    gameStatus: 'playing',
    npcs: {
      marin: npcDefaults({ hasSold: false, currentPrice: 8 }),
      aldor: npcDefaults(),
      kaelen: npcDefaults(),
    },
    stats: { totalMessages: 0, startTime: now, favorableActions: [] },
    createdAt: now,
    updatedAt: now,
    ttl: now + 60 * 60 * 1000,
  };
}

// --- Store implementation ---

class GameStateStore {
  private state: GameState = createInitialState('');
  private listeners: Set<GameStateListener> = new Set();
  private transitionListeners: Set<TransitionListener> = new Set();

  /** Replace the full state (used on session init/restore). */
  setState(newState: GameState): void {
    this.state = { ...newState };
    this.notify();
  }

  /** Get a readonly snapshot of the current state. */
  getState(): Readonly<GameState> {
    return this.state;
  }

  /**
   * Apply a `SendMessageResponse` to the local state.
   * Merges `newState` partial, then evaluates win/lose transitions.
   */
  updateFromResponse(response: SendMessageResponse): void {
    const previousStatus = this.state.gameStatus;

    // Merge newState partial into the current state.
    if (response.newState) {
      const partial = response.newState;
      this.state = {
        ...this.state,
        ...partial,
        // Deep-merge npcs if present in the partial.
        npcs: partial.npcs
          ? { ...this.state.npcs, ...partial.npcs }
          : this.state.npcs,
        // Deep-merge stats if present in the partial.
        stats: partial.stats
          ? { ...this.state.stats, ...partial.stats }
          : this.state.stats,
      };
    }

    // Evaluate win/lose transition after update.
    if (previousStatus === 'playing' && this.state.gameStatus !== 'playing') {
      const transition: GameStatusTransition = {
        from: 'playing',
        to: this.state.gameStatus as 'won' | 'lost',
        reason: this.state.loseReason,
      };
      this.notifyTransition(transition);
    }

    this.notify();
  }

  /** Reset the store to the canonical initial state for a new session. */
  resetState(sessionId: string): void {
    this.state = createInitialState(sessionId);
    this.notify();
  }

  /** Subscribe to all state changes. Returns an unsubscribe function. */
  subscribe(listener: GameStateListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Subscribe to win/lose transitions only. Returns an unsubscribe function. */
  onTransition(listener: TransitionListener): () => void {
    this.transitionListeners.add(listener);
    return () => {
      this.transitionListeners.delete(listener);
    };
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }

  private notifyTransition(transition: GameStatusTransition): void {
    for (const listener of this.transitionListeners) {
      listener(transition);
    }
  }
}

/** Singleton game store instance. */
export const gameStore = new GameStateStore();
