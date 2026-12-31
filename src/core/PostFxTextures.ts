import Phaser from 'phaser';
import { tex, type Ctx } from './Art';

/**
 * Small utility textures that power the Phaser 4 filter / ribbon pipeline.
 * Generated procedurally (zero external assets) and registered once per game.
 *
 *  - fx_ribbon      : 48x256 white energy ribbon. U = across the ribbon
 *                     (soft edges + hot core), V = tail (transparent) -> head
 *                     (opaque). Mesh2D ribbons tint it with their energy colour.
 *  - fx_shock_disp  : 256x256 radial displacement map for the camera
 *                     Displacement filter (R/G = outward push vector).
 *  - fx_wipe_curtain: 512x1024 cloud wall / warp light curtain for Wipe stage
 *                     transitions.
 */

const TAU = Math.PI * 2;

function ribbonTexture(scene: Phaser.Scene): void {
  const key = 'fx_ribbon';
  if (scene.textures.exists(key)) return;
  const W = 48;
  const H = 256;
  const ct = scene.textures.createCanvas(key, W, H);
  if (!ct) return;
  const ctx = ct.getContext();
  const img = ctx.createImageData(W, H);
  const d = img.data;
  for (let y = 0; y < H; y++) {
    // v: 0 = top row = tail, 1 = bottom row = head.
    const v = y / (H - 1);
    const fade = Math.pow(v, 1.35);
    for (let x = 0; x < W; x++) {
      const u = (x + 0.5) / W;
      const s = Math.sin(Math.PI * u);
      // Wide soft halo + narrow white-hot core.
      const halo = Math.pow(s, 1.5) * 0.62;
      const core = Math.pow(s, 9) * 0.55;
      const a = Math.min(1, (halo + core) * fade);
      const p = (y * W + x) * 4;
      const lift = 255; // white; colour comes from Mesh2D tint
      d[p] = lift;
      d[p + 1] = lift;
      d[p + 2] = lift;
      d[p + 3] = Math.round(a * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  ct.refresh();
}

function shockDisplacementTexture(scene: Phaser.Scene): void {
  const key = 'fx_shock_disp';
  if (scene.textures.exists(key)) return;
  const S = 192;
  const ct = scene.textures.createCanvas(key, S, S);
  if (!ct) return;
  const ctx = ct.getContext();
  const img = ctx.createImageData(S, S);
  const d = img.data;
  const half = (S - 1) / 2;
  for (let y = 0; y < S; y++) {
    const ny = (y - half) / half;
    for (let x = 0; x < S; x++) {
      const nx = (x - half) / half;
      const len = Math.hypot(nx, ny);
      const r = Math.min(1, len);
      const dirX = len > 0.0001 ? nx / len : 0;
      const dirY = len > 0.0001 ? ny / len : 0;
      // Neutral at the centre and at the border; strongest push in the middle ring.
      const ring = Math.sin(Math.PI * Math.min(1, r));
      const mag = ring * 0.5;
      const p = (y * S + x) * 4;
      d[p] = Math.round((0.5 + dirX * mag) * 255);
      d[p + 1] = Math.round((0.5 + dirY * mag) * 255);
      d[p + 2] = 128;
      d[p + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  ct.refresh();
}

function wipeCurtainTexture(scene: Phaser.Scene): void {
  const key = 'fx_wipe_curtain';
  if (scene.textures.exists(key)) return;
  tex(scene, key, 512, 1024, (c: Ctx, W: number, H: number) => {
    // Deep warp sky base
    const base = c.createLinearGradient(0, 0, 0, H);
    base.addColorStop(0, '#081a3a');
    base.addColorStop(0.45, '#123a6c');
    base.addColorStop(0.72, '#1e5f92');
    base.addColorStop(1, '#0a1c3c');
    c.fillStyle = base;
    c.fillRect(0, 0, W, H);

    // Cloud wall billows (stacked soft ellipses) — deterministic seed
    let seed = 20261231;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const palette = [
      'rgba(210,236,255,',
      'rgba(150,214,255,',
      'rgba(120,150,255,',
      'rgba(200,170,255,',
      'rgba(110,240,255,',
    ];
    c.save();
    for (let i = 0; i < 150; i++) {
      const cx = rnd() * W;
      const cy = H * (0.1 + rnd() * 0.86);
      const rx = 34 + rnd() * 120;
      const ry = 16 + rnd() * 48;
      const col = palette[Math.floor(rnd() * palette.length)];
      const a = 0.06 + rnd() * 0.16;
      c.save();
      c.translate(cx, cy);
      c.scale(1, ry / rx);
      const g = c.createRadialGradient(0, 0, 0, 0, 0, rx);
      g.addColorStop(0, `${col}${a.toFixed(3)})`);
      g.addColorStop(0.6, `${col}${(a * 0.45).toFixed(3)})`);
      g.addColorStop(1, `${col}0)`);
      c.fillStyle = g;
      c.beginPath();
      c.arc(0, 0, rx, 0, TAU);
      c.fill();
      c.restore();
    }
    c.restore();

    // Warp light curtain vertical energy bands
    for (let i = 0; i < 14; i++) {
      const x = 18 + rnd() * (W - 36);
      const w = 2 + rnd() * 12;
      const hue = rnd() < 0.5 ? '160,240,255' : (rnd() < 0.5 ? '190,170,255' : '255,225,170');
      const g = c.createLinearGradient(x - w, 0, x + w, 0);
      g.addColorStop(0, `rgba(${hue},0)`);
      g.addColorStop(0.5, `rgba(${hue},${(0.25 + rnd() * 0.3).toFixed(3)})`);
      g.addColorStop(1, `rgba(${hue},0)`);
      c.fillStyle = g;
      c.fillRect(x - w, 0, w * 2, H);
    }

    // Bright horizon flare where the curtain parts
    const flare = c.createLinearGradient(0, H * 0.42, 0, H * 0.62);
    flare.addColorStop(0, 'rgba(240,250,255,0)');
    flare.addColorStop(0.5, 'rgba(240,250,255,0.55)');
    flare.addColorStop(1, 'rgba(240,250,255,0)');
    c.fillStyle = flare;
    c.fillRect(0, H * 0.42, W, H * 0.2);

    // Vignette edges so the curtain reads as a tunnel wall
    const vg = c.createLinearGradient(0, 0, W, 0);
    vg.addColorStop(0, 'rgba(2,6,18,0.55)');
    vg.addColorStop(0.18, 'rgba(2,6,18,0)');
    vg.addColorStop(0.82, 'rgba(2,6,18,0)');
    vg.addColorStop(1, 'rgba(2,6,18,0.55)');
    c.fillStyle = vg;
    c.fillRect(0, 0, W, H);
  });
}

export function ensurePostFxTextures(scene: Phaser.Scene): void {
  ribbonTexture(scene);
  shockDisplacementTexture(scene);
  wipeCurtainTexture(scene);
}
