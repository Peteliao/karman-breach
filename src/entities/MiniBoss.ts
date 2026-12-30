import Phaser from 'phaser';
import { DEPTH, EVENTS, GAME_HEIGHT, GAME_WIDTH, clamp, radToDeg } from '../constants';
import type { MiniBossDef } from '../config/miniBosses';
import { disablePooledBody, enablePooledBody } from '../core/PhysicsLifecycle';
import type { GameScene } from '../scenes/GameScene';

const MINI_BOSS_Y = 205;
const FLASH_COOLDOWN_MS = 110;

interface MiniPart {
  sprite: Phaser.Physics.Arcade.Image;
  hp: number;
  maxHp: number;
  alive: boolean;
  ox: number;
  oy: number;
}

/**
 * Act-ending Mini-Boss: independent HP bar, two destructible turrets, and
 * lasers strictly anchored to the live hull / turret muzzles every frame.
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

  private parts: MiniPart[] = [];
  private timers: Phaser.Time.TimerEvent[] = [];
  private attackTimer = 1.2;
  private attackIndex = 0;
  private hoverTime = 0;
  private lastFlashTime = 0;

  constructor(scene: GameScene) {
    super(scene, GAME_WIDTH / 2, -140, 'boss_scorpion');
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

  setup(def: MiniBossDef, texture: string, hp: number, overtimeLevel: number, actNumber: number): void {
    this.clearTimers();
    this.destroyParts();
    this.def = def;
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

    this.setData('baseTint', def.tint);
    this.clearTint();
    this.setTintMode(Phaser.TintModes.MULTIPLY);
    if (def.tint !== 0xffffff) this.setTint(def.tint);
    this.setTexture(texture);
    this.setOrigin(0.5, 0.5);
    this.setScale(0.56);
    this.setRotation(0);
    this.setAlpha(1);
    this.setDepth(DEPTH.BOSS);
    enablePooledBody(this, GAME_WIDTH / 2, -130);
    const body = this.body as Phaser.Physics.Arcade.Body;
    body.setAllowGravity(false);
    const r = 44;
    body.setCircle(r, this.width / 2 - r, this.height / 2 - r);
    this.setVelocity(0, 0);
    this.createParts(def);
  }

  private createParts(def: MiniBossDef): void {
    const offsets: [number, number][] = [[-50, 6], [50, 6]];
    offsets.forEach(([ox, oy], i) => {
      const sprite = this.partGroup.create(this.x + ox, this.y + oy, 'boss_part') as Phaser.Physics.Arcade.Image;
      enablePooledBody(sprite, this.x + ox, this.y + oy);
      sprite.setDepth(DEPTH.BOSS + 1);
      sprite.setScale(0.8);
      const body = sprite.body as Phaser.Physics.Arcade.Body;
      body.setAllowGravity(false);
      body.setCircle(19, sprite.width / 2 - 19, sprite.height / 2 - 19);
      sprite.setData('partIndex', i);
      sprite.setData('baseTint', def.accent);
      sprite.setTintMode(Phaser.TintModes.MULTIPLY);
      sprite.setTint(def.accent);
      const maxHp = Math.max(14, Math.round(this.maxHp * 0.16));
      this.parts.push({ sprite, hp: maxHp, maxHp, alive: true, ox, oy });
    });
  }

  private destroyParts(): void {
    for (const p of this.parts) {
      if (p.sprite.scene) p.sprite.destroy();
    }
    this.parts = [];
    const group = this.partGroup as unknown as { children?: Iterable<Phaser.GameObjects.GameObject> } | undefined;
    if (group?.children) {
      const children = Array.from(group.children);
      for (let i = children.length - 1; i >= 0; i--) {
        const c = children[i] as Phaser.GameObjects.GameObject & { scene?: Phaser.Scene };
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

  private corePos(): { x: number; y: number } {
    return { x: this.x, y: this.y + 20 };
  }

  private turretPos(i: number): { x: number; y: number } | null {
    const p = this.parts[i];
    if (!p || !p.alive || !p.sprite.active) return null;
    return { x: p.sprite.x, y: p.sprite.y + 10 };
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
      this.attackTimer = 1.05;
      const acc = this.def?.accent ?? 0xffc857;
      this.scene.fx.pulseRing(this.x, this.y, acc, 0.25, 3.2, 560, 0.9);
      this.scene.fx.shake(220, 0.01);
      this.scene.fx.popupText(this.x, this.y - 44, '中 Boss 狂暴!', '#ff8a6a', 20);
      this.scene.audio.playSfx('warning');
      this.scene.events.emit(EVENTS.TOAST, { text: '幕末中 Boss 进入狂暴 · 注意实时追踪激光', color: '#ff9a6a' });
    }
    return applied;
  }

  damagePart(index: number, amount: number, hitX: number, hitY: number): number {
    if (this.state !== 'active') return 0;
    const part = this.parts[index];
    if (!part || !part.alive) return 0;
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
      this.scene.addScore(900, px, py, false);
      this.scene.onMiniBossPartDestroyed(px, py);
      if (this.alivePartCount === 0) {
        this.scene.fx.popupText(this.x, this.y + 42, '装甲击穿 · 核心暴露!', '#ffe27a', 20);
        this.scene.audio.playSfx('secret');
        this.scene.events.emit(EVENTS.TOAST, { text: '中 Boss 炮塔全毁 · 核心承受全额伤害！', color: '#ffe27a' });
      } else {
        this.scene.fx.popupText(px, py, '+900', '#ffe27a', 15);
      }
    }
    return amount;
  }

  private startNextAttack(): void {
    const ot = Math.min(4, this.overtimeLevel);
    const attacks = this.phaseIndex === 1
      ? ['aimedFan', 'laser', 'ringGap', 'missileRain', 'spiralBurst']
      : ['aimedFan', 'ringGap', 'laser', 'spiralBurst'];
    const name = attacks[this.attackIndex % attacks.length];
    this.attackIndex += 1;
    const s = this.scene;
    const aliveTurrets: number[] = [];
    for (let i = 0; i < this.parts.length; i++) if (this.parts[i].alive) aliveTurrets.push(i);

    switch (name) {
      case 'aimedFan': {
        const c = this.corePos();
        s.enemyAimedFan(c.x, c.y, 3 + Math.min(2, ot), 30 + ot * 4, 220);
        this.addTimer(260, () => {
          const idx = aliveTurrets[0];
          const p = idx !== undefined ? this.turretPos(idx) : this.corePos();
          if (p) s.enemyAimedFan(p.x, p.y, 2, 16, 240);
        });
        break;
      }
      case 'ringGap': {
        const c = this.corePos();
        s.enemyRing(c.x, c.y, 12 + Math.min(4, ot), 168, 0, false, this.aimDeg(), 86);
        this.addTimer(540, () => {
          if (this.state !== 'active') return;
          const q = this.corePos();
          s.enemyRing(q.x, q.y, 12, 176, 9, false, this.aimDeg(), 80);
        });
        break;
      }
      case 'laser': {
        const p = s.player;
        // Live-anchored beams: each turret fires from its own muzzle; destroyed turrets cancel their beam.
        const anchors: number[] = aliveTurrets.length > 0 ? aliveTurrets.slice(0, 2) : [-1];
        anchors.forEach((idx, k) => {
          const targetX = clamp(p.x + (k === 0 ? -44 : 44), 24, GAME_WIDTH - 24);
          if (idx >= 0) {
            const part = this.parts[idx];
            const start = this.turretPos(idx);
            if (!start) return;
            s.spawnEnemyBeam(start.x, start.y, targetX, GAME_HEIGHT, 760, 240, 15, this.def?.accent ?? 0xff8a3c, {
              sourceGetter: () => (part.alive && part.sprite.active ? { x: part.sprite.x, y: part.sprite.y + 10 } : null),
              kind: 'laser',
            });
          } else {
            const start = this.corePos();
            s.spawnEnemyBeam(start.x, start.y, targetX, GAME_HEIGHT, 760, 240, 15, this.def?.accent ?? 0xff8a3c, {
              sourceGetter: () => (this.state === 'active' ? { x: this.x, y: this.y + 20 } : null),
              kind: 'laser',
            });
          }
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
      case 'missileRain': {
        for (let wave = 0; wave < 2; wave++) {
          this.addTimer(wave * 260, () => {
            if (this.state !== 'active') return;
            const p = s.player;
            for (let i = 0; i < 3; i++) {
              const x = clamp(p.x + Phaser.Math.Between(-140, 140), 30, GAME_WIDTH - 30);
              s.enemyShot(x, 8, 90 + Phaser.Math.Between(-10, 10), 195, true);
            }
          });
        }
        break;
      }
    }

    const baseInterval = this.phaseIndex === 1 ? 1.45 : 1.9;
    const otSpeed = Math.max(0.78, 1 - 0.05 * ot);
    this.attackTimer = (baseInterval * otSpeed) / Math.max(0.6, s.aiDirector.modifiers.fireRateMult);
  }

  tick(_time: number, delta: number): void {
    if (!this.active || this.state === 'idle' || this.state === 'dead' || this.state === 'dying') return;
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
    for (const p of this.parts) {
      if (p.alive) {
        p.sprite.setPosition(this.x + p.ox, this.y + p.oy);
        const pulse = 1 + Math.sin(this.hoverTime * 5) * 0.035;
        p.sprite.setScale(0.8 * pulse);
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
    this.destroyParts();
    disablePooledBody(this);
    this.clearTint();
    this.setTintMode(Phaser.TintModes.MULTIPLY);
    this.setData('baseTint', undefined);
    this.lastFlashTime = 0;
  }
}
