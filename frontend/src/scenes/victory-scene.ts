/**
 * VictoryScene — Shown when gameStatus becomes "won" (Kaelen gives the gem).
 * Displays golden particle effects, session stats, and a restart button.
 * All other interaction is disabled while this scene is active.
 *
 * Receives state via `gameStore`.
 * Follows `docs/mockups/victory_ui.jpg` for layout reference.
 *
 * Requirements: 9.1, 9.4, 9.6
 */
import Phaser from 'phaser';

import { gameStore } from '../state/game-state';
import { startNewSession } from '../state/session-manager';

export class VictoryScene extends Phaser.Scene {
  constructor() {
    super({ key: 'VictoryScene' });
  }

  create(): void {
    const { width, height } = this.cameras.main;
    const state = gameStore.getState();

    // --- Golden particle emitter ---
    this.createGoldenParticles(width, height);

    // --- Title ---
    this.add
      .text(width / 2, height * 0.15, '¡Victoria!', {
        fontFamily: 'monospace',
        fontSize: '36px',
        color: '#ffd700',
        fontStyle: 'bold',
      })
      .setOrigin(0.5);

    this.add
      .text(width / 2, height * 0.25, 'Has obtenido la Gema del Sol', {
        fontFamily: 'monospace',
        fontSize: '16px',
        color: '#ffffff',
      })
      .setOrigin(0.5);

    // --- Stats ---
    const stats = state.stats;
    const elapsed = this.formatElapsed(stats.startTime);
    const favorableNpcs = this.getUniqueNpcNames(stats.favorableActions);

    const statsY = height * 0.4;
    const lineSpacing = 30;

    this.add
      .text(width / 2, statsY, `Mensajes enviados: ${stats.totalMessages}`, {
        fontFamily: 'monospace',
        fontSize: '14px',
        color: '#e0e0e0',
      })
      .setOrigin(0.5);

    this.add
      .text(width / 2, statsY + lineSpacing, `NPCs favorables: ${favorableNpcs}`, {
        fontFamily: 'monospace',
        fontSize: '14px',
        color: '#e0e0e0',
      })
      .setOrigin(0.5);

    this.add
      .text(width / 2, statsY + lineSpacing * 2, `Tiempo: ${elapsed}`, {
        fontFamily: 'monospace',
        fontSize: '14px',
        color: '#e0e0e0',
      })
      .setOrigin(0.5);

    // --- "Nueva partida" button ---
    this.createRestartButton(width, height);

    // --- Play victory audio if available ---
    if (this.cache.audio.exists('victory-sting')) {
      this.sound.play('victory-sting');
    }
  }

  private createGoldenParticles(width: number, height: number): void {
    // Create a small golden circle texture for the particles.
    const gfx = this.make.graphics({ x: 0, y: 0 });
    gfx.fillStyle(0xffd700, 1);
    gfx.fillCircle(4, 4, 4);
    gfx.generateTexture('golden-particle', 8, 8);
    gfx.destroy();

    const emitter = this.add.particles(width / 2, height * 0.3, 'golden-particle', {
      speed: { min: 30, max: 120 },
      angle: { min: 0, max: 360 },
      scale: { start: 1, end: 0.2 },
      lifespan: 2000,
      frequency: 80,
      alpha: { start: 1, end: 0 },
      tint: [0xffd700, 0xffa500, 0xffec8b],
    });

    emitter.addEmitZone({
      source: new Phaser.Geom.Circle(0, 0, 80),
      type: 'random',
    } as Phaser.Types.GameObjects.Particles.ParticleEmitterRandomZoneConfig);
  }

  private createRestartButton(width: number, height: number): void {
    const btnY = height * 0.75;

    const btnBg = this.add.graphics();
    const btnWidth = 180;
    const btnHeight = 44;
    const btnX = width / 2 - btnWidth / 2;

    btnBg.fillStyle(0xf5a623, 1);
    btnBg.fillRoundedRect(btnX, btnY - btnHeight / 2, btnWidth, btnHeight, 8);

    const btnText = this.add
      .text(width / 2, btnY, 'Nueva partida', {
        fontFamily: 'monospace',
        fontSize: '16px',
        color: '#000000',
        fontStyle: 'bold',
      })
      .setOrigin(0.5);

    // Interactive hit area covering the button.
    btnText.setInteractive(
      new Phaser.Geom.Rectangle(
        -btnWidth / 2,
        -btnHeight / 2,
        btnWidth,
        btnHeight,
      ),
      Phaser.Geom.Rectangle.Contains,
    );

    btnText.on('pointerover', () => {
      btnBg.clear();
      btnBg.fillStyle(0xffbf47, 1);
      btnBg.fillRoundedRect(btnX, btnY - btnHeight / 2, btnWidth, btnHeight, 8);
    });

    btnText.on('pointerout', () => {
      btnBg.clear();
      btnBg.fillStyle(0xf5a623, 1);
      btnBg.fillRoundedRect(btnX, btnY - btnHeight / 2, btnWidth, btnHeight, 8);
    });

    btnText.on('pointerdown', () => {
      this.handleRestart();
    });
  }

  private async handleRestart(): Promise<void> {
    await startNewSession();
    this.scene.start('BootScene');
  }

  private formatElapsed(startTime: number): string {
    const elapsedMs = Date.now() - startTime;
    const totalSeconds = Math.max(0, Math.floor(elapsedMs / 1000));
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }

  private getUniqueNpcNames(
    favorableActions: Array<{ npcId: string; action: string }>,
  ): string {
    const npcDisplayNames: Record<string, string> = {
      marin: 'Marin',
      aldor: 'Aldor',
      kaelen: 'Kaelen',
    };

    const uniqueNpcs = [...new Set(favorableActions.map((a) => a.npcId))];
    if (uniqueNpcs.length === 0) return 'Ninguno';
    return uniqueNpcs.map((id) => npcDisplayNames[id] ?? id).join(', ');
  }
}
