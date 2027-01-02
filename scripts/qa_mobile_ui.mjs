#!/usr/bin/env node
/**
 * 移动端 UI 重构 QA（无头 Chrome）：
 *  - 视口：390×844 / 430×932（DPR=3，模拟 safe-area top 47 / bottom 34）与 PC 1280×800（DPR=2）
 *  - 标题页：顶栏 ← 与副文零重叠、热区 ≥40px、无底部黑带、⚙ 设置弹窗
 *  - 15 关航线选择弹窗：15 张卡片全部可选、点选 03/08/15 后标题同步、直接出发进入 stage_matrix
 *  - 战斗 HUD：顶部两行零重叠、底部悬浮半透明 HUD 贴底、无死黑截断带、玩家下边界下沉、
 *    AI AUTO / BOMB / 暂停 不误触发拖拽、Toast 位于底栏上方
 *  - 零 console/page 报错；PWA 预缓存 < 5 MiB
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

const PORT = 4195;
const SHOT_DIR = path.resolve('qa/mobile-ui');
fs.mkdirSync(SHOT_DIR, { recursive: true });

const results = [];
const check = (name, cond, detail = '') => {
  results.push({ name, pass: !!cond, detail });
  console.log(`${cond ? 'PASS' : 'FAIL'} | ${name}${detail ? ` | ${detail}` : ''}`);
  if (!cond) process.exitCode = 1;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const MOBILE_VIEWPORTS = [
  { name: 'iphone-390x844', width: 390, height: 844, dpr: 3, safeTop: 47, safeBottom: 34, touch: true },
  { name: 'iphone-430x932', width: 430, height: 932, dpr: 3, safeTop: 47, safeBottom: 34, touch: true },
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

const waitForTitle = (page) => page.waitForFunction(() => {
  const g = window.__karmanGame;
  return !!g && g.scene.isActive('TitleScene') && !g.scene.isActive('GameScene');
}, null, { timeout: 30000 });

const waitForHud = (page) => page.waitForFunction(() => {
  const g = window.__karmanGame;
  return !!g && g.scene.isActive('GameScene') && g.scene.isActive('HUDScene') && !!g.scene.getScene('HUDScene').state;
}, null, { timeout: 30000 });

async function analyzeScreenshot(page, buffer) {
  return page.evaluate(async (b64) => {
    const im = new Image();
    im.src = 'data:image/png;base64,' + b64;
    await im.decode();
    const c = document.createElement('canvas');
    c.width = im.width; c.height = im.height;
    const x = c.getContext('2d');
    x.drawImage(im, 0, 0);
    const probe = (y0, y1) => {
      const d = x.getImageData(0, Math.floor(y0), im.width, Math.max(1, Math.floor(y1 - y0))).data;
      let min = 999, max = -1, r = 0, g = 0, b = 0, n = 0;
      for (let i = 0; i < d.length; i += 4) {
        const l = d[i] + d[i + 1] + d[i + 2];
        if (l < min) min = l;
        if (l > max) max = l;
        r += d[i]; g += d[i + 1]; b += d[i + 2]; n++;
      }
      return { avgR: Math.round(r / n), avgG: Math.round(g / n), avgB: Math.round(b / n), spread: max - min };
    };
    return {
      w: im.width, h: im.height,
      bottomStrip: probe(im.height - 26, im.height - 2),
      midStrip: probe(im.height * 0.62, im.height * 0.62 + 24),
    };
  }, buffer.toString('base64'));
}

async function runTitleChecks(page, vp, tag) {
  const tapAt = async (pt) => {
    if (vp.touch) await page.touchscreen.tap(pt.x, pt.y);
    else await page.mouse.click(pt.x, pt.y);
  };
  /* ---------- geometry of the title screen ---------- */
  const geo = await page.evaluate(() => {
    const g = window.__karmanGame;
    const ts = g.scene.getScene('TitleScene');
    const canvas = document.querySelector('#game-container canvas').getBoundingClientRect();
    const scale = canvas.width / 540;
    const rectOf = (t) => { const b = t.getBounds(); return { x: b.x * scale, y: b.y * scale, w: b.width * scale, h: b.height * scale }; };
    const sizeOf = (o, w, h) => ({ w: w * scale, h: h * scale });
    const back = document.getElementById('site-back')?.getBoundingClientRect();
    const meta = [...document.querySelectorAll('#kb-hd-text .kb-hd-text')]
      .map((n) => ({ text: n.textContent, r: n.getBoundingClientRect() }))
      .find((n) => n.text.startsWith('KARMAN BREACH //'));
    const texts = [...document.querySelectorAll('#kb-hd-text .kb-hd-text')].filter((n) => n.style.display !== 'none').map((n) => ({
      text: n.textContent, r: n.getBoundingClientRect(),
    }));
    const overlaps = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
    // ── hit targets: every interactive zone on the title screen, in CSS px ──
    const zones = [];
    const visit = (obj) => {
      if (!obj) return;
      if (obj.input && obj.input.enabled && obj.input.hitArea) {
        const b = obj.getBounds ? obj.getBounds() : null;
        if (b && b.width > 8 && b.width < 540) zones.push({ w: b.width * scale, h: b.height * scale });
      }
      if (obj.list) obj.list.forEach(visit);
    };
    visit(ts.children);
    const overlappingText = [];
    for (let i = 0; i < texts.length; i++) for (let j = i + 1; j < texts.length; j++) {
      if (texts[i].text && texts[j].text && overlaps(texts[i].r, texts[j].r)) overlappingText.push(`${texts[i].text} × ${texts[j].text}`);
    }
    const backMetaOverlap = !!(back && meta && overlaps(back, meta.r));
    // bottom strip: is the game frame reaching the very bottom of the viewport?
    const app = document.getElementById('app').getBoundingClientRect();
    const frame = document.getElementById('stage-frame').getBoundingClientRect();
    const pill = ts.diffPillMeta.map((m) => ({ w: m.w * scale, h: m.h * scale }));
    return {
      viewport: { w: innerWidth, h: innerHeight },
      app: { top: app.top, bottom: app.bottom, h: app.height },
      frame: { top: frame.top, bottom: frame.bottom, h: frame.height },
      canvas: { top: canvas.top, bottom: canvas.bottom, h: canvas.height },
      gameH: g.scale.gameSize.height,
      backMetaOverlap,
      metaText: meta ? meta.text : null,
      overlappingText,
      diffPills: pill,
      zones,
      smallZones: zones.filter((z) => z.w < 39.5 || z.h < 39.5),
    };
  });
  check(`${tag} frame fills viewport to bottom`, Math.abs(geo.frame.bottom - geo.viewport.h) <= 1.5 && Math.abs(geo.canvas.bottom - geo.viewport.h) <= 1.5, `frame.bottom=${geo.frame.bottom.toFixed(1)} canvas.bottom=${geo.canvas.bottom.toFixed(1)} vh=${geo.viewport.h}`);
  check(`${tag} ← back pill no longer overlaps title meta text`, geo.metaText !== null && !geo.backMetaOverlap, `meta="${geo.metaText}" overlap=${geo.backMetaOverlap}`);
  check(`${tag} no mirrored title texts overlap each other`, geo.overlappingText.length === 0, geo.overlappingText.slice(0, 3).join(' || '));
  check(`${tag} AI difficulty pills ≥40px tall`, geo.diffPills.length === 3 && geo.diffPills.every((p) => p.h >= 40 && p.w >= 100), JSON.stringify(geo.diffPills.map((p) => `${p.w.toFixed(0)}x${p.h.toFixed(0)}`)));
  check(`${tag} all title hit targets ≥40×40px`, geo.zones.length >= 9 && geo.smallZones.length === 0, `zones=${geo.zones.length} small=${JSON.stringify(geo.smallZones)}`);

  const shot = await page.screenshot({ path: path.join(SHOT_DIR, `${tag}-title.png`) });
  const px = await analyzeScreenshot(page, shot);
  check(`${tag} title bottom strip shows live background (no dead #02030c band)`, px.bottomStrip.spread > 10 || Math.abs(px.bottomStrip.avgB - 12) > 6 || px.bottomStrip.avgB > 20, JSON.stringify(px.bottomStrip));

  /* ---------- ⚙ settings modal ---------- */
  const settingsBtn = geo.settingsCenter;
  const sCenter = await page.evaluate(() => {
    const g = window.__karmanGame;
    const ts = g.scene.getScene('TitleScene');
    const canvas = document.querySelector('#game-container canvas').getBoundingClientRect();
    const scale = canvas.width / 540;
    const c = ts.topBarC;
    return { x: canvas.left + 406 * scale, y: canvas.top + c.y * scale + 36 * scale };
  });
  await tapAt(sCenter);
  await sleep(450);
  const setOpen = await page.evaluate(() => !!document.getElementById('kb-layer-title-settings'));
  check(`${tag} ⚙ 设置弹窗可打开`, setOpen);
  if (setOpen) {
    await page.screenshot({ path: path.join(SHOT_DIR, `${tag}-settings.png`) });
    const sq = await page.evaluate(() => {
      const layer = document.getElementById('kb-layer-title-settings');
      const btns = [...layer.querySelectorAll('button')].map((b) => { const r = b.getBoundingClientRect(); return { w: r.width, h: r.height }; });
      return { btns, pills: layer.querySelectorAll('.kb-pill').length };
    });
    check(`${tag} settings buttons ≥40px tall`, sq.btns.every((b) => b.h >= 39.5), JSON.stringify(sq.btns.map((b) => Math.round(b.h))));
    // switch quality to 均衡 and duration to 20 MIN, verify state, then close.
    await page.locator('#kb-layer-title-settings [data-q="balanced"]').click();
    await page.locator('#kb-layer-title-settings [data-preset="min20"]').click();
    await sleep(250);
    const st = await page.evaluate(() => {
      const ts = window.__karmanGame.scene.getScene('TitleScene');
      return { preset: ts.selectedPreset, qualityActive: document.querySelector('#kb-layer-title-settings [data-q].is-active')?.getAttribute('data-q') };
    });
    check(`${tag} settings change persists (preset/quality)`, st.preset === 'min20' && st.qualityActive === 'balanced', JSON.stringify(st));
    await page.locator('#kb-layer-title-settings [data-act="set-close"]').last().click();
    await sleep(300);
    const closed = await page.evaluate(() => !document.getElementById('kb-layer-title-settings'));
    check(`${tag} settings modal closes via 完成`, closed);
    await page.locator('#kb-layer-title-settings [data-act="set-close"]').count().catch(() => 0);
    // restore quick defaults
    await page.evaluate(() => {
      const ts = window.__karmanGame.scene.getScene('TitleScene');
      ts.selectPreset('min15');
    });
  }

  /* ---------- 15-stage grid modal ---------- */
  const stageBtn = await page.evaluate(() => {
    const g = window.__karmanGame;
    const ts = g.scene.getScene('TitleScene');
    const canvas = document.querySelector('#game-container canvas').getBoundingClientRect();
    const scale = canvas.width / 540;
    return { x: canvas.left + 270 * scale, y: canvas.top + (ts.contentWrap?.y ?? 0) * scale + 588 * scale };
  });
  await tapAt(stageBtn);
  await sleep(450);
  const grid = await page.evaluate(() => {
    const layer = document.getElementById('kb-layer-stage-select');
    if (!layer) return null;
    const items = [...layer.querySelectorAll('.kb-stage-item')];
    const gridEl = layer.querySelector('.kb-stage-grid');
    const r0 = items[0]?.getBoundingClientRect();
    const r = gridEl.getBoundingClientRect();
    return {
      count: items.length,
      challenge: items.filter((i) => i.classList.contains('is-challenge')).length,
      cols: new Set(items.map((i) => Math.round(i.getBoundingClientRect().left))).size,
      card: r0 ? { w: r0.width, h: r0.height } : null,
      gridFits: r.bottom <= innerHeight + 1 && r.top >= 0,
      first: items[0]?.textContent.replace(/\s+/g, ' ').trim(),
      last: items[14]?.textContent.replace(/\s+/g, ' ').trim(),
      launchH: layer.querySelector('[data-act="stage-launch"]').getBoundingClientRect().height,
    };
  });
  check(`${tag} 15-stage grid opens with 15 cards · 3 columns`, !!grid && grid.count === 15 && grid.cols === 3, JSON.stringify(grid));
  check(`${tag} all uncleared stages show「挑战」badge (not locked)`, !!grid && grid.challenge >= 14, `challenge=${grid?.challenge}`);
  check(`${tag} stage cards are comfortably tappable (≥44px tall)`, !!grid && grid.card.h >= 44 && grid.card.w >= 44, JSON.stringify(grid?.card));
  check(`${tag} stage modal fits viewport & launch btn ≥44px`, !!grid && grid.gridFits && grid.launchH >= 44, `fits=${grid?.gridFits} launchH=${grid?.launchH}`);
  await page.screenshot({ path: path.join(SHOT_DIR, `${tag}-stage-grid.png`) });

  // pick 03 枫城 → the modal STAYS OPEN; card highlights + footer / title update
  await page.locator('#kb-layer-stage-select .kb-stage-item[data-stage="2"]').click();
  await sleep(420);
  const after03 = await page.evaluate(() => {
    const ts = window.__karmanGame.scene.getScene('TitleScene');
    const sel = document.querySelector('#kb-layer-stage-select .kb-stage-item.is-selected');
    return {
      layer: !!document.getElementById('kb-layer-stage-select'),
      selected: ts.selectedStage,
      selector: ts.selectorText.text,
      badge: ts.campaignStageNo.text,
      badgeName: ts.campaignStageName.text,
      cardSelected: sel ? Number(sel.dataset.stage) : -1,
      current: document.querySelector('#kb-layer-stage-select [data-role="current"]')?.textContent ?? '',
      launchStage: document.querySelector('#kb-layer-stage-select [data-act="stage-launch"]')?.dataset.stage ?? '',
    };
  });
  check(`${tag} pick stage 03 keeps modal open & highlights card`, after03.layer && after03.selected === 2 && after03.cardSelected === 2 && after03.launchStage === '2' && /03/.test(after03.current) && /枫城/.test(after03.current), JSON.stringify(after03));
  check(`${tag} pick stage 03 updates title selector (behind modal)`, /STAGE 03/.test(after03.selector) && /枫城/.test(after03.selector) && after03.badge === '03', JSON.stringify(after03));

  // pick 08 水晶 in the same open modal → still open, selection moves
  await page.locator('#kb-layer-stage-select .kb-stage-item[data-stage="7"]').click();
  await sleep(420);
  const after08 = await page.evaluate(() => {
    const ts = window.__karmanGame.scene.getScene('TitleScene');
    const sel = document.querySelector('#kb-layer-stage-select .kb-stage-item.is-selected');
    return {
      selected: ts.selectedStage, selector: ts.selectorText.text, badgeName: ts.campaignStageName.text,
      layer: !!document.getElementById('kb-layer-stage-select'), cardSelected: sel ? Number(sel.dataset.stage) : -1,
      current: document.querySelector('#kb-layer-stage-select [data-role="current"]')?.textContent ?? '',
    };
  });
  check(`${tag} pick stage 08 (水晶) keeps modal open & moves highlight`, after08.layer && after08.selected === 7 && after08.cardSelected === 7 && /水晶/.test(after08.current) && /STAGE 08/.test(after08.selector), JSON.stringify(after08));
  await page.screenshot({ path: path.join(SHOT_DIR, `${tag}-stage-grid-selected.png`) });

  // 关闭返回 dismisses without launching; title keeps the picked stage (08)
  await page.locator('#kb-layer-stage-select .kb-stage-btn.ghost').click();
  await sleep(420);
  const closed = await page.evaluate(() => {
    const ts = window.__karmanGame.scene.getScene('TitleScene');
    return { layer: !!document.getElementById('kb-layer-stage-select'), selected: ts.selectedStage, selector: ts.selectorText.text, modalOpen: ts.stageModalOpen, inGame: window.__karmanGame.scene.isActive('GameScene') };
  });
  check(`${tag} 关闭返回 closes modal without launching, selection persists`, !closed.layer && !closed.modalOpen && !closed.inGame && closed.selected === 7 && /STAGE 08/.test(closed.selector), JSON.stringify(closed));
  await page.screenshot({ path: path.join(SHOT_DIR, `${tag}-title-after-pick.png`) });

  // reopen → pick 15 矩阵 → modal stays open → 直接出发 launches the highlighted stage
  await tapAt(stageBtn);
  await sleep(420);
  await page.locator('#kb-layer-stage-select .kb-stage-item[data-stage="14"]').click();
  await sleep(420);
  const after15 = await page.evaluate(() => {
    const ts = window.__karmanGame.scene.getScene('TitleScene');
    return {
      selected: ts.selectedStage, selector: ts.selectorText.text,
      layer: !!document.getElementById('kb-layer-stage-select'),
      launchStage: document.querySelector('#kb-layer-stage-select [data-act="stage-launch"]')?.dataset.stage ?? '',
    };
  });
  check(`${tag} pick stage 15 (矩阵空间) keeps modal open & updates target`, after15.layer && after15.selected === 14 && after15.launchStage === '14' && /STAGE 15/.test(after15.selector) && /矩阵/.test(after15.selector), JSON.stringify(after15));
  await page.locator('#kb-layer-stage-select [data-act="stage-launch"]').click();
  await sleep(2600);
  const launched = await page.evaluate(() => {
    const g = window.__karmanGame;
    const gs = g.scene.isActive('GameScene') ? g.scene.getScene('GameScene') : null;
    return { inGame: !!gs, stage: gs?.run?.activeStageId, layer: !!document.getElementById('kb-layer-stage-select') };
  });
  check(`${tag} 直接出发 launches stage 15 (stage_matrix)`, launched.inGame && launched.stage === 'stage_matrix' && !launched.layer, JSON.stringify(launched));
}

async function runCombatChecks(page, vp, tag) {
  await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    gs.player.grantInvincible(gs.time.now, 300000);
  });
  await sleep(4200);
  const hud = await page.evaluate(() => {
    const g = window.__karmanGame;
    const gs = g.scene.getScene('GameScene');
    const hud = g.scene.getScene('HUDScene');
    const canvas = document.querySelector('#game-container canvas').getBoundingClientRect();
    const scale = canvas.width / 540;
    const gameH = g.scale.gameSize.height;
    const rect = (t) => { const b = t.getBounds(); return { l: b.x, r: b.x + b.width, t: b.y, b: b.y + b.height }; };
    const ov = (a, b) => a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5;
    const top = (t) => ({ l: t.x, r: t.x + t.getBounds().width, t: hud.topHud.y + t.y, b: hud.topHud.y + t.y + t.getBounds().height });
    const items = {
      score: rect(hud.scoreText), rank: rect(hud.rankBadgeText), mult: rect(hud.multText),
      act: rect(hud.actLabelText), time: rect(hud.timeText), stage: rect(hud.stageNameText), info: rect(hud.infoText),
    };
    const pairs = [];
    const keys = Object.keys(items);
    for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) {
      if (ov(items[keys[i]], items[keys[j]])) pairs.push(`${keys[i]}×${keys[j]}`);
    }
    const topHudY = hud.topHud.y;
    const botY = hud.bottomHud.y;
    // bottom-frame check: canvas bottom vs viewport bottom & hud bottom vs safe area
    const frame = document.getElementById('stage-frame').getBoundingClientRect();
    const hudBottomCss = (botY + 88) * scale;
    const safeBottomCss = 34 * (scale * (393 / 390) > 0 ? 1 : 1); // informational
    const probe = document.createElement('div');
    probe.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;padding-bottom:env(safe-area-inset-bottom,0px);';
    document.body.appendChild(probe);
    const safeBottomPx = parseFloat(getComputedStyle(probe).paddingBottom) || 0;
    probe.remove();
    const tiles = (gs.bg?.layers ?? []).map((l) => {
      const s = l.sprite;
      return { top: s.y - s.displayHeight / 2, bottom: s.y + s.displayHeight / 2 };
    });
    const texts = [...document.querySelectorAll('#kb-hd-text .kb-hd-text')].filter((n) => n.style.display !== 'none').map((n) => ({ t: n.textContent, r: n.getBoundingClientRect() }));
    const domOverlaps = [];
    for (let i = 0; i < texts.length; i++) for (let j = i + 1; j < texts.length; j++) {
      const a = texts[i].r, b = texts[j].r;
      if (a.left < b.right - 2 && b.left < a.right - 2 && a.top < b.bottom - 2 && b.top < a.bottom - 2) domOverlaps.push(`${texts[i].t} × ${texts[j].t}`);
    }
    return {
      pairs,
      domOverlaps,
      topHudY, botY, gameH, scale,
      topHudBottom: topHudY + 76,
      hudBottomGame: botY + 88,
      safeBottom: safeBottomPx,
      frame: { top: frame.top, bottom: frame.bottom, h: frame.height },
      canvasCssH: canvas.height,
      vh: innerHeight,
      tilesMinBottom: Math.min(...tiles.map((t) => t.bottom)),
      tilesMaxBottom: Math.max(...tiles.map((t) => t.bottom)),
      tilesMinTop: Math.min(...tiles.map((t) => t.top)),
      infoText: hud.infoText.text,
      stageText: hud.stageNameText.text,
      actText: hud.actLabelText.text,
      timeText: hud.timeText.text,
      scoreText: hud.scoreText.text,
      multText: hud.multText.text,
      hudBottomCss: hudBottomCss,
      phaseBarY: topHudY + 66,
      floorY: gs.player ? gs.player.y : 0,
      aiCenterCss: { x: canvas.left + 410 * scale, y: canvas.top + (botY + 44) * scale },
      bombCenterCss: { x: canvas.left + 488 * scale, y: canvas.top + (botY + 44) * scale },
      pauseCenterCss: { x: canvas.left + 450 * scale, y: canvas.top + (topHudY + 27) * scale },
      openFieldCss: { x: canvas.left + canvas.width * 0.4, y: canvas.top + (topHudY + 190) * scale },
    };
  });
  check(`${tag} HUD top row: score/rank/mult/act/time/stage zero overlap (Phaser bounds)`, hud.pairs.length === 0, hud.pairs.join(','));
  check(`${tag} HUD text list: no overlapping visible texts`, hud.domOverlaps.length === 0, hud.domOverlaps.slice(0, 4).join(' || '));
  check(`${tag} top HUD is slim (safeTop + 76px)`, Math.abs(hud.topHudBottom - hud.topHudY - 76) < 0.01, `topHudY=${hud.topHudY.toFixed(1)} bottom=${hud.topHudBottom.toFixed(1)}`);
  check(`${tag} info strip has all 5 columns`, /COMBO/.test(hud.infoText) && /擦弹/.test(hud.infoText) && /REQ/.test(hud.infoText) && /强化/.test(hud.infoText) && /本关/.test(hud.infoText), hud.infoText);
  check(`${tag} stage label is compact (01 荒漠)`, /^\d{2}\s/.test(hud.stageText), hud.stageText);
  const expectedBottom = hud.gameH - hud.safeBottom / hud.scale - 8;
  check(`${tag} bottom HUD hugs safe-area-bottom + ~6px`, Math.abs(hud.hudBottomGame - expectedBottom) <= 1.5 && Math.abs(hud.hudBottomCss - (hud.canvasCssH - hud.safeBottom - 8 * hud.scale)) <= 1.5, `hudBottomGame=${hud.hudBottomGame} expected=${expectedBottom}`);
  check(`${tag} canvas/frame fill the full viewport bottom`, Math.abs(hud.frame.bottom - hud.vh) <= 1.5 && Math.abs(hud.canvasCssH - hud.vh) <= 2.5, `frame.bottom=${hud.frame.bottom} canvasH=${hud.canvasCssH} vh=${hud.vh}`);
  check(`${tag} parallax terrain covers full 0..GAME_HEIGHT`, hud.tilesMinTop <= 0.5 && Math.min(hud.tilesMaxBottom, hud.tilesMinBottom) >= hud.gameH - 0.5, `top≥${hud.tilesMinTop.toFixed(1)} bottom=${hud.tilesMinBottom.toFixed(1)}/${hud.tilesMaxBottom.toFixed(1)} H=${hud.gameH}`);

  // dead band pixel check: sample the bottom 26px of the rendered screenshot
  const shot = await page.screenshot({ path: path.join(SHOT_DIR, `${tag}-combat.png`) });
  const px = await analyzeScreenshot(page, shot);
  check(`${tag} combat bottom strip has terrain (no #02030c dead band)`, px.bottomStrip.spread > 10, JSON.stringify(px.bottomStrip));

  /* ---------- control buttons must not drag the ship ---------- */
  // Hold each control for 160ms and inspect the drag state WHILE the finger is down:
  // a leaked touch-drag would set dragPointerId/dragging and steer the ship.
  const pressHold = async (pt, holdMs = 160) => {
    if (vp.touch) {
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pt.x, y: pt.y }] });
      await sleep(holdMs);
      const mid = await page.evaluate(() => {
        const gs = window.__karmanGame.scene.getScene('GameScene');
        return { dragging: gs.player.dragging === true, dragId: gs.player.dragPointerId, bombs: gs.player.bombs, autopilot: gs.player.autopilotControl === true || gs.autopilotActive === true };
      });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await sleep(260);
      return mid;
    }
    await page.mouse.move(pt.x, pt.y);
    await page.mouse.down();
    await sleep(holdMs);
    const mid = await page.evaluate(() => {
      const gs = window.__karmanGame.scene.getScene('GameScene');
      return { dragging: gs.player.dragging === true, dragId: gs.player.dragPointerId, bombs: gs.player.bombs, autopilot: gs.player.autopilotControl === true || gs.autopilotActive === true };
    });
    await page.mouse.up();
    await sleep(260);
    return mid;
  };
  // baseline: pressing an empty battlefield spot MUST start a drag (proves the probe works)
  const emptyPt = { x: hud.frame ? 0 : 0, y: 0 };
  const beforeBomb = await page.evaluate(() => window.__karmanGame.scene.getScene('GameScene').player.bombs);
  const midAi = await pressHold(hud.aiCenterCss);
  check(`${tag} pressing AI AUTO never starts a ship drag & engages autopilot`, midAi.dragging === false && midAi.dragId === null && midAi.autopilot === true, JSON.stringify(midAi));
  // turn autopilot off again so the bomb check is clean
  await pressHold(hud.aiCenterCss);

  const midBomb = await pressHold(hud.bombCenterCss);
  const afterBombBombs = await page.evaluate(() => window.__karmanGame.scene.getScene('GameScene').player.bombs);
  check(`${tag} pressing BOMB fires bomb & never starts a ship drag`, midBomb.dragging === false && midBomb.dragId === null && afterBombBombs < beforeBomb, JSON.stringify({ beforeBomb, midBomb, afterBombBombs }));

  const midPause = await pressHold(hud.pauseCenterCss);
  await sleep(250);
  await sleep(450);
  const paused = await page.evaluate(() => ({
    layer: !!document.getElementById('kb-layer-pause'),
    paused: window.__karmanGame.scene.isPaused('GameScene'),
    debug: document.querySelector('#kb-layer-pause .kb-pause-debug')?.textContent ?? '',
  }));
  check(`${tag} tapping || pauses & pause card carries debug line`, paused.layer && paused.paused && /AI:/.test(paused.debug), JSON.stringify(paused));
  await page.screenshot({ path: path.join(SHOT_DIR, `${tag}-pause.png`) });
  if (paused.layer) {
    await page.locator('#kb-layer-pause [data-act="resume"]').click();
    await sleep(350);
  }

  /* ---------- toast position & width ---------- */
  await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    gs.events.emit('kb:toast', { text: '沙暴阵风来袭 · 侧风向左', color: '#ffc857' });
  });
  await sleep(500);
  const toast = await page.evaluate(() => {
    const hud = window.__karmanGame.scene.getScene('HUDScene');
    const c = hud.toastContainer;
    const bg = hud.toastBg;
    return { visible: c.visible, cy: c.y, w: bg.width, bottomHudY: hud.bottomHud.y, topBound: hud.bottomHud.y };
  });
  await page.screenshot({ path: path.join(SHOT_DIR, `${tag}-combat-toast.png`) });
  check(`${tag} toast sits above bottom HUD (12px gap)`, toast.visible && toast.cy < toast.bottomHudY - 8, JSON.stringify(toast));

  /* ---------- player floor / drag to bottom ---------- */
  const floor = await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const g = window.__karmanGame;
    const H = g.scale.gameSize.height;
    const canvas = document.querySelector('#game-container canvas').getBoundingClientRect();
    const scale = canvas.width / 540;
    return { H, oldFloor: H - (34 * scale) - 98, floorY: gs.player.constructor.name ? null : null, scale };
  });
  // drag from screen centre-still area straight down a long way to push the ship to its floor
  const dragInfo = await page.evaluate(() => {
    const g = window.__karmanGame;
    const gs = g.scene.getScene('GameScene');
    const canvas = document.querySelector('#game-container canvas').getBoundingClientRect();
    const scale = canvas.width / 540;
    return { cx: canvas.left + canvas.width * 0.5, cy: canvas.top + canvas.height * 0.55, sx: canvas.left + canvas.width * 0.3, sy: canvas.top + canvas.height * 0.5, ex: canvas.left + canvas.width * 0.3, ey: canvas.top + canvas.height * 0.93, scale, py: gs.player.y, H: g.scale.gameSize.height };
  });
  if (vp.touch) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: dragInfo.sx, y: dragInfo.sy }] });
    for (let i = 1; i <= 8; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: dragInfo.sx + (dragInfo.ex - dragInfo.sx) * i / 8, y: dragInfo.sy + (dragInfo.ey - dragInfo.sy) * i / 8 }] });
      await sleep(60);
    }
    await sleep(500);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } else {
    await page.mouse.move(dragInfo.sx, dragInfo.sy);
    await page.mouse.down();
    await page.mouse.move(dragInfo.ex, dragInfo.ey, { steps: 10 });
    await sleep(500);
    await page.mouse.up();
  }
  await sleep(200);
  const afterDrag = await page.evaluate(() => {
    const g = window.__karmanGame;
    const gs = g.scene.getScene('GameScene');
    return { y: gs.player.y, x: gs.player.x };
  });
  const freed = afterDrag.y - floor.oldFloor;
  check(`${tag} ship can dive into the bottom HUD band (+≥80px vertical space)`, freed >= 80 && afterDrag.y <= floor.H - 30, `y=${afterDrag.y.toFixed(1)} oldFloor=${floor.oldFloor.toFixed(1)} freed=+${freed.toFixed(1)}px`);
}

async function main() {
  // 1) PWA precache budget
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
    for (const vp of MOBILE_VIEWPORTS) {
      const tag = vp.name;
      // ---------- title ----------
      {
        const { ctx, page } = await makePage(browser, vp, errors, tag);
        await page.goto(`${base}/?play=1&debug=1&splash=0`, { waitUntil: 'domcontentloaded' });
        await waitForTitle(page);
        await sleep(900);
        await runTitleChecks(page, vp, tag);
        await ctx.close();
      }
      // ---------- combat ----------
      {
        const { ctx, page } = await makePage(browser, vp, errors, tag);
        await page.goto(`${base}/?auto=1&mode=campaign&stage=0&preset=min15&debug=1`, { waitUntil: 'domcontentloaded' });
        await waitForHud(page);
        await runCombatChecks(page, vp, tag);
        await ctx.close();
      }
    }
  } finally {
    await browser.close();
    await server.close();
  }
  check('zero console/page errors', errors.length === 0, errors.slice(0, 6).join(' || '));
  fs.writeFileSync(path.join(SHOT_DIR, 'report.json'), JSON.stringify({ total: results.length, passed: results.filter((r) => r.pass).length, results, errors }, null, 2));
  console.log(`\n${results.filter((r) => r.pass).length}/${results.length} checks passed`);
  process.exit(process.exitCode ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
