import Phaser from 'phaser';
import { DEPTH, EVENTS, GAME_HEIGHT, GAME_WIDTH, clamp } from '../constants';
import type { BossConfig } from '../config/stages/types';
import { disablePooledBody, enablePooledBody, setWorldCircleBody } from '../core/PhysicsLifecycle';
import { HdAssetLoader } from '../core/HdAssetLoader';
import { quality } from '../core/Quality';
import { addInternalGlow } from '../systems/PostFx';
import type { GameScene } from '../scenes/GameScene';

const FLASH_COOLDOWN_MS = 110;
const BOSS_BAR_BOTTOM = 159;
const BOSS_BAR_SAFE_GAP = 24;
const BOSS_HOVER_AMPLITUDE = 8;
let bossFxSeq = 0;

interface BossPart {
  sprite: Phaser.Physics.Arcade.Image;
  hp: number;
  maxHp: number;
  alive: boolean;
  offsetX: number;
  offsetY: number;
}

interface HullDecal {
  image: Phaser.GameObjects.Image;
  offsetX: number;
  offsetY: number;
  baseAlpha: number;
  pulse: boolean;
}

type StreamKind = 'spiral' | 'twin' | 'cross' | 'lance' | 'sine' | 'vortex';

/** High-threat attacks that pre-charge a colour-matched telegraph ring at the muzzle/core. */
const BOSS_TELEGRAPH = new Set<string>([
  'spiral', 'twinSpiral', 'sweepLaser', 'clusterSplit', 'homingSalvo', 'lanceVolley',
  'flareSweep', 'inkVeil', 'refractBeams', 'prismShield', 'shardStorm', 'vortexSpiral',
  'petalBlades', 'fanArc', 'tentacleBarrage', 'segmentWhip', 'sporeBurst', 'mirrorWeapon',
  'heavyShells', 'broadside',
]);

interface AttackStream {
  kind: StreamKind;
  timeLeft: number;
  tick: number;
  timer: number;
  step: number;
  phase: number;
  /** 正弦波纹光带 params (AI artillery-regulated at stream start). */
  sineAmp?: number;
  sineFreq?: number;
}

export class Boss extends Phaser.Physics.Arcade.Sprite {
  declare scene: GameScene;

  config: BossConfig | null = null;
  partGroup: Phaser.Physics.Arcade.Group;
  hp = 1;
  maxHp = 1;
  phaseIndex = 0;
  state: 'idle' | 'enter' | 'active' | 'dying' | 'dead' = 'idle';

  private parts: BossPart[] = [];
  /** Persistent hull decals (phase cracks, destroyed-turret craters, exposed core). */
  private decals: HullDecal[] = [];
  /** Wounded turret overlays keyed by part index. */
  private partOverlays = new Map<number, Phaser.GameObjects.Image>();
  private woundedParts = new Set<number>();
  private destroyedPartOffsets: [number, number][] = [];
  private themeTint = 0xffffff;
  private hullTint = 0xffffff;
  private emberFxCooldown = 0;
  private timers: Phaser.Time.TimerEvent[] = [];
  private stream: AttackStream | null = null;
  private attackTimer = 0;
  private attackIndex = 0;
  private hoverTime = 0;
  private moveTime = 0;
  private moveFreq = 0.8;
  private moveRangeCur = 120;
  private enterY = 208;
  lastFlashTime = 0;
  private fxKey = ++bossFxSeq;
  private aimDeg = 90;
  /** Flagship-tier internal Glow filter on the core hull (created lazily). */
  private coreGlow: Phaser.Filters.Glow | null = null;
  /** 晶盾守护截止时间（prismShield 减伤）。 */
  private guardUntil = 0;

  constructor(scene: GameScene) {
    super(scene, GAME_WIDTH / 2, -160, 'boss_scorpion');
    this.scene = scene;
    scene.add.existing(this);
    scene.physics.add.existing(this);
    this.setDepth(DEPTH.BOSS);
    const body = this.body as Phaser.Physics.Arcade.Body;
    body.setAllowGravity(false);
    disablePooledBody(this);

    this.partGroup = scene.physics.add.group();
  }

  get phases() {
    return this.config?.phases ?? [];
  }

  get phase() {
    return this.phases[Math.min(this.phaseIndex, this.phases.length - 1)];
  }

  get isAlive() {
    return this.state === 'enter' || this.state === 'active';
  }

  setup(config: BossConfig, hpMultiplier = 1): void {
    this.clearTimers();
    this.stream = null;
    this.clearDecals();
    this.destroyParts();
    this.config = config;
    this.maxHp = Math.round(config.hp * hpMultiplier);
    this.hp = this.maxHp;
    this.phaseIndex = 0;
    this.state = 'enter';
    this.attackTimer = 1.4;
    this.attackIndex = 0;
    this.hoverTime = 0;
    this.moveTime = 0;
    this.enterY = 208;
    this.lastFlashTime = 0;
    this.aimDeg = 90;
    this.guardUntil = 0;

    const baseTint = this.scene.stageCfg?.theme.enemyTint ?? 0xffffff;
    this.themeTint = baseTint;
    this.hullTint = baseTint;
    this.destroyedPartOffsets = [];
    this.emberFxCooldown = 0;
    this.setData('baseTint', baseTint);
    this.clearTint();
    this.setTintMode(Phaser.TintModes.MULTIPLY);
    if (baseTint !== 0xffffff) this.setTint(baseTint);
    this.setTexture(config.texture);
    // HD hot-plug + dynamic lighting (core hull is lit and self-shadowed).
    HdAssetLoader.applyTexture(this, config.texture);
    this.setOrigin(0.5, 0.5);
    this.setScale(1);
    this.scene.lightRig?.attach(this, true);
    this.refreshQualityFx();
    this.setRotation(0);
    this.setAlpha(1);
    this.setDepth(DEPTH.BOSS);
    // Keep the boss art (and its hover swing) at least 24px below the HUD boss bar.
    this.enterY = Math.max(
      this.enterY,
      BOSS_BAR_BOTTOM + BOSS_BAR_SAFE_GAP + this.height / 2 + BOSS_HOVER_AMPLITUDE,
    );
    enablePooledBody(this, GAME_WIDTH / 2, -150);
    const body = this.body as Phaser.Physics.Arcade.Body;
    body.setAllowGravity(false);
    setWorldCircleBody(this, config.radius);
    this.setVelocity(0, 0);

    const speed = config.phases[0].moveSpeed ?? 42;
    this.moveFreq = speed * 0.018;
    this.moveRangeCur = config.phases[0].moveRange ?? 120;

    this.createParts(config);
  }

  private createParts(config: BossConfig): void {
    const offsets = config.partOffsets ?? [];
    offsets.forEach(([ox, oy], i) => {
      const sprite = this.partGroup.create(this.x + ox, this.y + oy, 'boss_part') as Phaser.Physics.Arcade.Image;
      enablePooledBody(sprite, this.x + ox, this.y + oy);
      sprite.setDepth(DEPTH.BOSS + 1);
      // Composite entities never share lighting state with their Container/Boss:
      // every turret part is lit individually.
      HdAssetLoader.applyTexture(sprite, 'boss_part');
      this.scene.lightRig?.attach(sprite, true);
      const body = sprite.body as Phaser.Physics.Arcade.Body;
      body.setAllowGravity(false);
      setWorldCircleBody(sprite, 23);
      sprite.setData('partIndex', i);
      const baseTint = (this.getData('baseTint') as number | undefined) ?? 0xffffff;
      if (baseTint !== 0xffffff) {
        sprite.setTint(baseTint).setTintMode(Phaser.TintModes.MULTIPLY).setData('baseTint', baseTint);
      }
      const maxHp = Math.max(12, Math.round(this.maxHp * 0.14));
      this.parts.push({ sprite, hp: maxHp, maxHp, alive: true, offsetX: ox, offsetY: oy });
    });
  }

  private destroyParts(): void {
    for (const p of this.parts) {
      this.scene.lightRig?.detach(p.sprite);
      if (p.sprite.scene) p.sprite.destroy();
    }
    this.parts = [];
    const children = this.partGroup.getChildren();
    for (let i = children.length - 1; i >= 0; i--) {
      const c = children[i];
      this.scene.lightRig?.detach(c);
      if (c.scene) c.destroy();
    }
  }

  /* ---- Local damage visuals (purely visual; HP / hitbox untouched) ---- */

  private clearDecals(): void {
    for (const d of this.decals) if (d.image.scene) d.image.destroy();
    this.decals = [];
    for (const img of this.partOverlays.values()) if (img.scene) img.destroy();
    this.partOverlays.clear();
    this.woundedParts.clear();
  }

  private addHullDecal(
    texture: string, ox: number, oy: number, alpha: number, pulse = false,
    scale = 1, additive = false,
  ): void {
    const img = this.scene.add.image(this.x + ox, this.y + oy, texture)
      .setDepth(DEPTH.BOSS + (additive ? 3 : 1))
      .setScale(scale)
      .setAlpha(alpha)
      .setBlendMode(additive ? Phaser.BlendModes.ADD : Phaser.BlendModes.NORMAL);
    this.decals.push({ image: img, offsetX: ox, offsetY: oy, baseAlpha: alpha, pulse });
  }

  private static multiplyTint(a: number, b: number): number {
    const ar = (a >> 16) & 0xff;
    const ag = (a >> 8) & 0xff;
    const ab = a & 0xff;
    const br = (b >> 16) & 0xff;
    const bg = (b >> 8) & 0xff;
    const bb = b & 0xff;
    return ((ar * br / 255) << 16) | ((ag * bg / 255) << 8) | ((ab * bb / 255) | 0);
  }

  /** Darken the armoured hull as phases advance; keeps hitFlash's baseTint in sync. */
  private applyPhaseDamageTint(): void {
    const shade = this.phaseIndex >= 2 ? 0x988a86 : 0xc0b3ac;
    this.hullTint = Boss.multiplyTint(this.themeTint, shade);
    this.setData('baseTint', this.hullTint);
    this.setTintMode(Phaser.TintModes.MULTIPLY);
    this.setTint(this.hullTint);
  }

  private markPartWounded(index: number, part: BossPart): void {
    if (this.woundedParts.has(index)) return;
    this.woundedParts.add(index);
    const overlay = this.scene.add.image(part.sprite.x, part.sprite.y, 'boss_dmg_part')
      .setDepth(DEPTH.BOSS + 2)
      .setAlpha(0.92);
    this.partOverlays.set(index, overlay);
    // Structural scorch tint on the surviving turret (hitFlash restores this tint).
    const tint = Boss.multiplyTint(this.hullTint, 0xc4a294);
    part.sprite.setTint(tint).setTintMode(Phaser.TintModes.MULTIPLY).setData('baseTint', tint);
    this.scene.fx.hitSpark(part.sprite.x, part.sprite.y, 0xff9a3c, 4);
  }

  private removePartOverlay(index: number): void {
    const img = this.partOverlays.get(index);
    if (img) {
      if (img.scene) img.destroy();
      this.partOverlays.delete(index);
    }
  }

  /** Exposed core glow once all turrets are gone or the final phase is reached. */
  private revealCore(): void {
    if (this.decals.some((d) => d.image.texture.key === 'boss_dmg_core')) return;
    const [cx, cy] = this.config?.coreOffset ?? [0, 26];
    this.addHullDecal('boss_dmg_core', cx, cy, 0.72, true, 1, true);
    this.scene.lightRig?.flashExplosion(this.x + cx, this.y + cy, 1.4, 0xffd76a);
  }

  private syncDecals(now: number): void {
    for (const d of this.decals) {
      if (!d.image.scene) continue;
      d.image.setPosition(this.x + d.offsetX, this.y + d.offsetY);
      if (d.pulse) {
        d.image.setAlpha(d.baseAlpha * (0.78 + 0.22 * Math.sin(now * 0.008)));
      }
    }
    for (const [i, img] of this.partOverlays) {
      const part = this.parts[i];
      if (part?.alive && img.scene) {
        img.setPosition(part.sprite.x, part.sprite.y);
        img.setRotation(part.sprite.rotation * 0.4);
      }
    }
  }

  /** Diagnostic snapshot for QA: local damage state without touching gameplay. */
  damageState(): { phaseIndex: number; woundedParts: number; destroyedParts: number; decals: number; hullTint: number } {
    return {
      phaseIndex: this.phaseIndex,
      woundedParts: this.woundedParts.size,
      destroyedParts: this.destroyedPartOffsets.length,
      decals: this.decals.length,
      hullTint: this.hullTint,
    };
  }

  /** Anchors for the layered death choreography (captured before bodies disable). */
  getDeathAnchors(): { core: { x: number; y: number }; livingParts: { x: number; y: number }[]; destroyedParts: { x: number; y: number }[] } {
    const [cx, cy] = this.config?.coreOffset ?? [0, 26];
    return {
      core: { x: this.x + cx, y: this.y + cy },
      livingParts: this.parts.filter((p) => p.alive).map((p) => ({ x: p.sprite.x, y: p.sprite.y })),
      destroyedParts: this.destroyedPartOffsets.map(([ox, oy]) => ({ x: this.x + ox, y: this.y + oy })),
    };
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

  private muzzleOffsets(): [number, number][] {
    const cfg = this.config;
    if (cfg?.muzzleOffsets && cfg.muzzleOffsets.length > 0) return cfg.muzzleOffsets;
    if (cfg?.partOffsets && cfg.partOffsets.length > 0) return cfg.partOffsets;
    return [[-72, 20], [72, 20]];
  }

  /** Live muzzle position relative to the moving Boss (texture-center based). */
  private muzzlePos(i: number): { x: number; y: number } {
    const offs = this.muzzleOffsets();
    const off = offs[((i % offs.length) + offs.length) % offs.length];
    return { x: this.x + off[0], y: this.y + off[1] };
  }

  /** Live core / primary emission point relative to the moving Boss. */
  private corePos(): { x: number; y: number } {
    const off = this.config?.coreOffset ?? [0, 26];
    return { x: this.x + off[0], y: this.y + off[1] };
  }

  private aimAngleDeg(): number {
    const p = this.scene.player;
    const c = this.corePos();
    return (Math.atan2(p.y - c.y, p.x - c.x) * 180) / Math.PI;
  }

  private partAliveCount(): number {
    let n = 0;
    for (const p of this.parts) if (p.alive) n++;
    return n;
  }

  private updatePartsPosition(): void {
    for (const part of this.parts) {
      if (part.alive) {
        part.sprite.setPosition(this.x + part.offsetX, this.y + part.offsetY);
      }
    }
  }

  private updatePartsVisual(): void {
    const pulse = 1 + Math.sin(this.hoverTime * 5) * 0.04;
    for (const part of this.parts) {
      if (part.alive) part.sprite.setScale(pulse);
    }
  }

  /** Soft warm-white hit flash with a shared cooldown so rapid fire never whites out the boss. */
  private flashHit(target: Phaser.GameObjects.Sprite | Phaser.GameObjects.Image = this): void {
    const now = this.scene.time.now;
    if (now - this.lastFlashTime < FLASH_COOLDOWN_MS) return;
    this.lastFlashTime = now;
    this.scene.fx.hitFlash(target);
  }

  damageCore(amount: number): number {
    if (this.state !== 'active') return 0;
    let reduced = this.partAliveCount() > 0 ? 0.45 : 1;
    if (this.scene.time.now < this.guardUntil) reduced *= 0.35;
    const applied = amount * reduced;
    this.hp -= applied;
    this.flashHit(this);
    if (this.hp <= 0) {
      this.hp = 0;
      this.die();
    } else {
      this.checkPhase();
    }
    return applied;
  }

  damagePart(index: number, amount: number, hitX: number, hitY: number): number {
    if (this.state !== 'active') return 0;
    const part = this.parts[index];
    if (!part || !part.alive) return 0;
    part.hp -= amount;
    this.scene.fx.hitSpark(hitX, hitY, this.config?.accent ?? 0x7ef5ff, 3);
    this.flashHit(part.sprite);
    if (part.hp <= part.maxHp * 0.65) this.markPartWounded(index, part);
    if (part.hp <= 0) {
      part.alive = false;
      part.hp = 0;
      this.removePartOverlay(index);
      this.destroyedPartOffsets.push([part.offsetX, part.offsetY]);
      this.addHullDecal('boss_dmg_scorch', part.offsetX, part.offsetY, 0.88, false, 1.05);
      const px = part.sprite.x;
      const py = part.sprite.y;
      const accent = this.config?.accent;
      const fx = this.scene.fx;
      fx.spawnExplosion(px, py, 1.9, false, accent);
      fx.hitstop(38);
      // Brief chain detonation around the destroyed turret
      for (let k = 0; k < 3; k++) {
        this.addTimer(70 + k * 65, () => {
          fx.spawnExplosion(px + Phaser.Math.Between(-20, 20), py + Phaser.Math.Between(-16, 16), 0.85 + Math.random() * 0.45, false, accent);
        });
      }
      this.scene.audio.playSfx('explosion');
      disablePooledBody(part.sprite);
      this.scene.addScore(1500, { useCombo: false, source: 'bossPart' });
      this.scene.onBossPartDestroyed(px, py);
      const remaining = this.partAliveCount();
      if (remaining === 0) {
        this.revealCore();
        this.scene.fx.popupText(this.x, this.y + 40, '核心暴露!', '#ffe27a', 22);
        this.scene.audio.playSfx('secret');
        this.scene.events.emit(EVENTS.TOAST, { text: '装甲炮台已全部摧毁 · 核心暴露，伤害全开！', color: '#ffe27a' });
      } else {
        this.scene.fx.popupText(px, py, '+1500', '#ffe27a', 16);
      }
      this.flashHit(this);
    }
    return amount;
  }

  private checkPhase(): void {
    const total = this.phases.length;
    while (this.phaseIndex < total - 1 && this.hp <= this.maxHp * (1 - (this.phaseIndex + 1) / total)) {
      this.phaseIndex += 1;
      this.clearTimers();
      this.stream = null;
      const art = this.scene.aiDirector.artillery;
      // v1.9: phase-transition breather scales with difficulty (HARD stays tight).
      const phaseDiff = this.scene.aiDirector.spec.id;
      const phasePace = phaseDiff === 'hard' ? Math.min(art.phasePaceMult, 1.05) : art.phasePaceMult;
      this.attackTimer = 1.35 * phasePace * (phaseDiff === 'hard' ? 0.85 : phaseDiff === 'easy' ? 1.12 : 1)
        / Math.max(0.5, this.scene.aiDirector.modifiers.fireRateMult);
      // AI-regulated armour regeneration: only dominating players face it.
      if (art.bossRegenFrac > 0.001) {
        const heal = Math.round(this.maxHp * art.bossRegenFrac);
        if (heal > 0) this.hp = Math.min(this.maxHp, this.hp + heal);
      }
      this.attackIndex = 0;
      // Visible structural degradation: hull darkening + fracture decals + exposed core.
      this.applyPhaseDamageTint();
      const [cx, cy] = this.config?.coreOffset ?? [0, 26];
      this.addHullDecal('boss_dmg_crack', cx, cy, 0.55 + 0.18 * this.phaseIndex, false, 1 + 0.14 * this.phaseIndex);
      if (this.phaseIndex >= this.phases.length - 1 || this.partAliveCount() === 0) this.revealCore();
      const ph = this.phase;
      const acc = this.config?.accent ?? 0xffd76a;
      // Phase ceremony: convert the whole bullet field into golden medal bursts / clear it.
      this.scene.clearEnemyBulletsToMedals();
      this.scene.fx.pulseRing(this.x, this.y, acc, 0.3, 4.0, 700, 0.9);
      this.scene.fx.whiteFlash(0.35, 180);
      this.scene.fx.shake(300, 0.012);
      this.scene.audio.playSfx('bossExplosion');
      this.scene.fx.popupText(this.x, this.y - 40, `阶段 ${this.phaseIndex + 1} · ${ph.name}`, '#ffffff', 22);
      this.scene.events.emit(EVENTS.TOAST, {
        text: `BOSS 进入新阶段：${ph.name}`,
        color: '#ffd76a',
      });
      if (this.config?.gimmick === 'matrix') {
        (this.scene as unknown as { directorTaunt?: (n: number) => void }).directorTaunt?.(this.phaseIndex);
      }
    }
  }

  private startNextAttack(): void {
    // Never overlap a new attack while a sustained stream is still firing.
    if (this.stream) return;
    const ph = this.phase;
    if (!ph || ph.attacks.length === 0) return;
    const name = ph.attacks[this.attackIndex % ph.attacks.length];
    this.attackIndex += 1;
    this.runAttack(name);
    if (this.stream) {
      // Stream attacks own their own duration; breathing window is armed when the stream ends.
      this.attackTimer = 0;
    } else {
      // v1.9: 收紧 HARD 攻击间隔，NORMAL/EASY 保持原有喘息（绝不站在屏幕上发呆）。
      const diff = this.scene.aiDirector.spec.id;
      const paceMul = diff === 'hard' ? 0.88 : diff === 'easy' ? 1.12 : 1;
      this.attackTimer = (ph.attackInterval / 1000) * Phaser.Math.FloatBetween(0.92, 1.08) * paceMul
        / Math.max(0.5, this.scene.aiDirector.modifiers.fireRateMult);
    }
  }

  private alivePartIndices(): number[] {
    const out: number[] = [];
    this.parts.forEach((p, i) => {
      if (p.alive) out.push(i);
    });
    return out;
  }

  private runAttack(name: string): void {
    const s = this.scene;
    const gameOver = () => !this.active || this.state !== 'active';
    const art = s.aiDirector.artillery;
    const accent = this.config?.accent ?? 0x7ef5ff;
    // v3.1: pre-fire telegraph — shrink ring + inward embers in the attack's own colour.
    if (BOSS_TELEGRAPH.has(name)) {
      const c0 = this.corePos();
      s.fx.telegraphCharge(c0.x, c0.y, accent, 260);
    }
    switch (name) {
      case 'aimed3': {
        const m0 = this.muzzlePos(0);
        s.enemyAimedFan(m0.x, m0.y, 3, 24, 225);
        this.addTimer(230, () => {
          const m1 = this.muzzlePos(1);
          s.enemyAimedFan(m1.x, m1.y, 3, 16, 250);
        });
        break;
      }
      case 'aimed5': {
        const m0 = this.muzzlePos(0);
        s.enemyAimedFan(m0.x, m0.y, 5, 44, 220);
        this.addTimer(280, () => {
          const m1 = this.muzzlePos(1);
          s.enemyAimedFan(m1.x, m1.y, 3, 22, 255, true);
        });
        break;
      }
      case 'aimedBurst': {
        const seq = [0, 1, 0, 1];
        const delays = [0, 150, 300, 450];
        for (let k = 0; k < 4; k++) {
          const idx = seq[k];
          const count = k === 3 ? 3 : 2;
          const spread = k === 0 ? 10 : k === 1 ? 14 : k === 2 ? 20 : 28;
          const speed = k === 0 ? 245 : k === 1 ? 258 : k === 2 ? 268 : 278;
          const heavy = k === 3;
          if (delays[k] === 0) {
            const p = this.muzzlePos(idx);
            s.enemyAimedFan(p.x, p.y, count, spread, speed, heavy);
          } else {
            this.addTimer(delays[k], () => {
              const p = this.muzzlePos(idx);
              s.enemyAimedFan(p.x, p.y, count, spread, speed, heavy);
            });
          }
        }
        break;
      }
      case 'fan5': {
        const c = this.corePos();
        s.enemyDownFan(c.x, c.y, 5, 58, 180);
        break;
      }
      case 'fan7': {
        const c = this.corePos();
        s.enemyDownFan(c.x, c.y, 7, 88, 174);
        this.addTimer(420, () => {
          const q = this.corePos();
          s.enemyDownFan(q.x, q.y, 5, 48, 205, true);
        });
        break;
      }
      case 'ringGap': {
        const c = this.corePos();
        const gap = this.aimAngleDeg();
        // v1.9: 安全缺口按难度收紧 — EASY 82° / NORMAL 68° / HARD 58°（永远留得出走位缺口）。
        const gd = this.scene.aiDirector.spec.id;
        const gapDeg = gd === 'hard' ? 58 : gd === 'normal' ? 68 : 82;
        s.enemyRing(c.x, c.y, 18, 172, 0, false, gap, gapDeg);
        this.addTimer(540, () => {
          const q = this.corePos();
          s.enemyRing(q.x, q.y, 18, 180, 9, false, this.aimAngleDeg(), gapDeg - 6);
        });
        break;
      }
      case 'spiral': {
        this.stream = { kind: 'spiral', timeLeft: 1.2, tick: 0.145, timer: 0, step: 0, phase: Phaser.Math.Between(0, 360) };
        break;
      }
      case 'twinSpiral': {
        this.stream = { kind: 'twin', timeLeft: 1.2, tick: 0.15, timer: 0, step: 0, phase: Phaser.Math.Between(0, 360) };
        break;
      }
      case 'crossRings': {
        this.stream = { kind: 'cross', timeLeft: 1.2, tick: 0.42, timer: 0, step: 0, phase: 0 };
        break;
      }
      case 'wingFans': {
        const m0 = this.muzzlePos(0);
        const m1 = this.muzzlePos(1);
        s.enemyArc(m0.x, m0.y, 42, 96, 4, 190);
        s.enemyArc(m1.x, m1.y, 84, 138, 4, 190);
        const c = this.corePos();
        s.enemyAimedFan(c.x, c.y, 2, 12, 240);
        for (const i of this.alivePartIndices()) {
          const part = this.parts[i];
          this.addTimer(220, () => {
            if (!part.alive || !part.sprite.active) return;
            s.enemyAimedFan(part.sprite.x, part.sprite.y + 6, 2, 18, 225);
          });
        }
        break;
      }
      case 'summonDrones': {
        const c = this.corePos();
        if (s.activeEnemyCount() > 26) {
          s.enemyAimedFan(c.x, c.y, 3, 30, 220);
          break;
        }
        const m0 = this.muzzlePos(0);
        const m1 = this.muzzlePos(1);
        const pairs = this.partAliveCount() > 0 ? 2 : 3;
        for (let k = 0; k < pairs; k++) {
          this.addTimer(k * 300, () => {
            if (gameOver()) return;
            const a = this.muzzlePos(0);
            const b = this.muzzlePos(1);
            s.spawnEnemy('drone', a.x, a.y + 16, { speedY: 165, driftX: -50 });
            s.spawnEnemy('drone', b.x, b.y + 16, { speedY: 165, driftX: 50 });
          });
        }
        break;
      }
      case 'broadside': {
        const parts = this.alivePartIndices();
        if (parts.length > 0) {
          for (const i of parts) {
            const part = this.parts[i];
            s.enemyArc(part.sprite.x, part.sprite.y + 8, 62, 118, 4, 195);
            this.addTimer(240, () => {
              if (!part.alive || !part.sprite.active) return;
              s.enemyArc(part.sprite.x, part.sprite.y + 8, 70, 110, 3, 215, true);
            });
          }
        } else {
          const m0 = this.muzzlePos(0);
          const m1 = this.muzzlePos(1);
          s.enemyArc(m0.x, m0.y, 62, 118, 4, 195);
          s.enemyArc(m1.x, m1.y, 62, 118, 4, 195);
          this.addTimer(240, () => {
            const a = this.muzzlePos(0);
            const b = this.muzzlePos(1);
            s.enemyArc(a.x, a.y, 70, 110, 3, 215, true);
            s.enemyArc(b.x, b.y, 70, 110, 3, 215, true);
          });
        }
        const c = this.corePos();
        s.enemyAimedFan(c.x, c.y, 3, 22, 230);
        break;
      }
      case 'heavyShells': {
        const m0 = this.muzzlePos(0);
        s.enemyAimedFan(m0.x, m0.y, 3, 20, 228, true);
        this.addTimer(340, () => {
          const c = this.corePos();
          s.enemyAimedFan(c.x, c.y, 5, 48, 198);
        });
        this.addTimer(560, () => {
          const m1 = this.muzzlePos(1);
          s.enemyAimedFan(m1.x, m1.y, 3, 18, 255, true);
        });
        break;
      }
      case 'missileRain': {
        for (let wave = 0; wave < 4; wave++) {
          this.addTimer(wave * 220, () => {
            if (gameOver()) return;
            const p = s.player;
            for (let i = 0; i < 4; i++) {
              const x = clamp(p.x + Phaser.Math.Between(-150, 150), 30, GAME_WIDTH - 30);
              s.enemyShot(x, 10, 90 + Phaser.Math.Between(-12, 12), 200 + wave * 10, true);
            }
          });
        }
        break;
      }
      case 'laserTwin': {
        const p = s.player;
        const parts = this.alivePartIndices();
        if (parts.length === 0) {
          // Turrets gone: twin beams track the Boss's two live muzzles every frame.
          for (let k = 0; k < 2; k++) {
            const start = this.muzzlePos(k);
            const targetX = clamp(p.x + (k === 0 ? -44 : 44), 24, GAME_WIDTH - 24);
            s.spawnEnemyBeam(start.x, start.y, targetX, GAME_HEIGHT, 780, 260, 16, 0xff8a3c, {
              sourceGetter: () => {
                const q = this.muzzlePos(k);
                return { x: q.x, y: q.y };
              },
              kind: 'laser',
            });
          }
        } else {
          parts.slice(0, 2).forEach((i, k) => {
            const part = this.parts[i];
            const targetX = clamp(p.x + (k === 0 ? -44 : 44), 24, GAME_WIDTH - 24);
            s.spawnEnemyBeam(part.sprite.x, part.sprite.y + 8, targetX, GAME_HEIGHT, 800, 250, 15, 0xff8a3c, {
              // If this turret dies during warning or burn, the beam is cancelled immediately.
              sourceGetter: () => (part.alive && part.sprite.active ? { x: part.sprite.x, y: part.sprite.y + 8 } : null),
              kind: 'laser',
            });
          });
        }
        this.addTimer(1080, () => {
          const c = this.corePos();
          s.enemyAimedFan(c.x, c.y, 3, 24, 225);
        });
        break;
      }
      case 'lavaColumn': {
        const p = s.player;
        // Use the boss accent (bright cyan on the volcano stage) so columns read against lava.
        const beamColor = this.config?.accent ?? 0x56f7ff;
        const x = clamp(p.x, 30, GAME_WIDTH - 30);
        // Environmental ceiling vent column: no sourceGetter, marked 'lava' for emitter housing visuals.
        s.spawnEnemyBeam(x, 0, x, GAME_HEIGHT, 1150, 430, 48, beamColor, { kind: 'lava' });
        this.addTimer(560, () => {
          const px = clamp(s.player.x, 30, GAME_WIDTH - 30);
          const xl = clamp(px - 120, 24, GAME_WIDTH - 24);
          const xr = clamp(px + 120, 24, GAME_WIDTH - 24);
          s.spawnEnemyBeam(xl, 0, xl, GAME_HEIGHT, 1050, 360, 30, beamColor, { kind: 'lava' });
          s.spawnEnemyBeam(xr, 0, xr, GAME_HEIGHT, 1050, 360, 30, beamColor, { kind: 'lava' });
        });
        break;
      }
      case 'iceLances': {
        const m0 = this.muzzlePos(0);
        s.enemyAimedFan(m0.x, m0.y, 5, 26, 238, true);
        this.addTimer(340, () => {
          const m1 = this.muzzlePos(1);
          s.enemyAimedFan(m1.x, m1.y, 5, 40, 214, true);
        });
        this.addTimer(680, () => {
          const c = this.corePos();
          s.enemyAimedFan(c.x, c.y, 3, 16, 265);
        });
        break;
      }
      case 'orbitShots': {
        const c = this.corePos();
        s.enemyRing(c.x, c.y, 12, 152, Phaser.Math.Between(0, 30), true, undefined, 0, { angVel: 0.55 });
        this.addTimer(420, () => {
          const q = this.corePos();
          s.enemyAimedFan(q.x, q.y, 3, 26, 230);
        });
        break;
      }
      case 'featherFans': {
        const m0 = this.muzzlePos(0);
        const m1 = this.muzzlePos(1);
        s.enemyArc(m0.x, m0.y, 26, 84, 5, 195);
        s.enemyArc(m1.x, m1.y, 96, 154, 5, 195);
        const c = this.corePos();
        s.enemyAimedFan(c.x, c.y, 3, 24, 230, true);
        this.addTimer(540, () => {
          const q = this.corePos();
          s.enemyRing(q.x, q.y, 16, 176, 0, false, this.aimAngleDeg(), 80);
        });
        break;
      }
      /* ---------------- Boss 军火库: five new weapon families ---------------- */
      case 'sweepLaser': {
        // 扫射激光: anchored to the live left turret muzzle; slow ±25~40° sweep
        // (arc hard-clamped so both flanks always keep walkable gaps).
        const amp = Phaser.Math.Clamp(this.config?.sweepAmpDeg ?? 30, 25, 40);
        const start = this.muzzlePos(0);
        s.spawnEnemyBeam(start.x, start.y, start.x, GAME_HEIGHT, 820, 2050, 16, accent, {
          sourceGetter: () => {
            const q = this.muzzlePos(0);
            return { x: q.x, y: q.y };
          },
          sweep: {
            baseDeg: 90,
            ampDeg: amp,
            speedDegPerSec: 52 * art.laserSweepMult,
            len: GAME_HEIGHT,
          },
        });
        this.addTimer(1200, () => {
          const q = this.corePos();
          s.enemyAimedFan(q.x, q.y, 2, 14, 205);
        });
        break;
      }
      case 'clusterSplit': {
        // 子母分裂弹: heavy shells from both wing turrets burst into 6 starlets mid-screen.
        const splitDist = 340 * art.clusterDelayMult;
        for (const k of [0, 1]) {
          this.addTimer(k * 260, () => {
            if (gameOver()) return;
            const p = this.muzzlePos(k);
            s.enemyClusterShell(p.x, p.y, 90 + Phaser.Math.Between(-10, 10), 208, splitDist, accent);
          });
        }
        break;
      }
      case 'sineRibbon': {
        // 正弦波纹光带: sustained snake-shaped orb stream (stream attack).
        this.stream = {
          kind: 'sine',
          timeLeft: 1.3,
          tick: 0.17,
          timer: 0,
          step: 0,
          phase: Phaser.Math.Between(0, 360),
          sineAmp: 48 * art.sineAmpMult,
          sineFreq: 5.2 * art.sineFreqMult,
        };
        break;
      }
      case 'homingSalvo': {
        // 延迟锁定导弹群: flung wide, blink red 0.5s, then slow AI-regulated tracking.
        const delay = Math.round(500 * art.clusterDelayMult);
        for (const k of [0, 1]) {
          this.addTimer(k * 240, () => {
            if (gameOver()) return;
            const p = this.muzzlePos(k);
            s.enemyBossMissileSalvo(p.x, p.y, k === 0 ? 150 : 30, 172, delay, 0.6, k === 0 ? 1 : -1);
          });
        }
        this.addTimer(620, () => {
          if (gameOver()) return;
          const q = this.corePos();
          s.enemyAimedFan(q.x, q.y, 3, 22, 218);
        });
        break;
      }
      case 'bladeVolley': {
        // 回旋能量飞刃: spinning boomerang blades with accent-coloured trails.
        for (const k of [0, 1]) {
          this.addTimer(k * 260, () => {
            if (gameOver()) return;
            const p = this.muzzlePos(k);
            const target = s.player;
            const ang = (Math.atan2(target.y - p.y, target.x - p.x) * 180) / Math.PI;
            s.enemyBlade(p.x, p.y, ang + (k === 0 ? -20 : 20), 195, accent);
          });
        }
        break;
      }
      case 'lanceVolley': {
        // 冰锥/长枪齐射: fast aligned lances with theme-coloured trails.
        const c = this.corePos();
        s.enemyLanceVolley(c.x, c.y, 3, 24, 248, accent);
        this.addTimer(320, () => {
          if (gameOver()) return;
          const q = this.muzzlePos(1);
          s.enemyLanceVolley(q.x, q.y, 2, 14, 264, accent);
        });
        break;
      }
      /* ---------------- V3 新 6 关专属 Boss 攻击 ---------------- */
      case 'fanArc': {
        // 折扇弧弹：自核心展开三连折扇弧线
        for (let k = 0; k < 3; k++) {
          this.addTimer(k * 170, () => {
            if (gameOver()) return;
            const c = this.corePos();
            s.enemyArc(c.x, c.y, 58 + k * 8, 122 - k * 8, 7 + k, 172 + k * 12);
          });
        }
        break;
      }
      case 'petalBlades': {
        // 花瓣旋刃：成对回旋飞刃自八臂炮口交叉旋出
        for (let k = 0; k < 3; k++) {
          this.addTimer(k * 210, () => {
            if (gameOver()) return;
            const m = this.muzzlePos(k * 2);
            const ang = (Math.atan2(s.player.y - m.y, s.player.x - m.x) * 180) / Math.PI;
            s.enemyBlade(m.x, m.y, ang - 26, 192, accent);
            s.enemyBlade(m.x, m.y, ang + 26, 192, accent);
          });
        }
        break;
      }
      case 'tentacleBarrage': {
        // 多触手扇形齐射：四条触手炮口依次开火
        for (let k = 0; k < 4; k++) {
          this.addTimer(k * 130, () => {
            if (gameOver()) return;
            const m = this.muzzlePos(k);
            s.enemyAimedFan(m.x, m.y, 3, 22, 205 + k * 8);
          });
        }
        break;
      }
      case 'inkVeil': {
        // 墨雾视野遮挡 + 缺口环
        s.gimmicks?.triggerInkVeil(2400);
        const c = this.corePos();
        s.enemyRing(c.x, c.y, 14, 156, 0, false, this.aimAngleDeg(), 76);
        break;
      }
      case 'refractBeams': {
        // 棱镜折射光束阵：两束扫射激光分别锚定左右炮口
        for (const k of [0, 2]) {
          const st = this.muzzlePos(k);
          s.spawnEnemyBeam(st.x, st.y, st.x, GAME_HEIGHT, 820, 1900, 14, accent, {
            sourceGetter: () => {
              const q = this.muzzlePos(k);
              return { x: q.x, y: q.y };
            },
            sweep: { baseDeg: 90, ampDeg: 30, speedDegPerSec: 46 * art.laserSweepMult, len: GAME_HEIGHT },
          });
        }
        break;
      }
      case 'prismShield': {
        // 旋转晶盾：短时高额减伤 + 缺口环
        this.guardUntil = s.time.now + 3600;
        s.fx.pulseRing(this.x, this.y, accent, 0.3, 3.0, 620, 0.9);
        s.events.emit(EVENTS.TOAST, { text: '棱镜母核展开晶盾 · 4 秒内减伤 65%！', color: '#4aff6e' });
        const c = this.corePos();
        s.enemyRing(c.x, c.y, 16, 170, 0, false, this.aimAngleDeg(), 80);
        break;
      }
      case 'shardStorm': {
        // 碎晶风暴：四向棱晶长枪 + 延迟缺口环
        const c = this.corePos();
        s.enemyLanceVolley(c.x, c.y, 4, 34, 250, accent);
        this.addTimer(300, () => {
          if (gameOver()) return;
          const q = this.corePos();
          s.enemyRing(q.x, q.y, 14, 160, 22, false, this.aimAngleDeg(), 82);
        });
        break;
      }
      case 'segmentWhip': {
        // 多节体鞭击：四个节体炮口依次弧形扫射
        for (let k = 0; k < 4; k++) {
          this.addTimer(k * 160, () => {
            if (gameOver()) return;
            const m = this.muzzlePos(k);
            s.enemyArc(m.x, m.y, 62, 118, 4, 200 + k * 8);
          });
        }
        const c0 = this.corePos();
        s.enemyAimedFan(c0.x, c0.y, 3, 18, 235);
        break;
      }
      case 'sporeBurst': {
        // 孢子囊爆裂：双子母分裂弹 + 缺口环
        for (const k of [1, 2]) {
          this.addTimer(k === 1 ? 0 : 240, () => {
            if (gameOver()) return;
            const m = this.muzzlePos(k);
            s.enemyClusterShell(m.x, m.y, 90 + (k === 1 ? -14 : 14), 200, 320 * art.clusterDelayMult, accent);
          });
        }
        const c1 = this.corePos();
        s.enemyRing(c1.x, c1.y, 14, 150, 0, false, this.aimAngleDeg(), 84);
        break;
      }
      case 'vortexSpiral': {
        // 漩涡扭曲弹道：带角速度的螺旋流
        this.stream = { kind: 'vortex', timeLeft: 1.3, tick: 0.13, timer: 0, step: 0, phase: Phaser.Math.Between(0, 360) };
        break;
      }
      case 'flareSweep': {
        // 耀斑扫射激光 + 延迟重弹
        const c2 = this.corePos();
        s.spawnEnemyBeam(c2.x, c2.y, c2.x, GAME_HEIGHT, 800, 2000, 20, accent, {
          sourceGetter: () => {
            const q = this.corePos();
            return { x: q.x, y: q.y };
          },
          sweep: { baseDeg: 90, ampDeg: 38, speedDegPerSec: 44 * art.laserSweepMult, len: GAME_HEIGHT },
        });
        this.addTimer(1000, () => {
          if (gameOver()) return;
          const q = this.corePos();
          s.enemyAimedFan(q.x, q.y, 3, 22, 220, true);
        });
        break;
      }
      case 'mirrorWeapon': {
        // 镜像武器：复制玩家当前主武器（红=扇形弹幕 / 蓝=长枪激光 / 紫=延迟追踪）
        const wt = s.player.weaponType;
        const c = this.corePos();
        if (wt === 'blue') {
          s.enemyLanceVolley(c.x, c.y, 3, 18, 268, accent);
          s.enemyAimedFan(c.x, c.y, 2, 10, 236);
        } else if (wt === 'purple') {
          const m0 = this.muzzlePos(0);
          const m1 = this.muzzlePos(1);
          s.enemyBossMissileSalvo(m0.x, m0.y, 152, 168, 460, 0.62, 1);
          s.enemyBossMissileSalvo(m1.x, m1.y, 28, 168, 460, 0.62, -1);
          s.enemyAimedFan(c.x, c.y, 3, 18, 226);
        } else {
          s.enemyAimedFan(c.x, c.y, 5, 26, 246);
          this.addTimer(260, () => {
            if (gameOver()) return;
            const q = this.corePos();
            s.enemyAimedFan(q.x, q.y, 3, 18, 256, true);
          });
        }
        s.fx.popupText(this.x, this.y - 46, wt === 'blue' ? '镜像·蓝激光' : wt === 'purple' ? '镜像·紫追踪' : '镜像·红弹幕', '#ff8ae8', 15);
        break;
      }
      default: {
        const c = this.corePos();
        s.enemyAimedFan(c.x, c.y, 3, 26, 220);
        break;
      }
    }
  }

  private emitStream(dt: number): void {
    const st = this.stream;
    if (!st) return;
    st.timeLeft -= dt;
    st.timer -= dt;
    while (st.timer <= 0) {
      st.timer += st.tick;
      st.step += 1;
      const s = this.scene;
      const c = this.corePos();
      if (st.kind === 'spiral') {
        st.phase += 17;
        s.enemySpiral(c.x, c.y, 3, st.phase, 168);
      } else if (st.kind === 'twin') {
        st.phase += 11;
        s.enemySpiral(c.x, c.y, 2, st.phase, 162);
        s.enemySpiral(c.x, c.y, 2, -st.phase + 45, 152);
      } else if (st.kind === 'cross') {
        s.enemyRing(c.x, c.y, 16, 160, st.step * 11, false, this.aimAngleDeg(), 82);
      } else if (st.kind === 'lance') {
        s.enemyAimedFan(c.x, c.y, 1, 0, 260, true);
        s.enemyAimedFan(c.x, c.y, 2, 20, 215);
      } else if (st.kind === 'vortex') {
        st.phase += 13;
        s.enemySpiral(c.x, c.y, 3, st.phase, 160, false, 0.9);
      } else if (st.kind === 'sine') {
        // 正弦波纹光带: two offset snake streams from the core (amp/freq AI-regulated).
        const amp = st.sineAmp ?? 48;
        const freq = st.sineFreq ?? 5.2;
        s.enemySineShot(c.x, c.y, 90, 160, amp, freq, (st.phase * Math.PI) / 180, this.config?.accent);
        s.enemySineShot(c.x, c.y, 90, 146, amp * 0.8, freq * 1.15, (st.phase + 150) * (Math.PI / 180), this.config?.accent);
        st.phase += 14;
      }
    }
    if (st.timeLeft <= 0) this.stream = null;
  }

  /** Creates the flagship Glow filter for the boss core on demand. */
  refreshQualityFx(): void {
    if (quality.profile.glow && !this.coreGlow) {
      this.coreGlow = addInternalGlow(this, this.config?.accent ?? 0xffffff, 2.4, 0, 10);
    }
    if (this.coreGlow) this.coreGlow.color = this.config?.accent ?? 0xffffff;
    this.updateGlowFx();
  }

  private updateGlowFx(): void {
    if (!this.coreGlow) return;
    const on = quality.profile.glow && (this.state === 'active' || this.state === 'enter');
    this.setRenderFilters(on);
    if (on) {
      this.coreGlow.outerStrength = 2.1 + 0.9 * (0.5 + 0.5 * Math.sin(this.scene.time.now * 0.006));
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
      this.y += 118 * dt;
      this.updatePartsPosition();
      if (this.y >= this.enterY) {
        this.y = this.enterY;
        this.state = 'active';
        this.attackTimer = 1.35;
        this.scene.onBossReady(this);
      }
      return;
    }

    this.hoverTime += dt;
    this.moveTime += dt;
    const ph = this.phase;
    const speed = ph?.moveSpeed ?? 42;
    const range = ph?.moveRange ?? 120;
    this.moveFreq = Phaser.Math.Linear(this.moveFreq, speed * 0.018, Math.min(1, dt * 2.5));
    this.moveRangeCur = Phaser.Math.Linear(this.moveRangeCur, range, Math.min(1, dt * 1.5));
    this.x = clamp(GAME_WIDTH / 2 + Math.sin(this.moveTime * this.moveFreq) * this.moveRangeCur, 112, GAME_WIDTH - 112);
    this.y = this.enterY + Math.sin(this.hoverTime * 1.6) * 8;
    this.updatePartsPosition();
    this.updatePartsVisual();

    this.syncDecals(this.scene.time.now);
    // Crippled Boss core and damaged turret parts emit black smoke + arc sparks
    const now = this.scene.time.now;
    const fx = this.scene.fx;
    if (this.hp <= this.maxHp * 0.5) {
      fx.emitDamageSmoke(this.x, this.y, now, `boss${this.fxKey}`);
      if (now - this.emberFxCooldown > 260 && quality.tier !== 'saver') {
        this.emberFxCooldown = now;
        const [cx, cy] = this.config?.coreOffset ?? [0, 26];
        fx.hitSpark(this.x + cx + Phaser.Math.Between(-22, 22), this.y + cy + Phaser.Math.Between(-18, 18), 0xff8a3c, 2);
      }
    }
    for (let i = 0; i < this.parts.length; i++) {
      const part = this.parts[i];
      if (part.alive && part.hp <= part.maxHp * 0.5) {
        fx.emitDamageSmoke(part.sprite.x, part.sprite.y, now, `bp${this.fxKey}_${i}`);
      }
    }

    if (this.stream) {
      this.emitStream(dt);
      if (this.stream) {
        // Stream still firing: pause the next-attack timer completely (no overlapping attacks).
        return;
      }
      // Stream just ended: difficulty-scaled breathing window before the next attack.
      // v1.9: NORMAL 1.0~1.4s / HARD 0.6~0.95s（HARD 不再发呆，EASY 保持宽容）。
      const restDiff = this.scene.aiDirector.spec.id;
      const rest = restDiff === 'hard' ? Phaser.Math.FloatBetween(0.6, 0.95)
        : restDiff === 'normal' ? Phaser.Math.FloatBetween(1.0, 1.4)
          : Phaser.Math.FloatBetween(1.1, 1.5);
      this.attackTimer = rest * (restDiff === 'hard' ? 1 : clamp(this.scene.aiDirector.artillery.phasePaceMult, 0.9, 1.18));
      return;
    }

    this.attackTimer -= dt;
    if (this.attackTimer <= 0) this.startNextAttack();
  }

  private die(): void {
    if (this.state === 'dying' || this.state === 'dead') return;
    this.state = 'dying';
    this.clearTimers();
    this.stream = null;
    disablePooledBody(this);
    // Capture surviving / destroyed turret coordinates before the choreography
    // takes over; the death director detonates them in staggered layers.
    const anchors = this.getDeathAnchors();
    for (const part of this.parts) {
      if (part.alive) {
        part.alive = false;
        disablePooledBody(part.sprite);
      }
    }
    this.scene.onBossDefeated(this, anchors);
  }

  /** Called by GameScene once the death cinematic completes or on cleanup. */
  finishDeath(): void {
    this.state = 'dead';
    this.clearTimers();
    this.clearDecals();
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
    this.stream = null;
    this.clearDecals();
    this.destroyParts();
    disablePooledBody(this);
    this.clearTint();
    this.setTintMode(Phaser.TintModes.MULTIPLY);
    this.setData('baseTint', undefined);
    this.lastFlashTime = 0;
  }
}
