/**
 * DungeonScene — Mazmorra map with darkness overlay, Sabio Kaelen, and altar.
 *
 * Loads `mazmorra.json`, sets up collision, places the player at the `entry`
 * object point, instantiates Kaelen at `npc-kaelen`, and drives the
 * DarknessOverlay from the darkness-logic utility.
 *
 * Interaction with Kaelen via "E" is blocked while darkness is active.
 *
 * Layout follows `docs/mockups/dungeon_ui.jpg`.
 *
 * Requirements: 1.2, 1.3, 2.1, 2.2, 2.3, 2.4, 2.5
 */
import Phaser from 'phaser';

import type { NpcId } from '@shared/types/npc-action';

import { NpcSprite } from '../components/npc-sprite';
import { DialogPanel } from '../components/dialog-panel';
import { DarknessOverlay } from '../components/darkness-overlay';
import { canInteractWithKaelen } from '../utils/darkness-logic';
import { gameStore } from '../state/game-state';
import { sendMessage } from '../api/api-client';

const PLAYER_SPEED = 120;

export class DungeonScene extends Phaser.Scene {
  private player!: Phaser.Physics.Arcade.Sprite;
  private cursors!: Phaser.Types.Input.Keyboard.CursorKeys;
  private interactKey!: Phaser.Input.Keyboard.Key;

  private kaelen!: NpcSprite;
  private dialogPanel!: DialogPanel;
  private darknessOverlay!: DarknessOverlay;

  private dialogOpen = false;

  constructor() {
    super({ key: 'DungeonScene' });
  }

  create(): void {
    // --- Tilemap ---
    const map = this.make.tilemap({ key: 'mazmorra' });
    const tileset = map.addTilesetImage('world-tileset', 'world-tileset')!;

    map.createLayer('ground', tileset)!;
    map.createLayer('decoration', tileset)!;
    const collisionLayer = map.createLayer('collision', tileset)!;
    collisionLayer.setCollisionByExclusion([-1, 0]);

    // --- Object points ---
    const objects = map.getObjectLayer('objects')!.objects;
    const entryObj = objects.find((o) => o.name === 'entry')!;
    const kaelenObj = objects.find((o) => o.name === 'npc-kaelen')!;

    // --- Player ---
    this.player = this.physics.add.sprite(entryObj.x!, entryObj.y!, 'player');
    this.player.setCollideWorldBounds(true);
    this.physics.add.collider(this.player, collisionLayer);

    // --- NPC: Kaelen ---
    this.kaelen = new NpcSprite(this, kaelenObj.x!, kaelenObj.y!, 'kaelen');

    // --- Darkness overlay ---
    this.darknessOverlay = new DarknessOverlay(this);
    this.darknessOverlay.setPlayerDepth(this.player);

    // --- Dialog panel ---
    this.dialogPanel = new DialogPanel(this);
    this.dialogPanel.onSend = (message: string) => this.handleSendMessage(message);

    this.events.on('dialog-panel:opened', () => {
      this.dialogOpen = true;
    });
    this.events.on('dialog-panel:closed', () => {
      this.dialogOpen = false;
    });

    // --- Input ---
    this.cursors = this.input.keyboard!.createCursorKeys();
    this.interactKey = this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.E);

    // --- Camera ---
    this.cameras.main.setBounds(0, 0, map.widthInPixels, map.heightInPixels);
    this.cameras.main.setZoom(2.5);
    this.cameras.main.startFollow(this.player);
    this.physics.world.setBounds(0, 0, map.widthInPixels, map.heightInPixels);

    // --- Game state transitions ---
    this.listenToGameState();
  }

  // --- Game state listener ---

  private listenToGameState(): void {
    gameStore.onTransition((transition) => {
      if (transition.to === 'won') {
        this.dialogPanel.close();
        this.scene.start('VictoryScene');
      } else if (transition.to === 'lost') {
        this.dialogPanel.close();
        this.scene.start('GameOverScene');
      }
    });
  }

  override update(): void {
    // Drive darkness overlay every frame
    const state = gameStore.getState();
    this.darknessOverlay.update(
      state.currentMap,
      state.inventory,
      this.player.x,
      this.player.y,
    );

    // Movement (disabled while dialog is open)
    if (this.dialogOpen) {
      this.player.setVelocity(0, 0);
      return;
    }

    this.handleMovement();
    this.handleInteraction(state);
  }

  // --- Private helpers ---

  private handleMovement(): void {
    let vx = 0;
    let vy = 0;

    if (this.cursors.left.isDown) vx = -PLAYER_SPEED;
    else if (this.cursors.right.isDown) vx = PLAYER_SPEED;

    if (this.cursors.up.isDown) vy = -PLAYER_SPEED;
    else if (this.cursors.down.isDown) vy = PLAYER_SPEED;

    this.player.setVelocity(vx, vy);
  }

  private handleInteraction(state: ReturnType<typeof gameStore.getState>): void {
    if (!Phaser.Input.Keyboard.JustDown(this.interactKey)) return;

    // Block interaction with Kaelen while darkness is active (Req 2.3)
    if (!canInteractWithKaelen(state.currentMap, state.inventory)) return;

    if (!this.kaelen.isPlayerInRange(this.player.x, this.player.y)) return;

    const npcId: NpcId = 'kaelen';
    const npcState = state.npcs[npcId];

    // Terminated NPC — show notice and keep panel closed (Req 11.5)
    if (npcState.terminated) {
      this.showTerminatedNotice();
      return;
    }

    // Open dialog
    const history = this.getConversationHistory(npcId);
    this.dialogPanel.open(npcId, npcState, history);
  }

  private async handleSendMessage(message: string): Promise<void> {
    const state = gameStore.getState();
    const npcId: NpcId = 'kaelen';

    this.dialogPanel.setThinking(true);
    this.kaelen.showThinking();
    this.dialogPanel.appendPlayerMessage(message);

    try {
      const response = await sendMessage({
        sessionId: state.sessionId,
        npcId,
        message,
      });

      gameStore.updateFromResponse(response);

      const updatedNpc = gameStore.getState().npcs[npcId];
      this.dialogPanel.showNpcResponse(response.dialogue, updatedNpc.trust);
      this.kaelen.hideThinking();

      // Play trust sound effects
      if (response.trustChange > 0 && this.cache.audio.exists('trust-up')) {
        this.sound.play('trust-up');
      } else if (response.trustChange < 0 && this.cache.audio.exists('trust-down')) {
        this.sound.play('trust-down');
      }

      // Check game status transitions (win/lose handled by game-state listeners)
    } catch {
      this.kaelen.hideThinking();
      this.dialogPanel.setThinking(false);
    }
  }

  private getConversationHistory(
    _npcId: NpcId,
  ): { role: 'player' | 'npc'; text: string; timestamp: number }[] {
    // History is loaded during session boot; for now return empty.
    // Full implementation is handled by ui-scene / session-manager integration.
    return [];
  }

  private showTerminatedNotice(): void {
    const notice = this.add.text(
      this.cameras.main.centerX,
      this.cameras.main.centerY - 80,
      'El Sabio ya no desea hablar.',
      {
        fontFamily: 'monospace',
        fontSize: '13px',
        color: '#ff8888',
        backgroundColor: '#000000cc',
        padding: { x: 10, y: 6 },
      },
    );
    notice.setOrigin(0.5);
    notice.setScrollFactor(0);
    notice.setDepth(3000);

    this.tweens.add({
      targets: notice,
      alpha: 0,
      delay: 2000,
      duration: 500,
      onComplete: () => notice.destroy(),
    });
  }
}
