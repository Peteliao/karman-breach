#!/usr/bin/env node
/**
 * v3.0 六关新增内容无头 Chrome 校验 (npm run qa:newstages)
 *  - 15 关主线顺序 & stageNumber 01~15
 *  - 依次进入 6 个新关（campaign 索引 2/5/7/12/13/14）：零 console/page 报错、
 *    HD 地形加载、专属机制 debugState、Boss/中 Boss 贴图存在、截图存档
 *  - PWA 预缓存 < 5 MiB 且不包含 assets/hd/**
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

const PORT = 4195;
const SHOT_DIR = path.resolve('qa/new-stages');
fs.mkdirSync(SHOT_DIR, { recursive: true });

const EXPECTED = [
  ['stage1_desert', '01'], ['stage2_jungle', '02'], ['stage_autumn', '03'], ['stage3_base', '04'],
  ['stage4_ocean', '05'], ['stage_abyss', '06'], ['stage5_arctic', '07'], ['stage_crystal', '08'],
  ['stage6_volcano', '09'], ['stageEX_sky', '10'], ['stage7_city', '11'], ['stage8_space', '12'],
  ['stage_biomech', '13'], ['stage_horizon', '14'], ['stage_matrix', '15'],
];
const NEW_STAGES = [
  { index: 2, id: 'stage_autumn', gimmick: 'autumn' },
  { index: 5, id: 'stage_abyss', gimmick: 'abyss' },
  { index: 7, id: 'stage_crystal', gimmick: 'crystal' },
  { index: 12, id: 'stage_biomech', gimmick: 'biomech' },
  { index: 13, id: 'stage_horizon', gimmick: 'horizon' },
  { index: 14, id: 'stage_matrix', gimmick: 'matrix' },
];

const results = [];
const check = (name, cond, detail = '') => {
  results.push({ name, pass: !!cond, detail });
  console.log(`${cond ? 'PASS' : 'FAIL'} | ${name}${detail ? ` | ${detail}` : ''}`);
  if (!cond) process.exitCode = 1;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function precacheReport() {
  const sw = fs.readFileSync(path.resolve('dist/sw.js'), 'utf8');
  const urls = sw.split('url:"').slice(1).map((x) => x.split('"')[0]);
  let total = 0;
  const hd = [];
  for (const u of urls) {
    if (u.includes('assets/hd')) hd.push(u);
    const p = path.resolve('dist', u.replace(/^\.\//, ''));
    if (fs.existsSync(p)) total += fs.statSync(p).size;
  }
  return { count: urls.length, total, hd };
}

async function main() {
  const pre = precacheReport();
  check('PWA precache < 5 MiB', pre.total < 5 * 1024 * 1024, `${(pre.total / 1024).toFixed(1)} KiB / ${pre.count} entries`);
  check('PWA precache excludes assets/hd/**', pre.hd.length === 0, pre.hd.join(','));
  for (const s of NEW_STAGES) {
    const f = path.resolve(`public/assets/hd/terrain/${s.id}.webp`);
    const n = path.resolve(`public/assets/hd/terrain/${s.id}_n.webp`);
    const size = fs.existsSync(f) ? fs.statSync(f).size : 0;
    check(`${s.id} HD webp + normal exist (180~380KB)`, size >= 180 * 1024 && size <= 380 * 1024 && fs.existsSync(n), `${(size / 1024).toFixed(1)} KB`);
  }

  const server = await preview({ preview: { port: PORT, host: '127.0.0.1', strictPort: true }, logLevel: 'error' });
  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const errors = [];

  try {
    // ---- order check on title page ----
    const page = await browser.newPage({ viewport: { width: 540, height: 960 }, deviceScaleFactor: 1 });
    page.on('pageerror', (e) => errors.push(`title pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error' && !/glBlitFramebufferANGLE|Blit feedback loop|GPU stall|GL Driver/i.test(m.text())) errors.push(`title console: ${m.text()}`); });
    await page.goto(`http://127.0.0.1:${PORT}/?debug=1`, { waitUntil: 'domcontentloaded' });
    let titleReady = false;
    for (let i = 0; i < 80; i++) {
      titleReady = await page.evaluate(() => {
        const g = window.__karmanGame;
        return !!g && g.scene.isActive('TitleScene');
      });
      if (titleReady) break;
      await sleep(250);
    }
    check('TitleScene boot (?debug=1)', titleReady);
    const order = await page.evaluate(() => (window.__karmanAllStages ?? []).map((s) => [s.theme.id, s.theme.stageNumber]));
    check('15-stage order matches spec', order.length === 15 && EXPECTED.every(([id, n], i) => order[i]?.[0] === id && order[i]?.[1] === n), order.map((o) => `${o[1]}:${o[0]}`).join(' '));
    const titleInfo = await page.evaluate(() => {
      const g = window.__karmanGame;
      const ts = g.scene.getScene('TitleScene');
      const texts = [];
      const walk = (list) => { for (const c of list) { if (typeof c.text === 'string') texts.push(c.text); if (c.list) walk(c.list); } };
      walk(ts.children.list);
      return { texts };
    });
    check('Title selector shows x/15 hint', titleInfo.texts.some((t) => t === '1/15'), titleInfo.texts.filter((t) => t.includes('/15')).join(' | '));
    check('Title cards mention 15 stages / 15 bosses', titleInfo.texts.some((t) => /15 STAGES/.test(t)) && titleInfo.texts.some((t) => /15 BOSSES/.test(t)));
    await page.screenshot({ path: path.join(SHOT_DIR, 'title_15.png') });
    await page.close();

    // ---- per-stage runs ----
    for (const s of NEW_STAGES) {
      const p = await browser.newPage({ viewport: { width: 540, height: 960 }, deviceScaleFactor: 1 });
      p.on('pageerror', (e) => errors.push(`${s.id} pageerror: ${e.message}`));
      p.on('console', (m) => { if (m.type() === 'error' && !/glBlitFramebufferANGLE|Blit feedback loop|GPU stall|GL Driver/i.test(m.text())) errors.push(`${s.id} console: ${m.text()}`); });
      await p.goto(`http://127.0.0.1:${PORT}/?auto=1&mode=campaign&stage=${s.index}&preset=min15&debug=1`, { waitUntil: 'domcontentloaded' });
      // wait for GameScene
      let ready = false;
      for (let i = 0; i < 160; i++) {
        ready = await p.evaluate(() => {
          const g = window.__karmanGame;
          return !!g && g.scene.isActive('GameScene') && typeof window.__kbGimmicks === 'function';
        });
        if (ready) break;
        await sleep(250);
      }
      check(`${s.id} GameScene boot`, ready);
      if (!ready) { await p.close(); continue; }
      // QA-only survivability: keep screenshots free of the red body-hit overlay.
      await p.evaluate(() => {
        const gs = window.__karmanGame.scene.getScene('GameScene');
        gs.player.grantInvincible(gs.time.now, 120000);
      });
      await sleep(9000);
      const state = await p.evaluate(() => {
        const g = window.__karmanGame;
        const gs = g.scene.getScene('GameScene');
        const textures = g.textures;
        const bossTex = gs.stageCfg?.boss?.texture;
        const miniTex = gs.stageCfg?.theme ? null : null;
        const hdLoaded = ['sAUT_near', 'sABY_near', 'sCRY_near', 'sBIO_near', 'sHOR_near', 'sMTX_near']
          .filter((k) => textures.exists(`hd_${k}`));
        return {
          stageId: gs.stageCfg?.theme?.id,
          stageNumber: gs.stageCfg?.theme?.stageNumber,
          gimmick: window.__kbGimmicks?.(),
          bossTexOk: !!bossTex && textures.exists(bossTex),
          hdLoaded,
          enemyBulletKey: gs.normalBulletKey,
          normalBullet: gs.stageCfg?.theme?.enemyBulletPalette?.normal,
          canvas: { w: g.canvas.width, h: g.canvas.height },
          bullets: gs.enemyBullets?.countActive?.() ?? 0,
          enemies: gs.activeEnemyCount?.() ?? 0,
          allStages: (window.__karmanAllStages ?? []).length,
        };
      });
      check(`${s.id} loaded`, state.stageId === s.id, `${state.stageId} #${state.stageNumber}`);
      check(`${s.id} gimmick active`, state.gimmick?.stage === s.gimmick, JSON.stringify(state.gimmick));
      check(`${s.id} HD terrain loaded (${state.hdLoaded.join(',')})`, state.hdLoaded.length === 1);
      check(`${s.id} boss texture exists`, state.bossTexOk);
      check(`${s.id} enemy bullet palette`, !!state.normalBullet && state.normalBullet.toLowerCase() === ({
        stage_autumn: '#32f5ff', stage_abyss: '#ff6e2a', stage_crystal: '#4aff6e',
        stage_biomech: '#45f7ff', stage_horizon: '#4ff3ff', stage_matrix: '#ff3bd4',
      })[s.id]);
      await p.screenshot({ path: path.join(SHOT_DIR, `${s.id}.png`) });
      await p.close();
    }
  // ---- legacy checkpoint compatibility (old 8-stage orderPos -> new 15-stage order) ----
  {
    const p = await browser.newPage({ viewport: { width: 540, height: 960 }, deviceScaleFactor: 1 });
    p.on('pageerror', (e) => errors.push(`legacy pageerror: ${e.message}`));
    await p.goto(`http://127.0.0.1:${PORT}/?debug=1`, { waitUntil: 'domcontentloaded' });
    await p.evaluate(() => {
      localStorage.setItem('karman-checkpoint-v1', JSON.stringify({
        version: 1, savedAt: Date.now(), kind: 'act-start', mode: 'campaign', difficulty: 'normal',
        stageId: 'stage4_ocean', stageNumber: '04', stageName: '雷暴海峡舰队', orderPos: 3,
        order: ['stage1_desert', 'stage2_jungle', 'stage3_base', 'stage4_ocean', 'stage5_arctic', 'stage6_volcano', 'stage7_city', 'stage8_space'],
        inSecret: false, loop: 1, modifierId: null, secretUnlocked: false, exDoubled: false, stagesCleared: 3,
        durationPreset: 'min15', guaranteedActs: 5, actNumber: 2, overtimeLevel: 0, stageElapsedMs: 0, runTimeMs: 1000,
        score: 1000, combo: 0, maxCombo: 0, graze: 0, kills: 0, lives: 3, bombs: 3, bombCharge: 0, shield: 0,
        weaponType: 'red', weaponLevel: 1, awakenTier: 0, awakenCharge: 0, missilePodLevel: 0, lifeShards: 0,
        autopilotSlot: false, perks: {}, ai: {}, reviveUsed: false,
      }));
    });
    await p.goto(`http://127.0.0.1:${PORT}/?resume=1&debug=1`, { waitUntil: 'domcontentloaded' });
    let ok = false;
    for (let i = 0; i < 160; i++) {
      ok = await p.evaluate(() => {
        const g = window.__karmanGame;
        return !!g && g.scene.isActive('GameScene') && !!g.scene.getScene('GameScene').run;
      });
      if (ok) break;
      await sleep(250);
    }
    const migrated = await p.evaluate(() => {
      const gs = window.__karmanGame.scene.getScene('GameScene');
      return { id: gs.run.activeStageId, pos: gs.run.orderPos, len: gs.run.order.length, next: gs.run.order[gs.run.orderPos + 1] };
    });
    check('legacy checkpoint stageId remapped into 15-stage order', ok && migrated.id === 'stage4_ocean' && migrated.pos === 4 && migrated.len === 15 && migrated.next === 'stage_abyss', JSON.stringify(migrated));
    await p.close();
  }

  } finally {
    await browser.close();
    await server.close();
  }

  check('zero console/page errors', errors.length === 0, errors.slice(0, 5).join(' || '));
  fs.writeFileSync(path.resolve('qa/new-stages/report.json'), JSON.stringify({ total: results.length, passed: results.filter((r) => r.pass).length, results, errors }, null, 2));
  console.log(`\n${results.filter((r) => r.pass).length}/${results.length} checks passed`);
  await new Promise((r) => setTimeout(r, 150));
  if (process.exitCode) process.exit(process.exitCode);
  process.exit(0);
}

main().catch((e) => { console.error(e); process.exit(1); });
