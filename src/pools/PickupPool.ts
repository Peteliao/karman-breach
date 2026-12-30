import Phaser from 'phaser';
import { Pickup, type PickupSpawnOptions } from '../entities/Pickup';
import { disablePooledBody } from '../core/PhysicsLifecycle';
import type { LootKind } from '../systems/AIDirector';
import type { GameScene } from '../scenes/GameScene';

export class PickupPool extends Phaser.Physics.Arcade.Group {
  declare scene: GameScene;

  constructor(scene: GameScene, maxSize = 120) {
    super(scene.physics.world, scene, {
      classType: Pickup,
      maxSize,
    });
    this.scene = scene;
  }

  spawn(kind: LootKind, x: number, y: number, opts: PickupSpawnOptions = {}): Pickup | null {
    const p = this.get(x, y) as Pickup | null;
    if (!p) return null;
    p.spawn(kind, x, y, opts);
    return p;
  }

  forEachActive(fn: (p: Pickup) => void): void {
    const children = this.getChildren();
    for (let i = 0; i < children.length; i++) {
      const p = children[i] as Pickup;
      if (p.active) fn(p);
    }
  }

  clearAll(): void {
    const children = this.getChildren();
    for (let i = 0; i < children.length; i++) {
      const p = children[i] as Pickup;
      if (p.active) disablePooledBody(p);
    }
  }
}
