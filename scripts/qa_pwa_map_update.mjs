import { chromium } from 'playwright-core';
import { preview } from 'vite';
import fs from 'node:fs';

/**
 * Verifies the v1.9.2 forced PWA asset update:
 * an existing install whose `kb-hd-assets-v1` CacheFirst cache still holds the
 * old manifest + retired HD fighter/enemy/boss WebPs must boot on the new
 * terrain-only manifest with procedural fighters/weapons and zero errors.
 */
const CHROME_CANDIDATES = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
];
const executablePath = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
if (!executablePath) {
  console.error('No Chrome/Edge executable found');
  process.exit(1);
}

const PORT = 4193;
const results = [];
const check = (name, cond, detail = '') => {
  results.push({ name, pass: !!cond, detail });
  console.log(`${cond ? 'PASS' : 'FAIL'} | ${name}${detail ? ` | ${detail}` : ''}`);
  if (!cond) process.exitCode = 1;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const server = await preview({ preview: { port: PORT, host: '127.0.0.1', strictPort: true }, logLevel: 'error' });
  const browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const context = await browser.newContext({ viewport: { width: 540, height: 960 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/glBlitFramebufferANGLE|Blit feedback loop|GPU stall|GL Driver Message/i.test(m.text())) {
      errors.push(`console.error: ${m.text()}`);
    }
  });

  // Seed the legacy v1 runtime cache as a pre-v1.9.2 PWA install would have.
  await page.addInitScript(() => {
    try {
      if (window.__SEEDED_LEGACY_CACHE) return;
      window.__SEEDED_LEGACY_CACHE = true;
      const oldManifest = JSON.stringify({
        version: 1,
        player: { url: 'player.webp' },
        playerDark: { url: 'player_dark.webp' },
        enemies: { e_scout: { url: 'e_scout.webp' } },
        bosses: { boss_omega: { url: 'boss_omega.webp' } },
        terrain: { stage1_desert: { s1_near: { url: 'terrain/stage1_desert_near.webp' } } },
      });
      const put = (url, body, type) =>
        caches.open('kb-hd-assets-v1').then((c) =>
          c.put(new Request(url), new Response(body, { headers: { 'Content-Type': type } })));
      Promise.all([
        put('/assets/hd/manifest.json', oldManifest, 'application/json'),
        put('/assets/hd/player.webp', 'stale-player', 'image/webp'),
        put('/assets/hd/e_scout.webp', 'stale-enemy', 'image/webp'),
      ]);
    } catch { /* ignore */ }
  });

  try {
    await page.goto(`http://127.0.0.1:${PORT}/?play=1&debug=1&auto=1&mode=campaign&stage=0&preset=min15`, { waitUntil: 'load' });
    const booted = await (async () => {
      for (let i = 0; i < 120; i++) {
        const ok = await page.evaluate(() => !!window.__karmanGame?.scene?.isActive('GameScene') && typeof window.__kbVfx === 'function');
        if (ok) return true;
        await sleep(250);
      }
      return false;
    })();
    check('新版本 GameScene 正常启动', booted);
    await sleep(2500);

    const st = await page.evaluate(async () => {
      const names = await caches.keys();
      const gs = window.__karmanGame.scene.getScene('GameScene');
      const ground = (gs.bg?.layers || []).find((l) => l.def?.role === 'L3_GROUND');
      const vfx = window.__kbVfx();
      return {
        cacheNames: names,
        hdImages: vfx?.hd?.images ?? [],
        playerTex: gs.player?.texture.key ?? '',
        groundTex: ground?.sprite?.texture.key ?? '',
        manifestVersion: null,
        swControlled: !!navigator.serviceWorker.controller,
      };
    });
    const manifest = await page.evaluate(async () => {
      const r = await fetch(`/assets/hd/manifest.json?v=${Date.now()}`, { cache: 'no-cache' });
      return r.json();
    });
    st.manifestVersion = manifest.version;

    check('旧 kb-hd-assets-v1 缓存被强制清除', !st.cacheNames.includes('kb-hd-assets-v1'), st.cacheNames.join(','));
    check('仅加载 9 关地形贴图，已退役战机/敌舰贴图不再出现',
      st.hdImages.length >= 1 && st.hdImages.every((k) => /^s(\d+|EX)_near$/.test(k)),
      st.hdImages.join(','));
    check('主角机使用 v1.7 程序化贴图', st.playerTex === 'player', st.playerTex);
    check('地面使用 HD 地形贴图', st.groundTex.startsWith('hd_s'), st.groundTex);
    check('manifest 升级到 v2（仅 9 关地形）',
      manifest.version === 2 && manifest.player === null && Object.keys(manifest.enemies).length === 0 && Object.keys(manifest.bosses).length === 0,
      `version=${manifest.version}`);
    check('零控制台 / 页面错误', errors.length === 0, errors.slice(0, 3).join(' | '));
  } finally {
    await browser.close();
    await new Promise((r) => server.httpServer.close(r));
  }
  const passed = results.filter((r) => r.pass).length;
  console.log(`\nPWA forced map update: ${passed}/${results.length} PASS`);
  if (passed !== results.length) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
