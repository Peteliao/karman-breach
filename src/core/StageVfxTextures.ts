import Phaser from 'phaser';
import { tex, type Ctx } from './Art';

/**
 * v3.1 关卡定制粒子 / 涂装掩膜 / 敌机生态叠加部件纹理（全部运行时程序化生成，零外部素材）。
 *
 * 所有粒子纹理以「白色 + 灰度明暗」绘制，运行时通过 tint 精确染色：
 *   pt_petal   红枫/樱瓣       pt_bubble  深海空心气泡      pt_crystal 多棱折射晶屑
 *   pt_ice     尖锐冰片        pt_ember   拉丝熔岩火屑      pt_spore   发光有机孢子
 *   pt_glyph   像素 0/1 数据片 pt_feather 圣殿金羽          pt_spark   金属锐利火星线
 *
 * 另有 10 张白色涂装掩膜（lv_*）与 8 张敌机生态叠加部件（en_*），
 * 全部为单通道 alpha 形状，由 tint 决定颜色，零每帧分配。
 */

const TAU = Math.PI * 2;

function white(a: number): string {
  return `rgba(255,255,255,${a})`;
}
function gray(v: number, a = 1): string {
  const c = Math.round(v * 255);
  return `rgba(${c},${c},${c},${a})`;
}

/**
 * Livery decal clip path: maps the 64×88 player-hull silhouette into the
 * 96×72 livery texture space for the runtime transform used by
 * StageVisualManager (scale 0.92 × 0.86 around the hull centre).
 * Patterns drawn inside this clip can never leak outside the ship outline.
 */
function hullDecalClip(c: Ctx): void {
  const P = (x: number, y: number): [number, number] => [(x - 32) * 0.92 + 48, (y - 44) * 0.86 + 36];
  const pts: [number, number][] = [
    [32, 3], [37, 16], [42, 39], [60, 60], [62, 73], [52, 71], [46, 78], [39, 84],
    [25, 84], [18, 78], [12, 71], [2, 73], [4, 60], [22, 39], [27, 16],
  ];
  c.beginPath();
  pts.forEach(([x, y], i) => {
    const [ix, iy] = P(x, y);
    if (i === 0) c.moveTo(ix, iy);
    else c.lineTo(ix, iy);
  });
  c.closePath();
  c.clip();
}

export const STAGE_PARTICLE_KEYS = [
  'pt_petal', 'pt_bubble', 'pt_crystal', 'pt_ice', 'pt_ember',
  'pt_spore', 'pt_glyph', 'pt_feather', 'pt_spark',
] as const;

export const LIVERY_MASK_KEYS = [
  'lv_camo', 'lv_scales', 'lv_goldvein', 'lv_stripe', 'lv_hex', 'lv_ring',
  'lv_prism', 'lv_crack', 'lv_circuit', 'lv_scan',
] as const;

export const ENEMY_OVERLAY_KEYS = [
  'en_eave', 'en_lamp', 'en_rivet', 'en_sonar', 'en_facet', 'en_tendril', 'en_scan', 'en_spore',
] as const;

export function ensureStageVfxTextures(scene: Phaser.Scene): void {
  if (scene.textures.exists('pt_petal')) return;

  /* ---------------- 9 套定制粒子形状 ---------------- */

  // pt_petal — 红枫 / 樱瓣（双裂叶瓣 + 中脉）
  tex(scene, 'pt_petal', 28, 28, (c) => {
    c.translate(14, 14);
    const g = c.createLinearGradient(0, -12, 0, 12);
    g.addColorStop(0, white(1));
    g.addColorStop(0.55, white(0.85));
    g.addColorStop(1, white(0.5));
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(0, -12);
    c.bezierCurveTo(9, -9, 11, -1, 5, 4);
    c.lineTo(0, 1.5);
    c.lineTo(-5, 4);
    c.bezierCurveTo(-11, -1, -9, -9, 0, -12);
    c.closePath();
    c.fill();
    c.strokeStyle = gray(0.75, 0.8);
    c.lineWidth = 1.1;
    c.beginPath();
    c.moveTo(0, -10);
    c.lineTo(0, 10);
    c.stroke();
    c.fillStyle = white(0.7);
    c.beginPath();
    c.moveTo(-4, 4);
    c.quadraticCurveTo(0, 12, -1, 13);
    c.lineTo(2, 5);
    c.closePath();
    c.fill();
  });

  // pt_bubble — 深海空心气泡（亮边 + 高光点 + 半透内腔）
  tex(scene, 'pt_bubble', 26, 26, (c) => {
    c.strokeStyle = white(0.92);
    c.lineWidth = 2;
    c.beginPath();
    c.arc(13, 13, 10, 0, TAU);
    c.stroke();
    c.strokeStyle = white(0.4);
    c.lineWidth = 1;
    c.beginPath();
    c.arc(13, 13, 7.5, 0.4, 2.6);
    c.stroke();
    c.fillStyle = white(0.14);
    c.beginPath();
    c.arc(13, 13, 8.5, 0, TAU);
    c.fill();
    c.fillStyle = white(0.95);
    c.beginPath();
    c.arc(9.2, 9.2, 2.4, 0, TAU);
    c.fill();
    c.fillStyle = white(0.6);
    c.beginPath();
    c.arc(16.4, 17, 1.1, 0, TAU);
    c.fill();
  });

  // pt_crystal — 多棱折射晶屑（菱形切面 + 内部高光棱线）
  tex(scene, 'pt_crystal', 26, 30, (c) => {
    c.translate(13, 15);
    c.fillStyle = white(0.95);
    c.beginPath();
    c.moveTo(0, -13);
    c.lineTo(9, -4);
    c.lineTo(7, 8);
    c.lineTo(0, 14);
    c.lineTo(-7, 8);
    c.lineTo(-9, -4);
    c.closePath();
    c.fill();
    c.fillStyle = gray(0.72, 0.85);
    c.beginPath();
    c.moveTo(0, -13);
    c.lineTo(9, -4);
    c.lineTo(0, -1);
    c.closePath();
    c.fill();
    c.fillStyle = gray(0.55, 0.85);
    c.beginPath();
    c.moveTo(0, 14);
    c.lineTo(-7, 8);
    c.lineTo(0, -1);
    c.closePath();
    c.fill();
    c.strokeStyle = white(1);
    c.lineWidth = 1.1;
    c.beginPath();
    c.moveTo(0, -13);
    c.lineTo(0, -1);
    c.lineTo(0, 14);
    c.moveTo(0, -1);
    c.lineTo(7, 8);
    c.moveTo(0, -1);
    c.lineTo(-7, 8);
    c.stroke();
  });

  // pt_ice — 尖锐冰片（细长棱锥 + 反光边）
  tex(scene, 'pt_ice', 34, 14, (c) => {
    const g = c.createLinearGradient(2, 7, 32, 7);
    g.addColorStop(0, white(0.35));
    g.addColorStop(0.45, white(0.9));
    g.addColorStop(0.85, white(1));
    g.addColorStop(1, white(0.6));
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(1, 7);
    c.lineTo(11, 3.2);
    c.lineTo(33, 7);
    c.lineTo(12, 9.4);
    c.lineTo(6, 11.4);
    c.closePath();
    c.fill();
    c.strokeStyle = white(1);
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(8, 6.4);
    c.lineTo(28, 7);
    c.stroke();
  });

  // pt_ember — 拉丝熔岩火屑（头亮尾细的流线火点）
  tex(scene, 'pt_ember', 34, 14, (c) => {
    const g = c.createLinearGradient(1, 7, 33, 7);
    g.addColorStop(0, white(0));
    g.addColorStop(0.35, white(0.45));
    g.addColorStop(0.72, white(0.95));
    g.addColorStop(0.9, white(1));
    g.addColorStop(1, white(0.9));
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(1, 7);
    c.quadraticCurveTo(14, 3.2, 26, 4.2);
    c.lineTo(33, 7);
    c.lineTo(26, 9.8);
    c.quadraticCurveTo(14, 10.8, 1, 7);
    c.closePath();
    c.fill();
    c.fillStyle = white(1);
    c.beginPath();
    c.ellipse(28.5, 7, 4.2, 2.5, 0, 0, TAU);
    c.fill();
  });

  // pt_spore — 发光有机孢子（多层膜囊 + 内部光点）
  tex(scene, 'pt_spore', 26, 26, (c) => {
    const g = c.createRadialGradient(11, 10, 1, 13, 13, 12);
    g.addColorStop(0, white(1));
    g.addColorStop(0.45, white(0.75));
    g.addColorStop(0.8, white(0.3));
    g.addColorStop(1, white(0));
    c.fillStyle = g;
    c.beginPath();
    c.arc(13, 13, 12, 0, TAU);
    c.fill();
    c.strokeStyle = white(0.85);
    c.lineWidth = 1.4;
    c.beginPath();
    c.ellipse(13, 13, 8, 7, 0.5, 0, TAU);
    c.stroke();
    for (const [x, y, r] of [[9.6, 11, 1.8], [15.4, 10.2, 1.4], [13.2, 16, 1.6], [17, 14.6, 1]] as [number, number, number][]) {
      c.fillStyle = white(0.95);
      c.beginPath();
      c.arc(x, y, r, 0, TAU);
      c.fill();
    }
  });

  // pt_glyph — 极简像素 0/1 数据片（7x9 位图数字轮廓）
  tex(scene, 'pt_glyph', 28, 24, (c) => {
    c.translate(14, 12);
    // "0" outline block
    const zero = [[0, 0, 5, 2], [0, 0, 2, 9], [3, 0, 2, 9], [0, 7, 5, 2]];
    // "1" bar
    const one = [[1, 1, 2, 8], [0, 5, 4, 2]];
    c.fillStyle = white(0.96);
    for (const [x, y, w, h] of zero) c.fillRect(-11 + x * 1.6, -7 + y * 1.6, w * 1.6, h * 1.6);
    c.fillStyle = gray(0.8, 0.96);
    for (const [x, y, w, h] of one) c.fillRect(2 + x * 1.6, -7 + y * 1.6, w * 1.6, h * 1.6);
    // faint pixel scan shadow
    c.fillStyle = white(0.25);
    c.fillRect(-12, 9, 26, 1.4);
  });

  // pt_feather — 圣殿金羽（羽轴 + 羽枝 + 柔和尖端）
  tex(scene, 'pt_feather', 32, 20, (c) => {
    c.translate(16, 10);
    c.rotate(-0.32);
    const g = c.createLinearGradient(-13, 0, 13, 0);
    g.addColorStop(0, white(0.3));
    g.addColorStop(0.3, white(0.88));
    g.addColorStop(0.85, white(1));
    g.addColorStop(1, white(0.75));
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(-13, 0);
    c.quadraticCurveTo(-4, -6.5, 6, -5);
    c.quadraticCurveTo(13, -3.5, 14, 0);
    c.quadraticCurveTo(13, 3.5, 6, 5);
    c.quadraticCurveTo(-4, 6.5, -13, 0);
    c.closePath();
    c.fill();
    c.strokeStyle = gray(0.7, 0.75);
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(-13, 0);
    c.lineTo(13, 0);
    c.stroke();
    for (let i = 0; i < 5; i++) {
      const x = -8 + i * 4.4;
      c.beginPath();
      c.moveTo(x, 0);
      c.lineTo(x + 3, -3.8);
      c.moveTo(x, 0);
      c.lineTo(x + 3, 3.8);
      c.stroke();
    }
  });

  // pt_spark — 金属锐利火星线（比 fx_spark 更细更硬，白芯）
  tex(scene, 'pt_spark', 36, 8, (c) => {
    const g = c.createLinearGradient(1, 4, 35, 4);
    g.addColorStop(0, white(0));
    g.addColorStop(0.6, white(0.55));
    g.addColorStop(0.9, white(1));
    g.addColorStop(1, white(0));
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(1, 4);
    c.lineTo(30, 2.2);
    c.lineTo(35, 4);
    c.lineTo(30, 5.8);
    c.closePath();
    c.fill();
    c.fillStyle = white(1);
    c.beginPath();
    c.moveTo(22, 4);
    c.lineTo(32, 3.2);
    c.lineTo(35, 4);
    c.lineTo(32, 4.8);
    c.closePath();
    c.fill();
  });

  /* ---------------- 10 张涂装贴花（白色 alpha，tint 染色） ----------------
   * v3.3.1 美术净化：每张 96×72 贴花都先 clip() 到主角机轮廓多边形，
   * 只机身/机翼内部显色，绝不会在机体外露出矩形图案或方框线。 */
  const decal = (c: Ctx, draw: () => void): void => {
    c.save();
    hullDecalClip(c);
    draw();
    c.restore();
  };

  // lv_camo — 沙金战术迷彩
  tex(scene, 'lv_camo', 96, 72, (c) => decal(c, () => {
    const blobs: [number, number, number, number][] = [[26, 22, 13, 7], [52, 16, 11, 7], [72, 28, 9, 9], [34, 40, 15, 8], [60, 44, 12, 9], [22, 58, 11, 7], [46, 62, 13, 6], [74, 58, 8, 8]];
    c.fillStyle = white(0.9);
    for (const [x, y, rx, ry] of blobs) {
      c.beginPath();
      c.ellipse(x, y, rx, ry, 0.4, 0, TAU);
      c.fill();
    }
  }));
  // lv_scales — 甲壳 / 鳞片纹
  tex(scene, 'lv_scales', 96, 72, (c) => decal(c, () => {
    c.strokeStyle = white(0.9);
    c.lineWidth = 1.8;
    for (let row = 0; row < 6; row++) {
      for (let col = 0; col < 7; col++) {
        const x = col * 16 + (row % 2 ? 8 : 0);
        const y = row * 13 + 6;
        c.beginPath();
        c.arc(x, y, 7.5, 0.15, Math.PI - 0.15);
        c.stroke();
      }
    }
  }));
  // lv_goldvein — 黑漆金纹流脉
  tex(scene, 'lv_goldvein', 96, 72, (c) => decal(c, () => {
    c.strokeStyle = white(0.95);
    c.lineCap = 'round';
    for (let k = 0; k < 3; k++) {
      c.lineWidth = 2.2 - k * 0.45;
      c.beginPath();
      c.moveTo(10, 14 + k * 18);
      c.bezierCurveTo(30, -2 + k * 18, 46, 42 + k * 12, 66, 12 + k * 16);
      c.bezierCurveTo(76, 2 + k * 16, 84, 22 + k * 13, 88, 30 + k * 10);
      c.stroke();
    }
    c.lineWidth = 1.3;
    for (const [x, y] of [[36, 26], [52, 38], [40, 54], [60, 48]] as [number, number][]) {
      c.beginPath();
      c.arc(x, y, 2.8, 0, TAU);
      c.stroke();
    }
  }));
  // lv_stripe — 斜向识别条带
  tex(scene, 'lv_stripe', 96, 72, (c) => decal(c, () => {
    c.fillStyle = white(0.9);
    for (let i = -2; i < 7; i++) {
      c.save();
      c.translate(i * 18 - 4, 0);
      c.transform(1, 0, -0.5, 1, 0, 0);
      c.fillRect(0, 0, 6, 72);
      c.restore();
    }
  }));
  // lv_hex — 六边形网格
  tex(scene, 'lv_hex', 96, 72, (c) => decal(c, () => {
    c.strokeStyle = white(0.9);
    c.lineWidth = 1.6;
    const r = 8.5;
    for (let row = 0; row < 5; row++) {
      for (let col = 0; col < 7; col++) {
        const cx = col * 16 + (row % 2 ? 8 : 0);
        const cy = row * 14 + 6;
        c.beginPath();
        for (let k = 0; k <= 6; k++) {
          const a = (k / 6) * TAU;
          const x = cx + Math.cos(a) * r;
          const y = cy + Math.sin(a) * r * 0.9;
          if (k === 0) c.moveTo(x, y); else c.lineTo(x, y);
        }
        c.stroke();
      }
    }
  }));
  // lv_ring — 耐压壳同心环（沿机身中轴）
  tex(scene, 'lv_ring', 96, 72, (c) => decal(c, () => {
    c.strokeStyle = white(0.92);
    for (let k = 0; k < 4; k++) {
      c.lineWidth = 2.4 - k * 0.4;
      c.beginPath();
      c.ellipse(48, 38, 10 + k * 8, 8 + k * 7, 0, 0, TAU);
      c.stroke();
    }
    c.fillStyle = white(0.9);
    c.beginPath();
    c.arc(48, 38, 4, 0, TAU);
    c.fill();
  }));
  // lv_prism — 棱面三角切面
  tex(scene, 'lv_prism', 96, 72, (c) => decal(c, () => {
    c.strokeStyle = white(0.9);
    c.lineWidth = 1.8;
    for (let k = 0; k < 5; k++) {
      const x = 16 + k * 16;
      c.beginPath();
      c.moveTo(x, 12);
      c.lineTo(x + 14, 58);
      c.lineTo(x - 8, 58);
      c.closePath();
      c.stroke();
      c.beginPath();
      c.moveTo(x, 12);
      c.lineTo(x + 3, 58);
      c.stroke();
    }
  }));
  // lv_crack — 焦黑隔热层上的发光裂纹
  tex(scene, 'lv_crack', 96, 72, (c) => decal(c, () => {
    c.strokeStyle = white(0.92);
    c.lineCap = 'round';
    c.lineWidth = 2;
    for (let i = 0; i < 5; i++) {
      let x = 18 + i * 15;
      let y = 8 + (i % 2) * 8;
      c.beginPath();
      c.moveTo(x, y);
      for (let k = 0; k < 4; k++) {
        x += (i % 2 ? 1 : -1) * (3 + (k % 2) * 4);
        y += 12;
        c.lineTo(x, y);
      }
      c.stroke();
    }
  }));
  // lv_circuit — 赛博电路走线
  tex(scene, 'lv_circuit', 96, 72, (c) => decal(c, () => {
    c.strokeStyle = white(0.9);
    c.lineWidth = 1.8;
    const paths: number[][][] = [
      [[14, 20], [34, 20], [34, 36], [54, 36]],
      [[54, 36], [72, 36], [72, 20], [88, 20]],
      [[18, 56], [38, 56], [38, 46]],
      [[58, 56], [78, 56], [78, 48], [90, 48]],
      [[54, 36], [54, 60]],
    ];
    for (const pts of paths) {
      c.beginPath();
      pts.forEach(([x, y], i) => (i === 0 ? c.moveTo(x, y) : c.lineTo(x, y)));
      c.stroke();
    }
    c.fillStyle = white(0.95);
    for (const [x, y] of [[34, 20], [54, 36], [72, 20], [38, 56], [78, 56], [54, 60]] as [number, number][]) {
      c.beginPath();
      c.arc(x, y, 2.8, 0, TAU);
      c.fill();
    }
  }));
  // lv_scan — 全息扫描细线（无外框 / 无对角叉线）
  tex(scene, 'lv_scan', 96, 72, (c) => decal(c, () => {
    c.fillStyle = white(0.72);
    for (let y = 10; y < 70; y += 8) c.fillRect(0, y, 96, 1.8);
    c.fillStyle = white(0.95);
    c.fillRect(40, 34, 16, 2.6);
    c.fillRect(44, 24, 8, 2);
    c.fillRect(44, 48, 8, 2);
  }));

  /* ---------------- 8 张敌机生态翼饰（白色 alpha，tint 染色） ----------------
   * v3.3.1：全部改为「贴合翼尖 / 座舱 / 尾流」的细线光饰——无任何矩形、
   * 方框、底盘或大面积遮挡，叠加在机身之上也不会盖住敌机轮廓。 */

  // en_eave — 飞檐翼弧（绯红枫城）：两侧翘檐细弧
  tex(scene, 'en_eave', 64, 22, (c) => {
    c.lineCap = 'round';
    for (const s of [-1, 1]) {
      c.save();
      c.translate(32, 0);
      c.scale(s, 1);
      c.strokeStyle = white(0.92);
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(3, 15);
      c.quadraticCurveTo(12, 17.5, 21, 10.5);
      c.lineTo(30, 5);
      c.stroke();
      c.strokeStyle = white(0.45);
      c.lineWidth = 1.1;
      c.beginPath();
      c.moveTo(6, 19);
      c.quadraticCurveTo(15, 19, 25, 12.5);
      c.stroke();
      c.restore();
    }
    c.fillStyle = white(0.95);
    c.beginPath();
    c.arc(32, 4.6, 1.9, 0, TAU);
    c.fill();
  });
  // en_lamp — 暖灯核（浮空圣殿）：柔和圆形灯芯
  tex(scene, 'en_lamp', 26, 26, (c) => {
    const g = c.createRadialGradient(13, 13, 1, 13, 13, 12);
    g.addColorStop(0, white(1));
    g.addColorStop(0.32, white(0.72));
    g.addColorStop(0.68, white(0.2));
    g.addColorStop(1, white(0));
    c.fillStyle = g;
    c.beginPath();
    c.arc(13, 13, 12, 0, TAU);
    c.fill();
    c.strokeStyle = white(0.7);
    c.lineWidth = 1.3;
    c.beginPath();
    c.arc(13, 13, 5.5, 0, TAU);
    c.stroke();
  });
  // en_rivet — 翼根铆纹（荒漠 / 基地 / 海峡 / 熔岩）：翼根 V 形细装甲线 + 2 颗铆点
  tex(scene, 'en_rivet', 64, 24, (c) => {
    c.lineCap = 'round';
    c.lineJoin = 'round';
    for (const s of [-1, 1]) {
      c.strokeStyle = white(0.92);
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(32 + s * 27, 5.5);
      c.lineTo(32 + s * 9, 16);
      c.lineTo(32 + s * 4.5, 21);
      c.stroke();
      c.fillStyle = white(0.95);
      c.beginPath();
      c.arc(32 + s * 9, 16, 2, 0, TAU);
      c.fill();
    }
    c.strokeStyle = white(0.45);
    c.lineWidth = 1.2;
    c.beginPath();
    c.moveTo(32, 2.5);
    c.lineTo(32, 12.5);
    c.stroke();
  });
  // en_sonar — 声呐弧（荧光深海）：罩在机头的三道细弧
  tex(scene, 'en_sonar', 36, 30, (c) => {
    c.lineCap = 'round';
    for (let k = 0; k < 3; k++) {
      c.strokeStyle = white(0.9 - k * 0.2);
      c.lineWidth = 1.7 - k * 0.3;
      c.beginPath();
      c.arc(18, 27, 6 + k * 6, Math.PI * 1.15, Math.PI * 1.85);
      c.stroke();
    }
    c.fillStyle = white(0.95);
    c.beginPath();
    c.arc(18, 26, 2.3, 0, TAU);
    c.fill();
  });
  // en_facet — 座舱棱面微光（极地 / 水晶 / 轨道 / 黑洞）：小菱形棱面 + 翼尖细闪
  tex(scene, 'en_facet', 34, 24, (c) => {
    c.lineJoin = 'round';
    c.lineCap = 'round';
    c.strokeStyle = white(0.9);
    c.lineWidth = 1.5;
    c.beginPath();
    c.moveTo(17, 3);
    c.lineTo(27.5, 11);
    c.lineTo(17, 20);
    c.lineTo(6.5, 11);
    c.closePath();
    c.stroke();
    c.strokeStyle = white(0.5);
    c.lineWidth = 1.1;
    c.beginPath();
    c.moveTo(17, 3);
    c.lineTo(17, 20);
    c.moveTo(6.5, 11);
    c.lineTo(27.5, 11);
    c.stroke();
    c.fillStyle = white(0.95);
    c.beginPath();
    c.arc(17, 11, 1.9, 0, TAU);
    c.fill();
    c.strokeStyle = white(0.72);
    c.beginPath();
    c.moveTo(2.4, 13.4);
    c.lineTo(5, 12.4);
    c.moveTo(31.6, 13.4);
    c.lineTo(29, 12.4);
    c.stroke();
  });
  // en_tendril — 尾流触须（雨林 / 异星巢穴）：机尾下方的三缕细触须
  tex(scene, 'en_tendril', 64, 20, (c) => {
    c.lineCap = 'round';
    for (const [x0, bend, w, a] of [[15, -5, 2, 0.82], [32, 4, 2.4, 0.95], [49, -4, 1.9, 0.78]] as [number, number, number, number][]) {
      c.strokeStyle = white(a);
      c.lineWidth = w;
      c.beginPath();
      c.moveTo(x0, 2.6);
      c.bezierCurveTo(x0 + bend, 7.4, x0 - bend, 11.6, x0 + bend * 0.7, 17.2);
      c.stroke();
    }
  });
  // en_scan — 翼尖数据光条（霓虹都市 / AI 矩阵）：两条翼尖光条 + 机头折角，无方框
  tex(scene, 'en_scan', 64, 20, (c) => {
    c.lineCap = 'round';
    c.fillStyle = white(0.95);
    for (const s of [-1, 1]) {
      c.fillRect(s === -1 ? 2 : 46, 8, 16, 2.2);
      c.beginPath();
      c.arc(s === -1 ? 3.4 : 60.6, 9.1, 2.1, 0, TAU);
      c.fill();
    }
    c.strokeStyle = white(0.9);
    c.lineWidth = 1.6;
    c.beginPath();
    c.moveTo(25, 13);
    c.lineTo(32, 6);
    c.lineTo(39, 13);
    c.stroke();
    c.strokeStyle = white(0.45);
    c.lineWidth = 1.1;
    c.beginPath();
    c.moveTo(27, 17);
    c.lineTo(37, 17);
    c.stroke();
  });
  // en_spore — 脉冲光囊（异星巢穴）：柔和圆形光囊
  tex(scene, 'en_spore', 30, 30, (c) => {
    const g = c.createRadialGradient(14, 13, 1, 15, 15, 13);
    g.addColorStop(0, white(0.95));
    g.addColorStop(0.45, white(0.6));
    g.addColorStop(1, white(0.05));
    c.fillStyle = g;
    c.beginPath();
    c.arc(15, 15, 13, 0, TAU);
    c.fill();
    c.strokeStyle = white(0.75);
    c.lineWidth = 1.2;
    c.beginPath();
    c.arc(15, 15, 8.5, 0, TAU);
    c.stroke();
    c.fillStyle = white(0.95);
    c.beginPath();
    c.arc(11.6, 11.2, 1.8, 0, TAU);
    c.fill();
  });
}
