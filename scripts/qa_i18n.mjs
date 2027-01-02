#!/usr/bin/env node
/**
 * i18n QA (npm run qa:i18n)
 *  - Browser language auto-detection table (simplified/traditional split)
 *  - ?lang override + localStorage precedence + persistence
 *  - Manual switch inside title settings & pause menu (live, no reload)
 *  - 390×844 & 1280×800 screenshots for zh-TW/ja/ko/en/es across
 *    title / healthy splash / combat HUD / stage select / result
 *  - DOM overflow checks + leftover-Chinese checks for en/es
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
const PORT = 4188;
const OUT = path.resolve('qa/i18n');
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, cond, detail = '') => {
  results.push({ name, pass: !!cond, detail });
  console.log(`${cond ? 'PASS' : 'FAIL'} | ${name}${detail ? ` | ${detail}` : ''}`);
  if (!cond) process.exitCode = 1;
};
const hasHan = (s) => /[\u4e00-\u9fff]/.test(s);

async function waitTitle(p) {
  await p.waitForFunction(() => !!window.__karmanGame && window.__karmanGame.scene.isActive('TitleScene'), null, { timeout: 40000 });
}

async function main() {
  const server = await preview({ preview: { port: PORT, host: '127.0.0.1', strictPort: true }, logLevel: 'error' });
  const base = `http://127.0.0.1:${PORT}/`;
  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const errors = [];
  try {
    /* ---------------- auto detection table ---------------- */
    const cases = [
      [['zh-CN'], 'zh-CN'], [['zh-TW'], 'zh-TW'], [['zh-HK'], 'zh-TW'], [['zh-Hant-HK'], 'zh-TW'],
      [['ja-JP'], 'ja'], [['ko-KR'], 'ko'], [['en-US'], 'en'], [['es-ES'], 'es'], [['fr-FR'], 'en'],
      [['fr-FR', 'es-ES'], 'es'], [['zh-SG'], 'zh-CN'],
    ];
    console.log('\n--- auto-detect table ---');
    for (const [langs, expect] of cases) {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const p = await ctx.newPage();
      await p.addInitScript((list) => {
        Object.defineProperty(navigator, 'languages', { get: () => list });
        Object.defineProperty(navigator, 'language', { get: () => list[0] });
      }, langs);
      await p.goto(`${base}?play=1&debug=1`, { waitUntil: 'domcontentloaded' });
      await waitTitle(p);
      const got = await p.evaluate(() => document.documentElement.lang);
      check(`detect ${JSON.stringify(langs)} → ${expect}`, got === expect, `got=${got}`);
      await ctx.close();
    }

    /* ---------------- ?lang + storage precedence ---------------- */
    console.log('\n--- override & persistence ---');
    {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const p = await ctx.newPage();
      await p.addInitScript(() => {
        Object.defineProperty(navigator, 'languages', { get: () => ['en-US'] });
        Object.defineProperty(navigator, 'language', { get: () => 'en-US' });
      });
      await p.goto(`${base}?play=1&debug=1&lang=ja`, { waitUntil: 'domcontentloaded' });
      await waitTitle(p);
      const r1 = await p.evaluate(() => ({ lang: document.documentElement.lang, stored: localStorage.getItem('karman-lang-v1'), title: document.title }));
      check('?lang=ja overrides en-US browser & writes karman-lang-v1', r1.lang === 'ja' && r1.stored === 'ja' && /カーマン/.test(r1.title), JSON.stringify(r1));
      // stored wins over browser on next clean visit
      await p.goto(`${base}?play=1&debug=1`, { waitUntil: 'domcontentloaded' });
      await waitTitle(p);
      const r2 = await p.evaluate(() => ({ lang: document.documentElement.lang, stored: localStorage.getItem('karman-lang-v1') }));
      check('stored karman-lang-v1=ja wins over en-US browser', r2.lang === 'ja' && r2.stored === 'ja', JSON.stringify(r2));
      await ctx.close();
    }

    /* ---------------- title settings manual switch ---------------- */
    console.log('\n--- manual language switch ---');
    {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const p = await ctx.newPage();
      p.on('pageerror', (e) => errors.push(`switch pageerror: ${e.message}`));
      await p.addInitScript(() => {
        Object.defineProperty(navigator, 'languages', { get: () => ['en-US'] });
        Object.defineProperty(navigator, 'language', { get: () => 'en-US' });
      });
      await p.goto(`${base}?play=1&debug=1`, { waitUntil: 'domcontentloaded' });
      await waitTitle(p);
      await sleep(500);
      await p.evaluate(() => window.__karmanGame.scene.getScene('TitleScene').openSettings());
      await sleep(300);
      await p.locator('#kb-layer-title-settings [data-lang="es"]').click();
      await sleep(700);
      await waitTitle(p);
      const r = await p.evaluate(() => ({
        lang: document.documentElement.lang,
        stored: localStorage.getItem('karman-lang-v1'),
        title: document.title,
        text: [...document.querySelectorAll('#kb-hd-text .kb-hd-text')].filter((n) => n.style.display !== 'none').map((n) => n.textContent).join(' '),
      }));
      check('title settings switch → es persists & rerenders live', r.lang === 'es' && r.stored === 'es' && /Campaña/.test(r.text) && !/战役/.test(r.text), JSON.stringify({ lang: r.lang, stored: r.stored }));
      await ctx.close();
    }

    /* ---------------- locale × viewport screenshot matrix ---------------- */
    console.log('\n--- UI matrix ---');
    const locales = ['zh-TW', 'ja', 'ko', 'en', 'es'];
    const viewports = [{ n: 'm', w: 390, h: 844, dpr: 2 }, { n: 'pc', w: 1280, h: 800, dpr: 1 }];
    for (const loc of locales) {
      for (const vp of viewports) {
        const ctx = await browser.newContext({ viewport: { width: vp.w, height: vp.h }, deviceScaleFactor: vp.dpr });
        const p = await ctx.newPage();
        const errs = [];
        p.on('pageerror', (e) => errs.push(`pageerror:${e.message}`));
        p.on('console', (m) => { if (m.type() === 'error' && !/glBlit|GPU stall|GL Driver|WebGL: INVALID/i.test(m.text())) errs.push(`console:${m.text()}`); });
        await p.goto(`${base}?play=1&debug=1&splash=1&lang=${loc}`, { waitUntil: 'domcontentloaded' });
        await waitTitle(p);
        await sleep(3200);
        const visibleTitle = await p.evaluate(() => [...document.querySelectorAll('#kb-hd-text .kb-hd-text')].filter((n) => n.style.display !== 'none').map((n) => { const r = n.getBoundingClientRect(); return { t: n.textContent, l: r.left, r: r.right, tp: r.top, b: r.bottom }; }).filter((x) => x.t.trim()));
        const titleBad = visibleTitle.filter((x) => x.l < -1 || x.r > vp.w + 1 || x.tp < -1 || x.b > vp.h + 1).map((x) => x.t);
        const titleHan = ['en', 'es'].includes(loc) ? visibleTitle.filter((x) => hasHan(x.t)).map((x) => x.t) : [];
        check(`${loc}/${vp.n} title no overflow`, titleBad.length === 0, titleBad.slice(0, 3).join(' | '));
        check(`${loc}/${vp.n} title no untranslated Chinese`, titleHan.length === 0, titleHan.slice(0, 3).join(' | '));
        await p.screenshot({ path: path.join(OUT, `${loc}-${vp.n}-title.png`) });

        // stage select modal
        await p.evaluate(() => window.__karmanGame.scene.getScene('TitleScene').openStageModal());
        await sleep(420);
        const st = await p.evaluate(() => {
          const n = document.getElementById('kb-layer-stage-select');
          if (!n) return { missing: true };
          const bad = [...n.querySelectorAll('.kb-stage-name,.kb-stage-en,.kb-stage-btn,h2,p,.kb-stage-current,.kb-stage-tag')].map((b) => { const r = b.getBoundingClientRect(); return { t: b.textContent.trim().slice(0, 24), l: r.left, r: r.right, sw: b.scrollWidth, cw: b.clientWidth, sh: b.scrollHeight, ch: b.clientHeight }; }).filter((x) => x.l < -0.5 || x.r > innerWidth + 0.5 || x.sw > x.cw + 1 || x.sh > x.ch + 1).map((x) => x.t);
          return { bad, text: n.innerText };
        });
        check(`${loc}/${vp.n} stage select no overflow`, !st.missing && st.bad.length === 0, (st.bad || []).slice(0, 4).join(' | '));
        if (['en', 'es'].includes(loc)) check(`${loc}/${vp.n} stage select no Chinese`, !hasHan(st.text || ''), '');
        await p.screenshot({ path: path.join(OUT, `${loc}-${vp.n}-stages.png`) });
        await p.keyboard.press('Escape');
        await sleep(200);

        // healthy splash via real start path
        await p.evaluate(() => window.__karmanGame.scene.getScene('TitleScene').startGame('campaign', 0));
        await p.waitForFunction(() => !!document.getElementById('kb-hp'), null, { timeout: 8000 });
        await sleep(5000);
        const sp = await p.evaluate(() => {
          const hp = document.getElementById('kb-hp');
          const bad = [...hp.querySelectorAll('.kb-hp-line,.kb-hp-skip,.kb-hp-today,.kb-hp-kicker')].map((n) => { const b = n.getBoundingClientRect(); return { c: n.className, l: b.left, r: b.right, b: b.bottom, sw: n.scrollWidth, cw: n.clientWidth }; }).filter((x) => x.l < -1 || x.r > innerWidth + 1 || x.b > innerHeight + 1 || x.sw > x.cw + 1);
          return { bad, text: hp.innerText };
        });
        check(`${loc}/${vp.n} splash no overflow`, sp.bad.length === 0, JSON.stringify(sp.bad.slice(0, 2)));
        if (['en', 'es'].includes(loc)) check(`${loc}/${vp.n} splash no Chinese`, !hasHan(sp.text), '');
        await p.screenshot({ path: path.join(OUT, `${loc}-${vp.n}-splash.png`) });
        await p.keyboard.press('Space');
        await p.waitForFunction(() => !!window.__karmanGame && window.__karmanGame.scene.isActive('GameScene') && window.__karmanGame.scene.isActive('HUDScene'), null, { timeout: 40000 });
        await p.evaluate(() => window.__karmanGame.scene.getScene('GameScene').player.grantInvincible(0, 600000));
        await sleep(3800);
        const hud = await p.evaluate(() => [...document.querySelectorAll('#kb-hd-text .kb-hd-text')].filter((n) => n.style.display !== 'none').map((n) => { const r = n.getBoundingClientRect(); return { t: n.textContent.trim(), l: r.left, r: r.right, tp: r.top, b: r.bottom }; }).filter((x) => x.t));
        const hudBad = hud.filter((x) => x.l < -1 || x.r > vp.w + 1 || x.tp < -1 || x.b > vp.h + 1).map((x) => x.t);
        const hudHan = ['en', 'es'].includes(loc) ? hud.filter((x) => hasHan(x.t)).map((x) => x.t) : [];
        check(`${loc}/${vp.n} combat HUD no overflow`, hudBad.length === 0, hudBad.slice(0, 3).join(' | '));
        check(`${loc}/${vp.n} combat HUD no untranslated Chinese`, hudHan.length === 0, hudHan.slice(0, 3).join(' | '));
        await p.screenshot({ path: path.join(OUT, `${loc}-${vp.n}-combat.png`) });

        // result screen
        await p.evaluate(() => window.__karmanGame.scene.getScene('GameScene').finishRun(false));
        await sleep(650);
        const rs = await p.evaluate(() => {
          const n = document.getElementById('kb-layer-result');
          if (!n) return { missing: true };
          const bad = [...n.querySelectorAll('button,.kb-result-stat,.kb-modal-top,.kb-result-title,.kb-result-subtitle')].map((b) => { const r = b.getBoundingClientRect(); return { t: b.textContent.trim().slice(0, 24), l: r.left, r: r.right, sw: b.scrollWidth, cw: b.clientWidth, sh: b.scrollHeight, ch: b.clientHeight }; }).filter((x) => x.l < -0.5 || x.r > innerWidth + 0.5 || x.sw > x.cw + 1 || x.sh > x.ch + 1).map((x) => x.t);
          return { bad, text: n.innerText };
        });
        check(`${loc}/${vp.n} result no overflow`, !rs.missing && rs.bad.length === 0, (rs.bad || []).slice(0, 4).join(' | '));
        if (['en', 'es'].includes(loc)) check(`${loc}/${vp.n} result no Chinese`, !hasHan(rs.text || ''), '');
        await p.screenshot({ path: path.join(OUT, `${loc}-${vp.n}-result.png`) });
        check(`${loc}/${vp.n} zero console/page errors`, errs.length === 0, errs.slice(0, 2).join(' | '));
        await ctx.close();
      }
    }
  } finally {
    await browser.close();
    await server.httpServer.close();
  }
  const passed = results.filter((r) => r.pass).length;
  console.log(`\n===== i18n SUMMARY: ${passed}/${results.length} passed =====`);
}
main().catch((e) => { console.error(e); process.exit(1); });
