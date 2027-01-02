import { stage1Desert } from './stage1_desert';
import { stage2Jungle } from './stage2_jungle';
import { stageAutumn } from './stage_autumn';
import { stage3Base } from './stage3_base';
import { stage4Ocean } from './stage4_ocean';
import { stageAbyss } from './stage_abyss';
import { stage5Arctic } from './stage5_arctic';
import { stageCrystal } from './stage_crystal';
import { stage6Volcano } from './stage6_volcano';
import { stageEXSky } from './stageEX_sky';
import { stage7City } from './stage7_city';
import { stage8Space } from './stage8_space';
import { stageBiomech } from './stage_biomech';
import { stageHorizon } from './stage_horizon';
import { stageMatrix } from './stage_matrix';
import type { StageConfig } from './types';

export * from './types';

/**
 * v3.0 全 15 关主线（stageEX_sky 升级为主线第 10 关）。
 * 顺序与 stageNumber 01~15 一一对应。
 */
export const CAMPAIGN_STAGES: StageConfig[] = [
  stage1Desert,   // 01 烈日荒漠前线
  stage2Jungle,   // 02 翡翠雨林遗迹
  stageAutumn,    // 03 绯红枫城 · 朱红古都
  stage3Base,     // 04 钢铁军事基地
  stage4Ocean,    // 05 雷暴海峡舰队
  stageAbyss,     // 06 荧光深海海沟
  stage5Arctic,   // 07 极地冰原裂谷
  stageCrystal,   // 08 棱镜水晶矿洞
  stage6Volcano,  // 09 熔岩地心工厂
  stageEXSky,     // 10 古代浮空圣殿（原 EX）
  stage7City,     // 11 霓虹都市 & 轨道电梯
  stage8Space,    // 12 近地轨道 & 深空母舰
  stageBiomech,   // 13 异星生物机械巢穴
  stageHorizon,   // 14 戴森环 · 黑洞事件视界
  stageMatrix,    // 15 AI 导演矩阵空间 · 终极真相
];

/** 全部 15 关（主线 = 全部；Boss Rush / Endless 共用同一份 15 关表）。 */
export const ALL_STAGES: StageConfig[] = [...CAMPAIGN_STAGES];

export const STAGE_BY_ID: Record<string, StageConfig> = Object.fromEntries(
  ALL_STAGES.map((s) => [s.theme.id, s]),
);

export const STAGE_INDEX_BY_ID: Record<string, number> = Object.fromEntries(
  ALL_STAGES.map((s, i) => [s.theme.id, i]),
);

/**
 * 旧版（9 关时代）stageId 别名 -> 新 stageId。
 * 旧存档里的 stageId 全部保留原名，这里只兜底历史别名。
 */
export const LEGACY_STAGE_ALIAS: Record<string, string> = {
  stage_ex_sky: 'stageEX_sky',
  stage_autumn_city: 'stage_autumn',
  stage_abyss_trench: 'stage_abyss',
  stage_crystal_mine: 'stage_crystal',
  stage_biomech_hive: 'stage_biomech',
  stage_horizon_ring: 'stage_horizon',
  stage_matrix_core: 'stage_matrix',
};

export function normalizeStageId(id: string): string {
  return LEGACY_STAGE_ALIAS[id] ?? id;
}

export function getStageById(id: string): StageConfig {
  return STAGE_BY_ID[id] ?? STAGE_BY_ID[normalizeStageId(id)] ?? stage1Desert;
}

export function getCampaignIndex(stageId: string): number {
  const idx = CAMPAIGN_STAGES.findIndex((s) => s.theme.id === normalizeStageId(stageId));
  return idx >= 0 ? idx : 0;
}

/** Next campaign stage id in the 15-stage linear campaign. */
export function getNextCampaignStageId(currentId: string, _secretUnlocked = false): string | null {
  const idx = CAMPAIGN_STAGES.findIndex((s) => s.theme.id === currentId);
  if (idx < 0) return null;
  return CAMPAIGN_STAGES[idx + 1]?.theme.id ?? null;
}
