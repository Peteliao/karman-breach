import Phaser from 'phaser';
import { DEPTH, clamp } from '../../constants';
import { quality } from '../../core/Quality';

interface ChargeFx {
  x: number;
  y: number;
  age: number;
  duration: number;
  color: number;
  filaments: number;
}

interface BurnFx {
  x: number;
  y: number;
  age: number;
  duration: number;
  color: number;
  intensity: number;
}

interface BeamFx {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  age: number;
  duration: number;
  color: number;
  width: number;
}

/**
 * Layered laser visual renderer: charge halo, central high-brightness core +
 * translucent energy sheath, local target burn, and brief awakening beam.
 *
 * Purely additive Graphics; no physics, no hitbox, capped pools, zero new
 * textures or GameObjects at runtime.
 */
export class LaserRenderer {
  private gfx: Phaser.GameObjects.Graphics;
  private charges: ChargeFx[] = [];
  private burns: BurnFx[] = [];
  private beams: BeamFx[] = [];
  private budget = 1;
  private time = 0;

  constructor(scene: Phaser.Scene, depth = DEPTH.PLAYER_BULLET + 1) {
    this.gfx = scene.add.graphics().setDepth(depth).setBlendMode(Phaser.BlendModes.ADD);
  }

  setBudget(scale: number): void {
    this.budget = clamp(scale, 0, 1);
  }

  /** Muzzle charge halo + optional MK-II/III side filaments. */
  charge(x: number, y: number, color: number, filaments = 0, duration = 150): void {
    if (quality.tier === 'saver') return;
    if (this.charges.length >= 8) this.charges.shift();
    this.charges.push({ x, y, age: 0, duration, color, filaments });
  }

  /** Localised burn glow where the laser strikes an enemy / Boss. */
  burn(x: number, y: number, color: number, intensity = 1): void {
    if (this.burns.length >= 12) this.burns.shift();
    this.burns.push({ x, y, age: 0, duration: 240 + 80 * intensity, color, intensity });
  }

  /** Brief full-intensity beam streak used only for MK-III / Boss core feedback. */
  beam(x1: number, y1: number, x2: number, y2: number, color: number, width = 14, duration = 100): void {
    if (quality.tier === 'saver' || this.budget < 0.3) return;
    if (this.beams.length >= 4) this.beams.shift();
    this.beams.push({ x1, y1, x2, y2, age: 0, duration, color, width });
  }

  update(delta: number): void {
    this.time += delta;
    const g = this.gfx;
    g.clear();
    if (quality.tier === 'saver') {
      // Minimal readable burn dot only.
      for (let i = this.burns.length - 1; i >= 0; i--) {
        const b = this.burns[i];
        b.age += delta;
        if (b.age >= b.duration) {
          this.burns.splice(i, 1);
          continue;
        }
        const a = 1 - b.age / b.duration;
        g.fillStyle(b.color, 0.45 * a);
        g.fillCircle(b.x, b.y, 5 * a);
      }
      return;
    }
    const detail = this.budget;

    for (let i = this.charges.length - 1; i >= 0; i--) {
      const c = this.charges[i];
      c.age += delta;
      if (c.age >= c.duration) {
        this.charges.splice(i, 1);
        continue;
      }
      const t = c.age / c.duration;
      const a = 1 - t;
      const rad = 6 + 22 * t;
      // Charge ring + forward cone halo.
      g.lineStyle(3.2, c.color, 0.68 * a * detail);
      g.strokeCircle(c.x, c.y - 4, rad);
      g.lineStyle(1.2, 0xffffff, 0.85 * a * detail);
      g.strokeCircle(c.x, c.y - 4, rad * 0.62);
      g.fillStyle(c.color, 0.22 * a * detail);
      g.fillEllipse(c.x, c.y - 30, 14 * a + 5, 62 + 24 * t);
      // Twin filaments for MK-II/III: distinct attack language, not just size.
      if (c.filaments > 0 && detail >= 0.4) {
        const off = 11 + 3 * c.filaments;
        const len = 76 + 34 * c.filaments;
        for (const side of [-1, 1]) {
          g.lineStyle(4.2, c.color, 0.24 * a * detail);
          g.lineBetween(c.x + side * off, c.y - 8, c.x + side * off, c.y - len);
          g.lineStyle(1.3, 0xffffff, 0.75 * a * detail);
          g.lineBetween(c.x + side * off, c.y - 8, c.x + side * off, c.y - len * 0.85);
        }
      }
    }

    for (let i = this.burns.length - 1; i >= 0; i--) {
      const b = this.burns[i];
      b.age += delta;
      if (b.age >= b.duration) {
        this.burns.splice(i, 1);
        continue;
      }
      const t = b.age / b.duration;
      const a = (1 - t) * b.intensity;
      const flick = 0.86 + 0.14 * Math.sin(this.time * 0.055 + b.x);
      const r = (7 + 14 * (1 - t)) * flick;
      // Outer translucent energy layer → hot core → white specular pin.
      g.fillStyle(b.color, 0.20 * a * detail);
      g.fillCircle(b.x, b.y, r * 1.65);
      g.fillStyle(b.color, 0.50 * a * detail);
      g.fillCircle(b.x, b.y, r);
      g.fillStyle(0xffffff, 0.85 * a * detail);
      g.fillCircle(b.x, b.y, Math.max(1.5, r * 0.32));
      if (detail >= 0.5) {
        g.lineStyle(1.6, b.color, 0.5 * a * detail);
        for (let k = 0; k < 4; k++) {
          const ang = k * (Math.PI / 2) + t * 1.4;
          g.lineBetween(b.x + Math.cos(ang) * r, b.y + Math.sin(ang) * r, b.x + Math.cos(ang) * r * 1.7, b.y + Math.sin(ang) * r * 1.7);
        }
      }
    }

    for (let i = this.beams.length - 1; i >= 0; i--) {
      const b = this.beams[i];
      b.age += delta;
      if (b.age >= b.duration) {
        this.beams.splice(i, 1);
        continue;
      }
      const a = 1 - b.age / b.duration;
      const flick = 0.9 + 0.1 * Math.sin(this.time * 0.08);
      const w = b.width * flick;
      g.lineStyle(w * 2.1, b.color, 0.16 * a * detail);
      g.lineBetween(b.x1, b.y1, b.x2, b.y2);
      g.lineStyle(w, b.color, 0.45 * a * detail);
      g.lineBetween(b.x1, b.y1, b.x2, b.y2);
      g.lineStyle(Math.max(1.4, w * 0.28), 0xffffff, 0.95 * a * detail);
      g.lineBetween(b.x1, b.y1, b.x2, b.y2);
    }
  }

  clear(): void {
    this.charges.length = 0;
    this.burns.length = 0;
    this.beams.length = 0;
    this.gfx.clear();
  }

  destroy(): void {
    this.clear();
    if (this.gfx && this.gfx.scene) this.gfx.destroy();
  }
}
