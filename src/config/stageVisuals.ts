/**
 * v3.1 十五关统一视觉身份配置表（数据驱动，零 per-frame 分配）。
 *
 * 每一关拥有独立的 StageVisualIdentity：
 *  - playerLivery     主角机专属涂装（色带掩膜 / 座舱高光 / 双翼发光边 / 引擎尾焰）
 *  - enemyStyle       敌方生态叠加部件与材质色（非整机 setTint 了事）
 *  - weaponVfx        枪口焰 / 弹道尾迹 / 命中火花 / 爆炸核心 / 碎屑粒子
 *  - ambientExhaust   高速飞行的环境尾流微效
 *  - themeColor       炸弹 / 支援 / 终结技的主题染色
 */

export type LiveryPattern =
  | 'camo' | 'scales' | 'goldvein' | 'stripe' | 'hex' | 'ring'
  | 'prism' | 'crack' | 'circuit' | 'scan';

export type EnemyOverlayKind =
  | 'eave' | 'lamp' | 'rivet' | 'sonar' | 'facet' | 'tendril' | 'scan' | 'spore';

export type MuzzleFlavor = 'cone' | 'cross' | 'ring' | 'prism' | 'burst' | 'glyph';

export type SparkShape = 'spark' | 'petal' | 'bubble' | 'crystal' | 'ice' | 'ember' | 'spore' | 'glyph' | 'feather';

export type DebrisKind =
  | 'rock' | 'leaf' | 'bubble' | 'ice' | 'slag' | 'crystal' | 'spore' | 'stardust' | 'glyph' | 'feather';

export type ExhaustFlavor =
  | 'sand' | 'mist' | 'maple' | 'smoke' | 'spray' | 'bubble'
  | 'frost' | 'shard' | 'ember' | 'feather' | 'neon' | 'star' | 'spore' | 'tide' | 'glyph';

export interface StageVisualIdentity {
  stageId: string;
  /** 中文视觉主题名（QA / 配置总表用） */
  label: string;
  playerLivery: {
    primary: number;
    secondary: number;
    canopy: number;
    wingEdge: number;
    engine: number;
    engineCore: number;
    pattern: LiveryPattern;
    patternAlpha: number;
  };
  enemyStyle: {
    /** 敌机材质主色（乘算 tint，仍保持轮廓可辨）。 */
    primary: number;
    /** 叠加部件发光色。 */
    accent: number;
    overlay: EnemyOverlayKind;
    /** 矩阵关：偶发 glitch 故障偏移。 */
    glitch: boolean;
  };
  weaponVfx: {
    muzzleShape: MuzzleFlavor;
    muzzleColor: number;
    trailPrimary: number;
    trailSecondary: number;
    sparkColor: number;
    sparkShape: SparkShape;
    explosionCore: number;
    explosionAccent: number;
    debris: DebrisKind;
    debrisTexture: string;
    debrisTints: number[];
  };
  ambientExhaust: {
    flavor: ExhaustFlavor;
    particle: string;
    color: number;
    color2: number;
    /** 每秒喷射概率系数（0 = 关闭）。 */
    rate: number;
    scale: number;
  };
  themeColor: number;
}

const fxS = (n: number, a = 1): number => {
  // helper only used at module init (no per-frame allocation)
  return n;
};

/** 15 关视觉身份（键与 stageId 一一对应）。 */
export const STAGE_VISUALS: Record<string, StageVisualIdentity> = {
  stage1_desert: {
    stageId: 'stage1_desert',
    label: '烈日荒漠 · 沙金战术迷彩',
    playerLivery: { primary: 0xd9b26a, secondary: 0x8a6a3c, canopy: 0x9ff3ff, wingEdge: 0xffd27a, engine: 0xffa64a, engineCore: 0xfff2c8, pattern: 'camo', patternAlpha: 0.55 },
    enemyStyle: { primary: 0xe8c896, accent: 0xffb347, overlay: 'rivet', glitch: false },
    weaponVfx: { muzzleShape: 'cone', muzzleColor: 0xffc857, trailPrimary: 0xffb347, trailSecondary: 0xffe08a, sparkColor: 0xffd76a, sparkShape: 'spark', explosionCore: 0xfff0b8, explosionAccent: 0xff9a3c, debris: 'rock', debrisTexture: 'fx_debris', debrisTints: [0xd9b88a, 0xa8845c, 0x6b523a] },
    ambientExhaust: { flavor: 'sand', particle: 'fx_smoke', color: 0xe8c08a, color2: 0xc89a62, rate: 9, scale: 0.34 },
    themeColor: 0xffb347,
  },
  stage2_jungle: {
    stageId: 'stage2_jungle',
    label: '翡翠雨林 · 翠绿藤纹',
    playerLivery: { primary: 0x3fd08a, secondary: 0x145a3c, canopy: 0x9fffe0, wingEdge: 0x5cffb0, engine: 0x5cffb0, engineCore: 0xeafff4, pattern: 'scales', patternAlpha: 0.5 },
    enemyStyle: { primary: 0xb8e0a8, accent: 0x5cffb0, overlay: 'tendril', glitch: false },
    weaponVfx: { muzzleShape: 'cone', muzzleColor: 0x8dffb0, trailPrimary: 0x6affb0, trailSecondary: 0xd8ffe8, sparkColor: 0x8dff9a, sparkShape: 'spark', explosionCore: 0xd8ffe0, explosionAccent: 0x35ff8a, debris: 'leaf', debrisTexture: 'pt_petal', debrisTints: [0x5cff9a, 0x9dff7a, 0x2fbf6a] },
    ambientExhaust: { flavor: 'mist', particle: 'fx_smoke', color: 0x9fe8c8, color2: 0xd8fff0, rate: 8, scale: 0.3 },
    themeColor: 0x4fe08a,
  },
  stage_autumn: {
    stageId: 'stage_autumn',
    label: '绯红枫城 · 黑漆朱红金纹',
    playerLivery: { primary: 0xc9241f, secondary: 0xffcf6a, canopy: 0xffe9b0, wingEdge: 0xffc857, engine: 0xff7a3c, engineCore: 0xfff2c8, pattern: 'goldvein', patternAlpha: 0.72 },
    enemyStyle: { primary: 0xf0c8b0, accent: 0xffb347, overlay: 'eave', glitch: false },
    weaponVfx: { muzzleShape: 'burst', muzzleColor: 0xffc857, trailPrimary: 0xffb347, trailSecondary: 0xff5a4a, sparkColor: 0xffd76a, sparkShape: 'petal', explosionCore: 0xffe0a8, explosionAccent: 0xd93b2c, debris: 'leaf', debrisTexture: 'pt_petal', debrisTints: [0xe03a2e, 0xff7a3c, 0xffc857] },
    ambientExhaust: { flavor: 'maple', particle: 'pt_petal', color: 0xe03a3a, color2: 0xff9a4a, rate: 7, scale: 0.46 },
    themeColor: 0xff7a3c,
  },
  stage3_base: {
    stageId: 'stage3_base',
    label: '钢铁军事基地 · 军绿钢灰',
    playerLivery: { primary: 0x6a7a52, secondary: 0x2c343c, canopy: 0xa8f0ff, wingEdge: 0xffd24a, engine: 0xffb347, engineCore: 0xfff0d0, pattern: 'stripe', patternAlpha: 0.55 },
    enemyStyle: { primary: 0xb8c0a8, accent: 0xffd24a, overlay: 'rivet', glitch: false },
    weaponVfx: { muzzleShape: 'cross', muzzleColor: 0xffd24a, trailPrimary: 0xffc857, trailSecondary: 0xa8d8ff, sparkColor: 0xffe066, sparkShape: 'spark', explosionCore: 0xfff0c0, explosionAccent: 0xff8a3c, debris: 'slag', debrisTexture: 'fx_debris', debrisTints: [0xc8d0d8, 0x8894a0, 0x4a5560] },
    ambientExhaust: { flavor: 'smoke', particle: 'fx_smoke', color: 0x8a929a, color2: 0x5a626a, rate: 8, scale: 0.28 },
    themeColor: 0xffc857,
  },
  stage4_ocean: {
    stageId: 'stage4_ocean',
    label: '雷暴海峡 · 海蓝钢甲',
    playerLivery: { primary: 0x2a7ac8, secondary: 0x0e2a4a, canopy: 0x9ff0ff, wingEdge: 0x6fe0ff, engine: 0x6fd8ff, engineCore: 0xeaffff, pattern: 'hex', patternAlpha: 0.5 },
    enemyStyle: { primary: 0xa8c8e0, accent: 0x6fe0ff, overlay: 'rivet', glitch: false },
    weaponVfx: { muzzleShape: 'cross', muzzleColor: 0x8fe0ff, trailPrimary: 0x6fd8ff, trailSecondary: 0xd8f4ff, sparkColor: 0x9fe8ff, sparkShape: 'spark', explosionCore: 0xe8fbff, explosionAccent: 0x3fa8ff, debris: 'slag', debrisTexture: 'fx_debris', debrisTints: [0xa8d0e8, 0x6a92b0, 0x2e4a66] },
    ambientExhaust: { flavor: 'spray', particle: 'fx_smoke', color: 0xa8e0f8, color2: 0xffffff, rate: 8, scale: 0.3 },
    themeColor: 0x5fd0ff,
  },
  stage_abyss: {
    stageId: 'stage_abyss',
    label: '荧光深海海沟 · 钛灰青光耐压壳',
    playerLivery: { primary: 0x3a4a5a, secondary: 0x0c1c28, canopy: 0x7af0e0, wingEdge: 0x3dffb0, engine: 0x2fe8c8, engineCore: 0xe8fff8, pattern: 'ring', patternAlpha: 0.6 },
    enemyStyle: { primary: 0x9fd0c8, accent: 0x3dffb0, overlay: 'sonar', glitch: false },
    weaponVfx: { muzzleShape: 'ring', muzzleColor: 0x3dffb0, trailPrimary: 0x2fe8c8, trailSecondary: 0xff6e2a, sparkColor: 0x6ff0e0, sparkShape: 'bubble', explosionCore: 0xd8fff4, explosionAccent: 0x2fe8c8, debris: 'bubble', debrisTexture: 'pt_bubble', debrisTints: [0x9ff0ff, 0x3dffb0, 0xffffff] },
    ambientExhaust: { flavor: 'bubble', particle: 'pt_bubble', color: 0x9ff0ff, color2: 0x3dffb0, rate: 8, scale: 0.42 },
    themeColor: 0x2fe8c8,
  },
  stage5_arctic: {
    stageId: 'stage5_arctic',
    label: '极地冰原裂谷 · 极光银白',
    playerLivery: { primary: 0xe8f4ff, secondary: 0x8fd8ff, canopy: 0xffffff, wingEdge: 0x9fe8ff, engine: 0x7fe8ff, engineCore: 0xffffff, pattern: 'prism', patternAlpha: 0.5 },
    enemyStyle: { primary: 0xd0e8f8, accent: 0xbfefff, overlay: 'facet', glitch: false },
    weaponVfx: { muzzleShape: 'prism', muzzleColor: 0xd8f4ff, trailPrimary: 0xa8e8ff, trailSecondary: 0x6dffd0, sparkColor: 0xd8f8ff, sparkShape: 'ice', explosionCore: 0xffffff, explosionAccent: 0x8fe0ff, debris: 'ice', debrisTexture: 'pt_ice', debrisTints: [0xd8f8ff, 0x9fe8ff, 0xffffff] },
    ambientExhaust: { flavor: 'frost', particle: 'pt_ice', color: 0xe8fbff, color2: 0xa8e8ff, rate: 7, scale: 0.4 },
    themeColor: 0x9fe8ff,
  },
  stage_crystal: {
    stageId: 'stage_crystal',
    label: '棱镜水晶矿洞 · 棱彩虹边',
    playerLivery: { primary: 0x9a7bff, secondary: 0x5fe8ff, canopy: 0xffd6ff, wingEdge: 0xff7ad9, engine: 0xc08cff, engineCore: 0xffffff, pattern: 'prism', patternAlpha: 0.62 },
    enemyStyle: { primary: 0xc8c0f0, accent: 0x5fe8ff, overlay: 'facet', glitch: false },
    weaponVfx: { muzzleShape: 'prism', muzzleColor: 0xb08cff, trailPrimary: 0x9a7bff, trailSecondary: 0x5fe8ff, sparkColor: 0xd8c8ff, sparkShape: 'crystal', explosionCore: 0xffffff, explosionAccent: 0x9a7bff, debris: 'crystal', debrisTexture: 'pt_crystal', debrisTints: [0xbfe8ff, 0xc08cff, 0xff8ae0, 0x9affd8] },
    ambientExhaust: { flavor: 'shard', particle: 'pt_crystal', color: 0xc0a8ff, color2: 0x7fe8ff, rate: 7, scale: 0.4 },
    themeColor: 0x9a7bff,
  },
  stage6_volcano: {
    stageId: 'stage6_volcano',
    label: '熔岩地心工厂 · 焦黑隔热橙边',
    playerLivery: { primary: 0x2a1c18, secondary: 0xff6a1a, canopy: 0xffd27a, wingEdge: 0xff8a2a, engine: 0xff5a1a, engineCore: 0xfff0b0, pattern: 'crack', patternAlpha: 0.78 },
    enemyStyle: { primary: 0xd8b0a0, accent: 0xff6a2a, overlay: 'rivet', glitch: false },
    weaponVfx: { muzzleShape: 'burst', muzzleColor: 0xff8a3c, trailPrimary: 0xff7a2a, trailSecondary: 0xffd24a, sparkColor: 0xffb347, sparkShape: 'ember', explosionCore: 0xfff0b8, explosionAccent: 0xff5a1a, debris: 'slag', debrisTexture: 'pt_ember', debrisTints: [0xff8a3a, 0xffc857, 0x8a3a1a] },
    ambientExhaust: { flavor: 'ember', particle: 'pt_ember', color: 0xff8a3a, color2: 0xffd24a, rate: 9, scale: 0.42 },
    themeColor: 0xff7a2a,
  },
  stageEX_sky: {
    stageId: 'stageEX_sky',
    label: '古代浮空圣殿 · 白金圣辉',
    playerLivery: { primary: 0xffe9a8, secondary: 0xd99a34, canopy: 0xffffff, wingEdge: 0xffd76a, engine: 0xffd76a, engineCore: 0xffffff, pattern: 'goldvein', patternAlpha: 0.62 },
    enemyStyle: { primary: 0xf0e0b8, accent: 0xffd76a, overlay: 'lamp', glitch: false },
    weaponVfx: { muzzleShape: 'ring', muzzleColor: 0xffe9a8, trailPrimary: 0xffd76a, trailSecondary: 0xff8a9a, sparkColor: 0xfff0b0, sparkShape: 'feather', explosionCore: 0xfffbe0, explosionAccent: 0xffc857, debris: 'feather', debrisTexture: 'pt_feather', debrisTints: [0xffe9a8, 0xffd76a, 0xffffff] },
    ambientExhaust: { flavor: 'feather', particle: 'pt_feather', color: 0xffe9a8, color2: 0xffd76a, rate: 6, scale: 0.44 },
    themeColor: 0xffd76a,
  },
  stage7_city: {
    stageId: 'stage7_city',
    label: '霓虹都市 · 赛博紫青',
    playerLivery: { primary: 0xb44dff, secondary: 0x18e0ff, canopy: 0x9ffcff, wingEdge: 0xff4fd8, engine: 0xd07aff, engineCore: 0xffffff, pattern: 'circuit', patternAlpha: 0.66 },
    enemyStyle: { primary: 0xc8b0e8, accent: 0xff4fd8, overlay: 'scan', glitch: false },
    weaponVfx: { muzzleShape: 'ring', muzzleColor: 0xff4fd8, trailPrimary: 0xff4fd8, trailSecondary: 0x5fe8ff, sparkColor: 0xff8ae8, sparkShape: 'spark', explosionCore: 0xffe0ff, explosionAccent: 0xb44dff, debris: 'slag', debrisTexture: 'fx_debris', debrisTints: [0xc8b8ff, 0x8a7ad8, 0x2a2444] },
    ambientExhaust: { flavor: 'neon', particle: 'dot', color: 0xff4fd8, color2: 0x5fe8ff, rate: 9, scale: 0.36 },
    themeColor: 0xff4fd8,
  },
  stage8_space: {
    stageId: 'stage8_space',
    label: '近地轨道 · 深空银蓝',
    playerLivery: { primary: 0x8fb8ff, secondary: 0x2a3a6a, canopy: 0xffffff, wingEdge: 0x9fd8ff, engine: 0x7fb0ff, engineCore: 0xffffff, pattern: 'stripe', patternAlpha: 0.5 },
    enemyStyle: { primary: 0xb8c8e8, accent: 0x9fd8ff, overlay: 'facet', glitch: false },
    weaponVfx: { muzzleShape: 'cross', muzzleColor: 0xa8d0ff, trailPrimary: 0x8fc8ff, trailSecondary: 0xc0a8ff, sparkColor: 0xc8e0ff, sparkShape: 'spark', explosionCore: 0xffffff, explosionAccent: 0x6f9aff, debris: 'stardust', debrisTexture: 'pt_spark', debrisTints: [0xffffff, 0xa8d0ff, 0xc0a8ff] },
    ambientExhaust: { flavor: 'star', particle: 'dot', color: 0xffffff, color2: 0x9fd8ff, rate: 7, scale: 0.3 },
    themeColor: 0x8fb8ff,
  },
  stage_biomech: {
    stageId: 'stage_biomech',
    label: '异星生物机械巢穴 · 暗紫甲壳骨纹',
    playerLivery: { primary: 0x4a2a5a, secondary: 0x9dff4a, canopy: 0xff8ad0, wingEdge: 0x92ff47, engine: 0x7dff6a, engineCore: 0xf0ffe0, pattern: 'scales', patternAlpha: 0.66 },
    enemyStyle: { primary: 0xc8a8d0, accent: 0x92ff47, overlay: 'spore', glitch: false },
    weaponVfx: { muzzleShape: 'burst', muzzleColor: 0x9dff6a, trailPrimary: 0x92ff47, trailSecondary: 0xff6aa8, sparkColor: 0xb8ff8a, sparkShape: 'spore', explosionCore: 0xf0ffe0, explosionAccent: 0x6fdf5a, debris: 'spore', debrisTexture: 'pt_spore', debrisTints: [0xb8ff9a, 0xff8ab0, 0x9dff6a] },
    ambientExhaust: { flavor: 'spore', particle: 'pt_spore', color: 0xb8ff9a, color2: 0xff8ab0, rate: 7, scale: 0.42 },
    themeColor: 0x92ff47,
  },
  stage_horizon: {
    stageId: 'stage_horizon',
    label: '戴森环·黑洞事件视界 · 黑曜金辉',
    playerLivery: { primary: 0x1a1620, secondary: 0xffb347, canopy: 0xffe9a8, wingEdge: 0xffc070, engine: 0xff9a3c, engineCore: 0xfff6d8, pattern: 'ring', patternAlpha: 0.7 },
    enemyStyle: { primary: 0xd8c8a8, accent: 0x4ff3ff, overlay: 'facet', glitch: false },
    weaponVfx: { muzzleShape: 'ring', muzzleColor: 0xffc070, trailPrimary: 0xffb347, trailSecondary: 0x4ff3ff, sparkColor: 0xffd27a, sparkShape: 'ember', explosionCore: 0xfff6d8, explosionAccent: 0xff9a3c, debris: 'stardust', debrisTexture: 'pt_spark', debrisTints: [0xffe0a8, 0x4ff3ff, 0xffffff] },
    ambientExhaust: { flavor: 'tide', particle: 'dot', color: 0x4ff3ff, color2: 0xffb347, rate: 7, scale: 0.32 },
    themeColor: 0x4ff3ff,
  },
  stage_matrix: {
    stageId: 'stage_matrix',
    label: 'AI 导演矩阵空间 · 青黑全息线框',
    playerLivery: { primary: 0x38f0ff, secondary: 0xff3bd4, canopy: 0x9ffcff, wingEdge: 0x5fe8ff, engine: 0xff3bd4, engineCore: 0xffffff, pattern: 'scan', patternAlpha: 0.72 },
    enemyStyle: { primary: 0xc0b0e8, accent: 0xff3bd4, overlay: 'scan', glitch: true },
    weaponVfx: { muzzleShape: 'glyph', muzzleColor: 0x5fe8ff, trailPrimary: 0x5fe8ff, trailSecondary: 0xff3bd4, sparkColor: 0x9ffcff, sparkShape: 'glyph', explosionCore: 0xffffff, explosionAccent: 0xff3bd4, debris: 'glyph', debrisTexture: 'pt_glyph', debrisTints: [0x5fe8ff, 0xff3bd4, 0xffd24a] },
    ambientExhaust: { flavor: 'glyph', particle: 'pt_glyph', color: 0x5fe8ff, color2: 0xff3bd4, rate: 8, scale: 0.4 },
    themeColor: 0xff3bd4,
  },
};

export const STAGE_VISUAL_ORDER: string[] = [
  'stage1_desert', 'stage2_jungle', 'stage_autumn', 'stage3_base', 'stage4_ocean',
  'stage_abyss', 'stage5_arctic', 'stage_crystal', 'stage6_volcano', 'stageEX_sky',
  'stage7_city', 'stage8_space', 'stage_biomech', 'stage_horizon', 'stage_matrix',
];

export function getStageVisual(stageId: string): StageVisualIdentity {
  return STAGE_VISUALS[stageId] ?? STAGE_VISUALS.stage1_desert;
}

/** 将两个 0xRRGGBB 颜色按 t (0..1) 线性混合（模块级纯函数，无分配）。 */
export function mixHex(a: number, b: number, t: number): number {
  const ar = (a >> 16) & 0xff;
  const ag = (a >> 8) & 0xff;
  const ab = a & 0xff;
  const br = (b >> 16) & 0xff;
  const bg = (b >> 8) & 0xff;
  const bb = b & 0xff;
  return (
    (Math.round(ar + (br - ar) * t) << 16) |
    (Math.round(ag + (bg - ag) * t) << 8) |
    Math.round(ab + (bb - ab) * t)
  );
}

// Internal helper kept for tree-shaking friendliness.
void fxS;
