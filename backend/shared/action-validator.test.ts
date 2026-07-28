import { describe, expect, it } from 'vitest';

import type { NpcState } from '@shared/types/game-state';
import type { Riddle } from '@shared/types/riddle';

import { isNpcTerminated, validateAction } from './action-validator';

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

function riddle(overrides: Partial<Riddle> = {}): Riddle {
  return {
    riddleText: 'Cuanto mas quitas, mas grande soy',
    expectedAnswer: 'un agujero',
    resolved: false,
    failedAttempts: 0,
    ...overrides,
  };
}

describe('validateAction — lista blanca por NPC', () => {
  it('acepta las acciones propias de cada NPC', () => {
    expect(validateAction('marin', 'sell_item', npc({ currentPrice: 8 }))).toEqual({
      ok: true,
      action: 'sell_item',
    });
    expect(validateAction('aldor', 'open_gate', npc())).toEqual({ ok: true, action: 'open_gate' });
    expect(validateAction('kaelen', 'ask_riddle', npc())).toEqual({
      ok: true,
      action: 'ask_riddle',
    });
  });

  it('degrada a "none" una accion de otro NPC', () => {
    expect(validateAction('marin', 'attack_player', npc())).toEqual({
      ok: false,
      action: 'none',
      reason: 'action_not_allowed_for_npc',
    });
    expect(validateAction('kaelen', 'accept_bribe', npc())).toEqual({
      ok: false,
      action: 'none',
      reason: 'action_not_allowed_for_npc',
    });
  });
});

describe('validateAction — puertas de estado', () => {
  it('fuerza "none" en Marin cuando hasSold es true, salvo para "none"', () => {
    expect(validateAction('marin', 'discount', npc({ hasSold: true }))).toEqual({
      ok: false,
      action: 'none',
      reason: 'marin_already_sold',
    });
    expect(validateAction('marin', 'none', npc({ hasSold: true }))).toEqual({
      ok: true,
      action: 'none',
    });
  });

  it('bloquea attack_player de Aldor en el primer mensaje', () => {
    expect(validateAction('aldor', 'attack_player', npc({ messageCount: 0 }))).toEqual({
      ok: false,
      action: 'none',
      reason: 'aldor_first_message_protection',
    });
    expect(validateAction('aldor', 'attack_player', npc({ messageCount: 1 }))).toEqual({
      ok: true,
      action: 'attack_player',
    });
  });

  it('permite give_gem solo con el acertijo resuelto', () => {
    expect(validateAction('kaelen', 'give_gem', npc())).toEqual({
      ok: false,
      action: 'none',
      reason: 'riddle_not_resolved',
    });
    expect(
      validateAction('kaelen', 'give_gem', npc({ activeRiddle: riddle({ failedAttempts: 2 }) })),
    ).toEqual({ ok: false, action: 'none', reason: 'riddle_not_resolved' });
    expect(
      validateAction(
        'kaelen',
        'give_gem',
        npc({ activeRiddle: riddle({ resolved: true, failedAttempts: 2 }) }),
      ),
    ).toEqual({ ok: true, action: 'give_gem' });
  });

  it('bloquea cualquier accion de un NPC terminado', () => {
    expect(validateAction('aldor', 'refuse', npc({ terminated: true }))).toEqual({
      ok: false,
      action: 'none',
      reason: 'npc_terminated',
    });
    expect(isNpcTerminated(npc({ terminated: true }))).toBe(true);
    expect(isNpcTerminated(npc())).toBe(false);
  });
});
