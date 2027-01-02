#!/usr/bin/env node
/**
 * v3.2.0 升级后本机缓存清理 QA（无头 Chrome）
 *  1. 首次启动（无令牌）→ 完整清理并写入 kb_clean_cache_ver = APP_VERSION#s1
 *  2. 伪造旧版残留：kb-hd-assets-v1 / kb-legacy-test / 他项目 other-app-cache；
 *     kb-hd-assets-v2 中已下线的 stage_old_retired.webp + 现役 stage_autumn.webp；
 *     localStorage 废弃键 kb-hd-assets-legacy-key、karman-old-setting 及现役存档键
 *  3. 模拟升级后再次启动：旧缓存桶被删、他项目缓存/现役 HD 条目/存档键保留、
 *     HD 缓存下线条目被裁剪、废弃 localStorage 键被删、report/令牌正确
 *  4. 同版本再次启动：upgraded=false，不再重复清理
 *  5. ?clearcache=1 强制清理仍生效
 */
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import fs from 'node:fs';
import path from 'node:path';

const CHROME = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((p) => fs.existsSync(p));
if (!CHROME) { console.error('No Chrome/Edge found'); process.exit(1); }
const PORT = 4197;
const APP_VERSION = JSON.parse(fs.readFileSync('package.json', 'utf8')).version;

const results = [];
const check = (name, cond, detail = '') => {
  results.push({ name, pass: !!cond, detail });
  console.log(`${cond ? 'PASS' : 'FAIL'} | ${name}${detail ? ` | ${detail}` : ''}`);
  if (!cond) process.exitCode = 1;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitReport(page) {
  for (let i = 0; i < 60; i++) {
    const ok = await page.evaluate(() => !!window.__kbCacheCleanup);
    if (ok) return await page.evaluate(() => window.__kbCacheCleanup);
    await sleep(150);
  }
  return null;
}

async function main() {
  const server = await preview({ preview: { port: PORT, host: '127.0.0.1', strictPort: true }, logLevel: 'error' });
  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const errors = [];
  try {
    const base = `http://127.0.0.1:${PORT}/`;
    const page = await browser.newPage({ viewport: { width: 540, height: 960 } });
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error' && !/glBlitFramebufferANGLE|Blit feedback loop|GPU stall|GL Driver|Failed to load resource/i.test(m.text())) errors.push(`console: ${m.text()}`); });

    // ---- 1) first boot: no token -> full cleanup ----
    await page.goto(`${base}?site=1`, { waitUntil: 'domcontentloaded' });
    const r1 = await waitReport(page);
    check('first boot runs upgrade cleanup', !!r1 && r1.upgraded === true && r1.version === APP_VERSION, r1 ? `v${r1.version} upgraded=${r1.upgraded}` : 'no report');
    const token1 = await page.evaluate(() => localStorage.getItem('kb_clean_cache_ver'));
    check('version token written', token1 === `${APP_VERSION}#s1`, String(token1));

    // ---- 2) seed legacy leftovers (simulating a device upgraded through many versions) ----
    await page.evaluate(async () => {
      localStorage.removeItem('kb_clean_cache_ver');
      localStorage.setItem('kb-hd-assets-legacy-key', '1');
      localStorage.setItem('karman-old-setting', '1');
      localStorage.setItem('karman-breach-save-v1', JSON.stringify({ highScores: { campaign: 1234 }, unlockedStage: 5 }));
      localStorage.setItem('karman-checkpoint-v1', '{"version":1}');
      localStorage.setItem('karman-ai-director-v1', '{"generation":3}');
      localStorage.setItem('kb_quality', 'flagship');
      localStorage.setItem('kb_muted', '1');
      localStorage.setItem('kb-site-analytics-v1', '[]');
      localStorage.setItem('unrelated-other-app', 'keep-me');

      const put = async (cacheName, url, body) => {
        const c = await caches.open(cacheName);
        await c.put(new Request(url), new Response(body, { status: 200, headers: { 'content-type': 'application/octet-stream' } }));
      };
      await put('kb-hd-assets-v1', location.origin + '/assets/hd/terrain/stage1_desert_near.webp', 'old');
      await put('kb-legacy-test', location.origin + '/legacy.bin', 'old');
      await put('other-app-cache', location.origin + '/other.bin', 'keep');
      await put('kb-hd-assets-v2', location.origin + '/assets/hd/terrain/stage_old_retired.webp', 'stale');
      await put('kb-hd-assets-v2', location.origin + '/assets/hd/terrain/stage_autumn.webp', 'valid');
      await put('kb-hd-assets-v2', location.origin + '/assets/hd/manifest.json', '{}');
      await put('kb-hd-assets-v2', location.origin + '/outside/keep-me.txt', 'keep');
    });

    // ---- 3) reload = upgraded to latest version ----
    await page.reload({ waitUntil: 'domcontentloaded' });
    const r2 = await waitReport(page);
    check('upgrade cleanup sees version change', !!r2 && r2.upgraded === true, r2 ? `caches=${r2.cachesRemoved.join(',')} ls=${r2.localStorageRemoved.join(',')}` : 'no report');
    check('legacy cache buckets removed', !!r2 && r2.cachesRemoved.includes('kb-hd-assets-v1') && r2.cachesRemoved.includes('kb-legacy-test'), r2 ? r2.cachesRemoved.join(',') : '');
    check('HD stale entry pruned (retired map)', !!r2 && r2.cacheEntriesRemoved === 1 && r2.hdPruned === true, r2 ? `entriesRemoved=${r2.cacheEntriesRemoved} hdKept=${r2.hdEntriesKept}` : '');
    check('obsolete localStorage keys removed & kept keys preserved', !!r2 && r2.localStorageRemoved.includes('kb-hd-assets-legacy-key') && r2.localStorageRemoved.includes('karman-old-setting'), r2 ? r2.localStorageRemoved.join(',') : '');

    const after = await page.evaluate(async () => {
      const names = await caches.keys();
      const hd = await caches.open('kb-hd-assets-v2');
      const hdKeys = (await hd.keys()).map((r) => new URL(r.url).pathname.split('/').pop()).sort();
      const other = await caches.open('other-app-cache').then((c) => c.keys()).then((k) => k.length).catch(() => -1);
      return {
        names,
        hdKeys,
        otherEntries: other,
        ls: {
          save: localStorage.getItem('karman-breach-save-v1'),
          cp: localStorage.getItem('karman-checkpoint-v1'),
          ai: localStorage.getItem('karman-ai-director-v1'),
          quality: localStorage.getItem('kb_quality'),
          muted: localStorage.getItem('kb_muted'),
          analytics: localStorage.getItem('kb-site-analytics-v1'),
          unrelated: localStorage.getItem('unrelated-other-app'),
          old1: localStorage.getItem('kb-hd-assets-legacy-key'),
          old2: localStorage.getItem('karman-old-setting'),
          token: localStorage.getItem('kb_clean_cache_ver'),
        },
      };
    });
    check('legacy cache buckets gone, HD/foreign caches kept', !after.names.includes('kb-hd-assets-v1') && !after.names.includes('kb-legacy-test') && after.names.includes('kb-hd-assets-v2') && after.names.includes('other-app-cache') && after.otherEntries === 1, after.names.join(','));
    check('HD cache pruned correctly', after.hdKeys.includes('stage_autumn.webp') && after.hdKeys.includes('manifest.json') && after.hdKeys.includes('keep-me.txt') && !after.hdKeys.includes('stage_old_retired.webp'), after.hdKeys.join(','));
    check('saves/settings preserved, obsolete keys gone', !!after.ls.save && after.ls.cp === '{"version":1}' && after.ls.ai === '{"generation":3}' && after.ls.quality === 'flagship' && after.ls.muted === '1' && typeof after.ls.analytics === 'string' && after.ls.analytics.includes('pageview') && after.ls.unrelated === 'keep-me' && after.ls.old1 === null && after.ls.old2 === null && after.ls.token === `${APP_VERSION}#s1`, JSON.stringify(after.ls));

    // ---- 4) same-version boot: no repeated cleanup ----
    await page.reload({ waitUntil: 'domcontentloaded' });
    const r3 = await waitReport(page);
    check('same version boot skips full cleanup', !!r3 && r3.upgraded === false && r3.cachesRemoved.length === 0 && r3.localStorageRemoved.length === 0 && r3.hdPruned === false, r3 ? `upgraded=${r3.upgraded} caches=${r3.cachesRemoved.length}` : '');

    // ---- 5) ?clearcache=1 forces full cleanup ----
    await page.goto(`${base}?site=1&clearcache=1`, { waitUntil: 'domcontentloaded' });
    const r4 = await waitReport(page);
    check('?clearcache=1 forces full cleanup', !!r4 && r4.forced === true && r4.hdPruned === true && r4.upgraded === false, r4 ? `forced=${r4.forced} hdPruned=${r4.hdPruned}` : '');

    await page.close();
    check('zero console/page errors', errors.length === 0, errors.slice(0, 4).join(' || '));
  } finally {
    await browser.close();
    await server.close();
  }
  fs.mkdirSync(path.resolve('qa/cache-cleanup'), { recursive: true });
  fs.writeFileSync(path.resolve('qa/cache-cleanup/report.json'), JSON.stringify({ total: results.length, passed: results.filter((r) => r.pass).length, results }, null, 2));
  console.log(`\n${results.filter((r) => r.pass).length}/${results.length} checks passed`);
  process.exit(process.exitCode ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
