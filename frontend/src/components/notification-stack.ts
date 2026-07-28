/**
 * NotificationStack — Phaser component that manages a vertical stack of
 * notifications. Each notification appears at a computed Y position so they
 * never overlap. After its duration expires the notification animates out
 * and positions are recalculated for remaining items.
 *
 * Exposes `push(scene, text, duration?)` as the single public API.
 *
 * Requirements: 8.7
 */
import Phaser from 'phaser';

const DEFAULT_DURATION = 3000;
const FADE_DURATION = 400;
const PADDING_Y = 8;
const LINE_HEIGHT = 28;
const START_Y = 100;
const DEPTH = 1001;

interface StackEntry {
  text: Phaser.GameObjects.Text;
  timer: Phaser.Time.TimerEvent;
}

const activeEntries: StackEntry[] = [];

/**
 * Push a new notification onto the stack. It appears below any existing
 * notifications and animates out after `duration` ms (default 3000).
 */
export function push(
  scene: Phaser.Scene,
  message: string,
  duration: number = DEFAULT_DURATION,
): void {
  const y = getNextY();

  const text = scene.add.text(
    scene.cameras.main.centerX,
    y,
    message,
    {
      fontFamily: 'monospace',
      fontSize: '13px',
      color: '#ffffff',
      backgroundColor: '#222222cc',
      padding: { x: 10, y: 5 },
    },
  );

  text.setOrigin(0.5, 0);
  text.setScrollFactor(0);
  text.setDepth(DEPTH);
  text.setAlpha(0);

  // Fade-in entrance.
  scene.tweens.add({
    targets: text,
    alpha: 1,
    duration: 150,
  });

  const timer = scene.time.delayedCall(duration, () => {
    remove(scene, entry);
  });

  const entry: StackEntry = { text, timer };
  activeEntries.push(entry);
}

/** Calculate the Y position for the next notification in the stack. */
function getNextY(): number {
  return START_Y + activeEntries.length * (LINE_HEIGHT + PADDING_Y);
}

/** Fade out a notification, remove it from the stack, and reflow. */
function remove(scene: Phaser.Scene, entry: StackEntry): void {
  const idx = activeEntries.indexOf(entry);
  if (idx === -1) return;

  activeEntries.splice(idx, 1);

  scene.tweens.add({
    targets: entry.text,
    alpha: 0,
    duration: FADE_DURATION,
    onComplete: () => {
      entry.text.destroy();
      reflow(scene);
    },
  });
}

/** Reposition remaining notifications after one is removed. */
function reflow(scene: Phaser.Scene): void {
  for (let i = 0; i < activeEntries.length; i++) {
    const targetY = START_Y + i * (LINE_HEIGHT + PADDING_Y);
    scene.tweens.add({
      targets: activeEntries[i].text,
      y: targetY,
      duration: 200,
      ease: 'Power2',
    });
  }
}
