import type { GameMode } from './Storage';
import type { DifficultyMode, DirectorSnapshot, WeaponType } from './AIDirector';
import type { DurationPresetId } from '../config/runModes';
import { resolveDurationPresetId } from '../config/runModes';
import { ALL_STAGES, CAMPAIGN_STAGES, STAGE_INDEX_BY_ID, normalizeStageId } from '../config/stages';
import { t } from '../i18n';

const CHECKPOINT_KEY = 'karman-checkpoint-v1';

export type CheckpointKind = 'act-start' | 'pre-final-boss';

export interface CheckpointData {
  version: 1;
  savedAt: number;
  kind: CheckpointKind;
  mode: GameMode;
  difficulty: DifficultyMode;
  stageId: string;
  stageNumber: string;
  stageName: string;
  orderPos: number;
  order: string[];
  inSecret: boolean;
  loop: number;
  modifierId: string | null;
  secretUnlocked: boolean;
  exDoubled: boolean;
  stagesCleared: number;
  durationPreset: DurationPresetId;
  guaranteedActs: number;
  /** Act number to (re)start from, 1-based. */
  actNumber: number;
  /** Number of completed Overtime Acts (each adds +0.5x score). */
  overtimeLevel: number;
  /** Elapsed combat time within the current stage at save time. */
  stageElapsedMs: number;
  /** Total run time (all stages). */
  runTimeMs: number;
  score: number;
  combo: number;
  maxCombo: number;
  graze: number;
  kills: number;
  lives: number;
  bombs: number;
  bombCharge: number;
  shield: number;
  weaponType: WeaponType;
  weaponLevel: number;
  awakenTier: number;
  awakenCharge: number;
  missilePodLevel: number;
  lifeShards: number;
  autopilotSlot: boolean;
  perks: Record<string, number>;
  ai: DirectorSnapshot;
  reviveUsed: boolean;
}

export function saveCheckpointData(cp: CheckpointData): void {
  try {
    localStorage.setItem(CHECKPOINT_KEY, JSON.stringify(cp));
  } catch {
    /* storage may be blocked; checkpoint is best-effort */
  }
}

export function clearCheckpointData(): void {
  try {
    localStorage.removeItem(CHECKPOINT_KEY);
  } catch {
    /* ignore */
  }
}

export function loadCheckpointData(): CheckpointData | null {
  try {
    const raw = localStorage.getItem(CHECKPOINT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CheckpointData>;
    if (!parsed || parsed.version !== 1 || typeof parsed.stageId !== 'string') return null;
    // 旧存档兼容：stageId 别名归一化（15 关重排后仍以原 stageId 定位）
    parsed.stageId = normalizeStageId(parsed.stageId);
    if (parsed.mode !== 'campaign' && parsed.mode !== 'endless' && parsed.mode !== 'bossRush') return null;
    const preset = resolveDurationPresetId(parsed.durationPreset);
    const guaranteedActs = Math.max(1, Math.floor(Number(parsed.guaranteedActs) || 5));
    const cp: CheckpointData = {
      version: 1,
      savedAt: Number(parsed.savedAt) || Date.now(),
      kind: parsed.kind === 'pre-final-boss' ? 'pre-final-boss' : 'act-start',
      mode: parsed.mode,
      difficulty: parsed.difficulty === 'easy' || parsed.difficulty === 'hard' ? parsed.difficulty : 'normal',
      stageId: parsed.stageId,
      stageNumber: typeof parsed.stageNumber === 'string' ? parsed.stageNumber : '01',
      stageName: typeof parsed.stageName === 'string' ? parsed.stageName : '',
      orderPos: Math.max(0, Math.floor(Number(parsed.orderPos) || 0)),
      order: Array.isArray(parsed.order) ? parsed.order.filter((x): x is string => typeof x === 'string') : [],
      inSecret: !!parsed.inSecret,
      loop: Math.max(1, Math.floor(Number(parsed.loop) || 1)),
      modifierId: typeof parsed.modifierId === 'string' ? parsed.modifierId : null,
      secretUnlocked: !!parsed.secretUnlocked,
      exDoubled: !!parsed.exDoubled,
      stagesCleared: Math.max(0, Math.floor(Number(parsed.stagesCleared) || 0)),
      durationPreset: preset,
      guaranteedActs,
      actNumber: Math.max(1, Math.floor(Number(parsed.actNumber) || 1)),
      overtimeLevel: Math.max(0, Math.floor(Number(parsed.overtimeLevel) || 0)),
      stageElapsedMs: Math.max(0, Number(parsed.stageElapsedMs) || 0),
      runTimeMs: Math.max(0, Number(parsed.runTimeMs) || 0),
      score: Math.max(0, Math.floor(Number(parsed.score) || 0)),
      combo: Math.max(0, Math.floor(Number(parsed.combo) || 0)),
      maxCombo: Math.max(0, Math.floor(Number(parsed.maxCombo) || 0)),
      graze: Math.max(0, Math.floor(Number(parsed.graze) || 0)),
      kills: Math.max(0, Math.floor(Number(parsed.kills) || 0)),
      lives: Math.max(1, Math.min(5, Math.floor(Number(parsed.lives) || 3))),
      bombs: Math.max(0, Math.min(5, Math.floor(Number(parsed.bombs) || 3))),
      bombCharge: Math.max(0, Math.min(100, Number(parsed.bombCharge) || 0)),
      shield: Math.max(0, Math.min(2, Math.floor(Number(parsed.shield) || 0))),
      weaponType: parsed.weaponType === 'blue' || parsed.weaponType === 'purple' ? parsed.weaponType : 'red',
      weaponLevel: Math.max(1, Math.min(6, Math.floor(Number(parsed.weaponLevel) || 1))),
      awakenTier: Math.max(0, Math.min(3, Math.floor(Number(parsed.awakenTier) || 0))),
      awakenCharge: Math.max(0, Math.floor(Number(parsed.awakenCharge) || 0)),
      missilePodLevel: Math.max(0, Math.min(3, Math.floor(Number(parsed.missilePodLevel) || 0))),
      lifeShards: Math.max(0, Math.min(2, Math.floor(Number(parsed.lifeShards) || 0))),
      autopilotSlot: !!parsed.autopilotSlot,
      perks: parsed.perks && typeof parsed.perks === 'object' ? (parsed.perks as Record<string, number>) : {},
      ai: (parsed.ai && typeof parsed.ai === 'object' ? parsed.ai : {}) as DirectorSnapshot,
      reviveUsed: !!parsed.reviveUsed,
    };
    // ---- v3.0 15 关重排兼容 ----
    // 旧存档保存的 orderPos/order 基于 9 关顺序（且 EX 曾为隐藏分支），直接沿用会跳错关。
    // 统一按 stageId 在新顺序表中的真实位置重算 orderPos / order。
    if (STAGE_INDEX_BY_ID[cp.stageId] !== undefined) {
      if (cp.mode === 'campaign') {
        cp.order = CAMPAIGN_STAGES.map((s) => s.theme.id);
        cp.orderPos = Math.max(0, cp.order.indexOf(cp.stageId));
        cp.inSecret = false;
        cp.stagesCleared = Math.max(0, Math.min(cp.stagesCleared, cp.orderPos));
      } else if (cp.mode === 'bossRush') {
        cp.order = ALL_STAGES.map((s) => s.theme.id);
        cp.orderPos = Math.max(0, cp.order.indexOf(cp.stageId));
        cp.inSecret = false;
      }
      cp.exDoubled = cp.stageId === 'stageEX_sky';
    }
    return cp;
  } catch {
    return null;
  }
}

export function hasCheckpoint(): boolean {
  return loadCheckpointData() !== null;
}

export function formatCheckpointLabel(cp: CheckpointData, formatTime: (ms: number) => string): string {
  const act = cp.overtimeLevel > 0 && cp.actNumber > cp.guaranteedActs
    ? `OT-${cp.overtimeLevel}`
    : `ACT ${cp.actNumber}`;
  const prefix = cp.kind === 'pre-final-boss' ? t('checkpoint.preFinal') : act;
  // Show the real cumulative run time (#5): stageElapsedMs resets at every act
  // start, which made the title-screen continue row read a misleading 00:00.
  return `STAGE ${cp.stageNumber} · ${prefix} · ${formatTime(cp.runTimeMs)}`;
}
