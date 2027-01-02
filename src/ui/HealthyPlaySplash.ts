/**
 * 「FLIGHT ADVISORY · 飞行间歇」— pre-run healthy-play interstitial.
 *
 * Shown by TitleScene between "player pressed start" and the actual
 * `scene.start('GameScene')`. It is a pure HTML/CSS DOM overlay (fixed to the
 * root, above the canvas and the ← 官网 pill) so the Chinese copy stays
 * vector-crisp at any DPR on iPhone / Retina, with zero external images or
 * fonts, full-bleed to `100dvh` / `--kb-vh` and safe-area aware.
 *
 * Timing contract (see exported constants):
 *   - total countdown 12 s (performance.now(), immune to Phaser pause)
 *   - 4 lines enter at 0.30 / 1.45 / 2.75 / 4.05 s (opacity + translateY + blur)
 *   - exit (timeout or skip) = 450 ms soft rise + fade
 *   - the first 350 ms ignore every skip input (title-tap carry-over guard)
 *   - the trailing 0.5 s flips the label from「跳过 · 1s」to「出发」
 *
 * `showHealthyPlaySplash()` resolves only when the countdown ends or the player
 * skips; the caller (TitleScene) starts GameScene in that callback, so no enemy
 * spawn, stage timer or LOCK_ON can ever run behind the reading screen.
 * All listeners / rAF / timers are torn down on finish — zero leaks.
 */
import { audio } from '../systems/AudioManager';
import { allowWakeLockRetry, requestWakeLock } from '../utils/wakeLock';

/** Total reading countdown (ms) — matches a calm ~100-character read. */
export const HEALTHY_SPLASH_TOTAL_MS = 12_000;
/** Per-line entrance delays (ms): 0.30s / 1.45s / 2.75s / 4.05s. */
export const HEALTHY_SPLASH_LINE_DELAYS_MS = [300, 1450, 2750, 4050] as const;
/** Line entrance animation duration (ms) — mirrors the CSS keyframes. */
export const HEALTHY_SPLASH_LINE_ANIM_MS = 950;
/** Exit fade-up duration (ms). */
export const HEALTHY_SPLASH_EXIT_MS = 450;
/** Inputs are ignored during the first 350 ms (anti-ghost-tap guard). */
export const HEALTHY_SPLASH_SKIP_GUARD_MS = 350;
/** Trailing window where the label becomes「出发」. */
export const HEALTHY_SPLASH_GO_MS = 500;
/** localStorage key holding the「今日跳过」date (YYYY-MM-DD, local time). */
export const HEALTHY_SPLASH_SKIP_DATE_KEY = 'kb_healthy_play_skip_date';

/** Plain copy of the four advisory lines (exact wording). */
export const HEALTHY_SPLASH_LINES = [
  '虚拟世界很大，但屏幕之外的天空更高。',
  '这里的角色可以无限复活，但你的腰椎、视力和今天只有一次。',
  '真正的满级大佬，既能在副本里杀伐果断，也能在现实里全身而退。',
  '适时按个暂停吧，外面的风，是不用付费的DLC。',
] as const;

/** Exact highlighted substrings inside the four lines. */
export const HEALTHY_SPLASH_HIGHLIGHTS = ['天空更高', '只有一次', '全身而退', '不用付费的DLC'] as const;

export type HealthySplashExit = 'skip' | 'key' | 'today' | 'timeout' | 'dismissed';

/* ------------------------------------------------------------------ */
/*  「今日跳过」date helpers                                              */
/* ------------------------------------------------------------------ */

function localDateKey(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** True when the player already pressed「今日跳过」today (local calendar day). */
export function isHealthySplashSkippedToday(now: Date = new Date()): boolean {
  try {
    return window.localStorage.getItem(HEALTHY_SPLASH_SKIP_DATE_KEY) === localDateKey(now);
  } catch {
    return false;
  }
}

/** Records today's date and returns it as YYYY-MM-DD. */
export function markHealthySplashSkippedToday(now: Date = new Date()): string {
  const key = localDateKey(now);
  try {
    window.localStorage.setItem(HEALTHY_SPLASH_SKIP_DATE_KEY, key);
  } catch {
    /* private mode / quota — the reminder simply shows again next entry */
  }
  return key;
}

/* ------------------------------------------------------------------ */
/*  Markup builders                                                    */
/* ------------------------------------------------------------------ */

/**
 * Four lines, each split into 5–12 char `.kb-hp-chunk` inline-blocks so line
 * breaks only fall on phrase boundaries (no single-character orphan lines on
 * 390px phones), with `text-wrap: balance` doing the final balancing.
 */
const LINE_HTML: readonly string[] = [
  '<span class="kb-hp-chunk">虚拟世界很大，</span>'
    + '<span class="kb-hp-chunk">但屏幕之外的</span>'
    + '<span class="kb-hp-chunk"><span class="kb-hp-hl">天空更高</span>。</span>',
  '<span class="kb-hp-chunk">这里的角色可以无限复活，</span>'
    + '<span class="kb-hp-chunk">但你的腰椎、</span>'
    + '<span class="kb-hp-chunk">视力和今天</span>'
    + '<span class="kb-hp-chunk"><span class="kb-hp-hl">只有一次</span>。</span>',
  '<span class="kb-hp-chunk">真正的满级大佬，</span>'
    + '<span class="kb-hp-chunk">既能在副本里</span>'
    + '<span class="kb-hp-chunk">杀伐果断，</span>'
    + '<span class="kb-hp-chunk">也能在现实里</span>'
    + '<span class="kb-hp-chunk"><span class="kb-hp-hl">全身而退</span>。</span>',
  '<span class="kb-hp-chunk">适时按个暂停吧，</span>'
    + '<span class="kb-hp-chunk">外面的风，</span>'
    + '<span class="kb-hp-chunk">是<span class="kb-hp-hl">不用付费的<span class="kb-hp-lat">DLC</span></span>。</span>',
];

/** Tiny deterministic PRNG so every boot draws the exact same sky. */
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildStars(): string {
  const rnd = seeded(0x9e3779b1);
  const dots: string[] = [];
  for (let i = 0; i < 42; i++) {
    const x = (rnd() * 100).toFixed(2);
    const y = (rnd() * 100).toFixed(2);
    // Tiny crisp pin-point stars: bright core (r*0.5) + a tight halo (r*2.1).
    const a = (0.24 + rnd() * 0.56).toFixed(2);
    const r = (0.38 + rnd() * 0.72).toFixed(2);
    const core = (Number(r) * 0.55).toFixed(2);
    const soft = (Number(r) * 2.1 + 0.35).toFixed(2);
    dots.push(
      `radial-gradient(circle at ${x}% ${y}%, rgba(230,242,255,${a}) 0, rgba(230,242,255,${a}) ${core}px, rgba(230,242,255,0) ${soft}px)`,
    );
  }
  return dots.join(',');
}

function buildWisps(): string {
  const rnd = seeded(0x51f15e);
  const out: string[] = [];
  for (let i = 0; i < 13; i++) {
    const x = (-14 + rnd() * 66).toFixed(1);
    const y = (56 + rnd() * 52).toFixed(1);
    const len = Math.round(110 + rnd() * 200);
    const dur = (16 + rnd() * 13).toFixed(1);
    const delay = (-rnd() * 26).toFixed(1);
    const peak = (0.12 + rnd() * 0.2).toFixed(2);
    const angle = (-13 + rnd() * 7).toFixed(1);
    const thick = (1 + rnd() * 0.9).toFixed(2);
    const blur = (0.3 + rnd() * 1.1).toFixed(2);
    out.push(
      `<i class="kb-hp-wisp" style="left:${x}%;top:${y}%;width:${len}px;`
      + `--dur:${dur}s;--delay:${delay}s;--peak:${peak};--angle:${angle}deg;--thick:${thick}px;--blur:${blur}px"></i>`,
    );
  }
  return out.join('');
}

function buildMotes(): string {
  const rnd = seeded(0xb4a2c1);
  const out: string[] = [];
  for (let i = 0; i < 9; i++) {
    const x = (2 + rnd() * 82).toFixed(1);
    const y = (58 + rnd() * 44).toFixed(1);
    const size = (2 + rnd() * 2.6).toFixed(2);
    const dur = (13 + rnd() * 11).toFixed(1);
    const delay = (-rnd() * 22).toFixed(1);
    const peak = (0.32 + rnd() * 0.36).toFixed(2);
    out.push(
      `<i class="kb-hp-mote" style="left:${x}%;top:${y}%;--size:${size}px;`
      + `--dur:${dur}s;--delay:${delay}s;--peak:${peak}"></i>`,
    );
  }
  return out.join('');
}

function buildMarkup(): string {
  const lines = LINE_HTML
    .map((html, i) => `<p class="kb-hp-line" style="--line-in-delay:${HEALTHY_SPLASH_LINE_DELAYS_MS[i]}ms">${html}</p>`)
    .join('');
  return `
    <div class="kb-hp-sky" aria-hidden="true">
      <div class="kb-hp-stars" style="background-image:${buildStars()}"></div>
      <div class="kb-hp-glow"></div>
      <div class="kb-hp-arc"></div>
      <div class="kb-hp-wind">${buildWisps()}</div>
      <div class="kb-hp-motes">${buildMotes()}</div>
    </div>
    <div class="kb-hp-top">
      <div class="kb-hp-kicker">FLIGHT ADVISORY · 飞行间歇</div>
      <button type="button" class="kb-hp-today" data-hp="today">今日跳过</button>
    </div>
    <div class="kb-hp-body">
      <div class="kb-hp-poem" role="document" aria-label="健康游戏提示">${lines}</div>
    </div>
    <div class="kb-hp-foot">
      <button type="button" class="kb-hp-skip" data-hp="skip" aria-label="跳过健康提示并进入战斗">
        <svg class="kb-hp-ring" viewBox="0 0 24 24" aria-hidden="true">
          <circle class="kb-hp-ring-track" cx="12" cy="12" r="9.5"></circle>
          <circle class="kb-hp-ring-bar" cx="12" cy="12" r="9.5"></circle>
        </svg>
        <span class="kb-hp-skip-label" data-hp="label">跳过 · 12s</span>
      </button>
      <p class="kb-hp-hint"><span>点击跳过</span><span class="kb-hp-hint-key"> · 键盘 Space / Enter / Esc</span></p>
    </div>`;
}

/* ------------------------------------------------------------------ */
/*  Runtime                                                            */
/* ------------------------------------------------------------------ */

const RING_R = 9.5;
const RING_CIRC = 2 * Math.PI * RING_R;

/** Immediate teardown hook for the currently visible splash (scene shutdown). */
let activeDismiss: ((reason: HealthySplashExit) => void) | null = null;

/** True while a splash layer is mounted. */
export function isHealthySplashOpen(): boolean {
  return document.getElementById('kb-hp') !== null;
}

/**
 * Hard-dismisses any visible splash without waiting for animations (used on
 * TitleScene shutdown / scene switches so the layer can never outlive the
 * title screen). Safe to call when none is open.
 */
export function dismissHealthyPlaySplash(): void {
  activeDismiss?.('dismissed');
  activeDismiss = null;
}

/**
 * Shows the interstitial and resolves once the player skipped it or the 12 s
 * countdown elapsed. Resolving happens the moment the exit animation STARTS so
 * TitleScene can cross-fade GameScene in underneath the fading layer.
 */
export function showHealthyPlaySplash(): Promise<HealthySplashExit> {
  if (typeof document === 'undefined') return Promise.resolve('dismissed');
  // A previous layer can never stack on top of a new one.
  dismissHealthyPlaySplash();
  document.getElementById('kb-hp')?.remove();

  return new Promise<HealthySplashExit>((resolve) => {
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;

    const root = document.createElement('div');
    root.id = 'kb-hp';
    root.className = 'kb-hp';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', '健康游戏提示 · FLIGHT ADVISORY');
    root.innerHTML = buildMarkup();
    document.body.appendChild(root);
    document.body.classList.add('kb-hp-open');

    /* ---- audio + wake lock: feather-light chime, keep the screen awake ---- */
    audio.pauseBgm();
    audio.playSfx('windChime');
    allowWakeLockRetry();
    void requestWakeLock();
    // If the page was opened muted via URL / previous session, the chime is a
    // silent no-op (AudioManager returns early) — never force-unmute here.

    const ringBar = root.querySelector<SVGCircleElement>('.kb-hp-ring-bar');
    const label = root.querySelector<HTMLElement>('[data-hp="label"]');
    if (ringBar) {
      ringBar.style.strokeDasharray = RING_CIRC.toFixed(3);
      ringBar.style.strokeDashoffset = '0';
    }

    const startedAt = performance.now();
    let done = false;
    let raf = 0;
    let removeTimer = 0;
    let lastMove = 0;

    const resetWind = () => {
      root.style.setProperty('--kb-hp-tilt', '0deg');
      root.style.setProperty('--kb-hp-bx', '0px');
      root.style.setProperty('--kb-hp-by', '0px');
    };
    resetWind();

    /* ---- input handlers (all detached in `detach()`) ---- */

    const onRootPointerDown = (event: PointerEvent) => {
      // Never let a tap leak into Phaser's canvas / window listeners.
      event.stopPropagation();
      if (event.pointerType === 'mouse' && event.button > 0) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest?.('[data-hp="today"]')) return;
      finish('skip');
    };
    const swallow = (event: Event) => {
      event.stopPropagation();
    };
    const preventClick = (event: Event) => {
      event.preventDefault();
      event.stopPropagation();
    };
    const onTodayActivate = (event: Event) => {
      event.preventDefault();
      event.stopPropagation();
      if (performance.now() - startedAt < HEALTHY_SPLASH_SKIP_GUARD_MS) return;
      markHealthySplashSkippedToday();
      finish('today');
    };
    // Once a line finishes its entrance, drop the animation + blur layer so the
    // settled text is rasterised as plain vector glyphs (print-sharp).
    const onLineAnimEnd = (event: AnimationEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.classList?.contains('kb-hp-line')) target.classList.add('is-in');
    };
    const onKeyDown = (event: KeyboardEvent) => {
      const key = event.key;
      if (key !== ' ' && key !== 'Spacebar' && key !== 'Enter' && key !== 'Escape' && key !== 'Esc') return;
      // Capture-phase stop: Phaser's window-level keyboard plugin never sees it.
      event.preventDefault();
      event.stopPropagation();
      finish('key');
    };
    const onPointerMove = (event: PointerEvent) => {
      if (reduceMotion) return;
      const now = performance.now();
      if (now - lastMove < 32) return;
      lastMove = now;
      const nx = Math.max(-1, Math.min(1, (event.clientX / Math.max(1, window.innerWidth)) * 2 - 1));
      const ny = Math.max(-1, Math.min(1, (event.clientY / Math.max(1, window.innerHeight)) * 2 - 1));
      // A breath of wind: the stream drifts against the cursor and tilts a hair.
      root.style.setProperty('--kb-hp-tilt', `${(nx * 2.4).toFixed(2)}deg`);
      root.style.setProperty('--kb-hp-bx', `${(-nx * 12).toFixed(1)}px`);
      root.style.setProperty('--kb-hp-by', `${(-ny * 8).toFixed(1)}px`);
    };
    root.addEventListener('pointerdown', onRootPointerDown);
    root.addEventListener('pointerup', swallow);
    root.addEventListener('click', preventClick);
    root.addEventListener('touchstart', swallow, { passive: true });
    // Phaser also listens for mousedown/mouseup on window — swallow so a skip
    // click can never press a canvas zone of the fading title underneath.
    root.addEventListener('mousedown', swallow, { passive: true });
    root.addEventListener('mouseup', swallow, { passive: true });
    root.addEventListener('touchend', swallow, { passive: true });
    root.addEventListener('touchcancel', swallow, { passive: true });
    root.addEventListener('contextmenu', preventClick);
    root.addEventListener('animationend', onLineAnimEnd);
    const todayBtn = root.querySelector<HTMLElement>('[data-hp="today"]');
    todayBtn?.addEventListener('pointerdown', onTodayActivate);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('pointermove', onPointerMove, { passive: true });

    /* ---- teardown ---- */

    const detach = () => {
      if (raf) {
        window.cancelAnimationFrame(raf);
        raf = 0;
      }
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('pointermove', onPointerMove);
      todayBtn?.removeEventListener('pointerdown', onTodayActivate);
      root.removeEventListener('pointerdown', onRootPointerDown);
      root.removeEventListener('pointerup', swallow);
      root.removeEventListener('click', preventClick);
      root.removeEventListener('touchstart', swallow);
      root.removeEventListener('mousedown', swallow);
      root.removeEventListener('mouseup', swallow);
      root.removeEventListener('touchend', swallow);
      root.removeEventListener('touchcancel', swallow);
      root.removeEventListener('contextmenu', preventClick);
      root.removeEventListener('animationend', onLineAnimEnd);
    };

    const finish = (reason: HealthySplashExit) => {
      if (done) return;
      if (reason !== 'timeout' && performance.now() - startedAt < HEALTHY_SPLASH_SKIP_GUARD_MS) {
        // 350 ms anti-ghost-tap guard: the press that opened the splash must
        // never bounce straight through and skip it.
        return;
      }
      done = true;
      activeDismiss = null;
      detach();
      root.classList.add('is-leaving');
      root.setAttribute('aria-hidden', 'true');
      if (reason === 'dismissed') {
        window.clearTimeout(removeTimer);
        root.remove();
        document.body.classList.remove('kb-hp-open');
        resolve(reason);
        return;
      }
      // Resolve as the exit starts: TitleScene cross-fades GameScene in while
      // this layer softly rises and fades away (450 ms).
      resolve(reason);
      removeTimer = window.setTimeout(() => {
        root.remove();
        document.body.classList.remove('kb-hp-open');
      }, HEALTHY_SPLASH_EXIT_MS);
    };

    activeDismiss = (reason: HealthySplashExit) => {
      if (done) return;
      done = true;
      activeDismiss = null;
      detach();
      window.clearTimeout(removeTimer);
      root.remove();
      document.body.classList.remove('kb-hp-open');
      resolve(reason);
    };

    /* ---- countdown driven by performance.now() (not Phaser time) ---- */

    const tick = (now: number) => {
      if (done) return;
      const elapsed = now - startedAt;
      const remaining = Math.max(0, HEALTHY_SPLASH_TOTAL_MS - elapsed);
      if (ringBar) {
        const frac = remaining / HEALTHY_SPLASH_TOTAL_MS;
        ringBar.style.strokeDashoffset = (RING_CIRC * (1 - frac)).toFixed(2);
      }
      if (label) {
        if (remaining <= HEALTHY_SPLASH_GO_MS) {
          if (label.textContent !== '出发') {
            label.textContent = '出发';
            label.classList.add('is-go');
          }
        } else {
          const secs = Math.ceil(remaining / 1000);
          const text = `跳过 · ${secs}s`;
          if (label.textContent !== text) label.textContent = text;
        }
      }
      if (remaining <= 0) {
        finish('timeout');
        return;
      }
      raf = window.requestAnimationFrame(tick);
    };
    raf = window.requestAnimationFrame(tick);
  });
}
