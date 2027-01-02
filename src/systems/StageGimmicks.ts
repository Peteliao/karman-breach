import Phaser from 'phaser';
import { t as translate } from '../i18n';
import { DEPTH, EVENTS, GAME_HEIGHT, GAME_WIDTH, clamp, playerCeilY, playerFloorY } from '../constants';
import type { GameScene } from '../scenes/GameScene';
import { aiDirector } from './AIDirector';

/**
 * v3.0 新 6 关独有环境机制系统。
 *
 *  - 03 绯红枫城：斜飘红枫叶阵风 + 暖金灯笼（打爆火灯触发范围爆破）
 *  - 06 荧光深海：声呐绿环脉冲（反隐）+ 热泉上升气泡流（轻推战机与子弹）
 *  - 08 棱镜水晶：可折射棱晶柱（蓝激光分叉 / 敌方激光折反射）+ 碎晶勋章
 *  - 13 异星巢穴：可再生肉瘤炮台（25s 再生，除非先摧毁神经节）+ 孢子囊毒雾
 *  - 14 黑洞视界：引力潮汐事件（奇点牵引战机和敌弹）+ 吸积盘位移微扭曲
 *  - 15 AI 矩阵：数据流线框层 + GEN/EVO/RANK 实时投影
 *
 * 纯表现与轻量环境物理，不新增碰撞体；所有敌方弹幕仍走 GameScene 的软上限。
 */

export type GimmickStage = 'autumn' | 'abyss' | 'crystal' | 'biomech' | 'horizon' | 'matrix';

interface Lantern { x: number; y: number; alive: boolean; respawnAt: number; seed: number; }
interface CrystalNode { x: number; y: number; hp: number; maxHp: number; alive: boolean; respawnAt: number; hitCd: number; bumpCd: number; flash: number; }
interface Bubble { x: number; y: number; r: number; vy: number; sway: number; seed: number; }
interface TumorNode {
  x: number; y: number; hp: number; maxHp: number; alive: boolean; regenAt: number;
  fireCd: number; nerve: boolean; bumpCd: number; flash: number; seed: number;
}
interface Spore { x: number; y: number; vy: number; sway: number; seed: number; }
interface Mist { x: number; y: number; r: number; until: number; tickAt: number; }

function distToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 0.0001) return Math.hypot(px - x1, py - y1);
  const t = clamp(((px - x1) * dx + (py - y1) * dy) / lenSq, 0, 1);
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

const GIMMICK_BY_STAGE: Record<string, GimmickStage> = {
  stage_autumn: 'autumn',
  stage_abyss: 'abyss',
  stage_crystal: 'crystal',
  stage_biomech: 'biomech',
  stage_horizon: 'horizon',
  stage_matrix: 'matrix',
};

export class StageGimmicks {
  private scene: GameScene;
  private stage: GimmickStage | null = null;
  /** ADD-blend glow layer. */
  private gAdd: Phaser.GameObjects.Graphics | null = null;
  /** NORMAL-blend solid layer (readable bodies). */
  private gNorm: Phaser.GameObjects.Graphics | null = null;

  // ---- autumn ----
  private lanterns: Lantern[] = [];
  private gustUntil = 0;
  private gustDir: 1 | -1 = 1;
  private nextGustAt = 0;
  private gustWarned = false;

  // ---- abyss ----
  private bubbles: Bubble[] = [];
  private bubbleTimer = 0;
  private sonarUntil = 0;
  private nextSonarAt = 0;

  // ---- crystal ----
  private crystals: CrystalNode[] = [];
  private crystalBumps = 0;
  private refractFx: { x: number; y: number; a: number; until: number }[] = [];

  // ---- biomech ----
  private tumors: TumorNode[] = [];
  private spores: Spore[] = [];
  private mists: Mist[] = [];
  private tumorBumps = 0;
  private sporeTimer = 0;

  // ---- horizon ----
  private tidePhase: 'idle' | 'warn' | 'active' = 'idle';
  private tideAt = 0;
  private tideEndsAt = 0;
  private singularity = { x: GAME_WIDTH / 2, y: 0 };
  private distortAt = 0;

  // ---- matrix ----
  private matrixText: Phaser.GameObjects.Text | null = null;
  private matrixSub: Phaser.GameObjects.Text | null = null;
  private matrixSig = '';

  // ---- shared ----
  private inkUntil = 0;
  private inkAlpha = 0;
  private toastCd = 0;

  constructor(scene: GameScene) {
    this.scene = scene;
  }

  private ensureGfx(): void {
    if (!this.gAdd || !this.gAdd.scene) {
      this.gAdd = this.scene.add.graphics().setDepth(DEPTH.BG_WEATHER + 6).setBlendMode(Phaser.BlendModes.ADD);
    }
    if (!this.gNorm || !this.gNorm.scene) {
      this.gNorm = this.scene.add.graphics().setDepth(DEPTH.BG_WEATHER + 5);
    }
  }

  private clearStageState(): void {
    this.lanterns = [];
    this.bubbles = [];
    this.bubbleTimer = 0;
    this.crystals = [];
    this.refractFx = [];
    this.tumors = [];
    this.spores = [];
    this.mists = [];
    this.sporeTimer = 0;
    this.tidePhase = 'idle';
    this.tideAt = 0;
    this.tideEndsAt = 0;
    this.gustUntil = 0;
    this.sonarUntil = 0;
    this.nextSonarAt = 0;
    this.inkUntil = 0;
    this.inkAlpha = 0;
    this.matrixSig = '';
    this.scene.cameras?.main?.setScroll(0, 0);
    if (this.matrixText) { this.matrixText.destroy(); this.matrixText = null; }
    if (this.matrixSub) { this.matrixSub.destroy(); this.matrixSub = null; }
    this.gAdd?.clear();
    this.gNorm?.clear();
  }

  /** 新关卡载入 / 切关时重建本关机制。 */
  setStage(cfg: { theme: { id: string } }): void {
    this.clearStageState();
    const id = GIMMICK_BY_STAGE[cfg.theme.id] ?? null;
    this.stage = id;
    if (!id) return;
    this.ensureGfx();
    const now = this.scene.time.now;
    this.toastCd = now + 2500;
    switch (id) {
      case 'autumn':
        this.lanterns = [
          { x: 108, y: 300, alive: true, respawnAt: 0, seed: 1.1 },
          { x: 428, y: 460, alive: true, respawnAt: 0, seed: 2.3 },
          { x: 268, y: 640, alive: true, respawnAt: 0, seed: 3.7 },
          { x: 150, y: 800, alive: true, respawnAt: 0, seed: 4.9 },
        ];
        this.nextGustAt = now + 6000;
        break;
      case 'abyss':
        this.sonarUntil = now + 2200;
        this.nextSonarAt = now + 11000;
        break;
      case 'crystal':
        this.crystals = [
          { x: 96, y: 360, hp: 26, maxHp: 26, alive: true, respawnAt: 0, hitCd: 0, bumpCd: 0, flash: 0 },
          { x: 444, y: 440, hp: 26, maxHp: 26, alive: true, respawnAt: 0, hitCd: 0, bumpCd: 0, flash: 0 },
          { x: 270, y: 640, hp: 30, maxHp: 30, alive: true, respawnAt: 0, hitCd: 0, bumpCd: 0, flash: 0 },
          { x: 128, y: 790, hp: 22, maxHp: 22, alive: true, respawnAt: 0, hitCd: 0, bumpCd: 0, flash: 0 },
          { x: 420, y: 840, hp: 22, maxHp: 22, alive: true, respawnAt: 0, hitCd: 0, bumpCd: 0, flash: 0 },
        ];
        break;
      case 'biomech':
        this.tumors = [
          { x: 110, y: 310, hp: 16, maxHp: 16, alive: true, regenAt: 0, fireCd: 2.2, nerve: false, bumpCd: 0, flash: 0, seed: 0.4 },
          { x: 432, y: 340, hp: 16, maxHp: 16, alive: true, regenAt: 0, fireCd: 3.1, nerve: false, bumpCd: 0, flash: 0, seed: 1.8 },
          { x: 270, y: 670, hp: 20, maxHp: 20, alive: true, regenAt: 0, fireCd: 2.7, nerve: false, bumpCd: 0, flash: 0, seed: 3.2 },
          { x: 270, y: 470, hp: 34, maxHp: 34, alive: true, regenAt: 0, fireCd: 0, nerve: true, bumpCd: 0, flash: 0, seed: 5.0 },
        ];
        this.sporeTimer = 2.0;
        break;
      case 'horizon':
        this.tideAt = now + 8000;
        this.tidePhase = 'idle';
        break;
      case 'matrix':
        this.matrixText = this.scene.add.text(GAME_WIDTH / 2, 118, '', {
          fontFamily: 'monospace', fontSize: '11px', fontStyle: 'bold', color: '#ffd24a',
          stroke: '#14041f', strokeThickness: 4,
        }).setOrigin(0.5).setDepth(DEPTH.BG_WEATHER + 7).setAlpha(0.9);
        this.matrixSub = this.scene.add.text(GAME_WIDTH / 2, 136, '', {
          fontFamily: 'monospace', fontSize: '9px', color: '#ff8ae8',
          stroke: '#14041f', strokeThickness: 3,
        }).setOrigin(0.5).setDepth(DEPTH.BG_WEATHER + 7).setAlpha(0.85);
        break;
    }
  }

  get currentStage(): GimmickStage | null {
    return this.stage;
  }

  /** 当前引力潮汐是否处于牵引生效期（供 Boss / HUD / QA 读取）。 */
  get gravityActive(): boolean {
    return this.stage === 'horizon' && this.tidePhase === 'active';
  }

  /** 当前声呐脉冲是否生效中。 */
  get sonarActive(): boolean {
    return this.stage === 'abyss' && this.scene.time.now < this.sonarUntil;
  }

  /** Boss 技能「墨雾」：短暂遮挡视野。 */
  triggerInkVeil(durationMs: number): void {
    if (this.stage !== 'abyss') return;
    const now = this.scene.time.now;
    this.inkUntil = Math.max(this.inkUntil, now + durationMs);
    this.scene.events.emit(EVENTS.TOAST, { text: translate('game.inkMist'), color: '#ff3898' });
  }

  /** 供 Boss「vortexSpiral」读取的奇点坐标。 */
  get singularityPos(): { x: number; y: number } {
    return { x: this.singularity.x, y: this.singularity.y };
  }

  update(time: number, delta: number, scrollDelta: number): void {
    const stage = this.stage;
    if (!stage) return;
    if (!this.gAdd || !this.gAdd.scene) this.ensureGfx();
    const gA = this.gAdd;
    const gN = this.gNorm;
    if (!gA || !gN) return;
    gA.clear();
    gN.clear();
    const dt = Math.min(0.05, delta / 1000);
    const sc = this.scene;
    const active = !sc.run.gameOver && !sc.stageClearActive && !sc.modalOpen;
    const player = sc.player;

    // 墨雾遮罩（abyss Boss 技能）—— 对所有关卡类型通用
    if (this.inkAlpha > 0.01 || time < this.inkUntil) {
      this.inkAlpha = time < this.inkUntil ? Math.min(0.62, this.inkAlpha + dt * 1.6) : Math.max(0, this.inkAlpha - dt * 0.9);
      gN.fillStyle(0x060a16, this.inkAlpha * 0.6);
      gN.fillCircle(sc.boss?.x ?? GAME_WIDTH / 2, (sc.boss?.y ?? 200) + 30, 290 + Math.sin(time * 0.004) * 18);
      gN.fillStyle(0x0a1020, this.inkAlpha * 0.35);
      gN.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);
    }

    switch (stage) {
      case 'autumn':
        this.updateAutumn(time, dt, scrollDelta, gA, gN, active);
        break;
      case 'abyss':
        this.updateAbyss(time, dt, gA, gN, active);
        break;
      case 'crystal':
        this.updateCrystal(time, dt, gA, gN, active);
        break;
      case 'biomech':
        this.updateBiomech(time, dt, gA, gN, active);
        break;
      case 'horizon':
        this.updateHorizon(time, dt, gA, gN, active, player.x, player.y);
        break;
      case 'matrix':
        this.updateMatrix(time, dt, gA, gN);
        break;
    }
  }

  /* ================================================================ */
  /*  03 绯红枫城                                                     */
  /* ================================================================ */

  private updateAutumn(time: number, dt: number, scrollDelta: number, gA: Phaser.GameObjects.Graphics, gN: Phaser.GameObjects.Graphics, active: boolean): void {
    const sc = this.scene;
    const p = sc.player;

    // ---- 斜飘红枫叶阵风 ----
    if (active && time >= this.nextGustAt && time >= this.gustUntil) {
      this.gustDir = Math.random() < 0.5 ? 1 : -1;
      this.gustUntil = time + 4200;
      this.nextGustAt = this.gustUntil + Phaser.Math.Between(9000, 13000);
      this.gustWarned = true;
      sc.events.emit(EVENTS.TOAST, {
        text: this.gustDir > 0 ? translate('game.mapleGustR') : translate('game.mapleGustL'),
        color: '#ffb347',
      });
      sc.fx.pulseRing(p.x, p.y, 0xffb347, 0.3, 2.6, 520, 0.55);
    }
    const gusting = time < this.gustUntil;
    if (gusting && active) {
      const push = this.gustDir * 62 * dt;
      p.x = clamp(p.x + push, 18, GAME_WIDTH - 18);
    }
    // 飘叶绘制
    const leafCount = gusting ? 34 : 12;
    for (let i = 0; i < leafCount; i++) {
      const speed = (gusting ? 1 : 0.3) * (0.7 + ((i * 37) % 10) / 14);
      const x = ((time * 0.00016 * speed * (gusting ? this.gustDir : 1) * (i % 2 ? 1 : -1) + i * 0.173) % 1 + 1) % 1 * (GAME_WIDTH + 80) - 40;
      const y = ((time * 0.00009 * (0.5 + (i % 5) * 0.2) + i * 0.271) % 1) * (GAME_HEIGHT + 60) - 30;
      const s = 4 + (i % 4) * 1.6;
      const rot = time * 0.003 * (i % 3 + 1) + i;
      gN.fillStyle(i % 3 === 0 ? 0xff8a4a : i % 3 === 1 ? 0xe03a2e : 0xffc857, gusting ? 0.72 : 0.42);
      gN.fillTriangle(x, y, x + Math.cos(rot) * s, y + Math.sin(rot) * s, x + Math.cos(rot + 1.2) * s * 0.7, y + Math.sin(rot + 1.2) * s * 0.7);
    }
    if (gusting) {
      gA.lineStyle(2, 0xffb347, 0.16);
      for (let k = 0; k < 5; k++) {
        const y = 140 + ((time * 0.09 + k * 170) % (GAME_HEIGHT - 200));
        gA.beginPath();
        gA.moveTo(0, y);
        gA.lineTo(GAME_WIDTH, y + this.gustDir * 34);
        gA.strokePath();
      }
    }

    // ---- 灯笼 + 爆破 ----
    for (const L of this.lanterns) {
      if (!L.alive) {
        if (time >= L.respawnAt) {
          L.alive = true;
          L.y = -24;
          L.x = Phaser.Math.Between(70, GAME_WIDTH - 70);
        }
        continue;
      }
      L.y += scrollDelta * 0.42;
      if (L.y > GAME_HEIGHT + 40) { L.y = -30; L.x = Phaser.Math.Between(70, GAME_WIDTH - 70); }
      const bob = Math.sin(time * 0.0024 + L.seed) * 6;
      const lx = L.x + bob;
      const ly = L.y;
      // warm point light halo + body
      gA.fillStyle(0xffc857, 0.14);
      gA.fillCircle(lx, ly, 44 + Math.sin(time * 0.006 + L.seed) * 5);
      gA.fillStyle(0xffe9a8, 0.5);
      gA.fillCircle(lx, ly, 15);
      gN.fillStyle(0xd93a2c, 0.95);
      gN.fillEllipse(lx, ly, 24, 30);
      gN.lineStyle(2, 0xffd24a, 0.9);
      gN.strokeEllipse(lx, ly, 24, 30);
      gN.fillStyle(0xffd24a, 0.95);
      gN.fillRect(lx - 8, ly - 19, 16, 4);
      gN.fillRect(lx - 8, ly + 15, 16, 4);
      gN.fillStyle(0xfff2c8, 0.9);
      gN.fillCircle(lx, ly, 4.5);
      if (!active) continue;
      // 玩家子弹命中 → 范围爆破
      const hits: { b: { x: number; y: number; deactivate: () => void } }[] = [];
      sc.playerBullets.forEachActive((b) => {
        if (Math.abs(b.x - lx) < 22 && Math.abs(b.y - ly) < 26) hits.push({ b });
      });
      if (hits.length > 0) {
        L.alive = false;
        L.respawnAt = time + 9000;
        for (const h of hits) h.b.deactivate();
        this.autumnBlast(lx, ly);
      }
    }
  }

  /** 火灯范围爆破：清弹 + 伤害范围内敌军 + 分值奖励。 */
  private autumnBlast(x: number, y: number): void {
    const sc = this.scene;
    const radius = 150;
    sc.fx.spawnExplosion(x, y, 1.7, false, 0xff8a3c);
    sc.fx.pulseRing(x, y, 0xffc857, 0.24, 3.4, 480, 0.95);
    sc.fx.shake(150, 0.008);
    sc.audio.playSfx('explosion');
    // clear enemy bullets in radius
    const bullets: { x: number; y: number; deactivate: () => void }[] = [];
    sc.enemyBullets.forEachActive((b) => {
      if (Math.hypot(b.x - x, b.y - y) <= radius) bullets.push(b);
    });
    for (const b of bullets) {
      b.deactivate();
      sc.fx.medalBurst(b.x, b.y, 1);
    }
    // damage enemies in radius
    const list = sc.enemies.getChildren();
    for (let i = 0; i < list.length; i++) {
      const e = list[i] as unknown as { active: boolean; x: number; y: number; takeDamage?: (n: number, hx?: number, hy?: number) => number };
      if (!e.active || typeof e.takeDamage !== 'function') continue;
      if (Math.hypot(e.x - x, e.y - y) <= radius) e.takeDamage(14, e.x, e.y);
    }
    const gain = sc.addScore(600, { useCombo: false, source: 'gimmick' });
    sc.fx.popupText(x, y - 26, translate('game.lanternBurst', { gain }), '#ffd76a', 17);
  }

  /* ================================================================ */
  /*  06 荧光深海海沟                                                 */
  /* ================================================================ */

  private updateAbyss(time: number, dt: number, gA: Phaser.GameObjects.Graphics, gN: Phaser.GameObjects.Graphics, active: boolean): void {
    const sc = this.scene;
    const p = sc.player;

    // ---- 声呐绿环脉冲（周期反隐）----
    if (active && time >= this.nextSonarAt) {
      this.nextSonarAt = time + 11000;
      this.sonarUntil = time + 3200;
      sc.events.emit(EVENTS.TOAST, { text: translate('game.sonarStart'), color: '#3dffb0' });
      const list = sc.enemies.getChildren();
      for (let i = 0; i < list.length; i++) {
        const e = list[i] as unknown as { active: boolean; kind?: string; revealFor?: (ms: number) => void };
        if (e.active && e.kind === 'stealth' && typeof e.revealFor === 'function') e.revealFor(3000);
      }
    }
    if (time < this.sonarUntil) {
      const t = 1 - (this.sonarUntil - time) / 3200;
      for (let k = 0; k < 3; k++) {
        const u = clamp(t * 1.3 - k * 0.16, 0, 1);
        if (u <= 0) continue;
        const rad = 24 + u * 620;
        const a = (1 - u) * 0.55;
        gA.lineStyle(5 - k, 0x3dffb0, a);
        gA.strokeCircle(p.x, p.y, rad);
        gA.lineStyle(1.5, 0xe8fff4, a * 0.8);
        gA.strokeCircle(p.x, p.y, rad * 0.9);
      }
    }

    // ---- 热泉气泡流 ----
    this.bubbleTimer -= dt;
    if (active && this.bubbleTimer <= 0) {
      this.bubbleTimer = 0.30;
      const vents = [86, 454];
      const vx = vents[Math.floor(Math.random() * vents.length)];
      this.bubbles.push({
        x: vx + Phaser.Math.Between(-16, 16),
        y: GAME_HEIGHT - 30,
        r: 5 + Math.random() * 9,
        vy: -(80 + Math.random() * 70),
        sway: 14 + Math.random() * 18,
        seed: Math.random() * 10,
      });
    }
    for (let i = this.bubbles.length - 1; i >= 0; i--) {
      const b = this.bubbles[i];
      b.y += b.vy * dt;
      b.x += Math.sin(time * 0.002 + b.seed) * b.sway * dt;
      if (b.y < -24) { this.bubbles.splice(i, 1); continue; }
      // draw
      gN.lineStyle(1.8, 0x9ff0ff, 0.7);
      gN.strokeCircle(b.x, b.y, b.r);
      gN.fillStyle(0x4fd8e8, 0.22);
      gN.fillCircle(b.x, b.y, b.r);
      gN.fillStyle(0xffffff, 0.7);
      gN.fillCircle(b.x - b.r * 0.3, b.y - b.r * 0.3, Math.max(1.2, b.r * 0.2));
      if (!active) continue;
      // light push on player
      const dxp = p.x - b.x;
      const dyp = p.y - b.y;
      const dp = Math.hypot(dxp, dyp);
      if (dp < b.r + 16) {
        const k = 1 - dp / (b.r + 16);
        p.x = clamp(p.x + Math.sign(dxp || 1) * 34 * k * dt * 6, 18, GAME_WIDTH - 18);
        p.y = clamp(p.y - 26 * k * dt * 6, 40, GAME_HEIGHT - 20);
      }
      // light push on enemy bullets
      sc.enemyBullets.forEachActive((eb) => {
        if (Math.abs(eb.x - b.x) < b.r + 12 && Math.abs(eb.y - b.y) < b.r + 12) {
          const body = eb.body as Phaser.Physics.Arcade.Body | null;
          if (body) body.velocity.x += (b.x - eb.x) * dt * 2.4;
        }
      });
    }
  }

  /* ================================================================ */
  /*  08 棱镜水晶矿洞                                                 */
  /* ================================================================ */

  private updateCrystal(time: number, dt: number, gA: Phaser.GameObjects.Graphics, gN: Phaser.GameObjects.Graphics, active: boolean): void {
    const sc = this.scene;
    const p = sc.player;
    for (const c of this.crystals) {
      c.hitCd = Math.max(0, c.hitCd - dt);
      c.bumpCd = Math.max(0, c.bumpCd - dt);
      c.flash = Math.max(0, c.flash - dt * 3);
      if (!c.alive) {
        if (time >= c.respawnAt) {
          c.alive = true;
          c.hp = c.maxHp;
          c.bumpCd = 0;
          sc.fx.pulseRing(c.x, c.y, 0x9a7bff, 0.2, 1.6, 420, 0.7);
        }
        continue;
      }
      // ---- draw crystal pillar ----
      const pulse = 0.75 + 0.25 * Math.sin(time * 0.004 + c.x);
      gA.fillStyle(0x9a7bff, 0.16 * pulse + c.flash * 0.4);
      gA.fillCircle(c.x, c.y, 46);
      gN.fillStyle(c.flash > 0.05 ? 0xffffff : 0xa8e8ff, 0.9);
      gN.fillTriangle(c.x, c.y - 38, c.x + 20, c.y - 4, c.x, c.y + 34);
      gN.fillTriangle(c.x, c.y - 38, c.x - 20, c.y - 4, c.x, c.y + 34);
      gN.lineStyle(2, 0x5a3cd8, 0.95);
      gN.strokeTriangle(c.x, c.y - 38, c.x + 20, c.y - 4, c.x, c.y + 34);
      gN.strokeTriangle(c.x, c.y - 38, c.x - 20, c.y - 4, c.x, c.y + 34);
      gN.lineStyle(1.2, 0xffffff, 0.7);
      gN.lineBetween(c.x, c.y - 34, c.x, c.y + 30);
      // hp pips
      const frac = clamp(c.hp / c.maxHp, 0, 1);
      gN.fillStyle(0x1a1038, 0.8);
      gN.fillRect(c.x - 18, c.y + 42, 36, 4);
      gN.fillStyle(frac > 0.5 ? 0x4aff6e : 0xffd24a, 0.95);
      gN.fillRect(c.x - 18, c.y + 42, 36 * frac, 4);
      if (!active) continue;

      // ---- 1) 我方子弹命中 ----
      // v3.6: EVERY weapon now damages the crystal (previously only blue
      // lasers registered — red spread / purple / missiles looked completely
      // dead against a 26 HP pillar with a visible HP bar). Blue lasers keep
      // their signature refraction split as a bonus on top of the damage.
      let directHits = 0;
      const blueHits: { x: number; y: number; damage: number; frame: string; dx: number; dy: number; deactivate: () => void }[] = [];
      sc.playerBullets.forEachActive((b) => {
        if (Math.hypot(b.x - c.x, b.y - c.y) >= 30) return;
        const isBlue = b.visualId === 'laser' || b.texture.key.toLowerCase().includes('laser') || b.texture.key === 'pb_blue';
        if (isBlue) {
          if (c.hitCd <= 0) {
            blueHits.push({
              x: b.x, y: b.y, damage: b.damage, frame: b.texture.key,
              dx: (b.body as Phaser.Physics.Arcade.Body | null)?.velocity.x ?? 0,
              dy: (b.body as Phaser.Physics.Arcade.Body | null)?.velocity.y ?? -600,
              deactivate: () => b.deactivate(),
            });
          }
          return;
        }
        // any non-refractive weapon: real damage + visible impact feedback
        directHits += 1;
        c.hp -= Math.max(1, b.damage * 0.7);
        c.flash = 1;
        b.deactivate();
        if (directHits <= 3) sc.fx.hitSpark(b.x, b.y, 0xa8e8ff, 2);
      });
      if (directHits > 0 && c.bumpCd <= 0) {
        c.bumpCd = 0.08;
        sc.audio.playSfx('hit');
      }
      if (blueHits.length > 0) {
        c.hitCd = 0.09;
        for (const h of blueHits) {
          h.deactivate();
          // split into two refracted blue beams
          for (const s of [-1, 1]) {
            const ang = (s < 0 ? -0.52 : 0.52) + (Math.random() - 0.5) * 0.12;
            const sp = 560;
            sc.playerBullets.spawn({
              owner: 'player', x: c.x + s * 10, y: c.y - 18,
              vx: Math.sin(ang) * sp, vy: -Math.cos(ang) * sp,
              damage: Math.max(1, h.damage * 0.75), frame: h.frame, radius: 6, visualId: 'laser',
            });
          }
          c.hp -= Math.max(1, h.damage * 0.55);
          c.flash = 1;
          this.refractFx.push({ x: c.x, y: c.y, a: -0.5, until: time + 130 }, { x: c.x, y: c.y, a: 0.5, until: time + 130 });
          sc.fx.hitSpark(c.x, c.y - 10, 0x7fe8ff, 3);
        }
      }
      if (c.hp <= 0) {
        this.shatterCrystal(c, time);
        continue;
      }

      // ---- 2) 敌方激光照射完好水晶 → 折反射弹幕 ----
      if (c.hitCd <= 0) {
        const beams = sc.getBeamHazards();
        for (const b of beams) {
          if (b.age < b.warnMs) continue;
          if (distToSegment(c.x, c.y, b.x1, b.y1, b.x2, b.y2) > 22 + b.width * 0.4) continue;
          c.hitCd = 0.42;
          c.hp -= 5;
          c.flash = 1;
          const base = (Math.atan2(sc.player.y - c.y, sc.player.x - c.x) * 180) / Math.PI;
          for (const off of [-18, 0, 18]) {
            sc.enemyShot(c.x, c.y, base + off, 205, false, { trailColor: 0x6fe8ff, trailMs: 60 });
          }
          this.refractFx.push({ x: c.x, y: c.y, a: base - 0.4, until: time + 150 }, { x: c.x, y: c.y, a: base + 0.4, until: time + 150 });
          sc.fx.hitSpark(c.x, c.y, 0x6fe8ff, 4);
          if (c.hp <= 0) this.shatterCrystal(c, time);
          break;
        }
        if (!c.alive) continue;
      }

      // ---- 3) 战机撞上水晶柱：实体推挤 + 碰撞反馈（不扣血，避免无预警致死）----
      if (!p.dead) {
        const pdx = p.x - c.x;
        const pdy = p.y - c.y;
        const pd = Math.hypot(pdx, pdy);
        const contact = 34;
        if (pd < contact) {
          const nx = pd > 0.01 ? pdx / pd : 0;
          const ny = pd > 0.01 ? pdy / pd : 1;
          p.x = clamp(c.x + nx * contact, 18, GAME_WIDTH - 18);
          p.y = clamp(c.y + ny * contact, playerCeilY(), playerFloorY());
          if (c.bumpCd <= 0) {
            c.bumpCd = 0.42;
            c.flash = 1;
            this.crystalBumps += 1;
            sc.fx.hitSpark(p.x, p.y, 0xa8e8ff, 6);
            sc.fx.pulseRing(c.x, c.y, 0x9a7bff, 0.16, 1.35, 260, 0.7);
            sc.audio.playSfx('iceCrack');
          } else {
            c.flash = Math.max(c.flash, 0.6);
          }
        }
      }
    }

    // 折射光路短线
    for (let i = this.refractFx.length - 1; i >= 0; i--) {
      const f = this.refractFx[i];
      if (time >= f.until) { this.refractFx.splice(i, 1); continue; }
      gA.lineStyle(3, 0x9ff0ff, 0.8);
      gA.lineBetween(f.x, f.y, f.x + Math.cos(f.a) * 64, f.y + Math.sin(f.a) * 64);
      gA.lineStyle(1.4, 0xffffff, 0.9);
      gA.lineBetween(f.x, f.y, f.x + Math.cos(f.a) * 44, f.y + Math.sin(f.a) * 44);
    }
  }

  /** 水晶爆碎：碎晶粒子 + 勋章掉落。 */
  private shatterCrystal(c: CrystalNode, time: number): void {
    const sc = this.scene;
    c.alive = false;
    c.respawnAt = time + 22000;
    sc.fx.spawnExplosion(c.x, c.y, 1.25, false, 0x9a7bff);
    sc.fx.pulseRing(c.x, c.y, 0x7fe8ff, 0.2, 2.8, 460, 0.9);
    sc.fx.hitSpark(c.x, c.y, 0xa8e8ff, 14);
    sc.fx.hitSpark(c.x, c.y - 10, 0xff8ae8, 8);
    sc.audio.playSfx('explosion');
    const drops = 4 + Math.floor(Math.random() * 3);
    for (let i = 0; i < drops; i++) {
      sc.pickups.spawn('MEDAL', clamp(c.x + Phaser.Math.Between(-30, 30), 24, GAME_WIDTH - 24), c.y + Phaser.Math.Between(-12, 14), {
        value: 200, launchVy: -170, fallSpeed: 130,
      });
    }
    const gain = sc.addScore(800, { useCombo: false, source: 'gimmick' });
    sc.fx.popupText(c.x, c.y - 30, translate('game.crystalMedal', { gain }), '#a8e8ff', 17);
  }

  /* ================================================================ */
  /*  13 异星生物机械巢穴                                             */
  /* ================================================================ */

  private updateBiomech(time: number, dt: number, gA: Phaser.GameObjects.Graphics, gN: Phaser.GameObjects.Graphics, active: boolean): void {
    const sc = this.scene;
    const p = sc.player;
    const nerve = this.tumors.find((t) => t.nerve);
    const nerveAlive = !!nerve && nerve.alive;

    // ---- 肉瘤炮台 ----
    for (const t of this.tumors) {
      t.flash = Math.max(0, t.flash - dt * 3);
      t.bumpCd = Math.max(0, t.bumpCd - dt);
      if (!t.alive) {
        if (!t.nerve && nerveAlive && t.regenAt > 0 && time >= t.regenAt) {
          t.alive = true;
          t.hp = t.maxHp;
          t.regenAt = 0;
          t.fireCd = 2.4;
          sc.fx.pulseRing(t.x, t.y, 0x92ff47, 0.2, 1.8, 460, 0.8);
          sc.fx.popupText(t.x, t.y - 26, translate('game.tumorRegen'), '#92ff47', 16);
        }
        continue;
      }
      // nerve links
      if (!t.nerve && nerve && nerve.alive) {
        gA.lineStyle(2, t.regenAt > 0 ? 0xff5a8a : 0x92ff47, 0.35 + 0.2 * Math.sin(time * 0.006 + t.seed));
        gA.lineBetween(t.x, t.y, nerve.x, nerve.y);
      }
      if (t.regenAt > 0) {
        // countdown ring while waiting to regenerate
        const left = clamp((t.regenAt - time) / 25000, 0, 1);
        gN.lineStyle(2, 0xff5a8a, 0.7);
        gN.beginPath();
        gN.arc(t.x, t.y, 26, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * left);
        gN.strokePath();
      }
      const pulse = 1 + 0.06 * Math.sin(time * 0.008 + t.seed);
      const baseCol = t.nerve ? 0x5ff0ff : 0xff6a9a;
      gA.fillStyle(baseCol, 0.2 + t.flash * 0.4);
      gA.fillCircle(t.x, t.y, 36 * pulse);
      gN.fillStyle(t.flash > 0.1 ? 0xffffff : t.nerve ? 0x2a9ab0 : 0xb03a6a, 0.95);
      gN.fillCircle(t.x, t.y, 22 * pulse);
      gN.lineStyle(2.4, t.nerve ? 0x5ff0ff : 0x92ff47, 0.95);
      gN.strokeCircle(t.x, t.y, 22 * pulse);
      gN.fillStyle(0xfff0c8, 0.9);
      gN.fillCircle(t.x, t.y, t.nerve ? 8 : 6);
      if (t.nerve) {
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * Math.PI * 2 + time * 0.001;
          gN.lineStyle(2, 0x5ff0ff, 0.8);
          gN.lineBetween(t.x + Math.cos(a) * 24, t.y + Math.sin(a) * 24, t.x + Math.cos(a) * 34, t.y + Math.sin(a) * 34);
        }
      }
      const frac = clamp(t.hp / t.maxHp, 0, 1);
      gN.fillStyle(0x0c1812, 0.8);
      gN.fillRect(t.x - 18, t.y + 28, 36, 4);
      gN.fillStyle(frac > 0.4 ? 0x92ff47 : 0xff5a6a, 0.95);
      gN.fillRect(t.x - 18, t.y + 28, 36 * frac, 4);
      if (!active) continue;

      // absorb player bullets
      const hits: { x: number; y: number; deactivate: () => void }[] = [];
      sc.playerBullets.forEachActive((b) => {
        if (Math.hypot(b.x - t.x, b.y - t.y) < 24 * pulse) hits.push({ x: b.x, y: b.y, deactivate: () => b.deactivate() });
      });
      if (hits.length > 0) {
        t.flash = 1;
        for (const h of hits) {
          h.deactivate();
          t.hp -= 1;
          if (Math.random() < 0.5) sc.fx.hitSpark(h.x, h.y, t.nerve ? 0x5ff0ff : 0x92ff47, 2);
        }
        if (t.hp <= 0) {
          t.alive = false;
          t.hp = 0;
          sc.fx.spawnExplosion(t.x, t.y, 1.1, false, t.nerve ? 0x5ff0ff : 0xff6a9a);
          sc.audio.playSfx('explosion');
          if (t.nerve) {
            // destroying the nerve node stops all regeneration
            for (const o of this.tumors) {
              if (!o.nerve && !o.alive) o.regenAt = 0;
            }
            sc.events.emit(EVENTS.TOAST, { text: translate('game.ganglionDown'), color: '#5ff0ff' });
            for (let i = 0; i < 4; i++) sc.pickups.spawn('MEDAL', t.x + Phaser.Math.Between(-26, 26), t.y, { value: 200, launchVy: -170, fallSpeed: 130 });
          } else {
            if (nerveAlive) {
              t.regenAt = time + 25000;
              sc.events.emit(EVENTS.TOAST, { text: translate('game.tumorDown'), color: '#ff8ab0' });
            }
            sc.pickups.spawn('MEDAL', t.x, t.y, { value: 200, launchVy: -160, fallSpeed: 130 });
          }
        }
      }

      // ---- 战机撞上肉瘤：实体推挤 + 碰撞反馈（不扣血）----
      if (!p.dead) {
        const pdx = p.x - t.x;
        const pdy = p.y - t.y;
        const pd = Math.hypot(pdx, pdy);
        const contact = 22 * pulse + 8;
        if (pd < contact) {
          const nx = pd > 0.01 ? pdx / pd : 0;
          const ny = pd > 0.01 ? pdy / pd : 1;
          p.x = clamp(t.x + nx * contact, 18, GAME_WIDTH - 18);
          p.y = clamp(t.y + ny * contact, playerCeilY(), playerFloorY());
          if (t.bumpCd <= 0) {
            t.bumpCd = 0.42;
            t.flash = 1;
            this.tumorBumps += 1;
            sc.fx.hitSpark(p.x, p.y, 0xff8ab0, 6);
            sc.fx.pulseRing(t.x, t.y, 0xff6a9a, 0.16, 1.35, 260, 0.7);
            sc.audio.playSfx('hit');
          } else {
            t.flash = Math.max(t.flash, 0.6);
          }
        }
      }

      // tumor fire (light aimed shots, respects enemy-bullet soft cap via enemyShot)
      if (t.fireCd > 0) {
        t.fireCd -= dt;
        if (t.fireCd <= 0) {
          t.fireCd = t.nerve ? 4.4 : 3.4;
          if (!sc.isBossEncounterActive() && sc.enemyBullets.countActive() < 260) {
            const base = (Math.atan2(p.y - t.y, p.x - t.x) * 180) / Math.PI;
            sc.enemyShot(t.x, t.y + 12, base, 172);
            if (t.nerve) {
              sc.enemyShot(t.x, t.y + 12, base - 22, 160);
              sc.enemyShot(t.x, t.y + 12, base + 22, 160);
            }
          }
        }
      }
    }

    // ---- 孢子囊 + 毒雾 ----
    this.sporeTimer -= dt;
    if (active && this.sporeTimer <= 0) {
      this.sporeTimer = 2.6;
      this.spores.push({ x: Phaser.Math.Between(40, GAME_WIDTH - 40), y: -24, vy: 52 + Math.random() * 30, sway: 22 + Math.random() * 18, seed: Math.random() * 10 });
    }
    for (let i = this.spores.length - 1; i >= 0; i--) {
      const s = this.spores[i];
      s.y += s.vy * dt;
      s.x += Math.sin(time * 0.0018 + s.seed) * s.sway * dt;
      if (s.y > GAME_HEIGHT + 30) { this.spores.splice(i, 1); continue; }
      gA.fillStyle(0x9dff6a, 0.2);
      gA.fillCircle(s.x, s.y, 26);
      gN.fillStyle(0xb8ff9a, 0.92);
      gN.fillCircle(s.x, s.y, 12);
      gN.lineStyle(2, 0x3a8a4a, 0.9);
      gN.strokeCircle(s.x, s.y, 12);
      gN.fillStyle(0x3a8a4a, 0.8);
      gN.fillCircle(s.x + 3, s.y - 2, 3);
      if (!active) continue;
      let popped = false;
      sc.playerBullets.forEachActive((b) => {
        if (popped) return;
        if (Math.hypot(b.x - s.x, b.y - s.y) < 15) {
          popped = true;
          b.deactivate();
        }
      });
      if (popped) {
        this.spores.splice(i, 1);
        this.mists.push({ x: s.x, y: s.y, r: 62, until: time + 6000, tickAt: 0 });
        sc.fx.hitSpark(s.x, s.y, 0x9dff6a, 6);
        sc.fx.pulseRing(s.x, s.y, 0x9dff6a, 0.2, 1.6, 420, 0.7);
      }
    }
    // poison mists
    for (let i = this.mists.length - 1; i >= 0; i--) {
      const m = this.mists[i];
      if (time >= m.until) { this.mists.splice(i, 1); continue; }
      const life = clamp((m.until - time) / 6000, 0, 1);
      gN.fillStyle(0x6aff5a, 0.14 * life + 0.05);
      gN.fillCircle(m.x, m.y, m.r);
      gN.lineStyle(2, 0x9dff6a, 0.4 * life);
      gN.strokeCircle(m.x, m.y, m.r);
      for (let k = 0; k < 4; k++) {
        const a = k * 1.57 + time * 0.001;
        gN.fillStyle(0xb8ff9a, 0.24 * life);
        gN.fillCircle(m.x + Math.cos(a) * m.r * 0.45, m.y + Math.sin(a) * m.r * 0.45, 10);
      }
      if (active && Math.hypot(p.x - m.x, p.y - m.y) < m.r - 6) {
        // slow poison: periodic damage tick (respects invincibility window)
        if (time >= m.tickAt) {
          m.tickAt = time + 850;
          if (!p.isInvincible(time) && !p.dead) {
            sc.fx.popupText(p.x, p.y - 40, translate('game.poisonMist'), '#9dff6a', 15);
            sc.hitPlayer();
          }
        }
      }
    }
  }

  /* ================================================================ */
  /*  14 戴森环 · 黑洞事件视界                                        */
  /* ================================================================ */

  private updateHorizon(time: number, dt: number, gA: Phaser.GameObjects.Graphics, gN: Phaser.GameObjects.Graphics, active: boolean, px: number, py: number): void {
    const sc = this.scene;
    this.singularity.x = GAME_WIDTH / 2 + Math.sin(time * 0.0004) * 36;
    this.singularity.y = 200 + Math.sin(time * 0.0006) * 16;
    const sx = this.singularity.x;
    const sy = this.singularity.y;

    // ---- 潮汐周期 ----
    if (active) {
      if (this.tidePhase === 'idle' && time >= this.tideAt) {
        this.tidePhase = 'warn';
        this.tideEndsAt = time + 2200;
        sc.events.emit(EVENTS.TOAST, { text: translate('game.tideWarn'), color: '#4ff3ff' });
        sc.audio.playSfx('warning');
      } else if (this.tidePhase === 'warn' && time >= this.tideEndsAt) {
        this.tidePhase = 'active';
        this.tideEndsAt = time + 5200;
        this.distortAt = 0;
        sc.fx.pulseRing(sx, sy, 0xffa040, 0.3, 3.2, 620, 0.8);
      } else if (this.tidePhase === 'active' && time >= this.tideEndsAt) {
        this.tidePhase = 'idle';
        this.tideAt = time + Phaser.Math.Between(13000, 17000);
        sc.cameras.main.setScroll(0, 0);
        sc.events.emit(EVENTS.TOAST, { text: translate('game.tideEnd'), color: '#9fe8ff' });
      }
    }

    // ---- 奇点 + 吸积盘绘制 ----
    const activeTide = this.tidePhase === 'active';
    gA.fillStyle(0xff9a3c, activeTide ? 0.22 : 0.12);
    gA.fillEllipse(sx, sy, 170, 52);
    gA.lineStyle(3, 0xffc070, activeTide ? 0.7 : 0.4);
    gA.strokeEllipse(sx, sy, 130, 38);
    gA.lineStyle(2, 0x6fe8ff, activeTide ? 0.7 : 0.35);
    gA.strokeEllipse(sx, sy, 156, 48);
    gN.fillStyle(0x03040c, 0.96);
    gN.fillCircle(sx, sy, 30);
    gN.lineStyle(2.5, 0x4ff3ff, activeTide ? 0.9 : 0.5);
    gN.strokeCircle(sx, sy, 33);
    // inward gravity streamlines
    const streams = activeTide ? 16 : 8;
    for (let i = 0; i < streams; i++) {
      const a = (i / streams) * Math.PI * 2 + time * 0.0008;
      const r0 = 90 + ((time * 0.05 + i * 43) % 190);
      const r1 = r0 - (activeTide ? 44 : 22);
      gA.lineStyle(1.6, activeTide ? 0xffb060 : 0x6f9ac8, activeTide ? 0.5 : 0.25);
      gA.lineBetween(sx + Math.cos(a) * r0, sy + Math.sin(a) * r0 * 0.8, sx + Math.cos(a + 0.2) * r1, sy + Math.sin(a + 0.2) * r1 * 0.8);
    }

    if (this.tidePhase === 'warn') {
      const left = clamp(this.tideEndsAt - time, 0, 2200) / 2200;
      gN.lineStyle(3, 0xffa040, 0.85);
      gN.beginPath();
      gN.arc(sx, sy, 58 + (1 - left) * 48, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - left));
      gN.strokePath();
      return;
    }
    if (!activeTide || !active) return;

    // ---- 牵引：战机向奇点轻微偏弧 ----
    const p = sc.player;
    const pdx = sx - px;
    const pdy = sy - py;
    const pd = Math.hypot(pdx, pdy) || 1;
    const pull = 34 * clamp(pd / 420, 0.35, 1.2);
    p.x = clamp(p.x + (pdx / pd) * pull * dt, 18, GAME_WIDTH - 18);
    p.y = clamp(p.y + (pdy / pd) * pull * 0.55 * dt, 40, GAME_HEIGHT - 20);

    // ---- 牵引：敌弹向奇点偏弧 ----
    sc.enemyBullets.forEachActive((b) => {
      const dx = sx - b.x;
      const dy = sy - b.y;
      const d = Math.hypot(dx, dy) || 1;
      if (d > 560) return;
      const acc = 86 * clamp(1 - d / 560, 0.2, 1);
      const body = b.body as Phaser.Physics.Arcade.Body | null;
      if (body) {
        body.velocity.x += (dx / d) * acc * dt;
        body.velocity.y += (dy / d) * acc * dt;
      }
    });

    // ---- 吸积盘 Displacement 微扭曲（轻微镜头偏移 + 冲击波微扰）----
    const wob = time * 0.0018;
    sc.cameras.main.setScroll(Math.sin(wob) * 2.4, Math.cos(wob * 0.83) * 1.6);
    if (time >= this.distortAt) {
      this.distortAt = time + 950;
      sc.postFx?.triggerShock(0.008, 280);
    }
  }

  /* ================================================================ */
  /*  15 AI 导演矩阵空间                                              */
  /* ================================================================ */

  private updateMatrix(time: number, dt: number, gA: Phaser.GameObjects.Graphics, gN: Phaser.GameObjects.Graphics): void {
    void dt;
    // ---- 动态数据流线框层 ----
    const gridT = time * 0.001;
    gN.lineStyle(1, 0xff3bd4, 0.10);
    for (let i = 0; i < 8; i++) {
      const y = ((i * 128 + gridT * 26) % (GAME_HEIGHT + 80)) - 40;
      gN.lineBetween(0, y, GAME_WIDTH, y);
    }
    for (let i = 0; i <= 6; i++) {
      const x = (i / 6) * GAME_WIDTH;
      gN.lineStyle(1, 0x5fe8ff, 0.07);
      gN.lineBetween(x, 0, GAME_WIDTH / 2 + (x - GAME_WIDTH / 2) * 1.2, GAME_HEIGHT);
    }
    const cols = 10;
    for (let i = 0; i < cols; i++) {
      const x = 26 + i * ((GAME_WIDTH - 52) / (cols - 1));
      const speed = 0.07 + ((i * 37) % 10) * 0.012;
      const len = 4 + (i % 4);
      const y0 = ((time * speed + i * 173) % (GAME_HEIGHT + 180)) - 60;
      for (let k = 0; k < len; k++) {
        const y = y0 - k * 20;
        if (y < 0 || y > GAME_HEIGHT) continue;
        const a = (k === 0 ? 0.52 : 0.3 - k * 0.05);
        gN.fillStyle(k === 0 ? 0xffffff : i % 2 === 0 ? 0xff3bd4 : 0x5fe8ff, a);
        gN.fillRect(x - 6, y, 12, 10);
        gN.fillStyle(0x0a0418, 0.75);
        gN.fillRect(x - 3, y + 3, 6, 4);
      }
    }
    // rotating wireframe hexagon emblem behind projection
    gN.lineStyle(1.6, 0xffd24a, 0.22);
    gN.beginPath();
    for (let k = 0; k <= 6; k++) {
      const a = (k / 6) * Math.PI * 2 + time * 0.0004;
      const x = GAME_WIDTH / 2 + Math.cos(a) * 58;
      const y = 128 + Math.sin(a) * 26;
      if (k === 0) gN.moveTo(x, y); else gN.lineTo(x, y);
    }
    gN.strokePath();

    // ---- 实时投影 GEN #N / EVO / RANK ----
    if (this.matrixText && this.matrixSub) {
      const gen = aiDirector.profile.generation;
      const evo = aiDirector.evoLabel;
      const rank = aiDirector.scoreRank;
      const wp = aiDirector.weaponPreference;
      const fav = wp.red >= wp.blue && wp.red >= wp.purple ? 'RED' : wp.blue >= wp.purple ? 'BLUE' : 'PURPLE';
      const sig = `${gen}|${evo}|${rank}|${fav}`;
      if (sig !== this.matrixSig) {
        this.matrixSig = sig;
        this.matrixText.setText(`GEN #${gen}  ·  ${evo}  ·  RANK ${rank}`);
        this.matrixSub.setText(`AI DIRECTOR PROFILE // FAV WEAPON: ${fav}  //  COMBAT LOOP ACTIVE`);
      }
      const blink = 0.72 + 0.28 * Math.sin(time * 0.006);
      this.matrixText.setAlpha(blink);
      this.matrixSub.setAlpha(0.6 + 0.3 * Math.sin(time * 0.004 + 1));
    }
  }

  /* ================================================================ */

  /** QA / diagnostics snapshot. */
  debugState(): Record<string, unknown> {
    const now = this.scene?.time?.now ?? 0;
    return {
      stage: this.stage,
      lanternsAlive: this.lanterns.filter((l) => l.alive).length,
      gusting: now < this.gustUntil,
      bubbles: this.bubbles.length,
      sonar: now < this.sonarUntil,
      crystalsAlive: this.crystals.filter((c) => c.alive).length,
      crystalHp: this.crystals.map((c) => (c.alive ? Math.max(0, Math.round(c.hp)) : 0)),
      crystalBumps: this.crystalBumps,
      tumorBumps: this.tumorBumps,
      tumorsAlive: this.tumors.filter((t) => t.alive).length,
      mists: this.mists.length,
      tide: this.tidePhase,
      ink: now < this.inkUntil,
      matrixText: this.matrixText?.text ?? null,
    };
  }

  destroy(): void {
    this.clearStageState();
    if (this.gAdd && this.gAdd.scene) this.gAdd.destroy();
    if (this.gNorm && this.gNorm.scene) this.gNorm.destroy();
    this.gAdd = null;
    this.gNorm = null;
  }
}
