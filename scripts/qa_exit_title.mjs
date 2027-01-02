import { chromium } from 'playwright-core';
import { preview } from 'vite';
import fs from 'node:fs';

/**
 * 返回首页 / 标题页回归 QA:
 *  1. 暂停菜单「返回首页」→ 标题页稳定驻留（?auto=1 残留参数不得强制重开新局）
 *  2. 二次进入的标题页保留全部交互热区
 *  3. 有检查点时点「战役远征」→ 覆盖确认框弹出 →「取消」/「覆盖并新开」均可用
 *  4. 真实死亡链路 ×2：机体坠毁 → 结束并结算 → MISSION FAILED → 返回首页
 *     （回归 TitleScene.genText 二次启动持销毁引用 → setText 崩溃 → 全场景冻结）
 *  5. 全程无控制台错误 / 未捕获异常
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

async function main() {
  const server = await preview({ preview: { port: 4181, host: '127.0.0.1', strictPort: true }, logLevel: 'error' });
  const url = 'http://127.0.0.1:4181/';
  const browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage({ viewport: { width: 600, height: 1000 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console.error: ${m.text()}`); });

  await page.addInitScript(() => { try { localStorage.clear(); } catch { /* ignore */ } });
  // NOTE: ?auto=1 stays in the URL on purpose — it must not restart the game
  // after the player exits back to the title (the regression this guards).
  await page.goto(`${url}?play=1&auto=1&mode=campaign&stage=0&preset=min15&splash=0`, { waitUntil: 'load' });

  const waitFor = async (fn, timeout = 25000) => {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      if (await page.evaluate(fn)) return true;
      await sleep(120);
    }
    return false;
  };
  const gameBooted = await waitFor(() => {
    const g = window.__karmanGame;
    return !!g && g.scene.isActive('GameScene') && g.scene.isActive('HUDScene');
  });
  check('游戏正常自动开局（首次进标题时 ?auto=1 仍生效）', gameBooted);
  await sleep(1200);

  // ---- 暂停 → 返回首页 ----
  await page.keyboard.press('KeyP');
  const pauseShown = await waitFor(() => !!document.getElementById('kb-layer-pause'), 4000);
  check('P 键暂停弹出 DOM 暂停菜单', pauseShown);

  await page.click('#kb-layer-pause [data-act="exit"]');
  const onTitle = await waitFor(() => {
    const g = window.__karmanGame;
    return !!g && g.scene.isActive('TitleScene') && !g.scene.isActive('GameScene');
  }, 6000);
  check('点击「返回首页」后切换到标题页', onTitle);
  await sleep(1400); // 远超 250ms 的 auto-restart 窗口
  const stillTitle = await page.evaluate(() => {
    const g = window.__karmanGame;
    return {
      title: g.scene.isActive('TitleScene'),
      game: g.scene.isActive('GameScene'),
      hud: g.scene.isActive('HUDScene'),
      loopAdvancing: true,
    };
  });
  check('标题页稳定驻留（残留 ?auto=1 不再强制重开新局）', stillTitle.title && !stillTitle.game && !stillTitle.hud, JSON.stringify(stillTitle));

  // ---- 二次标题页热区 ----
  const zones = await page.evaluate(() => {
    const title = window.__karmanGame.scene.getScene('TitleScene');
    const inters = title.input._list ?? [];
    return inters.map((io) => {
      const go = io.gameObject ?? io;
      const m = go.getWorldTransformMatrix();
      return { type: go.type, wx: m.tx, wy: m.ty, w: Math.round(go.width * m.scaleX), h: Math.round(go.height * m.scaleY) };
    });
  });
  check('二次标题页交互热区完整（≥8 个）', zones.length >= 8, `count=${zones.length}`);

  const toCss = (wx, wy) => page.evaluate(([wx2, wy2]) => {
    const g = window.__karmanGame;
    const rect = g.canvas.getBoundingClientRect();
    return {
      x: rect.left + (wx2 / g.canvas.width) * rect.width,
      y: rect.top + (wy2 / g.canvas.height) * rect.height,
    };
  }, [wx, wy]);

  // ---- 覆盖确认框（运行后产生了检查点）----
  const card = zones.find((z) => z.type === 'Rectangle' && z.w === 508 && z.h === 100)
    ?? zones.filter((z) => z.type === 'Rectangle' && z.w >= 500).sort((a, b) => b.w - a.w)[0];
  const cardCss = await toCss(card.wx, card.wy);
  await page.mouse.click(cardCss.x, cardCss.y);
  await sleep(400);
  const confirmOpen = await page.evaluate(() => {
    const t = window.__karmanGame.scene.getScene('TitleScene');
    return { open: t.confirmOpen, visible: !!t.confirmContainer?.visible, children: t.confirmContainer?.length ?? 0 };
  });
  check('有检查点时点「战役远征」弹出覆盖确认框（可见）', confirmOpen.open && confirmOpen.visible && confirmOpen.children >= 8, JSON.stringify(confirmOpen));

  const clickConfirmButton = async (dx, dy) => {
    await page.evaluate(([dx2, dy2]) => {
      const t = window.__karmanGame.scene.getScene('TitleScene');
      const go = t.confirmContainer.list.find((o) => o.type === 'Rectangle' && Math.abs(o.x - dx2) < 4 && Math.abs(o.y - dy2) < 4);
      if (!go) throw new Error('confirm button not found');
      const m = go.getWorldTransformMatrix();
      window.__kbClick = { wx: m.tx, wy: m.ty };
    }, [dx, dy]);
    const css = await toCss((await page.evaluate(() => window.__kbClick.wx)), (await page.evaluate(() => window.__kbClick.wy)));
    await page.mouse.click(css.x, css.y);
    await sleep(450);
  };

  await clickConfirmButton(378, 548); // 取消
  const afterCancel = await page.evaluate(() => {
    const t = window.__karmanGame.scene.getScene('TitleScene');
    return { open: t.confirmOpen, title: window.__karmanGame.scene.isActive('TitleScene') };
  });
  check('确认框「取消」→ 回到可交互标题页', afterCancel.open === false && afterCancel.title, JSON.stringify(afterCancel));

  await page.mouse.click(cardCss.x, cardCss.y);
  await sleep(400);
  await clickConfirmButton(162, 548); // 覆盖并新开
  const restarted = await waitFor(() => {
    const g = window.__karmanGame;
    return g.scene.isActive('GameScene') && !g.scene.isActive('TitleScene');
  }, 8000);
  check('确认框「覆盖并新开」→ 正常开新局（标题页按钮全程可用）', restarted);

  // ---- 真实死亡链路 ×2（机体坠毁 → 结束并结算 → 返回首页）----
  const deathRound = async (label) => {
    if (!(await page.evaluate(() => !!window.__karmanGame?.scene.isActive('GameScene')))) {
      await page.evaluate(() => {
        const g = window.__karmanGame;
        g.scene.stop('TitleScene');
        g.scene.start('GameScene', { mode: 'campaign', startStageIndex: 0, difficulty: 'normal', durationPreset: 'min15' });
      });
      const booted = await waitFor(
        () => !!window.__karmanGame && window.__karmanGame.scene.isActive('GameScene'),
        12000,
      );
      check(`${label}：重新进入 GameScene`, booted);
      await sleep(700);
    }
    await page.evaluate(() => {
      const gs = window.__karmanGame.scene.getScene('GameScene');
      gs.saveCheckpoint('act-start');
      gs.run.lives = 1;
      gs.run.reviveUsed = false;
      gs.player.invincibleUntil = 0;
      gs.player.shield = 0;
      gs.player.shieldExpireAt = 0;
      gs.player.updateShieldVisual();
      gs.hitPlayer();
    });
    const reviveShown = await waitFor(() => !!document.querySelector('#kb-layer-modal .kb-modal-title.red'), 8000);
    check(`${label}：机体坠毁面板出现（检查点复活分支）`, reviveShown);

    await page.click('#kb-layer-modal [data-act="finish"]');
    const resultShown = await waitFor(() => !!document.getElementById('kb-layer-result'), 8000);
    check(`${label}：结束并结算 → MISSION FAILED 结算面板`, resultShown);

    await page.click('#kb-layer-result [data-act="exit"]');
    const backHome = await waitFor(() => {
      const g = window.__karmanGame;
      return !!g && g.scene.isActive('TitleScene') && !g.scene.isActive('GameScene') && !g.scene.isActive('HUDScene');
    }, 8000);
    await sleep(900);
    const homeState = await page.evaluate(() => ({
      title: window.__karmanGame.scene.isActive('TitleScene'),
      layers: document.getElementById('kb-overlay')?.childElementCount ?? -1,
    }));
    check(
      `${label}：返回首页 → TitleScene 正常激活（不卡死、无幽灵层）`,
      backHome && homeState.title && homeState.layers === 0,
      JSON.stringify(homeState),
    );
  };
  await deathRound('死亡链路 1（再次进入标题页）');
  await deathRound('死亡链路 2（第 3+ 次进入标题页）');

  check('返回首页流程全程无控制台错误/未捕获异常', errors.length === 0, errors.slice(0, 4).join(' || '));

  await page.close();
  await browser.close();
  await new Promise((r) => server.httpServer.close(r));
  const failed = results.filter((r) => !r.pass);
  console.log(`\nSUMMARY: ${results.length - failed.length}/${results.length} passed`);
  if (failed.length) {
    console.log('FAILED:', failed.map((f) => f.name).join(' ; '));
    process.exit(1);
  }
}

main().catch((e) => {
  console.error('QA_FATAL', e);
  process.exit(1);
});
