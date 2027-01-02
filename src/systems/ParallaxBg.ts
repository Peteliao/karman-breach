import Phaser from 'phaser';
import { DEPTH, GAME_HEIGHT, GAME_WIDTH, clamp } from '../constants';
import type { StageFxLayer, StageThemeConfig } from '../config/stages/types';
import { DEFAULT_ATMOSPHERE, getAtmosphere, type GradeStop } from '../config/stageAtmospheres';
import { quality } from '../core/Quality';
import { HdAssetLoader } from '../core/HdAssetLoader';


interface ActiveLayer {
  sprite: Phaser.GameObjects.TileSprite;
  def: StageThemeConfig['layers'][number];
  baseAlpha: number;
  tileW: number;
  tileH: number;
}

interface ActiveFxLayer {
  sprite: Phaser.GameObjects.TileSprite;
  def: StageFxLayer;
  baseAlpha: number;
  tileW: number;
  tileH: number;
}

interface ActiveEarth {
  sprite: Phaser.GameObjects.Image;
  def: NonNullable<StageThemeConfig['earth']>;
  baseAlpha: number;
  drift: number;
}

interface MoodStop {
  color: number;
  alpha: number;
  fog: number;
  fogAlpha: number;
  alert: number;
  alertAlpha: number;
}

interface MoodState {
  r: number;
  g: number;
  b: number;
  a: number;
  fogR: number;
  fogG: number;
  fogB: number;
  fogA: number;
  alertR: number;
  alertG: number;
  alertB: number;
  alertA: number;
}

const ZERO_MOOD: MoodState = {
  r: 0, g: 0, b: 0, a: 0,
  fogR: 0, fogG: 0, fogB: 0, fogA: 0,
  alertR: 255, alertG: 42, alertB: 42, alertA: 0,
};

const MOOD_STOPS: Record<string, MoodStop[]> = {
  stage1_desert: [
    { color: 0xffb347, alpha: 0.05, fog: 0xffd9a0, fogAlpha: 0.02, alert: 0xff3b2a, alertAlpha: 0.0 },   // 正午暖黄
    { color: 0xff6a2a, alpha: 0.14, fog: 0xff9a5a, fogAlpha: 0.06, alert: 0xff3b2a, alertAlpha: 0.0 },   // 黄昏橘红
    { color: 0x5a2e1e, alpha: 0.23, fog: 0xc98a5a, fogAlpha: 0.13, alert: 0xff3b2a, alertAlpha: 0.03 },  // 暮色沙暴
    { color: 0x08122e, alpha: 0.35, fog: 0x3a4a6a, fogAlpha: 0.10, alert: 0xff2a2a, alertAlpha: 0.11 },  // 暗夜警戒探照灯
  ],
  stage2_jungle: [
    { color: 0x5cffb0, alpha: 0.04, fog: 0xc4ffe8, fogAlpha: 0.03, alert: 0xff3b2a, alertAlpha: 0.0 },
    { color: 0xff9a4a, alpha: 0.11, fog: 0xd8c890, fogAlpha: 0.07, alert: 0xff3b2a, alertAlpha: 0.0 },
    { color: 0x1e4a3a, alpha: 0.21, fog: 0x6aa890, fogAlpha: 0.14, alert: 0xff3b2a, alertAlpha: 0.03 },
    { color: 0x081426, alpha: 0.35, fog: 0x2a4a52, fogAlpha: 0.10, alert: 0xff2a2a, alertAlpha: 0.11 },
  ],
  stage3_base: [
    { color: 0xbfc8c0, alpha: 0.04, fog: 0xd0d8d0, fogAlpha: 0.05, alert: 0xff3b2a, alertAlpha: 0.0 },   // 白昼阴霾
    { color: 0xff4a2a, alpha: 0.10, fog: 0xd0a090, fogAlpha: 0.05, alert: 0xff2a2a, alertAlpha: 0.05 }, // 警报红光
    { color: 0x2a1a2a, alpha: 0.22, fog: 0x5a4a5a, fogAlpha: 0.09, alert: 0xff2a2a, alertAlpha: 0.09 }, // 夜袭强探照灯
    { color: 0x050a1e, alpha: 0.37, fog: 0x243050, fogAlpha: 0.10, alert: 0xff2a2a, alertAlpha: 0.14 },
  ],
  stage4_ocean: [
    { color: 0x8cc8ff, alpha: 0.03, fog: 0xcfe8ff, fogAlpha: 0.04, alert: 0xff3b2a, alertAlpha: 0.0 },
    { color: 0x5a5ab8, alpha: 0.12, fog: 0x8a9ad8, fogAlpha: 0.08, alert: 0xff3b2a, alertAlpha: 0.02 },
    { color: 0x16223e, alpha: 0.24, fog: 0x3a4a6a, fogAlpha: 0.12, alert: 0xff2a2a, alertAlpha: 0.06 },
    { color: 0x050818, alpha: 0.37, fog: 0x1a2440, fogAlpha: 0.10, alert: 0xff2a2a, alertAlpha: 0.13 },
  ],
  stage5_arctic: [
    { color: 0x9fe8ff, alpha: 0.03, fog: 0xe8f8ff, fogAlpha: 0.05, alert: 0xff3b2a, alertAlpha: 0.0 },
    { color: 0x5d7cff, alpha: 0.10, fog: 0xbfe0ff, fogAlpha: 0.09, alert: 0xff3b2a, alertAlpha: 0.01 },
    { color: 0x1c2c5e, alpha: 0.22, fog: 0x6a8ac0, fogAlpha: 0.14, alert: 0xff2a2a, alertAlpha: 0.05 },
    { color: 0x040716, alpha: 0.35, fog: 0x1a2848, fogAlpha: 0.12, alert: 0xff2a2a, alertAlpha: 0.13 },
  ],
  stage6_volcano: [
    { color: 0xff8a2a, alpha: 0.05, fog: 0xffc48a, fogAlpha: 0.04, alert: 0xff3b2a, alertAlpha: 0.0 },
    { color: 0xff3a1a, alpha: 0.12, fog: 0xff7a4a, fogAlpha: 0.08, alert: 0xff2a2a, alertAlpha: 0.03 },
    { color: 0x4a1410, alpha: 0.22, fog: 0x8a3a2a, fogAlpha: 0.11, alert: 0xff2a2a, alertAlpha: 0.07 },
    { color: 0x10050a, alpha: 0.34, fog: 0x3a1a1a, fogAlpha: 0.10, alert: 0xff3a1a, alertAlpha: 0.14 },
  ],
  stage7_city: [
    { color: 0xb44dff, alpha: 0.03, fog: 0xd8b8ff, fogAlpha: 0.03, alert: 0xff3b2a, alertAlpha: 0.0 },
    { color: 0x4ff3ff, alpha: 0.08, fog: 0xa8e8ff, fogAlpha: 0.05, alert: 0xff3b2a, alertAlpha: 0.0 },
    { color: 0x2a1450, alpha: 0.19, fog: 0x6a4a9a, fogAlpha: 0.10, alert: 0xff2a2a, alertAlpha: 0.05 },
    { color: 0x07051a, alpha: 0.33, fog: 0x1a1640, fogAlpha: 0.09, alert: 0xff2a2a, alertAlpha: 0.12 },
  ],
  stage8_space: [
    { color: 0x3d9bff, alpha: 0.04, fog: 0x8ac8ff, fogAlpha: 0.03, alert: 0xff3b2a, alertAlpha: 0.0 },   // 蔚蓝轨道
    { color: 0x8a3aff, alpha: 0.13, fog: 0xb07aff, fogAlpha: 0.07, alert: 0xff2a5a, alertAlpha: 0.02 }, // 紫红星云
    { color: 0xff3a6a, alpha: 0.12, fog: 0xff6a8a, fogAlpha: 0.09, alert: 0xff2a2a, alertAlpha: 0.07 }, // 星云暴走
    { color: 0x1a0612, alpha: 0.28, fog: 0x5a1a2a, fogAlpha: 0.10, alert: 0xff1a2a, alertAlpha: 0.16 }, // 终焉警示红光
  ],
  stage_autumn: [
    { color: 0xffb347, alpha: 0.04, fog: 0xffd0a0, fogAlpha: 0.03, alert: 0xff3b2a, alertAlpha: 0.0 },
    { color: 0xff6a3a, alpha: 0.11, fog: 0xff9a6a, fogAlpha: 0.07, alert: 0xff3b2a, alertAlpha: 0.0 },
    { color: 0x4a1818, alpha: 0.22, fog: 0xb86a5a, fogAlpha: 0.12, alert: 0xff2a2a, alertAlpha: 0.04 },
    { color: 0x10060e, alpha: 0.34, fog: 0x4a1e26, fogAlpha: 0.10, alert: 0xff2a2a, alertAlpha: 0.12 },
  ],
  stage_abyss: [
    { color: 0x35e0c8, alpha: 0.04, fog: 0x8af0e0, fogAlpha: 0.03, alert: 0xff3b2a, alertAlpha: 0.0 },
    { color: 0x1f7a9a, alpha: 0.11, fog: 0x4fa8c0, fogAlpha: 0.07, alert: 0xff3b2a, alertAlpha: 0.0 },
    { color: 0x06182e, alpha: 0.22, fog: 0x14405a, fogAlpha: 0.12, alert: 0xff2a2a, alertAlpha: 0.04 },
    { color: 0x02060f, alpha: 0.35, fog: 0x081c30, fogAlpha: 0.12, alert: 0xff2a2a, alertAlpha: 0.13 },
  ],
  stage_crystal: [
    { color: 0x9a7bff, alpha: 0.04, fog: 0xd8c8ff, fogAlpha: 0.04, alert: 0xff3b2a, alertAlpha: 0.0 },
    { color: 0x6a4ae0, alpha: 0.11, fog: 0xa898f0, fogAlpha: 0.08, alert: 0xff3b2a, alertAlpha: 0.00 },
    { color: 0x241250, alpha: 0.22, fog: 0x5a4aa0, fogAlpha: 0.12, alert: 0xff2a2a, alertAlpha: 0.05 },
    { color: 0x0a0620, alpha: 0.34, fog: 0x1e1650, fogAlpha: 0.11, alert: 0xff2a2a, alertAlpha: 0.13 },
  ],
  stage_biomech: [
    { color: 0x6fffb0, alpha: 0.04, fog: 0xc8ffe0, fogAlpha: 0.03, alert: 0xff3b2a, alertAlpha: 0.0 },
    { color: 0x2a9a6a, alpha: 0.11, fog: 0x6fd0a0, fogAlpha: 0.07, alert: 0xff3b2a, alertAlpha: 0.0 },
    { color: 0x0e2a22, alpha: 0.21, fog: 0x2a6050, fogAlpha: 0.12, alert: 0xff2a2a, alertAlpha: 0.04 },
    { color: 0x050e12, alpha: 0.34, fog: 0x102a30, fogAlpha: 0.10, alert: 0xff2a2a, alertAlpha: 0.12 },
  ],
  stage_horizon: [
    { color: 0xffa040, alpha: 0.04, fog: 0xffd0a0, fogAlpha: 0.03, alert: 0xff3b5c, alertAlpha: 0.0 },
    { color: 0x4a6aff, alpha: 0.12, fog: 0x8a9aff, fogAlpha: 0.07, alert: 0xff2a4a, alertAlpha: 0.02 },
    { color: 0x1a1040, alpha: 0.22, fog: 0x4a3a80, fogAlpha: 0.10, alert: 0xff2a2a, alertAlpha: 0.06 },
    { color: 0x05030f, alpha: 0.34, fog: 0x140c2e, fogAlpha: 0.10, alert: 0xff1a2a, alertAlpha: 0.14 },
  ],
  stage_matrix: [
    { color: 0xff3bd4, alpha: 0.04, fog: 0xffb0f0, fogAlpha: 0.03, alert: 0xff3b2a, alertAlpha: 0.0 },
    { color: 0x8a2aff, alpha: 0.11, fog: 0xc090ff, fogAlpha: 0.07, alert: 0xff3b6a, alertAlpha: 0.01 },
    { color: 0x2a0a4a, alpha: 0.21, fog: 0x6a2a90, fogAlpha: 0.11, alert: 0xff2a6a, alertAlpha: 0.05 },
    { color: 0x0a0218, alpha: 0.33, fog: 0x24103e, fogAlpha: 0.10, alert: 0xff1a5a, alertAlpha: 0.13 },
  ],
  stageEX_sky: [
    { color: 0xffd76a, alpha: 0.03, fog: 0xfff0c0, fogAlpha: 0.04, alert: 0xff3b5c, alertAlpha: 0.0 },
    { color: 0xff9a4a, alpha: 0.09, fog: 0xffd0a0, fogAlpha: 0.07, alert: 0xff3b5c, alertAlpha: 0.01 },
    { color: 0xff3b5c, alpha: 0.14, fog: 0xff8a9a, fogAlpha: 0.09, alert: 0xff2a4a, alertAlpha: 0.05 },
    { color: 0x1a0618, alpha: 0.30, fog: 0x4a1a2a, fogAlpha: 0.10, alert: 0xff2a4a, alertAlpha: 0.14 },
  ],
};

const DEFAULT_STOPS: MoodStop[] = MOOD_STOPS.stage1_desert;

function hexToRgb(hex: number): [number, number, number] {
  return [(hex >> 16) & 0xff, (hex >> 8) & 0xff, hex & 0xff];
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Scrolling parallax background with smooth act-driven atmosphere evolution
 * (color temperature / darkening / fog / alert red + sweeping searchlights).
 * All tile offsets are kept modulo the source texture size to avoid WebGL UV
 * precision jitter during 30-minute runs.
 */
export class ParallaxBg {
  private scene: Phaser.Scene;
  private layers: ActiveLayer[] = [];
  private fxLayers: ActiveFxLayer[] = [];
  /** Outgoing layers kept alive (and scrolling) during a crossfade until their fade-out finishes. */
  private fadingLayers: ActiveLayer[] = [];
  private fadingFxLayers: ActiveFxLayer[] = [];
  private earth: ActiveEarth | null = null;
  private vignette: Phaser.GameObjects.Image | null = null;
  private moodOverlay: Phaser.GameObjects.Rectangle | null = null;
  private fogOverlay: Phaser.GameObjects.Rectangle | null = null;
  private alertOverlay: Phaser.GameObjects.Rectangle | null = null;
  private alertGfx: Phaser.GameObjects.Graphics | null = null;
  private elapsed = 0;
  private moodCur: MoodState = { ...ZERO_MOOD };
  private moodTarget: MoodState = { ...ZERO_MOOD };
  private stageId = '';
  /** Theme currently driving the background (used by deferred HD activation). */
  private theme: StageThemeConfig | null = null;
  /**
   * hd      = HD ground map only (legacy procedural map layers are never built)
   * legacy  = full procedural five-layer fallback (HD terrain unavailable)
   * pending = HD terrain still loading: show neither map yet so the old
   *           procedural map never flashes before the HD map takes over
   */
  private renderMode: 'none' | 'hd' | 'legacy' | 'pending' = 'none';
  private pendingHdToken = 0;
  /** Overall mood progress 0..1 (drives the ColorMatrix grade). */
  private moodP = 0;
  private terrainLit = false;
  /** Camera internal ColorMatrix filter — colour-temperature evolution. */
  private colorGrade: Phaser.Filters.ColorMatrix | null = null;
  private gradeStops: GradeStop[] = DEFAULT_ATMOSPHERE.grade;
  private lastGradeSig = -1;
  private readonly gradeBuf: number[] = new Array(20).fill(0);

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
  }

  private webgl(): boolean {
    try {
      return this.scene.game.renderer.type === Phaser.WEBGL;
    } catch {
      return false;
    }
  }

  /**
   * Applies the current quality tier to the background:
   *  - terrain main layers become lit (+ self-shadow on the ground layer),
   *  - the camera ColorMatrix grade is enabled / disabled.
   * Called after every loadStage and whenever the player switches quality.
   */
  refreshTier(): void {
    this.terrainLit = quality.profile.lights && this.webgl();
    const wantGrade = quality.profile.colorGrade && this.webgl();
    if (wantGrade) {
      if (!this.colorGrade) {
        try {
          this.colorGrade = this.scene.cameras.main.filters.internal.addColorMatrix();
        } catch {
          this.colorGrade = null;
        }
      }
      if (this.colorGrade) this.colorGrade.active = true;
    } else if (this.colorGrade) {
      this.colorGrade.active = false;
    }
    this.lastGradeSig = -1;
    this.applyLayerLighting();
    this.applyGrade();
  }

  private applyLayerLighting(): void {
    const lit = this.terrainLit;
    const shadow = lit && quality.profile.selfShadow;
    const apply = (sprite: Phaser.GameObjects.TileSprite, def: { depth: number; blendMode?: Phaser.BlendModes; role?: string }) => {
      const isMain = def.blendMode === undefined || def.blendMode === Phaser.BlendModes.NORMAL;
      // L1 distant sky and L4 near-edge silhouettes stay unlit: they are
      // silhouette/atmosphere planes, and skipping them keeps light cost bounded
      // while L2 midground + L3 main terrain carry contrast and self-shadow.
      if (!isMain || def.role === 'L1_FAR' || def.role === 'L4_FORE') {
        sprite.setLighting(false);
        sprite.setSelfShadow(false);
        return;
      }
      sprite.setLighting(lit);
      if (lit && shadow && def.depth === DEPTH.BG_GROUND) sprite.setSelfShadow(true, 0.55, 1 / 3);
      else sprite.setSelfShadow(false);
    };
    for (const l of this.layers) apply(l.sprite, l.def);
    for (const l of this.fadingLayers) apply(l.sprite, l.def);
    for (const l of this.fxLayers) l.sprite.setLighting(false);
    for (const l of this.fadingFxLayers) l.sprite.setLighting(false);
  }

  private groundDef(theme: StageThemeConfig): StageThemeConfig['layers'][number] | undefined {
    return theme.layers.find((l) => l.role === 'L3_GROUND') ?? theme.layers[0];
  }

  private hdResolved(theme: StageThemeConfig): boolean {
    const g = this.groundDef(theme);
    return !!g && !!HdAssetLoader.resolve(g.key);
  }

  private hdState(theme: StageThemeConfig): 'hd' | 'pending' | 'legacy' {
    if (this.hdResolved(theme)) return 'hd';
    if (HdAssetLoader.expectsTerrain(theme.id) && !HdAssetLoader.isStageSettled(theme.id)) return 'pending';
    return 'legacy';
  }

  private cancelPendingHd(): void {
    this.pendingHdToken += 1;
  }

  /**
   * Re-evaluates the current stage once HD terrain state changed:
   *  - HD just arrived  → swap to the HD map (crossfade from a legacy fallback)
   *  - HD failed / timed out while pending → build the procedural fallback
   * `forceFallback` lets the pending grace timer resolve the waiting state even
   * while the request is technically still in flight.
   */
  refreshHd(forceFallback = false): void {
    const theme = this.theme;
    if (!theme) return;
    const state = this.hdState(theme);
    if (state === 'hd') {
      if (this.renderMode !== 'hd') {
        this.cancelPendingHd();
        const hadLegacy = this.renderMode === 'legacy';
        this.applyStageLayers(theme, 'hd', hadLegacy ? 260 : 0, hadLegacy ? 260 : 180);
      }
      return;
    }
    if (state === 'pending' && !forceFallback) return;
    if (this.renderMode !== 'legacy') {
      this.cancelPendingHd();
      this.applyStageLayers(theme, 'legacy', 0, this.renderMode === 'pending' ? 120 : 260);
    }
  }

  /** Writes the interpolated stage grade into the camera ColorMatrix. */
  private applyGrade(): void {
    const cm = this.colorGrade;
    if (!cm || !cm.active) return;
    const stops = this.gradeStops;
    const f = clamp(this.moodP, 0, 1) * (stops.length - 1);
    const i0 = Math.min(stops.length - 1, Math.floor(f));
    const i1 = Math.min(stops.length - 1, i0 + 1);
    const t = f - i0;
    const a = stops[i0];
    const b = stops[i1];
    const sig = Math.round(f * 400) + Math.round((a.gainR + a.gainG + a.gainB + b.gainR) * 500);
    if (sig === this.lastGradeSig) return;
    this.lastGradeSig = sig;

    const gR = a.gainR + (b.gainR - a.gainR) * t;
    const gG = a.gainG + (b.gainG - a.gainG) * t;
    const gB = a.gainB + (b.gainB - a.gainB) * t;
    const sat = a.sat + (b.sat - a.sat) * t;
    const con = a.contrast + (b.contrast - a.contrast) * t;
    const lift = a.lift + (b.lift - a.lift) * t;
    // Standard saturation matrix + per-channel gain + contrast around 0.5 + lift.
    const lr = 0.213;
    const lg = 0.715;
    const lb = 0.072;
    const sr = (1 - sat) * lr;
    const sg = (1 - sat) * lg;
    const sb = (1 - sat) * lb;
    const off = (0.5 * (1 - con) + lift) * 255;
    const m = this.gradeBuf;
    m[0] = con * gR * (sr + sat);
    m[1] = con * gR * sg;
    m[2] = con * gR * sb;
    m[3] = 0;
    m[4] = off;
    m[5] = con * gG * sr;
    m[6] = con * gG * (sg + sat);
    m[7] = con * gG * sb;
    m[8] = 0;
    m[9] = off;
    m[10] = con * gB * sr;
    m[11] = con * gB * sg;
    m[12] = con * gB * (sb + sat);
    m[13] = 0;
    m[14] = off;
    m[15] = 0;
    m[16] = 0;
    m[17] = 0;
    m[18] = 1;
    m[19] = 0;
    try {
      cm.colorMatrix.set(m);
    } catch {
      /* ignore */
    }
  }

  /** Debug snapshot (QA). */
  gradeActive(): boolean {
    return !!this.colorGrade?.active;
  }

  /** Number of terrain layers currently carrying the lit shader (QA). */
  litLayerCount(): number {
    let n = 0;
    const isMain = (d: { blendMode?: Phaser.BlendModes }) => d.blendMode === undefined || d.blendMode === Phaser.BlendModes.NORMAL;
    for (const l of this.layers) if (l.sprite.lighting === true && isMain(l.def)) n += 1;
    return n;
  }

  /** Live layer-role breakdown for visual-system diagnostics. */
  layerRoles(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const l of this.layers) {
      const role = l.def.role ?? 'LEGACY';
      out[role] = (out[role] ?? 0) + 1;
    }
    return out;
  }

  private ensureOverlays(): void {
    if (!this.vignette || !this.vignette.scene) {
      if (this.scene.textures.exists('bg_vignette')) {
        this.vignette = this.scene.add
          .image(GAME_WIDTH / 2, GAME_HEIGHT / 2, 'bg_vignette')
          .setDepth(DEPTH.VIGNETTE)
          .setAlpha(0.72)
          .setScrollFactor(0);
        this.vignette.setDisplaySize(GAME_WIDTH, GAME_HEIGHT);
      }
    }
    if (!this.moodOverlay || !this.moodOverlay.scene) {
      this.moodOverlay = this.scene.add
        .rectangle(GAME_WIDTH / 2, GAME_HEIGHT / 2, GAME_WIDTH, GAME_HEIGHT, 0x000000, 0)
        .setDepth(DEPTH.BG_WEATHER + 1)
        .setScrollFactor(0);
    }
    if (!this.fogOverlay || !this.fogOverlay.scene) {
      this.fogOverlay = this.scene.add
        .rectangle(GAME_WIDTH / 2, GAME_HEIGHT / 2, GAME_WIDTH, GAME_HEIGHT, 0xffffff, 0)
        .setDepth(DEPTH.BG_WEATHER + 2)
        .setScrollFactor(0);
    }
    if (!this.alertOverlay || !this.alertOverlay.scene) {
      this.alertOverlay = this.scene.add
        .rectangle(GAME_WIDTH / 2, GAME_HEIGHT / 2, GAME_WIDTH, GAME_HEIGHT, 0xff2a2a, 0)
        .setDepth(DEPTH.BG_WEATHER + 3)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setScrollFactor(0);
    }
    if (!this.alertGfx || !this.alertGfx.scene) {
      this.alertGfx = this.scene.add
        .graphics()
        .setDepth(DEPTH.BG_WEATHER + 4)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setScrollFactor(0);
    }
  }

  /**
   * Stretch every tracked sprite / overlay to the current dynamic view size.
   * Called after loadStage and on viewport resize (Task #2: the background,
   * vignette and mood overlays must fill the real screen height on tall phones).
   */
  syncViewSize(): void {
    const W = GAME_WIDTH;
    const H = GAME_HEIGHT;
    const stretchTile = (l: { sprite: Phaser.GameObjects.TileSprite }) => {
      l.sprite.setSize(W, H);
      l.sprite.setPosition(W / 2, H / 2);
      l.sprite.setOrigin(0.5, 0.5);
    };
    for (const l of this.layers) stretchTile(l);
    for (const l of this.fxLayers) stretchTile(l);
    for (const l of this.fadingLayers) stretchTile(l);
    for (const l of this.fadingFxLayers) stretchTile(l);
    if (this.vignette && this.vignette.scene) {
      this.vignette.setDisplaySize(W, H);
      this.vignette.setPosition(W / 2, H / 2);
    }
    const stretchRect = (r: Phaser.GameObjects.Rectangle | null) => {
      if (r && r.scene) {
        r.setSize(W, H);
        r.setPosition(W / 2, H / 2);
        r.updateDisplayOrigin();
      }
    };
    stretchRect(this.moodOverlay);
    stretchRect(this.fogOverlay);
    stretchRect(this.alertOverlay);
  }

  private texSize(key: string): { w: number; h: number } {
    try {
      const tex = this.scene.textures.get(key);
      const src = tex.getSourceImage() as { width?: number; height?: number } | undefined;
      return { w: src?.width || GAME_WIDTH, h: src?.height || GAME_HEIGHT };
    } catch {
      return { w: GAME_WIDTH, h: GAME_HEIGHT };
    }
  }

  /**
   * HD terrain textures are authored at 1080x1920 (2x the 540x960 logical
   * canvas); tile them back down so the map keeps its composition scale while
   * retaining the extra resolution. Procedural layers stay at scale 1.
   */
  private applyHdTileScale(sprite: Phaser.GameObjects.TileSprite, baseKey: string): void {
    const hd = HdAssetLoader.resolve(baseKey);
    if (!hd) return;
    const size = this.texSize(hd.key);
    if (size.w > GAME_WIDTH && size.w > 0) {
      const s = GAME_WIDTH / size.w;
      sprite.setTileScale(s, s);
    }
  }

  private makeLayer(def: StageThemeConfig['layers'][number], alpha: number): ActiveLayer {
    const baseAlpha = def.alpha ?? 1;
    // HD hot-plug: use the resolved HD terrain texture when loaded.
    const texKey = HdAssetLoader.resolve(def.key)?.key ?? def.key;
    const sprite = this.scene.add.tileSprite(GAME_WIDTH / 2, GAME_HEIGHT / 2, GAME_WIDTH, GAME_HEIGHT, texKey);
    sprite.setOrigin(0.5, 0.5).setDepth(def.depth).setAlpha(alpha).setScrollFactor(0);
    if (def.blendMode !== undefined) sprite.setBlendMode(def.blendMode);
    sprite.tilePositionY = 0;
    const size = this.texSize(texKey);
    this.applyHdTileScale(sprite, def.key);
    return { sprite, def, baseAlpha, tileW: size.w, tileH: size.h };
  }

  private makeFxLayer(def: StageFxLayer, alpha: number): ActiveFxLayer {
    const baseAlpha = def.alpha ?? 1;
    const texKey = HdAssetLoader.resolve(def.key)?.key ?? def.key;
    const sprite = this.scene.add.tileSprite(GAME_WIDTH / 2, GAME_HEIGHT / 2, GAME_WIDTH, GAME_HEIGHT, texKey);
    sprite.setOrigin(0.5, 0.5).setDepth(def.depth).setAlpha(alpha).setScrollFactor(0);
    if (def.blendMode !== undefined) sprite.setBlendMode(def.blendMode);
    sprite.tilePositionY = 0;
    const size = this.texSize(texKey);
    this.applyHdTileScale(sprite, def.key);
    return { sprite, def, baseAlpha, tileW: size.w, tileH: size.h };
  }

  private makeEarth(def: NonNullable<StageThemeConfig['earth']>, alpha: number): ActiveEarth {
    const baseAlpha = def.alpha ?? 1;
    const sprite = this.scene.add.image(def.x, def.y, def.key);
    sprite.setOrigin(0.5, 0.5).setDepth(def.depth).setAlpha(alpha).setScrollFactor(0);
    return { sprite, def, baseAlpha, drift: 0 };
  }

  /**
   * Retires the layers currently on screen: either fades them out into the
   * fading pools (withFade) or destroys them immediately.
   */
  private retireCurrent(
    prevLayers: ActiveLayer[],
    prevFx: ActiveFxLayer[],
    prevEarth: ActiveEarth | null,
    outMs: number,
  ): void {
    if (prevLayers.length === 0 && prevFx.length === 0 && !prevEarth) return;
    const fadeOut = (sprite: Phaser.GameObjects.GameObject & { scene?: Phaser.Scene }, onDone?: () => void) => {
      if (outMs <= 0) {
        try {
          this.scene.tweens.killTweensOf(sprite);
        } catch {
          /* already gone */
        }
        if (sprite.scene) sprite.destroy();
        onDone?.();
        return;
      }
      this.scene.tweens.add({
        targets: sprite,
        alpha: 0,
        duration: outMs,
        ease: 'Sine.easeInOut',
        onComplete: () => {
          onDone?.();
          if (sprite.scene) sprite.destroy();
        },
      });
    };
    for (const old of prevLayers) {
      if (outMs > 0) {
        this.fadingLayers.push(old);
        fadeOut(old.sprite, () => {
          const idx = this.fadingLayers.indexOf(old);
          if (idx >= 0) this.fadingLayers.splice(idx, 1);
        });
      } else {
        fadeOut(old.sprite);
      }
    }
    for (const old of prevFx) {
      if (outMs > 0) {
        this.fadingFxLayers.push(old);
        fadeOut(old.sprite, () => {
          const idx = this.fadingFxLayers.indexOf(old);
          if (idx >= 0) this.fadingFxLayers.splice(idx, 1);
        });
      } else {
        fadeOut(old.sprite);
      }
    }
    if (prevEarth) fadeOut(prevEarth.sprite);
  }

  /**
   * Builds the active background for a stage.
   *  - 'hd'     : ONLY the HD ground map (old procedural map layers are dropped
   *               so they can never double-expose over the new map)
   *  - 'legacy' : the full procedural five-layer fallback (HD unavailable)
   */
  private applyStageLayers(theme: StageThemeConfig, mode: 'hd' | 'legacy', outMs: number, inMs: number): void {
    const prevLayers = this.layers;
    const prevFx = this.fxLayers;
    const prevEarth = this.earth;
    this.retireCurrent(prevLayers, prevFx, prevEarth, outMs);

    this.layers = [];
    this.fxLayers = [];
    this.earth = null;
    this.renderMode = mode;
    this.ensureOverlays();

    if (mode === 'hd') {
      const g = this.groundDef(theme);
      if (g) {
        const layer = this.makeLayer(g, inMs > 0 ? 0 : 1);
        this.layers.push(layer);
        if (inMs > 0) {
          this.scene.tweens.add({ targets: layer.sprite, alpha: 1, duration: inMs, ease: 'Sine.easeInOut' });
        }
      }
    } else {
      for (const def of theme.layers) {
        const layer = this.makeLayer(def, inMs > 0 ? 0 : (def.alpha ?? 1));
        this.layers.push(layer);
        if (inMs > 0) {
          this.scene.tweens.add({ targets: layer.sprite, alpha: layer.baseAlpha, duration: inMs, ease: 'Sine.easeInOut' });
        }
      }
      for (const def of theme.fxLayers ?? []) {
        const layer = this.makeFxLayer(def, inMs > 0 ? 0 : (def.alpha ?? 1));
        this.fxLayers.push(layer);
        if (inMs > 0) {
          this.scene.tweens.add({ targets: layer.sprite, alpha: layer.baseAlpha, duration: inMs, ease: 'Sine.easeInOut' });
        }
      }
      if (theme.earth) {
        const earth = this.makeEarth(theme.earth, inMs > 0 ? 0 : (theme.earth.alpha ?? 1));
        this.earth = earth;
        if (inMs > 0) {
          this.scene.tweens.add({ targets: earth.sprite, alpha: earth.baseAlpha, duration: inMs, ease: 'Sine.easeInOut' });
        }
      }
    }

    if (outMs <= 0) {
      this.moodCur = { ...ZERO_MOOD };
      this.moodTarget = { ...ZERO_MOOD };
    }
    this.syncViewSize();
    this.refreshTier();

    // Subtle cinematic vignette breath during stage crossfade
    if (outMs > 0 && prevLayers.length > 0 && this.vignette) {
      this.scene.tweens.add({
        targets: this.vignette,
        alpha: 0.92,
        duration: outMs * 0.35,
        yoyo: true,
        ease: 'Sine.easeInOut',
      });
    }
  }

  /** HD map is loading: retire the previous stage and wait before painting anything. */
  private beginPendingHd(theme: StageThemeConfig, transitionMs: number): void {
    const prevLayers = this.layers;
    const prevFx = this.fxLayers;
    const prevEarth = this.earth;
    const prevHasLayers = prevLayers.length > 0 || prevFx.length > 0 || !!prevEarth;
    const outMs = prevHasLayers && transitionMs > 0 ? transitionMs : 0;
    this.retireCurrent(prevLayers, prevFx, prevEarth, outMs);
    this.layers = [];
    this.fxLayers = [];
    this.earth = null;
    this.renderMode = 'pending';
    this.ensureOverlays();
    if (outMs <= 0) {
      this.moodCur = { ...ZERO_MOOD };
      this.moodTarget = { ...ZERO_MOOD };
    }
    this.syncViewSize();
    this.refreshTier();
    if (outMs > 0 && this.vignette) {
      this.scene.tweens.add({
        targets: this.vignette,
        alpha: 0.92,
        duration: outMs * 0.35,
        yoyo: true,
        ease: 'Sine.easeInOut',
      });
    }
    // Reveal whatever is available once the batch settles (or the grace period
    // lapses): the HD map when it loaded, the procedural fallback otherwise.
    const token = this.pendingHdToken;
    void HdAssetLoader.waitStage(this.scene, theme.id, 6000).then(() => {
      if (token !== this.pendingHdToken) return;
      if (this.theme !== theme || this.renderMode !== 'pending') return;
      this.refreshHd(true);
    });
  }

  loadStage(theme: StageThemeConfig, transitionMs = 0): void {
    this.stageId = theme.id;
    this.theme = theme;
    this.cancelPendingHd();
    // Make sure the terrain batch is in flight so hdState() can classify it.
    HdAssetLoader.prefetchStage(this.scene, theme.id);
    const state = this.hdState(theme);
    if (state === 'pending') {
      this.beginPendingHd(theme, transitionMs);
      return;
    }
    const prevHasLayers = this.layers.length > 0 || this.fxLayers.length > 0 || !!this.earth;
    const crossfade = prevHasLayers && transitionMs > 0;
    this.applyStageLayers(theme, state, crossfade ? transitionMs : 0, crossfade ? transitionMs : 0);
  }

  /**
   * Smoothly evolves the stage mood with act progress (including overtime acts).
   * Zero new textures: layered tint / darkening / fog / red alert + procedural searchlights.
   */
  setDepthMood(stageId: string, actNumber: number, guaranteedActs: number, actProgress: number, overtimeLevel: number): void {
    this.stageId = stageId;
    const stops = MOOD_STOPS[stageId] ?? DEFAULT_STOPS;
    let p = clamp((Math.max(1, actNumber) - 1 + clamp(actProgress, 0, 1)) / Math.max(1, guaranteedActs), 0, 1);
    if (overtimeLevel > 0) p = 1;
    const f = p * (stops.length - 1);
    const i0 = Math.min(stops.length - 1, Math.floor(f));
    const i1 = Math.min(stops.length - 1, i0 + 1);
    const t = f - i0;
    const a = stops[i0];
    const b = stops[i1];
    const [cr, cg, cb] = hexToRgb(a.color);
    const [dr, dg, db] = hexToRgb(b.color);
    const [fr, fg, fb] = hexToRgb(a.fog);
    const [gr, gg, gb] = hexToRgb(b.fog);
    const [ar, ag, ab] = hexToRgb(a.alert);
    const [br, bg, bb] = hexToRgb(b.alert);
    const ot = Math.min(3, Math.max(0, overtimeLevel));
    const target: MoodState = {
      r: Math.round(lerp(cr, dr, t)),
      g: Math.round(lerp(cg, dg, t)),
      b: Math.round(lerp(cb, db, t)),
      a: lerp(a.alpha, b.alpha, t) + ot * 0.025,
      fogR: Math.round(lerp(fr, gr, t)),
      fogG: Math.round(lerp(fg, gg, t)),
      fogB: Math.round(lerp(fb, gb, t)),
      fogA: lerp(a.fogAlpha, b.fogAlpha, t) + ot * 0.02,
      alertR: Math.round(lerp(ar, br, t)),
      alertG: Math.round(lerp(ag, bg, t)),
      alertB: Math.round(lerp(ab, bb, t)),
      alertA: Math.max(lerp(a.alertAlpha, b.alertAlpha, t), ot > 0 ? 0.07 + ot * 0.035 : 0),
    };
    this.moodTarget = target;
    this.moodP = p;
    this.gradeStops = (getAtmosphere(stageId) ?? DEFAULT_ATMOSPHERE).grade;
    this.applyGrade();
  }

  private wrap(v: number, m: number): number {
    if (m <= 0) return 0;
    return ((v % m) + m) % m;
  }

  update(scrollDelta: number, deltaSec: number): void {
    this.elapsed += deltaSec;
    for (const layer of this.layers) {
      const s = layer.sprite;
      // Modulo by the source texture height keeps UVs precise even after hours of scrolling.
      s.tilePositionY = this.wrap(s.tilePositionY - scrollDelta * layer.def.scrollMultiplier, layer.tileH);
      if (layer.def.driftX) s.tilePositionX = this.wrap(s.tilePositionX + layer.def.driftX * deltaSec, layer.tileW);
    }
    // Outgoing layers keep scrolling at their original speed while fading out.
    for (const layer of this.fadingLayers) {
      const s = layer.sprite;
      s.tilePositionY = this.wrap(s.tilePositionY - scrollDelta * layer.def.scrollMultiplier, layer.tileH);
      if (layer.def.driftX) s.tilePositionX = this.wrap(s.tilePositionX + layer.def.driftX * deltaSec, layer.tileW);
    }
    for (const fx of this.fadingFxLayers) {
      const s = fx.sprite;
      s.tilePositionY = this.wrap(s.tilePositionY - scrollDelta * fx.def.scrollMultiplier, fx.tileH);
      const drift = fx.def.driftX ?? 0;
      if (drift) s.tilePositionX = this.wrap(Math.sin(this.elapsed * 0.35) * 34 + drift * this.elapsed * 0.15, fx.tileW);
    }
    for (const fx of this.fxLayers) {
      const s = fx.sprite;
      s.tilePositionY = this.wrap(s.tilePositionY - scrollDelta * fx.def.scrollMultiplier, fx.tileH);
      const drift = fx.def.driftX ?? 0;
      if (drift) s.tilePositionX = this.wrap(Math.sin(this.elapsed * 0.35) * 34 + drift * this.elapsed * 0.15, fx.tileW);
      if (!this.scene.tweens.isTweening(s)) {
        const t = this.elapsed;
        switch (fx.def.motion) {
          case 'pulse':
            // Radar beacons blink with a crisp 1.4s cadence
            s.setAlpha(fx.baseAlpha * (0.38 + 0.62 * Math.pow(Math.max(0, Math.sin(t * 2.2)), 2)));
            break;
          case 'breathe':
            // Lava heat / upward bridge bounce slowly breathes
            s.setAlpha(fx.baseAlpha * (0.78 + 0.22 * Math.sin(t * 1.1)));
            break;
          case 'drift':
            s.setAlpha(fx.baseAlpha * (0.76 + 0.24 * Math.sin(t * 0.42)));
            break;
        }
      }
    }
    if (this.earth) {
      const e = this.earth;
      e.drift = Math.min(70, e.drift + scrollDelta * (e.def.driftY ?? 0));
      const t = this.elapsed;
      e.sprite.setPosition(
        e.def.x + Math.sin(t * 0.19) * (e.def.swayX ?? 0),
        e.def.y + e.drift + Math.sin(t * 0.25) * (e.def.swayY ?? 0),
      );
      e.sprite.rotation = Math.sin(t * 0.08) * 0.008;
    }
    this.updateMood(deltaSec);
  }

  private updateMood(deltaSec: number): void {
    const k = 1 - Math.exp(-Math.min(0.1, deltaSec) * 0.85);
    const c = this.moodCur;
    const t = this.moodTarget;
    c.r += (t.r - c.r) * k;
    c.g += (t.g - c.g) * k;
    c.b += (t.b - c.b) * k;
    c.a += (t.a - c.a) * k;
    c.fogR += (t.fogR - c.fogR) * k;
    c.fogG += (t.fogG - c.fogG) * k;
    c.fogB += (t.fogB - c.fogB) * k;
    c.fogA += (t.fogA - c.fogA) * k;
    c.alertR += (t.alertR - c.alertR) * k;
    c.alertG += (t.alertG - c.alertG) * k;
    c.alertB += (t.alertB - c.alertB) * k;
    c.alertA += (t.alertA - c.alertA) * k;

    // When the ColorMatrix grade is active it carries most of the colour
    // temperature shift, so the flat overlay rectangles stay subtle instead of
    // washing the art out with hard colour blocks.
    const overlayK = this.colorGrade?.active ? 0.34 : 1;
    if (this.moodOverlay) {
      this.moodOverlay.setFillStyle(
        (Math.round(c.r) << 16) | (Math.round(c.g) << 8) | Math.round(c.b),
        Math.max(0, c.a) * overlayK,
      );
    }
    if (this.fogOverlay) {
      this.fogOverlay.setFillStyle(
        (Math.round(c.fogR) << 16) | (Math.round(c.fogG) << 8) | Math.round(c.fogB),
        Math.max(0, c.fogA) * overlayK,
      );
    }
    if (this.alertOverlay) {
      const pulse = 0.72 + 0.28 * Math.sin(this.elapsed * 2.6);
      this.alertOverlay.setFillStyle(
        (Math.round(c.alertR) << 16) | (Math.round(c.alertG) << 8) | Math.round(c.alertB),
        Math.max(0, c.alertA) * pulse * (this.colorGrade?.active ? 0.72 : 1),
      );
    }
    const g = this.alertGfx;
    if (g) {
      g.clear();
      // Night alert sweeping searchlights (procedural triangles, no textures).
      if (c.alertA > 0.025) {
        const a = Math.min(1, (c.alertA - 0.02) / 0.1);
        const t = this.elapsed;
        const beams: [number, number, number, number][] = [
          [GAME_WIDTH * 0.14, 0, -0.35 + Math.sin(t * 0.42) * 0.55, 0.16],
          [GAME_WIDTH * 0.86, 0, Math.PI + 0.35 - Math.sin(t * 0.36 + 1.2) * 0.55, 0.14],
        ];
        for (const [x, y, ang, w] of beams) {
          const len = 760;
          g.fillStyle(0xffb0a0, 0.11 * a);
          g.beginPath();
          g.moveTo(x, y);
          g.lineTo(x + Math.cos(ang - w) * len, y + Math.sin(ang - w) * len);
          g.lineTo(x + Math.cos(ang + w) * len, y + Math.sin(ang + w) * len);
          g.closePath();
          g.fillPath();
          g.fillStyle(0xffffff, 0.1 * a);
          g.beginPath();
          g.moveTo(x, y);
          g.lineTo(x + Math.cos(ang - w * 0.3) * len, y + Math.sin(ang - w * 0.3) * len);
          g.lineTo(x + Math.cos(ang + w * 0.3) * len, y + Math.sin(ang + w * 0.3) * len);
          g.closePath();
          g.fillPath();
        }
      }
    }
  }

  destroy(): void {
    this.cancelPendingHd();
    this.theme = null;
    this.renderMode = 'none';
    for (const l of this.layers) {
      this.scene.tweens.killTweensOf(l.sprite);
      l.sprite.destroy();
    }
    for (const l of this.fxLayers) {
      this.scene.tweens.killTweensOf(l.sprite);
      l.sprite.destroy();
    }
    for (const l of this.fadingLayers) {
      this.scene.tweens.killTweensOf(l.sprite);
      l.sprite.destroy();
    }
    for (const l of this.fadingFxLayers) {
      this.scene.tweens.killTweensOf(l.sprite);
      l.sprite.destroy();
    }
    this.layers = [];
    this.fxLayers = [];
    this.fadingLayers = [];
    this.fadingFxLayers = [];
    if (this.earth) {
      this.scene.tweens.killTweensOf(this.earth.sprite);
      this.earth.sprite.destroy();
      this.earth = null;
    }
    if (this.vignette) {
      this.vignette.destroy();
      this.vignette = null;
    }
    if (this.moodOverlay) {
      this.moodOverlay.destroy();
      this.moodOverlay = null;
    }
    if (this.fogOverlay) {
      this.fogOverlay.destroy();
      this.fogOverlay = null;
    }
    if (this.alertOverlay) {
      this.alertOverlay.destroy();
      this.alertOverlay = null;
    }
    if (this.alertGfx) {
      this.alertGfx.destroy();
      this.alertGfx = null;
    }
  }
}
