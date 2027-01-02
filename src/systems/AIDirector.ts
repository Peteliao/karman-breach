import { AUTOPILOT_QUOTA, GAME_HEIGHT, GAME_WIDTH, clamp } from '../constants';
import { PERK_EVO, type PerkId } from '../config/perks';
import { t as translate } from '../i18n';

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

/* ================================================================ */
/*  v2.0 SCORE 驱动奖励与 AI 导演双向联动系统                        */
/* ================================================================ */

export type ScoreRank = 'C' | 'B' | 'A' | 'S' | 'SS';
export type MilestoneReward = LootKind | 'BATTERY_2S';
export type ShopItemId = 'battery' | 'shield' | 'bomb' | 'shard' | 'support';
export type ShopSupportKind = 'SUPPORT_WINGMAN' | 'SUPPORT_AIRSTRIKE' | 'SUPPORT_ORBITAL';

export interface BatterySpec {
  /** Opening battery charge (ms). HARD starts at 0 so the player must earn it. */
  startMs: number;
  /** Base ceiling before perk bonuses (ms). */
  maxMs: number;
  /** normScore required for the first +1s charge increment. */
  baseCost: number;
  /** Each subsequent +1s increment cost multiplies by this factor. */
  growth: number;
}

/** Track A: credit-charged tactical battery pool per difficulty. */
export const AUTOPILOT_BATTERY_SPECS: Record<DifficultyMode, BatterySpec> = {
  easy: { startMs: 6000, maxMs: 18000, baseCost: 6000, growth: 1.12 },
  normal: { startMs: 3000, maxMs: 13000, baseCost: 10000, growth: 1.18 },
  hard: { startMs: 0, maxMs: 8000, baseCost: 16000, growth: 1.25 },
};

/** Track B: milestone base thresholds per difficulty (growth 1.48^n). */
export const MILESTONE_BASE_SCORE: Record<DifficultyMode, number> = {
  easy: 15000,
  normal: 22000,
  hard: 30000,
};
export const MILESTONE_GROWTH = 1.48;

/** Track C: every 2,000 normScore converts to 1 REQ requisition point. */
export const REQ_SCORE_UNIT = 2000;

/** Rank thresholds at NORMAL baseline (EASY ×0.75, HARD ×1.25). */
export const SCORE_RANK_BASE = { B: 12000, A: 24000, S: 42000, SS: 65000 } as const;
export const SCORE_RANK_DIFF_MULT: Record<DifficultyMode, number> = { easy: 0.75, normal: 1, hard: 1.25 };
/** Rolling window: 15 buckets × 2s = 30s of normScore history. */
export const SCORE_WINDOW_BUCKETS = 15;
export const SCORE_BUCKET_MS = 2000;

export interface ShopItemDef {
  id: ShopItemId;
  name: string;
  en: string;
  glyph: string;
  base: number;
  growth: number;
}

export const SHOP_ITEM_DEFS: Record<ShopItemId, ShopItemDef> = {
  battery: { id: 'battery', name: 'AI AUTO 电量 +3s', en: 'BATTERY', glyph: '⚡', base: 12, growth: 1.45 },
  shield: { id: 'shield', name: '能量护盾 ×1', en: 'SHIELD', glyph: '⬡', base: 16, growth: 1.50 },
  bomb: { id: 'bomb', name: '炸弹 +1 BOMB', en: 'BOMB', glyph: '✹', base: 18, growth: 1.45 },
  shard: { id: 'shard', name: '残机碎片 1/3', en: 'LIFE SHARD', glyph: '✦', base: 28, growth: 1.60 },
  support: { id: 'support', name: '支援信标', en: 'SUPPORT BEACON', glyph: '✈', base: 22, growth: 1.40 },
};
export const SHOP_ITEM_ORDER: ShopItemId[] = ['battery', 'shield', 'bomb', 'shard', 'support'];
export const SHOP_BATTERY_GRANT_MS = 3000;

export interface ShopPurchaseRecord {
  count: number;
  lastAct: number;
}
export type ShopPurchaseMap = Record<ShopItemId, ShopPurchaseRecord>;

export interface MilestoneCtx {
  lives: number;
  maxLives: number;
  shield: number;
  bombs: number;
  weaponLevel: number;
  expectedWeaponLevel: number;
  awakenTier: number;
  copilotActive: boolean;
  supportActive: boolean;
  lowLife: boolean;
}

function makeShopPurchases(): ShopPurchaseMap {
  return {
    battery: { count: 0, lastAct: 0 },
    shield: { count: 0, lastAct: 0 },
    bomb: { count: 0, lastAct: 0 },
    shard: { count: 0, lastAct: 0 },
    support: { count: 0, lastAct: 0 },
  };
}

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
    lives: 5, bombs: 4, clampMin: 0.65, clampMax: 1.20,
    baseAggression: 0.88, rescueMaxPerStage: 3, rescueCooldownMs: 32000,
    upgradePityMs: 18000, sustainPityMs: 26000,
    hpClamp: [0.70, 5.0], bossHpClamp: [0.75, 3.6],
  },
  normal: {
    id: 'normal', label: '王牌', en: 'NORMAL',
    lives: 3, bombs: 3, clampMin: 0.85, clampMax: 1.65,
    baseAggression: 1.06, rescueMaxPerStage: 2, rescueCooldownMs: 52000,
    upgradePityMs: 48000, sustainPityMs: 70000,
    hpClamp: [0.95, 11.0], bossHpClamp: [1.00, 6.8],
  },
  hard: {
    id: 'hard', label: '噩梦', en: 'HARD',
    lives: 2, bombs: 2, clampMin: 1.12, clampMax: 2.10,
    // v1.9: HARD 关闭无条件救场（rescueMaxPerStage 0）——不再送盾/送空袭保底。
    baseAggression: 1.26, rescueMaxPerStage: 0, rescueCooldownMs: 85000,
    upgradePityMs: 75000, sustainPityMs: 110000,
    hpClamp: [1.15, 18.0], bossHpClamp: [1.18, 9.8],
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
  /** v1.9: EVO 敌军同步进化 + LOCK_ON 反挂机点名（F9 / HUD 实时显示）。 */
  evoLevel: number;
  evoLabel: string;
  evoHpMult: number;
  evoEliteShieldChance: number;
  evoRushMult: number;
  evoLastCounter: string;
  lockOn: boolean;
  /** v2.0 SCORE 奖励系统调试（F9） */
  scoreRank: ScoreRank;
  normPerMin: number;
  reqPoints: number;
  hoardPct: number;
  batteryMs: number;
  batteryMaxMs: number;
  milestoneIndex: number;
  milestoneProgress: number;
  nextMilestone: number;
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
  /** V3：检查点恢复保持 PI 连续性 */
  ttkIntegral?: number;
  /** 整轮战役已通关关卡累计幕数，用于跨关配额递进 */
  clearedStageActs?: number;
  /* ---- v2.0 SCORE reward economy (all optional for legacy checkpoints) ---- */
  aiBatteryMs?: number;
  batteryChargeStep?: number;
  batteryChargeProgress?: number;
  reqPoints?: number;
  reqRemainder?: number;
  reqPurchases?: Partial<Record<ShopItemId, { count?: number; lastAct?: number }>>;
  milestoneIndex?: number;
  milestoneProgress?: number;
  scoreRank?: ScoreRank;
  rollingBuckets?: number[];
  rollingBucketPos?: number;
  rollingBucketMs?: number;
  pendingShopSupport?: ShopSupportKind | '';
}

/** Fair global active enemy bullet soft caps by difficulty (v1.9 recalibrated). */
export const ENEMY_BULLET_CAP: Record<DifficultyMode, number> = {
  easy: 50,
  normal: 82,
  hard: 128,
};

/**
 * v3.4 三档 Boss 战力基线 — every tier range is honoured exactly by
 * `computeArtillery()` (interpolated by live skill / playerPower / EVO / stance,
 * then clamped inside [min, max]). Nothing may exceed these envelopes.
 */
export interface BossTierSpec {
  /** Legacy-baseline HP boost range (low skill/power → high skill/power). */
  hpBoost: [number, number];
  /** Phase pace multiplier range (slow → fast; always lower number = faster). */
  pace: [number, number];
  /** Lead-aim factor range (light → heavy lead prediction). */
  leadAim: [number, number];
  /** Combo-chance range (0..1). */
  combo: [number, number];
  restMs: [number, number];
  enrageThreshold: number;
  clusterDepth: 1 | 2;
  clusterStars: number;
  bossBulletCap: number;
  shieldSegments: number;
  shieldFrac: number;
  shieldRegenPerSec: number;
  shieldBreakStunMs: number;
  ringGapDeg: number;
  pincerGapPx: number;
  regenFrac: [number, number];
}

export const BOSS_TIER_SPECS: Record<DifficultyMode, BossTierSpec> = {
  easy: {
    hpBoost: [1.25, 1.35],
    pace: [0.85, 0.95],
    leadAim: [0.15, 0.3],
    combo: [0, 0.12],
    restMs: [1200, 1500],
    enrageThreshold: 0.22,
    clusterDepth: 1,
    clusterStars: 6,
    bossBulletCap: 62,
    // EASY: no scripted phase shield — only a light single-segment shield
    // once the Boss drops into P2+ at low HP (handled by Boss.checkPhaseShield).
    shieldSegments: 0,
    shieldFrac: 0.03,
    shieldRegenPerSec: 0,
    shieldBreakStunMs: 0,
    ringGapDeg: 78,
    pincerGapPx: 140,
    regenFrac: [0, 0],
  },
  normal: {
    hpBoost: [1.6, 1.85],
    pace: [0.72, 0.85],
    leadAim: [0.45, 0.65],
    combo: [0.25, 0.45],
    restMs: [800, 1150],
    enrageThreshold: 0.3,
    clusterDepth: 1,
    clusterStars: 8,
    bossBulletCap: 102,
    shieldSegments: 1,
    shieldFrac: 0.05,
    shieldRegenPerSec: 0.004,
    shieldBreakStunMs: 500,
    ringGapDeg: 64,
    pincerGapPx: 115,
    regenFrac: [0.01, 0.04],
  },
  hard: {
    hpBoost: [2.1, 2.5],
    pace: [0.58, 0.74],
    leadAim: [0.7, 0.88],
    combo: [0.55, 0.8],
    restMs: [480, 750],
    enrageThreshold: 0.38,
    clusterDepth: 2,
    clusterStars: 8,
    bossBulletCap: 150,
    shieldSegments: 3,
    shieldFrac: 0.075,
    shieldRegenPerSec: 0.006,
    shieldBreakStunMs: 900,
    ringGapDeg: 54,
    pincerGapPx: 96,
    regenFrac: [0.02, 0.06],
  },
};

/** Legacy bossHpClamp bounds before the v3.4 tier boost (baseline for ratio checks). */
const LEGACY_BOSS_HP_CLAMP: Record<DifficultyMode, [number, number]> = {
  easy: [0.75, 3.6],
  normal: [1.0, 6.8],
  hard: [1.18, 9.8],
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
const PI_INTEGRAL_GAIN = 0.22;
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
export const ENEMY_MISSILE_MAX_TURN = 2.05;
export const ENEMY_MISSILE_MAX_SPEED = 265;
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
  /** v3.4 boss-tier HP multiplier applied over the legacy baseline (1.25~1.35 / 1.60~1.85 / 2.10~2.50). */
  bossHpTierMult: number;
  /** Legacy pre-boost HP multiplier (for F9 / QA ratio checks). */
  bossHpBaseline: number;
  /** Mini-boss share (60 % of the boss tier boost): 1 + (bossHpMult - 1) * 0.6. */
  miniBossHpMult: number;
  /** Armour/shield regeneration fraction at phase transitions (护盾再生), 0..0.06. */
  bossRegenFrac: number;
  /** Post-phase / enrage attack-interval multiplier (阶段转换节奏; lower = faster). */
  phasePaceMult: number;
  /** Breathing window between attacks (ms) — EASY 1200~1500 / NORMAL 800~1150 / HARD 480~750. */
  restMinMs: number;
  restMaxMs: number;
  /** 一阶运动学提前量拦截: aim-point lead factor (0.15~0.30 / 0.45~0.65 / 0.70~0.88). */
  leadAimFactor: number;
  /** 复合协同招式概率 (0~0.12 / 0.25~0.45 / 0.55~0.80). */
  comboChance: number;
  /** 子母分裂嵌套层级 (1 = single split; 2 = HARD nested split). */
  clusterDepth: 1 | 2;
  /** 子母弹一阶分裂星弹数量 (6 / 8 / 8). */
  clusterStars: number;
  /** 残血狂暴阈值 (0.22 / 0.30 / 0.38). */
  enrageThreshold: number;
  /** 仅 Boss 战放宽的敌弹软上限 (62 / 102 / 150); normal play keeps ENEMY_BULLET_CAP. */
  bossBulletCap: number;
  /** 阶段护盾段数 (EASY 0 → 残血 P2+ 轻量单段; NORMAL 1; HARD 3 multi-segment). */
  bossShieldSegments: number;
  /** 每段护盾耐久 = maxHp × bossShieldFrac. */
  bossShieldFrac: number;
  /** 护盾存活期每秒再生 (fraction of maxHp). */
  bossShieldRegenPerSec: number;
  /** 破盾僵直窗口 (ms): EASY 0 / NORMAL 500 / HARD 900. */
  bossShieldBreakStunMs: number;
  /** 缺口环安全缺口角度 (78° / 64° / 54°). */
  ringGapDeg: number;
  /** 夹击激光中央安全带最小间距 (px): 140 / 115 / 96 (never below 96). */
  pincerGapPx: number;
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
  easy: 1.05,
  normal: 1.24,
  hard: 1.32,
};
const BULLET_SPEED_CAP: Record<DifficultyMode, number> = {
  easy: 0.98,
  normal: 1.14,
  hard: 1.24,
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
  BUILD_UP: { spawnRate: 1.06, bulletSpeed: 1.02, fireRate: 1.05, enemyHp: 1.02, eliteChance: 0.10, reward: 1.0, minMs: 9000, maxMs: 14000 },
  PEAK:     { spawnRate: 1.36, bulletSpeed: 1.14, fireRate: 1.30, enemyHp: 1.18, eliteChance: 0.30, reward: 1.05, minMs: 11000, maxMs: 17000 },
  RELAX:    { spawnRate: 0.88, bulletSpeed: 0.94, fireRate: 0.84, enemyHp: 0.96, eliteChance: 0.06, reward: 1.75, minMs: 4000, maxMs: 6000 },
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
 *
 * v1.9 稀缺化重构：actBudget 整体砍掉 65~70% —— 每一件道具都必须珍贵且让人兴奋。
 * oneUp / aiTactical 的 actBudget 归零 = 随机掉落通道彻底关闭，只剩全局配额特例。
 */
const CATEGORY_CAPS: Record<DifficultyMode, CategoryCaps> = {
  easy: {
    weapon: { cooldownMs: 26000, actBudget: 3, minuteBudget: 2 },
    sustain: { cooldownMs: 34000, actBudget: 2, minuteBudget: 1 },
    shard: { cooldownMs: 30000, actBudget: 1, minuteBudget: 1 },
    oneUp: { cooldownMs: 90000, actBudget: 0, minuteBudget: 0 },
    bomb: { cooldownMs: 22000, actBudget: 2, minuteBudget: 1 },
    support: { cooldownMs: 52000, actBudget: 2, minuteBudget: 1 },
    score: { cooldownMs: 8000, actBudget: 6, minuteBudget: 3 },
    aiTactical: { cooldownMs: 45000, actBudget: 1, minuteBudget: 1 },
  },
  normal: {
    weapon: { cooldownMs: 34000, actBudget: 2, minuteBudget: 1 },
    sustain: { cooldownMs: 42000, actBudget: 1, minuteBudget: 1 },
    shard: { cooldownMs: 36000, actBudget: 1, minuteBudget: 1 },
    oneUp: { cooldownMs: 120000, actBudget: 0, minuteBudget: 0 },
    bomb: { cooldownMs: 26000, actBudget: 1, minuteBudget: 1 },
    support: { cooldownMs: 70000, actBudget: 1, minuteBudget: 1 },
    score: { cooldownMs: 9000, actBudget: 5, minuteBudget: 2 },
    aiTactical: { cooldownMs: 60000, actBudget: 1, minuteBudget: 1 },
  },
  hard: {
    weapon: { cooldownMs: 42000, actBudget: 2, minuteBudget: 1 },
    sustain: { cooldownMs: 52000, actBudget: 1, minuteBudget: 1 },
    shard: { cooldownMs: 40000, actBudget: 1, minuteBudget: 1 },
    oneUp: { cooldownMs: 150000, actBudget: 0, minuteBudget: 0 },
    bomb: { cooldownMs: 30000, actBudget: 1, minuteBudget: 1 },
    support: { cooldownMs: 80000, actBudget: 1, minuteBudget: 1 },
    score: { cooldownMs: 11000, actBudget: 4, minuteBudget: 2 },
    aiTactical: { cooldownMs: 90000, actBudget: 0, minuteBudget: 0 },
  },
};

/** Global (whole-stage) caps for rare quota-bound strategic drops in long runs.
 * v1.9: 1UP 收紧为全局最多 2/1/0（HARD 完全关闭随机 1UP，仅靠残机碎片与 Boss 极低概率）；
 * 随机托管芯片全局最多 2/1/0（HARD 禁用随机托管，仅保留副驾）。 */
const ONE_UP_GLOBAL_CAP: Record<DifficultyMode, number> = { easy: 2, normal: 1, hard: 0 };
const AUTOPILOT_GLOBAL_CAP: Record<DifficultyMode, number> = { easy: 2, normal: 1, hard: 0 };
/** HARD-only consolation: a boss kill may still roll one last-resort 1UP at low odds. */
const HARD_BOSS_ONE_UP_CHANCE = 0.12;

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
    bossHpMult: 1, bossHpTierMult: 1, bossHpBaseline: 1, miniBossHpMult: 1,
    bossRegenFrac: 0, phasePaceMult: 1, restMinMs: 1200, restMaxMs: 1500,
    leadAimFactor: 0.45, comboChance: 0.25, clusterDepth: 1, clusterStars: 8,
    enrageThreshold: 0.3, bossBulletCap: 102,
    bossShieldSegments: 0, bossShieldFrac: 0.05, bossShieldRegenPerSec: 0, bossShieldBreakStunMs: 0,
    ringGapDeg: 64, pincerGapPx: 115,
    sineAmpMult: 1, sineFreqMult: 1, clusterDelayMult: 1, laserSweepMult: 1,
  };

  private phase: FlowPhase = 'BUILD_UP';
  private phaseBeforeRescue: FlowPhase = 'BUILD_UP';
  private phaseRemainingMs = 15000;
  private liveSkill = 0.5;
  private historicalSkill = 0.5;
  private tension = 0.25;
  private intensity = 1;

  private rng: () => number = Math.random;
  private lastSampleAt = -1;
  private hasRunSession = false;
  private runFinalized = false;
  private stageClearedRecorded = false;
  private clearedStageActs = 0;

  // ---- V3 closed-loop state ----
  /** Normalized player power (Lv.1 = 1). Synced from GameScene.estimatePlayerDps()/baseline. */
  private playerPowerEstimate = 1;
  /** Steady-state (no OVERDRIVE/support) player power for Boss artillery linkage. */
  private basePlayerPowerEstimate = 1;
  private activeEnemyBullets = 0;
  private peakCombatScore = 0;
  private skillSum = 0;
  private skillSamples = 0;
  private windowEliteTtlSumMs = 0;
  private windowEliteTtlCount = 0;
  private budgetOverflow = 0;
  private pityInFlightUntilMs = 0;
  private phaseBeforeRescueRemainingMs = 8000;
  private rewardTacticHoldUntilMs = 0;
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
  private lastSampleKills = 0;
  private lastSampleGraze = 0;
  private lastSampleWeapons = new Float64Array(3);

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
  private logs: string[] = [translate('log.standby'), '', ''];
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
    blitzPlanned: 0, blitzTriggered: 0, biasValue: 0, biasLabel: translate('bias.maintain'),
    enemyShieldHpSample: 7, enemyShieldTtlSec: 9.5, playerShieldTtlSec: 26,
    playerPower: 1, avgTtlMs: -1, targetTtlMs: TARGET_TTL_LIGHT_MS,
    offscreenBlocked: 0, activeEnemies: 0, emptySec: 0, hpPi: 0,
    t3Cap: 2, tactic: 'NONE', tacticLabel: '',
    evoLevel: 0, evoLabel: 'EVO 0', evoHpMult: 1, evoEliteShieldChance: 0, evoRushMult: 1,
    evoLastCounter: '', lockOn: false,
    scoreRank: 'C', normPerMin: 0, reqPoints: 0, hoardPct: 0,
    batteryMs: 0, batteryMaxMs: 13000, milestoneIndex: 0, milestoneProgress: 0, nextMilestone: 22000,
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

  /* ================================================================ */
  /*  v1.9 EVO 敌军同步进化 + LOCK_ON 反挂机点名                        */
  /* ================================================================ */
  private evoPoints = 0;
  private evoArmor = 0;
  private evoShield = 0;
  private evoRush = 0;
  private lastEvoCounter = '';
  /** 反挂机点名（LOCK_ON）：玩家 ≥2.5s 几乎静止时触发，轻推走位即解除。 */
  lockOnActive = false;
  private lockOnUntil = 0;
  private lockOnX = 0;
  private lockOnY = 0;
  private lockOnRushPending = false;
  lockOnTriggerCount = 0;

  /* ================================================================ */
  /*  v2.0 SCORE 驱动奖励状态（全部原始数值，零每帧分配）              */
  /* ================================================================ */
  /** Persistent tactical battery pool (ms) — cross-act / cross-stage. */
  aiBatteryMs = 0;
  /** Number of +1s charge increments already bought with normScore this run. */
  batteryChargeStep = 0;
  /** normScore progress toward the next +1s battery increment. */
  batteryChargeProgress = 0;
  /** Unspent requisition points (military merit). */
  reqPoints = 0;
  /** Fractional normScore remainder toward the next REQ (0..1999.999). */
  reqRemainder = 0;
  /** Per-item purchase history for exponential pricing + per-act limits. */
  readonly reqPurchases: ShopPurchaseMap = makeShopPurchases();
  /** Completed milestones count (0-based exponent in 1.48^n). */
  milestoneIndex = 0;
  /** normScore accumulated toward the next milestone. */
  milestoneProgress = 0;
  /** Live C/B/A/S/SS rank derived from the 30s rolling normScore window. */
  scoreRank: ScoreRank = 'C';
  /** Rolling 15 × 2s normScore buckets (fixed allocation). */
  readonly rollingBuckets = new Float64Array(SCORE_WINDOW_BUCKETS);
  private rollingBucketPos = 0;
  private rollingBucketMs = 0;
  normScorePerMin = 0;
  /** Support beacon bought in the shop, delivered 3s after the next act opens. */
  pendingShopSupport: ShopSupportKind | '' = '';
  /** Milestone numbers crossed in the current intake (consumed by GameScene airdrops). */
  private milestoneQueue: number[] = [];
  /** Perk-driven battery ceiling multiplier (tactical_chip: +20% per stack). */
  private batteryMaxMult = 1;

  constructor() {
    this.profile = this.loadProfile();
    this.historicalSkill = this.profile.difficultyProfiles[this.profile.difficulty].historicalSkillEWMA;
  }

  /** 注入可复现随机源（供 QA 与回放使用）。 */
  setRng(fn: () => number): void {
    this.rng = fn;
  }

  /** Base loot-budget cost of a drop category. */
  private dropCost(cat: CategoryKey): number {
    return cat === 'score' ? 6 : 20;
  }

  /** V2 #5: proportional low-life read (Hard 1-life cap is not "low life" at full HP). */
  private isLowLife(): boolean {
    const spec = this.spec;
    const lifeRatio = this.telemetry.lives / Math.max(1, spec.lives);
    return lifeRatio <= 0.35 || (this.telemetry.lives <= 1 && spec.id !== 'hard');
  }

  /** Append one candidate weight to the preallocated scratch buffers. */
  private pushDropWeight(kind: LootKind, w: number, now: number, ignoreBudget: boolean): void {
    if (w > 0.001 && this.canDrop(kind, now, ignoreBudget)) {
      this.weightItems[this.weightCount] = kind;
      this.weightValues[this.weightCount] = w;
      this.weightCount += 1;
    }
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

  /**
   * Active enemy bullet soft cap for the current difficulty.
   * v3.4: a LIVE Boss / mini-boss encounter temporarily widens the cap to the
   * artillery `bossBulletCap` (62 / 102 / 150) — normal play keeps the fair
   * global cap, and the widening always stays inside the hardware ceiling.
   */
  get enemyBulletCap(): number {
    const base = ENEMY_BULLET_CAP[this.spec.id];
    if (this.telemetry.bossActive) {
      return Math.max(base, Math.min(150, this.artillery.bossBulletCap));
    }
    return base;
  }

  /** Normal (non-boss) enemy bullet soft cap for the current difficulty. */
  get normalEnemyBulletCap(): number {
    return ENEMY_BULLET_CAP[this.spec.id];
  }

  /**
   * v3.4: hottest player camp zone from the live sampling (0 左 / 1 中 / 2 右 / 3 底).
   * Consumed by Boss「hotspotDeny」to tilt one non-lethal forcing salvo that lane.
   */
  get hotspotZone(): 0 | 1 | 2 | 3 {
    const z = this.zoneMs;
    const total = Math.max(1, z[0] + z[1] + z[2]);
    if (this.bottomCampMs > total * 0.42) return 3;
    if (z[0] >= z[1] && z[0] >= z[2]) return 0;
    if (z[2] >= z[0] && z[2] >= z[1]) return 2;
    return 1;
  }

  /** F9 / QA hook: recompute the artillery envelope immediately (no 2 s sample wait). */
  debugRefreshArtillery(): void {
    this.computeArtillery();
  }

  /**
   * Whole-run AI_AUTOPILOT budget: difficulty-based, Boss Rush caps at 1.
   * Long runs replenish +1 quota per 2 completed acts (strictly capped per difficulty).
   */
  get autopilotQuotaTotal(): number {
    if (this.runMode === 'bossRush') return 1;
    const base = AUTOPILOT_QUOTA[this.spec.id];
    const totalActsDone = this.clearedStageActs + Math.max(0, this.actNumber - 1);
    return Math.min(AUTOPILOT_GLOBAL_CAP[this.spec.id], base + Math.floor(totalActsDone / 2));
  }

  get autopilotQuotaLeft(): number {
    return Math.max(0, this.autopilotQuotaTotal - this.autopilotUsed - this.pendingAutopilot);
  }

  /** ONE_UP quota: +1 chance per 2 completed acts, capped globally per difficulty. */
  get oneUpQuotaTotal(): number {
    const base = this.spec.rescueMaxPerStage;
    const totalActsDone = this.clearedStageActs + Math.max(0, this.actNumber - 1);
    return Math.min(ONE_UP_GLOBAL_CAP[this.spec.id], base + Math.floor(totalActsDone / 2));
  }

  get oneUpQuotaLeft(): number {
    return Math.max(0, this.oneUpQuotaTotal - this.oneUpUsed - this.pendingOneUps);
  }

  /* ================================================================ */
  /*  v1.9 EVO 敌军同步进化（强化三选一 → 敌军反制军备进化）            */
  /* ================================================================ */
  /** 累计 EVO 点数达到这些阈值时进化等级提升（HARD 每卡 ×1.25 速度）。 */
  static readonly EVO_THRESHOLDS = [0, 2, 5, 9, 14, 20] as const;
  static readonly EVO_LABELS = ['EVO 0', 'EVO I', 'EVO II', 'EVO III', 'EVO IV', 'EVO V'] as const;

  /** 当前难度档案下玩家的武器偏好权重（镜像幽灵 / 矩阵投影读取）。 */
  get weaponPreference(): Record<WeaponType, number> {
    return this.profile.difficultyProfiles[this.profile.difficulty].weaponPreference;
  }

  get evoLevel(): number {
    let lv = 0;
    for (let i = 1; i < AIDirector.EVO_THRESHOLDS.length; i++) {
      if (this.evoPoints >= AIDirector.EVO_THRESHOLDS[i]) lv = i;
    }
    return lv;
  }

  get evoLabel(): string {
    return AIDirector.EVO_LABELS[this.evoLevel];
  }

  /** 0..1 progress toward the next EVO level (HUD bar). */
  get evoProgress(): number {
    const lv = this.evoLevel;
    const th = AIDirector.EVO_THRESHOLDS;
    if (lv >= th.length - 1) return 1;
    return clamp((this.evoPoints - th[lv]) / (th[lv + 1] - th[lv]), 0, 1);
  }

  /** 装甲桶：敌军血量 +12% / 装甲桶点数（上限 4 次生效 = +48%）。 */
  get evoHpMult(): number {
    return 1 + 0.12 * Math.min(4, this.evoArmor);
  }

  /** 护盾桶：精英/带盾单位获得能量护盾的概率。 */
  get evoEliteShieldChance(): number {
    return Math.min(0.14 * this.evoShield, 0.55);
  }

  /** 突袭桶：突袭部队频率与速度倍率。 */
  get evoRushMult(): number {
    return 1 + 0.18 * Math.min(4, this.evoRush);
  }

  /** 装甲桶对 T2/T3 武器强化晋升概率的加成。 */
  get evoTierBonus(): number {
    return Math.min(0.22, 0.05 * this.evoArmor);
  }

  get lastEvoCounterLabel(): string {
    return this.lastEvoCounter;
  }

  /** 新一局开始时清零（同一局内跨关累计，EVO 是整局压力线）。 */
  resetEvo(): void {
    this.evoPoints = 0;
    this.evoArmor = 0;
    this.evoShield = 0;
    this.evoRush = 0;
    this.lastEvoCounter = '';
    this.lockOnActive = false;
    this.lockOnUntil = 0;
    this.lockOnRushPending = false;
    this.lockOnTriggerCount = 0;
  }

  /* ================================================================ */
  /*  v2.0 SCORE 驱动奖励系统：电池池 / 军功 / 里程碑 / 评级 / 补给站  */
  /* ================================================================ */

  get batterySpec(): BatterySpec {
    return AUTOPILOT_BATTERY_SPECS[this.spec.id];
  }

  /** Current battery ceiling = difficulty base × tactical_chip perk mult. */
  get maxBatteryMs(): number {
    return this.batterySpec.maxMs * this.batteryMaxMult;
  }

  /** Called by GameScene whenever the tactical_chip perk stacks change / load. */
  setBatteryMaxMult(mult: number): void {
    const m = Number.isFinite(mult) ? clamp(mult, 1, 3) : 1;
    this.batteryMaxMult = m;
    if (this.aiBatteryMs > this.maxBatteryMs) this.aiBatteryMs = this.maxBatteryMs;
  }

  /** Unspent REQ hoard bonus to score: +2% per full 10 REQ, hard-capped +20%. */
  get hoardBonusPct(): number {
    return Math.min(20, Math.floor(Math.max(0, this.reqPoints) / 10) * 2);
  }

  get hoardBonusMult(): number {
    return 1 + this.hoardBonusPct / 100;
  }

  /** Battery charge efficiency bonus granted by the live score rank. */
  get rankChargeMult(): number {
    return this.scoreRank === 'SS' ? 1.30 : this.scoreRank === 'S' ? 1.20 : this.scoreRank === 'A' ? 1.10 : 1;
  }

  /** normScore cost of the next +1s battery increment (increments ×growth each step). */
  nextBatteryChargeCost(): number {
    const bs = this.batterySpec;
    return bs.baseCost * Math.pow(bs.growth, this.batteryChargeStep);
  }

  get batteryChargeFraction(): number {
    const cost = this.nextBatteryChargeCost();
    return cost > 0 ? clamp(this.batteryChargeProgress / cost, 0, 1) : 0;
  }

  /** Milestone threshold for the NEXT award: round(base × 1.48^milestoneIndex). */
  nextMilestoneThreshold(): number {
    return Math.round(MILESTONE_BASE_SCORE[this.spec.id] * Math.pow(MILESTONE_GROWTH, this.milestoneIndex));
  }

  /** Bonus bounty-ship rate from live rank (S +12% / SS +25%) + high REQ hoarding. */
  bountyRateBonus(): number {
    let b = 0;
    if (this.scoreRank === 'S') b += 0.12;
    else if (this.scoreRank === 'SS') b += 0.25;
    b += Math.min(0.10, Math.floor(Math.max(0, this.reqPoints) / 20) * 0.01);
    return b;
  }

  /** SS rank additionally raises the obsidian bounty-ship rate by +25%. */
  obsidianRateBonus(): number {
    return this.scoreRank === 'SS' ? 0.25 : 0;
  }

  /** New run: reset the whole score-driven economy to difficulty defaults. */
  private resetScoreRewards(): void {
    this.batteryMaxMult = 1;
    this.aiBatteryMs = this.batterySpec.startMs;
    this.batteryChargeStep = 0;
    this.batteryChargeProgress = 0;
    this.reqPoints = 0;
    this.reqRemainder = 0;
    for (let i = 0; i < SHOP_ITEM_ORDER.length; i++) {
      const rec = this.reqPurchases[SHOP_ITEM_ORDER[i]];
      rec.count = 0;
      rec.lastAct = 0;
    }
    this.milestoneIndex = 0;
    this.milestoneProgress = 0;
    this.scoreRank = 'C';
    this.normScorePerMin = 0;
    this.rollingBuckets.fill(0);
    this.rollingBucketPos = 0;
    this.rollingBucketMs = 0;
    this.pendingShopSupport = '';
    this.milestoneQueue.length = 0;
  }

  /** Recompute normScorePerMin + C/B/A/S/SS rank from the 30s rolling buckets. */
  private recomputeScoreRank(): void {
    let sum = 0;
    for (let i = 0; i < SCORE_WINDOW_BUCKETS; i++) {
      const v = this.rollingBuckets[i];
      if (Number.isFinite(v) && v > 0) sum += v;
    }
    this.normScorePerMin = sum * (60000 / (SCORE_WINDOW_BUCKETS * SCORE_BUCKET_MS));
    const m = SCORE_RANK_DIFF_MULT[this.spec.id];
    const perMin = this.normScorePerMin;
    this.scoreRank = perMin >= SCORE_RANK_BASE.SS * m ? 'SS'
      : perMin >= SCORE_RANK_BASE.S * m ? 'S'
        : perMin >= SCORE_RANK_BASE.A * m ? 'A'
          : perMin >= SCORE_RANK_BASE.B * m ? 'B'
            : 'C';
  }

  /**
   * Central reward intake fed by GameScene.addScore with normalized score.
   * NEVER called for autopilot-generated score. Returns how many milestones
   * were crossed (GameScene spawns one airdrop per hit, never pausing combat).
   */
  applyNormScore(norm: number): number {
    if (!Number.isFinite(norm) || norm <= 0) return 0;
    // Track C: 2,000 normScore → 1 REQ (fractional remainder preserved).
    this.reqRemainder += norm;
    while (this.reqRemainder >= REQ_SCORE_UNIT) {
      this.reqRemainder -= REQ_SCORE_UNIT;
      this.reqPoints += 1;
    }
    // Track A: charge the battery pool (rank boosts charge efficiency).
    this.batteryChargeProgress += norm * this.rankChargeMult;
    let guard = 0;
    while (this.aiBatteryMs < this.maxBatteryMs && guard < 64) {
      const cost = this.nextBatteryChargeCost();
      if (this.batteryChargeProgress < cost) break;
      this.batteryChargeProgress -= cost;
      this.batteryChargeStep += 1;
      this.aiBatteryMs = Math.min(this.maxBatteryMs, this.aiBatteryMs + 1000);
      guard += 1;
    }
    // While full, never bank more than one pending increment (anti-hoard).
    if (this.aiBatteryMs >= this.maxBatteryMs) {
      const cap = this.nextBatteryChargeCost();
      if (this.batteryChargeProgress > cap) this.batteryChargeProgress = cap;
    }
    // Track B: milestones (1.48^n). Multiple level-ups resolve in one intake.
    let hits = 0;
    this.milestoneProgress += norm;
    let threshold = this.nextMilestoneThreshold();
    while (this.milestoneProgress >= threshold && hits < 8) {
      this.milestoneProgress -= threshold;
      this.milestoneIndex += 1;
      hits += 1;
      this.milestoneQueue.push(this.milestoneIndex);
      this.pushLog(translate('log.milestone', { n: this.milestoneIndex }));
      threshold = this.nextMilestoneThreshold();
    }
    // Rank rolling window (frozen while autopilot drives — intake is skipped then).
    this.rollingBuckets[this.rollingBucketPos] += norm;
    const prevRank = this.scoreRank;
    this.recomputeScoreRank();
    if (this.scoreRank !== prevRank) this.recomputeModifiers();
    return hits;
  }

  /** Advance the rolling rank window clock (called only when not paused / not autopilot). */
  advanceScoreWindow(deltaMs: number): void {
    if (!Number.isFinite(deltaMs) || deltaMs <= 0) return;
    this.rollingBucketMs += deltaMs;
    let guard = 0;
    while (this.rollingBucketMs >= SCORE_BUCKET_MS && guard < 4) {
      this.rollingBucketMs -= SCORE_BUCKET_MS;
      this.rollingBucketPos = (this.rollingBucketPos + 1) % SCORE_WINDOW_BUCKETS;
      this.rollingBuckets[this.rollingBucketPos] = 0;
      const prevRank = this.scoreRank;
      this.recomputeScoreRank();
      if (this.scoreRank !== prevRank) this.recomputeModifiers();
      guard += 1;
    }
  }

  /**
   * Inject battery charge (chip pickup / milestone / shop). Returns overflow ms
   * beyond the current ceiling (GameScene converts overflow to score + bomb).
   */
  injectBattery(ms: number): number {
    if (!Number.isFinite(ms) || ms <= 0) return 0;
    const max = this.maxBatteryMs;
    const cur = clamp(this.aiBatteryMs, 0, max);
    const next = Math.min(max, cur + ms);
    const added = Math.max(0, next - cur);
    this.aiBatteryMs = next;
    return Math.max(0, ms - added);
  }

  /** Consume the oldest crossed milestone number for airdrop selection. */
  shiftMilestoneNumber(): number {
    const n = this.milestoneQueue.length > 0 ? this.milestoneQueue.shift() : undefined;
    return n ?? this.milestoneIndex;
  }

  /** AI Director milestone smart pick (independent from the normal loot budget). */
  pickMilestoneReward(ctx: MilestoneCtx, numOverride?: number): MilestoneReward {
    const num = numOverride ?? this.milestoneIndex;
    const diff = this.spec.id;
    // Classic arcade EXTEND: every 3rd milestone guarantees a life shard / 1UP.
    if (num > 0 && num % 3 === 0) {
      if ((num === 6 || num === 9) && diff !== 'hard' && ctx.lowLife && ctx.lives <= 2 && this.oneUpQuotaLeft > 0) {
        return 'ONE_UP';
      }
      return 'LIFE_SHARD';
    }
    if (ctx.lowLife && ctx.shield <= 0) {
      return ctx.shield >= 2 ? 'REPAIR_KIT' : 'SHIELD';
    }
    if (ctx.bombs <= 1) return 'BOMB_CELL';
    if (ctx.weaponLevel < ctx.expectedWeaponLevel) {
      if (ctx.weaponLevel >= 6 || ctx.awakenTier >= 3) return 'OVERDRIVE';
      return 'CRYSTAL_WEAPON';
    }
    const highRank = this.scoreRank === 'A' || this.scoreRank === 'S' || this.scoreRank === 'SS';
    if (highRank && !ctx.lowLife) {
      // S/SS bias toward copilot / orbital / awaken charge.
      if (this.scoreRank === 'S' || this.scoreRank === 'SS') {
        if (ctx.weaponLevel >= 6 && ctx.awakenTier < 3 && this.rng() < 0.4) return 'CRYSTAL_WEAPON';
        if (!ctx.copilotActive) return 'AI_COPILOT';
        if (this.rng() < 0.6) return 'SUPPORT_ORBITAL';
        return this.rng() < 0.7 ? 'SUPPORT_AIRSTRIKE' : 'BATTERY_2S';
      }
      if (!ctx.copilotActive) return 'AI_COPILOT';
      if (!ctx.supportActive) return this.rng() < 0.55 ? 'SUPPORT_AIRSTRIKE' : 'SUPPORT_ORBITAL';
      return this.rng() < 0.5 ? 'SUPPORT_ORBITAL' : 'BATTERY_2S';
    }
    if (ctx.lowLife && ctx.lives < ctx.maxLives) return 'REPAIR_KIT';
    if (ctx.weaponLevel < 6) return 'CRYSTAL_WEAPON';
    if (ctx.bombs < 5) return 'BOMB_CELL';
    if (ctx.shield < 2) return 'SHIELD';
    return 'BATTERY_2S';
  }

  /* ---- Track C: requisition shop ---- */

  private shopActIndex(): number {
    return Math.max(1, this.clearedStageActs + this.actNumber);
  }

  shopCost(id: ShopItemId): number {
    const def = SHOP_ITEM_DEFS[id];
    if (!def) return 0;
    const rec = this.reqPurchases[id];
    return Math.round(def.base * Math.pow(def.growth, rec ? rec.count : 0));
  }

  /** Purchase cadence limit in acts (0 = unlimited). */
  shopLimitInterval(id: ShopItemId): number {
    if (id === 'shield') return this.spec.id === 'hard' ? 2 : 1;
    if (id === 'bomb') return 1;
    if (id === 'shard') return 2;
    if (id === 'support') return 1;
    return 0;
  }

  shopLimitLabel(id: ShopItemId): string {
    if (id === 'battery') return '不限购';
    if (id === 'shield') return this.spec.id === 'hard' ? '每 2 幕限 1' : '每幕限 1';
    if (id === 'shard') return '每 2 幕限 1';
    return '每幕限 1';
  }

  shopLimitBlocked(id: ShopItemId): boolean {
    const interval = this.shopLimitInterval(id);
    if (interval <= 0) return false;
    const rec = this.reqPurchases[id];
    if (!rec || rec.lastAct <= 0) return false;
    return this.shopActIndex() - rec.lastAct < interval;
  }

  peekNextSupportKind(): ShopSupportKind {
    const i = this.reqPurchases.support.count % 3;
    return i === 0 ? 'SUPPORT_WINGMAN' : i === 1 ? 'SUPPORT_AIRSTRIKE' : 'SUPPORT_ORBITAL';
  }

  /** Deducts REQ + updates exponential price count + act limit + decision log. */
  purchaseShopItem(id: ShopItemId): boolean {
    const def = SHOP_ITEM_DEFS[id];
    if (!def) return false;
    if (this.shopLimitBlocked(id)) return false;
    const cost = this.shopCost(id);
    if (this.reqPoints < cost) return false;
    const supportNext = id === 'support' ? this.peekNextSupportKind() : '';
    this.reqPoints -= cost;
    const rec = this.reqPurchases[id];
    rec.count += 1;
    rec.lastAct = this.shopActIndex();
    if (id === 'support') this.pendingShopSupport = supportNext;
    // Defensive purchases nudge the sustain statistics (no extra sustain pity).
    if (id === 'shield' || id === 'bomb') {
      this.sinceSustainMs = 0;
      this.budget = Math.max(0, this.budget - 10);
    }
    this.pushLog(translate('log.shopRedeem', { name: def.name, cost, left: this.reqPoints }));
    return true;
  }

  /** Called at next-act start to deliver a purchased support beacon. */
  consumePendingShopSupport(): ShopSupportKind | '' {
    const s = this.pendingShopSupport;
    this.pendingShopSupport = '';
    return s;
  }

  /** 玩家在强化三选一中选下 1 张卡 → 敌军立即同步反制进化。 */
  onPerkPicked(perkId: PerkId, label: string): void {
    const gain = this.spec.id === 'hard' ? 1.25 : 1;
    const cat = PERK_EVO[perkId]?.cat ?? 'armor';
    this.evoPoints += gain;
    if (cat === 'armor') this.evoArmor += gain;
    else if (cat === 'shield') this.evoShield += gain;
    else this.evoRush += gain;
    this.lastEvoCounter = label;
    this.pushLog(`[${label} · ${this.evoLabel}]`);
    this.recomputeModifiers();
  }

  /* ---- v1.9 反挂机 LOCK_ON 静止目标点名 ---- */
  /** 玩家连续 ≥2.5s 位移 <28px 且场上存在敌人/Boss 时由 GameScene 调用。 */
  triggerLockOn(x: number, y: number, now: number): void {
    if (this.lockOnActive) return;
    this.lockOnActive = true;
    this.lockOnUntil = now + 2600;
    this.lockOnX = x;
    this.lockOnY = y;
    this.lockOnRushPending = true;
    this.lockOnTriggerCount += 1;
    this.pushLog(translate('log.lockOn'));
  }

  /** 每帧调用：超时、或主动操作移动离开锁定点（>26px）立即解除；无输入慢速漂移时锚点跟随。 */
  updateLockOn(now: number, px: number, py: number, idleInput = false): void {
    if (!this.lockOnActive) return;
    if (now >= this.lockOnUntil) {
      this.lockOnActive = false;
      return;
    }
    const dx = px - this.lockOnX;
    const dy = py - this.lockOnY;
    if (dx * dx + dy * dy > 26 * 26) {
      if (idleInput) {
        // 沙暴阵风等环境漂移：无操作时锚点跟随，锁定不因缓慢漂移而失效。
        this.lockOnX = px;
        this.lockOnY = py;
      } else {
        this.lockOnActive = false;
      }
    }
  }

  /** LOCK_ON 期间敌方狙击散偏强制归零（精确瞄准站桩位置）。 */
  effectiveAimScatterDeg(): number {
    return this.lockOnActive ? 0 : this.modifiers.aimScatterDeg;
  }

  /** 一次性消费「请求突袭部队」信号（由 GameScene 派发高速突袭/激光发射器）。 */
  consumeLockOnRush(): boolean {
    const p = this.lockOnRushPending;
    this.lockOnRushPending = false;
    return p;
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
    this.hasRunSession = true;
    this.runFinalized = false;
    this.stageClearedRecorded = false;
    this.runMode = opts.mode;
    this.stageId = opts.stageId;
    this.setDifficulty(opts.difficulty);
    // v1.9: 新一局清零 EVO 进化与 LOCK_ON 点名状态（同局跨关累计）。
    this.resetEvo();
    // v2.0: 新一局清零积分奖励经济（电池池 / 军功 / 里程碑 / 评级窗口）。
    this.resetScoreRewards();

    // 清零单例 telemetry 全部单局累计字段，杜绝重试/第2局污染
    const t = this.telemetry;
    t.kills = 0;
    t.graze = 0;
    t.combo = 0;
    t.maxCombo = 0;
    t.comboActive = false;
    t.damageEvents = 0;
    t.enemyTtlSumMs = 0;
    t.enemyTtlCount = 0;
    t.heavyTtlSumMs = 0;
    t.heavyTtlCount = 0;
    t.bossActive = false;
    t.bossHpRatio = 1;
    t.bossElapsedMs = 0;

    const p = this.activeProfile();
    this.historicalSkill = this.profile.lockedCurve ? 0.5 : p.historicalSkillEWMA;
    this.liveSkill = clamp(0.34 + this.historicalSkill * 0.32, 0, 1);
    this.skillSum = this.liveSkill;
    this.skillSamples = 1;
    this.tension = 0.22;
    this.intensity = this.computeIntensity();
    this.phase = 'BUILD_UP';
    this.phaseBeforeRescue = 'BUILD_UP';
    this.phaseRemainingMs = 14000;
    this.phaseBeforeRescueRemainingMs = 14000;
    this.lastSampleAt = -1;
    this.damageTimes.fill(-999999);
    this.damageCursor = 0;
    this.lastSampleKills = 0;
    this.lastSampleGraze = 0;
    this.lastSampleWeapons.fill(0);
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
    this.clearedStageActs = 0;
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
    this.budgetOverflow = 0;
    this.pityInFlightUntilMs = 0;
    this.resetV3State(false);
    this.resetCategoryCaps();
    this.logs = ['', '', ''];
    this.logHead = 0;
    this.prepareStage(opts.stageId);

    this.pushLog(translate('log.runStart', { gen: this.profile.generation, diff: this.spec.en, mode: this.profile.lockedCurve ? translate('log.locked') : translate('log.adaptive') }));
    this.recomputeModifiers();

    if (this.sampleTimer) this.sampleTimer.remove(false);
    this.sampleTimer = scene.time.addEvent({ delay: SAMPLE_MS, loop: true, callback: this.sample, callbackScope: this });
  }

  prepareStage(stageId: string, bossId?: string, resumed = false): void {
    this.stageId = stageId;
    this.stageBossId = bossId ?? '';
    this.stageClearedRecorded = false;
    // Stage transitions clear all pickups, so no 1UP / autopilot chip from the previous stage remains in flight.
    this.pendingOneUps = 0;
    this.pendingAutopilot = 0;
    this.budget = this.spec.id === 'easy' ? 80 : 60;
    this.budgetMax = 120;
    this.budgetOverflow = 0;
    this.pityInFlightUntilMs = 0;
    this.sinceUpgradeMs = 0;
    this.sinceSustainMs = 0;
    this.sinceSupportMs = 0;
    this.rescueUsedThisStage = 0;
    this.rescueDropCooldown = 0;
    if (!resumed) {
      this.stageDangerSample = 0;
      this.stageDangerRuns += 1;
    }
    this.stageDangerWarned = false;
    this.eliteRolls = 0;
    this.actNumber = 1;
    this.overtimeLevel = 0;
    this.actsCompleted = 0;
    this.elitePressure = false;
    this.actBiasChoice = 'maintain';
    this.pendingBias = ''; // 防止上一关决战前的表态泄露至下一关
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
      // Hard 直接 9s 进节奏；其余难度保留 14s 开场缓冲
      this.phaseRemainingMs = this.spec.id === 'hard' ? PHASE_SPECS.BUILD_UP.minMs : 14000;
    }
    // Stage 01 opening cushion only for Easy/Normal (Hard is 9s fast start)
    if (stageId === 'stage1_desert' && this.spec.id !== 'hard') {
      this.phaseRemainingMs = Math.max(this.phaseRemainingMs, 14000);
    }
    // Also plan blitz squads here so resumed checkpoints still get raids this act.
    this.planBlitz();
    const profile = this.activeProfile();
    const danger = profile.stageDangerMap[stageId];
    if (!this.profile.lockedCurve && danger && danger.danger > 0.65) {
      this.phaseRemainingMs = 11000;
      this.stageDangerWarned = true;
      this.pushLog(translate('log.dangerMemory', { danger: danger.danger.toFixed(2) }));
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
        this.pushLog(translate('log.bossMemory', { threat: bossEntry.lethality.toFixed(2), pct: Math.round(this.bossCaution * 100) }));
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
    if (!this.hasRunSession || this.runFinalized) return;
    this.runFinalized = true;
    const p = this.activeProfile();
    const survival = clamp(this.telemetry.lives / Math.max(1, this.spec.lives), 0, 1);
    const avgSkill = this.skillSamples > 0 ? this.skillSum / this.skillSamples : this.liveSkill;
    const comboScore = clamp(this.telemetry.maxCombo / 30, 0, 1);
    const runSkill = clamp(avgSkill * 0.55 + survival * 0.25 + comboScore * 0.10 + (victory ? 0.10 : 0), 0, 1);
    const telemetryPaused = this.telemetry.autopilotActive;

    if (!telemetryPaused && !this.profile.lockedCurve) {
      p.historicalSkillEWMA = clamp(p.historicalSkillEWMA * (1 - EWMA_HISTORY_ALPHA) + runSkill * EWMA_HISTORY_ALPHA, 0, 1);
      const drift = (runSkill - 0.5) * 0.05 + (victory ? 0.015 : -0.02);
      p.tuningBias = clamp(p.tuningBias + drift, -0.12, 0.12);
      if (victory) {
        p.clearStreak += 1;
        p.failStreak = 0;
      } else {
        p.failStreak += 1;
        p.clearStreak = 0;
      }
      if (!(victory && this.stageClearedRecorded)) {
        const hitScore = clamp((this.telemetry.damageEvents - this.runDamageStart) / 16, 0, 1);
        const danger = clamp(this.tension * 0.55 + (victory ? 0.10 : 0.35) + hitScore * 0.35, 0, 1);
        this.recordStageDanger(stageId, danger, !victory);
      }
    } else if (this.profile.lockedCurve) {
      p.tuningBias = 0;
    }

    // weaponPreference 改用占比 EWMA（带下限 0.25），永不锁死武器颜色
    const totalSamples = this.lastSampleWeapons[0] + this.lastSampleWeapons[1] + this.lastSampleWeapons[2];
    if (totalSamples > 0) {
      for (let i = 0; i < 3; i++) {
        const w = WEAPON_TYPES[i];
        const share = (this.lastSampleWeapons[i] / totalSamples) * 3.0;
        p.weaponPreference[w] = clamp(p.weaponPreference[w] * 0.72 + share * 0.28, 0.25, 2.5);
      }
    }

    this.profile.generation += 1;
    this.saveProfile();
    this.pushLog(translate('log.endIter', { gen: this.profile.generation, skill: runSkill.toFixed(2), bias: `${p.tuningBias >= 0 ? '+' : ''}${p.tuningBias.toFixed(3)}`, skip: telemetryPaused ? translate('log.endIterSkip') : '' }));
  }

  onStageCleared(stageId: string): void {
    if (this.stageClearedRecorded) return;
    this.stageClearedRecorded = true;
    this.clearedStageActs += this.actNumber;
    if (this.profile.lockedCurve) return;
    const danger = clamp(this.tension * 0.5 + (this.stageDangerSample / Math.max(1, this.stageDangerRuns)) * 0.5, 0, 1);
    this.recordStageDanger(stageId, danger, false);
    this.saveProfile();
  }

  onBossDefeated(bossId: string): void {
    if (this.profile.lockedCurve) return;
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
    if (this.profile.lockedCurve) return;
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
      this.basePlayerPowerEstimate = 1;
      this.telemetry.playerEstimatedDps = 1;
      this.ttkIntegral = 0;
    } else {
      this.ttkIntegral *= 0.5;
    }
    this.ttkPiTerm = clamp(this.ttkIntegral, -0.55, 2.4);
    this.windowTtlSumMs = 0;
    this.windowTtlCount = 0;
    this.windowHeavyTtlSumMs = 0;
    this.windowHeavyTtlCount = 0;
    this.windowEliteTtlSumMs = 0;
    this.windowEliteTtlCount = 0;
    this.lastAvgTtlMs = -1;
    this.lastTargetTtlMs = TARGET_TTL_LIGHT_MS;
    this.lastLoggedPi = 0;
    this.stompScore = 0;
    this.peakCombatScore = 0;
    this.activeEnemyBullets = 0;
    this.killBudgetAccum = 0;
    this.killBudgetWindowStart = 0;
    this.tensionPeakSinceRelax = 0;
    this.zoneMs.fill(0);
    this.bottomCampMs = 0;
    this.zoneWindowMs = 0;
    this.lastZoneAtMs = -1;
    this.tactic = 'NONE';
    this.tacticNextAt = 0;
    this.rewardTacticHoldUntilMs = 0;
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

  private consumePendingBias(context: 'nextAct' | 'finalBoss'): void {
    if (!this.pendingBias) return;
    this.actBiasChoice = this.pendingBias;
    this.pendingBias = '';
    const tag = context === 'finalBoss' ? translate('log.biasTagFinal') : translate('log.biasTag');
    this.pushLog(
      this.actBiasChoice === 'lower'
        ? translate('log.biasLower', { tag })
        : this.actBiasChoice === 'raise'
          ? translate('log.biasRaise', { tag })
          : translate('log.biasMaintain', { tag }),
    );
  }

  /** 选「迎战终极首领」前调用，使最后一次表态直接作用于终极 Boss。 */
  applyFinalBossPreference(): void {
    this.consumePendingBias('finalBoss');
    this.recomputeModifiers();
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
    // v2.0: 新幕适度回落一半充能递增阶数（严禁被动自动回电）。
    this.batteryChargeStep = Math.floor(this.batteryChargeStep * 0.5);
    // 注：每幕开始前 startMiniBoss() 已执行 clearRemainingEnemies() 清空杂兵
    this.t3Active = 0;
    this.consumePendingBias('nextAct');
    this.planBlitz();
    const caps = CATEGORY_CAPS[this.spec.id];
    const now = this.scene?.time.now ?? 0;
    // v1.9: 延战幕维持基准预算，不再按 1.6× 狂涨（稀缺感是核心体验）。
    const otBonus = 1;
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
    this.recomputeModifiers();
    this.budget = this.budgetMax;
    if (this.actBiasChoice === 'lower') {
      this.budgetOverflow = Math.min(80, this.budgetOverflow + 42);
      this.budget = Math.min(this.budgetMax + this.budgetOverflow, this.budget + 42);
    }
    this.pushLog(translate('log.actBudget', { act: this.actNumber, ot: this.overtimeLevel > 0 ? translate('log.actOtSuffix', { n: this.overtimeLevel, mult: (1 + 0.5 * this.overtimeLevel).toFixed(1) }) : '', up: this.oneUpQuotaLeft, upMax: this.oneUpQuotaTotal, auto: this.autopilotQuotaLeft, autoMax: this.autopilotQuotaTotal }));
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
    const w = Math.max(0.1, weight);
    this.telemetry.kills += w;
    const now = this.scene?.time.now ?? 0;
    if (now - this.killBudgetWindowStart >= 1000) {
      this.killBudgetWindowStart = now;
      this.killBudgetAccum = 0;
    }
    // 预算入账倍率封顶 1.5，使预算限流与高倍率 RELAX 掉落奖励解耦
    const gain = 2.2 * Math.min(2, w) * Math.min(1.5, this.modifiers.rewardMult);
    const used = Math.min(gain, Math.max(0, KILL_BUDGET_PER_SEC - this.killBudgetAccum));
    this.killBudgetAccum += used;
    this.budget = Math.min(this.budgetMax + this.budgetOverflow, this.budget + used);
  }

  /**
   * V3: records real survival time from "entered the arena (damage unlocked)"
   * to "destroyed", split by mob / heavy / elite class — the heart of the TTK
   * closed-loop controller.
   */
  noteEnemyTtl(ttlMs: number, heavy: boolean, isElite = false): void {
    if (!Number.isFinite(ttlMs) || ttlMs < 0 || ttlMs > 60000) return;
    this.telemetry.enemyTtlSumMs += ttlMs;
    this.telemetry.enemyTtlCount += 1;
    if (heavy && !isElite) {
      this.telemetry.heavyTtlSumMs += ttlMs;
      this.telemetry.heavyTtlCount += 1;
    }
    this.windowTtlSumMs += ttlMs;
    this.windowTtlCount += 1;
    if (isElite) {
      this.windowEliteTtlSumMs += ttlMs;
      this.windowEliteTtlCount += 1;
    } else if (heavy) {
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
    this.stageDangerSample = Math.min(this.stageDangerRuns * 4, this.stageDangerSample + 0.25);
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
    activeEnemyBullets = 0, basePlayerPower = -1,
  ): void {
    const t = this.telemetry;
    t.lives = lives;
    t.bombs = bombs;
    t.bombCharge = bombCharge;
    t.weaponLevel = weaponLevel;
    t.weaponType = weaponType;
    t.powerBoost = powerBoost;
    t.combo = combo;
    if (combo > t.maxCombo) t.maxCombo = combo;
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
    this.basePlayerPowerEstimate = basePlayerPower > 0
      ? clamp(basePlayerPower, 0.35, 24)
      : this.playerPowerEstimate;
    t.activeEnemyCount = activeEnemyCount;
    t.emptyScreenMs = emptyScreenMs;
    this.activeEnemyBullets = Math.max(0, activeEnemyBullets);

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
    const deltaMs = this.lastSampleAt < 0 ? SAMPLE_MS : clamp(now - this.lastSampleAt, 250, 6000);
    this.lastSampleAt = now;
    const dt = deltaMs / 1000;
    const t = this.telemetry;
    const spec = this.spec;

    // 0. V3 TTK 闭环（Boss 战自动冻结小怪积分）
    this.processTtkWindow();

    // 1. 遥测归一化
    const killRate = Math.max(0, t.kills - this.lastSampleKills) / dt;
    this.lastSampleKills = t.kills;
    const grazeRate = Math.max(0, t.graze - this.lastSampleGraze) / dt;
    this.lastSampleGraze = t.graze;
    const recentHits = this.recentDamageCount(now);
    const telemetryPaused = t.autopilotActive;

    this.overdriveFlashMs = Math.max(0, this.overdriveFlashMs - deltaMs);
    this.copilotFlashMs = Math.max(0, this.copilotFlashMs - deltaMs);
    const zoneWin = Math.max(1, this.zoneWindowMs);
    const bottomRatio = this.bottomCampMs / zoneWin;
    const leftRatio = this.zoneMs[0] / zoneWin;
    const centerRatio = this.zoneMs[1] / zoneWin;
    const rightRatio = this.zoneMs[2] / zoneWin;
    t.bottomCampRatio = clamp(bottomRatio, 0, 1);
    t.zoneBias = clamp(rightRatio - leftRatio, -1, 1);

    const bulletDensity = clamp(this.activeEnemyBullets / Math.max(1, this.enemyBulletCap * 0.55), 0, 1);
    const combatLoad = clamp(
      0.40 * clamp(t.activeEnemyCount / 6, 0, 1)
      + 0.35 * bulletDensity
      + 0.25 * clamp(grazeRate / 2.5 + killRate / 4.0, 0, 1),
      0, 1,
    );
    if (this.phase === 'PEAK') {
      this.peakCombatScore = Math.max(this.peakCombatScore, combatLoad);
    }

    if (!telemetryPaused) {
      const killCap = clamp(
        1.8 + 0.35 * (this.actNumber - 1) + 0.45 * Math.min(4, this.overtimeLevel)
          + 1.2 * (this.modifiers.spawnRateMult - 1),
        1.8, 5.2,
      );
      const killScore = clamp(killRate / killCap, 0, 1);
      const comboRatio = clamp(t.combo / 18, 0, 1) * (t.comboActive ? 1 : 0.55);
      const grazeScore = Math.max(clamp(grazeRate / 3.0, 0, 1), this.stompScore * 0.9);
      const safetyScore = clamp(1 - recentHits / 4, 0, 1);
      const resourceScore = clamp(
        (t.lives / Math.max(1, spec.lives)) * 0.55
        + (t.bombs / Math.max(1, spec.bombs)) * 0.25
        + (t.weaponLevel / 6) * 0.20,
        0, 1,
      );
      const bossDps = t.bossActive
        ? clamp((1 - t.bossHpRatio) / Math.max(0.25, t.bossElapsedMs / Math.max(1, t.expectedBossMs)), 0, 1.25)
        : 0.5;

      if (t.bossActive) {
        const bossRawSkill = 0.34 * clamp(bossDps, 0, 1)
          + 0.22 * safetyScore
          + 0.18 * grazeScore
          + 0.14 * comboRatio
          + 0.12 * resourceScore;
        this.liveSkill = clamp(this.liveSkill + (bossRawSkill - this.liveSkill) * EWMA_LIVE_ALPHA, 0, 1);
      } else if (!(t.activeEnemyCount === 0 && t.emptyScreenMs > 800)) {
        const rawSkill = 0.24 * killScore + 0.20 * comboRatio + 0.16 * grazeScore
          + 0.18 * safetyScore + 0.12 * resourceScore + 0.10 * clamp(bossDps, 0, 1);
        this.liveSkill = clamp(this.liveSkill + (rawSkill - this.liveSkill) * EWMA_LIVE_ALPHA, 0, 1);
      }

      this.skillSum += this.liveSkill;
      this.skillSamples += 1;

      const tensionRaw = clamp(
        0.16 + 0.32 * (1 - safetyScore) + 0.20 * (1 - resourceScore)
        + 0.14 * (t.bossActive ? 1 : 0) + 0.10 * (1 - this.liveSkill)
        + (this.phase === 'PEAK' ? 0.12 : 0),
        0, 1,
      );
      this.tension = clamp(this.tension + (tensionRaw - this.tension) * EWMA_TENSION_ALPHA, 0, 1);

      const wi = t.weaponType === 'red' ? 0 : t.weaponType === 'blue' ? 1 : 2;
      this.lastSampleWeapons[wi] += 1;
    }

    // 2. 保底计时 & 预算补充
    this.sinceUpgradeMs += deltaMs;
    this.sinceSustainMs += deltaMs;
    this.sinceSupportMs += deltaMs;
    this.rescueDropCooldown = Math.max(0, this.rescueDropCooldown - deltaMs);
    this.budgetMax = 120 * this.modifiers.rewardMult;
    this.budgetOverflow = Math.max(0, this.budgetOverflow - 4);
    this.budget = Math.min(
      this.budgetMax + this.budgetOverflow,
      this.budget + (this.phase === 'RELAX' ? 11 : 4.5) * this.modifiers.rewardMult,
    );

    // 3. FlowPhase 状态机（先更新峰值，再执行 RELAX 切换与门控判断）
    this.tensionPeakSinceRelax = Math.max(this.tensionPeakSinceRelax, this.tension);
    this.lastPhaseBeforeSample = this.phase;
    this.phaseRemainingMs -= deltaMs;
    this.updateFlowPhase(now, recentHits);
    this.refreshMinuteWindows(now);
    if (this.phase === 'RELAX' && this.lastPhaseBeforeSample !== 'RELAX') {
      const hadRealPeak = this.tensionPeakSinceRelax >= RELAX_SHOWER_PEAK_THRESHOLD
        || this.peakCombatScore >= 0.45;
      if (hadRealPeak) {
        this.relaxShowerPending = true;
        this.pushLog(translate('log.bountyOpen', { peak: Math.max(this.tensionPeakSinceRelax, this.peakCombatScore).toFixed(2) }));
      } else {
        this.pushLog(translate('log.bountySkip'));
      }
      this.tensionPeakSinceRelax = 0;
      this.peakCombatScore = 0;
    }

    // 4. 更新自适应强度与全部乘区
    this.intensity = this.computeIntensity();
    this.recomputeModifiers();

    // 5. V3 动态反制战术评估
    this.evaluateTactic(now, bottomRatio, centerRatio, leftRatio + rightRatio);
  }

  /**
   * V3: consumes the 2s TTK window → stomp scoring + PI update.
   * err > 0 means enemies die FASTER than the target TTK (raise meatiness);
   * err < 0 means the player is struggling (soften).
   */
  private processTtkWindow(): void {
    const n = this.windowTtlCount;
    if (n > 0 && !this.telemetry.bossActive) {
      const heavyShare = clamp(this.windowHeavyTtlCount / n, 0, 1);
      const eliteShare = clamp(this.windowEliteTtlCount / n, 0, 1);
      const lightShare = Math.max(0, 1 - heavyShare - eliteShare);
      const diffT = this.spec.id === 'easy' ? 1.1 : this.spec.id === 'hard' ? 0.9 : 1;
      const target = (
        TARGET_TTL_LIGHT_MS * lightShare
        + TARGET_TTL_HEAVY_MS * heavyShare
        + TARGET_TTL_ELITE_MS * eliteShare
      ) * diffT;
      const avg = this.windowTtlSumMs / n;

      const err = clamp((target - avg) / Math.max(target, avg), -1, 1);
      if (n >= TTK_MIN_SAMPLES && Math.abs(err) > PI_ERROR_DEADBAND) {
        const candidateIntegral = clamp(this.ttkIntegral + err * PI_INTEGRAL_GAIN, -0.6, 1.8);
        const candidatePi = clamp(0.40 * err + candidateIntegral, -0.55, 2.4);
        const previewHp = this.hpMultPreviewWith(candidatePi);
        const satHigh = previewHp >= this.spec.hpClamp[1] && err > 0;
        const satLow = previewHp <= this.spec.hpClamp[0] && err < 0;
        if (!satHigh && !satLow) {
          this.ttkIntegral = candidateIntegral;
        }
      }
      this.ttkPiTerm = clamp(0.40 * err + this.ttkIntegral, -0.55, 2.4);
      this.lastAvgTtlMs = avg;
      this.lastTargetTtlMs = target;

      if (this.ttkPiTerm - this.lastLoggedPi > 0.28 && avg < target * 0.75) {
        this.pushLog(translate('log.ttkFast', { s: (avg / 1000).toFixed(2), mult: this.hpMultPreviewWith(this.ttkPiTerm).toFixed(1) }));
        this.lastLoggedPi = this.ttkPiTerm;
      } else if (this.lastLoggedPi - this.ttkPiTerm > 0.3) {
        this.pushLog(translate('log.ttkSlow', { s: (avg / 1000).toFixed(2), mult: this.hpMultPreviewWith(this.ttkPiTerm).toFixed(1) }));
        this.lastLoggedPi = this.ttkPiTerm;
      }

      this.stompScore = avg < target * 0.90
        ? clamp((target * 0.90 - avg) / (target * 0.65), 0, 1)
        : 0;
    } else {
      this.stompScore = Math.max(0, this.stompScore - 0.2);
    }
    this.windowTtlSumMs = 0;
    this.windowTtlCount = 0;
    this.windowHeavyTtlSumMs = 0;
    this.windowHeavyTtlCount = 0;
    this.windowEliteTtlSumMs = 0;
    this.windowEliteTtlCount = 0;
  }

  private hpMultPreviewWith(piTerm: number): number {
    const base = this.phase === 'RESCUE' ? RESCUE_SPEC : PHASE_SPECS[this.phase];
    const powerK = Math.pow(clamp(this.playerPowerEstimate, 0.35, 24), 0.72);
    const biasStrength = this.actBiasChoice === 'lower' ? 0.85 : this.actBiasChoice === 'raise' ? 1.07 : 1;
    return base.enemyHp * powerK * (1 + 0.04 * Math.min(6, this.overtimeLevel)) * biasStrength
      * (1 + piTerm) * (0.92 + 0.08 * this.intensity);
  }

  /** V3: concurrent T3 (重装强化) ceiling scales with player power + live skill. */
  private t3ActiveCap(): number {
    const d = this.spec.id;
    const pk = clamp((this.playerPowerEstimate - 1) / 18, 0, 1);
    const sk = clamp((this.liveSkill - 0.45) / 0.45, 0, 1);
    const k = clamp(0.5 * pk + 0.5 * sk, 0, 1);
    const base = d === 'easy' ? 2 : d === 'hard' ? 4 : 3;
    const span = d === 'easy' ? 1 : d === 'hard' ? 3 : 2;
    return base + Math.round(span * k);
  }

  /** V3: every 8~12s re-reads the player's behaviour and flips the counter-tactic. */
  private evaluateTactic(now: number, bottomRatio: number, centerRatio: number, sideRatio: number): void {
    this.maybeRequestRewardWave(now);
    if (now < this.rewardTacticHoldUntilMs) {
      this.tactic = 'REWARD_WAVE';
      return;
    }
    if (now < this.tacticNextAt) return;
    this.tacticNextAt = now + 8000 + this.rng() * 4000;

    const t = this.telemetry;
    let next: CounterTactic = 'NONE';
    const cornerCamp = bottomRatio >= 0.56 && (centerRatio >= 0.42 || Math.abs(t.zoneBias) >= 0.45);
    if (cornerCamp || (bottomRatio >= 0.50 && sideRatio < 0.42)) {
      next = 'FLANK_RAID';
    } else if (t.weaponType === 'blue') {
      // 电弧激光 Lv.1 起即为直线贯穿光束 → 整段等级都切入敏捷散开编队
      next = 'AGILE_SWEEP';
    } else if (t.weaponType === 'purple' || (t.weaponType === 'red' && t.weaponLevel >= 4)) {
      next = 'ARMOR_WALL';
    }

    if (next !== this.tactic) {
      this.tactic = next;
      if (next === 'AGILE_SWEEP') this.pushLog(translate('log.aggroAgile'));
      else if (next === 'FLANK_RAID') this.pushLog(translate('log.aggroFlank'));
      else if (next === 'ARMOR_WALL') this.pushLog(translate('log.aggroArmor'));
      else this.pushLog(translate('log.aggroOff'));
    }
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
      this.tactic = 'REWARD_WAVE';
      this.rewardTacticHoldUntilMs = now + 8000;
      this.pushLog(translate('log.burstBounty'));
      return;
    }
    if (this.liveSkill > 0.80 && this.telemetry.weaponLevel >= 5 && this.stompScore > 0.6 && this.rng() < 0.30) {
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
    const skillTerm = (this.liveSkill - 0.5) * 0.56;
    // V3: high-control / stomp read (waves wiped far below target TTK) actively
    // raises pressure and StageDirector shrinks breathing gaps with it.
    const stompTerm = this.stompScore * 0.16;
    // v2.0: SS rank slightly lifts elite pressure (high score = hunted by enemies).
    const rankTerm = this.scoreRank === 'SS' ? 0.04 : 0;
    const raw = spec.baseAggression + historyTerm + biasTerm + prefTerm + skillTerm + streakTerm + bossTerm + stompTerm + rankTerm;
    return clamp(raw, spec.clampMin, spec.clampMax);
  }

  private updateFlowPhase(now: number, recentHits: number): void {
    const inDanger = this.isLowLife() && recentHits >= 2;
    const rescueAllowed = this.rescueUsedThisStage < this.spec.rescueMaxPerStage
      && now - this.lastRescueAt >= this.spec.rescueCooldownMs;

    if (this.phase === 'RESCUE') {
      if (this.phaseRemainingMs <= 0) {
        this.phase = this.phaseBeforeRescue;
        this.phaseRemainingMs = this.phaseBeforeRescueRemainingMs;
        this.pushLog(translate('log.rescueEnd'));
      }
      return;
    }

    if (inDanger && rescueAllowed) {
      this.phaseBeforeRescue = this.phase;
      this.phaseBeforeRescueRemainingMs = Math.max(4000, this.phaseRemainingMs);
      if (this.phase === 'RELAX') this.relaxShowerPending = false;
      this.phase = 'RESCUE';
      this.phaseRemainingMs = 4000 + this.rng() * 2000;
      this.rescueUsedThisStage += 1;
      this.lastRescueAt = now;
      this.sinceSupportMs = 0;
      this.pushLog(translate('log.rescueStart'));
      return;
    }

    if (this.phaseRemainingMs > 0) return;
    if (this.phase === 'BUILD_UP') {
      this.phase = 'PEAK';
      const scale = this.stageDangerWarned ? 0.85 : 1;
      const peakSpec = PHASE_SPECS.PEAK;
      this.phaseRemainingMs = (peakSpec.minMs + this.rng() * (peakSpec.maxMs - peakSpec.minMs)) * scale;
      this.pushLog(translate('log.peakStart'));
    } else if (this.phase === 'PEAK') {
      this.phase = 'RELAX';
      const relaxSpec = PHASE_SPECS.RELAX;
      this.phaseRemainingMs = relaxSpec.minMs + this.rng() * (relaxSpec.maxMs - relaxSpec.minMs);
      this.budgetOverflow = Math.min(60, this.budgetOverflow + 36);
      this.budget = Math.min(this.budgetMax + this.budgetOverflow, this.budget + 36);
      this.pushLog(translate('log.peakEnd'));
    } else {
      this.phase = 'BUILD_UP';
      const buildSpec = PHASE_SPECS.BUILD_UP;
      this.phaseRemainingMs = buildSpec.minMs + this.rng() * (buildSpec.maxMs - buildSpec.minMs);
      this.relaxShowerPending = false;
      this.pushLog(translate('log.relaxEnd'));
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
      base.spawnRate * (0.60 + 0.40 * this.intensity) * (1 + 0.04 * ot) * biasStrength,
      Math.max(0.70, spec.clampMin * 0.85),
      Math.min(1.90, spec.clampMax * 1.05),
    );
    // Bullet speed / fire rate hard caps are NEVER raised by act pressure or overtime (fairness).
    m.bulletSpeedMult = clamp(base.bulletSpeed * (0.78 + 0.22 * this.intensity), 0.85, BULLET_SPEED_CAP[spec.id]);
    m.fireRateMult = clamp(
      base.fireRate * (0.68 + 0.32 * this.intensity) * (this.actBiasChoice === 'lower' ? 0.90 : 1),
      0.72,
      FIRE_RATE_CAP[spec.id],
    );
    // V3 closed loop: base phase HP × player-power feed-forward (power^0.72 —
    // the player still FEELS the power fantasy) × PI correction from real TTK
    // error (dying too fast → meatier; struggling → softer). Fairness floor:
    // bullet caps / bullet-speed caps are untouched — only new spawns get HP.
    const powerK = Math.pow(clamp(this.playerPowerEstimate, 0.35, 24), 0.72);
    m.enemyHpMult = clamp(
      base.enemyHp * powerK * (1 + 0.04 * ot) * biasStrength
        * (1 + this.ttkPiTerm) * (0.92 + 0.08 * this.intensity) * this.evoHpMult
        * (this.scoreRank === 'SS' ? 1.02 : 1),
      spec.hpClamp[0],
      spec.hpClamp[1],
    );
    m.eliteChance = clamp(
      base.eliteChance * (0.7 + 0.45 * this.intensity) + (this.elitePressure ? 0.14 : 0) + 0.04 * ot + 0.03 * this.evoLevel
        + (this.scoreRank === 'SS' ? 0.03 : 0),
      0,
      0.48,
    );
    m.rewardMult = clamp(
      base.reward * (this.phase === 'RELAX' ? 1.25 : 1) * (this.actBiasChoice === 'lower' ? 1.18 : 1),
      0.8,
      2.2,
    );

    // V2 #5：全部采用平滑插值，并改用比例低血量 isLowLife()
    const t = this.telemetry;
    const inLowLife = this.isLowLife();
    const frustratedK = this.phase === 'RESCUE' ? 1
      : clamp((this.tension - 0.50) / 0.25, 0, 1) * (inLowLife ? 1 : 0.70);
    const dominatingK = clamp((this.liveSkill - 0.70) / 0.25, 0, 1) * (t.weaponLevel >= 5 ? 1 : 0.40);
    const biasDur = this.actBiasChoice === 'lower' ? 1.06 : this.actBiasChoice === 'raise' ? 0.94 : 1;
    m.buffDurationMult = clamp((1 + 0.26 * frustratedK - 0.18 * dominatingK) * biasDur, 0.78, 1.30);

    if (this.phase === 'RESCUE' || spec.id === 'easy' || inLowLife) {
      // Easy / 救场：8°~14° 散偏，导弹转向 0.65~0.90×
      const k = clamp(this.liveSkill / 0.55, 0, 1);
      m.enemyMissileTurnRateMult = 0.65 + 0.25 * k;
      m.aimScatterDeg = 14 - 6 * k;
    } else {
      const k = clamp((this.liveSkill - 0.35) / 0.65, 0, 1);
      const peakOrHard = this.phase === 'PEAK' || spec.id === 'hard';
      m.enemyMissileTurnRateMult = clamp(0.85 + 0.60 * k + (peakOrHard ? 0.05 : 0), 0.65, 1.50);
      if (peakOrHard) {
        // Hard / PEAK 高手：0.5°~2.5° 精准压位
        m.aimScatterDeg = clamp(2.5 - 2.0 * k, 0.5, 2.5);
      } else {
        // Normal：2.5°~6°
        m.aimScatterDeg = clamp(6 - 3.5 * k, 2.5, 6);
      }
    }
    if (this.actBiasChoice === 'raise') m.aimScatterDeg = clamp(m.aimScatterDeg - 1, 0.5, 18);
    else if (this.actBiasChoice === 'lower') m.aimScatterDeg = clamp(m.aimScatterDeg + 2, 0.5, 18);

    this.computeArtillery();
    this.budgetMax = 120 * m.rewardMult;
  }

  /**
   * Boss 军火库 artillery envelope (v3.4 分层强化).
   *
   * Every difficulty owns a hard envelope in BOSS_TIER_SPECS; live skill,
   * steady-state playerPower, EVO level, flow phase and the per-act stance only
   * move the slider INSIDE that envelope (`k` 0..1), so 游侠/王牌/噩梦 always
   * stay in their promised ranges and never cross tiers:
   *   - HP boost over the legacy baseline: 1.25~1.35 / 1.60~1.85 / 2.10~2.50
   *   - phasePaceMult (lower = faster):     0.95~0.85 / 0.85~0.72 / 0.74~0.58
   *   - leadAimFactor:                      0.15~0.30 / 0.45~0.65 / 0.70~0.88
   *   - comboChance:                        0~12% / 25~45% / 55~80%
   *   - rest window, shields, enrage, boss bullet cap, ring gap, pincer gap…
   */
  private computeArtillery(): void {
    const art = this.artillery;
    const specId = this.spec.id;
    const tier = BOSS_TIER_SPECS[specId];
    const skill = clamp(this.liveSkill, 0, 1);
    const struggling = this.phase === 'RESCUE' || this.isLowLife();
    const raise = this.actBiasChoice === 'raise';
    const lower = this.actBiasChoice === 'lower';

    // 使用不含临时 OVERDRIVE/临时支援的稳态基线功率；0.78 指数防后期秒杀
    const powerBoss = Math.pow(clamp(this.basePlayerPowerEstimate, 0.35, 24), 0.78);
    const powerK = clamp((powerBoss - 0.75) / 2.6, 0, 1);
    // Single 0..1 slider: 60 % live skill + 30 % power/EVO feed-forward + stance.
    let k = clamp(0.6 * skill + 0.3 * powerK + 0.06 * Math.min(5, this.evoLevel), 0, 1);
    if (this.phase === 'PEAK') k = clamp(k + 0.08, 0, 1);
    if (raise) k = clamp(k + 0.14, 0, 1);
    if (lower) k = clamp(k - 0.22, 0, 1);
    if (struggling) k = clamp(k * 0.35, 0, 1);

    /* ---- 1) Boss HP: legacy baseline × tier boost (clamped inside tier bounds) ---- */
    const legacyBase = (specId === 'easy' ? 0.90 : specId === 'hard' ? 1.16 : 1.02)
      * (0.90 + 0.24 * skill) * powerBoss;
    let legacyRaw = legacyBase * (raise ? 1.1 : lower ? 0.87 : 1);
    if (struggling) legacyRaw *= 0.85;
    const legacyClamp = LEGACY_BOSS_HP_CLAMP[specId];
    const baseline = clamp(legacyRaw, legacyClamp[0], legacyClamp[1]);
    const hpBoost = tier.hpBoost[0] + (tier.hpBoost[1] - tier.hpBoost[0]) * k;
    const boostedMin = legacyClamp[0] * tier.hpBoost[0];
    const boostedMax = legacyClamp[1] * tier.hpBoost[1];
    art.bossHpBaseline = baseline;
    art.bossHpTierMult = hpBoost;
    art.bossHpMult = clamp(baseline * hpBoost, boostedMin, boostedMax);
    art.miniBossHpMult = 1 + (art.bossHpMult - 1) * 0.6;

    /* ---- 2) Shield regeneration at phase transitions ---- */
    let regen = (tier.regenFrac[0] + (tier.regenFrac[1] - tier.regenFrac[0]) * k) * (raise ? 1.15 : lower ? 0.5 : 1);
    if (struggling) regen *= 0.4;
    art.bossRegenFrac = clamp(regen, 0, tier.regenFrac[1]);

    /* ---- 3) Phase pacing + breathing window (higher k → tighter) ---- */
    // tier.pace = [slowest(0.95/0.85/0.74), fastest(0.85/0.72/0.58)] with low/high k
    let pace = tier.pace[0] + (tier.pace[1] - tier.pace[0]) * k;
    art.phasePaceMult = clamp(pace, tier.pace[1], tier.pace[0]);
    // Breathing window inside the tier's [lo, hi] ms: low k stretches toward hi, high k tightens to lo.
    const restLo = tier.restMs[0];
    const restHi = tier.restMs[1];
    const restHiK = clamp(restHi - (restHi - restLo) * 0.85 * k, restLo, restHi);
    art.restMaxMs = restHiK;
    art.restMinMs = clamp(restLo + (restHiK - restLo) * 0.4, restLo, restHiK);

    /* ---- 4) Predictive lead-aim, combo chance, enrage threshold ---- */
    art.leadAimFactor = clamp(
      tier.leadAim[0] + (tier.leadAim[1] - tier.leadAim[0]) * k,
      tier.leadAim[0], tier.leadAim[1],
    );
    art.comboChance = clamp(
      tier.combo[0] + (tier.combo[1] - tier.combo[0]) * k,
      tier.combo[0], tier.combo[1],
    );
    art.enrageThreshold = tier.enrageThreshold;

    /* ---- 5) Cluster depth / star count, boss bullet cap, shields, gaps ---- */
    art.clusterDepth = tier.clusterDepth;
    art.clusterStars = tier.clusterStars;
    art.bossBulletCap = tier.bossBulletCap;
    art.bossShieldSegments = tier.shieldSegments;
    art.bossShieldFrac = tier.shieldFrac;
    art.bossShieldRegenPerSec = tier.shieldRegenPerSec;
    art.bossShieldBreakStunMs = tier.shieldBreakStunMs;
    art.ringGapDeg = tier.ringGapDeg;
    art.pincerGapPx = Math.max(96, tier.pincerGapPx);

    /* ---- 6) Trajectory shaping (sine ribbons / clusters / sweep lasers) ---- */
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
    const label = choice === 'lower' ? translate('log.prefLower') : choice === 'raise' ? translate('log.prefRaise') : translate('log.prefMaintain');
    this.pushLog(translate('log.prefWrite', { label }));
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
    this.pushLog(translate('log.blitzSchedule'));
  }

  private planBlitz(): void {
    const d = this.spec.id;
    const ot = this.overtimeLevel > 0;
    let first = d === 'hard' ? 1.0 : d === 'easy' ? 0.6 : 0.90;
    let second = d === 'hard' ? 0.75 : d === 'easy' ? 0.2 : 0.50;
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
    if (this.rng() < clamp(first, 0.15, 1)) n += 1;
    if (n > 0 && this.rng() < clamp(second, 0.05, 0.95)) n += 1;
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
      + (specId === 'hard' ? 0.10 : 0)
      + this.evoTierBonus;
    let t3 = 0;
    if (t.weaponLevel >= 4 && (act >= 2 || ot > 0) && skill > 0.55 && this.t3Active < this.t3ActiveCap()) {
      t3 = 0.05
        + clamp((skill - 0.55) / 0.45, 0, 1) * 0.22
        + (specId === 'hard' ? 0.07 : 0)
        + (act >= 3 ? 0.05 : 0)
        + this.evoTierBonus * 0.6;
    }
    if (this.actBiasChoice === 'raise') {
      t2 += 0.08;
      t3 += 0.05;
    } else if (this.actBiasChoice === 'lower') {
      t2 *= 0.5;
      t3 *= 0.4;
    }
    // v2.0: SS rank is "hunted by enemies" — slightly higher reinforced-tier odds.
    if (this.scoreRank === 'SS') {
      t2 += 0.04;
      t3 += 0.02;
    }
    t2 = clamp(t2, 0, 0.75);
    t3 = clamp(t3, 0, 0.35);
    const tierCap = 0.85;
    if (t2 + t3 > tierCap) {
      const k = tierCap / (t2 + t3);
      t2 *= k;
      t3 *= k;
    }
    let tier: 1 | 2 | 3 = 1;
    const r = this.rng();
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
    const frustrated = this.phase === 'RESCUE' || this.isLowLife();
    return Math.round(base * (frustrated ? 0.85 : 1) * (this.actBiasChoice === 'raise' ? 1.15 : 1));
  }

  /** Player shield TTL: 按难度收紧基础时长（Easy 24s / Normal 18s / Hard 13s），受挫时由 buffDurationMult 延长。 */
  playerShieldTtlMs(): number {
    const baseMs = this.spec.id === 'easy' ? 24000 : this.spec.id === 'hard' ? 13000 : 18000;
    return Math.round(baseMs * this.modifiers.buffDurationMult);
  }

  /** Chance for a spawned elite to carry a hex shield. v1.9: EVO 护盾桶追加概率。 */
  enemyEliteShieldChance(): number {
    let c = 0.22 + 0.20 * clamp(this.liveSkill - 0.5, 0, 0.5) + this.evoEliteShieldChance;
    if (this.actBiasChoice === 'raise') c += 0.12;
    if (this.actBiasChoice === 'lower') c *= 0.5;
    if (this.spec.id === 'easy') c *= 0.7;
    return clamp(c, 0.08, 0.75);
  }

  /** Mini-boss carries a shield from act 2 / overtime / hard. */
  wantsMiniBossShield(act: number, ot: number): boolean {
    return act >= 2 || ot > 0 || this.spec.id === 'hard';
  }

  /** Called once when a new enemy is spawned; returns true to promote it to elite. */
  rollElite(): boolean {
    this.eliteRolls += 1;
    if (this.eliteRolls % 2 === 0) return false; // avoid back-to-back elites
    return this.rng() < this.modifiers.eliteChance;
  }

  /* ---------------------------------------------------------------- */
  /*  Loot budget & explainable drop decisions                         */
  /* ---------------------------------------------------------------- */

  private weightItems: LootKind[] = new Array<LootKind>(16);
  private weightValues = new Float64Array(16);
  private weightCount = 0;

  private canDrop(kind: LootKind, now: number, ignoreBudget = false): boolean {
    const cat = ITEM_CATEGORY[kind];
    const c = this.categories[cat];
    if (now - c.lastMs < c.cooldownMs || c.actBudget <= 0 || c.minuteBudget <= 0) return false;
    const alwaysIgnore = cat === 'oneUp' || cat === 'aiTactical';
    if (!ignoreBudget && !alwaysIgnore && this.budget < this.dropCost(cat)) return false;
    return true;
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
    if (cat !== 'oneUp' && cat !== 'aiTactical') {
      this.budget = Math.max(0, this.budget - this.dropCost(cat));
    }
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
      if (kind === 'AI_COPILOT') this.pushLog(translate('log.pickCopilot'));
    }
    if (kind === 'ONE_UP') {
      this.pendingOneUps = Math.max(0, this.pendingOneUps - 1);
      this.oneUpUsed += 1;
    }
    if (kind === 'AI_AUTOPILOT') {
      this.pendingAutopilot = Math.max(0, this.pendingAutopilot - 1);
      this.autopilotUsed += 1;
      this.pushLog(translate('log.pickAutopilot', { left: this.autopilotQuotaLeft, total: this.autopilotQuotaTotal }));
    }
  }

  /** Called by LootSystem when a pickup drifts off-screen uncollected. */
  noteLootMissed(kind: LootKind): void {
    const cat = ITEM_CATEGORY[kind];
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
      this.pushLog(translate('log.autopilotMissed'));
      return;
    }
    if (kind !== 'MEDAL') {
      this.refundCategoryBudget(cat);
      this.budget = Math.min(this.budgetMax + this.budgetOverflow, this.budget + this.dropCost(cat));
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
    this.pushLog(translate('log.autopilotStart', { s: durationSec.toFixed(0), left: this.autopilotQuotaLeft, total: this.autopilotQuotaTotal }));
  }

  noteAutopilotEnded(reason: string): void {
    this.pushLog(translate('log.autopilotEnd', { reason }));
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
    const pityWeapon = this.sinceUpgradeMs >= spec.upgradePityMs && this.categories.weapon.actBudget > 0;
    const pitySustain = this.sinceSustainMs >= spec.sustainPityMs && this.categories.sustain.actBudget > 0;
    // v1.9: RELAX 赏金期收敛——只有真实压力峰值后的 relaxShowerPending 才算赏金期，
    // 且改为「少量黄金勋章 + 最多 1 件普通补给」，不再漫天狂掉大件。
    const shower = this.relaxShowerPending || ctx.bossPart || ctx.bossKill;
    this.relaxShowerPending = false;
    d.shower = shower;

    if (shower) {
      d.medals = 4 + Math.floor(this.rng() * 3);
    } else if (phase === 'RELAX' || ctx.killValue >= 260 || this.rng() < 0.22 * this.modifiers.rewardMult) {
      d.medals = phase === 'RELAX' ? 2 + Math.floor(this.rng() * 2) : 1;
    }
    d.medalValue = MEDAL_VALUES[Math.min(4, state.medalChain)];

    const ignoreBudget = ctx.isElite || ctx.bossPart || ctx.bossKill || shower || pityWeapon || pitySustain;
    this.weightCount = 0;

    const weaponGap = Math.max(0, state.expectedWeaponLevel - state.weaponLevel);
    const sustainMult = (dominating ? 0.3 : 1) * (1 + failStreak * 0.12 + bossCaution * 0.45);
    const supportMult = antiFarm ? 0.35 : 1;
    const riskMult = 1 + clearStreak * 0.06;

    this.pushDropWeight('CRYSTAL_WEAPON', (1.0 + weaponGap * 1.3 + (pityWeapon ? 2.4 : 0)) * (state.weaponLevel < 6 ? 1 : 0.2 + state.crystalBonus) * (phase === 'RELAX' ? 1.35 : 1) * (1 + state.crystalBonus), now, ignoreBudget);
    this.pushDropWeight('MISSILE_POD', state.missilePodLevel >= 3 ? 0 : (0.55 * (3 - state.missilePodLevel) * (state.weaponLevel >= 3 ? 1.35 : 0.8) + (pityWeapon ? 0.6 : 0)), now, ignoreBudget);
    this.pushDropWeight('OVERDRIVE', 0.32 * (!state.overdriveActive ? 1 : 0.1) * (dominating ? 0.35 : 1) * (state.weaponLevel >= 5 ? 1.5 : 1) * riskMult, now, ignoreBudget);

    this.pushDropWeight('SHIELD', (0.55 + (state.shield <= 0 ? 1.25 : 0) + (danger ? 1.9 : 0)) * sustainMult, now, ignoreBudget);
    const fullHealthy = state.lives >= state.maxLives && state.shield > 0 && !danger;
    this.pushDropWeight('REPAIR_KIT', fullHealthy ? 0 : (0.42 + (state.lives < state.maxLives || state.shield <= 0 ? 1.3 : 0) + (danger ? 1.4 : 0) + (pitySustain ? 2.0 : 0)) * sustainMult, now, ignoreBudget);
    this.pushDropWeight('LIFE_SHARD', (0.38 + state.lifeShards * 0.55 + (state.lives <= 2 ? 0.5 : 0)) * sustainMult, now, ignoreBudget);
    // v1.9: HARD 唯一的随机 1UP 来源——击败大 Boss 的极低概率安慰奖（每局限 1 次）。
    const hardBossOneUp = this.spec.id === 'hard' && ctx.bossKill
      && this.oneUpUsed + this.pendingOneUps < 1
      && this.rng() < HARD_BOSS_ONE_UP_CHANCE;
    this.pushDropWeight('ONE_UP', (this.oneUpUsed + this.pendingOneUps < Math.max(this.oneUpQuotaTotal, hardBossOneUp ? 1 : 0)
        && state.lives <= 2 && !antiFarm) || hardBossOneUp
      ? 0.08 + (state.lives === 1 ? 0.22 : 0) + (ctx.bossKill ? 0.6 : 0) : 0, now, ignoreBudget);
    this.pushDropWeight('BOMB_CELL', state.bombs >= 5 ? 0 : (0.45 + (state.bombs <= 1 ? 1.4 : state.bombs >= 4 ? -0.25 : 0) + (pitySustain ? 0.6 : 0)) * sustainMult, now, ignoreBudget);

    this.pushDropWeight('SUPPORT_WINGMAN', 0.42 * (!state.supportActive ? 1.4 : 0.15) * supportMult * (phase === 'BUILD_UP' ? 1.25 : 1), now, ignoreBudget);
    this.pushDropWeight('SUPPORT_AIRSTRIKE', (0.38 + (danger ? 1.9 : 0) + (ctx.bossPart ? 0.8 : 0) + bossCaution * 0.35) * supportMult, now, ignoreBudget);
    this.pushDropWeight('SUPPORT_ORBITAL', (0.32 + (dominating ? 1.4 : 0) + (ctx.isElite || ctx.bossPart ? 0.9 : 0)) * riskMult, now, ignoreBudget);

    const copilotBase = spec.id === 'hard' ? 0.26 : spec.id === 'normal' ? 0.34 : 0.38;
    const copilotBoost = (phase === 'RESCUE' ? 1.8 : 1)
      * (this.sinceSupportMs >= spec.sustainPityMs ? 1.6 : 1)
      * (state.copilotActive ? 0.22 : 1)
      * (phase === 'BUILD_UP' ? 1.15 : 1);
    this.pushDropWeight('AI_COPILOT', copilotBase * copilotBoost * supportMult, now, ignoreBudget);

    const autoQuotaLeft = this.autopilotQuotaTotal - this.autopilotUsed - this.pendingAutopilot;
    let autopilotWeight = 0;
    if (autoQuotaLeft > 0) {
      if (spec.id === 'easy') {
        autopilotWeight = 0.22 + (profile.failStreak >= 2 ? 0.34 : 0) + (state.lives <= 2 ? 0.24 : 0) + bossCaution * 0.15;
      } else if (spec.id === 'normal') {
        autopilotWeight = 0.06 + (state.lives <= 1 ? 0.05 : 0);
      } else {
        autopilotWeight = 0.08;
      }
    }
    this.pushDropWeight('AI_AUTOPILOT', autopilotWeight, now, ignoreBudget);

    this.pushDropWeight('MAGNET', 0.30 * (phase === 'RELAX' ? 2.6 : 1) * (shower ? 1.4 : 1), now, ignoreBudget);
    this.pushDropWeight('CHRONO_CHIP', 0.24 * (danger || state.lives <= 1 ? 2.8 : dominating ? 1.4 : 0.7) * supportMult * (1 + bossCaution * 0.8), now, ignoreBudget);

    const n = this.weightCount;
    if (dominating) {
      for (let i = 0; i < n; i++) {
        const k = this.weightItems[i];
        if (ITEM_CATEGORY[k] === 'sustain') this.weightValues[i] *= 0.35;
        if (k === 'SUPPORT_ORBITAL' || k === 'CHRONO_CHIP') this.weightValues[i] *= 1.6;
      }
    }

    const pityActive = (pityWeapon || pitySustain) && now >= this.pityInFlightUntilMs;
    // v1.9 爆率稀缺化：普通杂兵 0.015~0.055（原 0.06~0.40）；
    // 精英必掉 45%（HARD 38%）；中 Boss/Boss 击破仍必掉高价值奖励。
    const eliteDropChance = this.spec.id === 'hard' ? 0.38 : 0.45;
    const baseChance = ctx.bossPart || ctx.bossKill ? 1
      : ctx.isElite ? eliteDropChance
        : shower ? 0.35
          : pityActive ? 0.85
            : clamp(0.028 * this.modifiers.rewardMult + ctx.killValue / 9000, 0.015, 0.055);

    if (n > 0 && this.rng() < baseChance) {
      let total = 0;
      for (let i = 0; i < n; i++) total += this.weightValues[i];
      let pick = this.rng() * total;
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
      if (pityActive) {
        this.pityInFlightUntilMs = now + 3500;
        if (pityWeapon) this.sinceUpgradeMs = Math.max(0, spec.upgradePityMs - 8000);
        if (pitySustain) this.sinceSustainMs = Math.max(0, spec.sustainPityMs - 8000);
      }

      // v1.9: 双掉落从 45% 砍到 10%（精英）/ 65%（中 Boss/Boss 击破保住奖励高潮）。
      const doubleChance = ctx.bossPart || ctx.bossKill ? 0.65 : ctx.isElite ? 0.10 : 0.15;
      if ((shower || ctx.isElite) && this.budget >= 20 && this.rng() < doubleChance) {
        let total2 = 0;
        for (let i = 0; i < n; i++) {
          if (i !== chosenIdx && this.canDrop(this.weightItems[i], now, ignoreBudget)) {
            total2 += this.weightValues[i];
          }
        }
        if (total2 > 0) {
          let pick2 = this.rng() * total2;
          let second: LootKind | null = null;
          for (let i = 0; i < n; i++) {
            if (i === chosenIdx || !this.canDrop(this.weightItems[i], now, ignoreBudget)) continue;
            pick2 -= this.weightValues[i];
            if (pick2 <= 0) { second = this.weightItems[i]; break; }
          }
          if (second) {
            this.commitDrop(second, now);
            d.items[1] = second;
            d.count = 2;
          }
        }
      }

      if (chosen === 'ONE_UP') d.reason = translate('log.reasonOneUp');
      else if (chosen === 'AI_AUTOPILOT') d.reason = translate('log.reasonAutopilot');
      else if (chosen === 'AI_COPILOT') d.reason = translate('log.reasonCopilot');
      else if (ITEM_CATEGORY[chosen] === 'support') d.reason = translate('log.reasonSupport', { item: chosen });
      else if (shower) d.reason = translate('log.reasonShower', { item: chosen });
      else if (ctx.isElite) d.reason = translate('log.reasonElite', { item: chosen });
      else if (pityActive) d.reason = translate('log.reasonPity', { item: chosen });
      else d.reason = translate('log.reasonUtility', { item: chosen });
      this.pushLog(translate('log.lootDrop', { kind: d.shower ? translate('log.lootShowerKind') : translate('log.lootDropKind'), reason: d.reason, medals: d.medals > 0 ? translate('log.medalsSuffix', { n: d.medals }) : '' }));
    } else if (d.medals >= 6) {
      this.pushLog(translate('log.bountyMedalRain', { medals: d.medals }));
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
    let r = this.rng() * total;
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
      ttkIntegral: this.ttkIntegral,
      clearedStageActs: this.clearedStageActs,
      // v2.0 SCORE reward economy (sanitized so checkpoints never contain NaN)
      aiBatteryMs: this.finiteNum(this.aiBatteryMs, 0),
      batteryChargeStep: Math.max(0, Math.floor(this.finiteNum(this.batteryChargeStep, 0))),
      batteryChargeProgress: Math.max(0, this.finiteNum(this.batteryChargeProgress, 0)),
      reqPoints: Math.max(0, Math.floor(this.finiteNum(this.reqPoints, 0))),
      reqRemainder: clamp(this.finiteNum(this.reqRemainder, 0), 0, REQ_SCORE_UNIT),
      reqPurchases: {
        battery: { count: this.reqPurchases.battery.count, lastAct: this.reqPurchases.battery.lastAct },
        shield: { count: this.reqPurchases.shield.count, lastAct: this.reqPurchases.shield.lastAct },
        bomb: { count: this.reqPurchases.bomb.count, lastAct: this.reqPurchases.bomb.lastAct },
        shard: { count: this.reqPurchases.shard.count, lastAct: this.reqPurchases.shard.lastAct },
        support: { count: this.reqPurchases.support.count, lastAct: this.reqPurchases.support.lastAct },
      },
      milestoneIndex: Math.max(0, Math.floor(this.finiteNum(this.milestoneIndex, 0))),
      milestoneProgress: Math.max(0, this.finiteNum(this.milestoneProgress, 0)),
      scoreRank: this.scoreRank,
      rollingBuckets: Array.from(this.rollingBuckets, (v) => Math.max(0, this.finiteNum(v, 0))),
      rollingBucketPos: this.rollingBucketPos,
      rollingBucketMs: Math.max(0, this.finiteNum(this.rollingBucketMs, 0)),
      pendingShopSupport: this.pendingShopSupport,
    };
  }

  private finiteNum(v: unknown, fallback: number): number {
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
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
    if (Number.isFinite(Number(snap.ttkIntegral))) {
      this.ttkIntegral = clampNum(snap.ttkIntegral, -0.6, 1.8, 0);
      this.ttkPiTerm = clamp(this.ttkIntegral, -0.55, 2.4);
    }
    if (Number.isFinite(Number(snap.clearedStageActs))) {
      this.clearedStageActs = Math.max(0, Math.floor(Number(snap.clearedStageActs)));
    }
    // v2.0: restore SCORE reward economy with safe defaults for legacy saves.
    {
      const bs = this.batterySpec;
      const maxBat = this.maxBatteryMs;
      const rawBat = Number(snap.aiBatteryMs);
      if (snap.aiBatteryMs !== undefined && snap.aiBatteryMs !== null && Number.isFinite(rawBat)) {
        this.aiBatteryMs = clamp(rawBat, 0, maxBat);
      } else {
        this.aiBatteryMs = clamp(bs.startMs, 0, maxBat);
      }
      this.batteryChargeStep = Math.max(0, Math.min(100, Math.floor(clampNum(snap.batteryChargeStep, 0, 100, 0))));
      this.batteryChargeProgress = clampNum(snap.batteryChargeProgress, 0, 1e9, 0);
      this.reqPoints = Math.max(0, Math.floor(clampNum(snap.reqPoints, 0, 1e7, 0)));
      this.reqRemainder = clampNum(snap.reqRemainder, 0, REQ_SCORE_UNIT - 0.001, 0);
      for (let i = 0; i < SHOP_ITEM_ORDER.length; i++) {
        const id = SHOP_ITEM_ORDER[i];
        const rec = this.reqPurchases[id];
        const src = snap.reqPurchases && typeof snap.reqPurchases === 'object' ? snap.reqPurchases[id] : undefined;
        rec.count = src ? Math.max(0, Math.min(9999, Math.floor(clampNum(src.count, 0, 9999, 0)))) : 0;
        rec.lastAct = src ? Math.max(0, Math.min(999999, Math.floor(clampNum(src.lastAct, 0, 999999, 0)))) : 0;
      }
      this.milestoneIndex = Math.max(0, Math.min(9999, Math.floor(clampNum(snap.milestoneIndex, 0, 9999, 0))));
      this.milestoneProgress = clampNum(snap.milestoneProgress, 0, 1e9, 0);
      this.rollingBuckets.fill(0);
      let hasBuckets = false;
      if (Array.isArray(snap.rollingBuckets)) {
        const n = Math.min(SCORE_WINDOW_BUCKETS, snap.rollingBuckets.length);
        for (let i = 0; i < n; i++) {
          const v = Number(snap.rollingBuckets[i]);
          this.rollingBuckets[i] = Number.isFinite(v) && v > 0 ? v : 0;
        }
        hasBuckets = snap.rollingBuckets.length > 0;
      }
      this.rollingBucketPos = Math.max(0, Math.min(SCORE_WINDOW_BUCKETS - 1, Math.floor(clampNum(snap.rollingBucketPos, 0, SCORE_WINDOW_BUCKETS - 1, 0))));
      this.rollingBucketMs = clampNum(snap.rollingBucketMs, 0, SCORE_BUCKET_MS - 1, 0);
      this.recomputeScoreRank();
      if (!hasBuckets) {
        const r = snap.scoreRank;
        if (r === 'C' || r === 'B' || r === 'A' || r === 'S' || r === 'SS') this.scoreRank = r;
      }
      this.pendingShopSupport =
        snap.pendingShopSupport === 'SUPPORT_WINGMAN' || snap.pendingShopSupport === 'SUPPORT_AIRSTRIKE' || snap.pendingShopSupport === 'SUPPORT_ORBITAL'
          ? snap.pendingShopSupport : '';
      this.milestoneQueue.length = 0;
    }
    this.recomputeModifiers();
    this.pushLog(translate('log.loadRestore', { act: this.actNumber, ot: this.overtimeLevel > 0 ? translate('log.otSuffix', { n: this.overtimeLevel }) : '', phase: this.phase }));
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
    s.biasLabel = bias === 'lower' ? translate('bias.lower') : bias === 'raise' ? translate('bias.raise') : translate('bias.maintain');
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
    // v1.9 EVO + LOCK_ON debug
    s.evoLevel = this.evoLevel;
    s.evoLabel = this.evoLabel;
    s.evoHpMult = this.evoHpMult;
    s.evoEliteShieldChance = this.evoEliteShieldChance;
    s.evoRushMult = this.evoRushMult;
    s.evoLastCounter = this.lastEvoCounter;
    s.lockOn = this.lockOnActive;
    // v2.0 SCORE reward debug line
    s.scoreRank = this.scoreRank;
    s.normPerMin = this.normScorePerMin;
    s.reqPoints = this.reqPoints;
    s.hoardPct = this.hoardBonusPct;
    s.batteryMs = this.aiBatteryMs;
    s.batteryMaxMs = this.maxBatteryMs;
    s.milestoneIndex = this.milestoneIndex;
    s.milestoneProgress = this.milestoneProgress;
    s.nextMilestone = this.nextMilestoneThreshold();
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
