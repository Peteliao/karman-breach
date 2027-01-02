#!/usr/bin/env node
/**
 * 官网 iOS 适配 QA（npm run qa:ios）
 *  - iOS 主屏 Standalone（safe-area top 47 / bottom 34）下导航避开状态栏：
 *    导航贴顶铺满状态栏背景、内容位于安全区下方、Hero 不被遮挡、引导不出现；
 *  - iOS Safari 标签页：提示条延迟出现 → 展开三步图示 → 多语言实时切换 →
 *    「知道了」7 天暂缓 / 关闭 3 天暂缓 / 「不再提示」永久关闭 → 页脚入口可再次打开；
 *  - 微信内置浏览器 / Chrome iOS：显示「先用 Safari 打开」文案与对应步骤；
 *  - iPadOS 桌面 UA 识别为 iOS；桌面端与 Android 不显示任何引导；
 *  - 全流程无 JS 报错、无横向溢出，并输出关键状态截图到 qa/ios-install/。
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

const PORT = 4190;
const OUT = path.resolve('qa/ios-install');
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const WECHAT_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.50(0x1800323c) NetType/WIFI Language/zh_CN';
const CRIOS_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/130.0.6723.90 Mobile/15E148 Safari/604.1';
const IPAD_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';
const ANDROID_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36';
const DESKTOP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';

const results = [];
const check = (name, cond, detail = '') => {
  results.push({ name, pass: !!cond, detail });
  console.log(`${cond ? 'PASS' : 'FAIL'} | ${name}${detail ? ` | ${detail}` : ''}`);
  if (!cond) process.exitCode = 1;
};

const ZH = {
  title: '把《卡门线突围》装到桌面',
  subtitle: '像 App 一样全屏畅玩，离线也能开战',
  subtitleOther: '请先用 Safari 打开本页，再添加到主屏幕',
  cta: '查看步骤',
  ok: '知道了',
  never: '不再提示',
  footer: '添加到主屏幕',
  safari: [
    '点击底部工具栏的「分享」按钮',
    '在菜单中下滑，选择「添加到主屏幕」',
    '点右上角「添加」，桌面就会出现游戏图标',
  ],
  other: [
    '点右上角「···」，选择「在 Safari 中打开」',
    '在 Safari 中点击底部的「分享」按钮',
    '选择「添加到主屏幕」，再点右上角「添加」',
  ],
};

async function makeCtx(browser, errors, tag, opts = {}) {
  const {
    ua = IPHONE_UA,
    viewport = { width: 390, height: 844 },
    dpr = 3,
    isMobile = true,
    hasTouch = true,
    standalone = false,
    insets = { top: 0, bottom: 0, left: 0, right: 0 },
    ipadDesktop = false,
  } = opts;
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: dpr, isMobile, hasTouch, userAgent: ua });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${tag} pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`${tag} console.error: ${m.text()}`);
  });
  if (standalone || ipadDesktop) {
    await page.addInitScript(({ standalone, ipadDesktop }) => {
      const def = (target, prop, value) => {
        try { Object.defineProperty(target, prop, { configurable: true, get: () => value }); } catch { /* ignore */ }
      };
      if (standalone) def(Navigator.prototype, 'standalone', true);
      if (ipadDesktop) {
        def(Navigator.prototype, 'platform', 'MacIntel');
        def(Navigator.prototype, 'maxTouchPoints', 5);
      }
    }, { standalone, ipadDesktop });
  }
  const cdp = await ctx.newCDPSession(page);
  try {
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets });
  } catch (e) {
    console.log(`[${tag}] safe-area override unavailable: ${e.message}`);
  }
  return { ctx, page };
}

const guideState = (page) => page.evaluate(() => {
  const root = document.getElementById('ios-install-guide');
  const card = document.getElementById('install-guide-card');
  const sub = document.getElementById('install-guide-sub');
  const title = document.getElementById('install-guide-title');
  const footer = document.getElementById('footer-install');
  const steps = [...document.querySelectorAll('#install-guide-steps .install-guide-step')];
  const rect = (el) => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height };
  };
  const store = (() => { try { return JSON.parse(localStorage.getItem('kb-ios-install-guide-v1') || 'null'); } catch { return null; } })();
  const visible = !root.hidden && getComputedStyle(root).display !== 'none';
  return {
    hidden: root.hidden,
    visible,
    isOpen: root.classList.contains('is-open'),
    isSteps: root.classList.contains('is-steps'),
    role: card.getAttribute('role'),
    ariaModal: card.getAttribute('aria-modal'),
    title: title.textContent,
    sub: sub.textContent,
    subKey: sub.dataset.i18n,
    footerHidden: footer.hidden,
    footerText: footer.textContent.trim(),
    stepCount: steps.length,
    stepTexts: steps.map((li) => li.querySelector('.install-step-text')?.textContent || ''),
    shareIcons: steps.filter((li) => li.querySelector('.install-step-icon.is-share')).length,
    activeIsOk: document.activeElement === document.querySelector('[data-install-ok]'),
    scrimPE: getComputedStyle(document.querySelector('.install-guide-scrim')).pointerEvents,
    stepsWrapDisplay: getComputedStyle(document.querySelector('.install-guide-steps-wrap')).display,
    cardRect: rect(card),
    rootPE: getComputedStyle(root).pointerEvents,
    store,
    innerW: window.innerWidth,
    innerH: window.innerHeight,
    scrollW: document.documentElement.scrollWidth,
  };
});

async function waitPrompt(page, timeout = 5000) {
  await page.waitForFunction(() => {
    const root = document.getElementById('ios-install-guide');
    return root && !root.hidden && root.classList.contains('is-open') && !root.classList.contains('is-steps');
  }, null, { timeout });
}

async function main() {
  const server = await preview({ preview: { port: PORT, host: '127.0.0.1', strictPort: true }, logLevel: 'error' });
  const base = `http://127.0.0.1:${PORT}/`;
  const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const errors = [];

  try {
    /* ============ 1. iOS 主屏 Standalone：导航避开状态栏 ============ */
    console.log('\n--- iOS standalone: status bar safe area ---');
    {
      const { ctx, page } = await makeCtx(browser, errors, 'standalone', {
        standalone: true,
        insets: { top: 47, bottom: 34, left: 0, right: 0 },
      });
      await page.goto(`${base}?site=1&lang=zh-CN`, { waitUntil: 'load' });
      await sleep(2300); // 超过提示延迟：standalone 下不应出现引导
      const r = await page.evaluate(() => {
        const nav = document.querySelector('.site-nav');
        const brand = document.querySelector('.site-nav .brand');
        const lang = document.getElementById('site-lang');
        const play = document.querySelector('.site-nav .nav-play');
        const hero = document.getElementById('hero');
        const box = (el) => { const b = el.getBoundingClientRect(); return { top: b.top, bottom: b.bottom, left: b.left, right: b.right, height: b.height }; };
        const navCs = getComputedStyle(nav);
        const bodyCs = getComputedStyle(document.body);
        return {
          htmlClass: document.documentElement.className,
          nav: box(nav),
          brand: box(brand),
          lang: box(lang),
          play: box(play),
          hero: box(hero),
          navPadTop: navCs.paddingTop,
          navPadLeft: navCs.paddingLeft,
          scrollPadTop: bodyCs.scrollPaddingTop,
          guideHidden: document.getElementById('ios-install-guide').hidden,
          footerHidden: document.getElementById('footer-install').hidden,
          scrollW: document.documentElement.scrollWidth,
          innerW: window.innerWidth,
          brandText: brand.textContent.trim(),
        };
      });
      check('standalone: html 带 ios-standalone 标记', /ios-standalone/.test(r.htmlClass), r.htmlClass);
      check('standalone: 导航贴顶（背景仍铺到状态栏后面）', Math.abs(r.nav.top) <= 0.5, `top=${r.nav.top}`);
      check('standalone: 导航高度 = 60 + safeTop(47) = 107', Math.abs(r.nav.height - 107) <= 0.5, `h=${r.nav.height}`);
      check('standalone: 导航 padding-top = 47px', r.navPadTop === '47px', r.navPadTop);
      check('standalone: 品牌区完全位于状态栏下方', r.brand.top >= 47 - 0.5 && r.brand.bottom <= 107 + 0.5, `brand=${r.brand.top.toFixed(1)}~${r.brand.bottom.toFixed(1)}`);
      check('standalone: 语言选择器完全位于状态栏下方', r.lang.top >= 47 - 0.5 && r.lang.bottom <= 107 + 0.5, `lang=${r.lang.top.toFixed(1)}~${r.lang.bottom.toFixed(1)}`);
      check('standalone: 导航「立即开战」完全位于状态栏下方', r.play.top >= 47 - 0.5 && r.play.bottom <= 107 + 0.5, `play=${r.play.top.toFixed(1)}~${r.play.bottom.toFixed(1)}`);
      check('standalone: Hero 从导航底边之后开始', r.hero.top >= 107 - 0.5, `hero.top=${r.hero.top.toFixed(1)}`);
      check('standalone: 锚点滚动留白 = 60 + 47 = 107px', r.scrollPadTop === '107px', r.scrollPadTop);
      check('standalone: 不显示安装引导与页脚入口', r.guideHidden && r.footerHidden);
      check('standalone: 无横向溢出', r.scrollW <= r.innerW + 1, `${r.scrollW}/${r.innerW}`);
      await page.screenshot({ path: path.join(OUT, 'standalone-portrait.png') });

      // 滚动后导航仍吸顶且内容不回到状态栏
      await page.evaluate(() => { document.body.scrollTop = 420; });
      await sleep(250);
      const scrolled = await page.evaluate(() => {
        const nav = document.querySelector('.site-nav').getBoundingClientRect();
        const brand = document.querySelector('.site-nav .brand').getBoundingClientRect();
        return { navTop: nav.top, brandTop: brand.top, scrollTop: document.body.scrollTop };
      });
      check('standalone: 滚动后导航吸顶且品牌区仍在安全区下方', Math.abs(scrolled.navTop) <= 0.5 && scrolled.brandTop >= 47 - 0.5 && scrolled.scrollTop > 100, JSON.stringify(scrolled));
      await page.screenshot({ path: path.join(OUT, 'standalone-scrolled.png') });
      await ctx.close();
    }

    /* ============ 1b. 非刘海屏（safeTop 20） ============ */
    console.log('\n--- iOS standalone: 375x667 safeTop 20 ---');
    {
      const { ctx, page } = await makeCtx(browser, errors, 'standalone-se', {
        standalone: true,
        viewport: { width: 375, height: 667 },
        dpr: 2,
        insets: { top: 20, bottom: 0, left: 0, right: 0 },
      });
      await page.goto(`${base}?site=1&lang=zh-CN`, { waitUntil: 'load' });
      await sleep(300);
      const r = await page.evaluate(() => {
        const nav = document.querySelector('.site-nav').getBoundingClientRect();
        const brand = document.querySelector('.site-nav .brand').getBoundingClientRect();
        return { navH: nav.height, brandTop: brand.top, brandBottom: brand.bottom };
      });
      check('standalone 375×667: 导航高度 = 80 且品牌区在 20px 状态栏下方', Math.abs(r.navH - 80) <= 0.5 && r.brandTop >= 19.5 && r.brandBottom <= 80.5, JSON.stringify(r));
      await ctx.close();
    }

    /* ============ 1c. 横屏 Standalone：左右安全区 ============ */
    console.log('\n--- iOS standalone landscape: left/right safe areas ---');
    {
      const { ctx, page } = await makeCtx(browser, errors, 'standalone-landscape', {
        standalone: true,
        viewport: { width: 844, height: 390 },
        dpr: 3,
        insets: { top: 0, bottom: 21, left: 47, right: 47 },
      });
      await page.goto(`${base}?site=1&lang=zh-CN`, { waitUntil: 'load' });
      await sleep(300);
      const r = await page.evaluate(() => {
        const nav = document.querySelector('.site-nav');
        const cs = getComputedStyle(nav);
        const brand = document.querySelector('.site-nav .brand').getBoundingClientRect();
        const play = document.querySelector('.site-nav .nav-play').getBoundingClientRect();
        const hero = document.getElementById('hero').getBoundingClientRect();
        return {
          padLeft: cs.paddingLeft,
          padRight: cs.paddingRight,
          navH: nav.getBoundingClientRect().height,
          brandLeft: brand.left,
          playRight: play.right,
          heroLeft: hero.left,
          heroRight: hero.right,
          innerW: window.innerWidth,
          scrollW: document.documentElement.scrollWidth,
        };
      });
      check('standalone 横屏: 导航与 Hero 避开左右 47px 安全区', r.padLeft === '47px' && r.padRight === '47px' && r.brandLeft >= 46.5 && r.playRight <= r.innerW - 46.5 && r.heroLeft >= 46.5 && r.heroRight <= r.innerW - 46.5 && r.scrollW <= r.innerW + 1, JSON.stringify(r));
      check('standalone 横屏: 导航高度仍为 70px（顶部无状态栏）', Math.abs(r.navH - 70) <= 0.5, `h=${r.navH}`);
      await page.screenshot({ path: path.join(OUT, 'standalone-landscape.png') });
      await ctx.close();
    }

    /* ============ 2. iOS Safari 标签页：提示条 → 步骤 → 持久化 ============ */
    console.log('\n--- iOS Safari: prompt, steps, locale, persistence ---');
    {
      const { ctx, page } = await makeCtx(browser, errors, 'safari', {
        insets: { top: 0, bottom: 34, left: 0, right: 0 },
      });
      await page.goto(`${base}?site=1&lang=zh-CN`, { waitUntil: 'load' });
      await sleep(350);
      const early = await page.evaluate(() => document.getElementById('ios-install-guide').hidden);
      check('Safari: 首屏 350ms 内不弹出提示（延迟 1.6s）', early === true);

      await waitPrompt(page);
      await sleep(420); // 入场动画结束
      const p = await guideState(page);
      check('Safari: 提示条出现且为轻量态（非步骤、role=region）', p.visible && p.isOpen && !p.isSteps && p.role === 'region' && p.ariaModal === null, `role=${p.role} modal=${p.ariaModal}`);
      check('Safari: 提示标题/副标题/按钮为简体中文', p.title === ZH.title && p.sub === ZH.subtitle && p.footerText === ZH.footer && p.subKey === 'site.install.subtitle', `${p.title} | ${p.sub}`);
      check('Safari: 提示条不显示步骤区、不拦截页面点击（无蒙层）', p.stepsWrapDisplay === 'none' && p.scrimPE === 'none' && p.rootPE === 'none', `steps=${p.stepsWrapDisplay} scrim=${p.scrimPE}`);
      check('Safari: 提示条底部避开 Home 安全区（bottom ≤ 844-34-10）', p.cardRect.bottom <= 844 - 34 - 10 + 0.5 && p.cardRect.top >= 0, `card=${p.cardRect.top.toFixed(1)}~${p.cardRect.bottom.toFixed(1)}`);
      check('Safari: 提示条不超出左右视口且无横向溢出', p.cardRect.left >= 0 && p.cardRect.right <= 390 + 0.5 && p.scrollW <= p.innerW + 1, `card=${p.cardRect.left.toFixed(1)}~${p.cardRect.right.toFixed(1)}`);
      check('Safari: 页脚「添加到主屏幕」入口出现', p.footerHidden === false);
      await page.screenshot({ path: path.join(OUT, 'safari-prompt.png') });

      // 展开步骤
      await page.click('.install-guide-cta');
      await sleep(400);
      const s = await guideState(page);
      check('Safari: 点「查看步骤」展开步骤面板（dialog + 蒙层 + 焦点）', s.isSteps && s.role === 'dialog' && s.ariaModal === 'true' && s.scrimPE === 'auto' && s.stepsWrapDisplay !== 'none' && s.activeIsOk, `role=${s.role} modal=${s.ariaModal} focus=${s.activeIsOk}`);
      check('Safari: 渲染 3 步 Safari 图示文案且高亮分享按钮', s.stepCount === 3 && JSON.stringify(s.stepTexts) === JSON.stringify(ZH.safari) && s.shareIcons === 1, s.stepTexts.join(' / '));
      check('Safari: 步骤面板完整落在视口内', s.cardRect.top >= 0 && s.cardRect.bottom <= 844 - 34 - 10 + 0.5 && s.cardRect.right <= 390 + 0.5, `card=${s.cardRect.top.toFixed(1)}~${s.cardRect.bottom.toFixed(1)}`);
      await page.screenshot({ path: path.join(OUT, 'safari-steps.png') });

      // 步骤面板打开时切换语言 → 文案实时更新且无残留中文
      await page.selectOption('#site-lang-select', 'es');
      await sleep(450);
      const es = await page.evaluate(() => {
        const root = document.getElementById('ios-install-guide');
        const txt = root.innerText;
        return {
          lang: document.documentElement.lang,
          title: document.getElementById('install-guide-title').textContent,
          sub: document.getElementById('install-guide-sub').textContent,
          steps: [...root.querySelectorAll('.install-step-text')].map((n) => n.textContent),
          footer: document.getElementById('footer-install').textContent.trim(),
          han: txt.match(/[\u4e00-\u9fff]+/g) || [],
        };
      });
      check('Safari: 面板打开时切 es → 标题/副标题/步骤/页脚全部西语且无中文', es.lang === 'es' && /pantalla de inicio/.test(es.title) && /pantalla completa/.test(es.sub) && es.steps.length === 3 && es.steps.every((t) => /Compartir|Añadir|pantalla|Desliza/.test(t)) && /inicio/.test(es.footer) && es.han.length === 0, `han=${es.han.slice(0, 3).join(',')}`);
      await page.screenshot({ path: path.join(OUT, 'safari-steps-es.png') });
      await page.selectOption('#site-lang-select', 'zh-CN');
      await sleep(350);

      // 知道了 → 7 天暂缓，刷新不自动弹，但页脚入口仍在
      await page.click('[data-install-ok]');
      await sleep(200);
      const afterOk = await guideState(page);
      const week = afterOk.store ? afterOk.store.snoozeUntil - Date.now() : 0;
      check('Safari: 点「知道了」收起并写入 7 天暂缓', afterOk.hidden && afterOk.store && afterOk.store.dismissed === false && week > 6.8 * 86400000 && week <= 7 * 86400000 + 5000, `week=${(week / 86400000).toFixed(2)}d`);

      await page.reload({ waitUntil: 'load' });
      await sleep(2300);
      const afterReload = await guideState(page);
      check('Safari: 暂缓期内刷新不自动弹出，但页脚入口保留', afterReload.hidden && afterReload.footerHidden === false);

      // 页脚入口可主动打开步骤
      await page.evaluate(() => document.getElementById('footer-install').scrollIntoView({ block: 'center' }));
      await sleep(250);
      await page.click('#footer-install');
      await sleep(400);
      const reopened = await guideState(page);
      check('Safari: 页脚入口可再次打开步骤面板', reopened.isSteps && reopened.stepCount === 3 && reopened.role === 'dialog');

      // 不再提示 → 永久关闭
      await page.click('[data-install-never]');
      await sleep(200);
      const afterNever = await guideState(page);
      check('Safari: 点「不再提示」立即隐藏并永久记住、页脚入口一并隐藏', afterNever.hidden && afterNever.footerHidden && afterNever.store?.dismissed === true);
      await page.reload({ waitUntil: 'load' });
      await sleep(2300);
      const neverReload = await guideState(page);
      check('Safari: 永久关闭后刷新不再出现任何引导', neverReload.hidden && neverReload.footerHidden);

      const events = await page.evaluate(() => {
        try { return (JSON.parse(localStorage.getItem('kb-site-analytics-v1') || '[]') || []).map((e) => `${e.type}:${e.channel || ''}`); } catch { return []; }
      });
      check('Safari: 埋点记录 install_prompt / install_open / install_dismiss',
        events.includes('install_prompt:safari') && events.includes('install_open:safari') && events.includes('install_dismiss:safari'),
        events.filter((e) => e.startsWith('install_')).join(','));
      await ctx.close();
    }

    /* ============ 2b. 关闭按钮（×）→ 3 天暂缓 ============ */
    console.log('\n--- iOS Safari: close button snoozes 3 days ---');
    {
      const { ctx, page } = await makeCtx(browser, errors, 'safari-close');
      await page.goto(`${base}?site=1&lang=zh-CN`, { waitUntil: 'load' });
      await waitPrompt(page);
      await sleep(350);
      await page.click('.install-guide-close');
      await sleep(200);
      const c = await guideState(page);
      const days = c.store ? (c.store.snoozeUntil - Date.now()) / 86400000 : 0;
      check('Safari: 点关闭（×）写入 3 天暂缓并收起', c.hidden && c.store && c.store.dismissed === false && days > 2.9 && days <= 3.01, `days=${days.toFixed(2)}`);
      await page.reload({ waitUntil: 'load' });
      await sleep(2300);
      const c2 = await guideState(page);
      check('Safari: 关闭后刷新 2.3s 内不再弹出提示，页脚入口保留', c2.hidden && c2.footerHidden === false);
      await ctx.close();
    }

    /* ============ 2c. 蒙层 / Esc 关闭 ============ */
    console.log('\n--- iOS Safari: scrim & Escape close ---');
    {
      const { ctx, page } = await makeCtx(browser, errors, 'safari-scrim');
      await page.goto(`${base}?site=1&lang=zh-CN`, { waitUntil: 'load' });
      await waitPrompt(page);
      await sleep(350);
      await page.click('.install-guide-cta');
      await sleep(350);
      // 点蒙层左上角（卡片之外）
      await page.mouse.click(20, 40);
      await sleep(250);
      const closedByScrim = await guideState(page);
      check('Safari: 点击蒙层关闭步骤面板', closedByScrim.hidden && closedByScrim.store?.snoozeUntil > Date.now());

      await page.evaluate(() => { localStorage.removeItem('kb-ios-install-guide-v1'); });
      await page.reload({ waitUntil: 'load' });
      await waitPrompt(page);
      await sleep(350);
      await page.click('.install-guide-cta');
      await sleep(350);
      await page.keyboard.press('Escape');
      await sleep(250);
      const closedByEsc = await guideState(page);
      check('Safari: Esc 关闭步骤面板', closedByEsc.hidden);
      await ctx.close();
    }

    /* ============ 3. 微信内置浏览器：先用 Safari 打开 ============ */
    console.log('\n--- WeChat in-app browser ---');
    {
      const { ctx, page } = await makeCtx(browser, errors, 'wechat', { ua: WECHAT_UA });
      await page.goto(`${base}?site=1&lang=zh-CN`, { waitUntil: 'load' });
      await waitPrompt(page);
      await sleep(400);
      const p = await guideState(page);
      check('微信内置浏览器: 副标题切换为「先用 Safari 打开」', p.sub === ZH.subtitleOther && p.subKey === 'site.install.subtitleOther', p.sub);
      await page.screenshot({ path: path.join(OUT, 'wechat-prompt.png') });
      await page.click('.install-guide-cta');
      await sleep(400);
      const s = await guideState(page);
      check('微信内置浏览器: 显示非 Safari 三步引导且不高亮分享按钮', JSON.stringify(s.stepTexts) === JSON.stringify(ZH.other) && s.shareIcons === 0, s.stepTexts.join(' / '));
      check('微信内置浏览器: 步骤面板无横向溢出且在视口内', s.cardRect.left >= 0 && s.cardRect.right <= 390 + 0.5 && s.cardRect.top >= 0 && s.cardRect.bottom <= 844 + 0.5 && s.scrollW <= s.innerW + 1, `card=${s.cardRect.top.toFixed(1)}~${s.cardRect.bottom.toFixed(1)}`);
      await page.screenshot({ path: path.join(OUT, 'wechat-steps.png') });
      await ctx.close();
    }

    /* ============ 4. Chrome iOS / iPadOS 桌面 UA ============ */
    console.log('\n--- Chrome iOS & iPadOS detection ---');
    {
      const { ctx, page } = await makeCtx(browser, errors, 'crios', { ua: CRIOS_UA });
      await page.goto(`${base}?site=1&lang=zh-CN`, { waitUntil: 'load' });
      await waitPrompt(page);
      const p = await guideState(page);
      check('Chrome iOS: 识别为非 Safari，提示先用 Safari 打开', p.sub === ZH.subtitleOther, p.sub);
      await ctx.close();
    }
    {
      const { ctx, page } = await makeCtx(browser, errors, 'ipad', {
        ua: IPAD_UA,
        ipadDesktop: true,
        viewport: { width: 820, height: 1180 },
        dpr: 2,
      });
      await page.goto(`${base}?site=1&lang=zh-CN`, { waitUntil: 'load' });
      await waitPrompt(page);
      const p = await guideState(page);
      check('iPadOS 桌面 UA: 识别为 iOS Safari 并弹出提示', p.sub === ZH.subtitle && p.stepCount === 3, p.sub);
      await page.screenshot({ path: path.join(OUT, 'ipad-prompt.png') });
      await ctx.close();
    }

    /* ============ 5. 直接进入游戏（?play=1）时不弹提示 ============ */
    console.log('\n--- site hidden (direct game) ---');
    {
      const { ctx, page } = await makeCtx(browser, errors, 'hidden-site');
      await page.goto(`${base}?site=1&lang=zh-CN`, { waitUntil: 'domcontentloaded' });
      await page.evaluate(() => { document.getElementById('site-root').hidden = true; });
      await sleep(2300);
      const hidden = await page.evaluate(() => document.getElementById('ios-install-guide').hidden);
      check('官网隐藏（直接进游戏）时不弹安装提示', hidden === true);
      await ctx.close();
    }

    /* ============ 6. 桌面端 & Android：不显示引导、导航保持 70px ============ */
    console.log('\n--- desktop & Android unaffected ---');
    {
      const { ctx, page } = await makeCtx(browser, errors, 'desktop', {
        ua: DESKTOP_UA,
        viewport: { width: 1280, height: 800 },
        dpr: 1,
        isMobile: false,
        hasTouch: false,
      });
      await page.goto(`${base}?site=1&lang=zh-CN`, { waitUntil: 'load' });
      await sleep(2300);
      const r = await page.evaluate(() => {
        const nav = document.querySelector('.site-nav').getBoundingClientRect();
        return {
          navH: nav.height,
          guideHidden: document.getElementById('ios-install-guide').hidden,
          footerHidden: document.getElementById('footer-install').hidden,
          overflow: document.documentElement.scrollWidth - window.innerWidth,
        };
      });
      check('桌面端: 不显示引导与页脚入口，导航高度仍为 70px，无溢出', r.guideHidden && r.footerHidden && Math.abs(r.navH - 70) <= 0.5 && r.overflow <= 1, JSON.stringify(r));
      await page.screenshot({ path: path.join(OUT, 'desktop.png') });
      await ctx.close();
    }
    {
      const { ctx, page } = await makeCtx(browser, errors, 'android', { ua: ANDROID_UA, dpr: 2 });
      await page.goto(`${base}?site=1&lang=zh-CN`, { waitUntil: 'load' });
      await sleep(2300);
      const r = await page.evaluate(() => ({
        guideHidden: document.getElementById('ios-install-guide').hidden,
        footerHidden: document.getElementById('footer-install').hidden,
        navH: document.querySelector('.site-nav').getBoundingClientRect().height,
      }));
      check('Android: 不显示 iOS 引导，导航高度 60px', r.guideHidden && r.footerHidden && Math.abs(r.navH - 60) <= 0.5, JSON.stringify(r));
      await ctx.close();
    }

    check('全流程无 JS 报错', errors.length === 0, errors.slice(0, 3).join(' | '));
  } finally {
    await browser.close();
    await server.httpServer.close();
  }

  const passed = results.filter((r) => r.pass).length;
  console.log(`\n===== iOS install QA SUMMARY: ${passed}/${results.length} passed =====`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
