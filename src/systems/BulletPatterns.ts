import { radToDeg } from '../constants';

export type FireFn = (
  angleDeg: number,
  speed: number,
  heavy?: boolean,
  options?: { angVel?: number; accel?: number; radiusScale?: number; x?: number },
) => void;

/** Angle in degrees from origin toward target (0 = right, 90 = down). */
export function angleTo(ox: number, oy: number, tx: number, ty: number): number {
  return radToDeg(Math.atan2(ty - oy, tx - ox));
}

/** Aimed fan: count bullets spread symmetrically around the aim direction. */
export function aimedFan(
  fire: FireFn,
  ox: number,
  oy: number,
  tx: number,
  ty: number,
  count: number,
  spreadDeg: number,
  speed: number,
  heavy = false,
): void {
  const base = angleTo(ox, oy, tx, ty);
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0.5 : i / (count - 1);
    const a = base + (t - 0.5) * spreadDeg;
    fire(a, speed, heavy);
  }
}

/** A fan facing straight down, optionally offset horizontally. */
export function downFan(fire: FireFn, count: number, spreadDeg: number, speed: number, heavy = false): void {
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0.5 : i / (count - 1);
    fire(90 + (t - 0.5) * spreadDeg, speed, heavy);
  }
}

/** Full ring, optionally leaving a gap in degrees around gapCenter. */
export function ring(fire: FireFn, count: number, speed: number, offsetDeg = 0, heavy = false, gapCenter?: number, gapWidth = 0): void {
  for (let i = 0; i < count; i++) {
    const a = offsetDeg + (i * 360) / count;
    if (gapCenter !== undefined && gapWidth > 0) {
      let d = ((a - gapCenter + 540) % 360) - 180;
      if (Math.abs(d) < gapWidth / 2) continue;
    }
    fire(a, speed, heavy);
  }
}

/** Spiral arms at a fixed phase. */
export function spiral(fire: FireFn, arms: number, phaseDeg: number, speed: number, heavy = false, angVel = 0): void {
  for (let i = 0; i < arms; i++) {
    fire(phaseDeg + (i * 360) / arms, speed, heavy, angVel ? { angVel } : undefined);
  }
}

/** Arc of bullets between start and end degrees. */
export function arc(fire: FireFn, startDeg: number, endDeg: number, count: number, speed: number, heavy = false): void {
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0.5 : i / (count - 1);
    fire(startDeg + (endDeg - startDeg) * t, speed, heavy);
  }
}

/** Horizontal wall of bullets descending, with a safe gap centered at gapX. */
export function wall(fire: FireFn, count: number, gapX: number, gapHalf: number, speed: number, heavy = false, fromX = 24, toX = 516): void {
  for (let i = 0; i < count; i++) {
    const x = fromX + ((toX - fromX) * i) / Math.max(1, count - 1);
    if (Math.abs(x - gapX) < gapHalf) continue;
    // Pass the computed X position through so the wall spreads horizontally instead of stacking at one point.
    fire(90, speed, heavy, { accel: 0, radiusScale: 1, x });
  }
}

/** Alternating left/right streams with a sine sway, used for twin spirals. */
export function twinSpiral(fire: FireFn, phaseDeg: number, speed: number, heavy = false, spread = 40): void {
  fire(phaseDeg, speed, heavy);
  fire(180 - phaseDeg + spread * 0.25, speed, heavy);
  fire(360 - phaseDeg, speed * 0.92, heavy);
}
