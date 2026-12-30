export const GAME_WIDTH = 540;
export const GAME_HEIGHT = 960;
/** Base manual flight speed (px/s); AI pilots may exceed it by up to 15%. */
export const PLAYER_SPEED = 370;

export const DEPTH = {
  BG_FAR: 0,
  BG_GROUND: 10,
  ENEMY_GROUND: 20,
  SHADOW: 30,
  BG_WEATHER: 40,
  /** Cinematic soft vignette above weather, below all combat layers. */
  VIGNETTE: 45,
  PICKUP: 50,
  PLAYER_BULLET: 60,
  ENEMY_AIR: 70,
  PLAYER: 80,
  EXPLOSION: 90,
  ENEMY_BULLET: 100,
  PLAYER_HITBOX: 105,
  BOSS: 68,
  OVERLAY: 130,
} as const;

export const COLORS = {
  bg: 0x050814,
  ink: '#eaf6ff',
  dim: '#8aa2bd',
  cyan: 0x4ff3ff,
  cyanCss: '#4ff3ff',
  violet: 0xa78bfa,
  violetCss: '#a78bfa',
  pink: 0xff4fd8,
  pinkCss: '#ff4fd8',
  red: 0xff4d5e,
  redCss: '#ff4d5e',
  amber: 0xffc857,
  amberCss: '#ffc857',
  green: 0x5cff9d,
  greenCss: '#5cff9d',
  blue: 0x3d9bff,
  blueCss: '#3d9bff',
  gold: 0xffd76a,
  goldCss: '#ffd76a',
} as const;

export const WEAPON_COLORS = {
  red: { hex: 0xff6a3d, css: '#ff8a5c', dark: 0x8a1f12 },
  blue: { hex: 0x38c8ff, css: '#6fe0ff', dark: 0x0f3f6e },
  purple: { hex: 0xc26bff, css: '#d69bff', dark: 0x43206e },
} as const;

export const EVENTS = {
  HUD_UPDATE: 'kb:hud-update',
  RUN_START: 'kb:run-start',
  TOAST: 'kb:toast',
  BANNER: 'kb:banner',
  BOSS_WARNING: 'kb:boss-warning',
  BOSS_HIDE: 'kb:boss-hide',
  RESULT: 'kb:result',
  PLAYER_HIT: 'kb:player-hit',
  AUTO_PAUSE: 'kb:auto-pause',
  RADIO_BANNER: 'kb:radio-banner',
  PERK_CHOICES: 'kb:perk-choices',
  ACT_CHOICE: 'kb:act-choice',
  REVIVE_PROMPT: 'kb:revive-prompt',
} as const;

export const STORAGE_KEY = 'karman-breach-save-v1';

export type Difficulty = 'easy' | 'normal' | 'hard';
export const DIFFICULTY_LIVES: Record<Difficulty, number> = {
  easy: 5,
  normal: 3,
  hard: 2,
};

/** AI mirror copilot duration (seconds) per difficulty. */
export const COPILOT_DURATION: Record<Difficulty, number> = {
  easy: 20,
  normal: 16,
  hard: 12,
};

/** Tactical autopilot chip duration (seconds) per difficulty. */
export const AUTOPILOT_DURATION: Record<Difficulty, number> = {
  easy: 12,
  normal: 9,
  hard: 6,
};

/** Whole-run AI_AUTOPILOT chip budget per difficulty (Boss Rush caps at 1 in AIDirector). */
export const AUTOPILOT_QUOTA: Record<Difficulty, number> = {
  easy: 3,
  normal: 2,
  hard: 1,
};

/** Manual takeover grace before autopilot smoothly resumes. */
export const AUTOPILOT_MANUAL_RESUME_MS = 250;
export function resolveDifficulty(value?: string | null): Difficulty {
  return value === 'easy' || value === 'hard' ? value : 'normal';
}

export const FONT = '"Microsoft YaHei", "PingFang SC", "Noto Sans SC", "Segoe UI", sans-serif';
export const MONO = '"JetBrains Mono", "Cascadia Code", "Consolas", "Courier New", monospace';

export const DEPTHS = DEPTH;

export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const deg = (d: number) => (d * Math.PI) / 180;
export const radToDeg = (r: number) => (r * 180) / Math.PI;
