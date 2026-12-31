/**
 * Data-driven weapon visual specification (visual-only: never read by damage,
 * fire-rate or collision code). Adding a new weapon only requires a profile
 * entry plus an optional dedicated renderer hook.
 */
export type WeaponVisualId = 'vulcan' | 'laser' | 'plasma' | 'missile' | 'chainArc' | 'bomb';

export type TrailType = 'none' | 'ribbon' | 'smoke' | 'energy';

export type ImpactEffect = 'kinetic' | 'burn' | 'energy' | 'blast' | 'arc';

export interface AwakeningVisual {
  /** Additive core halo tint layered over the projectile. */
  coreColor: number;
  /** Ribbon width multiplier for this MK tier. */
  trailWidthMul: number;
  /** Extra muzzle energy rings (0..3). */
  muzzleRings: number;
  /** Extra laser side filaments (0..2). */
  beamFilaments: number;
  /** Whether a brief formation/morph flash plays on firing. */
  morphFlash: boolean;
}

export interface WeaponVisualProfile {
  weaponId: WeaponVisualId;
  projectileTexture: string;
  trailType: TrailType;
  trailColor: number;
  trailWidth: number;
  trailLifeMs: number;
  muzzleFlash: string;
  muzzleColor: number;
  impactEffect: ImpactEffect;
  impactColor: number;
  /** Extra explosion scale multiplier (used only for visual bursts). */
  explosionScale: number;
  awakeningEffects: {
    mk1: AwakeningVisual;
    mk2: AwakeningVisual;
    mk3: AwakeningVisual;
  };
}

const BASE_AWAKEN = (color: number): AwakeningVisual => ({
  coreColor: color,
  trailWidthMul: 1,
  muzzleRings: 0,
  beamFilaments: 0,
  morphFlash: false,
});

export const WEAPON_VISUAL_PROFILES: Record<WeaponVisualId, WeaponVisualProfile> = {
  vulcan: {
    weaponId: 'vulcan',
    projectileTexture: 'pb_red',
    trailType: 'energy',
    trailColor: 0xffa64a,
    trailWidth: 7,
    trailLifeMs: 150,
    muzzleFlash: 'fx_muzzle',
    muzzleColor: 0xffd27a,
    impactEffect: 'kinetic',
    impactColor: 0xffc478,
    explosionScale: 0.75,
    awakeningEffects: {
      mk1: { coreColor: 0xffe3a0, trailWidthMul: 1.25, muzzleRings: 1, beamFilaments: 0, morphFlash: false },
      mk2: { coreColor: 0xfff0b8, trailWidthMul: 1.55, muzzleRings: 2, beamFilaments: 0, morphFlash: true },
      mk3: { coreColor: 0xffffff, trailWidthMul: 1.9, muzzleRings: 3, beamFilaments: 0, morphFlash: true },
    },
  },
  laser: {
    weaponId: 'laser',
    projectileTexture: 'pb_blue',
    trailType: 'ribbon',
    trailColor: 0x7eeaff,
    trailWidth: 10,
    trailLifeMs: 190,
    muzzleFlash: 'fx_muzzle',
    muzzleColor: 0x8ef6ff,
    impactEffect: 'burn',
    impactColor: 0x9ef6ff,
    explosionScale: 0.85,
    awakeningEffects: {
      mk1: { coreColor: 0xb8f8ff, trailWidthMul: 1.2, muzzleRings: 1, beamFilaments: 1, morphFlash: false },
      mk2: { coreColor: 0xfff0b8, trailWidthMul: 1.5, muzzleRings: 2, beamFilaments: 2, morphFlash: true },
      mk3: { coreColor: 0xffffff, trailWidthMul: 1.85, muzzleRings: 3, beamFilaments: 2, morphFlash: true },
    },
  },
  plasma: {
    weaponId: 'plasma',
    projectileTexture: 'pb_purple',
    trailType: 'ribbon',
    trailColor: 0xc98cff,
    trailWidth: 14,
    trailLifeMs: 230,
    muzzleFlash: 'fx_muzzle',
    muzzleColor: 0xd69bff,
    impactEffect: 'energy',
    impactColor: 0xd69bff,
    explosionScale: 0.9,
    awakeningEffects: {
      mk1: { coreColor: 0xe8c4ff, trailWidthMul: 1.2, muzzleRings: 1, beamFilaments: 0, morphFlash: false },
      mk2: { coreColor: 0xfff0b8, trailWidthMul: 1.5, muzzleRings: 2, beamFilaments: 0, morphFlash: true },
      mk3: { coreColor: 0xffffff, trailWidthMul: 1.8, muzzleRings: 3, beamFilaments: 0, morphFlash: true },
    },
  },
  missile: {
    weaponId: 'missile',
    projectileTexture: 'pb_missile',
    trailType: 'smoke',
    trailColor: 0xffa64a,
    trailWidth: 13,
    trailLifeMs: 250,
    muzzleFlash: 'fx_muzzle',
    muzzleColor: 0xffb347,
    impactEffect: 'blast',
    impactColor: 0xffd27a,
    explosionScale: 1.25,
    awakeningEffects: {
      mk1: { coreColor: 0xffd76a, trailWidthMul: 1.15, muzzleRings: 0, beamFilaments: 0, morphFlash: false },
      mk2: { coreColor: 0xfff0b8, trailWidthMul: 1.35, muzzleRings: 1, beamFilaments: 0, morphFlash: false },
      mk3: { coreColor: 0xffffff, trailWidthMul: 1.6, muzzleRings: 2, beamFilaments: 0, morphFlash: true },
    },
  },
  chainArc: {
    weaponId: 'chainArc',
    projectileTexture: 'fx_spark',
    trailType: 'none',
    trailColor: 0x8fe8ff,
    trailWidth: 0,
    trailLifeMs: 0,
    muzzleFlash: 'fx_muzzle',
    muzzleColor: 0x8fe8ff,
    impactEffect: 'arc',
    impactColor: 0x8fe8ff,
    explosionScale: 0.65,
    awakeningEffects: {
      mk1: BASE_AWAKEN(0x8fe8ff),
      mk2: BASE_AWAKEN(0xbaf4ff),
      mk3: BASE_AWAKEN(0xfff0b8),
    },
  },
  bomb: {
    weaponId: 'bomb',
    projectileTexture: 'fx_ring',
    trailType: 'none',
    trailColor: 0x7ef5ff,
    trailWidth: 0,
    trailLifeMs: 0,
    muzzleFlash: 'fx_muzzle',
    muzzleColor: 0x7ef5ff,
    impactEffect: 'blast',
    impactColor: 0x7ef5ff,
    explosionScale: 3,
    awakeningEffects: {
      mk1: BASE_AWAKEN(0x7ef5ff),
      mk2: BASE_AWAKEN(0xa8f6ff),
      mk3: BASE_AWAKEN(0xfff0b8),
    },
  },
};

export function getAwakeningVisual(id: WeaponVisualId, tier: number): AwakeningVisual {
  if (tier >= 3) return WEAPON_VISUAL_PROFILES[id].awakeningEffects.mk3;
  if (tier === 2) return WEAPON_VISUAL_PROFILES[id].awakeningEffects.mk2;
  if (tier === 1) return WEAPON_VISUAL_PROFILES[id].awakeningEffects.mk1;
  return BASE_AWAKEN(WEAPON_VISUAL_PROFILES[id].trailColor);
}
