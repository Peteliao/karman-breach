import Phaser from 'phaser';
import { DEPTH, GAME_HEIGHT, GAME_WIDTH, clamp } from '../constants';
import { ENEMY_STATS, type EnemyKind, type EnemySpawnOptions, type EnemyStats } from '../config/enemies';
import { disablePooledBody, enablePooledBody } from '../core/PhysicsLifecycle';
import type { GameScene } from '../scenes/GameScene';

let enemyFxSeq = 0;

export class Enemy extends Phaser.Physics.Arcade.Sprite {
  declare scene: GameScene;

  kind: EnemyKind = 'scout';
  stats!: EnemyStats;
  hp = 1;
  maxHp = 1;
  scoreValue = 100;
  radius = 15;
  isAir = true;
  elite = false;
  dying = false;
  lastFlashTime = 0;

  opts: EnemySpawnOptions = {};
  private fxKey = ++enemyFxSeq;
  age = 0;
  baseX = 0;
  baseY = 0;
  seed = 0;

  private moveState: 'enter' | 'hover' | 'leave' | 'telegraph' | 'active' | 'appear' = 'enter';
  private stateTimer = 0;
  private fireTimer = 0;
  private spawnTimer = 0;
  private cycleTimer = 0;
  private pulseTimer = 0;
  private lifespan = 0;
  private warned = false;
  private submerged = false;
  private awake = false;
  private revealedUntil = 0;
  private droneCount = 0;
  private runwaySpeed = 0;
  private speedY = 150;

  constructor(scene: GameScene, x: number, y: number, texture = 'e_scout') {
    super(scene, x, y, texture);
    this.scene = scene;
  }

  configure(kind: EnemyKind, x: number, y: number, opts: EnemySpawnOptions, hpScale: number, scoreScale: number): void {
    const stats = ENEMY_STATS[kind];
    this.kind = kind;
    this.stats = stats;
    this.opts = opts;
    this.hp = stats.hp * (opts.hpScale ?? hpScale);
    this.maxHp = this.hp;
    this.scoreValue = Math.round(stats.score * (opts.scoreScale ?? scoreScale));
    this.radius = stats.radius;
    this.isAir = stats.air;
    this.elite = false;
    this.dying = false;
    this.lastFlashTime = 0;
    this.age = 0;
    this.baseX = x;
    this.baseY = y;
    this.seed = opts.seed ?? Math.random() * 100;
    this.moveState = 'enter';
    this.stateTimer = 0;
    this.fireTimer = 0;
    this.spawnTimer = 0;
    this.cycleTimer = 0;
    this.pulseTimer = 0;
    this.warned = false;
    this.submerged = false;
    this.awake = false;
    this.revealedUntil = 0;
    this.droneCount = 0;
    this.runwaySpeed = 70;
    this.speedY = opts.speedY ?? 150;

    const baseTint = this.scene.stageCfg?.theme.enemyTint ?? 0xffffff;
    this.setData('baseTint', baseTint);
    this.clearTint();
    this.setTintMode(Phaser.TintModes.MULTIPLY);
    if (baseTint !== 0xffffff) this.setTint(baseTint);
    this.setTexture(stats.texture);
    this.setOrigin(0.5, 0.5);
    this.setScale(1);
    this.setRotation(0);
    this.setAlpha(1);
    enablePooledBody(this, x, y);
    this.setDepth(stats.depth ?? (stats.air ? DEPTH.ENEMY_AIR : DEPTH.ENEMY_GROUND));
    const body = this.body as Phaser.Physics.Arcade.Body;
    body.setAllowGravity(false);
    body.setCircle(this.radius, this.width / 2 - this.radius, this.height / 2 - this.radius);
    this.setVelocity(0, 0);

    // initial timers & states
    switch (kind) {
      case 'scout':
        this.fireTimer = 1.1 + (this.seed % 1);
        this.speedY = opts.speedY ?? 150;
        break;
      case 'interceptor':
        this.fireTimer = 1.0 + (this.seed % 1) * 0.6;
        this.speedY = opts.speedY ?? 190;
        break;
      case 'bomber':
        this.fireTimer = 1.4 + (this.seed % 1) * 0.5;
        this.speedY = opts.speedY ?? 82;
        break;
      case 'gunship':
        this.fireTimer = 1.0;
        this.baseY = opts.targetY ?? 190;
        this.baseX = clamp(x, 80, GAME_WIDTH - 80);
        break;
      case 'drone':
        this.speedY = opts.speedY ?? 225;
        break;
      case 'transport':
        this.spawnTimer = 0.65;
        break;
      case 'stealth':
        this.fireTimer = 1.3;
        this.speedY = opts.speedY ?? 120;
        break;
      case 'tank':
        this.fireTimer = 1.2 + (this.seed % 1) * 0.6;
        break;
      case 'turret':
        this.fireTimer = 1.1 + (this.seed % 1) * 0.7;
        break;
      case 'oilTank':
        break;
      case 'commTower':
        this.lifespan = 6.0;
        this.setAlpha(0.9);
        this.pulseTimer = 0.1;
        break;
      case 'energyTower':
        this.fireTimer = 1.6;
        break;
      case 'runwayPlane':
        this.x = opts.runwayX ?? x;
        this.baseX = this.x;
        this.y = opts.y ?? y;
        this.fireTimer = 0.25;
        this.runwaySpeed = 70;
        this.setRotation(0);
        break;
      case 'trainCar':
        this.fireTimer = 1.2 + (this.seed % 1) * 0.6;
        break;
      case 'submarine': {
        this.cycleTimer = 2.4;
        this.fireTimer = 0.9;
        this.moveState = 'appear';
        this.stateTimer = 0.5;
        if (opts.fromIce) {
          this.setScale(0.6);
          this.setAlpha(0);
          this.submerged = false;
          this.cycleTimer = 3.0;
        } else {
          this.setAlpha(1);
        }
        break;
      }
      case 'destroyer':
        this.fireTimer = 1.5;
        break;
      case 'meteor':
        this.speedY = opts.speedY ?? 125;
        this.setRotation((this.seed % 1) * 6);
        break;
      case 'hiddenTurret':
        this.awake = false;
        this.setTexture('e_hiddenTurret');
        this.setAlpha(0.96);
        this.fireTimer = 0.6;
        break;
      case 'valve':
        break;
      case 'seeker':
        this.moveState = 'telegraph';
        this.stateTimer = 0.85;
        this.setAlpha(0.4);
        break;
      case 'gravityNode':
        this.baseY = opts.targetY ?? 215;
        this.fireTimer = 1.6;
        this.moveState = 'enter';
        this.setDepth(stats.depth ?? DEPTH.ENEMY_AIR);
        break;
      default:
        break;
    }
  }

  isInvulnerable(): boolean {
    return this.kind === 'submarine' && this.submerged;
  }

  isAwake(): boolean {
    return this.awake;
  }

  /** Fire cadence modulated by the AI Director's live fireRateMult; Boss fights slow adds. */
  private fireDelay(seconds: number): number {
    const bossSlow = this.scene.isBossEncounterActive() ? 1.9 : 1;
    return (seconds * bossSlow) / Math.max(0.5, this.scene.aiDirector.modifiers.fireRateMult);
  }

  /** Warm-white hit flash with a >=110ms cooldown to avoid constant white-out. */
  private flashHit(): void {
    const now = this.scene.time.now;
    if (now - this.lastFlashTime < 110) return;
    this.lastFlashTime = now;
    this.scene.fx.hitFlash(this);
  }

  takeDamage(amount: number, hitX?: number, hitY?: number): number {
    if (!this.active || this.dying) return 0;
    if (this.isInvulnerable()) {
      this.scene.fx.hitSpark(hitX ?? this.x, hitY ?? this.y, 0x9fe8ff, 2);
      return 0;
    }
    if (this.kind === 'hiddenTurret' && !this.awake) this.wakeUp();
    this.hp -= amount;
    this.flashHit();
    if (this.kind === 'stealth') this.revealedUntil = this.scene.time.now + 260;
    if (this.hp <= 0) {
      this.hp = 0;
      this.dying = true;
      this.scene.onEnemyKilled(this, hitX, hitY);
    }
    return amount;
  }

  private wakeUp(): void {
    if (this.awake || this.dying) return;
    this.awake = true;
    this.setTexture('e_hiddenTurret_awake');
    this.fireTimer = 0.5;
    this.scene.fx.hitSpark(this.x, this.y, 0xff5a3c, 6);
    this.scene.fx.pulseRing(this.x, this.y, 0xff5a3c, 0.2, 0.75, 340);
  }

  private toggleSubmarine(): void {
    this.submerged = !this.submerged;
    const baseTint = (this.getData('baseTint') as number | undefined) ?? 0xffffff;
    if (this.submerged) {
      this.setAlpha(0.3);
      this.setTint(0x4f86c8);
      this.cycleTimer = 2.0;
      this.scene.fx.pulseRing(this.x, this.y, 0x8fd8ff, 0.15, 0.6, 360, 0.5);
    } else {
      this.clearTint();
      if (baseTint !== 0xffffff) this.setTint(baseTint);
      this.setAlpha(1);
      this.cycleTimer = 2.3;
      this.fireTimer = Math.min(this.fireTimer, 0.55);
      this.scene.fx.iceShatter(this.x, this.y);
    }
  }

  deactivate(): void {
    this.dying = false;
    disablePooledBody(this);
    this.clearTint();
    this.setTintMode(Phaser.TintModes.MULTIPLY);
    this.setData('baseTint', undefined);
    this.lastFlashTime = 0;
    this.setAlpha(1);
    this.setScale(1);
    this.setRotation(0);
  }

  /** Called every frame from GameScene for active enemies. */
  tick(time: number, delta: number): void {
    if (!this.active || this.dying) return;
    const dt = Math.min(0.05, delta / 1000);
    this.age += dt;
    const scene = this.scene;
    const player = scene.player;
    const scroll = scene.currentScrollSpeed();
    const opts = this.opts;

    switch (this.kind) {
      case 'scout': {
        this.y += this.speedY * dt;
        this.x = this.baseX + Math.sin(this.age * 2.8 + this.seed) * 50;
        this.fireTimer -= dt;
        if (this.fireTimer <= 0 && this.y > 20 && this.y < GAME_HEIGHT - 120) {
          this.fireTimer = this.fireDelay(1.9 + (this.seed % 1) * 0.5);
          scene.enemyAimedFan(this.x, this.y + 14, 1, 0, 230);
        }
        break;
      }
      case 'interceptor': {
        this.y += this.speedY * dt;
        this.x = this.baseX + Math.sin(this.age * 2.2 + this.seed) * 110;
        this.fireTimer -= dt;
        if (this.fireTimer <= 0 && this.y > 20 && this.y < GAME_HEIGHT - 140) {
          this.fireTimer = this.fireDelay(1.7);
          scene.enemyAimedFan(this.x, this.y + 16, 2, 14, 250);
        }
        break;
      }
      case 'bomber': {
        this.y += this.speedY * dt;
        this.x = this.baseX + Math.sin(this.age * 1.4 + this.seed) * 34;
        this.fireTimer -= dt;
        if (this.fireTimer <= 0 && this.y > 30 && this.y < GAME_HEIGHT - 160) {
          this.fireTimer = this.fireDelay(2.25);
          scene.enemyAimedFan(this.x, this.y + 22, 5, 58, 185);
        }
        break;
      }
      case 'gunship': {
        if (this.moveState === 'enter') {
          this.y += 130 * dt;
          if (this.y >= this.baseY) {
            this.y = this.baseY;
            this.moveState = 'hover';
            this.stateTimer = 0;
            this.fireTimer = this.fireDelay(0.9);
          }
        } else if (this.moveState === 'hover') {
          this.stateTimer += dt;
          const amp = opts.amplitude ?? 82;
          const freqMs = opts.frequency ?? 1.1;
          this.x = clamp(this.baseX + Math.sin(this.stateTimer * freqMs + this.seed) * amp, 70, GAME_WIDTH - 70);
          this.y = this.baseY + Math.sin(this.stateTimer * 2.2) * 8;
          this.fireTimer -= dt;
          if (this.fireTimer <= 0) {
            this.cycleTimer += 1;
            this.fireTimer = this.fireDelay(1.9);
            if (this.cycleTimer % 2 === 1) {
              scene.enemyAimedFan(this.x, this.y + 24, 5, 46, 225);
            } else {
              scene.enemyRing(this.x, this.y + 10, 10, 195, this.cycleTimer * 18);
            }
          }
          if (this.stateTimer > (opts.hoverTime ?? 17)) this.moveState = 'leave';
        } else {
          this.y -= 140 * dt;
          if (this.y < -90) {
            this.deactivate();
            return;
          }
        }
        break;
      }
      case 'drone': {
        this.y += this.speedY * dt;
        const dx = player.x - this.x;
        this.x += clamp(dx * 0.9, -90, 90) * dt + (opts.driftX ?? 0) * dt;
        break;
      }
      case 'transport': {
        const dir = opts.direction ?? 1;
        const sp = opts.speedX ?? 90;
        this.x += dir * sp * dt;
        this.y = this.baseY + Math.sin(this.age * 2 + this.seed) * 10;
        this.spawnTimer -= dt;
        if (this.spawnTimer <= 0 && this.droneCount < 3 && this.x > 20 && this.x < GAME_WIDTH - 20) {
          this.droneCount += 1;
          this.spawnTimer = 1.15;
          scene.spawnEnemy('drone', this.x, this.y + 22, {
            speedY: 170,
            driftX: Phaser.Math.Between(-45, 45),
          });
        }
        if (this.x < -110 || this.x > GAME_WIDTH + 110) {
          this.scene.onEnemyExpired(this, true);
          return;
        }
        break;
      }
      case 'stealth': {
        this.y += this.speedY * dt;
        this.x = this.baseX + Math.sin(this.age * 1.6 + this.seed) * 80;
        const revealed = scene.weather.isLightningReveal() || time < this.revealedUntil;
        this.setAlpha(revealed ? 1 : 0.15 + 0.05 * Math.sin(this.age * 9 + this.seed));
        this.fireTimer -= dt;
        if (this.fireTimer <= 0 && this.y > 20 && this.y < GAME_HEIGHT - 140) {
          this.fireTimer = this.fireDelay(2.15);
          scene.enemyAimedFan(this.x, this.y + 16, 3, 18, 248);
        }
        break;
      }
      case 'tank': {
        this.y += scroll * 1.12 * dt;
        this.x = this.baseX + Math.sin(this.age * 1.2 + this.seed) * 14;
        this.fireTimer -= dt;
        if (this.fireTimer <= 0 && this.y > 20 && this.y < GAME_HEIGHT - 120) {
          this.fireTimer = this.fireDelay(2.05 + (this.seed % 1) * 0.4);
          scene.enemyAimedFan(this.x, this.y + 16, 3, 26, 205);
        }
        break;
      }
      case 'turret': {
        this.y += scroll * 0.95 * dt;
        this.fireTimer -= dt;
        if (this.fireTimer <= 0 && this.y > 20 && this.y < GAME_HEIGHT - 120) {
          this.fireTimer = this.fireDelay(2.15 + (this.seed % 1) * 0.4);
          scene.enemyAimedFan(this.x, this.y + 16, 3, 36, 210);
        }
        break;
      }
      case 'oilTank': {
        this.y += scroll * 1.0 * dt;
        this.x = this.baseX + Math.sin(this.age * 1.5 + this.seed) * 5;
        break;
      }
      case 'commTower': {
        this.y += scroll * 0.72 * dt;
        this.lifespan -= dt;
        this.setAlpha(0.8 + 0.2 * Math.sin(this.age * 10));
        this.pulseTimer -= dt;
        if (this.pulseTimer <= 0) {
          this.pulseTimer = 0.42;
          scene.fx.pulseRing(this.x, this.y, 0x4fc8ff, 0.18, 0.7, 420, 0.55);
        }
        if (this.lifespan <= 0) {
          this.scene.onEnemyExpired(this);
          return;
        }
        break;
      }
      case 'energyTower': {
        this.y += scroll * 0.62 * dt;
        this.fireTimer -= dt;
        if (this.fireTimer <= 0.8 && !this.warned && this.y > 10 && this.y < GAME_HEIGHT - 260) {
          this.warned = true;
          scene.spawnEnemyBeam(this.x, this.y + 26, this.x, GAME_HEIGHT, 800, 260, 18);
          scene.audio.playSfx('enemyShoot');
        }
        if (this.fireTimer <= 0) {
          this.fireTimer = this.fireDelay(2.7);
          this.warned = false;
          scene.fx.hitSpark(this.x, this.y + 32, 0xff9a3c, 6);
        }
        break;
      }
      case 'runwayPlane': {
        this.runwaySpeed += 95 * dt;
        this.y -= this.runwaySpeed * dt;
        this.rotation = Math.sin(this.age * 2.5) * 0.04;
        this.fireTimer -= dt;
        if (this.fireTimer <= 0 && this.y < 590 && this.y > 80) {
          this.fireTimer = 99;
          scene.enemyAimedFan(this.x, this.y - 22, 2, 10, 240);
        }
        if (this.y < -80) {
          this.deactivate();
          return;
        }
        break;
      }
      case 'trainCar': {
        this.x -= Math.abs(opts.speedX ?? 150) * dt;
        this.y += scroll * 0.45 * dt;
        this.fireTimer -= dt;
        if (this.fireTimer <= 0 && this.x > 20 && this.x < GAME_WIDTH - 20 && this.y > 20 && this.y < GAME_HEIGHT - 140) {
          this.fireTimer = this.fireDelay(1.9);
          scene.enemyAimedFan(this.x, this.y + 18, 3, 30, 212);
        }
        if (this.x < -90) {
          this.deactivate();
          return;
        }
        break;
      }
      case 'submarine': {
        if (this.moveState === 'appear') {
          this.stateTimer -= dt;
          this.setAlpha(clamp(1 - this.stateTimer / 0.5, 0, 1));
          this.setScale(clamp(0.6 + (this.age / 0.5) * 0.4, 0.6, 1));
          if (this.stateTimer <= 0) {
            this.setAlpha(1);
            this.setScale(1);
            this.moveState = 'active';
          }
          this.y += scroll * 0.55 * dt;
          break;
        }
        this.y += scroll * 0.55 * dt;
        this.x = this.baseX + Math.sin(this.age * 0.9 + this.seed) * 30;
        this.cycleTimer -= dt;
        if (this.cycleTimer <= 0) this.toggleSubmarine();
        if (!this.submerged) {
          this.fireTimer -= dt;
          if (this.fireTimer <= 0 && this.y > 30 && this.y < GAME_HEIGHT - 150) {
            this.fireTimer = this.fireDelay(1.2);
            scene.enemyAimedFan(this.x, this.y, 3, 20, 225);
          }
        }
        break;
      }
      case 'destroyer': {
        this.y += scroll * 0.85 * dt;
        this.x = this.baseX + Math.sin(this.age * 0.6 + this.seed) * 24;
        this.fireTimer -= dt;
        if (this.fireTimer <= 0 && this.y > 80 && this.y < GAME_HEIGHT - 180) {
          this.fireTimer = this.fireDelay(2.05);
          scene.enemyAimedFan(this.x, this.y + 42, 3, 22, 220, true);
          scene.enemyAimedFan(this.x, this.y + 30, 5, 44, 178);
        }
        break;
      }
      case 'meteor': {
        this.y += this.speedY * dt;
        this.x += (opts.driftX ?? 0) * dt + Math.sin(this.age * 1.1 + this.seed) * 9 * dt;
        this.rotation += 0.7 * dt;
        break;
      }
      case 'hiddenTurret': {
        this.y += scroll * 0.95 * dt;
        if (!this.awake) {
          if (this.y > 80 && this.y < GAME_HEIGHT - 110 && player.y - this.y < 390) this.wakeUp();
        } else {
          this.fireTimer -= dt;
          if (this.fireTimer <= 0 && this.y > 20 && this.y < GAME_HEIGHT - 120) {
            this.fireTimer = this.fireDelay(1.8);
            scene.enemyAimedFan(this.x, this.y + 10, 3, 28, 235);
          }
        }
        break;
      }
      case 'valve': {
        this.y += scroll * 0.85 * dt;
        break;
      }
      case 'seeker': {
        if (this.moveState === 'telegraph') {
          this.stateTimer -= dt;
          this.setAlpha(0.28 + 0.38 * Math.abs(Math.sin(this.age * 16 + this.seed)));
          if (this.stateTimer <= 0) {
            this.x = clamp(player.x + Phaser.Math.Between(-125, 125), 70, GAME_WIDTH - 70);
            this.y = Phaser.Math.Between(140, 245);
            this.baseX = this.x;
            this.baseY = this.y;
            this.moveState = 'active';
            this.stateTimer = 2.5;
            this.fireTimer = this.fireDelay(0.4);
            this.setAlpha(1);
            scene.fx.pulseRing(this.x, this.y, 0xc36bff, 0.2, 0.95, 340, 0.85);
          }
        } else {
          this.stateTimer -= dt;
          this.y = this.baseY + Math.sin(this.age * 2) * 12;
          this.x = this.baseX + Math.sin(this.age * 1.6 + this.seed) * 30;
          this.fireTimer -= dt;
          if (this.fireTimer <= 0) {
            this.fireTimer = this.fireDelay(1.45);
            this.cycleTimer += 1;
            scene.enemyRing(this.x, this.y, 8, 220, this.cycleTimer * 22);
          }
          if (this.stateTimer <= 0) {
            this.moveState = 'telegraph';
            this.stateTimer = 0.8;
          }
        }
        break;
      }
      case 'gravityNode': {
        if (this.moveState === 'enter') {
          this.y += 120 * dt;
          if (this.y >= this.baseY) {
            this.y = this.baseY;
            this.moveState = 'hover';
            this.fireTimer = this.fireDelay(1.5);
          }
        } else {
          this.y = this.baseY + Math.sin(this.age * 1.5) * 9;
          this.rotation += 0.8 * dt;
          const dx = this.x - player.x;
          const dy = this.y - player.y;
          const d = Math.hypot(dx, dy);
          if (d < 310 && d > 12 && !player.dead) {
            const f = 55 * (1 - d / 320);
            player.x += (dx / d) * f * dt;
            player.y += (dy / d) * f * dt;
          }
          this.fireTimer -= dt;
          if (this.fireTimer <= 0 && this.y > 40) {
            this.fireTimer = this.fireDelay(2.5);
            scene.enemyAimedFan(this.x, this.y, 1, 0, 175, true);
            scene.enemyRing(this.x, this.y, 6, 150, this.age * 30, false, undefined, 0);
          }
        }
        break;
      }
      default:
        break;
    }

    // Crippled air enemies trail intermittent black smoke + arc sparks
    if (this.isAir && this.hp > 0 && this.hp <= this.maxHp * 0.5) {
      scene.fx.emitDamageSmoke(this.x, this.y, time, `e${this.fxKey}`);
    }

    // generic out-of-bounds cleanup
    if (this.y > GAME_HEIGHT + 100 && this.kind !== 'trainCar') {
      this.scene.onEnemyExpired(this, true);
    }
  }
}
