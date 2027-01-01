import { chromium } from 'playwright-core';
import { preview } from 'vite';
import fs from 'node:fs';
import path from 'node:path';

/**
 * v1.9 balance & collision verification (headless Chrome, HARD mode):
 *  1. Collision: every enemy attack type MUST deal damage / break shield with feedback.
 *  2. Loot scarcity: HARD 100 mixed kills (15 elites) -> non-medal drops <= 12;
 *     normal-kill drop rate < 7%.
 *  3. EVO: perk modal shows red counter text, 3 picks -> EVO level up, enemy HP /
 *     shield chance / tier ladder rise; card nerf values verified.
 *  4. AFK Kill Test: weak start AND strong loadout, stationary player must be
 *     LOCK_ON'd, take damage and die (GameOver) within 25s.
 *  5. Micro-dodge: HARD ringGap leaves a real 58-degree safety gap; no ghost hitbox
 *     offsets; hit radii calibrated (bullet 0.90x core, player core 7.0 HARD).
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

const PORT = 4195;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, cond, detail = '') => {
  results.push({ name, pass: !!cond, detail });
  console.log(`${cond ? 'PASS' : 'FAIL'} | ${name}${detail ? ` | ${detail}` : ''}`);
  if (!cond) process.exitCode = 1;
};

async function bootPage(browser, base, stage, errors, tag) {
  // Small viewport (same 9:16 aspect) -> software WebGL renders ~4x fewer pixels,
  // keeping the simulation close to real-time in headless Chrome.
  const page = await browser.newPage({ viewport: { width: 270, height: 480 }, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => errors.push(`${tag} pageerror: ${e.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error' && !/glBlitFramebufferANGLE|Blit feedback loop|GPU stall|GL Driver Message/i.test(msg.text())) {
      errors.push(`${tag} console.error: ${msg.text()}`);
    }
  });
  const url = `${base}?play=1&debug=1&auto=1&mode=campaign&stage=${stage}&preset=min15&quality=saver&difficulty=hard`;
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  return page;
}

async function waitGame(page, timeout = 70000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const ok = await page.evaluate(() => {
      const g = window.__karmanGame;
      return !!g && g.scene.isActive('GameScene') && typeof window.__kbVfx === 'function';
    });
    if (ok) return true;
    await sleep(250);
  }
  return false;
}

/* ================================================================ */
/*  Group 1: collision per attack type (HARD)                       */
/* ================================================================ */
const COLLISION_CASES = [
  ['normal', '常规敌弹'],
  ['heavy', '重弹'],
  ['cluster', '子母裂解弹'],
  ['sine', '正弦弹'],
  ['homing', '延迟导弹'],
  ['blade', '回旋飞刃'],
  ['lance', '冰锥齐射'],
  ['beam', '激光光束'],
  ['minibossFan', '中 Boss 瞄准扇面'],
  ['t2homing', 'T2 微追踪弹'],
  ['ram', '空中敌机撞击'],
];

async function runCollisionGroup(page) {
  for (const [key, label] of COLLISION_CASES) {
    const r = await page.evaluate(async (name) => {
      const gs = window.__karmanGame.scene.getScene('GameScene');
      const P = gs.player;
      // Settle first (a stray wave bullet may hit during this window), THEN reset
      // the state and fire the test attack against a clean, non-invincible player.
      gs.clearEnemyBulletsToSparks();
      gs.clearRemainingEnemies();
      await new Promise((r) => setTimeout(r, 80));
      gs.clearEnemyBulletsToSparks();
      gs.clearRemainingEnemies();
      P.invincibleUntil = 0;
      gs.run.lives = 5;
      P.shield = 0;
      gs.run.gameOver = false;
      gs.stageClearActive = false;
      gs.modalOpen = false;
      gs.bossDying = false;
      const px = P.x, py = P.y;
      const livesBefore = gs.run.lives;
      const t0 = gs.time.now;
      // Ram case: a 3hp scout spawned point-blank would be shredded by the
      // player's auto-fire within a frame — suppress shooting for this case.
      let restoreShoot = null;
      if (name === 'ram') {
        const orig = gs.canPlayerShoot.bind(gs);
        gs.canPlayerShoot = () => false;
        gs.playerBullets.clearAll();
        restoreShoot = () => { gs.canPlayerShoot = orig; };
      }
      switch (name) {
        case 'normal': gs.enemyShot(px - 2, py, 0, 20, false); break;
        case 'heavy': gs.enemyShot(px - 2, py, 0, 20, true); break;
        case 'cluster': gs.enemyClusterShell(px - 2, py, 0, 30, 3, 0xffb347); break;
        case 'sine': gs.enemySineShot(px - 2, py, 90, 10, 8, 1, 0, 0xffb347); break;
        case 'homing': gs.enemyHomingShot(px - 2, py, 0, 20, { delayMs: 0 }); break;
        case 'blade': gs.enemyBlade(px - 2, py, 0, 20, 0xffb347); break;
        case 'lance': gs.enemyLanceVolley(px - 2, py, 3, 20, 20, 0xffb347); break;
        case 'beam': gs.spawnEnemyBeam(px, py - 60, px, py + 60, 60, 400, 14, 0xff5a3c); break;
        case 'minibossFan': gs.enemyAimedFan(px - 2, py, 3, 16, 20); break;
        case 't2homing': gs.enemyHomingShot(px - 2, py, 0, 20, { delayMs: 120, turnBase: 1.2 }); break;
        case 'ram': gs.spawnEnemy('scout', px, py - 2, { speedY: 0 }); break;
      }
      const start = performance.now();
      let hit = false;
      while (performance.now() - start < 2500) {
        await new Promise((r) => setTimeout(r, 30));
        if (gs.run.lives < livesBefore || P.invincibleUntil > t0) { hit = true; break; }
      }
      const out = {
        hit,
        livesBefore,
        livesAfter: gs.run.lives,
        invulnLeft: Math.round(P.invincibleUntil - gs.time.now),
        hitAlert: Number((gs.hitAlertRect?.alpha ?? 0).toFixed(2)),
      };
      if (restoreShoot) restoreShoot();
      gs.clearEnemyBulletsToSparks();
      gs.clearRemainingEnemies();
      return out;
    }, key);
    check(`collision: ${label} 必掉血+反馈`, r.hit && r.livesAfter < r.livesBefore && r.invulnLeft > 400 && r.hitAlert > 0,
      `lives ${r.livesBefore}->${r.livesAfter}, invulnLeft=${r.invulnLeft}ms, hitAlert=${r.hitAlert}`);
  }

  // Shield break absorbs the hit with clear feedback + 0.8s protection.
  const sh = await page.evaluate(async () => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const P = gs.player;
    gs.clearEnemyBulletsToSparks();
    gs.clearRemainingEnemies();
    await new Promise((r) => setTimeout(r, 80));
    gs.clearEnemyBulletsToSparks();
    gs.clearRemainingEnemies();
    P.invincibleUntil = 0;
    gs.run.lives = 5;
    gs.run.gameOver = false;
    gs.stageClearActive = false;
    gs.modalOpen = false;
    P.shield = 1;
    P.shieldExpireAt = gs.time.now + 60000;
    const px = P.x, py = P.y;
    gs.enemyShot(px - 2, py, 0, 20, false);
    const start = performance.now();
    let broke = false;
    while (performance.now() - start < 2500) {
      await new Promise((r) => setTimeout(r, 30));
      if (P.shield === 0) { broke = true; break; }
    }
    const out = { broke, lives: gs.run.lives, invulnLeft: Math.round(P.invincibleUntil - gs.time.now) };
    gs.clearEnemyBulletsToSparks();
    return out;
  });
  check('collision: 护盾吸收+破碎保护 0.8s', sh.broke && sh.lives === 5 && sh.invulnLeft > 550 && sh.invulnLeft <= 1000,
    `broke=${sh.broke} lives=${sh.lives} invulnLeft=${sh.invulnLeft}ms`);
}

/* ================================================================ */
/*  Group 2: loot scarcity (HARD)                                   */
/* ================================================================ */
async function runLootGroup(page) {
  const r = await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const d = gs.aiDirector;
    function mulberry32(a) {
      return function () {
        a |= 0; a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    }
    const state = {
      lives: 3, maxLives: 3, bombs: 3, shield: 0, weaponLevel: 3, missilePodLevel: 1,
      overdriveActive: false, lifeShards: 1, medalChain: 0, recentDamageMs: 999999,
      expectedWeaponLevel: 3, supportActive: false, copilotActive: false, stageProgress: 0.5, crystalBonus: 0,
    };
    const caps = {};
    for (const k of Object.keys(d.categories)) {
      caps[k] = { act: d.categories[k].actBudgetMax, min: d.categories[k].minuteBudget };
    }

    // --- Loop A: 100 mixed kills (15 elites), real budgets + cooldowns ---
    d.setRng(mulberry32(20270101));
    d.onActStart(1, 0);
    d.budget = 9999; d.budgetMax = 9999;
    d.phase = 'BUILD_UP';
    d.sinceUpgradeMs = 0; d.sinceSustainMs = 0;
    d.relaxShowerPending = false;
    let totalDrops = 0;
    let eliteDrops = 0;
    for (let i = 0; i < 100; i++) {
      const isElite = i < 15;
      const ctx = { isElite, isGround: i % 2 === 0, bossPart: false, bossKill: false, killValue: 120, x: 270, y: 300 };
      const dec = d.decideDrops(ctx, state);
      totalDrops += dec.count;
      if (isElite) eliteDrops += dec.count;
    }

    // --- Loop B: pure normal-kill drop probability (fresh budgets per roll) ---
    d.setRng(mulberry32(777));
    let normalDrops = 0;
    const N = 200;
    for (let i = 0; i < N; i++) {
      for (const k of Object.keys(d.categories)) {
        const c = d.categories[k];
        c.lastMs = -999999;
        c.actBudget = caps[k].act;
        c.minuteBudget = 99;
      }
      d.budget = 9999;
      d.phase = 'BUILD_UP';
      d.sinceUpgradeMs = 0; d.sinceSustainMs = 0;
      d.relaxShowerPending = false;
      const ctx = { isElite: false, isGround: true, bossPart: false, bossKill: false, killValue: 120, x: 270, y: 300 };
      const dec = d.decideDrops(ctx, state);
      normalDrops += dec.count;
    }

    // --- HARD caps sanity ---
    const hardCaps = {
      weapon: caps.weapon.act, sustain: caps.sustain.act, shard: caps.shard.act,
      bomb: caps.bomb.act, support: caps.support.act, score: caps.score.act,
      oneUp: caps.oneUp.act, aiTactical: caps.aiTactical.act,
    };
    // Boss kill still guarantees 1-2 high-value rewards.
    d.setRng(mulberry32(99));
    d.onActStart(1, 0);
    d.budget = 9999;
    const bossCtx = { isElite: false, isGround: false, bossPart: true, bossKill: true, killValue: 5000, x: 270, y: 200 };
    const bossDec = d.decideDrops(bossCtx, state);
    return {
      totalDrops, eliteDrops, normalDrops, normalRate: normalDrops / N, N,
      hardCaps,
      oneUpQuota: d.oneUpQuotaTotal, autopilotQuota: d.autopilotQuotaTotal,
      bossDropCount: bossDec.count,
    };
  });
  check('loot: HARD 100 杀(15 精英) 非勋章总掉落 <= 12', r.totalDrops <= 12, `total=${r.totalDrops} (elite ${r.eliteDrops})`);
  check('loot: 普通怪掉落率 < 7%', r.normalRate < 0.07, `${(r.normalRate * 100).toFixed(2)}% (${r.normalDrops}/${r.N})`);
  check('loot: HARD 1UP/托管随机通道关闭', r.hardCaps.oneUp === 0 && r.hardCaps.aiTactical === 0 && r.oneUpQuota === 0 && r.autopilotQuota === 0,
    `oneUp act=${r.hardCaps.oneUp} quota=${r.oneUpQuota}, autopilot act=${r.hardCaps.aiTactical} quota=${r.autopilotQuota}`);
  check('loot: 中 Boss 击破仍必掉 1~2 件', r.bossDropCount >= 1 && r.bossDropCount <= 2, `count=${r.bossDropCount}`);
  console.log(`   caps=${JSON.stringify(r.hardCaps)}`);
}

/* ================================================================ */
/*  Group 3: EVO integration                                        */
/* ================================================================ */
async function runEvoGroup(page) {
  const base = await page.evaluate(async () => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const d = gs.aiDirector;
    gs.skipPreferencePrompt = true;
    d.resetEvo();
    d.recomputeModifiers?.();
    d.onActStart(1, 0);
    gs.clearRemainingEnemies();
    gs.clearEnemyBulletsToSparks();
    const e0 = gs.spawnEnemy('scout', 120, -200, { speedY: 1 });
    const hp0 = e0 ? e0.maxHp : 0;
    if (e0) e0.takeDamage(99999, 0, 0);
    gs.clearRemainingEnemies();
    return {
      evoLevel: d.evoLevel,
      modsHp: d.modifiers.enemyHpMult,
      shieldChance: d.enemyEliteShieldChance(),
      scoutHp: hp0,
    };
  });
  check('evo: 初始 EVO 0', base.evoLevel === 0, `level=${base.evoLevel}`);

  const picks = [
    { id: 'dmg_up', name: '主武器增幅', en: 'DAMAGE CORE', glyph: '攻', tier: 'common', tierLabel: '普通', desc: '主武器伤害 +10%（v1.9 收敛：上限 3 层）', stacks: 0, maxStacks: 3, evoLabel: '⚠ 敌军同步：装甲增厚 +12%' },
    { id: 'crit_chip', name: '暴击芯片', en: 'CRIT CHIP', glyph: '暴', tier: 'rare', tierLabel: '稀有', desc: '暴击率 +8%，暴击造成 2.2× 伤害并溅射金色火星', stacks: 0, maxStacks: 3, evoLabel: '⚠ 敌军同步：精英获得能量护盾强化' },
    { id: 'gold_collector', name: '黄金收藏家', en: 'GOLD HUNTER', glyph: '金', tier: 'common', tierLabel: '普通', desc: '勋章连击保持 +60%、价值 +25%、磁吸范围 +55%', stacks: 0, maxStacks: 3, evoLabel: '⚠ 敌军同步：更大概率刷出双联精英' },
  ];
  let uiShown = false;
  let uiRed = false;
  for (let i = 0; i < picks.length; i++) {
    await page.evaluate((choice) => {
      const gs = window.__karmanGame.scene.getScene('GameScene');
      gs.modalOpen = false;
      if (gs.scene.isPaused()) gs.scene.resume();
      const payload = { actNumber: 2, overtimeLevel: 0, choices: [choice] };
      gs.pendingPerkChoices = payload;
      gs.modalOpen = true;
      gs.events.emit('kb:perk-choices', payload);
    }, picks[i]);
    await sleep(350);
    const dom = await page.evaluate(() => {
      const el = document.querySelector('.kb-perk-evo');
      const card = document.querySelector('.kb-perk-card');
      return { exists: !!el && !!card, text: el ? el.textContent : '', color: el ? getComputedStyle(el).color : '' };
    });
    if (i === 0) {
      uiShown = dom.exists && dom.text.includes('敌军同步');
      uiRed = dom.exists && /255,\s*9\d|255,\s*10\d|ff5a6a/i.test(dom.color);
    }
    await page.click(`.kb-perk-card[data-perk="${picks[i].id}"]`);
    await sleep(350);
  }
  check('evo: 选卡弹窗底部红字「⚠ 敌军同步：…」', uiShown && uiRed, `shown=${uiShown} red=${uiRed}`);

  const after = await page.evaluate(async () => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const d = gs.aiDirector;
    if (gs.scene.isPaused()) gs.scene.resume();
    d.onActStart(1, 0);
    gs.clearRemainingEnemies();
    const e1 = gs.spawnEnemy('scout', 120, -200, { speedY: 1 });
    const hp1 = e1 ? e1.maxHp : 0;
    if (e1) e1.takeDamage(99999, 0, 0);
    gs.clearRemainingEnemies();
    gs.lastHudSig = '';
    gs.emitHud?.(true);
    await new Promise((r) => setTimeout(r, 250));
    const hud = gs.scene.get('HUDScene');
    return {
      evoLevel: d.evoLevel,
      evoLabel: d.evoLabel,
      evoHpMult: d.evoHpMult,
      evoShieldChance: d.evoEliteShieldChance,
      evoRushMult: d.evoRushMult,
      modsHp: d.modifiers.enemyHpMult,
      shieldChance: d.enemyEliteShieldChance(),
      scoutHp: hp1,
      weaponDamageMult: gs.perks.effects.weaponDamageMult,
      critChance: gs.perks.effects.critChance,
      dmgStacks: gs.perks.stacksOf('dmg_up'),
      autoShieldCd: gs.perks.effects.autoShieldCooldownMs,
      actLabel: hud && hud.actLabelText ? hud.actLabelText.text : '',
    };
  });
  check('evo: 3 次选卡后 EVO 等级上升', after.evoLevel >= 1, `level=${after.evoLevel} (${after.evoLabel})`);
  check('evo: 敌军 HP 倍率上升 (装甲桶)', after.evoHpMult > 1.05 && after.modsHp > base.modsHp * 1.05,
    `evoHpMult=${after.evoHpMult.toFixed(3)} modsHp ${base.modsHp.toFixed(3)}->${after.modsHp.toFixed(3)}`);
  check('evo: 新生成敌机 HP 真实上升', after.scoutHp > base.scoutHp * 1.05, `scoutHp ${base.scoutHp}->${after.scoutHp}`);
  check('evo: 精英护盾概率上升', after.shieldChance > base.shieldChance + 0.05, `${(base.shieldChance * 100).toFixed(1)}% -> ${(after.shieldChance * 100).toFixed(1)}%`);
  check('evo: 突袭倍率上升', after.evoRushMult > 1.05, `rushMult=${after.evoRushMult.toFixed(3)}`);
  check('evo: HUD 显示 EVO 等级', /EVO\s+(I|II|III|IV|V)/.test(after.actLabel), `actLabel="${after.actLabel}"`);

  // Card nerf verification + HARD auto_shield cap 1.
  check('perk: 主武器增幅 +10%/上限3', Math.abs(after.weaponDamageMult - 1.10) < 0.001 && after.dmgStacks === 1, `dmgMult=${after.weaponDamageMult.toFixed(3)}`);
  check('perk: 暴击芯片 +8%', Math.abs(after.critChance - 0.08) < 0.001, `crit=${after.critChance.toFixed(3)}`);
  const cap = await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const a = gs.perks.add('auto_shield');
    const b = gs.perks.add('auto_shield');
    return { a, b, stacks: gs.perks.stacksOf('auto_shield'), cd: gs.perks.effects.autoShieldCooldownMs };
  });
  check('perk: 自动护盾冷却 75s', cap.cd === 75000, `cd=${cap.cd}ms`);
  check('perk: HARD 自动护盾上限 1 层', cap.a === true && cap.b === false && cap.stacks === 1, JSON.stringify(cap));
}

/* ================================================================ */
/*  Group 4: AFK Kill Test (HARD, weak + strong loadouts)           */
/* ================================================================ */
async function runAfkCase(browser, base, strong) {
  const tag = strong ? 'AFK-strong' : 'AFK-weak';
  const errors = [];
  const page = await bootPage(browser, base, 0, errors, tag);
  try {
    const booted = await waitGame(page);
    check(`${tag}: GameScene booted`, booted);
    if (!booted) return null;
    await page.evaluate((isStrong) => {
      const gs = window.__karmanGame.scene.getScene('GameScene');
      gs.run.reviveUsed = true; // bypass checkpoint revive modal: death = GameOver
      gs.skipPreferencePrompt = true;
      if (isStrong) {
        gs.player.weaponLevel = 6;
        gs.player.awakenTier = 3;
        for (const id of ['dmg_up', 'dmg_up', 'dmg_up', 'fire_rate', 'crit_chip']) gs.perks.add(id);
      }
      gs.__afk = { t0: -1, startLives: gs.run.lives, lockAt: 0, hitAt: 0, deadAt: 0 };
    }, strong);

    // Stage openings have a quiet scouting window (~49s on stage 01) before the
    // first enemy arrives; the 25s AFK clock starts the moment combat begins.
    const bootWait = Date.now();
    let combatStarted = false;
    while (Date.now() - bootWait < 75000) {
      await sleep(500);
      const en = await page.evaluate(() => {
        const gs = window.__karmanGame.scene.getScene('GameScene');
        return gs.activeEnemyCount() + (gs.boss.active ? 1 : 0) + (gs.miniBoss.active ? 1 : 0);
      }).catch(() => 0);
      if (en > 0) { combatStarted = true; break; }
    }
    check(`${tag}: 敌机进入战场(战斗开始)`, combatStarted);
    if (!combatStarted) return null;
    const startLives = await page.evaluate(() => {
      const gs = window.__karmanGame.scene.getScene('GameScene');
      // Simulation clock: run.timeMs accumulates the (clamped) game delta, so it
      // tracks real in-game seconds even when headless rendering runs below 60fps.
      gs.__afk.t0 = gs.run.timeMs;
      gs.__afk.startLives = gs.run.lives;
      return gs.run.lives;
    });

    let snap = { t: 0, lockCount: 0, lockOn: false, lives: startLives, gameOver: false, dead: false };
    let lockAt = 0, hitAt = 0, deadAt = 0;
    const wallStart = Date.now();
    while (Date.now() - wallStart < 240000) {
      await sleep(400);
      snap = await page.evaluate(() => {
        const gs = window.__karmanGame.scene.getScene('GameScene');
        const d = gs.aiDirector;
        return {
          t: (gs.run.timeMs - gs.__afk.t0) / 1000,
          lockCount: d.lockOnTriggerCount,
          lockOn: d.lockOnActive,
          lives: gs.run.lives,
          gameOver: !!gs.run.gameOver,
          dead: !!gs.player.dead,
        };
      }).catch(() => snap);
      if (!lockAt && snap.lockCount > 0) lockAt = snap.t;
      if (!hitAt && snap.lives < startLives) hitAt = snap.t;
      if (!deadAt && (snap.gameOver || snap.lives <= 0)) deadAt = snap.t;
      if (snap.gameOver && deadAt) break;
      if (snap.t > 27) break;
    }
    check(`${tag}: 25s 内触发 LOCK_ON 点名`, lockAt > 0 && lockAt <= 25, `first lock at ${lockAt.toFixed(1)}s (triggers=${snap.lockCount})`);
    check(`${tag}: 持续受击真实掉血`, hitAt > 0 && hitAt <= 25, `first hit at ${hitAt.toFixed(1)}s, lives ${startLives}->${snap.lives}`);
    check(`${tag}: 25s 内阵亡 GameOver`, deadAt > 0 && deadAt <= 25 && snap.gameOver, `dead at ${deadAt.toFixed(1)}s, gameOver=${snap.gameOver}`);
    check(`${tag}: zero console errors`, errors.length === 0, errors.slice(0, 3).join(' || '));
    return { lockAt, hitAt, deadAt };
  } finally {
    await page.close();
  }
}

/* ================================================================ */
/*  Group 5: micro-dodge / hit calibration sanity (HARD)            */
/* ================================================================ */
async function runCalibrationGroup(page) {
  const r = await page.evaluate(async () => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const P = gs.player;
    gs.clearEnemyBulletsToSparks();
    gs.clearRemainingEnemies();
    await new Promise((r) => setTimeout(r, 60));
    // ringGap 58° at aim angle 90° (straight down) must leave the gap empty.
    gs.enemyRing(270, 320, 18, 120, 0, false, 90, 58);
    await new Promise((r) => setTimeout(r, 50));
    const bullets = gs.enemyBullets.getChildren().filter((b) => b.active);
    let inGap = 0;
    for (const b of bullets) {
      const ang = (Math.atan2(b.body.velocity.y, b.body.velocity.x) * 180) / Math.PI;
      let d = ((ang - 90 + 540) % 360) - 180;
      if (Math.abs(d) < 28) inGap += 1;
    }
    const ring = { total: bullets.length, inGap };
    gs.clearEnemyBulletsToSparks();

    // Hit-radius calibration: bullet 0.90 x core; player core 7.0 in HARD.
    const nb = gs.enemyShot(100, 100, 0, 10, false);
    const hb = gs.enemyShot(100, 100, 0, 10, true);
    const calib = {
      normalRadius: nb ? Number(nb.radius.toFixed(2)) : 0,
      heavyRadius: hb ? Number(hb.radius.toFixed(2)) : 0,
      playerCore: P.coreRadius,
      bodyRadius: Number(P.body.halfWidth),
      normalWorld: nb ? nb.body.halfWidth : 0,
      heavyWorld: hb ? hb.body.halfWidth : 0,
    };
    gs.clearEnemyBulletsToSparks();

    // No ghost hitbox: engine-truth body centers must coincide with sprite centers,
    // and the world-space circle radius must equal the tuned radius. Wait one
    // physics step so the body has synced to the sprite transform (steady state).
    await new Promise((r) => setTimeout(r, 180));
    const align = {
      playerDx: Number(Math.abs(P.body.center.x - P.x).toFixed(2)),
      playerDy: Number(Math.abs(P.body.center.y - P.y).toFixed(2)),
    };
    const tb = gs.enemyShot(200, 200, 0, 10, false);
    if (tb) {
      await new Promise((r) => setTimeout(r, 180));
      align.bulletDx = Number(Math.abs(tb.body.center.x - tb.x).toFixed(2));
      align.bulletDy = Number(Math.abs(tb.body.center.y - tb.y).toFixed(2));
    }
    gs.clearEnemyBulletsToSparks();
    return { ring, calib, align };
  });
  check('micro: HARD ringGap 58° 安全缺口真实存在', r.ring.total > 8 && r.ring.inGap === 0, `ring=${r.ring.total} bullets, inGap=${r.ring.inGap}`);
  check('calib: 敌弹判定 = 白芯 × 0.90（世界半径）', Math.abs(r.calib.normalRadius - 5.04) < 0.05 && Math.abs(r.calib.heavyRadius - 7.65) < 0.05
    && r.calib.normalWorld === 5 && r.calib.heavyWorld === 8,
    `radius prop normal=${r.calib.normalRadius} heavy=${r.calib.heavyRadius} | world halfWidth normal=${r.calib.normalWorld} heavy=${r.calib.heavyWorld}`);
  check('calib: HARD 玩家核心 7.0px（世界半径）', Math.abs(r.calib.playerCore - 7.0) < 0.01 && r.calib.bodyRadius === 7, `core=${r.calib.playerCore} worldHalfWidth=${r.calib.bodyRadius}`);
  check('calib: 碰撞圈无偏移(幽灵圈)', r.align.playerDx < 1.5 && r.align.playerDy < 1.5 && (r.align.bulletDx ?? 0) < 2 && (r.align.bulletDy ?? 0) < 2, JSON.stringify(r.align));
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
    // Shared page for groups 1-3 + 5 (HARD, stage 0)
    const errors = [];
    const page = await bootPage(browser, base, 0, errors, 'main');
    const booted = await waitGame(page);
    check('main: GameScene booted (HARD)', booted);
    if (booted) {
      await page.evaluate(() => {
        const gs = window.__karmanGame.scene.getScene('GameScene');
        gs.run.reviveUsed = true;
        gs.skipPreferencePrompt = true;
      });
      await sleep(800);
      await runCollisionGroup(page);
      await runLootGroup(page);
      await runEvoGroup(page);
      await runCalibrationGroup(page);
      check('main: zero console errors', errors.length === 0, errors.slice(0, 3).join(' || '));
    }
    await page.close();

    // AFK kill tests (fresh pages)
    const weak = await runAfkCase(browser, base, false);
    const strong = await runAfkCase(browser, base, true);
    console.log('\n=== AFK survival report ===');
    console.log(`weak  : lock@${weak ? weak.lockAt.toFixed(1) : '-'}s  hit@${weak ? weak.hitAt.toFixed(1) : '-'}s  dead@${weak ? weak.deadAt.toFixed(1) : '-'}s`);
    console.log(`strong: lock@${strong ? strong.lockAt.toFixed(1) : '-'}s  hit@${strong ? strong.hitAt.toFixed(1) : '-'}s  dead@${strong ? strong.deadAt.toFixed(1) : '-'}s`);
  } finally {
    await browser.close();
    server.httpServer.close();
  }
  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed.`);
}

main().catch((err) => {
  console.error(`qa_balance_v19 failed: ${err?.stack || err}`);
  process.exitCode = 1;
});
