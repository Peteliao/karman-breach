import type { EnemyKind, EnemyStats } from './stages/types';
import { DEPTH } from '../constants';

export type { EnemyKind, EnemyStats, EnemySpawnOptions } from './stages/types';

export const ENEMY_STATS: Record<EnemyKind, EnemyStats> = {
  scout: { name: '侦察机', texture: 'e_scout', hp: 3, score: 100, radius: 15, air: true, shadow: true, groundScroll: 0 },
  interceptor: { name: '截击机', texture: 'e_interceptor', hp: 4, score: 140, radius: 16, air: true, shadow: true, groundScroll: 0 },
  bomber: { name: '轰炸机', texture: 'e_bomber', hp: 14, score: 320, radius: 24, air: true, shadow: true, groundScroll: 0 },
  gunship: { name: '武装炮艇', texture: 'e_gunship', hp: 30, score: 650, radius: 28, air: true, shadow: true, groundScroll: 0 },
  drone: { name: '无人机', texture: 'e_drone', hp: 2, score: 60, radius: 10, air: true, shadow: true, groundScroll: 0 },
  transport: { name: '丛林运输机', texture: 'e_transport', hp: 26, score: 700, radius: 30, air: true, shadow: true, groundScroll: 0 },
  stealth: { name: '隐身机', texture: 'e_stealth', hp: 5, score: 220, radius: 17, air: true, shadow: true, groundScroll: 0 },
  tank: { name: '主战坦克', texture: 'e_tank', hp: 10, score: 260, radius: 21, air: false, groundScroll: 1.12 },
  turret: { name: '防空炮塔', texture: 'e_turret', hp: 8, score: 220, radius: 18, air: false, groundScroll: 0.95 },
  oilTank: { name: '燃油罐车', texture: 'e_oilTank', hp: 3, score: 150, radius: 17, air: false, explosive: true, groundScroll: 1 },
  commTower: { name: '加密通信塔', texture: 'e_commTower', hp: 14, score: 1000, radius: 23, air: false, groundScroll: 0.72 },
  energyTower: { name: '能量炮塔', texture: 'e_energyTower', hp: 22, score: 800, radius: 20, air: false, groundScroll: 0.62 },
  runwayPlane: { name: '跑道战机', texture: 'e_runwayPlane', hp: 6, score: 240, radius: 17, air: true, shadow: true, groundScroll: 0 },
  trainCar: { name: '装甲列车', texture: 'e_trainCar', hp: 18, score: 400, radius: 26, air: false, groundScroll: 0.45 },
  submarine: { name: '潜艇', texture: 'e_submarine', hp: 16, score: 520, radius: 24, air: false, groundScroll: 0.55 },
  destroyer: { name: '导弹驱逐舰', texture: 'e_destroyer', hp: 55, score: 1500, radius: 34, air: false, groundScroll: 0.85 },
  meteor: { name: '陨石', texture: 'e_meteor', hp: 18, score: 250, radius: 24, air: true, shadow: false, groundScroll: 0 },
  hiddenTurret: { name: '石像炮台', texture: 'e_hiddenTurret', hp: 10, score: 300, radius: 18, air: false, groundScroll: 0.95 },
  valve: { name: '液氮冷却阀', texture: 'e_valve', hp: 8, score: 300, radius: 17, air: false, groundScroll: 0.85 },
  seeker: { name: '折跃无人机', texture: 'e_seeker', hp: 10, score: 420, radius: 15, air: true, shadow: false, groundScroll: 0 },
  gravityNode: { name: '引力节点', texture: 'e_gravityNode', hp: 28, score: 800, radius: 26, air: false, groundScroll: 0, depth: DEPTH.ENEMY_AIR },
  // ---- V2 AI-Director ecological ground arms + blitz squad ----
  fortress: { name: '地面堡垒', texture: 'e_fortress', hp: 110, score: 1600, radius: 34, air: false, groundScroll: 0.62 },
  missileTruck: { name: '导弹车', texture: 'e_missileTruck', hp: 26, score: 480, radius: 22, air: false, groundScroll: 0.92 },
  laserEmitter: { name: '激光发射器', texture: 'e_laserEmitter', hp: 30, score: 700, radius: 20, air: false, groundScroll: 0.55 },
  blitz: { name: '掠翼突袭机', texture: 'e_blitz', hp: 9, score: 450, radius: 16, air: true, shadow: true, groundScroll: 0 },
};

export const ENEMY_KINDS = Object.keys(ENEMY_STATS) as EnemyKind[];
