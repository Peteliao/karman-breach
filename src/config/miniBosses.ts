/** Per-stage Mini-Boss identity (reuses the stage boss texture at a smaller scale; zero new art). */
export interface MiniBossDef {
  name: string;
  title: string;
  accent: number;
  /** Multiply tint applied to the hull so it reads apart from the final boss. */
  tint: number;
}

export const MINI_BOSS_BY_STAGE: Record<string, MiniBossDef> = {
  stage1_desert: { name: '沙暴掠夺旗舰', title: 'SAND RAIDER FLAGSHIP', accent: 0xffb347, tint: 0xffe0b0 },
  stage2_jungle: { name: '遗迹石像守卫', title: 'RUIN STONE WARDEN', accent: 0x5cffb0, tint: 0xc8ffe0 },
  stage3_base: { name: '铁幕突击炮舰', title: 'IRONCLAD GUNBOAT', accent: 0xff9a3c, tint: 0xffd0a0 },
  stage4_ocean: { name: '雷暴驱逐领舰', title: 'STORM DESTROYER LEAD', accent: 0x6fe0ff, tint: 0xc0e8ff },
  stage5_arctic: { name: '极地破冰猎舰', title: 'POLAR ICE HUNTER', accent: 0x9fe8ff, tint: 0xd8f4ff },
  stage6_volcano: { name: '熔核钻探平台', title: 'MAGMA DRILL RIG', accent: 0xff7a2a, tint: 0xffc8a0 },
  stage7_city: { name: '霓虹环轨猎手', title: 'NEON ORBIT HUNTER', accent: 0xc4b5fd, tint: 0xe0d0ff },
  stage8_space: { name: '深空截击母艇', title: 'DEEP SPACE INTERCEPTOR', accent: 0x5cff9d, tint: 0xd0ffe0 },
  stageEX_sky: { name: '圣殿炽翼卫队', title: 'SERAPH VANGUARD', accent: 0xffd76a, tint: 0xfff0c0 },
};

export const DEFAULT_MINI_BOSS: MiniBossDef = {
  name: '精英旗舰', title: 'ELITE FLAGSHIP', accent: 0xffc857, tint: 0xffe0b0,
};

export function getMiniBossDef(stageId: string): MiniBossDef {
  return MINI_BOSS_BY_STAGE[stageId] ?? DEFAULT_MINI_BOSS;
}
