import { quality } from '../../core/Quality';
import type { FxManager } from '../FxManager';
import type { LaserRenderer } from './LaserRenderer';
import { getAwakeningVisual, WEAPON_VISUAL_PROFILES, type WeaponVisualId } from './WeaponVisualProfile';

export interface ImpactContext {
  now: number;
  awakenTier: number;
  crit: boolean;
  isBoss?: boolean;
  /** Caller already spawned the main explosion (e.g. missile AoE). */
  skipExplosion?: boolean;
}

/**
 * Profile-driven hit / explosion / dissipation feedback.
 *
 * Always delegates the primary directional hit spray to FxManager so bullet
 * readability is preserved; adds a weapon-specific second layer (burn glow,
 * energy ring, blast shock, arc burst) with quality + runtime budget scaling.
 */
export class ImpactEffectSystem {
  private fx: FxManager;
  private laser: LaserRenderer;
  private budget = 1;
  private ringCooldown = 0;
  private sparkCooldown = 0;

  constructor(fx: FxManager, laser: LaserRenderer) {
    this.fx = fx;
    this.laser = laser;
  }

  setBudget(scale: number): void {
    this.budget = scale;
  }

  resetCooldowns(): void {
    this.ringCooldown = 0;
    this.sparkCooldown = 0;
  }

  onImpact(id: WeaponVisualId, x: number, y: number, vx: number, vy: number, ctx: ImpactContext): void {
    const p = WEAPON_VISUAL_PROFILES[id];
    const aw = getAwakeningVisual(id, ctx.awakenTier);
    const warm = id === 'vulcan' || id === 'missile';
    const baseCount = id === 'missile' ? 5 : id === 'chainArc' ? 4 : ctx.crit ? 6 : 3;
    const count = Math.max(2, Math.round(baseCount * (0.65 + 0.35 * this.budget)));
    this.fx.spawnHitSparks(x, y, vx, vy, warm, count);
    this.fx.stageWeaponImpact(id, x, y, vx, vy, ctx.crit);

    // Throttle extra pooled sprites: high fire-rate builds can land 20+ hits/s,
    // and the 40-image FX pool must never saturate on decorative rings alone.
    const ringReady = ctx.now - this.ringCooldown >= 110;
    const sparkReady = ctx.now - this.sparkCooldown >= 140;
    if (ctx.crit && sparkReady) {
      this.sparkCooldown = ctx.now;
      this.fx.hitSpark(x, y, 0xffd76a, 4);
    }
    if (quality.tier === 'saver' || this.budget <= 0.12) return;

    const scale = (0.85 + 0.15 * this.budget) * (ctx.crit ? 1.25 : 1);
    switch (p.impactEffect) {
      case 'kinetic':
        if (ringReady && (ctx.crit || ctx.awakenTier > 0)) {
          this.ringCooldown = ctx.now;
          this.fx.pulseRing(x, y, aw.coreColor, 0.08, 0.55 * scale, 170, 0.48);
        }
        break;
      case 'burn': {
        const intensity = (ctx.isBoss ? 1.35 : 1) * (ctx.crit ? 1.2 : 1) * (1 + 0.15 * ctx.awakenTier);
        this.laser.burn(x, y, ctx.awakenTier > 0 ? aw.coreColor : p.impactColor, intensity);
        if (ringReady && ctx.isBoss && this.budget >= 0.5) {
          this.ringCooldown = ctx.now;
          this.fx.pulseRing(x, y, p.impactColor, 0.12, 0.85 * scale, 240, 0.52);
        }
        break;
      }
      case 'energy':
        if (ringReady) {
          this.ringCooldown = ctx.now;
          this.fx.pulseRing(x, y, ctx.awakenTier > 0 ? aw.coreColor : p.impactColor, 0.1, 0.78 * scale, 220, 0.55);
          if (sparkReady) {
            this.sparkCooldown = ctx.now;
            this.fx.hitSpark(x, y, p.impactColor, 2);
          }
        }
        break;
      case 'blast':
        if (!ctx.skipExplosion) {
          // Missiles are low-frequency; always give them their full explosion.
          this.fx.spawnExplosion(x, y, p.explosionScale * scale, false, p.impactColor, true);
        } else if (ringReady) {
          this.ringCooldown = ctx.now;
          this.fx.pulseRing(x, y, p.impactColor, 0.18, 1.35 * scale, 260, 0.68);
        }
        break;
      case 'arc':
        if (ringReady) {
          this.ringCooldown = ctx.now;
          this.fx.pulseRing(x, y, p.impactColor, 0.09, 0.72 * scale, 200, 0.58);
          if (sparkReady) {
            this.sparkCooldown = ctx.now;
            this.fx.hitSpark(x, y, p.impactColor, 3);
          }
        }
        break;
    }
  }

  /** Full-screen bomb energy diffusion (complements existing FxManager.bomb). */
  onBomb(x: number, y: number): void {
    if (quality.tier === 'saver') return;
    this.fx.pulseRing(x, y, 0x7ef5ff, 0.3, 6.4 * this.budget, 640, 0.85);
    this.fx.pulseRing(x, y, 0xffffff, 0.15, 4.2 * this.budget, 480, 0.6);
  }
}
