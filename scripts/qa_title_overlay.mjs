#!/usr/bin/env node
/**
 * 标题页弹层层级 QA（npm run qa:overlay）
 *  - 手机端 390×844（safe 47/34）打开「覆盖检查点？」确认框：
 *    右上角 ⚙ 设置·说明 胶囊与 ♪ 音乐按钮必须被全屏遮罩压暗（截图像素亮度对比），
 *    DOM「← 官网」按钮隐藏且不可点，contentWrap 提升到顶栏之上；
 *  - Esc 关闭后恢复：contentWrap 深度归零、body 标记移除、官网按钮恢复；
 *  - 桌面端 1280×800 同样生效；
 *  - 回归：2560×1271 @75%（1920 物理像素）时「← 官网」按钮仍停在舞台左上角内侧（左 +16 / 上 +10）。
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
if (!CHROME) { console.error('No Chrome/Edge'); process.exit(1); }

const PORT = 4192;
const OUT = path.resolve('qa/title-overlay');
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

const results = [];
const check = (name, cond, detail = '') => {
  results.push({ name, pass: !!cond, detail });
  console.log(`${cond ? 'PASS' : 'FAIL'} | ${name}${detail ? ` | ${detail}` : ''}`);
  if (!cond) process.exitCode = 1;
};

const SEED_CHECKPOINT = {
  version: 1, mode: 'campaign', stageId: 'stage1_desert', stageNumber: '01', stageName: '烈日荒漠前线',
  kind: 'act-start', actNumber: 1, overtimeLevel: 0, guaranteedActs: 5, durationPreset: 'standard',
  runTimeMs: 65000, stageElapsedMs: 12000, score: 1200, lives: 3, bombs: 3,
};

async function makePage(browser, errors, tag, opts = {}) {
  const { width = 390, height = 844, dpr = 3, touch = true, ua = IPHONE_UA, safeTop = 0, safeBottom = 0 } = opts;
  const ctx = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: dpr,
    isMobile: touch,
    hasTouch: touch,
    userAgent: touch ? ua : undefined,
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${tag} pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/glBlitFramebufferANGLE|Blit feedback loop|GPU stall|GL Driver|WebGL: INVALID/i.test(m.text())) {
      errors.push(`${tag} console: ${m.text()}`);
    }
  });
  if (safeTop || safeBottom) {
    const cdp = await ctx.newCDPSession(page);
    try {
      await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: safeTop, bottom: safeBottom, left: 0, right: 0 } });
    } catch (e) {
      console.log(`[${tag}] safe-area override unavailable: ${e.message}`);
    }
  }
  await page.addInitScript((cp) => {
    try { localStorage.setItem('karman-checkpoint-v1', JSON.stringify(cp)); } catch { /* ignore */ }
  }, SEED_CHECKPOINT);
  return { ctx, page };
}

async function waitTitle(page) {
  await page.waitForFunction(() => {
    const g = window.__karmanGame;
    return !!g && g.scene.isActive('TitleScene');
  }, null, { timeout: 40000 });
  await sleep(1100);
}

/** CSS-pixel rect covering the ⚙ settings pill + ♪ mute circle in the top bar. */
async function topBarRegion(page) {
  return page.evaluate(() => {
    const g = window.__karmanGame;
    const scene = g.scene.getScene('TitleScene');
    const rect = g.canvas.getBoundingClientRect();
    const s = rect.width / 540;
    const topY = scene.topBarC?.y ?? 0;
    const x = Math.max(0, Math.floor(rect.left + 336 * s));
    const y = Math.max(0, Math.floor(rect.top + (topY + 4) * s));
    return {
      x,
      y,
      width: Math.min(Math.ceil(204 * s), Math.ceil(innerWidth - x)),
      height: Math.ceil(64 * s),
    };
  });
}

/** Decodes a screenshot clip inside the page and returns luminance statistics. */
async function regionLuma(page, clip) {
  const buf = await page.screenshot({ clip });
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + b64;
    await img.decode();
    const cv = document.createElement('canvas');
    cv.width = img.width;
    cv.height = img.height;
    const ctx = cv.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const d = ctx.getImageData(0, 0, cv.width, cv.height).data;
    let sum = 0;
    let max = 0;
    let bright = 0;
    const n = d.length / 4;
    for (let i = 0; i < d.length; i += 4) {
      const l = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
      sum += l;
      if (l > max) max = l;
      if (l > 60) bright++;
    }
    return { mean: +(sum / n).toFixed(2), max: +max.toFixed(1), brightRatio: +(bright / n).toFixed(4) };
  }, buf.toString('base64'));
}

const overlayState = (page) => page.evaluate(() => {
  const g = window.__karmanGame;
  const scene = g.scene.getScene('TitleScene');
  const back = document.getElementById('site-back');
  const backCs = getComputedStyle(back);
  const wrap = scene.contentWrap;
  const c = scene.confirmContainer;
  return {
    bodyClass: document.body.className,
    confirmFlag: document.body.classList.contains('kb-confirm-open'),
    backOpacity: backCs.opacity,
    backPointer: backCs.pointerEvents,
    wrapDepth: wrap ? wrap.depth : null,
    topBarDepth: scene.topBarC ? scene.topBarC.depth : null,
    topBarVisible: scene.topBarC ? scene.topBarC.visible : null,
    confirmOpen: scene.confirmOpen,
    hasConfirm: !!c,
    confirmInWrap: !!(c && wrap && c.parentContainer === wrap),
    confirmIsLast: !!(c && wrap && wrap.list[wrap.list.length - 1] === c),
    confirmWorldY: c ? c.y + (c.parentContainer ? c.parentContainer.y : 0) : null,
    wrapY: wrap ? wrap.y : null,
  };
});

async function main() {
  const server = await preview({ preview: { port: PORT, host: '127.0.0.1', strictPort: true }, logLevel: 'error' });
  const url = `http://127.0.0.1:${PORT}/?play=1&debug=1&splash=0`;
  const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const errors = [];

  try {
    /* ============ 1. 手机端：覆盖检查点确认框压暗顶栏 ============ */
    console.log('\n--- mobile 390x844: overwrite-confirm overlay ---');
    {
      const { ctx, page } = await makePage(browser, errors, 'mobile', { safeTop: 47, safeBottom: 34 });
      await page.goto(url, { waitUntil: 'domcontentloaded' });
      await waitTitle(page);
      await page.waitForFunction(() => document.getElementById('site-back')?.classList.contains('is-visible'), null, { timeout: 5000 }).catch(() => {});
      await sleep(700);

      const region = await topBarRegion(page);
      const before = await regionLuma(page, region);
      const backBefore = await overlayState(page);
      check('手机端：确认框打开前，顶栏按钮区有可见高亮（胶囊/音符/边框）', before.max > 90 && before.brightRatio > 0.02, JSON.stringify(before));
      check('手机端：确认框打开前，← 官网按钮可见可点', backBefore.backOpacity === '0.62' && backBefore.backPointer === 'auto', `opacity=${backBefore.backOpacity} pe=${backBefore.backPointer}`);
      await page.screenshot({ path: path.join(OUT, 'mobile-before.png') });

      // 打开「覆盖检查点？」确认框（与点击战役卡/直接出发走同一入口）
      await page.evaluate(() => {
        const scene = window.__karmanGame.scene.getScene('TitleScene');
        scene.showOverwriteConfirm({
          version: 1, mode: 'campaign', stageId: 'stage1_desert', stageNumber: '01', stageName: '烈日荒漠前线',
          kind: 'act-start', actNumber: 1, overtimeLevel: 0, guaranteedActs: 5, durationPreset: 'standard',
          runTimeMs: 65000, stageElapsedMs: 12000, score: 1200, lives: 3, bombs: 3,
        });
      });
      await sleep(600);
      const opened = await overlayState(page);
      check('手机端：打开后 contentWrap 升到顶栏之上（depth 40 > 8），顶栏整条隐藏，确认框是内容列最后一个子节点', opened.confirmOpen && opened.hasConfirm && opened.wrapDepth === 40 && opened.topBarDepth < opened.wrapDepth && opened.topBarVisible === false && opened.confirmInWrap && opened.confirmIsLast, JSON.stringify({ wrapDepth: opened.wrapDepth, topBarDepth: opened.topBarDepth, topBarVisible: opened.topBarVisible, inWrap: opened.confirmInWrap, last: opened.confirmIsLast }));
      check('手机端：body 标记 kb-confirm-open 且 ← 官网 DOM 按钮被隐藏禁用', opened.confirmFlag && opened.backOpacity === '0' && opened.backPointer === 'none', `class="${opened.bodyClass}" opacity=${opened.backOpacity} pe=${opened.backPointer}`);

      const after = await regionLuma(page, region);
      check('手机端：顶栏 ⚙ 设置·说明 与 ♪ 音乐 按钮被遮罩压暗（亮度显著下降）',
        after.max < before.max * 0.55 && after.mean < before.mean * 0.75 && after.brightRatio < 0.01,
        `before=${JSON.stringify(before)} after=${JSON.stringify(after)}`);
      await page.screenshot({ path: path.join(OUT, 'mobile-confirm.png') });

      // Esc 关闭 → 恢复
      await page.keyboard.press('Escape');
      await sleep(500);
      const closed = await overlayState(page);
      check('手机端：Esc 关闭后 contentWrap 深度归零、顶栏恢复显示、标记移除、官网按钮恢复',
        !closed.confirmOpen && !closed.hasConfirm && closed.wrapDepth === 0 && closed.topBarVisible === true && !closed.confirmFlag && closed.backOpacity === '0.62' && closed.backPointer === 'auto',
        JSON.stringify({ depth: closed.wrapDepth, topBarVisible: closed.topBarVisible, flag: closed.confirmFlag, opacity: closed.backOpacity }));
      const restored = await regionLuma(page, region);
      check('手机端：关闭后顶栏按钮恢复原亮度', restored.max > 90 && restored.max > after.max * 1.8, JSON.stringify(restored));
      await page.screenshot({ path: path.join(OUT, 'mobile-closed.png') });
      await ctx.close();
    }

    /* ============ 2. 桌面端 1280×800 ============ */
    console.log('\n--- desktop 1280x800: overwrite-confirm overlay ---');
    {
      const { ctx, page } = await makePage(browser, errors, 'desktop', { width: 1280, height: 800, dpr: 2, touch: false });
      await page.goto(url, { waitUntil: 'domcontentloaded' });
      await waitTitle(page);
      await sleep(700);
      const region = await topBarRegion(page);
      const before = await regionLuma(page, region);
      await page.evaluate(() => {
        const scene = window.__karmanGame.scene.getScene('TitleScene');
        scene.showOverwriteConfirm({
          version: 1, mode: 'campaign', stageId: 'stage1_desert', stageNumber: '01', stageName: '烈日荒漠前线',
          kind: 'act-start', actNumber: 1, overtimeLevel: 0, guaranteedActs: 5, durationPreset: 'standard',
          runTimeMs: 65000, stageElapsedMs: 12000, score: 1200, lives: 3, bombs: 3,
        });
      });
      await sleep(600);
      const opened = await overlayState(page);
      const after = await regionLuma(page, region);
      check('桌面端：确认框打开后顶栏整条隐藏且按钮区被压暗', opened.wrapDepth === 40 && opened.topBarVisible === false && opened.confirmFlag && after.max < before.max * 0.55 && after.brightRatio < 0.01, `before=${JSON.stringify(before)} after=${JSON.stringify(after)}`);
      await page.screenshot({ path: path.join(OUT, 'desktop-confirm.png') });
      await page.keyboard.press('Escape');
      await sleep(450);
      const closed = await overlayState(page);
      check('桌面端：Esc 关闭后恢复（深度 0 / 顶栏可见 / 标记移除）', closed.wrapDepth === 0 && closed.topBarVisible === true && !closed.confirmFlag && !closed.hasConfirm, JSON.stringify({ depth: closed.wrapDepth, topBarVisible: closed.topBarVisible, flag: closed.confirmFlag }));

      // 回归：桌面「← 官网」按钮停在舞台左上角内侧
      const geo = await page.evaluate(() => {
        const btnEl = document.getElementById('site-back');
        const b = btnEl.getBoundingClientRect();
        const s = document.getElementById('stage-frame').getBoundingClientRect();
        return { vis: btnEl.classList.contains('is-visible'), bL: b.left, bR: b.right, bT: b.top, bB: b.bottom, sL: s.left, sR: s.right, sT: s.top, sB: s.bottom, sW: s.width, innerW: innerWidth };
      });
      check('桌面 1280×800：← 官网按钮停在舞台左上角内侧（左 +16 / 上 +10）且不出视口',
        geo.vis && geo.bL >= geo.sL + 8 && geo.bL <= geo.sL + 32 && geo.bT >= geo.sT + 4 && geo.bT <= geo.sT + 24 && geo.bR <= geo.sR - 8 && geo.bB <= geo.sB - 8 && geo.bL >= 0,
        JSON.stringify(geo));
      await ctx.close();
    }

    /* ============ 3. 回归：2560×1271 @75%（1920 物理像素） ============ */
    console.log('\n--- desktop 2560x1271 @0.75: back pill inside wide stage ---');
    {
      const { ctx, page } = await makePage(browser, errors, 'zoom75', { width: 2560, height: 1271, dpr: 0.75, touch: false });
      await page.goto(url, { waitUntil: 'domcontentloaded' });
      await waitTitle(page);
      const geo = await page.evaluate(() => {
        const btnEl = document.getElementById('site-back');
        const b = btnEl.getBoundingClientRect();
        const s = document.getElementById('stage-frame').getBoundingClientRect();
        return { vis: btnEl.classList.contains('is-visible'), bL: b.left, bR: b.right, bT: b.top, bB: b.bottom, sL: s.left, sR: s.right, sT: s.top, sB: s.bottom, sW: s.width, innerW: innerWidth };
      });
      const metaX = geo.sL + 126 * (geo.sW / 540);
      check('2560×1271 @75%：舞台宽 715px 时「← 官网」按钮停在舞台左上角内侧且不压 KARMAN 标语',
        geo.vis && geo.sW > 540 && geo.bL >= geo.sL + 8 && geo.bL <= geo.sL + 32 && geo.bT >= geo.sT + 4 && geo.bT <= geo.sT + 24 && geo.bR <= metaX - 8 && geo.bR <= geo.sR - 8 && geo.bL >= 0,
        `stageW=${geo.sW.toFixed(1)} stageL=${geo.sL.toFixed(1)} btn=${geo.bL.toFixed(1)},${geo.bT.toFixed(1)}..${geo.bR.toFixed(1)} metaX=${metaX.toFixed(1)}`);
      await page.screenshot({ path: path.join(OUT, 'desktop-2560x1271-75.png') });
      await ctx.close();
    }

    check('全流程无 JS 报错', errors.length === 0, errors.slice(0, 3).join(' | '));
  } finally {
    await browser.close();
    await server.httpServer.close();
  }

  const passed = results.filter((r) => r.pass).length;
  console.log(`\n===== title overlay QA SUMMARY: ${passed}/${results.length} passed =====`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
