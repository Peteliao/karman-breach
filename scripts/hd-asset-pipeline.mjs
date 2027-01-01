#!/usr/bin/env node
/**
 * Karman Breach HD asset pipeline (npm run hd:pipeline)
 *
 * Turns raw AI-rendered / Blender-rendered PNGs in public/assets/hd/_raw/ into
 * game-ready WebP diffuse + tangent-space normal maps, and syncs manifest.json.
 *
 * Rules enforced (see public/assets/hd/PROMPTS.md):
 *   - ships: border-connected pure-black background removal, alpha bbox crop,
 *     horizontal centering (nose straight UP), uniform resize to 512/1024 px.
 *   - terrain: seamless 1080x1920 cover-crop, wrap Sobel normal map,
 *     diffuse quality 0.82 (cwebp -q 82), normal 0.90 (cwebp -q 90).
 *
 * Zero new npm dependencies: uses local Chrome/Edge via playwright-core for
 * canvas decoding/encoding, and cwebp when available for exact -q semantics.
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HD_DIR = path.join(ROOT, 'public', 'assets', 'hd');

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter(Boolean);

const STAGE_TERRAIN_KEYS = {
  stage1_desert: ['s1_far', 's1_near'],
  stage2_jungle: ['s2_far', 's2_near'],
  stage3_base: ['s3_far', 's3_near'],
  stage4_ocean: ['s4_far', 's4_near'],
  stage5_arctic: ['s5_far', 's5_near'],
  stage6_volcano: ['s6_far', 's6_near'],
  stage7_city: ['s7_far', 's7_near'],
  stage8_space: ['s8_far', 's8_near'],
  stageEX_sky: ['sEX_far', 'sEX_near'],
};

const IMAGE_EXT = new Set(['.png', '.webp', '.jpg', '.jpeg']);
const TERRAIN_W = 1080;
const TERRAIN_H = 1920;

function parseArgs(argv) {
  const opts = {
    raw: path.join(HD_DIR, '_raw'),
    out: HD_DIR,
    dryRun: false,
    noManifest: false,
    normalLossless: false,
    noCwebp: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') opts.help = true;
    else if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--no-manifest') opts.noManifest = true;
    else if (a === '--normal-lossless') opts.normalLossless = true;
    else if (a === '--no-cwebp') opts.noCwebp = true;
    else if (a === '--raw' && argv[i + 1]) opts.raw = path.resolve(argv[++i]);
    else if (a === '--out' && argv[i + 1]) opts.out = path.resolve(argv[++i]);
    else {
      console.error(`Unknown argument: ${a}`);
      process.exitCode = 1;
      opts.help = true;
    }
  }
  return opts;
}

function printHelp() {
  console.log(`Karman Breach HD asset pipeline

Usage: node scripts/hd-asset-pipeline.mjs [options]

Options:
  --raw <dir>          Raw generated images directory (default: public/assets/hd/_raw)
  --out <dir>          Output directory (default: public/assets/hd)
  --dry-run            Report metrics only, do not write files or manifest
  --no-manifest        Do not update manifest.json
  --normal-lossless    Keep normal maps lossless (cwebp -lossless or PNG)
  --no-cwebp           Force Chrome canvas WebP encoding instead of cwebp
  -h, --help           Show this help

Naming convention (relative to --raw):
  player.png                      -> player.webp        (manifest: player)
  boss_scorpion.png               -> boss_scorpion.webp (manifest: bosses.boss_scorpion)
  mb_drillbastion.png             -> ...                (manifest: miniBosses.mb_drillbastion)
  e_scout.png                     -> ...                (manifest: enemies.e_scout)
  boss_part.png                   -> ...                (manifest: bosses.boss_part)
  terrain/stage1_desert.png       -> terrain/stage1_desert.webp       (manifest: terrain.stage1_desert.s1_far)
  terrain/stage1_desert_near.png  -> terrain/stage1_desert_near.webp  (manifest: terrain.stage1_desert.s1_near)

See public/assets/hd/PROMPTS.md for the locked generation prompts and rules.`);
}

/** Maps a raw filename (relative to --raw) to its processing + manifest spec. */
function classify(relPath) {
  const posix = relPath.replace(/\\/g, '/');
  const ext = path.posix.extname(posix).toLowerCase();
  const base = path.posix.basename(posix, ext);
  if (!IMAGE_EXT.has(ext) || base.endsWith('_n')) return null;

  const dir = path.posix.dirname(posix);
  const relOut = posix.slice(0, -ext.length) + '.webp';

  if (dir === 'terrain' || posix.startsWith('terrain/')) {
    const near = base.endsWith('_near');
    const stageId = near ? base.slice(0, -'_near'.length) : base;
    const keys = STAGE_TERRAIN_KEYS[stageId];
    if (!keys) return null;
    return {
      kind: 'terrain',
      base,
      relOut,
      stageId,
      layerKey: near ? keys[1] : keys[0],
      width: TERRAIN_W,
      height: TERRAIN_H,
      strength: 3.0,
      wrap: true,
      quality: 0.82,
      normalQuality: 0.9,
    };
  }
  if (dir !== '.') return null;

  if (base === 'player' || base === 'player_dark') {
    // `player` = bright-map skin, `player_dark` = dark-map skin (see src/core/HdPlayerSkin.ts).
    const key = base === 'player' ? 'player' : 'playerDark';
    return { kind: 'ship', base, relOut, manifest: [key], maxDim: 512, strength: 2.6, wrap: false, quality: 0.82, normalQuality: 0.9 };
  }
  if (base === 'boss_part') {
    return { kind: 'ship', base, relOut, manifest: ['bosses', 'boss_part'], maxDim: 128, strength: 2.6, wrap: false, quality: 0.82, normalQuality: 0.9 };
  }
  if (base.startsWith('boss_')) {
    return { kind: 'ship', base, relOut, manifest: ['bosses', base], maxDim: 1024, strength: 2.8, wrap: false, quality: 0.82, normalQuality: 0.9 };
  }
  if (base.startsWith('mb_')) {
    return { kind: 'ship', base, relOut, manifest: ['miniBosses', base], maxDim: 512, strength: 2.8, wrap: false, quality: 0.82, normalQuality: 0.9 };
  }
  if (base.startsWith('e_')) {
    return { kind: 'ship', base, relOut, manifest: ['enemies', base], maxDim: 256, strength: 2.2, wrap: false, quality: 0.82, normalQuality: 0.9 };
  }
  return null;
}

function listRawFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  const walk = (d, prefix = '') => {
    for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
      if (entry.name === '_n' || entry.name.endsWith('_n.png') || entry.name.endsWith('_n.webp')) continue;
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      const full = path.join(d, entry.name);
      if (entry.isDirectory()) walk(full, rel);
      else if (entry.isFile()) out.push({ rel, full });
    }
  };
  walk(dir);
  return out;
}

function findChrome() {
  const found = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
  if (found) return found;
  throw new Error('No Chrome/Edge executable found. Set CHROME_PATH to your browser executable.');
}

function hasCwebp() {
  const r = spawnSync('cwebp', ['-version'], { stdio: 'ignore' });
  return r.status === 0;
}

function encodeWithCwebp(pngBuf, quality, lossless) {
  const tmpIn = path.join(os.tmpdir(), `kb-hd-${process.pid}-${Math.random().toString(36).slice(2)}.png`);
  const tmpOut = tmpIn.replace(/\.png$/, '.webp');
  try {
    fs.writeFileSync(tmpIn, pngBuf);
    const args = lossless ? ['-lossless', tmpIn, '-o', tmpOut] : ['-q', String(Math.round(quality * 100)), tmpIn, '-o', tmpOut];
    const r = spawnSync('cwebp', args, { stdio: 'ignore' });
    if (r.status !== 0 || !fs.existsSync(tmpOut)) return null;
    return fs.readFileSync(tmpOut);
  } catch {
    return null;
  } finally {
    try { fs.unlinkSync(tmpIn); } catch { /* ignore */ }
    try { fs.unlinkSync(tmpOut); } catch { /* ignore */ }
  }
}

/** All pixel work runs inside one Chromium page (Canvas 2D + WebP encoder). */
const PAGE_PROCESSOR = `(() => {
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

  function toPng(canvas) {
    return canvas.toDataURL('image/png').split(',')[1];
  }
  function toWebp(canvas, q) {
    return canvas.toDataURL('image/webp', q).split(',')[1];
  }

  /** Border-connected flood fill: removes ONLY background touching the edges. */
  function stripBlackBackground(canvas, threshold, feather) {
    const w = canvas.width, h = canvas.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const img = ctx.getImageData(0, 0, w, h);
    const d = img.data;
    const lum = (p) => 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2];
    const isBg = (p) => d[p + 3] > 0 && lum(p) <= threshold;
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
      if (y > 0) seed(x, y - 1);
      if (y + 1 < h) seed(x, y + 1);
    }
    // Soft alpha ramp along the boundary of the removed region.
    for (let i = 0; i < w * h; i++) {
      const p = i * 4;
      if (visited[i]) { d[p + 3] = 0; continue; }
      const x = i % w, y = (i - x) / w;
      const nearBg = (x > 0 && visited[i - 1]) || (x + 1 < w && visited[i + 1]) ||
                     (y > 0 && visited[i - w]) || (y + 1 < h && visited[i + w]);
      if (nearBg && feather > 0) {
        const l = lum(p);
        if (l < threshold + feather) {
          d[p + 3] = Math.round(d[p + 3] * Math.max(0, Math.min(1, (l - threshold) / feather)));
        }
      }
    }
    ctx.putImageData(img, 0, 0);
    let removed = 0;
    for (let i = 0; i < w * h; i++) if (visited[i]) removed++;
    return removed / (w * h);
  }

  function alphaBounds(canvas) {
    const w = canvas.width, h = canvas.height;
    const d = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data;
    let minX = w, minY = h, maxX = -1, maxY = -1;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (d[(y * w + x) * 4 + 3] >= 16) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < 0) return { x: 0, y: 0, w, h };
    return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
  }

  function coverCrop(src, tw, th) {
    const scale = Math.max(tw / src.width, th / src.height);
    const dw = src.width * scale, dh = src.height * scale;
    const out = makeCanvas(tw, th);
    const ctx = out.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src, (tw - dw) / 2, (th - dh) / 2, dw, dh);
    return out;
  }

  function seamScore(canvas) {
    const w = canvas.width, h = canvas.height;
    const d = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data;
    let lr = 0, tb = 0;
    for (let y = 0; y < h; y++) {
      const l = (y * w) * 4, r = (y * w + w - 1) * 4;
      lr += Math.abs(d[l] - d[r]) + Math.abs(d[l + 1] - d[r + 1]) + Math.abs(d[l + 2] - d[r + 2]);
    }
    for (let x = 0; x < w; x++) {
      const t = x * 4, b = ((h - 1) * w + x) * 4;
      tb += Math.abs(d[t] - d[b]) + Math.abs(d[t + 1] - d[b + 1]) + Math.abs(d[t + 2] - d[b + 2]);
    }
    return Math.round(((lr / (h * 3)) + (tb / (w * 3))) * 10) / 20;
  }

  /** Same Sobel tangent-space normal map as src/core/NormalMapGen.ts. */
  function sobelNormal(canvas, strength, wrap) {
    const w = canvas.width, h = canvas.height;
    const base = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data;
    const lum = new Float32Array(w * h);
    const solid = new Uint8Array(w * h);
    for (let i = 0, p = 0; i < w * h; i++, p += 4) {
      const a = base[p + 3];
      solid[i] = a >= 12 ? 1 : 0;
      lum[i] = a >= 12 ? 0.299 * base[p] + 0.587 * base[p + 1] + 0.114 * base[p + 2] : 0;
    }
    const out = makeCanvas(w, h);
    const octx = out.getContext('2d');
    const outImg = octx.createImageData(w, h);
    const o = outImg.data;
    const k = strength / 255;
    const xm = (x) => wrap ? ((x % w) + w) % w : Math.max(0, Math.min(w - 1, x));
    const ym = (y) => wrap ? ((y % h) + h) % h : Math.max(0, Math.min(h - 1, y));
    for (let y = 0; y < h; y++) {
      const y0 = ym(y - 1), y1 = ym(y + 1);
      for (let x = 0; x < w; x++) {
        const idx = y * w + x, p = idx * 4;
        if (!solid[idx]) { o[p] = 128; o[p + 1] = 128; o[p + 2] = 255; o[p + 3] = 255; continue; }
        const x0 = xm(x - 1), x1 = xm(x + 1);
        const tl = lum[y0 * w + x0], tc = lum[y0 * w + x], tr = lum[y0 * w + x1];
        const ml = lum[y * w + x0], mr = lum[y * w + x1];
        const bl = lum[y1 * w + x0], bc = lum[y1 * w + x], br = lum[y1 * w + x1];
        const gx = (tr + 2 * mr + br - (tl + 2 * ml + bl)) / 8;
        const gy = (bl + 2 * bc + br - (tl + 2 * tc + tr)) / 8;
        const nx = -gx * k, ny = gy * k;
        const inv = 1 / Math.sqrt(nx * nx + ny * ny + 1);
        o[p] = Math.round((nx * inv * 0.5 + 0.5) * 255);
        o[p + 1] = Math.round((ny * inv * 0.5 + 0.5) * 255);
        o[p + 2] = Math.round((inv * 0.5 + 0.5) * 255);
        o[p + 3] = 255;
      }
    }
    octx.putImageData(outImg, 0, 0);
    return out;
  }

  return async function process(input) {
    const img = await loadBitmap(input.dataUrl);
    const srcCanvas = makeCanvas(img.naturalWidth, img.naturalHeight);
    srcCanvas.getContext('2d').drawImage(img, 0, 0);

    let diffuse, bgRemoved = 0;
    if (input.kind === 'ship') {
      bgRemoved = stripBlackBackground(srcCanvas, 24, 30);
      const b = alphaBounds(srcCanvas);
      const pad = Math.max(2, Math.round(Math.max(b.w, b.h) * 0.02));
      const crop = makeCanvas(b.w + pad * 2, b.h + pad * 2);
      crop.getContext('2d').drawImage(srcCanvas, b.x - pad, b.y - pad, b.w + pad * 2, b.h + pad * 2, 0, 0, b.w + pad * 2, b.h + pad * 2);
      // Hit the target long edge (1024 / 512 / 256) while capping extreme upscaling.
      const scale = Math.min(2, input.maxDim / Math.max(crop.width, crop.height));
      diffuse = makeCanvas(Math.max(1, Math.round(crop.width * scale)), Math.max(1, Math.round(crop.height * scale)));
      const ctx = diffuse.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(crop, 0, 0, diffuse.width, diffuse.height);
    } else {
      diffuse = coverCrop(srcCanvas, input.width, input.height);
    }

    const normal = sobelNormal(diffuse, input.strength, input.wrap);
    return {
      diffusePng: toPng(diffuse),
      normalPng: toPng(normal),
      diffuseWebp: toWebp(diffuse, input.quality),
      normalWebp: toWebp(normal, input.normalQuality),
      width: diffuse.width,
      height: diffuse.height,
      srcWidth: srcCanvas.width,
      srcHeight: srcCanvas.height,
      bgRemoved,
      seam: input.kind === 'terrain' ? seamScore(diffuse) : null,
    };
  };
})()`;

function setManifestEntry(manifest, spec, relOut, normalRelOut) {
  const entry = { url: relOut.replace(/\\/g, '/'), normalMap: normalRelOut.replace(/\\/g, '/') };
  if (spec.manifest) {
    let node = manifest;
    for (const key of spec.manifest.slice(0, -1)) {
      if (!node[key] || typeof node[key] !== 'object') node[key] = {};
      node = node[key];
    }
    node[spec.manifest[spec.manifest.length - 1]] = entry;
  } else {
    if (!manifest.terrain) manifest.terrain = {};
    if (!manifest.terrain[spec.stageId]) manifest.terrain[spec.stageId] = {};
    manifest.terrain[spec.stageId][spec.layerKey] = entry;
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) { printHelp(); return; }

  const files = listRawFiles(opts.raw);
  if (files.length === 0) {
    console.log(`No raw images found in ${opts.raw}`);
    console.log('Place generated PNG/WebP files there (see public/assets/hd/PROMPTS.md) and re-run.');
    return;
  }

  const classified = files.map((f) => ({ ...f, spec: classify(f.rel) }));
  const jobs = classified.filter((f) => f.spec);
  const skipped = classified.filter((f) => !f.spec);
  if (skipped.length) {
    console.log(`Skipped ${skipped.length} unrecognized file(s): ${skipped.map((f) => f.rel).join(', ')}`);
  }
  if (jobs.length === 0) {
    console.log('No recognized asset names. Expected player, boss_*, mb_*, e_*, boss_part, terrain/<stageId>.png');
    return;
  }

  const cwebp = !opts.noCwebp && hasCwebp();
  const browser = await chromium.launch({ executablePath: findChrome(), headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage();
  await page.goto('about:blank');
  await page.evaluate((src) => { window.__kbProcess = eval(src); }, PAGE_PROCESSOR);

  const manifestPath = path.join(opts.out, 'manifest.json');
  const manifest = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : { version: 1 };
  const licenseRows = [];
  let warnings = 0;

  try {
    for (const job of jobs) {
      const spec = job.spec;
      const rawBuf = fs.readFileSync(job.full);
      const mime = job.full.toLowerCase().endsWith('.png') ? 'image/png' : job.full.toLowerCase().endsWith('.webp') ? 'image/webp' : 'image/jpeg';
      const result = await page.evaluate(
        (payload) => window.__kbProcess(payload),
        { dataUrl: `data:${mime};base64,${rawBuf.toString('base64')}`, ...spec },
      );

      const diffuseOut = spec.relOut;
      const normalLossless = opts.normalLossless;
      const normalOut = normalLossless && !cwebp
        ? spec.relOut.replace(/\.webp$/, '_n.png')
        : spec.relOut.replace(/\.webp$/, '_n.webp');

      let diffuseBuf = Buffer.from(result.diffuseWebp, 'base64');
      let normalBuf;
      if (cwebp) {
        diffuseBuf = encodeWithCwebp(Buffer.from(result.diffusePng, 'base64'), spec.quality, false) ?? diffuseBuf;
        normalBuf = encodeWithCwebp(Buffer.from(result.normalPng, 'base64'), spec.normalQuality, normalLossless)
          ?? Buffer.from(result.normalWebp, 'base64');
      } else if (normalLossless) {
        normalBuf = Buffer.from(result.normalPng, 'base64');
      } else {
        normalBuf = Buffer.from(result.normalWebp, 'base64');
      }

      const kb = Math.round(diffuseBuf.length / 102.4) / 10;
      const nkb = Math.round(normalBuf.length / 102.4) / 10;
      const notes = [];
      if (spec.kind === 'terrain') {
        if (kb < 180 || kb > 280) {
          notes.push(`SIZE ${kb}KB outside 180~280KB target`);
          warnings++;
        }
        if (result.seam > 14) {
          notes.push(`SEAM ${result.seam} (check seamless/tiling mode)`);
          warnings++;
        }
      } else if (result.bgRemoved < 0.05) {
        notes.push('LOW BG REMOVAL (was the background pure black?)');
        warnings++;
      }

      console.log(
        `${spec.relOut} | ${result.width}x${result.height} | diffuse ${kb}KB | normal ${nkb}KB` +
        (spec.kind === 'terrain' ? ` | seam ${result.seam}` : ` | bgRemoved ${(result.bgRemoved * 100).toFixed(1)}%`) +
        (notes.length ? ` | WARN: ${notes.join('; ')}` : ''),
      );

      if (!opts.dryRun) {
        for (const [rel, buf] of [[diffuseOut, diffuseBuf], [normalOut, normalBuf]]) {
          const dest = path.join(opts.out, rel);
          fs.mkdirSync(path.dirname(dest), { recursive: true });
          fs.writeFileSync(dest, buf);
        }
        if (!opts.noManifest) setManifestEntry(manifest, spec, diffuseOut, normalOut);
      }
      const key = spec.manifest ? spec.manifest.join('.') : `terrain.${spec.stageId}.${spec.layerKey}`;
      licenseRows.push(`| ${diffuseOut} | ${spec.kind === 'terrain' ? '无缝地形贴图' : '机体贴图'} | \`${key}.url\` | _待填写_ | _待填写_ | _待填写_ | ${result.width}×${result.height}，WebP q82 |`);
      licenseRows.push(`| ${normalOut} | 法线贴图 | \`${key}.normalMap\` | 自研（本流水线 Sobel 导出） | CC0 / 自研 | 否 | 切线空间，${spec.wrap ? 'wrap' : 'clamp'}，${normalLossless ? '无损' : 'q90'} |`);
    }
  } finally {
    await browser.close();
  }

  if (!opts.dryRun && !opts.noManifest) {
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
    console.log(`\nUpdated ${path.relative(ROOT, manifestPath)} (${jobs.length} asset(s)).`);
  }
  console.log('\nASSETS_LICENSE.md registration rows (fill in source / license):');
  console.log('| 文件（`public/assets/hd/…`） | 类型 | 对应 manifest 键 | 来源 / 作者 | 协议 | 是否需署名 | 备注 |');
  console.log('| --- | --- | --- | --- | --- | --- | --- |');
  for (const row of licenseRows) console.log(row);
  if (warnings > 0) console.log(`\n${warnings} warning(s) — review the metrics above before shipping.`);
}

main().catch((err) => {
  console.error(`HD pipeline failed: ${err?.stack || err}`);
  process.exitCode = 1;
});
