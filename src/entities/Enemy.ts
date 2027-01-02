import Phaser from 'phaser';
import { DEPTH, GAME_HEIGHT, GAME_WIDTH, clamp } from '../constants';
import { ENEMY_STATS, type EnemyKind, type EnemySpawnOptions, type EnemyStats } from '../config/enemies';
import { ARENA_ENTRY_X, ARENA_ENTRY_Y, ARENA_ENTRY_Y_GROUND, ENTRY_DIVE_MULT, ENTRY_GRACE_MAX_HP_FRAC, ENTRY_GRACE_MS } from '../systems/AIDirector';
import { disablePooledBody, enablePooledBody, setWorldCircleBody } from '../core/PhysicsLifecycle';
import { HdAssetLoader } from '../core/HdAssetLoader';
import { ShieldHalo } from './ShieldHalo';
import type { GameScene } from '../scenes/GameScene';

let enemyFxSeq = 0;

/** Kinds that dive straight down from the top edge (speedY-driven entry). */
const DIVE_KINDS = new Set<EnemyKind>(['scout', 'interceptor', 'bomber', 'drone', 'stealth', 'meteor']);
/** Kinds sliding in with a deliberate enter-to-anchor move (entryBoost scales their glide). */
const GLIDE_KINDS = new Set<EnemyKind>(['gunship', 'fortress', 'gravityNode']);
/** Heavy classes get their own (longer) TTK target in the director's closed loop. */
const HEAVY_TTL_KINDS = new Set<EnemyKind>([
  'bomber', 'gunship', 'transport', 'fortress', 'destroyer', 'submarine',
  'energyTower', 'missileTruck', 'laserEmitter', 'trainCar',
]);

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
  /** V2 #6: AI-assigned weapon reinforcement tier (1 常规 / 2 强化双联 / 3 重装). */
  tier: 1 | 2 | 3 = 1;
  /** V2 #9: hex energy shield halo (amber/magenta for enemies). */
  shield: ShieldHalo | null = null;
  /** V2: brief stun after shield break (white flash + delayed next shot). */
  private stunnedUntil = 0;
  private emblem: Phaser.GameObjects.Image | null = null;
  /** Arena-entry armour film: hair-thin nose bow-shock arc + soft radial veil. */
  private entryArc: Phaser.GameObjects.Image | null = null;
  private entryVeil: Phaser.GameObjects.Image | null = null;
  private entryFxHidden = false;
  /**
   * V3 入屏保护: false until the unit has fully flown into the safe arena.
   * While false the hull wears entry armour (damage-immune, dim armor sparks)
   * so every fighter / fortress / raid squad gets a full on-screen entrance
   * instead of being melted by off-screen firepower.
   */
  enteredArena = false;
  /** Scene clock (ms) at the moment the unit entered the arena (TTK anchor). */
  enteredAtMs = 0;
  /** V3: >1 while sliding/dive-entering faster than cruise speed. */
  entryBoost = 1;
  private speedYBoosted = false;
  /** Throttle for the dim armor spark so a bullet stream doesn't spam FX. */
  lastArmorSparkAt = 0;
  /** V3 亮相缓冲: total damage absorbed during the entrance grace window. */
  private graceDamageTaken = 0;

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
  /** V2 blitz: remaining volley shots in the current burst / gap timer / trail timer. */
  private volleyShots = 0;
  private volleyGap = 0;
  private trailTimer = 0;
  /** V2 T3 piercing beam cooldown for hovering gunships. */
  private beamTimer = 0;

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

    const baseTint = opts.tintOverride ?? this.scene.stageCfg?.theme.enemyTint ?? 0xffffff;
    this.setData('baseTint', baseTint);
    this.clearTint();
    this.setTintMode(Phaser.TintModes.MULTIPLY);
    if (baseTint !== 0xffffff) this.setTint(baseTint);
    this.setTexture(stats.texture);
    // HD hot-plug skin (no-op when the manifest has no entry for this enemy).
    HdAssetLoader.applyTexture(this, stats.texture);
    // Air enemies stay unlit so their silhouettes and cockpit/core accents keep
    // full contrast against dark HD terrain under flagship full lighting;
    // ground units remain lit + self-shadowed so they sit naturally on the map.
    // configure() is reused by the pool, so explicitly detach when switching.
    if (stats.air) {
      this.scene.lightRig?.detach(this);
      this.setLighting?.(false);
      this.setSelfShadow?.(false);
    } else {
      this.scene.lightRig?.attach(this, true);
    }
    this.setOrigin(0.5, 0.5);
    this.setScale(1);
    this.setRotation(0);
    this.setAlpha(1);
    this.entryFxHidden = false;
    this.entryArc?.setVisible(false);
    this.entryVeil?.setVisible(false);
    this.resetV2State();
    enablePooledBody(this, x, y);
    this.setDepth(stats.depth ?? (stats.air ? DEPTH.ENEMY_AIR : DEPTH.ENEMY_GROUND));
    const body = this.body as Phaser.Physics.Arcade.Body;
    body.setAllowGravity(false);
    // v1.9: 世界空间圆 body（HD 皮肤归一化后 scale≠1，必须按缩放反算源半径）。
    setWorldCircleBody(this, this.radius);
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
        HdAssetLoader.applyTexture(this, 'e_hiddenTurret');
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
      // ---- V2 kinds ----
      case 'fortress':
        this.baseY = clamp(opts.targetY ?? 200, 140, 300);
        this.moveState = 'enter';
        this.fireTimer = 1.3;
        this.cycleTimer = 0;
        break;
      case 'missileTruck':
        this.fireTimer = 1.6 + (this.seed % 1);
        break;
      case 'laserEmitter':
        this.fireTimer = 2.2 + (this.seed % 1) * 1.2;
        this.warned = false;
        break;
      case 'blitz': {
        const dir = opts.blitzDir ?? 0;
        if (dir !== 0) {
          this.speedY = opts.speedY ?? 90;
        } else {
          this.speedY = opts.speedY ?? 320;
        }
        this.fireTimer = 0.55 + (this.seed % 1) * 0.35;
        this.volleyShots = 0;
        this.volleyGap = 0;
        this.trailTimer = 0;
        break;
      }
      default:
        break;
    }

    // ---- V3 入屏保护: entry state & dive-in speed ----
    this.enteredArena = false;
    this.enteredAtMs = 0;
    this.entryBoost = 1;
    this.speedYBoosted = false;
    this.lastArmorSparkAt = 0;
    this.graceDamageTaken = 0;
    // Top-edge spawns slide in at 1.55x until fully inside the arena, then
    // restore cruise speed — a snappy, readable entrance without dead time.
    if (y < 0 && (DIVE_KINDS.has(kind) || GLIDE_KINDS.has(kind))) {
      this.entryBoost = ENTRY_DIVE_MULT;
      if (DIVE_KINDS.has(kind)) {
        this.speedY *= this.entryBoost;
        this.speedYBoosted = true;
      }
    }
    // Already spawned fully inside the safe arena (in-screen events like ice
    // submarines / QA harness spawns) unlock damage immediately — no waiting.
    const entryY = this.isAir ? ARENA_ENTRY_Y : ARENA_ENTRY_Y_GROUND;
    if (this.y >= entryY && this.x >= ARENA_ENTRY_X && this.x <= GAME_WIDTH - ARENA_ENTRY_X) {
      this.enteredArena = true;
      this.enteredAtMs = this.scene.time.now;
    }
  }

  /** Resets all V2 per-spawn state (tier / shield / stun / emblem). */
  private resetV2State(): void {
    if (this.tier > 1) {
      // Tier was registered by the director when assigned; release on real despawn only.
      this.tier = 1;
    }
    this.stunnedUntil = 0;
    this.volleyShots = 0;
    this.volleyGap = 0;
    this.trailTimer = 0;
    this.beamTimer = 0;
    if (this.shield) this.shield.detach();
    if (this.emblem) this.emblem.setVisible(false);
  }

  /** Stage-adaptive tier tint: T2 = stage accent, T3 = accent pushed white-hot. */
  private tierTint(tier: 2 | 3): number {
    const accent = this.scene.stageVisuals?.identity?.enemyStyle?.accent ?? 0xffc857;
    if (tier === 2) return accent;
    const r = Math.min(255, ((accent >> 16) & 0xff) + 92);
    const g = Math.min(255, ((accent >> 8) & 0xff) + 78);
    const b = Math.min(255, (accent & 0xff) + 96);
    return (r << 16) | (g << 8) | b;
  }

  /**
   * V2 #6: promotes this fighter to a reinforced tier. v3.3.1 art pass: the
   * old floating shock-ring is replaced by a hair-thin luminous V chevron that
   * hugs the wing line (tinted by the stage accent; T3 adds a brighter core).
   */
  applyWeaponTier(tier: 1 | 2 | 3): void {
    if (tier <= 1) return;
    this.tier = tier;
    this.setScale(1 + 0.06 * (tier - 1));
    if (!this.emblem) {
      this.emblem = this.scene.add.image(this.x, this.y, 'fx_tier_v')
        .setDepth(this.isAir ? DEPTH.ENEMY_AIR + 1 : DEPTH.ENEMY_GROUND + 1)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setVisible(false);
    }
    this.emblem.setTint(this.tierTint(tier === 3 ? 3 : 2)).setAlpha(tier === 3 ? 0.74 : 0.62).setVisible(true);
  }

  /**
   * Arena-entry armour film: a soft translucency fade-in (radial veil) plus a
   * hair-thin bow-shock arc across the nose — never a rectangular frame.
   * Visible only while the hull still wears entry armour (!enteredArena, or
   * inside the entrance grace window); all objects are pooled per hull.
   */
  private updateEntryVisual(time: number): void {
    const now = this.scene.time.now;
    const grace = this.enteredAtMs > 0 ? now - this.enteredAtMs : 0;
    const armored = !this.enteredArena || (this.enteredAtMs > 0 && grace < ENTRY_GRACE_MS);
    if (!armored) {
      if (!this.entryFxHidden) {
        this.entryFxHidden = true;
        this.entryArc?.setVisible(false);
        this.entryVeil?.setVisible(false);
      }
      return;
    }
    this.entryFxHidden = false;
    const accent = this.scene.stageVisuals?.identity?.enemyStyle?.accent ?? 0x9fd8ff;
    const w = this.displayWidth || 30;
    const h = this.displayHeight || 30;
    const fade = this.enteredArena ? clamp(1 - grace / Math.max(1, ENTRY_GRACE_MS), 0, 1) : 1;
    if (!this.entryArc) {
      this.entryArc = this.scene.add.image(this.x, this.y, 'fx_entry_arc')
        .setDepth((this.isAir ? DEPTH.ENEMY_AIR : DEPTH.ENEMY_GROUND) + 1.1)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setVisible(false);
    }
    if (!this.entryVeil) {
      this.entryVeil = this.scene.add.image(this.x, this.y, 'fx_entry_veil')
        .setDepth((this.isAir ? DEPTH.ENEMY_AIR : DEPTH.ENEMY_GROUND) - 0.5)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setVisible(false);
    }
    const pulse = 0.7 + 0.3 * Math.sin(time * 0.012 + this.seed);
    this.entryArc.setVisible(true)
      .setTint(accent)
      .setPosition(this.x, this.y - h * 0.34)
      .setRotation(this.rotation || 0)
      .setScale(clamp(w / 42, 0.5, 2.2) * 0.9)
      .setAlpha((0.22 + 0.34 * fade) * pulse);
    this.entryVeil.setVisible(true)
      .setTint(accent)
      .setPosition(this.x, this.y)
      .setScale(clamp(w / 42, 0.45, 2.4))
      .setAlpha(0.08 + 0.2 * fade);
  }

  /** V2 #9: attaches an AI-regulated hex energy shield. */
  attachShield(hp: number, ttlMs: number, tint = 0xffc857): void {
    if (!this.shield) this.shield = new ShieldHalo();
    const self = this;
    this.shield.attach(this.scene, hp, ttlMs, tint, this.scene.time.now, () => {
      // 破盾抢输出：白闪 + 短暂僵直（下一次开火被推迟）。
      self.scene.fx.hitFlash(self);
      self.fireTimer += 0.65;
    });
  }

  /** V2 #6 tier-aware volley: T2 adds a twin shot, T3 goes heavy split. */
  private tierFan(count: number, spreadDeg: number, speed: number, heavy = false): void {
    if (this.tier >= 2) {
      count += 1;
      spreadDeg += 5;
    }
    if (this.tier >= 3) {
      count += 1;
      heavy = true;
    }
    if (this.tier >= 2 && this.y > 0 && this.y < GAME_HEIGHT - 60) {
      this.scene.fx.telegraphCharge(this.x, this.y + 10, this.tier >= 3 ? 0xff4fd8 : 0xffc857, 240);
    }
    this.scene.enemyAimedFan(this.x, this.y + 12, count, spreadDeg, speed, heavy);
  }

  isInvulnerable(): boolean {
    return this.kind === 'submarine' && this.submerged;
  }

  /** V3: heavy class = reinforced hull kinds, elites and T3 units (longer TTK target). */
  get isHeavyClass(): boolean {
    return this.elite || this.tier >= 3 || HEAVY_TTL_KINDS.has(this.kind);
  }

  isAwake(): boolean {
    return this.awake;
  }

  /** Fire cadence modulated by the AI Director's live fireRateMult; Boss fights slow adds. */
  private fireDelay(seconds: number): number {
    const bossSlow = this.scene.isBossEncounterActive() ? 1.9 : 1;
    const softStart = this.scene.softFireRateMul();
    return (seconds * bossSlow * softStart) / Math.max(0.5, this.scene.aiDirector.modifiers.fireRateMult);
  }

  /** Warm-white hit flash with a >=110ms cooldown to avoid constant white-out. */
  private flashHit(): void {
    const now = this.scene.time.now;
    if (now - this.lastFlashTime < 110) return;
    this.lastFlashTime = now;
    this.scene.fx.hitFlash(this);
  }

  /** 声呐脉冲等机制：强制显形一段时间（隐形敌机立刻可读）。 */
  revealFor(ms: number): void {
    this.revealedUntil = Math.max(this.revealedUntil, this.scene.time.now + ms);
  }

  takeDamage(amount: number, hitX?: number, hitY?: number): number {
    if (!this.active || this.dying) return 0;
    if (this.isInvulnerable()) {
      this.scene.fx.hitSpark(hitX ?? this.x, hitY ?? this.y, 0x9fe8ff, 2);
      return 0;
    }
    // V3 入场装甲 phase 1: not yet fully inside the arena → damage-immune (承伤 0),
    // dim armor sparks, and the hit registers as blocked fire overflow.
    if (!this.enteredArena) {
      this.scene.onEntryArmorHit(this, hitX ?? this.x, hitY ?? this.y);
      return 0;
    }
    // V3 入场装甲 phase 2 (亮相缓冲): right after entering the hull may absorb
    // at most 10% of its MAX HP in total damage (per-hit ×10%, then hard-capped
    // by the remaining allowance) — pre-aimed god-build volleys cannot delete
    // the hull on the unlock frame, it visibly shows itself first.
    if (this.scene.time.now - this.enteredAtMs < ENTRY_GRACE_MS) {
      this.scene.onEntryArmorHit(this, hitX ?? this.x, hitY ?? this.y);
      const allowance = Math.max(0, this.maxHp * ENTRY_GRACE_MAX_HP_FRAC - this.graceDamageTaken);
      amount = Math.min(amount * 0.10, allowance);
      this.graceDamageTaken += amount;
    }
    // V2 #9: hex shield absorbs damage first; breaking it stuns the unit briefly.
    if (this.shield && this.shield.isActive) {
      const leftover = this.shield.absorb(amount, hitX ?? this.x, hitY ?? this.y);
      if (leftover <= 0) return 0;
      amount = leftover;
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
    HdAssetLoader.applyTexture(this, 'e_hiddenTurret_awake');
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
    // Drop any blitz ribbon trail (it fades out on its own).
    this.scene.ribbons?.release(this);
    // V2: release the director's T3 concurrency slot + detach shield/emblem.
    if (this.tier > 1) {
      this.scene.aiDirector.noteEnemyTierRemoved(this.tier);
    }
    if (this.shield) this.shield.detach();
    if (this.emblem) this.emblem.setVisible(false);
    this.entryArc?.setVisible(false);
    this.entryVeil?.setVisible(false);
    this.entryFxHidden = false;
    this.tier = 1;
    this.stunnedUntil = 0;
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

    // Blitz raiders drag a red-gold energy ribbon behind their swept wings.
    if (this.kind === 'blitz') {
      scene.ribbons?.feed(this, this.x, this.y + 6, this.tier >= 2 ? 0xffc857 : 0xff5a3c, this.tier >= 2 ? 22 : 16, 230, 6);
    }

    // ---- V3 入屏保护: unlock damage once fully inside the safe arena ----
    if (!this.enteredArena) {
      const entryY = this.isAir ? ARENA_ENTRY_Y : ARENA_ENTRY_Y_GROUND;
      if (this.y >= entryY && this.x >= ARENA_ENTRY_X && this.x <= GAME_WIDTH - ARENA_ENTRY_X) {
        this.enteredArena = true;
        this.enteredAtMs = scene.time.now;
        if (this.entryBoost > 1) {
          // 入屏完成：俯冲加速结束，恢复巡航速度
          if (this.speedYBoosted) this.speedY /= this.entryBoost;
          this.entryBoost = 1;
        }
      }
    }

    switch (this.kind) {
      case 'scout': {
        this.y += this.speedY * dt;
        this.x = this.baseX + Math.sin(this.age * 2.8 + this.seed) * 50;
        this.fireTimer -= dt;
        if (this.fireTimer <= 0 && this.y > 20 && this.y < GAME_HEIGHT - 120) {
          this.fireTimer = this.fireDelay(1.9 + (this.seed % 1) * 0.5);
          this.tierFan(1, 0, 230);
        }
        break;
      }
      case 'interceptor': {
        this.y += this.speedY * dt;
        this.x = this.baseX + Math.sin(this.age * 2.2 + this.seed) * 110;
        this.fireTimer -= dt;
        if (this.fireTimer <= 0 && this.y > 20 && this.y < GAME_HEIGHT - 140) {
          this.fireTimer = this.fireDelay(1.7);
          this.tierFan(2, 14, 250);
        }
        break;
      }
      case 'bomber': {
        this.y += this.speedY * dt;
        this.x = this.baseX + Math.sin(this.age * 1.4 + this.seed) * 34;
        this.fireTimer -= dt;
        if (this.fireTimer <= 0 && this.y > 30 && this.y < GAME_HEIGHT - 160) {
          this.fireTimer = this.fireDelay(2.25);
          this.tierFan(5, 58, 185);
        }
        break;
      }
      case 'gunship': {
        if (this.moveState === 'enter') {
          this.y += 130 * this.entryBoost * dt;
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
              this.tierFan(5, 46, 225);
            } else {
              scene.enemyRing(this.x, this.y + 10, 10, 195, this.cycleTimer * 18);
            }
          }
          // V2 T3 重装：悬停炮艇追加穿透光束（锚定炮口，可被击毁打断）
          if (this.tier >= 3) {
            this.beamTimer -= dt;
            if (this.beamTimer <= 0 && this.y > 40) {
              this.beamTimer = this.fireDelay(5.4);
              scene.spawnEnemyLaser(this, 800, 480, 9);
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
          this.tierFan(3, 18, 248);
        }
        break;
      }
      case 'tank': {
        this.y += scroll * 1.12 * dt;
        this.x = this.baseX + Math.sin(this.age * 1.2 + this.seed) * 14;
        this.fireTimer -= dt;
        if (this.fireTimer <= 0 && this.y > 20 && this.y < GAME_HEIGHT - 120) {
          this.fireTimer = this.fireDelay(2.05 + (this.seed % 1) * 0.4);
          this.tierFan(3, 26, 205);
        }
        break;
      }
      case 'turret': {
        this.y += scroll * 0.95 * dt;
        this.fireTimer -= dt;
        if (this.fireTimer <= 0 && this.y > 20 && this.y < GAME_HEIGHT - 120) {
          this.fireTimer = this.fireDelay(2.15 + (this.seed % 1) * 0.4);
          this.tierFan(3, 36, 210);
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
            this.tierFan(3, 28, 235);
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
          this.y += 120 * this.entryBoost * dt;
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
      // ---- V2: AI-deployed ecological ground arms + blitz squad ----
      case 'fortress': {
        if (this.moveState === 'enter') {
          this.y += Math.max(scroll * 1.5, 92) * this.entryBoost * dt;
          if (this.y >= this.baseY) {
            this.y = this.baseY;
            this.moveState = 'hover';
            this.stateTimer = 0;
            this.fireTimer = this.fireDelay(1.15);
          }
        } else if (this.moveState === 'hover') {
          this.stateTimer += dt;
          this.fireTimer -= dt;
          if (this.fireTimer <= 0) {
            this.fireTimer = this.fireDelay(1.8);
            this.cycleTimer += 1;
            const c = this.cycleTimer % 3;
            if (c === 0) {
              scene.enemyAimedFan(this.x, this.y + 22, 3, 24, 208, true);
            } else if (c === 1) {
              scene.enemyAimedFan(this.x - 27, this.y + 14, 2, 13, 226);
              scene.enemyAimedFan(this.x + 27, this.y + 14, 2, 13, 226);
            } else {
              scene.enemyRing(this.x, this.y + 10, 10, 168, this.cycleTimer * 24);
            }
          }
          if (this.stateTimer > 26) this.moveState = 'leave';
        } else {
          this.y += scroll * 2.4 * dt;
          if (this.y > GAME_HEIGHT + 90) {
            this.scene.onEnemyExpired(this, true);
            return;
          }
        }
        break;
      }
      case 'missileTruck': {
        this.y += scroll * 0.92 * dt;
        this.x = this.baseX + Math.sin(this.age * 0.7 + this.seed) * 64;
        this.fireTimer -= dt;
        if (this.fireTimer <= 0 && this.y > 24 && this.y < GAME_HEIGHT - 170) {
          this.fireTimer = this.fireDelay(3.4 + (this.seed % 1) * 0.8);
          scene.enemyHomingMissile(this.x, this.y + 8);
        }
        break;
      }
      case 'laserEmitter': {
        this.y += scroll * 0.55 * dt;
        this.fireTimer -= dt;
        // 0.9s thin warning line, then a thick beam strictly anchored to the muzzle;
        // destroying the emitter cancels the beam via sourceGetter.
        if (!this.warned && this.fireTimer <= 0 && this.y > 40 && this.y < GAME_HEIGHT - 240) {
          this.warned = true;
          scene.spawnEnemyLaser(this);
        }
        if (this.warned && this.fireTimer <= -0.4) {
          this.warned = false;
          this.fireTimer = this.fireDelay(4.6);
        }
        break;
      }
      case 'blitz': {
        const dir = opts.blitzDir ?? 0;
        const spd = opts.blitzSpeed ?? 320;
        if (dir === 0) {
          this.y += this.speedY * dt;
          this.x = this.baseX + Math.sin(this.age * 2.6 + this.seed) * 34;
        } else {
          this.x += dir * spd * dt;
          this.y = this.baseY + Math.sin(this.age * 1.9 + this.seed) * 40;
        }
        // Align the swept-wing body to the flight vector.
        const tvx = dir === 0 ? 0 : dir * spd;
        const tvy = dir === 0 ? this.speedY : Math.cos(this.age * 1.9 + this.seed) * 40 * 1.9;
        this.rotation = Math.atan2(tvy, tvx) + Math.PI / 2;
        // Red-gold jet trail
        this.trailTimer -= dt;
        if (this.trailTimer <= 0) {
          this.trailTimer = 0.05;
          scene.fx.emitJetTrail(this.x, this.y + 16, tvx, tvy);
        }
        // Fast volley with a clearly readable gap, bounded by the global bullet cap.
        const bandTop = 110;
        const bandBottom = GAME_HEIGHT - 240;
        const inBand = this.y > bandTop && this.y < bandBottom;
        if (inBand) {
          if (this.volleyGap > 0) {
            this.volleyGap -= dt;
          } else if (this.fireTimer <= 0) {
            this.volleyShots += 1;
            this.fireTimer = 0.34;
            scene.enemyAimedFan(this.x, this.y + 12, this.tier >= 2 ? 3 : 2, 16, 252, this.tier >= 3);
            if (this.volleyShots >= 3) {
              this.volleyShots = 0;
              this.volleyGap = 1.15;
            }
          }
        }
        this.fireTimer -= dt;
        if (this.x < -90 || this.x > GAME_WIDTH + 90 || this.y > GAME_HEIGHT + 80) {
          this.scene.onEnemyExpired(this, true);
          return;
        }
        break;
      }
      default:
        break;
    }

    // V2 #6: wing-hugging tier chevron follows the hull (no ring, no spin).
    if (this.tier > 1 && this.emblem && this.emblem.visible) {
      const ew = this.displayWidth || 30;
      const eh = this.displayHeight || 30;
      this.emblem
        .setPosition(this.x, this.y + eh * 0.05)
        .setRotation(this.rotation || 0)
        .setScale(clamp(ew / 46, 0.5, 1.8) * (this.tier >= 3 ? 1.1 : 0.96))
        .setAlpha((this.tier >= 3 ? 0.6 : 0.48) + 0.12 * Math.sin(time * 0.008));
    }
    // V3 入屏装甲：柔和淡入 + 机头细弧气膜（紧随机体）。
    this.updateEntryVisual(time);
    // V2 #9: AI-regulated soft energy bubble follows the hull.
    if (this.shield) {
      this.shield.tick(time, this.x, this.y - 2, this.radius / 21);
    }

    // Crippled air enemies trail intermittent black smoke + arc sparks
    if (this.isAir && this.hp > 0 && this.hp <= this.maxHp * 0.5 && this.kind !== 'blitz') {
      scene.fx.emitDamageSmoke(this.x, this.y, time, `e${this.fxKey}`);
    }

    // generic out-of-bounds cleanup
    if (this.y > GAME_HEIGHT + 100 && this.kind !== 'trainCar') {
      this.scene.onEnemyExpired(this, true);
    }
  }
}
