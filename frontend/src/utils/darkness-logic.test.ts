import { describe, expect, it } from 'vitest';

import type { GameState, InventoryItem } from '@shared/types';

import { canInteractWithKaelen, shouldShowDarkness } from './darkness-logic';

const torch: InventoryItem = { id: 'antorcha', name: 'Antorcha Mágica', icon: 'torch' };
const gem: InventoryItem = { id: 'gema_del_sol', name: 'Gema del Sol', icon: 'gem' };

describe('shouldShowDarkness', () => {
  it('returns true when in mazmorra without antorcha', () => {
    expect(shouldShowDarkness('mazmorra', [])).toBe(true);
  });

  it('returns true when in mazmorra with other items but no antorcha', () => {
    expect(shouldShowDarkness('mazmorra', [gem])).toBe(true);
  });

  it('returns false when in mazmorra with antorcha', () => {
    expect(shouldShowDarkness('mazmorra', [torch])).toBe(false);
  });

  it('returns false when in mazmorra with antorcha and other items', () => {
    expect(shouldShowDarkness('mazmorra', [torch, gem])).toBe(false);
  });

  it('returns false when in pueblo regardless of inventory', () => {
    expect(shouldShowDarkness('pueblo', [])).toBe(false);
    expect(shouldShowDarkness('pueblo', [torch])).toBe(false);
    expect(shouldShowDarkness('pueblo', [gem])).toBe(false);
  });
});

describe('canInteractWithKaelen', () => {
  it('returns false when darkness is active (mazmorra without antorcha)', () => {
    expect(canInteractWithKaelen('mazmorra', [])).toBe(false);
  });

  it('returns true when in mazmorra with antorcha', () => {
    expect(canInteractWithKaelen('mazmorra', [torch])).toBe(true);
  });

  it('returns true when in pueblo (darkness never active)', () => {
    expect(canInteractWithKaelen('pueblo', [])).toBe(true);
    expect(canInteractWithKaelen('pueblo', [torch])).toBe(true);
  });

  it('is the logical negation of shouldShowDarkness', () => {
    const cases: Array<[GameState['currentMap'], InventoryItem[]]> = [
      ['mazmorra', []],
      ['mazmorra', [torch]],
      ['mazmorra', [gem]],
      ['pueblo', []],
      ['pueblo', [torch]],
    ];

    for (const [map, inv] of cases) {
      expect(canInteractWithKaelen(map, inv)).toBe(!shouldShowDarkness(map, inv));
    }
  });
});
