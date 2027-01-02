#!/usr/bin/env node
/**
 * v3.4 Boss 军火库强化 QA（无头 Chrome, 540×960 游戏原生坐标）
 *
 *  A. 三档基线矩阵：Stage 01/06/08/14/15 × EASY/NORMAL/HARD 的 HP 增幅、
 *     节奏、提前量、协同概率、护盾/狂暴阈值/敌弹上限/缺口/夹击间距严格落入
 *     设定区间且跨档递增；EASY 残血 P2+ 轻量护盾、NORMAL 每阶段护盾、
 *     HARD 多段护盾（破段重装 → 全破僵直）。
 *  B. 实际攻击循环节奏：Stage 01 三档冻结血量后测 6.5s 平均出手间隔，EASY > NORMAL > HARD。
 *  C. 7 种高阶弹道实测（Stage 14 HARD 狂暴态）：
 *     predictiveLeadAim / pulseAccelFan / braidRibbon / pincerArc /
 *     nestedCluster / comboPincer / hotspotDeny；以及炮口锚定误差 ≤ 2px、
 *     命中扣血/破盾、0.90× 判定圆。
 *  D. 压测 Stage 14 / 15 HARD 狂暴态 15 秒：活跃敌弹 ≤ 150、池不膨胀、零报错。
 *  E. 中 Boss 60% 继承：miniBossHpMult 公式 + 实战 HP/护盾。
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

const PORT = 4190;
const SHOT_DIR = path.resolve('qa/boss-arsenal');
fs.mkdirSync(SHOT_DIR, { recursive: true });

const results = [];
const check = (name, cond, detail = '') => {
  results.push({ name, pass: !!cond, detail });
  console.log(`${cond ? 'PASS' : 'FAIL'} | ${name}${detail ? ` | ${detail}` : ''}`);
  if (!cond) process.exitCode = 1;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const TIERS = {
  easy: { hp: [1.25, 1.35], pace: [0.85, 0.95], lead: [0.15, 0.30], combo: [0, 0.12], rest: [1200, 1500], cap: 62, normalCap: 50, enrage: 0.22, depth: 1, stars: 6, segs: 0, ringGap: 78, pincerGap: 140 },
  normal: { hp: [1.60, 1.85], pace: [0.72, 0.85], lead: [0.45, 0.65], combo: [0.25, 0.45], rest: [800, 1150], cap: 102, normalCap: 82, enrage: 0.30, depth: 1, stars: 8, segs: 1, ringGap: 64, pincerGap: 115 },
  hard: { hp: [2.10, 2.50], pace: [0.58, 0.74], lead: [0.70, 0.88], combo: [0.55, 0.80], rest: [480, 750], cap: 150, normalCap: 128, enrage: 0.38, depth: 2, stars: 8, segs: 3, ringGap: 54, pincerGap: 96 },
};
const STAGES = [
  { idx: 0, key: 'stage1_desert', label: '01 荒漠' },
  { idx: 5, key: 'stage_abyss', label: '06 深海' },
  { idx: 7, key: 'stage_crystal', label: '08 水晶' },
  { idx: 13, key: 'stage_horizon', label: '14 黑洞' },
  { idx: 14, key: 'stage_matrix', label: '15 矩阵' },
];

async function bootStagePage(browser, base, stageIdx, errors, tag) {
  const ctx = await browser.newContext({ viewport: { width: 540, height: 960 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${tag} pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/GPU stall|GL Driver|WebGL: INVALID|glBlitFramebuffer|Blit feedback/i.test(m.text())) {
      errors.push(`${tag} console: ${m.text().slice(0, 200)}`);
    }
  });
  await page.goto(`${base}/?play=1&debug=1&splash=0&auto=1&mode=campaign&stage=${stageIdx}&preset=min15`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => {
    const g = window.__karmanGame;
    return !!g && g.scene.isActive('GameScene') && g.scene.isActive('HUDScene') && !!g.scene.getScene('HUDScene').state;
  }, null, { timeout: 30000 });
  await sleep(650);
  await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    gs.player.grantInvincible(gs.time.now, 900000);
  });
  return { ctx, page };
}

async function spawnBoss(page, diff) {
  return page.evaluate(async (difficulty) => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const ai = gs.aiDirector;
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    ai.setDifficulty(difficulty);
    ai.debugRefreshArtillery();
    gs.director.stopForFinalBoss();
    gs.spawnBossNow();
    gs.clearRemainingEnemies();
    const hpMultUsed = ai.artillery.bossHpMult;
    gs.boss.y = gs.boss.enterY;
    await wait(200);
    if (gs.boss.state !== 'active') { gs.boss.y = gs.boss.enterY; await wait(160); }
    await wait(240);
    const b = gs.boss;
    const art = ai.artillery;
    return {
      difficulty: ai.spec.id, stageKey: gs.run.activeStageId,
      baseHp: gs.stageCfg.boss.hp, maxHp: b.maxHp, hpMultUsed, bossState: b.state,
      hpMult: art.bossHpMult, baseline: art.bossHpBaseline, ratio: art.bossHpMult / art.bossHpBaseline,
      miniMult: art.miniBossHpMult, pace: art.phasePaceMult, lead: art.leadAimFactor, combo: art.comboChance,
      restMin: art.restMinMs, restMax: art.restMaxMs, cap: art.bossBulletCap,
      actualCap: ai.enemyBulletCap, normalCap: ai.normalEnemyBulletCap, bossActive: ai.telemetry.bossActive,
      enrage: art.enrageThreshold, depth: art.clusterDepth, stars: art.clusterStars,
      segs: art.bossShieldSegments, ringGap: art.ringGapDeg, pincerGap: art.pincerGapPx,
    };
  }, diff);
}

/* ------------------------------------------------------------------ */
/*  A. tier matrix across 5 stages × 3 difficulties                    */
/* ------------------------------------------------------------------ */

const matrix = {};

async function runTierMatrix(browser, base, errors) {
  for (const st of STAGES) {
    const tag = `tier-${st.label}`;
    const { ctx, page } = await bootStagePage(browser, base, st.idx, errors, tag);
    const rows = {};
    for (const diff of ['easy', 'normal', 'hard']) {
      const r = await spawnBoss(page, diff);
      rows[diff] = r;
      const T = TIERS[diff];
      const p = `[${st.label} · ${diff}]`;
      check(`${p} stage id matches ${st.key}`, r.stageKey === st.key, r.stageKey);
      check(`${p} boss active & HP ratio in [${T.hp[0]}, ${T.hp[1]}]`, r.bossState === 'active' && r.ratio >= T.hp[0] - 0.001 && r.ratio <= T.hp[1] + 0.001, `ratio=${r.ratio.toFixed(3)} mult=${r.hpMult.toFixed(3)} base=${r.baseline.toFixed(3)}`);
      check(`${p} boss maxHp matches base×spawn-time mult (${r.baseHp}→${r.maxHp})`, Math.abs(r.maxHp - Math.round(r.baseHp * r.hpMultUsed)) <= 1, `expected≈${Math.round(r.baseHp * r.hpMultUsed)} used=${r.hpMultUsed.toFixed(3)}`);
      check(`${p} phasePaceMult in [${T.pace[0]}, ${T.pace[1]}]`, r.pace >= T.pace[0] - 0.001 && r.pace <= T.pace[1] + 0.001, r.pace.toFixed(3));
      check(`${p} leadAimFactor in [${T.lead[0]}, ${T.lead[1]}]`, r.lead >= T.lead[0] - 0.001 && r.lead <= T.lead[1] + 0.001, r.lead.toFixed(3));
      check(`${p} comboChance in [${T.combo[0]}, ${T.combo[1]}]`, r.combo >= T.combo[0] - 0.001 && r.combo <= T.combo[1] + 0.001, r.combo.toFixed(3));
      check(`${p} rest window inside [${T.rest[0]}, ${T.rest[1]}]ms`, r.restMin >= T.rest[0] - 1 && r.restMax <= T.rest[1] + 1 && r.restMin <= r.restMax, `${r.restMin.toFixed(0)}~${r.restMax.toFixed(0)}ms`);
      check(`${p} boss bullet cap ${T.cap} only during boss fight`, r.cap === T.cap && r.actualCap === T.cap && r.normalCap === T.normalCap && r.bossActive === true, `cap=${r.cap} live=${r.actualCap} normal=${r.normalCap} bossActive=${r.bossActive}`);
      check(`${p} enrage/depth/stars/segs/ringGap/pincerGap`, r.enrage === T.enrage && r.depth === T.depth && r.stars === T.stars && r.segs === T.segs && r.ringGap === T.ringGap && r.pincerGap === T.pincerGap, JSON.stringify({ enrage: r.enrage, depth: r.depth, stars: r.stars, segs: r.segs, ringGap: r.ringGap, pincerGap: r.pincerGap }));
      check(`${p} miniBossHpMult = 1+(bossHpMult-1)×0.6`, Math.abs(r.miniMult - (1 + (r.hpMult - 1) * 0.6)) < 1e-6, r.miniMult.toFixed(3));
    }
    // cross-tier ordering
    const { easy: e, normal: n, hard: h } = rows;
    check(`[${st.label}] tier ordering: HP ratio E<N<H`, e.ratio < n.ratio && n.ratio < h.ratio, `${e.ratio.toFixed(2)} < ${n.ratio.toFixed(2)} < ${h.ratio.toFixed(2)}`);
    check(`[${st.label}] tier ordering: lead E<N<H`, e.lead < n.lead && n.lead < h.lead, `${e.lead.toFixed(2)} < ${n.lead.toFixed(2)} < ${h.lead.toFixed(2)}`);
    check(`[${st.label}] tier ordering: combo E<N<H`, e.combo < n.combo && n.combo < h.combo, `${(e.combo * 100).toFixed(0)}% < ${(n.combo * 100).toFixed(0)}% < ${(h.combo * 100).toFixed(0)}%`);
    check(`[${st.label}] tier ordering: pace E>N>H (faster)`, e.pace > n.pace && n.pace >= h.pace, `${e.pace.toFixed(2)} > ${n.pace.toFixed(2)} >= ${h.pace.toFixed(2)}`);
    check(`[${st.label}] tier ordering: bullet cap E<N<H`, e.cap < n.cap && n.cap < h.cap, `${e.cap} < ${n.cap} < ${h.cap}`);
    check(`[${st.label}] tier ordering: rest E>N>H`, e.restMin > n.restMin && n.restMin > h.restMin, `${e.restMin.toFixed(0)} > ${n.restMin.toFixed(0)} > ${h.restMin.toFixed(0)}ms`);
    matrix[st.label] = rows;
    await ctx.close();
  }
}

/* ------------------------------------------------------------------ */
/*  A2. shields per tier + easy/normal corner behavior + cadence       */
/* ------------------------------------------------------------------ */

async function runShieldsAndCadence(browser, base, errors) {
  const { ctx, page } = await bootStagePage(browser, base, 0, errors, 'stage01-misc');
  for (const diff of ['easy', 'normal', 'hard']) {
    const res = await page.evaluate(async (difficulty) => {
      const gs = window.__karmanGame.scene.getScene('GameScene');
      const ai = gs.aiDirector;
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      ai.setDifficulty(difficulty);
      ai.debugRefreshArtillery();
      gs.director.stopForFinalBoss();
      gs.spawnBossNow();
      gs.clearRemainingEnemies();
      gs.boss.y = gs.boss.enterY;
      await wait(240);
      const b = gs.boss;
      b.clearTimers();
      for (let i = 0; i < 8; i++) b.damagePart(i, 99999, 100, 100);
      gs.enemyBullets.clearAll();
      // Shield probes must not be eaten by the player's auto-fire: neutralise
      // player-sourced damageCore and drive the original directly.
      if (!window.__origBossDamageCore) window.__origBossDamageCore = b.damageCore;
      const core = window.__origBossDamageCore.bind(b);
      b.damageCore = () => 0;
      b.hp = b.maxHp * 0.56;
      core(b.maxHp * 0.12);
      const fresh = b.debugSnapshot();
      await wait(720); // let the 0.6s phase-charge ceremony finish
      const settled = b.debugSnapshot();
      const out = {
        difficulty, phase: fresh.phase, segs: fresh.shieldSegments, total: fresh.shieldTotal,
        shieldHp: Math.round(fresh.shieldHp), chargingAtP2: fresh.charging,
        chargingAfter720: settled.charging, shieldHpAfter720: Math.round(b.shieldHp),
        segsAfter720: settled.shieldSegments,
      };
      const hp0 = b.hp;
      if (difficulty === 'hard') {
        const segHp = b.shieldHp;
        core(segHp + 1);
        await wait(50);
        out.afterSeg1 = { segs: b.debugSnapshot().shieldSegments, shieldHp: Math.round(b.shieldHp), hpDelta: +(b.hp - hp0).toFixed(2), charging: b.debugSnapshot().charging };
        core(b.shieldHp + 25);
        await wait(50);
        out.afterAll = { segs: b.debugSnapshot().shieldSegments, shieldHp: Math.round(b.shieldHp), hpDelta: +(b.hp - hp0).toFixed(2), charging: b.debugSnapshot().charging };
      } else {
        core(b.shieldHp); // exact segment depletion, no overflow
        await wait(50);
        out.afterBreak = { segs: b.debugSnapshot().shieldSegments, hpDelta: +(b.hp - hp0).toFixed(2), charging: b.debugSnapshot().charging };
      }
      b.damageCore = window.__origBossDamageCore; // restore for the next tier probe
      return out;
    }, diff);
    if (diff === 'easy') {
      check('[shields·easy] light residual shield (1 segment) only at P2+ low HP, no decay/regen', res.phase === 1 && res.segs === 1 && res.total >= 1 && res.shieldHp > 0 && res.chargingAtP2 === true && res.chargingAfter720 === false && res.shieldHpAfter720 === res.shieldHp && res.segsAfter720 === 1, JSON.stringify(res));
      check('[shields·easy] absorbing the burst leaves hull untouched & opens no stagger', res.afterBreak.segs === 0 && res.afterBreak.hpDelta === 0 && res.afterBreak.charging === false, JSON.stringify(res.afterBreak));
    } else if (diff === 'normal') {
      check('[shields·normal] one energy shield segment on phase change, full after 0.6s charge', res.phase === 1 && res.segs === 1 && res.shieldHp > 0 && res.total >= 1 && res.chargingAtP2 === true && res.chargingAfter720 === false && res.shieldHpAfter720 > 0, JSON.stringify(res));
      check('[shields·normal] break applies full absorb (no overflow) & opens 0.5s stagger', res.afterBreak.segs === 0 && res.afterBreak.hpDelta === 0 && res.afterBreak.charging === true, JSON.stringify(res.afterBreak));
    } else {
      check('[shields·hard] multi-segment hex shield (2 segments at P2), full after 0.6s charge', res.phase === 1 && res.segs === 2 && res.shieldHp > 0 && res.chargingAtP2 === true && res.chargingAfter720 === false && res.segsAfter720 === 2, JSON.stringify(res));
      check('[shields·hard] breaking 1 segment re-arms next & blocks hull damage', res.afterSeg1.segs === 1 && res.afterSeg1.shieldHp > 0 && res.afterSeg1.hpDelta === 0 && res.afterSeg1.charging === false, JSON.stringify(res.afterSeg1));
      check('[shields·hard] breaking all segments opens 0.9s stagger & hull takes damage', res.afterAll.segs === 0 && res.afterAll.hpDelta < 0 && res.afterAll.charging === true, JSON.stringify(res.afterAll));
    }
  }

  /* ---- easy / normal / hard pattern flavor checks on stage 01 ---- */
  const flavor = {};
  for (const diff of ['easy', 'normal', 'hard']) {
    flavor[diff] = await page.evaluate(async (difficulty) => {
      const gs = window.__karmanGame.scene.getScene('GameScene');
      const ai = gs.aiDirector;
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      ai.setDifficulty(difficulty);
      ai.debugRefreshArtillery();
      gs.director.stopForFinalBoss();
      gs.spawnBossNow();
      gs.clearRemainingEnemies();
      gs.boss.y = gs.boss.enterY;
      await wait(240);
      const b = gs.boss;
      const freeze = () => { b.clearTimers(); b.stream = null; b.attackTimer = 1e9; b.phaseChargeUntil = gs.time.now + 1e9; gs.enemyBullets.clearAll(); gs.beams.length = 0; };
      const act = () => { const a = []; gs.enemyBullets.forEachActive((x) => a.push(x)); return a; };
      const out = { difficulty };
      // nestedCluster at full HP (not enraged)
      freeze();
      b.debugRunAttack('nestedCluster');
      await wait(90);
      const shells = act().filter((x) => x.texture.key === 'eb_cluster_shell');
      out.shells = shells.length;
      out.nestedAtFull = shells.filter((x) => x.cluster && x.cluster.nested).length;
      out.shellStars = shells.map((x) => (x.cluster ? x.cluster.count : 0));
      // braidRibbon chain count
      freeze();
      b.debugRunAttack('braidRibbon');
      await wait(520);
      out.sineBullets = act().filter((x) => !!x.sine).length;
      out.sineAngVel = act().filter((x) => !!x.sine && x.angVel !== 0).length;
      // hotspotDeny behavior
      freeze();
      const zone = ai.hotspotZone;
      b.debugRunAttack('hotspotDeny');
      await wait(340);
      const a3 = act();
      out.zone = zone;
      out.hotspot = {
        shells: a3.filter((x) => x.texture.key === 'eb_cluster_shell').length,
        blades: a3.filter((x) => x.boomerangAtAge > 0).length,
        normal: a3.filter((x) => x.texture.key !== 'eb_cluster_shell' && x.boomerangAtAge === 0).length,
      };
      freeze();
      return out;
    }, diff);
  }
  const fe = flavor.easy; const fn = flavor.normal; const fh = flavor.hard;
  check('[easy] nestedCluster: 6 slow starlets, no nested second stage', fe.shells >= 1 && fe.nestedAtFull === 0 && fe.shellStars.every((c) => c === 6), JSON.stringify(fe));
  check('[normal] nestedCluster: 8 starlets, no nested second stage', fn.shells >= 1 && fn.nestedAtFull === 0 && fn.shellStars.every((c) => c === 8), JSON.stringify(fn));
  check('[hard] nestedCluster at full HP: 8 starlets, nested locked (残血/P3 才解锁)', fh.shells >= 1 && fh.nestedAtFull === 0 && fh.shellStars.every((c) => c === 8), JSON.stringify(fh));
  check('[easy] braidRibbon single chain vs [normal/hard] twin braid', fe.sineBullets >= 1 && fe.sineBullets <= 4 && fn.sineBullets >= 6 && fh.sineBullets >= 6 && fn.sineBullets >= fe.sineBullets * 1.5, `sine easy=${fe.sineBullets} normal=${fn.sineBullets} hard=${fh.sineBullets}`);
  check('[hard] braidRibbon adds angular drift; easy/normal do not', fh.sineAngVel > 0 && fe.sineAngVel === 0 && fn.sineAngVel === 0, `easy=${fe.sineAngVel} normal=${fn.sineAngVel} hard=${fh.sineAngVel}`);
  check('[easy] hotspotDeny falls back to a fair 3-bullet aimed fan', fe.hotspot.shells === 0 && fe.hotspot.blades === 0 && fe.hotspot.normal >= 3, JSON.stringify(fe.hotspot));
  check('[normal] hotspotDeny spawns forcing cluster shell + lateral blades', fn.hotspot.shells >= 1 && fn.hotspot.blades >= 2, JSON.stringify(fn.hotspot));
  check('[hard] hotspotDeny spawns forcing cluster shell + lateral blades', fh.hotspot.shells >= 1 && fh.hotspot.blades >= 2, JSON.stringify(fh.hotspot));

  /* ---- measured attack cadence on stage 01 (HP frozen) ---- */
  const cadence = {};
  for (const diff of ['easy', 'normal', 'hard']) {
    cadence[diff] = await page.evaluate(async (difficulty) => {
      const gs = window.__karmanGame.scene.getScene('GameScene');
      const ai = gs.aiDirector;
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      ai.setDifficulty(difficulty);
      ai.debugRefreshArtillery();
      gs.director.stopForFinalBoss();
      gs.spawnBossNow();
      gs.clearRemainingEnemies();
      gs.boss.y = gs.boss.enterY;
      await wait(240);
      const b = gs.boss;
      b.clearTimers(); b.stream = null; gs.enemyBullets.clearAll(); gs.beams.length = 0;
      b.damageCore = () => 0;
      b.damagePart = () => 0;
      b.attackTimer = 0.05;
      await wait(500);
      const c0 = b.attackCount; const t0 = performance.now();
      await wait(6500);
      const c1 = b.attackCount; const t1 = performance.now();
      return { difficulty, attacks: c1 - c0, avgMs: Math.round((t1 - t0) / Math.max(1, c1 - c0)) };
    }, diff);
    await sleep(150);
  }
  check('[cadence] measured avg attack cycle EASY > NORMAL > HARD', cadence.easy.avgMs > cadence.normal.avgMs && cadence.normal.avgMs > cadence.hard.avgMs, `${cadence.easy.avgMs} / ${cadence.normal.avgMs} / ${cadence.hard.avgMs} ms`);
  check('[cadence] all three tiers keep attacking (no idle lock)', cadence.easy.attacks >= 3 && cadence.normal.attacks >= 4 && cadence.hard.attacks >= 5, `attacks ${cadence.easy.attacks}/${cadence.normal.attacks}/${cadence.hard.attacks}`);

  await ctx.close();
  return { flavor, cadence };
}

/* ------------------------------------------------------------------ */
/*  C. 7 advanced patterns deep test on Stage 14 HARD                  */
/* ------------------------------------------------------------------ */

async function runPatterns(browser, base, errors) {
  const { ctx, page } = await bootStagePage(browser, base, 13, errors, 'patterns');
  const prep = await page.evaluate(async () => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const ai = gs.aiDirector;
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    ai.setDifficulty('hard');
    ai.debugRefreshArtillery();
    gs.director.stopForFinalBoss();
    gs.spawnBossNow();
    gs.clearRemainingEnemies();
    gs.boss.y = gs.boss.enterY;
    await wait(260);
    const b = gs.boss;
    b.clearTimers();
    for (let i = 0; i < 8; i++) b.damagePart(i, 99999, 100, 100);
    b.hp = b.maxHp * 0.56;
    b.damageCore(b.maxHp * 0.12);
    await wait(780);
    b.hp = b.maxHp * 0.18;
    await wait(160);
    b.clearTimers(); b.stream = null; b.attackTimer = 1e9; b.phaseChargeUntil = gs.time.now + 1e9;
    gs.enemyBullets.clearAll(); gs.beams.length = 0;
    return { snap: b.debugSnapshot(), stage: gs.run.activeStageId };
  });
  check('[patterns] setup: Stage 14 HARD boss in P2 + enraged + shield', prep.stage === 'stage_horizon' && prep.snap.phase === 1 && prep.snap.enraged === true && prep.snap.clusterDepth === 2, JSON.stringify({ phase: prep.snap.phase, enraged: prep.snap.enraged, shield: prep.snap.shieldSegments }));
  // F9 debug panel must expose the new Boss artillery line.
  const f9line = await page.evaluate(() => {
    const hud = window.__karmanGame.scene.getScene('HUDScene');
    if (!hud.aiDebugVisible) hud.toggleAiDebug();
    const txt = hud.aiDebugText ? hud.aiDebugText.text : '';
    hud.toggleAiDebug();
    return txt.split('\n').find((l) => l.startsWith('BOSS:')) || '';
  });
  check('[F9] debug panel shows「BOSS: P2/2 | LEAD: … | COMBO: …% | ENRAGE: ON | BOSS CAP: 150」', /^BOSS: P2\/2 \| LEAD: 0\.7\d \| COMBO: \d+% \| ENRAGE: ON \| BOSS CAP: 150$/.test(f9line), f9line);

  const run = async (name) => page.evaluate((n) => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const b = gs.boss;
    b.clearTimers(); b.stream = null; b.attackTimer = 1e9; b.phaseChargeUntil = gs.time.now + 1e9;
    gs.enemyBullets.clearAll(); gs.beams.length = 0;
    b.debugRunAttack(n);
    return b.lastAttackName;
  }, name);

  /* ---- 1. predictiveLeadAim ---- */
  await run('predictiveLeadAim');
  const leadStat = await page.evaluate(async () => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    await wait(70);
    const beams = gs.beams.map((b) => ({ active: b.activeMs, warn: b.warnMs, x2: b.x2, y2: b.y2 }));
    const snap = { ...gs.lastLeadAim, px: gs.player.x, py: gs.player.y };
    return { beams, snap };
  });
  check('[predictiveLeadAim] 0.55s hair-thin telegraph aim line (warning-only, never hurts)', leadStat.beams.some((b) => b.warn === 550 && b.active === 0), JSON.stringify(leadStat.beams));
  const leadMove = await page.evaluate(async () => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const b = gs.boss;
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    b.clearTimers(); b.stream = null; b.attackTimer = 1e9; b.phaseChargeUntil = gs.time.now + 1e9;
    gs.enemyBullets.clearAll(); gs.beams.length = 0;
    const px0 = gs.player.x;
    const iv = setInterval(() => { gs.player.x = Math.max(70, gs.player.x - 6); }, 30);
    await wait(650);
    b.debugRunAttack('predictiveLeadAim');
    await wait(90);
    const mv = { ...gs.lastLeadAim, px: gs.player.x };
    clearInterval(iv);
    gs.player.x = px0;
    return mv;
  });
  const statDelta = Math.abs(leadStat.snap.leadAngle - leadStat.snap.baseAngle);
  const moveDelta = Math.abs(leadMove.leadAngle - leadMove.baseAngle);
  check('[predictiveLeadAim] stationary target → predicted=false, tiny offset', leadStat.snap.predicted === false && statDelta < 6, `delta=${statDelta.toFixed(1)}°`);
  check('[predictiveLeadAim] moving target → predicted=true, large lead offset', leadMove.predicted === true && moveDelta > statDelta + 8, `delta=${moveDelta.toFixed(1)}° vs static ${statDelta.toFixed(1)}°`);
  check('[predictiveLeadAim] aim point shifts ahead of left-moving player', leadMove.aimX < leadMove.px - 25, `aimX=${leadMove.aimX.toFixed(0)} px=${leadMove.px.toFixed(0)}`);
  check('[predictiveLeadAim] intercept time clamped 0..1.35s', leadMove.t >= 0 && leadMove.t <= 1.35, String(leadMove.t));

  /* ---- 2. pulseAccelFan ---- */
  await run('pulseAccelFan');
  const pulse = await page.evaluate(async () => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    await wait(40);
    let pb = null;
    gs.enemyBullets.forEachActive((x) => { if (!pb && x.pulseHoldMs > 0) pb = x; });
    const speeds = [];
    const frames = [];
    if (pb) {
      for (let i = 0; i < 13; i++) {
        speeds.push(Math.round(Math.hypot(pb.body.velocity.x, pb.body.velocity.y)));
        if (i < 4) frames.push(pb.texture.key);
        await wait(80);
      }
    }
    return { speeds, frames, found: !!pb };
  });
  const sp = pulse.speeds;
  const hoverMin = Math.min(...sp);
  const maxSpeed = Math.max(...sp);
  check('[pulseAccelFan] three-phase speed curve: fast → hover ~42 → burst', pulse.found && sp[0] >= 250 && hoverMin >= 30 && hoverMin <= 60 && maxSpeed >= 300 && sp[sp.length - 1] >= 250, JSON.stringify(sp));
  check('[pulseAccelFan] hold window dwells several samples at hover speed', sp.filter((v) => v <= 60).length >= 3, JSON.stringify(sp));

  /* ---- 3. braidRibbon ---- */
  await run('braidRibbon');
  await sleep(650);
  await page.screenshot({ path: path.join(SHOT_DIR, 'hard-stage14-braid.png') });
  const braid = await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const a = [];
    gs.enemyBullets.forEachActive((x) => { if (x.sine) a.push(x); });
    const pairs = [];
    for (let i = 0; i < a.length && pairs.length < 3; i++) {
      for (let j = i + 1; j < a.length; j++) {
        if (Math.abs(a[i].sine.freq - a[j].sine.freq) < 0.2 && Math.abs(a[i].sine.amp - a[j].sine.amp) < 8) {
          let d = Math.abs(a[i].sine.phase - a[j].sine.phase) % (Math.PI * 2);
          if (d > Math.PI) d = Math.PI * 2 - d;
          pairs.push(+(d).toFixed(2));
        }
      }
    }
    return { sine: a.length, angVel: a.filter((x) => x.angVel !== 0).length, cosPairs: pairs.slice(0, 3) };
  });
  check('[braidRibbon] twin mirrored sine chain (phase diff ≈ π) + HARD drift', braid.sine >= 4 && braid.angVel >= 2 && braid.cosPairs.some((d) => Math.abs(d - Math.PI) < 0.35), JSON.stringify(braid));

  /* ---- 4. pincerArc ---- */
  await run('pincerArc');
  const pincerArc = await page.evaluate(async () => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    await wait(90);
    const a = [];
    gs.enemyBullets.forEachActive((x) => a.push(x));
    return {
      curving: a.filter((x) => x.angVel !== 0).length,
      pos: a.filter((x) => x.angVel > 0).length,
      neg: a.filter((x) => x.angVel < 0).length,
      speeds: [...new Set(a.filter((x) => x.angVel !== 0).map((x) => Math.round(Math.hypot(x.body.velocity.x, x.body.velocity.y))))],
    };
  });
  check('[pincerArc] both wings curve inward (opposite angular velocities)', pincerArc.curving >= 4 && pincerArc.pos >= 1 && pincerArc.neg >= 1, JSON.stringify(pincerArc));

  /* ---- 5. nestedCluster (HARD enraged → 2-level burst) ---- */
  await run('nestedCluster');
  const nestedData = await page.evaluate(async () => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    await wait(380); // both shells (0ms & 280ms) are airborne before their ~1.3s split
    const shells = [];
    gs.enemyBullets.forEachActive((x) => {
      if (x.cluster && x.cluster.nested) {
        shells.push({ count: x.cluster.count, nestedCount: x.cluster.nested.count, carriers: x.cluster.nested.carriers, frame: x.cluster.nested.frame, delay: x.cluster.nested.delayMs });
      }
    });
    let maxLances = 0; let maxStarlets = 0;
    for (let i = 0; i < 30; i++) {
      await wait(100);
      let lances = 0; let starlets = 0;
      gs.enemyBullets.forEachActive((x) => {
        if (x.texture.key === 'eb_lance') lances += 1;
        else if (x.texture.key === 'eb_starlet') starlets += 1;
      });
      if (lances > maxLances) maxLances = lances;
      if (starlets > maxStarlets) maxStarlets = starlets;
    }
    return { shells, maxLances, maxStarlets };
  });
  // dedicated shot for the mid-burst frame (needles become visible ~1.8s after launch)
  await run('nestedCluster');
  await sleep(1950);
  await page.screenshot({ path: path.join(SHOT_DIR, 'hard-stage14-nested.png') });
  check('[nestedCluster] HARD enraged shells carry nested 2nd stage (2 carriers × 3 needles)', nestedData.shells.length >= 2 && nestedData.shells.every((s) => s.count === 8 && s.nestedCount === 3 && s.carriers === 2 && s.frame === 'eb_lance' && s.delay === 430), JSON.stringify(nestedData.shells));
  check('[nestedCluster] second-stage needle burst actually spawns (≥6 concurrent needles)', nestedData.maxLances >= 6 && nestedData.maxStarlets >= 6, JSON.stringify({ maxLances: nestedData.maxLances, maxStarlets: nestedData.maxStarlets }));

  /* ---- 6. comboPincer (beams gap + missiles + anchor error) ---- */
  await run('comboPincer');
  const pincerData = await page.evaluate(async () => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const b = gs.boss;
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    await wait(60);
    const startBeams = gs.beams.filter((x) => x.pincer).map((x) => ({ side: x.pincer.side, minGap: x.pincer.minGapPx, startGap: x.pincer.startGapPx, warn: x.warnMs, active: x.activeMs }));
    let minGap = 1e9; let maxGap = 0; let maxErr = 0; let maxMissiles = 0; let delay = 0; let armed = false; let sawPincerBeams = 0;
    const atkSeen = {}; const msLog = [];
    for (let i = 0; i < 62; i++) {
      await wait(55);
      atkSeen[b.lastAttackName + '@' + Math.round(b.attackTimer)] = (atkSeen[b.lastAttackName + '@' + Math.round(b.attackTimer)] || 0) + 1;
      const beams = gs.beams.filter((x) => x.pincer);
      if (beams.length > sawPincerBeams) sawPincerBeams = beams.length;
      if (beams.length === 2) {
        const l = beams.find((x) => x.pincer.side === -1);
        const r = beams.find((x) => x.pincer.side === 1);
        if (l && r) {
          const gap = r.x2 - l.x2;
          if (gap < minGap) minGap = gap;
          if (gap > maxGap) maxGap = gap;
        }
        for (const bm of beams) {
          const idx = bm.pincer.side < 0 ? 0 : 1;
          const m = b.muzzlePos(idx);
          const e = Math.hypot(bm.x1 - m.x, bm.y1 - m.y);
          if (e > maxErr) maxErr = e;
        }
      }
      let ms = 0;
      gs.enemyBullets.forEachActive((x) => {
        if (x.isMissile && x.maxLife === 5600) {
          ms += 1;
          if (x.homingDelayMs > 0) delay = x.homingDelayMs;
          else armed = true;
        }
      });
      if (ms > maxMissiles) maxMissiles = ms;
      if (ms > 4 && msLog.length < 4) msLog.push({ i, ms, atk: b.lastAttackName, timer: Math.round(b.attackTimer), ch: Math.round(b.phaseChargeUntil - gs.time.now) });
    }
    return { startBeams, minGap, maxGap, maxErr, maxMissiles, delay, armed, sawPincerBeams, atkSeen, msLog };
  });
  // dedicated shot with lasers + blinking missiles live
  await run('comboPincer');
  await sleep(1450);
  await page.screenshot({ path: path.join(SHOT_DIR, 'hard-stage14-comboPincer.png') });
  check('[comboPincer] twin shrinking pincer lasers from left/right turrets', pincerData.startBeams.length === 2 && pincerData.startBeams.some((p) => p.side === -1) && pincerData.startBeams.some((p) => p.side === 1) && pincerData.startBeams.every((p) => p.warn === 780 && p.active === 2700 && p.minGap === 96), JSON.stringify(pincerData.startBeams));
  check('[comboPincer] safe lane never pinches: min gap ≥ 96px (hard)', pincerData.minGap >= 95.5 && pincerData.minGap <= 130 && pincerData.maxGap >= 300, `min=${pincerData.minGap.toFixed(1)} max=${pincerData.maxGap.toFixed(1)}`);
  check('[comboPincer] pincer laser anchors stay ≤ 2px on live muzzles', pincerData.maxErr <= 2.0, `maxErr=${pincerData.maxErr.toFixed(2)}px`);
  check('[comboPincer] 4 delayed homing missiles (0.6s red-blink) then arm', pincerData.maxMissiles === 4 && pincerData.delay === 600 && pincerData.armed === true, JSON.stringify({ missiles: pincerData.maxMissiles, delay: pincerData.delay, armed: pincerData.armed }));

  /* ---- sweepLaser anchor error too ---- */
  await run('sweepLaser');
  let sweepErr = 0;
  for (let i = 0; i < 26; i++) {
    await sleep(45);
    const e = await page.evaluate(() => {
      const gs = window.__karmanGame.scene.getScene('GameScene');
      const b = gs.boss;
      const bm = gs.beams.find((x) => x.sweep && x.sourceGetter);
      if (!bm) return 0;
      const m = b.muzzlePos(0);
      return Math.hypot(bm.x1 - m.x, bm.y1 - m.y);
    });
    sweepErr = Math.max(sweepErr, e);
  }
  check('[anchor] sweeping laser follows live muzzle ≤ 2px', sweepErr <= 2.0, `maxErr=${sweepErr.toFixed(2)}px`);

  /* ---- 7. hotspotDeny ---- */
  const hsZone = await page.evaluate(() => window.__karmanGame.scene.getScene('GameScene').aiDirector.hotspotZone);
  await run('hotspotDeny');
  const hotspot = await page.evaluate(async () => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    await wait(380);
    const a = [];
    gs.enemyBullets.forEachActive((x) => a.push(x));
    return { shells: a.filter((x) => x.texture.key === 'eb_cluster_shell').length, blades: a.filter((x) => x.boomerangAtAge > 0).length };
  });
  check('[hotspotDeny] tilts one forcing salvo (burst shell + 2 lateral blades) at hot zone', hotspot.shells >= 1 && hotspot.blades >= 2, `zone=${hsZone} ${JSON.stringify(hotspot)}`);

  /* ---- hit tests: new patterns' bullets always damage (shield → life) ---- */
  const hit = await page.evaluate(async () => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const b = gs.boss;
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    b.clearTimers(); b.stream = null; b.attackTimer = 1e9; b.phaseChargeUntil = gs.time.now + 1e9;
    gs.enemyBullets.clearAll(); gs.beams.length = 0;
    const p = gs.player;
    const out = {};
    p.resetInvincible(gs.time.now, 0);
    p.shield = 0;
    p.grantShield(gs.time.now);
    out.shieldBefore = p.shield;
    out.livesBefore = gs.run.lives;
    // pulse-curve bullet dropped straight above the player
    gs.enemyPulseFan(p.x, p.y - 90, 1, 0, 90, 320, { decelMs: 200, holdMs: 200, hoverSpeed: 60, burstSpeed: 340 }, {});
    await wait(900);
    out.afterPulse = { shield: p.shield, lives: gs.run.lives, invincible: p.isInvincible(gs.time.now) };
    p.resetInvincible(gs.time.now, 0);
    const lives2 = gs.run.lives;
    // lead-aim bullet fired from directly above a stationary player
    gs.enemyLeadAimFan(p.x, p.y - 80, 1, 0, 300, false, {});
    await wait(700);
    out.afterLead = { shield: p.shield, lives: gs.run.lives, livesBefore: lives2 };
    out.radiusNormal = null;
    gs.enemyBullets.clearAll();
    const bl = gs.enemyShot(p.x, p.y - 200, 90, 100, false);
    const bh = gs.enemyShot(p.x, p.y - 200, 90, 100, true);
    out.radiusNormal = bl ? +bl.radius.toFixed(3) : null;
    out.radiusHeavy = bh ? +bh.radius.toFixed(3) : null;
    gs.enemyBullets.clearAll();
    return out;
  });
  check('[hit] pulse bullet breaks player hex shield (100% collision, 0.90× radius)', hit.shieldBefore === 1 && hit.afterPulse.shield === 0 && hit.afterPulse.lives === hit.livesBefore, JSON.stringify({ before: [hit.shieldBefore, hit.livesBefore], afterPulse: hit.afterPulse }));
  check('[hit] lead-aim bullet removes a life when unshielded', hit.afterLead.lives === hit.afterLead.livesBefore - 1, JSON.stringify(hit.afterLead));
  check('[hit] hit circles stay 0.90× of the solid white core', Math.abs(hit.radiusNormal - 5.04) < 0.02 && Math.abs(hit.radiusHeavy - 7.65) < 0.02, `normal=${hit.radiusNormal} heavy=${hit.radiusHeavy}`);

  await ctx.close();
  return { nestedData, pincerData, sweepErr, braid, pincerArc, pulse, leadStat, leadMove };
}

/* ------------------------------------------------------------------ */
/*  D. HARD enraged 15s stress on Stage 14 / 15                        */
/* ------------------------------------------------------------------ */

async function runStress(browser, base, errors, st) {
  const { ctx, page } = await bootStagePage(browser, base, st.idx, errors, `stress-${st.label}`);
  const warm = await page.evaluate(async () => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const ai = gs.aiDirector;
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    ai.setDifficulty('hard');
    ai.debugRefreshArtillery();
    gs.director.stopForFinalBoss();
    gs.spawnBossNow();
    gs.clearRemainingEnemies();
    gs.boss.y = gs.boss.enterY;
    await wait(260);
    const b = gs.boss;
    b.clearTimers();
    for (let i = 0; i < 8; i++) b.damagePart(i, 99999, 100, 100);
    b.hp = b.maxHp * 0.56;
    b.damageCore(b.maxHp * 0.12);
    await wait(780);
    b.hp = b.maxHp * 0.18;
    await wait(160);
    b.damageCore = () => 0;
    b.damagePart = () => 0;
    b.attackTimer = 0.2;
    await wait(1500);
    return {
      enraged: b.enraged, cap: ai.enemyBulletCap, bossCap: ai.artillery.bossBulletCap,
      pool: gs.enemyBullets.getChildren().length, children: gs.children.list.length, attacks: b.attackCount,
      shots: gs.enemyBullets.countActive(),
    };
  });
  let maxBullets = 0; let maxBeams = 0; let minBullets = 1e9;
  let attacks = warm.attacks;
  let mid = null;
  for (let i = 0; i < 150; i++) {
    const s = await page.evaluate(() => {
      const gs = window.__karmanGame.scene.getScene('GameScene');
      const b = gs.boss;
      return {
        bullets: gs.enemyBullets.countActive(), cap: gs.aiDirector.enemyBulletCap, beams: gs.beams.length,
        children: gs.children.list.length, pool: gs.enemyBullets.getChildren().length, attacks: b.attackCount, enraged: b.enraged,
      };
    });
    maxBullets = Math.max(maxBullets, s.bullets);
    minBullets = Math.min(minBullets, s.bullets);
    maxBeams = Math.max(maxBeams, s.beams);
    attacks = s.attacks;
    // snapshot at ~5s (pool should have reached its steady size by then)
    if (i === 50) mid = { children: s.children, pool: s.pool };
    await sleep(100);
  }
  const end = await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    return { pool: gs.enemyBullets.getChildren().length, children: gs.children.list.length, hp: Math.round(gs.boss.hp), enraged: gs.boss.enraged, state: gs.boss.state };
  });
  await page.screenshot({ path: path.join(SHOT_DIR, `hard-${st.label.replace(/\s+/g, '')}-stress.png`) });
  check(`[stress ${st.label}] 15s HARD enraged: active enemy bullets peak ≤ 150 (cap)`, warm.cap === 150 && maxBullets <= 150 && maxBullets >= 35, `peak=${maxBullets} min=${minBullets} cap=${warm.cap}`);
  check(`[stress ${st.label}] boss keeps attacking under pressure`, attacks - warm.attacks >= 8, `attacks in 15s=${attacks - warm.attacks}`);
  check(`[stress ${st.label}] bullet pool bounded ≤560 & tracks peak concurrency, beams ≤ 14, steady children (no per-frame leak)`, warm.pool <= 560 && end.pool <= 560 && end.pool <= maxBullets + 12 && maxBeams <= 14 && end.children - mid.children <= 150, `pool ${warm.pool}→${mid.pool}→${end.pool} (peak bullets ${maxBullets}) beams≤${maxBeams} children ${mid.children}→${end.children}`);
  check(`[stress ${st.label}] enraged flag persists & boss stays alive`, end.enraged === true && end.state === 'active' && end.hp > 0, JSON.stringify({ enraged: end.enraged, state: end.state, hp: end.hp }));
  await ctx.close();
  return { maxBullets, maxBeams, attackDelta: attacks - warm.attacks, childrenDelta: end.children - mid.children, pool: end.pool };
}

/* ------------------------------------------------------------------ */
/*  E. mini-boss 60 % inheritance                                       */
/* ------------------------------------------------------------------ */

async function runMiniBoss(browser, base, errors) {
  const { ctx, page } = await bootStagePage(browser, base, 0, errors, 'miniboss');
  const mb = await page.evaluate(async () => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const ai = gs.aiDirector;
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    ai.setDifficulty('hard');
    ai.debugRefreshArtillery();
    gs.startMiniBoss();
    gs.miniBoss.y = 205;
    await wait(280);
    const b = gs.miniBoss;
    const baseHp = gs.stageCfg.boss.hp * 0.42 + 26;
    return {
      state: b.state, maxHp: b.maxHp, baseHp, expected: Math.round(baseHp * ai.artillery.miniBossHpMult),
      mult: ai.artillery.miniBossHpMult, bossMult: ai.artillery.bossHpMult, shield: !!b.shield && b.shield.isActive,
      activeCap: ai.enemyBulletCap, cap: ai.enemyBulletCap,
    };
  });
  check('[mini-boss] HARD mini inherits 60% tier boost (HP scales with multiBossHpMult)', mb.state === 'active' && Math.abs(mb.maxHp - mb.expected) <= 1 && Math.abs(mb.mult - (1 + (mb.bossMult - 1) * 0.6)) < 1e-6, JSON.stringify(mb));
  check('[mini-boss] HARD mini spawns with hex shield & boss bullet cap', mb.shield === true && mb.cap === 150, JSON.stringify({ shield: mb.shield, cap: mb.cap }));
  await ctx.close();
  return mb;
}

/* ------------------------------------------------------------------ */

async function main() {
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
  let extras = {};
  try {
    await runTierMatrix(browser, base, errors);
    extras.flavor = await runShieldsAndCadence(browser, base, errors);
    extras.patterns = await runPatterns(browser, base, errors);
    extras.stress = [];
    for (const st of [STAGES[3], STAGES[4]]) {
      extras.stress.push({ stage: st.label, ...(await runStress(browser, base, errors, st)) });
    }
    extras.miniboss = await runMiniBoss(browser, base, errors);
  } finally {
    await browser.close();
    await server.close();
  }
  check('zero console/page errors', errors.length === 0, errors.slice(0, 6).join(' || '));
  fs.writeFileSync(path.join(SHOT_DIR, 'report.json'), JSON.stringify({
    total: results.length, passed: results.filter((r) => r.pass).length, results, matrix, extras, errors,
  }, null, 2));
  console.log(`\n${results.filter((r) => r.pass).length}/${results.length} checks passed`);
  process.exit(process.exitCode ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
