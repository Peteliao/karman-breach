import Phaser from 'phaser';
import { DEPTH, GAME_HEIGHT, GAME_WIDTH, bulletCullY, clamp } from '../constants';
import { disablePooledBody, enablePooledBody, setWorldCircleBody } from '../core/PhysicsLifecycle';
import { getAwakeningVisual, WEAPON_VISUAL_PROFILES, type WeaponVisualId } from '../systems/weapons/WeaponVisualProfile';
import type { GameScene } from '../scenes/GameScene';

export type BulletOwner = 'player' | 'enemy';

export interface HomingTarget {
  x: number;
  y: number;
}

/** 子母分裂弹 payload: burst into `count` starlets after travelling splitDist px. */
export interface BulletClusterSpec {
  splitDist: number;
  count: number;
  frame: string;
  speed: number;
  tint?: number;
  /** v3.4: optional time-based detonation (ms after fire) in addition to distance. */
  splitAtMs?: number;
  /** Visual scale / spin for emitted starlets (defaults 0.62 / 5.5). */
  scale?: number;
  spin?: number;
  /**
   * v3.4 嵌套分裂: the first `carriers` starlets (default 1) become second-stage
   * "needle" shells that burst again after `delayMs` / `splitDist`.
   */
  nested?: {
    count: number;
    frame: string;
    speed: number;
    splitDist?: number;
    delayMs?: number;
    carriers?: number;
    radiusScale?: number;
    scale?: number;
    spin?: number;
  };
}

/** v3.4 变速脉冲波浪弹: 初速快 → 悬停减速充能 → 二次猛然加速. */
export interface BulletPulseSpec {
  /** Time spent decelerating from the launch speed to `hoverSpeed` (ms). */
  decelMs: number;
  /** Hold (charge) window at `hoverSpeed` before the burst (ms). */
  holdMs: number;
  /** Speed held during the charge window. */
  hoverSpeed: number;
  /** Speed after the burst phase. */
  burstSpeed: number;
}

export interface BulletFireOptions {
  owner: BulletOwner;
  x: number;
  y: number;
  vx: number;
  vy: number;
  damage: number;
  frame: string;
  radius: number;
  depth?: number;
  blend?: Phaser.BlendModes;
  rotation?: number;
  scaleX?: number;
  scaleY?: number;
  pierce?: number;
  homing?: boolean;
  turnRate?: number;
  targetGetter?: (x: number, y: number) => HomingTarget | null;
  isMissile?: boolean;
  isHeavy?: boolean;
  angVel?: number;
  accel?: number;
  maxLife?: number;
  alignToVelocity?: boolean;
  keepRotation?: boolean;
  /** Marks shots fired by the AI mirror copilot for telemetry weighting. */
  fromCopilot?: boolean;
  /** Optional tint for awakened / golden bullets. */
  tint?: number;
  /** --- Boss-arsenal extensions (all optional, pooled-reset in fire) --- */
  /** Visual spin (rad/s) applied to the sprite, e.g. boomerang blades / starlets. */
  spin?: number;
  /** 正弦波纹: lateral snake offset while advancing along the base velocity. */
  sine?: { amp: number; freq: number; phase: number };
  /** 延迟锁定: homing activates only after this delay (missile blinks red first). */
  homingDelayMs?: number;
  /** 回旋飞刃: after `boomerangAtAge` ms the blade steers back to its origin. */
  boomerangAtAge?: number;
  /** 子母分裂弹 spec (see BulletClusterSpec). */
  cluster?: BulletClusterSpec;
  /** v3.4 变速脉冲波浪弹 three-phase speed curve (all fields pooled-reset). */
  pulse?: BulletPulseSpec;
  /** Coloured trail particle accent + emission period (ms). */
  trailColor?: number;
  trailMs?: number;
  /** Visual-only weapon profile id; never used by damage or collision code. */
  visualId?: WeaponVisualId;
  /** Visual-only awakening tier (0..3) for trail width / core tint. */
  visualTier?: number;
}

export class Bullet extends Phaser.Physics.Arcade.Image {
  owner: BulletOwner = 'player';
  damage = 1;
  radius = 5;
  grazed = false;
  pierce = 0;
  homing = false;
  turnRate = 0;
  isMissile = false;
  isHeavy = false;
  fromCopilot = false;
  trailTimer = 0;
  private appliedTimeScale = 1;
  angVel = 0;
  accel = 0;
  age = 0;
  maxLife = 999999;
  alignToVelocity = false;
  targetGetter: ((x: number, y: number) => HomingTarget | null) | null = null;
  hitTargets = new Set<object>();

  /* --- arsenal extensions (reset every fire) --- */
  spin = 0;
  sine: { amp: number; freq: number; phase: number; baseX: number; baseY: number; vx: number; vy: number } | null = null;
  homingDelayMs = 0;
  boomerangAtAge = 0;
  private boomerangOriginX = 0;
  private boomerangOriginY = 0;
  private boomerangActive = false;
  cluster: BulletClusterSpec | null = null;
  private clusterTraveled = 0;
  private clusterDone = false;
  /* ---- v3.4 pulse-curve fields (zero-alloc, reset on every fire) ---- */
  private pulseDecelMs = 0;
  private pulseHoldMs = 0;
  private pulseHoverSpeed = 0;
  private pulseBurstSpeed = 0;
  private pulseStartSpeed = 0;
  private pulseBaseTint = -1;
  private pulseBlinkOn = false;
  private pulseBursting = false;
  trailColor = 0;
  private trailMs = 0;
  visualId: WeaponVisualId | null = null;
  visualTier = 0;

  constructor(scene: Phaser.Scene, x: number, y: number, texture = 'pb_red') {
    super(scene, x, y, texture);
  }

  fire(opts: BulletFireOptions): void {
    this.setTexture(opts.frame);
    enablePooledBody(this, opts.x, opts.y);

    this.owner = opts.owner;
    this.damage = opts.damage;
    this.radius = opts.radius;
    this.grazed = false;
    this.pierce = opts.pierce ?? 0;
    this.homing = opts.homing ?? false;
    this.turnRate = opts.turnRate ?? 0;
    this.isMissile = opts.isMissile ?? false;
    this.isHeavy = opts.isHeavy ?? false;
    this.fromCopilot = opts.fromCopilot ?? false;
    this.trailTimer = 0;
    this.appliedTimeScale = 1;
    this.angVel = opts.angVel ?? 0;
    this.accel = opts.accel ?? 0;
    this.age = 0;
    this.maxLife = opts.maxLife ?? 999999;
    this.alignToVelocity = opts.alignToVelocity ?? false;
    this.targetGetter = opts.targetGetter ?? null;
    this.hitTargets.clear();

    this.spin = opts.spin ?? 0;
    this.homingDelayMs = opts.homingDelayMs ?? 0;
    this.boomerangAtAge = opts.boomerangAtAge ?? 0;
    this.boomerangOriginX = opts.x;
    this.boomerangOriginY = opts.y;
    this.boomerangActive = false;
    this.cluster = opts.cluster ?? null;
    this.clusterTraveled = 0;
    this.clusterDone = false;
    // v3.4 pulse curve
    if (opts.pulse) {
      this.pulseDecelMs = Math.max(1, opts.pulse.decelMs);
      this.pulseHoldMs = Math.max(1, opts.pulse.holdMs);
      this.pulseHoverSpeed = Math.max(10, opts.pulse.hoverSpeed);
      this.pulseBurstSpeed = Math.max(20, opts.pulse.burstSpeed);
      this.pulseStartSpeed = Math.hypot(opts.vx, opts.vy);
      this.pulseBaseTint = opts.tint !== undefined ? opts.tint : -1;
      this.pulseBlinkOn = false;
      this.pulseBursting = false;
    } else {
      this.pulseDecelMs = 0;
      this.pulseHoldMs = 0;
      this.pulseHoverSpeed = 0;
      this.pulseBurstSpeed = 0;
      this.pulseStartSpeed = 0;
      this.pulseBaseTint = -1;
      this.pulseBlinkOn = false;
      this.pulseBursting = false;
    }
    this.trailColor = opts.trailColor ?? 0;
    this.trailMs = opts.trailMs ?? 0;
    this.visualId = opts.visualId ?? null;
    this.visualTier = opts.visualTier ?? 0;
    if (opts.sine) {
      this.sine = {
        amp: opts.sine.amp,
        freq: opts.sine.freq,
        phase: opts.sine.phase,
        baseX: opts.x,
        baseY: opts.y,
        vx: opts.vx,
        vy: opts.vy,
      };
    } else {
      this.sine = null;
    }

    this.setDepth(opts.depth ?? (opts.owner === 'enemy' ? DEPTH.ENEMY_BULLET : DEPTH.PLAYER_BULLET));
    this.setBlendMode(opts.blend ?? (opts.owner === 'player' ? Phaser.BlendModes.ADD : Phaser.BlendModes.NORMAL));
    this.setAlpha(1);
    if (opts.tint !== undefined) this.setTint(opts.tint);
    else this.clearTint();
    this.setScale(opts.scaleX ?? 1, opts.scaleY ?? 1);
    this.setRotation(opts.rotation ?? 0);

    const body = this.body as Phaser.Physics.Arcade.Body;
    // v1.9: 世界空间圆 body —— 判定半径不受贴图缩放/池化复用影响，圆心严格对齐贴图中心。
    setWorldCircleBody(this, this.radius);
    body.setAllowGravity(false);
    this.setVelocity(opts.vx, opts.vy);

    if (this.alignToVelocity || this.isMissile) {
      this.setRotation(Math.atan2(opts.vy, opts.vx) + Math.PI / 2);
    }
    this.setActive(true).setVisible(true);
  }

  /** Scales physical velocity for chrono slow-mo (idempotent). */
  setTimeScale(scale: number): void {
    if (!this.active || Math.abs(scale - this.appliedTimeScale) < 0.001) return;
    const body = this.body as Phaser.Physics.Arcade.Body | null;
    if (body) {
      const ratio = scale / this.appliedTimeScale;
      body.velocity.x *= ratio;
      body.velocity.y *= ratio;
    }
    if (this.sine) {
      this.sine.vx *= scale / this.appliedTimeScale;
      this.sine.vy *= scale / this.appliedTimeScale;
    }
    if (this.pulseHoldMs > 0) {
      const pr = scale / this.appliedTimeScale;
      this.pulseStartSpeed *= pr;
      this.pulseHoverSpeed *= pr;
      this.pulseBurstSpeed *= pr;
    }
    this.appliedTimeScale = scale;
  }

  /** Returns the bullet to the pool and drops per-flight references. */
  deactivate(): void {
    (this.scene as unknown as GameScene | null | undefined)?.ribbons?.release(this);
    this.hitTargets.clear();
    this.targetGetter = null;
    this.sine = null;
    this.cluster = null;
    this.pulseDecelMs = 0;
    this.pulseHoldMs = 0;
    this.pulseHoverSpeed = 0;
    this.pulseBurstSpeed = 0;
    this.pulseStartSpeed = 0;
    this.pulseBaseTint = -1;
    this.pulseBlinkOn = false;
    this.pulseBursting = false;
    this.boomerangAtAge = 0;
    this.boomerangActive = false;
    this.homingDelayMs = 0;
    this.visualId = null;
    this.visualTier = 0;
    this.clearTint();
    disablePooledBody(this);
  }

  tick(_time: number, delta: number): void {
    if (!this.active) return;
    const dt = (delta / 1000) * this.appliedTimeScale;
    this.age += delta * this.appliedTimeScale;
    if (this.age > this.maxLife) {
      this.deactivate();
      return;
    }

    const body = this.body as Phaser.Physics.Arcade.Body | null;
    if (!body) return;
    let vx = body.velocity.x;
    let vy = body.velocity.y;
    let speed = Math.hypot(vx, vy);
    let ang = Math.atan2(vy, vx);

    // --- 子母分裂弹: burst into starlets once the shell has travelled far enough ---
    if (this.cluster && !this.clusterDone) {
      this.clusterTraveled += speed * dt;
      const byDist = this.clusterTraveled >= this.cluster.splitDist;
      const byTime = this.cluster.splitAtMs !== undefined && this.cluster.splitAtMs > 0 && this.age >= this.cluster.splitAtMs;
      if (byDist || byTime) {
        this.clusterDone = true;
        (this.scene as unknown as GameScene).splitEnemyCluster(this);
        return;
      }
    }

    // --- v3.4 变速脉冲波浪弹: 初速快 → 悬停充能闪白 → 二次猛然加速 ---
    if (this.pulseHoldMs > 0) {
      const d1 = this.pulseDecelMs;
      const hold = this.pulseHoldMs;
      const hover = this.pulseHoverSpeed;
      const age = this.age;
      if (age < d1) {
        // smoothstep deceleration from launch speed to hover speed
        const k = age / d1;
        const s = k * k * (3 - 2 * k);
        speed = this.pulseStartSpeed + (hover - this.pulseStartSpeed) * s;
        vx = Math.cos(ang) * speed;
        vy = Math.sin(ang) * speed;
        this.setVelocity(vx, vy);
      } else if (age < d1 + hold) {
        // charge window: parked at hover speed, white flash blink
        if (speed !== hover) {
          speed = hover;
          vx = Math.cos(ang) * speed;
          vy = Math.sin(ang) * speed;
          this.setVelocity(vx, vy);
        }
        const blink = Math.floor(age / 70) % 2 === 0;
        if (blink !== this.pulseBlinkOn) {
          this.pulseBlinkOn = blink;
          if (blink) this.setTint(0xffffff);
          else if (this.pulseBaseTint >= 0) this.setTint(this.pulseBaseTint);
          else this.clearTint();
        }
      } else {
        // burst: snap to the fast phase, restoring the base tint once
        if (!this.pulseBursting) {
          this.pulseBursting = true;
          if (this.pulseBlinkOn) {
            this.pulseBlinkOn = false;
            if (this.pulseBaseTint >= 0) this.setTint(this.pulseBaseTint);
            else this.clearTint();
          }
        }
        const bk = clamp((age - d1 - hold) / 160, 0, 1);
        speed = hover + (this.pulseBurstSpeed - hover) * bk;
        vx = Math.cos(ang) * speed;
        vy = Math.sin(ang) * speed;
        this.setVelocity(vx, vy);
      }
    }

    // --- 延迟锁定导弹: blink red while "acquiring", then slow down and track ---
    if (this.homingDelayMs > 0) {
      if (this.age < this.homingDelayMs) {
        // acquisition blink
        const blink = Math.floor(this.age / 90) % 2 === 0;
        if (blink) this.setTint(0xff5060);
        else this.clearTint();
        // outward drift curve while unarmed
        if (this.angVel !== 0) {
          ang += this.angVel * dt;
          vx = Math.cos(ang) * speed;
          vy = Math.sin(ang) * speed;
          this.setVelocity(vx, vy);
          this.setRotation(ang + Math.PI / 2);
        }
      } else if (this.homingDelayMs > 0 && this.homing) {
        // armed: kill the blink, throttle speed to the slow tracking pace
        this.homingDelayMs = 0;
        this.clearTint();
        const slow = Math.min(speed, 150);
        vx = Math.cos(ang) * slow;
        vy = Math.sin(ang) * slow;
        this.setVelocity(vx, vy);
      }
    }

    if (this.homing && this.targetGetter && this.homingDelayMs <= 0) {
      const target = this.targetGetter(this.x, this.y);
      if (target) {
        const desired = Math.atan2(target.y - this.y, target.x - this.x);
        const diff = Phaser.Math.Angle.Wrap(desired - ang);
        const maxTurn = this.turnRate * dt;
        ang += clamp(diff, -maxTurn, maxTurn);
        vx = Math.cos(ang) * speed;
        vy = Math.sin(ang) * speed;
      }
    }

    // --- 回旋飞刃: after the outbound phase, curve back toward the origin ---
    if (this.boomerangAtAge > 0) {
      if (!this.boomerangActive && this.age >= this.boomerangAtAge) {
        this.boomerangActive = true;
      }
      if (this.boomerangActive) {
        const dist = Math.hypot(this.boomerangOriginX - this.x, this.boomerangOriginY - this.y);
        if (dist < 30) {
          this.deactivate();
          return;
        }
        const desired = Math.atan2(this.boomerangOriginY - this.y, this.boomerangOriginX - this.x);
        const diff = Phaser.Math.Angle.Wrap(desired - ang);
        const maxTurn = 3.4 * dt;
        ang += clamp(diff, -maxTurn, maxTurn);
        speed = clamp(speed + 240 * dt, 90, 265);
        vx = Math.cos(ang) * speed;
        vy = Math.sin(ang) * speed;
        this.setVelocity(vx, vy);
      }
    }

    if (this.angVel !== 0 && this.homingDelayMs <= 0 && !this.boomerangActive) {
      ang += this.angVel * dt;
      vx = Math.cos(ang) * speed;
      vy = Math.sin(ang) * speed;
    }
    if (this.accel !== 0) {
      speed = clamp(speed + this.accel * dt, 40, 1200);
      vx = Math.cos(ang) * speed;
      vy = Math.sin(ang) * speed;
    }
    if (this.homing || this.angVel !== 0 || this.accel !== 0 || this.boomerangActive) {
      this.setVelocity(vx, vy);
    }
    if (this.alignToVelocity) {
      this.setRotation(Math.atan2(vy, vx) + Math.PI / 2);
    }

    // --- 正弦波纹: advance the base position, then apply the lateral snake offset ---
    if (this.sine) {
      const s = this.sine;
      s.baseX += s.vx * dt;
      s.baseY += s.vy * dt;
      const lateral = Math.sin(s.phase + this.age * 0.001 * s.freq * 1000) * s.amp;
      const len = Math.hypot(s.vx, s.vy) || 1;
      const px = -s.vy / len;
      const py = s.vx / len;
      this.setPosition(s.baseX + px * lateral, s.baseY + py * lateral);
      body.reset(this.x, this.y);
    }

    if (this.spin !== 0) {
      this.setRotation(this.rotation + this.spin * dt);
    }

    // ---- Mesh ribbon trails (silky bent energy bands, replaces dot trails) ----
    const gs = this.scene as unknown as GameScene | null | undefined;
    if (gs?.ribbons) {
      const profile = this.owner === 'player' && this.visualId
        ? WEAPON_VISUAL_PROFILES[this.visualId]
        : null;
      if (profile && profile.trailType !== 'none') {
        const aw = getAwakeningVisual(profile.weaponId, this.visualTier);
        const budget = gs.weaponVisuals?.budget ?? 1;
        const width = profile.trailWidth * aw.trailWidthMul * (0.65 + 0.35 * budget);
        // v3.1: stage-themed trail colour for player weapons (red→trailPrimary, blue/purple→trailSecondary), awakening overrides.
        const sv = gs.stageVisuals?.identity?.weaponVfx;
        const stageTrail = sv ? (profile.weaponId === 'vulcan' ? sv.trailPrimary : sv.trailSecondary) : profile.trailColor;
        const color = this.visualTier > 0 ? aw.coreColor : stageTrail;
        // MK-II/III widen and re-tint the ribbon; filaments are drawn by LaserRenderer.
        gs.ribbons.feed(this, this.x, this.y, color, width, profile.trailLifeMs, 6);
      } else if (this.owner === 'player' && this.isMissile) {
        const svm = gs.stageVisuals?.identity?.weaponVfx;
        const mc = this.isHeavy ? 0xffd27a : svm ? svm.trailPrimary : 0xffa64a;
        gs.ribbons.feed(this, this.x, this.y, mc, this.isHeavy ? 17 : 12, 250, 6);
      } else if (this.trailColor !== 0) {
        gs.ribbons.feed(this, this.x, this.y, this.trailColor, 12, 210, 6);
      } else if (this.owner === 'player' && this.texture?.key === 'pb_purple') {
        // Purple homing plasma: violet ribbon with a hotter core.
        gs.ribbons.feed(this, this.x, this.y, 0xc98cff, 14, 230, 6);
      }
    }

    // Continuous dark smoke + orange flame tail for missiles and Boss heavy shells
    if (this.isMissile || (this.owner === 'enemy' && this.isHeavy)) {
      this.trailTimer -= delta;
      if (this.trailTimer <= 0) {
        this.trailTimer = this.isMissile ? 28 : 46;
        (this.scene as unknown as GameScene).fx.emitMissileTrail(this.x, this.y, vx, vy, this.isHeavy);
      }
    } else if (this.trailColor !== 0 && this.trailMs > 0) {
      // 专属颜色拖尾 (blades / lances / ribbons)
      this.trailTimer -= delta;
      if (this.trailTimer <= 0) {
        this.trailTimer = this.trailMs;
        (this.scene as unknown as GameScene).fx.hitSpark(this.x, this.y, this.trailColor, 1);
      }
    }

    if (this.x < -60 || this.x > GAME_WIDTH + 60 || this.y < -100 || this.y > bulletCullY()) {
      this.deactivate();
    }
  }
}
