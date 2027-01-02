import {
  PERKS,
  PERK_BY_ID,
  PERK_EVO,
  PERK_IDS,
  PERK_TIER_LABEL,
  type PerkDef,
  type PerkId,
  type PerkTier,
} from '../config/perks';
import { aiDirector } from './AIDirector';
import { t } from '../i18n';

export interface PerkEffects {
  weaponDamageMult: number;
  fireIntervalMult: number;
  bulletScaleBonus: number;
  pierceBonus: number;
  sideShots: number;
  missileCooldownMult: number;
  blastRadiusMult: number;
  chainArcChance: number;
  chainArcMult: number;
  critChance: number;
  critMult: number;
  grazeRadiusMult: number;
  grazeChargeMult: number;
  autoShieldCooldownMs: number;
  supportDurationMult: number;
  supportPowerMult: number;
  autopilotDurationMult: number;
  autopilotSaveCostMult: number;
  autopilotScoreFloor: number;
  bombPowerMult: number;
  actBombCharge: number;
  medalChainHoldMult: number;
  medalValueMult: number;
  magnetRangeMult: number;
  moveSpeedMult: number;
  invulnBufferMs: number;
  scoreMult: number;
  eliteChanceBonus: number;
  enemyHpMult: number;
  crystalBonus: number;
  awakeningChargeBonus: number;
  overdriveDurationMult: number;
  overdrivePowerMult: number;
}

export interface PerkChoice {
  id: PerkId;
  name: string;
  en: string;
  glyph: string;
  tier: PerkTier;
  tierLabel: string;
  desc: string;
  stacks: number;
  maxStacks: number;
  /** v1.9: 卡片底部红色反制说明（⚠ 敌军同步：…）。 */
  evoLabel: string;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

function computeEffects(stacks: Record<string, number>): PerkEffects {
  const s = (id: PerkId) => stacks[id] ?? 0;
  const dmg = s('dmg_up');
  const rate = s('fire_rate');
  const heavy = s('heavy_round');
  const side = s('side_shots');
  const missile = s('missile_cd');
  const blast = s('blast_radius');
  const chain = s('chain_arc');
  const crit = s('crit_chip');
  const graze = s('graze_field');
  const shield = s('auto_shield');
  const support = s('support_cmd');
  const tactical = s('tactical_chip');
  const bomb = s('bomb_overload');
  const gold = s('gold_collector');
  const speed = s('speed_engine');
  const risk = s('risk_reward');
  const crystal = s('crystal_resonance');
  const overdrive = s('overdrive_ext');
  return {
    // v1.9 收敛：主武器 +18%→+10%（上限 3 层）；暴击 +15%→+8%（上限 3 层）；
    // 自动护盾冷却 45s→75s（HARD 上限 1 层）——防止叠出挂机秒全屏的无敌号。
    weaponDamageMult: 1 + 0.10 * dmg,
    fireIntervalMult: 1 / (1 + 0.12 * rate),
    bulletScaleBonus: 0.12 * heavy,
    pierceBonus: heavy,
    sideShots: side,
    missileCooldownMult: Math.pow(0.8, missile),
    blastRadiusMult: 1 + 0.35 * blast,
    chainArcChance: clamp(0.25 * chain, 0, 0.75),
    chainArcMult: chain > 0 ? 0.45 + 0.15 * (chain - 1) : 0,
    critChance: clamp(0.08 * crit, 0, 0.75),
    critMult: crit > 0 ? 2.2 + 0.15 * (crit - 1) : 2.2,
    grazeRadiusMult: 1 + 0.35 * graze,
    grazeChargeMult: graze > 0 ? 2 : 1,
    autoShieldCooldownMs: shield > 0 ? 75000 * Math.pow(0.82, shield - 1) : 0,
    supportDurationMult: 1 + 0.35 * support,
    supportPowerMult: 1 + 0.35 * support,
    // v2.0: 战术芯片优化 → 电量上限 +20%/层；紧急规避扣电 -25%/层（最低 1.5s 在 GameScene 钳制）
    autopilotDurationMult: 1 + 0.20 * tactical,
    autopilotSaveCostMult: Math.pow(0.75, tactical),
    autopilotScoreFloor: Math.min(0.9, 0.75 + 0.06 * tactical),
    bombPowerMult: 1 + 0.35 * bomb,
    actBombCharge: bomb > 0 ? 40 : 0,
    medalChainHoldMult: 1 + 0.6 * gold,
    medalValueMult: 1 + 0.25 * gold,
    magnetRangeMult: 1 + 0.55 * gold,
    moveSpeedMult: 1 + 0.12 * speed,
    invulnBufferMs: 300 * speed,
    scoreMult: 1 + 0.35 * risk,
    eliteChanceBonus: 0.05 * risk,
    enemyHpMult: 1 + 0.06 * risk,
    crystalBonus: 0.5 * crystal,
    awakeningChargeBonus: crystal,
    overdriveDurationMult: 1 + 0.35 * overdrive,
    overdrivePowerMult: 1 + 0.15 * overdrive,
  };
}

/** Tier draw weights; overtime acts heavily boost rare / epic appearance. */
function tierWeight(tier: PerkTier, overtimeLevel: number, biasRare = 1): number {
  const ot = Math.max(0, overtimeLevel);
  switch (tier) {
    case 'common':
      return 60;
    case 'rare':
      return (28 + 10 * ot) * biasRare;
    case 'epic':
      return (12 + 9 * ot) * biasRare;
  }
}

export class PerkSystem {
  private stacks: Record<string, number> = {};
  effects: PerkEffects = computeEffects(this.stacks);

  reset(): void {
    this.stacks = {};
    this.effects = computeEffects(this.stacks);
  }

  stacksOf(id: PerkId): number {
    return this.stacks[id] ?? 0;
  }

  /** v1.9: 难度自适应叠加上限（HARD 下自动护盾上限 1 层）。 */
  maxStacksFor(id: PerkId): number {
    const def = PERK_BY_ID[id];
    if (!def) return 0;
    if (id === 'auto_shield' && aiDirector.spec.id === 'hard') return Math.min(def.maxStacks, 1);
    return def.maxStacks;
  }

  canAdd(id: PerkId): boolean {
    return this.stacksOf(id) < this.maxStacksFor(id);
  }

  add(id: PerkId): boolean {
    const def = PERK_BY_ID[id];
    if (!def) return false;
    const cur = this.stacksOf(id);
    if (cur >= this.maxStacksFor(id)) return false;
    this.stacks[id] = cur + 1;
    this.effects = computeEffects(this.stacks);
    return true;
  }

  get totalStacks(): number {
    let n = 0;
    for (const id of PERK_IDS) n += this.stacks[id] ?? 0;
    return n;
  }

  get distinctCount(): number {
    let n = 0;
    for (const id of PERK_IDS) if ((this.stacks[id] ?? 0) > 0) n += 1;
    return n;
  }

  ownedSummary(): string {
    const parts: string[] = [];
    for (const id of PERK_IDS) {
      const n = this.stacks[id] ?? 0;
      if (n > 0) parts.push(`${PERK_BY_ID[id].name}×${n}`);
    }
    return parts.length > 0 ? parts.join(' / ') : t('common.none');
  }

  serialize(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const id of PERK_IDS) {
      const n = this.stacks[id] ?? 0;
      if (n > 0) out[id] = n;
    }
    return out;
  }

  deserialize(data?: Record<string, number> | null): void {
    this.stacks = {};
    if (data) {
      for (const id of PERK_IDS) {
        const def = PERK_BY_ID[id];
        const raw = Math.floor(Number(data[id]) || 0);
        if (raw > 0) this.stacks[id] = Math.min(def.maxStacks, raw);
      }
    }
    this.effects = computeEffects(this.stacks);
  }

  private toChoice(def: PerkDef): PerkChoice {
    return {
      id: def.id,
      name: def.name,
      en: def.en,
      glyph: def.glyph,
      tier: def.tier,
      tierLabel: PERK_TIER_LABEL[def.tier],
      desc: def.desc,
      stacks: this.stacksOf(def.id),
      maxStacks: this.maxStacksFor(def.id),
      evoLabel: PERK_EVO[def.id]?.label ?? '',
    };
  }

  /**
   * Rolls `count` distinct perk cards. Overtime boosts rare/epic weights;
   * from Act 3 onward at least one rare+ card is guaranteed when available.
   * V2 #8: the manual "提高挑战" stance multiplies rare/epic weights further.
   */
  rollChoices(count = 3, ctx: { actNumber?: number; overtimeLevel?: number; biasRare?: number } = {}): PerkChoice[] {
    const ot = Math.max(0, ctx.overtimeLevel ?? 0);
    const act = Math.max(1, ctx.actNumber ?? 1);
    const biasRare = Math.max(0.2, ctx.biasRare ?? 1);
    let pool = PERKS.filter((p) => this.stacksOf(p.id) < this.maxStacksFor(p.id));
    if (pool.length < count) pool = PERKS.slice();
    const picked: PerkDef[] = [];
    const available = pool.slice();
    while (picked.length < count && available.length > 0) {
      let total = 0;
      for (const p of available) total += tierWeight(p.tier, ot, biasRare);
      let roll = Math.random() * total;
      let idx = available.length - 1;
      for (let i = 0; i < available.length; i++) {
        roll -= tierWeight(available[i].tier, ot, biasRare);
        if (roll <= 0) {
          idx = i;
          break;
        }
      }
      picked.push(available[idx]);
      available.splice(idx, 1);
    }
    // Pity: Act 3+ guarantees at least one rare/epic card when the pool allows it.
    if (act >= 3 && picked.length > 0 && picked.every((p) => p.tier === 'common')) {
      const upgrade = available.find((p) => p.tier !== 'common');
      if (upgrade) picked[picked.length - 1] = upgrade;
    }
    return picked.map((p) => this.toChoice(p));
  }
}
