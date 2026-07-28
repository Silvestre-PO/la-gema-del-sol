/**
 * DialogPanel — Phaser component for the NPC conversation interface.
 *
 * Renders conversation history with vertical scroll (masked container),
 * free-text input capped at 280 chars, trust bar with animated transitions,
 * "AI THINKING..." badge, and close controls (Escape / button).
 *
 * Exposes: `open(npcId, npcState, history)`, `close()`, callback `onSend`.
 * Emits `dialog-panel:opened` and `dialog-panel:closed` scene events.
 *
 * Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 7.3, 7.4, 8.1
 */
import Phaser from 'phaser';

import type { ConversationMessage, NpcState } from '@shared/types/game-state';
import type { NpcId } from '@shared/types/npc-action';

import { TypewriterText } from './typewriter-text';
import { validateClientMessage } from '../utils/message-validator';

// --- Layout constants ---

const PANEL_WIDTH = 520;
const PANEL_HEIGHT = 400;
const PADDING = 16;
const HISTORY_HEIGHT = 220;
const INPUT_HEIGHT = 28;
const TRUST_BAR_WIDTH = PANEL_WIDTH - PADDING * 2;
const TRUST_BAR_HEIGHT = 14;
const TRUST_ANIM_DURATION = 500;
const SCROLL_STEP = 30;
const DEPTH = 2000;

export class DialogPanel extends Phaser.GameObjects.Container {
  private bg!: Phaser.GameObjects.Rectangle;
  private closeBtn!: Phaser.GameObjects.Text;
  private titleText!: Phaser.GameObjects.Text;

  // History area
  private historyContainer!: Phaser.GameObjects.Container;
  private historyMask!: Phaser.GameObjects.Graphics;
  private historyTexts: Phaser.GameObjects.Text[] = [];
  private historyScrollY = 0;
  private historyContentHeight = 0;

  // Trust bar
  private trustBg!: Phaser.GameObjects.Graphics;
  private trustFill!: Phaser.GameObjects.Graphics;
  private trustLabel!: Phaser.GameObjects.Text;
  private currentTrustDisplay = 50;

  // Input area
  private inputBg!: Phaser.GameObjects.Rectangle;
  private inputText!: Phaser.GameObjects.Text;
  private charCounter!: Phaser.GameObjects.Text;
  private sendBtn!: Phaser.GameObjects.Text;
  private thinkingBadge!: Phaser.GameObjects.Text;

  // Typewriter for last NPC response
  private typewriter!: TypewriterText;

  // State
  private isOpen = false;
  private isThinking = false;
  private currentNpcId: NpcId | null = null;
  private inputBuffer = '';
  private escapeKey!: Phaser.Input.Keyboard.Key;

  /** Callback invoked when the player sends a message. Set by the consumer. */
  onSend: ((message: string) => void) | null = null;

  constructor(scene: Phaser.Scene) {
    super(scene, 0, 0);
    scene.add.existing(this);
    this.setDepth(DEPTH);
    this.setVisible(false);
    this.setScrollFactor(0);

    this.createUI();
    this.setupKeyboard();
  }

  // --- Public API ---

  /**
   * Open the dialog panel for the given NPC.
   * Emits `dialog-panel:opened` so the scene can disable player movement.
   */
  open(npcId: NpcId, npcState: NpcState, history: ConversationMessage[]): void {
    if (this.isOpen) return;

    this.isOpen = true;
    this.currentNpcId = npcId;
    this.inputBuffer = '';
    this.isThinking = false;
    this.setVisible(true);

    this.centerOnCamera();
    this.renderTitle(npcId);
    this.renderHistory(history);
    this.renderTrustBar(npcState.trust, false);
    this.updateInputDisplay();
    this.thinkingBadge.setVisible(false);
    this.enableInput();

    this.scene.events.emit('dialog-panel:opened', npcId);
  }

  /** Close the dialog and emit `dialog-panel:closed`. */
  close(): void {
    if (!this.isOpen) return;

    this.isOpen = false;
    this.setVisible(false);
    this.clearHistory();
    this.currentNpcId = null;

    this.scene.events.emit('dialog-panel:closed');
  }

  /**
   * Append a new player message to the visible history.
   * Called by the scene after successful send.
   */
  appendPlayerMessage(text: string): void {
    this.addHistoryLine(`Tú: ${text}`, '#aaddff');
    this.scrollToBottom();
  }

  /**
   * Show the NPC response with a typewriter effect on the last message.
   * Updates the trust bar with animation.
   */
  showNpcResponse(dialogue: string, newTrust: number): void {
    this.addHistoryLine(`NPC: ${dialogue}`, '#ffddaa');
    this.scrollToBottom();
    this.animateTrustBar(newTrust);
    this.setThinking(false);
  }

  /** Toggle the "AI THINKING..." state, disabling or re-enabling input. */
  setThinking(thinking: boolean): void {
    this.isThinking = thinking;
    this.thinkingBadge.setVisible(thinking);
    if (thinking) {
      this.disableInput();
    } else {
      this.enableInput();
    }
  }

  /** Update the trust bar to a new value with animation. */
  animateTrustBar(newTrust: number): void {
    this.renderTrustBar(newTrust, true);
  }

  // --- UI Construction ---

  private createUI(): void {
    const cx = 0;
    const cy = 0;

    // Background panel
    this.bg = this.scene.add.rectangle(
      cx, cy, PANEL_WIDTH, PANEL_HEIGHT, 0x1a1a2e, 0.95,
    );
    this.bg.setStrokeStyle(2, 0x4a4a6a);
    this.add(this.bg);

    const left = cx - PANEL_WIDTH / 2 + PADDING;
    const top = cy - PANEL_HEIGHT / 2 + PADDING;

    // Title
    this.titleText = this.scene.add.text(left, top, '', {
      fontFamily: 'monospace',
      fontSize: '14px',
      color: '#ffffff',
    });
    this.add(this.titleText);

    // Close button
    this.closeBtn = this.scene.add.text(
      cx + PANEL_WIDTH / 2 - PADDING - 16, top, '✕', {
        fontFamily: 'monospace',
        fontSize: '16px',
        color: '#ff6666',
      },
    );
    this.closeBtn.setInteractive({ useHandCursor: true });
    this.closeBtn.on(Phaser.Input.Events.POINTER_DOWN, () => this.close());
    this.add(this.closeBtn);

    // History area (masked container for scrolling)
    const historyTop = top + 24;
    this.historyContainer = this.scene.add.container(left, historyTop);
    this.add(this.historyContainer);

    // Create a shape mask for the history area
    this.historyMask = this.scene.add.graphics();
    this.historyMask.setVisible(false);
    this.add(this.historyMask);

    // Trust bar background
    const trustY = top + 24 + HISTORY_HEIGHT + 8;
    this.trustBg = this.scene.add.graphics();
    this.trustBg.fillStyle(0x333333, 1);
    this.trustBg.fillRect(left, trustY, TRUST_BAR_WIDTH, TRUST_BAR_HEIGHT);
    this.add(this.trustBg);

    // Trust bar fill
    this.trustFill = this.scene.add.graphics();
    this.add(this.trustFill);

    // Trust label
    this.trustLabel = this.scene.add.text(
      left + TRUST_BAR_WIDTH + 4, trustY - 1, '50', {
        fontFamily: 'monospace',
        fontSize: '12px',
        color: '#ffffff',
      },
    );
    this.add(this.trustLabel);

    // Input area
    const inputY = trustY + TRUST_BAR_HEIGHT + 12;
    this.inputBg = this.scene.add.rectangle(
      cx, inputY + INPUT_HEIGHT / 2,
      PANEL_WIDTH - PADDING * 2 - 80, INPUT_HEIGHT, 0x222244, 1,
    );
    this.inputBg.setStrokeStyle(1, 0x6666aa);
    this.add(this.inputBg);

    this.inputText = this.scene.add.text(
      left + 4, inputY + 4, '', {
        fontFamily: 'monospace',
        fontSize: '12px',
        color: '#ffffff',
        wordWrap: { width: PANEL_WIDTH - PADDING * 2 - 100 },
      },
    );
    this.add(this.inputText);

    // Character counter
    this.charCounter = this.scene.add.text(
      left, inputY + INPUT_HEIGHT + 4, '0/280', {
        fontFamily: 'monospace',
        fontSize: '10px',
        color: '#888888',
      },
    );
    this.add(this.charCounter);

    // Send button
    const sendX = cx + PANEL_WIDTH / 2 - PADDING - 50;
    this.sendBtn = this.scene.add.text(
      sendX, inputY + 2, 'Enviar', {
        fontFamily: 'monospace',
        fontSize: '13px',
        color: '#00ff88',
        backgroundColor: '#2a2a4a',
        padding: { x: 8, y: 4 },
      },
    );
    this.sendBtn.setInteractive({ useHandCursor: true });
    this.sendBtn.on(Phaser.Input.Events.POINTER_DOWN, () => this.handleSend());
    this.add(this.sendBtn);

    // AI Thinking badge
    this.thinkingBadge = this.scene.add.text(
      cx, inputY - 16, 'AI THINKING...', {
        fontFamily: 'monospace',
        fontSize: '11px',
        color: '#ffcc00',
        backgroundColor: '#000000cc',
        padding: { x: 6, y: 2 },
      },
    );
    this.thinkingBadge.setOrigin(0.5, 0.5);
    this.thinkingBadge.setVisible(false);
    this.add(this.thinkingBadge);

    // Typewriter (hidden, used internally for the last NPC reply)
    this.typewriter = new TypewriterText(this.scene, left, 0, {
      fontFamily: 'monospace',
      fontSize: '11px',
      color: '#ffddaa',
      wordWrap: { width: PANEL_WIDTH - PADDING * 2 - 10 },
    });
    this.typewriter.setVisible(false);
  }

  private setupKeyboard(): void {
    if (!this.scene.input.keyboard) return;

    this.escapeKey = this.scene.input.keyboard.addKey(
      Phaser.Input.Keyboard.KeyCodes.ESC,
    );

    this.scene.input.keyboard.on('keydown', (event: KeyboardEvent) => {
      if (!this.isOpen) return;

      if (event.key === 'Escape') {
        this.close();
        return;
      }

      if (this.isThinking) return;

      if (event.key === 'Enter') {
        this.handleSend();
        return;
      }

      if (event.key === 'Backspace') {
        this.inputBuffer = this.inputBuffer.slice(0, -1);
        this.updateInputDisplay();
        return;
      }

      // Accept printable characters up to 280
      if (event.key.length === 1 && this.inputBuffer.length < 280) {
        this.inputBuffer += event.key;
        this.updateInputDisplay();
      }
    });

    // Scroll history with mouse wheel
    this.scene.input.on('wheel', (
      _pointer: Phaser.Input.Pointer,
      _gameObjects: Phaser.GameObjects.GameObject[],
      _deltaX: number,
      deltaY: number,
    ) => {
      if (!this.isOpen) return;
      this.scrollHistory(deltaY > 0 ? SCROLL_STEP : -SCROLL_STEP);
    });
  }

  // --- History management ---

  private renderHistory(messages: ConversationMessage[]): void {
    this.clearHistory();

    for (const msg of messages) {
      const prefix = msg.role === 'player' ? 'Tú' : 'NPC';
      const color = msg.role === 'player' ? '#aaddff' : '#ffddaa';
      this.addHistoryLine(`${prefix}: ${msg.text}`, color);
    }

    this.scrollToBottom();
  }

  private addHistoryLine(text: string, color: string): void {
    const y = this.historyContentHeight;
    const lineText = this.scene.add.text(0, y, text, {
      fontFamily: 'monospace',
      fontSize: '11px',
      color,
      wordWrap: { width: PANEL_WIDTH - PADDING * 2 - 10 },
    });

    this.historyContainer.add(lineText);
    this.historyTexts.push(lineText);
    this.historyContentHeight += lineText.height + 4;
  }

  private clearHistory(): void {
    for (const t of this.historyTexts) {
      t.destroy();
    }
    this.historyTexts = [];
    this.historyContentHeight = 0;
    this.historyScrollY = 0;
    this.historyContainer.y = this.getHistoryTop();
  }

  private scrollHistory(delta: number): void {
    const maxScroll = Math.max(0, this.historyContentHeight - HISTORY_HEIGHT);
    this.historyScrollY = Phaser.Math.Clamp(
      this.historyScrollY + delta, 0, maxScroll,
    );
    // Move container up by scrollY amount relative to its base position
    this.historyContainer.y = this.getHistoryTop() - this.historyScrollY;
    this.updateHistoryMask();
  }

  private scrollToBottom(): void {
    const maxScroll = Math.max(0, this.historyContentHeight - HISTORY_HEIGHT);
    this.historyScrollY = maxScroll;
    this.historyContainer.y = this.getHistoryTop() - this.historyScrollY;
    this.updateHistoryMask();
  }

  private getHistoryTop(): number {
    return -PANEL_HEIGHT / 2 + PADDING + 24;
  }

  private updateHistoryMask(): void {
    const cam = this.scene.cameras.main;
    const panelWorldX = cam.centerX + this.x;
    const panelWorldY = cam.centerY + this.y;

    const maskX = panelWorldX - PANEL_WIDTH / 2 + PADDING;
    const maskY = panelWorldY - PANEL_HEIGHT / 2 + PADDING + 24;

    this.historyMask.clear();
    this.historyMask.fillStyle(0xffffff);
    this.historyMask.fillRect(maskX, maskY, PANEL_WIDTH - PADDING * 2, HISTORY_HEIGHT);

    const mask = this.historyMask.createGeometryMask();
    this.historyContainer.setMask(mask);
  }

  // --- Trust bar ---

  private renderTrustBar(trust: number, animate: boolean): void {
    const left = -PANEL_WIDTH / 2 + PADDING;
    const trustY = -PANEL_HEIGHT / 2 + PADDING + 24 + HISTORY_HEIGHT + 8;
    const prevTrust = this.currentTrustDisplay;

    if (!animate) {
      this.currentTrustDisplay = trust;
      this.drawTrustFill(left, trustY, trust, 0x44aa44);
      this.trustLabel.setText(`${trust}`);
      return;
    }

    // Determine color: green on increase, red on decrease
    const color = trust > prevTrust ? 0x44ff44 : 0xff4444;
    const targetTrust = trust;

    // Animate with a tween on a proxy object
    const proxy = { value: prevTrust };
    this.scene.tweens.add({
      targets: proxy,
      value: targetTrust,
      duration: TRUST_ANIM_DURATION,
      ease: 'Power2',
      onUpdate: () => {
        const current = Math.round(proxy.value);
        this.currentTrustDisplay = current;
        this.drawTrustFill(left, trustY, current, color);
        this.trustLabel.setText(`${current}`);
      },
      onComplete: () => {
        this.currentTrustDisplay = targetTrust;
        // Reset to neutral green after animation
        this.drawTrustFill(left, trustY, targetTrust, 0x44aa44);
        this.trustLabel.setText(`${targetTrust}`);
      },
    });
  }

  private drawTrustFill(x: number, y: number, trust: number, color: number): void {
    this.trustFill.clear();
    this.trustFill.fillStyle(color, 1);
    const width = (trust / 100) * TRUST_BAR_WIDTH;
    this.trustFill.fillRect(x, y, width, TRUST_BAR_HEIGHT);
  }

  // --- Input handling ---

  private handleSend(): void {
    if (this.isThinking) return;

    const validation = validateClientMessage(this.inputBuffer);
    if (!validation.valid) return;

    const message = validation.trimmed;
    this.inputBuffer = '';
    this.updateInputDisplay();

    if (this.onSend) {
      this.onSend(message);
    }
  }

  private updateInputDisplay(): void {
    const displayText = this.inputBuffer.length > 40
      ? `...${this.inputBuffer.slice(-37)}`
      : this.inputBuffer;
    this.inputText.setText(displayText);

    const validation = validateClientMessage(this.inputBuffer);
    this.charCounter.setText(`${validation.charCount}/280`);

    // Visual feedback for character limit
    if (validation.charCount >= 260) {
      this.charCounter.setColor('#ff6666');
    } else {
      this.charCounter.setColor('#888888');
    }
  }

  private enableInput(): void {
    this.inputBg.setAlpha(1);
    this.sendBtn.setAlpha(1);
    this.sendBtn.setInteractive({ useHandCursor: true });
  }

  private disableInput(): void {
    this.inputBg.setAlpha(0.5);
    this.sendBtn.setAlpha(0.5);
    this.sendBtn.disableInteractive();
  }

  // --- Helpers ---

  private centerOnCamera(): void {
    const cam = this.scene.cameras.main;
    this.setPosition(cam.centerX, cam.centerY);
    this.updateHistoryMask();
  }

  private renderTitle(npcId: NpcId): void {
    const names: Record<NpcId, string> = {
      marin: 'Comerciante Marin',
      aldor: 'Guardia Aldor',
      kaelen: 'Sabio Kaelen',
    };
    this.titleText.setText(names[npcId] ?? npcId);
  }

  override destroy(fromScene?: boolean): void {
    this.typewriter.destroy();
    this.historyMask.destroy();
    super.destroy(fromScene);
  }
}
