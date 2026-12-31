import Phaser from 'phaser';
import { clamp } from '../constants';
import { quality } from '../core/Quality';
import { ensurePostFxTextures } from '../core/PostFxTextures';
import type { GameScene } from '../scenes/GameScene';

/**
 * Camera-level post-processing with strict, short lifetimes:
 *
 *  - Radial Displacement shockwave: enabled only for bomb clears, boss / mini
 *    boss detonations and orbital-ion-beam impact. It stays active for
 *    250~400 ms and is then switched off (`controller.active = false`), so the
 *    camera returns to the plain zero-cost render path.
 *  - Cloud-curtain / warp-veil Wipe transition between stages: covers the old
 *    stage (wipe), swaps, then reveals the new stage.
 *
 * Both effects are WebGL only and are disabled on the balanced / saver tiers
 * where appropriate. Every call is guarded: Canvas fallback is a no-op.
 */
export class PostFx {
  private scene: GameScene;
  private shock: Phaser.Filters.Displacement | null = null;
  private shockStart = 0;
  private shockDur = 320;
  private shockAmp = 0.02;
  private wipe: Phaser.Filters.Wipe | null = null;
  /** 0 idle, 1 covering, 2 revealing */
  private wipePhase: 0 | 1 | 2 = 0;
  private wipeStart = 0;
  private wipeCoverMs = 820;
  private wipeRevealMs = 900;
  private wipeSwap: (() => void) | null = null;
  /** Diagnostics (QA). */
  shocksTriggered = 0;

  constructor(scene: GameScene) {
    this.scene = scene;
    this.refreshTier();
  }

  private webgl(): boolean {
    try {
      return this.scene.game.renderer.type === Phaser.WEBGL;
    } catch {
      return false;
    }
  }

  /** Creates / removes camera filters to match the current quality tier. */
  refreshTier(): void {
    const prof = quality.profile;
    const canShock = prof.shockwave && this.webgl();
    if (canShock) {
      if (!this.shock) {
        try {
          ensurePostFxTextures(this.scene);
          const cam = this.scene.cameras.main;
          this.shock = cam.filters.external.addDisplacement('__WHITE', 0, 0);
          this.shock.setTexture('fx_shock_disp');
          this.shock.active = false;
        } catch {
          this.shock = null;
        }
      }
    } else if (this.shock) {
      try {
        this.shock.active = false;
        this.scene.cameras.main.filters.external.remove(this.shock);
      } catch {
        /* ignore */
      }
      this.shock = null;
    }

    // Wipe is only used when a stage upgrade supports the cinematic transition.
    if (!prof.stageWipe && this.wipe) {
      try {
        this.wipe.active = false;
        this.scene.cameras.main.filters.external.remove(this.wipe);
      } catch {
        /* ignore */
      }
      this.wipe = null;
      this.wipePhase = 0;
      this.wipeSwap = null;
    }
    if (this.shock) this.shock.active = false;
  }

  /**
   * Starts a radial shockwave ripple. Returns false when unsupported / off.
   * @param amp displacement amount (0.012 subtle .. 0.03 bomb)
   * @param dur duration in ms (clamped to 250..400)
   */
  triggerShock(amp = 0.02, dur = 320): boolean {
    this.shocksTriggered += 1;
    if (!this.shock) return false;
    this.shockStart = this.scene.time.now;
    this.shockDur = clamp(dur, 250, 400);
    this.shockAmp = clamp(amp, 0.004, 0.04);
    this.shock.active = true;
    this.shock.x = 0;
    this.shock.y = 0;
    return true;
  }

  private ensureWipe(): Phaser.Filters.Wipe | null {
    if (this.wipe) return this.wipe;
    if (!quality.profile.stageWipe || !this.webgl()) return null;
    try {
      ensurePostFxTextures(this.scene);
      const w = this.scene.cameras.main.filters.external.addWipe(0.42, 0, 1, 0, 'fx_wipe_curtain');
      w.setTopToBottom();
      w.active = false;
      this.wipe = w;
      return w;
    } catch {
      this.wipe = null;
      return null;
    }
  }

  /**
   * Cloud-wall / warp-veil transition: sweep the curtain in over `coverMs`,
   * call `swap` at full cover, then sweep it away over `revealMs`.
   * When the tier disables it, `swap` runs immediately.
   */
  playStageCurtain(coverMs: number, swap: () => void, revealMs: number): boolean {
    const w = this.ensureWipe();
    if (!w || this.wipePhase !== 0) {
      swap();
      return false;
    }
    try {
      this.wipeCoverMs = Math.max(120, coverMs);
      this.wipeRevealMs = Math.max(120, revealMs);
      this.wipeSwap = swap;
      w.setWipeEffect();
      w.setTexture('fx_wipe_curtain');
      w.setTopToBottom();
      w.progress = 0;
      w.active = true;
      this.wipePhase = 1;
      this.wipeStart = this.scene.time.now;
      return true;
    } catch {
      this.wipePhase = 0;
      this.wipeSwap = null;
      swap();
      return false;
    }
  }

  get transitioning(): boolean {
    return this.wipePhase !== 0;
  }

  update(time: number): void {
    // ---- radial shockwave ----
    const shock = this.shock;
    if (shock) {
      if (shock.active) {
        const t = (time - this.shockStart) / this.shockDur;
        if (t >= 1) {
          shock.active = false;
          shock.x = 0;
          shock.y = 0;
        } else {
          const env = Math.sin(Math.PI * clamp(t, 0, 1));
          const amount = this.shockAmp * env;
          shock.x = amount;
          shock.y = amount;
        }
      }
    }

    // ---- stage curtain ----
    if (this.wipePhase !== 0 && this.wipe) {
      const w = this.wipe;
      if (this.wipePhase === 1) {
        const t = (time - this.wipeStart) / this.wipeCoverMs;
        if (t >= 1) {
          w.progress = 1;
          const cb = this.wipeSwap;
          this.wipeSwap = null;
          try {
            cb?.();
          } catch {
            /* never let a swap error strand the transition */
          }
          try {
            w.setRevealEffect();
            w.setTexture('fx_wipe_curtain');
            w.setTopToBottom();
            w.progress = 0;
          } catch {
            /* ignore */
          }
          this.wipePhase = 2;
          this.wipeStart = time;
        } else {
          w.progress = clamp(t, 0, 1);
        }
      } else {
        const t = (time - this.wipeStart) / this.wipeRevealMs;
        if (t >= 1) {
          w.progress = 1;
          w.active = false;
          this.wipePhase = 0;
        } else {
          w.progress = clamp(t, 0, 1);
        }
      }
    }
  }

  /** Cancels transient effects immediately (game over / restart). */
  cancel(): void {
    if (this.shock) {
      this.shock.active = false;
      this.shock.x = 0;
      this.shock.y = 0;
    }
    if (this.wipe) {
      this.wipe.active = false;
    }
    this.wipePhase = 0;
    this.wipeSwap = null;
  }

  destroy(): void {
    this.cancel();
    // Remove our controllers from the camera's filter list so the list stays
    // clean; fall back to a direct destroy when the camera is already gone.
    try {
      const ext = this.scene?.cameras?.main?.filters?.external;
      if (ext) {
        if (this.shock) ext.remove(this.shock);
        if (this.wipe) ext.remove(this.wipe);
      } else {
        this.shock?.destroy();
        this.wipe?.destroy();
      }
    } catch {
      /* scene / camera may be mid-shutdown */
    }
    this.shock = null;
    this.wipe = null;
  }

  debugState(): { shockSupported: boolean; shockActive: boolean; shockAmount: number; shocks: number; wipePhase: number } {
    return {
      shockSupported: !!this.shock,
      shockActive: !!this.shock?.active,
      shockAmount: this.shock ? this.shock.x : 0,
      shocks: this.shocksTriggered,
      wipePhase: this.wipePhase,
    };
  }
}

type Filterable = Phaser.GameObjects.Image | Phaser.GameObjects.Sprite;

/**
 * Adds an internal Glow filter to a game object (boss core, awakened aura,
 * autopilot shield). Returns null when the tier disables glow filters, when
 * the renderer is not WebGL, or when the object has no scene.
 */
export function addInternalGlow(
  obj: Filterable,
  color: number,
  outerStrength = 3,
  innerStrength = 0,
  distance = 8,
  qualitySteps = 8,
): Phaser.Filters.Glow | null {
  if (!quality.profile.glow) return null;
  try {
    const scene = obj.scene as Phaser.Scene | undefined | null;
    if (!scene || scene.game.renderer.type !== Phaser.WEBGL) return null;
    if (!obj.filters) obj.enableFilters();
    if (!obj.filters) return null;
    const glow = obj.filters.internal.addGlow(color, outerStrength, innerStrength, 1, false, qualitySteps, distance);
    glow.setPaddingOverride(null);
    return glow;
  } catch {
    return null;
  }
}
