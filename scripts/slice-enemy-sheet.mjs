#!/usr/bin/env node
/**
 * Slice the maintainer's enemy-style sheet (blueprint background, 6x4 grid)
 * into per-cell cutout PNGs for the HD enemy hot-plug system.
 *
 * Modes:
 *   node scripts/slice-enemy-sheet.mjs probe   -> _probe/ contact sheet + raw cells
 *   node scripts/slice-enemy-sheet.mjs emit    -> _raw/e_*.png for the HD pipeline
 *
 * Per cell: sample the background from the cell's border ring, flood from the
 * border inward with a color-distance threshold (background + grid lines are
 * border-connected), feather the boundary, crop to alpha bbox.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HD_DIR = path.join(ROOT, 'public', 'assets', 'hd');
const RAW_DIR = path.join(HD_DIR, '_raw');
const PROBE_DIR = path.join(HD_DIR, '_probe');

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
].filter(Boolean);

const MODE = process.argv[2] === 'emit' ? 'emit' : 'probe';

/** Final cell -> enemy texture key mapping (row, col). Verified on the probe sheet. */
const CELL_MAP = [
  [
    { r: 0, c: 0, key: 'e_scout' },
    { r: 0, c: 1, key: 'e_interceptor' },
    { r: 0, c: 2, key: 'e_drone' },
    { r: 0, c: 3, key: 'e_bomber' },
    { r: 0, c: 4, key: 'e_gunship' },
    { r: 0, c: 5, key: 'e_transport' },
  ],
  [
    { r: 1, c: 0, key: 'e_stealth' },
    { r: 1, c: 1, key: 'e_blitz' },
    { r: 1, c: 3, key: 'e_runwayPlane' },
    { r: 1, c: 4, key: 'e_tank' },
  ],
  [
    { r: 2, c: 1, key: 'e_turret' },
    { r: 2, c: 2, key: 'e_hiddenTurret' },
    { r: 2, c: 2, key: 'e_hiddenTurret_awake' },
    { r: 2, c: 5, key: 'e_energyTower' },
  ],
  [
    { r: 3, c: 0, key: 'e_fortress' },
    { r: 3, c: 1, key: 'e_missileTruck' },
    { r: 3, c: 2, key: 'e_laserEmitter' },
    { r: 3, c: 3, key: 'e_oilTank' },
    { r: 3, c: 4, key: 'e_valve' },
    { r: 3, c: 5, key: 'e_commTower' },
  ],
];

function findChrome() {
  const found = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
  if (!found) throw new Error('No Chrome/Edge found. Set CHROME_PATH.');
  return found;
}

function findSource(dir) {
  const hit = fs.readdirSync(dir).find((f) => {
    const m = f.match(/_(\d+)_\d+\.(?:jpg|jpeg|png|webp)$/i);
    return m && Number(m[1]) === 483;
  });
  if (!hit) throw new Error('Sheet #483 not found in ' + dir);
  return path.join(dir, hit);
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
  /**
   * Cut one grid cell out of the sheet: border-connected background removal
   * against a locally sampled background color, feathered boundary.
   */
  function cutCell(img, cx, cy, cw, ch, opts) {
    const inset = opts.inset || 2;
    const c = makeCanvas(cw - inset * 2, ch - inset * 2);
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, cx + inset, cy + inset, cw - inset * 2, ch - inset * 2, 0, 0, cw - inset * 2, ch - inset * 2);
    const w = c.width, h = c.height;
    const im = ctx.getImageData(0, 0, w, h);
    const d = im.data;
    // background color = average of the cell's border ring (robust enough:
    // vehicles rarely touch the ring after inset)
    let br = 0, bg = 0, bb = 0, bn = 0;
    const ring = (x, y) => {
      const p = (y * w + x) * 4;
      if (d[p + 3] === 0) return;
      br += d[p]; bg += d[p + 1]; bb += d[p + 2]; bn++;
    };
    for (let x = 0; x < w; x++) { ring(x, 0); ring(x, h - 1); }
    for (let y = 0; y < h; y++) { ring(0, y); ring(w - 1, y); }
    if (!bn) return { canvas: c, removed: 0 };
    br /= bn; bg /= bn; bb /= bn;
    const isBg = (p) => {
      const dr = d[p] - br, dg = d[p + 1] - bg, db = d[p + 2] - bb;
      return (dr * dr + dg * dg + db * db) <= opts.threshSq;
    };
    const visited = new Uint8Array(w * h);
    const queue = new Int32Array(w * h);
    let head = 0, tail = 0;
    const seed = (x, y) => {
      const idx = y * w + x;
      if (!visited[idx] && isBg(idx * 4)) { visited[idx] = 1; queue[tail++] = idx; }
    };
    for (let x = 0; x < w; x++) { seed(x, 0); seed(x, h - 1); }
    for (let y = 0; y < h; y++) { seed(0, y); seed(w - 1, y); }
    while (head < tail) {
      const idx = queue[head++];
      const x = idx % w, y = (idx - x) / w;
      if (x > 0) seed(x - 1, y);
      if (x + 1 < w) seed(x + 1, y);
      if (y > 0) seed(x - w, y);
      if (y + 1 < w * 0 + h) seed(x + w, y);
    }
    for (let i = 0; i < w * h; i++) {
      const p = i * 4;
      if (visited[i]) { d[p + 3] = 0; continue; }
      const x = i % w, y = (i - x) / w;
      const nearBg = (x > 0 && visited[i - 1]) || (x + 1 < w && visited[i + 1]) ||
                     (y > 0 && visited[i - w]) || (y + 1 < h && visited[i + w]);
      if (nearBg && opts.feather > 0) {
        const dr = d[p] - br, dg = d[p + 1] - bg, db = d[p + 2] - bb;
        const dist = Math.sqrt(dr * dr + dg * dg + db * db);
        const t = Math.max(0, Math.min(1, (dist - opts.thresh) / opts.feather));
        d[p + 3] = Math.round(d[p + 3] * t);
      }
    }
    ctx.putImageData(im, 0, 0);
    // crop to alpha bbox
    let minX = w, minY = h, maxX = -1, maxY = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (d[(y * w + x) * 4 + 3] >= 24) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
    let out = c;
    if (maxX >= 0) {
      const pad = 3;
      const bx = Math.max(0, minX - pad), by = Math.max(0, minY - pad);
      const bw = Math.min(w - bx, maxX - minX + 1 + pad * 2);
      const bh = Math.min(h - by, maxY - minY + 1 + pad * 2);
      out = makeCanvas(bw, bh);
      out.getContext('2d').drawImage(c, bx, by, bw, bh, 0, 0, bw, bh);
    }
    return { canvas: out, removed: tail / (w * h) };
  }
  return { loadBitmap, cutCell, makeCanvas };
})()`;

async function main() {
  const srcDir = process.argv[3] || path.join(ROOT, '地图及战机、敌舰、武器样式');
  const src = findSource(srcDir);
  const buf = fs.readFileSync(src);
  const browser = await chromium.launch({
    executablePath: findChrome(),
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  const page = await browser.newPage();
  await page.goto('about:blank');
  await page.evaluate((code) => { Object.assign(window, eval(code)); }, PAGE_TOOLS);

  const info = await page.evaluate(async (dataUrl) => {
    const img = await window.loadBitmap(dataUrl);
    return { w: img.naturalWidth, h: img.naturalHeight };
  }, 'data:image/jpeg;base64,' + buf.toString('base64'));
  const COLS = 6, ROWS = 4;
  const cw = info.w / COLS, ch = info.h / ROWS;
  console.log(`sheet ${info.w}x${info.h} -> cell ${cw.toFixed(1)}x${ch.toFixed(1)}`);

  const opts = { thresh: 34, threshSq: 34 * 34, feather: 10, inset: 2 };
  const cells = [];
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const res = await page.evaluate(
        async ([dataUrl, cx, cy, cw2, ch2, o]) => {
          const img = await window.loadBitmap(dataUrl);
          const cut = window.cutCell(img, cx, cy, cw2, ch2, o);
          return { png: cut.canvas.toDataURL('image/png').split(',')[1], w: cut.canvas.width, h: cut.canvas.height, removed: cut.removed };
        },
        ['data:image/jpeg;base64,' + buf.toString('base64'), Math.round(c * cw), Math.round(r * ch), Math.round(cw), Math.round(ch), opts],
      );
      cells.push({ r, c, ...res });
    }
  }

  if (MODE === 'probe') {
    fs.mkdirSync(PROBE_DIR, { recursive: true });
    for (const cell of cells) {
      fs.writeFileSync(path.join(PROBE_DIR, `r${cell.r}c${cell.c}.png`), Buffer.from(cell.png, 'base64'));
    }
    // Contact sheet with cell labels for visual verification.
    const composed = await page.evaluate(
      async (list) => {
        const cw2 = Math.max(...list.map((s) => s.w));
        const ch2 = Math.max(...list.map((s) => s.h));
        const c = document.createElement('canvas');
        c.width = cw2 * 6 + 70; c.height = ch2 * 4;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#101826';
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.font = 'bold 12px monospace';
        await Promise.all(list.map((s) => new Promise((resolve) => {
          const img = new Image();
          img.onload = () => {
            const x = s.c * (cw2 + 10) + 60, y = s.r * ch2;
            ctx.fillStyle = '#48e0ff';
            ctx.fillText(`r${s.r}c${s.c}`, x, y + 14);
            ctx.drawImage(img, x, y + 18);
            resolve();
          };
          img.onerror = resolve;
          img.src = 'data:image/png;base64,' + s.png;
        })));
        return c.toDataURL('image/png').split(',')[1];
      },
      cells,
    );
    fs.writeFileSync(path.join(PROBE_DIR, 'contact.png'), Buffer.from(composed, 'base64'));
    for (const cell of cells) {
      console.log(`  r${cell.r}c${cell.c} ${cell.w}x${cell.h} bgRemoved ${(cell.removed * 100).toFixed(0)}%`);
    }
    console.log(`\nprobe sheet: ${path.join(PROBE_DIR, 'contact.png')}`);
  } else {
    fs.mkdirSync(RAW_DIR, { recursive: true });
    let n = 0;
    for (const row of CELL_MAP) {
      for (const { r, c, key } of row) {
        const cell = cells.find((s) => s.r === r && s.c === c);
        if (!cell || cell.w < 8 || cell.h < 8) {
          console.log(`  SKIP ${key} (r${r}c${c} empty/failed)`);
          continue;
        }
        fs.writeFileSync(path.join(RAW_DIR, `${key}.png`), Buffer.from(cell.png, 'base64'));
        console.log(`  ${key}.png <- r${r}c${c} ${cell.w}x${cell.h}`);
        n++;
      }
    }
    console.log(`\nWrote ${n} enemy textures to _raw/. Next: npm run hd:pipeline`);
  }

  await browser.close();
}

main().catch((err) => {
  console.error(`slice failed: ${err?.stack || err}`);
  process.exitCode = 1;
});
