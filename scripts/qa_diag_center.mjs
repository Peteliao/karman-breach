#!/usr/bin/env node
/**
 * 「全维自检诊断中心」QA（无头 Chrome · 1280×800 桌面 + 390×844 iOS 安全区）
 *
 * 覆盖：
 *  A. 桌面 1280×800：胶囊 / 6 大模块 / 字段完整性 / 无 NaN / 复制 Markdown+JSON / URL 脱敏 / 参考线开关 / 关闭清理
 *  B. 移动端 390×844 战斗页：胶囊 stopPropagation 不误触 / 打开安全暂停 / 关闭恢复闸门（继续战斗 + 暂停菜单）
 *  C. 人工注入 3 种故障：body 裁切 47px / 无敌泄漏 999999ms / 幽灵碰撞圈 → 必须红灯 FAIL
 *  D. 合并注入后「复制精简诊断报告」Markdown 25~40 行且包含全部告警；iOS 剪贴板回退自动选中 textarea
 *  E. 错误黑匣子：window.error / unhandledrejection 进入环形缓存并在面板展示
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
const SHOT_DIR = path.resolve('qa/diag-center');
fs.mkdirSync(SHOT_DIR, { recursive: true });

const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

const results = [];
const check = (name, cond, detail = '') => {
  results.push({ name, pass: !!cond, detail });
  console.log(`${cond ? 'PASS' : 'FAIL'} | ${name}${detail ? ` | ${detail}` : ''}`);
  if (!cond) process.exitCode = 1;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function openPage(browser, opts, tag, url, errors) {
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${tag} pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/glBlitFramebufferANGLE|Blit feedback loop|GPU stall|GL Driver|WebGL: INVALID|WebGL warning/i.test(m.text())) {
      errors.push(`${tag} console: ${m.text()}`);
    }
  });
  if (opts.isMobile) {
    const cdp = await ctx.newCDPSession(page);
    try { await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 47, bottom: 34, left: 0, right: 0 } }); } catch (e) { console.log('safe-area override unavailable:', e.message); }
  }
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  return { ctx, page };
}

const waitTitle = (page) => page.waitForFunction(() => {
  const g = window.__karmanGame;
  return !!g && g.scene.isActive('TitleScene') && !g.scene.isActive('GameScene');
}, null, { timeout: 30000 });

const waitBattle = (page) => page.waitForFunction(() => {
  const g = window.__karmanGame;
  return !!g && g.scene.isActive('GameScene') && g.scene.isActive('HUDScene') && !!g.scene.getScene('HUDScene').state;
}, null, { timeout: 30000 });

const waitReady = (page) => page.waitForFunction(() => {
  const p = document.getElementById('kb-diag-panel');
  return !!p && p.getAttribute('data-ready') === '1';
}, null, { timeout: 20000 });

async function refreshPanel(page) {
  await page.evaluate(() => { window.__kbDiag.refresh(); });
  await page.waitForFunction(() => {
    const p = document.getElementById('kb-diag-panel');
    return !!p && p.getAttribute('data-ready') === '1';
  }, null, { timeout: 20000 });
}

function validateReport(report) {
  const issues = [];
  const expect = (cond, msg) => { if (!cond) issues.push(msg); };
  expect(report && typeof report === 'object', 'report object');
  expect(report.modules.length === 6, `6 modules (got ${report?.modules?.length})`);
  const ids = report.modules.map((m) => m.id).join(',');
  expect(ids === 'viewport,perf,gameplay,director,offline,device', `module ids: ${ids}`);
  for (const m of report.modules) {
    expect(m.checks.length >= 4, `${m.id} checks >= 4 (got ${m.checks.length})`);
    for (const c of m.checks) {
      expect(['PASS', 'WARN', 'FAIL'].includes(c.status), `${m.id}.${c.id} status=${c.status}`);
      expect(typeof c.label === 'string' && c.label.length > 0, `${m.id}.${c.id} label`);
      expect(typeof c.actual === 'string' && c.actual.length > 0, `${m.id}.${c.id} actual`);
      expect(!/undefined/.test(c.actual), `${m.id}.${c.id} actual has undefined: ${c.actual}`);
      if (c.status !== 'PASS') {
        expect(typeof c.cause === 'string' && c.cause.length > 0, `${m.id}.${c.id} cause missing`);
        expect(typeof c.fix === 'string' && c.fix.length > 0, `${m.id}.${c.id} fix missing`);
      }
    }
  }
  const badNumbers = [];
  const walkNums = (v, trail) => {
    if (typeof v === 'number') {
      if (!Number.isFinite(v)) badNumbers.push(`${trail}=${v}`);
      return;
    }
    if (Array.isArray(v)) { v.forEach((x, i) => walkNums(x, `${trail}[${i}]`)); return; }
    if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walkNums(x, trail ? `${trail}.${k}` : k);
  };
  walkNums(report, '');
  expect(badNumbers.length === 0, `report JSON has non-finite numbers: ${badNumbers.slice(0, 4).join(', ')}`);
  // viewport original fields + new fields
  const vp = report.viewport;
  expect(vp && vp.dom && vp.phaser && vp.deltas && vp.environment && vp.meta && vp.screen && vp.window && vp.visualViewport, 'viewport main sections');
  expect(typeof vp.stageFrame.styleHeight === 'string', 'stageFrame.styleHeight');
  expect(typeof vp.stageFrame.inlineHeight === 'string', 'stageFrame.inlineHeight');
  expect(typeof vp.isClippedByBody === 'boolean', 'isClippedByBody');
  expect(typeof vp.deltas.bgBottom_minus_canvasBottom === 'number', 'deltas.bgBottom_minus_canvasBottom');
  expect(vp.dom.html && vp.dom.body && vp.dom.stageFrame && vp.dom.gameContainer && vp.dom.canvas && vp.dom.bottomHud && vp.dom.topHud, 'dom nodes');
  expect(vp.deltas.colorAtSampledBottom !== 'pending', 'color sample resolved');
  return issues;
}

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const server = await preview({ preview: { port: PORT, host: '127.0.0.1', strictPort: true }, logLevel: 'error' });
const base = `http://127.0.0.1:${PORT}`;
const errors = [];

try {
  /* ================================================================ */
  /*  A. Desktop 1280x800 title page                                  */
  /* ================================================================ */
  const A = await openPage(browser, {
    viewport: { width: 1280, height: 800 },
    permissions: ['clipboard-read', 'clipboard-write'],
  }, 'A', `${base}/?diag=1&debug=1&token=SECRET_TOKEN_123&keep=ok`, errors);
  await waitTitle(A.page);

  const capA = await A.page.evaluate(() => {
    const c = document.getElementById('kb-diag-capsule');
    if (!c) return null;
    const r = c.getBoundingClientRect();
    const cs = getComputedStyle(c);
    return { text: c.textContent, w: r.width, h: r.height, opacity: Number(cs.opacity), display: cs.display, touchAction: cs.touchAction };
  });
  check('A1 桌面 ?diag=1 浮现 DIAG 胶囊', !!capA && capA.text === 'DIAG' && capA.display === 'flex', JSON.stringify(capA));
  check('A2 胶囊极小且半透明', !!capA && capA.w <= 34 && capA.h <= 42 && capA.opacity <= 0.6, JSON.stringify(capA));

  await A.page.click('#kb-diag-capsule');
  await waitReady(A.page);
  const repA = await A.page.evaluate(() => window.__kbDiag.snapshot());
  const issuesA = validateReport(repA);
  check('A3 6 大模块全部执行且字段完整无 NaN', issuesA.length === 0, issuesA.slice(0, 6).join('; '));
  check('A4 桌面 1280×800 无 FAIL', repA.meta.summary.fail === 0, JSON.stringify(repA.meta.summary));

  const uiA = await A.page.evaluate(() => {
    const p = document.getElementById('kb-diag-panel');
    const mods = Array.from(p.querySelectorAll('.kb-diag-mod')).map((m) => ({
      id: m.dataset.module, status: m.dataset.status, open: m.hasAttribute('open'),
    }));
    const firstMod = p.querySelector('.kb-diag-mod');
    const firstCheck = firstMod?.querySelector('.kb-diag-check');
    const passGroup = firstMod?.querySelector('.kb-diag-passgroup');
    const overview = p.querySelector('.kb-diag-overview');
    const btns = Array.from(p.querySelectorAll('.kb-diag-foot button')).map((b) => {
      const r = b.getBoundingClientRect();
      const cs = getComputedStyle(b);
      return { text: b.textContent.trim(), h: r.height, touch: cs.touchAction };
    });
    return {
      modules: mods,
      firstCheckStatus: firstCheck?.className ?? '',
      hasPassGroup: !!passGroup,
      passGroupOpen: !!passGroup?.hasAttribute('open'),
      overviewClass: overview?.className ?? '',
      overviewText: overview?.innerText ?? '',
      btns,
      sub: p.querySelector('[data-diag-role="sub"]')?.textContent ?? '',
    };
  });
  check('A5 面板 6 个模块全部渲染', uiA.modules.length === 6, uiA.modules.map((m) => `${m.id}:${m.status}${m.open ? ':open' : ':closed'}`).join(' '));
  check('A6 问题模块默认展开 / 通过模块默认折叠', uiA.modules.filter((m) => m.status === 'PASS').every((m) => !m.open) && uiA.modules.filter((m) => m.status !== 'PASS').every((m) => m.open), JSON.stringify(uiA.modules));
  check('A7 总览卡含 健康评分 / 通过 / 警告 / 失败', /健康评分/.test(uiA.overviewText) && /通过/.test(uiA.overviewText) && /警告/.test(uiA.overviewText) && /失败/.test(uiA.overviewText), uiA.overviewText.replace(/\n/g, ' | '));
  check('A8 底部 4 个快捷按钮 >=40px 且 touch-action manipulation', uiA.btns.length === 4 && uiA.btns.every((b) => b.h >= 40 && b.touch === 'manipulation'), JSON.stringify(uiA.btns));
  check('A9 通过项默认折叠在 passgroup 中', uiA.hasPassGroup && !uiA.passGroupOpen, JSON.stringify({ has: uiA.hasPassGroup, open: uiA.passGroupOpen }));

  // Copy Markdown + JSON via real button clicks
  await A.page.click('[data-diag-act="copy-md"]');
  await sleep(250);
  const copyMdA = await A.page.evaluate(() => {
    const ta = document.querySelector('[data-diag-role="clipboard"]');
    const st = document.querySelector('[data-diag-role="status"]');
    return { value: ta?.value ?? '', status: st?.textContent ?? '' };
  });
  const mdLinesA = copyMdA.value.split('\n');
  check('A10 复制精简诊断报告输出 25~40 行 Markdown', mdLinesA.length >= 25 && mdLinesA.length <= 40 && copyMdA.value.startsWith('# 卡门线突围'), `lines=${mdLinesA.length} status=${copyMdA.status}`);
  check('A11 Markdown 含总览/关键指标/模块结果/最近错误', /## 总览/.test(copyMdA.value) && /## 关键指标/.test(copyMdA.value) && /## 模块结果/.test(copyMdA.value) && /## 最近错误/.test(copyMdA.value), '');

  await A.page.click('[data-diag-act="copy-json"]');
  await sleep(250);
  const copyJsonA = await A.page.evaluate(() => {
    const ta = document.querySelector('[data-diag-role="clipboard"]');
    return ta?.value ?? '';
  });
  let jsonA = null;
  try { jsonA = JSON.parse(copyJsonA); } catch { jsonA = null; }
  check('A12 复制完整 JSON 可解析且结构完整', !!jsonA && jsonA.modules?.length === 6 && !!jsonA.viewport && !!jsonA.perf && !!jsonA.gameplay && !!jsonA.director && !!jsonA.storage && !!jsonA.offline && !!jsonA.device && Array.isArray(jsonA.errors), `len=${copyJsonA.length}`);
  check('A13 完整 JSON 剥离敏感 URL 参数并保留普通参数', !!jsonA && !copyJsonA.includes('SECRET_TOKEN_123') && jsonA.meta.url.includes('token=***') && jsonA.meta.url.includes('keep=ok'), jsonA?.meta?.url ?? '');
  check('A14 JSON 原始模块数据不重复冗余', !!jsonA && jsonA.modules.every((m) => !('data' in m)), '');

  // Guides on/off
  await A.page.click('[data-diag-act="guides"]');
  await sleep(120);
  const guidesOn = await A.page.evaluate(() => {
    const root = document.getElementById('kb-diag-guides');
    if (!root) return null;
    const g = (key) => root.querySelector(`[data-guide="${key}"]`);
    const rect = (el) => (el ? { top: Math.round(el.getBoundingClientRect().top), left: Math.round(el.getBoundingClientRect().left), w: Math.round(el.getBoundingClientRect().width) } : null);
    const gs = window.__karmanGame.scene.getScene('TitleScene');
    const cyan = gs.children.list.find((c) => c.name === 'kb-diag-canvas-line');
    return {
      stageFrame: !!g('stageFrame'), gameContainer: !!g('gameContainer'), canvas: !!g('canvas'),
      safeTop: !!g('safeTop'), safeBottom: !!g('safeBottom'),
      safeBandTop: !!g('safeBandTop'), safeBandBottom: !!g('safeBandBottom'),
      solidCount: root.querySelectorAll('.kb-vp-guide:not(.is-safe)').length,
      safeCount: root.querySelectorAll('.kb-vp-guide.is-safe').length,
      cyan: !!cyan,
      labelCanvas: g('canvas')?.textContent ?? '',
      safeTopLabel: g('safeTop')?.textContent ?? '',
      safeBottomLabel: g('safeBottom')?.textContent ?? '',
      canvasRect: rect(g('canvas')),
    };
  });
  check('A15 参考线开启：绿/红/洋红 3 条实线 + safeTop/safeBottom 淡紫虚线', !!guidesOn && guidesOn.solidCount === 3 && guidesOn.safeCount === 2 && guidesOn.safeTop && guidesOn.safeBottom && guidesOn.safeBandTop && guidesOn.safeBandBottom, JSON.stringify(guidesOn));
  check('A16 参考线含 Phaser 画布底像素青色线', !!guidesOn && guidesOn.cyan === true, JSON.stringify({ cyan: guidesOn?.cyan }));
  check('A17 safeTop/safeBottom 标签存在', !!guidesOn && guidesOn.safeTopLabel.includes('safeTop') && guidesOn.safeBottomLabel.includes('safeBottom'), `${guidesOn?.safeTopLabel} / ${guidesOn?.safeBottomLabel}`);

  await A.page.click('[data-diag-act="guides"]');
  await sleep(100);
  const guidesOff = await A.page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('TitleScene');
    return {
      root: !!document.getElementById('kb-diag-guides'),
      cyan: gs.children.list.some((c) => c.name === 'kb-diag-canvas-line'),
      bodyClass: document.body.classList.contains('kb-diag-open'),
    };
  });
  check('A18 参考线关闭后 DOM 与画布青线清理干净', !guidesOff.root && !guidesOff.cyan && guidesOff.bodyClass, JSON.stringify(guidesOff));

  await A.page.evaluate(() => {
    const sc = document.querySelector('.kb-diag-scroll');
    if (sc) sc.scrollTop = 0;
  });
  await A.page.screenshot({ path: path.join(SHOT_DIR, 'desktop-1280x800.png'), fullPage: false });

  // Close & cleanup
  await A.page.click('.kb-diag-foot [data-diag-act="close"]');
  await sleep(150);
  const closedA = await A.page.evaluate(() => ({
    panel: !!document.getElementById('kb-diag-panel'),
    guides: !!document.getElementById('kb-diag-guides'),
    openClass: document.body.classList.contains('kb-diag-open'),
    gate: window.__kbDiag.isPauseGateVisible(),
    isOpen: window.__kbDiag.isOpen(),
    report: window.__kbDiag.snapshot(),
  }));
  check('A19 关闭面板后无残留 DOM / 类名 / 恢复闸门', !closedA.panel && !closedA.guides && !closedA.openClass && !closedA.gate && !closedA.isOpen && closedA.report === null, JSON.stringify(closedA));

  // Settings modal button rename + 5x version tap
  const settingsBtn = await A.page.evaluate(() => {
    const ts = window.__karmanGame.scene.getScene('TitleScene');
    if (typeof ts.openSettings !== 'function') return null;
    ts.openSettings();
    const layer = document.getElementById('kb-layer-title-settings');
    const btn = layer?.querySelector('[data-act="set-vpdiag"]');
    const row = btn?.closest('.kb-set-toggle-row');
    const out = { btnText: btn?.textContent?.trim() ?? '', rowText: row?.innerText?.replace(/\n/g, ' | ') ?? '' };
    layer?.querySelector('[data-act="set-close"]')?.click();
    return out;
  });
  check('A20 设置弹窗按钮已改名「系统诊断」', !!settingsBtn && settingsBtn.btnText === '系统诊断' && settingsBtn.rowText.includes('系统诊断'), JSON.stringify(settingsBtn));

  // A21: real click on the settings「系统诊断」button opens the panel
  await A.page.evaluate(() => {
    window.__karmanGame.scene.getScene('TitleScene').openSettings();
  });
  await sleep(80);
  await A.page.click('#kb-layer-title-settings [data-act="set-vpdiag"]');
  await waitReady(A.page);
  const settingsOpenPanel = await A.page.evaluate(() => ({
    open: window.__kbDiag.isOpen(),
    settingsBehind: !!document.getElementById('kb-layer-title-settings'),
    panel: !!document.getElementById('kb-diag-panel'),
  }));
  check('A21 点击设置弹窗「系统诊断」按钮可打开诊断面板', settingsOpenPanel.open && settingsOpenPanel.panel && settingsOpenPanel.settingsBehind, JSON.stringify(settingsOpenPanel));
  await A.page.evaluate(() => window.__kbDiag.close());
  await sleep(120);
  const settingsStill = await A.page.evaluate(() => {
    const still = !!document.getElementById('kb-layer-title-settings');
    document.querySelector('#kb-layer-title-settings [data-act="set-close"]')?.click();
    return still;
  });
  check('A22 关闭诊断面板后返回设置弹窗（不误关设置层）', settingsStill, `settingsStill=${settingsStill}`);

  // A23: 5 consecutive taps on footer version open the panel
  const zone = await A.page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('TitleScene');
    const canvas = document.querySelector('#game-container canvas').getBoundingClientRect();
    const cam = gs.cameras.main;
    const list = gs.input?._list || [];
    const z = list.find((c) => c.width === 380 && c.height === 64);
    if (!z) return null;
    const m = z.getWorldTransformMatrix ? z.getWorldTransformMatrix() : { tx: z.x, ty: z.y };
    return {
      x: canvas.left + ((m.tx - cam.scrollX) / cam.width) * canvas.width,
      y: canvas.top + ((m.ty - cam.scrollY) / cam.height) * canvas.height,
      depth: z.depth,
    };
  });
  let tapOpened = false;
  if (zone) {
    for (let i = 0; i < 5; i++) {
      await A.page.mouse.click(zone.x, zone.y);
      await sleep(70);
    }
    await sleep(250);
    tapOpened = await A.page.evaluate(() => window.__kbDiag.isOpen());
    if (tapOpened) await waitReady(A.page);
  }
  check('A23 连续点击标题页版本号 5 次打开诊断面板', tapOpened, JSON.stringify(zone));

  // A24: audio unlock test button
  if (tapOpened) {
    await A.page.click('[data-diag-act="audio-test"]');
    await sleep(150);
    await waitReady(A.page);
    const audioRes = await A.page.evaluate(() => {
      const r = window.__kbDiag.snapshot();
      const st = document.querySelector('[data-diag-role="status"]')?.textContent ?? '';
      return { audio: r.device.audio, status: st };
    });
    check('A24 「测试音效解锁」创建 AudioContext 并刷新设备模块', audioRes.audio.unlocked === true && audioRes.audio.sampleRate > 0 && /音频解锁测试/.test(audioRes.status), JSON.stringify(audioRes));
  }

  // A25: check update button inside offline module
  if (tapOpened) {
    await A.page.evaluate(() => {
      const mod = document.querySelector('#kb-diag-panel [data-module="offline"]');
      if (mod) mod.open = true;
      const btn = document.querySelector('[data-diag-act="check-update"]');
      if (btn) btn.scrollIntoView({ block: 'center' });
    });
    await A.page.click('[data-diag-act="check-update"]');
    await sleep(1200);
    await waitReady(A.page);
    const updRes = await A.page.evaluate(() => ({
      status: document.querySelector('[data-diag-role="status"]')?.textContent ?? '',
      hasBtn: !!document.querySelector('[data-diag-act="check-update"]'),
    }));
    check('A25 离线模块「检查更新」按钮触发 reg.update() 且不刷新战斗', updRes.hasBtn && /检查更新|已是最新|发现新版本/.test(updRes.status) && !/失败/.test(updRes.status), JSON.stringify(updRes));
    await A.page.evaluate(() => window.__kbDiag.close());
    await sleep(100);
  }

  await A.ctx.close();

  /* ================================================================ */
  /*  B/C/D. Mobile 390x844 battle page                               */
  /* ================================================================ */
  const B = await openPage(browser, {
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    userAgent: IPHONE_UA,
  }, 'B', `${base}/?vpdebug=1&auto=1&mode=campaign&stage=0&preset=min15&debug=1&token=SECRET_MOBILE`, errors);
  await waitBattle(B.page);
  await B.page.waitForTimeout(2600);

  // Capsule click must stopPropagation (no window pointerdown / touchstart leak)
  const capLeak = await B.page.evaluate(() => {
    window.__qaPointer = 0;
    window.__qaTouch = 0;
    const p = () => { window.__qaPointer += 1; };
    const t = () => { window.__qaTouch += 1; };
    window.addEventListener('pointerdown', p, false);
    window.addEventListener('touchstart', t, false);
    window.__qaCleanup = () => {
      window.removeEventListener('pointerdown', p, false);
      window.removeEventListener('touchstart', t, false);
    };
    const c = document.getElementById('kb-diag-capsule');
    const r = c.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, display: getComputedStyle(c).display, text: c.textContent };
  });
  check('B1 战斗页 ?vpdebug=1 显示 DIAG 胶囊', capLeak.display === 'flex' && capLeak.text === 'DIAG', JSON.stringify(capLeak));
  await B.page.touchscreen.tap(capLeak.x, capLeak.y);
  await waitReady(B.page);
  const leakAfter = await B.page.evaluate(() => {
    window.__qaCleanup?.();
    const g = window.__karmanGame;
    const gs = g.scene.getScene('GameScene');
    return {
      pointer: window.__qaPointer,
      touch: window.__qaTouch,
      dragging: !!gs.player?.dragging,
      paused: g.scene.isPaused('GameScene'),
      pausedByDiag: window.__kbDiag.snapshot()?.meta.pausedByDiag,
    };
  });
  check('B2 点击胶囊不向 window 泄漏 pointerdown/touchstart（不误拖拽）', leakAfter.pointer === 0 && leakAfter.touch === 0 && leakAfter.dragging === false, JSON.stringify(leakAfter));
  check('B3 战斗中打开面板自动安全暂停 GameScene', leakAfter.paused === true && leakAfter.pausedByDiag === true, JSON.stringify(leakAfter));

  const repB = await B.page.evaluate(() => window.__kbDiag.snapshot());
  const issuesB = validateReport(repB);
  check('B4 390×844 战斗页 6 大模块全部执行且无 NaN/报错', issuesB.length === 0, issuesB.slice(0, 6).join('; '));
  check('B5 390×844 正常战斗无 FAIL', repB.meta.summary.fail === 0, JSON.stringify(repB.meta.summary));
  const vpB = repB.viewport;
  check('B6 iOS 安全区实测 safeTop 47 / safeBottom 34', vpB.meta.cssUnitsPx.safeTop === 47 && vpB.meta.cssUnitsPx.safeBottom === 34, `safeTop=${vpB.meta.cssUnitsPx.safeTop} safeBottom=${vpB.meta.cssUnitsPx.safeBottom}`);
  check('B7 视口全屏覆盖：canvas.bottom 844 = screen.height 844', vpB.dom.canvas.rect.bottom === 844 && vpB.screen.height === 844, `canvas=${vpB.dom.canvas.rect.bottom} screen=${vpB.screen.height}`);
  check('B8 战斗数据：player 命中圈与状态字段有效', repB.gameplay.inBattle === true && repB.gameplay.player.worldRadius >= 3.5 && repB.gameplay.player.centerOffset <= 4, JSON.stringify({ r: repB.gameplay.player.worldRadius, off: repB.gameplay.player.centerOffset }));

  // Guides on mobile battle: safe lines position at canvas.top+47 / canvas.bottom-34
  await B.page.click('[data-diag-act="guides"]');
  await sleep(120);
  const guidesB = await B.page.evaluate(() => {
    const root = document.getElementById('kb-diag-guides');
    if (!root) return null;
    const top = root.querySelector('[data-guide="safeTop"]');
    const bot = root.querySelector('[data-guide="safeBottom"]');
    const bandTop = root.querySelector('[data-guide="safeBandTop"]');
    const bandBot = root.querySelector('[data-guide="safeBandBottom"]');
    const canvas = document.querySelector('#game-container canvas').getBoundingClientRect();
    const r = (el) => el.getBoundingClientRect();
    return {
      top: Math.round(r(top).top), bot: Math.round(r(bot).top),
      canvasTop: Math.round(canvas.top), canvasBottom: Math.round(canvas.bottom),
      bandTopH: Math.round(r(bandTop).height), bandBotH: Math.round(r(bandBot).height),
      topLabel: top.textContent, botLabel: bot.textContent,
      borderStyle: getComputedStyle(top).borderTopStyle,
    };
  });
  check('B9 移动端安全区虚线位置正确（safeTop=顶+47 / safeBottom=底-34）', !!guidesB && guidesB.top === guidesB.canvasTop + 47 && guidesB.bot === guidesB.canvasBottom - 34 && guidesB.borderStyle === 'dashed', JSON.stringify(guidesB));
  check('B10 安全区半透明淡紫带高度 47/34', !!guidesB && guidesB.bandTopH === 47 && guidesB.bandBotH === 34, JSON.stringify(guidesB));
  await B.page.click('[data-diag-act="guides"]');
  await sleep(80);

  // Close -> resume gate -> resume
  await B.page.click('.kb-diag-foot [data-diag-act="close"]');
  await sleep(150);
  const gateB = await B.page.evaluate(() => ({
    visible: window.__kbDiag.isPauseGateVisible(),
    paused: window.__karmanGame.scene.isPaused('GameScene'),
    text: document.getElementById('kb-diag-resume-gate')?.innerText.replace(/\n+/g, ' | ') ?? '',
    panel: !!document.getElementById('kb-diag-panel'),
    guides: !!document.getElementById('kb-diag-guides'),
  }));
  check('B11 关闭后出现恢复闸门且战斗仍暂停', gateB.visible && gateB.paused && !gateB.panel && !gateB.guides && /继续战斗/.test(gateB.text) && /暂停菜单/.test(gateB.text), JSON.stringify(gateB));
  await B.page.click('#kb-diag-resume-gate [data-gate-act="resume"]');
  await sleep(250);
  const resumedB = await B.page.evaluate(() => ({
    gate: window.__kbDiag.isPauseGateVisible(),
    active: window.__karmanGame.scene.isActive('GameScene'),
    paused: window.__karmanGame.scene.isPaused('GameScene'),
  }));
  check('B12 点击「继续战斗」恢复 GameScene 并关闭闸门', !resumedB.gate && resumedB.active && !resumedB.paused, JSON.stringify(resumedB));

  // Reopen & use "打开暂停菜单" path
  await B.page.evaluate(() => window.__kbDiag.open());
  await waitReady(B.page);
  await B.page.evaluate(() => window.__kbDiag.close());
  await sleep(120);
  await B.page.click('#kb-diag-resume-gate [data-gate-act="pause"]');
  await sleep(250);
  const pausePath = await B.page.evaluate(() => ({
    gate: window.__kbDiag.isPauseGateVisible(),
    pauseLayer: !!document.getElementById('kb-layer-pause'),
    paused: window.__karmanGame.scene.isPaused('GameScene'),
  }));
  check('B13 闸门「打开暂停菜单」复用标准暂停面板', !pausePath.gate && pausePath.pauseLayer && pausePath.paused, JSON.stringify(pausePath));
  // resume via pause overlay to restore clean state
  await B.page.evaluate(() => {
    const btn = document.querySelector('#kb-layer-pause [data-act="resume"]');
    btn?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 1 }));
    btn?.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1 }));
  });
  await sleep(300);

  /* ---------------- C. Fault injections ---------------- */
  await B.page.evaluate(() => window.__kbDiag.open());
  await waitReady(B.page);

  // Inject combined faults: body/html clip 47px + invincible leak + ghost bullet
  const inject = await B.page.evaluate(() => {
    const html = document.documentElement;
    const body = document.body;
    const canvas = document.querySelector('#game-container canvas');
    const gs = window.__karmanGame.scene.getScene('GameScene');

    const origHtml = html.getBoundingClientRect.bind(html);
    const origBody = body.getBoundingClientRect.bind(body);
    const origCanvas = canvas.getBoundingClientRect.bind(canvas);
    html.__qaOrigRect = origHtml;
    body.__qaOrigRect = origBody;
    canvas.__qaOrigRect = origCanvas;
    const mkRect = (r, bottom) => new DOMRect(r.x, r.y, r.width, Math.max(1, bottom - r.top));
    html.getBoundingClientRect = () => mkRect(origHtml(), 879);
    body.getBoundingClientRect = () => mkRect(origBody(), 879);
    canvas.getBoundingClientRect = () => mkRect(origCanvas(), 926);

    gs.player.invincibleUntil = gs.time.now + 999999;

    // Ghost bullet: an active bullet made invisible with body.enable still true
    const children = gs.playerBullets.getChildren();
    let ghost = children.find((c) => c.active && c.body?.enable);
    if (!ghost) {
      ghost = gs.playerBullets.spawn({
        owner: 'player', x: 120, y: 300, vx: 0, vy: -300, damage: 1, frame: 'pb_red', radius: 5,
      });
    }
    ghost.setVisible(false);
    if (ghost.body) ghost.body.enable = true;
    window.__qaGhost = ghost;
    return {
      ghostFound: !!ghost,
      ghostActive: ghost?.active,
      ghostVisible: ghost?.visible,
      ghostEnable: ghost?.body?.enable,
      inv: gs.player.invincibleUntil - gs.time.now,
    };
  });
  check('C0 注入前置状态就绪（幽灵子弹 / 无敌 999999ms）', inject.ghostFound && inject.ghostVisible === false && inject.ghostEnable === true && inject.inv > 999000, JSON.stringify(inject));

  await refreshPanel(B.page);
  const repC = await B.page.evaluate(() => window.__kbDiag.snapshot());
  const modC = (id) => repC.modules.find((m) => m.id === id);
  const chkC = (mid, cid) => modC(mid).checks.find((c) => c.id === cid);

  const clipC = chkC('viewport', 'clip_body');
  check('C1 注入 body.bottom 879 < canvas.bottom 926 → 视口模块红灯 FAIL', modC('viewport').status === 'FAIL' && clipC.status === 'FAIL', `${clipC.status} | ${clipC.actual}`);
  check('C2 FAIL 文案精确报出裁切 47px', /html\/body 仅 879px，截断 canvas 47px/.test(clipC.actual), clipC.actual);

  const invC = chkC('gameplay', 'invincible_leak');
  check('C3 注入 invincibleUntil = now + 999999 → 战斗模块红灯 FAIL', modC('gameplay').status === 'FAIL' && invC.status === 'FAIL', `${invC.status} | ${invC.actual}`);
  check('C4 FAIL 实测值报出 999999ms 与 8000ms 阈值', invC.actual.includes('999999') && invC.actual.includes('8000'), invC.actual);

  const ghostC = chkC('perf', 'ghost_bodies');
  check('C5 注入 1 个 !visible && body.enable 幽灵子弹 → 性能模块红灯 FAIL', modC('perf').status === 'FAIL' && ghostC.status === 'FAIL' && repC.perf.ghostBodies.total >= 1, `${ghostC.status} | ${ghostC.actual}`);
  check('C6 幽灵碰撞圈检测含残留样本明细', /playerBullets@/.test(ghostC.actual) && ghostC.actual.includes('active=true visible=false'), ghostC.actual);

  // UI: overview is red, fail modules open, problem checks expanded on top
  const uiC = await B.page.evaluate(() => {
    const p = document.getElementById('kb-diag-panel');
    const ov = p.querySelector('.kb-diag-overview');
    const mods = Array.from(p.querySelectorAll('.kb-diag-mod')).map((m) => ({ id: m.dataset.module, status: m.dataset.status, open: m.hasAttribute('open') }));
    const first = p.querySelector('.kb-diag-mod');
    return {
      overviewClass: ov.className,
      counts: ov.querySelector('.kb-diag-counts')?.innerText.replace(/\s+/g, ' ') ?? '',
      mods,
      firstId: first?.dataset.module,
      firstStatus: first?.dataset.status,
      firstOpen: first?.hasAttribute('open'),
      firstCheckFail: !!first?.querySelector('.kb-diag-check.is-fail .kb-diag-badge.is-fail'),
      hasCause: /疑似根因/.test(first?.innerText ?? ''),
      hasFix: /修复建议/.test(first?.innerText ?? ''),
    };
  });
  check('C7 总览卡红灯且统计失败项', /is-fail/.test(uiC.overviewClass) && /\d+ 失败/.test(uiC.counts), JSON.stringify({ cls: uiC.overviewClass, counts: uiC.counts }));
  check('C8 问题模块自动置顶并展开（首模块为 FAIL）', uiC.firstId !== undefined && uiC.firstStatus === 'FAIL' && uiC.firstOpen && uiC.firstCheckFail, JSON.stringify({ firstId: uiC.firstId, firstStatus: uiC.firstStatus, open: uiC.firstOpen }));
  check('C9 FAIL 检查项展示实测值 + 疑似根因 + 修复建议', uiC.hasCause && uiC.hasFix, JSON.stringify({ cause: uiC.hasCause, fix: uiC.hasFix }));
  check('C10 所有 FAIL 模块排序在 PASS 模块之前', (() => {
    const rank = { FAIL: 0, WARN: 1, PASS: 2 };
    return uiC.mods.every((m, i) => i === 0 || rank[uiC.mods[i - 1].status] <= rank[m.status]);
  })(), uiC.mods.map((m) => `${m.id}:${m.status}`).join(' '));

  // Force clipboard rejection so the iOS textarea fallback path is exercised.
  await B.page.evaluate(() => {
    try {
      const orig = navigator.clipboard;
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: () => Promise.reject(new Error('qa-clipboard-denied')), readText: () => Promise.reject(new Error('denied')) },
      });
      window.__qaClipOrig = orig;
    } catch {
      try { navigator.clipboard.writeText = () => Promise.reject(new Error('qa-clipboard-denied')); } catch { /* ignore */ }
    }
  });
  await B.page.click('[data-diag-act="copy-md"]');
  await sleep(400);
  const mdC = await B.page.evaluate(() => {
    const ta = document.querySelector('[data-diag-role="clipboard"]');
    const st = document.querySelector('[data-diag-role="status"]');
    return {
      value: ta?.value ?? '',
      selected: ta ? ta.selectionEnd - ta.selectionStart : 0,
      status: st?.textContent ?? '',
      focused: document.activeElement === ta,
    };
  });
  const mdLinesC = mdC.value.split('\n');
  check('C11 复制精简诊断报告 Markdown 25~40 行且可读', mdLinesC.length >= 25 && mdLinesC.length <= 40, `lines=${mdLinesC.length}`);
  check('C12 Markdown 包含全部 3 条 FAIL 告警', mdC.value.includes('[FAIL] 视口与全面屏体检') && mdC.value.includes('截断 canvas 47px') && mdC.value.includes('[FAIL] 战斗完整性体检') && mdC.value.includes('999999') && mdC.value.includes('[FAIL] 性能、WebGL 与对象池体检') && mdC.value.includes('幽灵碰撞圈'), mdC.value.split('\n').filter((l) => l.startsWith('- [FAIL]')).join(' || '));
  check('C13 Markdown 含问题项根因与修复建议', /## 问题项/.test(mdC.value) && /建议:/.test(mdC.value) && /## 关键指标/.test(mdC.value) && /## 最近错误/.test(mdC.value), '');
  check('C14 复制走 iOS textarea 自动选中回退（非安全剪贴板时）', mdC.value.length > 500 && mdC.selected === mdC.value.length && /已自动选中下方文本/.test(mdC.status), JSON.stringify({ selected: mdC.selected, total: mdC.value.length, status: mdC.status, focused: mdC.focused }));

  // JSON copy under injected state: sanitized URL + structured faults
  await B.page.click('[data-diag-act="copy-json"]');
  await sleep(300);
  const jsonC = await B.page.evaluate(() => document.querySelector('[data-diag-role="clipboard"]')?.value ?? '');
  let parsedC = null;
  try { parsedC = JSON.parse(jsonC); } catch { parsedC = null; }
  check('C15 完整 JSON 含注入故障数据且已脱敏', !!parsedC && parsedC.viewport.deltas.bgBottom_minus_canvasBottom !== undefined && parsedC.gameplay.player.invincibleRemainMs > 999000 && parsedC.perf.ghostBodies.total >= 1 && !jsonC.includes('SECRET_MOBILE') && parsedC.meta.url.includes('token=***'), `len=${jsonC.length}`);

  await B.page.evaluate(() => {
    const sc = document.querySelector('.kb-diag-scroll');
    if (sc) sc.scrollTop = 0;
  });
  await B.page.screenshot({ path: path.join(SHOT_DIR, 'mobile-390x844-fail.png'), fullPage: false });

  // Error black box: inject synthetic window error + unhandledrejection
  await B.page.evaluate(() => {
    window.dispatchEvent(new ErrorEvent('error', { message: 'qa-synthetic-boom', error: new Error('qa-synthetic-boom') }));
    const ev = new Event('unhandledrejection');
    ev.reason = new Error('qa-synthetic-reject');
    window.dispatchEvent(ev);
  });
  await refreshPanel(B.page);
  const errRep = await B.page.evaluate(() => {
    const r = window.__kbDiag.snapshot();
    const mod = r.modules.find((m) => m.id === 'device');
    return {
      errors: r.errors,
      count: r.errors.length,
      check: mod.checks.find((c) => c.id === 'error_log'),
      deviceStatus: mod.status,
      uiErrors: document.querySelectorAll('#kb-diag-panel .kb-diag-error').length,
      uiErrorText: document.querySelector('[data-diag-role="errors"]')?.innerText ?? '',
    };
  });
  check('C16 错误黑匣子捕获 window.error / unhandledrejection 并记录时间戳与堆栈', errRep.count >= 2 && errRep.errors.some((e) => e.type === 'error' && e.message.includes('qa-synthetic-boom')) && errRep.errors.some((e) => e.type === 'unhandledrejection' && e.message.includes('qa-synthetic-reject')) && errRep.errors.every((e) => /^\d{4}-\d{2}-\d{2}T/.test(e.time)), JSON.stringify(errRep.errors.map((e) => ({ type: e.type, message: e.message, hasStack: !!e.stack }))));
  check('C17 错误黑匣子驱动设备模块 WARN 并在面板列出明细', errRep.check.status !== 'PASS' && errRep.uiErrors >= 2 && /qa-synthetic-boom/.test(errRep.uiErrorText), `${errRep.check.status} uiErrors=${errRep.uiErrors}`);
  check('C18 错误黑匣子环形缓存上限 10 条', await B.page.evaluate(() => {
    for (let i = 0; i < 20; i++) window.dispatchEvent(new ErrorEvent('error', { message: `qa-flood-${i}` }));
    return window.__kbDiag.getErrors().length === 10 && window.__kbDiag.getErrors()[0].message === 'qa-flood-19';
  }), '');

  // Restore patches and confirm panel returns to clean state
  await B.page.evaluate(() => {
    const html = document.documentElement;
    const body = document.body;
    const canvas = document.querySelector('#game-container canvas');
    if (html.__qaOrigRect) html.getBoundingClientRect = html.__qaOrigRect;
    if (body.__qaOrigRect) body.getBoundingClientRect = body.__qaOrigRect;
    if (canvas.__qaOrigRect) canvas.getBoundingClientRect = canvas.__qaOrigRect;
    const gs = window.__karmanGame.scene.getScene('GameScene');
    gs.player.invincibleUntil = 0;
    const ghost = window.__qaGhost;
    if (ghost) {
      if (ghost.active) ghost.setVisible(true);
      else ghost.destroy();
    }
    gs.enemyBullets.clearAll();
    gs.playerBullets.clearAll();
  });
  await refreshPanel(B.page);
  const repRestored = await B.page.evaluate(() => window.__kbDiag.snapshot());
  const clipRestored = repRestored.modules.find((m) => m.id === 'viewport').checks.find((c) => c.id === 'clip_body');
  const invRestored = repRestored.modules.find((m) => m.id === 'gameplay').checks.find((c) => c.id === 'invincible_leak');
  const ghostRestored = repRestored.modules.find((m) => m.id === 'perf').checks.find((c) => c.id === 'ghost_bodies');
  check('C19 撤销注入后视口/无敌/幽灵检测恢复正常', clipRestored.status === 'PASS' && invRestored.status === 'PASS' && ghostRestored.status === 'PASS', `${clipRestored.status}/${invRestored.status}/${ghostRestored.status}`);

  // Close & resume battle to finish
  await B.page.evaluate(() => window.__kbDiag.close());
  await sleep(120);
  const gateEnd = await B.page.evaluate(() => window.__kbDiag.isPauseGateVisible());
  if (gateEnd) {
    await B.page.click('#kb-diag-resume-gate [data-gate-act="resume"]');
    await sleep(200);
  }
  const finalState = await B.page.evaluate(() => ({
    panel: !!document.getElementById('kb-diag-panel'),
    guides: !!document.getElementById('kb-diag-guides'),
    gate: window.__kbDiag.isPauseGateVisible(),
    openClass: document.body.classList.contains('kb-diag-open'),
    active: window.__karmanGame.scene.isActive('GameScene'),
  }));
  check('C20 最终关闭清理干净并恢复战斗', !finalState.panel && !finalState.guides && !finalState.gate && !finalState.openClass && finalState.active, JSON.stringify(finalState));

  await B.ctx.close();

  check('Z 全流程零控制台错误 / 零未捕获异常', errors.length === 0, errors.slice(0, 5).join(' || '));
} finally {
  await browser.close();
  await server.close();
}

const failed = results.filter((r) => !r.pass);
console.log(`\n===== 诊断中心 QA: ${results.length - failed.length}/${results.length} 通过 =====`);
if (failed.length) {
  console.log('FAILED:');
  for (const f of failed) console.log(` - ${f.name} | ${f.detail}`);
  process.exitCode = 1;
}
