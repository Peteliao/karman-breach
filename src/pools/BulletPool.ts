import Phaser from 'phaser';
import { Bullet, type BulletFireOptions } from '../entities/Bullet';

export class BulletPool extends Phaser.Physics.Arcade.Group {
  constructor(scene: Phaser.Scene, maxSize = 320) {
    super(scene.physics.world, scene, {
      classType: Bullet,
      maxSize,
    });
  }

  spawn(opts: BulletFireOptions): Bullet | null {
    const b = this.get(opts.x, opts.y) as Bullet | null;
    if (!b) return null;
    b.fire(opts);
    return b;
  }

  forEachActive(fn: (b: Bullet) => void): void {
    const children = this.getChildren();
    for (let i = 0; i < children.length; i++) {
      const b = children[i] as Bullet;
      if (b.active) fn(b);
    }
  }

  countActive(): number {
    let n = 0;
    const children = this.getChildren();
    for (let i = 0; i < children.length; i++) {
      if ((children[i] as Bullet).active) n++;
    }
    return n;
  }

  clearAll(onBullet?: (b: Bullet) => void): void {
    const children = this.getChildren();
    for (let i = 0; i < children.length; i++) {
      const b = children[i] as Bullet;
      if (b.active) {
        onBullet?.(b);
        b.deactivate();
      }
    }
  }
}
