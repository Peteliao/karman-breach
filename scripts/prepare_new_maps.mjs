#!/usr/bin/env node
/**
 * Karman Breach — 新增 6 关地图转换管线 (npm run prep:newmaps)
 *
 * 读取 raw_maps/{stageId}.{png,jpg,jpeg,webp}（16:9 横图原图），严禁直接拉伸：
 *   1. 竖屏无缝适配
 *      - rotate 组 (matrix / autumn / biomech)：顺时针旋转 90° 后等比 cover 到 720×1280；
 *      - crop   组 (abyss / crystal / horizon)：等比放大到高 960 后居中裁切 540×960，
 *        保留原始构图比例（零拉伸）。
 *      两种模式都对底部 12% 区域做余弦镜像羽化（mirror-fold cosine feather），
 *      使首尾像素行 C0 连续，配合 TileSprite 竖向循环滚动无接缝。
 *   2. 敌弹可读性校色（压暗 / 去饱和 / 水晶关冷紫暗角）
 *   3. 输出 WebP 扩散贴图 terrain/{stageId}.webp（自适应 q 68~82，目标 180~380 KB）
 *      + Sobel 切线空间法线贴图 terrain/{stageId}_n.webp
 *   4. 登记到 public/assets/hd/manifest.json（HD 由 Workbox runtimeCaching 按关缓存，
 *      被 globIgnores 排除在预缓存之外）
 *
 * 零新增 npm 依赖：通过 playwright-core 驱动本机 Chrome/Edge 的 canvas 编解码。
 * 当 HD 贴图缺失时游戏自动回退到 BackgroundArt.ts 的程序化底图。
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RAW_DIR = path.join(ROOT, 'raw_maps');
const HD_DIR = path.join(ROOT, 'public', 'assets', 'hd');
const TERRAIN_DIR = path.join(HD_DIR, 'terrain');
const MANIFEST_PATH = path.join(HD_DIR, 'manifest.json');

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter(Boolean);

export const NEW_MAP_SPECS = [
  {
    id: 'stage_autumn',
    terrainKey: 'sAUT_near',
    mode: 'rotate',
    outW: 720,
    outH: 1280,
    grade: { darken: 0.70, desat: 0.25, vignette: { color: [70, 16, 26], strength: 0.22 } },
    note: '绯红枫城：压暗 30% / 去饱和 25%，粗深色描边敌弹背景',
  },
  {
    id: 'stage_abyss',
    terrainKey: 'sABY_near',
    mode: 'crop',
    outW: 720,
    outH: 1280,
    grade: { darken: 0.84, desat: 0.08, vignette: { color: [4, 18, 28], strength: 0.2 } },
    note: '荧光深海：压暗 16%，保持深邃荧光反差',
  },
  {
    id: 'stage_crystal',
    terrainKey: 'sCRY_near',
    mode: 'crop',
    outW: 720,
    outH: 1280,
    grade: { darken: 0.62, desat: 0.32, vignette: { color: [74, 36, 140], strength: 0.46 } },
    note: '棱镜水晶：压暗 38% / 去饱和 32% + 冷紫暗角',
  },
  {
    id: 'stage_biomech',
    terrainKey: 'sBIO_near',
    mode: 'rotate',
    outW: 720,
    outH: 1280,
    grade: { darken: 0.76, desat: 0.16, vignette: { color: [18, 34, 22], strength: 0.24 } },
    note: '异星生物机械：压暗 24%，突出青色/酸绿敌弹',
  },
  {
    id: 'stage_horizon',
    terrainKey: 'sHOR_near',
    mode: 'crop',
    outW: 720,
    outH: 1280,
    grade: { darken: 0.78, desat: 0.14, vignette: { color: [4, 14, 30], strength: 0.26 } },
    note: '戴森环黑洞：压暗 22%，沉降吸积盘高光',
  },
  {
    id: 'stage_matrix',
    terrainKey: 'sMTX_near',
    mode: 'rotate',
    outW: 720,
    outH: 1280,
    grade: { darken: 0.80, desat: 0.10, vignette: { color: [12, 4, 30], strength: 0.26 } },
    note: 'AI 导演矩阵：压暗 20%，衬托洋红/金黄弹幕',
  },
];

const FEATHER_RATIO = 0.12;
const TARGET_MIN = 180 * 1024;
const TARGET_MAX = 380 * 1024;
const Q_MAX = 82;
const Q_MIN = 68;

function findSource(id) {
  for (const ext of ['.png', '.jpg', '.jpeg', '.webp']) {
    const p = path.join(RAW_DIR, `${id}${ext}`);
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function findChrome() {
  const exe = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
  if (!exe) throw new Error('未找到 Chrome/Edge 可执行文件，请设置 CHROME_PATH');
  return exe;
}

/** 在浏览器内执行的图像处理管线（返回扩散贴图与法线贴图的 dataURL）。 */
async function processInPage(page, srcDataUrl, spec) {
  return page.evaluate(async ({ dataUrl, spec: s }) => {
    const img = new Image();
    img.src = dataUrl;
    await img.decode();
    const W = s.outW;
    const H = s.outH;
    const B = Math.max(8, Math.round(H * 0.12));

    // ---- 1. 等比 cover 绘制（rotate 组旋转 90°，crop 组居中裁切，零拉伸）----
    const base = document.createElement('canvas');
    base.width = W;
    base.height = H;
    const bctx = base.getContext('2d', { willReadFrequently: true });
    bctx.imageSmoothingEnabled = true;
    bctx.imageSmoothingQuality = 'high';
    if (s.mode === 'rotate') {
      // 顺时针 90°: 源图 (sw, sh) -> 中间画布 (sh, sw)，再等比 cover 到 W×H
      const rot = document.createElement('canvas');
      rot.width = img.naturalHeight;
      rot.height = img.naturalWidth;
      const rctx = rot.getContext('2d');
      rctx.imageSmoothingEnabled = true;
      rctx.imageSmoothingQuality = 'high';
      rctx.translate(rot.width / 2, rot.height / 2);
      rctx.rotate(Math.PI / 2);
      rctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
      const scale = Math.max(W / rot.width, H / rot.height);
      const dw = rot.width * scale;
      const dh = rot.height * scale;
      bctx.drawImage(rot, (W - dw) / 2, (H - dh) / 2, dw, dh);
    } else {
      const scale = Math.max(W / img.naturalWidth, H / img.naturalHeight);
      const dw = img.naturalWidth * scale;
      const dh = img.naturalHeight * scale;
      bctx.drawImage(img, (W - dw) / 2, (H - dh) / 2, dw, dh);
    }

    const imgData = bctx.getImageData(0, 0, W, H);
    const d = imgData.data;

    // ---- 2. 校色：压暗 / 去饱和 / 冷色暗角 ----
    const g = s.grade;
    const dsat = g.desat ?? 0;
    const dark = g.darken ?? 1;
    const vig = g.vignette;
    const cx = W / 2;
    const cy = H / 2;
    const maxR = Math.hypot(cx, cy);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const p = (y * W + x) * 4;
        let r = d[p];
        let gr = d[p + 1];
        let b = d[p + 2];
        const lum = 0.299 * r + 0.587 * gr + 0.114 * b;
        r = lum + (r - lum) * (1 - dsat);
        gr = lum + (gr - lum) * (1 - dsat);
        b = lum + (b - lum) * (1 - dsat);
        r *= dark;
        gr *= dark;
        b *= dark;
        if (vig) {
          const dist = Math.hypot(x - cx, y - cy) / maxR;
          const t = Math.max(0, Math.min(1, (dist - 0.52) / 0.48));
          const v = t * t * (3 - 2 * t) * vig.strength;
          // 暗角：向指定色调压暗混合（冷紫暗角 / 深海暗角）
          r = r * (1 - v) + vig.color[0] * v;
          gr = gr * (1 - v) + vig.color[1] * v;
          b = b * (1 - v) + vig.color[2] * v;
        }
        const grain = (Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1;
        const gv = (grain - Math.floor(grain) - 0.5) * (s.grain ?? 13);
        d[p] = Math.max(0, Math.min(255, r + gv));
        d[p + 1] = Math.max(0, Math.min(255, gr + gv));
        d[p + 2] = Math.max(0, Math.min(255, b + gv));
      }
    }

    // ---- 3. 底部 12% 余弦镜像羽化（首尾行 C0 连续，竖向循环无接缝）----
    const src = new Uint8ClampedArray(d);
    for (let y = H - B; y < H; y++) {
      const t = (y - (H - B)) / (B - 1);
      const w = 0.5 - 0.5 * Math.cos(Math.PI * t);
      const my = H - 1 - y; // 镜像回顶部（H-1 -> 0）
      const p = y * W * 4;
      const q = my * W * 4;
      for (let x = 0; x < W * 4; x++) {
        d[p + x] = src[p + x] * (1 - w) + src[q + x] * w;
      }
    }
    bctx.putImageData(imgData, 0, 0);

    // 量化检查：首行与末行通道平均绝对差（越小越无缝）
    const seamDiff = (() => {
      let sum = 0;
      let n = 0;
      for (let x = 0; x < W; x++) {
        for (let c = 0; c < 3; c++) {
          sum += Math.abs(d[x * 4 + c] - d[((H - 1) * W + x) * 4 + c]);
          n++;
        }
      }
      return sum / n;
    })();

    // ---- 4. 自适应质量编码扩散贴图 ----
    const toBlob = (canvas, q) =>
      new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), 'image/webp', q));
    let quality = 0.82;
    let diffuseBlob = await toBlob(base, quality);
    // 从 q=82 向下微调：优先落入 180~380KB，超过上限则继续降 q（不低于 68）
    while (diffuseBlob && diffuseBlob.size > 380 * 1024 && quality > 0.68) {
      quality = Math.max(0.68, quality - 0.03);
      diffuseBlob = await toBlob(base, quality);
    }
    const diffuseUrl = await new Promise((resolve) => {
      const fr = new FileReader();
      fr.onload = () => resolve(fr.result);
      fr.readAsDataURL(diffuseBlob);
    });

    // ---- 5. Sobel 切线空间法线贴图（wrap 竖直方向保证滚动无缝）----
    const lum = new Float32Array(W * H);
    for (let i = 0, p = 0; i < W * H; i++, p += 4) {
      lum[i] = 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2];
    }
    const nCanvas = document.createElement('canvas');
    nCanvas.width = W;
    nCanvas.height = H;
    const nctx = nCanvas.getContext('2d');
    const nImg = nctx.createImageData(W, H);
    const o = nImg.data;
    const strength = 2.6;
    const k = strength / 255;
    const xm = (x) => Math.max(0, Math.min(W - 1, x));
    const ym = (y) => ((y % H) + H) % H;
    for (let y = 0; y < H; y++) {
      const y0 = ym(y - 1);
      const y1 = ym(y + 1);
      for (let x = 0; x < W; x++) {
        const x0 = xm(x - 1);
        const x1 = xm(x + 1);
        const tl = lum[y0 * W + x0];
        const tc = lum[y0 * W + x];
        const tr = lum[y0 * W + x1];
        const ml = lum[y * W + x0];
        const mr = lum[y * W + x1];
        const bl = lum[y1 * W + x0];
        const bc = lum[y1 * W + x];
        const br = lum[y1 * W + x1];
        const gx = (tr + 2 * mr + br - (tl + 2 * ml + bl)) / 8;
        const gy = (bl + 2 * bc + br - (tl + 2 * tc + tr)) / 8;
        const nx = -gx * k;
        const ny = gy * k;
        const inv = 1 / Math.sqrt(nx * nx + ny * ny + 1);
        const p = (y * W + x) * 4;
        o[p] = Math.round((nx * inv * 0.5 + 0.5) * 255);
        o[p + 1] = Math.round((ny * inv * 0.5 + 0.5) * 255);
        o[p + 2] = Math.round((inv * 0.5 + 0.5) * 255);
        o[p + 3] = 255;
      }
    }
    nctx.putImageData(nImg, 0, 0);
    const normalBlob = await toBlob(nCanvas, 0.82);
    const normalUrl = await new Promise((resolve) => {
      const fr = new FileReader();
      fr.onload = () => resolve(fr.result);
      fr.readAsDataURL(normalBlob);
    });

    return {
      diffuseUrl,
      normalUrl,
      diffuseSize: diffuseBlob.size,
      normalSize: normalBlob.size,
      quality: Math.round(quality * 100),
      seamDiff,
      width: W,
      height: H,
    };
  }, { dataUrl: srcDataUrl, spec });
}

function dataUrlToBuffer(url) {
  const i = url.indexOf(',');
  return Buffer.from(url.slice(i + 1), 'base64');
}

async function main() {
  if (!fs.existsSync(MANIFEST_PATH)) throw new Error(`缺少 ${MANIFEST_PATH}`);
  fs.mkdirSync(TERRAIN_DIR, { recursive: true });
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  manifest.terrain = manifest.terrain ?? {};

  const browser = await chromium.launch({ executablePath: findChrome(), headless: true });
  const page = await browser.newPage();
  const report = [];
  let failed = false;

  for (const spec of NEW_MAP_SPECS) {
    const srcPath = findSource(spec.id);
    if (!srcPath) {
      console.error(`MISSING | ${spec.id} (raw_maps/${spec.id}.(png|jpg|jpeg|webp))`);
      failed = true;
      continue;
    }
    const mime = /\.png$/i.test(srcPath) ? 'image/png' : /\.webp$/i.test(srcPath) ? 'image/webp' : 'image/jpeg';
    const srcDataUrl = `data:${mime};base64,${fs.readFileSync(srcPath).toString('base64')}`;
    let res = await processInPage(page, srcDataUrl, spec);
    // 目标 180~380 KB：若压暗后体积偏小，适度提高胶片颗粒（提升细节/抗色带）再编码
    let grainBoost = 13;
    while (res.diffuseSize < TARGET_MIN && grainBoost < 44) {
      grainBoost += 8;
      res = await processInPage(page, srcDataUrl, { ...spec, grain: grainBoost });
    }
    const diffusePath = path.join(TERRAIN_DIR, `${spec.id}.webp`);
    const normalPath = path.join(TERRAIN_DIR, `${spec.id}_n.webp`);
    fs.writeFileSync(diffusePath, dataUrlToBuffer(res.diffuseUrl));
    fs.writeFileSync(normalPath, dataUrlToBuffer(res.normalUrl));

    // 登记到 manifest（键名与阶段主题 layers 的 baseKey 完全一致）
    manifest.terrain[spec.id] = {
      [spec.terrainKey]: {
        url: `terrain/${spec.id}.webp`,
        normalMap: `terrain/${spec.id}_n.webp`,
      },
    };

    const kb = (res.diffuseSize / 1024).toFixed(1);
    const nkb = (res.normalSize / 1024).toFixed(1);
    const inBudget = res.diffuseSize <= TARGET_MAX;
    if (!inBudget) failed = true;
    report.push({
      id: spec.id,
      mode: spec.mode,
      size: `${res.width}x${res.height}`,
      q: res.quality,
      diffuseKB: Number(kb),
      normalKB: Number(nkb),
      seamDiff: Number(res.seamDiff.toFixed(2)),
      budgetOK: inBudget,
    });
    console.log(
      `${inBudget ? 'OK  ' : 'OVER'} | ${spec.id.padEnd(14)} | ${spec.mode.padEnd(6)} ${res.width}x${res.height} q${res.quality} | ` +
      `diffuse ${kb} KB (${res.diffuseSize >= TARGET_MIN ? 'in' : 'below'} 180~380KB) | normal ${nkb} KB | seamΔ ${res.seamDiff.toFixed(2)}`,
    );
  }

  await browser.close();
  fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2) + '\n');
  fs.writeFileSync(path.join(ROOT, 'qa', 'new_maps_report.json'), JSON.stringify({ generatedAt: new Date().toISOString(), report }, null, 2));
  console.log(`manifest updated: ${MANIFEST_PATH}`);
  if (failed) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
