/**
 * iOS 视口与黑条取证工具（零外部依赖 · 纯只读探测）
 *
 * 手机端零门槛触发：
 *   1. 标题页「设置 · 说明」弹窗里的「视口取证 (iOS)」按钮；
 *   2. 连续点击标题页底部版本号 5 次；
 *   3. URL 带 `?vpdebug=1` 自动浮现一颗半透明 `VP` 胶囊（标题页 / 战斗页均可见）。
 *
 * 打开面板时实时采样完整视口取证 JSON（运行环境、Meta/CSS 实测 px、DOM 链路、
 * Phaser 内部尺寸与背景覆盖、关键差值 deltas），并提供「复制诊断 JSON」与
 * 「三色底边参考线」（绿 #stage-frame / 红 #game-container / 洋红 canvas 物理底边，
 * 同时在 Phaser 画布内部最底部画一条 3px 青色像素线）。
 *
 * 关闭面板后移除全部参考线、画布青线与 resize 监听，不留下任何轮询/定时器。
 */
import type Phaser from 'phaser';
import {
  APP_VERSION,
  BASE_HEIGHT,
  GAME_HEIGHT,
  GAME_WIDTH,
  SAFE_BOTTOM,
  SAFE_TOP,
} from '../constants';

type Game = Phaser.Game;

const STYLE_ID = 'kb-vp-style';
const PANEL_ID = 'kb-vp-panel';
const GUIDES_ID = 'kb-vp-guides';
const CAPSULE_ID = 'kb-vp-capsule';
const CYAN_LINE_NAME = 'kb-vp-canvas-line';

const COMPUTED_KEYS = [
  'position',
  'top',
  'bottom',
  'height',
  'minHeight',
  'maxHeight',
  'paddingTop',
  'paddingBottom',
  'marginBottom',
  'transform',
  'overflow',
  'backgroundColor',
] as const;

const SHIELD_EVENTS = [
  'touchstart',
  'touchmove',
  'touchend',
  'touchcancel',
  'mousedown',
  'mousemove',
  'mouseup',
  'pointerdown',
  'pointermove',
  'pointerup',
  'pointercancel',
  'click',
  'contextmenu',
] as const;

interface RectInfo {
  top: number;
  bottom: number;
  left: number;
  right: number;
  width: number;
  height: number;
}

interface DomNodeInfo {
  selector: string;
  label: string;
  kind: 'dom' | 'phaser';
  found: boolean;
  rect: RectInfo;
  clientWidth: number;
  clientHeight: number;
  scrollHeight: number;
  computed: Record<string, string>;
  /** Computed style height (e.g. "926px") — quick check against rect.height. */
  styleHeight: string;
  /** Inline style height attribute, or "auto" when unset. */
  inlineHeight: string;
  attrWidth?: number;
  attrHeight?: number;
}

interface BgLayerInfo {
  role: string;
  key: string;
  y: number;
  displayHeight: number;
  height: number;
  originY: number;
  bottom: number;
}

interface TitleBgInfo {
  found: boolean;
  texture: string;
  y: number;
  displayHeight: number;
  height: number;
  originY: number;
  top: number;
  bottom: number;
}

interface GameBgInfo {
  found: boolean;
  layers: BgLayerInfo[];
  fxLayers: BgLayerInfo[];
  maxBottom: number;
  primary: BgLayerInfo;
}

interface CameraInfo {
  x: number;
  y: number;
  width: number;
  height: number;
  zoom: number;
  scrollX: number;
  scrollY: number;
}

interface ScaleInfo {
  width: number;
  height: number;
  gameSize: { width: number; height: number };
  baseSize: { width: number; height: number };
  displaySize: { width: number; height: number };
  canvasBounds: { x: number; y: number; width: number; height: number };
  scaleMode: number;
  autoCenter: number;
  zoom: number;
  parentSize: { width: number; height: number };
}

interface ColorDetail {
  x: number;
  y: number;
  method: string;
  rgba: string;
  alpha: number;
  readable: boolean;
}

interface DeltasInfo {
  screenH_minus_innerH: number;
  screenH_minus_dvh: number;
  screenH_minus_lvh: number;
  screenH_minus_stageFrameBottom: number;
  screenH_minus_containerBottom: number;
  screenH_minus_canvasBottom: number;
  innerH_minus_canvasBottom: number;
  canvasBottom_minus_safeBottom: number;
  bgBottom_minus_canvasBottom: number;
  colorAtSampledBottom: string;
  colorAtSampledBottomDetail: ColorDetail;
}

interface ViewportSnapshot {
  environment: {
    userAgent: string;
    platform: string;
    maxTouchPoints: number;
    isIOS: boolean;
    displayMode: {
      standaloneMedia: boolean;
      fullscreenMedia: boolean;
      navigatorStandalone: boolean;
      htmlClasses: string;
    };
    appVersion: string;
    locationHref: string;
    referrer: string;
    hasSwController: boolean;
    timestamp: string;
  };
  meta: {
    metaViewport: string;
    metaStatusBarStyle: string;
    metaThemeColor: string;
    cssUnitsPx: Record<string, number>;
  };
  screen: {
    width: number;
    height: number;
    availWidth: number;
    availHeight: number;
    colorDepth: number;
  };
  devicePixelRatio: number;
  orientation: string;
  window: {
    innerWidth: number;
    innerHeight: number;
    outerWidth: number;
    outerHeight: number;
    scrollX: number;
    scrollY: number;
  };
  visualViewport: {
    available: boolean;
    width: number;
    height: number;
    offsetTop: number;
    offsetLeft: number;
    pageTop: number;
    pageLeft: number;
    scale: number;
  };
  /** Quick top-level mirror of #stage-frame's style height (for fast re-checks). */
  stageFrame: {
    styleHeight: string;
    inlineHeight: string;
  };
  /** True when body's box ends above the canvas bottom (root clipping risk). */
  isClippedByBody: boolean;
  dom: {
    html: DomNodeInfo;
    body: DomNodeInfo;
    stageFrame: DomNodeInfo;
    gameContainer: DomNodeInfo;
    canvas: DomNodeInfo;
    bottomHud: DomNodeInfo;
    topHud: DomNodeInfo;
  };
  phaser: {
    found: boolean;
    scale: ScaleInfo;
    scenes: string[];
    cameras: Record<string, CameraInfo>;
    background: {
      titleBg: TitleBgInfo;
      gameBg: GameBgInfo;
      bgSource: 'titleBg' | 'gameBg' | 'none';
      bgBottomGame: number;
      bgBottomCss: number;
      constants: {
        GAME_WIDTH: number;
        GAME_HEIGHT: number;
        BASE_HEIGHT: number;
        SAFE_TOP: number;
        SAFE_BOTTOM: number;
      };
    };
  };
  deltas: DeltasInfo;
}

interface ColorSample {
  readable: boolean;
  method: string;
  x: number;
  y: number;
  hex: string;
  rgba: string;
  alpha: number;
}

/* ------------------------------------------------------------------ */
/*  Small safe helpers                                                 */
/* ------------------------------------------------------------------ */

function r2(v: number): number {
  return Number.isFinite(v) ? Math.round(v * 100) / 100 : 0;
}

function n(v: unknown, fallback = 0): number {
  const num = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(num) ? num : fallback;
}

function clampByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(Number.isFinite(v) ? v : 0)));
}

function rgbHex(r: number, g: number, b: number): string {
  const h = (x: number) => clampByte(x).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}`;
}

function safeMatchMedia(query: string): boolean {
  try {
    return window.matchMedia?.(query).matches === true;
  } catch {
    return false;
  }
}

function metaContent(selector: string): string {
  try {
    const el = document.querySelector<HTMLMetaElement>(selector);
    return el ? (el.getAttribute('content') || '') : '';
  } catch {
    return '';
  }
}

function emptyRect(): RectInfo {
  return { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 };
}

function toRect(r: { top: number; bottom: number; left: number; right: number; width: number; height: number }): RectInfo {
  return {
    top: r2(r.top),
    bottom: r2(r.bottom),
    left: r2(r.left),
    right: r2(r.right),
    width: r2(r.width),
    height: r2(r.height),
  };
}

function emptyComputed(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of COMPUTED_KEYS) out[key] = 'n/a';
  return out;
}

function emptyDomNode(selector: string, label: string, kind: 'dom' | 'phaser' = 'dom'): DomNodeInfo {
  return {
    selector,
    label,
    kind,
    found: false,
    rect: emptyRect(),
    clientWidth: 0,
    clientHeight: 0,
    scrollHeight: 0,
    computed: emptyComputed(),
    styleHeight: 'n/a',
    inlineHeight: 'auto',
  };
}

/* ------------------------------------------------------------------ */
/*  DOM / CSS / Meta probes                                            */
/* ------------------------------------------------------------------ */

function collectDomNode(selector: string, label: string): DomNodeInfo {
  let el: Element | null = null;
  try {
    el = document.querySelector(selector);
  } catch {
    el = null;
  }
  if (!el) return emptyDomNode(selector, label, 'dom');
  const r = el.getBoundingClientRect();
  const cs = window.getComputedStyle(el);
  const computed: Record<string, string> = {};
  for (const key of COMPUTED_KEYS) {
    let value = '';
    try {
      value = cs[key] || '';
    } catch {
      value = '';
    }
    computed[key] = value || 'n/a';
  }
  const inputStyle = el instanceof HTMLElement ? el.style : null;
  const info: DomNodeInfo = {
    selector,
    label,
    kind: 'dom',
    found: true,
    rect: toRect(r),
    clientWidth: n(el.clientWidth),
    clientHeight: n(el.clientHeight),
    scrollHeight: n(el.scrollHeight),
    computed,
    styleHeight: cs.height || 'n/a',
    inlineHeight: inputStyle?.height || 'auto',
  };
  if (el instanceof HTMLCanvasElement) {
    info.attrWidth = n(el.width);
    info.attrHeight = n(el.height);
  }
  return info;
}

/**
 * 用临时离屏探针实测 CSS 单位的真实像素值（不是只读字符串）。
 * 每个高度单位写入探针 height 后读取 getBoundingClientRect().height；
 * safe-area 与环境变量通过 padding / var() 计算值读取。
 */
function measureCssUnits(): Record<string, number> {
  const out: Record<string, number> = {
    '100vh': 0,
    '100svh': 0,
    '100lvh': 0,
    '100dvh': 0,
    safeTop: 0,
    safeRight: 0,
    safeBottom: 0,
    safeLeft: 0,
    '--kb-vh': 0,
    '--kb-game-h': 0,
  };
  if (!document.body) return out;
  const probe = document.createElement('div');
  probe.setAttribute('aria-hidden', 'true');
  probe.style.cssText =
    'position:fixed;top:0;left:0;width:1px;height:0;padding:0;border:0;margin:0;'
    + 'box-sizing:content-box;visibility:hidden;pointer-events:none;z-index:-1;';
  document.body.appendChild(probe);
  try {
    const measureHeight = (cssHeight: string): number => {
      probe.style.padding = '0px';
      probe.style.height = cssHeight;
      const rect = probe.getBoundingClientRect();
      const cs = window.getComputedStyle(probe);
      const comp = parseFloat(cs.height);
      const value = Number.isFinite(rect.height) && rect.height > 0
        ? rect.height
        : (Number.isFinite(comp) ? comp : 0);
      probe.style.height = '0px';
      return r2(value);
    };
    const measureInset = (side: 'Top' | 'Right' | 'Bottom' | 'Left'): number => {
      probe.style.height = '0px';
      probe.style.padding = '0px';
      probe.style[`padding${side}` as 'paddingTop'] = `env(safe-area-inset-${side.toLowerCase()}, 0px)`;
      const cs = window.getComputedStyle(probe);
      const raw = cs[`padding${side}` as 'paddingTop'];
      const v = parseFloat(raw);
      probe.style[`padding${side}` as 'paddingTop'] = '0px';
      return r2(Number.isFinite(v) ? v : 0);
    };

    out['100vh'] = measureHeight('100vh');
    out['100svh'] = measureHeight('100svh');
    out['100lvh'] = measureHeight('100lvh');
    out['100dvh'] = measureHeight('100dvh');
    out.safeTop = measureInset('Top');
    out.safeRight = measureInset('Right');
    out.safeBottom = measureInset('Bottom');
    out.safeLeft = measureInset('Left');
    out['--kb-vh'] = measureHeight('var(--kb-vh, 0px)');
    out['--kb-game-h'] = measureHeight('var(--kb-game-h, 0px)');
  } catch {
    /* keep zeros — never let a CSS probe break sampling */
  } finally {
    probe.remove();
  }
  return out;
}

/* ------------------------------------------------------------------ */
/*  Phaser internals                                                   */
/* ------------------------------------------------------------------ */

function zeroScale(): ScaleInfo {
  return {
    width: 0,
    height: 0,
    gameSize: { width: 0, height: 0 },
    baseSize: { width: 0, height: 0 },
    displaySize: { width: 0, height: 0 },
    canvasBounds: { x: 0, y: 0, width: 0, height: 0 },
    scaleMode: 0,
    autoCenter: 0,
    zoom: 1,
    parentSize: { width: 0, height: 0 },
  };
}

function zeroLayer(): BgLayerInfo {
  return { role: 'none', key: 'none', y: 0, displayHeight: 0, height: 0, originY: 0.5, bottom: 0 };
}

function emptyTitleBg(): TitleBgInfo {
  return { found: false, texture: 'none', y: 0, displayHeight: 0, height: 0, originY: 0.5, top: 0, bottom: 0 };
}

function emptyGameBg(): GameBgInfo {
  return { found: false, layers: [], fxLayers: [], maxBottom: 0, primary: zeroLayer() };
}

function collectScale(game: Game): ScaleInfo {
  try {
    const s = game.scale as unknown as {
      width?: number;
      height?: number;
      gameSize?: { width?: number; height?: number };
      baseSize?: { width?: number; height?: number };
      displaySize?: { width?: number; height?: number };
      canvasBounds?: { x?: number; y?: number; width?: number; height?: number };
      scaleMode?: number;
      autoCenter?: number;
      zoom?: number;
      parentSize?: { width?: number; height?: number };
    };
    const gs = s?.gameSize ?? {};
    const bs = s?.baseSize ?? {};
    const ds = s?.displaySize ?? {};
    const cb = s?.canvasBounds ?? {};
    const ps = s?.parentSize ?? {};
    return {
      width: r2(n(s?.width, n(gs.width, GAME_WIDTH))),
      height: r2(n(s?.height, n(gs.height, GAME_HEIGHT))),
      gameSize: { width: r2(n(gs.width)), height: r2(n(gs.height)) },
      baseSize: { width: r2(n(bs.width)), height: r2(n(bs.height)) },
      displaySize: { width: r2(n(ds.width)), height: r2(n(ds.height)) },
      canvasBounds: {
        x: r2(n(cb.x)),
        y: r2(n(cb.y)),
        width: r2(n(cb.width)),
        height: r2(n(cb.height)),
      },
      scaleMode: n(s?.scaleMode, 0),
      autoCenter: n(s?.autoCenter, 0),
      zoom: r2(n(s?.zoom, 1)),
      parentSize: { width: r2(n(ps.width)), height: r2(n(ps.height)) },
    };
  } catch {
    return zeroScale();
  }
}

function mapBgLayers(list: unknown): BgLayerInfo[] {
  if (!Array.isArray(list)) return [];
  const out: BgLayerInfo[] = [];
  for (const item of list) {
    try {
      const entry = item as {
        sprite?: {
          displayHeight?: number;
          height?: number;
          y?: number;
          originY?: number;
          scene?: unknown;
        };
        def?: { role?: string; key?: string };
      };
      const sp = entry?.sprite;
      if (!sp || !sp.scene) continue;
      const dh = n(sp.displayHeight, n(sp.height, 0));
      const h = n(sp.height, 0);
      const y = n(sp.y, 0);
      const oy = n(sp.originY, 0.5);
      out.push({
        role: String(entry.def?.role ?? 'layer'),
        key: String(entry.def?.key ?? ''),
        y: r2(y),
        displayHeight: r2(dh),
        height: r2(h),
        originY: r2(oy),
        bottom: r2(y + dh * (1 - oy)),
      });
    } catch {
      /* skip broken layer */
    }
  }
  return out;
}

function sceneAlive(scene: Phaser.Scene | null): boolean {
  if (!scene) return false;
  try {
    const sys = scene.sys as unknown as { isActive?: () => boolean; isPaused?: () => boolean } | undefined;
    return !!(sys && (sys.isActive?.() || sys.isPaused?.()));
  } catch {
    return false;
  }
}

function safeGetScene(game: Game, key: string): Phaser.Scene | null {
  try {
    return game.scene.getScene(key) ?? null;
  } catch {
    return null;
  }
}

function collectHudNode(game: Game | null, name: 'bottomHud' | 'topHud', canvasRect: DOMRect): DomNodeInfo {
  const label = name;
  const selector = `${name} (Phaser container)`;
  if (!game) return emptyDomNode(selector, label, 'phaser');
  try {
    const hud = safeGetScene(game, 'HUDScene') as unknown as Record<string, unknown> | null;
    if (!hud) return emptyDomNode(selector, label, 'phaser');
    const container = hud[name] as unknown as {
      scene?: unknown;
      x?: number;
      y?: number;
      getBounds?: () => { x: number; y: number; width: number; height: number };
    } | undefined;
    if (!container || !container.scene) return emptyDomNode(selector, label, 'phaser');
    const scale = collectScale(game);
    const sw = scale.width > 0 ? scale.width : GAME_WIDTH;
    const sh = scale.height > 0 ? scale.height : GAME_HEIGHT;
    const sx = canvasRect.width > 0 ? canvasRect.width / sw : 1;
    const sy = canvasRect.height > 0 ? canvasRect.height / sh : 1;
    const bounds = typeof container.getBounds === 'function'
      ? container.getBounds()
      : { x: n(container.x, 0), y: n(container.y, 0), width: sw, height: 0 };
    const bx = n(bounds?.x, 0);
    const by = n(bounds?.y, 0);
    const bw = n(bounds?.width, 0);
    const bh = n(bounds?.height, 0);
    const left = canvasRect.left + bx * sx;
    const top = canvasRect.top + by * sy;
    const width = bw * sx;
    const height = bh * sy;
    return {
      selector,
      label,
      kind: 'phaser',
      found: true,
      rect: {
        top: r2(top),
        bottom: r2(top + height),
        left: r2(left),
        right: r2(left + width),
        width: r2(width),
        height: r2(height),
      },
      clientWidth: Math.round(bw),
      clientHeight: Math.round(bh),
      scrollHeight: Math.round(bh),
      styleHeight: `${r2(bh)}px`,
      inlineHeight: 'auto',
      computed: {
        position: 'canvas',
        top: `${r2(by)}px`,
        bottom: `${r2(by + bh)}px`,
        height: `${r2(bh)}px`,
        minHeight: 'n/a',
        maxHeight: 'n/a',
        paddingTop: '0px',
        paddingBottom: '0px',
        marginBottom: '0px',
        transform: `translate(${r2(n(container.x, 0))}px, ${r2(n(container.y, 0))}px)`,
        overflow: 'hidden',
        backgroundColor: 'canvas',
      },
    };
  } catch {
    return emptyDomNode(selector, label, 'phaser');
  }
}

function collectBackground(
  game: Game | null,
  canvasRect: DOMRect,
  scaleInfo: ScaleInfo,
): {
  titleBg: TitleBgInfo;
  gameBg: GameBgInfo;
  bgSource: 'titleBg' | 'gameBg' | 'none';
  bgBottomGame: number;
  bgBottomCss: number;
} {
  let titleBg = emptyTitleBg();
  let gameBg = emptyGameBg();
  const titleScene = game ? safeGetScene(game, 'TitleScene') : null;
  const gameScene = game ? safeGetScene(game, 'GameScene') : null;

  if (titleScene && sceneAlive(titleScene)) {
    try {
      const bg = (titleScene as unknown as {
        bgImage?: {
          scene?: unknown;
          y?: number;
          displayHeight?: number;
          height?: number;
          originY?: number;
          texture?: { key?: string };
        } | null;
      }).bgImage;
      if (bg && bg.scene) {
        const dh = n(bg.displayHeight, n(bg.height, 0));
        const h = n(bg.height, 0);
        const y = n(bg.y, 0);
        const oy = n(bg.originY, 0.5);
        titleBg = {
          found: true,
          texture: String(bg.texture?.key ?? ''),
          y: r2(y),
          displayHeight: r2(dh),
          height: r2(h),
          originY: r2(oy),
          top: r2(y - dh * oy),
          bottom: r2(y + dh * (1 - oy)),
        };
      }
    } catch {
      titleBg = emptyTitleBg();
    }
  }

  const gameSceneAlive = sceneAlive(gameScene);
  if (gameScene && gameSceneAlive) {
    try {
      const bgSystem = (gameScene as unknown as {
        bg?: { layers?: unknown; fxLayers?: unknown } | null;
      }).bg;
      if (bgSystem) {
        const layers = mapBgLayers(bgSystem.layers);
        const fxLayers = mapBgLayers(bgSystem.fxLayers);
        const all = layers.concat(fxLayers);
        const maxBottom = all.length > 0 ? Math.max(...all.map((l) => l.bottom)) : 0;
        const primary = layers.find((l) => l.role === 'L3_GROUND') ?? layers[0] ?? fxLayers[0] ?? zeroLayer();
        gameBg = {
          found: all.length > 0,
          layers,
          fxLayers,
          maxBottom: r2(maxBottom),
          primary,
        };
      }
    } catch {
      gameBg = emptyGameBg();
    }
  }

  let bgSource: 'titleBg' | 'gameBg' | 'none' = 'none';
  let bgBottomGame = 0;
  if (gameSceneAlive && gameBg.found) {
    bgSource = 'gameBg';
    bgBottomGame = gameBg.maxBottom;
  } else if (titleBg.found) {
    bgSource = 'titleBg';
    bgBottomGame = titleBg.bottom;
  } else if (gameSceneAlive && gameBg.found === false) {
    bgSource = 'gameBg';
    bgBottomGame = gameBg.maxBottom;
  }

  const scaleH = scaleInfo.height > 0 ? scaleInfo.height : GAME_HEIGHT;
  const bgBottomCss = r2(
    canvasRect.height > 0 ? canvasRect.top + (bgBottomGame / Math.max(1, scaleH)) * canvasRect.height : 0,
  );
  return { titleBg, gameBg, bgSource, bgBottomGame: r2(bgBottomGame), bgBottomCss };
}

function collectPhaser(game: Game | null, canvasRect: DOMRect): {
  found: boolean;
  scale: ScaleInfo;
  scenes: string[];
  cameras: Record<string, CameraInfo>;
  background: {
    titleBg: TitleBgInfo;
    gameBg: GameBgInfo;
    bgSource: 'titleBg' | 'gameBg' | 'none';
    bgBottomGame: number;
    bgBottomCss: number;
    constants: {
      GAME_WIDTH: number;
      GAME_HEIGHT: number;
      BASE_HEIGHT: number;
      SAFE_TOP: number;
      SAFE_BOTTOM: number;
    };
  };
} {
  const constants = {
    GAME_WIDTH: n(GAME_WIDTH),
    GAME_HEIGHT: n(GAME_HEIGHT),
    BASE_HEIGHT: n(BASE_HEIGHT),
    SAFE_TOP: r2(n(SAFE_TOP)),
    SAFE_BOTTOM: r2(n(SAFE_BOTTOM)),
  };
  if (!game) {
    return {
      found: false,
      scale: zeroScale(),
      scenes: [],
      cameras: {},
      background: {
        titleBg: emptyTitleBg(),
        gameBg: emptyGameBg(),
        bgSource: 'none',
        bgBottomGame: 0,
        bgBottomCss: 0,
        constants,
      },
    };
  }
  const scale = collectScale(game);
  const scenes: string[] = [];
  const cameras: Record<string, CameraInfo> = {};
  try {
    const active = game.scene.getScenes(true);
    for (const scene of active) {
      const key = String(scene.sys?.settings?.key ?? '');
      scenes.push(key);
      const cam = scene.cameras?.main;
      cameras[key] = {
        x: r2(n(cam?.x)),
        y: r2(n(cam?.y)),
        width: r2(n(cam?.width)),
        height: r2(n(cam?.height)),
        zoom: r2(n(cam?.zoom, 1)),
        scrollX: r2(n(cam?.scrollX)),
        scrollY: r2(n(cam?.scrollY)),
      };
    }
  } catch {
    /* ignore scene enumeration errors */
  }
  const background = collectBackground(game, canvasRect, scale);
  return {
    found: true,
    scale,
    scenes,
    cameras,
    background: { ...background, constants },
  };
}

/* ------------------------------------------------------------------ */
/*  Canvas bottom color sampling                                       */
/* ------------------------------------------------------------------ */

function sampleCanvas2D(canvas: HTMLCanvasElement | null): ColorSample {
  const base: ColorSample = {
    readable: false,
    method: 'none',
    x: 0,
    y: 0,
    hex: 'unreadable',
    rgba: 'unreadable',
    alpha: 0,
  };
  if (!canvas || canvas.width < 2 || canvas.height < 2) return base;
  const x = Math.floor(canvas.width / 2);
  const y = canvas.height - 2;
  try {
    const tmp = document.createElement('canvas');
    tmp.width = 1;
    tmp.height = 1;
    const ctx = tmp.getContext('2d', { willReadFrequently: true });
    if (!ctx) return { ...base, x, y };
    ctx.drawImage(canvas, x, y, 1, 1, 0, 0, 1, 1);
    const d = ctx.getImageData(0, 0, 1, 1).data;
    const r = clampByte(d[0]);
    const g = clampByte(d[1]);
    const b = clampByte(d[2]);
    const a = clampByte(d[3]);
    if (a === 0) return { ...base, x, y };
    return {
      readable: true,
      method: '2d',
      x,
      y,
      hex: rgbHex(r, g, b),
      rgba: `rgba(${r}, ${g}, ${b}, ${a})`,
      alpha: a,
    };
  } catch {
    return { ...base, x, y };
  }
}

function rendererSupportsSnapshot(game: Game | null): boolean {
  if (!game) return false;
  try {
    const r = game.renderer as unknown as { snapshotPixel?: unknown } | undefined;
    return typeof r?.snapshotPixel === 'function';
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ */
/*  Snapshot assembly                                                  */
/* ------------------------------------------------------------------ */

function makePendingDetail(x: number, y: number): ColorDetail {
  return { x, y, method: 'pending', rgba: 'pending', alpha: 0, readable: false };
}

function collectSnapshot(game: Game | null): ViewportSnapshot {
  const canvasEl = document.querySelector<HTMLCanvasElement>('#game-container canvas');
  const canvasRect = canvasEl ? canvasEl.getBoundingClientRect() : new DOMRect(0, 0, 0, 0);

  const dom = {
    html: collectDomNode('html', 'html'),
    body: collectDomNode('body', 'body'),
    stageFrame: collectDomNode('#stage-frame', 'stageFrame'),
    gameContainer: collectDomNode('#game-container', 'gameContainer'),
    canvas: collectDomNode('#game-container canvas', 'canvas'),
    bottomHud: collectHudNode(game, 'bottomHud', canvasRect),
    topHud: collectHudNode(game, 'topHud', canvasRect),
  };

  const cssUnitsPx = measureCssUnits();
  const ua = navigator.userAgent || '';
  const platform = navigator.platform || '';
  const maxTouchPoints = n(navigator.maxTouchPoints, 0);
  const isIOS = /iPhone|iPad|iPod/i.test(ua) || (platform === 'MacIntel' && maxTouchPoints > 1);

  const scr = window.screen;
  const screenInfo = {
    width: n(scr?.width),
    height: n(scr?.height),
    availWidth: n(scr?.availWidth),
    availHeight: n(scr?.availHeight),
    colorDepth: n(scr?.colorDepth),
  };

  let orientation = '';
  try {
    orientation = String(window.screen?.orientation?.type || '');
  } catch {
    orientation = '';
  }
  if (!orientation) {
    const legacy = (window as unknown as { orientation?: number }).orientation;
    if (typeof legacy === 'number') {
      const deg = Math.abs(legacy);
      orientation = deg === 90 || deg === 270 ? 'landscape' : 'portrait';
    } else {
      orientation = window.innerWidth > window.innerHeight ? 'landscape' : 'portrait';
    }
  }

  const vv = window.visualViewport;
  const visualViewport = {
    available: !!vv,
    width: r2(n(vv?.width, n(window.innerWidth))),
    height: r2(n(vv?.height, n(window.innerHeight))),
    offsetTop: r2(n(vv?.offsetTop)),
    offsetLeft: r2(n(vv?.offsetLeft)),
    pageTop: r2(n(vv?.pageTop)),
    pageLeft: r2(n(vv?.pageLeft)),
    scale: r2(n(vv?.scale, 1)),
  };

  const hasSwController = (() => {
    try {
      return 'serviceWorker' in navigator && !!navigator.serviceWorker.controller;
    } catch {
      return false;
    }
  })();

  const phaser = collectPhaser(game, canvasRect);

  const screenH = screenInfo.height;
  const innerH = n(window.innerHeight);
  const stageBottom = n(dom.stageFrame.rect.bottom);
  const containerBottom = n(dom.gameContainer.rect.bottom);
  const canvasBottom = n(dom.canvas.rect.bottom);
  const safeBottom = n(cssUnitsPx.safeBottom);
  const dvh = n(cssUnitsPx['100dvh']);
  const lvh = n(cssUnitsPx['100lvh']);

  const asyncColor = rendererSupportsSnapshot(game) && !!canvasEl && canvasEl.width >= 2 && canvasEl.height >= 2;
  const syncColor = sampleCanvas2D(canvasEl);
  const colorPending = asyncColor;
  const colorPos = canvasEl ? {
    x: Math.floor(canvasEl.width / 2),
    y: canvasEl.height - 2,
  } : { x: 0, y: 0 };

  const deltas: DeltasInfo = {
    screenH_minus_innerH: r2(screenH - innerH),
    screenH_minus_dvh: r2(screenH - dvh),
    screenH_minus_lvh: r2(screenH - lvh),
    screenH_minus_stageFrameBottom: r2(screenH - stageBottom),
    screenH_minus_containerBottom: r2(screenH - containerBottom),
    screenH_minus_canvasBottom: r2(screenH - canvasBottom),
    innerH_minus_canvasBottom: r2(innerH - canvasBottom),
    canvasBottom_minus_safeBottom: r2(canvasBottom - safeBottom),
    bgBottom_minus_canvasBottom: r2(phaser.background.bgBottomCss - canvasBottom),
    colorAtSampledBottom: colorPending ? 'pending' : (syncColor.readable ? syncColor.hex : 'unreadable'),
    colorAtSampledBottomDetail: colorPending
      ? makePendingDetail(colorPos.x, colorPos.y)
      : { x: syncColor.x, y: syncColor.y, method: syncColor.method, rgba: syncColor.rgba, alpha: syncColor.alpha, readable: syncColor.readable },
  };
  const isClippedByBody = n(dom.body.rect.bottom) < n(dom.canvas.rect.bottom);

  return {
    environment: {
      userAgent: ua,
      platform,
      maxTouchPoints,
      isIOS,
      displayMode: {
        standaloneMedia: safeMatchMedia('(display-mode: standalone)'),
        fullscreenMedia: safeMatchMedia('(display-mode: fullscreen)'),
        navigatorStandalone: (navigator as Navigator & { standalone?: boolean }).standalone === true,
        htmlClasses: document.documentElement.className || '',
      },
      appVersion: APP_VERSION,
      locationHref: window.location.href,
      referrer: document.referrer || '',
      hasSwController,
      timestamp: new Date().toISOString(),
    },
    meta: {
      metaViewport: metaContent('meta[name="viewport"]'),
      metaStatusBarStyle: metaContent('meta[name="apple-mobile-web-app-status-bar-style"]'),
      metaThemeColor: metaContent('meta[name="theme-color"]'),
      cssUnitsPx,
    },
    screen: screenInfo,
    devicePixelRatio: r2(n(window.devicePixelRatio, 1)),
    orientation,
    window: {
      innerWidth: r2(n(window.innerWidth)),
      innerHeight: r2(n(window.innerHeight)),
      outerWidth: r2(n(window.outerWidth)),
      outerHeight: r2(n(window.outerHeight)),
      scrollX: r2(n(window.scrollX)),
      scrollY: r2(n(window.scrollY)),
    },
    visualViewport,
    stageFrame: {
      styleHeight: dom.stageFrame.styleHeight,
      inlineHeight: dom.stageFrame.inlineHeight,
    },
    isClippedByBody,
    dom,
    phaser,
    deltas,
  };
}

/* ------------------------------------------------------------------ */
/*  Module state                                                       */
/* ------------------------------------------------------------------ */

let gameRef: Game | null = null;
let panelEl: HTMLElement | null = null;
let guideEl: HTMLElement | null = null;
let capsuleEl: HTMLButtonElement | null = null;
let cyanLineObj: Phaser.GameObjects.Rectangle | null = null;
let guidesOn = false;
let currentData: ViewportSnapshot | null = null;
let styleInjected = false;
let apiInstalled = false;
let colorToken = 0;
let colorWaiters: Array<() => void> = [];
let resizeTimer: number | null = null;
let toastTimer: number | null = null;

const VP_CSS = `
#${CAPSULE_ID}{position:fixed;right:calc(env(safe-area-inset-right,0px) + 3px);top:50%;transform:translateY(-50%);z-index:9400;display:none;align-items:center;justify-content:center;width:28px;height:38px;padding:0;margin:0;border-radius:999px;border:1px solid rgba(95,232,255,.6);background:rgba(4,12,28,.55);color:#cfefff;font:800 10px/1 ui-monospace,Consolas,monospace;letter-spacing:.4px;opacity:.4;pointer-events:auto;touch-action:manipulation;-webkit-user-select:none;user-select:none;cursor:pointer;backdrop-filter:blur(4px);-webkit-backdrop-filter:blur(4px);-webkit-tap-highlight-color:transparent;}
body.kb-game #${CAPSULE_ID}{display:flex;}
#${CAPSULE_ID}:active{opacity:.95;}
body.kb-vp-open #${CAPSULE_ID}{display:none !important;}
#${PANEL_ID}{position:fixed;inset:0;z-index:12500;display:flex;justify-content:center;align-items:flex-start;padding:calc(env(safe-area-inset-top,0px) + 8px) 8px 0;background:linear-gradient(180deg,rgba(2,4,12,.42) 0%,rgba(2,4,12,.08) 60%,rgba(2,4,12,0) 100%);pointer-events:auto;touch-action:manipulation;font-family:"PingFang SC","Microsoft YaHei","Segoe UI",sans-serif;color:#eaf6ff;-webkit-tap-highlight-color:transparent;}
#${PANEL_ID} *{box-sizing:border-box;-webkit-tap-highlight-color:transparent;}
#${PANEL_ID} .kb-vp-card{pointer-events:auto;width:min(600px,100%);max-height:60vh;display:flex;flex-direction:column;gap:7px;padding:11px;border-radius:16px;border:1px solid rgba(95,232,255,.55);background:rgba(6,12,26,.97);box-shadow:0 18px 60px rgba(0,0,0,.65),0 0 0 1px rgba(0,0,0,.5);overflow-y:auto;-webkit-overflow-scrolling:touch;touch-action:pan-y;}
#${PANEL_ID} .kb-vp-head{display:flex;align-items:flex-start;justify-content:space-between;gap:8px;}
#${PANEL_ID} h2{margin:0;font-size:15px;line-height:1.25;font-weight:800;letter-spacing:.3px;color:#f4fbff;}
#${PANEL_ID} h2 span{display:inline-block;margin-left:5px;padding:1px 6px;border:1px solid rgba(95,232,255,.5);border-radius:999px;font-size:10px;font-weight:700;color:#5fe8ff;vertical-align:middle;}
#${PANEL_ID} .kb-vp-sub{margin:3px 0 0;font:500 10.5px/1.4 ui-monospace,Consolas,monospace;color:#8aa2bd;word-break:break-all;}
#${PANEL_ID} .kb-vp-x{flex:0 0 auto;width:34px;height:34px;padding:0;border-radius:10px;border:1px solid rgba(95,232,255,.35);background:rgba(13,28,51,.9);color:#cfeaff;font:800 16px/1 inherit;font-family:inherit;cursor:pointer;touch-action:manipulation;}
#${PANEL_ID} .kb-vp-actions{display:grid;grid-template-columns:1fr 1fr;gap:6px;}
#${PANEL_ID} button.kb-vp-btn{min-height:38px;padding:6px 8px;border-radius:10px;border:1.5px solid rgba(79,136,196,.45);background:rgba(13,28,51,.94);color:#cfeaff;font-family:inherit;font-size:12px;line-height:1.2;font-weight:800;cursor:pointer;touch-action:manipulation;}
#${PANEL_ID} button.kb-vp-btn.primary{border-color:#5fe8ff;background:rgba(20,70,96,.92);color:#f4fbff;}
#${PANEL_ID} button.kb-vp-btn.is-on{border-color:#ff4fd8;background:rgba(64,18,64,.9);color:#ffe6fb;}
#${PANEL_ID} .kb-vp-status{min-height:16px;font-size:11px;line-height:1.4;color:#5cff9d;}
#${PANEL_ID} .kb-vp-status.warn{color:#ffc857;}
#${PANEL_ID} .kb-vp-quick{display:flex;flex-wrap:wrap;gap:4px;}
#${PANEL_ID} .kb-vp-chip{display:inline-block;padding:3px 6px;border-radius:6px;border:1px solid rgba(95,232,255,.25);background:rgba(10,24,44,.9);color:#b9d4ee;font:600 10px/1.2 ui-monospace,Consolas,monospace;white-space:nowrap;}
#${PANEL_ID} .kb-vp-chip.bad{border-color:rgba(255,90,110,.75);background:rgba(60,12,22,.8);color:#ffb3bd;}
#${PANEL_ID} .kb-vp-chip.ok{border-color:rgba(92,255,157,.55);background:rgba(8,32,22,.8);color:#b9ffd6;}
#${PANEL_ID} textarea{display:block;width:100%;min-height:140px;flex:1 1 auto;resize:vertical;margin:0;padding:8px;border-radius:10px;border:1px solid rgba(95,232,255,.3);background:#040a16;color:#cfe8ff;font:500 10.5px/1.45 ui-monospace,Consolas,"Courier New",monospace;white-space:pre;overflow:auto;touch-action:auto;-webkit-user-select:text;user-select:text;outline:none;}
#${GUIDES_ID}{position:fixed;inset:0;z-index:12200;pointer-events:none;overflow:hidden;font-family:ui-monospace,Consolas,monospace;}
#${GUIDES_ID} .kb-vp-guide{position:absolute;height:1px;pointer-events:none;box-shadow:0 1px 0 rgba(0,0,0,.8);}
#${GUIDES_ID} .kb-vp-guide span{position:absolute;top:-16px;display:block;padding:1px 5px;border-radius:4px;color:#03060f;font:800 9.5px/1.35 ui-monospace,Consolas,monospace;white-space:nowrap;pointer-events:none;box-shadow:0 2px 6px rgba(0,0,0,.6);}
`;

function ensureStyle(): void {
  if (styleInjected && document.getElementById(STYLE_ID)) return;
  const existing = document.getElementById(STYLE_ID);
  if (existing) {
    styleInjected = true;
    return;
  }
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = VP_CSS;
  document.head.appendChild(style);
  styleInjected = true;
}

function installShield(node: HTMLElement): void {
  const stop = (event: Event): void => {
    event.stopPropagation();
  };
  for (const type of SHIELD_EVENTS) {
    try {
      node.addEventListener(type, stop, { passive: true });
    } catch {
      node.addEventListener(type, stop);
    }
  }
}

/* ------------------------------------------------------------------ */
/*  Capsule (?vpdebug=1)                                               */
/* ------------------------------------------------------------------ */

function mountCapsule(): void {
  if (capsuleEl && capsuleEl.isConnected) return;
  ensureStyle();
  const btn = document.createElement('button');
  btn.id = CAPSULE_ID;
  btn.type = 'button';
  btn.textContent = 'VP';
  btn.setAttribute('aria-label', '视口取证 (iOS)');
  btn.title = '视口取证 (iOS)';
  installShield(btn);
  btn.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    openViewportDiagnostics();
  });
  document.body.appendChild(btn);
  capsuleEl = btn;
}

/* ------------------------------------------------------------------ */
/*  Guides: 3 DOM lines + 1 cyan pixel line inside Phaser canvas       */
/* ------------------------------------------------------------------ */

function ensureGuidesDom(): HTMLElement {
  if (guideEl && guideEl.isConnected) return guideEl;
  const root = document.createElement('div');
  root.id = GUIDES_ID;
  root.setAttribute('aria-hidden', 'true');
  const defs: Array<{ key: string; label: string; color: string; align: 'left' | 'center' | 'right' }> = [
    { key: 'stageFrame', label: '#stage-frame 底边', color: '#2bff6a', align: 'left' },
    { key: 'gameContainer', label: '#game-container 底边', color: '#ff3348', align: 'center' },
    { key: 'canvas', label: '<canvas> 物理底边', color: '#ff4fd8', align: 'right' },
  ];
  for (const def of defs) {
    const line = document.createElement('div');
    line.className = 'kb-vp-guide';
    line.dataset.guide = def.key;
    line.style.background = def.color;
    const tag = document.createElement('span');
    tag.dataset.label = def.key;
    tag.style.background = def.color;
    if (def.align === 'left') tag.style.left = '6px';
    else if (def.align === 'center') {
      tag.style.left = '50%';
      tag.style.transform = 'translateX(-50%)';
    } else tag.style.right = '6px';
    tag.textContent = `${def.label} 0px`;
    line.appendChild(tag);
    root.appendChild(line);
  }
  document.body.appendChild(root);
  guideEl = root;
  return root;
}

function positionGuideLines(): void {
  if (!guideEl) return;
  const defs: Array<{ key: string; selector: string; label: string }> = [
    { key: 'stageFrame', selector: '#stage-frame', label: '#stage-frame 底边' },
    { key: 'gameContainer', selector: '#game-container', label: '#game-container 底边' },
    { key: 'canvas', selector: '#game-container canvas', label: '<canvas> 物理底边' },
  ];
  for (const def of defs) {
    const line = guideEl.querySelector<HTMLElement>(`.kb-vp-guide[data-guide="${def.key}"]`);
    if (!line) continue;
    let target: Element | null = null;
    try {
      target = document.querySelector(def.selector);
    } catch {
      target = null;
    }
    if (!target) {
      line.style.display = 'none';
      continue;
    }
    const rect = target.getBoundingClientRect();
    const left = Math.max(0, rect.left);
    const width = Math.max(1, Math.min(rect.width, Math.max(1, window.innerWidth - left)));
    line.style.display = 'block';
    line.style.left = `${r2(left)}px`;
    line.style.width = `${r2(width)}px`;
    line.style.top = `${r2(rect.bottom - 1)}px`;
    const tag = line.querySelector<HTMLElement>('span');
    if (tag) tag.textContent = `${def.label} ${r2(rect.bottom)}px`;
  }
}

function removeCyanLine(): void {
  if (cyanLineObj) {
    try {
      cyanLineObj.destroy();
    } catch {
      /* already destroyed by scene shutdown */
    }
    cyanLineObj = null;
  }
  // Safety sweep: in case a scene restart left a named object behind.
  if (gameRef) {
    try {
      for (const scene of gameRef.scene.getScenes(true)) {
        const list = (scene.children as unknown as { list?: Array<{ name?: string; destroy?: () => void }> } | undefined)?.list;
        if (!Array.isArray(list)) continue;
        for (const child of list.slice()) {
          if (child?.name === CYAN_LINE_NAME) {
            try {
              child.destroy?.();
            } catch {
              /* ignore */
            }
          }
        }
      }
    } catch {
      /* ignore */
    }
  }
}

function ensureCyanLine(): void {
  if (cyanLineObj && cyanLineObj.scene) return;
  cyanLineObj = null;
  if (!gameRef) return;
  try {
    const active = gameRef.scene.getScenes(true);
    if (active.length === 0) return;
    const target = active.find((s) => s.sys?.settings?.key === 'HUDScene') ?? active[active.length - 1];
    const scale = collectScale(gameRef);
    const w = scale.width > 0 ? scale.width : GAME_WIDTH;
    const h = scale.height > 0 ? scale.height : GAME_HEIGHT;
    const line = target.add.rectangle(w / 2, h - 2, w, 3, 0x00ffff, 1);
    line.setOrigin(0.5, 0.5);
    line.setDepth(999999);
    line.setScrollFactor(0);
    line.setName(CYAN_LINE_NAME);
    cyanLineObj = line;
  } catch {
    cyanLineObj = null;
  }
}

function clearGuidesInternal(): void {
  guidesOn = false;
  if (guideEl) {
    guideEl.remove();
    guideEl = null;
  }
  removeCyanLine();
  updateGuideButton();
}

/* ------------------------------------------------------------------ */
/*  Panel rendering                                                    */
/* ------------------------------------------------------------------ */

function setStatus(text: string, warn = false): void {
  const node = panelEl?.querySelector<HTMLElement>('[data-vp-role="status"]');
  if (!node) return;
  node.textContent = text;
  node.classList.toggle('warn', warn);
  if (toastTimer !== null) {
    window.clearTimeout(toastTimer);
    toastTimer = null;
  }
}

function updateGuideButton(): void {
  const btn = panelEl?.querySelector<HTMLButtonElement>('[data-vp-act="guides"]');
  if (!btn) return;
  btn.textContent = `三色底边参考线：${guidesOn ? '开' : '关'}`;
  btn.classList.toggle('is-on', guidesOn);
  btn.setAttribute('aria-pressed', guidesOn ? 'true' : 'false');
}

function buildQuickChips(data: ViewportSnapshot): string {
  const d = data.deltas;
  const chip = (label: string, value: string, cls = ''): string =>
    `<span class="kb-vp-chip${cls ? ` ${cls}` : ''}">${label} ${value}</span>`;
  const bad = (v: number): string => (Math.abs(v) > 0.75 ? ' bad' : ' ok');
  const fmt = (v: number): string => `${v > 0 ? '+' : ''}${v}`;
  const color = d.colorAtSampledBottom;
  const colorCls = color === 'pending' ? '' : (color === 'unreadable' ? ' bad' : ' ok');
  return [
    chip('屏高−innerH', fmt(d.screenH_minus_innerH), bad(d.screenH_minus_innerH)),
    chip('屏高−dvh', fmt(d.screenH_minus_dvh), bad(d.screenH_minus_dvh)),
    chip('屏高−lvh', fmt(d.screenH_minus_lvh), bad(d.screenH_minus_lvh)),
    chip('屏高−frame底', fmt(d.screenH_minus_stageFrameBottom), bad(d.screenH_minus_stageFrameBottom)),
    chip('屏高−容器底', fmt(d.screenH_minus_containerBottom), bad(d.screenH_minus_containerBottom)),
    chip('屏高−canvas底', fmt(d.screenH_minus_canvasBottom), bad(d.screenH_minus_canvasBottom)),
    chip('innerH−canvas底', fmt(d.innerH_minus_canvasBottom), bad(d.innerH_minus_canvasBottom)),
    chip('canvas底−safeB', fmt(d.canvasBottom_minus_safeBottom), ''),
    chip('bg底−canvas底', fmt(d.bgBottom_minus_canvasBottom), bad(d.bgBottom_minus_canvasBottom)),
    chip('body底−canvas底', fmt(r2(data.dom.body.rect.bottom - data.dom.canvas.rect.bottom)), data.isClippedByBody ? ' bad' : ' ok'),
    chip('bottom取色', color, colorCls),
  ].join('');
}

function renderPanelData(): void {
  if (!panelEl || !currentData) return;
  const json = JSON.stringify(currentData, null, 2);
  const ta = panelEl.querySelector<HTMLTextAreaElement>('[data-vp-role="json"]');
  if (ta) ta.value = json;
  const quick = panelEl.querySelector<HTMLElement>('[data-vp-role="quick"]');
  if (quick) quick.innerHTML = buildQuickChips(currentData);
  const sub = panelEl.querySelector<HTMLElement>('[data-vp-role="sub"]');
  if (sub) {
    const c = currentData.dom.canvas.rect;
    sub.textContent =
      `v${APP_VERSION} · ${currentData.window.innerWidth}×${currentData.window.innerHeight}`
      + ` · DPR ${currentData.devicePixelRatio} · canvas ${r2(c.width)}×${r2(c.height)}`
      + ` · safeB ${currentData.meta.cssUnitsPx.safeBottom}px`
      + ` · clippedByBody ${currentData.isClippedByBody ? 'YES' : 'no'}`;
  }
}

function buildPanel(): HTMLElement {
  ensureStyle();
  const root = document.createElement('div');
  root.id = PANEL_ID;
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', 'iOS 视口与黑条取证');
  root.innerHTML = `
    <div class="kb-vp-card">
      <div class="kb-vp-head">
        <div>
          <h2>iOS 视口与黑条取证<span>READONLY</span></h2>
          <p class="kb-vp-sub" data-vp-role="sub">采样中…</p>
        </div>
        <button type="button" class="kb-vp-x" data-vp-act="close" aria-label="关闭">✕</button>
      </div>
      <div class="kb-vp-actions">
        <button type="button" class="kb-vp-btn primary" data-vp-act="copy">复制诊断 JSON</button>
        <button type="button" class="kb-vp-btn" data-vp-act="guides" aria-pressed="false">三色底边参考线：关</button>
        <button type="button" class="kb-vp-btn" data-vp-act="refresh">刷新采样</button>
        <button type="button" class="kb-vp-btn" data-vp-act="close">关闭</button>
      </div>
      <div class="kb-vp-status" data-vp-role="status" role="status"></div>
      <div class="kb-vp-quick" data-vp-role="quick"></div>
      <textarea data-vp-role="json" readonly spellcheck="false" autocomplete="off" autocapitalize="off" aria-label="诊断 JSON"></textarea>
    </div>`;
  installShield(root);

  const bind = (selector: string, fn: () => void): void => {
    root.querySelectorAll<HTMLButtonElement>(selector).forEach((btn) => {
      btn.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        fn();
      });
    });
  };
  bind('[data-vp-act="copy"]', () => {
    void handleCopy();
  });
  bind('[data-vp-act="guides"]', () => toggleGuides());
  bind('[data-vp-act="refresh"]', () => {
    refreshSample();
    setStatus('已重新采样最新视口数据', false);
  });
  bind('[data-vp-act="close"]', () => closeViewportDiagnostics());
  return root;
}

/* ------------------------------------------------------------------ */
/*  Sampling + async bottom color                                      */
/* ------------------------------------------------------------------ */

function resolveColorWaiters(): void {
  const waiters = colorWaiters;
  colorWaiters = [];
  for (const resolve of waiters) resolve();
}

function waitForColor(timeoutMs: number): Promise<void> {
  if (!currentData || currentData.deltas.colorAtSampledBottom !== 'pending') return Promise.resolve();
  return new Promise((resolve) => {
    let settled = false;
    const done = (): void => {
      if (settled) return;
      settled = true;
      resolve();
    };
    colorWaiters.push(done);
    window.setTimeout(done, timeoutMs);
  });
}

function applyColorSample(sample: ColorSample, token: number, restoreLine: boolean): void {
  if (token !== colorToken || !currentData) return;
  currentData.deltas.colorAtSampledBottom = sample.readable ? sample.hex : 'unreadable';
  currentData.deltas.colorAtSampledBottomDetail = {
    x: sample.x,
    y: sample.y,
    method: sample.method,
    rgba: sample.rgba,
    alpha: sample.alpha,
    readable: sample.readable,
  };
  renderPanelData();
  resolveColorWaiters();
  if (restoreLine && guidesOn && cyanLineObj) cyanLineObj.setVisible(true);
}

function requestAsyncColor(game: Game, canvas: HTMLCanvasElement, token: number, restoreLine: boolean): void {
  const gl = game.renderer as unknown as {
    gl?: { drawingBufferWidth?: number; drawingBufferHeight?: number };
    snapshotPixel?: (x: number, y: number, cb: (color: unknown) => void) => void;
  };
  const bufW = n(gl?.gl?.drawingBufferWidth, canvas.width) || canvas.width;
  const bufH = n(gl?.gl?.drawingBufferHeight, canvas.height) || canvas.height;
  const x = Math.max(0, Math.min(bufW - 1, Math.floor(canvas.width / 2)));
  const y = Math.max(0, Math.min(bufH - 1, canvas.height - 2));
  let settled = false;
  const finish = (sample: ColorSample): void => {
    if (settled) return;
    settled = true;
    // Only the latest request may restore the cyan line (older ones must not un-hide it early).
    applyColorSample(sample, token, token === colorToken && restoreLine);
  };
  if (typeof gl?.snapshotPixel !== 'function') {
    finish(sampleCanvas2D(canvas));
    return;
  }
  try {
    gl.snapshotPixel(x, y, (color: unknown) => {
      const c = color as {
        red?: number;
        green?: number;
        blue?: number;
        alpha?: number;
        r?: number;
        g?: number;
        b?: number;
        a?: number;
      } | null | undefined;
      const rr = clampByte(c?.red ?? c?.r ?? 0);
      const gg = clampByte(c?.green ?? c?.g ?? 0);
      const bb = clampByte(c?.blue ?? c?.b ?? 0);
      const aa = clampByte(c?.alpha ?? c?.a ?? 255);
      finish({
        readable: true,
        method: 'phaser-snapshot',
        x,
        y,
        hex: rgbHex(rr, gg, bb),
        rgba: `rgba(${rr}, ${gg}, ${bb}, ${aa})`,
        alpha: aa,
      });
    });
    window.setTimeout(() => {
      if (settled) return;
      // If Phaser's post-render snapshot never fired, fall back to a 2D read.
      finish(sampleCanvas2D(canvas));
    }, 280);
  } catch {
    finish(sampleCanvas2D(canvas));
  }
}

function refreshSample(): void {
  if (!panelEl) return;
  const hideLine = guidesOn && !!cyanLineObj;
  if (hideLine && cyanLineObj) cyanLineObj.setVisible(false);
  const snap = collectSnapshot(gameRef);
  currentData = snap;
  renderPanelData();
  if (guidesOn) positionGuideLines();

  const token = ++colorToken;
  const canvasEl = document.querySelector<HTMLCanvasElement>('#game-container canvas');
  if (snap.deltas.colorAtSampledBottom === 'pending' && gameRef && canvasEl) {
    requestAsyncColor(gameRef, canvasEl, token, hideLine);
  } else {
    resolveColorWaiters();
    if (hideLine && guidesOn && cyanLineObj) cyanLineObj.setVisible(true);
  }
}

/* ------------------------------------------------------------------ */
/*  Guides toggle                                                      */
/* ------------------------------------------------------------------ */

function toggleGuides(force?: boolean): void {
  if (!panelEl) return;
  const next = typeof force === 'boolean' ? force : !guidesOn;
  if (next === guidesOn) {
    updateGuideButton();
    return;
  }
  guidesOn = next;
  if (guidesOn) {
    ensureGuidesDom();
    positionGuideLines();
    ensureCyanLine();
  } else {
    if (guideEl) {
      guideEl.remove();
      guideEl = null;
    }
    removeCyanLine();
  }
  updateGuideButton();
  if (guidesOn) {
    setStatus('参考线已开启：绿=#stage-frame · 红=#game-container · 洋红=<canvas> · 画布底部青色线=Phaser 内部', false);
    // If the async bottom-color sample is still pending, resample so the cyan
    // overlay line can never contaminate the "colorAtSampledBottom" reading.
    if (currentData && currentData.deltas.colorAtSampledBottom === 'pending') refreshSample();
  } else {
    setStatus('参考线已关闭并清除', false);
  }
}

/* ------------------------------------------------------------------ */
/*  Clipboard                                                          */
/* ------------------------------------------------------------------ */

async function handleCopy(): Promise<void> {
  await waitForColor(280);
  const json = currentData ? JSON.stringify(currentData, null, 2) : '{}';
  const ta = panelEl?.querySelector<HTMLTextAreaElement>('[data-vp-role="json"]');
  if (ta) ta.value = json;

  let copied = false;
  try {
    const clip = navigator.clipboard as Clipboard | undefined;
    if (clip && typeof clip.writeText === 'function') {
      copied = await Promise.race<boolean>([
        clip.writeText(json).then(() => true).catch(() => false),
        new Promise<boolean>((resolve) => window.setTimeout(() => resolve(false), 900)),
      ]);
    }
  } catch {
    copied = false;
  }
  if (copied) {
    setStatus('已复制到剪贴板，直接粘贴发送即可', false);
    return;
  }

  // Fallback for iOS clipboard restrictions: select the readonly textarea and
  // tell the user to long-press → select all → copy.
  if (ta) {
    try {
      ta.focus({ preventScroll: true });
    } catch {
      ta.focus();
    }
    try {
      ta.select();
      ta.setSelectionRange(0, json.length);
      ta.scrollTop = 0;
    } catch {
      /* ignore */
    }
    try {
      document.execCommand('copy');
    } catch {
      /* iOS may reject execCommand without a direct gesture */
    }
  }
  setStatus('已自动选中下方文本，请长按全选复制（iOS 剪贴板限制）', true);
}

/* ------------------------------------------------------------------ */
/*  Lifecycle                                                          */
/* ------------------------------------------------------------------ */

function onViewportResize(): void {
  if (!panelEl) return;
  if (resizeTimer !== null) window.clearTimeout(resizeTimer);
  resizeTimer = window.setTimeout(() => {
    resizeTimer = null;
    if (panelEl) refreshSample();
  }, 160);
}

/** Public: open (or re-sample) the diagnostics panel. */
export function openViewportDiagnostics(game?: Game): void {
  if (game) gameRef = game;
  installApi();
  if (panelEl && panelEl.isConnected) {
    refreshSample();
    return;
  }
  ensureStyle();
  panelEl = buildPanel();
  document.body.appendChild(panelEl);
  document.body.classList.add('kb-vp-open');
  window.addEventListener('resize', onViewportResize, { passive: true });
  try {
    window.visualViewport?.addEventListener('resize', onViewportResize, { passive: true });
  } catch {
    /* older engines */
  }
  setStatus('已实时采样 · 可复制 JSON 或叠加底边参考线', false);
  updateGuideButton();
  refreshSample();
}

/** Public: close the panel and completely remove every guide overlay. */
export function closeViewportDiagnostics(): void {
  colorToken += 1;
  resolveColorWaiters();
  if (resizeTimer !== null) {
    window.clearTimeout(resizeTimer);
    resizeTimer = null;
  }
  if (toastTimer !== null) {
    window.clearTimeout(toastTimer);
    toastTimer = null;
  }
  if (panelEl) {
    panelEl.remove();
    panelEl = null;
  }
  clearGuidesInternal();
  document.body.classList.remove('kb-vp-open');
  window.removeEventListener('resize', onViewportResize);
  try {
    window.visualViewport?.removeEventListener('resize', onViewportResize);
  } catch {
    /* ignore */
  }
}

/** Public: force a fresh sample while the panel is open. */
export function refreshViewportDiagnostics(): void {
  if (panelEl) refreshSample();
}

/** Public: latest sampled snapshot (deep copy) for QA / console inspection. */
export function getViewportDiagnosticsSnapshot(): ViewportSnapshot | null {
  return currentData ? (JSON.parse(JSON.stringify(currentData)) as ViewportSnapshot) : null;
}

/** Public: whether the diagnostics panel is currently open. */
export function isViewportDiagnosticsOpen(): boolean {
  return !!(panelEl && panelEl.isConnected);
}

/** Public: install the `?vpdebug=1` capsule and remember the live game instance. */
export function initViewportDiagnostics(game: Game): void {
  gameRef = game;
  installApi();
  let debug = false;
  try {
    debug = new URLSearchParams(window.location.search).get('vpdebug') === '1';
  } catch {
    debug = false;
  }
  if (debug) mountCapsule();
}

function installApi(): void {
  if (apiInstalled && window.__kbVpDiag) return;
  apiInstalled = true;
  window.__kbVpDiag = {
    open: (game?: Game) => openViewportDiagnostics(game),
    close: () => closeViewportDiagnostics(),
    refresh: () => refreshViewportDiagnostics(),
    snapshot: () => getViewportDiagnosticsSnapshot(),
    isOpen: () => isViewportDiagnosticsOpen(),
    toggleGuides: (on?: boolean) => toggleGuides(on),
  };
}

declare global {
  interface Window {
    __kbVpDiag?: {
      open: (game?: Game) => void;
      close: () => void;
      refresh: () => void;
      snapshot: () => ViewportSnapshot | null;
      isOpen: () => boolean;
      toggleGuides: (on?: boolean) => void;
    };
  }
}
