#!/usr/bin/env node
/**
 * 「FLIGHT ADVISORY · 飞行间歇」幕间 QA（无头 Chrome）
 *
 * 覆盖视口：390×844 DPR3（safe-area 47/34, touch）、1280×800 DPR2（desktop）。
 *
 * Flow A（自然倒计时）：
 *   - 点击「战役远征」→ 立刻出现 #kb-hp，且 GameScene / HUDScene 未启动、仅 TitleScene 活跃；
 *   - 350ms 内点屏幕任意处不会跳过（防误触）；
 *   - 逐条读取 4 行文案（逐字比对）、4 处暖金高亮、无边框/无卡片、行高 1.85、不裁切；
 *   - 截图 early（约 1.1s）/ mid（约 6.2s，4 行完全入场）/ end（『出发』出现瞬间）/ after（进入战斗）；
 *   - 倒计时结束（≈12s）自动进入 GameScene；早于 12s 时 GameScene 始终未启动；
 *   - 进入后 `retryFromResult()`（结算页「重新挑战」）不再弹幕间。
 *
 * Flow B（跳过与记忆，全新 context）：
 *   - 首领连战 → 幕间 → 跳过按钮（手机）/ Space（PC）→ 进入 bossRush；
 *   - 返回标题 → 出征关卡 → 选 03 → 直接出发 → 幕间 → 点空白处 / Esc → 进入该关；
 *   - 返回标题 → 战役远征 → 幕间 → 「今日跳过」→ localStorage 记录当日 YYYY-MM-DD 并进入战斗；
 *   - 再次返回标题 → 战役远征 → 不再弹幕间，直接开打；
 *   - 把记录改成昨天 → 再次点击 → 幕间恢复弹出。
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

const PORT = 4191;
const SHOT_DIR = path.resolve('qa/healthy-splash');
fs.mkdirSync(SHOT_DIR, { recursive: true });

const LINES = [
  '虚拟世界很大，但屏幕之外的天空更高。',
  '这里的角色可以无限复活，但你的腰椎、视力和今天只有一次。',
  '真正的满级大佬，既能在副本里杀伐果断，也能在现实里全身而退。',
  '适时按个暂停吧，外面的风，是不用付费的DLC。',
];
const HIGHLIGHTS = ['天空更高', '只有一次', '全身而退', '不用付费的DLC'];
const KICKER = 'FLIGHT ADVISORY · 飞行间歇';
const HINT = '点击跳过 · 键盘 Space / Enter / Esc';
const SKIP_KEY = 'kb_healthy_play_skip_date';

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

async function makePage(browser, vp, errors, suffix) {
  const ctx = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    deviceScaleFactor: vp.dpr,
    isMobile: vp.touch,
    hasTouch: vp.touch,
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${suffix} pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/glBlitFramebufferANGLE|Blit feedback loop|GPU stall|GL Driver|WebGL: INVALID/i.test(m.text())) {
      errors.push(`${suffix} console: ${m.text()}`);
    }
  });
  if (vp.safeTop || vp.safeBottom) {
    const cdp = await ctx.newCDPSession(page);
    try {
      await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: vp.safeTop, bottom: vp.safeBottom, left: 0, right: 0 } });
    } catch (e) {
      console.log('safe-area override unavailable:', e.message);
    }
  }
  return { ctx, page };
}

const tapAt = async (page, vp, pt) => {
  if (vp.touch) await page.touchscreen.tap(pt.x, pt.y);
  else await page.mouse.click(pt.x, pt.y);
};

const openTitle = async (page, base) => {
  await page.goto(`${base}/?play=1&debug=1`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => {
    const g = window.__karmanGame;
    return !!g && g.scene.isActive('TitleScene') && !!g.scene.getScene('TitleScene').contentWrap;
  }, null, { timeout: 30000 });
  await sleep(700);
};

const titlePoints = (page) => page.evaluate(() => {
  const g = window.__karmanGame;
  const ts = g.scene.getScene('TitleScene');
  const canvas = document.querySelector('#game-container canvas').getBoundingClientRect();
  const scale = canvas.width / 540;
  const wy = ts.contentWrap?.y ?? 0;
  const at = (gx, gy) => ({ x: canvas.left + gx * scale, y: canvas.top + (wy + gy) * scale });
  return {
    campaign: at(270, 500),
    stageSel: at(270, 588),
    bossRush: at(141, 669),
    endless: at(399, 669),
  };
});

const waitGame = (page, timeout = 8000) => page.waitForFunction(() => {
  const g = window.__karmanGame;
  return !!g && g.scene.isActive('GameScene') && g.scene.isActive('HUDScene') && !!g.scene.getScene('HUDScene').state;
}, null, { timeout });

const backToTitle = async (page) => {
  await page.evaluate(() => {
    const g = window.__karmanGame;
    const gs = g.scene.getScene('GameScene');
    if (gs && gs.sys && gs.sys.isActive && gs.sys.isActive()) gs.exitToTitle();
    else g.scene.start('TitleScene');
  });
  await page.waitForFunction(() => {
    const g = window.__karmanGame;
    return g.scene.isActive('TitleScene') && !g.scene.isActive('GameScene') && !!g.scene.getScene('TitleScene').contentWrap;
  }, null, { timeout: 15000 });
  // A returned run leaves a checkpoint behind: tapping 战役远征 would then open
  // the overwrite-confirm dialog instead of the splash. Clear it so this suite
  // exercises the plain title → start → splash path.
  await page.evaluate(() => { try { localStorage.removeItem('karman-checkpoint-v1'); } catch { /* ignore */ } });
  await sleep(650);
};

async function readSplash(page) {
  return page.evaluate(() => {
    const root = document.getElementById('kb-hp');
    if (!root) return null;
    const q = (s) => root.querySelector(s);
    const qa = (s) => [...root.querySelectorAll(s)];
    const rect = (el) => { const r = el.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; };
    const probe = document.createElement('div');
    probe.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;visibility:hidden;padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px);';
    document.body.appendChild(probe);
    const ps = getComputedStyle(probe);
    const safeTop = parseFloat(ps.paddingTop) || 0;
    const safeBottom = parseFloat(ps.paddingBottom) || 0;
    probe.remove();
    const lines = qa('.kb-hp-line');
    const poem = q('.kb-hp-poem');
    const pcs = getComputedStyle(poem);
    const btn = q('[data-hp="skip"]');
    const bcs = getComputedStyle(btn);
    const hls = qa('.kb-hp-hl');
    const lineInfo = lines.map((p) => {
      const cs = getComputedStyle(p);
      const fs = parseFloat(cs.fontSize);
      const lh = parseFloat(cs.lineHeight);
      // count visual line boxes of the paragraph via Range rects
      const range = document.createRange();
      range.selectNodeContents(p);
      const rects = [...range.getClientRects()].filter((r) => r.width > 0.5 && r.height > 0.5);
      const rows = new Map();
      for (const r of rects) {
        const key = Math.round(r.top);
        rows.set(key, (rows.get(key) || 0) + r.width);
      }
      const sorted = [...rows.entries()].sort((a, b) => a[0] - b[0]);
      const lastW = sorted.length ? sorted[sorted.length - 1][1] : 0;
      return {
        text: p.textContent,
        rect: rect(p),
        opacity: parseFloat(cs.opacity),
        filter: cs.filter,
        fontSize: fs,
        lineHeight: lh,
        ratio: lh / fs,
        lineCount: sorted.length,
        lastLineWidth: lastW,
        lastLineChars: lastW / fs,
      };
    });
    return {
      vw: innerWidth,
      vh: innerHeight,
      safeTop,
      safeBottom,
      root: rect(root),
      rootBg: getComputedStyle(root).backgroundColor,
      skyOpacity: parseFloat(getComputedStyle(q('.kb-hp-sky')).opacity),
      skyBg: getComputedStyle(q('.kb-hp-sky')).backgroundImage,
      kicker: { text: q('.kb-hp-kicker').textContent, rect: rect(q('.kb-hp-kicker')) },
      lines: lineInfo,
      hl: hls.map((n) => ({ text: n.textContent, color: getComputedStyle(n).color, weight: getComputedStyle(n).fontWeight })),
      poem: { border: pcs.borderTopWidth + ' ' + pcs.borderTopStyle, shadow: pcs.boxShadow, bg: pcs.backgroundColor },
      btn: {
        rect: rect(btn),
        minHeight: bcs.minHeight,
        radius: bcs.borderRadius,
        bg: bcs.backgroundColor,
        backdrop: bcs.backdropFilter || bcs.webkitBackdropFilter || '',
        label: q('[data-hp="label"]').textContent,
        labelGo: q('[data-hp="label"]').classList.contains('is-go'),
      },
      today: { rect: rect(q('[data-hp="today"]')), text: q('[data-hp="today"]').textContent },
      hint: q('.kb-hp-hint').textContent,
      hintKeyDisplay: getComputedStyle(q('.kb-hp-hint-key')).display,
      ring: { dasharray: q('.kb-hp-ring-bar').style.strokeDasharray, dashoffset: parseFloat(q('.kb-hp-ring-bar').style.strokeDashoffset || '0') },
      wisps: qa('.kb-hp-wisp').length,
      motes: qa('.kb-hp-mote').length,
      wispAnimated: getComputedStyle(q('.kb-hp-wisp')).animationName,
    };
  });
}

async function analyzeShot(page, buffer) {
  return page.evaluate(async (b64) => {
    const im = new Image();
    im.src = 'data:image/png;base64,' + b64;
    await im.decode();
    const c = document.createElement('canvas');
    c.width = im.width; c.height = im.height;
    const x = c.getContext('2d');
    x.drawImage(im, 0, 0);
    const avg = (y0, y1) => {
      const d = x.getImageData(0, Math.floor(y0), im.width, Math.max(1, Math.floor(y1 - y0))).data;
      let r = 0, g = 0, b = 0, n = 0;
      for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
      return { r: Math.round(r / n), g: Math.round(g / n), b: Math.round(b / n) };
    };
    return { w: im.width, h: im.height, top: avg(im.height * 0.02, im.height * 0.1), bottom: avg(im.height * 0.9, im.height * 0.98) };
  }, buffer.toString('base64'));
}

/* ------------------------------------------------------------------ */
/*  Flow A — natural countdown + typography / guard / retry            */
/* ------------------------------------------------------------------ */

async function flowNatural(browser, base, vp, tag, errors) {
  const { ctx, page } = await makePage(browser, vp, errors, tag);
  await openTitle(page, base);
  const pts = await titlePoints(page);

  // Install a page-side observer so the 350 ms guard is measured precisely:
  // __hpSeen = the microtask #kb-hp is inserted, __hpTap = a synthetic
  // pointerdown fired 60 ms later (CDP touch dispatch itself takes ~400 ms in
  // headless, which would land after the guard and test nothing).
  await page.evaluate(() => {
    window.__hpSeen = 0;
    window.__hpTap = null;
    const obs = new MutationObserver((_m, o) => {
      const root = document.getElementById('kb-hp');
      if (root) {
        window.__hpSeen = performance.now();
        o.disconnect();
        window.setTimeout(() => {
          window.__hpTap = Math.round(performance.now() - window.__hpSeen);
          root.dispatchEvent(new PointerEvent('pointerdown', {
            bubbles: true, cancelable: true, pointerId: 77, pointerType: 'touch', isPrimary: true, button: 0,
          }));
        }, 60);
      }
    });
    obs.observe(document.body, { childList: true });
  });
  const tClick = Date.now();
  await tapAt(page, vp, pts.campaign);
  await page.waitForFunction(() => !!document.getElementById('kb-hp'), null, { timeout: 2500, polling: 'raf' });
  const tOpen = Date.now();
  check(`${tag} splash opens right after pressing 战役远征`, tOpen - tClick < 950, `+${tOpen - tClick}ms`);

  const during = await page.evaluate(() => {
    const g = window.__karmanGame;
    return {
      active: g.scene.getScenes(true).map((s) => s.scene.key),
      gameActive: g.scene.isActive('GameScene'),
      hudActive: g.scene.isActive('HUDScene'),
    };
  });
  check(`${tag} GameScene/HUDScene NOT started while splash is up`, !during.gameActive && !during.hudActive && during.active.join(',') === 'TitleScene', JSON.stringify(during));

  /* ---- 350 ms anti-ghost-tap guard ---- */
  await sleep(260);
  const guarded = await page.evaluate(() => {
    const root = document.getElementById('kb-hp');
    const g = window.__karmanGame;
    return {
      hp: !!root,
      leaving: root ? root.classList.contains('is-leaving') : null,
      gameActive: g.scene.isActive('GameScene'),
      label: root ? root.querySelector('[data-hp="label"]').textContent : null,
      tapDt: window.__hpTap,
    };
  });
  check(`${tag} pointerdown inside first 350ms does NOT skip`, guarded.hp && guarded.leaving === false && !guarded.gameActive && guarded.tapDt !== null && guarded.tapDt >= 30 && guarded.tapDt < 350, JSON.stringify(guarded));

  /* ---- early screenshot (~1.1s: sky brightening, line 1 entering) ---- */
  await sleep(Math.max(0, 1150 - (Date.now() - tOpen)));
  await page.screenshot({ path: path.join(SHOT_DIR, `${tag}-splash-early.png`) });

  /* ---- mid: all four lines fully entered ---- */
  await sleep(Math.max(0, 6300 - (Date.now() - tOpen)));
  const midShot = await page.screenshot({ path: path.join(SHOT_DIR, `${tag}-splash-mid.png`) });
  const s = await readSplash(page);
  check(`${tag} splash root covers the full 100dvh viewport`, !!s && s.root.t === 0 && s.root.l === 0 && Math.abs(s.root.w - s.vw) <= 1 && Math.abs(s.root.h - s.vh) <= 1, JSON.stringify({ root: s?.root, vw: s?.vw, vh: s?.vh }));
  check(`${tag} kicker「${KICKER}」visible below the notch & clear of 今日跳过`, !!s && s.kicker.text === KICKER && s.kicker.rect.t >= s.safeTop + 4 && s.kicker.rect.r <= s.vw && s.kicker.rect.r <= s.today.rect.l - 6, JSON.stringify({ kicker: s?.kicker?.rect, today: s?.today?.rect }));
  check(`${tag} four lines are verbatim`, !!s && s.lines.length === 4 && s.lines.every((l, i) => l.text === LINES[i]), JSON.stringify(s?.lines.map((l) => l.text)));
  check(`${tag} four warm-gold highlights exact`, !!s && s.hl.map((h) => h.text).join('|') === HIGHLIGHTS.join('|') && s.hl.every((h) => h.color === 'rgb(255, 226, 166)' && Number(h.weight) >= 600), JSON.stringify(s?.hl));
  check(`${tag} poem has no card/border/frame`, !!s && s.poem.border === '0px none' && s.poem.shadow === 'none' && /rgba\(0, 0, 0, 0\)|transparent/.test(s.poem.bg), JSON.stringify(s?.poem));
  check(`${tag} all lines entered (opacity 1, blur cleared)`, !!s && s.lines.every((l) => l.opacity === 1 && l.filter === 'none'), JSON.stringify(s?.lines.map((l) => [l.opacity, l.filter])));
  check(`${tag} line-height ≈ 1.85`, !!s && s.lines.every((l) => Math.abs(l.ratio - 1.85) <= 0.02), s?.lines.map((l) => l.ratio.toFixed(2)).join(','));
  const clipped = s ? s.lines.filter((l) => l.rect.l < -0.5 || l.rect.r > s.vw + 0.5 || l.rect.t < s.safeTop - 0.5 || l.rect.b > s.vh - s.safeBottom + 0.5) : [];
  check(`${tag} no line clipped by viewport / safe area`, !!s && clipped.length === 0, clipped.map((l) => JSON.stringify(l.rect)).join(' | '));
  check(`${tag} no orphan last line (every wrapped tail ≥ 2.2 chars)`, !!s && s.lines.every((l) => l.lineCount === 1 || l.lastLineChars >= 2.2), s?.lines.map((l) => `${l.lineCount}L/${l.lastLineChars.toFixed(1)}c`).join(' '));
  check(`${tag} lines sit between kicker and skip button`, !!s && s.lines.every((l) => l.rect.t > s.kicker.rect.b && l.rect.b < s.btn.rect.t), '');
  check(`${tag} skip button ≥44px, frosted capsule, hugs bottom safe area`, !!s && s.btn.rect.h >= 44 && s.btn.rect.b <= s.vh - s.safeBottom - 4 && s.btn.rect.t > s.vh * 0.7 && parseFloat(s.btn.minHeight) >= 44 && /999px/.test(s.btn.radius) && /blur/.test(s.btn.backdrop) && /rgba\(/.test(s.btn.bg), JSON.stringify(s?.btn));
  check(`${tag} skip label starts with 跳过 · Ns`, !!s && /^跳过 · \d+s$/.test(s.btn.label), s?.btn.label);
  check(`${tag} ring has circumference dasharray + shrinking offset`, !!s && parseFloat(s.ring.dasharray) > 50 && s.ring.dashoffset > 0 && s.ring.dashoffset < parseFloat(s.ring.dasharray), JSON.stringify(s?.ring));
  check(`${tag} hint text exact · keyboard part ${vp.touch ? 'hidden on touch' : 'shown on desktop'}`, !!s && s.hint === HINT && (vp.touch ? s.hintKeyDisplay === 'none' : s.hintKeyDisplay !== 'none'), `${s?.hint} / keyDisplay=${s?.hintKeyDisplay}`);
  check(`${tag} 今日跳过 micro button present inside top safe area`, !!s && s.today.text === '今日跳过' && s.today.rect.t >= s.safeTop && s.today.rect.r <= s.vw && s.today.rect.h >= 36, JSON.stringify(s?.today));
  check(`${tag} wind layer: 13 wisps + 9 motes, animated`, !!s && s.wisps === 13 && s.motes === 9 && s.wispAnimated === 'kb-hp-wisp-drift', `${s?.wisps}/${s?.motes}/${s?.wispAnimated}`);
  check(`${tag} dawn sky fully brightened by 1.2s`, !!s && s.skyOpacity === 1 && /linear-gradient/.test(s.skyBg), `opacity=${s?.skyOpacity}`);

  const shotPx = await analyzeShot(page, midShot);
  check(`${tag} dawn sky: indigo top / warm horizon bottom`, shotPx.top.b > shotPx.top.r && shotPx.bottom.r > shotPx.bottom.b, JSON.stringify({ top: shotPx.top, bottom: shotPx.bottom }));

  /* ---- still no GameScene at 10.9s ---- */
  await sleep(Math.max(0, 10900 - (Date.now() - tOpen)));
  const still = await page.evaluate(() => {
    const g = window.__karmanGame;
    return { active: g.scene.getScenes(true).map((s) => s.scene.key), hp: !!document.getElementById('kb-hp'), label: document.querySelector('#kb-hp [data-hp="label"]')?.textContent };
  });
  void still;
  check(`${tag} at ~10.9s still reading: GameScene has not started`, still.hp && still.active.join(',') === 'TitleScene', JSON.stringify(still));

  /* ---- label flips to 出发 in the trailing 0.5s ---- */
  await page.waitForFunction(() => document.querySelector('#kb-hp [data-hp="label"]')?.textContent === '出发', null, { timeout: 2500, polling: 33 });
  const tGo = Date.now();
  const endLabel = await page.evaluate(() => document.querySelector('#kb-hp [data-hp="label"]')?.textContent);
  await page.screenshot({ path: path.join(SHOT_DIR, `${tag}-splash-end.png`) });
  check(`${tag} label switches to「出发」in last 0.5s`, endLabel === '出发' && tGo - tOpen >= 10900 && tGo - tOpen <= 12700, `at +${tGo - tOpen}ms`);

  await waitGame(page, 6000);
  const tEnter = Date.now();
  const elapsed = tEnter - tOpen;
  check(`${tag} auto-enters GameScene when countdown hits 0 (~12s)`, elapsed >= 11800 && elapsed <= 16500, `+${elapsed}ms`);
  await page.waitForFunction(() => !document.getElementById('kb-hp'), null, { timeout: 3000 });
  const afterClean = await page.evaluate(() => ({
    hp: !!document.getElementById('kb-hp'),
    bodyFlag: document.body.classList.contains('kb-hp-open'),
    game: window.__karmanGame.scene.isActive('GameScene'),
    hud: window.__karmanGame.scene.isActive('HUDScene'),
  }));
  check(`${tag} splash DOM removed + body flag cleared after entering`, !afterClean.hp && !afterClean.bodyFlag && afterClean.game && afterClean.hud, JSON.stringify(afterClean));
  await sleep(700);
  await page.screenshot({ path: path.join(SHOT_DIR, `${tag}-after-enter.png`) });

  /* ---- retry from settlement never re-opens the splash ---- */
  await page.evaluate(() => window.__karmanGame.scene.getScene('GameScene').retryFromResult());
  await sleep(1500);
  const retry = await page.evaluate(() => ({
    hp: !!document.getElementById('kb-hp'),
    game: window.__karmanGame.scene.isActive('GameScene'),
    t: Math.round(window.__karmanGame.scene.getScene('GameScene').run.timeMs),
    score: window.__karmanGame.scene.getScene('GameScene').run.score,
  }));
  check(`${tag} retry from result restarts combat without splash`, !retry.hp && retry.game && retry.t < 1600, JSON.stringify(retry));

  await ctx.close();
}

/* ------------------------------------------------------------------ */
/*  Flow B — skip paths, stage-grid launch, 今日跳过 memory            */
/* ------------------------------------------------------------------ */

async function flowSkips(browser, base, vp, tag, errors) {
  const { ctx, page } = await makePage(browser, vp, errors, tag);
  await openTitle(page, base);
  const pts = await titlePoints(page);

  /* ---- B1: 首领连战 → button skip (touch) / Space (desktop) ---- */
  await tapAt(page, vp, pts.bossRush);
  await page.waitForSelector('#kb-hp', { timeout: 2500 });
  const tOpen = Date.now();
  await sleep(650); // past the 350ms guard
  if (vp.touch) await page.locator('#kb-hp [data-hp="skip"]').click();
  else await page.keyboard.press('Space');
  await waitGame(page, 5000);
  const skipElapsed = Date.now() - tOpen;
  check(`${tag} ${vp.touch ? 'skip button tap' : 'Space key'} skips straight into combat`, skipElapsed >= 350 && skipElapsed <= 4200, `+${skipElapsed}ms`);
  await page.waitForFunction(() => !document.getElementById('kb-hp'), null, { timeout: 2500 });
  const mode1 = await page.evaluate(() => window.__karmanGame.scene.getScene('GameScene').mode);
  check(`${tag} 首领连战 splash → game mode bossRush`, mode1 === 'bossRush', mode1);

  /* ---- B2: 出征关卡 → 选 03 → 直接出发 → splash → blank tap / Esc ---- */
  await backToTitle(page);
  let p2 = await titlePoints(page);
  await tapAt(page, vp, p2.stageSel);
  await page.waitForSelector('#kb-layer-stage-select .kb-stage-item[data-stage="2"]', { timeout: 3000 });
  await page.locator('#kb-layer-stage-select .kb-stage-item[data-stage="2"]').click();
  await sleep(350);
  // The stage grid stays open after a card pick — confirm with 直接出发.
  await page.waitForSelector('#kb-layer-stage-select [data-act="stage-launch"]', { timeout: 3000 });
  await page.locator('#kb-layer-stage-select [data-act="stage-launch"]').click();
  await page.waitForSelector('#kb-hp', { timeout: 3000 });
  const tOpen2 = Date.now();
  const stageDuring = await page.evaluate(() => ({ game: window.__karmanGame.scene.isActive('GameScene'), sel: window.__karmanGame.scene.getScene('TitleScene').selectedStage }));
  check(`${tag} stage-grid 直接出发 shows splash before GameScene`, !stageDuring.game && stageDuring.sel === 2, JSON.stringify(stageDuring));
  await sleep(650);
  if (vp.touch) await tapAt(page, vp, { x: vp.width * 0.5, y: vp.height * 0.36 }); // blank-area tap skips
  else await page.keyboard.press('Escape');
  await waitGame(page, 5000);
  const skip2 = Date.now() - tOpen2;
  const stageId = await page.evaluate(() => window.__karmanGame.scene.getScene('GameScene').run.activeStageId);
  check(`${tag} blank tap / Esc skips from stage-grid launch`, skip2 >= 350 && skip2 <= 4200, `+${skip2}ms`);
  check(`${tag} launched stage is the picked 03 枫城 (stage_autumn)`, stageId === 'stage_autumn', `activeStageId=${stageId}`);

  /* ---- B3: 今日跳过 memory ---- */
  await backToTitle(page);
  let p3 = await titlePoints(page);
  await tapAt(page, vp, p3.campaign);
  await page.waitForSelector('#kb-hp', { timeout: 2500 });
  await sleep(650);
  await page.locator('#kb-hp [data-hp="today"]').click();
  await waitGame(page, 5000);
  const todayInfo = await page.evaluate((key) => {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    const today = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
    const stored = localStorage.getItem(key);
    let yest = new Date(d.getTime() - 86400000);
    const ykey = `${yest.getFullYear()}-${p(yest.getMonth() + 1)}-${p(yest.getDate())}`;
    return { today, stored, ykey };
  }, SKIP_KEY);
  check(`${tag} 今日跳过 stores today's YYYY-MM-DD and enters combat`, todayInfo.stored === todayInfo.today && /^\d{4}-\d{2}-\d{2}$/.test(todayInfo.stored), JSON.stringify(todayInfo));

  await backToTitle(page);
  let p4 = await titlePoints(page);
  const tAgain = Date.now();
  await tapAt(page, vp, p4.campaign);
  await sleep(700);
  const noSplash = await page.evaluate(() => ({
    hp: !!document.getElementById('kb-hp'),
    game: window.__karmanGame.scene.isActive('GameScene'),
  }));
  await waitGame(page, 6000);
  const fastElapsed = Date.now() - tAgain;
  check(`${tag} same day: next entry skips splash and boots directly`, !noSplash.hp && noSplash.game && fastElapsed <= 4500, `${JSON.stringify(noSplash)} +${fastElapsed}ms`);

  await backToTitle(page);
  await page.evaluate((key) => {
    const d = new Date(Date.now() - 86400000);
    const p = (n) => String(n).padStart(2, '0');
    localStorage.setItem(key, `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`);
  }, SKIP_KEY);
  let p5 = await titlePoints(page);
  await tapAt(page, vp, p5.campaign);
  const returned = await page.waitForSelector('#kb-hp', { timeout: 3000 }).then(() => true).catch(() => false);
  check(`${tag} next day: reminder is shown again`, returned);
  if (returned) {
    await sleep(600);
    if (vp.touch) await tapAt(page, vp, { x: vp.width * 0.5, y: vp.height * 0.4 });
    else await page.keyboard.press('Enter');
    await waitGame(page, 5000);
    const afterEnter = await page.evaluate(() => ({ game: window.__karmanGame.scene.isActive('GameScene'), hp: !!document.getElementById('kb-hp') }));
    check(`${tag} Enter / tap also skips the restored reminder`, afterEnter.game, JSON.stringify(afterEnter));
  }

  await ctx.close();
}

/* ------------------------------------------------------------------ */

async function main() {
  // PWA precache budget
  const sw = fs.readFileSync(path.resolve('dist/sw.js'), 'utf8');
  const urls = sw.split('url:"').slice(1).map((x) => x.split('"')[0]);
  let total = 0;
  for (const u of urls) {
    const p = path.resolve('dist', u.replace(/^\.\//, ''));
    if (fs.existsSync(p)) total += fs.statSync(p).size;
  }
  check('PWA precache < 5 MiB', total < 5 * 1024 * 1024, `${(total / 1024).toFixed(1)} KiB`);

  const server = await preview({ preview: { port: PORT, host: '127.0.0.1', strictPort: true }, logLevel: 'error' });
  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const errors = [];
  const base = `http://127.0.0.1:${PORT}`;
  try {
    for (const vp of VIEWPORTS) {
      await flowNatural(browser, base, vp, vp.name, errors);
      await flowSkips(browser, base, vp, vp.name, errors);
    }
  } finally {
    await browser.close();
    await server.close();
  }
  check('zero console/page errors', errors.length === 0, errors.slice(0, 8).join(' || '));
  fs.writeFileSync(path.join(SHOT_DIR, 'report.json'), JSON.stringify({ total: results.length, passed: results.filter((r) => r.pass).length, results, errors }, null, 2));
  console.log(`\n${results.filter((r) => r.pass).length}/${results.length} checks passed`);
  process.exit(process.exitCode ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
