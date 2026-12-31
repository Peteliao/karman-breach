import { chromium } from 'playwright-core';
import { preview } from 'vite';
import fs from 'node:fs';

/**
 * AI Director V2 deep-symmetric smoke QA:
 *  - all 9 maps dynamically deploy fortress / missileTruck / laserEmitter
 *  - ground fortress laser: thin 0.9s warning line then muzzle-anchored beam
 *  - enemy missile turn rate is AI-regulated and hard-capped (always dodgeable)
 *  - enemy weapon tier T1~T3 clamps + glowing emblem + heavier volleys
 *  - blitz squad: warning -> high-speed raid -> squad-wipe reward
 *  - symmetric hex shields (fortress / mini-boss) with break feedback
 *  - per-act preference prompt writes playerPreferenceBias to localStorage
 *    and really shapes the next act (score mult / rare weight / awaken bonus)
 *  - F9 debug card shows the V2 live params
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

const STAGE_IDS = [
  'stage1_desert', 'stage2_jungle', 'stage3_base', 'stage4_ocean', 'stage5_arctic',
  'stage6_volcano', 'stage7_city', 'stage8_space', 'stageEX_sky',
];

async function main() {
  const server = await preview({ preview: { port: 4174, host: '127.0.0.1', strictPort: true }, logLevel: 'error' });
  const url = 'http://127.0.0.1:4174/';
  const browser = await chromium.launch({
    executablePath,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });

  const waitFor = async (page, fn, timeout = 12000, interval = 120, arg) => {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      if (await page.evaluate(fn, arg)) return true;
      await sleep(interval);
    }
    return false;
  };
  const waitScene = async (page, key, timeout = 20000) => {
    const ok = await waitFor(page, (k) => {
      const g = window.__karmanGame;
      return !!g && g.scene.isActive(k);
    }, timeout, 120, key);
    if (!ok) throw new Error(`scene ${key} not active`);
  };

  /* ================= A. debug page: 9-map ground arms + combat V2 ================= */
  const page = await browser.newPage({ viewport: { width: 600, height: 1000 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });

  await page.goto(`${url}?debug=1&auto=1&mode=campaign&stage=0&preset=min15`, { waitUntil: 'load' });
  await waitScene(page, 'GameScene');
  await waitScene(page, 'HUDScene');
  await sleep(1100);

  // Keep the unattended player alive & passive across the whole combat sweep:
  // game-over (or auto-firing kills) would freeze spawning and break the sweep.
  await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    gs.run.lives = 5;
    gs.player.grantInvincible(gs.time.now, 999999);
    window.__v2OrigShoot = gs.canPlayerShoot.bind(gs);
    gs.canPlayerShoot = () => false;
  });

  // ---- Stage 01 gentle opening + soft-start ----
  const opening = await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const first = gs.director.entries[0];
    return {
      firstAt: first?.at, firstCount: first?.wave?.count ?? first?.wave?.opts?.count,
      soft: gs.softFireRateMul(),
      phase: gs.aiDirector.currentPhase,
    };
  });
  check('Stage 01 前 45 秒开局节奏放缓（首波 3.2s×2 + 射击软启动）', opening.firstAt === 3200 && opening.firstCount === 2 && opening.soft < 0.8, JSON.stringify(opening));

  // ---- 9 maps deploy the three ecological ground arms ----
  const safeLoad = (id) => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    gs.loadStage(id, { keepBg: true, keepWeather: true });
    gs.run.lives = 5;
    gs.player.grantInvincible(gs.time.now, 999999);
    gs.run.gameOver = false;
    gs.director._actTimeMs = 36000; // due: missileTruck wave (26~40s)
  };
  const sampleKinds = () => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const kinds = {};
    let fortressShield = false;
    for (const e of gs.enemies.getChildren()) {
      if (!e.active) continue;
      kinds[e.kind] = (kinds[e.kind] ?? 0) + 1;
      if (e.kind === 'fortress' && e.shield?.isActive) fortressShield = true;
    }
    return { kinds, fortressShield, beams: gs.beams.filter((b) => b.sourceGetter).length };
  };
  for (const sid of STAGE_IDS) {
    await page.evaluate(safeLoad, sid);
    await sleep(2200);
    const mid = await page.evaluate(sampleKinds);
    await page.evaluate(() => {
      const gs = window.__karmanGame.scene.getScene('GameScene');
      gs.director._actTimeMs = 75000; // due: fortress (46~56s) + laser emitter (56~70s) [+ blitz]
    });
    // laser fires ~3.6~4.8s after spawn; poll so we never land inside the volley gap
    const beamSeen = await waitFor(page, () => {
      const gs = window.__karmanGame.scene.getScene('GameScene');
      return gs.beams.some((b) => b.sourceGetter);
    }, 7000);
    await sleep(700);
    const late = await page.evaluate(sampleKinds);
    check(
      `${sid} 动态投放导弹车`,
      (mid.kinds.missileTruck ?? 0) >= 1 || (late.kinds.missileTruck ?? 0) >= 1,
      JSON.stringify({ mid: mid.kinds, late: late.kinds }),
    );
    check(
      `${sid} 动态投放地面堡垒（含能量护盾）`,
      (late.kinds.fortress ?? 0) >= 1 && late.fortressShield,
      JSON.stringify(late.kinds),
    );
    check(
      `${sid} 动态投放激光发射器（0.9s 细预警 → 锚定光束）`,
      (late.kinds.laserEmitter ?? 0) >= 1 && (beamSeen || late.beams >= 1),
      JSON.stringify({ kinds: late.kinds, beams: late.beams, beamSeen }),
    );
  }

  // restore stage 1 for the interactive combat checks
  await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    gs.loadStage('stage1_desert', { keepBg: true, keepWeather: true });
    gs.run.lives = 5;
    gs.player.grantInvincible(gs.time.now, 999999);
    gs.run.gameOver = false;
  });
  await sleep(700);

  // ---- AI-regulated homing missile: turn rate capped, lifetime capped ----
  const missile = await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    gs.enemyHomingMissile(270, 300);
    const bs = gs.enemyBullets.getChildren().filter((b) => b.active && b.homing);
    const b = bs[bs.length - 1];
    return b
      ? { turn: b.turnRate, maxLife: b.maxLife, homing: b.homing, frame: b.texture?.key }
      : { none: true };
  });
  const maxTurnCap = await page.evaluate(() => {
    const m = window.__karmanGame.scene.getScene('GameScene').aiDirector.modifiers;
    return { turn: m.enemyMissileTurnRateMult, scatter: m.aimScatterDeg };
  });
  check(
    '敌方导弹转弯受 AI 调控且硬上限 ≤2.05 rad/s（必可通过走位甩掉）',
    !missile.none && missile.turn <= 2.0501 && missile.turn > 0.4 && missile.maxLife <= 5600,
    JSON.stringify({ missile, ...maxTurnCap }),
  );
  check('AI 散偏在 ±0.5°~18° 合理区间', maxTurnCap.scatter >= 0.5 && maxTurnCap.scatter <= 18, JSON.stringify(maxTurnCap));

  // ---- Enemy weapon tier: clamp + emblem visuals ----
  const tierLow = await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const ai = gs.aiDirector;
    gs.player.weaponLevel = 1;
    let t3 = 0; let t2 = 0;
    for (let i = 0; i < 400; i++) {
      const t = ai.assignEnemyTier();
      if (t === 3) t3 += 1;
      if (t === 2) t2 += 1;
    }
    return { t3, t2 };
  });
  const tierSetup = await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const ai = gs.aiDirector;
    // Force a cruising liveSkill so the T3 gate (liveSkill > 0.55) is exercised.
    ai.importSnapshot({ liveSkill: 0.9, phase: 'PEAK', actNumber: 3, phaseRemainingMs: 8000 });
    gs.player.weaponLevel = 6;
    ai.onActStart(3, 0);
    gs.run.actNumber = 3;
    return { liveSkill: ai.getDebugState().liveSkill };
  });
  await sleep(150); // let one frame sync telemetry.weaponLevel = 6
  const tierHigh = await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const ai = gs.aiDirector;
    let t3 = 0; let t2 = 0;
    for (let i = 0; i < 400; i++) {
      const t = ai.assignEnemyTier();
      if (t === 3) t3 += 1;
      if (t === 2) t2 += 1;
    }
    // emblem visibility check on a real spawned scout
    let emblemSeen = false;
    for (let i = 0; i < 24 && !emblemSeen; i++) {
      const e = gs.spawnEnemy('scout', 270, 120, {});
      if (e && e.tier > 1) emblemSeen = !!e.emblem?.visible;
      if (e) e.deactivate();
    }
    return { t3, t2, emblemSeen, liveSkill: ai.getDebugState().liveSkill };
  });
  check('玩家 Lv.1 时敌方绝不刷出 T3（Clamp 生效）', tierLow.t3 === 0, JSON.stringify(tierLow));
  check('玩家 Lv.6 + ACT 3 时 T2/T3 强化阶梯出现', tierHigh.t3 > 0 && tierHigh.t2 > 0, JSON.stringify({ ...tierHigh, setup: tierSetup }));
  check('强化敌机带可见发光能量徽记', tierHigh.emblemSeen, JSON.stringify({ emblemSeen: tierHigh.emblemSeen }));

  // ---- Fortress hex shield: absorb -> break feedback ----
  const shieldTest = await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const e = gs.spawnEnemy('fortress', 270, 320, { targetY: 320 });
    if (!e || !e.shield) return { ok: false };
    const hpBefore = e.hp;
    const absorbed = e.takeDamage(4);
    const stillUp = e.active && e.hp === hpBefore && e.shield.isActive;
    // V3 亮相缓冲: bypass the 350ms entrance grace for this synthetic instakill
    // (a real player cannot deal lethal damage during it; QA's 1e9 hit can).
    e.enteredAtMs = gs.time.now - 1000;
    e.takeDamage(1e9);
    return { ok: true, absorbedZero: absorbed === 0, stillUp, dead: e.dying || !e.shield.isActive };
  });
  check('敌堡垒能量护盾先吸伤后碎裂（破盾抢输出）', shieldTest.ok && shieldTest.absorbedZero && shieldTest.stillUp && shieldTest.dead, JSON.stringify(shieldTest));

  // ---- Mini-boss hex shield (act 2 regulation) ----
  await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    gs.miniBossWarned = false;
    gs.run.actNumber = 2;
    gs.run.overtimeLevel = 0;
    // Direct start (no director time jump) so mid-act blitz entries don't interfere.
    gs.startMiniBoss();
  });
  const mbReady = await waitFor(page, () => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    return gs.miniBoss.state === 'active';
  }, 9000);
  const mbShield = await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    if (!gs.miniBoss.isAlive) return { spawned: false };
    const has = !!gs.miniBoss.shield?.isActive;
    const hpBefore = gs.miniBoss.hp;
    const applied = gs.miniBoss.damageCore(5);
    return { spawned: true, has, absorbed: applied === 0 && gs.miniBoss.hp === hpBefore, hpBefore };
  });
  check('ACT≥2 中 Boss 挂载 AI 调控六边形护盾', mbReady && mbShield.spawned && mbShield.has && mbShield.absorbed, JSON.stringify(mbShield));
  // Cleanup (not damageCore) so no perk modal / scene pause interrupts the next checks.
  await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    gs.miniBoss.cleanup();
    gs.miniBossWarned = false;
    gs.director.active = true;
    gs.director.miniBossStarted = false;
    gs.run.actNumber = 2;
    gs.run.overtimeLevel = 0;
  });
  await sleep(400);

  // ---- Blitz squad: warn -> raid -> squad-wipe reward ----
  const scoreBefore = await page.evaluate(() => window.__karmanGame.scene.getScene('GameScene').run.score);
  await page.evaluate(() => {
    window.__karmanGame.scene.getScene('GameScene').triggerBlitzSquad();
  });
  await sleep(1700);
  const blitzMid = await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    let n = 0;
    let leader = false;
    for (const e of gs.enemies.getChildren()) {
      if (e.active && e.kind === 'blitz') {
        n += 1;
        if (e.tier >= 2 && e.shield?.isActive) leader = true;
      }
    }
    return { n, leader, squad: !!gs.blitzSquad, warnActive: gs.blitzWarnUntil > gs.time.now };
  });
  // V3 入屏保护: raiders spawn off-screen and fly in with entry armour — wait
  // until every raider has fully entered the arena before the squad wipe.
  const allEntered = await waitFor(page, () => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const units = gs.enemies.getChildren().filter((e) => e.active && e.kind === 'blitz');
    return units.length > 0 && units.every((e) => e.enteredArena);
  }, 3500);
  await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    for (const e of gs.enemies.getChildren()) {
      if (e.active && e.kind === 'blitz') {
        // V3 亮相缓冲: bypass the grace for the synthetic squad wipe.
        e.enteredAtMs = gs.time.now - 1000;
        e.takeDamage(1e9);
      }
    }
  });
  await sleep(700);
  const blitzEnd = await page.evaluate((before) => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    return { squad: gs.blitzSquad, delta: gs.run.score - before };
  }, scoreBefore);
  check(
    '突袭部队：红色预警 + 3~5 架红金掠翼高速切入（队长 T2+/护盾）',
    blitzMid.n >= 3 && blitzMid.squad && blitzMid.leader,
    JSON.stringify(blitzMid),
  );
  check('限时全歼突袭队 → 大额积分奖励且小队清空', allEntered && !blitzEnd.squad && blitzEnd.delta >= 3000, JSON.stringify({ allEntered, ...blitzEnd }));

  // ---- F9 V2 debug params ----
  await page.keyboard.press('F9');
  await sleep(800);
  const f9 = await page.evaluate(() => {
    const hud = window.__karmanGame.scene.getScene('HUDScene');
    return { text: hud.aiDebugText?.text ?? '', visible: hud.aiDebugVisible };
  });
  const v2ok = f9.visible && f9.text.includes('V2') && f9.text.includes('导弹转向')
    && f9.text.includes('散偏') && f9.text.includes('敌方梯队') && f9.text.includes('突袭') && f9.text.includes('表态');
  check('F9 调试卡展示 V2 实时参数（missileTurn/scatter/buffDur/tier/blitz/bias/shields）', v2ok, f9.text.slice(0, 240));

  check('V2 冒烟全程无控制台错误/未捕获异常', errors.length === 0, errors.slice(0, 4).join(' || '));
  await page.close();

  /* ================= B/C. preference stance pages (no debug skip) ================= */
  const prefPage = async (stanceDigit) => {
    const p = await browser.newPage({ viewport: { width: 600, height: 1000 } });
    p.on('pageerror', (e) => errors.push(`pref pageerror: ${e.message}`));
    await p.addInitScript(() => {
      try {
        localStorage.removeItem('karman-ai-director-v1');
        localStorage.removeItem('karman-checkpoint-v1');
      } catch { /* ignore */ }
    });
    await p.goto(`${url}?play=1&auto=1&mode=campaign&stage=0&preset=min15`, { waitUntil: 'load' });
    await waitScene(p, 'GameScene', 30000);
    await waitScene(p, 'HUDScene', 20000);
    await sleep(1000);
    // keep the unattended player alive during the fast-forwarded act
    await p.evaluate(() => {
      const gs = window.__karmanGame.scene.getScene('GameScene');
      gs.run.lives = 5;
      gs.player.grantInvincible(gs.time.now, 999999);
      gs.canPlayerShoot = () => false;
    });
    // fast-forward to act-1 mini-boss, kill it, pick perk card 1
    await p.evaluate(() => {
      const gs = window.__karmanGame.scene.getScene('GameScene');
      gs.director._actTimeMs = 144900;
    });
    await waitFor(p, () => {
      const gs = window.__karmanGame.scene.getScene('GameScene');
      return gs.miniBoss.state === 'active';
    }, 9000);
    await p.evaluate(() => {
      window.__karmanGame.scene.getScene('GameScene').miniBoss.damageCore(1e9);
    });
    await waitFor(p, () => window.__karmanGame.scene.getScene('HUDScene').modalKind === 'perk', 6000);
    await p.keyboard.press('Digit1');
    await waitFor(p, () => window.__karmanGame.scene.getScene('HUDScene').modalKind === 'pref', 6000);
    const prefShown = await p.evaluate(() => {
      const hud = window.__karmanGame.scene.getScene('HUDScene');
      return { kind: hud.modalKind, mults: hud.prefPayload?.mults };
    });
    await sleep(200);
    await p.keyboard.press(stanceDigit);
    await sleep(900);
    const after = await p.evaluate(() => {
      const gs = window.__karmanGame.scene.getScene('GameScene');
      const ai = gs.aiDirector;
      const raw = localStorage.getItem('karman-ai-director-v1');
      const prof = raw ? JSON.parse(raw) : null;
      return {
        act: gs.run.actNumber,
        actBias: ai.actBias,
        scoreMul: gs.scoreMulTotal(),
        rareMult: ai.perkRareWeightMult(),
        awakenBonus: ai.actAwakenBonus(),
        bias: prof?.playerPreferenceBias,
        biasValue: ai.preferenceValue,
        mods: {
          spawn: ai.modifiers.spawnRateMult,
          hp: ai.modifiers.enemyHpMult,
        },
        // Regression guard: the stance card must hand control back to the player.
        inputEnabled: gs.input.enabled,
      };
    });
    await p.close();
    return { prefShown, after };
  };

  // B. 降低压力
  const lower = await prefPage('Digit1');
  check('每幕结束弹出难度表态卡（降低/AI维持/提高 三选项）', lower.prefShown.kind === 'pref' && lower.prefShown.mults?.lower === 0.85 && lower.prefShown.mults?.raise === 1.35, JSON.stringify(lower.prefShown));
  check('选择「降低压力」→ 写入 localStorage 并真实作用于下一幕（强度 −15% / 积分 ×0.85 / 操控恢复）',
    lower.after.bias?.easier === 1 && lower.after.actBias === 'lower'
    && Math.abs(lower.after.scoreMul - 0.85) < 0.001
    && lower.after.mods.hp < 1.0
    && lower.after.inputEnabled === true,
    JSON.stringify(lower.after));

  // C. 提高挑战
  const raise = await prefPage('Digit3');
  check('选择「提高挑战」→ bias 持久化 + 稀有卡权重 ×1.6 + 觉醒充能 +1 + 积分 ×1.35 + 操控恢复',
    raise.after.bias?.harder === 1 && raise.after.actBias === 'raise'
    && Math.abs(raise.after.rareMult - 1.6) < 0.001
    && raise.after.awakenBonus === 1
    && Math.abs(raise.after.scoreMul - 1.35) < 0.001
    && raise.after.inputEnabled === true,
    JSON.stringify(raise.after));

  // awaken bonus really applied through the pickup path
  const raiseAwaken = await browser.newPage({ viewport: { width: 600, height: 1000 } });
  await raiseAwaken.goto(`${url}?debug=1&auto=1&mode=campaign&stage=0&preset=min15`, { waitUntil: 'load' });
  await waitScene(raiseAwaken, 'GameScene');
  await sleep(800);
  const awaken = await raiseAwaken.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const ai = gs.aiDirector;
    ai.notePreference('raise');
    ai.onActStart(2, 0);
    const p = gs.player;
    p.weaponType = 'red';
    p.weaponLevel = 6;
    p.awakenTier = 0;
    p.awakenCharge = 0;
    const res = p.upgradeWeapon('red');
    // With the stance bonus the +2 charge can instantly cross AWAKEN_NEED[0] → MK-I.
    return { res, charge: p.awakenCharge, tier: p.awakenTier, bonus: ai.actAwakenBonus() };
  });
  check('「提高挑战」态下觉醒充能含表态加成（+2/颗，足以即刻觉醒 MK-I）',
    awaken.bonus === 1 && ((awaken.res === 'charge' && awaken.charge === 2) || (awaken.res === 'awaken' && awaken.tier === 1)),
    JSON.stringify(awaken));
  await raiseAwaken.close();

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
