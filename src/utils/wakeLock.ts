/**
 * Screen Wake Lock integration (Task #11).
 *
 * Keeps the screen awake while the player is in a run so the phone never
 * auto-locks mid-bullet-hell. Everything is wrapped in try/catch: low-power
 * mode, private browsing and old browsers simply get a no-op.
 */

type WakeLockSentinelLike = {
  addEventListener?: (type: 'release', fn: () => void) => void;
  release?: () => Promise<void>;
};

let sentinel: WakeLockSentinelLike | null = null;
/** Set when a request fails with NotAllowedError (e.g. low-power mode) so we back off until a new gesture. */
let blockedUntilGesture = false;

function wakeLockApi(): { request: (type: 'screen') => Promise<WakeLockSentinelLike> } | null {
  const nav = navigator as unknown as { wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> } };
  return nav.wakeLock ?? null;
}

/** Request the screen wake lock (safe to call repeatedly; only visible pages allowed). */
export async function requestWakeLock(): Promise<void> {
  try {
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
    const api = wakeLockApi();
    if (!api || sentinel || blockedUntilGesture) return;
    const lock = await api.request('screen');
    sentinel = lock;
    try {
      lock.addEventListener?.('release', () => {
        // Auto-released by the OS (tab switch, low battery): drop the handle.
        if (sentinel === lock) sentinel = null;
      });
    } catch {
      /* listener support is optional */
    }
  } catch (err) {
    const name = (err as { name?: string })?.name;
    if (name === 'NotAllowedError') blockedUntilGesture = true;
  }
}

/** Mark a fresh user gesture so a previously-blocked wake lock may retry. */
export function allowWakeLockRetry(): void {
  blockedUntilGesture = false;
}

export interface WakeLockStatus {
  supported: boolean;
  active: boolean;
  /** Request was rejected (e.g. low-power mode / policy) until the next user gesture. */
  blocked: boolean;
}

/** Read-only diagnostics snapshot (never requests or releases a lock). */
export function getWakeLockStatus(): WakeLockStatus {
  let supported = false;
  try {
    supported = !!wakeLockApi();
  } catch {
    supported = false;
  }
  return { supported, active: sentinel !== null, blocked: blockedUntilGesture };
}

/** Safely release the wake lock (game over, leaving to background / title). */
export function releaseWakeLock(): void {
  try {
    void sentinel?.release?.();
  } catch {
    /* ignore */
  } finally {
    sentinel = null;
  }
}
