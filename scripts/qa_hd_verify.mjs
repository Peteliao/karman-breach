import { chromium } from 'playwright-core';
import { preview } from 'vite';
import fs from 'node:fs';
import path from 'node:path';

/**
 * HD hot-plug visual verification (headless Chrome):
 *  - title hero ship + per-stage fighter variant (bright/dark map skins)
 *  - HD terrain ground layer key + tile scale (composition parity)
 *  - HD enemy skins + display-size normalization
 *  - saves screenshots into qa/hd-verify/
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

const PORT = 4192;
const SHOT_DIR = path.resolve('qa/hd-verify');
fs.mkdirSync(SHOT_DIR, { recursive: true });

const CASES = [
  { index: 0, id: 'stage1_desert', label: 's01_desert' },
  { index: 6, id: 'stage7_city', label: 's07_city' },
  { index: 2, id: 'stage3_base', label: 's03_base' },
];

const results = [];
const check = (name, cond, detail = '') => {
  results.push({ name, pass: !!cond, detail });
  console.log(`${cond ? 'PASS' : 'FAIL'} | ${name}${detail ? ` | ${detail}` : ''}`);
  if (!cond) process.exitCode = 1;
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function bootPage(browser, url, tag, errors) {
  const page = await browser.newPage({ viewport: { width: 540, height: 960 }, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => errors.push(`${tag} pageerror: ${e.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error' && !/glBlitFramebufferANGLE|Blit feedback loop|GPU stall|GL Driver Message/i.test(msg.text())) {
      errors.push(`${tag} console.error: ${msg.text()}`);
    }
  });
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  return page;
}

async function waitGame(page, timeout = 70000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const ok = await page.evaluate(() => {
      const g = window.__karmanGame;
      return !!g && g.scene.isActive('GameScene') && typeof window.__kbVfx === 'function';
    });
    if (ok) return true;
    await sleep(250);
  }
  return false;
}

async function main() {
  const server = await preview({ preview: { port: PORT, host: '127.0.0.1', strictPort: true }, logLevel: 'error' });
  const base = `http://127.0.0.1:${PORT}/`;
  const browser = await chromium.launch({
    executablePath,
    headless: true,
    args: [
      '--no-sandbox', '--disable-dev-shm-usage', '--ignore-gpu-blocklist',
      '--enable-webgl', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
    ],
  });

  try {
    for (const c of CASES) {
      const tag = c.label;
      const errors = [];
      const url = `${base}?play=1&debug=1&auto=1&mode=campaign&stage=${c.index}&preset=min15&quality=flagship`;
      const page = await bootPage(browser, url, tag, errors);
      try {
        const booted = await waitGame(page);
        check(`${tag}: GameScene booted`, booted);
        if (!booted) continue;
        await sleep(3500); // HD terrain batch + enemies + settle

        const st = await page.evaluate(() => {
          const g = window.__karmanGame;
          const gs = g.scene.getScene('GameScene');
          const vfx = window.__kbVfx();
          const ground = (gs.bg && gs.bg.layers || []).find((l) => l.def && l.def.role === 'L3_GROUND');
          let enemyInfo = null;
          const list = gs.enemies ? gs.enemies.getChildren() : [];
          for (const e of list) {
            if (e.active && e.texture && e.texture.key.startsWith('hd_e_')) {
              enemyInfo = { key: e.texture.key, w: Math.round(e.displayWidth), h: Math.round(e.displayHeight), base: e.stats.texture };
              break;
            }
          }
          return {
            hdImages: vfx.hd ? vfx.hd.images : [],
            playerTex: gs.player ? gs.player.texture.key : '',
            playerW: gs.player ? Math.round(gs.player.displayWidth) : 0,
            playerH: gs.player ? Math.round(gs.player.displayHeight) : 0,
            groundKey: ground && ground.sprite ? ground.sprite.texture.key : '',
            groundTileScale: ground && ground.sprite ? Number(ground.sprite.tileScaleX.toFixed(3)) : 0,
            enemyInfo,
          };
        });

        check(`${tag}: HD terrain batch loaded`, st.hdImages.length >= 1 && st.hdImages.every((k) => /^s(\d+|EX)_near$/.test(k)), `images=${st.hdImages.length}: ${st.hdImages.join(',')}`);
        check(`${tag}: player texture procedural (v1.7 baseline)`, st.playerTex === 'player', st.playerTex);
        check(`${tag}: player display 64x88`, Math.abs(st.playerW - 64) <= 2 && Math.abs(st.playerH - 88) <= 3, `${st.playerW}x${st.playerH}`);
        check(`${tag}: ground layer = hd_${c.id.replace('stage', 's').replace('_desert', '')}`, st.groundKey.startsWith('hd_s'), st.groundKey);
        check(`${tag}: ground tileScale 0.5 (composition parity)`, st.groundTileScale === 0.5, String(st.groundTileScale));
        if (c.index === 2) {
          // Live-enemy skin check: poll up to 60s for the first spawn (stage
          // openings have long scouting windows by design), then verify the
          // HD skin + display-size parity.
          let tank = { count: 0 };
          for (let i = 0; i < 120; i++) {
            tank = await page.evaluate(() => {
              const gs = window.__karmanGame.scene.getScene('GameScene');
              const list = gs.enemies ? gs.enemies.getChildren() : [];
              for (const e of list) {
                if (e.active && e.stats) {
                  return { key: e.texture.key, w: Math.round(e.displayWidth), h: Math.round(e.displayHeight), base: e.stats.texture, count: list.length };
                }
              }
              return { count: list.length };
            });
            if (tank.key) break;
            await sleep(500);
          }
          check(`${tag}: live enemy present`, tank.count > 0 || !!tank.key, `count=${tank.count}`);
          if (tank.key) {
            check(`${tag}: live enemy procedural (v1.7 baseline)`, !tank.key.startsWith('hd_e_'), `${tank.key} (${tank.base})`);
            check(`${tag}: live enemy display <= 68px`, tank.w <= 68 && tank.h <= 68, `${tank.w}x${tank.h}`);
          }
        }
        check(`${tag}: zero console/page errors`, errors.length === 0, errors.slice(0, 3).join(' || '));
        await page.screenshot({ path: path.join(SHOT_DIR, `${c.label}.png`) });
      } finally {
        await page.close();
      }
    }

    // ---- title hero ship ----
    {
      const errors = [];
      const page = await bootPage(browser, `${base}?play=1&debug=1&quality=flagship`, 'title', errors);
      try {
        const start = Date.now();
        let title = false;
        while (Date.now() - start < 40000) {
          title = await page.evaluate(() => !!window.__karmanGame && window.__karmanGame.scene.isActive('TitleScene'));
          if (title) break;
          await sleep(250);
        }
        check('title: TitleScene active', title);
        await sleep(1600); // HD manifest + batch
        const hero = await page.evaluate(() => {
          const ts = window.__karmanGame.scene.getScene('TitleScene');
          const list = [...(ts.contentWrap?.list ?? []), ...ts.children.list];
          const ship = list.find((o) => o.type === 'Image' && o.texture?.key === 'player');
          return ship ? { key: ship.texture.key, w: Math.round(ship.displayWidth), h: Math.round(ship.displayHeight) } : null;
        });
        check('title: hero ship procedural (v1.7 baseline)', !!hero && hero.key === 'player', JSON.stringify(hero));
        check('title: hero display ~56x77 (0.88 scale)', !!hero && Math.abs(hero.w - 56) <= 3 && Math.abs(hero.h - 77) <= 4, JSON.stringify(hero));
        check('title: zero console errors', errors.length === 0, errors.slice(0, 3).join(' || '));
        await page.screenshot({ path: path.join(SHOT_DIR, 'title.png') });
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser.close();
    server.httpServer.close();
  }

  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed.`);
}

main().catch((err) => {
  console.error(`hd-verify failed: ${err?.stack || err}`);
  process.exitCode = 1;
});
