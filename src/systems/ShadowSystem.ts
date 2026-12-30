import Phaser from 'phaser';
import { DEPTH, GAME_HEIGHT, clamp } from '../constants';
import type { GameScene } from '../scenes/GameScene';

interface ShadowTarget {
  x: number;
  y: number;
  width: number;
  height: number;
  alpha: number;
  rotation?: number;
}

/**
 * Unified lighting & cast-shadow pass for all airborne entities.
 * Light comes from upper-left at 30°, so shadows sit at (+12, +18) with a
 * soft feathered edge and alpha 0.30~0.38 that varies slightly with altitude.
 */
export class ShadowSystem {
  private scene: GameScene;
  private shadows: Phaser.GameObjects.Image[] = [];
  private accents: Phaser.GameObjects.Image[] = [];
  private accentTexture = '';

  constructor(scene: GameScene) {
    this.scene = scene;
  }

  setAccent(texture: string): void {
    this.accentTexture = texture;
  }

  private acquireShadow(index: number): Phaser.GameObjects.Image {
    let img = this.shadows[index];
    if (!img) {
      img = this.scene.add.image(-100, -100, 'shadow_soft').setDepth(DEPTH.SHADOW).setVisible(false);
      this.shadows.push(img);
    }
    return img;
  }

  private acquireAccent(index: number): Phaser.GameObjects.Image {
    let img = this.accents[index];
    if (!img) {
      img = this.scene.add
        .image(-100, -100, 'acc_frost')
        .setDepth(DEPTH.ENEMY_AIR + 1)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setVisible(false);
      this.accents.push(img);
    }
    return img;
  }

  /** Collects air enemies, Boss and player missiles, then positions pooled shadows. */
  sync(time: number): void {
    const scene = this.scene;
    const targets: ShadowTarget[] = [];

    const enemies = scene.enemies?.getChildren();
    if (enemies) {
      for (let i = 0; i < enemies.length; i++) {
        const e = enemies[i] as Phaser.GameObjects.Sprite & {
          active: boolean;
          dying?: boolean;
          isAir?: boolean;
          stats?: { shadow?: boolean };
        };
        if (!e.active || e.dying || !e.isAir || e.stats?.shadow === false) continue;
        targets.push({ x: e.x, y: e.y, width: e.width, height: e.height, alpha: e.alpha });
      }
    }

    const boss = scene.boss;
    if (boss && boss.isAlive && boss.active) {
      targets.push({ x: boss.x, y: boss.y, width: boss.width, height: boss.height, alpha: boss.alpha });
    }

    scene.playerBullets?.forEachActive((b) => {
      if (b.isMissile) {
        targets.push({ x: b.x, y: b.y, width: 22, height: 38, alpha: b.alpha });
      }
    });

    const accentOn = !!this.accentTexture;
    for (let i = 0; i < targets.length; i++) {
      const t = targets[i];
      const visible = t.y > -40 && t.y < GAME_HEIGHT + 40 && t.alpha > 0.04;
      const s = this.acquireShadow(i);
      if (!visible) {
        s.setVisible(false);
      } else {
        // Higher altitude → slightly softer/larger; near ground → crisper/darker.
        const h = clamp((t.y + 40) / (GAME_HEIGHT + 80), 0, 1);
        const alpha = (0.3 + 0.08 * h) * clamp(t.alpha, 0, 1);
        const scale = clamp(t.width / 104, 0.42, 1.7) * (1.06 - h * 0.1);
        s.setVisible(true);
        s.setPosition(t.x + 12, t.y + 18);
        s.setScale(scale, scale * clamp(t.height / Math.max(1, t.width), 0.7, 1.2));
        s.setAlpha(alpha);
        s.setRotation(t.rotation ?? 0);
      }

      const a = this.acquireAccent(i);
      if (!accentOn || !visible || !this.scene.textures.exists(this.accentTexture)) {
        a.setVisible(false);
      } else {
        a.setTexture(this.accentTexture);
        a.setPosition(t.x, t.y);
        a.setScale(clamp(t.width / 68, 0.55, 1.5));
        const flick = this.accentTexture === 'acc_lamp'
          ? 0.45 + 0.5 * Math.pow(Math.max(0, Math.sin(time * 0.006 + i)), 2)
          : 0.62 + 0.22 * Math.sin(time * 0.004 + i * 0.7);
        a.setAlpha(flick * clamp(t.alpha, 0, 1));
        a.setVisible(true);
      }
    }
    for (let i = targets.length; i < this.shadows.length; i++) this.shadows[i].setVisible(false);
    for (let i = targets.length; i < this.accents.length; i++) this.accents[i].setVisible(false);
  }

  destroy(): void {
    for (const s of this.shadows) if (s.scene) s.destroy();
    for (const a of this.accents) if (a.scene) a.destroy();
    this.shadows = [];
    this.accents = [];
  }
}
