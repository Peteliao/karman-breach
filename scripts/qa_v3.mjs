import { chromium } from 'playwright-core';
import { preview } from 'vite';
import fs from 'node:fs';

/**
 * AI Director V3 closed-loop QA:
 *  A. 低配开局 (Lv.1 / 0 cards): real live-fire TTK stays in the sane band,
 *     enemyHpMult only rises modestly, off-screen armour blocks fire overflow.
 *  B. 入屏保护: y<28 units are damage-immune, bullets don't consume pierce,
 *     homing / chain-arc / orbital can never lock enemies above y=32.
 *  C. 神装满配 (Lv.6 + MK-III + cards + wingmen/copilot): playerPower ≈ 8~20,
 *     PI controller pushes enemyHpMult far beyond the old 1.80× ceiling,
 *     liveSkill rises despite grazeRate ≈ 0 (stomp scoring).
 *  D. 空屏快进: < 2 enemies for > 1.0s fast-forwards the next wave (no boss skip).
 *  E. 掉落/预算: OVERDRIVE weight NOT doubled while dominating (0.35×),
 *     noteKill budget intake capped per second, RELAX shower gated by real pressure.
 *  F. 公平底线: enemy bullet soft cap 48/96/140 enforced; t3Active cap dynamic.
 *  G. F9 debug card shows the V3 closed-loop lines.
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

const results = [];
const check = (name, cond, detail = '') => {
  results.push({ name, pass: !!cond, detail });
  console.log(`${cond ? 'PASS' : 'FAIL'} | ${name}${detail ? ` | ${detail}` : ''}`);
  if (!cond) process.exitCode = 1;
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const server = await preview({ preview: { port: 4175, host: '127.0.0.1', strictPort: true }, logLevel: 'error' });
  const url = 'http://127.0.0.1:4175/';
  const browser = await chromium.launch({
    executablePath,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });

  const waitFor = async (page, fn, timeout = 15000, interval = 120, arg) => {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      if (await page.evaluate(fn, arg)) return true;
      await sleep(interval);
    }
    return false;
  };
  const waitScene = async (page, key, timeout = 25000) => {
    const ok = await waitFor(page, (k) => {
      const g = window.__karmanGame;
      return !!g && g.scene.isActive(k);
    }, timeout, 120, key);
    if (!ok) throw new Error(`scene ${key} not active`);
  };
  const errors = [];
  const watchErrors = (page, tag) => {
    page.on('pageerror', (e) => errors.push(`${tag} pageerror: ${e.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`${tag} console.error: ${msg.text()}`);
    });
  };

  /* ================================================================ */
  /*  Page A — 低配开局 (Lv.1 / 0 cards)                                */
  /* ================================================================ */
  const pageA = await browser.newPage({ viewport: { width: 600, height: 1000 } });
  watchErrors(pageA, 'A');
  await pageA.addInitScript(() => {
    try {
      localStorage.removeItem('karman-ai-director-v1');
      localStorage.removeItem('karman-checkpoint-v1');
    } catch { /* ignore */ }
  });
  await pageA.goto(`${url}?debug=1&auto=1&mode=campaign&stage=0&preset=min15`, { waitUntil: 'load' });
  await waitScene(pageA, 'GameScene');
  await waitScene(pageA, 'HUDScene');
  await sleep(900);

  // Keep the unattended player alive; keep auto-fire ON so the TTK loop runs real bullets.
  await pageA.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    gs.run.lives = 5;
    gs.player.grantInvincible(gs.time.now, 999999);
    window.__ttkSamples = [];
    const ai = gs.aiDirector;
    const origTtl = ai.noteEnemyTtl.bind(ai);
    ai.noteEnemyTtl = (ttl, heavy) => { window.__ttkSamples.push(ttl); origTtl(ttl, heavy); };
    // Feed a steady stream of top-edge scouts straight into the player's firing lane.
    window.__spawner = setInterval(() => {
      const gs2 = window.__karmanGame.scene.getScene('GameScene');
      if (gs2.run.gameOver || gs2.stageClearActive || gs2.isBossEncounterActive()) return;
      if (gs2.activeEnemyCount() >= 6) return;
      gs2.spawnEnemy('scout', gs2.player.x, -40, {});
    }, 420);
  });

  // ~7 director sample windows (14s) for the PI loop to converge on real TTK.
  await sleep(14200);
  const lowSpec = await pageA.evaluate(() => {
    clearInterval(window.__spawner);
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const ai = gs.aiDirector;
    const d = ai.getDebugState();
    return {
      kills: ai.telemetry.enemyTtlCount,
      avgTtlLast: d.avgTtlMs,
      targetTtl: d.targetTtlMs,
      hpMult: ai.modifiers.enemyHpMult,
      hpClamp: ai.spec.hpClamp,
      liveSkill: d.liveSkill,
      power: d.playerPower,
      offBlocked: ai.telemetry.offscreenBlockedHits,
      ttlMin: window.__ttkSamples.length ? Math.min(...window.__ttkSamples) : -1,
      bulletCap: gs.enemyBulletCap(),
    };
  });
  check(
    '低配开局：实测普通小怪 TTK 保持合理区间（≈0.3~2.2s，绝不瞬秒也不刮痧）',
    lowSpec.kills >= 6 && lowSpec.avgTtlLast >= 300 && lowSpec.avgTtlLast <= 2200,
    JSON.stringify({ kills: lowSpec.kills, avgTtlLastMs: Math.round(lowSpec.avgTtlLast), hpMult: lowSpec.hpMult.toFixed(2) }),
  );
  check(
    '低配开局：enemyHpMult 温和抬升且被 EASY/NORMAL 下限保护（不变肉刮痧）',
    lowSpec.hpMult >= lowSpec.hpClamp[0] && lowSpec.hpMult <= 4.5,
    `hpMult=${lowSpec.hpMult.toFixed(2)} clamp=[${lowSpec.hpClamp}]`,
  );
  check(
    '低配开局：入屏装甲确实挡下屏外火力（offscreenBlockedHits > 0，无屏外秒杀）',
    lowSpec.offBlocked > 0 && lowSpec.ttlMin > 40,
    `blocked=${lowSpec.offBlocked} minTtlMs=${Math.round(lowSpec.ttlMin)}`,
  );
  check('全局敌弹软上限保持 48/96/140（normal=96）', lowSpec.bulletCap === 96, `cap=${lowSpec.bulletCap}`);

  // ---- 动态战术反制: camp center-bottom with red Lv.1 → FLANK_RAID ----
  // Pre-fill the observation window deterministically (the real sampler runs on
  // a 2s timer — racing it makes the ratios flaky).
  await pageA.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const ai = gs.aiDirector;
    gs.player.x = 270;
    gs.player.y = Math.max(gs.player.y, 800);
    ai.zoneMs.fill(0);
    ai.zoneMs[1] = 1600; // center
    ai.zoneMs[0] = 200;
    ai.zoneMs[2] = 200;
    ai.bottomCampMs = 1800; // deep bottom camping
    ai.zoneWindowMs = 2000;
    ai.tacticNextAt = 0;
  });
  await sleep(3200);
  const tacticCamp = await pageA.evaluate(() => window.__karmanGame.scene.getScene('GameScene').aiDirector.counterTactic);
  check('识别中路底部蹲守 → 切入 FLANK_RAID（侧翼反蹲）', tacticCamp === 'FLANK_RAID', `tactic=${tacticCamp}`);

  // ---- 蓝激光直线扫 → AGILE_SWEEP（复位站位 + 确定性观察窗）----
  await pageA.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const ai = gs.aiDirector;
    gs.player.weaponType = 'blue';
    gs.player.y = 430; // leave the bottom-camp band so only the laser read remains
    ai.zoneMs.fill(0);
    ai.zoneMs[1] = 2000; // cruising mid-screen, NOT camping
    ai.bottomCampMs = 0;
    ai.zoneWindowMs = 2000;
    ai.tacticNextAt = 0;
  });
  await sleep(3200);
  const tacticLaser = await pageA.evaluate(() => window.__karmanGame.scene.getScene('GameScene').aiDirector.counterTactic);
  check('识别直线激光割草 → 切入 AGILE_SWEEP（敏捷散开）', tacticLaser === 'AGILE_SWEEP', `tactic=${tacticLaser}`);

  // ---- 空屏快进: clear everything, disable fire, idle in the melee window ----
  await pageA.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    gs.canPlayerShoot = () => false; // stop killing so the screen truly empties
    for (const e of gs.enemies.getChildren()) if (e.active) e.deactivate();
    gs.director._actTimeMs = 40000; // melee window, scheduled waves already done
    gs.aiDirector.telemetry.emptyScreenMs = 0;
  });
  await sleep(3200);
  const ff = await pageA.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const logs = gs.aiDirector.getDebugState().logs.join(' | ');
    return {
      ffLogged: logs.includes('快进'),
      pending: gs.director.pending.length,
      enemies: gs.activeEnemyCount(),
      emptyReset: gs.aiDirector.telemetry.emptyScreenMs < 1500,
    };
  });
  check(
    '空屏 <2 敌 >1.0s → 快进下一波（决策日志 + 新波次真实进场，绝不跳幕末 Boss）',
    ff.ffLogged && (ff.pending > 0 || ff.enemies > 0),
    JSON.stringify(ff),
  );

  // ---- F9 调试卡 V3 ----
  await pageA.keyboard.press('F9');
  await sleep(900);
  const f9 = await pageA.evaluate(() => {
    const hud = window.__karmanGame.scene.getScene('HUDScene');
    return { text: hud.aiDebugText?.text ?? '', visible: hud.aiDebugVisible };
  });
  check(
    'F9 调试卡展示 V3 闭环参数（PWR/HP MULT(PI)/T3/TTK/挡弹/TACTIC）',
    f9.visible && f9.text.includes('V3 PWR') && f9.text.includes('HP MULT') && f9.text.includes('T3:')
      && f9.text.includes('TTK') && f9.text.includes('挡弹') && f9.text.includes('TACTIC'),
    f9.text.slice(0, 260),
  );
  check('Page A 全程无控制台错误', !errors.some((e) => e.startsWith('A')), errors.filter((e) => e.startsWith('A')).slice(0, 3).join(' || '));
  await pageA.close();

  /* ================================================================ */
  /*  Page B — 神装满配 (Lv.6 + MK-III + cards + 副驾/僚机)              */
  /* ================================================================ */
  const pageB = await browser.newPage({ viewport: { width: 600, height: 1000 } });
  watchErrors(pageB, 'B');
  await pageB.addInitScript(() => {
    try {
      localStorage.removeItem('karman-ai-director-v1');
      localStorage.removeItem('karman-checkpoint-v1');
    } catch { /* ignore */ }
  });
  await pageB.goto(`${url}?debug=1&auto=1&mode=campaign&stage=0&preset=min15`, { waitUntil: 'load' });
  await waitScene(pageB, 'GameScene');
  await sleep(800);
  await pageB.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    gs.run.lives = 5;
    gs.player.grantInvincible(gs.time.now, 999999);
    // ---- assemble the god build ----
    const p = gs.player;
    p.weaponType = 'purple';
    p.weaponLevel = 6;
    p.awakenTier = 3; // MK-III
    p.missilePodLevel = 3;
    for (let i = 0; i < 4; i++) gs.perks.add('dmg_up');
    for (let i = 0; i < 4; i++) gs.perks.add('fire_rate');
    for (let i = 0; i < 2; i++) gs.perks.add('side_shots');
    for (let i = 0; i < 2; i++) gs.perks.add('crit_chip');
    gs.supportSystem.callWingmen();
    gs.supportSystem.callCopilot();
  });
  await sleep(400);

  // ---- V3 入屏保护 unit checks ----
  const armor = await pageB.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const blocked0 = gs.aiDirector.telemetry.offscreenBlockedHits;
    const e = gs.spawnEnemy('scout', 270, -40, {});
    const notEntered = !e.enteredArena;
    const diveBoost = e.entryBoost > 1 && e.speedY > 200; // 150 × 1.55 = 232.5
    const dmgImmune = e.takeDamage(1e9, e.x, e.y) === 0 && e.active && !e.dying;
    // bullet pass-through: pierce NOT consumed, no instakill
    const b = gs.playerBullets.spawn({
      owner: 'player', x: e.x, y: e.y, vx: 0, vy: -500, damage: 3, frame: 'pb_red', radius: 5, pierce: 2,
    });
    gs.handleBulletVsEnemy(b, e);
    const bulletPassed = b.active && b.pierce === 2;
    b.deactivate();
    const blocked1 = gs.aiDirector.telemetry.offscreenBlockedHits;
    // fly into the arena → damage unlocks with a 350ms 亮相缓冲: at most
    // maxHp × 10% TOTAL damage during the window (per-hit ×10% then capped)
    e.y = 300;
    e.tick(gs.time.now, 16);
    const enteredOk = e.enteredArena && e.enteredAtMs > 0 && e.entryBoost === 1 && e.speedY < 200;
    const graceCap = e.maxHp * 0.10;
    const graceHit1 = e.takeDamage(10, e.x, e.y); // min(1.0, allowance) = allowance
    const graceHit2 = e.takeDamage(10, e.x, e.y); // allowance exhausted → 0
    const graceAlive = e.active && !e.dying;
    // after the grace window full damage lands again
    e.enteredAtMs = gs.time.now - 1000;
    const fullApplied = e.takeDamage(10, e.x, e.y);
    e.deactivate();
    return {
      notEntered, diveBoost, dmgImmune, bulletPassed, blockedDelta: blocked1 - blocked0,
      enteredOk, graceTenPct: Math.abs(graceHit1 - graceCap) < 0.05 && graceHit2 <= 0.001,
      graceAlive, fullRestored: Math.abs(fullApplied - 10) < 0.01, graceCap,
    };
  });
  check(
    '入屏保护：y<40 敌机免疫秒杀 + 子弹不消耗穿透直接穿过 + 暗淡装甲计数',
    armor.notEntered && armor.dmgImmune && armor.bulletPassed && armor.blockedDelta >= 2,
    JSON.stringify(armor),
  );
  check(
    '俯冲入场：1.55× 加速滑入 → 完整入屏解锁受击，350ms 亮相缓冲内累计承伤 ≤ maxHp×10% 后彻底免疫',
    armor.diveBoost && armor.enteredOk && armor.graceTenPct && armor.graceAlive && armor.fullRestored,
    JSON.stringify(armor),
  );

  // ---- 索敌过滤: homing / chain-arc / orbital never lock y<32 ----
  const lockFilters = await pageB.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const top = gs.spawnEnemy('scout', 270, -40, {});
    const mid = gs.spawnEnemy('scout', 270, 300, {});
    const t = gs.getHomingTarget(270, 700);
    const homingOk = t === mid;
    // chain arc: armored enemy within radius but above y=32 must be skipped
    const near = gs.spawnEnemy('scout', 270, 280, {});
    const armored = gs.spawnEnemy('scout', 270, 20, {});
    gs.perks.effects.chainArcChance = 1;
    gs.perks.effects.chainArcMult = 1;
    gs.arcs.length = 0;
    gs.tryChainArc({}, 270, 150, 5);
    const arcsOk = gs.arcs.length >= 1 && gs.arcs.every((a) => a.y2 >= 32);
    // orbital with only an off-screen enemy → no target lock
    for (const e of gs.enemies.getChildren()) if (e.active) e.deactivate();
    const lone = gs.spawnEnemy('scout', 270, -40, {});
    gs.supportSystem.callOrbital();
    const orbitalSkips = gs.supportSystem.orbital.hasTarget === false;
    const mid2 = gs.spawnEnemy('scout', 270, 300, {});
    gs.supportSystem.callOrbital();
    const orbitalLocks = gs.supportSystem.orbital.hasTarget === true && Math.round(gs.supportSystem.orbital.targetY) === Math.round(mid2.y);
    for (const e of [top, mid, near, armored, lone, mid2]) if (e.active) e.deactivate();
    gs.arcs.length = 0;
    return { homingOk, arcsOk, orbitalSkips, orbitalLocks };
  });
  check(
    '索敌过滤：getHomingTarget / 连锁电弧 / 轨道离子炮绝不锁定未入屏（y<32）敌机',
    lockFilters.homingOk && lockFilters.arcsOk && lockFilters.orbitalSkips && lockFilters.orbitalLocks,
    JSON.stringify(lockFilters),
  );

  // ---- playerPower 估算（raw 估算 + 控制器侧 24× 钳制双校验）----
  const power = await pageB.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const ai = gs.aiDirector;
    return {
      pwrRaw: ai.telemetry.playerEstimatedDps,
      pwrClamped: ai.getDebugState().playerPower,
      support: gs.supportSystem.estimateSupportDps(6),
    };
  });
  check(
    '神装满配 playerPower 显著超基准（控制器侧 8~24×，raw 超限由钳制兜底防公式爆炸）',
    power.pwrRaw >= 8 && power.pwrClamped >= 8 && power.pwrClamped <= 24,
    `raw=×${power.pwrRaw.toFixed(1)} clamped=×${power.pwrClamped.toFixed(1)} supportDps=${power.support.toFixed(1)}`,
  );

  // ---- PI 闭环（确定性合成喂入：单 evaluate 内无帧竞争）----
  const pi = await pageB.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const ai = gs.aiDirector;
    const p0 = ai.modifiers.enemyHpMult;
    for (let i = 0; i < 6; i++) ai.noteEnemyTtl(300, false); // 0.3s kill far below target
    ai.sample();
    const p1 = ai.modifiers.enemyHpMult;
    for (let i = 0; i < 6; i++) ai.noteEnemyTtl(300, false);
    ai.sample();
    const p2 = ai.modifiers.enemyHpMult;
    const dbg = ai.getDebugState();
    // struggling counterfactual: slow kills → PI should soften
    const pBefore = p2;
    for (let i = 0; i < 6; i++) ai.noteEnemyTtl(5200, true);
    ai.sample();
    const piSoft = ai.ttkPiTerm;
    return { p0, p1, p2, hpPi: dbg.hpPi, cap: ai.spec.hpClamp[1], pBefore, piSoft };
  });
  check(
    'PI 闭环：TTK 0.3s 过快 → enemyHpMult 显著抬升（远超旧上限 1.80×，逼近动态上限）',
    pi.p1 > 1.8 && pi.p2 >= pi.p1 && pi.p2 >= 3.0 && pi.hpPi > 0.2,
    JSON.stringify({ before: pi.p0.toFixed(2), after1: pi.p1.toFixed(2), after2: pi.p2.toFixed(2), pi: pi.hpPi.toFixed(2), cap: pi.cap }),
  );
  check('PI 闭环：TTK 过慢（挣扎）→ 积分项平滑回调（负向）', pi.piSoft < pi.hpPi, `pi ${pi.hpPi.toFixed(2)} → ${pi.piSoft.toFixed(2)}`);

  // ---- bossHpMult 联动 playerPower^0.78 ----
  const bossLink = await pageB.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const ai = gs.aiDirector;
    const godBoss = ai.artillery.bossHpMult;
    ai.syncTelemetry(gs.time.now, 3, 3, 0, 1, 'red', false, 0, false, false, 1, 0, 42000, false, false, 1, 3, 0, 270, 790);
    ai.recomputeModifiers();
    const weakBoss = ai.artillery.bossHpMult;
    ai.syncTelemetry(gs.time.now, 3, 3, 0, 6, 'purple', false, 0, false, false, 1, 0, 42000, false, false, 12, 3, 0, 270, 790);
    ai.recomputeModifiers();
    return { godBoss, weakBoss, ratio: godBoss / Math.max(0.01, weakBoss) };
  });
  check(
    'BOSS 肉度联动 playerPower^0.78（神装 Boss 明显更史诗，低配 Boss 不刮痧）',
    bossLink.godBoss > bossLink.weakBoss * 2 && bossLink.godBoss >= 2.5,
    `god=×${bossLink.godBoss.toFixed(2)} weak=×${bossLink.weakBoss.toFixed(2)} ratio=${bossLink.ratio.toFixed(1)}`,
  );

  // ---- OVERDRIVE 权重：碾压态不再 ×2.0 ----
  const odWeights = await pageB.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const ai = gs.aiDirector;
    ai.importSnapshot({ liveSkill: 0.9, phase: 'BUILD_UP', actNumber: 2, phaseRemainingMs: 9000 });
    const ctx = { isElite: false, isGround: false, bossPart: false, bossKill: false, killValue: 100, x: 270, y: 400 };
    const mkState = (wl) => ({
      lives: 3, maxLives: 3, bombs: 3, shield: 0, weaponLevel: wl, missilePodLevel: 3,
      overdriveActive: false, lifeShards: 0, medalChain: 0, recentDamageMs: 99999,
      expectedWeaponLevel: 6, supportActive: true, copilotActive: false, stageProgress: 0.5, crystalBonus: 0,
    });
    const readOd = (state) => {
      // Real kills during earlier tests consume category budgets/cooldowns and
      // can legitimately squeeze OVERDRIVE out of the candidate list — reset
      // caps so the weight comparison is deterministic.
      ai.resetCategoryCaps();
      ai.decideDrops(ctx, state);
      let w = -1;
      for (let i = 0; i < ai.weightItems.length; i++) {
        if (ai.weightItems[i] === 'OVERDRIVE') { w = ai.weightValues[i]; break; }
      }
      return w;
    };
    const domW = readOd(mkState(6));   // dominating: liveSkill 0.9 + Lv.6
    ai.importSnapshot({ liveSkill: 0.5, phase: 'BUILD_UP', actNumber: 2, phaseRemainingMs: 9000 });
    const normW = readOd(mkState(5));  // non-dominating: same Lv.5+ weapon
    return { domW, normW, ratio: normW > 0 ? domW / normW : -1 };
  });
  check(
    'OVERDRIVE 权重：碾压态 0.35×（不再 ×2.0 反向喂饭），显著低于常规态',
    odWeights.domW >= 0 && odWeights.domW < odWeights.normW * 0.5,
    `dominating=${odWeights.domW?.toFixed(3)} normal=${odWeights.normW?.toFixed(3)} ratio=${odWeights.ratio?.toFixed(2)}`,
  );

  // ---- noteKill 预算每秒入账上限 ----
  const budget = await pageB.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const ai = gs.aiDirector;
    ai.budget = Math.min(ai.budgetMax, 60);
    const b0 = ai.budget;
    for (let i = 0; i < 30; i++) ai.noteKill(1); // one-second mass slaying
    return { delta: ai.budget - b0 };
  });
  check('预算防滚雪球：1 秒 30 杀入账 ≤ 12.5（每秒入账上限）', budget.delta <= 12.5, `delta=+${budget.delta.toFixed(2)}`);

  // ---- 敌弹软上限 ----
  const bulletCap = await pageB.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    for (let i = 0; i < 220; i++) gs.enemyShot(270, 300, 60 + (i % 60), 200, i % 5 === 0);
    return { cap: gs.enemyBulletCap(), active: gs.enemyBullets.countActive() };
  });
  check('公平底线：敌弹活跃数严守软上限（normal=96，零幽灵弹）', bulletCap.cap === 96 && bulletCap.active <= 96, JSON.stringify(bulletCap));
  await pageB.evaluate(() => { const gs = window.__karmanGame.scene.getScene('GameScene'); gs.enemyBullets.clearAll(); });

  // ---- t3Active 动态上限 ----
  const t3 = await pageB.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const ai = gs.aiDirector;
    ai.importSnapshot({ liveSkill: 0.9, phase: 'PEAK', actNumber: 3, phaseRemainingMs: 8000 });
    const capNormal = ai.t3ActiveCap();
    ai.t3Active = capNormal;
    let leaked = 0;
    for (let i = 0; i < 300; i++) if (ai.assignEnemyTier() === 3) leaked += 1;
    ai.t3Active = 0;
    ai.setDifficulty('hard');
    const capHard = ai.t3ActiveCap();
    ai.setDifficulty('normal');
    return { capNormal, leaked, capHard };
  });
  check(
    'T3 上限动态放宽（NORMAL 3~5 / HARD 4~7）且满员时严格封口',
    t3.capNormal >= 3 && t3.capNormal <= 5 && t3.capHard >= 4 && t3.capHard <= 7 && t3.leaked === 0,
    JSON.stringify(t3),
  );

  // ---- REWARD_WAVE：OVERDRIVE 开启 → 高价值重甲赏金编队空投 ----
  const reward = await pageB.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    gs.canPlayerShoot = () => false;
    gs.aiDirector.noteOverdriveBurst();
    gs.aiDirector.tacticNextAt = 0;
    gs.aiDirector.rewardWaveRequest = '';
    gs.aiDirector.lastRewardWaveAt = -999999;
  });
  void reward;
  await sleep(3200);
  const rewardState = await pageB.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const logs = gs.aiDirector.getDebugState().logs.join(' | ');
    let heavy = 0;
    let bounty = 0;
    for (const e of gs.enemies.getChildren()) {
      if (!e.active) continue;
      if (e.kind === 'gunship' || e.kind === 'bomber' || e.kind === 'transport') heavy += 1;
    }
    for (const s of gs.bountyGroup.getChildren()) if (s.active) bounty += 1;
    return {
      tactic: gs.aiDirector.counterTactic,
      heavy, bounty,
      consumed: gs.aiDirector.consumeRewardWaveRequest() === '',
      logged: logs.includes('赏金') || logs.includes('爆发火力'),
    };
  });
  check(
    'REWARD_WAVE：OVERDRIVE/AI_COPILOT 刚开启 → 立刻补刷高价值重甲赏金编队（不压制不空屏）',
    rewardState.tactic === 'REWARD_WAVE' && (rewardState.heavy > 0 || rewardState.bounty > 0) && rewardState.consumed,
    JSON.stringify(rewardState),
  );

  // ---- 神装实测：liveSkill 不被 grazeRate=0 拖低（stomp 计分）----
  await pageB.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const ai = gs.aiDirector;
    // restore real auto-fire (the REWARD_WAVE test disabled it for a clean read)
    delete gs.canPlayerShoot;
    // isolate the measurement lane: clear leftover enemies from the REWARD_WAVE test
    // so their long TTL is never folded into the god-build TTK window.
    for (const e of gs.enemies.getChildren()) if (e.active) e.deactivate();
    gs.enemyBullets.clearAll();
    // isolate the measurement lane: only QA top-edge scouts exist, so every
    // TTL sample belongs to an off-screen-born diver that must respect the
    // entry armour + 350ms 亮相缓冲 (in-screen-born tiny units excluded).
    gs.director.active = false;
    ai.importSnapshot({ liveSkill: 0.5, phase: 'BUILD_UP', actNumber: 2, phaseRemainingMs: 20000 });
    const origTtl = ai.noteEnemyTtl.bind(ai);
    ai.noteEnemyTtl = (ttl, heavy) => { if (window.__godTtl) window.__godTtl.push(ttl); origTtl(ttl, heavy); };
    window.__godSpawner = setInterval(() => {
      const gs2 = window.__karmanGame.scene.getScene('GameScene');
      if (gs2.run.gameOver || gs2.stageClearActive || gs2.isBossEncounterActive()) return;
      if (gs2.activeEnemyCount() >= 7) return;
      gs2.spawnEnemy('scout', gs2.player.x, -40, {});
    }, 260);
  });
  // 6.5s warm-up: the PI climbs from the struggling-counterfactual floor (~0.85)
  // toward the power cap (8.0) so the measurement window is stable.
  await sleep(6500);
  await pageB.evaluate(() => {
    window.__godTtl = [];
    // kill-site probe: figure out exactly how a <250ms TTL can happen
    window.__killProbe = [];
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const ai = gs.aiDirector;
    const origKill = gs.onEnemyKilled.bind(gs);
    gs.onEnemyKilled = (e, hx, hy) => {
      if (e?.kind === 'scout') {
        window.__killProbe.push({
          ttl: gs.time.now - e.enteredAtMs,
          y: Math.round(e.y),
          hpMultAtKill: ai.modifiers.enemyHpMult,
          maxHp: e.maxHp,
          entered: e.enteredArena,
        });
      }
      origKill(e, hx, hy);
    };
  });
  await sleep(10600);
  const god = await pageB.evaluate(() => {
    clearInterval(window.__godSpawner);
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const ai = gs.aiDirector;
    const d = ai.getDebugState();
    const slowest = [...(window.__killProbe ?? [])].sort((a, b) => a.ttl - b.ttl).slice(0, 4);
    return {
      kills: ai.telemetry.enemyTtlCount,
      hpMult: ai.modifiers.enemyHpMult,
      liveSkill: d.liveSkill,
      avgTtlLast: d.avgTtlMs,
      stomp: ai.stompUrgency,
      offBlocked: ai.telemetry.offscreenBlockedHits,
      ttlMin: window.__godTtl.length ? Math.min(...window.__godTtl) : -1,
      probe: slowest,
      pwr: d.playerPower,
      eb: gs.enemyBullets.countActive(),
      cap: gs.enemyBulletCap(),
    };
  });
  check(
    '神装实测：PI 把 enemyHpMult 抬到远超旧 1.80× 上限（≥4.0）',
    god.hpMult >= 4.0,
    `hpMult=${god.hpMult.toFixed(2)} power=×${god.pwr.toFixed(1)} kills=${god.kills}`,
  );
  check(
    '神装实测：割草碾压态 liveSkill 正确升高（grazeRate≈0 由 stomp 计分补位）',
    god.liveSkill >= 0.55 && god.stomp > 0.3,
    `liveSkill=${god.liveSkill.toFixed(2)} stomp=${god.stomp.toFixed(2)} avgTtl=${Math.round(god.avgTtlLast)}ms`,
  );
  check(
    '神装实测：屏外出生敌机均在入屏+350ms 亮相缓冲后才可被击毁（全部 TTL 样本 > 250ms）+ 挡弹计数增长',
    god.ttlMin > 250 && god.offBlocked > 0,
    `minTtl=${Math.round(god.ttlMin)}ms blocked=${god.offBlocked} hpMult=${god.hpMult.toFixed(2)} probe=${JSON.stringify(god.probe)}`,
  );
  check('神装实测：敌弹活跃数依然严守公平软上限', god.eb <= god.cap, `eb=${god.eb} cap=${god.cap}`);
  check('Page B 全程无控制台错误', !errors.some((e) => e.startsWith('B')), errors.filter((e) => e.startsWith('B')).slice(0, 3).join(' || '));
  await pageB.close();

  /* ================================================================ */
  /*  Page C — 确定性白盒回归（固定随机流 / 无帧竞争）                   */
  /* ================================================================ */
  const pageC = await browser.newPage({ viewport: { width: 600, height: 1000 } });
  watchErrors(pageC, 'C');
  await pageC.addInitScript(() => {
    try {
      localStorage.removeItem('karman-ai-director-v1');
      localStorage.removeItem('karman-checkpoint-v1');
    } catch { /* ignore */ }
  });
  await pageC.goto(`${url}?debug=1&auto=1&mode=campaign&stage=0&preset=min15`, { waitUntil: 'load' });
  await waitScene(pageC, 'GameScene');
  await sleep(700);
  await pageC.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    gs.scene.pause();
    gs.director.active = false;
    gs.run.lives = 5;
    gs.player.grantInvincible(gs.time.now, 999999);
    // Minimal fake scene: beginRun() only needs time.now / time.addEvent().
    window.__qaFreshAI = (difficulty = 'normal', stageId = 'stage1_desert') => {
      const ai = gs.aiDirector;
      ai.setLockedCurve(false);
      ai.resetProfile();
      ai.setRng(Math.random);
      const scene = { time: { now: 10000, addEvent: () => ({ remove() {} }) } };
      ai.beginRun(scene, { mode: 'campaign', difficulty, stageId });
      return { ai, scene };
    };
    // Deterministic LCG for reproducible random streams.
    window.__qaSeed = (seed) => {
      let s = seed >>> 0;
      return () => {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        return s / 4294967296;
      };
    };
  });

  const baseDropState = {
    lives: 3, maxLives: 3, bombs: 3, shield: 1, weaponLevel: 3, missilePodLevel: 0,
    overdriveActive: false, lifeShards: 0, medalChain: 0, recentDamageMs: 99999,
    expectedWeaponLevel: 4, supportActive: false, copilotActive: false,
    stageProgress: 0.5, crystalBonus: 0,
  };
  const baseDropCtx = { isElite: false, isGround: false, bossPart: false, bossKill: false, killValue: 10, x: 270, y: 300 };

  /* 1. 跨局遥测归零 + maxCombo 爬升 */
  const d1 = await pageC.evaluate(() => {
    const { ai, scene } = window.__qaFreshAI('normal');
    ai.telemetry.kills = 12;
    ai.telemetry.graze = 8;
    ai.telemetry.maxCombo = 17;
    ai.telemetry.damageEvents = 4;
    ai.beginRun(scene, { mode: 'campaign', difficulty: 'normal', stageId: 'stage1_desert' });
    const zero = { kills: ai.telemetry.kills, graze: ai.telemetry.graze, maxCombo: ai.telemetry.maxCombo, damageEvents: ai.telemetry.damageEvents };
    const sync = (c) => ai.syncTelemetry(10000, 3, 3, 0, 1, 'red', false, c, true, false, 1, 0, 42000);
    sync(12); const m1 = ai.telemetry.maxCombo;
    sync(5); const m2 = ai.telemetry.maxCombo;
    sync(20); const m3 = ai.telemetry.maxCombo;
    return { zero, m1, m2, m3 };
  });
  check(
    '确定性1：跨局遥测归零（kills/graze/maxCombo/damageEvents=0）+ 高连击 maxCombo 正确爬升不回退',
    Object.values(d1.zero).every((v) => v === 0) && d1.m1 === 12 && d1.m2 === 12 && d1.m3 === 20,
    JSON.stringify(d1),
  );

  /* 2. 锁定曲线完全冻结 */
  const d2 = await pageC.evaluate(() => {
    const { ai } = window.__qaFreshAI('normal');
    ai.setLockedCurve(true);
    const prof = ai.profile;
    const p = prof.difficultyProfiles[prof.difficulty];
    p.historicalSkillEWMA = 0.63;
    p.clearStreak = 2;
    p.failStreak = 1;
    p.bossLethalityMap = { bossX: { lethality: 0.7, encounters: 2, kills: 1 } };
    p.stageDangerMap = { stage1_desert: { danger: 0.4, runs: 3, deaths: 1 } };
    const snap = () => JSON.stringify({
      h: p.historicalSkillEWMA, b: p.bossLethalityMap, s: p.stageDangerMap, c: p.clearStreak, f: p.failStreak,
    });
    const before = snap();
    ai.onBossDefeated('bossX');
    ai.onBossFailed('bossX');
    ai.onStageCleared('stage1_desert');
    ai.finishRun(true, 'stage1_desert');
    return { before, after: snap() };
  });
  check(
    '确定性2：锁定曲线下 onBossDefeated/onBossFailed/onStageCleared/finishRun 对档案零写入',
    d2.before === d2.after,
    d2.after.slice(0, 220),
  );

  /* 3. 跨关配额递进与防重入 */
  const d3 = await pageC.evaluate(() => {
    const { ai } = window.__qaFreshAI('normal');
    ai.onActStart(5, 0);
    ai.oneUpUsed = 2;
    ai.pendingOneUps = 0;
    ai.onStageCleared('stage1_desert');
    const clearedAfterStage1 = ai.clearedStageActs;
    ai.prepareStage('stage2_jungle', 'boss2', false);
    const totalStage2 = ai.oneUpQuotaTotal;
    const leftStage2 = ai.oneUpQuotaLeft;
    ai.onStageCleared('stage2_jungle');
    const c1 = ai.clearedStageActs;
    ai.onStageCleared('stage2_jungle');
    const c2 = ai.clearedStageActs;
    return { clearedAfterStage1, totalStage2, leftStage2, c1, c2, actNumber: ai.actNumber };
  });
  check(
    '确定性3：跨关配额不锁死（Stage1 5 幕 → Stage2 oneUpQuotaTotal≥4/left>0）+ 同关重复通关不重复累计',
    d3.clearedAfterStage1 === 5 && d3.totalStage2 >= 4 && d3.leftStage2 === 2 && d3.c1 === 6 && d3.c2 === 6,
    JSON.stringify(d3),
  );

  /* 4. 决战表态生效与跨关清空 */
  const d4 = await pageC.evaluate(() => {
    const { ai } = window.__qaFreshAI('normal');
    ai.onActStart(5, 0);
    const before = ai.artillery.bossHpMult;
    ai.notePreference('raise', false);
    ai.applyFinalBossPreference();
    const after = ai.artillery.bossHpMult;
    const actBias = ai.actBias;
    const pendingAfterFinal = ai.pendingBias;
    ai.notePreference('lower', false);
    const pendingBeforeStage = ai.pendingBias;
    ai.prepareStage('stage2_jungle', 'boss2', false);
    return { before, after, actBias, pendingAfterFinal, pendingBeforeStage, pendingAfterStage: ai.pendingBias };
  });
  check(
    '确定性4：决战前表态立即作用于终极 Boss（bossHpMult 抬升）+ 跨关 pendingBias 清空',
    d4.after > d4.before && d4.actBias === 'raise' && d4.pendingAfterFinal === ''
      && d4.pendingBeforeStage === 'lower' && d4.pendingAfterStage === '',
    JSON.stringify(d4),
  );

  /* 5. PI 对称 / 抗饱和 / 零底噪 */
  const d5 = await pageC.evaluate(() => {
    const { ai } = window.__qaFreshAI('normal');
    ai.phase = 'PEAK';
    ai.intensity = 1;
    ai.telemetry.bossActive = false;
    ai.resetV3State(false);
    for (let i = 0; i < 6; i++) ai.noteEnemyTtl(20000, false);
    ai.processTtkWindow();
    const slowIntegral = ai.ttkIntegral;
    const slowPi = ai.ttkPiTerm;

    ai.resetV3State(false);
    ai.syncTelemetry(10000, 3, 3, 0, 6, 'purple', false, 0, false, false, 1, 0, 42000, false, false, 24, 0, 0, 270, 800, 0, 24);
    for (let i = 0; i < 6; i++) ai.noteEnemyTtl(200, false);
    ai.processTtkWindow();
    const fastIntegral = ai.ttkIntegral;
    const fastPi = ai.ttkPiTerm;
    const fastHp = ai.modifiers.enemyHpMult;
    const cap = ai.spec.hpClamp[1];

    ai.resetV3State(false);
    ai.telemetry.bossActive = false;
    for (let i = 0; i < 2; i++) ai.noteEnemyTtl(880, false);
    ai.processTtkWindow();
    return {
      slowIntegral, slowPi, fastIntegral, fastPi, fastHp, cap,
      targetMs: ai.lastTargetTtlMs, avgMs: ai.lastAvgTtlMs, stomp: ai.stompScore,
    };
  });
  check(
    '确定性5：PI 极端慢窗口不砸穿积分（>=-0.3）+ 血量触顶后正误差不抬高积分 + avg=target 时 stompScore=0',
    d5.slowIntegral >= -0.3 && d5.slowIntegral >= -0.6
      && d5.fastIntegral === 0 && d5.fastPi > 0 && d5.targetMs === 880 && d5.avgMs === 880 && d5.stomp === 0,
    JSON.stringify(d5),
  );

  /* 6. 无伤高压赏金雨 */
  const d6 = await pageC.evaluate((state) => {
    const { ai, scene } = window.__qaFreshAI('normal');
    scene.time.now = 50000;
    ai.phase = 'PEAK';
    ai.phaseRemainingMs = 500;
    ai.phaseBeforeRescue = 'BUILD_UP';
    ai.resetV3State(false);
    ai.telemetry.bossActive = false;
    ai.syncTelemetry(50000, 3, 3, 0, 1, 'red', false, 0, false, false, 1, 0, 42000, false, false, 1, 8, 0, 270, 700, 30, 1);
    ai.sample();
    const pendingBeforeDrop = ai.relaxShowerPending;
    const logs = ai.getDebugState().logs.join(' | ');
    const decision = ai.decideDrops(
      { isElite: false, isGround: false, bossPart: false, bossKill: false, killValue: 20, x: 270, y: 300 },
      state,
    );
    return {
      phase: ai.currentPhase, peakScore: ai.peakCombatScore, pendingBeforeDrop,
      shower: decision.shower, logged: logs.includes('战利品雨'),
    };
  }, baseDropState);
  check(
    '确定性6：PEAK 无伤高压（8 敌 + 30 弹）切入 RELAX 放行战利品雨（含真实峰值判定）',
    d6.phase === 'RELAX' && d6.pendingBeforeDrop === true && d6.shower === true && d6.logged === true,
    JSON.stringify(d6),
  );

  /* 7. 预算一致性与保底边界 */
  const d7 = await pageC.evaluate(({ state, ctx }) => {
    const { ai, scene } = window.__qaFreshAI('normal');
    ai.setRng(() => 0);
    const stMissile = { ...state, missilePodLevel: 3, expectedWeaponLevel: 6 };
    let missileCount = 0;
    let crystalCount = 0;
    let dropped = 0;
    for (let i = 0; i < 100; i++) {
      ai.resetCategoryCaps();
      ai.budget = 120;
      ai.budgetMax = 120;
      ai.budgetOverflow = 0;
      ai.sinceUpgradeMs = ai.spec.upgradePityMs;
      ai.pityInFlightUntilMs = 0;
      const d = ai.decideDrops(ctx, stMissile);
      if (d.count > 0) {
        dropped += 1;
        for (let k = 0; k < d.count; k++) if (d.items[k] === 'MISSILE_POD') missileCount += 1;
        if (d.items[0] === 'CRYSTAL_WEAPON') crystalCount += 1;
      }
    }

    // Budget = 0 still allows quota-bound ONE_UP; missing it never injects budget.
    const b2 = window.__qaFreshAI('normal');
    const ai2 = b2.ai;
    ai2.setRng(() => 0);
    ai2.resetCategoryCaps();
    ai2.budget = 0;
    ai2.budgetMax = 120;
    ai2.budgetOverflow = 0;
    const lowUp = ai2.decideDrops(ctx, { ...state, lives: 1, maxLives: 3, weaponLevel: 1, expectedWeaponLevel: 2 });
    const oneUpDropped = lowUp.count > 0 ? lowUp.items[0] : '';
    const budgetAfterDrop = ai2.budget;
    const pendingUp = ai2.pendingOneUps;
    ai2.noteLootMissed('ONE_UP');
    const budgetAfterMiss = ai2.budget;
    const pendingAfterMiss = ai2.pendingOneUps;

    // Regular non-medal drop miss refunds both category quota and budget.
    const b3 = window.__qaFreshAI('normal');
    const ai3 = b3.ai;
    ai3.setRng(() => 0);
    ai3.resetCategoryCaps();
    ai3.budget = 60;
    ai3.budgetMax = 120;
    ai3.budgetOverflow = 0;
    const normal = ai3.decideDrops(ctx, state);
    const normalItem = normal.count > 0 ? normal.items[0] : '';
    const budgetAfterNormal = ai3.budget;
    const actAfterNormal = ai3.categories.weapon.actBudget;
    const minuteAfterNormal = ai3.categories.weapon.minuteBudget;
    ai3.noteLootMissed(normalItem || 'CRYSTAL_WEAPON');
    const restored = {
      budget: ai3.budget,
      act: ai3.categories.weapon.actBudget,
      actMax: ai3.categories.weapon.actBudgetMax,
      minute: ai3.categories.weapon.minuteBudget,
    };
    void scene;
    return {
      missileCount, crystalCount, dropped,
      oneUpDropped, budgetAfterDrop, pendingUp, budgetAfterMiss, pendingAfterMiss,
      normalItem, budgetAfterNormal, actAfterNormal, minuteAfterNormal, restored,
    };
  }, { state: baseDropState, ctx: baseDropCtx });
  check(
    '确定性7：POD 满级+pity 100 次不掉 MISSILE_POD 且保底落 CRYSTAL_WEAPON；budget=0 时 1UP 仍触发且漏接不注水；普通漏接退还配额与预算',
    d7.missileCount === 0 && d7.crystalCount === 100 && d7.dropped === 100
      && d7.oneUpDropped === 'ONE_UP' && d7.budgetAfterDrop === 0 && d7.pendingUp === 1
      && d7.budgetAfterMiss === 0 && d7.pendingAfterMiss === 0
      && d7.normalItem === 'CRYSTAL_WEAPON' && d7.budgetAfterNormal === 40
      && d7.actAfterNormal === 6 && d7.restored.budget === 60
      && d7.restored.act === d7.restored.actMax && d7.restored.minute === 3,
    JSON.stringify(d7),
  );

  /* 8. Boss 稳态功率隔离 */
  const d8 = await pageC.evaluate(() => {
    const { ai } = window.__qaFreshAI('normal');
    const sync = (temp, base) => ai.syncTelemetry(
      10000, 3, 3, 0, 6, 'purple', true, 0, false, false, 1, 0, 42000,
      false, true, temp, 0, 0, 270, 800, 0, base,
    );
    sync(20, 3);
    ai.recomputeModifiers();
    const hpBurst = ai.artillery.bossHpMult;
    sync(1, 3);
    ai.recomputeModifiers();
    const hpCalm = ai.artillery.bossHpMult;
    const basePower3 = ai.basePlayerPowerEstimate;
    sync(20, 1);
    ai.recomputeModifiers();
    const hpBase1 = ai.artillery.bossHpMult;
    return { hpBurst, hpCalm, hpBase1, basePower3 };
  });
  check(
    '确定性8：Boss 稳态功率隔离（OVERDRIVE/副驾瞬时功率不拉高 bossHpMult，仅随 basePlayerPower 缩放）',
    Math.abs(d8.hpBurst - d8.hpCalm) < 1e-9 && d8.hpBurst > d8.hpBase1 * 1.5 && d8.basePower3 === 3,
    JSON.stringify(d8),
  );

  /* 9. 空屏快进穿透与精英多样性 */
  const d9 = await pageC.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const SD = gs.director.constructor;
    const logs = [];
    const fakeScene = {
      aiDirector: {
        telemetry: { emptyScreenMs: 1500 },
        currentPhase: 'BUILD_UP',
        counterTactic: 'NONE',
        modifiers: { spawnRateMult: 1, eliteChance: 0 },
        stompUrgency: 0,
        logDecision: (t) => logs.push(t),
      },
      isBossEncounterActive: () => false,
      stageClearActive: false,
      run: { gameOver: false },
      triggerEnvironment: () => {},
      spawnSupplyCache: () => {},
      spawnBounty: () => {},
      triggerWeatherRage: () => {},
      triggerBlitzSquad: () => {},
      startMiniBoss: () => {},
      spawnWaveEnemy: () => {},
      activeEnemyCount: () => 0,
    };
    const mk = () => {
      const sd = new SD(fakeScene);
      sd.setRng(window.__qaSeed(42));
      return sd;
    };
    const sd = mk();
    sd.active = true;
    sd.bossRush = false;
    sd.miniBossStarted = false;
    sd.stoppedForFinal = false;
    sd.entries = [
      { at: 15000, type: 'env', env: { at: 0, type: 'medalRain' }, done: false },
      { at: 18000, type: 'supply', done: false },
      { at: 22000, type: 'supply', done: false },
      { at: 26000, type: 'wave', wave: { at: 0, kind: 'scout', count: 1 }, done: false },
      { at: 145000, type: 'miniboss', done: false },
    ];
    sd._actTimeMs = 20000;
    sd.deliveredWaves = 1;
    sd.lastFastForwardAt = -99999;
    sd.fastForwardCount = 0;
    sd.update(0, 16);
    const waveEntry = sd.entries.find((e) => e.type === 'wave');
    const mini = sd.entries.find((e) => e.type === 'miniboss');
    const caseA = {
      waveAt: waveEntry?.at, miniAt: mini?.at, miniDone: !!mini?.done,
      ffCount: sd.fastForwardCount, ffLog: logs.some((l) => l.includes('快进')),
    };

    logs.length = 0;
    const sd2 = mk();
    sd2.active = true;
    sd2.bossRush = false;
    sd2._actTimeMs = 20000;
    sd2.entries = [{ at: 145000, type: 'miniboss', done: false }];
    sd2.deliveredWaves = 1;
    sd2.lastFastForwardAt = -99999;
    sd2.fastForwardCount = 0;
    sd2.update(0, 16);
    const mini2 = sd2.entries[0];
    const caseB = { ffCount: sd2.fastForwardCount, miniDone: !!mini2.done, miniAt: mini2.at };

    const tags = [0, 1, 2, 3].map((i) => sd.buildEliteWave(i).tag);
    const distinct = new Set(tags).size === 4;
    const consecutiveOk = tags.every((t, i) => i === 0 || t !== tags[i - 1]);
    return { caseA, caseB, tags, distinct, consecutiveOk };
  });
  check(
    '确定性9：波前含过期/env/supply 条目时仍快进拉近波次且中 Boss 不可跳过 + 精英 4 波模板不连续重复',
    d9.caseA.waveAt === 21500 && d9.caseA.miniAt === 145000 && d9.caseA.miniDone === false
      && d9.caseA.ffCount === 1 && d9.caseA.ffLog === true
      && d9.caseB.ffCount === 0 && d9.caseB.miniDone === false && d9.caseB.miniAt === 145000
      && d9.distinct && d9.consecutiveOk,
    JSON.stringify(d9),
  );

  /* 10. TacticalPilot 优先级与方向符号 */
  const d10 = await pageC.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    gs.enemyBullets.clearAll();
    gs.beams.length = 0;
    for (const e of gs.enemies.getChildren()) if (e.active) e.deactivate();
    for (const p of gs.pickups.getChildren()) if (p.active) p.setActive(false).setVisible(false);
    const TP = gs.tacticalPilot.constructor;
    const pilot = new TP();
    const px = 350;
    const py = 500;
    const snap = (o) => ({ vx: o.vx, vy: o.vy, dodgeX: o.dodgeX, dodgeY: o.dodgeY, threat: o.threatLevel });
    pilot.reset();
    const base = snap(pilot.compute(gs, px, py, 'autopilot', 0.5));
    const shootOne = (bx, by, angleDeg) => {
      gs.enemyBullets.clearAll();
      const b = gs.enemyShot(bx, by, angleDeg, 200, false);
      return b ? { vx: b.body?.velocity.x ?? 0, vy: b.body?.velocity.y ?? 0 } : null;
    };

    // 迎面 vs 飞离身后：同一位置同一距离，切向分量方向相反且迎面显著更大。
    const apVel = shootOne(px - 20, py, 0);
    pilot.reset();
    const ap = snap(pilot.compute(gs, px, py, 'autopilot', 0.5));
    const flVel = shootOne(px - 20, py, 180);
    pilot.reset();
    const fl = snap(pilot.compute(gs, px, py, 'autopilot', 0.5));
    const apDy = ap.vy - base.vy;
    const flDy = fl.vy - base.vy;

    // 迎面子弹 + 激活激光并存：激光 1100 优先于子弹 680，fx 与 dodge 同向偏向激光。
    gs.beams.length = 0;
    shootOne(px - 180, py, 0);
    pilot.reset();
    const bulletOnly = snap(pilot.compute(gs, px, py, 'autopilot', 0.5));
    gs.beams.push({
      x1: px, y1: py - 200, x2: px, y2: py + 200,
      width: 24, warnMs: 0, activeMs: 5000, age: 100, color: 0xffffff, hit: false,
    });
    pilot.reset();
    const combined = snap(pilot.compute(gs, px, py, 'autopilot', 0.5));
    const bulletDx = bulletOnly.vx - base.vx;
    const combinedDx = combined.vx - base.vx;
    gs.beams.length = 0;
    gs.enemyBullets.clearAll();
    return {
      apVel, flVel, apDy, flDy, bulletDx, combinedDx,
      bulletDodgeX: bulletOnly.dodgeX, combinedDodgeX: combined.dodgeX, combinedDodgeY: combined.dodgeY,
    };
  });
  check(
    '确定性10：TacticalPilot 迎面子弹切向分量＞飞离身后（符号修正）；激光+子弹并存时 fx/dodge 同向优先避激光',
    d10.apVel && d10.apVel.vx > 0 && d10.flVel && d10.flVel.vx < 0
      && d10.apDy > 0 && Math.abs(d10.flDy) > 0 && d10.apDy > Math.abs(d10.flDy) * 5
      && d10.bulletDx > 0 && d10.combinedDx < 0
      && d10.bulletDodgeX > 0 && d10.combinedDodgeX < -0.5,
    JSON.stringify(d10),
  );

  /* ================================================================ */
  /*  增压调优确定性回归（难度规格 / 阶段 / Boss / 配额 / 关卡）        */
  /* ================================================================ */
  const tune = await pageC.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const SD = gs.director.constructor;
    const seq = (arr) => {
      let i = 0;
      return () => arr[Math.min(i++, arr.length - 1)];
    };

    // 1) Difficulty specs + caps
    const specOf = (diff) => {
      const { ai } = window.__qaFreshAI(diff);
      const s = ai.spec;
      ai.importSnapshot({ liveSkill: 0.95, phase: 'PEAK', actNumber: 3, phaseRemainingMs: 10000 });
      ai.setActContext(3, 0, true);
      ai.intensity = ai.computeIntensity();
      ai.recomputeModifiers();
      return {
        clampMin: s.clampMin, clampMax: s.clampMax, baseAggression: s.baseAggression,
        rescueCooldownMs: s.rescueCooldownMs, upgradePityMs: s.upgradePityMs, sustainPityMs: s.sustainPityMs,
        hpClamp: s.hpClamp, bossHpClamp: s.bossHpClamp, bulletCap: ai.enemyBulletCap,
        fire: ai.modifiers.fireRateMult, bullet: ai.modifiers.bulletSpeedMult, spawn: ai.modifiers.spawnRateMult,
      };
    };
    const specs = { easy: specOf('easy'), normal: specOf('normal'), hard: specOf('hard') };

    // 2) Phase durations + intensity slope
    const ph = window.__qaFreshAI('normal');
    ph.ai.setRng(seq([0.5, 0.5, 0.5]));
    ph.ai.prepareStage('stage1_desert', 'boss', false);
    const normalOpenMs = ph.ai.phaseRemainingMs;
    const phHard = window.__qaFreshAI('hard');
    phHard.ai.prepareStage('stage1_desert', 'boss', false);
    const hardOpenMs = phHard.ai.phaseRemainingMs;
    ph.ai.phase = 'BUILD_UP';
    ph.ai.phaseRemainingMs = 0;
    ph.ai.updateFlowPhase(10000, 0);
    const peakMs = ph.ai.phaseRemainingMs;
    ph.ai.phaseRemainingMs = 0;
    ph.ai.updateFlowPhase(10000, 0);
    const relaxMs = ph.ai.phaseRemainingMs;
    ph.ai.phaseRemainingMs = 0;
    ph.ai.updateFlowPhase(10000, 0);
    const buildMs = ph.ai.phaseRemainingMs;

    const intAi = window.__qaFreshAI('normal').ai;
    intAi.stompScore = 0;
    intAi.liveSkill = 0.5;
    const int5 = intAi.computeIntensity();
    intAi.liveSkill = 0.8;
    const int8 = intAi.computeIntensity();
    intAi.liveSkill = 0.5;
    intAi.stompScore = 0.5;
    const intS = intAi.computeIntensity();

    // 3) Boss HP formula + clamps
    const bossOf = (diff, basePower) => {
      const { ai } = window.__qaFreshAI(diff);
      ai.importSnapshot({ liveSkill: 0.5, phase: 'BUILD_UP', actNumber: 1, phaseRemainingMs: 10000 });
      const hp1 = ai.artillery.bossHpMult;
      if (basePower > 0) {
        ai.syncTelemetry(10000, 3, 3, 0, 1, 'red', false, 0, false, false, 1, 0, 42000,
          false, false, basePower, 0, 0, 270, 800, 0, basePower);
        ai.recomputeModifiers();
      }
      return { hp1, hpHigh: ai.artillery.bossHpMult, clamp: ai.spec.bossHpClamp };
    };
    const bossN = bossOf('normal', 24);
    const bossH = bossOf('hard', 24);
    const bossE = bossOf('easy', 24);

    // 4) Shield TTL + category caps
    const shieldTtl = (diff) => {
      const { ai } = window.__qaFreshAI(diff);
      const ttl = ai.playerShieldTtlMs();
      ai.resetCategoryCaps();
      const caps = {
        sustain: ai.categories.sustain.actBudgetMax,
        bomb: ai.categories.bomb.actBudgetMax,
        shard: ai.categories.shard.actBudgetMax,
        support: ai.categories.support.actBudgetMax,
        aiTacticalCd: ai.categories.aiTactical.cooldownMs,
      };
      return { ttl, caps };
    };
    const shieldEasy = shieldTtl('easy');
    const shieldNormal = shieldTtl('normal');
    const shieldHard = shieldTtl('hard');

    // 5) StageDirector: Hard opening + melee intervals + FLANK_RAID upgrade
    const cfg = {
      theme: { id: 'stage1_desert' },
      waves: [{ at: 0, kind: 'scout', count: 1 }],
      environment: [],
    };
    const mkScene = (diff, phase, counter) => ({
      aiDirector: {
        spec: { id: diff }, currentPhase: phase, counterTactic: counter,
        modifiers: { eliteChance: 0, spawnRateMult: 1 }, stompUrgency: 0,
        blitzPlannedThisAct: 0, logDecision: () => {},
      },
      isBossEncounterActive: () => false, stageClearActive: false, run: { gameOver: false },
      triggerEnvironment: () => {}, spawnSupplyCache: () => {}, spawnBounty: () => {},
      triggerWeatherRage: () => {}, triggerBlitzSquad: () => {}, startMiniBoss: () => {},
      spawnWaveEnemy: () => {}, activeEnemyCount: () => 0,
    });
    const sdNormal = new SD(mkScene('normal', 'BUILD_UP', 'NONE'));
    sdNormal.setRng(window.__qaSeed(11));
    sdNormal.setup(cfg, { bossRush: false, density: 1 });
    sdNormal.beginAct(1, 0);
    const firstNormal = sdNormal.entries[0];
    const sdHard = new SD(mkScene('hard', 'BUILD_UP', 'NONE'));
    sdHard.setRng(window.__qaSeed(11));
    sdHard.setup(cfg, { bossRush: false, density: 1 });
    sdHard.beginAct(1, 0);
    const firstHard = sdHard.entries[0];

    const sdMelee = new SD(mkScene('normal', 'PEAK', 'NONE'));
    sdMelee.setRng(() => 0.5);
    const peakInterval = sdMelee.meleeIntervalMs();
    sdMelee.scene.aiDirector.currentPhase = 'BUILD_UP';
    const buildInterval = sdMelee.meleeIntervalMs();

    const sdFlank = new SD(mkScene('normal', 'BUILD_UP', 'FLANK_RAID'));
    sdFlank.setRng(window.__qaSeed(7));
    sdFlank.setup(cfg, { bossRush: false, density: 1 });
    const flankWave = sdFlank.buildScoutAir(3, true);

    // 6) Blitz probabilities
    const nAi = window.__qaFreshAI('normal').ai;
    const blitzCase = (ai, arr) => {
      ai.actBiasChoice = 'maintain';
      ai.overtimeLevel = 0;
      ai.setRng(seq(arr));
      ai.planBlitz();
      return ai.blitzPlannedThisAct;
    };
    const normalBlitz = [blitzCase(nAi, [0.89, 0.99]), blitzCase(nAi, [0.89, 0.49])];
    const hAi = window.__qaFreshAI('hard').ai;
    const hardBlitz = [blitzCase(hAi, [0.99, 0.99]), blitzCase(hAi, [0.99, 0.74])];

    return {
      specs, normalOpenMs, hardOpenMs, peakMs, relaxMs, buildMs,
      intDeltaSkill: int8 - int5, intDeltaStomp: intS - int5,
      bossN, bossH, bossE,
      shieldEasy, shieldNormal, shieldHard,
      openNormalAt: firstNormal?.at, openNormalCount: firstNormal?.wave?.count,
      openHardAt: firstHard?.at, openHardCount: firstHard?.wave?.count,
      peakInterval, buildInterval,
      flankWave: { formation: flankWave.formation, interval: flankWave.interval, speedY: flankWave.opts?.speedY },
      normalBlitz, hardBlitz,
    };
  });

  const sp = tune.specs;
  check(
    '增压1：难度规格/弹幕上限/射速弹速天花板全面提升（Normal 96 弹、1.30 射速、1.18 弹速；Hard 140/1.45/1.30）',
    sp.easy.clampMax === 1.20 && sp.easy.baseAggression === 0.88 && sp.easy.bulletCap === 48
      && sp.easy.hpClamp[1] === 5.0 && sp.easy.bossHpClamp[0] === 0.75 && sp.easy.bossHpClamp[1] === 3.6
      && sp.normal.clampMin === 0.85 && sp.normal.clampMax === 1.65 && sp.normal.baseAggression === 1.06
      && sp.normal.bulletCap === 96 && sp.normal.hpClamp[1] === 11.0
      && sp.normal.bossHpClamp[0] === 1.0 && sp.normal.bossHpClamp[1] === 6.8
      && sp.easy.fire <= 1.05 && sp.easy.fire >= 1.049 && sp.easy.bullet <= 0.98 && sp.easy.bullet >= 0.979
      && sp.normal.fire <= 1.30 && sp.normal.fire >= 1.29
      && sp.normal.bullet <= 1.18 && sp.normal.bullet >= 1.17
      && sp.hard.clampMin === 1.12 && sp.hard.clampMax === 2.10 && sp.hard.baseAggression === 1.26
      && sp.hard.bulletCap === 140 && sp.hard.hpClamp[1] === 18.0 && sp.hard.bossHpClamp[1] === 9.8
      && sp.hard.fire <= 1.45 && sp.hard.fire >= 1.44 && sp.hard.bullet > 1.25 && sp.hard.bullet <= 1.30,
    JSON.stringify(sp),
  );

  check(
    '增压2：阶段时长压缩（Hard 开局 9s，PEAK 11~17s / RELAX 4~6s / BUILD_UP 9~14s）+ 技巧/碾压斜率 0.56/0.16',
    tune.normalOpenMs === 14000 && tune.hardOpenMs === 9000
      && tune.peakMs >= 11000 && tune.peakMs <= 17000
      && tune.relaxMs >= 4000 && tune.relaxMs <= 6000
      && tune.buildMs >= 9000 && tune.buildMs <= 14000
      && Math.abs(tune.intDeltaSkill - 0.168) < 1e-6
      && Math.abs(tune.intDeltaStomp - 0.08) < 1e-6,
    JSON.stringify({ normalOpenMs: tune.normalOpenMs, hardOpenMs: tune.hardOpenMs, peakMs: tune.peakMs, relaxMs: tune.relaxMs, buildMs: tune.buildMs, ds: tune.intDeltaSkill, dt: tune.intDeltaStomp }),
  );

  check(
    '增压3：Boss 血量新公式（0.90/1.02/1.16 × 0.90+0.24·skill × power^0.78）修复开局倒挂并封顶 3.6/6.8/9.8',
    Math.abs(tune.bossE.hp1 - 0.918) < 1e-6 && Math.abs(tune.bossN.hp1 - 1.0404) < 1e-6 && Math.abs(tune.bossH.hp1 - 1.1832) < 1e-6
      && Math.abs(tune.bossE.hpHigh - 3.6) < 1e-6 && Math.abs(tune.bossN.hpHigh - 6.8) < 1e-6 && Math.abs(tune.bossH.hpHigh - 9.8) < 1e-6,
    JSON.stringify({ e: tune.bossE, n: tune.bossN, h: tune.bossH }),
  );

  check(
    '增压4：己方护盾基础时长 24s/18s/13s + 单幕补给配额收紧（Normal sustain/bomb/support 4/4/3；Hard 3/3/2/2，AI 托管冷却 90s）',
    tune.shieldEasy.ttl === 24000 && tune.shieldNormal.ttl === 18000 && tune.shieldHard.ttl === 13000
      && tune.shieldNormal.caps.sustain === 4 && tune.shieldNormal.caps.bomb === 4 && tune.shieldNormal.caps.support === 3
      && tune.shieldHard.caps.sustain === 3 && tune.shieldHard.caps.bomb === 3 && tune.shieldHard.caps.shard === 2
      && tune.shieldHard.caps.support === 2 && tune.shieldHard.caps.aiTacticalCd === 90000,
    JSON.stringify(tune),
  );

  check(
    '增压5：StageDirector 同步接压（Hard 常规高密度开局 2.2s×3 / Normal 保留 3.2s×2 + 波间 5.8~7.6s / 7.2~9.2s + FLANK_RAID 高速侧翼俯冲 + 突袭概率 Hard 100%/75%、Normal 90%/50%）',
    tune.openNormalAt === 3200 && tune.openNormalCount === 2
      && tune.openHardAt === 2200 && tune.openHardCount === 3
      && tune.peakInterval >= 5800 && tune.peakInterval <= 7600
      && tune.buildInterval >= 7200 && tune.buildInterval <= 9200
      && tune.flankWave.formation === 'sides' && tune.flankWave.interval <= 120 && tune.flankWave.speedY > 0
      && tune.normalBlitz[0] === 1 && tune.normalBlitz[1] === 2
      && tune.hardBlitz[0] === 1 && tune.hardBlitz[1] === 2,
    JSON.stringify({ openN: [tune.openNormalAt, tune.openNormalCount], openH: [tune.openHardAt, tune.openHardCount], peakInterval: tune.peakInterval, buildInterval: tune.buildInterval, flankWave: tune.flankWave, normalBlitz: tune.normalBlitz, hardBlitz: tune.hardBlitz }),
  );

  check('Page C 全程无控制台错误', !errors.some((e) => e.startsWith('C')), errors.filter((e) => e.startsWith('C')).slice(0, 3).join(' || '));
  await pageC.close();

  await browser.close();
  await new Promise((r) => server.httpServer.close(r));
  const failed = results.filter((r) => !r.pass);
  console.log(`\nSUMMARY: ${results.length - failed.length}/${results.length} passed`);
  if (failed.length) {
    console.log('FAILED:', failed.map((f) => f.name).join(' ; '));
    process.exit(1);
  }
}

main().catch((e) => {
  console.error('QA_FATAL', e);
  process.exit(1);
});
