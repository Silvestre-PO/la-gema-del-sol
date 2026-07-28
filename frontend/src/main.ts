/**
 * Phaser game entry point — configures and boots the game instance.
 * Pixel art mode, 800×600 canvas, scale FIT with center, arcade physics.
 * BootScene runs first and transitions to the appropriate map scene.
 *
 * Requirements: 13.4
 */
import Phaser from 'phaser';

import { BootScene } from './scenes/boot-scene';
import { PuebloScene } from './scenes/pueblo-scene';
import { DungeonScene } from './scenes/dungeon-scene';
import { UiScene } from './scenes/ui-scene';
import { VictoryScene } from './scenes/victory-scene';
import { GameOverScene } from './scenes/game-over-scene';

const config: Phaser.Types.Core.GameConfig = {
  type: Phaser.AUTO,
  width: 800,
  height: 600,
  pixelArt: true,
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
  },
  physics: {
    default: 'arcade',
    arcade: {
      gravity: { x: 0, y: 0 },
    },
  },
  scene: [BootScene, PuebloScene, DungeonScene, UiScene, VictoryScene, GameOverScene],
};

new Phaser.Game(config);
