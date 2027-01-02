import type Phaser from 'phaser';
import { DEPTH } from '../../constants';

export type EnemyKind =
  | 'scout'
  | 'interceptor'
  | 'bomber'
  | 'gunship'
  | 'drone'
  | 'transport'
  | 'stealth'
  | 'tank'
  | 'turret'
  | 'oilTank'
  | 'commTower'
  | 'energyTower'
  | 'runwayPlane'
  | 'trainCar'
  | 'submarine'
  | 'destroyer'
  | 'meteor'
  | 'hiddenTurret'
  | 'valve'
  | 'seeker'
  | 'gravityNode'
  | 'fortress'
  | 'missileTruck'
  | 'laserEmitter'
  | 'blitz';

export interface EnemyStats {
  name: string;
  texture: string;
  hp: number;
  score: number;
  radius: number;
  /** Whether the enemy flies: gets a shadow and may collide with the player. */
  air: boolean;
  shadow?: boolean;
  explosive?: boolean;
  groundScroll: number;
  depth?: number;
}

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

export interface EnemySpawnOptions {
  y?: number;
  hpScale?: number;
  speedX?: number;
  speedY?: number;
  driftX?: number;
  amplitude?: number;
  frequency?: number;
  targetY?: number;
  hoverTime?: number;
  direction?: 1 | -1;
  fromIce?: boolean;
  disguised?: boolean;
  trainIndex?: number;
  runwayX?: number;
  scoreScale?: number;
  silentExpire?: boolean;
  seed?: number;
  /** V2: forces a specific multiply tint (per-stage ground-arm camo / blitz livery). */
  tintOverride?: number;
  /** V2 blitz squad: entry side (−1 = from left, 1 = from right, 0 = from top). */
  blitzDir?: -1 | 0 | 1;
  /** V2 blitz squad: horizontal crossing speed (1.45~1.75× of the 215 px/s base). */
  blitzSpeed?: number;
  /** V2 blitz squad: squad leader flag (tier ≥ T2 + amber shield). */
  blitzLeader?: boolean;
}

export interface BossPhaseConfig {
  name: string;
  attacks: string[];
  attackInterval: number;
  moveSpeed?: number;
  moveRange?: number;
}

export interface BossConfig {
  key: string;
  name: string;
  title: string;
  texture: string;
  hp: number;
  radius: number;
  phases: BossPhaseConfig[];
  /** Accent color used for bullets and UI. */
  accent: number;
  partOffsets?: [number, number][];
  /** Muzzle positions relative to the Boss center (texture center), ordered left→right. */
  muzzleOffsets?: [number, number][];
  /** Core / primary emission offset relative to the Boss center. */
  coreOffset?: [number, number];
  /** Unique themed explosion palette on death (falls back to `accent`). */
  deathColor?: number;
  /** 扫射激光 sweep half-arc in degrees (clamped 25..40 for guaranteed gaps). */
  sweepAmpDeg?: number;
  cinematicDeath?: boolean;
  /** 专属关卡环境联动标记（新 6 关机制 / Boss 特殊演出）。 */
  gimmick?: 'autumn' | 'abyss' | 'crystal' | 'biomech' | 'horizon' | 'matrix';
}

export type ClearTransition =
  | 'sand'
  | 'canopy'
  | 'sea'
  | 'snow'
  | 'lava'
  | 'neon'
  | 'orbit'
  | 'cloud'
  | 'none';

export interface StageWave {
  at: number;
  kind: EnemyKind;
  count?: number;
  x?: number;
  y?: number;
  spread?: number;
  formation?: 'line' | 'column' | 'diagL' | 'diagR' | 'sides' | 'scatter' | 'row';
  interval?: number;
  opts?: EnemySpawnOptions;
  /** Chance for a crystal drop override. */
  drop?: 'crystal' | 'bomb' | 'none';
  tag?: string;
  /** Do not spawn when extra density modifier is active. */
  noDensity?: boolean;
}

export type EnvironmentEventType =
  | 'lavaVent'
  | 'iceCrack'
  | 'energyRing'
  | 'medalRain'
  | 'meteorShower';

export interface StageEnvironmentEvent {
  at: number;
  type: EnvironmentEventType;
  x?: number;
  count?: number;
}

export interface StageFxLayer {
  key: string;
  scrollMultiplier: number;
  depth: number;
  alpha?: number;
  blendMode?: Phaser.BlendModes;
  motion?: 'pulse' | 'breathe' | 'drift';
  driftX?: number;
}

/** L1..L4 map depth roles; L5 is WeatherSystem + EnvironmentDirector. */
export type MapLayerRole = 'L1_FAR' | 'L2_MID' | 'L3_GROUND' | 'L4_FORE';

/** Purely decorative, non-colliding stage event (never touches bullet patterns). */
export type MapVisualEventType =
  // Desert (L1样板)
  | 'sandWall' | 'heatHaze' | 'debrisSweep' | 'dustDevil'
  // Jungle / Military base
  | 'canopySweep' | 'waterfallMist' | 'radarSweep' | 'distantDetonation'
  // Ocean / Arctic
  | 'waveSurge' | 'seaLightning' | 'iceFracture' | 'whiteoutGust'
  // Volcano / Neon city
  | 'lavaPlume' | 'emberSurge' | 'holoFlicker' | 'droneFlyby'
  // Orbit & deep space / Sky sanctuary
  | 'meteorFlyby' | 'nebulaPulse' | 'energyRingBoot' | 'goldCloudSwell'
  // New 6 stages (v3.0)
  | 'mapleGust' | 'lanternGlow' | 'sonarPulse' | 'prismShimmer' | 'sporeDrift' | 'tidalPull' | 'dataStream';

export interface MapVisualEvent {
  /** Stage elapsed time (ms) at which the ambient event fires. */
  atMs: number;
  type: MapVisualEventType;
  durationMs?: number;
  x?: number;
}

export interface StageThemeConfig {
  id: string;
  name: string;
  subtitle: string;
  stageNumber: string;
  bgmKey: string;
  baseScrollSpeed: number;
  enemyBulletPalette: {
    normal: string;
    heavy: string;
    outlineDark?: boolean;
  };
  layers: {
    key: string;
    scrollMultiplier: number;
    alpha?: number;
    driftX?: number;
    depth: number;
    blendMode?: Phaser.BlendModes;
    /** Explicit 5-layer map role; legacy layers without it keep normal lit behaviour. */
    role?: MapLayerRole;
  }[];
  /** Non-gameplay ambient map events driven by scroll distance. */
  mapEvents?: MapVisualEvent[];
  /** Additive animated atmosphere layers (bridge bounce, beacons, aurora, nebula). */
  fxLayers?: StageFxLayer[];
  /** Per-stage multiply tint applied to normal air enemies so they blend into the theatre. */
  enemyTint?: number;
  /** Lightweight additive accent worn by air enemies/Boss: frost, energy strip or red lamp. */
  enemyAccent?: 'frost' | 'energy' | 'lamp' | 'glow';
  weather?: {
    type: 'sandstorm' | 'rain' | 'lightning' | 'blizzard' | 'embers' | 'stars' | 'mist' | 'clouds' | 'searchlights' | 'none';
    intervalMs?: number;
  };
  skyTint?: { from: number; to: number };
  /** Optional single oversized horizon image (never tiled) anchored below the screen. */
  earth?: {
    key: string;
    x: number;
    y: number;
    depth: number;
    alpha?: number;
    driftY?: number;
    swayX?: number;
    swayY?: number;
  };
  bossKey: string;
  secretExit?: {
    triggerEntityId: string;
    targetStageId: string;
  };
}

export interface StageConfig {
  theme: StageThemeConfig;
  length: number;
  waves: StageWave[];
  environment: StageEnvironmentEvent[];
  boss: BossConfig;
  clearTransition: ClearTransition;
  tip: string;
  mechanics: string[];
}
