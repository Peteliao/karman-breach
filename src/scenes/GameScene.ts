import Phaser from 'phaser';
import {
  AUTOPILOT_DURATION,
  AUTOPILOT_MANUAL_RESUME_MS,
  DEPTH,
  EVENTS,
  GAME_HEIGHT,
  GAME_WIDTH,
  SAFE_BOTTOM,
  SAFE_TOP,
  VIEW_RESIZE_EVENT,
  clamp,
  radToDeg,
  type Difficulty,
} from '../constants';
import { ALL_STAGES, CAMPAIGN_STAGES, getStageById, type StageConfig, type StageEnvironmentEvent, type StageWave } from '../config/stages';
import type { BossConfig, StageThemeConfig } from '../config/stages/types';
import { ensureBulletTexture } from '../core/Art';
import { ensureStageTextures, STAGE_SCROLL_KEYS } from '../core/BackgroundArt';
import { quality } from '../core/Quality';
import { HdAssetLoader, HD_READY_EVENT, type HdReadyPayload } from '../core/HdAssetLoader';
import { t, type MessageKey } from '../i18n';
import { ensureStageNormalMaps } from '../core/NormalMapGen';
import { EnvironmentDirector } from '../core/map/EnvironmentDirector';
import { WeaponVisualController } from '../systems/weapons/WeaponVisualController';
import { BossDeathDirector, type BossDeathAnchors } from '../systems/boss/BossDeathDirector';
import { LightRig } from '../systems/LightRig';
import { RibbonTrailSystem } from '../systems/RibbonTrail';
import { PostFx } from '../systems/PostFx';
import { Enemy } from '../entities/Enemy';
import { Player } from '../entities/Player';
import { Boss } from '../entities/Boss';
import { MiniBoss } from '../entities/MiniBoss';
import { BountyShip, type BountyKind } from '../entities/BountyShip';
import { Bullet, type BulletClusterSpec, type BulletPulseSpec, type HomingTarget } from '../entities/Bullet';
import { Pickup } from '../entities/Pickup';
import { BulletPool } from '../pools/BulletPool';
import { PickupPool } from '../pools/PickupPool';
import { FxManager } from '../systems/FxManager';
import { WeatherSystem } from '../systems/WeatherSystem';
import { ParallaxBg } from '../systems/ParallaxBg';
import { ShadowSystem } from '../systems/ShadowSystem';
import { StageDirector } from '../systems/StageDirector';
import { StageGimmicks } from '../systems/StageGimmicks';
import { StageVisualManager } from '../systems/StageVisuals';
import { audio } from '../systems/AudioManager';
import { storage, type GameMode } from '../systems/Storage';
import { aiDirector, DIFFICULTY_SPECS, ENEMY_MISSILE_MAX_LIFE_MS, ENEMY_MISSILE_MAX_SPEED, ENEMY_MISSILE_MAX_TURN, HOMING_LOCK_MIN_Y, MEDAL_VALUES, SHOP_BATTERY_GRANT_MS, SHOP_ITEM_DEFS, SHOP_ITEM_ORDER, type DifficultyMode, type EnemyDropContext, type MilestoneCtx, type MilestoneReward, type ScoreRank, type ShopItemId } from '../systems/AIDirector';
import { LootSystem } from '../systems/LootSystem';
import { SupportSystem } from '../systems/SupportSystem';
import { TacticalPilot, type PilotOutput } from '../systems/TacticalPilot';
import { PerkSystem } from '../systems/PerkSystem';
import {
  clearCheckpointData,
  formatCheckpointLabel,
  loadCheckpointData,
  saveCheckpointData,
  type CheckpointData,
  type CheckpointKind,
} from '../systems/Checkpoint';
import { getMiniBossDef } from '../config/miniBosses';
import { WEAPONS } from '../config/weapons';
import {
  ACT_DURATION_MS,
  getDurationPreset,
  overtimeScoreMult,
  resolveDurationPresetId,
  type ActPhaseId,
  type DurationPresetId,
} from '../config/runModes';
import type {
  ActChoicePayload,
  BossWarningPayload,
  BannerPayload,
  HudState,
  PerkChoicePayload,
  PreferencePromptPayload,
  ResultData,
  RevivePromptPayload,
  BatteryHudState,
  ShopItemOffer,
  ShopPayload,
} from '../uiTypes';

export interface GameStartData {
  mode?: GameMode;
  startStageIndex?: number;
  difficulty?: Difficulty;
  durationPreset?: DurationPresetId;
  resumeCheckpoint?: boolean;
  reviveCost?: number;
  reviveUsed?: boolean;
}

type ArcadeArg = Parameters<Phaser.Types.Physics.Arcade.ArcadePhysicsCallback>[0];
type ArcadePhysicsCallback = Phaser.Types.Physics.Arcade.ArcadePhysicsCallback;

interface EndlessModifier {
  id: 'double_medals' | 'fast_bullets' | 'dense' | 'treasure' | 'giant_boss' | 'swift' | 'veteran';
  name: string;
  desc: string;
}

const ENDLESS_MODIFIERS: EndlessModifier[] = [
  { id: 'double_medals', name: '双倍勋章', desc: '勋章与通关奖励 ×2' },
  { id: 'fast_bullets', name: '快速弹幕', desc: '敌方弹速 +14%' },
  { id: 'dense', name: '钢铁洪流', desc: '敌机数量 +30%' },
  { id: 'treasure', name: '宝藏猎人', desc: '掉落概率提升 80%' },
  { id: 'giant_boss', name: '巨型首领', desc: 'BOSS 生命 +35%' },
  { id: 'swift', name: '极速气流', desc: '卷轴速度 +12%' },
  { id: 'veteran', name: '精锐部队', desc: '敌机生命 +25%' },
];

/** v3.4: clamp ceiling for the player-velocity term used in Boss lead-aim (px/s). */
const PLAYER_LEAD_MAX_SPEED = 460;

/** V3: Lv.1 red-vulcan baseline DPS — the "player power = 1.0×" anchor of the TTK closed loop. */
const BASELINE_DPS = Math.max(1, (() => {
  const w = WEAPONS.red;
  const spec = w.levels[0];
  const dmg = spec.beams
    ? spec.beams.reduce((s, b) => s + b.damage, 0)
    : spec.damage * spec.count;
  return dmg / (w.interval / 1000);
})());

/** v2.0 unified score intake options. */
export interface ScoreAddOptions {
  /** Force autopilot attribution (score still 0.75×, zero reward increments). */
  fromAutopilot?: boolean;
  /** Boss phase / bomb bullet-to-medal clear: reward progress counts at 0.5×. */
  fromBulletClear?: boolean;
  /** Optional tag for diagnostics / QA. */
  source?: string;
  /** Preserve the legacy combo counter increment (default true). */
  useCombo?: boolean;
}

interface RunState {
  mode: GameMode;
  difficulty: Difficulty;
  order: string[];
  orderPos: number;
  activeStageId: string;
  inSecret: boolean;
  loop: number;
  score: number;
  combo: number;
  comboTimer: number;
  maxCombo: number;
  graze: number;
  kills: number;
  lives: number;
  timeMs: number;
  stagesCleared: number;
  secretUnlocked: boolean;
  exDoubled: boolean;
  modifier: EndlessModifier | null;
  prevEndlessId: string | null;
  retryStageIndex: number;
  gameOver: boolean;
  finished: boolean;
  /** Long-run stage structure */
  durationPreset: DurationPresetId;
  guaranteedActs: number;
  /** Current act number (1-based); overtime acts continue counting past guaranteedActs. */
  actNumber: number;
  overtimeLevel: number;
  /** Elapsed combat time within the current stage (acts + final boss). */
  stageElapsedMs: number;
  reviveUsed: boolean;
}

interface NextStageInfo {
  stageId?: string;
  orderPos?: number;
  loop?: number;
  inSecret?: boolean;
  victory?: boolean;
  modifier?: EndlessModifier | null;
}

interface LightningArc {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  age: number;
  color: number;
}

export interface BeamHazard {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  width: number;
  warnMs: number;
  activeMs: number;
  age: number;
  color: number;
  hit: boolean;
  /** Dynamic source anchor (live boss muzzle / turret). Return null to cancel the beam (e.g. turret destroyed). */
  sourceGetter?: () => { x: number; y: number } | null;
  /** 'lava' renders an environmental emitter housing so it reads as a hazard column, not a boss laser. */
  kind?: 'laser' | 'lava';
  /**
   * 扫射激光 Sweeping laser: after the warning the beam oscillates slowly
   * ±ampDeg around baseDeg (deg/s). x2/y2 are recomputed every frame from the
   * live source, so the hit segment always matches the rendered beam and the
   * swing stays slow enough (25..40° arc) to leave walkable gaps everywhere.
   */
  sweep?: { baseDeg: number; ampDeg: number; speedDegPerSec: number; len: number };
  /**
   * v3.4 夹击收缩激光: two beams from the Boss' left/right turrets converge
   * downward toward a centre lane while ALWAYS keeping >= minGapPx between
   * them (never a zero-width pinch). Far end is recomputed every frame from
   * the live centre, and the minimum separation is guaranteed at the bottom
   * (the tightest point), so a walkable safe lane always exists.
   */
  pincer?: {
    side: -1 | 1;
    startGapPx: number;
    minGapPx: number;
    shrinkMs: number;
    centerGetter: () => number;
  };
}

export interface BeamSpawnOptions {
  sourceGetter?: () => { x: number; y: number } | null;
  kind?: 'laser' | 'lava';
  sweep?: { baseDeg: number; ampDeg: number; speedDegPerSec: number; len: number };
  pincer?: {
    side: -1 | 1;
    startGapPx: number;
    minGapPx: number;
    shrinkMs: number;
    centerGetter: () => number;
  };
}

interface LavaVent {
  x: number;
  y: number;
  age: number;
  warnMs: number;
  activeMs: number;
  hit: boolean;
  seed: number;
}

interface IceCrack {
  x: number;
  y: number;
  age: number;
  warnMs: number;
  done: boolean;
  seed: number;
}

interface EnergyRingEntity {
  sprite: Phaser.GameObjects.Image;
  done: boolean;
  seed: number;
}

function localizedEndlessModifier(m: EndlessModifier): EndlessModifier {
  return {
    ...m,
    name: t(`endless.${m.id}.name` as MessageKey),
    desc: t(`endless.${m.id}.desc` as MessageKey),
  };
}

function pickEndlessModifier(exclude?: string | null): EndlessModifier {
  const pool = ENDLESS_MODIFIERS.filter((m) => m.id !== exclude);
  return localizedEndlessModifier(pool[Math.floor(Math.random() * pool.length)] ?? ENDLESS_MODIFIERS[0]);
}

function pickEndlessStage(prev: string | null): string {
  const pool = ALL_STAGES.filter((s) => s.theme.id !== prev);
  return pool[Math.floor(Math.random() * pool.length)].theme.id;
}

function distToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 0.0001) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  t = clamp(t, 0, 1);
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export class GameScene extends Phaser.Scene {
  declare mode: GameMode;
  run!: RunState;
  stageCfg!: StageConfig;

  playerBullets!: BulletPool;
  enemyBullets!: BulletPool;
  pickups!: PickupPool;
  enemies!: Phaser.Physics.Arcade.Group;
  bountyGroup!: Phaser.Physics.Arcade.Group;
  player!: Player;
  boss!: Boss;
  miniBoss!: MiniBoss;
  /** v3.4 smoothed player velocity (px/s) feeding Boss predictive lead-aim. */
  playerVx = 0;
  playerVy = 0;
  private lastPlayerSampleX = GAME_WIDTH / 2;
  private lastPlayerSampleY = GAME_HEIGHT * 0.8;
  /** v3.4 last predictive-lead shot snapshot (F9 / QA). Mutated in place. */
  readonly lastLeadAim = {
    baseAngle: 0, leadAngle: 0, t: 0, aimX: 0, aimY: 0, lead: 0, speed: 0, predicted: false,
  };

  fx!: FxManager;
  weather!: WeatherSystem;
  bg!: ParallaxBg;
  shadows!: ShadowSystem;
  /** Pooled Phaser 4 dynamic lights (flagship 12 / balanced 6 / saver off). */
  lightRig!: LightRig;
  /** Pooled Mesh2D ribbon trails for plasma, missiles, blitz raiders and boss beams. */
  ribbons!: RibbonTrailSystem;
  /** Camera-level shockwave + cloud-curtain stage transitions. */
  postFx!: PostFx;
  director!: StageDirector;
  /** L5 decorative map events, fully isolated from bullet patterns. */
  environmentDirector!: EnvironmentDirector;
  /** v3.0 新 6 关独有环境机制（枫叶/声呐/水晶/肉瘤/引力/矩阵）。 */
  gimmicks!: StageGimmicks;
  /** v3.1 十五关统一视觉身份（涂装 / 敌机生态部件 / 环境尾流）。 */
  stageVisuals!: StageVisualManager;
  /** Data-driven weapon visual pipeline (independent of damage/collision). */
  weaponVisuals!: WeaponVisualController;
  /** Layered Boss death choreography (pure VFX, cancellable). */
  bossDeathDirector!: BossDeathDirector;
  lootSystem!: LootSystem;
  supportSystem!: SupportSystem;
  readonly perks = new PerkSystem();
  readonly aiDirector = aiDirector;
  audio = audio;

  bossSpawned = false;
  bossReady = false;
  bossIntroActive = false;
  bossDying = false;
  stageClearActive = false;
  /** True while a perk / act-choice / revive modal is open (input is locked). */
  modalOpen = false;

  private bossDeathFinalized = false;
  private nextInfo: NextStageInfo | null = null;
  private lastResult: ResultData | null = null;
  private resumeData: CheckpointData | null = null;
  private pendingPerkChoices: PerkChoicePayload | null = null;
  private pendingActChoice: ActChoicePayload | null = null;
  /** V2 #8: legacy QA harness gate (?debug=1 / ?pref=skip auto-picks AI 维持). */
  private skipPreferencePrompt = false;
  private autoShieldTimer = 0;
  private atmoTimer = 0;
  /** Live chain-arc records consumed by the visual renderer (QA-accessible). */
  arcs: LightningArc[] = [];
  private critPopupAt = -999;
  private bountyGfx!: Phaser.GameObjects.Graphics;
  private arcGfx!: Phaser.GameObjects.Graphics;
  private miniBossWarned = false;
  private lastDirectorPhase: ActPhaseId | '' = '';

  // ---- V3 closed-loop world tracking ----
  /** Continuous ms with < 2 active enemies (empty-screen fast-forward trigger). */
  private emptyScreenMs = 0;
  private prevOverdriveActive = false;

  // ---- V2 #7 blitz squad state ----
  private blitzGfx!: Phaser.GameObjects.Graphics;
  private blitzWarnUntil = 0;
  private blitzWarnSide: -1 | 0 | 1 = 0;
  private blitzSquad: { left: number; deadline: number; rewardPending: boolean } | null = null;

  // ---- v1.9 anti-AFK LOCK_ON state ----
  private lockOnGfx!: Phaser.GameObjects.Graphics;
  /** Scene-clock timestamp when the current 2.5s movement window opened (-1 = unset). */
  private lockWindowStartAt = -1;
  private lockMoveAccum = 0;
  private lastLockPx = -1;
  private lastLockPy = -1;
  /** v1.9: boss-fight harassment spawner (absolute scene-clock next-fire time, 0 = unset). */
  private bossHarassNextAt = 0;
  /** v1.9: last time the player produced any control input (keys / pointer). */
  private lastControlInputAt = 0;
  /** v1.9: smoothed player velocity for LOCK_ON lead-aiming (px per ms, scene clock). */
  private lockVelX = 0;
  private lockVelY = 0;
  /** Scene-clock timestamp of the previous lock-tracking frame (-1 = unset). */
  private lastLockAt = -1;

  private normalBulletKey = '';
  private heavyBulletKey = '';
  private outlineDark = false;
  private currentScrollSpeedValue = 0;
  lastHudSig = '';

  private beamGraphics!: Phaser.GameObjects.Graphics;
  private envGraphics!: Phaser.GameObjects.Graphics;
  private hpGraphics!: Phaser.GameObjects.Graphics;
  private hitAlertRect!: Phaser.GameObjects.Rectangle;
  private hitAlertFrame!: Phaser.GameObjects.Graphics;
  private autopilotGfx!: Phaser.GameObjects.Graphics;
  private autopilotGfxDirty = false;

  // AI tactical autopilot (v2.0 credit-charged battery pool) — persists across stages within a run.
  private tacticalPilot = new TacticalPilot();
  private autopilotActive = false;
  private autopilotManualOverride = false;
  private autopilotManualHoldMs = 0;
  private killSourceCopilot = false;
  /** v2.0: requisition shop modal + live score rank transition tracker. */
  private shopOpen = false;
  private lastScoreRank: ScoreRank = 'C';
  /** Reused milestone reward context (zero per-frame allocation). */
  private readonly milestoneCtx: MilestoneCtx = {
    lives: 3, maxLives: 3, shield: 0, bombs: 3, weaponLevel: 1,
    expectedWeaponLevel: 2, awakenTier: 0, copilotActive: false, supportActive: false, lowLife: false,
  };

  private beams: BeamHazard[] = [];
  private vents: LavaVent[] = [];
  private cracks: IceCrack[] = [];
  private energyRings: EnergyRingEntity[] = [];
  private lavaFrozenUntil = 0;

  private bossTimeline: Phaser.Time.Timeline | null = null;
  private introDelayTimer: Phaser.Time.TimerEvent | null = null;
  private stageAdvanceTimer: Phaser.Time.TimerEvent | null = null;
  private introBannerTimer: Phaser.Time.TimerEvent | null = null;
  private bossDeathTimers: Phaser.Time.TimerEvent[] = [];
  private bossStartMs = 0;
  private miniBossStartMs = 0;

  private startStageIndex = 0;

  constructor() {
    super({ key: 'GameScene' });
  }

  init(data: GameStartData = {}): void {
    const params = new URLSearchParams(window.location.search);
    const urlPreset = params.get('preset');
    // V2 #8: automated QA harnesses (?debug=1 / ?pref=skip) bypass the stance
    // window (and do NOT record a stance) so legacy flows stay deterministic.
    this.skipPreferencePrompt = params.has('debug') || params.get('pref') === 'skip';
    const wantResume = !!data.resumeCheckpoint || params.get('resume') === '1';
    const resume = wantResume ? loadCheckpointData() : null;
    this.resumeData = resume;

    const mode: GameMode = resume ? resume.mode : (data.mode ?? 'campaign');
    let order: string[] = [];
    let startIdx = 0;
    let activeStageId = '';
    let modifier: EndlessModifier | null = null;
    let prevEndless: string | null = null;

    if (resume) {
      if (mode === 'campaign') order = CAMPAIGN_STAGES.map((s) => s.theme.id);
      else if (mode === 'bossRush') order = ALL_STAGES.map((s) => s.theme.id);
      else order = resume.order.length > 0 ? resume.order.slice() : [];
      startIdx = clamp(resume.orderPos, 0, Math.max(0, order.length - 1));
      activeStageId = resume.stageId;
      if (mode === 'endless' && resume.modifierId) {
        const foundModifier = ENDLESS_MODIFIERS.find((m) => m.id === resume.modifierId) ?? null;
        modifier = foundModifier ? localizedEndlessModifier(foundModifier) : null;
      }
      prevEndless = activeStageId;
    } else if (mode === 'campaign') {
      order = CAMPAIGN_STAGES.map((s) => s.theme.id);
      startIdx = clamp(Math.floor(data.startStageIndex ?? 0), 0, order.length - 1);
      activeStageId = order[startIdx];
    } else if (mode === 'bossRush') {
      order = ALL_STAGES.map((s) => s.theme.id);
      startIdx = clamp(Math.floor(data.startStageIndex ?? 0), 0, order.length - 1);
      activeStageId = order[startIdx];
    } else {
      order = [];
      startIdx = 0;
      modifier = pickEndlessModifier(null);
      activeStageId = pickEndlessStage(null);
      prevEndless = activeStageId;
    }

    const urlDiff = params.get('difficulty');
    const difficulty: DifficultyMode = resume
      ? resume.difficulty
      : urlDiff === 'easy' || urlDiff === 'hard' || urlDiff === 'normal'
        ? urlDiff
        : (data.difficulty ?? aiDirector.profile.difficulty);
    const diffSpec = DIFFICULTY_SPECS[difficulty];

    const presetId: DurationPresetId = resume
      ? resume.durationPreset
      : resolveDurationPresetId(data.durationPreset ?? urlPreset ?? 'min15');
    const presetDef = getDurationPreset(presetId);
    const guaranteedActs = mode === 'bossRush' ? 1 : (resume ? resume.guaranteedActs : presetDef.guaranteedActs);

    const reviveCost = resume ? Math.max(0, Math.floor(data.reviveCost ?? 0)) : 0;
    const baseScore = resume ? Math.max(0, resume.score - reviveCost) : 0;

    this.mode = mode;
    this.startStageIndex = startIdx;
    this.run = {
      mode,
      difficulty,
      order,
      orderPos: startIdx,
      activeStageId,
      inSecret: resume ? resume.inSecret : false,
      loop: resume ? resume.loop : 1,
      score: baseScore,
      combo: resume ? resume.combo : 0,
      comboTimer: 0,
      maxCombo: resume ? resume.maxCombo : 0,
      graze: resume ? resume.graze : 0,
      kills: resume ? resume.kills : 0,
      lives: resume ? resume.lives : diffSpec.lives,
      timeMs: resume ? resume.runTimeMs : 0,
      stagesCleared: resume ? resume.stagesCleared : 0,
      secretUnlocked: resume ? resume.secretUnlocked : false,
      exDoubled: resume ? resume.exDoubled : activeStageId === 'stageEX_sky',
      modifier,
      prevEndlessId: prevEndless,
      retryStageIndex: startIdx,
      gameOver: false,
      finished: false,
      durationPreset: presetId,
      guaranteedActs,
      actNumber: resume ? resume.actNumber : 1,
      overtimeLevel: resume ? resume.overtimeLevel : 0,
      stageElapsedMs: resume ? resume.stageElapsedMs : 0,
      reviveUsed: resume ? (data.reviveUsed ?? resume.reviveUsed) : !!data.reviveUsed,
    };
    this.bossSpawned = false;
    this.bossReady = false;
    this.bossIntroActive = false;
    this.bossDying = false;
    this.stageClearActive = false;
    this.bossDeathFinalized = false;
    this.modalOpen = false;
    this.nextInfo = null;
    this.lastResult = null;
    this.lastHudSig = '';
    this.pendingPerkChoices = null;
    this.pendingActChoice = null;
    this.autoShieldTimer = 0;
    this.atmoTimer = 0;
    this.miniBossWarned = false;
    this.arcs = [];
    // New run: clear any autopilot state carried from a previous scene instance.
    this.autopilotActive = false;
    this.autopilotManualOverride = false;
    this.autopilotManualHoldMs = 0;
    this.killSourceCopilot = false;
    this.shopOpen = false;
    this.lastScoreRank = 'C';
    this.tacticalPilot.reset();
    this.perks.reset();
  }

  create(): void {
    this.exitingToTitle = false;
    const resume = this.resumeData;
    const prof = quality.profile;
    audio.setReverbEnabled(prof.reverb);
    this.postFx = new PostFx(this);
    this.lightRig = new LightRig(this);
    this.ribbons = new RibbonTrailSystem(this);
    this.fx = new FxManager(this);
    // Blast light hook: every FxManager explosion pulses a pooled dynamic light.
    this.fx.explosionLightHook = (x, y, s, accent) => this.lightRig.flashExplosion(x, y, s, accent || undefined);
    aiDirector.beginRun(this, {
      mode: this.run.mode,
      difficulty: this.run.difficulty,
      stageId: this.run.activeStageId,
    });
    this.weather = new WeatherSystem(this);
    this.bg = new ParallaxBg(this);
    this.environmentDirector = new EnvironmentDirector(this);
    this.gimmicks = new StageGimmicks(this);
    this.stageVisuals = new StageVisualManager(this);
    this.shadows = new ShadowSystem(this);
    this.director = new StageDirector(this);

    this.playerBullets = new BulletPool(this, 240);
    this.enemyBullets = new BulletPool(this, 560);
    this.pickups = new PickupPool(this, 96);
    this.enemies = new Phaser.Physics.Arcade.Group(this.physics.world, this, {
      classType: Enemy,
      maxSize: 76,
    });
    this.bountyGroup = this.physics.add.group({ classType: BountyShip, maxSize: 3 });

    this.beamGraphics = this.add.graphics().setDepth(DEPTH.ENEMY_BULLET - 1).setBlendMode(Phaser.BlendModes.ADD);
    this.envGraphics = this.add.graphics().setDepth(DEPTH.EXPLOSION + 2).setBlendMode(Phaser.BlendModes.ADD);
    this.hpGraphics = this.add.graphics().setDepth(DEPTH.EXPLOSION + 6);
    this.bountyGfx = this.add.graphics().setDepth(DEPTH.OVERLAY - 6);
    this.arcGfx = this.add.graphics().setDepth(DEPTH.EXPLOSION + 3).setBlendMode(Phaser.BlendModes.ADD);
    this.weaponVisuals = new WeaponVisualController(this, this.arcGfx);
    this.bossDeathDirector = new BossDeathDirector(this);
    this.autopilotGfx = this.add.graphics().setDepth(DEPTH.OVERLAY - 4).setBlendMode(Phaser.BlendModes.ADD);
    this.autopilotGfxDirty = false;
    // V2 #7: red edge-arrow overlay for blitz squad radio warnings.
    this.blitzGfx = this.add.graphics().setDepth(DEPTH.OVERLAY - 5).setBlendMode(Phaser.BlendModes.ADD);
    this.blitzWarnUntil = 0;
    this.blitzWarnSide = 0;
    this.blitzSquad = null;
    // v1.9 anti-AFK LOCK_ON reticle overlay.
    this.lockOnGfx = this.add.graphics().setDepth(DEPTH.OVERLAY - 6).setBlendMode(Phaser.BlendModes.ADD);

    // High-visibility red alert overlay for body hits (alpha 0.65 -> 0 over 350ms).
    this.hitAlertRect = this.add
      .rectangle(GAME_WIDTH / 2, GAME_HEIGHT / 2, GAME_WIDTH, GAME_HEIGHT, 0xff1f3a, 1)
      .setDepth(DEPTH.OVERLAY - 3)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setAlpha(0);
    this.hitAlertFrame = this.add.graphics().setDepth(DEPTH.OVERLAY - 2).setAlpha(0);
    for (let i = 0; i < 9; i++) {
      const inset = i * 9;
      this.hitAlertFrame.lineStyle(9, 0xff2a45, 0.55 * (1 - i / 9));
      this.hitAlertFrame.strokeRect(inset + 4, inset + 4, GAME_WIDTH - (inset + 4) * 2, GAME_HEIGHT - (inset + 4) * 2);
    }

    this.player = new Player(this, GAME_WIDTH / 2, GAME_HEIGHT - 170);
    this.boss = new Boss(this);
    this.miniBoss = new MiniBoss(this);
    // Register the pooled boss shells once; tier switches then re-light them
    // together with their individually lit turret parts.
    this.lightRig.attach(this.boss, true);
    this.lightRig.attach(this.miniBoss, true);
    this.supportSystem = new SupportSystem(this);
    this.lootSystem = new LootSystem(this, this.supportSystem);
    this.lootSystem.resetForRun();

    const initialWeaponLevel = this.mode === 'bossRush' ? 3 : this.mode === 'endless' ? 2 : 1;
    this.player.weaponType = 'red';
    this.player.weaponLevel = initialWeaponLevel;
    this.player.bombs = DIFFICULTY_SPECS[this.run.difficulty].bombs;
    if (resume) {
      this.player.weaponType = resume.weaponType;
      this.player.weaponLevel = resume.weaponLevel;
      this.player.awakenTier = resume.awakenTier;
      this.player.awakenCharge = resume.awakenCharge;
      this.player.missilePodLevel = resume.missilePodLevel;
      this.player.bombs = resume.bombs;
      this.player.bombCharge = resume.bombCharge;
      this.player.shield = resume.shield;
      this.player.refreshShieldTtl(this.time.now);
      this.player.updateShieldVisual();
      this.perks.deserialize(resume.perks);
      this.lootSystem.restoreLifeShards(resume.lifeShards);
      aiDirector.setBatteryMaxMult(this.perks.effects.autopilotDurationMult);
      aiDirector.importSnapshot(resume.ai);
      this.lastScoreRank = aiDirector.scoreRank;
    } else {
      aiDirector.setBatteryMaxMult(this.perks.effects.autopilotDurationMult);
    }

    this.setupOverlaps();

    this.scene.launch('HUDScene', { mode: this.mode });

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.handleShutdown, this);
    this.game.events.on(Phaser.Core.Events.BLUR, this.handleBlur, this);
    this.game.events.on(VIEW_RESIZE_EVENT, this.onViewResize, this);
    this.game.events.on(HD_READY_EVENT, this.onHdReady, this);
    this.events.on('kb:fx-lightning', this.onLightning, this);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    this.input.keyboard?.on('keydown-E', this.onAutopilotKey, this);
    // v1.9 anti-AFK: any real control input marks the player as "present"
    // (exempts the LOCK_ON drift allowance; movement also breaks the lock).
    const markInput = (): void => {
      this.lastControlInputAt = this.time.now;
    };
    this.input.keyboard?.on('keydown', markInput);
    this.input.on(Phaser.Input.Events.POINTER_DOWN, markInput);
    this.input.on(Phaser.Input.Events.POINTER_MOVE, markInput);

    // QA / console diagnostics mirror.
    (window as unknown as { __kbVfx?: () => unknown }).__kbVfx = () => this.vfxDebugState();
    (window as unknown as { __kbGimmicks?: () => unknown }).__kbGimmicks = () => this.gimmicks.debugState();
    (window as unknown as { __kbStageVisuals?: () => unknown }).__kbStageVisuals = () => this.stageVisuals.debugState();

    this.loadStage(this.run.activeStageId, { transitionMs: 0, keepBg: false, keepWeather: false, resume });

    // first banner is emitted after HUD has been created
    this.introBannerTimer = this.time.delayedCall(170, () => this.showStageIntro());
  }

  private setupOverlaps(): void {
    // Phaser passes (sprite, groupChild) for sprite-vs-group overlaps and
    // (group1Child, group2Child) for group-vs-group overlaps.
    this.physics.add.overlap(this.playerBullets, this.enemies, this.handleBulletVsEnemy as unknown as ArcadePhysicsCallback, undefined, this);
    this.physics.add.overlap(this.playerBullets, this.boss.partGroup, this.handleBulletVsBossPart as unknown as ArcadePhysicsCallback, undefined, this);
    this.physics.add.overlap(this.boss, this.playerBullets, this.handleBulletVsBossCore as unknown as ArcadePhysicsCallback, undefined, this);
    this.physics.add.overlap(this.playerBullets, this.miniBoss.partGroup, this.handleBulletVsMiniBossPart as unknown as ArcadePhysicsCallback, undefined, this);
    this.physics.add.overlap(this.miniBoss, this.playerBullets, this.handleBulletVsMiniBossCore as unknown as ArcadePhysicsCallback, undefined, this);
    this.physics.add.overlap(this.playerBullets, this.bountyGroup, this.handleBulletVsBounty as unknown as ArcadePhysicsCallback, undefined, this);
    this.physics.add.overlap(this.player, this.enemyBullets, this.handleEnemyBulletVsPlayer as unknown as ArcadePhysicsCallback, undefined, this);
    this.physics.add.overlap(
      this.player,
      this.enemies,
      this.handleEnemyVsPlayer as unknown as ArcadePhysicsCallback,
      this.processEnemyVsPlayer as unknown as ArcadePhysicsCallback,
      this,
    );
    this.physics.add.overlap(this.player, this.pickups, this.handlePickupVsPlayer as unknown as ArcadePhysicsCallback, undefined, this);
    this.physics.add.overlap(
      this.enemyBullets,
      this.enemies,
      this.handleEnemyBulletVsEnemy as unknown as ArcadePhysicsCallback,
      this.processEnemyBulletVsEnemy as unknown as ArcadePhysicsCallback,
      this,
    );
  }

  /* ================================================================ */
  /*  Run / stage lifecycle                                           */
  /* ================================================================ */

  private clearCombatEntities(): void {
    this.enemyBullets.clearAll();
    this.playerBullets.clearAll();
    this.pickups.clearAll();
    const list = this.enemies.getChildren();
    for (let i = 0; i < list.length; i++) {
      const e = list[i] as Enemy;
      if (e.active) e.deactivate();
    }
    this.bossTimeline?.stop();
    this.bossTimeline = null;
    if (this.boss) this.boss.cleanup();
    if (this.miniBoss) this.miniBoss.cleanup();
    this.clearBounties();
    this.clearHazardsState();
    this.clearBlitzState();
    this.introDelayTimer?.remove(false);
    this.introDelayTimer = null;
    this.stageAdvanceTimer?.remove(false);
    this.stageAdvanceTimer = null;
    this.clearBossDeathTimers();
  }

  /** V2 #7: full blitz squad / warning reset (stage change, act change, clear). */
  private clearBlitzState(): void {
    this.blitzWarnUntil = 0;
    this.blitzWarnSide = 0;
    this.blitzSquad = null;
    if (this.blitzGfx) this.blitzGfx.clear();
  }

  private clearBossDeathTimers(): void {
    this.bossDeathDirector?.cancel();
    for (const t of this.bossDeathTimers) t.remove(false);
    this.bossDeathTimers = [];
  }

  private clearHazardsState(): void {
    this.beams = [];
    this.vents = [];
    this.cracks = [];
    for (const r of this.energyRings) {
      if (r.sprite.scene) r.sprite.destroy();
    }
    this.energyRings = [];
    this.beamGraphics?.clear();
    this.envGraphics?.clear();
  }

  private clearBounties(safeBodies = true): void {
    // Guard: during scene shutdown the physics group may already be torn down (children Set cleared).
    const group = this.bountyGroup as unknown as { children?: Iterable<BountyShip> } | undefined;
    if (group?.children) {
      for (const b of group.children) {
        if (!b || !b.active) continue;
        if (safeBodies && b.body) b.deactivate();
        else b.setActive(false).setVisible(false);
      }
    }
    if (this.bountyGfx && this.bountyGfx.scene) this.bountyGfx.clear();
  }

  private loadStage(stageId: string, opts: { transitionMs?: number; keepBg?: boolean; keepWeather?: boolean; resume?: CheckpointData | null }): void {
    const cfg = getStageById(stageId);
    this.stageCfg = cfg;
    this.run.activeStageId = stageId;
    this.run.exDoubled = stageId === 'stageEX_sky';
    if (this.run.mode === 'endless') this.run.prevEndlessId = stageId;

    this.modalOpen = false;
    if (this.input) this.input.enabled = true;
    this.pendingPerkChoices = null;
    this.pendingActChoice = null;

    this.fx.resetForStage();
    this.supportSystem?.reset();
    this.lootSystem?.resetForStage();
    aiDirector.prepareStage(stageId, cfg.boss.key, !!opts.resume);
    // HD hot-plug: kick off the (cached) HD terrain batch for this stage; the
    // procedural terrain + Sobel normal maps are on screen immediately.
    HdAssetLoader.prefetchStage(this, stageId);
    if (!opts.keepBg) {
      ensureStageTextures(this, stageId);
      ensureStageNormalMaps(this, stageId);
      this.bg.loadStage(cfg.theme, opts.transitionMs ?? 0);
    }
    if (!opts.keepWeather) {
      this.weather.setStage(cfg.theme);
    }
    this.environmentDirector.setStage(cfg.theme);
    this.gimmicks.setStage(cfg);
    this.stageVisuals?.setStage(stageId);
    this.fx.setStageVisual(stageId);
    this.stageVisuals?.resetTransient();
    this.weaponVisuals?.reset();
    // Stage atmosphere: ambient light colour, feature light (lava / searchlight…)
    // and the four-stop colour grade used by ParallaxBg.
    this.lightRig.setStage(stageId);

    const accentTextures: Record<string, string> = {
      frost: 'acc_frost',
      energy: 'acc_energy',
      lamp: 'acc_lamp',
      glow: 'acc_glow',
    };
    this.shadows.setAccent(cfg.theme.enemyAccent ? accentTextures[cfg.theme.enemyAccent] ?? '' : '');

    this.outlineDark = !!cfg.theme.enemyBulletPalette.outlineDark;
    this.normalBulletKey = ensureBulletTexture(this, cfg.theme.enemyBulletPalette.normal, false, this.outlineDark);
    this.heavyBulletKey = ensureBulletTexture(this, cfg.theme.enemyBulletPalette.heavy, true, this.outlineDark);

    this.stageClearActive = false;
    this.bossSpawned = false;
    this.bossReady = false;
    this.bossIntroActive = false;
    this.bossDying = false;
    this.bossDeathFinalized = false;
    this.nextInfo = null;
    this.lavaFrozenUntil = 0;
    this.miniBossWarned = false;
    this.miniBossStartMs = 0;
    this.lastDirectorPhase = '';

    this.clearCombatEntities();
    this.stopAutopilotForStageChange();
    this.director.setup(cfg, {
      bossRush: this.run.mode === 'bossRush',
      density: this.density(),
      guaranteedActs: this.run.guaranteedActs,
    });

    this.audio.startBgm(cfg.theme.bgmKey);
    // Reset (not max-merge) invincibility: boss/stage-clear used a huge guard that must not leak across stages.
    this.player.resetInvincible(this.time.now, 1700);

    if (this.run.mode === 'bossRush') {
      this.introDelayTimer?.remove(false);
      this.introDelayTimer = this.time.delayedCall(900, () => {
        if (!this.run.gameOver && !this.bossSpawned && !this.stageClearActive) this.startBossIntro();
      });
    } else if (opts.resume) {
      // Re-import the AI snapshot after prepareStage() reset stage-local fields.
      aiDirector.importSnapshot(opts.resume.ai);
      // Legacy checkpoint compatibility: stored chip slot (no battery field) → inject chip charge.
      if (opts.resume.autopilotSlot && (!opts.resume.ai || opts.resume.ai.aiBatteryMs === undefined)) {
        aiDirector.injectBattery(this.chipInjectMs());
      }
      this.lastScoreRank = aiDirector.scoreRank;
      if (opts.resume.kind === 'pre-final-boss') {
        this.director.stopForFinalBoss();
        this.updateActAtmosphere();
        this.introDelayTimer?.remove(false);
        this.introDelayTimer = this.time.delayedCall(1100, () => {
          if (!this.run.gameOver && !this.bossSpawned && !this.stageClearActive) this.startBossIntro();
        });
      } else {
        this.startAct(this.run.actNumber, this.run.overtimeLevel, { skipAiActStart: true, silentBanner: true });
      }
    } else {
      this.run.actNumber = 1;
      this.run.overtimeLevel = 0;
      this.run.stageElapsedMs = 0;
      aiDirector.onActStart(1, 0);
      this.saveCheckpoint('act-start');
      this.startAct(1, 0, { skipAiActStart: true, silentBanner: true });
    }

    this.lastHudSig = '';
    this.emitHud(true);
  }

  private showStageIntro(): void {
    if (this.run.gameOver || this.run.finished || this.stageClearActive) return;
    const theme = this.stageCfg.theme;
    if (this.run.mode === 'bossRush') {
      this.events.emit(EVENTS.TOAST, {
        text: t('title.toastBossRushFmt', { n: this.run.orderPos + 1, total: this.run.order.length, stage: theme.name }),
        color: '#ffc857',
      });
      return;
    }
    let tip = this.stageCfg.tip;
    let title = `STAGE ${theme.stageNumber}`;
    if (this.run.actNumber > 1 || this.run.overtimeLevel > 0) {
      // Resumed from a mid-stage checkpoint: announce the current act / overtime instead of Stage 01 intro.
      this.showActBanner();
      return;
    }
    const preset = getDurationPreset(this.run.durationPreset);
    const goal = t('game.goal', { label: preset.label, acts: this.run.guaranteedActs });
    if (this.run.mode === 'endless') {
      title = t('game.endlessTitle', { loop: this.run.loop });
      if (this.run.modifier) tip = t('game.endlessModifierFmt', { name: this.run.modifier.name, desc: this.run.modifier.desc, tip: this.stageCfg.tip });
    }
    const color = theme.id === 'stageEX_sky' ? '#ffd76a' : theme.id === 'stage_matrix' ? '#ff3bd4' : (theme.id === 'stage8_space' || theme.id === 'stage_horizon') ? '#c4b5fd' : '#5fe8ff';
    this.events.emit(EVENTS.BANNER, {
      title,
      subtitle: `${theme.name} · ${theme.subtitle}`,
      sub2: goal,
      tip,
      color,
      duration: this.run.mode === 'endless' ? 3200 : 2800,
      size: 'normal',
    } satisfies BannerPayload);
  }

  private advanceAfterClear(): void {
    const info = this.nextInfo;
    if (!info || info.victory || !info.stageId) return;
    this.stageClearActive = false;
    this.run.orderPos = info.orderPos ?? this.run.orderPos;
    this.run.inSecret = !!info.inSecret;
    this.run.loop = info.loop ?? 1;
    if (this.run.mode === 'endless' && info.modifier !== undefined) {
      this.run.modifier = info.modifier;
    }
    this.run.actNumber = 1;
    this.run.overtimeLevel = 0;
    this.run.stageElapsedMs = 0;
    this.run.reviveUsed = false;
    this.loadStage(info.stageId, { keepBg: true, keepWeather: true });
  }

  /* ================================================================ */
  /*  Long-run Acts / Mini-Boss / Perks / Checkpoints                  */
  /* ================================================================ */

  private startAct(actNumber: number, overtimeLevel: number, opts: { skipAiActStart?: boolean; silentBanner?: boolean } = {}): void {
    this.run.actNumber = Math.max(1, actNumber);
    this.run.overtimeLevel = Math.max(0, overtimeLevel);
    this.miniBoss.cleanup();
    this.miniBossWarned = false;
    this.clearBounties();
    this.clearHazardsState();
    this.enemyBullets.clearAll();
    this.playerBullets.clearAll();
    this.autoShieldTimer = 0;
    this.lastDirectorPhase = '';
    if (!opts.skipAiActStart) {
      aiDirector.onActStart(this.run.actNumber, this.run.overtimeLevel);
    }
    this.director.beginAct(this.run.actNumber, this.run.overtimeLevel);
    aiDirector.setActContext(this.run.actNumber, this.run.overtimeLevel, false);
    if (!opts.skipAiActStart) {
      const charge = this.perks.effects.actBombCharge;
      if (charge > 0) {
        const got = this.player.addBombCharge(charge);
        this.fx.popupText(this.player.x, this.player.y - 58, `${t('game.bombOverloadPopup', { charge })}${got ? t('game.bombPlusOneSuffix') : ''}`, '#7ef5ff', 16);
      }
    }
    this.updateActAtmosphere();
    if (!opts.silentBanner && (this.run.actNumber > 1 || this.run.overtimeLevel > 0)) this.showActBanner();
    // v2.0: a support beacon purchased at the requisition shop arrives 3s into the next act.
    const pendingSupport = aiDirector.consumePendingShopSupport();
    if (pendingSupport) {
      const scheduledAct = this.run.actNumber;
      const scheduledOt = this.run.overtimeLevel;
      this.time.delayedCall(3000, () => {
        if (!this.run || this.run.gameOver || this.run.finished || this.stageClearActive) return;
        if (this.run.actNumber !== scheduledAct || this.run.overtimeLevel !== scheduledOt) return;
        this.deliverShopSupport(pendingSupport);
      });
    }
    this.lastHudSig = '';
    this.emitHud(true);
  }

  private deliverShopSupport(kind: 'SUPPORT_WINGMAN' | 'SUPPORT_AIRSTRIKE' | 'SUPPORT_ORBITAL'): void {
    if (kind === 'SUPPORT_WINGMAN') this.supportSystem.callWingmen();
    else if (kind === 'SUPPORT_AIRSTRIKE') this.supportSystem.callAirstrike();
    else this.supportSystem.callOrbital();
    this.events.emit(EVENTS.TOAST, {
      text: t('game.shopSupportArrived'),
      color: '#ffd76a',
    });
  }

  private showActBanner(): void {
    const ot = this.run.overtimeLevel;
    const mult = overtimeScoreMult(ot);
    if (this.run.actNumber > this.run.guaranteedActs) {
      this.events.emit(EVENTS.BANNER, {
        title: `OVERTIME ACT · OT-${ot}`,
        subtitle: t('game.otSub', { mult: mult.toFixed(1) }),
        sub2: t('game.otSub2'),
        tip: t('game.otTip'),
        color: '#ff8a6a',
        duration: 2800,
        size: 'normal',
      } satisfies BannerPayload);
    } else {
      this.events.emit(EVENTS.BANNER, {
        title: `ACT ${this.run.actNumber} / ${this.run.guaranteedActs}`,
        subtitle: t('game.actSubtitle', { stage: this.stageCfg.theme.name }),
        sub2: t('game.actSub2', { elapsed: this.formatElapsed(this.run.stageElapsedMs), total: this.run.guaranteedActs * 3, mult: mult.toFixed(1) }),
        color: '#5fe8ff',
        duration: 2100,
      } satisfies BannerPayload);
    }
  }

  private formatElapsed(ms: number): string {
    const total = Math.max(0, Math.floor(ms / 1000));
    return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
  }

  private updateActAtmosphere(): void {
    if (!this.stageCfg || !this.bg || !this.weather) return;
    const g = Math.max(1, this.run.guaranteedActs);
    const finalPhase = this.bossSpawned || this.bossIntroActive || this.stageClearActive;
    const actProg = finalPhase ? 1 : this.director.actProgress;
    this.bg.setDepthMood(this.stageCfg.theme.id, this.run.actNumber, g, actProg, this.run.overtimeLevel);
    // Ambient light follows the same act curve (noon -> dusk -> alert -> night).
    const moodP = clamp((Math.max(1, this.run.actNumber) - 1 + clamp(actProg, 0, 1)) / g, 0, 1);
    this.lightRig.setActProgress(this.run.overtimeLevel > 0 ? 1 : moodP);
    const phase = finalPhase ? 'miniboss' : this.director.phase;
    this.weather.setDepthStage(this.run.actNumber, this.run.overtimeLevel, phase === 'elite' || phase === 'miniboss');
  }

  private buildCheckpoint(kind: CheckpointKind): CheckpointData {
    const theme = this.stageCfg.theme;
    return {
      version: 1,
      savedAt: Date.now(),
      kind,
      mode: this.run.mode,
      difficulty: this.run.difficulty as DifficultyMode,
      stageId: this.run.activeStageId,
      stageNumber: theme.stageNumber,
      stageName: theme.name,
      orderPos: this.run.orderPos,
      order: this.run.order.slice(),
      inSecret: this.run.inSecret,
      loop: this.run.loop,
      modifierId: this.run.modifier?.id ?? null,
      secretUnlocked: this.run.secretUnlocked,
      exDoubled: this.run.exDoubled,
      stagesCleared: this.run.stagesCleared,
      durationPreset: this.run.durationPreset,
      guaranteedActs: this.run.guaranteedActs,
      actNumber: this.run.actNumber,
      overtimeLevel: this.run.overtimeLevel,
      stageElapsedMs: this.run.stageElapsedMs,
      runTimeMs: this.run.timeMs,
      score: this.run.score,
      combo: this.run.combo,
      maxCombo: this.run.maxCombo,
      graze: this.run.graze,
      kills: this.run.kills,
      lives: this.run.lives,
      bombs: this.player.bombs,
      bombCharge: this.player.bombCharge,
      shield: this.player.shield,
      weaponType: this.player.weaponType,
      weaponLevel: this.player.weaponLevel,
      awakenTier: this.player.awakenTier,
      awakenCharge: this.player.awakenCharge,
      missilePodLevel: this.player.missilePodLevel,
      lifeShards: this.lootSystem.lifeShards,
      autopilotSlot: aiDirector.aiBatteryMs >= 1000,
      perks: this.perks.serialize(),
      ai: aiDirector.exportSnapshot(),
      reviveUsed: this.run.reviveUsed,
    };
  }

  private saveCheckpoint(kind: CheckpointKind): void {
    if (this.run.mode !== 'campaign' || this.run.gameOver || this.run.finished) return;
    saveCheckpointData(this.buildCheckpoint(kind));
  }

  /* ---- Mini-Boss ---- */

  startMiniBoss(): void {
    if (this.run.gameOver || this.stageClearActive || this.bossSpawned || this.miniBoss.isAlive || this.miniBossWarned) return;
    if (this.run.mode === 'bossRush') return;
    this.miniBossWarned = true;
    this.miniBossStartMs = this.run.timeMs;
    const def = getMiniBossDef(this.stageCfg.theme.id);
    const cfg = this.stageCfg.boss;
    const ot = this.run.overtimeLevel;
    const baseHp = (cfg.hp * 0.42 + 26 + (this.run.actNumber - 1) * 14) * (1 + 0.22 * ot);
    // AI artillery: mini-boss persistence is dynamically regulated
    // (liveSkill × flow phase × difficulty × per-act stance).
    aiDirector.setActContext(this.run.actNumber, ot, true);
    // v3.4: mini-bosses inherit 60 % of the boss tier boost (artillery.miniBossHpMult).
    const hp = baseHp * this.enemyHpMul() * aiDirector.artillery.miniBossHpMult;
    this.clearRemainingEnemies();
    this.clearEnemyBulletsToSparks();
    this.clearHazardsState();
    this.clearBounties();
    this.director.markMiniBossStarted();
    this.player.grantInvincible(this.time.now, 1800);
    this.events.emit(EVENTS.BOSS_WARNING, {
      name: def.name,
      title: def.title,
      indexLabel: `MINI-BOSS · ACT ${this.run.actNumber}`,
    } satisfies BossWarningPayload);
    this.audio.playSfx('warning');
    this.fx.shake(180, 0.006);
    this.fx.pulseRing(GAME_WIDTH / 2, 190, def.accent, 0.3, 4.0, 640, 0.8);
    this.miniBoss.setup(def, hp, ot, this.run.actNumber);
    this.lastHudSig = '';
    this.emitHud(true);
  }

  onMiniBossReady(_mb: MiniBoss): void {
    this.events.emit(EVENTS.TOAST, {
      text: t('game.miniBossIncoming'),
      color: '#ffd76a',
    });
    this.lastHudSig = '';
  }

  onMiniBossPartDestroyed(x: number, y: number): void {
    aiDirector.noteKill();
    const ctx: EnemyDropContext = {
      isElite: false, isGround: false, bossPart: true, bossKill: false,
      killValue: 1200, x, y,
    };
    this.lootSystem.decideAndSpawn(ctx);
  }

  onMiniBossDefeated(mb: MiniBoss): void {
    if (this.run.gameOver || this.stageClearActive) return;
    const def = mb.def ?? getMiniBossDef(this.stageCfg.theme.id);
    this.clearRemainingEnemies();
    this.clearHazardsState();
    this.clearBounties();
    // v1.9 修复：曾用 grantInvincible(now, 999999)，而 resetInvincible 只在切关调用——
    // 中 Boss 死在幕中，导致整幕剩余时间完全无敌（"碰弹不掉血"主凶）。
    // 现改为有限的过场保护；弹窗用 scene.pause 冻结时钟，不会在选卡期间耗尽。
    this.player.resetInvincible(this.time.now, 2800);
    this.audio.playSfx('bossExplosion');
    this.fx.whiteFlash(0.4, 220);
    this.fx.shake(480, 0.018);
    this.fx.hitstop(40);
    this.postFx?.triggerShock(0.02, 330);

    // Every enemy bullet bursts into golden medals + physical medal pickups.
    let n = 0;
    let spawned = 0;
    this.enemyBullets.clearAll((b) => {
      n += 1;
      this.fx.medalBurst(b.x, b.y, 2);
      if (spawned < 14 && n % 2 === 0) {
        this.pickups.spawn('MEDAL', b.x, b.y, { value: 200, launchVy: -160, fallSpeed: 130, fromBulletClear: true });
        spawned += 1;
      }
    });
    if (n > 0) {
      this.fx.popupText(this.player.x, this.player.y - 76, t('game.medalsFromBullets', { n }), '#ffd76a', 19);
    }

    // Big loot rain
    this.lootSystem.decideAndSpawn({
      isElite: false, isGround: false, bossPart: false, bossKill: true,
      killValue: 4200, x: mb.x, y: mb.y,
    });
    this.lootSystem.spawnMedalSh(mb.x, 12, 400, -200, mb.y);
    this.lootSystem.spawnMedalSh(clamp(mb.x - 40, 60, GAME_WIDTH - 60), 8, 300, -160, mb.y + 10);
    for (let i = 0; i < 6; i++) {
      this.pickups.spawn('MEDAL', clamp(mb.x + Phaser.Math.Between(-90, 90), 30, GAME_WIDTH - 30), mb.y + Phaser.Math.Between(-10, 30), {
        value: 200, launchVy: -190, fallSpeed: 130,
      });
    }
    const gain = this.addScore(3000 + this.run.actNumber * 600 + this.run.overtimeLevel * 1500, { useCombo: false, source: 'miniboss' });
    this.fx.popupText(mb.x, mb.y - 44, `MINI-BOSS BREAK +${gain}`, '#ffe27a', 22);
    this.fx.pulseRing(mb.x, mb.y, def.accent, 0.3, 4.6, 720, 0.9);
    this.miniBoss.finishDeath();

    this.time.delayedCall(650, () => {
      if (this.run.gameOver || this.run.finished || this.stageClearActive) return;
      this.openPerkChoice();
    });
  }

  /* ---- Roguelike perk 3-choice ---- */

  private openPerkChoice(): void {
    const choices = this.perks.rollChoices(3, {
      actNumber: this.run.actNumber,
      overtimeLevel: this.run.overtimeLevel,
      // V2 #8: "提高挑战" stance significantly raises rare/epic card weights.
      biasRare: aiDirector.perkRareWeightMult(),
    });
    if (choices.length === 0) {
      this.afterPerkSelected();
      return;
    }
    const payload: PerkChoicePayload = {
      actNumber: this.run.actNumber,
      overtimeLevel: this.run.overtimeLevel,
      choices,
    };
    this.pendingPerkChoices = payload;
    this.modalOpen = true;
    this.input.enabled = false;
    this.events.emit(EVENTS.PERK_CHOICES, payload);
    this.scene.pause();
  }

  /**
   * Common hand-back after any modal choice (perk / stance / act): closes the
   * modal gate, restores gameplay input, drops any drag that was live when the
   * scene paused, and unconditionally queues a resume. The resume op is a no-op
   * while already running, and when queued after a still-pending pause it
   * guarantees the scene can never stay frozen with input locked.
   */
  private resumeFromModal(): void {
    this.modalOpen = false;
    if (this.input) this.input.enabled = true;
    this.player?.cancelDrag();
    this.scene.resume();
  }

  /** Called by HUDScene after resuming the scene and applying the player's card pick. */
  onPerkPicked(id: string): void {
    const payload = this.pendingPerkChoices;
    if (!payload) return;
    const choice = payload.choices.find((c) => c.id === id);
    if (!choice) return;
    this.pendingPerkChoices = null;
    this.resumeFromModal();
    const added = this.perks.add(choice.id);
    if (added) {
      aiDirector.setBatteryMaxMult(this.perks.effects.autopilotDurationMult);
      this.fx.pulseRing(this.player.x, this.player.y, 0xffd76a, 0.2, 2.8, 520, 0.9);
      this.fx.popupText(this.player.x, this.player.y - 64, t('game.perkPopup', { name: choice.name }), '#ffd76a', 19);
      // v1.9 EVO: 每选 1 张卡 → 敌军立即同步反制进化（卡片 UI 红字已预告）。
      const evoLabel = choice.evoLabel || t('common.enemySync');
      aiDirector.onPerkPicked(choice.id, evoLabel);
      this.events.emit(EVENTS.TOAST, {
        text: t('game.perkToast', { name: choice.name, desc: choice.desc, stacks: this.perks.stacksOf(choice.id), max: choice.maxStacks, evo: evoLabel, director: aiDirector.evoLabel }),
        color: '#ff8a94',
      });
      this.audio.playSfx('lootCrystal');
    }
    this.lastHudSig = '';
    this.afterPerkSelected();
  }

  /**
   * V2 #8: after every act mini-boss + perk pick the player states a difficulty
   * stance; the choice feeds the AI director's per-act modifiers and is persisted
   * into DirectorProfile.playerPreferenceBias (localStorage) across runs.
   */
  private openPreferencePrompt(): void {
    if (this.skipPreferencePrompt) {
      // QA / debug: keep legacy deterministic flows, without recording a stance.
      this.continueAfterPreference();
      return;
    }
    const payload: PreferencePromptPayload = {
      actNumber: this.run.actNumber,
      overtimeLevel: this.run.overtimeLevel,
      mults: { lower: 0.85, maintain: 1.0, raise: 1.35 },
    };
    this.modalOpen = true;
    this.input.enabled = false;
    this.events.emit(EVENTS.PREFERENCE_PROMPT, payload);
    this.scene.pause();
  }

  /** Called by HUDScene after the player picked a stance card. */
  onPreferencePicked(choice: 'lower' | 'maintain' | 'raise'): void {
    // openPreferencePrompt paused the scene and disabled gameplay input; the
    // same-stage next-act start below does not pass through loadStage (which
    // would restore it), so hand control back here for every stance option.
    this.resumeFromModal();
    aiDirector.notePreference(choice);
    const toastText = choice === 'lower'
      ? t('pref.toastLower')
      : choice === 'raise'
        ? t('pref.toastRaise')
        : t('pref.toastMaintain');
    this.events.emit(EVENTS.TOAST, { text: toastText, color: choice === 'raise' ? '#ff8a6a' : choice === 'lower' ? '#5cff9d' : '#7ef5ff' });
    this.continueAfterPreference();
  }

  private continueAfterPreference(): void {
    if (this.run.actNumber >= this.run.guaranteedActs) {
      this.openActChoice();
      return;
    }
    const nextAct = this.run.actNumber + 1;
    this.run.actNumber = nextAct;
    aiDirector.onActStart(nextAct, this.run.overtimeLevel);
    this.saveCheckpoint('act-start');
    this.startAct(nextAct, this.run.overtimeLevel, { skipAiActStart: true });
  }

  /* ================================================================ */
  /*  v2.0 军功补给站 (Requisition Shop)                               */
  /* ================================================================ */

  private buildShopPayload(): ShopPayload {
    const req = aiDirector.reqPoints;
    const items: ShopItemOffer[] = [];
    for (let i = 0; i < SHOP_ITEM_ORDER.length; i++) {
      const id = SHOP_ITEM_ORDER[i];
      const def = SHOP_ITEM_DEFS[id];
      const cost = aiDirector.shopCost(id);
      const limitBlocked = aiDirector.shopLimitBlocked(id);
      const limitLabel = aiDirector.shopLimitLabel(id);
      const count = aiDirector.reqPurchases[id].count;
      let name = def.name;
      let desc = '';
      let canBuy = !limitBlocked && req >= cost;
      let reason = limitBlocked ? t('shop.reasonBought') : req < cost ? t('shop.reasonNeed', { n: cost - req }) : t('shop.buy');
      const limitMap: Record<string, string> = {
        '不限购': t('shop.limitUnlimited'),
        '每幕限 1': t('shop.limitOnePerAct'),
        '每 2 幕限 1': t('shop.limitOnePer2Acts'),
      };
      const shownLimit = limitMap[limitLabel] ?? limitLabel;
      if (id === 'battery') {
        desc = t('shop.item.battery.desc');
        if (aiDirector.aiBatteryMs >= aiDirector.maxBatteryMs) {
          canBuy = false;
          reason = t('shop.reasonBatteryFull');
        }
      } else if (id === 'shield') {
        desc = t('shop.item.shield.desc');
        if (this.player.shield >= 2) {
          canBuy = false;
          reason = t('shop.reasonShieldFull');
        }
      } else if (id === 'bomb') {
        desc = t('shop.item.bomb.desc');
        if (this.player.bombs >= 5) {
          canBuy = false;
          reason = t('shop.reasonBombFull');
        }
      } else if (id === 'shard') {
        if (this.run.lives >= 5) {
          name = t('loot.SHIELD');
          desc = t('shop.reasonShardFull');
          if (this.player.awakenTier >= 3) {
            canBuy = false;
            reason = t('shop.reasonShardFull');
          }
        } else {
          desc = t('shop.item.shard.desc');
        }
      } else if (id === 'support') {
        const nextKind = aiDirector.peekNextSupportKind();
        const nextName = nextKind === 'SUPPORT_WINGMAN'
          ? t('loot.SUPPORT_WINGMAN')
          : nextKind === 'SUPPORT_AIRSTRIKE' ? t('loot.SUPPORT_AIRSTRIKE') : t('loot.SUPPORT_ORBITAL');
        name = `${t('shop.item.support.name')} · ${nextName}`;
        desc = t('shop.item.support.desc');
      }
      items.push({
        id,
        name,
        en: def.en,
        glyph: def.glyph,
        desc,
        cost,
        canBuy,
        reason,
        count,
        limitLabel: shownLimit,
      });
    }
    return {
      actNumber: this.run.actNumber,
      overtimeLevel: this.run.overtimeLevel,
      reqPoints: req,
      reqRemainder: Math.floor(aiDirector.reqRemainder),
      hoardPct: aiDirector.hoardBonusPct,
      score: this.run.score,
      items,
    };
  }

  private openRequisitionShop(): void {
    if (this.run.gameOver || this.run.finished || this.stageClearActive) {
      this.openPreferencePrompt();
      return;
    }
    // The rest-flow shop always shows its 5 slots (broke players just see greyed
    // cards + prominent 跳过 / 继续), unless the debug/QA skip path bypasses it.
    const payload = this.buildShopPayload();
    this.shopOpen = true;
    this.modalOpen = true;
    this.input.enabled = false;
    this.audio.playSfx('radioCall');
    this.events.emit(EVENTS.SHOP_OPEN, payload);
    this.scene.pause();
  }

  /** Called by HUDScene after each purchase attempt; returns refreshed offers. */
  onShopBuy(id: string): ShopPayload {
    if (!this.shopOpen) return this.buildShopPayload();
    const itemId = id as ShopItemId;
    const offer = this.buildShopPayload().items.find((it) => it.id === itemId);
    if (!offer || !offer.canBuy) return this.buildShopPayload();
    if (!aiDirector.purchaseShopItem(itemId)) return this.buildShopPayload();
    if (itemId === 'battery') {
      aiDirector.injectBattery(SHOP_BATTERY_GRANT_MS);
    } else if (itemId === 'shield') {
      this.player.grantShield(this.time.now);
    } else if (itemId === 'bomb') {
      this.player.addBomb();
    } else if (itemId === 'shard') {
      if (this.run.lives >= 5) this.player.addAwakenCharge(1);
      else this.lootSystem.grantLifeShard();
    }
    // support: pendingShopSupport already stored by purchaseShopItem → delivered next act.
    this.audio.playSfx('lootCrystal');
    this.lastHudSig = '';
    this.emitHud(true);
    return this.buildShopPayload();
  }

  /** Called by HUDScene when the player presses 跳过 / 继续. */
  onShopClosed(): void {
    if (!this.shopOpen) return;
    this.shopOpen = false;
    this.resumeFromModal();
    if (aiDirector.scoreRank !== this.lastScoreRank) this.onScoreRankChanged();
    this.openPreferencePrompt();
  }

  /* ================================================================ */
  /*  v2.0 积分里程碑空投 & 评级反馈                                   */
  /* ================================================================ */

  /** Spawns one non-blocking command supply pod (or direct +2s battery) per milestone hit. */
  private spawnMilestoneReward(): void {
    const ctx = this.milestoneCtx;
    const limit = DIFFICULTY_SPECS[this.run.difficulty];
    ctx.lives = this.run.lives;
    ctx.maxLives = limit.lives;
    ctx.shield = this.player.shield;
    ctx.bombs = this.player.bombs;
    ctx.weaponLevel = this.player.weaponLevel;
    const actIdx = Math.max(0, this.run.actNumber - 1);
    ctx.expectedWeaponLevel = clamp(
      1 + Math.floor(actIdx * 0.65 + this.director.actProgress * 0.7) + (this.run.mode === 'bossRush' ? 2 : 0),
      2,
      6,
    );
    ctx.awakenTier = this.player.awakenTier;
    ctx.copilotActive = this.supportSystem.copilotActive;
    ctx.supportActive = this.supportSystem.supportActive;
    const ratio = this.run.lives / Math.max(1, limit.lives);
    ctx.lowLife = ratio <= 0.35 || (this.run.lives <= 1 && limit.id !== 'hard');
    const num = aiDirector.shiftMilestoneNumber();
    const reward: MilestoneReward = aiDirector.pickMilestoneReward(ctx, num);
    const label = reward === 'BATTERY_2S' ? t('game.battery2s') : reward;
    aiDirector.logDecision(`[里程碑 #${num} 达成 → 指挥部嘉奖空投 ${label}]`);
    // Crisp radio chime + bottom safe-zone banner; NEVER pauses combat.
    this.audio.playSfx('lootRadio');
    this.events.emit(EVENTS.RADIO_BANNER, {
      callsign: 'HQ COMMAND',
      detail: t('game.milestoneRadio'),
      color: '#ffd76a',
    });
    if (reward === 'BATTERY_2S') {
      aiDirector.injectBattery(2000);
      this.fx.pulseRing(this.player.x, this.player.y, 0xffd76a, 0.22, 2.6, 560, 0.9);
      this.fx.popupText(this.player.x, this.player.y - 66, t('game.hqBattery'), '#ffd76a', 18);
    } else {
      this.lootSystem.spawnCommandPod(reward);
      this.fx.popupText(this.player.x, this.player.y - 66, t('game.hqReward', { label }), '#ffd76a', 18);
    }
    if (aiDirector.scoreRank === 'SS') {
      // SS rank: golden medal burst feedback (pure visual, no extra budget).
      this.fx.medalBurst(this.player.x, this.player.y - 8, 12);
      this.fx.pulseRing(this.player.x, this.player.y, 0xffe27a, 0.25, 3.3, 640, 0.9);
    }
    this.audio.playSfx('lootOneUp');
  }

  private onScoreRankChanged(): void {
    const rank = aiDirector.scoreRank;
    this.lastScoreRank = rank;
    if (rank === 'C') return;
    const bonus = rank === 'SS' ? t('rank.bonusSS')
      : rank === 'S' ? t('rank.bonusS')
        : rank === 'A' ? t('rank.bonusA') : t('rank.bonusC');
    if (rank === 'SS') {
      this.fx.medalBurst(this.player.x, this.player.y - 8, 14);
      this.fx.pulseRing(this.player.x, this.player.y, 0xffd76a, 0.28, 3.6, 680, 0.95);
      this.fx.whiteFlash(0.14, 160);
      this.audio.playSfx('lootOneUp');
    } else if (rank === 'S') {
      this.fx.pulseRing(this.player.x, this.player.y, 0xffd76a, 0.22, 2.6, 560, 0.85);
    }
    aiDirector.logDecision(`[评分升级 ${rank} · ${bonus}]`);
    this.events.emit(EVENTS.TOAST, { text: t('game.rankToast', { rank, bonus }), color: '#ffd76a' });
  }

  private afterPerkSelected(): void {
    // v2.0: 幕末休整流程 = 强化三选一 → 军功补给站 → 难度表态 → 下一幕。
    // Debug/QA harness (?debug=1) keeps the legacy deterministic flow.
    if (this.skipPreferencePrompt) {
      this.openPreferencePrompt();
      return;
    }
    this.openRequisitionShop();
  }

  /* ---- Overtime / Final Boss choice ---- */

  private openActChoice(): void {
    const preset = getDurationPreset(this.run.durationPreset);
    const payload: ActChoicePayload = {
      actNumber: this.run.actNumber,
      guaranteedActs: this.run.guaranteedActs,
      overtimeLevel: this.run.overtimeLevel,
      nextOvertimeLevel: this.run.overtimeLevel + 1,
      currentMult: overtimeScoreMult(this.run.overtimeLevel),
      nextMult: overtimeScoreMult(this.run.overtimeLevel + 1),
      stageElapsedMs: this.run.stageElapsedMs,
      presetLabel: preset.label,
      isInfinite: preset.infinite,
    };
    this.pendingActChoice = payload;
    this.modalOpen = true;
    this.input.enabled = false;
    this.events.emit(EVENTS.ACT_CHOICE, payload);
    this.scene.pause();
  }

  onActChoice(choice: 'final' | 'overtime'): void {
    if (!this.pendingActChoice) return;
    this.pendingActChoice = null;
    this.resumeFromModal();
    if (choice === 'final') {
      aiDirector.applyFinalBossPreference();
      this.startFinalBossSequence();
      return;
    }
    const nextOt = this.run.overtimeLevel + 1;
    const nextAct = this.run.actNumber + 1;
    this.run.actNumber = nextAct;
    this.run.overtimeLevel = nextOt;
    aiDirector.onActStart(nextAct, nextOt);
    this.saveCheckpoint('act-start');
    this.startAct(nextAct, nextOt, { skipAiActStart: true });
    this.fx.pulseRing(this.player.x, this.player.y, 0xff7a6a, 0.25, 3.2, 620, 0.9);
    this.events.emit(EVENTS.TOAST, {
      text: t('game.otContinueToast', { ot: nextOt, mult: overtimeScoreMult(nextOt).toFixed(1) }),
      color: '#ff9a6a',
    });
    this.audio.playSfx('energy');
  }

  private startFinalBossSequence(): void {
    this.director.stopForFinalBoss();
    this.miniBoss.cleanup();
    this.clearBounties();
    this.clearHazardsState();
    this.enemyBullets.clearAll();
    this.clearRemainingEnemies();
    this.playerBullets.clearAll();
    this.saveCheckpoint('pre-final-boss');
    this.bossSpawned = false;
    this.bossDeathFinalized = false;
    this.startBossIntro();
  }

  /* ---- Bounty ships & supply caches ---- */

  spawnBounty(kind: BountyKind = 'gold'): void {
    if (this.run.gameOver || this.stageClearActive || this.bossSpawned || this.miniBoss.isAlive) return;
    const children = this.bountyGroup.getChildren();
    let activeCount = 0;
    for (let i = 0; i < children.length; i++) if ((children[i] as BountyShip).active) activeCount += 1;
    if (activeCount >= 2) return;
    const dir: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
    const y = Phaser.Math.Between(140, 360);
    const ship = this.bountyGroup.get(-80, y) as BountyShip | null;
    if (!ship) return;
    const scale = this.enemyHpMul() * (1 + 0.18 * this.run.overtimeLevel);
    ship.spawn(kind, dir, y, scale);
    this.fx.pulseRing(ship.x, ship.y, kind === 'gold' ? 0xffd76a : 0xa78bfa, 0.2, 2.2, 480, 0.85);
    this.events.emit(EVENTS.TOAST, {
      text: kind === 'gold'
        ? t('game.bountySpawnGold')
        : t('game.bountySpawnObsidian'),
      color: kind === 'gold' ? '#ffd76a' : '#c4b5fd',
    });
    this.audio.playSfx('radioCall');
  }

  spawnSupplyCache(): void {
    if (this.run.gameOver || this.stageClearActive) return;
    const x = Phaser.Math.Between(70, GAME_WIDTH - 70);
    const y = -26;
    this.pickups.spawn('MEDAL', x - 22, y, { value: 200, fallSpeed: 110 });
    this.pickups.spawn('MEDAL', x + 22, y - 16, { value: 200, fallSpeed: 115 });
    const pool: ('BOMB_CELL' | 'SHIELD' | 'REPAIR_KIT' | 'MAGNET')[] = ['BOMB_CELL', 'SHIELD', 'REPAIR_KIT', 'MAGNET'];
    const kind = pool[Math.floor(Math.random() * pool.length)];
    this.lootSystem.spawnItem(kind, x, y - 34);
    this.events.emit(EVENTS.TOAST, { text: t('game.supplyDrop'), color: '#7ef5ff' });
  }

  triggerWeatherRage(): void {
    if (this.run.gameOver || this.stageClearActive) return;
    this.weather.triggerRage(26000);
    this.events.emit(EVENTS.TOAST, { text: t('game.stormRage'), color: '#ffb347' });
    this.audio.playSfx('thunder');
  }

  onBountyDestroyed(ship: BountyShip): void {
    if (this.run.gameOver) return;
    const gold = ship.kind === 'gold';
    const x = ship.x;
    const y = ship.y;
    const color = gold ? 0xffd76a : 0xa78bfa;
    this.fx.spawnExplosion(x, y, 2.2, true, color);
    this.fx.whiteFlash(0.22, 160);
    this.fx.pulseRing(x, y, color, 0.25, 3.6, 640, 0.9);
    this.audio.playSfx('bossExplosion');
    aiDirector.noteKill();
    const gain = this.addScore(gold ? 2600 : 6200, { useCombo: false, source: 'bounty' });
    this.fx.popupText(x, y - 30, `BOUNTY +${gain}`, '#ffe27a', 21);

    // Huge golden medal shower
    const medalCount = gold ? 14 : 22;
    const medalValue = gold ? 400 : 600;
    this.lootSystem.spawnMedalSh(x, Math.min(12, medalCount), medalValue, -210, y);
    for (let i = 0; i < medalCount - Math.min(12, medalCount); i++) {
      this.pickups.spawn('MEDAL', clamp(x + Phaser.Math.Between(-80, 80), 26, GAME_WIDTH - 26), y + Phaser.Math.Between(-12, 20), {
        value: medalValue, launchVy: -180, fallSpeed: 128,
      });
    }
    // Rare supplies / support beacons
    if (gold) {
      const drops: ('CRYSTAL_WEAPON' | 'SHIELD' | 'SUPPORT_WINGMAN' | 'SUPPORT_AIRSTRIKE' | 'BOMB_CELL' | 'MISSILE_POD')[] =
        ['CRYSTAL_WEAPON', 'SHIELD', 'SUPPORT_WINGMAN', 'SUPPORT_AIRSTRIKE', 'BOMB_CELL', 'MISSILE_POD'];
      const n = Math.random() < 0.5 ? 2 : 1;
      for (let i = 0; i < n; i++) {
        this.lootSystem.spawnItem(drops[(Math.floor(Math.random() * drops.length) + i) % drops.length], clamp(x + (i === 0 ? -26 : 26), 36, GAME_WIDTH - 36), y + 4);
      }
      this.events.emit(EVENTS.TOAST, { text: t('game.bountyKilled'), color: '#ffd76a' });
    } else {
      const drops: ('MISSILE_POD' | 'OVERDRIVE' | 'AI_COPILOT' | 'SUPPORT_ORBITAL' | 'SHIELD' | 'CRYSTAL_WEAPON' | 'ONE_UP')[] =
        ['MISSILE_POD', 'OVERDRIVE', 'AI_COPILOT', 'SUPPORT_ORBITAL', 'SHIELD', 'CRYSTAL_WEAPON', 'ONE_UP'];
      for (let i = 0; i < 3; i++) {
        let kind = drops[Math.floor(Math.random() * drops.length)];
        if (kind === 'ONE_UP' && Math.random() > 0.35) kind = 'CRYSTAL_WEAPON';
        this.lootSystem.spawnItem(kind, clamp(x + (i - 1) * 30, 36, GAME_WIDTH - 36), y + 4 + i * 4);
      }
      this.events.emit(EVENTS.TOAST, { text: t('game.blackBountyKilled'), color: '#c4b5fd' });
    }
    ship.deactivate();
    this.lastHudSig = '';
  }

  onBountyEscaped(ship: BountyShip): void {
    const gold = ship.kind === 'gold';
    ship.deactivate();
    if (!this.run.gameOver) {
      this.events.emit(EVENTS.TOAST, {
        text: gold ? t('game.bountyEscapedGold') : t('game.bountyEscapedObsidian'),
        color: '#8aa2bd',
      });
    }
  }

  /* ---- Revive from checkpoint ---- */

  private triggerRevivePrompt(): void {
    const cp = loadCheckpointData();
    if (!cp) {
      this.finishRun(false);
      return;
    }
    const cost = Math.round(cp.score * 0.25);
    const payload: RevivePromptPayload = {
      cost,
      actNumber: cp.actNumber,
      overtimeLevel: cp.overtimeLevel,
      stageElapsedMs: cp.stageElapsedMs,
      stageLabel: formatCheckpointLabel(cp, (ms) => this.formatElapsed(ms)),
      stageName: cp.stageName,
    };
    this.events.emit(EVENTS.REVIVE_PROMPT, payload);
  }

  onReviveChoice(accept: boolean): void {
    if (!this.run || !this.run.gameOver) return;
    const cp = loadCheckpointData();
    if (!accept || !cp) {
      this.finishRun(false);
      return;
    }
    const cost = Math.round(cp.score * 0.25);
    this.audio.clearBgm();
    this.scene.restart({
      mode: cp.mode,
      startStageIndex: cp.orderPos,
      difficulty: cp.difficulty as Difficulty,
      resumeCheckpoint: true,
      reviveCost: cost,
      reviveUsed: true,
    } satisfies GameStartData);
  }

  private computeNextInfo(): NextStageInfo {
    const m = this.run.mode;
    if (m === 'campaign') {
      // v3.0: 15 关线性主线（stageEX_sky 已升级为主线第 10 关）
      const nextIdx = this.run.orderPos + 1;
      if (nextIdx < this.run.order.length) {
        return { stageId: this.run.order[nextIdx], orderPos: nextIdx, inSecret: false, loop: 1 };
      }
      return { victory: true };
    }
    if (m === 'bossRush') {
      const nextIdx = this.run.orderPos + 1;
      if (nextIdx < this.run.order.length) {
        return { stageId: this.run.order[nextIdx], orderPos: nextIdx, inSecret: false, loop: 1 };
      }
      return { victory: true };
    }
    const loop = this.run.loop + 1;
    const stageId = pickEndlessStage(this.run.prevEndlessId);
    return {
      stageId,
      orderPos: loop - 1,
      inSecret: false,
      loop,
      modifier: pickEndlessModifier(this.run.modifier?.id ?? null),
    };
  }

  private prefetchNextStage(): void {
    const info = this.computeNextInfo();
    if (info.stageId) {
      const cfg = getStageById(info.stageId);
      ensureStageTextures(this, cfg.theme.id);
      ensureStageNormalMaps(this, cfg.theme.id);
      HdAssetLoader.prefetchStage(this, cfg.theme.id);
    }
  }

  /* ================================================================ */
  /*  Modifiers / difficulty                                          */
  /* ================================================================ */

  private get modId(): string {
    return this.run.modifier?.id ?? '';
  }

  private scrollMul(): number {
    let m = 1;
    if (this.modId === 'swift') m *= 1.12;
    if (this.run.mode === 'endless') m *= 1 + Math.min(0.25, (this.run.loop - 1) * 0.02);
    return m;
  }

  private enemyBulletSpeedMul(): number {
    let m = 1;
    if (this.run.mode === 'endless') m += Math.min(0.42, (this.run.loop - 1) * 0.035);
    else if (this.run.mode === 'bossRush') m += 0.04 + Math.min(0.2, this.run.orderPos * 0.015);
    else {
      const stageIdx = this.run.orderPos;
      m += stageIdx * 0.012;
    }
    if (this.modId === 'fast_bullets') m += 0.14;
    return m;
  }

  private enemyHpMul(): number {
    let m = 1;
    if (this.run.mode === 'endless') m += (this.run.loop - 1) * 0.08;
    if (this.modId === 'veteran') m += 0.25;
    return m;
  }

  private bossHpMul(): number {
    let m = 1;
    if (this.run.mode === 'bossRush') m = 0.9;
    if (this.run.mode === 'endless') m += (this.run.loop - 1) * 0.2;
    if (this.modId === 'giant_boss') m += 0.35;
    // Overtime acts harden the final boss slightly (+12% HP per overtime level).
    m *= 1 + 0.12 * Math.min(6, this.run.overtimeLevel);
    return m;
  }

  private density(): number {
    if (this.run.mode !== 'endless') return 1;
    let d = 1 + Math.min(0.7, (this.run.loop - 1) * 0.1);
    if (this.modId === 'dense') d += 0.3;
    return d;
  }

  private dropMul(): number {
    return this.modId === 'treasure' ? 1.8 : 1;
  }

  medalMul(): number {
    return this.modId === 'double_medals' ? 2 : 1;
  }

  stageScoreMul(): number {
    return this.run.exDoubled ? 2 : 1;
  }

  /** Global score multiplier: EX doubling × overtime (+0.5× per OT act) × Risk/Reward perk × V2 stance bias. */
  scoreMulTotal(): number {
    return this.stageScoreMul()
      * overtimeScoreMult(this.run.overtimeLevel)
      * (this.perks?.effects.scoreMult ?? 1)
      * aiDirector.actScoreBiasMult();
  }

  private comboMultiplier(): number {
    return Math.min(4, 1 + Math.floor(this.run.combo / 10) * 0.5);
  }

  currentScrollSpeed(): number {
    return this.currentScrollSpeedValue;
  }

  isBombActive(): boolean {
    return this.time.now < (this.bombActiveUntil ?? 0);
  }

  private bombActiveUntil = 0;

  isRunOver(): boolean {
    return !this.run || this.run.gameOver;
  }

  canPlayerShoot(): boolean {
    return !this.run.gameOver && !this.stageClearActive && !this.player.dead;
  }

  /* ================================================================ */
  /*  Stage Director callbacks                                        */
  /* ================================================================ */

  /** v3.0: 对外暴露当前活动中的敌方激光束（棱镜水晶折反射用）。 */
  getBeamHazards(): BeamHazard[] {
    return this.beams;
  }

  /** v3.0: THE DIRECTOR 转阶段电台互动 —— 按玩家实时表现动态吐槽。 */
  directorTaunt(phaseIndex: number): void {
    const graze = this.run.graze;
    const combo = this.run.maxCombo;
    const evo = aiDirector.evoLevel;
    const diffEn = aiDirector.spec.en;
    let detail: string;
    if (graze >= 80) {
      detail = t('taunt.graze', { n: graze });
    } else if (combo >= 60) {
      detail = t('taunt.combo', { n: combo });
    } else if (evo >= 2) {
      detail = t('taunt.evo', { evo: aiDirector.evoLabel });
    } else if (phaseIndex >= 2) {
      detail = t('taunt.phase', { n: phaseIndex + 1, diff: diffEn });
    } else {
      detail = t('taunt.default', { gen: aiDirector.profile.generation });
    }
    this.events.emit(EVENTS.RADIO_BANNER, { callsign: 'THE DIRECTOR', detail, color: '#ff3bd4' });
    this.events.emit(EVENTS.TOAST, { text: t('taunt.toast', { detail }), color: '#ff3bd4' });
    if (this.boss) this.fx.popupText(this.boss.x, Math.max(120, this.boss.y - 70), `「${detail.slice(0, 12)}…」`, '#ffd24a', 15);
  }

  triggerEnvironment(ev: StageEnvironmentEvent): void {
    switch (ev.type) {
      case 'lavaVent': {
        if (this.time.now < this.lavaFrozenUntil) {
          this.fx.popupText(this.player.x, this.player.y - 56, t('game.lavaFrozenPopup'), '#8fe8ff', 18);
          this.events.emit(EVENTS.TOAST, { text: t('game.lavaFrozen'), color: '#8fe8ff' });
          return;
        }
        const n = ev.count ?? 1;
        for (let i = 0; i < n; i++) {
          const x = i === 0 && ev.x !== undefined ? ev.x : 95 + ((i + 0.5) / n) * (GAME_WIDTH - 190) + Phaser.Math.Between(-24, 24);
          this.vents.push({
            x: clamp(x, 44, GAME_WIDTH - 44),
            y: Phaser.Math.Between(520, 740),
            age: 0,
            warnMs: 1200,
            activeMs: 560,
            hit: false,
            seed: Math.random() * 10,
          });
        }
        if (this.vents.length > 0) {
          this.events.emit(EVENTS.TOAST, { text: t('game.lavaWarn'), color: '#ffb347' });
        }
        break;
      }
      case 'iceCrack': {
        const x = ev.x ?? Phaser.Math.Between(120, GAME_WIDTH - 120);
        this.cracks.push({ x, y: 400, age: 0, warnMs: 950, done: false, seed: Math.random() * 10 });
        this.events.emit(EVENTS.TOAST, { text: t('game.iceCrack'), color: '#bfefff' });
        break;
      }
      case 'energyRing': {
        const x = clamp(ev.x ?? GAME_WIDTH / 2, 70, GAME_WIDTH - 70);
        const sprite = this.add.image(x, -64, 'ring');
        sprite.setDepth(DEPTH.PICKUP + 2).setBlendMode(Phaser.BlendModes.ADD).setTint(0x4ff3ff).setScale(1.12);
        this.energyRings.push({ sprite, done: false, seed: Math.random() * 10 });
        break;
      }
      case 'medalRain': {
        const count = ev.count ?? 10;
        for (let i = 0; i < count; i++) {
          this.pickups.spawn('MEDAL', Phaser.Math.Between(28, GAME_WIDTH - 28), -24 - i * Phaser.Math.Between(24, 42), {
            value: 300,
            fallSpeed: Phaser.Math.Between(100, 175),
            sway: 26,
            seed: i * 1.7,
          });
        }
        this.events.emit(EVENTS.TOAST, { text: t('game.goldTide'), color: '#ffd76a' });
        break;
      }
      case 'meteorShower': {
        const count = ev.count ?? 3;
        for (let i = 0; i < count; i++) {
          this.spawnEnemy('meteor', Phaser.Math.Between(50, GAME_WIDTH - 50), -46 - i * 58, {
            speedY: Phaser.Math.Between(140, 185) + i * 10,
            driftX: Phaser.Math.Between(-40, 40),
          });
        }
        this.events.emit(EVENTS.TOAST, { text: t('game.meteorSwarm'), color: '#ffc478' });
        break;
      }
    }
  }

  spawnWaveEnemy(wave: StageWave, index: number, count: number, _density: number): void {
    const kind = wave.kind;
    const stats = this.getEnemyStatsSafe(kind);
    const spread = wave.spread ?? 0;
    let x = wave.x ?? GAME_WIDTH / 2;
    const formation = wave.formation ?? 'line';
    const defaultY = stats.air ? -56 : -70;
    let y = wave.y ?? defaultY;

    switch (formation) {
      case 'line':
      case 'row':
        if (count > 1) x = x + (index / (count - 1) - 0.5) * spread;
        break;
      case 'column':
        break;
      case 'diagL':
        x = clamp(x - index * 52, 28, GAME_WIDTH - 28);
        break;
      case 'diagR':
        x = clamp(x + index * 52, 28, GAME_WIDTH - 28);
        break;
      case 'sides':
        x = index % 2 === 0 ? x - spread / 2 : x + spread / 2;
        break;
      case 'scatter':
        x = Phaser.Math.Between(40, GAME_WIDTH - 40);
        break;
    }

    const opts = { ...(wave.opts ?? {}) };
    if (kind === 'transport') {
      // x/y supplied by the wave config
    } else if (kind === 'trainCar') {
      y = wave.y ?? 140;
    } else if (kind === 'gravityNode') {
      opts.targetY = wave.y ?? 215;
      y = -64;
      x = clamp(x, 76, GAME_WIDTH - 76);
    } else if (kind === 'runwayPlane') {
      x = wave.x ?? 126;
      y = wave.y ?? 795;
      opts.runwayX = x;
      opts.y = y;
    } else if (kind === 'fortress') {
      // V2 ground fortress: anchors at the altitude the director scheduled.
      y = wave.y ?? -96;
      if (opts.targetY === undefined) opts.targetY = 170 + Math.floor(Math.random() * 90);
      x = clamp(x, 80, GAME_WIDTH - 80);
    } else if (kind === 'laserEmitter') {
      y = wave.y ?? -76;
      x = clamp(x, 60, GAME_WIDTH - 60);
    } else if (kind === 'blitz') {
      y = wave.y ?? -60;
    } else {
      x = clamp(x, 26, GAME_WIDTH - 26);
      if (kind === 'meteor') y = wave.y ?? -48;
    }
    opts.seed = (opts.seed ?? 0) + index * 1.37 + Math.random();
    this.spawnEnemy(kind, x, y, opts);
  }

  private getEnemyStatsSafe(kind: StageWave['kind']) {
    // Avoid importing the full stats table at the top: lookup is only used for `air`.
    const airKinds = new Set([
      'scout', 'interceptor', 'bomber', 'gunship', 'drone', 'transport', 'stealth', 'runwayPlane', 'meteor', 'seeker', 'blitz',
    ]);
    return { air: airKinds.has(kind) };
  }

  spawnEnemy(kind: StageWave['kind'], x: number, y: number, opts: Parameters<Enemy['configure']>[3] = {}): Enemy | null {
    if (this.activeEnemyCount() >= 72) return null;
    const e = this.enemies.get(-200, -200) as Enemy | null;
    if (!e) return null;
    const mods = aiDirector.modifiers;
    const fx = this.perks?.effects;
    const eliteEligible = kind !== 'commTower' && kind !== 'valve' && kind !== 'oilTank' && kind !== 'meteor'
      // V2 ground arms & blitz raiders carry their own identity instead of the generic elite roll.
      && kind !== 'fortress' && kind !== 'missileTruck' && kind !== 'laserEmitter' && kind !== 'blitz';
    const elite = eliteEligible && (aiDirector.rollElite() || Math.random() < (fx?.eliteChanceBonus ?? 0));
    const hpScale = this.enemyHpMul() * mods.enemyHpMult * (fx?.enemyHpMult ?? 1) * (elite ? 1.45 : 1);
    e.configure(kind, x, y, opts, hpScale, 1);
    if (elite) {
      e.elite = true;
      e.setScale(1.14);
      this.fx.pulseRing(x, y, 0xffd76a, 0.12, 0.62, 260, 0.62);
      // v1.9 EVO 视觉：EVO II+ 的精英带红紫脉冲尾翼标识（更高压迫感一眼可辨）。
      if (aiDirector.evoLevel >= 2) {
        e.setTint(0xff9ad9);
        this.fx.pulseRing(x, y, 0xff4fd8, 0.14, 0.72, 300, 0.7);
      }
    }
    // ---- V2 #6: AI-assigned weapon reinforcement tier for enemy fighters ----
    if (kind === 'scout' || kind === 'interceptor' || kind === 'bomber' || kind === 'gunship' || kind === 'stealth') {
      const tier = aiDirector.assignEnemyTier();
      if (tier > 1) e.applyWeaponTier(tier);
    } else if (kind === 'blitz' && opts.blitzLeader) {
      e.applyWeaponTier(aiDirector.assignEnemyTier(2));
    }
    // ---- V2 #9: AI-regulated hex shields (fortress always; elites by chance; blitz leader) ----
    if (kind === 'fortress') {
      e.attachShield(aiDirector.enemyShieldHp('fortress'), aiDirector.enemyShieldTtlMs(), 0xffc857);
    } else if (kind === 'blitz' && opts.blitzLeader) {
      e.attachShield(aiDirector.enemyShieldHp('blitz'), aiDirector.enemyShieldTtlMs(), 0xff4fd8);
    } else if (elite && Math.random() < aiDirector.enemyEliteShieldChance()) {
      e.attachShield(aiDirector.enemyShieldHp('elite'), aiDirector.enemyShieldTtlMs(), 0xffc857);
    }
    return e;
  }

  /**
   * V2 opening soft-start: during the first 20s of act 1 every enemy fire
   * cadence is stretched so hard mode can no longer melt the player at 33s.
   */
  softFireRateMul(): number {
    if (this.run.mode === 'bossRush') return 1;
    if (this.run.actNumber === 1 && !this.bossSpawned) {
      const t = this.director.actTimeMs;
      if (t < 20000) return 0.74 + 0.26 * (t / 20000);
    }
    return 1;
  }

  /** Homing target provider for ENEMY projectiles: only the player (never enemies/bosses). */
  readonly playerHomingTarget = (): { x: number; y: number } | null => {
    if (this.player.dead || this.run.gameOver) return null;
    return { x: this.player.x, y: this.player.y };
  };

  /**
   * V2 per-stage laser accent so the laser emitter reads differently on every map.
   */
  private laserColor(): number {
    switch (this.stageCfg.theme.id) {
      case 'stage1_desert': return 0xff8a3c;
      case 'stage2_jungle': return 0x8dff6a;
      case 'stage3_base': return 0xffd24a;
      case 'stage4_ocean': return 0x5fd0ff;
      case 'stage5_arctic': return 0xbfefff;
      case 'stage6_volcano': return 0xff5a2a;
      case 'stage7_city': return 0xff4fd8;
      case 'stage8_space': return 0xc06bff;
      case 'stageEX_sky': return 0xffd76a;
      case 'stage_autumn': return 0xff7a3c;
      case 'stage_abyss': return 0x3dffb0;
      case 'stage_crystal': return 0x6fe8ff;
      case 'stage_biomech': return 0x9dff4a;
      case 'stage_horizon': return 0x4ff3ff;
      case 'stage_matrix': return 0xff3bd4;
      default: return 0xff5a3a;
    }
  }

  /** V2 ground laser emitter: 0.9s thin warning line, then a muzzle-anchored beam. */
  spawnEnemyLaser(src: Enemy, warnMs = 900, activeMs = 620, width = 10): void {
    if (this.beams.length >= 14) return;
    this.spawnEnemyBeam(src.x, src.y + 16, src.x, GAME_HEIGHT, warnMs, activeMs, width, this.laserColor(), {
      sourceGetter: () => (src.active && !src.dying ? { x: src.x, y: src.y + 16 } : null),
      kind: 'laser',
    });
    this.audio.playSfx('enemyShoot');
  }

  /**
   * V2 #5: slow AI-regulated homing missile launched by the missile truck.
   * Turn rate = base × enemyMissileTurnRateMult, hard-capped by
   * ENEMY_MISSILE_MAX_TURN and always under player speed → dodgeable by movement.
   */
  enemyHomingMissile(x: number, y: number): void {
    this.enemyHomingShot(x, y, 90 + (Math.random() - 0.5) * 34, 150, {
      turnBase: 0.85,
      accel: 14,
      maxLife: ENEMY_MISSILE_MAX_LIFE_MS,
      radius: 6.5,
      frame: 'eb_missile',
      muzzle: 0xffb347,
    });
  }

  /** Generic enemy homing projectile (T2 micro-tracking shots + missile-truck salvoes). */
  enemyHomingShot(
    x: number,
    y: number,
    angleDeg: number,
    speed: number,
    style: { turnBase?: number; accel?: number; maxLife?: number; radius?: number; frame?: string; muzzle?: number; delayMs?: number; driftAngVel?: number } = {},
  ): void {
    if (!this.canSpawnEnemyBullets(1)) return;
    const a = (angleDeg * Math.PI) / 180;
    const cappedSpeed = Math.min(speed, ENEMY_MISSILE_MAX_SPEED);
    const turn = Math.min(ENEMY_MISSILE_MAX_TURN, (style.turnBase ?? 0.8) * aiDirector.modifiers.enemyMissileTurnRateMult);
    const b = this.enemyBullets.spawn({
      owner: 'enemy',
      x,
      y,
      vx: Math.cos(a) * cappedSpeed,
      vy: Math.sin(a) * cappedSpeed,
      damage: 1,
      frame: style.frame ?? 'eb_missile',
      radius: style.radius ?? 6.5,
      homing: true,
      turnRate: turn,
      targetGetter: this.playerHomingTarget,
      isMissile: true,
      alignToVelocity: true,
      accel: style.accel ?? 14,
      maxLife: style.maxLife ?? ENEMY_MISSILE_MAX_LIFE_MS,
      blend: Phaser.BlendModes.NORMAL,
      // 延迟锁定: flung outward unarmed (blinking red), then slow tracking.
      homingDelayMs: style.delayMs ?? 0,
      angVel: style.driftAngVel ?? 0,
    });
    if (b) {
      this.fx.spawnMuzzleFlash(x, y, angleDeg, 0.7, style.muzzle ?? 0xffb347);
      this.audio.playSfx('missile');
    }
  }

  activeEnemyCount(): number {
    let n = 0;
    const list = this.enemies.getChildren();
    for (let i = 0; i < list.length; i++) if ((list[i] as Enemy).active) n++;
    return n;
  }

  /* ================================================================ */
  /*  Enemy bullets & patterns                                        */
  /* ================================================================ */

  private lastEnemyMuzzleAt = -999;

  /** Throttled once-per-volley muzzle flash so 20-bullet rings don't stack white flashes. */
  private enemyMuzzleFlash(x: number, y: number, angleDeg: number, heavy: boolean): void {
    const now = this.time.now;
    if (now - this.lastEnemyMuzzleAt < 50) return;
    this.lastEnemyMuzzleAt = now;
    this.fx.spawnMuzzleFlash(x, y, angleDeg, heavy ? 0.8 : 0.55, heavy ? 0xff8a3c : 0xffb347);
  }

  /** Fair global active enemy bullet soft cap by difficulty (42 / 68 / 96). */
  enemyBulletCap(): number {
    return aiDirector.enemyBulletCap;
  }

  private canSpawnEnemyBullets(count: number): boolean {
    return this.enemyBullets.countActive() + count <= aiDirector.enemyBulletCap;
  }

  /** True while a Boss encounter is on screen (used to throttle normal enemy fire). */
  isBossEncounterActive(): boolean {
    if (this.miniBoss && this.miniBoss.isAlive) return true;
    if (!this.bossSpawned || !this.boss) return false;
    return this.boss.state === 'enter' || this.boss.state === 'active' || this.boss.state === 'dying';
  }

  enemyShot(
    x: number,
    y: number,
    angleDeg: number,
    speed: number,
    heavy = false,
    extra?: {
      angVel?: number;
      accel?: number;
      radiusScale?: number;
      homing?: boolean;
      turnRate?: number;
      maxLife?: number;
      /** Boss-arsenal extensions (texture override + weapon behaviours). */
      frame?: string;
      spin?: number;
      tint?: number;
      alignToVelocity?: boolean;
      isMissile?: boolean;
      sine?: { amp: number; freq: number; phase: number };
      homingDelayMs?: number;
      boomerangAtAge?: number;
      trailColor?: number;
      trailMs?: number;
      cluster?: BulletClusterSpec;
      pulse?: BulletPulseSpec;
    },
  ): Bullet | null {
    if (!this.canSpawnEnemyBullets(1)) return null;
    const a = (angleDeg * Math.PI) / 180;
    const sp = speed * this.enemyBulletSpeedMul() * aiDirector.modifiers.bulletSpeedMult;
    const frame = extra?.frame ?? (heavy ? this.heavyBulletKey : this.normalBulletKey);
    // v1.9 校准：判定圆 = 可见实心白芯 × 0.90（不含外层虚化光晕）——
    // 肉眼穿透驾驶舱必掉血，消除"明明撞到了却不算"。
    const hitRadius = (heavy ? 8.5 : 5.6) * 0.90 * (extra?.radiusScale ?? 1);
    const scale = extra?.radiusScale ?? 1;
    const homing = extra?.homing === true;
    const turn = homing
      ? Math.min(ENEMY_MISSILE_MAX_TURN, (extra?.turnRate ?? 0.8) * aiDirector.modifiers.enemyMissileTurnRateMult)
      : 0;
    const b = this.enemyBullets.spawn({
      owner: 'enemy',
      x,
      y,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp,
      damage: 1,
      frame,
      radius: hitRadius,
      scaleX: scale,
      scaleY: scale,
      angVel: extra?.angVel,
      accel: extra?.accel,
      homing,
      turnRate: turn,
      targetGetter: homing ? this.playerHomingTarget : undefined,
      blend: Phaser.BlendModes.NORMAL,
      isHeavy: heavy,
      maxLife: extra?.maxLife ?? 11000,
      spin: extra?.spin,
      tint: extra?.tint,
      alignToVelocity: extra?.alignToVelocity,
      isMissile: extra?.isMissile,
      sine: extra?.sine,
      homingDelayMs: extra?.homingDelayMs,
      boomerangAtAge: extra?.boomerangAtAge,
      trailColor: extra?.trailColor,
      trailMs: extra?.trailMs,
      cluster: extra?.cluster,
      pulse: extra?.pulse,
    });
    if (b && this.lootSystem.isChronoActive()) b.setTimeScale(0.5);
    return b;
  }

  enemyAimedFan(x: number, y: number, count: number, spreadDeg: number, speed: number, heavy = false): void {
    if (!this.canSpawnEnemyBullets(count)) return;
    const p = this.player;
    // V2 #5: AI-regulated aim scatter — struggling players see ±10~18° wild spray
    // (near misses instead of guaranteed hits), dominators face ±2~5° precision.
    // v1.9: LOCK_ON 期间强制归零（精确瞄准站桩位置）。
    const scatter = aiDirector.effectiveAimScatterDeg();
    const jitter = (Math.random() - 0.5) * 2 * scatter;
    const base = radToDeg(Math.atan2(p.y - y, p.x - x)) + jitter;
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0.5 : i / (count - 1);
      this.enemyShot(x, y, base + (t - 0.5) * spreadDeg, speed, heavy);
    }
    this.enemyMuzzleFlash(x, y, base, heavy);
    this.audio.playSfx('enemyShoot');
  }

  enemyDownFan(x: number, y: number, count: number, spreadDeg: number, speed: number, heavy = false): void {
    if (!this.canSpawnEnemyBullets(count)) return;
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0.5 : i / (count - 1);
      const isHeavy = heavy && (count === 1 || Math.abs(t - 0.5) < 0.26);
      this.enemyShot(x, y, 90 + (t - 0.5) * spreadDeg, speed, heavy ? isHeavy : false);
    }
    this.enemyMuzzleFlash(x, y, 90, heavy);
    this.audio.playSfx('enemyShoot');
  }

  enemyRing(
    x: number,
    y: number,
    count: number,
    speed: number,
    offsetDeg = 0,
    heavy = false,
    gapCenter?: number,
    gapWidth = 0,
    extra?: { angVel?: number; accel?: number },
  ): void {
    // Skip the whole ring when there isn't enough headroom — never emit a partial ring that breaks gap readability.
    if (!this.canSpawnEnemyBullets(count)) return;
    for (let i = 0; i < count; i++) {
      const a = offsetDeg + (i * 360) / count;
      if (gapCenter !== undefined && gapWidth > 0) {
        const d = ((a - gapCenter + 540) % 360) - 180;
        if (Math.abs(d) < gapWidth / 2) continue;
      }
      this.enemyShot(x, y, a, speed, heavy, extra);
    }
    this.enemyMuzzleFlash(x, y, offsetDeg, heavy);
    this.audio.playSfx('enemyShoot');
  }

  enemySpiral(x: number, y: number, arms: number, phaseDeg: number, speed: number, heavy = false, angVel = 0): void {
    if (!this.canSpawnEnemyBullets(arms)) return;
    for (let i = 0; i < arms; i++) {
      this.enemyShot(x, y, phaseDeg + (i * 360) / arms, speed, heavy, angVel ? { angVel } : undefined);
    }
    this.enemyMuzzleFlash(x, y, phaseDeg, heavy);
    this.audio.playSfx('enemyShoot');
  }

  enemyArc(x: number, y: number, startDeg: number, endDeg: number, count: number, speed: number, heavy = false): void {
    if (!this.canSpawnEnemyBullets(count)) return;
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0.5 : i / (count - 1);
      this.enemyShot(x, y, startDeg + (endDeg - startDeg) * t, speed, heavy);
    }
    this.enemyMuzzleFlash(x, y, (startDeg + endDeg) / 2, heavy);
    this.audio.playSfx('enemyShoot');
  }

  /* ---------------------------------------------------------------- */
  /*  Boss-arsenal weapon library (5 distinct dodge experiences)       */
  /* ---------------------------------------------------------------- */

  /** 子母分裂弹: heavy shell that bursts into starlets after splitDist px (or splitAtMs). */
  enemyClusterShell(
    x: number, y: number, angleDeg: number, speed: number, splitDist: number, tint?: number,
    opts?: { count?: number; nested?: BulletClusterSpec['nested']; splitAtMs?: number; fraction?: number },
  ): Bullet | null {
    const stars = clamp(Math.round(opts?.count ?? 6), 4, 10);
    const b = this.enemyShot(x, y, angleDeg, speed, true, {
      frame: 'eb_cluster_shell',
      radiusScale: 1.05,
      isMissile: true,
      cluster: {
        splitDist: Math.max(120, splitDist),
        count: stars,
        frame: 'eb_starlet',
        speed: 168,
        tint,
        splitAtMs: opts?.splitAtMs,
        nested: opts?.nested,
      },
      maxLife: 9000,
    });
    if (b) this.audio.playSfx('enemyShoot');
    return b;
  }

  /** 正弦波纹光带: glowing orb that snakes along a sine trajectory. */
  enemySineShot(
    x: number, y: number, angleDeg: number, speed: number, amp: number, freqRad: number, phase: number, tint?: number,
    opts?: { angVel?: number; accel?: number },
  ): Bullet | null {
    const b = this.enemyShot(x, y, angleDeg, speed, false, {
      frame: 'eb_ribbon',
      radiusScale: 0.92,
      tint,
      sine: { amp: clamp(amp, 12, 90), freq: clamp(freqRad, 2, 12), phase },
      angVel: opts?.angVel,
      accel: opts?.accel,
      trailColor: tint ?? 0x7ef5ff,
      trailMs: 70,
      maxLife: 9000,
    });
    return b;
  }

  /** 回旋能量飞刃: spinning blade that curves back toward its launch origin. */
  enemyBlade(x: number, y: number, angleDeg: number, speed: number, tint?: number, boomerangAtAge = 620): Bullet | null {
    const b = this.enemyShot(x, y, angleDeg, speed, false, {
      frame: 'eb_blade',
      radiusScale: 0.78,
      tint,
      spin: 7.2,
      boomerangAtAge,
      trailColor: tint ?? 0xc4b5fd,
      trailMs: 46,
      maxLife: 4200,
    });
    if (b) this.audio.playSfx('enemyShoot');
    return b;
  }

  /** 冰锥/能量长枪齐射: fast aligned lances with accent-coloured trails. */
  enemyLanceVolley(x: number, y: number, count: number, spreadDeg: number, speed: number, tint?: number): void {
    if (!this.canSpawnEnemyBullets(count)) return;
    const p = this.player;
    const base = (Math.atan2(p.y - y, p.x - x) * 180) / Math.PI;
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0.5 : i / (count - 1);
      this.enemyShot(x, y, base + (t - 0.5) * spreadDeg, speed, false, {
        frame: 'eb_lance',
        radiusScale: 0.72,
        alignToVelocity: true,
        tint,
        trailColor: tint ?? 0x9fe8ff,
        trailMs: 42,
        maxLife: 6000,
      });
    }
    this.enemyMuzzleFlash(x, y, base, false);
    this.audio.playSfx('enemyShoot');
  }

  /* ---------------------------------------------------------------- */
  /*  v3.4 Boss 高阶弹道库 (7 advanced dodgeable weapon algorithms)    */
  /* ---------------------------------------------------------------- */

  /**
   * 一阶运动学拦截时间: smallest positive root of
   * |(P + V·t) − M| = s·t (quadratic), clamped to 0..1.35 s.
   */
  solveLeadInterceptTime(px: number, py: number, vx: number, vy: number, mx: number, my: number, speed: number): number {
    const dx = px - mx;
    const dy = py - my;
    const a = vx * vx + vy * vy - speed * speed;
    const b = 2 * (dx * vx + dy * vy);
    const c = dx * dx + dy * dy;
    let t: number;
    if (Math.abs(a) < 1e-4) {
      t = speed > 1e-3 ? Math.sqrt(c) / speed : 0;
    } else {
      const disc = b * b - 4 * a * c;
      if (disc < 0) {
        t = speed > 1e-3 ? Math.sqrt(c) / speed : 0;
      } else {
        const sq = Math.sqrt(disc);
        const t1 = (-b - sq) / (2 * a);
        const t2 = (-b + sq) / (2 * a);
        if (t1 > 0.02 && t2 > 0.02) t = Math.min(t1, t2);
        else if (t1 > 0.02) t = t1;
        else if (t2 > 0.02) t = t2;
        else t = speed > 1e-3 ? Math.sqrt(c) / speed : 0;
      }
    }
    return clamp(t, 0, 1.35);
  }

  /**
   * ① 一阶运动学提前量拦截狙击: leads the player's smoothed velocity by
   * `AIDirector.artillery.leadAimFactor`; optional hair-thin telegraph aim
   * line (warning-only beam, activeMs = 0 → never deals damage) lets the
   * player change direction at launch to shake the shot.
   */
  enemyLeadAimFan(
    x: number, y: number, count: number, spreadDeg: number, speed: number,
    heavy = false,
    opts?: { telegraphMs?: number; anchor?: () => { x: number; y: number } | null; color?: number },
  ): number {
    const p = this.player;
    const lead = clamp(aiDirector.artillery.leadAimFactor, 0, 1);
    const vx = clamp(this.playerVx, -PLAYER_LEAD_MAX_SPEED, PLAYER_LEAD_MAX_SPEED);
    const vy = clamp(this.playerVy, -PLAYER_LEAD_MAX_SPEED, PLAYER_LEAD_MAX_SPEED);
    const spd = Math.max(40, speed * this.enemyBulletSpeedMul() * aiDirector.modifiers.bulletSpeedMult);
    const t = this.solveLeadInterceptTime(p.x, p.y, vx, vy, x, y, spd);
    const aimX = clamp(p.x + vx * t * lead, 10, GAME_WIDTH - 10);
    const aimY = clamp(p.y + vy * t * lead, 10, GAME_HEIGHT - 10);
    const baseAngle = radToDeg(Math.atan2(p.y - y, p.x - x));
    const scatter = aiDirector.effectiveAimScatterDeg() * 0.5;
    const jitter = (Math.random() - 0.5) * 2 * scatter;
    const leadAngle = radToDeg(Math.atan2(aimY - y, aimX - x)) + jitter;
    const snap = this.lastLeadAim;
    snap.baseAngle = baseAngle;
    snap.leadAngle = leadAngle;
    snap.t = t;
    snap.aimX = aimX;
    snap.aimY = aimY;
    snap.lead = lead;
    snap.speed = spd;
    snap.predicted = Math.abs(vx) + Math.abs(vy) > 24;
    const tel = opts?.telegraphMs ?? 0;
    if (tel > 0) {
      // warning-only aim line: activeMs = 0 so it vanishes at warnMs before hit-testing
      this.spawnEnemyBeam(x, y, aimX, aimY, tel, 0, 2.2, opts?.color ?? 0xffd76a, { sourceGetter: opts?.anchor });
    }
    if (!this.canSpawnEnemyBullets(count)) return leadAngle;
    for (let i = 0; i < count; i++) {
      const f = count === 1 ? 0.5 : i / (count - 1);
      this.enemyShot(x, y, leadAngle + (f - 0.5) * spreadDeg, speed, heavy);
    }
    this.enemyMuzzleFlash(x, y, leadAngle, heavy);
    this.audio.playSfx('enemyShoot');
    return leadAngle;
  }

  /** ② 变速脉冲波浪扇弹: three-phase speed curve bullets (fast → hover/charge → burst). */
  enemyPulseFan(
    x: number, y: number, count: number, spreadDeg: number, aimDeg: number, speed: number,
    pulse: BulletPulseSpec, opts?: { tint?: number; trailColor?: number },
  ): number {
    if (!this.canSpawnEnemyBullets(count)) return 0;
    let n = 0;
    for (let i = 0; i < count; i++) {
      const f = count === 1 ? 0.5 : i / (count - 1);
      const b = this.enemyShot(x, y, aimDeg + (f - 0.5) * spreadDeg, speed, false, {
        frame: 'eb_ribbon',
        radiusScale: 0.92,
        tint: opts?.tint,
        pulse,
        trailColor: opts?.trailColor ?? opts?.tint ?? 0xffd76a,
        trailMs: 58,
        maxLife: 9000,
      });
      if (b) n++;
    }
    this.enemyMuzzleFlash(x, y, aimDeg, false);
    this.audio.playSfx('enemyShoot');
    return n;
  }

  /** ③ 双相位正弦/余弦编织光带: mirrored sin(ωt+φ) & sin(ωt+φ+π) pairs. */
  enemyBraidShot(
    x: number, y: number, pairs: number, amp: number, freqRad: number, phase: number, speed: number,
    tint?: number, opts?: { angVel?: number },
  ): number {
    let n = 0;
    for (let i = 0; i < pairs; i++) {
      const ph = phase + i * 0.7;
      const a = this.enemySineShot(x, y, 90, speed, amp, freqRad, ph, tint, opts);
      const b = this.enemySineShot(x, y, 90, speed, amp * 0.94, freqRad * 0.97, ph + Math.PI, tint, opts);
      if (a) n++;
      if (b) n++;
    }
    return n;
  }

  /** ④ 曲率包夹钳击弹 single bullet: straight launch + constant angular velocity curve. */
  enemyCurvingShot(
    x: number, y: number, angleDeg: number, speed: number, angVel: number,
    opts?: { tint?: number; trailColor?: number; scale?: number },
  ): Bullet | null {
    return this.enemyShot(x, y, angleDeg, speed, false, {
      frame: 'eb_ribbon',
      radiusScale: opts?.scale ?? 0.92,
      tint: opts?.tint,
      angVel,
      trailColor: opts?.trailColor ?? opts?.tint ?? 0xffc857,
      trailMs: 54,
      maxLife: 9000,
    });
  }

  /** 延迟锁定导弹群: flung outward left/right, blinks red, then slow homing. */
  enemyBossMissileSalvo(x: number, y: number, angleDeg: number, speed: number, delayMs: number, turnBase: number, driftSign: number): void {
    this.enemyHomingShot(x, y, angleDeg, speed, {
      turnBase,
      delayMs: Math.max(0, delayMs),
      // unarmed outward drift so the fling reads clearly before acquisition
      driftAngVel: 0.55 * driftSign,
      accel: 0,
      maxLife: ENEMY_MISSILE_MAX_LIFE_MS,
    });
  }

  /**
   * 子母分裂弹 mid-flight burst: shell flashes and cracks into starlets.
   * v3.4: emits the artillery-regulated star count (6 / 8), attaches a nested
   * second-stage cluster to the first `carriers` starlets on HARD, and never
   * exceeds the active enemy-bullet soft cap (degrades to a single plain
   * starlet / no-op when the budget is exhausted).
   */
  splitEnemyCluster(shell: Bullet): void {
    const spec = shell.cluster;
    const x = shell.x;
    const y = shell.y;
    const tint = spec?.tint;
    const count = Math.max(4, spec?.count ?? 6);
    const frame = spec?.frame ?? 'eb_starlet';
    const speed = spec?.speed ?? 168;
    // 爆闪裂解: white-hot flash + accent shock ring, then radial starlets.
    this.fx.hitSpark(x, y, 0xffe8b0, 5);
    this.fx.pulseRing(x, y, tint ?? 0xffb347, 0.14, 1.7, 320, 0.8);
    this.fx.spawnExplosion(x, y, 0.55, false, tint ?? 0xffb347, true);
    this.audio.playSfx('enemyShoot');
    // Strict soft-cap compliance: never exceed the global active enemy bullet budget.
    const room = Math.max(0, aiDirector.enemyBulletCap - this.enemyBullets.countActive());
    const emit = Math.min(count, room);
    const nested = spec?.nested;
    const carriers = nested ? Math.max(1, nested.carriers ?? 1) : 0;
    const starScale = spec?.scale ?? 0.62;
    const starSpin = spec?.spin ?? 5.5;
    for (let i = 0; i < emit; i++) {
      const a = i * (360 / count) + Phaser.Math.Between(0, 360 / count);
      this.enemyShot(x, y, a, speed, false, {
        frame,
        radiusScale: starScale,
        spin: starSpin,
        tint,
        maxLife: 6500,
        cluster: nested && i < carriers
          ? {
              splitDist: nested.splitDist ?? 72,
              splitAtMs: nested.delayMs ?? 430,
              count: nested.count,
              frame: nested.frame,
              speed: nested.speed,
              tint,
              scale: nested.scale ?? 0.5,
              spin: nested.spin ?? 0,
            }
          : undefined,
      });
    }
    // Budget already exhausted at burst time → degrade to one plain starlet when possible.
    if (emit === 0 && room > 0) {
      this.enemyShot(x, y, Phaser.Math.Between(0, 360), speed * 0.85, false, {
        frame, radiusScale: starScale, spin: starSpin, tint, maxLife: 5000,
      });
    }
    shell.deactivate();
  }

  spawnEnemyBeam(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    warnMs: number,
    activeMs: number,
    width: number,
    color = 0xff5a3a,
    opts?: BeamSpawnOptions,
  ): void {
    if (this.beams.length >= 14) return;
    this.beams.push({
      x1, y1, x2, y2, width, warnMs, activeMs, age: 0, color, hit: false,
      sourceGetter: opts?.sourceGetter,
      kind: opts?.kind ?? 'laser',
      sweep: opts?.sweep,
      pincer: opts?.pincer,
    });
  }

  /* ================================================================ */
  /*  Boss                                                            */
  /* ================================================================ */

  private estimateNextBackground(): void {
    this.prefetchNextStage();
  }

  private clearRemainingEnemies(): void {
    const list = [...this.enemies.getChildren()] as Enemy[];
    for (const e of list) {
      if (e.active && !e.dying) {
        this.fx.hitSpark(e.x, e.y, 0x9fe8ff, 2);
        e.deactivate();
      }
    }
  }

  private clearEnemyBulletsToSparks(): void {
    let n = 0;
    this.enemyBullets.clearAll((b) => {
      n += 1;
      if (n % 3 === 0) this.fx.graze(b.x, b.y);
    });
  }

  private startBossIntro(): void {
    if (this.bossSpawned || this.run.gameOver || this.stageClearActive || this.bossDying) return;
    this.bossSpawned = true;
    this.bossIntroActive = true;
    this.bossReady = false;
    this.director.stopForFinalBoss();
    this.miniBoss.cleanup();
    this.clearBounties();
    this.estimateNextBackground();
    this.clearRemainingEnemies();
    this.clearEnemyBulletsToSparks();
    this.clearHazardsState();
    this.player.grantInvincible(this.time.now, 2600);

    const cfg = this.stageCfg.boss;
    const indexLabel = this.run.mode === 'bossRush'
      ? `${this.run.orderPos + 1} / ${this.run.order.length}`
      : (this.run.overtimeLevel > 0 ? `FINAL · OT-${this.run.overtimeLevel} ×${overtimeScoreMult(this.run.overtimeLevel).toFixed(1)}` : undefined);
    this.events.emit(EVENTS.BOSS_WARNING, { name: cfg.name, title: cfg.title, indexLabel } satisfies BossWarningPayload);
    this.audio.playSfx('warning');
    this.fx.shake(240, 0.007);

    // Phaser 4 Timeline (replaces v3 tweens.timeline) drives the warning sequence.
    const tl = this.add.timeline([
      { at: 0, run: () => this.cameras.main.flash(160, 160, 18, 28) },
      { at: 680, run: () => this.cameras.main.flash(120, 110, 10, 20) },
      { at: 1380, run: () => this.cameras.main.flash(90, 130, 16, 24) },
      {
        at: 2280,
        run: () => {
          this.bossIntroActive = false;
          this.events.emit(EVENTS.BOSS_HIDE);
          this.spawnBossNow();
        },
      },
    ]);
    tl.play();
    this.bossTimeline = tl;
  }

  private spawnBossNow(): void {
    if (this.run.gameOver || this.stageClearActive) return;
    const cfg = this.stageCfg.boss;
    // AI artillery: final-boss HP is dynamically regulated as well.
    this.boss.setup(cfg, this.bossHpMul() * aiDirector.artillery.bossHpMult);
    this.bossStartMs = this.run.timeMs;
    this.bossReady = false;
    this.fx.pulseRing(GAME_WIDTH / 2, 180, cfg.accent, 0.3, 4.5, 720, 0.85);
    this.fx.whiteFlash(0.18, 180);
    this.audio.playSfx('bossExplosion');
  }

  onBossReady(_boss: Boss): void {
    this.bossReady = true;
    this.prefetchNextStage();
  }

  onBossDefeated(boss: Boss, anchors?: BossDeathAnchors): void {
    if (this.run.gameOver || this.bossDeathFinalized || this.stageClearActive) return;
    const cfg = this.stageCfg.boss;
    this.bossDying = true;
    this.bossTimeline?.stop();
    this.bossTimeline = null;
    this.clearEnemyBulletsToSparks();
    this.clearRemainingEnemies();
    this.playerBullets.clearAll();
    this.clearHazardsState();
    // v1.9: bounded cinematic guard (was 999999ms) — next loadStage also resets.
    this.player.resetInvincible(this.time.now, 2800);
    this.audio.playSfx('bossExplosion');
    this.fx.whiteFlash(0.45, 240);
    this.fx.shake(520, 0.02);
    this.fx.hitstop(42);
    this.postFx?.triggerShock(0.026, 400);
    aiDirector.onBossDefeated(cfg.key);
    this.lootSystem.decideAndSpawn({
      isElite: false, isGround: false, bossPart: false, bossKill: true,
      killValue: 5000, x: boss.x, y: boss.y,
    });

    const bonusBase = 5000 + this.run.orderPos * 1000 + (cfg.cinematicDeath ? 4000 : 0);
    const gain = this.addScore(bonusBase, { useCombo: false, source: 'boss' });
    this.fx.popupText(boss.x, boss.y - 30, `BOSS BREAK +${gain}`, '#ffe27a', 22);

    // Cinematic bosses slow scene time so the four death beats read clearly;
    // the director's FINALIZE beat drives finishBossDeath (no double finish).
    if (cfg.cinematicDeath) this.fx.startSlowMotion(0.28, 940);
    this.bossDeathDirector.start(
      boss,
      cfg,
      anchors ?? boss.getDeathAnchors(),
      (delayMs, cb) => {
        this.bossDeathTimers.push(this.time.delayedCall(delayMs, cb));
      },
      () => this.finishBossDeath(),
    );
  }

  private finishBossDeath(): void {
    if (this.bossDeathFinalized || this.run.gameOver) return;
    this.bossDeathDirector.cancel();
    this.bossDeathFinalized = true;
    this.bossDying = false;
    this.boss.finishDeath();
    this.bossSpawned = false;
    this.bossReady = false;
    this.onStageCleared();
  }

  private onStageCleared(): void {
    if (this.stageClearActive || this.run.gameOver) return;
    aiDirector.onStageCleared(this.stageCfg.theme.id);
    if (this.run.mode === 'campaign') clearCheckpointData();
    this.stageClearActive = true;
    this.miniBoss.cleanup();
    this.clearBounties();
    // v1.9: bounded stage-clear guard (was 999999ms).
    this.player.resetInvincible(this.time.now, 3000);
    this.clearEnemyBulletsToSparks();
    this.clearRemainingEnemies();
    this.playerBullets.clearAll();
    this.clearHazardsState();
    this.events.emit(EVENTS.BOSS_HIDE);

    const cfg = this.stageCfg;
    const rawStageBonus = (3000 + this.run.orderPos * 500 + (cfg.theme.id === 'stageEX_sky' ? 5000 : 0)) *
      (this.modId === 'double_medals' ? 2 : 1);
    const bonus = this.addScore(rawStageBonus, { useCombo: false, source: 'stageClear' });
    this.run.stagesCleared += 1;
    const otTag = this.run.overtimeLevel > 0 ? ` · 延战 OT-${this.run.overtimeLevel} ×${overtimeScoreMult(this.run.overtimeLevel).toFixed(1)}` : '';

    if (this.run.mode === 'campaign') {
      if (this.run.activeStageId === 'stageEX_sky') {
        storage.markCleared('exCleared');
      } else {
        const mainIdx = this.run.order.indexOf(this.run.activeStageId);
        if (mainIdx >= 0) storage.unlockStage(Math.min(14, mainIdx + 1));
      }
    }

    this.nextInfo = this.computeNextInfo();
    this.audio.playSfx('stageClear');
    this.fx.whiteFlash(0.3, 210);

    if (this.nextInfo.victory) {
      const isRush = this.run.mode === 'bossRush';
      this.events.emit(EVENTS.BANNER, {
        title: isRush ? 'BOSS RUSH CLEAR' : 'MISSION COMPLETE',
        subtitle: isRush ? t('game.bossRushClearSub') : t('game.missionCompleteSub'),
        sub2: `+${bonus}`,
        color: '#ffd76a',
        duration: 3100,
        size: 'large',
      } satisfies BannerPayload);
      this.stageAdvanceTimer = this.time.delayedCall(3500, () => {
        if (!this.run.finished) this.finishRun(true);
      });
      this.lastHudSig = '';
      this.emitHud(true);
      return;
    }

    const nextCfg = this.nextInfo.stageId ? getStageById(this.nextInfo.stageId) : null;
    const isRush = this.run.mode === 'bossRush';
    this.events.emit(EVENTS.BANNER, {
      title: isRush ? 'BOSS DOWN' : t('game.clearTitle'),
      subtitle: nextCfg ? t('game.nextStage', { no: nextCfg.theme.stageNumber, stage: nextCfg.theme.name }) : '',
      sub2: `+${bonus}${otTag}`,
      color: '#5cff9d',
      duration: 2600,
    } satisfies BannerPayload);

    if (nextCfg) {
      ensureStageTextures(this, nextCfg.theme.id);
      ensureStageNormalMaps(this, nextCfg.theme.id);
      HdAssetLoader.prefetchStage(this, nextCfg.theme.id);
      // Swap the stage at full curtain cover so the cloud wall hides the cut.
      const swapStage = () => {
        if (this.run.finished || this.run.gameOver) return;
        ensureStageTextures(this, nextCfg.theme.id);
        this.bg.loadStage(nextCfg.theme, 900);
        this.weather.setStage(nextCfg.theme);
        this.lightRig.setStage(nextCfg.theme.id);
        this.ribbons.clear();
        this.fx.whiteFlash(0.14, 220);
      };
      this.time.delayedCall(340, () => {
        if (this.run.finished || this.run.gameOver) return;
        // Cloud-curtain / warp-veil cut (flagship + balanced); saver falls back
        // to the instant swap executed by playStageCurtain itself.
        this.postFx.playStageCurtain(840, swapStage, 900);
      });
    }
    this.stageAdvanceTimer = this.time.delayedCall(3400, () => {
      if (!this.run.finished && !this.run.gameOver) this.advanceAfterClear();
    });
    this.lastHudSig = '';
    this.emitHud(true);
  }

  /* ================================================================ */
  /*  Enemy death, drops, secret mechanics                            */
  /* ================================================================ */

  private kindColor(kind: string): number {
    switch (kind) {
      case 'scout':
      case 'drone':
      case 'interceptor':
        return 0x5fe8ff;
      case 'bomber':
      case 'transport':
        return 0xffb347;
      case 'stealth':
      case 'seeker':
        return 0xc36bff;
      case 'submarine':
      case 'destroyer':
      case 'trainCar':
        return 0x9fdcff;
      case 'hiddenTurret':
      case 'energyTower':
      case 'turret':
        return 0xff7a4a;
      default:
        return 0xffc857;
    }
  }

  /** Boss turret part destruction loot, decided by the same budgeted AI logic. */
  onBossPartDestroyed(x: number, y: number): void {
    aiDirector.noteKill();
    const ctx: EnemyDropContext = {
      isElite: false, isGround: false, bossPart: true, bossKill: false,
      killValue: 1500, x, y,
    };
    this.lootSystem.decideAndSpawn(ctx);
  }

  onEnemyKilled(e: Enemy, hitX?: number, hitY?: number): void {
    if (!e.active || this.run.gameOver) return;
    // Copilot kills count at 0.35 telemetry weight so AI support never spikes PEAK.
    aiDirector.noteKill(this.killSourceCopilot ? 0.35 : 1);
    // V3 closed loop: real survival time from "damage unlocked (entered arena)"
    // to "destroyed", split mob vs heavy/elite — feeds the TTK PI controller.
    if (e.enteredAtMs > 0) {
      const ttl = this.time.now - e.enteredAtMs;
      if (ttl >= 0 && ttl < 60000) aiDirector.noteEnemyTtl(ttl, e.isHeavyClass, e.elite);
    }
    const x = e.x;
    const y = e.y;
    const kind = e.kind;
    const leaveScorch = !e.isAir;
    const gain = this.addScore(e.scoreValue, { useCombo: true, source: 'kill' });
    this.run.kills += 1;
    if (e.scoreValue >= 650) this.fx.popupText(x, y - 18, `+${gain}`, '#ffe27a', 14, );

    if (kind === 'oilTank') {
      this.fx.spawnExplosion(x, y, 2.0, true, 0xff8a3c);
      this.audio.playSfx('bossExplosion');
      const list = [...this.enemies.getChildren()] as Enemy[];
      let chained = 0;
      for (const o of list) {
        if (o === e || !o.active || o.dying) continue;
        const d = Phaser.Math.Distance.Between(x, y, o.x, o.y);
        if (o.kind === 'oilTank' && d <= 128) {
          chained += 1;
          o.takeDamage(999, x, y);
        }
      }
      for (const o of list) {
        if (o === e || !o.active || o.dying || o.kind === 'oilTank') continue;
        if (Phaser.Math.Distance.Between(x, y, o.x, o.y) <= 128) {
          o.takeDamage(45, x, y);
        }
      }
      if (chained > 0) this.fx.popupText(x, y - 36, t('game.cascadeChain', { n: chained + 1 }), '#ffb347', 18);
    } else if (kind === 'destroyer') {
      this.fx.spawnExplosion(x, y, 2.4, true, 0x9fdcff);
      this.fx.shipSink(x, y);
      this.audio.playSfx('bossExplosion');
    } else if (kind === 'commTower') {
      this.fx.spawnExplosion(x, y, 2.2, true, 0x4fc8ff);
      this.fx.pulseRing(x, y, 0x4fc8ff, 0.2, 3.4, 620, 0.85);
      this.fx.whiteFlash(0.28, 180);
      this.audio.playSfx('secret');
      if (!this.run.secretUnlocked) {
        this.run.secretUnlocked = true;
        storage.markSecretUnlocked();
        this.fx.popupText(this.player.x, this.player.y - 64, t('game.secretUnlockedPopup'), '#7ef5ff', 22);
        this.events.emit(EVENTS.TOAST, {
          text: t('game.secretUnlockedToast'),
          color: '#7ef5ff',
        });
      }
    } else if (kind === 'valve') {
      this.onValveDestroyed(e);
      this.fx.spawnExplosion(x, y, 1.5, true, 0x8fe8ff);
      this.audio.playSfx('valve');
    } else if (kind === 'fortress') {
      // V2 #4: ground fortress falls — permanent blast crater + rich rewards.
      this.fx.spawnExplosion(x, y, 2.6, false, 0xff8a3c);
      this.fx.spawnCrater(x, y, 1.9);
      this.fx.whiteFlash(0.2, 170);
      this.fx.shake(320, 0.014);
      this.audio.playSfx('bossExplosion');
      this.fx.popupText(x, y - 34, t('game.fortressDownPopup'), '#ff8a5c', 20);
      this.events.emit(EVENTS.TOAST, { text: t('game.fortressDown'), color: '#ff8a5c' });
      this.pickups.spawn('CRYSTAL_WEAPON', x, y - 8);
      this.pickups.spawn('MEDAL', x - 24, y + 6, { value: 400 });
      this.pickups.spawn('MEDAL', x + 24, y + 6, { value: 400 });
    } else if (kind === 'missileTruck') {
      this.fx.spawnExplosion(x, y, 1.6, true, 0x9dff3c);
      this.audio.playSfx('explosion');
    } else if (kind === 'blitz') {
      this.fx.spawnExplosion(x, y, 1.3, false, 0xff5a3c);
      this.fx.pulseRing(x, y, 0xffd76a, 0.14, 1.5, 340, 0.75);
      this.audio.playSfx('explosion');
      this.onBlitzDestroyed(x, y);
    } else if (kind === 'gunship') {
      this.fx.spawnExplosion(x, y, 1.9, false, 0xf0a45a);
      this.audio.playSfx('explosion');
    } else if (kind === 'meteor') {
      this.fx.spawnExplosion(x, y, 1.45, false, 0xffb347);
      this.audio.playSfx('explosion');
    } else {
      const size = kind === 'bomber' || kind === 'transport' || kind === 'trainCar' ? 1.5 : kind === 'tank' || kind === 'submarine' ? 1.25 : 0.85;
      this.fx.spawnExplosion(x, y, size, leaveScorch, this.kindColor(kind));
      this.audio.playSfx('explosion');
    }

    // ---- AI Director loot decision ----
    const dropCtx: EnemyDropContext = {
      isElite: e.elite,
      isGround: !e.isAir,
      bossPart: false,
      bossKill: false,
      killValue: e.scoreValue,
      x,
      y,
    };
    this.lootSystem.decideAndSpawn(dropCtx);

    // Scripted story-critical drops remain guaranteed, augmented by the AI budget.
    if (kind === 'destroyer') {
      this.pickups.spawn('CRYSTAL_WEAPON', x - 20, y);
      this.pickups.spawn('MEDAL', x + 20, y + 4, { value: 400 });
    } else if (kind === 'valve') {
      this.pickups.spawn('BOMB_CELL', x, y + 4, { fallSpeed: 68 });
      this.pickups.spawn('REPAIR_KIT', x + 22, y + 12, { fallSpeed: 78 });
    } else if (kind === 'commTower') {
      this.pickups.spawn('CRYSTAL_WEAPON', x, y);
      this.pickups.spawn('MEDAL', x + 22, y + 4, { value: 400 });
    }

    e.deactivate();
    void hitX;
    void hitY;
  }

  private onValveDestroyed(e: Enemy): void {
    this.lavaFrozenUntil = this.time.now + 6000;
    this.vents = [];
    this.fx.whiteFlash(0.2, 170);
    this.fx.pulseRing(e.x, e.y, 0x8fe8ff, 0.2, 3.8, 620, 0.85);
    this.fx.pulseRing(this.player.x, this.player.y, 0x8fe8ff, 0.3, 2.4, 500, 0.4);
    this.fx.popupText(this.player.x, this.player.y - 56, t('game.valveFrozenPopup'), '#8fe8ff', 20);
    this.events.emit(EVENTS.TOAST, {
      text: t('game.valveFrozenToast'),
      color: '#8fe8ff',
    });
  }

  onEnemyExpired(e: Enemy, silent = false): void {
    if (!e.active) return;
    if (!silent && e.kind === 'commTower') {
      this.events.emit(EVENTS.TOAST, { text: t('game.commTowerLeft'), color: '#8aa2bd' });
    }
    // V2 #7: an escaped blitz raider thins the squad (no squad-wipe reward).
    if (e.kind === 'blitz' && this.blitzSquad && this.blitzSquad.rewardPending) {
      this.blitzSquad.left -= 1;
      if (this.blitzSquad.left <= 0) {
        this.blitzSquad.rewardPending = false;
        this.blitzSquad = null;
      }
    }
    e.deactivate();
  }

  /* ================================================================ */
  /*  V2 #7 Blitz Squad (AI-directed raiding force)                    */
  /* ================================================================ */

  /**
   * Director-scheduled blitz raid: red edge arrows + radio warning first, then
   * 3~5 red-gold swept-wing raiders cut in at 1.45~1.75× flight speed, spray a
   * fast but clearly gapped volley and exit. Wiping the whole squad inside the
   * window grants big score + guaranteed rare supplies / support beacons.
   */
  triggerBlitzSquad(): void {
    if (this.run.gameOver || this.stageClearActive || this.bossSpawned || this.miniBoss.isAlive) return;
    if (this.blitzSquad && this.blitzSquad.left > 0) return; // one squad at a time
    const roll = Math.random();
    const dir: -1 | 0 | 1 = roll < 0.4 ? -1 : roll < 0.8 ? 1 : 0;
    // 1.45×~1.75× of the 215 px/s raider base → ~312~376 px/s (dodgeable, player is 370).
    const speed = 215 * (1.45 + Math.random() * 0.30);
    const bias = aiDirector.actBias;
    const count = bias === 'raise' ? 5 : bias === 'lower' ? 3 : 3 + (Math.random() < 0.5 ? 1 : 0);
    this.blitzWarnSide = dir;
    this.blitzWarnUntil = this.time.now + 1250;
    this.blitzSquad = { left: count, deadline: this.time.now + 16000, rewardPending: true };
    aiDirector.noteBlitzTriggered();
    this.events.emit(EVENTS.RADIO_BANNER, {
      callsign: 'HOSTILE RADAR',
      detail: t('game.blitzRadio'),
      color: '#ff4d5e',
    });
    this.events.emit(EVENTS.TOAST, { text: t('game.blitzIncoming'), color: '#ff6a7a' });
    this.audio.playSfx('warning');
    this.audio.playSfx('radioCall');
    this.fx.shake(140, 0.006);
    this.time.delayedCall(1250, () => {
      if (this.run.gameOver || this.stageClearActive || this.bossSpawned) return;
      for (let i = 0; i < count; i++) {
        this.time.delayedCall(i * 110, () => this.spawnBlitzUnit(dir, speed, i, count));
      }
    });
  }

  private spawnBlitzUnit(dir: -1 | 0 | 1, speed: number, idx: number, _total: number): void {
    if (this.run.gameOver || this.stageClearActive || this.bossSpawned) return;
    const x = dir === 0 ? Phaser.Math.Between(70, GAME_WIDTH - 70) : (dir === 1 ? -56 : GAME_WIDTH + 56);
    const y = dir === 0 ? -46 : Phaser.Math.Between(120, 430);
    const e = this.spawnEnemy('blitz', x, y, {
      blitzDir: dir,
      blitzSpeed: speed * (0.94 + (idx % 3) * 0.05),
      speedY: dir === 0 ? speed * 0.92 : Phaser.Math.Between(55, 115),
      blitzLeader: idx === 0,
      tintOverride: 0xffffff,
    });
    if (!e) {
      if (this.blitzSquad) this.blitzSquad.left -= 1;
      return;
    }
    const fx = clamp(x, 30, GAME_WIDTH - 30);
    const fy = clamp(y, 30, GAME_HEIGHT - 30);
    this.fx.pulseRing(fx, fy, 0xff5a3c, 0.15, 1.3, 340, 0.7);
    this.fx.popupText(fx, fy - 30, t('game.blitzPopup'), '#ff8a7a', 13);
  }

  /** Squad-wipe check on every blitz kill: big score + guaranteed rare drops. */
  private onBlitzDestroyed(x: number, y: number): void {
    const sq = this.blitzSquad;
    if (!sq || !sq.rewardPending) return;
    sq.left -= 1;
    if (sq.left > 0) return;
    sq.rewardPending = false;
    this.blitzSquad = null;
    const gain = this.addScore(4200, { useCombo: false, source: 'blitzSquad' });
    this.fx.popupText(x, y - 44, t('game.blitzSquadPopup', { gain }), '#ff8a5c', 22);
    this.fx.pulseRing(x, y, 0xffd76a, 0.25, 3.6, 640, 0.9);
    this.events.emit(EVENTS.TOAST, { text: t('game.blitzCleared'), color: '#ff8a5c' });
    this.audio.playSfx('lootOneUp');
    const drops: ('CRYSTAL_WEAPON' | 'OVERDRIVE' | 'AI_COPILOT' | 'SUPPORT_ORBITAL' | 'SUPPORT_WINGMAN' | 'MISSILE_POD')[] =
      ['CRYSTAL_WEAPON', 'OVERDRIVE', 'AI_COPILOT', 'SUPPORT_ORBITAL', 'SUPPORT_WINGMAN', 'MISSILE_POD'];
    for (let i = 0; i < 2; i++) {
      const kind = drops[Math.floor(Math.random() * drops.length)];
      this.lootSystem.spawnItem(kind, clamp(x + (i === 0 ? -26 : 26), 36, GAME_WIDTH - 36), y + 4);
    }
    this.lootSystem.spawnMedalSh(x, 6, 400, -180, y);
  }

  /** Blinking red chevrons at the threatened edge while a raid is incoming. */
  private drawBlitzWarnings(time: number): void {
    const g = this.blitzGfx;
    g.clear();
    if (time >= this.blitzWarnUntil) return;
    const blink = 0.35 + 0.65 * Math.abs(Math.sin(time * 0.02));
    const side = this.blitzWarnSide;
    g.lineStyle(4, 0xff2a45, blink);
    const chevron = (cx: number, cy: number, dx: number) => {
      g.beginPath();
      g.moveTo(cx - dx * 12, cy - 14);
      g.lineTo(cx + dx * 8, cy);
      g.lineTo(cx - dx * 12, cy + 14);
      g.strokePath();
    };
    if (side === 0) {
      for (let i = 0; i < 3; i++) {
        const cy = 120 + i * 60;
        chevron(GAME_WIDTH / 2, cy, 1);
      }
      g.lineStyle(2, 0xff2a45, blink * 0.6);
      g.strokeRect(6, 6, GAME_WIDTH - 12, GAME_HEIGHT - 12);
    } else {
      const dir = side === 1 ? 1 : -1;
      const cx = side === 1 ? 30 : GAME_WIDTH - 30;
      for (let i = 0; i < 4; i++) {
        chevron(cx, 160 + i * 90, dir);
      }
      g.lineStyle(2, 0xff2a45, blink * 0.6);
      g.beginPath();
      if (side === 1) {
        g.moveTo(0, 0);
        g.lineTo(8, 0);
        g.lineTo(8, GAME_HEIGHT);
        g.lineTo(0, GAME_HEIGHT);
      } else {
        g.moveTo(GAME_WIDTH, 0);
        g.lineTo(GAME_WIDTH - 8, 0);
        g.lineTo(GAME_WIDTH - 8, GAME_HEIGHT);
        g.lineTo(GAME_WIDTH, GAME_HEIGHT);
      }
      g.strokePath();
    }
  }

  /* ================================================================ */
  /*  Collision handlers                                              */
  /* ================================================================ */

  private consumePlayerBullet(b: Bullet): void {
    if (b.pierce > 0) {
      b.pierce -= 1;
      if (b.pierce <= 0) b.deactivate();
    } else {
      b.deactivate();
    }
  }

  /** Directional hit sparks + profile-driven impact feedback along the rebound vector. */
  private hitSparksFromBullet(b: Bullet, warm: boolean, count: number, suppressExplosion = false, isBoss = false): void {
    const body = b.body as Phaser.Physics.Arcade.Body | null;
    const vx = body?.velocity.x ?? 0;
    const vy = body?.velocity.y ?? -300;
    if (b.owner === 'player' && this.weaponVisuals) {
      const key = b.texture?.key ?? '';
      const id = b.isMissile || key === 'pb_missile'
        ? 'missile'
        : key === 'pb_blue' || key === 'pb_blue_h'
          ? 'laser'
          : key === 'pb_purple'
            ? 'plasma'
            : 'vulcan';
      this.weaponVisuals.onImpact(id, b.x, b.y, vx, vy, {
        crit: count >= 6,
        isBoss,
        skipExplosion: suppressExplosion,
      });
      return;
    }
    this.fx.spawnHitSparks(b.x, b.y, vx, vy, warm, count);
  }

  /**
   * V3 入场装甲 feedback: dim armor spark (throttled) + blocked-hit telemetry.
   * Called from Enemy.takeDamage and the bullet-vs-enemy overlap while the hull
   * has not yet fully entered the arena.
   */
  onEntryArmorHit(e: Enemy, x: number, y: number): void {
    aiDirector.noteEntryArmorHit();
    const now = this.time.now;
    if (now - e.lastArmorSparkAt >= 110) {
      e.lastArmorSparkAt = now;
      this.fx.hitSpark(x, y, 0x5a7ba8, 2);
    }
  }

  /** Critical Chip perk: rolls crit chance and multiplies damage. */
  private rollDamage(base: number): { dmg: number; crit: boolean } {
    const fx = this.perks.effects;
    if (fx.critChance > 0 && Math.random() < fx.critChance) {
      return { dmg: base * fx.critMult, crit: true };
    }
    return { dmg: base, crit: false };
  }

  private critFeedback(x: number, y: number, crit: boolean): void {
    if (!crit) return;
    this.fx.hitSpark(x, y, 0xffd76a, 5);
    const now = this.time.now;
    if (now - this.critPopupAt > 180) {
      this.critPopupAt = now;
      this.fx.popupText(x, y - 14, t('game.critPopup'), '#ffd76a', 14);
    }
  }

  private addArc(x1: number, y1: number, x2: number, y2: number, color: number): void {
    if (this.arcs.length >= 16) this.arcs.shift();
    this.arcs.push({ x1, y1, x2, y2, age: 0, color });
  }

  /** Chain Arc perk: chance to jump lightning damage to nearby enemies / mini-boss. */
  private tryChainArc(origin: object, x: number, y: number, baseDamage: number): void {
    const fx = this.perks.effects;
    if (fx.chainArcChance <= 0 || Math.random() >= fx.chainArcChance) return;
    const chainDmg = baseDamage * fx.chainArcMult + 1.2;
    const targets: { x: number; y: number; dist: number; hit: () => void }[] = [];
    const list = this.enemies.getChildren();
    for (let i = 0; i < list.length; i++) {
      const e = list[i] as Enemy;
      // V3: chain lightning never arcs to enemies still entering the arena.
      if (!e.active || e.dying || e === origin || e.isInvulnerable() || e.y < HOMING_LOCK_MIN_Y) continue;
      const d = Math.hypot(e.x - x, e.y - y);
      if (d <= 175) {
        targets.push({ x: e.x, y: e.y, dist: d, hit: () => { if (e.active && !e.dying) e.takeDamage(chainDmg, e.x, e.y); } });
      }
    }
    const mb = this.miniBoss;
    if (mb && mb.isAlive && mb.state === 'active' && mb !== origin) {
      const d = Math.hypot(mb.x - x, mb.y - y);
      if (d <= 210) {
        targets.push({ x: mb.x, y: mb.y, dist: d, hit: () => mb.damageCore(chainDmg) });
      }
    }
    if (targets.length === 0) return;
    targets.sort((a, b) => a.dist - b.dist);
    let px = x;
    let py = y;
    const jumps = Math.min(2, targets.length);
    for (let i = 0; i < jumps; i++) {
      const t = targets[i];
      this.addArc(px, py, t.x, t.y, 0x8fe8ff);
      this.fx.hitSpark(t.x, t.y, 0x8fe8ff, 4);
      this.fx.pulseRing(t.x, t.y, 0x8fe8ff, 0.1, 0.7, 240, 0.6);
      t.hit();
      px = t.x;
      py = t.y;
    }
  }

  /** Blast Charge perk: missiles detonate with an AoE splash scaled by blastRadiusMult. */
  private applyMissileAoe(x: number, y: number, baseDamage: number, exclude: Enemy | null): void {
    const fx = this.perks.effects;
    const radius = 64 * fx.blastRadiusMult;
    const aoe = baseDamage * 0.35;
    this.fx.spawnExplosion(x, y, 0.7 + 0.14 * fx.blastRadiusMult, false, 0xffb347, true);
    const list = this.enemies.getChildren();
    for (let i = 0; i < list.length; i++) {
      const o = list[i] as Enemy;
      if (!o.active || o.dying || o === exclude || o.isInvulnerable()) continue;
      if (Math.hypot(o.x - x, o.y - y) <= radius) o.takeDamage(aoe, x, y);
    }
    const mb = this.miniBoss;
    if (mb && mb.isAlive && mb.state === 'active' && Math.hypot(mb.x - x, mb.y - y) <= radius + 30) {
      mb.damageCore(aoe);
    }
  }

  private handleBulletVsEnemy(obj1: ArcadeArg, obj2: ArcadeArg): void {
    const b = obj1 as unknown as Bullet;
    const e = obj2 as unknown as Enemy;
    if (!b.active || !e.active || e.dying) return;
    if (b.hitTargets.has(e)) return;
    // V3 入屏保护: bullets neither damage nor consume pierce on units that have
    // not fully flown into the arena (y < 20 / !enteredArena) — no off-screen
    // instakills, no pierce wasted on armour sparks; the shot passes through.
    if (!e.enteredArena) {
      this.onEntryArmorHit(e, b.x, b.y);
      return;
    }
    if (e.isInvulnerable()) {
      this.hitSparksFromBullet(b, false, 2);
      b.deactivate();
      return;
    }
    b.hitTargets.add(e);
    const fromCopilot = b.fromCopilot === true;
    const prevKillSource = this.killSourceCopilot;
    this.killSourceCopilot = fromCopilot;
    const { dmg, crit } = this.rollDamage(b.damage);
    const applied = e.takeDamage(dmg, b.x, b.y);
    this.killSourceCopilot = prevKillSource;
    if (applied > 0) {
      this.hitSparksFromBullet(b, b.isMissile || crit, b.isMissile ? 5 : crit ? 6 : 3, b.isMissile);
      this.critFeedback(b.x, b.y, crit);
      this.audio.playSfx('hit');
      this.tryChainArc(e, e.x, e.y, dmg);
      if (b.isMissile) this.applyMissileAoe(b.x, b.y, dmg, e);
    }
    this.consumePlayerBullet(b);
  }

  private handleBulletVsBossCore(_bossObj: ArcadeArg, obj2: ArcadeArg): void {
    const b = obj2 as unknown as Bullet;
    if (!b.active) return;
    const boss = this.boss;
    if (!boss.active || boss.state !== 'active') return;
    if (b.hitTargets.has(boss)) return;
    b.hitTargets.add(boss);
    const { dmg, crit } = this.rollDamage(b.damage);
    const applied = boss.damageCore(dmg);
    if (applied > 0) {
      this.hitSparksFromBullet(b, b.isMissile || crit, b.isMissile ? 5 : crit ? 6 : 3, false, true);
      this.critFeedback(b.x, b.y, crit);
      this.audio.playSfx('hit');
    }
    this.consumePlayerBullet(b);
  }

  private handleBulletVsBossPart(obj1: ArcadeArg, obj2: ArcadeArg): void {
    const b = obj1 as unknown as Bullet;
    const partSprite = obj2 as unknown as Phaser.Physics.Arcade.Image;
    if (!b.active || !partSprite.active) return;
    const boss = this.boss;
    if (!boss.active || boss.state !== 'active') return;
    const idx = partSprite.getData('partIndex') as number | undefined;
    if (idx === undefined) return;
    if (b.hitTargets.has(partSprite)) return;
    b.hitTargets.add(partSprite);
    const prevKillSource = this.killSourceCopilot;
    this.killSourceCopilot = b.fromCopilot === true;
    const { dmg, crit } = this.rollDamage(b.damage);
    boss.damagePart(idx, dmg, b.x, b.y);
    this.killSourceCopilot = prevKillSource;
    this.hitSparksFromBullet(b, b.isMissile || crit, b.isMissile ? 5 : crit ? 6 : 3, false, true);
    this.critFeedback(b.x, b.y, crit);
    this.audio.playSfx('hit');
    this.consumePlayerBullet(b);
  }

  private handleBulletVsMiniBossCore(_mbObj: ArcadeArg, obj2: ArcadeArg): void {
    const b = obj2 as unknown as Bullet;
    if (!b.active) return;
    const mb = this.miniBoss;
    if (!mb.active || mb.state !== 'active') return;
    if (b.hitTargets.has(mb)) return;
    b.hitTargets.add(mb);
    const { dmg, crit } = this.rollDamage(b.damage);
    const applied = mb.damageCore(dmg);
    if (applied > 0) {
      this.hitSparksFromBullet(b, b.isMissile || crit, b.isMissile ? 5 : crit ? 6 : 3, b.isMissile);
      this.critFeedback(b.x, b.y, crit);
      this.audio.playSfx('hit');
      if (b.isMissile) this.applyMissileAoe(b.x, b.y, dmg, null);
    }
    this.consumePlayerBullet(b);
  }

  private handleBulletVsMiniBossPart(obj1: ArcadeArg, obj2: ArcadeArg): void {
    const b = obj1 as unknown as Bullet;
    const partSprite = obj2 as unknown as Phaser.Physics.Arcade.Image;
    if (!b.active || !partSprite.active) return;
    const mb = this.miniBoss;
    if (!mb.active || mb.state !== 'active') return;
    const idx = partSprite.getData('partIndex') as number | undefined;
    if (idx === undefined) return;
    if (b.hitTargets.has(partSprite)) return;
    b.hitTargets.add(partSprite);
    const { dmg, crit } = this.rollDamage(b.damage);
    mb.damagePart(idx, dmg, b.x, b.y);
    this.critFeedback(b.x, b.y, crit);
    this.audio.playSfx('hit');
    this.consumePlayerBullet(b);
  }

  private handleBulletVsBounty(obj1: ArcadeArg, obj2: ArcadeArg): void {
    const b = obj1 as unknown as Bullet;
    const ship = obj2 as unknown as BountyShip;
    if (!b.active || !ship.active) return;
    if (b.hitTargets.has(ship)) return;
    b.hitTargets.add(ship);
    const { dmg, crit } = this.rollDamage(b.damage);
    ship.takeDamage(dmg, b.x, b.y);
    this.critFeedback(b.x, b.y, crit);
    this.audio.playSfx('hit');
    this.consumePlayerBullet(b);
  }

  private handleEnemyBulletVsPlayer(_playerObj: ArcadeArg, obj2: ArcadeArg): void {
    const b = obj2 as unknown as Bullet;
    if (!b.active || this.run.gameOver) return;
    const now = this.time.now;
    if (this.player.dead || this.player.isInvincible(now) || this.stageClearActive) return;
    b.deactivate();
    this.hitPlayer();
  }

  private processEnemyVsPlayer(_playerObj: ArcadeArg, obj2: ArcadeArg): boolean {
    const e = obj2 as unknown as Enemy;
    if (!e.active || e.dying) return false;
    return e.isAir || e.kind === 'meteor' || e.kind === 'seeker' || e.kind === 'runwayPlane';
  }

  private handleEnemyVsPlayer(_playerObj: ArcadeArg, obj2: ArcadeArg): void {
    const e = obj2 as unknown as Enemy;
    if (!e.active || e.dying || this.run.gameOver) return;
    const now = this.time.now;
    if (this.player.dead || this.player.isInvincible(now) || this.stageClearActive) return;
    this.hitPlayer();
    if (e.active && !e.dying) e.takeDamage(e.kind === 'meteor' ? 999 : 14, e.x, e.y);
  }

  private processEnemyBulletVsEnemy(_obj1: ArcadeArg, obj2: ArcadeArg): boolean {
    const e = obj2 as unknown as Enemy;
    return e.active && !e.dying && e.kind === 'meteor';
  }

  private handleEnemyBulletVsEnemy(obj1: ArcadeArg, obj2: ArcadeArg): void {
    const b = obj1 as unknown as Bullet;
    const e = obj2 as unknown as Enemy;
    if (!b.active || !e.active || e.dying || e.kind !== 'meteor') return;
    if (e.isInvulnerable()) return;
    b.deactivate();
    e.takeDamage(b.damage * 0.8, b.x, b.y);
    this.hitSparksFromBullet(b, true, 3);
    this.audio.playSfx('hit');
  }

  private handlePickupVsPlayer(_playerObj: ArcadeArg, obj2: ArcadeArg): void {
    const p = obj2 as unknown as Pickup;
    if (!p.active || this.player.dead || this.run.gameOver) return;
    this.collectPickup(p);
  }

  private collectPickup(p: Pickup): void {
    this.lootSystem.onCollect(p);
  }

  gainLife(): boolean {
    if (this.run.lives >= 5) return false;
    this.run.lives += 1;
    return true;
  }

  /**
   * v2.0 unified score entry point.
   *  - run.score is never reduced by any currency/shop spend.
   *  - Autopilot-driven score still counts for the leaderboard at 0.75× but
   *    yields ZERO increments for battery / REQ / milestones / score rank.
   *  - Bullet-clear conversions count at 0.5× toward reward progress.
   *  - Reward progress is normalized: effectivePoints / max(1, scoreMult × 0.65).
   *  - Unspent REQ adds a hoard bonus to run.score: +2% per 10 REQ, capped +20%.
   */
  addScore(rawPoints: number, opts: ScoreAddOptions = {}): number {
    if (!Number.isFinite(rawPoints) || rawPoints <= 0) return 0;
    const useCombo = opts.useCombo !== false;
    const controlling = this.autopilotActive && !this.autopilotManualOverride;
    const fromAutopilot = opts.fromAutopilot === true || controlling;
    const pilotMul = controlling ? (this.perks?.effects.autopilotScoreFloor ?? 0.75) : 1;
    const comboMul = useCombo ? this.comboMultiplier() : 1;
    const scoreMult = this.scoreMulTotal();
    const hoardMul = aiDirector.hoardBonusMult;
    const gain = Math.round(rawPoints * comboMul * scoreMult * pilotMul * hoardMul);
    this.run.score = Math.min(999999999, this.run.score + gain);
    if (useCombo) {
      this.run.combo += 1;
      this.run.comboTimer = 2600;
      if (this.run.combo > this.run.maxCombo) this.run.maxCombo = this.run.combo;
    }
    // Reward economy intake (independent from run.score; autopilot = zero increment).
    if (!fromAutopilot) {
      const bulletMult = opts.fromBulletClear ? 0.5 : 1;
      const effectivePoints = rawPoints * comboMul * pilotMul * bulletMult;
      const normScore = effectivePoints / Math.max(1, scoreMult * 0.65);
      const milestoneHits = aiDirector.applyNormScore(normScore);
      for (let i = 0; i < milestoneHits; i++) this.spawnMilestoneReward();
    }
    return gain;
  }

  /* ================================================================ */
  /*  Player actions                                                  */
  /* ================================================================ */

  /* ================================================================ */
  /*  v1.9 反挂机 LOCK_ON 静止目标点名                                  */
  /* ================================================================ */

  /**
   * Tracks player displacement in 2.5s windows. If the player stays almost
   * still (< 28px moved) while enemies/bosses are on screen, LOCK_ON fires:
   * a red shrinking reticle + lock beep, enemy aim scatter forced to 0°, and
   * a high-speed rush squad dispatched at the player's column. Any real
   * movement (> 26px from the lock point) clears it immediately.
   */
  private updateLockOnSystem(time: number, delta: number): void {
    const gfx = this.lockOnGfx;
    const activeGameplay = !this.run.gameOver && !this.stageClearActive && !this.player.dead && !this.modalOpen && !this.bossDying;
    if (!activeGameplay) {
      this.lockWindowStartAt = -1;
      this.lockMoveAccum = 0;
      this.lastLockPx = -1;
      this.lastLockPy = -1;
      this.lockVelX = 0;
      this.lockVelY = 0;
      this.lastLockAt = -1;
      aiDirector.updateLockOn(time, this.player.x, this.player.y);
      gfx.clear();
      return;
    }

    const px = this.player.x;
    const py = this.player.y;
    let stepX = 0;
    let stepY = 0;
    if (this.lastLockPx >= 0) {
      stepX = px - this.lastLockPx;
      stepY = py - this.lastLockPy;
      this.lockMoveAccum += Math.abs(stepX) + Math.abs(stepY);
    }
    this.lastLockPx = px;
    this.lastLockPy = py;
    // Smoothed velocity (px per scene-clock ms) for lead-aiming. Uses the
    // scene-clock frame interval — NOT the clamped `delta`, which in low-FPS
    // environments is ~8x smaller than the real interval and would blow the
    // lead estimate up by 8x. Ignores teleports / big jumps.
    const frameMs = this.lastLockAt >= 0 ? time - this.lastLockAt : 0;
    if (frameMs > 0 && frameMs < 2000 && Math.abs(stepX) < 60 && Math.abs(stepY) < 60) {
      const k = 0.25;
      this.lockVelX += (stepX / frameMs - this.lockVelX) * k;
      this.lockVelY += (stepY / frameMs - this.lockVelY) * k;
    }
    this.lastLockAt = time;
    // Window timing uses the scene clock (time), NOT accumulated clamped delta —
    // headless / low-FPS environments clamp delta and would stretch 2.5s to ~50s.
    if (this.lockWindowStartAt < 0) this.lockWindowStartAt = time;
    // Input-idle: no key/pointer activity for 2.5s. A player who is genuinely
    // hands-off can be nudged by environmental drift (desert sandstorm gusts
    // push ~14px/s = 35px per window) and must still be caught; anyone who is
    // actively steering (any input) is exempt from the drift allowance.
    const idleInput = time - this.lastControlInputAt > 2500;

    if (time - this.lockWindowStartAt >= 2500) {
      const enemiesPresent = this.activeEnemyCount() > 0
        || (this.boss.active && this.boss.state === 'active')
        || (this.miniBoss.active && this.miniBoss.state === 'active');
      const still = this.lockMoveAccum < 28 || (idleInput && this.lockMoveAccum < 64);
      if (still && enemiesPresent) {
        const wasActive = aiDirector.lockOnActive;
        aiDirector.triggerLockOn(px, py, time);
        if (!wasActive && aiDirector.lockOnActive) {
          this.audio.playSfx('lockOn');
          this.fx.popupText(px, py - 58, t('game.lockOnPopup'), '#ff2a45', 17);
          this.fx.pulseRing(px, py, 0xff2a45, 0.2, 1.8, 420, 0.85);
        }
      }
      this.lockWindowStartAt = time;
      this.lockMoveAccum = 0;
    }

    aiDirector.updateLockOn(time, px, py, idleInput);
    if (aiDirector.consumeLockOnRush()) this.dispatchLockOnRush(px, py);

    // Red shrinking reticle drawn on the player craft while locked.
    gfx.clear();
    if (aiDirector.lockOnActive) {
      const pulse = 0.5 + 0.5 * Math.sin(time * 0.03);
      const base = 34 + 6 * pulse;
      const tick = 9;
      gfx.lineStyle(2.2, 0xff2a45, 0.9);
      gfx.strokeCircle(px, py, base);
      gfx.lineStyle(1.4, 0xff6a78, 0.7);
      gfx.strokeCircle(px, py, base + 7);
      // 4 corner bracket ticks that rotate slowly
      const rot = time * 0.004;
      for (let i = 0; i < 4; i++) {
        const a = rot + (i * Math.PI) / 2;
        const x1 = px + Math.cos(a) * (base - 3);
        const y1 = py + Math.sin(a) * (base - 3);
        const x2 = px + Math.cos(a) * (base + tick);
        const y2 = py + Math.sin(a) * (base + tick);
        gfx.lineStyle(3, 0xff2a45, 0.95);
        gfx.beginPath();
        gfx.moveTo(x1, y1);
        gfx.lineTo(x2, y2);
        gfx.strokePath();
      }
      // inner converging ring
      gfx.lineStyle(1.6, 0xffd0d6, 0.75);
      gfx.strokeCircle(px, py, 16 + 4 * pulse);
    }
  }

  /** LOCK_ON 触发时：派出一波高速直冲玩家坐标的突袭战机（+ 边角激光发射器）。 */
  private dispatchLockOnRush(px: number, py: number): void {
    if (this.run.gameOver || this.stageClearActive) return;
    const x = clamp(px, 44, GAME_WIDTH - 44);
    this.spawnEnemy('blitz', x - 34, -34, { speedY: 320 });
    this.spawnEnemy('blitz', x + 34, -62, { speedY: 300 });
    // One laser emitter on the nearer top corner (harassment at the stationary column).
    const sideX = px < GAME_WIDTH / 2 ? GAME_WIDTH - 54 : 54;
    this.spawnEnemy('laserEmitter', sideX, 96, { targetY: 96 });
    // 点名直射齐射：从玩家正上方朝锁定坐标打 3 连扇面（LOCK_ON 期间散偏=0）。
    // 带速度提前量：被沙暴阵风匀速吹偏的挂机玩家会被算中；轻推变向走位即可甩掉。
    const tFlight = 2.9;
    const leadX = clamp(px + this.lockVelX * 1000 * tFlight, 12, GAME_WIDTH - 12);
    const leadY = clamp(py + this.lockVelY * 1000 * tFlight, 60, GAME_HEIGHT - 40);
    const base = (Math.atan2(leadY - 26, leadX - x) * 180) / Math.PI;
    for (let i = -1; i <= 1; i++) this.enemyShot(x, 26, base + i * 12, 255, false);
    this.fx.pulseRing(px, py, 0xff2a45, 0.18, 2.6, 480, 0.8);
    this.audio.playSfx('radioCall');
  }

  /**
   * v1.9: 常规敌机在 Boss 战中保留适量骚扰火力（此前 stopForFinalBoss 让全场
   * 完全哑火）。按难度节制：EASY 仅偶尔单机 / NORMAL 双机 / HARD 双机+概率突袭机。
   */
  private updateBossHarass(time: number, delta: number): void {
    if (!this.bossReady || !this.boss.active || this.boss.state !== 'active'
      || this.run.gameOver || this.stageClearActive || this.modalOpen || this.player.dead) {
      this.bossHarassNextAt = 0;
      return;
    }
    const diff = aiDirector.spec.id;
    const interval = diff === 'hard' ? 6200 : diff === 'normal' ? 8200 : 12000;
    if (this.bossHarassNextAt === 0) this.bossHarassNextAt = time + interval;
    if (time < this.bossHarassNextAt) return;
    this.bossHarassNextAt = time + interval;
    if (this.activeEnemyCount() >= 4) return; // keep the boss the star of the show
    const cx = Phaser.Math.Between(70, GAME_WIDTH - 70);
    const kind: StageWave['kind'] = diff === 'hard' && Math.random() < 0.4 ? 'interceptor' : 'scout';
    this.spawnEnemy(kind, cx - 30, -30, { speedY: diff === 'hard' ? 195 : 160 });
    if (diff !== 'easy') this.spawnEnemy(kind, cx + 34, -64, { speedY: 178 });
    if (diff === 'hard' && Math.random() < 0.35) this.spawnEnemy('blitz', cx, -92, { speedY: 255 });
  }

  hitPlayer(): void {
    const now = this.time.now;
    if (this.player.dead || this.player.isInvincible(now) || this.run.gameOver || this.stageClearActive) return;
    // Tactical autopilot emergency save: never consumes lives or shields while AI holds control.
    if (this.autopilotActive && !this.autopilotManualOverride) {
      // v2.0: emergency save drains the battery pool (-3.0s, reduced by tactical_chip, floor 1.5s).
      const saveCost = Math.max(1500, 3000 * (this.perks?.effects.autopilotSaveCostMult ?? 1));
      aiDirector.aiBatteryMs = Math.max(0, aiDirector.aiBatteryMs - saveCost);
      this.player.grantInvincible(now, 450);
      this.audio.playSfx('shieldBreak');
      this.fx.pulseRing(this.player.x, this.player.y, 0x56f7ff, 0.2, 3.4, 440, 0.95);
      this.fx.pulseRing(this.player.x, this.player.y, 0xffffff, 0.15, 2.2, 320, 0.7);
      let cleared = 0;
      this.enemyBullets.forEachActive((b) => {
        if (Phaser.Math.Distance.Between(this.player.x, this.player.y, b.x, b.y) <= 135) {
          this.fx.hitSpark(b.x, b.y, 0x56f7ff, 2);
          b.deactivate();
          cleared += 1;
        }
      });
      this.fx.popupText(this.player.x, this.player.y - 54, t('game.autopilotSavePopup', { s: (saveCost / 1000).toFixed(1), n: cleared }), '#ffd76a', 18);
      if (aiDirector.aiBatteryMs <= 0) {
        this.endAutopilot('depleted', 850);
      }
      this.lastHudSig = '';
      return;
    }
    if (this.player.consumeShield()) {
      // Crisp glass shatter + energy dissipate, cyan burst, shock rings, light shake and 1.2s protection.
      this.audio.playSfx('shieldBreak');
      this.audio.playSfx('iceCrack');
      this.fx.iceShatter(this.player.x, this.player.y);
      this.fx.hitSpark(this.player.x, this.player.y, 0x7ef5ff, 10);
      this.fx.pulseRing(this.player.x, this.player.y, 0x4ff3ff, 0.2, 3.0, 520, 0.95);
      this.fx.pulseRing(this.player.x, this.player.y, 0xffffff, 0.15, 2.0, 380, 0.75);
      this.fx.shake(140, 0.01);
      const fx = this.perks?.effects;
      const clearedShield = this.clearBulletsAroundPlayer(140 * (fx?.blastRadiusMult ?? 1), 0x9fe8ff);
      // v1.9: 护盾破碎保护 1.2s → 0.8s（连环失误真正致命）。
      this.player.grantInvincible(now, 800 + (fx?.invulnBufferMs ?? 0));
      this.fx.popupText(this.player.x, this.player.y - 52, t('game.shieldBrokenPopup'), '#7ef5ff', 20);
      this.events.emit(EVENTS.TOAST, { text: t('game.shieldBroken'), color: '#7ef5ff' });
      void clearedShield;
      this.lastHudSig = '';
      this.emitHud(true);
      return;
    }
    this.run.lives -= 1;
    aiDirector.noteDamage(now);
    this.lootSystem.noteDamage(now);
    this.audio.playSfx('playerHit');
    if (this.run.lives === 1) this.audio.playSfx('lowHp');
    this.fx.hitstop(55);
    this.cameras.main.flash(150, 255, 48, 62);
    this.fx.shake(240, 0.018);
    this.triggerHitAlertFlash();
    this.fx.hitSpark(this.player.x, this.player.y, 0xffb347, 10);
    this.fx.hitSpark(this.player.x, this.player.y, 0xff5a3c, 8);
    this.fx.emitDamageSmoke(this.player.x, this.player.y, now, 'player-hit');
    this.fx.explosion(this.player.x, this.player.y, 2.2, 0x4ff3ff);
    this.events.emit(EVENTS.PLAYER_HIT, { lives: this.run.lives });

    if (this.run.lives <= 0) {
      this.run.lives = 0;
      this.lastHudSig = '';
      this.emitHud(true);
      this.triggerGameOver();
      return;
    }

    this.player.takeHit(now);
    // 170px insurance pulse clears nearby bullets so one wave can't chain-kill the player.
    const clearedHit = this.clearBulletsAroundPlayer(170, 0xffb347);
    this.fx.pulseRing(this.player.x, this.player.y, 0xff6a5a, 0.2, 2.8, 400, 0.9);
    this.fx.pulseRing(this.player.x, this.player.y, 0x4ff3ff, 0.18, 2.1, 340, 0.7);
    this.fx.popupText(this.player.x, this.player.y - 50, t('game.hitPopup'), '#ff9898', 21);
    this.events.emit(EVENTS.TOAST, {
      text: t('game.hitToast', { lives: this.run.lives, extra: clearedHit > 0 ? t('game.hitToastClearSuffix', { n: clearedHit }) : '' }),
      color: '#ff9898',
    });
    this.lastHudSig = '';
    this.emitHud(true);
  }

  onPlayerBomb(): void {
    if (this.run.gameOver) return;
    const now = this.time.now;
    this.bombActiveUntil = now + 380;
    const px = this.player.x;
    const py = this.player.y;
    this.fx.bomb(px, py);
    this.weaponVisuals.onBomb(px, py);
    this.fx.whiteFlash(0.42, 190);
    this.fx.shake(420, 0.017);
    this.postFx?.triggerShock(0.03, 360);
    this.audio.playSfx('bomb');

    let cleared = 0;
    this.enemyBullets.clearAll((b) => {
      cleared += 1;
      this.addScore(30, { useCombo: false, fromBulletClear: true, source: 'bombClear' });
      if (cleared % 2 === 0) this.fx.medalBurst(b.x, b.y, 1);
      this.fx.graze(b.x, b.y);
    });

    if (cleared > 0) this.fx.popupText(px, py - 60, t('game.bombClearPopup', { n: cleared }), '#7ef5ff', 19);

    const bombMult = this.perks?.effects.bombPowerMult ?? 1;
    const bombDmg = (130 + this.player.weaponLevel * 6) * bombMult;
    const list = [...this.enemies.getChildren()] as Enemy[];
    for (const e of list) {
      if (e.active && !e.dying) e.takeDamage(bombDmg, px, py);
    }
    if (this.boss.isAlive && this.boss.state === 'active') {
      this.boss.damageCore(150 * bombMult);
    }
    const mb = this.miniBoss;
    if (mb && mb.isAlive && mb.state === 'active') {
      mb.damageCore(150 * bombMult);
      const parts = mb.partGroup.getChildren();
      for (let i = 0; i < parts.length; i++) {
        const p = parts[i] as Phaser.Physics.Arcade.Image;
        if (!p.active) continue;
        const idx = p.getData('partIndex') as number | undefined;
        if (idx !== undefined) mb.damagePart(idx, 80 * bombMult, p.x, p.y);
      }
    }
    // Bomb Overload also clears nearby bounty damage check (bomb only clears bullets; direct damage handled above).
    this.lastHudSig = '';
  }

  tryBombFromHud(): void {
    if (!this.run || this.run.gameOver) return;
    this.player.tryBomb(this.time.now);
  }

  /* ================================================================ */
  /*  AI tactical autopilot (AI_AUTOPILOT active skill)               */
  /* ================================================================ */

  getActiveEnemyBeams(): BeamHazard[] {
    return this.beams;
  }

  /** v2.0 chip battery injection per difficulty (Easy +6s / Normal +4s; HARD chips closed). */
  private chipInjectMs(): number {
    return this.run.difficulty === 'easy' ? 6000 : this.run.difficulty === 'normal' ? 4000 : 0;
  }

  /**
   * Picks up an AI_AUTOPILOT chip: injects battery charge directly.
   * Overflow beyond maxBatteryMs converts to +3000 score and +35% bomb charge.
   */
  storeAutopilotChip(): 'stored' | 'converted' | 'partial' {
    const injectMs = this.chipInjectMs();
    if (injectMs <= 0) {
      this.addScore(3000, { useCombo: false, source: 'autopilot_chip_convert' });
      this.player.addBombCharge(35);
      this.lastHudSig = '';
      return 'converted';
    }
    const overflow = aiDirector.injectBattery(injectMs);
    if (overflow > 0) {
      this.addScore(3000, { useCombo: false, source: 'autopilot_chip_overflow' });
      this.player.addBombCharge(35);
      this.lastHudSig = '';
      return injectMs - overflow > 0 ? 'partial' : 'converted';
    }
    this.lastHudSig = '';
    return 'stored';
  }

  private onAutopilotKey = (event: KeyboardEvent): void => {
    if (event.repeat || event.code !== 'KeyE') return;
    if (!this.run || this.run.gameOver || this.run.finished || this.stageClearActive) return;
    if (this.scene.isPaused()) return;
    this.toggleAutopilot();
  };

  tryToggleAutopilotFromHud(): void {
    if (!this.run || this.run.gameOver || this.run.finished || this.stageClearActive) return;
    this.toggleAutopilot();
  }

  toggleAutopilot(): void {
    if (this.autopilotActive) {
      // Manual stop keeps the remaining battery charged for the next engagement.
      this.endAutopilot('manual');
    } else if (aiDirector.aiBatteryMs >= 1000) {
      this.startAutopilot();
    } else {
      this.events.emit(EVENTS.TOAST, {
        text: t('game.autopilotLowBattery'),
        color: '#8aa2bd',
      });
    }
  }

  private startAutopilot(): void {
    if (aiDirector.aiBatteryMs < 1000) return;
    this.autopilotActive = true;
    this.autopilotManualOverride = false;
    this.autopilotManualHoldMs = 0;
    this.tacticalPilot.reset();
    this.audio.playSfx('radioCall');
    this.audio.playSfx('energy');
    this.events.emit(EVENTS.RADIO_BANNER, {
      callsign: 'TACTICAL AI',
      detail: t('game.autopilotRadio', { s: (aiDirector.aiBatteryMs / 1000).toFixed(1) }),
      color: '#56f7ff',
    });
    aiDirector.noteAutopilotActivated(aiDirector.aiBatteryMs / 1000);
    this.lastHudSig = '';
  }

  private endAutopilot(reason: string, grantInvincibleMs = 0): void {
    if (!this.autopilotActive) return;
    const now = this.time.now;
    this.autopilotActive = false;
    this.autopilotManualOverride = false;
    this.autopilotManualHoldMs = 0;
    this.player.autopilotControl = false;
    this.player.autopilotVx = 0;
    this.player.autopilotVy = 0;
    this.tacticalPilot.reset();
    this.clearAutopilotGfx();
    if (grantInvincibleMs > 0) this.player.grantInvincible(now, grantInvincibleMs);
    aiDirector.noteAutopilotEnded(reason);
    if (reason === 'bossLow') {
      this.events.emit(EVENTS.RADIO_BANNER, {
        callsign: 'TACTICAL AI',
        detail: t('game.autopilotBossLow'),
        color: '#ffd76a',
      });
    } else if (reason === 'timeout' || reason === 'depleted') {
      this.events.emit(EVENTS.TOAST, { text: t('game.autopilotEnded'), color: '#8dffc4' });
    }
    this.lastHudSig = '';
  }

  private stopAutopilotForStageChange(): void {
    if (!this.autopilotActive) {
      this.clearAutopilotGfx();
      return;
    }
    const now = this.time.now;
    this.autopilotActive = false;
    this.autopilotManualOverride = false;
    this.autopilotManualHoldMs = 0;
    this.player.autopilotControl = false;
    this.player.autopilotVx = 0;
    this.player.autopilotVy = 0;
    this.tacticalPilot.reset();
    this.clearAutopilotGfx();
    // Remaining battery is preserved across stages within the run.
    aiDirector.noteAutopilotEnded('stage');
    void now;
  }

  private clearAutopilotGfx(): void {
    if (this.autopilotGfx) this.autopilotGfx.clear();
    this.autopilotGfxDirty = false;
  }

  /** Single reused Graphics overlay: corner scan frame, dodge arrow, target reticle, pickup dashes. */
  private drawAutopilotOverlay(out: PilotOutput, time: number): void {
    const g = this.autopilotGfx;
    if (!g) return;
    g.clear();
    this.autopilotGfxDirty = true;
    const manual = this.autopilotManualOverride;
    const frameColor = manual ? 0xffc857 : 0x56f7ff;
    const pulse = 0.6 + 0.4 * Math.sin(time * 0.006);
    const m = 14;
    const len = 34;
    g.lineStyle(1.6, frameColor, 0.32 + 0.12 * pulse);
    g.beginPath();
    g.moveTo(m, m + len);
    g.lineTo(m, m);
    g.lineTo(m + len, m);
    g.moveTo(GAME_WIDTH - m - len, m);
    g.lineTo(GAME_WIDTH - m, m);
    g.lineTo(GAME_WIDTH - m, m + len);
    g.moveTo(m, GAME_HEIGHT - m - len);
    g.lineTo(m, GAME_HEIGHT - m);
    g.lineTo(m + len, GAME_HEIGHT - m);
    g.moveTo(GAME_WIDTH - m - len, GAME_HEIGHT - m);
    g.lineTo(GAME_WIDTH - m, GAME_HEIGHT - m);
    g.lineTo(GAME_WIDTH - m, GAME_HEIGHT - m - len);
    g.strokePath();

    const px = this.player.x;
    const py = this.player.y;
    if (out.threatLevel > 0.04 && (out.dodgeX !== 0 || out.dodgeY !== 0)) {
      const arrowLen = 34 + out.threatLevel * 34;
      const sx = px + out.dodgeX * 20;
      const sy = py + out.dodgeY * 20;
      const ex = px + out.dodgeX * arrowLen;
      const ey = py + out.dodgeY * arrowLen;
      g.lineStyle(2.2, 0x5cff9d, 0.4 + 0.25 * out.threatLevel);
      g.lineBetween(sx, sy, ex, ey);
      const ang = Math.atan2(out.dodgeY, out.dodgeX);
      g.beginPath();
      g.moveTo(ex, ey);
      g.lineTo(ex - Math.cos(ang - 0.5) * 9, ey - Math.sin(ang - 0.5) * 9);
      g.moveTo(ex, ey);
      g.lineTo(ex - Math.cos(ang + 0.5) * 9, ey - Math.sin(ang + 0.5) * 9);
      g.strokePath();
    }
    if (out.hasTarget) {
      const tx = out.targetX;
      const ty = out.targetY;
      const r = 15 + Math.sin(time * 0.008) * 2;
      g.lineStyle(1.5, frameColor, 0.38);
      g.strokeCircle(tx, ty, r);
      g.lineBetween(tx - r - 5, ty, tx - r + 4, ty);
      g.lineBetween(tx + r - 4, ty, tx + r + 5, ty);
      g.lineBetween(tx, ty - r - 5, tx, ty - r + 4);
      g.lineBetween(tx, ty + r - 4, tx, ty + r + 5);
    }
    if (out.hasPickup) {
      const dx = out.seekPickupX - px;
      const dy = out.seekPickupY - py;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist > 12) {
        const ux = dx / dist;
        const uy = dy / dist;
        g.lineStyle(1.6, 0x56f7ff, 0.3);
        for (let s = 16; s < dist - 8; s += 16) {
          const e = Math.min(dist - 8, s + 8);
          g.lineBetween(px + ux * s, py + uy * s, px + ux * e, py + uy * e);
        }
        g.fillStyle(0xffd76a, 0.5);
        g.fillCircle(out.seekPickupX, out.seekPickupY, 4);
      }
    }
  }

  equalizeLavaFrozen(): boolean {
    return this.time.now < this.lavaFrozenUntil;
  }

  private triggerHitAlertFlash(): void {
    if (!this.hitAlertRect || !this.hitAlertFrame) return;
    this.tweens.killTweensOf([this.hitAlertRect, this.hitAlertFrame]);
    this.hitAlertRect.setAlpha(0.65);
    this.hitAlertFrame.setAlpha(0.65);
    this.tweens.add({
      targets: [this.hitAlertRect, this.hitAlertFrame],
      alpha: 0,
      duration: 350,
      ease: 'Quad.easeOut',
    });
  }

  private clearBulletsAroundPlayer(radius: number, sparkColor = 0x9fe8ff): number {
    const px = this.player.x;
    const py = this.player.y;
    let cleared = 0;
    this.enemyBullets.forEachActive((b) => {
      if (Phaser.Math.Distance.Between(px, py, b.x, b.y) <= radius) {
        this.fx.hitSpark(b.x, b.y, sparkColor, 2);
        b.deactivate();
        cleared += 1;
      }
    });
    return cleared;
  }

  /** Boss phase transition: convert all enemy bullets into golden medal bursts (and a few pickups). */
  clearEnemyBulletsToMedals(maxMedals = 8): void {
    let n = 0;
    let spawned = 0;
    this.enemyBullets.clearAll((b) => {
      n += 1;
      if (n % 2 === 0) this.fx.medalBurst(b.x, b.y, 1);
      if (spawned < maxMedals && n % 6 === 0) {
        this.pickups.spawn('MEDAL', b.x, b.y, { value: 100, launchVy: -120, fallSpeed: 120, fromBulletClear: true });
        spawned += 1;
      }
    });
    if (n > 0) {
      this.fx.popupText(this.player.x, this.player.y - 74, t('game.phaseClearPopup'), '#ffd76a', 18);
    }
  }

  private triggerGameOver(): void {
    if (this.run.gameOver) return;
    this.run.gameOver = true;
    this.lastHudSig = '';
    this.emitHud(true);
    this.endAutopilot('gameover');
    this.supportSystem?.reset();
    // Outer-loop feedback: record the boss encounter as a player failure.
    if (this.bossSpawned && (this.boss.state === 'enter' || this.boss.state === 'active')) {
      aiDirector.onBossFailed(this.stageCfg.boss.key);
    }
    this.run.retryStageIndex = this.getRetryStageIndex();
    this.bossTimeline?.stop();
    this.bossTimeline = null;
    this.introDelayTimer?.remove(false);
    this.introDelayTimer = null;
    this.stageAdvanceTimer?.remove(false);
    this.stageAdvanceTimer = null;
    this.clearHazardsState();
    this.player.markDead();
    this.audio.clearBgm();
    this.audio.playSfx('gameOver');
    this.fx.explosion(this.player.x, this.player.y, 3.2, 0x4ff3ff);
    this.fx.whiteFlash(0.36, 200);
    this.fx.shake(520, 0.022);
    this.events.emit(EVENTS.BOSS_HIDE);
    // Long-run safety net: offer one checkpoint revive per stage before final settlement.
    if (this.run.mode === 'campaign' && !this.run.reviveUsed && loadCheckpointData()) {
      this.time.delayedCall(950, () => {
        if (this.run.gameOver && !this.run.finished) this.triggerRevivePrompt();
      });
    } else {
      this.time.delayedCall(1000, () => {
        if (!this.run.finished) this.finishRun(false);
      });
    }
  }

  private getRetryStageIndex(): number {
    if (this.run.mode === 'campaign' || this.run.mode === 'bossRush') return this.run.orderPos;
    return 0;
  }

  private finishRun(victory: boolean): void {
    if (this.run.finished) return;
    aiDirector.finishRun(victory, this.stageCfg.theme.id);
    this.run.finished = true;
    this.run.gameOver = true;
    this.bossTimeline?.stop();
    this.bossTimeline = null;
    if (victory) {
      if (this.run.mode === 'campaign') storage.markCleared('campaignCleared');
      if (this.run.mode === 'bossRush') storage.markCleared('bossRushCleared');
      if (this.run.mode === 'campaign') clearCheckpointData();
    }
    const isRecord = storage.recordScore(this.run.mode, this.run.score, this.run.maxCombo);
    const best = storage.best(this.run.mode);
    const retryStageIndex = this.getRetryStageIndex();
    let title: string;
    let subtitle: string;
    if (victory) {
      if (this.run.mode === 'bossRush') {
        title = 'BOSS RUSH CLEAR';
        subtitle = t('result.subRushClear');
      } else {
        title = 'MISSION COMPLETE';
        subtitle = storage.data.exCleared ? t('result.subExClear') : t('result.subClear');
      }
    } else if (this.run.mode === 'endless') {
      title = 'ENDLESS OVER';
      subtitle = t('result.subEndless', { loop: this.run.loop, stage: this.stageCfg.theme.name });
    } else {
      title = 'MISSION FAILED';
      subtitle = t('result.subFailed', { no: this.stageCfg.theme.stageNumber, stage: this.stageCfg.theme.name });
    }

    const data: ResultData = {
      mode: this.run.mode,
      victory,
      score: this.run.score,
      graze: this.run.graze,
      maxCombo: this.run.maxCombo,
      timeMs: this.run.timeMs,
      kills: this.run.kills,
      stagesCleared: this.run.stagesCleared,
      loop: this.run.loop,
      isNewRecord: isRecord,
      best,
      retryStageIndex,
      activeStageId: this.run.activeStageId,
      activeStageName: this.stageCfg.theme.name,
      title,
      subtitle,
      exCleared: storage.data.exCleared,
      campaignCleared: storage.data.campaignCleared,
      bossRushCleared: storage.data.bossRushCleared,
      finalStageLabel:
        this.run.mode === 'endless'
          ? t('result.finalEndless', { loop: this.run.loop })
          : `${this.run.orderPos + 1} / ${this.run.order.length}`,
    };
    this.lastResult = data;
    this.events.emit(EVENTS.RESULT, data);
  }

  retryFromResult(): void {
    const d = this.lastResult;
    this.audio.clearBgm();
    const startStageIndex = d ? d.retryStageIndex : 0;
    const mode = d?.mode ?? this.mode;
    this.scene.restart({
      mode,
      startStageIndex,
      difficulty: this.run.difficulty,
      durationPreset: this.run.durationPreset,
    } satisfies GameStartData);
  }

  restartCurrentFromPause(): void {
    const startStageIndex = this.getRetryStageIndex();
    this.audio.clearBgm();
    this.scene.restart({
      mode: this.run.mode,
      startStageIndex,
      difficulty: this.run.difficulty,
      durationPreset: this.run.durationPreset,
    } satisfies GameStartData);
  }

  /** Guards against a double 返回首页 press firing the switch twice. */
  private exitingToTitle = false;

  /**
   * Leaves the run and returns to the title screen.
   *
   * Hardened against the historic 「返回首页卡死」 failure mode. This runs from
   * a DOM pointer callback while GameScene is PAUSED, so instead of resuming
   * the paused scene (the old flow queued resume() + stop() + start() into the
   * same scene-queue batch) we tear down synchronously through the Scene
   * Manager inside try/catch blocks — a failure in any teardown step can no
   * longer abort the switch and strand the player on a frozen battlefield.
   * TitleScene is started directly (SceneManager.start boots it immediately),
   * so even a title-boot error is caught here instead of escaping into
   * Phaser's rAF step (which would kill the render loop).
   */
  exitToTitle(): void {
    if (this.exitingToTitle) return;
    this.exitingToTitle = true;
    try {
      this.audio.clearBgm();
    } catch (err) {
      console.error('[kb] exitToTitle: clearBgm failed', err);
    }
    const sm = this.game.scene;
    try {
      sm.stop('HUDScene');
    } catch (err) {
      console.error('[kb] exitToTitle: stop HUDScene failed', err);
    }
    try {
      sm.stop('GameScene');
    } catch (err) {
      console.error('[kb] exitToTitle: stop GameScene failed', err);
    }
    try {
      sm.start('TitleScene');
    } catch (err) {
      console.error('[kb] exitToTitle: start TitleScene failed', err);
    }
  }

  /* ================================================================ */
  /*  Main loop                                                       */
  /* ================================================================ */

  getHomingTarget = (x: number, y: number): HomingTarget | null => {
    let best: HomingTarget | null = null;
    let bestD = Infinity;
    const list = this.enemies.getChildren();
    for (let i = 0; i < list.length; i++) {
      const e = list[i] as Enemy;
      // V3: homing may NEVER lock enemies that are still entering the arena
      // (y < 32) — missiles must not assassinate off-screen units.
      if (!e.active || e.dying || e.isInvulnerable() || e.y < HOMING_LOCK_MIN_Y) continue;
      const d = (e.x - x) * (e.x - x) + (e.y - y) * (e.y - y);
      if (d < bestD) {
        bestD = d;
        best = e;
      }
    }
    const b = this.boss;
    if (b.active && b.state === 'active' && b.isAlive) {
      const d = (b.x - x) * (b.x - x) + (b.y + 10 - y) * (b.y + 10 - y);
      if (d < bestD || d < 180 * 180) {
        best = b;
      }
    }
    const mb = this.miniBoss;
    if (mb && mb.active && mb.state === 'active' && mb.isAlive) {
      const d = (mb.x - x) * (mb.x - x) + (mb.y + 10 - y) * (mb.y + 10 - y);
      if (d < bestD || d < 180 * 180) {
        best = mb;
      }
    }
    return best;
  };

  private handleGraze(): void {
    if (this.player.dead || this.run.gameOver || this.stageClearActive) return;
    const now = this.time.now;
    if (this.player.isInvincible(now)) return;
    const px = this.player.x;
    const py = this.player.y;
    const fx = this.perks?.effects;
    const grazeRadius = 27 * (fx?.grazeRadiusMult ?? 1);
    const charge = 8 * (fx?.grazeChargeMult ?? 1);
    this.enemyBullets.forEachActive((b) => {
      if (b.grazed) return;
      const dx = b.x - px;
      const dy = b.y - py;
      const dist = Math.hypot(dx, dy);
      if (dist <= grazeRadius && dist > 11 + b.radius * 0.55) {
        b.grazed = true;
        this.run.graze += 1;
        aiDirector.noteGraze();
        this.addScore(50, { useCombo: false, source: 'graze' });
        const gotBomb = this.player.addBombCharge(charge);
        this.player.grazeUntil = now + 450;
        this.fx.graze(px + dx * 0.55, py + dy * 0.55);
        this.audio.playSfx('graze');
        if (gotBomb) {
          this.fx.popupText(px, py - 54, t('game.grazeBombPopup'), '#7ef5ff', 17);
          this.events.emit(EVENTS.TOAST, { text: t('game.fireRateMax'), color: '#7ef5ff' });
        }
      }
    });
  }

  /** Clear emitter housing + warning chevrons for environmental lava columns (not boss lasers). */
  private drawLavaColumnBase(g: Phaser.GameObjects.Graphics, b: BeamHazard, active: boolean, time: number): void {
    const x = b.x1;
    const pulse = 0.5 + 0.5 * Math.sin(time * 0.014);
    const bw = Math.max(58, b.width * 1.55);
    // Ceiling vent housing
    g.fillStyle(0x1c1412, 0.96);
    g.fillRect(x - bw * 0.5, 0, bw, 34);
    g.fillTriangle(x - bw * 0.5, 0, x - bw * 0.36, 0, x - bw * 0.5, 20);
    g.fillTriangle(x + bw * 0.5, 0, x + bw * 0.36, 0, x + bw * 0.5, 20);
    g.lineStyle(2.4, 0xffb347, active ? 0.85 : 0.45 + 0.35 * pulse);
    g.strokeRect(x - bw * 0.5, 1, bw, 34);
    // Hazard stripes on the housing
    for (let k = 0; k < 5; k++) {
      const sx = x - bw * 0.5 + 6 + k * ((bw - 12) / 5);
      g.fillStyle(k % 2 === 0 ? 0xffc857 : 0x2a1c12, 0.8);
      g.fillRect(sx, 4, 6, 8);
    }
    // Nozzle mouth
    g.fillStyle(b.color, active ? 0.9 : 0.3 + 0.35 * pulse);
    g.fillRect(x - b.width * 0.34, 24, b.width * 0.68, 12);
    g.fillStyle(0xfff2d0, active ? 0.9 : 0.25 + 0.4 * pulse);
    g.fillRect(x - b.width * 0.14, 26, b.width * 0.28, 8);
    g.fillStyle(0xffd76a, active ? 0.75 : 0.35 + 0.35 * pulse);
    g.fillCircle(x, 34, 5 + (active ? 3 : 2 * pulse));
    if (!active) {
      // Downward warning chevrons under the vent
      g.lineStyle(3, 0xffd76a, 0.45 + 0.4 * pulse);
      for (let k = 0; k < 2; k++) {
        const cy = 48 + k * 12;
        g.beginPath();
        g.moveTo(x - 12, cy);
        g.lineTo(x, cy + 8);
        g.lineTo(x + 12, cy);
        g.strokePath();
      }
    }
  }

  private updateBeamsAndEnvironment(time: number, deltaMs: number): void {
    const dt = Math.min(0.05, deltaMs / 1000);
    const scroll = this.currentScrollSpeedValue;
    const g = this.beamGraphics;
    g.clear();

    // --- beam hazards ---
    for (let i = this.beams.length - 1; i >= 0; i--) {
      const b = this.beams[i];
      b.age += deltaMs;
      // Dynamic muzzle anchor: follows moving Boss / live turret every frame; cancels if turret dies.
      if (b.sourceGetter) {
        const src = b.sourceGetter();
        if (!src) {
          this.beams.splice(i, 1);
          continue;
        }
        b.x1 = src.x;
        b.y1 = src.y;
      }
      // Sweeping laser: recompute the far end from the live source every frame
      // (warning holds the centre line; the swing starts once the beam is live).
      if (b.pincer) {
        // v3.4 夹击收缩激光: shrink the lane smoothly during the active window,
        // hard-clamped at minGapPx (>= 96px) so the central safe lane never closes.
        const pn = b.pincer;
        const el = Math.max(0, b.age - b.warnMs) / Math.max(1, pn.shrinkMs);
        const k = Math.min(1, el);
        const eased = 0.5 - 0.5 * Math.cos(k * Math.PI);
        const minGap = Math.max(96, pn.minGapPx);
        const gap = Math.max(minGap, pn.startGapPx + (minGap - pn.startGapPx) * eased);
        const cx = pn.centerGetter();
        b.x2 = cx + pn.side * gap * 0.5;
        b.y2 = GAME_HEIGHT + 40;
      } else if (b.sweep) {
        const elapsed = Math.max(0, b.age - b.warnMs) / 1000;
        const angDeg = b.sweep.baseDeg
          + b.sweep.ampDeg * Math.sin(elapsed * b.sweep.speedDegPerSec * (Math.PI / 180));
        const a = angDeg * (Math.PI / 180);
        b.x2 = b.x1 + Math.cos(a) * b.sweep.len;
        b.y2 = b.y1 + Math.sin(a) * b.sweep.len;
      }
      if (b.age >= b.warnMs + b.activeMs) {
        this.beams.splice(i, 1);
        continue;
      }
      const active = b.age >= b.warnMs;
      if (active && !b.hit) {
        // Hit test uses the exact same live (x1,y1)-(x2,y2) segment that is rendered below.
        const d = distToSegment(this.player.x, this.player.y, b.x1, b.y1, b.x2, b.y2);
        if (d < b.width / 2 + 5) {
          if (!this.player.dead && !this.player.isInvincible(this.time.now) && !this.run.gameOver && !this.stageClearActive) {
            b.hit = true;
            this.hitPlayer();
          }
        }
      }
      const color = b.color;
      if (b.kind === 'lava') this.drawLavaColumnBase(g, b, active, time);
      if (!active) {
        const t = b.age / b.warnMs;
        const pulse = 0.45 + 0.35 * Math.sin(time * 0.03);
        g.lineStyle(b.width * 0.32, color, 0.16 + 0.1 * t);
        g.beginPath();
        g.moveTo(b.x1, b.y1);
        g.lineTo(b.x2, b.y2);
        g.strokePath();
        // dashed warning
        const len = Phaser.Math.Distance.Between(b.x1, b.y1, b.x2, b.y2);
        const ux = (b.x2 - b.x1) / Math.max(1, len);
        const uy = (b.y2 - b.y1) / Math.max(1, len);
        const dash = 24;
        const gap = 16;
        const offset = (time * 0.12) % (dash + gap);
        g.lineStyle(Math.max(3, b.width * 0.28), color, 0.42 + 0.3 * pulse + 0.18 * t);
        for (let s = -offset; s < len; s += dash + gap) {
          const a = Math.max(0, s);
          const e = Math.min(len, s + dash);
          if (e <= 0) continue;
          g.beginPath();
          g.moveTo(b.x1 + ux * a, b.y1 + uy * a);
          g.lineTo(b.x1 + ux * e, b.y1 + uy * e);
          g.strokePath();
        }
        // endpoint markers
        g.fillStyle(color, 0.6 + 0.3 * pulse);
        g.fillCircle(b.x1, b.y1, b.width * 0.4 + 3 + 3 * pulse);
        // Sweeping laser: paint the full oscillation envelope so the player can
        // plan around the guaranteed walkable gaps on both sides of the arc.
        if (b.sweep) {
          const a0 = (b.sweep.baseDeg - b.sweep.ampDeg) * (Math.PI / 180);
          const a1 = (b.sweep.baseDeg + b.sweep.ampDeg) * (Math.PI / 180);
          const r = 110;
          g.lineStyle(2.4, color, 0.3 + 0.18 * pulse);
          g.beginPath();
          g.arc(b.x1, b.y1, r, a0, a1);
          g.strokePath();
          g.lineStyle(1.4, color, 0.2 + 0.12 * pulse);
          g.beginPath();
          g.moveTo(b.x1, b.y1);
          g.lineTo(b.x1 + Math.cos(a0) * r, b.y1 + Math.sin(a0) * r);
          g.strokePath();
          g.beginPath();
          g.moveTo(b.x1, b.y1);
          g.lineTo(b.x1 + Math.cos(a1) * r, b.y1 + Math.sin(a1) * r);
          g.strokePath();
        }
      } else {
        const wt = (b.age - b.warnMs) / b.activeMs;
        const fade = 1 - Math.pow(wt, 3);
        const flick = 0.88 + 0.12 * Math.sin(time * 0.06);
        g.lineStyle(b.width * 1.15, color, 0.22 * fade);
        g.beginPath();
        g.moveTo(b.x1, b.y1);
        g.lineTo(b.x2, b.y2);
        g.strokePath();
        g.lineStyle(b.width * 0.65, color, 0.88 * fade * flick);
        g.beginPath();
        g.moveTo(b.x1, b.y1);
        g.lineTo(b.x2, b.y2);
        g.strokePath();
        g.lineStyle(Math.max(2, b.width * 0.26), 0xffffff, 0.95 * fade);
        g.beginPath();
        g.moveTo(b.x1, b.y1);
        g.lineTo(b.x2, b.y2);
        g.strokePath();
        g.fillStyle(0xffffff, 0.9 * fade);
        g.fillCircle(b.x1, b.y1, b.width * 0.45);
        // Active beam (incl. boss sweeping lasers) gets an additive Mesh ribbon
        // on top of the crisp Graphics core for a silky, tapering energy band.
        this.ribbons?.drawBeam(
          b, b.x1, b.y1, b.x2, b.y2, color,
          b.kind === 'lava' ? b.width * 2.0 : Math.max(20, b.width * 2.2),
        );
        if (b.kind === 'lava') {
          // Ground impact splash at the bottom end of the environmental lava column.
          g.fillStyle(color, 0.45 * fade);
          g.fillEllipse(b.x2, GAME_HEIGHT - 4, b.width * 1.9, 20);
          g.fillStyle(0xffd76a, 0.65 * fade);
          g.fillEllipse(b.x2, GAME_HEIGHT - 4, b.width * 0.9, 10);
        }
      }
    }

    // --- lava vents / ice cracks ---
    const e = this.envGraphics;
    e.clear();

    for (let i = this.vents.length - 1; i >= 0; i--) {
      const v = this.vents[i];
      v.age += deltaMs;
      v.y += scroll * 0.62 * dt;
      if (v.age >= v.warnMs + v.activeMs || v.y < -100) {
        this.vents.splice(i, 1);
        continue;
      }
      if (v.age >= v.warnMs && !v.hit) {
        if (Math.abs(this.player.x - v.x) < 32 && this.player.y > v.y - 760 && this.player.y < v.y + 40) {
          v.hit = true;
          this.hitPlayer();
        }
      }
      const top = v.y - 760;
      if (v.age < v.warnMs) {
        const t = v.age / v.warnMs;
        const pulse = 0.5 + 0.5 * Math.sin(time * 0.028 + v.seed);
        // warning column
        e.fillStyle(0xff7a2a, 0.05 + 0.06 * t + 0.02 * pulse);
        e.fillRect(v.x - 27, top, 54, 760);
        e.fillStyle(0xffb347, 0.22 + 0.22 * t);
        e.fillRect(v.x - 6, top, 12, 760);
        e.lineStyle(2, 0xffb347, 0.35 + 0.35 * t);
        e.strokeRect(v.x - 27, top, 54, 760);
        // bubbling crack at base
        const rx = 30 + 10 * pulse + 8 * t;
        e.fillStyle(0xff7a2a, 0.3 + 0.3 * t);
        e.fillEllipse(v.x, v.y, rx * 2, rx * 0.8);
        e.lineStyle(3, 0xffd76a, 0.65 + 0.25 * pulse);
        e.strokeEllipse(v.x, v.y, rx * 2, rx * 0.8);
        for (let k = 0; k < 5; k++) {
          const bx = v.x + Math.sin(time * 0.006 + k * 2.1 + v.seed) * (rx * 0.65);
          const by = v.y - ((time * 0.03 + k * 37 + v.seed * 20) % 46);
          e.fillStyle(0xffd76a, 0.7);
          e.fillCircle(bx, by, 2.5 + (k % 2) * 1.5);
        }
      } else {
        const wt = (v.age - v.warnMs) / v.activeMs;
        const fade = 1 - wt * wt;
        const grow = Math.min(1, wt * 6);
        const w = 66 * grow;
        e.fillStyle(0xff4d1a, 0.28 * fade);
        e.fillRect(v.x - w * 0.62, top, w * 1.24, 760);
        e.fillStyle(0xff8a2a, 0.65 * fade);
        e.fillRect(v.x - w * 0.38, top, w * 0.76, 760);
        e.fillStyle(0xffd76a, 0.85 * fade);
        e.fillRect(v.x - w * 0.2, top, w * 0.4, 760);
        e.fillStyle(0xfff6d8, 0.95 * fade);
        e.fillRect(v.x - w * 0.08, top, w * 0.16, 760);
        e.fillStyle(0xffd76a, 0.8 * fade);
        e.fillEllipse(v.x, v.y, w * 1.6, w * 0.65);
        e.fillStyle(0xfff3c4, 0.9 * fade);
        e.fillEllipse(v.x, v.y, w * 0.7, w * 0.3);
      }
    }

    for (let i = this.cracks.length - 1; i >= 0; i--) {
      const c = this.cracks[i];
      c.age += deltaMs;
      c.y += scroll * 0.55 * dt;
      if (c.age >= c.warnMs) {
        if (!c.done) {
          c.done = true;
          this.fx.iceShatter(c.x, c.y);
          this.audio.playSfx('iceCrack');
          this.spawnEnemy('submarine', c.x, clamp(c.y, 180, 640), { fromIce: true });
        }
        this.cracks.splice(i, 1);
        continue;
      }
      const t = c.age / c.warnMs;
      const pulse = 0.5 + 0.5 * Math.sin(time * 0.03 + c.seed);
      const rad = 18 + 38 * t;
      e.lineStyle(3, 0xaef2ff, 0.5 + 0.4 * pulse);
      e.strokeEllipse(c.x, c.y, rad * 2, rad * 1.3);
      e.lineStyle(2.4, 0x86d8f5, 0.75 + 0.2 * pulse);
      for (let k = 0; k < 5; k++) {
        const a = k * 1.26 + c.seed;
        e.beginPath();
        e.moveTo(c.x, c.y);
        e.lineTo(c.x + Math.cos(a) * rad * 0.55, c.y + Math.sin(a) * rad * 0.4);
        e.lineTo(c.x + Math.cos(a + 0.25) * rad, c.y + Math.sin(a + 0.25) * rad * 0.7);
        e.lineTo(c.x + Math.cos(a - 0.3) * rad * 1.1, c.y + Math.sin(a - 0.3) * rad * 0.78);
        e.strokePath();
      }
      e.fillStyle(0xe6fbff, 0.35 + 0.4 * t);
      e.fillCircle(c.x, c.y, 4 + 4 * pulse);
    }

    // --- energy rings (positive pickups) ---
    for (let i = this.energyRings.length - 1; i >= 0; i--) {
      const r = this.energyRings[i];
      if (!r.sprite.scene) {
        this.energyRings.splice(i, 1);
        continue;
      }
      if (r.done) continue;
      r.sprite.y += scroll * 0.95 * dt;
      r.sprite.rotation += dt * 1.2;
      const sc = 1.12 + Math.sin(time * 0.008 + r.seed) * 0.06;
      r.sprite.setScale(sc);
      const dist = Phaser.Math.Distance.Between(r.sprite.x, r.sprite.y, this.player.x, this.player.y);
      if (dist < 52 && !this.player.dead) {
        r.done = true;
        const gotBomb = this.player.energyBoost(time);
        this.fx.pulseRing(this.player.x, this.player.y, 0x4ff3ff, 0.2, 2.2, 520, 0.9);
        this.fx.pulseRing(r.sprite.x, r.sprite.y, 0xa78bfa, 0.3, 1.8, 450, 0.8);
        this.fx.popupText(this.player.x, this.player.y - 56, t('game.energyOverloadPopup'), '#7ef5ff', 20);
        if (gotBomb) this.fx.popupText(this.player.x, this.player.y - 82, t('game.bombPlusOnePopup'), '#ffe27a', 17);
        this.audio.playSfx('energy');
        this.addScore(300, { useCombo: false, source: 'energyRing' });
        this.events.emit(EVENTS.TOAST, {
          text: t('game.energyRingToast', { bomb: gotBomb ? t('game.bombPlusOneSuffix') : '' }),
          color: '#7ef5ff',
        });
        const sprite = r.sprite;
        this.tweens.add({
          targets: sprite,
          scale: 2.1,
          alpha: 0,
          duration: 260,
          ease: 'Cubic.easeOut',
          onComplete: () => sprite.destroy(),
        });
        this.energyRings.splice(i, 1);
        continue;
      }
      if (r.sprite.y > GAME_HEIGHT + 90) {
        r.sprite.destroy();
        this.energyRings.splice(i, 1);
      }
    }
  }

  private drawEnemyHpBars(): void {
    const g = this.hpGraphics;
    g.clear();
    const list = this.enemies.getChildren();
    for (let i = 0; i < list.length; i++) {
      const e = list[i] as Enemy;
      if (!e.active || e.dying || e.hp >= e.maxHp) continue;
      if (e.y < 10 || e.y > GAME_HEIGHT - 20) continue;
      const w = e.isAir ? (e.width > 54 ? 38 : 26) : (e.width > 60 ? 40 : 28);
      const x = e.x - w / 2;
      const y = e.y - e.height / 2 - 8;
      const ratio = clamp(e.hp / e.maxHp, 0, 1);
      // sleek hairline bar: soft dark underline + thin colored fill (no boxy plate)
      g.fillStyle(0x040814, 0.42);
      g.fillRoundedRect(x - 1.5, y + 1.5, w + 3, 3, 1.5);
      g.fillStyle(ratio > 0.5 ? 0x5cff9d : ratio > 0.25 ? 0xffc857 : 0xff5a5a, 0.92);
      g.fillRoundedRect(x, y, Math.max(2, w * ratio), 2.4, 1.2);
    }
  }

  /**
   * Rough current DPS estimate (weapon + awakening + perks + missiles + support
   * fleet) for dynamic boss timing AND the V3 playerPower index (÷ BASELINE_DPS).
   */
  estimatePlayerDps(includeTemporary = true): number {
    const overdrive = includeTemporary && this.player.overdriveActive(this.time.now);
    const boosted = includeTemporary && this.player.powerBoosted;
    const w = this.player.weapon;
    const lv = clamp(overdrive ? 6 : this.player.weaponLevel, 1, 6);
    const spec = w.levels[lv - 1];
    const fx = this.perks.effects;
    let dmg = spec.damage;
    if (spec.beams) dmg = spec.beams.reduce((s, b) => s + b.damage, 0);
    else dmg *= (spec.count + (this.player.awakenTier >= 2 ? 1 : 0) + fx.sideShots * 0.65);
    // V3: crit + chain-arc expected value folded into the power index.
    const critEv = 1 + fx.critChance * Math.max(0, fx.critMult - 1);
    const chainEv = 1 + fx.chainArcChance * Math.min(2, fx.chainArcMult * 2);
    const interval = (w.interval / 1000) * fx.fireIntervalMult * (1 - 0.06 * this.player.awakenTier)
      * (overdrive ? 0.7 : 1) * (boosted ? 0.8 : 1);
    let dps = (dmg * fx.weaponDamageMult * (1 + 0.12 * this.player.awakenTier) * critEv * chainEv)
      / Math.max(0.05, interval);

    // perks.ts: missileCooldownMult < 1.0 = shorter cooldown, so divide by it.
    const missileCd = Math.max(0.25, fx.missileCooldownMult);
    if (this.player.weaponLevel >= 3 || overdrive) {
      const missileCount = overdrive ? 3 : this.player.weaponLevel >= 5 ? 3 : 2;
      dps += (2.3 * missileCount * (overdrive ? 1.25 : 1) / (0.72 * missileCd)) * 0.9;
    }
    if (this.player.missilePodLevel > 0) {
      dps += this.player.missilePodLevel * 1.5 / (0.72 * missileCd);
    }
    if (includeTemporary) {
      dps += this.supportSystem?.estimateSupportDps(lv) ?? 0;
    }
    return Math.max(1, dps);
  }

  /** Dynamic expected kill time for Boss / Mini-Boss from actual maxHp and current player DPS. */
  expectedBossMsFor(maxHp: number): number {
    if (maxHp <= 0) return 42000;
    const dps = this.estimatePlayerDps();
    // Armored parts reduce core damage to ~45-50% while alive; assume ~65% effective DPS.
    // v3.4: the artillery phase shield (segments × frac) soaks extra damage before the
    // hull, and the tier-scaled HP already lives in maxHp — include the shield so the
    // TTK closed loop never reads the boosted Boss as "too meaty" and over-corrects.
    const art = aiDirector.artillery;
    const shieldSeals = art.bossShieldSegments > 0 ? art.bossShieldSegments * art.bossShieldFrac : 0;
    const ms = (maxHp * (1 + shieldSeals)) / (dps * 0.65) * 1000;
    return clamp(ms, 12000, 360000);
  }

  private tickBounties(delta: number, _time: number): void {
    const g = this.bountyGfx;
    if (g) g.clear();
    const children = this.bountyGroup.getChildren();
    for (let i = 0; i < children.length; i++) {
      const ship = children[i] as BountyShip;
      if (!ship.active) continue;
      if (!ship.tick(delta)) continue;
      // Escape countdown bar above the ship
      const w = 64;
      const x = clamp(ship.x - w / 2, 8, GAME_WIDTH - w - 8);
      const y = ship.y - 48;
      const frac = clamp(ship.escapeMs / Math.max(1, ship.maxEscapeMs), 0, 1);
      if (g) {
        g.fillStyle(0x050814, 0.84);
        g.fillRoundedRect(x - 2, y - 2, w + 4, 13, 4);
        g.fillStyle(ship.kind === 'gold' ? 0xffd76a : 0xa78bfa, 0.95);
        g.fillRect(x, y, w * frac, 4);
        g.lineStyle(1, 0xffffff, 0.4);
        g.strokeRoundedRect(x - 2, y - 2, w + 4, 13, 4);
        g.fillStyle(0xffe9ec, 0.92);
        g.fillCircle(x + 4, y + 6, 1.8);
        g.fillStyle(ship.kind === 'gold' ? 0xffd76a : 0xc4b5fd, 0.95);
        g.fillRect(x + 8, y + 5.2, Math.max(2, (w - 12) * frac), 2);
      }
    }
    // Chain-arc lightning is rendered by weaponVisuals.lightning (jagged
    // segmented curves + forks); gs.arcs remains the canonical arc data.
  }

  update(time: number, delta: number): void {
    if (!this.run || !this.player) return;
    const dt = Math.min(0.05, delta / 1000);

    if (this.run.gameOver) {
      const drift = (this.stageCfg?.theme.baseScrollSpeed ?? 120) * 0.3 * dt;
      this.bg.update(drift, dt);
      this.weather.update(time, delta);
      this.environmentDirector.reset();
      this.shadows.sync(time);
      this.beamGraphics.clear();
      this.tickBounties(delta, time);
      this.weaponVisuals.update(time, delta);
      this.lightRig.update(time, delta);
      this.postFx.update(time);
      this.ribbons.update(time);
      return;
    }

    this.run.timeMs += delta;
    this.run.stageElapsedMs += delta;
    // v3.4: smoothed player velocity for Boss predictive lead-aim (px/s).
    {
      const pdt = Math.max(1, delta) / 1000;
      const instVx = clamp((this.player.x - this.lastPlayerSampleX) / pdt, -900, 900);
      const instVy = clamp((this.player.y - this.lastPlayerSampleY) / pdt, -900, 900);
      const k = Math.min(1, pdt * 12);
      this.playerVx += (instVx - this.playerVx) * k;
      this.playerVy += (instVy - this.playerVy) * k;
      this.lastPlayerSampleX = this.player.x;
      this.lastPlayerSampleY = this.player.y;
    }
    if (this.run.combo > 0) {
      this.run.comboTimer -= delta;
      if (this.run.comboTimer <= 0) this.run.combo = 0;
    }

    // ---- scroll speed & background ----
    const base = this.stageCfg.theme.baseScrollSpeed * this.scrollMul();
    let speed = base;
    const bossOnScreen = this.bossSpawned && (this.boss.state === 'enter' || this.boss.state === 'active' || this.boss.state === 'dying');
    const miniOnScreen = this.miniBoss.isAlive;
    if (this.stageClearActive) speed = base * 2.05;
    else if (bossOnScreen) speed = base * 0.4;
    else if (miniOnScreen) speed = base * 0.72;
    this.currentScrollSpeedValue = speed;
    const scrollDelta = speed * dt;

    // ---- V3 empty-screen telemetry (fast-forward + stomp detection) ----
    if (this.activeEnemyCount() < 2 && !this.stageClearActive && !this.isBossEncounterActive()) {
      this.emptyScreenMs += delta;
    } else {
      this.emptyScreenMs = 0;
    }
    // V3: OVERDRIVE rising edge primes the REWARD_WAVE celebration.
    const odActive = this.player.overdriveActive(time);
    if (odActive && !this.prevOverdriveActive) aiDirector.noteOverdriveBurst();
    this.prevOverdriveActive = odActive;

    this.bg.update(scrollDelta, dt);
    this.fx.update(scrollDelta);
    this.weather.update(time, delta);
    this.environmentDirector.setBudget(this.weaponVisuals.budget);
    this.environmentDirector.update(this.run.stageElapsedMs, scrollDelta, delta);
    this.weaponVisuals.update(time, delta);
    this.director.update(scrollDelta, delta);

    // ---- V2 #7 blitz squad overlay + deadline ----
    this.drawBlitzWarnings(time);
    if (this.blitzSquad && time >= this.blitzSquad.deadline) {
      this.blitzSquad.rewardPending = false;
      this.blitzSquad = null;
    }

    // ---- act phase transitions → AI Director pressure + player feedback ----
    const dPhase = this.director.phase;
    if (dPhase !== this.lastDirectorPhase) {
      const prev = this.lastDirectorPhase;
      this.lastDirectorPhase = dPhase;
      aiDirector.setActContext(this.run.actNumber, this.run.overtimeLevel, dPhase === 'elite' || dPhase === 'miniboss');
      if (dPhase === 'melee' && prev === 'scout') {
        this.events.emit(EVENTS.TOAST, { text: t('game.actMelee', { act: this.run.actNumber }), color: '#8fe8ff' });
      } else if (dPhase === 'elite' && prev !== 'miniboss') {
        this.events.emit(EVENTS.TOAST, { text: t('game.actElite', { act: this.run.actNumber }), color: '#ffb347' });
      }
    }

    // Act atmosphere evolves smoothly with act count (color temp / darkening / fog / alert red).
    this.atmoTimer -= delta;
    if (this.atmoTimer <= 0) {
      this.atmoTimer = 200;
      this.updateActAtmosphere();
    }

    // ---- auto shield module perk ----
    const autoCd = this.perks.effects.autoShieldCooldownMs;
    if (autoCd > 0 && !this.player.dead) {
      this.autoShieldTimer += delta;
      if (this.autoShieldTimer >= autoCd) {
        this.autoShieldTimer = 0;
        if (this.player.shield < 2) {
          this.player.grantShield(this.time.now);
          this.fx.pulseRing(this.player.x, this.player.y, 0x4ff3ff, 0.2, 1.8, 420, 0.9);
          this.fx.popupText(this.player.x, this.player.y - 54, t('game.autoShieldPopup'), '#7ef5ff', 17);
          this.audio.playSfx('lootSustain');
          this.lastHudSig = '';
        }
      }
    }

    // ---- entities ----
    this.lootSystem.update(delta);
    const chrono = this.lootSystem.isChronoActive();
    const enemyDelta = chrono ? delta * 0.5 : delta;

    // ---- AI tactical autopilot (credit-charged battery pool) ----
    if (this.autopilotActive) {
      const manualNow = this.player.isManualInputDown();
      if (manualNow) {
        this.autopilotManualOverride = true;
        this.autopilotManualHoldMs = 0;
      } else if (this.autopilotManualOverride) {
        this.autopilotManualHoldMs += delta;
        if (this.autopilotManualHoldMs >= AUTOPILOT_MANUAL_RESUME_MS) {
          this.autopilotManualOverride = false;
          this.autopilotManualHoldMs = 0;
        }
      }
      // Drain 1000ms/s only while the AI is actually holding control; manual takeover pauses drain.
      if (!this.autopilotManualOverride) {
        aiDirector.aiBatteryMs = Math.max(0, aiDirector.aiBatteryMs - delta);
      }
      const out = this.tacticalPilot.compute(this, this.player.x, this.player.y, 'autopilot', dt);
      this.player.autopilotControl = !this.autopilotManualOverride;
      this.player.autopilotVx = out.vx;
      this.player.autopilotVy = out.vy;
      this.drawAutopilotOverlay(out, time);
      const boss = this.boss;
      if (boss.active && boss.state === 'active' && boss.isAlive && boss.maxHp > 0 && boss.hp / boss.maxHp <= 0.10) {
        this.endAutopilot('bossLow', 900);
      } else if (!this.autopilotManualOverride && aiDirector.aiBatteryMs <= 0) {
        // Battery depleted → auto disengage with 0.85s invincibility buffer.
        this.endAutopilot('depleted', 850);
      }
    } else {
      this.player.autopilotControl = false;
      if (this.autopilotGfxDirty) this.clearAutopilotGfx();
    }
    // v2.0 rank rolling window: frozen while autopilot holds control (paused = update not called).
    if (!this.autopilotActive || this.autopilotManualOverride) aiDirector.advanceScoreWindow(delta);

    this.player.tick(time, delta);
    this.stageVisuals.update(time, delta);
    this.updateLockOnSystem(time, delta);
    this.updateBossHarass(time, delta);
    this.playerBullets.forEachActive((b) => b.tick(time, delta));
    this.enemyBullets.forEachActive((b) => b.tick(time, enemyDelta));

    const enemies = this.enemies.getChildren();
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i] as Enemy;
      if (e.active) e.tick(time, enemyDelta);
    }
    this.boss.tick(time, enemyDelta);
    this.miniBoss.tick(time, enemyDelta);
    this.tickBounties(delta, time);
    this.pickups.forEachActive((p) => p.tick(time, delta));
    this.supportSystem.update(time, delta);

    // ---- V3 reward waves (OVERDRIVE/copilot celebration + dominating bounty) ----
    const rewardReq = aiDirector.consumeRewardWaveRequest();
    if (rewardReq && !this.run.gameOver && !this.stageClearActive && !this.isBossEncounterActive()
        && this.run.mode !== 'bossRush') {
      if (rewardReq === 'bounty') {
        this.spawnBounty(Math.random() < 0.45 ? 'obsidian' : 'gold');
        aiDirector.logDecision('[碾压反制：赏金精英运输机切入战场]');
      } else {
        this.director.spawnHeavyEscortWave();
        this.spawnBounty('gold');
        aiDirector.logDecision('[REWARD_WAVE：高价值重甲赏金编队空投]');
      }
    }

    const mbActive = this.miniBoss.isAlive && this.miniBoss.state === 'active';
    const bActive = this.boss.state === 'active' && this.boss.isAlive;
    const teleMaxHp = bActive ? this.boss.maxHp : mbActive ? this.miniBoss.maxHp : 0;
    const teleHpRatio = bActive && this.boss.maxHp > 0
      ? this.boss.hp / this.boss.maxHp
      : mbActive && this.miniBoss.maxHp > 0
        ? this.miniBoss.hp / this.miniBoss.maxHp
        : 1;
    const expectedBossMs = this.expectedBossMsFor(teleMaxHp);
    aiDirector.syncTelemetry(
      time,
      this.run.lives,
      this.player.bombs,
      this.player.bombCharge,
      this.player.weaponLevel,
      this.player.weaponType,
      this.player.powerBoosted,
      this.run.combo,
      this.run.comboTimer > 0,
      bActive || mbActive,
      teleHpRatio,
      bActive ? this.run.timeMs - this.bossStartMs : mbActive ? this.run.timeMs - this.miniBossStartMs : 0,
      expectedBossMs,
      this.autopilotActive,
      this.supportSystem.copilotActive,
      // V3 closed-loop world snapshot
      this.estimatePlayerDps(true) / BASELINE_DPS,
      this.activeEnemyCount(),
      this.emptyScreenMs,
      this.player.x,
      this.player.y,
      this.enemyBullets.countActive(),
      this.estimatePlayerDps(false) / BASELINE_DPS,
    );
    this.shadows.sync(time);
    this.handleGraze();
    this.updateBeamsAndEnvironment(time, delta);
    this.gimmicks.update(time, delta, scrollDelta);
    this.drawEnemyHpBars();
    // ---- flagship VFX pipeline: ribbons -> pooled lights -> camera post FX ----
    this.ribbons.update(time);
    this.lightRig.update(time, delta);
    this.postFx.update(time);
    // v2.0 live rank transition feedback (S/SS glow + golden medal burst).
    if (aiDirector.scoreRank !== this.lastScoreRank) this.onScoreRankChanged();
    this.emitHud();
  }

  /* ================================================================ */
  /*  HUD sync                                                        */
  /* ================================================================ */

  forceHudRefresh(): void {
    if (!this.run || !this.player) return;
    this.lastHudSig = '';
    this.emitHud(true);
  }

  getHudState(): HudState {
    const theme = this.stageCfg.theme;
    const b = this.boss;
    const bossOn = this.bossSpawned && !!b.config && (b.state === 'enter' || b.state === 'active' || b.state === 'dying');
    const bossState =
      bossOn && b.config
        ? {
            name: b.config.name,
            title: b.config.title,
            hp: Math.max(0, b.hp),
            maxHp: b.maxHp,
            phase: b.phaseIndex + 1,
            phases: b.phases.length,
            phaseName: b.phase?.name ?? '',
          }
        : null;
    const mb = this.miniBoss;
    const miniOn = !!mb && mb.active && !!mb.def && (mb.state === 'enter' || mb.state === 'active' || mb.state === 'dying');
    const miniState =
      miniOn && mb.def
        ? {
            name: mb.def.name,
            title: mb.def.title,
            hp: Math.max(0, mb.hp),
            maxHp: mb.maxHp,
            phase: mb.phaseIndex + 1,
            phases: 2,
            phaseName: mb.phaseIndex === 1 ? t('game.miniPhaseEnrage') : t('game.miniPhaseArmor'),
            partsAlive: mb.alivePartCount,
            partsTotal: mb.totalPartCount,
            isMini: true,
          }
        : null;

    let label = '';
    let progress = 0;
    const orderLen = this.run.order.length || 15;
    if (this.run.mode === 'bossRush') {
      label = `BOSS RUSH · ${this.run.orderPos + 1} / ${this.run.order.length}`;
      const bossFrac = bossOn && b.maxHp > 0 ? 1 - clamp(b.hp / b.maxHp, 0, 1) : 0;
      progress = clamp((this.run.orderPos + (bossOn ? bossFrac : 0)) / orderLen, 0, 1);
    } else if (this.run.mode === 'endless') {
      label = t('game.endlessTitle', { loop: this.run.loop });
      progress = bossOn ? 1 : clamp(this.director.progress, 0, 1);
    } else {
      label = `STAGE ${theme.stageNumber} / 15`;
      progress = bossOn ? 1 : clamp(this.director.progress, 0, 1);
    }

    const ot = this.run.overtimeLevel;
    const isOvertimeAct = this.run.actNumber > this.run.guaranteedActs;
    const evoTag = aiDirector.evoLevel > 0 ? ` · ${aiDirector.evoLabel}` : '';
    const actLabel = this.run.mode === 'bossRush'
      ? `BOSS RUSH${evoTag}`
      : isOvertimeAct ? `OT-${Math.max(1, ot)}${evoTag}` : `ACT ${this.run.actNumber} / ${this.run.guaranteedActs}${evoTag}`;
    // v2.0 tactical battery snapshot
    const batteryMs = Math.max(0, aiDirector.aiBatteryMs);
    const batteryMaxMs = Math.max(1000, aiDirector.maxBatteryMs);
    const batteryActive = this.autopilotActive;
    const batteryManual = this.autopilotActive && this.autopilotManualOverride;
    const batteryState: BatteryHudState = batteryActive
      ? (batteryManual ? 'manual' : 'active')
      : batteryMs >= 1000 ? 'ready' : 'insufficient';

    return {
      mode: this.run.mode,
      score: this.run.score,
      combo: this.run.combo,
      multiplier: this.comboMultiplier(),
      graze: this.run.graze,
      lives: this.run.lives,
      bombs: this.player.bombs,
      weaponType: this.player.weaponType,
      weaponLevel: this.player.weaponLevel,
      bombCharge: this.player.bombCharge,
      powerBoost: this.player.powerBoosted,
      stageLabel: label,
      stageName: theme.name,
      stageSubtitle: theme.subtitle,
      progress,
      boss: bossState,
      miniBoss: miniState,
      act: {
        number: this.run.actNumber,
        guaranteedActs: this.run.guaranteedActs,
        label: actLabel,
        isOvertime: ot > 0,
        overtimeLevel: ot,
        overtimeMult: overtimeScoreMult(ot),
        phase: this.director.phase,
        phaseLabel: this.director.phaseLabel,
        phaseProgress: this.director.phaseProgress,
        actProgress: this.director.actProgress,
        actTimeMs: this.director.actTimeMs,
        stageElapsedMs: this.run.stageElapsedMs,
        guaranteedMs: this.run.guaranteedActs * ACT_DURATION_MS,
        durationLabel: `${this.run.guaranteedActs * 3}:00+`,
        waiting: this.modalOpen,
      },
      perks: {
        count: this.perks.distinctCount,
        stacks: this.perks.totalStacks,
      },
      awaken: {
        tier: this.player.awakenTier,
        charge: this.player.awakenCharge,
        need: this.player.awakenNeed,
        label: this.player.awakenLabel,
      },
      loop: this.run.loop,
      modifier: this.run.modifier?.name ?? '',
      secretUnlocked: this.run.secretUnlocked,
      exDoubled: this.run.exDoubled,
      timeMs: this.run.timeMs,
      speedBoost: this.stageClearActive,
      aiPhase: aiDirector.currentPhase,
      aiGen: aiDirector.profile.generation,
      loot: {
        shield: this.player.shield,
        overdriveSec: Math.max(0, (this.player.overdriveUntil - this.time.now) / 1000),
        wingmanSec: this.supportSystem.wingmanRemainingSec,
        magnetSec: Math.max(0, (this.lootSystem.magnetUntil - this.time.now) / 1000),
        chronoSec: Math.max(0, (this.lootSystem.chronoUntil - this.time.now) / 1000),
        lifeShards: this.lootSystem.lifeShards,
        medalChain: this.lootSystem.medalChain,
        medalValue: MEDAL_VALUES[Math.min(4, this.lootSystem.medalChain)],
        missilePodLevel: this.player.missilePodLevel,
        copilotSec: this.supportSystem.copilotRemainingSec,
        copilotMaxSec: this.supportSystem.copilotMaxSec,
        autopilotSlot: batteryMs >= 1000,
        autopilotActive: batteryActive,
        autopilotSec: batteryMs / 1000,
        autopilotMaxSec: batteryMaxMs / 1000,
        autopilotManual: batteryManual,
        autopilotQuotaLeft: aiDirector.autopilotQuotaLeft,
        autopilotQuotaTotal: aiDirector.autopilotQuotaTotal,
        batteryMs,
        batteryMaxMs,
        batteryChargeStep: aiDirector.batteryChargeStep,
        batteryChargeProgress: aiDirector.batteryChargeProgress,
        batteryChargeFraction: aiDirector.batteryChargeFraction,
        batteryState,
      },
      scoreRewards: {
        rank: aiDirector.scoreRank,
        normPerMin: aiDirector.normScorePerMin,
        reqPoints: aiDirector.reqPoints,
        reqRemainder: aiDirector.reqRemainder,
        hoardPct: aiDirector.hoardBonusPct,
        milestoneIndex: aiDirector.milestoneIndex,
        milestoneProgress: aiDirector.milestoneProgress,
        milestoneNext: aiDirector.nextMilestoneThreshold(),
        batteryChargeFraction: aiDirector.batteryChargeFraction,
      },
    };
  }

  private emitHud(force = false): void {
    const state = this.getHudState();
    const sig = `${state.score}|${state.combo}|${state.multiplier}|${state.graze}|${state.lives}|${state.bombs}|${state.weaponType}${state.weaponLevel}:${state.awaken.tier}:${state.awaken.charge}|${Math.round(state.bombCharge)}|${state.powerBoost ? 1 : 0}|${state.progress.toFixed(3)}|${state.boss ? `${Math.round(state.boss.hp)}/${state.boss.phase}` : 'n'}|${state.miniBoss ? `${Math.round(state.miniBoss.hp)}/${state.miniBoss.partsAlive}` : 'n'}|${state.secretUnlocked ? 1 : 0}|${state.exDoubled ? 1 : 0}|${state.stageLabel}|${state.modifier}|${Math.floor(state.timeMs / 1000)}|${state.speedBoost ? 1 : 0}|${state.aiPhase}|${state.act.label}|${state.act.phase}|${Math.round(state.act.phaseProgress * 200)}|${Math.floor(state.act.stageElapsedMs / 1000)}|${state.perks.count}/${state.perks.stacks}|${state.act.waiting ? 1 : 0}|${state.loot.shield}|${state.loot.lifeShards}|${state.loot.medalChain}|${state.loot.missilePodLevel}|${Math.ceil(state.loot.overdriveSec)}|${Math.ceil(state.loot.wingmanSec)}|${Math.ceil(state.loot.magnetSec)}|${Math.ceil(state.loot.chronoSec)}|${Math.ceil(state.loot.copilotSec)}|${state.loot.autopilotSlot ? 1 : 0}${state.loot.autopilotActive ? 1 : 0}${state.loot.autopilotManual ? 1 : 0}|${Math.ceil(state.loot.autopilotSec)}|${state.loot.autopilotQuotaLeft}|${state.scoreRewards.rank}|${Math.round(state.scoreRewards.normPerMin / 100)}|${state.scoreRewards.reqPoints}|${state.scoreRewards.milestoneIndex}|${Math.round(state.scoreRewards.milestoneProgress / 100)}|${state.loot.batteryState}|${Math.round(state.loot.batteryMs / 100)}|${Math.round(state.loot.batteryChargeFraction * 100)}|${state.loot.autopilotQuotaLeft}`;
    if (!force && sig === this.lastHudSig) return;
    this.lastHudSig = sig;
    this.events.emit(EVENTS.HUD_UPDATE, state);
  }

  /* ================================================================ */
  /*  Pause on blur & cleanup                                         */
  /* ================================================================ */

  private autoPause(): void {
    if (!this.scene || !this.scene.isActive() || !this.run) return;
    if (this.run.gameOver || this.run.finished) return;
    this.events.emit(EVENTS.AUTO_PAUSE, { auto: true });
    this.scene.pause();
  }

  private handleBlur = (): void => {
    this.autoPause();
  };

  private handleVisibilityChange = (): void => {
    if (document.hidden) this.autoPause();
  };

  /** Keep background layers / full-screen alerts stretched to the dynamic view (#2). */
  private onViewResize = (): void => {
    this.bg?.syncViewSize();
    this.weather?.setStage(this.stageCfg.theme);
    if (this.hitAlertRect?.scene) {
      this.hitAlertRect.setSize(GAME_WIDTH, GAME_HEIGHT);
      this.hitAlertRect.setPosition(GAME_WIDTH / 2, GAME_HEIGHT / 2);
      this.hitAlertRect.updateDisplayOrigin();
    }
    if (this.hitAlertFrame?.scene) {
      this.hitAlertFrame.clear();
      for (let i = 0; i < 9; i++) {
        const inset = i * 9;
        this.hitAlertFrame.lineStyle(9, 0xff2a45, 0.55 * (1 - i / 9));
        this.hitAlertFrame.strokeRect(inset + 4, inset + 4, GAME_WIDTH - (inset + 4) * 2, GAME_HEIGHT - (inset + 4) * 2);
      }
    }
  };

  /* ================================================================ */
  /*  Flagship rendering: HD hot-plug, quality switching, diagnostics  */
  /* ================================================================ */

  /** Re-skins live entities + background when an HD batch finishes loading. */
  private onHdReady(payload: HdReadyPayload): void {
    if (!payload || !this.scene?.isActive()) return;
    const keys = payload.keys ?? [];
    const wants = (k: string) => keys.indexOf(k) >= 0;
    try {
      if (payload.kind === 'terrain') {
        if (!payload.stageId || payload.stageId === this.stageCfg?.theme.id) this.bg?.refreshHd();
        return;
      }
      if (wants('player') && this.player) HdAssetLoader.applyTexture(this.player, 'player');
      const list = this.enemies?.getChildren() ?? [];
      for (let i = 0; i < list.length; i++) {
        const e = list[i] as Enemy;
        if (e.active && e.stats && wants(e.stats.texture)) HdAssetLoader.applyTexture(e, e.stats.texture);
      }
      if (this.boss?.config && wants(this.boss.config.texture)) {
        HdAssetLoader.applyTexture(this.boss, this.boss.config.texture);
      }
      if (this.miniBoss?.def && wants(this.miniBoss.def.texture)) {
        HdAssetLoader.applyTexture(this.miniBoss, this.miniBoss.def.texture);
      }
      if (wants('boss_part')) {
        const parts = this.boss?.partGroup?.getChildren() ?? [];
        for (let i = 0; i < parts.length; i++) {
          const p = parts[i] as Phaser.GameObjects.Image;
          if (p.active) HdAssetLoader.applyTexture(p, 'boss_part');
        }
      }
      // HD fx_atlas frames never touch UI/bullets; the terrain refresh is cheap
      // and also covers any stage textures registered under core groups.
      if (payload.kind === 'atlas') this.bg?.refreshHd();
    } catch {
      /* HD skinning is strictly best-effort */
    }
  }

  /** Lightning strike from WeatherSystem: flash the feature light cold-white. */
  private onLightning(x: number): void {
    this.lightRig?.flashLightning(typeof x === 'number' ? x : GAME_WIDTH / 2);
  }

  /**
   * Applies the current quality tier at runtime (title screen selection is
   * picked up on the next GameScene start; the pause menu calls this live).
   */
  applyQualitySettings(): void {
    const prof = quality.profile;
    audio.setReverbEnabled(prof.reverb);
    this.lightRig?.applyTier();
    this.bg?.refreshTier();
    this.weaponVisuals?.refreshTier();
    this.postFx?.refreshTier();
    this.player?.refreshQualityFx();
    this.boss?.refreshQualityFx();
    this.miniBoss?.refreshQualityFx();
    // Active glowing environments need their filters re-validated immediately.
    this.lastHudSig = '';
    this.emitHud(true);
  }

  /** Snapshot used by QA harnesses (`window.__kbVfx()`). */
  vfxDebugState(): unknown {
    let renderer = 'unknown';
    try {
      renderer = this.game.renderer.type === Phaser.WEBGL ? 'webgl' : 'canvas';
    } catch {
      /* ignore */
    }
    // Normal-map wiring report: Phaser samples Texture#dataSource for relief.
    const normalMaps = { player: false, boss: false, terrain: false };
    try {
      const hasNm = (key: string) => {
        const tex = this.textures.get(key);
        return !!tex && Array.isArray(tex.dataSource) && tex.dataSource.length > 0 && !!tex.dataSource[0];
      };
      normalMaps.player = hasNm('player');
      const bossTex = this.stageCfg?.boss?.texture;
      normalMaps.boss = !!bossTex && hasNm(bossTex);
      const keys = STAGE_SCROLL_KEYS[this.stageCfg?.theme.id ?? ''];
      normalMaps.terrain = !!keys && keys.every((k) => hasNm(k));
    } catch {
      /* report stays false */
    }
    return {
      scene: 'GameScene',
      stageId: this.stageCfg?.theme.id ?? '',
      renderer,
      tier: quality.tier,
      normalMaps,
      lights: this.lightRig?.debugState() ?? null,
      postFx: this.postFx?.debugState() ?? null,
      ribbons: {
        enabled: this.ribbons?.enabled ?? false,
        active: this.ribbons?.activeCount ?? 0,
      },
      bgGrade: this.bg?.gradeActive() ?? false,
      bgLitLayers: this.bg?.litLayerCount() ?? 0,
      mapLayers: this.bg?.layerRoles() ?? {},
      mapEvents: this.environmentDirector?.debugState() ?? null,
      // v1.9: EVO 敌军同步进化 + LOCK_ON 反挂机状态（F9 / QA 可见）
      evo: {
        level: aiDirector.evoLevel,
        label: aiDirector.evoLabel,
        progress: Number(aiDirector.evoProgress.toFixed(3)),
        hpMult: Number(aiDirector.evoHpMult.toFixed(3)),
        eliteShieldChance: Number(aiDirector.evoEliteShieldChance.toFixed(3)),
        rushMult: Number(aiDirector.evoRushMult.toFixed(3)),
        tierBonus: Number(aiDirector.evoTierBonus.toFixed(3)),
        lastCounter: aiDirector.lastEvoCounterLabel,
      },
      lockOn: {
        active: aiDirector.lockOnActive,
        triggers: aiDirector.lockOnTriggerCount,
        scatterDeg: aiDirector.effectiveAimScatterDeg(),
      },
      weaponVisuals: this.weaponVisuals?.debugState() ?? null,
      bossDamage: this.boss?.damageState() ?? null,
      bossDeath: this.bossDeathDirector?.debugState() ?? null,
      hd: HdAssetLoader.status(),
      audio: audio.debugState(),
    };
  }

  private handleShutdown(): void {
    this.game.events.off(Phaser.Core.Events.BLUR, this.handleBlur, this);
    this.game.events.off(VIEW_RESIZE_EVENT, this.onViewResize, this);
    this.game.events.off(HD_READY_EVENT, this.onHdReady, this);
    this.events.off('kb:fx-lightning', this.onLightning, this);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    this.input.keyboard?.off('keydown-E', this.onAutopilotKey, this);
    this.stopAutopilotForStageChange();
    this.environmentDirector?.destroy();
    this.gimmicks?.destroy();
    this.stageVisuals?.destroy();
    this.weaponVisuals?.destroy();
    this.clearBounties(false);
    this.clearBlitzState();
    if (this.autopilotGfx?.scene) this.autopilotGfx.destroy();
    if (this.bountyGfx?.scene) this.bountyGfx.destroy();
    if (this.arcGfx?.scene) this.arcGfx.destroy();
    if (this.blitzGfx?.scene) this.blitzGfx.destroy();
    this.bossTimeline?.stop();
    this.bossTimeline = null;
    this.clearBossDeathTimers();
    this.clearHazardsState();
    this.arcs = [];
    aiDirector.endRun();
    this.lootSystem?.destroy();
    this.supportSystem?.destroy();
    this.fx?.destroy();
    this.weather?.destroy();
    this.ribbons?.destroy();
    this.postFx?.destroy();
    this.lightRig?.destroy();
    this.bg?.destroy();
    this.shadows?.destroy();
    if (this.physics?.world) this.physics.world.timeScale = 1;
    if (this.time) this.time.timeScale = 1;
    if (this.tweens) this.tweens.timeScale = 1;
  }
}
