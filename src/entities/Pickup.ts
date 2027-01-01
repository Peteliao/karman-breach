import Phaser from 'phaser';
import { DEPTH, GAME_HEIGHT, GAME_WIDTH, clamp } from '../constants';
import { CRYSTAL_CYCLE_MS, WEAPON_ORDER, type WeaponType } from '../config/weapons';
import { disablePooledBody, enablePooledBody, setWorldCircleBody } from '../core/PhysicsLifecycle';
import type { LootKind } from '../systems/AIDirector';
import type { GameScene } from '../scenes/GameScene';

const CRYSTAL_TEXTURES = ['pickup_red', 'pickup_blue', 'pickup_purple'];
const TEXTURE_BY_KIND: Record<Exclude<LootKind, 'CRYSTAL_WEAPON'>, string> = {
  MISSILE_POD: 'loot_missile_pod',
  OVERDRIVE: 'loot_overdrive',
  SHIELD: 'loot_shield',
  REPAIR_KIT: 'loot_repair_kit',
  LIFE_SHARD: 'loot_life_shard',
  ONE_UP: 'loot_one_up',
  BOMB_CELL: 'loot_bomb_cell',
  SUPPORT_WINGMAN: 'loot_support_wingman',
  SUPPORT_AIRSTRIKE: 'loot_support_airstrike',
  SUPPORT_ORBITAL: 'loot_support_orbital',
  AI_COPILOT: 'loot_ai_copilot',
  AI_AUTOPILOT: 'loot_ai_autopilot',
  MEDAL: 'pickup_medal',
  MAGNET: 'loot_magnet',
  CHRONO_CHIP: 'loot_chrono',
};

export interface PickupSpawnOptions {
  colorIndex?: number;
  value?: number;
  fallSpeed?: number;
  sway?: number;
  seed?: number;
  /** Upward launch speed (-140~-200 by default); positive skips the arc. */
  launchVy?: number;
  launchVx?: number;
  /** v2.0: milestone command supply pod (slow descent, strong magnet, glow). */
  commandPod?: boolean;
  /** v2.0: this medal came from bullet-clear conversion (0.5× reward progress). */
  fromBulletClear?: boolean;
}

export class Pickup extends Phaser.Physics.Arcade.Image {
  declare scene: GameScene;

  kind: LootKind = 'MEDAL';
  value = 100;
  colorIndex = 0;
  age = 0;
  fallSpeed = 92;
  sway = 18;
  baseX = 0;
  seed = 0;
  commandPod = false;
  fromBulletClear = false;
  private vy = -170;
  private vx = 0;
  private cycleTimer = 0;
  private podPulseTimer = 0;

  constructor(scene: GameScene, x: number, y: number) {
    super(scene, x, y, 'pickup_medal');
    this.scene = scene;
  }

  get isSupport(): boolean {
    return this.kind === 'SUPPORT_WINGMAN' || this.kind === 'SUPPORT_AIRSTRIKE'
      || this.kind === 'SUPPORT_ORBITAL' || this.kind === 'AI_COPILOT';
  }

  spawn(kind: LootKind, x: number, y: number, opts: PickupSpawnOptions = {}): void {
    this.kind = kind;
    this.value = opts.value ?? (kind === 'MEDAL' ? 100 : 100);
    this.baseX = clamp(x, 24, GAME_WIDTH - 24);
    this.age = 0;
    this.cycleTimer = Phaser.Math.FloatBetween(0, CRYSTAL_CYCLE_MS * 0.5);
    this.seed = opts.seed ?? Math.random() * 10;
    this.commandPod = opts.commandPod === true;
    this.fromBulletClear = opts.fromBulletClear === true;
    this.podPulseTimer = 0;
    this.sway = this.commandPod ? 0 : (opts.sway ?? (kind === 'MEDAL' ? 14 : 12));
    this.fallSpeed = opts.fallSpeed ?? (this.commandPod ? 26 : kind === 'MEDAL' ? 118 : 78);
    this.colorIndex = opts.colorIndex ?? Phaser.Math.Between(0, 2);
    this.vy = this.commandPod ? 0 : (opts.launchVy ?? (-140 - Math.random() * 60));
    this.vx = this.commandPod ? 0 : (opts.launchVx ?? (Math.random() - 0.5) * 76);

    const texKey = kind === 'CRYSTAL_WEAPON' ? CRYSTAL_TEXTURES[this.colorIndex] : TEXTURE_BY_KIND[kind];
    this.setTexture(texKey);
    enablePooledBody(this, this.baseX, y);
    this.setDepth(DEPTH.PICKUP + (this.isSupport ? 1 : 0));
    this.setOrigin(0.5, 0.5);
    this.setScale(this.commandPod ? 1.34 : kind === 'MEDAL' ? 0.86 : 1);
    this.setAlpha(1);
    this.setBlendMode(this.commandPod || !(kind === 'MEDAL' || kind === 'REPAIR_KIT' || kind === 'LIFE_SHARD')
      ? Phaser.BlendModes.ADD : Phaser.BlendModes.NORMAL);
    this.setRotation(0);
    const body = this.body as Phaser.Physics.Arcade.Body;
    body.setAllowGravity(false);
    const radius = this.commandPod ? 20 : kind === 'MEDAL' ? 12 : kind === 'ONE_UP' ? 18 : 15;
    setWorldCircleBody(this, radius);
    this.setVelocity(0, 0);
  }

  tick(time: number, delta: number): void {
    if (!this.active) return;
    const dt = Math.min(0.05, delta / 1000);
    this.age += dt;
    const player = this.scene.player;

    if (this.commandPod) {
      // v2.0 milestone command pod: slow glowing descent + periodic halo pulse.
      this.podPulseTimer -= dt;
      if (this.podPulseTimer <= 0) {
        this.podPulseTimer = 0.7;
        this.scene.fx.pulseRing(this.x, this.y, 0xffd76a, 0.14, 1.9, 520, 0.55);
      }
      this.setScale(1.3 + Math.sin(time * 0.006 + this.seed) * 0.1);
      this.setRotation(Math.sin(this.age * 1.4 + this.seed) * 0.12);
    } else if (this.kind === 'CRYSTAL_WEAPON') {
      this.cycleTimer += delta;
      if (this.cycleTimer >= CRYSTAL_CYCLE_MS) {
        this.cycleTimer -= CRYSTAL_CYCLE_MS;
        this.colorIndex = (this.colorIndex + 1) % 3;
        this.setTexture(CRYSTAL_TEXTURES[this.colorIndex]);
        this.scene.fx.pulseRing(this.x, this.y, [0xff5a3c, 0x2ec8ff, 0xbf5cff][this.colorIndex], 0.12, 0.5, 300, 0.6);
      }
      this.setRotation(Math.sin(this.age * 3 + this.seed) * 0.25);
      this.setScale(1 + Math.sin(time * 0.008 + this.seed) * 0.08);
    } else if (this.kind === 'MEDAL') {
      this.setRotation(Math.sin(this.age * 4 + this.seed) * 0.4);
      this.setScale(0.86 + Math.sin(time * 0.01 + this.seed) * 0.06);
    } else if (this.isSupport) {
      this.setScale(1 + Math.sin(time * 0.009 + this.seed) * 0.09);
      this.setRotation(Math.sin(this.age * 2 + this.seed) * 0.12);
    } else {
      this.setScale(1 + Math.sin(time * 0.007 + this.seed) * 0.06);
    }

    // Magnet: near player (110px) or global magnet from MAGNET core
    let dx = 0;
    let dy = 0;
    let dist = 9999;
    if (!player.dead) {
      dx = player.x - this.x;
      dy = player.y - this.y;
      dist = Math.hypot(dx, dy);
    }
    const globalMagnet = this.scene.lootSystem?.isGlobalMagnet() ?? false;
    const magnetRange = this.commandPod ? 320 : 110 * (this.scene.perks?.effects.magnetRangeMult ?? 1);
    const magnet = dist < magnetRange || globalMagnet || (this.scene.isBombActive() && dist < 420);
    if (magnet && dist > 1) {
      const pull = this.commandPod ? 620 : globalMagnet ? 660 : this.scene.isBombActive() ? 620 : 340;
      this.x += (dx / dist) * pull * dt;
      this.y += (dy / dist) * pull * dt;
      this.baseX = this.x;
    } else if (!this.commandPod && this.age < 0.48) {
      // Slight upward parabolic toss before settling into a gentle drift
      this.y += this.vy * dt;
      this.vy += 520 * dt;
      this.x = clamp(this.baseX + this.vx * this.age, 16, GAME_WIDTH - 16);
    } else {
      this.y += this.fallSpeed * dt;
      this.x = clamp(this.baseX + Math.sin(this.age * 2.2 + this.seed) * this.sway, 16, GAME_WIDTH - 16);
    }

    if (this.y > GAME_HEIGHT + 44) {
      if (!this.commandPod) {
        if (this.kind === 'MEDAL') this.scene.lootSystem?.onMedalMissed();
        else this.scene.lootSystem?.onItemMissed(this.kind);
      }
      disablePooledBody(this);
    }
  }

  getCrystalWeapon(): WeaponType {
    return WEAPON_ORDER[this.colorIndex];
  }
}
