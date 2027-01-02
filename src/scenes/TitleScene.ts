import Phaser from 'phaser';
import {
  APP_VERSION,
  BASE_HEIGHT,
  FONT,
  GAME_HEIGHT,
  GAME_WIDTH,
  MONO,
  TEXT_RESOLUTION,
  applyTextResolution,
  clamp,
} from '../constants';
import { CAMPAIGN_STAGES } from '../config/stages';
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

export class TitleScene extends Phaser.Scene {
  /**
   * One-shot guard for ?auto=1 / ?resume=1 boot overrides: consumed on the
   * first title entry of a page load so exiting a run back to the title can
   * never force-start a stale run from leftover URL params.
   */
  private static autoParamsConsumed = false;
  private selectedStage = 0;
  private selectedPreset: DurationPresetId = 'min15';
  private starting = false;
  private planetRing!: Phaser.GameObjects.Image;
  private selectorText!: Phaser.GameObjects.Text;
  private selectorHint!: Phaser.GameObjects.Text;
  private leftArrow!: Phaser.GameObjects.Text;
  private rightArrow!: Phaser.GameObjects.Text;
  private muteText!: Phaser.GameObjects.Text;
  private muteSlash!: Phaser.GameObjects.Graphics;
  private diffButtons: { mode: DifficultyMode; bg: Phaser.GameObjects.Graphics; label: Phaser.GameObjects.Text }[] = [];
  private lockBg!: Phaser.GameObjects.Graphics;
  private lockText!: Phaser.GameObjects.Text;
  /**
   * GEN label lives BELOW buildDifficultyBar in create(), while
   * refreshDifficultySelector() reads it during buildDifficultyBar — on every
   * TitleScene boot after the first this field would still hold the PREVIOUS
   * boot's destroyed Text (frame.data === null) and setText() would throw
   * "Cannot read properties of null (reading 'drawImage')", aborting
   * bootScene and freezing the whole game on 返回首页 (exit-to-title).
   * Nullable + reset in create() + scene-guarded at every use site.
   */
  private genText: Phaser.GameObjects.Text | null = null;
  private diffBarTop = 422;
  private qualityButtons: { tier: QualityTier; bg: Phaser.GameObjects.Graphics; label: Phaser.GameObjects.Text; x: number; y: number; w: number }[] = [];
  private durationButtons: { id: DurationPresetId; bg: Phaser.GameObjects.Graphics; label: Phaser.GameObjects.Text; x: number; y: number; w: number }[] = [];
  private durationHint!: Phaser.GameObjects.Text;
  private confirmContainer: Phaser.GameObjects.Container | null = null;
  private confirmOpen = false;
  /** Content wrapper: shifts the 960-tall design canvas to center on taller phones (#2). */
  private contentWrap: Phaser.GameObjects.Container | null = null;

  constructor() {
    super({ key: 'TitleScene' });
  }

  create(): void {
    ensureTitleTextures(this);
    this.starting = false;
    this.confirmOpen = false;
    this.confirmContainer = null;
    this.contentWrap = null;
    // genText is re-assigned later in create(); drop the previous boot's
    // destroyed Text reference before refreshDifficultySelector touches it.
    this.genText = null;
    this.selectedStage = clamp(storage.data.unlockedStage, 0, CAMPAIGN_STAGES.length - 1);
    this.diffButtons = [];
    this.durationButtons = [];
    this.qualityButtons = [];

    const params = new URLSearchParams(window.location.search);
    // ?auto=1 / ?resume=1 are one-shot boot overrides for automated QA and the
    // WebGL recovery flow. They must only apply on the FIRST title entry of a
    // page load: otherwise exiting a run back to the title (pause/result menu)
    // instantly re-reads the stale params and force-starts a new run, which
    // looks like "返回首页无效 / 标题页按钮无响应" to the player.
    const allowAutoParams = !TitleScene.autoParamsConsumed;
    TitleScene.autoParamsConsumed = true;
    const urlPreset = params.get('preset');
    this.selectedPreset = urlPreset ? resolveDurationPresetId(urlPreset) : loadDurationPreset();
    if (urlPreset) saveDurationPreset(this.selectedPreset);
    const checkpoint = loadCheckpointData();

    const W = GAME_WIDTH;
    const H = GAME_HEIGHT;

    // ---- background (stretched to cover the full dynamic view height) ----
    const bg = this.add.image(W / 2, H / 2, 'title_bg').setDepth(0);
    bg.setDisplaySize(W, H);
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

    // ---- top meta & mute ----
    const meta = this.add.text(22, 20, 'KARMAN BREACH // ARCADE SHOOTER', {
      fontFamily: MONO, fontSize: '9px', color: '#6f8db0', fontStyle: 'bold',
    }).setDepth(5);
    meta.setLetterSpacing(1.5);

    this.add.circle(494, 32, 17, 0x0b1a30, 0.85).setStrokeStyle(1.5, 0x5fe8ff, 0.45).setDepth(4);
    this.muteText = this.add.text(494, 31, '♪', {
      fontFamily: FONT, fontSize: '19px', fontStyle: 'bold', color: '#dff4ff',
    }).setOrigin(0.5).setDepth(5);
    this.muteSlash = this.add.graphics().setDepth(6);
    const muteZone = this.add.rectangle(494, 32, 44, 44, 0xffffff, 0.001).setDepth(7).setInteractive({ useHandCursor: true });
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
    this.refreshMute(audio.muted);

    // ---- logo ----
    const titleY = 92;
    const t1 = this.add.text(0, titleY, '卡门线', {
      fontFamily: FONT, fontSize: '64px', fontStyle: 'bold', color: '#f4fbff', stroke: '#040d24', strokeThickness: 11,
    }).setOrigin(0, 0.5).setDepth(5);
    const t2 = this.add.text(0, titleY, '突围', {
      fontFamily: FONT, fontSize: '64px', fontStyle: 'bold', color: '#5fe8ff', stroke: '#040d24', strokeThickness: 11,
    }).setOrigin(0, 0.5).setDepth(5);
    t1.setShadow(0, 5, '#020612', 10, true, true);
    t2.setShadow(0, 5, '#020612', 10, true, true);
    const totalW = t1.width + t2.width + 4;
    const startX = (W - totalW) / 2;
    t1.setX(startX);
    t2.setX(startX + t1.width + 4);

    const lineG = this.add.graphics().setDepth(5);
    lineG.fillStyle(0x5fe8ff, 0.75);
    lineG.fillRect(startX + 2, 130, totalW * 0.38, 3);
    lineG.fillStyle(0xa78bfa, 0.75);
    lineG.fillRect(startX + totalW * 0.38 + 6, 130, totalW * 0.62 - 8, 3);
    lineG.fillStyle(0xffffff, 0.9);
    lineG.fillCircle(W / 2, 131.5, 3.2);

    const en = this.add.text(W / 2, 150, 'KARMAN BREACH', {
      fontFamily: MONO, fontSize: '22px', fontStyle: 'bold', color: '#5fe8ff', stroke: '#04102a', strokeThickness: 5,
    }).setOrigin(0.5).setDepth(5);
    en.setLetterSpacing(6);
    this.add.text(W / 2, 175, '从烈日荒漠，一路打穿到深空。每关 15 分钟起步的长局战役', {
      fontFamily: FONT, fontSize: '11px', color: '#aac0db',
    }).setOrigin(0.5).setDepth(5);

    // ---- idle player fighter over orbit ring ----
    this.planetRing = this.add.image(W / 2, 238, 'title_planet_ring').setScale(0.4).setAlpha(0.95).setDepth(2);
    this.add.image(W / 2, 240, 'cloud').setScale(1.6, 1.7).setTint(0x2fbfff).setAlpha(0.34).setBlendMode(Phaser.BlendModes.ADD).setDepth(3);
    const ship = this.add.image(W / 2, 238, 'player').setScale(0.88).setDepth(5);
    // HD hot-plug: use the high-res hero ship when the manifest provides one.
    HdAssetLoader.init(this);
    HdAssetLoader.applyTexture(ship, 'player');
    this.tweens.add({
      targets: ship,
      y: 230,
      duration: 1700,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });
    this.add.particles(0, 0, 'dot', {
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

    // ---- AI Director difficulty & curve lock ----
    this.buildDifficultyBar(312);

    // ---- Target duration preset (persisted to localStorage; no short-stage option) ----
    this.buildDurationBar(356);

    // ---- Checkpoint continue banner ----
    this.buildCheckpointRow(404, checkpoint);

    // ---- mode cards ----
    this.createModeCard(456, '战役远征', 'CAMPAIGN · 15 STAGES', '十五关长局多幕战役 · 15 分钟起 · 幕末可主动延战 · 每幕自动存档', 0x5fe8ff, '#5fe8ff', '战', () => {
      if (this.confirmOpen) return;
      const cp = loadCheckpointData();
      if (cp) {
        this.showOverwriteConfirm(cp);
      } else {
        this.startGame('campaign', this.selectedStage);
      }
    });
    this.buildStageSelector(504);

    this.createModeCard(554, '首领连战', 'BOSS RUSH · 15 BOSSES', '十五大首领无缝连战 · 初始火力 Lv.3 · 独立排行榜', 0xffc857, '#ffc857', 'B', () => {
      if (this.confirmOpen) return;
      this.startGame('bossRush', 0);
    });
    this.createModeCard(614, '无尽远征', 'ENDLESS LOOP · RANDOM MODIFIERS', '地图随机循环 · 每轮弹幕与密度提升 · 随机词缀', 0xc4b5fd, '#c4b5fd', '∞', () => {
      if (this.confirmOpen) return;
      this.startGame('endless', 0);
    });

    // ---- best scores ----
    const divG = this.add.graphics().setDepth(5);
    divG.lineStyle(1, 0x2b4a72, 0.65);
    divG.beginPath();
    divG.moveTo(40, 660);
    divG.lineTo(500, 660);
    divG.strokePath();
    const bests: [string, GameMode, string, number][] = [
      ['战役最高分', 'campaign', '#5fe8ff', 122],
      ['连战最高分', 'bossRush', '#ffc857', 270],
      ['无尽最高分', 'endless', '#c4b5fd', 418],
    ];
    for (const [label, mode, color, x] of bests) {
      this.add.text(x, 668, label, { fontFamily: FONT, fontSize: '10px', color: '#7d9bbd' }).setOrigin(0.5, 0).setDepth(5);
      const val = storage.best(mode);
      this.add.text(x, 682, val > 0 ? val.toLocaleString('en-US') : '— —', {
        fontFamily: MONO, fontSize: '16px', fontStyle: 'bold', color,
      }).setOrigin(0.5, 0).setDepth(5);
    }
    divG.lineStyle(1, 0x1b2f4d, 0.8);
    divG.beginPath();
    divG.moveTo(196, 668);
    divG.lineTo(196, 704);
    divG.moveTo(344, 668);
    divG.lineTo(344, 704);
    divG.strokePath();

    // ---- controls panel ----
    const panel = this.add.graphics().setDepth(4);
    panel.fillStyle(0x06101f, 0.8);
    panel.fillRoundedRect(34, 714, 472, 74, 14);
    panel.lineStyle(1.2, 0x2d4a72, 0.7);
    panel.strokeRoundedRect(34, 714, 472, 74, 14);
    this.add.text(50, 725, 'PC', { fontFamily: MONO, fontSize: '10px', fontStyle: 'bold', color: '#5fe8ff' }).setDepth(5);
    this.add.text(82, 724, 'WASD / 方向键移动 · 自动连射 · 空格 / X 炸弹 · E 战术托管 · P 暂停', {
      fontFamily: FONT, fontSize: '10px', color: '#c3d3e8',
    }).setDepth(5);
    this.add.text(50, 745, '触屏', { fontFamily: FONT, fontSize: '10px', fontStyle: 'bold', color: '#ff8adf' }).setDepth(5);
    this.add.text(82, 745, '任意位置相对拖拽 · 右下 BOMB / AI AUTO · 强化卡与抉择点击选择', {
      fontFamily: FONT, fontSize: '10px', color: '#c3d3e8',
    }).setDepth(5);
    this.add.text(270, 766, '小判定点 · 擦弹充能炸弹 · 变色水晶满 Lv.6 后继续充能武器觉醒 MK-I~III', {
      fontFamily: FONT, fontSize: '9px', color: '#7d9bbd',
    }).setOrigin(0.5, 0).setDepth(5);

    // ---- graphics quality tier (旗舰 / 均衡 / 省电), persisted to localStorage ----
    quality.init();
    this.buildQualityBar(880);

    // ---- secrets & footer ----
    const secretLine = storage.data.exUnlocked
      ? '★ 全 15 关主线：荒漠 → 枫城 → 深海 → 水晶 → 浮空圣殿 → 深空 → 异星巢穴 → 黑洞视界 → AI 导演矩阵'
      : '★ 全 15 关主线 · 第 10 关「古代浮空圣殿」 · 第 15 关「AI 导演矩阵空间」终极真相';
    this.add.text(W / 2, 800, secretLine, {
      fontFamily: FONT, fontSize: '10px', color: storage.data.exUnlocked ? '#ffd76a' : '#b6d0ec',
    }).setOrigin(0.5).setDepth(5);
    const clearedBits: string[] = [];
    if (storage.data.campaignCleared) clearedBits.push('战役已通关');
    if (storage.data.exCleared) clearedBits.push('EX 已征服');
    if (storage.data.bossRushCleared) clearedBits.push('Boss Rush 已通关');
    const foot = clearedBits.length > 0
      ? `${clearedBits.join(' · ')}  //  v${APP_VERSION} · AI DIRECTOR V3 · PHASER 4`
      : `v${APP_VERSION} · 闭环智能导演 · 入屏保护 · 动态战术反制 · PHASER 4`;
    this.add.text(W / 2, 822, foot, {
      fontFamily: MONO, fontSize: '9px', color: '#93b0d0',
    }).setOrigin(0.5).setDepth(5);
    this.add.text(W / 2, 844, '点击任意位置开启声音 · 支持键盘与触屏 · 每幕击破中 Boss 自动保存检查点', {
      fontFamily: FONT, fontSize: '10px', color: '#a9c4e2',
    }).setOrigin(0.5).setDepth(5);

    // Single AI-profile reset button (#5: the duplicate green one at the right was removed).
    const resetZone = this.add.text(40, 908, '重置 AI 学习档案', {
      fontFamily: FONT, fontSize: '10px', color: '#7d9bbd',
    }).setDepth(6).setInteractive({ useHandCursor: true });
    resetZone.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, event: Phaser.Types.Input.EventData) => {
      event.stopPropagation();
      this.resetAiProfile();
    });
    this.genText = this.add.text(W - 40, 908, `GEN #${aiDirector.profile.generation}`, {
      fontFamily: MONO, fontSize: '9px', color: '#5f7597',
    }).setOrigin(1, 0).setDepth(5);

    // ---- audio unlock ----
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

    // Wrap everything except the full-screen background layers in a content
    // container so the 960-tall design layout is vertically centered when the
    // live view is taller (540x1170 on iPhone-class screens) (#2).
    this.contentWrap = this.add.container(0, (GAME_HEIGHT - BASE_HEIGHT) / 2);
    const wrapChildren = this.children.list.filter(
      (child) => child !== bg && child !== vignette && child !== starEmitter && child !== this.contentWrap,
    );
    for (const child of wrapChildren) this.contentWrap.add(child);

    // Crisp vector DOM mirror for all canvas text (title, cards, hints, footer).
    hdTextMirror.mount(this);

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

  private refreshMute(muted: boolean): void {
    if (!this.muteText) return;
    this.muteText.setColor(muted ? '#74879f' : '#dff4ff');
    this.muteSlash.clear();
    if (muted) {
      this.muteSlash.lineStyle(2.4, 0xff5a6a, 0.95);
      this.muteSlash.beginPath();
      this.muteSlash.moveTo(487, 41);
      this.muteSlash.lineTo(501, 23);
      this.muteSlash.strokePath();
    }
  }

  /* ---------------------------------------------------------------- */
  /*  Target duration selector (15 / 20 / 25 / infinite; no short)     */
  /* ---------------------------------------------------------------- */

  private buildDurationBar(y: number): void {
    const panel = this.add.graphics().setDepth(4);
    panel.fillStyle(0x081224, 0.9);
    panel.fillRoundedRect(34, y - 24, 472, 48, 10);
    panel.lineStyle(1, 0x4a6a94, 0.75);
    panel.strokeRoundedRect(34, y - 24, 472, 48, 10);
    this.add.text(46, y - 10, '目标时长', { fontFamily: FONT, fontSize: '9px', color: '#7d9bbd', fontStyle: 'bold' }).setOrigin(0, 0.5).setDepth(5);

    const startX = 102;
    const w = 92;
    const gap = 4;
    const btnY = y - 9;
    for (let i = 0; i < DURATION_PRESETS.length; i++) {
      const def = DURATION_PRESETS[i];
      const x = startX + i * (w + gap);
      const bg = this.add.graphics().setDepth(5);
      const label = this.add.text(x + w / 2, btnY, def.label, {
        fontFamily: def.infinite ? FONT : MONO,
        fontSize: def.infinite ? '10px' : '11px',
        fontStyle: 'bold',
        color: '#c3d3e8',
      }).setOrigin(0.5).setDepth(6);
      const zone = this.add.rectangle(x + w / 2, btnY, w, 22, 0xffffff, 0.001).setDepth(7).setInteractive({ useHandCursor: true });
      zone.on('pointerdown', (_p: Phaser.Input.Pointer, _lx: number, _ly: number, event: Phaser.Types.Input.EventData) => {
        event.stopPropagation();
        this.selectPreset(def.id);
      });
      this.durationButtons.push({ id: def.id, bg, label, x, y: btnY, w });
    }
    this.durationHint = this.add.text(270, y + 14, '', {
      fontFamily: FONT, fontSize: '8px', color: '#9cb6d4',
    }).setOrigin(0.5, 0.5).setDepth(5);
    this.refreshDurationSelector();
  }

  private selectPreset(id: DurationPresetId): void {
    if (this.selectedPreset === id) return;
    this.selectedPreset = id;
    saveDurationPreset(id);
    audio.unlock();
    audio.playSfx('click');
    this.refreshDurationSelector();
  }

  private refreshDurationSelector(): void {
    for (const b of this.durationButtons) {
      const active = b.id === this.selectedPreset;
      const color = b.id === 'infinite' ? 0xff7a6a : b.id === 'min25' ? 0xffc857 : b.id === 'min20' ? 0xa78bfa : 0x5fe8ff;
      b.bg.clear();
      b.bg.fillStyle(active ? color : 0x0d1c33, active ? 0.24 : 0.9);
      b.bg.fillRoundedRect(b.x, b.y - 11, b.w, 22, 6);
      b.bg.lineStyle(active ? 1.5 : 0.8, color, active ? 0.95 : 0.35);
      b.bg.strokeRoundedRect(b.x, b.y - 11, b.w, 22, 6);
      b.label.setColor(active ? '#f4fbff' : '#8aa2bd');
    }
    const def = getDurationPreset(this.selectedPreset);
    const actsText = def.infinite
      ? `${def.guaranteedActs} 幕保底 (15:00) 后无限延战升压 · 直到你选择迎战终极首领`
      : `${def.guaranteedActs} 幕 × 3 分钟 + 最终 Boss · ${def.approx} · 幕末可主动延战`;
    this.durationHint.setText(actsText);
    this.durationHint.setColor(def.infinite ? '#ffb3a6' : '#9cb6d4');
  }

  /* ---------------------------------------------------------------- */
  /*  Graphics quality tier (旗舰 / 均衡 / 省电)                        */
  /* ---------------------------------------------------------------- */

  private buildQualityBar(y: number): void {
    const panel = this.add.graphics().setDepth(4);
    panel.fillStyle(0x081224, 0.88);
    panel.fillRoundedRect(34, y - 13, 472, 26, 9);
    panel.lineStyle(1, 0x2d4a72, 0.7);
    panel.strokeRoundedRect(34, y - 13, 472, 26, 9);
    this.add.text(46, y, '画质', { fontFamily: FONT, fontSize: '9px', color: '#7d9bbd', fontStyle: 'bold' }).setOrigin(0, 0.5).setDepth(5);

    const defs: { tier: QualityTier; label: string }[] = [
      { tier: 'flagship', label: '旗舰 全光效' },
      { tier: 'balanced', label: '均衡 六灯' },
      { tier: 'saver', label: '省电 零光' },
    ];
    const x0 = 84;
    const w = 134;
    const gap = 4;
    for (let i = 0; i < defs.length; i++) {
      const def = defs[i];
      const x = x0 + i * (w + gap);
      const bg = this.add.graphics().setDepth(5);
      const label = this.add.text(x + w / 2, y, def.label, {
        fontFamily: FONT, fontSize: '10px', fontStyle: 'bold', color: '#c3d3e8',
      }).setOrigin(0.5).setDepth(6);
      const zone = this.add.rectangle(x + w / 2, y, w, 22, 0xffffff, 0.001).setDepth(7).setInteractive({ useHandCursor: true });
      zone.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, event: Phaser.Types.Input.EventData) => {
        event.stopPropagation();
        this.selectQuality(def.tier);
      });
      this.qualityButtons.push({ tier: def.tier, bg, label, x, y, w });
    }
    this.refreshQualitySelector();
  }

  /** Public for QA: selects and persists a quality tier from the title screen. */
  selectQuality(tier: QualityTier): void {
    audio.unlock();
    audio.playSfx('click');
    quality.setTier(tier);
    this.refreshQualitySelector();
  }

  private refreshQualitySelector(): void {
    const cur = quality.tier;
    for (const b of this.qualityButtons) {
      const active = b.tier === cur;
      const color = b.tier === 'flagship' ? 0xffc857 : b.tier === 'balanced' ? 0x5fe8ff : 0x5cff9d;
      b.bg.clear();
      b.bg.fillStyle(active ? color : 0x0d1c33, active ? 0.24 : 0.9);
      b.bg.fillRoundedRect(b.x, b.y - 11, b.w, 22, 6);
      b.bg.lineStyle(active ? 1.5 : 0.8, color, active ? 0.95 : 0.35);
      b.bg.strokeRoundedRect(b.x, b.y - 11, b.w, 22, 6);
      b.label.setColor(active ? '#f4fbff' : '#8aa2bd');
    }
  }

  /* ---------------------------------------------------------------- */
  /*  Checkpoint continue / overwrite confirm                          */
  /* ---------------------------------------------------------------- */

  private buildCheckpointRow(y: number, cp: CheckpointData | null): void {
    if (cp) {
      const g = this.add.graphics().setDepth(4);
      g.fillStyle(0xffc857, 0.16);
      g.fillRoundedRect(34, y - 17, 472, 34, 10);
      g.lineStyle(1.5, 0xffc857, 0.9);
      g.strokeRoundedRect(34, y - 17, 472, 34, 10);
      g.fillStyle(0xffc857, 0.95);
      g.fillRoundedRect(34, y - 17, 6, 34, 3);
      const label = formatCheckpointLabel(cp, (ms) => formatMMSS(ms));
      this.add.text(52, y, `▶ 继续上次战役 · ${label}`, {
        fontFamily: FONT, fontSize: '13px', fontStyle: 'bold', color: '#ffe9b0',
      }).setOrigin(0, 0.5).setDepth(5);
      this.add.text(494, y, '点击继续', {
        fontFamily: FONT, fontSize: '9px', color: '#ffd76a',
      }).setOrigin(1, 0.5).setDepth(5);
      const zone = this.add.rectangle(270, y, 472, 34, 0xffffff, 0.001).setDepth(7).setInteractive({ useHandCursor: true });
      zone.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, event: Phaser.Types.Input.EventData) => {
        event.stopPropagation();
        this.continueFromCheckpoint();
      });
    } else {
      this.add.text(270, y, '长局每幕击破中 Boss 自动存档 · 阵亡后可消耗积分从本幕检查点重启 1 次', {
        fontFamily: FONT, fontSize: '9px', color: '#6f8db0',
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
    this.cameras.main.fadeOut(220, 3, 5, 15);
    this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => {
      this.scene.start('GameScene', {
        mode: cp.mode,
        startStageIndex: cp.orderPos,
        resumeCheckpoint: true,
      } satisfies GameStartData);
    });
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
    c.add(this.add.text(270, 380, '覆盖检查点？', {
      fontFamily: FONT, fontSize: '24px', fontStyle: 'bold', color: '#ffd76a', resolution: TEXT_RESOLUTION,
    }).setOrigin(0.5));
    c.add(this.add.text(270, 428, `检测到进行中的战役存档\n${label}\n新开战役将覆盖该检查点（继续上次战役请取消）`, {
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
    addBtn(162, 548, 190, '覆盖并新开', 0xffc857, true, () => {
      clearCheckpointData();
      this.closeConfirm();
      this.startGame('campaign', this.selectedStage);
    });
    addBtn(378, 548, 170, '取消', 0x5fe8ff, false, () => {
      this.closeConfirm();
    });
    this.confirmContainer = c;
    // Keep the confirm dialog aligned with the shifted content canvas (#2).
    this.contentWrap?.add(c);
    // DOM-mirrored title text floats above the canvas, so hide every text
    // outside the dialog while it is open — otherwise the backdrop/panel looks
    // transparent with the title text showing through.
    hdTextMirror.setExclusiveRoot(c);
  }

  private closeConfirm(): void {
    this.confirmOpen = false;
    hdTextMirror.setExclusiveRoot(null);
    if (this.confirmContainer) {
      this.confirmContainer.destroy(true);
      this.confirmContainer = null;
    }
  }

  /* ---------------------------------------------------------------- */
  /*  Existing cards / selectors                                       */
  /* ---------------------------------------------------------------- */

  private createModeCard(
    y: number,
    title: string,
    en: string,
    desc: string,
    colorNum: number,
    colorCss: string,
    glyph: string,
    onClick: () => void,
  ): void {
    const h = 62;
    const g = this.add.graphics().setDepth(4);
    const draw = (hover: boolean) => {
      g.clear();
      g.fillStyle(hover ? 0x12213c : 0x081224, hover ? 0.95 : 0.86);
      g.fillRoundedRect(34, y - h / 2, 472, h, 15);
      g.fillStyle(colorNum, hover ? 0.22 : 0.1);
      g.fillRoundedRect(34, y - h / 2, 6, h, 3);
      g.fillCircle(68, y, 19);
      g.lineStyle(1.6, colorNum, hover ? 0.95 : 0.55);
      g.strokeRoundedRect(34, y - h / 2, 472, h, 15);
      g.strokeCircle(68, y, 19);
    };
    draw(false);
    const glyphText = this.add.text(68, y, glyph, {
      fontFamily: glyph === '∞' ? FONT : MONO, fontSize: '19px', fontStyle: 'bold', color: colorCss,
    }).setOrigin(0.5).setDepth(5);
    const titleText = this.add.text(98, y - 23, title, {
      fontFamily: FONT, fontSize: '21px', fontStyle: 'bold', color: '#f4fbff', stroke: '#040a18', strokeThickness: 4,
    }).setDepth(5);
    const enText = this.add.text(98 + titleText.width + 10, y - 19, en, {
      fontFamily: MONO, fontSize: '8px', fontStyle: 'bold', color: colorCss,
    }).setDepth(5);
    enText.setLetterSpacing(1);
    const descText = this.add.text(98, y + 7, desc, {
      fontFamily: FONT, fontSize: '10px', color: '#a9bed8',
    }).setDepth(5);
    const arrow = this.add.text(486, y, '›', {
      fontFamily: MONO, fontSize: '30px', fontStyle: 'bold', color: colorCss,
    }).setOrigin(0.5).setDepth(5);

    const zone = this.add.rectangle(270, y, 472, h, 0xffffff, 0.001).setDepth(7).setInteractive({ useHandCursor: true });
    zone.on('pointerover', () => {
      draw(true);
      arrow.setX(490);
      glyphText.setScale(1.08);
      titleText.setColor(colorCss);
      descText.setColor('#d4e2f4');
    });
    zone.on('pointerout', () => {
      draw(false);
      arrow.setX(486);
      glyphText.setScale(1);
      titleText.setColor('#f4fbff');
      descText.setColor('#a9bed8');
    });
    zone.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, event: Phaser.Types.Input.EventData) => {
      event.stopPropagation();
      if (this.starting) return;
      audio.unlock();
      audio.playSfx('click');
      onClick();
    });
  }

  private buildStageSelector(y: number): void {
    const g = this.add.graphics().setDepth(4);
    g.fillStyle(0x0b1a33, 0.96);
    g.fillRoundedRect(64, y - 16, 412, 32, 10);
    g.lineStyle(1.3, 0x4f88c4, 0.95);
    g.strokeRoundedRect(64, y - 16, 412, 32, 10);

    this.add.text(78, y, '出征关卡', { fontFamily: FONT, fontSize: '11px', color: '#b6d0ec', fontStyle: 'bold' }).setOrigin(0, 0.5).setDepth(5);
    this.leftArrow = this.add.text(156, y - 1, '‹', {
      fontFamily: MONO, fontSize: '24px', fontStyle: 'bold', color: '#5fe8ff',
    }).setOrigin(0.5).setDepth(5);
    this.rightArrow = this.add.text(462, y - 1, '›', {
      fontFamily: MONO, fontSize: '24px', fontStyle: 'bold', color: '#5fe8ff',
    }).setOrigin(0.5).setDepth(5);
    this.selectorText = this.add.text(288, y, '', {
      fontFamily: FONT, fontSize: '11px', fontStyle: 'bold', color: '#f2fbff',
    }).setOrigin(0.5).setDepth(5);
    this.selectorHint = this.add.text(438, y, `1/${CAMPAIGN_STAGES.length}`, {
      fontFamily: MONO, fontSize: '10px', color: '#9cb6d4',
    }).setOrigin(1, 0.5).setDepth(5);

    const leftZone = this.add.rectangle(146, y, 40, 32, 0xffffff, 0.001).setDepth(7).setInteractive({ useHandCursor: true });
    const rightZone = this.add.rectangle(448, y, 40, 32, 0xffffff, 0.001).setDepth(7).setInteractive({ useHandCursor: true });
    leftZone.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, event: Phaser.Types.Input.EventData) => {
      event.stopPropagation();
      this.changeStage(-1);
    });
    rightZone.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, event: Phaser.Types.Input.EventData) => {
      event.stopPropagation();
      this.changeStage(1);
    });
    // 滑动 / 拖拽翻页：在选关条上横向滑动超过 28px 即切换上一关 / 下一关
    const barZone = this.add.rectangle(270, y, 412, 32, 0xffffff, 0.001).setDepth(6).setInteractive({ useHandCursor: true, draggable: false });
    let dragStartX: number | null = null;
    barZone.on('pointerdown', (p: Phaser.Input.Pointer) => { dragStartX = p.x; });
    barZone.on('pointerup', (p: Phaser.Input.Pointer, _x: number, _y: number, event: Phaser.Types.Input.EventData) => {
      if (dragStartX === null) return;
      const dx = p.x - dragStartX;
      dragStartX = null;
      if (Math.abs(dx) < 28) return;
      event.stopPropagation();
      this.changeStage(dx < 0 ? 1 : -1);
    });
    // 键盘左右键翻关（标题页）
    this.input.keyboard?.on('keydown-LEFT', () => { if (!this.confirmOpen) this.changeStage(-1); });
    this.input.keyboard?.on('keydown-RIGHT', () => { if (!this.confirmOpen) this.changeStage(1); });
    this.input.keyboard?.on('keydown-PAGEUP', () => { if (!this.confirmOpen) this.changeStage(-5); });
    this.input.keyboard?.on('keydown-PAGEDOWN', () => { if (!this.confirmOpen) this.changeStage(5); });
    this.refreshStageSelector();
  }

  private buildDifficultyBar(y: number): void {
    this.diffBarTop = y - 12;
    const panel = this.add.graphics().setDepth(4);
    panel.fillStyle(0x081224, 0.88);
    panel.fillRoundedRect(34, y - 15, 472, 30, 9);
    panel.lineStyle(1, 0x2d4a72, 0.7);
    panel.strokeRoundedRect(34, y - 15, 472, 30, 9);
    this.add.text(46, y, 'AI 难度', { fontFamily: FONT, fontSize: '9px', color: '#7d9bbd' }).setOrigin(0, 0.5).setDepth(5);

    const modes: DifficultyMode[] = ['easy', 'normal', 'hard'];
    const xs = [104, 206, 308];
    for (let i = 0; i < modes.length; i++) {
      const mode = modes[i];
      const spec = DIFFICULTY_SPECS[mode];
      const bg = this.add.graphics().setDepth(5);
      const label = this.add.text(xs[i] + 45, y, `${spec.label} ${spec.en}`, {
        fontFamily: FONT, fontSize: '10px', fontStyle: 'bold', color: '#c3d3e8',
      }).setOrigin(0.5).setDepth(6);
      const zone = this.add.rectangle(xs[i] + 45, y, 96, 24, 0xffffff, 0.001).setDepth(7).setInteractive({ useHandCursor: true });
      zone.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, event: Phaser.Types.Input.EventData) => {
        event.stopPropagation();
        aiDirector.setDifficulty(mode);
        audio.unlock();
        audio.playSfx('click');
        this.refreshDifficultySelector();
      });
      this.diffButtons.push({ mode, bg, label });
    }

    this.lockBg = this.add.graphics().setDepth(5);
    this.lockText = this.add.text(444, y, '', {
      fontFamily: FONT, fontSize: '9px', fontStyle: 'bold', color: '#9cb6d4',
    }).setOrigin(0.5).setDepth(6);
    const lockZone = this.add.rectangle(444, y, 106, 24, 0xffffff, 0.001).setDepth(7).setInteractive({ useHandCursor: true });
    lockZone.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, event: Phaser.Types.Input.EventData) => {
      event.stopPropagation();
      aiDirector.setLockedCurve(!aiDirector.profile.lockedCurve);
      audio.unlock();
      audio.playSfx('click');
      this.refreshDifficultySelector();
    });
    this.refreshDifficultySelector();
  }

  private refreshDifficultySelector(): void {
    const current = aiDirector.profile.difficulty;
    const top = this.diffBarTop;
    for (const b of this.diffButtons) {
      const active = b.mode === current;
      const color = b.mode === 'easy' ? 0x5cff9d : b.mode === 'normal' ? 0x5fe8ff : 0xff5a6a;
      b.bg.clear();
      b.bg.fillStyle(active ? color : 0x0d1c33, active ? 0.22 : 0.9);
      const left = 101 + (b.mode === 'easy' ? 0 : b.mode === 'normal' ? 102 : 204);
      b.bg.fillRoundedRect(left, top, 96, 24, 6);
      b.bg.lineStyle(active ? 1.5 : 0.8, color, active ? 0.95 : 0.35);
      b.bg.strokeRoundedRect(left, top, 96, 24, 6);
      b.label.setColor(active ? '#f4fbff' : '#8aa2bd');
    }
    const locked = aiDirector.profile.lockedCurve;
    this.lockBg.clear();
    this.lockBg.fillStyle(locked ? 0xffc857 : 0x0d1c33, locked ? 0.2 : 0.9);
    this.lockBg.fillRoundedRect(391, top, 106, 24, 6);
    this.lockBg.lineStyle(1, 0xffc857, locked ? 0.9 : 0.3);
    this.lockBg.strokeRoundedRect(391, top, 106, 24, 6);
    this.lockText.setText(locked ? '锁定曲线: 开' : '锁定曲线: 关');
    this.lockText.setColor(locked ? '#ffd76a' : '#8aa2bd');
    // scene-guard: a Text from a previous boot is destroyed (scene === null)
    // and must never receive a setText.
    if (this.genText?.scene) this.genText.setText(`GEN #${aiDirector.profile.generation}`);
  }

  private resetAiProfile(): void {
    aiDirector.resetProfile();
    audio.unlock();
    audio.playSfx('click');
    this.refreshDifficultySelector();
    const note = this.add.text(GAME_WIDTH / 2, 300, 'AI 学习档案已重置至 GEN #1', {
      fontFamily: FONT, fontSize: '11px', color: '#8dffc4', resolution: TEXT_RESOLUTION,
    }).setOrigin(0.5).setDepth(9);
    this.contentWrap?.add(note);
    this.tweens.add({ targets: note, alpha: 0, y: 286, duration: 1400, onComplete: () => note.destroy() });
  }

  private changeStage(dir: number): void {
    const max = clamp(storage.data.unlockedStage, 0, CAMPAIGN_STAGES.length - 1);
    const next = clamp(this.selectedStage + dir, 0, max);
    if (next !== this.selectedStage) {
      this.selectedStage = next;
      audio.unlock();
      audio.playSfx('click');
      this.tweens.add({ targets: this.selectorText, scale: 0.96, duration: 70, yoyo: true });
      this.refreshStageSelector();
    }
  }

  private refreshStageSelector(): void {
    const stage = CAMPAIGN_STAGES[clamp(this.selectedStage, 0, CAMPAIGN_STAGES.length - 1)];
    this.selectorText.setText(`STAGE ${stage.theme.stageNumber} · ${stage.theme.name}`);
    this.selectorText.setFontSize(stage.theme.name.length > 9 ? 10 : 11);
    const max = clamp(storage.data.unlockedStage, 0, CAMPAIGN_STAGES.length - 1);
    this.selectorHint.setText(`${this.selectedStage + 1}/${CAMPAIGN_STAGES.length}`);
    this.leftArrow.setAlpha(this.selectedStage > 0 ? 1 : 0.25);
    this.rightArrow.setAlpha(this.selectedStage < max ? 1 : 0.25);
  }

  private startGame(mode: GameMode, startStageIndex: number, auto = false): void {
    if (this.starting) return;
    this.starting = true;
    if (!auto) audio.unlock();
    audio.playSfx('click');
    this.cameras.main.fadeOut(240, 3, 5, 15);
    this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => {
      this.scene.start('GameScene', {
        mode,
        startStageIndex,
        durationPreset: this.selectedPreset,
      } satisfies GameStartData);
    });
  }
}
