import Phaser from 'phaser';
import { DEPTH, GAME_HEIGHT, GAME_WIDTH, clamp } from '../../constants';
import type { MapVisualEventType, StageThemeConfig } from '../../config/stages/types';
import { quality } from '../Quality';

interface ScheduledVisualEvent {
  atMs: number;
  type: MapVisualEventType;
  durationMs: number;
  x?: number;
  fired: boolean;
}

interface ActiveVisualEvent {
  type: MapVisualEventType;
  elapsed: number;
  duration: number;
  x: number;
}

const TAU = Math.PI * 2;

function hash(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * L5 decorative map-event director.
 *
 * Completely isolated from StageDirector / bullet patterns / physics: it never
 * spawns enemies, bullets, hitboxes or collision bodies. All it owns is one
 * pooled Graphics object that renders non-gameplay ambient events for all nine
 * stages, driven by stage elapsed time.
 *
 * Decorative detail scales down with quality tier and runtime frame budget, and
 * the saver tier renders none of it so readability never regresses.
 */
export class EnvironmentDirector {
  private scene: Phaser.Scene;
  private gfx: Phaser.GameObjects.Graphics | null = null;
  private events: ScheduledVisualEvent[] = [];
  private active: ActiveVisualEvent | null = null;
  private budget = 1;

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
  }

  private ensureGfx(): Phaser.GameObjects.Graphics | null {
    if (this.gfx && this.gfx.scene) return this.gfx;
    this.gfx = this.scene.add
      .graphics()
      .setDepth(DEPTH.BG_WEATHER - 1)
      .setBlendMode(Phaser.BlendModes.ADD);
    return this.gfx;
  }

  /** Runtime performance budget (1 = full, 0.5 = reduced, 0 = minimal). */
  setBudget(scale: number): void {
    this.budget = clamp(scale, 0, 1);
  }

  setStage(theme: StageThemeConfig): void {
    this.active = null;
    this.events = (theme.mapEvents ?? [])
      .map((e) => ({
        atMs: e.atMs,
        type: e.type,
        durationMs: e.durationMs ?? 4000,
        x: e.x,
        fired: false,
      }))
      .sort((a, b) => a.atMs - b.atMs);
    if (this.gfx) this.gfx.clear();
  }

  /** Manual trigger for QA / scripted cinematic moments. */
  trigger(type: MapVisualEventType, durationMs = 4000, x = GAME_WIDTH / 2): void {
    if (quality.tier === 'saver') return;
    this.active = { type, elapsed: 0, duration: Math.max(300, durationMs), x };
  }

  update(stageElapsedMs: number, _scrollDelta: number, delta: number): void {
    if (quality.tier === 'saver' || this.budget <= 0.02) {
      if (this.gfx) this.gfx.clear();
      return;
    }
    for (let i = 0; i < this.events.length; i++) {
      const ev = this.events[i];
      if (!ev.fired && stageElapsedMs >= ev.atMs) {
        ev.fired = true;
        this.trigger(ev.type, ev.durationMs, ev.x ?? GAME_WIDTH / 2);
      }
    }
    const a = this.active;
    if (!a) {
      if (this.gfx) this.gfx.clear();
      return;
    }
    a.elapsed += delta;
    if (a.elapsed >= a.duration) {
      this.active = null;
      if (this.gfx) this.gfx.clear();
      return;
    }
    const g = this.ensureGfx();
    if (!g) return;
    g.clear();
    const t = a.elapsed / a.duration;
    const env = Math.sin(Math.PI * t);
    const detail = this.budget * (quality.tier === 'flagship' ? 1 : 0.65);
    this.draw(g, a.type, t, a.elapsed, env, detail, a.x);
  }

  private draw(g: Phaser.GameObjects.Graphics, type: MapVisualEventType, t: number, elapsed: number, env: number, detail: number, x: number): void {
    switch (type) {
      case 'sandWall':
        this.drawCurtain(g, t, env, detail, 0xffd9a0, 0xd9823c, 0.12, 26);
        break;
      case 'heatHaze':
        this.drawHeatHaze(g, elapsed, env, detail, 0xffb96a, 0.045);
        break;
      case 'debrisSweep':
        this.drawDebrisSweep(g, t, env, detail, 0xffc98c, 0x6a3a28);
        break;
      case 'dustDevil':
        this.drawDustDevil(g, elapsed, env, detail, x, 0xffcf90);
        break;
      case 'canopySweep':
        this.drawCurtain(g, t, env, detail, 0x7cffb0, 0x1f7a52, 0.075, 34);
        this.drawDebrisSweep(g, t, env * 0.8, detail * 0.7, 0x9cff8a, 0x2e6a3a);
        break;
      case 'waterfallMist':
        this.drawMistColumns(g, elapsed, env, detail, 0xc8fff4);
        break;
      case 'radarSweep':
        this.drawSweepBeam(g, elapsed, env, detail, 0xffc857, 0xff6a3c);
        break;
      case 'distantDetonation':
        this.drawDistantDetonation(g, t, env, detail, x);
        break;
      case 'waveSurge':
        this.drawCurtain(g, t, env, detail, 0xd8f4ff, 0x3d8ec8, 0.13, 42);
        break;
      case 'seaLightning':
        this.drawSeaLightning(g, elapsed, env, detail);
        break;
      case 'iceFracture':
        this.drawIceFracture(g, t, env, detail, x);
        break;
      case 'whiteoutGust':
        this.drawCurtain(g, t, env, detail, 0xffffff, 0xa8d8f0, 0.11, 18);
        break;
      case 'lavaPlume':
        this.drawLavaPlume(g, t, env, detail, x);
        break;
      case 'emberSurge':
        this.drawEmberSurge(g, t, env, detail);
        break;
      case 'holoFlicker':
        this.drawHoloFlicker(g, elapsed, env, detail);
        break;
      case 'droneFlyby':
        this.drawDroneFlyby(g, t, env, detail);
        break;
      case 'meteorFlyby':
        this.drawMeteorFlyby(g, t, env, detail);
        break;
      case 'nebulaPulse':
        this.drawNebulaPulse(g, t, env, detail);
        break;
      case 'energyRingBoot':
        this.drawEnergyRingBoot(g, t, env, detail);
        break;
      case 'goldCloudSwell':
        this.drawCurtain(g, t, env, detail, 0xfff0b8, 0xffc857, 0.1, 30);
        this.drawSunbeams(g, elapsed, env, detail);
        break;
      case 'mapleGust':
        this.drawMapleGust(g, t, elapsed, env, detail);
        break;
      case 'lanternGlow':
        this.drawLanternGlow(g, elapsed, env, detail, x);
        break;
      case 'sonarPulse':
        this.drawSonarPulse(g, t, env, detail);
        break;
      case 'prismShimmer':
        this.drawPrismShimmer(g, elapsed, env, detail);
        break;
      case 'sporeDrift':
        this.drawSporeDrift(g, t, elapsed, env, detail);
        break;
      case 'tidalPull':
        this.drawTidalPull(g, t, elapsed, env, detail);
        break;
      case 'dataStream':
        this.drawDataStream(g, t, elapsed, env, detail);
        break;
    }
  }

  /** 绯红枫城：斜向横扫的红枫叶阵风（纯装饰，低透明度不遮敌弹）。 */
  private drawMapleGust(g: Phaser.GameObjects.Graphics, t: number, elapsed: number, env: number, detail: number): void {
    const count = Math.round((detail >= 0.5 ? 26 : 12) * env);
    for (let i = 0; i < count; i++) {
      const sp = 0.7 + hash(i * 7.1) * 0.6;
      const x = ((GAME_WIDTH + 160) * (t * sp + hash(i * 3.3))) % (GAME_WIDTH + 160) - 80;
      const y = (hash(i * 11.7) * GAME_HEIGHT + elapsed * 0.12 * (0.6 + hash(i * 5.1))) % GAME_HEIGHT;
      const sz = 4 + hash(i * 2.9) * 5;
      const rot = elapsed * 0.006 + i;
      g.fillStyle(i % 3 === 0 ? 0xffb347 : i % 3 === 1 ? 0xff6a3c : 0xd93b3b, env * 0.42 * detail);
      for (let k = -1; k <= 1; k++) {
        const a = rot + k * 0.7;
        g.fillTriangle(x, y, x + Math.cos(a) * sz, y + Math.sin(a) * sz, x + Math.cos(a + 1.2) * sz * 0.7, y + Math.sin(a + 1.2) * sz * 0.7);
      }
      if (detail >= 0.5 && i % 4 === 0) {
        g.lineStyle(1.4, 0xffc890, env * 0.18 * detail);
        g.lineBetween(x - 26, y - 8, x + 22, y + 8);
      }
    }
  }

  /** 暖金灯笼微光（环境层叠加的柔和光晕）。 */
  private drawLanternGlow(g: Phaser.GameObjects.Graphics, elapsed: number, env: number, detail: number, x: number): void {
    for (let i = 0; i < 6; i++) {
      const lx = 60 + i * 84 + Math.sin(elapsed * 0.001 + i) * 16;
      const ly = 200 + ((i * 173) % 560) + Math.sin(elapsed * 0.0016 + i * 2) * 20;
      const r = 26 + Math.sin(elapsed * 0.005 + i) * 6;
      g.fillStyle(0xffc857, env * 0.1 * detail);
      g.fillCircle(lx, ly, r);
      g.fillStyle(0xfff0b8, env * 0.16 * detail);
      g.fillCircle(lx, ly, r * 0.42);
    }
    g.fillStyle(0xffb347, env * 0.05 * detail);
    g.fillCircle(clamp(x, 80, GAME_WIDTH - 80), 300, 150);
  }

  /** 荧光深海：向外扩散的声呐绿环脉冲。 */
  private drawSonarPulse(g: Phaser.GameObjects.Graphics, t: number, env: number, detail: number): void {
    const cx = GAME_WIDTH / 2;
    const cy = GAME_HEIGHT * 0.56;
    for (let k = 0; k < 3; k++) {
      const u = clamp(t * 1.3 - k * 0.18, 0, 1);
      if (u <= 0) continue;
      const rad = 30 + u * 560;
      const alpha = (1 - u) * env * 0.42 * detail;
      g.lineStyle(5 - k, 0x3dffb0, alpha);
      g.strokeCircle(cx, cy, rad);
      g.lineStyle(1.6, 0xd8fff0, alpha * 0.8);
      g.strokeCircle(cx, cy, rad * 0.92);
      if (detail >= 0.5) {
        g.lineStyle(1.2, 0x3dffb0, alpha * 0.4);
        for (let a = 0; a < 12; a++) {
          const ang = (a / 12) * TAU + t * 0.6;
          g.lineBetween(cx + Math.cos(ang) * rad, cy + Math.sin(ang) * rad, cx + Math.cos(ang) * (rad + 16), cy + Math.sin(ang) * (rad + 16));
        }
      }
    }
    g.fillStyle(0x3dffb0, env * 0.06 * detail);
    g.fillCircle(cx, cy, 40);
  }

  /** 棱镜水晶：矿洞内七彩折射光斑巡游。 */
  private drawPrismShimmer(g: Phaser.GameObjects.Graphics, elapsed: number, env: number, detail: number): void {
    for (let i = 0; i < 7; i++) {
      const x = 50 + i * 74 + Math.sin(elapsed * 0.0012 + i * 1.7) * 26;
      const y = 160 + ((i * 211 + elapsed * 0.04) % 640);
      const col = [0x9a7bff, 0x5fe8ff, 0xff7ad9, 0x7dffcf][i % 4];
      g.fillStyle(col, env * 0.07 * detail);
      g.fillTriangle(x, y - 34, x + 22, y + 22, x - 22, y + 22);
      if (detail >= 0.5) {
        g.lineStyle(1.4, 0xffffff, env * 0.18 * detail);
        g.lineBetween(x, y - 34, x, y + 22);
      }
    }
  }

  /** 生物机械巢穴：漂浮孢子与黏液丝。 */
  private drawSporeDrift(g: Phaser.GameObjects.Graphics, t: number, elapsed: number, env: number, detail: number): void {
    const count = Math.round((detail >= 0.5 ? 20 : 9) * env);
    for (let i = 0; i < count; i++) {
      const x = (hash(i * 9.3) * GAME_WIDTH + Math.sin(elapsed * 0.0011 + i) * 30 + t * 40) % GAME_WIDTH;
      const y = (hash(i * 4.7) * GAME_HEIGHT - elapsed * 0.045 * (0.6 + hash(i * 2.1))) % (GAME_HEIGHT + 40);
      const yy = y < -20 ? y + GAME_HEIGHT + 40 : y;
      const r = 3 + hash(i * 6.1) * 5;
      g.fillStyle(i % 2 ? 0x9dff6a : 0x5ff0c0, env * 0.3 * detail);
      g.fillCircle(x, yy, r);
      g.fillStyle(0xe8ffe0, env * 0.3 * detail);
      g.fillCircle(x - r * 0.3, yy - r * 0.3, r * 0.35);
    }
  }

  /** 黑洞事件视界：奇点引力透镜弧光。 */
  private drawTidalPull(g: Phaser.GameObjects.Graphics, t: number, elapsed: number, env: number, detail: number): void {
    const cx = GAME_WIDTH / 2;
    const cy = GAME_HEIGHT * 0.34;
    for (let k = 0; k < 3; k++) {
      const rad = 90 + k * 46 + Math.sin(elapsed * 0.002 + k) * 8;
      g.lineStyle(2.4, k === 0 ? 0xffa040 : 0x6fe8ff, env * (0.2 - k * 0.04) * detail);
      g.beginPath();
      g.arc(cx, cy, rad, Math.PI * 0.15 + t * 0.8, Math.PI * 1.15 + t * 0.8);
      g.strokePath();
    }
    // 向奇点汇聚的引力流线
    const lines = detail >= 0.5 ? 14 : 7;
    for (let i = 0; i < lines; i++) {
      const a = (i / lines) * TAU + elapsed * 0.0006;
      const r0 = 420 - ((elapsed * 0.18 + i * 37) % 240);
      const r1 = r0 - 46;
      g.lineStyle(1.6, 0x9fe8ff, env * 0.2 * detail);
      g.lineBetween(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0 * 1.15, cx + Math.cos(a + 0.16) * r1, cy + Math.sin(a + 0.16) * r1 * 1.15);
    }
  }

  /** AI 导演矩阵空间：自上而下的数据流与线框闪格。 */
  private drawDataStream(g: Phaser.GameObjects.Graphics, t: number, elapsed: number, env: number, detail: number): void {
    const cols = detail >= 0.5 ? 16 : 8;
    for (let i = 0; i < cols; i++) {
      const x = 16 + i * (GAME_WIDTH - 32) / (cols - 1);
      const speed = 0.12 + hash(i * 3.7) * 0.16;
      const len = 5 + Math.floor(hash(i * 5.3) * 5);
      const y0 = ((elapsed * speed + hash(i * 8.9) * GAME_HEIGHT) % (GAME_HEIGHT + 200)) - 160;
      for (let k = 0; k < len; k++) {
        const y = y0 - k * 26;
        if (y < -10 || y > GAME_HEIGHT) continue;
        const a = env * (k === 0 ? 0.5 : 0.32 - k * 0.035) * detail;
        g.fillStyle(k === 0 ? 0xffffff : i % 3 === 0 ? 0xffd24a : i % 3 === 1 ? 0xff3bd4 : 0x5fe8ff, Math.max(0, a));
        g.fillRect(x - 7, y, 14, 14);
        g.fillStyle(0x0a0418, Math.max(0, a) * 0.8);
        g.fillRect(x - 3, y + 4, 6, 6);
      }
    }
    if (detail >= 0.5) {
      for (let i = 0; i < 4; i++) {
        const y = 120 + ((i * 230 + elapsed * 0.06) % 760);
        g.lineStyle(1.6, i % 2 ? 0xff3bd4 : 0x5fe8ff, env * 0.2 * detail);
        g.strokeRect(30 + (i % 2) * 380, y, 100, 26);
      }
    }
  }

  /** Shared sweeping translucent curtain (sand wall, wave surge, whiteout, canopy, gold cloud). */
  private drawCurtain(g: Phaser.GameObjects.Graphics, t: number, env: number, detail: number, rim: number, body: number, alpha: number, amp: number): void {
    const leadX = GAME_WIDTH + 80 - (GAME_WIDTH + 220) * t;
    const H = GAME_HEIGHT;
    for (let k = 0; k < 4; k++) {
      const x = leadX + k * 58;
      if (x < -140 || x > GAME_WIDTH + 140) continue;
      const a = env * (alpha - k * alpha * 0.16) * detail;
      g.fillStyle(k === 0 ? rim : body, a);
      g.beginPath();
      g.moveTo(x - 90, -20);
      g.lineTo(x + 20, -20);
      for (let y = 0; y <= H + 40; y += 80) {
        g.lineTo(x + 20 + Math.sin(y * 0.011 + k * 1.4) * amp, y);
      }
      g.lineTo(x - 90 + Math.sin(H * 0.011 + k) * amp * 0.7, H + 40);
      g.closePath();
      g.fillPath();
    }
    if (detail >= 0.4) {
      g.lineStyle(2, rim, env * 0.22 * detail);
      g.beginPath();
      for (let y = 0; y <= H; y += 48) {
        const x = leadX + 22 + Math.sin(y * 0.011) * amp;
        if (y === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.strokePath();
    }
  }

  private drawHeatHaze(g: Phaser.GameObjects.Graphics, elapsed: number, env: number, detail: number, color: number, alpha: number): void {
    const bands = detail >= 0.5 ? 9 : 5;
    for (let i = 0; i < bands; i++) {
      const baseY = ((i / bands) * GAME_HEIGHT + elapsed * 0.055) % (GAME_HEIGHT + 80) - 40;
      g.lineStyle(10 + (i % 3) * 6, color, env * alpha * detail);
      g.beginPath();
      for (let x = 0; x <= GAME_WIDTH; x += 45) {
        const y = baseY + Math.sin(x * 0.02 + elapsed * 0.003 + i) * 12;
        if (x === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.strokePath();
    }
  }

  private drawDebrisSweep(g: Phaser.GameObjects.Graphics, t: number, env: number, detail: number, streak: number, shard: number): void {
    const count = Math.round((detail >= 0.5 ? 12 : 6) * env);
    for (let i = 0; i < count; i++) {
      const seed = i * 37.3;
      const x = GAME_WIDTH + 60 - (GAME_WIDTH + 180) * clamp(t * (0.85 + (i % 3) * 0.15), 0, 1);
      const top = i % 2 === 0;
      const y = top ? 20 + (seed % 110) : GAME_HEIGHT - 30 - (seed % 120);
      const len = 28 + (seed % 40);
      g.lineStyle(2 + (i % 3), streak, env * 0.20 * detail);
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + len, y + (top ? 6 : -6));
      g.strokePath();
      if (detail >= 0.5 && i % 3 === 0) {
        g.fillStyle(shard, env * 0.32 * detail);
        g.fillTriangle(x, y - 4, x + 9, y + 1, x + 2, y + 5);
      }
    }
  }

  private drawDustDevil(g: Phaser.GameObjects.Graphics, elapsed: number, env: number, detail: number, startX: number, color: number): void {
    const cx = ((startX - elapsed * 0.07) % (GAME_WIDTH + 140) + (GAME_WIDTH + 140)) % (GAME_WIDTH + 140) - 70;
    const cy = GAME_HEIGHT * 0.62;
    const spins = detail >= 0.5 ? 4 : 2;
    for (let k = 0; k < spins; k++) {
      const phase = elapsed * 0.004 + k * (TAU / spins);
      const y0 = cy + 70 - k * 38;
      g.lineStyle(2.4, color, env * 0.18 * detail);
      g.beginPath();
      for (let s = 0; s <= 14; s++) {
        const u = s / 14;
        const a = phase + u * Math.PI * 3;
        const rad = 10 + u * 34;
        const x = cx + Math.cos(a) * rad;
        const y = y0 - u * 36;
        if (s === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.strokePath();
    }
    g.fillStyle(color, env * 0.10 * detail);
    g.fillEllipse(cx, cy + 76, 96, 18);
  }

  /** Jungle waterfall spray: two vertical luminous mist curtains near the edges. */
  private drawMistColumns(g: Phaser.GameObjects.Graphics, elapsed: number, env: number, detail: number, color: number): void {
    for (const cx of [78, GAME_WIDTH - 78]) {
      for (let k = 0; k < 4; k++) {
        g.fillStyle(color, env * (0.055 - k * 0.008) * detail);
        g.fillEllipse(cx + Math.sin(elapsed * 0.002 + k) * 18, 180 + k * 210, 90 + k * 26, 220);
      }
      const drops = detail >= 0.5 ? 9 : 4;
      for (let i = 0; i < drops; i++) {
        const y = ((elapsed * 0.42 + i * 130) % (GAME_HEIGHT + 80)) - 40;
        g.fillStyle(0xffffff, env * 0.22 * detail);
        g.fillCircle(cx + (hash(i * 17 + k_of(elapsed)) - 0.5) * 70, y, 2 + (i % 3));
      }
    }
  }

  /** Military base rotating radar / searchlight cone. */
  private drawSweepBeam(g: Phaser.GameObjects.Graphics, elapsed: number, env: number, detail: number, core: number, edge: number): void {
    const ox = GAME_WIDTH / 2;
    const oy = GAME_HEIGHT + 40;
    const ang = -Math.PI / 2 + Math.sin(elapsed * 0.0011) * 0.62;
    const len = 1080;
    const half = 0.085;
    g.fillStyle(edge, env * 0.075 * detail);
    g.beginPath();
    g.moveTo(ox, oy);
    g.lineTo(ox + Math.cos(ang - half) * len, oy + Math.sin(ang - half) * len);
    g.lineTo(ox + Math.cos(ang + half) * len, oy + Math.sin(ang + half) * len);
    g.closePath();
    g.fillPath();
    g.lineStyle(2.5, core, env * 0.22 * detail);
    g.beginPath();
    g.moveTo(ox, oy);
    g.lineTo(ox + Math.cos(ang) * len, oy + Math.sin(ang) * len);
    g.strokePath();
  }

  /** Distant facility blast: warm flash + shock arc near a side margin. */
  private drawDistantDetonation(g: Phaser.GameObjects.Graphics, t: number, env: number, detail: number, x: number): void {
    if (t > 0.55) return;
    const cx = clamp(x, 90, GAME_WIDTH - 90);
    const cy = GAME_HEIGHT * 0.48;
    const k = 1 - t / 0.55;
    g.fillStyle(0xff8a3c, env * k * 0.22 * detail);
    g.fillCircle(cx, cy, 32 + 90 * (1 - k));
    g.fillStyle(0xfff0b8, env * k * 0.3 * detail);
    g.fillCircle(cx, cy, 14 + 30 * (1 - k));
    g.lineStyle(3, 0xffd27a, env * k * 0.4 * detail);
    g.strokeCircle(cx, cy, 24 + 150 * (1 - k));
  }

  /** Storm sea: jagged horizontal lightning reflection across the lower water. */
  private drawSeaLightning(g: Phaser.GameObjects.Graphics, elapsed: number, env: number, detail: number): void {
    const bucket = Math.floor(elapsed / 90);
    for (let row = 0; row < 5; row++) {
      const y = GAME_HEIGHT * 0.52 + row * 82;
      g.lineStyle(2 + (row % 2), row < 2 ? 0xe8f8ff : 0x6fb8ff, env * (0.24 - row * 0.03) * detail);
      g.beginPath();
      for (let k = 0; k <= 10; k++) {
        const x = (k / 10) * GAME_WIDTH;
        const jitter = (hash(bucket * 13 + row * 7 + k) - 0.5) * (18 + row * 7);
        if (k === 0) g.moveTo(x, y + jitter);
        else g.lineTo(x, y + jitter);
      }
      g.strokePath();
    }
  }

  /** Arctic ice fissure: branching luminous crack near a chosen margin. */
  private drawIceFracture(g: Phaser.GameObjects.Graphics, t: number, env: number, detail: number, startX: number): void {
    const sx = clamp(startX, 70, GAME_WIDTH - 70);
    const sy = GAME_HEIGHT * 0.22;
    const growth = clamp(t * 2.2, 0, 1);
    for (let b = 0; b < 3; b++) {
      const off = (b - 1) * 42;
      g.lineStyle(b === 0 ? 3 : 1.6, 0xbef0ff, env * (b === 0 ? 0.38 : 0.22) * detail);
      g.beginPath();
      g.moveTo(sx, sy);
      for (let k = 1; k <= 8; k++) {
        const u = (k / 8) * growth;
        const x = sx + off * u + (hash(b * 23 + k) - 0.5) * 44 * u;
        const y = sy + u * 520;
        g.lineTo(x, y);
      }
      g.strokePath();
    }
  }

  /** Volcano eruption column rising from the lower margin (decorative only). */
  private drawLavaPlume(g: Phaser.GameObjects.Graphics, t: number, env: number, detail: number, x: number): void {
    const cx = clamp(x, 100, GAME_WIDTH - 100);
    const rise = GAME_HEIGHT * 1.15 * t;
    const baseY = GAME_HEIGHT + 30;
    for (let k = 0; k < 5; k++) {
      const u = k / 5;
      const y = baseY - rise * (1 - u * 0.35);
      const rad = 26 + k * 20;
      g.fillStyle(k < 2 ? 0xfff0a8 : 0xff6a2a, env * (0.20 - u * 0.025) * detail);
      g.fillCircle(cx + Math.sin(t * 5 + k) * 14, y, rad);
    }
    if (detail >= 0.5) {
      for (let i = 0; i < 8; i++) {
        const px = cx + (hash(i * 19 + 3) - 0.5) * 170;
        const py = baseY - rise * (0.35 + hash(i * 11) * 0.8);
        g.fillStyle(0xffd76a, env * 0.35 * detail);
        g.fillCircle(px, py, 2 + (i % 3));
      }
    }
  }

  private drawEmberSurge(g: Phaser.GameObjects.Graphics, t: number, env: number, detail: number): void {
    const count = Math.round((detail >= 0.5 ? 18 : 8) * env);
    for (let i = 0; i < count; i++) {
      const seed = i * 29.7;
      const x = hash(i * 13 + 1) * GAME_WIDTH + Math.sin(t * 4 + i) * 18;
      const y = ((1 - t) * (GAME_HEIGHT + 120) + seed * 23) % (GAME_HEIGHT + 120) - 60;
      g.fillStyle(i % 3 === 0 ? 0xfff0a8 : 0xff7a2a, env * (0.25 + (i % 3) * 0.06) * detail);
      g.fillCircle(x, y, 1.5 + (i % 4) * 0.7);
    }
  }

  /** Neon city holographic billboard glitch bands (kept dim to protect bullet readability). */
  private drawHoloFlicker(g: Phaser.GameObjects.Graphics, elapsed: number, env: number, detail: number): void {
    const bucket = Math.floor(elapsed / 70);
    const bands = detail >= 0.5 ? 8 : 4;
    for (let i = 0; i < bands; i++) {
      const y = 90 + hash(bucket * 7 + i * 3) * (GAME_HEIGHT - 180);
      const side = i % 2 === 0 ? 12 : GAME_WIDTH - 160;
      const w = 90 + hash(bucket + i * 17) * 120;
      g.fillStyle(i % 2 === 0 ? 0x4ff3ff : 0xff4fd8, env * 0.09 * detail);
      g.fillRect(side, y, w, 4 + (i % 3) * 3);
      g.lineStyle(1, 0xffffff, env * 0.14 * detail);
      g.lineBetween(side, y + 1, side + w, y + 1);
    }
  }

  /** Distant drone formation crossing the top/bottom margins. */
  private drawDroneFlyby(g: Phaser.GameObjects.Graphics, t: number, env: number, detail: number): void {
    const baseX = -60 + (GAME_WIDTH + 180) * t;
    const y = 96;
    for (let i = 0; i < 4; i++) {
      if (detail < 0.5 && i > 1) break;
      const x = baseX - i * 54;
      const yy = y + (i % 2) * 26;
      g.fillStyle(0x9aa8ff, env * 0.25 * detail);
      g.fillTriangle(x, yy - 6, x + 10, yy, x, yy + 6);
      g.fillStyle(0xff4d5e, env * 0.5 * detail);
      g.fillCircle(x + 5, yy, 1.8);
    }
  }

  /** Deep space meteoroids streaking across edge corridors. */
  private drawMeteorFlyby(g: Phaser.GameObjects.Graphics, t: number, env: number, detail: number): void {
    const count = detail >= 0.5 ? 3 : 2;
    for (let i = 0; i < count; i++) {
      const cx = (GAME_WIDTH + 260) * (t * (0.8 + i * 0.18)) - 130;
      const cy = 140 + i * 280;
      const dx = 130 + i * 26;
      const dy = 62 + i * 14;
      g.lineStyle(2.4, 0xffd9a0, env * 0.30 * detail);
      g.lineBetween(cx - dx, cy - dy, cx, cy);
      g.lineStyle(1, 0xffffff, env * 0.6 * detail);
      g.lineBetween(cx - dx * 0.45, cy - dy * 0.45, cx, cy);
      g.fillStyle(0xffffff, env * 0.8 * detail);
      g.fillCircle(cx, cy, 2.8);
    }
  }

  /** Subtle expanding nebula pulse (low alpha, leaves negative space intact). */
  private drawNebulaPulse(g: Phaser.GameObjects.Graphics, t: number, env: number, detail: number): void {
    for (let k = 0; k < 3; k++) {
      const rad = 90 + t * 280 + k * 70;
      g.fillStyle(k === 0 ? 0x8a6bff : 0x4fb8ff, env * (0.045 - k * 0.01) * detail);
      g.fillEllipse(GAME_WIDTH * 0.5, GAME_HEIGHT * 0.38, rad * 1.5, rad);
    }
  }

  /** Sky sanctuary: golden energy rings booting one layer at a time. */
  private drawEnergyRingBoot(g: Phaser.GameObjects.Graphics, t: number, env: number, detail: number): void {
    for (let k = 0; k < 3; k++) {
      const u = clamp((t - k * 0.18) * 1.5, 0, 1);
      if (u <= 0) continue;
      const rad = 40 + u * (150 + k * 60);
      g.lineStyle(3 - k * 0.5, k === 1 ? 0xffffff : 0xffd76a, env * (1 - u * 0.5) * 0.34 * detail);
      g.strokeCircle(GAME_WIDTH / 2, GAME_HEIGHT * 0.42, rad);
      if (detail >= 0.5) {
        g.lineStyle(1, 0xffe9a8, env * 0.16 * detail);
        g.strokeCircle(GAME_WIDTH / 2, GAME_HEIGHT * 0.42, rad * 0.78);
      }
    }
  }

  private drawSunbeams(g: Phaser.GameObjects.Graphics, elapsed: number, env: number, detail: number): void {
    const beams = detail >= 0.5 ? 5 : 3;
    for (let i = 0; i < beams; i++) {
      const x = 70 + (i / (beams - 1)) * (GAME_WIDTH - 140) + Math.sin(elapsed * 0.0008 + i) * 24;
      g.fillStyle(0xfff0b8, env * 0.045 * detail);
      g.beginPath();
      g.moveTo(x - 16, 0);
      g.lineTo(x + 16, 0);
      g.lineTo(x + 74, GAME_HEIGHT);
      g.lineTo(x - 74, GAME_HEIGHT);
      g.closePath();
      g.fillPath();
    }
  }

  reset(): void {
    this.active = null;
    for (let i = 0; i < this.events.length; i++) this.events[i].fired = false;
    if (this.gfx) this.gfx.clear();
  }

  debugState(): { active: string | null; scheduled: number; budget: number } {
    return {
      active: this.active?.type ?? null,
      scheduled: this.events.length,
      budget: this.budget,
    };
  }

  destroy(): void {
    this.events = [];
    this.active = null;
    if (this.gfx && this.gfx.scene) this.gfx.destroy();
    this.gfx = null;
  }
}

/** Stable per-frame seed for particle jitter without mutable state. */
function k_of(elapsed: number): number {
  return Math.floor(elapsed / 120);
}
