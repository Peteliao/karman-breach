import Phaser from 'phaser';
import { quality } from './Quality';
import { ENEMY_STATS } from '../config/stages/types';
import { ALL_STAGES } from '../config/stages';
import { MINI_BOSS_HULL_KEYS, MINI_BOSS_TURRET_KEYS } from '../core/BossArt';
import { STAGE_SCROLL_KEYS } from '../core/BackgroundArt';

/**
 * Procedural tangent-space normal maps generated from any diffuse texture.
 *
 * A Sobel operator turns the luminance of the procedural canvas art into a
 * height field, then encodes the surface normal as RGB (x = +right, y = +up,
 * z = out of screen). The result is attached to the diffuse texture through
 * `Texture#setDataSource`, which is exactly where Phaser 4's lighting shader
 * looks for the normal map of every frame of a texture.
 *
 * Nothing is added to the TextureManager for these maps: they live as plain
 * canvases owned by the texture's dataSource, so they are freed together with
 * the texture and never collide with HD asset keys.
 */

export interface NormalMapOptions {
  /** Relief strength (1 = subtle, 2.5 = pronounced metal seams). */
  strength?: number;
  /** Wrap gradients across edges (seamless scrolling terrain). */
  wrap?: boolean;
  /** Textures smaller than this (w or h) are skipped (tiny glow sprites). */
  minSize?: number;
}

const generated = new Set<string>();
const NORMAL_PREFIX = '__n_';

export function normalKeyFor(key: string): string {
  return NORMAL_PREFIX + key;
}

export function hasProceduralNormalMap(key: string): boolean {
  return generated.has(key);
}

function sourceToCanvas(src: CanvasImageSource, w: number, h: number): HTMLCanvasElement | null {
  try {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(src, 0, 0, w, h);
    return c;
  } catch {
    return null;
  }
}

/**
 * Sobel luminance -> tangent-space normal map on an offscreen canvas.
 * Exported for tests and for the HD asset pipeline.
 */
export function sobelNormalCanvas(
  src: CanvasImageSource,
  w: number,
  h: number,
  strength = 2.4,
  wrap = false,
): HTMLCanvasElement | null {
  if (w <= 0 || h <= 0) return null;
  const base = sourceToCanvas(src, w, h);
  if (!base) return null;
  let img: ImageData;
  try {
    const bctx = base.getContext('2d', { willReadFrequently: true });
    if (!bctx) return null;
    img = bctx.getImageData(0, 0, w, h);
  } catch {
    return null;
  }
  const d = img.data;
  // Luminance + alpha mask (transparent pixels count as flat).
  const lum = new Float32Array(w * h);
  const solid = new Uint8Array(w * h);
  for (let i = 0, p = 0; i < w * h; i++, p += 4) {
    const a = d[p + 3];
    solid[i] = a >= 12 ? 1 : 0;
    lum[i] = a >= 12 ? 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2] : 0;
  }

  const out = new ImageData(w, h);
  const o = out.data;
  const k = strength / 255;
  const xm = (x: number) => (wrap ? ((x % w) + w) % w : Math.max(0, Math.min(w - 1, x)));
  const ym = (y: number) => (wrap ? ((y % h) + h) % h : Math.max(0, Math.min(h - 1, y)));

  for (let y = 0; y < h; y++) {
    const y0 = ym(y - 1);
    const y1 = ym(y + 1);
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const p = idx * 4;
      if (!solid[idx]) {
        // Transparent texel: flat normal AND zero alpha, so normal-map sampling
        // can never light a transparent bounding-box region (防法线发光框).
        o[p] = 128;
        o[p + 1] = 128;
        o[p + 2] = 255;
        o[p + 3] = 0;
        continue;
      }
      const x0 = xm(x - 1);
      const x1 = xm(x + 1);
      // Sobel 3x3
      const tl = lum[y0 * w + x0];
      const tc = lum[y0 * w + x];
      const tr = lum[y0 * w + x1];
      const ml = lum[y * w + x0];
      const mr = lum[y * w + x1];
      const bl = lum[y1 * w + x0];
      const bc = lum[y1 * w + x];
      const br = lum[y1 * w + x1];
      const gx = (tr + 2 * mr + br - (tl + 2 * ml + bl)) / 8;
      const gy = (bl + 2 * bc + br - (tl + 2 * tc + tr)) / 8;
      // Surface normal: (-dh/dx, +dh/dy_screen -> +up, 1)
      const nx = -gx * k;
      const ny = gy * k;
      const inv = 1 / Math.sqrt(nx * nx + ny * ny + 1);
      o[p] = Math.round((nx * inv * 0.5 + 0.5) * 255);
      o[p + 1] = Math.round((ny * inv * 0.5 + 0.5) * 255);
      o[p + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      // Preserve the diffuse alpha (solid texels keep their own coverage).
      o[p + 3] = d[p + 3];
    }
  }
  const res = document.createElement('canvas');
  res.width = w;
  res.height = h;
  const rctx = res.getContext('2d');
  if (!rctx) return null;
  rctx.putImageData(out, 0, 0);
  return res;
}

/**
 * Generates and attaches a normal map for `key` when the texture exists and
 * no normal map is attached yet. Returns true when a normal map is available.
 */
export function attachProceduralNormalMap(
  scene: Phaser.Scene,
  key: string,
  opts: NormalMapOptions = {},
): boolean {
  if (!quality.profile.normalMaps) return false;
  const textures = scene.textures;
  if (!textures.exists(key)) return false;
  if (generated.has(key)) return true;
  try {
    const tex = textures.get(key);
    if (tex.dataSource && tex.dataSource.length > 0 && tex.dataSource[0]) return true;
    const src = tex.getSourceImage() as CanvasImageSource & { width?: number; height?: number };
    const w = Math.round(src?.width ?? 0);
    const h = Math.round(src?.height ?? 0);
    const min = opts.minSize ?? 20;
    if (w < min || h < min) return false;
    // Guard against absurd sizes (HD sky panoramas etc.): cap the generated map.
    const maxDim = 1024;
    let dw = w;
    let dh = h;
    if (w > maxDim || h > maxDim) {
      const s = maxDim / Math.max(w, h);
      dw = Math.max(1, Math.round(w * s));
      dh = Math.max(1, Math.round(h * s));
    }
    const canvas = sobelNormalCanvas(src, dw, dh, opts.strength ?? 2.4, opts.wrap ?? false);
    if (!canvas) return false;
    tex.setDataSource(canvas);
    generated.add(key);
    return true;
  } catch {
    return false;
  }
}

/** Lazily generates the normal maps of core ship / enemy / boss textures. */
export function ensureCoreNormalMaps(scene: Phaser.Scene): void {
  if (!quality.profile.normalMaps) return;
  attachProceduralNormalMap(scene, 'player', { strength: 2.6 });
  for (const stats of Object.values(ENEMY_STATS)) {
    attachProceduralNormalMap(scene, stats.texture, { strength: 2.2 });
  }
  attachProceduralNormalMap(scene, 'e_hiddenTurret_awake', { strength: 2.2 });
  attachProceduralNormalMap(scene, 'boss_part', { strength: 2.6 });
  for (const stage of ALL_STAGES) {
    attachProceduralNormalMap(scene, stage.boss.texture, { strength: 2.8 });
  }
  for (const key of MINI_BOSS_HULL_KEYS) attachProceduralNormalMap(scene, key, { strength: 2.8 });
  for (const key of MINI_BOSS_TURRET_KEYS) attachProceduralNormalMap(scene, key, { strength: 2.4 });
}

/** Tileable, wrapped normal maps for the two scrolling terrain layers of a stage. */
export function ensureStageNormalMaps(scene: Phaser.Scene, stageId: string): void {
  if (!quality.profile.normalMaps) return;
  const keys = STAGE_SCROLL_KEYS[stageId];
  if (!keys) return;
  for (const key of keys) attachProceduralNormalMap(scene, key, { strength: 3.0, wrap: true });
}
