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

  /* ---------------- 10 张涂装掩膜（白色 alpha 图案，tint 染色） ---------------- */

  // lv_camo — 沙金战术迷彩
  tex(scene, 'lv_camo', 96, 72, (c) => {
    const blobs: [number, number, number, number][] = [[18, 14, 15, 9], [52, 10, 13, 8], [78, 24, 10, 12], [30, 36, 18, 9], [62, 42, 14, 11], [14, 58, 12, 8], [46, 62, 15, 7], [82, 58, 9, 9]];
    c.fillStyle = white(0.95);
    for (const [x, y, rx, ry] of blobs) {
      c.beginPath();
      c.ellipse(x, y, rx, ry, 0.4, 0, TAU);
      c.fill();
    }
  });
  // lv_scales — 甲壳 / 鳞片纹
  tex(scene, 'lv_scales', 96, 72, (c) => {
    c.strokeStyle = white(0.95);
    c.lineWidth = 2;
    for (let row = 0; row < 6; row++) {
      for (let col = 0; col < 7; col++) {
        const x = col * 16 + (row % 2 ? 8 : 0);
        const y = row * 13 + 6;
        c.beginPath();
        c.arc(x, y, 8, 0.15, Math.PI - 0.15);
        c.stroke();
      }
    }
  });
  // lv_goldvein — 黑漆金纹流脉
  tex(scene, 'lv_goldvein', 96, 72, (c) => {
    c.strokeStyle = white(0.95);
    c.lineCap = 'round';
    for (let k = 0; k < 3; k++) {
      c.lineWidth = 2.4 - k * 0.5;
      c.beginPath();
      c.moveTo(6, 16 + k * 20);
      c.bezierCurveTo(28, -2 + k * 20, 48, 42 + k * 14, 70, 12 + k * 18);
      c.bezierCurveTo(80, 2 + k * 18, 88, 24 + k * 14, 92, 30 + k * 12);
      c.stroke();
    }
    c.lineWidth = 1.4;
    for (const [x, y] of [[30, 22], [56, 32], [40, 52], [72, 42]] as [number, number][]) {
      c.beginPath();
      c.arc(x, y, 3.2, 0, TAU);
      c.stroke();
    }
  });
  // lv_stripe — 斜向识别条带
  tex(scene, 'lv_stripe', 96, 72, (c) => {
    c.fillStyle = white(0.95);
    for (let i = -2; i < 7; i++) {
      c.save();
      c.translate(i * 18 - 4, 0);
      c.transform(1, 0, -0.5, 1, 0, 0);
      c.fillRect(0, 0, 7, 72);
      c.restore();
    }
  });
  // lv_hex — 六边形网格
  tex(scene, 'lv_hex', 96, 72, (c) => {
    c.strokeStyle = white(0.95);
    c.lineWidth = 1.8;
    const r = 9;
    for (let row = 0; row < 5; row++) {
      for (let col = 0; col < 6; col++) {
        const cx = col * 18 + (row % 2 ? 9 : 0);
        const cy = row * 15.5 + 6;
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
  });
  // lv_ring — 耐压壳同心环
  tex(scene, 'lv_ring', 96, 72, (c) => {
    c.strokeStyle = white(0.95);
    for (let k = 0; k < 4; k++) {
      c.lineWidth = 2.6 - k * 0.4;
      c.beginPath();
      c.ellipse(48, 36, 14 + k * 10, 9 + k * 7.5, 0, 0, TAU);
      c.stroke();
    }
    c.fillStyle = white(0.9);
    c.beginPath();
    c.arc(48, 36, 4.5, 0, TAU);
    c.fill();
  });
  // lv_prism — 棱面三角切面
  tex(scene, 'lv_prism', 96, 72, (c) => {
    c.strokeStyle = white(0.95);
    c.lineWidth = 2;
    for (let k = 0; k < 5; k++) {
      const x = 10 + k * 19;
      c.beginPath();
      c.moveTo(x, 10);
      c.lineTo(x + 17, 58);
      c.lineTo(x - 9, 58);
      c.closePath();
      c.stroke();
      c.beginPath();
      c.moveTo(x, 10);
      c.lineTo(x + 4, 58);
      c.stroke();
    }
  });
  // lv_crack — 焦黑隔热层上的发光裂纹
  tex(scene, 'lv_crack', 96, 72, (c) => {
    c.strokeStyle = white(0.95);
    c.lineCap = 'round';
    c.lineWidth = 2.2;
    for (let i = 0; i < 5; i++) {
      let x = 8 + i * 19;
      let y = 6 + (i % 2) * 10;
      c.beginPath();
      c.moveTo(x, y);
      for (let k = 0; k < 4; k++) {
        x += (i % 2 ? 1 : -1) * (3 + (k % 2) * 5);
        y += 14;
        c.lineTo(x, y);
      }
      c.stroke();
    }
    c.lineWidth = 1.2;
    c.beginPath();
    c.moveTo(6, 40);
    c.lineTo(30, 34);
    c.lineTo(54, 44);
    c.lineTo(90, 36);
    c.stroke();
  });
  // lv_circuit — 赛博电路走线
  tex(scene, 'lv_circuit', 96, 72, (c) => {
    c.strokeStyle = white(0.95);
    c.lineWidth = 2;
    const paths: number[][][] = [
      [[4, 16], [26, 16], [26, 34], [48, 34]],
      [[48, 34], [70, 34], [70, 14], [92, 14]],
      [[10, 56], [34, 56], [34, 44]],
      [[52, 56], [76, 56], [76, 46], [92, 46]],
      [[48, 34], [48, 64]],
    ];
    for (const pts of paths) {
      c.beginPath();
      pts.forEach(([x, y], i) => (i === 0 ? c.moveTo(x, y) : c.lineTo(x, y)));
      c.stroke();
    }
    c.fillStyle = white(1);
    for (const [x, y] of [[26, 16], [48, 34], [70, 14], [34, 56], [76, 56], [48, 64]] as [number, number][]) {
      c.beginPath();
      c.arc(x, y, 3.6, 0, TAU);
      c.fill();
    }
  });
  // lv_scan — 全息扫描线 + 线框
  tex(scene, 'lv_scan', 96, 72, (c) => {
    c.fillStyle = white(0.95);
    for (let y = 4; y < 72; y += 9) {
      c.fillRect(4, y, 88, 2.4);
    }
    c.strokeStyle = white(0.9);
    c.lineWidth = 2;
    c.strokeRect(5, 5, 86, 62);
    c.strokeStyle = gray(0.6, 0.9);
    c.beginPath();
    c.moveTo(5, 5);
    c.lineTo(91, 67);
    c.moveTo(91, 5);
    c.lineTo(5, 67);
    c.stroke();
  });

  /* ---------------- 8 张敌机生态叠加部件（白色 alpha，tint 染色） ---------------- */

  // en_eave — 飞檐护翼（绯红枫城）
  tex(scene, 'en_eave', 64, 22, (c) => {
    c.fillStyle = white(0.95);
    c.beginPath();
    c.moveTo(2, 16);
    c.quadraticCurveTo(10, 17, 16, 13);
    c.lineTo(32, 6);
    c.lineTo(48, 13);
    c.quadraticCurveTo(54, 17, 62, 16);
    c.lineTo(58, 20);
    c.quadraticCurveTo(48, 20, 42, 16);
    c.lineTo(32, 10);
    c.lineTo(22, 16);
    c.quadraticCurveTo(16, 20, 6, 20);
    c.closePath();
    c.fill();
    c.fillStyle = white(0.75);
    for (let i = 0; i < 5; i++) c.fillRect(22 + i * 5, 12 - Math.abs(i - 2) * 1.2, 3, 4);
  });
  // en_lamp — 暖灯核
  tex(scene, 'en_lamp', 26, 26, (c) => {
    const g = c.createRadialGradient(13, 13, 1, 13, 13, 12);
    g.addColorStop(0, white(1));
    g.addColorStop(0.35, white(0.8));
    g.addColorStop(0.7, white(0.25));
    g.addColorStop(1, white(0));
    c.fillStyle = g;
    c.beginPath();
    c.arc(13, 13, 12, 0, TAU);
    c.fill();
    c.strokeStyle = white(0.85);
    c.lineWidth = 1.4;
    c.beginPath();
    c.arc(13, 13, 6, 0, TAU);
    c.stroke();
  });
  // en_rivet — 装甲铆钉补片
  tex(scene, 'en_rivet', 40, 40, (c) => {
    c.strokeStyle = white(0.8);
    c.lineWidth = 1.6;
    c.strokeRect(6, 6, 28, 28);
    c.fillStyle = white(0.95);
    for (const [x, y] of [[10, 10], [30, 10], [10, 30], [30, 30], [20, 10], [10, 20], [30, 20], [20, 30]] as [number, number][]) {
      c.beginPath();
      c.arc(x, y, 1.9, 0, TAU);
      c.fill();
    }
    c.strokeStyle = white(0.4);
    c.beginPath();
    c.moveTo(14, 20);
    c.lineTo(26, 20);
    c.stroke();
  });
  // en_sonar — 声呐眼（深海）
  tex(scene, 'en_sonar', 34, 34, (c) => {
    c.strokeStyle = white(0.9);
    c.lineWidth = 1.6;
    for (let k = 0; k < 3; k++) {
      c.beginPath();
      c.arc(17, 20, 4 + k * 5, Math.PI * 1.12, Math.PI * 1.88);
      c.stroke();
    }
    c.fillStyle = white(0.95);
    c.beginPath();
    c.arc(17, 21, 3.4, 0, TAU);
    c.fill();
    c.strokeStyle = white(0.5);
    c.beginPath();
    c.arc(17, 21, 7.5, 0.3, 2.8);
    c.stroke();
  });
  // en_facet — 透明棱面晶盾
  tex(scene, 'en_facet', 56, 56, (c) => {
    c.translate(28, 28);
    c.strokeStyle = white(0.9);
    c.lineWidth = 1.8;
    const hex = (r: number) => {
      c.beginPath();
      for (let k = 0; k <= 6; k++) {
        const a = (k / 6) * TAU - Math.PI / 2;
        const x = Math.cos(a) * r;
        const y = Math.sin(a) * r;
        if (k === 0) c.moveTo(x, y); else c.lineTo(x, y);
      }
      c.stroke();
    };
    hex(25);
    hex(15);
    c.strokeStyle = white(0.55);
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * TAU - Math.PI / 2;
      c.beginPath();
      c.moveTo(Math.cos(a) * 15, Math.sin(a) * 15);
      c.lineTo(Math.cos(a) * 25, Math.sin(a) * 25);
      c.stroke();
    }
    c.fillStyle = white(0.16);
    c.beginPath();
    c.arc(0, 0, 15, 0, TAU);
    c.fill();
  });
  // en_tendril — 触须尾（生物 / 雨林）
  tex(scene, 'en_tendril', 40, 40, (c) => {
    c.strokeStyle = white(0.9);
    c.lineCap = 'round';
    for (const [x0, bend, w] of [[8, -8, 2.6], [20, 6, 3], [32, -5, 2.2]] as [number, number, number][]) {
      c.lineWidth = w;
      c.beginPath();
      c.moveTo(x0, 4);
      c.bezierCurveTo(x0 + bend, 16, x0 - bend, 26, x0 + bend * 0.6, 38);
      c.stroke();
    }
    c.fillStyle = white(0.85);
    c.beginPath();
    c.ellipse(20, 6, 13, 5, 0, 0, TAU);
    c.fill();
  });
  // en_scan — 扫描线线框（都市 / 矩阵）
  tex(scene, 'en_scan', 60, 52, (c) => {
    c.strokeStyle = white(0.85);
    c.lineWidth = 1.6;
    c.strokeRect(6, 8, 48, 38);
    c.fillStyle = white(0.55);
    for (let y = 12; y < 44; y += 6) c.fillRect(8, y, 44, 1.4);
    c.fillStyle = white(0.95);
    c.fillRect(6, 8, 12, 2.4);
    c.fillRect(42, 43.6, 12, 2.4);
  });
  // en_spore — 脉冲红囊（生物）
  tex(scene, 'en_spore', 30, 30, (c) => {
    const g = c.createRadialGradient(13, 12, 1, 15, 15, 13);
    g.addColorStop(0, white(1));
    g.addColorStop(0.5, white(0.7));
    g.addColorStop(1, white(0.08));
    c.fillStyle = g;
    c.beginPath();
    c.arc(15, 15, 13, 0, TAU);
    c.fill();
    c.strokeStyle = white(0.85);
    c.lineWidth = 1.3;
    c.beginPath();
    c.arc(15, 15, 9, 0, TAU);
    c.stroke();
    c.fillStyle = white(1);
    c.beginPath();
    c.arc(11.4, 11, 2, 0, TAU);
    c.fill();
  });
}
