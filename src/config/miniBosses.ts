/**
 * Per-stage Mini-Boss identity — 独立 Boss 军火库.
 *
 * Every act-ending Mini-Boss owns a BESPOKE procedural hull + matching
 * destructible turret art (drawn in core/BossArt.ts, never reusing the
 * final-boss `boss_*` textures), its own destructible-turret offsets,
 * muzzle anchors, energy-core anchor, a themed death colour and a
 * distinct weapon set built from the Boss weapon library:
 *
 *   aimedFan / ringGap / spiralBurst   (classic, def-tuned)
 *   sweepLaser    扫射激光   — warning line then slow ±25~40° sweep
 *   clusterSplit  子母分裂弹 — shell bursts into 6 starlets mid-screen
 *   sineRibbon    正弦波纹光带 — snake-shaped energy orb stream
 *   homingSalvo   延迟锁定导弹群 — flung wide, blink-red, then slow homing
 *   bladeVolley   回旋能量飞刃 — boomerang blades with coloured trails
 *   lanceVolley   冰锥/长枪齐射 — fast aligned lances with trails
 *
 * Trajectory bases below are multiplied live by the AI Director
 * (`aiDirector.artillery`), which folds in liveSkill, flow phase,
 * difficulty and the player's per-act 降压/维持/加压 stance.
 */

export type MiniBossAttack =
  | 'aimedFan'
  | 'ringGap'
  | 'spiralBurst'
  | 'sweepLaser'
  | 'clusterSplit'
  | 'sineRibbon'
  | 'homingSalvo'
  | 'bladeVolley'
  | 'lanceVolley';

export interface MiniBossDef {
  /** Stable profile key (AIDirector telemetry / QA). */
  key: string;
  name: string;
  title: string;
  /** Bullet / UI accent. */
  accent: number;
  /** Themed explosion palette on death (chain sub-explosions). */
  deathColor: number;
  /** Bespoke hull texture (180x150, centre-anchored, scale 1). */
  texture: string;
  /** Bespoke destructible turret texture (46x46, muzzle tip +14px below centre). */
  turretTexture: string;
  /** Physics circle radius for the hull body. */
  radius: number;
  /** Destructible turret offsets relative to hull centre. */
  partOffsets: [number, number][];
  /** Live muzzle anchors relative to hull centre (turret barrel tips). */
  muzzleOffsets: [number, number][];
  /** Energy-core / primary emission anchor relative to hull centre. */
  coreOffset: [number, number];
  /** Weapon rotation for phase 0 (healthy). */
  attacksPhase1: MiniBossAttack[];
  /** Weapon rotation for phase 1 (enraged <50% HP). */
  attacksPhase2: MiniBossAttack[];
  /** Trajectory bases — AI Director artillery multipliers scale these live. */
  params: MiniBossParams;
}

export interface MiniBossParams {
  /** Sine ribbon lateral amplitude (px) at 1× AI multiplier. */
  sineAmp: number;
  /** Sine ribbon lateral frequency (rad/s) at 1×. */
  sineFreq: number;
  /** Sweeping beam half-arc amplitude (deg) — always 25..40 so gaps stay survivable. */
  sweepAmpDeg: number;
  /** Sweeping beam angular speed (deg/s) at 1×. */
  sweepSpeedDeg: number;
  /** Distance the cluster shell travels before splitting (px). */
  clusterSplitDist: number;
  /** Delayed-homing missile turn rate base (rad/s, hard-capped by ENEMY_MISSILE_MAX_TURN). */
  homingTurn: number;
  /** Homing missile delay before tracking (ms). */
  homingDelayMs: number;
}

const BASE_PARAMS: MiniBossParams = {
  sineAmp: 46,
  sineFreq: 5.2,
  sweepAmpDeg: 32,
  sweepSpeedDeg: 58,
  clusterSplitDist: 330,
  homingTurn: 0.62,
  homingDelayMs: 500,
};

function params(partial: Partial<MiniBossParams> = {}): MiniBossParams {
  return { ...BASE_PARAMS, ...partial };
}

export const MINI_BOSS_BY_STAGE: Record<string, MiniBossDef> = {
  stage1_desert: {
    key: 'mini_drillbastion',
    name: '双钻沙地挖掘堡垒',
    title: 'DUNE DRILL BASTION',
    accent: 0xffb347,
    deathColor: 0xffb347,
    texture: 'mb_drillbastion',
    turretTexture: 'mbt_drillbastion',
    radius: 52,
    partOffsets: [[-52, 10], [52, 10]],
    muzzleOffsets: [[-52, 24], [52, 24]],
    coreOffset: [0, -5],
    attacksPhase1: ['clusterSplit', 'aimedFan', 'sweepLaser'],
    attacksPhase2: ['sweepLaser', 'clusterSplit', 'ringGap', 'homingSalvo'],
    params: params({ clusterSplitDist: 300, sweepSpeedDeg: 54 }),
  },
  stage2_jungle: {
    key: 'mini_totemaltar',
    name: '藤甲悬浮祭坛塔',
    title: 'VINE ALTAR TOWER',
    accent: 0x5cffb0,
    deathColor: 0x5cffb0,
    texture: 'mb_totemaltar',
    turretTexture: 'mbt_totemaltar',
    radius: 50,
    partOffsets: [[-52, 10], [52, 10]],
    muzzleOffsets: [[-52, 24], [52, 24]],
    coreOffset: [0, -11],
    attacksPhase1: ['sineRibbon', 'ringGap', 'bladeVolley'],
    attacksPhase2: ['sineRibbon', 'bladeVolley', 'aimedFan', 'clusterSplit'],
    params: params({ sineAmp: 52, sineFreq: 5.6 }),
  },
  stage3_base: {
    key: 'mini_railbattery',
    name: '轨道装甲导弹列炮台',
    title: 'ORBITAL RAIL BATTERY',
    accent: 0xff9a3c,
    deathColor: 0xff9a3c,
    texture: 'mb_railbattery',
    turretTexture: 'mbt_railbattery',
    radius: 52,
    partOffsets: [[-52, 10], [52, 10]],
    muzzleOffsets: [[-52, 24], [52, 24]],
    coreOffset: [0, -13],
    attacksPhase1: ['homingSalvo', 'aimedFan', 'lanceVolley'],
    attacksPhase2: ['homingSalvo', 'lanceVolley', 'ringGap', 'sweepLaser'],
    params: params({ homingDelayMs: 560, homingTurn: 0.58 }),
  },
  stage4_ocean: {
    key: 'mini_catamaran',
    name: '双体电磁驱逐堡',
    title: 'CATAMARAN RAIL FORT',
    accent: 0x6fe0ff,
    deathColor: 0x6fe0ff,
    texture: 'mb_catamaran',
    turretTexture: 'mbt_catamaran',
    radius: 52,
    partOffsets: [[-52, 10], [52, 10]],
    muzzleOffsets: [[-52, 24], [52, 24]],
    coreOffset: [0, -9],
    attacksPhase1: ['sweepLaser', 'sineRibbon', 'ringGap'],
    attacksPhase2: ['sweepLaser', 'sineRibbon', 'clusterSplit', 'aimedFan'],
    params: params({ sweepAmpDeg: 36, sweepSpeedDeg: 50, sineAmp: 50 }),
  },
  stage5_arctic: {
    key: 'mini_prismhive',
    name: '极光棱镜无人机母巢',
    title: 'AURORA PRISM HIVE',
    accent: 0x9fe8ff,
    deathColor: 0x9fe8ff,
    texture: 'mb_prismhive',
    turretTexture: 'mbt_prismhive',
    radius: 52,
    partOffsets: [[-52, 10], [52, 10]],
    muzzleOffsets: [[-52, 24], [52, 24]],
    coreOffset: [0, 5],
    attacksPhase1: ['lanceVolley', 'clusterSplit', 'ringGap'],
    attacksPhase2: ['lanceVolley', 'clusterSplit', 'sweepLaser', 'sineRibbon'],
    params: params({ clusterSplitDist: 350 }),
  },
  stage6_volcano: {
    key: 'mini_caster',
    name: '钢水双臂铸造机',
    title: 'MOLTEN TWIN CASTER',
    accent: 0xff7a2a,
    deathColor: 0xff5a1f,
    texture: 'mb_caster',
    turretTexture: 'mbt_caster',
    radius: 52,
    partOffsets: [[-52, 10], [52, 10]],
    muzzleOffsets: [[-52, 24], [52, 24]],
    coreOffset: [0, 1],
    attacksPhase1: ['clusterSplit', 'sweepLaser', 'homingSalvo'],
    attacksPhase2: ['clusterSplit', 'sweepLaser', 'spiralBurst', 'lanceVolley'],
    params: params({ clusterSplitDist: 320, sweepSpeedDeg: 62 }),
  },
  stage7_city: {
    key: 'mini_cyberinterceptor',
    name: '赛博霓虹重装截击艇',
    title: 'CYBER INTERCEPTOR',
    accent: 0xc4b5fd,
    deathColor: 0xc4b5fd,
    texture: 'mb_cyberinterceptor',
    turretTexture: 'mbt_cyberinterceptor',
    radius: 50,
    partOffsets: [[-52, 10], [52, 10]],
    muzzleOffsets: [[-52, 24], [52, 24]],
    coreOffset: [0, 5],
    attacksPhase1: ['bladeVolley', 'sineRibbon', 'aimedFan'],
    attacksPhase2: ['bladeVolley', 'sineRibbon', 'homingSalvo', 'ringGap'],
    params: params({ sineFreq: 5.8, homingDelayMs: 440 }),
  },
  stage8_space: {
    key: 'mini_triwarp',
    name: '折跃三翼空间拦截者',
    title: 'TRI-WARP INTERCEPTOR',
    accent: 0x5cff9d,
    deathColor: 0x5cff9d,
    texture: 'mb_triwarp',
    turretTexture: 'mbt_triwarp',
    radius: 50,
    partOffsets: [[-52, 10], [52, 10]],
    muzzleOffsets: [[-52, 24], [52, 24]],
    coreOffset: [0, 5],
    attacksPhase1: ['homingSalvo', 'sineRibbon', 'clusterSplit'],
    attacksPhase2: ['homingSalvo', 'sineRibbon', 'clusterSplit', 'bladeVolley'],
    params: params({ sineAmp: 54, homingTurn: 0.66 }),
  },
  stageEX_sky: {
    key: 'mini_goldwarden',
    name: '黄金六棱卫士',
    title: 'GOLDEN HEX WARDEN',
    accent: 0xffd76a,
    deathColor: 0xffd76a,
    texture: 'mb_goldwarden',
    turretTexture: 'mbt_goldwarden',
    radius: 50,
    partOffsets: [[-52, 10], [52, 10]],
    muzzleOffsets: [[-52, 24], [52, 24]],
    coreOffset: [0, 5],
    attacksPhase1: ['sweepLaser', 'bladeVolley', 'ringGap'],
    attacksPhase2: ['sweepLaser', 'bladeVolley', 'lanceVolley', 'spiralBurst'],
    params: params({ sweepAmpDeg: 38, sweepSpeedDeg: 55 }),
  },
};

export const DEFAULT_MINI_BOSS: MiniBossDef = {
  key: 'mini_default',
  name: '精英旗舰',
  title: 'ELITE FLAGSHIP',
  accent: 0xffc857,
  deathColor: 0xffc857,
  texture: 'mb_drillbastion',
  turretTexture: 'mbt_drillbastion',
  radius: 50,
  partOffsets: [[-52, 10], [52, 10]],
  muzzleOffsets: [[-52, 24], [52, 24]],
  coreOffset: [0, -5],
  attacksPhase1: ['aimedFan', 'ringGap', 'sineRibbon'],
  attacksPhase2: ['aimedFan', 'clusterSplit', 'ringGap', 'sweepLaser'],
  params: params(),
};

export function getMiniBossDef(stageId: string): MiniBossDef {
  return MINI_BOSS_BY_STAGE[stageId] ?? DEFAULT_MINI_BOSS;
}

/** All defined mini-boss profile keys (QA: texture keys stay disjoint from boss_*). */
export const MINI_BOSS_DEFS: MiniBossDef[] = [
  ...Object.values(MINI_BOSS_BY_STAGE),
  DEFAULT_MINI_BOSS,
];
