import Phaser from 'phaser';
import { DEPTH } from '../constants';

/** Minimal structural view of GameScene used by the halo (avoids a circular import). */
interface ShieldScene extends Phaser.Scene {
  fx: {
    hitSpark(x: number, y: number, color?: number, count?: number): void;
    pulseRing(x: number, y: number, color: number, fromScale: number, toScale: number, duration: number, alpha?: number): void;
  };
  audio: { playSfx(name: string): void };
}

/**
 * V2 #9 — reusable hexagonal energy shield halo for the symmetric shield system.
 *
 * One instance is owned per combat unit (pooled with the owner) and lazily
 * creates a single additive 'fx_hex_shield' Image. Durability (hp) and lifetime
 * (ttl) are both regulated by the AIDirector (enemyShieldHp / enemyShieldTtlMs /
 * playerShieldTtlMs). Breaking or expiring plays a crisp shatter SFX, spark
 * shards, a shock ring and hands a callback to the owner for the brief
 * white-flash stagger so the player reads "破盾抢输出！".
 *
 * Cyan halos = friendly, amber/magenta halos = hostile.
 */
export class ShieldHalo {
  private sprite: Phaser.GameObjects.Image | null = null;
  private scene: ShieldScene | null = null;
  private tint = 0xffc857;
  private onBreakCb: ((expired: boolean) => void) | null = null;
  private activeFlag = false;

  hp = 0;
  maxHp = 0;
  expireAt = 0;

  get isActive(): boolean {
    return this.activeFlag && this.hp > 0;
  }

  attach(
    scene: ShieldScene,
    hp: number,
    ttlMs: number,
    tint: number,
    now: number,
    onBreak?: (expired: boolean) => void,
  ): void {
    this.scene = scene;
    this.hp = Math.max(1, hp);
    this.maxHp = this.hp;
    this.tint = tint;
    this.expireAt = now + Math.max(1500, ttlMs);
    this.onBreakCb = onBreak ?? null;
    this.activeFlag = true;
    if (!this.sprite) {
      this.sprite = scene.add.image(-500, -500, 'fx_hex_shield')
        .setDepth(DEPTH.ENEMY_AIR + 2)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setVisible(false);
    }
    this.sprite.setTint(tint).setVisible(true).setAlpha(0.45).setScale(1);
  }

  /** Absorbs damage; returns the leftover amount that reaches the hull. */
  absorb(amount: number, hitX?: number, hitY?: number): number {
    if (!this.isActive || !this.scene) return amount;
    if (hitX !== undefined && hitY !== undefined) {
      this.scene.fx.hitSpark(hitX, hitY, this.tint, 3);
    }
    this.hp -= amount;
    if (this.hp <= 0) {
      const leftover = -this.hp;
      this.break(false);
      return leftover;
    }
    return 0;
  }

  tick(time: number, x: number, y: number, scale = 1): void {
    if (!this.isActive || !this.sprite || !this.scene) return;
    if (time >= this.expireAt) {
      this.break(true);
      return;
    }
    this.sprite.setPosition(x, y);
    this.sprite.setScale(scale * (1 + Math.sin(time * 0.006) * 0.05));
    this.sprite.setRotation(time * 0.0006);
    this.sprite.setAlpha(0.24 + 0.07 * Math.sin(time * 0.01) + 0.22 * (this.hp / this.maxHp));
  }

  /** Shatters the shield: crisp SFX + shard particles + shock ring, then notifies the owner. */
  break(expired: boolean): void {
    if (!this.activeFlag) return;
    this.activeFlag = false;
    this.hp = 0;
    const scene = this.scene;
    const sx = this.sprite?.x ?? -500;
    const sy = this.sprite?.y ?? -500;
    if (this.sprite) this.sprite.setVisible(false);
    if (scene && sx > -100) {
      scene.fx.hitSpark(sx, sy, this.tint, 12);
      scene.fx.pulseRing(sx, sy, this.tint, 0.2, 2.2, 460, 0.9);
      scene.fx.pulseRing(sx, sy, 0xffffff, 0.12, 1.4, 300, 0.7);
      scene.audio.playSfx('shieldBreak');
    }
    const cb = this.onBreakCb;
    this.onBreakCb = null;
    cb?.(expired);
  }

  /** Silent detach (owner died / stage cleanup) — no break FX. */
  detach(): void {
    this.activeFlag = false;
    this.hp = 0;
    this.onBreakCb = null;
    if (this.sprite) this.sprite.setVisible(false);
  }
}
