/**
 * Floating badge that displays "[AGENT COMM: npc_source → npc_target]"
 * for 3 seconds, then fades out and self-destructs.
 *
 * Usage: AgentCommBadge.show(scene, source, target)
 *
 * Requirements: 19.2, 20.5
 */
import Phaser from 'phaser';

import type { NpcId } from '@shared/types';

const DISPLAY_DURATION = 3000;
const FADE_DURATION = 500;

/** Capitalize the first letter for display purposes. */
function capitalize(name: string): string {
  return name.charAt(0).toUpperCase() + name.slice(1);
}

export class AgentCommBadge {
  /**
   * Show the agent communication badge at the top-center of the scene.
   * After 3 seconds the text fades out and is destroyed.
   */
  static show(scene: Phaser.Scene, source: NpcId, target: NpcId): void {
    const text = scene.add.text(
      scene.cameras.main.centerX,
      90,
      `[AGENT COMM: ${capitalize(source)} → ${capitalize(target)}]`,
      {
        fontFamily: 'monospace',
        fontSize: '14px',
        color: '#ffcc00',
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
