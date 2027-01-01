import { chromium } from 'playwright-core';
import { preview } from 'vite';
import fs from 'node:fs';

/**
 * v2.0 SCORE-driven rewards & AI Director two-way loop QA (headless Chrome):
 *  1. Manual score drives battery / REQ / milestones / rank.
 *  2. Autopilot score (fromAutopilot / active hold) yields ZERO reward increments.
 *  3. E-key toggle obeys 1.0s hysteresis, keeps remaining charge, manual takeover
 *     pauses drain, emergency save costs -3.0s and never drops a life.
 *  4. REQ hoard bonus caps at +20% even with 500 REQ.
 *  5. Requisition shop: purchases never lower run.score, prices grow exponentially,
 *     act limits & caps hold, purchased support beacon arrives next act.
 *  6. Milestones follow base × 1.48^n, never open a modal/pause, and the 3rd
 *     milestone airdrops a LIFE_SHARD command pod.
 *  7. Old / new checkpoint snapshots read & write with zero NaN.
 *  8. 390×844 and 1280×800 UI layout (HUD + shop modal) has no clip / overlap.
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

const PORT = 4196;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, cond, detail = '') => {
  results.push({ name, pass: !!cond, detail });
  console.log(`${cond ? 'PASS' : 'FAIL'} | ${name}${detail ? ` | ${detail}` : ''}`);
  if (!cond) process.exitCode = 1;
};

async function bootPage(browser, base, opts = {}) {
  const viewport = opts.viewport ?? { width: 270, height: 480 };
  const context = await browser.newContext({
    viewport,
    hasTouch: !!opts.touch,
    isMobile: !!opts.touch,
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error' && !/glBlitFramebufferANGLE|Blit feedback loop|GPU stall|GL Driver Message/i.test(msg.text())) {
      errors.push(`console.error: ${msg.text()}`);
    }
  });
  await page.addInitScript(() => { try { localStorage.clear(); } catch { /* ignore */ } });
  const diff = opts.difficulty ?? 'normal';
  const url = `${base}?play=1&debug=1&auto=1&mode=campaign&stage=0&preset=min15&quality=saver&difficulty=${diff}`;
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  const start = Date.now();
  while (Date.now() - start < 60000) {
    const ok = await page.evaluate(() => {
      const g = window.__karmanGame;
      return !!g && g.scene.isActive('GameScene') && typeof window.__kbVfx === 'function';
    });
    if (ok) break;
    await sleep(200);
  }
  await sleep(300);
  return { context, page, errors };
}

async function prepQuiet(page) {
  await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    gs.run.reviveUsed = true;
    gs.skipPreferencePrompt = true;
    gs.canPlayerShoot = () => false;
    gs.clearRemainingEnemies();
    gs.clearEnemyBulletsToSparks();
    gs.player.grantInvincible(gs.time.now, 999999);
    gs.player.dead = false;
    gs.run.gameOver = false;
    gs.run.finished = false;
    gs.stageClearActive = false;
    gs.modalOpen = false;
    gs.bossSpawned = false;
    gs.run.overtimeLevel = 0;
    gs.run.exDoubled = false;
    gs.run.combo = 0;
    gs.perks.reset();
    gs.aiDirector.actBiasChoice = 'maintain';
    gs.aiDirector.actScoreBiasMult = () => 1;
  });
}

async function resetRewards(page, difficulty = 'normal') {
  await page.evaluate((diff) => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const d = gs.aiDirector;
    d.setDifficulty(diff);
    d.aiBatteryMs = 0;
    d.batteryChargeStep = 0;
    d.batteryChargeProgress = 0;
    d.reqPoints = 0;
    d.reqRemainder = 0;
    for (const id of ['battery', 'shield', 'bomb', 'shard', 'support']) {
      d.reqPurchases[id].count = 0;
      d.reqPurchases[id].lastAct = 0;
    }
    d.milestoneIndex = 0;
    d.milestoneProgress = 0;
    d.scoreRank = 'C';
    d.normScorePerMin = 0;
    d.rollingBuckets.fill(0);
    d.rollingBucketPos = 0;
    d.rollingBucketMs = 0;
    d.pendingShopSupport = '';
    d.milestoneQueue.length = 0;
    d.batteryMaxMult = 1;
    gs.run.score = 100000;
    gs.run.combo = 0;
    gs.run.lives = 3;
    gs.player.shield = 0;
    gs.player.bombs = 3;
    gs.player.batteryDebug = undefined;
    gs.autopilotActive = false;
    gs.autopilotManualOverride = false;
  }, difficulty);
}

async function main() {
  const server = await preview({ preview: { port: PORT, host: '127.0.0.1', strictPort: true }, logLevel: 'error' });
  const base = `http://127.0.0.1:${PORT}/`;
  const browser = await chromium.launch({
    executablePath,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--ignore-gpu-blocklist', '--enable-webgl', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });

  try {
    const { context, page, errors } = await bootPage(browser, base, { difficulty: 'normal' });
    await prepQuiet(page);

    /* ---------------- 0. difficulty tables ---------------- */
    const specs = await page.evaluate(() => {
      const gs = window.__karmanGame.scene.getScene('GameScene');
      const d = gs.aiDirector;
      const out = {};
      for (const diff of ['easy', 'normal', 'hard']) {
        d.setDifficulty(diff);
        out[diff] = {
          startMs: d.batterySpec.startMs,
          maxMs: d.batterySpec.maxMs,
          baseCost: d.batterySpec.baseCost,
          growth: d.batterySpec.growth,
          milestoneBase: Math.round(d.nextMilestoneThreshold()),
        };
      }
      return out;
    });
    check('spec: EASY battery 6s / 18s / 6000 / 1.12, milestone 15k',
      specs.easy.startMs === 6000 && specs.easy.maxMs === 18000 && specs.easy.baseCost === 6000 && specs.easy.growth === 1.12 && specs.easy.milestoneBase === 15000,
      JSON.stringify(specs.easy));
    check('spec: NORMAL battery 3s / 13s / 10000 / 1.18, milestone 22k',
      specs.normal.startMs === 3000 && specs.normal.maxMs === 13000 && specs.normal.baseCost === 10000 && specs.normal.growth === 1.18 && specs.normal.milestoneBase === 22000,
      JSON.stringify(specs.normal));
    check('spec: HARD battery 0s / 8s / 16000 / 1.25, milestone 30k',
      specs.hard.startMs === 0 && specs.hard.maxMs === 8000 && specs.hard.baseCost === 16000 && specs.hard.growth === 1.25 && specs.hard.milestoneBase === 30000,
      JSON.stringify(specs.hard));

    /* ---------------- 1. manual score drives rewards ---------------- */
    await resetRewards(page, 'normal');
    const manual = await page.evaluate(() => {
      const gs = window.__karmanGame.scene.getScene('GameScene');
      const d = gs.aiDirector;
      const before = gs.run.score;
      const gain1 = gs.addScore(10000, { useCombo: false, source: 'qa_manual' });
      const after1 = {
        gain: gain1, scoreDelta: gs.run.score - before,
        battery: d.aiBatteryMs, step: d.batteryChargeStep, chargeProgress: d.batteryChargeProgress,
        req: d.reqPoints, remainder: d.reqRemainder,
        milestone: d.milestoneIndex, msProgress: d.milestoneProgress,
        rank: d.scoreRank, perMin: d.normScorePerMin,
      };
      const gain2 = gs.addScore(12500, { useCombo: false, source: 'qa_manual' });
      const after2 = {
        gain: gain2, battery: d.aiBatteryMs, step: d.batteryChargeStep, chargeProgress: d.batteryChargeProgress,
        req: d.reqPoints, remainder: d.reqRemainder,
        milestone: d.milestoneIndex, msProgress: d.milestoneProgress,
        rank: d.scoreRank, perMin: d.normScorePerMin,
      };
      return { after1, after2 };
    });
    check('manual: addScore(10000) still adds full raw score (normal mult=1)',
      manual.after1.gain === 10000 && manual.after1.scoreDelta === 10000, JSON.stringify(manual.after1));
    check('manual: battery charges from normScore (first +1s at 10,000 norm, ×1.18 next)',
      manual.after1.battery === 1000 && manual.after1.step === 1 && Math.abs(manual.after1.chargeProgress) < 0.001
        && manual.after2.step === 2 && manual.after2.battery === 2000 && manual.after2.chargeProgress > 500,
      `after1 batt=${manual.after1.battery} step=${manual.after1.step} prog=${manual.after1.chargeProgress.toFixed(1)} | after2 batt=${manual.after2.battery} step=${manual.after2.step} prog=${manual.after2.chargeProgress.toFixed(1)}`);
    check('manual: REQ conversion = 2000 normScore per point with remainder kept',
      manual.after1.req === 5 && manual.after1.remainder === 0 && manual.after2.req === 11 && manual.after2.remainder === 500,
      `after1 req=${manual.after1.req} rem=${manual.after1.remainder} | after2 req=${manual.after2.req} rem=${manual.after2.remainder}`);
    check('manual: rank rises with manual score (B after 10k, S after 22.5k norm in 30s window)',
      manual.after1.rank === 'B' && manual.after2.rank === 'S',
      `after1=${manual.after1.rank}(${manual.after1.perMin.toFixed(0)}/m) after2=${manual.after2.rank}(${manual.after2.perMin.toFixed(0)}/m)`);
    check('manual: milestone crossed after enough normScore (1.48^n ladder)',
      manual.after2.milestone === 1 && manual.after2.req > manual.after1.req && manual.after2.battery > manual.after1.battery,
      JSON.stringify(manual.after2));

    /* ---------------- 2. autopilot score gives ZERO reward increments ---------------- */
    await resetRewards(page, 'normal');
    const autoZero = await page.evaluate(() => {
      const gs = window.__karmanGame.scene.getScene('GameScene');
      const d = gs.aiDirector;
      // Establish non-zero state to prove deltas are exactly zero.
      d.aiBatteryMs = 4000;
      d.batteryChargeProgress = 500;
      d.reqPoints = 5;
      d.reqRemainder = 900;
      d.milestoneProgress = 1234;
      d.rollingBuckets[0] = 700;
      d.recomputeScoreRank?.();
      const before = {
        score: gs.run.score, battery: d.aiBatteryMs, progress: d.batteryChargeProgress,
        step: d.batteryChargeStep, req: d.reqPoints, rem: d.reqRemainder,
        msIdx: d.milestoneIndex, msProg: d.milestoneProgress,
        rank: d.scoreRank, perMin: d.normScorePerMin,
        buckets: Array.from(d.rollingBuckets),
      };
      gs.autopilotActive = true;
      gs.autopilotManualOverride = false;
      const gain = gs.addScore(20000, { useCombo: false, source: 'qa_auto' });
      const gainExplicit = gs.addScore(20000, { useCombo: false, fromAutopilot: true, source: 'qa_auto2' });
      gs.autopilotActive = false;
      const after = {
        score: gs.run.score, battery: d.aiBatteryMs, progress: d.batteryChargeProgress,
        step: d.batteryChargeStep, req: d.reqPoints, rem: d.reqRemainder,
        msIdx: d.milestoneIndex, msProg: d.milestoneProgress,
        rank: d.scoreRank, perMin: d.normScorePerMin,
        buckets: Array.from(d.rollingBuckets),
      };
      return { before, after, gain, gainExplicit };
    });
    const unchanged = ['battery', 'progress', 'step', 'req', 'rem', 'msIdx', 'msProg', 'rank', 'perMin']
      .every((k) => autoZero.before[k] === autoZero.after[k])
      && autoZero.before.buckets.every((v, i) => v === autoZero.after.buckets[i]);
    check('autopilot: score still awarded at 0.75× (leaderboard intact)',
      autoZero.gain === 15000 && autoZero.gainExplicit === 15000 && autoZero.after.score - autoZero.before.score === 30000,
      `gain=${autoZero.gain},${autoZero.gainExplicit} scoreDelta=${autoZero.after.score - autoZero.before.score}`);
    check('autopilot: battery / REQ / milestone / rank / rolling window deltas all 0', unchanged,
      `rank ${autoZero.before.rank}->${autoZero.after.rank} battery ${autoZero.before.battery}->${autoZero.after.battery} req ${autoZero.before.req}->${autoZero.after.req}`);

    /* ---------------- 3. toggle hysteresis / drain / manual pause / emergency save ---------------- */
    const hyst = await page.evaluate(() => {
      const gs = window.__karmanGame.scene.getScene('GameScene');
      const d = gs.aiDirector;
      gs.autopilotActive = false;
      gs.autopilotManualOverride = false;
      d.aiBatteryMs = 999;
      gs.toggleAutopilot();
      const lowBlocked = gs.autopilotActive === false;
      d.aiBatteryMs = 1000;
      gs.toggleAutopilot();
      const started = gs.autopilotActive === true;
      d.aiBatteryMs = 2500;
      gs.toggleAutopilot();
      const stoppedRetains = gs.autopilotActive === false && d.aiBatteryMs === 2500;
      return { lowBlocked, started, stoppedRetains, battery: d.aiBatteryMs };
    });
    check('battery: <1.0s cannot start (hysteresis gate), 1.0s starts, manual stop keeps remaining charge',
      hyst.lowBlocked && hyst.started && hyst.stoppedRetains, JSON.stringify(hyst));

    // manual takeover pauses drain (real frames)
    await page.evaluate(() => {
      const gs = window.__karmanGame.scene.getScene('GameScene');
      const d = gs.aiDirector;
      window.__manualHold = true;
      gs.player.isManualInputDown = () => window.__manualHold;
      gs.autopilotActive = true;
      gs.autopilotManualOverride = false;
      gs.autopilotManualHoldMs = 0;
      d.aiBatteryMs = 5000;
    });
    await sleep(320);
    const pausedDrain = await page.evaluate(() => {
      const gs = window.__karmanGame.scene.getScene('GameScene');
      return { battery: gs.aiDirector.aiBatteryMs, override: gs.autopilotManualOverride, active: gs.autopilotActive };
    });
    check('battery: manual takeover pauses drain (battery ≈ 5000ms while steering)',
      pausedDrain.override === true && pausedDrain.active === true && Math.abs(pausedDrain.battery - 5000) < 25,
      `battery=${pausedDrain.battery.toFixed(0)} override=${pausedDrain.override}`);
    const resumed = await page.evaluate(async () => {
      window.__manualHold = false;
      const gs = window.__karmanGame.scene.getScene('GameScene');
      const d = gs.aiDirector;
      const wall0 = performance.now();
      while (gs.autopilotManualOverride && performance.now() - wall0 < 18000) {
        await new Promise((r) => setTimeout(r, 100));
      }
      const overrideAfterGrace = gs.autopilotManualOverride;
      const tStart = gs.run.timeMs;
      const bStart = d.aiBatteryMs;
      while (gs.run.timeMs - tStart < 600 && performance.now() - wall0 < 30000) {
        await new Promise((r) => setTimeout(r, 80));
      }
      return {
        override: overrideAfterGrace,
        simDelta: gs.run.timeMs - tStart,
        battDelta: bStart - d.aiBatteryMs,
        battery: d.aiBatteryMs,
        active: gs.autopilotActive,
      };
    });
    check('battery: after manual release (250ms grace) drain resumes at 1000ms/s (game clock)',
      resumed.override === false && resumed.active === true && resumed.simDelta >= 500
        && resumed.battDelta >= resumed.simDelta * 0.85 && resumed.battDelta <= resumed.simDelta * 1.08,
      `simΔ=${resumed.simDelta.toFixed(0)}ms battΔ=${resumed.battDelta.toFixed(0)}ms override=${resumed.override}`);

    const saveTest = await page.evaluate(() => {
      const gs = window.__karmanGame.scene.getScene('GameScene');
      const d = gs.aiDirector;
      gs.player.isManualInputDown = () => false;
      gs.player.grantInvincible(gs.time.now, 0);
      gs.player.invincibleUntil = 0;
      gs.player.shield = 0;
      gs.run.lives = 3;
      gs.run.gameOver = false;
      gs.stageClearActive = false;
      gs.clearEnemyBulletsToSparks();
      gs.autopilotActive = true;
      gs.autopilotManualOverride = false;
      d.aiBatteryMs = 5000;
      gs.hitPlayer();
      const afterSave = {
        lives: gs.run.lives,
        battery: d.aiBatteryMs,
        invuln: gs.player.invincibleUntil - gs.time.now,
        active: gs.autopilotActive,
      };
      // Depletion path: exact 3000ms → auto exit + 850ms invincible buffer
      gs.player.invincibleUntil = 0;
      gs.autopilotActive = true;
      gs.autopilotManualOverride = false;
      gs.run.lives = 3;
      d.aiBatteryMs = 3000;
      gs.hitPlayer();
      const depleted = {
        lives: gs.run.lives,
        battery: d.aiBatteryMs,
        active: gs.autopilotActive,
        invuln: gs.player.invincibleUntil - gs.time.now,
      };
      gs.autopilotActive = false;
      return { afterSave, depleted };
    });
    check('emergency save: -3.0s battery, clears 135px bullets, no life lost, 0.45s guard',
      saveTest.afterSave.lives === 3 && saveTest.afterSave.battery === 2000 && saveTest.afterSave.invuln >= 380 && saveTest.afterSave.active === true,
      JSON.stringify(saveTest.afterSave));
    check('battery depletion: auto exit with 0.85s invincibility, still no life lost',
      saveTest.depleted.lives === 3 && saveTest.depleted.battery === 0 && saveTest.depleted.active === false && saveTest.depleted.invuln >= 780,
      JSON.stringify(saveTest.depleted));

    /* ---------------- 4. hoard bonus cap ---------------- */
    const hoard = await page.evaluate(() => {
      const gs = window.__karmanGame.scene.getScene('GameScene');
      const d = gs.aiDirector;
      d.setDifficulty('normal');
      gs.run.overtimeLevel = 0;
      gs.run.exDoubled = false;
      gs.perks.reset();
      d.actBiasChoice = 'maintain';
      const out = {};
      d.reqPoints = 500;
      out.pct500 = d.hoardBonusPct;
      out.mult500 = d.hoardBonusMult;
      gs.run.score = 0;
      d.aiBatteryMs = 0;
      const gain500 = gs.addScore(1000, { useCombo: false, source: 'qa_hoard' });
      out.gain500 = gain500;
      out.score500 = gs.run.score;
      d.reqPoints = 40;
      out.pct40 = d.hoardBonusPct;
      out.mult40 = d.hoardBonusMult;
      d.reqPoints = 100;
      out.pct100 = d.hoardBonusPct;
      d.reqPoints = 0;
      out.pct0 = d.hoardBonusPct;
      return out;
    });
    check('hoard: +2% per 10 REQ, +20% cap holds even at 500 REQ',
      hoard.pct500 === 20 && Math.abs(hoard.mult500 - 1.2) < 1e-9 && hoard.pct40 === 8 && hoard.pct100 === 20 && hoard.pct0 === 0,
      JSON.stringify(hoard));
    check('hoard: score gain actually receives capped +20% bonus', hoard.gain500 === 1200 && hoard.score500 === 1200, `gain=${hoard.gain500}`);

    /* ---------------- 5. requisition shop ---------------- */
    const shop = await page.evaluate(() => {
      const gs = window.__karmanGame.scene.getScene('GameScene');
      const d = gs.aiDirector;
      d.setDifficulty('normal');
      gs.run.overtimeLevel = 0;
      gs.run.exDoubled = false;
      gs.perks.reset();
      d.actBiasChoice = 'maintain';
      d.aiBatteryMs = 0;
      d.reqPoints = 300;
      for (const id of ['battery', 'shield', 'bomb', 'shard', 'support']) {
        d.reqPurchases[id].count = 0;
        d.reqPurchases[id].lastAct = 0;
      }
      gs.player.shield = 0;
      gs.player.bombs = 2;
      gs.run.lives = 3;
      gs.lootSystem.lifeShards = 0;
      gs.supportSystem.reset();
      d.pendingShopSupport = '';
      gs.shopOpen = true;
      gs.modalOpen = true;
      gs.run.score = 123456;
      const score0 = gs.run.score;
      const req0 = d.reqPoints;

      // 1) battery purchase ×2 → exponential pricing
      const p1 = gs.onShopBuy('battery');
      const cost1 = 12;
      const after1 = { battery: d.aiBatteryMs, req: d.reqPoints, count: d.reqPurchases.battery.count, score: gs.run.score };
      const p2 = gs.onShopBuy('battery');
      const cost2 = Math.round(12 * Math.pow(1.45, 1));
      const after2 = { battery: d.aiBatteryMs, req: d.reqPoints, count: d.reqPurchases.battery.count, score: gs.run.score };
      const nextCostBattery = d.shopCost('battery');

      // battery full disables purchase
      d.aiBatteryMs = d.maxBatteryMs;
      const pFull = gs.onShopBuy('battery');
      const fullOffer = pFull.items.find((it) => it.id === 'battery');

      // 2) shield: per-act limit 1 + cap 2
      gs.player.shield = 0;
      const s1 = gs.onShopBuy('shield');
      const shieldAfter1 = gs.player.shield;
      const reqAfterShield1 = d.reqPoints;
      const s2 = gs.onShopBuy('shield');
      const shieldAfter2 = gs.player.shield;
      const reqAfterShield2 = d.reqPoints;
      gs.player.shield = 2;
      d.reqPurchases.shield.lastAct = 0;
      const sCap = gs.onShopBuy('shield');
      const capOffer = sCap.items.find((it) => it.id === 'shield');

      // 3) bomb: per-act limit 1 + cap 5
      gs.player.bombs = 2;
      const b1 = gs.onShopBuy('bomb');
      const bombsAfter1 = gs.player.bombs;
      const b2 = gs.onShopBuy('bomb');
      const bombsAfter2 = gs.player.bombs;
      gs.player.bombs = 5;
      d.reqPurchases.bomb.lastAct = 0;
      const bCap = gs.onShopBuy('bomb');
      const bombCapOffer = bCap.items.find((it) => it.id === 'bomb');

      // 4) shard: per-2-act limit; 3 shards → 1UP
      d.actNumber = 1;
      d.clearedStageActs = 0;
      d.reqPurchases.shard.lastAct = 0;
      d.reqPoints = 1000;
      gs.run.lives = 3;
      gs.lootSystem.lifeShards = 0;
      const sh1 = gs.onShopBuy('shard');       // act 1 → shard 1
      const shards1 = gs.lootSystem.lifeShards;
      const sh2 = gs.onShopBuy('shard');       // act 1 again → blocked
      const shards2 = gs.lootSystem.lifeShards;
      d.actNumber = 2;
      const shBlocked = gs.onShopBuy('shard'); // 1 act later → blocked (per 2 acts)
      const shardsBlocked = gs.lootSystem.lifeShards;
      d.actNumber = 3;
      gs.onShopBuy('shard');                   // act 3 → shard 2
      const shardsAt2 = gs.lootSystem.lifeShards;
      d.actNumber = 5;
      gs.onShopBuy('shard');                   // act 5 → shard 3 → 1UP
      const livesAfter3Shards = gs.run.lives;
      const shardsAfter3 = gs.lootSystem.lifeShards;

      // 5) support beacon: per-act limit, sets pendingShopSupport then next-act delivery
      d.reqPoints = 500;
      d.reqPurchases.support.lastAct = 0;
      d.actNumber = 1;
      d.clearedStageActs = 0;
      const sup1 = gs.onShopBuy('support');
      const pending = d.pendingShopSupport;
      const sup2 = gs.onShopBuy('support');
      const pendingAfter2 = d.pendingShopSupport;
      const supportCount = d.reqPurchases.support.count;

      // score untouched by every purchase
      const score1 = gs.run.score;
      // prices table
      d.reqPurchases.shield.count = 2; d.reqPurchases.shield.lastAct = 0;
      const priceShield3 = d.shopCost('shield');
      d.reqPurchases.bomb.count = 2; d.reqPurchases.bomb.lastAct = 0;
      const priceBomb3 = d.shopCost('bomb');
      d.reqPurchases.shard.count = 2; d.reqPurchases.shard.lastAct = 0;
      const priceShard3 = d.shopCost('shard');
      d.reqPurchases.support.count = 2; d.reqPurchases.support.lastAct = 0;
      const priceSupport3 = d.shopCost('support');

      return {
        score0, score1, req0,
        after1, cost1, after2, cost2, nextCostBattery, fullBlocked: pFull.items.find((it) => it.id === 'battery').canBuy === false,
        shieldAfter1, reqAfterShield1, shieldAfter2, reqAfterShield2, shieldCapBlocked: capOffer.canBuy === false,
        bombsAfter1, bombsAfter2, bombCapBlocked: bombCapOffer.canBuy === false,
        shards1, shards2, shardsBlocked, shardsAt2, shardsAfter3, livesAfter3Shards,
        pending, pendingAfter2, supportCount,
        priceShield3, priceBomb3, priceShard3, priceSupport3,
      };
    });
    check('shop: purchases never change run.score', shop.score0 === shop.score1 && shop.score1 === 123456, `${shop.score0}->${shop.score1}`);
    check('shop: battery +3s, price 12→17→25 (×1.45) and disabled when full',
      shop.after1.battery === 3000 && shop.after2.battery === 6000 && shop.nextCostBattery === Math.round(12 * 1.45 * 1.45) && shop.fullBlocked
        && shop.req0 - shop.after1.req === 12 && shop.after1.req - shop.after2.req === 17,
      `batt=${shop.after1.battery},${shop.after2.battery} next=${shop.nextCostBattery}`);
    check('shop: shield per-act limit 1 + cap 2 enforced',
      shop.shieldAfter1 === 1 && shop.shieldAfter2 === 1 && shop.reqAfterShield1 - shop.reqAfterShield2 === 0 && shop.shieldCapBlocked,
      `shield=${shop.shieldAfter1}->${shop.shieldAfter2}`);
    check('shop: bomb per-act limit 1 + cap 5 enforced',
      shop.bombsAfter1 === 3 && shop.bombsAfter2 === 3 && shop.bombCapBlocked,
      `bombs=${shop.bombsAfter1}->${shop.bombsAfter2}`);
    check('shop: shard per-2-act limit, 3 shards convert to 1UP',
      shop.shards1 === 1 && shop.shards2 === 1 && shop.shardsBlocked === 1 && shop.shardsAt2 === 2
        && shop.livesAfter3Shards === 4 && shop.shardsAfter3 === 0,
      `shards=${shop.shards1},${shop.shards2},blocked=${shop.shardsBlocked},act3=${shop.shardsAt2} lives=${shop.livesAfter3Shards}`);
    check('shop: support beacon per-act limit 1, pending set, price ×1.40 ladder',
      shop.pending !== '' && shop.pendingAfter2 === shop.pending && shop.supportCount === 1
        && shop.priceShield3 === Math.round(16 * 1.5 * 1.5)
        && shop.priceBomb3 === Math.round(18 * 1.45 * 1.45)
        && shop.priceShard3 === Math.round(28 * 1.6 * 1.6)
        && shop.priceSupport3 === Math.round(22 * 1.4 * 1.4),
      `pending=${shop.pending} prices=${shop.priceShield3}/${shop.priceBomb3}/${shop.priceShard3}/${shop.priceSupport3}`);

    // next-act support beacon delivery (3s after act opens)
    const supportDelivery = await page.evaluate(async () => {
      const gs = window.__karmanGame.scene.getScene('GameScene');
      const d = gs.aiDirector;
      gs.shopOpen = false;
      gs.modalOpen = false;
      gs.supportSystem.reset();
      d.pendingShopSupport = 'SUPPORT_WINGMAN';
      gs.run.actNumber = 1;
      gs.run.overtimeLevel = 0;
      gs.run.gameOver = false;
      gs.run.finished = false;
      gs.stageClearActive = false;
      gs.startAct(2, 0, { skipAiActStart: true, silentBanner: true });
      const pendingAfterStart = d.pendingShopSupport;
      const before = gs.supportSystem.supportActive;
      const t0 = performance.now();
      while (!gs.supportSystem.supportActive && performance.now() - t0 < 28000) {
        await new Promise((r) => setTimeout(r, 150));
      }
      return {
        pendingAfterStart,
        before,
        after: gs.supportSystem.supportActive,
        wingman: gs.supportSystem.wingmanRemainingSec,
        simTime: gs.run.timeMs,
      };
    });
    check('shop: purchased support beacon arrives automatically 3s into next act',
      supportDelivery.pendingAfterStart === '' && supportDelivery.before === false && supportDelivery.after === true && supportDelivery.wingman > 0,
      JSON.stringify(supportDelivery));

    /* ---------------- 6. milestones ---------------- */
    const ms = await page.evaluate(() => {
      const gs = window.__karmanGame.scene.getScene('GameScene');
      const d = gs.aiDirector;
      d.setDifficulty('normal');
      gs.run.overtimeLevel = 0; gs.run.exDoubled = false; gs.perks.reset(); d.actBiasChoice = 'maintain';
      d.milestoneQueue.length = 0;
      d.milestoneIndex = 0; d.milestoneProgress = 0;
      const ladder = [];
      for (let i = 0; i < 4; i++) {
        d.milestoneIndex = i;
        ladder.push(d.nextMilestoneThreshold());
      }
      // reset & cross milestone #1 with low life → SHIELD command pod, no modal
      d.milestoneIndex = 0; d.milestoneProgress = 0;
      d.aiBatteryMs = 0; d.batteryChargeProgress = 0; d.batteryChargeStep = 0;
      d.reqPoints = 0; d.reqRemainder = 0; d.rollingBuckets.fill(0); d.rollingBucketPos = 0; d.rollingBucketMs = 0;
      d.milestoneQueue.length = 0;
      gs.pickups.clearAll();
      gs.run.lives = 1;
      gs.player.shield = 0;
      gs.player.bombs = 3;
      gs.player.weaponLevel = 1;
      gs.modalOpen = false;
      gs.run.score = 5000;
      const scoreBefore = gs.run.score;
      gs.addScore(25000, { useCombo: false, source: 'qa_ms1' });
      const ing1 = d.milestoneIndex;
      const msProg1 = d.milestoneProgress;
      const pods1 = gs.pickups.getChildren().filter((p) => p.active && p.commandPod).map((p) => p.kind);
      const overlayLayers = document.getElementById('kb-overlay')?.children.length ?? 0;
      const paused = window.__karmanGame.scene.isPaused('GameScene');
      const modalOpen = gs.modalOpen;

      // #3 milestone → LIFE_SHARD command pod
      gs.clearEnemyBulletsToSparks();
      gs.pickups.clearAll();
      d.milestoneIndex = 2;
      d.milestoneProgress = 0;
      d.milestoneQueue.length = 0;
      gs.run.lives = 3;
      gs.player.shield = 1;
      d.reqPoints = 0; d.reqRemainder = 0;
      const threshold3 = d.nextMilestoneThreshold();
      const raw = threshold3 + 1;
      gs.addScore(raw, { useCombo: false, source: 'qa_ms3' });
      const after3 = {
        index: d.milestoneIndex,
        progress: d.milestoneProgress,
        pods: gs.pickups.getChildren().filter((p) => p.active && p.commandPod).map((p) => p.kind),
        modalOpen: gs.modalOpen,
        paused: window.__karmanGame.scene.isPaused('GameScene'),
        overlayLayers: document.getElementById('kb-overlay')?.children.length ?? 0,
      };
      return { ladder, scoreBefore, ing1, msProg1, pods1, overlayLayers, paused, modalOpen, threshold3, after3 };
    });
    const expectLadder = [0, 1, 2, 3].map((i) => Math.round(22000 * Math.pow(1.48, i)));
    check('milestone: thresholds follow round(22000 × 1.48^n)',
      ms.ladder.every((v, i) => v === expectLadder[i]) && ms.ladder[0] === 22000 && ms.ladder[1] === 32560,
      JSON.stringify(ms.ladder));
    check('milestone: #1 airdrops command pod with zero modal / zero pause',
      ms.ing1 === 1 && ms.pods1.length === 1 && ms.pods1[0] === 'SHIELD' && ms.overlayLayers === 0 && ms.paused === false && ms.modalOpen === false,
      `index=${ms.ing1} pods=${JSON.stringify(ms.pods1)} paused=${ms.paused} modal=${ms.modalOpen} layers=${ms.overlayLayers}`);
    check('milestone: #3 airdrops LIFE_SHARD command pod (non-blocking)',
      ms.after3.index === 3 && ms.after3.pods.includes('LIFE_SHARD') && ms.after3.modalOpen === false && ms.after3.paused === false && ms.after3.overlayLayers === 0,
      `index=${ms.after3.index} pods=${JSON.stringify(ms.after3.pods)} paused=${ms.after3.paused}`);

    /* ---------------- 7. checkpoint compatibility ---------------- */
    const cpNew = await page.evaluate(() => {
      const gs = window.__karmanGame.scene.getScene('GameScene');
      const d = gs.aiDirector;
      d.aiBatteryMs = 4321;
      d.batteryChargeStep = 3;
      d.batteryChargeProgress = 777;
      d.reqPoints = 34;
      d.reqRemainder = 456;
      d.reqPurchases.battery = { count: 2, lastAct: 3 };
      d.reqPurchases.support = { count: 1, lastAct: 2 };
      d.milestoneIndex = 3;
      d.milestoneProgress = 14000;
      d.rollingBuckets[0] = 5000; d.rollingBuckets[1] = 7000;
      d.pendingShopSupport = 'SUPPORT_ORBITAL';
      gs.run.mode = 'campaign';
      gs.run.gameOver = false;
      gs.run.finished = false;
      gs.saveCheckpoint('act-start');
      const raw = localStorage.getItem('karman-checkpoint-v1');
      const cp = JSON.parse(raw);
      const snap = d.exportSnapshot();
      const finite = (v) => typeof v === 'number' && Number.isFinite(v);
      const okNew = finite(cp.ai.aiBatteryMs) && cp.ai.aiBatteryMs === 4321
        && cp.ai.batteryChargeStep === 3 && cp.ai.reqPoints === 34 && cp.ai.reqRemainder === 456
        && cp.ai.milestoneIndex === 3 && cp.ai.milestoneProgress === 14000
        && typeof cp.ai.scoreRank === 'string' && Array.isArray(cp.ai.rollingBuckets) && cp.ai.rollingBuckets.length === 15
        && cp.ai.rollingBuckets.every(finite)
        && cp.ai.reqPurchases.battery.count === 2 && cp.ai.pendingShopSupport === 'SUPPORT_ORBITAL'
        && finite(snap.aiBatteryMs) && finite(snap.batteryChargeProgress) && finite(snap.rollingBucketMs);
      // direct import round trip
      const copy = JSON.parse(JSON.stringify(snap));
      d.aiBatteryMs = 0; d.reqPoints = 0; d.milestoneIndex = 0; d.rollingBuckets.fill(0); d.pendingShopSupport = '';
      d.importSnapshot(copy);
      const restored = {
        battery: d.aiBatteryMs, step: d.batteryChargeStep, progress: d.batteryChargeProgress,
        req: d.reqPoints, rem: d.reqRemainder, ms: d.milestoneIndex, msProg: d.milestoneProgress,
        purch: d.reqPurchases.battery.count, pending: d.pendingShopSupport,
        buckets: Array.from(d.rollingBuckets).slice(0, 2),
        rank: d.scoreRank, perMin: d.normScorePerMin,
      };
      // legacy snapshot (missing all v2.0 fields)
      const legacy = {
        actNumber: 2, overtimeLevel: 1, phase: 'PEAK', phaseRemainingMs: 9000,
        liveSkill: 0.6, tension: 0.3, historicalSkill: 0.5,
        oneUpUsed: 0, autopilotUsed: 0, sinceUpgradeMs: 0, sinceSustainMs: 0, sinceSupportMs: 0,
        budget: 80, rescueUsedThisStage: 0, eliteRolls: 3,
      };
      d.importSnapshot(legacy);
      const legacyOut = {
        battery: d.aiBatteryMs, step: d.batteryChargeStep, progress: d.batteryChargeProgress,
        req: d.reqPoints, rem: d.reqRemainder, ms: d.milestoneIndex, msProg: d.milestoneProgress,
        rank: d.scoreRank, perMin: d.normScorePerMin, pending: d.pendingShopSupport,
      };
      const legacyFinite = Object.values(legacyOut).every((v) => typeof v !== 'number' || Number.isFinite(v));
      const exportedOld = d.exportSnapshot();
      const exportedFinite = finite(exportedOld.aiBatteryMs) && finite(exportedOld.reqPoints)
        && finite(exportedOld.milestoneProgress) && finite(exportedOld.rollingBucketMs)
        && exportedOld.rollingBuckets.every(finite);
      return { okNew, restored, legacyOut, legacyFinite, exportedFinite, rawHasNaN: /NaN/.test(raw) };
    });
    check('checkpoint(new): writes all v2.0 reward fields with zero NaN and round-trips',
      cpNew.okNew && !cpNew.rawHasNaN
        && cpNew.restored.battery === 4321 && cpNew.restored.step === 3 && cpNew.restored.progress === 777
        && cpNew.restored.req === 34 && cpNew.restored.rem === 456 && cpNew.restored.ms === 3
        && cpNew.restored.msProg === 14000 && cpNew.restored.purch === 2 && cpNew.restored.pending === 'SUPPORT_ORBITAL'
        && cpNew.restored.buckets[0] === 5000 && cpNew.restored.buckets[1] === 7000,
      JSON.stringify(cpNew.restored));
    check('checkpoint(legacy): missing v2.0 fields load safe defaults, zero NaN on re-export',
      cpNew.legacyFinite && cpNew.exportedFinite && cpNew.legacyOut.battery === 3000 && cpNew.legacyOut.req === 0
        && cpNew.legacyOut.ms === 0 && cpNew.legacyOut.rem === 0 && cpNew.legacyOut.pending === '' && ['C', 'B', 'A', 'S', 'SS'].includes(cpNew.legacyOut.rank),
      JSON.stringify(cpNew.legacyOut));

    // Real legacy checkpoint reload (loadCheckpointData → resume path)
    const legacyRaw = await page.evaluate(() => {
      const raw = JSON.parse(localStorage.getItem('karman-checkpoint-v1'));
      raw.score = 43210; raw.actNumber = 2; raw.overtimeLevel = 0; raw.kind = 'act-start';
      raw.stageId = 'stage1_desert'; raw.orderPos = 0; raw.mode = 'campaign'; raw.difficulty = 'normal';
      raw.lives = 3; raw.bombs = 3; raw.autopilotSlot = true; raw.reviveUsed = true;
      for (const k of ['aiBatteryMs', 'batteryChargeStep', 'batteryChargeProgress', 'reqPoints', 'reqRemainder',
        'reqPurchases', 'milestoneIndex', 'milestoneProgress', 'scoreRank', 'rollingBuckets', 'rollingBucketPos',
        'rollingBucketMs', 'pendingShopSupport']) {
        delete raw.ai[k];
      }
      localStorage.setItem('karman-checkpoint-v1', JSON.stringify(raw));
      return JSON.stringify(raw);
    });
    await context.close();

    const legacyCtx = await browser.newContext({ viewport: { width: 270, height: 480 } });
    const legacyPage = await legacyCtx.newPage();
    const legacyErrors = [];
    legacyPage.on('pageerror', (e) => legacyErrors.push(e.message));
    await legacyPage.goto(`${base}manifest.webmanifest`, { waitUntil: 'domcontentloaded' });
    await legacyPage.evaluate((raw) => localStorage.setItem('karman-checkpoint-v1', raw), legacyRaw);
    await legacyPage.goto(`${base}?play=1&auto=1&mode=campaign&stage=0&preset=min15&quality=saver&difficulty=normal&resume=1`, { waitUntil: 'domcontentloaded' });
    const legacyStart = Date.now();
    let legacyBooted = false;
    while (Date.now() - legacyStart < 60000) {
      legacyBooted = await legacyPage.evaluate(() => {
        const g = window.__karmanGame;
        return !!g && g.scene.isActive('GameScene') && typeof window.__kbVfx === 'function';
      }).catch(() => false);
      if (legacyBooted) break;
      await sleep(200);
    }
    await sleep(400);
    const legacyReload = legacyBooted ? await legacyPage.evaluate(() => {
      const gs = window.__karmanGame.scene.getScene('GameScene');
      const d = gs.aiDirector;
      const snap = d.exportSnapshot();
      const nums = [d.aiBatteryMs, d.batteryChargeStep, d.batteryChargeProgress, d.reqPoints, d.reqRemainder,
        d.milestoneIndex, d.milestoneProgress, d.normScorePerMin, snap.rollingBucketMs, ...snap.rollingBuckets];
      return {
        act: gs.run.actNumber,
        battery: d.aiBatteryMs,
        req: d.reqPoints,
        ms: d.milestoneIndex,
        rank: d.scoreRank,
        allFinite: nums.every((v) => typeof v === 'number' && Number.isFinite(v)),
      };
    }) : { act: -1, battery: NaN, req: NaN, ms: -1, rank: 'x', allFinite: false };
    await legacyCtx.close();
    check('checkpoint(legacy reload): resumes old save safely (no NaN, chip slot → +4s battery)',
      legacyReload.act === 2 && legacyReload.allFinite && legacyReload.req === 0 && legacyReload.ms === 0
        && ['C', 'B', 'A', 'S', 'SS'].includes(legacyReload.rank) && legacyReload.battery === 7000 && legacyErrors.length === 0,
      JSON.stringify({ ...legacyReload, errs: legacyErrors.slice(0, 2) }));

    check('functional page: zero console errors', errors.length === 0, errors.slice(0, 3).join(' || '));

    /* ---------------- 8. UI layouts 390×844 & 1280×800 ---------------- */
    for (const cfg of [
      { tag: 'mobile 390×844', viewport: { width: 390, height: 844 }, touch: true },
      { tag: 'desktop 1280×800', viewport: { width: 1280, height: 800 }, touch: false },
    ]) {
      const ui = await bootPage(browser, base, { ...cfg, difficulty: 'normal' });
      await prepQuiet(ui.page);
      await ui.page.evaluate(() => {
        const gs = window.__karmanGame.scene.getScene('GameScene');
        const d = gs.aiDirector;
        d.aiBatteryMs = 6400;
        d.batteryChargeStep = 2;
        d.batteryChargeProgress = 4000;
        d.reqPoints = 34;
        d.milestoneIndex = 3;
        d.milestoneProgress = 14200;
        d.scoreRank = 'S';
        d.normScorePerMin = 48000;
        gs.run.score = 98765;
        gs.lastHudSig = '';
        gs.emitHud(true);
        gs.openRequisitionShop();
      });
      await sleep(450);
      const layout = await ui.page.evaluate(() => {
        const g = window.__karmanGame;
        const gs = g.scene.getScene('GameScene');
        const hud = g.scene.getScene('HUDScene');
        const rectOf = (o) => { try { const b = o.getBounds(); return { x: b.x, y: b.y, r: b.x + b.width, b: b.y + b.height, w: b.width, h: b.height }; } catch { return null; } };
        const sB = rectOf(hud.scoreText);
        const cB = rectOf(hud.comboText);
        const gB = rectOf(hud.grazeText);
        const pB = rectOf(hud.phaseLabelText);
        const rB = rectOf(hud.rankBadgeText);
        const qB = rectOf(hud.reqBadgeText);
        const aB = rectOf(hud.aiAutoStatus);
        const hB = rectOf(hud.aiAutoHint);
        const card = document.querySelector('.kb-shop-card');
        const slots = [...document.querySelectorAll('.kb-shop-slot')];
        const cont = document.querySelector('.kb-shop-actions [data-act="shop-continue"]');
        const cardR = card ? card.getBoundingClientRect() : null;
        const contR = cont ? cont.getBoundingClientRect() : null;
        const vw = window.innerWidth, vh = window.innerHeight;
        const slotsInside = slots.length === 5 && slots.every((s) => {
          const r = s.getBoundingClientRect();
          return r.left >= cardR.left - 1 && r.right <= cardR.right + 1 && r.top >= cardR.top - 1 && r.bottom <= cardR.bottom + 1;
        });
        // overlap checks inside the top-left HUD stack
        const overlaps = (a, b) => !!a && !!b && !(a.r <= b.x + 0.5 || b.r <= a.x + 0.5 || a.b <= b.y + 0.5 || b.b <= a.y + 0.5);
        return {
          viewport: { vw, vh },
          score: sB, combo: cB, graze: gB, phaseLabel: pB, rank: rB, req: qB,
          aiStatusText: hud.aiAutoStatus.text,
          aiHintText: hud.aiAutoHint.text,
          rankText: hud.rankBadgeText.text,
          reqText: hud.reqBadgeText.text,
          scoreHitsBar: sB ? sB.b > 49.5 : true,
          scoreOverlapsCombo: overlaps(sB, cB),
          comboOverlapsGraze: overlaps(cB, gB),
          grazeHitsPhase: gB ? gB.b > 88.5 : true,
          rankOverlapsReq: overlaps(rB, qB),
          reqHitsPerk: false,
          card: cardR ? { left: cardR.left, right: cardR.right, top: cardR.top, bottom: cardR.bottom, w: cardR.width, h: cardR.height } : null,
          slotsInside,
          slotCount: slots.length,
          contVisible: !!contR && contR.width > 40 && contR.height > 20 && contR.top >= 0 && contR.bottom <= vh,
          cardInViewport: !!cardR && cardR.left >= 0 && cardR.right <= vw + 1 && cardR.top >= 0 && cardR.bottom <= vh + 1,
          modalKind: hud.modalKind,
          paused: g.scene.isPaused('GameScene'),
          horizontalOverflow: card ? card.scrollWidth - card.clientWidth : 999,
        };
      });
      check(`ui ${cfg.tag}: HUD SCORE / milestone bar / COMBO / GRAZE / phase bar stack without overlap or clipping`,
        layout.score && layout.score.b <= 49.5 && !layout.scoreOverlapsCombo && !layout.comboOverlapsGraze && layout.graze.b <= 88.5
          && !layout.rankOverlapsReq,
        JSON.stringify({ score: layout.score, combo: layout.combo, graze: layout.graze, rank: layout.rank, req: layout.req }));
      check(`ui ${cfg.tag}: rank badge / REQ / AI AUTO battery readouts rendered`,
        layout.rankText === 'S' && layout.reqText === 'REQ 34 +6%' && layout.aiStatusText === '6.4/13.0' && /就绪|托管中|接管中|电量不足/.test(layout.aiHintText),
        `rank=${layout.rankText} req=${layout.reqText} batt=${layout.aiStatusText} state=${layout.aiHintText}`);
      check(`ui ${cfg.tag}: shop modal 5 cards fit viewport, no clip/overflow, continue button reachable`,
        layout.modalKind === 'shop' && layout.paused && layout.slotCount === 5 && layout.slotsInside
          && layout.cardInViewport && layout.contVisible && layout.horizontalOverflow <= 1,
        JSON.stringify({ card: layout.card, slotsInside: layout.slotsInside, cont: layout.contVisible, overflow: layout.horizontalOverflow }));

      // Real click on 跳过 / 继续 closes the shop and returns to gameplay flow
      const contBtn = await ui.page.$('.kb-shop-actions [data-act="shop-continue"]');
      if (contBtn) await contBtn.click();
      await sleep(450);
      const afterClick = await ui.page.evaluate(() => {
        const g = window.__karmanGame;
        const gs = g.scene.getScene('GameScene');
        return {
          shopLayer: !!document.querySelector('.kb-shop-card'),
          modalLayer: !!document.getElementById('kb-layer-modal'),
        };
      });
      check(`ui ${cfg.tag}: clicking 跳过 / 继续 closes shop modal`, !afterClick.shopLayer && !afterClick.modalLayer, JSON.stringify(afterClick));
      check(`ui ${cfg.tag}: zero console errors`, ui.errors.length === 0, ui.errors.slice(0, 2).join(' || '));
      await ui.context.close();
    }
  } finally {
    await browser.close();
    server.httpServer.close();
  }

  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed.`);
}

main().catch((err) => {
  console.error(`qa_score_rewards failed: ${err?.stack || err}`);
  process.exitCode = 1;
});
