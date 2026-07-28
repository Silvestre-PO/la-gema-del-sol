import Phaser from 'phaser';

import type { InventoryItem, GameState } from '@shared/types';

import { shouldShowDarkness } from '../utils/darkness-logic';

/** Depth layers used by the darkness overlay system. */
const DARKNESS_DEPTH = 900;
const PLAYER_DEPTH = 950;

/** Radius of the torch light mask in pixels. */
const LIGHT_RADIUS = 90;

/** Duration of the transition from full darkness to torch mask (ms). */
const TRANSITION_MS = 500;

/**
 * Manages the dungeon darkness overlay and torch light mask.
 *
 * - Full darkness: A black Graphics rectangle at 0.95 opacity covering the
 *   entire map. The player sprite sits on a higher depth layer and remains
 *   visible.
 * - Torch acquired: A 90 px circular light mask replaces the overlay within
 *   500 ms, following the player each frame.
 *
 * Visibility is driven by the pure `shouldShowDarkness` predicate from
 * `darkness-logic.ts`.
 *
 * @see Requirements 2.1, 2.2, 2.4, 2.5
 */
export class DarknessOverlay {
  private scene: Phaser.Scene;
  private overlay: Phaser.GameObjects.Graphics;
  private lightTexture: Phaser.GameObjects.RenderTexture | null = null;
  private maskImage: Phaser.GameObjects.Image | null = null;
  private maskObj: Phaser.Display.Masks.BitmapMask | null = null;

  private active = false;
  private hasTorch = false;
  private transitioning = false;

  constructor(scene: Phaser.Scene) {
    this.scene = scene;

    // Full-screen black rectangle at high depth
    this.overlay = scene.add.graphics();
    this.overlay.setDepth(DARKNESS_DEPTH);
    this.overlay.setVisible(false);
  }

  /**
   * Call every frame from the scene's update loop.
   * Evaluates darkness state and updates the overlay / mask position.
   */
  update(
    currentMap: GameState['currentMap'],
    inventory: InventoryItem[],
    playerX: number,
    playerY: number,
  ): void {
    const dark = shouldShowDarkness(currentMap, inventory);

    if (dark && !this.active) {
      this.activate();
    } else if (!dark && this.active && !this.hasTorch) {
      // Torch was just acquired — transition to light mask
      this.transitionToTorch(playerX, playerY);
    } else if (!dark && !this.active) {
      this.deactivate();
    }

    // Follow the player while the torch mask is active
    if (this.hasTorch && this.maskImage) {
      this.maskImage.setPosition(playerX, playerY);
    }
  }

  /**
   * Sets the player sprite depth above the darkness overlay so it remains
   * visible even under full darkness.
   */
  setPlayerDepth(player: Phaser.GameObjects.GameObject): void {
    const p = player as unknown as { setDepth?: (value: number) => void };
    if (typeof p.setDepth === 'function') {
      p.setDepth(PLAYER_DEPTH);
    }
  }

  /** Clean up when the scene shuts down. */
  destroy(): void {
    this.overlay.destroy();
    this.lightTexture?.destroy();
    this.maskImage?.destroy();
    this.maskObj?.destroy();
  }

  // ── Private ──────────────────────────────────────────────────────────

  /** Show the full darkness overlay (opaque black rectangle). */
  private activate(): void {
    this.active = true;
    this.hasTorch = false;

    const { width, height } = this.scene.scale;
    this.overlay.clear();
    this.overlay.fillStyle(0x000000, 0.95);
    this.overlay.fillRect(0, 0, width, height);
    this.overlay.setScrollFactor(0);
    this.overlay.setVisible(true);
  }

  /** Remove all darkness visuals (player is in pueblo or torch acquired). */
  private deactivate(): void {
    this.active = false;
    this.hasTorch = false;
    this.overlay.setVisible(false);
    this.removeMask();
  }

  /**
   * Transition from full darkness to a circular light mask within 500 ms.
   * Uses a RenderTexture with a radial gradient as the mask source.
   */
  private transitionToTorch(playerX: number, playerY: number): void {
    if (this.transitioning) return;
    this.transitioning = true;

    // Create the circular light texture (white circle on transparent bg)
    const diameter = LIGHT_RADIUS * 2;
    this.lightTexture = this.scene.add.renderTexture(0, 0, diameter, diameter);
    this.lightTexture.setVisible(false);

    const gfx = this.scene.make.graphics({ x: 0, y: 0 }, false);
    gfx.fillStyle(0xffffff, 1);
    gfx.fillCircle(LIGHT_RADIUS, LIGHT_RADIUS, LIGHT_RADIUS);
    this.lightTexture.draw(gfx);
    gfx.destroy();

    // Generate a texture key from the render texture
    const texKey = '__darkness_light_mask__';
    this.lightTexture.saveTexture(texKey);

    // Create the mask image centered on the player
    this.maskImage = this.scene.add.image(playerX, playerY, texKey);
    this.maskImage.setVisible(false);

    // Create the BitmapMask from the mask image
    this.maskObj = new Phaser.Display.Masks.BitmapMask(this.scene, this.maskImage);

    // Swap: fade out the overlay and apply the mask to the scene's camera
    this.scene.tweens.add({
      targets: this.overlay,
      alpha: 0,
      duration: TRANSITION_MS,
      onComplete: () => {
        this.overlay.setVisible(false);
        this.overlay.setAlpha(1);

        // Apply an inverted bitmap mask so only the lit area is visible
        const cam = this.scene.cameras.main;
        cam.setMask(this.maskObj!, false);

        this.active = false;
        this.hasTorch = true;
        this.transitioning = false;
      },
    });
  }

  /** Remove the bitmap mask and associated objects. */
  private removeMask(): void {
    const cam = this.scene.cameras.main;
    cam.clearMask();
    this.maskImage?.destroy();
    this.maskImage = null;
    this.lightTexture?.destroy();
    this.lightTexture = null;
    this.maskObj?.destroy();
    this.maskObj = null;
  }
}
