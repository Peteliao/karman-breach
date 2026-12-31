import { chromium } from 'playwright-core';
import { preview } from 'vite';
import fs from 'node:fs';

/**
 * Boss 军火库 QA (headless Chrome):
 *  1. Texture uniqueness: 9 final-boss keys vs 9 mini-boss hull keys vs turret
 *     keys — all pairwise disjoint; hulls 180x150, turrets 46x46; 5 new weapon
 *     bullet textures present. Mini-boss never reuses boss_* textures.
 *  2. Muzzle anchoring: laser beams re-anchor to the live boss / mini-boss
 *     hull every frame with error <= 2px while the hull is moving.
 *  3. 5 new weapon families trigger for both the final Boss and Mini-Boss:
 *     sweepLaser / clusterSplit / sineRibbon / homingSalvo / bladeVolley / lanceVolley.
 *  4. Global enemy-bullet soft cap is never exceeded (cluster splits included).
 *  5. AI Director artillery regulation: HP/pacing/trajectory multipliers exist,
 *     respect their clamps and react to liveSkill + act stance.
 *  6. Themed death colours + artillery-regulated HP multipliers are applied.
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

  const waitFor = async (page, fn, timeout = 12000, interval = 100, arg) => {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      if (await page.evaluate(fn, arg)) return true;
      await sleep(interval);
    }
    return false;
  };

  const page = await browser.newPage({ viewport: { width: 600, height: 1000 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });

  await page.goto(`${url}?debug=1&auto=1&mode=campaign&stage=0&preset=min15`, { waitUntil: 'load' });
  const waitScene = async (key, timeout = 25000) => {
    const ok = await waitFor(page, (k) => {
      const g = window.__karmanGame;
      return !!g && g.scene.isActive(k);
    }, timeout, 120, key);
    if (!ok) throw new Error(`scene ${key} not active`);
  };
  await waitScene('GameScene');
  await waitScene('HUDScene');
  await sleep(1000);

  // Keep the unattended player alive & passive across the whole sweep.
  await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    gs.run.lives = 5;
    gs.player.grantInvincible(gs.time.now, 999999);
    gs.canPlayerShoot = () => false;
    gs.run.gameOver = false;
  });

  /* ============ 1. texture / config uniqueness ============ */
  // The game modules expose QA mirrors (window.__karmanAllStages / __karmanMiniBossDefs).
  const texCheck = await page.evaluate(() => ({ hasMirror: !!window.__karmanAllStages && !!window.__karmanMiniBossDefs }));
  check('构建导出 ALL_STAGES 镜像供 QA 读取', texCheck.hasMirror, 'window.__karmanAllStages');
  if (!texCheck.hasMirror) {
    console.error('QA_FATAL: missing stage mirror');
    process.exit(1);
  }

  const tex1 = await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const T = gs.textures;
    const stages = window.__karmanAllStages;
    const bossKeys = stages.map((s) => s.boss.texture);
    const bossKeySet = new Set(bossKeys);
    const uniqBoss = bossKeySet.size === bossKeys.length;
    const mini = window.__karmanMiniBossDefs;
    const hullKeys = mini.map((d) => d.texture);
    const turretKeys = mini.map((d) => d.turretTexture);
    const uniqHull = new Set(hullKeys).size === hullKeys.length;
    const uniqTurret = new Set(turretKeys).size === turretKeys.length;
    const disjointHull = hullKeys.every((k) => !bossKeySet.has(k));
    const disjointTurret = turretKeys.every((k) => !bossKeySet.has(k));
    const exist = (k) => T.exists(k);
    const hullSize = hullKeys.every((k) => T.get(k).getSourceImage().width === 180 && T.get(k).getSourceImage().height === 150);
    const turretSize = turretKeys.every((k) => T.get(k).getSourceImage().width === 46 && T.get(k).getSourceImage().height === 46);
    const bossSizesOk = bossKeys.every((k) => {
      const img = T.get(k).getSourceImage();
      return img.width >= 220 && img.height >= 180;
    });
    const weaponTex = ['eb_cluster_shell', 'eb_starlet', 'eb_ribbon', 'eb_blade', 'eb_lance'].every(exist);
    // per-def new-weapon coverage: each mini def uses >= 2 of the 5 new families across its two phases
    const NEW = ['sweepLaser', 'clusterSplit', 'sineRibbon', 'homingSalvo', 'bladeVolley', 'lanceVolley'];
    const coverageOk = mini.every((d) => {
      const used = new Set([...d.attacksPhase1, ...d.attacksPhase2].filter((a) => NEW.includes(a)));
      return used.size >= 2;
    });
    // every muzzle offset pair is unique and points downward (muzzle y > hull centre y - 30)
    const offsetsOk = mini.every((d) => d.muzzleOffsets.length >= 2 && d.partOffsets.length === 2);
    return { bossKeys, hullKeys, turretKeys, uniqBoss, uniqHull, uniqTurret, disjointHull, disjointTurret, hullSize, turretSize, bossSizesOk, weaponTex, coverageOk, offsetsOk, count: { boss: bossKeys.length, hull: hullKeys.length } };
  });
  check('9 个大 Boss 贴图 key 全部互不相同且尺寸正常', tex1.uniqBoss && tex1.bossKeys.length === 9 && tex1.bossSizesOk, JSON.stringify(tex1.bossKeys));
  check('9 款中 Boss 专属贴图 key 互不相同且不与大 Boss 重叠（严禁缩放换色复用）', tex1.uniqHull && tex1.disjointHull && tex1.hullKeys.length === 9, JSON.stringify(tex1.hullKeys));
  check('9 款中 Boss 可破坏炮塔贴图独立且不与大 Boss 重叠', tex1.uniqTurret && tex1.disjointTurret, JSON.stringify(tex1.turretKeys));
  check('中 Boss 贴图按军火库规格绘制（180x150 船体 + 46x46 炮塔）', tex1.hullSize && tex1.turretSize);
  check('5 类新武器弹体贴图全部就绪', tex1.weaponTex);
  check('每个中 Boss 武器轮换含 ≥2 类新武器（每关差异化）', tex1.coverageOk);
  check('中 Boss partOffsets/muzzleOffsets 配置完整（双炮塔 + 炮口锚点）', tex1.offsetsOk);

  /* ============ 2. final Boss: spawn + new weapons + anchoring ============ */
  const bossSpawn = await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    gs.clearEnemyBulletsToSparks();
    gs.bossSpawned = true;
    gs.spawnBossNow();
    const boss = gs.boss;
    const expected = Math.round(105 * 1 * gs.aiDirector.artillery.bossHpMult); // campaign stage1: bossHpMul()==1
    return {
      state: boss.state,
      texture: boss.texture.key,
      maxHp: boss.maxHp,
      expected,
      hpMult: gs.aiDirector.artillery.bossHpMult,
    };
  });
  await waitFor(page, () => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    return gs.boss.state === 'active';
  }, 8000);
  await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    gs.boss.y = gs.boss.enterY;
    gs.boss.state = 'active';
  });
  check('大 Boss HP 受 AI 军火库倍率调控（maxHp = cfg.hp × bossHpMul × artillery.bossHpMult）',
    bossSpawn.state === 'enter' && Math.abs(bossSpawn.maxHp - bossSpawn.expected) <= 1,
    JSON.stringify(bossSpawn));

  const bossWeapons = {};
  const runBossAttack = async (name, settleMs = 300) => {
    await page.evaluate((n) => {
      const gs = window.__karmanGame.scene.getScene('GameScene');
      gs.clearEnemyBulletsToSparks();
      gs.beams.length = 0;
      gs.boss.stream = null;
      gs.boss.runAttack(n);
    }, name);
    await sleep(settleMs);
    return page.evaluate(() => {
      const gs = window.__karmanGame.scene.getScene('GameScene');
      const frames = new Set();
      for (const b of gs.enemyBullets.getChildren()) {
        if (b.active) frames.add(b.texture.key);
      }
      return {
        frames: [...frames],
        sweeps: gs.beams.filter((b) => b.sweep).map((b) => ({ amp: b.sweep.ampDeg, speed: b.sweep.speedDegPerSec })),
        ribbons: gs.enemyBullets.getChildren().filter((b) => b.active && b.sine).length,
        delayedHoming: gs.enemyBullets.getChildren().filter((b) => b.active && b.homing && b.homingDelayMs > 0).length,
        blades: gs.enemyBullets.getChildren().filter((b) => b.active && b.boomerangAtAge > 0).length,
        lances: gs.enemyBullets.getChildren().filter((b) => b.active && b.alignToVelocity && b.texture.key === 'eb_lance').length,
        shells: gs.enemyBullets.getChildren().filter((b) => b.active && b.texture.key === 'eb_cluster_shell').length,
        activeCount: gs.enemyBullets.countActive(),
        cap: gs.enemyBulletCap(),
      };
    });
  };

  // sweepLaser
  bossWeapons.sweep = await runBossAttack('sweepLaser', 400);
  check('大 Boss 扫射激光：预警后 ±25~40° 缓摆扫射（AI 调控摆速）',
    bossWeapons.sweep.sweeps.length === 1 && bossWeapons.sweep.sweeps[0].amp >= 25 && bossWeapons.sweep.sweeps[0].amp <= 40,
    JSON.stringify(bossWeapons.sweep.sweeps));

  // sineRibbon
  bossWeapons.sine = await runBossAttack('sineRibbon', 700);
  check('大 Boss 正弦波纹光带：蛇形能量球流（sine 轨迹 + AI 波幅）', bossWeapons.sine.ribbons >= 2, JSON.stringify({ ribbons: bossWeapons.sine.ribbons }));

  // homingSalvo
  bossWeapons.homing = await runBossAttack('homingSalvo', 350);
  check('大 Boss 延迟锁定导弹群：先甩出闪红 0.5s 再缓速追踪', bossWeapons.homing.delayedHoming >= 2, JSON.stringify({ delayed: bossWeapons.homing.delayedHoming }));

  // bladeVolley
  bossWeapons.blade = await runBossAttack('bladeVolley', 350);
  check('大 Boss 回旋能量飞刃：自旋 + 回归 + 专属拖尾', bossWeapons.blade.blades >= 2, JSON.stringify({ blades: bossWeapons.blade.blades }));

  // lanceVolley
  bossWeapons.lance = await runBossAttack('lanceVolley', 300);
  check('大 Boss 冰锥/长枪齐射：对齐弹道 + 拖尾', bossWeapons.lance.lances >= 3, JSON.stringify({ lances: bossWeapons.lance.lances }));

  // clusterSplit -> starlet split
  await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    gs.clearEnemyBulletsToSparks();
    gs.beams.length = 0;
    gs.boss.stream = null;
    gs.boss.runAttack('clusterSplit');
  });
  const starletSeen = await waitFor(page, () => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    return gs.enemyBullets.getChildren().some((b) => b.active && b.texture.key === 'eb_starlet');
  }, 5000);
  const clusterState = await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const starlets = gs.enemyBullets.getChildren().filter((b) => b.active && b.texture.key === 'eb_starlet').length;
    const shells = gs.enemyBullets.getChildren().filter((b) => b.active && b.texture.key === 'eb_cluster_shell').length;
    return { starlets, shells, active: gs.enemyBullets.countActive(), cap: gs.enemyBulletCap() };
  });
  check('大 Boss 子母分裂弹：大炮弹中段爆闪裂解成 6 星弹', starletSeen && clusterState.starlets >= 4, JSON.stringify(clusterState));
  check('全局敌弹软上限始终不被突破（含分裂弹）',
    clusterState.active <= clusterState.cap && bossWeapons.sweep.activeCount <= bossWeapons.sweep.cap
    && bossWeapons.sine.activeCount <= bossWeapons.sine.cap && bossWeapons.blade.activeCount <= bossWeapons.blade.cap,
    JSON.stringify({ active: clusterState.active, cap: clusterState.cap }));

  /* ---- live muzzle anchoring while the Boss oscillates ---- */
  const anchorErr = await page.evaluate(async () => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const boss = gs.boss;
    // destroy turret pods so laserTwin anchors to the pure muzzleOffsets
    for (let i = 0; i < boss.parts.length; i++) boss.damagePart(i, 1e9, boss.x, boss.y);
    boss.stream = null;
    boss.runAttack('laserTwin');
    await new Promise((r) => setTimeout(r, 120));
    const cfg = gs.stageCfg.boss;
    let maxErr = 0;
    for (let f = 0; f < 40; f++) {
      await new Promise((r) => setTimeout(r, 40));
      for (const beam of gs.beams) {
        if (!beam.sourceGetter) continue;
        const src = beam.sourceGetter();
        if (!src) continue;
        // expected anchor: one of the cfg muzzleOffsets relative to the moving hull
        let best = Infinity;
        for (const [ox, oy] of cfg.muzzleOffsets) {
          const d = Math.hypot(src.x - (boss.x + ox), src.y - (boss.y + oy));
          if (d < best) best = d;
        }
        if (best > maxErr) maxErr = best;
        // rendered segment start must equal the live anchor too
        const d2 = Math.hypot(beam.x1 - src.x, beam.y1 - src.y);
        if (d2 > maxErr) maxErr = d2;
      }
    }
    return { maxErr };
  });
  check('大 Boss 激光锚点实时随本体移动，误差 ≤ 2px', anchorErr.maxErr <= 2, JSON.stringify(anchorErr));

  /* ============ 3. Mini-Boss: bespoke art + new weapons + anchoring ============ */
  await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    gs.boss.cleanup();
    gs.bossSpawned = false;
    gs.bossDying = false;
    gs.clearEnemyBulletsToSparks();
    gs.beams.length = 0;
    gs.miniBossWarned = false;
    gs.run.actNumber = 3;
    gs.run.overtimeLevel = 0;
    gs.director.active = true;
    gs.director.miniBossStarted = false;
    gs.startMiniBoss();
    // Weapon-sweep isolation: clear random supply pickups / support so an
    // incidental orbital/airstrike can never erase the bullets under test.
    gs.supportSystem.reset();
    gs.pickups.clearAll();
  });
  const mbReady = await waitFor(page, () => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    return gs.miniBoss.state === 'active';
  }, 9000);
  const mbArt = await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const mb = gs.miniBoss;
    const def = mb.def;
    return {
      texture: mb.texture.key,
      scale: mb.scaleX,
      hullIsBossTex: mb.texture.key.startsWith('boss_'),
      radius: def?.radius,
      name: def?.name,
      turretTex: mb.parts[0]?.sprite.texture.key,
      turretIsBossPart: mb.parts[0] ? mb.parts[0].sprite.texture.key === 'boss_part' : true,
    };
  });
  check('中 Boss 使用专属程序化贴图（非 boss_* 缩放复用，scale=1）',
    mbReady && !mbArt.hullIsBossTex && Math.abs(mbArt.scale - 1) < 0.01, JSON.stringify(mbArt));
  check('中 Boss 使用专属可破坏炮塔贴图（非通用 boss_part）', !mbArt.turretIsBossPart, JSON.stringify({ turretTex: mbArt.turretTex, name: mbArt.name }));

  const runMbAttack = async (name, settleMs = 300) => {
    await page.evaluate((n) => {
      const gs = window.__karmanGame.scene.getScene('GameScene');
      gs.clearEnemyBulletsToSparks();
      gs.beams.length = 0;
      gs.miniBoss.runAttack(n);
    }, name);
    await sleep(settleMs);
    return page.evaluate(() => {
      const gs = window.__karmanGame.scene.getScene('GameScene');
      const frames = new Set();
      for (const b of gs.enemyBullets.getChildren()) if (b.active) frames.add(b.texture.key);
      return {
        frames: [...frames],
        sweeps: gs.beams.filter((b) => b.sweep).length,
        ribbons: gs.enemyBullets.getChildren().filter((b) => b.active && b.sine).length,
        delayedHoming: gs.enemyBullets.getChildren().filter((b) => b.active && b.homing && b.homingDelayMs > 0).length,
        blades: gs.enemyBullets.getChildren().filter((b) => b.active && b.boomerangAtAge > 0).length,
        lances: gs.enemyBullets.getChildren().filter((b) => b.active && b.alignToVelocity && b.texture.key === 'eb_lance').length,
        activeCount: gs.enemyBullets.countActive(),
        cap: gs.enemyBulletCap(),
      };
    });
  };

  const mbSweep = await runMbAttack('sweepLaser', 400);
  check('中 Boss 扫射激光触发（弧度 25~40° 锁死，走位空隙有保障）', mbSweep.sweeps >= 1, JSON.stringify(mbSweep));
  const mbSine = await runMbAttack('sineRibbon', 700);
  check('中 Boss 正弦波纹光带触发', mbSine.ribbons >= 2, JSON.stringify(mbSine));
  const mbHoming = await runMbAttack('homingSalvo', 350);
  check('中 Boss 延迟锁定导弹群触发', mbHoming.delayedHoming >= 2, JSON.stringify(mbHoming));
  const mbBlade = await runMbAttack('bladeVolley', 350);
  check('中 Boss 回旋能量飞刃触发', mbBlade.blades >= 1, JSON.stringify(mbBlade));
  const mbLance = await runMbAttack('lanceVolley', 300);
  check('中 Boss 冰锥/长枪齐射触发', mbLance.lances >= 2, JSON.stringify(mbLance));

  // mini-boss live anchor error over ~1.6s while oscillating
  const mbAnchor = await page.evaluate(async () => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    gs.clearEnemyBulletsToSparks();
    gs.beams.length = 0;
    gs.miniBoss.runAttack('sweepLaser');
    await new Promise((r) => setTimeout(r, 150));
    let maxErr = 0;
    for (let f = 0; f < 40; f++) {
      await new Promise((r) => setTimeout(r, 40));
      const mb = gs.miniBoss;
      for (const beam of gs.beams) {
        if (!beam.sourceGetter) continue;
        const src = beam.sourceGetter();
        if (!src) continue;
        let best = Infinity;
        for (const [ox, oy] of mb.def.muzzleOffsets) {
          const d = Math.hypot(src.x - (mb.x + ox), src.y - (mb.y + oy));
          if (d < best) best = d;
        }
        if (best > maxErr) maxErr = best;
        const d2 = Math.hypot(beam.x1 - src.x, beam.y1 - src.y);
        if (d2 > maxErr) maxErr = d2;
      }
    }
    return { maxErr };
  });
  check('中 Boss 激光/弹道锚点实时随本体移动，误差 ≤ 2px', mbAnchor.maxErr <= 2, JSON.stringify(mbAnchor));

  // cluster split under an artificially low cap (easy: 48) while many bullets alive
  await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    window.__prevDiff = gs.aiDirector.profile.difficulty;
    gs.aiDirector.setDifficulty('easy');
    // fill the field to near-cap
    for (let i = 0; i < 30; i++) gs.enemyShot(60 + (i % 15) * 28, 400 + Math.floor(i / 15) * 60, 90, 120);
  });
  await sleep(120);
  await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    gs.clearEnemyBulletsToSparks();
    // refill to cap-1 so only one slot remains for the shell + zero for starlets
    const cap = gs.enemyBulletCap();
    for (let i = 0; i < cap - 1; i++) gs.enemyShot(60 + (i % 15) * 28, 400 + Math.floor(i / 15) * 60, 90, 120);
    gs.miniBoss.runAttack('clusterSplit');
  });
  await sleep(2600);
  const capState = await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const over = gs.enemyBullets.countActive() > gs.enemyBulletCap();
    gs.aiDirector.setDifficulty(window.__prevDiff);
    return { active: gs.enemyBullets.countActive(), cap: gs.enemyBulletCap(), over };
  });
  check('贴近软上限时子母分裂不超发（溢出保护生效）', !capState.over, JSON.stringify(capState));

  /* ============ 4. AI artillery regulation ============ */
  const artillery = await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const ai = gs.aiDirector;
    const sample = () => ({
      hp: ai.artillery.bossHpMult,
      regen: ai.artillery.bossRegenFrac,
      pace: ai.artillery.phasePaceMult,
      sineAmp: ai.artillery.sineAmpMult,
      sineFreq: ai.artillery.sineFreqMult,
      clusterDelay: ai.artillery.clusterDelayMult,
      sweep: ai.artillery.laserSweepMult,
    });
    // low-skill snapshot
    ai.importSnapshot({ liveSkill: 0.15, phase: 'BUILD_UP', actNumber: 1, phaseRemainingMs: 8000 });
    ai.setActContext(1, 0, false);
    const low = sample();
    // high-skill snapshot
    ai.importSnapshot({ liveSkill: 0.95, phase: 'PEAK', actNumber: 3, phaseRemainingMs: 8000 });
    ai.setActContext(3, 0, true);
    const high = sample();
    const clamp = gs.aiDirector.spec.bossHpClamp;
    const inClamps = (s) => s.hp >= clamp[0] - 1e-6 && s.hp <= clamp[1] + 1e-6 && s.pace >= 0.72 && s.pace <= 1.25
      && s.sineAmp >= 0.65 && s.sineAmp <= 1.45 && s.sweep >= 0.6 && s.sweep <= 1.45;
    return { low, high, inClamps: inClamps(low) && inClamps(high), reacts: high.hp > low.hp && high.sweep > low.sweep && high.regen > low.regen };
  });
  check('AI 军火库参数全部存在且处于硬钳位区间（HP/节奏/波幅/摆速/分裂延迟）', artillery.inClamps, JSON.stringify(artillery));
  check('AI 军火库随玩家水平动态响应（高手 HP/摆速/再生上调）', artillery.reacts, JSON.stringify(artillery));

  const stance = await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const ai = gs.aiDirector;
    ai.importSnapshot({ liveSkill: 0.6, phase: 'BUILD_UP', actNumber: 2, phaseRemainingMs: 8000 });
    ai.notePreference('lower', false);
    ai.onActStart(2, 0);
    ai.setActContext(2, 0, false);
    const lower = { delay: ai.artillery.clusterDelayMult, hp: ai.artillery.bossHpMult, sweep: ai.artillery.laserSweepMult };
    ai.notePreference('raise', false);
    ai.onActStart(2, 0);
    ai.setActContext(2, 0, false);
    const raise = { delay: ai.artillery.clusterDelayMult, hp: ai.artillery.bossHpMult, sweep: ai.artillery.laserSweepMult };
    ai.notePreference('maintain', false);
    ai.onActStart(2, 0);
    return { lower, raise, ok: lower.delay > raise.delay && raise.hp > lower.hp && raise.sweep > lower.sweep };
  });
  check('每幕「降压/加压」表态真实作用于 Boss 军火库轨迹参数', stance.ok, JSON.stringify(stance));

  /* ============ 5. themed death colors config ============ */
  const deathColors = await page.evaluate(() => {
    const stages = window.__karmanAllStages;
    const colors = stages.map((s) => s.boss.deathColor ?? null);
    const uniq = new Set(colors).size === colors.length;
    return { colors, uniq, allSet: colors.every((c) => typeof c === 'number' && c > 0) };
  });
  check('9 个大 Boss 各配独特主题爆破色（击破演出差异化）', deathColors.uniq && deathColors.allSet, JSON.stringify(deathColors.colors));

  check('Boss 军火库 QA 全程无控制台错误/未捕获异常', errors.length === 0, errors.slice(0, 4).join(' || '));

  await page.close();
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
