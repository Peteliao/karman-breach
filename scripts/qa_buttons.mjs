import { chromium } from 'playwright-core';
import { preview } from 'vite';
import fs from 'node:fs';

/**
 * 全按钮交互回归 QA（真实指针事件，不直接调用内部方法）:
 *  A. 桌面端难度表态三选项真实点击（降低压力 / AI 智能维持 / 提高挑战）
 *     —— 场景恢复、键盘 + 鼠标拖拽均可操控、快速双击只生效一次
 *  B. 过关瞬间按住鼠标拖拽 → 弹窗出现 → 松开 → 选卡 → 选表态 → 仍可拖拽操控
 *  C. 最终幕：表态 → 延战/决战卡 →「继续深潜延战」→ ACT 2 OT-1 可控；
 *     再次表态 →「迎战终极首领」→ 进入 Boss 战且可控
 *  D. 触屏端（390×844）：点击强化卡不再穿透误选表态；三选项逐一点击后触屏拖拽 + 键盘可控；
 *     拖拽中弹出强化卡 → 抬手 → 选卡 → 选表态 → 新拖拽可控
 *  E. HUD 触屏按钮：BOMB / AI AUTO / 静音
 *  F. 暂停层：静音（单击只切一次）/ 继续战斗 / 重新开始本关 / 返回首页
 *  G. 阵亡复活弹窗：从检查点重启 / 结束并结算 → 结算层：再次挑战 / 返回首页
 *  H. 标题页：AI 难度 / 锁定曲线 / 目标时长 / 重置 AI 档案 / 战役远征 / 覆盖确认框 取消·覆盖并新开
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

const results = [];
const check = (name, cond, detail = '') => {
  results.push({ name, pass: !!cond, detail });
  console.log(`${cond ? 'PASS' : 'FAIL'} | ${name}${detail ? ` | ${detail}` : ''}`);
  if (!cond) process.exitCode = 1;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(page, fn, timeout = 12000, interval = 80, arg) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await page.evaluate(fn, arg)) return true;
    await sleep(interval);
  }
  return false;
}

async function newPage(browser, mobile = false) {
  const context = await browser.newContext(
    mobile
      ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }
      : { viewport: { width: 1280, height: 800 } },
  );
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console.error: ${m.text()}`); });
  await page.addInitScript(() => { try { localStorage.clear(); } catch { /* ignore */ } });
  return { context, page, errors };
}

async function gotoGame(page, url, { invincible = true } = {}) {
  await page.goto(`${url}?play=1&auto=1&mode=campaign&stage=0&preset=min15`, { waitUntil: 'load' });
  const ok = await waitFor(page, () => {
    const g = window.__karmanGame;
    return !!g && g.scene.isActive('GameScene') && g.scene.isActive('HUDScene');
  }, 30000);
  await sleep(700);
  await page.evaluate((inv) => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    if (inv) {
      gs.run.lives = 5;
      gs.player.grantInvincible(gs.time.now, 999999);
    }
    gs.canPlayerShoot = () => false;
  }, invincible);
  return ok;
}

const state = (page) => page.evaluate(() => {
  const g = window.__karmanGame;
  const gs = g.scene.getScene('GameScene');
  const hud = g.scene.getScene('HUDScene');
  const pl = gs.player;
  return {
    act: gs.run.actNumber,
    ot: gs.run.overtimeLevel,
    score: gs.run.score,
    bias: gs.aiDirector.actBias,
    pref: { ...gs.aiDirector.playerPreferenceBias },
    modalKind: hud.modalKind,
    gameActive: g.scene.isActive('GameScene'),
    gamePaused: g.scene.isPaused('GameScene'),
    inputEnabled: gs.input.enabled,
    modalOpen: gs.modalOpen,
    overlayLayers: document.getElementById('kb-overlay')?.children.length ?? 0,
    dragging: pl.dragging,
    dragId: pl.dragPointerId,
    x: +pl.x.toFixed(1),
    y: +pl.y.toFixed(1),
    lives: gs.run.lives,
    bombs: pl.bombs,
    autopilotActive: gs.autopilotActive,
    reviveUsed: gs.run.reviveUsed,
    gameOver: gs.run.gameOver,
    scoreBias: gs.aiDirector.actScoreBiasMult(),
    mutedLabel: document.querySelector('#kb-layer-pause [data-act="mute"]')?.textContent ?? null,
  };
});

async function toCss(page, gx, gy) {
  return page.evaluate(([x, y]) => {
    const g = window.__karmanGame;
    const r = document.querySelector('#game-container canvas').getBoundingClientRect();
    const w = g.scale.gameSize.width;
    const h = g.scale.gameSize.height;
    return { x: r.left + (x / w) * r.width, y: r.top + (y / h) * r.height, w, h };
  }, [gx, gy]);
}

async function clickLogical(page, gx, gy, touch = false) {
  const pt = await toCss(page, gx, gy);
  if (touch) await page.touchscreen.tap(pt.x, pt.y);
  else await page.mouse.click(pt.x, pt.y);
  return pt;
}

async function centerOf(page, sel) {
  return page.evaluate((s) => {
    const b = document.querySelector(s);
    if (!b) return null;
    const r = b.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2, top: r.y, left: r.x, w: r.width, h: r.height };
  }, sel);
}

async function clickSel(page, sel, touch = false, delayMs = 0) {
  const pt = await centerOf(page, sel);
  if (!pt) throw new Error(`selector not found: ${sel}`);
  if (touch) {
    await page.touchscreen.tap(pt.x, pt.y);
  } else if (delayMs > 0) {
    await page.mouse.move(pt.x, pt.y, { steps: 4 });
    await page.mouse.down();
    await sleep(delayMs);
    await page.mouse.up();
  } else {
    await page.mouse.click(pt.x, pt.y);
  }
  return pt;
}

async function triggerMiniBossAndModal(page) {
  await waitFor(page, () => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    return gs.sys.isActive() && !gs.modalOpen && gs.run.actNumber >= 1;
  }, 6000);
  await page.evaluate(() => { window.__karmanGame.scene.getScene('GameScene').director._actTimeMs = 144900; });
  const mbUp = await waitFor(page, () => window.__karmanGame.scene.getScene('GameScene').miniBoss.state === 'active', 9000);
  if (!mbUp) return false;
  await sleep(220);
  await page.evaluate(() => window.__karmanGame.scene.getScene('GameScene').miniBoss.damageCore(1e9));
  return waitFor(page, () => window.__karmanGame.scene.getScene('HUDScene').modalKind === 'perk', 7000);
}

/**
 * v2.0: after a perk pick the rest flow may open the requisition shop before
 * the stance prompt. Dismiss it through its 跳过 / 继续 button and wait for pref.
 */
async function reachPreference(page, timeout = 6000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const kind = await page.evaluate(() => window.__karmanGame.scene.getScene('HUDScene').modalKind);
    if (kind === 'pref') return true;
    if (kind === 'shop') {
      const btn = await page.$('#kb-layer-modal [data-act="shop-continue"]');
      if (btn) {
        await btn.click();
        await sleep(200);
      }
      continue;
    }
    await sleep(80);
  }
  return false;
}

async function keyboardDx(page, key = 'ArrowLeft', ms = 380) {
  const x0 = await page.evaluate(() => window.__karmanGame.scene.getScene('GameScene').player.x);
  await page.keyboard.down(key);
  await sleep(ms);
  await page.keyboard.up(key);
  await sleep(90);
  const x1 = await page.evaluate(() => window.__karmanGame.scene.getScene('GameScene').player.x);
  return +(x1 - x0).toFixed(1);
}

async function mouseDragDy(page, dy = -70) {
  const y0 = await page.evaluate(() => window.__karmanGame.scene.getScene('GameScene').player.y);
  const box = await page.evaluate(() => {
    const r = document.querySelector('#game-container canvas').getBoundingClientRect();
    return { x: r.left + r.width * 0.5, y: r.top + r.height * 0.66 };
  });
  await page.mouse.move(box.x, box.y);
  await page.mouse.down();
  await page.mouse.move(box.x + 30, box.y + dy, { steps: 6 });
  await sleep(220);
  await page.mouse.up();
  await sleep(110);
  const y1 = await page.evaluate(() => window.__karmanGame.scene.getScene('GameScene').player.y);
  return +(y1 - y0).toFixed(1);
}

async function touchDrag(context, page, { dx = 55, dy = -55, id = 31 } = {}) {
  const cdp = await context.newCDPSession(page);
  const c = await page.evaluate(() => {
    const r = document.querySelector('#game-container canvas').getBoundingClientRect();
    return { x: r.left + r.width * 0.5, y: r.top + r.height * 0.62 };
  });
  const p0 = await page.evaluate(() => {
    const pl = window.__karmanGame.scene.getScene('GameScene').player;
    return { x: +pl.x.toFixed(1), y: +pl.y.toFixed(1) };
  });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: c.x, y: c.y, id }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: c.x + dx, y: c.y + dy, id }] });
  await sleep(280);
  const mid = await page.evaluate(() => {
    const pl = window.__karmanGame.scene.getScene('GameScene').player;
    return { x: +pl.x.toFixed(1), y: +pl.y.toFixed(1), dragging: pl.dragging };
  });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(140);
  const end = await page.evaluate(() => {
    const pl = window.__karmanGame.scene.getScene('GameScene').player;
    return { x: +pl.x.toFixed(1), y: +pl.y.toFixed(1), dragging: pl.dragging, dragId: pl.dragPointerId };
  });
  await cdp.detach();
  return { p0, mid, end, moved: Math.hypot(mid.x - p0.x, mid.y - p0.y) };
}

/* ================================================================== */
/*  Suite A/B/C — desktop mouse                                       */
/* ================================================================== */

async function suiteDesktop(browser, url) {
  console.log('\n=== A. 桌面端表态三选项真实点击 ===');
  {
    const { context, page, errors } = await newPage(browser);
    await gotoGame(page, url);
    const opts = [
      { choice: 'lower', label: '降低压力', bias: 'lower', key: 'easier', mult: 0.85 },
      { choice: 'maintain', label: 'AI 智能维持', bias: 'maintain', key: 'maintain', mult: 1 },
      { choice: 'raise', label: '提高挑战', bias: 'raise', key: 'harder', mult: 1.35 },
    ];
    for (const o of opts) {
      const gotPerk = await triggerMiniBossAndModal(page);
      if (!gotPerk) { check(`A ${o.label}: 强化三选一弹出`, false); break; }
      await sleep(250);
      await clickSel(page, '#kb-layer-modal [data-perk]', false, 70);
      const gotPref = await reachPreference(page, 6000);
      await sleep(220);
      const prefCount = await page.evaluate(() => document.querySelectorAll('#kb-layer-modal [data-pref]').length);
      await clickSel(page, `#kb-layer-modal [data-pref="${o.choice}"]`, false, 70);
      await sleep(650);
      const s = await state(page);
      const kbDx = await keyboardDx(page);
      const dragDy = await mouseDragDy(page);
      check(
        `A ${o.label}: 点击后进入下一幕并可操控（键盘+鼠标拖拽）`,
        gotPref && prefCount === 3 && s.bias === o.bias && s.pref[o.key] === 1 && s.act === 2
          && s.gameActive && !s.gamePaused && s.inputEnabled && !s.modalOpen && s.modalKind === ''
          && s.overlayLayers === 0 && !s.dragging && s.dragId === null
          && Math.abs(s.scoreBias - o.mult) < 1e-6 && Math.abs(kbDx) > 30 && dragDy < -20,
        `act=${s.act} bias=${s.bias} pref=${JSON.stringify(s.pref)} kbDx=${kbDx} dragDy=${dragDy} overlay=${s.overlayLayers}`,
      );
      // 回到 ACT 1 继续测下一个选项：重新开一局更干净
      if (o.key !== 'harder') {
        await gotoGame(page, url);
      }
    }
    check('A 全程无控制台错误', errors.length === 0, errors.slice(0, 3).join(' | '));
    await context.close();
  }

  console.log('\n=== A5. 快速双击表态选项只生效一次 ===');
  {
    const { context, page, errors } = await newPage(browser);
    await gotoGame(page, url);
    await triggerMiniBossAndModal(page);
    await sleep(250);
    await clickSel(page, '#kb-layer-modal [data-perk]', false, 50);
    await reachPreference(page, 6000);
    await sleep(200);
    const pt = await centerOf(page, '#kb-layer-modal [data-pref="lower"]');
    // 真实双击：down/up/down/up → 两次 pointerup + 两次 click
    await page.mouse.move(pt.x, pt.y, { steps: 3 });
    await page.mouse.down(); await sleep(40); await page.mouse.up();
    await sleep(30);
    await page.mouse.down(); await sleep(40); await page.mouse.up();
    await sleep(650);
    const s = await state(page);
    const kbDx = await keyboardDx(page);
    check(
      'A5 双击「降低压力」：仅生效一次 + 场景可控',
      s.pref.easier === 1 && s.pref.maintain === 0 && s.pref.harder === 0 && s.act === 2
        && s.gameActive && !s.gamePaused && Math.abs(kbDx) > 30 && s.overlayLayers === 0,
      `pref=${JSON.stringify(s.pref)} act=${s.act} kbDx=${kbDx} layers=${s.overlayLayers}`,
    );
    check('A5 无控制台错误', errors.length === 0, errors.slice(0, 3).join(' | '));
    await context.close();
  }

  console.log('\n=== B. 过关瞬间按住鼠标拖拽 → 弹窗 → 松开 → 选卡 → 仍可控 ===');
  {
    const { context, page, errors } = await newPage(browser);
    await gotoGame(page, url);
    await waitFor(page, () => {
      const gs = window.__karmanGame.scene.getScene('GameScene');
      return gs.sys.isActive() && !gs.modalOpen && gs.miniBoss.state !== 'active';
    }, 6000);
    await page.evaluate(() => { window.__karmanGame.scene.getScene('GameScene').director._actTimeMs = 144900; });
    await waitFor(page, () => window.__karmanGame.scene.getScene('GameScene').miniBoss.state === 'active', 9000);
    await sleep(220);
    // 按住鼠标拖拽（不松开）
    const box = await page.evaluate(() => {
      const r = document.querySelector('#game-container canvas').getBoundingClientRect();
      return { x: r.left + r.width * 0.5, y: r.top + r.height * 0.66 };
    });
    await page.mouse.move(box.x, box.y);
    await page.mouse.down();
    await page.mouse.move(box.x + 40, box.y - 40, { steps: 6 });
    await sleep(120);
    const during = await state(page);
    // 拖拽中击破中 Boss → 650ms 后弹出强化三选一（场景暂停）
    await page.evaluate(() => window.__karmanGame.scene.getScene('GameScene').miniBoss.damageCore(1e9));
    const perkUp = await waitFor(page, () => window.__karmanGame.scene.getScene('HUDScene').modalKind === 'perk', 7000);
    await sleep(150);
    const atModal = await state(page);
    // 在弹窗上松开鼠标：不得误触任何卡片，且旧的拖拽状态必须被释放
    await page.mouse.up();
    await sleep(220);
    const afterUp = await state(page);
    check(
      'B 拖拽中弹出强化卡：拖拽状态被释放，松手不误触卡片',
      perkUp && during.dragging && atModal.gamePaused && !atModal.dragging && atModal.dragId === null
        && afterUp.modalKind === 'perk' && afterUp.overlayLayers === 1,
      `duringDrag=${during.dragging} atModalDrag=${atModal.dragging}/${atModal.dragId} kindAfterUp=${afterUp.modalKind}`,
    );
    await clickSel(page, '#kb-layer-modal [data-perk]', false, 60);
    await reachPreference(page, 6000);
    await sleep(200);
    await clickSel(page, '#kb-layer-modal [data-pref="raise"]', false, 60);
    await sleep(650);
    const s = await state(page);
    const kbDx = await keyboardDx(page);
    const dragDy = await mouseDragDy(page);
    check(
      'B 选卡+表态后恢复 ACT 2 且鼠标拖拽 / 键盘均可操控',
      s.act === 2 && s.bias === 'raise' && s.gameActive && !s.gamePaused && s.inputEnabled
        && !s.dragging && s.dragId === null && Math.abs(kbDx) > 30 && dragDy < -20,
      `act=${s.act} bias=${s.bias} drag=${s.dragging}/${s.dragId} kbDx=${kbDx} dragDy=${dragDy}`,
    );
    check('B 无控制台错误', errors.length === 0, errors.slice(0, 3).join(' | '));
    await context.close();
  }

  console.log('\n=== C. 最终幕：表态 → 延战/决战卡 ===');
  {
    const { context, page, errors } = await newPage(browser);
    await gotoGame(page, url);
    // 压缩为 1 幕保底：ACT 1 即最终幕
    await page.evaluate(() => { window.__karmanGame.scene.getScene('GameScene').run.guaranteedActs = 1; });
    await triggerMiniBossAndModal(page);
    await sleep(250);
    await clickSel(page, '#kb-layer-modal [data-perk]', false, 60);
    await reachPreference(page, 6000);
    await sleep(220);
    await clickSel(page, '#kb-layer-modal [data-pref="maintain"]', false, 60);
    await waitFor(page, () => window.__karmanGame.scene.getScene('HUDScene').modalKind === 'act', 6000);
    await sleep(250);
    const actCount = await page.evaluate(() => document.querySelectorAll('#kb-layer-modal [data-act]').length);
    // 继续深潜延战
    await clickSel(page, '#kb-layer-modal [data-act="overtime"]', false, 70);
    await sleep(650);
    const s1 = await state(page);
    const kbDx1 = await keyboardDx(page);
    const dragDy1 = await mouseDragDy(page);
    check(
      'C 点击「继续深潜延战」→ ACT 2 OT-1 且可控',
      actCount === 2 && s1.act === 2 && s1.ot === 1 && s1.gameActive && !s1.gamePaused
        && s1.overlayLayers === 0 && Math.abs(kbDx1) > 30 && dragDy1 < -20,
      `act=${s1.act} ot=${s1.ot} kbDx=${kbDx1} dragDy=${dragDy1}`,
    );
    // 延战幕结束 → 表态 → 迎战终极首领
    await triggerMiniBossAndModal(page);
    await sleep(250);
    await clickSel(page, '#kb-layer-modal [data-perk]', false, 60);
    await reachPreference(page, 6000);
    await sleep(220);
    await clickSel(page, '#kb-layer-modal [data-pref="raise"]', false, 60);
    await waitFor(page, () => window.__karmanGame.scene.getScene('HUDScene').modalKind === 'act', 6000);
    await sleep(250);
    await clickSel(page, '#kb-layer-modal [data-act="final"]', false, 70);
    const bossUp = await waitFor(page, () => {
      const gs = window.__karmanGame.scene.getScene('GameScene');
      return gs.bossSpawned || (gs.boss.state && gs.boss.state !== 'idle');
    }, 9000);
    await sleep(500);
    const s2 = await state(page);
    const kbDx2 = await keyboardDx(page);
    check(
      'C 点击「迎战终极首领」→ 进入 Boss 战且可控',
      bossUp && s2.gameActive && !s2.gamePaused && s2.inputEnabled && s2.overlayLayers === 0 && Math.abs(kbDx2) > 30,
      `bossUp=${bossUp} paused=${s2.gamePaused} kbDx=${kbDx2} overlay=${s2.overlayLayers}`,
    );
    check('C 无控制台错误', errors.length === 0, errors.slice(0, 3).join(' | '));
    await context.close();
  }
}

/* ================================================================== */
/*  Suite M — 同一局内连续多幕表态（第 2/3 次弹窗回归）                  */
/* ================================================================== */

async function suiteMultiAct(browser, url) {
  console.log('\n=== M. 同一局内连续 4 幕：每次表态后均可操控 + 暂停按钮有效 ===');
  for (const touch of [false, true]) {
    const tag = touch ? '触屏' : '鼠标';
    const { context, page, errors } = await newPage(browser, touch);
    await gotoGame(page, url);
    const cdp = touch ? await context.newCDPSession(page) : null;
    const choices = ['lower', 'maintain', 'raise', 'lower'];
    let allOk = true;
    const rows = [];
    for (let i = 0; i < choices.length; i++) {
      const act = i + 1;
      const changed = await waitFor(page, () => {
        const gs = window.__karmanGame.scene.getScene('GameScene');
        return gs.sys.isActive() && !gs.modalOpen;
      }, 8000);
      const gotPerk = changed && await triggerMiniBossAndModal(page);
      if (!gotPerk) { allOk = false; rows.push(`act${act}:no-modal`); break; }
      await sleep(320);
      await clickSel(page, '#kb-layer-modal [data-perk]', touch);
      const gotPref = await reachPreference(page, 5000);
      if (!gotPref) { allOk = false; rows.push(`act${act}:no-pref`); break; }
      await sleep(420);
      await clickSel(page, `#kb-layer-modal [data-pref="${choices[i]}"]`, touch);
      await sleep(800);
      const s = await state(page);
      // 帧循环是否存活（time.now 持续推进）
      const t0 = await page.evaluate(() => Math.round(window.__karmanGame.scene.getScene('GameScene').time.now));
      await sleep(320);
      const t1 = await page.evaluate(() => Math.round(window.__karmanGame.scene.getScene('GameScene').time.now));
      // 键盘可控
      let kbDx = 0;
      const px = await page.evaluate(() => window.__karmanGame.scene.getScene('GameScene').player.x);
      const key = px > 300 ? 'ArrowLeft' : 'ArrowRight';
      await page.keyboard.down(key);
      await sleep(300);
      await page.keyboard.up(key);
      await sleep(80);
      const px2 = await page.evaluate(() => window.__karmanGame.scene.getScene('GameScene').player.x);
      kbDx = +(px2 - px).toFixed(1);
      // 触屏 / 鼠标拖拽可控
      let moved = 0;
      let endDragOk = true;
      if (touch) {
        const d = await touchDrag(context, page, { id: 70 + i });
        moved = d.moved;
        endDragOk = !d.end.dragging && d.end.dragId === null;
      } else {
        const dy = await mouseDragDy(page);
        moved = Math.abs(dy);
      }
      // HUD 暂停按钮（逻辑坐标 446,75）→ 暂停层出现 → 继续战斗
      const beforePause = await state(page);
      const pt = await toCss(page, 446, 75);
      if (touch) {
        // 先礼让一帧，避免模拟输入（CDP 拖拽）与 DOM 点击同帧竞争
        await sleep(120);
        await page.touchscreen.tap(pt.x, pt.y);
      } else {
        await page.mouse.click(pt.x, pt.y);
      }
      const pauseUp = await waitFor(page, () => !!document.getElementById('kb-layer-pause'), 3000);
      await sleep(200);
      if (pauseUp) {
        await clickSel(page, '#kb-layer-pause [data-act="resume"]', touch);
        await sleep(400);
      }
      const after = await state(page);
      // Phaser 触摸指针泄漏检查：DOM 弹窗点击后不得残留 active/isDown 的触摸指针（仅 4 个槽位）
      const leak = await page.evaluate(() => window.__karmanGame.scene.getScene('GameScene').input.manager.pointers
        .filter((p) => p.id > 0 && (p.isDown || p.active)).length);
      const ok = s.act === act + 1 && s.bias === choices[i] && s.gameActive && !s.gamePaused
        && s.inputEnabled && !s.modalOpen && s.modalKind === '' && s.overlayLayers === 0
        && !s.dragging && s.dragId === null && t1 - t0 >= 150 && Math.abs(kbDx) > 25 && moved > 18
        && endDragOk && leak === 0 && pauseUp && after.gameActive && !after.gamePaused && after.overlayLayers === 0;
      if (!ok) allOk = false;
      rows.push(`act${act}->${s.act} bias=${s.bias} kb=${kbDx} drag=${moved.toFixed(0)} pause=${pauseUp} leak=${leak} dt=${t1 - t0}${!ok ? ` state=${JSON.stringify({ modalKind: s.modalKind, paused: s.gamePaused, overlay: s.overlayLayers, drag: s.dragging, dragId: s.dragId, prePause: { modalKind: beforePause.modalKind, overlay: beforePause.overlayLayers } })}` : ''}`);
      if (!ok) break;
    }
    check(
      `M ${tag}：连续 4 幕表态全部生效，每次都可用键盘/拖拽操控、暂停按钮有效且无触摸指针泄漏`,
      allOk && errors.length === 0,
      rows.join(' ; ') + (errors.length ? ` | errors=${errors.slice(0, 2).join(' ')}` : ''),
    );
    if (cdp) await cdp.detach();
    await context.close();
  }
}

/* ================================================================== */
/*  Suite D/E — mobile touch                                          */
/* ================================================================== */

async function suiteMobile(browser, url) {
  console.log('\n=== D1. 触屏点击强化卡不再穿透误选表态 ===');
  {
    const { context, page, errors } = await newPage(browser, true);
    await gotoGame(page, url);
    await triggerMiniBossAndModal(page);
    await sleep(250);
    // 点强化卡正中心（该坐标下方正是表态卡「降低压力」按钮）
    await clickSel(page, '#kb-layer-modal [data-perk]', true);
    // v2.0 rest flow: perk → requisition shop → stance prompt; dismiss the shop if shown.
    await reachPreference(page, 5000);
    await sleep(350);
    const s = await state(page);
    const prefButtons = await page.evaluate(() => document.querySelectorAll('#kb-layer-modal [data-pref]').length);
    check(
      'D1 触屏点击强化卡中心：表态卡保持打开、未自动选表态、三选项齐全',
      s.modalKind === 'pref' && prefButtons === 3 && s.pref.easier === 0 && s.pref.maintain === 0 && s.pref.harder === 0 && s.act === 1,
      `kind=${s.modalKind} pref=${JSON.stringify(s.pref)} buttons=${prefButtons} act=${s.act}`,
    );
    // 继续点击「提高挑战」应正常生效并可拖拽
    await clickSel(page, '#kb-layer-modal [data-pref="raise"]', true);
    await sleep(700);
    const s2 = await state(page);
    const drag = await touchDrag(context, page);
    check(
      'D1 随后点击「提高挑战」正常生效且触屏拖拽可控',
      s2.act === 2 && s2.bias === 'raise' && s2.pref.harder === 1 && s2.gameActive && !s2.gamePaused
        && drag.moved > 20 && !drag.end.dragging && drag.end.dragId === null,
      `act=${s2.act} bias=${s2.bias} moved=${drag.moved.toFixed(1)} endDrag=${drag.end.dragging}/${drag.end.dragId}`,
    );
    check('D1 无控制台错误', errors.length === 0, errors.slice(0, 3).join(' | '));
    await context.close();
  }

  console.log('\n=== D2. 触屏三选项逐一点击 + 拖拽/键盘可控 ===');
  {
    const opts = [
      { choice: 'lower', bias: 'lower', key: 'easier', mult: 0.85 },
      { choice: 'maintain', bias: 'maintain', key: 'maintain', mult: 1 },
      { choice: 'raise', bias: 'raise', key: 'harder', mult: 1.35 },
    ];
    for (const o of opts) {
      const { context, page, errors } = await newPage(browser, true);
      await gotoGame(page, url);
      await triggerMiniBossAndModal(page);
      await sleep(250);
      await clickSel(page, '#kb-layer-modal [data-perk]', true);
      const gotPref = await reachPreference(page, 5000);
      await sleep(250);
      await clickSel(page, `#kb-layer-modal [data-pref="${o.choice}"]`, true);
      await sleep(700);
      const s = await state(page);
      const kbDx = await keyboardDx(page);
      const drag = await touchDrag(context, page, { id: 41 });
      check(
        `D2 触屏点击「${o.bias}」：进入 ACT 2，触屏拖拽 + 键盘可控`,
        gotPref && s.bias === o.bias && s.pref[o.key] === 1 && s.act === 2 && s.gameActive && !s.gamePaused
          && s.inputEnabled && s.overlayLayers === 0 && Math.abs(s.scoreBias - o.mult) < 1e-6
          && drag.moved > 20 && !drag.end.dragging && Math.abs(kbDx) > 30,
        `act=${s.act} bias=${s.bias} pref=${JSON.stringify(s.pref)} moved=${drag.moved.toFixed(1)} kbDx=${kbDx} drag=${s.dragging}/${s.dragId}`,
      );
      check(`D2 ${o.bias} 无控制台错误`, errors.length === 0, errors.slice(0, 3).join(' | '));
      await context.close();
    }
  }

  console.log('\n=== D3. 触屏拖拽中弹出强化卡 → 抬手 → 选卡 → 选表态 → 新拖拽可控 ===');
  {
    const { context, page, errors } = await newPage(browser, true);
    await gotoGame(page, url);
    await waitFor(page, () => {
      const gs = window.__karmanGame.scene.getScene('GameScene');
      return gs.sys.isActive() && !gs.modalOpen && gs.miniBoss.state !== 'active';
    }, 6000);
    await page.evaluate(() => { window.__karmanGame.scene.getScene('GameScene').director._actTimeMs = 144900; });
    await waitFor(page, () => window.__karmanGame.scene.getScene('GameScene').miniBoss.state === 'active', 9000);
    await sleep(220);
    const cdp = await context.newCDPSession(page);
    const c = await page.evaluate(() => {
      const r = document.querySelector('#game-container canvas').getBoundingClientRect();
      return { x: r.left + r.width * 0.5, y: r.top + r.height * 0.62 };
    });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: c.x, y: c.y, id: 51 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: c.x + 30, y: c.y - 30, id: 51 }] });
    await sleep(150);
    const during = await state(page);
    await page.evaluate(() => window.__karmanGame.scene.getScene('GameScene').miniBoss.damageCore(1e9));
    const perkUp = await waitFor(page, () => window.__karmanGame.scene.getScene('HUDScene').modalKind === 'perk', 7000);
    await sleep(150);
    const atModal = await state(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await sleep(250);
    const afterLift = await state(page);
    check(
      'D3 触屏拖拽中弹出强化卡：暂停即释放拖拽，抬手不误触',
      perkUp && during.dragging && atModal.gamePaused && !atModal.dragging && atModal.dragId === null
        && afterLift.modalKind === 'perk',
      `during=${during.dragging} atModal=${atModal.dragging}/${atModal.dragId} kindAfterLift=${afterLift.modalKind}`,
    );
    await clickSel(page, '#kb-layer-modal [data-perk]', true);
    await reachPreference(page, 5000);
    await sleep(250);
    await clickSel(page, '#kb-layer-modal [data-pref="maintain"]', true);
    await sleep(700);
    const s = await state(page);
    const drag = await touchDrag(context, page, { id: 52 });
    check(
      'D3 选卡+表态后：ACT 2 运行，新触屏拖拽可操控（不再卡死旧指针）',
      s.act === 2 && s.bias === 'maintain' && s.gameActive && !s.gamePaused && !s.dragging && s.dragId === null
        && drag.moved > 20 && !drag.end.dragging,
      `act=${s.act} bias=${s.bias} moved=${drag.moved.toFixed(1)} end=${JSON.stringify(drag.end)}`,
    );
    await cdp.detach();
    check('D3 无控制台错误', errors.length === 0, errors.slice(0, 3).join(' | '));
    await context.close();
  }

  console.log('\n=== E. HUD 触屏按钮：BOMB / AI AUTO / 静音 ===');
  {
    const { context, page, errors } = await newPage(browser, true);
    await gotoGame(page, url);
    const H = await page.evaluate(() => window.__karmanGame.scale.gameSize.height);
    // BOMB
    const b0 = await state(page);
    await clickLogical(page, 474, H - 960 + 914, true);
    await sleep(300);
    const b1 = await state(page);
    check('E 触屏 BOMB 按钮：炸弹 -1', b1.bombs === b0.bombs - 1, `bombs ${b0.bombs} -> ${b1.bombs}`);
    // AI AUTO：先注入一枚托管芯片再点
    await page.evaluate(() => window.__karmanGame.scene.getScene('GameScene').storeAutopilotChip());
    await sleep(120);
    await clickLogical(page, 392, H - 960 + 918, true);
    await sleep(350);
    const a1 = await state(page);
    await clickLogical(page, 392, H - 960 + 918, true);
    await sleep(300);
    const a2 = await state(page);
    check('E 触屏 AI AUTO 按钮：点击启动托管，再点交还手动', a1.autopilotActive === true && a2.autopilotActive === false,
      `active ${a1.autopilotActive} -> ${a2.autopilotActive}`);
    // 静音按钮（HUD 顶栏）→ 打开暂停层查看标签联动
    await clickLogical(page, 484, 75, true);
    await sleep(250);
    await page.keyboard.press('KeyP');
    await waitFor(page, () => !!document.getElementById('kb-layer-pause'), 4000);
    const muted = await state(page);
    check('E HUD 静音按钮点击生效（暂停层标签变为已静音）', muted.mutedLabel === '音效：已静音（点击恢复）', String(muted.mutedLabel));
    check('E 无控制台错误', errors.length === 0, errors.slice(0, 3).join(' | '));
    await context.close();
  }
}

/* ================================================================== */
/*  Suite F/G — pause / revive / result                               */
/* ================================================================== */

async function suiteOverlays(browser, url) {
  console.log('\n=== F. 暂停层按钮 ===');
  {
    const { context, page, errors } = await newPage(browser);
    await gotoGame(page, url);
    await page.keyboard.press('KeyP');
    const pauseShown = await waitFor(page, () => !!document.getElementById('kb-layer-pause'), 4000);
    await sleep(200);
    const before = await state(page);
    // 静音按钮单击：标签只切一次（防 pointerup + click 双触发）
    await clickSel(page, '#kb-layer-pause [data-act="mute"]', false, 60);
    await sleep(200);
    const m1 = await state(page);
    const firstLabel = m1.mutedLabel;
    await clickSel(page, '#kb-layer-pause [data-act="mute"]', false, 60);
    await sleep(200);
    const m2 = await state(page);
    check(
      'F 暂停层静音按钮：单击只切换一次（静音 → 恢复）',
      pauseShown && before.gamePaused && firstLabel === '音效：已静音（点击恢复）' && m2.mutedLabel === '音效：开启（点击静音）',
      `${before.mutedLabel} -> ${firstLabel} -> ${m2.mutedLabel}`,
    );
    // 继续战斗
    await clickSel(page, '#kb-layer-pause [data-act="resume"]', false, 60);
    await sleep(450);
    const r = await state(page);
    const kbDx = await keyboardDx(page);
    check(
      'F 点击「继续战斗」：暂停层消失、场景恢复、键盘可控',
      r.gameActive && !r.gamePaused && r.overlayLayers === 0 && r.modalKind === '' && Math.abs(kbDx) > 30,
      `paused=${r.gamePaused} layers=${r.overlayLayers} kbDx=${kbDx}`,
    );
    // 暂停 → 重新开始本关
    await page.evaluate(() => { window.__karmanGame.scene.getScene('GameScene').run.score = 12345; });
    await page.keyboard.press('KeyP');
    await waitFor(page, () => !!document.getElementById('kb-layer-pause'), 4000);
    await sleep(180);
    await clickSel(page, '#kb-layer-pause [data-act="restart"]', false, 60);
    const restarted = await waitFor(page, () => {
      const g = window.__karmanGame;
      const gs = g.scene.getScene('GameScene');
      return g.scene.isActive('GameScene') && gs.run && gs.run.score === 0 && gs.run.actNumber === 1 && !gs.modalOpen;
    }, 6000);
    await sleep(500);
    const rs = await page.evaluate(() => {
      const g = window.__karmanGame;
      const gs = g.scene.getScene('GameScene');
      return {
        active: g.scene.isActive('GameScene'), paused: g.scene.isPaused('GameScene'),
        hud: g.scene.isActive('HUDScene'), overlay: document.getElementById('kb-overlay')?.children.length ?? 0,
        score: gs.run.score, inputEnabled: gs.input.enabled,
      };
    });
    await page.evaluate(() => {
      const gs = window.__karmanGame.scene.getScene('GameScene');
      gs.run.lives = 5;
      gs.player.grantInvincible(gs.time.now, 999999);
    });
    const kbDx2 = await keyboardDx(page);
    check(
      'F 暂停 →「重新开始本关」：整局重置并可操控',
      restarted && rs.active && !rs.paused && rs.hud && rs.overlay === 0 && rs.inputEnabled && Math.abs(kbDx2) > 30,
      JSON.stringify({ ...rs, kbDx2 }),
    );
    // 暂停 → 返回首页
    await page.keyboard.press('KeyP');
    await waitFor(page, () => !!document.getElementById('kb-layer-pause'), 4000);
    await sleep(180);
    await clickSel(page, '#kb-layer-pause [data-act="exit"]', false, 60);
    const onTitle = await waitFor(page, () => {
      const g = window.__karmanGame;
      return g.scene.isActive('TitleScene') && !g.scene.isActive('GameScene') && !g.scene.isActive('HUDScene');
    }, 6000);
    await sleep(1200);
    const titleState = await page.evaluate(() => {
      const g = window.__karmanGame;
      return {
        title: g.scene.isActive('TitleScene'), game: g.scene.isActive('GameScene'), hud: g.scene.isActive('HUDScene'),
        overlay: document.getElementById('kb-overlay')?.children.length ?? 0,
      };
    });
    check(
      'F 暂停 →「返回首页」：标题页稳定驻留、无残留弹层',
      onTitle && titleState.title && !titleState.game && !titleState.hud && titleState.overlay === 0,
      JSON.stringify(titleState),
    );
    check('F 无控制台错误', errors.length === 0, errors.slice(0, 3).join(' | '));
    await context.close();
  }

  console.log('\n=== G. 阵亡复活弹窗 / 结算层 ===');
  {
    const { context, page, errors } = await newPage(browser);
    await gotoGame(page, url, { invincible: false });
    const kill = async () => {
      await page.evaluate(() => {
        const gs = window.__karmanGame.scene.getScene('GameScene');
        gs.player.invincibleUntil = 0;
        gs.player.shield = 0;
        gs.run.lives = 1;
        gs.hitPlayer();
      });
    };
    // 第一次阵亡 → 复活弹窗（有检查点）
    await kill();
    const reviveShown = await waitFor(page, () => window.__karmanGame.scene.getScene('HUDScene').modalKind === 'revive', 5000);
    await sleep(250);
    const reviveBtns = await page.evaluate(() => document.querySelectorAll('#kb-layer-modal [data-act]').length);
    check('G 阵亡后弹出复活弹窗（两个按钮）', reviveShown && reviveBtns === 2, `shown=${reviveShown} buttons=${reviveBtns}`);
    // 点击「从本幕检查点重启」
    await clickSel(page, '#kb-layer-modal [data-act="revive"]', false, 70);
    const revived = await waitFor(page, () => {
      const g = window.__karmanGame;
      const gs = g.scene.getScene('GameScene');
      return g.scene.isActive('GameScene') && gs.run && !gs.run.gameOver && gs.run.reviveUsed === true && gs.input && gs.input.enabled;
    }, 8000);
    await sleep(700);
    const rs = await state(page);
    const kbDx = await keyboardDx(page);
    check(
      'G 点击「从本幕检查点重启」：恢复战斗、复活次数标记、键盘可控',
      revived && rs.gameActive && !rs.gamePaused && !rs.gameOver && rs.reviveUsed && rs.lives > 0
        && rs.gameActive && rs.overlayLayers === 0 && Math.abs(kbDx) > 30,
      `active=${rs.gameActive} paused=${rs.gamePaused} lives=${rs.lives} reviveUsed=${rs.reviveUsed} kbDx=${kbDx}`,
    );
    // 第二次阵亡 → 直接结算（本关已用复活）
    await page.evaluate(() => window.__karmanGame.scene.getScene('GameScene').player.grantInvincible(window.__karmanGame.scene.getScene('GameScene').time.now, 999999));
    await kill();
    const resultShown = await waitFor(page, () => !!document.getElementById('kb-layer-result'), 6000);
    await sleep(250);
    const resultTitle = await page.evaluate(() => document.querySelector('#kb-layer-result .kb-result-title')?.textContent ?? '');
    check('G 再次阵亡 → 结算层出现（MISSION FAILED）', resultShown && resultTitle === 'MISSION FAILED', `title=${resultTitle}`);
    // 结算层「再次挑战」
    await clickSel(page, '#kb-layer-result [data-act="retry"]', false, 70);
    const retried = await waitFor(page, () => {
      const g = window.__karmanGame;
      const gs = g.scene.getScene('GameScene');
      return g.scene.isActive('GameScene') && gs.run && !gs.run.gameOver && gs.run.score === 0 && gs.input && gs.input.enabled;
    }, 8000);
    await sleep(700);
    await page.evaluate(() => {
      const gs = window.__karmanGame.scene.getScene('GameScene');
      gs.run.lives = 5;
      gs.player.grantInvincible(gs.time.now, 999999);
    });
    const kbDx2 = await keyboardDx(page);
    const rs2 = await state(page);
    check(
      'G 结算层「再次挑战」：重开新局并可操控',
      retried && rs2.gameActive && !rs2.gameOver && rs2.overlayLayers === 0 && Math.abs(kbDx2) > 30,
      `retried=${retried} overlay=${rs2.overlayLayers} kbDx=${kbDx2}`,
    );
    // 再阵亡 → 结束并结算 → 结算层「返回首页」
    await page.evaluate(() => {
      const gs = window.__karmanGame.scene.getScene('GameScene');
      gs.player.invincibleUntil = 0;
      gs.player.shield = 0;
      gs.run.lives = 1;
      gs.hitPlayer();
    });
    await waitFor(page, () => window.__karmanGame.scene.getScene('HUDScene').modalKind === 'revive', 5000);
    await sleep(250);
    await clickSel(page, '#kb-layer-modal [data-act="finish"]', false, 70);
    const result2 = await waitFor(page, () => !!document.getElementById('kb-layer-result'), 6000);
    await sleep(250);
    await clickSel(page, '#kb-layer-result [data-act="exit"]', false, 70);
    const backTitle = await waitFor(page, () => {
      const g = window.__karmanGame;
      return g.scene.isActive('TitleScene') && !g.scene.isActive('GameScene') && !g.scene.isActive('HUDScene');
    }, 7000);
    await sleep(600);
    const ts = await page.evaluate(() => {
      const g = window.__karmanGame;
      return {
        title: g.scene.isActive('TitleScene'), game: g.scene.isActive('GameScene'),
        overlay: document.getElementById('kb-overlay')?.children.length ?? 0,
      };
    });
    check('G 复活弹窗「结束并结算」→ 结算层「返回首页」→ 标题页', result2 && backTitle && ts.title && !ts.game && ts.overlay === 0, JSON.stringify(ts));
    check('G 无控制台错误', errors.length === 0, errors.slice(0, 3).join(' | '));
    await context.close();
  }
}

/* ================================================================== */
/*  Suite H — title screen buttons (canvas hit zones)                 */
/* ================================================================== */

async function suiteTitle(browser, url) {
  console.log('\n=== H. 标题页按钮 ===');
  const { context, page, errors } = await newPage(browser);
  await page.goto(`${url}?play=1`, { waitUntil: 'load' });
  const titleUp = await waitFor(page, () => {
    const g = window.__karmanGame;
    return !!g && g.scene.isActive('TitleScene');
  }, 30000);
  await sleep(700);
  check('H 标题页启动', titleUp);

  const profile = () => page.evaluate(() => {
    try { return JSON.parse(localStorage.getItem('karman-ai-director-v1') || '{}'); } catch { return {}; }
  });
  // 难度三选（y=312 → phase 2 的 buildDifficultyBar(312)）
  await clickLogical(page, 149, 312); await sleep(150);
  const pEasy = await profile();
  await clickLogical(page, 251, 312); await sleep(150);
  const pNormal = await profile();
  await clickLogical(page, 353, 312); await sleep(150);
  const pHard = await profile();
  await clickLogical(page, 251, 312); await sleep(150);
  check(
    'H AI 难度三选（简单/标准/硬核）点击生效',
    pEasy.difficulty === 'easy' && pNormal.difficulty === 'normal' && pHard.difficulty === 'hard' && (await profile()).difficulty === 'normal',
    `${pEasy.difficulty}/${pNormal.difficulty}/${pHard.difficulty}`,
  );
  // 锁定曲线
  await clickLogical(page, 444, 312); await sleep(150);
  const pLock = await profile();
  await clickLogical(page, 444, 312); await sleep(150);
  const pUnlock = await profile();
  check('H 锁定曲线开关点击生效（开 → 关）', pLock.lockedCurve === true && pUnlock.lockedCurve === false);

  // 目标时长：4 个按钮 x=102+i*96, w=92, y=356-9=347
  const presetOf = () => page.evaluate(() => window.__karmanGame.scene.getScene('TitleScene').selectedPreset);
  const presetIds = ['min15', 'min20', 'min25', 'infinite'];
  let presetOk = true;
  const presetSeq = [];
  for (let i = 0; i < presetIds.length; i++) {
    await clickLogical(page, 102 + i * 96 + 46, 347);
    await sleep(150);
    const v = await presetOf();
    presetSeq.push(v);
    if (v !== presetIds[i]) presetOk = false;
  }
  await clickLogical(page, 102 + 46, 347); // 回到 15 分钟
  await sleep(150);
  check('H 目标时长四选一点击生效（15/20/25/无限 → 回到 15）', presetOk && (await presetOf()) === 'min15', presetSeq.join(','));

  // 重置 AI 学习档案（x≈40.., y=900）
  await clickLogical(page, 90, 906); await sleep(200);
  const pReset = await profile();
  check('H 重置 AI 学习档案点击生效（generation 归 1）', pReset.generation === 1 && pReset.difficulty === 'normal', `gen=${pReset.generation}`);

  // 战役远征 → 进入游戏
  await clickLogical(page, 270, 456);
  const entered = await waitFor(page, () => {
    const g = window.__karmanGame;
    return g.scene.isActive('GameScene') && g.scene.isActive('HUDScene') && !g.scene.isActive('TitleScene');
  }, 9000);
  await sleep(900);
  const inGame = await page.evaluate(() => {
    const g = window.__karmanGame;
    const gs = g.scene.getScene('GameScene');
    return { active: g.scene.isActive('GameScene'), preset: gs.run?.durationPreset, mode: gs.run?.mode, overlay: document.getElementById('kb-overlay')?.children.length ?? 0 };
  });
  check('H 点击「战役远征」进入游戏（15 分钟战役）', entered && inGame.active && inGame.preset === 'min15' && inGame.mode === 'campaign' && inGame.overlay === 0, JSON.stringify(inGame));

  // 返回标题（暂停→返回首页）后，有检查点时战役远征 → 覆盖确认框
  await page.keyboard.press('KeyP');
  await waitFor(page, () => !!document.getElementById('kb-layer-pause'), 4000);
  await sleep(200);
  await clickSel(page, '#kb-layer-pause [data-act="exit"]');
  await waitFor(page, () => window.__karmanGame.scene.isActive('TitleScene'), 6000);
  await sleep(700);
  // 预览需要重新取一次标题页坐标（新场景实例，桌面 600x1000 偏移为 0）
  await clickLogical(page, 270, 456);
  await sleep(350);
  const confirm1 = await page.evaluate(() => {
    const t = window.__karmanGame.scene.getScene('TitleScene');
    return { open: t.confirmOpen, kids: t.confirmContainer?.length ?? 0 };
  });
  await clickLogical(page, 378, 548); // 取消
  await sleep(300);
  const confirm2 = await page.evaluate(() => {
    const t = window.__karmanGame.scene.getScene('TitleScene');
    return { open: t.confirmOpen, cons: t.confirmContainer === null, title: window.__karmanGame.scene.isActive('TitleScene') };
  });
  check('H 有检查点时点「战役远征」→ 覆盖确认框；点击「取消」关闭且停留标题页', confirm1.open && confirm1.kids >= 8 && !confirm2.open && confirm2.cons && confirm2.title, JSON.stringify({ confirm1, confirm2 }));
  // 再点战役远征 → 覆盖并新开
  await clickLogical(page, 270, 456);
  await sleep(350);
  await clickLogical(page, 162, 548);
  const restarted = await waitFor(page, () => {
    const g = window.__karmanGame;
    return g.scene.isActive('GameScene') && g.scene.isActive('HUDScene') && !g.scene.isActive('TitleScene');
  }, 9000);
  await sleep(700);
  const fresh = await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    return { active: window.__karmanGame.scene.isActive('GameScene'), score: gs.run?.score, lives: gs.run?.lives, act: gs.run?.actNumber };
  });
  check('H 确认框「覆盖并新开」→ 进入新局（分数归零）', restarted && fresh.active && fresh.score === 0 && fresh.act === 1, JSON.stringify(fresh));
  check('H 无控制台错误', errors.length === 0, errors.slice(0, 3).join(' | '));
  await context.close();
}

async function main() {
  const server = await preview({ preview: { port: 4190, host: '127.0.0.1', strictPort: true }, logLevel: 'error' });
  const url = 'http://127.0.0.1:4190/';
  const browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const only = process.argv[2] || 'all';
  try {
    if (only === 'all' || only === 'desktop') await suiteDesktop(browser, url);
    if (only === 'all' || only === 'multi') await suiteMultiAct(browser, url);
    if (only === 'all' || only === 'mobile') await suiteMobile(browser, url);
    if (only === 'all' || only === 'overlays') await suiteOverlays(browser, url);
    if (only === 'all' || only === 'title') await suiteTitle(browser, url);
  } finally {
    await browser.close();
    await new Promise((r) => server.httpServer.close(r));
  }
  const passed = results.filter((r) => r.pass).length;
  console.log(`\n==== qa_buttons: ${passed}/${results.length} passed ====`);
}

main().catch((e) => { console.error('FATAL', e); process.exit(1); });
