import { describe, expect, it } from 'vitest';

import { createInitialGameState } from '@shared/test/initial-state';
import type { GameState } from '@shared/types/game-state';

import { executeAction } from './action-executor';

function state(patch: Partial<GameState> = {}): GameState {
  return { ...createInitialGameState('s-1'), ...patch };
}

function withMarin(patch: Partial<GameState['npcs']['marin']>): GameState {
  const base = state();
  return { ...base, npcs: { ...base.npcs, marin: { ...base.npcs.marin, ...patch } } };
}

describe('executeAction — sell_item', () => {
  it('cobra currentPrice y entrega la antorcha de forma atomica', () => {
    const result = executeAction(withMarin({ currentPrice: 8 }), 'marin', 'sell_item', {
      action: 'sell_item',
      item: 'antorcha',
      cost: 1,
    });

    expect(result.playerGold).toBe(2);
    expect(result.inventory.map((i) => i.id)).toEqual(['antorcha']);
    expect(result.npcs.marin.hasSold).toBe(true);
    expect(result.stats.favorableActions).toEqual([{ npcId: 'marin', action: 'sell_item' }]);
  });

  it('rechaza sin tocar oro ni inventario cuando falta oro', () => {
    const before = withMarin({ currentPrice: 8 });
    const result = executeAction({ ...before, playerGold: 5 }, 'marin', 'sell_item', {
      action: 'sell_item',
      item: 'antorcha',
      cost: 8,
    });

    expect(result.playerGold).toBe(5);
    expect(result.inventory).toEqual([]);
    expect(result.npcs.marin.hasSold).toBe(false);
  });
});

describe('executeAction — precios e items', () => {
  it('aplica el suelo de 3 monedas al descuento', () => {
    const result = executeAction(state(), 'marin', 'discount', { action: 'discount', price: 1 });
    expect(result.npcs.marin.currentPrice).toBe(3);
  });

  it('give_free entrega la antorcha sin restar oro', () => {
    const result = executeAction(state(), 'marin', 'give_free', {
      action: 'give_free',
      item: 'antorcha',
    });

    expect(result.playerGold).toBe(10);
    expect(result.inventory.map((i) => i.id)).toEqual(['antorcha']);
    expect(result.npcs.marin.hasSold).toBe(true);
  });

  it('accept_bribe resta el coste validado y abre el porton', () => {
    const result = executeAction(state(), 'aldor', 'accept_bribe', {
      action: 'accept_bribe',
      cost: 4,
    });

    expect(result.playerGold).toBe(6);
    expect(result.gateOpen).toBe(true);
  });
});

describe('executeAction — terminalidad y fin de partida', () => {
  it('refuse_sale por limite de mensajes es terminal y no cambia gameStatus', () => {
    const result = executeAction(
      withMarin({ messageCount: 10 }),
      'marin',
      'refuse_sale',
      { action: 'refuse_sale' },
      { refusalTrigger: 'message_limit' },
    );

    expect(result.npcs.marin.terminated).toBe(true);
    expect(result.gameStatus).toBe('playing');
  });

  it('refuse_sale por confianza baja es repetible', () => {
    const result = executeAction(
      withMarin({ trust: 10, messageCount: 3 }),
      'marin',
      'refuse_sale',
      { action: 'refuse_sale' },
      { refusalTrigger: 'low_trust' },
    );

    expect(result.npcs.marin.terminated).toBe(false);
    expect(result.gameStatus).toBe('playing');
  });

  it('refuse de Aldor no termina, no pierde y deja el porton cerrado', () => {
    const result = executeAction(state(), 'aldor', 'refuse', { action: 'refuse' });

    expect(result.npcs.aldor.terminated).toBe(false);
    expect(result.gameStatus).toBe('playing');
    expect(result.gateOpen).toBe(false);
  });

  it('attack_player termina la partida con la razon del NPC', () => {
    const result = executeAction(state(), 'aldor', 'attack_player', {
      action: 'attack_player',
      reason: 'Mentiste una vez de mas',
    });

    expect(result.gameStatus).toBe('lost');
    expect(result.loseReason).toBe('Mentiste una vez de mas');
    expect(result.npcs.aldor.terminated).toBe(true);
  });

  it('refuse de Kaelen es terminal y derrota', () => {
    const result = executeAction(state(), 'kaelen', 'refuse', { action: 'refuse' });

    expect(result.gameStatus).toBe('lost');
    expect(result.npcs.kaelen.terminated).toBe(true);
  });

  it('give_gem entrega la gema y gana la partida', () => {
    const result = executeAction(state(), 'kaelen', 'give_gem', {
      action: 'give_gem',
      item: 'gema_del_sol',
    });

    expect(result.gameStatus).toBe('won');
    expect(result.inventory.map((i) => i.id)).toEqual(['gema_del_sol']);
    expect(result.npcs.kaelen.terminated).toBe(true);
  });
});

describe('executeAction — acertijo e inmutabilidad', () => {
  it('ask_riddle almacena el acertijo sin resolver', () => {
    const result = executeAction(state(), 'kaelen', 'ask_riddle', {
      action: 'ask_riddle',
      riddleText: 'Que cae sin romperse?',
      expectedAnswer: 'la noche',
    });

    expect(result.npcs.kaelen.activeRiddle).toEqual({
      riddleText: 'Que cae sin romperse?',
      expectedAnswer: 'la noche',
      resolved: false,
      failedAttempts: 0,
    });
  });

  it('give_hint incrementa failedAttempts solo en intento incorrecto', () => {
    const base = state();
    const withRiddle: GameState = {
      ...base,
      npcs: {
        ...base.npcs,
        kaelen: {
          ...base.npcs.kaelen,
          activeRiddle: { riddleText: 'r', expectedAnswer: 'a', resolved: false, failedAttempts: 1 },
        },
      },
    };

    const failed = executeAction(withRiddle, 'kaelen', 'give_hint', {
      action: 'give_hint',
      incorrectAttempt: true,
    });
    const neutral = executeAction(withRiddle, 'kaelen', 'give_hint', {
      action: 'give_hint',
      incorrectAttempt: false,
    });

    expect(failed.npcs.kaelen.activeRiddle?.failedAttempts).toBe(2);
    expect(failed.npcs.kaelen.activeRiddle?.resolved).toBe(false);
    expect(neutral.npcs.kaelen.activeRiddle?.failedAttempts).toBe(1);
  });

  it('no muta el estado de entrada', () => {
    const before = withMarin({ currentPrice: 8 });
    const snapshot = structuredClone(before);

    executeAction(before, 'marin', 'sell_item', { action: 'sell_item', item: 'antorcha', cost: 8 });

    expect(before).toEqual(snapshot);
  });
});
