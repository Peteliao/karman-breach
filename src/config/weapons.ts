import { WEAPON_COLORS } from '../constants';

export type WeaponType = 'red' | 'blue' | 'purple';

export interface BeamSpec {
  dx: number;
  damage: number;
  pierce: number;
  frame: string;
  radius: number;
  scaleX?: number;
  scaleY?: number;
}

export interface WeaponLevelSpec {
  damage: number;
  count: number;
  beams?: BeamSpec[];
  spread?: number;
  speed?: number;
  radius?: number;
  turnRate?: number;
  frame?: string;
}

export interface WeaponConfig {
  type: WeaponType;
  name: string;
  en: string;
  tagline: string;
  color: number;
  css: string;
  dark: number;
  interval: number;
  levels: WeaponLevelSpec[];
}

export const MAX_WEAPON_LEVEL = 6;

export const WEAPONS: Record<WeaponType, WeaponConfig> = {
  red: {
    type: 'red',
    name: '烈焰散弹',
    en: 'VULCAN',
    tagline: '覆盖广 · 清群利器',
    color: WEAPON_COLORS.red.hex,
    css: WEAPON_COLORS.red.css,
    dark: WEAPON_COLORS.red.dark,
    interval: 104,
    levels: [
      { damage: 1.6, count: 1, spread: 0, speed: 980, radius: 5, frame: 'pb_red' },
      { damage: 1.45, count: 2, spread: 6, speed: 1000, radius: 5, frame: 'pb_red' },
      { damage: 1.4, count: 3, spread: 11, speed: 1000, radius: 5, frame: 'pb_red' },
      { damage: 1.35, count: 4, spread: 15, speed: 1020, radius: 5, frame: 'pb_red' },
      { damage: 1.3, count: 5, spread: 19, speed: 1020, radius: 5, frame: 'pb_red' },
      { damage: 1.28, count: 7, spread: 25, speed: 1040, radius: 5, frame: 'pb_red' },
    ],
  },
  blue: {
    type: 'blue',
    name: '电弧激光',
    en: 'LASER',
    tagline: '直线贯穿 · 破甲首选',
    color: WEAPON_COLORS.blue.hex,
    css: WEAPON_COLORS.blue.css,
    dark: WEAPON_COLORS.blue.dark,
    interval: 146,
    levels: [
      {
        damage: 3.1, count: 1, speed: 1250,
        beams: [{ dx: 0, damage: 3.1, pierce: 2, frame: 'pb_blue', radius: 6, scaleX: 0.85 }],
      },
      {
        damage: 3.7, count: 1, speed: 1250,
        beams: [{ dx: 0, damage: 3.7, pierce: 3, frame: 'pb_blue', radius: 7, scaleX: 1.05, scaleY: 1.15 }],
      },
      {
        damage: 3.4, count: 2, speed: 1250,
        beams: [
          { dx: -13, damage: 3.4, pierce: 3, frame: 'pb_blue', radius: 6 },
          { dx: 13, damage: 3.4, pierce: 3, frame: 'pb_blue', radius: 6 },
        ],
      },
      {
        damage: 3.9, count: 2, speed: 1250,
        beams: [
          { dx: -15, damage: 3.9, pierce: 4, frame: 'pb_blue', radius: 7, scaleX: 1.05, scaleY: 1.15 },
          { dx: 15, damage: 3.9, pierce: 4, frame: 'pb_blue', radius: 7, scaleX: 1.05, scaleY: 1.15 },
        ],
      },
      {
        damage: 3.7, count: 3, speed: 1250,
        beams: [
          { dx: -20, damage: 3.2, pierce: 3, frame: 'pb_blue', radius: 6 },
          { dx: 0, damage: 4.2, pierce: 5, frame: 'pb_blue', radius: 7, scaleX: 1.1, scaleY: 1.2 },
          { dx: 20, damage: 3.2, pierce: 3, frame: 'pb_blue', radius: 6 },
        ],
      },
      {
        damage: 4.2, count: 3, speed: 1250,
        beams: [
          { dx: -22, damage: 3.6, pierce: 4, frame: 'pb_blue', radius: 6, scaleX: 0.95, scaleY: 1.1 },
          { dx: 0, damage: 5.2, pierce: 6, frame: 'pb_blue_h', radius: 9, scaleX: 1.05, scaleY: 1.15 },
          { dx: 22, damage: 3.6, pierce: 4, frame: 'pb_blue', radius: 6, scaleX: 0.95, scaleY: 1.1 },
        ],
      },
    ],
  },
  purple: {
    type: 'purple',
    name: '紫电追踪',
    en: 'PLASMA',
    tagline: '弯曲索敌 · 容错拉满',
    color: WEAPON_COLORS.purple.hex,
    css: WEAPON_COLORS.purple.css,
    dark: WEAPON_COLORS.purple.dark,
    interval: 128,
    levels: [
      { damage: 2.25, count: 1, speed: 640, radius: 8, turnRate: 5.6, frame: 'pb_purple' },
      { damage: 2.1, count: 2, speed: 650, radius: 8, turnRate: 5.8, frame: 'pb_purple' },
      { damage: 2.55, count: 2, speed: 670, radius: 8, turnRate: 6.0, frame: 'pb_purple' },
      { damage: 2.35, count: 3, speed: 680, radius: 8, turnRate: 6.2, frame: 'pb_purple' },
      { damage: 2.85, count: 3, speed: 700, radius: 9, turnRate: 6.4, frame: 'pb_purple' },
      { damage: 2.9, count: 4, speed: 720, radius: 9, turnRate: 6.8, frame: 'pb_purple' },
    ],
  },
};

export const WEAPON_ORDER: WeaponType[] = ['red', 'blue', 'purple'];

export const CRYSTAL_CYCLE_MS = 2500;
