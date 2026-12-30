import Phaser from 'phaser';
import { DEPTH, GAME_HEIGHT, GAME_WIDTH, clamp } from '../constants';
import { disablePooledBody, enablePooledBody } from '../core/PhysicsLifecycle';
import type { GameScene } from '../scenes/GameScene';

export type BulletOwner = 'player' | 'enemy';

export interface HomingTarget {
  x: number;
  y: number;
}

export interface BulletFireOptions {
  owner: BulletOwner;
  x: number;
  y: number;
  vx: number;
  vy: number;
  damage: number;
  frame: string;
  radius: number;
  depth?: number;
  blend?: Phaser.BlendModes;
  rotation?: number;
  scaleX?: number;
  scaleY?: number;
  pierce?: number;
  homing?: boolean;
  turnRate?: number;
  targetGetter?: (x: number, y: number) => HomingTarget | null;
  isMissile?: boolean;
  isHeavy?: boolean;
  angVel?: number;
  accel?: number;
  maxLife?: number;
  alignToVelocity?: boolean;
  keepRotation?: boolean;
  /** Marks shots fired by the AI mirror copilot for telemetry weighting. */
  fromCopilot?: boolean;
  /** Optional tint for awakened / golden bullets. */
  tint?: number;
}

export class Bullet extends Phaser.Physics.Arcade.Image {
  owner: BulletOwner = 'player';
  damage = 1;
  radius = 5;
  grazed = false;
  pierce = 0;
  homing = false;
  turnRate = 0;
  isMissile = false;
  isHeavy = false;
  fromCopilot = false;
  trailTimer = 0;
  private appliedTimeScale = 1;
  angVel = 0;
  accel = 0;
  age = 0;
  maxLife = 999999;
  alignToVelocity = false;
  targetGetter: ((x: number, y: number) => HomingTarget | null) | null = null;
  hitTargets = new Set<object>();

  constructor(scene: Phaser.Scene, x: number, y: number, texture = 'pb_red') {
    super(scene, x, y, texture);
  }

  fire(opts: BulletFireOptions): void {
    this.setTexture(opts.frame);
    enablePooledBody(this, opts.x, opts.y);

    this.owner = opts.owner;
    this.damage = opts.damage;
    this.radius = opts.radius;
    this.grazed = false;
    this.pierce = opts.pierce ?? 0;
    this.homing = opts.homing ?? false;
    this.turnRate = opts.turnRate ?? 0;
    this.isMissile = opts.isMissile ?? false;
    this.isHeavy = opts.isHeavy ?? false;
    this.fromCopilot = opts.fromCopilot ?? false;
    this.trailTimer = 0;
    this.appliedTimeScale = 1;
    this.angVel = opts.angVel ?? 0;
    this.accel = opts.accel ?? 0;
    this.age = 0;
    this.maxLife = opts.maxLife ?? 999999;
    this.alignToVelocity = opts.alignToVelocity ?? false;
    this.targetGetter = opts.targetGetter ?? null;
    this.hitTargets.clear();

    this.setDepth(opts.depth ?? (opts.owner === 'enemy' ? DEPTH.ENEMY_BULLET : DEPTH.PLAYER_BULLET));
    this.setBlendMode(opts.blend ?? (opts.owner === 'player' ? Phaser.BlendModes.ADD : Phaser.BlendModes.NORMAL));
    this.setAlpha(1);
    if (opts.tint !== undefined) this.setTint(opts.tint);
    else this.clearTint();
    this.setScale(opts.scaleX ?? 1, opts.scaleY ?? 1);
    this.setRotation(opts.rotation ?? 0);

    const body = this.body as Phaser.Physics.Arcade.Body;
    body.setCircle(this.radius, this.width / 2 - this.radius, this.height / 2 - this.radius);
    body.setAllowGravity(false);
    this.setVelocity(opts.vx, opts.vy);

    if (this.alignToVelocity || this.isMissile) {
      this.setRotation(Math.atan2(opts.vy, opts.vx) + Math.PI / 2);
    }
    this.setActive(true).setVisible(true);
  }

  /** Scales physical velocity for chrono slow-mo (idempotent). */
  setTimeScale(scale: number): void {
    if (!this.active || Math.abs(scale - this.appliedTimeScale) < 0.001) return;
    const body = this.body as Phaser.Physics.Arcade.Body | null;
    if (body) {
      const ratio = scale / this.appliedTimeScale;
      body.velocity.x *= ratio;
      body.velocity.y *= ratio;
    }
    this.appliedTimeScale = scale;
  }

  /** Returns the bullet to the pool and drops per-flight references. */
  deactivate(): void {
    this.hitTargets.clear();
    this.targetGetter = null;
    this.clearTint();
    disablePooledBody(this);
  }

  tick(_time: number, delta: number): void {
    if (!this.active) return;
    const dt = delta / 1000;
    this.age += delta * this.appliedTimeScale;
    if (this.age > this.maxLife) {
      this.deactivate();
      return;
    }

    const body = this.body as Phaser.Physics.Arcade.Body | null;
    if (!body) return;
    let vx = body.velocity.x;
    let vy = body.velocity.y;
    let speed = Math.hypot(vx, vy);
    let ang = Math.atan2(vy, vx);

    if (this.homing && this.targetGetter) {
      const target = this.targetGetter(this.x, this.y);
      if (target) {
        const desired = Math.atan2(target.y - this.y, target.x - this.x);
        const diff = Phaser.Math.Angle.Wrap(desired - ang);
        const maxTurn = this.turnRate * dt;
        ang += clamp(diff, -maxTurn, maxTurn);
        vx = Math.cos(ang) * speed;
        vy = Math.sin(ang) * speed;
      }
    }
    if (this.angVel !== 0) {
      ang += this.angVel * dt;
      vx = Math.cos(ang) * speed;
      vy = Math.sin(ang) * speed;
    }
    if (this.accel !== 0) {
      speed = clamp(speed + this.accel * dt, 40, 1200);
      vx = Math.cos(ang) * speed;
      vy = Math.sin(ang) * speed;
    }
    if (this.homing || this.angVel !== 0 || this.accel !== 0) {
      this.setVelocity(vx, vy);
    }
    if (this.alignToVelocity) {
      this.setRotation(Math.atan2(vy, vx) + Math.PI / 2);
    }

    // Continuous dark smoke + orange flame tail for missiles and Boss heavy shells
    if (this.isMissile || (this.owner === 'enemy' && this.isHeavy)) {
      this.trailTimer -= delta;
      if (this.trailTimer <= 0) {
        this.trailTimer = this.isMissile ? 28 : 46;
        (this.scene as unknown as GameScene).fx.emitMissileTrail(this.x, this.y, vx, vy, this.isHeavy);
      }
    }

    if (this.x < -60 || this.x > GAME_WIDTH + 60 || this.y < -100 || this.y > GAME_HEIGHT + 80) {
      this.deactivate();
    }
  }
}
