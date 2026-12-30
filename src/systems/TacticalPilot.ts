import { GAME_HEIGHT, GAME_WIDTH, PLAYER_SPEED, clamp } from '../constants';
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

    // ---- 1. Enemy bullets: inverse-square radial repulsion + tangential sidestep ----
    const bullets = scene.enemyBullets.getChildren();
    for (let i = 0; i < bullets.length; i++) {
      const b = bullets[i] as Bullet;
      if (!b.active) continue;
      const dx = x - b.x;
      const dy = y - b.y;
      const radius = b.isHeavy ? HEAVY_BULLET_RADIUS : BULLET_RADIUS;
      const d2 = dx * dx + dy * dy;
      if (d2 >= radius * radius) continue;
      const d = Math.sqrt(d2);
      if (d < 0.001) continue;
      const nx = dx / d;
      const ny = dy / d;
      const prox = 1 - d / radius;
      // Inverse-square radial push (clamped at very close range so it stays finite).
      const radial = (1_500_000 * prox) / Math.max(36, d2);
      let pushX = nx * radial;
      let pushY = ny * radial;
      // Perpendicular tangential component: slides around the bullet's firing lane instead of
      // being pinned directly in front of an aimed sniper shot.
      const body = b.body as Phaser.Physics.Arcade.Body | null;
      const bvx = body?.velocity.x ?? 0;
      const bvy = body?.velocity.y ?? 0;
      const bSpeed = Math.sqrt(bvx * bvx + bvy * bvy);
      if (bSpeed > 1) {
        const tx = -bvy / bSpeed;
        const ty = bvx / bSpeed;
        const side = nx * tx + ny * ty >= 0 ? 1 : -1;
        // Stronger sidestep when the bullet is actually heading toward us.
        const toward = (b.x - x) * (bvx / bSpeed) + (b.y - y) * (bvy / bSpeed);
        const tangent = radial * (toward > 0 ? 0.9 : 0.55);
        pushX += tx * side * tangent;
        pushY += ty * side * tangent;
      }
      fx += pushX;
      fy += pushY;
      dodgeX += pushX;
      dodgeY += pushY;
      threat += prox * (b.isHeavy ? 0.22 : 0.16);
    }

    // ---- 2. Enemy laser warnings / active beams: perpendicular escape force ----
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
        if (nx * ddx + ny * ddy < 0) {
          nx = -nx;
          ny = -ny;
        }
      }
      const active = bm.age >= bm.warnMs;
      const strength = (active ? 640 : 420) * prox;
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
    let bestScore = -Infinity;
    const boss = scene.boss;
    if (boss.active && boss.state === 'active' && boss.isAlive) {
      targetX = boss.x;
      targetY = boss.y;
      hasTarget = true;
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
            const rep = 260 * prox * prox * (60 / Math.max(30, d));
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
      if (!hasTarget && !e.dying) {
        const dx = e.x - x;
        const dy = e.y - y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        // Prefer high-HP / elite enemies but stay mindful of distance.
        const score = e.hp * 30 + (e.elite ? 90 : 0) - dist;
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

    // ---- 4. Soft boundary push ----
    if (x < EDGE_MARGIN_X) fx += (EDGE_MARGIN_X - x) * 9;
    else if (x > GAME_WIDTH - EDGE_MARGIN_X) fx -= (x - (GAME_WIDTH - EDGE_MARGIN_X)) * 9;
    if (y < EDGE_MARGIN_TOP) fy += (EDGE_MARGIN_TOP - y) * 9;
    else if (y > GAME_HEIGHT - EDGE_MARGIN_BOTTOM) fy -= (y - (GAME_HEIGHT - EDGE_MARGIN_BOTTOM)) * 9;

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
