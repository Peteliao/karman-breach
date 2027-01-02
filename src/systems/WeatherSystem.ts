import Phaser from 'phaser';
import { t } from '../i18n';
import { DEPTH, EVENTS, GAME_HEIGHT, GAME_WIDTH, clamp } from '../constants';
import { audio } from './AudioManager';
import type { StageThemeConfig } from '../config/stages/types';

type WeatherType = NonNullable<StageThemeConfig['weather']>['type'];

export class WeatherSystem {
  private scene: Phaser.Scene;
  private type: WeatherType = 'none';
  private intervalMs = 5000;
  private emitters: Phaser.GameObjects.Particles.ParticleEmitter[] = [];
  private gustEmitter: Phaser.GameObjects.Particles.ParticleEmitter | null = null;
  private overlay: Phaser.GameObjects.Rectangle | null = null;
  private graphics: Phaser.GameObjects.Graphics | null = null;
  private cycleTimer: Phaser.Time.TimerEvent | null = null;
  private extraTimer: Phaser.Time.TimerEvent | null = null;
  private flakTimer: Phaser.Time.TimerEvent | null = null;
  private flakSmoke: Phaser.GameObjects.Particles.ParticleEmitter | null = null;
  private flakFlashes: Phaser.GameObjects.Image[] = [];
  private rainGlint: Phaser.GameObjects.Particles.ParticleEmitter | null = null;
  private token = 0;

  // sandstorm / blizzard wind
  private windDir = -1;
  private windStrength = 0;
  private gustUntil = 0;
  private sandGustTimer: Phaser.Time.TimerEvent | null = null;

  // lightning
  private revealUntil = 0;
  private lightningSfxTimer: Phaser.Time.TimerEvent | null = null;

  // long-run act depth atmosphere
  private emitterBase: { emitter: Phaser.GameObjects.Particles.ParticleEmitter; freq: number }[] = [];
  private depthScale = 1;
  private rageUntil = 0;
  private alertOverlay: Phaser.GameObjects.Rectangle | null = null;
  private alertBaseAlpha = 0;
  private overlayBaseAlpha = 0;

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
    // Reused across stages: distant anti-air smoke column (NORMAL, dark mass)
    this.flakSmoke = scene.add.particles(0, 0, 'fx_smoke', {
      emitting: false,
      speedX: { min: -10, max: 10 },
      speedY: { min: -52, max: -22 },
      lifespan: { min: 1400, max: 2400 },
      scale: { start: 0.22, end: 1.15 },
      alpha: { start: 0.48, end: 0 },
      tint: [0x181a22, 0x2c2e36],
      rotate: { min: -20, max: 20 },
      maxAliveParticles: 60,
    }).setDepth(DEPTH.BG_GROUND + 4);
  }

  setStage(theme: StageThemeConfig): void {
    this.clear();
    this.token += 1;
    this.type = theme.weather?.type ?? 'none';
    this.intervalMs = theme.weather?.intervalMs ?? 5000;
    this.windStrength = 0;
    this.rainGlint = null;
    this.depthScale = 1;
    this.rageUntil = 0;
    this.alertBaseAlpha = 0;
    this.overlayBaseAlpha = 0;

    const depth = DEPTH.BG_WEATHER;
    const overlayDepth = DEPTH.BG_GROUND + 2;
    const add = (emitter: Phaser.GameObjects.Particles.ParticleEmitter): Phaser.GameObjects.Particles.ParticleEmitter => {
      emitter.setDepth(depth);
      this.emitters.push(emitter);
      return emitter;
    };

    switch (this.type) {
      case 'sandstorm': {
        this.overlay = this.scene.add.rectangle(GAME_WIDTH / 2, GAME_HEIGHT / 2, GAME_WIDTH, GAME_HEIGHT, 0xd9823c, 0.05).setDepth(overlayDepth);
        add(
          this.scene.add.particles(GAME_WIDTH + 30, 0, 'spark_h', {
            x: 0,
            y: { min: 0, max: GAME_HEIGHT },
            speedX: { min: -440, max: -240 },
            speedY: { min: 20, max: 130 },
            lifespan: 1500,
            scaleX: { start: 1.2, end: 0.4 },
            scaleY: 0.6,
            alpha: { start: 0.34, end: 0 },
            tint: 0xf0a45a,
            frequency: 62,
            quantity: 1,
            maxAliveParticles: 130,
            blendMode: 'NORMAL',
          }),
        );
        this.gustEmitter = add(
          this.scene.add.particles(GAME_WIDTH + 40, 0, 'spark_h', {
            x: 0,
            y: { min: 0, max: GAME_HEIGHT },
            speedX: { min: -820, max: -560 },
            speedY: { min: 40, max: 180 },
            lifespan: 1000,
            scaleX: { start: 1.7, end: 0.7 },
            scaleY: { min: 0.5, max: 1.1 },
            alpha: { start: 0.5, end: 0 },
            tint: 0xffc478,
            frequency: 7,
            quantity: 1,
            emitting: false,
            maxAliveParticles: 120,
            blendMode: 'ADD',
          }),
        );
        this.cycleTimer = this.scene.time.delayedCall(this.intervalMs * 0.45, () => this.sandGust());
        this.scheduleDistantFlak();
        break;
      }
      case 'rain':
      case 'lightning': {
        this.overlay = this.scene.add.rectangle(GAME_WIDTH / 2, GAME_HEIGHT / 2, GAME_WIDTH, GAME_HEIGHT, 0x0a1e3c, 0.1).setDepth(overlayDepth);
        add(
          this.scene.add.particles(0, -20, 'spark', {
            x: { min: 0, max: GAME_WIDTH + 60 },
            y: 0,
            speedX: { min: -170, max: -60 },
            speedY: { min: 680, max: 980 },
            lifespan: 1350,
            scaleX: { start: 0.95, end: 0.55 },
            scaleY: { start: 0.62, end: 0.25 },
            alpha: { start: 0.5, end: 0 },
            tint: 0xaad4ff,
            frequency: 26,
            quantity: 2,
            maxAliveParticles: 240,
            blendMode: 'ADD',
          }),
        );
        if (this.type === 'lightning') {
          this.graphics = this.scene.add.graphics().setDepth(DEPTH.BG_WEATHER - 1);
          this.graphics.setBlendMode(Phaser.BlendModes.ADD);
          // Lightning-lit slanted rain streaks (ADD, flashed on every bolt)
          this.rainGlint = add(
            this.scene.add.particles(0, -20, 'fx_spark', {
              x: { min: -40, max: GAME_WIDTH + 100 },
              y: 0,
              speedX: { min: -210, max: -90 },
              speedY: { min: 760, max: 1080 },
              lifespan: 1200,
              scaleX: { start: 0.85, end: 0.35 },
              scaleY: 0.3,
              alpha: { start: 0.75, end: 0 },
              tint: [0xe8f6ff, 0xa8d8ff],
              rotate: { min: 108, max: 118 },
              emitting: false,
              maxAliveParticles: 90,
              blendMode: 'ADD',
            }),
          );
          this.cycleTimer = this.scene.time.delayedCall(this.intervalMs * 0.55, () => this.lightning());
        }
        break;
      }
      case 'blizzard': {
        this.overlay = this.scene.add.rectangle(GAME_WIDTH / 2, GAME_HEIGHT / 2, GAME_WIDTH, GAME_HEIGHT, 0xb8dcf0, 0.06).setDepth(overlayDepth);
        add(
          this.scene.add.particles(0, -10, 'spark', {
            x: { min: -80, max: GAME_WIDTH + 80 },
            y: 0,
            speedX: { min: -420, max: -160 },
            speedY: { min: 260, max: 540 },
            lifespan: 1750,
            scaleX: { start: 0.8, end: 0.3 },
            scaleY: { start: 0.55, end: 0.18 },
            alpha: { start: 0.62, end: 0 },
            tint: 0xe8f8ff,
            frequency: 13,
            quantity: 2,
            maxAliveParticles: 230,
            blendMode: 'ADD',
          }),
        );
        add(
          this.scene.add.particles(-20, 0, 'dot', {
            x: 0,
            y: { min: -20, max: GAME_HEIGHT },
            speedX: { min: -90, max: -30 },
            speedY: { min: 90, max: 190 },
            lifespan: 3200,
            scale: { start: 0.55, end: 0.12 },
            alpha: { start: 0.7, end: 0 },
            tint: 0xffffff,
            frequency: 56,
            quantity: 1,
            maxAliveParticles: 110,
            blendMode: 'NORMAL',
          }),
        );
        // Second far slanted snow layer: broader slow flakes at a different angle
        add(
          this.scene.add.particles(0, -20, 'spark_h', {
            x: { min: -60, max: GAME_WIDTH + 100 },
            y: 0,
            speedX: { min: -260, max: -120 },
            speedY: { min: 140, max: 280 },
            lifespan: 4200,
            scaleX: { start: 0.55, end: 0.2 },
            scaleY: { start: 0.5, end: 0.18 },
            alpha: { start: 0.28, end: 0 },
            tint: 0xd8f2ff,
            rotate: { min: 24, max: 34 },
            frequency: 42,
            quantity: 1,
            maxAliveParticles: 100,
            blendMode: 'NORMAL',
          }),
        );
        this.windDir = -1;
        this.windStrength = 30;
        this.windDirTimer(this.intervalMs * 0.5);
        break;
      }
      case 'embers': {
        this.overlay = this.scene.add.rectangle(GAME_WIDTH / 2, GAME_HEIGHT / 2, GAME_WIDTH, GAME_HEIGHT, 0xff7a2a, 0.045).setDepth(overlayDepth);
        add(
          this.scene.add.particles(0, GAME_HEIGHT + 16, 'dot', {
            x: { min: 0, max: GAME_WIDTH },
            y: 0,
            speedX: { min: -55, max: 55 },
            speedY: { min: -210, max: -70 },
            lifespan: 2900,
            scale: { start: 0.36, end: 0 },
            alpha: { start: 0.85, end: 0 },
            tint: [0xffe07a, 0xff9a3c, 0xff5a2a],
            frequency: 40,
            quantity: 1,
            maxAliveParticles: 130,
            blendMode: 'ADD',
          }),
        );
        add(
          this.scene.add.particles(0, 0, 'spark_h', {
            x: { min: 0, max: GAME_WIDTH },
            y: { min: 0, max: GAME_HEIGHT },
            speedX: { min: -20, max: 20 },
            speedY: { min: -60, max: -18 },
            lifespan: 2200,
            scaleX: { start: 0.45, end: 0.15 },
            scaleY: 0.4,
            alpha: { start: 0.3, end: 0 },
            tint: 0xff8a3c,
            rotate: { min: -30, max: 30 },
            frequency: 130,
            maxAliveParticles: 30,
            blendMode: 'ADD',
          }),
        );
        // Slow persistent ember plume rising from the lava floor
        add(
          this.scene.add.particles(0, GAME_HEIGHT + 20, 'fx_spark', {
            x: { min: 0, max: GAME_WIDTH },
            y: 0,
            speedX: { min: -24, max: 24 },
            speedY: { min: -130, max: -55 },
            lifespan: { min: 2600, max: 4200 },
            scaleX: { start: 0.5, end: 0.12 },
            scaleY: { start: 0.28, end: 0.08 },
            rotate: { min: 85, max: 95 },
            alpha: { start: 0.7, end: 0 },
            tint: [0xffd76a, 0xff8a3c, 0xff4a1f],
            frequency: 95,
            quantity: 1,
            maxAliveParticles: 70,
            blendMode: 'ADD',
          }),
        );
        break;
      }
      case 'stars': {
        add(
          this.scene.add.particles(0, -10, 'dot', {
            x: { min: 0, max: GAME_WIDTH },
            y: 0,
            speedX: { min: -14, max: 14 },
            speedY: { min: 70, max: 150 },
            lifespan: 9500,
            scale: { start: 0.46, end: 0.12 },
            alpha: { start: 0.8, end: 0.25 },
            tint: [0xffffff, 0xaad8ff, 0xc9b8ff],
            frequency: 80,
            quantity: 1,
            maxAliveParticles: 100,
            blendMode: 'ADD',
          }),
        );
        this.cycleTimer = this.scene.time.delayedCall(this.intervalMs, () => this.shootingStar());
        break;
      }
      case 'mist': {
        add(
          this.scene.add.particles(0, 0, 'cloud', {
            x: { min: -120, max: GAME_WIDTH + 120 },
            y: { min: 0, max: GAME_HEIGHT },
            speedX: { min: -20, max: 24 },
            speedY: { min: 5, max: 18 },
            lifespan: 8200,
            scale: { start: 0.9, end: 1.5 },
            alpha: { start: 0.17, end: 0 },
            tint: [0xc4ffe8, 0xe6fff4, 0xa8e8d8],
            frequency: 300,
            quantity: 1,
            maxAliveParticles: 28,
            blendMode: 'NORMAL',
          }),
        );
        break;
      }
      case 'clouds': {
        add(
          this.scene.add.particles(0, 0, 'cloud', {
            x: { min: -120, max: GAME_WIDTH + 120 },
            y: { min: 0, max: GAME_HEIGHT },
            speedX: { min: -34, max: 34 },
            speedY: { min: 10, max: 30 },
            lifespan: 7200,
            scale: { start: 0.7, end: 1.45 },
            alpha: { start: 0.3, end: 0 },
            tint: [0xffffff, 0xfff0c8, 0xe6f6ff],
            frequency: 165,
            quantity: 1,
            maxAliveParticles: 32,
            blendMode: 'NORMAL',
          }),
        );
        add(
          this.scene.add.particles(0, 0, 'star4', {
            x: { min: 0, max: GAME_WIDTH },
            y: { min: 0, max: GAME_HEIGHT },
            speedX: { min: -20, max: 20 },
            speedY: { min: 18, max: 65 },
            lifespan: 2600,
            scale: { start: 0.35, end: 0 },
            alpha: { start: 0.9, end: 0 },
            tint: [0xffe9a8, 0xffd76a, 0xffffff],
            frequency: 95,
            quantity: 1,
            maxAliveParticles: 46,
            blendMode: 'ADD',
          }),
        );
        break;
      }
      case 'searchlights': {
        this.overlay = this.scene.add.rectangle(GAME_WIDTH / 2, GAME_HEIGHT / 2, GAME_WIDTH, GAME_HEIGHT, 0xff5a3c, 0.03).setDepth(overlayDepth);
        this.graphics = this.scene.add.graphics().setDepth(DEPTH.BG_WEATHER - 2);
        this.graphics.setBlendMode(Phaser.BlendModes.ADD);
        this.scheduleDistantFlak();
        break;
      }
      case 'none':
      default:
        break;
    }
    // Record emitter cadences so act depth can intensify / relax particles without leaking emitters.
    this.emitterBase = this.emitters
      .filter((e) => e !== this.gustEmitter && typeof e.frequency === 'number' && e.frequency > 0)
      .map((e) => ({ emitter: e, freq: e.frequency }));
    this.overlayBaseAlpha = this.overlay ? this.overlay.alpha : 0;
    this.ensureAlertOverlay();
  }

  private ensureAlertOverlay(): void {
    if (!this.alertOverlay || !this.alertOverlay.scene) {
      this.alertOverlay = this.scene.add
        .rectangle(GAME_WIDTH / 2, GAME_HEIGHT / 2, GAME_WIDTH, GAME_HEIGHT, 0xff2a2a, 0)
        .setDepth(DEPTH.BG_WEATHER + 2)
        .setBlendMode(Phaser.BlendModes.ADD);
    }
    this.alertOverlay.setAlpha(0);
  }

  /**
   * Act-driven weather intensity: later acts / overtime thicken particles and add a
   * pulsing warning red wash (zero new textures).
   */
  setDepthStage(actNumber: number, overtimeLevel: number, elitePhase: boolean): void {
    const scale = 1 + 0.07 * Math.max(0, actNumber - 1) + 0.18 * Math.max(0, overtimeLevel) + (elitePhase ? 0.45 : 0);
    this.depthScale = clamp(scale, 0.85, 2.3);
    this.alertBaseAlpha = clamp(0.012 * Math.max(0, actNumber - 1) + 0.035 * Math.max(0, overtimeLevel) + (elitePhase ? 0.04 : 0), 0, 0.16);
    this.applyIntensity();
  }

  /** Elite-phase weather rage: temporary particle burst + immediate weather event. */
  triggerRage(durationMs = 26000): void {
    this.rageUntil = this.scene.time.now + durationMs;
    this.applyIntensity();
    if (this.type === 'sandstorm') {
      if (!this.gustEmitter?.emitting) this.sandGust();
    } else if (this.type === 'lightning') {
      this.lightning();
    } else if (this.type === 'blizzard') {
      this.windStrength = 90 * this.windDir;
      this.gustUntil = this.scene.time.now + 3200;
    } else if (this.type === 'embers' && this.overlay) {
      this.overlay.setFillStyle(0xff5a1a, 0.11);
    } else if (this.type === 'searchlights') {
      this.scene.cameras.main.flash(90, 90, 12, 16);
    }
  }

  private applyIntensity(): void {
    const now = this.scene.time.now;
    const raging = now < this.rageUntil;
    const scale = this.depthScale * (raging ? 1.45 : 1);
    for (const item of this.emitterBase) {
      if (!item.emitter.scene) continue;
      item.emitter.frequency = Math.max(4, item.freq / scale);
    }
    if (this.overlay) {
      const base = this.type === 'embers' || this.type === 'searchlights' ? 0.045 : 0.05;
      this.overlay.setAlpha(clamp(Math.max(this.overlayBaseAlpha, base) * (0.85 + 0.35 * (scale - 1)), 0, 0.2));
    }
    if (this.alertOverlay) {
      this.alertOverlay.setAlpha(this.alertBaseAlpha * (raging ? 1.6 : 1));
    }
  }

  private clearTimers(): void {
    this.cycleTimer?.remove(false);
    this.cycleTimer = null;
    this.extraTimer?.remove(false);
    this.extraTimer = null;
    this.sandGustTimer?.remove(false);
    this.sandGustTimer = null;
    this.lightningSfxTimer?.remove(false);
    this.lightningSfxTimer = null;
    this.flakTimer?.remove(false);
    this.flakTimer = null;
  }

  clear(): void {
    this.token += 1;
    this.clearTimers();
    for (const e of this.emitters) {
      if (e.scene) e.destroy();
    }
    this.emitters = [];
    this.emitterBase = [];
    this.gustEmitter = null;
    this.rageUntil = 0;
    this.depthScale = 1;
    if (this.alertOverlay) this.alertOverlay.setAlpha(0);
    if (this.overlay) {
      this.overlay.destroy();
      this.overlay = null;
    }
    if (this.graphics) {
      this.graphics.destroy();
      this.graphics = null;
    }
    this.revealUntil = 0;
    this.gustUntil = 0;
    this.rainGlint = null;
    this.flakSmoke?.killAll();
    for (const f of this.flakFlashes) {
      this.scene.tweens.killTweensOf(f);
      f.setActive(false).setVisible(false);
    }
  }

  private sandGust(): void {
    if (this.type !== 'sandstorm' || !this.gustEmitter) return;
    this.gustEmitter.start();
    this.gustUntil = this.scene.time.now + 2800;
    this.windStrength = 95 * this.windDir;
    this.scene.events.emit(EVENTS.TOAST, {
      text: this.windDir < 0 ? t('game.windSandL') : t('game.windSandR'),
      color: '#ffc478',
    });
    this.sandGustTimer?.remove(false);
    this.sandGustTimer = this.scene.time.delayedCall(2800, () => {
      this.gustEmitter?.stop();
      this.windStrength = 0;
    });
    this.windDir = -this.windDir;
    this.cycleTimer = this.scene.time.delayedCall(this.intervalMs + Phaser.Math.Between(-400, 600), () => this.sandGust());
  }

  private windDirTimer(delay: number): void {
    if (this.type !== 'blizzard') return;
    this.cycleTimer?.remove(false);
    this.cycleTimer = this.scene.time.delayedCall(delay, () => {
      if (this.type !== 'blizzard') return;
      this.windDir = -this.windDir;
      this.windStrength = 78 * this.windDir;
      this.gustUntil = this.scene.time.now + 3000;
      this.scene.events.emit(EVENTS.TOAST, {
        text: this.windDir < 0 ? t('game.windSnowL') : t('game.windSnowR'),
        color: '#c4f0ff',
      });
      this.windDirTimer(this.intervalMs);
    });
  }

  /** Distant anti-air battery flashes + rising smoke columns for desert / military base. */
  private scheduleDistantFlak(): void {
    this.flakTimer?.remove(false);
    this.flakTimer = this.scene.time.delayedCall(Phaser.Math.Between(1800, 4200), () => {
      if (this.type !== 'sandstorm' && this.type !== 'searchlights') return;
      this.distantFlak();
      this.scheduleDistantFlak();
    });
  }

  private distantFlak(): void {
    const x = Phaser.Math.Between(0, 1) ? Phaser.Math.Between(24, 110) : Phaser.Math.Between(GAME_WIDTH - 110, GAME_WIDTH - 24);
    const y = Phaser.Math.Between(180, 680);
    let flash = this.flakFlashes.find((f) => !f.active);
    if (!flash) {
      flash = this.scene.add.image(x, y, 'fx_muzzle')
        .setDepth(DEPTH.BG_WEATHER - 2)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setActive(false)
        .setVisible(false);
      this.flakFlashes.push(flash);
    }
    flash.setPosition(x, y).setScale(0.42).setAlpha(0.9).setTint(0xffd8a0)
      .setAngle(Phaser.Math.Between(-25, 25))
      .setActive(true).setVisible(true);
    this.scene.tweens.add({
      targets: flash,
      scale: 0.78,
      alpha: 0,
      duration: 95,
      ease: 'Quad.easeOut',
      onComplete: () => flash?.setActive(false).setVisible(false),
    });
    this.flakSmoke?.explode(4, x, y + 4);
  }

  private lightning(): void {
    if (this.type !== 'lightning') return;
    this.revealUntil = this.scene.time.now + 170;
    this.scene.cameras.main.flash(95, 150, 190, 255);
    this.rainGlint?.explode(26, GAME_WIDTH / 2, 220);
    // Draw a jagged bolt for a split second
    const g = this.graphics;
    if (g) {
    const x0 = Phaser.Math.Between(50, GAME_WIDTH - 50);
    // Dynamic lighting: the stage feature light flares cold-white at the bolt.
    this.scene.events.emit('kb:fx-lightning', x0);
    let x = x0;
    let y = 0;
      g.clear();
      g.lineStyle(7, 0x6fb8ff, 0.35);
      g.beginPath();
      g.moveTo(x, y);
      const pts: [number, number][] = [];
      for (let i = 0; i < 7; i++) {
        x = clamp(x + Phaser.Math.Between(-34, 34), 10, GAME_WIDTH - 10);
        y += Phaser.Math.Between(60, 120);
        pts.push([x, y]);
        g.lineTo(x, y);
      }
      g.strokePath();
      g.lineStyle(2.4, 0xf2fbff, 0.95);
      g.beginPath();
      g.moveTo(x0, 0);
      for (const [px, py] of pts) g.lineTo(px, py);
      g.strokePath();
      const token = this.token;
      this.scene.time.delayedCall(120, () => {
        if (token === this.token && this.graphics) this.graphics.clear();
      });
    }
    audio.playSfx('thunder');
    this.cycleTimer = this.scene.time.delayedCall(this.intervalMs + Phaser.Math.Between(-500, 700), () => this.lightning());
  }

  private shootingStar(): void {
    if (this.type !== 'stars') return;
    const x = Phaser.Math.Between(40, GAME_WIDTH - 180);
    const y = Phaser.Math.Between(60, 420);
    const dx = 210;
    const dy = 128;
    const angle = Math.atan2(dy, dx);
    // Tapered high-speed star trail + tiny bright head (very sparse)
    const trail = this.scene.add.image(x, y, 'spark_h');
    trail.setDepth(DEPTH.BG_WEATHER + 1).setRotation(angle).setScale(2.4, 0.3).setTint(0xbcdcff).setBlendMode(Phaser.BlendModes.ADD);
    const head = this.scene.add.image(x, y, 'star4');
    head.setDepth(DEPTH.BG_WEATHER + 1).setScale(0.55).setTint(0xe8f6ff).setBlendMode(Phaser.BlendModes.ADD);
    this.scene.tweens.add({
      targets: [trail, head],
      x: x + dx,
      y: y + dy,
      alpha: 0,
      duration: 430,
      ease: 'Quad.easeIn',
      onComplete: () => {
        trail.destroy();
        head.destroy();
      },
    });
    this.scene.tweens.add({ targets: trail, scaleX: 0.6, duration: 430, ease: 'Quad.easeOut' });
    this.cycleTimer = this.scene.time.delayedCall(this.intervalMs + Phaser.Math.Between(600, 2200), () => this.shootingStar());
  }

  /** Horizontal wind force in px/s applied to the player. */
  currentWind(): number {
    if (this.type === 'sandstorm') return this.windStrength;
    if (this.type === 'blizzard') {
      if (this.scene.time.now < this.gustUntil) return this.windStrength;
      return Math.sign(this.windStrength) * 26;
    }
    return 0;
  }

  /** Lightning reveals stealth enemies for a very short window. */
  isLightningReveal(): boolean {
    return this.scene.time.now < this.revealUntil;
  }

  update(_time: number, delta: number): void {
    const dt = delta / 1000;
    // Rage window expiry restores the sustained act intensity.
    if (this.rageUntil > 0 && this.scene.time.now >= this.rageUntil) {
      this.rageUntil = 0;
      this.applyIntensity();
    }
    if (this.alertOverlay && this.alertBaseAlpha > 0) {
      const pulse = 0.72 + 0.28 * Math.sin(this.scene.time.now * 0.004);
      const raging = this.scene.time.now < this.rageUntil;
      this.alertOverlay.setAlpha(this.alertBaseAlpha * (raging ? 1.6 : 1) * pulse);
    }
    if (this.type === 'searchlights' && this.graphics) {
      const t = this.scene.time.now * 0.001;
      const g = this.graphics;
      g.clear();
      const lights: [number, number, number, number, number][] = [
        [90, 150, 0.6, 1.1, 0.075],
        [450, 150, 2.3, 1.0, 0.07],
        [120, 650, -0.6, 1.2, 0.06],
        [430, 700, 2.8, 1.05, 0.06],
      ];
      for (const [x, y, base, amp, alpha] of lights) {
        const a = base + Math.sin(t * 0.55 + x) * amp + Math.sin(t * 1.1 + y) * 0.12;
        const len = 520;
        const w = 0.085;
        g.fillStyle(0xff6a4a, alpha);
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + Math.cos(a - w) * len, y + Math.sin(a - w) * len);
        g.lineTo(x + Math.cos(a + w) * len, y + Math.sin(a + w) * len);
        g.closePath();
        g.fillPath();
        g.fillStyle(0xffc8b0, alpha * 0.55);
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + Math.cos(a - w * 0.35) * len, y + Math.sin(a - w * 0.35) * len);
        g.lineTo(x + Math.cos(a + w * 0.35) * len, y + Math.sin(a + w * 0.35) * len);
        g.closePath();
        g.fillPath();
        g.fillStyle(0xffd8c8, alpha * 1.5);
        g.fillCircle(x, y, 5);
      }
      if (this.overlay) this.overlay.alpha = 0.03 + Math.sin(this.scene.time.now * 0.002) * 0.008;
    } else if (this.type === 'embers') {
      // Slight periodic camera-free heat pulse on the overlay
      if (this.overlay) this.overlay.alpha = 0.04 + Math.sin(this.scene.time.now * 0.002) * 0.012;
    }
    void dt;
  }

  destroy(): void {
    this.clear();
    if (this.flakSmoke?.scene) this.flakSmoke.destroy();
    this.flakSmoke = null;
    for (const f of this.flakFlashes) if (f.scene) f.destroy();
    this.flakFlashes = [];
    if (this.alertOverlay?.scene) this.alertOverlay.destroy();
    this.alertOverlay = null;
  }
}
