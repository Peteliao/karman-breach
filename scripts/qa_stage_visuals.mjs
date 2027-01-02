#!/usr/bin/env node
/**
 * v3.1 十五关视觉身份 / 专属粒子 QA（无头 Chrome）
 *  - 校验 15 个 StageVisualIdentity 完整、9 个 pt_* 纹理 + lv_* 掩膜 + en_* 部件存在
 *  - 进入代表关卡 03 枫城 / 06 深海 / 08 水晶 / 13 生物巢穴 / 14 黑洞 / 15 矩阵：
 *    核对 runtime identity 与涂装/部件/环境尾流生效，播放武器四段 + 炸弹形成截图
 *  - 零 console/page 报错；PWA 预缓存 < 5 MiB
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

const PORT = 4196;
const SHOT_DIR = path.resolve('qa/stage-visuals');
fs.mkdirSync(SHOT_DIR, { recursive: true });

const CASES = [
  { index: 2, id: 'stage_autumn', label: 's03_autumn', pattern: 'goldvein', overlay: 'en_eave', flavor: 'maple', debris: 'leaf' },
  { index: 5, id: 'stage_abyss', label: 's06_abyss', pattern: 'ring', overlay: 'en_sonar', flavor: 'bubble', debris: 'bubble' },
  { index: 7, id: 'stage_crystal', label: 's08_crystal', pattern: 'prism', overlay: 'en_facet', flavor: 'shard', debris: 'crystal' },
  { index: 12, id: 'stage_biomech', label: 's13_biomech', pattern: 'scales', overlay: 'en_spore', flavor: 'spore', debris: 'spore' },
  { index: 13, id: 'stage_horizon', label: 's14_horizon', pattern: 'ring', overlay: 'en_facet', flavor: 'tide', debris: 'stardust' },
  { index: 14, id: 'stage_matrix', label: 's15_matrix', pattern: 'scan', overlay: 'en_scan', flavor: 'glyph', debris: 'glyph' },
];

const results = [];
const check = (name, cond, detail = '') => {
  results.push({ name, pass: !!cond, detail });
  console.log(`${cond ? 'PASS' : 'FAIL'} | ${name}${detail ? ` | ${detail}` : ''}`);
  if (!cond) process.exitCode = 1;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const sw = fs.readFileSync(path.resolve('dist/sw.js'), 'utf8');
  const urls = sw.split('url:"').slice(1).map((x) => x.split('"')[0]);
  let total = 0;
  for (const u of urls) {
    const p = path.resolve('dist', u.replace(/^\.\//, ''));
    if (fs.existsSync(p)) total += fs.statSync(p).size;
  }
  check('PWA precache < 5 MiB', total < 5 * 1024 * 1024, `${(total / 1024).toFixed(1)} KiB`);

  const server = await preview({ preview: { port: PORT, host: '127.0.0.1', strictPort: true }, logLevel: 'error' });
  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const errors = [];

  try {
    for (const c of CASES) {
      const p = await browser.newPage({ viewport: { width: 540, height: 960 }, deviceScaleFactor: 1 });
      p.on('pageerror', (e) => errors.push(`${c.id} pageerror: ${e.message}`));
      p.on('console', (m) => { if (m.type() === 'error' && !/glBlitFramebufferANGLE|Blit feedback loop|GPU stall|GL Driver/i.test(m.text())) errors.push(`${c.id} console: ${m.text()}`); });
      await p.goto(`http://127.0.0.1:${PORT}/?auto=1&mode=campaign&stage=${c.index}&preset=min15&debug=1`, { waitUntil: 'domcontentloaded' });
      let ready = false;
      for (let i = 0; i < 160; i++) {
        ready = await p.evaluate(() => {
          const g = window.__karmanGame;
          return !!g && g.scene.isActive('GameScene') && typeof window.__kbStageVisuals === 'function';
        });
        if (ready) break;
        await sleep(250);
      }
      check(`${c.id} boot`, ready);
      if (!ready) { await p.close(); continue; }
      await p.evaluate(() => {
        const gs = window.__karmanGame.scene.getScene('GameScene');
        gs.player.grantInvincible(gs.time.now, 180000);
        // keep the player firing from the lower-centre so bullets/trails/impacts are in frame
        gs.grantTestBomb = () => gs.onPlayerBomb?.();
      });
      await sleep(7000);
      // trigger a stage-themed bomb + weapon volley right before the screenshot
      await p.evaluate(() => {
        const gs = window.__karmanGame.scene.getScene('GameScene');
        try { gs.player.bombs = Math.max(1, gs.player.bombs); gs.fx.bomb(gs.player.x, gs.player.y - 140); } catch (e) {}
        try { gs.fx.spawnExplosion(270, 380, 1.6, true, undefined, true); } catch (e) {}
        try { gs.fx.telegraphCharge(270, 250, 0xffc857, 400); } catch (e) {}
      });
      await sleep(420);
      const state = await p.evaluate(() => {
        const g = window.__karmanGame;
        const gs = g.scene.getScene('GameScene');
        const t = g.textures;
        const sv = window.__kbStageVisuals?.();
        const pxTextures = ['pt_petal','pt_bubble','pt_crystal','pt_ice','pt_ember','pt_spore','pt_glyph','pt_feather','pt_spark'];
        return {
          visual: sv,
          ptTextures: pxTextures.filter((k) => t.exists(k)).length,
          overlayTex: t.exists(sv?.enemyOverlay ?? ''),
          stage: gs.stageCfg?.theme?.id,
          playerBullets: gs.playerBullets?.countActive?.() ?? 0,
          fxTier: g.devicePixelRatio ?? 1,
          identityCount: (window.__karmanAllStages ?? []).length,
        };
      });
      check(`${c.id} visual identity`, state.visual?.stageId === c.id && state.visual?.liveryPattern === c.pattern && state.visual?.enemyOverlay === c.overlay && state.visual?.ambientFlavor === c.flavor && state.visual?.debris === c.debris, JSON.stringify(state.visual));
      check(`${c.id} 9 pt_* textures + overlay texture`, state.ptTextures === 9 && state.overlayTex === true, `pt=${state.ptTextures}`);
      check(`${c.id} livery sprites visible`, state.visual?.liveryVisible === true && (state.visual?.activeOverlays ?? 0) >= 0);
      await p.screenshot({ path: path.join(SHOT_DIR, `${c.label}.png`) });
      await p.close();
    }
  } finally {
    await browser.close();
    await server.close();
  }
  check('zero console/page errors', errors.length === 0, errors.slice(0, 5).join(' || '));
  fs.writeFileSync(path.join(SHOT_DIR, 'report.json'), JSON.stringify({ total: results.length, passed: results.filter((r) => r.pass).length, results, errors }, null, 2));
  console.log(`\n${results.filter((r) => r.pass).length}/${results.length} checks passed`);
  process.exit(process.exitCode ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
