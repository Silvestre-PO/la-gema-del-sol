/**
 * UiScene — HUD overlay scene that runs in parallel to the active game scene
 * (launched via `scene.launch`). Renders the gold counter and inventory icons
 * in the top HUD. Subscribes to `gameStore` for real-time state changes and
 * delegates stacked notifications (coin spend, item acquired) to the
 * `notification-stack` component.
 *
 * Requirements: 3.3, 3.5, 3.6, 8.4, 8.5, 8.7
 */
import Phaser from 'phaser';

import { gameStore } from '../state/game-state';
import { push } from '../components/notification-stack';
import type { GameState, InventoryItem } from '@shared/types';

const HUD_DEPTH = 1000;
const HUD_PADDING = 12;
const ICON_SIZE = 24;
const ICON_GAP = 6;

const COIN_ANIM_DURATION = 2000;
const ITEM_NOTIF_DURATION = 3000;

export class UiScene extends Phaser.Scene {
  private goldText!: Phaser.GameObjects.Text;
  private inventoryContainer!: Phaser.GameObjects.Container;
  private unsubscribe: (() => void) | null = null;

  /** Previous values used to detect changes for notifications. */
  private prevGold = -1;
  private prevInventoryIds: string[] = [];

  constructor() {
    super({ key: 'UiScene' });
  }

  create(): void {
    this.createGoldHud();
    this.createInventoryHud();

    // Initialize with the current state (no notifications on first render).
    const state = gameStore.getState();
    this.prevGold = state.playerGold;
    this.prevInventoryIds = state.inventory.map((i) => i.id);
    this.renderGold(state.playerGold);
    this.renderInventory(state.inventory);

    // Subscribe to future changes.
    this.unsubscribe = gameStore.subscribe((newState) => {
      this.onStateChange(newState);
    });
  }

  shutdown(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  // --- HUD creation ---

  private createGoldHud(): void {
    const y = HUD_PADDING;
    const x = HUD_PADDING;

    // Gold coin icon (simple yellow circle as placeholder).
    const coinIcon = this.add.graphics();
    coinIcon.fillStyle(0xffd700, 1);
    coinIcon.fillCircle(x + ICON_SIZE / 2, y + ICON_SIZE / 2, ICON_SIZE / 2 - 2);
    coinIcon.setScrollFactor(0);
    coinIcon.setDepth(HUD_DEPTH);

    this.goldText = this.add.text(x + ICON_SIZE + ICON_GAP, y + 2, '0', {
      fontFamily: 'monospace',
      fontSize: '16px',
      color: '#ffd700',
      fontStyle: 'bold',
    });
    this.goldText.setScrollFactor(0);
    this.goldText.setDepth(HUD_DEPTH);
  }

  private createInventoryHud(): void {
    const y = HUD_PADDING;
    // Position inventory icons to the right of the gold counter.
    const x = HUD_PADDING + ICON_SIZE + ICON_GAP + 40;

    this.inventoryContainer = this.add.container(x, y);
    this.inventoryContainer.setScrollFactor(0);
    this.inventoryContainer.setDepth(HUD_DEPTH);
  }

  // --- Rendering ---

  private renderGold(gold: number): void {
    this.goldText.setText(String(gold));
  }

  private renderInventory(items: InventoryItem[]): void {
    this.inventoryContainer.removeAll(true);

    items.forEach((item, index) => {
      const offsetX = index * (ICON_SIZE + ICON_GAP);
      const icon = this.createItemIcon(item, offsetX);
      this.inventoryContainer.add(icon);
    });
  }

  private createItemIcon(item: InventoryItem, offsetX: number): Phaser.GameObjects.Graphics {
    const gfx = this.add.graphics();

    if (item.id === 'antorcha') {
      // Orange flame-like icon.
      gfx.fillStyle(0xff8800, 1);
      gfx.fillRect(offsetX + 8, offsetX > 0 ? 4 : 4, 8, 16);
      gfx.fillStyle(0xffcc00, 1);
      gfx.fillTriangle(
        offsetX + 12, 0,
        offsetX + 6, 8,
        offsetX + 18, 8,
      );
    } else if (item.id === 'gema_del_sol') {
      // Bright yellow diamond.
      gfx.fillStyle(0xffd700, 1);
      gfx.fillTriangle(
        offsetX + 12, 0,
        offsetX, 12,
        offsetX + 24, 12,
      );
      gfx.fillTriangle(
        offsetX, 12,
        offsetX + 24, 12,
        offsetX + 12, 24,
      );
    } else {
      // Generic square fallback.
      gfx.fillStyle(0x888888, 1);
      gfx.fillRect(offsetX + 2, 2, ICON_SIZE - 4, ICON_SIZE - 4);
    }

    return gfx;
  }

  // --- State change handler ---

  private onStateChange(state: GameState): void {
    // Update HUD immediately (within the same frame → well under 1 second).
    this.renderGold(state.playerGold);
    this.renderInventory(state.inventory);

    // Detect gold decrease → coin spend animation.
    if (state.playerGold < this.prevGold) {
      const spent = this.prevGold - state.playerGold;
      push(this, `-${spent} oro`, COIN_ANIM_DURATION);

      if (this.cache.audio.exists('coin-spend')) {
        this.sound.play('coin-spend');
      }
    }

    // Detect new inventory items → item-acquired notification.
    const currentIds = state.inventory.map((i) => i.id);
    const newItems = currentIds.filter((id) => !this.prevInventoryIds.includes(id));

    for (const newId of newItems) {
      const item = state.inventory.find((i) => i.id === newId);
      if (item) {
        push(this, `+ ${item.name}`, ITEM_NOTIF_DURATION);

        if (this.cache.audio.exists('item-pickup')) {
          this.sound.play('item-pickup');
        }
      }
    }

    // Store current values for next comparison.
    this.prevGold = state.playerGold;
    this.prevInventoryIds = currentIds;
  }
}
