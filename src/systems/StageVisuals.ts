import Phaser from 'phaser';
import { DEPTH, GAME_HEIGHT, GAME_WIDTH, clamp } from '../constants';
import { getStageVisual, type StageVisualIdentity } from '../config/stageVisuals';
import { quality } from '../core/Quality';
import { ensureStageVfxTextures } from '../core/StageVfxTextures';
import type { Enemy } from '../entities/Enemy';
import type { GameScene } from '../scenes/GameScene';

type Emitter = Phaser.GameObjects.Particles.ParticleEmitter;

const MAX_OVERLAYS = 30;

/**
 * v3.1 十五关视觉身份运行时管理器（零每帧 GC）。
 *
 *  - 主角机涂装叠加：色带掩膜 / 座舱高光 / 双翼发光边 / 引擎双层尾焰（常驻 6 张 Image，仅 setStage 换纹理与 tint）
 *  - 高速环境尾流：按关卡配置惰性创建的 10 组对象池发射器（explode 复用，不新建对象）
 *  - 敌机生态部件叠加：30 张对象池 Image 循环附身当前活跃敌机（矩阵关偶发 glitch 偏移）
 *
 * 所有叠加层深度严格位于 DEPTH.PLAYER 附近（< DEPTH.ENEMY_BULLET=100），绝不遮挡敌弹。
 */
export class StageVisualManager {
  private scene: GameScene;
  identity: StageVisualIdentity;

  // ---- player livery overlays (persistent, retinted on setStage) ----
  private stripe: Phaser.GameObjects.Image;
  private wingL: Phaser.GameObjects.Image;
  private wingR: Phaser.GameObjects.Image;
  private canopy: Phaser.GameObjects.Image;
  private engineFlame: Phaser.GameObjects.Image;
  private engineCore: Phaser.GameObjects.Image;

  // ---- ambient exhaust pooled emitters (lazy, per particle texture) ----
  private exhaustEmitters = new Map<string, Emitter>();
  private exhaustAcc = 0;
  private exhaustToggle = false;

  // ---- enemy style overlays (pooled images) ----
  private overlays: Phaser.GameObjects.Image[] = [];
  private overlayTex = '';
  private glitchBucket = -1;
  private glitchOffset = 0;

  constructor(scene: GameScene) {
    this.scene = scene;
    this.identity = getStageVisual('stage1_desert');
    ensureStageVfxTextures(scene);

    const add = (texKey: string, blend: Phaser.BlendModes, depth: number): Phaser.GameObjects.Image =>
      scene.add.image(-100, -100, texKey).setBlendMode(blend).setDepth(depth).setVisible(false).setActive(false);

    // behind hull: engine flames
    this.engineFlame = add('fx_muzzle', Phaser.BlendModes.ADD, DEPTH.PLAYER - 0.9);
    this.engineCore = add('dot', Phaser.BlendModes.ADD, DEPTH.PLAYER - 0.8);
    // over hull: pattern band + wing glow edges + canopy glint
    this.stripe = add('lv_stripe', Phaser.BlendModes.NORMAL, DEPTH.PLAYER + 0.3);
    this.wingL = add('fx_spark', Phaser.BlendModes.ADD, DEPTH.PLAYER + 0.4);
    this.wingR = add('fx_spark', Phaser.BlendModes.ADD, DEPTH.PLAYER + 0.4);
    this.canopy = add('dot', Phaser.BlendModes.ADD, DEPTH.PLAYER + 0.5);
  }

  /** 载入关卡时切换整套视觉身份（只做常量赋值 + 6 次 setTint/1 次 setTexture）。 */
  setStage(stageId: string): void {
    const id = getStageVisual(stageId);
    this.identity = id;
    const lv = id.playerLivery;
    try {
      this.stripe.setTexture(`lv_${lv.pattern}`);
    } catch {
      this.stripe.setTexture('lv_stripe');
    }
    this.stripe.setTint(lv.primary).setAlpha(lv.patternAlpha);
    this.wingL.setTint(lv.wingEdge);
    this.wingR.setTint(lv.wingEdge);
    this.canopy.setTint(lv.canopy);
    this.engineFlame.setTint(lv.engine);
    this.engineCore.setTint(lv.engineCore);
    this.exhaustAcc = 0;

    // enemy overlay pool re-texture + tint
    this.overlayTex = `en_${id.enemyStyle.overlay}`;
    for (const img of this.overlays) {
      try {
        img.setTexture(this.overlayTex);
      } catch {
        img.setTexture('en_rivet');
      }
      img.setTint(id.enemyStyle.accent).setActive(false).setVisible(false);
    }
    this.glitchBucket = -1;
  }

  private exhaustEmitter(particle: string): Emitter {
    let e = this.exhaustEmitters.get(particle);
    if (!e) {
      const soft = particle === 'fx_smoke' || particle === 'dot';
      e = this.scene.add.particles(0, 0, particle, {
        emitting: false,
        speed: { min: 14, max: 62 },
        angle: { min: 70, max: 110 },
        lifespan: soft ? { min: 280, max: 560 } : { min: 340, max: 720 },
        scale: { start: 1, end: 0.12 },
        alpha: { start: soft ? 0.34 : 0.78, end: 0 },
        rotate: { min: -90, max: 90 },
        gravityY: soft ? -8 : 26,
        blendMode: soft && particle === 'fx_smoke' ? 'NORMAL' : 'ADD',
        maxAliveParticles: 70,
      });
      e.setDepth(DEPTH.PLAYER - 1.2);
      this.exhaustEmitters.set(particle, e);
    }
    return e;
  }

  /** 主角机涂装 + 敌机生态叠加 + 环境尾流（每帧调用；全部复用池对象）。 */
  update(time: number, delta: number): void {
    const p = this.scene.player;
    const id = this.identity;
    const lv = id.playerLivery;
    const saver = quality.tier === 'saver';
    const dt = Math.min(0.05, delta / 1000);

    // ---------- 1) 主角机涂装 ----------
    if (!p || p.dead) {
      if (this.stripe.visible) {
        this.stripe.setVisible(false);
        this.wingL.setVisible(false);
        this.wingR.setVisible(false);
        this.canopy.setVisible(false);
        this.engineFlame.setVisible(false);
        this.engineCore.setVisible(false);
      }
    } else {
      const rot = p.rotation;
      const cos = Math.cos(rot);
      const sin = Math.sin(rot);
      const pa = p.alpha;
      // pattern band across the fuselage
      this.stripe.setVisible(true).setPosition(p.x, p.y).setRotation(rot).setScale(0.92, 0.86).setAlpha(lv.patternAlpha * pa * (saver ? 0.85 : 1));
      // canopy highlight
      const cx = p.x + sin * 7; // local (0,-7) rotated
      const cy = p.y - cos * 7;
      const flick = 0.72 + 0.28 * Math.sin(time * 0.012);
      this.canopy.setVisible(true).setPosition(cx, cy).setScale(0.5 + 0.08 * flick).setAlpha((saver ? 0.62 : 0.85) * flick * pa);
      // wing glow edges: local (-21, 6) and (21, 6)
      const lwx = p.x + (-21) * cos - 6 * sin;
      const lwy = p.y + (-21) * sin + 6 * cos;
      const rwx = p.x + 21 * cos - 6 * sin;
      const rwy = p.y + 21 * sin + 6 * cos;
      const wingScale = (saver ? 0.55 : 0.72) + 0.06 * Math.sin(time * 0.009);
      this.wingL.setVisible(true).setPosition(lwx, lwy).setRotation(rot + 0.55).setScale(wingScale, 0.34).setAlpha((saver ? 0.6 : 0.86) * pa);
      this.wingR.setVisible(true).setPosition(rwx, rwy).setRotation(rot - 0.55).setScale(wingScale, 0.34).setAlpha((saver ? 0.6 : 0.86) * pa);
      // twin-layer engine flame at tail (local 0, +26)
      const ex = p.x - sin * 26;
      const ey = p.y + cos * 26;
      const eScale = (0.5 + 0.22 * Math.sin(time * 0.032 + 1.3)) * (p.overdriveActive(time) ? 1.35 : 1);
      this.engineFlame.setVisible(true).setPosition(ex, ey).setRotation(rot + Math.PI).setScale(eScale, eScale * 0.72).setAlpha(0.92 * pa);
      this.engineCore.setVisible(true).setPosition(p.x - sin * 22, p.y + cos * 22).setScale(0.34 + 0.08 * flick).setAlpha(0.95 * pa);

      // ---------- 3) 环境尾流微效 ----------
      if (!saver) {
        const amb = id.ambientExhaust;
        const budget = Math.max(0.35, this.scene.weaponVisuals?.budget ?? 1);
        this.exhaustAcc += dt * amb.rate * budget * (quality.tier === 'balanced' ? 0.65 : 1);
        if (this.exhaustAcc >= 1) {
          this.exhaustAcc = Math.min(this.exhaustAcc - 1, 1.5);
          const emitter = this.exhaustEmitter(amb.particle);
          const col = this.exhaustToggle ? amb.color2 : amb.color;
          this.exhaustToggle = !this.exhaustToggle;
          emitter.setParticleTint(col);
          const s = amb.scale * (0.75 + Math.random() * 0.5);
          emitter.setParticleScale(s, s);
          const bx = ex + (Math.random() - 0.5) * 14;
          const by = ey + (Math.random() - 0.5) * 10;
          emitter.explode(1, bx, by);
        }
      }
    }

    /* ---------- 2) 敌机生态翼饰（仅空中单位，贴合轮廓的细线光饰） ---------- */
    const enemies = this.scene.enemies?.getChildren?.() ?? null;
    const es = id.enemyStyle;
    const maxOv = saver ? 8 : MAX_OVERLAYS;
    const bucket = Math.floor(time / 110);
    if (es.glitch && bucket !== this.glitchBucket) {
      this.glitchBucket = bucket;
      this.glitchOffset = ((bucket * 37) % 7) - 3;
    }
    let used = 0;
    if (enemies) {
      for (let i = 0; i < enemies.length && used < maxOv; i++) {
        const e = enemies[i] as Enemy;
        // Ground / sea units blend into the terrain via their own art + contact
        // shadow — they never wear air-frame accents. Hidden (stealth) hulls and
        // dying wrecks are skipped so no accent ever floats without a ship.
        if (!e.active || e.dying || !e.isAir || e.alpha < 0.4) continue;
        let img = this.overlays[used];
        if (!img) {
          if (this.overlays.length >= MAX_OVERLAYS) break;
          img = this.scene.add.image(-100, -100, this.overlayTex || 'en_rivet')
            .setBlendMode(Phaser.BlendModes.ADD)
            .setDepth(DEPTH.ENEMY_AIR + 0.6)
            .setActive(false)
            .setVisible(false);
          img.setTint(es.accent);
          this.overlays.push(img);
        }
        // Normalise every accent texture to a consistent on-screen width that
        // hugs the hull: ~1.0× the ship width (clamped 34..110px).
        const texW = img.width || 64;
        const targetW = clamp((e.displayWidth || 30) * 1.02, 34, 110);
        const scale = targetW / texW;
        const yOff = es.overlay === 'tendril' ? (e.displayHeight || 30) * 0.3 : (e.displayHeight || 30) * 0.04;
        const gx = es.glitch ? this.glitchOffset : 0;
        const bob = Math.sin(time * 0.006 + i * 1.7) * 1.1;
        img.setActive(true).setVisible(true)
          .setPosition(e.x + gx, e.y - yOff + bob)
          .setRotation(e.rotation || 0)
          .setScale(scale)
          .setAlpha(e.alpha < 0.85 ? e.alpha * 0.62 : 0.52 + 0.14 * Math.sin(time * 0.008 + i));
        used += 1;
      }
    }
    for (let i = used; i < this.overlays.length; i++) {
      const img = this.overlays[i];
      if (img.active) img.setActive(false).setVisible(false);
    }
  }

  /** 关卡结束 / 切换时清空装饰粒子（保留对象池与涂装贴图）。 */
  resetTransient(): void {
    for (const e of this.exhaustEmitters.values()) e.killAll();
    for (const img of this.overlays) img.setActive(false).setVisible(false);
    this.exhaustAcc = 0;
  }

  debugState(): Record<string, unknown> {
    const p = this.scene.player;
    return {
      stageId: this.identity.stageId,
      label: this.identity.label,
      liveryPattern: this.identity.playerLivery.pattern,
      engineColor: `#${this.identity.playerLivery.engine.toString(16).padStart(6, '0')}`,
      enemyOverlay: `en_${this.identity.enemyStyle.overlay}`,
      ambientFlavor: this.identity.ambientExhaust.flavor,
      debris: this.identity.weaponVfx.debris,
      liveryVisible: this.stripe.visible,
      activeOverlays: this.overlays.reduce((n, im) => n + (im.active ? 1 : 0), 0),
      exhaustPools: this.exhaustEmitters.size,
      playerAlive: !!p && !p.dead,
      bounds: { w: GAME_WIDTH, h: GAME_HEIGHT },
    };
  }

  destroy(): void {
    for (const e of this.exhaustEmitters.values()) if (e.scene) e.destroy();
    this.exhaustEmitters.clear();
    for (const img of this.overlays) if (img.scene) img.destroy();
    this.overlays = [];
    for (const img of [this.stripe, this.wingL, this.wingR, this.canopy, this.engineFlame, this.engineCore]) {
      if (img.scene) img.destroy();
    }
  }
}
