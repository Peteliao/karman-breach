import Phaser from 'phaser';
import type { BossConfig } from '../../config/stages/types';
import { quality } from '../../core/Quality';
import type { Boss } from '../../entities/Boss';
import type { GameScene } from '../../scenes/GameScene';

export interface BossDeathAnchors {
  core: { x: number; y: number };
  livingParts: { x: number; y: number }[];
  destroyedParts: { x: number; y: number }[];
}

/**
 * Layered Boss death choreography.
 *
 * Four visible beats over 920ms of scene time:
 *   1. TURRET_CHAIN    — surviving / crippled turrets detonate in staggered sequence
 *   2. ARMOR_FRACTURE  — deterministic left/right hull bursts + structural debris
 *   3. CORE_OVERLOAD   — exposed core bloom, double shock ring, dynamic light
 *   4. COLLAPSE        — outward collapse blasts, hull dissolve, final flash
 *
 * All timers are registered through GameScene's existing `bossDeathTimers` so
 * stage changes, checkpoints, revive and shutdown cancel every pending beat.
 * No new GameObjects are created: everything reuses FxManager / LightRig / PostFx.
 */
export class BossDeathDirector {
  private scene: GameScene;
  private token = 0;
  private stage = 'idle';
  private tweens: Phaser.Tweens.Tween[] = [];

  constructor(scene: GameScene) {
    this.scene = scene;
  }

  get active(): boolean {
    return this.stage !== 'idle';
  }

  start(
    boss: Boss,
    cfg: BossConfig,
    anchors: BossDeathAnchors,
    schedule: (delayMs: number, cb: () => void) => void,
    onComplete: () => void,
  ): void {
    this.cancel();
    const myToken = ++this.token;
    this.stage = 'TURRET_CHAIN';
    const fx = this.scene.fx;
    const audio = this.scene.audio;
    const deathColor = cfg.deathColor ?? cfg.accent;
    const detail = quality.tier === 'saver' ? 0.45 : quality.tier === 'balanced' ? 0.75 : 1;
    const bx = boss.x;
    const by = boss.y;
    const [cx, cy] = cfg.coreOffset ?? [0, 26];

    const at = (delayMs: number, label: string, cb: () => void): void => {
      schedule(delayMs, () => {
        if (myToken !== this.token || this.scene.run?.gameOver) return;
        this.stage = label;
        cb();
      });
    };

    // Beat 0: impact shock + hull darkening (body/hitbox already disabled by Boss.die).
    boss.setTintMode(Phaser.TintModes.MULTIPLY).setTint(0x786662);
    fx.pulseRing(bx + cx, by + cy, deathColor, 0.25, 3.6, 520, 0.9);
    this.scene.lightRig?.flashExplosion(bx + cx, by + cy, 2.2, deathColor);

    // Beat 1: surviving turrets chain-detonate from centre outward; previously
    // destroyed mounts echo with smaller secondary blasts.
    anchors.livingParts.forEach((p, i) => {
      at(70 + i * 70, 'TURRET_CHAIN', () => {
        fx.spawnExplosion(p.x, p.y, 1.55 * detail, false, deathColor);
        fx.pulseRing(p.x, p.y, 0xfff0b8, 0.15, 1.9 * detail, 320, 0.72);
        audio.playSfx('explosion');
      });
    });
    anchors.destroyedParts.slice(0, 2).forEach((p, i) => {
      at(140 + i * 70, 'TURRET_CHAIN', () => {
        fx.spawnExplosion(p.x, p.y, 0.9 * detail, false, deathColor, true);
      });
    });

    // Beat 2: structural armour fracture along fixed symmetric hull stations.
    const fractureOffsets: [number, number, number][] = [
      [-66, -34, 1.25],
      [66, -30, 1.35],
      [-48, 40, 1.45],
      [52, 38, 1.6],
    ];
    fractureOffsets.forEach(([ox, oy, scale], i) => {
      at(250 + i * 65, 'ARMOR_FRACTURE', () => {
        fx.spawnExplosion(bx + ox, by + oy, scale * detail, false, deathColor, true);
        fx.pulseRing(bx + ox, by + oy, deathColor, 0.12, 1.4 * detail, 280, 0.5);
        if (i === 2) fx.shake(160, 0.008);
      });
    });

    // Beat 3: core overload — brightest beat, localised at the exposed core.
    at(520, 'CORE_OVERLOAD', () => {
      fx.spawnExplosion(bx + cx, by + cy, 2.4 * detail, false, deathColor);
      fx.pulseRing(bx + cx, by + cy, 0xffffff, 0.15, 3.4 * detail, 420, 0.85);
      fx.pulseRing(bx + cx, by + cy, deathColor, 0.2, 4.6 * detail, 560, 0.7);
      this.scene.lightRig?.flashExplosion(bx + cx, by + cy, 2.8, deathColor);
      this.scene.postFx?.triggerShock(0.032, 420);
      audio.playSfx('bossExplosion');
      // Hull flickers under the internal overload before dissolution.
      this.tweens.push(this.scene.tweens.add({
        targets: boss,
        alpha: { from: 0.65, to: 0.35 },
        duration: 90,
        yoyo: true,
        repeat: 1,
      }));
    });

    // Beat 4: outward structural collapse + hull dissolve + final flash.
    const collapseOffsets: [number, number, number][] = [
      [-108, -18, 1.9],
      [108, 22, 2.0],
      [0, 78, 2.3],
    ];
    collapseOffsets.forEach(([ox, oy, scale], i) => {
      at(700 + i * 55, 'COLLAPSE', () => {
        fx.spawnExplosion(bx + ox, by + oy, scale * detail, false, deathColor, true);
      });
    });
    at(740, 'COLLAPSE', () => {
      fx.whiteFlash(0.5, 200);
      fx.shake(360, 0.016);
      fx.pulseRing(bx, by, deathColor, 0.25, 5.6 * detail, 620, 0.8);
      this.tweens.push(this.scene.tweens.add({
        targets: boss,
        alpha: 0,
        duration: 180,
        ease: 'Quad.easeIn',
      }));
    });

    at(920, 'FINALIZE', () => {
      this.stage = 'idle';
      onComplete();
    });
  }

  cancel(): void {
    this.token += 1;
    this.stage = 'idle';
    for (const tw of this.tweens) {
      if (tw && tw.isActive()) tw.stop();
    }
    this.tweens = [];
  }

  debugState(): { active: boolean; stage: string } {
    return { active: this.active, stage: this.stage };
  }
}
