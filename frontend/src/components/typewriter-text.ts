/**
 * TypewriterText — Phaser component that reveals text character by character.
 *
 * Renders already-received dialogue at 30 characters/second.
 * Click (or call `skip()`) reveals the full text immediately.
 * Exposes `setText(fullText)`, `skip()`, and `isComplete()`.
 *
 * Does not depend on global state.
 * Requirements: 8.6
 */
import Phaser from 'phaser';

const CHARS_PER_SECOND = 30;
const MS_PER_CHAR = 1000 / CHARS_PER_SECOND;

export class TypewriterText extends Phaser.GameObjects.Text {
  private fullText = '';
  private visibleCount = 0;
  private elapsed = 0;
  private complete = true;

  constructor(
    scene: Phaser.Scene,
    x: number,
    y: number,
    style?: Phaser.Types.GameObjects.Text.TextStyle,
  ) {
    super(scene, x, y, '', style ?? {});
    scene.add.existing(this);

    // Click reveals full text immediately.
    this.setInteractive({ useHandCursor: true });
    this.on(Phaser.Input.Events.POINTER_DOWN, this.skip, this);
  }

  /**
   * Start the typewriter effect for a new piece of text.
   * Resets internal counters; the text will be revealed progressively.
   */
  setFullText(text: string): void {
    this.fullText = text;
    this.visibleCount = 0;
    this.elapsed = 0;
    this.complete = text.length === 0;
    super.setText('');
  }

  /** Reveal all remaining characters instantly. */
  skip(): void {
    if (this.complete) return;
    this.visibleCount = this.fullText.length;
    super.setText(this.fullText);
    this.complete = true;
  }

  /** Whether the full text is already visible. */
  isComplete(): boolean {
    return this.complete;
  }

  /**
   * Call every frame (e.g. from the scene's `update` method)
   * to advance the typewriter animation.
   */
  override update(_time: number, delta: number): void {
    if (this.complete) return;

    this.elapsed += delta;
    const targetCount = Math.min(
      Math.floor(this.elapsed / MS_PER_CHAR),
      this.fullText.length,
    );

    if (targetCount > this.visibleCount) {
      this.visibleCount = targetCount;
      super.setText(this.fullText.slice(0, this.visibleCount));
    }

    if (this.visibleCount >= this.fullText.length) {
      this.complete = true;
    }
  }

  /** Clean up event listeners on destroy. */
  override destroy(fromScene?: boolean): void {
    this.off(Phaser.Input.Events.POINTER_DOWN, this.skip, this);
    super.destroy(fromScene);
  }
}
