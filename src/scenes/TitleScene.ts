import Phaser from 'phaser';
import {
  APP_VERSION,
  BASE_HEIGHT,
  FONT,
  GAME_HEIGHT,
  GAME_WIDTH,
  MONO,
  SAFE_TOP,
  TEXT_RESOLUTION,
  VIEW_RESIZE_EVENT,
  applyTextResolution,
  clamp,
} from '../constants';
import { ALL_STAGES, CAMPAIGN_STAGES } from '../config/stages';
import { getStageVisual } from '../config/stageVisuals';
import { getLocale, onLocaleChange, t, type Locale } from '../i18n';
import { ensureTitleTextures } from '../core/BackgroundArt';
import { HdAssetLoader } from '../core/HdAssetLoader';
import { quality, type QualityTier } from '../core/Quality';
import { audio } from '../systems/AudioManager';
import { storage, type GameMode } from '../systems/Storage';
import { aiDirector, DIFFICULTY_SPECS, type DifficultyMode } from '../systems/AIDirector';
import {
  clearCheckpointData,
  formatCheckpointLabel,
  loadCheckpointData,
  type CheckpointData,
} from '../systems/Checkpoint';
import {
  DURATION_PRESETS,
  formatMMSS,
  getDurationPreset,
  loadDurationPreset,
  resolveDurationPresetId,
  saveDurationPreset,
  type DurationPresetId,
} from '../config/runModes';
import type { GameStartData } from './GameScene';
import { hdTextMirror } from '../ui/hdText';
import { shortStageNameByIndex as shortStageName } from '../config/stageShortNames';
import * as domUi from '../ui/domOverlay';
import { openViewportDiagnostics } from '../ui/ViewportDiagnostics';
import {
  dismissHealthyPlaySplash,
  isHealthySplashSkippedToday,
  showHealthyPlaySplash,
} from '../ui/HealthyPlaySplash';

function stageAccentCss(index: number): string {
  const id = CAMPAIGN_STAGES[index].theme.id;
  let n = 0x5fe8ff;
  try {
    n = getStageVisual(id).themeColor;
  } catch {
    /* fallback cyan */
  }
  return `#${(n & 0xffffff).toString(16).padStart(6, '0')}`;
}

/** 960-design-space vertical layout of the main title column. */
const L = {
  logoY: 74,
  barY: 106,
  enY: 126,
  subY: 148,
  shipY: 228,
  diffY: 352,
  cpY: 416,
  campaignY: 500,
  stageSelY: 588,
  duoY: 669,
  scoresY: 752,
  footer1Y: 852,
  footer2Y: 874,
} as const;

/** Top-bar row (in game px, below the safe-area inset). */
const TOPBAR_Y = 36;

export class TitleScene extends Phaser.Scene {
  /**
   * One-shot guard for ?auto=1 / ?resume=1 boot overrides: consumed on the
   * first title entry of a page load so exiting a run back to the title can
   * never force-start a stale run from leftover URL params.
   */
  private static autoParamsConsumed = false;
  private static rememberedStage: number | null = null;
  private static rememberedPreset: DurationPresetId | null = null;
  private selectedStage = 0;
  private selectedPreset: DurationPresetId = 'min15';
  private starting = false;
  private planetRing!: Phaser.GameObjects.Image;
  private selectorText!: Phaser.GameObjects.Text;
  private selectorHint!: Phaser.GameObjects.Text;
  private campaignStageNo!: Phaser.GameObjects.Text;
  private campaignStageName!: Phaser.GameObjects.Text;
  private muteText!: Phaser.GameObjects.Text;
  private muteSlash!: Phaser.GameObjects.Graphics;
  private diffButtons: { mode: DifficultyMode; bg: Phaser.GameObjects.Graphics; zone: Phaser.GameObjects.Rectangle; label: Phaser.GameObjects.Text }[] = [];
  private diffPillMeta: { mode: DifficultyMode; x: number; y: number; w: number; h: number }[] = [];
  /**
   * GEN label lives BELOW the difficulty bar in create(), while
   * refreshDifficultySelector() reads it during the initial build — on every
   * TitleScene boot after the first this field would still hold the PREVIOUS
   * boot's destroyed Text (frame.data === null). Nullable + reset in create()
   * + scene-guarded at every use site.
   */
  private genText: Phaser.GameObjects.Text | null = null;
  private confirmContainer: Phaser.GameObjects.Container | null = null;
  private confirmOpen = false;
  /** Content wrapper: shifts the 960-tall design canvas to center on taller phones (#2). */
  private contentWrap: Phaser.GameObjects.Container | null = null;
  private topBarC: Phaser.GameObjects.Container | null = null;
  private bgImage: Phaser.GameObjects.Image | null = null;
  private vignette: Phaser.GameObjects.Image | null = null;
  private stageModalOpen = false;
  private settingsOpen = false;
  /** Locale the currently built title screen was rendered with. */
  private appliedLocale: Locale = getLocale();

  constructor() {
    super({ key: 'TitleScene' });
  }

  /** Tears down overlays and rebuilds the whole title in the current locale. */
  private rebuildForLocale(): void {
    this.appliedLocale = getLocale();
    this.settingsOpen = false;
    this.stageModalOpen = false;
    domUi.hideStageSelect();
    domUi.hideTitleSettings();
    this.closeConfirm();
    this.scene.restart();
  }

  create(): void {
    ensureTitleTextures(this);
    this.appliedLocale = getLocale();
    this.starting = false;
    this.confirmOpen = false;
    this.confirmContainer = null;
    this.contentWrap = null;
    this.topBarC = null;
    this.stageModalOpen = false;
    this.settingsOpen = false;
    // A previous boot may have been torn down while the overwrite-confirm
    // dialog was open; never leave the page-level flag behind.
    document.body.classList.remove('kb-confirm-open');
    // genText is re-assigned later in create(); drop the previous boot's
    // destroyed Text reference before refreshDifficultySelector touches it.
    this.genText = null;
    this.selectedStage = clamp(TitleScene.rememberedStage ?? storage.data.unlockedStage, 0, CAMPAIGN_STAGES.length - 1);
    this.prefetchSelectedStageHd();
    this.diffButtons = [];
    this.diffPillMeta = [];
    domUi.hideStageSelect();
    domUi.hideTitleSettings();

    const params = new URLSearchParams(window.location.search);
    // ?auto=1 / ?resume=1 are one-shot boot overrides for automated QA and the
    // WebGL recovery flow. They must only apply on the FIRST title entry of a
    // page load: otherwise exiting a run back to the title (pause/result menu)
    // instantly re-reads the stale params and force-starts a new run.
    const allowAutoParams = !TitleScene.autoParamsConsumed;
    TitleScene.autoParamsConsumed = true;
    const urlPreset = params.get('preset');
    this.selectedPreset = urlPreset ? resolveDurationPresetId(urlPreset) : (TitleScene.rememberedPreset ?? loadDurationPreset());
    if (urlPreset) saveDurationPreset(this.selectedPreset);
    const checkpoint = loadCheckpointData();

    const W = GAME_WIDTH;
    const H = GAME_HEIGHT;

    // ---- background (stretched to cover the full dynamic view height) ----
    const bg = this.add.image(W / 2, H / 2, 'title_bg').setDepth(0);
    bg.setDisplaySize(W, H);
    this.bgImage = bg;
    const starEmitter = this.add.particles(0, -20, 'dot', {
      x: { min: 0, max: W },
      y: 0,
      speedX: { min: -8, max: 8 },
      speedY: { min: 45, max: 110 },
      lifespan: 8500,
      scale: { start: 0.42, end: 0.08 },
      alpha: { start: 0.7, end: 0.15 },
      tint: [0xffffff, 0x9fdcff, 0xc9b8ff],
      frequency: 95,
      quantity: 1,
      maxAliveParticles: 70,
      blendMode: 'ADD',
    }).setDepth(1);
    const vignette = this.add.image(W / 2, H / 2, 'vignette').setDepth(2).setAlpha(0.42);
    vignette.setDisplaySize(W, H);
    this.vignette = vignette;

    /* ================================================================ */
    /*  Top bar: sigil text + ⚙ settings pill + ♪ mute (safe-area top)   */
    /* ================================================================ */
    const top = this.add.container(0, SAFE_TOP).setDepth(8);
    this.topBarC = top;

    // Left sigil line: sits right of the website back pill (← 官网) so the two
    // never overlap, and well left of the ⚙ pill on the right.
    const meta = this.add.text(126, TOPBAR_Y, 'KARMAN BREACH // ARCADE SHOOTER', {
      fontFamily: MONO, fontSize: '9px', color: '#6f8db0', fontStyle: 'bold',
    }).setOrigin(0, 0.5).setDepth(5);
    meta.setLetterSpacing(1.2);
    top.add(meta);

    // ⚙ 设置 / 说明 pill (low-frequency options live in a DOM modal).
    const pillW = 132;
    const pillH = 48;
    const pillX = 472 - pillW;
    const pillY = TOPBAR_Y;
    const pillG = this.add.graphics().setDepth(4);
    pillG.fillStyle(0x0b1a30, 0.86);
    pillG.fillRoundedRect(pillX, pillY - pillH / 2, pillW, pillH, 14);
    pillG.lineStyle(1.4, 0x5fe8ff, 0.42);
    pillG.strokeRoundedRect(pillX, pillY - pillH / 2, pillW, pillH, 14);
    const pillT = this.add.text(pillX + pillW / 2, pillY, t('title.settingsPill'), {
      fontFamily: FONT, fontSize: '13px', fontStyle: 'bold', color: '#cfeaff',
    }).setOrigin(0.5).setDepth(5);
    const pillZone = this.add.rectangle(pillX + pillW / 2, pillY, pillW, 56, 0xffffff, 0.001).setDepth(7).setInteractive({ useHandCursor: true });
    pillZone.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, event: Phaser.Types.Input.EventData) => {
      event.stopPropagation();
      this.openSettings();
    });
    top.add([pillG, pillT, pillZone]);

    // ♪ mute round button (52×52 visual, 60×60 hit).
    const muteX = 510;
    const muteY = TOPBAR_Y;
    const muteG = this.add.circle(muteX, muteY, 23, 0x0b1a30, 0.86).setStrokeStyle(1.5, 0x5fe8ff, 0.45).setDepth(4);
    this.muteText = this.add.text(muteX, muteY - 1, '♪', {
      fontFamily: FONT, fontSize: '23px', fontStyle: 'bold', color: '#dff4ff',
    }).setOrigin(0.5).setDepth(5);
    this.muteSlash = this.add.graphics().setDepth(6);
    const muteZone = this.add.rectangle(muteX, muteY, 60, 60, 0xffffff, 0.001).setDepth(7).setInteractive({ useHandCursor: true });
    muteZone.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, event: Phaser.Types.Input.EventData) => {
      event.stopPropagation();
      audio.unlock();
      const muted = audio.toggleMuted();
      this.refreshMute(muted);
      if (!muted) {
        audio.playSfx('click');
        audio.startBgm('title');
      }
    });
    top.add([muteG, this.muteText, this.muteSlash, muteZone]);
    this.refreshMute(audio.muted);

    /* ================================================================ */
    /*  Logo block                                                       */
    /* ================================================================ */
    const titleY = L.logoY;
    const logoA = t('title.logoA');
    const logoB = t('title.logoB');
    const latinLogo = !/[\u3000-\u9fff\uac00-\ud7af]/.test(logoA + logoB);
    const logoSize = latinLogo ? 46 : (logoA.length + logoB.length > 7 ? 48 : 58);
    const t1 = this.add.text(0, titleY, logoA, {
      fontFamily: FONT, fontSize: `${logoSize}px`, fontStyle: 'bold', color: '#f4fbff', stroke: '#040d24', strokeThickness: 10,
    }).setOrigin(0, 0.5).setDepth(5);
    const t2 = this.add.text(0, titleY, logoB, {
      fontFamily: FONT, fontSize: `${logoSize}px`, fontStyle: 'bold', color: '#5fe8ff', stroke: '#040d24', strokeThickness: 10,
    }).setOrigin(0, 0.5).setDepth(5);
    t1.setShadow(0, 5, '#020612', 10, true, true);
    t2.setShadow(0, 5, '#020612', 10, true, true);
    // Shrink the two-piece logo until it fits comfortably inside the stage
    // (Korean / Japanese long transliterations and wide Latin titles).
    let fitSize = logoSize;
    let totalW = t1.width + t2.width + 4;
    while (totalW > 486 && fitSize > 24) {
      fitSize -= 2;
      t1.setFontSize(`${fitSize}px`);
      t2.setFontSize(`${fitSize}px`);
      totalW = t1.width + t2.width + 4;
    }
    const startX = Math.max(10, (W - totalW) / 2);
    t1.setX(startX);
    t2.setX(startX + t1.width + 4);

    const lineG = this.add.graphics().setDepth(5);
    lineG.fillStyle(0x5fe8ff, 0.75);
    lineG.fillRect(startX + 2, L.barY, totalW * 0.38, 3);
    lineG.fillStyle(0xa78bfa, 0.75);
    lineG.fillRect(startX + totalW * 0.38 + 6, L.barY, totalW * 0.62 - 8, 3);
    lineG.fillStyle(0xffffff, 0.9);
    lineG.fillCircle(W / 2, L.barY + 1.5, 3.2);

    const en = this.add.text(W / 2, L.enY, 'KARMAN BREACH', {
      fontFamily: MONO, fontSize: '19px', fontStyle: 'bold', color: '#5fe8ff', stroke: '#04102a', strokeThickness: 5,
    }).setOrigin(0.5).setDepth(5);
    en.setLetterSpacing(5);
    const subText = t('title.tagline');
    const sub = this.add.text(W / 2, L.subY, subText, {
      fontFamily: FONT, fontSize: /[\u4e00-\u9fff]/.test(subText) ? '11.5px' : '10.5px', color: '#aac0db',
      align: 'center', wordWrap: { width: 500, useAdvancedWrap: true },
    }).setOrigin(0.5).setDepth(5);

    // ---- idle player fighter over orbit ring ----
    this.planetRing = this.add.image(W / 2, L.shipY, 'title_planet_ring').setScale(0.42).setAlpha(0.95).setDepth(2);
    const cloud = this.add.image(W / 2, L.shipY + 2, 'cloud').setScale(1.6, 1.7).setTint(0x2fbfff).setAlpha(0.34).setBlendMode(Phaser.BlendModes.ADD).setDepth(3);
    const ship = this.add.image(W / 2, L.shipY, 'player').setScale(0.86).setDepth(5);
    HdAssetLoader.init(this);
    HdAssetLoader.applyTexture(ship, 'player');
    this.tweens.add({
      targets: ship,
      y: L.shipY - 8,
      duration: 1700,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });
    const exhaust = this.add.particles(0, 0, 'dot', {
      speedY: { min: 90, max: 190 },
      speedX: { min: -22, max: 22 },
      lifespan: { min: 260, max: 500 },
      scale: { start: 0.6, end: 0 },
      alpha: { start: 0.8, end: 0 },
      tint: [0x7ef5ff, 0x4fb8ff, 0xffc857],
      frequency: 26,
      quantity: 1,
      blendMode: 'ADD',
      maxAliveParticles: 40,
    }).setDepth(4).startFollow(ship, 0, 30);

    /* ================================================================ */
    /*  AI difficulty — three big thumb-friendly capsules (58px tall)    */
    /* ================================================================ */
    this.buildDifficultyPills(L.diffY);

    /* ================================================================ */
    /*  Checkpoint continue banner / auto-save hint                      */
    /* ================================================================ */
    this.buildCheckpointRow(L.cpY, checkpoint);

    /* ================================================================ */
    /*  Primary CTA: 战役远征 + current-stage badge                       */
    /* ================================================================ */
    this.buildCampaignCard(L.campaignY);

    /* ================================================================ */
    /*  出征关卡 — opens the 15-stage route select modal                 */
    /* ================================================================ */
    this.buildStageSelectButton(L.stageSelY);

    /* ================================================================ */
    /*  Secondary modes: 首领连战 / 无尽远征 (two large cards)            */
    /* ================================================================ */
    this.buildDuoCard(
      16, L.duoY, 250, 84, t('title.bossRush'), t('title.bossRushEn'), t('title.bossRushDesc'),
      0xffc857, '#ffc857', 'B', () => {
        if (this.confirmOpen || this.starting) return;
        this.startGame('bossRush', 0);
      },
    );
    this.buildDuoCard(
      274, L.duoY, 250, 84, t('title.endless'), t('title.endlessEn'), t('title.endlessDesc'),
      0xc4b5fd, '#c4b5fd', '∞', () => {
        if (this.confirmOpen || this.starting) return;
        this.startGame('endless', 0);
      },
    );

    /* ================================================================ */
    /*  Best scores — one compact three-column strip                     */
    /* ================================================================ */
    this.buildScoreStrip(L.scoresY);

    /* ================================================================ */
    /*  Footer                                                           */
    /* ================================================================ */
    const clearedBits: string[] = [];
    if (storage.data.campaignCleared) clearedBits.push(t('title.clearedCampaign'));
    if (storage.data.exCleared) clearedBits.push(t('title.clearedEx'));
    if (storage.data.bossRushCleared) clearedBits.push(t('title.clearedRush'));
    const foot = clearedBits.length > 0
      ? t('title.footerCleared', { version: APP_VERSION, bits: clearedBits.join(' · ') })
      : t('title.footer', { version: APP_VERSION });
    const footText = this.add.text(W / 2, L.footer1Y, foot, {
      fontFamily: MONO, fontSize: '9.5px', color: '#93b0d0',
    }).setOrigin(0.5).setDepth(5);
    const tipText = this.add.text(W / 2, L.footer2Y, t('title.footerTip'), {
      fontFamily: FONT, fontSize: '10px', color: '#a9c4e2',
    }).setOrigin(0.5).setDepth(5);
    this.genText = this.add.text(524, L.footer2Y, `GEN #${aiDirector.profile.generation}`, {
      fontFamily: MONO, fontSize: '8.5px', color: '#5f7597',
    }).setOrigin(1, 0.5).setDepth(5);

    // ---- viewport forensics easter egg: tap the footer version 5× ----
    // Mobile users have no F9 key; 5 consecutive taps on the footer version
    // line open the read-only iOS viewport diagnostics panel.
    const vpZone = this.add.rectangle(W / 2, L.footer1Y, 380, 64, 0xffffff, 0.001).setDepth(7).setInteractive();
    let vpTapCount = 0;
    let vpLastTapAt = 0;
    vpZone.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, event: Phaser.Types.Input.EventData) => {
      event.stopPropagation();
      const now = performance.now();
      vpTapCount = now - vpLastTapAt > 1400 ? 1 : vpTapCount + 1;
      vpLastTapAt = now;
      if (vpTapCount >= 5) {
        vpTapCount = 0;
        audio.playSfx('click');
        openViewportDiagnostics(this.game);
      }
    });

    /* ---- audio unlock ---- */
    audio.startBgm('title');
    if (!audio.isUnlocked) {
      this.input.once('pointerdown', () => {
        audio.unlock();
        if (!this.starting) audio.startBgm('title');
      });
    }

    this.cameras.main.fadeIn(300, 3, 5, 15);

    // Task #2: render every title-screen text at 2~3x for high-DPR sharpness.
    applyTextResolution(this);

    // Wrap the main column in a container so the 960-tall design layout is
    // vertically centered on taller phones (540x1171) (#2). The top bar stays
    // pinned to the safe-area inset instead of floating down with the column.
    const topBarMembers = new Set<Phaser.GameObjects.GameObject>([top]);
    this.contentWrap = this.add.container(0, this.wrapOffset());
    const wrapChildren = this.children.list.filter(
      (child) =>
        child !== bg
        && child !== vignette
        && child !== starEmitter
        && child !== exhaust
        && child !== this.contentWrap
        && !topBarMembers.has(child),
    );
    for (const child of wrapChildren) this.contentWrap.add(child);

    // Crisp vector DOM mirror for all canvas text (title, cards, hints, footer).
    hdTextMirror.mount(this);

    /* ---- keyboard shortcuts ---- */
    const kb = this.input.keyboard;
    kb?.on('keydown-LEFT', () => this.onArrow(-1));
    kb?.on('keydown-RIGHT', () => this.onArrow(1));
    kb?.on('keydown-PAGEUP', () => this.onArrow(-5));
    kb?.on('keydown-PAGEDOWN', () => this.onArrow(5));
    kb?.on('keydown-ESC', () => {
      if (this.confirmOpen) this.closeConfirm();
      else if (this.stageModalOpen) this.closeStageModal();
      else if (this.settingsOpen) this.closeSettings();
    });
    kb?.on('keydown-ENTER', () => {
      if (this.stageModalOpen && !this.starting) this.launchStageFromModal(this.selectedStage);
    });

    /* ---- keep full-screen layers glued to the live viewport ---- */
    this.game.events.on(VIEW_RESIZE_EVENT, this.onViewResize, this);
    const offLocale = onLocaleChange(() => {
      // Suspended on the landing site: the RESUME handler catches up instead.
      if (!this.scene.isActive() || this.appliedLocale === getLocale()) return;
      this.rebuildForLocale();
    });
    // Returning from the landing page after switching language there: rebuild
    // the title screen so it never shows the previous language.
    const onResume = () => {
      if (this.appliedLocale !== getLocale()) this.rebuildForLocale();
    };
    this.events.on(Phaser.Scenes.Events.RESUME, onResume);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      offLocale();
      this.events.off(Phaser.Scenes.Events.RESUME, onResume);
      this.game.events.off(VIEW_RESIZE_EVENT, this.onViewResize, this);
      domUi.hideStageSelect();
      domUi.hideTitleSettings();
      dismissHealthyPlaySplash();
      hdTextMirror.setExclusiveRoot(null);
      document.body.classList.remove('kb-confirm-open');
    });

    // optional automated start for local testing: ?auto=1&mode=campaign&stage=2&preset=min15 / ?resume=1
    // (first title entry of this page load only — see allowAutoParams above)
    if (allowAutoParams && params.get('resume') === '1') {
      this.time.delayedCall(250, () => this.continueFromCheckpoint(true));
    } else if (allowAutoParams && params.get('auto')) {
      const modeParam = params.get('mode');
      const mode: GameMode = modeParam === 'bossRush' || modeParam === 'endless' ? modeParam : 'campaign';
      const stage = clamp(Math.floor(Number(params.get('stage') ?? 0)) || 0, 0, CAMPAIGN_STAGES.length - 1);
      this.time.delayedCall(250, () => this.startGame(mode, stage, true));
    }
  }

  update(_time: number, delta: number): void {
    if (this.planetRing) this.planetRing.rotation += 0.00055 * delta;
  }

  private wrapOffset(): number {
    const centered = Math.max(0, (GAME_HEIGHT - BASE_HEIGHT) / 2);
    // Keep the logo block clear of the pinned top bar (settings pill / mute) on
    // short 960-tall desktop frames where there is no vertical centering slack.
    const clearTopBar = SAFE_TOP + 26;
    return Math.max(centered, clearTopBar);
  }

  private onViewResize(): void {
    const W = GAME_WIDTH;
    const H = GAME_HEIGHT;
    this.bgImage?.setDisplaySize(W, H).setPosition(W / 2, H / 2);
    this.vignette?.setDisplaySize(W, H).setPosition(W / 2, H / 2);
    this.topBarC?.setY(SAFE_TOP);
    this.contentWrap?.setY(this.wrapOffset());
  }

  private refreshMute(muted: boolean): void {
    if (!this.muteText?.scene || !this.muteSlash?.scene) return;
    this.muteText.setColor(muted ? '#74879f' : '#dff4ff');
    this.muteSlash.clear();
    if (muted) {
      this.muteSlash.lineStyle(2.6, 0xff5a6a, 0.95);
      this.muteSlash.beginPath();
      this.muteSlash.moveTo(500, TOPBAR_Y + 10);
      this.muteSlash.lineTo(520, TOPBAR_Y - 10);
      this.muteSlash.strokePath();
    }
  }

  /* ---------------------------------------------------------------- */
  /*  AI difficulty pills                                              */
  /* ---------------------------------------------------------------- */

  private buildDifficultyPills(y: number): void {
    const modes: DifficultyMode[] = ['easy', 'normal', 'hard'];
    const w = 162;
    const h = 58;
    const gap = 8;
    const x0 = 16;
    for (let i = 0; i < modes.length; i++) {
      const mode = modes[i];
      const spec = DIFFICULTY_SPECS[mode];
      const x = x0 + i * (w + gap);
      const bg = this.add.graphics().setDepth(4);
      const label = this.add.text(x + w / 2, y, `${spec.label} ${spec.en}`, {
        fontFamily: FONT, fontSize: '15px', fontStyle: 'bold', color: '#c3d3e8',
      }).setOrigin(0.5).setDepth(5);
      const zone = this.add.rectangle(x + w / 2, y, w, h, 0xffffff, 0.001).setDepth(7).setInteractive({ useHandCursor: true });
      zone.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, event: Phaser.Types.Input.EventData) => {
        event.stopPropagation();
        if (this.starting) return;
        aiDirector.setDifficulty(mode);
        audio.unlock();
        audio.playSfx('click');
        this.refreshDifficultySelector();
      });
      this.diffButtons.push({ mode, bg, zone, label });
      this.diffPillMeta.push({ mode, x, y, w, h });
    }
    this.add.text(GAME_WIDTH / 2, y - h / 2 - 12, t('title.diffHint'), {
      fontFamily: FONT, fontSize: '9.5px', color: '#7d9bbd',
    }).setOrigin(0.5).setDepth(5);
    this.refreshDifficultySelector();
  }

  private refreshDifficultySelector(): void {
    const current = aiDirector.profile.difficulty;
    const colorMap: Record<DifficultyMode, number> = { easy: 0x5cff9d, normal: 0x5fe8ff, hard: 0xff5a6a };
    for (const b of this.diffButtons) {
      const meta = this.diffPillMeta.find((m) => m.mode === b.mode);
      if (!meta) continue;
      const active = b.mode === current;
      const color = colorMap[b.mode];
      const { x, y, w, h } = meta;
      b.bg.clear();
      b.bg.fillStyle(active ? color : 0x0b1a30, active ? 0.24 : 0.82);
      b.bg.fillRoundedRect(x, y - h / 2, w, h, 18);
      b.bg.lineStyle(active ? 2.2 : 1.2, color, active ? 0.95 : 0.34);
      b.bg.strokeRoundedRect(x, y - h / 2, w, h, 18);
      if (active) {
        b.bg.fillStyle(color, 0.95);
        b.bg.fillRoundedRect(x + w / 2 - 16, y + h / 2 - 8, 32, 3, 1.5);
      }
      b.label.setColor(active ? '#f4fbff' : '#8aa2bd');
    }
    // scene-guard: a Text from a previous boot is destroyed (scene === null)
    // and must never receive a setText.
    if (this.genText?.scene) this.genText.setText(`GEN #${aiDirector.profile.generation}`);
  }

  /* ---------------------------------------------------------------- */
  /*  Checkpoint continue / overwrite confirm                          */
  /* ---------------------------------------------------------------- */

  private buildCheckpointRow(y: number, cp: CheckpointData | null): void {
    if (cp) {
      const h = 56;
      const g = this.add.graphics().setDepth(4);
      g.fillStyle(0xffc857, 0.16);
      g.fillRoundedRect(16, y - h / 2, 508, h, 16);
      g.lineStyle(1.8, 0xffc857, 0.9);
      g.strokeRoundedRect(16, y - h / 2, 508, h, 16);
      g.fillStyle(0xffc857, 0.95);
      g.fillRoundedRect(16, y - h / 2, 6, h, 3);
      const label = formatCheckpointLabel(cp, (ms) => formatMMSS(ms));
      this.add.text(34, y, t('title.cpContinue', { label }), {
        fontFamily: FONT, fontSize: '14px', fontStyle: 'bold', color: '#ffe9b0',
      }).setOrigin(0, 0.5).setDepth(5);
      this.add.text(510, y, t('title.cpTap'), {
        fontFamily: FONT, fontSize: '10.5px', color: '#ffd76a',
      }).setOrigin(1, 0.5).setDepth(5);
      const zone = this.add.rectangle(270, y, 508, h, 0xffffff, 0.001).setDepth(7).setInteractive({ useHandCursor: true });
      zone.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, event: Phaser.Types.Input.EventData) => {
        event.stopPropagation();
        this.continueFromCheckpoint();
      });
    } else {
      this.add.text(270, y, t('title.cpHint'), {
        fontFamily: FONT, fontSize: '10px', color: '#6f8db0',
      }).setOrigin(0.5, 0.5).setDepth(5);
    }
  }

  /** Continues the persisted campaign checkpoint (public for QA automation). */
  continueFromCheckpoint(auto = false): void {
    if (this.starting) return;
    const cp = loadCheckpointData();
    if (!cp) return;
    this.starting = true;
    if (!auto) audio.unlock();
    audio.playSfx('click');
    this.gateThenEnter({
      mode: cp.mode,
      startStageIndex: cp.orderPos,
      resumeCheckpoint: true,
    } satisfies GameStartData, auto);
  }

  private showOverwriteConfirm(cp: CheckpointData): void {
    if (this.confirmOpen) return;
    this.confirmOpen = true;
    const label = formatCheckpointLabel(cp, (ms) => formatMMSS(ms));
    const c = this.add.container(0, 0).setDepth(30);
    // The dim backdrop lives inside contentWrap (which is vertically centered
    // on tall phones), so compensate its local Y and cover the full view height.
    const wrapY = this.contentWrap?.y ?? 0;
    const dim = this.add
      .rectangle(270, GAME_HEIGHT / 2 - wrapY, GAME_WIDTH, GAME_HEIGHT, 0x02040c, 0.82)
      .setInteractive();
    dim.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, event: Phaser.Types.Input.EventData) => event.stopPropagation());
    c.add(dim);
    const g = this.add.graphics();
    g.fillStyle(0x0a1022, 0.98);
    g.fillRoundedRect(44, 340, 452, 260, 20);
    g.lineStyle(1.8, 0xffc857, 0.8);
    g.strokeRoundedRect(44, 340, 452, 260, 20);
    c.add(g);
    c.add(this.add.text(270, 380, t('title.overwriteTitle'), {
      fontFamily: FONT, fontSize: '24px', fontStyle: 'bold', color: '#ffd76a', resolution: TEXT_RESOLUTION,
    }).setOrigin(0.5));
    c.add(this.add.text(270, 428, t('title.overwriteBody', { label }), {
      fontFamily: FONT, fontSize: '12px', color: '#c7d6e8', align: 'center', lineSpacing: 5, resolution: TEXT_RESOLUTION,
    }).setOrigin(0.5));
    const addBtn = (x: number, y: number, w: number, labelText: string, color: number, primary: boolean, onClick: () => void) => {
      const bg = this.add.graphics();
      bg.fillStyle(color, primary ? 0.9 : 0.14);
      bg.fillRoundedRect(x - w / 2, y - 22, w, 44, 12);
      bg.lineStyle(1.4, color, primary ? 1 : 0.7);
      bg.strokeRoundedRect(x - w / 2, y - 22, w, 44, 12);
      const t = this.add.text(x, y, labelText, {
        fontFamily: FONT, fontSize: '14px', fontStyle: 'bold', color: primary ? '#041120' : '#eaf6ff',
        resolution: TEXT_RESOLUTION,
      }).setOrigin(0.5);
      const zone = this.add.rectangle(x, y, w, 44, 0xffffff, 0.001).setInteractive({ useHandCursor: true });
      zone.on('pointerdown', (_p: Phaser.Input.Pointer, _lx: number, _ly: number, event: Phaser.Types.Input.EventData) => {
        event.stopPropagation();
        audio.playSfx('click');
        onClick();
      });
      c.add([bg, t, zone]);
    };
    addBtn(162, 548, 190, t('title.overwriteConfirm'), 0xffc857, true, () => {
      clearCheckpointData();
      this.closeConfirm();
      this.startGame('campaign', this.selectedStage);
    });
    addBtn(378, 548, 170, t('common.cancel'), 0x5fe8ff, false, () => {
      this.closeConfirm();
    });
    this.confirmContainer = c;
    // The confirm dialog is appended to contentWrap, which normally sits at
    // root depth 0 — BELOW the top bar (⚙ settings pill + ♪ mute, root depth
    // 8). Their canvas shells would stay bright above the 0.82 dim backdrop
    // (the DOM text is hidden by hdTextMirror, leaving two empty glowing
    // outlines). Lift the whole content column above the top bar while the
    // dialog is open so the full-height dim covers everything behind it.
    if (this.contentWrap) {
      this.contentWrap.setDepth(40);
      // Keep the confirm dialog aligned with the shifted content canvas (#2).
      this.contentWrap.add(c);
    }
    // The dim already covers the top bar once contentWrap is lifted, but its
    // 0.82 alpha still lets the pill / mute shells ghost through on OLED
    // phones; hide the top bar outright while the confirm is open.
    this.topBarC?.setVisible(false);
    // The fixed DOM ← 官网 pill lives above the canvas (z-index 8500) and is
    // not part of the Phaser scene: flag it hidden like DOM modal layers do.
    document.body.classList.add('kb-confirm-open');
    // DOM-mirrored title text floats above the canvas, so hide every text
    // outside the dialog while it is open — otherwise the backdrop/panel looks
    // transparent with the title text showing through.
    hdTextMirror.setExclusiveRoot(c);
  }

  private closeConfirm(): void {
    this.confirmOpen = false;
    hdTextMirror.setExclusiveRoot(null);
    this.contentWrap?.setDepth(0);
    this.topBarC?.setVisible(true);
    document.body.classList.remove('kb-confirm-open');
    if (this.confirmContainer) {
      this.confirmContainer.destroy(true);
      this.confirmContainer = null;
    }
  }

  /* ---------------------------------------------------------------- */
  /*  Primary cards                                                    */
  /* ---------------------------------------------------------------- */

  private buildCampaignCard(y: number): void {
    const h = 100;
    const accent = 0x5fe8ff;
    const g = this.add.graphics().setDepth(4);
    g.fillStyle(0x081224, 0.9);
    g.fillRoundedRect(16, y - h / 2, 508, h, 20);
    g.fillStyle(accent, 0.14);
    g.fillRoundedRect(16, y - h / 2, 7, h, 3.5);
    g.lineStyle(1.8, accent, 0.7);
    g.strokeRoundedRect(16, y - h / 2, 508, h, 20);
    g.fillStyle(0x0c2740, 0.95);
    g.fillCircle(66, y, 25);
    g.lineStyle(1.8, accent, 0.8);
    g.strokeCircle(66, y, 25);
    // divider before the stage badge
    g.lineStyle(1, 0x2b4a72, 0.8);
    g.beginPath();
    g.moveTo(438, y - 28);
    g.lineTo(438, y + 28);
    g.strokePath();

    this.add.text(66, y, t('title.campaignGlyph'), {
      fontFamily: FONT, fontSize: '23px', fontStyle: 'bold', color: '#5fe8ff',
    }).setOrigin(0.5).setDepth(5);
    this.add.text(104, y - 22, t('title.campaign'), {
      fontFamily: FONT, fontSize: '25px', fontStyle: 'bold', color: '#f4fbff', stroke: '#040a18', strokeThickness: 4,
    }).setOrigin(0, 0.5).setDepth(5);
    this.add.text(104, y + 16, t('title.campaignDesc'), {
      fontFamily: FONT, fontSize: '10.5px', color: '#a9bed8',
    }).setOrigin(0, 0.5).setDepth(5);

    // Current-stage badge (large).
    this.campaignStageNo = this.add.text(480, y - 10, '01', {
      fontFamily: MONO, fontSize: '29px', fontStyle: 'bold', color: '#5fe8ff',
    }).setOrigin(1, 0.5).setDepth(5);
    this.campaignStageName = this.add.text(480, y + 20, '', {
      fontFamily: FONT, fontSize: '13px', fontStyle: 'bold', color: '#eaf6ff',
    }).setOrigin(1, 0.5).setDepth(5);
    this.add.text(506, y, '›', {
      fontFamily: MONO, fontSize: '28px', fontStyle: 'bold', color: '#5fe8ff',
    }).setOrigin(0.5).setDepth(5);

    const zone = this.add.rectangle(270, y, 508, h, 0xffffff, 0.001).setDepth(7).setInteractive({ useHandCursor: true });
    zone.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, event: Phaser.Types.Input.EventData) => {
      event.stopPropagation();
      if (this.confirmOpen || this.starting || this.stageModalOpen || this.settingsOpen) return;
      audio.unlock();
      audio.playSfx('click');
      const cp = loadCheckpointData();
      if (cp) {
        this.showOverwriteConfirm(cp);
      } else {
        this.startGame('campaign', this.selectedStage);
      }
    });
    this.refreshStageSelector();
  }

  private buildStageSelectButton(y: number): void {
    const h = 58;
    const g = this.add.graphics().setDepth(4);
    g.fillStyle(0x0b1a33, 0.92);
    g.fillRoundedRect(16, y - h / 2, 508, h, 16);
    g.lineStyle(1.5, 0x4f88c4, 0.9);
    g.strokeRoundedRect(16, y - h / 2, 508, h, 16);
    this.add.text(34, y, t('title.stageSelect'), {
      fontFamily: FONT, fontSize: '15px', fontStyle: 'bold', color: '#dff4ff',
    }).setOrigin(0, 0.5).setDepth(5);
    this.selectorText = this.add.text(296, y, '', {
      fontFamily: FONT, fontSize: '13.5px', fontStyle: 'bold', color: '#f2fbff',
    }).setOrigin(0.5).setDepth(5);
    this.selectorHint = this.add.text(478, y, '', {
      fontFamily: MONO, fontSize: '10.5px', color: '#9cb6d4',
    }).setOrigin(1, 0.5).setDepth(5);
    this.add.text(508, y, '›', {
      fontFamily: MONO, fontSize: '24px', fontStyle: 'bold', color: '#5fe8ff',
    }).setOrigin(0.5).setDepth(5);
    const zone = this.add.rectangle(270, y, 508, h, 0xffffff, 0.001).setDepth(7).setInteractive({ useHandCursor: true });
    zone.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, event: Phaser.Types.Input.EventData) => {
      event.stopPropagation();
      this.openStageModal();
    });
    this.refreshStageSelector();
  }

  private buildDuoCard(
    x: number,
    y: number,
    w: number,
    h: number,
    title: string,
    en: string,
    desc: string,
    colorNum: number,
    colorCss: string,
    glyph: string,
    onClick: () => void,
  ): void {
    const g = this.add.graphics().setDepth(4);
    g.fillStyle(0x081224, 0.88);
    g.fillRoundedRect(x, y - h / 2, w, h, 18);
    g.fillStyle(colorNum, 0.12);
    g.fillRoundedRect(x, y - h / 2, 6, h, 3);
    g.lineStyle(1.5, colorNum, 0.55);
    g.strokeRoundedRect(x, y - h / 2, w, h, 18);
    g.fillStyle(0x0c1a33, 1);
    g.fillCircle(x + 36, y, 20);
    g.lineStyle(1.6, colorNum, 0.75);
    g.strokeCircle(x + 36, y, 20);
    this.add.text(x + 36, y, glyph, {
      fontFamily: glyph === '∞' ? FONT : MONO, fontSize: '20px', fontStyle: 'bold', color: colorCss,
    }).setOrigin(0.5).setDepth(5);
    this.add.text(x + 64, y - 17, title, {
      fontFamily: FONT, fontSize: '19px', fontStyle: 'bold', color: '#f4fbff', stroke: '#040a18', strokeThickness: 4,
    }).setOrigin(0, 0.5).setDepth(5);
    this.add.text(x + 64, y + 4, en, {
      fontFamily: MONO, fontSize: '7.5px', fontStyle: 'bold', color: colorCss,
    }).setOrigin(0, 0.5).setDepth(5);
    this.add.text(x + 64, y + 19, desc, {
      fontFamily: FONT, fontSize: '9.5px', color: '#a9bed8',
    }).setOrigin(0, 0.5).setDepth(5);
    this.add.text(x + w - 18, y, '›', {
      fontFamily: MONO, fontSize: '26px', fontStyle: 'bold', color: colorCss,
    }).setOrigin(0.5).setDepth(5);
    const zone = this.add.rectangle(x + w / 2, y, w, h, 0xffffff, 0.001).setDepth(7).setInteractive({ useHandCursor: true });
    zone.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, event: Phaser.Types.Input.EventData) => {
      event.stopPropagation();
      if (this.starting || this.stageModalOpen || this.settingsOpen) return;
      audio.unlock();
      audio.playSfx('click');
      onClick();
    });
  }

  private buildScoreStrip(y: number): void {
    const h = 54;
    const g = this.add.graphics().setDepth(4);
    g.fillStyle(0x060f1f, 0.84);
    g.fillRoundedRect(16, y - h / 2, 508, h, 14);
    g.lineStyle(1, 0x1e3556, 0.9);
    g.strokeRoundedRect(16, y - h / 2, 508, h, 14);
    g.lineStyle(1, 0x1b2f4d, 0.9);
    g.beginPath();
    g.moveTo(185, y - 15);
    g.lineTo(185, y + 15);
    g.moveTo(355, y - 15);
    g.lineTo(355, y + 15);
    g.strokePath();
    const bests: [string, GameMode, string, number][] = [
      [t('title.bestCampaign'), 'campaign', '#5fe8ff', 100],
      [t('title.bestRush'), 'bossRush', '#ffc857', 270],
      [t('title.bestEndless'), 'endless', '#c4b5fd', 440],
    ];
    for (const [label, mode, color, x] of bests) {
      this.add.text(x, y - 13, label, { fontFamily: FONT, fontSize: '9.5px', color: '#7d9bbd' }).setOrigin(0.5, 0.5).setDepth(5);
      const val = storage.best(mode);
      this.add.text(x, y + 10, val > 0 ? val.toLocaleString('en-US') : '— —', {
        fontFamily: MONO, fontSize: '16px', fontStyle: 'bold', color,
      }).setOrigin(0.5, 0.5).setDepth(5);
    }
  }

  /* ---------------------------------------------------------------- */
  /*  Stage selection (all 15 stages freely selectable)                */
  /* ---------------------------------------------------------------- */

  private onArrow(dir: number): void {
    if (this.confirmOpen || this.starting) return;
    if (this.stageModalOpen) {
      this.selectStage(this.selectedStage + dir);
      return;
    }
    if (this.settingsOpen) return;
    this.changeStage(dir);
  }

  private changeStage(dir: number): void {
    const prev = this.selectedStage;
    this.selectStage(prev + dir);
    if (this.selectedStage !== prev) {
      this.tweens.add({ targets: this.selectorText, scale: 0.96, duration: 70, yoyo: true });
    }
  }

  /** Selects any of the 15 campaign stages (no unlock clamp — free roam). */
  private selectStage(index: number): void {
    const max = CAMPAIGN_STAGES.length - 1;
    const next = clamp(index, 0, max);
    if (next === this.selectedStage) return;
    this.selectedStage = next;
    TitleScene.rememberedStage = next;
    this.prefetchSelectedStageHd();
    audio.unlock();
    audio.playSfx('click');
    this.refreshStageSelector();
    if (this.stageModalOpen) domUi.setStageSelectSelected(next);
  }

  private refreshStageSelector(): void {
    const idx = clamp(this.selectedStage, 0, CAMPAIGN_STAGES.length - 1);
    const stage = CAMPAIGN_STAGES[idx];
    const shortName = shortStageName(idx);
    // Scene-guards: on the 2nd+ TitleScene boot these fields still hold the
    // previous boot's destroyed Texts until their builders run (buildCampaignCard
    // fires before buildStageSelectButton), and setText on a destroyed canvas
    // throws `drawImage of null` mid-create.
    if (this.selectorText?.scene) {
      const sel = t('title.stageSelectFmt', { no: stage.theme.stageNumber, name: shortName });
      this.selectorText.setText(sel);
      this.selectorText.setFontSize(sel.length > 20 ? 11.5 : 13.5);
    }
    if (this.selectorHint?.scene) this.selectorHint.setText(`${idx + 1} / ${CAMPAIGN_STAGES.length}`);
    if (this.campaignStageNo?.scene) this.campaignStageNo.setText(stage.theme.stageNumber).setColor(stageAccentCss(idx));
    if (this.campaignStageName?.scene) this.campaignStageName.setText(shortName);
  }

  private openStageModal(): void {
    if (this.starting || this.stageModalOpen || this.confirmOpen) return;
    audio.unlock();
    audio.playSfx('click');
    this.stageModalOpen = true;
    const unlocked = clamp(storage.data.unlockedStage, 0, CAMPAIGN_STAGES.length - 1);
    const clearedAll = storage.data.campaignCleared;
    domUi.showStageSelect(
      {
        selected: this.selectedStage,
        items: CAMPAIGN_STAGES.map((s, i) => ({
          index: i,
          no: s.theme.stageNumber,
          name: shortStageName(i),
          en: s.theme.subtitle,
          accent: stageAccentCss(i),
          state: clearedAll || i < unlocked ? 'cleared' : i === unlocked ? 'fresh' : 'challenge',
        })),
      },
      {
        onPick: (index) => this.pickStageFromModal(index),
        onLaunch: (index) => this.launchStageFromModal(index),
        onClose: () => this.closeStageModal(),
      },
    );
  }

  private closeStageModal(): void {
    if (!this.stageModalOpen) return;
    this.stageModalOpen = false;
    domUi.hideStageSelect();
  }

  /**
   * Card tap in the 15-stage grid: adopt the stage as the pending selection.
   * The modal deliberately STAYS OPEN so the player can browse / compare and
   * then confirm with 「直接出发 →」 (or leave with 「关闭返回」). The title
   * selector and stage badge behind the modal update live, and the grid
   * highlights the chosen card + updates the footer's 「当前选中」 label.
   */
  private pickStageFromModal(index: number): void {
    if (!this.stageModalOpen || this.starting) return;
    audio.unlock();
    audio.playSfx('click');
    const next = clamp(index, 0, CAMPAIGN_STAGES.length - 1);
    this.selectedStage = next;
    TitleScene.rememberedStage = next;
    this.prefetchSelectedStageHd();
    this.refreshStageSelector();
    domUi.setStageSelectSelected(next);
    if (this.selectorText?.scene) {
      this.tweens.add({ targets: [this.selectorText, this.campaignStageNo], scale: 1.06, duration: 90, yoyo: true });
    }
  }

  /** 「直接出发」in the grid: start the highlighted stage right away. */
  private launchStageFromModal(index: number): void {
    if (this.starting) return;
    this.stageModalOpen = false;
    domUi.hideStageSelect();
    audio.unlock();
    audio.playSfx('click');
    this.selectedStage = clamp(index, 0, CAMPAIGN_STAGES.length - 1);
    this.refreshStageSelector();
    const cp = loadCheckpointData();
    if (cp) {
      this.showOverwriteConfirm(cp);
    } else {
      this.startGame('campaign', this.selectedStage);
    }
  }

  /* ---------------------------------------------------------------- */
  /*  Settings / help modal                                            */
  /* ---------------------------------------------------------------- */

  private durationHintText(): string {
    const def = getDurationPreset(this.selectedPreset);
    return def.infinite
      ? t('set.durationHintInfinite', { acts: def.guaranteedActs })
      : t('set.durationHintNormal', { acts: def.guaranteedActs, approx: def.approx });
  }

  private settingsState(): domUi.TitleSettingsState {
    return {
      preset: this.selectedPreset,
      durationHint: this.durationHintText(),
      quality: quality.tier,
      lockedCurve: aiDirector.profile.lockedCurve,
      gen: aiDirector.profile.generation,
    };
  }

  private openSettings(): void {
    if (this.starting || this.confirmOpen || this.stageModalOpen) return;
    audio.unlock();
    audio.playSfx('click');
    quality.init();
    this.settingsOpen = true;
    domUi.showTitleSettings(this.settingsState(), {
      onPreset: (id) => {
        this.selectPreset(resolveDurationPresetId(id));
        domUi.updateTitleSettings(this.settingsState());
      },
      onQuality: (tier) => {
        if (tier === 'flagship' || tier === 'balanced' || tier === 'saver') this.selectQuality(tier);
        domUi.updateTitleSettings(this.settingsState());
      },
      onToggleLock: () => {
        aiDirector.setLockedCurve(!aiDirector.profile.lockedCurve);
        audio.unlock();
        audio.playSfx('click');
        this.refreshDifficultySelector();
        domUi.updateTitleSettings(this.settingsState());
      },
      onResetAi: () => {
        this.resetAiProfile();
        domUi.updateTitleSettings(this.settingsState());
      },
      onClose: () => this.closeSettings(),
      onViewportDiagnostics: () => {
        audio.playSfx('click');
        openViewportDiagnostics(this.game);
      },
    });
  }

  private closeSettings(): void {
    if (!this.settingsOpen) return;
    this.settingsOpen = false;
    domUi.hideTitleSettings();
  }

  /* ---------------------------------------------------------------- */
  /*  Settings actions (also used by QA)                               */
  /* ---------------------------------------------------------------- */

  /** Public for QA/automation: persists a duration preset. */
  selectPreset(id: DurationPresetId): void {
    if (this.selectedPreset === id) return;
    this.selectedPreset = id;
    TitleScene.rememberedPreset = id;
    saveDurationPreset(id);
    audio.unlock();
    audio.playSfx('click');
  }

  /** Public for QA: selects and persists a quality tier from the title screen. */
  selectQuality(tier: QualityTier): void {
    audio.unlock();
    audio.playSfx('click');
    quality.setTier(tier);
  }

  private resetAiProfile(): void {
    aiDirector.resetProfile();
    audio.unlock();
    audio.playSfx('click');
    this.refreshDifficultySelector();
    if (this.genText?.scene) this.genText.setText(`GEN #${aiDirector.profile.generation}`);
    const note = this.add.text(GAME_WIDTH / 2, 300, t('title.aiReset'), {
      fontFamily: FONT, fontSize: '12px', color: '#8dffc4', resolution: TEXT_RESOLUTION,
    }).setOrigin(0.5).setDepth(9);
    this.contentWrap?.add(note);
    this.tweens.add({ targets: note, alpha: 0, y: 286, duration: 1400, onComplete: () => note.destroy() });
  }

  private startGame(mode: GameMode, startStageIndex: number, auto = false): void {
    if (this.starting) return;
    this.starting = true;
    if (!auto) audio.unlock();
    audio.playSfx('click');
    this.gateThenEnter({
      mode,
      startStageIndex,
      durationPreset: this.selectedPreset,
    } satisfies GameStartData, auto);
  }

  /**
   * Pre-flight gate between "player pressed start on the title" and the actual
   * `GameScene` boot. By default it shows the skippable「FLIGHT ADVISORY」screen
   * and only calls `enterGameScene()` after the player skipped it or the 12 s
   * countdown elapsed — so GameScene's spawns, stage clock and LOCK_ON never run
   * behind the reading screen.
   *
   * Bypassed for:
   *   - `?splash=0` (explicit disable) and automated boots (`?auto=1` / `?resume=1`)
   *     unless `?splash=1` forces it;
   *   -「今日跳过」pressed earlier today (local YYYY-MM-DD in localStorage).
   * Retries / next-stage / checkpoint revives inside GameScene restart the scene
   * directly and never come through here.
   */
  private gateThenEnter(data: GameStartData, auto: boolean): void {
    const params = new URLSearchParams(window.location.search);
    const disabled = params.get('splash') === '0';
    const forced = params.get('splash') === '1';
    const show = !disabled && (forced || (!auto && !isHealthySplashSkippedToday()));
    if (!show) {
      this.enterGameScene(data);
      return;
    }
    void showHealthyPlaySplash().then(() => {
      if (!this.scene.isActive('TitleScene')) return;
      this.enterGameScene(data);
    });
  }

  /** Warms the HD terrain cache for whichever stage the player is highlighting. */
  private prefetchSelectedStageHd(): void {
    const stage = CAMPAIGN_STAGES[clamp(this.selectedStage, 0, CAMPAIGN_STAGES.length - 1)];
    if (stage) HdAssetLoader.prefetchStage(this, stage.theme.id);
  }

  /** Resolves which stage id GameScene will boot into (null when unknown/random). */
  private enterStageId(data: GameStartData): string | null {
    if (data.resumeCheckpoint) {
      return loadCheckpointData()?.stageId ?? null;
    }
    const mode: GameMode = data.mode ?? 'campaign';
    if (mode === 'endless') return null;
    const order = mode === 'bossRush' ? ALL_STAGES : CAMPAIGN_STAGES;
    const idx = clamp(Math.floor(data.startStageIndex ?? 0), 0, order.length - 1);
    return order[idx]?.theme.id ?? null;
  }

  /** Final hand-off: camera fade-out, HD terrain preload, then boot GameScene. */
  private enterGameScene(data: GameStartData): void {
    const cam = this.cameras.main;
    const targetStageId = this.enterStageId(data);
    if (targetStageId) HdAssetLoader.prefetchStage(this, targetStageId);

    let fadeDone = false;
    let hdDone = !targetStageId;
    let started = false;
    const tryStart = () => {
      if (started || !fadeDone || !hdDone || !this.scene.isActive('TitleScene')) return;
      started = true;
      this.scene.start('GameScene', data);
    };

    cam.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => {
      fadeDone = true;
      tryStart();
    });
    cam.fadeOut(240, 3, 5, 15);
    // Safety net if the fade-complete event is ever swallowed.
    this.time.delayedCall(360, () => {
      fadeDone = true;
      tryStart();
    });

    if (targetStageId) {
      // Wait (bounded) for the target stage's HD map so GameScene builds its
      // background straight from the HD texture — the legacy procedural map
      // must never flash on screen before being swapped out.
      void HdAssetLoader.waitStage(this, targetStageId, 2500).then(() => {
        hdDone = true;
        tryStart();
      });
    }
  }
}
