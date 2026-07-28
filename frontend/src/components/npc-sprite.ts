/**
 * NpcSprite — Phaser container representing an NPC with:
 * - A 48 px proximity interaction zone (`isPlayerInRange`)
 * - A "●●●" thought bubble animation while the AI is processing
 *
 * Usage:
 *   const npc = new NpcSprite(scene, x, y, textureKey);
 *   npc.showThinking();  // when awaiting AI response
 *   npc.hideThinking();  // when response arrives
 *   if (npc.isPlayerInRange(playerX, playerY)) { ... }
 *
 * Requirements: 4.1, 8.1
 */
import Phaser from 'phaser';

const INTERACTION_RANGE = 48;
const BUBBLE_OFFSET_Y = -28;
const BLINK_INTERVAL = 400;

export class NpcSprite extends Phaser.GameObjects.Container {
  private sprite: Phaser.GameObjects.Sprite;
  private thinkingBubble: Phaser.GameObjects.Text;
  private blinkTimer: Phaser.Time.TimerEvent | null = null;
  private dotCount = 0;

  constructor(
    scene: Phaser.Scene,
    x: number,
    y: number,
    textureKey: string,
    frame?: string | number,
  ) {
    super(scene, x, y);

    this.sprite = scene.add.sprite(0, 0, textureKey, frame);
    this.add(this.sprite);

    this.thinkingBubble = scene.add.text(0, BUBBLE_OFFSET_Y, '●●●', {
      fontFamily: 'monospace',
      fontSize: '14px',
      color: '#ffffff',
      backgroundColor: '#333333cc',
      padding: { x: 6, y: 3 },
    });
    this.thinkingBubble.setOrigin(0.5, 1);
    this.thinkingBubble.setVisible(false);
    this.add(this.thinkingBubble);

    scene.add.existing(this);
  }

  /** Show the "●●●" thought bubble with a blinking dot animation. */
  showThinking(): void {
    this.dotCount = 0;
    this.thinkingBubble.setText('●●●');
    this.thinkingBubble.setVisible(true);

    this.blinkTimer = this.scene.time.addEvent({
      delay: BLINK_INTERVAL,
      loop: true,
      callback: () => {
        this.dotCount = (this.dotCount + 1) % 4;
        const dots = '●'.repeat(this.dotCount || 3);
        this.thinkingBubble.setText(dots);
      },
    });
  }

  /** Hide the thought bubble and stop the animation. */
  hideThinking(): void {
    this.thinkingBubble.setVisible(false);

    if (this.blinkTimer) {
      this.blinkTimer.destroy();
      this.blinkTimer = null;
    }
  }

  /**
   * Returns true when the player's world position is within the
   * 48 px interaction zone of this NPC.
   */
  isPlayerInRange(playerX: number, playerY: number): boolean {
    const dx = playerX - this.x;
    const dy = playerY - this.y;
    return dx * dx + dy * dy <= INTERACTION_RANGE * INTERACTION_RANGE;
  }

  /** Provide access to the inner sprite for animations or frame changes. */
  getSprite(): Phaser.GameObjects.Sprite {
    return this.sprite;
  }

  override destroy(fromScene?: boolean): void {
    this.hideThinking();
    super.destroy(fromScene);
  }
}
