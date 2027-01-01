#!/usr/bin/env node
/**
 * Karman Breach user-asset prep (run before npm run hd:pipeline)
 *
 * Takes the raw style sheet images from the maintainer's asset folder and
 * produces pipeline-ready inputs under public/assets/hd/_raw/:
 *
 *   1. 9 stage maps  -> terrain/<stageId>_near.png
 *      Maps are scaled to 1080 px wide, then vertical-mirror-tiled to exactly
 *      1080x1920 so the pipeline's cover-crop becomes an identity pass and the
 *      map keeps its original composition scale (no 3.16x zoom). Mirror
 *      stacking keeps vertical tiling C0-seamless; L3 ground layers never
 *      drift horizontally, so horizontal edges never wrap on screen.
 *      Each map's average Rec.709 luminance is measured to drive the
 *      bright/dark player-skin variant table (src/core/HdPlayerSkin.ts).
 *
 *   2. Fighter + capital-ship renders -> player.png / player_dark.png /
 *      boss_ironclad.png (rotated nose-up) / boss_omega.png
 *
 *   3. Style reference sheets -> public/assets/hd/_reference/
 *
 * Zero new dependencies: uses playwright-core with local Chrome/Edge.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HD_DIR = path.join(ROOT, 'public', 'assets', 'hd');
const RAW_DIR = path.join(HD_DIR, '_raw');
const REF_DIR = path.join(HD_DIR, '_reference');

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter(Boolean);

/** Source image number (微信图片_..._<N>_5.ext) -> purpose. */
const TERRAIN_MAP = {
  469: 'stage1_desert',
  470: 'stage2_jungle',
  471: 'stage3_base',
  472: 'stage4_ocean',
  473: 'stage5_arctic',
  474: 'stage6_volcano',
  475: 'stage7_city',
  476: 'stage8_space',
  477: 'stageEX_sky',
};
const SHIP_MAP = {
  478: { out: 'player.png' },
  479: { out: 'player_dark.png' },
  480: { out: 'boss_ironclad.png', rotateDeg: -45 },
  481: { out: 'boss_omega.png' },
};
const REFERENCE_MAP = {
  482: 'weapon-styles.jpg',
  483: 'enemy-styles.jpg',
};

const TERRAIN_W = 1080;
const TERRAIN_H = 1920;

function findSource(dir, num) {
  const hit = fs.readdirSync(dir).find((f) => {
    const m = f.match(/_(\d+)_\d+\.(?:jpg|jpeg|png|webp)$/i);
    return m && Number(m[1]) === num;
  });
  return hit ? path.join(dir, hit) : null;
}

function findChrome() {
  const found = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
  if (!found) throw new Error('No Chrome/Edge executable found. Set CHROME_PATH.');
  return found;
}

const PAGE_TOOLS = `(() => {
  function loadBitmap(dataUrl) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('decode failed'));
      img.src = dataUrl;
    });
  }
  function makeCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    return c;
  }
  function toPngB64(canvas) {
    return canvas.toDataURL('image/png').split(',')[1];
  }
  /**
   * Scale to outW wide, then vertical-mirror-stack until outH is filled.
   * Uses a 4-tile palindrome (map, flip, map, flip) and symmetric center crop:
   * row y == row (stackH-1-y) holds for the whole stack, so cropping a
   * symmetric window keeps topRow == bottomRow and the in-game vertical wrap
   * seam disappears entirely. Internal mirror boundaries are C0 by
   * construction.
   */
  function mirrorTile(img, outW, outH) {
    const scale = outW / img.naturalWidth;
    const tileH = Math.max(1, Math.round(img.naturalHeight * scale));
    let tiles = Math.max(2, Math.ceil(outH / tileH) + 1);
    if (tiles % 2 === 1) tiles++; // even tile count -> palindromic stack
    const stackH = tiles * tileH;
    const stack = makeCanvas(outW, stackH);
    const sctx = stack.getContext('2d');
    sctx.imageSmoothingQuality = 'high';
    for (let i = 0; i < tiles; i++) {
      const y = i * tileH;
      sctx.save();
      if (i % 2 === 1) {
        sctx.translate(0, y + tileH);
        sctx.scale(1, -1);
        sctx.drawImage(img, 0, 0, outW, tileH);
      } else {
        sctx.drawImage(img, 0, y, outW, tileH);
      }
      sctx.restore();
    }
    // Symmetric center crop to outH -> top row content == bottom row content.
    const top = Math.round((stackH - outH) / 2);
    const canvas = makeCanvas(outW, outH);
    canvas.getContext('2d').drawImage(stack, 0, top, outW, outH, 0, 0, outW, outH);
    return { canvas, tileH };
  }
  function rotateToNoseUp(img, deg) {
    const rad = (deg * Math.PI) / 180;
    const diag = Math.ceil(Math.hypot(img.naturalWidth, img.naturalHeight));
    const canvas = makeCanvas(diag, diag);
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.translate(diag / 2, diag / 2);
    ctx.rotate(rad);
    ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
    return canvas;
  }
  /**
   * Black-background ship renders carry faint noise specks; keep only the
   * largest bright 8-connected blob (the ship) and crop to it with padding so
   * the downstream pipeline cutout + bbox crop are clean and nose-centered.
   */
  function keepLargestBlobAndCrop(imgOrCanvas) {
    let canvas = imgOrCanvas;
    if (typeof canvas.getContext !== 'function') {
      canvas = makeCanvas(imgOrCanvas.naturalWidth, imgOrCanvas.naturalHeight);
      canvas.getContext('2d').drawImage(imgOrCanvas, 0, 0);
    }
    const w = canvas.width, h = canvas.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const img = ctx.getImageData(0, 0, w, h);
    const d = img.data;
    const n = w * h;
    const bright = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const p = i * 4;
      bright[i] = 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2] > 16 ? 1 : 0;
    }
    const label = new Int32Array(n).fill(-1);
    const stack = new Int32Array(n);
    let best = -1, bestSize = 0, comp = 0;
    for (let s = 0; s < n; s++) {
      if (!bright[s] || label[s] >= 0) continue;
      let head = 0, tail = 0, size = 0;
      stack[tail++] = s; label[s] = comp;
      while (head < tail) {
        const idx = stack[head++];
        size++;
        const x = idx % w, y = (idx - x) / w;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx, ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
            const ni = ny * w + nx;
            if (bright[ni] && label[ni] < 0) { label[ni] = comp; stack[tail++] = ni; }
          }
        }
      }
      if (size > bestSize) { bestSize = size; best = comp; }
      comp++;
    }
    if (best < 0) return canvas;
    let minX = w, minY = h, maxX = -1, maxY = -1;
    for (let i = 0; i < n; i++) {
      const p = i * 4;
      if (label[i] !== best) { d[p] = 0; d[p + 1] = 0; d[p + 2] = 0; d[p + 3] = 255; continue; }
      const x = i % w, y = (i - x) / w;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    const pad = Math.max(4, Math.round(Math.max(maxX - minX, maxY - minY) * 0.03));
    const cw = Math.min(w, maxX - minX + 1 + pad * 2);
    const ch = Math.min(h, maxY - minY + 1 + pad * 2);
    const out = makeCanvas(cw, ch);
    out.getContext('2d').drawImage(canvas, Math.max(0, minX - pad), Math.max(0, minY - pad), cw, ch, 0, 0, cw, ch);
    return out;
  }
  /** Average Rec.709 luminance 0..1 plus stddev (exposure robustness check). */
  function luminance(img) {
    const w = img.naturalWidth, h = img.naturalHeight;
    const c = makeCanvas(Math.min(w, 512), Math.min(h, 512));
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, c.width, c.height);
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    let sum = 0, sum2 = 0;
    const n = c.width * c.height;
    for (let i = 0; i < n; i++) {
      const p = i * 4;
      const l = (0.2126 * d[p] + 0.7152 * d[p + 1] + 0.0722 * d[p + 2]) / 255;
      sum += l; sum2 += l * l;
    }
    const mean = sum / n;
    return { mean, std: Math.sqrt(Math.max(0, sum2 / n - mean * mean)) };
  }
  return { loadBitmap, mirrorTile, rotateToNoseUp, keepLargestBlobAndCrop, luminance, toPngB64 };
})()`;

async function main() {
  const srcDir = process.argv[2] || path.join(ROOT, '地图及战机、敌舰、武器样式');
  const terrainOnly = process.argv.includes('--terrain-only');
  if (!fs.existsSync(srcDir)) {
    console.error(`Source asset folder not found: ${srcDir}`);
    console.error('Usage: node scripts/prep-user-assets.mjs [assetFolder]');
    process.exitCode = 1;
    return;
  }
  fs.mkdirSync(path.join(RAW_DIR, 'terrain'), { recursive: true });
  fs.mkdirSync(REF_DIR, { recursive: true });

  const browser = await chromium.launch({
    executablePath: findChrome(),
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  const page = await browser.newPage();
  await page.goto('about:blank');
  await page.evaluate((src) => {
    Object.assign(window, eval(src));
  }, PAGE_TOOLS);

  const mimeOf = (f) => (/\.png$/i.test(f) ? 'image/png' : /\.webp$/i.test(f) ? 'image/webp' : 'image/jpeg');

  // ---- 1. stage maps -> mirror-tiled 1080x1920 terrain + luminance report ----
  console.log('== Stage terrain ==');
  const lumaRows = [];
  for (const [num, stageId] of Object.entries(TERRAIN_MAP)) {
    const src = findSource(srcDir, Number(num));
    if (!src) {
      console.error(`  MISSING source for ${stageId} (#${num})`);
      process.exitCode = 1;
      continue;
    }
    const buf = fs.readFileSync(src);
    const payload = await page.evaluate(
      async ([dataUrl]) => {
        const img = await window.loadBitmap(dataUrl);
        const luma = window.luminance(img);
        const tiled = window.mirrorTile(img, 1080, 1920);
        return { png: window.toPngB64(tiled.canvas), tileH: tiled.tileH, luma, srcW: img.naturalWidth, srcH: img.naturalHeight };
      },
      [`data:${mimeOf(src)};base64,${buf.toString('base64')}`],
    );
    const out = path.join(RAW_DIR, 'terrain', `${stageId}_near.png`);
    fs.writeFileSync(out, Buffer.from(payload.png, 'base64'));
    const kb = Math.round(fs.statSync(out).size / 102.4) / 10;
    lumaRows.push({ stageId, mean: payload.luma.mean, std: payload.luma.std });
    console.log(
      `  ${stageId}_near.png | src ${payload.srcW}x${payload.srcH} tileH ${payload.tileH} -> 1080x1920 | raw ${kb}KB | luma ${payload.luma.mean.toFixed(3)} ±${payload.luma.std.toFixed(3)}`,
    );
  }

  // Bright/dark classification (threshold printed for the skin table).
  const bright = lumaRows.filter((r) => r.mean >= 0.45).map((r) => r.stageId);
  const dark = lumaRows.filter((r) => r.mean < 0.45).map((r) => r.stageId);
  console.log(`\n  BRIGHT maps (blue/white fighter): ${bright.join(', ') || '—'}`);
  console.log(`  DARK maps (red/gray fighter):     ${dark.join(', ') || '—'}`);

  // ---- 2. ships (copy through; rotate boss_ironclad nose-up) ----
  if (terrainOnly) {
    console.log('\n(--terrain-only: ships step skipped, existing _raw ships kept)');
  } else {
    console.log('\n== Ships ==');
    for (const [num, spec] of Object.entries(SHIP_MAP)) {
    const src = findSource(srcDir, Number(num));
    if (!src) {
      console.error(`  MISSING source #${num}`);
      process.exitCode = 1;
      continue;
    }
    const buf = fs.readFileSync(src);
    let pngB64;
    let dims = '';
    if (spec.rotateDeg) {
      const payload = await page.evaluate(
        async ([dataUrl, deg]) => {
          const img = await window.loadBitmap(dataUrl);
          const canvas = window.keepLargestBlobAndCrop(window.rotateToNoseUp(img, deg));
          return { png: window.toPngB64(canvas), w: canvas.width, h: canvas.height };
        },
        [`data:${mimeOf(src)};base64,${buf.toString('base64')}`, spec.rotateDeg],
      );
      pngB64 = payload.png;
      dims = `rotated ${spec.rotateDeg}° -> ${payload.w}x${payload.h}`;
    } else {
      const payload = await page.evaluate(
        async ([dataUrl]) => {
          const img = await window.loadBitmap(dataUrl);
          const canvas = window.keepLargestBlobAndCrop(img);
          return { png: window.toPngB64(canvas), w: canvas.width, h: canvas.height };
        },
        [`data:${mimeOf(src)};base64,${buf.toString('base64')}`],
      );
      pngB64 = payload.png;
      dims = `blob-cleaned -> ${payload.w}x${payload.h}`;
    }
    const out = path.join(RAW_DIR, spec.out);
    fs.writeFileSync(out, Buffer.from(pngB64, 'base64'));
    console.log(`  ${spec.out} | ${dims}`);
    }
  }

  // ---- 3. reference sheets ----
  console.log('\n== Reference sheets ==');
  for (const [num, name] of Object.entries(REFERENCE_MAP)) {
    const src = findSource(srcDir, Number(num));
    if (!src) continue;
    fs.copyFileSync(src, path.join(REF_DIR, name));
    console.log(`  _reference/${name}`);
  }

  await browser.close();
  console.log('\nDone. Next: npm run hd:pipeline');
}

main().catch((err) => {
  console.error(`prep failed: ${err?.stack || err}`);
  process.exitCode = 1;
});
