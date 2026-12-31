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
 *  F. 公平底线: enemy bullet soft cap 42/68/96 enforced; t3Active cap dynamic.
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
  check('全局敌弹软上限保持 42/68/96（normal=68）', lowSpec.bulletCap === 68, `cap=${lowSpec.bulletCap}`);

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

  // ---- bossHpMult 联动 playerPower^0.68 ----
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
    'BOSS 肉度联动 playerPower^0.68（神装 Boss 明显更史诗，低配 Boss 不刮痧）',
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
  check('公平底线：敌弹活跃数严守软上限（normal=68，零幽灵弹）', bulletCap.cap === 68 && bulletCap.active <= 68, JSON.stringify(bulletCap));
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
