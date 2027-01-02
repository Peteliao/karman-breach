import Phaser from 'phaser';
import { circle, glowHex, lgrad, line, poly, rgrad, rr, star, tex, type Ctx } from './Art';
import {
  applySurfaceFinish,
  clusterProps,
  placeProp,
  seeded,
  softShadow,
  wrapXY,
  type PropPlacement,
  type SurfaceKind,
} from './SurfaceFinish';

const W = 540;
const H = 960;
const TAU = Math.PI * 2;

function rnd(seed: number): () => number {
  return seeded(seed);
}

/** Draw something at y and also at y±height so vertical tiling stays seamless. */
function wrapY(_ctx: Ctx, y: number, fn: (dy: number) => void, margin = 150): void {
  fn(0);
  if (y < margin) fn(H);
  if (y > H - margin) fn(-H);
}

function softCloud(ctx: Ctx, x: number, y: number, rx: number, ry: number, color: string, alpha: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, ry / Math.max(1, rx));
  ctx.fillStyle = rgrad(ctx, 0, 0, 0, rx, [
    [0, color.replace(/[\d.]+\)$/, `${alpha})`)],
    [0.55, color.replace(/[\d.]+\)$/, `${alpha * 0.55})`)],
    [1, color.replace(/[\d.]+\)$/, '0)')],
  ]);
  ctx.beginPath();
  ctx.arc(0, 0, rx, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function bgGradient(ctx: Ctx, top: string, mid: string, bottom: string, midPos = 0.5): void {
  ctx.fillStyle = lgrad(ctx, 0, 0, 0, H, [
    [0, top],
    [midPos, mid],
    [1, bottom],
  ]);
  ctx.fillRect(0, 0, W, H);
}

function periodicX(y: number, cx: number, a1: number, f1: number, p1: number, a2 = 0, f2 = 2, p2 = 0): number {
  return cx + a1 * Math.sin((f1 * TAU * y) / H + p1) + a2 * Math.sin((f2 * TAU * y) / H + p2);
}

function livePath(
  ctx: Ctx,
  fn: (y: number) => number,
  color: string | CanvasGradient,
  width: number,
  extra = 20,
  alpha = 1,
): void {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  for (let y = -extra; y <= H + extra; y += 12) {
    const x = fn(y);
    if (y === -extra) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.restore();
}

/** Soft matte polygon with upper-left rim light and lower-right inner shade — no cartoon outline. */
function mattePoly(
  ctx: Ctx,
  pts: number[],
  fill: string | CanvasGradient,
  rim = 'rgba(255,238,210,0.14)',
  shade = 'rgba(6,10,20,0.16)',
): void {
  poly(ctx, pts, fill);
  ctx.save();
  ctx.lineWidth = 1.1;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const n = pts.length / 2;
  // Upper-left facing segments get a soft light rim; lower-right get a soft shade.
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const x0 = pts[i * 2];
    const y0 = pts[i * 2 + 1];
    const x1 = pts[j * 2];
    const y1 = pts[j * 2 + 1];
    const nx = y1 - y0;
    const ny = -(x1 - x0);
    const len = Math.hypot(nx, ny) || 1;
    const light = (nx / len) * -0.7 + (ny / len) * -0.7;
    ctx.strokeStyle = light > 0 ? rim : shade;
    ctx.globalAlpha = Math.min(0.9, Math.abs(light) * 0.9);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
  }
  ctx.restore();
}

function matteRect(
  ctx: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  rad: number,
  fill: string | CanvasGradient,
  rim = 'rgba(255,238,210,0.13)',
): void {
  rr(ctx, x, y, w, h, rad);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.save();
  ctx.strokeStyle = rim;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x + rad, y + 0.5);
  ctx.lineTo(x + w - rad, y + 0.5);
  ctx.moveTo(x + 0.5, y + rad);
  ctx.lineTo(x + 0.5, y + h - rad);
  ctx.stroke();
  ctx.restore();
}

function finish(scene: Phaser.Scene, key: string, surface: SurfaceKind, seed: number, opts?: {
  desaturate?: number;
  darken?: number;
  noiseAlpha?: number;
}): void {
  applySurfaceFinish(scene, key, {
    surface,
    seed,
    desaturate: opts?.desaturate ?? 0.2,
    darken: opts?.darken ?? 0.18,
    noiseAlpha: opts?.noiseAlpha ?? 0.85,
  });
}

/* ================================================================== */
/*  STAGE 1 — DESERT OUTPOST                                           */
/* ================================================================== */

function drawDesertPillar(c: Ctx, variant: number): void {
  softShadow(c, 0, 20, 38, 16, 0.36);
  if (variant === 0) {
    // Broken triple-column cluster
    matteRect(c, -32, 16, 64, 12, 2, '#8c6b55');
    for (const [ox, h] of [[-18, 34], [0, 50], [18, 24]] as [number, number][]) {
      const g = lgrad(c, ox - 6, 0, ox + 6, 0, [[0, '#bfa083'], [0.5, '#a07c62'], [1, '#6f5547']]);
      matteRect(c, ox - 6, 16 - h, 12, h, 2, g);
      matteRect(c, ox - 8, 12 - h, 16, 5, 2, '#b79576');
    }
    // weathered glyph
    line(c, -3, 8, 3, 8, 'rgba(255,214,158,0.35)', 1.4);
    line(c, 0, 3, 0, 13, 'rgba(255,214,158,0.35)', 1.4);
  } else if (variant === 1) {
    // Leaning fractured obelisk
    c.rotate(-0.14);
    mattePoly(c, [-16, 20, -12, -34, 2, -52, 14, -30, 17, 20], lgrad(c, -16, -50, 17, 20, [[0, '#c3a182'], [0.55, '#8f6c55'], [1, '#5d463d']]));
    for (let k = -2; k <= 2; k++) line(c, -10, k * 11, 10, k * 11 - 2, 'rgba(60,38,32,0.2)', 1.2);
  } else if (variant === 2) {
    // Collapsed lintel + sand drift
    mattePoly(c, [-34, 14, -28, 0, 20, -4, 34, 8, 28, 20, -26, 18], '#9a7a62');
    matteRect(c, -14, -14, 12, 24, 2, '#b39274');
    softCloud(c, 10, 16, 38, 10, 'rgba(226,176,122,0.55)', 0.5);
  } else {
    // Half-buried carved stele
    mattePoly(c, [-18, 18, -15, -26, 0, -36, 16, -24, 18, 18], '#92725d');
    line(c, -8, -12, 8, -12, 'rgba(255,214,158,0.35)', 1.6);
    line(c, 0, -20, 0, 4, 'rgba(255,214,158,0.3)', 1.6);
    softCloud(c, 0, 16, 34, 9, 'rgba(220,168,112,0.6)', 0.55);
  }
}

function drawDesertBoulder(c: Ctx, variant: number): void {
  softShadow(c, 0, 8, 26, 12, 0.35);
  if (variant === 0) {
    mattePoly(c, [-22, 10, -18, -12, -4, -21, 14, -15, 22, 4, 12, 14, -12, 14], lgrad(c, -20, -20, 20, 14, [[0, '#a68366'], [0.5, '#7c5f4f'], [1, '#50403c']]));
    mattePoly(c, [-14, -10, -4, -18, 8, -12, -2, -4], 'rgba(232,190,142,0.18)');
  } else if (variant === 1) {
    // Layered wind-carved mushroom rock
    mattePoly(c, [-12, 14, -8, -6, 8, -6, 12, 14], '#74594a');
    mattePoly(c, [-24, -6, -18, -18, 16, -20, 25, -6, 12, 0, -14, 0], '#a8866b');
    line(c, -18, -10, 18, -12, 'rgba(255,220,172,0.22)', 1.2);
  } else if (variant === 2) {
    // Weathered flat slab
    mattePoly(c, [-28, 8, -22, -4, 22, -6, 28, 8, 16, 14, -18, 13], '#8d6f5b');
    softCloud(c, -12, 10, 24, 7, 'rgba(214,162,108,0.55)', 0.45);
  } else {
    // Cluster of small stones
    for (const [ox, oy, s] of [[-12, 4, 1], [5, -2, 1.2], [16, 8, 0.75]] as [number, number, number][]) {
      mattePoly(c, [ox - 9 * s, oy + 5 * s, ox - 6 * s, oy - 7 * s, ox + 5 * s, oy - 9 * s, ox + 9 * s, oy + 4 * s], '#8f705c');
    }
  }
}

function drawDesertWreck(c: Ctx, variant: number): void {
  softShadow(c, 0, 12, 44, 18, 0.38);
  if (variant === 0) {
    // Abandoned tank hull, turret blown off
    mattePoly(c, [-34, 12, -28, -8, 22, -10, 34, 2, 28, 14, -26, 14], lgrad(c, -30, -10, 30, 14, [[0, '#9a8a68'], [0.5, '#6e6750'], [1, '#3d3d38']]));
    for (const x of [-24, -10, 4, 18]) rr(c, x, 12, 11, 8, 2), (c.fillStyle = '#3b3735', c.fill());
    matteRect(c, -14, -18, 24, 10, 4, '#7a7358');
    rr(c, 8, -16, 26, 4, 2), (c.fillStyle = '#5a5348', c.fill());
    glowHex(c, -18, 4, 8, 0xd8763a, 0.28);
  } else if (variant === 1) {
    // Half-buried truck frame + wheel
    matteRect(c, -28, -4, 48, 16, 3, '#776c57');
    matteRect(c, 12, -16, 18, 14, 3, '#8d7c5d');
    circle(c, -14, 12, 8, '#383433', 'rgba(190,165,135,0.18)', 1);
    circle(c, 16, 12, 8, '#383433', 'rgba(190,165,135,0.18)', 1);
    softCloud(c, 0, 13, 44, 10, 'rgba(220,168,112,0.6)', 0.5);
  } else {
    // Rusted fuel drum cluster
    for (const [ox, oy, tilt] of [[-12, 4, 0.3], [8, 2, -0.2], [0, -12, 1.2]] as [number, number, number][]) {
      c.save();
      c.translate(ox, oy);
      c.rotate(tilt);
      matteRect(c, -7, -12, 14, 24, 4, lgrad(c, -7, 0, 7, 0, [[0, '#a87a54'], [0.6, '#7b5a46'], [1, '#4f3f3c']]));
      line(c, -6, -3, 6, -3, 'rgba(255,214,158,0.2)', 1);
      line(c, -6, 6, 6, 6, 'rgba(255,214,158,0.2)', 1);
      c.restore();
    }
  }
}

function drawDesertCrater(c: Ctx, variant: number): void {
  const rx = variant === 0 ? 42 : variant === 1 ? 30 : 52;
  const ry = rx * 0.46;
  softCloud(c, 0, 4, rx * 1.5, ry * 1.7, 'rgba(52,30,28,0.45)', 0.5);
  c.save();
  c.fillStyle = rgrad(c, 0, 0, rx * 0.1, rx, [
    [0, 'rgba(44,25,24,0.65)'],
    [0.55, 'rgba(92,58,44,0.45)'],
    [0.85, 'rgba(220,170,116,0.22)'],
    [1, 'rgba(220,170,116,0)'],
  ]);
  c.beginPath();
  c.ellipse(0, 0, rx, ry, 0, 0, TAU);
  c.fill();
  c.strokeStyle = 'rgba(240,194,138,0.2)';
  c.lineWidth = 2;
  c.beginPath();
  c.ellipse(-2, -2, rx * 0.9, ry * 0.85, 0, Math.PI * 0.95, Math.PI * 1.9);
  c.stroke();
  c.restore();
  for (let k = 0; k < 4 + variant; k++) {
    const a = (k / (4 + variant)) * TAU + 0.4;
    const d = rx * (0.85 + (k % 2) * 0.22);
    const s = 3 + (k % 3) * 2;
    mattePoly(c, [Math.cos(a) * d - s, Math.sin(a) * d * 0.5 + s * 0.5, Math.cos(a) * d - s * 0.4, Math.sin(a) * d * 0.5 - s, Math.cos(a) * d + s, Math.sin(a) * d * 0.5 + s * 0.4], '#8d6c58');
  }
}

function stage1(scene: Phaser.Scene): void {
  tex(scene, 's1_far', W, H, (c) => {
    bgGradient(c, '#4a262c', '#915031', '#4a262c', 0.52);
    glowHex(c, 270, 360, 260, 0xffb347, 0.2);
    glowHex(c, 270, 760, 300, 0xff8a3c, 0.1);
    const r = rnd(101);
    for (let i = 0; i < 9; i++) {
      const y = (i + 0.3) * (H / 9) + (r() - 0.5) * 40;
      const amp = 30 + r() * 30;
      const ph = r() * TAU;
      const dark = i % 2 === 0;
      livePath(c, (yy) => 270 + Math.sin((yy / H) * TAU * 2 + ph) * 170 + Math.sin((yy / H) * TAU * 3 + ph * 2) * 40, dark ? 'rgba(56,26,32,0.32)' : 'rgba(230,155,88,0.16)', 46 + r() * 40, 80);
      softCloud(c, 90 + r() * 360, y, 160 + r() * 100, 50 + amp, dark ? 'rgba(48,22,28,0.45)' : 'rgba(245,175,100,0.28)', 0.3);
    }
    // distant mesa silhouettes (soft, no outline)
    for (let i = 0; i < 6; i++) {
      const x = 50 + r() * 440;
      const y = 60 + i * 150 + r() * 40;
      const mw = 80 + r() * 90;
      mattePoly(c, [x - mw / 2, y + 24, x - mw * 0.35, y - 16, x + mw * 0.3, y - 16, x + mw / 2, y + 24], 'rgba(74,40,40,0.38)', 'rgba(255,205,150,0.12)', 'rgba(20,10,14,0.1)');
    }
    for (let i = 0; i < 34; i++) {
      const x = r() * W;
      const y = r() * H;
      const len = 50 + r() * 130;
      line(c, x, y, x + len, y - len * 0.22, 'rgba(255,200,140,0.13)', 1.1 + r());
    }
  });
  finish(scene, 's1_far', 'sand', 101, { desaturate: 0.24, darken: 0.2, noiseAlpha: 0.5 });

  tex(scene, 's1_near', W, H, (c) => {
    const r = rnd(102);
    c.fillStyle = lgrad(c, 0, 0, 0, H, [[0, 'rgba(145,80,42,0.28)'], [0.5, 'rgba(186,108,58,0.14)'], [1, 'rgba(145,80,42,0.28)']]);
    c.fillRect(0, 0, W, H);
    for (let i = 0; i < 6; i++) {
      const y = 80 + i * 165 + r() * 30;
      const ph = r() * TAU;
      wrapY(c, y, (dy) => {
        softCloud(c, 120 + r() * 300, y + dy, 220, 70, i % 2 ? 'rgba(235,156,86,0.28)' : 'rgba(66,30,28,0.38)', 0.5);
        c.save();
        c.globalAlpha = 0.22;
        c.strokeStyle = i % 2 ? '#ffbf7a' : '#34171a';
        c.lineWidth = 4;
        c.beginPath();
        for (let x = -30; x <= W + 30; x += 20) {
          const yy = y + dy + Math.sin((x / W) * TAU * 1.4 + ph) * 34 + Math.sin(x * 0.03 + ph) * 8;
          if (x === -30) c.moveTo(x, yy);
          else c.lineTo(x, yy);
        }
        c.stroke();
        c.restore();
      }, 90);
    }
    const river = (y: number) => periodicX(y, 300, 130, 1, 0.8, 36, 2, 1.2);
    livePath(c, river, 'rgba(48,24,26,0.52)', 50);
    livePath(c, river, 'rgba(118,64,44,0.5)', 34);
    livePath(c, (y) => river(y) - 6, 'rgba(255,170,100,0.1)', 4);

    // sand ripple clusters
    for (let cl = 0; cl < 10; cl++) {
      const cx = r() * W;
      const cy = r() * H;
      for (let k = 0; k < 9; k++) {
        const x = cx + (r() - 0.5) * 110;
        const y = cy + (r() - 0.5) * 72;
        const len = 22 + r() * 52;
        const bend = (r() - 0.5) * 12;
        wrapY(c, y, (dy) => {
          c.beginPath();
          c.moveTo(x - len / 2, y + dy);
          c.quadraticCurveTo(x, y + dy + bend, x + len / 2, y + dy - bend * 0.3);
          c.strokeStyle = r() > 0.45 ? 'rgba(255,196,130,0.15)' : 'rgba(44,20,24,0.22)';
          c.lineWidth = 1 + r() * 1.1;
          c.stroke();
        }, 30);
      }
    }

    // tyre tracks
    for (const off of [-9, 9]) {
      livePath(c, (y) => periodicX(y, 270, 70, 1, 2.2, 20, 2, 0.4) + off, 'rgba(35,18,20,0.2)', 3, 10);
    }

    // Four prop families laid out in small clusters with jitter
    const props = clusterProps(r, {
      clusters: 8,
      perCluster: [2, 4],
      x: [36, W - 36],
      y: [40, H - 40],
      radius: [26, 62],
      variants: 4,
      tintWarm: 'rgba(255,220,170,0.07)',
      tintCool: 'rgba(50,28,28,0.08)',
    });
    for (const p of props) {
      placeProp(c, p, (v) => (v % 4 === 0 ? drawDesertPillar(c, Math.floor(p.x + p.y) % 4) : v % 4 === 1 ? drawDesertBoulder(c, Math.floor(p.scale * 7) % 4) : v % 4 === 2 ? drawDesertWreck(c, Math.floor(p.x / 3) % 3) : drawDesertCrater(c, Math.floor(p.y / 4) % 3)), (cb, m) => wrapY(c, p.y, cb, m));
    }
    // scattered small debris clusters
    for (let cl = 0; cl < 6; cl++) {
      const cx = r() * W;
      const cy = r() * H;
      for (let k = 0; k < 5; k++) {
        const x = cx + (r() - 0.5) * 54;
        const y = cy + (r() - 0.5) * 40;
        wrapY(c, y, (dy) => {
          rr(c, x, y + dy, 6 + r() * 8, 3 + r() * 2, 1.2);
          c.fillStyle = 'rgba(46,28,28,0.5)';
          c.fill();
        }, 20);
      }
    }
  });
  finish(scene, 's1_near', 'sand', 102, { desaturate: 0.22, darken: 0.18 });

  // ---- L2 midground: abandoned outpost, radar towers, wind-scoured mesas ----
  tex(scene, 's1_mid', W, H, (c) => {
    const r = rnd(103);
    // Warm sand-haze shelves between far dunes and the main battlefield.
    for (let i = 0; i < 7; i++) {
      const y = 65 + i * 140 + (r() - 0.5) * 30;
      wrapY(c, y, (dy) => {
        softCloud(c, 60 + r() * 420, y + dy, 210 + r() * 80, 46, 'rgba(246,178,104,0.20)', 0.42);
        softCloud(c, 60 + r() * 420, y + dy + 18, 190, 34, 'rgba(56,26,26,0.32)', 0.38);
      }, 90);
    }
    // Layered wind-eroded ridge silhouettes (seamless vertically).
    for (let i = 0; i < 5; i++) {
      const y = 95 + i * 195 + r() * 35;
      const ph = r() * TAU;
      wrapY(c, y, (dy) => {
        c.beginPath();
        c.moveTo(0, y + dy + 42);
        for (let x = 0; x <= W; x += 18) {
          const crest = Math.sin((x / W) * TAU + ph) * 22 + Math.sin(x * 0.021 + ph * 1.7) * 9;
          c.lineTo(x, y + dy + crest);
        }
        c.lineTo(W, y + dy + 60);
        c.closePath();
        c.fillStyle = i % 2 ? 'rgba(86,44,38,0.40)' : 'rgba(122,62,44,0.34)';
        c.fill();
        c.strokeStyle = 'rgba(255,200,138,0.20)';
        c.lineWidth = 1.4;
        c.stroke();
      }, 100);
    }
    // Abandoned military outpost structures: hangars, fuel silos, radar masts.
    for (let i = 0; i < 6; i++) {
      const side = i % 2 === 0 ? 40 + r() * 115 : W - 155 + r() * 115;
      const y = 120 + i * 140 + r() * 40;
      wrapY(c, y, (dy) => {
        const yy = y + dy;
        if (i % 3 === 0) {
          // Radar mast + tilted dish
          matteRect(c, side + 18, yy - 44, 7, 62, 2, '#4a2a26', 'rgba(255,205,150,0.28)');
          c.save();
          c.translate(side + 22, yy - 44);
          c.rotate(-0.45);
          c.strokeStyle = 'rgba(255,208,154,0.32)';
          c.lineWidth = 2;
          c.beginPath();
          c.ellipse(0, 0, 19, 7, 0, 0, TAU);
          c.stroke();
          c.restore();
          c.fillStyle = 'rgba(255,170,96,0.55)';
          c.beginPath();
          c.arc(side + 22, yy - 44, 2.2, 0, TAU);
          c.fill();
        } else if (i % 3 === 1) {
          // Half-buried hangar with ribbed roof
          mattePoly(c, [side - 12, yy + 18, side + 4, yy - 22, side + 86, yy - 22, side + 102, yy + 18], '#5e322a', 'rgba(255,206,150,0.24)', 'rgba(28,12,14,0.32)');
          c.strokeStyle = 'rgba(38,18,18,0.38)';
          c.lineWidth = 1.5;
          for (let k = 1; k < 4; k++) {
            const x = side - 12 + k * 28;
            c.beginPath();
            c.moveTo(x, yy + 16);
            c.lineTo(x + 12, yy - 20);
            c.stroke();
          }
        } else {
          // Twin fuel silos + pipe bridge
          for (const ox of [0, 30]) {
            matteRect(c, side + ox, yy - 30, 24, 48, 8, '#58302a', 'rgba(255,202,146,0.26)');
            c.strokeStyle = 'rgba(255,202,146,0.18)';
            c.lineWidth = 1;
            c.beginPath();
            c.arc(side + ox + 12, yy - 30, 10, Math.PI, TAU);
            c.stroke();
          }
          c.strokeStyle = 'rgba(64,32,28,0.6)';
          c.lineWidth = 3;
          c.beginPath();
          c.moveTo(side + 24, yy - 12);
          c.lineTo(side + 30, yy - 12);
          c.stroke();
        }
        // Sand drift banking against the base of the structure.
        softCloud(c, side + 42, yy + 22, 70, 16, 'rgba(220,146,88,0.42)', 0.42);
      }, 110);
    }
    // Wind-carved diagonal sand streaks
    for (let i = 0; i < 28; i++) {
      const x = r() * W;
      const y = r() * H;
      wrapY(c, y, (dy) => {
        line(c, x, y + dy, x + 50 + r() * 90, y + dy + 12 + r() * 18, 'rgba(255,214,158,0.13)', 0.9 + r());
      }, 35);
    }
  });
  finish(scene, 's1_mid', 'sand', 103, { desaturate: 0.25, darken: 0.22, noiseAlpha: 0.45 });

  // ---- L4 foreground: fast-passing edge rocks, dune crests, broken struts ----
  // Left transparent on purpose: only silhouettes near screen edges plus faint
  // speed streaks, so player hitbox and enemy bullets stay unobstructed.
  tex(scene, 's1_fore', W, H, (c) => {
    const r = rnd(104);
    for (let i = 0; i < 8; i++) {
      const left = i % 2 === 0;
      const y = 60 + i * 118 + r() * 45;
      wrapY(c, y, (dy) => {
        const yy = y + dy;
        const reach = 70 + r() * 62;
        const edge = left ? -8 : W + 8;
        const s = left ? 1 : -1;
        c.beginPath();
        c.moveTo(edge, yy - 42);
        c.lineTo(edge + s * reach * 0.42, yy - 26);
        c.lineTo(edge + s * reach, yy + 6);
        c.lineTo(edge + s * reach * 0.55, yy + 34);
        c.lineTo(edge, yy + 46);
        c.closePath();
        c.fillStyle = 'rgba(38,18,18,0.68)';
        c.fill();
        c.strokeStyle = 'rgba(255,194,124,0.34)';
        c.lineWidth = 1.6;
        c.beginPath();
        c.moveTo(edge + s * reach * 0.42, yy - 26);
        c.lineTo(edge + s * reach, yy + 6);
        c.stroke();
        // Jagged shard / broken rebar growing out of the foreground rock.
        if (i % 3 === 1) {
          c.strokeStyle = 'rgba(48,24,22,0.78)';
          c.lineWidth = 3.4;
          c.beginPath();
          c.moveTo(edge + s * reach * 0.5, yy - 12);
          c.lineTo(edge + s * reach * 0.68, yy - 56);
          c.lineTo(edge + s * reach * 0.52, yy - 74);
          c.stroke();
        }
      }, 95);
    }
    // Very faint fast dust ribbons crossing the centre for flight-speed cues.
    for (let i = 0; i < 14; i++) {
      const x = r() * W;
      const y = r() * H;
      wrapY(c, y, (dy) => {
        line(c, x, y + dy, x + 110 + r() * 130, y + dy + 16, 'rgba(255,214,160,0.07)', 1.6);
      }, 30);
    }
  });
}

/* ================================================================== */
/*  STAGE 2 — JUNGLE RUINS                                             */
/* ================================================================== */

function drawJunglePlatform(c: Ctx, variant: number): void {
  const pw = variant === 0 ? 110 : variant === 1 ? 86 : 98;
  const ph = variant === 0 ? 68 : variant === 1 ? 96 : 76;
  softShadow(c, 0, 0, pw * 0.62, ph * 0.55, 0.36);
  matteRect(c, -pw / 2, -ph / 2, pw, ph, 6, lgrad(c, -pw / 2, -ph / 2, pw / 2, ph / 2, [[0, '#82907a'], [0.5, '#57695a'], [1, '#2f3f38']]));
  if (variant === 0) {
    c.strokeStyle = 'rgba(255,210,110,0.5)';
    c.lineWidth = 1.6;
    c.beginPath();
    c.arc(0, 0, Math.min(pw, ph) * 0.3, 0, TAU);
    c.stroke();
    star(c, 0, 0, 8, 11, 5, 'rgba(255,190,90,0.62)');
  } else if (variant === 1) {
    for (let k = -1; k <= 1; k++) line(c, -pw * 0.3, k * 18, pw * 0.3, k * 18, 'rgba(20,38,28,0.28)', 1.4);
    softCloud(c, -pw * 0.25, -ph * 0.25, 24, 12, 'rgba(72,150,74,0.65)', 0.5);
  } else {
    matteRect(c, -pw * 0.32, -ph * 0.2, pw * 0.64, ph * 0.4, 4, 'rgba(155,166,140,0.35)');
    c.strokeStyle = 'rgba(255,210,110,0.4)';
    c.lineWidth = 1.4;
    c.strokeRect(-pw * 0.26, -ph * 0.14, pw * 0.52, ph * 0.28);
  }
  for (let k = 0; k < 4; k++) {
    softCloud(c, (rnd(210 + variant * 7 + k)() - 0.5) * pw * 0.8, (rnd(220 + variant * 7 + k)() - 0.5) * ph * 0.8, 14 + rnd(230 + k)() * 16, 7 + rnd(240 + k)() * 7, 'rgba(70,148,72,0.6)', 0.45);
  }
}

function drawJungleColumn(c: Ctx, variant: number): void {
  softShadow(c, 0, 6, 24, 12, 0.34);
  if (variant === 0) {
    circle(c, 0, 0, 13, lgrad(c, -13, -13, 13, 13, [[0, '#9caa90'], [0.5, '#5e6d58'], [1, '#314037']]), 'rgba(8,24,18,0.2)', 1);
    circle(c, 0, 0, 6, '#ffd76a', 'rgba(74,58,24,0.35)', 1);
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * TAU;
      line(c, Math.cos(a) * 8, Math.sin(a) * 8, Math.cos(a) * 14, Math.sin(a) * 14, 'rgba(197,210,180,0.42)', 1.1);
    }
  } else if (variant === 1) {
    matteRect(c, -9, -22, 18, 42, 3, lgrad(c, -9, 0, 9, 0, [[0, '#98a68c'], [0.5, '#5c6b58'], [1, '#2f3d36']]));
    matteRect(c, -12, -26, 24, 6, 2, '#a6b298');
    softCloud(c, 4, -14, 12, 8, 'rgba(70,150,76,0.6)', 0.55);
  } else {
    mattePoly(c, [-18, 12, -12, -16, 4, -22, 16, -6, 14, 14], '#6d7a66');
    line(c, -8, -8, 8, -10, 'rgba(255,210,110,0.35)', 1.4);
  }
}

function drawJungleFern(c: Ctx, variant: number): void {
  const s = variant === 0 ? 12 : variant === 1 ? 17 : 9;
  for (let k = -2; k <= 2; k++) {
    c.beginPath();
    c.moveTo(0, 0);
    c.quadraticCurveTo(s * 0.6, k * s * 0.3, s * 1.3, k * s * 0.55);
    c.strokeStyle = k % 2 === 0 ? 'rgba(88,172,102,0.48)' : 'rgba(42,112,78,0.5)';
    c.lineWidth = 2;
    c.stroke();
  }
  softCloud(c, 0, 4, s * 1.2, s * 0.5, 'rgba(12,42,30,0.45)', 0.45);
}

function stage2(scene: Phaser.Scene): void {
  tex(scene, 's2_far', W, H, (c) => {
    bgGradient(c, '#051e1d', '#0f4033', '#051e1d', 0.5);
    c.save();
    c.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 4; i++) {
      const x = 80 + i * 130;
      c.fillStyle = lgrad(c, x, 0, x + 120, H, [[0, 'rgba(150,245,180,0.085)'], [0.6, 'rgba(90,220,150,0.025)'], [1, 'rgba(90,220,150,0)']]);
      c.beginPath();
      c.moveTo(x, 0);
      c.lineTo(x + 40, 0);
      c.lineTo(x + 190, H);
      c.lineTo(x + 90, H);
      c.closePath();
      c.fill();
    }
    c.restore();
    const r = rnd(201);
    for (let i = 0; i < 46; i++) {
      const x = r() * W;
      const y = r() * H;
      const rr0 = 50 + r() * 90;
      wrapY(c, y, (dy) => {
        softCloud(c, x, y + dy, rr0, rr0 * 0.8, i % 3 === 0 ? 'rgba(30,96,72,0.5)' : i % 3 === 1 ? 'rgba(8,40,34,0.65)' : 'rgba(18,68,52,0.5)', 0.5);
        c.strokeStyle = 'rgba(60,150,105,0.12)';
        c.lineWidth = 1;
        c.beginPath();
        c.arc(x, y + dy, rr0 * 0.55, 0.3 + r(), 2.2 + r());
        c.stroke();
      }, 110);
    }
    glowHex(c, 130, 330, 170, 0x78ffd0, 0.1);
    glowHex(c, 430, 760, 150, 0x78ffd0, 0.08);
  });
  finish(scene, 's2_far', 'jungle', 201, { desaturate: 0.2, darken: 0.18, noiseAlpha: 0.5 });

  tex(scene, 's2_near', W, H, (c) => {
    const r = rnd(202);
    c.fillStyle = lgrad(c, 0, 0, 0, H, [[0, 'rgba(7,38,32,0.5)'], [0.5, 'rgba(12,52,40,0.28)'], [1, 'rgba(7,38,32,0.5)']]);
    c.fillRect(0, 0, W, H);
    const river = (y: number) => periodicX(y, 290, 135, 1, 2.2, 28, 2, 0.2);
    livePath(c, river, 'rgba(4,20,26,0.85)', 92);
    livePath(c, river, 'rgba(15,72,82,0.88)', 80);
    livePath(c, (y) => river(y) - 16, 'rgba(30,132,136,0.65)', 30);
    livePath(c, (y) => river(y) + 22, 'rgba(12,92,108,0.58)', 18);
    livePath(c, (y) => river(y) - 6, 'rgba(180,255,240,0.2)', 3);
    for (let i = 0; i < 40; i++) {
      const y = r() * H;
      wrapY(c, y, (dy) => {
        const x = river(y) + (r() - 0.5) * 54;
        line(c, x - 12, y + dy, x + 12, y + dy - 2, 'rgba(170,255,240,0.28)', 1.2);
      }, 10);
    }
    for (let i = 0; i < 34; i++) {
      const edge = r() > 0.5;
      const x = edge ? 35 + r() * 120 : W - 35 - r() * 120;
      const y = r() * H;
      const rad = 45 + r() * 60;
      wrapY(c, y, (dy) => softCloud(c, x, y + dy, rad, rad * 0.8, i % 2 ? 'rgba(5,28,24,0.82)' : 'rgba(18,72,48,0.68)', 0.6), 70);
    }
    const props = clusterProps(r, {
      clusters: 7,
      perCluster: [2, 4],
      x: [50, W - 50],
      y: [50, H - 50],
      radius: [30, 66],
      variants: 3,
    });
    for (const p of props) {
      const h = Math.floor(p.x * 0.11 + p.y * 0.07) % 5;
      const kind = h < 2 ? 2 : h < 4 ? 1 : 0;
      placeProp(c, p, (v) => (kind === 0 ? drawJunglePlatform(c, v % 3) : kind === 1 ? drawJungleColumn(c, v % 3) : drawJungleFern(c, v % 3)), (cb, m) => wrapY(c, p.y, cb, m));
    }
    // fern clusters
    for (let cl = 0; cl < 12; cl++) {
      const cx = r() * W;
      const cy = r() * H;
      for (let k = 0; k < 5; k++) {
        const p: PropPlacement = { x: cx + (r() - 0.5) * 70, y: cy + (r() - 0.5) * 54, scale: 0.75 + r() * 0.5, rotation: r() * TAU, mirror: r() > 0.5, tint: 'rgba(90,160,90,0.06)', alpha: 0.8, variant: Math.floor(r() * 3) };
        placeProp(c, p, (v) => drawJungleFern(c, v), (cb, m) => wrapY(c, p.y, cb, m));
      }
    }
    for (const [x, y0, len] of [[128, 250, 220], [426, 680, 200]] as [number, number, number][]) {
      wrapY(c, y0 + len / 2, (dy) => {
        c.fillStyle = lgrad(c, 0, y0 + dy, 0, y0 + dy + len, [[0, 'rgba(190,255,245,0)'], [0.12, 'rgba(190,255,245,0.45)'], [0.8, 'rgba(150,240,235,0.35)'], [1, 'rgba(200,255,250,0)']]);
        c.beginPath();
        c.moveTo(x - 26, y0 + dy);
        c.bezierCurveTo(x - 34, y0 + dy + len * 0.4, x - 46, y0 + dy + len * 0.8, x - 60, y0 + dy + len);
        c.lineTo(x + 60, y0 + dy + len);
        c.bezierCurveTo(x + 46, y0 + dy + len * 0.8, x + 34, y0 + dy + len * 0.4, x + 26, y0 + dy);
        c.closePath();
        c.fill();
        for (let k = 0; k < 9; k++) {
          const ox = (r() - 0.5) * 50;
          c.beginPath();
          c.moveTo(x + ox * 0.5, y0 + dy + 8);
          c.quadraticCurveTo(x + ox, y0 + dy + len * 0.5, x + ox * 1.3, y0 + dy + len - 8);
          c.strokeStyle = 'rgba(235,255,255,0.3)';
          c.lineWidth = 1.2 + r() * 1.2;
          c.stroke();
        }
        softCloud(c, x, y0 + dy + len, 90, 46, 'rgba(200,255,245,0.65)', 0.3);
      }, 260);
    }
  });
  finish(scene, 's2_near', 'jungle', 202, { desaturate: 0.2, darken: 0.18 });
}

/* ================================================================== */
/*  STAGE 3 — MILITARY BASE                                            */
/* ================================================================== */

const BASE_BEACONS: [number, number][] = [[120, 150], [430, 600], [300, 300], [90, 800], [480, 100]];

function drawContainer(c: Ctx, variant: number): void {
  const w = variant === 0 ? 62 : variant === 1 ? 44 : 76;
  const h = variant === 0 ? 30 : variant === 1 ? 48 : 24;
  softShadow(c, 0, 0, w * 0.62, h * 0.62, 0.36);
  const body = lgrad(c, -w / 2, -h / 2, w / 2, h / 2, [[0, '#6e807c'], [0.5, '#48595b'], [1, '#263237']]);
  matteRect(c, -w / 2, -h / 2, w, h, 3, body);
  for (let x = -w / 2 + 7; x < w / 2 - 3; x += 8) {
    line(c, x, -h / 2 + 4, x, h / 2 - 4, 'rgba(12,22,26,0.26)', 1.2);
    line(c, x + 1.5, -h / 2 + 4, x + 1.5, h / 2 - 4, 'rgba(190,210,206,0.09)', 0.8);
  }
  if (variant === 2) {
    matteRect(c, -w / 2 + 8, -h / 2 - h * 0.55, w * 0.6, h * 0.55, 2, '#556663');
  }
  line(c, -w / 2 + 3, -h / 2 + 2, w / 2 - 3, -h / 2 + 2, 'rgba(220,232,226,0.16)', 1);
}

function drawPipeCross(c: Ctx, variant: number): void {
  softShadow(c, 0, 4, 44, 26, 0.34);
  const steel = lgrad(c, -48, 0, 48, 0, [[0, '#809492'], [0.5, '#4f6265'], [1, '#263338']]);
  if (variant === 0) {
    matteRect(c, -46, -6, 92, 12, 4, steel);
    matteRect(c, -6, -28, 12, 56, 4, steel);
    for (const [x, y] of [[-32, 0], [30, 0], [0, -18], [0, 18]]) matteRect(c, x - 4, y - 9, 8, 18, 2, '#93a7a4');
  } else if (variant === 1) {
    c.strokeStyle = '#596b6d';
    c.lineWidth = 10;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(-42, -18);
    c.lineTo(10, -18);
    c.quadraticCurveTo(28, -18, 28, 0);
    c.lineTo(28, 24);
    c.stroke();
    c.strokeStyle = 'rgba(200,220,216,0.2)';
    c.lineWidth = 2;
    c.stroke();
  } else {
    matteRect(c, -38, -8, 76, 16, 5, steel);
    for (const x of [-24, 0, 24]) matteRect(c, x - 3, -11, 6, 22, 2, '#8fa3a0');
  }
}

function drawApronWear(c: Ctx, variant: number): void {
  if (variant === 0) {
    // Oil stain + fuel drips
    const g = rgrad(c, 0, 0, 2, 42, [[0, 'rgba(6,10,14,0.5)'], [0.55, 'rgba(10,14,18,0.28)'], [1, 'rgba(10,14,18,0)']]);
    c.fillStyle = g;
    c.beginPath();
    c.ellipse(0, 0, 44, 26, 0.2, 0, TAU);
    c.fill();
    for (let k = 0; k < 5; k++) {
      circle(c, (rnd(311 + k)() - 0.5) * 40, (rnd(321 + k)() - 0.5) * 20, 2 + rnd(331 + k)() * 4, 'rgba(8,12,16,0.35)');
    }
  } else if (variant === 1) {
    // Tire scuff arcs
    for (const off of [-10, 10]) {
      c.strokeStyle = 'rgba(8,12,16,0.34)';
      c.lineWidth = 5;
      c.beginPath();
      c.moveTo(-44, off);
      c.quadraticCurveTo(0, off - 12, 44, off + 4);
      c.stroke();
    }
  } else {
    // Worn paint / faded stencil
    matteRect(c, -26, -12, 52, 24, 2, 'rgba(255,196,70,0.09)');
    for (let k = 0; k < 4; k++) line(c, -22 + k * 12, -10, -16 + k * 12, 10, 'rgba(230,240,236,0.12)', 3);
  }
}

function drawRadar(c: Ctx, variant: number): void {
  softShadow(c, 0, 6, 26, 14, 0.34);
  matteRect(c, -6, -4, 12, 32, 2, '#5c6c70');
  matteRect(c, -16, 24, 32, 6, 2, '#4a5a5e');
  // dish
  c.save();
  c.translate(0, -14);
  c.rotate(variant === 0 ? -0.5 : variant === 1 ? 0.35 : 0);
  c.fillStyle = lgrad(c, -18, -6, 18, 6, [[0, '#a8bab8'], [0.6, '#6a7c7e'], [1, '#35464c']]);
  c.beginPath();
  c.ellipse(0, 0, 18, 8, 0, 0, TAU);
  c.fill();
  line(c, 0, -3, 0, 8, '#8fa3a3', 2);
  circle(c, 0, 8, 2.5, '#d8e8e6');
  c.restore();
  // red beacon glow baked softly; animated blink lives in s3_beacons
  glowHex(c, 0, -24, 12, 0xff4a3c, 0.45);
  circle(c, 0, -24, 2.2, '#ffd0b8');
}

function stage3(scene: Phaser.Scene): void {
  tex(scene, 's3_far', W, H, (c) => {
    bgGradient(c, '#111b22', '#26343c', '#111b22', 0.5);
    for (const [x, y, w, h] of [[30, 110, 230, 320], [300, 520, 200, 300], [330, 150, 150, 170], [50, 660, 180, 200]] as [number, number, number, number][]) {
      matteRect(c, x, y, w, h, 8, 'rgba(44,58,62,0.5)');
    }
    c.strokeStyle = 'rgba(255,196,70,0.25)';
    c.lineWidth = 5;
    c.setLineDash([24, 16]);
    c.strokeRect(38, 118, 214, 304);
    c.strokeRect(308, 528, 184, 284);
    c.setLineDash([]);
    const r = rnd(301);
    // apron stains & wear
    for (let i = 0; i < 14; i++) {
      c.save();
      c.translate(r() * W, r() * H);
      c.rotate((r() - 0.5) * 0.6);
      drawApronWear(c, i % 3);
      c.restore();
    }
    for (let i = 0; i < 18; i++) {
      const x = r() * W;
      const y = r() * H;
      const rad = 16 + r() * 34;
      const g = rgrad(c, x, y, 0, rad, [[0, 'rgba(6,12,16,0.22)'], [1, 'rgba(6,12,16,0)']]);
      c.fillStyle = g;
      c.beginPath();
      c.arc(x, y, rad, 0, TAU);
      c.fill();
    }
    // hangar silhouettes
    matteRect(c, 70, 360, 150, 70, 4, 'rgba(8,14,20,0.5)');
    matteRect(c, 380, 820, 130, 64, 4, 'rgba(8,14,20,0.5)');
    for (const [x, y] of BASE_BEACONS) glowHex(c, x, y, 32, 0xff5a3c, 0.2);
    for (let i = 0; i < 26; i++) line(c, r() * W, r() * H, r() * W, r() * H, 'rgba(120,160,170,0.04)', 1);
  });
  finish(scene, 's3_far', 'concrete', 301, { desaturate: 0.22, darken: 0.2, noiseAlpha: 0.55 });

  tex(scene, 's3_near', W, H, (c) => {
    const r = rnd(302);
    c.fillStyle = lgrad(c, 0, 0, 0, H, [[0, 'rgba(36,48,50,0.5)'], [0.5, 'rgba(54,66,66,0.3)'], [1, 'rgba(36,48,50,0.5)']]);
    c.fillRect(0, 0, W, H);
    for (let gx = 0; gx < W; gx += 90) {
      for (let gy = 0; gy < H; gy += 96) {
        const odd = ((gx / 90 + gy / 96) | 0) % 2 === 0;
        c.fillStyle = odd ? 'rgba(130,150,150,0.045)' : 'rgba(6,14,18,0.13)';
        c.fillRect(gx + 1, gy + 1, 88, 94);
        c.strokeStyle = 'rgba(5,12,16,0.3)';
        c.lineWidth = 1;
        c.strokeRect(gx, gy, 90, 96);
        c.strokeStyle = 'rgba(190,208,204,0.06)';
        c.beginPath();
        c.moveTo(gx + 1, gy + 1);
        c.lineTo(gx + 89, gy + 1);
        c.stroke();
        for (const [ox, oy] of [[9, 9], [81, 9], [9, 87], [81, 87]]) circle(c, gx + ox, gy + oy, 1.3, 'rgba(170,190,190,0.28)');
      }
    }
    // subtle cracks (vertically wrapped so tiles never cut a crack at the seam)
    for (let i = 0; i < 16; i++) {
      const sx = r() * W;
      const sy = r() * H;
      const segs: number[] = [];
      let dx = 0;
      let dy = 0;
      for (let k = 0; k < 5; k++) {
        dx += (r() - 0.5) * 40;
        dy += (r() - 0.5) * 40;
        segs.push(dx, dy);
      }
      wrapY(c, sy, (oy) => {
        c.beginPath();
        c.moveTo(sx, sy + oy);
        for (let k = 0; k < segs.length; k += 2) c.lineTo(sx + segs[k], sy + oy + segs[k + 1]);
        c.strokeStyle = 'rgba(4,10,14,0.3)';
        c.lineWidth = 1.2;
        c.stroke();
      }, 120);
    }
    // runway
    const rx = 70;
    c.fillStyle = 'rgba(17,25,30,0.8)';
    c.fillRect(rx, 0, 112, H);
    c.strokeStyle = 'rgba(200,214,210,0.32)';
    c.lineWidth = 2;
    c.strokeRect(rx + 5, -10, 102, H + 20);
    c.setLineDash([18, 18]);
    line(c, rx + 12, 0, rx + 12, H, 'rgba(255,196,70,0.5)', 3);
    line(c, rx + 100, 0, rx + 100, H, 'rgba(255,196,70,0.5)', 3);
    c.setLineDash([38, 30]);
    line(c, rx + 56, 0, rx + 56, H, 'rgba(235,245,240,0.62)', 5);
    c.setLineDash([]);
    for (const y of [40, 520, 1000]) {
      for (let i = 0; i < 4; i++) {
        poly(c, [rx + 26, y + i * 18, rx + 56, y + i * 18 + 10, rx + 86, y + i * 18, rx + 86, y + i * 18 + 7, rx + 56, y + i * 18 + 17, rx + 26, y + i * 18 + 7], 'rgba(235,245,240,0.4)');
      }
    }
    for (let y = 20; y < H; y += 120) {
      glowHex(c, rx + 20, y, 12, 0x5cff9d, 0.6);
      circle(c, rx + 20, y, 2.2, '#d8ffe8');
      glowHex(c, rx + 92, y + 60, 12, 0x5cff9d, 0.6);
      circle(c, rx + 92, y + 60, 2.2, '#d8ffe8');
    }
    // taxiway
    const tx = 420;
    c.fillStyle = 'rgba(20,28,32,0.66)';
    c.fillRect(tx, 0, 64, H);
    line(c, tx + 6, 0, tx + 6, H, 'rgba(255,196,70,0.4)', 2);
    line(c, tx + 58, 0, tx + 58, H, 'rgba(255,196,70,0.4)', 2);
    c.setLineDash([24, 24]);
    line(c, tx + 32, 0, tx + 32, H, 'rgba(230,240,236,0.45)', 2);
    c.setLineDash([]);
    // helipad
    circle(c, 330, 260, 56, 'rgba(16,24,28,0.75)', 'rgba(255,196,70,0.55)', 4);
    circle(c, 330, 260, 44, 'none', 'rgba(230,240,236,0.35)', 1.6);
    line(c, 314, 240, 314, 280, 'rgba(235,245,240,0.65)', 7);
    line(c, 346, 240, 346, 280, 'rgba(235,245,240,0.65)', 7);
    line(c, 314, 260, 346, 260, 'rgba(235,245,240,0.65)', 7);
    // hazard blocks
    for (const [x, y, w, h] of [[360, 760, 44, 100], [200, 600, 70, 30], [360, 40, 44, 80]] as [number, number, number, number][]) {
      c.save();
      rr(c, x, y, w, h, 3);
      c.clip();
      c.fillStyle = 'rgba(20,24,24,0.7)';
      c.fillRect(x, y, w, h);
      c.strokeStyle = 'rgba(255,196,70,0.55)';
      c.lineWidth = 8;
      for (let k = -h; k < w + h; k += 22) {
        c.beginPath();
        c.moveTo(x + k, y);
        c.lineTo(x + k + h, y + h);
        c.stroke();
      }
      c.restore();
    }
    // vents / grates
    for (const [x, y] of [[360, 560], [470, 760], [204, 720], [470, 420]] as [number, number][]) {
      matteRect(c, x, y, 36, 36, 4, 'rgba(8,14,18,0.72)', 'rgba(140,160,156,0.18)');
      for (let k = 6; k < 34; k += 7) line(c, x + 5, y + k, x + 31, y + k, 'rgba(100,120,120,0.6)', 2);
    }
    // Four prop families in small clusters: containers, pipes, wear, radar
    const props = clusterProps(r, {
      clusters: 8,
      perCluster: [2, 4],
      x: [195, W - 24],
      y: [40, H - 40],
      radius: [28, 68],
      variants: 3,
    });
    for (const p of props) {
      const fam = Math.floor(p.x / 2 + p.y) % 4;
      placeProp(c, p, (v) => (fam === 0 ? drawContainer(c, v % 3) : fam === 1 ? drawPipeCross(c, v % 3) : fam === 2 ? drawApronWear(c, v % 3) : drawRadar(c, v % 3)), (cb, m) => wrapY(c, p.y, cb, m));
    }
  });
  finish(scene, 's3_near', 'concrete', 302, { desaturate: 0.2, darken: 0.2 });

  // Additive animated beacons (pulsed by ParallaxBg)
  tex(scene, 's3_beacons', W, H, (c) => {
    for (const [x, y] of BASE_BEACONS) {
      glowHex(c, x, y, 46, 0xff4436, 0.5, 'lighter');
      glowHex(c, x, y, 14, 0xffb347, 0.75, 'lighter');
    }
    // faint upward red searchlight sheen at radar bases
    for (const [x, y] of [[120, 150], [430, 600]] as [number, number][]) {
      c.fillStyle = lgrad(c, x, y - 260, x, y, [[0, 'rgba(255,70,50,0)'], [1, 'rgba(255,90,60,0.14)']]);
      c.beginPath();
      c.moveTo(x - 8, y);
      c.lineTo(x + 8, y);
      c.lineTo(x + 90, y - 260);
      c.lineTo(x - 90, y - 260);
      c.closePath();
      c.fill();
    }
  });
}

/* ================================================================== */
/*  STAGE 4 — STORMY NAVAL FLEET                                       */
/* ================================================================== */

function drawIslet(c: Ctx, variant: number): void {
  const s = variant === 0 ? 1 : variant === 1 ? 0.82 : 0.65;
  softCloud(c, 0, 16 * s, 92 * s, 48 * s, 'rgba(200,238,255,0.55)', 0.36);
  c.strokeStyle = 'rgba(205,240,255,0.3)';
  c.lineWidth = 2;
  c.beginPath();
  c.arc(0, 16 * s, 60 * s, 0, TAU);
  c.stroke();
  mattePoly(c, [-54 * s, 10 * s, -34 * s, -28 * s, -8 * s, -42 * s, 22 * s, -24 * s, 46 * s, -8 * s, 58 * s, 18 * s, 20 * s, 32 * s, -26 * s, 28 * s], lgrad(c, -50 * s, -40 * s, 50 * s, 30 * s, [[0, '#526574'], [0.5, '#2c3c4b'], [1, '#101c2a']]));
  mattePoly(c, [-30 * s, -24 * s, -8 * s, -39 * s, 8 * s, -26 * s, -10 * s, -16 * s], 'rgba(150,190,210,0.3)');
  if (variant === 0) {
    matteRect(c, -9, -76, 18, 48, 4, lgrad(c, -9, 0, 9, 0, [[0, '#c8d8e0'], [0.5, '#eef7fc'], [1, '#7d97aa']]));
    matteRect(c, -9, -60, 18, 10, 1, '#c85548');
    matteRect(c, -7, -84, 14, 10, 3, '#ffd76a');
    glowHex(c, 0, -79, 28, 0xffd76a, 0.6, 'lighter');
    mattePoly(c, [-11, -84, 0, -96, 11, -84], '#3c4a58');
  } else if (variant === 1) {
    // drilling derrick
    matteRect(c, -12, -58, 24, 40, 2, '#465b6c');
    c.strokeStyle = 'rgba(160,196,214,0.45)';
    c.lineWidth = 1.5;
    for (let k = 0; k < 4; k++) line(c, -10 + k * 4, -56, 10 - k * 4, -20, 'rgba(160,196,214,0.4)', 1.2);
    glowHex(c, 0, -60, 14, 0xff8a3c, 0.55);
  }
}

function drawDarkSwell(c: Ctx, variant: number): void {
  const len = variant === 0 ? 90 : variant === 1 ? 68 : 120;
  c.beginPath();
  c.moveTo(-len / 2, 0);
  c.bezierCurveTo(-len * 0.2, -12 - variant * 3, len * 0.15, -14, len / 2, 2);
  c.strokeStyle = 'rgba(3,18,38,0.5)';
  c.lineWidth = 10 + variant * 3;
  c.lineCap = 'round';
  c.stroke();
  c.beginPath();
  c.moveTo(-len / 2 + 6, -3);
  c.quadraticCurveTo(0, -14 - variant * 2, len / 2 - 6, -1);
  c.strokeStyle = 'rgba(150,205,238,0.22)';
  c.lineWidth = 2;
  c.stroke();
}

function drawFoamCluster(c: Ctx, variant: number): void {
  for (let k = 0; k < 3 + variant; k++) {
    const ox = (rnd(410 + k + variant * 9)() - 0.5) * 60;
    const oy = (rnd(420 + k + variant * 9)() - 0.5) * 26;
    c.beginPath();
    c.arc(ox, oy, 8 + rnd(430 + k)() * 16, 0.15 + rnd(440 + k)() * 0.6, 1.3 + rnd(450 + k)() * 0.9);
    c.strokeStyle = `rgba(210,242,255,${0.16 + rnd(460 + k)() * 0.18})`;
    c.lineWidth = 1.2 + rnd(470 + k)() * 1.2;
    c.stroke();
  }
}

function stage4(scene: Phaser.Scene): void {
  tex(scene, 's4_far', W, H, (c) => {
    bgGradient(c, '#041326', '#0e3654', '#041326', 0.5);
    const r = rnd(401);
    for (let i = 0; i < 36; i++) {
      const x = r() * W;
      const y = r() * H;
      const rad = 90 + r() * 130;
      wrapY(c, y, (dy) => softCloud(c, x, y + dy, rad, rad * 0.6, i % 3 === 0 ? 'rgba(40,80,110,0.5)' : i % 3 === 1 ? 'rgba(3,12,28,0.68)' : 'rgba(20,48,80,0.55)', 0.5), 120);
    }
    glowHex(c, 150, 300, 190, 0x8cc8ff, 0.12);
    glowHex(c, 400, 780, 160, 0x8cc8ff, 0.1);
    for (let i = 0; i < 90; i++) {
      const x = r() * (W + 100);
      const y = r() * H;
      line(c, x, y, x - 20, y + 50, `rgba(160,205,240,${0.04 + r() * 0.08})`, 0.9 + r());
    }
  });
  finish(scene, 's4_far', 'ocean', 401, { desaturate: 0.18, darken: 0.18, noiseAlpha: 0.55 });

  tex(scene, 's4_near', W, H, (c) => {
    const r = rnd(402);
    c.fillStyle = lgrad(c, 0, 0, 0, H, [[0, 'rgba(6,34,62,0.35)'], [0.5, 'rgba(12,58,92,0.22)'], [1, 'rgba(6,34,62,0.35)']]);
    c.fillRect(0, 0, W, H);
    for (let row = 0; row < 12; row++) {
      const y = row * 82 + 26;
      const amp = 10 + r() * 8;
      const k = 2 + (row % 3);
      const ph = r() * TAU;
      wrapY(c, y, (dy) => {
        c.beginPath();
        for (let x = -20; x <= W + 20; x += 14) {
          const yy = y + dy + Math.sin((x / W) * TAU * k + ph) * amp;
          if (x === -20) c.moveTo(x, yy);
          else c.lineTo(x, yy);
        }
        c.strokeStyle = row % 3 === 0 ? 'rgba(120,190,230,0.18)' : 'rgba(10,44,76,0.5)';
        c.lineWidth = row % 3 === 0 ? 2.5 : 9;
        c.stroke();
        if (row % 3 === 0) {
          for (let x = 20; x < W; x += 70) {
            const yy = y + dy + Math.sin((x / W) * TAU * k + ph) * amp;
            line(c, x, yy, x + 22, yy - 2, 'rgba(205,238,255,0.26)', 1.6);
            line(c, x + 5, yy + 6, x + 18, yy + 5, 'rgba(190,230,250,0.16)', 1.2);
          }
        }
      }, 30);
    }
    const props = clusterProps(r, {
      clusters: 8,
      perCluster: [2, 4],
      x: [30, W - 30],
      y: [40, H - 40],
      radius: [28, 70],
      variants: 3,
    });
    for (const p of props) {
      const fam = Math.floor(p.x + p.y) % 3;
      placeProp(c, p, (v) => (fam === 0 ? drawDarkSwell(c, v % 3) : fam === 1 ? drawFoamCluster(c, v % 3) : drawIslet(c, v % 3)), (cb, m) => wrapY(c, p.y, cb, m));
    }
    // Lighthouse island anchored (not random) so it reads as a landmark
    wrapY(c, 270, (dy) => {
      c.save();
      c.translate(96, 270 + dy);
      drawIslet(c, 0);
      c.restore();
    }, 110);
  });
  finish(scene, 's4_near', 'ocean', 402, { desaturate: 0.18, darken: 0.18 });
}

/* ================================================================== */
/*  STAGE 5 — ARCTIC GLACIER                                           */
/* ================================================================== */

function drawAuroraRibbon(c: Ctx, base: number, b: number, alpha: number): void {
  // Integer horizontal harmonics + [0, W] span keep the ribbon seamless when the layer drifts on X.
  const path = (x: number) => base + Math.sin((x / W) * TAU * 2 + b * 1.7) * 70 + Math.sin((x / W) * TAU * 3 + b) * 26;
  c.beginPath();
  c.moveTo(0, path(0) - 34);
  for (let x = 0; x <= W; x += 16) c.lineTo(x, path(x) - 34);
  for (let x = W; x >= 0; x -= 16) c.lineTo(x, path(x) + 34);
  c.closePath();
  c.fillStyle = lgrad(c, 0, base - 120, 0, base + 120, [
    [0, 'rgba(120,255,200,0)'],
    [0.5, b === 1 ? `rgba(150,230,255,${alpha})` : `rgba(110,255,190,${alpha})`],
    [1, 'rgba(180,140,255,0)'],
  ]);
  c.fill();
  for (const yShift of [base > H - 220 ? -H : 0, base < 220 ? H : 0]) {
    if (!yShift) continue;
    c.save();
    c.translate(0, yShift);
    c.fillStyle = lgrad(c, 0, base - 120, 0, base + 120, [[0, 'rgba(120,255,200,0)'], [0.5, `rgba(130,240,220,${alpha * 0.7})`], [1, 'rgba(180,140,255,0)']]);
    c.fill();
    c.restore();
  }
}

function drawIceFloe(c: Ctx, variant: number): void {
  const s = variant === 0 ? 26 : variant === 1 ? 36 : 18;
  softShadow(c, 0, 6, s * 1.2, s * 0.55, 0.3);
  const pts: number[] = [];
  const n = 5 + variant;
  for (let k = 0; k < n; k++) {
    const a = (k / n) * TAU + (rnd(510 + variant * 10 + k)() - 0.5) * 0.3;
    const rad = s * (0.65 + rnd(520 + variant * 10 + k)() * 0.4);
    pts.push(Math.cos(a) * rad, Math.sin(a) * rad * 0.78);
  }
  mattePoly(c, pts, lgrad(c, -s, -s, s, s, [[0, 'rgba(235,248,255,0.86)'], [0.5, 'rgba(170,208,232,0.72)'], [1, 'rgba(80,124,162,0.68)']]), 'rgba(255,255,255,0.4)', 'rgba(24,64,98,0.22)');
  if (variant === 2) {
    for (let k = 0; k < 3; k++) {
      const ox = (rnd(540 + k)() - 0.5) * s * 1.6;
      const oy = (rnd(550 + k)() - 0.5) * s;
      mattePoly(c, [ox - 6, oy + 3, ox - 2, oy - 5, ox + 6, oy + 2], 'rgba(220,242,255,0.6)');
    }
  }
}

function drawIceCrevasse(c: Ctx, variant: number): void {
  const w = variant === 0 ? 58 : variant === 1 ? 86 : 42;
  const h = variant === 0 ? 18 : variant === 1 ? 26 : 12;
  // layered deep-blue fissure (no hard outline)
  c.save();
  c.fillStyle = lgrad(c, -w / 2, 0, w / 2, 0, [[0, 'rgba(14,48,82,0)'], [0.2, 'rgba(14,48,82,0.68)'], [0.8, 'rgba(10,36,66,0.72)'], [1, 'rgba(14,48,82,0)']]);
  c.beginPath();
  c.moveTo(-w / 2, 0);
  c.lineTo(-w * 0.28, -h * 0.6);
  c.lineTo(w * 0.18, -h * 0.45);
  c.lineTo(w / 2, h * 0.35);
  c.lineTo(w * 0.2, h * 0.65);
  c.lineTo(-w * 0.32, h * 0.45);
  c.closePath();
  c.fill();
  c.strokeStyle = 'rgba(216,244,255,0.42)';
  c.lineWidth = 1.4;
  c.beginPath();
  c.moveTo(-w * 0.46, -h * 0.4);
  c.lineTo(-w * 0.26, -h * 0.72);
  c.lineTo(w * 0.2, -h * 0.55);
  c.stroke();
  c.restore();
}

function drawResearchDome(c: Ctx, variant: number): void {
  const rad = variant === 0 ? 38 : variant === 1 ? 26 : 32;
  softShadow(c, 0, 8, rad * 1.6, rad * 1.1, 0.34);
  circle(c, 0, 0, rad, rgrad(c, -rad * 0.3, -rad * 0.3, 3, rad * 1.4, [[0, '#f4fbff'], [0.45, '#b7d7e9'], [0.85, '#5d87a8'], [1, '#27465f']]));
  c.strokeStyle = 'rgba(24,62,92,0.42)';
  c.lineWidth = 1.4;
  for (let k = -2; k <= 2; k++) {
    c.beginPath();
    c.ellipse(0, 0, rad * (0.24 + Math.abs(k) * 0.2), rad, 0, 0, TAU);
    c.stroke();
  }
  line(c, -rad, 0, rad, 0, 'rgba(24,62,92,0.4)', 1.4);
  matteRect(c, -8, rad - 6, 16, 10, 2, '#ffc857');
}

function drawFrozenShip(c: Ctx, variant: number): void {
  const s = variant === 0 ? 1 : 0.72;
  softCloud(c, 0, 0, 130 * s, 60 * s, 'rgba(200,235,250,0.75)', 0.3);
  matteRect(c, -80 * s, -18 * s, 150 * s, 38 * s, 16 * s, lgrad(c, 0, -18 * s, 0, 20 * s, [[0, 'rgba(170,202,222,0.8)'], [0.5, 'rgba(74,106,136,0.85)'], [1, 'rgba(25,48,74,0.9)']]));
  matteRect(c, -20 * s, -44 * s, 46 * s, 30 * s, 6 * s, 'rgba(86,120,150,0.85)');
  line(c, 30 * s, -18 * s, 30 * s, -62 * s, 'rgba(184,214,232,0.8)', 3);
  line(c, 16 * s, -48 * s, 44 * s, -48 * s, 'rgba(184,214,232,0.7)', 2.5);
  line(c, -74 * s, -18 * s, 60 * s, -18 * s, 'rgba(255,255,255,0.65)', 3.5);
}

function stage5(scene: Phaser.Scene): void {
  tex(scene, 's5_far', W, H, (c) => {
    bgGradient(c, '#486a85', '#93b8cc', '#486a85', 0.5);
    c.save();
    c.globalCompositeOperation = 'screen';
    for (let b = 0; b < 3; b++) drawAuroraRibbon(c, 220 + b * 150, b, 0.28);
    c.restore();
    const r = rnd(501);
    for (let i = 0; i < 8; i++) {
      const y = i * 120 + 30;
      const pts: number[] = [];
      for (let x = -20; x <= W + 20; x += 45) pts.push(x, y + (r() - 0.5) * 52 + Math.sin((x / W) * TAU * 2 + i) * 18);
      pts.push(W + 20, y + 70, -20, y + 70);
      mattePoly(c, pts, i % 2 ? 'rgba(235,250,255,0.12)' : 'rgba(40,85,120,0.18)', 'rgba(240,252,255,0.16)', 'rgba(20,50,80,0.08)');
    }
    c.fillStyle = lgrad(c, 0, 0, 0, H, [[0, 'rgba(26,50,72,0.3)'], [0.25, 'rgba(26,50,72,0)'], [0.75, 'rgba(26,50,72,0)'], [1, 'rgba(26,50,72,0.3)']]);
    c.fillRect(0, 0, W, H);
  });
  finish(scene, 's5_far', 'ice', 501, { desaturate: 0.16, darken: 0.16, noiseAlpha: 0.55 });

  // Dedicated slow-drifting aurora layer (ADD in ParallaxBg)
  tex(scene, 's5_aurora', W, H, (c) => {
    c.save();
    c.globalCompositeOperation = 'lighter';
    for (let b = 0; b < 2; b++) {
      // Horizontal wrap copies (x=0 and x=W) eliminate the vertical seam under driftX.
      wrapXY(c, 0, 0, W, H, W, (px) => {
        c.save();
        c.translate(px, 0);
        drawAuroraRibbon(c, 280 + b * 260, b + 1, 0.16);
        c.restore();
      }, 0);
    }
    c.restore();
  });

  tex(scene, 's5_near', W, H, (c) => {
    const r = rnd(502);
    c.fillStyle = lgrad(c, 0, 0, 0, H, [[0, 'rgba(188,216,230,0.45)'], [0.5, 'rgba(214,236,246,0.3)'], [1, 'rgba(188,216,230,0.45)']]);
    c.fillRect(0, 0, W, H);
    for (let i = 0; i < 28; i++) {
      const x = r() * W;
      const y = r() * H;
      const rad = 70 + r() * 120;
      wrapY(c, y, (dy) => softCloud(c, x, y + dy, rad, rad * 0.36, i % 3 === 0 ? 'rgba(255,255,255,0.55)' : 'rgba(112,158,190,0.5)', 0.38), 115);
    }
    const props = clusterProps(r, {
      clusters: 10,
      perCluster: [2, 4],
      x: [36, W - 36],
      y: [40, H - 40],
      radius: [30, 68],
      variants: 3,
      tintWarm: 'rgba(255,255,255,0.07)',
      tintCool: 'rgba(18,54,90,0.08)',
    });
    for (const p of props) {
      const h = Math.floor(p.x * 0.13 + p.y * 0.07) % 7;
      const fam = h < 4 ? 0 : h < 6 ? 1 : 2;
      placeProp(c, p, (v) => (fam === 0 ? drawIceFloe(c, v % 3) : fam === 1 ? drawIceCrevasse(c, v % 3) : drawResearchDome(c, v % 3)), (cb, m) => wrapY(c, p.y, cb, m));
    }
    for (const [x, y, rad] of [[416, 715, 40], [104, 290, 28]] as [number, number, number][]) {
      wrapY(c, y, (dy) => {
        c.save();
        c.translate(x, y + dy);
        drawResearchDome(c, rad > 34 ? 0 : 1);
        c.restore();
      }, 90);
    }
    // fine frost hairline crazing
    for (let i = 0; i < 26; i++) {
      let x = r() * W;
      let y = r() * H;
      let a = r() * TAU;
      c.beginPath();
      c.moveTo(x, y);
      for (let k = 0; k < 4; k++) {
        a += (r() - 0.5) * 0.9;
        x += Math.cos(a) * (10 + r() * 14);
        y += Math.sin(a) * (10 + r() * 14);
        c.lineTo(x, y);
      }
      c.strokeStyle = 'rgba(22,64,98,0.3)';
      c.lineWidth = 1.1;
      c.stroke();
    }
    wrapY(c, 540, (dy) => {
      c.save();
      c.translate(150, 540 + dy);
      c.rotate(-0.28);
      drawFrozenShip(c, 0);
      c.restore();
    }, 130);
  });
  finish(scene, 's5_near', 'ice', 502, { desaturate: 0.16, darken: 0.16 });
}

/* ================================================================== */
/*  STAGE 6 — VOLCANIC FOUNDRY                                         */
/* ================================================================== */

const LAVA_BRIDGES = [280, 760];
const LAVA_RIVERS: [(y: number) => number, number][] = [
  [(y: number) => periodicX(y, 290, 170, 1, 0.7, 46, 2, 0.4), 86],
  [(y: number) => periodicX(y, 110, 70, 1, 3.2, 22, 2, 1.1), 46],
];

function drawLavaRivers(c: Ctx, animateGlow: boolean): void {
  const r = rnd(602);
  for (const [fn, width] of LAVA_RIVERS) {
    c.save();
    c.globalCompositeOperation = 'lighter';
    livePath(c, fn, 'rgba(255,70,15,0.16)', width + 42);
    c.restore();
    livePath(c, fn, '#320a06', width + 14);
    livePath(c, fn, '#a8280d', width);
    // Multi-layer flowing ribbons: dark red → bright orange → white-hot core
    // All frequencies are integer harmonics of H so the 960px tile wraps seamlessly.
    livePath(c, (y) => fn(y) + Math.sin((7 * TAU * y) / H) * 8, '#d94a12', width * 0.82);
    livePath(c, (y) => fn(y) + Math.sin((8 * TAU * y) / H + 1.1) * 6, lgrad(c, 0, 0, W, 0, [
      [0, '#ff5a1f'],
      [0.5, '#ffb347'],
      [1, '#ff5a1f'],
    ]), width * 0.5);
    livePath(c, (y) => fn(y) + Math.sin((11 * TAU * y) / H + 0.4) * 5, 'rgba(255,205,110,0.8)', width * 0.24);
    livePath(c, (y) => fn(y) + Math.sin((14 * TAU * y) / H + 2) * 3, 'rgba(255,248,220,0.88)', width * 0.07);
    // Slow dark crust slabs drifting along the surface (replaces glowing dot bubbles)
    for (let i = 0; i < 26; i++) {
      const y = r() * H;
      const x = fn(y) + (r() - 0.5) * width * 0.78;
      const l = 7 + r() * 16;
      const h = 3 + r() * 5;
      wrapY(c, y, (dy) => {
        mattePoly(c, [x - l, y + dy, x - l * 0.4, y + dy - h, x + l * 0.5, y + dy - h * 0.7, x + l, y + dy + h * 0.4, x + l * 0.2, y + dy + h], 'rgba(28,12,12,0.85)', 'rgba(255,150,70,0.25)', 'rgba(0,0,0,0.2)');
      }, 20);
    }
    if (animateGlow) {
      // Fine ember motes (small, soft, sparse) in the ADD layer
      for (let i = 0; i < 34; i++) {
        const y = r() * H;
        const x = fn(y) + (r() - 0.5) * width * 0.9;
        wrapY(c, y, (dy) => {
          glowHex(c, x, y + dy, 4 + r() * 5, 0xffc857, 0.32, 'lighter');
        }, 12);
      }
    }
  }
}

function drawIronBridge(c: Ctx, y: number, dy: number, includeReflection: boolean): void {
  softShadow(c, W / 2, y + dy + 20, W * 0.44, 30, 0.36);
  if (includeReflection) {
    // Orange-red warm upward bounce from the lava onto the underside of the bridge (ADD)
    c.save();
    c.globalCompositeOperation = 'lighter';
    const glow = lgrad(c, 0, y + dy + 46, 0, y + dy - 24, [
      [0, 'rgba(255,92,26,0)'],
      [0.35, 'rgba(255,96,30,0.34)'],
      [0.75, 'rgba(255,150,60,0.22)'],
      [1, 'rgba(255,190,90,0)'],
    ]);
    c.fillStyle = glow;
    c.fillRect(36, y + dy - 24, W - 72, 70);
    c.restore();
  }
  matteRect(c, 40, y + dy - 22, W - 80, 44, 6, lgrad(c, 0, y + dy - 22, 0, y + dy + 22, [[0, '#4d4a56'], [0.5, '#2a2832'], [1, '#14131b']]), 'rgba(255,210,160,0.16)');
  c.fillStyle = '#e0a94e';
  c.fillRect(44, y + dy - 22, W - 88, 4);
  c.fillRect(44, y + dy + 17, W - 88, 4);
  c.fillStyle = '#1b1614';
  for (let x = 48; x < W - 48; x += 22) {
    c.beginPath();
    c.moveTo(x, y + dy - 22);
    c.lineTo(x + 8, y + dy - 22);
    c.lineTo(x + 2, y + dy - 17);
    c.lineTo(x - 6, y + dy - 17);
    c.closePath();
    c.fill();
  }
  for (let x = 70; x < W - 60; x += 44) {
    c.strokeStyle = 'rgba(140,150,166,0.34)';
    c.lineWidth = 2.6;
    c.beginPath();
    c.moveTo(x, y + dy - 16);
    c.lineTo(x + 22, y + dy + 16);
    c.lineTo(x + 44, y + dy - 16);
    c.stroke();
    line(c, x, y + dy - 16, x + 22, y + dy - 16, 'rgba(110,118,134,0.46)', 2.4);
  }
  for (let x = 50; x < W - 48; x += 28) circle(c, x, y + dy, 2.2, 'rgba(190,200,212,0.4)');
}

function drawBasaltPlate(c: Ctx, variant: number): void {
  const s = variant === 0 ? 74 : variant === 1 ? 56 : 92;
  const r = rnd(610 + variant * 13);
  const pts: number[] = [];
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * TAU + r() * 0.35;
    pts.push(Math.cos(a) * s * (0.7 + r() * 0.3), Math.sin(a) * s * 0.8 * (0.7 + r() * 0.3));
  }
  softShadow(c, 0, 0, s * 0.9, s * 0.65, 0.36);
  mattePoly(c, pts, variant % 2 ? 'rgba(34,26,30,0.72)' : 'rgba(24,20,25,0.8)', 'rgba(160,110,90,0.1)', 'rgba(2,2,4,0.18)');
  // porous pitting (replaces thick outline look)
  for (let i = 0; i < 12; i++) {
    const a = r() * TAU;
    const d = r() * s * 0.65;
    circle(c, Math.cos(a) * d, Math.sin(a) * d * 0.8, 1 + r() * 2.6, 'rgba(2,2,4,0.45)');
  }
}

function drawGlowingVent(c: Ctx): void {
  circle(c, 0, 0, 18, '#0c080c', 'rgba(110,96,104,0.35)', 2);
  for (let k = 0; k < 4; k++) line(c, -11, -7 + k * 5, 11, -7 + k * 5, 'rgba(255,130,50,0.65)', 2);
  glowHex(c, 0, 0, 26, 0xff7a2f, 0.55, 'lighter');
}

function stage6(scene: Phaser.Scene): void {
  tex(scene, 's6_far', W, H, (c) => {
    bgGradient(c, '#100a0d', '#2e1310', '#100a0d', 0.5);
    glowHex(c, 270, 430, 260, 0xff5a1f, 0.32);
    glowHex(c, 270, 880, 240, 0xff5a1f, 0.22);
    glowHex(c, 270, 100, 220, 0xff5a1f, 0.16);
    const r = rnd(601);
    for (let i = 0; i < 8; i++) {
      const x = r() * W;
      const y = r() * H;
      const rad = 90 + r() * 110;
      wrapY(c, y, (dy) => softCloud(c, x, y + dy, rad, rad * 0.7, i % 2 ? 'rgba(8,5,8,0.8)' : 'rgba(40,20,18,0.65)', 0.55), 120);
    }
    for (let i = 0; i < 20; i++) {
      const x = r() * W;
      const y = r() * H;
      glowHex(c, x, y, 14 + r() * 24, i % 2 ? 0xff7a2a : 0xffc857, 0.1, 'lighter');
    }
  });
  finish(scene, 's6_far', 'basalt', 601, { desaturate: 0.18, darken: 0.16, noiseAlpha: 0.6 });

  tex(scene, 's6_near', W, H, (c) => {
    const r = rnd(602);
    c.fillStyle = 'rgba(18,13,16,0.4)';
    c.fillRect(0, 0, W, H);
    // Basalt plates in small clusters
    const props = clusterProps(r, { clusters: 5, perCluster: [2, 3], x: [50, W - 50], y: [40, H - 40], radius: [30, 62], variants: 3 });
    for (const p of props) placeProp(c, p, (v) => drawBasaltPlate(c, v % 3), (cb, m) => wrapY(c, p.y, cb, m));
    drawLavaRivers(c, false);
    for (const y of LAVA_BRIDGES) wrapY(c, y, (dy) => drawIronBridge(c, y, dy, false), 80);
    // pipework
    c.strokeStyle = 'rgba(8,8,12,0.6)';
    c.lineWidth = 18;
    c.beginPath();
    c.moveTo(492, -10);
    c.lineTo(492, 450);
    c.lineTo(430, 450);
    c.stroke();
    c.strokeStyle = 'rgba(80,82,94,0.82)';
    c.lineWidth = 11;
    c.stroke();
    for (const y of [100, 200, 300, 400]) matteRect(c, 480, y, 24, 12, 3, 'rgba(190,196,208,0.5)');
    for (const [x, y] of [[490, 560], [46, 140], [400, 610], [180, 480]] as [number, number][]) {
      wrapY(c, y, (dy) => {
        c.save();
        c.translate(x, y + dy);
        drawGlowingVent(c);
        c.restore();
      }, 50);
    }
  });
  finish(scene, 's6_near', 'basalt', 602, { desaturate: 0.18, darken: 0.16, noiseAlpha: 0.9 });

  // ADD layer: warm upward reflection under iron bridges + lava heat ribbons + embers
  tex(scene, 's6_glow', W, H, (c) => {
    for (const y of LAVA_BRIDGES) wrapY(c, y, (dy) => drawIronBridge(c, y, dy, true), 80);
    drawLavaRivers(c, true);
  });
}

/* ================================================================== */
/*  STAGE 7 — NEON METROPOLIS                                          */
/* ================================================================== */

function drawRooftopVariant(c: Ctx, variant: number, accent: string): void {
  const w = 132 + (variant % 2) * 16;
  const h = 118 + (variant % 3) * 12;
  softShadow(c, 0, 0, w * 0.6, h * 0.55, 0.34);
  matteRect(c, -w / 2, -h / 2, w, h, 8, lgrad(c, -w / 2, -h / 2, w / 2, h / 2, [[0, 'rgba(32,28,74,0.85)'], [0.5, 'rgba(16,14,44,0.86)'], [1, 'rgba(8,7,26,0.9)']]), 'rgba(190,200,255,0.1)');
  c.save();
  c.strokeStyle = accent;
  c.globalAlpha *= 0.55;
  c.lineWidth = 1.6;
  c.strokeRect(-w / 2 + 1, -h / 2 + 1, w - 2, h - 2);
  c.restore();
  if (variant === 0) {
    matteRect(c, -w * 0.3, -h * 0.2, 40, 28, 4, 'rgba(56,50,104,0.72)');
    for (let k = 0; k < 4; k++) line(c, -w * 0.27, -h * 0.16 + k * 4, -w * 0.3 + 34, -h * 0.16 + k * 4, 'rgba(10,10,26,0.6)', 1.6);
    line(c, w * 0.1, -h * 0.28, w * 0.44, -h * 0.28, accent, 3);
  } else if (variant === 1) {
    // Antenna mast + beacon
    line(c, -w * 0.2, -h / 2, -w * 0.2, -h / 2 - 36, 'rgba(150,160,220,0.55)', 2);
    glowHex(c, -w * 0.2, -h / 2 - 36, 10, 0xff4d5e, 0.65, 'lighter');
    circle(c, -w * 0.2, -h / 2 - 36, 2, '#ffd0d0');
    matteRect(c, 6, -h * 0.18, 42, 22, 3, 'rgba(56,50,104,0.65)');
  } else if (variant === 2) {
    // Helipad roof
    circle(c, 0, 0, Math.min(w, h) * 0.32, 'rgba(12,12,36,0.8)', accent, 1.6);
    line(c, -10, -12, -10, 12, 'rgba(220,230,255,0.5)', 4);
    line(c, 10, -12, 10, 12, 'rgba(220,230,255,0.5)', 4);
    line(c, -10, 0, 10, 0, 'rgba(220,230,255,0.5)', 4);
  } else {
    // Stepped mechanical roof + fan array
    matteRect(c, -w * 0.36, -h * 0.32, w * 0.5, 24, 3, 'rgba(50,46,96,0.7)');
    for (let k = 0; k < 3; k++) circle(c, -w * 0.28 + k * 22, -h * 0.2, 7, 'rgba(10,10,28,0.75)', accent, 1);
    line(c, -w * 0.34, h * 0.3, w * 0.1, h * 0.3, accent, 3);
  }
}

function stage7(scene: Phaser.Scene): void {
  tex(scene, 's7_far', W, H, (c) => {
    bgGradient(c, '#130d31', '#341b58', '#130d31', 0.5);
    const r = rnd(701);
    for (let i = 0; i < 70; i++) {
      const x = r() * W;
      const y = r() * H;
      const a = 0.12 + r() * 0.45;
      wrapY(c, y, (dy) => circle(c, x, y + dy, r() * 1.2 + 0.4, `rgba(220,230,255,${a})`), 5);
    }
    for (let gy = 0; gy < 12; gy++) {
      for (let gx = 0; gx < 6; gx++) {
        if (r() < 0.2) continue;
        const x = gx * 94 + 10 + r() * 16;
        const y = gy * 84 + 6 + r() * 12;
        const w = 46 + r() * 34;
        const h = 44 + r() * 28;
        wrapY(c, y, (dy) => {
          matteRect(c, x, y + dy, w, h, 4, r() > 0.5 ? 'rgba(13,10,38,0.78)' : 'rgba(24,14,54,0.75)', 'rgba(140,190,255,0.08)');
          rr(c, x + 8, y + dy + 8, w - 16, 3, 1.5);
          c.fillStyle = r() > 0.5 ? 'rgba(79,243,255,0.28)' : 'rgba(200,90,255,0.28)';
          c.fill();
          for (let k = 0; k < 3; k++) circle(c, x + 10 + r() * (w - 20), y + dy + 20 + r() * (h - 28), 1.2, r() > 0.5 ? 'rgba(255,215,100,0.55)' : 'rgba(120,235,255,0.55)');
        }, 90);
      }
    }
    glowHex(c, 120, 260, 180, 0x4ff3ff, 0.1);
    glowHex(c, 430, 720, 180, 0xff4fd8, 0.1);
  });
  finish(scene, 's7_far', 'neon', 701, { desaturate: 0.18, darken: 0.18, noiseAlpha: 0.5 });

  tex(scene, 's7_near', W, H, (c) => {
    const r = rnd(702);
    c.fillStyle = lgrad(c, 0, 0, 0, H, [[0, 'rgba(10,8,34,0.55)'], [0.5, 'rgba(20,12,52,0.36)'], [1, 'rgba(10,8,34,0.55)']]);
    c.fillRect(0, 0, W, H);
    const accents = ['#4ff3ff', '#ff4fd8', '#a78bfa'];
    let idx = 0;
    for (let gy = 0; gy < 6; gy++) {
      for (let gx = 0; gx < 3; gx++) {
        const x = gx * 190 + 12 + r() * 16;
        const y = gy * 170 + 8 + r() * 16;
        const accent = accents[(gx + gy) % 3];
        const variant = idx++ % 4;
        wrapY(c, y, (dy) => {
          c.save();
          c.translate(x + 70, y + dy + 62);
          drawRooftopVariant(c, variant, accent);
          c.restore();
        }, 150);
      }
    }
    // central sky-elevator rail
    matteRect(c, 252, 0, 36, H, 0, 'rgba(8,8,26,0.88)', 'rgba(120,180,255,0.08)');
    c.fillStyle = 'rgba(20,30,66,0.8)';
    c.fillRect(240, 0, 12, H);
    c.fillRect(288, 0, 12, H);
    line(c, 252, 0, 252, H, 'rgba(79,243,255,0.55)', 1.6);
    line(c, 288, 0, 288, H, 'rgba(79,243,255,0.55)', 1.6);
    line(c, 270, 0, 270, H, 'rgba(200,250,255,0.65)', 3);
    glowHex(c, 270, 200, 36, 0x4ff3ff, 0.16, 'lighter');
    glowHex(c, 270, 680, 36, 0x4ff3ff, 0.16, 'lighter');
    for (let y = 0; y < H; y += 60) {
      matteRect(c, 244, y + 20, 52, 12, 3, 'rgba(60,70,130,0.8)');
      glowHex(c, 242, y + 26, 7, 0xff4fd8, 0.55, 'lighter');
      circle(c, 242, y + 26, 2, '#ffd0f4');
      glowHex(c, 298, y + 26, 7, 0xff4fd8, 0.55, 'lighter');
      circle(c, 298, y + 26, 2, '#ffd0f4');
    }
    // street grid
    for (const x of [8, 512]) {
      c.fillStyle = 'rgba(4,4,16,0.62)';
      c.fillRect(x, 0, 18, H);
      c.setLineDash([22, 18]);
      line(c, x + 9, 0, x + 9, H, 'rgba(200,90,255,0.32)', 1.6);
      c.setLineDash([]);
    }
    for (let y = 84; y < H; y += 170) {
      c.fillStyle = 'rgba(4,4,16,0.48)';
      c.fillRect(0, y, W, 14);
      c.setLineDash([16, 14]);
      line(c, 0, y + 7, W, y + 7, 'rgba(79,243,255,0.24)', 1.2);
      c.setLineDash([]);
    }
  });
  finish(scene, 's7_near', 'neon', 702, { desaturate: 0.18, darken: 0.18 });
}

/* ================================================================== */
/*  STAGE 8 — ORBIT & DEEP SPACE (negative space + scale contrast)     */
/* ================================================================== */

function drawEarthBand(c: Ctx, cx: number, cy: number, r: number): void {
  c.save();
  c.beginPath();
  c.arc(cx, cy, r, 0, TAU);
  c.clip();
  c.fillStyle = rgrad(c, cx - r * 0.3, cy - r * 0.25, r * 0.1, r * 1.15, [
    [0, '#7fd8ff'],
    [0.3, '#2f8ee0'],
    [0.65, '#1652a8'],
    [1, '#071a4a'],
  ]);
  c.fillRect(cx - r, cy - r, r * 2, r * 2);
  const rnd2 = rnd(8801);
  for (let i = 0; i < 12; i++) {
    const ax = cx + (rnd2() - 0.5) * r * 1.7;
    const ay = cy + (rnd2() - 0.5) * r * 0.9;
    const s = 26 + rnd2() * 62;
    c.save();
    c.translate(ax, ay);
    c.rotate(rnd2() * TAU);
    const pts: number[] = [];
    for (let k = 0; k < 7; k++) {
      const ang = (k / 7) * TAU;
      const rad = s * (0.6 + rnd2() * 0.5);
      pts.push(Math.cos(ang) * rad * 1.4, Math.sin(ang) * rad * 0.8);
    }
    poly(c, pts, i % 3 === 0 ? 'rgba(110,170,92,0.75)' : i % 3 === 1 ? 'rgba(84,132,88,0.72)' : 'rgba(166,142,92,0.65)');
    c.restore();
  }
  for (let i = 0; i < 22; i++) {
    const ax = cx + (rnd2() - 0.5) * r * 1.8;
    const ay = cy + (rnd2() - 0.5) * r * 1.0;
    softCloud(c, ax, ay, 36 + rnd2() * 60, 12 + rnd2() * 20, 'rgba(245,252,255,0.85)', 0.28 + rnd2() * 0.16);
  }
  c.fillStyle = rgrad(c, cx + r * 0.55, cy - r * 0.1, r * 0.2, r * 1.1, [[0, 'rgba(0,4,26,0)'], [0.55, 'rgba(0,4,26,0.28)'], [1, 'rgba(0,3,20,0.84)']]);
  c.fillRect(cx - r, cy - r, r * 2, r * 2);
  for (let i = 0; i < 60; i++) {
    const ax = cx + r * (0.1 + rnd2() * 0.75);
    const ay = cy + (rnd2() - 0.5) * r * 0.8;
    if (Math.hypot(ax - cx, ay - cy) > r * 0.97) continue;
    circle(c, ax, ay, 0.8 + rnd2() * 1.2, `rgba(255,214,120,${0.3 + rnd2() * 0.4})`);
  }
  c.restore();
}

/** Large slow-drifting station wreck — scale contrast instead of dense small satellites. */
function drawStationWreck(c: Ctx, variant: number): void {
  c.save();
  softShadow(c, 0, 0, 92, 44, 0.28);
  if (variant === 0) {
    // Broken solar array truss (~190px wide)
    matteRect(c, -18, -14, 36, 28, 4, lgrad(c, -18, -14, 18, 14, [[0, '#8998b0'], [0.5, '#55627d'], [1, '#26304a']]), 'rgba(190,210,245,0.16)');
    for (const sx of [-1, 1]) {
      c.save();
      c.scale(sx, 1);
      matteRect(c, 22, -34, 72, 26, 2, lgrad(c, 22, -34, 94, -8, [[0, '#405d94'], [0.5, '#2a3d6b'], [1, '#15213f']]), 'rgba(140,190,255,0.14)');
      for (let x = 30; x < 90; x += 14) line(c, x, -34, x, -8, 'rgba(150,200,255,0.18)', 1);
      matteRect(c, 30, 10, 52, 20, 2, '#364b78');
      for (let x = 36; x < 78; x += 14) line(c, x, 10, x, 30, 'rgba(150,200,255,0.14)', 1);
      c.restore();
    }
    glowHex(c, 0, 0, 18, 0x6fa8ff, 0.35, 'lighter');
    circle(c, 0, 0, 3, '#c8e8ff');
  } else if (variant === 1) {
    // Fractured habitat ring (~110px)
    c.strokeStyle = 'rgba(96,110,146,0.75)';
    c.lineWidth = 14;
    c.beginPath();
    c.arc(0, 0, 52, 0.3, 4.4);
    c.stroke();
    c.strokeStyle = 'rgba(170,195,235,0.25)';
    c.lineWidth = 2;
    c.beginPath();
    c.arc(0, 0, 52, 0.3, 4.4);
    c.stroke();
    c.save();
    c.rotate(-0.4);
    matteRect(c, -12, -62, 24, 124, 6, '#5c6884');
    c.restore();
    glowHex(c, -40, -32, 16, 0xff5a7a, 0.45, 'lighter');
  } else {
    // Large scorched asteroid (~90px)
    const r = rnd(882);
    const pts: number[] = [];
    for (let k = 0; k < 9; k++) {
      const a = (k / 9) * TAU;
      const d = 44 * (0.72 + r() * 0.35);
      pts.push(Math.cos(a) * d, Math.sin(a) * d * 0.86);
    }
    mattePoly(c, pts, lgrad(c, -44, -44, 44, 44, [[0, '#6b7088'], [0.5, '#383e56'], [1, '#181c2e']]), 'rgba(190,200,235,0.18)', 'rgba(2,2,10,0.24)');
    for (let k = 0; k < 5; k++) {
      const a = r() * TAU;
      const d = r() * 26;
      circle(c, Math.cos(a) * d, Math.sin(a) * d, 3 + r() * 6, 'rgba(10,12,24,0.45)', 'rgba(150,160,195,0.12)', 1);
    }
  }
  c.restore();
}

function stage8(scene: Phaser.Scene): void {
  tex(scene, 's8_far', W, H, (c) => {
    bgGradient(c, '#02040d', '#0a1230', '#02040d', 0.5);
    const r = rnd(801);
    // Soft purple-blue nebula (restrained, leaves plenty of negative space)
    for (let i = 0; i < 9; i++) {
      const x = r() * W;
      const y = r() * H;
      const rad = 130 + r() * 150;
      wrapY(c, y, (dy) => softCloud(c, x, y + dy, rad, rad * 0.7, i % 3 === 0 ? 'rgba(104,72,210,0.3)' : i % 3 === 1 ? 'rgba(36,132,196,0.24)' : 'rgba(170,64,196,0.22)', 0.34), 170);
    }
    for (let i = 0; i < 150; i++) {
      const x = r() * W;
      const y = r() * H;
      const rad = r() < 0.93 ? 0.4 + r() * 1.0 : 1.4 + r() * 1.1;
      const a = 0.22 + r() * 0.55;
      wrapY(c, y, (dy) => circle(c, x, y + dy, rad, `rgba(${r() > 0.7 ? '170,220,255' : '255,255,255'},${a})`), 8);
    }
  });
  finish(scene, 's8_far', 'space', 801, { desaturate: 0.14, darken: 0.12, noiseAlpha: 0.55 });

  tex(scene, 's8_earth', 1200, 1000, (c) => {
    const cx = 600;
    const cy = 1120;
    const r = 900;
    c.save();
    c.globalCompositeOperation = 'lighter';
    c.fillStyle = rgrad(c, cx, cy, r * 0.86, r + 140, [
      [0, 'rgba(60,170,255,0)'],
      [0.62, 'rgba(70,180,255,0.42)'],
      [0.82, 'rgba(110,220,255,0.28)'],
      [1, 'rgba(70,180,255,0)'],
    ]);
    c.beginPath();
    c.arc(cx, cy, r + 140, 0, TAU);
    c.fill();
    c.restore();
    drawEarthBand(c, cx, cy, r);
    c.save();
    c.beginPath();
    c.arc(cx, cy, r, 0, TAU);
    c.clip();
    const rndEarth = rnd(8809);
    for (let i = 0; i < 14; i++) {
      const ax = cx + (rndEarth() - 0.5) * r * 1.35;
      const ay = cy - r + 26 + rndEarth() * 150;
      softCloud(c, ax, ay, 70 + rndEarth() * 110, 10 + rndEarth() * 16, 'rgba(225,246,255,0.32)', 0.18 + rndEarth() * 0.14);
    }
    c.restore();
    c.save();
    c.globalCompositeOperation = 'lighter';
    c.strokeStyle = 'rgba(140,230,255,0.72)';
    c.lineWidth = 7;
    c.shadowColor = 'rgba(90,200,255,0.65)';
    c.shadowBlur = 22;
    c.beginPath();
    c.arc(cx, cy, r, 0, TAU);
    c.stroke();
    c.restore();
  });
  finish(scene, 's8_earth', 'space', 803, { desaturate: 0.12, darken: 0.1, noiseAlpha: 0.35 });

  // Separate slow-drifting nebula veil (ADD)
  tex(scene, 's8_nebula', W, H, (c) => {
    const r = rnd(804);
    for (let i = 0; i < 5; i++) {
      const x = r() * W;
      const y = r() * H;
      const rad = 160 + r() * 120;
      // Horizontal + vertical wrapping keeps the drifting nebula free of side seams.
      wrapXY(c, x, y, W, H, rad + 4, (px, py) => softCloud(c, px, py, rad, rad * 0.65, i % 2 ? 'rgba(120,86,230,0.2)' : 'rgba(60,150,220,0.18)', 0.28));
    }
  });

  tex(scene, 's8_near', W, H, (c) => {
    // Deliberate negative space: only 4 large/medium wrecks, no dense small satellites
    const landmarks: [number, number, number, number][] = [
      [150, 210, 1.0, 0],
      [420, 590, 0.85, 1],
      [110, 820, 0.7, 2],
      [430, 80, 0.6, 2],
    ];
    for (const [x, y, s, variant] of landmarks) {
      wrapY(c, y, (dy) => {
        c.save();
        c.translate(x, y + dy);
        c.scale(s, s);
        drawStationWreck(c, variant);
        c.restore();
      }, 110);
    }
    const r = rnd(802);
    for (let i = 0; i < 24; i++) {
      const x = r() * W;
      const y = r() * H;
      wrapY(c, y, (dy) => circle(c, x, y + dy, 0.5 + r() * 0.9, `rgba(220,238,255,${0.22 + r() * 0.4})`), 5);
    }
  });
  finish(scene, 's8_near', 'space', 802, { desaturate: 0.14, darken: 0.12, noiseAlpha: 0.45 });
}

/* ================================================================== */
/*  STAGE EX — SKY SANCTUARY                                           */
/* ================================================================== */

function drawFloatingIsland(c: Ctx, x: number, y: number, w: number, h: number, seed: number, variant: number): void {
  const rrnd = rnd(seed);
  softCloud(c, x, y + h + 12, w * 0.85, h * 0.7, 'rgba(238,248,255,0.8)', 0.4);
  softShadow(c, x, y + h * 0.5, w * 0.52, h * 0.55, 0.32);
  mattePoly(c, [x - w / 2 + 10, y, x + w / 2 - 10, y, x + w * 0.28, y + h * 0.66, x + w * 0.05, y + h, x - w * 0.16, y + h * 0.8, x - w * 0.38, y + h * 0.42], lgrad(c, 0, y, 0, y + h, [[0, '#9a8a78'], [0.5, '#6a5e5e'], [1, '#3e3a52']]), 'rgba(255,240,210,0.16)', 'rgba(20,18,40,0.16)');
  matteRect(c, x - w / 2, y - h * 0.24, w, h * 0.3, 10, lgrad(c, x - w / 2, y - h * 0.24, x + w / 2, y + h * 0.06, [[0, '#f4f7fc'], [0.5, '#e2ebf5'], [1, '#b2c4dc']]), 'rgba(255,255,255,0.5)');
  rr(c, x - w / 2 + 10, y - h * 0.24 + 7, w - 20, 4, 2);
  c.fillStyle = '#ffd76a';
  c.fill();
  const n = variant === 0 ? 3 : variant === 1 ? 4 : variant === 2 ? 2 : 5;
  for (let i = 0; i < n; i++) {
    const cx = x - w * 0.32 + (i * w * 0.64) / Math.max(1, n - 1);
    const ch = h * (0.3 + rrnd() * 0.24);
    matteRect(c, cx - 6, y - h * 0.24 - ch, 12, ch, 4, lgrad(c, cx - 6, 0, cx + 6, 0, [[0, '#c2d0e4'], [0.5, '#f6faff'], [1, '#93a8c4']]));
    matteRect(c, cx - 9, y - h * 0.24 - ch - 4, 18, 5, 2, '#ffd76a');
  }
  if (variant === 1 || variant === 3) {
    c.save();
    c.strokeStyle = '#ffd76a';
    c.lineWidth = 4;
    c.shadowColor = '#ffd76a';
    c.shadowBlur = 10;
    c.beginPath();
    c.ellipse(x, y - h * 0.52, w * 0.2, h * 0.14, 0, 0, TAU);
    c.stroke();
    c.restore();
  }
  if (variant === 2) {
    // broken arch
    c.strokeStyle = 'rgba(230,238,248,0.75)';
    c.lineWidth = 6;
    c.beginPath();
    c.arc(x, y - h * 0.24, w * 0.24, Math.PI * 1.05, Math.PI * 1.9);
    c.stroke();
  }
}

function stageEX(scene: Phaser.Scene): void {
  tex(scene, 'sEX_far', W, H, (c) => {
    bgGradient(c, '#3f708e', '#8dc4d9', '#3f708e', 0.5);
    glowHex(c, 270, 430, 300, 0xffe9a8, 0.28);
    glowHex(c, 270, 430, 120, 0xffffff, 0.2);
    const r = rnd(901);
    for (let i = 0; i < 34; i++) {
      const x = r() * W;
      const y = r() * H;
      const rad = 90 + r() * 150;
      wrapY(c, y, (dy) => softCloud(c, x, y + dy, rad, rad * 0.48, i % 3 === 0 ? 'rgba(255,255,255,0.55)' : i % 3 === 1 ? 'rgba(170,215,236,0.52)' : 'rgba(236,246,252,0.44)', 0.42), 130);
    }
    c.fillStyle = lgrad(c, 0, 0, 0, H, [[0, 'rgba(14,34,62,0.24)'], [0.5, 'rgba(14,34,62,0.1)'], [1, 'rgba(14,34,62,0.24)']]);
    c.fillRect(0, 0, W, H);
    for (const [x, y, w, v] of [[110, 210, 130, 0], [420, 650, 150, 1], [300, 60, 90, 2]] as [number, number, number, number][]) {
      wrapY(c, y, (dy) => {
        softCloud(c, x, y + dy + 14, w * 0.8, 38, 'rgba(255,255,255,0.6)', 0.3);
        softShadow(c, x, y + dy + 34, w * 0.5, 24, 0.24);
        mattePoly(c, [x - w / 2, y + dy, x + w / 2, y + dy, x + w * 0.25, y + dy + 46, x, y + dy + 70, x - w * 0.3, y + dy + 44], 'rgba(84,112,142,0.65)', 'rgba(240,248,255,0.18)', 'rgba(24,38,62,0.14)');
        matteRect(c, x - w / 2, y + dy - 9, w, 12, 5, 'rgba(230,238,248,0.8)');
      }, 100);
    }
  });
  finish(scene, 'sEX_far', 'marble', 901, { desaturate: 0.16, darken: 0.15, noiseAlpha: 0.5 });

  tex(scene, 'sEX_near', W, H, (c) => {
    const r = rnd(902);
    c.fillStyle = lgrad(c, 0, 0, 0, H, [[0, 'rgba(150,200,220,0.18)'], [0.5, 'rgba(200,230,242,0.1)'], [1, 'rgba(150,200,220,0.18)']]);
    c.fillRect(0, 0, W, H);
    for (let i = 0; i < 22; i++) {
      const x = r() * W;
      const y = r() * H;
      const rad = 80 + r() * 110;
      wrapY(c, y, (dy) => softCloud(c, x, y + dy, rad, rad * 0.34, i % 2 ? 'rgba(255,255,255,0.7)' : 'rgba(190,228,242,0.65)', 0.36), 110);
    }
    const islands: [number, number, number, number, number, number][] = [
      [140, 240, 172, 120, 911, 0],
      [402, 630, 196, 138, 912, 1],
      [284, 850, 150, 104, 913, 2],
      [350, 110, 118, 86, 914, 3],
    ];
    for (const [x, y, w, h, seed, v] of islands) {
      wrapY(c, y, (dy) => drawFloatingIsland(c, x, y + dy, w, h, seed, v), 160);
    }
    const falls: [number, number, number][] = [[66, 250, 330], [486, 646, 300], [346, 854, 150]];
    for (const [x, y, len] of falls) {
      wrapY(c, y + len / 2, (dy) => {
        c.fillStyle = lgrad(c, 0, y + dy, 0, y + dy + len, [[0, 'rgba(235,252,255,0.72)'], [0.6, 'rgba(190,236,250,0.45)'], [1, 'rgba(255,255,255,0)']]);
        c.beginPath();
        c.moveTo(x - 8, y + dy);
        c.bezierCurveTo(x - 14, y + dy + len * 0.4, x - 20, y + dy + len * 0.8, x - 34, y + dy + len);
        c.lineTo(x + 34, y + dy + len);
        c.bezierCurveTo(x + 20, y + dy + len * 0.8, x + 14, y + dy + len * 0.4, x + 8, y + dy);
        c.closePath();
        c.fill();
        for (let k = 0; k < 6; k++) {
          const ox = (r() - 0.5) * 14;
          c.beginPath();
          c.moveTo(x + ox, y + dy + 6);
          c.quadraticCurveTo(x + ox * 1.5, y + dy + len * 0.5, x + ox * 2.2, y + dy + len - 6);
          c.strokeStyle = 'rgba(255,255,255,0.5)';
          c.lineWidth = 1.4;
          c.stroke();
        }
        softCloud(c, x, y + dy + len, 70, 32, 'rgba(255,255,255,0.8)', 0.36);
      }, 200);
    }
    for (const [x, y] of [[236, 146], [360, 532], [188, 766]] as [number, number][]) {
      wrapY(c, y, (dy) => {
        c.fillStyle = lgrad(c, 0, y + dy - 120, 0, y + dy + 40, [[0, 'rgba(255,225,150,0)'], [0.65, 'rgba(255,230,160,0.42)'], [1, 'rgba(255,250,220,0.7)']]);
        c.beginPath();
        c.moveTo(x - 18, y + dy - 120);
        c.lineTo(x + 18, y + dy - 120);
        c.lineTo(x + 8, y + dy + 30);
        c.lineTo(x - 8, y + dy + 30);
        c.closePath();
        c.fill();
        c.strokeStyle = 'rgba(255,240,190,0.6)';
        c.lineWidth = 2;
        c.beginPath();
        c.ellipse(x, y + dy + 26, 30, 10, 0, 0, TAU);
        c.stroke();
        glowHex(c, x, y + dy + 26, 42, 0xffd76a, 0.42, 'lighter');
      }, 150);
    }
    for (let i = 0; i < 45; i++) {
      const x = r() * W;
      const y = r() * H;
      wrapY(c, y, (dy) => circle(c, x, y + dy, 0.8 + r() * 1.6, `rgba(255,238,170,${0.3 + r() * 0.4})`), 20);
    }
  });
  finish(scene, 'sEX_near', 'marble', 902, { desaturate: 0.16, darken: 0.15 });
}

/* ================================================================== */
/*  TITLE + SHARED                                                     */
/* ================================================================== */

function title(scene: Phaser.Scene): void {
  tex(scene, 'title_bg', W, H, (c) => {
    bgGradient(c, '#02030c', '#0a1236', '#02030c', 0.56);
    const r = rnd(9901);
    for (let i = 0; i < 18; i++) {
      const x = r() * W;
      const y = r() * H;
      const rad = 110 + r() * 150;
      wrapY(c, y, (dy) => softCloud(c, x, y + dy, rad, rad * 0.64, i % 3 === 0 ? 'rgba(100,70,220,0.34)' : i % 3 === 1 ? 'rgba(30,150,220,0.26)' : 'rgba(210,70,200,0.2)', 0.34), 170);
    }
    for (let i = 0; i < 240; i++) {
      const x = r() * W;
      const y = r() * H;
      const rad = r() < 0.9 ? 0.45 + r() * 1.0 : 1.3 + r() * 1.2;
      wrapY(c, y, (dy) => circle(c, x, y + dy, rad, `rgba(${r() > 0.72 ? '160,220,255' : '255,255,255'},${0.2 + r() * 0.6})`), 6);
    }
    const earthY = 1105;
    const er = 440;
    c.save();
    c.globalCompositeOperation = 'lighter';
    c.fillStyle = rgrad(c, 270, earthY, er * 0.8, er + 110, [[0, 'rgba(60,170,255,0)'], [0.65, 'rgba(70,180,255,0.48)'], [0.86, 'rgba(110,220,255,0.36)'], [1, 'rgba(70,180,255,0)']]);
    c.beginPath();
    c.arc(270, earthY, er + 110, 0, TAU);
    c.fill();
    c.restore();
    drawEarthBand(c, 270, earthY, er);
    c.strokeStyle = 'rgba(140,228,255,0.75)';
    c.lineWidth = 4;
    c.beginPath();
    c.arc(270, earthY, er, 0, TAU);
    c.stroke();
    c.fillStyle = lgrad(c, 0, 0, 0, 640, [[0, 'rgba(2,3,12,0.26)'], [0.75, 'rgba(2,3,12,0.08)'], [1, 'rgba(2,3,12,0)']]);
    c.fillRect(0, 0, W, 660);
  });
  finish(scene, 'title_bg', 'space', 9901, { desaturate: 0.14, darken: 0.12, noiseAlpha: 0.45 });

  tex(scene, 'vignette', W, H, (c) => {
    c.fillStyle = rgrad(c, 270, 480, 260, 640, [
      [0, 'rgba(0,0,0,0)'],
      [0.7, 'rgba(0,0,0,0.14)'],
      [1, 'rgba(0,0,0,0.58)'],
    ]);
    c.fillRect(0, 0, W, H);
  });

  // Cinematic stage vignette sitting above weather and below combat layers.
  tex(scene, 'bg_vignette', W, H, (c) => {
    c.fillStyle = rgrad(c, 270, 460, 180, 650, [
      [0, 'rgba(2,4,12,0)'],
      [0.52, 'rgba(2,4,12,0.05)'],
      [0.78, 'rgba(2,4,12,0.22)'],
      [1, 'rgba(2,4,12,0.66)'],
    ]);
    c.fillRect(0, 0, W, H);
    // subtle corner falloff
    for (const [cx, cy] of [[0, 0], [W, 0], [0, H], [W, H]] as [number, number][]) {
      const g = rgrad(c, cx, cy, 0, 320, [[0, 'rgba(2,4,12,0.34)'], [0.55, 'rgba(2,4,12,0.12)'], [1, 'rgba(2,4,12,0)']]);
      c.fillStyle = g;
      c.fillRect(0, 0, W, H);
    }
  });

  tex(scene, 'title_planet_ring', 360, 360, (c) => {
    c.strokeStyle = 'rgba(120,220,255,0.28)';
    c.lineWidth = 2;
    c.setLineDash([10, 12]);
    c.beginPath();
    c.arc(180, 180, 150, 0, TAU);
    c.stroke();
    c.setLineDash([]);
    c.strokeStyle = 'rgba(170,140,255,0.26)';
    c.lineWidth = 1.4;
    c.beginPath();
    c.arc(180, 180, 168, 0, TAU);
    c.stroke();
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + 0.4;
      circle(c, 180 + Math.cos(a) * 150, 180 + Math.sin(a) * 150, 3.5, '#7ef2ff');
    }
  });
}

/* ================================================================== */
/*  L2 MIDGROUND + L4 FOREGROUND — STAGES 02..08 & EX                  */
/*  Staggered scroll speeds create true flight depth; L4 stays at the   */
/*  screen edges so bullet/hitbox readability is never compromised.     */
/* ================================================================== */

interface EdgeForeStyle {
  fill: string;
  rim: string;
  streak: string;
  seed: number;
  count?: number;
  reach?: [number, number];
  accent?: 'leaf' | 'girder' | 'foam' | 'ice' | 'basalt' | 'neon' | 'shard' | 'cloud';
}

/** Shared L4 edge-silhouette builder with themed accents and sparse speed streaks. */
function drawEdgeFore(c: Ctx, style: EdgeForeStyle): void {
  const r = rnd(style.seed);
  const count = style.count ?? 7;
  const [minReach, maxReach] = style.reach ?? [64, 124];
  for (let i = 0; i < count; i++) {
    const left = i % 2 === 0;
    const y = 55 + i * (H / count) + (r() - 0.5) * 42;
    wrapY(c, y, (dy) => {
      const yy = y + dy;
      const reach = minReach + r() * (maxReach - minReach);
      const edge = left ? -10 : W + 10;
      const s = left ? 1 : -1;
      c.beginPath();
      c.moveTo(edge, yy - 38);
      c.lineTo(edge + s * reach * 0.4, yy - 24);
      c.lineTo(edge + s * reach, yy + 4);
      c.lineTo(edge + s * reach * 0.52, yy + 34);
      c.lineTo(edge, yy + 44);
      c.closePath();
      c.fillStyle = style.fill;
      c.fill();
      c.strokeStyle = style.rim;
      c.lineWidth = 1.5;
      c.beginPath();
      c.moveTo(edge + s * reach * 0.4, yy - 24);
      c.lineTo(edge + s * reach, yy + 4);
      c.stroke();

      switch (style.accent) {
        case 'leaf': {
          // Hanging vine + broad leaf silhouette
          line(c, edge + s * reach * 0.55, yy - 10, edge + s * reach * 0.42, yy - 82, style.fill, 3);
          softCloud(c, edge + s * reach * 0.45, yy - 80, 22, 11, style.rim, 0.28);
          break;
        }
        case 'girder': {
          // Steel strut + amber warning chevron
          c.strokeStyle = style.rim;
          c.lineWidth = 3;
          c.beginPath();
          c.moveTo(edge + s * reach * 0.35, yy - 16);
          c.lineTo(edge + s * reach * 0.72, yy - 62);
          c.stroke();
          for (let k = 0; k < 3; k++) {
            line(c, edge + s * (14 + k * 12), yy + 10, edge + s * (22 + k * 12), yy + 22, style.rim, 2);
          }
          break;
        }
        case 'foam': {
          // Crashing wave crest + spray dots
          c.strokeStyle = style.rim;
          c.lineWidth = 2.4;
          c.beginPath();
          c.moveTo(edge + s * reach * 0.25, yy - 20);
          c.quadraticCurveTo(edge + s * reach * 0.9, yy - 44, edge + s * (reach + 22), yy + 10);
          c.stroke();
          for (let k = 0; k < 4; k++) circle(c, edge + s * (reach * (0.6 + k * 0.14)), yy - 26 - r() * 24, 1.8 + r() * 2, style.rim);
          break;
        }
        case 'ice': {
          // Jagged crystal spike
          mattePoly(c, [edge + s * reach * 0.45, yy - 8, edge + s * reach * 0.72, yy - 78, edge + s * reach * 0.86, yy - 12], style.fill, style.rim, 'rgba(10,26,44,0.2)');
          break;
        }
        case 'basalt': {
          // Glowing slag crack
          line(c, edge + s * reach * 0.42, yy - 16, edge + s * reach * 0.78, yy - 58, style.rim, 2.2);
          glowHex(c, edge + s * reach * 0.7, yy - 42, 18, 0xff6a2a, 0.22, 'lighter');
          break;
        }
        case 'neon': {
          // Neon edge strip + billboard bracket
          line(c, edge + s * reach * 0.32, yy - 16, edge + s * reach * 0.9, yy + 2, style.rim, 2.6);
          matteRect(c, edge + (left ? 8 : -44), yy - 54, 36, 18, 3, style.fill, style.rim);
          break;
        }
        case 'shard': {
          // Angular asteroid shard
          mattePoly(c, [edge + s * reach * 0.3, yy - 18, edge + s * reach * 0.74, yy - 52, edge + s * reach, yy + 2, edge + s * reach * 0.58, yy + 24], style.fill, style.rim, 'rgba(2,4,12,0.3)');
          break;
        }
        case 'cloud': {
          // Golden cloud bank + temple eave corner
          softCloud(c, edge + s * reach * 0.55, yy - 18, reach * 0.72, 32, style.rim, 0.22);
          line(c, edge, yy - 44, edge + s * reach * 0.86, yy - 30, style.rim, 2.2);
          break;
        }
      }
    }, 95);
  }
  // Sparse low-alpha speed ribbons across the centre (flight cue, never obscures bullets).
  for (let i = 0; i < 12; i++) {
    const x = r() * W;
    const y = r() * H;
    wrapY(c, y, (dy) => line(c, x, y + dy, x + 100 + r() * 120, y + dy + 14, style.streak, 1.4), 30);
  }
}

function extraStage2(scene: Phaser.Scene): void {
  // L2: canopy shadow bands + stepped jungle temple terraces + distant falls
  tex(scene, 's2_mid', W, H, (c) => {
    const r = rnd(203);
    for (let i = 0; i < 9; i++) {
      const y = 60 + i * 108 + (r() - 0.5) * 24;
      wrapY(c, y, (dy) => {
        softCloud(c, 90 + r() * 360, y + dy, 220, 48, 'rgba(6,36,28,0.42)', 0.5);
        line(c, -10, y + dy, W + 10, y + dy + 18, 'rgba(120,220,150,0.10)', 2);
      }, 70);
    }
    for (let i = 0; i < 5; i++) {
      const left = i % 2 === 0;
      const x = left ? 36 + r() * 110 : W - 150 + r() * 110;
      const y = 110 + i * 185;
      wrapY(c, y, (dy) => {
        const yy = y + dy;
        // Ancient stepped stone terrace half-swallowed by the jungle
        for (let tier = 0; tier < 3; tier++) {
          matteRect(c, x + tier * 8, yy + tier * 24, 118 - tier * 18, 22, 3, 'rgba(34,58,48,0.72)', 'rgba(150,225,170,0.20)');
        }
        // Stone relief circle carved into the façade
        c.strokeStyle = 'rgba(150,225,170,0.24)';
        c.lineWidth = 1.4;
        circle(c, x + 46, yy + 62, 13, 'none', 'rgba(150,225,170,0.24)', 1.4);
        softCloud(c, x + 60, yy - 10, 70, 26, 'rgba(30,96,62,0.45)', 0.42);
      }, 120);
    }
    // Hanging lianas between canopy tiers
    for (let i = 0; i < 14; i++) {
      const x = r() * W;
      const y = r() * H;
      wrapY(c, y, (dy) => line(c, x, y + dy, x + (r() - 0.5) * 24, y + dy + 70 + r() * 80, 'rgba(24,78,54,0.45)', 1.4), 180);
    }
  });
  finish(scene, 's2_mid', 'jungle', 203, { desaturate: 0.2, darken: 0.2, noiseAlpha: 0.45 });

  // L4: edge fronds + hanging vines + drifting leaves
  tex(scene, 's2_fore', W, H, (c) => {
    drawEdgeFore(c, {
      fill: 'rgba(6,30,24,0.78)', rim: 'rgba(110,225,150,0.36)', streak: 'rgba(160,255,190,0.07)',
      seed: 204, count: 8, reach: [76, 130], accent: 'leaf',
    });
    const r = rnd(2041);
    for (let i = 0; i < 10; i++) {
      const x = r() * W;
      const y = r() * H;
      wrapY(c, y, (dy) => {
        c.fillStyle = 'rgba(150,240,160,0.14)';
        c.beginPath();
        c.ellipse(x, y + dy, 4 + r() * 3, 2, r() * 3, 0, TAU);
        c.fill();
      }, 10);
    }
  });
}

function extraStage3(scene: Phaser.Scene): void {
  // L2: hangars, missile silos, radar towers, smokestacks
  tex(scene, 's3_mid', W, H, (c) => {
    const r = rnd(303);
    for (let i = 0; i < 6; i++) {
      const left = i % 2 === 0;
      const x = left ? 24 + r() * 130 : W - 165 + r() * 130;
      const y = 90 + i * 155 + r() * 30;
      wrapY(c, y, (dy) => {
        const yy = y + dy;
        if (i % 3 === 0) {
          // Radar tower + dish
          mattePoly(c, [x + 34, yy + 40, x + 46, yy - 64, x + 58, yy + 40], 'rgba(36,48,52,0.82)', 'rgba(180,205,205,0.18)', 'rgba(6,12,16,0.3)');
          c.strokeStyle = 'rgba(180,205,205,0.32)';
          c.lineWidth = 2;
          c.beginPath();
          c.ellipse(x + 52, yy - 64, 22, 8, -0.35, 0, TAU);
          c.stroke();
          glowHex(c, x + 52, yy - 64, 12, 0xff5a3c, 0.38, 'lighter');
        } else if (i % 3 === 1) {
          // Ribbed hangar with amber lit doorway
          mattePoly(c, [x - 10, yy + 44, x + 12, yy - 26, x + 124, yy - 26, x + 146, yy + 44], 'rgba(40,52,56,0.82)', 'rgba(180,205,205,0.18)', 'rgba(4,10,14,0.35)');
          c.strokeStyle = 'rgba(10,18,22,0.5)';
          c.lineWidth = 1.6;
          for (let k = 1; k < 5; k++) line(c, x - 10 + k * 31, yy + 42, x + 12 + k * 25, yy - 24, 'rgba(10,18,22,0.45)', 1.6);
          c.fillStyle = 'rgba(255,196,70,0.22)';
          c.fillRect(x + 44, yy + 6, 52, 36);
        } else {
          // Twin missile silos + vent pipes
          for (const ox of [0, 38]) {
            matteRect(c, x + ox, yy - 22, 30, 62, 4, 'rgba(38,50,54,0.84)', 'rgba(180,205,205,0.2)');
            c.fillStyle = 'rgba(255,196,70,0.28)';
            c.fillRect(x + ox + 8, yy - 26, 14, 4);
          }
          matteRect(c, x + 82, yy - 48, 16, 88, 3, 'rgba(30,40,44,0.8)', 'rgba(180,205,205,0.14)');
          softCloud(c, x + 90, yy - 68, 32, 18, 'rgba(120,135,140,0.32)', 0.35);
        }
      }, 120);
    }
    for (let i = 0; i < 20; i++) line(c, r() * W, r() * H, r() * W, r() * H, 'rgba(160,190,190,0.05)', 1);
  });
  finish(scene, 's3_mid', 'concrete', 303, { desaturate: 0.22, darken: 0.2, noiseAlpha: 0.45 });

  tex(scene, 's3_fore', W, H, (c) => {
    drawEdgeFore(c, {
      fill: 'rgba(8,16,20,0.76)', rim: 'rgba(255,196,70,0.42)', streak: 'rgba(255,205,120,0.07)',
      seed: 304, count: 7, reach: [70, 120], accent: 'girder',
    });
  });
}

function extraStage4(scene: Phaser.Scene): void {
  // L2: distant fleet silhouettes, squall shelves, wave ridges
  tex(scene, 's4_mid', W, H, (c) => {
    const r = rnd(403);
    for (let i = 0; i < 8; i++) {
      const y = 60 + i * 122 + (r() - 0.5) * 24;
      wrapY(c, y, (dy) => {
        softCloud(c, 120 + r() * 300, y + dy, 230, 40, i % 2 ? 'rgba(70,130,175,0.34)' : 'rgba(6,22,44,0.44)', 0.45);
        line(c, -10, y + dy, W + 10, y + dy + Math.sin(i) * 16, 'rgba(150,210,245,0.16)', 2);
      }, 70);
    }
    const ships: [number, number, number][] = [[96, 220, 1], [420, 520, 0.8], [140, 780, 0.7]];
    for (const [x, y, s] of ships) {
      wrapY(c, y, (dy) => {
        c.save();
        c.translate(x, y + dy);
        c.scale(s, s);
        mattePoly(c, [-62, 12, -48, -10, 46, -10, 62, 12, 48, 22, -52, 22], 'rgba(16,34,54,0.78)', 'rgba(150,205,240,0.22)', 'rgba(2,10,22,0.3)');
        matteRect(c, -16, -36, 32, 28, 3, 'rgba(22,42,64,0.82)', 'rgba(150,205,240,0.2)');
        line(c, 0, -36, 0, -66, 'rgba(150,205,240,0.42)', 2);
        glowHex(c, 0, -66, 9, 0xffe14a, 0.32, 'lighter');
        line(c, -78, 24, 78, 24, 'rgba(205,240,255,0.26)', 2);
        c.restore();
      }, 110);
    }
  });
  finish(scene, 's4_mid', 'ocean', 403, { desaturate: 0.18, darken: 0.18, noiseAlpha: 0.45 });

  tex(scene, 's4_fore', W, H, (c) => {
    drawEdgeFore(c, {
      fill: 'rgba(4,22,44,0.74)', rim: 'rgba(200,240,255,0.48)', streak: 'rgba(170,220,255,0.07)',
      seed: 404, count: 7, reach: [76, 128], accent: 'foam',
    });
  });
}

function extraStage5(scene: Phaser.Scene): void {
  // L2: faceted glacier ridges, icebergs, polar relay masts
  tex(scene, 's5_mid', W, H, (c) => {
    const r = rnd(503);
    for (let i = 0; i < 7; i++) {
      const y = 70 + i * 142 + r() * 30;
      wrapY(c, y, (dy) => {
        const yy = y + dy;
        mattePoly(c, [-10, yy + 48, 70 + r() * 60, yy - 22, 180 + r() * 60, yy + 6, 290 + r() * 50, yy - 30, W + 10, yy + 48], 'rgba(160,206,232,0.36)', 'rgba(240,252,255,0.3)', 'rgba(30,70,108,0.2)');
        softCloud(c, 80 + r() * 380, yy + 22, 200, 34, 'rgba(240,252,255,0.28)', 0.4);
      }, 100);
    }
    for (const [x, y] of [[92, 300], [440, 710]] as [number, number][]) {
      wrapY(c, y, (dy) => {
        line(c, x, y + dy + 30, x, y + dy - 62, 'rgba(210,238,252,0.52)', 2.4);
        c.strokeStyle = 'rgba(210,238,252,0.42)';
        c.lineWidth = 1.6;
        c.beginPath();
        c.arc(x, y + dy - 62, 14, Math.PI, TAU);
        c.stroke();
        glowHex(c, x, y + dy - 66, 12, 0x6a2cff, 0.42, 'lighter');
      }, 100);
    }
  });
  finish(scene, 's5_mid', 'ice', 503, { desaturate: 0.16, darken: 0.16, noiseAlpha: 0.45 });

  tex(scene, 's5_fore', W, H, (c) => {
    drawEdgeFore(c, {
      fill: 'rgba(22,48,76,0.72)', rim: 'rgba(220,248,255,0.5)', streak: 'rgba(225,248,255,0.08)',
      seed: 504, count: 8, reach: [66, 112], accent: 'ice',
    });
  });
}

function extraStage6(scene: Phaser.Scene): void {
  // L2: smelter towers, furnace silos, pipe bridges, molten cascades
  tex(scene, 's6_mid', W, H, (c) => {
    const r = rnd(603);
    for (let i = 0; i < 6; i++) {
      const left = i % 2 === 0;
      const x = left ? 28 + r() * 120 : W - 160 + r() * 120;
      const y = 90 + i * 158;
      wrapY(c, y, (dy) => {
        const yy = y + dy;
        if (i % 2 === 0) {
          // Furnace tower with glowing slotted windows
          matteRect(c, x, yy - 56, 76, 104, 5, 'rgba(30,22,24,0.86)', 'rgba(180,130,110,0.2)');
          for (let k = 0; k < 3; k++) {
            c.fillStyle = 'rgba(255,140,50,0.42)';
            c.fillRect(x + 12 + k * 21, yy - 40, 12, 18);
          }
          line(c, x + 38, yy - 56, x + 38, yy - 96, 'rgba(110,100,105,0.6)', 4);
          glowHex(c, x + 38, yy - 96, 14, 0xff6a2a, 0.3, 'lighter');
        } else {
          // Molten pipe bridge + industrial silo
          matteRect(c, x + 10, yy - 24, 54, 74, 12, 'rgba(28,20,22,0.86)', 'rgba(180,130,110,0.22)');
          c.strokeStyle = 'rgba(140,120,120,0.55)';
          c.lineWidth = 9;
          c.beginPath();
          c.moveTo(x + 64, yy + 10);
          c.lineTo(x + 148, yy + 10);
          c.lineTo(x + 148, yy + 66);
          c.stroke();
          line(c, x + 64, yy + 10, x + 148, yy + 10, 'rgba(255,120,40,0.35)', 2);
        }
        softCloud(c, x + 40, yy + 48, 90, 26, 'rgba(255,110,40,0.24)', 0.36);
      }, 120);
    }
  });
  finish(scene, 's6_mid', 'basalt', 603, { desaturate: 0.18, darken: 0.16, noiseAlpha: 0.45 });

  tex(scene, 's6_fore', W, H, (c) => {
    drawEdgeFore(c, {
      fill: 'rgba(16,10,12,0.82)', rim: 'rgba(255,140,60,0.46)', streak: 'rgba(255,150,70,0.08)',
      seed: 604, count: 8, reach: [66, 116], accent: 'basalt',
    });
  });
}

function extraStage7(scene: Phaser.Scene): void {
  // L2: mid-rise towers, holographic panels, skybridges
  tex(scene, 's7_mid', W, H, (c) => {
    const r = rnd(703);
    const accents = ['rgba(79,243,255,0.42)', 'rgba(255,79,216,0.42)', 'rgba(167,139,250,0.42)'];
    for (let i = 0; i < 10; i++) {
      const left = i % 2 === 0;
      const x = left ? 18 + r() * 150 : W - 172 + r() * 150;
      const y = 50 + i * 98 + r() * 24;
      const accent = accents[i % 3];
      wrapY(c, y, (dy) => {
        const yy = y + dy;
        const w = 78 + r() * 54;
        matteRect(c, x, yy, w, 128, 4, 'rgba(14,12,42,0.82)', 'rgba(150,190,255,0.16)');
        // Window grid + holographic vertical banner
        for (let wy = yy + 12; wy < yy + 112; wy += 18) {
          for (let wx = x + 10; wx < x + w - 12; wx += 16) {
            c.fillStyle = r() > 0.62 ? accent : 'rgba(140,170,255,0.08)';
            c.fillRect(wx, wy, 8, 6);
          }
        }
        c.fillStyle = accent;
        c.fillRect(x + w - 12, yy + 18, 6, 74);
        line(c, x + 18, yy, x + 18, yy - 28, 'rgba(160,200,255,0.45)', 1.6);
        glowHex(c, x + 18, yy - 28, 7, 0xff4d5e, 0.42, 'lighter');
      }, 150);
    }
    for (let i = 0; i < 4; i++) {
      const y = 150 + i * 225;
      wrapY(c, y, (dy) => {
        matteRect(c, 60, y + dy, W - 120, 12, 2, 'rgba(16,14,46,0.86)', 'rgba(79,243,255,0.24)');
        line(c, 60, y + dy + 7, W - 60, y + dy + 7, 'rgba(79,243,255,0.26)', 1.6);
      }, 25);
    }
  });
  finish(scene, 's7_mid', 'neon', 703, { desaturate: 0.18, darken: 0.18, noiseAlpha: 0.45 });

  tex(scene, 's7_fore', W, H, (c) => {
    drawEdgeFore(c, {
      fill: 'rgba(6,6,22,0.8)', rim: 'rgba(79,243,255,0.48)', streak: 'rgba(180,120,255,0.09)',
      seed: 704, count: 7, reach: [68, 118], accent: 'neon',
    });
  });
}

function extraStage8(scene: Phaser.Scene): void {
  // L2: restrained distant station trusses + cruiser silhouettes (keeps negative space)
  tex(scene, 's8_mid', W, H, (c) => {
    const r = rnd(805);
    const landmarks: [number, number, number][] = [[76, 250, 0.9], [454, 620, 0.75], [110, 820, 0.65]];
    for (const [x, y, s] of landmarks) {
      wrapY(c, y, (dy) => {
        c.save();
        c.translate(x, y + dy);
        c.scale(s, s);
        // Distant destroyer hull + truss arm
        mattePoly(c, [-44, 6, -26, -10, 26, -10, 44, 6, 28, 16, -28, 16], 'rgba(18,24,42,0.72)', 'rgba(120,170,230,0.22)', 'rgba(2,4,12,0.3)');
        line(c, -20, -10, -20, -34, 'rgba(120,170,230,0.36)', 2);
        line(c, -56, -28, 56, -28, 'rgba(90,120,170,0.34)', 3);
        glowHex(c, 0, -6, 10, 0xffa64a, 0.32, 'lighter');
        c.restore();
      }, 110);
    }
    for (let i = 0; i < 12; i++) {
      const x = r() * W;
      const y = r() * H;
      wrapY(c, y, (dy) => circle(c, x, y + dy, 1 + r() * 2.4, 'rgba(80,96,128,0.36)', 'rgba(150,190,240,0.18)', 0.8), 15);
    }
  });
  finish(scene, 's8_mid', 'space', 805, { desaturate: 0.14, darken: 0.12, noiseAlpha: 0.4 });

  // L4: sparse edge asteroid shards + ion streaks
  tex(scene, 's8_fore', W, H, (c) => {
    drawEdgeFore(c, {
      fill: 'rgba(8,12,24,0.76)', rim: 'rgba(150,200,255,0.36)', streak: 'rgba(140,200,255,0.06)',
      seed: 806, count: 5, reach: [52, 94], accent: 'shard',
    });
  });
}

function extraStageEX(scene: Phaser.Scene): void {
  // L2: distant floating spires, golden energy rings, cloud shelves
  tex(scene, 'sEX_mid', W, H, (c) => {
    const r = rnd(903);
    for (let i = 0; i < 6; i++) {
      const left = i % 2 === 0;
      const x = left ? 48 + r() * 120 : W - 170 + r() * 120;
      const y = 100 + i * 155;
      wrapY(c, y, (dy) => {
        const yy = y + dy;
        // Distant temple spire + layered floating plinth
        mattePoly(c, [x - 52, yy + 24, x + 52, yy + 24, x + 34, yy + 44, x, yy + 62, x - 36, yy + 44], 'rgba(96,116,140,0.52)', 'rgba(255,236,180,0.26)', 'rgba(20,36,58,0.16)');
        for (let tier = 0; tier < 3; tier++) {
          const w = 64 - tier * 14;
          mattePoly(c, [x - w / 2, yy + 20 - tier * 22, x + w / 2, yy + 20 - tier * 22, x, yy - 22 - tier * 22], 'rgba(150,128,96,0.55)', 'rgba(255,236,180,0.28)', 'rgba(30,36,56,0.16)');
        }
        glowHex(c, x, yy - 66, 22, 0xffd76a, 0.34, 'lighter');
        // Concentric golden energy ring behind the spire
        c.strokeStyle = 'rgba(255,224,140,0.28)';
        c.lineWidth = 1.6;
        c.beginPath();
        c.ellipse(x, yy - 12, 76, 24, 0, 0, TAU);
        c.stroke();
        softCloud(c, x, yy + 44, 90, 24, 'rgba(255,250,230,0.42)', 0.32);
      }, 130);
    }
  });
  finish(scene, 'sEX_mid', 'marble', 903, { desaturate: 0.16, darken: 0.15, noiseAlpha: 0.4 });

  tex(scene, 'sEX_fore', W, H, (c) => {
    drawEdgeFore(c, {
      fill: 'rgba(22,48,68,0.52)', rim: 'rgba(255,224,150,0.44)', streak: 'rgba(255,230,160,0.08)',
      seed: 904, count: 7, reach: [72, 122], accent: 'cloud',
    });
    const r = rnd(9041);
    for (let i = 0; i < 22; i++) {
      const x = r() * W;
      const y = r() * H;
      wrapY(c, y, (dy) => circle(c, x, y + dy, 1 + r() * 1.8, `rgba(255,232,160,${0.22 + r() * 0.3})`), 15);
    }
  });
}


/* ================================================================== */
/*  V3 NEW STAGES — procedural fallback (used when HD WebP is absent)  */
/* ================================================================== */

/** 03 绯红枫城：朱墙金瓦、枫树剪影与暖金灯火 */
function stageAutumnFallback(scene: Phaser.Scene): void {
  tex(scene, 'sAUT_far', W, H, (c) => {
    bgGradient(c, '#3a141c', '#7c2a22', '#2a1018', 0.5);
    glowHex(c, 270, 220, 260, 0xff9a4a, 0.22);
    const r = rnd(3101);
    for (let i = 0; i < 8; i++) {
      const y = 60 + i * 118 + r() * 30;
      const ph = r() * TAU;
      wrapY(c, y, (dy) => {
        softCloud(c, 80 + r() * 380, y + dy, 170 + r() * 80, 46, i % 2 ? 'rgba(255,150,90,0.22)' : 'rgba(60,16,24,0.4)', 0.4);
        c.strokeStyle = 'rgba(255,170,110,0.16)';
        c.lineWidth = 2;
        c.beginPath();
        for (let x = 0; x <= W; x += 36) {
          const yy = y + dy + Math.sin(x * 0.02 + ph) * 22;
          if (x === 0) c.moveTo(x, yy); else c.lineTo(x, yy);
        }
        c.stroke();
      }, 70);
    }
    // 远景城楼轮廓
    for (let i = 0; i < 6; i++) {
      const x = 40 + r() * 440;
      const y = 80 + i * 150 + r() * 30;
      wrapY(c, y, (dy) => {
        mattePoly(c, [x - 46, y + dy + 26, x - 34, y + dy - 16, x + 34, y + dy - 16, x + 46, y + dy + 26], 'rgba(54,16,26,0.55)', 'rgba(255,190,120,0.18)', 'rgba(16,6,12,0.14)');
        mattePoly(c, [x - 58, y + dy - 12, x, y + dy - 42, x + 58, y + dy - 12], 'rgba(120,32,32,0.42)', 'rgba(255,196,120,0.22)', 'rgba(20,8,14,0.12)');
        glowHex(c, x, y + dy + 6, 10, 0xffc857, 0.5, 'lighter');
      }, 90);
    }
  });
  finish(scene, 'sAUT_far', 'basalt', 3101, { desaturate: 0.22, darken: 0.22, noiseAlpha: 0.45 });

  tex(scene, 'sAUT_near', W, H, (c) => {
    const r = rnd(3102);
    c.fillStyle = lgrad(c, 0, 0, 0, H, [[0, 'rgba(92,28,34,0.34)'], [0.5, 'rgba(148,56,44,0.16)'], [1, 'rgba(92,28,34,0.34)']]);
    c.fillRect(0, 0, W, H);
    // 青石长街
    for (let i = 0; i < 9; i++) {
      const y = 40 + i * 108;
      wrapY(c, y, (dy) => {
        c.strokeStyle = 'rgba(24,12,16,0.35)';
        c.lineWidth = 2;
        c.beginPath(); c.moveTo(0, y + dy); c.lineTo(W, y + dy); c.stroke();
        for (let k = 0; k < 8; k++) {
          const x = (k + (i % 2 ? 0.5 : 0)) * 76;
          c.beginPath(); c.moveTo(x, y + dy); c.lineTo(x, y + dy + 108); c.stroke();
        }
        c.strokeStyle = 'rgba(255,196,150,0.08)';
        c.lineWidth = 1;
        c.beginPath(); c.moveTo(0, y + dy + 2); c.lineTo(W, y + dy + 2); c.stroke();
      }, 120);
    }
    // 朱红宫墙与金瓦屋檐
    for (let i = 0; i < 5; i++) {
      const y = 90 + i * 190 + r() * 20;
      const left = i % 2 === 0;
      const x = left ? 34 : W - 124;
      wrapY(c, y, (dy) => {
        matteRect(c, x, y + dy, 90, 96, 6, 'rgba(126,34,36,0.55)', 'rgba(255,190,130,0.2)');
        mattePoly(c, [x - 14, y + dy + 4, x + 45, y + dy - 22, x + 104, y + dy + 4], 'rgba(44,28,34,0.8)', 'rgba(255,210,140,0.3)', 'rgba(10,6,10,0.2)');
        for (let k = 0; k < 4; k++) glowHex(c, x + 12 + k * 22, y + dy + 26, 7, 0xffc857, 0.55, 'lighter');
        circle(c, x + 45, y + dy + 62, 9, 'rgba(40,16,20,0.8)', 'rgba(255,200,120,0.5)', 1.6);
      }, 140);
    }
    // 红枫树冠
    for (let i = 0; i < 8; i++) {
      const x = 40 + r() * 460;
      const y = 70 + i * 118 + r() * 30;
      wrapY(c, y, (dy) => {
        softShadow(c, x, y + dy + 8, 46, 16, 0.35);
        line(c, x, y + dy + 8, x, y + dy - 26, 'rgba(50,24,18,0.8)', 5);
        for (let k = 0; k < 5; k++) softCloud(c, x + (r() - 0.5) * 46, y + dy - 34 + (r() - 0.5) * 26, 26 + r() * 14, 22 + r() * 10, k % 2 ? 'rgba(214,64,40,0.62)' : 'rgba(248,120,54,0.5)', 0.75);
      }, 90);
    }
    // 飘落枫叶
    for (let i = 0; i < 34; i++) {
      const x = r() * W; const y = r() * H;
      wrapY(c, y, (dy) => {
        c.save();
        c.translate(x, y + dy); c.rotate(r() * TAU);
        poly(c, [0, -5, 4, 0, 0, 6, -4, 0], r() > 0.5 ? 'rgba(255,120,60,0.6)' : 'rgba(220,52,40,0.62)');
        c.restore();
      }, 20);
    }
  });
  finish(scene, 'sAUT_near', 'basalt', 3102, { desaturate: 0.2, darken: 0.2 });

  tex(scene, 'sAUT_mid', W, H, (c) => {
    const r = rnd(3103);
    for (let i = 0; i < 7; i++) {
      const y = 60 + i * 140;
      wrapY(c, y, (dy) => softCloud(c, 60 + r() * 420, y + dy, 190, 40, 'rgba(255,150,90,0.16)', 0.4), 70);
    }
    for (let i = 0; i < 5; i++) {
      const x = 50 + r() * 440; const y = 100 + i * 190;
      wrapY(c, y, (dy) => {
        mattePoly(c, [x - 30, y + dy + 20, x - 18, y + dy - 24, x + 18, y + dy - 24, x + 30, y + dy + 20], 'rgba(90,28,30,0.5)', 'rgba(255,200,130,0.22)', 'rgba(20,8,10,0.14)');
        mattePoly(c, [x - 42, y + dy - 20, x, y + dy - 46, x + 42, y + dy - 20], 'rgba(40,24,30,0.68)', 'rgba(255,210,140,0.28)', 'rgba(8,4,8,0.2)');
        glowHex(c, x, y + dy, 12, 0xffb347, 0.55, 'lighter');
      }, 90);
    }
  });
  finish(scene, 'sAUT_mid', 'basalt', 3103, { desaturate: 0.22, darken: 0.24, noiseAlpha: 0.4 });

  tex(scene, 'sAUT_fore', W, H, (c) => {
    drawEdgeFore(c, { fill: 'rgba(34,10,16,0.7)', rim: 'rgba(255,170,110,0.4)', streak: 'rgba(255,140,80,0.08)', seed: 3104, count: 6, reach: [50, 92], accent: 'shard' });
  });
}

/** 06 荧光深海海沟：断崖剪影、幽蓝生物荧光与热泉 */
function stageAbyssFallback(scene: Phaser.Scene): void {
  tex(scene, 'sABY_far', W, H, (c) => {
    bgGradient(c, '#04121e', '#0a2c3e', '#020a16', 0.45);
    glowHex(c, 270, 320, 280, 0x22e0c8, 0.16);
    const r = rnd(3201);
    for (let i = 0; i < 7; i++) {
      const y = 80 + i * 132;
      wrapY(c, y, (dy) => {
        softCloud(c, 60 + r() * 420, y + dy, 200, 54, i % 2 ? 'rgba(40,220,200,0.13)' : 'rgba(4,16,28,0.5)', 0.45);
      }, 80);
    }
    for (let i = 0; i < 26; i++) {
      const x = r() * W; const y = r() * H;
      wrapY(c, y, (dy) => glowHex(c, x, y + dy, 3 + r() * 5, i % 3 === 0 ? 0x4ff3ff : 0x35ffb0, 0.5 + r() * 0.3, 'lighter'), 20);
    }
  });
  finish(scene, 'sABY_far', 'ocean', 3201, { desaturate: 0.15, darken: 0.22, noiseAlpha: 0.4 });

  tex(scene, 'sABY_near', W, H, (c) => {
    const r = rnd(3202);
    c.fillStyle = lgrad(c, 0, 0, 0, H, [[0, 'rgba(6,26,40,0.3)'], [0.5, 'rgba(10,44,60,0.14)'], [1, 'rgba(6,26,40,0.3)']]);
    c.fillRect(0, 0, W, H);
    // 海沟岩壁
    for (let i = 0; i < 8; i++) {
      const left = i % 2 === 0;
      const x = left ? 20 + r() * 60 : W - 100 + r() * 70;
      const y = 60 + i * 118 + r() * 30;
      wrapY(c, y, (dy) => {
        const w = 60 + r() * 46;
        mattePoly(c, [left ? x : x + w, y + dy - 50, left ? x + w : x, y + dy - 34, left ? x + w * 0.8 : x + w * 0.2, y + dy + 46, left ? x - 10 : x + w + 10, y + dy + 40],
          'rgba(10,34,46,0.78)', 'rgba(80,220,220,0.2)', 'rgba(2,8,14,0.3)');
      }, 110);
    }
    // 沉船残骸（避免被生硬截断：完全绘制在安全视窗内）
    wrapY(c, 420, (dy) => {
      c.save(); c.translate(270, 420 + dy); c.rotate(-0.22);
      mattePoly(c, [-92, 0, -70, 26, 70, 26, 96, -6, 72, 4, -68, 6], 'rgba(18,42,54,0.85)', 'rgba(120,230,230,0.22)', 'rgba(2,8,12,0.3)');
      matteRect(c, -30, -46, 60, 50, 4, 'rgba(14,36,48,0.82)', 'rgba(120,230,230,0.22)');
      glowHex(c, 0, -10, 10, 0x4ff3ff, 0.55, 'lighter');
      c.restore();
    }, 140);
    // 热泉喷口 + 气泡
    for (const [sx, sy] of [[94, 610], [432, 250]] as [number, number][]) {
      wrapY(c, sy, (dy) => {
        mattePoly(c, [sx - 24, sy + dy + 16, sx - 12, sy + dy - 8, sx + 12, sy + dy - 8, sx + 24, sy + dy + 16], 'rgba(14,40,46,0.9)', 'rgba(90,255,220,0.3)', 'rgba(2,8,10,0.3)');
        glowHex(c, sx, sy + dy - 8, 16, 0x4ff3ff, 0.6, 'lighter');
        for (let k = 0; k < 6; k++) circle(c, sx + (r() - 0.5) * 20, sy + dy - 30 - k * 26, 2 + r() * 3, 'rgba(160,245,255,0.4)', 'rgba(160,245,255,0.7)', 1);
      }, 120);
    }
    // 发光珊瑚
    for (let i = 0; i < 24; i++) {
      const x = r() * W; const y = r() * H;
      wrapY(c, y, (dy) => glowHex(c, x, y + dy, 4 + r() * 6, [0x4ff3ff, 0x35ffb0, 0xff5ab0][i % 3], 0.45, 'lighter'), 24);
    }
  });
  finish(scene, 'sABY_near', 'ocean', 3202, { desaturate: 0.14, darken: 0.2 });

  tex(scene, 'sABY_mid', W, H, (c) => {
    const r = rnd(3203);
    for (let i = 0; i < 6; i++) {
      const y = 70 + i * 150;
      wrapY(c, y, (dy) => softCloud(c, 60 + r() * 420, y + dy, 200, 48, i % 2 ? 'rgba(30,170,180,0.14)' : 'rgba(2,12,22,0.42)', 0.42), 80);
    }
    for (let i = 0; i < 18; i++) {
      const x = r() * W; const y = r() * H;
      wrapY(c, y, (dy) => glowHex(c, x, y + dy, 3 + r() * 4, 0x6ff0e0, 0.4, 'lighter'), 18);
    }
  });
  finish(scene, 'sABY_mid', 'ocean', 3203, { desaturate: 0.16, darken: 0.26, noiseAlpha: 0.4 });

  tex(scene, 'sABY_fore', W, H, (c) => {
    drawEdgeFore(c, { fill: 'rgba(2,10,18,0.72)', rim: 'rgba(90,220,230,0.34)', streak: 'rgba(80,200,230,0.07)', seed: 3204, count: 5, reach: [46, 88], accent: 'shard' });
  });
}

/** 08 棱镜水晶矿洞：紫蓝晶簇与冷光矿道 */
function stageCrystalFallback(scene: Phaser.Scene): void {
  tex(scene, 'sCRY_far', W, H, (c) => {
    bgGradient(c, '#120a26', '#2a1856', '#0c081e', 0.5);
    glowHex(c, 270, 360, 280, 0x8f6bff, 0.22);
    glowHex(c, 120, 700, 180, 0x4ff3ff, 0.12);
    const r = rnd(3301);
    for (let i = 0; i < 9; i++) {
      const x = 30 + r() * 480; const y = 60 + r() * 840;
      wrapY(c, y, (dy) => {
        poly(c, [x, y + dy - 46, x + 16, y + dy, x, y + dy + 46, x - 16, y + dy], 'rgba(110,84,200,0.34)', 'rgba(190,230,255,0.35)', 1.2);
        glowHex(c, x, y + dy, 18, i % 2 ? 0x9a7bff : 0x5fe8ff, 0.28, 'lighter');
      }, 70);
    }
  });
  finish(scene, 'sCRY_far', 'ice', 3301, { desaturate: 0.18, darken: 0.24, noiseAlpha: 0.4 });

  tex(scene, 'sCRY_near', W, H, (c) => {
    const r = rnd(3302);
    c.fillStyle = lgrad(c, 0, 0, 0, H, [[0, 'rgba(36,22,70,0.34)'], [0.5, 'rgba(52,34,96,0.16)'], [1, 'rgba(36,22,70,0.34)']]);
    c.fillRect(0, 0, W, H);
    // 六边形矿道地砖
    for (let gy = 0; gy < 12; gy++) {
      for (let gx = 0; gx < 6; gx++) {
        const x = gx * 100 + (gy % 2 ? 50 : 0); const y = gy * 86;
        wrapY(c, y, (dy) => {
          poly(c, [x, y + dy - 36, x + 44, y + dy - 14, x + 44, y + dy + 20, x, y + dy + 42, x - 44, y + dy + 20, x - 44, y + dy - 14],
            'rgba(30,22,58,0.5)', 'rgba(140,120,230,0.16)', 1.4);
        }, 60);
      }
    }
    // 晶簇
    for (let i = 0; i < 14; i++) {
      const x = 34 + r() * 472; const y = 60 + i * 64 + r() * 30;
      wrapY(c, y, (dy) => {
        const col = [0x7fe8ff, 0xb07bff, 0xff7ad9, 0x7dffcf][i % 4];
        for (let k = 0; k < 3; k++) {
          const ox = (k - 1) * 11; const h = 26 + k * 12 + r() * 16;
          poly(c, [x + ox - 7, y + dy + 16, x + ox, y + dy - h, x + ox + 7, y + dy + 16],
            k === 1 ? 'rgba(190,220,255,0.42)' : 'rgba(120,100,220,0.42)', 'rgba(220,240,255,0.45)', 1.1);
        }
        glowHex(c, x, y + dy - 6, 22, col, 0.34, 'lighter');
      }, 70);
    }
  });
  finish(scene, 'sCRY_near', 'ice', 3302, { desaturate: 0.2, darken: 0.16 });

  tex(scene, 'sCRY_mid', W, H, (c) => {
    const r = rnd(3303);
    for (let i = 0; i < 6; i++) {
      const y = 70 + i * 150;
      wrapY(c, y, (dy) => softCloud(c, 60 + r() * 420, y + dy, 190, 44, i % 2 ? 'rgba(130,90,230,0.16)' : 'rgba(10,6,26,0.46)', 0.42), 80);
    }
    for (let i = 0; i < 5; i++) {
      const x = 50 + r() * 440; const y = 90 + i * 190;
      wrapY(c, y, (dy) => {
        poly(c, [x, y + dy - 40, x + 22, y + dy - 8, x + 10, y + dy + 34, x - 16, y + dy + 20, x - 20, y + dy - 14], 'rgba(70,50,150,0.52)', 'rgba(190,220,255,0.3)', 1.3);
        glowHex(c, x, y + dy, 14, 0x9a7bff, 0.34, 'lighter');
      }, 80);
    }
  });
  finish(scene, 'sCRY_mid', 'ice', 3303, { desaturate: 0.2, darken: 0.22, noiseAlpha: 0.4 });

  tex(scene, 'sCRY_fore', W, H, (c) => {
    drawEdgeFore(c, { fill: 'rgba(14,8,30,0.72)', rim: 'rgba(170,150,255,0.38)', streak: 'rgba(150,130,255,0.07)', seed: 3304, count: 6, reach: [50, 90], accent: 'shard' });
  });
}

/** 13 异星生物机械巢穴：有机甲壳、孢子囊与神经脉络 */
function stageBiomechFallback(scene: Phaser.Scene): void {
  tex(scene, 'sBIO_far', W, H, (c) => {
    bgGradient(c, '#0a1a16', '#14342c', '#06100e', 0.5);
    glowHex(c, 270, 300, 260, 0x65ffb0, 0.18);
    glowHex(c, 270, 760, 260, 0x5ef0ff, 0.1);
    const r = rnd(3401);
    for (let i = 0; i < 7; i++) {
      const y = 70 + i * 134;
      wrapY(c, y, (dy) => softCloud(c, 60 + r() * 420, y + dy, 180, 50, i % 2 ? 'rgba(90,200,150,0.14)' : 'rgba(4,14,12,0.48)', 0.45), 80);
    }
    for (let i = 0; i < 5; i++) {
      const x = 50 + r() * 440; const y = 90 + i * 190;
      wrapY(c, y, (dy) => {
        mattePoly(c, [x - 30, y + dy + 20, x - 16, y + dy - 20, x + 16, y + dy - 20, x + 30, y + dy + 20], 'rgba(16,40,34,0.6)', 'rgba(120,255,190,0.22)', 'rgba(2,8,8,0.2)');
        glowHex(c, x, y + dy - 4, 9, 0x8dff7a, 0.4, 'lighter');
      }, 80);
    }
  });
  finish(scene, 'sBIO_far', 'jungle', 3401, { desaturate: 0.2, darken: 0.24, noiseAlpha: 0.42 });

  tex(scene, 'sBIO_near', W, H, (c) => {
    const r = rnd(3402);
    c.fillStyle = lgrad(c, 0, 0, 0, H, [[0, 'rgba(14,38,30,0.32)'], [0.5, 'rgba(24,58,44,0.14)'], [1, 'rgba(14,38,30,0.32)']]);
    c.fillRect(0, 0, W, H);
    // 神经脉络
    for (let k = 0; k < 5; k++) {
      const ph = r() * TAU; const bx = 60 + k * 105;
      wrapY(c, 0, () => {
        livePath(c, (y) => periodicX(y, bx, 44, 1, ph, 18, 2, ph * 2), 'rgba(18,52,42,0.7)', 12);
        livePath(c, (y) => periodicX(y, bx, 44, 1, ph, 18, 2, ph * 2), 'rgba(90,240,180,0.26)', 3);
      }, 200);
    }
    // 肉瘤 / 孢子囊
    for (let i = 0; i < 14; i++) {
      const x = 40 + r() * 460; const y = 50 + i * 66 + r() * 24;
      wrapY(c, y, (dy) => {
        softShadow(c, x, y + dy + 6, 26, 10, 0.3);
        circle(c, x, y + dy, 18 + r() * 8, i % 3 === 0 ? 'rgba(120,54,84,0.62)' : 'rgba(40,92,72,0.66)', 'rgba(170,255,200,0.3)', 1.6);
        circle(c, x - 5, y + dy - 6, 5, 'rgba(210,255,220,0.26)');
        glowHex(c, x, y + dy, 14, i % 3 === 0 ? 0xff7ab0 : 0x8dff9a, 0.3, 'lighter');
      }, 60);
    }
    // 甲壳脊
    for (let i = 0; i < 6; i++) {
      const x = i % 2 === 0 ? 38 : W - 38; const y = 100 + i * 150;
      wrapY(c, y, (dy) => {
        mattePoly(c, [x, y + dy - 44, x + 26, y + dy - 10, x + 20, y + dy + 36, x - 18, y + dy + 40, x - 12, y + dy - 8], 'rgba(22,48,40,0.76)', 'rgba(150,255,200,0.24)', 'rgba(2,8,8,0.3)');
      }, 90);
    }
  });
  finish(scene, 'sBIO_near', 'jungle', 3402, { desaturate: 0.2, darken: 0.22 });

  tex(scene, 'sBIO_mid', W, H, (c) => {
    const r = rnd(3403);
    for (let i = 0; i < 6; i++) {
      const y = 70 + i * 150;
      wrapY(c, y, (dy) => softCloud(c, 60 + r() * 420, y + dy, 190, 46, i % 2 ? 'rgba(80,200,150,0.14)' : 'rgba(4,14,12,0.44)', 0.42), 80);
    }
    for (let i = 0; i < 12; i++) {
      const x = r() * W; const y = r() * H;
      wrapY(c, y, (dy) => glowHex(c, x, y + dy, 5 + r() * 6, 0x7dffb0, 0.36, 'lighter'), 24);
    }
  });
  finish(scene, 'sBIO_mid', 'jungle', 3403, { desaturate: 0.2, darken: 0.26, noiseAlpha: 0.4 });

  tex(scene, 'sBIO_fore', W, H, (c) => {
    drawEdgeFore(c, { fill: 'rgba(4,14,12,0.72)', rim: 'rgba(120,255,190,0.34)', streak: 'rgba(110,230,180,0.06)', seed: 3404, count: 5, reach: [48, 90], accent: 'shard' });
  });
}

/** 14 戴森环 · 黑洞事件视界：吸积盘、环带与引力透镜 */
function stageHorizonFallback(scene: Phaser.Scene): void {
  tex(scene, 'sHOR_far', W, H, (c) => {
    bgGradient(c, '#040612', '#141a3c', '#02040c', 0.5);
    // 吸积盘
    glowHex(c, 270, 360, 230, 0xff9a3c, 0.28);
    c.save();
    c.translate(270, 360); c.rotate(-0.24);
    for (let i = 0; i < 4; i++) {
      c.strokeStyle = `rgba(255,${170 - i * 20},${90 + i * 20},${0.34 - i * 0.06})`;
      c.lineWidth = 10 - i * 1.6;
      c.beginPath(); c.ellipse(0, 0, 190 - i * 22, 46 - i * 6, 0, 0, TAU); c.stroke();
    }
    circle(c, 0, 0, 52, '#02030a');
    c.strokeStyle = 'rgba(120,240,255,0.5)'; c.lineWidth = 2.4;
    c.beginPath(); c.arc(0, 0, 60, 0, TAU); c.stroke();
    c.restore();
    const r = rnd(3501);
    for (let i = 0; i < 70; i++) {
      const x = r() * W; const y = r() * H;
      circle(c, x, y, 0.6 + r() * 1.6, `rgba(${180 + r() * 60},${210 + r() * 40},255,${0.3 + r() * 0.5})`);
    }
  });
  finish(scene, 'sHOR_far', 'space', 3501, { desaturate: 0.1, darken: 0.2, noiseAlpha: 0.35 });

  tex(scene, 'sHOR_near', W, H, (c) => {
    const r = rnd(3502);
    c.fillStyle = lgrad(c, 0, 0, 0, H, [[0, 'rgba(10,16,40,0.26)'], [0.5, 'rgba(24,32,72,0.12)'], [1, 'rgba(10,16,40,0.26)']]);
    c.fillRect(0, 0, W, H);
    // 戴森环板片（横跨画面形成滑轨感）
    for (let i = 0; i < 8; i++) {
      const y = 40 + i * 120;
      wrapY(c, y, (dy) => {
        c.fillStyle = 'rgba(34,48,86,0.55)';
        c.fillRect(0, y + dy, W, 42);
        c.fillStyle = 'rgba(120,220,255,0.16)';
        c.fillRect(0, y + dy, W, 3);
        c.fillStyle = 'rgba(4,8,20,0.5)';
        c.fillRect(0, y + dy + 38, W, 4);
        for (let k = 0; k < 6; k++) {
          const x = 30 + k * 96;
          glowHex(c, x, y + dy + 20, 9, k % 2 ? 0x4ff3ff : 0x6dff5c, 0.5, 'lighter');
          c.strokeStyle = 'rgba(10,16,34,0.8)'; c.lineWidth = 2;
          c.strokeRect(x + 14, y + dy + 8, 56, 26);
        }
      }, 100);
    }
    // 数据碎片与星尘
    for (let i = 0; i < 26; i++) {
      const x = r() * W; const y = r() * H;
      wrapY(c, y, (dy) => {
        c.fillStyle = i % 3 === 0 ? 'rgba(109,255,92,0.45)' : 'rgba(79,243,255,0.4)';
        c.fillRect(x, y + dy, 3 + r() * 10, 2);
      }, 16);
    }
  });
  finish(scene, 'sHOR_near', 'space', 3502, { desaturate: 0.12, darken: 0.2 });

  tex(scene, 'sHOR_mid', W, H, (c) => {
    const r = rnd(3503);
    for (let i = 0; i < 5; i++) {
      const y = 80 + i * 190;
      wrapY(c, y, (dy) => {
        softCloud(c, 270, y + dy, 260, 40, 'rgba(90,130,255,0.14)', 0.4);
        c.strokeStyle = 'rgba(120,230,255,0.2)'; c.lineWidth = 2;
        c.beginPath(); c.ellipse(270, y + dy, 230, 30, 0.1, 0, TAU); c.stroke();
      }, 90);
    }
    for (let i = 0; i < 22; i++) {
      const x = r() * W; const y = r() * H;
      wrapY(c, y, (dy) => glowHex(c, x, y + dy, 3 + r() * 4, 0x6fe8ff, 0.4, 'lighter'), 16);
    }
  });
  finish(scene, 'sHOR_mid', 'space', 3503, { desaturate: 0.1, darken: 0.22, noiseAlpha: 0.35 });

  tex(scene, 'sHOR_fore', W, H, (c) => {
    drawEdgeFore(c, { fill: 'rgba(4,6,18,0.72)', rim: 'rgba(100,220,255,0.34)', streak: 'rgba(100,220,255,0.06)', seed: 3504, count: 5, reach: [46, 86], accent: 'shard' });
  });
}

/** 15 AI 导演矩阵空间：线框网格、数据流与核心光眼 */
function stageMatrixFallback(scene: Phaser.Scene): void {
  tex(scene, 'sMTX_far', W, H, (c) => {
    bgGradient(c, '#0a0418', '#1c0c3a', '#05020e', 0.5);
    // 远景透视网格
    for (let i = 0; i < 12; i++) {
      const y = 100 + i * 74;
      c.strokeStyle = `rgba(255,59,212,${0.24 - i * 0.012})`;
      c.lineWidth = 1.4;
      c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke();
    }
    for (let i = 0; i < 9; i++) {
      c.strokeStyle = 'rgba(90,220,255,0.14)';
      c.beginPath(); c.moveTo(270 + (i - 4) * 26, 0); c.lineTo(270 + (i - 4) * 120, H); c.stroke();
    }
    glowHex(c, 270, 340, 170, 0xff3bd4, 0.22);
    glowHex(c, 270, 340, 90, 0xffd24a, 0.18);
    c.strokeStyle = 'rgba(255,210,74,0.5)'; c.lineWidth = 3;
    c.beginPath(); c.ellipse(270, 340, 92, 92, 0, 0, TAU); c.stroke();
    c.beginPath(); c.ellipse(270, 340, 130, 46, 0.3, 0, TAU); c.stroke();
    circle(c, 270, 340, 30, '#0a0418', 'rgba(255,59,212,0.8)', 2.4);
    circle(c, 270, 340, 12, 'rgba(255,210,74,0.85)');
    const r = rnd(3601);
    for (let i = 0; i < 48; i++) {
      const x = r() * W; const y = r() * H;
      c.fillStyle = i % 2 ? 'rgba(255,59,212,0.36)' : 'rgba(90,220,255,0.34)';
      c.fillRect(x, y, 2, 6 + r() * 16);
    }
  });
  finish(scene, 'sMTX_far', 'neon', 3601, { desaturate: 0.12, darken: 0.22, noiseAlpha: 0.35 });

  tex(scene, 'sMTX_near', W, H, (c) => {
    const r = rnd(3602);
    c.fillStyle = lgrad(c, 0, 0, 0, H, [[0, 'rgba(20,8,44,0.3)'], [0.5, 'rgba(40,16,76,0.12)'], [1, 'rgba(20,8,44,0.3)']]);
    c.fillRect(0, 0, W, H);
    // 线框数据地板
    for (let gy = 0; gy < 12; gy++) {
      const y = gy * 84;
      wrapY(c, y, (dy) => {
        c.strokeStyle = gy % 3 === 0 ? 'rgba(255,59,212,0.42)' : 'rgba(90,220,255,0.26)';
        c.lineWidth = 1.6;
        c.beginPath(); c.moveTo(0, y + dy); c.lineTo(W, y + dy); c.stroke();
        for (let k = 0; k <= 6; k++) {
          const x = k * 90;
          c.beginPath(); c.moveTo(x, y + dy); c.lineTo(x, y + dy + 84); c.stroke();
        }
        for (let k = 0; k < 7; k++) {
          if (r() > 0.45) {
            glowHex(c, k * 90, y + dy, 6, r() > 0.5 ? 0xff3bd4 : 0x5fe8ff, 0.5, 'lighter');
          }
        }
      }, 100);
    }
    // 数据流竖列
    for (let i = 0; i < 12; i++) {
      const x = 24 + i * 44 + (r() - 0.5) * 10;
      const len = 3 + Math.floor(r() * 4);
      const y0 = r() * H;
      for (let k = 0; k < len; k++) {
        const y = y0 + k * 22;
        wrapY(c, y, (dy) => {
          c.fillStyle = k === 0 ? 'rgba(255,255,255,0.7)' : k < 2 ? 'rgba(255,59,212,0.55)' : 'rgba(90,220,255,0.38)';
          c.fillRect(x, y + dy, 14, 9);
          c.fillRect(x + 3, y + dy + 2, 8, 5);
        }, 30);
      }
    }
  });
  finish(scene, 'sMTX_near', 'neon', 3602, { desaturate: 0.1, darken: 0.2 });

  tex(scene, 'sMTX_mid', W, H, (c) => {
    const r = rnd(3603);
    for (let i = 0; i < 6; i++) {
      const y = 70 + i * 150;
      wrapY(c, y, (dy) => {
        c.strokeStyle = i % 2 ? 'rgba(255,59,212,0.2)' : 'rgba(90,220,255,0.2)';
        c.lineWidth = 1.4;
        c.strokeRect(40 + r() * 100, y + dy - 20, 220 + r() * 140, 44);
        softCloud(c, 270, y + dy, 220, 36, i % 2 ? 'rgba(120,40,180,0.16)' : 'rgba(4,2,14,0.4)', 0.4);
      }, 80);
    }
    for (let i = 0; i < 26; i++) {
      const x = r() * W; const y = r() * H;
      wrapY(c, y, (dy) => {
        c.fillStyle = i % 2 ? 'rgba(255,210,74,0.5)' : 'rgba(255,59,212,0.45)';
        c.fillRect(x, y + dy, 2 + r() * 4, 2);
      }, 14);
    }
  });
  finish(scene, 'sMTX_mid', 'neon', 3603, { desaturate: 0.1, darken: 0.22, noiseAlpha: 0.35 });

  tex(scene, 'sMTX_fore', W, H, (c) => {
    drawEdgeFore(c, { fill: 'rgba(8,2,20,0.74)', rim: 'rgba(255,90,220,0.36)', streak: 'rgba(255,80,220,0.07)', seed: 3604, count: 6, reach: [50, 92], accent: 'shard' });
  });
}

const STAGE_EXTRA_BUILDERS: Record<string, (scene: Phaser.Scene) => void> = {
  stage2_jungle: extraStage2,
  stage3_base: extraStage3,
  stage4_ocean: extraStage4,
  stage5_arctic: extraStage5,
  stage6_volcano: extraStage6,
  stage7_city: extraStage7,
  stage8_space: extraStage8,
  stageEX_sky: extraStageEX,
  stage_autumn: stageAutumnFallback,
  stage_abyss: stageAbyssFallback,
  stage_crystal: stageCrystalFallback,
  stage_biomech: stageBiomechFallback,
  stage_horizon: stageHorizonFallback,
  stage_matrix: stageMatrixFallback,
};

const STAGE_BUILDERS: Record<string, (scene: Phaser.Scene) => void> = {
  stage1_desert: stage1,
  stage2_jungle: stage2,
  stage3_base: stage3,
  stage4_ocean: stage4,
  stage5_arctic: stage5,
  stage6_volcano: stage6,
  stage7_city: stage7,
  stage8_space: stage8,
  stageEX_sky: stageEX,
};

export const STAGE_SCROLL_KEYS: Record<string, string[]> = {
  stage1_desert: ['s1_far', 's1_mid', 's1_near'],
  stage2_jungle: ['s2_far', 's2_mid', 's2_near'],
  stage3_base: ['s3_far', 's3_mid', 's3_near'],
  stage4_ocean: ['s4_far', 's4_mid', 's4_near'],
  stage5_arctic: ['s5_far', 's5_mid', 's5_near'],
  stage6_volcano: ['s6_far', 's6_mid', 's6_near'],
  stage7_city: ['s7_far', 's7_mid', 's7_near'],
  stage8_space: ['s8_far', 's8_mid', 's8_near'],
  stageEX_sky: ['sEX_far', 'sEX_mid', 'sEX_near'],
  stage_autumn: ['sAUT_far', 'sAUT_mid', 'sAUT_near'],
  stage_abyss: ['sABY_far', 'sABY_mid', 'sABY_near'],
  stage_crystal: ['sCRY_far', 'sCRY_mid', 'sCRY_near'],
  stage_biomech: ['sBIO_far', 'sBIO_mid', 'sBIO_near'],
  stage_horizon: ['sHOR_far', 'sHOR_mid', 'sHOR_near'],
  stage_matrix: ['sMTX_far', 'sMTX_mid', 'sMTX_near'],
};

export function ensureStageTextures(scene: Phaser.Scene, stageId: string): void {
  const builder = STAGE_BUILDERS[stageId];
  if (builder) builder(scene);
  const extra = STAGE_EXTRA_BUILDERS[stageId];
  if (extra) extra(scene);
  ensureSharedTextures(scene);
}

export function ensureTitleTextures(scene: Phaser.Scene): void {
  title(scene);
  ensureSharedTextures(scene);
}

function ensureSharedTextures(scene: Phaser.Scene): void {
  if (!scene.textures.exists('title_bg')) title(scene);
}

/** Small helper for drawing a neon glow line in backgrounds. */
export function neonLine(c: Ctx, x0: number, y0: number, x1: number, y1: number, color: string, lw: number, blur = 12): void {
  c.save();
  c.strokeStyle = color;
  c.lineWidth = lw;
  c.shadowColor = color;
  c.shadowBlur = blur;
  c.beginPath();
  c.moveTo(x0, y0);
  c.lineTo(x1, y1);
  c.stroke();
  c.restore();
}
