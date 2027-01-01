import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH, clamp } from '../constants';
import { getAtmosphere, type StageAtmosphere } from '../config/stageAtmospheres';
import { quality } from '../core/Quality';
import type { Bullet } from '../entities/Bullet';

/**
 * Pooled dynamic 2D lighting rig (Phaser 4 LightsManager).
 *
 * A fixed pool of reusable `Phaser.GameObjects.Light` objects is created once
 * (12 flagship / 6 balanced / 0 saver). Every frame each slot is assigned a
 * role — player engine, muzzle flash, projectile glow, orbital beam, explosion
 * flashes, boss core pulse, stage feature light — and its position, colour,
 * intensity, radius and **z height** are written in place. No Light objects
 * are created, destroyed or allocated per frame.
 *
 * Only terrain layers, ground/air enemies, the player, bosses and their parts
 * are registered as lit (`setLighting(true)`); UI, bullets, particles and
 * additive FX layers stay unlit so they keep batching and stay razor sharp.
 * Turning lighting off (saver tier / Canvas fallback) clears every lit flag
 * before disabling the manager, because a lit object in a scene with lighting
 * disabled would render black.
 */

export interface Lightable {
  setLighting?: (enable: boolean) => unknown;
  setSelfShadow?: (enabled?: boolean, penumbra?: number, diffuseFlatThreshold?: number) => unknown;
  active?: boolean;
  scene?: unknown;
}

const ROLE_ENGINE = 0;
const ROLE_MUZZLE = 1;
const ROLE_SHOT = 2;
const ROLE_ORBITAL = 3;
const ROLE_EXPLO_A = 4;
const ROLE_EXPLO_B = 5;
const ROLE_BOSS = 6;
const ROLE_FEATURE = 7;
const ROLE_EXPLO_C = 8;
const ROLE_AURA = 9;
const ROLE_BOSS_CHARGE = 10;
const ROLE_BEAM = 11;

// Order = slot order inside the pool. Balanced takes the first 6 roles:
// engine, muzzle, explosion A/B, boss core, stage feature.
const TIER_ROLES: Record<string, number[]> = {
  flagship: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  balanced: [0, 1, 4, 5, 6, 7],
  saver: [],
};

const ROLE_NAMES: Record<number, string> = {
  [ROLE_ENGINE]: 'engine',
  [ROLE_MUZZLE]: 'muzzle',
  [ROLE_SHOT]: 'shot',
  [ROLE_ORBITAL]: 'orbital',
  [ROLE_EXPLO_A]: 'explosionA',
  [ROLE_EXPLO_B]: 'explosionB',
  [ROLE_BOSS]: 'bossCore',
  [ROLE_FEATURE]: 'feature',
  [ROLE_EXPLO_C]: 'explosionC',
  [ROLE_AURA]: 'aura',
  [ROLE_BOSS_CHARGE]: 'bossCharge',
  [ROLE_BEAM]: 'beam',
};

interface Slot {
  role: number;
  light: Phaser.GameObjects.Light | null;
  x: number;
  y: number;
  hex: number;
  r: number;
  g: number;
  b: number;
  intensity: number;
  radius: number;
  z: number;
  visible: boolean;
}

interface FlashSlot {
  life: number;
  maxLife: number;
  x: number;
  y: number;
  r: number;
  g: number;
  b: number;
  hex: number;
  intensity: number;
  radius: number;
  z: number;
}

const FLASH_LIFE = 0.36;

export class LightRig {
  private scene: Phaser.Scene;
  private slots: Slot[] = [];
  private enabled = false;
  private atmosphere: StageAtmosphere = getAtmosphere('stage1_desert');
  private actProgress = 0;
  private ambR = 0.2;
  private ambG = 0.15;
  private ambB = 0.1;
  private ambTargetR = 0.2;
  private ambTargetG = 0.15;
  private ambTargetB = 0.1;
  private ambApplied = -1;
  private lit = new Set<Lightable>();
  private litShadow = new Set<Lightable>();
  private flashes: FlashSlot[] = [this.makeFlash(), this.makeFlash(), this.makeFlash()];
  private muzzleBoost = 0;
  private muzzleColor = 0xffd27a;
  private lightningLife = 0;
  private lightningX = GAME_WIDTH / 2;
  private explosionsTriggered = 0;

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
    this.setAmbientTargets(0);
    this.ambR = this.ambTargetR;
    this.ambG = this.ambTargetG;
    this.ambB = this.ambTargetB;
    this.applyTier();
  }

  private makeFlash(): FlashSlot {
    return { life: 0, maxLife: FLASH_LIFE, x: 0, y: 0, r: 1, g: 0.7, b: 0.4, hex: 0xffb05a, intensity: 0, radius: 200, z: 54 };
  }

  /** True when lighting is currently on (WebGL + tier allows lights). */
  get active(): boolean {
    return this.enabled;
  }

  get lightCount(): number {
    return this.slots.length;
  }

  get litCount(): number {
    return this.lit.size;
  }

  private webgl(): boolean {
    try {
      return this.scene.game.renderer.type === Phaser.WEBGL;
    } catch {
      return false;
    }
  }

  /* ---------------------------------------------------------------- */
  /*  Tier / pool management                                           */
  /* ---------------------------------------------------------------- */

  /** (Re)builds the light pool and lit flags for the current quality tier. */
  applyTier(): void {
    const prof = quality.profile;
    const wantEnabled = prof.lights && this.webgl();
    const roles = wantEnabled ? (TIER_ROLES[prof.tier] ?? []) : [];

    if (!wantEnabled) {
      // Clear flags first: lit objects would go black once lights are off.
      this.unlightAll();
      this.removePool();
      try {
        this.scene.lights.disable();
      } catch {
        /* ignore */
      }
      this.enabled = false;
      return;
    }

    const samePool = this.slots.length === roles.length && this.slots.every((s, i) => s.role === roles[i]);
    if (!samePool) {
      this.removePool();
      const maxLights = this.scene.lights.maxLights > 0 ? this.scene.lights.maxLights : 12;
      const count = Math.min(roles.length, maxLights);
      for (let i = 0; i < count; i++) {
        const role = roles[i];
        const light = this.scene.lights.addLight(0, 0, 200, 0xffffff, 1, roleZ(role));
        light.setVisible(false);
        this.slots.push({
          role, light, x: 0, y: 0, hex: 0xffffff, r: 1, g: 1, b: 1,
          intensity: 0, radius: 200, z: roleZ(role), visible: false,
        });
      }
    }
    try {
      this.scene.lights.enable();
    } catch {
      /* ignore */
    }
    this.enabled = true;
    this.ambApplied = -1;
    this.pushAmbient();
    this.relightAll();
  }

  private removePool(): void {
    for (const s of this.slots) {
      if (s.light) {
        try {
          this.scene.lights.removeLight(s.light);
        } catch {
          /* scene may be shutting down */
        }
      }
      s.light = null;
      s.visible = false;
    }
    this.slots = [];
  }

  private unlightAll(): void {
    for (const obj of this.lit) {
      try {
        obj.setLighting?.(false);
        obj.setSelfShadow?.(false);
      } catch {
        /* destroyed objects are tolerated */
      }
    }
  }

  private relightAll(): void {
    for (const obj of this.lit) {
      try {
        obj.setLighting?.(true);
        if (this.litShadow.has(obj) && quality.profile.selfShadow) obj.setSelfShadow?.(true, 0.5, 1 / 3);
        else obj.setSelfShadow?.(false);
      } catch {
        /* ignore */
      }
    }
  }

  /* ---------------------------------------------------------------- */
  /*  Lit registry (terrain, enemies, player, bosses)                  */
  /* ---------------------------------------------------------------- */

  /**
   * Registers an object for dynamic lighting. Safe to call repeatedly on
   * pooled entities — the flags are re-applied to the current tier.
   */
  attach<T extends Lightable>(obj: T, selfShadow = false): T {
    this.lit.add(obj);
    if (selfShadow) this.litShadow.add(obj);
    else this.litShadow.delete(obj);
    try {
      if (this.enabled) {
        obj.setLighting?.(true);
        if (selfShadow && quality.profile.selfShadow) obj.setSelfShadow?.(true, 0.5, 1 / 3);
        else obj.setSelfShadow?.(false);
      } else {
        obj.setLighting?.(false);
        obj.setSelfShadow?.(false);
      }
    } catch {
      /* ignore */
    }
    return obj;
  }

  /** Forgets an object that is being destroyed for good. */
  detach(obj: object): void {
    this.lit.delete(obj as Lightable);
    this.litShadow.delete(obj as Lightable);
  }

  /* ---------------------------------------------------------------- */
  /*  Stage atmosphere                                                 */
  /* ---------------------------------------------------------------- */

  setStage(stageId: string): void {
    this.atmosphere = getAtmosphere(stageId);
    this.actProgress = 0;
    this.muzzleBoost = 0;
    this.lightningLife = 0;
    for (const f of this.flashes) f.life = 0;
    this.setAmbientTargets(0);
    if (this.enabled) {
      this.ambR = this.ambTargetR;
      this.ambG = this.ambTargetG;
      this.ambB = this.ambTargetB;
      this.ambApplied = -1;
      this.pushAmbient();
    }
  }

  setActProgress(p: number): void {
    this.actProgress = clamp(p, 0, 1);
    this.setAmbientTargets(this.actProgress);
  }

  private setAmbientTargets(p: number): void {
    const a = this.atmosphere;
    const t = p * 0.85;
    const ar = (a.ambient >> 16) & 0xff;
    const ag = (a.ambient >> 8) & 0xff;
    const ab = a.ambient & 0xff;
    const br = (a.ambientLate >> 16) & 0xff;
    const bg = (a.ambientLate >> 8) & 0xff;
    const bb = a.ambientLate & 0xff;
    // Gameplay readability floor: raw stage ambient (0.10~0.23) multiplied
    // dark procedural enemy hulls into the background under flagship lights.
    // Keep the stage's colour temperature but never dim lit objects below ~0.40.
    const readable = (c: number): number => Math.max(0.4, Math.min(1, c * 1.15 + 0.22));
    this.ambTargetR = readable((ar + (br - ar) * t) / 255);
    this.ambTargetG = readable((ag + (bg - ag) * t) / 255);
    this.ambTargetB = readable((ab + (bb - ab) * t) / 255);
  }

  private pushAmbient(): void {
    const r = Math.round(clamp(this.ambR, 0, 1) * 255);
    const g = Math.round(clamp(this.ambG, 0, 1) * 255);
    const b = Math.round(clamp(this.ambB, 0, 1) * 255);
    const hex = (r << 16) | (g << 8) | b;
    if (hex === this.ambApplied) return;
    this.ambApplied = hex;
    try {
      this.scene.lights.setAmbientColor(hex);
    } catch {
      /* ignore */
    }
  }

  /* ---------------------------------------------------------------- */
  /*  Event-style hooks (zero allocation)                              */
  /* ---------------------------------------------------------------- */

  /** Bright, fast-decaying fire light for any explosion. */
  flashExplosion(x: number, y: number, scale: number, accent?: number): void {
    this.explosionsTriggered += 1;
    if (!this.enabled) return;
    const s = clamp(scale, 0.4, 3.4);
    let slot = this.flashes[0];
    let weakest = Infinity;
    for (const f of this.flashes) {
      if (f.life <= 0) {
        slot = f;
        weakest = -1;
        break;
      }
      const power = (f.intensity * f.life) / f.maxLife;
      if (power < weakest) {
        weakest = power;
        slot = f;
      }
    }
    const hex = accent !== undefined && accent !== 0 ? accent : 0xffb060;
    slot.life = FLASH_LIFE;
    slot.maxLife = FLASH_LIFE;
    slot.x = x;
    slot.y = y;
    slot.hex = hex;
    slot.r = ((hex >> 16) & 0xff) / 255;
    slot.g = ((hex >> 8) & 0xff) / 255;
    slot.b = (hex & 0xff) / 255;
    slot.intensity = clamp(2.1 + 0.85 * s, 2.1, 5.2);
    slot.radius = clamp(150 + 74 * s, 170, 430);
    slot.z = 54 + s * 4;
  }

  /** Short cold flash that matches the lightning bolt in storm stages. */
  flashLightning(x: number): void {
    this.lightningX = x;
    this.lightningLife = 0.24;
  }

  /** Fired by the player's weapons: makes the muzzle light pulse. */
  notifyMuzzle(x: number, y: number, color: number, power = 1): void {
    if (!this.enabled) return;
    this.muzzleBoost = Math.min(1.25, this.muzzleBoost + 0.5 * power);
    this.muzzleColor = color;
  }

  /* ---------------------------------------------------------------- */
  /*  Per-frame update                                                 */
  /* ---------------------------------------------------------------- */

  update(time: number, delta: number): void {
    const dt = Math.min(0.05, delta / 1000);
    // Flash / muzzle decays run even when lighting is off so state stays sane.
    for (const f of this.flashes) if (f.life > 0) f.life = Math.max(0, f.life - dt);
    this.muzzleBoost *= Math.exp(-dt * 11);
    if (this.muzzleBoost < 0.01) this.muzzleBoost = 0;
    if (this.lightningLife > 0) this.lightningLife = Math.max(0, this.lightningLife - dt);
    if (!this.enabled) return;

    // ---- ambient smoothing ----
    const k = 1 - Math.exp(-dt * 1.6);
    this.ambR += (this.ambTargetR - this.ambR) * k;
    this.ambG += (this.ambTargetG - this.ambG) * k;
    this.ambB += (this.ambTargetB - this.ambB) * k;
    this.pushAmbient();

    const scene = this.scene as unknown as {
      player?: { x: number; y: number; dead: boolean; weaponType: string; awakenTier: number; overdriveActive(t: number): boolean };
      playerBullets?: { forEachActive(fn: (b: Bullet) => void): void };
      boss?: { isAlive: boolean; state: string; x: number; y: number; phaseIndex: number; config: { accent: number; coreOffset?: [number, number] } | null };
      miniBoss?: { isAlive: boolean; state: string; x: number; y: number; def: { accent: number } | null };
      supportSystem?: { getOrbitalState(): { active: boolean; phase: 'warn' | 'burn'; x: number; targetY: number } };
      getActiveEnemyBeams(): { x1: number; y1: number; x2: number; y2: number; color: number; kind?: string; age: number; warnMs: number; activeMs: number }[];
    };
    const player = scene.player;
    const boss = scene.boss;
    const mini = scene.miniBoss;
    const atmo = this.atmosphere;
    const pulse = 0.5 + 0.5 * Math.sin(time * 0.005);

    // ---- gather beam glow target once (flagship only) ----
    let beamX = 0;
    let beamY = 0;
    let beamHex = 0;
    let beamActive = false;
    if (this.findSlot(ROLE_BEAM)) {
      let beams: ReturnType<typeof scene.getActiveEnemyBeams> = [];
      try {
        beams = scene.getActiveEnemyBeams?.() ?? [];
      } catch {
        beams = [];
      }
      for (let i = 0; i < beams.length; i++) {
        const b = beams[i];
        if (b.kind === 'lava') continue;
        if (b.age < b.warnMs) continue;
        beamX = clamp((b.x1 + b.x2) * 0.5, 0, GAME_WIDTH);
        beamY = clamp((b.y1 + b.y2) * 0.5, 0, GAME_HEIGHT);
        beamHex = b.color;
        beamActive = true;
        break;
      }
    }

    // ---- shot-glow candidate (single pass, no allocations) ----
    let shotX = 0;
    let shotY = 0;
    let shotHex = 0;
    let shotScore = 0;
    if (this.findSlot(ROLE_SHOT) && scene.playerBullets) {
      scene.playerBullets.forEachActive((b) => {
        const key = b.texture?.key;
        let score = 0;
        let hex = 0;
        if (key === 'pb_purple') {
          score = 3;
          hex = 0xc98cff;
        } else if (key === 'pb_blue') {
          score = 2;
          hex = 0x5fd8ff;
        } else if (b.isMissile) {
          score = 1;
          hex = 0xffa64a;
        }
        if (score > shotScore && b.y > 60 && b.y < GAME_HEIGHT) {
          shotScore = score;
          shotX = b.x;
          shotY = b.y;
          shotHex = hex;
        }
      });
    }

    for (const s of this.slots) {
      switch (s.role) {
        case ROLE_ENGINE: {
          if (!player || player.dead) {
            this.apply(s, false, 0, 0, 0, 0, 180, 45);
            break;
          }
          const overdrive = player.overdriveActive(time);
          const hex = overdrive ? 0xffd76a
            : player.weaponType === 'blue' ? 0x66d8ff
              : player.weaponType === 'purple' ? 0xc98cff
                : atmo.engine;
          const flame = 0.9 + 0.1 * Math.sin(time * 0.028);
          this.apply(s, true, player.x, player.y + 24, hex, (overdrive ? 2.15 : 1.75) * flame, 215, 45);
          break;
        }
        case ROLE_MUZZLE: {
          if (!player || player.dead || this.muzzleBoost <= 0.02) {
            this.apply(s, false, 0, 0, 0, 0, 170, 50);
            break;
          }
          this.apply(s, true, player.x, player.y - 34, this.muzzleColor, 0.35 + this.muzzleBoost * 2.1, 175, 50);
          break;
        }
        case ROLE_SHOT: {
          if (shotScore <= 0) {
            this.apply(s, false, 0, 0, 0, 0, 150, 42);
            break;
          }
          this.apply(s, true, shotX, shotY, shotHex, 1.35 + 0.25 * Math.sin(time * 0.03), 155, 42);
          break;
        }
        case ROLE_ORBITAL: {
          const orb = scene.supportSystem?.getOrbitalState?.();
          if (!orb || !orb.active) {
            this.apply(s, false, 0, 0, 0, 0, 300, 70);
            break;
          }
          const burn = orb.phase === 'burn';
          const oy = burn ? GAME_HEIGHT * 0.45 : orb.targetY;
          this.apply(s, true, orb.x, oy, 0x7fdcff, burn ? 2.9 : 1.1, burn ? 320 : 190, 70);
          break;
        }
        case ROLE_EXPLO_A:
        case ROLE_EXPLO_B:
        case ROLE_EXPLO_C: {
          const idx = s.role === ROLE_EXPLO_A ? 0 : s.role === ROLE_EXPLO_B ? 1 : 2;
          const f = this.flashes[idx];
          if (f.life <= 0) {
            this.apply(s, false, 0, 0, 0, 0, 200, 54);
            break;
          }
          // Fast attack / exponential-ish decay so the flash "pops" then melts away.
          const t = f.life / f.maxLife;
          const env = t * t * (0.35 + 0.65 * t);
          this.apply(s, true, f.x, f.y, f.hex, f.intensity * env, f.radius * (0.7 + 0.3 * t), f.z);
          break;
        }
        case ROLE_BOSS: {
          if (boss && boss.isAlive && boss.state === 'active' && boss.config) {
            const off = boss.config.coreOffset ?? [0, 26];
            const p = 0.72 + 0.28 * pulse;
            this.apply(s, true, boss.x + off[0], boss.y + off[1], boss.config.accent, 1.9 * p, 240, 64);
          } else if (mini && mini.isAlive && mini.state === 'active' && mini.def) {
            const p = 0.72 + 0.28 * Math.sin(time * 0.0065);
            this.apply(s, true, mini.x, mini.y + 18, mini.def.accent, 1.7 * p, 230, 64);
          } else {
            this.apply(s, false, 0, 0, 0, 0, 220, 64);
          }
          break;
        }
        case ROLE_FEATURE: {
          if (this.lightningLife > 0) {
            const t = this.lightningLife / 0.24;
            this.apply(s, true, this.lightningX, 170, 0xd8e8ff, 4.4 * t, 640, 92);
            break;
          }
          const f = atmo.feature;
          const wobble = Math.sin(time * 0.0007) * f.swayX;
          const flick = 1 + f.flicker * (Math.sin(time * 0.0083) * 0.6 + Math.sin(time * 0.021 + 1.7) * 0.4);
          this.apply(s, true, f.x + wobble, f.y, f.color, f.intensity * flick, f.radius, f.z);
          break;
        }
        case ROLE_AURA: {
          if (!player || player.dead || !(player.awakenTier > 0 || player.overdriveActive(time))) {
            this.apply(s, false, 0, 0, 0, 0, 250, 48);
            break;
          }
          const gold = 0.85 + 0.25 * Math.sin(time * 0.012);
          this.apply(s, true, player.x, player.y, 0xffd76a, gold, 250, 48);
          break;
        }
        case ROLE_BOSS_CHARGE: {
          if (!boss || !boss.isAlive || boss.state !== 'active' || !boss.config) {
            this.apply(s, false, 0, 0, 0, 0, 320, 62);
            break;
          }
          const charge = 0.55 + 0.45 * (0.5 + 0.5 * Math.sin(time * 0.011));
          this.apply(s, true, boss.x, boss.y + 10, boss.config.accent, 1.15 * charge, 330, 62);
          break;
        }
        case ROLE_BEAM: {
          if (!beamActive) {
            this.apply(s, false, 0, 0, 0, 0, 230, 58);
            break;
          }
          const f = 0.88 + 0.12 * Math.sin(time * 0.06);
          this.apply(s, true, beamX, beamY, beamHex, 1.9 * f, 235, 58);
          break;
        }
        default:
          break;
      }
    }
  }

  private findSlot(role: number): Slot | null {
    for (let i = 0; i < this.slots.length; i++) if (this.slots[i].role === role) return this.slots[i];
    return null;
  }

  /** Writes a slot's light in place, skipping redundant GPU uniform writes. */
  private apply(s: Slot, visible: boolean, x: number, y: number, hex: number, intensity: number, radius: number, z: number): void {
    const light = s.light;
    if (!light) return;
    if (!visible || intensity <= 0.01) {
      if (s.visible) {
        light.setVisible(false);
        s.visible = false;
      }
      return;
    }
    if (s.x !== x || s.y !== y) {
      s.x = x;
      s.y = y;
      light.setPosition(x, y);
    }
    if (s.radius !== radius) {
      s.radius = radius;
      light.setRadius(radius);
    }
    if (s.z !== z) {
      s.z = z;
      light.setZ(z);
    }
    if (s.hex !== hex) {
      s.hex = hex;
      s.r = ((hex >> 16) & 0xff) / 255;
      s.g = ((hex >> 8) & 0xff) / 255;
      s.b = (hex & 0xff) / 255;
      // Write the RGB floats directly: no Color/RGB allocation per frame.
      light.color.set(s.r, s.g, s.b);
    }
    if (s.intensity !== intensity) {
      s.intensity = intensity;
      light.intensity = intensity;
    }
    if (!s.visible) {
      s.visible = true;
      light.setVisible(true);
    }
  }

  /** Debug / QA snapshot of the lighting rig. */
  debugState(): {
    enabled: boolean; tier: string; pool: number; active: number; lit: number; ambient: string;
    roles: string[]; flashes: number; explosions: number;
  } {
    let active = 0;
    const roles: string[] = [];
    for (const s of this.slots) {
      roles.push(ROLE_NAMES[s.role] ?? String(s.role));
      if (s.visible) active += 1;
    }
    return {
      enabled: this.enabled,
      tier: quality.tier,
      pool: this.slots.length,
      active,
      // Only objects currently shading through the lit pipeline count as lit.
      lit: this.enabled ? this.lit.size : 0,
      ambient: `#${(this.ambApplied >= 0 ? this.ambApplied : 0).toString(16).padStart(6, '0')}`,
      roles,
      flashes: this.flashes.filter((f) => f.life > 0).length,
      explosions: this.explosionsTriggered,
    };
  }

  destroy(): void {
    this.unlightAll();
    this.lit.clear();
    this.litShadow.clear();
    this.removePool();
    this.enabled = false;
  }
}

function roleZ(role: number): number {
  switch (role) {
    case ROLE_ENGINE: return 45;
    case ROLE_MUZZLE: return 50;
    case ROLE_SHOT: return 42;
    case ROLE_ORBITAL: return 70;
    case ROLE_BOSS: return 64;
    case ROLE_FEATURE: return 88;
    case ROLE_AURA: return 48;
    case ROLE_BOSS_CHARGE: return 62;
    case ROLE_BEAM: return 58;
    default: return 54;
  }
}
