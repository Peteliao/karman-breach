import { chromium } from 'playwright-core';
import { preview } from 'vite';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Experience & mobile QA (Tasks #1-#5):
 *  - desktop 1280x800 DPR2 and mobile 390x844 DPR3 screenshots
 *  - no letterbox bands (canvas covers the viewport on mobile)
 *  - ACT banner auto-hides within 2.5s (+fade)
 *  - result / pause DOM buttons respond 100% under rapid clicking
 *  - webglcontextlost recovery layer wiring
 *  - wake lock integration throws no errors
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

const shotDir = path.resolve('qa/screens');
fs.mkdirSync(shotDir, { recursive: true });

async function main() {
  const server = await preview({ preview: { port: 4173, host: '127.0.0.1', strictPort: true }, logLevel: 'error' });
  const base = 'http://127.0.0.1:4173/';
  const browser = await chromium.launch({
    executablePath,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });

  const waitForScene = async (page, key, timeoutMs = 30000) => {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const ok = await page.evaluate(
        (k) => !!window.__karmanGame && window.__karmanGame.scene.isActive(k),
        key,
      );
      if (ok) return true;
      await sleep(150);
    }
    return false;
  };

  try {
    /* ---------------- Desktop 1280x800 DPR=2 ---------------- */
    const desktop = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      deviceScaleFactor: 2,
    });
    const dp = await desktop.newPage();
    const errors = [];
    dp.on('pageerror', (e) => errors.push(`desktop pageerror: ${e.message}`));
    dp.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`desktop console.error: ${msg.text()}`);
    });

    await dp.goto(`${base}?play=1&debug=1`, { waitUntil: 'load' });
    const titleOk = await waitForScene(dp, 'TitleScene');
    check('桌面端 TitleScene 启动', titleOk);
    await sleep(600);
    const dView = await dp.evaluate(() => {
      const canvas = document.querySelector('#game-container canvas');
      const r = canvas.getBoundingClientRect();
      return {
        gameW: window.__karmanGame.scale.gameSize.width,
        gameH: window.__karmanGame.scale.gameSize.height,
        rectW: r.width,
        rectH: r.height,
        bodyBg: getComputedStyle(document.body).backgroundColor,
      };
    });
    check('桌面端逻辑画布 540x960', dView.gameW === 540 && Math.abs(dView.gameH - 960) <= 2, `${dView.gameW}x${dView.gameH}`);
    check('桌面端背景为深空色 #02030c', dView.bodyBg === 'rgb(2, 3, 12)', dView.bodyBg);
    await dp.screenshot({ path: path.join(shotDir, 'desktop-title.png') });

    // WebGL context recovery wiring: simulate lost -> recovery layer after 1.5s -> restored hides it.
    await dp.evaluate(() => {
      const canvas = document.querySelector('#game-container canvas');
      canvas.dispatchEvent(new Event('webglcontextlost'));
    });
    await sleep(1800);
    const recoveryShown = await dp.evaluate(() => !!document.getElementById('kb-layer-recovery'));
    check('webglcontextlost 1.5s 后显示恢复层', recoveryShown);
    await dp.evaluate(() => {
      const canvas = document.querySelector('#game-container canvas');
      canvas.dispatchEvent(new Event('webglcontextrestored'));
    });
    await sleep(250);
    const recoveryGone = await dp.evaluate(() => {
      const gone = !document.getElementById('kb-layer-recovery');
      const toast = document.getElementById('kb-system-toast');
      return gone && toast && toast.classList.contains('is-visible');
    });
    check('webglcontextrestored 移除恢复层并提示画面已恢复', recoveryGone);

    // Desktop gameplay + result overlays at DPR=2.
    await dp.goto(`${base}?play=1&debug=1&auto=1&mode=campaign&stage=0`, { waitUntil: 'load' });
    const dGame = await waitForScene(dp, 'GameScene');
    check('桌面端 GameScene 启动', dGame);
    await sleep(3200);
    await dp.screenshot({ path: path.join(shotDir, 'desktop-game.png') });
    await dp.evaluate(() => {
      const gs = window.__karmanGame.scene.getScene('GameScene');
      gs.events.emit('kb:result', {
        mode: 'campaign', victory: false, score: 55555, graze: 88, maxCombo: 12, timeMs: 300000,
        kills: 200, stagesCleared: 1, loop: 1, isNewRecord: true, best: 1000, retryStageIndex: 0,
        activeStageId: 'stage1_desert', activeStageName: '烈日荒漠前线', title: 'MISSION FAILED',
        subtitle: '折戟于 01 · 烈日荒漠前线', exCleared: false, campaignCleared: false, bossRushCleared: false,
        finalStageLabel: '1 / 8',
      });
    });
    await sleep(250);
    const dResultOk = await dp.evaluate(() => {
      const layer = document.getElementById('kb-layer-result');
      return !!layer && !!layer.querySelector('[data-act="retry"]');
    });
    check('桌面端结算 DOM 正常渲染', dResultOk);
    await dp.screenshot({ path: path.join(shotDir, 'desktop-result.png') });
    await desktop.close();

    /* ---------------- Mobile 390x844 DPR=3 ---------------- */
    const mobile = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 3,
      isMobile: true,
      hasTouch: true,
    });
    const mp = await mobile.newPage();
    mp.on('pageerror', (e) => errors.push(`mobile pageerror: ${e.message}`));
    mp.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`mobile console.error: ${msg.text()}`);
    });

    await mp.goto(`${base}?play=1&debug=1`, { waitUntil: 'load' });
    const mTitle = await waitForScene(mp, 'TitleScene');
    check('移动端 TitleScene 启动', mTitle);
    await sleep(600);
    const mView = await mp.evaluate(() => {
      const canvas = document.querySelector('#game-container canvas');
      const r = canvas.getBoundingClientRect();
      return {
        gameW: window.__karmanGame.scale.gameSize.width,
        gameH: window.__karmanGame.scale.gameSize.height,
        rectW: r.width,
        rectH: r.height,
        winW: window.innerWidth,
        winH: window.innerHeight,
      };
    });
    check('移动端动态高度 ≈ 540x1170', mView.gameW === 540 && Math.abs(mView.gameH - 1170) <= 12, `${mView.gameW}x${mView.gameH}`);
    check('移动端画布满屏无黑边', Math.abs(mView.rectW - mView.winW) <= 1 && Math.abs(mView.rectH - mView.winH) <= 1,
      `canvas=${Math.round(mView.rectW)}x${Math.round(mView.rectH)} viewport=${mView.winW}x${mView.winH}`);
    await mp.screenshot({ path: path.join(shotDir, 'mobile-title.png') });

    // Auto-start campaign, then watch the stage-intro banner vanish within 2.5s + fade.
    await mp.goto(`${base}?play=1&debug=1&auto=1&mode=campaign&stage=0`, { waitUntil: 'load' });
    await waitForScene(mp, 'GameScene');
    await sleep(400);
    const banner = await mp.evaluate(() => {
      const hud = window.__karmanGame.scene.getScene('HUDScene');
      const c = hud && hud.bannerContainer;
      return c ? { visible: c.visible } : null;
    });
    check('STAGE 横幅出现', !!banner && banner.visible, JSON.stringify(banner));
    const t0 = Date.now();
    let bannerHidden = false;
    let elapsed = 0;
    while (Date.now() - t0 < 4000) {
      const vis = await mp.evaluate(() => {
        const hud = window.__karmanGame.scene.getScene('HUDScene');
        return hud && hud.bannerContainer ? hud.bannerContainer.visible : false;
      });
      if (!vis) {
        bannerHidden = true;
        elapsed = Date.now() - t0;
        break;
      }
      await sleep(100);
    }
    check('ACT/STAGE 横幅 2.5s 内自动消失(含淡出余量)', bannerHidden && elapsed <= 3400, `hidden after ${elapsed}ms`);

    // Canvas text resolution sanity: every HUD text texture must be 2x+.
    const textRes = await mp.evaluate(() => {
      const hud = window.__karmanGame.scene.getScene('HUDScene');
      const texts = [];
      const walk = (list) => {
        for (const o of list) {
          if (o.type === 'Text') texts.push(o);
          if (o.type === 'Container' && Array.isArray(o.list)) walk(o.list);
        }
      };
      walk(hud.children.list);
      return texts.length > 0 ? texts.every((t) => t.style.resolution >= 2) : false;
    });
    check('HUD Canvas 文字全部以 2x+ 分辨率渲染', textRes);

    await mp.screenshot({ path: path.join(shotDir, 'mobile-game.png') });

    // Pause overlay: rapid open/close x10 must be 100% responsive.
    let pauseOk = true;
    let pauseDetail = '';
    for (let i = 0; i < 10 && pauseOk; i++) {
      await mp.keyboard.press('p');
      await sleep(90);
      const opened = await mp.evaluate(() => !!document.getElementById('kb-layer-pause'));
      if (!opened) {
        pauseOk = false;
        pauseDetail = `iteration ${i}: pause overlay missing`;
        break;
      }
      await mp.evaluate(() => {
        const btn = document.querySelector('#kb-layer-pause [data-act="resume"]');
        btn.click();
      });
      await sleep(90);
      const closed = await mp.evaluate(() => !document.getElementById('kb-layer-pause'));
      if (!closed) {
        pauseOk = false;
        pauseDetail = `iteration ${i}: pause overlay stuck`;
      }
    }
    check('暂停「继续战斗」连续 10 次开合 100% 响应', pauseOk, pauseDetail);

    // 返回首页 from pause lands on TitleScene.
    await mp.keyboard.press('p');
    await sleep(150);
    const exitBtn = await mp.evaluate(() => !!document.querySelector('#kb-layer-pause [data-act="exit"]'));
    const exitLabel = await mp.evaluate(() => {
      const btn = document.querySelector('#kb-layer-pause [data-act="exit"]');
      return btn ? btn.textContent : '';
    });
    check('暂停页存在「返回首页」按钮', exitBtn && exitLabel === '返回首页', exitLabel);
    await mp.evaluate(() => document.querySelector('#kb-layer-pause [data-act="exit"]').click());
    const backToTitle = await waitForScene(mp, 'TitleScene', 8000);
    check('点击返回首页回到 TitleScene', backToTitle);
    await mp.screenshot({ path: path.join(shotDir, 'mobile-title-after-exit.png') });

    // Result overlay driven through the real event: MISSION FAILED + stat grid + both buttons responsive.
    await mp.goto(`${base}?play=1&debug=1&auto=1&mode=campaign&stage=0`, { waitUntil: 'load' });
    await waitForScene(mp, 'GameScene');
    await sleep(500);
    await mp.evaluate(() => {
      const gs = window.__karmanGame.scene.getScene('GameScene');
      gs.events.emit('kb:result', {
        mode: 'campaign',
        victory: false,
        score: 123456,
        graze: 321,
        maxCombo: 42,
        timeMs: 512000,
        kills: 610,
        stagesCleared: 2,
        loop: 1,
        isNewRecord: false,
        best: 234567,
        retryStageIndex: 2,
        activeStageId: 'stage3_base',
        activeStageName: '轨道要塞',
        title: 'MISSION FAILED',
        subtitle: '折戟于 03 · 轨道要塞',
        exCleared: false,
        campaignCleared: false,
        bossRushCleared: false,
        finalStageLabel: '3 / 8',
      });
    });
    await sleep(250);
    const resultInfo = await mp.evaluate(() => {
      const layer = document.getElementById('kb-layer-result');
      if (!layer) return null;
      const title = layer.querySelector('.kb-result-title')?.textContent || '';
      const buttons = [...layer.querySelectorAll('.kb-btn')].map((b) => b.textContent.trim());
      const stats = layer.querySelectorAll('.kb-result-stat').length;
      return { title, buttons, stats };
    });
    check('结算页 DOM 渲染 MISSION FAILED', !!resultInfo && resultInfo.title === 'MISSION FAILED', resultInfo ? `${resultInfo.title} stats=${resultInfo.stats}` : 'missing');
    check('结算页 6 格统计布局(修压线)', !!resultInfo && resultInfo.stats === 6, resultInfo ? String(resultInfo.stats) : '-');
    check('结算页按钮为 重试本关 + 返回首页', !!resultInfo && resultInfo.buttons.includes('重试本关') && resultInfo.buttons.includes('返回首页'),
      resultInfo ? resultInfo.buttons.join(',') : '-');
    await mp.screenshot({ path: path.join(shotDir, 'mobile-result.png') });

    // Rapid-click both buttons across cycles: every click must land.
    let resultOk = true;
    let resultDetail = '';
    for (let i = 0; i < 6 && resultOk; i++) {
      const present = await mp.evaluate(() => !!document.getElementById('kb-layer-result'));
      if (!present) {
        // re-open via event for the next cycle
        await mp.evaluate(() => {
          const gs = window.__karmanGame.scene.getScene('GameScene');
          gs.events.emit('kb:result', {
            mode: 'campaign', victory: false, score: 1, graze: 0, maxCombo: 0, timeMs: 1000,
            kills: 0, stagesCleared: 0, loop: 1, isNewRecord: false, best: 0, retryStageIndex: 0,
            activeStageId: 'stage1_desert', activeStageName: '烈日荒漠前线', title: 'MISSION FAILED',
            subtitle: '折戟于 01', exCleared: false, campaignCleared: false, bossRushCleared: false,
            finalStageLabel: '1 / 8',
          });
        });
        await sleep(200);
      }
      const clicked = await mp.evaluate(() => {
        const btn = document.querySelector('#kb-layer-result [data-act="exit"]');
        if (!btn) return false;
        btn.click();
        return true;
      });
      await sleep(150);
      const closed = await mp.evaluate(() => !document.getElementById('kb-layer-result'));
      const onTitle = await mp.evaluate(() => window.__karmanGame.scene.isActive('TitleScene'));
      if (!clicked || !closed || !onTitle) {
        resultOk = false;
        resultDetail = `cycle ${i}: clicked=${clicked} closed=${closed} title=${onTitle}`;
        break;
      }
      // back into a run for the next cycle via auto start
      await mp.goto(`${base}?play=1&debug=1&auto=1&mode=campaign&stage=0`, { waitUntil: 'load' });
      await waitForScene(mp, 'GameScene');
      await sleep(400);
    }
    check('结算「返回首页」连续 6 轮 100% 响应', resultOk, resultDetail);

    const retryOk = await (async () => {
      await mp.evaluate(() => {
        const gs = window.__karmanGame.scene.getScene('GameScene');
        gs.events.emit('kb:result', {
          mode: 'campaign', victory: false, score: 9, graze: 0, maxCombo: 0, timeMs: 1000,
          kills: 0, stagesCleared: 0, loop: 1, isNewRecord: false, best: 0, retryStageIndex: 0,
          activeStageId: 'stage1_desert', activeStageName: '烈日荒漠前线', title: 'MISSION FAILED',
          subtitle: '折戟于 01', exCleared: false, campaignCleared: false, bossRushCleared: false,
          finalStageLabel: '1 / 8',
        });
      });
      await sleep(250);
      await mp.evaluate(() => {
        const btn = document.querySelector('#kb-layer-result [data-act="retry"]');
        if (btn) btn.click();
      });
      await sleep(400);
      return mp.evaluate(() => window.__karmanGame.scene.isActive('GameScene') && !document.getElementById('kb-layer-result'));
    })();
    check('结算「重新挑战」点击 100% 响应并重开局', retryOk);

    // Wake Lock: API present -> request path never throws (checked via error collector too).
    const wakeLockState = await mp.evaluate(async () => {
      try {
        if (!('wakeLock' in navigator)) return 'unsupported';
        const lock = await navigator.wakeLock.request('screen');
        await lock.release();
        return 'ok';
      } catch (e) {
        return `error:${e && e.name}`;
      }
    });
    check('Wake Lock 请求/释放无异常', wakeLockState === 'ok' || wakeLockState === 'unsupported', wakeLockState);

    await mp.screenshot({ path: path.join(shotDir, 'mobile-final.png') });

    check('全流程无 JS 报错', errors.length === 0, errors.slice(0, 3).join(' | '));
    await mobile.close();
  } finally {
    await browser.close();
    await server.httpServer.close();
  }

  console.log(`\n${results.filter((r) => r.pass).length}/${results.length} checks passed`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
