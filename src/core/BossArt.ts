import Phaser from 'phaser';
import {
  type Ctx, circle, col, ellipse, glowHex, line, lgrad, poly, rgrad, rr, star, symPoly, tex,
} from './Art';

/**
 * ------------------------------------------------------------------
 *  BOSS ART ARSENAL — 独立程序化 Boss 军火库
 * ------------------------------------------------------------------
 *  Dedicated per-stage art for every act-ending Mini-Boss (中 Boss):
 *  bespoke silhouettes with layered armour, glowing energy cores,
 *  engine exhaust plumes and destructible turret pods.
 *
 *  HARD RULE: Mini-Bosses NEVER reuse the 9 final-boss textures
 *  (`boss_*`) — they neither scale nor tint-copy them. Every hull
 *  below is drawn from scratch at native Mini-Boss size (scale 1).
 *
 *  Geometry contract (must stay in sync with config/miniBosses.ts):
 *   - hull canvas: 180 x 150, center (90, 75)
 *   - turret sockets: (38, 85) and (142, 85)  -> partOffsets ±52, +10
 *   - turret texture: 46 x 46, muzzle tip (23, 37) -> muzzle = part + (0, 14)
 *   - energy core drawn per-boss -> coreOffset = [0, dy]
 *
 *  All textures are canvas-generated at runtime: zero bytes added to
 *  the PWA precache (still far below the 5 MiB budget).
 * ------------------------------------------------------------------
 */

const TAU = Math.PI * 2;

export const MINI_BOSS_HULL_KEYS = [
  'mb_drillbastion',
  'mb_totemaltar',
  'mb_railbattery',
  'mb_catamaran',
  'mb_prismhive',
  'mb_caster',
  'mb_cyberinterceptor',
  'mb_triwarp',
  'mb_goldwarden',
] as const;

export const MINI_BOSS_TURRET_KEYS = [
  'mbt_drillbastion',
  'mbt_totemaltar',
  'mbt_railbattery',
  'mbt_catamaran',
  'mbt_prismhive',
  'mbt_caster',
  'mbt_cyberinterceptor',
  'mbt_triwarp',
  'mbt_goldwarden',
] as const;

/* ------------------------------------------------------------------ */
/*  Shared mini-boss helpers (soft armour strokes, NO heavy black)     */
/* ------------------------------------------------------------------ */

/** Thin armour seam instead of a cartoon outline. */
function seam(c: Ctx, stroke: string, lw = 1.4): void {
  c.strokeStyle = stroke;
  c.lineWidth = lw;
  c.lineJoin = 'round';
  c.stroke();
}

/** Exhaust plume: layered additive glow + flame tongue at (x, y) pointing down. */
function exhaust(c: Ctx, x: number, y: number, r: number, hex: number): void {
  glowHex(c, x, y + 4, r * 1.5, hex, 0.5, 'lighter');
  glowHex(c, x, y, r, hex, 0.85, 'lighter');
  ellipse(c, x, y, r * 0.4, r * 0.62, 'rgba(255,255,255,0.8)');
}

/** Turret socket recess baked into the hull so the pod reads as mounted. */
function turretSocket(c: Ctx, x: number, y: number, ringHex: number): void {
  circle(c, x, y, 21, 'rgba(6,10,18,0.55)');
  c.strokeStyle = col(ringHex, 0.6);
  c.lineWidth = 2;
  c.beginPath();
  c.arc(x, y, 21, 0.2, 2.9);
  c.stroke();
  c.beginPath();
  c.arc(x, y, 21, 3.4, 6.0);
  c.stroke();
  glowHex(c, x, y + 8, 10, ringHex, 0.35, 'lighter');
}

/** Energy core: dark well + white-hot nucleus + additive halo. */
function energyCore(c: Ctx, x: number, y: number, r: number, hex: number, hex2?: number): void {
  glowHex(c, x, y, r * 2.4, hex, 0.55, 'lighter');
  circle(c, x, y, r + 4, 'rgba(8,12,22,0.9)');
  circle(c, x, y, r, rgrad(c, x, y, 1, r, [
    [0, '#ffffff'],
    [0.34, col(hex2 ?? hex, 0.95)],
    [1, col(hex, 0.25)],
  ]));
  glowHex(c, x, y, r * 1.35, hex2 ?? hex, 0.85, 'lighter');
  ellipse(c, x - r * 0.28, y - r * 0.3, r * 0.22, r * 0.34, 'rgba(255,255,255,0.85)');
}

/* ------------------------------------------------------------------ */
/*  1. 荒漠 — 双钻沙地挖掘堡垒 (Twin-drill Excavation Bastion)          */
/* ------------------------------------------------------------------ */

function drawDrillBastion(c: Ctx): void {
  const cx = 90;
  glowHex(c, cx, 84, 70, 0xffb347, 0.24, 'lighter');
  // treads
  for (const x0 of [16, 118]) {
    rr(c, x0, 98, 46, 22, 10);
    c.fillStyle = lgrad(c, 0, 98, 0, 120, [[0, '#6d5a3d'], [0.5, '#3a2e1e'], [1, '#1c150d']]);
    c.fill();
    seam(c, 'rgba(24,16,8,0.9)', 1.6);
    for (let i = 0; i < 3; i++) {
      circle(c, x0 + 9 + i * 14, 109, 5, '#241b10', 'rgba(120,96,60,0.5)', 1.2);
      circle(c, x0 + 9 + i * 14, 109, 1.8, '#8a6f45');
    }
  }
  // main bunker hull
  symPoly(c, cx, [cx, 44, cx + 66, 60, cx + 70, 92, cx + 42, 106, cx, 108, cx - 42, 106, cx - 70, 92, cx - 66, 60],
    lgrad(c, 20, 44, 160, 108, [[0, '#e8c07a'], [0.42, '#a5763f'], [1, '#4a3218']]),
    'rgba(30,20,10,0.85)', 1.8);
  // upper armour deck (layered plate)
  symPoly(c, cx, [cx, 56, cx + 40, 68, cx + 44, 90, cx + 18, 98, cx, 100, cx - 18, 98, cx - 44, 90, cx - 40, 68],
    lgrad(c, cx - 44, 56, cx + 44, 100, [[0, '#f6dfa8'], [0.5, '#b98d51'], [1, '#5c3f1e']]),
    'rgba(38,26,12,0.7)', 1.4);
  // hazard chevrons
  c.fillStyle = 'rgba(255,200,87,0.85)';
  for (const sx of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const bx = cx + sx * (34 + i * 10);
      poly(c, [bx, 84, bx + sx * 7, 90, bx + sx * 3, 90, bx - sx * 2, 86], 'rgba(255,200,87,0.8)');
    }
  }
  // twin drill bits (angled downward, segmented rings)
  for (const sx of [-1, 1]) {
    c.save();
    c.translate(cx, 0);
    c.scale(sx, 1);
    c.save();
    c.translate(26, 78);
    c.rotate(0.34);
    poly(c, [0, -18, 12, 4, 6, 34, 0, 44, -6, 34, -12, 4],
      lgrad(c, -12, -10, 12, 44, [[0, '#d9d3c4'], [0.45, '#8a8272'], [1, '#3c3628']]),
      'rgba(26,22,14,0.85)', 1.6);
    for (let i = 0; i < 4; i++) {
      const y = -8 + i * 12;
      const w = 11 - i * 1.6;
      line(c, -w, y, w, y, 'rgba(255,214,140,0.75)', 1.6);
    }
    glowHex(c, 0, 46, 9, 0x4ff3ff, 0.85, 'lighter');
    c.restore();
    c.restore();
  }
  // sensor mast
  line(c, cx, 44, cx, 30, '#d9b264', 3);
  circle(c, cx, 27, 4, '#ffd27a', 'rgba(60,40,14,0.9)', 1.4);
  glowHex(c, cx, 27, 8, 0xffc857, 0.8, 'lighter');
  turretSocket(c, 38, 85, 0x4ff3ff);
  turretSocket(c, 142, 85, 0x4ff3ff);
  energyCore(c, cx, 70, 9, 0x4ff3ff, 0x9df2ff);
  exhaust(c, cx, 122, 8, 0xffb347);
}

/* ------------------------------------------------------------------ */
/*  2. 雨林 — 藤甲悬浮祭坛塔 (Vine-armoured Floating Altar Tower)       */
/* ------------------------------------------------------------------ */

function drawTotemAltar(c: Ctx): void {
  const cx = 90;
  glowHex(c, cx, 78, 66, 0x5cffb0, 0.22, 'lighter');
  // wing fins
  for (const sx of [-1, 1]) {
    c.save();
    c.translate(cx, 0);
    c.scale(sx, 1);
    poly(c, [24, 52, 64, 34, 78, 52, 60, 66, 34, 74],
      lgrad(c, 24, 34, 78, 74, [[0, '#8fae86'], [0.5, '#4e6b52'], [1, '#1e2f28']]),
      'rgba(16,26,20,0.85)', 1.5);
    poly(c, [30, 60, 58, 50, 66, 62, 44, 70], 'rgba(92,255,176,0.4)');
    c.restore();
  }
  // stone altar stack (3 tiers)
  rr(c, cx - 40, 34, 80, 22, 9);
  c.fillStyle = lgrad(c, cx - 40, 34, cx + 40, 56, [[0, '#c2cdb8'], [0.45, '#6e7f6d'], [1, '#2c3a32']]);
  c.fill();
  seam(c, 'rgba(18,28,22,0.9)', 1.7);
  rr(c, cx - 30, 56, 60, 30, 8);
  c.fillStyle = lgrad(c, cx - 30, 56, cx + 30, 86, [[0, '#b2bfa8'], [0.45, '#5d6f5c'], [1, '#22302a']]);
  c.fill();
  seam(c, 'rgba(18,28,22,0.9)', 1.7);
  rr(c, cx - 22, 86, 44, 26, 8);
  c.fillStyle = lgrad(c, cx - 22, 86, cx + 22, 112, [[0, '#9dab95'], [0.45, '#4c5e50'], [1, '#1a2721']]);
  c.fill();
  seam(c, 'rgba(18,28,22,0.9)', 1.7);
  // vine armour wraps
  c.strokeStyle = 'rgba(92,255,176,0.7)';
  c.lineWidth = 2.2;
  for (const [x0, x1, y] of [[cx - 38, cx + 38, 45], [cx - 28, cx + 28, 70], [cx - 20, cx + 20, 96]]) {
    c.beginPath();
    c.moveTo(x0, y);
    c.quadraticCurveTo((x0 + x1) / 2, y + 7, x1, y);
    c.stroke();
  }
  // carved totem face
  for (const sx of [-1, 1]) {
    ellipse(c, cx + sx * 12, 68, 5, 3.4, 'rgba(10,18,14,0.9)', 'rgba(92,255,176,0.75)', 1.3);
    glowHex(c, cx + sx * 12, 68, 7, 0x5cffb0, 0.7, 'lighter');
  }
  line(c, cx - 10, 78, cx + 10, 78, 'rgba(40,56,44,0.9)', 2);
  for (let i = 0; i < 3; i++) line(c, cx - 6 + i * 6, 76, cx - 6 + i * 6, 80, 'rgba(20,30,24,0.9)', 1.4);
  // levitation runes
  for (const sx of [-1, 1]) {
    for (let i = 0; i < 2; i++) {
      const ry = 118 + i * 9;
      glowHex(c, cx + sx * (16 + i * 8), ry, 6, 0x5cffb0, 0.75, 'lighter');
      circle(c, cx + sx * (16 + i * 8), ry, 1.8, '#eafff4');
    }
  }
  turretSocket(c, 38, 85, 0x5cffb0);
  turretSocket(c, 142, 85, 0x5cffb0);
  energyCore(c, cx, 64, 8, 0x5cffb0, 0xbaffd9);
  exhaust(c, cx, 116, 7, 0x5cffb0);
}

/* ------------------------------------------------------------------ */
/*  3. 军事基地 — 轨道装甲导弹列炮台 (Rail-armoured Missile Battery)    */
/* ------------------------------------------------------------------ */

function drawRailBattery(c: Ctx): void {
  const cx = 90;
  glowHex(c, cx, 80, 68, 0xff9a3c, 0.22, 'lighter');
  // rail bed
  rr(c, 14, 78, 152, 20, 7);
  c.fillStyle = lgrad(c, 0, 78, 0, 98, [[0, '#93a2ab'], [0.45, '#4e5f68'], [1, '#1c262c']]);
  c.fill();
  seam(c, 'rgba(14,20,24,0.9)', 1.7);
  for (let i = 0; i < 7; i++) line(c, 24 + i * 20, 82, 24 + i * 20, 94, 'rgba(20,28,34,0.8)', 2);
  // armoured prow
  poly(c, [cx, 104, cx - 34, 96, cx - 40, 78, cx - 14, 74, cx + 14, 74, cx + 40, 78, cx + 34, 96],
    lgrad(c, 50, 74, 130, 104, [[0, '#b8c4cb'], [0.45, '#5d707a'], [1, '#232f36']]),
    'rgba(16,22,26,0.9)', 1.7);
  // elevated launch rack: 2 rows of cells
  rr(c, 40, 34, 100, 34, 6);
  c.fillStyle = lgrad(c, 40, 34, 140, 68, [[0, '#a9b49c'], [0.45, '#59674f'], [1, '#1f261d']]);
  c.fill();
  seam(c, 'rgba(14,20,16,0.9)', 1.6);
  for (const y of [40, 54]) {
    for (let i = 0; i < 4; i++) {
      const mx = 52 + i * 25;
      rr(c, mx - 7, y, 14, 10, 3);
      c.fillStyle = '#c9d0b4';
      c.fill();
      seam(c, 'rgba(20,26,20,0.85)', 1.3);
      circle(c, mx, y + 12, 2.4, '#ff8a5c');
      glowHex(c, mx, y + 13, 5, 0xff7a3c, 0.8, 'lighter');
    }
  }
  // radar dish
  c.save();
  c.translate(cx - 56, 52);
  ellipse(c, 0, 0, 12, 8, lgrad(c, -12, -8, 12, 8, [[0, '#d5dde2'], [1, '#5b6c76']]), 'rgba(18,26,32,0.9)', 1.4);
  line(c, 0, 0, 0, 12, '#8fa2ad', 3);
  c.restore();
  glowHex(c, cx - 56, 50, 7, 0xffc857, 0.6, 'lighter');
  // vent glows on prow
  for (const sx of [-1, 1]) {
    rr(c, cx + sx * 22 - 4, 84, 8, 12, 3);
    c.fillStyle = 'rgba(255,154,60,0.85)';
    c.fill();
  }
  turretSocket(c, 38, 85, 0xffb347);
  turretSocket(c, 142, 85, 0xffb347);
  energyCore(c, cx, 62, 8, 0xffb347, 0xffe2a8);
  exhaust(c, cx, 112, 8, 0xff9a3c);
}

/* ------------------------------------------------------------------ */
/*  4. 雷暴海峡 — 双体电磁驱逐堡 (Twin-hull Electromagnetic Bastion)    */
/* ------------------------------------------------------------------ */

function drawCatamaran(c: Ctx): void {
  const cx = 90;
  glowHex(c, cx, 80, 72, 0x6fe0ff, 0.24, 'lighter');
  // bow wakes
  for (const sx of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      c.fillStyle = `rgba(180,232,255,${0.16 - i * 0.045})`;
      c.beginPath();
      c.ellipse(cx + sx * 34, 44 + i * 8, 20 + i * 5, 5, 0, 0, TAU);
      c.fill();
    }
  }
  // twin hulls
  for (const sx of [-1, 1]) {
    c.save();
    c.translate(cx, 0);
    c.scale(sx, 1);
    poly(c, [30, 108, 20, 84, 16, 56, 26, 40, 52, 40, 60, 58, 56, 88],
      lgrad(c, 16, 40, 60, 108, [[0, '#8fb2cc'], [0.45, '#3f617f'], [1, '#152a3f']]),
      'rgba(10,20,32,0.9)', 1.7);
    // deck stripes
    line(c, 28, 52, 48, 52, 'rgba(180,224,255,0.6)', 1.6);
    line(c, 26, 64, 50, 64, 'rgba(255,215,106,0.55)', 1.4);
    // hull windows
    for (let i = 0; i < 3; i++) circle(c, 30 + i * 8, 78, 2, '#8ff2ff', 'rgba(10,26,42,0.9)', 1);
    c.restore();
  }
  // electromagnetic bridge (coils)
  rr(c, cx - 26, 44, 52, 16, 6);
  c.fillStyle = lgrad(c, cx - 26, 44, cx + 26, 60, [[0, '#c4d6e2'], [0.45, '#5f7e96'], [1, '#22394e']]);
  c.fill();
  seam(c, 'rgba(10,20,32,0.9)', 1.6);
  // coil rings between hulls
  c.strokeStyle = 'rgba(111,224,255,0.85)';
  c.lineWidth = 2.4;
  c.shadowColor = '#6fe0ff';
  c.shadowBlur = 7;
  for (let i = 0; i < 3; i++) {
    c.beginPath();
    c.ellipse(cx, 76, 20, 8 + i * 4, 0, 0.35, Math.PI - 0.35);
    c.stroke();
  }
  c.shadowBlur = 0;
  // lightning motes
  for (const [lx, ly] of [[70, 64], [110, 66], [84, 92], [100, 92]]) {
    line(c, lx, ly, lx + 5, ly + 6, 'rgba(190,244,255,0.9)', 1.6);
    line(c, lx + 5, ly + 6, lx - 1, ly + 12, 'rgba(190,244,255,0.6)', 1.3);
  }
  // mast
  line(c, cx, 44, cx, 28, '#b9d4e6', 3);
  circle(c, cx, 25, 3.6, '#ffb0a8', 'rgba(40,20,26,0.9)', 1.3);
  glowHex(c, cx, 25, 7, 0xff5a6e, 0.75, 'lighter');
  turretSocket(c, 38, 85, 0x6fe0ff);
  turretSocket(c, 142, 85, 0x6fe0ff);
  energyCore(c, cx, 66, 8, 0x6fe0ff, 0xc2f4ff);
  exhaust(c, cx, 116, 7, 0x4fd8ff);
}

/* ------------------------------------------------------------------ */
/*  5. 极地冰原 — 极光棱镜无人机母巢 (Aurora Prism Drone Hive)          */
/* ------------------------------------------------------------------ */

function drawPrismHive(c: Ctx): void {
  const cx = 90;
  // aurora ribbons behind
  for (let i = 0; i < 3; i++) {
    c.strokeStyle = `rgba(${120 + i * 30},255,${230 - i * 40},${0.3 - i * 0.07})`;
    c.lineWidth = 5 - i;
    c.beginPath();
    c.moveTo(14, 52 + i * 12);
    c.quadraticCurveTo(cx, 22 + i * 10, 166, 48 + i * 13);
    c.stroke();
  }
  glowHex(c, cx, 82, 68, 0x9fe8ff, 0.26, 'lighter');
  // hive shell: faceted hexagon
  symPoly(c, cx, [cx, 30, cx + 44, 52, cx + 50, 88, cx + 28, 114, cx, 120, cx - 28, 114, cx - 50, 88, cx - 44, 52],
    lgrad(c, 40, 30, 140, 120, [[0, '#eafcff'], [0.4, '#8ec8e8'], [1, '#2c5a80']]),
    'rgba(14,30,46,0.9)', 1.8);
  // inner facet plates
  symPoly(c, cx, [cx, 44, cx + 30, 62, cx + 34, 88, cx + 16, 106, cx, 110, cx - 16, 106, cx - 34, 88, cx - 30, 62],
    lgrad(c, cx - 34, 44, cx + 34, 110, [[0, '#d5f4ff'], [0.45, '#6aa8cc'], [1, '#1d3f5e']]),
    'rgba(18,36,54,0.8)', 1.4);
  // hex drone cells
  for (const [hx, hy] of [[58, 58], [122, 58], [64, 96], [116, 96]]) {
    poly(c, [hx, hy - 9, hx + 8, hy - 4.5, hx + 8, hy + 4.5, hx, hy + 9, hx - 8, hy + 4.5, hx - 8, hy - 4.5],
      'rgba(20,44,66,0.9)', 'rgba(159,232,255,0.8)', 1.3);
    glowHex(c, hx, hy, 5, 0x9fe8ff, 0.75, 'lighter');
    circle(c, hx, hy, 1.8, '#eafcff');
  }
  // prism spikes
  for (const sx of [-1, 1]) {
    poly(c, [cx + sx * 48, 66, cx + sx * 66, 56, cx + sx * 58, 84], lgrad(c, 40, 56, 70, 84, [[0, '#f2feff'], [1, '#5488ac']]), 'rgba(14,30,46,0.85)', 1.4);
  }
  // frost cracks
  c.strokeStyle = 'rgba(235,252,255,0.7)';
  c.lineWidth = 1.5;
  line(c, 70, 44, 84, 58, 'rgba(235,252,255,0.6)', 1.5);
  line(c, 110, 44, 96, 58, 'rgba(235,252,255,0.6)', 1.5);
  turretSocket(c, 38, 85, 0x9fe8ff);
  turretSocket(c, 142, 85, 0x9fe8ff);
  energyCore(c, cx, 80, 10, 0x9fe8ff, 0xdffaff);
  exhaust(c, cx, 126, 7, 0x8fe0ff);
}

/* ------------------------------------------------------------------ */
/*  6. 熔岩工厂 — 钢水双臂铸造机 (Molten Twin-arm Caster)               */
/* ------------------------------------------------------------------ */

function drawCaster(c: Ctx): void {
  const cx = 90;
  glowHex(c, cx, 86, 72, 0xff7a2a, 0.3, 'lighter');
  // twin piston arms with ladles
  for (const sx of [-1, 1]) {
    c.save();
    c.translate(cx, 0);
    c.scale(sx, 1);
    // upper arm
    rr(c, 34, 42, 34, 12, 6);
    c.fillStyle = lgrad(c, 34, 42, 68, 54, [[0, '#8f8a95'], [0.5, '#4c4854'], [1, '#1e1c24']]);
    c.fill();
    seam(c, 'rgba(12,10,16,0.9)', 1.5);
    // elbow + forearm
    circle(c, 70, 48, 8, '#5c5766', 'rgba(12,10,16,0.9)', 1.5);
    rr(c, 62, 56, 12, 30, 5);
    c.fillStyle = lgrad(c, 62, 56, 74, 86, [[0, '#847f8c'], [0.5, '#443f50'], [1, '#171520']]);
    c.fill();
    seam(c, 'rgba(12,10,16,0.9)', 1.5);
    // ladle with molten steel
    poly(c, [52, 86, 84, 86, 78, 102, 58, 102],
      lgrad(c, 52, 86, 84, 102, [[0, '#9a939f'], [0.6, '#3c3844'], [1, '#15121a']]),
      'rgba(12,10,16,0.9)', 1.5);
    ellipse(c, 68, 88, 13, 4, rgrad(c, 68, 88, 1, 13, [[0, '#fff6c8'], [0.4, '#ffb347'], [1, '#c22c10']]));
    glowHex(c, 68, 88, 14, 0xff8a3c, 0.9, 'lighter');
    // glow veins on arm
    line(c, 36, 48, 64, 48, 'rgba(255,138,60,0.7)', 1.6);
    c.restore();
  }
  // central crucible body
  poly(c, [cx, 42, cx + 30, 58, cx + 36, 92, cx + 18, 116, cx, 122, cx - 18, 116, cx - 36, 92, cx - 30, 58],
    lgrad(c, cx - 36, 42, cx + 36, 122, [[0, '#7d7883'], [0.4, '#39343f'], [1, '#131118']]),
    'rgba(10,8,14,0.9)', 1.8);
  // molten seam down the body
  c.strokeStyle = 'rgba(255,122,42,0.9)';
  c.lineWidth = 2.6;
  c.shadowColor = '#ff5a1f';
  c.shadowBlur = 6;
  c.beginPath();
  c.moveTo(cx, 50);
  c.lineTo(cx, 114);
  c.stroke();
  c.shadowBlur = 0;
  // pour spout
  poly(c, [cx - 12, 118, cx + 12, 118, cx + 7, 134, cx - 7, 134], '#4a4550', 'rgba(10,8,14,0.9)', 1.5);
  glowHex(c, cx, 136, 12, 0xff8a3c, 0.95, 'lighter');
  // heat vents
  for (const y of [66, 88]) {
    for (const sx of [-1, 1]) {
      rr(c, cx + sx * 26 - 3, y, 6, 10, 2.5);
      c.fillStyle = 'rgba(255,160,70,0.9)';
      c.fill();
    }
  }
  turretSocket(c, 38, 85, 0xff8a3c);
  turretSocket(c, 142, 85, 0xff8a3c);
  energyCore(c, cx, 76, 9, 0xff7a2a, 0xffd27a);
  exhaust(c, cx, 138, 8, 0xff5a1f);
}

/* ------------------------------------------------------------------ */
/*  7. 霓虹都市 — 赛博霓虹重装截击艇 (Cyber Heavy Interceptor)          */
/* ------------------------------------------------------------------ */

function drawCyberInterceptor(c: Ctx): void {
  const cx = 90;
  glowHex(c, cx, 76, 64, 0xc4b5fd, 0.26, 'lighter');
  glowHex(c, cx, 76, 44, 0xff4fd8, 0.16, 'lighter');
  // forward-swept wings
  for (const sx of [-1, 1]) {
    c.save();
    c.translate(cx, 0);
    c.scale(sx, 1);
    poly(c, [26, 58, 66, 34, 86, 44, 62, 66, 30, 82],
      lgrad(c, 26, 34, 86, 82, [[0, '#9d92e0'], [0.45, '#4a3f8e'], [1, '#171233']]),
      'rgba(10,8,22,0.9)', 1.6);
    // neon trim
    line(c, 32, 60, 78, 44, '#5ff0ff', 2);
    line(c, 34, 70, 70, 58, 'rgba(255,79,216,0.8)', 1.6);
    glowHex(c, 80, 44, 6, 0x5ff0ff, 0.8, 'lighter');
    // gun pod
    rr(c, 44, 84, 14, 22, 4);
    c.fillStyle = lgrad(c, 44, 84, 58, 106, [[0, '#c0b8f0'], [0.5, '#564a9e'], [1, '#161233']]);
    c.fill();
    seam(c, 'rgba(10,8,22,0.9)', 1.4);
    glowHex(c, 51, 108, 6, 0xff4fd8, 0.8, 'lighter');
    c.restore();
  }
  // fuselage
  poly(c, [cx, 26, cx + 16, 48, cx + 20, 78, cx + 12, 108, cx, 118, cx - 12, 108, cx - 20, 78, cx - 16, 48],
    lgrad(c, cx - 20, 26, cx + 20, 118, [[0, '#e6e0ff'], [0.4, '#7f72c8'], [1, '#221a4a']]),
    'rgba(10,8,22,0.9)', 1.8);
  // cockpit visor
  poly(c, [cx, 34, cx + 8, 52, cx, 62, cx - 8, 52],
    lgrad(c, cx - 8, 34, cx + 8, 62, [[0, '#f2fbff'], [0.5, '#54d8ff'], [1, '#123a7a']]),
    'rgba(8,10,24,0.9)', 1.3);
  // cyber circuit seams
  c.strokeStyle = 'rgba(95,240,255,0.75)';
  c.lineWidth = 1.5;
  c.beginPath();
  c.moveTo(cx - 14, 70);
  c.lineTo(cx - 4, 70);
  c.lineTo(cx - 4, 84);
  c.stroke();
  c.beginPath();
  c.moveTo(cx + 14, 70);
  c.lineTo(cx + 4, 70);
  c.lineTo(cx + 4, 84);
  c.stroke();
  // twin thrusters
  for (const sx of [-1, 1]) {
    rr(c, cx + sx * 10 - 5, 108, 10, 16, 4);
    c.fillStyle = '#1a1533';
    c.fill();
    seam(c, 'rgba(8,6,20,0.9)', 1.3);
    glowHex(c, cx + sx * 10, 126, 8, 0x5ff0ff, 0.9, 'lighter');
    circle(c, cx + sx * 10, 124, 2.4, '#e8feff');
  }
  turretSocket(c, 38, 85, 0xc4b5fd);
  turretSocket(c, 142, 85, 0xc4b5fd);
  energyCore(c, cx, 80, 8, 0xff4fd8, 0xffb8ec);
  exhaust(c, cx, 128, 6, 0x5ff0ff);
}

/* ------------------------------------------------------------------ */
/*  8. 深空轨道 — 折跃三翼空间拦截者 (Warp Tri-wing Interceptor)        */
/* ------------------------------------------------------------------ */

function drawTriWarp(c: Ctx): void {
  const cx = 90;
  // warp rings behind
  c.strokeStyle = 'rgba(156,140,255,0.65)';
  c.lineWidth = 2.4;
  c.beginPath();
  c.ellipse(cx, 80, 62, 30, 0, 0, TAU);
  c.stroke();
  c.strokeStyle = 'rgba(92,255,157,0.5)';
  c.lineWidth = 1.6;
  c.setLineDash([9, 7]);
  c.beginPath();
  c.ellipse(cx, 80, 72, 38, 0, 0, TAU);
  c.stroke();
  c.setLineDash([]);
  glowHex(c, cx, 80, 62, 0x5cff9d, 0.24, 'lighter');
  glowHex(c, cx, 80, 40, 0x9d5cff, 0.2, 'lighter');
  // three warp blades
  for (const a of [0, 1, 2]) {
    const ang = (-90 + a * 120) * (Math.PI / 180);
    const sx = Math.cos(ang);
    const sy = Math.sin(ang);
    const tipX = cx + sx * 62;
    const tipY = 80 + sy * 62;
    const b1x = cx + Math.cos(ang + 0.5) * 34;
    const b1y = 80 + Math.sin(ang + 0.5) * 34;
    const b2x = cx + Math.cos(ang - 0.5) * 34;
    const b2y = 80 + Math.sin(ang - 0.5) * 34;
    poly(c, [b1x, b1y, tipX, tipY, b2x, b2y, cx + sx * 10, 80 + sy * 10],
      lgrad(c, cx, 80, tipX, tipY, [[0, '#9c8cff'], [0.5, '#3f7f68'], [1, '#0e2a2a']]),
      'rgba(8,14,20,0.9)', 1.6);
    line(c, cx + sx * 14, 80 + sy * 14, cx + sx * 46, 80 + sy * 46, 'rgba(92,255,157,0.7)', 1.8);
    if (a === 2) {
      // bottom blade doubles as engine
      glowHex(c, tipX, tipY, 9, 0x5cff9d, 0.85, 'lighter');
    }
  }
  // central hull
  poly(c, [cx, 52, cx + 18, 72, cx + 14, 96, cx, 106, cx - 14, 96, cx - 18, 72],
    lgrad(c, cx - 18, 52, cx + 18, 106, [[0, '#c8c2ff'], [0.45, '#544a9e'], [1, '#141033']]),
    'rgba(8,8,20,0.9)', 1.7);
  // warp charge vanes
  for (const sx of [-1, 1]) {
    poly(c, [cx + sx * 12, 66, cx + sx * 26, 74, cx + sx * 12, 82], 'rgba(92,255,157,0.55)');
  }
  turretSocket(c, 38, 85, 0x5cff9d);
  turretSocket(c, 142, 85, 0x5cff9d);
  energyCore(c, cx, 80, 9, 0x5cff9d, 0xc8ffdd);
  exhaust(c, cx, 138, 7, 0x5cff9d);
}

/* ------------------------------------------------------------------ */
/*  9. 隐藏浮空圣殿 — 黄金六棱卫士 (Golden Hexagonal Warden)            */
/* ------------------------------------------------------------------ */

function drawGoldWarden(c: Ctx): void {
  const cx = 90;
  glowHex(c, cx, 80, 70, 0xffd76a, 0.3, 'lighter');
  glowHex(c, cx, 80, 46, 0xff3b5c, 0.16, 'lighter');
  // halo ring
  c.save();
  c.strokeStyle = '#ffe9a8';
  c.lineWidth = 5;
  c.shadowColor = '#ffd76a';
  c.shadowBlur = 12;
  c.beginPath();
  c.ellipse(cx, 30, 44, 10, 0, 0, TAU);
  c.stroke();
  c.restore();
  // six wing blades around a hex prism
  for (let i = 0; i < 6; i++) {
    const ang = (-90 + i * 60) * (Math.PI / 180);
    if (i === 0 || i === 3) continue; // keep top/bottom clean
    const sx = Math.cos(ang);
    const sy = Math.sin(ang);
    const tipX = cx + sx * 58;
    const tipY = 80 + sy * 58;
    poly(c,
      [cx + sx * 20, 80 + sy * 14, tipX, tipY, cx + sx * 18, 80 + sy * 26],
      lgrad(c, cx, 80, tipX, tipY, [[0, '#fff2c4'], [0.5, '#dca53c'], [1, '#7a5212']]),
      'rgba(60,38,10,0.85)', 1.4);
    glowHex(c, tipX * 0.86 + cx * 0.14, (tipY * 0.86 + 80 * 0.14), 5, 0xff3b5c, 0.7, 'lighter');
  }
  // hexagonal prism body
  poly(c, [cx, 40, cx + 34, 60, cx + 34, 100, cx, 120, cx - 34, 100, cx - 34, 60],
    lgrad(c, cx - 34, 40, cx + 34, 120, [[0, '#fff6df'], [0.42, '#e0b45c'], [1, '#8a5f1e']]),
    'rgba(64,40,12,0.9)', 1.8);
  poly(c, [cx, 52, cx + 22, 66, cx + 22, 94, cx, 108, cx - 22, 94, cx - 22, 66],
    lgrad(c, cx - 22, 52, cx + 22, 108, [[0, '#fffaea'], [0.5, '#c69a4a'], [1, '#6a4714']]),
    'rgba(64,40,12,0.7)', 1.3);
  // facet seams
  line(c, cx, 52, cx, 108, 'rgba(120,84,26,0.6)', 1.4);
  line(c, cx - 22, 66, cx + 22, 94, 'rgba(120,84,26,0.45)', 1.2);
  line(c, cx + 22, 66, cx - 22, 94, 'rgba(120,84,26,0.45)', 1.2);
  turretSocket(c, 38, 85, 0xffd76a);
  turretSocket(c, 142, 85, 0xffd76a);
  energyCore(c, cx, 80, 9, 0xff3b5c, 0xffd6dc);
  exhaust(c, cx, 128, 6, 0xffd76a);
}

/* ------------------------------------------------------------------ */
/*  Destructible turret pods (46x46, muzzle tip at (23, 37))           */
/* ------------------------------------------------------------------ */

interface TurretStyle {
  body: [string, string, string];
  barrel: [string, string];
  accent: number;
}

const TURRET_STYLES: Record<string, TurretStyle> = {
  mbt_drillbastion: { body: ['#e2b86c', '#8e5c2c', '#4a2c17'], barrel: ['#c9a86a', '#5c4023'], accent: 0x4ff3ff },
  mbt_totemaltar: { body: ['#a8b894', '#54655a', '#22302a'], barrel: ['#8ba07f', '#33443a'], accent: 0x5cffb0 },
  mbt_railbattery: { body: ['#aab4a0', '#5a6656', '#232b20'], barrel: ['#96a28c', '#3a4436'], accent: 0xffb347 },
  mbt_catamaran: { body: ['#9db6ca', '#44607c', '#16293c'], barrel: ['#7f9cb4', '#22394e'], accent: 0x6fe0ff },
  mbt_prismhive: { body: ['#cfeaf8', '#5488ac', '#1d3f5e'], barrel: ['#a8d4ea', '#2c5a80'], accent: 0x9fe8ff },
  mbt_caster: { body: ['#847f8c', '#3c3844', '#131118'], barrel: ['#6e6876', '#211e28'], accent: 0xff8a3c },
  mbt_cyberinterceptor: { body: ['#b0a8e8', '#4a3f8e', '#171233'], barrel: ['#8a80cc', '#221a4a'], accent: 0x5ff0ff },
  mbt_triwarp: { body: ['#9c8cff', '#3f347e', '#100c28'], barrel: ['#7c72cc', '#181238'], accent: 0x5cff9d },
  mbt_goldwarden: { body: ['#ffe9a8', '#d69a3a', '#7a4a14'], barrel: ['#f2cf7e', '#8a5f1e'], accent: 0xffd76a },
};

function drawTurret(key: string): (c: Ctx) => void {
  const st = TURRET_STYLES[key];
  return (c: Ctx) => {
    const [b0, b1, b2] = st.body;
    const [g0, g1] = st.barrel;
    glowHex(c, 23, 26, 20, st.accent, 0.24, 'lighter');
    // barrel pointing DOWN, muzzle tip at (23, 37)
    rr(c, 18.5, 20, 9, 18, 3);
    c.fillStyle = lgrad(c, 18.5, 20, 27.5, 38, [[0, g0], [1, g1]]);
    c.fill();
    seam(c, 'rgba(10,10,16,0.85)', 1.4);
    rr(c, 21, 30, 4, 8, 1.5);
    c.fillStyle = 'rgba(255,255,255,0.85)';
    c.fill();
    // pod body
    circle(c, 23, 22, 15, lgrad(c, 8, 7, 38, 37, [[0, b0], [0.45, b1], [1, b2]]), 'rgba(10,10,16,0.85)', 1.6);
    // armour plate layer
    circle(c, 23, 22, 10, lgrad(c, 13, 12, 33, 32, [[0, 'rgba(255,255,255,0.5)'], [1, 'rgba(0,0,0,0.25)']]));
    c.strokeStyle = col(st.accent, 0.55);
    c.lineWidth = 1.6;
    c.beginPath();
    c.arc(23, 22, 11, 0.4, 2.7);
    c.stroke();
    // energy lens
    circle(c, 23, 22, 4.6, rgrad(c, 23, 22, 1, 4.6, [
      [0, '#ffffff'],
      [0.4, col(st.accent, 0.95)],
      [1, col(st.accent, 0.2)],
    ]));
    glowHex(c, 23, 37, 6, st.accent, 0.9, 'lighter');
    circle(c, 23, 36, 1.8, '#ffffff');
  };
}

/* ------------------------------------------------------------------ */
/*  New weapon bullet textures (5 distinct dodge experiences)          */
/* ------------------------------------------------------------------ */

/** 子母分裂弹 — big segmented shell (splits at screen mid). */
function drawClusterShell(c: Ctx): void {
  glowHex(c, 22, 22, 20, 0xffb347, 0.5, 'lighter');
  circle(c, 22, 22, 15, lgrad(c, 7, 7, 37, 37, [[0, '#ffd27a'], [0.5, '#c06a1e'], [1, '#5c2a08']]), 'rgba(26,12,4,0.9)', 1.8);
  // casing segments
  for (let i = 0; i < 4; i++) {
    const a = i * (TAU / 4) + 0.4;
    line(c, 22 + Math.cos(a) * 6, 22 + Math.sin(a) * 6, 22 + Math.cos(a) * 14.5, 22 + Math.sin(a) * 14.5, 'rgba(40,20,6,0.8)', 2);
  }
  // pulsing red split warning core
  circle(c, 22, 22, 7, rgrad(c, 22, 22, 1, 7, [[0, '#ffffff'], [0.4, '#ffd6a8'], [0.8, '#ff5a3c'], [1, '#8a1c08']]));
  glowHex(c, 22, 22, 10, 0xff6a3c, 0.9, 'lighter');
}

/** 星形子弹 — small star let (tinted at runtime). */
function drawStarlet(c: Ctx): void {
  glowHex(c, 11, 11, 10, 0xffffff, 0.45, 'lighter');
  star(c, 11, 11, 4, 9.5, 3.4, '#ffffff');
  star(c, 11, 11, 4, 5.5, 2.2, 'rgba(255,255,255,0.95)');
  circle(c, 11, 11, 2.2, '#ffffff');
}

/** 正弦波纹光带能量球 — ribbon orb with wisp tail (tinted at runtime). */
function drawRibbon(c: Ctx): void {
  glowHex(c, 13, 13, 12, 0xffffff, 0.5, 'lighter');
  circle(c, 13, 13, 8, rgrad(c, 13, 13, 1, 8, [
    [0, '#ffffff'],
    [0.4, 'rgba(255,255,255,0.9)'],
    [0.8, 'rgba(255,255,255,0.35)'],
    [1, 'rgba(255,255,255,0)'],
  ]));
  // upward wisp tail (reads as ribbon stream)
  ellipse(c, 13, 4.5, 2.6, 4.5, 'rgba(255,255,255,0.5)');
  ellipse(c, 13, 2, 1.6, 2.6, 'rgba(255,255,255,0.3)');
  circle(c, 11.4, 10.6, 2, 'rgba(255,255,255,0.9)');
}

/** 回旋能量飞刃 — crescent energy blade (spins via rotation). */
function drawBlade(c: Ctx): void {
  glowHex(c, 20, 11, 16, 0xffffff, 0.4, 'lighter');
  // crescent: outer arc + inner arc
  c.beginPath();
  c.arc(20, 11, 15, Math.PI * 0.18, Math.PI * 1.82);
  c.arc(20, 11, 7, Math.PI * 1.75, Math.PI * 0.25, true);
  c.closePath();
  c.fillStyle = lgrad(c, 5, 0, 35, 22, [[0, 'rgba(255,255,255,0.98)'], [0.55, 'rgba(255,255,255,0.8)'], [1, 'rgba(255,255,255,0.45)']]);
  c.fill();
  c.strokeStyle = 'rgba(255,255,255,0.9)';
  c.lineWidth = 1.4;
  c.stroke();
  circle(c, 20, 11, 3.4, '#ffffff');
}

/** 冰锥/能量长枪 — straight lance, aligned to velocity (tinted at runtime). */
function drawLance(c: Ctx): void {
  glowHex(c, 9, 26, 10, 0xffffff, 0.45, 'lighter');
  poly(c, [9, 2, 14, 14, 13, 34, 9, 46, 5, 34, 4, 14],
    lgrad(c, 4, 2, 14, 46, [[0, '#ffffff'], [0.35, 'rgba(255,255,255,0.92)'], [0.8, 'rgba(255,255,255,0.55)'], [1, 'rgba(255,255,255,0.2)']]),
    'rgba(255,255,255,0.8)', 1.2);
  line(c, 9, 12, 9, 36, 'rgba(255,255,255,0.85)', 2);
  circle(c, 9, 8, 2.6, '#ffffff');
}

/* ------------------------------------------------------------------ */
/*  Public generator                                                    */
/* ------------------------------------------------------------------ */

const HULL_DRAWERS: Record<string, (c: Ctx) => void> = {
  mb_drillbastion: drawDrillBastion,
  mb_totemaltar: drawTotemAltar,
  mb_railbattery: drawRailBattery,
  mb_catamaran: drawCatamaran,
  mb_prismhive: drawPrismHive,
  mb_caster: drawCaster,
  mb_cyberinterceptor: drawCyberInterceptor,
  mb_triwarp: drawTriWarp,
  mb_goldwarden: drawGoldWarden,
};

/** Generates every Mini-Boss hull + turret + new weapon bullet texture. */
export function generateMiniBossArt(scene: Phaser.Scene): void {
  for (const key of MINI_BOSS_HULL_KEYS) {
    tex(scene, key, 180, 150, HULL_DRAWERS[key]);
  }
  for (const key of MINI_BOSS_TURRET_KEYS) {
    tex(scene, key, 46, 46, drawTurret(key));
  }
  tex(scene, 'eb_cluster_shell', 44, 44, drawClusterShell);
  tex(scene, 'eb_starlet', 22, 22, drawStarlet);
  tex(scene, 'eb_ribbon', 26, 26, drawRibbon);
  tex(scene, 'eb_blade', 40, 22, drawBlade);
  tex(scene, 'eb_lance', 18, 48, drawLance);
}
