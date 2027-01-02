import Phaser from 'phaser';
import {
  BASE_HEIGHT,
  DEPTH,
  EVENTS,
  FONT,
  GAME_HEIGHT,
  GAME_WIDTH,
  MONO,
  SAFE_BOTTOM,
  SAFE_TOP,
  TEXT_RESOLUTION,
  VIEW_RESIZE_EVENT,
  WEAPON_COLORS,
  clamp,
} from '../constants';
import * as domUi from '../ui/domOverlay';
import { hdTextMirror } from '../ui/hdText';
import { quality } from '../core/Quality';
import { releaseWakeLock, requestWakeLock } from '../utils/wakeLock';
import { WEAPONS, MAX_WEAPON_LEVEL } from '../config/weapons';
import type { GameScene } from './GameScene';
import type {
  ActChoicePayload,
  BannerPayload,
  BossWarningPayload,
  HudState,
  PerkChoicePayload,
  PreferencePromptPayload,
  RadioBannerPayload,
  ResultData,
  RevivePromptPayload,
  ShopItemOffer,
  ShopPayload,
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
  private modalKind: '' | 'perk' | 'act' | 'revive' | 'pref' | 'shop' = '';
  private perkPayload: PerkChoicePayload | null = null;
  private actPayload: ActChoicePayload | null = null;
  private revivePayload: RevivePromptPayload | null = null;
  private prefPayload: PreferencePromptPayload | null = null;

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

  // v2.0 SCORE reward HUD (milestone bar / rank badge / REQ badge)
  private milestoneBarBg!: Phaser.GameObjects.Rectangle;
  private milestoneBarFill!: Phaser.GameObjects.Rectangle;
  private rankBadgeGfx!: Phaser.GameObjects.Graphics;
  private rankBadgeText!: Phaser.GameObjects.Text;
  private reqBadgeText!: Phaser.GameObjects.Text;
  private shopPayload: ShopPayload | null = null;

  private muteButtonText!: Phaser.GameObjects.Text;
  private muteSlash!: Phaser.GameObjects.Graphics;

  private bannerContainer!: Phaser.GameObjects.Container;
  private bannerBg!: Phaser.GameObjects.Graphics;
  private bannerTitle!: Phaser.GameObjects.Text;
  private bannerSub!: Phaser.GameObjects.Text;
  private bannerSub2!: Phaser.GameObjects.Text;
  private bannerTip!: Phaser.GameObjects.Text;
  /** Wall-clock hide deadline (Date.now based) — banner must vanish even if the scene clock stalls. */
  private bannerDeadline = 0;
  private bannerHideTimeout: number | null = null;
  private bannerShowTween: Phaser.Tweens.Tween | null = null;
  private bannerHideTween: Phaser.Tweens.Tween | null = null;
  private bannerHeight = 160;

  /** HUD blocks wrapped in containers so safe-area / dynamic height can move them. */
  private topHud!: Phaser.GameObjects.Container;
  private bottomHud!: Phaser.GameObjects.Container;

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
    this.shopPayload = null;
    this.state = null;
    this.livesIcons = [];
    this.weaponPips = [];
    this.bound = [];
    this.keyHandlers = [];
    this.bannerDeadline = 0;
    this.bannerHideTimeout = null;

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
    // Task #2: keep HUD blocks glued to the safe areas when the viewport changes.
    this.game.events.on(VIEW_RESIZE_EVENT, this.onViewResize, this);

    // Crisp vector DOM mirror for HUD text, banners, toasts and popups.
    hdTextMirror.mount(this);

    this.time.delayedCall(0, () => {
      if (this.gs && this.gs.scene && this.gs.forceHudRefresh) this.gs.forceHudRefresh();
    });
  }

  private onViewResize(): void {
    this.topHud?.setY(SAFE_TOP);
    this.bossContainer?.setY(SAFE_TOP);
    this.miniBossContainer?.setY(SAFE_TOP);
    this.bottomHud?.setY(GAME_HEIGHT - SAFE_BOTTOM - BASE_HEIGHT);
    this.radioContainer?.setY(GAME_HEIGHT - SAFE_BOTTOM - 186);
    domUi.syncOverlayScale();
  }

  update(time: number): void {
    // Hard guarantee (#3): the banner vanishes within its duration even if the
    // scene clock or tweens stalled (background tab, RAF throttling, etc.).
    if (this.bannerDeadline > 0 && Date.now() >= this.bannerDeadline && this.bannerContainer?.visible) {
      this.fadeOutBanner();
    }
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
    const maxMs = Math.max(1, loot.batteryMaxMs);
    const frac = clamp(loot.batteryMs / maxMs, 0, 1);
    const state = loot.batteryState;
    g.lineStyle(2.2, 0x142238, 0.95);
    g.strokeCircle(ax, ay, r);
    // Battery ring (aiBatteryMs / maxBatteryMs)
    if (state === 'active' || state === 'manual') {
      g.lineStyle(3.2, state === 'manual' ? 0xffc857 : 0x56f7ff, 0.95);
      g.beginPath();
      g.arc(ax, ay, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac, false);
      g.strokePath();
    } else if (state === 'ready') {
      const pulse = 0.65 + 0.35 * Math.sin(time * 0.006);
      g.lineStyle(2.8, 0x5cff9d, pulse);
      g.beginPath();
      g.arc(ax, ay, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac, false);
      g.strokePath();
    } else {
      g.lineStyle(1.6, 0x4a3a4a, 0.65);
      g.beginPath();
      g.arc(ax, ay, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac, false);
      g.strokePath();
    }
    // Inner charge-progress arc toward the next +1s battery increment.
    const chargeFrac = clamp(loot.batteryChargeFraction, 0, 1);
    if (chargeFrac > 0.01) {
      g.lineStyle(1.4, 0xffd76a, 0.55);
      g.beginPath();
      g.arc(ax, ay, r - 5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * chargeFrac, false);
      g.strokePath();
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
      // Task #2: render text textures at 2~3x so canvas text stays crisp on DPR=2/3 screens.
      resolution: TEXT_RESOLUTION,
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
    // Wrap the whole top block in a container shifted by the notch inset (#2).
    const c = this.add.container(0, SAFE_TOP).setDepth(0);
    this.topHud = c;
    const parts: Phaser.GameObjects.GameObject[] = [];
    // top translucent panel
    parts.push(this.add.rectangle(0, 0, GAME_WIDTH, 112, 0x050814, 0.58).setOrigin(0, 0).setDepth(HUD_DEPTH.panel));
    const g = this.add.graphics().setDepth(HUD_DEPTH.panel + 1);
    g.fillStyle(0x5fe8ff, 0.35);
    g.fillRect(18, 9, 3, 20);
    g.fillStyle(0x5fe8ff, 0.18);
    g.fillRect(0, 112, GAME_WIDTH, 1);
    parts.push(g);

    parts.push(this.text(28, 7, 'SCORE', 9, '#7d9bbd', { bold: true, letterSpacing: 2 }).setDepth(HUD_DEPTH.content));
    this.scoreText = this.text(18, 16, '0', 24, '#f2fbff', {
      bold: true, mono: true, stroke: '#050814', strokeThickness: 4,
    }).setDepth(HUD_DEPTH.content);
    parts.push(this.scoreText);

    // v2.0: extreme-thin golden milestone progress bar under SCORE
    this.milestoneBarBg = this.add.rectangle(18, 49, 112, 4, 0x1a2438, 0.95).setOrigin(0, 0.5).setDepth(HUD_DEPTH.content);
    this.milestoneBarFill = this.add.rectangle(18, 49, 112, 4, 0xffd76a, 1).setOrigin(0, 0.5).setDepth(HUD_DEPTH.content + 1);
    this.milestoneBarFill.setScale(0.0001, 1);
    // compact rank badge (C/B/A/S/SS) with soft highlight for S/SS
    this.rankBadgeGfx = this.add.graphics().setDepth(HUD_DEPTH.content);
    this.rankBadgeText = this.text(147, 46, 'C', 14, '#8aa2bd', {
      bold: true, mono: true, origin: [0.5, 0],
    }).setDepth(HUD_DEPTH.content + 1);
    this.reqBadgeText = this.text(165, 48, 'REQ 0 +0%', 9, '#ffd76a', {
      bold: true, mono: true, origin: [0, 0],
    }).setDepth(HUD_DEPTH.content);
    parts.push(this.milestoneBarBg, this.milestoneBarFill, this.rankBadgeGfx, this.rankBadgeText, this.reqBadgeText);

    this.comboText = this.text(18, 56, 'COMBO 0', 12, '#8aa2bd', { bold: true, mono: true }).setDepth(HUD_DEPTH.content);
    this.grazeText = this.text(18, 72, '擦弹 GRAZE 0', 10, '#8fe8ff', { bold: false }).setDepth(HUD_DEPTH.content);
    this.perkText = this.text(270, 72, '强化卡 ×0', 10, '#ffd76a', {
      bold: true, origin: [0.5, 0], letterSpacing: 0.5,
    }).setDepth(HUD_DEPTH.content);

    this.stageLabelText = this.text(522, 7, 'STAGE 01 / 15', 11, '#5fe8ff', {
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
    parts.push(
      this.comboText, this.grazeText, this.perkText,
      this.stageLabelText, this.stageNameText, this.stageSubText,
      this.aiPhaseText, this.actLabelText, this.phaseLabelText, this.timeText,
    );

    // Act phase progress bar (0:00 → 3:00) with beat ticks at 0:35 / 1:50 / 2:25
    parts.push(this.add.rectangle(18, 88, 504, 4, 0x0c1a30, 0.95).setOrigin(0, 0.5).setDepth(HUD_DEPTH.content));
    this.phaseFill = this.add.rectangle(18, 88, 504, 4, 0x5fe8ff, 1).setOrigin(0, 0.5).setDepth(HUD_DEPTH.content + 1);
    this.phaseFill.setScale(0.0001, 1);
    parts.push(this.phaseFill);
    const ticks = this.add.graphics().setDepth(HUD_DEPTH.content + 2);
    ticks.fillStyle(0x050814, 0.9);
    for (const frac of [35 / 180, 110 / 180, 145 / 180]) {
      ticks.fillRect(18 + 504 * frac - 1, 85, 2, 6);
    }
    parts.push(ticks);

    // overall stage progress bar
    parts.push(this.add.rectangle(18, 100, 504, 5, 0x0c1a30, 0.95).setOrigin(0, 0.5).setDepth(HUD_DEPTH.content));
    this.progressFill = this.add.rectangle(18, 100, 504, 5, 0x5fe8ff, 1).setOrigin(0, 0.5).setDepth(HUD_DEPTH.content);
    this.progressFill.setScale(0, 1);
    this.progressDot = this.add.image(18, 100, 'dot').setDepth(HUD_DEPTH.content + 2).setScale(0.5).setBlendMode(Phaser.BlendModes.ADD);
    parts.push(this.progressFill, this.progressDot);

    // top-right small buttons: pause & mute
    parts.push(this.add.circle(446, 75, 16, 0x0b1a30, 0.9).setStrokeStyle(1.5, 0x5fe8ff, 0.5).setDepth(HUD_DEPTH.content));
    const pauseG = this.add.graphics().setDepth(HUD_DEPTH.content + 1);
    pauseG.fillStyle(0xdff4ff, 0.95);
    pauseG.fillRoundedRect(440.5, 69, 4, 12, 1.5);
    pauseG.fillRoundedRect(447.5, 69, 4, 12, 1.5);
    parts.push(pauseG);
    const pauseHit = this.add.rectangle(446, 75, 40, 40, 0xffffff, 0.001).setDepth(HUD_DEPTH.button).setInteractive({ useHandCursor: true });
    pauseHit.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, event: Phaser.Types.Input.EventData) => {
      event.stopPropagation();
      audio.playSfx('click');
      this.togglePause(false);
    });
    parts.push(pauseHit);

    parts.push(this.add.circle(484, 75, 16, 0x0b1a30, 0.9).setStrokeStyle(1.5, 0x5fe8ff, 0.5).setDepth(HUD_DEPTH.content));
    this.muteButtonText = this.text(484, 74, '♪', 19, '#dff4ff', { bold: true, origin: [0.5, 0.5] }).setDepth(HUD_DEPTH.content + 1);
    this.muteSlash = this.add.graphics().setDepth(HUD_DEPTH.content + 2);
    parts.push(this.muteButtonText, this.muteSlash);
    const muteHit = this.add.rectangle(484, 75, 40, 40, 0xffffff, 0.001).setDepth(HUD_DEPTH.button).setInteractive({ useHandCursor: true });
    muteHit.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, event: Phaser.Types.Input.EventData) => {
      event.stopPropagation();
      this.toggleMute();
    });
    parts.push(muteHit);
    this.refreshMuteVisual();
    c.add(parts);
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
    if (this.pauseShown) {
      domUi.setPauseMuteLabel(muted);
    }
    if (!muted) audio.playSfx('click');
  }

  private buildBossBar(): void {
    const c = this.add.container(0, SAFE_TOP).setDepth(HUD_DEPTH.content + 3).setVisible(false);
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
    const c = this.add.container(0, SAFE_TOP).setDepth(HUD_DEPTH.content + 4).setVisible(false);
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
    // Bottom block anchored to (dynamic height − home-indicator inset) (#2).
    const c = this.add.container(0, GAME_HEIGHT - SAFE_BOTTOM - BASE_HEIGHT).setDepth(0);
    this.bottomHud = c;
    const parts: Phaser.GameObjects.GameObject[] = [];
    parts.push(this.add.rectangle(0, 876, GAME_WIDTH, 84, 0x050814, 0.64).setOrigin(0, 0).setDepth(HUD_DEPTH.panel));
    const g = this.add.graphics().setDepth(HUD_DEPTH.panel + 1);
    g.fillStyle(0x5fe8ff, 0.16);
    g.fillRect(0, 876, GAME_WIDTH, 1);
    parts.push(g);

    // lives
    parts.push(this.text(18, 892, '机体', 10, '#7d9bbd', { origin: [0, 0.5], bold: true }).setDepth(HUD_DEPTH.content));
    for (let i = 0; i < 5; i++) {
      const icon = this.add.image(66 + i * 25, 892, 'hud_ship').setScale(0.72).setDepth(HUD_DEPTH.content);
      icon.setVisible(i < 3);
      this.livesIcons.push(icon);
      parts.push(icon);
    }

    // weapon row
    this.weaponBadge = this.add.rectangle(26, 915, 10, 10, 0xff6a3d, 1).setAngle(45).setDepth(HUD_DEPTH.content);
    this.weaponText = this.text(40, 915, '烈焰散弹 Lv.1', 13, '#ff8a5c', {
      bold: true, origin: [0, 0.5], stroke: '#050814', strokeThickness: 3,
    }).setDepth(HUD_DEPTH.content);
    parts.push(this.weaponBadge, this.weaponText);
    for (let i = 0; i < MAX_WEAPON_LEVEL; i++) {
      const pip = this.add.rectangle(162 + i * 13, 915, 9, 5, 0x243550, 1).setOrigin(0, 0.5).setDepth(HUD_DEPTH.content);
      this.weaponPips.push(pip);
      parts.push(pip);
    }
    this.awakenText = this.text(240, 915, '', 10, '#ffd76a', {
      bold: true, mono: true, origin: [0, 0.5], stroke: '#050814', strokeThickness: 3,
    }).setDepth(HUD_DEPTH.content).setVisible(false);
    this.boostText = this.text(326, 915, 'OVERDRIVE', 9, '#7ef5ff', {
      bold: true, mono: true, origin: [0, 0.5], letterSpacing: 0.5,
    }).setDepth(HUD_DEPTH.content).setVisible(false);
    parts.push(this.awakenText, this.boostText);

    // bomb charge row
    parts.push(this.add.rectangle(40, 935, 150, 5, 0x12223c, 1).setOrigin(0, 0.5).setDepth(HUD_DEPTH.content));
    this.bombChargeFill = this.add.rectangle(40, 935, 150, 5, 0x5fe8ff, 1).setOrigin(0, 0.5).setDepth(HUD_DEPTH.content);
    this.bombChargeFill.setScale(0, 1);
    this.bombChargeText = this.text(198, 935, '炸弹充能 0%', 10, '#8aa2bd', {
      origin: [0, 0.5],
    }).setDepth(HUD_DEPTH.content);
    parts.push(this.bombChargeFill, this.bombChargeText);

    // BOMB button
    const bx = 474;
    const by = 914;
    this.bombButtonCircle = this.add.circle(bx, by, 35, 0x081a34, 0.94).setStrokeStyle(2.5, 0x5fe8ff, 0.85).setDepth(HUD_DEPTH.content);
    this.bombButtonRing = this.add.circle(bx, by, 29, 0x000000, 0).setStrokeStyle(1, 0x5fe8ff, 0.32).setDepth(HUD_DEPTH.content);
    parts.push(this.bombButtonCircle, this.bombButtonRing);
    parts.push(this.text(bx, by - 23, 'BOMB', 9, '#7dbbd0', { bold: true, mono: true, origin: [0.5, 0.5], letterSpacing: 1 }).setDepth(HUD_DEPTH.content + 1));
    this.bombCountText = this.text(bx, by + 3, '×3', 23, '#f2fbff', {
      bold: true, mono: true, origin: [0.5, 0.5], stroke: '#04101f', strokeThickness: 3,
    }).setDepth(HUD_DEPTH.content + 1);
    parts.push(this.bombCountText);
    const bombHit = this.add.circle(bx, by, 41, 0xffffff, 0.001).setDepth(HUD_DEPTH.button).setInteractive({ useHandCursor: true });
    bombHit.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, event: Phaser.Types.Input.EventData) => {
      event.stopPropagation();
      if (this.pauseShown || this.resultShown) return;
      this.gs?.tryBombFromHud();
      this.tweens.add({ targets: [this.bombButtonCircle, this.bombButtonRing], scale: 0.9, duration: 70, yoyo: true });
    });
    parts.push(bombHit);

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
    parts.push(this.aiAutoGfx, this.aiAutoCircle, this.aiAutoLabel, this.aiAutoStatus, this.aiAutoHint, autoHit);
    c.add(parts);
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
    const c = this.add.container(270, GAME_HEIGHT * 0.37).setDepth(HUD_DEPTH.warning).setVisible(false);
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
    // Part of the bottom HUD block so safe-area / dynamic-height offsets apply.
    this.bottomHud.add([this.lootStatusBars, this.lootStatusText]);
  }

  private buildRadioBanner(): void {
    const c = this.add.container(270, GAME_HEIGHT - SAFE_BOTTOM - 186).setDepth(HUD_DEPTH.toast + 2).setVisible(false);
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
    this.radioContainer.setPosition(270 - 90, GAME_HEIGHT - SAFE_BOTTOM - 186);
    this.radioContainer.setVisible(true).setAlpha(1);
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

  /** Force-hide the transient radio callout (pause / modals / result / shutdown). */
  private hideRadio(): void {
    this.radioHideTimer?.remove(false);
    this.radioHideTimer = null;
    if (this.radioContainer) {
      this.tweens.killTweensOf(this.radioContainer);
      this.radioContainer.setVisible(false).setAlpha(1).setX(270);
    }
  }

  /** One-stop hide for every transient canvas overlay (used by pause/result/restart). */
  private hideTransientOverlays(): void {
    this.hideBanner();
    this.hideToast();
    this.onBossHide();
    this.hideRadio();
  }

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
    bg.fillRoundedRect(10, 512, 372, 384, 10);
    bg.lineStyle(1.2, 0x5fe8ff, 0.55);
    bg.strokeRoundedRect(10, 512, 372, 384, 10);
    c.add(bg);

    const bars = this.add.graphics();
    c.add(bars);
    const head = this.text(22, 520, '', 9, '#c7d6e8', { mono: true, lineSpacing: 2, wrapWidth: 348 });
    const txt = this.text(22, 634, '', 9, '#8dffc4', { mono: true, lineSpacing: 2, wrapWidth: 348 });
    const paused = this.text(370, 522, '[TELEMETRY PAUSED]', 8, '#ffd76a', {
      mono: true, bold: true, origin: [1, 0],
    }).setVisible(false);
    c.add([head, txt, paused]);
    c.add(this.text(22, 876, 'F9 切换 AI 大脑 / 物理调试', 9, '#5f7597'));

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
      + `HP ${m.enemyHpMult.toFixed(2)} | ELITE ${Math.round(m.eliteChance * 100)}% | REWARD ${m.rewardMult.toFixed(2)}\n`
      + `${d.evoLabel}${d.lockOn ? '  [LOCK_ON]' : ''}  HP×${d.evoHpMult.toFixed(2)}  护盾概率 ${Math.round(d.evoEliteShieldChance * 100)}%  突袭×${d.evoRushMult.toFixed(2)}${d.evoLastCounter ? `  ${d.evoLastCounter}` : ''}`,
    );
    const pb = this.gs?.playerBullets?.countActive() ?? 0;
    const eb = this.gs?.enemyBullets?.countActive() ?? 0;
    const loot = this.state?.loot;
    const copilotSec = loot?.copilotSec ?? 0;
    const autoState = !loot
      ? '—'
      : loot.batteryState === 'active' ? '托管中'
        : loot.batteryState === 'manual' ? '手动接管'
          : loot.batteryState === 'ready' ? '就绪[E]' : '电量不足';
    const autoQuota = `${loot?.autopilotQuotaLeft ?? d.autopilotQuotaLeft}/${loot?.autopilotQuotaTotal ?? d.autopilotQuotaTotal}`;
    const awaken = s ? `${s.awaken.label || '—'} ${s.awaken.tier > 0 ? `MK-${s.awaken.tier}` : '未觉醒'} ${s.awaken.tier < 3 ? `${s.awaken.charge}/${Math.max(1, s.awaken.need)}` : 'MAX'}` : '—';
    const perkLine = s ? `强化 ${s.perks.count} 卡 / ${s.perks.stacks} 层 · 觉醒 ${awaken}` : '';
    const owned = this.gs?.perks ? this.gs.perks.ownedSummary() : '';
    const ownedShort = owned.length > 44 ? `${owned.slice(0, 44)}…` : owned;
    const biasVal = d.biasValue;
    // V3 closed-loop lines: power index / PI meatiness / TTK / entry-armor blocks / tactic
    const v3Power = `V3 PWR ×${d.playerPower.toFixed(1)} | HP MULT ×${m.enemyHpMult.toFixed(2)} (PI ${d.hpPi >= 0 ? '+' : ''}${d.hpPi.toFixed(2)}) | T3: ${d.t3Active}/${d.t3Cap}`;
    const v3Ttk = `V3 AVG TTK: ${d.avgTtlMs >= 0 ? `${(d.avgTtlMs / 1000).toFixed(2)}s` : '—'} / 目标 ${(d.targetTtlMs / 1000).toFixed(2)}s | OFFSCR 挡弹: ${d.offscreenBlocked}`;
    const v3Tactic = `V3 TACTIC: ${d.tactic}${d.tacticLabel ? ` (${d.tacticLabel})` : ''} | EMPTY: ${d.emptySec.toFixed(1)}s | 敌 ${d.activeEnemies}`;
    txt.setText(
      `LOOT BUDGET ${Math.round(d.budget)}/${Math.round(d.budgetMax)}  ACT预算 ${d.actBudgetLeft}/${d.actBudgetMax}  PITY U:${d.pityUpgradeSec.toFixed(0)}s S:${d.pitySustainSec.toFixed(0)}s\n`
      + `BULLETS P:${pb} / E:${eb}   1UP ${d.oneUpLeft}/${d.oneUpTotal}   ACT ${d.actNumber}${d.overtimeLevel > 0 ? ` OT-${d.overtimeLevel}` : ''}\n`
      + `COPILOT ${copilotSec.toFixed(1)}s   AUTO ${autoState}   配额 ${autoQuota}\n`
      + `RANK: ${d.scoreRank} (${Math.round(d.normPerMin / 1000)}k/m) | REQ: ${d.reqPoints} (+${d.hoardPct}%) | BATT: ${(d.batteryMs / 1000).toFixed(1)}/${(d.batteryMaxMs / 1000).toFixed(1)}s | MS#${d.milestoneIndex + 1}: ${(d.milestoneProgress / 1000).toFixed(1)}k/${(d.nextMilestone / 1000).toFixed(1)}k\n`
      + `${v3Power}\n`
      + `${v3Ttk}\n`
      + `${v3Tactic}\n`
      // V2 live params: missile turn / scatter / buff duration / tier / blitz / stance / shields
      + `V2 导弹转向 ×${d.missileTurn.toFixed(2)} (上限1.60) | 散偏 ±${d.scatterDeg.toFixed(0)}° | 增益持续 ×${d.buffDur.toFixed(2)}\n`
      + `V2 敌方梯队 ≤T${d.enemyTier} (T3存活 ${d.t3Active}) | 突袭 ${d.blitzTriggered}/${d.blitzPlanned} | 表态 ${d.biasLabel} ${biasVal >= 0 ? '+' : ''}${biasVal.toFixed(2)}\n`
      + `V2 护盾 敌 ${d.enemyShieldHpSample}pt/${d.enemyShieldTtlSec.toFixed(0)}s · 我 ${d.playerShieldTtlSec.toFixed(0)}s\n`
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
      [EVENTS.PREFERENCE_PROMPT, this.onPreferencePrompt],
      [EVENTS.SHOP_OPEN, this.onShopOpen],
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
    // v2.0 SCORE-driven HUD: golden milestone bar / rank badge / REQ hoard badge
    const sr = s.scoreRewards;
    const msNext = Math.max(1, sr.milestoneNext);
    const msFrac = clamp(sr.milestoneProgress / msNext, 0, 1);
    this.milestoneBarFill.setScale(Math.max(0.0001, msFrac), 1);
    this.milestoneBarFill.setFillStyle(sr.rank === 'SS' ? 0xfff0b8 : 0xffd76a, 1);
    const rankColor = sr.rank === 'SS' ? '#fff0b8' : sr.rank === 'S' ? '#ffd76a' : sr.rank === 'A' ? '#ffc857' : sr.rank === 'B' ? '#7ef5ff' : '#8aa2bd';
    const rankBorder = sr.rank === 'SS' ? 0xffe9a8 : sr.rank === 'S' ? 0xffd76a : sr.rank === 'A' ? 0xffb347 : sr.rank === 'B' ? 0x5fe8ff : 0x4a5a70;
    const rankBg = sr.rank === 'SS' ? 0x3a2410 : sr.rank === 'S' ? 0x2c220e : sr.rank === 'A' ? 0x2a200c : sr.rank === 'B' ? 0x0c2634 : 0x18202f;
    this.rankBadgeText.setText(sr.rank);
    this.rankBadgeText.setColor(rankColor);
    if (sr.rank === 'S' || sr.rank === 'SS') {
      this.rankBadgeText.setShadow(0, 0, rankColor, sr.rank === 'SS' ? 9 : 6, true, true);
    } else {
      this.rankBadgeText.setShadow(0, 0, '#000000', 0, false, false);
    }
    const rg = this.rankBadgeGfx;
    rg.clear();
    rg.fillStyle(rankBg, 0.92);
    rg.fillRoundedRect(133, 45, 28, 18, 5);
    rg.lineStyle(sr.rank === 'SS' ? 1.8 : 1.2, rankBorder, sr.rank === 'S' || sr.rank === 'SS' ? 0.95 : 0.65);
    rg.strokeRoundedRect(133, 45, 28, 18, 5);
    this.setText(this.reqBadgeText, `REQ ${sr.reqPoints} +${sr.hoardPct}%`);
    this.reqBadgeText.setColor(sr.reqPoints > 0 ? '#ffd76a' : '#7d8fa8');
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
      this.setText(this.phaseLabelText, '十五大首领连战 · 终极试炼');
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

    // AI AUTO battery pool button: shows aiBatteryMs / maxBatteryMs + state label
    const auto = s.loot;
    const battSec = Math.max(0, auto.batteryMs / 1000).toFixed(1);
    const battMaxSec = Math.max(1, auto.batteryMaxMs / 1000).toFixed(1);
    const autoStatus = `${battSec}/${battMaxSec}`;
    let autoColor = '#6f829b';
    let autoStroke = 0x3a4a60;
    let autoAlpha = 0.65;
    let autoFill = 0x0a1120;
    let autoHint = '电量不足';
    let hintColor = '#7a8aa0';
    if (auto.batteryState === 'active') {
      autoColor = '#7ef5ff';
      autoStroke = 0x56f7ff;
      autoAlpha = 0.95;
      autoFill = 0x081a34;
      autoHint = '托管中';
      hintColor = '#7ef5ff';
    } else if (auto.batteryState === 'manual') {
      autoColor = '#ffd76a';
      autoStroke = 0xffc857;
      autoAlpha = 0.95;
      autoFill = 0x2a220e;
      autoHint = '接管中';
      hintColor = '#ffd76a';
    } else if (auto.batteryState === 'ready') {
      autoColor = '#8dffc4';
      autoStroke = 0x5cff9d;
      autoAlpha = 0.95;
      autoFill = 0x082018;
      autoHint = '就绪';
      hintColor = '#8dffc4';
    }
    this.setText(this.aiAutoStatus, autoStatus);
    this.aiAutoStatus.setColor(autoColor);
    if (this.aiAutoStatus.style.fontSize !== '8px') this.aiAutoStatus.setFontSize(8);
    this.aiAutoCircle.setFillStyle(autoFill, 0.94);
    this.aiAutoCircle.setStrokeStyle(2, autoStroke, autoAlpha);
    this.setText(this.aiAutoHint, autoHint);
    this.aiAutoHint.setColor(hintColor);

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

  /**
   * Banner hide pipeline (#3): exactly one banner instance, one wall-clock
   * timer and one deadline. The old implementation skipped hiding when a
   * pause/result state happened to be active at fire time, which left banners
   * on screen forever; the new one always hides and is additionally enforced
   * by `update()` via the wall-clock deadline.
   */
  private clearBannerHideSchedule(): void {
    if (this.bannerHideTimeout !== null) {
      window.clearTimeout(this.bannerHideTimeout);
      this.bannerHideTimeout = null;
    }
    this.bannerDeadline = 0;
  }

  private fadeOutBanner(): void {
    this.clearBannerHideSchedule();
    this.bannerShowTween?.stop();
    this.bannerShowTween = null;
    this.bannerHideTween?.stop();
    this.bannerHideTween = null;
    if (!this.bannerContainer.visible) return;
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
  }

  /** Force-hide immediately (pause / modals / result / restart / shutdown). */
  private hideBanner(): void {
    this.clearBannerHideSchedule();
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
    this.hideRadio();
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

    // center vertically against the live view height (dynamic, #2)
    this.bannerContainer.setPosition(270, GAME_HEIGHT * 0.26 - this.bannerHeight / 2);
    this.bannerContainer.setVisible(true).setAlpha(0).setScale(0.92);
    this.bannerShowTween = this.tweens.add({
      targets: this.bannerContainer,
      alpha: 1,
      scale: 1,
      duration: 220,
      ease: 'Back.easeOut',
    });
    // Wall-clock timer independent from any pausable Phaser clock, hard-capped
    // at 2.5s (#3): even a misbehaving payload can never pin the banner up.
    const duration = Math.min(2500, Math.max(900, payload.duration ?? 2300));
    this.bannerDeadline = Date.now() + duration;
    this.bannerHideTimeout = window.setTimeout(() => {
      this.bannerHideTimeout = null;
      this.fadeOutBanner();
    }, duration);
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
    // Anchor just above the bottom HUD (which sits at height−inset−84) with a 20px gap.
    this.toastContainer.setPosition(270, GAME_HEIGHT - SAFE_BOTTOM - 84 - 20 - h / 2).setVisible(true).setAlpha(1).setScale(0.94);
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
      // Always fade out — skipping here used to leave toasts stuck on screen.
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
    this.hideRadio();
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
    // Canvas modals were replaced by the DOM overlay layer (#1/#2) — always
    // close it so a stuck DOM layer can never swallow gameplay taps.
    domUi.hideModal();
    if (this.modalContainer) {
      this.modalContainer.destroy(true);
      this.modalContainer = null;
    }
    this.modalKind = '';
    this.perkPayload = null;
    this.actPayload = null;
    this.revivePayload = null;
    this.prefPayload = null;
    this.shopPayload = null;
  }

  private onPerkChoices = (payload: PerkChoicePayload): void => {
    if (this.resultShown) return;
    this.closeModal();
    this.hideTransientOverlays();
    this.modalKind = 'perk';
    this.perkPayload = payload;
    audio.playSfx('lootCrystal');
    domUi.showPerkModal(payload, (id) => this.selectPerk(id));
  };

  /**
   * Safety net after every modal choice: a choice must always hand a running,
   * unlocked game back to the player. If a frame later no dialog owns the
   * pause yet GameScene is still frozen / flagged modal-open, force it back.
   * (Never revives a stopped scene — only acts while GameScene is paused.)
   */
  private ensureGameplayResumed(): void {
    window.setTimeout(() => {
      if (this.modalKind || this.pauseShown || this.resultShown) return; // another dialog took over
      const gs = this.gs;
      if (!gs || !gs.run || gs.run.gameOver || gs.run.finished) return;
      if (this.scene.isPaused('GameScene')) {
        gs.modalOpen = false;
        if (gs.input) gs.input.enabled = true;
        gs.player?.cancelDrag();
        this.scene.resume('GameScene');
        return;
      }
      // Scene is running: make sure no stale modal flag / input lock survives.
      if (gs.modalOpen) {
        gs.modalOpen = false;
        if (gs.input) gs.input.enabled = true;
        gs.player?.cancelDrag();
      }
    }, 160);
  }

  private selectPerk(id: string): void {
    if (this.modalKind !== 'perk' || !this.perkPayload) return;
    const choice = this.perkPayload.choices.find((c) => c.id === id);
    if (!choice) return;
    audio.playSfx('click');
    this.closeModal();
    if (this.gs) {
      // Resume unconditionally: a no-op when the scene is already running, and
      // it guarantees a modal choice can never leave GameScene frozen.
      this.scene.resume('GameScene');
      this.gs.onPerkPicked(id);
    }
    this.ensureGameplayResumed();
  }

  private onActChoice = (payload: ActChoicePayload): void => {
    if (this.resultShown) return;
    this.closeModal();
    this.hideTransientOverlays();
    this.modalKind = 'act';
    this.actPayload = payload;
    audio.playSfx('radioCall');
    domUi.showActModal(payload, (choice) => this.chooseAct(choice));
  };

  private chooseAct(choice: 'final' | 'overtime'): void {
    if (this.modalKind !== 'act' || !this.actPayload) return;
    audio.playSfx('click');
    this.closeModal();
    if (this.gs) {
      this.scene.resume('GameScene');
      this.gs.onActChoice(choice);
    }
    this.ensureGameplayResumed();
  }

  private onRevivePrompt = (payload: RevivePromptPayload): void => {
    if (this.resultShown) return;
    this.closeModal();
    this.modalKind = 'revive';
    this.revivePayload = payload;
    audio.playSfx('warning');
    domUi.showReviveModal(payload, (accept) => this.chooseRevive(accept));
  };

  private onPreferencePrompt = (payload: PreferencePromptPayload): void => {
    if (this.resultShown) return;
    this.closeModal();
    this.hideTransientOverlays();
    this.modalKind = 'pref';
    this.prefPayload = payload;
    audio.playSfx('radioCall');
    domUi.showPreferenceModal(payload, (choice) => this.choosePreference(choice));
  };

  private choosePreference(choice: 'lower' | 'maintain' | 'raise'): void {
    if (this.modalKind !== 'pref' || !this.prefPayload) return;
    audio.playSfx('click');
    this.closeModal();
    if (this.gs) {
      this.scene.resume('GameScene');
      this.gs.onPreferencePicked(choice);
    }
    this.ensureGameplayResumed();
  }

  /* ---- v2.0 军功补给站 modal ---- */

  private onShopOpen = (payload: ShopPayload): void => {
    if (this.resultShown) return;
    this.closeModal();
    this.hideTransientOverlays();
    this.modalKind = 'shop';
    this.shopPayload = payload;
    domUi.showShopModal(payload, (id) => this.buyShopItem(id), () => this.closeShop());
  };

  private renderShop(payload: ShopPayload): void {
    this.shopPayload = payload;
    domUi.showShopModal(payload, (id) => this.buyShopItem(id), () => this.closeShop());
  }

  private buyShopItem(id: string): void {
    if (this.modalKind !== 'shop' || !this.shopPayload) return;
    const offer = this.shopPayload.items.find((it) => it.id === id);
    if (!offer || !offer.canBuy) return;
    audio.playSfx('click');
    const next = this.gs?.onShopBuy(id);
    if (next) this.renderShop(next);
  }

  private closeShop(): void {
    if (this.modalKind !== 'shop') return;
    audio.playSfx('click');
    this.closeModal();
    if (this.gs) {
      this.scene.resume('GameScene');
      this.gs.onShopClosed();
    }
    this.ensureGameplayResumed();
  }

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
    } else if (this.modalKind === 'pref') {
      if (n === 1) this.choosePreference('lower');
      else if (n === 2) this.choosePreference('maintain');
      else if (n === 3) this.choosePreference('raise');
    } else if (this.modalKind === 'act') {
      if (n === 1) this.chooseAct('final');
      else if (n === 2) this.chooseAct('overtime');
    } else if (this.modalKind === 'revive') {
      if (n === 1) this.chooseRevive(true);
      else if (n === 2) this.chooseRevive(false);
    } else if (this.modalKind === 'shop' && this.shopPayload) {
      const offer = this.shopPayload.items[n - 1];
      if (offer) this.buyShopItem(offer.id);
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
    this.hideTransientOverlays();
    if (!auto) {
      this.scene.pause('GameScene');
    }
    audio.pauseBgm();
    // DOM overlay (#1/#2): vector-crisp text + 100% reliable taps on every device.
    const st = this.state;
    const stageLine = st
      ? `${this.modeDisplay(st.mode)} · ${st.stageLabel} · ${st.act.label} · 本关 ${this.fmtMMSS(st.act.stageElapsedMs)} / ${st.act.durationLabel}`
      : '';
    domUi.showPause(
      { score: st?.score ?? 0, stageLine, auto, muted: audio.muted, quality: quality.tier },
      {
        onResume: () => this.hidePauseOverlay(true),
        onRestart: () => {
          this.hidePauseOverlay(false);
          audio.resumeBgm();
          this.scene.resume('GameScene');
          this.gs?.restartCurrentFromPause();
        },
        onExit: () => {
          this.hidePauseOverlay(false);
          audio.resumeBgm();
          this.scene.resume('GameScene');
          this.gs?.exitToTitle();
        },
        onToggleMute: () => this.toggleMute(),
        onQualityChange: (tier) => {
          // Live switch while paused: GameScene stays frozen, but lighting,
          // filters, ribbons, audio mix and background grading update at once.
          audio.unlock();
          audio.playSfx('click');
          quality.setTier(tier);
          this.gs?.applyQualitySettings();
        },
      },
    );
  }

  private hidePauseOverlay(resume: boolean): void {
    if (!this.pauseShown) return;
    this.pauseShown = false;
    domUi.hidePause();
    if (resume) {
      audio.resumeBgm();
      if (this.gs && this.scene.isPaused('GameScene')) this.scene.resume('GameScene');
      void requestWakeLock();
    }
  }

  private modeDisplay(mode: HudState['mode']): string {
    return mode === 'campaign' ? '战役模式' : mode === 'bossRush' ? 'Boss Rush' : '无尽远征';
  }

  /* ================================================================ */
  /*  Result overlay                                                  */
  /* ================================================================ */

  private onResult = (data: ResultData): void => {
    if (this.resultShown) return;
    this.resultShown = true;
    this.closeModal();
    this.hidePauseOverlay(false);
    this.hideTransientOverlays();
    this.pauseShown = false;
    // Run is over: safe to give the screen lock back to the OS (#11).
    releaseWakeLock();
    domUi.showResult(data, {
      onRetry: () => {
        if (!this.resultShown) return;
        this.resultShown = false;
        domUi.hideResult();
        void requestWakeLock();
        this.gs?.retryFromResult();
      },
      onExit: () => {
        if (!this.resultShown) return;
        this.resultShown = false;
        domUi.hideResult();
        this.gs?.exitToTitle();
      },
    });
  };

  /* ================================================================ */
  /*  Shutdown                                                        */
  /* ================================================================ */

  private handleShutdown(): void {
    this.closeModal();
    this.hidePauseOverlay(false);
    domUi.hideAll();
    this.game.events.off(VIEW_RESIZE_EVENT, this.onViewResize, this);
    for (const { event, fn } of this.bound) {
      this.gs?.events.off(event, fn as (...args: any[]) => void, this);
    }
    this.bound = [];
    const kb = this.input.keyboard;
    for (const { event, fn } of this.keyHandlers) {
      kb?.off(event, fn);
    }
    this.keyHandlers = [];
    this.clearBannerHideSchedule();
    this.toastHideTimer?.remove(false);
    this.warningHideTimer?.remove(false);
    this.aiDebugTimer?.remove(false);
    this.aiDebugTimer = null;
    this.radioHideTimer?.remove(false);
    this.radioHideTimer = null;
  }
}
