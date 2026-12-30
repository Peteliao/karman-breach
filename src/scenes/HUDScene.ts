import Phaser from 'phaser';
import { DEPTH, EVENTS, FONT, GAME_HEIGHT, GAME_WIDTH, MONO, WEAPON_COLORS, clamp } from '../constants';
import { WEAPONS, MAX_WEAPON_LEVEL } from '../config/weapons';
import { PERK_TIER_COLOR } from '../config/perks';
import type { GameScene } from './GameScene';
import type {
  ActChoicePayload,
  BannerPayload,
  BossWarningPayload,
  HudState,
  PerkChoicePayload,
  RadioBannerPayload,
  ResultData,
  RevivePromptPayload,
  ToastPayload,
} from '../uiTypes';
import { audio } from '../systems/AudioManager';
import { aiDirector, type DirectorDebugState } from '../systems/AIDirector';
import type { PerkChoice } from '../systems/PerkSystem';

const HUD_DEPTH = { panel: 10, content: 12, button: 14, banner: 30, warning: 35, toast: 40, overlay: 60, result: 70 } as const;

export class HUDScene extends Phaser.Scene {
  private gs!: GameScene;
  private bound: { event: string; fn: (...args: any[]) => void }[] = [];
  private keyHandlers: { event: string; fn: () => void }[] = [];
  private state: HudState | null = null;
  private pauseShown = false;
  private resultShown = false;

  private scoreText!: Phaser.GameObjects.Text;
  private comboText!: Phaser.GameObjects.Text;
  private grazeText!: Phaser.GameObjects.Text;
  private stageLabelText!: Phaser.GameObjects.Text;
  private stageNameText!: Phaser.GameObjects.Text;
  private stageSubText!: Phaser.GameObjects.Text;
  private timeText!: Phaser.GameObjects.Text;
  private actLabelText!: Phaser.GameObjects.Text;
  private phaseLabelText!: Phaser.GameObjects.Text;
  private perkText!: Phaser.GameObjects.Text;
  private phaseFill!: Phaser.GameObjects.Rectangle;
  private progressFill!: Phaser.GameObjects.Rectangle;
  private progressDot!: Phaser.GameObjects.Image;

  private bossContainer!: Phaser.GameObjects.Container;
  private bossNameText!: Phaser.GameObjects.Text;
  private bossTitleText!: Phaser.GameObjects.Text;
  private bossPhaseText!: Phaser.GameObjects.Text;
  private bossBarFill!: Phaser.GameObjects.Rectangle;
  private bossBarMaskFx!: Phaser.GameObjects.Graphics;

  private miniBossContainer!: Phaser.GameObjects.Container;
  private miniBossNameText!: Phaser.GameObjects.Text;
  private miniBossTitleText!: Phaser.GameObjects.Text;
  private miniBossPhaseText!: Phaser.GameObjects.Text;
  private miniBossBarFill!: Phaser.GameObjects.Rectangle;

  private modalContainer: Phaser.GameObjects.Container | null = null;
  private modalKind: '' | 'perk' | 'act' | 'revive' = '';
  private perkPayload: PerkChoicePayload | null = null;
  private actPayload: ActChoicePayload | null = null;
  private revivePayload: RevivePromptPayload | null = null;

  private livesIcons: Phaser.GameObjects.Image[] = [];
  private weaponBadge!: Phaser.GameObjects.Rectangle;
  private weaponText!: Phaser.GameObjects.Text;
  private awakenText!: Phaser.GameObjects.Text;
  private weaponPips: Phaser.GameObjects.Rectangle[] = [];
  private boostText!: Phaser.GameObjects.Text;
  private bombChargeFill!: Phaser.GameObjects.Rectangle;
  private bombChargeText!: Phaser.GameObjects.Text;
  private bombCountText!: Phaser.GameObjects.Text;
  private bombButtonCircle!: Phaser.GameObjects.Arc;
  private bombButtonRing!: Phaser.GameObjects.Arc;
  private aiAutoCircle!: Phaser.GameObjects.Arc;
  private aiAutoGfx!: Phaser.GameObjects.Graphics;
  private aiAutoLabel!: Phaser.GameObjects.Text;
  private aiAutoStatus!: Phaser.GameObjects.Text;
  private aiAutoHint!: Phaser.GameObjects.Text;

  private muteButtonText!: Phaser.GameObjects.Text;
  private muteSlash!: Phaser.GameObjects.Graphics;

  private bannerContainer!: Phaser.GameObjects.Container;
  private bannerBg!: Phaser.GameObjects.Graphics;
  private bannerTitle!: Phaser.GameObjects.Text;
  private bannerSub!: Phaser.GameObjects.Text;
  private bannerSub2!: Phaser.GameObjects.Text;
  private bannerTip!: Phaser.GameObjects.Text;
  private bannerHideTimer: Phaser.Time.TimerEvent | null = null;
  private bannerShowTween: Phaser.Tweens.Tween | null = null;
  private bannerHideTween: Phaser.Tweens.Tween | null = null;
  private bannerHeight = 160;

  private toastContainer!: Phaser.GameObjects.Container;
  private toastBg!: Phaser.GameObjects.Graphics;
  private toastText!: Phaser.GameObjects.Text;
  private toastHideTimer: Phaser.Time.TimerEvent | null = null;
  private toastTween: Phaser.Tweens.Tween | null = null;

  private warningContainer!: Phaser.GameObjects.Container;
  private warningText!: Phaser.GameObjects.Text;
  private warningName!: Phaser.GameObjects.Text;
  private warningSub!: Phaser.GameObjects.Text;
  private warningIndex!: Phaser.GameObjects.Text;
  private warningHideTimer: Phaser.Time.TimerEvent | null = null;
  private warningTweens: Phaser.Tweens.Tween[] = [];

  private pauseContainer: Phaser.GameObjects.Container | null = null;
  private pauseMuteLabel: Phaser.GameObjects.Text | null = null;
  private resultContainer: Phaser.GameObjects.Container | null = null;

  private aiPhaseText!: Phaser.GameObjects.Text;
  private aiDebugContainer: Phaser.GameObjects.Container | null = null;
  private aiDebugHead: Phaser.GameObjects.Text | null = null;
  private aiDebugText: Phaser.GameObjects.Text | null = null;
  private aiDebugBars: Phaser.GameObjects.Graphics | null = null;
  private aiDebugPausedText: Phaser.GameObjects.Text | null = null;
  private aiDebugVisible = false;
  private aiDebugTimer: Phaser.Time.TimerEvent | null = null;

  private lootStatusText!: Phaser.GameObjects.Text;
  private lootStatusBars!: Phaser.GameObjects.Graphics;
  private radioContainer: Phaser.GameObjects.Container | null = null;
  private radioCallsign!: Phaser.GameObjects.Text;
  private radioDetail!: Phaser.GameObjects.Text;
  private radioBg!: Phaser.GameObjects.Graphics;
  private radioHideTimer: Phaser.Time.TimerEvent | null = null;

  constructor() {
    super({ key: 'HUDScene' });
  }

  create(): void {
    this.gs = this.scene.get('GameScene') as GameScene;
    this.pauseShown = false;
    this.resultShown = false;
    this.pauseContainer = null;
    this.pauseMuteLabel = null;
    this.resultContainer = null;
    this.modalContainer = null;
    this.modalKind = '';
    this.perkPayload = null;
    this.actPayload = null;
    this.revivePayload = null;
    this.state = null;
    this.livesIcons = [];
    this.weaponPips = [];
    this.bound = [];
    this.keyHandlers = [];

    this.buildTopHud();
    this.buildBossBar();
    this.buildMiniBossBar();
    this.buildBottomHud();
    this.buildBanner();
    this.buildToast();
    this.buildWarning();
    this.buildLootStatus();
    this.buildRadioBanner();
    this.buildAiDebug();

    this.bindEvents();
    this.bindKeys();

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.handleShutdown, this);

    this.time.delayedCall(0, () => {
      if (this.gs && this.gs.scene && this.gs.forceHudRefresh) this.gs.forceHudRefresh();
    });
  }

  update(time: number): void {
    this.drawAiAutoRing(time);
  }

  private drawAiAutoRing(time: number): void {
    const g = this.aiAutoGfx;
    if (!g) return;
    g.clear();
    const loot = this.state?.loot;
    if (!loot) return;
    const ax = 392;
    const ay = 918;
    const r = 28.5;
    g.lineStyle(2.2, 0x142238, 0.95);
    g.strokeCircle(ax, ay, r);
    if (loot.autopilotActive) {
      const frac = clamp(loot.autopilotSec / Math.max(0.1, loot.autopilotMaxSec), 0, 1);
      g.lineStyle(3, loot.autopilotManual ? 0xffc857 : 0x56f7ff, 0.95);
      g.beginPath();
      g.arc(ax, ay, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac, false);
      g.strokePath();
    } else if (loot.autopilotSlot) {
      const pulse = 0.65 + 0.35 * Math.sin(time * 0.006);
      g.lineStyle(2.6, 0x5cff9d, pulse);
      g.strokeCircle(ax, ay, r);
    } else {
      g.lineStyle(1.5, 0x3a4a60, 0.6);
      g.strokeCircle(ax, ay, r);
    }
  }

  /* ================================================================ */
  /*  Building blocks                                                 */
  /* ================================================================ */

  private text(
    x: number,
    y: number,
    content: string,
    size: number,
    color: string,
    opts: {
      bold?: boolean;
      mono?: boolean;
      origin?: [number, number];
      stroke?: string;
      strokeThickness?: number;
      letterSpacing?: number;
      lineSpacing?: number;
      align?: string;
      wrapWidth?: number;
    } = {},
  ): Phaser.GameObjects.Text {
    const t = this.add.text(x, y, content, {
      fontFamily: opts.mono ? MONO : FONT,
      fontSize: `${size}px`,
      fontStyle: opts.bold ? 'bold' : 'normal',
      color,
      align: opts.align ?? 'left',
      stroke: opts.stroke,
      strokeThickness: opts.strokeThickness ?? 0,
      wordWrap: opts.wrapWidth ? { width: opts.wrapWidth, useAdvancedWrap: true } : undefined,
    });
    t.setOrigin(opts.origin?.[0] ?? 0, opts.origin?.[1] ?? 0);
    if (opts.letterSpacing !== undefined) t.setLetterSpacing(opts.letterSpacing);
    if (opts.lineSpacing !== undefined) t.setLineSpacing(opts.lineSpacing);
    return t;
  }

  private setText(t: Phaser.GameObjects.Text, value: string): void {
    if (t.text !== value) t.setText(value);
  }

  private buildTopHud(): void {
    // top translucent panel
    this.add.rectangle(0, 0, GAME_WIDTH, 112, 0x050814, 0.58).setOrigin(0, 0).setDepth(HUD_DEPTH.panel);
    const g = this.add.graphics().setDepth(HUD_DEPTH.panel + 1);
    g.fillStyle(0x5fe8ff, 0.35);
    g.fillRect(18, 9, 3, 20);
    g.fillStyle(0x5fe8ff, 0.18);
    g.fillRect(0, 112, GAME_WIDTH, 1);

    this.text(28, 7, 'SCORE', 9, '#7d9bbd', { bold: true, letterSpacing: 2 }).setDepth(HUD_DEPTH.content);
    this.scoreText = this.text(18, 19, '0', 28, '#f2fbff', {
      bold: true, mono: true, stroke: '#050814', strokeThickness: 4,
    }).setDepth(HUD_DEPTH.content);

    this.comboText = this.text(18, 51, 'COMBO 0', 13, '#8aa2bd', { bold: true, mono: true }).setDepth(HUD_DEPTH.content);
    this.grazeText = this.text(18, 69, '擦弹 GRAZE 0', 10, '#8fe8ff', { bold: false }).setDepth(HUD_DEPTH.content);
    this.perkText = this.text(270, 72, '强化卡 ×0', 10, '#ffd76a', {
      bold: true, origin: [0.5, 0], letterSpacing: 0.5,
    }).setDepth(HUD_DEPTH.content);

    this.stageLabelText = this.text(522, 7, 'STAGE 01 / 08', 11, '#5fe8ff', {
      bold: true, origin: [1, 0], letterSpacing: 1,
    }).setDepth(HUD_DEPTH.content);
    this.stageNameText = this.text(522, 23, '烈日荒漠前线', 15, '#ffffff', {
      bold: true, origin: [1, 0],
    }).setDepth(HUD_DEPTH.content);
    this.stageSubText = this.text(522, 43, 'DESERT OUTPOST', 8, '#8aa2bd', {
      origin: [1, 0], letterSpacing: 1,
    }).setDepth(HUD_DEPTH.content);

    this.aiPhaseText = this.text(270, 6, 'AI: BUILD_UP', 8, '#7d9bbd', {
      mono: true, bold: true, origin: [0.5, 0], letterSpacing: 0.5,
    }).setDepth(HUD_DEPTH.content);
    this.actLabelText = this.text(270, 17, 'ACT 1 / 5', 16, '#5fe8ff', {
      bold: true, mono: true, origin: [0.5, 0], stroke: '#050814', strokeThickness: 3, letterSpacing: 0.5,
    }).setDepth(HUD_DEPTH.content);
    this.phaseLabelText = this.text(270, 40, '幕段 侦察铺垫 · 00:00 / 03:00', 9, '#9fc4e8', {
      mono: true, bold: true, origin: [0.5, 0], letterSpacing: 0.3,
    }).setDepth(HUD_DEPTH.content);
    this.timeText = this.text(270, 55, '本关 00:00 / 15:00+', 10, '#d6e4f4', {
      mono: true, bold: true, origin: [0.5, 0],
    }).setDepth(HUD_DEPTH.content);

    // Act phase progress bar (0:00 → 3:00) with beat ticks at 0:35 / 1:50 / 2:25
    this.add.rectangle(18, 88, 504, 4, 0x0c1a30, 0.95).setOrigin(0, 0.5).setDepth(HUD_DEPTH.content);
    this.phaseFill = this.add.rectangle(18, 88, 504, 4, 0x5fe8ff, 1).setOrigin(0, 0.5).setDepth(HUD_DEPTH.content + 1);
    this.phaseFill.setScale(0.0001, 1);
    const ticks = this.add.graphics().setDepth(HUD_DEPTH.content + 2);
    ticks.fillStyle(0x050814, 0.9);
    for (const frac of [35 / 180, 110 / 180, 145 / 180]) {
      ticks.fillRect(18 + 504 * frac - 1, 85, 2, 6);
    }

    // overall stage progress bar
    this.add.rectangle(18, 100, 504, 5, 0x0c1a30, 0.95).setOrigin(0, 0.5).setDepth(HUD_DEPTH.content);
    this.progressFill = this.add.rectangle(18, 100, 504, 5, 0x5fe8ff, 1).setOrigin(0, 0.5).setDepth(HUD_DEPTH.content);
    this.progressFill.setScale(0, 1);
    this.progressDot = this.add.image(18, 100, 'dot').setDepth(HUD_DEPTH.content + 2).setScale(0.5).setBlendMode(Phaser.BlendModes.ADD);

    // top-right small buttons: pause & mute
    this.add.circle(446, 75, 16, 0x0b1a30, 0.9).setStrokeStyle(1.5, 0x5fe8ff, 0.5).setDepth(HUD_DEPTH.content);
    const pauseG = this.add.graphics().setDepth(HUD_DEPTH.content + 1);
    pauseG.fillStyle(0xdff4ff, 0.95);
    pauseG.fillRoundedRect(440.5, 69, 4, 12, 1.5);
    pauseG.fillRoundedRect(447.5, 69, 4, 12, 1.5);
    const pauseHit = this.add.rectangle(446, 75, 40, 40, 0xffffff, 0.001).setDepth(HUD_DEPTH.button).setInteractive({ useHandCursor: true });
    pauseHit.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, event: Phaser.Types.Input.EventData) => {
      event.stopPropagation();
      audio.playSfx('click');
      this.togglePause(false);
    });

    this.add.circle(484, 75, 16, 0x0b1a30, 0.9).setStrokeStyle(1.5, 0x5fe8ff, 0.5).setDepth(HUD_DEPTH.content);
    this.muteButtonText = this.text(484, 74, '♪', 19, '#dff4ff', { bold: true, origin: [0.5, 0.5] }).setDepth(HUD_DEPTH.content + 1);
    this.muteSlash = this.add.graphics().setDepth(HUD_DEPTH.content + 2);
    const muteHit = this.add.rectangle(484, 75, 40, 40, 0xffffff, 0.001).setDepth(HUD_DEPTH.button).setInteractive({ useHandCursor: true });
    muteHit.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, event: Phaser.Types.Input.EventData) => {
      event.stopPropagation();
      this.toggleMute();
    });
    this.refreshMuteVisual();
  }

  private refreshMuteVisual(): void {
    if (!this.muteButtonText) return;
    const muted = audio.muted;
    this.muteButtonText.setColor(muted ? '#74879f' : '#dff4ff');
    this.muteSlash.clear();
    if (muted) {
      this.muteSlash.lineStyle(2.2, 0xff5a6a, 0.95);
      this.muteSlash.beginPath();
      this.muteSlash.moveTo(477, 84);
      this.muteSlash.lineTo(491, 66);
      this.muteSlash.strokePath();
    }
  }

  private toggleMute(): void {
    const muted = audio.toggleMuted();
    this.refreshMuteVisual();
    if (this.pauseMuteLabel) {
      this.pauseMuteLabel.setText(muted ? '音效：已静音（点击恢复）' : '音效：开启（点击静音）');
    }
    if (!muted) audio.playSfx('click');
  }

  private buildBossBar(): void {
    const c = this.add.container(0, 0).setDepth(HUD_DEPTH.content + 3).setVisible(false);
    const g = this.add.graphics();
    g.fillStyle(0x080b1c, 0.82);
    g.fillRoundedRect(18, 117, 504, 42, 10);
    g.lineStyle(1.4, 0xff5a6e, 0.55);
    g.strokeRoundedRect(18, 117, 504, 42, 10);
    c.add(g);

    this.bossNameText = this.text(30, 121, '', 14, '#ffe9ec', { bold: true }).setDepth(0);
    this.bossTitleText = this.text(30, 140, '', 8, '#9a7f8a', { letterSpacing: 1 }).setDepth(0);
    this.bossPhaseText = this.text(510, 121, 'PHASE 1 / 2', 10, '#ffc857', { bold: true, origin: [1, 0], mono: true }).setDepth(0);
    c.add([this.bossNameText, this.bossTitleText, this.bossPhaseText]);

    // bar background
    const barBg = this.add.rectangle(30, 150, 480, 7, 0x1a0c16, 0.95).setOrigin(0, 0.5);
    c.add(barBg);
    this.bossBarFill = this.add.rectangle(30, 150, 480, 7, 0xff5a6e, 1).setOrigin(0, 0.5);
    c.add(this.bossBarFill);
    // little highlight for gradient feel
    const shine = this.add.rectangle(30, 148.3, 480, 1.6, 0xffffff, 0.18).setOrigin(0, 0.5);
    c.add(shine);
    this.bossBarMaskFx = this.add.graphics();
    c.add(this.bossBarMaskFx);
    this.bossContainer = c;
  }

  private buildMiniBossBar(): void {
    const c = this.add.container(0, 0).setDepth(HUD_DEPTH.content + 4).setVisible(false);
    const g = this.add.graphics();
    g.fillStyle(0x0e0a14, 0.86);
    g.fillRoundedRect(18, 117, 504, 42, 10);
    g.lineStyle(1.5, 0xffc857, 0.7);
    g.strokeRoundedRect(18, 117, 504, 42, 10);
    g.fillStyle(0xffc857, 0.14);
    g.fillRoundedRect(18, 117, 504, 14, 6);
    c.add(g);

    this.miniBossNameText = this.text(30, 121, '', 14, '#fff3d6', { bold: true }).setDepth(0);
    this.miniBossTitleText = this.text(30, 140, '', 8, '#b9a37a', { letterSpacing: 1 }).setDepth(0);
    this.miniBossPhaseText = this.text(510, 121, 'MINI-BOSS', 9, '#ffd76a', { bold: true, origin: [1, 0], mono: true }).setDepth(0);
    c.add([this.miniBossNameText, this.miniBossTitleText, this.miniBossPhaseText]);

    const barBg = this.add.rectangle(30, 150, 480, 7, 0x1c1408, 0.95).setOrigin(0, 0.5);
    c.add(barBg);
    this.miniBossBarFill = this.add.rectangle(30, 150, 480, 7, 0xffc857, 1).setOrigin(0, 0.5);
    c.add(this.miniBossBarFill);
    const shine = this.add.rectangle(30, 148.3, 480, 1.6, 0xffffff, 0.2).setOrigin(0, 0.5);
    c.add(shine);
    const tick = this.add.rectangle(270, 150, 2, 9, 0x050814, 0.85);
    c.add(tick);
    this.miniBossContainer = c;
  }

  private buildBottomHud(): void {
    this.add.rectangle(0, 876, GAME_WIDTH, 84, 0x050814, 0.64).setOrigin(0, 0).setDepth(HUD_DEPTH.panel);
    const g = this.add.graphics().setDepth(HUD_DEPTH.panel + 1);
    g.fillStyle(0x5fe8ff, 0.16);
    g.fillRect(0, 876, GAME_WIDTH, 1);

    // lives
    this.text(18, 892, '机体', 10, '#7d9bbd', { origin: [0, 0.5], bold: true }).setDepth(HUD_DEPTH.content);
    for (let i = 0; i < 5; i++) {
      const icon = this.add.image(66 + i * 25, 892, 'hud_ship').setScale(0.72).setDepth(HUD_DEPTH.content);
      icon.setVisible(i < 3);
      this.livesIcons.push(icon);
    }

    // weapon row
    this.weaponBadge = this.add.rectangle(26, 915, 10, 10, 0xff6a3d, 1).setAngle(45).setDepth(HUD_DEPTH.content);
    this.weaponText = this.text(40, 915, '烈焰散弹 Lv.1', 13, '#ff8a5c', {
      bold: true, origin: [0, 0.5], stroke: '#050814', strokeThickness: 3,
    }).setDepth(HUD_DEPTH.content);
    for (let i = 0; i < MAX_WEAPON_LEVEL; i++) {
      const pip = this.add.rectangle(162 + i * 13, 915, 9, 5, 0x243550, 1).setOrigin(0, 0.5).setDepth(HUD_DEPTH.content);
      this.weaponPips.push(pip);
    }
    this.awakenText = this.text(240, 915, '', 10, '#ffd76a', {
      bold: true, mono: true, origin: [0, 0.5], stroke: '#050814', strokeThickness: 3,
    }).setDepth(HUD_DEPTH.content).setVisible(false);
    this.boostText = this.text(326, 915, 'OVERDRIVE', 9, '#7ef5ff', {
      bold: true, mono: true, origin: [0, 0.5], letterSpacing: 0.5,
    }).setDepth(HUD_DEPTH.content).setVisible(false);

    // bomb charge row
    this.add.rectangle(40, 935, 150, 5, 0x12223c, 1).setOrigin(0, 0.5).setDepth(HUD_DEPTH.content);
    this.bombChargeFill = this.add.rectangle(40, 935, 150, 5, 0x5fe8ff, 1).setOrigin(0, 0.5).setDepth(HUD_DEPTH.content);
    this.bombChargeFill.setScale(0, 1);
    this.bombChargeText = this.text(198, 935, '炸弹充能 0%', 10, '#8aa2bd', {
      origin: [0, 0.5],
    }).setDepth(HUD_DEPTH.content);

    // BOMB button
    const bx = 474;
    const by = 914;
    this.bombButtonCircle = this.add.circle(bx, by, 35, 0x081a34, 0.94).setStrokeStyle(2.5, 0x5fe8ff, 0.85).setDepth(HUD_DEPTH.content);
    this.bombButtonRing = this.add.circle(bx, by, 29, 0x000000, 0).setStrokeStyle(1, 0x5fe8ff, 0.32).setDepth(HUD_DEPTH.content);
    this.text(bx, by - 23, 'BOMB', 9, '#7dbbd0', { bold: true, mono: true, origin: [0.5, 0.5], letterSpacing: 1 }).setDepth(HUD_DEPTH.content + 1);
    this.bombCountText = this.text(bx, by + 3, '×3', 23, '#f2fbff', {
      bold: true, mono: true, origin: [0.5, 0.5], stroke: '#04101f', strokeThickness: 3,
    }).setDepth(HUD_DEPTH.content + 1);
    const bombHit = this.add.circle(bx, by, 41, 0xffffff, 0.001).setDepth(HUD_DEPTH.button).setInteractive({ useHandCursor: true });
    bombHit.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, event: Phaser.Types.Input.EventData) => {
      event.stopPropagation();
      if (this.pauseShown || this.resultShown) return;
      this.gs?.tryBombFromHud();
      this.tweens.add({ targets: [this.bombButtonCircle, this.bombButtonRing], scale: 0.9, duration: 70, yoyo: true });
    });

    // Compact AI AUTO active-skill slot, tucked beside BOMB without overlapping its hit area.
    const ax = 392;
    const ay = 918;
    this.aiAutoGfx = this.add.graphics().setDepth(HUD_DEPTH.content + 1);
    this.aiAutoCircle = this.add.circle(ax, ay, 25, 0x0a1120, 0.94).setStrokeStyle(2, 0x3a4a60, 0.75).setDepth(HUD_DEPTH.content);
    this.aiAutoLabel = this.text(ax, 889, 'AI AUTO', 8, '#7dbbd0', { bold: true, mono: true, origin: [0.5, 0.5], letterSpacing: 0.5 }).setDepth(HUD_DEPTH.content + 1);
    this.aiAutoStatus = this.text(ax, ay, '空槽', 9, '#6f829b', { bold: true, origin: [0.5, 0.5] }).setDepth(HUD_DEPTH.content + 1);
    this.aiAutoHint = this.text(ax, ay + 13, '', 7, '#7dbbd0', { bold: true, mono: true, origin: [0.5, 0.5] }).setDepth(HUD_DEPTH.content + 1);
    const autoHit = this.add.circle(ax, ay, 30, 0xffffff, 0.001).setDepth(HUD_DEPTH.button).setInteractive({ useHandCursor: true });
    autoHit.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, event: Phaser.Types.Input.EventData) => {
      // Must stop propagation so clicking this HUD button never starts a player touch-drag.
      event.stopPropagation();
      if (this.pauseShown || this.resultShown) return;
      this.gs?.tryToggleAutopilotFromHud();
      this.tweens.add({ targets: [this.aiAutoCircle, this.aiAutoStatus], scale: 0.9, duration: 70, yoyo: true });
    });
  }

  private buildBanner(): void {
    const c = this.add.container(270, 252).setDepth(HUD_DEPTH.banner).setVisible(false);
    this.bannerBg = this.add.graphics();
    this.bannerTitle = this.text(0, 34, '', 42, '#5fe8ff', {
      bold: true, origin: [0.5, 0.5], stroke: '#040914', strokeThickness: 7, align: 'center',
    });
    this.bannerSub = this.text(0, 84, '', 19, '#eaf6ff', {
      bold: true, origin: [0.5, 0.5], stroke: '#040914', strokeThickness: 4, align: 'center',
    });
    this.bannerSub2 = this.text(0, 112, '', 15, '#ffd76a', {
      bold: true, origin: [0.5, 0.5], stroke: '#040914', strokeThickness: 4, mono: false, align: 'center',
    });
    this.bannerTip = this.text(0, 136, '', 12, '#b9cbe0', {
      origin: [0.5, 0], stroke: '#040914', strokeThickness: 3, align: 'center', wrapWidth: 470,
    });
    c.add([this.bannerBg, this.bannerTitle, this.bannerSub, this.bannerSub2, this.bannerTip]);
    this.bannerContainer = c;
  }

  private redrawBannerBg(colorCss: string): void {
    const color = Phaser.Display.Color.HexStringToColor(colorCss).color;
    const h = this.bannerHeight;
    const g = this.bannerBg;
    g.clear();
    g.fillStyle(0x050a18, 0.86);
    g.fillRoundedRect(-262, 0, 524, h, 16);
    g.lineStyle(1.6, color, 0.6);
    g.strokeRoundedRect(-262, 0, 524, h, 16);
    g.fillStyle(color, 0.9);
    g.fillRect(-60, 8, 120, 3);
    g.fillStyle(color, 0.25);
    g.fillRect(-40, 6, 80, 7);
  }

  private buildToast(): void {
    const c = this.add.container(270, 830).setDepth(HUD_DEPTH.toast).setVisible(false);
    this.toastBg = this.add.graphics();
    this.toastText = this.text(0, 0, '', 12, '#eaf6ff', {
      bold: true, origin: [0.5, 0.5], align: 'center', wrapWidth: 470,
    });
    c.add([this.toastBg, this.toastText]);
    this.toastContainer = c;
  }

  private buildWarning(): void {
    const c = this.add.container(270, 356).setDepth(HUD_DEPTH.warning).setVisible(false);
    const g = this.add.graphics();
    // translucent band
    g.fillStyle(0x12040a, 0.82);
    g.fillRect(-270, -78, 540, 156);
    g.fillStyle(0xff1e44, 0.12);
    g.fillRect(-270, -78, 540, 156);
    // hazard stripes top/bottom
    for (const y of [-78, 66]) {
      g.fillStyle(0x1a0308, 0.95);
      g.fillRect(-270, y, 540, 12);
      for (let x = -300; x < 280; x += 36) {
        g.fillStyle(0xff2f52, 0.9);
        g.beginPath();
        g.moveTo(x, y + 12);
        g.lineTo(x + 16, y);
        g.lineTo(x + 34, y);
        g.lineTo(x + 18, y + 12);
        g.closePath();
        g.fillPath();
      }
    }
    // side brackets
    g.lineStyle(2, 0xff4d6e, 0.65);
    g.beginPath();
    g.moveTo(-258, -60);
    g.lineTo(-258, -44);
    g.moveTo(-258, -60);
    g.lineTo(-242, -60);
    g.moveTo(258, 60);
    g.lineTo(258, 44);
    g.moveTo(258, 60);
    g.lineTo(242, 60);
    g.strokePath();
    c.add(g);

    this.warningText = this.text(0, -16, 'WARNING', 62, '#ff4d6e', {
      bold: true, mono: true, origin: [0.5, 0.5], stroke: '#25020a', strokeThickness: 8, letterSpacing: 3,
    });
    this.warningText.setShadow(0, 0, '#ff1e44', 16, true, true);
    this.warningName = this.text(0, 36, '', 22, '#fff2f4', {
      bold: true, origin: [0.5, 0.5], stroke: '#1a0308', strokeThickness: 5,
    });
    this.warningSub = this.text(0, 57, '', 9, '#ffb3bd', {
      origin: [0.5, 0.5], letterSpacing: 2, bold: true,
    });
    this.warningIndex = this.text(250, -60, '', 11, '#ffc857', {
      bold: true, mono: true, origin: [1, 0],
    });
    c.add([this.warningText, this.warningName, this.warningSub, this.warningIndex]);
    this.warningContainer = c;
  }

  /* ================================================================ */
  /*  Events                                                          */
  /* ================================================================ */

  private bind(event: string, fn: (...args: any[]) => void): void {
    this.gs.events.on(event, fn, this);
    this.bound.push({ event, fn });
  }

  private buildLootStatus(): void {
    this.lootStatusBars = this.add.graphics().setDepth(HUD_DEPTH.content + 1);
    this.lootStatusText = this.text(18, 856, '', 9, '#a9c4e2', {
      mono: true, bold: true, origin: [0, 0.5],
    }).setDepth(HUD_DEPTH.content + 2);
  }

  private buildRadioBanner(): void {
    const c = this.add.container(270, 774).setDepth(HUD_DEPTH.toast + 2).setVisible(false);
    this.radioBg = this.add.graphics();
    c.add(this.radioBg);
    this.radioCallsign = this.text(-222, -11, '', 10, '#5fe8ff', { mono: true, bold: true, letterSpacing: 1 });
    this.radioDetail = this.text(-222, 3, '', 10, '#dceeff');
    c.add([this.radioCallsign, this.radioDetail]);
    this.radioContainer = c;
  }

  private onRadioBanner = (p: RadioBannerPayload): void => {
    if (this.resultShown || !this.radioContainer) return;
    const color = Phaser.Display.Color.HexStringToColor(p.color).color;
    this.radioBg.clear();
    this.radioBg.fillStyle(0x061224, 0.92);
    this.radioBg.fillRoundedRect(-236, -20, 472, 40, 8);
    this.radioBg.fillStyle(color, 0.9);
    this.radioBg.fillRoundedRect(-236, -20, 5, 40, 2);
    this.radioBg.lineStyle(1.2, color, 0.65);
    this.radioBg.strokeRoundedRect(-236, -20, 472, 40, 8);
    this.radioBg.fillStyle(color, 0.18);
    this.radioBg.fillRect(-236, -20, 472, 14);
    this.radioCallsign.setText(`◈ RADIO // ${p.callsign}`).setColor(p.color);
    this.radioDetail.setText(p.detail);
    this.radioContainer.setVisible(true).setAlpha(1).setX(270 - 90);
    this.tweens.killTweensOf(this.radioContainer);
    this.tweens.add({ targets: this.radioContainer, x: 270, duration: 180, ease: 'Back.easeOut' });
    this.radioHideTimer?.remove(false);
    this.radioHideTimer = this.time.delayedCall(2400, () => {
      this.tweens.add({
        targets: this.radioContainer,
        alpha: 0,
        x: 270 + 60,
        duration: 260,
        onComplete: () => this.radioContainer?.setVisible(false),
      });
    });
  };

  private renderLootStatus(s: HudState): void {
    const l = s.loot;
    const parts: string[] = [];
    if (l.shield > 0) parts.push(`盾×${l.shield}`);
    if (l.missilePodLevel > 0) parts.push(`导弹舱 Lv.${l.missilePodLevel}`);
    if (l.lifeShards > 0) parts.push(`残机 ${l.lifeShards}/3`);
    if (l.medalChain > 0) parts.push(`勋章连击 ×${l.medalChain + 1} (${l.medalValue})`);
    if (l.overdriveSec > 0) parts.push(`超载 ${l.overdriveSec.toFixed(1)}s`);
    if (l.wingmanSec > 0) parts.push(`僚机 ${l.wingmanSec.toFixed(1)}s`);
    if (l.copilotSec > 0) parts.push(`副驾 ${l.copilotSec.toFixed(1)}s`);
    if (l.magnetSec > 0) parts.push(`强磁 ${l.magnetSec.toFixed(1)}s`);
    if (l.chronoSec > 0) parts.push(`子弹时间 ${l.chronoSec.toFixed(1)}s`);
    this.setText(this.lootStatusText, parts.join('  |  '));
    const g = this.lootStatusBars;
    g.clear();
    let x = 18;
    const bars: [number, number, number][] = [];
    if (l.lifeShards > 0) bars.push([l.lifeShards / 3, 0x5cff9d, 62]);
    if (l.overdriveSec > 0) bars.push([l.overdriveSec / 10, 0xffd76a, 62]);
    if (l.wingmanSec > 0) bars.push([l.wingmanSec / 16, 0x5fe8ff, 62]);
    if (l.copilotSec > 0) bars.push([l.copilotSec / Math.max(1, l.copilotMaxSec), 0x56f7ff, 62]);
    if (l.chronoSec > 0) bars.push([l.chronoSec / 3.5, 0x7ef5ff, 62]);
    for (const [frac, color, w] of bars) {
      g.fillStyle(0x142238, 0.9);
      g.fillRect(x, 866, w, 4);
      g.fillStyle(color, 0.95);
      g.fillRect(x, 866, w * clamp(frac, 0, 1), 4);
      x += w + 6;
    }
  }

  private buildAiDebug(): void {
    const c = this.add.container(0, 0).setDepth(HUD_DEPTH.overlay + 2).setVisible(false);
    const bg = this.add.graphics();
    bg.fillStyle(0x040914, 0.9);
    bg.fillRoundedRect(10, 512, 372, 350, 10);
    bg.lineStyle(1.2, 0x5fe8ff, 0.55);
    bg.strokeRoundedRect(10, 512, 372, 350, 10);
    c.add(bg);

    const bars = this.add.graphics();
    c.add(bars);
    const head = this.text(22, 520, '', 9, '#c7d6e8', { mono: true, lineSpacing: 2, wrapWidth: 348 });
    const txt = this.text(22, 634, '', 9, '#8dffc4', { mono: true, lineSpacing: 2, wrapWidth: 348 });
    const paused = this.text(370, 522, '[TELEMETRY PAUSED]', 8, '#ffd76a', {
      mono: true, bold: true, origin: [1, 0],
    }).setVisible(false);
    c.add([head, txt, paused]);
    c.add(this.text(22, 842, 'F9 切换 AI 大脑 / 物理调试', 9, '#5f7597'));

    this.aiDebugContainer = c;
    this.aiDebugHead = head;
    this.aiDebugText = txt;
    this.aiDebugBars = bars;
    this.aiDebugPausedText = paused;
    this.aiDebugVisible = false;
    this.aiDebugTimer = this.time.addEvent({
      delay: 500,
      loop: true,
      callback: () => {
        if (this.aiDebugVisible) this.refreshAiDebug();
      },
    });
  }

  private toggleAiDebug(): void {
    this.aiDebugVisible = !this.aiDebugVisible;
    this.aiDebugContainer?.setVisible(this.aiDebugVisible);
    if (this.aiDebugVisible) this.refreshAiDebug();
  }

  private refreshAiDebug(): void {
    const d: DirectorDebugState = aiDirector.getDebugState();
    const head = this.aiDebugHead;
    const txt = this.aiDebugText;
    const bars = this.aiDebugBars;
    if (!head || !txt || !bars) return;
    const m = d.mods;
    const s = this.state;
    const actLine = s
      ? `ACT ${d.actNumber}${d.overtimeLevel > 0 ? ` OT-${d.overtimeLevel} ×${s.act.overtimeMult.toFixed(1)}` : ''} · 幕段 ${s.act.phaseLabel} · 延战倍率 ×${s.act.overtimeMult.toFixed(1)}`
      : `ACT ${d.actNumber}${d.overtimeLevel > 0 ? ` OT-${d.overtimeLevel}` : ''}`;
    head.setText(
      `AI DIRECTOR // ${d.difficultyLabel} ${d.difficulty.toUpperCase()}  GEN #${d.generation}${d.lockedCurve ? ' [LOCK]' : ''}\n`
      + `${actLine}\n`
      + `FLOW: ${d.phase}   历史 ${d.historicalSkill.toFixed(2)}  实时 ${d.liveSkill.toFixed(2)}  紧张 ${d.tension.toFixed(2)}\n`
      + `SPAWN ${m.spawnRateMult.toFixed(2)} | BULLET ${m.bulletSpeedMult.toFixed(2)} | FIRE ${m.fireRateMult.toFixed(2)}\n`
      + `HP ${m.enemyHpMult.toFixed(2)} | ELITE ${Math.round(m.eliteChance * 100)}% | REWARD ${m.rewardMult.toFixed(2)}`,
    );
    const pb = this.gs?.playerBullets?.countActive() ?? 0;
    const eb = this.gs?.enemyBullets?.countActive() ?? 0;
    const loot = this.state?.loot;
    const copilotSec = loot?.copilotSec ?? 0;
    const autoState = !loot
      ? '—'
      : loot.autopilotActive
        ? (loot.autopilotManual ? '手动接管' : '托管中')
        : loot.autopilotSlot ? '就绪[E]' : '空槽';
    const autoQuota = `${loot?.autopilotQuotaLeft ?? d.autopilotQuotaLeft}/${loot?.autopilotQuotaTotal ?? d.autopilotQuotaTotal}`;
    const awaken = s ? `${s.awaken.label || '—'} ${s.awaken.tier > 0 ? `MK-${s.awaken.tier}` : '未觉醒'} ${s.awaken.tier < 3 ? `${s.awaken.charge}/${Math.max(1, s.awaken.need)}` : 'MAX'}` : '—';
    const perkLine = s ? `强化 ${s.perks.count} 卡 / ${s.perks.stacks} 层 · 觉醒 ${awaken}` : '';
    const owned = this.gs?.perks ? this.gs.perks.ownedSummary() : '';
    const ownedShort = owned.length > 44 ? `${owned.slice(0, 44)}…` : owned;
    txt.setText(
      `LOOT BUDGET ${Math.round(d.budget)}/${Math.round(d.budgetMax)}  ACT预算 ${d.actBudgetLeft}/${d.actBudgetMax}  PITY U:${d.pityUpgradeSec.toFixed(0)}s S:${d.pitySustainSec.toFixed(0)}s\n`
      + `BULLETS P:${pb} / E:${eb}   1UP ${d.oneUpLeft}/${d.oneUpTotal}   ACT ${d.actNumber}${d.overtimeLevel > 0 ? ` OT-${d.overtimeLevel}` : ''}\n`
      + `COPILOT ${copilotSec.toFixed(1)}s   AUTO ${autoState}   配额 ${autoQuota}\n`
      + `${perkLine}\n`
      + `已选：${ownedShort || '无'}\n`
      + `--- 最近决策 ---\n`
      + `${d.logs[0] || '—'}\n${d.logs[1] || '—'}\n${d.logs[2] || '—'}`,
    );
    this.aiDebugPausedText?.setVisible(d.telemetryPaused);
    bars.clear();
    const rows: [number, number, number][] = [
      [d.liveSkill, 0x5cff9d, 594],
      [d.historicalSkill, 0x5fe8ff, 605],
      [d.tension, 0xff7a6a, 616],
    ];
    for (const [val, color, y] of rows) {
      bars.fillStyle(0x142238, 0.95);
      bars.fillRect(22, y, 344, 6);
      bars.fillStyle(color, 0.9);
      bars.fillRect(22, y, 344 * clamp(val, 0, 1), 6);
    }
  }

  private bindEvents(): void {
    const handlers: [string, (payload: any) => void][] = [
      [EVENTS.HUD_UPDATE, this.onHudUpdate],
      [EVENTS.BANNER, this.onBanner],
      [EVENTS.TOAST, this.onToast],
      [EVENTS.BOSS_WARNING, this.onBossWarning],
      [EVENTS.BOSS_HIDE, this.onBossHide],
      [EVENTS.RESULT, this.onResult],
      [EVENTS.AUTO_PAUSE, this.onAutoPause],
      [EVENTS.RADIO_BANNER, this.onRadioBanner],
      [EVENTS.PERK_CHOICES, this.onPerkChoices],
      [EVENTS.ACT_CHOICE, this.onActChoice],
      [EVENTS.REVIVE_PROMPT, this.onRevivePrompt],
    ];
    for (const [evt, fn] of handlers) this.bind(evt, fn);
  }

  private bindKeys(): void {
    const kb = this.input.keyboard;
    if (!kb) return;
    const handlers: [string, () => void][] = [
      ['keydown-P', () => this.togglePause(false)],
      ['keydown-ESC', () => this.togglePause(false)],
      ['keydown-M', () => this.toggleMute()],
      ['keydown-F9', () => this.toggleAiDebug()],
      ['keydown-ONE', () => this.onNumberKey(1)],
      ['keydown-TWO', () => this.onNumberKey(2)],
      ['keydown-THREE', () => this.onNumberKey(3)],
      ['keydown-NUMPAD_ONE', () => this.onNumberKey(1)],
      ['keydown-NUMPAD_TWO', () => this.onNumberKey(2)],
      ['keydown-NUMPAD_THREE', () => this.onNumberKey(3)],
    ];
    for (const [event, fn] of handlers) {
      kb.on(event, fn);
      this.keyHandlers.push({ event, fn });
    }
  }

  private onHudUpdate = (state: HudState): void => {
    this.state = state;
    this.renderHud(state);
  };

  private onAutoPause = (): void => {
    if (this.resultShown || this.pauseShown || this.modalKind) return;
    if (!this.gs || this.gs.run?.gameOver || this.gs.run?.finished) return;
    this.showPauseOverlay(true);
  };

  /* ================================================================ */
  /*  HUD rendering                                                   */
  /* ================================================================ */

  private fmtMMSS(ms: number): string {
    const total = Math.max(0, Math.floor(ms / 1000));
    return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
  }

  private renderHud(s: HudState): void {
    const phaseColor = s.aiPhase === 'RESCUE' ? '#8dffc4' : s.aiPhase === 'PEAK' ? '#ff8a7a' : s.aiPhase === 'RELAX' ? '#ffd76a' : '#7d9bbd';
    this.setText(this.aiPhaseText, `AI:${s.aiPhase} · GEN #${s.aiGen}`);
    this.aiPhaseText.setColor(phaseColor);
    this.renderLootStatus(s);
    this.setText(this.scoreText, s.score.toLocaleString('en-US'));
    this.setText(this.stageLabelText, s.stageLabel);
    this.setText(this.stageNameText, s.stageName);
    const sub = s.modifier ? `词缀「${s.modifier}」` : s.stageSubtitle;
    this.setText(this.stageSubText, sub);

    // ---- Long-run act HUD: ACT x/y or OT-n / 延战, elapsed / 15:00+, phase bar, perk count ----
    const act = s.act;
    this.setText(this.actLabelText, act.label);
    this.actLabelText.setColor(act.isOvertime ? '#ff9a6a' : act.phase === 'miniboss' ? '#ff7ad9' : act.phase === 'elite' ? '#ffc857' : '#5fe8ff');
    const phaseCol = act.phase === 'scout' ? '#8fe8ff' : act.phase === 'melee' ? '#6fb8ff' : act.phase === 'elite' ? '#ffc857' : '#ff7ad9';
    if (s.mode === 'bossRush') {
      this.setText(this.phaseLabelText, '九大首领连战 · 终极试炼');
      this.phaseLabelText.setColor('#ffc857');
      this.setText(this.timeText, `本关 ${this.fmtMMSS(act.stageElapsedMs)} / BOSS RUSH`);
      this.timeText.setColor('#d6e4f4');
      this.phaseFill.setScale(Math.max(0.0001, clamp(act.actProgress, 0, 1)), 1);
      this.phaseFill.setFillStyle(0xffc857, 1);
    } else if (s.boss && !s.miniBoss) {
      this.setText(this.phaseLabelText, `幕段 最终决战 · ${s.boss.name}`);
      this.phaseLabelText.setColor('#ff8a9a');
      this.setText(this.timeText, `本关 ${this.fmtMMSS(act.stageElapsedMs)} / ${act.durationLabel}`);
      this.timeText.setColor('#ffd76a');
      this.phaseFill.setScale(1, 1);
      this.phaseFill.setFillStyle(0xff5a6e, 1);
    } else {
      this.setText(
        this.phaseLabelText,
        `幕段 ${act.phaseLabel} · ${this.fmtMMSS(act.actTimeMs)} / 03:00${act.isOvertime ? ` · 延战 ×${act.overtimeMult.toFixed(1)}` : ''}`,
      );
      this.phaseLabelText.setColor(phaseCol);
      this.setText(
        this.timeText,
        `本关 ${this.fmtMMSS(act.stageElapsedMs)} / ${act.durationLabel}`,
      );
      this.timeText.setColor(act.stageElapsedMs >= act.guaranteedMs ? '#ffd76a' : '#d6e4f4');
      const phaseFillColor = act.phase === 'scout' ? 0x5fe8ff : act.phase === 'melee' ? 0x3d9bff : act.phase === 'elite' ? 0xffb347 : 0xff5ad8;
      this.phaseFill.setScale(Math.max(0.0001, clamp(act.actProgress, 0, 1)), 1);
      this.phaseFill.setFillStyle(phaseFillColor, 1);
    }
    this.setText(
      this.perkText,
      s.perks.stacks > 0 ? `强化卡 ×${s.perks.count} · 叠加 ${s.perks.stacks} 层` : '强化卡 ×0 · 击破中 Boss 三选一',
    );
    this.perkText.setColor(s.perks.stacks > 0 ? '#ffd76a' : '#6f8db0');

    if (s.combo > 0) {
      this.setText(this.comboText, `COMBO ${s.combo}  ×${s.multiplier.toFixed(1)}`);
      this.comboText.setColor(s.multiplier >= 2 ? '#ff7ad9' : '#ffc857');
    } else {
      this.setText(this.comboText, 'COMBO 0');
      this.comboText.setColor('#6f8db0');
    }
    this.setText(this.grazeText, `擦弹 GRAZE ${s.graze}`);

    // progress
    const prog = clamp(s.progress, 0, 1);
    this.progressFill.setScale(Math.max(0.0001, prog), 1);
    const pColor = s.speedBoost ? 0xffc857 : act.isOvertime ? 0xff8a6a : s.exDoubled ? 0xffd76a : 0x5fe8ff;
    this.progressFill.setFillStyle(pColor, 1);
    this.progressDot.setPosition(18 + 504 * prog, 100).setTint(pColor);
    this.progressDot.setVisible(prog > 0.005);

    // lives
    for (let i = 0; i < this.livesIcons.length; i++) {
      const icon = this.livesIcons[i];
      const alive = i < s.lives;
      icon.setVisible(alive);
      if (alive) icon.setAlpha(1);
    }

    // weapon + awakening
    const wc = WEAPON_COLORS[s.weaponType];
    const wcfg = WEAPONS[s.weaponType];
    this.weaponBadge.setFillStyle(wc.hex, 1);
    this.setText(this.weaponText, `${wcfg.name} Lv.${s.weaponLevel}`);
    this.weaponText.setColor(wc.css);
    for (let i = 0; i < this.weaponPips.length; i++) {
      this.weaponPips[i].setFillStyle(i < s.weaponLevel ? wc.hex : 0x243550, 1);
    }
    const aw = s.awaken;
    if (aw.tier > 0) {
      this.awakenText.setVisible(true);
      this.setText(this.awakenText, aw.label);
      this.awakenText.setColor('#ffd76a');
    } else if (s.weaponLevel >= MAX_WEAPON_LEVEL && aw.need > 0) {
      this.awakenText.setVisible(true);
      this.setText(this.awakenText, `觉醒 ${aw.charge}/${aw.need}`);
      this.awakenText.setColor('#ffe9b0');
    } else {
      this.awakenText.setVisible(false);
    }
    this.boostText.setVisible(s.powerBoost);
    if (s.powerBoost) this.boostText.setAlpha(0.7 + 0.3 * Math.abs(Math.sin(this.time.now * 0.01)));

    // bomb charge
    this.bombChargeFill.setScale(clamp(s.bombCharge / 100, 0, 1), 1);
    this.bombChargeFill.setFillStyle(s.powerBoost ? 0x9dffcf : 0x5fe8ff, 1);
    this.setText(this.bombChargeText, `炸弹充能 ${Math.round(s.bombCharge)}%`);

    // bomb button
    this.setText(this.bombCountText, `×${s.bombs}`);
    const empty = s.bombs <= 0;
    this.bombCountText.setColor(empty ? '#6f829b' : '#f2fbff');
    this.bombButtonCircle.setFillStyle(empty ? 0x0a1120 : 0x081a34, 0.94);
    this.bombButtonCircle.setStrokeStyle(2.5, empty ? 0x3a4a60 : 0x5fe8ff, empty ? 0.6 : 0.9 + 0.1 * Math.sin(this.time.now * 0.006));
    this.bombButtonRing.setStrokeStyle(1, empty ? 0x3a4a60 : 0x5fe8ff, empty ? 0.25 : 0.35);

    // AI AUTO active-skill slot
    const auto = s.loot;
    let autoStatus = '空槽';
    let autoColor = '#6f829b';
    let autoStroke = 0x3a4a60;
    let autoAlpha = 0.6;
    let autoFill = 0x0a1120;
    let autoHint = '';
    let autoFontSize = 9;
    if (auto.autopilotActive) {
      autoStatus = auto.autopilotManual ? '手动接管' : `${Math.max(0, auto.autopilotSec).toFixed(1)}s`;
      autoColor = auto.autopilotManual ? '#ffd76a' : '#7ef5ff';
      autoStroke = auto.autopilotManual ? 0xffc857 : 0x56f7ff;
      autoAlpha = 0.95;
      autoFill = 0x081a34;
      autoHint = '[E]';
      if (auto.autopilotManual) autoFontSize = 8;
    } else if (auto.autopilotSlot) {
      autoStatus = '就绪';
      autoColor = '#8dffc4';
      autoStroke = 0x5cff9d;
      autoAlpha = 0.95;
      autoFill = 0x082018;
      autoHint = '[E]';
    }
    this.setText(this.aiAutoStatus, autoStatus);
    this.aiAutoStatus.setColor(autoColor);
    if (this.aiAutoStatus.style.fontSize !== `${autoFontSize}px`) this.aiAutoStatus.setFontSize(autoFontSize);
    this.aiAutoCircle.setFillStyle(autoFill, 0.94);
    this.aiAutoCircle.setStrokeStyle(2, autoStroke, autoAlpha);
    this.setText(this.aiAutoHint, autoHint);

    // boss bar / mini-boss bar
    if (s.miniBoss) {
      const b = s.miniBoss;
      this.bossContainer.setVisible(false);
      this.miniBossContainer.setVisible(true);
      this.setText(this.miniBossNameText, b.name);
      this.setText(this.miniBossTitleText, b.title);
      const parts = b.partsTotal !== undefined ? ` · 炮塔 ${b.partsAlive ?? 0}/${b.partsTotal}` : '';
      this.setText(this.miniBossPhaseText, `MINI-BOSS · ACT ${s.act.number}${parts}`);
      const ratio = clamp(b.hp / Math.max(1, b.maxHp), 0, 1);
      this.miniBossBarFill.setScale(Math.max(0.0001, ratio), 1);
      this.miniBossBarFill.setFillStyle(b.phase >= 2 ? 0xff6a4a : 0xffc857, 1);
    } else {
      this.miniBossContainer.setVisible(false);
      if (s.boss) {
        const b = s.boss;
        this.bossContainer.setVisible(true);
        this.setText(this.bossNameText, b.name);
        this.setText(this.bossTitleText, b.title);
        this.setText(this.bossPhaseText, `PHASE ${b.phase}/${b.phases} · ${b.phaseName}`);
        const ratio = clamp(b.hp / Math.max(1, b.maxHp), 0, 1);
        this.bossBarFill.setScale(Math.max(0.0001, ratio), 1);
        const barColor = b.phase >= b.phases ? 0xff4d6e : b.phase === 1 && b.phases > 2 ? 0xffb347 : 0xff6a4a;
        this.bossBarFill.setFillStyle(barColor, 1);
        // phase ticks
        this.bossBarMaskFx.clear();
        this.bossBarMaskFx.fillStyle(0x050814, 0.85);
        for (let i = 1; i < b.phases; i++) {
          this.bossBarMaskFx.fillRect(30 + (480 * i) / b.phases - 1, 146, 2, 9);
        }
      } else {
        this.bossContainer.setVisible(false);
      }
    }
  }

  /* ================================================================ */
  /*  Banner / toast / boss warning                                   */
  /* ================================================================ */

  private hideBanner(): void {
    this.bannerHideTimer?.remove(false);
    this.bannerHideTimer = null;
    this.bannerShowTween?.stop();
    this.bannerShowTween = null;
    this.bannerHideTween?.stop();
    this.bannerHideTween = null;
    this.bannerContainer.setVisible(false).setAlpha(0);
  }

  private onBanner = (payload: BannerPayload): void => {
    if (this.resultShown) return;
    this.hideBanner();
    this.onBossHide();
    this.hideToast();
    const colorCss = payload.color ?? '#5fe8ff';
    const large = payload.size === 'large';
    this.bannerTitle.setText(payload.title);
    this.bannerTitle.setFontSize(large ? 48 : 40);
    this.bannerTitle.setColor(colorCss);
    this.bannerSub.setText(payload.subtitle ?? '');
    this.bannerSub.setVisible(!!payload.subtitle);
    this.bannerSub2.setText(payload.sub2 ?? '');
    this.bannerSub2.setVisible(!!payload.sub2);
    this.bannerTip.setText(payload.tip ?? '');
    this.bannerTip.setVisible(!!payload.tip);

    // layout
    let y = 30;
    const titleH = large ? 56 : 46;
    this.bannerTitle.setY(y + titleH / 2 - 4);
    y += titleH;
    if (payload.subtitle) {
      this.bannerSub.setY(y + 12);
      y += 34;
    }
    if (payload.sub2) {
      this.bannerSub2.setY(y + 12);
      y += 30;
    }
    if (payload.tip) {
      this.bannerTip.setText(payload.tip);
      this.bannerTip.setWordWrapWidth(470, true);
      this.bannerTip.setY(y + 6);
      y += 14 + this.bannerTip.height;
    }
    this.bannerHeight = y + 18;
    this.redrawBannerBg(colorCss);

    // center vertically around the container position (252)
    this.bannerContainer.setPosition(270, 252 - this.bannerHeight / 2);
    this.bannerContainer.setVisible(true).setAlpha(0).setScale(0.92);
    this.bannerShowTween = this.tweens.add({
      targets: this.bannerContainer,
      alpha: 1,
      scale: 1,
      duration: 220,
      ease: 'Back.easeOut',
    });
    const duration = payload.duration ?? 2300;
    this.bannerHideTimer = this.time.delayedCall(duration, () => {
      this.bannerHideTimer = null;
      if (!this.bannerContainer.visible || this.resultShown || this.pauseShown) return;
      this.bannerHideTween = this.tweens.add({
        targets: this.bannerContainer,
        alpha: 0,
        y: this.bannerContainer.y - 14,
        duration: 240,
        ease: 'Sine.easeIn',
        onComplete: () => {
          this.bannerHideTween = null;
          this.bannerContainer.setVisible(false);
        },
      });
    });
  };

  private hideToast(): void {
    this.toastHideTimer?.remove(false);
    this.toastHideTimer = null;
    this.toastTween?.stop();
    this.toastTween = null;
    this.toastContainer.setVisible(false).setAlpha(1);
  }

  private onToast = (payload: ToastPayload): void => {
    if (this.resultShown) return;
    this.hideToast();
    const colorCss = payload.color ?? '#7ef5ff';
    const color = Phaser.Display.Color.HexStringToColor(colorCss).color;
    this.toastText.setColor('#eef8ff');
    this.toastText.setText(payload.text);
    this.toastText.setWordWrapWidth(466, true);
    const w = clamp(Math.max(180, this.toastText.width + 56), 180, 512);
    const h = Math.max(34, this.toastText.height + 16);
    const g = this.toastBg;
    g.clear();
    g.fillStyle(0x06101f, 0.9);
    g.fillRoundedRect(-w / 2, -h / 2, w, h, 14);
    g.lineStyle(1.4, color, 0.75);
    g.strokeRoundedRect(-w / 2, -h / 2, w, h, 14);
    g.fillStyle(color, 0.95);
    g.fillCircle(-w / 2 + 16, 0, 3.6);
    // Anchor just above the bottom HUD (top = 876) with a 20px safety gap.
    this.toastContainer.setPosition(270, 876 - 20 - h / 2).setVisible(true).setAlpha(1).setScale(0.94);
    this.toastTween = this.tweens.add({
      targets: this.toastContainer,
      scale: 1,
      duration: 130,
      ease: 'Back.easeOut',
      onComplete: () => {
        this.toastTween = null;
      },
    });
    this.toastHideTimer = this.time.delayedCall(2400, () => {
      this.toastHideTimer = null;
      if (!this.toastContainer.visible || this.resultShown || this.pauseShown) return;
      this.toastTween = this.tweens.add({
        targets: this.toastContainer,
        alpha: 0,
        duration: 220,
        onComplete: () => {
          this.toastTween = null;
          this.toastContainer.setVisible(false).setAlpha(1);
        },
      });
    });
  };

  private onBossWarning = (payload: BossWarningPayload): void => {
    if (this.resultShown) return;
    this.onBossHide();
    this.hideBanner();
    this.hideToast();
    this.warningName.setText(payload.name);
    this.warningSub.setText(payload.title);
    this.warningIndex.setText(payload.indexLabel ? `BOSS ${payload.indexLabel}` : '');
    this.warningContainer.setVisible(true).setAlpha(0).setScale(0.9);
    const showTween = this.tweens.add({
      targets: this.warningContainer,
      alpha: 1,
      scale: 1,
      duration: 230,
      ease: 'Back.easeOut',
    });
    const pulseTween = this.tweens.add({
      targets: this.warningText,
      alpha: 0.4,
      duration: 230,
      yoyo: true,
      repeat: 6,
      delay: 260,
    });
    this.warningTweens = [showTween, pulseTween];
    this.warningHideTimer = this.time.delayedCall(2650, () => {
      this.warningHideTimer = null;
      this.onBossHide();
    });
  };

  private onBossHide = (): void => {
    this.warningHideTimer?.remove(false);
    this.warningHideTimer = null;
    for (const t of this.warningTweens) t.stop();
    this.warningTweens = [];
    if (this.warningContainer) {
      this.warningContainer.setVisible(false).setAlpha(1).setScale(1);
      this.warningText.setAlpha(1);
    }
  };

  /* ================================================================ */
  /*  Pause                                                           */
  /* ================================================================ */

  /* ================================================================ */
  /*  Long-run modals: perk 3-choice / overtime choice / revive        */
  /* ================================================================ */

  private closeModal(): void {
    if (this.modalContainer) {
      this.modalContainer.destroy(true);
      this.modalContainer = null;
    }
    this.modalKind = '';
    this.perkPayload = null;
    this.actPayload = null;
    this.revivePayload = null;
  }

  private makeModalShell(title: string, sub: string, colorCss: string, panelH = 700, panelY = 130): Phaser.GameObjects.Container {
    const c = this.add.container(0, 0).setDepth(HUD_DEPTH.overlay + 6);
    const dim = this.add.rectangle(270, 480, GAME_WIDTH, GAME_HEIGHT, 0x02040c, 0.84).setInteractive();
    dim.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, event: Phaser.Types.Input.EventData) => event.stopPropagation());
    c.add(dim);
    const g = this.add.graphics();
    g.fillStyle(0x080d1d, 0.985);
    g.fillRoundedRect(24, panelY, 492, panelH, 20);
    g.lineStyle(1.8, Phaser.Display.Color.HexStringToColor(colorCss).color, 0.75);
    g.strokeRoundedRect(24, panelY, 492, panelH, 20);
    g.fillStyle(Phaser.Display.Color.HexStringToColor(colorCss).color, 0.9);
    g.fillRoundedRect(180, panelY, 180, 4, 2);
    c.add(g);
    const t = this.text(270, panelY + 38, title, 27, colorCss, {
      bold: true, origin: [0.5, 0.5], stroke: '#040812', strokeThickness: 5,
    });
    const s = this.text(270, panelY + 72, sub, 11, '#a9bed8', { origin: [0.5, 0.5], align: 'center', wrapWidth: 440 });
    c.add([t, s]);
    return c;
  }

  private onPerkChoices = (payload: PerkChoicePayload): void => {
    if (this.resultShown) return;
    this.closeModal();
    this.hideBanner();
    this.hideToast();
    this.onBossHide();
    this.modalKind = 'perk';
    this.perkPayload = payload;
    this.buildPerkModal(payload);
  };

  private buildPerkModal(payload: PerkChoicePayload): void {
    const otMult = 1 + 0.5 * payload.overtimeLevel;
    const sub = `ACT ${payload.actNumber} 中 Boss 击破 · 选择 1 张强化卡（可叠加）${payload.overtimeLevel > 0 ? ` · 延战 ×${otMult.toFixed(1)} 稀有/史诗概率提升` : ''}`;
    const c = this.makeModalShell('强化三选一', sub, '#ffd76a', 720, 112);
    const choices = payload.choices;
    const cardH = 172;
    const gap = 14;
    const startY = 236;
    for (let i = 0; i < choices.length; i++) {
      const ch = choices[i];
      const tier = PERK_TIER_COLOR[ch.tier];
      const cy = startY + i * (cardH + gap);
      const x = 44;
      const w = 452;
      const g = this.add.graphics();
      g.fillStyle(0x0c1630, 0.98);
      g.fillRoundedRect(x, cy, w, cardH, 14);
      g.fillStyle(tier.hex, 0.12);
      g.fillRoundedRect(x, cy, w, cardH, 14);
      g.fillStyle(tier.hex, 0.95);
      g.fillRoundedRect(x, cy, 6, cardH, 3);
      g.lineStyle(1.6, tier.hex, 0.75);
      g.strokeRoundedRect(x, cy, w, cardH, 14);
      g.fillStyle(tier.hex, 0.18);
      g.fillCircle(x + 46, cy + 54, 25);
      g.lineStyle(1.6, tier.hex, 0.9);
      g.strokeCircle(x + 46, cy + 54, 25);
      c.add(g);
      const glyph = this.text(x + 46, cy + 53, ch.glyph, 22, tier.css, { bold: true, origin: [0.5, 0.5] });
      const name = this.text(x + 84, cy + 22, ch.name, 19, '#f4fbff', { bold: true });
      const tierPill = this.text(x + 84 + name.width + 12, cy + 27, `${ch.tierLabel} · ${ch.en}`, 9, tier.css, { mono: true, bold: true, letterSpacing: 0.5 });
      const desc = this.text(x + 84, cy + 54, ch.desc, 12, '#c7d6e8', { wrapWidth: 320, lineSpacing: 3 });
      const stacks = this.text(x + 84, cy + cardH - 30, `已叠加 ${ch.stacks}/${ch.maxStacks} 层 · 再选 +1 层`, 10, ch.stacks > 0 ? '#ffd76a' : '#7d9bbd', { mono: true, bold: true });
      const keyBg = this.add.graphics();
      keyBg.fillStyle(tier.hex, 0.2);
      keyBg.fillRoundedRect(x + w - 58, cy + 14, 42, 30, 8);
      keyBg.lineStyle(1.4, tier.hex, 0.85);
      keyBg.strokeRoundedRect(x + w - 58, cy + 14, 42, 30, 8);
      const key = this.text(x + w - 37, cy + 29, `[${i + 1}]`, 13, '#ffffff', { mono: true, bold: true, origin: [0.5, 0.5] });
      c.add([glyph, name, tierPill, desc, stacks, keyBg, key]);

      const zone = this.add.rectangle(x + w / 2, cy + cardH / 2, w, cardH, 0xffffff, 0.001).setInteractive({ useHandCursor: true });
      zone.on('pointerover', () => zone.setFillStyle(tier.hex, 0.08));
      zone.on('pointerout', () => zone.setFillStyle(0xffffff, 0.001));
      zone.on('pointerdown', (_p: Phaser.Input.Pointer, _lx: number, _ly: number, event: Phaser.Types.Input.EventData) => {
        event.stopPropagation();
        this.selectPerk(ch.id);
      });
      c.add(zone);
    }
    const hint = this.text(270, 806, 'PC 按 1 / 2 / 3 或点击卡片选择 · 选卡期间战斗完全冻结', 10, '#7d9bbd', { origin: [0.5, 0.5] });
    c.add(hint);
    this.modalContainer = c;
    audio.playSfx('lootCrystal');
  }

  private selectPerk(id: string): void {
    if (this.modalKind !== 'perk' || !this.perkPayload) return;
    const choice = this.perkPayload.choices.find((c) => c.id === id);
    if (!choice) return;
    audio.playSfx('click');
    this.closeModal();
    if (this.gs) {
      if (this.scene.isPaused('GameScene')) this.scene.resume('GameScene');
      this.gs.onPerkPicked(id);
    }
  }

  private onActChoice = (payload: ActChoicePayload): void => {
    if (this.resultShown) return;
    this.closeModal();
    this.hideBanner();
    this.hideToast();
    this.onBossHide();
    this.modalKind = 'act';
    this.actPayload = payload;
    this.buildActChoiceModal(payload);
  };

  private buildActChoiceModal(p: ActChoicePayload): void {
    const c = this.makeModalShell('战术抉择 · 延战或决战', `ACT ${p.actNumber} / ${p.guaranteedActs} 中 Boss 已击破 · 已战 ${this.fmtMMSS(p.stageElapsedMs)} · 当前倍率 ×${p.currentMult.toFixed(1)}`, '#ffb347', 560, 190);
    const note = this.text(
      270, 314,
      p.isInfinite
        ? '无限延战模式：每满 3 分钟都可继续深潜升压，直到你主动选择迎战终极首领！'
        : '延战可无限叠加（+3 MIN / 幕），每次都能再拿强化卡并叠加倍率，直到你选择迎战终极首领。',
      11, '#b9cbe0', { origin: [0.5, 0.5], align: 'center', wrapWidth: 430, lineSpacing: 3 },
    );
    c.add(note);

    const addButton = (y: number, key: string, title: string, desc: string, color: number, css: string, primary: boolean, choice: 'final' | 'overtime') => {
      const g = this.add.graphics();
      const x = 52;
      const w = 436;
      const h = 96;
      g.fillStyle(color, primary ? 0.2 : 0.08);
      g.fillRoundedRect(x, y - h / 2, w, h, 14);
      g.lineStyle(primary ? 2 : 1.4, color, primary ? 0.95 : 0.6);
      g.strokeRoundedRect(x, y - h / 2, w, h, 14);
      g.fillStyle(color, 0.92);
      g.fillRoundedRect(x + 12, y - 18, 34, 34, 9);
      c.add(g);
      const keyT = this.text(x + 29, y - 1, key, 16, '#041120', { mono: true, bold: true, origin: [0.5, 0.5] });
      const titleT = this.text(x + 60, y - 28, title, 19, css, { bold: true });
      const descT = this.text(x + 60, y + 1, desc, 11, '#c7d6e8', { wrapWidth: 356, lineSpacing: 2 });
      c.add([keyT, titleT, descT]);
      const zone = this.add.rectangle(x + w / 2, y, w, h, 0xffffff, 0.001).setInteractive({ useHandCursor: true });
      zone.on('pointerdown', (_p: Phaser.Input.Pointer, _lx: number, _ly: number, event: Phaser.Types.Input.EventData) => {
        event.stopPropagation();
        this.chooseAct(choice);
      });
      c.add(zone);
    };
    const finalPrimary = !p.isInfinite;
    addButton(408, '1', '迎战终极首领', `立即进入本关最终 Boss 决战并结算过关（当前积分倍率 ×${p.currentMult.toFixed(1)}）`, 0xff6a4a, '#ff9a8a', finalPrimary, 'final');
    addButton(524, '2', '继续深潜延战 (+3 MIN)', `开启 OVERTIME ACT · OT-${p.nextOvertimeLevel} · 积分倍率 ×${p.nextMult.toFixed(1)} · 精英与稀有强化出现率大幅上升`, 0xffc857, '#ffd76a', !finalPrimary, 'overtime');
    const hint = this.text(270, 606, 'PC 按 1 迎战 / 按 2 延战 · 触屏点击 · 抉择期间战斗冻结', 10, '#7d9bbd', { origin: [0.5, 0.5] });
    c.add(hint);
    this.modalContainer = c;
    audio.playSfx('radioCall');
  }

  private chooseAct(choice: 'final' | 'overtime'): void {
    if (this.modalKind !== 'act' || !this.actPayload) return;
    audio.playSfx('click');
    this.closeModal();
    if (this.gs) {
      if (this.scene.isPaused('GameScene')) this.scene.resume('GameScene');
      this.gs.onActChoice(choice);
    }
  }

  private onRevivePrompt = (payload: RevivePromptPayload): void => {
    if (this.resultShown) return;
    this.closeModal();
    this.modalKind = 'revive';
    this.revivePayload = payload;
    const c = this.makeModalShell('机体坠毁', '长局战斗可消耗积分从本幕检查点重启（每关限 1 次）', '#ff7a8a', 520, 210);
    const info = this.text(
      270, 330,
      `检查点：${payload.stageLabel} · ${payload.stageName}\n重启将恢复检查点时的生命 / 护盾 / 炸弹 / 武器觉醒 / 强化卡 / 积分\n消耗积分：-${payload.cost.toLocaleString('en-US')}`,
      12, '#c7d6e8', { origin: [0.5, 0.5], align: 'center', wrapWidth: 420, lineSpacing: 5 },
    );
    c.add(info);
    const addBtn = (y: number, key: string, title: string, color: number, css: string, primary: boolean, accept: boolean) => {
      const g = this.add.graphics();
      const x = 60;
      const w = 420;
      const h = 62;
      g.fillStyle(color, primary ? 0.9 : 0.12);
      g.fillRoundedRect(x, y - h / 2, w, h, 14);
      g.lineStyle(1.6, color, primary ? 1 : 0.7);
      g.strokeRoundedRect(x, y - h / 2, w, h, 14);
      c.add(g);
      const kt = this.text(x + 30, y, `[${key}]`, 14, primary ? '#041120' : css, { mono: true, bold: true, origin: [0.5, 0.5] });
      const tt = this.text(270, y, title, 17, primary ? '#041120' : '#eaf6ff', { bold: true, origin: [0.5, 0.5] });
      c.add([kt, tt]);
      const zone = this.add.rectangle(270, y, w, h, 0xffffff, 0.001).setInteractive({ useHandCursor: true });
      zone.on('pointerdown', (_p: Phaser.Input.Pointer, _lx: number, _ly: number, event: Phaser.Types.Input.EventData) => {
        event.stopPropagation();
        this.chooseRevive(accept);
      });
      c.add(zone);
    };
    addBtn(450, '1', `从本幕检查点重启（-${payload.cost.toLocaleString('en-US')} 分）`, 0x5fe8ff, '#5fe8ff', true, true);
    addBtn(530, '2', '结束并结算', 0xff6a7a, '#ff9a8a', false, false);
    const hint = this.text(270, 606, 'PC 按 1 / 2 · 触屏点击 · 重启后本关不再提供第二次检查点重启', 10, '#7d9bbd', { origin: [0.5, 0.5] });
    c.add(hint);
    this.modalContainer = c;
    audio.playSfx('warning');
  };

  private chooseRevive(accept: boolean): void {
    if (this.modalKind !== 'revive') return;
    audio.playSfx('click');
    this.closeModal();
    this.gs?.onReviveChoice(accept);
  }

  private onNumberKey(n: number): void {
    if (this.modalKind === 'perk' && this.perkPayload) {
      const ch = this.perkPayload.choices[n - 1];
      if (ch) this.selectPerk(ch.id);
    } else if (this.modalKind === 'act') {
      if (n === 1) this.chooseAct('final');
      else if (n === 2) this.chooseAct('overtime');
    } else if (this.modalKind === 'revive') {
      if (n === 1) this.chooseRevive(true);
      else if (n === 2) this.chooseRevive(false);
    }
  }

  private togglePause(auto: boolean): void {
    if (this.resultShown) return;
    if (this.modalKind) return;
    if (this.pauseShown) {
      this.hidePauseOverlay(true);
    } else {
      if (!this.gs || this.gs.run?.gameOver || this.gs.run?.finished) return;
      this.showPauseOverlay(auto);
    }
  }

  private showPauseOverlay(auto: boolean): void {
    if (this.pauseShown || this.resultShown) return;
    this.pauseShown = true;
    this.onBossHide();
    if (!auto) {
      this.scene.pause('GameScene');
    }
    audio.pauseBgm();
    this.buildPauseOverlay();
  }

  private hidePauseOverlay(resume: boolean): void {
    if (!this.pauseShown) return;
    this.pauseShown = false;
    if (this.pauseContainer) {
      this.pauseContainer.destroy(true);
      this.pauseContainer = null;
      this.pauseMuteLabel = null;
    }
    if (resume) {
      audio.resumeBgm();
      if (this.gs && this.scene.isPaused('GameScene')) this.scene.resume('GameScene');
    }
  }

  private makeButton(
    container: Phaser.GameObjects.Container,
    x: number,
    y: number,
    w: number,
    h: number,
    label: string,
    colorNum: number,
    primary: boolean,
    onClick: () => void,
    fontSize = 20,
  ): Phaser.GameObjects.Text {
    const g = this.add.graphics();
    const draw = (hover: boolean) => {
      g.clear();
      if (primary) {
        g.fillStyle(colorNum, hover ? 1 : 0.92);
        g.fillRoundedRect(x - w / 2, y - h / 2, w, h, 12);
        g.lineStyle(2, 0xffffff, hover ? 0.8 : 0.4);
        g.strokeRoundedRect(x - w / 2, y - h / 2, w, h, 12);
      } else {
        g.fillStyle(hover ? 0x1a2a4a : 0x101c34, 0.94);
        g.fillRoundedRect(x - w / 2, y - h / 2, w, h, 12);
        g.lineStyle(1.8, colorNum, hover ? 0.95 : 0.6);
        g.strokeRoundedRect(x - w / 2, y - h / 2, w, h, 12);
      }
    };
    draw(false);
    const t = this.add.text(x, y, label, {
      fontFamily: FONT,
      fontSize: `${fontSize}px`,
      fontStyle: 'bold',
      color: primary ? '#041120' : '#eaf6ff',
    });
    t.setOrigin(0.5, 0.5);
    const zone = this.add.rectangle(x, y, w, h, 0xffffff, 0.001).setInteractive({ useHandCursor: true });
    zone.on('pointerover', () => {
      draw(true);
      this.tweens.add({ targets: t, scale: 1.04, duration: 80 });
    });
    zone.on('pointerout', () => {
      draw(false);
      t.setScale(1);
    });
    zone.on('pointerdown', (_p: Phaser.Input.Pointer, _lx: number, _ly: number, event: Phaser.Types.Input.EventData) => {
      event.stopPropagation();
      audio.playSfx('click');
      onClick();
    });
    container.add([g, t, zone]);
    return t;
  }

  private formatDuration(ms: number): string {
    const total = Math.floor(ms / 1000);
    const mm = String(Math.floor(total / 60)).padStart(2, '0');
    const ss = String(total % 60).padStart(2, '0');
    return `${mm}:${ss}`;
  }

  private modeDisplay(mode: HudState['mode']): string {
    return mode === 'campaign' ? '战役模式' : mode === 'bossRush' ? 'Boss Rush' : '无尽远征';
  }

  private buildPauseOverlay(): void {
    const c = this.add.container(0, 0).setDepth(HUD_DEPTH.overlay);
    const dim = this.add.rectangle(270, 480, GAME_WIDTH, GAME_HEIGHT, 0x02040c, 0.82).setInteractive();
    dim.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, event: Phaser.Types.Input.EventData) => event.stopPropagation());
    c.add(dim);

    const g = this.add.graphics();
    g.fillStyle(0x0a1022, 0.97);
    g.fillRoundedRect(45, 186, 450, 590, 22);
    g.lineStyle(1.8, 0x5fe8ff, 0.55);
    g.strokeRoundedRect(45, 186, 450, 590, 22);
    g.fillStyle(0x5fe8ff, 0.8);
    g.fillRect(195, 186, 150, 3);
    g.lineStyle(1, 0x263b5e, 0.9);
    g.beginPath();
    g.moveTo(86, 402);
    g.lineTo(454, 402);
    g.strokePath();
    c.add(g);

    const title = this.text(270, 234, 'PAUSED', 44, '#eaf6ff', {
      bold: true, mono: true, origin: [0.5, 0.5], stroke: '#040a18', strokeThickness: 6, letterSpacing: 4,
    });
    const sub = this.text(270, 276, '战斗暂停 · 深呼吸，再突围', 13, '#8aa2bd', { origin: [0.5, 0.5] });
    const sLabel = this.text(270, 316, 'CURRENT SCORE', 10, '#6f8db0', { origin: [0.5, 0.5], bold: true, letterSpacing: 2 });
    const scoreVal = this.text(270, 344, (this.state?.score ?? 0).toLocaleString('en-US'), 34, '#ffffff', {
      bold: true, mono: true, origin: [0.5, 0.5],
    });
    const stageLine = this.text(
      270,
      382,
      this.state
        ? `${this.modeDisplay(this.state.mode)} · ${this.state.stageLabel} · ${this.state.act.label} · 本关 ${this.fmtMMSS(this.state.act.stageElapsedMs)} / ${this.state.act.durationLabel}`
        : '',
      11,
      '#9fb7d4',
      { origin: [0.5, 0.5] },
    );
    c.add([title, sub, sLabel, scoreVal, stageLine]);

    const hints: [string, string][] = [
      ['移动', 'WASD / 方向键 / 触屏相对拖拽'],
      ['射击', '自动连射 · 拾取变色水晶切换或升级武器'],
      ['炸弹', '空格 / X / 右下 BOMB 按钮（清弹 + 范围伤害）'],
      ['暂停', 'P / ESC   ·   静音 M'],
    ];
    let hy = 424;
    for (const [k, v] of hints) {
      const kt = this.text(88, hy, k, 12, '#5fe8ff', { bold: true, origin: [0, 0.5] });
      const vt = this.text(132, hy, v, 12, '#b9cbe0', { origin: [0, 0.5] });
      c.add([kt, vt]);
      hy += 25;
    }

    this.pauseMuteLabel = this.makeButton(
      c,
      270,
      548,
      360,
      38,
      audio.muted ? '音效：已静音（点击恢复）' : '音效：开启（点击静音）',
      0x9d7bff,
      false,
      () => this.toggleMute(),
      13,
    );

    this.makeButton(c, 270, 612, 360, 46, '继续战斗', 0x5fe8ff, true, () => this.hidePauseOverlay(true), 19);
    this.makeButton(c, 270, 670, 360, 44, '重新开始本关', 0x4d7dff, false, () => {
      this.hidePauseOverlay(false);
      audio.resumeBgm();
      this.scene.resume('GameScene');
      this.gs?.restartCurrentFromPause();
    }, 17);
    this.makeButton(c, 270, 726, 360, 42, '返回标题', 0xff6a7a, false, () => {
      this.hidePauseOverlay(false);
      audio.resumeBgm();
      this.scene.resume('GameScene');
      this.gs?.exitToTitle();
    }, 17);

    const foot = this.text(270, 756, '暂停期间战斗计时与弹幕均已冻结', 10, '#6f8db0', { origin: [0.5, 0.5] });
    c.add(foot);
    this.pauseContainer = c;
  }

  /* ================================================================ */
  /*  Result overlay                                                  */
  /* ================================================================ */

  private onResult = (data: ResultData): void => {
    if (this.resultShown) return;
    this.resultShown = true;
    this.closeModal();
    this.hidePauseOverlay(false);
    this.hideBanner();
    this.hideToast();
    this.onBossHide();
    this.pauseShown = false;
    this.buildResultOverlay(data);
  };

  private buildResultOverlay(d: ResultData): void {
    if (this.resultContainer) {
      this.resultContainer.destroy(true);
      this.resultContainer = null;
    }
    const c = this.add.container(0, 0).setDepth(HUD_DEPTH.result);
    const dim = this.add.rectangle(270, 480, GAME_WIDTH, GAME_HEIGHT, 0x02040c, 0.86).setInteractive();
    dim.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, event: Phaser.Types.Input.EventData) => event.stopPropagation());
    c.add(dim);

    const accentNum = d.victory ? 0xffc857 : 0xff5a6e;
    const accentCss = d.victory ? '#ffd76a' : '#ff7a8a';

    const g = this.add.graphics();
    // outer glow halo
    g.fillStyle(accentNum, 0.08);
    g.fillRoundedRect(25, 140, 490, 680, 30);
    g.fillStyle(0x080d1d, 0.98);
    g.fillRoundedRect(35, 150, 470, 660, 22);
    g.lineStyle(1.8, accentNum, 0.7);
    g.strokeRoundedRect(35, 150, 470, 660, 22);
    g.fillStyle(accentNum, 0.9);
    g.fillRoundedRect(185, 150, 170, 5, 2.5);
    // dividers
    g.lineStyle(1, 0x263b5e, 0.9);
    for (const y of [430, 490, 550, 586]) {
      g.beginPath();
      g.moveTo(70, y);
      g.lineTo(470, y);
      g.strokePath();
    }
    // vertical divider for stats
    g.lineStyle(1, 0x1b2c4b, 0.9);
    for (const y of [434, 494]) {
      g.beginPath();
      g.moveTo(270, y);
      g.lineTo(270, y + 52);
      g.strokePath();
    }
    c.add(g);

    const modeLabel = this.modeDisplay(d.mode);
    const topLabel = `${modeLabel} · ${d.finalStageLabel}`;
    const topText = this.text(270, 178, topLabel, 11, accentCss, {
      bold: true, origin: [0.5, 0.5], letterSpacing: 2,
    });
    const titleSize = d.title.length > 13 ? 38 : 46;
    const title = this.text(270, 218, d.title, titleSize, accentCss, {
      bold: true, mono: true, origin: [0.5, 0.5], stroke: '#040812', strokeThickness: 7, letterSpacing: 1,
    });
    const subtitle = this.text(270, 262, d.subtitle, 13, '#a9bed8', {
      origin: [0.5, 0.5], align: 'center', wrapWidth: 400,
    });
    c.add([topText, title, subtitle]);

    if (d.isNewRecord) {
      const pill = this.add.graphics();
      pill.fillStyle(0xffc857, 0.96);
      pill.fillRoundedRect(155, 286, 230, 24, 12);
      c.add(pill);
      const rec = this.text(270, 298, 'NEW RECORD · 新纪录', 12, '#231402', {
        bold: true, origin: [0.5, 0.5], letterSpacing: 1,
      });
      c.add(rec);
    } else {
      const best = this.text(270, 298, `BEST 最高分  ${d.best.toLocaleString('en-US')}`, 12, '#8aa2bd', {
        mono: true, bold: true, origin: [0.5, 0.5],
      });
      c.add(best);
    }

    const scoreLabel = this.text(270, 328, 'SCORE', 10, '#6f8db0', { origin: [0.5, 0.5], bold: true, letterSpacing: 3 });
    const scoreVal = this.text(270, 362, d.score.toLocaleString('en-US'), 46, '#ffffff', {
      bold: true, mono: true, origin: [0.5, 0.5], stroke: '#040812', strokeThickness: 5,
    });
    c.add([scoreLabel, scoreVal]);

    const cells: [string, string, string, number, number][] = [
      ['擦弹 GRAZE', d.graze.toLocaleString('en-US'), '#8fe8ff', 145, 410],
      ['最高连击 MAX COMBO', `${d.maxCombo} ×${Math.min(4, 1 + Math.floor(d.maxCombo / 10) * 0.5).toFixed(1)}`, '#ffc857', 395, 410],
      ['击破 KILLS', d.kills.toLocaleString('en-US'), '#eaf6ff', 145, 470],
      ['用时 TIME', this.formatDuration(d.timeMs), '#eaf6ff', 395, 470],
      ['通关进度 CLEARED', `${d.stagesCleared} STAGES`, '#5cff9d', 145, 530],
      ['远征轮次 LOOP', `ROUND ${d.loop}`, '#c4b5fd', 395, 530],
    ];
    for (const [label, value, color, x, y] of cells) {
      const lt = this.text(x, y - 6, label, 9, '#6f8db0', { origin: [0.5, 0.5], bold: true, letterSpacing: 1 });
      const vt = this.text(x, y + 16, value, 21, color, { origin: [0.5, 0.5], bold: true, mono: true });
      c.add([lt, vt]);
    }

    const retryLabel = d.victory
      ? d.mode === 'bossRush'
        ? '再次连战 Boss Rush'
        : d.mode === 'endless'
          ? '再次远征'
          : '再次挑战'
      : d.mode === 'campaign'
        ? d.retryStageIndex > 0
          ? '重试本关'
          : '重新挑战'
        : d.mode === 'bossRush'
          ? '重试本首领'
          : '再次远征';

    this.makeButton(c, 270, 630, 360, 48, retryLabel, accentNum, true, () => {
      this.resultContainer?.destroy(true);
      this.resultContainer = null;
      this.resultShown = false;
      this.gs?.retryFromResult();
    }, 19);

    this.makeButton(c, 270, 694, 360, 42, '返回标题', 0x5fe8ff, false, () => {
      this.resultContainer?.destroy(true);
      this.resultContainer = null;
      this.resultShown = false;
      this.gs?.exitToTitle();
    }, 16);

    const foot1 = this.text(270, 752, '成绩已保存至本地排行榜', 11, '#8aa2bd', { origin: [0.5, 0.5] });
    c.add(foot1);
    const foot2 = this.text(270, 774, '感谢游玩 卡门线突围 · KARMAN BREACH', 10, '#5f7597', { origin: [0.5, 0.5], letterSpacing: 1 });
    c.add(foot2);

    this.resultContainer = c;
  }

  /* ================================================================ */
  /*  Shutdown                                                        */
  /* ================================================================ */

  private handleShutdown(): void {
    this.closeModal();
    for (const { event, fn } of this.bound) {
      this.gs?.events.off(event, fn as (...args: any[]) => void, this);
    }
    this.bound = [];
    const kb = this.input.keyboard;
    for (const { event, fn } of this.keyHandlers) {
      kb?.off(event, fn);
    }
    this.keyHandlers = [];
    this.bannerHideTimer?.remove(false);
    this.toastHideTimer?.remove(false);
    this.warningHideTimer?.remove(false);
    this.aiDebugTimer?.remove(false);
    this.aiDebugTimer = null;
    this.radioHideTimer?.remove(false);
    this.radioHideTimer = null;
  }
}
