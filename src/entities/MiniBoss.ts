import Phaser from 'phaser';
import { DEPTH, EVENTS, GAME_HEIGHT, GAME_WIDTH, clamp, radToDeg } from '../constants';
import type { MiniBossAttack, MiniBossDef } from '../config/miniBosses';
import { disablePooledBody, enablePooledBody, setWorldCircleBody } from '../core/PhysicsLifecycle';
import { HdAssetLoader } from '../core/HdAssetLoader';
import { quality } from '../core/Quality';
import { t } from '../i18n';
import { addInternalGlow } from '../systems/PostFx';
import { ShieldHalo } from './ShieldHalo';
import type { GameScene } from '../scenes/GameScene';

const MINI_BOSS_Y = 205;
const FLASH_COOLDOWN_MS = 110;
/** Turret art muzzle tip sits 14px below the pod centre (BossArt contract). */
const TURRET_MUZZLE_DY = 14;
/** Sweeping-beam arc is hard-clamped so there is always a walkable gap. */
const SWEEP_AMP_MIN = 25;
const SWEEP_AMP_MAX = 40;

interface MiniPart {
  sprite: Phaser.Physics.Arcade.Image;
  hp: number;
  maxHp: number;
  alive: boolean;
  ox: number;
  oy: number;
}

/**
 * Act-ending Mini-Boss with a bespoke procedural hull, dedicated destructible
 * turrets and a per-stage weapon rotation drawn from the Boss weapon library
 * (sweeping lasers, cluster shells, sine ribbons, delayed homing salvos,
 * boomerang blades, lance volleys). All lasers stay anchored to the live
 * hull/turret muzzles every frame (error <= 2px); all bullet emissions go
 * through the global enemy-bullet soft cap.
 */
export class MiniBoss extends Phaser.Physics.Arcade.Sprite {
  declare scene: GameScene;

  def: MiniBossDef | null = null;
  partGroup: Phaser.Physics.Arcade.Group;
  hp = 1;
  maxHp = 1;
  state: 'idle' | 'enter' | 'active' | 'dying' | 'dead' = 'idle';
  /** 0 = normal, 1 = enraged below 50% HP. */
  phaseIndex = 0;
  overtimeLevel = 0;
  actNumber = 1;
  /** AI-regulated hex energy shield (amber), present from act 2 / OT / hard. */
  shield: ShieldHalo | null = null;

  private parts: MiniPart[] = [];
  private timers: Phaser.Time.TimerEvent[] = [];
  private attackTimer = 1.2;
  private attackIndex = 0;
  private hoverTime = 0;
  private lastFlashTime = 0;
  private ribbonPhase = 0;
  private lastTurretOffsets: [number, number][] = [[-52, 10], [52, 10]];
  /** v3.4 advanced-ballistics rotation cursor. */
  private advCursor = 0;
  /** Flagship-tier internal Glow filter on the mini-boss hull (created lazily). */
  private coreGlow: Phaser.Filters.Glow | null = null;

  constructor(scene: GameScene) {
    super(scene, GAME_WIDTH / 2, -140, 'mb_drillbastion');
    this.scene = scene;
    scene.add.existing(this);
    scene.physics.add.existing(this);
    this.setDepth(DEPTH.BOSS);
    const body = this.body as Phaser.Physics.Arcade.Body;
    body.setAllowGravity(false);
    disablePooledBody(this);
    this.partGroup = scene.physics.add.group();
  }

  get isAlive(): boolean {
    return this.state === 'enter' || this.state === 'active';
  }

  get alivePartCount(): number {
    let n = 0;
    for (const p of this.parts) if (p.alive) n++;
    return n;
  }

  get totalPartCount(): number {
    return this.parts.length;
  }

  setup(def: MiniBossDef, hp: number, overtimeLevel: number, actNumber: number): void {
    this.clearTimers();
    this.destroyParts();
    this.def = def;
    this.lastTurretOffsets = def.partOffsets;
    // AI-regulated persistence: HP passes through the artillery bossHpMult
    // (folded in by GameScene before this call).
    this.maxHp = Math.max(30, Math.round(hp));
    this.hp = this.maxHp;
    this.overtimeLevel = Math.max(0, overtimeLevel);
    this.actNumber = Math.max(1, actNumber);
    this.state = 'enter';
    this.phaseIndex = 0;
    this.attackTimer = 1.15;
    this.attackIndex = 0;
    this.hoverTime = 0;
    this.lastFlashTime = 0;
    this.ribbonPhase = Phaser.Math.Between(0, 360) * (Math.PI / 180);
    this.advCursor = 0;

    this.setData('baseTint', undefined);
    this.clearTint();
    this.setTintMode(Phaser.TintModes.MULTIPLY);
    // Bespoke art at native scale — NO boss-texture reuse, NO tint re-skin.
    this.setTexture(def.texture);
    HdAssetLoader.applyTexture(this, def.texture);
    this.setOrigin(0.5, 0.5);
    this.setScale(1);
    this.scene.lightRig?.attach(this, true);
    this.refreshQualityFx();
    this.setRotation(0);
    this.setAlpha(1);
    this.setDepth(DEPTH.BOSS);
    enablePooledBody(this, GAME_WIDTH / 2, -130);
    const body = this.body as Phaser.Physics.Arcade.Body;
    body.setAllowGravity(false);
    const r = def.radius;
    setWorldCircleBody(this, r);
    this.setVelocity(0, 0);
    this.createParts(def);
    if (this.shield) this.shield.detach();
    if (this.scene.aiDirector.wantsMiniBossShield(this.actNumber, this.overtimeLevel)) {
      const ai = this.scene.aiDirector;
      if (!this.shield) this.shield = new ShieldHalo();
      const self = this;
      this.shield.attach(
        this.scene,
        ai.enemyShieldHp('miniboss'),
        Math.round(ai.enemyShieldTtlMs() * 1.35),
        0xffc857,
        this.scene.time.now,
        () => {
          self.scene.fx.popupText(self.x, self.y - 52, t('miniboss.shieldBreak'), '#ffd76a', 20);
          self.attackTimer += 0.5;
        },
      );
    }
  }

  private createParts(def: MiniBossDef): void {
    def.partOffsets.forEach(([ox, oy], i) => {
      const sprite = this.partGroup.create(this.x + ox, this.y + oy, def.turretTexture) as Phaser.Physics.Arcade.Image;
      enablePooledBody(sprite, this.x + ox, this.y + oy);
      sprite.setDepth(DEPTH.BOSS + 1);
      // Each turret is its own lit object (Containers / parents never share lighting state).
      HdAssetLoader.applyTexture(sprite, def.turretTexture);
      sprite.setScale(1);
      this.scene.lightRig?.attach(sprite, true);
      const body = sprite.body as Phaser.Physics.Arcade.Body;
      body.setAllowGravity(false);
      const pr = 15;
      setWorldCircleBody(sprite, pr);
      sprite.setData('partIndex', i);
      sprite.setData('baseTint', undefined);
      sprite.setTintMode(Phaser.TintModes.MULTIPLY);
      const maxHp = Math.max(14, Math.round(this.maxHp * 0.16));
      this.parts.push({ sprite, hp: maxHp, maxHp, alive: true, ox, oy });
    });
  }

  private destroyParts(): void {
    for (const p of this.parts) {
      this.scene.lightRig?.detach(p.sprite);
      if (p.sprite.scene) p.sprite.destroy();
    }
    this.parts = [];
    const group = this.partGroup as unknown as { children?: Iterable<Phaser.GameObjects.GameObject> } | undefined;
    if (group?.children) {
      const children = Array.from(group.children);
      for (let i = children.length - 1; i >= 0; i--) {
        const c = children[i] as Phaser.GameObjects.GameObject & { scene?: Phaser.Scene };
        this.scene.lightRig?.detach(c);
        if (c.scene) c.destroy();
      }
    }
  }

  private addTimer(delayMs: number, cb: () => void): void {
    const t = this.scene.time.delayedCall(delayMs, () => {
      if (this.active && this.state === 'active') cb();
    });
    this.timers.push(t);
  }

  private clearTimers(): void {
    for (const t of this.timers) t.remove(false);
    this.timers = [];
  }

  /** Live energy-core anchor (moves with the hull every frame). */
  private corePos(): { x: number; y: number } {
    const off = this.def?.coreOffset ?? [0, 0];
    return { x: this.x + off[0], y: this.y + off[1] };
  }

  /**
   * Live turret muzzle anchor: exact def offset relative to the moving hull.
   * Using the def offsets (instead of the pulsing sprite centre) keeps the
   * laser anchor within 2px of the painted barrel at all times.
   */
  private muzzlePos(i: number): { x: number; y: number } {
    const offs = this.def?.muzzleOffsets ?? [[-52, 24], [52, 24]];
    const off = offs[((i % offs.length) + offs.length) % offs.length];
    return { x: this.x + off[0], y: this.y + off[1] };
  }

  private turretPos(i: number): { x: number; y: number } | null {
    const p = this.parts[i];
    if (!p || !p.alive || !p.sprite.active) return null;
    return { x: p.sprite.x, y: p.sprite.y + TURRET_MUZZLE_DY };
  }

  private aimDeg(): number {
    const c = this.corePos();
    const p = this.scene.player;
    return radToDeg(Math.atan2(p.y - c.y, p.x - c.x));
  }

  private flashHit(target: Phaser.GameObjects.Sprite | Phaser.GameObjects.Image = this): void {
    const now = this.scene.time.now;
    if (now - this.lastFlashTime < FLASH_COOLDOWN_MS) return;
    this.lastFlashTime = now;
    this.scene.fx.hitFlash(target);
  }

  damageCore(amount: number): number {
    if (this.state !== 'active') return 0;
    if (this.shield && this.shield.isActive) {
      const leftover = this.shield.absorb(amount, this.x, this.y + 30);
      if (leftover <= 0) return 0;
      amount = leftover;
    }
    const reduced = this.alivePartCount > 0 ? 0.5 : 1;
    const applied = amount * reduced;
    this.hp -= applied;
    this.flashHit(this);
    if (this.hp <= 0) {
      this.hp = 0;
      this.die();
    } else if (this.phaseIndex === 0 && this.hp <= this.maxHp * 0.5) {
      this.phaseIndex = 1;
      this.clearTimers();
      // AI artillery: enrage re-engagement pace + AI-regulated armour regeneration.
      const art = this.scene.aiDirector.artillery;
      this.attackTimer = 1.05 * art.phasePaceMult;
      if (art.bossRegenFrac > 0.001) {
        const heal = Math.round(this.maxHp * art.bossRegenFrac * 0.6);
        if (heal > 0) this.hp = Math.min(this.maxHp * 0.62, this.hp + heal);
      }
      // v3.4: NORMAL/HARD re-arm a fresh shield segment when entering enrage phase.
      if (this.scene.aiDirector.spec.id !== 'easy'
        && this.scene.aiDirector.wantsMiniBossShield(this.actNumber, this.overtimeLevel)) {
        const ai = this.scene.aiDirector;
        if (!this.shield) this.shield = new ShieldHalo();
        const self = this;
        this.shield.attach(
          this.scene,
          ai.enemyShieldHp('miniboss'),
          Math.round(ai.enemyShieldTtlMs() * 1.35),
          0xffc857,
          this.scene.time.now,
          () => {
            self.scene.fx.popupText(self.x, self.y - 52, t('miniboss.shieldBreak'), '#ffd76a', 20);
            self.attackTimer += 0.5;
          },
        );
      }
      const acc = this.def?.accent ?? 0xffc857;
      this.scene.fx.pulseRing(this.x, this.y, acc, 0.25, 3.2, 560, 0.9);
      this.scene.fx.shake(220, 0.01);
      this.scene.fx.popupText(this.x, this.y - 44, t('miniboss.enrage'), '#ff8a6a', 20);
      this.scene.audio.playSfx('warning');
      this.scene.events.emit(EVENTS.TOAST, { text: t('miniboss.enrageToast'), color: '#ff9a6a' });
    }
    return applied;
  }

  damagePart(index: number, amount: number, hitX: number, hitY: number): number {
    if (this.state !== 'active') return 0;
    const part = this.parts[index];
    if (!part || !part.alive) return 0;
    if (this.shield && this.shield.isActive) {
      const leftover = this.shield.absorb(amount, hitX, hitY);
      if (leftover <= 0) return 0;
      amount = leftover;
    }
    part.hp -= amount;
    this.scene.fx.hitSpark(hitX, hitY, this.def?.accent ?? 0xffc857, 3);
    this.flashHit(part.sprite);
    if (part.hp <= 0) {
      part.alive = false;
      part.hp = 0;
      const px = part.sprite.x;
      const py = part.sprite.y;
      const accent = this.def?.accent;
      this.scene.fx.spawnExplosion(px, py, 1.6, false, accent);
      this.scene.fx.hitstop(30);
      this.scene.audio.playSfx('explosion');
      disablePooledBody(part.sprite);
      this.scene.addScore(900, { useCombo: false, source: 'minibossPart' });
      this.scene.onMiniBossPartDestroyed(px, py);
      if (this.alivePartCount === 0) {
        this.scene.fx.popupText(this.x, this.y + 42, t('miniboss.coreExposed'), '#ffe27a', 20);
        this.scene.audio.playSfx('secret');
        this.scene.events.emit(EVENTS.TOAST, { text: t('miniboss.coreExposedToast'), color: '#ffe27a' });
      } else {
        this.scene.fx.popupText(px, py, '+900', '#ffe27a', 15);
      }
    }
    return amount;
  }

  private startNextAttack(): void {
    const def = this.def;
    if (!def) return;
    const attacks: MiniBossAttack[] = this.phaseIndex === 1 ? def.attacksPhase2 : def.attacksPhase1;
    const name = attacks[this.attackIndex % attacks.length];
    this.attackIndex += 1;
    // v3.1: colour-matched pre-fire telegraph ring + inward embers
    {
      const c0 = this.corePos();
      def.accent && this.scene.fx.telegraphCharge(c0.x, c0.y, def.accent, def.gimmick === 'matrix' ? 240 : 220);
    }
    // v3.4: mini-bosses inherit the boss advanced ballistics at 60 % weight —
    // every 4th attack runs a lead-aim / pulse-curve / braid / hotspot pattern.
    const adv = this.pickAdvanced();
    if (adv && def.gimmick !== 'matrix') {
      this.runAdvanced(adv);
    } else if (def.gimmick === 'matrix' && this.attackIndex % 2 === 1) {
      this.runMirrorWeapon();
    } else {
      this.runAttack(name);
    }

    const art = this.scene.aiDirector.artillery;
    const ot = Math.min(4, this.overtimeLevel);
    const baseInterval = this.phaseIndex === 1 ? 1.45 : 1.9;
    const otSpeed = Math.max(0.78, 1 - 0.05 * ot);
    // v1.9: HARD 中 Boss 攻击间隔收紧 12%，EASY 放缓 10%。
    const mbDiff = this.scene.aiDirector.spec.id;
    const diffPace = mbDiff === 'hard' ? 0.88 : mbDiff === 'easy' ? 1.10 : 1;
    this.attackTimer = (baseInterval * otSpeed * art.phasePaceMult * diffPace)
      / Math.max(0.6, this.scene.aiDirector.modifiers.fireRateMult);
  }

  /** 镜像幽灵：读取 AIDirector.profile.weaponPreference 与玩家当前武器镜像对决。 */
  private runMirrorWeapon(): void {
    const s = this.scene;
    const def = this.def;
    if (!def) return;
    const wp = s.aiDirector.weaponPreference;
    const fav = wp.red >= wp.blue && wp.red >= wp.purple ? 'red' : wp.blue >= wp.purple ? 'blue' : 'purple';
    const wt = s.player.weaponType;
    // 优先镜像玩家此刻的武器；若偏好与当前不同则偶发切换为偏好武器
    const use = Math.random() < 0.6 ? wt : fav;
    const c = this.corePos();
    if (use === 'blue') {
      s.enemyLanceVolley(c.x, c.y, 3, 22, 252, def.accent);
      this.addTimer(300, () => {
        if (this.state !== 'active') return;
        const m = this.muzzlePos(0);
        s.enemyLanceVolley(m.x, m.y, 2, 12, 268, def.accent);
      });
    } else if (use === 'purple') {
      const left = this.muzzlePos(0);
      const right = this.muzzlePos(1);
      s.enemyBossMissileSalvo(left.x, left.y, 152, 164, 460, 0.6, 1);
      s.enemyBossMissileSalvo(right.x, right.y, 28, 164, 460, 0.6, -1);
      s.enemyAimedFan(c.x, c.y, 2, 14, 214);
    } else {
      s.enemyAimedFan(c.x, c.y, 4, 24, 236);
      this.addTimer(260, () => {
        if (this.state !== 'active') return;
        const q = this.corePos();
        s.enemyAimedFan(q.x, q.y, 3, 16, 248, true);
      });
    }
    s.fx.popupText(this.x, this.y - 44, use === 'blue' ? t('mirror.blue') : use === 'purple' ? t('mirror.purple') : t('mirror.red'), '#ff8ae8', 15);
  }

  /**
   * v3.4: every 4th mini-boss attack (from act 2 / enraged phase on) runs one
   * of the shared advanced ballistics, mirroring the boss arsenal at 60 % scale.
   */
  private pickAdvanced(): 'lead' | 'pulse' | 'braid' | 'hotspot' | null {
    if (this.attackIndex <= 0 || this.attackIndex % 4 !== 0) return null;
    if (this.phaseIndex < 1 && this.actNumber < 2) return null;
    const ai = this.scene.aiDirector;
    const pool: ('lead' | 'pulse' | 'braid' | 'hotspot')[] = ai.spec.id === 'easy'
      ? ['lead', 'pulse', 'braid']
      : ['lead', 'pulse', 'braid', 'hotspot'];
    const pick = pool[this.advCursor % pool.length];
    this.advCursor += 1;
    return pick;
  }

  private runAdvanced(kind: 'lead' | 'pulse' | 'braid' | 'hotspot'): void {
    const s = this.scene;
    const def = this.def;
    if (!def) return;
    const accent = def.accent;
    const art = s.aiDirector.artillery;
    const alive = (i: number) => this.parts[i]?.alive === true;
    if (kind === 'lead') {
      const c = this.corePos();
      s.enemyLeadAimFan(c.x, c.y, 3, 16, 230, false, {
        telegraphMs: 500,
        anchor: () => (this.state === 'active' ? this.corePos() : null),
        color: accent,
      });
      this.addTimer(420, () => {
        if (this.state !== 'active') return;
        const idx = alive(0) ? 0 : alive(1) ? 1 : undefined;
        const p = idx !== undefined ? this.muzzlePos(idx) : this.corePos();
        s.enemyLeadAimFan(p.x, p.y, 2, 10, 250, true, { color: accent });
      });
      return;
    }
    if (kind === 'pulse') {
      const c = this.corePos();
      const deg = radToDeg(Math.atan2(s.player.y - c.y, s.player.x - c.x));
      s.enemyPulseFan(c.x, c.y, 5, 52, deg, 296,
        { decelMs: 320, holdMs: 350, hoverSpeed: 42, burstSpeed: 330 },
        { tint: accent, trailColor: accent });
      const idx = alive(0) ? 0 : alive(1) ? 1 : undefined;
      this.addTimer(500, () => {
        if (this.state !== 'active') return;
        const p = idx !== undefined ? this.muzzlePos(idx) : this.corePos();
        s.enemyAimedFan(p.x, p.y, 2, 14, 224);
      });
      return;
    }
    if (kind === 'braid') {
      const amp = 48 * art.sineAmpMult;
      const freq = 4.4 * art.sineFreqMult;
      for (let k = 0; k < 4; k++) {
        this.addTimer(k * 170, () => {
          if (this.state !== 'active') return;
          const c = this.corePos();
          if (s.aiDirector.spec.id === 'easy') {
            s.enemySineShot(c.x, c.y, 90, 156, amp, freq, this.ribbonPhase + k * 0.8, accent);
          } else {
            s.enemyBraidShot(c.x, c.y, 1, amp, freq, this.ribbonPhase + k * 0.8, 158, accent);
          }
        });
      }
      return;
    }
    // hotspot (NORMAL/HARD): tilt one forcing burst into the player's hot lane.
    const zone = s.aiDirector.hotspotZone;
    const laneX = zone === 0 ? 78 : zone === 2 ? GAME_WIDTH - 78 : GAME_WIDTH / 2;
    const p0 = s.player;
    const c = this.corePos();
    const ang = radToDeg(Math.atan2(p0.y - c.y, (p0.x * 0.45 + laneX * 0.55) - c.x));
    s.enemyClusterShell(c.x, c.y, ang, 204, 220, accent, { count: 6 });
    this.addTimer(300, () => {
      if (this.state !== 'active') return;
      const q = this.corePos();
      s.enemyAimedFan(q.x, q.y, 2, 14, 222);
    });
  }

  private runAttack(name: MiniBossAttack): void {
    const s = this.scene;
    const def = this.def;
    if (!def) return;
    const art = s.aiDirector.artillery;
    const accent = def.accent;
    const aliveTurrets: number[] = [];
    for (let i = 0; i < this.parts.length; i++) if (this.parts[i].alive) aliveTurrets.push(i);
    const ot = Math.min(4, this.overtimeLevel);

    switch (name) {
      case 'aimedFan': {
        const c = this.corePos();
        s.enemyAimedFan(c.x, c.y, 3 + Math.min(2, ot), 30 + ot * 4, 220);
        this.addTimer(260, () => {
          const idx = aliveTurrets[0];
          const p = idx !== undefined ? this.muzzlePos(idx) : this.corePos();
          s.enemyAimedFan(p.x, p.y, 2, 16, 240);
        });
        break;
      }
      case 'ringGap': {
        const c = this.corePos();
        // v1.9: 安全缺口按难度收紧 — EASY 82° / NORMAL 68° / HARD 58°。
        const mgd = this.scene.aiDirector.spec.id;
        const gapDeg = mgd === 'hard' ? 58 : mgd === 'normal' ? 68 : 82;
        s.enemyRing(c.x, c.y, 12 + Math.min(4, ot), 168, 0, false, this.aimDeg(), gapDeg);
        this.addTimer(540, () => {
          if (this.state !== 'active') return;
          const q = this.corePos();
          s.enemyRing(q.x, q.y, 12, 176, 9, false, this.aimDeg(), gapDeg - 6);
        });
        break;
      }
      case 'spiralBurst': {
        const phase0 = Phaser.Math.Between(0, 360);
        for (let k = 0; k < 3; k++) {
          this.addTimer(k * 190, () => {
            if (this.state !== 'active') return;
            const c = this.corePos();
            s.enemySpiral(c.x, c.y, 2, phase0 + k * 28, 158);
          });
        }
        break;
      }
      case 'sweepLaser': {
        // 扫射激光: 0.8s warning line, then a slow ±25~40° sweep around the hull muzzle.
        const anchorIdx = aliveTurrets[0];
        const amp = clamp(def.params.sweepAmpDeg, SWEEP_AMP_MIN, SWEEP_AMP_MAX);
        const speed = def.params.sweepSpeedDeg * art.laserSweepMult;
        const start = anchorIdx !== undefined ? this.muzzlePos(anchorIdx) : this.corePos();
        s.spawnEnemyBeam(start.x, start.y, start.x, GAME_HEIGHT, 800, 2100, 15, accent, {
          sourceGetter: anchorIdx !== undefined
            ? () => this.muzzlePos(anchorIdx)
            : () => (this.state === 'active' ? this.corePos() : null),
          sweep: { baseDeg: 90, ampDeg: amp, speedDegPerSec: speed, len: GAME_HEIGHT },
        });
        // A few aimed shots keep pressure without stacking on the beam corridor.
        this.addTimer(1150, () => {
          if (this.state !== 'active') return;
          const q = this.corePos();
          s.enemyAimedFan(q.x, q.y, 2, 14, 205);
        });
        break;
      }
      case 'clusterSplit': {
        // 子母分裂弹: heavy shell from an alternating muzzle bursts into 6 starlets mid-screen.
        const idx = this.attackIndex % 2 === 0 ? 0 : 1;
        const anchorIdx = aliveTurrets.includes(idx) ? idx : aliveTurrets[0];
        const p = anchorIdx !== undefined ? this.muzzlePos(anchorIdx) : this.corePos();
        const splitDist = def.params.clusterSplitDist * art.clusterDelayMult;
        s.enemyClusterShell(p.x, p.y, 90 + Phaser.Math.Between(-8, 8), 205, splitDist, accent);
        this.addTimer(420, () => {
          if (this.state !== 'active') return;
          const q = this.muzzlePos(1);
          s.enemyAimedFan(q.x, q.y, 2, 18, 225);
        });
        break;
      }
      case 'sineRibbon': {
        // 正弦波纹光带: snake-shaped energy orb stream from the core.
        const amp = def.params.sineAmp * art.sineAmpMult;
        const freq = def.params.sineFreq * art.sineFreqMult;
        for (let k = 0; k < 5; k++) {
          this.addTimer(k * 150, () => {
            if (this.state !== 'active') return;
            const c = this.corePos();
            s.enemySineShot(c.x, c.y, 90, 158, amp, freq, this.ribbonPhase + k * 0.9, accent);
          });
        }
        break;
      }
      case 'homingSalvo': {
        // 延迟锁定导弹群: flung wide left/right, blink red, then slow tracking.
        const delay = Math.round(def.params.homingDelayMs * art.clusterDelayMult);
        const turn = def.params.homingTurn * s.aiDirector.modifiers.enemyMissileTurnRateMult;
        const left = aliveTurrets.includes(0) ? this.muzzlePos(0) : this.corePos();
        const right = aliveTurrets.includes(1) ? this.muzzlePos(1) : this.corePos();
        s.enemyBossMissileSalvo(left.x, left.y, 152, 168, delay, turn, 1);
        s.enemyBossMissileSalvo(right.x, right.y, 28, 168, delay, turn, -1);
        this.addTimer(520, () => {
          if (this.state !== 'active') return;
          const q = this.corePos();
          s.enemyAimedFan(q.x, q.y, 2, 12, 215);
        });
        break;
      }
      case 'bladeVolley': {
        // 回旋能量飞刃: spinning boomerang blades with accent-coloured trails.
        for (const k of [0, 1]) {
          const anchorIdx = aliveTurrets[k] ?? aliveTurrets[0];
          const p = anchorIdx !== undefined ? this.muzzlePos(anchorIdx) : this.corePos();
          this.addTimer(k * 240, () => {
            if (this.state !== 'active') return;
            const target = s.player;
            const ang = (Math.atan2(target.y - p.y, target.x - p.x) * 180) / Math.PI;
            s.enemyBlade(p.x, p.y, ang + (k === 0 ? -18 : 18), 190, accent);
          });
        }
        break;
      }
      case 'lanceVolley': {
        // 冰锥/长枪齐射: fast aligned lances with ice-coloured trails.
        const c = this.corePos();
        s.enemyLanceVolley(c.x, c.y, 3, 26 + ot * 4, 246, accent);
        this.addTimer(340, () => {
          if (this.state !== 'active') return;
          const idx = aliveTurrets[0];
          const p = idx !== undefined ? this.muzzlePos(idx) : this.corePos();
          s.enemyLanceVolley(p.x, p.y, 2, 14, 262, accent);
        });
        break;
      }
    }
  }

  /** Creates the flagship Glow filter for the mini-boss core on demand. */
  refreshQualityFx(): void {
    if (quality.profile.glow && !this.coreGlow) {
      this.coreGlow = addInternalGlow(this, this.def?.accent ?? 0xffffff, 2.2, 0, 10);
    }
    if (this.coreGlow) this.coreGlow.color = this.def?.accent ?? 0xffffff;
    this.updateGlowFx();
  }

  private updateGlowFx(): void {
    if (!this.coreGlow) return;
    const on = quality.profile.glow && (this.state === 'active' || this.state === 'enter');
    this.setRenderFilters(on);
    if (on) {
      this.coreGlow.outerStrength = 1.9 + 0.8 * (0.5 + 0.5 * Math.sin(this.scene.time.now * 0.007));
    }
  }

  tick(_time: number, delta: number): void {
    if (!this.active || this.state === 'idle' || this.state === 'dead' || this.state === 'dying') {
      if (this.coreGlow) this.setRenderFilters(false);
      return;
    }
    this.updateGlowFx();
    const dt = Math.min(0.05, delta / 1000);

    if (this.state === 'enter') {
      this.y += 108 * dt;
      this.syncParts();
      if (this.y >= MINI_BOSS_Y) {
        this.y = MINI_BOSS_Y;
        this.state = 'active';
        this.attackTimer = 1.1;
        this.scene.onMiniBossReady(this);
      }
      return;
    }

    this.hoverTime += dt;
    const range = this.phaseIndex === 1 ? 150 : 112;
    const speed = this.phaseIndex === 1 ? 0.95 : 0.72;
    this.x = clamp(GAME_WIDTH / 2 + Math.sin(this.hoverTime * speed) * range, 108, GAME_WIDTH - 108);
    this.y = MINI_BOSS_Y + Math.sin(this.hoverTime * 1.7) * 7;
    this.syncParts();
    this.shield?.tick(_time, this.x, this.y - 8, 1.15);

    const now = this.scene.time.now;
    if (this.hp <= this.maxHp * 0.5) {
      this.scene.fx.emitDamageSmoke(this.x, this.y, now, 'miniboss');
    }
    for (let i = 0; i < this.parts.length; i++) {
      const p = this.parts[i];
      if (p.alive && p.hp <= p.maxHp * 0.5) {
        this.scene.fx.emitDamageSmoke(p.sprite.x, p.sprite.y, now, `miniboss_p${i}`);
      }
    }

    this.attackTimer -= dt;
    if (this.attackTimer <= 0) this.startNextAttack();
  }

  private syncParts(): void {
    const offs = this.lastTurretOffsets;
    for (let i = 0; i < this.parts.length; i++) {
      const p = this.parts[i];
      if (p.alive) {
        p.sprite.setPosition(this.x + offs[i][0], this.y + offs[i][1]);
        const pulse = 1 + Math.sin(this.hoverTime * 5) * 0.035;
        p.sprite.setScale(pulse);
      }
    }
  }

  private die(): void {
    if (this.state === 'dying' || this.state === 'dead') return;
    this.state = 'dying';
    this.clearTimers();
    disablePooledBody(this);
    for (const part of this.parts) {
      if (part.alive) {
        part.alive = false;
        this.scene.fx.explosion(part.sprite.x, part.sprite.y, 1.4, this.def?.accent);
        disablePooledBody(part.sprite);
      }
    }
    this.scene.onMiniBossDefeated(this);
  }

  finishDeath(): void {
    this.state = 'dead';
    this.clearTimers();
    this.shield?.detach();
    this.destroyParts();
    disablePooledBody(this);
    this.clearTint();
    this.setTintMode(Phaser.TintModes.MULTIPLY);
    this.setData('baseTint', undefined);
    this.lastFlashTime = 0;
  }

  cleanup(): void {
    this.state = 'idle';
    this.clearTimers();
    this.shield?.detach();
    this.destroyParts();
    disablePooledBody(this);
    this.clearTint();
    this.setTintMode(Phaser.TintModes.MULTIPLY);
    this.setData('baseTint', undefined);
    this.lastFlashTime = 0;
  }
}

