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
  'mb_lanternfort',
  'mb_torpedofort',
  'mb_mirrortower',
  'mb_sporehive',
  'mb_ringguard',
  'mb_mirrorghost',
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
  'mbt_lanternfort',
  'mbt_torpedofort',
  'mbt_mirrortower',
  'mbt_sporehive',
  'mbt_ringguard',
  'mbt_mirrorghost',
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
/*  10. 绯红枫城 — 朱红浮空灯笼炮塔 (Vermilion Lantern Turret Fort)      */
/* ------------------------------------------------------------------ */

function drawLanternFort(c: Ctx): void {
  const cx = 90;
  glowHex(c, cx, 78, 74, 0xff8a3c, 0.32, 'lighter');
  for (const tx of [40, 66, 114, 140]) {
    line(c, tx, 116, tx + Math.sin(tx) * 4, 136, 'rgba(255,196,110,0.7)', 2.4);
    circle(c, tx + Math.sin(tx) * 4, 136, 3, '#ffd76a');
  }
  rr(c, cx - 46, 26, 92, 14, 6);
  c.fillStyle = lgrad(c, cx - 46, 26, cx + 46, 40, [[0, '#ffe9a8'], [0.5, '#d99a34'], [1, '#7a4a12']]);
  c.fill();
  seam(c, 'rgba(50,24,10,0.85)', 1.5);
  rr(c, cx - 38, 104, 76, 12, 5);
  c.fillStyle = lgrad(c, cx - 38, 104, cx + 38, 116, [[0, '#e8c070'], [0.5, '#b5762a'], [1, '#5c3410']]);
  c.fill();
  seam(c, 'rgba(50,24,10,0.85)', 1.5);
  ellipse(c, cx, 74, 56, 36, lgrad(c, cx - 56, 40, cx + 56, 108, [[0, '#ff9a5a'], [0.45, '#d9362e'], [1, '#6e120e']]), 'rgba(48,10,8,0.9)', 1.8);
  for (let i = -3; i <= 3; i++) {
    c.strokeStyle = 'rgba(70,16,10,0.45)';
    c.lineWidth = 1.4;
    c.beginPath();
    c.ellipse(cx + i * 14, 74, 9, 34, 0, 0, TAU);
    c.stroke();
  }
  glowHex(c, cx, 74, 40, 0xffc857, 0.5, 'lighter');
  circle(c, cx, 74, 12, 'rgba(255,236,170,0.92)', 'rgba(120,40,10,0.6)', 1.4);
  line(c, cx - 5, 68, cx + 5, 80, 'rgba(150,40,10,0.8)', 2.2);
  line(c, cx + 5, 68, cx - 5, 80, 'rgba(150,40,10,0.8)', 2.2);
  for (const sx of [-1, 1]) {
    poly(c, [cx + sx * 54, 56, cx + sx * 74, 44, cx + sx * 66, 74, cx + sx * 74, 100, cx + sx * 54, 92],
      lgrad(c, cx + sx * 54, 44, cx + sx * 74, 100, [[0, '#ffd27a'], [0.5, '#e0642a'], [1, '#5c1a10']]), 'rgba(48,12,8,0.85)', 1.4);
  }
  turretSocket(c, 38, 85, 0xffc857);
  turretSocket(c, 142, 85, 0xffc857);
  energyCore(c, cx, 74, 9, 0xffd24a, 0xfff2c8);
  exhaust(c, cx, 124, 7, 0xff7a2a);
}

/* 11. 荧光深海 — 双壳深潜鱼雷堡 */
function drawTorpedoFort(c: Ctx): void {
  const cx = 90;
  glowHex(c, cx, 78, 74, 0x2fe8c8, 0.26, 'lighter');
  for (let i = 0; i < 3; i++) {
    c.strokeStyle = `rgba(61,255,176,${0.26 - i * 0.06})`;
    c.lineWidth = 2;
    c.beginPath();
    c.ellipse(cx, 78, 62 + i * 10, 30 + i * 6, 0, Math.PI * 1.05, Math.PI * 1.95);
    c.stroke();
  }
  for (const sx of [-1, 1]) {
    c.save();
    c.translate(cx, 0);
    c.scale(sx, 1);
    ellipse(c, 42, 80, 34, 44, lgrad(c, 10, 40, 74, 120, [[0, '#8fd8d0'], [0.45, '#2c6a78'], [1, '#0c2434']]), 'rgba(6,18,26,0.9)', 1.8);
    for (let i = 0; i < 4; i++) circle(c, 26 + i * 9, 52 + (i % 2) * 4, 2, '#bfeef0', 'rgba(8,22,30,0.8)', 1);
    rr(c, 34, 98, 16, 22, 5);
    c.fillStyle = lgrad(c, 34, 98, 50, 120, [[0, '#9fe8f0'], [1, '#144050']]);
    c.fill();
    seam(c, 'rgba(6,18,26,0.9)', 1.4);
    glowHex(c, 42, 122, 8, 0xff6e2a, 0.8, 'lighter');
    for (let i = 0; i < 3; i++) {
      circle(c, 30 + i * 14, 80, 3.6, 'rgba(120,240,255,0.85)', 'rgba(8,20,28,0.9)', 1.2);
      glowHex(c, 30 + i * 14, 80, 7, 0x4ff3ff, 0.5, 'lighter');
    }
    c.restore();
  }
  rr(c, cx - 26, 44, 52, 26, 9);
  c.fillStyle = lgrad(c, cx - 26, 44, cx + 26, 70, [[0, '#a8d8d8'], [0.5, '#3c7888'], [1, '#102a3a']]);
  c.fill();
  seam(c, 'rgba(6,18,26,0.9)', 1.6);
  for (let i = 0; i < 3; i++) circle(c, cx - 14 + i * 14, 57, 4, '#0a1a26', 'rgba(61,255,176,0.85)', 1.4);
  glowHex(c, cx, 57, 16, 0xff3898, 0.45, 'lighter');
  turretSocket(c, 38, 85, 0x2fe8c8);
  turretSocket(c, 142, 85, 0x2fe8c8);
  energyCore(c, cx, 74, 8, 0x2fe8c8, 0xc8fff4);
  exhaust(c, cx, 128, 7, 0x2fe8c8);
}

/* 12. 棱镜水晶矿洞 — 双面镜晶塔 */
function drawMirrorTower(c: Ctx): void {
  const cx = 90;
  glowHex(c, cx, 78, 74, 0x9a7bff, 0.3, 'lighter');
  glowHex(c, cx, 78, 46, 0x5fe8ff, 0.2, 'lighter');
  for (const sx of [-1, 1]) {
    c.save();
    c.translate(cx, 0);
    c.scale(sx, 1);
    poly(c, [20, 44, 66, 28, 72, 78, 54, 116, 26, 104, 14, 74],
      lgrad(c, 14, 28, 72, 116, [[0, '#e8f4ff'], [0.35, '#8fb8ff'], [0.7, '#5a48c8'], [1, '#1a1040']]),
      'rgba(14,10,40,0.9)', 1.7);
    line(c, 24, 48, 60, 36, 'rgba(255,255,255,0.8)', 1.8);
    line(c, 22, 76, 66, 84, 'rgba(180,230,255,0.6)', 1.5);
    line(c, 60, 36, 66, 80, 'rgba(40,24,110,0.55)', 1.4);
    poly(c, [24, 50, 52, 42, 40, 78], 'rgba(255,255,255,0.16)');
    glowHex(c, 36, 70, 14, 0x5fe8ff, 0.4, 'lighter');
    c.restore();
  }
  poly(c, [cx, 16, cx + 18, 36, cx, 52, cx - 18, 36],
    lgrad(c, cx - 18, 16, cx + 18, 52, [[0, '#ffffff'], [0.5, '#a8d8ff'], [1, '#4a3ac0']]), 'rgba(14,10,40,0.9)', 1.5);
  rr(c, cx - 34, 104, 68, 18, 7);
  c.fillStyle = lgrad(c, cx - 34, 104, cx + 34, 122, [[0, '#8a7ad8'], [0.5, '#3a2c84'], [1, '#140c3a']]);
  c.fill();
  seam(c, 'rgba(10,8,32,0.9)', 1.5);
  turretSocket(c, 38, 85, 0x9a7bff);
  turretSocket(c, 142, 85, 0x9a7bff);
  energyCore(c, cx, 74, 8, 0x4aff6e, 0xd8ffdf);
  exhaust(c, cx, 132, 7, 0x7f6aff);
}

/* 13. 异星巢穴 — 甲壳孢子孵化囊 */
function drawSporeHive(c: Ctx): void {
  const cx = 90;
  glowHex(c, cx, 80, 74, 0x7dff6a, 0.26, 'lighter');
  for (const sx of [-1, 1]) {
    c.save();
    c.translate(cx, 0);
    c.scale(sx, 1);
    poly(c, [30, 92, 62, 80, 78, 100, 66, 128, 56, 104, 40, 108], lgrad(c, 30, 80, 78, 128, [[0, '#3f6a52'], [0.5, '#1f3a30'], [1, '#0a1814']]), 'rgba(4,12,10,0.9)', 1.6);
    line(c, 46, 92, 64, 112, 'rgba(140,255,180,0.45)', 1.8);
    c.restore();
  }
  ellipse(c, cx, 74, 62, 46, lgrad(c, cx - 62, 28, cx + 62, 120, [[0, '#9fe0b8'], [0.4, '#3a7a62'], [0.8, '#183a30'], [1, '#081612']]), 'rgba(4,14,12,0.92)', 1.9);
  for (let i = -2; i <= 2; i++) {
    c.strokeStyle = 'rgba(6,22,18,0.65)';
    c.lineWidth = 2;
    c.beginPath();
    c.arc(cx, 92, 52 - Math.abs(i) * 8, Math.PI * 1.12 + i * 0.16, Math.PI * 1.88 + i * 0.16);
    c.stroke();
  }
  for (const [sx, sy, r] of [[72, 62, 9], [108, 62, 9], [90, 48, 10], [80, 86, 7], [100, 86, 7]] as [number, number, number][]) {
    glowHex(c, sx, sy, r * 2, 0x9dff6a, 0.5, 'lighter');
    circle(c, sx, sy, r, rgrad(c, sx, sy, 1, r, [[0, '#f4ffe0'], [0.45, '#9dff6a'], [1, '#1e5a2a']]), 'rgba(6,24,12,0.8)', 1.2);
    circle(c, sx - r * 0.3, sy - r * 0.3, r * 0.22, 'rgba(255,255,255,0.85)');
  }
  ellipse(c, cx, 108, 16, 8, 'rgba(8,20,14,0.95)', 'rgba(146,255,71,0.7)', 1.6);
  glowHex(c, cx, 108, 10, 0x92ff47, 0.6, 'lighter');
  turretSocket(c, 38, 85, 0x92ff47);
  turretSocket(c, 142, 85, 0x92ff47);
  energyCore(c, cx, 72, 8, 0x92ff47, 0xe8ffd0);
  exhaust(c, cx, 130, 7, 0x45c8a0);
}

/* 14. 戴森环 — 引力棱环守卫 */
function drawRingGuard(c: Ctx): void {
  const cx = 90;
  glowHex(c, cx, 76, 72, 0x4ff3ff, 0.26, 'lighter');
  c.save();
  c.strokeStyle = '#8fe8ff';
  c.lineWidth = 7;
  c.shadowColor = '#4ff3ff';
  c.shadowBlur = 10;
  c.beginPath();
  c.ellipse(cx, 78, 68, 26, 0.12, 0, TAU);
  c.stroke();
  c.strokeStyle = 'rgba(109,255,92,0.8)';
  c.lineWidth = 2.4;
  c.setLineDash([10, 8]);
  c.beginPath();
  c.ellipse(cx, 78, 76, 32, 0.12, 0, TAU);
  c.stroke();
  c.setLineDash([]);
  c.restore();
  circle(c, cx, 76, 22, '#040812', 'rgba(79,243,255,0.85)', 2.2);
  ellipse(c, cx, 76, 34, 9, rgrad(c, cx, 76, 1, 34, [[0, 'rgba(255,210,120,0.9)'], [0.5, 'rgba(255,140,60,0.7)'], [1, 'rgba(255,90,40,0)']]));
  glowHex(c, cx, 76, 26, 0xffa040, 0.5, 'lighter');
  for (const sx of [-1, 1]) {
    poly(c, [cx + sx * 22, 60, cx + sx * 58, 42, cx + sx * 66, 76, cx + sx * 58, 110, cx + sx * 22, 92],
      lgrad(c, cx + sx * 22, 42, cx + sx * 66, 110, [[0, '#bfe8ff'], [0.45, '#3a6aa8'], [1, '#0e2040']]), 'rgba(8,16,32,0.9)', 1.5);
    line(c, cx + sx * 28, 72, cx + sx * 58, 72, 'rgba(109,255,92,0.7)', 1.8);
  }
  turretSocket(c, 38, 85, 0x4ff3ff);
  turretSocket(c, 142, 85, 0x4ff3ff);
  energyCore(c, cx, 76, 9, 0x4ff3ff, 0xd8fbff);
  exhaust(c, cx, 124, 7, 0x6dff5c);
}

/* 15. AI 导演矩阵 — 镜像幽灵战机 */
function drawMirrorGhost(c: Ctx): void {
  const cx = 90;
  glowHex(c, cx, 76, 70, 0xff3bd4, 0.24, 'lighter');
  glowHex(c, cx, 76, 44, 0xffd24a, 0.14, 'lighter');
  c.save();
  for (let y = 30; y < 132; y += 7) {
    c.fillStyle = 'rgba(255,90,230,0.07)';
    c.fillRect(18, y, 144, 2);
  }
  c.restore();
  for (const sx of [-1, 1]) {
    c.save();
    c.translate(cx, 0);
    c.scale(sx, 1);
    poly(c, [16, 92, 74, 46, 82, 66, 44, 86, 34, 110],
      lgrad(c, 16, 46, 82, 110, [[0, '#ffb8f0'], [0.4, '#7a2a9a'], [0.8, '#2a0c4e'], [1, '#10041e']]),
      'rgba(12,4,24,0.9)', 1.6);
    line(c, 24, 88, 68, 54, 'rgba(255,210,74,0.85)', 2);
    line(c, 34, 92, 64, 66, 'rgba(95,232,255,0.75)', 1.6);
    glowHex(c, 74, 48, 6, 0xffd24a, 0.8, 'lighter');
    c.restore();
  }
  poly(c, [cx, 22, cx + 18, 52, cx + 24, 88, cx + 14, 118, cx, 132, cx - 14, 118, cx - 24, 88, cx - 18, 52],
    lgrad(c, cx - 24, 22, cx + 24, 132, [[0, '#f2e6ff'], [0.35, '#9a5ae0'], [0.7, '#3a1a72'], [1, '#12062a']]),
    'rgba(10,4,24,0.92)', 1.8);
  poly(c, [cx, 36, cx + 9, 56, cx, 70, cx - 9, 56],
    lgrad(c, cx - 9, 36, cx + 9, 70, [[0, '#ffffff'], [0.45, '#ff6ae0'], [1, '#3a0a6a']]), 'rgba(10,4,24,0.9)', 1.3);
  glowHex(c, cx, 54, 12, 0xff3bd4, 0.6, 'lighter');
  for (let i = 0; i < 3; i++) {
    c.fillStyle = i % 2 ? 'rgba(95,232,255,0.5)' : 'rgba(255,59,212,0.5)';
    c.fillRect(cx - 20 + i * 13, 86 + i * 8, 22, 3);
  }
  turretSocket(c, 38, 85, 0xff3bd4);
  turretSocket(c, 142, 85, 0xff3bd4);
  energyCore(c, cx, 78, 8, 0xffd24a, 0xfff0b8);
  exhaust(c, cx, 134, 7, 0xff3bd4);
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
  mbt_lanternfort: { body: ['#ffb07a', '#c9362e', '#5c120e'], barrel: ['#ffd27a', '#7a3a10'], accent: 0xffd24a },
  mbt_torpedofort: { body: ['#8fd8d0', '#2c6a78', '#0c2434'], barrel: ['#6fc0c8', '#103442'], accent: 0x2fe8c8 },
  mbt_mirrortower: { body: ['#e0f0ff', '#6a78d8', '#1a1040'], barrel: ['#b8d8ff', '#2a2070'], accent: 0x9a7bff },
  mbt_sporehive: { body: ['#9fe0b8', '#2f6a52', '#0a1c16'], barrel: ['#7fcaa0', '#143a2c'], accent: 0x92ff47 },
  mbt_ringguard: { body: ['#bfe8ff', '#3a6aa8', '#0e2040'], barrel: ['#9fd8f0', '#16345a'], accent: 0x4ff3ff },
  mbt_mirrorghost: { body: ['#f2e6ff', '#7a3ac0', '#1a0838'], barrel: ['#d8b8ff', '#2a0c52'], accent: 0xff3bd4 },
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
  mb_lanternfort: drawLanternFort,
  mb_torpedofort: drawTorpedoFort,
  mb_mirrortower: drawMirrorTower,
  mb_sporehive: drawSporeHive,
  mb_ringguard: drawRingGuard,
  mb_mirrorghost: drawMirrorGhost,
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
