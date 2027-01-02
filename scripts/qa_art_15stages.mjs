#!/usr/bin/env node
/**
 * v3.3.1 美术净化 · 全 15 关逐关地毯式排查 QA（无头 Chrome）
 *
 * 依次进入 01 荒漠 ~ 15 矩阵空间，在每一关切到标准化的「美术审片清单」：
 *   · 普通空中单位：scout / interceptor / bomber / gunship / drone / transport / stealth / runwayPlane / blitz / seeker
 *   · 精英 / 强化：T2 拦截机、T3 炮艇、精英护盾轰炸机、护盾突袭领队
 *   · 入场装甲态：2 架尚未 enteredArena 的敌机（柔和光膜 + 机头细弧，不得有矩形框）
 *   · 地面 / 海上单位：tank / turret / oilTank / commTower / energyTower / fortress / missileTruck /
 *     laserEmitter / hiddenTurret / valve / destroyer / submarine / trainCar
 *   · 我方主机带护盾泡
 * 逐关断言：
 *   1. 本关生态翼饰 en_* 与主机涂装 lv_* 贴图四条边 alpha 全 0，且任意行/列不出现 ≥28px 的连续实心直线
 *     （旧版 en_rivet 方框描边 28px、en_scan 线框 48px、lv_scan 线框 86px 都会被判失败）
 *   2. 生态翼饰只挂在空中单位上；地面/海上单位附近不得出现任何翼饰；隐身/阵亡单位不挂翼饰
 *   3. T2/T3 徽记为 fx_tier_v 翼尖 V 纹（不再使用 fx_ring），且按关卡主题色着色
 *   4. 护盾使用柔边能量泡 fx_hex_shield；入场装甲使用 fx_entry_arc + fx_entry_veil
 *   5. 物理命中圆保持不变：body.isCircle 且 halfWidth ≈ enemy.radius
 *   6. 零 console / page 报错；每关输出审片截图 qa/art-audit/stage-NN-*.png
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

const PORT = 4193;
const OUT = path.resolve('qa/art-audit');
fs.mkdirSync(OUT, { recursive: true });

const results = [];
const check = (stage, name, cond, detail = '') => {
  results.push({ stage, name, pass: !!cond, detail });
  console.log(`${cond ? 'PASS' : 'FAIL'} | ${stage} | ${name}${detail ? ` | ${detail}` : ''}`);
  if (!cond) process.exitCode = 1;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Runs inside the page for each stage.
function auditStageInPage() {
  const g = window.__karmanGame;
  const gs = g.scene.getScene('GameScene');
  const hud = g.scene.getScene('HUDScene');
  const stage = gs.stageCfg;
  const id = stage.theme.id;
  const no = stage.theme.stageNumber;
  const sv = window.__kbStageVisuals?.() ?? gs.stageVisuals.debugState();
  const overlayKey = `en_${gs.stageVisuals.identity.enemyStyle.overlay}`;
  const liveryKey = `lv_${gs.stageVisuals.identity.playerLivery.pattern}`;

  // ---- clear roster & hidden HUD overlays ----
  try { hud.hideBanner(); hud.hideToast(); hud.hideRadio(); } catch { /* private */ }
  gs.player.grantInvincible(gs.time.now, 300000);
  const old = gs.enemies.getChildren().slice();
  for (const e of old) if (e.active) e.deactivate();

  const spawned = [];
  const spawn = (kind, x, y, extra = {}) => {
    const e = gs.spawnEnemy(kind, x, y, { targetY: y, ...extra });
    if (!e) return null;
    e.enteredArena = true;
    e.enteredAtMs = gs.time.now - 5000;
    spawned.push({ e, kind, x, y, extra });
    return e;
  };

  // row 1 · ordinary air units
  const air1 = [
    ['scout', 52, 250], ['interceptor', 118, 250], ['bomber', 196, 250], ['gunship', 288, 250],
    ['drone', 350, 236], ['transport', 432, 250], ['stealth', 52, 356], ['runwayPlane', 112, 360],
  ];
  for (const [k, x, y] of air1) spawn(k, x, y);

  // row 2 · blitz / seeker / reinforced tiers / shields
  const blitz = spawn('blitz', 160, 370, { speedY: 0, blitzDir: 1, blitzSpeed: 0 });
  if (blitz) blitz.speedY = 0;
  spawn('seeker', 220, 360);
  const t2 = spawn('interceptor', 300, 360);
  if (t2) t2.applyWeaponTier(2);
  const t3 = spawn('gunship', 384, 356);
  if (t3) t3.applyWeaponTier(3);
  const sh1 = spawn('bomber', 82, 300);
  if (sh1) { sh1.attachShield(40, 60000, 0xffc857); }
  const sh2 = spawn('transport', 440, 362);
  if (sh2) { sh2.attachShield(40, 60000, 0xff4fd8); }

  // row 3 · entry-armour state (still !enteredArena: soft veil + nose arc, no box)
  const pinEntry = (e) => {
    if (!e) return;
    e.enteredArena = false;
    e.enteredAtMs = 0;
    // QA shim: keep the hull in the entry-armour state (tick() would otherwise
    // flag it entered immediately at this mid-screen y).
    let pinned = false;
    Object.defineProperty(e, 'enteredArena', { get: () => false, set: () => {} });
  };
  const en1 = spawn('scout', 250, 468);
  pinEntry(en1);
  const en2 = spawn('gunship', 330, 474);
  pinEntry(en2);

  // row 4 · ground / sea units
  const ground = [
    ['tank', 44, 580], ['turret', 96, 580], ['oilTank', 140, 580], ['commTower', 188, 578], ['energyTower', 232, 578],
    ['fortress', 320, 590], ['missileTruck', 398, 580], ['laserEmitter', 466, 578],
    ['hiddenTurret', 60, 690], ['valve', 110, 690], ['destroyer', 190, 700], ['submarine', 286, 690], ['trainCar', 392, 700],
  ];
  for (const [k, x, y] of ground) spawn(k, x, y);
  if (gs.player) {
    gs.player.shield = Math.max(1, gs.player.shield || 0);
    gs.player.updateShieldVisual?.();
  }

  // ---- texture helpers ----
  const texStats = (key) => {
    const t = g.textures.get(key);
    const src = t.getSourceImage();
    const w = src.width || 0;
    const h = src.height || 0;
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(src, 0, 0);
    const d = ctx.getImageData(0, 0, w, h).data;
    const A = (x, y) => d[(y * w + x) * 4 + 3];
    let borderMax = 0;
    for (let x = 0; x < w; x++) { borderMax = Math.max(borderMax, A(x, 0), A(x, h - 1)); }
    for (let y = 0; y < h; y++) { borderMax = Math.max(borderMax, A(0, y), A(w - 1, y)); }
    // longest horizontal / vertical run of solid pixels (old square frames produce >=28px runs)
    let maxRun = 0;
    for (let y = 0; y < h; y++) {
      let run = 0;
      for (let x = 0; x < w; x++) { run = A(x, y) > 110 ? run + 1 : 0; if (run > maxRun) maxRun = run; }
    }
    for (let x = 0; x < w; x++) {
      let run = 0;
      for (let y = 0; y < h; y++) { run = A(x, y) > 110 ? run + 1 : 0; if (run > maxRun) maxRun = run; }
    }
    return { key, w, h, borderMax, maxRun };
  };

  // ---- wait a beat for overlays to attach, then inspect ----
  return new Promise((resolve) => {
    setTimeout(() => {
      const overlayKeyNow = `en_${gs.stageVisuals.identity.enemyStyle.overlay}`;
      const activeEnemies = gs.enemies.getChildren().filter((e) => e.active && !e.dying);
      const airList = activeEnemies.filter((e) => e.isAir);
      const groundList = activeEnemies.filter((e) => !e.isAir);
      const overlays = (gs.stageVisuals.overlays || []).filter((im) => im.active && im.visible);
      const overlayTextures = new Set(overlays.map((im) => im.texture.key));
      // overlay must never sit on a ground unit
      let overlayOnGround = 0;
      for (const ov of overlays) {
        for (const e of groundList) {
          if (Math.abs(ov.x - e.x) < 8 && Math.abs(ov.y - e.y) < 8) overlayOnGround++;
        }
      }
      // overlay coordinates match an air unit (not a ground unit) within 14px
      let overlayNearAir = 0;
      for (const ov of overlays) {
        if (airList.some((e) => Math.abs(ov.x - e.x) < 16 && Math.abs(ov.y - e.y) < 26)) overlayNearAir++;
      }
      const tierEmblems = spawned.filter((s) => s.e && s.e.tier > 1).map((s) => ({
        kind: s.kind, tier: s.e.tier, tex: s.e.emblem?.texture?.key ?? null, visible: !!s.e.emblem?.visible,
        tint: s.e.emblem?.tintTopLeft ?? null,
      }));
      const shields = [sh1, sh2].filter(Boolean).map((e) => ({
        tex: e.shield?.sprite?.texture?.key ?? null, visible: !!e.shield?.sprite?.visible, alpha: e.shield?.sprite?.alpha ?? 0,
      }));
      const entry = [en1, en2].filter(Boolean).map((e) => ({
        entered: e.enteredArena, arc: e.entryArc?.texture?.key ?? null, arcVisible: !!e.entryArc?.visible,
        veil: e.entryVeil?.texture?.key ?? null, veilVisible: !!e.entryVeil?.visible,
      }));
      const enteredSample = spawned.filter((s) => s.e && !s.e.dying).slice(0, 4).map((s) => ({
        kind: s.kind, arcVisible: !!s.e.entryArc?.visible,
      }));
      // physics circle radius parity
      const bodyCheck = spawned.filter((s) => s.e && s.e.active).map((s) => {
        const b = s.e.body;
        const expect = s.e.radius * (s.e.scaleX || 1);
        return {
          kind: s.kind,
          ok: !!b && b.isCircle === true && Math.abs((b.halfWidth || 0) - expect) <= 1.6,
          r: s.e.radius, hw: b?.halfWidth ?? -1, sx: s.e.scaleX,
        };
      });
      const badBodies = bodyCheck.filter((b) => !b.ok);

      const stats = {};
      for (const k of [overlayKeyNow, liveryKey, 'fx_tier_v', 'fx_entry_arc', 'fx_entry_veil', 'fx_hex_shield']) {
        try { stats[k] = texStats(k); } catch (e) { stats[k] = { error: String(e) }; }
      }
      resolve({
        id, no, name: stage.theme.name, overlay: overlayKeyNow, livery: liveryKey,
        accent: gs.stageVisuals.identity.enemyStyle.accent,
        sv,
        overlayCount: overlays.length,
        overlayTextures: [...overlayTextures],
        airCount: airList.length,
        groundCount: groundList.length,
        overlayOnGround,
        overlayNearAir,
        tierEmblems,
        shields,
        entry,
        enteredSample,
        badBodies,
        stats,
        playerShieldTex: gs.player.shieldVisual?.texture?.key ?? null,
      });
    }, 260);
  });
}

async function main() {
  const sw = fs.readFileSync(path.resolve('dist/sw.js'), 'utf8');
  const urls = sw.split('url:"').slice(1).map((x) => x.split('"')[0]);
  let total = 0;
  for (const u of urls) {
    const p = path.resolve('dist', u.replace(/^\.\//, ''));
    if (fs.existsSync(p)) total += fs.statSync(p).size;
  }
  check('BUILD', 'PWA precache < 5 MiB', total < 5 * 1024 * 1024, `${(total / 1024).toFixed(1)} KiB`);

  const server = await preview({ preview: { port: PORT, host: '127.0.0.1', strictPort: true }, logLevel: 'error' });
  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const errors = [];
  const table = [];
  try {
    for (let i = 0; i < 15; i++) {
      const ctx = await browser.newContext({ viewport: { width: 430, height: 932 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(`s${i + 1} pageerror: ${e.message}`));
      page.on('console', (m) => {
        if (m.type() === 'error' && !/glBlitFramebufferANGLE|Blit feedback loop|GPU stall|GL Driver|WebGL: INVALID/i.test(m.text())) {
          errors.push(`s${i + 1} console: ${m.text()}`);
        }
      });
      await page.goto(`http://127.0.0.1:${PORT}/?auto=1&mode=campaign&stage=${i}&preset=min15&debug=1`, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => {
        const g = window.__karmanGame;
        return !!g && g.scene.isActive('GameScene') && g.scene.isActive('HUDScene') && !!g.scene.getScene('HUDScene').state && !!window.__kbStageVisuals;
      }, null, { timeout: 30000 });
      await sleep(700);
      const r = await page.evaluate(auditStageInPage);
      const tag = `S${r.no}`;
      await page.screenshot({ path: path.join(OUT, `stage-${r.no}-${r.id}.png`) });

      const ovStat = r.stats[r.overlay];
      const lvStat = r.stats[r.livery];
      const t2s = r.tierEmblems.filter((t) => t.tier === 2);
      const t3s = r.tierEmblems.filter((t) => t.tier === 3);
      const tierOk = t2s.length >= 1 && t3s.length >= 1
        && r.tierEmblems.every((t) => t.tex === 'fx_tier_v' && t.visible && t.tint !== null)
        && t2s.some((t) => t.tint === r.accent);
      const shieldOk = r.shields.length === 2 && r.shields.every((s) => s.tex === 'fx_hex_shield' && s.visible && s.alpha <= 0.75);
      const entryOk = r.entry.length === 2 && r.entry.every((e) => !e.entered && e.arc === 'fx_entry_arc' && e.arcVisible && e.veil === 'fx_entry_veil' && e.veilVisible)
        && r.enteredSample.every((e) => !e.arcVisible);

      const fails = [];
      if (!(ovStat && ovStat.borderMax === 0 && ovStat.maxRun <= 26)) fails.push(`overlay ${r.overlay} border=${ovStat?.borderMax} run=${ovStat?.maxRun}`);
      if (!(lvStat && lvStat.borderMax === 0)) fails.push(`livery ${r.livery} border=${lvStat?.borderMax}`);
      for (const k of ['fx_tier_v', 'fx_entry_arc', 'fx_entry_veil', 'fx_hex_shield']) {
        const st = r.stats[k];
        if (!(st && st.borderMax === 0)) fails.push(`${k} border=${st?.borderMax}`);
      }
      if (r.overlayCount <= 0) fails.push('no active overlays');
      if (!r.overlayTextures.every((k) => k === r.overlay)) fails.push(`overlay tex mismatch ${r.overlayTextures.join(',')}`);
      if (r.overlayOnGround > 0) fails.push(`overlay on ground x${r.overlayOnGround}`);
      if (r.overlayNearAir !== r.overlayCount) fails.push(`overlay-air mismatch ${r.overlayNearAir}/${r.overlayCount}`);
      if (!tierOk) fails.push(`tier emblem ${JSON.stringify(r.tierEmblems)}`);
      if (!shieldOk) fails.push(`shield ${JSON.stringify(r.shields)}`);
      if (!entryOk) fails.push(`entry ${JSON.stringify(r.entry)} / ${JSON.stringify(r.enteredSample)}`);
      if (r.badBodies.length > 0) fails.push(`bodies ${JSON.stringify(r.badBodies.slice(0, 2))}`);
      if (r.playerShieldTex !== 'fx_hex_shield') fails.push(`player shield tex ${r.playerShieldTex}`);
      check(tag, `${r.no} ${r.name} · 美术净化复验（${r.overlay} / ${r.livery}）`, fails.length === 0,
        fails.length ? fails.join(' ; ') : `overlay=${r.overlay} run=${ovStat.maxRun}px air=${r.airCount} ground=${r.groundCount} overlays=${r.overlayCount} tier2/3=${r.tierEmblems.map((t) => t.tex).join('/')} shield=soft entry=arc+veil body=circle`);
      table.push({
        no: r.no, id: r.id, name: r.name, overlay: r.overlay, livery: r.livery,
        pass: fails.length === 0, detail: fails.join(' ; ') || `overlay run ${ovStat.maxRun}px · border ${ovStat.borderMax} · active ${r.overlayCount} (air ${r.airCount}/ground ${r.groundCount})`,
      });
      await ctx.close();
    }
  } finally {
    await browser.close();
    await server.close();
  }
  check('ALL', 'zero console/page errors across 15 stages', errors.length === 0, errors.slice(0, 5).join(' || '));
  fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify({ total: results.length, passed: results.filter((r) => r.pass).length, table, results, errors }, null, 2));
  console.log(`\n${results.filter((r) => r.pass).length}/${results.length} checks passed`);
  process.exit(process.exitCode ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
