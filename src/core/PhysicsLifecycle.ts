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

/**
 * v1.9: sets a circular Arcade body whose WORLD-space radius equals
 * `worldRadius` regardless of the sprite's display scale.
 *
 * Phaser 4 scales body metrics by the GameObject scale every preUpdate
 * (`width = radius*2 * scaleX`, `halfWidth = floor(radius*scaleX)`) and treats
 * `setCircle` offsets as SOURCE pixels (offset * scale is added to the display
 * top-left). After an HD skin is normalized to the procedural footprint
 * (scaleX ≈ 0.15), calling `body.setCircle(7, ...)` naively therefore shrinks
 * the hit circle to ~1px world radius — the "enemy bullets visibly overlap the
 * fighter but deal no damage" bug. Dividing radius/offset by the scale keeps
 * the world-space circle exactly at the tuned radius and centered on the sprite.
 */
export function setWorldCircleBody(obj: PhysicsGameObject, worldRadius: number): void {
  const body = obj.body as Phaser.Physics.Arcade.Body | null;
  if (!body) return;
  const sx = Math.abs(obj.scaleX) || 1;
  const sy = Math.abs(obj.scaleY) || 1;
  const R = Math.max(1, Math.round(worldRadius));
  // Source-space radius so floor(rSrc * scaleX) === R (world px).
  const rSrc = (R + 0.001) / sx;
  const halfH = Math.floor(rSrc * sy);
  const ox = (obj.displayWidth / 2 - R) / sx;
  const oy = (obj.displayHeight / 2 - halfH) / sy;
  body.setCircle(rSrc, ox, oy);
}
