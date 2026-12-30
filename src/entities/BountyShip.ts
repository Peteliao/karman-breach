import Phaser from 'phaser';
import { DEPTH, GAME_HEIGHT, GAME_WIDTH, clamp } from '../constants';
import { disablePooledBody, enablePooledBody } from '../core/PhysicsLifecycle';
import type { GameScene } from '../scenes/GameScene';

export type BountyKind = 'gold' | 'obsidian';

const GOLD_TINT = 0xffd76a;
const GOLD_TINT_LIGHT = 0xfff2c4;
const OBSIDIAN_TINT = 0x8f6bff;
const OBSIDIAN_TINT_LIGHT = 0xd8c4ff;

/**
 * High-value bounty transport / golden signal ship that crosses the screen with a
 * flashing gold glow and an escape countdown bar. Overtime acts also send the
 * obsidian bounty ship carrying richer multi-drops.
 */
export class BountyShip extends Phaser.Physics.Arcade.Image {
  declare scene: GameScene;

  kind: BountyKind = 'gold';
  hp = 1;
  maxHp = 1;
  escapeMs = 11000;
  maxEscapeMs = 11000;
  dir: 1 | -1 = 1;
  vx = 140;
  age = 0;
  seed = 0;
  private lastFlashTime = 0;

  constructor(scene: GameScene, x: number, y: number) {
    super(scene, x, y, 'e_transport');
    this.scene = scene;
    // Physics body is created by the group after construction; just stay hidden until spawn().
    this.setActive(false).setVisible(false);
  }

  spawn(kind: BountyKind, dir: 1 | -1, y: number, hpScale: number): void {
    this.kind = kind;
    this.dir = dir;
    this.age = 0;
    this.seed = Math.random() * 10;
    this.lastFlashTime = 0;
    const gold = kind === 'gold';
    this.setTexture(gold ? 'e_transport' : 'e_destroyer');
    const scale = gold ? 1.12 : 0.94;
    this.setScale(scale);
    this.setOrigin(0.5, 0.5);
    this.setRotation(0);
    this.setAlpha(1);
    this.setDepth(DEPTH.ENEMY_AIR + 3);
    this.setBlendMode(Phaser.BlendModes.NORMAL);
    const baseTint = gold ? GOLD_TINT : OBSIDIAN_TINT;
    this.setData('baseTint', baseTint);
    this.clearTint();
    this.setTintMode(Phaser.TintModes.MULTIPLY);
    this.setTint(baseTint);
    const startX = dir > 0 ? -70 : GAME_WIDTH + 70;
    enablePooledBody(this, startX, y);
    const body = this.body as Phaser.Physics.Arcade.Body;
    body.setAllowGravity(false);
    const radius = gold ? 24 : 28;
    body.setCircle(radius, this.width / 2 - radius, this.height / 2 - radius);
    this.vx = (gold ? 142 : 118) * dir;
    this.setVelocity(0, 0);
    this.maxHp = Math.round((gold ? 46 : 88) * hpScale);
    this.hp = this.maxHp;
    this.maxEscapeMs = gold ? 11500 : 13500;
    this.escapeMs = this.maxEscapeMs;
  }

  /** Advances movement + escape timer; returns false once it left the screen / escaped. */
  tick(delta: number): boolean {
    if (!this.active) return false;
    const dt = Math.min(0.05, delta / 1000);
    this.age += dt;
    this.escapeMs -= delta;
    this.x += this.vx * dt;
    this.y = clamp(this.y + Math.sin(this.age * 2.4 + this.seed) * 18 * dt, 96, 430);

    // Flashing golden / obsidian signal glow
    const pulse = 0.5 + 0.5 * Math.sin(this.age * 9 + this.seed);
    const gold = this.kind === 'gold';
    this.setTint(pulse > 0.5 ? (gold ? GOLD_TINT_LIGHT : OBSIDIAN_TINT_LIGHT) : (gold ? GOLD_TINT : OBSIDIAN_TINT));
    if (Math.random() < dt * 6) {
      this.scene.fx.pulseRing(
        this.x,
        this.y,
        gold ? 0xffd76a : 0xa78bfa,
        0.12,
        0.9,
        280,
        0.45,
      );
    }

    if (this.escapeMs <= 0 || this.x < -110 || this.x > GAME_WIDTH + 110) {
      this.scene.onBountyEscaped(this);
      return false;
    }
    return true;
  }

  takeDamage(amount: number, hitX: number, hitY: number): number {
    if (!this.active) return 0;
    this.hp -= amount;
    this.scene.fx.hitSpark(hitX, hitY, this.kind === 'gold' ? 0xffd76a : 0xa78bfa, 3);
    const now = this.scene.time.now;
    if (now - this.lastFlashTime >= 110) {
      this.lastFlashTime = now;
      this.scene.fx.hitFlash(this);
    }
    if (this.hp <= 0) {
      this.hp = 0;
      this.scene.onBountyDestroyed(this);
    }
    return amount;
  }

  deactivate(): void {
    disablePooledBody(this);
    this.clearTint();
    this.setTintMode(Phaser.TintModes.MULTIPLY);
    this.setData('baseTint', undefined);
    this.hp = 0;
    this.escapeMs = 0;
  }
}
