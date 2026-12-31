import { AUTOPILOT_QUOTA, GAME_HEIGHT, GAME_WIDTH, clamp } from '../constants';

export type DifficultyMode = 'easy' | 'normal' | 'hard';
export type FlowPhase = 'BUILD_UP' | 'PEAK' | 'RELAX' | 'RESCUE';
export type WeaponType = 'red' | 'blue' | 'purple';
/**
 * V2: explicit per-act player difficulty stance collected after every mini-boss.
 * Persisted in DirectorProfile.playerPreferenceBias so the outer recursion learns
 * "player skill data + desired flow preference" together.
 */
export type DifficultyPreference = 'lower' | 'maintain' | 'raise';
export type EnemyShieldTarget = 'fortress' | 'elite' | 'blitz' | 'miniboss';
export type LootKind =
  | 'CRYSTAL_WEAPON'
  | 'MISSILE_POD'
  | 'OVERDRIVE'
  | 'SHIELD'
  | 'REPAIR_KIT'
  | 'LIFE_SHARD'
  | 'ONE_UP'
  | 'BOMB_CELL'
  | 'SUPPORT_WINGMAN'
  | 'SUPPORT_AIRSTRIKE'
  | 'SUPPORT_ORBITAL'
  | 'AI_COPILOT'
  | 'AI_AUTOPILOT'
  | 'MEDAL'
  | 'MAGNET'
  | 'CHRONO_CHIP';

export interface DifficultySpec {
  id: DifficultyMode;
  label: string;
  en: string;
  lives: number;
  bombs: number;
  /** Global adaptive intensity clamp for this difficulty. */
  clampMin: number;
  clampMax: number;
  baseAggression: number;
  rescueMaxPerStage: number;
  rescueCooldownMs: number;
  upgradePityMs: number;
  sustainPityMs: number;
  /** V3: enemyHpMult safety envelope for the TTK closed-loop controller. */
  hpClamp: [number, number];
  /** V3: bossHpMult safety envelope (power^0.68 linkage). */
  bossHpClamp: [number, number];
}

export const DIFFICULTY_SPECS: Record<DifficultyMode, DifficultySpec> = {
  easy: {
    id: 'easy', label: '游侠', en: 'EASY',
    lives: 5, bombs: 4, clampMin: 0.65, clampMax: 1.15,
    baseAggression: 0.86, rescueMaxPerStage: 3, rescueCooldownMs: 32000,
    upgradePityMs: 18000, sustainPityMs: 26000,
    hpClamp: [0.70, 4.5], bossHpClamp: [0.72, 3.0],
  },
  normal: {
    id: 'normal', label: '王牌', en: 'NORMAL',
    lives: 3, bombs: 3, clampMin: 0.80, clampMax: 1.45,
    baseAggression: 1.0, rescueMaxPerStage: 2, rescueCooldownMs: 48000,
    upgradePityMs: 24000, sustainPityMs: 36000,
    hpClamp: [0.85, 8.0], bossHpClamp: [0.82, 4.4],
  },
  hard: {
    id: 'hard', label: '噩梦', en: 'HARD',
    lives: 2, bombs: 2, clampMin: 1.05, clampMax: 1.90,
    baseAggression: 1.16, rescueMaxPerStage: 1, rescueCooldownMs: 70000,
    upgradePityMs: 30000, sustainPityMs: 48000,
    hpClamp: [1.0, 14.0], bossHpClamp: [0.95, 6.0],
  },
};

/** Live multipliers consumed by StageDirector, Enemy, Boss and bullet speed. */
export interface DirectorModifiers {
  spawnRateMult: number;
  bulletSpeedMult: number;
  fireRateMult: number;
  enemyHpMult: number;
  eliteChance: number;
  rewardMult: number;
  /**
   * V2 #5: AI-controlled persistence of player power-ups (OVERDRIVE / super packs
   * / copilot / shield TTL). Frustrated players get 1.15~1.30×, dominators 0.78~0.90×.
   * Base weapon Lv.1~6 progression is never touched by this.
   */
  buffDurationMult: number;
  /**
   * V2 #5: enemy homing missile turn-rate multiplier. Clamped by
   * ENEMY_MISSILE_MAX_TURN so every missile stays dodgeable by pure movement.
   */
  enemyMissileTurnRateMult: number;
  /** V2 #5: aimed-shot scatter half-angle in degrees (2 = sniper, 18 = wild spray). */
  aimScatterDeg: number;
}

/** Mutable telemetry snapshot; updated by GameScene with primitives only. */
export interface DirectorTelemetry {
  kills: number;
  graze: number;
  combo: number;
  maxCombo: number;
  comboActive: boolean;
  lives: number;
  bombs: number;
  bombCharge: number;
  weaponLevel: number;
  weaponType: WeaponType;
  powerBoost: boolean;
  bossActive: boolean;
  bossHpRatio: number;
  bossElapsedMs: number;
  expectedBossMs: number;
  damageEvents: number;
  /** True while tactical autopilot holds the player's controls (telemetry evaluation paused). */
  autopilotActive: boolean;
  /** True while the AI mirror copilot is on field (kills/graze weighted 0.35). */
  copilotActive: boolean;
  /* ---- V3 closed-loop telemetry (all primitives, zero per-frame allocation) ---- */
  /** Normalized player power index: Lv.1 baseline = 1.0, god build ≈ 8~20. */
  playerEstimatedDps: number;
  /** Lifetime entered-arena -> killed survival stats (mobs). */
  enemyTtlSumMs: number;
  enemyTtlCount: number;
  /** Lifetime entered-arena -> killed survival stats (heavy / elite class). */
  heavyTtlSumMs: number;
  heavyTtlCount: number;
  /** Hits blocked by entry armour — measures how hard player fire overflows. */
  offscreenBlockedHits: number;
  /** Live world snapshot synced every frame by GameScene. */
  activeEnemyCount: number;
  emptyScreenMs: number;
  /** 0..1 share of recent play time spent camping the bottom band. */
  bottomCampRatio: number;
  /** -1 = hugging the left edge … +1 = hugging the right edge. */
  zoneBias: number;
}

export interface StageDangerEntry {
  danger: number;
  runs: number;
  deaths: number;
}

export interface BossLethalityEntry {
  lethality: number;
  encounters: number;
  kills: number;
}

export interface DifficultyProfile {
  historicalSkillEWMA: number;
  stageDangerMap: Record<string, StageDangerEntry>;
  bossLethalityMap: Record<string, BossLethalityEntry>;
  weaponPreference: Record<WeaponType, number>;
  clearStreak: number;
  failStreak: number;
  /** Cross-run baseline offset produced by recursive iteration, strictly clamped. */
  tuningBias: number;
}

export interface DirectorProfile {
  generation: number;
  lockedCurve: boolean;
  difficulty: DifficultyMode;
  difficultyProfiles: Record<DifficultyMode, DifficultyProfile>;
  totalDecisions: number;
  /** V2 #8: persistent record of every manual per-act difficulty stance. */
  playerPreferenceBias: { easier: number; maintain: number; harder: number };
}

export interface EnemyDropContext {
  isElite: boolean;
  isGround: boolean;
  bossPart: boolean;
  bossKill: boolean;
  killValue: number;
  x: number;
  y: number;
}

export interface PlayerDropState {
  lives: number;
  maxLives: number;
  bombs: number;
  shield: number;
  weaponLevel: number;
  missilePodLevel: number;
  overdriveActive: boolean;
  lifeShards: number;
  medalChain: number;
  recentDamageMs: number;
  expectedWeaponLevel: number;
  supportActive: boolean;
  copilotActive: boolean;
  stageProgress: number;
  /** Extra crystal drop weight from the Crystal Resonance perk. */
  crystalBonus: number;
}

export interface DropDecision {
  items: LootKind[];
  count: number;
  medals: number;
  medalValue: number;
  shower: boolean;
  reason: string;
}

type CategoryKey = 'weapon' | 'sustain' | 'shard' | 'oneUp' | 'bomb' | 'support' | 'score' | 'aiTactical';

interface CategoryState {
  cooldownMs: number;
  lastMs: number;
  /** Per-act quota refilled to full on every new act / overtime act. */
  actBudget: number;
  actBudgetMax: number;
  minuteBudget: number;
  minuteStartMs: number;
}

export interface DirectorDebugState {
  difficulty: DifficultyMode;
  difficultyLabel: string;
  generation: number;
  lockedCurve: boolean;
  phase: FlowPhase;
  liveSkill: number;
  historicalSkill: number;
  tension: number;
  mods: DirectorModifiers;
  budget: number;
  budgetMax: number;
  pityUpgradeSec: number;
  pitySustainSec: number;
  oneUpLeft: number;
  oneUpTotal: number;
  copilotActive: boolean;
  autopilotActive: boolean;
  telemetryPaused: boolean;
  autopilotQuotaLeft: number;
  autopilotQuotaTotal: number;
  actNumber: number;
  overtimeLevel: number;
  actBudgetLeft: number;
  actBudgetMax: number;
  /** V2 live params (F9): missile turn / aim scatter / buff duration. */
  missileTurn: number;
  scatterDeg: number;
  buffDur: number;
  /** V2: last assigned enemy weapon tier ceiling (1..3) + active T3 count. */
  enemyTier: number;
  t3Active: number;
  /** V2: blitz squads planned vs triggered this act. */
  blitzPlanned: number;
  blitzTriggered: number;
  /** V2: persisted player preference stance (value −1=easier … +1=harder). */
  biasValue: number;
  biasLabel: string;
  /** V2: current shield regulation snapshot. */
  enemyShieldHpSample: number;
  enemyShieldTtlSec: number;
  playerShieldTtlSec: number;
  /* ---- V3 debug (F9) ---- */
  playerPower: number;
  avgTtlMs: number;
  targetTtlMs: number;
  offscreenBlocked: number;
  activeEnemies: number;
  emptySec: number;
  hpPi: number;
  t3Cap: number;
  tactic: CounterTactic;
  tacticLabel: string;
  logs: string[];
}

/** Serializable director state stored inside checkpoints. */
export interface DirectorSnapshot {
  actNumber: number;
  overtimeLevel: number;
  phase: FlowPhase;
  phaseRemainingMs: number;
  liveSkill: number;
  tension: number;
  historicalSkill: number;
  oneUpUsed: number;
  autopilotUsed: number;
  sinceUpgradeMs: number;
  sinceSustainMs: number;
  sinceSupportMs: number;
  budget: number;
  rescueUsedThisStage: number;
  eliteRolls: number;
  /** V2: the stance chosen after the previous act (already consumed into the live act). */
  actBiasChoice?: DifficultyPreference;
  /** V2: a stance picked but not yet consumed by an act start. */
  pendingBias?: DifficultyPreference | '';
  categories?: Record<string, { actBudget: number; actBudgetMax: number; minuteBudget: number; lastMs: number; minuteStartMs: number }>;
}

/** Fair global active enemy bullet soft caps by difficulty. */
export const ENEMY_BULLET_CAP: Record<DifficultyMode, number> = {
  easy: 42,
  normal: 68,
  hard: 96,
};

/* ================================================================ */
/*  V3 入屏保护 (entry-screen protection)                            */
/* ================================================================ */

/**
 * V3 入屏保护: air enemies are damage-immune while fully outside the safe arena
 * (y < 40, x within 8px margins) and take at most 10% damage during the 350ms
 * entrance grace — every fighter / fortress / raid squad gets a full on-screen
 * entrance instead of being melted by pre-aimed off-screen firepower.
 */
export const ARENA_ENTRY_Y = 40;
/** Ground units only need y >= 16 to count as fully entered. */
export const ARENA_ENTRY_Y_GROUND = 16;
/** Horizontal entry margin from the side edges. */
export const ARENA_ENTRY_X = 8;
/** Homing / chain-arc / orbital targeting may never lock enemies above this line. */
export const HOMING_LOCK_MIN_Y = 32;
/** Entrance grace: after entering, at most 10% of the hull's MAX HP in TOTAL
 * damage may land during the 350ms window (亮相缓冲) — a per-hit ratio-only cap
 * still allowed 67ms one-shot melts at extreme player DPS (measured @2600dps). */
export const ENTRY_GRACE_MS = 350;
/** Total damage allowed during the entrance grace, as a fraction of maxHp. */
export const ENTRY_GRACE_MAX_HP_FRAC = 0.10;
/** Top-edge divers slide in at 1.55x speed until fully entered, then restore cruise speed. */
export const ENTRY_DIVE_MULT = 1.55;

/* ================================================================ */
/*  V3 TTK 闭环目标存活时间 (target time-to-kill by enemy class)      */
/* ================================================================ */

const TARGET_TTL_LIGHT_MS = 880;   // 普通小怪 0.65~1.1s（随难度微调）
const TARGET_TTL_HEAVY_MS = 2500;  // 中型/炮艇 1.8~3.2s
const TARGET_TTL_ELITE_MS = 3800;  // 精英/重甲 2.8~4.8s
/** Minimum fresh TTK samples inside one 2s window before the PI integral may move. */
const TTK_MIN_SAMPLES = 2;
const PI_INTEGRAL_GAIN = 0.30;
const PI_ERROR_DEADBAND = 0.12;
/** V3: per-second kill-budget intake cap — mass slaying can no longer instantly max the budget. */
const KILL_BUDGET_PER_SEC = 12;
/** V3: RELAX loot shower only fires after a real pressure peak. */
const RELAX_SHOWER_PEAK_THRESHOLD = 0.55;

/** V3: dynamic tactical counter labels (F9 visible). */
export type CounterTactic = 'NONE' | 'FLANK_RAID' | 'ARMOR_WALL' | 'AGILE_SWEEP' | 'REWARD_WAVE';

export const COUNTER_TACTIC_LABEL: Record<CounterTactic, string> = {
  NONE: '',
  FLANK_RAID: '侧翼反蹲',
  ARMOR_WALL: '重甲破盾',
  AGILE_SWEEP: '敏捷散开',
  REWARD_WAVE: '赏金犒赏',
};

/**
 * V2 fairness envelope for enemy homing projectiles. Player manual speed is
 * 370 px/s while enemy missiles top out below ENEMY_MISSILE_MAX_SPEED, so with
 * a turn rate capped at ENEMY_MISSILE_MAX_TURN every missile can always be
 * thrown off by pure movement (never a guaranteed hit).
 */
export const ENEMY_MISSILE_MAX_TURN = 1.6;
export const ENEMY_MISSILE_MAX_SPEED = 235;
export const ENEMY_MISSILE_MAX_LIFE_MS = 5600;

/**
 * AI-regulated Boss artillery envelope — persistence + trajectory shaping for
 * the whole Boss arsenal (9 final bosses + per-act mini-bosses).
 * Recomputed on every director sample / act context change from liveSkill,
 * flow phase, difficulty clamps and the player's per-act stance.
 */
export interface BossArtilleryParams {
  /** Boss & mini-boss HP multiplier (被攻击持久度). */
  bossHpMult: number;
  /** Armour/shield regeneration fraction at phase transitions (护盾再生), 0..0.06. */
  bossRegenFrac: number;
  /** Post-phase / enrage attack-interval multiplier (阶段转换节奏; lower = faster). */
  phasePaceMult: number;
  /** 正弦波纹光带: lateral amplitude multiplier. */
  sineAmpMult: number;
  /** 正弦波纹光带: lateral frequency multiplier. */
  sineFreqMult: number;
  /** 子母分裂弹: split-delay multiplier (higher = later split = easier). */
  clusterDelayMult: number;
  /** 扫射激光: sweep angular-speed multiplier. */
  laserSweepMult: number;
}

/** Hard ceilings for high-pressure modifiers so PEAK stays readable. */
const FIRE_RATE_CAP: Record<DifficultyMode, number> = {
  easy: 1.0,
  normal: 1.14,
  hard: 1.22,
};
const BULLET_SPEED_CAP: Record<DifficultyMode, number> = {
  easy: 0.95,
  normal: 1.06,
  hard: 1.15,
};

/** Single source of truth for medal chain values (chain index 0..4). */
export const MEDAL_VALUES = [100, 200, 500, 1000, 2000] as const;

const PROFILE_KEY = 'karman-ai-director-v1';
const SAMPLE_MS = 2000;
/** A spawned-but-uncollected drop only blocks its category briefly instead of eating full cooldown/pity. */
const MISSED_DROP_COOLDOWN_MS = 2600;
/** Rare quota-bound drops (1UP / support) keep a longer anti-duplicate cooldown while in flight. */
const MISSED_RARE_COOLDOWN_MS = 6000;
const EWMA_LIVE_ALPHA = 0.35;
const EWMA_TENSION_ALPHA = 0.30;
const EWMA_HISTORY_ALPHA = 0.25;
const DAMAGE_WINDOW_MS = 20000;
const LOG_COUNT = 3;
const WEAPON_TYPES: WeaponType[] = ['red', 'blue', 'purple'];

function makeDifficultyProfile(): DifficultyProfile {
  return {
    historicalSkillEWMA: 0.5,
    stageDangerMap: {},
    bossLethalityMap: {},
    weaponPreference: { red: 1, blue: 1, purple: 1 },
    clearStreak: 0,
    failStreak: 0,
    tuningBias: 0,
  };
}

function makeDefaultProfile(): DirectorProfile {
  return {
    generation: 1,
    lockedCurve: false,
    difficulty: 'normal',
    difficultyProfiles: {
      easy: makeDifficultyProfile(),
      normal: makeDifficultyProfile(),
      hard: makeDifficultyProfile(),
    },
    totalDecisions: 0,
    playerPreferenceBias: { easier: 0, maintain: 0, harder: 0 },
  };
}

interface PhaseSpec {
  spawnRate: number;
  bulletSpeed: number;
  fireRate: number;
  enemyHp: number;
  eliteChance: number;
  reward: number;
  minMs: number;
  maxMs: number;
}

const PHASE_SPECS: Record<Exclude<FlowPhase, 'RESCUE'>, PhaseSpec> = {
  BUILD_UP: { spawnRate: 1.0, bulletSpeed: 1.0, fireRate: 1.0, enemyHp: 1.0, eliteChance: 0.06, reward: 1.0, minMs: 12000, maxMs: 20000 },
  PEAK:     { spawnRate: 1.28, bulletSpeed: 1.10, fireRate: 1.22, enemyHp: 1.12, eliteChance: 0.24, reward: 1.05, minMs: 8000, maxMs: 14000 },
  RELAX:    { spawnRate: 0.82, bulletSpeed: 0.90, fireRate: 0.78, enemyHp: 0.95, eliteChance: 0.04, reward: 1.85, minMs: 5000, maxMs: 8000 },
};

const RESCUE_SPEC: PhaseSpec = {
  spawnRate: 0.70, bulletSpeed: 0.84, fireRate: 0.68, enemyHp: 0.90,
  eliteChance: 0.02, reward: 1.4, minMs: 4000, maxMs: 6000,
};

const CATEGORY_KEYS: CategoryKey[] = ['weapon', 'sustain', 'shard', 'oneUp', 'bomb', 'support', 'score', 'aiTactical'];

interface CategoryCap {
  cooldownMs: number;
  /** Full per-act quota (long-run: refilled on every new act / overtime act). */
  actBudget: number;
  /** Sliding 60s window quota. */
  minuteBudget: number;
}

type CategoryCaps = Record<CategoryKey, CategoryCap>;

/**
 * Long-run quotas are sized for 3-minute acts (previously written for a 1-minute short stage).
 * actBudget is refilled to full whenever a new act starts; minuteBudget refreshes every 60s.
 */
const CATEGORY_CAPS: Record<DifficultyMode, CategoryCaps> = {
  easy: {
    weapon: { cooldownMs: 11000, actBudget: 9, minuteBudget: 4 },
    sustain: { cooldownMs: 15000, actBudget: 8, minuteBudget: 3 },
    shard: { cooldownMs: 18000, actBudget: 4, minuteBudget: 2 },
    oneUp: { cooldownMs: 90000, actBudget: 1, minuteBudget: 1 },
    bomb: { cooldownMs: 10000, actBudget: 7, minuteBudget: 3 },
    support: { cooldownMs: 28000, actBudget: 5, minuteBudget: 2 },
    score: { cooldownMs: 4000, actBudget: 18, minuteBudget: 8 },
    aiTactical: { cooldownMs: 30000, actBudget: 1, minuteBudget: 1 },
  },
  normal: {
    weapon: { cooldownMs: 15000, actBudget: 7, minuteBudget: 3 },
    sustain: { cooldownMs: 21000, actBudget: 6, minuteBudget: 2 },
    shard: { cooldownMs: 24000, actBudget: 3, minuteBudget: 2 },
    oneUp: { cooldownMs: 120000, actBudget: 1, minuteBudget: 1 },
    bomb: { cooldownMs: 14000, actBudget: 6, minuteBudget: 2 },
    support: { cooldownMs: 40000, actBudget: 4, minuteBudget: 2 },
    score: { cooldownMs: 5000, actBudget: 15, minuteBudget: 7 },
    aiTactical: { cooldownMs: 45000, actBudget: 1, minuteBudget: 1 },
  },
  hard: {
    weapon: { cooldownMs: 19000, actBudget: 6, minuteBudget: 3 },
    sustain: { cooldownMs: 27000, actBudget: 5, minuteBudget: 2 },
    shard: { cooldownMs: 28000, actBudget: 3, minuteBudget: 2 },
    oneUp: { cooldownMs: 150000, actBudget: 1, minuteBudget: 1 },
    bomb: { cooldownMs: 18000, actBudget: 5, minuteBudget: 2 },
    support: { cooldownMs: 52000, actBudget: 3, minuteBudget: 1 },
    score: { cooldownMs: 6000, actBudget: 14, minuteBudget: 6 },
    aiTactical: { cooldownMs: 60000, actBudget: 1, minuteBudget: 1 },
  },
};

/** Global (whole-stage) caps for rare quota-bound strategic drops in long runs. */
const ONE_UP_GLOBAL_CAP: Record<DifficultyMode, number> = { easy: 9, normal: 7, hard: 5 };
const AUTOPILOT_GLOBAL_CAP: Record<DifficultyMode, number> = { easy: 7, normal: 5, hard: 3 };

const ITEM_CATEGORY: Record<LootKind, CategoryKey> = {
  CRYSTAL_WEAPON: 'weapon', MISSILE_POD: 'weapon', OVERDRIVE: 'weapon',
  SHIELD: 'sustain', REPAIR_KIT: 'sustain', LIFE_SHARD: 'shard', ONE_UP: 'oneUp', BOMB_CELL: 'bomb',
  SUPPORT_WINGMAN: 'support', SUPPORT_AIRSTRIKE: 'support', SUPPORT_ORBITAL: 'support',
  AI_COPILOT: 'support', AI_AUTOPILOT: 'aiTactical',
  MEDAL: 'score', MAGNET: 'score', CHRONO_CHIP: 'score',
};

/**
 * Pure front-end, deterministic AI Director with two recursive loops:
 *
 * Inner loop (2.0s sampled): telemetry → EWMA(liveSkill, tension) → FlowPhase
 *   state machine → DirectorModifiers + loot budget/pity decisions.
 *
 * Outer loop (per run / stage / boss): updates DirectorProfile in localStorage,
 *   feeding historicalSkillEWMA, stageDangerMap, bossLethalityMap, weaponPreference
 *   and tuningBias back into the next run's baseline — always clamped by difficulty.
 *
 * All hot-path state lives in preallocated fields; no per-frame object allocation.
 */
export class AIDirector {
  profile: DirectorProfile;
  readonly telemetry: DirectorTelemetry = {
    kills: 0, graze: 0, combo: 0, maxCombo: 0, comboActive: false,
    lives: 3, bombs: 3, bombCharge: 0, weaponLevel: 1, weaponType: 'red',
    powerBoost: false, bossActive: false, bossHpRatio: 1, bossElapsedMs: 0,
    expectedBossMs: 42000, damageEvents: 0, autopilotActive: false, copilotActive: false,
    playerEstimatedDps: 1, enemyTtlSumMs: 0, enemyTtlCount: 0,
    heavyTtlSumMs: 0, heavyTtlCount: 0, offscreenBlockedHits: 0,
    activeEnemyCount: 0, emptyScreenMs: 0, bottomCampRatio: 0, zoneBias: 0,
  };
  readonly modifiers: DirectorModifiers = {
    spawnRateMult: 1, bulletSpeedMult: 1, fireRateMult: 1,
    enemyHpMult: 1, eliteChance: 0.06, rewardMult: 1,
    buffDurationMult: 1, enemyMissileTurnRateMult: 0.85, aimScatterDeg: 7,
  };
  /** Boss artillery trajectory/persistence envelope (see BossArtilleryParams). */
  readonly artillery: BossArtilleryParams = {
    bossHpMult: 1, bossRegenFrac: 0, phasePaceMult: 1,
    sineAmpMult: 1, sineFreqMult: 1, clusterDelayMult: 1, laserSweepMult: 1,
  };

  private phase: FlowPhase = 'BUILD_UP';
  private phaseBeforeRescue: FlowPhase = 'BUILD_UP';
  private phaseRemainingMs = 15000;
  private liveSkill = 0.5;
  private historicalSkill = 0.5;
  private tension = 0.25;
  private intensity = 1;

  // ---- V3 closed-loop state ----
  /** Normalized player power (Lv.1 = 1). Synced from GameScene.estimatePlayerDps()/baseline. */
  private playerPowerEstimate = 1;
  /** PI integral accumulator of the TTK error (>0 = dying too fast -> raise meatiness). */
  private ttkIntegral = 0;
  /** Latest blended PI term feeding enemyHpMult. */
  private ttkPiTerm = 0;
  /** Rolling TTK window (reset every sample). */
  private windowTtlSumMs = 0;
  private windowTtlCount = 0;
  private windowHeavyTtlSumMs = 0;
  private windowHeavyTtlCount = 0;
  /** Last window's blended avg/target for debug + stomp scoring. */
  private lastAvgTtlMs = -1;
  private lastTargetTtlMs = TARGET_TTL_LIGHT_MS;
  private lastLoggedPi = 0;
  /** stompScore: 1 = the player wipes waves far faster than the target TTK. */
  private stompScore = 0;
  private emptyScore = 0;
  /** Per-second kill-budget intake limiter. */
  private killBudgetAccum = 0;
  private killBudgetWindowStart = 0;
  /** Highest tension since the last RELAX entry — gates the loot shower. */
  private tensionPeakSinceRelax = 0;
  /** Player-position hot-zone sampling (per sample window, zero-alloc). */
  private zoneMs = new Float64Array(3);
  private bottomCampMs = 0;
  private zoneWindowMs = 0;
  private lastZoneAtMs = -1;
  /** V3 dynamic tactical counter. */
  private tactic: CounterTactic = 'NONE';
  private tacticNextAt = 0;
  /** OVERDRIVE / copilot "just fired up" flash timers (ms remaining). */
  private overdriveFlashMs = 0;
  private copilotFlashMs = 0;
  /** Pending reward-wave request consumed by GameScene ('heavy' | 'bounty' | ''). */
  private rewardWaveRequest: '' | 'heavy' | 'bounty' = '';
  private lastRewardWaveAt = -999999;

  // ---- V2 deep-symmetric state ----
  /** Stance picked after the previous act, consumed into the live act at onActStart. */
  private actBiasChoice: DifficultyPreference = 'maintain';
  /** Stance picked just now, applied to the NEXT act start. */
  private pendingBias: DifficultyPreference | '' = '';
  /** Blitz squads planned for the current act (0~2) and how many already triggered. */
  private blitzPlanned = 0;
  private blitzTriggered = 0;
  /** Concurrent T3 (重装强化) enemies alive — hard-capped to never flood T3. */
  private t3Active = 0;
  private lastAssignedTier: 1 | 2 | 3 = 1;

  private sampleTimer: Phaser.Time.TimerEvent | null = null;
  private scene: Phaser.Scene | null = null;
  private runActive = false;
  private stageId = '';
  private runMode: 'campaign' | 'bossRush' | 'endless' = 'campaign';
  private runKillsStart = 0;
  private runGrazeStart = 0;
  private runDamageStart = 0;

  // Fixed-size circular buffer of recent hit timestamps (last 20s)
  private damageTimes = new Float64Array(16);
  private damageCursor = 0;
  private damageTotal = 0;
  private lastSampleKills = 0;
  private lastSampleGraze = 0;
  private lastSampleWeapons = new Float64Array(3);
  private sampleCount = 0;

  // Loot budget + pity timers
  private budget = 60;
  private budgetMax = 120;
  private sinceUpgradeMs = 0;
  private sinceSustainMs = 0;
  private sinceSupportMs = 0;
  private rescueUsedThisStage = 0;
  private lastRescueAt = -999999;
  private rescueDropCooldown = 0;
  private stageDangerSample = 0;
  private stageDangerRuns = 0;
  private stageDangerWarned = false;
  private stageBossId = '';
  /** 0..1 caution factor derived from bossLethalityMap for the current stage's boss. */
  private bossCaution = 0;
  private eliteRolls = 0;
  /** Long-run act context: drives overtime escalation + elite-phase pressure. */
  private actNumber = 1;
  private overtimeLevel = 0;
  private actsCompleted = 0;
  private elitePressure = false;

  // Bounded decision log ring (preallocated)
  private logs: string[] = ['[导演系统待命]', '', ''];
  private logHead = 0;
  private debugState: DirectorDebugState = {
    difficulty: 'normal', difficultyLabel: '王牌', generation: 1, lockedCurve: false,
    phase: 'BUILD_UP', liveSkill: 0.5, historicalSkill: 0.5, tension: 0.25,
    mods: {
      spawnRateMult: 1, bulletSpeedMult: 1, fireRateMult: 1, enemyHpMult: 1,
      eliteChance: 0.06, rewardMult: 1, buffDurationMult: 1,
      enemyMissileTurnRateMult: 0.85, aimScatterDeg: 7,
    },
    budget: 60, budgetMax: 120, pityUpgradeSec: 0, pitySustainSec: 0,
    oneUpLeft: 2, oneUpTotal: 2, copilotActive: false, autopilotActive: false,
    telemetryPaused: false, autopilotQuotaLeft: 2, autopilotQuotaTotal: 2,
    actNumber: 1, overtimeLevel: 0, actBudgetLeft: 0, actBudgetMax: 0,
    missileTurn: 0.85, scatterDeg: 7, buffDur: 1, enemyTier: 1, t3Active: 0,
    blitzPlanned: 0, blitzTriggered: 0, biasValue: 0, biasLabel: '维持',
    enemyShieldHpSample: 7, enemyShieldTtlSec: 9.5, playerShieldTtlSec: 26,
    playerPower: 1, avgTtlMs: -1, targetTtlMs: TARGET_TTL_LIGHT_MS,
    offscreenBlocked: 0, activeEnemies: 0, emptySec: 0, hpPi: 0,
    t3Cap: 2, tactic: 'NONE', tacticLabel: '',
    logs: ['', '', ''],
  };
  private categories: Record<CategoryKey, CategoryState> = {
    weapon: { cooldownMs: 0, lastMs: -999999, actBudget: 7, actBudgetMax: 7, minuteBudget: 3, minuteStartMs: 0 },
    sustain: { cooldownMs: 0, lastMs: -999999, actBudget: 6, actBudgetMax: 6, minuteBudget: 2, minuteStartMs: 0 },
    shard: { cooldownMs: 0, lastMs: -999999, actBudget: 3, actBudgetMax: 3, minuteBudget: 2, minuteStartMs: 0 },
    oneUp: { cooldownMs: 0, lastMs: -999999, actBudget: 1, actBudgetMax: 1, minuteBudget: 1, minuteStartMs: 0 },
    bomb: { cooldownMs: 0, lastMs: -999999, actBudget: 6, actBudgetMax: 6, minuteBudget: 2, minuteStartMs: 0 },
    support: { cooldownMs: 0, lastMs: -999999, actBudget: 4, actBudgetMax: 4, minuteBudget: 2, minuteStartMs: 0 },
    score: { cooldownMs: 0, lastMs: -999999, actBudget: 15, actBudgetMax: 15, minuteBudget: 7, minuteStartMs: 0 },
    aiTactical: { cooldownMs: 0, lastMs: -999999, actBudget: 1, actBudgetMax: 1, minuteBudget: 1, minuteStartMs: 0 },
  };
  private oneUpUsed = 0;
  /** 1UP pickups currently on screen (spawned, not yet collected/missed) — counts against the quota. */
  private pendingOneUps = 0;
  /** AI_AUTOPILOT chips consumed/collected this run and currently in flight. */
  private autopilotUsed = 0;
  private pendingAutopilot = 0;
  private relaxShowerPending = false;
  private lastPhaseBeforeSample: FlowPhase = 'BUILD_UP';
  private dropDecision: DropDecision = {
    items: new Array<LootKind>(12).fill('MEDAL'),
    count: 0, medals: 0, medalValue: 100, shower: false, reason: '',
  };

  constructor() {
    this.profile = this.loadProfile();
    this.historicalSkill = this.profile.difficultyProfiles[this.profile.difficulty].historicalSkillEWMA;
  }

  /* ---------------------------------------------------------------- */
  /*  Profile persistence & settings                                   */
  /* ---------------------------------------------------------------- */

  private loadProfile(): DirectorProfile {
    try {
      const raw = localStorage.getItem(PROFILE_KEY);
      if (!raw) return makeDefaultProfile();
      const parsed = JSON.parse(raw) as Partial<DirectorProfile>;
      const base = makeDefaultProfile();
      const diff = parsed.difficulty === 'easy' || parsed.difficulty === 'hard' ? parsed.difficulty : 'normal';
      const profiles = { ...base.difficultyProfiles };
      for (const mode of ['easy', 'normal', 'hard'] as DifficultyMode[]) {
        const src = parsed.difficultyProfiles?.[mode];
        if (src) {
          profiles[mode] = {
            ...makeDifficultyProfile(),
            ...src,
            weaponPreference: { ...base.difficultyProfiles[mode].weaponPreference, ...(src.weaponPreference ?? {}) },
            stageDangerMap: src.stageDangerMap ?? {},
            bossLethalityMap: src.bossLethalityMap ?? {},
          };
          profiles[mode].historicalSkillEWMA = clamp(Number(profiles[mode].historicalSkillEWMA) || 0.5, 0, 1);
          profiles[mode].tuningBias = clamp(Number(profiles[mode].tuningBias) || 0, -0.12, 0.12);
        }
      }
      return {
        generation: Math.max(1, Math.floor(Number(parsed.generation) || 1)),
        lockedCurve: !!parsed.lockedCurve,
        difficulty: diff,
        difficultyProfiles: profiles,
        totalDecisions: Math.max(0, Math.floor(Number(parsed.totalDecisions) || 0)),
        playerPreferenceBias: {
          easier: Math.max(0, Math.floor(Number(parsed.playerPreferenceBias?.easier) || 0)),
          maintain: Math.max(0, Math.floor(Number(parsed.playerPreferenceBias?.maintain) || 0)),
          harder: Math.max(0, Math.floor(Number(parsed.playerPreferenceBias?.harder) || 0)),
        },
      };
    } catch {
      return makeDefaultProfile();
    }
  }

  saveProfile(): void {
    try {
      localStorage.setItem(PROFILE_KEY, JSON.stringify(this.profile));
    } catch {
      /* storage may be blocked */
    }
  }

  get spec(): DifficultySpec {
    return DIFFICULTY_SPECS[this.profile.difficulty];
  }

  get currentPhase(): FlowPhase {
    return this.phase;
  }

  /** Active enemy bullet soft cap for the current difficulty. */
  get enemyBulletCap(): number {
    return ENEMY_BULLET_CAP[this.spec.id];
  }

  /**
   * Whole-run AI_AUTOPILOT budget: difficulty-based, Boss Rush caps at 1.
   * Long runs replenish +1 quota per 2 completed acts (strictly capped per difficulty).
   */
  get autopilotQuotaTotal(): number {
    if (this.runMode === 'bossRush') return 1;
    const base = AUTOPILOT_QUOTA[this.spec.id];
    return Math.min(AUTOPILOT_GLOBAL_CAP[this.spec.id], base + Math.floor(this.actsCompleted / 2));
  }

  get autopilotQuotaLeft(): number {
    return Math.max(0, this.autopilotQuotaTotal - this.autopilotUsed - this.pendingAutopilot);
  }

  /** ONE_UP quota: +1 chance per 2 completed acts, capped globally per difficulty. */
  get oneUpQuotaTotal(): number {
    const base = this.spec.rescueMaxPerStage;
    return Math.min(ONE_UP_GLOBAL_CAP[this.spec.id], base + Math.floor(this.actsCompleted / 2));
  }

  get oneUpQuotaLeft(): number {
    return Math.max(0, this.oneUpQuotaTotal - this.oneUpUsed - this.pendingOneUps);
  }

  get currentActNumber(): number {
    return this.actNumber;
  }

  get currentOvertimeLevel(): number {
    return this.overtimeLevel;
  }

  setDifficulty(mode: DifficultyMode): void {
    if (this.profile.difficulty === mode) return;
    this.profile.difficulty = mode;
    this.historicalSkill = this.profile.difficultyProfiles[mode].historicalSkillEWMA;
    this.saveProfile();
  }

  setLockedCurve(locked: boolean): void {
    if (this.profile.lockedCurve === locked) return;
    this.profile.lockedCurve = locked;
    this.saveProfile();
  }

  /** Wipes the learned profile (generation → 1) while preserving UI selections. */
  resetProfile(): void {
    const diff = this.profile.difficulty;
    const locked = this.profile.lockedCurve;
    this.profile = makeDefaultProfile();
    this.profile.difficulty = diff;
    this.profile.lockedCurve = locked;
    this.historicalSkill = 0.5;
    this.saveProfile();
  }

  private activeProfile(): DifficultyProfile {
    return this.profile.difficultyProfiles[this.profile.difficulty];
  }

  private pushLog(text: string): void {
    this.logs[this.logHead] = text;
    this.logHead = (this.logHead + 1) % LOG_COUNT;
    this.profile.totalDecisions += 1;
  }

  /* ---------------------------------------------------------------- */
  /*  Run & stage lifecycle                                            */
  /* ---------------------------------------------------------------- */

  beginRun(scene: Phaser.Scene, opts: {
    mode: 'campaign' | 'bossRush' | 'endless';
    difficulty: DifficultyMode;
    stageId: string;
  }): void {
    this.scene = scene;
    this.runActive = true;
    this.runMode = opts.mode;
    this.stageId = opts.stageId;
    this.setDifficulty(opts.difficulty);

    const p = this.activeProfile();
    this.historicalSkill = this.profile.lockedCurve ? 0.5 : p.historicalSkillEWMA;
    this.liveSkill = clamp(0.34 + this.historicalSkill * 0.32, 0, 1);
    this.tension = 0.22;
    this.intensity = this.computeIntensity();
    this.phase = 'BUILD_UP';
    this.phaseBeforeRescue = 'BUILD_UP';
    this.phaseRemainingMs = 14000;
    this.damageTimes.fill(-999999);
    this.damageCursor = 0;
    this.damageTotal = 0;
    this.lastSampleKills = 0;
    this.lastSampleGraze = 0;
    this.lastSampleWeapons.fill(0);
    this.sampleCount = 0;
    this.runKillsStart = 0;
    this.runGrazeStart = 0;
    this.runDamageStart = 0;
    this.oneUpUsed = 0;
    this.pendingOneUps = 0;
    this.autopilotUsed = 0;
    this.pendingAutopilot = 0;
    this.relaxShowerPending = false;
    this.lastPhaseBeforeSample = 'BUILD_UP';
    this.stageDangerRuns = 0;
    this.actNumber = 1;
    this.overtimeLevel = 0;
    this.actsCompleted = 0;
    this.elitePressure = false;
    this.actBiasChoice = 'maintain';
    this.pendingBias = '';
    this.blitzPlanned = 0;
    this.blitzTriggered = 0;
    this.t3Active = 0;
    this.lastAssignedTier = 1;
    this.resetV3State(false);
    this.resetCategoryCaps();
    this.logs = ['', '', ''];
    this.logHead = 0;
    this.prepareStage(opts.stageId);

    this.pushLog(`[开局 GEN #${this.profile.generation} · ${this.spec.en} ${this.profile.lockedCurve ? '锁定' : '自适应'}]`);
    this.recomputeModifiers();

    if (this.sampleTimer) this.sampleTimer.remove(false);
    this.sampleTimer = scene.time.addEvent({ delay: SAMPLE_MS, loop: true, callback: this.sample, callbackScope: this });
  }

  prepareStage(stageId: string, bossId?: string): void {
    this.stageId = stageId;
    this.stageBossId = bossId ?? '';
    // Stage transitions clear all pickups, so no 1UP / autopilot chip from the previous stage remains in flight.
    this.pendingOneUps = 0;
    this.pendingAutopilot = 0;
    this.budget = this.spec.id === 'easy' ? 80 : 60;
    this.budgetMax = 120;
    this.sinceUpgradeMs = 0;
    this.sinceSustainMs = 0;
    this.sinceSupportMs = 0;
    this.rescueUsedThisStage = 0;
    this.rescueDropCooldown = 0;
    this.stageDangerSample = 0;
    this.stageDangerRuns += 1;
    this.stageDangerWarned = false;
    this.eliteRolls = 0;
    this.actNumber = 1;
    this.overtimeLevel = 0;
    this.actsCompleted = 0;
    this.elitePressure = false;
    this.actBiasChoice = 'maintain';
    this.blitzPlanned = 0;
    this.blitzTriggered = 0;
    this.t3Active = 0;
    this.lastAssignedTier = 1;
    this.resetV3State(true);
    this.resetCategoryCaps();
    if (this.phase === 'RESCUE') {
      this.phase = this.phaseBeforeRescue;
    } else {
      this.phase = 'BUILD_UP';
      this.phaseRemainingMs = 14000;
    }
    // Stage 01 opening cushion: keep the first PEAK out of the 0~35s scouting window
    // so hard mode cannot be melted inside the first 33 seconds.
    if (stageId === 'stage1_desert') {
      this.phaseRemainingMs = Math.max(this.phaseRemainingMs, 24000);
    }
    // Also plan blitz squads here so resumed checkpoints still get raids this act.
    this.planBlitz();
    const profile = this.activeProfile();
    const danger = profile.stageDangerMap[stageId];
    if (!this.profile.lockedCurve && danger && danger.danger > 0.65) {
      this.phaseRemainingMs = 11000;
      this.stageDangerWarned = true;
      this.pushLog(`[档案记忆：本关危险度 ${danger.danger.toFixed(2)} → 缓冲首轮峰值]`);
    }
    // Outer loop: read bossLethalityMap so bosses that repeatedly killed the player yield more sustain.
    this.bossCaution = 0;
    const bossEntry = this.stageBossId ? profile.bossLethalityMap[this.stageBossId] : undefined;
    if (!this.profile.lockedCurve && bossEntry && bossEntry.encounters > 0) {
      const failRatio = clamp((bossEntry.encounters - bossEntry.kills) / bossEntry.encounters, 0, 1);
      this.bossCaution = clamp((bossEntry.lethality - 0.45) * 1.25 + failRatio * 0.35, 0, 1);
      if (this.bossCaution > 0.2) {
        this.budget = Math.min(this.budgetMax, this.budget + Math.round(16 * this.bossCaution));
        this.sinceSustainMs = Math.round(6000 * this.bossCaution);
        this.pushLog(`[档案记忆：BOSS 威胁 ${bossEntry.lethality.toFixed(2)} → 补给/保底提前 ${Math.round(this.bossCaution * 100)}%]`);
      }
    }
  }

  endRun(): void {
    this.runActive = false;
    if (this.sampleTimer) {
      this.sampleTimer.remove(false);
      this.sampleTimer = null;
    }
    this.scene = null;
  }

  /** Outermost recursive update: folds the finished run back into the persistent profile. */
  finishRun(victory: boolean, stageId: string): void {
    if (!this.runActive) return;
    const p = this.activeProfile();
    const survival = clamp(this.telemetry.lives / Math.max(1, this.spec.lives), 0, 1);
    const comboScore = clamp(this.telemetry.maxCombo / 30, 0, 1);
    const grazeScore = clamp((this.telemetry.graze - this.runGrazeStart) / Math.max(1, this.runMode === 'endless' ? 180 : 90), 0, 1);
    const killScore = clamp((this.telemetry.kills - this.runKillsStart) / Math.max(1, this.runMode === 'endless' ? 220 : 110), 0, 1);
    const runSkill = clamp(this.liveSkill * 0.36 + survival * 0.24 + comboScore * 0.16 + grazeScore * 0.12 + killScore * 0.12, 0, 1);
    const telemetryPaused = this.telemetry.autopilotActive;

    // Historical skill EWMA with alpha = 0.25 (paused if the run ends under autopilot control).
    if (!telemetryPaused) {
      p.historicalSkillEWMA = clamp(p.historicalSkillEWMA * (1 - EWMA_HISTORY_ALPHA) + runSkill * EWMA_HISTORY_ALPHA, 0, 1);
      // Tuning bias iterates toward player mastery while bounded by [-0.12, +0.12]
      if (!this.profile.lockedCurve) {
        const drift = (runSkill - 0.5) * 0.05 + (victory ? 0.015 : -0.02);
        p.tuningBias = clamp(p.tuningBias + drift, -0.12, 0.12);
      } else {
        p.tuningBias = 0;
      }
    }
    if (victory) {
      p.clearStreak += 1;
      p.failStreak = 0;
    } else {
      p.failStreak += 1;
      p.clearStreak = 0;
    }

    // Weapon preference from sampled weapon usage (weighted with upgrades)
    for (let i = 0; i < 3; i++) {
      const w = WEAPON_TYPES[i];
      p.weaponPreference[w] += this.lastSampleWeapons[i] * 0.5 + (this.telemetry.weaponType === w ? 0.5 : 0);
    }

    const danger = clamp(this.tension * 0.6 + (victory ? 0.1 : 0.55) + (this.telemetry.damageEvents - this.runDamageStart) * 0.06, 0, 1);
    this.recordStageDanger(stageId, danger, !victory);

    this.profile.generation += 1;
    this.saveProfile();
    this.pushLog(`[局末迭代 GEN #${this.profile.generation} · 实力 ${runSkill.toFixed(2)} · 偏差 ${p.tuningBias >= 0 ? '+' : ''}${p.tuningBias.toFixed(3)}${telemetryPaused ? ' · 托管中跳过评估' : ''}]`);
  }

  onStageCleared(stageId: string): void {
    const danger = clamp(this.tension * 0.5 + (this.stageDangerSample / Math.max(1, this.stageDangerRuns)) * 0.5, 0, 1);
    this.recordStageDanger(stageId, danger, false);
    this.saveProfile();
  }

  onBossDefeated(bossId: string): void {
    const p = this.activeProfile();
    const entry = p.bossLethalityMap[bossId] ?? { lethality: 0.5, encounters: 0, kills: 0 };
    entry.encounters += 1;
    entry.kills += 1;
    entry.lethality = clamp(entry.lethality * 0.8 + 0.08, 0.05, 1);
    p.bossLethalityMap[bossId] = entry;
    this.saveProfile();
  }

  /** Called when the player loses a run while the boss is still alive. */
  onBossFailed(bossId: string): void {
    const p = this.activeProfile();
    const entry = p.bossLethalityMap[bossId] ?? { lethality: 0.5, encounters: 0, kills: 0 };
    entry.encounters += 1;
    entry.lethality = clamp(entry.lethality * 0.8 + 0.18, 0.05, 1);
    p.bossLethalityMap[bossId] = entry;
    this.saveProfile();
  }

  private resetCategoryCaps(): void {
    const caps = CATEGORY_CAPS[this.spec.id];
    const now = this.scene?.time.now ?? 0;
    for (let i = 0; i < CATEGORY_KEYS.length; i++) {
      const key = CATEGORY_KEYS[i];
      const c = this.categories[key];
      c.cooldownMs = caps[key].cooldownMs;
      c.lastMs = -999999;
      c.actBudgetMax = caps[key].actBudget;
      c.actBudget = c.actBudgetMax;
      c.minuteBudget = caps[key].minuteBudget;
      c.minuteStartMs = now;
    }
  }

  /** V3: resets closed-loop / tactic state. keepPower=false on fresh runs (Lv.1 baseline). */
  private resetV3State(keepPower: boolean): void {
    if (!keepPower) {
      this.playerPowerEstimate = 1;
      this.telemetry.playerEstimatedDps = 1;
    }
    this.ttkIntegral = 0;
    this.ttkPiTerm = 0;
    this.windowTtlSumMs = 0;
    this.windowTtlCount = 0;
    this.windowHeavyTtlSumMs = 0;
    this.windowHeavyTtlCount = 0;
    this.lastAvgTtlMs = -1;
    this.lastTargetTtlMs = TARGET_TTL_LIGHT_MS;
    this.lastLoggedPi = 0;
    this.stompScore = 0;
    this.emptyScore = 0;
    this.killBudgetAccum = 0;
    this.killBudgetWindowStart = 0;
    this.tensionPeakSinceRelax = 0;
    this.zoneMs.fill(0);
    this.bottomCampMs = 0;
    this.zoneWindowMs = 0;
    this.lastZoneAtMs = -1;
    this.tactic = 'NONE';
    this.tacticNextAt = 0;
    this.overdriveFlashMs = 0;
    this.copilotFlashMs = 0;
    this.rewardWaveRequest = '';
    this.lastRewardWaveAt = -999999;
    this.telemetry.offscreenBlockedHits = 0;
    this.telemetry.emptyScreenMs = 0;
    this.telemetry.activeEnemyCount = 0;
    this.telemetry.bottomCampRatio = 0;
    this.telemetry.zoneBias = 0;
  }

  /**
   * Long-run budget refill: called at the start of every act (and every overtime act).
   * Refills actBudget to full quota (slightly boosted during overtime), resets the
   * 60s sliding minute window and clears in-flight rare-drop counters.
   */
  onActStart(actNumber: number, overtimeLevel: number): void {
    this.actNumber = Math.max(1, actNumber);
    this.overtimeLevel = Math.max(0, overtimeLevel);
    this.actsCompleted = this.actNumber - 1;
    this.pendingOneUps = 0;
    this.pendingAutopilot = 0;
    // V2 #8: consume the stance the player picked after the previous act —
    // it shapes exactly this act (enemy strength / loot / score / blitz / tiers).
    if (this.pendingBias) {
      this.actBiasChoice = this.pendingBias;
      this.pendingBias = '';
      this.pushLog(
        this.actBiasChoice === 'lower'
          ? '[表态生效：下一幕敌方强度 −15% · 补给上探 · 积分 ×0.85]'
          : this.actBiasChoice === 'raise'
            ? '[表态生效：突袭/强化阶梯/稀有卡上探 · 积分 ×1.35]'
            : '[表态生效：沿用 AI 导演递归曲线 · 积分 ×1.0]',
      );
    }
    this.planBlitz();
    const caps = CATEGORY_CAPS[this.spec.id];
    const now = this.scene?.time.now ?? 0;
    const otBonus = 1 + 0.15 * Math.min(4, this.overtimeLevel);
    for (let i = 0; i < CATEGORY_KEYS.length; i++) {
      const key = CATEGORY_KEYS[i];
      const c = this.categories[key];
      const baseCap = caps[key].actBudget;
      const boosted = Math.min(Math.ceil(baseCap * 1.6), Math.ceil(baseCap * otBonus));
      c.actBudgetMax = key === 'oneUp' || key === 'aiTactical' ? baseCap : boosted;
      c.actBudget = c.actBudgetMax;
      c.minuteBudget = caps[key].minuteBudget;
      c.minuteStartMs = now;
    }
    this.budget = this.budgetMax;
    if (this.actBiasChoice === 'lower') {
      // "降低压力" also means richer supplies for the next act.
      this.budget = Math.min(this.budgetMax + 80, this.budget + 42);
    }
    this.pushLog(`[ACT ${this.actNumber}${this.overtimeLevel > 0 ? ` · OT-${this.overtimeLevel} ×${(1 + 0.5 * this.overtimeLevel).toFixed(1)}` : ''} → 幕预算补满 · 1UP ${this.oneUpQuotaLeft}/${this.oneUpQuotaTotal} · 托管 ${this.autopilotQuotaLeft}/${this.autopilotQuotaTotal}]`);
  }

  /** Act phase pressure: elite phase + overtime escalate enemies without breaking bullet caps. */
  setActContext(actNumber: number, overtimeLevel: number, elitePressure: boolean): void {
    this.actNumber = Math.max(1, actNumber);
    this.overtimeLevel = Math.max(0, overtimeLevel);
    this.elitePressure = elitePressure;
    this.recomputeModifiers();
  }

  private refreshMinuteWindows(now: number): void {
    const caps = CATEGORY_CAPS[this.spec.id];
    for (let i = 0; i < CATEGORY_KEYS.length; i++) {
      const key = CATEGORY_KEYS[i];
      const c = this.categories[key];
      if (now - c.minuteStartMs >= 60000) {
        c.minuteStartMs = now;
        c.minuteBudget = caps[key].minuteBudget;
      }
    }
  }

  private recordStageDanger(stageId: string, danger: number, died: boolean): void {
    const p = this.activeProfile();
    const entry = p.stageDangerMap[stageId] ?? { danger: 0.3, runs: 0, deaths: 0 };
    entry.danger = clamp(entry.danger * 0.75 + danger * 0.25, 0, 1);
    entry.runs += 1;
    if (died) entry.deaths += 1;
    p.stageDangerMap[stageId] = entry;
  }

  /* ---------------------------------------------------------------- */
  /*  Telemetry increment hooks (zero allocations)                     */
  /* ---------------------------------------------------------------- */

  noteKill(weight = 1): void {
    this.telemetry.kills += weight;
    // V3: per-second intake cap — one-second mass slaying can no longer instantly
    // flood the budget (the old +2.6×rewardMult per kill snowballed at 10+ kills/s).
    const now = this.scene?.time.now ?? 0;
    if (now - this.killBudgetWindowStart >= 1000) {
      this.killBudgetWindowStart = now;
      this.killBudgetAccum = 0;
    }
    const gain = 2.6 * this.modifiers.rewardMult;
    const used = Math.min(gain, Math.max(0, KILL_BUDGET_PER_SEC - this.killBudgetAccum));
    this.killBudgetAccum += used;
    this.budget = Math.min(this.budgetMax, this.budget + used);
  }

  /**
   * V3: records real survival time from "entered the arena (damage unlocked)"
   * to "destroyed", split by mob vs heavy/elite class — the heart of the TTK
   * closed-loop controller.
   */
  noteEnemyTtl(ttlMs: number, heavy: boolean): void {
    if (!Number.isFinite(ttlMs) || ttlMs < 0 || ttlMs > 60000) return;
    this.telemetry.enemyTtlSumMs += ttlMs;
    this.telemetry.enemyTtlCount += 1;
    if (heavy) {
      this.telemetry.heavyTtlSumMs += ttlMs;
      this.telemetry.heavyTtlCount += 1;
    }
    this.windowTtlSumMs += ttlMs;
    this.windowTtlCount += 1;
    if (heavy) {
      this.windowHeavyTtlSumMs += ttlMs;
      this.windowHeavyTtlCount += 1;
    }
  }

  /** V3: a player hit was blocked by entry armour (fire overflow indicator). */
  noteEntryArmorHit(): void {
    this.telemetry.offscreenBlockedHits += 1;
  }

  /** V3: OVERDRIVE just activated — primes the REWARD_WAVE counter-tactic. */
  noteOverdriveBurst(): void {
    this.overdriveFlashMs = 6000;
  }

  /** V3: AI copilot just deployed — primes the REWARD_WAVE counter-tactic. */
  noteCopilotBurst(): void {
    this.copilotFlashMs = 6000;
  }

  /** V3: public decision-log hook (used by StageDirector fast-forward etc.). */
  logDecision(text: string): void {
    this.pushLog(text);
  }

  /** V3: pending reward-wave request, consumed exactly once by GameScene. */
  consumeRewardWaveRequest(): '' | 'heavy' | 'bounty' {
    const req = this.rewardWaveRequest;
    this.rewardWaveRequest = '';
    return req;
  }

  /** V3 stomp urgency (0..1) — StageDirector shrinks wave breathing gaps with it. */
  get stompUrgency(): number {
    return this.stompScore;
  }

  get counterTactic(): CounterTactic {
    return this.tactic;
  }

  noteGraze(): void {
    // Telemetry isolation: autopilot pauses graze evaluation; copilot-era graze counts at 0.35 weight.
    if (this.telemetry.autopilotActive) return;
    this.telemetry.graze += this.telemetry.copilotActive ? 0.35 : 1;
  }

  noteDamage(nowMs: number): void {
    // Autopilot emergency saves / AI-piloted dodges must never pollute player damage telemetry.
    if (this.telemetry.autopilotActive) return;
    this.telemetry.damageEvents += 1;
    this.damageTimes[this.damageCursor] = nowMs;
    this.damageCursor = (this.damageCursor + 1) % this.damageTimes.length;
    this.damageTotal += 1;
    this.stageDangerSample += 0.25;
    this.tension = clamp(this.tension + 0.18, 0, 1);
  }

  /** Called by GameScene with primitive telemetry each frame. */
  syncTelemetry(
    nowMs: number, lives: number, bombs: number, bombCharge: number,
    weaponLevel: number, weaponType: WeaponType, powerBoost: boolean,
    combo: number, comboActive: boolean, bossActive: boolean,
    bossHpRatio: number, bossElapsedMs: number, expectedBossMs: number,
    autopilotActive = false, copilotActive = false,
    playerPower = 1, activeEnemyCount = 0, emptyScreenMs = 0,
    playerX = -1, playerY = -1,
  ): void {
    const t = this.telemetry;
    t.lives = lives;
    t.bombs = bombs;
    t.bombCharge = bombCharge;
    t.weaponLevel = weaponLevel;
    t.weaponType = weaponType;
    t.powerBoost = powerBoost;
    t.combo = combo;
    t.comboActive = comboActive;
    t.bossActive = bossActive;
    t.bossHpRatio = bossHpRatio;
    t.bossElapsedMs = bossElapsedMs;
    t.expectedBossMs = expectedBossMs;
    t.autopilotActive = autopilotActive;
    t.copilotActive = copilotActive;
    // ---- V3 world snapshot + position hot-zone sampling ----
    if (playerPower > 0) {
      t.playerEstimatedDps = playerPower;
      this.playerPowerEstimate = clamp(playerPower, 0.35, 24);
    }
    t.activeEnemyCount = activeEnemyCount;
    t.emptyScreenMs = emptyScreenMs;
    if (playerX >= 0 && !autopilotActive) {
      const dtMs = this.lastZoneAtMs < 0 ? 0 : clamp(nowMs - this.lastZoneAtMs, 0, 250);
      this.lastZoneAtMs = nowMs;
      if (dtMs > 0) {
        this.zoneWindowMs += dtMs;
        const zone = playerX < GAME_WIDTH * 0.34 ? 0 : playerX > GAME_WIDTH * 0.66 ? 2 : 1;
        this.zoneMs[zone] += dtMs;
        if (playerY > GAME_HEIGHT * 0.66) this.bottomCampMs += dtMs;
      }
    }
  }

  /* ---------------------------------------------------------------- */
  /*  Inner loop — fixed 2.0s sampling                                 */
  /* ---------------------------------------------------------------- */

  private recentDamageCount(nowMs: number): number {
    let n = 0;
    for (let i = 0; i < this.damageTimes.length; i++) {
      if (nowMs - this.damageTimes[i] <= DAMAGE_WINDOW_MS) n += 1;
    }
    return n;
  }

  private sample(): void {
    if (!this.runActive || !this.scene) return;
    const now = this.scene.time.now;
    const t = this.telemetry;
    const dt = SAMPLE_MS / 1000;
    const spec = this.spec;

    // 0. V3 closed-loop TTK processing (fresh stompScore before skill scoring)
    this.processTtkWindow();

    // 1. Telemetry normalization (kills/sec, combo ratio, graze/sec, safety, resources, boss DPS)
    const killRate = Math.max(0, t.kills - this.lastSampleKills) / dt;
    this.lastSampleKills = t.kills;
    const grazeRate = Math.max(0, t.graze - this.lastSampleGraze) / dt;
    this.lastSampleGraze = t.graze;
    const recentHits = this.recentDamageCount(now);
    const telemetryPaused = t.autopilotActive;

    // V3: OVERDRIVE / copilot "just fired up" flash decay + position hot-zone ratios
    this.overdriveFlashMs = Math.max(0, this.overdriveFlashMs - SAMPLE_MS);
    this.copilotFlashMs = Math.max(0, this.copilotFlashMs - SAMPLE_MS);
    const zoneWin = Math.max(1, this.zoneWindowMs);
    const bottomRatio = this.bottomCampMs / zoneWin;
    const leftRatio = this.zoneMs[0] / zoneWin;
    const centerRatio = this.zoneMs[1] / zoneWin;
    const rightRatio = this.zoneMs[2] / zoneWin;
    t.bottomCampRatio = clamp(bottomRatio, 0, 1);
    t.zoneBias = clamp(rightRatio - leftRatio, -1, 1);
    this.emptyScore = clamp(t.emptyScreenMs / 2500, 0, 1);

    if (!telemetryPaused) {
      // V3: kill-rate reference ceiling scales with act number / overtime / troop
      // density — clearing a dense late-act swarm no longer reads the same as
      // clearing a 3-scout warmup line.
      const killCap = clamp(
        1.8 + 0.35 * (this.actNumber - 1) + 0.45 * Math.min(4, this.overtimeLevel)
          + 1.2 * (this.modifiers.spawnRateMult - 1),
        1.8, 5.2,
      );
      const killScore = clamp(killRate / killCap, 0, 1);
      const comboRatio = clamp(t.combo / 18, 0, 1) * (t.comboActive ? 1 : 0.55);
      // V3: enemies dying faster than the target TTK makes grazeRate ≈ 0 a STOMP
      // signature, not a skill deficit — score the high-control read instead of
      // punishing the player for over-killing.
      const grazeScore = Math.max(clamp(grazeRate / 3.0, 0, 1), this.stompScore * 0.9);
      const safetyScore = clamp(1 - recentHits / 4, 0, 1);
      const resourceScore = clamp((t.lives / Math.max(1, spec.lives)) * 0.55 + (t.bombs / Math.max(1, spec.bombs)) * 0.25 + (t.weaponLevel / 6) * 0.20, 0, 1);
      const bossDps = t.bossActive
        ? clamp((1 - t.bossHpRatio) / Math.max(0.25, t.bossElapsedMs / Math.max(1, t.expectedBossMs)), 0, 1.25)
        : 0.5;

      const rawSkill = 0.24 * killScore + 0.20 * comboRatio + 0.16 * grazeScore
        + 0.18 * safetyScore + 0.12 * resourceScore + 0.10 * clamp(bossDps, 0, 1);
      this.liveSkill = clamp(this.liveSkill + (rawSkill - this.liveSkill) * EWMA_LIVE_ALPHA, 0, 1);

      const tensionRaw = clamp(
        0.16 + 0.32 * (1 - safetyScore) + 0.20 * (1 - resourceScore)
        + 0.14 * (t.bossActive ? 1 : 0) + 0.10 * (1 - this.liveSkill)
        + (this.phase === 'PEAK' ? 0.12 : 0),
        0, 1,
      );
      this.tension = clamp(this.tension + (tensionRaw - this.tension) * EWMA_TENSION_ALPHA, 0, 1);

      // Weapon usage sampling for outer profile
      const wi = t.weaponType === 'red' ? 0 : t.weaponType === 'blue' ? 1 : 2;
      this.lastSampleWeapons[wi] += 1;
      this.sampleCount += 1;
    }

    // 2. Pity timers & loot budget replenishment
    this.sinceUpgradeMs += SAMPLE_MS;
    this.sinceSustainMs += SAMPLE_MS;
    this.sinceSupportMs += SAMPLE_MS;
    this.rescueDropCooldown = Math.max(0, this.rescueDropCooldown - SAMPLE_MS);
    this.budgetMax = 120 * this.modifiers.rewardMult;
    this.budget = Math.min(this.budgetMax, this.budget + (this.phase === 'RELAX' ? 11 : 4.5) * this.modifiers.rewardMult);

    // 3. FlowPhase state machine & minute budget windows
    this.lastPhaseBeforeSample = this.phase;
    this.phaseRemainingMs -= SAMPLE_MS;
    this.updateFlowPhase(now, recentHits);
    this.refreshMinuteWindows(now);
    if (this.phase === 'RELAX' && this.lastPhaseBeforeSample !== 'RELAX') {
      // V3: the loot shower only fires after a REAL pressure peak — empty-screen
      // mop-up phases no longer hand out free reward rains.
      if (this.tensionPeakSinceRelax >= RELAX_SHOWER_PEAK_THRESHOLD) {
        this.relaxShowerPending = true;
        this.pushLog(`[赏金期开启：真实高压峰值 ${this.tensionPeakSinceRelax.toFixed(2)} → 战利品雨放行]`);
      } else {
        this.pushLog('[赏金期开启：空屏割草无真实高压 → 跳过战利品雨]');
      }
      this.tensionPeakSinceRelax = 0;
    } else {
      this.tensionPeakSinceRelax = Math.max(this.tensionPeakSinceRelax, this.tension);
    }

    // 4. Recompute adaptive global intensity + modifiers (V3 PI closed loop inside)
    this.intensity = this.computeIntensity();
    this.recomputeModifiers();

    // 5. V3 dynamic tactical counter (every 8~12s) + reward-wave requests
    this.evaluateTactic(now, bottomRatio, centerRatio, leftRatio + rightRatio);
  }

  /**
   * V3: consumes the 2s TTK window → stomp/empty scoring + PI update.
   * err > 0 means enemies die FASTER than the target TTK (raise meatiness);
   * err < 0 means the player is struggling (soften).
   */
  private processTtkWindow(): void {
    const n = this.windowTtlCount;
    if (n > 0) {
      const heavyShare = clamp(this.windowHeavyTtlCount / n, 0, 1);
      const diffT = this.spec.id === 'easy' ? 1.1 : this.spec.id === 'hard' ? 0.9 : 1;
      const target = (TARGET_TTL_LIGHT_MS * (1 - heavyShare) + TARGET_TTL_HEAVY_MS * heavyShare) * diffT;
      const avg = this.windowTtlSumMs / n;
      const err = (target - avg) / target;
      if (n >= TTK_MIN_SAMPLES && Math.abs(err) > PI_ERROR_DEADBAND) {
        this.ttkIntegral = clamp(this.ttkIntegral + err * PI_INTEGRAL_GAIN, -0.6, 1.8);
      }
      this.ttkPiTerm = clamp(0.40 * err + this.ttkIntegral, -0.55, 2.4);
      this.lastAvgTtlMs = avg;
      this.lastTargetTtlMs = target;
      // Explainable decision log when the PI dial materially moves.
      if (this.ttkPiTerm - this.lastLoggedPi > 0.28 && avg < target * 0.75) {
        this.pushLog(`[TTK ${(avg / 1000).toFixed(2)}s 过快 → 敌机肉度抬升 ×${this.hpMultPreview().toFixed(1)}]`);
        this.lastLoggedPi = this.ttkPiTerm;
      } else if (this.lastLoggedPi - this.ttkPiTerm > 0.3) {
        this.pushLog(`[TTK ${(avg / 1000).toFixed(2)}s 偏慢 → 敌机肉度回调 ×${this.hpMultPreview().toFixed(1)}]`);
        this.lastLoggedPi = this.ttkPiTerm;
      }
      this.stompScore = clamp(1 - avg / (target * 1.4), 0, 1);
    } else {
      // No fresh kills this window: relax the stomp read, keep the PI converged.
      this.stompScore = Math.max(0, this.stompScore - 0.2);
    }
    this.windowTtlSumMs = 0;
    this.windowTtlCount = 0;
    this.windowHeavyTtlSumMs = 0;
    this.windowHeavyTtlCount = 0;
  }

  /** V3: what enemyHpMult the current PI + power state converges to (for logs). */
  private hpMultPreview(): number {
    const base = this.phase === 'RESCUE' ? RESCUE_SPEC : PHASE_SPECS[this.phase];
    const powerK = Math.pow(clamp(this.playerPowerEstimate, 0.35, 24), 0.72);
    const raw = base.enemyHp * powerK * (1 + this.ttkPiTerm) * (0.92 + 0.08 * this.intensity);
    return clamp(raw, this.spec.hpClamp[0], this.spec.hpClamp[1]);
  }

  /** V3: concurrent T3 (重装强化) ceiling scales with player power + live skill. */
  private t3ActiveCap(): number {
    const d = this.spec.id;
    const pk = clamp((this.playerPowerEstimate - 1) / 9, 0, 1);
    const sk = clamp((this.liveSkill - 0.45) / 0.45, 0, 1);
    const k = clamp(0.5 * pk + 0.5 * sk, 0, 1);
    const base = d === 'easy' ? 2 : d === 'hard' ? 4 : 3;
    const span = d === 'easy' ? 1 : d === 'hard' ? 3 : 2;
    return base + Math.round(span * k);
  }

  /** V3: every 8~12s re-reads the player's behaviour and flips the counter-tactic. */
  private evaluateTactic(now: number, bottomRatio: number, centerRatio: number, sideRatio: number): void {
    if (now < this.tacticNextAt) {
      this.maybeRequestRewardWave(now);
      return;
    }
    this.tacticNextAt = now + 8000 + Math.random() * 4000;
    const t = this.telemetry;
    let next: CounterTactic = 'NONE';
    if (this.overdriveFlashMs > 0 || this.copilotFlashMs > 0) {
      // 玩家刚开启 OVERDRIVE / AI_COPILOT：不压制也不空屏，立刻补刷高价值赏金编队
      next = 'REWARD_WAVE';
    } else if (bottomRatio >= 0.5 && centerRatio >= 0.45 && sideRatio < 0.42) {
      // 长期缩在中路底部 → 左右侧翼/斜角俯冲编队逼活跃走位
      next = 'FLANK_RAID';
    } else if (t.weaponType === 'blue') {
      // 直线穿透激光扫场 → 横向高速散开编队，让直穿炮不再一穿五
      next = 'AGILE_SWEEP';
    } else if (t.weaponType === 'purple' || (t.weaponType === 'red' && t.weaponLevel >= 4)) {
      // 紫电追踪 / 宽散弹割草 → 提升护盾重甲舰/地面堡垒比例，鼓励集火破盾
      next = 'ARMOR_WALL';
    } else if (bottomRatio >= 0.62) {
      next = 'FLANK_RAID';
    }
    if (next !== this.tactic) {
      this.tactic = next;
      if (next === 'AGILE_SWEEP') this.pushLog('[识别直线激光割草 → 切入敏捷散开编队]');
      else if (next === 'FLANK_RAID') this.pushLog('[识别中路底部蹲守 → 切入侧翼反蹲编队]');
      else if (next === 'ARMOR_WALL') this.pushLog('[识别追踪/宽散弹割草 → 提升重甲护盾编队]');
      else if (next === 'REWARD_WAVE') this.pushLog('[爆发火力开启 → 补刷高价值赏金编队]');
      else this.pushLog('[反制解除 → 回归常规波次组合]');
    }
    // Reward waves (celebration / dominating bounty) may fire inside any window.
    this.maybeRequestRewardWave(now);
    // Hot-zone window resets for the next tactic period.
    this.zoneMs.fill(0);
    this.bottomCampMs = 0;
    this.zoneWindowMs = 0;
  }

  /** V3: primes a reward-wave request (celebration / dominating bounty counter). */
  private maybeRequestRewardWave(now: number): void {
    if (this.rewardWaveRequest || now - this.lastRewardWaveAt < 9000) return;
    if (this.overdriveFlashMs > 0 || this.copilotFlashMs > 0) {
      this.rewardWaveRequest = 'heavy';
      this.lastRewardWaveAt = now;
      this.overdriveFlashMs = 0;
      this.copilotFlashMs = 0;
      return;
    }
    // 碾压态：少送狂暴，改为刷出赏金精英反制波让爆发火力有的放矢
    if (this.liveSkill > 0.80 && this.telemetry.weaponLevel >= 5 && this.stompScore > 0.6 && Math.random() < 0.30) {
      this.rewardWaveRequest = 'bounty';
      this.lastRewardWaveAt = now;
    }
  }

  private computeIntensity(): number {
    const spec = this.spec;
    const p = this.activeProfile();
    const historyTerm = this.profile.lockedCurve ? 0 : clamp((p.historicalSkillEWMA - 0.5) * 0.30, -0.10, 0.16);
    const biasTerm = this.profile.lockedCurve ? 0 : p.tuningBias;
    // V2 #8: the persisted manual stance quietly shifts the recursion baseline too
    // (on top of the explicit per-act strength multiplier), so repeated choices
    // over many runs genuinely teach the director the player's flow preference.
    const prefTerm = this.profile.lockedCurve ? 0 : clamp(this.preferenceValue * 0.06, -0.06, 0.06);
    // Outer loop streaks & boss lethality feedback: win streaks push slightly harder, loss streaks/boss walls ease off.
    const streakTerm = this.profile.lockedCurve
      ? 0
      : clamp(p.clearStreak * 0.015 - p.failStreak * 0.025, -0.09, 0.06);
    const bossTerm = this.profile.lockedCurve ? 0 : -this.bossCaution * 0.07;
    const skillTerm = (this.liveSkill - 0.5) * 0.36;
    // V3: high-control / stomp read (waves wiped far below target TTK) actively
    // raises pressure and StageDirector shrinks breathing gaps with it.
    const stompTerm = this.stompScore * 0.10;
    const raw = spec.baseAggression + historyTerm + biasTerm + prefTerm + skillTerm + streakTerm + bossTerm + stompTerm;
    return clamp(raw, spec.clampMin, spec.clampMax);
  }

  private updateFlowPhase(now: number, recentHits: number): void {
    const inDanger = this.telemetry.lives <= 1 && recentHits >= 2;
    const rescueAllowed = this.rescueUsedThisStage < this.spec.rescueMaxPerStage
      && now - this.lastRescueAt >= this.spec.rescueCooldownMs;

    if (this.phase === 'RESCUE') {
      if (this.phaseRemainingMs <= 0) {
        this.phase = this.phaseBeforeRescue;
        this.phaseRemainingMs = 8000;
        this.pushLog('[救场结束 -> 恢复战场节奏]');
      }
      return;
    }

    if (inDanger && rescueAllowed) {
      this.phaseBeforeRescue = this.phase;
      if (this.phase === 'RELAX') this.relaxShowerPending = false;
      this.phase = 'RESCUE';
      this.phaseRemainingMs = 4000 + Math.random() * 2000;
      this.rescueUsedThisStage += 1;
      this.lastRescueAt = now;
      this.sinceSupportMs = 0;
      this.pushLog('[检测到濒危 -> 启动救场：空袭支援权重 x3]');
      return;
    }

    if (this.phaseRemainingMs > 0) return;
    if (this.phase === 'BUILD_UP') {
      this.phase = 'PEAK';
      const scale = this.stageDangerWarned ? 0.85 : 1;
      this.phaseRemainingMs = (8000 + Math.random() * 6000) * scale;
      this.pushLog('[蓄势完成 -> 切入 PEAK 精英压制]');
    } else if (this.phase === 'PEAK') {
      this.phase = 'RELAX';
      this.phaseRemainingMs = 5000 + Math.random() * 3000;
      this.budget = Math.min(this.budgetMax + 60, this.budget + 36);
      this.pushLog('[PEAK 结束 -> 切入 RELAX 赏金期]');
    } else {
      this.phase = 'BUILD_UP';
      this.phaseRemainingMs = 12000 + Math.random() * 8000;
      this.relaxShowerPending = false;
      this.pushLog('[赏金期结束 -> 恢复 BUILD_UP 施压]');
    }
  }

  private recomputeModifiers(): void {
    const spec = this.spec;
    const base = this.phase === 'RESCUE' ? RESCUE_SPEC : PHASE_SPECS[this.phase];
    // Difficulty clamp governs the global intensity; individual multipliers keep safe envelopes.
    const m = this.modifiers;
    const ot = Math.min(6, this.overtimeLevel);
    // V2 #8: explicit per-act stance from the manual preference window.
    const biasStrength = this.actBiasChoice === 'lower' ? 0.85 : this.actBiasChoice === 'raise' ? 1.07 : 1;
    m.spawnRateMult = clamp(
      base.spawnRate * (0.72 + 0.28 * this.intensity) * (1 + 0.03 * ot) * biasStrength,
      Math.max(0.65, spec.clampMin * 0.8),
      Math.min(1.75, spec.clampMax * 1.05),
    );
    // Bullet speed / fire rate hard caps are NEVER raised by act pressure or overtime (fairness).
    m.bulletSpeedMult = clamp(base.bulletSpeed * (0.88 + 0.12 * this.intensity), 0.82, BULLET_SPEED_CAP[spec.id]);
    m.fireRateMult = clamp(
      base.fireRate * (0.78 + 0.22 * this.intensity) * (this.actBiasChoice === 'lower' ? 0.92 : 1),
      0.68,
      FIRE_RATE_CAP[spec.id],
    );
    // V3 closed loop: base phase HP × player-power feed-forward (power^0.72 —
    // the player still FEELS the power fantasy) × PI correction from real TTK
    // error (dying too fast → meatier; struggling → softer). Fairness floor:
    // bullet caps / bullet-speed caps are untouched — only new spawns get HP.
    const powerK = Math.pow(clamp(this.playerPowerEstimate, 0.35, 24), 0.72);
    m.enemyHpMult = clamp(
      base.enemyHp * powerK * (1 + 0.04 * ot) * biasStrength
        * (1 + this.ttkPiTerm) * (0.92 + 0.08 * this.intensity),
      spec.hpClamp[0],
      spec.hpClamp[1],
    );
    m.eliteChance = clamp(
      base.eliteChance * (0.7 + 0.45 * this.intensity) + (this.elitePressure ? 0.14 : 0) + 0.04 * ot,
      0,
      0.48,
    );
    m.rewardMult = clamp(
      base.reward * (this.phase === 'RELAX' ? 1.25 : 1) * (this.actBiasChoice === 'lower' ? 1.18 : 1),
      0.8,
      2.2,
    );

    // ---- V2 #5: AI-controlled buff persistence ----
    const t = this.telemetry;
    const frustrated = this.phase === 'RESCUE' || this.tension > 0.62 || t.lives <= 1;
    const dominating = this.liveSkill > 0.80 && t.weaponLevel >= 5;
    m.buffDurationMult = frustrated
      ? clamp(1.15 + 0.15 * clamp((this.tension - 0.5) / 0.5, 0, 1), 1.15, 1.30)
      : dominating
        ? clamp(0.90 - 0.12 * clamp((this.liveSkill - 0.80) / 0.20, 0, 1), 0.78, 0.90)
        : 1;

    // ---- V2 #5: AI-controlled enemy missile homing + aim scatter ----
    const struggling = this.phase === 'RESCUE' || spec.id === 'easy' || this.liveSkill < 0.42 || t.lives <= 1;
    const cruising = this.liveSkill > 0.72 && (this.phase === 'PEAK' || spec.id === 'hard');
    if (struggling) {
      // 险象环生的擦弹体验：导弹转弯更慢、瞄准自带 ±10°~18° 散偏，但绝不保证命中。
      const k = clamp(this.liveSkill / 0.42, 0, 1);
      m.enemyMissileTurnRateMult = 0.55 + 0.20 * k;
      m.aimScatterDeg = 18 - 8 * k;
    } else if (cruising) {
      // 游刃有余：转弯加速、散偏收敛，但上限仍被 ENEMY_MISSILE_MAX_TURN 卡死。
      const k = clamp((this.liveSkill - 0.72) / 0.28, 0, 1);
      m.enemyMissileTurnRateMult = clamp(1.0 + 0.35 * k, 1.0, 1.35);
      m.aimScatterDeg = clamp(5 - 3 * k, 2, 5);
    } else {
      m.enemyMissileTurnRateMult = 0.85;
      m.aimScatterDeg = 7;
    }
    if (this.actBiasChoice === 'raise') m.aimScatterDeg = clamp(m.aimScatterDeg - 1, 2, 18);
    else if (this.actBiasChoice === 'lower') m.aimScatterDeg = clamp(m.aimScatterDeg + 2, 2, 18);

    this.computeArtillery();
    this.budgetMax = 120 * m.rewardMult;
  }

  /**
   * Boss 军火库 artillery envelope: boss/mini-boss persistence (HP, armour
   * regeneration at phase transitions, phase pacing) and trajectory shaping
   * (sine amplitude/frequency, cluster split delay, laser sweep speed) all
   * follow the AI Director's live skill read, flow phase, difficulty clamps
   * and the player's per-act 降压/维持/加压 stance.
   */
  private computeArtillery(): void {
    const art = this.artillery;
    const specId = this.spec.id;
    const skill = clamp(this.liveSkill, 0, 1);
    const t = this.telemetry;
    const struggling = this.phase === 'RESCUE' || t.lives <= 1;
    const raise = this.actBiasChoice === 'raise';
    const lower = this.actBiasChoice === 'lower';

    // --- persistence: HP envelope per difficulty (V3: bossHpMult follows
    // playerPower^0.68 so endgame bosses stay epic against god builds — never a
    // 3-second melt, never a 2-minute scrape) ---
    const powerBoss = Math.pow(clamp(this.playerPowerEstimate, 0.35, 24), 0.68);
    const hpBase = (specId === 'easy' ? 0.86 : specId === 'hard' ? 1.0 : 0.92)
      * (0.82 + 0.18 * skill) * powerBoss;
    let hp = hpBase * (raise ? 1.1 : lower ? 0.87 : 1);
    if (struggling) hp *= 0.85;
    art.bossHpMult = clamp(hp, this.spec.bossHpClamp[0], this.spec.bossHpClamp[1]);

    // --- armour / shield regeneration at phase transitions (dominators only) ---
    let regen = clamp((skill - 0.6) * 0.11, 0, 0.05) * (raise ? 1.35 : lower ? 0.5 : 1);
    if (struggling) regen = 0;
    art.bossRegenFrac = regen;

    // --- phase pacing: quicker re-engagement for dominators ---
    let pace = clamp(1.14 - 0.22 * skill, 0.85, 1.18) * (raise ? 0.9 : lower ? 1.1 : 1);
    if (struggling) pace = Math.min(1.2, pace * 1.12);
    art.phasePaceMult = clamp(pace, 0.82, 1.24);

    // --- trajectory shaping ---
    const stanceAmp = raise ? 1.1 : lower ? 0.86 : 1;
    art.sineAmpMult = clamp((0.9 + 0.28 * skill) * stanceAmp, 0.7, 1.4);
    art.sineFreqMult = clamp((0.88 + 0.24 * skill) * (raise ? 1.06 : lower ? 0.92 : 1), 0.72, 1.34);
    art.clusterDelayMult = clamp(
      (1.08 - 0.2 * skill) * (raise ? 0.85 : lower ? 1.2 : 1) * (struggling ? 1.15 : 1),
      0.75, 1.4,
    );
    art.laserSweepMult = clamp((0.82 + 0.4 * skill) * (raise ? 1.15 : lower ? 0.8 : 1), 0.65, 1.4);
  }

  /* ---------------------------------------------------------------- */
  /*  V2: player stance / enemy tiers / blitz / shields                */
  /* ---------------------------------------------------------------- */

  /** Records a manual per-act difficulty stance (persisted across runs). */
  notePreference(choice: DifficultyPreference, record = true): void {
    this.pendingBias = choice;
    if (record) {
      const b = this.profile.playerPreferenceBias;
      if (choice === 'lower') b.easier += 1;
      else if (choice === 'raise') b.harder += 1;
      else b.maintain += 1;
      this.saveProfile();
    }
    const label = choice === 'lower' ? '降低压力' : choice === 'raise' ? '提高挑战' : 'AI 维持';
    this.pushLog(`[玩家表态：${label} → 写入 playerPreferenceBias]`);
  }

  /** Rolling value in [-1, 1]: negative = prefers easier, positive = prefers harder. */
  get preferenceValue(): number {
    const b = this.profile.playerPreferenceBias;
    const total = b.easier + b.maintain + b.harder;
    if (total <= 0) return 0;
    return clamp((b.harder - b.easier) / total, -1, 1);
  }

  get playerPreferenceBias(): { easier: number; maintain: number; harder: number } {
    return this.profile.playerPreferenceBias;
  }

  /** The stance currently shaping the live act (consumed from the previous prompt). */
  get actBias(): DifficultyPreference {
    return this.actBiasChoice;
  }

  /** Score multiplier contributed by the manual stance for the live act. */
  actScoreBiasMult(): number {
    return this.actBiasChoice === 'lower' ? 0.85 : this.actBiasChoice === 'raise' ? 1.35 : 1;
  }

  /** Rare/epic perk weight multiplier from the manual stance. */
  perkRareWeightMult(): number {
    return this.actBiasChoice === 'raise' ? 1.6 : this.actBiasChoice === 'lower' ? 0.85 : 1;
  }

  /** Extra awaken charge per crystal while the player asked for more challenge. */
  actAwakenBonus(): number {
    return this.actBiasChoice === 'raise' ? 1 : 0;
  }

  /** Blitz squads planned for the live act (0~2), driven by difficulty + stance. */
  get blitzPlannedThisAct(): number {
    return this.blitzPlanned;
  }

  get blitzTriggeredThisAct(): number {
    return this.blitzTriggered;
  }

  noteBlitzTriggered(): void {
    this.blitzTriggered += 1;
    this.pushLog('[导演调度：突袭部队（Blitz Squad）切入战场]');
  }

  private planBlitz(): void {
    const d = this.spec.id;
    const ot = this.overtimeLevel > 0;
    let first = d === 'hard' ? 0.95 : d === 'easy' ? 0.6 : 0.82;
    let second = d === 'hard' ? 0.55 : d === 'easy' ? 0.2 : 0.38;
    if (ot) {
      first += 0.1;
      second += 0.15;
    }
    if (this.actBiasChoice === 'raise') {
      first += 0.25;
      second += 0.3;
    } else if (this.actBiasChoice === 'lower') {
      first -= 0.3;
      second -= 0.25;
    }
    let n = 0;
    if (Math.random() < clamp(first, 0.15, 0.98)) n += 1;
    if (n > 0 && Math.random() < clamp(second, 0.05, 0.9)) n += 1;
    this.blitzPlanned = n;
    this.blitzTriggered = 0;
  }

  /**
   * V2 #6: assigns an enemy weapon-reinforcement tier (T1 常规 / T2 强化双联 /
   * T3 重装分裂或穿透光束). Strictly clamped by player weapon level, act number,
   * liveSkill and difficulty — a Lv.1 opening can never face a T3 wall.
   * V3: the concurrent T3 cap is dynamic (power-linked, see t3ActiveCap) and the
   * global enemy-bullet soft cap still gates every volley, so the widened ladder
   * never floods the screen beyond the fair envelope.
   */
  assignEnemyTier(minTier: 1 | 2 | 3 = 1): 1 | 2 | 3 {
    const t = this.telemetry;
    const act = this.actNumber;
    const ot = this.overtimeLevel;
    const specId = this.spec.id;
    const skill = this.liveSkill;
    let t2 = 0.08
      + (t.weaponLevel >= 2 ? 0.12 : 0)
      + (act >= 2 ? 0.08 : 0)
      + (ot > 0 ? 0.10 : 0)
      + (specId === 'hard' ? 0.10 : 0);
    let t3 = 0;
    if (t.weaponLevel >= 4 && (act >= 2 || ot > 0) && skill > 0.55 && this.t3Active < this.t3ActiveCap()) {
      t3 = 0.05
        + clamp((skill - 0.55) / 0.45, 0, 1) * 0.22
        + (specId === 'hard' ? 0.07 : 0)
        + (act >= 3 ? 0.05 : 0);
    }
    if (this.actBiasChoice === 'raise') {
      t2 += 0.08;
      t3 += 0.05;
    } else if (this.actBiasChoice === 'lower') {
      t2 *= 0.5;
      t3 *= 0.4;
    }
    t2 = clamp(t2, 0, 0.75);
    t3 = clamp(t3, 0, 0.35);
    let tier: 1 | 2 | 3 = 1;
    const r = Math.random();
    if (r < t3) tier = 3;
    else if (r < t3 + t2) tier = 2;
    if (tier < minTier) tier = minTier;
    if (tier === 3) this.t3Active += 1;
    this.lastAssignedTier = tier;
    return tier;
  }

  noteEnemyTierRemoved(tier: number): void {
    if (tier === 3 && this.t3Active > 0) this.t3Active -= 1;
  }

  get activeT3Count(): number {
    return this.t3Active;
  }

  /** Shield HP by target class, AI-regulated (difficulty + liveSkill + stance). */
  enemyShieldHp(target: EnemyShieldTarget): number {
    const base = target === 'fortress' ? 13 : target === 'miniboss' ? 16 : target === 'blitz' ? 6 : 7;
    const diff = this.spec.id === 'easy' ? 0.72 : this.spec.id === 'hard' ? 1.22 : 1;
    const skill = 0.85 + 0.30 * clamp(this.liveSkill, 0, 1);
    const stance = this.actBiasChoice === 'raise' ? 1.15 : this.actBiasChoice === 'lower' ? 0.8 : 1;
    return Math.max(3, Math.round(base * diff * skill * stance));
  }

  /** Shield lifetime; frustrated players face shorter enemy shields (破盾抢输出 is easier). */
  enemyShieldTtlMs(): number {
    const base = this.spec.id === 'easy' ? 11500 : this.spec.id === 'hard' ? 8000 : 9500;
    const frustrated = this.phase === 'RESCUE' || this.telemetry.lives <= 1;
    return Math.round(base * (frustrated ? 0.85 : 1) * (this.actBiasChoice === 'raise' ? 1.15 : 1));
  }

  /** Player shield TTL: longer while frustrated (buffDurationMult already encodes it). */
  playerShieldTtlMs(): number {
    return Math.round(26000 * this.modifiers.buffDurationMult);
  }

  /** Chance for a spawned elite to carry a hex shield. */
  enemyEliteShieldChance(): number {
    let c = 0.22 + 0.20 * clamp(this.liveSkill - 0.5, 0, 0.5);
    if (this.actBiasChoice === 'raise') c += 0.12;
    if (this.actBiasChoice === 'lower') c *= 0.5;
    if (this.spec.id === 'easy') c *= 0.7;
    return clamp(c, 0.08, 0.5);
  }

  /** Mini-boss carries a shield from act 2 / overtime / hard. */
  wantsMiniBossShield(act: number, ot: number): boolean {
    return act >= 2 || ot > 0 || this.spec.id === 'hard';
  }

  /** Called once when a new enemy is spawned; returns true to promote it to elite. */
  rollElite(): boolean {
    this.eliteRolls += 1;
    if (this.eliteRolls % 2 === 0) return false; // avoid back-to-back elites
    return Math.random() < this.modifiers.eliteChance;
  }

  /* ---------------------------------------------------------------- */
  /*  Loot budget & explainable drop decisions                         */
  /* ---------------------------------------------------------------- */

  private weightItems: LootKind[] = new Array<LootKind>(16);
  private weightValues = new Float64Array(16);

  private canDrop(kind: LootKind, now: number): boolean {
    const c = this.categories[ITEM_CATEGORY[kind]];
    return now - c.lastMs >= c.cooldownMs && c.actBudget > 0 && c.minuteBudget > 0;
  }

  private commitDrop(kind: LootKind, now: number): void {
    const cat = ITEM_CATEGORY[kind];
    const c = this.categories[cat];
    // Only apply a brief anti-spam cooldown here; full cooldown, pity resets and the 1UP quota
    // are committed in noteLootCollected() so a missed pickup never swallows them.
    // Rare quota-bound drops hold a longer cooldown while still in flight to avoid same-screen duplicates.
    const shortMs = cat === 'aiTactical' ? 8000 : cat === 'oneUp' || cat === 'support' ? MISSED_RARE_COOLDOWN_MS : MISSED_DROP_COOLDOWN_MS;
    c.lastMs = now - Math.max(0, c.cooldownMs - shortMs);
    c.actBudget = Math.max(0, c.actBudget - 1);
    c.minuteBudget = Math.max(0, c.minuteBudget - 1);
    if (kind === 'ONE_UP') this.pendingOneUps += 1;
    if (kind === 'AI_AUTOPILOT') this.pendingAutopilot += 1;
    this.budget = Math.max(0, this.budget - (cat === 'score' ? 6 : 22));
  }

  /** Called by LootSystem when the player picks up an item: applies full cooldown, pity reset and 1UP quota. */
  noteLootCollected(kind: LootKind): void {
    const c = this.categories[ITEM_CATEGORY[kind]];
    if (c) c.lastMs = this.scene?.time.now ?? 0;
    if (kind === 'CRYSTAL_WEAPON' || kind === 'MISSILE_POD' || kind === 'OVERDRIVE') this.sinceUpgradeMs = 0;
    // V3: just-fired-up bursts prime the REWARD_WAVE celebration wave.
    if (kind === 'OVERDRIVE') this.noteOverdriveBurst();
    if (kind === 'AI_COPILOT') this.noteCopilotBurst();
    if (kind === 'SHIELD' || kind === 'REPAIR_KIT' || kind === 'BOMB_CELL') this.sinceSustainMs = 0;
    if (ITEM_CATEGORY[kind] === 'support') {
      this.sinceSupportMs = 0;
      this.rescueDropCooldown = Math.max(this.rescueDropCooldown, 8000);
      if (kind === 'AI_COPILOT') this.pushLog('[拾取 AI 镜像副驾 · 接入协同火力/代拾]');
    }
    if (kind === 'ONE_UP') {
      this.pendingOneUps = Math.max(0, this.pendingOneUps - 1);
      this.oneUpUsed += 1;
    }
    if (kind === 'AI_AUTOPILOT') {
      this.pendingAutopilot = Math.max(0, this.pendingAutopilot - 1);
      this.autopilotUsed += 1;
      this.pushLog(`[拾取 AI 战术托管芯片 → 存入主动槽 · 本局配额 ${this.autopilotQuotaLeft}/${this.autopilotQuotaTotal}]`);
    }
  }

  /** Called by LootSystem when a pickup drifts off-screen uncollected. */
  noteLootMissed(kind: LootKind): void {
    if (kind === 'ONE_UP') {
      if (this.pendingOneUps <= 0) return;
      this.pendingOneUps -= 1;
      this.refundCategoryBudget('oneUp');
      return;
    }
    if (kind === 'AI_AUTOPILOT') {
      if (this.pendingAutopilot <= 0) return;
      this.pendingAutopilot -= 1;
      this.refundCategoryBudget('aiTactical');
      this.pushLog('[AI 托管芯片漏接 · 配额已退还]');
    }
  }

  private refundCategoryBudget(key: CategoryKey): void {
    const c = this.categories[key];
    const caps = CATEGORY_CAPS[this.spec.id][key];
    c.actBudget = Math.min(c.actBudgetMax, c.actBudget + 1);
    c.minuteBudget = Math.min(caps.minuteBudget, c.minuteBudget + 1);
  }

  /** Logged when the player activates the stored tactical autopilot chip. */
  noteAutopilotActivated(durationSec: number): void {
    this.pushLog(`[战术托管启动 · ${durationSec.toFixed(0)}s · 剩余配额 ${this.autopilotQuotaLeft}/${this.autopilotQuotaTotal}]`);
  }

  noteAutopilotEnded(reason: string): void {
    this.pushLog(`[战术托管结束 · ${reason}]`);
  }

  /**
   * Utility-scored, budgeted and cooldown-gated drop decision.
   * Replaces flat randomness: every non-medal drop is explainable through
   * player need, flow phase, enemy prestige, pity timers and difficulty caps.
   */
  decideDrops(ctx: EnemyDropContext, state: PlayerDropState): DropDecision {
    const d = this.dropDecision;
    d.count = 0;
    d.medals = 0;
    d.medalValue = 100;
    d.shower = false;
    d.reason = '';
    if (!this.runActive || !this.scene) return d;

    const now = this.scene.time.now;
    const spec = this.spec;
    const phase = this.phase;
    const profile = this.activeProfile();
    const failStreak = this.profile.lockedCurve ? 0 : clamp(profile.failStreak, 0, 4);
    const clearStreak = this.profile.lockedCurve ? 0 : clamp(profile.clearStreak, 0, 4);
    const bossCaution = this.profile.lockedCurve ? 0 : this.bossCaution;
    const danger = state.recentDamageMs < 7000 || phase === 'RESCUE';
    const dominating = this.liveSkill > 0.80 && state.weaponLevel >= 5;
    const antiFarm = this.rescueDropCooldown > 0;
    const pityWeapon = this.sinceUpgradeMs >= spec.upgradePityMs;
    const pitySustain = this.sinceSustainMs >= spec.sustainPityMs;
    const shower = this.relaxShowerPending || ctx.isElite || ctx.bossPart || ctx.bossKill
      || (phase === 'RELAX' && Math.random() < 0.20);
    this.relaxShowerPending = false;
    d.shower = shower;

    // Always award medals in a shower / RELAX phase; otherwise modest chance
    if (shower) {
      d.medals = 6 + Math.floor(Math.random() * 5); // 6~10 fan medals
    } else if (phase === 'RELAX' || ctx.killValue >= 260 || Math.random() < 0.22 * this.modifiers.rewardMult) {
      d.medals = phase === 'RELAX' ? 2 + Math.floor(Math.random() * 2) : 1;
    }
    d.medalValue = MEDAL_VALUES[Math.min(4, state.medalChain)];

    // Utility weights per candidate item
    let n = 0;
    const add = (kind: LootKind, w: number) => {
      if (w > 0.001 && this.canDrop(kind, now)) {
        this.weightItems[n] = kind;
        this.weightValues[n] = w;
        n += 1;
      }
    };
    const weaponGap = Math.max(0, state.expectedWeaponLevel - state.weaponLevel);
    const sustainMult = (dominating ? 0.3 : 1) * (1 + failStreak * 0.12 + bossCaution * 0.45);
    const supportMult = antiFarm ? 0.35 : 1;
    const riskMult = 1 + clearStreak * 0.06;

    add('CRYSTAL_WEAPON', (1.0 + weaponGap * 1.3 + (pityWeapon ? 2.4 : 0)) * (state.weaponLevel < 6 ? 1 : 0.2 + state.crystalBonus) * (phase === 'RELAX' ? 1.35 : 1) * (1 + state.crystalBonus));
    add('MISSILE_POD', 0.55 * (3 - state.missilePodLevel) * (state.weaponLevel >= 3 ? 1.35 : 0.8) + (pityWeapon ? 0.6 : 0));
    // V3: dominating (碾压态) no longer doubles OVERDRIVE — the player is already
    // raging, so weight drops hard and the director answers with bounty-elite
    // counter waves (see maybeRequestRewardWave) instead of more frenzy.
    add('OVERDRIVE', 0.32 * (!state.overdriveActive ? 1 : 0.1) * (dominating ? 0.35 : 1) * (state.weaponLevel >= 5 ? 1.5 : 1) * riskMult);

    add('SHIELD', (0.55 + (state.shield <= 0 ? 1.25 : 0) + (danger ? 1.9 : 0)) * sustainMult);
    add('REPAIR_KIT', (0.42 + (state.lives < state.maxLives || state.shield <= 0 ? 1.3 : 0) + (danger ? 1.4 : 0) + (pitySustain ? 2.0 : 0)) * sustainMult);
    add('LIFE_SHARD', (0.38 + state.lifeShards * 0.55 + (state.lives <= 2 ? 0.5 : 0)) * sustainMult);
    add('ONE_UP', this.oneUpUsed + this.pendingOneUps < this.oneUpQuotaTotal && state.lives <= 2 && !antiFarm
      ? 0.08 + (state.lives === 1 ? 0.22 : 0) + (ctx.bossKill ? 0.6 : 0) : 0);
    // Never offer bomb charge once the player is already capped at 5 bombs.
    add('BOMB_CELL', state.bombs >= 5 ? 0 : (0.45 + (state.bombs <= 1 ? 1.4 : state.bombs >= 4 ? -0.25 : 0) + (pitySustain ? 0.6 : 0)) * sustainMult);

    add('SUPPORT_WINGMAN', 0.42 * (!state.supportActive ? 1.4 : 0.15) * supportMult * (phase === 'BUILD_UP' ? 1.25 : 1));
    add('SUPPORT_AIRSTRIKE', (0.38 + (danger ? 1.9 : 0) + (ctx.bossPart ? 0.8 : 0) + bossCaution * 0.35) * supportMult);
    add('SUPPORT_ORBITAL', (0.32 + (dominating ? 1.4 : 0) + (ctx.isElite || ctx.bossPart ? 0.9 : 0)) * riskMult);

    // AI mirror copilot: normal rare support weight on Easy/Normal, slightly lower on Hard;
    // boosted in RESCUE or during long support droughts.
    const copilotBase = spec.id === 'hard' ? 0.26 : spec.id === 'normal' ? 0.34 : 0.38;
    const copilotBoost = (phase === 'RESCUE' ? 1.8 : 1)
      * (this.sinceSupportMs >= spec.sustainPityMs ? 1.6 : 1)
      * (state.copilotActive ? 0.22 : 1)
      * (phase === 'BUILD_UP' ? 1.15 : 1);
    add('AI_COPILOT', copilotBase * copilotBoost * supportMult);

    // AI tactical autopilot chip: Easy can encounter it (more when losing/low HP), Normal is very rare,
    // Hard is fixed ultra-low 0.08 with no pity. Hard-capped by whole-run quota + 8s in-flight cooldown.
    const autoQuotaLeft = this.autopilotQuotaTotal - this.autopilotUsed - this.pendingAutopilot;
    let autopilotWeight = 0;
    if (autoQuotaLeft > 0) {
      if (spec.id === 'easy') {
        autopilotWeight = 0.22
          + (profile.failStreak >= 2 ? 0.34 : 0)
          + (state.lives <= 2 ? 0.24 : 0)
          + bossCaution * 0.15;
      } else if (spec.id === 'normal') {
        autopilotWeight = 0.06 + (state.lives <= 1 ? 0.05 : 0);
      } else {
        autopilotWeight = 0.08;
      }
    }
    add('AI_AUTOPILOT', autopilotWeight);

    add('MAGNET', 0.30 * (phase === 'RELAX' ? 2.6 : 1) * (shower ? 1.4 : 1));
    add('CHRONO_CHIP', 0.24 * (danger || state.lives <= 1 ? 2.8 : dominating ? 1.4 : 0.7) * supportMult * (1 + bossCaution * 0.8));

    // Dominating players get fewer defensive drops, more score/risk-reward items
    // (V3: OVERDRIVE is excluded from the frenzy boost — it is already suppressed).
    if (dominating) {
      for (let i = 0; i < n; i++) {
        const k = this.weightItems[i];
        if (ITEM_CATEGORY[k] === 'sustain') this.weightValues[i] *= 0.35;
        if (k === 'SUPPORT_ORBITAL' || k === 'CHRONO_CHIP') this.weightValues[i] *= 1.6;
      }
    }

    // Roll for a core item: guaranteed on shower / pity / elite / boss part, else modest chance
    const baseChance = ctx.isElite || ctx.bossPart || ctx.bossKill ? 1
      : shower ? 0.92
        : pityWeapon || pitySustain ? 0.85
          : clamp(0.10 * this.modifiers.rewardMult + ctx.killValue / 2600, 0.06, 0.40);

    if (n > 0 && Math.random() < baseChance) {
      let total = 0;
      for (let i = 0; i < n; i++) total += this.weightValues[i];
      let pick = Math.random() * total;
      let chosenIdx = n - 1;
      let chosen: LootKind = this.weightItems[n - 1];
      for (let i = 0; i < n; i++) {
        pick -= this.weightValues[i];
        if (pick <= 0) {
          chosenIdx = i;
          chosen = this.weightItems[i];
          break;
        }
      }
      this.commitDrop(chosen, now);
      d.items[0] = chosen;
      d.count = 1;
      // Elites and loot showers may also grant a second utility item from budget (excluding the already chosen one)
      if ((shower || ctx.isElite) && this.budget >= 22 && Math.random() < 0.45) {
        const total2 = total - this.weightValues[chosenIdx];
        if (total2 > 0) {
          let pick2 = Math.random() * total2;
          let second: LootKind | null = null;
          for (let i = 0; i < n; i++) {
            if (i === chosenIdx) continue;
            pick2 -= this.weightValues[i];
            if (pick2 <= 0) { second = this.weightItems[i]; break; }
          }
          if (second && this.canDrop(second, now)) {
            this.commitDrop(second, now);
            d.items[1] = second;
            d.count = 2;
          }
        }
      }
      if (chosen === 'ONE_UP') d.reason = '1UP 绝境续命';
      else if (chosen === 'AI_AUTOPILOT') d.reason = 'AI 战术托管芯片';
      else if (chosen === 'AI_COPILOT') d.reason = 'AI 镜像副驾';
      else if (ITEM_CATEGORY[chosen] === 'support') d.reason = `呼叫支援：${chosen}`;
      else if (shower) d.reason = `赏金战利品雨：${chosen}`;
      else if (ctx.isElite) d.reason = `精英厚赏：${chosen}`;
      else if (pityWeapon || pitySustain) d.reason = `保底投放：${chosen}`;
      else d.reason = `实用度决策：${chosen}`;
      this.pushLog(`[${d.shower ? '战利品雨' : '掉落'} ${d.reason}${d.medals > 0 ? ` + 勋章×${d.medals}` : ''}]`);
    } else if (d.medals >= 6) {
      this.pushLog(`[赏金期：黄金勋章雨 ×${d.medals}]`);
    }
    return d;
  }

  /** Weapon color chosen with mild bias toward the player's preferred / current weapon. */
  pickWeaponColor(): number {
    const p = this.activeProfile().weaponPreference;
    const weights = [
      p.red + (this.telemetry.weaponType === 'red' ? 0.6 : 0),
      p.blue + (this.telemetry.weaponType === 'blue' ? 0.6 : 0),
      p.purple + (this.telemetry.weaponType === 'purple' ? 0.6 : 0),
    ];
    const total = weights[0] + weights[1] + weights[2];
    let r = Math.random() * total;
    if ((r -= weights[0]) < 0) return 0;
    if ((r -= weights[1]) < 0) return 1;
    return 2;
  }

  /* ---------------------------------------------------------------- */
  /*  Debug / HUD snapshot (reused object, no per-frame allocation)    */
  /* ---------------------------------------------------------------- */

  /* ---------------------------------------------------------------- */
  /*  Checkpoint snapshot (long-run save / restore)                    */
  /* ---------------------------------------------------------------- */

  exportSnapshot(): DirectorSnapshot {
    const categories: DirectorSnapshot['categories'] = {};
    for (let i = 0; i < CATEGORY_KEYS.length; i++) {
      const key = CATEGORY_KEYS[i];
      const c = this.categories[key];
      categories[key] = {
        actBudget: c.actBudget,
        actBudgetMax: c.actBudgetMax,
        minuteBudget: c.minuteBudget,
        lastMs: c.lastMs,
        minuteStartMs: c.minuteStartMs,
      };
    }
    return {
      actNumber: this.actNumber,
      overtimeLevel: this.overtimeLevel,
      phase: this.phase,
      phaseRemainingMs: this.phaseRemainingMs,
      liveSkill: this.liveSkill,
      tension: this.tension,
      historicalSkill: this.historicalSkill,
      oneUpUsed: this.oneUpUsed,
      autopilotUsed: this.autopilotUsed,
      sinceUpgradeMs: this.sinceUpgradeMs,
      sinceSustainMs: this.sinceSustainMs,
      sinceSupportMs: this.sinceSupportMs,
      budget: this.budget,
      rescueUsedThisStage: this.rescueUsedThisStage,
      eliteRolls: this.eliteRolls,
      actBiasChoice: this.actBiasChoice,
      pendingBias: this.pendingBias,
      categories,
    };
  }

  /** Restores a checkpoint snapshot right after beginRun()/prepareStage(). */
  importSnapshot(snap: DirectorSnapshot | null | undefined): void {
    if (!snap) return;
    const clampNum = (v: unknown, lo: number, hi: number, fallback: number) => {
      const n = Number(v);
      return Number.isFinite(n) ? clamp(n, lo, hi) : fallback;
    };
    this.actNumber = Math.max(1, Math.floor(Number(snap.actNumber) || 1));
    this.overtimeLevel = Math.max(0, Math.floor(Number(snap.overtimeLevel) || 0));
    this.actsCompleted = this.actNumber - 1;
    if (snap.phase === 'BUILD_UP' || snap.phase === 'PEAK' || snap.phase === 'RELAX' || snap.phase === 'RESCUE') {
      this.phase = snap.phase;
      this.phaseBeforeRescue = snap.phase === 'RESCUE' ? 'BUILD_UP' : snap.phase;
    }
    this.phaseRemainingMs = clampNum(snap.phaseRemainingMs, 1000, 30000, 14000);
    this.liveSkill = clampNum(snap.liveSkill, 0, 1, 0.5);
    this.tension = clampNum(snap.tension, 0, 1, 0.25);
    this.historicalSkill = clampNum(snap.historicalSkill, 0, 1, 0.5);
    this.oneUpUsed = Math.max(0, Math.floor(Number(snap.oneUpUsed) || 0));
    this.autopilotUsed = Math.max(0, Math.floor(Number(snap.autopilotUsed) || 0));
    this.pendingOneUps = 0;
    this.pendingAutopilot = 0;
    this.sinceUpgradeMs = clampNum(snap.sinceUpgradeMs, 0, 999999, 0);
    this.sinceSustainMs = clampNum(snap.sinceSustainMs, 0, 999999, 0);
    this.sinceSupportMs = clampNum(snap.sinceSupportMs, 0, 999999, 0);
    this.budget = clampNum(snap.budget, 0, 240, 60);
    this.rescueUsedThisStage = Math.max(0, Math.floor(Number(snap.rescueUsedThisStage) || 0));
    this.eliteRolls = Math.max(0, Math.floor(Number(snap.eliteRolls) || 0));
    if (snap.actBiasChoice === 'lower' || snap.actBiasChoice === 'maintain' || snap.actBiasChoice === 'raise') {
      this.actBiasChoice = snap.actBiasChoice;
    }
    if (snap.pendingBias === 'lower' || snap.pendingBias === 'maintain' || snap.pendingBias === 'raise') {
      this.pendingBias = snap.pendingBias;
    } else {
      this.pendingBias = '';
    }
    const now = this.scene?.time.now ?? 0;
    if (snap.categories) {
      for (let i = 0; i < CATEGORY_KEYS.length; i++) {
        const key = CATEGORY_KEYS[i];
        const src = snap.categories[key];
        if (!src) continue;
        const c = this.categories[key];
        c.actBudgetMax = clampNum(src.actBudgetMax, 1, 40, c.actBudgetMax);
        c.actBudget = clampNum(src.actBudget, 0, c.actBudgetMax, c.actBudgetMax);
        c.minuteBudget = clampNum(src.minuteBudget, 0, 12, c.minuteBudget);
        c.lastMs = now - 999999;
        c.minuteStartMs = now;
      }
    }
    this.recomputeModifiers();
    this.pushLog(`[读档恢复 · ACT ${this.actNumber}${this.overtimeLevel > 0 ? ` · OT-${this.overtimeLevel}` : ''} · ${this.phase}]`);
  }

  getDebugState(): DirectorDebugState {
    const s = this.debugState;
    const spec = this.spec;
    s.difficulty = spec.id;
    s.difficultyLabel = spec.label;
    s.generation = this.profile.generation;
    s.lockedCurve = this.profile.lockedCurve;
    s.phase = this.phase;
    s.liveSkill = this.liveSkill;
    s.historicalSkill = this.historicalSkill;
    s.tension = this.tension;
    s.mods.spawnRateMult = this.modifiers.spawnRateMult;
    s.mods.bulletSpeedMult = this.modifiers.bulletSpeedMult;
    s.mods.fireRateMult = this.modifiers.fireRateMult;
    s.mods.enemyHpMult = this.modifiers.enemyHpMult;
    s.mods.eliteChance = this.modifiers.eliteChance;
    s.mods.rewardMult = this.modifiers.rewardMult;
    s.mods.buffDurationMult = this.modifiers.buffDurationMult;
    s.mods.enemyMissileTurnRateMult = this.modifiers.enemyMissileTurnRateMult;
    s.mods.aimScatterDeg = this.modifiers.aimScatterDeg;
    s.missileTurn = this.modifiers.enemyMissileTurnRateMult;
    s.scatterDeg = this.modifiers.aimScatterDeg;
    s.buffDur = this.modifiers.buffDurationMult;
    s.enemyTier = this.lastAssignedTier;
    s.t3Active = this.t3Active;
    s.blitzPlanned = this.blitzPlanned;
    s.blitzTriggered = this.blitzTriggered;
    s.biasValue = this.preferenceValue;
    const bias = this.actBiasChoice;
    s.biasLabel = bias === 'lower' ? '降压' : bias === 'raise' ? '挑战' : '维持';
    s.enemyShieldHpSample = this.enemyShieldHp('elite');
    s.enemyShieldTtlSec = this.enemyShieldTtlMs() / 1000;
    s.playerShieldTtlSec = this.playerShieldTtlMs() / 1000;
    // V3 closed-loop debug (F9)
    s.playerPower = this.playerPowerEstimate;
    s.avgTtlMs = this.lastAvgTtlMs;
    s.targetTtlMs = this.lastTargetTtlMs;
    s.offscreenBlocked = this.telemetry.offscreenBlockedHits;
    s.activeEnemies = this.telemetry.activeEnemyCount;
    s.emptySec = this.telemetry.emptyScreenMs / 1000;
    s.hpPi = this.ttkPiTerm;
    s.t3Cap = this.t3ActiveCap();
    s.tactic = this.tactic;
    s.tacticLabel = COUNTER_TACTIC_LABEL[this.tactic];
    s.budget = this.budget;
    s.budgetMax = this.budgetMax;
    s.pityUpgradeSec = Math.max(0, (spec.upgradePityMs - this.sinceUpgradeMs) / 1000);
    s.pitySustainSec = Math.max(0, (spec.sustainPityMs - this.sinceSustainMs) / 1000);
    s.oneUpTotal = this.oneUpQuotaTotal;
    s.oneUpLeft = this.oneUpQuotaLeft;
    s.copilotActive = this.telemetry.copilotActive;
    s.autopilotActive = this.telemetry.autopilotActive;
    s.telemetryPaused = this.telemetry.autopilotActive;
    s.autopilotQuotaLeft = this.autopilotQuotaLeft;
    s.autopilotQuotaTotal = this.autopilotQuotaTotal;
    s.actNumber = this.actNumber;
    s.overtimeLevel = this.overtimeLevel;
    let left = 0;
    let max = 0;
    for (let i = 0; i < CATEGORY_KEYS.length; i++) {
      const c = this.categories[CATEGORY_KEYS[i]];
      left += c.actBudget;
      max += c.actBudgetMax;
    }
    s.actBudgetLeft = left;
    s.actBudgetMax = max;
    // Newest decision first (ring buffer head-1 walks backwards).
    for (let i = 0; i < LOG_COUNT; i++) {
      s.logs[i] = this.logs[(this.logHead - 1 - i + LOG_COUNT * 2) % LOG_COUNT] ?? '';
    }
    return s;
  }
}

export const aiDirector = new AIDirector();
