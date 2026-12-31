import type Phaser from 'phaser';
import type { GameScene } from '../../scenes/GameScene';
import { quality } from '../../core/Quality';
import { ImpactEffectSystem } from './ImpactEffectSystem';
import { LaserRenderer } from './LaserRenderer';
import { LightningRenderer, type ArcLike } from './LightningRenderer';
import { getAwakeningVisual, WEAPON_VISUAL_PROFILES, type WeaponVisualId } from './WeaponVisualProfile';

export interface FireVisualContext {
  angleDeg?: number;
  awakenTier?: number;
  scale?: number;
  level?: number;
}

const BUDGET_STEPS = [1, 0.75, 0.5, 0.3, 0.12];

/**
 * Central visual controller for the weapon system.
 *
 * Implements the six visual stages (charge / emit / flight / impact /
 * explosion / dissipate) by composing existing pooled systems — FxManager,
 * RibbonTrailSystem, LightRig — with dedicated data-driven profiles and
 * laser / lightning renderers. Never reads or modifies damage, pierce,
 * fire rate or hitbox data.
 */
export class WeaponVisualController {
  private scene: GameScene;
  readonly profiles = WEAPON_VISUAL_PROFILES;
  readonly lightning: LightningRenderer;
  readonly laser: LaserRenderer;
  readonly impact: ImpactEffectSystem;

  private budgetIdx = 0;
  private avgFrameMs = 16.7;
  private overBudgetMs = 0;
  private underBudgetMs = 0;
  private morphCooldownUntil = 0;
  private ringCooldownUntil = 0;

  constructor(scene: GameScene, arcGfx: Phaser.GameObjects.Graphics) {
    this.scene = scene;
    this.lightning = new LightningRenderer(arcGfx);
    this.laser = new LaserRenderer(scene);
    this.impact = new ImpactEffectSystem(scene.fx, this.laser);
    this.applyBudget();
  }

  /** 0..1 detail budget; 1 = full, 0.12 = minimal. */
  get budget(): number {
    return quality.tier === 'saver' ? 0 : BUDGET_STEPS[this.budgetIdx] * (quality.tier === 'balanced' ? 0.8 : 1);
  }

  /** Number of degradation steps currently active (QA / diagnostics). */
  get degradeLevel(): number {
    return this.budgetIdx;
  }

  private applyBudget(): void {
    const b = this.budget;
    this.lightning.setBudget(b);
    this.laser.setBudget(b);
    this.impact.setBudget(b);
  }

  refreshTier(): void {
    this.applyBudget();
  }

  /** Frame-time driven dynamic degradation; never affects bullets or collisions. */
  update(_time: number, delta: number): void {
    const dt = Math.min(100, Math.max(0, delta));
    this.avgFrameMs = this.avgFrameMs * 0.92 + dt * 0.08;
    if (this.avgFrameMs > 20.5) {
      this.overBudgetMs += dt;
      this.underBudgetMs = 0;
      if (this.overBudgetMs > 1500 && this.budgetIdx < BUDGET_STEPS.length - 1) {
        this.budgetIdx += 1;
        this.overBudgetMs = 0;
        this.applyBudget();
      }
    } else if (this.avgFrameMs < 15.2) {
      this.underBudgetMs += dt;
      this.overBudgetMs = 0;
      if (this.underBudgetMs > 3500 && this.budgetIdx > 0) {
        this.budgetIdx -= 1;
        this.underBudgetMs = 0;
        this.applyBudget();
      }
    } else {
      this.overBudgetMs = Math.max(0, this.overBudgetMs - dt * 0.5);
      this.underBudgetMs = Math.max(0, this.underBudgetMs - dt * 0.5);
    }
    this.laser.update(delta);
    this.lightning.render(this.scene.arcs as ArcLike[], delta);
  }

  /** Stage ①+②: charge + muzzle emission for a fired shot. */
  onFire(id: WeaponVisualId, x: number, y: number, ctx: FireVisualContext = {}): void {
    const p = this.profiles[id];
    const aw = getAwakeningVisual(id, ctx.awakenTier ?? 0);
    const scale = (ctx.scale ?? 1) * (quality.tier === 'saver' ? 0.75 : 1);
    const angle = ctx.angleDeg ?? -90;
    const color = (ctx.awakenTier ?? 0) > 0 ? aw.coreColor : p.muzzleColor;

    // Core muzzle flash + pooled dynamic light (replaces direct Player calls).
    this.scene.fx.spawnMuzzleFlash(x, y, angle, scale, color);
    this.scene.lightRig?.notifyMuzzle(x, y, color, scale);

    if (quality.tier === 'saver' || this.budget <= 0.12) return;

    // MK-I..MK-III visually diverge by emission geometry, not just size.
    // Throttled to <=1 ring per 150ms to keep the 40-image FX pool bounded.
    const now = this.scene.time.now;
    if (aw.muzzleRings > 0 && now >= this.ringCooldownUntil && this.budget >= 0.4) {
      this.ringCooldownUntil = now + 150;
      const tierRadius = 0.36 + (ctx.awakenTier ?? 0) * 0.22;
      this.scene.fx.pulseRing(x, y, color, 0.08, tierRadius, 140, 0.42);
    }
    if (id === 'laser') {
      this.laser.charge(x, y, color, Math.round(aw.beamFilaments * this.budget));
    }
    if (aw.morphFlash && now >= this.morphCooldownUntil && this.budget >= 0.4) {
      this.morphCooldownUntil = now + 240;
      this.scene.fx.pulseRing(x, y, 0xfff0b8, 0.12, 1.15, 230, 0.48);
      if (id === 'laser') {
        this.laser.beam(x, y - 6, x, y - 560, color, 8 + 3 * (ctx.awakenTier ?? 0), 90);
      }
    }
  }

  /** Awakening transition: MK-specific formation morph animation. */
  onAwaken(x: number, y: number, tier: number): void {
    if (quality.tier === 'saver') return;
    const color = tier >= 3 ? 0xffffff : tier === 2 ? 0xfff0b8 : 0xffd76a;
    this.scene.fx.pulseRing(x, y, color, 0.2, 2.4 + 0.7 * tier, 520, 0.82);
    this.scene.fx.pulseRing(x, y, 0xffd76a, 0.15, 1.3 + 0.5 * tier, 360, 0.65);
    this.scene.lightRig?.flashExplosion(x, y, 1.3 + 0.3 * tier, 0xffd76a);
    if (tier >= 2) {
      // Converging MK-II/III energy pillars signal the new attack form.
      for (const side of [-1, 0, 1]) {
        if (tier < 3 && side === 0) continue;
        this.laser.beam(x + side * 26, y + 40, x + side * 16, y - 120, color, 10, 260);
      }
    }
  }

  /** Stage ④+⑤: impact / explosion / dissipation. */
  onImpact(
    id: WeaponVisualId,
    x: number,
    y: number,
    vx: number,
    vy: number,
    ctx: { awakenTier?: number; crit?: boolean; isBoss?: boolean; skipExplosion?: boolean } = {},
  ): void {
    this.impact.onImpact(id, x, y, vx, vy, {
      now: this.scene.time.now,
      awakenTier: ctx.awakenTier ?? this.scene.player?.awakenTier ?? 0,
      crit: ctx.crit ?? false,
      isBoss: ctx.isBoss ?? false,
      skipExplosion: ctx.skipExplosion ?? false,
    });
  }

  /** Bomb stage ⑤: full-screen energy diffusion. */
  onBomb(x: number, y: number): void {
    this.impact.onBomb(x, y);
  }

  /** Resets transient render state on stage switch / restart. */
  reset(): void {
    this.laser.clear();
    this.impact.resetCooldowns();
    this.morphCooldownUntil = 0;
    this.ringCooldownUntil = 0;
  }

  debugState(): { tier: string; budget: number; degradeLevel: number; avgFrameMs: number } {
    return {
      tier: quality.tier,
      budget: Number(this.budget.toFixed(2)),
      degradeLevel: this.budgetIdx,
      avgFrameMs: Number(this.avgFrameMs.toFixed(1)),
    };
  }

  destroy(): void {
    this.lightning.destroy();
    this.laser.destroy();
  }
}
