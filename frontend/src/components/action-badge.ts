/**
 * Floating badge that displays "[ACTION: action_name EXECUTED]" over an NPC
 * sprite for 3 seconds, then fades out and self-destructs.
 *
 * Usage: ActionBadge.show(scene, action)
 *
 * Requirements: 8.2
 */
import Phaser from 'phaser';

import type { NpcActionType } from '@shared/types';

const DISPLAY_DURATION = 3000;
const FADE_DURATION = 500;

export class ActionBadge {
  /**
   * Show the action badge at the top-center of the scene.
   * After 3 seconds the text fades out and is destroyed.
   */
  static show(scene: Phaser.Scene, action: NpcActionType): void {
    const text = scene.add.text(
      scene.cameras.main.centerX,
      60,
      `[ACTION: ${action} EXECUTED]`,
      {
        fontFamily: 'monospace',
        fontSize: '14px',
        color: '#00ff88',
        backgroundColor: '#000000aa',
        padding: { x: 8, y: 4 },
      },
    );

    text.setOrigin(0.5, 0.5);
    text.setScrollFactor(0);
    text.setDepth(1000);

    scene.tweens.add({
      targets: text,
      alpha: 0,
      duration: FADE_DURATION,
      delay: DISPLAY_DURATION - FADE_DURATION,
      onComplete: () => {
        text.destroy();
      },
    });
  }
}
