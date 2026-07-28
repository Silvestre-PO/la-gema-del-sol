import { describe, expect, it } from 'vitest';

import type { GameState, NpcState } from '@shared/types/game-state';

import { validateParams } from './param-validator';

function npc(overrides: Partial<NpcState> = {}): NpcState {
  return {
    trust: 50,
    mood: 'neutral',
    messageCount: 1,
    memory: [],
    pendingGossip: [],
    ...overrides,
  };
}

function state(overrides: Partial<GameState> = {}): GameState {
  return {
    sessionId: 'test-session',
    currentMap: 'pueblo',
    playerGold: 10,
    inventory: [],
    gateOpen: false,
    gameStatus: 'playing',
    npcs: { marin: npc({ currentPrice: 8, hasSold: false }), aldor: npc(), kaelen: npc() },
    stats: { totalMessages: 0, startTime: 0, favorableActions: [] },
    createdAt: 0,
    updatedAt: 0,
    ttl: 0,
    ...overrides,
  };
}

describe('validateParams — sell_item', () => {
  it('usa currentPrice como coste autoritativo e ignora params.cost', () => {
    const result = validateParams('sell_item', { cost: 1 }, state(), npc({ currentPrice: 8 }));
    expect(result).toEqual({ ok: true, params: { action: 'sell_item', item: 'antorcha', cost: 8 } });
  });

  it('rechaza un currentPrice ausente o fuera de la economia', () => {
    expect(validateParams('sell_item', {}, state(), npc())).toEqual({
      ok: false,
      reason: 'invalid_current_price',
    });
    expect(validateParams('sell_item', {}, state(), npc({ currentPrice: 11 }))).toEqual({
      ok: false,
      reason: 'invalid_current_price',
    });
  });

  it('rechaza un item desconocido y tambien la gema', () => {
    expect(
      validateParams('sell_item', { item: 'espada_legendaria' }, state(), npc({ currentPrice: 8 })),
    ).toEqual({ ok: false, reason: 'unknown_item' });
    expect(
      validateParams('sell_item', { item: 'gema_del_sol' }, state(), npc({ currentPrice: 8 })),
    ).toEqual({ ok: false, reason: 'unknown_item' });
  });
});

describe('validateParams — accept_bribe', () => {
  it('acepta un entero dentro de [3, playerGold]', () => {
    expect(validateParams('accept_bribe', { cost: 3 }, state({ playerGold: 3 }), npc())).toEqual({
      ok: true,
      params: { action: 'accept_bribe', cost: 3 },
    });
    expect(validateParams('accept_bribe', { cost: 10 }, state(), npc())).toEqual({
      ok: true,
      params: { action: 'accept_bribe', cost: 10 },
    });
  });

  it('rechaza por debajo de 3, por encima del oro y valores no enteros', () => {
    expect(validateParams('accept_bribe', { cost: 2 }, state(), npc())).toEqual({
      ok: false,
      reason: 'cost_below_minimum',
    });
    expect(validateParams('accept_bribe', { cost: 9 }, state({ playerGold: 5 }), npc())).toEqual({
      ok: false,
      reason: 'cost_above_player_gold',
    });
    expect(validateParams('accept_bribe', { cost: 4.5 }, state(), npc())).toEqual({
      ok: false,
      reason: 'cost_not_an_integer',
    });
  });

  it('rechaza no numeros, NaN e Infinity sin coercionar strings', () => {
    for (const cost of ['5', Number.NaN, Number.POSITIVE_INFINITY, null, {}, undefined]) {
      expect(validateParams('accept_bribe', { cost }, state(), npc())).toEqual({
        ok: false,
        reason: 'cost_missing_or_not_a_number',
      });
    }
  });
});

describe('validateParams — resto de acciones', () => {
  it('discount exige precio numerico en rango y no aplica el suelo de 3', () => {
    expect(validateParams('discount', { price: 1 }, state(), npc())).toEqual({
      ok: true,
      params: { action: 'discount', price: 1 },
    });
    expect(validateParams('discount', { new_price: 6 }, state(), npc())).toEqual({
      ok: true,
      params: { action: 'discount', price: 6 },
    });
    expect(validateParams('discount', { price: -1 }, state(), npc())).toEqual({
      ok: false,
      reason: 'price_out_of_range',
    });
    expect(validateParams('discount', {}, state(), npc())).toEqual({
      ok: false,
      reason: 'price_missing_or_not_a_number',
    });
  });

  it('ask_riddle exige texto y respuesta; give_hint normaliza incorrectAttempt', () => {
    expect(
      validateParams('ask_riddle', { riddle: ' Que sube y baja? ', answer: 'la escalera' }, state(), npc()),
    ).toEqual({
      ok: true,
      params: { action: 'ask_riddle', riddleText: 'Que sube y baja?', expectedAnswer: 'la escalera' },
    });
    expect(validateParams('ask_riddle', { riddle: 'solo texto' }, state(), npc())).toEqual({
      ok: false,
      reason: 'expected_answer_invalid',
    });
    expect(validateParams('give_hint', {}, state(), npc())).toEqual({
      ok: true,
      params: { action: 'give_hint', hint: undefined, incorrectAttempt: true },
    });
  });

  it('acciones sin params validan limpiamente y attack_player admite reason opcional', () => {
    expect(validateParams('none', {}, state(), npc())).toEqual({ ok: true, params: { action: 'none' } });
    expect(validateParams('open_gate', { cost: -999 }, state(), npc())).toEqual({
      ok: true,
      params: { action: 'open_gate' },
    });
    expect(validateParams('attack_player', { reason: 'Mentiste tres veces' }, state(), npc())).toEqual({
      ok: true,
      params: { action: 'attack_player', reason: 'Mentiste tres veces' },
    });
    expect(validateParams('attack_player', { reason: 42 }, state(), npc())).toEqual({
      ok: false,
      reason: 'reason_invalid',
    });
  });

  it('give_gem fija el id de la gema sin leer params', () => {
    expect(validateParams('give_gem', { item: 'antorcha' }, state(), npc())).toEqual({
      ok: true,
      params: { action: 'give_gem', item: 'gema_del_sol' },
    });
  });
});
