import type { GameMode } from './systems/Storage';
import type { FlowPhase } from './systems/AIDirector';
import type { ActPhaseId } from './config/runModes';
import type { PerkChoice } from './systems/PerkSystem';
import type { ScoreRank, ShopItemId } from './systems/AIDirector';

export interface BossHudState {
  name: string;
  title: string;
  hp: number;
  maxHp: number;
  phase: number;
  phases: number;
  phaseName: string;
  /** Mini-boss only: alive destructible turrets / total turrets. */
  partsAlive?: number;
  partsTotal?: number;
  isMini?: boolean;
}

export interface ActHudState {
  number: number;
  guaranteedActs: number;
  /** `ACT 2 / 5` or `OT-1 / 延战`. */
  label: string;
  isOvertime: boolean;
  overtimeLevel: number;
  overtimeMult: number;
  phase: ActPhaseId;
  phaseLabel: string;
  phaseProgress: number;
  actProgress: number;
  actTimeMs: number;
  stageElapsedMs: number;
  guaranteedMs: number;
  /** `15:00+` style suffix. */
  durationLabel: string;
  waiting: boolean;
}

export interface PerkHudState {
  /** Distinct cards owned. */
  count: number;
  /** Total stacked layers. */
  stacks: number;
}

export interface AwakenHudState {
  tier: number;
  charge: number;
  need: number;
  label: string;
}

export interface PerkChoicePayload {
  actNumber: number;
  overtimeLevel: number;
  choices: PerkChoice[];
}

export interface ActChoicePayload {
  actNumber: number;
  guaranteedActs: number;
  overtimeLevel: number;
  nextOvertimeLevel: number;
  currentMult: number;
  nextMult: number;
  stageElapsedMs: number;
  presetLabel: string;
  isInfinite: boolean;
}

export interface RevivePromptPayload {
  cost: number;
  actNumber: number;
  overtimeLevel: number;
  stageElapsedMs: number;
  stageLabel: string;
  stageName: string;
}

/** V2 #8: manual difficulty stance shown after every act mini-boss + perk pick. */
export interface PreferencePromptPayload {
  actNumber: number;
  overtimeLevel: number;
  /** Score multipliers each stance grants for the NEXT act. */
  mults: { lower: number; maintain: number; raise: number };
}

export type DifficultyStance = 'lower' | 'maintain' | 'raise';

export interface ShopItemOffer {
  id: ShopItemId;
  name: string;
  en: string;
  glyph: string;
  desc: string;
  cost: number;
  canBuy: boolean;
  reason: string;
  count: number;
  limitLabel: string;
}

export interface ShopPayload {
  actNumber: number;
  overtimeLevel: number;
  reqPoints: number;
  reqRemainder: number;
  hoardPct: number;
  score: number;
  items: ShopItemOffer[];
}

export interface ScoreRewardHudState {
  rank: ScoreRank;
  normPerMin: number;
  reqPoints: number;
  reqRemainder: number;
  hoardPct: number;
  milestoneIndex: number;
  milestoneProgress: number;
  milestoneNext: number;
  batteryChargeFraction: number;
}

export type BatteryHudState = 'ready' | 'active' | 'manual' | 'insufficient';

export interface HudState {
  mode: GameMode;
  score: number;
  combo: number;
  multiplier: number;
  graze: number;
  lives: number;
  bombs: number;
  weaponType: 'red' | 'blue' | 'purple';
  weaponLevel: number;
  bombCharge: number;
  powerBoost: boolean;
  stageLabel: string;
  stageName: string;
  stageSubtitle: string;
  progress: number;
  boss: BossHudState | null;
  miniBoss: BossHudState | null;
  act: ActHudState;
  perks: PerkHudState;
  awaken: AwakenHudState;
  loop: number;
  modifier: string;
  secretUnlocked: boolean;
  exDoubled: boolean;
  timeMs: number;
  speedBoost: boolean;
  aiPhase: FlowPhase;
  aiGen: number;
  loot: {
    shield: number;
    overdriveSec: number;
    wingmanSec: number;
    magnetSec: number;
    chronoSec: number;
    lifeShards: number;
    medalChain: number;
    medalValue: number;
    missilePodLevel: number;
    /** AI mirror copilot remaining / total seconds. */
    copilotSec: number;
    copilotMaxSec: number;
    /** Active tactical autopilot slot / running state. */
    autopilotSlot: boolean;
    autopilotActive: boolean;
    autopilotSec: number;
    autopilotMaxSec: number;
    autopilotManual: boolean;
    autopilotQuotaLeft: number;
    autopilotQuotaTotal: number;
    /** v2.0 tactical battery pool (ms) + charge progress + state machine label. */
    batteryMs: number;
    batteryMaxMs: number;
    batteryChargeStep: number;
    batteryChargeProgress: number;
    batteryChargeFraction: number;
    batteryState: BatteryHudState;
  };
  /** v2.0 SCORE-driven reward readouts (milestone bar / rank badge / REQ). */
  scoreRewards: ScoreRewardHudState;
}

export interface BannerPayload {
  title: string;
  subtitle?: string;
  sub2?: string;
  tip?: string;
  color?: string;
  duration?: number;
  size?: 'normal' | 'large';
}

export interface ToastPayload {
  text: string;
  color?: string;
}

export interface RadioBannerPayload {
  callsign: string;
  detail: string;
  color: string;
}

export interface BossWarningPayload {
  name: string;
  title: string;
  indexLabel?: string;
}

export interface ResultData {
  mode: GameMode;
  victory: boolean;
  score: number;
  graze: number;
  maxCombo: number;
  timeMs: number;
  kills: number;
  stagesCleared: number;
  loop: number;
  isNewRecord: boolean;
  best: number;
  retryStageIndex: number;
  activeStageId: string;
  activeStageName: string;
  title: string;
  subtitle: string;
  exCleared: boolean;
  campaignCleared: boolean;
  bossRushCleared: boolean;
  finalStageLabel: string;
}

export interface PauseReason {
  auto: boolean;
}
