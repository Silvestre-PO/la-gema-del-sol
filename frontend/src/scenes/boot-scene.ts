/**
 * BootScene: loads all game assets with a progress bar, initializes or
 * restores the session, then transitions to the scene matching the
 * current map from the restored state.
 *
 * Requirements: 1.6, 12.4, 13.4
 */
import Phaser from 'phaser';

import { bootSession } from '../state/session-manager';
import { gameStore } from '../state/game-state';

export class BootScene extends Phaser.Scene {
  constructor() {
    super({ key: 'BootScene' });
  }

  preload(): void {
    this.createProgressBar();
    this.loadTilesets();
    this.loadTilemaps();
    this.loadSpritesheets();
    this.loadAudio();
  }

  async create(): Promise<void> {
    await bootSession();

    const { currentMap } = gameStore.getState();
    const targetScene = currentMap === 'mazmorra' ? 'DungeonScene' : 'PuebloScene';
    this.scene.start(targetScene);
    this.scene.launch('UiScene');
  }

  private createProgressBar(): void {
    const { width, height } = this.cameras.main;
    const barWidth = Math.floor(width * 0.6);
    const barHeight = 24;
    const x = (width - barWidth) / 2;
    const y = height / 2;

    const bg = this.add.graphics();
    bg.fillStyle(0x222222, 1);
    bg.fillRect(x, y, barWidth, barHeight);

    const fill = this.add.graphics();

    const loadingText = this.add.text(width / 2, y - 30, 'Cargando...', {
      fontSize: '16px',
      color: '#ffffff',
    });
    loadingText.setOrigin(0.5);

    this.load.on('progress', (value: number) => {
      fill.clear();
      fill.fillStyle(0xf5a623, 1);
      fill.fillRect(x + 2, y + 2, (barWidth - 4) * value, barHeight - 4);
    });

    this.load.on('complete', () => {
      bg.destroy();
      fill.destroy();
      loadingText.destroy();
    });
  }

  private loadTilesets(): void {
    this.load.image('world-tileset', 'assets/tilesets/world-tileset.png');
  }

  private loadTilemaps(): void {
    this.load.tilemapTiledJSON('pueblo', 'assets/tilemaps/pueblo.json');
    this.load.tilemapTiledJSON('mazmorra', 'assets/tilemaps/mazmorra.json');
  }

  private loadSpritesheets(): void {
    const sheets = [
      { key: 'player', path: 'assets/sprites/player.png' },
      { key: 'marin', path: 'assets/sprites/marin.png' },
      { key: 'aldor', path: 'assets/sprites/aldor.png' },
      { key: 'kaelen', path: 'assets/sprites/kaelen.png' },
    ];

    for (const sheet of sheets) {
      this.load.spritesheet(sheet.key, sheet.path, {
        frameWidth: 32,
        frameHeight: 32,
      });
    }
  }

  private loadAudio(): void {
    const audioFiles = [
      { key: 'trust-up', path: 'assets/audio/trust-up.wav' },
      { key: 'trust-down', path: 'assets/audio/trust-down.wav' },
      { key: 'item-pickup', path: 'assets/audio/item-pickup.wav' },
      { key: 'coin-spend', path: 'assets/audio/coin-spend.wav' },
      { key: 'gate-open', path: 'assets/audio/gate-open.wav' },
      { key: 'victory-sting', path: 'assets/audio/victory-sting.wav' },
      { key: 'defeat-sting', path: 'assets/audio/defeat-sting.wav' },
    ];

    for (const file of audioFiles) {
      this.load.audio(file.key, file.path);
    }
  }
}
