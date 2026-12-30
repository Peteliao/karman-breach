/**
 * Long-run stage structure: every stage is split into consecutive 3-minute Acts
 * (180s each). A stage always guarantees at least 5 Acts (15 minutes) before the
 * final boss becomes available, and players may extend the run with Overtime Acts.
 */
export type DurationPresetId = 'min15' | 'min20' | 'min25' | 'infinite';

export interface DurationPresetDef {
  id: DurationPresetId;
  label: string;
  /** Guaranteed 3-minute acts before the "challenge final boss" option unlocks. */
  guaranteedActs: number;
  desc: string;
  approx: string;
  infinite: boolean;
}

export const ACT_DURATION_MS = 180000;

/** Act internal 4-beat flow (seconds within an act): 0:00→3:00. */
export const ACT_PHASE_BOUNDS = {
  /** 0:00~0:35 侦察铺垫 */
  scoutEndMs: 35000,
  /** 0:35~1:50 战术混战 */
  meleeEndMs: 110000,
  /** 1:50~2:25 精英压制 + 天气暴走 */
  eliteEndMs: 145000,
  /** 2:25~3:00 幕末中 Boss 战 */
  durationMs: ACT_DURATION_MS,
} as const;

export type ActPhaseId = 'scout' | 'melee' | 'elite' | 'miniboss';

export const ACT_PHASE_LABEL: Record<ActPhaseId, string> = {
  scout: '侦察铺垫',
  melee: '战术混战',
  elite: '精英压制',
  miniboss: '幕末中 Boss',
};

/** Each overtime act adds +0.5x to the global score multiplier. */
export const OVERTIME_SCORE_STEP = 0.5;

export function overtimeScoreMult(overtimeLevel: number): number {
  return 1 + OVERTIME_SCORE_STEP * Math.max(0, overtimeLevel);
}

export const DURATION_PRESETS: DurationPresetDef[] = [
  {
    id: 'min15',
    label: '15 MIN',
    guaranteedActs: 5,
    desc: '5 幕 × 3 分钟 + 最终 Boss',
    approx: '≈ 17~19 分钟/关',
    infinite: false,
  },
  {
    id: 'min20',
    label: '20 MIN',
    guaranteedActs: 7,
    desc: '7 幕 × 3 分钟 + 最终 Boss',
    approx: '≈ 23 分钟/关',
    infinite: false,
  },
  {
    id: 'min25',
    label: '25 MIN',
    guaranteedActs: 9,
    desc: '9 幕 × 3 分钟 + 最终 Boss',
    approx: '≈ 28~30 分钟/关',
    infinite: false,
  },
  {
    id: 'infinite',
    label: '无限延战',
    guaranteedActs: 5,
    desc: '5 幕保底后无限延战升压',
    approx: '15 分钟起 · 上不封顶',
    infinite: true,
  },
];

const DURATION_STORAGE_KEY = 'karman-duration-preset-v1';

export function getDurationPreset(id?: string | null): DurationPresetDef {
  return DURATION_PRESETS.find((p) => p.id === id) ?? DURATION_PRESETS[0];
}

export function resolveDurationPresetId(value?: string | null): DurationPresetId {
  return value === 'min20' || value === 'min25' || value === 'infinite' || value === 'min15'
    ? value
    : 'min15';
}

export function loadDurationPreset(): DurationPresetId {
  try {
    return resolveDurationPresetId(localStorage.getItem(DURATION_STORAGE_KEY));
  } catch {
    return 'min15';
  }
}

export function saveDurationPreset(id: DurationPresetId): void {
  try {
    localStorage.setItem(DURATION_STORAGE_KEY, id);
  } catch {
    /* storage may be blocked */
  }
}

export function formatMMSS(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const mm = String(Math.floor(total / 60)).padStart(2, '0');
  const ss = String(total % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}
