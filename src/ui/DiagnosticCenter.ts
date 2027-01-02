/**
 * 全维自检诊断中心（DiagnosticCenter）— 纯本地离线 · 零外部依赖
 *
 * 触发入口（全部保留兼容）：
 *   1. 标题页「设置 · 说明」弹窗里的「系统诊断」按钮；
 *   2. 连续点击标题页底部版本号 5 次；
 *   3. URL 带 `?vpdebug=1` 或 `?diag=1` 浮现极小半透明 `DIAG` 胶囊按钮。
 *
 * 6 大自动诊断模块（每条输出 PASS / WARN / FAIL + 实测值 + 疑似根因 + 修复建议）：
 *   1. 视口与全面屏体检  2. 性能 / WebGL / 对象池  3. 战斗完整性（纯只读）
 *   4. AI 导演与存档      5. PWA 离线与版本更新      6. 移动端能力与错误黑匣子
 *
 * 约束：
 *   - 关闭面板后不保留任何定时采样 / 渲染 / 监听（仅全局错误环形缓存常驻，最多 10 条）；
 *   - 在 GameScene 战斗进行中打开面板会安全暂停战斗，关闭后由玩家确认「继续战斗 / 暂停菜单」；
 *   - 不发送任何外部网络请求，不引入第三方库。
 */
import Phaser from 'phaser';
import {
  APP_VERSION,
  BASE_HEIGHT,
  EVENTS,
  GAME_HEIGHT,
  GAME_WIDTH,
  SAFE_BOTTOM,
  SAFE_TOP,
} from '../constants';
import { aiDirector } from '../systems/AIDirector';
import { audio } from '../systems/AudioManager';
import { getWakeLockStatus, requestWakeLock } from '../utils/wakeLock';
import { supportsCanvasFilter } from '../core/SurfaceFinish';
import { quality } from '../core/Quality';

type Game = Phaser.Game;

/* ------------------------------------------------------------------ */
/*  Constants                                                          */
/* ------------------------------------------------------------------ */

const STYLE_ID = 'kb-diag-style';
const PANEL_ID = 'kb-diag-panel';
const GUIDES_ID = 'kb-diag-guides';
const CAPSULE_ID = 'kb-diag-capsule';
const GATE_ID = 'kb-diag-resume-gate';
const CYAN_LINE_NAME = 'kb-diag-canvas-line';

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
  'touchstart', 'touchmove', 'touchend', 'touchcancel',
  'mousedown', 'mousemove', 'mouseup',
  'pointerdown', 'pointermove', 'pointerup', 'pointercancel',
  'click', 'contextmenu',
] as const;

const MAX_ERROR_LOG = 10;
const GHOST_GROUP_KEYS = ['playerBullets', 'enemyBullets', 'enemies', 'pickups'] as const;
const FX_MAX_IMAGES = 40;
const FX_MAX_SCORCHES = 24;

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */

type DiagStatus = 'PASS' | 'WARN' | 'FAIL';

interface DiagCheck {
  id: string;
  label: string;
  status: DiagStatus;
  /** 实测值（单行或短多行文本） */
  actual: string;
  /** 疑似根因（仅 WARN / FAIL 时给出） */
  cause?: string;
  /** 修复建议（仅 WARN / FAIL 时给出） */
  fix?: string;
}

interface DiagModule {
  id: 'viewport' | 'perf' | 'gameplay' | 'director' | 'offline' | 'device';
  index: number;
  title: string;
  status: DiagStatus;
  pass: number;
  warn: number;
  fail: number;
  checks: DiagCheck[];
  data: Record<string, unknown>;
}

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
  styleHeight: string;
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
  stageFrame: {
    styleHeight: string;
    inlineHeight: string;
  };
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

interface FrameStats {
  ok: boolean;
  cancelled?: boolean;
  avgFps: number;
  minFps: number;
  p95FrameMs: number;
  jankFrames: number;
  samples: number;
  durationMs: number;
  source: 'raf' | 'loop' | 'none';
}

interface WebglInfo {
  rendererType: string;
  glAvailable: boolean;
  contextLost: boolean;
  gpuRenderer: string;
  gpuVendor: string;
}

interface GroupCount {
  total: number;
  active: number;
}

interface GhostSample {
  group: string;
  frame: string;
  x: number;
  y: number;
  active: boolean;
  visible: boolean;
}

interface PerfData {
  fps: FrameStats;
  sceneChildren: { total: number; perScene: Record<string, number> };
  lights: { enabled: boolean; active: number; pool: number; lit: number; tier: string };
  quality: { tier: string; label: string; nextTier: string };
  webgl: WebglInfo;
  pools: {
    playerBullets: GroupCount;
    enemyBullets: GroupCount;
    enemies: GroupCount;
    pickups: GroupCount;
    fxImages: number;
    scorches: number;
    popupPool: number;
  };
  ghostBodies: { total: number; samples: GhostSample[] };
}

interface PlayerLike {
  active?: boolean;
  visible?: boolean;
  x?: number;
  y?: number;
  scaleX?: number;
  scaleY?: number;
  invincibleUntil?: number;
  coreRadius?: number;
  dead?: boolean;
  body?: Phaser.Physics.Arcade.Body | null;
}

interface ArcadeGroupLike {
  getChildren?: () => unknown[];
  countActive?: () => number;
}

interface BulletLike {
  active?: boolean;
  visible?: boolean;
  frame?: unknown;
  texture?: { key?: string };
  x?: number;
  y?: number;
  scaleX?: number;
  radius?: number;
  body?: Phaser.Physics.Arcade.Body | null;
}

interface GameSceneLike {
  sys?: { settings?: { key?: string }; isActive?: () => boolean; isPaused?: () => boolean };
  events?: { emit?: (event: string, payload?: unknown) => void };
  time?: { now: number };
  player?: PlayerLike;
  playerBullets?: ArcadeGroupLike;
  enemyBullets?: ArcadeGroupLike;
  enemies?: ArcadeGroupLike;
  pickups?: ArcadeGroupLike;
  boss?: { active?: boolean };
  run?: { gameOver?: boolean; finished?: boolean };
  modalOpen?: boolean;
  autopilotActive?: boolean;
  autopilotManualOverride?: boolean;
  lightRig?: { debugState?: () => { enabled: boolean; tier: string; pool: number; active: number; lit: number } };
  fx?: { fxImages?: unknown[]; scorches?: unknown[]; popupPool?: unknown[] };
  bg?: { layers?: unknown; fxLayers?: unknown };
  stageCfg?: { theme?: { id?: string } };
}

interface GameplayData {
  inBattle: boolean;
  paused: boolean;
  sceneTime: number;
  player: {
    found: boolean;
    dead: boolean;
    x: number;
    y: number;
    scaleX: number;
    scaleY: number;
    invincibleUntil: number;
    invincibleRemainMs: number;
    coreRadius: number;
    worldRadius: number;
    bodyRadius: number;
    centerOffset: number;
    bodyEnable: boolean;
    isCircle: boolean;
  };
  enemyBullets: {
    active: number;
    total: number;
    cap: number;
    difficulty: string;
    bossActive: boolean;
    minRadius: number;
    maxRadius: number;
    outOfRange: number;
    samples: Array<{ frame: string; radius: number; scale: number }>;
  };
  flags: {
    autopilot: boolean;
    autopilotManual: boolean;
    telemetryPaused: boolean;
    lockOn: boolean;
    lockOnTriggers: number;
    gameOver: boolean;
    finished: boolean;
    modalOpen: boolean;
  };
}

interface DirectorData {
  found: boolean;
  generation: number;
  evoLevel: number;
  evoLabel: string;
  evoHpMult: number;
  scoreRank: string;
  reqPoints: number;
  liveSkill: number;
  historicalSkill: number;
  tension: number;
  enemyHpMult: number;
  hpClamp: [number, number];
  bossHpMult: number;
  bossHpClamp: [number, number];
  expectedBossMs: number;
  bossActive: boolean;
  bossExists: boolean;
  difficulty: string;
  phase: string;
  actNumber: number;
  overtimeLevel: number;
  telemetryPaused: boolean;
  lockOn: boolean;
  batteryMs: number;
  maxBatteryMs: number;
  logs: string[];
}

interface StorageKeyReport {
  key: string;
  bytes: number;
  kind: 'json' | 'string' | 'empty';
  parsed: boolean;
  issues: string[];
}

interface StorageReport {
  available: boolean;
  keys: StorageKeyReport[];
  totalGameBytes: number;
  totalLocalStorageBytes: number;
  issues: string[];
  known: {
    hasSave: boolean;
    hasDirector: boolean;
    hasCheckpoint: boolean;
    hasLang: boolean;
    quality: string;
    lang: string;
    highScores: { campaign: number; bossRush: number; endless: number };
    checkpointSummary: string;
    directorGeneration: number;
  };
}

interface OfflineData {
  onLine: boolean;
  swSupported: boolean;
  swRegistered: boolean;
  swControlled: boolean;
  swScope: string;
  swActiveState: string;
  swWaiting: boolean;
  swWaitingState: string;
  swInstalling: boolean;
  swInstallingState: string;
  cacheApi: boolean;
  cacheNames: string[];
  cacheEntries: Record<string, number>;
  cacheTotal: number;
  cacheError: string;
  estimateSupported: boolean;
  usage: number;
  quota: number;
  appVersion: string;
  displayMode: string;
}

interface ErrorEntry {
  seq: number;
  time: string;
  ts: number;
  type: 'error' | 'unhandledrejection' | 'webglcontextlost' | 'webglcontextrestored';
  message: string;
  stack: string;
}

interface DeviceData {
  isIOS: boolean;
  platform: string;
  orientation: string;
  dpr: number;
  viewport: string;
  screen: string;
  secureContext: boolean;
  wakeLock: { supported: boolean; active: boolean; blocked: boolean };
  audio: { unlocked: boolean; state: string; sampleRate: number; muted: boolean };
  canvasFilter: boolean;
  clipboard: boolean;
  reducedMotion: boolean;
  errorCounts: { error: number; rejection: number; glLost: number; glRestored: number };
}

interface DiagReport {
  meta: {
    generatedAt: string;
    appVersion: string;
    url: string;
    userAgent: string;
    summary: { score: number; pass: number; warn: number; fail: number; grade: string; status: DiagStatus };
    pausedByDiag: boolean;
    inBattle: boolean;
    samplingMs: number;
  };
  viewport: ViewportSnapshot;
  perf: PerfData;
  gameplay: GameplayData;
  director: DirectorData;
  storage: StorageReport;
  offline: OfflineData;
  device: DeviceData;
  errors: ErrorEntry[];
  modules: DiagModule[];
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

function escHtml(text: string): string {
  return String(text).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch] || ch));
}

function oneLine(text: string): string {
  return String(text).replace(/\s+/g, ' ').trim();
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

function fmtBytes(v: number): string {
  if (!Number.isFinite(v) || v <= 0) return '0 B';
  if (v < 1024) return `${Math.round(v)} B`;
  if (v < 1024 * 1024) return `${r2(v / 1024)} KiB`;
  return `${r2(v / (1024 * 1024))} MiB`;
}

function fmtNum(v: number, digits = 2): string {
  return Number.isFinite(v) ? String(Number(v.toFixed(digits))) : 'NaN';
}

function deepCopy<T>(value: T): T {
  try {
    return JSON.parse(JSON.stringify(value)) as T;
  } catch {
    return value;
  }
}

function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message || err.name || 'Error';
  if (typeof err === 'string') return err;
  try {
    return JSON.stringify(err);
  } catch {
    return String(err);
  }
}

/* ------------------------------------------------------------------ */
/*  URL sanitizer (strips potentially sensitive query params)          */
/* ------------------------------------------------------------------ */

const SENSITIVE_PARAM_RE = /(token|key|secret|auth|code|session|sig|signature|password|passwd|email|mail|uid|user|account|credential)/i;

function sanitizeUrl(raw: string): string {
  try {
    const u = new URL(raw);
    const out = new URL(`${u.origin}${u.pathname}`);
    u.searchParams.forEach((value, key) => {
      if (SENSITIVE_PARAM_RE.test(key)) out.searchParams.set(key, '***');
      else out.searchParams.set(key, value.length > 120 ? `${value.slice(0, 120)}…` : value);
    });
    return out.toString();
  } catch {
    return String(raw).replace(/([?&][^=&#]+=)[^&#]*/g, '$1***').replace(/#.*$/, '');
  }
}

function sanitizeReferrer(raw: string): string {
  if (!raw) return '';
  try {
    const u = new URL(raw);
    return `${u.origin}${u.pathname}`;
  } catch {
    return raw.split('?')[0].split('#')[0];
  }
}

/* ------------------------------------------------------------------ */
/*  Error black box (ring buffer, max 10 entries, zero timers)         */
/* ------------------------------------------------------------------ */

const errorRing: ErrorEntry[] = [];
let errorSeq = 0;
let blackBoxInstalled = false;

function summarizeStack(stack?: string): string {
  if (!stack) return '';
  try {
    return stack
      .split('\n')
      .slice(0, 4)
      .map((line) => line.trim())
      .join(' | ')
      .slice(0, 320);
  } catch {
    return '';
  }
}

function pushErrorEntry(
  type: ErrorEntry['type'],
  message: string,
  stack = '',
): void {
  try {
    errorSeq += 1;
    errorRing.unshift({
      seq: errorSeq,
      time: new Date().toISOString(),
      ts: Date.now(),
      type,
      message: String(message || 'unknown').slice(0, 200),
      stack: summarizeStack(stack),
    });
    if (errorRing.length > MAX_ERROR_LOG) errorRing.length = MAX_ERROR_LOG;
  } catch {
    /* the black box must never throw */
  }
}

function ensureErrorBlackBox(): void {
  if (blackBoxInstalled || typeof window === 'undefined') return;
  blackBoxInstalled = true;
  try {
    window.addEventListener('error', (event) => {
      try {
        const ev = event as ErrorEvent;
        const err = ev.error as { message?: string; stack?: string } | undefined;
        const msg = ev.message || err?.message || 'window.error';
        const stack = err?.stack || (ev.filename ? `${ev.filename}:${ev.lineno}:${ev.colno}` : '');
        pushErrorEntry('error', msg, stack);
      } catch {
        /* ignore */
      }
    });
    window.addEventListener('unhandledrejection', (event) => {
      try {
        const ev = event as PromiseRejectionEvent;
        const reason = ev.reason as { message?: string; stack?: string } | string | undefined;
        const msg = typeof reason === 'string'
          ? reason
          : (reason?.message || errorMessage(reason));
        const stack = typeof reason === 'object' && reason ? (reason.stack || '') : '';
        pushErrorEntry('unhandledrejection', `Unhandled rejection: ${msg}`, stack);
      } catch {
        /* ignore */
      }
    });
    // Non-bubbling canvas events are observed in the capture phase at window level.
    window.addEventListener('webglcontextlost', () => {
      pushErrorEntry('webglcontextlost', 'WebGL context lost');
    }, true);
    window.addEventListener('webglcontextrestored', () => {
      pushErrorEntry('webglcontextrestored', 'WebGL context restored');
    }, true);
  } catch {
    blackBoxInstalled = false;
  }
}

/* ------------------------------------------------------------------ */
/*  Viewport snapshot collection (kept field-compatible)               */
/* ------------------------------------------------------------------ */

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

function sceneAlive(scene: Phaser.Scene | GameSceneLike | null | undefined): boolean {
  if (!scene) return false;
  try {
    const sys = scene.sys as unknown as { isActive?: () => boolean; isPaused?: () => boolean } | undefined;
    return !!(sys && (sys.isActive?.() || sys.isPaused?.()));
  } catch {
    return false;
  }
}

function safeGetScene(game: Game | null, key: string): Phaser.Scene | null {
  if (!game) return null;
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

function collectPhaser(game: Game | null, canvasRect: DOMRect): ViewportSnapshot['phaser'] {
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
    const alive = game.scene.getScenes(false).filter((scene) => sceneAlive(scene));
    for (const scene of alive) {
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
/*  Async canvas bottom color (snapshotPixel with 2D fallback)         */
/* ------------------------------------------------------------------ */

let pendingColorCancel: (() => void) | null = null;

function sampleBottomColor(game: Game | null, canvasEl: HTMLCanvasElement | null): Promise<ColorSample> {
  pendingColorCancel?.();
  return new Promise((resolve) => {
    let settled = false;
    let fallbackTimer: number | null = null;
    const finish = (sample: ColorSample): void => {
      if (settled) return;
      settled = true;
      if (fallbackTimer !== null) {
        window.clearTimeout(fallbackTimer);
        fallbackTimer = null;
      }
      if (pendingColorCancel === cancel) pendingColorCancel = null;
      resolve(sample);
    };
    const cancel = (): void => finish(sampleCanvas2D(canvasEl));
    pendingColorCancel = cancel;

    const gl = game?.renderer as unknown as {
      gl?: { drawingBufferWidth?: number; drawingBufferHeight?: number };
      snapshotPixel?: (x: number, y: number, cb: (color: unknown) => void) => void;
    } | undefined;
    if (!game || !canvasEl || canvasEl.width < 2 || canvasEl.height < 2 || typeof gl?.snapshotPixel !== 'function') {
      finish(sampleCanvas2D(canvasEl));
      return;
    }
    const bufW = n(gl?.gl?.drawingBufferWidth, canvasEl.width) || canvasEl.width;
    const bufH = n(gl?.gl?.drawingBufferHeight, canvasEl.height) || canvasEl.height;
    const x = Math.max(0, Math.min(bufW - 1, Math.floor(canvasEl.width / 2)));
    const y = Math.max(0, Math.min(bufH - 1, canvasEl.height - 2));
    try {
      gl.snapshotPixel!(x, y, (color: unknown) => {
        const c = color as {
          red?: number; green?: number; blue?: number; alpha?: number;
          r?: number; g?: number; b?: number; a?: number;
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
      fallbackTimer = window.setTimeout(() => {
        fallbackTimer = null;
        if (!settled) finish(sampleCanvas2D(canvasEl));
      }, 300);
    } catch {
      finish(sampleCanvas2D(canvasEl));
    }
  });
}

/* ------------------------------------------------------------------ */
/*  Frame sampling (rAF, ~0.5s on demand, cancelled on close)          */
/* ------------------------------------------------------------------ */

let samplerCancel: (() => void) | null = null;

function computeFrameStats(deltas: number[], durationMs: number): FrameStats {
  if (deltas.length < 3) {
    let fps = 0;
    try {
      fps = Number((gameRef?.loop as unknown as { actualFps?: number } | undefined)?.actualFps) || 0;
    } catch {
      fps = 0;
    }
    if (fps > 0) {
      return {
        ok: true,
        avgFps: r2(fps),
        minFps: r2(fps),
        p95FrameMs: r2(1000 / fps),
        jankFrames: 0,
        samples: 0,
        durationMs,
        source: 'loop',
      };
    }
    return { ok: false, avgFps: 0, minFps: 0, p95FrameMs: 0, jankFrames: 0, samples: 0, durationMs, source: 'none' };
  }
  const sorted = deltas.slice().sort((a, b) => a - b);
  const sum = deltas.reduce((a, b) => a + b, 0);
  const avgMs = sum / deltas.length;
  const maxMs = sorted[sorted.length - 1];
  const p95 = sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * 0.95) - 1))];
  const jank = deltas.filter((d) => d > 33.34).length;
  return {
    ok: true,
    avgFps: r2(1000 / avgMs),
    minFps: r2(1000 / maxMs),
    p95FrameMs: r2(p95),
    jankFrames: jank,
    samples: deltas.length,
    durationMs,
    source: 'raf',
  };
}

function sampleFrames(durationMs = 520): Promise<FrameStats> {
  samplerCancel?.();
  return new Promise((resolve) => {
    const empty: FrameStats = {
      ok: false, avgFps: 0, minFps: 0, p95FrameMs: 0, jankFrames: 0, samples: 0, durationMs, source: 'none',
    };
    let settled = false;
    let rafId = 0;
    let guardId: number | null = null;
    const deltas: number[] = [];
    let start = 0;
    let last = 0;
    const finish = (cancelled = false): void => {
      if (settled) return;
      settled = true;
      if (rafId) {
        try {
          cancelAnimationFrame(rafId);
        } catch {
          /* ignore */
        }
        rafId = 0;
      }
      if (guardId !== null) {
        window.clearTimeout(guardId);
        guardId = null;
      }
      if (samplerCancel === cancel) samplerCancel = null;
      if (cancelled) resolve({ ...empty, cancelled: true });
      else resolve(computeFrameStats(deltas, durationMs));
    };
    const cancel = (): void => finish(true);
    samplerCancel = cancel;
    const step = (ts: number): void => {
      if (settled) return;
      if (!start) {
        start = ts;
        last = ts;
        rafId = requestAnimationFrame(step);
        return;
      }
      const d = ts - last;
      if (d > 0) deltas.push(d);
      last = ts;
      if (ts - start >= durationMs) {
        finish();
        return;
      }
      rafId = requestAnimationFrame(step);
    };
    rafId = requestAnimationFrame(step);
    guardId = window.setTimeout(() => finish(), durationMs + 500);
  });
}

/* ------------------------------------------------------------------ */
/*  Perf / WebGL / pools collection                                    */
/* ------------------------------------------------------------------ */

function collectWebglInfo(game: Game | null): WebglInfo {
  const info: WebglInfo = {
    rendererType: 'unknown',
    glAvailable: false,
    contextLost: false,
    gpuRenderer: 'n/a',
    gpuVendor: 'n/a',
  };
  if (!game) return info;
  try {
    info.rendererType = game.renderer.type === Phaser.WEBGL ? 'webgl' : 'canvas';
  } catch {
    info.rendererType = 'unknown';
  }
  let gl: WebGLRenderingContext | WebGL2RenderingContext | null = null;
  try {
    const r = game.renderer as unknown as { gl?: WebGLRenderingContext | WebGL2RenderingContext | null };
    gl = r.gl ?? null;
  } catch {
    gl = null;
  }
  if (!gl) {
    try {
      const canvas = game.canvas;
      gl = (canvas?.getContext('webgl2') || canvas?.getContext('webgl')) as WebGLRenderingContext | null;
    } catch {
      gl = null;
    }
  }
  if (!gl) return info;
  info.glAvailable = true;
  try {
    info.contextLost = typeof gl.isContextLost === 'function' && gl.isContextLost();
  } catch {
    info.contextLost = false;
  }
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info') as {
      UNMASKED_RENDERER_WEBGL?: number;
      UNMASKED_VENDOR_WEBGL?: number;
    } | null;
    if (ext && ext.UNMASKED_RENDERER_WEBGL !== undefined) {
      info.gpuRenderer = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) ?? 'n/a').slice(0, 120);
      info.gpuVendor = String(gl.getParameter(ext.UNMASKED_VENDOR_WEBGL ?? gl.VENDOR) ?? 'n/a').slice(0, 80);
    } else {
      info.gpuRenderer = String(gl.getParameter(gl.RENDERER) ?? 'n/a').slice(0, 120);
      info.gpuVendor = String(gl.getParameter(gl.VENDOR) ?? 'n/a').slice(0, 80);
    }
  } catch {
    /* renderer info extension is optional */
  }
  return info;
}

function groupCount(group: ArcadeGroupLike | undefined): GroupCount {
  if (!group) return { total: 0, active: 0 };
  let total = 0;
  let active = 0;
  try {
    const children = typeof group.getChildren === 'function' ? group.getChildren() : [];
    total = children.length;
    for (const child of children) {
      if ((child as { active?: boolean } | null)?.active === true) active += 1;
    }
  } catch {
    /* ignore */
  }
  return { total, active };
}

function scanGhostBodies(gs: GameSceneLike | null): { total: number; samples: GhostSample[] } {
  const samples: GhostSample[] = [];
  let total = 0;
  if (!gs) return { total, samples };
  for (const key of GHOST_GROUP_KEYS) {
    const group = gs[key];
    if (!group || typeof group.getChildren !== 'function') continue;
    let children: unknown[] = [];
    try {
      children = group.getChildren() ?? [];
    } catch {
      children = [];
    }
    for (const child of children) {
      const obj = child as BulletLike | null;
      if (!obj) continue;
      const body = obj.body as Phaser.Physics.Arcade.Body | null | undefined;
      if (!body || body.enable !== true) continue;
      const active = obj.active !== false;
      const visible = obj.visible !== false;
      if (active && visible) continue;
      total += 1;
      if (samples.length < 5) {
        samples.push({
          group: key,
          frame: String(obj.texture?.key ?? obj.frame ?? '?'),
          x: r2(n(obj.x)),
          y: r2(n(obj.y)),
          active,
          visible,
        });
      }
    }
  }
  return { total, samples };
}

function nextQualityTier(tier: string): string {
  if (tier === 'flagship') return 'balanced';
  if (tier === 'balanced') return 'saver';
  return 'saver';
}

function collectPerfData(frames: FrameStats): PerfData {
  const game = gameRef;
  const perScene: Record<string, number> = {};
  let total = 0;
  try {
    if (game) {
      const scenes = game.scene.getScenes(false).filter((scene) => sceneAlive(scene));
      for (const scene of scenes) {
        const key = String(scene.sys?.settings?.key ?? '?');
        const count = n((scene.children as unknown as { list?: unknown[] } | undefined)?.list?.length);
        perScene[key] = count;
        total += count;
      }
    }
  } catch {
    /* ignore */
  }

  const gs = game ? (safeGetScene(game, 'GameScene') as unknown as GameSceneLike | null) : null;
  const gsAlive = gs && sceneAlive(gs);
  let lights: PerfData['lights'] = { enabled: false, active: 0, pool: 0, lit: 0, tier: quality.tier };
  if (gsAlive) {
    try {
      const state = gs?.lightRig?.debugState?.();
      if (state) {
        lights = {
          enabled: !!state.enabled,
          active: n(state.active),
          pool: n(state.pool),
          lit: n(state.lit),
          tier: String(state.tier ?? quality.tier),
        };
      }
    } catch {
      /* ignore */
    }
  }
  let fxImages = 0;
  let scorches = 0;
  let popupPool = 0;
  if (gsAlive && gs?.fx) {
    fxImages = Array.isArray(gs.fx.fxImages) ? gs.fx.fxImages.length : 0;
    scorches = Array.isArray(gs.fx.scorches) ? gs.fx.scorches.length : 0;
    popupPool = Array.isArray(gs.fx.popupPool) ? gs.fx.popupPool.length : 0;
  }
  const ghost = scanGhostBodies(gsAlive ? gs : null);

  return {
    fps: frames,
    sceneChildren: { total, perScene },
    lights,
    quality: {
      tier: quality.tier,
      label: quality.profile.label,
      nextTier: nextQualityTier(quality.tier),
    },
    webgl: collectWebglInfo(game),
    pools: {
      playerBullets: groupCount(gsAlive ? gs?.playerBullets : undefined),
      enemyBullets: groupCount(gsAlive ? gs?.enemyBullets : undefined),
      enemies: groupCount(gsAlive ? gs?.enemies : undefined),
      pickups: groupCount(gsAlive ? gs?.pickups : undefined),
      fxImages,
      scorches,
      popupPool,
    },
    ghostBodies: ghost,
  };
}

function buildPerfChecks(d: PerfData): DiagCheck[] {
  const checks: DiagCheck[] = [];

  // 1. WebGL context
  checks.push({
    id: 'webgl_lost',
    label: 'WebGL 上下文健康',
    status: d.webgl.contextLost ? 'FAIL' : 'PASS',
    actual: `isContextLost()=${d.webgl.contextLost} · renderer=${d.webgl.rendererType}${d.webgl.glAvailable ? '' : '（无 gl 上下文）'} · GPU=${d.webgl.gpuRenderer} · vendor=${d.webgl.gpuVendor}`,
    cause: d.webgl.contextLost ? 'WebGL 上下文已丢失（显存不足、后台切换或驱动重置），画面可能冻结/黑屏' : undefined,
    fix: d.webgl.contextLost ? '触发页面恢复流程（contextrestored）或刷新页面；若反复丢失请降一档画质并检查设备显存' : undefined,
  });

  // 2. FPS
  const fpsBad = !d.fps.ok || d.fps.avgFps < 45;
  checks.push({
    id: 'fps_avg',
    label: '平均帧率（最近帧采样）',
    status: !d.fps.ok ? 'WARN' : fpsBad ? 'WARN' : 'PASS',
    actual: d.fps.ok
      ? `平均 ${d.fps.avgFps} FPS · 最低 ${d.fps.minFps} FPS · p95 帧耗时 ${d.fps.p95FrameMs}ms · 卡顿帧 ${d.fps.jankFrames}（>33ms）· 样本 ${d.fps.samples}（${d.fps.source}）`
      : `采样不足（${d.fps.source}）· 页面可能被节流或处于后台`,
    cause: fpsBad ? '当前画质档位渲染压力过高、设备发热降频或后台占用' : undefined,
    fix: fpsBad
      ? `建议降一档画质：${d.quality.tier}（${d.quality.label}）→ ${d.quality.nextTier}；可关闭高耗特效/降低灯光池`
      : undefined,
  });

  // 3. Ghost collision bodies
  const ghosts = d.ghostBodies;
  const ghostSamples = ghosts.samples
    .map((s) => `${s.group}@(${s.x},${s.y}) active=${s.active} visible=${s.visible} tex=${s.frame}`)
    .join('；');
  checks.push({
    id: 'ghost_bodies',
    label: '幽灵碰撞圈（!visible/!active 但 body.enable=true）',
    status: ghosts.total > 0 ? 'FAIL' : 'PASS',
    actual: ghosts.total > 0
      ? `发现 ${ghosts.total} 个异常残留：${ghostSamples}${ghosts.total > ghosts.samples.length ? ' 等' : ''}`
      : `0 个异常残留（已扫描 playerBullets / enemyBullets / enemies / pickups）`,
    cause: ghosts.total > 0 ? '池化对象回收时只隐藏/停用精灵，未 disableBody，旧碰撞圆仍参与 overlap 判定（幽灵命中/漏判）' : undefined,
    fix: ghosts.total > 0 ? '回收路径统一调用 disablePooledBody()（disableBody(true,true) + 清除 debug 标记），排查直接 setVisible(false) 的路径' : undefined,
  });

  // 4. Scene children
  const perSceneText = Object.entries(d.sceneChildren.perScene).map(([k, v]) => `${k}:${v}`).join(' / ') || '无';
  checks.push({
    id: 'scene_children',
    label: 'scene.children 总数',
    status: d.sceneChildren.total > 650 ? 'WARN' : 'PASS',
    actual: `总数 ${d.sceneChildren.total}（${perSceneText}）· 阈值 650`,
    cause: d.sceneChildren.total > 650 ? '特效/池化对象未回收或场景叠加过多，继续增长会拖慢遍历与渲染' : undefined,
    fix: d.sceneChildren.total > 650 ? '检查场景切换是否清理旧对象；合并/回收离屏精灵与粒子，避免无限 add.*' : undefined,
  });

  // 5. FX pools
  const pools = d.pools;
  const poolNearCap = pools.scorches >= FX_MAX_SCORCHES - 2
    || pools.popupPool >= FX_MAX_IMAGES - 4
    || pools.fxImages >= FX_MAX_IMAGES - 4;
  checks.push({
    id: 'fx_pools',
    label: '焦痕 / 浮字 / 闪光池占用',
    status: poolNearCap ? 'WARN' : 'PASS',
    actual: `fxImages ${pools.fxImages}/${FX_MAX_IMAGES} · scorches ${pools.scorches}/${FX_MAX_SCORCHES} · popupPool ${pools.popupPool}/${FX_MAX_IMAGES}`,
    cause: poolNearCap ? '池逼近上限，继续增长会开始循环覆盖最旧对象（视觉闪断）' : undefined,
    fix: poolNearCap ? '正常长局可忽略；若开局即接近上限，检查 clear 时未重置池游标/未释放旧对象' : undefined,
  });

  return checks;
}

/* ------------------------------------------------------------------ */
/*  Gameplay integrity collection (strictly read-only)                 */
/* ------------------------------------------------------------------ */

function collectGameplayData(): GameplayData {
  const game = gameRef;
  const gsRaw = safeGetScene(game, 'GameScene');
  const gs = gsRaw as unknown as GameSceneLike | null;
  const inBattle = !!gs && sceneAlive(gs) && !!gs.player;
  const paused = !!gsRaw && (() => {
    try {
      return !!game?.scene.isPaused('GameScene');
    } catch {
      return false;
    }
  })();

  const now = r2(n(gs?.time?.now, 0));
  const player = gs?.player;
  const body = (player?.body as Phaser.Physics.Arcade.Body | null | undefined) ?? null;
  const scaleX = r2(Math.abs(n(player?.scaleX, 1)) || 1);
  const scaleY = r2(Math.abs(n(player?.scaleY, 1)) || 1);
  let worldRadius = 0;
  let bodyRadius = 0;
  let centerOffset = 0;
  let isCircle = false;
  if (player && body) {
    bodyRadius = r2(n(body.radius));
    isCircle = body.isCircle === true;
    if (isCircle) {
      worldRadius = r2(bodyRadius * scaleX);
    } else {
      worldRadius = r2(Math.min(n(body.halfWidth), n(body.halfHeight)));
    }
    try {
      const cx = n(body.center?.x, 0);
      const cy = n(body.center?.y, 0);
      centerOffset = r2(Math.hypot(cx - n(player.x, 0), cy - n(player.y, 0)));
    } catch {
      centerOffset = 0;
    }
  }
  const invincibleUntil = r2(n(player?.invincibleUntil, 0));
  const invincibleRemainMs = r2(invincibleUntil - now);

  // Enemy bullet world radii
  const eb = gs?.enemyBullets;
  let ebTotal = 0;
  let ebActive = 0;
  let minR = Infinity;
  let maxR = 0;
  let outOfRange = 0;
  const samples: Array<{ frame: string; radius: number; scale: number }> = [];
  if (inBattle && eb && typeof eb.getChildren === 'function') {
    let children: unknown[] = [];
    try {
      children = eb.getChildren() ?? [];
    } catch {
      children = [];
    }
    ebTotal = children.length;
    for (const child of children) {
      const b = child as BulletLike | null;
      if (!b || b.active !== true) continue;
      ebActive += 1;
      const bBody = b.body as Phaser.Physics.Arcade.Body | null | undefined;
      const bsx = Math.abs(n(b.scaleX, 1)) || 1;
      let r = 0;
      if (bBody && bBody.isCircle) r = n(bBody.radius) * bsx;
      else if (bBody) r = Math.min(n(bBody.halfWidth), n(bBody.halfHeight));
      else r = n(b.radius);
      r = r2(r);
      if (r < minR) minR = r;
      if (r > maxR) maxR = r;
      if (r < 3.5 || r > 16) {
        outOfRange += 1;
        if (samples.length < 4) {
          samples.push({ frame: String(b.texture?.key ?? '?'), radius: r, scale: r2(bsx) });
        }
      }
    }
  }

  let debug: ReturnType<typeof aiDirector.getDebugState> | null = null;
  try {
    debug = aiDirector.getDebugState();
  } catch {
    debug = null;
  }

  return {
    inBattle,
    paused,
    sceneTime: now,
    player: {
      found: !!player,
      dead: player?.dead === true,
      x: r2(n(player?.x)),
      y: r2(n(player?.y)),
      scaleX,
      scaleY,
      invincibleUntil,
      invincibleRemainMs,
      coreRadius: r2(n(player?.coreRadius)),
      worldRadius,
      bodyRadius,
      centerOffset,
      bodyEnable: body?.enable === true,
      isCircle,
    },
    enemyBullets: {
      active: ebActive,
      total: ebTotal,
      cap: inBattle ? n(aiDirector.enemyBulletCap) : 0,
      difficulty: String(aiDirector.spec?.id ?? 'normal'),
      bossActive: aiDirector.telemetry?.bossActive === true,
      minRadius: ebActive > 0 ? r2(minR) : 0,
      maxRadius: ebActive > 0 ? r2(maxR) : 0,
      outOfRange,
      samples,
    },
    flags: {
      autopilot: gs?.autopilotActive === true,
      autopilotManual: gs?.autopilotManualOverride === true,
      telemetryPaused: debug?.telemetryPaused === true,
      lockOn: aiDirector.lockOnActive === true,
      lockOnTriggers: n(aiDirector.lockOnTriggerCount),
      gameOver: gs?.run?.gameOver === true,
      finished: gs?.run?.finished === true,
      modalOpen: gs?.modalOpen === true,
    },
  };
}

function buildGameplayChecks(d: GameplayData): DiagCheck[] {
  const checks: DiagCheck[] = [];

  if (!d.inBattle) {
    checks.push({
      id: 'invincible_leak',
      label: '无敌计时器（invincibleUntil）',
      status: 'PASS',
      actual: '未在战斗中（GameScene 未激活），跳过玩家判定',
    });
    checks.push({
      id: 'hit_radius',
      label: '玩家命中圈（世界半径 / 圆心偏移）',
      status: 'PASS',
      actual: '未在战斗中，跳过玩家判定',
    });
    checks.push({
      id: 'enemy_bullet_radius',
      label: '敌弹世界判定半径',
      status: 'PASS',
      actual: '未在战斗中（期望区间 3.5–16px）',
    });
    checks.push({
      id: 'bullet_cap',
      label: '敌弹数量 vs 难度软上限',
      status: 'PASS',
      actual: `未在战斗中 · 当前难度 ${d.enemyBullets.difficulty}`,
    });
    checks.push({
      id: 'combat_flags',
      label: '战斗状态（autopilot / telemetryPaused / LOCK_ON）',
      status: 'PASS',
      actual: `autopilot=${d.flags.autopilot ? 'on' : 'off'} · telemetryPaused=${d.flags.telemetryPaused} · LOCK_ON=${d.flags.lockOn ? 'on' : 'off'} · 战斗=${d.paused ? '已暂停' : '未进行'}`,
    });
    return checks;
  }

  // 1. Invincibility leak
  const invBad = d.player.found && d.player.invincibleRemainMs > 8000;
  checks.push({
    id: 'invincible_leak',
    label: '无敌计时器（invincibleUntil）',
    status: invBad ? 'FAIL' : 'PASS',
    actual: d.player.found
      ? `invincibleUntil - now = ${d.player.invincibleRemainMs}ms（阈值 8000ms）· now=${d.sceneTime} · invincibleUntil=${d.player.invincibleUntil}`
      : '未找到 player 对象',
    cause: invBad ? '无敌时间被异常拉长（grantInvincible/resetInvincible 传入超大 ms，或暂停/恢复后时间基准错位）' : undefined,
    fix: invBad ? '检查无敌授予调用方传入的 ms；切关/恢复存档后调用 resetInvincible(now, 1500) 清零残留；确认 now 取自 scene.time.now' : undefined,
  });

  // 2. Player hit radius
  const rBad = d.player.found && (d.player.worldRadius < 3.5 || d.player.centerOffset > 4);
  checks.push({
    id: 'hit_radius',
    label: '玩家命中圈（世界半径 / 圆心偏移）',
    status: rBad ? 'FAIL' : 'PASS',
    actual: d.player.found
      ? `世界半径 ${d.player.worldRadius}px（源半径 ${d.player.bodyRadius} × scaleX ${d.player.scaleX}）· 圆心偏移 ${d.player.centerOffset}px · 期望 ≥3.5px 且偏移 ≤4px · body.enable=${d.player.bodyEnable}`
      : '未找到 player 对象',
    cause: rBad ? 'HD 皮肤缩放后直接 setCircle 未按缩放反算，或 offset 未按缩放补偿 → 命中圈塌缩/偏心' : undefined,
    fix: rBad ? '统一用 setWorldCircleBody(player, coreRadius) 重设；禁止在缩放后直接 body.setCircle()' : undefined,
  });

  // 3. Enemy bullet radius
  const eb = d.enemyBullets;
  const ebBad = eb.outOfRange > 0;
  checks.push({
    id: 'enemy_bullet_radius',
    label: '敌弹世界判定半径',
    status: ebBad ? 'WARN' : 'PASS',
    actual: eb.active > 0
      ? `活跃敌弹 ${eb.active}/${eb.total} 枚 · 世界半径 ${eb.minRadius}–${eb.maxRadius}px（期望 3.5–16px）· 越界 ${eb.outOfRange}${eb.samples.length ? `（${eb.samples.map((s) => `${s.frame}:${s.radius}px`).join('，')}）` : ''}`
      : `当前无敌弹（期望 3.5–16px）· 池内对象 ${eb.total} 个`,
    cause: ebBad ? '敌弹缩放/半径计算错误，或池化复用 fire() 时未重新按世界空间设置圆 body' : undefined,
    fix: ebBad ? '核对 setWorldCircleBody / radiusScale；确保 fire() 内每次重新调用 setWorldCircleBody(this, radius)' : undefined,
  });

  // 4. Bullet cap
  const capBad = eb.active > eb.cap && eb.cap > 0;
  checks.push({
    id: 'bullet_cap',
    label: '敌弹数量 vs 难度软上限',
    status: capBad ? 'WARN' : 'PASS',
    actual: `活跃 ${eb.active} / 软上限 ${eb.cap}（难度 ${eb.difficulty}${eb.bossActive ? ' · BOSS 扩展' : ''}）`,
    cause: capBad ? '上限判定被绕过，或清屏/分裂后计数超出软上限' : undefined,
    fix: capBad ? '检查 canSpawnEnemyBullets / aiDirector.enemyBulletCap 分支，分裂弹生成前同样要走上限判定' : undefined,
  });

  // 5. Combat flags
  checks.push({
    id: 'combat_flags',
    label: '战斗状态（autopilot / telemetryPaused / LOCK_ON）',
    status: 'PASS',
    actual: `autopilot=${d.flags.autopilot ? 'on' : 'off'}${d.flags.autopilotManual ? '（手动接管）' : ''} · telemetryPaused=${d.flags.telemetryPaused} · LOCK_ON=${d.flags.lockOn ? 'on' : 'off'}（触发 ${d.flags.lockOnTriggers} 次）· 暂停=${d.paused} · modalOpen=${d.flags.modalOpen} · gameOver=${d.flags.gameOver} · finished=${d.flags.finished}`,
  });

  return checks;
}

/* ------------------------------------------------------------------ */
/*  Director & storage collection                                      */
/* ------------------------------------------------------------------ */

function collectDirectorData(): DirectorData {
  let debug: ReturnType<typeof aiDirector.getDebugState> | null = null;
  try {
    debug = aiDirector.getDebugState();
  } catch {
    debug = null;
  }
  const spec = aiDirector.spec;
  const hpClamp: [number, number] = [
    n(spec?.hpClamp?.[0], 0.5),
    n(spec?.hpClamp?.[1], 10),
  ];
  const bossHpClamp: [number, number] = [
    n(spec?.bossHpClamp?.[0], 0.5),
    n(spec?.bossHpClamp?.[1], 10),
  ];
  const game = gameRef;
  const gs = game ? (safeGetScene(game, 'GameScene') as unknown as GameSceneLike | null) : null;
  const bossActive = aiDirector.telemetry?.bossActive === true;
  const bossExists = bossActive || gs?.boss?.active === true;
  return {
    found: !!debug,
    generation: n(aiDirector.profile?.generation, 1),
    evoLevel: n(debug?.evoLevel),
    evoLabel: String(debug?.evoLabel ?? 'EVO 0'),
    evoHpMult: r2(n(debug?.evoHpMult, 1)),
    scoreRank: String(debug?.scoreRank ?? 'C'),
    reqPoints: n(debug?.reqPoints),
    liveSkill: r2(n(debug?.liveSkill, 0.5)),
    historicalSkill: r2(n(debug?.historicalSkill, 0.5)),
    tension: r2(n(debug?.tension, 0)),
    enemyHpMult: r2(n(debug?.mods?.enemyHpMult, 1)),
    hpClamp,
    bossHpMult: r2(n(aiDirector.artillery?.bossHpMult, 1)),
    bossHpClamp,
    expectedBossMs: r2(n(aiDirector.telemetry?.expectedBossMs)),
    bossActive,
    bossExists,
    difficulty: String(spec?.id ?? aiDirector.profile?.difficulty ?? 'normal'),
    phase: String(debug?.phase ?? aiDirector.currentPhase ?? 'BUILD_UP'),
    actNumber: n(debug?.actNumber, 1),
    overtimeLevel: n(debug?.overtimeLevel, 0),
    telemetryPaused: debug?.telemetryPaused === true,
    lockOn: aiDirector.lockOnActive === true,
    batteryMs: r2(n(aiDirector.aiBatteryMs)),
    maxBatteryMs: r2(n(aiDirector.maxBatteryMs)),
    logs: Array.isArray(debug?.logs) ? debug!.logs.filter((l) => typeof l === 'string' && l.length > 0).slice(0, 3) : [],
  };
}

const NON_NEGATIVE_KEYS = new Set<string>([
  'score', 'bestCombo', 'totalRuns', 'unlockedStage', 'stagesCleared', 'lives', 'bombs',
  'bombCharge', 'shield', 'weaponLevel', 'combo', 'maxCombo', 'graze', 'kills', 'reqPoints',
  'generation', 'totalDecisions', 'aiBatteryMs', 'batteryChargeStep', 'batteryChargeProgress',
  'milestoneIndex', 'milestoneProgress', 'reqRemainder', 'runTimeMs', 'stageElapsedMs',
  'actNumber', 'loop', 'overtimeLevel', 'awakenTier', 'awakenCharge', 'missilePodLevel',
  'lifeShards', 'clearedStageActs', 'oneUpUsed', 'autopilotUsed', 'savedAt', 'expectedBossMs',
  'bossElapsedMs', 'damageEvents', 'stageDangerRuns', 'eliteRolls', 'budget', 'phaseRemainingMs',
  'sinceUpgradeMs', 'sinceSustainMs', 'sinceSupportMs', 'historicalSkillEWMA',
]);

function isGameStorageKey(key: string): boolean {
  return /^(karman[-_]|kb[-_])/i.test(key);
}

function scanNumbers(value: unknown, path: string, issues: string[], depth = 0): void {
  if (depth > 8) return;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      issues.push(`${path}=${String(value)}`);
      return;
    }
    const leaf = path.slice(path.lastIndexOf('.') + 1).replace(/\[\d+\]$/, '');
    if (value < 0 && NON_NEGATIVE_KEYS.has(leaf)) issues.push(`${path}=${value}（异常负值）`);
    if (leaf === 'savedAt' && value <= 0) issues.push(`${path}=${value}（无效时间戳）`);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, i) => scanNumbers(item, `${path}[${i}]`, issues, depth + 1));
    return;
  }
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      scanNumbers(v, path ? `${path}.${k}` : k, issues, depth + 1);
    }
  }
}

function scanLocalStorage(): StorageReport {
  const keys: StorageKeyReport[] = [];
  const issues: string[] = [];
  let totalGameBytes = 0;
  let totalLocalStorageBytes = 0;
  let available = true;
  const known: StorageReport['known'] = {
    hasSave: false,
    hasDirector: false,
    hasCheckpoint: false,
    hasLang: false,
    quality: '',
    lang: '',
    highScores: { campaign: 0, bossRush: 0, endless: 0 },
    checkpointSummary: '',
    directorGeneration: 0,
  };
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i) ?? '';
      const raw = localStorage.getItem(key) ?? '';
      const bytes = (key.length + raw.length) * 2;
      totalLocalStorageBytes += bytes;
      if (!isGameStorageKey(key)) continue;
      totalGameBytes += bytes;
      const trimmed = raw.trim();
      const kind: StorageKeyReport['kind'] = trimmed === '' ? 'empty' : (trimmed.startsWith('{') || trimmed.startsWith('[') ? 'json' : 'string');
      const keyIssues: string[] = [];
      let parsed: unknown = undefined;
      let parsedOk = true;

      if (/(^|[^A-Za-z0-9_])(-?Infinity|NaN)([^A-Za-z0-9_]|$)/.test(trimmed)) {
        keyIssues.push('含 NaN / Infinity 字面量');
      }

      if (kind === 'json') {
        try {
          parsed = JSON.parse(trimmed);
        } catch (err) {
          parsedOk = false;
          keyIssues.push(`JSON 解析失败：${errorMessage(err).slice(0, 80)}`);
        }
        if (parsedOk) scanNumbers(parsed, key, keyIssues);
      }

      // Known-key validation
      try {
        const obj = parsed as Record<string, unknown> | null;
        switch (key) {
          case 'karman-ai-director-v1': {
            known.hasDirector = true;
            if (!obj || typeof obj !== 'object') {
              keyIssues.push('结构非对象');
            } else {
              const gen = Number(obj.generation);
              known.directorGeneration = Number.isFinite(gen) ? gen : 0;
              if (!Number.isFinite(gen) || gen < 1) keyIssues.push(`generation=${String(obj.generation)} 异常`);
              if (obj.difficulty !== 'easy' && obj.difficulty !== 'normal' && obj.difficulty !== 'hard') {
                keyIssues.push(`difficulty=${String(obj.difficulty)} 非法`);
              }
              if (!obj.difficultyProfiles || typeof obj.difficultyProfiles !== 'object') {
                keyIssues.push('缺少 difficultyProfiles');
              }
            }
            break;
          }
          case 'karman-checkpoint-v1': {
            known.hasCheckpoint = true;
            if (!obj || typeof obj !== 'object') {
              keyIssues.push('结构非对象');
            } else {
              if (obj.version !== 1) keyIssues.push(`version=${String(obj.version)} 非 1`);
              if (typeof obj.stageId !== 'string' || !obj.stageId) keyIssues.push('缺少 stageId');
              if (obj.mode !== 'campaign' && obj.mode !== 'endless' && obj.mode !== 'bossRush') {
                keyIssues.push(`mode=${String(obj.mode)} 非法`);
              }
              const savedAt = Number(obj.savedAt);
              if (!Number.isFinite(savedAt) || savedAt <= 0) keyIssues.push(`savedAt=${String(obj.savedAt)} 无效`);
              known.checkpointSummary = `stage=${String(obj.stageId ?? '?')} · mode=${String(obj.mode ?? '?')} · act=${String(obj.actNumber ?? '?')} · savedAt=${Number.isFinite(savedAt) ? new Date(savedAt).toISOString() : 'invalid'}`;
            }
            break;
          }
          case 'karman-breach-save-v1': {
            known.hasSave = true;
            if (!obj || typeof obj !== 'object') {
              keyIssues.push('结构非对象');
            } else {
              const hs = obj.highScores as Record<string, unknown> | undefined;
              if (!hs || typeof hs !== 'object') {
                keyIssues.push('缺少 highScores');
              } else {
                known.highScores = {
                  campaign: n(hs.campaign),
                  bossRush: n(hs.bossRush),
                  endless: n(hs.endless),
                };
              }
            }
            break;
          }
          case 'karman-lang-v1': {
            known.hasLang = true;
            known.lang = trimmed;
            if (!trimmed || trimmed.length > 16) keyIssues.push('语言代码为空或过长');
            break;
          }
          case 'kb_quality': {
            known.quality = trimmed;
            if (trimmed !== 'flagship' && trimmed !== 'balanced' && trimmed !== 'saver') {
              keyIssues.push(`未知画质档位 "${trimmed}"`);
            }
            break;
          }
          case 'kb_muted': {
            if (trimmed !== '0' && trimmed !== '1') keyIssues.push(`非法静音值 "${trimmed}"`);
            break;
          }
          case 'karman-duration-preset-v1': {
            if (trimmed !== 'min15' && trimmed !== 'min20' && trimmed !== 'min25' && trimmed !== 'infinite') {
              keyIssues.push(`未知时长预设 "${trimmed}"`);
            }
            break;
          }
          default:
            break;
        }
      } catch {
        keyIssues.push('已知键校验异常');
      }

      keys.push({ key, bytes, kind, parsed: parsedOk, issues: keyIssues });
      for (const issue of keyIssues) issues.push(`${key}: ${issue}`);
    }
  } catch {
    available = false;
    issues.push('localStorage 不可访问（隐私模式/被策略禁用）');
  }

  return {
    available,
    keys,
    totalGameBytes,
    totalLocalStorageBytes,
    issues,
    known,
  };
}

function buildDirectorChecks(d: DirectorData, storage: StorageReport): DiagCheck[] {
  const checks: DiagCheck[] = [];

  // 1. Storage parse
  const parseIssues = storage.issues.filter((i) => /解析失败|结构非对象|缺少|非法|非 1|未知|为空|过长|无效|异常/.test(i) && !/异常负值|NaN|Infinity/.test(i));
  const valueIssues = storage.issues.filter((i) => /NaN|Infinity|异常负值|无效时间戳/.test(i));
  checks.push({
    id: 'storage_parse',
    label: 'localStorage 游戏键可解析性',
    status: !storage.available ? 'FAIL' : parseIssues.length > 0 ? 'FAIL' : 'PASS',
    actual: storage.available
      ? (parseIssues.length > 0
        ? `解析/结构异常 ${parseIssues.length} 处：${parseIssues.slice(0, 4).join('；')}`
        : `已扫描 ${storage.keys.length} 个游戏键 · 已用 ${fmtBytes(storage.totalGameBytes)}（UTF-16 估算）· 全部可解析`)
      : 'localStorage 不可访问',
    cause: parseIssues.length > 0 ? '存档写入中断/旧版本字段缺失/手工修改导致结构损坏' : undefined,
    fix: parseIssues.length > 0 ? '备份后清理对应键（设置 → 重置 AI 档案，或重新开始）；检查写入处 JSON.stringify 失败处理' : undefined,
  });

  // 2. Storage values
  checks.push({
    id: 'storage_values',
    label: '存储数值健康（NaN / Infinity / 异常负值）',
    status: valueIssues.length > 0 ? 'FAIL' : 'PASS',
    actual: valueIssues.length > 0
      ? `发现 ${valueIssues.length} 处异常：${valueIssues.slice(0, 4).join('；')}`
      : `未发现 NaN / Infinity / 异常负值 · 最高分 ${storage.known.highScores.campaign}/${storage.known.highScores.bossRush}/${storage.known.highScores.endless} · 语言 ${storage.known.lang || '-'} · 画质 ${storage.known.quality || '-'}`,
    cause: valueIssues.length > 0 ? '数值写入前未校验，或旧存档字段缺失/被污染' : undefined,
    fix: valueIssues.length > 0 ? '在写入处 clamp 校验；清理对应键或重置 AI 档案/存档' : undefined,
  });

  // 3. Director HP multipliers
  const ehp = d.enemyHpMult;
  const bhp = d.bossHpMult;
  const ehpBad = !Number.isFinite(ehp) || ehp <= 0 || ehp < d.hpClamp[0] * 0.5 || ehp > d.hpClamp[1] * 2;
  const bhpBad = !Number.isFinite(bhp) || bhp <= 0 || bhp < d.bossHpClamp[0] * 0.5 || bhp > d.bossHpClamp[1] * 2;
  checks.push({
    id: 'director_hp',
    label: 'AI 导演倍率（enemyHpMult / bossHpMult）',
    status: ehpBad || bhpBad ? 'FAIL' : 'PASS',
    actual: `enemyHpMult=${fmtNum(ehp)}（合法 ${fmtNum(d.hpClamp[0])}–${fmtNum(d.hpClamp[1])}）· bossHpMult=${fmtNum(bhp)}（合法 ${fmtNum(d.bossHpClamp[0])}–${fmtNum(d.bossHpClamp[1])}）· ${d.evoLabel}（evoHpMult ${fmtNum(d.evoHpMult)}）`,
    cause: ehpBad || bhpBad ? 'TTK 闭环 / 进化乘区异常（NaN、负值或超出安全包络），可能由存档污染或除零引起' : undefined,
    fix: ehpBad || bhpBad ? '重置 AI 导演档案（设置 → 重置），并检查 computeModifiers / computeArtillery 的 clamp 与输入' : undefined,
  });

  // 4. Boss expected duration
  const bossBad = d.bossExists && (!Number.isFinite(d.expectedBossMs) || d.expectedBossMs <= 0);
  checks.push({
    id: 'director_boss',
    label: 'BOSS 目标时长（expectedBossMs）',
    status: bossBad ? 'FAIL' : 'PASS',
    actual: `expectedBossMs=${d.expectedBossMs}ms · bossExists=${d.bossExists} · bossActive=${d.bossActive}`,
    cause: bossBad ? 'BOSS 存在但目标时长 ≤0 / 非有限值，TTK 控制器会除零或失去目标' : undefined,
    fix: bossBad ? '确认 prepareStage / computeArtillery 已设置 expectedBossMs > 0，并校验存档 ai 字段' : undefined,
  });

  // 5. Director summary
  const logsText = d.logs.length > 0 ? d.logs.map((l) => oneLine(l)).join(' / ') : '无';
  checks.push({
    id: 'director_summary',
    label: '导演状态摘要（GEN / EVO / RANK / REQ / BATT / last3Logs）',
    status: 'PASS',
    actual: `GEN #${d.generation} · ${d.evoLabel} · RANK ${d.scoreRank} · REQ ${d.reqPoints} · BATT ${r2(d.batteryMs / 1000)}s/${r2(d.maxBatteryMs / 1000)}s · liveSkill ${fmtNum(d.liveSkill)} · phase ${d.phase} · 难度 ${d.difficulty} · ACT ${d.actNumber}${d.overtimeLevel > 0 ? `+OT${d.overtimeLevel}` : ''} · last3Logs: ${logsText}`,
  });

  return checks;
}

/* ------------------------------------------------------------------ */
/*  Offline / Service Worker collection                                */
/* ------------------------------------------------------------------ */

async function collectOfflineData(): Promise<OfflineData> {
  const standalone = safeMatchMedia('(display-mode: standalone)')
    || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  const fullscreen = safeMatchMedia('(display-mode: fullscreen)');
  const data: OfflineData = {
    onLine: navigator.onLine !== false,
    swSupported: false,
    swRegistered: false,
    swControlled: false,
    swScope: '',
    swActiveState: 'none',
    swWaiting: false,
    swWaitingState: 'none',
    swInstalling: false,
    swInstallingState: 'none',
    cacheApi: typeof caches !== 'undefined',
    cacheNames: [],
    cacheEntries: {},
    cacheTotal: 0,
    cacheError: '',
    estimateSupported: false,
    usage: 0,
    quota: 0,
    appVersion: APP_VERSION,
    displayMode: standalone ? 'standalone' : fullscreen ? 'fullscreen' : 'browser',
  };

  try {
    data.swSupported = 'serviceWorker' in navigator;
  } catch {
    data.swSupported = false;
  }
  if (data.swSupported) {
    try {
      data.swControlled = !!navigator.serviceWorker.controller;
    } catch {
      data.swControlled = false;
    }
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg) {
        data.swRegistered = true;
        data.swScope = reg.scope || '';
        data.swActiveState = reg.active?.state ?? 'none';
        data.swWaiting = !!reg.waiting;
        data.swWaitingState = reg.waiting?.state ?? 'none';
        data.swInstalling = !!reg.installing;
        data.swInstallingState = reg.installing?.state ?? 'none';
      }
    } catch (err) {
      data.cacheError = `SW: ${errorMessage(err).slice(0, 80)}`;
    }
  }

  if (data.cacheApi) {
    try {
      const names = await caches.keys();
      data.cacheNames = names.slice().sort();
      for (const name of data.cacheNames) {
        try {
          const cache = await caches.open(name);
          const keys = await cache.keys();
          data.cacheEntries[name] = keys.length;
          data.cacheTotal += keys.length;
        } catch {
          data.cacheEntries[name] = 0;
        }
      }
    } catch (err) {
      data.cacheError = `${data.cacheError ? `${data.cacheError} · ` : ''}caches: ${errorMessage(err).slice(0, 80)}`;
    }
  }

  try {
    const estimateFn = navigator.storage?.estimate;
    if (typeof estimateFn === 'function') {
      const est = await estimateFn.call(navigator.storage);
      data.estimateSupported = true;
      data.usage = n(est?.usage);
      data.quota = n(est?.quota);
    }
  } catch {
    data.estimateSupported = false;
  }
  return data;
}

function buildOfflineChecks(d: OfflineData): DiagCheck[] {
  const checks: DiagCheck[] = [];

  // 1. Network
  const offlineNoCache = !d.onLine && !d.swControlled && d.cacheTotal === 0;
  checks.push({
    id: 'network',
    label: '网络状态（navigator.onLine）',
    status: offlineNoCache ? 'WARN' : 'PASS',
    actual: d.onLine
      ? `online · SW controlled=${d.swControlled} · 离线缓存 ${d.cacheTotal} 条`
      : (offlineNoCache
        ? 'offline · 未检测到 Service Worker 控制与离线缓存，离线可能无法启动'
        : `offline · 离线缓存可用（SW controlled=${d.swControlled} · 缓存 ${d.cacheTotal} 条）`),
    cause: offlineNoCache ? '首次访问尚未完成预缓存，或浏览器禁用了 Service Worker' : undefined,
    fix: offlineNoCache ? '联网后刷新一次等待预缓存完成；确认通过 HTTPS/localhost 访问以启用 SW' : undefined,
  });

  // 2. SW state
  let swStatus: DiagStatus = 'PASS';
  let swActual = '';
  let swCause: string | undefined;
  let swFix: string | undefined;
  if (!d.swSupported) {
    swStatus = 'WARN';
    swActual = '浏览器不支持 Service Worker（无法离线缓存）';
    swCause = '当前 WebView/浏览器版本过旧或隐私模式禁用';
    swFix = '使用现代浏览器或安装为 PWA；开发环境可忽略';
  } else if (!d.swRegistered) {
    swStatus = 'WARN';
    swActual = `未检测到已注册的 Service Worker · controlled=${d.swControlled}`;
    swCause = '开发服务器（vite dev）或首次加载尚未完成注册';
    swFix = '生产构建（npm run build && preview）下验证；首次加载后刷新一次使 SW 接管';
  } else if (d.swWaiting) {
    swStatus = 'WARN';
    swActual = `waiting=true（${d.swWaitingState}）· active=${d.swActiveState} · controlled=${d.swControlled} · 发现新版本等待激活`;
    swCause = '新版本 Service Worker 已安装，但旧页面仍占用控制权';
    swFix = '点击底部「检查更新」触发 reg.update()；退出战斗回到标题后会自动应用更新，不会强制刷新正在进行的战斗';
  } else {
    swActual = `controlled=${d.swControlled} · active=${d.swActiveState} · waiting=none · installing=${d.swInstalling ? d.swInstallingState : 'none'}`;
  }
  checks.push({
    id: 'sw_state',
    label: 'Service Worker 状态',
    status: swStatus,
    actual: swActual,
    cause: swCause,
    fix: swFix,
  });

  // 3. Cache Storage
  const cacheBad = !d.cacheApi || d.cacheTotal === 0 || !!d.cacheError;
  const cacheNames = d.cacheNames.length > 0
    ? d.cacheNames.map((name) => `${name}(${d.cacheEntries[name] ?? 0})`).join('，')
    : '无';
  checks.push({
    id: 'cache_storage',
    label: 'Cache Storage 离线缓存',
    status: cacheBad ? 'WARN' : 'PASS',
    actual: !d.cacheApi
      ? 'Cache Storage API 不可用'
      : `缓存桶 ${d.cacheNames.length} 个 · 条目 ${d.cacheTotal} 条 · ${cacheNames}${d.cacheError ? ` · 错误：${d.cacheError}` : ''}`,
    cause: cacheBad ? '尚未完成预缓存（首次访问/开发模式），或缓存 API 被禁用' : undefined,
    fix: cacheBad ? '联网访问一次让 SW 完成 precache；生产构建后确认 workbox-precache 桶存在' : undefined,
  });

  // 4. Storage estimate
  const usagePct = d.quota > 0 ? r2((d.usage / d.quota) * 100) : 0;
  checks.push({
    id: 'storage_estimate',
    label: '存储配额（navigator.storage.estimate）',
    status: d.estimateSupported && usagePct > 90 ? 'WARN' : 'PASS',
    actual: d.estimateSupported
      ? `${fmtBytes(d.usage)} / ${fmtBytes(d.quota)}（${usagePct}%）`
      : '浏览器不支持 storage.estimate()（已跳过）',
    cause: d.estimateSupported && usagePct > 90 ? '站点存储占用接近配额上限，写入可能失败' : undefined,
    fix: d.estimateSupported && usagePct > 90 ? '清理旧缓存（设置或升级后自动清理）并检查 HD 资源缓存' : undefined,
  });

  // 5. Version / display mode
  checks.push({
    id: 'version_display',
    label: '版本与显示模式',
    status: 'PASS',
    actual: `appVersion v${d.appVersion} · displayMode=${d.displayMode} · controlled=${d.swControlled} · scope=${d.swScope || '-'}`,
  });

  return checks;
}

/* ------------------------------------------------------------------ */
/*  Device & error log collection                                      */
/* ------------------------------------------------------------------ */

function collectDeviceData(snapshot: ViewportSnapshot, errors: ErrorEntry[]): DeviceData {
  const wakeLock = (() => {
    try {
      return getWakeLockStatus();
    } catch {
      return { supported: false, active: false, blocked: false };
    }
  })();
  const audioInfo = (() => {
    try {
      return audio.contextInfo();
    } catch {
      return { unlocked: false, state: 'error', sampleRate: 0, muted: false };
    }
  })();
  let clipboard = false;
  try {
    clipboard = typeof navigator.clipboard?.writeText === 'function';
  } catch {
    clipboard = false;
  }
  let canvasFilter = false;
  try {
    canvasFilter = supportsCanvasFilter();
  } catch {
    canvasFilter = false;
  }
  const errorCounts = { error: 0, rejection: 0, glLost: 0, glRestored: 0 };
  for (const entry of errors) {
    if (entry.type === 'error') errorCounts.error += 1;
    else if (entry.type === 'unhandledrejection') errorCounts.rejection += 1;
    else if (entry.type === 'webglcontextlost') errorCounts.glLost += 1;
    else if (entry.type === 'webglcontextrestored') errorCounts.glRestored += 1;
  }
  return {
    isIOS: snapshot.environment.isIOS,
    platform: snapshot.environment.platform || 'n/a',
    orientation: snapshot.orientation || 'unknown',
    dpr: snapshot.devicePixelRatio,
    viewport: `${snapshot.window.innerWidth}×${snapshot.window.innerHeight}`,
    screen: `${snapshot.screen.width}×${snapshot.screen.height}`,
    secureContext: window.isSecureContext === true,
    wakeLock,
    audio: audioInfo,
    canvasFilter,
    clipboard,
    reducedMotion: safeMatchMedia('(prefers-reduced-motion: reduce)'),
    errorCounts,
  };
}

function buildDeviceChecks(d: DeviceData, errors: ErrorEntry[]): DiagCheck[] {
  const checks: DiagCheck[] = [];

  // 1. Wake Lock
  let wlStatus: DiagStatus = 'PASS';
  let wlActual = '';
  let wlCause: string | undefined;
  let wlFix: string | undefined;
  if (!d.wakeLock.supported) {
    wlStatus = 'WARN';
    wlActual = '不支持 Screen Wake Lock API（supported=false）';
    wlCause = '浏览器/WebView 版本不支持，或非安全上下文';
    wlFix = '升级系统浏览器 / 使用 HTTPS 或已安装 PWA；游戏仍可运行，但需手动防止锁屏';
  } else if (d.wakeLock.blocked) {
    wlStatus = 'WARN';
    wlActual = 'supported=true · active=false · blocked=true（被低电量模式/策略阻止）';
    wlCause = '低电量模式或页面策略拒绝了 Wake Lock 请求（NotAllowedError）';
    wlFix = '关闭低电量模式后任意点击屏幕重试；确认页面处于前台可见状态';
  } else {
    wlActual = `supported=true · ${d.wakeLock.active ? 'active（已激活）' : 'inactive（未激活/页面不可见）'}`;
  }
  checks.push({ id: 'wake_lock', label: '屏幕常亮（Wake Lock）', status: wlStatus, actual: wlActual, cause: wlCause, fix: wlFix });

  // 2. AudioContext
  let audioStatus: DiagStatus = 'PASS';
  let audioActual = '';
  let audioCause: string | undefined;
  let audioFix: string | undefined;
  const a = d.audio;
  const rateText = a.sampleRate > 0 ? `${a.sampleRate}Hz` : 'sampleRate=n/a';
  if (a.state === 'closed') {
    audioStatus = 'FAIL';
    audioActual = `AudioContext=closed · ${rateText} · muted=${a.muted}`;
    audioCause = 'AudioContext 被关闭（资源释放/异常），后续音效全部静音';
    audioFix = '刷新页面重新创建音频图；检查是否有代码调用 ctx.close()';
  } else if (!a.unlocked || a.state === 'suspended' || a.state === 'interrupted') {
    audioStatus = 'WARN';
    audioActual = `AudioContext=${a.unlocked ? a.state : 'uninitialized'} · ${rateText} · muted=${a.muted} · unlocked=${a.unlocked}`;
    audioCause = !a.unlocked
      ? '尚未发生用户交互，自动播放策略阻止 AudioContext 创建'
      : 'AudioContext 被挂起（等待手势解锁，或后台恢复未调用 resumeOutput）';
    audioFix = '点击底部「测试音效解锁」或任意交互；确认 visibilitychange 可见时调用了 resumeOutput()';
  } else {
    audioActual = `AudioContext=${a.state} · ${rateText} · muted=${a.muted} · unlocked=${a.unlocked}`;
  }
  checks.push({ id: 'audio_state', label: '音频上下文（AudioContext）', status: audioStatus, actual: audioActual, cause: audioCause, fix: audioFix });

  // 3. Canvas filter
  checks.push({
    id: 'canvas_filter',
    label: 'Canvas 2D filter 支持（supportsCanvasFilter）',
    status: d.canvasFilter ? 'PASS' : 'WARN',
    actual: `supportsCanvasFilter()=${d.canvasFilter}`,
    cause: d.canvasFilter ? undefined : '旧版 Safari/WebView 忽略 ctx.filter，表面材质走降级合成路径（画质略低）',
    fix: d.canvasFilter ? undefined : '无需处理；若画面异常请升级系统浏览器',
  });

  // 4. Clipboard API
  checks.push({
    id: 'clipboard_api',
    label: 'Clipboard API 可用性',
    status: d.clipboard ? 'PASS' : 'WARN',
    actual: d.clipboard ? 'navigator.clipboard.writeText 可用（安全上下文）' : '不可用（非 HTTPS / 旧浏览器），复制将回退到 textarea 自动选中',
    cause: d.clipboard ? undefined : '页面不在安全上下文（HTTPS/localhost）或浏览器未实现异步剪贴板',
    fix: d.clipboard ? undefined : '使用「复制精简诊断报告」的 textarea 自动选中回退，长按全选复制即可',
  });

  // 5. Reduced motion
  checks.push({
    id: 'reduced_motion',
    label: 'prefers-reduced-motion',
    status: 'PASS',
    actual: `reducedMotion=${d.reducedMotion} · secureContext=${d.secureContext}`,
  });

  // 6. Error black box
  const total = errors.length;
  let errStatus: DiagStatus = 'PASS';
  if (total > 0) {
    const severe = d.errorCounts.glLost > 0 || total >= 3;
    errStatus = severe ? 'FAIL' : 'WARN';
  }
  const latest = errors[0];
  checks.push({
    id: 'error_log',
    label: '全局错误黑匣子（最近 10 条）',
    status: errStatus,
    actual: total === 0
      ? '未捕获到 window.error / unhandledrejection / webglcontextlost'
      : `共 ${total} 条（error ${d.errorCounts.error} · rejection ${d.errorCounts.rejection} · glLost ${d.errorCounts.glLost} · glRestored ${d.errorCounts.glRestored}）· 最近：${latest.time} [${latest.type}] ${latest.message}`,
    cause: total > 0 ? '运行时未捕获异常 / Promise 拒绝 / WebGL 上下文丢失' : undefined,
    fix: total > 0 ? '查看本模块下方「错误黑匣子」堆栈摘要定位模块；WebGL 丢失请检查显存/后台切换，必要时降档或刷新' : undefined,
  });

  // 7. Device summary
  checks.push({
    id: 'device_info',
    label: '设备与视口摘要',
    status: 'PASS',
    actual: `isIOS=${d.isIOS} · ${d.viewport} · screen ${d.screen} · DPR ${d.dpr} · ${d.orientation} · ${d.platform}`,
  });

  return checks;
}

/* ------------------------------------------------------------------ */
/*  Report assembly                                                    */
/* ------------------------------------------------------------------ */

function statusRank(s: DiagStatus): number {
  return s === 'FAIL' ? 0 : s === 'WARN' ? 1 : 2;
}

function worstStatus(checks: DiagCheck[]): DiagStatus {
  let worst: DiagStatus = 'PASS';
  for (const c of checks) if (statusRank(c.status) < statusRank(worst)) worst = c.status;
  return worst;
}

function makeModule(
  id: DiagModule['id'],
  index: number,
  title: string,
  checks: DiagCheck[],
  data: Record<string, unknown>,
): DiagModule {
  let pass = 0;
  let warn = 0;
  let fail = 0;
  for (const c of checks) {
    if (c.status === 'FAIL') fail += 1;
    else if (c.status === 'WARN') warn += 1;
    else pass += 1;
  }
  return { id, index, title, status: worstStatus(checks), pass, warn, fail, checks, data };
}

function gradeFor(score: number, fail: number, warn: number): string {
  if (fail >= 2 || score < 50) return '异常';
  if (fail > 0) return '存在故障';
  if (warn > 0) return score >= 90 ? '良好' : '需关注';
  return '健康';
}

function buildReport(snapshot: ViewportSnapshot, frames: FrameStats, offline: OfflineData, errors: ErrorEntry[]): DiagReport {
  // Sanitize URLs before they enter the report / raw data / JSON output.
  snapshot.environment.locationHref = sanitizeUrl(snapshot.environment.locationHref);
  snapshot.environment.referrer = sanitizeReferrer(snapshot.environment.referrer);

  const viewportChecks = buildViewportChecks(snapshot);
  const perfData = collectPerfData(frames);
  const perfChecks = buildPerfChecks(perfData);
  const gameplayData = collectGameplayData();
  const gameplayChecks = buildGameplayChecks(gameplayData);
  const directorData = collectDirectorData();
  const storageData = scanLocalStorage();
  const directorChecks = buildDirectorChecks(directorData, storageData);
  const offlineChecks = buildOfflineChecks(offline);
  const deviceData = collectDeviceData(snapshot, errors);
  const deviceChecks = buildDeviceChecks(deviceData, errors);

  const modules: DiagModule[] = [
    makeModule('viewport', 1, '视口与全面屏体检', viewportChecks, snapshot as unknown as Record<string, unknown>),
    makeModule('perf', 2, '性能、WebGL 与对象池体检', perfChecks, perfData as unknown as Record<string, unknown>),
    makeModule('gameplay', 3, '战斗完整性体检（纯只读）', gameplayChecks, gameplayData as unknown as Record<string, unknown>),
    makeModule('director', 4, 'AI 导演与存档体检', directorChecks, { director: directorData, storage: storageData } as unknown as Record<string, unknown>),
    makeModule('offline', 5, 'PWA 离线与版本更新体检', offlineChecks, offline as unknown as Record<string, unknown>),
    makeModule('device', 6, '移动端能力与错误黑匣子', deviceChecks, { ...deviceData, errors } as unknown as Record<string, unknown>),
  ];

  let pass = 0;
  let warn = 0;
  let fail = 0;
  for (const m of modules) {
    pass += m.pass;
    warn += m.warn;
    fail += m.fail;
  }
  const score = Math.max(0, Math.min(100, 100 - fail * 30 - warn * 8));
  const status: DiagStatus = fail > 0 ? 'FAIL' : warn > 0 ? 'WARN' : 'PASS';

  return {
    meta: {
      generatedAt: new Date().toISOString(),
      appVersion: APP_VERSION,
      url: snapshot.environment.locationHref,
      userAgent: snapshot.environment.userAgent,
      summary: { score, pass, warn, fail, grade: gradeFor(score, fail, warn), status },
      pausedByDiag,
      inBattle: gameplayData.inBattle,
      samplingMs: frames.durationMs,
    },
    viewport: snapshot,
    perf: perfData,
    gameplay: gameplayData,
    director: directorData,
    storage: storageData,
    offline,
    device: deviceData,
    errors,
    modules,
  };
}

function buildViewportChecks(s: ViewportSnapshot): DiagCheck[] {
  const checks: DiagCheck[] = [];
  const canvasBottom = n(s.dom.canvas.rect.bottom);
  const bodyBottom = n(s.dom.body.rect.bottom);
  const htmlBottom = n(s.dom.html.rect.bottom);
  const minRootBottom = Math.min(bodyBottom, htmlBottom);
  const cut = r2(Math.max(0, canvasBottom - minRootBottom));
  const clipped = cut > 0.5;
  const screenH = n(s.screen.height);
  const innerW = n(s.window.innerWidth);
  const standalone = s.environment.displayMode.standaloneMedia
    || s.environment.displayMode.navigatorStandalone
    || /ios-standalone/.test(s.environment.displayMode.htmlClasses);
  const fullBleed = innerW <= 620 || standalone;

  // 1. Root clipping
  checks.push({
    id: 'clip_body',
    label: '根容器裁切（html/body 底边 vs canvas 底边）',
    status: clipped ? 'FAIL' : 'PASS',
    actual: clipped
      ? `html/body 仅 ${r2(minRootBottom)}px，截断 canvas ${cut}px（body.bottom ${bodyBottom} / html.bottom ${htmlBottom} / canvas.bottom ${canvasBottom} · isClippedByBody=${s.isClippedByBody}）`
      : `body.bottom ${bodyBottom}px · html.bottom ${htmlBottom}px ≥ canvas.bottom ${canvasBottom}px（未裁切 · isClippedByBody=${s.isClippedByBody}）`,
    cause: clipped ? 'html/body 高度被 100% / dvh 锁在较短布局视口，overflow:hidden 把画布底部裁进黑带' : undefined,
    fix: clipped ? 'iOS standalone 下把 html/body 高度设为 var(--kb-vh) 且 overflow:visible；核对 --kb-vh 是否取到物理屏高' : undefined,
  });

  // 2. Canvas fills physical screen
  const gap = r2(screenH - canvasBottom);
  const fillBad = fullBleed && canvasBottom < screenH - 2;
  checks.push({
    id: 'fill_screen',
    label: '画布铺满物理屏（canvas.bottom vs screen.height）',
    status: fillBad ? 'FAIL' : 'PASS',
    actual: fillBad
      ? `canvas.bottom ${canvasBottom}px < screen.height ${screenH}px，底部缺口 ${gap}px`
      : `canvas.bottom ${canvasBottom}px / screen.height ${screenH}px${fullBleed ? '' : '（桌面卡片模式，按设计不铺满物理屏）'}`,
    cause: fillBad ? '画布容器高度未跟随物理屏（100dvh / innerHeight 短于 screen.height）' : undefined,
    fix: fillBad ? '确认 --kb-vh = max(screenH, 100lvh) 已写入 :root，且 #game-container / #stage-frame 使用 var(--kb-vh)' : undefined,
  });

  // 3. --kb-game-h sync
  const units = s.meta.cssUnitsPx;
  const gameH = n(units['--kb-game-h']);
  const lvh = n(units['100lvh']);
  const diffLvh = r2(Math.abs(gameH - lvh));
  const diffScreen = r2(Math.abs(gameH - screenH));
  const varBad = diffLvh > 2 || (fullBleed && diffScreen > 2);
  checks.push({
    id: 'game_h_var',
    label: '--kb-game-h 与 100lvh / screenH 一致性',
    status: varBad ? 'WARN' : 'PASS',
    actual: `--kb-game-h ${gameH}px · 100lvh ${lvh}px（Δ${diffLvh}px）· screenH ${screenH}px（Δ${diffScreen}px）· 阈值 >2px`,
    cause: varBad ? 'CSS 变量未更新，或 standalone 媒体查询回退到了 100dvh' : undefined,
    fix: varBad ? '在 syncAppHeightVar() 后确认 --kb-game-h = var(--kb-vh, 100lvh)，并在 resize / visibilitychange 重新计算' : undefined,
  });

  // 4. Background coverage
  const bg = s.phaser.background;
  const bgDelta = n(s.deltas.bgBottom_minus_canvasBottom);
  const bgNone = bg.bgSource === 'none';
  const bgBad = !bgNone && bgDelta < -2;
  checks.push({
    id: 'bg_cover',
    label: '背景贴图覆盖到画布底边',
    status: bgNone ? 'WARN' : bgBad ? 'FAIL' : 'PASS',
    actual: bgNone
      ? `未检测到背景层（bgSource=none · bgBottom 0px · canvas.bottom ${canvasBottom}px）`
      : `bgSource=${bg.bgSource} · bgBottom ${bg.bgBottomCss}px · canvas.bottom ${canvasBottom}px · Δ${bgDelta}px（阈值 < -2px）`,
    cause: bgNone
      ? '场景尚未就绪或背景精灵被销毁'
      : (bgBad ? '背景层仍按 960 设计高或未随 GAME_HEIGHT 拉伸，底部露出 #02030c 底色' : undefined),
    fix: bgNone
      ? '确认 TitleScene.bgImage / GameScene.bg.layers 已创建'
      : (bgBad ? '在 syncViewSize() / setDisplaySize(W, GAME_HEIGHT) 让背景 displayHeight ≥ 画布高' : undefined),
  });

  // 5. Bottom pixel
  const color = s.deltas.colorAtSampledBottom;
  const colorDetail = s.deltas.colorAtSampledBottomDetail;
  const gs = gameRef ? safeGetScene(gameRef, 'GameScene') : null;
  const battle = sceneAlive(gs);
  const bgKeysText = JSON.stringify([
    bg.titleBg.texture,
    bg.gameBg.layers.map((l) => l.key),
    bg.gameBg.fxLayers.map((l) => l.key),
  ]);
  const earth = /earth|地球/i.test(bgKeysText)
    || /earth/i.test(String((gs as unknown as GameSceneLike | null)?.stageCfg?.theme?.id ?? ''));
  const pureBlack = color === '#000000' || color === '#02030c';
  let colorStatus: DiagStatus = 'PASS';
  let colorActual = `底边采样 ${color}（${colorDetail.x},${colorDetail.y} · ${colorDetail.method} · ${colorDetail.rgba}）`;
  let colorCause: string | undefined;
  let colorFix: string | undefined;
  if (color === 'unreadable') {
    colorStatus = 'WARN';
    colorActual = `底边取色不可读（${colorDetail.method} · WebGL 读回受限）`;
    colorCause = 'WebGL 帧缓冲读回失败或画布尚未渲染';
    colorFix = '确认画布已完成首帧渲染；必要时开启参考线用肉眼核对底边';
  } else if (pureBlack && (battle || earth)) {
    colorStatus = 'WARN';
    colorActual = `底边采样 ${color}（${colorDetail.x},${colorDetail.y}）· 区域=${battle ? '战斗页' : '地球区域'}`;
    colorCause = '画布/背景未画到底或该区域本身为纯黑底色，底部出现黑条';
    colorFix = '开启参考线核对 bgBottom 与 canvas.bottom；让背景拉伸到 GAME_HEIGHT 或补充底部渐变';
  } else if (pureBlack) {
    colorActual = `底边采样 ${color}（${colorDetail.x},${colorDetail.y} · 非战斗页）`;
  }
  checks.push({
    id: 'bottom_color',
    label: '画布底边像素非纯黑（#000000 / #02030c）',
    status: colorStatus,
    actual: colorActual,
    cause: colorCause,
    fix: colorFix,
  });

  // 6. Root padding
  const parsePx = (v: string | undefined): number => {
    const x = parseFloat(String(v ?? '0'));
    return Number.isFinite(x) ? x : 0;
  };
  const htmlPadTop = parsePx(s.dom.html.computed.paddingTop);
  const htmlPadBottom = parsePx(s.dom.html.computed.paddingBottom);
  const bodyPadTop = parsePx(s.dom.body.computed.paddingTop);
  const bodyPadBottom = parsePx(s.dom.body.computed.paddingBottom);
  const padBad = htmlPadTop > 0.5 || htmlPadBottom > 0.5 || bodyPadTop > 0.5 || bodyPadBottom > 0.5;
  checks.push({
    id: 'root_padding',
    label: 'html/body 非零 padding 检测',
    status: padBad ? 'WARN' : 'PASS',
    actual: `html padding-top/bottom=${htmlPadTop}/${htmlPadBottom}px · body padding-top/bottom=${bodyPadTop}/${bodyPadBottom}px`,
    cause: padBad ? '根元素被注入 padding 挤占视口，导致画布与安全区错位' : undefined,
    fix: padBad ? '确保 html, body { padding: 0 }；安全区改用 env(safe-area-inset-*) 单独处理' : undefined,
  });

  // 7. Safe area info
  checks.push({
    id: 'safe_area',
    label: '安全区参考（safeTop / safeBottom）',
    status: 'PASS',
    actual: `safeTop ${n(units.safeTop)}px · safeBottom ${n(units.safeBottom)}px · 画布底距 safeBottom ${r2(canvasBottom - n(units.safeBottom))}px · stageFrame.styleHeight=${s.stageFrame.styleHeight} · inlineHeight=${s.stageFrame.inlineHeight}`,
  });

  return checks;
}

/* ------------------------------------------------------------------ */
/*  Markdown / JSON output                                             */
/* ------------------------------------------------------------------ */

function collectIssueList(report: DiagReport): Array<DiagCheck & { moduleTitle: string }> {
  const out: Array<DiagCheck & { moduleTitle: string }> = [];
  for (const m of report.modules) {
    for (const c of m.checks) {
      if (c.status !== 'PASS') out.push({ ...c, moduleTitle: m.title });
    }
  }
  out.sort((a, b) => statusRank(a.status) - statusRank(b.status));
  return out;
}

function buildMarkdown(report: DiagReport): string {
  const s = report.meta.summary;
  const vp = report.viewport;
  const perf = report.perf;
  const gp = report.gameplay;
  const dir = report.director;
  const off = report.offline;
  const dev = report.device;
  const lines: string[] = [];

  lines.push('# 卡门线突围 · 全维自检诊断报告');
  lines.push(`v${report.meta.appVersion} · ${report.meta.generatedAt} · ${vp.window.innerWidth}×${vp.window.innerHeight} · DPR ${vp.devicePixelRatio} · iOS=${dev.isIOS} · 战斗=${report.meta.inBattle ? (report.meta.pausedByDiag ? '已暂停（诊断）' : gp.paused ? '已暂停' : '进行中') : '否'}`);
  lines.push('');
  lines.push(`## 总览：健康评分 ${s.score}/100 · ${s.pass} 通过 · ${s.warn} 警告 · ${s.fail} 失败（${s.grade}）`);

  const issues = collectIssueList(report);
  if (issues.length > 0) {
    lines.push('');
    lines.push(`## 问题项（FAIL 优先，共 ${issues.length}）`);
    for (const it of issues.slice(0, 8)) {
      lines.push(`- [${it.status}] ${it.moduleTitle} · ${it.label}: ${oneLine(it.actual)}`);
      if (it.fix) lines.push(`  建议: ${oneLine(it.fix)}`);
    }
    if (issues.length > 8) lines.push(`- …其余 ${issues.length - 8} 项见完整 JSON`);
  }

  lines.push('');
  lines.push('## 关键指标');
  const vd = vp.deltas;
  lines.push(`- 视口: inner ${vp.window.innerWidth}×${vp.window.innerHeight} · canvas ${vp.dom.canvas.rect.width}×${vp.dom.canvas.rect.height} @bottom ${vp.dom.canvas.rect.bottom} · body.bottom ${vp.dom.body.rect.bottom} · html.bottom ${vp.dom.html.rect.bottom} · screenH ${vp.screen.height} · --kb-game-h ${vp.meta.cssUnitsPx['--kb-game-h']}px（100lvh ${vp.meta.cssUnitsPx['100lvh']}px）· safeT/B ${vp.meta.cssUnitsPx.safeTop}/${vp.meta.cssUnitsPx.safeBottom} · bgΔ ${vd.bgBottom_minus_canvasBottom}px · bottom ${vd.colorAtSampledBottom}`);
  lines.push(`- 性能: FPS 均 ${perf.fps.avgFps}/最低 ${perf.fps.minFps} · p95 ${perf.fps.p95FrameMs}ms · 卡顿 ${perf.fps.jankFrames} · children ${perf.sceneChildren.total} · 光源 ${perf.lights.active}/${perf.lights.pool}（${perf.quality.tier}）· WebGL lost=${perf.webgl.contextLost} · GPU ${perf.webgl.gpuRenderer} · 幽灵圈 ${perf.ghostBodies.total}`);
  lines.push(`- 玩法: 无敌剩余 ${gp.player.invincibleRemainMs}ms · 命中圈 ${gp.player.worldRadius}px/偏移 ${gp.player.centerOffset}px · 敌弹 ${gp.enemyBullets.active}/${gp.enemyBullets.cap}（半径 ${gp.enemyBullets.minRadius}–${gp.enemyBullets.maxRadius}px 越界 ${gp.enemyBullets.outOfRange}）· autopilot=${gp.flags.autopilot ? 'on' : 'off'} · telemetryPaused=${gp.flags.telemetryPaused} · LOCK_ON=${gp.flags.lockOn ? 'on' : 'off'}`);
  lines.push(`- 导演: GEN #${dir.generation} · ${dir.evoLabel} · RANK ${dir.scoreRank} · REQ ${dir.reqPoints} · BATT ${r2(dir.batteryMs / 1000)}s/${r2(dir.maxBatteryMs / 1000)}s · liveSkill ${fmtNum(dir.liveSkill)} · enemyHpMult ${fmtNum(dir.enemyHpMult)} · bossHpMult ${fmtNum(dir.bossHpMult)} · expectedBossMs ${dir.expectedBossMs} · 日志 ${dir.logs.length ? dir.logs.map((l) => oneLine(l)).join(' | ').slice(0, 160) : '无'}`);
  lines.push(`- 离线: online=${off.onLine} · SW ${off.swRegistered ? `active=${off.swActiveState} waiting=${off.swWaiting} controlled=${off.swControlled}` : (off.swSupported ? '未注册' : '不支持')} · caches ${off.cacheNames.length} 桶/${off.cacheTotal} 条 · 存储 ${off.estimateSupported ? `${fmtBytes(off.usage)}/${fmtBytes(off.quota)}` : 'n/a'} · localStorage ${report.storage.keys.length} 键/${fmtBytes(report.storage.totalGameBytes)}`);
  lines.push(`- 设备: WakeLock ${dev.wakeLock.supported ? (dev.wakeLock.blocked ? 'blocked' : dev.wakeLock.active ? 'active' : 'inactive') : 'unsupported'} · Audio ${dev.audio.state}${dev.audio.sampleRate ? ` ${dev.audio.sampleRate}Hz` : ''} muted=${dev.audio.muted} · canvasFilter=${dev.canvasFilter} · clipboard=${dev.clipboard} · reducedMotion=${dev.reducedMotion}`);

  lines.push('');
  lines.push('## 模块结果');
  for (const m of report.modules) {
    lines.push(`- ${m.index}. ${m.title}: ${m.status}（${m.pass} 通过 · ${m.warn} 警告 · ${m.fail} 失败）`);
  }

  lines.push('');
  lines.push(`## 最近错误（${report.errors.length}/${MAX_ERROR_LOG}）`);
  if (report.errors.length === 0) {
    lines.push('- 无');
  } else {
    for (const e of report.errors.slice(0, 4)) {
      lines.push(`- ${e.time} [${e.type}] ${oneLine(e.message).slice(0, 120)}${e.stack ? ` | ${oneLine(e.stack).slice(0, 120)}` : ''}`);
    }
    if (report.errors.length > 4) lines.push(`- …其余 ${report.errors.length - 4} 条见完整 JSON`);
  }

  return lines.join('\n');
}

function buildJson(report: DiagReport): string {
  try {
    const out = {
      ...report,
      modules: report.modules.map((m) => ({
        id: m.id,
        index: m.index,
        title: m.title,
        status: m.status,
        pass: m.pass,
        warn: m.warn,
        fail: m.fail,
        checks: m.checks,
      })),
    };
    return JSON.stringify(out, null, 2);
  } catch {
    return '{}';
  }
}

/* ------------------------------------------------------------------ */
/*  Module state                                                       */
/* ------------------------------------------------------------------ */

let gameRef: Game | null = null;
let panelEl: HTMLElement | null = null;
let guideEl: HTMLElement | null = null;
let gateEl: HTMLElement | null = null;
let capsuleEl: HTMLButtonElement | null = null;
let cyanLineObj: Phaser.GameObjects.Rectangle | null = null;
let guidesOn = false;
let currentReport: DiagReport | null = null;
let readyPromise: Promise<DiagReport | null> | null = null;
let runToken = 0;
let styleInjected = false;
let apiInstalled = false;
let resizeTimer: number | null = null;
let pausedByDiag = false;

/* ------------------------------------------------------------------ */
/*  CSS                                                                */
/* ------------------------------------------------------------------ */

const DIAG_CSS = `
#${CAPSULE_ID}{position:fixed;right:calc(env(safe-area-inset-right,0px) + 3px);top:50%;transform:translateY(-50%);z-index:9400;display:none;align-items:center;justify-content:center;width:30px;height:38px;padding:0;margin:0;border-radius:999px;border:1px solid rgba(95,232,255,.6);background:rgba(4,12,28,.5);color:#cfefff;font:800 8.5px/1 ui-monospace,Consolas,monospace;letter-spacing:.2px;opacity:.4;pointer-events:auto;touch-action:manipulation;-webkit-user-select:none;user-select:none;cursor:pointer;backdrop-filter:blur(4px);-webkit-backdrop-filter:blur(4px);-webkit-tap-highlight-color:transparent;}
body.kb-game #${CAPSULE_ID}{display:flex;}
#${CAPSULE_ID}:active{opacity:.95;}
body.kb-diag-open #${CAPSULE_ID},body.kb-diag-gate-open #${CAPSULE_ID}{display:none !important;}
#${PANEL_ID}{position:fixed;inset:0;z-index:12500;display:flex;justify-content:center;align-items:flex-start;padding:calc(env(safe-area-inset-top,0px) + 6px) 8px calc(env(safe-area-inset-bottom,0px) + 6px);background:rgba(2,4,12,.62);pointer-events:auto;touch-action:manipulation;font-family:"PingFang SC","Microsoft YaHei","Segoe UI",sans-serif;color:#eaf6ff;-webkit-tap-highlight-color:transparent;}
#${PANEL_ID} *{box-sizing:border-box;-webkit-tap-highlight-color:transparent;}
#${PANEL_ID} .kb-diag-card{width:min(680px,100%);max-height:100%;display:flex;flex-direction:column;border-radius:18px;border:1px solid rgba(95,232,255,.5);background:rgba(6,12,26,.98);box-shadow:0 18px 60px rgba(0,0,0,.65),0 0 0 1px rgba(0,0,0,.5);overflow:hidden;}
#${PANEL_ID} .kb-diag-head{flex:0 0 auto;display:flex;align-items:flex-start;justify-content:space-between;gap:8px;padding:10px 12px 8px;border-bottom:1px solid rgba(95,232,255,.14);}
#${PANEL_ID} h2{margin:0;font-size:15px;line-height:1.25;font-weight:800;letter-spacing:.3px;color:#f4fbff;}
#${PANEL_ID} h2 span{display:inline-block;margin-left:5px;padding:1px 6px;border:1px solid rgba(95,232,255,.5);border-radius:999px;font-size:9.5px;font-weight:700;color:#5fe8ff;vertical-align:middle;}
#${PANEL_ID} .kb-diag-sub{margin:3px 0 0;font:500 10.5px/1.4 ui-monospace,Consolas,monospace;color:#8aa2bd;word-break:break-all;}
#${PANEL_ID} .kb-diag-x{flex:0 0 auto;width:40px;height:40px;padding:0;border-radius:10px;border:1px solid rgba(95,232,255,.35);background:rgba(13,28,51,.9);color:#cfeaff;font:800 16px/1 inherit;font-family:inherit;cursor:pointer;touch-action:manipulation;}
#${PANEL_ID} .kb-diag-scroll{flex:1 1 auto;min-height:0;overflow-y:auto;-webkit-overflow-scrolling:touch;touch-action:pan-y;padding:10px 12px 12px;display:flex;flex-direction:column;gap:9px;}
#${PANEL_ID} .kb-diag-overview{flex:0 0 auto;display:flex;align-items:center;gap:12px;padding:10px 12px;border-radius:14px;border:1px solid rgba(95,232,255,.35);background:linear-gradient(180deg,rgba(12,28,52,.9),rgba(6,14,30,.9));}
#${PANEL_ID} .kb-diag-overview.is-pass{border-color:rgba(92,255,157,.55);background:linear-gradient(180deg,rgba(8,38,28,.9),rgba(6,20,18,.9));}
#${PANEL_ID} .kb-diag-overview.is-warn{border-color:rgba(255,200,87,.65);background:linear-gradient(180deg,rgba(48,34,8,.85),rgba(20,14,6,.9));}
#${PANEL_ID} .kb-diag-overview.is-fail{border-color:rgba(255,77,94,.8);background:linear-gradient(180deg,rgba(62,14,24,.9),rgba(24,8,14,.92));}
#${PANEL_ID} .kb-diag-score{flex:0 0 auto;display:flex;flex-direction:column;align-items:center;justify-content:center;min-width:72px;padding:6px 8px;border-radius:12px;background:rgba(4,10,22,.72);border:1px solid rgba(95,232,255,.25);}
#${PANEL_ID} .kb-diag-score b{font:800 27px/1 ui-monospace,Consolas,monospace;color:#f4fbff;}
#${PANEL_ID} .kb-diag-overview.is-pass .kb-diag-score b{color:#5cff9d;}
#${PANEL_ID} .kb-diag-overview.is-warn .kb-diag-score b{color:#ffc857;}
#${PANEL_ID} .kb-diag-overview.is-fail .kb-diag-score b{color:#ff6a7a;}
#${PANEL_ID} .kb-diag-score span{font-size:9.5px;color:#8aa2bd;margin-top:3px;letter-spacing:.5px;}
#${PANEL_ID} .kb-diag-summary{flex:1 1 auto;min-width:0;}
#${PANEL_ID} .kb-diag-counts{font-size:13px;font-weight:800;display:flex;flex-wrap:wrap;gap:3px 7px;align-items:baseline;line-height:1.35;}
#${PANEL_ID} .kb-diag-counts .ok{color:#5cff9d;}
#${PANEL_ID} .kb-diag-counts .warn{color:#ffc857;}
#${PANEL_ID} .kb-diag-counts .bad{color:#ff6a7a;}
#${PANEL_ID} .kb-diag-counts .sep{color:#5c7597;}
#${PANEL_ID} .kb-diag-grade{font-size:11px;color:#cfe6ff;margin-top:3px;line-height:1.4;}
#${PANEL_ID} .kb-diag-meta{font:500 10px/1.4 ui-monospace,Consolas,monospace;color:#8aa2bd;margin-top:2px;word-break:break-all;}
#${PANEL_ID} .kb-diag-copybar{flex:0 0 auto;display:grid;grid-template-columns:1fr 1fr;gap:7px;}
#${PANEL_ID} button.kb-diag-btn{min-height:44px;padding:8px 10px;border-radius:11px;border:1.5px solid rgba(79,136,196,.5);background:rgba(13,28,51,.94);color:#cfeaff;font-family:inherit;font-size:12.5px;line-height:1.25;font-weight:800;cursor:pointer;touch-action:manipulation;}
#${PANEL_ID} button.kb-diag-btn.primary{border-color:#5fe8ff;background:linear-gradient(180deg,rgba(24,84,114,.95),rgba(14,52,78,.95));color:#f4fbff;}
#${PANEL_ID} button.kb-diag-btn.is-on{border-color:#ff4fd8;background:rgba(64,18,64,.9);color:#ffe6fb;}
#${PANEL_ID} button.kb-diag-btn:active{filter:brightness(1.2);}
#${PANEL_ID} .kb-diag-status{min-height:16px;font-size:11px;line-height:1.45;color:#5cff9d;word-break:break-word;}
#${PANEL_ID} .kb-diag-status.warn{color:#ffc857;}
#${PANEL_ID} .kb-diag-modules{display:flex;flex-direction:column;gap:7px;}
#${PANEL_ID} .kb-diag-loading{padding:16px 10px;text-align:center;font-size:12px;color:#9fb9d4;border:1px dashed rgba(95,232,255,.25);border-radius:12px;}
#${PANEL_ID} .kb-diag-mod{border-radius:12px;border:1px solid rgba(95,232,255,.22);background:rgba(8,18,36,.85);overflow:hidden;flex:0 0 auto;}
#${PANEL_ID} .kb-diag-mod.is-fail{border-color:rgba(255,77,94,.55);}
#${PANEL_ID} .kb-diag-mod.is-warn{border-color:rgba(255,200,87,.45);}
#${PANEL_ID} .kb-diag-modsum{display:flex;align-items:center;gap:7px;min-height:44px;padding:8px 10px;cursor:pointer;list-style:none;touch-action:manipulation;-webkit-user-select:none;user-select:none;}
#${PANEL_ID} .kb-diag-modsum::-webkit-details-marker{display:none;}
#${PANEL_ID} .kb-diag-modsum b{font-size:12.5px;font-weight:800;color:#eef9ff;flex:1 1 auto;line-height:1.3;}
#${PANEL_ID} .kb-diag-modsum small{font-size:10px;color:#8aa2bd;white-space:nowrap;}
#${PANEL_ID} .kb-diag-badge{flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;min-width:42px;padding:2px 6px;border-radius:6px;font:800 9.5px/1.3 ui-monospace,Consolas,monospace;letter-spacing:.4px;border:1px solid;white-space:nowrap;}
#${PANEL_ID} .kb-diag-badge.is-pass{color:#5cff9d;border-color:rgba(92,255,157,.55);background:rgba(8,34,24,.8);}
#${PANEL_ID} .kb-diag-badge.is-warn{color:#ffc857;border-color:rgba(255,200,87,.65);background:rgba(48,34,6,.8);}
#${PANEL_ID} .kb-diag-badge.is-fail{color:#ff8a97;border-color:rgba(255,77,94,.8);background:rgba(64,12,22,.85);}
#${PANEL_ID} .kb-diag-modbody{padding:0 9px 9px;display:flex;flex-direction:column;gap:7px;}
#${PANEL_ID} .kb-diag-check{border-radius:10px;border:1px solid rgba(95,232,255,.16);background:rgba(5,12,26,.75);padding:8px 9px;}
#${PANEL_ID} .kb-diag-check.is-fail{border-color:rgba(255,77,94,.6);background:rgba(46,10,18,.55);}
#${PANEL_ID} .kb-diag-check.is-warn{border-color:rgba(255,200,87,.5);background:rgba(44,32,8,.45);}
#${PANEL_ID} .kb-diag-check-head{display:flex;flex-wrap:wrap;align-items:center;gap:5px 7px;}
#${PANEL_ID} .kb-diag-check-head b{font-size:12px;color:#f2fbff;line-height:1.35;flex:1 1 140px;}
#${PANEL_ID} .kb-diag-actual{display:block;margin-top:5px;font:600 11px/1.5 ui-monospace,Consolas,monospace;color:#d6ecff;word-break:break-word;white-space:pre-wrap;}
#${PANEL_ID} .kb-diag-cause,#${PANEL_ID} .kb-diag-fix{margin:5px 0 0;font-size:11px;line-height:1.5;word-break:break-word;}
#${PANEL_ID} .kb-diag-cause{color:#ffcf9a;}
#${PANEL_ID} .kb-diag-fix{color:#a9ffd0;}
#${PANEL_ID} .kb-diag-cause b,#${PANEL_ID} .kb-diag-fix b{font-weight:800;margin-right:3px;}
#${PANEL_ID} .kb-diag-passgroup,#${PANEL_ID} .kb-diag-raw{margin-top:2px;}
#${PANEL_ID} .kb-diag-passgroup>summary,#${PANEL_ID} .kb-diag-raw>summary{min-height:38px;display:flex;align-items:center;padding:6px 8px;border-radius:9px;border:1px dashed rgba(95,232,255,.22);color:#9fb9d4;font-size:11px;cursor:pointer;list-style:none;touch-action:manipulation;}
#${PANEL_ID} .kb-diag-raw>summary{color:#8aa2bd;font-size:10.5px;}
#${PANEL_ID} .kb-diag-passgroup>summary::-webkit-details-marker,#${PANEL_ID} .kb-diag-raw>summary::-webkit-details-marker{display:none;}
#${PANEL_ID} .kb-diag-passgroup[open]>summary{margin-bottom:6px;}
#${PANEL_ID} .kb-diag-passgroup .kb-diag-check{padding:6px 8px;margin-top:5px;}
#${PANEL_ID} .kb-diag-raw pre{margin:6px 0 0;padding:8px;max-height:220px;overflow:auto;border-radius:8px;background:#030812;border:1px solid rgba(95,232,255,.15);color:#b8d4ef;font:500 10px/1.45 ui-monospace,Consolas,monospace;white-space:pre;touch-action:auto;-webkit-user-select:text;user-select:text;}
#${PANEL_ID} .kb-diag-inline-actions{display:grid;grid-template-columns:1fr;gap:6px;}
#${PANEL_ID} .kb-diag-inline-actions button.kb-diag-btn{min-height:42px;border-color:rgba(95,232,255,.5);}
#${PANEL_ID} .kb-diag-errors{display:flex;flex-direction:column;gap:5px;}
#${PANEL_ID} .kb-diag-error{padding:7px 8px;border-radius:9px;border:1px solid rgba(255,77,94,.4);background:rgba(46,10,18,.45);font:600 10.5px/1.45 ui-monospace,Consolas,monospace;color:#ffd6db;word-break:break-word;}
#${PANEL_ID} .kb-diag-error small{display:block;margin-top:3px;color:#c8a0a6;font-weight:500;}
#${PANEL_ID} .kb-diag-foot{flex:0 0 auto;padding:8px 12px calc(8px + env(safe-area-inset-bottom,0px));border-top:1px solid rgba(95,232,255,.14);background:rgba(4,10,22,.92);display:grid;grid-template-columns:1fr 1fr;gap:7px;}
#${PANEL_ID} textarea.kb-diag-clip{display:block;width:100%;min-height:72px;max-height:120px;resize:vertical;margin:0;padding:7px 8px;border-radius:10px;border:1px solid rgba(95,232,255,.28);background:#040a16;color:#cfe8ff;font:500 10px/1.45 ui-monospace,Consolas,monospace;white-space:pre;overflow:auto;touch-action:auto;-webkit-user-select:text;user-select:text;outline:none;}
#${GUIDES_ID}{position:fixed;inset:0;z-index:12200;pointer-events:none;overflow:hidden;font-family:ui-monospace,Consolas,monospace;}
#${GUIDES_ID} .kb-vp-guide{position:absolute;height:1px;pointer-events:none;box-shadow:0 1px 0 rgba(0,0,0,.8);}
#${GUIDES_ID} .kb-vp-guide span{position:absolute;top:-16px;display:block;padding:1px 5px;border-radius:4px;color:#03060f;font:800 9.5px/1.35 ui-monospace,Consolas,monospace;white-space:nowrap;pointer-events:none;box-shadow:0 2px 6px rgba(0,0,0,.6);}
#${GUIDES_ID} .kb-vp-safeband{position:absolute;background:rgba(167,139,250,.07);pointer-events:none;}
#${GUIDES_ID} .kb-vp-guide.is-safe{height:0;background:none !important;box-shadow:none;border-top:2px dashed rgba(185,167,255,.72);}
#${GUIDES_ID} .kb-vp-guide.is-safe span{top:auto;bottom:-17px;background:rgba(185,167,255,.9);color:#0b0820;}
#${GUIDES_ID} .kb-vp-guide.is-safe.is-bottom span{top:-18px;bottom:auto;}
#${GATE_ID}{position:fixed;inset:0;z-index:12600;display:none;align-items:center;justify-content:center;padding:18px;background:rgba(2,4,12,.68);pointer-events:auto;touch-action:manipulation;font-family:"PingFang SC","Microsoft YaHei","Segoe UI",sans-serif;color:#eaf6ff;backdrop-filter:blur(3px);-webkit-backdrop-filter:blur(3px);}
#${GATE_ID} *{box-sizing:border-box;}
#${GATE_ID} .kb-diag-gate-card{width:min(360px,100%);padding:16px;border-radius:16px;border:1px solid rgba(95,232,255,.55);background:rgba(6,12,26,.98);box-shadow:0 18px 60px rgba(0,0,0,.65);display:flex;flex-direction:column;gap:9px;}
#${GATE_ID} .kb-diag-gate-card b{font-size:14px;line-height:1.4;color:#f4fbff;}
#${GATE_ID} .kb-diag-gate-card p{margin:0;font-size:11.5px;line-height:1.5;color:#a9c4e2;}
#${GATE_ID} .kb-diag-gate-actions{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:4px;}
#${GATE_ID} button.kb-diag-gbtn{min-height:46px;padding:8px 10px;border-radius:11px;border:1.5px solid rgba(79,136,196,.5);background:rgba(13,28,51,.94);color:#cfeaff;font-family:inherit;font-size:12.5px;font-weight:800;cursor:pointer;touch-action:manipulation;}
#${GATE_ID} button.kb-diag-gbtn.primary{border-color:#5fe8ff;background:linear-gradient(180deg,rgba(24,84,114,.95),rgba(14,52,78,.95));color:#f4fbff;}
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
  style.textContent = DIAG_CSS;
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
/*  Capsule (?vpdebug=1 / ?diag=1)                                     */
/* ------------------------------------------------------------------ */

function mountCapsule(): void {
  if (capsuleEl && capsuleEl.isConnected) return;
  ensureStyle();
  const btn = document.createElement('button');
  btn.id = CAPSULE_ID;
  btn.type = 'button';
  btn.textContent = 'DIAG';
  btn.setAttribute('aria-label', '系统诊断');
  btn.title = '系统诊断';
  installShield(btn);
  btn.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    openDiagnosticCenter();
  });
  document.body.appendChild(btn);
  capsuleEl = btn;
}

/* ------------------------------------------------------------------ */
/*  Guides: 3 solid lines + safeTop/safeBottom dashed lines + cyan line */
/* ------------------------------------------------------------------ */

function ensureGuidesDom(): HTMLElement {
  if (guideEl && guideEl.isConnected) return guideEl;
  const root = document.createElement('div');
  root.id = GUIDES_ID;
  root.setAttribute('aria-hidden', 'true');

  // Safe-area bands (under the lines)
  for (const key of ['safeBandTop', 'safeBandBottom']) {
    const band = document.createElement('div');
    band.className = 'kb-vp-safeband';
    band.dataset.guide = key;
    band.style.display = 'none';
    root.appendChild(band);
  }

  const solid: Array<{ key: string; label: string; color: string; align: 'left' | 'center' | 'right' }> = [
    { key: 'stageFrame', label: '#stage-frame 底边', color: '#2bff6a', align: 'left' },
    { key: 'gameContainer', label: '#game-container 底边', color: '#ff3348', align: 'center' },
    { key: 'canvas', label: '<canvas> 物理底边', color: '#ff4fd8', align: 'right' },
  ];
  for (const def of solid) {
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

  const safe: Array<{ key: string; align: 'left' | 'right'; bottom?: boolean }> = [
    { key: 'safeTop', align: 'left' },
    { key: 'safeBottom', align: 'right', bottom: true },
  ];
  for (const def of safe) {
    const line = document.createElement('div');
    line.className = `kb-vp-guide is-safe${def.bottom ? ' is-bottom' : ''}`;
    line.dataset.guide = def.key;
    const tag = document.createElement('span');
    if (def.align === 'left') tag.style.left = '6px';
    else tag.style.right = '6px';
    tag.textContent = `${def.key} 0px`;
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

  // Safe-area dashed lines + translucent bands
  const units = measureCssUnits();
  const safeTop = r2(n(units.safeTop));
  const safeBottom = r2(n(units.safeBottom));
  const canvasEl = document.querySelector<HTMLCanvasElement>('#game-container canvas');
  const rect = canvasEl ? canvasEl.getBoundingClientRect() : null;
  const topLine = guideEl.querySelector<HTMLElement>('.kb-vp-guide[data-guide="safeTop"]');
  const botLine = guideEl.querySelector<HTMLElement>('.kb-vp-guide[data-guide="safeBottom"]');
  const topBand = guideEl.querySelector<HTMLElement>('.kb-vp-safeband[data-guide="safeBandTop"]');
  const botBand = guideEl.querySelector<HTMLElement>('.kb-vp-safeband[data-guide="safeBandBottom"]');
  if (!rect) {
    for (const el of [topLine, botLine, topBand, botBand]) if (el) el.style.display = 'none';
    return;
  }
  const left = Math.max(0, rect.left);
  const width = Math.max(1, Math.min(rect.width, Math.max(1, window.innerWidth - left)));
  if (topLine) {
    topLine.style.display = 'block';
    topLine.style.left = `${r2(left)}px`;
    topLine.style.width = `${r2(width)}px`;
    topLine.style.top = `${r2(rect.top + safeTop)}px`;
    const tag = topLine.querySelector<HTMLElement>('span');
    if (tag) tag.textContent = `safeTop ${safeTop}px`;
  }
  if (botLine) {
    botLine.style.display = 'block';
    botLine.style.left = `${r2(left)}px`;
    botLine.style.width = `${r2(width)}px`;
    botLine.style.top = `${r2(rect.bottom - safeBottom)}px`;
    const tag = botLine.querySelector<HTMLElement>('span');
    if (tag) tag.textContent = `safeBottom ${safeBottom}px`;
  }
  if (topBand) {
    topBand.style.display = safeTop > 0.5 ? 'block' : 'none';
    topBand.style.left = `${r2(left)}px`;
    topBand.style.width = `${r2(width)}px`;
    topBand.style.top = `${r2(rect.top)}px`;
    topBand.style.height = `${r2(safeTop)}px`;
  }
  if (botBand) {
    botBand.style.display = safeBottom > 0.5 ? 'block' : 'none';
    botBand.style.left = `${r2(left)}px`;
    botBand.style.width = `${r2(width)}px`;
    botBand.style.top = `${r2(rect.bottom - safeBottom)}px`;
    botBand.style.height = `${r2(safeBottom)}px`;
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
  if (gameRef) {
    try {
      for (const scene of gameRef.scene.getScenes(false)) {
        if (!sceneAlive(scene)) continue;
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
    const alive = gameRef.scene.getScenes(false).filter((scene) => sceneAlive(scene));
    if (alive.length === 0) return;
    const target = alive.find((s) => s.sys?.settings?.key === 'HUDScene') ?? alive[alive.length - 1];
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
  const node = panelEl?.querySelector<HTMLElement>('[data-diag-role="status"]');
  if (!node) return;
  node.textContent = text;
  node.classList.toggle('warn', warn);
}

function updateGuideButton(): void {
  const btn = panelEl?.querySelector<HTMLButtonElement>('[data-diag-act="guides"]');
  if (!btn) return;
  btn.classList.toggle('is-on', guidesOn);
  btn.setAttribute('aria-pressed', guidesOn ? 'true' : 'false');
  btn.textContent = `开关参考线：${guidesOn ? '开' : '关'}`;
}

function renderCheckHtml(c: DiagCheck, compact: boolean): string {
  const cls = c.status.toLowerCase();
  const badge = `<span class="kb-diag-badge is-${cls}">${c.status}</span>`;
  if (compact) {
    return `<div class="kb-diag-check is-${cls}">
      <div class="kb-diag-check-head">${badge}<b>${escHtml(c.label)}</b></div>
      <span class="kb-diag-actual">${escHtml(c.actual)}</span>
    </div>`;
  }
  return `<div class="kb-diag-check is-${cls}">
    <div class="kb-diag-check-head">${badge}<b>${escHtml(c.label)}</b></div>
    <span class="kb-diag-actual">${escHtml(c.actual)}</span>
    ${c.cause ? `<p class="kb-diag-cause"><b>疑似根因：</b>${escHtml(c.cause)}</p>` : ''}
    ${c.fix ? `<p class="kb-diag-fix"><b>修复建议：</b>${escHtml(c.fix)}</p>` : ''}
  </div>`;
}

function renderErrorList(errors: ErrorEntry[]): string {
  if (errors.length === 0) return '';
  const items = errors.map((e) => `<div class="kb-diag-error">[${escHtml(e.time)}] ${escHtml(e.type)} · ${escHtml(e.message)}${e.stack ? `<small>${escHtml(e.stack)}</small>` : ''}</div>`).join('');
  return `<div class="kb-diag-errors" data-diag-role="errors">${items}</div>`;
}

function renderModuleHtml(m: DiagModule, report: DiagReport): string {
  const hasIssue = m.fail > 0 || m.warn > 0;
  const problems = m.checks.filter((c) => c.status !== 'PASS').sort((a, b) => statusRank(a.status) - statusRank(b.status));
  const passes = m.checks.filter((c) => c.status === 'PASS');
  const problemHtml = problems.map((c) => renderCheckHtml(c, false)).join('');
  const passHtml = passes.length > 0
    ? `<details class="kb-diag-passgroup"><summary>通过项 ${passes.length} 项（默认折叠 · 点击展开）</summary>${passes.map((c) => renderCheckHtml(c, true)).join('')}</details>`
    : '';
  const errorBlock = m.id === 'device' ? renderErrorList(report.errors) : '';
  const updateBlock = m.id === 'offline'
    ? '<div class="kb-diag-inline-actions"><button type="button" class="kb-diag-btn" data-diag-act="check-update">检查更新</button></div>'
    : '';
  const rawHtml = `<details class="kb-diag-raw"><summary>原始数据 JSON</summary><pre>${escHtml(JSON.stringify(m.data, null, 2))}</pre></details>`;
  const counts = `${m.fail > 0 ? `${m.fail} 失败 · ` : ''}${m.warn > 0 ? `${m.warn} 警告 · ` : ''}${m.pass} 通过`;
  return `<details class="kb-diag-mod is-${m.status.toLowerCase()}" data-module="${m.id}" data-status="${m.status}"${hasIssue ? ' open' : ''}>
    <summary class="kb-diag-modsum">
      <span class="kb-diag-badge is-${m.status.toLowerCase()}">${m.status}</span>
      <b>${m.index}. ${escHtml(m.title)}</b>
      <small>${counts}</small>
    </summary>
    <div class="kb-diag-modbody">
      ${problemHtml}
      ${errorBlock}
      ${updateBlock}
      ${passHtml}
      ${rawHtml}
    </div>
  </details>`;
}

function sortedModules(report: DiagReport): DiagModule[] {
  return report.modules.slice().sort((a, b) => {
    const r = statusRank(a.status) - statusRank(b.status);
    return r !== 0 ? r : a.index - b.index;
  });
}

function renderReport(report: DiagReport): void {
  if (!panelEl) return;
  const s = report.meta.summary;
  const overview = panelEl.querySelector<HTMLElement>('[data-diag-role="overview"]');
  if (overview) {
    overview.className = `kb-diag-overview is-${s.status.toLowerCase()}`;
    overview.innerHTML = `
      <div class="kb-diag-score"><b>${s.score}</b><span>健康评分</span></div>
      <div class="kb-diag-summary">
        <div class="kb-diag-counts">
          <span class="ok">${s.pass} 通过</span><span class="sep">·</span>
          <span class="warn">${s.warn} 警告</span><span class="sep">·</span>
          <span class="bad">${s.fail} 失败</span>
        </div>
        <div class="kb-diag-grade">${escHtml(s.grade)}${s.fail > 0 ? ' · 请优先处理 FAIL 项' : s.warn > 0 ? ' · 建议关注 WARN 项' : ' · 全部检查通过'}</div>
        <div class="kb-diag-meta">v${escHtml(report.meta.appVersion)} · ${report.viewport.window.innerWidth}×${report.viewport.window.innerHeight} · DPR ${report.viewport.devicePixelRatio} · 采样 ${report.meta.samplingMs}ms${report.meta.pausedByDiag ? ' · 战斗已安全暂停' : ''}</div>
      </div>`;
  }
  const sub = panelEl.querySelector<HTMLElement>('[data-diag-role="sub"]');
  if (sub) {
    const c = report.viewport.dom.canvas.rect;
    sub.textContent = `v${report.meta.appVersion} · ${report.viewport.window.innerWidth}×${report.viewport.window.innerHeight} · canvas ${c.width}×${c.height} · ${report.meta.generatedAt}`;
  }
  const mods = panelEl.querySelector<HTMLElement>('[data-diag-role="modules"]');
  if (mods) {
    mods.innerHTML = sortedModules(report).map((m) => renderModuleHtml(m, report)).join('');
    mods.querySelectorAll<HTMLButtonElement>('[data-diag-act="check-update"]').forEach((btn) => {
      btn.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        void handleSwUpdateClick();
      });
    });
  }
  panelEl.setAttribute('data-ready', '1');
  panelEl.removeAttribute('data-loading');
}

function renderLoading(): void {
  if (!panelEl) return;
  const overview = panelEl.querySelector<HTMLElement>('[data-diag-role="overview"]');
  if (overview && !currentReport) {
    overview.className = 'kb-diag-overview';
    overview.innerHTML = `
      <div class="kb-diag-score"><b>…</b><span>健康评分</span></div>
      <div class="kb-diag-summary">
        <div class="kb-diag-counts">正在采样…</div>
        <div class="kb-diag-grade">执行 6 大模块自检（帧率采样约 0.5s）</div>
      </div>`;
  }
  const mods = panelEl.querySelector<HTMLElement>('[data-diag-role="modules"]');
  if (mods && !currentReport) {
    mods.innerHTML = '<div class="kb-diag-loading">正在执行 6 大模块自检（视口 / 性能 / 战斗 / 导演存档 / 离线 / 设备与错误）…</div>';
  }
  panelEl.setAttribute('data-loading', '1');
}

function buildPanel(): HTMLElement {
  ensureStyle();
  const root = document.createElement('div');
  root.id = PANEL_ID;
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', '全维自检诊断中心');
  root.setAttribute('data-ready', '0');
  root.innerHTML = `
    <div class="kb-diag-card">
      <div class="kb-diag-head">
        <div>
          <h2>全维自检诊断中心<span>LOCAL · OFFLINE</span></h2>
          <p class="kb-diag-sub" data-diag-role="sub">采样中…</p>
        </div>
        <button type="button" class="kb-diag-x" data-diag-act="close" aria-label="关闭">✕</button>
      </div>
      <div class="kb-diag-scroll">
        <div class="kb-diag-overview" data-diag-role="overview">
          <div class="kb-diag-score"><b>…</b><span>健康评分</span></div>
          <div class="kb-diag-summary"><div class="kb-diag-counts">正在采样…</div></div>
        </div>
        <div class="kb-diag-copybar">
          <button type="button" class="kb-diag-btn primary" data-diag-act="copy-md">复制精简诊断报告</button>
          <button type="button" class="kb-diag-btn" data-diag-act="copy-json">复制完整 JSON</button>
        </div>
        <div class="kb-diag-status" data-diag-role="status" role="status"></div>
        <div class="kb-diag-modules" data-diag-role="modules">
          <div class="kb-diag-loading">正在执行 6 大模块自检…</div>
        </div>
        <textarea class="kb-diag-clip" data-diag-role="clipboard" readonly spellcheck="false" autocomplete="off" autocapitalize="off" aria-label="诊断输出文本"></textarea>
      </div>
      <div class="kb-diag-foot">
        <button type="button" class="kb-diag-btn" data-diag-act="refresh">重新体检</button>
        <button type="button" class="kb-diag-btn" data-diag-act="guides" aria-pressed="false">开关参考线：关</button>
        <button type="button" class="kb-diag-btn" data-diag-act="audio-test">测试音效解锁</button>
        <button type="button" class="kb-diag-btn" data-diag-act="close">关闭</button>
      </div>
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
  bind('[data-diag-act="copy-md"]', () => {
    void handleCopy('md');
  });
  bind('[data-diag-act="copy-json"]', () => {
    void handleCopy('json');
  });
  bind('[data-diag-act="guides"]', () => toggleGuides());
  bind('[data-diag-act="refresh"]', () => {
    setStatus('正在重新体检…', false);
    readyPromise = runDiagnostics({ keepStatus: false });
  });
  bind('[data-diag-act="audio-test"]', () => testAudioUnlock());
  bind('[data-diag-act="close"]', () => closeDiagnosticCenter());
  return root;
}

/* ------------------------------------------------------------------ */
/*  Diagnostics run                                                    */
/* ------------------------------------------------------------------ */

async function runDiagnostics(opts: { keepStatus?: boolean } = {}): Promise<DiagReport | null> {
  if (!panelEl || !panelEl.isConnected) return null;
  const token = ++runToken;
  const startedAt = performance.now();
  panelEl.setAttribute('data-ready', '0');
  renderLoading();
  if (!opts.keepStatus) setStatus('正在采样最新诊断数据…', false);
  try {
    // 1. Viewport snapshot (+ async bottom pixel read)
    const snapshot = collectSnapshot(gameRef);
    const canvasEl = document.querySelector<HTMLCanvasElement>('#game-container canvas');
    if (snapshot.deltas.colorAtSampledBottom === 'pending') {
      const hideLine = guidesOn && !!cyanLineObj;
      if (hideLine && cyanLineObj) cyanLineObj.setVisible(false);
      const sample = await sampleBottomColor(gameRef, canvasEl);
      if (hideLine && guidesOn && cyanLineObj) cyanLineObj.setVisible(true);
      if (token !== runToken || !panelEl || !panelEl.isConnected) return null;
      snapshot.deltas.colorAtSampledBottom = sample.readable ? sample.hex : 'unreadable';
      snapshot.deltas.colorAtSampledBottomDetail = {
        x: sample.x,
        y: sample.y,
        method: sample.method,
        rgba: sample.rgba,
        alpha: sample.alpha,
        readable: sample.readable,
      };
    }
    if (token !== runToken || !panelEl || !panelEl.isConnected) return null;

    // 2. Frame sampling + offline/SW/cache probes in parallel
    const [frames, offline] = await Promise.all([sampleFrames(520), collectOfflineData()]);
    if (token !== runToken || !panelEl || !panelEl.isConnected) return null;
    if (frames.cancelled) return null;

    // 3. Build report
    const errors = deepCopy(errorRing);
    const report = buildReport(snapshot, frames, offline, errors);
    report.meta.samplingMs = Math.round(performance.now() - startedAt);
    currentReport = report;
    renderReport(report);
    if (guidesOn) positionGuideLines();
    if (!opts.keepStatus) {
      setStatus(`体检完成：健康评分 ${report.meta.summary.score} · ${report.meta.summary.pass} 通过 · ${report.meta.summary.warn} 警告 · ${report.meta.summary.fail} 失败`, report.meta.summary.fail > 0);
    }
    return report;
  } catch (err) {
    if (token === runToken && panelEl && panelEl.isConnected) {
      panelEl.setAttribute('data-ready', '1');
      panelEl.removeAttribute('data-loading');
      setStatus(`体检过程出现异常：${errorMessage(err).slice(0, 140)}`, true);
    }
    return null;
  }
}

/* ------------------------------------------------------------------ */
/*  Clipboard (with iOS textarea fallback)                             */
/* ------------------------------------------------------------------ */

let copyBusy = false;

async function handleCopy(kind: 'md' | 'json'): Promise<string> {
  if (copyBusy) return '';
  copyBusy = true;
  try {
    if (readyPromise) {
      try {
        await readyPromise;
      } catch {
        /* ignore */
      }
    }
    const report = currentReport;
    if (!report) {
      setStatus('尚未完成体检，请稍候再试…', true);
      return '';
    }
    const text = kind === 'md' ? buildMarkdown(report) : buildJson(report);
    const ta = panelEl?.querySelector<HTMLTextAreaElement>('[data-diag-role="clipboard"]');
    if (ta) ta.value = text;

    let copied = false;
    try {
      const clip = navigator.clipboard as Clipboard | undefined;
      if (clip && typeof clip.writeText === 'function') {
        copied = await Promise.race<boolean>([
          clip.writeText(text).then(() => true).catch(() => false),
          new Promise<boolean>((resolve) => window.setTimeout(() => resolve(false), 900)),
        ]);
      }
    } catch {
      copied = false;
    }
    if (copied) {
      setStatus(
        kind === 'md'
          ? '已复制精简诊断报告，可直接粘贴给 AI'
          : '已复制完整诊断 JSON（已剥离敏感 URL 参数）',
        false,
      );
      return text;
    }

    // Fallback for iOS clipboard restrictions: select the readonly textarea.
    if (ta) {
      try {
        ta.scrollIntoView({ block: 'nearest' });
      } catch {
        /* older engines */
      }
      try {
        ta.focus({ preventScroll: true });
      } catch {
        ta.focus();
      }
      try {
        ta.select();
        ta.setSelectionRange(0, text.length);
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
    return text;
  } finally {
    copyBusy = false;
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
    setStatus('参考线已开启：绿=#stage-frame · 红=#game-container · 洋红=<canvas> · 淡紫虚线=safeTop/safeBottom · 青色线=Phaser 底边', false);
  } else {
    setStatus('参考线已关闭并清除', false);
  }
}

/* ------------------------------------------------------------------ */
/*  Audio unlock test                                                  */
/* ------------------------------------------------------------------ */

function testAudioUnlock(): void {
  try {
    audio.unlock();
    audio.playSfx('click');
  } catch {
    /* ignore */
  }
  let info = { unlocked: false, state: 'error', sampleRate: 0, muted: false };
  try {
    info = audio.contextInfo();
  } catch {
    /* ignore */
  }
  setStatus(
    `音频解锁测试：AudioContext=${info.state}${info.sampleRate ? ` · ${info.sampleRate}Hz` : ''} · muted=${info.muted} · unlocked=${info.unlocked}`,
    info.state !== 'running',
  );
  // Silent refresh so the device module reflects the new AudioContext state.
  readyPromise = runDiagnostics({ keepStatus: true });
}

/* ------------------------------------------------------------------ */
/*  SW update check                                                    */
/* ------------------------------------------------------------------ */

async function triggerSwUpdate(): Promise<string> {
  if (!('serviceWorker' in navigator)) return '当前环境不支持 Service Worker，无法检查更新';
  try {
    let reg = await navigator.serviceWorker.getRegistration();
    if (!reg) {
      return '未发现已注册的 Service Worker（开发模式或尚未完成首次注册）';
    }
    await reg.update();
    return reg.waiting
      ? '已检查更新：发现新版本等待激活（退出战斗回到标题后自动应用，不会强制刷新战斗）'
      : '已检查更新：当前已是最新版本';
  } catch (err) {
    return `检查更新失败：${errorMessage(err).slice(0, 100)}`;
  }
}

async function handleSwUpdateClick(): Promise<void> {
  setStatus('正在检查 Service Worker 更新…', false);
  const msg = await triggerSwUpdate();
  setStatus(msg, !/已是最新|发现新版本/.test(msg));
  if (!panelEl) return;
  readyPromise = runDiagnostics({ keepStatus: true });
}

/* ------------------------------------------------------------------ */
/*  Battle pause + resume gate                                         */
/* ------------------------------------------------------------------ */

function pauseBattleIfNeeded(): void {
  if (!gameRef) return;
  try {
    if (gameRef.scene.isActive('GameScene')) {
      gameRef.scene.pause('GameScene');
      pausedByDiag = true;
      try {
        audio.pauseBgm();
      } catch {
        /* ignore */
      }
    } else if (!(pausedByDiag && gameRef.scene.isPaused('GameScene'))) {
      pausedByDiag = false;
    }
  } catch {
    /* scene manager may not be ready */
  }
}

function hideResumeGate(): void {
  if (!gateEl) return;
  gateEl.style.display = 'none';
  document.body.classList.remove('kb-diag-gate-open');
  window.removeEventListener('keydown', onGateKeydown, true);
}

function resumeBattleFromGate(): void {
  hideResumeGate();
  pausedByDiag = false;
  if (!gameRef) return;
  try {
    audio.resumeBgm();
  } catch {
    /* ignore */
  }
  try {
    if (gameRef.scene.isPaused('GameScene')) gameRef.scene.resume('GameScene');
  } catch {
    /* ignore */
  }
  void requestWakeLock();
}

function openPauseFromGate(): void {
  hideResumeGate();
  pausedByDiag = false;
  if (!gameRef) return;
  const game = gameRef;
  let handedToHud = false;
  try {
    const gs = safeGetScene(game, 'GameScene') as unknown as GameSceneLike | null;
    const canPauseMenu = !!gs && !gs.run?.gameOver && !gs.run?.finished && game.scene.isActive('HUDScene');
    if (canPauseMenu) {
      // HUDScene listens on GameScene's event emitter (not game.events). Its
      // onAutoPause handler shows the standard pause overlay (auto=true keeps
      // GameScene paused) — exactly the same path as a blur auto-pause.
      const emitter = gs?.events ?? null;
      if (emitter && typeof emitter.emit === 'function') {
        emitter.emit(EVENTS.AUTO_PAUSE, { auto: true });
        handedToHud = true;
      }
    }
  } catch {
    handedToHud = false;
  }
  if (!handedToHud) {
    try {
      if (game.scene.isPaused('GameScene')) game.scene.resume('GameScene');
    } catch {
      /* ignore */
    }
  }
}

function onGateKeydown(event: KeyboardEvent): void {
  if (!gateEl || gateEl.style.display === 'none') return;
  if (event.key === 'Enter') {
    event.preventDefault();
    event.stopImmediatePropagation();
    resumeBattleFromGate();
    return;
  }
  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopImmediatePropagation();
    openPauseFromGate();
    return;
  }
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  const key = event.key.toLowerCase();
  if (['p', 'm', 'f9', '1', '2', '3', ' '].includes(key)) {
    event.stopImmediatePropagation();
  }
}

function showResumeGate(): void {
  ensureStyle();
  if (!gateEl) {
    const el = document.createElement('div');
    el.id = GATE_ID;
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', '诊断完成 · 战斗已暂停');
    el.innerHTML = `
      <div class="kb-diag-gate-card">
        <b>诊断中心已关闭 · 战斗已安全暂停</b>
        <p>查看报告期间战斗保持冻结，避免被弹幕击中。请选择下一步：</p>
        <div class="kb-diag-gate-actions">
          <button type="button" class="kb-diag-gbtn primary" data-gate-act="resume">继续战斗</button>
          <button type="button" class="kb-diag-gbtn" data-gate-act="pause">打开暂停菜单</button>
        </div>
      </div>`;
    installShield(el);
    el.querySelector('[data-gate-act="resume"]')?.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      resumeBattleFromGate();
    });
    el.querySelector('[data-gate-act="pause"]')?.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      openPauseFromGate();
    });
    document.body.appendChild(el);
    gateEl = el;
  }
  gateEl.style.display = 'flex';
  document.body.classList.add('kb-diag-gate-open');
  window.addEventListener('keydown', onGateKeydown, true);
}

/* ------------------------------------------------------------------ */
/*  Keyboard capture while panel is open                               */
/* ------------------------------------------------------------------ */

function onKeydownCapture(event: KeyboardEvent): void {
  if (!panelEl) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopImmediatePropagation();
    closeDiagnosticCenter();
    return;
  }
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  const key = event.key.toLowerCase();
  const gameKeys = ['p', 'm', 'f9', '1', '2', '3', ' ', 'w', 'a', 's', 'd', 'x', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'];
  if (gameKeys.includes(key) || event.code === 'F9' || event.code === 'Space') {
    // Swallow before Phaser's window-level keyboard handlers see it (scrolling keys still scroll the panel).
    event.stopImmediatePropagation();
  }
}

/* ------------------------------------------------------------------ */
/*  Resize handling                                                    */
/* ------------------------------------------------------------------ */

function onViewportResize(): void {
  if (!panelEl) return;
  if (resizeTimer !== null) window.clearTimeout(resizeTimer);
  resizeTimer = window.setTimeout(() => {
    resizeTimer = null;
    if (!panelEl) return;
    if (guidesOn) positionGuideLines();
    readyPromise = runDiagnostics({ keepStatus: true });
  }, 180);
}

/* ------------------------------------------------------------------ */
/*  Public lifecycle                                                   */
/* ------------------------------------------------------------------ */

/** Public: open (or re-sample) the diagnostic center. */
export function openDiagnosticCenter(game?: Game): void {
  if (game) gameRef = game;
  ensureStyle();
  ensureErrorBlackBox();
  installApi();
  if (panelEl && panelEl.isConnected) {
    readyPromise = runDiagnostics({ keepStatus: false });
    return;
  }
  pauseBattleIfNeeded();
  hideResumeGate();
  panelEl = buildPanel();
  document.body.appendChild(panelEl);
  document.body.classList.add('kb-diag-open');
  window.addEventListener('resize', onViewportResize, { passive: true });
  try {
    window.visualViewport?.addEventListener('resize', onViewportResize, { passive: true });
  } catch {
    /* older engines */
  }
  window.addEventListener('keydown', onKeydownCapture, true);
  updateGuideButton();
  setStatus('正在采样最新诊断数据…', false);
  readyPromise = runDiagnostics({ keepStatus: false });
}

/** Public: close the panel, remove guides/listeners/timers, and gate battle resume. */
export function closeDiagnosticCenter(): void {
  runToken += 1;
  samplerCancel?.();
  pendingColorCancel?.();
  if (resizeTimer !== null) {
    window.clearTimeout(resizeTimer);
    resizeTimer = null;
  }
  if (panelEl) {
    panelEl.remove();
    panelEl = null;
  }
  clearGuidesInternal();
  document.body.classList.remove('kb-diag-open');
  window.removeEventListener('resize', onViewportResize);
  try {
    window.visualViewport?.removeEventListener('resize', onViewportResize);
  } catch {
    /* ignore */
  }
  window.removeEventListener('keydown', onKeydownCapture, true);
  currentReport = null;
  readyPromise = null;

  if (pausedByDiag && gameRef) {
    let stillPaused = false;
    try {
      stillPaused = gameRef.scene.isPaused('GameScene');
    } catch {
      stillPaused = false;
    }
    if (stillPaused) showResumeGate();
    else pausedByDiag = false;
  }
}

/** Public: force a fresh sample while the panel is open. */
export function refreshDiagnosticCenter(): void {
  if (panelEl) readyPromise = runDiagnostics({ keepStatus: false });
}

/** Public: latest full report (deep copy). */
export function getDiagnosticReport(): DiagReport | null {
  return currentReport ? deepCopy(currentReport) : null;
}

/** Public: whether the diagnostic panel is currently open. */
export function isDiagnosticCenterOpen(): boolean {
  return !!(panelEl && panelEl.isConnected);
}

/** Public: install the `?vpdebug=1` / `?diag=1` capsule and remember the live game. */
export function initDiagnosticCenter(game: Game): void {
  gameRef = game;
  ensureErrorBlackBox();
  installApi();
  let debug = false;
  try {
    const params = new URLSearchParams(window.location.search);
    debug = params.get('vpdebug') === '1' || params.get('diag') === '1';
  } catch {
    debug = false;
  }
  if (debug) mountCapsule();
}

function installApi(): void {
  if (apiInstalled && window.__kbDiag) return;
  apiInstalled = true;
  const api = {
    open: (game?: Game) => openDiagnosticCenter(game),
    close: () => closeDiagnosticCenter(),
    refresh: () => refreshDiagnosticCenter(),
    isOpen: () => isDiagnosticCenterOpen(),
    snapshot: () => getDiagnosticReport(),
    whenReady: () => (readyPromise ?? Promise.resolve(currentReport)),
    markdown: () => (currentReport ? buildMarkdown(currentReport) : ''),
    json: () => (currentReport ? buildJson(currentReport) : '{}'),
    copyMarkdown: () => handleCopy('md'),
    copyJson: () => handleCopy('json'),
    toggleGuides: (on?: boolean) => toggleGuides(on),
    checkUpdate: () => triggerSwUpdate().then((msg) => {
      setStatus(msg, !/已是最新|已检查更新：发现新版本/.test(msg));
      return msg;
    }),
    getErrors: () => deepCopy(errorRing),
    isPauseGateVisible: () => !!gateEl && gateEl.style.display !== 'none',
    testAudio: () => testAudioUnlock(),
  };
  window.__kbDiag = api;
  // Backward-compatible alias for the old viewport forensics API.
  window.__kbVpDiag = {
    open: (game?: Game) => openDiagnosticCenter(game),
    close: () => closeDiagnosticCenter(),
    refresh: () => refreshDiagnosticCenter(),
    snapshot: () => (currentReport ? deepCopy(currentReport.viewport) : null),
    isOpen: () => isDiagnosticCenterOpen(),
    toggleGuides: (on?: boolean) => toggleGuides(on),
  };
}

declare global {
  interface Window {
    __kbDiag?: {
      open: (game?: Game) => void;
      close: () => void;
      refresh: () => void;
      isOpen: () => boolean;
      snapshot: () => DiagReport | null;
      whenReady: () => Promise<DiagReport | null>;
      markdown: () => string;
      json: () => string;
      copyMarkdown: () => Promise<string>;
      copyJson: () => Promise<string>;
      toggleGuides: (on?: boolean) => void;
      checkUpdate: () => Promise<string>;
      getErrors: () => ErrorEntry[];
      isPauseGateVisible: () => boolean;
      testAudio: () => void;
    };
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

// Install the lightweight global error black box as early as this module is imported.
ensureErrorBlackBox();
