/** Shown on the title screen and pause menu so players can confirm the live build. Keep in sync with package.json. */
export const APP_VERSION = '3.10.0';

export const GAME_WIDTH = 540;
/**
 * Design-space height every scene is laid out against. The live viewport height
 * (`GAME_HEIGHT`) is computed from the container aspect ratio at boot and on
 * resize, so tall phones (e.g. 390x844 -> 540x1170) extend the battlefield
 * instead of leaving letterbox bands, while desktop keeps the classic 540x960.
 */
export const BASE_HEIGHT = 960;
/** Live viewport height in game units (ESM live binding, mutated by setViewMetrics). */
export let GAME_HEIGHT = BASE_HEIGHT;
/** Safe-area insets (notch / home indicator) converted into game-space pixels. */
export let SAFE_TOP = 0;
export let SAFE_BOTTOM = 0;

/**
 * Update the live view metrics (called at boot and on viewport resize).
 */
export function setViewMetrics(height: number, safeTop = 0, safeBottom = 0): void {
  GAME_HEIGHT = Math.max(840, Math.min(1600, Math.round(height)));
  SAFE_TOP = Math.max(0, safeTop);
  SAFE_BOTTOM = Math.max(0, safeBottom);
}

/** Emitted on game.events whenever the dynamic view height / safe insets change. */
export const VIEW_RESIZE_EVENT = 'kb:view-resize';

/**
 * Text texture resolution for every canvas-rendered Phaser text. Phaser 4 has no
 * global `resolution` config, so each Text renders at 2~3x to stay crisp on
 * high-DPR screens (DPR=2/3 phones) once the canvas is CSS-upscaled.
 */
export const TEXT_RESOLUTION = Math.min(
  Math.max(typeof window !== 'undefined' ? Math.round(window.devicePixelRatio || 1) : 1, 2),
  3,
);
/** Base manual flight speed (px/s); AI pilots may exceed it by up to 15%. */
export const PLAYER_SPEED = 370;

/**
 * Combat vertical field bounds (game-space px).
 *
 * The old floor sat 98px above the home-indicator inset, which left a large
 * dead zone at the bottom of tall phones. The bottom HUD is now a translucent
 * floating panel (~92px tall) so the ship may dive through it: the floor drops
 * to `GAME_HEIGHT - 34`, opening ~110px of extra vertical dodge space on
 * iPhone-class viewports while enemy bullets stay live until fully off-screen.
 */
export function playerFloorY(): number {
  return GAME_HEIGHT - 34;
}
export function playerCeilY(): number {
  return 100 + SAFE_TOP;
}
/** Enemy bullets / pickups are only recycled once fully below the real bottom edge. */
export function bulletCullY(): number {
  return GAME_HEIGHT + 80;
}

export const DEPTH = {
  BG_FAR: 0,
  BG_GROUND: 10,
  ENEMY_GROUND: 20,
  /** L4 foreground parallax: occludes ground units, stays below player/bullets. */
  BG_FORE: 28,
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
  /** V2 #8: per-act manual difficulty stance prompt. */
  PREFERENCE_PROMPT: 'kb:preference-prompt',
  /** v2.0: requisition shop modal opened after mini-boss rest flow. */
  SHOP_OPEN: 'kb:shop-open',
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

import type { Locale } from './i18n/types';

/** Locale-specific local-only font stacks (zero external webfonts → offline PWA safe). */
const LOCALE_FONT_STACKS: Record<Locale, { sans: string; cjk: string }> = {
  'zh-CN': {
    sans: '"PingFang SC", "Microsoft YaHei", "Noto Sans SC", "Hiragino Sans GB", "Segoe UI", sans-serif',
    cjk: '"PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif',
  },
  'zh-TW': {
    sans: '"PingFang TC", "Microsoft JhengHei", "Noto Sans TC", "Heiti TC", "Segoe UI", sans-serif',
    cjk: '"PingFang TC", "Microsoft JhengHei", "Noto Sans TC", sans-serif',
  },
  ja: {
    sans: '"Hiragino Sans", "Hiragino Kaku Gothic ProN", "Yu Gothic", "Meiryo", "Noto Sans JP", "Segoe UI", sans-serif',
    cjk: '"Hiragino Sans", "Yu Gothic", "Meiryo", "Noto Sans JP", sans-serif',
  },
  ko: {
    sans: '"Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", "Nanum Gothic", "Segoe UI", sans-serif',
    cjk: '"Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", sans-serif',
  },
  en: {
    sans: '"Segoe UI", "Helvetica Neue", Arial, "PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif',
    cjk: '"PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif',
  },
  es: {
    sans: '"Segoe UI", "Helvetica Neue", Arial, "PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif',
    cjk: '"PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif',
  },
};

export let FONT = LOCALE_FONT_STACKS['zh-CN'].sans;
export let MONO = `"JetBrains Mono", "Cascadia Code", "Consolas", "Courier New", ${LOCALE_FONT_STACKS['zh-CN'].cjk}, monospace`;

/** Switches the canvas text font stacks + CSS font variable for a locale. */
export function applyLocaleFontStack(locale: Locale): void {
  const stack = LOCALE_FONT_STACKS[locale] ?? LOCALE_FONT_STACKS.en;
  FONT = stack.sans;
  MONO = `"JetBrains Mono", "Cascadia Code", "Consolas", "Courier New", ${stack.cjk}, monospace`;
  if (typeof document !== 'undefined') {
    try {
      document.documentElement.style.setProperty('--kb-font-locale', stack.sans);
      document.documentElement.style.setProperty('--kb-font-cjk', stack.cjk);
    } catch {
      /* ignore */
    }
  }
}

/** Apply TEXT_RESOLUTION to every Text already added to a scene (call once after building UI). */
export function applyTextResolution(scene: { children: { list: unknown[] } }): void {
  for (const child of scene.children.list) {
    const t = child as { type?: string; setResolution?: (r: number) => unknown };
    if (t.type === 'Text' && typeof t.setResolution === 'function') t.setResolution(TEXT_RESOLUTION);
  }
}

export const DEPTHS = DEPTH;

export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const deg = (d: number) => (d * Math.PI) / 180;
export const radToDeg = (r: number) => (r * 180) / Math.PI;
