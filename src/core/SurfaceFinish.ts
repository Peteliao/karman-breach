import Phaser from 'phaser';
import type { Ctx } from './Art';

const TAU = Math.PI * 2;

export type SurfaceKind =
  | 'sand'
  | 'jungle'
  | 'concrete'
  | 'ocean'
  | 'ice'
  | 'basalt'
  | 'neon'
  | 'space'
  | 'marble';

export interface FinishOptions {
  surface: SurfaceKind;
  /** Fraction of chroma removed (0.20 = 20% less saturated). */
  desaturate?: number;
  /** Fraction of luminance removed (0.18 = 18% darker). */
  darken?: number;
  /** Strength of the procedural grain overlay. */
  noiseAlpha?: number;
  seed?: number;
}

export interface PropPlacement {
  x: number;
  y: number;
  scale: number;
  rotation: number;
  mirror: boolean;
  /** Slight warm/cool hue drift applied as a translucent tint. */
  tint: string;
  alpha: number;
  variant: number;
}

export function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Draw a feature at (x,y) and at wrapped neighbour offsets so a tile stays seamless. */
export function wrapXY(
  ctx: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  margin: number,
  fn: (px: number, py: number) => void,
  marginY = margin,
): void {
  const xs = [x];
  const ys = [y];
  if (x < margin) xs.push(x + w);
  if (x > w - margin) xs.push(x - w);
  if (y < marginY) ys.push(y + h);
  if (y > h - marginY) ys.push(y - h);
  for (const px of xs) for (const py of ys) fn(px, py);
}

/** Offscreen material tiles are deterministic and expensive — build each once per (kind, seed). */
const surfaceTileCache = new Map<string, HTMLCanvasElement>();

/** Feature-detect real Canvas 2D filter support (old Safari/WebView expose or ignore it silently). */
let canvasFilterSupported: boolean | null = null;
export function supportsCanvasFilter(): boolean {
  if (canvasFilterSupported !== null) return canvasFilterSupported;
  try {
    const src = document.createElement('canvas');
    src.width = 1;
    src.height = 1;
    const sc = src.getContext('2d');
    const dst = document.createElement('canvas');
    dst.width = 1;
    dst.height = 1;
    const dc = dst.getContext('2d');
    if (!sc || !dc || typeof dc.filter !== 'string') {
      canvasFilterSupported = false;
      return false;
    }
    sc.fillStyle = '#ff0000';
    sc.fillRect(0, 0, 1, 1);
    dc.filter = 'saturate(0)';
    dc.drawImage(src, 0, 0);
    const px = dc.getImageData(0, 0, 1, 1).data;
    canvasFilterSupported = Math.abs(px[0] - px[1]) < 8 && Math.abs(px[1] - px[2]) < 8;
  } catch {
    canvasFilterSupported = false;
  }
  return canvasFilterSupported;
}

/**
 * Builds a small seamless offscreen Canvas holding one biome's material grain.
 * Kept transparent so it can be composited over any painted base layer.
 */
export function makeSurfaceTile(kind: SurfaceKind, seed = 1): HTMLCanvasElement {
  const cacheKey = `${kind}:${seed}`;
  const cached = surfaceTileCache.get(cacheKey);
  if (cached) return cached;
  const S = 240;
  const canvas = document.createElement('canvas');
  canvas.width = S;
  canvas.height = S;
  const c = canvas.getContext('2d');
  if (!c) return canvas;
  const r = seeded(seed * 7919 + 13);

  const dot = (x: number, y: number, rad: number, color: string) => {
    wrapXY(c, x, y, S, S, rad + 2, (px, py) => {
      c.fillStyle = color;
      c.beginPath();
      c.arc(px, py, rad, 0, TAU);
      c.fill();
    });
  };
  const stroke = (x0: number, y0: number, x1: number, y1: number, lw: number, color: string) => {
    const m = lw + 3;
    const halfW = Math.abs(x1 - x0) / 2;
    const halfH = Math.abs(y1 - y0) / 2;
    wrapXY(c, (x0 + x1) / 2, (y0 + y1) / 2, S, S, halfW + m, (px, py) => {
      const dx = (x1 - x0) / 2;
      const dy = (y1 - y0) / 2;
      c.strokeStyle = color;
      c.lineWidth = lw;
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(px - dx, py - dy);
      c.lineTo(px + dx, py + dy);
      c.stroke();
    }, halfH + m);
  };

  switch (kind) {
    case 'sand': {
      // Fine sand grit + wind-scoured micro ripples
      for (let i = 0; i < 1600; i++) {
        const x = r() * S;
        const y = r() * S;
        const light = r() > 0.48;
        dot(x, y, 0.35 + r() * 0.85, light ? `rgba(255,224,176,${0.05 + r() * 0.1})` : `rgba(38,18,14,${0.06 + r() * 0.12})`);
      }
      for (let i = 0; i < 90; i++) {
        const x = r() * S;
        const y = r() * S;
        const len = 8 + r() * 24;
        stroke(x, y, x + len, y - len * (0.12 + r() * 0.18), 0.6 + r() * 0.8, `rgba(255,214,160,${0.04 + r() * 0.07})`);
      }
      break;
    }
    case 'jungle': {
      // Damp leaf-mould speckle + fine moss filaments
      for (let i = 0; i < 1200; i++) {
        const x = r() * S;
        const y = r() * S;
        dot(x, y, 0.5 + r() * 1.4, r() > 0.45 ? `rgba(10,32,22,${0.07 + r() * 0.13})` : `rgba(132,196,120,${0.03 + r() * 0.08})`);
      }
      for (let i = 0; i < 120; i++) {
        const x = r() * S;
        const y = r() * S;
        const a = r() * TAU;
        const len = 4 + r() * 10;
        stroke(x, y, x + Math.cos(a) * len, y + Math.sin(a) * len, 0.7, `rgba(90,170,100,${0.05 + r() * 0.08})`);
      }
      break;
    }
    case 'concrete': {
      // Brushed concrete striations, aggregate grit, seam stains
      for (let i = 0; i < 1100; i++) {
        const x = r() * S;
        const y = r() * S;
        dot(x, y, 0.4 + r() * 1.0, r() > 0.5 ? `rgba(180,196,196,${0.04 + r() * 0.08})` : `rgba(6,12,16,${0.06 + r() * 0.12})`);
      }
      for (let i = 0; i < 150; i++) {
        const x = r() * S;
        const y = r() * S;
        const len = 16 + r() * 54;
        stroke(x, y, x + len, y + (r() - 0.5) * 2, 0.5 + r() * 0.9, r() > 0.5 ? `rgba(200,214,210,${0.03 + r() * 0.06})` : `rgba(8,14,18,${0.04 + r() * 0.08})`);
      }
      // faint oil / runoff stains
      for (let i = 0; i < 12; i++) {
        const x = r() * S;
        const y = r() * S;
        const rad = 10 + r() * 24;
        wrapXY(c, x, y, S, S, rad + 4, (px, py) => {
          const g = c.createRadialGradient(px, py, 0, px, py, rad);
          g.addColorStop(0, 'rgba(6,12,16,0.14)');
          g.addColorStop(1, 'rgba(6,12,16,0)');
          c.fillStyle = g;
          c.beginPath();
          c.arc(px, py, rad, 0, TAU);
          c.fill();
        });
      }
      // hairline slab seams
      for (let i = 0; i < 3; i++) {
        const y = (i + 0.5) * (S / 3) + (r() - 0.5) * 6;
        stroke(0, y, S, y, 0.8, 'rgba(5,10,14,0.16)');
        stroke(0, y + 1.5, S, y + 1.5, 0.6, 'rgba(190,205,202,0.06)');
      }
      break;
    }
    case 'ocean': {
      // Deep-sea dark wave interference + fine spray
      for (let i = 0; i < 140; i++) {
        const x = r() * S;
        const y = r() * S;
        const len = 14 + r() * 36;
        c.beginPath();
        c.moveTo(x - len / 2, y);
        c.quadraticCurveTo(x, y + (r() - 0.5) * 6, x + len / 2, y);
        c.strokeStyle = r() > 0.62 ? `rgba(138,196,228,${0.035 + r() * 0.055})` : `rgba(2,14,32,${0.08 + r() * 0.12})`;
        c.lineWidth = 0.7 + r() * 1.2;
        c.stroke();
      }
      for (let i = 0; i < 850; i++) {
        dot(r() * S, r() * S, 0.35 + r() * 0.7, `rgba(190,228,248,${0.025 + r() * 0.06})`);
      }
      break;
    }
    case 'ice': {
      // Frosted matte grain + hairline crazing
      for (let i = 0; i < 1500; i++) {
        const x = r() * S;
        const y = r() * S;
        dot(x, y, 0.35 + r() * 1.0, r() > 0.5 ? `rgba(255,255,255,${0.05 + r() * 0.1})` : `rgba(28,66,100,${0.04 + r() * 0.09})`);
      }
      for (let i = 0; i < 65; i++) {
        let x = r() * S;
        let y = r() * S;
        let a = r() * TAU;
        for (let k = 0; k < 3; k++) {
          const nx = x + Math.cos(a) * (6 + r() * 12);
          const ny = y + Math.sin(a) * (6 + r() * 12);
          stroke(x, y, nx, ny, 0.55 + r() * 0.5, `rgba(22,62,96,${0.07 + r() * 0.08})`);
          x = nx;
          y = ny;
          a += (r() - 0.5) * 1.4;
        }
      }
      break;
    }
    case 'basalt': {
      // Volcanic ash grit + porous pitting + soot blotches
      for (let i = 0; i < 1400; i++) {
        const x = r() * S;
        const y = r() * S;
        dot(x, y, 0.4 + r() * 1.1, r() > 0.72 ? `rgba(255,132,60,${0.03 + r() * 0.06})` : `rgba(3,2,5,${0.1 + r() * 0.18})`);
      }
      for (let i = 0; i < 70; i++) {
        const x = r() * S;
        const y = r() * S;
        const rad = 1.2 + r() * 3.2;
        wrapXY(c, x, y, S, S, rad + 3, (px, py) => {
          c.fillStyle = 'rgba(2,2,4,0.34)';
          c.beginPath();
          c.ellipse(px, py, rad, rad * (0.6 + r() * 0.5), r() * TAU, 0, TAU);
          c.fill();
          c.strokeStyle = 'rgba(120,86,74,0.08)';
          c.lineWidth = 0.6;
          c.stroke();
        });
      }
      break;
    }
    case 'neon': {
      // Rain-slick asphalt grain + faint horizontal CRT-style scan micro lines
      for (let i = 0; i < 900; i++) {
        dot(r() * S, r() * S, 0.4 + r() * 0.8, r() > 0.5 ? `rgba(120,190,255,${0.03 + r() * 0.06})` : `rgba(2,2,12,${0.07 + r() * 0.12})`);
      }
      for (let y = 0; y < S; y += 4) {
        stroke(0, y, S, y, 0.5, 'rgba(2,4,16,0.06)');
      }
      break;
    }
    case 'space': {
      // Subtle photographic film grain + fine cosmic dust
      for (let i = 0; i < 1100; i++) {
        dot(r() * S, r() * S, 0.3 + r() * 0.65, r() > 0.5 ? `rgba(190,180,255,${0.025 + r() * 0.055})` : `rgba(2,2,12,${0.04 + r() * 0.09})`);
      }
      break;
    }
    case 'marble': {
      // Veined marble dust + warm sunlit speckle
      for (let i = 0; i < 1000; i++) {
        dot(r() * S, r() * S, 0.35 + r() * 0.9, r() > 0.5 ? `rgba(255,246,222,${0.04 + r() * 0.08})` : `rgba(60,78,112,${0.03 + r() * 0.07})`);
      }
      for (let i = 0; i < 24; i++) {
        let x = r() * S;
        let y = r() * S;
        for (let k = 0; k < 4; k++) {
          const nx = x + 10 + r() * 20;
          const ny = y + (r() - 0.5) * 14;
          stroke(x, y, nx, ny, 0.45 + r() * 0.5, `rgba(84,102,136,${0.045 + r() * 0.05})`);
          x = nx;
          y = ny;
        }
      }
      break;
    }
  }
  surfaceTileCache.set(cacheKey, canvas);
  return canvas;
}

/**
 * Applies a global 30° upper-left light bias, desaturation/brightness reduction,
 * and an offscreen procedural material noise layer to an existing canvas texture.
 */
export function applySurfaceFinish(scene: Phaser.Scene, key: string, opts: FinishOptions): void {
  const texture = scene.textures.get(key);
  if (!(texture instanceof Phaser.Textures.CanvasTexture)) return;
  const ctx = texture.context;
  const w = texture.width;
  const h = texture.height;
  const desat = opts.desaturate ?? 0.2;
  const darken = opts.darken ?? 0.18;

  // 1. Film-grade desaturation + brightness reduction, preserving alpha.
  const source = ctx.canvas;
  const tmp = document.createElement('canvas');
  tmp.width = w;
  tmp.height = h;
  const tc = tmp.getContext('2d');
  if (tc) {
    tc.drawImage(source, 0, 0);
    ctx.save();
    ctx.globalCompositeOperation = 'source-atop';
    if (supportsCanvasFilter()) {
      // GPU path: single filtered pass composited back onto existing alpha.
      ctx.filter = `saturate(${Math.max(0, 1 - desat)}) brightness(${Math.max(0, 1 - darken)})`;
      ctx.drawImage(tmp, 0, 0);
    } else {
      // Fallback for old Safari/WebView that ignore ctx.filter: saturation blend + black source-atop.
      tc.globalCompositeOperation = 'saturation';
      tc.fillStyle = `rgba(128,128,128,${Math.max(0, Math.min(1, desat))})`;
      tc.fillRect(0, 0, w, h);
      ctx.drawImage(tmp, 0, 0);
      ctx.fillStyle = `rgba(0,0,0,${Math.max(0, Math.min(1, darken))})`;
      ctx.fillRect(0, 0, w, h);
    }
    ctx.restore();
  }

  // 2. Unified ambient light: upper-left 30° warm lift, lower-right cool falloff.
  ctx.save();
  const light = ctx.createLinearGradient(0, 0, w, h);
  light.addColorStop(0, 'rgba(255,242,218,0.055)');
  light.addColorStop(0.45, 'rgba(255,242,218,0)');
  light.addColorStop(1, 'rgba(4,8,20,0.11)');
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();

  // 3. Offscreen Canvas procedural material noise, tiled seamlessly.
  const tile = makeSurfaceTile(opts.surface, opts.seed ?? 1);
  const pattern = ctx.createPattern(tile, 'repeat');
  if (pattern) {
    ctx.save();
    ctx.globalAlpha = opts.noiseAlpha ?? 0.85;
    ctx.fillStyle = pattern;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }
  texture.refresh();
}

/** Soft, feathered directional shadow — light comes from upper-left 30°. */
export function softShadow(
  ctx: Ctx,
  x: number,
  y: number,
  rx: number,
  ry: number,
  alpha = 0.34,
  rotation = 0,
): void {
  ctx.save();
  ctx.translate(x + 12, y + 18);
  ctx.rotate(rotation);
  ctx.scale(1, ry / Math.max(1, rx));
  const g = ctx.createRadialGradient(0, 0, rx * 0.12, 0, 0, rx);
  g.addColorStop(0, `rgba(4,6,14,${alpha})`);
  g.addColorStop(0.52, `rgba(4,6,14,${alpha * 0.62})`);
  g.addColorStop(1, 'rgba(4,6,14,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, rx, 0, TAU);
  ctx.fill();
  ctx.restore();
}

/**
 * Generates small organic clusters instead of uniformly scattered stamps.
 * Each prop gets rotation, horizontal mirror, 0.75~1.25 scale and subtle hue drift.
 */
export function clusterProps(
  r: () => number,
  opts: {
    clusters: number;
    perCluster: [number, number];
    x: [number, number];
    y: [number, number];
    radius: [number, number];
    variants: number;
    tintWarm?: string;
    tintCool?: string;
  },
): PropPlacement[] {
  const out: PropPlacement[] = [];
  const warm = opts.tintWarm ?? 'rgba(255,226,180,0.08)';
  const cool = opts.tintCool ?? 'rgba(28,42,68,0.10)';
  for (let i = 0; i < opts.clusters; i++) {
    const cx = opts.x[0] + r() * (opts.x[1] - opts.x[0]);
    const cy = opts.y[0] + r() * (opts.y[1] - opts.y[0]);
    const n = opts.perCluster[0] + Math.floor(r() * (opts.perCluster[1] - opts.perCluster[0] + 1));
    const clusterVariant = Math.floor(r() * opts.variants);
    for (let k = 0; k < n; k++) {
      const a = r() * TAU;
      const dist = (0.15 + r() * 0.85) * (opts.radius[0] + r() * (opts.radius[1] - opts.radius[0]));
      out.push({
        x: cx + Math.cos(a) * dist,
        y: cy + Math.sin(a) * dist * 0.8,
        scale: 0.75 + r() * 0.5,
        rotation: (r() - 0.5) * 0.5,
        mirror: r() > 0.5,
        tint: r() > 0.45 ? warm : cool,
        alpha: 0.78 + r() * 0.22,
        variant: r() > 0.55 ? clusterVariant : Math.floor(r() * opts.variants),
      });
    }
  }
  return out;
}

/** Runs a prop draw callback inside a jittered transform, restoring state afterwards. */
export function placeProp(
  ctx: Ctx,
  p: PropPlacement,
  draw: (variant: number) => void,
  wrap?: (fn: (dy: number) => void, margin: number) => void,
): void {
  const run = (dy: number) => {
    ctx.save();
    ctx.translate(p.x, p.y + dy);
    ctx.rotate(p.rotation);
    ctx.scale(p.mirror ? -p.scale : p.scale, p.scale);
    ctx.globalAlpha *= p.alpha;
    draw(p.variant);
    ctx.restore();
  };
  if (wrap) wrap((dy) => run(dy), 130);
  else run(0);
}
