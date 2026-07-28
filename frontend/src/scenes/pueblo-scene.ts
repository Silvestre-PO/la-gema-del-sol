/**
 * PuebloScene — Main village map scene.
 *
 * Loads the pueblo tilemap, places the player at the spawn point,
 * handles 4-directional movement with collision, instantiates NPCs
 * (Marin and Aldor), manages dialog interaction via "E" key, and
 * controls the gate transition zone to DungeonScene.
 *
 * Requirements: 1.1, 1.3, 1.4, 1.5, 4.1, 11.5
 */
import Phaser from 'phaser';

import type { ConversationMessage, NpcId } from '@shared/types';

import { NpcSprite } from '../components/npc-sprite';
import { DialogPanel } from '../components/dialog-panel';
import { push as pushNotification } from '../components/notification-stack';
import { ActionBadge } from '../components/action-badge';
import { AgentCommBadge } from '../components/agent-comm-badge';
import { gameStore } from '../state/game-state';
import { sendMessage } from '../api/api-client';

const PLAYER_SPEED = 120;

export class PuebloScene extends Phaser.Scene {
  private player!: Phaser.Physics.Arcade.Sprite;
  private cursors!: Phaser.Types.Input.Keyboard.CursorKeys;
  private interactKey!: Phaser.Input.Keyboard.Key;

  private npcMarin!: NpcSprite;
  private npcAldor!: NpcSprite;
  private dialogPanel!: DialogPanel;

  private gateZone!: Phaser.GameObjects.Zone;
  private dialogOpen = false;

  /** Per-NPC conversation history kept locally for the panel. */
  private conversationHistory: Record<NpcId, ConversationMessage[]> = {
    marin: [],
    aldor: [],
    kaelen: [],
  };

  constructor() {
    super({ key: 'PuebloScene' });
  }

  create(): void {
    const map = this.createTilemap();
    this.createPlayer(map);
    this.createNpcs(map);
    this.createGateZone(map);
    this.createDialogPanel();
    this.setupInput();
    this.setupCamera(map);
    this.listenToGameState();
  }

  override update(): void {
    if (this.dialogOpen) {
      this.player.setVelocity(0);
      return;
    }

    this.handleMovement();
  }

  // --- Map setup ---

  private createTilemap(): Phaser.Tilemaps.Tilemap {
    const map = this.make.tilemap({ key: 'pueblo' });
    const tileset = map.addTilesetImage('world-tileset', 'world-tileset');

    if (!tileset) {
      throw new Error('Failed to load world-tileset for pueblo map');
    }

    map.createLayer('ground', tileset);
    map.createLayer('decoration', tileset);

    const collisionLayer = map.createLayer('collision', tileset);
    if (collisionLayer) {
      collisionLayer.setCollisionByExclusion([0, -1]);
      collisionLayer.setVisible(false);
    }

    return map;
  }

  // --- Player ---

  private createPlayer(map: Phaser.Tilemaps.Tilemap): void {
    const spawnObj = this.getMapObject(map, 'spawn');
    const spawnX = spawnObj.x ?? 328;
    const spawnY = spawnObj.y ?? 360;

    this.player = this.physics.add.sprite(spawnX, spawnY, 'player', 0);
    this.player.setCollideWorldBounds(true);
    this.player.setSize(14, 14);
    this.player.setOffset(9, 16);

    // Collide with the collision layer
    const collisionLayer = map.getLayer('collision')?.tilemapLayer;
    if (collisionLayer) {
      this.physics.add.collider(this.player, collisionLayer);
    }

    // Set world bounds to the map dimensions
    this.physics.world.setBounds(
      0, 0,
      map.widthInPixels,
      map.heightInPixels,
    );
  }

  // --- NPCs ---

  private createNpcs(map: Phaser.Tilemaps.Tilemap): void {
    const marinObj = this.getMapObject(map, 'npc-marin');
    this.npcMarin = new NpcSprite(
      this, marinObj.x ?? 136, marinObj.y ?? 168, 'marin', 0,
    );

    const aldorObj = this.getMapObject(map, 'npc-aldor');
    this.npcAldor = new NpcSprite(
      this, aldorObj.x ?? 344, aldorObj.y ?? 56, 'aldor', 0,
    );
  }

  // --- Gate transition zone ---

  private createGateZone(map: Phaser.Tilemaps.Tilemap): void {
    const gateObj = this.getMapObject(map, 'gate-transition');
    const gx = (gateObj.x ?? 304) + (gateObj.width ?? 32) / 2;
    const gy = (gateObj.y ?? 16) + (gateObj.height ?? 32) / 2;

    this.gateZone = this.add.zone(gx, gy, gateObj.width ?? 32, gateObj.height ?? 32);
    this.physics.add.existing(this.gateZone, true);

    this.physics.add.overlap(this.player, this.gateZone, () => {
      this.handleGateTransition();
    });
  }

  // --- Dialog panel ---

  private createDialogPanel(): void {
    this.dialogPanel = new DialogPanel(this);
    this.dialogPanel.setScrollFactor(0);

    this.dialogPanel.onSend = (message: string) => {
      this.handlePlayerMessage(message);
    };

    this.events.on('dialog-panel:opened', () => {
      this.dialogOpen = true;
    });

    this.events.on('dialog-panel:closed', () => {
      this.dialogOpen = false;
    });
  }

  // --- Input ---

  private setupInput(): void {
    if (!this.input.keyboard) return;

    this.cursors = this.input.keyboard.createCursorKeys();
    this.interactKey = this.input.keyboard.addKey(
      Phaser.Input.Keyboard.KeyCodes.E,
    );

    this.interactKey.on('down', () => {
      if (this.dialogOpen) return;
      this.tryInteract();
    });
  }

  // --- Camera ---

  private setupCamera(map: Phaser.Tilemaps.Tilemap): void {
    this.cameras.main.setBounds(0, 0, map.widthInPixels, map.heightInPixels);
    this.cameras.main.setZoom(2.5);
    this.cameras.main.startFollow(this.player, true, 0.1, 0.1);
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

  // --- Movement ---

  private handleMovement(): void {
    const { left, right, up, down } = this.cursors;

    let vx = 0;
    let vy = 0;

    if (left.isDown) vx = -PLAYER_SPEED;
    else if (right.isDown) vx = PLAYER_SPEED;

    if (up.isDown) vy = -PLAYER_SPEED;
    else if (down.isDown) vy = PLAYER_SPEED;

    this.player.setVelocity(vx, vy);

    // Normalize diagonal movement
    if (vx !== 0 && vy !== 0) {
      this.player.setVelocity(vx * 0.707, vy * 0.707);
    }
  }

  // --- Interaction ---

  private tryInteract(): void {
    const px = this.player.x;
    const py = this.player.y;

    const state = gameStore.getState();

    // Find nearest NPC in range
    const npcs: Array<{ id: NpcId; sprite: NpcSprite }> = [
      { id: 'marin', sprite: this.npcMarin },
      { id: 'aldor', sprite: this.npcAldor },
    ];

    let nearest: { id: NpcId; sprite: NpcSprite; dist: number } | null = null;

    for (const npc of npcs) {
      if (npc.sprite.isPlayerInRange(px, py)) {
        const dx = px - npc.sprite.x;
        const dy = py - npc.sprite.y;
        const dist = dx * dx + dy * dy;
        if (!nearest || dist < nearest.dist) {
          nearest = { ...npc, dist };
        }
      }
    }

    if (!nearest) return;

    const npcState = state.npcs[nearest.id];

    // Check if NPC is terminated
    if (npcState.terminated) {
      pushNotification(this, `${getNpcDisplayName(nearest.id)} ya no desea hablar.`);
      return;
    }

    // Open dialog
    this.dialogPanel.open(
      nearest.id,
      npcState,
      this.conversationHistory[nearest.id],
    );
  }

  // --- Message handling ---

  private async handlePlayerMessage(message: string): Promise<void> {
    const npcId = this.getCurrentDialogNpc();
    if (!npcId) return;

    const state = gameStore.getState();

    // Append player message to local history
    this.conversationHistory[npcId].push({
      role: 'player',
      text: message,
      timestamp: Date.now(),
    });
    this.dialogPanel.appendPlayerMessage(message);

    // Show thinking state
    this.dialogPanel.setThinking(true);
    this.getNpcSprite(npcId)?.showThinking();

    try {
      const response = await sendMessage({
        sessionId: state.sessionId,
        npcId,
        message,
      });

      // Hide thinking state
      this.dialogPanel.setThinking(false);
      this.getNpcSprite(npcId)?.hideThinking();

      // Append NPC response to local history
      this.conversationHistory[npcId].push({
        role: 'npc',
        text: response.dialogue,
        timestamp: Date.now(),
      });

      // Update dialog panel with response
      const newTrust = response.newState?.npcs?.[npcId]?.trust
        ?? state.npcs[npcId].trust + response.trustChange;
      this.dialogPanel.showNpcResponse(response.dialogue, newTrust);

      // Play trust sound effects
      if (response.trustChange > 0 && this.cache.audio.exists('trust-up')) {
        this.sound.play('trust-up');
      } else if (response.trustChange < 0 && this.cache.audio.exists('trust-down')) {
        this.sound.play('trust-down');
      }

      // Show action badge if action is not "none"
      if (response.action !== 'none') {
        ActionBadge.show(this, response.action);
      }

      // Show agent comm badge if gossip was sent
      if (response.gossipSent) {
        AgentCommBadge.show(
          this, response.gossipSent.source, response.gossipSent.target,
        );
      }

      // Update the game store (triggers transitions, HUD updates, etc.)
      gameStore.updateFromResponse(response);
    } catch (err: unknown) {
      this.dialogPanel.setThinking(false);
      this.getNpcSprite(npcId)?.hideThinking();

      const errorMsg = (err as { message?: string })?.message ?? 'Error de conexión.';
      pushNotification(this, errorMsg);
    }
  }

  // --- Gate transition ---

  private handleGateTransition(): void {
    const state = gameStore.getState();

    if (!state.gateOpen) {
      // Push back the player so they don't stay stuck in the zone
      this.player.setVelocityY(PLAYER_SPEED * 0.5);
      return;
    }

    // Play gate-open sound
    if (this.cache.audio.exists('gate-open')) {
      this.sound.play('gate-open');
    }

    // Transition to dungeon
    this.scene.start('DungeonScene');
  }

  // --- Helpers ---

  private getMapObject(
    map: Phaser.Tilemaps.Tilemap,
    name: string,
  ): Phaser.Types.Tilemaps.TiledObject {
    const obj = map.findObject('objects', (o) => o.name === name);
    if (!obj) {
      throw new Error(`Object "${name}" not found in pueblo tilemap`);
    }
    return obj;
  }

  private getCurrentDialogNpc(): NpcId | null {
    // The dialog panel stores the current NPC internally,
    // but we track it here via the last opened NPC
    const state = gameStore.getState();
    const px = this.player.x;
    const py = this.player.y;

    if (this.npcMarin.isPlayerInRange(px, py)) return 'marin';
    if (this.npcAldor.isPlayerInRange(px, py)) return 'aldor';
    return null;
  }

  private getNpcSprite(npcId: NpcId): NpcSprite | null {
    if (npcId === 'marin') return this.npcMarin;
    if (npcId === 'aldor') return this.npcAldor;
    return null;
  }
}

function getNpcDisplayName(npcId: NpcId): string {
  const names: Record<NpcId, string> = {
    marin: 'Comerciante Marin',
    aldor: 'Guardia Aldor',
    kaelen: 'Sabio Kaelen',
  };
  return names[npcId];
}
