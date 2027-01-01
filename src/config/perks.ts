/**
 * Roguelike perk cards awarded after every act mini-boss.
 * 18 stackable, fully effective perks split into common / rare / epic tiers.
 */
export type PerkTier = 'common' | 'rare' | 'epic';

export type PerkId =
  | 'dmg_up'
  | 'fire_rate'
  | 'heavy_round'
  | 'side_shots'
  | 'missile_cd'
  | 'blast_radius'
  | 'chain_arc'
  | 'crit_chip'
  | 'graze_field'
  | 'auto_shield'
  | 'support_cmd'
  | 'tactical_chip'
  | 'bomb_overload'
  | 'gold_collector'
  | 'speed_engine'
  | 'risk_reward'
  | 'crystal_resonance'
  | 'overdrive_ext';

export interface PerkDef {
  id: PerkId;
  name: string;
  en: string;
  glyph: string;
  tier: PerkTier;
  maxStacks: number;
  desc: string;
}

export const PERK_TIER_LABEL: Record<PerkTier, string> = {
  common: '普通',
  rare: '稀有',
  epic: '史诗',
};

export const PERK_TIER_COLOR: Record<PerkTier, { hex: number; css: string }> = {
  common: { hex: 0x5fe8ff, css: '#5fe8ff' },
  rare: { hex: 0xffc857, css: '#ffc857' },
  epic: { hex: 0xff5ad8, css: '#ff7ad9' },
};

export const PERKS: PerkDef[] = [
  {
    id: 'dmg_up', name: '主武器增幅', en: 'DAMAGE CORE', glyph: '攻', tier: 'common', maxStacks: 3,
    desc: '主武器伤害 +10%（v1.9 收敛：上限 3 层）',
  },
  {
    id: 'fire_rate', name: '超频枪机', en: 'RAPID FIRE', glyph: '速', tier: 'common', maxStacks: 5,
    desc: '主武器射速 +12%',
  },
  {
    id: 'heavy_round', name: '重型弹芯', en: 'HEAVY ROUND', glyph: '重', tier: 'rare', maxStacks: 3,
    desc: '弹体体积 +12%，穿透 +1',
  },
  {
    id: 'side_shots', name: '侧翼弹幕', en: 'SIDE ARRAY', glyph: '翼', tier: 'rare', maxStacks: 3,
    desc: '每次射击追加 1 道侧向弹道',
  },
  {
    id: 'missile_cd', name: '导弹速装', en: 'QUICK POD', glyph: '弹', tier: 'common', maxStacks: 4,
    desc: '副武器追踪导弹冷却 -20%',
  },
  {
    id: 'blast_radius', name: '高爆装药', en: 'BLAST CHARGE', glyph: '爆', tier: 'rare', maxStacks: 3,
    desc: '爆破范围 +35%（导弹溅射 / 空袭 / 护盾清弹）',
  },
  {
    id: 'chain_arc', name: '连锁电弧', en: 'CHAIN ARC', glyph: '电', tier: 'epic', maxStacks: 3,
    desc: '命中 25% 概率跳电附近敌机（叠加提升概率与伤害）',
  },
  {
    id: 'crit_chip', name: '暴击芯片', en: 'CRIT CHIP', glyph: '暴', tier: 'rare', maxStacks: 3,
    desc: '暴击率 +8%，暴击造成 2.2× 伤害并溅射金色火星',
  },
  {
    id: 'graze_field', name: '擦弹磁场', en: 'GRAZE FIELD', glyph: '擦', tier: 'common', maxStacks: 3,
    desc: '擦弹判定圈 +35%，擦弹炸弹充能翻倍',
  },
  {
    id: 'auto_shield', name: '自动护盾模块', en: 'AUTO SHIELD', glyph: '盾', tier: 'epic', maxStacks: 3,
    desc: '每 75 秒自动再生 1 层护盾（HARD 下上限 1 层）',
  },
  {
    id: 'support_cmd', name: '支援指挥官', en: 'COMMANDER', glyph: '援', tier: 'rare', maxStacks: 3,
    desc: '翼机 / 空袭 / 轨道炮 / AI 副驾时长与威力 +35%',
  },
  {
    id: 'tactical_chip', name: '战术芯片优化', en: 'TACTICAL CHIP', glyph: '芯', tier: 'rare', maxStacks: 2,
    desc: 'AI 托管电量上限 +20%/层，紧急规避扣电 -25%/层（最低 1.5s）',
  },
  {
    id: 'bomb_overload', name: '炸弹超载', en: 'BOMB OVERLOAD', glyph: '炸', tier: 'common', maxStacks: 3,
    desc: '炸弹威力 +35%，每幕开局自动 +40% 充能',
  },
  {
    id: 'gold_collector', name: '黄金收藏家', en: 'GOLD HUNTER', glyph: '金', tier: 'common', maxStacks: 3,
    desc: '勋章连击保持 +60%、价值 +25%、磁吸范围 +55%',
  },
  {
    id: 'speed_engine', name: '极速引擎', en: 'AFTERBURNER', glyph: '疾', tier: 'common', maxStacks: 3,
    desc: '移速 +12%，受击 / 破盾无敌缓冲 +0.3s',
  },
  {
    id: 'risk_reward', name: '风险回报', en: 'RISK REWARD', glyph: '险', tier: 'epic', maxStacks: 3,
    desc: '全局得分 +35%，但精英出现率与敌机血量小幅提升',
  },
  {
    id: 'crystal_resonance', name: '水晶共鸣', en: 'CRYSTAL TUNE', glyph: '晶', tier: 'common', maxStacks: 3,
    desc: '火力水晶掉率权重 +50%，满级后觉醒充能 +1',
  },
  {
    id: 'overdrive_ext', name: '超载延展', en: 'OVERDRIVE+', glyph: '载', tier: 'common', maxStacks: 3,
    desc: 'OVERDRIVE 时长 +35%，能量过载威力 +15%',
  },
];

export const PERK_BY_ID: Record<PerkId, PerkDef> = Object.fromEntries(
  PERKS.map((p) => [p.id, p]),
) as Record<PerkId, PerkDef>;

export const PERK_IDS: PerkId[] = PERKS.map((p) => p.id);

/* ================================================================
 * v1.9 EVO 敌军同步进化：每选 1 张强化卡，敌军立即获得对应的反制进化。
 * 卡片 UI 底部以红字「⚠ 敌军同步：…」呈现，让"变强"与"招惹更强敌人"成为博弈。
 * ================================================================ */
export type EvoCategory = 'armor' | 'shield' | 'rush';

export interface PerkEvoSpec {
  /** 进化桶：armor=装甲增厚/T2T3 晋升，shield=精英能量盾/突袭加速，rush=突袭频率/双联精英。 */
  cat: EvoCategory;
  /** 卡片 UI 底部的红色反制说明。 */
  label: string;
}

export const PERK_EVO: Record<PerkId, PerkEvoSpec> = {
  dmg_up: { cat: 'armor', label: '⚠ 敌军同步：装甲增厚 +12%' },
  fire_rate: { cat: 'armor', label: '⚠ 敌军同步：弹体增速微调' },
  heavy_round: { cat: 'armor', label: '⚠ 敌军同步：T2/T3 武器强化概率上升' },
  side_shots: { cat: 'armor', label: '⚠ 敌军同步：装甲增厚 +12%' },
  missile_cd: { cat: 'armor', label: '⚠ 敌军同步：导弹转向收紧' },
  blast_radius: { cat: 'shield', label: '⚠ 敌军同步：精英获得能量护盾强化' },
  chain_arc: { cat: 'shield', label: '⚠ 敌军同步：精英能量护盾 & 更快突袭速度' },
  crit_chip: { cat: 'shield', label: '⚠ 敌军同步：精英获得能量护盾强化' },
  graze_field: { cat: 'rush', label: '⚠ 敌军同步：扫射与追踪角度收紧' },
  auto_shield: { cat: 'shield', label: '⚠ 敌军同步：解锁破盾重弹' },
  support_cmd: { cat: 'rush', label: '⚠ 敌军同步：激光发射器频率提升' },
  tactical_chip: { cat: 'rush', label: '⚠ 敌军同步：突袭部队频率增加' },
  bomb_overload: { cat: 'rush', label: '⚠ 敌军同步：突袭部队频率增加' },
  gold_collector: { cat: 'rush', label: '⚠ 敌军同步：更大概率刷出双联精英' },
  speed_engine: { cat: 'rush', label: '⚠ 敌军同步：突袭战机速度提升' },
  risk_reward: { cat: 'rush', label: '⚠ 敌军同步：突袭频率增加 + 双联精英' },
  crystal_resonance: { cat: 'armor', label: '⚠ 敌军同步：装甲增厚 +12%' },
  overdrive_ext: { cat: 'armor', label: '⚠ 敌军同步：弹体增速微调' },
};

/** Weapon awakening tiers beyond Lv.6 (MK-I → MK-II → MK-III). */
export const AWAKEN_NEED = [2, 3, 4] as const;
export const AWAKEN_MAX_TIER = 3;
export const AWAKEN_LABEL = ['', 'MK-I', 'MK-II', 'MK-III'] as const;
export const AWAKEN_COLOR = 0xffd76a;
