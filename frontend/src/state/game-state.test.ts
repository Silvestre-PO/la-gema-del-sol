import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { GameState, SendMessageResponse } from '@shared/types';

import { createInitialState, gameStore } from './game-state';

describe('game-state store', () => {
  beforeEach(() => {
    gameStore.resetState('test-session');
  });

  describe('createInitialState', () => {
    it('produces the canonical initial state', () => {
      const state = createInitialState('abc-123');
      expect(state.sessionId).toBe('abc-123');
      expect(state.playerGold).toBe(10);
      expect(state.inventory).toEqual([]);
      expect(state.gateOpen).toBe(false);
      expect(state.gameStatus).toBe('playing');
      expect(state.currentMap).toBe('pueblo');
      expect(state.npcs.marin.trust).toBe(50);
      expect(state.npcs.marin.currentPrice).toBe(8);
      expect(state.npcs.marin.hasSold).toBe(false);
      expect(state.npcs.aldor.trust).toBe(50);
      expect(state.npcs.kaelen.trust).toBe(50);
    });
  });

  describe('getState / setState', () => {
    it('returns a snapshot of the state', () => {
      const state = gameStore.getState();
      expect(state.sessionId).toBe('test-session');
      expect(state.playerGold).toBe(10);
    });

    it('setState replaces the full state', () => {
      const custom = createInitialState('custom');
      custom.playerGold = 5;
      gameStore.setState(custom);
      expect(gameStore.getState().playerGold).toBe(5);
      expect(gameStore.getState().sessionId).toBe('custom');
    });
  });

  describe('resetState', () => {
    it('resets to canonical initial values', () => {
      const modified = createInitialState('modified');
      modified.playerGold = 2;
      modified.gameStatus = 'won';
      gameStore.setState(modified);

      gameStore.resetState('new-session');
      const state = gameStore.getState();
      expect(state.sessionId).toBe('new-session');
      expect(state.playerGold).toBe(10);
      expect(state.gameStatus).toBe('playing');
    });
  });

  describe('subscribe', () => {
    it('notifies listeners on state change', () => {
      const listener = vi.fn();
      gameStore.subscribe(listener);

      gameStore.resetState('x');
      expect(listener).toHaveBeenCalledTimes(1);
      expect(listener).toHaveBeenCalledWith(expect.objectContaining({ sessionId: 'x' }));
    });

    it('unsubscribe stops notifications', () => {
      const listener = vi.fn();
      const unsub = gameStore.subscribe(listener);

      unsub();
      gameStore.resetState('y');
      expect(listener).not.toHaveBeenCalled();
    });
  });

  describe('updateFromResponse', () => {
    it('merges newState partial into current state', () => {
      const response: SendMessageResponse = {
        dialogue: 'Hola aventurero',
        action: 'none',
        params: {},
        mood: 'pleased',
        trustChange: 5,
        newState: { playerGold: 7 },
      };

      gameStore.updateFromResponse(response);
      expect(gameStore.getState().playerGold).toBe(7);
    });

    it('deep-merges npcs from the partial', () => {
      const response: SendMessageResponse = {
        dialogue: 'Aquí tienes',
        action: 'sell_item',
        params: {},
        mood: 'pleased',
        trustChange: 5,
        newState: {
          npcs: {
            marin: { ...gameStore.getState().npcs.marin, trust: 65, hasSold: true },
            aldor: gameStore.getState().npcs.aldor,
            kaelen: gameStore.getState().npcs.kaelen,
          },
        },
      };

      gameStore.updateFromResponse(response);
      expect(gameStore.getState().npcs.marin.trust).toBe(65);
      expect(gameStore.getState().npcs.marin.hasSold).toBe(true);
      // Others remain untouched
      expect(gameStore.getState().npcs.aldor.trust).toBe(50);
    });

    it('deep-merges stats from the partial', () => {
      const response: SendMessageResponse = {
        dialogue: 'Ok',
        action: 'none',
        params: {},
        mood: 'neutral',
        trustChange: 0,
        newState: {
          stats: {
            totalMessages: 1,
            startTime: gameStore.getState().stats.startTime,
            favorableActions: [{ npcId: 'marin', action: 'sell_item' }],
          },
        },
      };

      gameStore.updateFromResponse(response);
      expect(gameStore.getState().stats.totalMessages).toBe(1);
      expect(gameStore.getState().stats.favorableActions).toHaveLength(1);
    });

    it('notifies subscribers after update', () => {
      const listener = vi.fn();
      gameStore.subscribe(listener);

      gameStore.updateFromResponse({
        dialogue: 'test',
        action: 'none',
        params: {},
        mood: 'neutral',
        trustChange: 0,
        newState: {},
      });

      expect(listener).toHaveBeenCalledTimes(1);
    });
  });

  describe('win/lose transition detection', () => {
    it('fires transition listener on win', () => {
      const transitionListener = vi.fn();
      gameStore.onTransition(transitionListener);

      gameStore.updateFromResponse({
        dialogue: 'Toma la gema',
        action: 'give_gem',
        params: {},
        mood: 'pleased',
        trustChange: 10,
        newState: {
          gameStatus: 'won',
          inventory: [{ id: 'gema_del_sol', name: 'Gema del Sol', icon: 'gem' }],
        },
      });

      expect(transitionListener).toHaveBeenCalledTimes(1);
      expect(transitionListener).toHaveBeenCalledWith({
        from: 'playing',
        to: 'won',
        reason: undefined,
      });
    });

    it('fires transition listener on loss with reason', () => {
      const transitionListener = vi.fn();
      gameStore.onTransition(transitionListener);

      gameStore.updateFromResponse({
        dialogue: 'Te ataco',
        action: 'attack_player',
        params: {},
        mood: 'angry',
        trustChange: -15,
        newState: {
          gameStatus: 'lost',
          loseReason: 'El guardia te ha derribado.',
        },
      });

      expect(transitionListener).toHaveBeenCalledTimes(1);
      expect(transitionListener).toHaveBeenCalledWith({
        from: 'playing',
        to: 'lost',
        reason: 'El guardia te ha derribado.',
      });
    });

    it('does NOT fire transition when status stays playing', () => {
      const transitionListener = vi.fn();
      gameStore.onTransition(transitionListener);

      gameStore.updateFromResponse({
        dialogue: 'No paso',
        action: 'refuse',
        params: {},
        mood: 'annoyed',
        trustChange: -5,
        newState: { gameStatus: 'playing' },
      });

      expect(transitionListener).not.toHaveBeenCalled();
    });

    it('does NOT fire transition when already in terminal state', () => {
      // First, put state into 'won'
      const modified = createInitialState('terminal');
      modified.gameStatus = 'won';
      gameStore.setState(modified);

      const transitionListener = vi.fn();
      gameStore.onTransition(transitionListener);

      // Another update while already 'won' — no new transition
      gameStore.updateFromResponse({
        dialogue: 'x',
        action: 'none',
        params: {},
        mood: 'neutral',
        trustChange: 0,
        newState: { gameStatus: 'won' },
      });

      expect(transitionListener).not.toHaveBeenCalled();
    });

    it('unsubscribe from transitions works', () => {
      const transitionListener = vi.fn();
      const unsub = gameStore.onTransition(transitionListener);
      unsub();

      gameStore.updateFromResponse({
        dialogue: 'Toma la gema',
        action: 'give_gem',
        params: {},
        mood: 'pleased',
        trustChange: 10,
        newState: { gameStatus: 'won' },
      });

      expect(transitionListener).not.toHaveBeenCalled();
    });
  });
});
