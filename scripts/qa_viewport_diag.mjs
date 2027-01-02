#!/usr/bin/env node
/**
 * 「iOS 视口与黑条取证工具」QA（无头 Chrome · 390×844 · safe-area-bottom 34px）
 *
 * 覆盖：
 *  A. 标题页 · ?vpdebug=1 胶囊 → 打开面板 → JSON 全字段 / deltas / 取色 / 复制回退 / 三色参考线 + 画布青线 / 刷新 / 关闭清理
 *  B. 标题页 · 设置弹窗「视口取证 (iOS)」按钮触发
 *  C. 标题页 · 底部版本号连续 5 次点击触发（4 次不触发）
 *  D. 战斗页 · 胶囊可见且 stopPropagation 不触发 window 输入 / bottomHud & topHud & ParallaxBg 采样 / 参考线 + 青线 / 关闭清理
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
const SHOT_DIR = path.resolve('qa/viewport-diag');
fs.mkdirSync(SHOT_DIR, { recursive: true });

const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

const results = [];
const check = (name, cond, detail = '') => {
  results.push({ name, pass: !!cond, detail });
  console.log(`${cond ? 'PASS' : 'FAIL'} | ${name}${detail ? ` | ${detail}` : ''}`);
  if (!cond) process.exitCode = 1;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const R2 = (v) => Math.round(v * 100) / 100;
const near = (a, b, tol = 0.02) => Math.abs(a - b) <= tol;

async function makePage(browser, errors, tag, url) {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    userAgent: IPHONE_UA,
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${tag} pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/glBlitFramebufferANGLE|Blit feedback loop|GPU stall|GL Driver|WebGL: INVALID|WebGL warning/i.test(m.text())) {
      errors.push(`${tag} console: ${m.text()}`);
    }
  });
  const cdp = await ctx.newCDPSession(page);
  try {
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 47, bottom: 34, left: 0, right: 0 } });
  } catch (e) {
    console.log('safe-area override unavailable:', e.message);
  }
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  return { ctx, page };
}

const waitTitle = (page) => page.waitForFunction(() => {
  const g = window.__karmanGame;
  return !!g && g.scene.isActive('TitleScene') && !g.scene.isActive('GameScene');
}, null, { timeout: 30000 });

const waitHud = (page) => page.waitForFunction(() => {
  const g = window.__karmanGame;
  return !!g && g.scene.isActive('GameScene') && g.scene.isActive('HUDScene') && !!g.scene.getScene('HUDScene').state;
}, null, { timeout: 30000 });

async function waitColorResolved(page, timeout = 2500) {
  await page.waitForFunction(() => {
    const ta = document.querySelector('#kb-vp-panel textarea');
    if (!ta || !ta.value) return false;
    try {
      const j = JSON.parse(ta.value);
      return j && j.deltas && j.deltas.colorAtSampledBottom && j.deltas.colorAtSampledBottom !== 'pending';
    } catch { return false; }
  }, null, { timeout });
}

async function readSnapshot(page) {
  return page.evaluate(() => {
    const ta = document.querySelector('#kb-vp-panel textarea');
    return ta ? JSON.parse(ta.value) : null;
  });
}

function walkJson(value, trail, issues) {
  if (value === null || value === undefined) {
    issues.push(`${trail} is null/undefined`);
    return;
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) issues.push(`${trail} not finite: ${value}`);
    return;
  }
  if (typeof value === 'string') {
    if (value === '' && !/referrer$/.test(trail)) issues.push(`${trail} is empty string`);
    if (value.includes('NaN')) issues.push(`${trail} contains NaN`);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((v, i) => walkJson(v, `${trail}[${i}]`, issues));
    return;
  }
  if (typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) walkJson(v, trail ? `${trail}.${k}` : k, issues);
  }
}

function validateCommonJson(json, opts = {}) {
  const mobile = opts.mobile !== false;
  const issues = [];
  walkJson(json, '', issues);
  const env = json.environment || {};
  const disp = env.displayMode || {};
  const meta = json.meta || {};
  const units = meta.cssUnitsPx || {};
  const dom = json.dom || {};
  const ph = json.phaser || {};
  const d = json.deltas || {};

  const expect = (cond, msg) => { if (!cond) issues.push(msg); };

  expect(typeof env.userAgent === 'string' && env.userAgent.length > 10, 'environment.userAgent');
  expect(typeof env.platform === 'string' && env.platform.length > 0, 'environment.platform');
  expect(Number.isFinite(env.maxTouchPoints), 'environment.maxTouchPoints');
  expect(typeof env.isIOS === 'boolean', 'environment.isIOS');
  if (mobile) expect(env.isIOS === true, 'environment.isIOS should be true for iPhone UA');
  expect(typeof disp.standaloneMedia === 'boolean', 'displayMode.standaloneMedia');
  expect(typeof disp.fullscreenMedia === 'boolean', 'displayMode.fullscreenMedia');
  expect(typeof disp.navigatorStandalone === 'boolean', 'displayMode.navigatorStandalone');
  expect(typeof disp.htmlClasses === 'string' && disp.htmlClasses.includes('kb-game'), 'displayMode.htmlClasses');
  expect(/^\d+\.\d+\.\d+$/.test(env.appVersion || ''), 'environment.appVersion');
  expect(typeof env.locationHref === 'string' && env.locationHref.includes('vpdebug=1'), 'environment.locationHref');
  expect(typeof env.referrer === 'string', 'environment.referrer');
  expect(typeof env.hasSwController === 'boolean', 'environment.hasSwController');
  expect(!Number.isNaN(Date.parse(env.timestamp || '')), 'environment.timestamp ISO');

  expect((meta.metaViewport || '').includes('viewport-fit=cover'), 'meta.metaViewport');
  expect(meta.metaStatusBarStyle === 'black-translucent', 'meta.metaStatusBarStyle');
  expect(meta.metaThemeColor === '#02030c', 'meta.metaThemeColor');
  for (const k of ['100vh', '100svh', '100lvh', '100dvh', 'safeTop', 'safeRight', 'safeBottom', 'safeLeft', '--kb-vh', '--kb-game-h']) {
    expect(Number.isFinite(units[k]), `cssUnitsPx.${k} not finite`);
  }
  expect(units['100vh'] > 400 && units['100vh'] <= 900, `cssUnitsPx.100vh=${units['100vh']}`);
  expect(units['100dvh'] > 400 && units['100dvh'] <= 900, `cssUnitsPx.100dvh=${units['100dvh']}`);
  expect(units['100lvh'] > 400 && units['100lvh'] <= 900, `cssUnitsPx.100lvh=${units['100lvh']}`);
  expect(units['100svh'] > 400 && units['100svh'] <= 900, `cssUnitsPx.100svh=${units['100svh']}`);
  expect(units.safeBottom >= 0, `cssUnitsPx.safeBottom=${units.safeBottom}`);
  if (mobile) expect(units.safeBottom > 0, `cssUnitsPx.safeBottom=${units.safeBottom}`);
  expect(units['--kb-vh'] > 400, `cssUnitsPx.--kb-vh=${units['--kb-vh']}`);
  expect(units['--kb-game-h'] > 400, `cssUnitsPx.--kb-game-h=${units['--kb-game-h']}`);

  for (const k of ['width', 'height', 'availWidth', 'availHeight', 'colorDepth']) {
    expect(Number.isFinite(json.screen?.[k]) && json.screen[k] > 0, `screen.${k}`);
  }
  if (mobile) expect(json.devicePixelRatio === 3, `devicePixelRatio=${json.devicePixelRatio}`);
  else expect(json.devicePixelRatio > 0, `devicePixelRatio=${json.devicePixelRatio}`);
  expect(typeof json.orientation === 'string' && json.orientation.length > 0, 'orientation');
  for (const k of ['innerWidth', 'innerHeight', 'outerWidth', 'outerHeight', 'scrollX', 'scrollY']) {
    expect(Number.isFinite(json.window?.[k]), `window.${k}`);
  }
  for (const k of ['width', 'height', 'offsetTop', 'offsetLeft', 'pageTop', 'pageLeft', 'scale']) {
    expect(Number.isFinite(json.visualViewport?.[k]), `visualViewport.${k}`);
  }

  for (const key of ['html', 'body', 'stageFrame', 'gameContainer', 'canvas']) {
    const node = dom[key];
    expect(!!node && node.found === true, `dom.${key}.found`);
    if (!node) continue;
    expect(node.rect.width > 0 && node.rect.height > 0, `dom.${key}.rect size`);
    expect(Number.isFinite(node.clientWidth) && node.clientHeight > 0, `dom.${key}.client`);
    expect(Number.isFinite(node.scrollHeight) && node.scrollHeight >= node.clientHeight, `dom.${key}.scrollHeight`);
    for (const ck of ['position', 'top', 'bottom', 'height', 'minHeight', 'maxHeight', 'paddingTop', 'paddingBottom', 'marginBottom', 'transform', 'overflow', 'backgroundColor']) {
      expect(typeof node.computed?.[ck] === 'string' && node.computed[ck].length > 0, `dom.${key}.computed.${ck}`);
    }
  }
  expect(dom.canvas.attrWidth > 0 && dom.canvas.attrHeight > 0, 'dom.canvas attr dims');

  expect(ph.found === true, 'phaser.found');
  const sc = ph.scale || {};
  for (const k of ['width', 'height', 'scaleMode', 'autoCenter', 'zoom']) {
    expect(Number.isFinite(sc[k]), `phaser.scale.${k}`);
  }
  for (const k of ['gameSize', 'baseSize', 'displaySize', 'parentSize']) {
    expect(sc[k] && sc[k].width > 0 && sc[k].height > 0, `phaser.scale.${k}`);
  }
  expect(sc.canvasBounds && sc.canvasBounds.width > 0 && sc.canvasBounds.height > 0, 'phaser.scale.canvasBounds');
  expect(Array.isArray(ph.scenes) && ph.scenes.length > 0, 'phaser.scenes');
  expect(ph.cameras && Object.keys(ph.cameras).length > 0, 'phaser.cameras');
  for (const [key, cam] of Object.entries(ph.cameras || {})) {
    for (const k of ['x', 'y', 'width', 'height', 'zoom', 'scrollX', 'scrollY']) {
      expect(Number.isFinite(cam[k]), `phaser.cameras.${key}.${k}`);
    }
  }
  const bg = ph.background || {};
  expect(typeof bg.bgSource === 'string' && bg.bgSource.length > 0, 'phaser.background.bgSource');
  expect(Number.isFinite(bg.bgBottomGame) && Number.isFinite(bg.bgBottomCss), 'phaser.background bottoms');
  const c = bg.constants || {};
  for (const k of ['GAME_WIDTH', 'GAME_HEIGHT', 'BASE_HEIGHT', 'SAFE_TOP', 'SAFE_BOTTOM']) {
    expect(Number.isFinite(c[k]), `phaser.background.constants.${k}`);
  }

  // deltas cross-check against raw measurements
  const screenH = json.screen.height;
  const innerH = json.window.innerHeight;
  const sfB = dom.stageFrame.rect.bottom;
  const gcB = dom.gameContainer.rect.bottom;
  const cvB = dom.canvas.rect.bottom;
  const safeB = units.safeBottom;
  const expectDeltas = {
    screenH_minus_innerH: R2(screenH - innerH),
    screenH_minus_dvh: R2(screenH - units['100dvh']),
    screenH_minus_lvh: R2(screenH - units['100lvh']),
    screenH_minus_stageFrameBottom: R2(screenH - sfB),
    screenH_minus_containerBottom: R2(screenH - gcB),
    screenH_minus_canvasBottom: R2(screenH - cvB),
    innerH_minus_canvasBottom: R2(innerH - cvB),
    canvasBottom_minus_safeBottom: R2(cvB - safeB),
    bgBottom_minus_canvasBottom: R2(bg.bgBottomCss - cvB),
  };
  for (const [k, v] of Object.entries(expectDeltas)) {
    expect(Number.isFinite(d[k]), `deltas.${k} missing`);
    expect(near(d[k], v, 0.011), `deltas.${k}=${d[k]} expected ${v}`);
  }
  expect(typeof d.colorAtSampledBottom === 'string', 'deltas.colorAtSampledBottom type');
  expect(/^#[0-9a-f]{6}$/.test(d.colorAtSampledBottom || ''), `deltas.colorAtSampledBottom=${d.colorAtSampledBottom}`);
  const detail = d.colorAtSampledBottomDetail || {};
  expect(detail.readable === true && detail.method === 'phaser-snapshot', `color detail=${JSON.stringify(detail)}`);
  expect(Number.isFinite(detail.y) && detail.y === dom.canvas.attrHeight - 2, `color detail.y=${detail.y} attrHeight=${dom.canvas.attrHeight}`);
  expect(detail.rgba && detail.rgba.startsWith('rgba('), `color detail.rgba=${detail.rgba}`);
  expect(typeof json.stageFrame?.styleHeight === 'string' && json.stageFrame.styleHeight.length > 0, 'stageFrame.styleHeight');
  expect(typeof json.stageFrame?.inlineHeight === 'string' && json.stageFrame.inlineHeight.length > 0, 'stageFrame.inlineHeight');
  expect(typeof json.isClippedByBody === 'boolean', 'isClippedByBody type');
  expect(json.isClippedByBody === false, `isClippedByBody=${json.isClippedByBody}`);
  return { issues, expectDeltas };
}

async function collectGuideState(page) {
  return page.evaluate(() => {
    const g = window.__karmanGame;
    const root = document.getElementById('kb-vp-guides');
    const lines = root ? [...root.querySelectorAll('.kb-vp-guide')].map((el) => {
      const cs = getComputedStyle(el);
      const tag = el.querySelector('span');
      const r = el.getBoundingClientRect();
      return {
        guide: el.dataset.guide,
        bg: cs.backgroundColor,
        pointerEvents: cs.pointerEvents,
        top: r.top,
        left: r.left,
        width: r.width,
        height: r.height,
        label: tag ? tag.textContent : '',
      };
    }) : [];
    const rootPe = root ? getComputedStyle(root).pointerEvents : null;
    const rects = {};
    for (const [key, sel] of [['stageFrame', '#stage-frame'], ['gameContainer', '#game-container'], ['canvas', '#game-container canvas']]) {
      const el = document.querySelector(sel);
      const r = el.getBoundingClientRect();
      rects[key] = { bottom: r.bottom, left: r.left, width: r.width };
    }
    let cyan = null;
    for (const s of g.scene.getScenes(true)) {
      const list = s.children?.list || [];
      const obj = list.find((c) => c && c.name === 'kb-vp-canvas-line');
      if (obj) {
        cyan = { scene: s.sys.settings.key, x: obj.x, y: obj.y, width: obj.width, height: obj.height, fillColor: obj.fillColor, visible: obj.visible, depth: obj.depth };
        break;
      }
    }
    return { hasRoot: !!root, rootPe, lines, rects, cyan, scaleH: g.scale.height, scaleW: g.scale.width };
  });
}

async function analyzeCyanAtBottom(page, buffer) {
  return page.evaluate(async (b64) => {
    const im = new Image();
    im.src = 'data:image/png;base64,' + b64;
    await im.decode();
    const c = document.createElement('canvas');
    c.width = im.width; c.height = im.height;
    const x = c.getContext('2d');
    x.drawImage(im, 0, 0);
    const rect = document.querySelector('#game-container canvas').getBoundingClientRect();
    const dpr = im.width / window.innerWidth;
    const y0 = Math.max(0, Math.floor((rect.bottom - 6) * dpr));
    const y1 = Math.min(im.height, Math.ceil(rect.bottom * dpr));
    const img = x.getImageData(0, y0, im.width, Math.max(1, y1 - y0));
    let cyan = 0, total = 0, maxRowRatio = 0;
    const rows = img.height;
    for (let ry = 0; ry < rows; ry++) {
      let rowCyan = 0;
      for (let rx = 0; rx < im.width; rx++) {
        const i = (ry * im.width + rx) * 4;
        const r = img.data[i], g = img.data[i + 1], b = img.data[i + 2];
        total++;
        if (r < 70 && g > 100 && b > 100 && Math.abs(g - b) < 30) { cyan++; rowCyan++; }
      }
      maxRowRatio = Math.max(maxRowRatio, rowCyan / im.width);
    }
    return { cyan, total, ratio: cyan / Math.max(1, total), maxRowRatio, dpr, rectBottom: rect.bottom, imgH: im.height };
  }, buffer.toString('base64'));
}

async function runStandalone(browser, base, errors) {
  /* ============ F. iOS standalone simulation: 428×926 physical screen, layout innerHeight=879 ============ */
  {
    const ctx = await browser.newContext({
      viewport: { width: 428, height: 879 }, // layout viewport / 100dvh == 879, like iOS standalone
      deviceScaleFactor: 3,
      isMobile: true,
      hasTouch: true,
      userAgent: IPHONE_UA,
    });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`F-standalone pageerror: ${e.message}`));
    page.on('console', (m) => {
      if (m.type() === 'error' && !/glBlitFramebufferANGLE|Blit feedback loop|GPU stall|GL Driver|WebGL: INVALID|WebGL warning/i.test(m.text())) {
        errors.push(`F-standalone console: ${m.text()}`);
      }
    });
    // Emulate iOS Home-Screen PWA: navigator.standalone + physical screen 428×926
    await page.addInitScript(() => {
      const def = (target, prop, value) => {
        try { Object.defineProperty(target, prop, { configurable: true, get: () => value }); } catch { /* ignore */ }
      };
      def(Navigator.prototype, 'standalone', true);
      def(Screen.prototype, 'width', 428);
      def(Screen.prototype, 'height', 926);
      def(Screen.prototype, 'availWidth', 428);
      def(Screen.prototype, 'availHeight', 926);
    });
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 47, bottom: 34, left: 0, right: 0 } });
    await page.goto(`${base}/?play=1&debug=1&splash=0&vpdebug=1`, { waitUntil: 'domcontentloaded' });
    await waitTitle(page);
    await sleep(800);

    const layout = await page.evaluate(() => {
      const html = document.documentElement;
      const body = document.body;
      const hr = html.getBoundingClientRect();
      const br = body.getBoundingClientRect();
      const csH = getComputedStyle(html);
      const csB = getComputedStyle(body);
      const sf = document.getElementById('stage-frame');
      const gc = document.getElementById('game-container');
      const cv = document.querySelector('#game-container canvas');
      const probe = document.createElement('div');
      probe.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:var(--kb-game-h,0px);visibility:hidden;pointer-events:none;';
      document.body.appendChild(probe);
      const gameH = probe.getBoundingClientRect().height;
      const vhVar = csH.getPropertyValue('--kb-vh').trim();
      const gameHVar = csH.getPropertyValue('--kb-game-h').trim();
      probe.remove();
      const sfR = sf.getBoundingClientRect();
      const gcR = gc.getBoundingClientRect();
      const cvR = cv.getBoundingClientRect();
      return {
        htmlClass: html.className,
        bodyClass: body.className,
        inner: { w: innerWidth, h: innerHeight },
        screen: { w: screen.width, h: screen.height },
        html: { bottom: hr.bottom, height: hr.height, cssHeight: csH.height, minHeight: csH.minHeight, overflow: csH.overflow, bg: csH.backgroundColor },
        body: { bottom: br.bottom, height: br.height, cssHeight: csB.height, minHeight: csB.minHeight, overflow: csB.overflow, bg: csB.backgroundColor },
        gameH, vhVar, gameHVar,
        stage: { top: sfR.top, left: sfR.left, width: sfR.width, height: sfR.height, bottom: sfR.bottom, position: getComputedStyle(sf).position, transform: getComputedStyle(sf).transform, touchAction: getComputedStyle(sf).touchAction, overflow: getComputedStyle(sf).overflow },
        gc: { bottom: gcR.bottom, height: gcR.height, position: getComputedStyle(gc).position, touchAction: getComputedStyle(gc).touchAction, overflow: getComputedStyle(gc).overflow },
        canvas: { bottom: cvR.bottom, height: cvR.height },
      };
    });
    check('F1 环境模拟成立：innerHeight=879 / screen=428×926 / html.ios-standalone.kb-game',
      layout.inner.h === 879 && layout.screen.h === 926 && layout.htmlClass.includes('ios-standalone') && layout.htmlClass.includes('kb-game') && layout.bodyClass.includes('kb-game'),
      JSON.stringify({ inner: layout.inner, screen: layout.screen, htmlClass: layout.htmlClass, bodyClass: layout.bodyClass }));
    check('F2 html/body 不再用 height:100%(879px) 截断：rect.bottom=926 / overflow:visible',
      near(layout.html.bottom, 926, 0.05) && near(layout.body.bottom, 926, 0.05)
      && layout.html.cssHeight === '926px' && layout.body.cssHeight === '926px'
      && layout.html.overflow === 'visible' && layout.body.overflow === 'visible'
      && layout.html.minHeight === '879px' && layout.body.minHeight === '879px',
      JSON.stringify({ html: layout.html, body: layout.body }));
    check('F3 --kb-vh 与 --kb-game-h 实测均为 926px（不再 879 / 913）',
      layout.vhVar === '926px' && near(layout.gameH, 926, 0.05) && layout.gameHVar === '926px',
      JSON.stringify({ vhVar: layout.vhVar, gameHVar: layout.gameHVar, gameH: layout.gameH }));
    check('F4 #stage-frame / #game-container / canvas 全部覆盖到 926px，移动端无 translateZ 合成框',
      near(layout.stage.bottom, 926, 0.05) && near(layout.stage.height, 926, 0.05)
      && near(layout.gc.bottom, 926, 0.05) && near(layout.canvas.bottom, 926, 0.05)
      && layout.stage.position === 'fixed' && layout.stage.top === 0 && layout.stage.left === 0 && near(layout.stage.width, 428, 0.05)
      && layout.stage.transform === 'none' && layout.stage.touchAction === 'none' && layout.stage.overflow === 'hidden'
      && layout.gc.position === 'fixed' && layout.gc.touchAction === 'none' && layout.gc.overflow === 'hidden',
      JSON.stringify({ stage: layout.stage, gc: layout.gc, canvas: layout.canvas }));
    check('F5 html/body 背景兜底仍为 #02030c', layout.html.bg === 'rgb(2, 3, 12)' && layout.body.bg === 'rgb(2, 3, 12)', `${layout.html.bg} / ${layout.body.bg}`);

    // open diagnostics and verify the JSON reflects the fix
    await page.locator('#kb-vp-capsule').click();
    await sleep(250);
    check('F6 standalone 下胶囊可打开取证面板', await page.evaluate(() => !!document.getElementById('kb-vp-panel') && window.__kbVpDiag?.isOpen() === true));
    await waitColorResolved(page);
    await sleep(80);
    const json = await readSnapshot(page);
    const { issues } = validateCommonJson(json);
    check('F7 standalone 取证 JSON 全字段有效、无 NaN、deltas 吻合', issues.length === 0, issues.slice(0, 5).join(' || '));
    check('F8 诊断 JSON 新增字段：stageFrame.styleHeight=926px / isClippedByBody=false',
      json.stageFrame.styleHeight === '926px' && json.isClippedByBody === false
      && json.dom.html.rect.bottom === 926 && json.dom.body.rect.bottom === 926 && json.dom.canvas.rect.bottom === 926,
      JSON.stringify({ stageFrame: json.stageFrame, isClippedByBody: json.isClippedByBody, html: json.dom.html.rect, body: json.dom.body.rect, canvas: json.dom.canvas.rect }));
    check('F9 standalone 实测值符合真机铁证：100dvh=879 / --kb-vh=926 / --kb-game-h=926 / screenH-innerH=47 / innerH-canvasBottom=-47',
      json.screen.height === 926 && json.window.innerHeight === 879
      && json.meta.cssUnitsPx['100dvh'] === 879 && json.meta.cssUnitsPx['--kb-vh'] === 926 && json.meta.cssUnitsPx['--kb-game-h'] === 926
      && json.deltas.screenH_minus_innerH === 47 && json.deltas.screenH_minus_canvasBottom === 0 && json.deltas.innerH_minus_canvasBottom === -47,
      JSON.stringify({ screen: json.screen.height, innerH: json.window.innerHeight, units: json.meta.cssUnitsPx, deltas: json.deltas }));
    await page.screenshot({ path: path.join(SHOT_DIR, 'F-standalone-panel.png') });
    await page.locator('#kb-vp-panel .kb-vp-x').click();
    await sleep(120);
    await ctx.close();
  }

  /* ============ G. desktop 1280×800 centered 540:960 card regression ============ */
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2, isMobile: false, hasTouch: false });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`G-desktop pageerror: ${e.message}`));
    page.on('console', (m) => {
      if (m.type() === 'error' && !/glBlitFramebufferANGLE|Blit feedback loop|GPU stall|GL Driver|WebGL: INVALID|WebGL warning/i.test(m.text())) {
        errors.push(`G-desktop console: ${m.text()}`);
      }
    });
    await page.goto(`${base}/?play=1&debug=1&splash=0&vpdebug=1`, { waitUntil: 'domcontentloaded' });
    await waitTitle(page);
    await sleep(700);
    const d = await page.evaluate(() => {
      const sf = document.getElementById('stage-frame');
      const gc = document.getElementById('game-container');
      const cv = document.querySelector('#game-container canvas');
      const sfR = sf.getBoundingClientRect();
      const gcR = gc.getBoundingClientRect();
      const cvR = cv.getBoundingClientRect();
      const csS = getComputedStyle(sf);
      const html = document.documentElement;
      const body = document.body;
      return {
        htmlClass: html.className, bodyClass: body.className,
        htmlOverflow: getComputedStyle(html).overflow, bodyOverflow: getComputedStyle(body).overflow,
        stage: { top: sfR.top, left: sfR.left, width: sfR.width, height: sfR.height, bottom: sfR.bottom, position: csS.position, transform: csS.transform, radius: csS.borderRadius },
        gc: { top: gcR.top, left: gcR.left, width: gcR.width, height: gcR.height, bottom: gcR.bottom },
        canvas: { top: cvR.top, left: cvR.left, width: cvR.width, height: cvR.height, bottom: cvR.bottom },
        scroll: { x: window.scrollX, y: window.scrollY, sw: document.documentElement.scrollWidth, sh: document.documentElement.scrollHeight, iw: innerWidth, ih: innerHeight },
      };
    });
    check('G1 桌面 1280×800 保持 540:960 居中卡片（450×800，圆角 20px，translateZ 含块）',
      !d.htmlClass.includes('ios-standalone') && d.stage.position === 'relative' && d.stage.transform !== 'none'
      && near(d.stage.width, 450, 0.1) && near(d.stage.height, 800, 0.1) && near(d.stage.left, 415, 0.1) && near(d.stage.top, 0, 0.1) && d.stage.radius === '20px',
      JSON.stringify(d.stage));
    check('G2 桌面 #game-container 与画布仍填满卡片内框（1px 边框内 448×798）、无滚动条异常',
      near(d.gc.left, d.stage.left + 1, 0.1) && near(d.gc.top, d.stage.top + 1, 0.1) && near(d.gc.width, d.stage.width - 2, 0.1) && near(d.gc.height, d.stage.height - 2, 0.1)
      && near(d.canvas.height, d.stage.height - 2, 0.1) && near(d.canvas.bottom, 799, 0.1)
      && d.htmlOverflow === 'hidden' && d.bodyOverflow === 'hidden'
      && d.scroll.x === 0 && d.scroll.y === 0 && d.scroll.sw <= d.scroll.iw && d.scroll.sh <= d.scroll.ih + 1,
      JSON.stringify({ gc: d.gc, canvas: d.canvas, scroll: d.scroll, htmlOverflow: d.htmlOverflow, bodyOverflow: d.bodyOverflow }));
    // diagnostics JSON on desktop
    await page.locator('#kb-vp-capsule').click();
    await sleep(250);
    await waitColorResolved(page);
    await sleep(80);
    const json = await readSnapshot(page);
    const { issues } = validateCommonJson(json, { mobile: false });
    check('G3 桌面取证 JSON 有效：stageFrame.styleHeight=800px / isClippedByBody=false / transform 保留',
      issues.length === 0 && json.stageFrame.styleHeight === '800px' && json.isClippedByBody === false && json.dom.stageFrame.computed.transform !== 'none',
      JSON.stringify({ issues: issues.slice(0, 3), stageFrame: json.stageFrame, transform: json.dom.stageFrame.computed.transform }));
    await page.locator('#kb-vp-panel .kb-vp-x').click();
    await sleep(100);
    await ctx.close();
  }

  /* ============ H. landing site body.kb-site scrolling regression ============ */
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, userAgent: IPHONE_UA });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`H-site pageerror: ${e.message}`));
    page.on('console', (m) => {
      if (m.type() === 'error' && !/glBlitFramebufferANGLE|Blit feedback loop|GPU stall|GL Driver|WebGL: INVALID|WebGL warning/i.test(m.text())) {
        errors.push(`H-site console: ${m.text()}`);
      }
    });
    await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => {
      const r = document.getElementById('site-root');
      return !!r && !r.hidden && document.body.classList.contains('kb-site');
    }, null, { timeout: 20000 });
    await sleep(600);
    const s = await page.evaluate(() => {
      const html = document.documentElement;
      const body = document.body;
      const csB = getComputedStyle(body);
      const csH = getComputedStyle(html);
      const before = body.scrollTop;
      body.scrollTop = 420;
      const after = body.scrollTop;
      body.scrollTop = 0;
      return {
        htmlClass: html.className, bodyClass: body.className,
        bodyOverflowY: csB.overflowY, bodyOverflowX: csB.overflowX, bodyHeight: csB.height, bodyBg: csB.backgroundColor,
        htmlHeight: csH.height, htmlOverflow: csH.overflow,
        clientH: body.clientHeight, scrollH: body.scrollHeight,
        before, after,
        sw: body.scrollWidth, cw: body.clientWidth, iw: innerWidth,
        siteHidden: document.getElementById('site-root').hidden,
      };
    });
    check('H1 官网 body.kb-site 保持内部滚动（overflow-y:auto，可滚动，高度/背景未被 standalone 规则影响）',
      s.bodyClass.includes('kb-site') && !s.bodyClass.includes('kb-game') && !s.htmlClass.includes('kb-game')
      && s.bodyOverflowY === 'auto' && s.bodyOverflowX === 'hidden'
      && s.bodyHeight === '844px' && s.htmlHeight === '844px'
      && s.bodyBg === 'rgb(2, 3, 12)' && s.scrollH > s.clientH && s.after > 100 && s.siteHidden === false,
      JSON.stringify(s));
    check('H2 官网无横向滚动条异常', s.sw <= s.cw && s.sw <= s.iw + 1, JSON.stringify({ sw: s.sw, cw: s.cw, iw: s.iw }));
    await ctx.close();
  }
}

async function runTitle() {
  const errors = [];
  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const server = await preview({ preview: { port: PORT, host: '127.0.0.1', strictPort: true }, logLevel: 'error' });
  const base = `http://127.0.0.1:${PORT}`;
  try {
    /* ============ A. ?vpdebug=1 capsule → panel → JSON / copy / guides / close ============ */
    {
      const { ctx, page } = await makePage(browser, errors, 'A-title', `${base}/?play=1&debug=1&splash=0&vpdebug=1`);
      await waitTitle(page);
      await sleep(700);

      const capsule = await page.evaluate(() => {
        const b = document.getElementById('kb-vp-capsule');
        if (!b) return null;
        const r = b.getBoundingClientRect();
        const cs = getComputedStyle(b);
        return { text: b.textContent, display: cs.display, opacity: parseFloat(cs.opacity), w: r.width, h: r.height, z: cs.zIndex };
      });
      check('A1 ?vpdebug=1 胶囊自动浮现（极小、半透明、可见）', !!capsule && capsule.text === 'VP' && capsule.display !== 'none' && capsule.opacity > 0 && capsule.opacity <= 0.6 && capsule.w <= 34 && capsule.h <= 44, JSON.stringify(capsule));

      await page.locator('#kb-vp-capsule').click();
      await sleep(250);
      const opened = await page.evaluate(() => ({
        panel: !!document.getElementById('kb-vp-panel'),
        capsuleDisplay: getComputedStyle(document.getElementById('kb-vp-capsule')).display,
        apiOpen: window.__kbVpDiag?.isOpen(),
        bodyClass: document.body.classList.contains('kb-vp-open'),
        cardOverflow: getComputedStyle(document.querySelector('#kb-vp-panel .kb-vp-card')).overflowY,
        touchAction: getComputedStyle(document.getElementById('kb-vp-panel')).touchAction,
      }));
      check('A2 胶囊点击打开取证面板（纯 HTML/CSS 覆盖层，面板可滚动）', opened.panel && opened.apiOpen === true && opened.bodyClass && opened.capsuleDisplay === 'none' && opened.cardOverflow === 'auto' && opened.touchAction === 'manipulation', JSON.stringify(opened));

      await waitColorResolved(page);
      await sleep(80);
      const json = await readSnapshot(page);
      const { issues, expectDeltas } = validateCommonJson(json);
      check('A3 取证 JSON 全字段非空、无 NaN、deltas 公式全部吻合', issues.length === 0, issues.slice(0, 6).join(' || '));
      check('A3b 模拟 safe-area-inset-bottom=34px 被实测（cssUnitsPx.safeBottom）', json.meta.cssUnitsPx.safeBottom === 34, `safeBottom=${json.meta.cssUnitsPx.safeBottom}, safeTop=${json.meta.cssUnitsPx.safeTop}`);
      check('A3c 标题页背景覆盖到底（bgBottom_minus_canvasBottom≈0）', Math.abs(json.deltas.bgBottom_minus_canvasBottom) <= 1.5 && json.phaser.background.titleBg.found === true && json.phaser.background.bgSource === 'titleBg', `delta=${json.deltas.bgBottom_minus_canvasBottom} bg=${JSON.stringify(json.phaser.background.titleBg)}`);
      check('A3d 标题页 canvas 底边触及视口底部 / -safeBottom 差值合理', Math.abs(json.deltas.innerH_minus_canvasBottom) <= 1.5 && near(json.deltas.canvasBottom_minus_safeBottom, R2(json.dom.canvas.rect.bottom - 34), 0.02), `innerH-canvas=${json.deltas.innerH_minus_canvasBottom}, canvas-safeB=${json.deltas.canvasBottom_minus_safeBottom}`);
      check('A3e 画布底边取色可读（Phaser 帧内 readPixels，非 pending）', json.deltas.colorAtSampledBottom !== 'pending' && json.deltas.colorAtSampledBottom !== 'unreadable' && json.deltas.colorAtSampledBottomDetail.method === 'phaser-snapshot', `color=${json.deltas.colorAtSampledBottom} detail=${JSON.stringify(json.deltas.colorAtSampledBottomDetail)}`);
      await page.screenshot({ path: path.join(SHOT_DIR, 'A-title-panel.png') });

      // ---- copy fallback: force navigator.clipboard.writeText rejection ----
      await page.evaluate(() => {
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: { writeText: () => Promise.reject(new Error('denied by test')) },
        });
      });
      await page.locator('#kb-vp-panel [data-vp-act="copy"]').click();
      await sleep(350);
      const fallback = await page.evaluate(() => {
        const ta = document.querySelector('#kb-vp-panel textarea');
        const status = document.querySelector('#kb-vp-panel [data-vp-role="status"]')?.textContent || '';
        return { status, selStart: ta.selectionStart, selEnd: ta.selectionEnd, len: ta.value.length, readOnly: ta.readOnly, active: document.activeElement === ta };
      });
      check('A4 复制失败时自动全选 textarea 并提示“长按全选复制”', fallback.status.includes('长按全选复制') && fallback.selStart === 0 && fallback.selEnd === fallback.len && fallback.len > 500 && fallback.readOnly === true, JSON.stringify({ status: fallback.status, selStart: fallback.selStart, selEnd: fallback.selEnd, len: fallback.len, readOnly: fallback.readOnly }));

      // ---- copy success path (stubbed clipboard to verify writeText JSON) ----
      await page.evaluate(() => {
        window.__copiedText = '';
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: { writeText: (t) => { window.__copiedText = t; return Promise.resolve(); } },
        });
      });
      await page.locator('#kb-vp-panel [data-vp-act="copy"]').click();
      await sleep(220);
      const copyOk = await page.evaluate(() => {
        const status = document.querySelector('#kb-vp-panel [data-vp-role="status"]')?.textContent || '';
        let parsed = null;
        try { parsed = JSON.parse(window.__copiedText); } catch { parsed = null; }
        return { status, len: (window.__copiedText || '').length, hasDeltas: !!(parsed && parsed.deltas && parsed.phaser && parsed.dom) };
      });
      check('A5 优先 navigator.clipboard.writeText 复制完整 JSON', copyOk.status.includes('已复制') && copyOk.len > 500 && copyOk.hasDeltas, JSON.stringify(copyOk));

      // ---- guides on ----
      await page.locator('#kb-vp-panel [data-vp-act="guides"]').click();
      await sleep(200);
      const guides = await collectGuideState(page);
      const lineBy = (k) => guides.lines.find((l) => l.guide === k);
      const gFrame = lineBy('stageFrame'), gCont = lineBy('gameContainer'), gCanvas = lineBy('canvas');
      const colorsOk = gFrame?.bg === 'rgb(43, 255, 106)' && gCont?.bg === 'rgb(255, 51, 72)' && gCanvas?.bg === 'rgb(255, 79, 216)';
      const peOk = guides.rootPe === 'none' && guides.lines.every((l) => l.pointerEvents === 'none');
      const posOk = !!gFrame && near(gFrame.top, guides.rects.stageFrame.bottom - 1, 0.06)
        && !!gCont && near(gCont.top, guides.rects.gameContainer.bottom - 1, 0.06)
        && !!gCanvas && near(gCanvas.top, guides.rects.canvas.bottom - 1, 0.06);
      const labelsOk = guides.lines.every((l) => l.label.includes('底边') && /\d/.test(l.label));
      check('A6 三色参考线：颜色/位置/标签/pointer-events:none 全部正确', guides.hasRoot && guides.lines.length === 3 && colorsOk && peOk && posOk && labelsOk, JSON.stringify(guides.lines.map((l) => ({ g: l.guide, bg: l.bg, top: l.top, left: l.left, w: l.width, label: l.label }))) + ` rects=${JSON.stringify(guides.rects)}`);

      const cyanOk = guides.cyan
        && guides.cyan.visible === true
        && guides.cyan.y === guides.scaleH - 2
        && guides.cyan.height === 3
        && guides.cyan.width === guides.scaleW
        && guides.cyan.fillColor === 0x00ffff;
      check('A7 Phaser 画布底部绘制青色 3px 像素线（y = scale.height - 2）', !!cyanOk, JSON.stringify(guides.cyan) + ` scaleH=${guides.scaleH}`);

      const btnLabel = await page.locator('#kb-vp-panel [data-vp-act="guides"]').textContent();
      check('A8 参考线开关按钮状态文案切换为“开”', btnLabel.includes('开') && btnLabel.includes('三色底边参考线'), btnLabel);

      const shot = await page.screenshot({ path: path.join(SHOT_DIR, 'A-title-guides.png') });
      const cyanPx = await analyzeCyanAtBottom(page, shot);
      check('A9 截图像素验证：画布最底部出现贯穿宽度的青色线', cyanPx.maxRowRatio > 0.5, JSON.stringify(cyanPx));

      // ---- refresh while guides on must not sample the cyan overlay as bottom color ----
      const beforeTs = json.environment.timestamp;
      await sleep(30);
      await page.locator('#kb-vp-panel [data-vp-act="refresh"]').click();
      await sleep(120);
      await waitColorResolved(page);
      await sleep(120);
      const refreshed = await readSnapshot(page);
      const afterColor = refreshed.deltas.colorAtSampledBottom;
      const guidesAfterRefresh = await collectGuideState(page);
      check('A10 刷新采样：时间戳更新、底边取色不被青色参考线污染、青线恢复显示', refreshed.environment.timestamp !== beforeTs && /^#[0-9a-f]{6}$/.test(afterColor) && afterColor !== '#00ffff' && guidesAfterRefresh.cyan && guidesAfterRefresh.cyan.visible === true, `color=${afterColor} tsChanged=${refreshed.environment.timestamp !== beforeTs} cyanVisible=${guidesAfterRefresh.cyan?.visible}`);

      // ---- guides off -> fully removed ----
      await page.locator('#kb-vp-panel [data-vp-act="guides"]').click();
      await sleep(120);
      const off = await page.evaluate(() => {
        const g = window.__karmanGame;
        let cyan = null;
        for (const s of g.scene.getScenes(true)) {
          const obj = (s.children?.list || []).find((c) => c && c.name === 'kb-vp-canvas-line');
          if (obj) cyan = s.sys.settings.key;
        }
        return { guides: !!document.getElementById('kb-vp-guides'), cyan };
      });
      check('A11 关闭参考线：3 条 DOM 线与画布青线完全清除', off.guides === false && off.cyan === null, JSON.stringify(off));

      // ---- toggle back on then close panel: everything cleared ----
      await page.locator('#kb-vp-panel [data-vp-act="guides"]').click();
      await sleep(100);
      await page.locator('#kb-vp-panel .kb-vp-x').click();
      await sleep(150);
      const closed = await page.evaluate(() => {
        const g = window.__karmanGame;
        let cyan = null;
        for (const s of g.scene.getScenes(true)) {
          const obj = (s.children?.list || []).find((c) => c && c.name === 'kb-vp-canvas-line');
          if (obj) cyan = s.sys.settings.key;
        }
        const cap = document.getElementById('kb-vp-capsule');
        return {
          panel: !!document.getElementById('kb-vp-panel'),
          guides: !!document.getElementById('kb-vp-guides'),
          cyan,
          bodyClass: document.body.classList.contains('kb-vp-open'),
          capsuleDisplay: cap ? getComputedStyle(cap).display : null,
          apiOpen: window.__kbVpDiag?.isOpen(),
        };
      });
      check('A12 关闭面板：面板/参考线/青线/状态类全部清除，胶囊恢复', closed.panel === false && closed.guides === false && closed.cyan === null && closed.bodyClass === false && closed.capsuleDisplay === 'flex' && closed.apiOpen === false, JSON.stringify(closed));

      // ---- settings modal entry ----
      await page.evaluate(() => window.__karmanGame.scene.getScene('TitleScene').openSettings());
      await sleep(450);
      const vpBtn = page.locator('#kb-layer-title-settings [data-act="set-vpdiag"]');
      const btnInfo = await vpBtn.evaluate((el) => ({ text: el.textContent.trim(), h: el.getBoundingClientRect().height, visible: el.getBoundingClientRect().width > 0 }));
      check('B1 设置弹窗内存在显眼按钮「视口取证 (iOS)」', (await vpBtn.count()) === 1 && btnInfo.text === '视口取证 (iOS)' && btnInfo.visible && btnInfo.h >= 36, JSON.stringify(btnInfo));
      await vpBtn.click();
      await sleep(350);
      const viaSettings = await page.evaluate(() => ({ panel: !!document.getElementById('kb-vp-panel'), open: window.__kbVpDiag?.isOpen() }));
      check('B2 设置弹窗按钮可打开取证面板', viaSettings.panel && viaSettings.open === true, JSON.stringify(viaSettings));
      await waitColorResolved(page);
      await page.locator('#kb-vp-panel .kb-vp-x').click();
      await sleep(120);
      await page.evaluate(() => window.__karmanGame.scene.getScene('TitleScene').closeSettings());
      await sleep(200);

      // ---- 5 taps on footer version ----
      const tapPoint = await page.evaluate(() => {
        const g = window.__karmanGame;
        const ts = g.scene.getScene('TitleScene');
        const canvas = document.querySelector('#game-container canvas').getBoundingClientRect();
        const scale = canvas.width / 540;
        return { x: canvas.left + 270 * scale, y: canvas.top + ((ts.contentWrap?.y ?? 0) + 852) * scale };
      });
      for (let i = 0; i < 4; i++) {
        await page.touchscreen.tap(tapPoint.x, tapPoint.y);
        await sleep(90);
      }
      await sleep(200);
      const after4 = await page.evaluate(() => !!document.getElementById('kb-vp-panel'));
      check('C1 底部版本号连续点击 4 次不触发', after4 === false);

      await page.touchscreen.tap(tapPoint.x, tapPoint.y);
      await sleep(350);
      const after5 = await page.evaluate(() => ({ panel: !!document.getElementById('kb-vp-panel'), open: window.__kbVpDiag?.isOpen() }));
      check('C2 底部版本号第 5 次点击触发取证面板', after5.panel && after5.open === true, JSON.stringify(after5));
      await waitColorResolved(page);
      const json5 = await readSnapshot(page);
      const issues5 = validateCommonJson(json5).issues;
      check('C3 5 连击打开后的 JSON 同样完整有效', issues5.length === 0, issues5.slice(0, 4).join(' || '));
      await page.locator('#kb-vp-panel .kb-vp-x').click();
      await sleep(120);

      // ---- tap spacing reset: long pause then 1 tap must not open ----
      await sleep(1600);
      await page.touchscreen.tap(tapPoint.x, tapPoint.y);
      await sleep(200);
      const afterPause = await page.evaluate(() => !!document.getElementById('kb-vp-panel'));
      check('C4 超过 1.4s 间隔后连击计数重置（单次点击不误触）', afterPause === false);

      await ctx.close();
    }

    /* ============ D. battle page ============ */
    {
      const { ctx, page } = await makePage(browser, errors, 'D-battle', `${base}/?auto=1&mode=campaign&stage=0&preset=min15&debug=1&vpdebug=1`);
      await waitHud(page);
      await sleep(1100);

      const cap = await page.evaluate(() => {
        const b = document.getElementById('kb-vp-capsule');
        if (!b) return null;
        const r = b.getBoundingClientRect();
        const cs = getComputedStyle(b);
        return { display: cs.display, opacity: parseFloat(cs.opacity), w: r.width, h: r.height };
      });
      const hudLeft = await page.evaluate(() => {
        const g = window.__karmanGame;
        const hud = g.scene.getScene('HUDScene');
        const canvas = document.querySelector('#game-container canvas').getBoundingClientRect();
        const scale = canvas.width / g.scale.width;
        const bounds = hud.scoreText.getBounds();
        return { leftCss: canvas.left + bounds.x * scale, scoreX: hud.scoreText.x, scale };
      });
      check('D0 战斗 HUD 左上角安全左边距 ≥12px（SCORE 不贴边）', hudLeft.leftCss >= 12, JSON.stringify(hudLeft));
      check('D1 战斗页 ?vpdebug=1 胶囊依然可见', !!cap && cap.display === 'flex' && cap.opacity > 0 && cap.opacity <= 0.6 && cap.w <= 34, JSON.stringify(cap));

      // count window-level pointer/touch/mouse events while clicking capsule
      await page.evaluate(() => {
        window.__winInput = { pointerdown: 0, touchstart: 0, mousedown: 0, pointerup: 0 };
        for (const t of Object.keys(window.__winInput)) {
          window.addEventListener(t, () => { window.__winInput[t] += 1; });
        }
      });
      const beforePos = await page.evaluate(() => {
        const gs = window.__karmanGame.scene.getScene('GameScene');
        return { x: gs.player.x, y: gs.player.y };
      });
      await page.locator('#kb-vp-capsule').click();
      await sleep(350);
      const battleOpen = await page.evaluate(() => ({
        panel: !!document.getElementById('kb-vp-panel'),
        winInput: window.__winInput,
        open: window.__kbVpDiag?.isOpen(),
      }));
      const stopped = Object.values(battleOpen.winInput).every((v) => v === 0);
      check('D2 胶囊点击打开面板，且事件 stopPropagation 不泄漏到 window（不误拖拽战机）', battleOpen.panel && battleOpen.open === true && stopped, JSON.stringify(battleOpen));
      const afterPos = await page.evaluate(() => {
        const gs = window.__karmanGame.scene.getScene('GameScene');
        return { x: gs.player.x, y: gs.player.y };
      });
      check('D2b 点击胶囊期间战机位置未因误拖拽变化', Math.abs(afterPos.x - beforePos.x) < 1 && Math.abs(afterPos.y - beforePos.y) < 1, `before=${JSON.stringify(beforePos)} after=${JSON.stringify(afterPos)}`);

      await waitColorResolved(page);
      await sleep(100);
      const json = await readSnapshot(page);
      const { issues } = validateCommonJson(json);
      check('D3 战斗页取证 JSON 全字段非空、无 NaN、deltas 公式全部吻合', issues.length === 0, issues.slice(0, 6).join(' || '));
      check('D4 战斗页矩阵：GameScene + HUDScene 活跃、camera 存在', json.phaser.scenes.includes('GameScene') && json.phaser.scenes.includes('HUDScene') && !!json.phaser.cameras.GameScene && !!json.phaser.cameras.HUDScene, JSON.stringify(json.phaser.scenes));

      const bh = json.dom.bottomHud, th = json.dom.topHud;
      check('D5 bottomHud / topHud 已实测（rect / client / computed 非空）', bh.found === true && th.found === true && bh.rect.width > 100 && bh.rect.height > 20 && th.rect.width > 50 && th.rect.height > 10 && bh.clientHeight > 0 && th.clientHeight > 0 && typeof bh.computed.position === 'string' && bh.computed.position.length > 0 && typeof th.computed.height === 'string' && th.computed.height.length > 0, `bottomHud=${JSON.stringify(bh.rect)} topHud=${JSON.stringify(th.rect)}`);

      const gbg = json.phaser.background.gameBg;
      check('D6 战斗页 ParallaxBg 覆盖高度实测（y/displayHeight/height/bottom）', json.phaser.background.bgSource === 'gameBg' && gbg.found === true && gbg.layers.length >= 1 && gbg.maxBottom > 0 && gbg.primary.y > 0 && gbg.primary.displayHeight > 0 && Math.abs(json.deltas.bgBottom_minus_canvasBottom) <= 1.5, `primary=${JSON.stringify(gbg.primary)} maxBottom=${gbg.maxBottom} delta=${json.deltas.bgBottom_minus_canvasBottom}`);
      check('D7 常量 GAME_HEIGHT / SAFE_TOP / SAFE_BOTTOM 实测非零且与游戏一致', json.phaser.background.constants.GAME_HEIGHT > 840 && json.phaser.background.constants.SAFE_BOTTOM > 0 && json.phaser.background.constants.SAFE_TOP > 0, JSON.stringify(json.phaser.background.constants));

      // guides + cyan line in battle (HUDScene)
      await page.locator('#kb-vp-panel [data-vp-act="guides"]').click();
      await sleep(220);
      const guides = await collectGuideState(page);
      const lineBy = (k) => guides.lines.find((l) => l.guide === k);
      const gFrame = lineBy('stageFrame'), gCont = lineBy('gameContainer'), gCanvas = lineBy('canvas');
      const posOk = !!gFrame && near(gFrame.top, guides.rects.stageFrame.bottom - 1, 0.06)
        && !!gCont && near(gCont.top, guides.rects.gameContainer.bottom - 1, 0.06)
        && !!gCanvas && near(gCanvas.top, guides.rects.canvas.bottom - 1, 0.06);
      check('D8 战斗页三色参考线位置准确（贴各自底边）', guides.hasRoot && guides.lines.length === 3 && posOk && guides.lines.every((l) => l.pointerEvents === 'none'), JSON.stringify(guides.lines.map((l) => ({ g: l.guide, top: l.top, label: l.label }))));
      const cyanOk = guides.cyan && guides.cyan.visible === true && guides.cyan.y === guides.scaleH - 2 && guides.cyan.height === 3 && guides.cyan.width === guides.scaleW && guides.cyan.fillColor === 0x00ffff;
      check('D9 战斗页 Phaser 青线位于最上层 HUD 场景画布底部', !!cyanOk && guides.cyan.scene === 'HUDScene', JSON.stringify(guides.cyan));
      const shot = await page.screenshot({ path: path.join(SHOT_DIR, 'D-battle-guides.png') });
      const cyanPx = await analyzeCyanAtBottom(page, shot);
      check('D10 战斗页截图底部检测到贯穿宽度的青色像素线', cyanPx.maxRowRatio > 0.5, JSON.stringify(cyanPx));

      await page.locator('#kb-vp-panel [data-vp-act="close"]').last().click();
      await sleep(150);
      const closed = await page.evaluate(() => {
        const g = window.__karmanGame;
        let cyan = null;
        for (const s of g.scene.getScenes(true)) {
          const obj = (s.children?.list || []).find((c) => c && c.name === 'kb-vp-canvas-line');
          if (obj) cyan = s.sys.settings.key;
        }
        const cap = document.getElementById('kb-vp-capsule');
        return { panel: !!document.getElementById('kb-vp-panel'), guides: !!document.getElementById('kb-vp-guides'), cyan, capsuleDisplay: cap ? getComputedStyle(cap).display : null, bodyClass: document.body.classList.contains('kb-vp-open') };
      });
      check('D11 战斗页关闭面板后参考线/青线全部清除且胶囊恢复', closed.panel === false && closed.guides === false && closed.cyan === null && closed.capsuleDisplay === 'flex' && closed.bodyClass === false, JSON.stringify(closed));

      // capsule can re-open after closing and combat keeps rendering
      await sleep(250);
      const combatAlive = await page.evaluate(() => {
        const g = window.__karmanGame;
        return { game: g.scene.isActive('GameScene'), hud: g.scene.isActive('HUDScene') };
      });
      check('D12 关闭取证面板后战斗场景继续正常运行', combatAlive.game && combatAlive.hud, JSON.stringify(combatAlive));
      await ctx.close();
    }

    await runStandalone(browser, base, errors);
  } finally {
    await browser.close();
    await server.close();
  }
  check('E1 全流程零 console/page error', errors.length === 0, errors.slice(0, 6).join(' || '));
}

async function main() {
  // PWA precache budget (<5 MiB)
  const sw = fs.readFileSync(path.resolve('dist/sw.js'), 'utf8');
  const urls = sw.split('url:"').slice(1).map((x) => x.split('"')[0]);
  let total = 0;
  for (const u of urls) {
    const p = path.resolve('dist', u.replace(/^\.\//, ''));
    if (fs.existsSync(p)) total += fs.statSync(p).size;
  }
  check('E0 PWA 预缓存 < 5 MiB', total < 5 * 1024 * 1024, `${(total / 1024).toFixed(1)} KiB`);

  await runTitle();

  fs.writeFileSync(path.join(SHOT_DIR, 'report.json'), JSON.stringify({ total: results.length, passed: results.filter((r) => r.pass).length, results }, null, 2));
  console.log(`\n${results.filter((r) => r.pass).length}/${results.length} checks passed`);
  process.exit(process.exitCode ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
