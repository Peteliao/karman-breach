#!/usr/bin/env node
/**
 * UI 修复验收（无头 Chrome）：
 *  1. DOM 弹层输入隔离：设置面板内点「自动连射」等文字不再穿透打开 15 关选关面板；
 *     选关面板内点卡片也不穿透触发底层标题热区。
 *  2. 15 关选关面板：点选卡片后弹窗保持打开、高亮/标题/当前选中 同步更新；
 *     「关闭返回」不启动游戏并保留选择；「直接出发」进入所选关卡。
 *  3. 08 水晶关水晶柱：任意武器（默认红散）射击真实扣血并反馈；战机撞柱被推挤 + 闪光/火花；
 *     13 巢穴肉瘤碰撞同样有反馈；均不扣玩家生命。
 *  4. 从 15 关面板进入 → 暂停 → 返回首页：标题页正常出现且可交互、零报错（含二次进入覆盖确认）。
 *
 * 视口：390×844 DPR3（safe 47/34，触屏）与 1280×800 DPR2（鼠标）。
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

const PORT = 4179;
const SHOT_DIR = path.resolve('qa/ui-fixes');
fs.mkdirSync(SHOT_DIR, { recursive: true });

const results = [];
const check = (name, cond, detail = '') => {
  results.push({ name, pass: !!cond, detail });
  console.log(`${cond ? 'PASS' : 'FAIL'} | ${name}${detail ? ` | ${detail}` : ''}`);
  if (!cond) process.exitCode = 1;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const VIEWPORTS = [
  { name: 'iphone-390x844', width: 390, height: 844, dpr: 3, safeTop: 47, safeBottom: 34, touch: true },
  { name: 'pc-1280x800', width: 1280, height: 800, dpr: 2, safeTop: 0, safeBottom: 0, touch: false },
];

async function makePage(browser, vp, errors, tag) {
  const ctx = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    deviceScaleFactor: vp.dpr,
    isMobile: vp.touch,
    hasTouch: vp.touch,
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${tag} pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/glBlitFramebufferANGLE|Blit feedback loop|GPU stall|GL Driver|WebGL: INVALID/i.test(m.text())) {
      errors.push(`${tag} console: ${m.text()}`);
    }
  });
  if (vp.safeTop || vp.safeBottom) {
    const cdp = await ctx.newCDPSession(page);
    try {
      await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: vp.safeTop, bottom: vp.safeBottom, left: 0, right: 0 } });
    } catch { /* optional */ }
  }
  return { ctx, page };
}

const tapAt = async (page, vp, pt) => {
  if (vp.touch) await page.touchscreen.tap(pt.x, pt.y);
  else await page.mouse.click(pt.x, pt.y);
};

const waitTitle = (page) => page.waitForFunction(() => {
  const g = window.__karmanGame;
  return !!g && g.scene.isActive('TitleScene') && !!g.scene.getScene('TitleScene').contentWrap;
}, null, { timeout: 30000 });

const titlePts = (page) => page.evaluate(() => {
  const g = window.__karmanGame;
  const ts = g.scene.getScene('TitleScene');
  const c = document.querySelector('#game-container canvas').getBoundingClientRect();
  const s = c.width / 540;
  const wy = ts.contentWrap?.y ?? 0;
  const d0 = ts.diffPillMeta[0];
  return {
    settings: { x: c.left + 406 * s, y: c.top + (ts.topBarC.y + 36) * s },
    stageSel: { x: c.left + 270 * s, y: c.top + (wy + 588) * s },
    diffEasy: { x: c.left + (d0.x + d0.w / 2) * s, y: c.top + (wy + d0.y) * s },
    confirmOverwrite: { x: c.left + 162 * s, y: c.top + (wy + 548) * s },
    scale: s,
  };
});

async function openSettingsLayer(page, vp) {
  const pts = await titlePts(page);
  await tapAt(page, vp, pts.settings);
  await page.waitForSelector('#kb-layer-title-settings', { timeout: 3000 });
  await sleep(350);
  return pts;
}

async function skipSplashAndWaitGame(page, vp) {
  // The launch may or may not show the healthy-play splash (今日跳过 / URL flags).
  await page.waitForFunction(() => !!document.getElementById('kb-hp') || !!window.__karmanGame?.scene.isActive('GameScene'), null, { timeout: 6000 });
  if (await page.evaluate(() => !!document.getElementById('kb-hp'))) {
    await sleep(520);
    await tapAt(page, vp, { x: vp.width * 0.5, y: vp.height * 0.3 });
  }
  await page.waitForFunction(() => {
    const g = window.__karmanGame;
    return !!g && g.scene.isActive('GameScene') && g.scene.isActive('HUDScene');
  }, null, { timeout: 15000 });
  await sleep(500);
}

async function pauseAndExit(page, vp) {
  const p = await page.evaluate(() => {
    const g = window.__karmanGame;
    const hud = g.scene.getScene('HUDScene');
    const c = document.querySelector('#game-container canvas').getBoundingClientRect();
    const s = c.width / 540;
    return { x: c.left + 450 * s, y: c.top + (hud.topHud.y + 27) * s };
  });
  await tapAt(page, vp, p);
  await page.waitForSelector('#kb-layer-pause', { timeout: 4000 });
  await sleep(320);
  await page.locator('#kb-layer-pause [data-act="exit"]').click();
  await sleep(1300);
}

/* ------------------------------------------------------------------ */
/*  A. Title modals: input isolation + keep-open stage selection       */
/* ------------------------------------------------------------------ */
async function runTitleChecks(browser, base, vp, errors) {
  const tag = vp.name;
  const { ctx, page } = await makePage(browser, vp, errors, tag);
  await page.goto(`${base}/?play=1&debug=1`, { waitUntil: 'domcontentloaded' });
  await waitTitle(page);
  await sleep(700);

  /* ---- A1. settings modal must swallow every tap inside it ---- */
  const pts = await openSettingsLayer(page, vp);
  // exact glyph rect of「自动连射」inside the help text
  const autoFirePt = await page.evaluate(() => {
    const p = document.querySelector('#kb-layer-title-settings .kb-set-help p');
    const node = [...p.childNodes].find((n) => n.nodeType === 3 && n.textContent.includes('自动连射'));
    const r = document.createRange();
    const i = node.textContent.indexOf('自动连射');
    r.setStart(node, i); r.setEnd(node, i + 4);
    const b = r.getBoundingClientRect();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  });
  await tapAt(page, vp, autoFirePt);
  await sleep(500);
  const afterAutoFire = await page.evaluate(() => {
    const ts = window.__karmanGame.scene.getScene('TitleScene');
    return {
      layers: [...document.querySelectorAll('.kb-layer')].map((n) => n.id),
      settingsOpen: ts.settingsOpen, stageModalOpen: ts.stageModalOpen, confirmOpen: ts.confirmOpen, starting: ts.starting,
    };
  });
  check(`${tag} tapping「自动连射」text inside settings does NOT open the 15-stage grid`,
    afterAutoFire.settingsOpen === true && afterAutoFire.stageModalOpen === false && afterAutoFire.layers.length === 1 && afterAutoFire.layers[0] === 'kb-layer-title-settings',
    JSON.stringify(afterAutoFire));

  // sweep other body spots (quality pills, descriptions, footer) — nothing may leak through
  const sweep = await page.evaluate(() => {
    const pick = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height * 0.5 };
    };
    return [pick('.kb-set-help p.dim'), pick('.kb-set-toggle-row b'), pick('.kb-set-hint')].filter(Boolean);
  });
  for (const pt of sweep) { await tapAt(page, vp, pt); await sleep(180); }
  const afterSweep = await page.evaluate(() => {
    const ts = window.__karmanGame.scene.getScene('TitleScene');
    return { layers: [...document.querySelectorAll('.kb-layer')].map((n) => n.id), settingsOpen: ts.settingsOpen, stageModalOpen: ts.stageModalOpen, starting: ts.starting };
  });
  check(`${tag} sweeping settings body text / footer never triggers a title zone`,
    afterSweep.settingsOpen === true && afterSweep.stageModalOpen === false && afterSweep.layers.length === 1 && afterSweep.layers[0] === 'kb-layer-title-settings',
    JSON.stringify(afterSweep));
  await page.screenshot({ path: path.join(SHOT_DIR, `${tag}-settings-tap.png`) });

  // backdrop tap still closes ONLY settings
  const backPt = await page.evaluate(() => {
    const r = document.getElementById('kb-layer-title-settings').getBoundingClientRect();
    return { x: r.left + 4, y: r.top + r.height * 0.5 };
  });
  await tapAt(page, vp, backPt);
  await sleep(420);
  const closed = await page.evaluate(() => ({
    layers: [...document.querySelectorAll('.kb-layer')].map((n) => n.id),
    settingsOpen: window.__karmanGame.scene.getScene('TitleScene').settingsOpen,
  }));
  check(`${tag} backdrop tap closes settings only`, closed.settingsOpen === false && closed.layers.length === 0, JSON.stringify(closed));

  /* ---- A2. 15-stage grid: keep-open selection ---- */
  await tapAt(page, vp, pts.stageSel);
  await page.waitForSelector('#kb-layer-stage-select .kb-stage-item', { timeout: 3000 });
  await sleep(420);

  // tapping header text / footer inside the open grid must not hit title zones either
  const gridLeak = await page.evaluate(() => {
    const head = document.querySelector('#kb-layer-stage-select .kb-stage-head p').getBoundingClientRect();
    return { x: head.x + head.width / 2, y: head.y + head.height / 2 };
  });
  await tapAt(page, vp, gridLeak);
  await sleep(260);
  const gridStill = await page.evaluate(() => {
    const ts = window.__karmanGame.scene.getScene('TitleScene');
    return { layer: !!document.getElementById('kb-layer-stage-select'), stageModalOpen: ts.stageModalOpen, starting: ts.starting, hp: !!document.getElementById('kb-hp') };
  });
  check(`${tag} grid header tap stays inside grid (no title leak / no launch)`, gridStill.layer && gridStill.stageModalOpen && !gridStill.starting && !gridStill.hp, JSON.stringify(gridStill));

  await page.locator('#kb-layer-stage-select .kb-stage-item[data-stage="1"]').click();
  await sleep(380);
  const pick02 = await page.evaluate(() => {
    const ts = window.__karmanGame.scene.getScene('TitleScene');
    const sel = document.querySelector('#kb-layer-stage-select .kb-stage-item.is-selected');
    return {
      layer: !!document.getElementById('kb-layer-stage-select'), modalOpen: ts.stageModalOpen,
      selected: ts.selectedStage, selector: ts.selectorText.text,
      cardSelected: sel ? Number(sel.dataset.stage) : -1,
      current: document.querySelector('#kb-layer-stage-select [data-role="current"]')?.textContent ?? '',
      launchStage: document.querySelector('#kb-layer-stage-select [data-act="stage-launch"]')?.dataset.stage ?? '',
      selCount: document.querySelectorAll('#kb-layer-stage-select .kb-stage-item.is-selected').length,
    };
  });
  check(`${tag} pick 02 keeps the grid OPEN and moves the highlight`, pick02.layer && pick02.modalOpen && pick02.selected === 1 && pick02.cardSelected === 1 && pick02.selCount === 1 && pick02.launchStage === '1' && /02/.test(pick02.current), JSON.stringify(pick02));
  check(`${tag} pick 02 updates title selector behind the grid`, /STAGE 02/.test(pick02.selector), pick02.selector);

  await page.locator('#kb-layer-stage-select .kb-stage-item[data-stage="7"]').click();
  await sleep(380);
  const pick08 = await page.evaluate(() => {
    const ts = window.__karmanGame.scene.getScene('TitleScene');
    const sel = document.querySelector('#kb-layer-stage-select .kb-stage-item.is-selected');
    return {
      layer: !!document.getElementById('kb-layer-stage-select'), selected: ts.selectedStage, selector: ts.selectorText.text,
      cardSelected: sel ? Number(sel.dataset.stage) : -1,
      current: document.querySelector('#kb-layer-stage-select [data-role="current"]')?.textContent ?? '',
      launchStage: document.querySelector('#kb-layer-stage-select [data-act="stage-launch"]')?.dataset.stage ?? '',
    };
  });
  check(`${tag} pick 08 (水晶) keeps grid open, footer & title follow`, pick08.layer && pick08.selected === 7 && pick08.cardSelected === 7 && pick08.launchStage === '7' && /水晶/.test(pick08.current) && /STAGE 08/.test(pick08.selector), JSON.stringify(pick08));
  await page.screenshot({ path: path.join(SHOT_DIR, `${tag}-grid-selected.png`) });

  // 关闭返回: dismiss only, keep selection, do not launch
  await page.locator('#kb-layer-stage-select .kb-stage-btn.ghost').click();
  await sleep(420);
  const afterClose = await page.evaluate(() => {
    const g = window.__karmanGame; const ts = g.scene.getScene('TitleScene');
    return { layer: !!document.getElementById('kb-layer-stage-select'), modalOpen: ts.stageModalOpen, selected: ts.selectedStage, selector: ts.selectorText.text, inGame: g.scene.isActive('GameScene'), hp: !!document.getElementById('kb-hp') };
  });
  check(`${tag} 关闭返回 closes grid without launching & keeps 08`, !afterClose.layer && !afterClose.modalOpen && !afterClose.inGame && !afterClose.hp && afterClose.selected === 7 && /STAGE 08/.test(afterClose.selector), JSON.stringify(afterClose));
  await page.screenshot({ path: path.join(SHOT_DIR, `${tag}-title-after-close.png`) });

  // reopen → pick 15 → still open → 直接出发 launches it
  await tapAt(page, vp, pts.stageSel);
  await page.waitForSelector('#kb-layer-stage-select .kb-stage-item', { timeout: 3000 });
  await sleep(380);
  const initialSelectedVisible = await page.evaluate(() => {
    const sel = document.querySelector('#kb-layer-stage-select .kb-stage-item.is-selected');
    const grid = document.querySelector('#kb-layer-stage-select .kb-stage-grid').getBoundingClientRect();
    const r = sel?.getBoundingClientRect();
    return { idx: sel ? Number(sel.dataset.stage) : -1, inView: !!r && r.top >= grid.top - 1 && r.bottom <= grid.bottom + 1 };
  });
  check(`${tag} reopening grid auto-scrolls the current selection (08) into view`, initialSelectedVisible.idx === 7 && initialSelectedVisible.inView, JSON.stringify(initialSelectedVisible));

  await page.locator('#kb-layer-stage-select .kb-stage-item[data-stage="14"]').click();
  await sleep(380);
  const pick15 = await page.evaluate(() => {
    const ts = window.__karmanGame.scene.getScene('TitleScene');
    return {
      layer: !!document.getElementById('kb-layer-stage-select'), selected: ts.selectedStage,
      launchStage: document.querySelector('#kb-layer-stage-select [data-act="stage-launch"]')?.dataset.stage ?? '',
      selector: ts.selectorText.text,
    };
  });
  check(`${tag} pick 15 (矩阵空间) stays open & retargets 直接出发`, pick15.layer && pick15.selected === 14 && pick15.launchStage === '14' && /STAGE 15/.test(pick15.selector), JSON.stringify(pick15));
  await page.locator('#kb-layer-stage-select [data-act="stage-launch"]').click();
  await skipSplashAndWaitGame(page, vp);
  const launched = await page.evaluate(() => {
    const g = window.__karmanGame;
    const gs = g.scene.isActive('GameScene') ? g.scene.getScene('GameScene') : null;
    return { inGame: !!gs, stage: gs?.run?.activeStageId, layer: !!document.getElementById('kb-layer-stage-select') };
  });
  check(`${tag} 直接出发 launches the picked stage 15 (stage_matrix)`, launched.inGame && launched.stage === 'stage_matrix' && !launched.layer, JSON.stringify(launched));

  /* ---- A3. pause → 返回首页 must land on a live, interactive title ---- */
  await pauseAndExit(page, vp);
  const back1 = await page.evaluate(() => {
    const g = window.__karmanGame; const ts = g.scene.getScene('TitleScene');
    return {
      active: g.scene.getScenes(true).map((s) => s.scene.key),
      titleStatus: ts?.sys?.settings?.status,
      layers: [...document.querySelectorAll('.kb-layer,#kb-hp')].map((n) => n.id),
      gameActive: g.scene.isActive('GameScene'), hudActive: g.scene.isActive('HUDScene'),
      frame: g.loop.frame,
    };
  });
  await sleep(500);
  const frame2 = await page.evaluate(() => window.__karmanGame.loop.frame);
  check(`${tag} 返回首页 (from stage-grid run) returns to a RUNNING title, game stopped, no stale layers`,
    back1.active.length === 1 && back1.active[0] === 'TitleScene' && back1.titleStatus === 5 && back1.layers.length === 0 && !back1.gameActive && !back1.hudActive,
    JSON.stringify(back1));
  check(`${tag} render loop keeps running after 返回首页 (no freeze)`, frame2 - back1.frame >= 8, `frames +${frame2 - back1.frame}`);

  // title canvas still responds: tap 游侠 difficulty pill
  const beforeDiff = await page.evaluate(() => window.__karmanGame.scene.getScene('TitleScene').diffButtons.find((b) => b.mode === 'easy')?.label.style.color);
  await tapAt(page, vp, pts.diffEasy);
  await sleep(320);
  const afterDiff = await page.evaluate(() => window.__karmanGame.scene.getScene('TitleScene').diffButtons.find((b) => b.mode === 'easy')?.label.style.color);
  check(`${tag} title is interactive after 返回首页 (难度 pill responds)`, afterDiff !== beforeDiff && /f4fbff/.test(afterDiff), `${beforeDiff} → ${afterDiff}`);
  await page.screenshot({ path: path.join(SHOT_DIR, `${tag}-after-exit.png`) });

  // second round through the checkpoint overwrite-confirm path → still returns cleanly
  await tapAt(page, vp, pts.stageSel);
  await page.waitForSelector('#kb-layer-stage-select .kb-stage-item', { timeout: 3000 });
  await sleep(420);
  await page.locator('#kb-layer-stage-select .kb-stage-item[data-stage="2"]').click();
  await sleep(380);
  await page.locator('#kb-layer-stage-select [data-act="stage-launch"]').click();
  await sleep(500);
  const confirmShown = await page.evaluate(() => window.__karmanGame.scene.getScene('TitleScene').confirmOpen);
  if (confirmShown) {
    const p2 = await titlePts(page);
    await tapAt(page, vp, p2.confirmOverwrite);
    await sleep(420);
  }
  await skipSplashAndWaitGame(page, vp);
  await pauseAndExit(page, vp);
  const back2 = await page.evaluate(() => {
    const g = window.__karmanGame; const ts = g.scene.getScene('TitleScene');
    return { active: g.scene.getScenes(true).map((s) => s.scene.key), titleStatus: ts?.sys?.settings?.status, layers: [...document.querySelectorAll('.kb-layer,#kb-hp')].map((n) => n.id), frame: g.loop.frame };
  });
  await sleep(450);
  const f3 = await page.evaluate(() => window.__karmanGame.loop.frame);
  check(`${tag} 2nd 返回首页 (overwrite-confirm path) still returns to RUNNING title`, back2.active.length === 1 && back2.active[0] === 'TitleScene' && back2.titleStatus === 5 && back2.layers.length === 0 && f3 - back2.frame >= 7, JSON.stringify({ ...back2, frames: f3 - back2.frame }));

  await ctx.close();
}

/* ------------------------------------------------------------------ */
/*  B. Crystal pillar: all-weapon damage + collision feedback          */
/* ------------------------------------------------------------------ */
async function runCrystalChecks(browser, base, vp, errors) {
  const tag = vp.name;
  const { ctx, page } = await makePage(browser, vp, errors, tag);
  await page.goto(`${base}/?play=1&debug=1&splash=0&auto=1&mode=campaign&stage=7&preset=min15`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => {
    const g = window.__karmanGame;
    return !!g && g.scene.isActive('GameScene') && g.scene.isActive('HUDScene') && !!g.scene.getScene('HUDScene').state;
  }, null, { timeout: 30000 });
  await sleep(900);
  const prep = await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    gs.player.grantInvincible(gs.time.now, 900000); // isolate from stray enemies
    gs.director.stopForFinalBoss();
    gs.clearRemainingEnemies();
    gs.enemyBullets.clearAll();
    const st = gs.gimmicks.debugState();
    return { stage: gs.run.activeStageId, hp: st.crystalHp, bumps: st.crystalBumps, lives: gs.run.lives };
  });
  check(`${tag} stage 08 loads 5 crystal pillars with HP bars`, prep.stage === 'stage_crystal' && prep.hp.length === 5 && prep.hp.every((h) => h > 0), JSON.stringify(prep));

  /* ---- red-spread (default weapon) must damage the middle crystal (x=270,y=640) ---- */
  await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    gs.player.x = 270;
    gs.player.y = 800; // below the crystal so auto-fire flies straight into it
  });
  await sleep(1500);
  const afterShoot = await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const st = gs.gimmicks.debugState();
    return { hp: st.crystalHp, weapon: gs.player.weaponType, level: gs.player.weaponLevel, lives: gs.run.lives };
  });
  check(`${tag} default weapon (red spread) damages the crystal pillar`, afterShoot.hp[2] < prep.hp[2] && afterShoot.hp[2] >= 0, `crystal#3 hp ${prep.hp[2]} → ${afterShoot.hp[2]} (weapon=${afterShoot.weapon} Lv.${afterShoot.level})`);
  await page.screenshot({ path: path.join(SHOT_DIR, `${tag}-crystal-shoot.png`) });

  /* ---- flying into a crystal: pushed out + bump feedback, no life lost ---- */
  const c0 = { x: 96, y: 360 };
  const bump = await page.evaluate(async (c) => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    gs.player.x = c.x;
    gs.player.y = c.y;
    const b0 = gs.gimmicks.debugState().crystalBumps;
    await sleep(260);
    const p = gs.player;
    const st = gs.gimmicks.debugState();
    return { dist: Math.hypot(p.x - c.x, p.y - c.y), bumps: st.crystalBumps - b0, lives: gs.run.lives, hp0: st.crystalHp[0] };
  }, c0);
  check(`${tag} flying into a crystal pushes the ship out (solid) & fires bump feedback, no life lost`,
    bump.dist >= 33 && bump.dist <= 46 && bump.bumps >= 1 && bump.lives === prep.lives,
    JSON.stringify(bump));

  await ctx.close();
}

/* ------------------------------------------------------------------ */
/*  C. Biomech tumor contact feedback (other maps audit)               */
/* ------------------------------------------------------------------ */
async function runTumorChecks(browser, base, vp, errors) {
  const tag = vp.name;
  const { ctx, page } = await makePage(browser, vp, errors, tag);
  await page.goto(`${base}/?play=1&debug=1&splash=0&auto=1&mode=campaign&stage=12&preset=min15`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => {
    const g = window.__karmanGame;
    return !!g && g.scene.isActive('GameScene') && g.scene.isActive('HUDScene') && !!g.scene.getScene('HUDScene').state;
  }, null, { timeout: 30000 });
  await sleep(900);
  const res = await page.evaluate(async () => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    gs.player.grantInvincible(gs.time.now, 900000);
    gs.director.stopForFinalBoss();
    gs.clearRemainingEnemies();
    const t = { x: 110, y: 310 };
    const b0 = gs.gimmicks.debugState().tumorBumps;
    gs.player.x = t.x;
    gs.player.y = t.y;
    await sleep(280);
    const p = gs.player;
    return { stage: gs.run.activeStageId, dist: Math.hypot(p.x - t.x, p.y - t.y), bumps: gs.gimmicks.debugState().tumorBumps - b0 };
  });
  check(`${tag} stage 13 tumor contact: ship pushed out with bump feedback`, res.stage === 'stage_biomech' && res.dist >= 29 && res.dist <= 44 && res.bumps >= 1, JSON.stringify(res));
  await ctx.close();
}

async function main() {
  const server = await preview({ preview: { port: PORT, host: '127.0.0.1', strictPort: true }, logLevel: 'error' });
  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const errors = [];
  const base = `http://127.0.0.1:${PORT}`;
  try {
    for (const vp of VIEWPORTS) {
      await runTitleChecks(browser, base, vp, errors);
      await runCrystalChecks(browser, base, vp, errors);
      await runTumorChecks(browser, base, vp, errors);
    }
  } finally {
    await browser.close();
    await server.close();
  }
  check('zero console / page errors', errors.length === 0, errors.slice(0, 5).join(' || '));
  fs.writeFileSync(path.join(SHOT_DIR, 'report.json'), JSON.stringify({ total: results.length, passed: results.filter((r) => r.pass).length, results, errors }, null, 2));
  console.log(`\n${results.filter((r) => r.pass).length}/${results.length} checks passed`);
}

main().catch((e) => { console.error(e); process.exit(1); });
