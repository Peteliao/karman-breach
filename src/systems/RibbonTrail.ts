import Phaser from 'phaser';
import { DEPTH } from '../constants';
import { ensurePostFxTextures } from '../core/PostFxTextures';
import { quality } from '../core/Quality';
import type { GameScene } from '../scenes/GameScene';

/**
 * Pooled Mesh2D ribbon trails (Phaser 4).
 *
 * Every ribbon owns a fixed-capacity, pre-allocated vertex array (16 cross
 * sections -> 32 vertices / 30 triangles) rendered as raw triangles by
 * Mesh2D (`renderAsTriangles`). The strip tapers from the emitter head to the
 * tail, samples the `fx_ribbon` gradient texture (soft halo + white-hot core,
 * transparent tail) and is tinted per ribbon, so a single additive draw call
 * per trail yields a smooth, curved energy band instead of discrete dots.
 *
 * Zero per-frame allocations: sample buffers are typed arrays and the vertex
 * list is mutated in place. Handles are pooled (24 flagship / 14 balanced /
 * 0 saver) and recycled oldest-first when exhausted.
 *
 * Two modes share the same geometry builder:
 *   - trail  : fed every frame by homing plasma, missiles, blitz raiders, ...
 *   - segment: drawn along a live beam segment (boss sweeping lasers).
 */

const CAP = 16; // cross sections per ribbon
const VERTS_PER_SAMPLE = 2;
const FLOATS_PER_VERT = 4; // x, y, u, v
const RIBBON_DEPTH = DEPTH.PLAYER_BULLET + 2;
const SEGMENT_EXPIRE_MS = 90;

interface RibbonHandle {
  mesh: Phaser.GameObjects.Mesh2D | null;
  verts: number[];
  indices: number[];
  xs: Float32Array;
  ys: Float32Array;
  ages: Float32Array;
  count: number;
  key: object | null;
  mode: 0 | 1 | 2; // 0 idle, 1 trail, 2 segment
  color: number;
  width: number;
  lifeMs: number;
  minStep: number;
  sx1: number;
  sy1: number;
  sx2: number;
  sy2: number;
  lastFeed: number;
  fade: number;
}

export class RibbonTrailSystem {
  private scene: GameScene;
  private handles: RibbonHandle[] = [];
  private keys = new Map<object, RibbonHandle>();
  private nextNew = 0;
  private now = 0;

  constructor(scene: GameScene) {
    this.scene = scene;
    if (quality.profile.ribbons) ensurePostFxTextures(scene);
  }

  private createHandle(): RibbonHandle {
    ensurePostFxTextures(this.scene);
    const verts = new Array<number>(CAP * VERTS_PER_SAMPLE * FLOATS_PER_VERT).fill(0);
    const indices: number[] = [];
    for (let i = 0; i < CAP - 1; i++) {
      const a = i * 2;
      const b = i * 2 + 1;
      const c = (i + 1) * 2;
      const d = (i + 1) * 2 + 1;
      indices.push(a, b, c, 0, b, d, c, 0);
    }
    return {
      mesh: null,
      verts,
      indices,
      xs: new Float32Array(CAP),
      ys: new Float32Array(CAP),
      ages: new Float32Array(CAP),
      count: 0,
      key: null,
      mode: 0,
      color: 0xffffff,
      width: 10,
      lifeMs: 220,
      minStep: 4,
      sx1: 0,
      sy1: 0,
      sx2: 0,
      sy2: 0,
      lastFeed: -1e9,
      fade: 0,
    };
  }

  private ensureMesh(h: RibbonHandle): Phaser.GameObjects.Mesh2D | null {
    if (h.mesh) return h.mesh;
    try {
      const mesh = this.scene.add.mesh2d(0, 0, 'fx_ribbon', h.verts, h.indices, false);
      mesh.setRenderAsTriangles(true);
      mesh.setDepth(RIBBON_DEPTH);
      mesh.setBlendMode(Phaser.BlendModes.ADD);
      mesh.setVisible(false);
      h.mesh = mesh;
      return mesh;
    } catch {
      h.mesh = null;
      return null;
    }
  }

  private poolLimit(): number {
    return quality.profile.ribbons ? quality.profile.ribbonPool : 0;
  }

  private acquire(key: object): RibbonHandle | null {
    const existing = this.keys.get(key);
    if (existing) return existing;
    const limit = this.poolLimit();
    if (limit <= 0) return null;
    // Grow lazily up to the tier pool size.
    if (this.nextNew < limit) {
      let h = this.handles[this.nextNew];
      if (!h) {
        h = this.createHandle();
        this.handles[this.nextNew] = h;
      }
      this.nextNew += 1;
      this.keys.set(key, h);
      h.key = key;
      return h;
    }
    // Pool exhausted: recycle the handle that has been idle the longest.
    let oldest: RibbonHandle | null = null;
    for (let i = 0; i < this.nextNew; i++) {
      const h = this.handles[i];
      if (h.mode === 0) {
        oldest = h;
        break;
      }
      if (!oldest || h.lastFeed < oldest.lastFeed) oldest = h;
    }
    if (!oldest) return null;
    if (oldest.key) this.keys.delete(oldest.key);
    oldest.key = key;
    oldest.count = 0;
    oldest.mode = 0;
    this.keys.set(key, oldest);
    return oldest;
  }

  /**
   * Feeds one trail sample. Call every frame while the emitter is alive.
   * `width` is the full ribbon width at the head in pixels.
   */
  feed(key: object, x: number, y: number, color: number, width: number, lifeMs = 220, minStep = 5): void {
    if (!quality.profile.ribbons) return;
    const h = this.acquire(key);
    if (!h) return;
    const now = this.scene.time.now;
    h.lastFeed = now;
    h.mode = 1;
    h.color = color;
    h.width = width;
    h.lifeMs = lifeMs;
    h.minStep = minStep;
    h.fade = 1;

    let count = h.count;
    if (count > 0) {
      const dx = x - h.xs[0];
      const dy = y - h.ys[0];
      if (dx * dx + dy * dy < minStep * minStep) {
        // Tiny movement: slide the head sample to avoid jitter, keep the chain.
        h.xs[0] = x;
        h.ys[0] = y;
        h.ages[0] = now;
        h.count = count;
        return;
      }
      // Shift towards the tail and insert the new head. Expiry happens AFTER
      // the insert so slow frames (large dt) still keep a head + tail pair.
      const last = Math.min(count, CAP - 1);
      for (let i = last; i > 0; i--) {
        h.xs[i] = h.xs[i - 1];
        h.ys[i] = h.ys[i - 1];
        h.ages[i] = h.ages[i - 1];
      }
      count = Math.min(CAP, count + 1);
    } else {
      count = 1;
    }
    h.xs[0] = x;
    h.ys[0] = y;
    h.ages[0] = now;
    while (count > 2 && now - h.ages[count - 1] > lifeMs) count -= 1;
    h.count = count;
  }

  /** Draws a beam-shaped ribbon from (x1,y1) to (x2,y2); call every frame while live. */
  drawBeam(key: object, x1: number, y1: number, x2: number, y2: number, color: number, width: number): void {
    if (!quality.profile.ribbons) return;
    const h = this.acquire(key);
    if (!h) return;
    h.lastFeed = this.scene.time.now;
    h.mode = 2;
    h.color = color;
    h.width = width;
    h.sx1 = x1;
    h.sy1 = y1;
    h.sx2 = x2;
    h.sy2 = y2;
    h.count = CAP;
    h.fade = 1;
  }

  /** Detaches the key immediately (the trail keeps fading out as a ghost). */
  release(key: object): void {
    const h = this.keys.get(key);
    if (!h) return;
    this.keys.delete(key);
    h.key = null;
  }

  /** Hides every ribbon and clears live keys (stage change / restart). */
  clear(): void {
    this.keys.clear();
    for (let i = 0; i < this.nextNew; i++) {
      const h = this.handles[i];
      h.count = 0;
      h.mode = 0;
      h.key = null;
      h.lastFeed = -1e9;
      if (h.mesh) h.mesh.setVisible(false);
    }
  }

  /** True when the current tier allows ribbons. */
  get enabled(): boolean {
    return quality.profile.ribbons;
  }

  /** Number of meshes currently visible (QA / debugging). */
  get activeCount(): number {
    let n = 0;
    for (let i = 0; i < this.nextNew; i++) if (this.handles[i].mesh?.visible) n += 1;
    return n;
  }

  /**
   * Rebuilds all ribbon geometry for this frame.
   * Sample ages are stamped with `scene.time.now`, so the same clock is used
   * here regardless of what the scene passes to `update(time)`.
   */
  update(_time?: number): void {
    this.now = this.scene.time.now;
    const now = this.now;
    if (!quality.profile.ribbons) {
      for (let i = 0; i < this.handles.length; i++) {
        const h = this.handles[i];
        h.count = 0;
        h.mode = 0;
        if (h.mesh) h.mesh.setVisible(false);
      }
      this.keys.clear();
      return;
    }
    for (let i = 0; i < this.nextNew; i++) {
      const h = this.handles[i];
      if (h.mode === 0) continue;

      if (h.mode === 1) {
        // Expire stale samples. A live emitter always keeps its newest pair so
        // the ribbon stays visible even when a frame takes longer than lifeMs.
        let count = h.count;
        if (h.key) {
          while (count > 2 && now - h.ages[count - 1] > h.lifeMs) count -= 1;
        } else {
          while (count > 0 && now - h.ages[count - 1] > h.lifeMs) count -= 1;
        }
        h.count = count;
        // Detached trails fade out completely once all samples expired.
        if (!h.key && count === 0) {
          h.mode = 0;
          if (h.mesh) h.mesh.setVisible(false);
          continue;
        }
        if (count < 2) {
          if (h.mesh) h.mesh.setVisible(false);
          continue;
        }
        const mesh = this.ensureMesh(h);
        if (!mesh) continue;
        this.buildTrailVertices(h);
        mesh.setTint(h.color);
        mesh.setVisible(true);
      } else if (h.mode === 2) {
        const fresh = now - h.lastFeed <= SEGMENT_EXPIRE_MS;
        if (!fresh || !h.key) {
          h.mode = 0;
          h.key = null;
          if (h.mesh) h.mesh.setVisible(false);
          continue;
        }
        const mesh = this.ensureMesh(h);
        if (!mesh) continue;
        this.buildSegmentVertices(h, now);
        mesh.setTint(h.color);
        mesh.setVisible(true);
      }
    }
  }

  private buildTrailVertices(h: RibbonHandle): void {
    const v = h.verts;
    const n = h.count;
    const last = n - 1;
    let vi = 0;
    for (let i = 0; i < CAP; i++) {
      if (i < n) {
        const x = h.xs[i];
        const y = h.ys[i];
        // Tangent from neighbours (head uses the next sample).
        const iA = i > 0 ? i - 1 : 0;
        const iB = i < last ? i + 1 : last;
        let tx = h.xs[iA] - h.xs[iB];
        let ty = h.ys[iA] - h.ys[iB];
        const len = Math.hypot(tx, ty);
        if (len > 0.0001) {
          tx /= len;
          ty /= len;
        } else {
          tx = 0;
          ty = 1;
        }
        // Perpendicular normal
        const nx = -ty;
        const ny = tx;
        const t = i / last; // 0 head -> 1 tail
        const half = h.width * 0.5 * Math.pow(1 - t, 0.82);
        const vv = 1 - t; // head v=1 (opaque), tail v=0 (transparent)
        v[vi++] = x + nx * half;
        v[vi++] = y + ny * half;
        v[vi++] = 0;
        v[vi++] = vv;
        v[vi++] = x - nx * half;
        v[vi++] = y - ny * half;
        v[vi++] = 1;
        v[vi++] = vv;
      } else {
        // Collapsed degenerate vertices at the tail tip.
        const tx = h.xs[last];
        const ty = h.ys[last];
        for (let k = 0; k < 2; k++) {
          v[vi++] = tx;
          v[vi++] = ty;
          v[vi++] = 0;
          v[vi++] = 0;
        }
      }
    }
  }

  private buildSegmentVertices(h: RibbonHandle, now: number): void {
    const v = h.verts;
    const dx = h.sx2 - h.sx1;
    const dy = h.sy2 - h.sy1;
    const len = Math.hypot(dx, dy) || 1;
    const tx = dx / len;
    const ty = dy / len;
    const nx = -ty;
    const ny = tx;
    const flick = 0.9 + 0.1 * Math.sin(now * 0.045 + h.width);
    let vi = 0;
    for (let i = 0; i < CAP; i++) {
      const t = i / (CAP - 1); // 0 at muzzle -> 1 at far tip
      const x = h.sx1 + dx * t;
      const y = h.sy1 + dy * t;
      // Widest at the muzzle, tapering to a fine tip; slight pulsing width.
      const half = h.width * 0.5 * (1 - 0.82 * t) * flick;
      const vv = 1 - t;
      v[vi++] = x + nx * half;
      v[vi++] = y + ny * half;
      v[vi++] = 0;
      v[vi++] = vv;
      v[vi++] = x - nx * half;
      v[vi++] = y - ny * half;
      v[vi++] = 1;
      v[vi++] = vv;
    }
  }

  destroy(): void {
    this.keys.clear();
    for (const h of this.handles) {
      if (h.mesh && h.mesh.scene) h.mesh.destroy();
      h.mesh = null;
    }
    this.handles = [];
    this.nextNew = 0;
  }
}
