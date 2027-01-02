import { CAMPAIGN_STAGES } from './stages';

/**
 * Short, thumb-friendly stage names shared by the title screen badge / stage
 * grid and the in-combat top HUD (`01 荒漠` … `15 矩阵空间`).
 * Keys match `stage.theme.id`.
 */
export const STAGE_SHORT_NAMES: Record<string, string> = {
  stage1_desert: '荒漠',
  stage2_jungle: '雨林',
  stage_autumn: '枫城',
  stage3_base: '基地',
  stage4_ocean: '海峡',
  stage_abyss: '深海',
  stage5_arctic: '冰原',
  stage_crystal: '水晶',
  stage6_volcano: '熔岩',
  stageEX_sky: '圣殿',
  stage7_city: '都市',
  stage8_space: '轨道',
  stage_biomech: '巢穴',
  stage_horizon: '黑洞',
  stage_matrix: '矩阵空间',
};

export function shortStageNameByIndex(index: number): string {
  const stage = CAMPAIGN_STAGES[index];
  if (!stage) return '';
  const theme = stage.theme;
  return STAGE_SHORT_NAMES[theme.id] ?? theme.name.split(' · ')[0].slice(0, 6);
}

/** `no` is the two-digit stage number (`'01'` … `'15'`). */
export function shortStageNameByNumber(no: string): string {
  const idx = CAMPAIGN_STAGES.findIndex((s) => s.theme.stageNumber === no);
  return idx >= 0 ? shortStageNameByIndex(idx) : '';
}
