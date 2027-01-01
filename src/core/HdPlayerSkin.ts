import { HdAssetLoader } from './HdAssetLoader';

/**
 * Stage-driven fighter skin selection (HD hot-plug).
 *
 * The manifest may provide two fighter skins:
 *   - `player`       -> blue/white fighter, used on bright maps
 *   - `playerDark`   -> red/gray fighter, used on dark maps
 *
 * The per-stage variant below is driven by the measured average Rec.709
 * luminance of each stage's ground map (scripts/prep-user-assets.mjs,
 * classification threshold 0.35):
 *
 *   stage1_desert  0.629  bright      stage5_arctic  0.734  bright
 *   stage2_jungle  0.295  dark        stage6_volcano 0.204  dark
 *   stage3_base    0.401  bright      stage7_city    0.222  dark
 *   stage4_ocean   0.215  dark        stage8_space   0.222  dark
 *   stageEX_sky    0.680  bright
 */
export type PlayerSkinVariant = 'bright' | 'dark';

const STAGE_SKIN_VARIANT: Record<string, PlayerSkinVariant> = {
  stage1_desert: 'bright',
  stage2_jungle: 'dark',
  stage3_base: 'bright',
  stage4_ocean: 'dark',
  stage5_arctic: 'bright',
  stage6_volcano: 'dark',
  stage7_city: 'dark',
  stage8_space: 'dark',
  stageEX_sky: 'bright',
};

/** Skin variant for a stage; bright maps -> 'bright' (default). */
export function stageSkinVariant(stageId?: string | null): PlayerSkinVariant {
  return (stageId && STAGE_SKIN_VARIANT[stageId]) || 'bright';
}

/** Base texture key for a stage's fighter skin ('player' | 'player_dark'). */
export function playerSkinBaseKey(stageId?: string | null): string {
  return stageSkinVariant(stageId) === 'dark' ? 'player_dark' : 'player';
}

/**
 * Applies the stage-appropriate fighter skin with display-size normalization
 * to the procedural 64x88 footprint. Falls back to the procedural texture
 * when that variant's HD skin is not loaded (never silently swaps variants).
 *
 * Safe to call at spawn and again on every `kb:hd-ready` event.
 */
export function applyPlayerSkin(
  obj: {
    setTexture: (key: string, frame?: string | number) => unknown;
    setDisplaySize: (w: number, h: number) => unknown;
  },
  stageId?: string | null,
): boolean {
  const preferred = playerSkinBaseKey(stageId);
  const chosen = HdAssetLoader.resolve(preferred) ? preferred : 'player';
  return HdAssetLoader.applyTextureNormalized(obj, chosen, 'player');
}
