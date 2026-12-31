/**
 * Graphics quality tiers (旗舰 / 均衡 / 省电).
 *
 * The tier is persisted to localStorage (`kb_quality`) and can be overridden
 * for a single page load with `?quality=flagship|balanced|saver` (QA + manual
 * testing). When nothing is stored the tier is inferred from the device:
 *  - desktop / high-core devices            -> flagship
 *  - phones with plenty of cores & memory   -> flagship (high-end phones)
 *  - older phones / data-saver / low cores  -> balanced or saver
 *
 * Every subsystem reads `quality.profile` at call time, so switching tiers at
 * runtime (title screen or pause menu) takes effect without reloading.
 */

export type QualityTier = 'flagship' | 'balanced' | 'saver';

export interface QualityProfile {
  tier: QualityTier;
  /** Short label used by the UI. */
  label: string;
  en: string;
  /** Dynamic 2D lights (Phaser LightsManager) + normal-map shading. */
  lights: boolean;
  /** How many pooled lights may be active at once. */
  activeLights: number;
  /** Light pool size actually created (fixed, zero per-frame allocation). */
  poolLights: number;
  /** Self-shadowing on terrain / armoured entities. */
  selfShadow: boolean;
  /** Procedural / HD normal maps. */
  normalMaps: boolean;
  /** Ribbon trails (Mesh2D) for plasma, missiles, blitz raiders and boss beams. */
  ribbons: boolean;
  ribbonPool: number;
  /** Radial Displacement shockwave on bombs / boss kills / orbital strike. */
  shockwave: boolean;
  /** Camera ColorMatrix colour-temperature grading in ParallaxBg. */
  colorGrade: boolean;
  /** Glow filters on boss core / awakened weapon / shield. */
  glow: boolean;
  /** Cloud-curtain Wipe stage transition. */
  stageWipe: boolean;
  /** Convolver reverb on the Web Audio SFX bus. */
  reverb: boolean;
}

const STORAGE_KEY = 'kb_quality';

export const QUALITY_PROFILES: Record<QualityTier, QualityProfile> = {
  flagship: {
    tier: 'flagship',
    label: '旗舰',
    en: 'FLAGSHIP',
    lights: true,
    activeLights: 12,
    poolLights: 12,
    selfShadow: true,
    normalMaps: true,
    ribbons: true,
    ribbonPool: 24,
    shockwave: true,
    colorGrade: true,
    glow: true,
    stageWipe: true,
    reverb: true,
  },
  balanced: {
    tier: 'balanced',
    label: '均衡',
    en: 'BALANCED',
    lights: true,
    activeLights: 6,
    poolLights: 6,
    selfShadow: false,
    normalMaps: true,
    ribbons: true,
    ribbonPool: 14,
    shockwave: false,
    colorGrade: true,
    glow: false,
    stageWipe: true,
    reverb: false,
  },
  saver: {
    tier: 'saver',
    label: '省电',
    en: 'SAVER',
    lights: false,
    activeLights: 0,
    poolLights: 0,
    selfShadow: false,
    normalMaps: false,
    ribbons: false,
    ribbonPool: 0,
    shockwave: false,
    colorGrade: false,
    glow: false,
    stageWipe: false,
    reverb: false,
  },
};

export const QUALITY_TIERS: QualityTier[] = ['flagship', 'balanced', 'saver'];

function isTier(v: unknown): v is QualityTier {
  return v === 'flagship' || v === 'balanced' || v === 'saver';
}

export function inferQualityTier(): QualityTier {
  try {
    const nav = navigator as Navigator & {
      deviceMemory?: number;
      connection?: { saveData?: boolean };
    };
    if (nav.connection?.saveData === true) return 'saver';
    const ua = nav.userAgent || '';
    const touchMac = /Macintosh/i.test(ua) && (nav as Navigator & { maxTouchPoints?: number }).maxTouchPoints > 1;
    const mobile = /Android|iPhone|iPad|iPod|Mobile|HarmonyOS/i.test(ua) || touchMac;
    const cores = nav.hardwareConcurrency || (mobile ? 4 : 8);
    const mem = nav.deviceMemory ?? (mobile ? 4 : 8);
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    if (!mobile) {
      return cores >= 4 ? 'flagship' : 'balanced';
    }
    // Mobile: flagship only for genuinely high-end devices (lots of cores,
    // memory and a sane backing-store size). Everything mid-range gets the
    // 6-light balanced profile; very small / low-memory phones get saver.
    if (cores >= 8 && mem >= 6 && dpr <= 3.5) return 'flagship';
    if (cores <= 4 && mem <= 3) return 'saver';
    return 'balanced';
  } catch {
    return 'balanced';
  }
}

type QualityListener = (tier: QualityTier) => void;

class QualityManager {
  private current: QualityTier = 'balanced';
  private initialized = false;
  private saved = false;
  private listeners = new Set<QualityListener>();

  /** Reads URL override -> localStorage -> device inference. Safe to call repeatedly. */
  init(): void {
    if (this.initialized) return;
    this.initialized = true;
    let tier: QualityTier | null = null;
    try {
      const params = new URLSearchParams(window.location.search);
      const q = params.get('quality');
      if (isTier(q)) {
        tier = q;
        this.saved = true;
        try {
          localStorage.setItem(STORAGE_KEY, q);
        } catch {
          /* ignore */
        }
      }
    } catch {
      /* ignore */
    }
    if (!tier) {
      try {
        const stored = localStorage.getItem(STORAGE_KEY);
        if (isTier(stored)) {
          tier = stored;
          this.saved = true;
        }
      } catch {
        /* ignore */
      }
    }
    this.current = tier ?? inferQualityTier();
  }

  get tier(): QualityTier {
    if (!this.initialized) this.init();
    return this.current;
  }

  get profile(): QualityProfile {
    return QUALITY_PROFILES[this.tier];
  }

  /** True when the player explicitly picked a tier (stored or AI-inferred otherwise). */
  get userSelected(): boolean {
    return this.saved;
  }

  setTier(tier: QualityTier, persist = true): void {
    if (!isTier(tier)) return;
    this.init();
    if (persist) {
      this.saved = true;
      try {
        localStorage.setItem(STORAGE_KEY, tier);
      } catch {
        /* ignore */
      }
    }
    if (tier === this.current) {
      for (const cb of this.listeners) cb(tier);
      return;
    }
    this.current = tier;
    for (const cb of this.listeners) {
      try {
        cb(tier);
      } catch {
        /* a listener must never break the game loop */
      }
    }
  }

  nextTier(): QualityTier {
    const idx = QUALITY_TIERS.indexOf(this.tier);
    return QUALITY_TIERS[(idx + 1) % QUALITY_TIERS.length];
  }

  onChange(cb: QualityListener): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }
}

export const quality = new QualityManager();
