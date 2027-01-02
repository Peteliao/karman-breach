import Phaser from 'phaser';
import { DEPTH, FONT, GAME_HEIGHT, TEXT_RESOLUTION, clamp } from '../constants';
import { ensureFxTextures } from '../core/FxTextures';
import { quality } from '../core/Quality';
import { audio } from './AudioManager';
import { getStageVisual, type StageVisualIdentity } from '../config/stageVisuals';
import { ensureStageVfxTextures } from '../core/StageVfxTextures';

type Emitter = Phaser.GameObjects.Particles.ParticleEmitter;
type AngleOp = { onChange: (value: unknown) => void } | undefined;

const MAX_FX_IMAGES = 40;
const MAX_SCORCHES = 24;
const TAU = Math.PI * 2;

/**
 * Multi-layer war VFX manager. Every emitter is created once at init and reused
 * via `.explode()`; ADD is reserved for light/fire/sparks, NORMAL for smoke,
 * metal debris and ground scorch decals so dark smoke frames hot fire.
 */
export class FxManager {
  private scene: Phaser.Scene;

  // ADD emitters (light, fire, sparks)
  private fireballEmitter!: Emitter;
  private burstSparkEmitter!: Emitter;
  private hitSparkEmitter!: Emitter;
  private hitSparkCyanEmitter!: Emitter;
  private missileFlameEmitter!: Emitter;
  private arcSparkEmitter!: Emitter;
  private grazeEmitter!: Emitter;

  // NORMAL emitters (mass: smoke, metal, ground)
  private smokeEmitter!: Emitter;
  private debrisEmitter!: Emitter;
  private missileSmokeEmitter!: Emitter;
  private damageSmokeEmitter!: Emitter;
  private medalEmitter!: Emitter;

  /** Pooled short-lived images for muzzle flashes, white-hot cores, shockwave rings. */
  private fxImages: Phaser.GameObjects.Image[] = [];
  /** Pooled scrolling ground scorch decals at DEPTH.BG_GROUND + 2. */
  private scorches: Phaser.GameObjects.Image[] = [];
  private damageCooldown = new Map<string, number>();
  private muzzleCooldown = new Map<string, number>();
  private damageTick = 0;

  private slowTimer: Phaser.Time.TimerEvent | null = null;
  private hitstopTimer: Phaser.Time.TimerEvent | null = null;
  private slowActive = false;
  private slowFactor = 1;
  /** LightRig hook: every explosion spawns a transient pooled light (set by GameScene). */
  explosionLightHook: ((x: number, y: number, scale: number, accent?: number) => void) | null = null;
  /** v3.1 current stage visual identity (set by GameScene.loadStage). */
  private identity: StageVisualIdentity = getStageVisual('stage1_desert');
  /** Per-particle-texture pooled stage emitters (lazy, never per-frame allocated). */
  private stageEmitters = new Map<string, Emitter>();
  private telegraphEmitter!: Emitter;
  private lastEmWave = 0;

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
    ensureFxTextures(scene);
    ensureStageVfxTextures(scene);

    const add = (key: string, cfg: Phaser.Types.GameObjects.Particles.ParticleEmitterConfig, depth: number): Emitter => {
      const e = scene.add.particles(0, 0, key, { emitting: false, ...cfg });
      e.setDepth(depth);
      return e;
    };

    // ---- ADD: rolling fireball lobes, white → yellow → orange → dark red ----
    this.fireballEmitter = add('fx_smoke', {
      speed: { min: 24, max: 130 },
      angle: { min: 0, max: 360 },
      lifespan: { min: 260, max: 560 },
      scale: { start: 0.55, end: 0.08 },
      alpha: { start: 0.95, end: 0 },
      color: [0xffffff, 0xfff0a8, 0xffd24a, 0xff8a2a, 0xc43610],
      rotate: { min: -40, max: 40 },
      blendMode: 'ADD',
      maxAliveParticles: 220,
    }, DEPTH.EXPLOSION + 6);

    // ---- ADD: omnidirectional high-speed explosion streaks ----
    this.burstSparkEmitter = add('fx_spark', {
      speed: { min: 120, max: 430 },
      angle: { min: 0, max: 360 },
      lifespan: { min: 160, max: 380 },
      scale: { start: 0.85, end: 0.12 },
      alpha: { start: 1, end: 0 },
      color: [0xffffff, 0xffe066, 0xff8a2a],
      rotate: { min: 0, max: 360 },
      blendMode: 'ADD',
      maxAliveParticles: 240,
    }, DEPTH.EXPLOSION + 2);

    // ---- ADD: directional hit-spray emitters (separate from omni burst) ----
    const directionalCfg = (cool: boolean): Phaser.Types.GameObjects.Particles.ParticleEmitterConfig => ({
      speed: { min: 150, max: 390 },
      angle: { min: -45, max: 45 },
      lifespan: { min: 130, max: 300 },
      scale: { start: 0.95, end: 0.1 },
      alpha: { start: 1, end: 0 },
      color: cool ? [0xffffff, 0xa8f6ff, 0x35c8ff] : [0xffffff, 0xffe066, 0xff8a2a],
      rotate: { min: -45, max: 45 },
      blendMode: 'ADD',
      maxAliveParticles: 180,
    });
    this.hitSparkEmitter = add('fx_spark', directionalCfg(false), DEPTH.EXPLOSION + 3);
    this.hitSparkCyanEmitter = add('fx_spark', directionalCfg(true), DEPTH.EXPLOSION + 3);

    // ---- ADD: missile tail flame ----
    this.missileFlameEmitter = add('fx_spark', {
      speed: { min: 28, max: 95 },
      angle: { min: 155, max: 205 },
      lifespan: { min: 100, max: 220 },
      scale: { start: 0.75, end: 0.08 },
      alpha: { start: 0.95, end: 0 },
      color: [0xffffff, 0xffd066, 0xff6a1f],
      rotate: { min: 155, max: 205 },
      blendMode: 'ADD',
      maxAliveParticles: 120,
    }, DEPTH.PLAYER_BULLET - 1);

    // ---- ADD: damage electrical arcs ----
    this.arcSparkEmitter = add('fx_spark', {
      speed: { min: 70, max: 210 },
      angle: { min: 0, max: 360 },
      lifespan: { min: 120, max: 260 },
      scale: { start: 0.6, end: 0.08 },
      alpha: { start: 1, end: 0 },
      color: [0xffffff, 0xbaf4ff, 0xffd066],
      rotate: { min: 0, max: 360 },
      blendMode: 'ADD',
      maxAliveParticles: 90,
    }, DEPTH.EXPLOSION + 2);

    // ---- ADD: graze glints ----
    this.grazeEmitter = add('star4', {
      speed: { min: 40, max: 170 },
      angle: { min: 0, max: 360 },
      lifespan: { min: 220, max: 380 },
      scale: { start: 0.32, end: 0 },
      alpha: { start: 0.95, end: 0 },
      blendMode: 'ADD',
      maxAliveParticles: 80,
    }, DEPTH.EXPLOSION + 3);

    // ---- NORMAL: thick rolling black smoke (frames the hot fireball) ----
    this.smokeEmitter = add('fx_smoke', {
      speed: { min: 20, max: 96 },
      angle: { min: 0, max: 360 },
      lifespan: { min: 500, max: 900 },
      scale: { start: 0.45, end: 1.5 },
      alpha: { start: 0.72, end: 0 },
      tint: [0x14161e, 0x24262f, 0x0c0d14],
      rotate: { min: -50, max: 50 },
      gravityY: -20,
      maxAliveParticles: 140,
    }, DEPTH.EXPLOSION - 6);

    // ---- NORMAL: spinning metallic armor shards ----
    this.debrisEmitter = add('fx_debris', {
      speed: { min: 90, max: 340 },
      angle: { min: 0, max: 360 },
      lifespan: { min: 420, max: 820 },
      scale: { start: 0.85, end: 0.4 },
      alpha: { start: 1, end: 0.15 },
      tint: [0xd8e0ec, 0x8894a8, 0x4b5568],
      rotate: { min: -540, max: 540 },
      gravityY: 240,
      maxAliveParticles: 120,
    }, DEPTH.EXPLOSION + 4);

    // ---- NORMAL: missile / heavy shell dark smoke trail ----
    this.missileSmokeEmitter = add('fx_smoke', {
      speed: { min: 8, max: 42 },
      angle: { min: 150, max: 210 },
      lifespan: { min: 420, max: 760 },
      scale: { start: 0.28, end: 0.95 },
      alpha: { start: 0.62, end: 0 },
      tint: [0x1a1c24, 0x2f323b, 0x101218],
      rotate: { min: -45, max: 45 },
      gravityY: 24,
      maxAliveParticles: 160,
    }, DEPTH.PLAYER_BULLET - 2);

    // ---- NORMAL: intermittent damage smoke on crippled enemies ----
    this.damageSmokeEmitter = add('fx_smoke', {
      speed: { min: 6, max: 26 },
      angle: { min: 245, max: 295 },
      lifespan: { min: 440, max: 720 },
      scale: { start: 0.22, end: 0.78 },
      alpha: { start: 0.6, end: 0 },
      tint: [0x101218, 0x22242c],
      rotate: { min: -30, max: 30 },
      gravityY: -28,
      maxAliveParticles: 80,
    }, DEPTH.ENEMY_AIR - 1);

    // ---- NORMAL: pickup medals ----
    this.medalEmitter = add('pickup_medal', {
      speed: { min: 70, max: 330 },
      angle: { min: 180, max: 360 },
      gravityY: 260,
      lifespan: { min: 650, max: 1100 },
      scale: { start: 0.75, end: 0.15 },
      alpha: { start: 1, end: 0 },
      rotate: { min: 0, max: 360 },
      maxAliveParticles: 220,
    }, DEPTH.EXPLOSION + 5);

    // ---- v3.1: pooled inward-spark emitter for high-threat telegraphs ----
    this.telegraphEmitter = add('fx_spark', {
      speed: { min: 70, max: 130 },
      angle: { min: 0, max: 360 },
      lifespan: { min: 140, max: 230 },
      scale: { start: 0.72, end: 0.08 },
      alpha: { start: 1, end: 0 },
      rotate: { min: 0, max: 360 },
      blendMode: 'ADD',
      maxAliveParticles: 90,
    }, DEPTH.EXPLOSION + 2);

    this.allEmitters = [
      this.fireballEmitter, this.burstSparkEmitter, this.hitSparkEmitter,
      this.hitSparkCyanEmitter, this.missileFlameEmitter, this.arcSparkEmitter,
      this.grazeEmitter, this.smokeEmitter, this.debrisEmitter,
      this.missileSmokeEmitter, this.damageSmokeEmitter, this.medalEmitter, this.telegraphEmitter,
    ];
  }

  private allEmitters: Emitter[] = [];

  /** 关卡切换：更新当前视觉身份（只做引用赋值，零分配）。 */
  setStageVisual(stageId: string): void {
    this.identity = getStageVisual(stageId);
  }

  get stageIdentity(): StageVisualIdentity {
    return this.identity;
  }

  /**
   * 惰性创建一张按粒子贴图区分的对象池发射器：
   * 软质碎片（红枫/气泡/金羽/烟雾）走 NORMAL，能量碎片走 ADD；
   * 深度严格位于 DEPTH.ENEMY_BULLET (=100) 之下，不会遮挡致命敌弹。
   */
  private stageEmitter(texture: string): Emitter {
    let e = this.stageEmitters.get(texture);
    if (e) return e;
    const soft = texture === 'pt_petal' || texture === 'pt_bubble' || texture === 'pt_feather' || texture === 'fx_smoke';
    const heavy = texture === 'fx_debris';
    e = this.scene.add.particles(0, 0, texture, {
      emitting: false,
      speed: heavy ? { min: 110, max: 340 } : { min: 50, max: 250 },
      angle: { min: 0, max: 360 },
      lifespan: soft ? { min: 520, max: 980 } : heavy ? { min: 420, max: 760 } : { min: 300, max: 640 },
      scale: heavy ? { start: 0.85, end: 0.42 } : { start: 0.95, end: 0.22 },
      alpha: { start: heavy ? 0.95 : 0.88, end: 0 },
      rotate: { min: 0, max: 360 },
      gravityY: soft ? 70 : heavy ? 250 : 40,
      blendMode: soft || heavy ? 'NORMAL' : 'ADD',
      maxAliveParticles: 140,
    });
    e.setDepth(DEPTH.EXPLOSION - 1);
    this.stageEmitters.set(texture, e);
    return e;
  }

  private explodeStage(texture: string, count: number, x: number, y: number, tint: number, scale = 1): void {
    if (count <= 0) return;
    const e = this.stageEmitter(texture);
    e.setParticleTint(tint);
    e.setParticleScale(scale, scale);
    e.explode(count, x, y);
  }

  /** 1) 子弹命中 / 敌机受击的关卡定制火花形态（petal/bubble/crystal/ice/ember/spore/glyph/feather）。 */
  private stageSparkBurst(x: number, y: number, count: number, scale = 1): void {
    if (quality.tier === 'saver' && count > 1) count = 1;
    const w = this.identity.weaponVfx;
    this.explodeStage(w.debrisTexture === 'fx_debris' ? 'pt_spark' : w.debrisTexture, count, x, y, w.sparkColor, scale);
  }

  /** 2) 枪口焰形态扩展：按关卡 muzzleShape 追加对应纹理的少量粒子（受既有节流保护）。 */
  private stageMuzzleExtra(x: number, y: number, angleDeg: number, scale: number): void {
    if (quality.tier === 'saver') return;
    const w = this.identity.weaponVfx;
    const t = w.debrisTexture === 'fx_debris' ? 'pt_spark' : w.debrisTexture;
    const e = this.stageEmitter(t);
    e.setParticleTint(w.muzzleColor);
    const count = w.muzzleShape === 'burst' ? 2 : 1;
    e.setParticleScale(0.55 * scale, 0.55 * scale);
    this.setEmitterDirection(e, angleDeg, w.muzzleShape === 'cross' ? 8 : 22);
    e.explode(count, x, y);
  }

  /**
   * 3) 高危攻击前摇：颜色匹配的收缩光环 + 向心旋转火星（T2/T3、Boss 激光/子母弹/齐射）。
   *    只使用池化 fx 图与 telegraphEmitter，不新增任何对象。
   */
  telegraphCharge(x: number, y: number, color: number, ms = 280): void {
    if (quality.tier === 'saver') {
      this.pulseRing(x, y, color, 0.34, 0.16, Math.max(140, ms), 0.55);
      return;
    }
    // shrinking warning ring
    this.playFlash(x, y, 'fx_ring', color, 0.62, 0.14, Math.max(160, ms), 0.92, 0, DEPTH.EXPLOSION + 5);
    this.playFlash(x, y, 'fx_ring', 0xffffff, 0.34, 0.1, Math.max(120, ms * 0.75), 0.55, 0, DEPTH.EXPLOSION + 5);
    // inward swirling embers around the emitter
    this.telegraphEmitter.setParticleTint(color);
    const sparks = quality.tier === 'balanced' ? 3 : 5;
    for (let i = 0; i < sparks; i++) {
      const a = (i / sparks) * TAU + (x + y) * 0.01;
      const px = x + Math.cos(a) * 24;
      const py = y + Math.sin(a) * 24;
      const deg = Math.atan2(-Math.sin(a), -Math.cos(a)) * 180 / Math.PI;
      this.setEmitterDirection(this.telegraphEmitter, deg, 10);
      this.telegraphEmitter.explode(1, px, py);
    }
  }

  /** 4) 武器命中四段扩展（红=弹壳侧抛 / 蓝=电焊熔渣 / 紫=电磁波纹 / 导弹=焦痕冲击波）。 */
  stageWeaponImpact(id: string, x: number, y: number, vx: number, vy: number, crit: boolean): void {
    const w = this.identity.weaponVfx;
    const saver = quality.tier === 'saver';
    if (id === 'vulcan') {
      // 橙金短曳光 + 侧抛金属弹壳微粒
      if (!saver) {
        this.explodeStage('pt_spark', 2, x, y, w.sparkColor, 0.5);
        const side = vx >= 0 ? 90 : -90;
        const e = this.stageEmitter('pt_ember');
        e.setParticleTint(0xffc857);
        e.setParticleScale(0.42, 0.42);
        this.setEmitterDirection(e, 90, 40);
        if (Math.random() < 0.5) e.explode(1, x - side * 0.1, y + 4);
      }
    } else if (id === 'laser') {
      // 高频电焊熔渣喷射 + 双层光束白芯闪光
      this.explodeStage('pt_spark', saver ? 1 : crit ? 4 : 2, x, y, 0xbff4ff, 0.55);
      if (!saver) this.explodeStage('pt_ember', 1, x, y - 4, 0x7fe8ff, 0.5);
    } else if (id === 'plasma' || id === 'chainArc') {
      // 紫色电磁波纹
      if (!saver && (crit || id === 'chainArc') && this.scene.time.now - this.lastEmWave > 150) {
        this.lastEmWave = this.scene.time.now;
        this.pulseRing(x, y, 0xc98cff, 0.08, 0.7, 220, 0.6);
        this.pulseRing(x, y, 0x7fe8ff, 0.05, 0.42, 180, 0.5);
      }
      if (!saver) this.explodeStage('pt_crystal', 1, x, y, 0xc98cff, 0.45);
    } else if (id === 'missile') {
      this.pulseRing(x, y, w.explosionAccent, 0.2, 1.5, 300, 0.72);
      this.spawnScorch(x, y + 6, 0.8);
    }
  }

  /* ---------------------------------------------------------------- */
  /*  Pooled sprite helpers                                            */
  /* ---------------------------------------------------------------- */

  private acquireFxImage(texture: string, additive: boolean, depth: number): Phaser.GameObjects.Image {
    for (let i = 0; i < this.fxImages.length; i++) {
      const img = this.fxImages[i];
      if (!img.active) {
        img.setTexture(texture).setBlendMode(additive ? Phaser.BlendModes.ADD : Phaser.BlendModes.NORMAL)
          .setDepth(depth).setActive(true).setVisible(true);
        return img;
      }
    }
    if (this.fxImages.length >= MAX_FX_IMAGES) {
      // Hard pool cap: recycle the oldest pooled flash image instead of growing forever in 30-min runs.
      const img = this.fxImages.shift() as Phaser.GameObjects.Image;
      this.scene.tweens.killTweensOf(img);
      img.setTexture(texture).setBlendMode(additive ? Phaser.BlendModes.ADD : Phaser.BlendModes.NORMAL)
        .setDepth(depth).setActive(true).setVisible(true).setAlpha(1);
      this.fxImages.push(img);
      return img;
    }
    const img = this.scene.add.image(-100, -100, texture)
      .setBlendMode(additive ? Phaser.BlendModes.ADD : Phaser.BlendModes.NORMAL)
      .setDepth(depth).setActive(true).setVisible(true);
    this.fxImages.push(img);
    return img;
  }

  private playFlash(
    x: number,
    y: number,
    texture: string,
    color: number,
    fromScale: number,
    toScale: number,
    duration: number,
    alpha: number,
    rotation = 0,
    depth = DEPTH.EXPLOSION + 6,
  ): void {
    const img = this.acquireFxImage(texture, true, depth);
    img.setPosition(x, y).setRotation(rotation).setScale(fromScale).setAlpha(alpha).setTint(color);
    this.scene.tweens.add({
      targets: img,
      scale: toScale,
      alpha: 0,
      duration,
      ease: 'Cubic.easeOut',
      onComplete: () => img.setActive(false).setVisible(false).setAlpha(0),
    });
  }

  private setEmitterDirection(emitter: Emitter, angleDeg: number, spreadDeg: number): void {
    emitter.setEmitterAngle({ min: angleDeg - spreadDeg, max: angleDeg + spreadDeg });
    const rotate = emitter.ops?.rotate as AngleOp;
    rotate?.onChange({ min: angleDeg - spreadDeg * 0.2, max: angleDeg + spreadDeg * 0.2 });
  }

  private setEmitterOmni(emitter: Emitter): void {
    emitter.setEmitterAngle({ min: 0, max: 360 });
    const rotate = emitter.ops?.rotate as AngleOp;
    rotate?.onChange({ min: 0, max: 360 });
  }

  /* ---------------------------------------------------------------- */
  /*  Hit feedback                                                     */
  /* ---------------------------------------------------------------- */

  hitFlash(target: Phaser.GameObjects.Sprite | Phaser.GameObjects.Image): void {
    const stamp = this.scene.time.now;
    // A lit object multiplies the FILL tint by its (dark) ambient light, which
    // would muddy the flash. Un-light it for the 35 ms pop so the hit reads as a
    // crisp, full-brightness white flash, then restore the lit pipeline.
    const litTarget = target as unknown as { lighting?: boolean; setLighting?: (v: boolean) => unknown };
    // Remember across overlapping flashes (the data flag survives re-triggers).
    if (litTarget.lighting === true && typeof litTarget.setLighting === 'function') {
      litTarget.setLighting(false);
      target.setData('flashLit', true);
    }
    target.setTint(0xffffff).setTintMode(Phaser.TintModes.FILL);
    target.setData('flashStamp', stamp);
    this.scene.time.delayedCall(38, () => {
      if (!target.scene || !target.active) return;
      if (target.getData('flashStamp') !== stamp) return;
      const baseTint = target.getData('baseTint') as number | undefined;
      if (baseTint !== undefined && baseTint !== 0xffffff) {
        target.setTint(baseTint).setTintMode(Phaser.TintModes.MULTIPLY);
      } else {
        target.clearTint();
        target.setTintMode(Phaser.TintModes.MULTIPLY);
      }
      if (target.getData('flashLit') === true) {
        target.setData('flashLit', false);
        // Only re-light when dynamic lighting is still enabled for this session.
        litTarget.setLighting?.(quality.profile.lights);
      }
      target.setData('flashStamp', undefined);
    });
  }

  /** ADD-only sharp expanding shockwave ring. */
  pulseRing(x: number, y: number, color: number, fromScale: number, toScale: number, duration: number, alpha = 0.9): void {
    this.playFlash(x, y, 'fx_ring', color, fromScale, toScale, duration, alpha, 0, DEPTH.EXPLOSION + 1);
  }

  /** 1–2 frame sharp star muzzle flash at a gun barrel. Throttled per barrel to avoid fan spam. */
  spawnMuzzleFlash(x: number, y: number, angleDeg = -90, scale = 1, color = 0xffd27a): void {
    const now = this.scene.time.now;
    const key = `${Math.round(x / 26)}:${Math.round(y / 26)}`;
    if (now - (this.muzzleCooldown.get(key) ?? -999) < 68) return;
    this.muzzleCooldown.set(key, now);
    if (this.muzzleCooldown.size > 48) this.muzzleCooldown.clear();
    // fx_muzzle's forward cone points up (-90° in screen space), so rotate by angleDeg + 90.
    this.playFlash(x, y, 'fx_muzzle', color, 0.34 * scale, 0.85 * scale, 55, 0.98, angleDeg + 90, DEPTH.EXPLOSION + 7);
    this.playFlash(x, y, 'fx_muzzle', 0xffffff, 0.18 * scale, 0.5 * scale, 36, 0.9, angleDeg + 90, DEPTH.EXPLOSION + 8);
    this.stageMuzzleExtra(x, y, angleDeg, scale);
  }

  /**
   * Directional hit sparks spraying along the bullet's rebound vector (-vx, -vy ± 45°).
   * Uses dedicated directional emitters (warm / cyan), never the omni burst emitter.
   */
  spawnHitSparks(x: number, y: number, vx: number, vy: number, warm = true, count = 4): void {
    const deg = (Math.atan2(-vy, -vx) * 180) / Math.PI;
    const emitter = warm ? this.hitSparkEmitter : this.hitSparkCyanEmitter;
    this.setEmitterDirection(emitter, deg, 45);
    emitter.explode(clamp(count, 2, 6), x, y);
    this.stageSparkBurst(x, y, warm ? 2 : 1, 0.78);
  }

  /** Legacy omni hit spark for non-projectile impacts. */
  hitSpark(x: number, y: number, color = 0x7ef5ff, count = 4): void {
    const warm = color === 0xff8a3c || color === 0xffc857 || color === 0xffe066 || color === 0xffb347 || color === 0xff5a3c || color === 0xff9a3c;
    const emitter = warm ? this.burstSparkEmitter : this.arcSparkEmitter;
    this.setEmitterOmni(emitter);
    emitter.explode(count, x, y);
  }

  /** Continuous dark smoke + bright orange flame tail behind missiles and heavy shells. */
  emitMissileTrail(x: number, y: number, vx: number, vy: number, heavy = false): void {
    const backDeg = (Math.atan2(-vy, -vx) * 180) / Math.PI;
    this.setEmitterDirection(this.missileSmokeEmitter, backDeg, 22);
    this.missileSmokeEmitter.explode(heavy ? 2 : 1, x, y);
    this.setEmitterDirection(this.missileFlameEmitter, backDeg, 10);
    this.missileFlameEmitter.explode(1, x, y);
  }

  /* ---------------------------------------------------------------- */
  /*  5-layer composite explosion                                      */
  /* ---------------------------------------------------------------- */

  spawnExplosion(x: number, y: number, scale = 1, leaveScorch = false, accent?: number, suppressShake = false): void {
    const s = clamp(scale, 0.5, 3.4);

    // ① white-hot core instant flash (~40ms) — stage core colour
    const coreCol = accent ?? this.identity.weaponVfx.explosionCore;
    const accCol = accent ?? this.identity.weaponVfx.explosionAccent;
    this.playFlash(x, y, 'fx_smoke', 0xffffff, 0.28 * s, 0.72 * s, 42, 0.96, 0, DEPTH.EXPLOSION + 8);
    this.playFlash(x, y, 'fx_muzzle', coreCol, 0.22 * s, 0.6 * s, 44, 0.85, 0, DEPTH.EXPLOSION + 8);

    // ② sharp expanding shockwave ring — stage accent
    this.pulseRing(x, y, accCol, 0.16 * s, 1.9 * s, 220 + 110 * s, 0.88);

    // ②b stage-specific fragment cloud (petal / bubble / crystal / ice / ember / spore / glyph / feather / rock)
    const wv = this.identity.weaponVfx;
    const dTint = wv.debrisTints[Math.floor(Math.random() * wv.debrisTints.length)] ?? wv.explosionAccent;
    const debrisN = Math.round(clamp((2.5 + s * 2.5) * (quality.tier === 'saver' ? 0.6 : 1), 2, 16));
    this.explodeStage(wv.debrisTexture, debrisN, x, y, dTint, 1.05);
    this.explodeStage('pt_spark', Math.round(clamp(2 + s * 2, 2, 8)), x, y, wv.sparkColor, 0.7);

    // ③ rolling fireball (ADD: white → yellow → orange → dark red)
    this.setEmitterOmni(this.fireballEmitter);
    this.fireballEmitter.explode(Math.round(clamp(6 + s * 9, 6, 28)), x, y);

    // ④ heavy black smoke (NORMAL, lingers 0.5~0.9s behind the fire)
    this.setEmitterOmni(this.smokeEmitter);
    this.smokeEmitter.explode(Math.round(clamp(4 + s * 4.5, 4, 13)), x, y);

    // ⑤ metallic armor shards (NORMAL) + high-speed streaks (ADD)
    this.setEmitterOmni(this.debrisEmitter);
    this.debrisEmitter.explode(Math.round(clamp(4 + s * 5, 4, 14)), x, y);
    this.setEmitterOmni(this.burstSparkEmitter);
    this.burstSparkEmitter.explode(Math.round(clamp(6 + s * 9, 6, 26)), x, y);

    if (leaveScorch) this.spawnScorch(x, y, s);
    if (!suppressShake) this.shakeForScale(s);
    // Transient pooled light: fire lights up the terrain relief and armour edges.
    this.explosionLightHook?.(x, y, s, accCol);
  }

  /** Backward-compatible alias. */
  explosion(x: number, y: number, size = 1, color?: number): void {
    this.spawnExplosion(x, y, size, false, color);
  }

  /* ---------------------------------------------------------------- */
  /*  Ground scorch decals (pooled, scroll with the ground)            */
  /* ---------------------------------------------------------------- */

  spawnScorch(x: number, y: number, scale = 1): void {
    let img = this.scorches.find((s) => !s.active);
    if (!img) {
      if (this.scorches.length < MAX_SCORCHES) {
        img = this.scene.add.image(x, y, 'fx_scorch')
          .setDepth(DEPTH.BG_GROUND + 2)
          .setBlendMode(Phaser.BlendModes.NORMAL);
        this.scorches.push(img);
      } else {
        // recycle the oldest (lowest) scorch to keep memory bounded
        img = this.scorches.reduce((a, b) => (a.y > b.y ? a : b));
      }
    }
    img.setPosition(x, y)
      .setRotation(Math.random() * TAU)
      .setScale((0.55 + Math.random() * 0.35) * clamp(scale, 0.7, 2.2))
      .setAlpha(0.78)
      .setActive(true)
      .setVisible(true);
  }

  /** Called each frame with the current ground scroll delta. */
  update(scrollDelta: number): void {
    for (const s of this.scorches) {
      if (!s.active) continue;
      s.y += scrollDelta * 1.05;
      if (s.y > GAME_HEIGHT + 90) s.setActive(false).setVisible(false);
    }
  }

  /* ---------------------------------------------------------------- */
  /*  Crippled enemy / boss damage smoke                               */
  /* ---------------------------------------------------------------- */

  emitDamageSmoke(x: number, y: number, now: number, key: string): void {
    if (now - (this.damageCooldown.get(key) ?? -999) < 130) return;
    this.damageCooldown.set(key, now);
    if (this.damageCooldown.size > 96) this.damageCooldown.clear();
    this.damageSmokeEmitter.explode(1, x, y);
    this.damageTick += 1;
    if (this.damageTick % 4 === 0) this.arcSparkEmitter.explode(2, x, y);
  }

  /* ---------------------------------------------------------------- */
  /*  Juice: tiered shake, hit-stop, slow-motion                       */
  /* ---------------------------------------------------------------- */

  shakeForScale(scale: number): void {
    if (scale < 0.9) return;
    if (scale < 1.5) this.shake(110, 0.004);
    else if (scale < 2.2) this.shake(190, 0.009);
    else this.shake(300, 0.015);
  }

  /** 30~45ms physical-world freeze for boss part / boss kills. */
  hitstop(ms = 38): void {
    if (this.hitstopTimer || !this.scene.physics?.world) return;
    this.scene.physics.world.timeScale = 1000;
    this.hitstopTimer = this.scene.time.delayedCall(ms, () => {
      this.hitstopTimer = null;
      this.restorePhysicsScale();
    });
  }

  private restorePhysicsScale(): void {
    if (!this.scene.physics?.world) return;
    this.scene.physics.world.timeScale = this.slowActive ? 1 / this.slowFactor : 1;
  }

  /* ---------------------------------------------------------------- */
  /*  Legacy helpers retained for existing call sites                  */
  /* ---------------------------------------------------------------- */

  graze(x: number, y: number): void {
    this.grazeEmitter.explode(3, x, y);
  }

  medalBurst(x: number, y: number, count = 8): void {
    this.medalEmitter.explode(count, x, y);
  }

  bomb(x: number, y: number): void {
    const theme = this.identity.themeColor;
    const wv = this.identity.weaponVfx;
    this.spawnExplosion(x, y, 3.0, false, theme);
    this.playFlash(x, y, 'fx_ring', theme, 0.3, 7.5, 760, 1, 0, DEPTH.EXPLOSION + 1);
    this.playFlash(x, y, 'fx_ring', 0xffffff, 0.15, 5.2, 620, 0.8, 0, DEPTH.EXPLOSION + 1);
    this.medalEmitter.explode(24, x, y);
    // 满屏主题碎片风暴（枫城红枫漩涡 / 深海气泡 / 冰原冰晶 / 矩阵 0/1 数据片…）
    const n = quality.tier === 'saver' ? 14 : quality.tier === 'balanced' ? 28 : 42;
    const e = this.stageEmitter(wv.debrisTexture);
    for (let k = 0; k < 3; k++) {
      const tint = wv.debrisTints[(k + Math.floor(x + y)) % wv.debrisTints.length] ?? theme;
      e.setParticleTint(tint);
      e.setParticleScale(1.15, 1.15);
      e.explode(Math.ceil(n / 3), x, y);
    }
    this.explodeStage('pt_spark', quality.tier === 'saver' ? 6 : 16, x, y, theme, 0.9);
    // 炸弹白闪立即点亮地形（短促点光源）
    this.explosionLightHook?.(x, y, 2.6, theme);
  }

  shipSink(x: number, y: number): void {
    this.setEmitterOmni(this.smokeEmitter);
    this.smokeEmitter.explode(6, x, y);
    this.setEmitterOmni(this.burstSparkEmitter);
    this.burstSparkEmitter.explode(10, x, y);
    this.pulseRing(x, y + 8, 0xbfeaff, 0.3, 2.1, 800, 0.65);
    this.pulseRing(x, y + 8, 0xffffff, 0.2, 1.5, 600, 0.5);
    this.spawnScorch(x, y + 10, 1.6);
  }

  iceShatter(x: number, y: number): void {
    this.setEmitterOmni(this.hitSparkCyanEmitter);
    this.hitSparkCyanEmitter.explode(16, x, y);
    this.pulseRing(x, y, 0xbfefff, 0.2, 1.7, 520, 0.75);
  }

  /**
   * V2 #4: permanent blast crater left by a destroyed ground fortress —
   * a big dark scorch decal (scrolls with the terrain for the rest of the stage)
   * plus shock ring, debris and lingering smoke.
   */
  spawnCrater(x: number, y: number, scale = 1.7): void {
    this.spawnScorch(x, y, scale * 1.2);
    this.pulseRing(x, y, 0xff8a3c, 0.2, 2.6 * scale, 460, 0.85);
    this.pulseRing(x, y, 0x3a2a18, 0.3, 1.6 * scale, 340, 0.6);
    this.setEmitterOmni(this.debrisEmitter);
    this.debrisEmitter.explode(Math.round(8 + scale * 4), x, y);
    this.setEmitterOmni(this.smokeEmitter);
    this.smokeEmitter.explode(Math.round(5 + scale * 3), x, y);
  }

  /** V2 #7: red-gold jet trail behind blitz raiders (thin flame, no smoke spam). */
  emitJetTrail(x: number, y: number, vx: number, vy: number): void {
    const backDeg = (Math.atan2(-vy, -vx) * 180) / Math.PI;
    this.setEmitterDirection(this.missileFlameEmitter, backDeg, 14);
    this.missileFlameEmitter.explode(1, x, y);
  }

  whiteFlash(strength = 0.28, duration = 160): void {
    const v = Math.round(255 * clamp(strength, 0, 1));
    this.scene.cameras.main.flash(duration, v, v, v);
  }

  shake(duration = 160, intensity = 0.006): void {
    this.scene.cameras.main.shake(duration, intensity);
  }

  startSlowMotion(factor: number, durationMs: number, onDone?: () => void): void {
    const scene = this.scene;
    this.slowActive = true;
    this.slowFactor = factor;
    // Phaser 4 physics.world.timeScale is a reciprocal multiplier: 4.0 = quarter speed.
    scene.physics.world.timeScale = 1 / factor;
    scene.time.timeScale = factor;
    scene.tweens.timeScale = factor;
    // Duck the high end of the mix for a cinematic bullet-time feel.
    audio.setSlowMood(true);
    if (this.slowTimer) this.slowTimer.remove(false);
    this.slowTimer = scene.time.delayedCall(durationMs, () => {
      this.restoreTimeScales();
      this.slowTimer = null;
      onDone?.();
    });
  }

  restoreTimeScales(): void {
    const scene = this.scene;
    this.slowActive = false;
    this.slowFactor = 1;
    if (scene.physics?.world) scene.physics.world.timeScale = 1;
    if (scene.time) scene.time.timeScale = 1;
    if (scene.tweens) scene.tweens.timeScale = 1;
    audio.setSlowMood(false);
  }

  isSlowMotion(): boolean {
    return this.slowActive;
  }

  /** Pooled floating combat text (capped, reused) so long runs never churn Text objects. */
  private popupPool: Phaser.GameObjects.Text[] = [];
  private popupCursor = 0;

  popupText(x: number, y: number, text: string, color = '#ffe27a', size = 16): void {
    let t: Phaser.GameObjects.Text | undefined;
    for (let i = 0; i < this.popupPool.length; i++) {
      const cand = this.popupPool[i];
      if (!cand.active) {
        t = cand;
        break;
      }
    }
    if (!t) {
      if (this.popupPool.length < MAX_FX_IMAGES) {
        t = this.scene.add.text(x, y, text, {
          fontFamily: FONT,
          fontSize: `${size}px`,
          fontStyle: 'bold',
          color,
          stroke: '#040714',
          strokeThickness: 4,
          resolution: TEXT_RESOLUTION,
        });
        t.setOrigin(0.5).setDepth(DEPTH.EXPLOSION + 10);
        this.popupPool.push(t);
      } else {
        t = this.popupPool[this.popupCursor % this.popupPool.length];
        this.popupCursor += 1;
        this.scene.tweens.killTweensOf(t);
      }
    }
    t.setPosition(x, y)
      .setText(text)
      .setColor(color)
      .setFontSize(size)
      .setAlpha(1)
      .setActive(true)
      .setVisible(true);
    this.scene.tweens.add({
      targets: t,
      y: y - 34,
      alpha: 0,
      duration: 760,
      ease: 'Cubic.easeOut',
      onComplete: () => t?.setActive(false).setVisible(false),
    });
  }

  /** Complete VFX cleanup on stage switch / restart. */
  resetForStage(): void {
    if (this.hitstopTimer) {
      this.hitstopTimer.remove(false);
      this.hitstopTimer = null;
    }
    this.restoreTimeScales();
    for (const e of this.allEmitters) e.killAll();
    for (const e of this.stageEmitters.values()) e.killAll();
    for (const img of this.fxImages) {
      this.scene.tweens.killTweensOf(img);
      img.setActive(false).setVisible(false).setAlpha(0);
    }
    for (const t of this.popupPool) {
      this.scene.tweens.killTweensOf(t);
      t.setActive(false).setVisible(false);
    }
    for (const s of this.scorches) s.setActive(false).setVisible(false);
    this.damageCooldown.clear();
    this.muzzleCooldown.clear();
  }

  destroy(): void {
    this.resetForStage();
    if (this.slowTimer) {
      this.slowTimer.remove(false);
      this.slowTimer = null;
    }
    for (const e of this.allEmitters) if (e.scene) e.destroy();
    for (const e of this.stageEmitters.values()) if (e.scene) e.destroy();
    this.stageEmitters.clear();
    for (const img of this.fxImages) if (img.scene) img.destroy();
    for (const t of this.popupPool) if (t.scene) t.destroy();
    for (const s of this.scorches) if (s.scene) s.destroy();
    this.allEmitters = [];
    this.fxImages = [];
    this.popupPool = [];
    this.scorches = [];
  }
}
