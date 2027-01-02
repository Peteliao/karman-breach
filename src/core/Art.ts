import Phaser from 'phaser';

export type Ctx = CanvasRenderingContext2D;

const TAU = Math.PI * 2;

/* ------------------------------------------------------------------ */
/*  Canvas helpers                                                     */
/* ------------------------------------------------------------------ */

export function tex(
  scene: Phaser.Scene,
  key: string,
  w: number,
  h: number,
  draw: (ctx: Ctx, w: number, h: number) => void,
): void {
  if (scene.textures.exists(key)) return;
  const ct = scene.textures.createCanvas(key, w, h);
  if (!ct) return;
  const ctx = ct.getContext();
  ctx.save();
  draw(ctx, w, h);
  ctx.restore();
  ct.refresh();
}

export function col(hex: number, a = 1): string {
  const r = (hex >> 16) & 255;
  const g = (hex >> 8) & 255;
  const b = hex & 255;
  return `rgba(${r},${g},${b},${a})`;
}

export function lgrad(
  ctx: Ctx,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  stops: [number, string][],
): CanvasGradient {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  for (const [p, c] of stops) g.addColorStop(p, c);
  return g;
}

export function rgrad(
  ctx: Ctx,
  cx: number,
  cy: number,
  r0: number,
  r1: number,
  stops: [number, string][],
): CanvasGradient {
  const g = ctx.createRadialGradient(cx, cy, r0, cx, cy, r1);
  for (const [p, c] of stops) g.addColorStop(p, c);
  return g;
}

export function glow(
  ctx: Ctx,
  x: number,
  y: number,
  r: number,
  color: string,
  alpha = 1,
  mode: GlobalCompositeOperation = 'source-over',
): void {
  ctx.save();
  ctx.globalCompositeOperation = mode;
  ctx.fillStyle = rgrad(ctx, x, y, 0, r, [
    [0, color.replace('rgba(', 'rgba(').replace(/,([^,]+)\)$/, `,${alpha})`)],
    [1, color.replace(/,([^,]+)\)$/, ',0)')],
  ]);
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
  ctx.restore();
}

/** Radial glow from a 0xRRGGBB number + alpha. */
export function glowHex(
  ctx: Ctx,
  x: number,
  y: number,
  r: number,
  hex: number,
  alpha = 1,
  mode: GlobalCompositeOperation = 'source-over',
): void {
  ctx.save();
  ctx.globalCompositeOperation = mode;
  ctx.fillStyle = rgrad(ctx, x, y, 0, r, [
    [0, col(hex, alpha)],
    [0.45, col(hex, alpha * 0.55)],
    [1, col(hex, 0)],
  ]);
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
  ctx.restore();
}

export function rr(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  const rad = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

export function poly(
  ctx: Ctx,
  pts: number[],
  fill?: string | CanvasGradient,
  stroke?: string,
  lw = 1,
): void {
  ctx.beginPath();
  ctx.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
  ctx.closePath();
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
}

/** Draws a polygon and its horizontal mirror around cx. */
export function symPoly(
  ctx: Ctx,
  cx: number,
  pts: number[],
  fill?: string | CanvasGradient,
  stroke?: string,
  lw = 1,
): void {
  poly(ctx, pts, fill, stroke, lw);
  const m: number[] = [];
  for (let i = 0; i < pts.length; i += 2) {
    m.push(cx * 2 - pts[i], pts[i + 1]);
  }
  poly(ctx, m, fill, stroke, lw);
}

export function line(
  ctx: Ctx,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  color: string,
  lw = 1,
): void {
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.strokeStyle = color;
  ctx.lineWidth = lw;
  ctx.lineCap = 'round';
  ctx.stroke();
}

export function ellipse(
  ctx: Ctx,
  x: number,
  y: number,
  rx: number,
  ry: number,
  fill?: string | CanvasGradient,
  stroke?: string,
  lw = 1,
): void {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, TAU);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.stroke();
  }
}

export function circle(
  ctx: Ctx,
  x: number,
  y: number,
  r: number,
  fill?: string | CanvasGradient,
  stroke?: string,
  lw = 1,
): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.stroke();
  }
}

export function star(
  ctx: Ctx,
  x: number,
  y: number,
  points: number,
  outer: number,
  inner: number,
  fill: string,
  rot = -Math.PI / 2,
): void {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = rot + (i * Math.PI) / points;
    const px = x + Math.cos(a) * r;
    const py = y + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/* ------------------------------------------------------------------ */
/*  Basics: particles, bullets, pickups, HUD icons                     */
/* ------------------------------------------------------------------ */

export function generateBasics(scene: Phaser.Scene): void {
  tex(scene, 'dot', 16, 16, (c) => {
    c.fillStyle = rgrad(c, 8, 8, 0, 8, [
      [0, 'rgba(255,255,255,1)'],
      [0.4, 'rgba(255,255,255,0.85)'],
      [1, 'rgba(255,255,255,0)'],
    ]);
    c.fillRect(0, 0, 16, 16);
  });

  tex(scene, 'spark', 8, 32, (c) => {
    const g = lgrad(c, 0, 0, 0, 32, [
      [0, 'rgba(255,255,255,0)'],
      [0.45, 'rgba(255,255,255,0.9)'],
      [0.85, 'rgba(255,255,255,1)'],
      [1, 'rgba(255,255,255,0)'],
    ]);
    c.fillStyle = g;
    c.beginPath();
    c.ellipse(4, 16, 3, 16, 0, 0, TAU);
    c.fill();
  });

  tex(scene, 'spark_h', 36, 8, (c) => {
    const g = lgrad(c, 0, 0, 36, 0, [
      [0, 'rgba(255,255,255,0)'],
      [0.35, 'rgba(255,255,255,0.75)'],
      [0.85, 'rgba(255,255,255,1)'],
      [1, 'rgba(255,255,255,0)'],
    ]);
    c.fillStyle = g;
    c.beginPath();
    c.ellipse(18, 4, 18, 3, 0, 0, TAU);
    c.fill();
  });

  tex(scene, 'ring', 128, 128, (c) => {
    c.strokeStyle = 'rgba(255,255,255,0.95)';
    c.lineWidth = 7;
    c.shadowColor = 'rgba(255,255,255,0.9)';
    c.shadowBlur = 16;
    c.beginPath();
    c.arc(64, 64, 50, 0, TAU);
    c.stroke();
    c.shadowBlur = 0;
    c.strokeStyle = 'rgba(255,255,255,0.35)';
    c.lineWidth = 2;
    c.beginPath();
    c.arc(64, 64, 41, 0, TAU);
    c.stroke();
  });

  tex(scene, 'cloud', 256, 128, (c) => {
    const rnd = seeded(7);
    for (let i = 0; i < 16; i++) {
      const x = 40 + rnd() * 176;
      const y = 48 + rnd() * 40;
      const r = 26 + rnd() * 36;
      c.fillStyle = rgrad(c, x, y, 0, r, [
        [0, 'rgba(255,255,255,0.28)'],
        [0.55, 'rgba(255,255,255,0.12)'],
        [1, 'rgba(255,255,255,0)'],
      ]);
      c.beginPath();
      c.arc(x, y, r, 0, TAU);
      c.fill();
    }
  });

  tex(scene, 'smoke', 64, 64, (c) => {
    c.fillStyle = rgrad(c, 32, 32, 2, 30, [
      [0, 'rgba(255,255,255,0.55)'],
      [0.5, 'rgba(255,255,255,0.22)'],
      [1, 'rgba(255,255,255,0)'],
    ]);
    c.fillRect(0, 0, 64, 64);
  });

  tex(scene, 'star4', 28, 28, (c) => {
    glowHex(c, 14, 14, 14, 0xffffff, 0.75, 'lighter');
    star(c, 14, 14, 4, 13, 2.2, '#ffffff');
  });

  tex(scene, 'shadow', 104, 44, (c) => {
    c.fillStyle = rgrad(c, 52, 22, 2, 50, [
      [0, 'rgba(0,0,0,0.75)'],
      [0.55, 'rgba(0,0,0,0.4)'],
      [1, 'rgba(0,0,0,0)'],
    ]);
    c.save();
    c.translate(52, 22);
    c.scale(1, 0.42);
    c.beginPath();
    c.arc(0, 0, 52, 0, TAU);
    c.fill();
    c.restore();
  });

  // Unified soft directional cast shadow (upper-left 30° light -> +12,+18 offset)
  tex(scene, 'shadow_soft', 128, 64, (c) => {
    c.save();
    c.translate(64, 32);
    c.scale(1, 0.5);
    c.fillStyle = rgrad(c, 0, 0, 4, 62, [
      [0, 'rgba(2,4,12,0.38)'],
      [0.45, 'rgba(2,4,12,0.26)'],
      [0.78, 'rgba(2,4,12,0.09)'],
      [1, 'rgba(2,4,12,0)'],
    ]);
    c.beginPath();
    c.arc(0, 0, 62, 0, TAU);
    c.fill();
    c.restore();
  });

  /* ---------------- per-stage enemy accents ---------------- */
  // Arctic frost sheen
  tex(scene, 'acc_frost', 80, 60, (c) => {
    glowHex(c, 40, 30, 34, 0xbfeaff, 0.34, 'lighter');
    c.strokeStyle = 'rgba(235,252,255,0.55)';
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(12, 24);
    c.lineTo(28, 14);
    c.lineTo(40, 19);
    c.lineTo(58, 10);
    c.stroke();
    circle(c, 22, 22, 1.8, 'rgba(255,255,255,0.85)');
    circle(c, 52, 15, 1.6, 'rgba(255,255,255,0.8)');
  });

  // Deep-space glowing energy strip
  tex(scene, 'acc_energy', 76, 44, (c) => {
    glowHex(c, 38, 24, 28, 0xc084ff, 0.38, 'lighter');
    c.fillStyle = lgrad(c, 8, 24, 68, 24, [
      [0, 'rgba(120,90,255,0)'],
      [0.3, 'rgba(160,120,255,0.85)'],
      [0.7, 'rgba(120,230,255,0.9)'],
      [1, 'rgba(120,230,255,0)'],
    ]);
    c.fillRect(8, 22, 60, 3.4);
    circle(c, 38, 23.6, 2.4, '#f4eaff');
  });

  // Volcanic red indicator lamp
  tex(scene, 'acc_lamp', 40, 40, (c) => {
    glowHex(c, 20, 20, 18, 0xff3a24, 0.7, 'lighter');
    circle(c, 20, 20, 3.4, '#ffd0c0');
  });

  // Sky Sanctuary golden shimmer
  tex(scene, 'acc_glow', 76, 56, (c) => {
    glowHex(c, 38, 26, 30, 0xffd76a, 0.34, 'lighter');
    star(c, 38, 26, 4, 9, 2, 'rgba(255,246,205,0.8)');
  });

  /* ---------------- player bullets ---------------- */
  tex(scene, 'pb_red', 16, 38, (c) => {
    glowHex(c, 8, 21, 8, 0xff5a2a, 0.9, 'lighter');
    c.fillStyle = lgrad(c, 8, 2, 8, 36, [
      [0, 'rgba(255,255,255,1)'],
      [0.25, 'rgba(255,236,170,1)'],
      [0.7, 'rgba(255,116,48,1)'],
      [1, 'rgba(255,60,20,0.15)'],
    ]);
    c.beginPath();
    c.ellipse(8, 20, 3.4, 15, 0, 0, TAU);
    c.fill();
    c.fillStyle = 'rgba(255,255,255,0.95)';
    c.beginPath();
    c.ellipse(8, 13, 1.7, 7, 0, 0, TAU);
    c.fill();
  });

  tex(scene, 'pb_red_big', 20, 46, (c) => {
    glowHex(c, 10, 25, 10, 0xff6a2a, 0.95, 'lighter');
    c.fillStyle = lgrad(c, 10, 2, 10, 44, [
      [0, 'rgba(255,255,255,1)'],
      [0.3, 'rgba(255,225,140,1)'],
      [0.75, 'rgba(255,105,40,1)'],
      [1, 'rgba(255,50,10,0)'],
    ]);
    c.beginPath();
    c.ellipse(10, 23, 4.6, 19, 0, 0, TAU);
    c.fill();
  });

  tex(scene, 'pb_blue', 18, 76, (c) => {
    glowHex(c, 9, 40, 9, 0x1aa8ff, 0.8, 'lighter');
    c.fillStyle = lgrad(c, 9, 0, 9, 76, [
      [0, 'rgba(120,235,255,0)'],
      [0.25, 'rgba(70,215,255,0.85)'],
      [0.7, 'rgba(180,248,255,1)'],
      [0.96, 'rgba(255,255,255,1)'],
      [1, 'rgba(255,255,255,0)'],
    ]);
    c.beginPath();
    c.moveTo(9, 0);
    c.lineTo(14, 26);
    c.lineTo(13, 66);
    c.lineTo(9, 76);
    c.lineTo(5, 66);
    c.lineTo(4, 26);
    c.closePath();
    c.fill();
    c.fillStyle = 'rgba(255,255,255,0.96)';
    c.beginPath();
    c.ellipse(9, 46, 2.2, 26, 0, 0, TAU);
    c.fill();
    for (let i = 0; i < 3; i++) {
      line(c, 9, 48 + i * 8, 9, 62 + i * 4, 'rgba(220,250,255,0.7)', 1.2);
    }
  });

  tex(scene, 'pb_blue_h', 28, 98, (c) => {
    glowHex(c, 14, 52, 14, 0x22b8ff, 0.9, 'lighter');
    c.fillStyle = lgrad(c, 14, 0, 14, 98, [
      [0, 'rgba(80,220,255,0)'],
      [0.22, 'rgba(70,215,255,0.85)'],
      [0.7, 'rgba(180,245,255,1)'],
      [0.96, 'rgba(255,255,255,1)'],
      [1, 'rgba(255,255,255,0)'],
    ]);
    c.beginPath();
    c.moveTo(14, 0);
    c.lineTo(22, 32);
    c.lineTo(20, 86);
    c.lineTo(14, 98);
    c.lineTo(8, 86);
    c.lineTo(6, 32);
    c.closePath();
    c.fill();
    c.fillStyle = 'rgba(255,255,255,0.98)';
    c.beginPath();
    c.ellipse(14, 58, 4, 34, 0, 0, TAU);
    c.fill();
    c.strokeStyle = 'rgba(210,250,255,0.75)';
    c.lineWidth = 1.3;
    for (let i = 0; i < 4; i++) {
      c.beginPath();
      c.moveTo(9, 48 + i * 3);
      c.lineTo(14, 58 + i * 5);
      c.lineTo(19, 48 + i * 3);
      c.stroke();
    }
  });

  tex(scene, 'pb_purple', 30, 30, (c) => {
    glowHex(c, 15, 15, 15, 0xb44dff, 0.95, 'lighter');
    circle(c, 15, 15, 8, rgrad(c, 15, 15, 1, 8, [
      [0, 'rgba(255,255,255,1)'],
      [0.4, 'rgba(235,180,255,0.95)'],
      [0.85, 'rgba(180,70,255,0.9)'],
      [1, 'rgba(100,30,210,0.2)'],
    ]));
    c.strokeStyle = 'rgba(245,215,255,0.9)';
    c.lineWidth = 1.5;
    c.beginPath();
    c.arc(15, 15, 11, 0.2, 2.4);
    c.stroke();
    c.beginPath();
    c.arc(15, 15, 11, 3.4, 5.6);
    c.stroke();
  });

  tex(scene, 'pb_missile', 18, 38, (c) => {
    glowHex(c, 9, 28, 8, 0xff9a3c, 0.8, 'lighter');
    poly(c, [9, 2, 13, 13, 12, 25, 6, 25, 5, 13], '#d9ecff', '#31425f', 1);
    poly(c, [9, 2, 13, 13, 9, 11], '#7ef2ff');
    poly(c, [4, 26, 14, 26, 12, 31, 6, 31], '#2b3f66');
    poly(c, [5, 24, 2, 32, 6, 28], '#5f7ea6');
    symPoly(c, 9, [12, 22, 16, 30, 12, 27], '#6d8bb4');
    c.fillStyle = lgrad(c, 9, 28, 9, 38, [
      [0, 'rgba(255,240,160,1)'],
      [0.5, 'rgba(255,140,40,0.9)'],
      [1, 'rgba(255,80,20,0)'],
    ]);
    c.beginPath();
    c.moveTo(6, 29);
    c.lineTo(12, 29);
    c.lineTo(9, 38);
    c.closePath();
    c.fill();
  });

  /* ---------------- hitbox ---------------- */
  tex(scene, 'player_hitbox', 36, 36, (c) => {
    glowHex(c, 18, 18, 18, 0x54f4ff, 0.8, 'lighter');
    c.strokeStyle = 'rgba(255,255,255,0.95)';
    c.lineWidth = 1.5;
    c.beginPath();
    c.arc(18, 18, 11, 0, TAU);
    c.stroke();
    circle(c, 18, 18, 5, '#ffffff', '#4ff3ff', 1.5);
    circle(c, 18, 18, 2, '#ff4d6a');
  });

  /* ---------------- pickups ---------------- */
  const crystalColors: [string, number, string][] = [
    ['pickup_red', 0xff5a3c, '#ffd0b8'],
    ['pickup_blue', 0x2ec8ff, '#d2f6ff'],
    ['pickup_purple', 0xbf5cff, '#f0d8ff'],
  ];
  for (const [key, hex, light] of crystalColors) {
    tex(scene, key, 44, 44, (c) => {
      glowHex(c, 22, 22, 22, hex, 0.85, 'lighter');
      const g = lgrad(c, 12, 8, 32, 36, [
        [0, '#ffffff'],
        [0.35, light],
        [1, col(hex, 0.95)],
      ]);
      poly(c, [22, 5, 35, 22, 22, 39, 9, 22], g, '#ffffff', 1.4);
      poly(c, [22, 5, 22, 22, 9, 22], 'rgba(255,255,255,0.42)');
      poly(c, [22, 22, 35, 22, 22, 39], 'rgba(20,10,60,0.28)');
      c.strokeStyle = 'rgba(255,255,255,0.85)';
      c.lineWidth = 1.2;
      c.beginPath();
      c.moveTo(22, 5);
      c.lineTo(22, 39);
      c.moveTo(9, 22);
      c.lineTo(35, 22);
      c.stroke();
      poly(c, [15, 13, 22, 8, 29, 13, 22, 17], 'rgba(255,255,255,0.65)');
    });
  }

  tex(scene, 'pickup_bomb', 42, 42, (c) => {
    glowHex(c, 21, 21, 21, 0x55e7ff, 0.85, 'lighter');
    poly(c, [21, 4, 36, 12, 36, 28, 21, 39, 6, 28, 6, 12], '#0e2a48', '#7ef2ff', 2);
    poly(c, [21, 8, 32, 14, 32, 26, 21, 35, 10, 26, 10, 14], 'rgba(50,150,220,0.45)');
    circle(c, 21, 24, 6.5, '#d8f6ff', '#2e6f9e', 1.5);
    line(c, 25, 19, 29, 14, '#ffd76a', 2.2);
    glowHex(c, 30, 13, 6, 0xffc857, 1, 'lighter');
  });

  tex(scene, 'pickup_medal', 28, 28, (c) => {
    glowHex(c, 14, 14, 14, 0xffc857, 0.8, 'lighter');
    star(c, 14, 14, 6, 11, 7.5, '#ffb52e');
    star(c, 14, 14, 6, 9, 4.6, '#ffe27a');
    circle(c, 14, 14, 3.6, '#fff8d8');
    line(c, 14, 4, 14, 8, 'rgba(255,255,255,0.7)', 1.2);
  });

  tex(scene, 'pickup_heart', 34, 34, (c) => {
    glowHex(c, 17, 17, 18, 0x4dffa0, 0.85, 'lighter');
    rr(c, 7, 13, 20, 8, 3);
    c.fillStyle = '#d6ffe9';
    c.fill();
    rr(c, 13, 7, 8, 20, 3);
    c.fillStyle = '#8dffc4';
    c.fill();
    rr(c, 9, 15, 16, 4, 2);
    c.fillStyle = '#ffffff';
    c.fill();
  });

  /* ---------------- HUD icons ---------------- */
  tex(scene, 'hud_ship', 28, 32, (c) => {
    glowHex(c, 14, 14, 14, 0x4ff3ff, 0.4, 'lighter');
    poly(c, [14, 2, 20, 16, 26, 26, 17, 23, 14, 29, 11, 23, 2, 26, 8, 16], '#dff4ff', '#3da8ff', 1.5);
    poly(c, [14, 8, 17, 18, 14, 22, 11, 18], '#4ff3ff');
  });

  tex(scene, 'hud_bomb', 28, 28, (c) => {
    circle(c, 14, 14, 12, '#081a34', '#5fe8ff', 2);
    circle(c, 14, 17, 5.5, '#e2f8ff');
    line(c, 17, 11, 22, 6, '#ffd76a', 2);
    glowHex(c, 22, 6, 4, 0xffc857, 1, 'lighter');
  });

  tex(scene, 'hud_star', 20, 20, (c) => {
    glowHex(c, 10, 10, 10, 0xffc857, 0.7, 'lighter');
    star(c, 10, 10, 4, 9, 3.2, '#ffe27a');
  });
}

/* ------------------------------------------------------------------ */
/*  Player ship                                                        */
/* ------------------------------------------------------------------ */

export function generateShips(scene: Phaser.Scene): void {
  tex(scene, 'player', 64, 88, (c) => {
    glowHex(c, 32, 50, 34, 0x35d8ff, 0.28, 'lighter');

    // outer wing silhouette
    const wingGrad = lgrad(c, 2, 36, 62, 78, [
      [0, '#224e86'],
      [0.5, '#5e8fc9'],
      [1, '#1a3765'],
    ]);
    symPoly(c, 32, [27, 36, 4, 61, 2, 72, 12, 69, 25, 63], wingGrad, '#08162f', 2);
    // wing stripes
    symPoly(c, 32, [25, 45, 9, 64, 11, 67, 25, 55], '#36e6ff');
    symPoly(c, 32, [25, 58, 14, 67, 16, 68, 25, 62], 'rgba(255,255,255,0.55)');

    // rear stabilizers
    symPoly(c, 32, [26, 63, 15, 81, 24, 76, 29, 70], '#1c3f75', '#08162f', 1.6);
    symPoly(c, 32, [25, 67, 19, 78, 23, 75], '#36e6ff');

    // engine outer pods
    for (const sx of [-1, 1]) {
      c.save();
      c.translate(32, 0);
      c.scale(sx, 1);
      rr(c, 15, 57, 8, 23, 4);
      c.fillStyle = lgrad(c, 0, 57, 0, 82, [
        [0, '#c8d8eb'],
        [0.5, '#5d7ea8'],
        [1, '#182a49'],
      ]);
      c.fill();
      c.strokeStyle = '#08162f';
      c.lineWidth = 1.6;
      c.stroke();
      glowHex(c, 19, 80, 8, 0x54f4ff, 0.95, 'lighter');
      circle(c, 19, 80, 3.2, '#f2ffff');
      c.restore();
    }

    // central fuselage
    const bodyGrad = lgrad(c, 24, 4, 42, 74, [
      [0, '#ffffff'],
      [0.32, '#cfe6fb'],
      [0.65, '#6d94c4'],
      [1, '#243f68'],
    ]);
    poly(
      c,
      [32, 2, 38, 19, 41, 39, 40, 59, 36, 72, 32, 78, 28, 72, 24, 59, 23, 39, 26, 19],
      bodyGrad,
      '#07142f',
      2,
    );
    // nose accent
    poly(c, [32, 4, 36, 18, 32, 25, 28, 18], '#37dfff');
    poly(c, [32, 8, 34, 17, 32, 21, 30, 17], '#f4ffff');
    // fuselage side accents
    symPoly(c, 32, [25, 42, 27, 52, 26, 60, 24, 52], '#2b6cba');

    // cockpit
    ellipse(c, 32, 37, 5, 11, lgrad(c, 27, 27, 37, 48, [
      [0, '#e9ffff'],
      [0.4, '#3cd8ff'],
      [1, '#123d7a'],
    ]), '#07142f', 1.6);
    ellipse(c, 30.5, 33, 1.5, 4, 'rgba(255,255,255,0.85)');

    // wingtip pods
    symPoly(c, 32, [10, 62, 14, 60, 15, 71, 9, 73], '#d2e3f5', '#08162f', 1.4);
    symPoly(c, 32, [11, 73, 13, 73, 12, 79], '#ffc857');

    // centre engine glow
    glowHex(c, 32, 77, 11, 0x54f4ff, 0.95, 'lighter');
    ellipse(c, 32, 78, 4, 6, '#eaffff');
  });
}

/* ------------------------------------------------------------------ */
/*  Enemies                                                            */
/* ------------------------------------------------------------------ */

function enemyOutline(c: Ctx, pts: number[], fill: string | CanvasGradient, cx: number): void {
  symPoly(c, cx, pts, fill, '#050b18', 2);
}

export function generateEnemies(scene: Phaser.Scene): void {
  // Scout
  tex(scene, 'e_scout', 44, 44, (c) => {
    glowHex(c, 22, 30, 18, 0x2ee6ff, 0.22, 'lighter');
    const g = lgrad(c, 4, 6, 40, 42, [
      [0, '#1d6677'],
      [0.5, '#123c52'],
      [1, '#071a2c'],
    ]);
    enemyOutline(c, [22, 42, 17, 30, 3, 7, 15, 12, 22, 18, 29, 12, 41, 7, 27, 30], g, 22);
    symPoly(c, 22, [8, 10, 17, 15, 19, 24, 10, 15], '#2fd7ee');
    ellipse(c, 22, 26, 4.5, 6.5, '#ff3d57', '#25040b', 1.2);
    glowHex(c, 22, 26, 7, 0xff3d57, 0.8, 'lighter');
    symPoly(c, 22, [16, 11, 13, 6, 18, 9], '#36f0b0');
  });

  // Interceptor
  tex(scene, 'e_interceptor', 56, 50, (c) => {
    glowHex(c, 28, 30, 20, 0xff7a3c, 0.25, 'lighter');
    const g = lgrad(c, 2, 8, 54, 46, [
      [0, '#b84e2c'],
      [0.45, '#6e2c28'],
      [1, '#271225'],
    ]);
    enemyOutline(c, [28, 48, 22, 31, 2, 20, 17, 20, 28, 8, 39, 20, 54, 20, 34, 31], g, 28);
    symPoly(c, 28, [7, 21, 21, 23, 25, 30, 13, 25], '#ffb347');
    symPoly(c, 28, [17, 40, 22, 37, 22, 47, 18, 44], '#1a2638');
    ellipse(c, 28, 29, 4.5, 7, lgrad(c, 0, 22, 0, 36, [
      [0, '#fff6b0'],
      [1, '#ff7a2a'],
    ]), '#25040b', 1.2);
    glowHex(c, 28, 34, 9, 0xffb347, 0.8, 'lighter');
    symPoly(c, 28, [24, 13, 28, 9, 32, 13, 28, 16], '#ffd76a');
  });

  // Bomber
  tex(scene, 'e_bomber', 80, 60, (c) => {
    glowHex(c, 40, 34, 30, 0xff8a3c, 0.18, 'lighter');
    const g = lgrad(c, 2, 8, 78, 56, [
      [0, '#6f7a3f'],
      [0.5, '#3e4730'],
      [1, '#1b2220'],
    ]);
    enemyOutline(
      c,
      [40, 56, 33, 44, 5, 44, 2, 22, 22, 14, 40, 18, 58, 14, 78, 22, 75, 44, 47, 44],
      g,
      40,
    );
    symPoly(c, 40, [9, 22, 24, 18, 23, 26, 9, 32], '#9aa85c');
    // engine nacelles
    for (const x of [21, 59]) {
      rr(c, x - 8, 17, 16, 35, 7);
      c.fillStyle = lgrad(c, 0, 17, 0, 52, [
        [0, '#a6b276'],
        [0.5, '#4a533c'],
        [1, '#161b19'],
      ]);
      c.fill();
      c.strokeStyle = '#050b18';
      c.lineWidth = 2;
      c.stroke();
      glowHex(c, x, 15, 7, 0xffb347, 0.85, 'lighter');
      circle(c, x, 14, 3.2, '#ffe8a8');
    }
    // central body
    ellipse(c, 40, 36, 11, 19, lgrad(c, 29, 17, 51, 55, [
      [0, '#bcc78c'],
      [0.5, '#556043'],
      [1, '#1a201d'],
    ]), '#050b18', 2);
    ellipse(c, 40, 42, 6, 6, '#ff3d57', '#22040a', 1.5);
    glowHex(c, 40, 42, 9, 0xff3d57, 0.75, 'lighter');
    line(c, 40, 28, 40, 34, '#d9e6b1', 2);
  });

  // Gunship
  tex(scene, 'e_gunship', 90, 72, (c) => {
    glowHex(c, 45, 40, 38, 0xc06bff, 0.2, 'lighter');
    const g = lgrad(c, 4, 8, 86, 68, [
      [0, '#5d5a91'],
      [0.45, '#353451'],
      [1, '#15152d'],
    ]);
    enemyOutline(
      c,
      [45, 68, 37, 52, 12, 48, 3, 28, 20, 16, 34, 14, 45, 8, 56, 14, 70, 16, 87, 28, 78, 48, 53, 52],
      g,
      45,
    );
    // inner wing plates
    symPoly(c, 45, [11, 29, 26, 21, 30, 34, 15, 42], '#6c6ba5');
    symPoly(c, 45, [18, 24, 25, 21, 27, 26, 20, 29], '#c59bff');
    // side gun pods
    for (const x of [18, 72]) {
      rr(c, x - 8, 37, 16, 14, 4);
      c.fillStyle = '#242542';
      c.fill();
      c.strokeStyle = '#070a18';
      c.lineWidth = 2;
      c.stroke();
      rr(c, x - 3, 47, 6, 17, 2);
      c.fillStyle = '#6b7ba4';
      c.fill();
      line(c, x, 50, x, 63, '#d3e2ff', 2);
      glowHex(c, x, 45, 7, 0xc06bff, 0.7, 'lighter');
    }
    // core hull
    ellipse(c, 45, 37, 13, 24, lgrad(c, 32, 13, 58, 61, [
      [0, '#bbc9ef'],
      [0.35, '#6679ac'],
      [0.75, '#303654'],
      [1, '#12162e'],
    ]), '#050b18', 2.2);
    ellipse(c, 45, 42, 8, 12, rgrad(c, 45, 42, 1, 11, [
      [0, '#ffffff'],
      [0.35, '#d09bff'],
      [1, '#5c2ba8'],
    ]), '#0b061c', 1.5);
    glowHex(c, 45, 42, 12, 0xc06bff, 0.85, 'lighter');
    symPoly(c, 45, [36, 22, 39, 16, 42, 24], '#e1e9ff');
  });

  // Drone
  tex(scene, 'e_drone', 30, 30, (c) => {
    glowHex(c, 15, 15, 14, 0x9dff3c, 0.4, 'lighter');
    poly(c, [15, 2, 27, 15, 15, 28, 3, 15], lgrad(c, 4, 4, 26, 26, [
      [0, '#527a42'],
      [0.5, '#243c36'],
      [1, '#0c1b2a'],
    ]), '#050b18', 1.6);
    line(c, 6, 6, 24, 24, '#9dff3c', 1.6);
    line(c, 24, 6, 6, 24, '#9dff3c', 1.6);
    circle(c, 15, 15, 5, '#f3ffb8', '#193217', 1.4);
    glowHex(c, 15, 15, 7, 0xc8ff4d, 0.85, 'lighter');
  });

  // Transport
  tex(scene, 'e_transport', 98, 56, (c) => {
    glowHex(c, 49, 30, 36, 0x5cffb0, 0.2, 'lighter');
    const g = lgrad(c, 2, 10, 96, 52, [
      [0, '#617069'],
      [0.5, '#3b4a46'],
      [1, '#182225'],
    ]);
    enemyOutline(c, [49, 54, 40, 40, 4, 39, 3, 16, 25, 12, 49, 16, 73, 12, 95, 16, 94, 39, 58, 40], g, 49);
    symPoly(c, 49, [9, 19, 29, 17, 27, 26, 9, 31], '#8ba097');
    rr(c, 35, 25, 28, 23, 8);
    c.fillStyle = lgrad(c, 0, 25, 0, 48, [
      [0, '#c7d5cf'],
      [0.5, '#677c76'],
      [1, '#243331'],
    ]);
    c.fill();
    c.strokeStyle = '#050b18';
    c.lineWidth = 2;
    c.stroke();
    for (const x of [18, 80]) {
      rr(c, x - 7, 12, 14, 28, 6);
      c.fillStyle = '#4a5a55';
      c.fill();
      c.strokeStyle = '#050b18';
      c.lineWidth = 2;
      c.stroke();
      glowHex(c, x, 11, 6, 0x5cffb0, 0.9, 'lighter');
    }
    circle(c, 49, 34, 5, '#5cffb0', '#082015', 1.4);
    glowHex(c, 49, 34, 8, 0x5cffb0, 0.7, 'lighter');
    line(c, 49, 43, 49, 50, '#ffd76a', 2.5);
  });

  // Stealth
  tex(scene, 'e_stealth', 60, 48, (c) => {
    const g = lgrad(c, 4, 8, 56, 44, [
      [0, '#2d3d63'],
      [0.5, '#141c34'],
      [1, '#070b18'],
    ]);
    symPoly(c, 30, [30, 46, 24, 31, 3, 22, 17, 14, 30, 6, 14, 12, 25, 22], g, '#050b18', 1.8);
    symPoly(c, 30, [30, 46, 10, 26, 18, 20, 30, 11], 'rgba(80,220,255,0.55)', '#3ad8ff', 1.3);
    poly(c, [30, 40, 25, 26, 30, 15, 35, 26], '#0b1226', '#55e0ff', 1.2);
    ellipse(c, 30, 28, 3.2, 7, '#ffb347', '#2a1602', 1.2);
    glowHex(c, 30, 28, 7, 0xffb347, 0.75, 'lighter');
    symPoly(c, 30, [30, 19, 22, 23, 17, 20, 25, 14], 'rgba(110,230,255,0.6)');
  });

  // Tank
  tex(scene, 'e_tank', 56, 52, (c) => {
    rr(c, 3, 4, 12, 44, 5);
    c.fillStyle = '#1c2324';
    c.fill();
    rr(c, 41, 4, 12, 44, 5);
    c.fill();
    for (let y = 8; y < 46; y += 7) {
      line(c, 4, y, 14, y, '#3c4a45', 2);
      line(c, 42, y, 52, y, '#3c4a45', 2);
    }
    rr(c, 10, 8, 36, 37, 6);
    c.fillStyle = lgrad(c, 10, 8, 46, 45, [
      [0, '#7c9465'],
      [0.5, '#465a3d'],
      [1, '#202d22'],
    ]);
    c.fill();
    c.strokeStyle = '#050b18';
    c.lineWidth = 2;
    c.stroke();
    rr(c, 29, 31, 7, 21, 2);
    c.fillStyle = '#596a63';
    c.fill();
    c.strokeStyle = '#050b18';
    c.lineWidth = 1.6;
    c.stroke();
    circle(c, 28, 25, 11, '#394c38', '#050b18', 2);
    circle(c, 28, 25, 6, lgrad(c, 22, 19, 34, 31, [
      [0, '#c6d7a8'],
      [1, '#526547'],
    ]));
    circle(c, 28, 26, 3.2, '#ff5a3c');
    glowHex(c, 28, 26, 6, 0xff5a3c, 0.8, 'lighter');
  });

  // Turret
  tex(scene, 'e_turret', 48, 48, (c) => {
    poly(c, [24, 4, 38, 10, 44, 24, 38, 38, 24, 44, 10, 38, 4, 24, 10, 10], '#2c3439', '#050b18', 2);
    poly(c, [24, 8, 35, 13, 40, 24, 35, 35, 24, 40, 13, 35, 8, 24, 13, 13], '#4c5a5f');
    rr(c, 20, 30, 3.5, 16, 1.5);
    c.fillStyle = '#a9babf';
    c.fill();
    rr(c, 25.5, 30, 3.5, 16, 1.5);
    c.fill();
    circle(c, 24, 23, 10, '#28343b', '#050b18', 2);
    circle(c, 24, 23, 6, '#617781');
    circle(c, 24, 23, 3, '#ff5a3c');
    glowHex(c, 24, 23, 6, 0xff5a3c, 0.7, 'lighter');
  });

  // Oil tanker
  tex(scene, 'e_oilTank', 44, 62, (c) => {
    glowHex(c, 22, 34, 26, 0xff4a2a, 0.3, 'lighter');
    rr(c, 4, 6, 36, 50, 12);
    c.fillStyle = lgrad(c, 4, 6, 40, 56, [
      [0, '#ff8a4c'],
      [0.35, '#c5341f'],
      [1, '#5e1418'],
    ]);
    c.fill();
    c.strokeStyle = '#22060a';
    c.lineWidth = 2.4;
    c.stroke();
    // hazard bands
    for (const y of [18, 42]) {
      rr(c, 5, y, 34, 6, 2);
      c.fillStyle = '#ffd04a';
      c.fill();
      c.fillStyle = '#2a130a';
      for (let x = 6; x < 38; x += 9) {
        c.beginPath();
        c.moveTo(x, y + 6);
        c.lineTo(x + 4, y);
        c.lineTo(x + 7, y);
        c.lineTo(x + 3, y + 6);
        c.closePath();
        c.fill();
      }
    }
    glowHex(c, 22, 31, 12, 0xffd04a, 0.8, 'lighter');
    poly(c, [22, 24, 30, 38, 14, 38], '#fff0a8', '#4a1708', 1.4);
    line(c, 22, 29, 22, 34, '#4a1708', 2.2);
    circle(c, 22, 35.5, 1.3, '#4a1708');
    for (const y of [14, 48]) {
      rr(c, 1, y, 5, 8, 2);
      c.fillStyle = '#22151a';
      c.fill();
      rr(c, 38, y, 5, 8, 2);
      c.fill();
    }
  });

  // Comm tower
  tex(scene, 'e_commTower', 58, 60, (c) => {
    glowHex(c, 29, 28, 26, 0x4fc8ff, 0.35, 'lighter');
    poly(c, [29, 4, 45, 52, 13, 52], 'rgba(18,34,58,0.92)', '#6fe0ff', 2);
    // lattice
    c.strokeStyle = '#8fd8ff';
    c.lineWidth = 1.6;
    for (let y = 14; y < 52; y += 9) {
      const half = 3 + ((y - 4) / 48) * 13;
      c.beginPath();
      c.moveTo(29 - half, y);
      c.lineTo(29 + half, y + 9);
      c.moveTo(29 + half, y);
      c.lineTo(29 - half, y + 9);
      c.moveTo(29 - half, y);
      c.lineTo(29 + half, y);
      c.stroke();
    }
    rr(c, 12, 50, 34, 6, 2);
    c.fillStyle = '#1f3b5c';
    c.fill();
    c.strokeStyle = '#6fe0ff';
    c.lineWidth = 1.5;
    c.stroke();
    circle(c, 29, 8, 5.5, '#f2ffff', '#39b8ff', 2);
    glowHex(c, 29, 8, 16, 0x5fe0ff, 0.95, 'lighter');
    c.strokeStyle = 'rgba(130,230,255,0.85)';
    c.lineWidth = 1.4;
    c.beginPath();
    c.arc(29, 8, 12, -0.8, 0.8);
    c.stroke();
    c.beginPath();
    c.arc(29, 8, 17, -0.7, 0.7);
    c.stroke();
    c.beginPath();
    c.arc(29, 8, 12, Math.PI - 0.8, Math.PI + 0.8);
    c.stroke();
    c.beginPath();
    c.arc(29, 8, 17, Math.PI - 0.7, Math.PI + 0.7);
    c.stroke();
  });

  // Energy tower
  tex(scene, 'e_energyTower', 56, 80, (c) => {
    const g = lgrad(c, 8, 6, 48, 76, [
      [0, '#59666f'],
      [0.5, '#2f3c48'],
      [1, '#101826'],
    ]);
    enemyOutline(c, [28, 2, 38, 14, 44, 16, 48, 40, 40, 52, 42, 70, 14, 70, 16, 52, 8, 40, 12, 16, 18, 14], g, 28);
    // prongs
    for (const sx of [-1, 1]) {
      c.save();
      c.translate(28, 0);
      c.scale(sx, 1);
      rr(c, 20, 34, 6, 28, 3);
      c.fillStyle = '#8b9aa5';
      c.fill();
      c.strokeStyle = '#050b18';
      c.lineWidth = 1.8;
      c.stroke();
      rr(c, 22, 28, 3, 30, 1.5);
      c.fillStyle = '#ffb347';
      c.fill();
      c.restore();
    }
    // core
    circle(c, 28, 44, 12, '#1b0e14', '#ff9b3d', 2);
    ellipse(c, 28, 44, 5, 9, rgrad(c, 28, 44, 1, 9, [
      [0, '#ffffff'],
      [0.35, '#ffd27a'],
      [1, '#ff4d2a'],
    ]));
    glowHex(c, 28, 44, 20, 0xff6a3c, 0.8, 'lighter');
    // emitter mouth
    rr(c, 18, 66, 20, 10, 4);
    c.fillStyle = '#131c28';
    c.fill();
    c.strokeStyle = '#ffb347';
    c.lineWidth = 2;
    c.stroke();
    line(c, 22, 72, 34, 72, '#ffdf9e', 2);
  });

  // Runway plane (points up)
  tex(scene, 'e_runwayPlane', 50, 60, (c) => {
    glowHex(c, 25, 34, 22, 0xffc857, 0.24, 'lighter');
    const g = lgrad(c, 4, 8, 46, 54, [
      [0, '#e2b84a'],
      [0.45, '#7d6a3e'],
      [1, '#26303f'],
    ]);
    poly(c, [25, 2, 31, 20, 47, 46, 33, 42, 25, 52, 17, 42, 3, 46, 19, 20], g, '#050b18', 2);
    poly(c, [25, 5, 28, 18, 25, 25, 22, 18], '#35e6ff');
    ellipse(c, 25, 28, 3.8, 8, '#f2ffff', '#07142f', 1.4);
    symPoly(c, 25, [22, 40, 9, 46, 18, 38], '#35e6ff');
    glowHex(c, 25, 53, 8, 0xffb347, 0.9, 'lighter');
  });

  // Train car (horizontal)
  tex(scene, 'e_trainCar', 100, 66, (c) => {
    rr(c, 3, 16, 94, 36, 8);
    c.fillStyle = lgrad(c, 3, 14, 3, 54, [
      [0, '#8f9aa3'],
      [0.35, '#4e5b63'],
      [0.75, '#2d383f'],
      [1, '#141c24'],
    ]);
    c.fill();
    c.strokeStyle = '#050b18';
    c.lineWidth = 2.4;
    c.stroke();
    // hazard ends
    for (const x of [5, 84]) {
      rr(c, x, 19, 11, 30, 2);
      c.fillStyle = '#ffc857';
      c.fill();
      c.fillStyle = '#1b1d20';
      for (let y = 20; y < 46; y += 8) {
        c.beginPath();
        c.moveTo(x, y);
        c.lineTo(x + 8, y + 6);
        c.lineTo(x + 11, y + 6);
        c.lineTo(x + 11, y + 2);
        c.closePath();
        c.fill();
      }
    }
    // center turret
    circle(c, 50, 34, 15, '#37444e', '#050b18', 2);
    circle(c, 50, 34, 9, '#667985');
    rr(c, 45, 42, 4, 21, 1.5);
    c.fillStyle = '#b8c7d0';
    c.fill();
    rr(c, 51, 42, 4, 21, 1.5);
    c.fill();
    circle(c, 50, 34, 4.5, '#ff5a3c');
    glowHex(c, 50, 36, 8, 0xff5a3c, 0.85, 'lighter');
    line(c, 20, 26, 34, 26, '#aebbc4', 2);
    line(c, 66, 26, 80, 26, '#aebbc4', 2);
    // rail wheels
    for (const x of [20, 80]) {
      rr(c, x - 8, 50, 16, 8, 3);
      c.fillStyle = '#20282e';
      c.fill();
    }
  });

  // Submarine (horizontal)
  tex(scene, 'e_submarine', 96, 46, (c) => {
    glowHex(c, 48, 24, 34, 0x48d8ff, 0.25, 'lighter');
    // hull
    rr(c, 8, 12, 78, 24, 12);
    c.fillStyle = lgrad(c, 8, 10, 8, 38, [
      [0, '#425a72'],
      [0.4, '#24364a'],
      [1, '#0d1726'],
    ]);
    c.fill();
    c.strokeStyle = '#040a14';
    c.lineWidth = 2.2;
    c.stroke();
    // bow
    ellipse(c, 84, 24, 10, 12, '#1b2b3f', '#040a14', 2);
    // tower
    rr(c, 38, 6, 24, 12, 5);
    c.fillStyle = '#566e85';
    c.fill();
    c.strokeStyle = '#040a14';
    c.lineWidth = 2;
    c.stroke();
    line(c, 55, 8, 55, 1, '#c5d8e8', 2);
    line(c, 51, 2, 59, 2, '#c5d8e8', 2);
    // tail fins
    poly(c, [9, 24, 2, 15, 4, 24, 2, 33], '#253b52', '#040a14', 2);
    // stripe + portholes
    rr(c, 22, 19, 44, 4, 2);
    c.fillStyle = '#ffc857';
    c.fill();
    for (const x of [30, 42, 54]) {
      circle(c, x, 30, 2.6, '#8ff2ff', '#0e2238', 1);
    }
    glowHex(c, 76, 24, 7, 0x8ff2ff, 0.7, 'lighter');
    circle(c, 76, 24, 2.4, '#c8fbff');
  });

  // Destroyer (vertical, bow pointing down)
  tex(scene, 'e_destroyer', 106, 140, (c) => {
    glowHex(c, 53, 70, 54, 0x3d9bff, 0.16, 'lighter');
    // wake at top
    for (let i = 0; i < 4; i++) {
      c.fillStyle = `rgba(200,235,255,${0.2 - i * 0.04})`;
      c.beginPath();
      c.ellipse(53, 10 + i * 8, 32 + i * 6, 9, 0, 0, TAU);
      c.fill();
    }
    // hull
    const g = lgrad(c, 10, 6, 96, 134, [
      [0, '#506b88'],
      [0.45, '#2c4059'],
      [1, '#131f36'],
    ]);
    poly(c, [53, 136, 28, 108, 14, 62, 12, 22, 28, 8, 78, 8, 94, 22, 92, 62, 78, 108], g, '#040a14', 2.6);
    // deck
    poly(c, [53, 126, 34, 102, 24, 62, 22, 26, 32, 15, 74, 15, 84, 26, 82, 62, 72, 102], '#3c5470');
    poly(c, [53, 126, 40, 100, 40, 44, 66, 44, 66, 100], '#48627f');
    // bow stripe
    poly(c, [53, 132, 42, 106, 53, 112, 64, 106], '#ffd76a');
    // superstructure
    rr(c, 38, 34, 30, 26, 5);
    c.fillStyle = lgrad(c, 38, 34, 38, 60, [
      [0, '#a7bccf'],
      [0.5, '#607b98'],
      [1, '#2c4059'],
    ]);
    c.fill();
    c.strokeStyle = '#040a14';
    c.lineWidth = 2;
    c.stroke();
    rr(c, 44, 28, 18, 12, 3);
    c.fillStyle = '#7e98b3';
    c.fill();
    c.strokeStyle = '#040a14';
    c.lineWidth = 2;
    c.stroke();
    for (const x of [46, 53, 60]) {
      rr(c, x - 2.5, 39, 5, 6, 1.5);
      c.fillStyle = '#8ff2ff';
      c.fill();
    }
    // turrets
    for (const y of [72, 96]) {
      rr(c, 45, y, 7, 26, 2);
      c.fillStyle = '#9fb5ca';
      c.fill();
      c.strokeStyle = '#040a14';
      c.lineWidth = 1.8;
      c.stroke();
      circle(c, 53, y, 10, '#3a516c', '#040a14', 2);
      circle(c, 53, y, 5.5, '#a7bccf');
      glowHex(c, 53, y + 14, 5, 0xffc857, 0.5, 'lighter');
    }
    // side missile pods
    for (const x of [30, 76]) {
      rr(c, x - 7, 52, 14, 20, 4);
      c.fillStyle = '#2a3d57';
      c.fill();
      c.strokeStyle = '#040a14';
      c.lineWidth = 2;
      c.stroke();
      for (let j = 0; j < 2; j++) {
        circle(c, x - 3 + j * 6, 57, 2, '#ff5a3c');
        circle(c, x - 3 + j * 6, 64, 2, '#ff5a3c');
      }
    }
    // side gun mounts
    for (const x of [17, 89]) {
      circle(c, x, 78, 5, '#617b98', '#040a14', 1.8);
      line(c, x, 80, x, 95, '#a7bccf', 3);
    }
  });

  // Meteor
  tex(scene, 'e_meteor', 68, 68, (c) => {
    glowHex(c, 34, 34, 32, 0xff7a2a, 0.26, 'lighter');
    const g = lgrad(c, 8, 8, 60, 60, [
      [0, '#8a7c70'],
      [0.4, '#4d4545'],
      [1, '#1e1b24'],
    ]);
    poly(
      c,
      [34, 4, 50, 9, 62, 24, 63, 42, 52, 56, 38, 64, 22, 61, 9, 50, 5, 33, 11, 18, 22, 9],
      g,
      '#0a0810',
      2.6,
    );
    // craters
    for (const [x, y, r] of [[24, 24, 7], [45, 30, 5], [30, 48, 6], [48, 50, 3.5], [18, 38, 3]]) {
      ellipse(c, x, y, r, r * 0.8, 'rgba(15,12,18,0.55)', 'rgba(180,160,140,0.28)', 1.2);
    }
    // glowing cracks
    c.strokeStyle = '#ff9a3c';
    c.lineWidth = 2;
    c.shadowColor = '#ff6a1a';
    c.shadowBlur = 6;
    c.beginPath();
    c.moveTo(34, 10);
    c.lineTo(38, 24);
    c.lineTo(33, 34);
    c.lineTo(39, 46);
    c.lineTo(35, 60);
    c.moveTo(33, 34);
    c.lineTo(20, 38);
    c.moveTo(38, 24);
    c.lineTo(51, 22);
    c.stroke();
    c.shadowBlur = 0;
  });

  // Hidden turret (dormant stone)
  const drawHidden = (awake: boolean) => (c: Ctx) => {
    if (awake) glowHex(c, 26, 28, 26, 0xff3b2e, 0.35, 'lighter');
    poly(c, [26, 3, 40, 10, 47, 26, 42, 45, 34, 49, 18, 49, 10, 45, 5, 26, 12, 10], awake ? '#50534a' : '#475247', '#060b0a', 2.4);
    // moss
    poly(c, [8, 26, 15, 12, 23, 8, 20, 20, 13, 30, 7, 35], '#3d6a3b');
    poly(c, [36, 40, 44, 32, 43, 42, 36, 47], '#335c36');
    // stone face plates
    poly(c, [13, 16, 39, 16, 42, 27, 35, 34, 17, 34, 10, 27], awake ? '#8a8873' : '#788878');
    line(c, 26, 14, 26, 37, 'rgba(20,30,25,0.5)', 2);
    // eyes
    for (const x of [19, 33]) {
      c.save();
      c.translate(x, 25);
      c.rotate(x < 26 ? 0.22 : -0.22);
      rr(c, -5, -2.5, 10, 5, 2);
      c.fillStyle = awake ? '#ff4a36' : '#1d2a25';
      c.fill();
      if (awake) {
        glowHex(c, 0, 0, 12, 0xff3b2e, 0.95, 'lighter');
        line(c, 0, -1, 0, 1, '#fff0d0', 2.4);
      }
      c.restore();
    }
    // mouth grill / barrel
    rr(c, 21, 36, 10, 13, 2);
    c.fillStyle = awake ? '#ff5a3c' : '#2a3632';
    c.fill();
    c.strokeStyle = '#060b0a';
    c.lineWidth = 1.6;
    c.stroke();
    if (awake) {
      line(c, 26, 38, 26, 48, '#ffe1a0', 2.2);
      glowHex(c, 26, 42, 9, 0xff6a3c, 0.75, 'lighter');
    }
  };
  tex(scene, 'e_hiddenTurret', 52, 52, drawHidden(false));
  tex(scene, 'e_hiddenTurret_awake', 52, 52, drawHidden(true));

  // Valve
  tex(scene, 'e_valve', 50, 54, (c) => {
    glowHex(c, 25, 30, 26, 0x54e8ff, 0.32, 'lighter');
    // pipe body
    rr(c, 15, 10, 20, 40, 6);
    c.fillStyle = lgrad(c, 15, 10, 35, 50, [
      [0, '#93a8b8'],
      [0.45, '#4d6474'],
      [1, '#1c2c3c'],
    ]);
    c.fill();
    c.strokeStyle = '#06101c';
    c.lineWidth = 2.2;
    c.stroke();
    // caps
    rr(c, 11, 5, 28, 10, 3);
    c.fillStyle = '#b7c9d6';
    c.fill();
    c.strokeStyle = '#06101c';
    c.lineWidth = 2;
    c.stroke();
    rr(c, 11, 44, 28, 8, 3);
    c.fillStyle = '#708a9c';
    c.fill();
    c.strokeStyle = '#06101c';
    c.lineWidth = 2;
    c.stroke();
    // wheel
    c.strokeStyle = '#5fe8ff';
    c.lineWidth = 4.5;
    c.shadowColor = '#5fe8ff';
    c.shadowBlur = 8;
    c.beginPath();
    c.arc(25, 29, 12, 0, TAU);
    c.stroke();
    c.shadowBlur = 0;
    c.lineWidth = 2.5;
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI) / 3;
      line(c, 25 - Math.cos(a) * 11, 29 - Math.sin(a) * 11, 25 + Math.cos(a) * 11, 29 + Math.sin(a) * 11, '#cfeeff', 2.5);
    }
    circle(c, 25, 29, 4.5, '#ffffff', '#2b8cb8', 1.5);
    // frost
    line(c, 36, 14, 43, 10, '#b8f4ff', 1.6);
    line(c, 36, 14, 40, 20, '#b8f4ff', 1.6);
  });

  // Seeker
  tex(scene, 'e_seeker', 42, 42, (c) => {
    glowHex(c, 21, 21, 18, 0xc36bff, 0.4, 'lighter');
    poly(c, [21, 2, 37, 21, 21, 40, 5, 21], lgrad(c, 5, 2, 37, 40, [
      [0, '#7f62c8'],
      [0.5, '#362c6e'],
      [1, '#14132e'],
    ]), '#050b18', 2);
    poly(c, [21, 8, 31, 21, 21, 34, 11, 21], 'none', '#d09bff', 1.6);
    circle(c, 21, 21, 5.5, '#f2e6ff', '#6a2fb8', 1.8);
    glowHex(c, 21, 21, 9, 0xc36bff, 0.85, 'lighter');
    line(c, 21, 2, 21, 9, '#f2e6ff', 1.4);
    line(c, 21, 33, 21, 40, '#f2e6ff', 1.4);
  });

  // Gravity node
  tex(scene, 'e_gravityNode', 68, 68, (c) => {
    glowHex(c, 34, 34, 32, 0x9655ff, 0.4, 'lighter');
    circle(c, 34, 34, 23, rgrad(c, 34, 34, 2, 23, [
      [0, 'rgba(8,2,22,1)'],
      [0.55, 'rgba(48,20,105,0.95)'],
      [0.88, 'rgba(160,90,255,0.9)'],
      [1, 'rgba(110,220,255,0.95)'],
    ]), '#04040f', 2.2);
    c.strokeStyle = 'rgba(190,160,255,0.9)';
    c.lineWidth = 1.6;
    for (let i = 0; i < 3; i++) {
      c.beginPath();
      c.ellipse(34, 34, 27, 10, (i * Math.PI) / 3, 0, TAU);
      c.stroke();
    }
    c.strokeStyle = 'rgba(120,230,255,0.8)';
    c.beginPath();
    c.arc(34, 34, 29, 0.3, 1.7);
    c.stroke();
    c.beginPath();
    c.arc(34, 34, 29, 3.4, 4.8);
    c.stroke();
    circle(c, 34, 34, 3.2, '#f2e6ff');
  });

  // ---- V2 AI-Director ecological ground arms + blitz squad ----

  // Ground fortress: heavy multi-muzzle bunker (tinted per stage theme at runtime)
  tex(scene, 'e_fortress', 84, 74, (c) => {
    glowHex(c, 42, 40, 38, 0xff8a3c, 0.22, 'lighter');
    // base plinth
    symPoly(c, 42, [42, 70, 12, 62, 6, 44, 10, 24, 20, 12, 42, 8, 64, 12, 74, 24, 78, 44, 72, 62],
      lgrad(c, 8, 10, 76, 68, [[0, '#8d9aa8'], [0.45, '#4e5a68'], [1, '#1a232e']]), '#050b18', 2.4);
    // armor plates
    symPoly(c, 42, [42, 22, 26, 28, 22, 44, 30, 56, 42, 60, 54, 56, 62, 44, 58, 28],
      lgrad(c, 24, 22, 60, 58, [[0, '#b9c6d4'], [0.5, '#5f7080'], [1, '#232f3c']]), '#050b18', 2);
    line(c, 30, 34, 54, 34, 'rgba(210,225,240,0.5)', 1.6);
    line(c, 28, 44, 56, 44, 'rgba(210,225,240,0.35)', 1.4);
    // three gun barrels
    for (const [bx, by, len] of [[42, 50, 16], [24, 46, 12], [60, 46, 12]] as [number, number, number][]) {
      rr(c, bx - 4, by, 8, len, 2);
      c.fillStyle = '#33414f';
      c.fill();
      c.strokeStyle = '#050b18';
      c.lineWidth = 1.8;
      c.stroke();
      circle(c, bx, by + len + 2, 3.4, '#ffd76a', '#3a2604', 1.2);
      glowHex(c, bx, by + len + 3, 6, 0xffb347, 0.8, 'lighter');
    }
    // command core
    circle(c, 42, 30, 8, rgrad(c, 42, 30, 1, 9, [
      [0, '#ffffff'],
      [0.4, '#ffb347'],
      [1, '#8a3c12'],
    ]), '#2a1002', 1.6);
    glowHex(c, 42, 30, 11, 0xff8a3c, 0.85, 'lighter');
  });

  // Missile truck: mobile launcher with cell rack
  tex(scene, 'e_missileTruck', 62, 58, (c) => {
    glowHex(c, 31, 34, 26, 0x9dff3c, 0.16, 'lighter');
    // hull
    symPoly(c, 31, [31, 54, 12, 50, 8, 36, 10, 18, 24, 12, 38, 12, 52, 18, 54, 36, 50, 50],
      lgrad(c, 10, 12, 52, 52, [[0, '#7f8f6a'], [0.45, '#48543c'], [1, '#1a2118']]), '#050b18', 2.2);
    // wheels
    for (const wx of [14, 31, 48]) {
      circle(c, wx, 51, 5.5, '#1d2428', '#050b18', 1.6);
      circle(c, wx, 51, 2.2, '#4e5a5f');
    }
    // missile cell rack (rear hatch up)
    rr(c, 15, 16, 32, 20, 4);
    c.fillStyle = lgrad(c, 15, 16, 47, 36, [[0, '#a8b488'], [0.5, '#5c6a4a'], [1, '#20281c']]);
    c.fill();
    c.strokeStyle = '#050b18';
    c.lineWidth = 2;
    c.stroke();
    for (const mx of [22, 31, 40]) {
      rr(c, mx - 3, 14, 6, 18, 3);
      c.fillStyle = '#c8d0a8';
      c.fill();
      c.strokeStyle = '#050b18';
      c.lineWidth = 1.4;
      c.stroke();
      circle(c, mx, 13, 2.6, '#ff8a5c');
      glowHex(c, mx, 13, 5, 0xff7a3c, 0.85, 'lighter');
    }
    // cabin
    rr(c, 38, 38, 14, 12, 3);
    c.fillStyle = '#39506b';
    c.fill();
    c.strokeStyle = '#050b18';
    c.lineWidth = 1.6;
    c.stroke();
    circle(c, 31, 42, 3.4, '#9dff3c', '#1c3312', 1.2);
    glowHex(c, 31, 42, 6, 0x9dff3c, 0.75, 'lighter');
  });

  // Laser emitter: fixed turret with focusing lens
  tex(scene, 'e_laserEmitter', 56, 64, (c) => {
    glowHex(c, 28, 30, 28, 0xff4fd8, 0.22, 'lighter');
    // mount
    symPoly(c, 28, [28, 58, 10, 52, 8, 34, 14, 20, 28, 14, 42, 20, 48, 34, 46, 52],
      lgrad(c, 10, 16, 46, 56, [[0, '#9aa0b8'], [0.45, '#52586e'], [1, '#1c2030']]), '#050b18', 2.2);
    // radiator fins
    for (let i = 0; i < 3; i++) {
      line(c, 12, 26 + i * 8, 44, 26 + i * 8, 'rgba(200,210,235,0.4)', 2);
    }
    // emitter head
    circle(c, 28, 26, 12, lgrad(c, 18, 16, 38, 36, [
      [0, '#dfe6f5'],
      [0.5, '#6a7390'],
      [1, '#232a3c'],
    ]), '#050b18', 2);
    circle(c, 28, 26, 6, rgrad(c, 28, 26, 1, 7, [
      [0, '#ffffff'],
      [0.35, '#ff9ae8'],
      [1, '#a01f8a'],
    ]), '#38082e', 1.6);
    glowHex(c, 28, 26, 10, 0xff4fd8, 0.9, 'lighter');
    line(c, 28, 34, 28, 42, '#ff8ad8', 2.4);
    circle(c, 28, 46, 3.2, '#ffd76a', '#3a2604', 1.2);
  });

  // Blitz raider: red-gold swept-wing high-speed striker
  tex(scene, 'e_blitz', 58, 50, (c) => {
    glowHex(c, 29, 28, 24, 0xff4d5e, 0.34, 'lighter');
    const g = lgrad(c, 4, 6, 54, 46, [
      [0, '#ff8a5c'],
      [0.42, '#c23a35'],
      [1, '#43101c'],
    ]);
    enemyOutline(c, [29, 48, 24, 34, 3, 22, 16, 22, 29, 8, 42, 22, 55, 22, 34, 34], g, 29);
    // gold trim stripes
    symPoly(c, 29, [8, 23, 20, 24, 23, 30, 12, 27], '#ffd76a');
    symPoly(c, 29, [40, 40, 45, 36, 47, 44], '#ffd76a');
    // cockpit
    ellipse(c, 29, 27, 4, 7, lgrad(c, 0, 20, 0, 34, [
      [0, '#fff6c0'],
      [1, '#ff9a3c'],
    ]), '#2a0c04', 1.2);
    glowHex(c, 29, 30, 8, 0xffd76a, 0.85, 'lighter');
    // engine flame hint
    glowHex(c, 29, 47, 7, 0xff5a3c, 0.95, 'lighter');
    circle(c, 29, 47, 2.6, '#ffe8a8');
  });

  // Enemy homing missile (AI-regulated turn rate)
  tex(scene, 'eb_missile', 14, 28, (c) => {
    poly(c, [7, 2, 11, 10, 11, 20, 7, 26, 3, 20, 3, 10], lgrad(c, 3, 2, 11, 26, [
      [0, '#ffe8b0'],
      [0.5, '#ff9a3c'],
      [1, '#8a3c12'],
    ]), '#2a0c04', 1.2);
    line(c, 7, 8, 7, 20, 'rgba(255,240,200,0.8)', 1.4);
    glowHex(c, 7, 25, 5, 0xffb347, 0.9, 'lighter');
  });

  // Boss turret pod
  tex(scene, 'boss_part', 58, 58, (c) => {
    glowHex(c, 29, 29, 27, 0x4ff3ff, 0.28, 'lighter');
    circle(c, 29, 29, 23, lgrad(c, 6, 6, 52, 52, [
      [0, '#a4b8c9'],
      [0.45, '#4c6479'],
      [1, '#152334'],
    ]), '#050b18', 2.6);
    circle(c, 29, 29, 15, '#2e4358', '#0b1624', 2);
    c.strokeStyle = '#94afc5';
    c.lineWidth = 3;
    c.beginPath();
    c.arc(29, 29, 18, 0.3, 1.4);
    c.stroke();
    c.beginPath();
    c.arc(29, 29, 18, 3.4, 4.5);
    c.stroke();
    rr(c, 21, 38, 6, 18, 2);
    c.fillStyle = '#c4d5e3';
    c.fill();
    c.strokeStyle = '#050b18';
    c.lineWidth = 1.8;
    c.stroke();
    rr(c, 31, 38, 6, 18, 2);
    c.fill();
    c.stroke();
    circle(c, 29, 29, 7, rgrad(c, 29, 29, 1, 8, [
      [0, '#ffffff'],
      [0.4, '#78f4ff'],
      [1, '#1b7fb8'],
    ]), '#062033', 1.6);
    glowHex(c, 29, 32, 10, 0x4ff3ff, 0.8, 'lighter');
  });
}

/* ------------------------------------------------------------------ */
/*  Bosses                                                             */
/* ------------------------------------------------------------------ */

function armorGrad(c: Ctx, x0: number, y0: number, x1: number, y1: number, a: string, b: string, d: string): CanvasGradient {
  return lgrad(c, x0, y0, x1, y1, [
    [0, a],
    [0.45, b],
    [1, d],
  ]);
}

export function generateBosses(scene: Phaser.Scene): void {
  /* 1. Sandstorm Scorpion */
  tex(scene, 'boss_scorpion', 250, 200, (c) => {
    const cx = 125;
    glowHex(c, cx, 110, 96, 0xffb347, 0.25, 'lighter');
    // tail arc
    c.strokeStyle = '#3a2415';
    c.lineWidth = 20;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(cx, 78);
    c.quadraticCurveTo(cx + 2, 6, cx + 62, 26);
    c.stroke();
    c.strokeStyle = armorGrad(c, 0, 10, 0, 90, '#d9a85c', '#8b5a2b', '#4a2c17');
    c.lineWidth = 14;
    c.beginPath();
    c.moveTo(cx, 78);
    c.quadraticCurveTo(cx + 2, 6, cx + 62, 26);
    c.stroke();
    for (let i = 0; i < 4; i++) {
      const t = 0.2 + i * 0.22;
      const x = cx + 62 * t * t + 14 * Math.sin(t * Math.PI);
      const y = 78 - 70 * t + 28 * t;
      line(c, x - 9, y - 10, x + 9, y + 10, '#3a2415', 3);
    }
    // stinger
    poly(c, [cx + 40, 18, cx + 84, 36, cx + 66, 26, cx + 56, 66, cx + 48, 34], '#e0b56b', '#1c0f08', 2.5);
    glowHex(c, cx + 72, 42, 16, 0x4ff3ff, 0.95, 'lighter');
    poly(c, [cx + 60, 44, cx + 84, 38, cx + 72, 60], '#eaffff', '#1d7f98', 2);

    // claws
    for (const sx of [-1, 1]) {
      c.save();
      c.translate(cx, 0);
      c.scale(sx, 1);
      const cg = armorGrad(c, 30, 80, 100, 170, '#e2b86c', '#8e5c2c', '#4a2c17');
      // arm
      rr(c, 52, 78, 32, 26, 12);
      c.fillStyle = cg;
      c.fill();
      c.strokeStyle = '#1c0f08';
      c.lineWidth = 2.5;
      c.stroke();
      // pincer top
      c.beginPath();
      c.moveTo(70, 86);
      c.quadraticCurveTo(112, 86, 108, 142);
      c.quadraticCurveTo(96, 116, 70, 108);
      c.closePath();
      c.fillStyle = cg;
      c.fill();
      c.strokeStyle = '#1c0f08';
      c.lineWidth = 2.5;
      c.stroke();
      // pincer bottom
      c.beginPath();
      c.moveTo(72, 112);
      c.quadraticCurveTo(104, 126, 98, 166);
      c.quadraticCurveTo(86, 140, 62, 120);
      c.closePath();
      c.fillStyle = armorGrad(c, 60, 110, 100, 170, '#c99952', '#7a4a24', '#3a2011');
      c.fill();
      c.strokeStyle = '#1c0f08';
      c.lineWidth = 2.5;
      c.stroke();
      // arm glow plate
      poly(c, [58, 88, 78, 86, 78, 94, 58, 100], '#ffd76a');
      c.restore();
    }
    // main body
    ellipse(c, cx, 112, 48, 34, armorGrad(c, 0, 76, 0, 150, '#f0c57a', '#9a6632', '#3b2112'), '#1c0f08', 3);
    // shell segments
    for (let i = 0; i < 4; i++) {
      c.strokeStyle = 'rgba(35,18,8,0.65)';
      c.lineWidth = 3;
      c.beginPath();
      c.ellipse(cx, 112 - i * 6, 44 - i * 5, 12, 0, Math.PI * 0.08, Math.PI * 0.92);
      c.stroke();
    }
    // head plate
    poly(c, [cx - 28, 116, cx, 98, cx + 28, 116, cx + 24, 142, cx, 154, cx - 24, 142], armorGrad(c, cx - 28, 98, cx + 28, 154, '#f6d898', '#b17a3f', '#5a331a'), '#1c0f08', 2.5);
    // eyes
    for (const sx of [-1, 1]) {
      c.save();
      c.translate(cx, 0);
      c.scale(sx, 1);
      glowHex(c, 14, 124, 12, 0x4ff3ff, 0.9, 'lighter');
      ellipse(c, 14, 124, 7, 4, '#d6ffff', '#0d4d63', 1.5);
      c.restore();
    }
    // cannons
    for (const x of [cx - 22, cx + 22]) {
      rr(c, x - 5, 144, 10, 34, 3);
      c.fillStyle = '#6d7f8c';
      c.fill();
      c.strokeStyle = '#1c0f08';
      c.lineWidth = 2;
      c.stroke();
      glowHex(c, x, 176, 7, 0x4ff3ff, 0.8, 'lighter');
    }
    // centre core
    circle(c, cx, 116, 11, '#2b170c', '#ffd76a', 2);
    circle(c, cx, 116, 6, rgrad(c, cx, 116, 1, 6, [
      [0, '#ffffff'],
      [0.5, '#5ff6ff'],
      [1, '#117e9f'],
    ]));
    glowHex(c, cx, 116, 18, 0x4ff3ff, 0.8, 'lighter');
  });

  /* 2. Ruin Guardian */
  tex(scene, 'boss_guardian', 260, 190, (c) => {
    const cx = 130;
    glowHex(c, cx, 100, 100, 0xff5a3c, 0.2, 'lighter');
    // wings
    for (const sx of [-1, 1]) {
      c.save();
      c.translate(cx, 0);
      c.scale(sx, 1);
      const wg = armorGrad(c, 20, 20, 120, 150, '#b8a27c', '#5f6b57', '#22332c');
      // upper wing
      poly(c, [26, 86, 64, 38, 122, 22, 110, 62, 60, 88, 34, 104], wg, '#0a110d', 2.6);
      // lower feathers
      poly(c, [34, 102, 92, 86, 118, 124, 80, 134, 48, 128], armorGrad(c, 30, 80, 118, 140, '#a38e6e', '#4e5f50', '#1d2d29'), '#0a110d', 2.6);
      poly(c, [58, 86, 104, 70, 112, 96, 78, 104], '#7c8e68', 'rgba(10,17,13,0.7)', 1.6);
      // moss
      poly(c, [70, 38, 104, 26, 120, 30, 100, 46, 78, 52], '#4c8a56');
      // wing pods
      rr(c, 64, 64, 30, 38, 9);
      c.fillStyle = armorGrad(c, 64, 64, 94, 102, '#d1bfa0', '#72806b', '#2c3a35');
      c.fill();
      c.strokeStyle = '#0a110d';
      c.lineWidth = 2.4;
      c.stroke();
      rr(c, 74, 96, 10, 28, 3);
      c.fillStyle = '#5e6e72';
      c.fill();
      c.strokeStyle = '#0a110d';
      c.lineWidth = 2;
      c.stroke();
      glowHex(c, 79, 104, 13, 0xff5a3c, 0.7, 'lighter');
      c.strokeStyle = 'rgba(255,180,120,0.55)';
      c.lineWidth = 1.6;
      for (let i = 0; i < 4; i++) {
        c.beginPath();
        c.moveTo(28 + i * 12, 40 + i * 10);
        c.lineTo(64 + i * 12, 32 + i * 9);
        c.stroke();
      }
      c.restore();
    }
    // central body
    poly(c, [cx, 26, cx + 26, 60, cx + 34, 104, cx + 22, 150, cx, 176, cx - 22, 150, cx - 34, 104, cx - 26, 60], armorGrad(c, cx - 34, 20, cx + 34, 176, '#e6d7b8', '#789080', '#253b37'), '#0a110d', 3);
    // stone plates
    poly(c, [cx, 40, cx + 18, 66, cx + 20, 100, cx, 118, cx - 20, 100, cx - 18, 66], '#9baa93', 'rgba(10,17,13,0.65)', 2);
    // eye core
    circle(c, cx, 86, 19, '#22090a', '#7a3328', 3);
    circle(c, cx, 86, 13, rgrad(c, cx, 86, 1, 13, [
      [0, '#ffffff'],
      [0.3, '#ffd27a'],
      [0.65, '#ff5a3c'],
      [1, '#5c120e'],
    ]));
    glowHex(c, cx, 86, 30, 0xff5a3c, 0.8, 'lighter');
    poly(c, [cx, 74, cx + 5, 86, cx, 98, cx - 5, 86], '#fff2c8');
    // chin cannon
    rr(c, cx - 9, 146, 18, 28, 5);
    c.fillStyle = '#56686a';
    c.fill();
    c.strokeStyle = '#0a110d';
    c.lineWidth = 2.3;
    c.stroke();
    rr(c, cx - 3, 164, 6, 22, 2);
    c.fillStyle = '#c1cfc4';
    c.fill();
    c.strokeStyle = '#0a110d';
    c.lineWidth = 1.8;
    c.stroke();
  });

  /* 3. Ironclad Land Battleship */
  tex(scene, 'boss_ironclad', 280, 180, (c) => {
    const cx = 140;
    glowHex(c, cx, 110, 108, 0xff7a2a, 0.22, 'lighter');
    // track units
    for (const x0 of [26, 204]) {
      rr(c, x0, 26, 50, 132, 24);
      c.fillStyle = armorGrad(c, x0, 26, x0 + 50, 158, '#4e5a5f', '#29343a', '#11181f');
      c.fill();
      c.strokeStyle = '#050a0d';
      c.lineWidth = 3;
      c.stroke();
      for (let y = 42; y < 150; y += 18) {
        line(c, x0 + 8, y, x0 + 42, y, '#607179', 3);
        circle(c, x0 + 25, y + 9, 5, '#1a242a', '#6b7f88', 1.5);
      }
    }
    // hull
    poly(c, [cx, 166, cx - 74, 136, cx - 92, 70, cx - 62, 30, cx + 62, 30, cx + 92, 70, cx + 74, 136], armorGrad(c, cx - 92, 26, cx + 92, 168, '#93a2aa', '#4a5b64', '#1a2831'), '#050a0d', 3.2);
    // deck plates
    poly(c, [cx, 150, cx - 55, 126, cx - 68, 76, cx - 46, 46, cx + 46, 46, cx + 68, 76, cx + 55, 126], armorGrad(c, cx - 68, 44, cx + 68, 152, '#70838c', '#3a4a53', '#17232b'), '#0c151b', 2);
    // hazard stripes
    for (const sx of [-1, 1]) {
      c.save();
      c.translate(cx, 0);
      c.scale(sx, 1);
      poly(c, [50, 54, 74, 54, 86, 78, 62, 78], '#ffc857');
      poly(c, [56, 56, 62, 56, 72, 76, 66, 76], '#1c262b');
      c.restore();
    }
    // main turrets
    for (const [tx, ty, sc] of [[cx - 38, 90, 1], [cx + 38, 90, 1], [cx, 118, 0.85]] as [number, number, number][]) {
      rr(c, tx - 6 * sc, ty + 12 * sc, 6 * sc, 48 * sc, 2);
      c.fillStyle = '#b6c6cf';
      c.fill();
      c.strokeStyle = '#050a0d';
      c.lineWidth = 2;
      c.stroke();
      rr(c, tx + 0 * sc, ty + 12 * sc, 6 * sc, 48 * sc, 2);
      c.fill();
      c.stroke();
      circle(c, tx, ty, 19 * sc, '#364853', '#050a0d', 2.6);
      circle(c, tx, ty, 12 * sc, armorGrad(c, tx - 12, ty - 12, tx + 12, ty + 12, '#c7d5dc', '#667c89', '#2e3f49'));
      circle(c, tx, ty, 4 * sc, '#ff5a3c');
      glowHex(c, tx, ty, 10, 0xff5a3c, 0.6, 'lighter');
    }
    // central reactor
    rectGlow(c, cx, 74, 24, 12, 0xff7a2a);
    // side sponsons
    for (const sx of [-1, 1]) {
      c.save();
      c.translate(cx, 0);
      c.scale(sx, 1);
      rr(c, 58, 104, 22, 34, 7);
      c.fillStyle = '#596d79';
      c.fill();
      c.strokeStyle = '#050a0d';
      c.lineWidth = 2.4;
      c.stroke();
      rr(c, 66, 132, 6, 26, 2);
      c.fillStyle = '#c4d3db';
      c.fill();
      c.strokeStyle = '#050a0d';
      c.lineWidth = 1.8;
      c.stroke();
      c.restore();
    }
    // bow ram
    poly(c, [cx, 174, cx - 16, 150, cx + 16, 150], '#c8d6de', '#050a0d', 2.5);
    line(c, cx, 154, cx, 170, '#ffc857', 3);
  });

  /* 4. Poseidon Carrier */
  tex(scene, 'boss_poseidon', 280, 180, (c) => {
    const cx = 140;
    glowHex(c, cx, 100, 108, 0x4ff3ff, 0.22, 'lighter');
    // wake
    for (let i = 0; i < 4; i++) {
      c.fillStyle = `rgba(190,232,255,${0.18 - i * 0.035})`;
      c.beginPath();
      c.ellipse(cx, 14 + i * 10, 88 + i * 12, 12, 0, 0, TAU);
      c.fill();
    }
    // hull
    poly(c, [cx, 174, cx - 92, 142, cx - 112, 68, cx - 86, 26, cx + 86, 26, cx + 112, 68, cx + 92, 142], armorGrad(c, cx - 110, 24, cx + 110, 174, '#7d9bb8', '#38536f', '#14263c'), '#040b16', 3.2);
    // deck
    poly(c, [cx, 160, cx - 74, 136, cx - 92, 70, cx - 70, 38, cx + 70, 38, cx + 92, 70, cx + 74, 136], '#3d5c79', '#172b42', 2.4);
    // runway lines
    c.strokeStyle = 'rgba(255,255,255,0.78)';
    c.lineWidth = 3;
    c.setLineDash([12, 10]);
    c.beginPath();
    c.moveTo(cx - 8, 60);
    c.lineTo(cx - 8, 148);
    c.stroke();
    c.setLineDash([]);
    c.strokeStyle = '#ffd76a';
    c.lineWidth = 2.6;
    c.beginPath();
    c.moveTo(cx - 26, 148);
    c.lineTo(cx - 44, 138);
    c.moveTo(cx + 10, 148);
    c.lineTo(cx + 28, 138);
    c.stroke();
    // island tower
    rr(c, cx + 26, 54, 27, 54, 5);
    c.fillStyle = armorGrad(c, cx + 26, 54, cx + 53, 108, '#c0d0dd', '#6886a2', '#29425e');
    c.fill();
    c.strokeStyle = '#040b16';
    c.lineWidth = 2.3;
    c.stroke();
    line(c, cx + 40, 54, cx + 40, 28, '#c0d0dd', 3);
    line(c, cx + 32, 34, cx + 48, 34, '#c0d0dd', 2);
    glowHex(c, cx + 40, 28, 8, 0xff5a3c, 0.8, 'lighter');
    circle(c, cx + 40, 28, 3, '#ffb8a8');
    for (const y of [64, 76, 88]) {
      rr(c, cx + 32, y, 15, 5, 1.5);
      c.fillStyle = '#8ff2ff';
      c.fill();
    }
    // parked jets
    for (const [x, y] of [[cx - 42, 78], [cx - 42, 106]] as [number, number][]) {
      poly(c, [x, y - 13, x + 8, y, x + 3, y + 11, x - 3, y + 11, x - 8, y], '#9fc4e2', '#0a1a2a', 1.6);
      line(c, x, y - 10, x, y + 6, '#4ff3ff', 2);
    }
    // reactor
    rectGlow(c, cx - 8, 90, 16, 34, 0x4ff3ff);
    // dual gun sponsons
    for (const sx of [-1, 1]) {
      c.save();
      c.translate(cx, 0);
      c.scale(sx, 1);
      rr(c, 72, 82, 24, 36, 8);
      c.fillStyle = '#253d58';
      c.fill();
      c.strokeStyle = '#040b16';
      c.lineWidth = 2.4;
      c.stroke();
      rr(c, 80, 108, 7, 30, 2);
      c.fillStyle = '#b7cde0';
      c.fill();
      c.strokeStyle = '#040b16';
      c.lineWidth = 1.8;
      c.stroke();
      circle(c, 84, 100, 7, '#ffd76a', '#251a04', 1.6);
      glowHex(c, 84, 100, 10, 0xffd76a, 0.6, 'lighter');
      c.restore();
    }
    // bow lights
    for (const x of [cx - 14, cx, cx + 14]) {
      circle(c, x, 154, 3, '#8ff2ff', '#0a2a40', 1.4);
      glowHex(c, x, 154, 7, 0x4ff3ff, 0.8, 'lighter');
    }
  });

  /* 5. Frostfang Fortress */
  tex(scene, 'boss_frostfang', 260, 200, (c) => {
    const cx = 130;
    glowHex(c, cx, 104, 102, 0xff6a3c, 0.25, 'lighter');
    glowHex(c, cx, 96, 92, 0x9fe8ff, 0.18, 'lighter');
    // ice shards
    for (const sx of [-1, 1]) {
      c.save();
      c.translate(cx, 0);
      c.scale(sx, 1);
      poly(c, [42, 100, 20, 30, 58, 56, 72, 84, 62, 118], lgrad(c, 20, 30, 70, 118, [[0, '#f4ffff'], [0.45, '#a9d8f0'], [1, '#3a6f9e']]), '#061a2e', 2.6);
      poly(c, [54, 118, 70, 56, 104, 36, 96, 86, 78, 120], lgrad(c, 60, 36, 98, 120, [[0, '#e6fbff'], [0.5, '#86c4e6'], [1, '#2c5d8c']]), '#061a2e', 2.6);
      poly(c, [74, 122, 100, 86, 122, 96, 108, 130, 88, 142], '#b7e3f5', '#061a2e', 2.4);
      line(c, 40, 64, 56, 94, 'rgba(255,255,255,0.85)', 2);
      line(c, 76, 60, 90, 86, 'rgba(255,255,255,0.8)', 2);
      c.restore();
    }
    // armored hull
    ellipse(c, cx, 110, 64, 46, armorGrad(c, cx - 64, 64, cx + 64, 156, '#54789b', '#263f60', '#0d1b35'), '#041026', 3.2);
    // plates
    poly(c, [cx, 66, cx + 38, 86, cx + 46, 118, cx + 26, 144, cx, 156, cx - 26, 144, cx - 46, 118, cx - 38, 86], armorGrad(c, cx - 46, 66, cx + 46, 156, '#d7edf8', '#6e95b4', '#233f5f'), '#041026', 2.4);
    // jaw teeth
    for (let i = 0; i < 7; i++) {
      const x = cx - 36 + i * 12;
      poly(c, [x - 6, 128, x, 158, x + 6, 128], i % 2 ? '#eaf9ff' : '#9ccde8', '#061a2e', 1.8);
    }
    // reactor
    circle(c, cx, 104, 25, '#1a0c10', '#7eaac8', 3.4);
    ellipse(c, cx, 104, 12, 18, rgrad(c, cx, 104, 2, 18, [
      [0, '#ffffff'],
      [0.3, '#ffd27a'],
      [0.7, '#ff5a2a'],
      [1, '#59120d'],
    ]));
    glowHex(c, cx, 104, 34, 0xff6a3c, 0.85, 'lighter');
    // cannons
    for (const sx of [-1, 1]) {
      c.save();
      c.translate(cx, 0);
      c.scale(sx, 1);
      rr(c, 24, 118, 20, 42, 6);
      c.fillStyle = '#3c5878';
      c.fill();
      c.strokeStyle = '#041026';
      c.lineWidth = 2.4;
      c.stroke();
      rr(c, 30, 150, 8, 22, 2);
      c.fillStyle = '#c2dced';
      c.fill();
      c.strokeStyle = '#041026';
      c.lineWidth = 1.8;
      c.stroke();
      c.restore();
    }
    // icicle border
    for (let x = cx - 50; x <= cx + 50; x += 20) {
      poly(c, [x - 5, 64, x, 86, x + 5, 64], '#dff6ff', '#061a2e', 1.8);
    }
  });

  /* 6. Molten Core Drill */
  tex(scene, 'boss_drill', 240, 210, (c) => {
    const cx = 120;
    glowHex(c, cx, 130, 108, 0xff5a1f, 0.38, 'lighter');
    // outer gear ring
    circle(c, cx, 86, 68, armorGrad(c, cx - 68, 18, cx + 68, 154, '#5c5a61', '#2d2d36', '#111118'), '#07070b', 3.4);
    for (let i = 0; i < 12; i++) {
      const a = (i * TAU) / 12;
      const x = cx + Math.cos(a) * 70;
      const y = 86 + Math.sin(a) * 70;
      c.save();
      c.translate(x, y);
      c.rotate(a);
      rr(c, -10, -8, 18, 16, 3);
      c.fillStyle = i % 2 ? '#6b6970' : '#4e4c56';
      c.fill();
      c.strokeStyle = '#07070b';
      c.lineWidth = 2.2;
      c.stroke();
      c.restore();
    }
    circle(c, cx, 86, 55, armorGrad(c, cx - 55, 31, cx + 55, 141, '#7d7a80', '#3f3d48', '#17161e'), '#07070b', 2.8);
    circle(c, cx, 86, 38, '#2a272f', '#09080c', 2.6);
    // molten core
    circle(c, cx, 86, 30, rgrad(c, cx, 86, 2, 30, [
      [0, '#fff8dc'],
      [0.28, '#ffd55a'],
      [0.6, '#ff7a1f'],
      [0.88, '#b02a10'],
      [1, '#3a0d08'],
    ]), '#130706', 3);
    glowHex(c, cx, 86, 45, 0xff7a1f, 0.9, 'lighter');
    // spiral cracks
    c.strokeStyle = 'rgba(255,240,190,0.82)';
    c.lineWidth = 2.4;
    for (let k = 0; k < 3; k++) {
      c.beginPath();
      for (let i = 0; i < 22; i++) {
        const a = k * (TAU / 3) + i * 0.32;
        const r = 4 + i * 1.1;
        const x = cx + Math.cos(a) * r;
        const y = 86 + Math.sin(a) * r;
        if (i === 0) c.moveTo(x, y);
        else c.lineTo(x, y);
      }
      c.stroke();
    }
    // drill cone
    poly(c, [cx - 46, 122, cx + 46, 122, cx + 26, 176, cx, 206, cx - 26, 176], lgrad(c, cx - 40, 120, cx + 40, 206, [
      [0, '#a7a3a8'],
      [0.4, '#5d5964'],
      [0.75, '#2a2731'],
      [1, '#16131b'],
    ]), '#07070b', 3.2);
    // spiral grooves on cone
    c.strokeStyle = '#101017';
    c.lineWidth = 4;
    for (let i = 0; i < 4; i++) {
      c.beginPath();
      c.moveTo(cx - 40 + i * 4, 130 + i * 14);
      c.quadraticCurveTo(cx - 4 + i * 2, 142 + i * 14, cx + 38 - i * 6, 128 + i * 13);
      c.stroke();
    }
    // glowing drill veins
    c.strokeStyle = 'rgba(255,120,40,0.95)';
    c.lineWidth = 2.2;
    c.shadowColor = '#ff5a1f';
    c.shadowBlur = 8;
    for (let i = 0; i < 3; i++) {
      c.beginPath();
      c.moveTo(cx - 28 + i * 6, 132 + i * 16);
      c.quadraticCurveTo(cx - 2 + i * 2, 144 + i * 14, cx + 26 - i * 8, 132 + i * 15);
      c.stroke();
    }
    c.shadowBlur = 0;
    glowHex(c, cx, 202, 16, 0xff8a3c, 0.9, 'lighter');
    // side pistons
    for (const sx of [-1, 1]) {
      c.save();
      c.translate(cx, 0);
      c.scale(sx, 1);
      rr(c, 68, 64, 26, 56, 8);
      c.fillStyle = '#3d3b46';
      c.fill();
      c.strokeStyle = '#07070b';
      c.lineWidth = 2.6;
      c.stroke();
      rr(c, 77, 112, 8, 30, 3);
      c.fillStyle = '#ff8a3c';
      c.fill();
      glowHex(c, 81, 136, 13, 0xff7a1f, 0.75, 'lighter');
      c.restore();
    }
  });

  /* 7. Sky Halo Defense Ring */
  tex(scene, 'boss_halo', 240, 200, (c) => {
    const cx = 120;
    const cy = 100;
    glowHex(c, cx, cy, 98, 0xb44dff, 0.24, 'lighter');
    glowHex(c, cx, cy, 76, 0x4ff3ff, 0.18, 'lighter');
    // outer segmented ring
    const ring = (r: number, lw: number, color: string, shadow: string, segs: [number, number][]) => {
      c.save();
      c.strokeStyle = color;
      c.lineWidth = lw;
      c.lineCap = 'round';
      c.shadowColor = shadow;
      c.shadowBlur = 14;
      for (const [a0, a1] of segs) {
        c.beginPath();
        c.arc(cx, cy, r, a0, a1);
        c.stroke();
      }
      c.restore();
    };
    ring(82, 18, '#1a1830', '#000000', [[0.15, 1.35], [1.75, 2.95], [3.35, 4.55], [4.95, 6.1]]);
    ring(82, 12, '#6972b8', '#6a5cff', [[0.18, 1.32], [1.78, 2.92], [3.38, 4.52], [4.98, 6.08]]);
    ring(82, 3, '#bff8ff', '#4ff3ff', [[0.25, 1.25], [1.85, 2.85], [3.45, 4.45], [5.05, 6.0]]);
    // nodes
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + (i * Math.PI) / 2;
      const x = cx + Math.cos(a) * 82;
      const y = cy + Math.sin(a) * 82;
      circle(c, x, y, 17, '#15132b', '#8b95e8', 3);
      circle(c, x, y, 9, rgrad(c, x, y, 1, 9, [[0, '#ffffff'], [0.45, '#7cf5ff'], [1, '#5a37c9']]));
      glowHex(c, x, y, 22, i % 2 ? 0x4ff3ff : 0xb44dff, 0.85, 'lighter');
      c.save();
      c.translate(x, y);
      c.rotate(a + Math.PI / 2);
      rr(c, -5, 10, 10, 24, 3);
      c.fillStyle = '#b8c4ff';
      c.fill();
      c.strokeStyle = '#070612';
      c.lineWidth = 2;
      c.stroke();
      c.restore();
    }
    // inner eye socket
    circle(c, cx, cy, 46, armorGrad(c, cx - 46, cy - 46, cx + 46, cy + 46, '#6c74a8', '#2a2c55', '#0d0f28'), '#05050f', 3.2);
    circle(c, cx, cy, 34, '#0b0b20', '#8feaff', 2.2);
    // iris
    circle(c, cx, cy, 25, rgrad(c, cx, cy, 2, 25, [[0, '#ffffff'], [0.25, '#ffe9a8'], [0.55, '#ffb347'], [0.82, '#b44dff'], [1, '#2a1978']]));
    glowHex(c, cx, cy, 32, 0xffc857, 0.75, 'lighter');
    ellipse(c, cx, cy, 6, 21, '#170d35');
    circle(c, cx - 8, cy - 10, 5, 'rgba(255,255,255,0.85)');
    // crown antenna
    poly(c, [cx - 16, 42, cx, 18, cx + 16, 42, cx + 7, 38, cx, 30, cx - 7, 38], '#9ea8e8', '#05050f', 2.4);
    glowHex(c, cx, 18, 12, 0x4ff3ff, 0.9, 'lighter');
  });

  /* 8. Omega Core Carrier */
  tex(scene, 'boss_omega', 290, 200, (c) => {
    const cx = 145;
    glowHex(c, cx, 104, 116, 0x5cff9d, 0.24, 'lighter');
    glowHex(c, cx, 104, 92, 0x9d5cff, 0.22, 'lighter');
    // outer claw arms
    for (const sx of [-1, 1]) {
      c.save();
      c.translate(cx, 0);
      c.scale(sx, 1);
      const armGrad = armorGrad(c, 40, 30, 136, 170, '#7d74b8', '#3a336b', '#171334');
      poly(c, [56, 64, 104, 26, 140, 44, 126, 68, 96, 56, 68, 84], armGrad, '#05040f', 3);
      poly(c, [62, 110, 112, 88, 140, 112, 124, 136, 96, 116, 68, 134], armGrad, '#05040f', 3);
      poly(c, [64, 142, 106, 120, 118, 152, 96, 178, 82, 156], armorGrad(c, 60, 118, 120, 180, '#68609e', '#2f295a', '#110e2a'), '#05040f', 3);
      // arm lights
      line(c, 84, 44, 118, 40, '#b18aff', 2.4);
      line(c, 86, 112, 120, 112, '#b18aff', 2.4);
      line(c, 86, 158, 104, 148, '#b18aff', 2.4);
      glowHex(c, 138, 48, 9, 0x5cff9d, 0.8, 'lighter');
      circle(c, 138, 48, 4, '#d8ffe8');
      glowHex(c, 136, 118, 9, 0x5cff9d, 0.8, 'lighter');
      circle(c, 136, 118, 4, '#d8ffe8');
      c.restore();
    }
    // central hull hex
    poly(c, [cx, 22, cx + 52, 50, cx + 62, 104, cx + 46, 152, cx, 180, cx - 46, 152, cx - 62, 104, cx - 52, 50], armorGrad(c, cx - 62, 22, cx + 62, 180, '#8f86c9', '#3b3470', '#14102e'), '#05040f', 3.4);
    poly(c, [cx, 36, cx + 38, 58, cx + 46, 102, cx + 34, 142, cx, 164, cx - 34, 142, cx - 46, 102, cx - 38, 58], armorGrad(c, cx - 46, 36, cx + 46, 164, '#5f58a0', '#2a2558', '#0e0b25'), '#1a153a', 2.4);
    // vents
    for (const y of [56, 68, 140, 150]) {
      rr(c, cx - 18, y, 36, 6, 3);
      c.fillStyle = 'rgba(180,140,255,0.8)';
      c.fill();
    }
    // ring around core
    c.strokeStyle = '#9f92ff';
    c.lineWidth = 4;
    c.beginPath();
    c.arc(cx, 104, 34, 0, TAU);
    c.stroke();
    c.strokeStyle = '#5cff9d';
    c.lineWidth = 2;
    c.setLineDash([10, 8]);
    c.beginPath();
    c.arc(cx, 104, 41, 0, TAU);
    c.stroke();
    c.setLineDash([]);
    // core
    circle(c, cx, 104, 28, '#06120e', '#5cff9d', 3);
    circle(c, cx, 104, 19, rgrad(c, cx, 104, 1, 19, [
      [0, '#ffffff'],
      [0.28, '#c8ffdd'],
      [0.58, '#5cff9d'],
      [0.85, '#128f72'],
      [1, '#063b3a'],
    ]));
    glowHex(c, cx, 104, 42, 0x5cff9d, 0.9, 'lighter');
    ellipse(c, cx, 104, 5, 14, 'rgba(5,30,25,0.8)');
    circle(c, cx, 104, 4, '#ffffff');
    // spikes top/bottom
    poly(c, [cx - 14, 24, cx, 2, cx + 14, 24], '#6f66ae', '#05040f', 2.6);
    poly(c, [cx - 18, 178, cx, 198, cx + 18, 178], '#6f66ae', '#05040f', 2.6);
    glowHex(c, cx, 198, 10, 0x5cff9d, 0.8, 'lighter');
  });

  /* EX. Seraph Drone Core */
  tex(scene, 'boss_seraph', 270, 210, (c) => {
    const cx = 135;
    glowHex(c, cx, 108, 108, 0xffd76a, 0.3, 'lighter');
    glowHex(c, cx, 108, 80, 0xff3b5c, 0.2, 'lighter');
    // halo
    c.save();
    c.strokeStyle = '#ffe9a8';
    c.lineWidth = 7;
    c.shadowColor = '#ffd76a';
    c.shadowBlur = 18;
    c.beginPath();
    c.ellipse(cx, 36, 54, 13, 0, 0, TAU);
    c.stroke();
    c.strokeStyle = 'rgba(255,255,255,0.9)';
    c.lineWidth = 2;
    c.beginPath();
    c.ellipse(cx, 36, 54, 13, 0, 0, TAU);
    c.stroke();
    c.restore();
    // six wings
    for (const sx of [-1, 1]) {
      c.save();
      c.translate(cx, 0);
      c.scale(sx, 1);
      const wingGrad = armorGrad(c, 40, 40, 136, 170, '#fff2c4', '#e8b54c', '#8a5a1a');
      // upper blade
      poly(c, [46, 84, 86, 30, 136, 22, 120, 56, 78, 86], wingGrad, '#2a1406', 2.8);
      // mid blade
      poly(c, [50, 104, 104, 76, 140, 86, 114, 112, 70, 120], armorGrad(c, 40, 76, 140, 128, '#ffe7a8', '#d69a3a', '#7a4a14'), '#2a1406', 2.8);
      // lower blade
      poly(c, [46, 124, 96, 120, 124, 150, 94, 170, 66, 146], armorGrad(c, 40, 116, 126, 174, '#f4d88e', '#ba8230', '#6a3e12'), '#2a1406', 2.8);
      // feather detail
      line(c, 64, 70, 110, 42, 'rgba(255,255,255,0.8)', 2.2);
      line(c, 72, 104, 124, 92, 'rgba(255,255,255,0.8)', 2.2);
      line(c, 68, 136, 108, 156, 'rgba(255,255,255,0.7)', 2.2);
      // feather gems
      glowHex(c, 100, 48, 9, 0xff3b5c, 0.8, 'lighter');
      circle(c, 100, 48, 4, '#ffd0d8');
      glowHex(c, 116, 98, 9, 0xff3b5c, 0.8, 'lighter');
      circle(c, 116, 98, 4, '#ffd0d8');
      glowHex(c, 98, 148, 8, 0xff3b5c, 0.8, 'lighter');
      circle(c, 98, 148, 3.5, '#ffd0d8');
      c.restore();
    }
    // central body
    poly(c, [cx, 54, cx + 30, 82, cx + 38, 122, cx + 24, 164, cx, 190, cx - 24, 164, cx - 38, 122, cx - 30, 82], armorGrad(c, cx - 38, 54, cx + 38, 190, '#fff6df', '#e8bf66', '#85561b'), '#2a1406', 3.2);
    poly(c, [cx, 68, cx + 20, 88, cx + 26, 120, cx + 16, 154, cx, 172, cx - 16, 154, cx - 26, 120, cx - 20, 88], armorGrad(c, cx - 26, 68, cx + 26, 172, '#fffaea', '#f0d79a', '#c69a4a'), '#7a4a14', 2.2);
    // crimson core (almond shape)
    c.save();
    c.translate(cx, 112);
    c.rotate(Math.PI / 4);
    rr(c, -21, -21, 42, 42, 10);
    c.fillStyle = armorGrad(c, -21, -21, 21, 21, '#3a0710', '#8a1828', '#1a050a');
    c.fill();
    c.strokeStyle = '#ffe5a8';
    c.lineWidth = 2.6;
    c.stroke();
    c.restore();
    circle(c, cx, 112, 17, rgrad(c, cx, 112, 1, 17, [
      [0, '#ffffff'],
      [0.28, '#ffd6dc'],
      [0.55, '#ff3b5c'],
      [0.85, '#98122e'],
      [1, '#36040f'],
    ]), '#20040a', 2);
    glowHex(c, cx, 112, 32, 0xff3b5c, 0.9, 'lighter');
    ellipse(c, cx, 112, 4.5, 12, '#2a0410');
    circle(c, cx - 5, 104, 3.4, 'rgba(255,255,255,0.9)');
    // crown jewel
    star(c, cx, 76, 4, 12, 4, '#fff8dc');
    glowHex(c, cx, 76, 16, 0xffd76a, 0.9, 'lighter');
    // trailing plumes
    for (const sx of [-1, 1]) {
      c.save();
      c.translate(cx, 0);
      c.scale(sx, 1);
      poly(c, [10, 168, 18, 188, 8, 206, 14, 184], '#ffd76a', '#2a1406', 2);
      poly(c, [22, 160, 30, 182, 22, 200, 28, 180], '#ff8a3c', '#2a1406', 2);
      c.restore();
    }
  });
  ensureBossDamageTextures(scene);
}

/**
 * Procedural local-damage decals shared by all nine bosses:
 *  - boss_dmg_crack : hull fracture + soot + ember seams (phase damage)
 *  - boss_dmg_scorch: persistent crater left by a destroyed turret
 *  - boss_dmg_core  : additive core-overload glow (exposed core / death)
 *  - boss_dmg_part  : wounded turret plate cracks + warning lamp
 */
function ensureBossDamageTextures(scene: Phaser.Scene): void {
  tex(scene, 'boss_dmg_crack', 160, 160, (c) => {
    const cx = 80;
    const cy = 80;
    c.fillStyle = rgrad(c, cx, cy, 4, 74, [
      [0, 'rgba(10,6,8,0.72)'],
      [0.45, 'rgba(24,10,8,0.42)'],
      [1, 'rgba(10,6,8,0)'],
    ]);
    c.beginPath();
    c.arc(cx, cy, 74, 0, TAU);
    c.fill();
    for (let b = 0; b < 6; b++) {
      const a = (b / 6) * TAU + 0.22;
      const len = 42 + (b % 3) * 14;
      c.beginPath();
      c.moveTo(cx, cy);
      let px = cx;
      let py = cy;
      for (let k = 1; k <= 5; k++) {
        const u = k / 5;
        const jitter = Math.sin(b * 7.3 + k * 3.1) * 11 * u;
        px = cx + Math.cos(a) * len * u - Math.sin(a) * jitter;
        py = cy + Math.sin(a) * len * u + Math.cos(a) * jitter;
        c.lineTo(px, py);
      }
      c.strokeStyle = 'rgba(255,138,48,0.55)';
      c.lineWidth = 3.4;
      c.stroke();
      c.strokeStyle = 'rgba(8,4,6,0.95)';
      c.lineWidth = 1.8;
      c.stroke();
      if (b % 2 === 0) {
        glowHex(c, px, py, 9, 0xff7a2a, 0.55, 'lighter');
        circle(c, px, py, 1.6, '#ffe4a8');
      }
    }
    glowHex(c, cx, cy, 26, 0xff6a2a, 0.35, 'lighter');
  });

  tex(scene, 'boss_dmg_scorch', 96, 96, (c) => {
    c.fillStyle = rgrad(c, 48, 48, 2, 44, [
      [0, 'rgba(4,3,5,0.92)'],
      [0.5, 'rgba(22,10,8,0.68)'],
      [0.82, 'rgba(160,56,20,0.28)'],
      [1, 'rgba(160,56,20,0)'],
    ]);
    c.beginPath();
    c.arc(48, 48, 44, 0, TAU);
    c.fill();
    c.strokeStyle = 'rgba(255,160,70,0.42)';
    c.lineWidth = 1.6;
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * TAU + 0.3;
      c.beginPath();
      c.moveTo(48 + Math.cos(a) * 12, 48 + Math.sin(a) * 12);
      c.lineTo(48 + Math.cos(a) * (28 + (k % 3) * 6), 48 + Math.sin(a) * (28 + (k % 3) * 6));
      c.stroke();
    }
  });

  tex(scene, 'boss_dmg_core', 120, 120, (c) => {
    glowHex(c, 60, 60, 56, 0xffd76a, 0.72, 'lighter');
    glowHex(c, 60, 60, 28, 0xffffff, 0.9, 'lighter');
    circle(c, 60, 60, 14, rgrad(c, 60, 60, 1, 14, [
      [0, 'rgba(255,255,255,1)'],
      [0.45, 'rgba(255,230,150,0.9)'],
      [1, 'rgba(255,120,40,0)'],
    ]));
    c.strokeStyle = 'rgba(255,232,170,0.55)';
    c.lineWidth = 1.6;
    for (const rad of [25, 38]) {
      c.beginPath();
      c.arc(60, 60, rad, 0, TAU);
      c.stroke();
    }
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * TAU;
      line(c, 60 + Math.cos(a) * 18, 60 + Math.sin(a) * 18, 60 + Math.cos(a) * 50, 60 + Math.sin(a) * 50, 'rgba(255,215,106,0.45)', 1.5);
    }
  });

  tex(scene, 'boss_dmg_part', 58, 58, (c) => {
    c.fillStyle = rgrad(c, 29, 29, 3, 26, [
      [0, 'rgba(14,8,8,0.62)'],
      [0.65, 'rgba(28,12,8,0.35)'],
      [1, 'rgba(28,12,8,0)'],
    ]);
    c.beginPath();
    c.arc(29, 29, 26, 0, TAU);
    c.fill();
    c.strokeStyle = 'rgba(10,4,6,0.92)';
    c.lineWidth = 2.2;
    c.beginPath();
    c.moveTo(10, 16);
    c.lineTo(25, 26);
    c.lineTo(20, 42);
    c.moveTo(46, 14);
    c.lineTo(33, 28);
    c.lineTo(44, 40);
    c.stroke();
    c.strokeStyle = 'rgba(255,148,60,0.55)';
    c.lineWidth = 1;
    c.stroke();
    glowHex(c, 29, 29, 10, 0xff5a3c, 0.58, 'lighter');
    circle(c, 29, 29, 2, '#ffe4a8');
  });

  /* ================================================================ */
  /*  V3 NEW FINAL BOSSES — six bespoke silhouettes                  */
  /* ================================================================ */

  const bossSocket = (c: Ctx, x: number, y: number, hex: number): void => {
    circle(c, x, y, 19, 'rgba(6,8,16,0.62)');
    c.strokeStyle = col(hex, 0.75);
    c.lineWidth = 2.2;
    c.beginPath();
    c.arc(x, y, 19, 0.25, 2.9);
    c.stroke();
    c.beginPath();
    c.arc(x, y, 19, 3.4, 6.0);
    c.stroke();
    glowHex(c, x, y, 12, hex, 0.4, 'lighter');
  };

  /* 10. 绯红枫城 — 八臂鬼面 · 移动天守阁 (300x240, centre 150,120) */
  tex(scene, 'boss_yakata', 300, 240, (c) => {
    const cx = 150;
    glowHex(c, cx, 120, 120, 0xff7a3c, 0.22, 'lighter');
    // eight arm cannons ending exactly at the eight muzzle anchors
    const arms: [number, number][] = [[32, 74], [16, 122], [42, 162], [80, 186], [220, 186], [258, 162], [284, 122], [268, 74]];
    for (let i = 0; i < arms.length; i++) {
      const [ax, ay] = arms[i];
      const left = ax < cx;
      const shoulderX = cx + (left ? -56 - (3 - (i % 4)) * 8 : 56 + (3 - (i % 4)) * 8);
      const shoulderY = 108 + (i % 4) * 16;
      line(c, shoulderX, shoulderY, ax, ay, 'rgba(30,10,10,0.95)', 13);
      line(c, shoulderX, shoulderY, ax, ay, '#8a2a22', 8);
      line(c, shoulderX, shoulderY, ax - (left ? -8 : 8), ay - (ay < 120 ? -6 : 6), 'rgba(255,170,100,0.5)', 2.4);
      circle(c, ax, ay, 9, '#1c0a0c', col(0xffd24a, 0.9), 2.4);
      glowHex(c, ax, ay, 12, 0xffc857, 0.8, 'lighter');
    }
    // tiered castle keep roof (三层天守)
    for (let t = 0; t < 3; t++) {
      const w = 96 - t * 24;
      const y = 62 + t * 34;
      poly(c, [cx - w, y + 16, cx - w * 0.62, y - 10, cx + w * 0.62, y - 10, cx + w, y + 16],
        lgrad(c, cx - w, y - 10, cx + w, y + 16, [[0, '#3a4a5e'], [0.5, '#1e2836'], [1, '#0c1018']]), 'rgba(6,8,14,0.95)', 2);
      line(c, cx - w + 10, y + 2, cx + w - 10, y + 2, 'rgba(255,196,120,0.55)', 2);
      rr(c, cx - w * 0.72, y + 16, w * 1.44, 20, 4);
      c.fillStyle = lgrad(c, cx - w, y + 16, cx + w, y + 36, [[0, '#d6b98a'], [0.5, '#9a6a48'], [1, '#4a2a1e']]);
      c.fill();
      c.strokeStyle = 'rgba(24,10,10,0.9)';
      c.lineWidth = 1.8;
      c.stroke();
      glowHex(c, cx, y + 26, 9, 0xffc857, 0.65, 'lighter');
    }
    // vermilion lower hall
    rr(c, cx - 70, 132, 140, 62, 10);
    c.fillStyle = lgrad(c, cx - 70, 132, cx + 70, 194, [[0, '#c94636'], [0.5, '#8a2220'], [1, '#3a0c10']]);
    c.fill();
    c.strokeStyle = 'rgba(20,6,8,0.95)';
    c.lineWidth = 2.6;
    c.stroke();
    for (let i = -2; i <= 2; i++) {
      rr(c, cx + i * 24 - 6, 146, 12, 20, 3);
      c.fillStyle = 'rgba(255,210,120,0.75)';
      c.fill();
    }
    // oni mask face (鬼面) at core
    ellipse(c, cx, 128, 46, 40, lgrad(c, cx - 46, 88, cx + 46, 168, [[0, '#f2e0c8'], [0.45, '#b07a5e'], [1, '#4a1e1e']]), 'rgba(18,6,8,0.95)', 3);
    // horns
    for (const sx of [-1, 1]) {
      poly(c, [cx + sx * 24, 96, cx + sx * 38, 72, cx + sx * 12, 90], lgrad(c, cx, 72, cx + sx * 38, 96, [[0, '#fff2d8'], [1, '#8a5a3a']]), 'rgba(20,8,8,0.95)', 2);
    }
    // glowing eyes + fanged mouth
    for (const sx of [-1, 1]) {
      poly(c, [cx + sx * 12, 116, cx + sx * 34, 110, cx + sx * 30, 124, cx + sx * 14, 126], '#ffd24a', 'rgba(40,10,8,0.9)', 1.6);
      glowHex(c, cx + sx * 22, 118, 12, 0xffc857, 0.8, 'lighter');
    }
    ellipse(c, cx, 146, 22, 10, 'rgba(20,4,6,0.95)', col(0xffd24a, 0.8), 2);
    for (let i = -2; i <= 2; i++) {
      poly(c, [cx + i * 8 - 3, 140, cx + i * 8 + 3, 140, cx + i * 8, 148], '#fff2d8');
    }
    glowHex(c, cx, 128, 30, 0xff7a3c, 0.5, 'lighter');
    bossSocket(c, 44, 114, 0xffd24a);
    bossSocket(c, 256, 114, 0xffd24a);
    bossSocket(c, 64, 174, 0xffd24a);
    bossSocket(c, 236, 174, 0xffd24a);
  });

  /* 11. 荧光深海 — 深渊利维坦 · 机械巨乌贼 (320x240, centre 160,120) */
  tex(scene, 'boss_leviathan', 320, 240, (c) => {
    const cx = 160;
    glowHex(c, cx, 110, 126, 0x2fe8c8, 0.22, 'lighter');
    // mantle (top) with vent at (160,62)
    poly(c, [cx, 18, cx + 46, 44, cx + 54, 86, cx + 34, 112, cx, 120, cx - 34, 112, cx - 54, 86, cx - 46, 44],
      lgrad(c, cx - 54, 18, cx + 54, 120, [[0, '#7fe0e8'], [0.4, '#2a6a88'], [1, '#0a1c32']]), 'rgba(4,10,20,0.95)', 3);
    for (const sx of [-1, 1]) {
      ellipse(c, cx + sx * 50, 78, 18, 30, lgrad(c, cx, 48, cx + sx * 70, 108, [[0, '#9ff0f0'], [0.5, '#2c7890'], [1, '#0a2038']]), 'rgba(4,10,20,0.95)', 2.2);
      glowHex(c, cx + sx * 50, 78, 18, 0xff3898, 0.4, 'lighter');
    }
    // head + eyes at core (160,112)
    ellipse(c, cx, 112, 40, 26, lgrad(c, cx - 40, 86, cx + 40, 138, [[0, '#bfeff0'], [0.5, '#3a8298'], [1, '#0e2a40']]), 'rgba(4,10,20,0.95)', 2.6);
    for (const sx of [-1, 1]) {
      ellipse(c, cx + sx * 26, 106, 9, 6, '#fff2c8', 'rgba(40,20,10,0.9)', 1.6);
      glowHex(c, cx + sx * 26, 106, 12, 0xff6e2a, 0.85, 'lighter');
      circle(c, cx + sx * 26, 106, 3, '#1a0a06');
    }
    glowHex(c, cx, 112, 22, 0x2fe8c8, 0.55, 'lighter');
    // four main tentacles ending at the four part/muzzle anchors
    const tips: [number, number][] = [[48, 154], [108, 192], [212, 192], [272, 154]];
    for (let i = 0; i < tips.length; i++) {
      const [tx, ty] = tips[i];
      const left = tx < cx;
      const sx0 = cx + (left ? -28 : 28) + (i === 0 || i === 3 ? (left ? -4 : 4) : 0);
      const cxm = (sx0 + tx) / 2 + (left ? -22 : 22);
      const cym = (130 + ty) / 2 + 26;
      c.strokeStyle = 'rgba(4,10,20,0.95)';
      c.lineWidth = 20;
      c.lineCap = 'round';
      c.beginPath(); c.moveTo(sx0, 130); c.quadraticCurveTo(cxm, cym, tx, ty); c.stroke();
      c.strokeStyle = '#2a7088';
      c.lineWidth = 13;
      c.beginPath(); c.moveTo(sx0, 130); c.quadraticCurveTo(cxm, cym, tx, ty); c.stroke();
      c.strokeStyle = 'rgba(120,240,240,0.5)';
      c.lineWidth = 3;
      c.beginPath(); c.moveTo(sx0, 132); c.quadraticCurveTo(cxm, cym - 4, tx, ty - 2); c.stroke();
      for (let k = 1; k <= 3; k++) {
        const u = k / 4;
        const px = (1 - u) * (1 - u) * sx0 + 2 * (1 - u) * u * cxm + u * u * tx;
        const py = (1 - u) * (1 - u) * 130 + 2 * (1 - u) * u * cym + u * u * ty;
        glowHex(c, px, py, 8, 0x3dffb0, 0.55, 'lighter');
      }
      circle(c, tx, ty, 9, '#10324a', col(0x2fe8c8, 0.9), 2.2);
    }
    // top vent nozzle (muzzle 4)
    rr(c, cx - 10, 38, 20, 28, 6);
    c.fillStyle = '#10324a';
    c.fill();
    c.strokeStyle = col(0x2fe8c8, 0.8);
    c.lineWidth = 2;
    c.stroke();
    glowHex(c, cx, 62, 11, 0xff3898, 0.75, 'lighter');
  });

  /* 12. 棱镜水晶矿洞 — 多面体棱镜母核 (280x240, centre 140,120) */
  tex(scene, 'boss_prismcore', 280, 240, (c) => {
    const cx = 140;
    glowHex(c, cx, 120, 120, 0x9a7bff, 0.26, 'lighter');
    glowHex(c, cx, 120, 70, 0x5fe8ff, 0.16, 'lighter');
    // four crystal shield prongs ending at offsets (±94,0),(0,±78)
    const prongs: [number, number][] = [[46, 120], [234, 120], [140, 42], [140, 198]];
    for (let i = 0; i < prongs.length; i++) {
      const [px, py] = prongs[i];
      const dx = px - cx;
      const dy = py - 120;
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len;
      const uy = dy / len;
      poly(c, [
        cx + ux * 28 - uy * 20, 120 + uy * 28 + ux * 20,
        px - ux * 4 - uy * 12, py - uy * 4 + ux * 12,
        px + ux * 18, py + uy * 18,
        px + ux * 4 + uy * 12, py + uy * 4 - ux * 12,
        cx + ux * 28 + uy * 20, 120 + uy * 28 - ux * 20,
      ], lgrad(c, cx, 120, px + ux * 18, py + uy * 18, [[0, '#eaf6ff'], [0.4, '#8fb0ff'], [0.75, '#5a3cc8'], [1, '#1a0e44']]), 'rgba(12,8,36,0.95)', 2.2);
      line(c, cx + ux * 34, 120 + uy * 34, px, py, 'rgba(255,255,255,0.55)', 2);
      glowHex(c, px, py, 16, i % 2 ? 0x4aff6e : 0xff2442, 0.75, 'lighter');
      bossSocket(c, px, py, i % 2 ? 0x4aff6e : 0xff2442);
    }
    // outer rotating prism shield ring
    c.save();
    c.translate(cx, 120);
    c.strokeStyle = 'rgba(180,220,255,0.6)';
    c.lineWidth = 4;
    c.beginPath();
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * TAU + 0.26;
      const x = Math.cos(a) * 70;
      const y = Math.sin(a) * 70;
      if (k === 0) c.moveTo(x, y); else c.lineTo(x, y);
    }
    c.closePath();
    c.stroke();
    c.restore();
    // inner polyhedral core
    for (let k = 0; k < 3; k++) {
      poly(c, [cx, 120 - 44 + k * 6, cx + 38 - k * 6, 120, cx, 120 + 44 - k * 6, cx - 38 + k * 6, 120],
        lgrad(c, cx - 38, 76, cx + 38, 164, [[0, `rgba(255,255,255,${0.95 - k * 0.2})`], [0.5, `rgba(160,200,255,${0.8 - k * 0.15})`], [1, `rgba(74,60,190,${0.7 - k * 0.1})`]]),
        `rgba(16,10,50,${0.8 - k * 0.1})`, 2);
    }
    line(c, cx, 76, cx, 164, 'rgba(20,12,60,0.55)', 1.8);
    line(c, cx - 38, 120, cx + 38, 120, 'rgba(20,12,60,0.55)', 1.8);
    glowHex(c, cx, 120, 30, 0xff2442, 0.6, 'lighter');
    circle(c, cx, 120, 12, rgrad(c, cx, 120, 1, 12, [[0, '#ffffff'], [0.45, '#ff6a7a'], [1, '#5a0a1a']]));
  });

  /* 13. 异星生物机械巢穴 — 寄生母体 · 多节机械蠕虫 (320x220, centre 160,110) */
  tex(scene, 'boss_parasite', 320, 220, (c) => {
    const cx = 160;
    glowHex(c, cx, 110, 120, 0x92ff47, 0.22, 'lighter');
    // S-curved segmented body from left to right
    const segs: [number, number, number][] = [[62, 94, 1], [94, 74, 0.9], [128, 88, 0.86], [160, 112, 0.92], [192, 132, 0.86], [226, 126, 0.9], [258, 94, 1]];
    // cilia / claw limbs reaching the four turret sockets at (62,94),(124,156),(196,156),(258,94)
    for (const [lx, ly] of [[62, 94], [124, 156], [196, 156], [258, 94]] as [number, number][]) {
      line(c, lx, ly - 14, lx, ly, 'rgba(8,20,12,0.95)', 14);
      line(c, lx, ly - 14, lx, ly, '#3c7a4a', 8);
      glowHex(c, lx, ly, 14, 0x92ff47, 0.6, 'lighter');
      bossSocket(c, lx, ly, 0x92ff47);
    }
    for (let i = 0; i < segs.length; i++) {
      const [sx, sy, sc] = segs[i];
      const r = 30 * sc;
      circle(c, sx, sy, r + 4, 'rgba(6,14,10,0.95)');
      circle(c, sx, sy, r, lgrad(c, sx - r, sy - r, sx + r, sy + r, [[0, '#a8e8a8'], [0.4, '#3e7a56'], [0.8, '#1a3a2e'], [1, '#08140f']]), 'rgba(6,14,10,0.9)', 2);
      // chitin plate ribs
      c.strokeStyle = 'rgba(8,22,14,0.65)';
      c.lineWidth = 2;
      c.beginPath();
      c.arc(sx, sy, r - 7, Math.PI * 0.2, Math.PI * 0.9);
      c.stroke();
      if (i % 2 === 0) {
        glowHex(c, sx, sy, r * 0.6, 0x45f7ff, 0.5, 'lighter');
        circle(c, sx, sy, r * 0.3, rgrad(c, sx, sy, 1, r * 0.3, [[0, '#ffffff'], [0.5, '#6ff0ff'], [1, '#0a3a4a']]));
      }
    }
    // head maw (right end) + tail stinger (left end)
    ellipse(c, 276, 94, 20, 16, '#12261c', col(0x92ff47, 0.85), 2.4);
    for (let k = -1; k <= 1; k++) poly(c, [272 + k * 8, 90, 278 + k * 8, 90, 275 + k * 8, 102], '#e8ffd8');
    glowHex(c, 276, 94, 18, 0x92ff47, 0.7, 'lighter');
    poly(c, [34, 112, 48, 96, 58, 108, 46, 120], lgrad(c, 34, 96, 58, 120, [[0, '#c8ffb0'], [1, '#1a4a2a']]), 'rgba(6,14,10,0.95)', 2);
    // central parasite core at (160,112)
    glowHex(c, cx, 112, 34, 0xff7ab0, 0.55, 'lighter');
    circle(c, cx, 112, 16, rgrad(c, cx, 112, 1, 16, [[0, '#fff4e8'], [0.4, '#ff8ac0'], [0.8, '#8a1a5a'], [1, '#2a0618']]), 'rgba(10,4,10,0.95)', 2);
    circle(c, cx - 5, 106, 3.5, 'rgba(255,255,255,0.85)');
  });

  /* 14. 戴森环 · 黑洞事件视界 — 奇点收割者 (300x240, centre 150,120) */
  tex(scene, 'boss_reaper', 300, 240, (c) => {
    const cx = 150;
    glowHex(c, cx, 120, 122, 0xffa040, 0.22, 'lighter');
    glowHex(c, cx, 120, 80, 0x4ff3ff, 0.2, 'lighter');
    // accretion halo behind
    c.save();
    c.translate(cx, 120);
    c.rotate(-0.22);
    for (let i = 0; i < 3; i++) {
      c.strokeStyle = `rgba(255,${190 - i * 26},${96 + i * 26},${0.55 - i * 0.12})`;
      c.lineWidth = 7 - i * 1.6;
      c.beginPath();
      c.ellipse(0, 0, 118 - i * 14, 34 - i * 5, 0, 0, TAU);
      c.stroke();
    }
    c.restore();
    // scythe-like outer wings ending at part sockets (50,112),(250,112),(86,174),(214,174)
    for (const sx of [-1, 1] as [-1 | 1, -1 | 1]) {
      poly(c, [cx + sx * 34, 78, cx + sx * 92, 62, cx + sx * 108, 112, cx + sx * 94, 126, cx + sx * 60, 100],
        lgrad(c, cx + sx * 34, 62, cx + sx * 108, 126, [[0, '#c8ecff'], [0.45, '#3a5a9a'], [1, '#0c1630']]), 'rgba(4,8,20,0.95)', 2.4);
      line(c, cx + sx * 44, 84, cx + sx * 96, 92, 'rgba(109,255,92,0.7)', 2.4);
      poly(c, [cx + sx * 18, 132, cx + sx * 64, 156, cx + sx * 64, 176, cx + sx * 24, 152],
        lgrad(c, cx + sx * 18, 132, cx + sx * 64, 176, [[0, '#a8d8f8'], [0.5, '#2e4a86'], [1, '#0a1228']]), 'rgba(4,8,20,0.95)', 2.2);
    }
    // dark singularity core + bright event ring at core (150,130)
    circle(c, cx, 128, 46, lgrad(c, cx - 46, 82, cx + 46, 174, [[0, '#2a3a6a'], [0.5, '#121a3a'], [1, '#05060f']]), 'rgba(4,6,16,0.95)', 3);
    c.strokeStyle = '#ffd28a';
    c.lineWidth = 4;
    c.beginPath();
    c.arc(cx, 128, 38, 0.4, Math.PI * 1.5);
    c.stroke();
    glowHex(c, cx, 130, 34, 0xffa040, 0.7, 'lighter');
    circle(c, cx, 130, 16, '#03040c', col(0x6dff5c, 0.95), 3);
    glowHex(c, cx, 130, 20, 0x6dff5c, 0.5, 'lighter');
    // crown blades
    for (const a of [-1.9, -1.57, -1.24]) {
      const bx = cx + Math.cos(a) * 42;
      const by = 128 + Math.sin(a) * 42;
      line(c, bx, by, cx + Math.cos(a) * 66, 128 + Math.sin(a) * 66, 'rgba(200,240,255,0.8)', 3);
      glowHex(c, cx + Math.cos(a) * 66, 128 + Math.sin(a) * 66, 8, 0x4ff3ff, 0.8, 'lighter');
    }
    bossSocket(c, 50, 112, 0x4ff3ff);
    bossSocket(c, 250, 112, 0x4ff3ff);
    bossSocket(c, 86, 174, 0x6dff5c);
    bossSocket(c, 214, 174, 0x6dff5c);
  });

  /* 15. AI 导演矩阵空间 — 具象化 AI 导演核心 THE DIRECTOR (300x240, centre 150,120) */
  tex(scene, 'boss_director', 300, 240, (c) => {
    const cx = 150;
    glowHex(c, cx, 120, 126, 0xff3bd4, 0.24, 'lighter');
    glowHex(c, cx, 120, 78, 0xffd24a, 0.18, 'lighter');
    // orbiting wireframe data rings
    c.save();
    c.translate(cx, 120);
    c.strokeStyle = 'rgba(255,59,212,0.75)';
    c.lineWidth = 3;
    c.beginPath(); c.ellipse(0, 0, 112, 36, 0.24, 0, TAU); c.stroke();
    c.strokeStyle = 'rgba(95,232,255,0.6)';
    c.lineWidth = 2;
    c.beginPath(); c.ellipse(0, 0, 88, 64, -0.5, 0, TAU); c.stroke();
    c.strokeStyle = 'rgba(255,210,74,0.55)';
    c.setLineDash([12, 9]);
    c.beginPath(); c.ellipse(0, 0, 120, 48, -0.12, 0, TAU); c.stroke();
    c.setLineDash([]);
    c.restore();
    // four "director console" pylons ending at part sockets (44,110),(256,110),(64,170),(236,170)
    for (const [px, py] of [[44, 110], [256, 110], [64, 170], [236, 170]] as [number, number][]) {
      const left = px < cx;
      poly(c, [cx + (left ? -46 : 46), 114, px, py - 14, px + (left ? -10 : 10), py + 12, cx + (left ? -30 : 30), 138],
        lgrad(c, cx, 114, px, py + 12, [[0, '#e8dcff'], [0.4, '#6a48b8'], [0.8, '#2a1450'], [1, '#0e0620']]), 'rgba(8,4,20,0.95)', 2.2);
      glowHex(c, px, py, 14, left ? 0x5fe8ff : 0xff3bd4, 0.75, 'lighter');
      bossSocket(c, px, py, 0xffd24a);
    }
    // faceted obsidian "monitor head"
    poly(c, [cx, 34, cx + 62, 70, cx + 70, 128, cx + 44, 176, cx, 194, cx - 44, 176, cx - 70, 128, cx - 62, 70],
      lgrad(c, cx - 70, 34, cx + 70, 194, [[0, '#8a7ae0'], [0.3, '#3a2478'], [0.65, '#1c0e42'], [1, '#08041a']]), 'rgba(6,2,18,0.96)', 3);
    // glowing visor band = the Director's "eye"
    rr(c, cx - 46, 96, 92, 30, 12);
    c.fillStyle = lgrad(c, cx - 46, 96, cx + 46, 126, [[0, '#ff3bd4'], [0.5, '#ffd24a'], [1, '#ff3bd4']]);
    c.fill();
    c.strokeStyle = 'rgba(10,4,24,0.95)';
    c.lineWidth = 2.6;
    c.stroke();
    for (let i = -3; i <= 3; i++) {
      c.fillStyle = 'rgba(10,4,24,0.72)';
      c.fillRect(cx + i * 12 - 2, 100, 4, 22);
    }
    glowHex(c, cx, 110, 34, 0xffd24a, 0.7, 'lighter');
    // pixel data-matrix glyphs on chin
    for (let r = 0; r < 3; r++) {
      for (let k = -3; k <= 3; k++) {
        if ((r * 5 + k * 3 + 20) % 4 === 0) continue;
        c.fillStyle = (r + k) % 2 === 0 ? 'rgba(255,59,212,0.85)' : 'rgba(95,232,255,0.8)';
        c.fillRect(cx + k * 11 - 3, 138 + r * 10, 6, 6);
      }
    }
    // antenna crown
    for (const dx of [-26, 0, 26]) {
      line(c, cx + dx, 40 + Math.abs(dx) * 0.3, cx + dx * 1.3, 16, 'rgba(255,210,74,0.85)', 3);
      glowHex(c, cx + dx * 1.3, 16, 9, 0xffd24a, 0.85, 'lighter');
      circle(c, cx + dx * 1.3, 16, 3, '#fff6d8');
    }
    // central core eye at (150,124)
    circle(c, cx, 124, 11, rgrad(c, cx, 124, 1, 11, [[0, '#ffffff'], [0.45, '#ffd24a'], [1, '#a0206a']]), 'rgba(10,4,24,0.95)', 2);
  });
}

/** Small helper used inside the Ironclad drawing. */
function rectGlow(c: Ctx, x: number, y: number, w: number, h: number, hex: number): void {
  rr(c, x - w / 2, y - h / 2, w, h, Math.min(w, h) / 2);
  c.fillStyle = '#1a0e08';
  c.fill();
  c.strokeStyle = '#050a0d';
  c.lineWidth = 2.2;
  c.stroke();
  rr(c, x - w / 2 + 3, y - h / 2 + 2, w - 6, h - 4, 3);
  c.fillStyle = col(hex, 0.9);
  c.fill();
  glowHex(c, x, y, Math.max(w, h) * 1.1, hex, 0.85, 'lighter');
}

/* ------------------------------------------------------------------ */
/*  Enemy bullet texture factory (runtime, per palette color)          */
/* ------------------------------------------------------------------ */

export function ensureBulletTexture(
  scene: Phaser.Scene,
  colorHex: string,
  heavy: boolean,
  outline: boolean,
): string {
  const clean = colorHex.replace('#', '').toLowerCase();
  const key = `eb_${clean}_${heavy ? 'h' : 'n'}${outline ? '_o' : ''}`;
  tex(scene, key, heavy ? 46 : 34, heavy ? 46 : 34, (c, w) => {
    const cx = w / 2;
    const core = heavy ? 8.5 : 5.6;
    const halo = heavy ? 21 : 15.5;
    // soft halo (kept restrained so the white core stays razor sharp)
    glowHex(c, cx, cx, halo, parseInt(clean, 16), outline ? 0.5 : 0.42, 'source-over');
    // Bright stages (arctic, sky sanctuary): thick dark contour for guaranteed readability
    if (outline) {
      circle(c, cx, cx, core + 5.6, 'rgba(6,8,22,0.97)');
      circle(c, cx, cx, core + 3.6, colorHex);
      circle(c, cx, cx, core * 0.96, '#ffffff');
    } else {
      // Dark stages: high-saturation outer ring + pure white sharp core
      circle(c, cx, cx, core + 2.6, 'rgba(6,8,22,0.42)');
      circle(c, cx, cx, core + (heavy ? 3.4 : 2.5), colorHex);
      circle(c, cx, cx, core * 0.96, '#ffffff');
    }
    // crisp pure-white core with only a hairline colored edge
    circle(c, cx, cx, core * 0.78, rgrad(c, cx, cx, 0, core * 0.78, [
      [0, '#ffffff'],
      [0.78, '#ffffff'],
      [1, 'rgba(255,255,255,0.96)'],
    ]));
    // specular highlight
    circle(c, cx - core * 0.26, cx - core * 0.26, core * 0.3, 'rgba(255,255,255,0.98)');
    if (heavy) {
      c.strokeStyle = 'rgba(255,255,255,0.55)';
      c.lineWidth = 1.4;
      c.beginPath();
      c.arc(cx, cx, core + 5.5, 0.3, 1.5);
      c.stroke();
    }
  });
  return key;
}
