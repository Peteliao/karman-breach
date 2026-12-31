import Phaser from 'phaser';
import { quality } from '../../core/Quality';

/** Structurally compatible with GameScene's LightningArc records. */
export interface ArcLike {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  age: number;
  color: number;
}

const ARC_LIFE_MS = 180;
const MAX_SEGMENTS = 9;
const MAX_ARCS = 16;

function hash(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * Jagged, branching chain-arc renderer.
 *
 * Replaces the previous straight `lineBetween` arcs with a deterministic
 * multi-segment broken curve + fork + endpoint burst. Arc records are still
 * owned by GameScene (`gs.arcs`), so damage / QA telemetry stay untouched.
 * Zero per-frame object allocation: sample buffers are reused.
 */
export class LightningRenderer {
  private gfx: Phaser.GameObjects.Graphics;
  private xs = new Float32Array(MAX_SEGMENTS + 1);
  private ys = new Float32Array(MAX_SEGMENTS + 1);
  private budget = 1;

  constructor(gfx: Phaser.GameObjects.Graphics) {
    this.gfx = gfx;
  }

  setBudget(scale: number): void {
    this.budget = scale;
  }

  /** Ages arc records and redraws all live arcs for this frame. */
  render(arcs: ArcLike[], delta: number): void {
    for (let i = arcs.length - 1; i >= 0; i--) {
      arcs[i].age += delta;
      if (arcs[i].age > ARC_LIFE_MS) arcs.splice(i, 1);
    }
    const g = this.gfx;
    g.clear();
    if (quality.tier === 'saver') return;
    const cap = quality.tier === 'flagship' && this.budget >= 0.5 ? MAX_ARCS : 10;
    const segs = this.budget >= 0.5 ? 7 : 4;
    const showBranches = this.budget >= 0.6;

    for (let i = 0; i < Math.min(arcs.length, cap); i++) {
      const a = arcs[i];
      const alpha = 1 - a.age / ARC_LIFE_MS;
      const dx = a.x2 - a.x1;
      const dy = a.y2 - a.y1;
      const dist = Math.hypot(dx, dy);
      if (dist < 2) continue;
      const nx = -dy / dist;
      const ny = dx / dist;
      const bucket = Math.floor(a.age / 55) + Math.round(a.x1 * 0.1 + a.y1 * 0.07);
      const amp = Math.min(22, 8 + dist * 0.07);

      this.xs[0] = a.x1;
      this.ys[0] = a.y1;
      this.xs[segs] = a.x2;
      this.ys[segs] = a.y2;
      for (let k = 1; k < segs; k++) {
        const t = k / segs;
        const h1 = hash(bucket * 31 + i * 7 + k * 13) * 2 - 1;
        const offset = h1 * amp * Math.sin(Math.PI * t);
        this.xs[k] = a.x1 + dx * t + nx * offset;
        this.ys[k] = a.y1 + dy * t + ny * offset;
      }

      // Outer energy halo → saturated core → white-hot filament.
      g.lineStyle(5.2, a.color, 0.2 * alpha);
      this.strokeChain(g, segs);
      g.lineStyle(2.6, a.color, 0.72 * alpha);
      this.strokeChain(g, segs);
      g.lineStyle(1.1, 0xffffff, 0.95 * alpha);
      this.strokeChain(g, segs);

      if (showBranches && dist > 52) {
        const mid = Math.floor(segs / 2);
        const bx = this.xs[mid];
        const by = this.ys[mid];
        const side = hash(bucket * 17 + i * 5) > 0.5 ? 1 : -1;
        const ang = Math.atan2(dy, dx) + side * (0.55 + hash(bucket + i) * 0.45);
        const len = Math.min(38, dist * 0.32);
        const ex = bx + Math.cos(ang) * len;
        const ey = by + Math.sin(ang) * len;
        const mx = (bx + ex) * 0.5 + nx * side * 6;
        const my = (by + ey) * 0.5 + ny * side * 6;
        g.lineStyle(2.4, a.color, 0.5 * alpha);
        g.beginPath();
        g.moveTo(bx, by);
        g.lineTo(mx, my);
        g.lineTo(ex, ey);
        g.strokePath();
        g.lineStyle(1, 0xffffff, 0.7 * alpha);
        g.strokePath();
      }

      // Terminal arc burst / brief residual glint.
      g.fillStyle(a.color, 0.35 * alpha);
      g.fillCircle(a.x2, a.y2, 6);
      g.fillStyle(0xffffff, 0.8 * alpha);
      g.fillCircle(a.x2, a.y2, 2.2);
    }
  }

  private strokeChain(g: Phaser.GameObjects.Graphics, segs: number): void {
    g.beginPath();
    g.moveTo(this.xs[0], this.ys[0]);
    for (let k = 1; k <= segs; k++) g.lineTo(this.xs[k], this.ys[k]);
    g.strokePath();
  }

  destroy(): void {
    if (this.gfx && this.gfx.scene) this.gfx.destroy();
  }
}
