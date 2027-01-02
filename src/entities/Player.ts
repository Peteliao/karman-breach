import Phaser from 'phaser';
import { DEPTH, GAME_HEIGHT, GAME_WIDTH, PLAYER_SPEED, SAFE_BOTTOM, SAFE_TOP, clamp } from '../constants';
import { MAX_WEAPON_LEVEL, WEAPONS, type WeaponType } from '../config/weapons';
import { AWAKEN_LABEL, AWAKEN_MAX_TIER, AWAKEN_NEED } from '../config/perks';
import { disablePooledBody, setWorldCircleBody } from '../core/PhysicsLifecycle';
import { HdAssetLoader } from '../core/HdAssetLoader';
import { quality } from '../core/Quality';
import { addInternalGlow } from '../systems/PostFx';
import type { WeaponVisualId } from '../systems/weapons/WeaponVisualProfile';
import type { GameScene } from '../scenes/GameScene';
import type { Bullet } from './Bullet';

const TOUCH_SCALE = 1.08;

export class Player extends Phaser.Physics.Arcade.Sprite {
  declare scene: GameScene;

  weaponType: WeaponType = 'red';
  weaponLevel = 1;
  /** Weapon awakening beyond Lv.6: 0 = none, 1..3 = MK-I..MK-III. */
  awakenTier = 0;
  awakenCharge = 0;
  bombs = 3;
  bombCharge = 0;
  shield = 0;
  /** V2 #9: AI-regulated hex shield expiry (playerShieldTtlMs). */
  shieldExpireAt = 0;
  missilePodLevel = 0;
  overdriveUntil = 0;
  invincibleUntil = 0;
  /** v1.9 核心受击圆半径（6.5px，HARD 7.0px）；白芯视觉按 coreRadius/5 等比放大。 */
  coreRadius = 6.5;
  powerBoostUntil = 0;
  bombCooldownUntil = 0;
  grazeUntil = 0;
  dead = false;
  /** External autopilot command (set by GameScene while tactical autopilot holds control). */
  autopilotControl = false;
  autopilotVx = 0;
  autopilotVy = 0;

  private fireTimer = 0;
  private missileTimer = 0;
  private missilePodTimer = 0;
  private podSide = -1;
  private lastX = 0;
  private awakenFxTimer = 0;
  private cursors: Phaser.Types.Input.Keyboard.CursorKeys | null = null;
  private keys: Record<string, Phaser.Input.Keyboard.Key> = {};
  private dragging = false;
  private dragPointerId: number | null = null;
  private dragStartPointerX = 0;
  private dragStartPointerY = 0;
  private dragStartPlayerX = 0;
  private dragStartPlayerY = 0;
  private dragTargetX = 0;
  private dragTargetY = 0;

  private hitbox: Phaser.GameObjects.Image;
  private aura: Phaser.GameObjects.Image;
  private shieldVisual: Phaser.GameObjects.Image;
  private shipGlow: Phaser.Filters.Glow | null = null;
  private auraGlow: Phaser.Filters.Glow | null = null;
  private shieldGlow: Phaser.Filters.Glow | null = null;

  constructor(scene: GameScene, x: number, y: number) {
    super(scene, x, y, 'player');
    this.scene = scene;
    scene.add.existing(this);
    scene.physics.add.existing(this);
    this.setDepth(DEPTH.PLAYER);
    this.setOrigin(0.5, 0.5);
    this.setScale(1);
    // HD hot-plug: swap to the high-res skin when present, procedural otherwise.
    HdAssetLoader.applyTexture(this, 'player');
    // Dynamic lighting (terrain + ships are lit; bullets and UI never are).
    scene.lightRig?.attach(this, true);

    const body = this.body as Phaser.Physics.Arcade.Body;
    // v1.9: 核心受击圆 5px → 6.5px（HARD 7.0px），肉眼穿透驾驶舱必掉血。
    const hardMode = scene.aiDirector.spec.id === 'hard';
    this.coreRadius = hardMode ? 7.0 : 6.5;
    // v1.9: 世界空间圆 body —— HD 皮肤归一化后 scaleX≈0.15，直接 setCircle 会把
    // 命中圆缩到 ~1px（"碰弹不掉血"真凶之一）。helper 按缩放反算源半径，保持世界半径精确。
    const radius = this.coreRadius;
    setWorldCircleBody(this, radius);
    body.setAllowGravity(false);

    this.hitbox = scene.add.image(x, y, 'player_hitbox');
    this.hitbox.setDepth(DEPTH.PLAYER_HITBOX).setBlendMode(Phaser.BlendModes.ADD).setVisible(false).setAlpha(0.9);

    this.aura = scene.add.image(x, y, 'ring');
    this.aura.setDepth(DEPTH.PLAYER - 1).setBlendMode(Phaser.BlendModes.ADD).setTint(0x4ff3ff).setAlpha(0).setScale(0.42);

    this.shieldVisual = scene.add.image(x, y, 'fx_hex_shield');
    this.shieldVisual.setDepth(DEPTH.PLAYER + 1).setBlendMode(Phaser.BlendModes.ADD).setVisible(false).setAlpha(0.85);
    this.refreshQualityFx();

    const keyboard = scene.input.keyboard;
    if (keyboard) {
      this.cursors = keyboard.createCursorKeys();
      this.keys = keyboard.addKeys('W,A,S,D,SPACE,X') as Record<string, Phaser.Input.Keyboard.Key>;
    }

    scene.input.on(Phaser.Input.Events.POINTER_DOWN, this.onPointerDown, this);
    scene.input.on(Phaser.Input.Events.POINTER_MOVE, this.onPointerMove, this);
    scene.input.on(Phaser.Input.Events.POINTER_UP, this.onPointerUp, this);
    scene.input.on(Phaser.Input.Events.POINTER_UP_OUTSIDE, this.onPointerUp, this);
    // A pointer-up that lands while the scene is paused (modal / pause overlay)
    // never reaches this scene's input plugin, so cancel any live drag on pause
    // and on sleep — otherwise the stale drag swallows every later touch/mouse drag.
    scene.events.on(Phaser.Scenes.Events.PAUSE, this.onScenePause);
    scene.events.on(Phaser.Scenes.Events.SLEEP, this.onScenePause);

    this.lastX = x;
    this.dragTargetX = x;
    this.dragTargetY = y;
  }

  /**
   * Lazily creates the small set of internal Glow filters used by the flagship
   * tier: awakened/overdrive hull contour, aura ring and autopilot shield.
   */
  refreshQualityFx(): void {
    if (quality.profile.glow) {
      if (!this.shipGlow) this.shipGlow = addInternalGlow(this, 0xffd76a, 2.0, 0, 9);
      if (!this.auraGlow) this.auraGlow = addInternalGlow(this.aura, 0xffd76a, 2.2, 0, 8);
      if (!this.shieldGlow) this.shieldGlow = addInternalGlow(this.shieldVisual, 0x4ff3ff, 2.0, 0, 8);
    }
    this.updateGlowFx(this.scene?.time?.now ?? 0, false);
  }

  private updateGlowFx(time: number, overdrive: boolean): void {
    const glowOn = quality.profile.glow;
    const awaken = this.awakenTier > 0;
    if (this.shipGlow) {
      this.setRenderFilters(glowOn && (awaken || overdrive));
      if (glowOn) {
        this.shipGlow.outerStrength = (awaken ? 1.5 + 0.45 * this.awakenTier : 1.1) + 0.45 * Math.sin(time * 0.012);
      }
    }
    if (this.auraGlow) this.aura.setRenderFilters(glowOn && (awaken || overdrive));
    if (this.shieldGlow) {
      this.shieldVisual.setRenderFilters(glowOn && this.shield > 0);
      if (glowOn) this.shieldGlow.outerStrength = 1.7 + 0.5 * Math.sin(time * 0.009);
    }
  }

  /** Releases any in-progress pointer drag and parks the drag target on the ship. */
  cancelDrag(): void {
    this.dragging = false;
    this.dragPointerId = null;
    this.dragTargetX = this.x;
    this.dragTargetY = this.y;
  }

  private onScenePause = (): void => {
    this.cancelDrag();
  };

  /** True while the pointer owning the active drag is still pressed. */
  private isDragPointerDown(): boolean {
    if (this.dragPointerId === null) return false;
    const pointers = this.scene.input?.manager?.pointers as Phaser.Input.Pointer[] | undefined;
    if (!pointers) return true;
    for (let i = 0; i < pointers.length; i++) {
      const p = pointers[i];
      if (p && p.id === this.dragPointerId) return p.isDown === true;
    }
    // The pointer slot was recycled/removed → the drag is stale.
    return false;
  }

  private onPointerDown(pointer: Phaser.Input.Pointer): void {
    if (this.dead || this.scene.isRunOver()) return;
    if (pointer.rightButtonDown && pointer.rightButtonDown()) return;
    if (this.dragPointerId !== null) {
      if (this.dragPointerId === pointer.id) {
        // Same pointer slot pressed again after a swallowed pointer-up → re-anchor.
        this.cancelDrag();
      } else if (this.isDragPointerDown()) {
        return; // another finger is already steering
      } else {
        this.cancelDrag();
      }
    }
    this.dragPointerId = pointer.id;
    this.dragging = true;
    this.dragStartPointerX = pointer.x;
    this.dragStartPointerY = pointer.y;
    this.dragStartPlayerX = this.x;
    this.dragStartPlayerY = this.y;
    this.dragTargetX = this.x;
    this.dragTargetY = this.y;
  }

  private onPointerMove(pointer: Phaser.Input.Pointer): void {
    if (!this.dragging || pointer.id !== this.dragPointerId) {
      // Seamless re-capture: a finger / mouse button that stayed pressed across a
      // pause (e.g. thumb resting on the field while a dialog was tapped) starts
      // steering again as soon as it moves — no need to lift and touch again.
      if (!this.dragging && this.dragPointerId === null && pointer.isDown
        && !this.dead && !this.scene.isRunOver()) {
        this.dragPointerId = pointer.id;
        this.dragging = true;
        this.dragStartPointerX = pointer.x;
        this.dragStartPointerY = pointer.y;
        this.dragStartPlayerX = this.x;
        this.dragStartPlayerY = this.y;
        this.dragTargetX = this.x;
        this.dragTargetY = this.y;
      }
      return;
    }
    if (!pointer.isDown) {
      this.cancelDrag();
      return;
    }
    // Field bounds follow the safe-area insets so touch targets stay reachable
    // below the notch and above the home indicator on tall phones (#2).
    this.dragTargetX = clamp(
      this.dragStartPlayerX + (pointer.x - this.dragStartPointerX) * TOUCH_SCALE,
      24,
      GAME_WIDTH - 24,
    );
    this.dragTargetY = clamp(
      this.dragStartPlayerY + (pointer.y - this.dragStartPointerY) * TOUCH_SCALE,
      120 + SAFE_TOP,
      GAME_HEIGHT - SAFE_BOTTOM - 98,
    );
  }

  private onPointerUp(pointer: Phaser.Input.Pointer): void {
    if (pointer.id !== this.dragPointerId) return;
    this.cancelDrag();
  }

  get weapon() {
    return WEAPONS[this.weaponType];
  }

  /** True while the player is actively steering via keys/WASD or touch drag. */
  isManualInputDown(): boolean {
    if (this.dragging) return true;
    const cur = this.cursors;
    if (!cur) return false;
    return cur.left.isDown || cur.right.isDown || cur.up.isDown || cur.down.isDown
      || !!this.keys.A?.isDown || !!this.keys.D?.isDown || !!this.keys.W?.isDown || !!this.keys.S?.isDown;
  }

  get powerBoosted(): boolean {
    return this.scene.time.now < this.powerBoostUntil;
  }

  get awakenNeed(): number {
    return this.awakenTier >= AWAKEN_MAX_TIER ? 0 : AWAKEN_NEED[this.awakenTier];
  }

  get awakenLabel(): string {
    return AWAKEN_LABEL[this.awakenTier] ?? '';
  }

  isInvincible(now: number): boolean {
    return now < this.invincibleUntil;
  }

  addBombCharge(amount: number): boolean {
    if (this.bombs >= 5 && this.bombCharge >= 100) return false;
    this.bombCharge = clamp(this.bombCharge + amount, 0, 100);
    if (this.bombCharge >= 100) {
      this.bombCharge = 0;
      if (this.bombs < 5) {
        this.bombs += 1;
        return true;
      }
    }
    return false;
  }

  addBomb(): boolean {
    if (this.bombs >= 5) return false;
    this.bombs += 1;
    return true;
  }

  /**
   * Same-color crystal upgrades Lv.1→6; at Lv.6 it charges the awakening gauge
   * (MK-I → MK-II → MK-III) so crystal pickups stay valuable through 15~25+ min.
   */
  upgradeWeapon(color: WeaponType): 'upgrade' | 'switch' | 'max' | 'charge' | 'awaken' {
    if (color === this.weaponType) {
      if (this.weaponLevel < MAX_WEAPON_LEVEL) {
        this.weaponLevel += 1;
        return 'upgrade';
      }
      if (this.awakenTier < AWAKEN_MAX_TIER) {
        // V2 #8: "提高挑战" stance grants extra awaken charge per crystal.
        const bonus = 1
          + (this.scene.perks?.effects.awakeningChargeBonus ?? 0)
          + this.scene.aiDirector.actAwakenBonus();
        this.awakenCharge += bonus;
        const need = AWAKEN_NEED[this.awakenTier];
        if (this.awakenCharge >= need) {
          this.awakenCharge = 0;
          this.awakenTier += 1;
          this.scene.weaponVisuals?.onAwaken(this.x, this.y, this.awakenTier);
          return 'awaken';
        }
        return 'charge';
      }
      return 'max';
    }
    this.weaponType = color;
    return 'switch';
  }

  /** v2.0: direct awaken gauge charge (shop "满级可选 觉醒充能 +1"). */
  addAwakenCharge(amount = 1): 'charge' | 'awaken' | 'max' {
    if (this.awakenTier >= AWAKEN_MAX_TIER) return 'max';
    this.awakenCharge += Math.max(1, amount);
    const need = AWAKEN_NEED[this.awakenTier];
    if (this.awakenCharge >= need) {
      this.awakenCharge = 0;
      this.awakenTier += 1;
      this.scene.weaponVisuals?.onAwaken(this.x, this.y, this.awakenTier);
      return 'awaken';
    }
    return 'charge';
  }

  energyBoost(now: number): boolean {
    const mult = (this.scene.perks?.effects.overdriveDurationMult ?? 1)
      * this.scene.aiDirector.modifiers.buffDurationMult;
    this.powerBoostUntil = now + 8000 * mult;
    return this.addBombCharge(48);
  }

  grantInvincible(now: number, ms: number): void {
    this.invincibleUntil = Math.max(this.invincibleUntil, now + ms);
  }

  /** Overwrites invincibility instead of max-merging (used on stage load to clear stale guards). */
  resetInvincible(now: number, ms: number): void {
    this.invincibleUntil = now + ms;
  }

  overdriveActive(now: number): boolean {
    return now < this.overdriveUntil;
  }

  updateShieldVisual(): void {
    this.shieldVisual.setVisible(this.shield > 0);
  }

  /**
   * V2 #9: grants one hex shield layer with an AI-regulated TTL
   * (frustrated players keep shields noticeably longer).
   */
  grantShield(now: number): void {
    this.shield = Math.min(2, this.shield + 1);
    this.shieldExpireAt = now + this.scene.aiDirector.playerShieldTtlMs();
    this.updateShieldVisual();
  }

  /** Re-arms the TTL after a checkpoint restore (shield layers persist, clocks don't). */
  refreshShieldTtl(now: number): void {
    if (this.shield > 0) this.shieldExpireAt = now + this.scene.aiDirector.playerShieldTtlMs();
    else this.shieldExpireAt = 0;
  }

  /** Consumes one shield layer; returns true if the hit was absorbed. */
  consumeShield(): boolean {
    if (this.shield <= 0) return false;
    this.shield -= 1;
    if (this.shield <= 0) this.shieldExpireAt = 0;
    this.updateShieldVisual();
    return true;
  }

  takeHit(now: number): void {
    const buffer = this.scene.perks?.effects.invulnBufferMs ?? 0;
    const diff = this.scene.aiDirector.spec.id;
    // v1.9: 受击后无敌 2.5s → 1.4s（HARD 1.0s，EASY 1.6s）——连环失误真正致命。
    const baseMs = diff === 'hard' ? 1000 : diff === 'easy' ? 1600 : 1400;
    this.weaponLevel = Math.max(1, this.weaponLevel - 1);
    this.invincibleUntil = now + baseMs + buffer;
    this.grazeUntil = now + 400;
  }

  tryBomb(now: number): boolean {
    if (this.dead || this.scene.isRunOver()) return false;
    if (this.bombs <= 0 || now < this.bombCooldownUntil) return false;
    this.bombs -= 1;
    this.bombCooldownUntil = now + 1200;
    this.invincibleUntil = Math.max(this.invincibleUntil, now + 2000);
    this.scene.onPlayerBomb();
    return true;
  }

  markDead(): void {
    this.dead = true;
    this.cancelDrag();
    this.setVisible(false);
    this.aura.setVisible(false);
    this.hitbox.setVisible(false);
    this.shieldVisual.setVisible(false);
    this.shield = 0;
    this.shieldExpireAt = 0;
    disablePooledBody(this);
  }

  tick(time: number, delta: number): void {
    if (this.dead) return;
    const dt = Math.min(0.05, delta / 1000);
    // Self-heal a drag whose pointer-up was never delivered (e.g. lifted over a modal).
    if (this.dragging && !this.isDragPointerDown()) this.cancelDrag();

    // ---- input: keyboard vector ----
    let ix = 0;
    let iy = 0;
    const cur = this.cursors;
    if (cur) {
      if (cur.left.isDown || this.keys.A?.isDown) ix -= 1;
      if (cur.right.isDown || this.keys.D?.isDown) ix += 1;
      if (cur.up.isDown || this.keys.W?.isDown) iy -= 1;
      if (cur.down.isDown || this.keys.S?.isDown) iy += 1;
    }

    if (ix !== 0 || iy !== 0) {
      const len = Math.hypot(ix, iy);
      ix /= len;
      iy /= len;
      const speed = PLAYER_SPEED * (this.scene.perks?.effects.moveSpeedMult ?? 1);
      this.x += ix * speed * dt;
      this.y += iy * speed * dt;
    } else if (this.dragging) {
      const k = 1 - Math.exp(-dt * 24);
      this.x += (this.dragTargetX - this.x) * k;
      this.y += (this.dragTargetY - this.y) * k;
    } else if (this.autopilotControl) {
      this.x += this.autopilotVx * dt;
      this.y += this.autopilotVy * dt;
    }

    // bomb keys (Space / X)
    const space = this.keys.SPACE;
    const xKey = this.keys.X;
    if ((space && Phaser.Input.Keyboard.JustDown(space)) || (xKey && Phaser.Input.Keyboard.JustDown(xKey))) {
      this.tryBomb(time);
    }

    // weather wind drift
    const wind = this.scene.weather.currentWind();
    if (wind !== 0) this.x += wind * dt;

    this.x = clamp(this.x, 24, GAME_WIDTH - 24);
    this.y = clamp(this.y, 120 + SAFE_TOP, GAME_HEIGHT - SAFE_BOTTOM - 98);

    // bank into movement
    const vx = (this.x - this.lastX) / Math.max(0.001, dt);
    const targetTilt = clamp(vx / 620, -1, 1) * 0.3;
    this.rotation = Phaser.Math.Linear(this.rotation, targetTilt, Math.min(1, dt * 14));
    this.lastX = this.x;

    const inv = this.isInvincible(time);
    // High-frequency clear blink while invincible.
    this.setAlpha(inv ? 0.25 + 0.75 * Math.abs(Math.sin(time * 0.045)) : 1);

    // hitbox + graze/boost aura: auto-reveal the 5px hitbox whenever any enemy bullet is within 95px.
    this.hitbox.setPosition(this.x, this.y);
    const grazeGlow = time < this.grazeUntil;
    let nearestD2 = 999999;
    const enemyBullets = this.scene.enemyBullets.getChildren();
    for (let i = 0; i < enemyBullets.length; i++) {
      const b = enemyBullets[i] as Bullet;
      if (!b.active) continue;
      const dx = b.x - this.x;
      const dy = b.y - this.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < nearestD2) nearestD2 = d2;
    }
    const nearestDist = Math.sqrt(nearestD2);
    const nearBullet = nearestDist < 95;
    const showHit = inv || grazeGlow || this.bombCharge >= 90 || nearBullet;
    // v1.9: 白芯高亮更清晰，且视觉半径 = 实际受击圆（coreRadius / 5 等比放大）。
    const hitAlpha = inv ? 1 : nearBullet ? clamp(0.75 + ((95 - nearestDist) / 95) * 0.25, 0.75, 1) : 0.9;
    const coreScale = this.coreRadius / 5;
    this.hitbox.setAlpha(showHit ? hitAlpha : 0);
    this.hitbox.setVisible(showHit);
    this.hitbox.setScale((inv ? 1.15 : nearBullet ? 1.08 + 0.12 * (1 - nearestDist / 95) : 1) * coreScale);
    this.aura.setPosition(this.x, this.y);
    const overdrive = this.overdriveActive(time);
    this.setTint(overdrive ? 0xffe6a8 : 0xffffff);
    if (overdrive) {
      this.aura.setTint(0xffd76a);
      this.aura.setAlpha(0.28 + Math.sin(time * 0.02) * 0.08);
      this.aura.setScale(0.7 + Math.sin(time * 0.012) * 0.05);
    } else if (this.awakenTier > 0) {
      this.aura.setTint(0xffd76a);
      this.aura.setAlpha(0.14 + 0.06 * this.awakenTier + Math.sin(time * 0.014) * 0.05);
      this.aura.setScale(0.5 + 0.06 * this.awakenTier + Math.sin(time * 0.01) * 0.04);
    } else {
      this.aura.setTint(0x4ff3ff);
    }
    // Golden flow feedback for awakened weapons (MK-I ~ MK-III)
    this.updateGlowFx(time, overdrive);
    if (this.awakenTier > 0) {
      this.awakenFxTimer -= dt;
      if (this.awakenFxTimer <= 0) {
        this.awakenFxTimer = 0.42;
        this.scene.fx.pulseRing(this.x, this.y, 0xffd76a, 0.14, 0.9 + 0.18 * this.awakenTier, 380, 0.42);
      }
    }
    if (this.shield > 0) {
      // V2 #9: AI-regulated shield TTL — expiry softly dissipates one layer.
      if (time >= this.shieldExpireAt && this.shieldExpireAt > 0) {
        this.shield -= 1;
        if (this.shield > 0) {
          this.shieldExpireAt = time + this.scene.aiDirector.playerShieldTtlMs();
        } else {
          this.shieldExpireAt = 0;
        }
        this.updateShieldVisual();
        this.scene.fx.hitSpark(this.x, this.y, 0x7ef5ff, 6);
        this.scene.fx.pulseRing(this.x, this.y, 0x4ff3ff, 0.15, 1.7, 400, 0.7);
        this.scene.lightRig?.flashExplosion(this.x, this.y, 1.1, 0x4ff3ff);
        this.scene.fx.popupText(this.x, this.y - 52, '护盾能量耗散', '#7ef5ff', 15);
      }
      this.shieldVisual.setPosition(this.x, this.y);
      this.shieldVisual.setRotation(time * 0.0008);
      this.shieldVisual.setAlpha(0.72 + Math.sin(time * 0.009) * 0.14);
    }
    if (!overdrive) {
      if (time < this.grazeUntil) {
        const t = 1 - (this.grazeUntil - time) / 450;
        this.aura.setAlpha(0.55 * (1 - clamp(t, 0, 1)));
        this.aura.setScale(0.42 + clamp(t, 0, 1) * 0.35);
      } else if (this.powerBoosted) {
        this.aura.setAlpha(0.18 + Math.sin(time * 0.012) * 0.06);
        this.aura.setScale(0.58 + Math.sin(time * 0.008) * 0.04);
      } else {
        this.aura.setAlpha(0);
      }
    }

    // ---- automatic fire ----
    if (!this.scene.canPlayerShoot()) return;
    const fx = this.scene.perks?.effects;
    const boosted = this.powerBoosted;
    const interval = this.weapon.interval
      * (boosted ? 0.8 : 1)
      * (overdrive ? 0.7 : 1)
      * (fx?.fireIntervalMult ?? 1)
      * (1 - 0.06 * this.awakenTier);
    this.fireTimer -= delta;
    if (this.fireTimer <= 0) {
      this.fireTimer = Math.max(0, this.fireTimer + interval);
      this.fire(boosted);
    }
    this.missileTimer -= delta;
    if ((this.weaponLevel >= 3 || overdrive) && this.missileTimer <= 0) {
      this.missileTimer = (boosted ? 560 : 720) * (overdrive ? 0.72 : 1) * (fx?.missileCooldownMult ?? 1);
      this.fireMissiles(boosted, overdrive);
    }
    this.missilePodTimer -= delta;
    if (this.missilePodLevel > 0 && this.missilePodTimer <= 0) {
      this.missilePodTimer = (this.missilePodLevel >= 3 ? 520 : this.missilePodLevel === 2 ? 700 : 920) * (fx?.missileCooldownMult ?? 1);
      this.fireMissilePod();
    }
  }

  private fireMissilePod(): void {
    const count = this.missilePodLevel;
    for (let i = 0; i < count; i++) {
      // Lv.1 alternates left/right launch tubes instead of always firing from the left.
      const off = count === 1 ? this.podSide * 28 : (i - (count - 1) / 2) * 30;
      this.scene.playerBullets.spawn({
        owner: 'player',
        x: this.x + off,
        y: this.y + 12,
        vx: off * 3,
        vy: -460,
        damage: 1.5,
        frame: 'pb_missile',
        radius: 5,
        homing: true,
        turnRate: 6.2,
        isMissile: true,
        alignToVelocity: true,
        accel: 120,
        targetGetter: this.scene.getHomingTarget,
        blend: Phaser.BlendModes.NORMAL,
        visualId: 'missile',
        visualTier: this.awakenTier,
      });
    }
    if (count === 1) this.podSide = -this.podSide;
  }

  private fire(boosted: boolean): void {
    const level = this.overdriveActive(this.scene.time.now) ? 6 : this.weaponLevel;
    const spec = this.weapon.levels[level - 1];
    const pool = this.scene.playerBullets;
    const fx = this.scene.perks?.effects;
    const awaken = this.awakenTier;
    const mult = (boosted ? 1.16 * (fx?.overdrivePowerMult ?? 1) : 1)
      * (fx?.weaponDamageMult ?? 1)
      * (1 + 0.12 * awaken);
    const sizeMul = 1 + (fx?.bulletScaleBonus ?? 0) + 0.1 * awaken;
    const pierceBonus = (fx?.pierceBonus ?? 0) + awaken;
    const golden = awaken > 0 ? 0xfff0b8 : undefined;
    const px = this.x;
    const py = this.y - 30;
    const visualId: WeaponVisualId = this.weaponType === 'blue' ? 'laser' : this.weaponType === 'purple' ? 'plasma' : 'vulcan';
    // Six-stage visual pipeline: charge/emit handled by the visual controller;
    // flight trails come from Bullet visual profiles; impact from GameScene.
    this.scene.weaponVisuals?.onFire(visualId, px, py - 4, {
      angleDeg: -90,
      awakenTier: awaken,
      scale: (this.weaponType === 'blue' ? 0.72 : 0.9) + awaken * 0.06,
      level,
    });

    if (this.weaponType === 'red') {
      const count = spec.count + (awaken >= 2 ? 1 : 0);
      const spread = spec.spread ?? 0;
      const speed = spec.speed ?? 1000;
      const radius = (spec.radius ?? 5) * sizeMul;
      for (let i = 0; i < count; i++) {
        const t = count === 1 ? 0.5 : i / (count - 1);
        const a = -Math.PI / 2 + ((t - 0.5) * spread * Math.PI) / 180;
        pool.spawn({
          owner: 'player',
          x: px + (t - 0.5) * 16,
          y: py,
          vx: Math.cos(a) * speed,
          vy: Math.sin(a) * speed,
          damage: spec.damage * mult,
          frame: 'pb_red',
          radius,
          scaleX: sizeMul,
          scaleY: sizeMul,
          pierce: pierceBonus,
          tint: golden,
          alignToVelocity: true,
          blend: Phaser.BlendModes.ADD,
          visualId: 'vulcan',
          visualTier: awaken,
        });
      }
      this.scene.audio.playSfx('shootRed');
    } else if (this.weaponType === 'blue') {
      const beams = spec.beams ?? [];
      for (const beam of beams) {
        pool.spawn({
          owner: 'player',
          x: px + beam.dx,
          y: py - 12,
          vx: 0,
          vy: spec.speed ?? 1250,
          damage: beam.damage * mult,
          frame: beam.frame,
          radius: beam.radius * sizeMul,
          pierce: beam.pierce + pierceBonus,
          scaleX: (beam.scaleX ?? 1) * (1 + 0.07 * awaken),
          scaleY: (beam.scaleY ?? 1) * (1 + 0.05 * awaken),
          tint: golden,
          blend: Phaser.BlendModes.ADD,
          visualId: 'laser',
          visualTier: awaken,
        });
      }
      this.scene.audio.playSfx('shootBlue');
    } else {
      const count = spec.count + (awaken >= 2 ? 1 : 0);
      const speed = spec.speed ?? 660;
      const radius = (spec.radius ?? 8) * sizeMul;
      for (let i = 0; i < count; i++) {
        const off = (i - (count - 1) / 2) * 16;
        const a = -Math.PI / 2 + off * 0.014;
        pool.spawn({
          owner: 'player',
          x: px + off * 0.6,
          y: py,
          vx: Math.cos(a) * speed,
          vy: Math.sin(a) * speed,
          damage: spec.damage * mult,
          frame: 'pb_purple',
          radius,
          scaleX: sizeMul,
          scaleY: sizeMul,
          pierce: pierceBonus,
          tint: golden,
          homing: true,
          turnRate: spec.turnRate ?? 6,
          targetGetter: this.scene.getHomingTarget,
          blend: Phaser.BlendModes.ADD,
          visualId: 'plasma',
          visualTier: awaken,
        });
      }
      this.scene.audio.playSfx('shootPurple');
    }

    // Side Array perk: extra angled side trajectories every volley (stackable).
    const sideShots = fx?.sideShots ?? 0;
    if (sideShots > 0) {
      const frame = this.weaponType === 'red' ? 'pb_red' : this.weaponType === 'blue' ? 'pb_blue' : 'pb_purple';
      const speed = (spec.speed ?? 900) * 0.92;
      const sideRadius = 4.4 * sizeMul;
      for (let i = 0; i < sideShots; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        const tier = Math.floor(i / 2);
        const a = -Math.PI / 2 + side * (0.3 + 0.11 * tier);
        pool.spawn({
          owner: 'player',
          x: px + side * 14,
          y: py + 6,
          vx: Math.cos(a) * speed,
          vy: Math.sin(a) * speed,
          damage: spec.damage * mult * 0.65,
          frame,
          radius: sideRadius,
          scaleX: sizeMul,
          scaleY: sizeMul,
          pierce: pierceBonus + (this.weaponType === 'blue' ? 1 : 0),
          tint: golden,
          homing: this.weaponType === 'purple',
          turnRate: 4.6,
          targetGetter: this.weaponType === 'purple' ? this.scene.getHomingTarget : undefined,
          alignToVelocity: true,
          blend: Phaser.BlendModes.ADD,
          visualId,
          visualTier: awaken,
        });
      }
    }
  }

  private fireMissiles(boosted: boolean, overdrive = false): void {
    const count = overdrive ? 3 : this.weaponLevel >= 5 ? 3 : 2;
    const mult = (boosted ? 1.16 : 1) * (overdrive ? 1.25 : 1);
    for (let i = 0; i < count; i++) {
      const off = count === 2 ? (i === 0 ? -22 : 22) : (i - 1) * 22;
      const a = -Math.PI / 2 + off * 0.012;
      this.scene.weaponVisuals?.onFire('missile', this.x + off, this.y - 12, {
        angleDeg: -90,
        awakenTier: this.awakenTier,
        scale: 0.6,
      });
      this.scene.playerBullets.spawn({
        owner: 'player',
        x: this.x + off,
        y: this.y - 6,
        vx: Math.cos(a) * 520,
        vy: Math.sin(a) * 520,
        damage: 2.3 * mult,
        frame: 'pb_missile',
        radius: 6,
        homing: true,
        turnRate: 4.8,
        isMissile: true,
        alignToVelocity: true,
        accel: 170,
        targetGetter: this.scene.getHomingTarget,
        blend: Phaser.BlendModes.NORMAL,
        visualId: 'missile',
        visualTier: this.awakenTier,
      });
    }
    this.scene.audio.playSfx('missile');
  }

  destroy(fromScene?: boolean): void {
    const s = this.scene;
    if (s?.input) {
      s.input.off(Phaser.Input.Events.POINTER_DOWN, this.onPointerDown, this);
      s.input.off(Phaser.Input.Events.POINTER_MOVE, this.onPointerMove, this);
      s.input.off(Phaser.Input.Events.POINTER_UP, this.onPointerUp, this);
      s.input.off(Phaser.Input.Events.POINTER_UP_OUTSIDE, this.onPointerUp, this);
    }
    if (s?.events) {
      s.events.off(Phaser.Scenes.Events.PAUSE, this.onScenePause);
      s.events.off(Phaser.Scenes.Events.SLEEP, this.onScenePause);
    }
    s?.lightRig?.detach(this);
    this.shipGlow = null;
    this.auraGlow = null;
    this.shieldGlow = null;
    this.hitbox?.destroy();
    this.aura?.destroy();
    this.shieldVisual?.destroy();
    super.destroy(fromScene);
  }
}
