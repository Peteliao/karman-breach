import Phaser from 'phaser';
import { t } from '../i18n';
import { COPILOT_DURATION, DEPTH, EVENTS, GAME_HEIGHT, GAME_WIDTH, clamp } from '../constants';
import { WEAPONS } from '../config/weapons';
import { HOMING_LOCK_MIN_Y } from './AIDirector';
import { circle, glowHex, lgrad, line, poly, tex } from '../core/Art';
import { TacticalPilot } from './TacticalPilot';
import type { GameScene } from '../scenes/GameScene';
import type { Enemy } from '../entities/Enemy';
import type { Bullet } from '../entities/Bullet';
import type { Pickup } from '../entities/Pickup';

const WINGMAN_POOL = 4;
const BOMBER_POOL = 3;
const WINGMAN_DURATION = 16;
const COPILOT_TRAIL_COUNT = 5;

interface Wingman {
  sprite: Phaser.GameObjects.Image;
  active: boolean;
  side: -1 | 1;
  state: 'enter' | 'follow' | 'exit';
  ttl: number;
  fireTimer: number;
  blockLeft: number;
  x: number;
  y: number;
}

interface Bomber {
  sprite: Phaser.GameObjects.Image;
  active: boolean;
  slot: number;
  x: number;
  y: number;
  bombTimer: number;
  bombsLeft: number;
}

interface OrbitalState {
  active: boolean;
  phase: 'warn' | 'burn';
  timer: number;
  x: number;
  targetY: number;
  damageTimer: number;
  medalTimer: number;
  haloTimer: number;
  hasTarget: boolean;
}

interface CopilotState {
  active: boolean;
  sprite: Phaser.GameObjects.Image;
  x: number;
  y: number;
  ttl: number;
  maxTtl: number;
  fireTimer: number;
  blockLeft: number;
  trailTimer: number;
  trailHead: number;
  trailX: Float32Array;
  trailY: Float32Array;
  trails: Phaser.GameObjects.Image[];
}

/** Procedural allied craft textures. */
function ensureSupportTextures(scene: Phaser.Scene): void {
  tex(scene, 'support_wingman', 46, 52, (c) => {
    glowHex(c, 23, 32, 24, 0x4ff3ff, 0.42, 'lighter');
    poly(c, [23, 2, 30, 20, 42, 34, 34, 38, 27, 30, 26, 46, 20, 46, 19, 30, 12, 38, 4, 34, 16, 20],
      lgrad(c, 4, 2, 42, 46, [[0, '#f0fbff'], [0.45, '#7fd4f0'], [1, '#25506f']]));
    line(c, 23, 8, 23, 38, 'rgba(255,255,255,0.85)', 2);
    line(c, 10, 32, 17, 27, '#5cff9d', 2.4);
    line(c, 36, 32, 29, 27, '#5cff9d', 2.4);
    glowHex(c, 23, 46, 9, 0x7ef5ff, 0.9, 'lighter');
  });

  tex(scene, 'support_bomber', 96, 66, (c) => {
    glowHex(c, 48, 36, 42, 0xffb347, 0.3, 'lighter');
    poly(c, [48, 2, 62, 20, 90, 26, 92, 40, 68, 42, 62, 60, 34, 60, 28, 42, 4, 40, 6, 26, 34, 20],
      lgrad(c, 4, 2, 92, 60, [[0, '#d8e6f2'], [0.45, '#5b7a9c'], [1, '#1d2c46']]));
    poly(c, [48, 8, 54, 34, 42, 34], '#ffd76a');
    for (const x of [20, 76]) {
      circle(c, x, 36, 9, '#1b2638', 'rgba(180,220,245,0.45)', 1.5);
      glowHex(c, x, 44, 12, 0xff9a3c, 0.7, 'lighter');
    }
    line(c, 10, 27, 86, 27, 'rgba(255,255,255,0.5)', 1.4);
    line(c, 40, 58, 56, 58, '#ffd76a', 3);
  });

  // AI mirror copilot: translucent cyan-gold holographic fighter
  tex(scene, 'support_copilot', 46, 52, (c) => {
    glowHex(c, 23, 28, 25, 0x56f7ff, 0.5, 'lighter');
    glowHex(c, 23, 38, 14, 0xffd76a, 0.34, 'lighter');
    poly(
      c,
      [23, 3, 30, 18, 42, 31, 33, 34, 29, 28, 27, 45, 23, 38, 19, 45, 17, 28, 13, 34, 4, 31, 16, 18],
      lgrad(c, 4, 3, 42, 45, [[0, '#f4ffff'], [0.42, '#8df1ff'], [1, '#1f5f9c']]),
      'rgba(255,224,140,0.75)',
      1.6,
    );
    line(c, 23, 8, 23, 35, 'rgba(255,255,255,0.9)', 2);
    line(c, 10, 30, 18, 25, '#ffd76a', 2.2);
    line(c, 36, 30, 28, 25, '#ffd76a', 2.2);
    // holographic scan bands
    line(c, 14, 20, 32, 20, 'rgba(120,255,255,0.45)', 1);
    line(c, 12, 26, 34, 26, 'rgba(255,224,140,0.35)', 1);
    circle(c, 23, 22, 3, '#ffffff');
    glowHex(c, 23, 46, 8, 0x56f7ff, 0.85, 'lighter');
  });
}

/**
 * Pooled allied support forces: wingman escort, V-formation airstrike, orbital ion beam.
 * Every entity is allocated once at construction and reused across stages.
 */
export class SupportSystem {
  private scene: GameScene;
  private wingmen: Wingman[] = [];
  private bombers: Bomber[] = [];
  private orbital: OrbitalState = {
    active: false, phase: 'warn', timer: 0, x: 270, targetY: 200,
    damageTimer: 0, medalTimer: 0, haloTimer: 0, hasTarget: false,
  };
  private lastBombShakeAt = -999;
  private warnGfx!: Phaser.GameObjects.Graphics;
  private beamGfx!: Phaser.GameObjects.Graphics;
  private copilotPilot = new TacticalPilot();
  private copilot: CopilotState;
  private copilotBeamGfx!: Phaser.GameObjects.Graphics;
  private copilotBeamTimer = 0;
  private copilotBeamX = 0;
  private copilotBeamY = 0;

  constructor(scene: GameScene) {
    this.scene = scene;
    ensureSupportTextures(scene);
    for (let i = 0; i < WINGMAN_POOL; i++) {
      const sprite = scene.add.image(-100, -100, 'support_wingman')
        .setDepth(DEPTH.PLAYER - 1).setVisible(false);
      this.wingmen.push({ sprite, active: false, side: i % 2 === 0 ? -1 : 1, state: 'enter', ttl: 0, fireTimer: 0, blockLeft: 2, x: -100, y: -100 });
    }
    for (let i = 0; i < BOMBER_POOL; i++) {
      const sprite = scene.add.image(-100, -100, 'support_bomber')
        .setDepth(DEPTH.ENEMY_AIR + 2).setVisible(false).setScale(0.9);
      this.bombers.push({ sprite, active: false, slot: i, x: -100, y: -100, bombTimer: 0, bombsLeft: 0 });
    }
    this.warnGfx = scene.add.graphics().setDepth(DEPTH.EXPLOSION + 12).setBlendMode(Phaser.BlendModes.ADD);
    this.beamGfx = scene.add.graphics().setDepth(DEPTH.EXPLOSION + 13).setBlendMode(Phaser.BlendModes.ADD);
    this.copilotBeamGfx = scene.add.graphics().setDepth(DEPTH.EXPLOSION + 11).setBlendMode(Phaser.BlendModes.ADD);

    const copilotSprite = scene.add.image(-100, -100, 'support_copilot')
      .setDepth(DEPTH.PLAYER + 2).setVisible(false).setAlpha(0.86);
    const trails: Phaser.GameObjects.Image[] = [];
    for (let i = 0; i < COPILOT_TRAIL_COUNT; i++) {
      const trail = scene.add.image(-100, -100, 'support_copilot')
        .setDepth(DEPTH.PLAYER + 1)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setVisible(false)
        .setAlpha(0);
      trails.push(trail);
    }
    this.copilot = {
      active: false,
      sprite: copilotSprite,
      x: -100,
      y: -100,
      ttl: 0,
      maxTtl: 0,
      fireTimer: 0,
      blockLeft: 0,
      trailTimer: 0,
      trailHead: 0,
      trailX: new Float32Array(COPILOT_TRAIL_COUNT),
      trailY: new Float32Array(COPILOT_TRAIL_COUNT),
      trails,
    };
  }

  get supportActive(): boolean {
    for (let i = 0; i < this.wingmen.length; i++) if (this.wingmen[i].active) return true;
    for (let i = 0; i < this.bombers.length; i++) if (this.bombers[i].active) return true;
    return this.orbital.active || this.copilot.active;
  }

  /** v3.1: current stage theme colour tinting support strikes (fallback cyan). */
  private stageTheme(): number {
    return this.scene.stageVisuals?.identity?.themeColor ?? 0x7ef5ff;
  }

  /** Live orbital ion beam state (read by the pooled dynamic light rig). */
  getOrbitalState(): { active: boolean; phase: 'warn' | 'burn'; x: number; targetY: number } {
    return this.orbital;
  }

  get copilotActive(): boolean {
    return this.copilot.active;
  }

  get copilotRemainingSec(): number {
    return this.copilot.active ? Math.max(0, this.copilot.ttl) : 0;
  }

  get copilotMaxSec(): number {
    return this.copilot.maxTtl;
  }

  get wingmanRemainingSec(): number {
    let max = 0;
    for (let i = 0; i < this.wingmen.length; i++) if (this.wingmen[i].active) max = Math.max(max, this.wingmen[i].ttl);
    return max;
  }

  /**
   * V3: estimated sustained DPS of the on-field support fleet (wingmen + copilot,
   * matching-element fire at their real cadence) — folded into playerPower.
   */
  estimateSupportDps(weaponLevel: number): number {
    let n = 0;
    for (let i = 0; i < this.wingmen.length; i++) {
      const w = this.wingmen[i];
      if (w.active && w.state !== 'exit') n += 1;
    }
    if (this.copilot.active) n += 1;
    if (n === 0) return 0;
    const mult = this.scene.perks?.effects.supportPowerMult ?? 1;
    // Fire cadence: ~0.17s (red/purple) ~ 0.22s (blue) → use the 0.19s blend.
    return n * ((1.4 + weaponLevel * 0.2) * mult / 0.19);
  }

  private radioBanner(callsign: string, detail: string, color: string): void {
    this.scene.events.emit(EVENTS.RADIO_BANNER, { callsign, detail, color });
  }

  /** Calls 2 friendly wingmen that flank the player, match weapon element and block 2 bullets each. */
  callWingmen(): void {
    const fx = this.scene.perks?.effects;
    // V2 #5: AI-regulated buff persistence also stretches friendly support uptime.
    const duration = WINGMAN_DURATION
      * (fx?.supportDurationMult ?? 1)
      * this.scene.aiDirector.modifiers.buffDurationMult;
    const activeWingmen = this.wingmen.filter((w) => w.active && w.state !== 'exit');
    // Already at full strength: refresh duration and block charges instead of wasting the pickup.
    if (activeWingmen.length >= 2) {
      for (const w of activeWingmen) {
        w.ttl = duration;
        w.blockLeft = 2;
      }
      this.scene.audio.playSfx('radioCall');
      this.radioBanner('EAGLE-1 / EAGLE-2', t('radio.wingRefresh', { s: duration.toFixed(0) }), '#5fe8ff');
      return;
    }
    const px = this.scene.player.x;
    const usedSides = new Set<number>(activeWingmen.map((w) => w.side));
    const need = 2 - activeWingmen.length;
    let spawned = 0;
    for (let i = 0; i < this.wingmen.length && spawned < need; i++) {
      const w = this.wingmen[i];
      if (w.active) continue;
      const side: -1 | 1 = !usedSides.has(-1) ? -1 : !usedSides.has(1) ? 1 : (spawned % 2 === 0 ? -1 : 1);
      usedSides.add(side);
      w.active = true;
      w.side = side;
      w.state = 'enter';
      w.ttl = duration;
      w.fireTimer = 0.15 + spawned * 0.08;
      w.blockLeft = 2;
      w.x = clamp(px + w.side * 90, 30, GAME_WIDTH - 30);
      w.y = GAME_HEIGHT + 70;
      w.sprite.clearTint();
      w.sprite.setPosition(w.x, w.y).setVisible(true).setAlpha(1);
      spawned += 1;
    }
    this.scene.audio.playSfx('radioCall');
    this.scene.audio.playSfx('jetFlyby');
    this.radioBanner('EAGLE-1 / EAGLE-2', t('radio.wingArrive', { s: duration.toFixed(0) }), '#5fe8ff');
  }

  /** AI mirror copilot: autonomous dodge brain, matching fire, pickup ferry and 3 bullet blocks. */
  callCopilot(): void {
    const scene = this.scene;
    const c = this.copilot;
    // V2 #5: AI-regulated buff persistence stretches copilot uptime too.
    const duration = (COPILOT_DURATION[scene.run.difficulty] ?? 16)
      * (scene.perks?.effects.supportDurationMult ?? 1)
      * scene.aiDirector.modifiers.buffDurationMult;
    if (c.active) {
      c.ttl = duration;
      c.maxTtl = duration;
      c.blockLeft = 3;
      scene.audio.playSfx('radioCall');
      this.radioBanner('AI ACE ONLINE', t('radio.copilot'), '#56f7ff');
      return;
    }
    const player = scene.player;
    const flank = player.x < GAME_WIDTH / 2 ? 1 : -1;
    c.active = true;
    c.x = clamp(player.x + flank * 64, 40, GAME_WIDTH - 40);
    c.y = clamp(player.y - 24, 180, GAME_HEIGHT - 140);
    c.ttl = duration;
    c.maxTtl = duration;
    c.fireTimer = 0.12;
    c.blockLeft = 3;
    c.trailTimer = 0;
    c.trailHead = 0;
    for (let i = 0; i < COPILOT_TRAIL_COUNT; i++) {
      c.trailX[i] = c.x;
      c.trailY[i] = c.y;
      c.trails[i].setVisible(false).setAlpha(0);
    }
    c.sprite.clearTint();
    c.sprite.setPosition(c.x, c.y).setVisible(true).setAlpha(0.86).setRotation(0);
    this.copilotPilot.reset();
    scene.audio.playSfx('radioCall');
    scene.audio.playSfx('energy');
    this.radioBanner('AI ACE ONLINE', t('radio.copilot'), '#56f7ff');
  }

  private deactivateCopilot(): void {
    const c = this.copilot;
    c.active = false;
    c.ttl = 0;
    c.blockLeft = 0;
    c.sprite.setVisible(false);
    for (let i = 0; i < c.trails.length; i++) c.trails[i].setVisible(false).setAlpha(0);
  }

  private copilotFire(c: CopilotState): void {
    const scene = this.scene;
    const wt = scene.player.weaponType;
    const lv = scene.player.weaponLevel;
    const frame = wt === 'red' ? 'pb_red' : wt === 'blue' ? 'pb_blue' : 'pb_purple';
    const speed = WEAPONS[wt].levels[Math.min(lv, WEAPONS[wt].levels.length) - 1]?.speed ?? 1000;
    scene.fx.spawnMuzzleFlash(c.x, c.y - 16, -90, 0.42, WEAPONS[wt].color);
    scene.playerBullets.spawn({
      owner: 'player',
      x: c.x,
      y: c.y - 16,
      vx: 0,
      vy: -speed,
      damage: (1.4 + lv * 0.2) * (scene.perks?.effects.supportPowerMult ?? 1),
      frame,
      radius: 5,
      pierce: wt === 'blue' ? 2 : 0,
      homing: wt === 'purple',
      turnRate: 5,
      targetGetter: scene.getHomingTarget,
      alignToVelocity: false,
      fromCopilot: true,
      blend: Phaser.BlendModes.ADD,
    });
  }

  private updateCopilot(time: number, dt: number): void {
    const scene = this.scene;
    const c = this.copilot;
    const g = this.copilotBeamGfx;
    g.clear();
    if (this.copilotBeamTimer > 0) {
      this.copilotBeamTimer = Math.max(0, this.copilotBeamTimer - dt);
      const a = this.copilotBeamTimer / 0.22;
      const px = scene.player.x;
      const py = scene.player.y;
      g.lineStyle(4.5, 0x56f7ff, 0.32 * a);
      g.lineBetween(this.copilotBeamX, this.copilotBeamY, px, py);
      g.lineStyle(1.6, 0xffffff, 0.8 * a);
      g.lineBetween(this.copilotBeamX, this.copilotBeamY, px, py);
      g.fillStyle(0x56f7ff, 0.75 * a);
      g.fillCircle(this.copilotBeamX, this.copilotBeamY, 5);
      g.fillStyle(0xffffff, 0.85 * a);
      g.fillCircle(px, py, 2.6);
    }
    if (!c.active) return;

    const out = this.copilotPilot.compute(scene, c.x, c.y, 'copilot', dt);
    c.x = clamp(c.x + out.vx * dt, 26, GAME_WIDTH - 26);
    c.y = clamp(c.y + out.vy * dt, 110, GAME_HEIGHT - 100);
    c.ttl -= dt;
    if (c.ttl <= 0) {
      this.deactivateCopilot();
      return;
    }

    // Reused holographic after-image trail (fixed ring buffer, no per-frame allocations).
    c.trailTimer -= dt;
    if (c.trailTimer <= 0) {
      c.trailTimer = 0.045;
      c.trailHead = (c.trailHead + 1) % COPILOT_TRAIL_COUNT;
      c.trailX[c.trailHead] = c.x;
      c.trailY[c.trailHead] = c.y;
    }
    for (let i = 0; i < COPILOT_TRAIL_COUNT; i++) {
      const idx = (c.trailHead - 1 - i + COPILOT_TRAIL_COUNT * 2) % COPILOT_TRAIL_COUNT;
      const tr = c.trails[i];
      tr.setPosition(c.trailX[idx], c.trailY[idx]);
      tr.setVisible(true);
      tr.setAlpha(0.24 * (1 - i / COPILOT_TRAIL_COUNT));
      tr.setScale(1 - i * 0.045);
    }
    c.sprite.setPosition(c.x, c.y);
    c.sprite.setAlpha(0.8 + Math.sin(time * 0.02) * 0.08);
    c.sprite.setRotation(clamp(out.vx / 520, -0.28, 0.28));

    // Matching-element support fire
    c.fireTimer -= dt;
    if (c.fireTimer <= 0 && scene.canPlayerShoot()) {
      c.fireTimer = scene.player.weaponType === 'blue' ? 0.22 : 0.17;
      this.copilotFire(c);
    }

    // Pickup ferry: collects medals / regular loot and beams data back to the player.
    const pickups = scene.pickups.getChildren();
    for (let i = 0; i < pickups.length; i++) {
      const p = pickups[i] as Pickup;
      if (!p.active) continue;
      if (Math.hypot(p.x - c.x, p.y - c.y) <= 27) {
        const px = p.x;
        const py = p.y;
        scene.lootSystem?.onCollect(p);
        this.copilotBeamTimer = 0.22;
        this.copilotBeamX = px;
        this.copilotBeamY = py;
        scene.fx.pulseRing(px, py, 0x56f7ff, 0.12, 0.72, 240, 0.55);
      }
    }

    // Block up to 3 small bullets near itself / along its tangent path.
    if (c.blockLeft > 0) {
      const bullets = scene.enemyBullets.getChildren();
      for (let i = 0; i < bullets.length; i++) {
        const b = bullets[i] as Bullet;
        if (!b.active || b.isHeavy) continue;
        if (Math.hypot(b.x - c.x, b.y - c.y) < 22) {
          c.blockLeft -= 1;
          scene.fx.hitSpark(b.x, b.y, 0x56f7ff, 3);
          scene.fx.pulseRing(c.x, c.y, 0x56f7ff, 0.16, 1.35, 300, 0.75);
          b.deactivate();
          break;
        }
      }
    }
  }

  /** 3 heavy bombers sweep upward in V formation, carpet-bombing and clearing bullets. */
  callAirstrike(): void {
    const px = this.scene.player.x;
    const offsets = [-110, 0, 110];
    for (let i = 0; i < this.bombers.length; i++) {
      const b = this.bombers[i];
      b.active = true;
      b.slot = i;
      b.x = clamp(px + offsets[i], 55, GAME_WIDTH - 55);
      b.y = GAME_HEIGHT + 80 + (i === 1 ? -70 : 0);
      b.bombTimer = 0.12 + i * 0.05;
      b.bombsLeft = 4;
      b.sprite.setPosition(b.x, b.y).setVisible(true).setAlpha(1);
    }
    this.scene.audio.playSfx('radioCall');
    this.scene.audio.playSfx('jetFlyby');
    this.radioBanner('HAMMER SQUADRON', t('radio.airstrike'), '#ffb347');
  }

  /** Locks the highest-HP threat, shows a 1.0s crosshair, then burns with an orbital ion beam. */
  callOrbital(): void {
    const scene = this.scene;
    let x = GAME_WIDTH / 2;
    let targetY = 220;
    let bestHp = -1;
    const boss = scene.boss;
    if (boss.isAlive && boss.state === 'active') {
      x = boss.x;
      targetY = boss.y;
      bestHp = boss.hp;
    } else if (scene.miniBoss && scene.miniBoss.isAlive && scene.miniBoss.state === 'active') {
      x = scene.miniBoss.x;
      targetY = scene.miniBoss.y;
      bestHp = scene.miniBoss.hp;
    } else {
      const list = scene.enemies.getChildren();
      for (let i = 0; i < list.length; i++) {
        const e = list[i] as Enemy;
        // V3 入屏保护: the orbital strike never locks units still entering the arena.
        if (!e.active || e.dying || e.y < HOMING_LOCK_MIN_Y) continue;
        const score = e.hp * (e.elite ? 1.6 : 1);
        if (score > bestHp) {
          bestHp = score;
          x = e.x;
          targetY = e.y;
        }
      }
    }
    this.orbital.active = true;
    this.orbital.phase = 'warn';
    this.orbital.timer = 1.0;
    this.orbital.x = clamp(x, 40, GAME_WIDTH - 40);
    this.orbital.targetY = targetY;
    this.orbital.damageTimer = 0;
    this.orbital.medalTimer = 0;
    this.orbital.haloTimer = 0;
    this.orbital.hasTarget = bestHp >= 0;
    scene.audio.playSfx('radioCall');
    scene.audio.playSfx('orbitalCharge');
    this.radioBanner('ORBITAL COMMAND', bestHp >= 0 ? t('radio.orbitalTarget') : t('radio.orbitalArea'), '#c4b5fd');
  }

  private detonateBomb(x: number, y: number): void {
    const scene = this.scene;
    scene.fx.spawnExplosion(x, y, 1.45, true, 0xffb347, true);
    const now = scene.time.now;
    if (now - this.lastBombShakeAt >= 140) {
      this.lastBombShakeAt = now;
      scene.fx.shake(90, 0.006);
    }
    const fx = this.scene.perks?.effects;
    const radius = 145 * (fx?.blastRadiusMult ?? 1);
    const power = fx?.supportPowerMult ?? 1;
    const list = scene.enemies.getChildren();
    for (let i = 0; i < list.length; i++) {
      const e = list[i] as Enemy;
      if (!e.active || e.dying) continue;
      if (Math.hypot(e.x - x, e.y - y) <= radius) e.takeDamage(28 * power, x, y);
    }
    const boss = scene.boss;
    if (boss.isAlive && boss.state === 'active') {
      if (Math.hypot(boss.x - x, boss.y - y) <= 175 * (fx?.blastRadiusMult ?? 1)) {
        boss.damageCore(34 * power);
      }
      // Carpet bombs also crack armored boss turrets.
      const parts = boss.partGroup.getChildren();
      for (let i = 0; i < parts.length; i++) {
        const p = parts[i] as Phaser.Physics.Arcade.Image;
        if (!p.active) continue;
        if (Math.hypot(p.x - x, p.y - y) <= 120 * (fx?.blastRadiusMult ?? 1)) {
          const idx = p.getData('partIndex') as number | undefined;
          if (idx !== undefined) boss.damagePart(idx, 34 * power, p.x, p.y);
        }
      }
    }
    const mini = scene.miniBoss;
    if (mini && mini.isAlive && mini.state === 'active') {
      if (Math.hypot(mini.x - x, mini.y - y) <= 175 * (fx?.blastRadiusMult ?? 1)) {
        mini.damageCore(34 * power);
      }
      const mparts = mini.partGroup.getChildren();
      for (let i = 0; i < mparts.length; i++) {
        const p = mparts[i] as Phaser.Physics.Arcade.Image;
        if (!p.active) continue;
        if (Math.hypot(p.x - x, p.y - y) <= 120 * (fx?.blastRadiusMult ?? 1)) {
          const idx = p.getData('partIndex') as number | undefined;
          if (idx !== undefined) mini.damagePart(idx, 34 * power, p.x, p.y);
        }
      }
    }
    const clearRadius = 150 * (fx?.blastRadiusMult ?? 1);
    const shellBullets = scene.enemyBullets.getChildren();
    for (let bi = 0; bi < shellBullets.length; bi++) {
      const b = shellBullets[bi] as Bullet;
      if (!b.active) continue;
      if (Math.hypot(b.x - x, b.y - y) <= clearRadius) {
        scene.fx.graze(b.x, b.y);
        b.deactivate();
      }
    }
  }

  private wingmanFire(w: Wingman): void {
    const scene = this.scene;
    const wt = scene.player.weaponType;
    const lv = scene.player.weaponLevel;
    const frame = wt === 'red' ? 'pb_red' : wt === 'blue' ? 'pb_blue' : 'pb_purple';
    const speed = WEAPONS[wt].levels[Math.min(lv, WEAPONS[wt].levels.length) - 1]?.speed ?? 1000;
    scene.fx.spawnMuzzleFlash(w.x, w.y - 18, -90, 0.42, WEAPONS[wt].color);
    scene.playerBullets.spawn({
      owner: 'player',
      x: w.x,
      y: w.y - 18,
      vx: 0,
      vy: -speed,
      damage: (1.4 + lv * 0.2) * (scene.perks?.effects.supportPowerMult ?? 1),
      frame,
      radius: 5,
      pierce: wt === 'blue' ? 2 : 0,
      homing: wt === 'purple',
      turnRate: 5,
      targetGetter: scene.getHomingTarget,
      alignToVelocity: false,
      blend: Phaser.BlendModes.ADD,
    });
  }

  update(time: number, delta: number): void {
    const scene = this.scene;
    const dt = Math.min(0.05, delta / 1000);
    const player = scene.player;
    const wt = player.weaponType;
    const wc = WEAPONS[wt].color;

    // ---- Wingmen ----
    for (let i = 0; i < this.wingmen.length; i++) {
      const w = this.wingmen[i];
      if (!w.active) continue;
      if (w.state === 'enter') {
        const ty = player.y + 34;
        w.y -= 760 * dt;
        w.x += (clamp(player.x + w.side * 76, 28, GAME_WIDTH - 28) - w.x) * Math.min(1, dt * 8);
        if (w.y <= ty) { w.y = ty; w.state = 'follow'; }
      } else if (w.state === 'follow') {
        w.ttl -= dt;
        const tx = clamp(player.x + w.side * 76, 28, GAME_WIDTH - 28);
        const ty = player.y + 34 + Math.sin(time * 0.004 + i) * 6;
        w.x += (tx - w.x) * Math.min(1, dt * 12);
        w.y += (ty - w.y) * Math.min(1, dt * 12);
        w.sprite.setRotation(clamp((tx - w.x) / 180, -0.3, 0.3));
        w.fireTimer -= dt;
        if (w.fireTimer <= 0 && scene.canPlayerShoot()) {
          w.fireTimer = wt === 'blue' ? 0.22 : 0.17;
          this.wingmanFire(w);
        }
        // Block up to 2 small bullets per wingman
        if (w.blockLeft > 0) {
          const nearBullets = scene.enemyBullets.getChildren();
          for (let bi = 0; bi < nearBullets.length; bi++) {
            const b = nearBullets[bi] as Bullet;
            if (!b.active || b.isHeavy || w.blockLeft <= 0) continue;
            if (Math.hypot(b.x - w.x, b.y - w.y) < 20) {
              w.blockLeft -= 1;
              scene.fx.hitSpark(b.x, b.y, this.stageTheme(), 3);
              scene.fx.pulseRing(w.x, w.y, wc, 0.12, 0.52, 240, 0.6);
              b.deactivate();
            }
          }
        }
        if (w.ttl <= 0) w.state = 'exit';
      } else {
        w.y -= 520 * dt;
        w.x += w.side * 90 * dt;
        if (w.y < -80) {
          w.active = false;
          w.sprite.setVisible(false);
          continue;
        }
      }
      w.sprite.setPosition(w.x, w.y);
    }

    // ---- Airstrike bombers ----
    for (let i = 0; i < this.bombers.length; i++) {
      const b = this.bombers[i];
      if (!b.active) continue;
      b.y -= 520 * dt;
      b.sprite.setPosition(b.x, b.y);
      b.bombTimer -= dt;
      if (b.bombsLeft > 0 && b.bombTimer <= 0 && b.y > 40 && b.y < GAME_HEIGHT - 40) {
        b.bombsLeft -= 1;
        b.bombTimer = 0.26;
        this.detonateBomb(b.x, Math.min(GAME_HEIGHT - 40, b.y + 36));
      }
      if (b.y < -90 || (b.bombsLeft <= 0 && b.y < -60)) {
        b.active = false;
        b.sprite.setVisible(false);
      }
    }

    // ---- AI mirror copilot ----
    this.updateCopilot(time, dt);

    // ---- Orbital ion beam ----
    const o = this.orbital;
    this.warnGfx.clear();
    this.beamGfx.clear();
    if (!o.active) return;
    o.timer -= dt;
    if (o.phase === 'warn') {
      const pulse = 0.5 + 0.5 * Math.sin(time * 0.022);
      const g = this.warnGfx;
      g.lineStyle(2, 0xc4b5fd, 0.45 + pulse * 0.5);
      g.strokeCircle(o.x, o.targetY, 20 + (1 - o.timer) * 28);
      g.lineStyle(1.4, 0x7ef5ff, 0.5 + pulse * 0.4);
      g.lineBetween(o.x - 46, o.targetY, o.x + 46, o.targetY);
      g.lineBetween(o.x, o.targetY - 46, o.x, o.targetY + 46);
      g.lineStyle(1, 0xc4b5fd, 0.25);
      g.lineBetween(o.x, 0, o.x, GAME_HEIGHT);
      if (o.timer <= 0) {
        o.phase = 'burn';
        o.timer = 2.5
          * (scene.perks?.effects.supportDurationMult ?? 1)
          * scene.aiDirector.modifiers.buffDurationMult;
        o.damageTimer = 0;
        o.medalTimer = 0;
        scene.audio.playSfx('orbitalBeam');
        scene.fx.shake(320, 0.014);
        // Orbital ion impact: short radial shockwave + pooled beam light.
        scene.postFx?.triggerShock(0.018, 300);
        scene.lightRig?.flashExplosion(o.x, o.targetY, 2.2, this.stageTheme());
      }
      return;
    }
    // Burn phase: gradient blue ion column + white core + sparks
    const g = this.beamGfx;
    const flick = 0.85 + Math.sin(time * 0.06) * 0.15;
    const tc = this.stageTheme();
    g.fillStyle(tc, 0.20 * flick);
    g.fillRect(o.x - 54, 0, 108, GAME_HEIGHT);
    g.fillStyle(tc, 0.46 * flick);
    g.fillRect(o.x - 28, 0, 56, GAME_HEIGHT);
    g.fillStyle(0xffffff, 0.92);
    g.fillRect(o.x - 10, 0, 20, GAME_HEIGHT);
    g.fillStyle(0xe8fbff, 0.9);
    for (let y = 0; y < GAME_HEIGHT; y += 72) {
      const jx = o.x + Math.sin(time * 0.03 + y) * 26;
      g.fillCircle(jx, (y + time * 0.45) % GAME_HEIGHT, 2.2);
    }
    o.damageTimer -= dt;
    o.medalTimer -= dt;
    o.haloTimer -= dt;
    if (o.damageTimer <= 0) {
      o.damageTimer = 0.18;
      const power = scene.perks?.effects.supportPowerMult ?? 1;
      let hitAny = false;
      let hitX = o.x;
      let hitY = o.targetY;
      const list = scene.enemies.getChildren();
      for (let i = 0; i < list.length; i++) {
        const e = list[i] as Enemy;
        if (e.active && !e.dying && Math.abs(e.x - o.x) <= 58) {
          e.takeDamage(24 * power, o.x, e.y);
          scene.fx.spawnHitSparks(e.x, e.y, 0, -400, false, 3);
          hitAny = true;
          hitX = e.x;
          hitY = e.y;
        }
      }
      const boss = scene.boss;
      if (boss.isAlive && boss.state === 'active' && Math.abs(boss.x - o.x) <= 80) {
        boss.damageCore(30 * power);
        hitAny = true;
        hitX = boss.x;
        hitY = boss.y;
      }
      const mini = scene.miniBoss;
      if (mini && mini.isAlive && mini.state === 'active' && Math.abs(mini.x - o.x) <= 80) {
        mini.damageCore(30 * power);
        hitAny = true;
        hitX = mini.x;
        hitY = mini.y;
      }
      if (hitAny && o.haloTimer <= 0) {
        o.haloTimer = 0.32;
        scene.fx.pulseRing(hitX, hitY, 0xc4b5fd, 0.22, 1.5, 320, 0.58);
      }
      o.hasTarget = hitAny;
      const beamBullets = scene.enemyBullets.getChildren();
      for (let bi = 0; bi < beamBullets.length; bi++) {
        const b = beamBullets[bi] as Bullet;
        if (!b.active) continue;
        if (Math.abs(b.x - o.x) <= 58) b.deactivate();
      }
    }
    if (o.medalTimer <= 0) {
      o.medalTimer = 0.42;
      // Only shower medals while the beam is actually burning a target.
      if (o.hasTarget) scene.lootSystem?.spawnMedalSh(o.x, 3, 400, -100, o.targetY);
    }
    if (o.timer <= 0) {
      o.active = false;
      this.beamGfx.clear();
    }
  }

  /** Complete cleanup on stage switch / restart. */
  reset(): void {
    for (let i = 0; i < this.wingmen.length; i++) {
      this.wingmen[i].active = false;
      this.wingmen[i].sprite.setVisible(false);
    }
    for (let i = 0; i < this.bombers.length; i++) {
      this.bombers[i].active = false;
      this.bombers[i].sprite.setVisible(false);
    }
    this.orbital.active = false;
    this.warnGfx.clear();
    this.beamGfx.clear();
    this.copilotBeamGfx.clear();
    this.copilotBeamTimer = 0;
    this.copilotPilot.reset();
    this.deactivateCopilot();
  }

  destroy(): void {
    this.reset();
    for (const w of this.wingmen) if (w.sprite.scene) w.sprite.destroy();
    for (const b of this.bombers) if (b.sprite.scene) b.sprite.destroy();
    if (this.copilot.sprite.scene) this.copilot.sprite.destroy();
    for (const tr of this.copilot.trails) if (tr.scene) tr.destroy();
    if (this.warnGfx.scene) this.warnGfx.destroy();
    if (this.beamGfx.scene) this.beamGfx.destroy();
    if (this.copilotBeamGfx.scene) this.copilotBeamGfx.destroy();
    this.wingmen = [];
    this.bombers = [];
  }
}
