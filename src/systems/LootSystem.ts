import Phaser from 'phaser';
import { EVENTS, GAME_WIDTH, clamp } from '../constants';
import { WEAPONS } from '../config/weapons';
import { ensureLootTextures } from '../core/LootTextures';
import { disablePooledBody } from '../core/PhysicsLifecycle';
import {
  aiDirector,
  MEDAL_VALUES,
  type EnemyDropContext,
  type LootKind,
  type PlayerDropState,
} from './AIDirector';
import type { SupportSystem } from './SupportSystem';
import type { GameScene } from '../scenes/GameScene';
import type { Pickup } from '../entities/Pickup';
import { t } from '../i18n';

const MEDAL_CHAIN_MS = 2800;

/**
 * AI Director-driven loot system: owns all pickups, utility-scored drop decisions,
 * medal chain, life shards, magnet / overdrive / chrono timers, and pickup feedback.
 */
export class LootSystem {
  private scene: GameScene;
  private support: SupportSystem;

  medalChain = 0;
  medalChainTimer = 0;
  lifeShards = 0;
  magnetUntil = 0;
  chronoUntil = 0;
  private state: PlayerDropState = {
    lives: 3, maxLives: 3, bombs: 3, shield: 0, weaponLevel: 1,
    missilePodLevel: 0, overdriveActive: false, lifeShards: 0, medalChain: 0,
    recentDamageMs: 999999, expectedWeaponLevel: 3, supportActive: false, copilotActive: false, stageProgress: 0,
    crystalBonus: 0,
  };
  private lastDamageAt = -999999;

  constructor(scene: GameScene, support: SupportSystem) {
    this.scene = scene;
    this.support = support;
    ensureLootTextures(scene);
  }

  isGlobalMagnet(): boolean {
    return this.scene.time.now < this.magnetUntil;
  }

  isChronoActive(): boolean {
    return this.scene.time.now < this.chronoUntil;
  }

  noteDamage(now: number): void {
    this.lastDamageAt = now;
  }

  onMedalMissed(): void {
    this.medalChain = 0;
    this.medalChainTimer = 0;
  }

  /** A non-medal pickup drifted off-screen: release any in-flight quota it was holding. */
  onItemMissed(kind: LootKind): void {
    aiDirector.noteLootMissed(kind);
  }

  /** Core entry point: asks AIDirector for a budgeted decision and spawns its items. */
  decideAndSpawn(ctx: EnemyDropContext): void {
    const scene = this.scene;
    const s = this.state;
    s.lives = scene.run.lives;
    s.maxLives = aiDirector.spec.lives;
    s.bombs = scene.player.bombs;
    s.shield = scene.player.shield;
    s.weaponLevel = scene.player.weaponLevel;
    s.missilePodLevel = scene.player.missilePodLevel;
    s.overdriveActive = scene.player.overdriveActive(scene.time.now);
    s.lifeShards = this.lifeShards;
    s.medalChain = this.medalChain;
    s.recentDamageMs = scene.time.now - this.lastDamageAt;
    const actIdx = Math.max(0, scene.run.actNumber - 1);
    s.expectedWeaponLevel = clamp(
      1 + Math.floor(actIdx * 0.65 + scene.director.actProgress * 0.7) + (scene.run.mode === 'bossRush' ? 2 : 0),
      2,
      6,
    );
    s.supportActive = this.support.supportActive;
    s.copilotActive = this.support.copilotActive;
    s.stageProgress = scene.director.progress;
    s.crystalBonus = scene.perks?.effects.crystalBonus ?? 0;

    const d = aiDirector.decideDrops(ctx, s);
    for (let i = 0; i < d.count; i++) {
      const kind = d.items[i];
      const x = clamp(ctx.x + (i === 0 ? 0 : (i === 1 ? 26 : -26)), 34, GAME_WIDTH - 34);
      this.spawnItem(kind, x, ctx.y);
    }
    if (d.medals > 0) {
      this.spawnMedalSh(ctx.x, d.medals, d.medalValue, -140 - Math.random() * 60, ctx.y);
    }
  }

  spawnItem(kind: LootKind, x: number, y: number, opts: { colorIndex?: number; value?: number } = {}): void {
    this.scene.pickups.spawn(kind, x, y, {
      colorIndex: opts.colorIndex ?? aiDirector.pickWeaponColor(),
      value: opts.value,
    });
  }

  /** v2.0: milestone command supply pod — slow glowing drop with strong magnet. */
  spawnCommandPod(kind: LootKind): void {
    const x = clamp(70 + Math.random() * (GAME_WIDTH - 140), 70, GAME_WIDTH - 70);
    this.scene.pickups.spawn(kind, x, -34, {
      colorIndex: aiDirector.pickWeaponColor(),
      commandPod: true,
      fallSpeed: 24,
      launchVy: 0,
      launchVx: 0,
    });
    this.scene.fx.pulseRing(x, 30, 0xffd76a, 0.22, 2.4, 700, 0.9);
  }

  /** v2.0: grant one life shard (used by pickups and the requisition shop). */
  grantLifeShard(): void {
    const scene = this.scene;
    const px = scene.player.x;
    const py = scene.player.y;
    this.lifeShards += 1;
    scene.fx.pulseRing(px, py, 0x5cff9d, 0.2, 1.0, 340, 0.85);
    if (this.lifeShards >= 3) {
      this.lifeShards = 0;
      scene.gainLife();
      scene.fx.pulseRing(px, py, 0xffd76a, 0.3, 3.2, 700, 0.95);
      scene.fx.popupText(px, py - 52, t('loot.1upPopup'), '#ffd76a', 17);
      scene.events.emit(EVENTS.TOAST, { text: t('loot.1upToast'), color: '#ffd76a' });
      scene.audio.playSfx('lootOneUp');
    } else {
      scene.fx.popupText(px, py - 52, t('loot.lifeShardFmt', { n: this.lifeShards }), '#8dffc4', 17);
      scene.events.emit(EVENTS.TOAST, { text: t('loot.lifeShardToast', { n: this.lifeShards }), color: '#8dffc4' });
      scene.audio.playSfx('lootSustain');
    }
  }

  /** Fan-shaped gold medal shower used by RELAX, loot showers and orbital beam. */
  spawnMedalSh(x: number, count: number, value: number, launchVy = -190, y = 180): void {
    const n = Math.min(12, count);
    for (let i = 0; i < n; i++) {
      const t = n === 1 ? 0.5 : i / (n - 1);
      const spread = (t - 0.5) * 130;
      this.scene.pickups.spawn('MEDAL', clamp(x + spread * 0.35, 24, GAME_WIDTH - 24), y - Math.abs(spread) * 0.2, {
        value,
        launchVy: launchVy + Math.abs(t - 0.5) * 55,
        launchVx: spread * 1.5,
        sway: 10,
        fallSpeed: 116,
      });
    }
  }

  update(delta: number): void {
    if (this.medalChainTimer > 0) {
      this.medalChainTimer -= delta;
      if (this.medalChainTimer <= 0) this.medalChain = 0;
    }
    // Chrono activation / deactivation transitions (scales enemy bullet velocities once)
    const active = this.isChronoActive();
    if (active !== this.chronoApplied) {
      this.chronoApplied = active;
      this.scene.enemyBullets.forEachActive((b) => b.setTimeScale(active ? 0.5 : 1));
    }
  }

  private chronoApplied = false;

  /** Applies a picked-up item's full effect, feedback SFX and HUD notice. */
  onCollect(p: Pickup): void {
    const scene = this.scene;
    const player = scene.player;
    const now = scene.time.now;
    const px = player.x;
    const py = player.y;
    const mult = scene.scoreMulTotal();
    const kind = p.kind;
    aiDirector.noteLootCollected(kind);

    const toast = (text: string, color = '#7ef5ff') => scene.events.emit(EVENTS.TOAST, { text, color });
    const popup = (text: string, color = '#ffe27a') => scene.fx.popupText(px, py - 52, text, color, 17);

    switch (kind) {
      case 'CRYSTAL_WEAPON': {
        const w = p.getCrystalWeapon();
        const res = player.upgradeWeapon(w);
        const wc = WEAPONS[w];
        scene.fx.pulseRing(px, py, wc.color, 0.2, 1.15, 420, 0.85);
        if (res === 'max') {
          scene.addScore(3000, { useCombo: false, source: 'loot_crystal_max' });
          popup(t('loot.maxFirePopup'), '#ffe27a');
          toast(t('loot.maxFireToast', { weapon: wc.name }), wc.css);
        } else if (res === 'charge') {
          scene.addScore(200, { useCombo: false, source: 'loot_crystal_charge' });
          popup(t('loot.awakenChargeFmt', { cur: player.awakenCharge, need: player.awakenNeed }), '#ffe27a');
          toast(t('loot.awakenChargeToast', { weapon: wc.name, cur: player.awakenCharge, need: player.awakenNeed, tier: ['I', 'II', 'III'][player.awakenTier] ?? 'I' }), '#ffe27a');
        } else if (res === 'awaken') {
          scene.addScore(1500, { useCombo: false, source: 'loot_crystal_awaken' });
          scene.fx.pulseRing(px, py, 0xffd76a, 0.25, 3.4, 680, 0.95);
          scene.fx.pulseRing(px, py, 0xffffff, 0.15, 1.8, 420, 0.8);
          scene.fx.whiteFlash(0.16, 140);
          popup(t('loot.awakenPopup', { label: player.awakenLabel }), '#ffd76a');
          toast(t('loot.awakenToast', { weapon: wc.name, label: player.awakenLabel }), '#ffd76a');
          scene.audio.playSfx('secret');
        } else {
          popup(res === 'upgrade' ? t('loot.levelUpPopup', { lv: player.weaponLevel }) : wc.name, wc.css);
          toast(res === 'upgrade' ? t('loot.upgradeToast', { weapon: wc.name, lv: player.weaponLevel }) : t('loot.switchToast', { weapon: wc.name, lv: player.weaponLevel }), wc.css);
        }
        scene.addScore(100, { useCombo: false, source: 'loot_crystal' });
        scene.audio.playSfx('lootCrystal');
        break;
      }
      case 'MISSILE_POD': {
        if (player.missilePodLevel < 3) {
          player.missilePodLevel += 1;
          popup(t('loot.missilePodPopup', { lv: player.missilePodLevel }), '#ffb347');
          toast(t('loot.missilePodToast', { lv: player.missilePodLevel }), '#ffb347');
        } else {
          scene.addScore(2000, { useCombo: false, source: 'loot_missile_max' });
          popup(t('loot.missileMaxPopup'), '#ffb347');
        }
        scene.fx.pulseRing(px, py, 0xffb347, 0.2, 1.1, 380, 0.8);
        scene.audio.playSfx('lootCrystal');
        break;
      }
      case 'OVERDRIVE': {
        const fx = scene.perks?.effects;
        // V2 #5: AI-regulated buff persistence (frustrated 1.15~1.30× / dominating 0.78~0.90×).
        const buffMult = (fx?.overdriveDurationMult ?? 1) * scene.aiDirector.modifiers.buffDurationMult;
        player.overdriveUntil = Math.max(player.overdriveUntil, now) + 10000 * buffMult;
        scene.fx.pulseRing(px, py, 0xffd76a, 0.2, 2.2, 560, 0.95);
        popup(`OVERDRIVE ${(10 * buffMult).toFixed(0)}s`, '#ffd76a');
        toast(t('loot.overdriveToast'), '#ffd76a');
        scene.audio.playSfx('lootCrystal');
        break;
      }
      case 'SHIELD': {
        // V2 #9: hex shield with AI-regulated TTL.
        player.grantShield(now);
        scene.fx.pulseRing(px, py, 0x4ff3ff, 0.2, 1.5, 420, 0.9);
        popup(t('loot.shieldPopup', { s: Math.round(scene.aiDirector.playerShieldTtlMs() / 1000) }), '#7ef5ff');
        toast(t('loot.shieldToast'), '#7ef5ff');
        scene.audio.playSfx('lootSustain');
        break;
      }
      case 'REPAIR_KIT': {
        if (player.shield < 1) {
          player.grantShield(now);
          popup(t('loot.repairShieldPopup'), '#8dffc4');
          toast(t('loot.repairShieldToast'), '#8dffc4');
        } else if (scene.run.lives < 5) {
          scene.gainLife();
          popup(t('loot.repairLifePopup'), '#8dffc4');
          toast(t('loot.repairLifeToast'), '#8dffc4');
        } else {
          scene.addScore(1000, { useCombo: false, source: 'loot_repair_full' });
          player.addBombCharge(25);
          popup(t('loot.repairFullPopup'), '#8dffc4');
          toast(t('loot.repairFullToast'), '#8dffc4');
        }
        scene.fx.pulseRing(px, py, 0x5cff9d, 0.2, 1.2, 380, 0.85);
        scene.audio.playSfx('lootSustain');
        break;
      }
      case 'LIFE_SHARD': {
        this.grantLifeShard();
        break;
      }
      case 'ONE_UP': {
        const ok = scene.gainLife();
        scene.fx.pulseRing(px, py, 0xffd76a, 0.3, 3.6, 760, 1);
        popup(ok ? t('loot.1upPopup') : t('loot.1upFullPopup'), '#ffd76a');
        if (!ok) scene.addScore(5000, { useCombo: false, source: 'loot_oneup_full' });
        toast(t('loot.1upToast'), '#ffd76a');
        scene.audio.playSfx('lootOneUp');
        break;
      }
      case 'BOMB_CELL': {
        const gained = player.addBombCharge(50);
        scene.fx.pulseRing(px, py, 0x4fc8ff, 0.2, 1.0, 380, 0.8);
        popup(gained ? t('loot.bombGainPopup') : t('loot.bombChargePopup'), '#7ef5ff');
        toast(gained ? t('loot.bombFullToast') : t('loot.bombChargeToast'), '#7ef5ff');
        scene.audio.playSfx('lootSustain');
        break;
      }
      case 'SUPPORT_WINGMAN':
        this.support.callWingmen();
        break;
      case 'SUPPORT_AIRSTRIKE':
        this.support.callAirstrike();
        break;
      case 'SUPPORT_ORBITAL':
        this.support.callOrbital();
        break;
      case 'AI_COPILOT': {
        this.support.callCopilot();
        scene.fx.pulseRing(px, py, 0x56f7ff, 0.25, 2.4, 460, 0.9);
        scene.fx.pulseRing(px, py, 0xffd76a, 0.18, 1.6, 380, 0.7);
        popup(t('loot.copilotPopup'), '#7ef5ff');
        toast(t('loot.copilotToast'), '#7ef5ff');
        scene.audio.playSfx('lootCrystal');
        break;
      }
      case 'AI_AUTOPILOT': {
        // v2.0: chips inject battery charge directly (+6s Easy / +4s Normal).
        const before = aiDirector.aiBatteryMs;
        const res = scene.storeAutopilotChip();
        const after = aiDirector.aiBatteryMs;
        const addedSec = Math.max(0, (after - before) / 1000);
        scene.fx.pulseRing(px, py, 0x5cff9d, 0.25, 2.6, 480, 0.9);
        scene.fx.pulseRing(px, py, 0xffd76a, 0.18, 1.7, 380, 0.75);
        if (res === 'stored') {
          popup(t('loot.batterySecPopup', { s: addedSec.toFixed(1) }), '#8dffc4');
          toast(t('loot.batterySecToast', { s: addedSec.toFixed(1) }), '#8dffc4');
          scene.audio.playSfx('lootOneUp');
        } else if (addedSec > 0) {
          popup(t('loot.batteryOverflowPopup', { s: addedSec.toFixed(1) }), '#ffd76a');
          toast(t('loot.batteryOverflowToast', { s: addedSec.toFixed(1) }), '#ffd76a');
          scene.audio.playSfx('lootCrystal');
        } else {
          popup(t('loot.batteryFullPopup'), '#ffd76a');
          toast(t('loot.batteryFullToast'), '#ffd76a');
          scene.audio.playSfx('lootCrystal');
        }
        break;
      }
      case 'MAGNET': {
        this.magnetUntil = now + 6000;
        scene.fx.pulseRing(px, py, 0xff5ad8, 0.3, 2.8, 560, 0.8);
        popup(t('loot.magnetPopup'), '#ff8adf');
        toast(t('loot.magnetToast'), '#ff8adf');
        scene.audio.playSfx('lootCrystal');
        break;
      }
      case 'CHRONO_CHIP': {
        this.chronoUntil = now + 3500;
        scene.fx.pulseRing(px, py, 0x7ef5ff, 0.3, 3.0, 560, 0.9);
        popup(t('loot.chronoPopup'), '#7ef5ff');
        toast(t('loot.chronoToast'), '#7ef5ff');
        scene.audio.playSfx('chrono');
        break;
      }
      case 'MEDAL': {
        const fx = scene.perks?.effects;
        this.medalChain = Math.min(4, this.medalChain + 1);
        this.medalChainTimer = MEDAL_CHAIN_MS * (fx?.medalChainHoldMult ?? 1);
        const rawValue = MEDAL_VALUES[this.medalChain] * scene.medalMul() * (fx?.medalValueMult ?? 1);
        const value = scene.addScore(rawValue, {
          useCombo: false,
          source: 'medal',
          fromBulletClear: p.fromBulletClear,
        });
        scene.fx.medalBurst(px, py - 6, aiDirector.scoreRank === 'SS' ? 6 : 3);
        if (this.medalChain >= 2) {
          popup(t('loot.medalChainFmt', { chain: this.medalChain + 1, value }), '#ffe27a');
          scene.audio.playSfx('medalChain');
        } else {
          scene.audio.playSfx('pickup');
        }
        break;
      }
    }
    disablePooledBody(p);
    scene.lastHudSig = '';
  }

  /** Run-level reset: life shards persist across stages within a single run. */
  resetForRun(): void {
    this.lifeShards = 0;
    this.resetForStage();
  }

  /** Restores life shards from a checkpoint. */
  restoreLifeShards(n: number): void {
    this.lifeShards = Math.max(0, Math.min(2, Math.floor(n) || 0));
  }

  resetForStage(): void {
    this.medalChain = 0;
    this.medalChainTimer = 0;
    this.magnetUntil = 0;
    this.chronoUntil = 0;
    this.chronoApplied = false;
    this.lastDamageAt = -999999;
  }

  destroy(): void {
    this.resetForStage();
  }
}
