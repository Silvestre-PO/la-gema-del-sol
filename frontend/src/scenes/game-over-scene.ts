/**
 * GameOverScene — Pantalla de derrota.
 * Muestra la razón de la derrota (distinguiendo ataque de Aldor vs. rechazo de Kaelen),
 * un botón "Reiniciar" que inicia una nueva sesión, y deshabilita toda otra interacción.
 *
 * Recibe `loseReason` del `gameStore`.
 * Sigue el layout de `docs/mockups/game_over_ui.jpg`.
 *
 * Requirements: 9.2, 9.3, 9.4
 */
import Phaser from 'phaser';

import { gameStore } from '../state/game-state';
import { startNewSession } from '../state/session-manager';

export class GameOverScene extends Phaser.Scene {
  constructor() {
    super({ key: 'GameOverScene' });
  }

  create(): void {
    const { width, height } = this.cameras.main;

    // Fondo oscuro semi-transparente.
    this.add
      .rectangle(width / 2, height / 2, width, height, 0x000000, 0.85)
      .setScrollFactor(0);

    // Título "DERROTA".
    this.add
      .text(width / 2, height * 0.2, 'DERROTA', {
        fontFamily: 'monospace',
        fontSize: '32px',
        color: '#ff4444',
        fontStyle: 'bold',
      })
      .setOrigin(0.5);

    // Razón de la derrota obtenida del estado del juego.
    const state = gameStore.getState();
    const reason = state.loseReason ?? 'Has sido derrotado.';

    this.add
      .text(width / 2, height * 0.45, reason, {
        fontFamily: 'monospace',
        fontSize: '16px',
        color: '#ffffff',
        wordWrap: { width: width * 0.75 },
        align: 'center',
      })
      .setOrigin(0.5);

    // Botón "Reiniciar".
    const btnBg = this.add
      .rectangle(width / 2, height * 0.72, 180, 44, 0xcc3333)
      .setInteractive({ useHandCursor: true });

    const btnText = this.add
      .text(width / 2, height * 0.72, 'Reiniciar', {
        fontFamily: 'monospace',
        fontSize: '18px',
        color: '#ffffff',
        fontStyle: 'bold',
      })
      .setOrigin(0.5);

    // Hover effect.
    btnBg.on('pointerover', () => {
      btnBg.setFillStyle(0xff5555);
    });
    btnBg.on('pointerout', () => {
      btnBg.setFillStyle(0xcc3333);
    });

    // Click handler — inicia nueva sesión y arranca BootScene.
    btnBg.on('pointerdown', () => {
      btnBg.disableInteractive();
      btnText.setText('...');
      this.handleRestart();
    });

    // Deshabilitar toda interacción de teclado mientras se muestra la pantalla.
    this.input.keyboard?.removeAllKeys(true);

    // Play defeat audio if available.
    if (this.cache.audio.exists('defeat-sting')) {
      this.sound.play('defeat-sting');
    }
  }

  private async handleRestart(): Promise<void> {
    try {
      await startNewSession();
    } catch {
      // Si falla la red, resetear localmente para que el juego no quede bloqueado.
      gameStore.resetState('');
    }
    this.scene.stop();
    this.scene.start('BootScene');
  }
}
