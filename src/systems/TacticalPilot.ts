import { GAME_HEIGHT, GAME_WIDTH, PLAYER_SPEED, clamp } from '../constants';
import { HOMING_LOCK_MIN_Y } from './AIDirector';
import type { GameScene } from '../scenes/GameScene';
import type { Bullet } from '../entities/Bullet';
import type { Enemy } from '../entities/Enemy';
import type { Pickup } from '../entities/Pickup';

export type PilotMode = 'autopilot' | 'copilot';

/** Reused output struct — TacticalPilot.compute() never allocates per frame. */
export interface PilotOutput {
  vx: number;
  vy: number;
  threatLevel: number;
  dodgeX: number;
  dodgeY: number;
  targetX: number;
  targetY: number;
  hasTarget: boolean;
  seekPickupX: number;
  seekPickupY: number;
  hasPickup: boolean;
}

const BULLET_RADIUS = 125;
const HEAVY_BULLET_RADIUS = 165;
const ENEMY_RADIUS = 95;
const EDGE_MARGIN_X = 56;
const EDGE_MARGIN_TOP = 130;
const EDGE_MARGIN_BOTTOM = 115;
const PICKUP_THREAT_LIMIT = 0.55;
const MAX_SPEED = PLAYER_SPEED * 1.15;
const AUTOPILOT_ANCHOR_Y = 0.76 * GAME_HEIGHT;
const COPILOT_ANCHOR_MIN_Y = 0.62 * GAME_HEIGHT;
const COPILOT_ANCHOR_MAX_Y = 0.72 * GAME_HEIGHT;
const COPILOT_ANCHOR_Y = 0.67 * GAME_HEIGHT;

/** Pickup priority weight — ONE_UP > AI_AUTOPILOT > SHIELD > CRYSTAL_WEAPON > SUPPORT_* > MEDAL. */
function pickupWeight(kind: Pickup['kind']): number {
  switch (kind) {
    case 'ONE_UP':
      return 10;
    case 'AI_AUTOPILOT':
      return 8.5;
    case 'SHIELD':
      return 6;
    case 'REPAIR_KIT':
      return 5.4;
    case 'CRYSTAL_WEAPON':
      return 5;
    case 'LIFE_SHARD':
      return 4.6;
    case 'MISSILE_POD':
    case 'OVERDRIVE':
      return 4.5;
    case 'BOMB_CELL':
    case 'CHRONO_CHIP':
      return 4.3;
    case 'MAGNET':
      return 4.1;
    case 'SUPPORT_WINGMAN':
    case 'SUPPORT_AIRSTRIKE':
    case 'SUPPORT_ORBITAL':
    case 'AI_COPILOT':
      return 4;
    case 'MEDAL':
      return 1.2;
    default:
      return 3.5;
  }
}

/**
 * Shared local potential-field evasion brain for AI_AUTOPILOT (player) and AI_COPILOT (support).
 * Pure math, zero external calls, zero per-frame object allocation: the single PilotOutput struct
 * is reused and only primitives are read from the scene.
 */
export class TacticalPilot {
  readonly output: PilotOutput = {
    vx: 0,
    vy: 0,
    threatLevel: 0,
    dodgeX: 0,
    dodgeY: 0,
    targetX: 0,
    targetY: 0,
    hasTarget: false,
    seekPickupX: 0,
    seekPickupY: 0,
    hasPickup: false,
  };

  reset(): void {
    const o = this.output;
    o.vx = 0;
    o.vy = 0;
    o.threatLevel = 0;
    o.dodgeX = 0;
    o.dodgeY = 0;
    o.targetX = 0;
    o.targetY = 0;
    o.hasTarget = false;
    o.seekPickupX = 0;
    o.seekPickupY = 0;
    o.hasPickup = false;
  }

  compute(scene: GameScene, x: number, y: number, mode: PilotMode, dt: number): PilotOutput {
    const out = this.output;
    const player = scene.player;
    const now = scene.time.now;
    let fx = 0;
    let fy = 0;
    let threat = 0;
    let dodgeX = 0;
    let dodgeY = 0;

    // ---- 1. Enemy bullets: dynamic high-speed corridor prefilter + 0.42s CPA lookahead + capped combined force ----
    let bulletFx = 0;
    let bulletFy = 0;
    const bullets = scene.enemyBullets.getChildren();
    for (let i = 0; i < bullets.length; i++) {
      const b = bullets[i] as Bullet;
      if (!b.active) continue;
      const rx = x - b.x;
      const ry = y - b.y;
      const radius = b.isHeavy ? HEAVY_BULLET_RADIUS : BULLET_RADIUS;
      const d2 = rx * rx + ry * ry;

      const body = b.body as Phaser.Physics.Arcade.Body | null;
      const bvx = body?.velocity.x ?? 0;
      const bvy = body?.velocity.y ?? 0;
      const bSpeedSq = bvx * bvx + bvy * bvy;
      const bSpeed = bSpeedSq > 1 ? Math.sqrt(bSpeedSq) : 0;

      const prefilter = radius + (bSpeed > 1 ? Math.max(95, bSpeed * 0.42 + 20) : 95);
      if (d2 >= prefilter * prefilter) continue;

      let tCpa = 0;
      if (bSpeedSq > 1) {
        tCpa = clamp((rx * bvx + ry * bvy) / bSpeedSq, 0, 0.42);
      }
      const cpaX = rx - bvx * tCpa;
      const cpaY = ry - bvy * tCpa;
      const cpaD2 = cpaX * cpaX + cpaY * cpaY;

      // rx*bvx + ry*bvy > 0 才是飞向自机；飞走的子弹仅贴身(<30px)留微弱推力
      const approaching = bSpeed <= 1 || (rx * bvx + ry * bvy) > 0;
      const effD2 = approaching ? Math.min(d2, cpaD2) : d2;
      const checkRadius = approaching ? radius : 30;
      if (effD2 >= checkRadius * checkRadius) continue;

      const d = Math.sqrt(Math.max(1, d2));
      const effD = Math.sqrt(Math.max(16, effD2));
      const prox = 1 - effD / checkRadius;

      const useCpa = approaching && cpaD2 > 1 && cpaD2 < d2;
      const nx = useCpa ? cpaX / Math.sqrt(cpaD2) : rx / d;
      const ny = useCpa ? cpaY / Math.sqrt(cpaD2) : ry / d;

      const timeUrgency = approaching ? (1.35 - tCpa * 1.4) : 0.25;
      const radial = (620 * prox * prox + 220 * prox) * timeUrgency;
      let pushX = nx * radial;
      let pushY = ny * radial;

      if (bSpeed > 1) {
        const tx = -bvy / bSpeed;
        const ty = bvx / bSpeed;
        const side = nx * tx + ny * ty >= 0 ? 1 : -1;
        const tangent = radial * (approaching ? 1.05 : 0.35);
        pushX += tx * side * tangent;
        pushY += ty * side * tangent;
      }

      bulletFx += pushX;
      bulletFy += pushY;
      if (approaching) threat += prox * (b.isHeavy ? 0.24 : 0.16);
    }
    // 封顶后再同时作用于 fx/fy 与 dodgeX/dodgeY，保证优先级：激光(1100)>撞敌(840)>版边(784)>子弹(680)
    const bulletMag = Math.hypot(bulletFx, bulletFy);
    if (bulletMag > 680) {
      const k = 680 / bulletMag;
      bulletFx *= k;
      bulletFy *= k;
    }
    fx += bulletFx;
    fy += bulletFy;
    dodgeX += bulletFx;
    dodgeY += bulletFy;

    // ---- 2. Enemy laser warnings / active beams: highest priority 1100, escape toward screen interior when centered ----
    const beams = scene.getActiveEnemyBeams();
    for (let i = 0; i < beams.length; i++) {
      const bm = beams[i];
      const sx = bm.x2 - bm.x1;
      const sy = bm.y2 - bm.y1;
      const lenSq = sx * sx + sy * sy;
      let t = 0;
      if (lenSq > 0.0001) {
        t = clamp(((x - bm.x1) * sx + (y - bm.y1) * sy) / lenSq, 0, 1);
      }
      const cx = bm.x1 + sx * t;
      const cy = bm.y1 + sy * t;
      const ddx = x - cx;
      const ddy = y - cy;
      const dist = Math.sqrt(ddx * ddx + ddy * ddy);
      const dangerR = bm.width * 0.5 + 46;
      if (dist >= dangerR) continue;
      const prox = 1 - dist / dangerR;
      let nx: number;
      let ny: number;
      if (dist > 0.01) {
        nx = ddx / dist;
        ny = ddy / dist;
      } else {
        const len = Math.sqrt(lenSq) || 1;
        nx = -sy / len;
        ny = sx / len;
        const toCenterX = GAME_WIDTH * 0.5 - x;
        const toCenterY = GAME_HEIGHT * 0.65 - y;
        if (nx * toCenterX + ny * toCenterY < 0) {
          nx = -nx;
          ny = -ny;
        }
      }
      const active = bm.age >= bm.warnMs;
      const strength = (active ? 1100 : 620) * prox;
      fx += nx * strength;
      fy += ny * strength;
      dodgeX += nx * strength;
      dodgeY += ny * strength;
      threat += prox * (active ? 0.55 : 0.32);
    }

    // ---- 3. Air enemies only (ignore ground targets): collision repulsion + target pick ----
    let targetX = x;
    let targetY = y;
    let hasTarget = false;
    let bossLocked = false;
    let bestScore = -Infinity;
    const boss = scene.boss;
    const mini = scene.miniBoss;
    if (boss.active && boss.state === 'active' && boss.isAlive) {
      targetX = boss.x;
      targetY = boss.y;
      hasTarget = true;
      bossLocked = true;
    } else if (mini && mini.isAlive && mini.state === 'active') {
      targetX = mini.x;
      targetY = mini.y;
      hasTarget = true;
      bossLocked = true;
    }
    const enemies = scene.enemies.getChildren();
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i] as Enemy;
      if (!e.active) continue;
      if (e.isAir && !e.dying) {
        const dx = x - e.x;
        const dy = y - e.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < ENEMY_RADIUS * ENEMY_RADIUS) {
          const d = Math.sqrt(d2);
          if (d > 0.001) {
            const prox = 1 - d / ENEMY_RADIUS;
            const rep = 420 * prox * prox * (60 / Math.max(30, d));
            const nx = dx / d;
            const ny = dy / d;
            fx += nx * rep;
            fy += ny * rep;
            dodgeX += nx * rep;
            dodgeY += ny * rep;
            threat += prox * 0.35;
          }
        }
      }
      if (!bossLocked && !e.dying && e.y >= HOMING_LOCK_MIN_Y && e.y < GAME_HEIGHT - 60) {
        const dx = e.x - x;
        const dy = e.y - y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        // Prefer high-HP / elite enemies but stay mindful of distance.
        const score = Math.min(e.hp, 25) * 18 + (e.elite ? 90 : 0) - dist;
        if (score > bestScore) {
          bestScore = score;
          targetX = e.x;
          targetY = e.y;
          hasTarget = true;
        }
      }
    }
    out.targetX = targetX;
    out.targetY = targetY;
    out.hasTarget = hasTarget;

    // ---- 4. Soft boundary push (14× → up to 784 at edge, above the 680 bullet cap) ----
    if (x < EDGE_MARGIN_X) fx += (EDGE_MARGIN_X - x) * 14;
    else if (x > GAME_WIDTH - EDGE_MARGIN_X) fx -= (x - (GAME_WIDTH - EDGE_MARGIN_X)) * 14;
    if (y < EDGE_MARGIN_TOP) fy += (EDGE_MARGIN_TOP - y) * 14;
    else if (y > GAME_HEIGHT - EDGE_MARGIN_BOTTOM) fy -= (y - (GAME_HEIGHT - EDGE_MARGIN_BOTTOM)) * 14;

    // ---- 5. Safe pickup attraction (only when calm enough) ----
    out.hasPickup = false;
    out.seekPickupX = x;
    out.seekPickupY = y;
    const threatClamped = clamp(threat, 0, 1);
    if (threatClamped < PICKUP_THREAT_LIMIT) {
      let bestUtility = 0;
      let bestX = x;
      let bestY = y;
      let bestWeight = 0;
      const pickups = scene.pickups.getChildren();
      for (let i = 0; i < pickups.length; i++) {
        const p = pickups[i] as Pickup;
        if (!p.active) continue;
        const dx = p.x - x;
        const dy = p.y - y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        const weight = pickupWeight(p.kind);
        // Higher value and closer pickups win.
        const utility = weight / (1 + dist / 190);
        if (utility > bestUtility) {
          bestUtility = utility;
          bestX = p.x;
          bestY = p.y;
          bestWeight = weight;
        }
      }
      if (bestUtility > 0) {
        out.hasPickup = true;
        out.seekPickupX = bestX;
        out.seekPickupY = bestY;
        const pdx = bestX - x;
        const pdy = bestY - y;
        const pd = Math.sqrt(pdx * pdx + pdy * pdy);
        if (pd > 1) {
          const pull = (mode === 'copilot' ? 1.25 : 1) * (150 + Math.min(120, bestWeight * 14));
          fx += (pdx / pd) * pull;
          fy += (pdy / pd) * pull;
        }
      }
    }

    // ---- 6. Fire alignment + comfortable cruise anchor ----
    if (hasTarget) {
      fx += clamp((targetX - x) * 1.7, -120, 120);
    }
    if (mode === 'autopilot') {
      fy += clamp((AUTOPILOT_ANCHOR_Y - y) * 4.2, -190, 190);
    } else {
      // Copilot: aggressive forward zone (0.62~0.72 H) while mirroring the player's flank.
      const anchorY = clamp(player.y - 26, COPILOT_ANCHOR_MIN_Y, COPILOT_ANCHOR_MAX_Y);
      const flank = player.x < GAME_WIDTH / 2 ? 1 : -1;
      const anchorX = clamp(player.x + flank * 74, 38, GAME_WIDTH - 38);
      fx += clamp((anchorX - x) * 2.8, -170, 170);
      fy += clamp((anchorY - y) * 4.2, -190, 190);
      // Keep the preferred vertical band even if the player hugs the bottom.
      fy += clamp((COPILOT_ANCHOR_Y - y) * 1.2, -70, 70);
    }

    // ---- 7. Exponential smoothing + speed cap ----
    const alpha = 1 - Math.exp(-dt * 14);
    out.vx += (fx - out.vx) * alpha;
    out.vy += (fy - out.vy) * alpha;
    const speed = Math.sqrt(out.vx * out.vx + out.vy * out.vy);
    if (speed > MAX_SPEED) {
      const k = MAX_SPEED / speed;
      out.vx *= k;
      out.vy *= k;
    }

    const dodgeLen = Math.sqrt(dodgeX * dodgeX + dodgeY * dodgeY);
    if (dodgeLen > 0.001) {
      out.dodgeX = dodgeX / dodgeLen;
      out.dodgeY = dodgeY / dodgeLen;
    } else {
      out.dodgeX = 0;
      out.dodgeY = 0;
    }
    out.threatLevel = threatClamped;
    void now;
    return out;
  }
}
