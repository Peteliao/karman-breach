import type Phaser from 'phaser';

type PhysicsGameObject = Phaser.Physics.Arcade.Image | Phaser.Physics.Arcade.Sprite;
type SceneWithPhysics = Phaser.Scene & { physics?: Phaser.Physics.Arcade.ArcadePhysics };

/**
 * Phaser 4 keeps disabled bodies inside `world.bodies` and `Body.willDrawDebug()`
 * ignores `body.enable`. Unless the debug flags are cleared on recycle, every
 * pooled body ever created keeps drawing a magenta "ghost" collision circle at
 * its last position when the physics debugger is enabled.
 */
export function disablePooledBody(obj: PhysicsGameObject): void {
  obj.disableBody(true, true);
  const body = obj.body as Phaser.Physics.Arcade.Body | null;
  if (body) {
    body.debugShowBody = false;
    body.debugShowVelocity = false;
  }
}

/** Re-enable a pooled body and sync its debug flags with the current world state. */
export function enablePooledBody(obj: PhysicsGameObject, x: number, y: number): void {
  obj.enableBody(true, x, y, true, true);
  const body = obj.body as Phaser.Physics.Arcade.Body | null;
  if (body) {
    const scene = obj.scene as SceneWithPhysics | undefined;
    const drawDebug = !!scene?.physics?.world?.drawDebug;
    body.debugShowBody = drawDebug;
    body.debugShowVelocity = drawDebug;
  }
}

/** Apply runtime physics debug toggle, showing only enabled bodies. */
export function syncPhysicsDebug(world: Phaser.Physics.Arcade.World, enabled: boolean): void {
  world.defaults.debugShowBody = enabled;
  world.defaults.debugShowVelocity = enabled;
  for (const body of world.bodies) {
    body.debugShowBody = enabled && body.enable;
    body.debugShowVelocity = enabled && body.enable;
  }
}
