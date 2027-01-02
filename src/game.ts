import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH, SAFE_BOTTOM, SAFE_TOP, VIEW_RESIZE_EVENT, setViewMetrics } from './constants';
import { syncPhysicsDebug } from './core/PhysicsLifecycle';
import { syncDisplayModeClass } from './utils/displayMode';
import './config/localizeConfigs';
import { bootstrapI18n, t } from './i18n';
import { BootScene } from './scenes/BootScene';
import { PreloadScene } from './scenes/PreloadScene';
import { TitleScene } from './scenes/TitleScene';
import { GameScene } from './scenes/GameScene';
import { HUDScene } from './scenes/HUDScene';
import { audio } from './systems/AudioManager';
import { ALL_STAGES } from './config/stages';
import { MINI_BOSS_BY_STAGE, type MiniBossDef } from './config/miniBosses';
import {
  allowWakeLockRetry,
  releaseWakeLock,
  requestWakeLock,
} from './utils/wakeLock';
import {
  hideContextRecovery,
  showContextRecovery,
  syncOverlayScale,
} from './ui/domOverlay';
import { initDiagnosticCenter } from './ui/DiagnosticCenter';

/** Re-exported for convenience; defined in constants.ts to avoid import cycles. */
export { VIEW_RESIZE_EVENT };

let game: Phaser.Game | null = null;
let suspended = false;
let pausedKeys: string[] = [];
let bootedAt = 0;
let monitorTimer: number | null = null;
let systemToastTimer: number | null = null;
let resizeTimer: number | null = null;
let lastViewHeight = 0;
let lastSafeTop = 0;
let lastSafeBottom = 0;
let contextLostTimer: number | null = null;
let docListenersInstalled = false;

/* ------------------------------------------------------------------ */
/*  Dynamic portrait view: fixed 540 width, height follows container    */
/* ------------------------------------------------------------------ */

function readSafeAreaInsets(): { top: number; bottom: number } {
  try {
    const probe = document.createElement('div');
    probe.style.cssText =
      'position:fixed;top:0;left:0;width:1px;height:1px;visibility:hidden;pointer-events:none;'
      + 'padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px);';
    document.body.appendChild(probe);
    const cs = window.getComputedStyle(probe);
    const top = parseFloat(cs.paddingTop) || 0;
    const bottom = parseFloat(cs.paddingBottom) || 0;
    probe.remove();
    return { top, bottom };
  } catch {
    return { top: 0, bottom: 0 };
  }
}

/**
 * Pins the game frame to the REAL full-screen height.
 *
 * iOS standalone PWAs (and some in-app webviews) report a `100dvh` that is
 * ~40-50px shorter than the physical screen, which used to leave a dead
 * #02030c band below the bottom HUD / title background. We publish the height
 * as `--kb-vh` (consumed by `#app` / `#stage-frame` in style.css):
 *   - standalone: the large viewport (100lvh, full screen incl. home bar area);
 *   - browser:    the live visible viewport (innerHeight / visualViewport).
 */
function measureCssViewportHeight(cssHeight: string): number {
  try {
    const probe = document.createElement('div');
    probe.style.cssText =
      `position:fixed;top:0;left:0;width:1px;visibility:hidden;pointer-events:none;height:${cssHeight};`;
    document.body.appendChild(probe);
    const h = probe.getBoundingClientRect().height;
    probe.remove();
    return h;
  } catch {
    return 0;
  }
}

function isIOSDevice(): boolean {
  try {
    if (/iPhone|iPad|iPod/i.test(navigator.userAgent || '')) return true;
    // iPadOS 13+ masquerades as macOS desktop but reports touch points.
    return navigator.platform === 'MacIntel' && (navigator.maxTouchPoints ?? 0) > 1;
  } catch {
    return false;
  }
}

/**
 * Publishes `--kb-vh` (the CSS height the game frame should fill).
 *
 * On iOS Home-Screen (standalone) webviews `100dvh` / `innerHeight` /
 * `visualViewport.height` can all report the layout viewport WITHOUT the
 * physical screen height (e.g. 428x926 reports 879 = 926 - safeTop 47), which
 * left a dead black band under the canvas. There the physical screen height
 * (CSS px, portrait: max(screen.width, screen.height)) and the large viewport
 * units are always maxed: max(screenH, 100lvh, 100vh). Desktop PWAs, Safari
 * tabs and other browsers keep the plain live viewport height.
 */
function syncAppHeightVar(): void {
  try {
    const root = document.documentElement;
    const standalone = syncDisplayModeClass();
    const visible = Math.max(window.innerHeight || 0, window.visualViewport?.height || 0);
    let h = visible;
    if (standalone) {
      const dvh = measureCssViewportHeight('100dvh');
      const lvh = measureCssViewportHeight('100lvh');
      const vh = measureCssViewportHeight('100vh');
      let base = Math.max(visible, dvh, lvh, vh);
      if (isIOSDevice()) {
        const sw = window.screen?.width || 0;
        const sh = window.screen?.height || 0;
        // Portrait: physical screen height is the larger dimension (926 on a
        // 428x926 iPhone). Landscape: the smaller dimension is the real height.
        const portrait = window.innerWidth <= window.innerHeight;
        const screenH = portrait ? Math.max(sw, sh) : Math.min(sw, sh);
        base = Math.max(base, screenH);
      }
      h = base;
    }
    if (h > 0) {
      root.style.setProperty('--kb-vh', `${Math.round(h)}px`);
      root.style.setProperty('--kb-visible-h', `${Math.round(visible)}px`);
    }
  } catch {
    /* never block boot on a CSS var */
  }
}

/**
 * Compute the live view metrics from the stage container: logical width stays
 * 540 while height follows the container aspect ratio, so iPhone-class screens
 * (390x844 -> 540x1170) fill the full viewport with no letterbox bands, and
 * desktop keeps the classic 540x960 stage. Safe-area insets are converted into
 * game-space pixels so HUDs can dodge the notch / home indicator.
 */
function computeViewMetrics(): void {
  syncAppHeightVar();
  const container = document.getElementById('game-container');
  let cssW = window.innerWidth;
  let cssH = window.innerHeight;
  if (container) {
    const rect = container.getBoundingClientRect();
    if (rect.width > 4 && rect.height > 4) {
      cssW = rect.width;
      cssH = rect.height;
    }
  }
  const height = Math.round((GAME_WIDTH * cssH) / Math.max(1, cssW));
  const gameScale = GAME_WIDTH / Math.max(1, cssW);
  const insets = readSafeAreaInsets();
  setViewMetrics(height, insets.top * gameScale, insets.bottom * gameScale);
}

function applyGameSize(): void {
  if (!game) return;
  computeViewMetrics();
  syncOverlayScale();
  const changed =
    GAME_HEIGHT !== lastViewHeight || SAFE_TOP !== lastSafeTop || SAFE_BOTTOM !== lastSafeBottom;
  if (changed) {
    lastViewHeight = GAME_HEIGHT;
    lastSafeTop = SAFE_TOP;
    lastSafeBottom = SAFE_BOTTOM;
    try {
      game.scale.setGameSize(GAME_WIDTH, GAME_HEIGHT);
    } catch {
      /* scale manager may not be ready yet */
    }
    game.events.emit(VIEW_RESIZE_EVENT, {
      width: GAME_WIDTH,
      height: GAME_HEIGHT,
      safeTop: SAFE_TOP,
      safeBottom: SAFE_BOTTOM,
    });
  }
}

function handleViewportResize(): void {
  if (resizeTimer !== null) return;
  resizeTimer = window.setTimeout(() => {
    resizeTimer = null;
    applyGameSize();
  }, 120);
}

/* ------------------------------------------------------------------ */
/*  System toast (reuses the PWA toast styling)                        */
/* ------------------------------------------------------------------ */

function showSystemToast(text: string, durationMs = 2400): void {
  let toast = document.getElementById('kb-system-toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'kb-system-toast';
    toast.className = 'kb-pwa-toast';
    toast.setAttribute('role', 'status');
    document.body.appendChild(toast);
  }
  toast.textContent = text;
  toast.classList.add('is-visible');
  if (systemToastTimer !== null) window.clearTimeout(systemToastTimer);
  systemToastTimer = window.setTimeout(() => toast?.classList.remove('is-visible'), durationMs);
}

/* ------------------------------------------------------------------ */
/*  Page lifecycle: wake lock / audio / WebGL context recovery         */
/* ------------------------------------------------------------------ */

function installDocListeners(): void {
  if (docListenersInstalled) return;
  docListenersInstalled = true;

  // Any user gesture can (re)arm the wake lock — cheap no-op when already held.
  window.addEventListener(
    'pointerdown',
    () => {
      allowWakeLockRetry();
      void requestWakeLock();
    },
    { passive: true },
  );

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      releaseWakeLock();
      audio.pauseBgm();
      audio.suspendOutput();
    } else {
      void requestWakeLock();
      audio.resumeOutput();
      // Title music restarts immediately; in a paused run, BGM waits for 「继续战斗」.
      if (game && game.scene.isActive('TitleScene')) audio.resumeBgm();
    }
  });

  window.addEventListener('pagehide', () => {
    releaseWakeLock();
    audio.pauseBgm();
    audio.suspendOutput();
  });
}

function bindContextRecovery(canvas: HTMLCanvasElement): void {
  canvas.addEventListener('webglcontextlost', (event) => {
    // preventDefault(): without it the browser permanently destroys the
    // context and the canvas can never repaint again (white screen).
    event.preventDefault();
    if (contextLostTimer === null) {
      contextLostTimer = window.setTimeout(() => {
        contextLostTimer = null;
        showContextRecovery();
      }, 1500);
    }
  });
  canvas.addEventListener('webglcontextrestored', () => {
    if (contextLostTimer !== null) {
      window.clearTimeout(contextLostTimer);
      contextLostTimer = null;
    }
    hideContextRecovery();
    showSystemToast(t('boot.recovered'));
  });
}

/* ------------------------------------------------------------------ */
/*  Boot                                                               */
/* ------------------------------------------------------------------ */

/** Lazy-boot the Phaser game when the player enters from the landing page. */
export function bootGame(): Phaser.Game {
  if (game) {
    resumeGame();
    return game;
  }

  bootstrapI18n();
  syncDisplayModeClass();
  computeViewMetrics();
  lastViewHeight = GAME_HEIGHT;
  lastSafeTop = SAFE_TOP;
  lastSafeBottom = SAFE_BOTTOM;
  installDocListeners();

  const params = new URLSearchParams(window.location.search);
  const config: Phaser.Types.Core.GameConfig = {
    type: Phaser.AUTO,
    parent: 'game-container',
    width: GAME_WIDTH,
    height: GAME_HEIGHT,
    backgroundColor: '#02030c',
    banner: false,
    scale: {
      // NONE + CSS-driven display size (see style.css) lets the canvas backing
      // store follow the dynamic view height exactly, with no FIT letterboxing.
      mode: Phaser.Scale.NONE,
      autoCenter: Phaser.Scale.NO_CENTER,
      width: GAME_WIDTH,
      height: GAME_HEIGHT,
    },
    render: {
      antialias: true,
      roundPixels: false,
      // Phaser 4 dynamic lighting: the pool size is compiled into the light
      // shader at boot (12 = flagship pool; balanced uses the first 6 lights).
      maxLights: 12,
    },
    fps: {
      target: 60,
      min: 30,
    },
    input: {
      activePointers: 4,
    },
    physics: {
      default: 'arcade',
      arcade: {
        gravity: { x: 0, y: 0 },
        debug: false,
      },
    },
    scene: [BootScene, PreloadScene, TitleScene, GameScene, HUDScene],
  };

  game = new Phaser.Game(config);
  bootedAt = Date.now();

  // Expose the game instance for automated QA / console inspection (?debug or ?play).
  if (params.has('debug') || params.has('play')) {
    (window as unknown as { __karmanGame?: Phaser.Game }).__karmanGame = game;
    // QA mirrors: stage configs + the 9 per-stage mini-boss arsenal defs (read-only).
    (window as unknown as { __karmanAllStages?: typeof ALL_STAGES }).__karmanAllStages = ALL_STAGES;
    (window as unknown as { __karmanMiniBossDefs?: MiniBossDef[] }).__karmanMiniBossDefs
      = Object.values(MINI_BOSS_BY_STAGE);
  }

  // Disable browser context menu on the canvas so right-click never interrupts play,
  // and bind F9 to toggle the Arcade Physics debug overlay at runtime.
  game.events.once(Phaser.Core.Events.READY, () => {
    const g = game;
    if (!g) return;
    g.canvas?.addEventListener('contextmenu', (event) => event.preventDefault());
    if (g.canvas) bindContextRecovery(g.canvas);
    // Full-dimension diagnostic center: expose API; ?vpdebug=1 / ?diag=1 mounts the tiny DIAG capsule.
    initDiagnosticCenter(g);

    let physicsDebugOn = false;
    window.addEventListener('keydown', (event) => {
      if (event.code !== 'F9') return;
      event.preventDefault();
      physicsDebugOn = !physicsDebugOn;
      for (const scene of g.scene.getScenes()) {
        const world = (scene as Phaser.Scene & { physics?: Phaser.Physics.Arcade.ArcadePhysics }).physics?.world;
        if (!world) continue;
        if (physicsDebugOn && !world.debugGraphic) world.createDebugGraphic();
        world.drawDebug = physicsDebugOn;
        if (world.debugGraphic) world.debugGraphic.setVisible(physicsDebugOn);
        syncPhysicsDebug(world, physicsDebugOn);
      }
    });

    // Viewport / orientation / visual-viewport changes re-derive the view metrics.
    window.addEventListener('resize', handleViewportResize);
    window.addEventListener('orientationchange', handleViewportResize);
    window.addEventListener('pageshow', handleViewportResize);
    window.visualViewport?.addEventListener('resize', handleViewportResize);
    try {
      window.matchMedia?.('(display-mode: standalone)')?.addEventListener?.('change', handleViewportResize);
    } catch {
      /* older Safari has no MediaQueryList listener */
    }

    installTouchPointerHealer(g);
    startBackButtonMonitor();
  });

  void requestWakeLock();
  return game;
}

/** Freeze the game loop while the official website is displayed. */
export function suspendGame(): void {
  if (!game || suspended) return;
  suspended = true;
  releaseWakeLock();
  pausedKeys = game.scene.getScenes(true).map((scene) => scene.sys.settings.key);
  for (const key of pausedKeys) game.scene.pause(key);
  audio.pauseBgm();
  audio.suspendOutput();
  try {
    game.loop.sleep();
  } catch {
    // ignore if loop is not yet ready
  }
}

/** Wake the game loop and restore scenes when returning to play. */
export function resumeGame(): void {
  if (!game || !suspended) return;
  suspended = false;
  try {
    game.loop.wake();
  } catch {
    // ignore
  }
  for (const key of pausedKeys) game.scene.resume(key);
  pausedKeys = [];
  audio.resumeOutput();
  // Title music resumes immediately; a paused run stays frozen until 「继续战斗」.
  if (game.scene.isActive('TitleScene')) audio.resumeBgm();
  void requestWakeLock();
}

/**
 * Safety net for Phaser's window-level touch tracking.
 *
 * Phaser's TouchManager allocates one of its 4 touch pointer slots for EVERY
 * touch on the page (including touches on DOM dialogs) and relies on the
 * matching `touchend` to free it. If a `touchend` is ever lost (a DOM node
 * removed mid-gesture, a browser quirk…), that slot stays stuck "down"; after
 * 4 such touches every canvas touch — steering, BOMB, pause — stops working.
 *
 * These listeners run AFTER Phaser's own window handlers (registered at boot)
 * and enforce one invariant: once all fingers are lifted, no touch pointer may
 * remain pressed; when a fresh single-finger gesture starts, only the pointer
 * born from that very `touchstart` may stay down.
 */
function installTouchPointerHealer(g: Phaser.Game): void {
  type Pointer = Phaser.Input.Pointer & { event?: Event };
  const heal = (event: TouchEvent) => {
    const manager = g.input as unknown as { manager?: { pointers?: Pointer[] } } | undefined;
    const pointers = manager?.manager?.pointers;
    if (!pointers) return;
    const release = (p: Pointer) => {
      p.isDown = false;
      p.primaryDown = false;
      p.active = false;
    };
    if (event.type === 'touchstart') {
      if (event.touches.length !== 1) return; // multi-finger: leave Phaser alone
      for (const p of pointers) {
        if (p.id !== 0 && (p.isDown || p.active) && p.event !== event) release(p);
      }
      return;
    }
    // touchend / touchcancel: anything whose finger is no longer on the glass is stale.
    for (const p of pointers) {
      if (p.id === 0 || (!p.isDown && !p.active)) continue;
      let stillDown = false;
      for (let i = 0; i < event.touches.length; i++) {
        if (event.touches[i].identifier === p.identifier) {
          stillDown = true;
          break;
        }
      }
      if (!stillDown) release(p);
    }
  };
  window.addEventListener('touchstart', heal, false);
  window.addEventListener('touchend', heal, false);
  window.addEventListener('touchcancel', heal, false);
}

/**
 * Show the "back to site" pill only on the title screen, when paused,
 * or briefly after boot — never over active gameplay controls.
 */
function startBackButtonMonitor(): void {
  if (monitorTimer !== null) return;
  const button = document.getElementById('site-back');
  if (!button) return;
  monitorTimer = window.setInterval(() => {
    const g = game;
    if (!g) return;
    // PWA update guard: a waiting update may auto-reload the page only outside
    // a live run (title screen / landing page), never mid-run or on a dialog.
    const inRun = g.scene.isActive('GameScene') || g.scene.isPaused('GameScene') === true;
    document.body.dataset.kbRun = inRun ? '1' : '0';
    const show =
      !suspended &&
      (g.scene.isActive('TitleScene') ||
        g.scene.isPaused('GameScene') ||
        Date.now() - bootedAt < 2500);
    button.classList.toggle('is-visible', show);
  }, 300);
}
