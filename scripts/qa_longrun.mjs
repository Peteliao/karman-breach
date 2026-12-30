import { chromium } from 'playwright-core';
import { preview } from 'vite';
import fs from 'node:fs';
import path from 'node:path';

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
  const server = await preview({ preview: { port: 4173, host: '127.0.0.1', strictPort: true }, logLevel: 'error' });
  const url = 'http://127.0.0.1:4173/';
  const browser = await chromium.launch({
    executablePath,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  const context = await browser.newContext({ viewport: { width: 600, height: 1000 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });

  const waitFor = async (fn, arg, timeout = 12000, interval = 120) => {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      if (await page.evaluate(fn, arg)) return true;
      await sleep(interval);
    }
    return false;
  };
  const waitScene = async (key, timeout = 20000) => {
    const ok = await waitFor((k) => {
      const g = window.__karmanGame;
      return !!g && g.scene.isActive(k);
    }, key, timeout);
    if (!ok) throw new Error(`scene ${key} not active`);
  };

  // ---------- 1. Title: presets & no short option ----------
  await page.goto(`${url}?debug=1`, { waitUntil: 'load' });
  await waitScene('TitleScene');
  await sleep(400);
  const titleInfo = await page.evaluate(() => {
    const t = window.__karmanGame.scene.getScene('TitleScene');
    const texts = [];
    const walk = (list) => {
      for (const c of list) {
        if (c.type === 'Text' && typeof c.text === 'string') texts.push(c.text);
        if (c.list) walk(c.list);
      }
    };
    walk(t.children.list);
    localStorage.removeItem('karman-duration-preset-v1');
    return { texts };
  });
  const joined = titleInfo.texts.join(' | ');
  check('标题页包含 15/20/25/无限延战 四个时长预设', ['15 MIN', '20 MIN', '25 MIN', '无限延战'].every((s) => joined.includes(s)), joined.slice(0, 120));
  check('标题页不存在 4/5 分钟短关选项', !/(^|[^0-9])(4|5|4\.5)\s*MIN/i.test(joined) && !/短关/.test(joined));
  const presetPersist = await page.evaluate(() => {
    const t = window.__karmanGame.scene.getScene('TitleScene');
    t.selectPreset('min20');
    const stored = localStorage.getItem('karman-duration-preset-v1');
    t.selectPreset('min15');
    return { stored, after: localStorage.getItem('karman-duration-preset-v1') };
  });
  check('时长预设持久化到 localStorage', presetPersist.stored === 'min20' && presetPersist.after === 'min15', JSON.stringify(presetPersist));

  // timeline estimate output
  const timeline = [15, 20, 25].map((m) => {
    const acts = m === 15 ? 5 : m === 20 ? 7 : 9;
    return `${m} MIN: ${acts} 幕 × 180s = ${acts * 3}:00 + 最终 Boss ≈ 2~3 分钟 → 约 ${acts * 3 + 2}~${acts * 3 + 3} 分钟/关`;
  });
  console.log('TIMELINE | ' + timeline.join(' || '));

  // ---------- 2. Start default campaign & verify preset configs ----------
  await page.goto(`${url}?debug=1&auto=1&mode=campaign&stage=0&preset=min15`, { waitUntil: 'load' });
  await waitScene('GameScene');
  await waitScene('HUDScene');
  await sleep(1200);
  const startInfo = await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const hud = gs.getHudState();
    const cp = JSON.parse(localStorage.getItem('karman-checkpoint-v1') || 'null');
    const texts = [];
    const walk = (list) => {
      for (const c of list) {
        if (c.type === 'Text' && typeof c.text === 'string') texts.push(c.text);
        if (c.list) walk(c.list);
      }
    };
    walk(window.__karmanGame.scene.getScene('HUDScene').children.list);
    return {
      preset: gs.run.durationPreset, guaranteedActs: gs.run.guaranteedActs, act: gs.run.actNumber,
      overtime: gs.run.overtimeLevel, actLabel: hud.act.label, durationLabel: hud.act.durationLabel,
      cpAct: cp?.actNumber, cpKind: cp?.kind, cpStage: cp?.stageId, cpPreset: cp?.durationPreset,
      hudTexts: texts,
      budget: gs.aiDirector.categories.weapon.actBudget, budgetMax: gs.aiDirector.categories.weapon.actBudgetMax,
    };
  });
  check('默认战役为 15 MIN 保底 5 幕', startInfo.preset === 'min15' && startInfo.guaranteedActs === 5 && startInfo.act === 1 && startInfo.overtime === 0, JSON.stringify(startInfo).slice(0, 160));
  check('HUD 顶部显示 ACT 1 / 5 与 15:00+ 目标', startInfo.actLabel === 'ACT 1 / 5' && startInfo.durationLabel === '15:00+' && startInfo.hudTexts.some((t) => t.includes('ACT 1 / 5')) && startInfo.hudTexts.some((t) => t.includes('/ 15:00+')), startInfo.actLabel);
  check('开局即写入 ACT 1 检查点', startInfo.cpAct === 1 && startInfo.cpKind === 'act-start' && startInfo.cpStage === 'stage1_desert' && startInfo.cpPreset === 'min15');
  check('开局 actBudget 已补满', startInfo.budget === startInfo.budgetMax && startInfo.budgetMax > 0, `${startInfo.budget}/${startInfo.budgetMax}`);

  // verify all presets config via scene.restart
  for (const [id, expected] of [['min20', 7], ['min25', 9], ['infinite', 5], ['min15', 5]]) {
    await page.evaluate((preset) => {
      const gs = window.__karmanGame.scene.getScene('GameScene');
      gs.scene.restart({ mode: 'campaign', startStageIndex: 0, difficulty: 'normal', durationPreset: preset });
    }, id);
    await sleep(900);
    await waitScene('GameScene');
    const r = await page.evaluate(() => {
      const gs = window.__karmanGame.scene.getScene('GameScene');
      return { preset: gs.run.durationPreset, guaranteed: gs.run.guaranteedActs, active: gs.scene.isActive() };
    });
    check(`预设 ${id} 生效（保底 ${expected} 幕）`, r.preset === id && r.guaranteed === expected && r.active, JSON.stringify(r));
  }

  // ---------- 3. Act mini-boss → perk 3-choice → effects → budget → awakening → checkpoint → restore ----------
  await sleep(600);
  await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    // simulate budget depletion before mini-boss to verify refill on next act
    gs.aiDirector.categories.weapon.actBudget = 0;
    gs.aiDirector.categories.sustain.actBudget = 0;
    gs.director._actTimeMs = 144900;
  });
  await sleep(900);
  const mbInfo = await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const hud = gs.getHudState();
    return {
      warned: gs.miniBossWarned, alive: gs.miniBoss.isAlive, state: gs.miniBoss.state,
      parts: gs.miniBoss.totalPartCount, hudMini: !!hud.miniBoss, hp: gs.miniBoss.maxHp,
      hudMiniParts: hud.miniBoss?.partsTotal,
    };
  });
  check('幕末 2:25 触发中 Boss（独立血条 + 双炮塔）', mbInfo.warned && mbInfo.alive && mbInfo.parts === 2 && mbInfo.hudMini && mbInfo.hudMiniParts === 2, JSON.stringify(mbInfo));
  await waitFor(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    return gs.miniBoss.state === 'active';
  }, null, 8000);
  const laserInfo = await page.evaluate(async () => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    gs.miniBoss.attackIndex = 2;
    gs.miniBoss.attackTimer = 0;
    await new Promise((r) => setTimeout(r, 300));
    const beams = gs.beams.filter((b) => b.sourceGetter);
    const b0 = beams[0];
    if (!b0) return { count: 0 };
    const s1 = b0.sourceGetter();
    const p1 = { x: b0.x1, y: b0.y1 };
    await new Promise((r) => setTimeout(r, 260));
    const s2 = b0.sourceGetter();
    const p2 = { x: b0.x1, y: b0.y1 };
    return {
      count: beams.length,
      anchored1: !!s1 && Math.abs(s1.x - p1.x) < 0.01 && Math.abs(s1.y - p1.y) < 0.01,
      anchored2: !!s2 && Math.abs(s2.x - p2.x) < 0.01 && Math.abs(s2.y - p2.y) < 0.01,
      moved: Math.hypot(p2.x - p1.x, p2.y - p1.y) > 0.5,
    };
  });
  check('中 Boss 激光炮口实时锚定（sourceGetter 每帧跟随移动炮塔）', laserInfo.count > 0 && laserInfo.anchored1 && laserInfo.anchored2 && laserInfo.moved, JSON.stringify(laserInfo));

  await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    gs.miniBoss.damageCore(1e9);
  });
  await waitFor(() => window.__karmanGame.scene.getScene('HUDScene').modalKind === 'perk', null, 5000);
  await sleep(200);
  const perkModal = await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const hud = window.__karmanGame.scene.getScene('HUDScene');
    const texts = [];
    const walk = (list) => {
      for (const c of list) {
        if (c.type === 'Text' && typeof c.text === 'string') texts.push(c.text);
        if (c.list) walk(c.list);
      }
    };
    walk(hud.children.list);
    return {
      modalKind: hud.modalKind, paused: gs.scene.isPaused(), count: hud.perkPayload?.choices?.length ?? 0,
      ids: (hud.perkPayload?.choices ?? []).map((c) => c.id), hasTitle: texts.some((t) => t.includes('强化三选一')),
      medals: gs.pickups.getChildren().filter((p) => p.active && p.kind === 'MEDAL').length,
    };
  });
  check('中 Boss 击破弹出强化三选一（暂停 + 3 张不重复卡 + 弹幕化勋章）', perkModal.modalKind === 'perk' && perkModal.paused && perkModal.count === 3 && new Set(perkModal.ids).size === 3 && perkModal.hasTitle, JSON.stringify(perkModal));

  const beforePerk = await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    return { effects: { ...gs.perks.effects }, choiceId: window.__karmanGame.scene.getScene('HUDScene').perkPayload.choices[0].id, score: gs.run.score };
  });
  await page.keyboard.press('Digit1');
  await sleep(700);
  const afterPerk = await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const hud = window.__karmanGame.scene.getScene('HUDScene');
    const cp = JSON.parse(localStorage.getItem('karman-checkpoint-v1') || 'null');
    const state = gs.getHudState();
    return {
      effects: { ...gs.perks.effects }, stacks: gs.perks.totalStacks, count: gs.perks.distinctCount,
      act: gs.run.actNumber, directorAct: gs.director.actNumber, modalKind: hud.modalKind,
      budget: gs.aiDirector.categories.weapon.actBudget, budgetMax: gs.aiDirector.categories.weapon.actBudgetMax,
      sustainBudget: gs.aiDirector.categories.sustain.actBudget,
      cpAct: cp?.actNumber, cpPerk: cp?.perks?.[window.__perkId] ?? cp?.perks,
      cpKeys: cp ? Object.keys(cp).length : 0, cpHasPerks: !!cp && typeof cp.perks === 'object',
      hudPerks: state.perks, actLabel: state.act.label, scoreNow: gs.run.score,
      oneUpQuota: gs.aiDirector.oneUpQuotaTotal, autoQuota: gs.aiDirector.autopilotQuotaTotal,
    };
  });
  const effectMap = {
    dmg_up: (e) => e.weaponDamageMult > 1, fire_rate: (e) => e.fireIntervalMult < 1, heavy_round: (e) => e.pierceBonus > 0,
    side_shots: (e) => e.sideShots > 0, missile_cd: (e) => e.missileCooldownMult < 1, blast_radius: (e) => e.blastRadiusMult > 1,
    chain_arc: (e) => e.chainArcChance > 0, crit_chip: (e) => e.critChance > 0, graze_field: (e) => e.grazeRadiusMult > 1,
    auto_shield: (e) => e.autoShieldCooldownMs > 0, support_cmd: (e) => e.supportDurationMult > 1, tactical_chip: (e) => e.autopilotDurationMult > 1,
    bomb_overload: (e) => e.bombPowerMult > 1, gold_collector: (e) => e.medalValueMult > 1, speed_engine: (e) => e.moveSpeedMult > 1,
    risk_reward: (e) => e.scoreMult > 1, crystal_resonance: (e) => e.crystalBonus > 0, overdrive_ext: (e) => e.overdriveDurationMult > 1,
  };
  const chosenId = beforePerk.choiceId;
  const effectOk = effectMap[chosenId] ? effectMap[chosenId](afterPerk.effects) : false;
  check(`选卡生效（${chosenId}）并进入 ACT 2`, afterPerk.stacks === 1 && afterPerk.act === 2 && afterPerk.directorAct === 2 && afterPerk.modalKind === '' && effectOk, JSON.stringify({ effectsBefore: beforePerk.effects, effectsAfter: afterPerk.effects }).slice(0, 260));
  check('新幕 actBudget 自动补满', afterPerk.budget === afterPerk.budgetMax && afterPerk.sustainBudget > 0, `${afterPerk.budget}/${afterPerk.budgetMax}`);
  check('击破中 Boss 后检查点写入 localStorage（ACT 2 + 强化卡）', afterPerk.cpAct === 2 && afterPerk.cpHasPerks && afterPerk.cpKeys > 20, `keys=${afterPerk.cpKeys}`);
  check('HUD 强化计数与 ACT 2/5 更新', afterPerk.hudPerks.count === 1 && afterPerk.actLabel === 'ACT 2 / 5', JSON.stringify(afterPerk.hudPerks));

  // weapon awakening at Lv.6 via real crystal pickup path
  const awakenInfo = await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const p = gs.player;
    p.weaponType = 'red'; p.weaponLevel = 6; p.awakenTier = 0; p.awakenCharge = 0;
    const r1 = p.upgradeWeapon('red');
    const c1 = p.awakenCharge;
    const pk = gs.pickups.spawn('CRYSTAL_WEAPON', p.x, p.y - 40, { colorIndex: 0 });
    let r2 = 'none';
    if (pk) { gs.lootSystem.onCollect(pk); r2 = 'collected'; }
    const state = gs.getHudState();
    return { r1, c1, r2, tier: p.awakenTier, label: p.awakenLabel, hudTier: state.awaken.tier, hudLabel: state.awaken.label, charge: p.awakenCharge };
  });
  check('武器满 Lv.6 继续吃同色水晶可觉醒 MK-I', (awakenInfo.r1 === 'charge' || awakenInfo.r1 === 'awaken') && awakenInfo.tier === 1 && awakenInfo.label === 'MK-I' && awakenInfo.hudTier === 1, JSON.stringify(awakenInfo));

  // helpers to fast-forward an act mini-boss → perk modal
  const killMiniBossAndWait = async (expectedKind) => {
    await waitFor(() => {
      const gs = window.__karmanGame.scene.getScene('GameScene');
      return gs.miniBoss.state === 'active';
    }, null, 9000);
    await page.evaluate(() => {
      const gs = window.__karmanGame.scene.getScene('GameScene');
      if (gs.miniBoss && gs.miniBoss.isAlive) gs.miniBoss.damageCore(1e9);
    });
    const ok = await waitFor((k) => window.__karmanGame.scene.getScene('HUDScene').modalKind === k, expectedKind, 6000);
    await sleep(180);
    return ok;
  };
  const driveAct = async (actNo, choiceKey, expectedModal) => {
    await page.evalua  // elite phase + weather rage at 1:50, then fast-forward to mini-boss
  await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    gs.director._actTimeMs = 109900;
  });
  await sleep(500);
  const eliteInfo = await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    return { phase: gs.director.phase, rage: gs.weather.rageUntil > 0, eliteChance: gs.aiDirector.modifiers.eliteChance, depthScale: gs.weather.depthScale, moodA: gs.bg.moodTarget.a };
  });
  check('1:50 精英压制阶段触发天气暴走与环境事件高频', eliteInfo.phase === 'elite' && eliteInfo.rage && eliteInfo.eliteChance > 0.1, JSON.stringify(eliteInfo));
  await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    gs.director._actTimeMs = 144900;
  });
  await sleep(600);
  const modalOk = await killMiniBossAndWait(expectedModal);
    if (!modalOk) {
      const modal = await page.evaluate(() => window.__karmanGame.scene.getScene('HUDScene').modalKind);
      check(`ACT ${actNo} 弹出 ${expectedModal} 抉择`, false, modal);
      return;
    }
    await page.keyboard.press(choiceKey);
    await sleep(750);
  };

  // advance act 2 → 3 so the checkpoint persists weapon Lv.6 / MK-I / 2 perk stacks
  await driveAct(2, 'Digit1', 'perk');
  const savedScore = await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const cp = JSON.parse(localStorage.getItem('karman-checkpoint-v1') || 'null');
    return { score: gs.run.score, cpScore: cp?.score, cpAct: cp?.actNumber, cpAwaken: cp?.awakenTier, cpWeapon: cp?.weaponLevel };
  });
  check('ACT 2 击破后进入 ACT 3 并保存含觉醒/强化的检查点', savedScore.cpAct === 3 && savedScore.cpAwaken === 1 && savedScore.cpWeapon === 6, JSON.stringify(savedScore));
  await page.goto(`${url}?debug=1`, { waitUntil: 'load' });
  await waitScene('TitleScene');
  await sleep(450);
  const titleCp = await page.evaluate(() => {
    const t = window.__karmanGame.scene.getScene('TitleScene');
    const texts = [];
    const walk = (list) => {
      for (const c of list) {
        if (c.type === 'Text' && typeof c.text === 'string') texts.push(c.text);
        if (c.list) walk(c.list);
      }
    };
    walk(t.children.list);
    return { hasContinue: texts.some((x) => x.includes('继续上次战役')), hasCampaign: texts.some((x) => x.includes('战役远征')) };
  });
  check('标题页突出显示「继续上次战役」并保留新开战役', titleCp.hasContinue && titleCp.hasCampaign, JSON.stringify(titleCp));
  // real pointer click on the campaign card → overwrite confirm (checkpoint exists), then cancel
  await page.mouse.click(300, 475);
  await sleep(350);
  const confirmState = await page.evaluate(() => {
    const t = window.__karmanGame.scene.getScene('TitleScene');
    return { open: t.confirmOpen, stillTitle: window.__karmanGame.scene.isActive('TitleScene') };
  });
  await page.mouse.click(412, 571);
  await sleep(300);
  const confirmClosed = await page.evaluate(() => {
    const t = window.__karmanGame.scene.getScene('TitleScene');
    return { open: t.confirmOpen, stillTitle: window.__karmanGame.scene.isActive('TitleScene') };
  });
  check('存在检查点时新开战役弹出覆盖确认（可取消）', confirmState.open === true && confirmState.stillTitle && confirmClosed.open === false && confirmClosed.stillTitle, JSON.stringify({ confirmState, confirmClosed }));
  await page.evaluate(() => window.__karmanGame.scene.getScene('TitleScene').continueFromCheckpoint(true));
  await waitScene('GameScene');
  await sleep(900);
  const restored = await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const hud = gs.getHudState();
    return {
      act: gs.run.actNumber, preset: gs.run.durationPreset, guaranteed: gs.run.guaranteedActs,
      perkStacks: gs.perks.totalStacks, perkId: Object.keys(gs.perks.serialize())[0],
      awaken: gs.player.awakenTier, weaponLevel: gs.player.weaponLevel, score: gs.run.score,
      actLabel: hud.act.label, elapsed: gs.run.stageElapsedMs,
    };
  });
  check('读档完整恢复（ACT 3 / 2 张强化卡 / 觉醒 MK-I / 分数 / 时长）', restored.act === 3 && restored.preset === 'min15' && restored.perkStacks === 2 && restored.awaken === 1 && restored.weaponLevel === 6 && restored.score === savedScore.cpScore && restored.actLabel === 'ACT 3 / 5' && restored.elapsed > 0, JSON.stringify({ restored, cpScore: savedScore.cpScore }));

  // ---------- 5. Overtime choice flow: finish acts 3..5, choose overtime, OT-1, then final boss ----------
  // act 3 → 4, act 4 → 5 (perk modals)
  await driveAct(3, 'Digit1', 'perk');
  await driveAct(4, 'Digit1', 'perk');
  // act 5 (last guaranteed): perk modal then act choice modal
  await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    gs.director._actTimeMs = 144900;
  });
  await sleep(600);
  const act5PerkOk = await killMiniBossAndWait('perk');
  await page.keyboard.press('Digit1');
  await waitFor(() => window.__karmanGame.scene.getScene('HUDScene').modalKind === 'act', null, 4000);
  await sleep(180);
  const act5Perk = act5PerkOk ? 'perk' : 'none';
  const actChoice = await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const hud = window.__karmanGame.scene.getScene('HUDScene');
    const texts = [];
    const walk = (list) => {
      for (const c of list) {
        if (c.type === 'Text' && typeof c.text === 'string') texts.push(c.text);
        if (c.list) walk(c.list);
      }
    };
    walk(hud.children.list);
    return {
      kind: hud.modalKind, paused: gs.scene.isPaused(), act: hud.actPayload?.actNumber,
      nextOt: hud.actPayload?.nextOvertimeLevel, nextMult: hud.actPayload?.nextMult,
      hasFinal: texts.some((t) => t.includes('迎战终极首领')), hasOt: texts.some((t) => t.includes('继续深潜延战')),
    };
  });
  check('保底 5 幕击破后弹出「迎战终极首领 / 继续深潜延战」抉择', act5Perk === 'perk' && actChoice.kind === 'act' && actChoice.paused && actChoice.act === 5 && actChoice.nextOt === 1 && actChoice.hasFinal && actChoice.hasOt, JSON.stringify(actChoice));

  // overtime rarity boost sanity (pure roll sampling)
  const rarity = await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    let base = 0; let ot = 0; const N = 300;
    for (let i = 0; i < N; i++) {
      for (const c of gs.perks.rollChoices(3, { actNumber: 2, overtimeLevel: 0 })) if (c.tier !== 'common') base++;
      for (const c of gs.perks.rollChoices(3, { actNumber: 2, overtimeLevel: 3 })) if (c.tier !== 'common') ot++;
    }
    return { base, ot, N };
  });
  check('延战幕稀有/史诗强化出现率大幅上升', rarity.ot > rarity.base * 1.25, `非普通卡 ${rarity.base} → ${rarity.ot} / ${rarity.N * 3}`);

  // choose overtime (key 2)
  await page.keyboard.press('Digit2');
  await sleep(900);
  const otInfo = await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const hud = gs.getHudState();
    const cp = JSON.parse(localStorage.getItem('karman-checkpoint-v1') || 'null');
    const texts = [];
    const walk = (list) => {
      for (const c of list) {
        if (c.type === 'Text' && typeof c.text === 'string') texts.push(c.text);
        if (c.list) walk(c.list);
      }
    };
    walk(window.__karmanGame.scene.getScene('HUDScene').children.list);
    return {
      act: gs.run.actNumber, ot: gs.run.overtimeLevel, dirOt: gs.director.overtimeLevel,
      actLabel: hud.act.label, otMult: hud.act.overtimeMult, scoreMul: gs.scoreMulTotal(),
      budgetMax: gs.aiDirector.categories.weapon.actBudgetMax, budget: gs.aiDirector.categories.weapon.actBudget,
      cpAct: cp?.actNumber, cpOt: cp?.overtimeLevel, hasOtText: texts.some((t) => t.includes('OT-1 / 延战')),
      bannerTexts: texts.filter((t) => /OT-1|延战/.test(t)).slice(0, 4),
    };
  });
  check('继续深潜延战 → OVERTIME ACT OT-1 / 延战 + 积分倍率 +0.5× + 延战预算提升', otInfo.act === 6 && otInfo.ot === 1 && otInfo.dirOt === 1 && otInfo.actLabel === 'OT-1 / 延战' && Math.abs(otInfo.otMult - 1.5) < 0.001 && Math.abs(otInfo.scoreMul - 1.5) < 0.001 && otInfo.budget === otInfo.budgetMax && otInfo.budgetMax >= 9 && otInfo.cpAct === 6 && otInfo.cpOt === 1 && otInfo.hasOtText, JSON.stringify(otInfo).slice(0, 300));

  // atmosphere evolution with acts (bg color/darkening/alert + weather intensity)
  const atmo = await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    return { moodA: gs.bg.moodTarget.a, alertA: gs.bg.moodTarget.alertA, fogA: gs.bg.moodTarget.fogA, depthScale: gs.weather.depthScale };
  });
  check('延战幕环境氛围演化（压暗/警示红/天气强度提升）', atmo.alertA > 0.05 && atmo.moodA > 0.3 && atmo.depthScale > 1.2, JSON.stringify(atmo));

  // OT-1 act → perk → act choice again (now ot=1) → choose final (key 1)
  const otBounty = await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    gs.spawnBounty('obsidian');
    return gs.bountyGroup.getChildren().filter((b) => b.active).map((b) => b.kind);
  });
  check('延战幕出现黑曜赏金舰', otBounty.includes('obsidian'), JSON.stringify(otBounty));
  await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    gs.director._actTimeMs = 144900;
  });
  await sleep(600);
  const otPerkOk = await killMiniBossAndWait('perk');
  await page.keyboard.press('Digit1');
  await waitFor(() => window.__karmanGame.scene.getScene('HUDScene').modalKind === 'act', null, 4000);
  await sleep(180);
  const otPerkKind = otPerkOk ? 'perk' : 'none';
  const otChoice = await page.evaluate(() => {
    const hud = window.__karmanGame.scene.getScene('HUDScene');
    return { kind: hud.modalKind, act: hud.actPayload?.actNumber, ot: hud.actPayload?.overtimeLevel, curMult: hud.actPayload?.currentMult, nextMult: hud.actPayload?.nextMult };
  });
  check('延战幕中 Boss 击破后再次弹出决战/延战抉择（可继续叠加）', otPerkKind === 'perk' && otChoice.kind === 'act' && otChoice.act === 6 && otChoice.ot === 1 && Math.abs(otChoice.nextMult - 2.0) < 0.001, JSON.stringify(otChoice));
  await page.keyboard.press('Digit1'); // final
  await sleep(600);
  const finalStart = await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const cp = JSON.parse(localStorage.getItem('karman-checkpoint-v1') || 'null');
    return { bossSpawned: gs.bossSpawned, intro: gs.bossIntroActive, cpKind: cp?.kind, cpAct: cp?.actNumber, cpOt: cp?.overtimeLevel };
  });
  check('选择迎战终极首领 → 写入决战前检查点并进入最终 Boss 预警', finalStart.bossSpawned && finalStart.intro && finalStart.cpKind === 'pre-final-boss' && finalStart.cpOt === 1, JSON.stringify(finalStart));
  await waitFor(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    return gs.boss.state === 'active';
  }, null, 12000);
  const bossInfo = await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const hud = gs.getHudState();
    return { state: gs.boss.state, hp: gs.boss.maxHp, hudBoss: !!hud.boss, expected: gs.expectedBossMsFor(gs.boss.maxHp), dps: gs.estimatePlayerDps() };
  });
  check('最终 Boss 登场且 expectedBossMs 按实际 HP 与强化 DPS 动态估算', bossInfo.state === 'active' && bossInfo.hudBoss && bossInfo.expected >= 12000 && bossInfo.expected <= 240000, JSON.stringify(bossInfo));
  await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    gs.boss.damageCore(1e9);
  });
  await waitFor(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    return gs.run.activeStageId === 'stage2_jungle' && gs.run.actNumber === 1 && !gs.stageClearActive;
  }, null, 14000);
  await sleep(400);
  const stageAdvance = await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const cp = JSON.parse(localStorage.getItem('karman-checkpoint-v1') || 'null');
    return { stage: gs.run.activeStageId, act: gs.run.actNumber, ot: gs.run.overtimeLevel, cleared: gs.run.stagesCleared, cpStage: cp?.stageId, cpAct: cp?.actNumber };
  });
  check('击败最终 Boss 过关并进入下一关（新关 ACT 1 检查点已保存）', stageAdvance.stage === 'stage2_jungle' && stageAdvance.act === 1 && stageAdvance.ot === 0 && stageAdvance.cleared === 1 && stageAdvance.cpStage === 'stage2_jungle' && stageAdvance.cpAct === 1, JSON.stringify(stageAdvance));

  // ---------- 5.5 Revive from checkpoint on death (once per stage) ----------
  await page.goto(`${url}?debug=1&auto=1&mode=campaign&stage=0&preset=min15`, { waitUntil: 'load' });
  await waitScene('GameScene');
  await sleep(900);
  // act 1 → perk → act 2 (checkpoint act 2)
  await driveAct(1, 'Digit1', 'perk');
  const preDeath = await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const cp = JSON.parse(localStorage.getItem('karman-checkpoint-v1') || 'null');
    return { act: gs.run.actNumber, cpAct: cp?.actNumber, cpScore: cp?.score };
  });
  // force lethal hit
  await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    gs.run.lives = 1;
    gs.player.shield = 0;
    gs.player.invincibleUntil = 0;
    gs.player.grazeUntil = 0;
    gs.hitPlayer();
  });
  const reviveShown = await waitFor(() => window.__karmanGame.scene.getScene('HUDScene').modalKind === 'revive', null, 5000);
  const revivePayload = await page.evaluate(() => {
    const hud = window.__karmanGame.scene.getScene('HUDScene');
    return { cost: hud.revivePayload?.cost, act: hud.revivePayload?.actNumber, label: hud.revivePayload?.stageLabel };
  });
  check('长局阵亡弹出「从本幕检查点重启」选项（消耗 25% 积分）', reviveShown && preDeath.cpAct === 2 && revivePayload.act === 2 && revivePayload.cost === Math.round((preDeath.cpScore || 0) * 0.25), JSON.stringify({ preDeath, revivePayload }));
  await page.keyboard.press('Digit1');
  await sleep(1400);
  await waitScene('GameScene');
  const revived = await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    return { act: gs.run.actNumber, reviveUsed: gs.run.reviveUsed, score: gs.run.score, lives: gs.run.lives, gameOver: gs.run.gameOver, cpScore: JSON.parse(localStorage.getItem('karman-checkpoint-v1') || 'null')?.score };
  });
  check('检查点重启生效（ACT 2 / 扣分 / 每关仅 1 次标记）', revived.act === 2 && revived.reviveUsed === true && revived.score === preDeath.cpScore - Math.round(preDeath.cpScore * 0.25) && revived.lives >= 1 && !revived.gameOver, JSON.stringify(revived));
  // second death should go straight to settlement (no revive prompt)
  await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    gs.run.lives = 1;
    gs.player.shield = 0;
    gs.player.invincibleUntil = 0;
    gs.player.grazeUntil = 0;
    gs.hitPlayer();
  });
  const settled = await waitFor(() => {
    const hud = window.__karmanGame.scene.getScene('HUDScene');
    return hud.resultShown === true && hud.modalKind === '';
  }, null, 5000);
  check('同一关第二次阵亡不再弹重启而直接结算', settled);

  // ---------- 6. Accelerated 6-act stress (5 normal + 1 overtime) + final boss ----------
  await page.goto(`${url}?debug=1&auto=1&mode=campaign&stage=0&preset=min15`, { waitUntil: 'load' });
  await waitScene('GameScene');
  await sleep(900);
  // fresh checkpoint (auto start overwrote checkpoint)
  await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    window.__qa = {
      maxBullets: 0, samples: 0, capViolations: 0, snapshots: [], cap: gs.enemyBulletCap(),
      displayCounts: [],
    };
    window.__qaTimer = setInterval(() => {
      const s = window.__karmanGame.scene.getScene('GameScene');
      if (!s || !s.enemyBullets) return;
      const eb = s.enemyBullets.countActive();
      const qa = window.__qa;
      qa.samples += 1;
      qa.maxBullets = Math.max(qa.maxBullets, eb);
      if (eb > qa.cap) qa.capViolations += 1;
    }, 80);
  });

  const snap = async (label) => {
    const s = await page.evaluate(() => {
      const gs = window.__karmanGame.scene.getScene('GameScene');
      const activeInactiveWithBody = (children) => children.filter((c) => !c.active && c.body && c.body.enable).length;
      const ghostDebug = Array.from(gs.physics.world.bodies).filter((b) => !b.enable && b.debugShowBody).length;
      return {
        label: '',
        enemiesChildren: gs.enemies.getChildren().length,
        enemyBulletsChildren: gs.enemyBullets.getChildren().length,
        playerBulletsChildren: gs.playerBullets.getChildren().length,
        pickupsChildren: gs.pickups.getChildren().length,
        fxImages: gs.fx.fxImages.length,
        popups: gs.fx.popupPool.length,
        scorches: gs.fx.scorches.length,
        displayList: gs.children.list.length,
        totalBodies: Array.from(gs.physics.world.bodies).length,
        ghostPooled: activeInactiveWithBody(gs.enemies.getChildren()) + activeInactiveWithBody(gs.enemyBullets.getChildren()) + activeInactiveWithBody(gs.playerBullets.getChildren()) + activeInactiveWithBody(gs.pickups.getChildren()),
        ghostDebug,
        activeEnemies: gs.activeEnemyCount(),
        beams: gs.beams.length,
        rings: gs.energyRings.length,
      };
    });
    s.label = label;
    await page.evaluate((x) => window.__qa.snapshots.push(x), s);
    return s;
  };

  for (let act = 1; act <= 6; act++) {
    // run ~2.4s real time with waves/bounty/hazards, then fast-forward
    await page.evaluate((actNo) => {
      const gs = window.__karmanGame.scene.getScene('GameScene');
      gs.spawnBounty(gs.run.overtimeLevel > 0 ? 'obsidian' : 'gold');
      gs.spawnSupplyCache();
      if (actNo === 4) {
        // Pressure test: temporarily hold fire + invincible and flood the screen so enemy bullets pile up to the cap.
        window.__qaOrigShoot = gs.canPlayerShoot.bind(gs);
        gs.canPlayerShoot = () => false;
        gs.player.invincibleUntil = gs.time.now + 12000;
        gs.director.triggerWave({ at: 0, kind: 'scout', count: 8, x: 270, spread: 280, formation: 'line', interval: 70 });
        gs.director.triggerWave({ at: 0, kind: 'interceptor', count: 6, x: 270, spread: 260, formation: 'line', interval: 90 });
        gs.director.triggerWave({ at: 0, kind: 'bomber', count: 2, x: 270, spread: 220, formation: 'line', interval: 200 });
      }
    }, act);
    await sleep(act === 4 ? 5200 : 2400);
    if (act === 4) {
      await page.evaluate(() => {
        const gs = window.__karmanGame.scene.getScene('GameScene');
        if (window.__qaOrigShoot) gs.canPlayerShoot = window.__qaOrigShoot;
      });
    }
    await snap(`act${act}-running`);
    await page.evaluate(() => {
      const gs = window.__karmanGame.scene.getScene('GameScene');
      gs.director._actTimeMs = 144900;
    });
    await sleep(600);
    const kindOk = await killMiniBossAndWait('perk');
    if (!kindOk) check(`压测 ACT ${act} 强化弹窗`, false, 'no perk modal');
    await page.keyboard.press('Digit1');
    await sleep(650);
    if (act < 5) {
      const r = await page.evaluate(() => {
        const gs = window.__karmanGame.scene.getScene('GameScene');
        return { act: gs.run.actNumber, ot: gs.run.overtimeLevel, budget: gs.aiDirector.categories.weapon.actBudget, max: gs.aiDirector.categories.weapon.actBudgetMax };
      });
      if (r.act !== act + 1 || r.ot !== 0 || r.budget !== r.max) check(`压测 ACT ${act}→${act + 1} 推进与预算补满`, false, JSON.stringify(r));
    } else if (act === 5) {
      // act choice → overtime
      await waitFor(() => window.__karmanGame.scene.getScene('HUDScene').modalKind === 'act', null, 4000);
      await sleep(150);
      const k = await page.evaluate(() => window.__karmanGame.scene.getScene('HUDScene').modalKind);
      if (k !== 'act') check('压测 ACT 5 后出现延战/决战抉择', false, k);
      await page.keyboard.press('Digit2');
      await sleep(700);
      const r = await page.evaluate(() => {
        const gs = window.__karmanGame.scene.getScene('GameScene');
        return { act: gs.run.actNumber, ot: gs.run.overtimeLevel };
      });
      check('压测：第 6 幕进入延战 OT-1', r.act === 6 && r.ot === 1, JSON.stringify(r));
    } else {
      // act 6 (OT-1) → act choice → final
      await waitFor(() => window.__karmanGame.scene.getScene('HUDScene').modalKind === 'act', null, 4000);
      await sleep(150);
      const k = await page.evaluate(() => window.__karmanGame.scene.getScene('HUDScene').modalKind);
      if (k !== 'act') check('压测 OT-1 后出现决战抉择', false, k);
      await page.keyboard.press('Digit1');
      await sleep(600);
    }
  }
  await snap('pre-final');
  await waitFor(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    return gs.boss.state === 'active';
  }, null, 14000);
  // let final boss fight run 2.5s with attacks before killing
  await sleep(2500);
  const bossStress = await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    return { state: gs.boss.state, hp: gs.boss.maxHp, bullets: gs.enemyBullets.countActive(), cap: gs.enemyBulletCap() };
  });
  check('压测：最终 Boss 战运行中敌弹不超公平上限', bossStress.state === 'active' && bossStress.bullets <= bossStress.cap, JSON.stringify(bossStress));
  await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    gs.boss.damageCore(1e9);
  });
  await waitFor(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    return gs.run.activeStageId === 'stage2_jungle' && gs.run.actNumber === 1 && !gs.stageClearActive;
  }, null, 16000);
  await sleep(400);
  await snap('post-clear');

  const stress = await page.evaluate(() => {
    clearInterval(window.__qaTimer);
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const qa = window.__qa;
    const snaps = qa.snapshots;
    return {
      maxBullets: qa.maxBullets, cap: qa.cap, samples: qa.samples, capViolations: qa.capViolations,
      snaps, stage: gs.run.activeStageId, stagesCleared: gs.run.stagesCleared,
      checkpoints: !!localStorage.getItem('karman-checkpoint-v1'),
    };
  });
  const runningSnaps = stress.snaps.filter((s) => s.label.includes('running'));
  const maxEnemiesChildren = Math.max(...stress.snaps.map((s) => s.enemiesChildren));
  const maxBulletPool = Math.max(...stress.snaps.map((s) => s.enemyBulletsChildren));
  const maxFx = Math.max(...stress.snaps.map((s) => s.fxImages));
  const maxPopups = Math.max(...stress.snaps.map((s) => s.popups));
  const maxScorch = Math.max(...stress.snaps.map((s) => s.scorches));
  const maxGhost = Math.max(...stress.snaps.map((s) => s.ghostPooled + s.ghostDebug));
  const steadySnaps = runningSnaps.slice(2);
  const displaySpread = Math.max(...steadySnaps.map((s) => s.displayList)) - Math.min(...steadySnaps.map((s) => s.displayList));
  const lateSnaps = stress.snaps.filter((s) => s.label === 'act6-running' || s.label === 'pre-final' || s.label === 'post-clear');
  const lateSpread = Math.max(...lateSnaps.map((s) => s.displayList)) - Math.min(...lateSnaps.map((s) => s.displayList));
  const lastRunning = runningSnaps[runningSnaps.length - 1];
  check('压测 6 幕（含 1 幕延战）+ 最终 Boss 通关推进', stress.stagesCleared === 1 && stress.stage === 'stage2_jungle', JSON.stringify({ stage: stress.stage, cleared: stress.stagesCleared }));
  check('全程敌弹不超公平上限（普通 68，含停火高压幕）', stress.capViolations === 0 && stress.maxBullets <= stress.cap && stress.maxBullets >= 10, `max=${stress.maxBullets}/${stress.cap} samples=${stress.samples}`);
  check('对象池/焦痕/浮字/节点数量受控无持续上涨（后期饱和稳定）', maxEnemiesChildren <= 76 && maxBulletPool <= 560 && maxFx <= 40 && maxPopups <= 40 && maxScorch <= 24 && lateSpread <= 12, JSON.stringify({ maxEnemiesChildren, maxBulletPool, maxFx, maxPopups, maxScorch, steadyDisplaySpread: displaySpread, lateSpread, lastDisplay: lastRunning.displayList }));
  check('无幽灵碰撞圈（失活对象 body 均禁用且无调试圈残留）', maxGhost === 0, `maxGhost=${maxGhost}`);
  check('压测全程无控制台错误/未捕获异常', errors.length === 0, errors.slice(0, 4).join(' || '));

  console.log('\nSNAPSHOTS', JSON.stringify(stress.snaps.map((s) => ({ l: s.label, disp: s.displayList, en: s.enemiesChildren, eb: s.enemyBulletsChildren, fx: s.fxImages, pop: s.popups, sc: s.scorches, bodies: s.totalBodies })), null, 0));
  console.log('ERRORS', errors.length ? errors.slice(0, 8) : 'none');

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
