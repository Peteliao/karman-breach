/**
 * Runtime schema applier: mutates display-only fields of the static configs so
 * every existing consumer (TitleScene, HUDScene, banners, stage select…)
 * automatically reads localized names/descs without touching gameplay logic.
 */
import { registerLocaleApplier, t, getLocale } from '../i18n';
import type { MessageKey } from '../i18n';
import { CAMPAIGN_STAGES } from './stages';
import { MINI_BOSS_BY_STAGE } from './miniBosses';
import { STAGE_SHORT_NAMES } from './stageShortNames';
import { WEAPONS } from './weapons';
import { PERKS, PERK_TIER_LABEL } from './perks';
import { DURATION_PRESETS, ACT_PHASE_LABEL } from './runModes';
import { DIFFICULTY_SPECS, SHOP_ITEM_DEFS } from '../systems/AIDirector';
import { QUALITY_PROFILES } from '../core/Quality';

const APPROX: Record<string, Record<string, string>> = {
  'zh-CN': { min15: '≈ 17~19 分钟/关', min20: '≈ 23 分钟/关', min25: '≈ 28~30 分钟/关', infinite: '15 分钟起 · 上不封顶' },
  'zh-TW': { min15: '≈ 17~19 分鐘/關', min20: '≈ 23 分鐘/關', min25: '≈ 28~30 分鐘/關', infinite: '15 分鐘起 · 無上限' },
  ja: { min15: '≈ 17~19分/面', min20: '≈ 23分/面', min25: '≈ 28~30分/面', infinite: '15分〜 · 上限なし' },
  ko: { min15: '≈ 17~19분/스테이지', min20: '≈ 23분/스테이지', min25: '≈ 28~30분/스테이지', infinite: '15분~ · 제한 없음' },
  en: { min15: '≈ 17~19 min/stage', min20: '≈ 23 min/stage', min25: '≈ 28~30 min/stage', infinite: '15 min+ · no cap' },
  es: { min15: '≈ 17~19 min/nivel', min20: '≈ 23 min/nivel', min25: '≈ 28~30 min/nivel', infinite: '15 min+ · sin límite' },
};

let applied = false;

export function applyLocaleToConfigs(): void {
  applied = true;
  // Stages: names/tips/boss/mini-boss/short names.
  for (const stage of CAMPAIGN_STAGES) {
    const id = stage.theme.id;
    stage.theme.name = t(`stage.${id}.name` as MessageKey);
    stage.tip = t(`stage.${id}.tip` as MessageKey);
    stage.boss.name = t(`boss.${id}.name` as MessageKey);
    const mini = MINI_BOSS_BY_STAGE[id];
    if (mini) mini.name = t(`mini.${id}.name` as MessageKey);
    if (id in STAGE_SHORT_NAMES) STAGE_SHORT_NAMES[id] = t(`stage.${id}.short` as MessageKey);
  }
  // Weapons.
  (['red', 'blue', 'purple'] as const).forEach((type) => {
    const w = WEAPONS[type];
    if (!w) return;
    w.name = t(`weapon.${type}.name` as MessageKey);
    w.tagline = t(`weapon.${type}.tagline` as MessageKey);
  });
  // Perks.
  for (const perk of PERKS) {
    perk.name = t(`perk.${perk.id}.name` as MessageKey);
    perk.desc = t(`perk.${perk.id}.desc` as MessageKey);
  }
  PERK_TIER_LABEL.common = t('perk.tierCommon');
  PERK_TIER_LABEL.rare = t('perk.tierRare');
  PERK_TIER_LABEL.epic = t('perk.tierEpic');
  // Difficulty labels (title pills, debug, etc.).
  DIFFICULTY_SPECS.easy.label = t('diff.easy');
  DIFFICULTY_SPECS.normal.label = t('diff.normal');
  DIFFICULTY_SPECS.hard.label = t('diff.hard');
  // Duration presets.
  const loc = getLocale();
  for (const p of DURATION_PRESETS) {
    if (p.id === 'infinite') p.label = t('set.durationInfinite');
    p.approx = APPROX[loc]?.[p.id] ?? APPROX.en[p.id];
  }
  // Act phase labels.
  ACT_PHASE_LABEL.scout = t('hud.actPhaseScout');
  ACT_PHASE_LABEL.melee = t('hud.actPhaseMelee');
  ACT_PHASE_LABEL.elite = t('hud.actPhaseElite');
  ACT_PHASE_LABEL.miniboss = t('hud.actPhaseMini');
  // Quality tier labels (pause menu, diagnostics).
  QUALITY_PROFILES.flagship.label = t('quality.flagship');
  QUALITY_PROFILES.balanced.label = t('quality.balanced');
  QUALITY_PROFILES.saver.label = t('quality.saver');
  // Requisition shop item names.
  (Object.keys(SHOP_ITEM_DEFS) as (keyof typeof SHOP_ITEM_DEFS)[]).forEach((id) => {
    SHOP_ITEM_DEFS[id].name = t(`shop.item.${id}.name` as MessageKey);
  });
}

registerLocaleApplier(applyLocaleToConfigs);

export function isConfigLocaleApplied(): boolean {
  return applied;
}
