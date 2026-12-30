import { stage1Desert } from './stage1_desert';
import { stage2Jungle } from './stage2_jungle';
import { stage3Base } from './stage3_base';
import { stage4Ocean } from './stage4_ocean';
import { stage5Arctic } from './stage5_arctic';
import { stage6Volcano } from './stage6_volcano';
import { stage7City } from './stage7_city';
import { stage8Space } from './stage8_space';
import { stageEXSky } from './stageEX_sky';
import type { StageConfig } from './types';

export * from './types';

/** Main campaign stages in order (without the secret stage). */
export const CAMPAIGN_STAGES: StageConfig[] = [
  stage1Desert,
  stage2Jungle,
  stage3Base,
  stage4Ocean,
  stage5Arctic,
  stage6Volcano,
  stage7City,
  stage8Space,
];

/** All nine stages, EX last. Used by Boss Rush and Endless. */
export const ALL_STAGES: StageConfig[] = [...CAMPAIGN_STAGES, stageEXSky];

export const STAGE_BY_ID: Record<string, StageConfig> = Object.fromEntries(
  ALL_STAGES.map((s) => [s.theme.id, s]),
);

export const STAGE_INDEX_BY_ID: Record<string, number> = Object.fromEntries(
  ALL_STAGES.map((s, i) => [s.theme.id, i]),
);

export function getStageById(id: string): StageConfig {
  return STAGE_BY_ID[id] ?? stage1Desert;
}

/** Next campaign stage id, honouring the Stage 3 → EX → Stage 4 secret branch. */
export function getNextCampaignStageId(currentId: string, secretUnlocked: boolean): string | null {
  const idx = CAMPAIGN_STAGES.findIndex((s) => s.theme.id === currentId);
  if (idx < 0) return null;
  if (currentId === 'stage3_base' && secretUnlocked) return 'stageEX_sky';
  if (currentId === 'stageEX_sky') return 'stage4_ocean';
  return CAMPAIGN_STAGES[idx + 1]?.theme.id ?? null;
}
