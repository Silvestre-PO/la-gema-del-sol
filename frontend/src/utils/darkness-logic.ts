import type { GameState, InventoryItem } from '@shared/types';

/**
 * Determines whether the darkness overlay should be rendered.
 * True iff the player is in the mazmorra without the antorcha.
 *
 * Pure function — no Phaser dependency.
 * @see Requirements 2.1
 */
export function shouldShowDarkness(
  currentMap: GameState['currentMap'],
  inventory: InventoryItem[],
): boolean {
  return currentMap === 'mazmorra' && !inventory.some((item) => item.id === 'antorcha');
}

/**
 * Determines whether the player can interact with Sabio Kaelen.
 * Interaction is blocked while darkness is active.
 *
 * Pure function — no Phaser dependency.
 * @see Requirements 2.3
 */
export function canInteractWithKaelen(
  currentMap: GameState['currentMap'],
  inventory: InventoryItem[],
): boolean {
  return !shouldShowDarkness(currentMap, inventory);
}
