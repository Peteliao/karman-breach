import Phaser from 'phaser';
import { circle, glowHex, lgrad, line, poly, rgrad, rr, tex, type Ctx } from './Art';

const TAU = Math.PI * 2;

function iconBase(c: Ctx, w: number, h: number, hex: number): void {
  const cx = w / 2;
  const cy = h / 2;
  glowHex(c, cx, cy, w * 0.46, hex, 0.42, 'lighter');
  circle(c, cx, cy, w * 0.36, rgrad(c, cx, cy, 2, w * 0.36, [
    [0, 'rgba(255,255,255,0.16)'],
    [0.65, 'rgba(20,30,50,0.55)'],
    [1, 'rgba(8,12,24,0)'],
  ]));
  c.strokeStyle = 'rgba(220,240,255,0.42)';
  c.lineWidth = 1.3;
  c.beginPath();
  c.arc(cx, cy, w * 0.36, 0, TAU);
  c.stroke();
}

function hexOutline(c: Ctx, cx: number, cy: number, r: number, color: string, lw: number): void {
  c.strokeStyle = color;
  c.lineWidth = lw;
  c.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU - Math.PI / 2;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i === 0) c.moveTo(x, y);
    else c.lineTo(x, y);
  }
  c.closePath();
  c.stroke();
}

/** Procedural, high-contrast loot icons with baked glow halos — zero external assets. */
export function ensureLootTextures(scene: Phaser.Scene): void {
  // Missile pod
  tex(scene, 'loot_missile_pod', 42, 42, (c) => {
    iconBase(c, 42, 42, 0xff9a3c);
    c.fillStyle = lgrad(c, 11, 12, 31, 31, [[0, '#9aa8be'], [0.5, '#4a566b'], [1, '#202838']]);
    rr(c, 11, 12, 20, 19, 4);
    c.fill();
    for (const x of [16, 26]) {
      poly(c, [x, 9, x + 3, 15, x - 3, 15], '#ffd76a');
      line(c, x, 15, x, 29, '#ffb347', 3);
      circle(c, x, 29, 2.2, '#ffe9b8');
    }
    line(c, 12, 14, 30, 14, 'rgba(255,255,255,0.5)', 1);
  });

  // Overdrive core
  tex(scene, 'loot_overdrive', 42, 42, (c) => {
    iconBase(c, 42, 42, 0xffd76a);
    hexOutline(c, 21, 21, 13, '#ffd76a', 2.4);
    poly(c, [23, 9, 15, 22, 20, 22, 18, 33, 28, 19, 22, 19], '#fff3c4');
    glowHex(c, 21, 21, 15, 0xffe066, 0.7, 'lighter');
  });

  // Energy shield
  tex(scene, 'loot_shield', 42, 42, (c) => {
    iconBase(c, 42, 42, 0x4ff3ff);
    hexOutline(c, 21, 21, 14, '#6fe0ff', 2.6);
    hexOutline(c, 21, 21, 8.5, 'rgba(180,245,255,0.7)', 1.2);
    c.fillStyle = 'rgba(90,210,255,0.22)';
    c.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU - Math.PI / 2;
      const x = 21 + Math.cos(a) * 14;
      const y = 21 + Math.sin(a) * 14;
      if (i === 0) c.moveTo(x, y); else c.lineTo(x, y);
    }
    c.closePath();
    c.fill();
    circle(c, 21, 21, 3, '#e8fbff');
  });

  // Repair kit
  tex(scene, 'loot_repair_kit', 42, 42, (c) => {
    iconBase(c, 42, 42, 0x5cff9d);
    c.fillStyle = lgrad(c, 10, 12, 32, 30, [[0, '#e8fff2'], [0.6, '#a2e8c2'], [1, '#4b9c78']]);
    rr(c, 10, 12, 22, 18, 4);
    c.fill();
    c.fillStyle = '#1e7a58';
    c.fillRect(19, 15, 4, 12);
    c.fillRect(15, 19, 12, 4);
    line(c, 12, 13, 30, 13, 'rgba(255,255,255,0.7)', 1);
  });

  // Life shard
  tex(scene, 'loot_life_shard', 42, 42, (c) => {
    iconBase(c, 42, 42, 0x5cff9d);
    poly(c, [21, 7, 32, 21, 21, 35, 10, 21], lgrad(c, 10, 7, 32, 35, [[0, '#d8ffe8'], [0.5, '#5cff9d'], [1, '#1c8c72']]));
    poly(c, [21, 12, 27, 21, 21, 30, 15, 21], 'rgba(255,255,255,0.55)');
    circle(c, 21, 21, 3, '#ffffff');
  });

  // Rare 1UP core
  tex(scene, 'loot_one_up', 46, 46, (c) => {
    iconBase(c, 46, 46, 0xffd76a);
    glowHex(c, 23, 23, 20, 0xffd76a, 0.85, 'lighter');
    poly(c, [23, 5, 30, 14, 41, 23, 30, 32, 23, 41, 16, 32, 5, 23, 16, 14], lgrad(c, 5, 5, 41, 41, [[0, '#fff7d0'], [0.5, '#ffd76a'], [1, '#d98b28']]));
    circle(c, 23, 23, 12, '#3a1e08');
    c.fillStyle = '#fff7d0';
    c.font = 'bold 13px monospace';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('1UP', 23, 23.5);
  });

  // Bomb cell
  tex(scene, 'loot_bomb_cell', 40, 40, (c) => {
    iconBase(c, 40, 40, 0x4fc8ff);
    c.fillStyle = lgrad(c, 14, 9, 26, 31, [[0, '#d6f6ff'], [0.5, '#4fc8ff'], [1, '#1a568c']]);
    rr(c, 14, 9, 12, 22, 5);
    c.fill();
    c.fillStyle = '#e8fbff';
    rr(c, 16, 14, 8, 11, 2);
    c.fill();
    line(c, 16, 29, 24, 29, '#ffd76a', 2);
    circle(c, 20, 8, 3, '#ffd76a');
  });

  // Wingman beacon
  tex(scene, 'loot_support_wingman', 46, 46, (c) => {
    iconBase(c, 46, 46, 0x5fe8ff);
    // twin jet silhouettes
    for (const sx of [-1, 1]) {
      poly(c, [23 + sx * 5, 24, 23 + sx * 17, 18, 23 + sx * 14, 25, 23 + sx * 17, 30, 23 + sx * 5, 27], '#bff4ff');
    }
    circle(c, 23, 25, 3.5, '#ffffff');
    c.strokeStyle = 'rgba(95,232,255,0.8)';
    c.lineWidth = 1.4;
    c.beginPath();
    c.arc(23, 25, 17, -2.5, -0.65);
    c.stroke();
    c.beginPath();
    c.arc(23, 25, 17, 0.65, 2.5);
    c.stroke();
  });

  // Airstrike beacon
  tex(scene, 'loot_support_airstrike', 46, 46, (c) => {
    iconBase(c, 46, 46, 0xff8a3c);
    for (const [x, y] of [[23, 12], [12, 26], [34, 26]] as [number, number][]) {
      poly(c, [x, y - 6, x + 7, y + 5, x, y + 2, x - 7, y + 5], '#ffd0a0');
      circle(c, x, y + 3, 2.2, '#fff7e0');
    }
    c.strokeStyle = 'rgba(255,150,70,0.8)';
    c.lineWidth = 1.5;
    c.beginPath();
    c.arc(23, 23, 18, -2.3, -0.8);
    c.stroke();
  });

  // Orbital beacon
  tex(scene, 'loot_support_orbital', 46, 46, (c) => {
    iconBase(c, 46, 46, 0xa78bfa);
    c.strokeStyle = '#c4b5fd';
    c.lineWidth = 1.8;
    c.beginPath();
    c.arc(23, 23, 12, 0, TAU);
    c.stroke();
    line(c, 23, 5, 23, 41, 'rgba(160,220,255,0.95)', 4);
    line(c, 23, 5, 23, 41, '#ffffff', 1.4);
    line(c, 8, 23, 38, 23, 'rgba(196,181,253,0.7)', 1.4);
    circle(c, 23, 23, 3, '#ffffff');
  });

  // Magnet core
  tex(scene, 'loot_magnet', 40, 40, (c) => {
    iconBase(c, 40, 40, 0xff5ad8);
    c.strokeStyle = '#ff8adf';
    c.lineWidth = 6;
    c.lineCap = 'butt';
    c.beginPath();
    c.arc(20, 21, 10, Math.PI, TAU);
    c.stroke();
    c.fillStyle = '#e8f6ff';
    c.fillRect(6, 21, 6, 8);
    c.fillRect(28, 21, 6, 8);
    c.strokeStyle = 'rgba(255,138,223,0.5)';
    c.lineWidth = 1.2;
    c.beginPath();
    c.arc(20, 24, 15, 0.2, 1.2);
    c.stroke();
  });

  // Chrono chip
  tex(scene, 'loot_chrono', 40, 40, (c) => {
    iconBase(c, 40, 40, 0x7ef5ff);
    circle(c, 20, 20, 12, 'rgba(10,28,46,0.85)', '#7ef5ff', 2);
    line(c, 20, 20, 20, 12, '#ffffff', 2.2);
    line(c, 20, 20, 26, 23, '#ffd76a', 2);
    circle(c, 20, 20, 2.2, '#ffffff');
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU;
      line(c, 20 + Math.cos(a) * 13, 20 + Math.sin(a) * 13, 20 + Math.cos(a) * 16, 20 + Math.sin(a) * 16, '#7ef5ff', 1.4);
    }
  });

  // AI mirror copilot chip (holographic cyan-gold fighter)
  tex(scene, 'loot_ai_copilot', 46, 46, (c) => {
    iconBase(c, 46, 46, 0x5fe8ff);
    glowHex(c, 23, 23, 19, 0xffd76a, 0.45, 'lighter');
    hexOutline(c, 23, 23, 17, '#ffd76a', 2.4);
    hexOutline(c, 23, 23, 12.5, '#6fe0ff', 1.6);
    // Holographic fighter silhouette
    poly(
      c,
      [23, 8, 28, 20, 36, 27, 29, 29, 27, 38, 23, 33, 19, 38, 17, 29, 10, 27, 18, 20],
      lgrad(c, 10, 8, 36, 38, [[0, '#ffffff'], [0.45, '#9ff4ff'], [1, '#2a7fd6']]),
    );
    line(c, 23, 13, 23, 31, 'rgba(255,255,255,0.85)', 1.6);
    line(c, 12, 27, 19, 24, '#ffd76a', 2);
    line(c, 34, 27, 27, 24, '#ffd76a', 2);
    circle(c, 23, 21, 2.6, '#fff6d8');
    circle(c, 23, 23, 19, 'rgba(0,0,0,0)', 'rgba(255,215,106,0.45)', 1);
  });

  // AI tactical autopilot chip (emerald/gold neural core hexagon)
  tex(scene, 'loot_ai_autopilot', 46, 46, (c) => {
    iconBase(c, 46, 46, 0x5cff9d);
    glowHex(c, 23, 23, 20, 0xffd76a, 0.55, 'lighter');
    hexOutline(c, 23, 23, 17.5, '#ffd76a', 2.6);
    hexOutline(c, 23, 23, 13, '#5cff9d', 1.8);
    c.fillStyle = 'rgba(20,70,52,0.72)';
    c.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU - Math.PI / 2;
      const x = 23 + Math.cos(a) * 12;
      const y = 23 + Math.sin(a) * 12;
      if (i === 0) c.moveTo(x, y); else c.lineTo(x, y);
    }
    c.closePath();
    c.fill();
    // neural core: centre + six linked nodes
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU - Math.PI / 2;
      const nx = 23 + Math.cos(a) * 9.5;
      const ny = 23 + Math.sin(a) * 9.5;
      line(c, 23, 23, nx, ny, 'rgba(140,255,200,0.75)', 1.2);
      circle(c, nx, ny, 2.1, '#ffe9a8');
    }
    circle(c, 23, 23, 5.2, rgrad(c, 23, 23, 1, 5.2, [[0, '#ffffff'], [0.5, '#ffd76a'], [1, '#b9761c']]));
    circle(c, 23, 23, 2.2, '#ffffff');
    glowHex(c, 23, 23, 11, 0xffe066, 0.7, 'lighter');
  });

  // Soft energy bubble (hex-cut rim, tintable): pure white alpha so tinting by
  // stage accent / shield tier yields clean colours. No spokes, no solid plate.
  tex(scene, 'fx_hex_shield', 108, 108, (c) => {
    const cx = 54;
    const cy = 54;
    // soft inner atmosphere — fades to zero well before the texture border
    c.fillStyle = rgrad(c, cx, cy, 18, 52, [
      [0, 'rgba(255,255,255,0)'],
      [0.58, 'rgba(255,255,255,0.05)'],
      [0.82, 'rgba(255,255,255,0.13)'],
      [0.93, 'rgba(255,255,255,0.22)'],
      [1, 'rgba(255,255,255,0)'],
    ]);
    c.beginPath();
    c.arc(cx, cy, 52, 0, TAU);
    c.fill();
    // thin luminous hex rim (six soft arcs with gaps at the corners)
    for (let i = 0; i < 6; i++) {
      const a0 = (i / 6) * TAU - Math.PI / 2 + 0.16;
      const a1 = a0 + TAU / 6 - 0.32;
      c.strokeStyle = 'rgba(255,255,255,0.78)';
      c.lineWidth = 2;
      c.lineCap = 'round';
      c.beginPath();
      c.arc(cx, cy, 45, a0, a1);
      c.stroke();
      // soft outer bloom along the same arc
      c.strokeStyle = 'rgba(255,255,255,0.2)';
      c.lineWidth = 6;
      c.beginPath();
      c.arc(cx, cy, 45, a0, a1);
      c.stroke();
    }
    // specular glint at the upper-left shoulder
    c.strokeStyle = 'rgba(255,255,255,0.55)';
    c.lineWidth = 2.4;
    c.lineCap = 'round';
    c.beginPath();
    c.arc(cx, cy, 39, -Math.PI * 0.86, -Math.PI * 0.68);
    c.stroke();
  });
}
