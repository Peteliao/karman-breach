/**
 * Per-stage lighting + colour-temperature atmosphere.
 *
 * - `ambient` / `ambientLate`: dark tinted ambient light for Phaser's 2D
 *   lighting budget (LightsManager#setAmbientColor). Deliberately low so the
 *   pooled dynamic lights carve readable pools of light out of the terrain.
 * - `feature`: a stage-specific signature light (lava glow, searchlight,
 *   aurora, neon, nebula…) driven by LightRig.
 * - `grade`: four colour-grade stops that evolve with act progress
 *   (noon -> dusk -> alert dusk -> night assault), applied by ParallaxBg
 *   through the camera ColorMatrix filter.
 */

export interface GradeStop {
  /** Per-channel multipliers around 1.0. */
  gainR: number;
  gainG: number;
  gainB: number;
  /** Saturation (1 = unchanged, 0 = greyscale). */
  sat: number;
  /** Contrast around 0.5 (1 = unchanged). */
  contrast: number;
  /** Additive lift in 0..1 (negative darkens blacks). */
  lift: number;
}

export interface FeatureLightDef {
  x: number;
  y: number;
  color: number;
  radius: number;
  intensity: number;
  /** Height above the lit plane (relief strength). */
  z: number;
  /** 0 = steady, 1 = strong lava/neon flicker. */
  flicker: number;
  /** Logical screen pixel offset for the light's x sway. */
  swayX: number;
}

export interface StageAtmosphere {
  ambient: number;
  ambientLate: number;
  /** Player engine flame colour. */
  engine: number;
  feature: FeatureLightDef;
  grade: [GradeStop, GradeStop, GradeStop, GradeStop];
}

const st = (
  r: number, g: number, b: number, sat = 1, contrast = 1, lift = 0,
): GradeStop => ({ gainR: r, gainG: g, gainB: b, sat, contrast, lift });

export const STAGE_ATMOSPHERES: Record<string, StageAtmosphere> = {
  stage1_desert: {
    ambient: 0x3a2a1c,
    ambientLate: 0x1a1626,
    engine: 0xffb469,
    feature: { x: 432, y: 128, color: 0xffb060, radius: 430, intensity: 0.55, z: 86, flicker: 0.06, swayX: 10 },
    grade: [
      st(1.02, 1.0, 0.96, 1.0, 1.0, 0.0),
      st(1.1, 0.98, 0.88, 1.04, 1.03, 0.004),
      st(1.1, 0.9, 0.82, 0.94, 1.06, 0.0),
      st(0.8, 0.86, 1.04, 0.9, 1.08, 0.0),
    ],
  },
  stage2_jungle: {
    ambient: 0x1c2c22,
    ambientLate: 0x101a26,
    engine: 0xa8ffcf,
    feature: { x: 128, y: 250, color: 0x72ffb0, radius: 350, intensity: 0.5, z: 84, flicker: 0.1, swayX: 26 },
    grade: [
      st(0.98, 1.03, 0.98, 1.02, 1.0, 0.0),
      st(1.06, 1.0, 0.86, 1.02, 1.02, 0.004),
      st(0.92, 1.0, 0.94, 0.95, 1.05, 0.0),
      st(0.8, 0.9, 1.04, 0.9, 1.07, 0.0),
    ],
  },
  stage3_base: {
    ambient: 0x1e2a2e,
    ambientLate: 0x141826,
    engine: 0x9fe6ff,
    feature: { x: 270, y: 150, color: 0x9fd8ff, radius: 370, intensity: 0.58, z: 84, flicker: 0.22, swayX: 130 },
    grade: [
      st(1.0, 1.02, 1.02, 0.98, 1.0, 0.0),
      st(1.08, 0.96, 0.9, 1.0, 1.03, 0.004),
      st(1.08, 0.88, 0.88, 0.94, 1.06, 0.0),
      st(0.82, 0.93, 1.08, 0.88, 1.08, 0.0),
    ],
  },
  stage4_ocean: {
    ambient: 0x18283a,
    ambientLate: 0x0e1428,
    engine: 0x7fdcff,
    feature: { x: 270, y: 700, color: 0x66d0ff, radius: 390, intensity: 0.55, z: 88, flicker: 0.14, swayX: 60 },
    grade: [
      st(0.98, 1.02, 1.05, 1.02, 1.0, 0.0),
      st(1.04, 0.98, 1.04, 0.98, 1.02, 0.0),
      st(0.9, 0.95, 1.08, 0.92, 1.05, 0.0),
      st(0.76, 0.86, 1.08, 0.9, 1.08, 0.0),
    ],
  },
  stage5_arctic: {
    ambient: 0x223445,
    ambientLate: 0x101a30,
    engine: 0xbfefff,
    feature: { x: 270, y: 250, color: 0x8fe0ff, radius: 420, intensity: 0.6, z: 86, flicker: 0.16, swayX: 90 },
    grade: [
      st(0.98, 1.02, 1.06, 1.0, 1.0, 0.0),
      st(1.0, 0.98, 1.08, 0.98, 1.02, 0.0),
      st(0.88, 0.94, 1.1, 0.92, 1.05, 0.0),
      st(0.78, 0.88, 1.1, 0.9, 1.08, 0.0),
    ],
  },
  stage6_volcano: {
    ambient: 0x30160f,
    ambientLate: 0x1c0a0e,
    engine: 0xffa25a,
    feature: { x: 270, y: 870, color: 0xff5a1a, radius: 470, intensity: 1.3, z: 104, flicker: 0.3, swayX: 40 },
    grade: [
      st(1.08, 0.98, 0.92, 1.04, 1.02, 0.0),
      st(1.12, 0.92, 0.82, 1.06, 1.04, 0.004),
      st(1.1, 0.84, 0.78, 0.98, 1.06, 0.0),
      st(0.94, 0.78, 0.8, 0.92, 1.1, 0.0),
    ],
  },
  stage7_city: {
    ambient: 0x1e1830,
    ambientLate: 0x120c24,
    engine: 0xd6b3ff,
    feature: { x: 270, y: 300, color: 0xb46bff, radius: 400, intensity: 0.62, z: 86, flicker: 0.22, swayX: 110 },
    grade: [
      st(1.0, 0.98, 1.06, 1.02, 1.0, 0.0),
      st(1.02, 0.94, 1.08, 1.02, 1.02, 0.0),
      st(1.04, 0.88, 1.1, 0.98, 1.05, 0.0),
      st(0.86, 0.84, 1.1, 0.94, 1.08, 0.0),
    ],
  },
  stage8_space: {
    ambient: 0x16223c,
    ambientLate: 0x1e0c1c,
    engine: 0x9fb8ff,
    feature: { x: 270, y: 420, color: 0x5f7dff, radius: 480, intensity: 0.72, z: 90, flicker: 0.1, swayX: 70 },
    grade: [
      st(0.96, 1.0, 1.08, 1.02, 1.0, 0.0),
      st(1.0, 0.96, 1.1, 1.0, 1.02, 0.0),
      st(1.08, 0.9, 1.02, 1.0, 1.05, 0.0),
      st(1.04, 0.82, 0.86, 0.96, 1.08, 0.0),
    ],
  },
  stage_autumn: {
    ambient: 0x30201e,
    ambientLate: 0x180e18,
    engine: 0xffc07a,
    feature: { x: 270, y: 300, color: 0xffb347, radius: 400, intensity: 0.62, z: 84, flicker: 0.26, swayX: 70 },
    grade: [
      st(1.02, 0.96, 0.92, 1.0, 1.0, 0.0),
      st(1.08, 0.92, 0.86, 0.98, 1.03, 0.002),
      st(1.06, 0.86, 0.84, 0.94, 1.06, 0.0),
      st(0.86, 0.82, 1.02, 0.9, 1.08, 0.0),
    ],
  },
  stage_abyss: {
    ambient: 0x102030,
    ambientLate: 0x081220,
    engine: 0x6ff0e0,
    feature: { x: 270, y: 620, color: 0x2fe8c8, radius: 420, intensity: 0.58, z: 88, flicker: 0.2, swayX: 80 },
    grade: [
      st(0.94, 1.02, 1.06, 1.0, 1.0, 0.0),
      st(0.9, 0.98, 1.1, 0.96, 1.03, 0.0),
      st(0.82, 0.92, 1.12, 0.92, 1.06, 0.0),
      st(0.72, 0.84, 1.1, 0.9, 1.09, 0.0),
    ],
  },
  stage_crystal: {
    ambient: 0x1c1834,
    ambientLate: 0x0e0a22,
    engine: 0xbfe0ff,
    feature: { x: 270, y: 380, color: 0x9a7bff, radius: 420, intensity: 0.66, z: 86, flicker: 0.18, swayX: 90 },
    grade: [
      st(0.96, 0.98, 1.08, 0.98, 1.0, 0.0),
      st(0.94, 0.95, 1.1, 0.96, 1.02, 0.0),
      st(0.9, 0.9, 1.12, 0.94, 1.05, 0.0),
      st(0.8, 0.82, 1.14, 0.9, 1.08, 0.0),
    ],
  },
  stage_biomech: {
    ambient: 0x142a22,
    ambientLate: 0x0a161a,
    engine: 0x9dffc8,
    feature: { x: 270, y: 420, color: 0x6fffb0, radius: 410, intensity: 0.62, z: 86, flicker: 0.24, swayX: 60 },
    grade: [
      st(0.96, 1.04, 0.98, 1.0, 1.0, 0.0),
      st(0.94, 1.02, 1.02, 0.98, 1.02, 0.0),
      st(0.88, 0.98, 1.04, 0.95, 1.05, 0.0),
      st(0.78, 0.9, 1.04, 0.92, 1.08, 0.0),
    ],
  },
  stage_horizon: {
    ambient: 0x101c34,
    ambientLate: 0x0c0a22,
    engine: 0x9fe8ff,
    feature: { x: 270, y: 300, color: 0xffa040, radius: 460, intensity: 0.74, z: 90, flicker: 0.16, swayX: 40 },
    grade: [
      st(0.96, 1.0, 1.08, 1.02, 1.0, 0.0),
      st(0.96, 0.98, 1.1, 1.0, 1.02, 0.004),
      st(0.92, 0.92, 1.1, 0.98, 1.05, 0.0),
      st(0.84, 0.86, 1.1, 0.94, 1.08, 0.0),
    ],
  },
  stage_matrix: {
    ambient: 0x1c1236,
    ambientLate: 0x10082a,
    engine: 0xff9ae8,
    feature: { x: 270, y: 320, color: 0xff3bd4, radius: 450, intensity: 0.72, z: 88, flicker: 0.28, swayX: 100 },
    grade: [
      st(1.02, 0.96, 1.08, 1.02, 1.0, 0.0),
      st(1.04, 0.94, 1.1, 1.02, 1.02, 0.004),
      st(1.02, 0.9, 1.12, 1.0, 1.05, 0.0),
      st(0.9, 0.84, 1.12, 0.95, 1.08, 0.0),
    ],
  },
  stageEX_sky: {
    ambient: 0x2a2236,
    ambientLate: 0x1c0c1c,
    engine: 0xffe0a0,
    feature: { x: 270, y: 260, color: 0xffd76a, radius: 420, intensity: 0.68, z: 86, flicker: 0.12, swayX: 50 },
    grade: [
      st(1.04, 1.0, 0.94, 1.0, 1.0, 0.0),
      st(1.1, 0.98, 0.88, 1.04, 1.03, 0.004),
      st(1.1, 0.88, 0.9, 0.98, 1.06, 0.0),
      st(1.0, 0.78, 0.88, 0.92, 1.1, 0.0),
    ],
  },
};

export const DEFAULT_ATMOSPHERE: StageAtmosphere = STAGE_ATMOSPHERES.stage1_desert;

export function getAtmosphere(stageId: string): StageAtmosphere {
  return STAGE_ATMOSPHERES[stageId] ?? DEFAULT_ATMOSPHERE;
}

export function hexToRgbFloats(hex: number): [number, number, number] {
  return [((hex >> 16) & 0xff) / 255, ((hex >> 8) & 0xff) / 255, (hex & 0xff) / 255];
}
