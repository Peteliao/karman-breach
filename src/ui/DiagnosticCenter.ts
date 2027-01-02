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
import { t } from '../i18n';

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
  parseIssues: string[];
  valueIssues: string[];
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
    label: t('diag.webgl.label'),
    status: d.webgl.contextLost ? 'FAIL' : 'PASS',
    actual: t('diag.webgl.actual', { lost: String(d.webgl.contextLost), renderer: d.webgl.rendererType, noGl: d.webgl.glAvailable ? '' : t('diag.webgl.noGl'), gpu: d.webgl.gpuRenderer, vendor: d.webgl.gpuVendor }),
    cause: d.webgl.contextLost ? t('diag.webgl.cause') : undefined,
    fix: d.webgl.contextLost ? t('diag.webgl.fix') : undefined,
  });

  // 2. FPS
  const fpsBad = !d.fps.ok || d.fps.avgFps < 45;
  checks.push({
    id: 'fps_avg',
    label: t('diag.fps.label'),
    status: !d.fps.ok ? 'WARN' : fpsBad ? 'WARN' : 'PASS',
    actual: d.fps.ok
      ? t('diag.fps.actualOk', { avg: d.fps.avgFps, min: d.fps.minFps, p95: d.fps.p95FrameMs, jank: d.fps.jankFrames, samples: d.fps.samples, source: d.fps.source })
      : t('diag.fps.actualNoSample', { source: d.fps.source }),
    cause: fpsBad ? t('diag.fps.cause') : undefined,
    fix: fpsBad
      ? t('diag.fps.fix', { tier: d.quality.tier, label: d.quality.label, next: d.quality.nextTier })
      : undefined,
  });

  // 3. Ghost collision bodies
  const ghosts = d.ghostBodies;
  const ghostSamples = ghosts.samples
    .map((s) => `${s.group}@(${s.x},${s.y}) active=${s.active} visible=${s.visible} tex=${s.frame}`)
    .join('；');
  checks.push({
    id: 'ghost_bodies',
    label: t('diag.ghost.label'),
    status: ghosts.total > 0 ? 'FAIL' : 'PASS',
    actual: ghosts.total > 0
      ? t('diag.ghost.actualBad', { total: ghosts.total, samples: ghostSamples, more: ghosts.total > ghosts.samples.length ? t('diag.common.etc') : '' })
      : t('diag.ghost.actualOk'),
    cause: ghosts.total > 0 ? t('diag.ghost.cause') : undefined,
    fix: ghosts.total > 0 ? t('diag.ghost.fix') : undefined,
  });

  // 4. Scene children
  const perSceneText = Object.entries(d.sceneChildren.perScene).map(([k, v]) => `${k}:${v}`).join(' / ') || t('diag.common.none');
  checks.push({
    id: 'scene_children',
    label: t('diag.scene.label'),
    status: d.sceneChildren.total > 650 ? 'WARN' : 'PASS',
    actual: t('diag.scene.actual', { total: d.sceneChildren.total, scenes: perSceneText }),
    cause: d.sceneChildren.total > 650 ? t('diag.scene.cause') : undefined,
    fix: d.sceneChildren.total > 650 ? t('diag.scene.fix') : undefined,
  });

  // 5. FX pools
  const pools = d.pools;
  const poolNearCap = pools.scorches >= FX_MAX_SCORCHES - 2
    || pools.popupPool >= FX_MAX_IMAGES - 4
    || pools.fxImages >= FX_MAX_IMAGES - 4;
  checks.push({
    id: 'fx_pools',
    label: t('diag.pools.label'),
    status: poolNearCap ? 'WARN' : 'PASS',
    actual: t('diag.pools.actual', { fx: pools.fxImages, fxMax: FX_MAX_IMAGES, scorches: pools.scorches, scorchMax: FX_MAX_SCORCHES, popup: pools.popupPool }),
    cause: poolNearCap ? t('diag.pools.cause') : undefined,
    fix: poolNearCap ? t('diag.pools.fix') : undefined,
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
      label: t('diag.gameplay.invLabel'),
      status: 'PASS',
      actual: t('diag.gameplay.skippedInactive'),
    });
    checks.push({
      id: 'hit_radius',
      label: t('diag.gameplay.hitLabel'),
      status: 'PASS',
      actual: t('diag.gameplay.skippedPlayer'),
    });
    checks.push({
      id: 'enemy_bullet_radius',
      label: t('diag.gameplay.bulletLabel'),
      status: 'PASS',
      actual: t('diag.gameplay.skippedRadius'),
    });
    checks.push({
      id: 'bullet_cap',
      label: t('diag.gameplay.capLabel'),
      status: 'PASS',
      actual: t('diag.gameplay.skippedCap', { diff: d.enemyBullets.difficulty }),
    });
    checks.push({
      id: 'combat_flags',
      label: t('diag.gameplay.flagsLabel'),
      status: 'PASS',
      actual: t('diag.gameplay.skippedFlags', { ap: d.flags.autopilot ? 'on' : 'off', tp: String(d.flags.telemetryPaused), lock: d.flags.lockOn ? 'on' : 'off', battle: d.paused ? t('diag.common.paused') : t('diag.common.notRunning') }),
    });
    return checks;
  }

  // 1. Invincibility leak
  const invBad = d.player.found && d.player.invincibleRemainMs > 8000;
  checks.push({
    id: 'invincible_leak',
    label: t('diag.gameplay.invLabel'),
    status: invBad ? 'FAIL' : 'PASS',
    actual: d.player.found
      ? t('diag.gameplay.invActual', { remain: d.player.invincibleRemainMs, now: d.sceneTime, until: d.player.invincibleUntil })
      : t('diag.gameplay.playerNotFound'),
    cause: invBad ? t('diag.gameplay.invCause') : undefined,
    fix: invBad ? t('diag.gameplay.invFix') : undefined,
  });

  // 2. Player hit radius
  const rBad = d.player.found && (d.player.worldRadius < 3.5 || d.player.centerOffset > 4);
  checks.push({
    id: 'hit_radius',
    label: t('diag.gameplay.hitLabel'),
    status: rBad ? 'FAIL' : 'PASS',
    actual: d.player.found
      ? t('diag.gameplay.hitActual', { world: d.player.worldRadius, body: d.player.bodyRadius, scale: d.player.scaleX, offset: d.player.centerOffset, enable: String(d.player.bodyEnable) })
      : t('diag.gameplay.playerNotFound'),
    cause: rBad ? t('diag.gameplay.hitCause') : undefined,
    fix: rBad ? t('diag.gameplay.hitFix') : undefined,
  });

  // 3. Enemy bullet radius
  const eb = d.enemyBullets;
  const ebBad = eb.outOfRange > 0;
  checks.push({
    id: 'enemy_bullet_radius',
    label: t('diag.gameplay.bulletLabel'),
    status: ebBad ? 'WARN' : 'PASS',
    actual: eb.active > 0
      ? t('diag.gameplay.bulletActual', { active: eb.active, total: eb.total, min: eb.minRadius, max: eb.maxRadius, out: eb.outOfRange, samples: eb.samples.length ? t('diag.gameplay.sampleList', { list: eb.samples.map((s) => `${s.frame}:${s.radius}px`).join(t('diag.common.comma')) }) : '' })
      : t('diag.gameplay.bulletActualNone', { total: eb.total }),
    cause: ebBad ? t('diag.gameplay.bulletCause') : undefined,
    fix: ebBad ? t('diag.gameplay.bulletFix') : undefined,
  });

  // 4. Bullet cap
  const capBad = eb.active > eb.cap && eb.cap > 0;
  checks.push({
    id: 'bullet_cap',
    label: t('diag.gameplay.capLabel'),
    status: capBad ? 'WARN' : 'PASS',
    actual: t('diag.gameplay.capActual', { active: eb.active, cap: eb.cap, diff: eb.difficulty, boss: eb.bossActive ? t('diag.gameplay.capBossSuffix') : '' }),
    cause: capBad ? t('diag.gameplay.capCause') : undefined,
    fix: capBad ? t('diag.gameplay.capFix') : undefined,
  });

  // 5. Combat flags
  checks.push({
    id: 'combat_flags',
    label: t('diag.gameplay.flagsLabel'),
    status: 'PASS',
    actual: t('diag.gameplay.flagsActual', { ap: d.flags.autopilot ? 'on' : 'off', manual: d.flags.autopilotManual ? t('diag.gameplay.manualSuffix') : '', tp: String(d.flags.telemetryPaused), lock: d.flags.lockOn ? 'on' : 'off', triggers: d.flags.lockOnTriggers, paused: String(d.paused), modal: String(d.flags.modalOpen), over: String(d.flags.gameOver), fin: String(d.flags.finished) }),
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

function scanNumbers(value: unknown, path: string, push: (msg: string) => void, depth = 0): void {
  if (depth > 8) return;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      push(`${path}=${String(value)}`);
      return;
    }
    const leaf = path.slice(path.lastIndexOf('.') + 1).replace(/\[\d+\]$/, '');
    if (value < 0 && NON_NEGATIVE_KEYS.has(leaf)) push(t('diag.storage.issue.negative', { path, v: value }));
    if (leaf === 'savedAt' && value <= 0) push(t('diag.storage.issue.invalidTs', { path, v: value }));
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, i) => scanNumbers(item, `${path}[${i}]`, push, depth + 1));
    return;
  }
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      scanNumbers(v, path ? `${path}.${k}` : k, push, depth + 1);
    }
  }
}

function scanLocalStorage(): StorageReport {
  const keys: StorageKeyReport[] = [];
  const issues: string[] = [];
  const parseIssues: string[] = [];
  const valueIssues: string[] = [];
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
      const pushParse = (msg: string): void => {
        keyIssues.push(msg);
        parseIssues.push(`${key}: ${msg}`);
      };
      const pushValue = (msg: string): void => {
        keyIssues.push(msg);
        valueIssues.push(`${key}: ${msg}`);
      };
      let parsed: unknown = undefined;
      let parsedOk = true;

      if (/(^|[^A-Za-z0-9_])(-?Infinity|NaN)([^A-Za-z0-9_]|$)/.test(trimmed)) {
        pushValue(t('diag.storage.issue.nanInf'));
      }

      if (kind === 'json') {
        try {
          parsed = JSON.parse(trimmed);
        } catch (err) {
          parsedOk = false;
          pushParse(t('diag.storage.issue.jsonFail', { err: errorMessage(err).slice(0, 80) }));
        }
        if (parsedOk) scanNumbers(parsed, key, pushValue);
      }

      // Known-key validation
      try {
        const obj = parsed as Record<string, unknown> | null;
        switch (key) {
          case 'karman-ai-director-v1': {
            known.hasDirector = true;
            if (!obj || typeof obj !== 'object') {
              pushParse(t('diag.storage.issue.notObject'));
            } else {
              const gen = Number(obj.generation);
              known.directorGeneration = Number.isFinite(gen) ? gen : 0;
              if (!Number.isFinite(gen) || gen < 1) pushParse(t('diag.storage.issue.genAbnormal', { v: String(obj.generation) }));
              if (obj.difficulty !== 'easy' && obj.difficulty !== 'normal' && obj.difficulty !== 'hard') {
                pushParse(t('diag.storage.issue.diffIllegal', { v: String(obj.difficulty) }));
              }
              if (!obj.difficultyProfiles || typeof obj.difficultyProfiles !== 'object') {
                pushParse(t('diag.storage.issue.missingDiffProfiles'));
              }
            }
            break;
          }
          case 'karman-checkpoint-v1': {
            known.hasCheckpoint = true;
            if (!obj || typeof obj !== 'object') {
              pushParse(t('diag.storage.issue.notObject'));
            } else {
              if (obj.version !== 1) pushParse(t('diag.storage.issue.verNot1', { v: String(obj.version) }));
              if (typeof obj.stageId !== 'string' || !obj.stageId) pushParse(t('diag.storage.issue.missingStageId'));
              if (obj.mode !== 'campaign' && obj.mode !== 'endless' && obj.mode !== 'bossRush') {
                pushParse(t('diag.storage.issue.modeIllegal', { v: String(obj.mode) }));
              }
              const savedAt = Number(obj.savedAt);
              if (!Number.isFinite(savedAt) || savedAt <= 0) pushParse(t('diag.storage.issue.savedAtInvalid', { v: String(obj.savedAt) }));
              known.checkpointSummary = `stage=${String(obj.stageId ?? '?')} · mode=${String(obj.mode ?? '?')} · act=${String(obj.actNumber ?? '?')} · savedAt=${Number.isFinite(savedAt) ? new Date(savedAt).toISOString() : 'invalid'}`;
            }
            break;
          }
          case 'karman-breach-save-v1': {
            known.hasSave = true;
            if (!obj || typeof obj !== 'object') {
              pushParse(t('diag.storage.issue.notObject'));
            } else {
              const hs = obj.highScores as Record<string, unknown> | undefined;
              if (!hs || typeof hs !== 'object') {
                pushParse(t('diag.storage.issue.missingHighScores'));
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
            if (!trimmed || trimmed.length > 16) pushParse(t('diag.storage.issue.langBad'));
            break;
          }
          case 'kb_quality': {
            known.quality = trimmed;
            if (trimmed !== 'flagship' && trimmed !== 'balanced' && trimmed !== 'saver') {
              pushParse(t('diag.storage.issue.qualityUnknown', { v: trimmed }));
            }
            break;
          }
          case 'kb_muted': {
            if (trimmed !== '0' && trimmed !== '1') pushParse(t('diag.storage.issue.mutedIllegal', { v: trimmed }));
            break;
          }
          case 'karman-duration-preset-v1': {
            if (trimmed !== 'min15' && trimmed !== 'min20' && trimmed !== 'min25' && trimmed !== 'infinite') {
              pushParse(t('diag.storage.issue.durationUnknown', { v: trimmed }));
            }
            break;
          }
          default:
            break;
        }
      } catch {
        pushParse(t('diag.storage.issue.knownCheckError'));
      }

      keys.push({ key, bytes, kind, parsed: parsedOk, issues: keyIssues });
      for (const issue of keyIssues) issues.push(`${key}: ${issue}`);
    }
  } catch {
    available = false;
    issues.push(t('diag.storage.issue.localStorageUnavailable'));
  }

  return {
    available,
    keys,
    totalGameBytes,
    totalLocalStorageBytes,
    issues,
    parseIssues,
    valueIssues,
    known,
  };
}

function buildDirectorChecks(d: DirectorData, storage: StorageReport): DiagCheck[] {
  const checks: DiagCheck[] = [];

  // 1. Storage parse
  const parseIssues = storage.parseIssues;
  const valueIssues = storage.valueIssues;
  const sep = t('diag.common.semicolon');
  checks.push({
    id: 'storage_parse',
    label: t('diag.storage.parseLabel'),
    status: !storage.available ? 'FAIL' : parseIssues.length > 0 ? 'FAIL' : 'PASS',
    actual: storage.available
      ? (parseIssues.length > 0
        ? t('diag.storage.parseBad', { n: parseIssues.length, list: parseIssues.slice(0, 4).join(sep) })
        : t('diag.storage.parseOk', { n: storage.keys.length, size: fmtBytes(storage.totalGameBytes) }))
      : t('diag.storage.unavailable'),
    cause: parseIssues.length > 0 ? t('diag.storage.parseCause') : undefined,
    fix: parseIssues.length > 0 ? t('diag.storage.parseFix') : undefined,
  });

  // 2. Storage values
  checks.push({
    id: 'storage_values',
    label: t('diag.storage.valuesLabel'),
    status: valueIssues.length > 0 ? 'FAIL' : 'PASS',
    actual: valueIssues.length > 0
      ? t('diag.storage.valuesBad', { n: valueIssues.length, list: valueIssues.slice(0, 4).join(sep) })
      : t('diag.storage.valuesOk', {
        c: storage.known.highScores.campaign,
        b: storage.known.highScores.bossRush,
        e: storage.known.highScores.endless,
        lang: storage.known.lang || '-',
        quality: storage.known.quality || '-',
      }),
    cause: valueIssues.length > 0 ? t('diag.storage.valuesCause') : undefined,
    fix: valueIssues.length > 0 ? t('diag.storage.valuesFix') : undefined,
  });

  // 3. Director HP multipliers
  const ehp = d.enemyHpMult;
  const bhp = d.bossHpMult;
  const ehpBad = !Number.isFinite(ehp) || ehp <= 0 || ehp < d.hpClamp[0] * 0.5 || ehp > d.hpClamp[1] * 2;
  const bhpBad = !Number.isFinite(bhp) || bhp <= 0 || bhp < d.bossHpClamp[0] * 0.5 || bhp > d.bossHpClamp[1] * 2;
  checks.push({
    id: 'director_hp',
    label: t('diag.director.hpLabel'),
    status: ehpBad || bhpBad ? 'FAIL' : 'PASS',
    actual: t('diag.director.hpActual', {
      e: fmtNum(ehp), emin: fmtNum(d.hpClamp[0]), emax: fmtNum(d.hpClamp[1]),
      b: fmtNum(bhp), bmin: fmtNum(d.bossHpClamp[0]), bmax: fmtNum(d.bossHpClamp[1]),
      evo: d.evoLabel, evom: fmtNum(d.evoHpMult),
    }),
    cause: ehpBad || bhpBad ? t('diag.director.hpCause') : undefined,
    fix: ehpBad || bhpBad ? t('diag.director.hpFix') : undefined,
  });

  // 4. Boss expected duration
  const bossBad = d.bossExists && (!Number.isFinite(d.expectedBossMs) || d.expectedBossMs <= 0);
  checks.push({
    id: 'director_boss',
    label: t('diag.director.bossLabel'),
    status: bossBad ? 'FAIL' : 'PASS',
    actual: t('diag.director.bossActual', { ms: d.expectedBossMs, exists: String(d.bossExists), active: String(d.bossActive) }),
    cause: bossBad ? t('diag.director.bossCause') : undefined,
    fix: bossBad ? t('diag.director.bossFix') : undefined,
  });

  // 5. Director summary
  const logsText = d.logs.length > 0 ? d.logs.map((l) => oneLine(l)).join(' / ') : t('diag.common.none');
  checks.push({
    id: 'director_summary',
    label: t('diag.director.summaryLabel'),
    status: 'PASS',
    actual: t('diag.director.summaryActual', {
      gen: d.generation, evo: d.evoLabel, rank: d.scoreRank, req: d.reqPoints,
      batt: r2(d.batteryMs / 1000), battMax: r2(d.maxBatteryMs / 1000),
      skill: fmtNum(d.liveSkill), phase: d.phase, diff: d.difficulty, act: d.actNumber,
      ot: d.overtimeLevel > 0 ? `+OT${d.overtimeLevel}` : '', logs: logsText,
    }),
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
    label: t('diag.network.label'),
    status: offlineNoCache ? 'WARN' : 'PASS',
    actual: d.onLine
      ? t('diag.network.actualOnline', { sw: String(d.swControlled), total: d.cacheTotal })
      : (offlineNoCache
        ? t('diag.network.actualOfflineNoCache')
        : t('diag.network.actualOfflineCached', { sw: String(d.swControlled), total: d.cacheTotal })),
    cause: offlineNoCache ? t('diag.network.cause') : undefined,
    fix: offlineNoCache ? t('diag.network.fix') : undefined,
  });

  // 2. SW state
  let swStatus: DiagStatus = 'PASS';
  let swActual = '';
  let swCause: string | undefined;
  let swFix: string | undefined;
  if (!d.swSupported) {
    swStatus = 'WARN';
    swActual = t('diag.sw.actualUnsupported');
    swCause = t('diag.sw.causeUnsupported');
    swFix = t('diag.sw.fixUnsupported');
  } else if (!d.swRegistered) {
    swStatus = 'WARN';
    swActual = t('diag.sw.actualUnregistered', { sw: String(d.swControlled) });
    swCause = t('diag.sw.causeUnregistered');
    swFix = t('diag.sw.fixUnregistered');
  } else if (d.swWaiting) {
    swStatus = 'WARN';
    swActual = t('diag.sw.actualWaiting', { waiting: d.swWaitingState, active: d.swActiveState, sw: String(d.swControlled) });
    swCause = t('diag.sw.causeWaiting');
    swFix = t('diag.sw.fixWaiting');
  } else {
    swActual = `controlled=${d.swControlled} · active=${d.swActiveState} · waiting=none · installing=${d.swInstalling ? d.swInstallingState : 'none'}`;
  }
  checks.push({
    id: 'sw_state',
    label: t('diag.sw.label'),
    status: swStatus,
    actual: swActual,
    cause: swCause,
    fix: swFix,
  });

  // 3. Cache Storage
  const cacheBad = !d.cacheApi || d.cacheTotal === 0 || !!d.cacheError;
  const cacheNames = d.cacheNames.length > 0
    ? d.cacheNames.map((name) => `${name}(${d.cacheEntries[name] ?? 0})`).join('，')
    : t('diag.common.none');
  checks.push({
    id: 'cache_storage',
    label: t('diag.cache.label'),
    status: cacheBad ? 'WARN' : 'PASS',
    actual: !d.cacheApi
      ? t('diag.cache.actualNoApi')
      : t('diag.cache.actual', { buckets: d.cacheNames.length, total: d.cacheTotal, names: cacheNames, err: d.cacheError ? t('diag.cache.errSuffix', { err: d.cacheError }) : '' }),
    cause: cacheBad ? t('diag.cache.cause') : undefined,
    fix: cacheBad ? t('diag.cache.fix') : undefined,
  });

  // 4. Storage estimate
  const usagePct = d.quota > 0 ? r2((d.usage / d.quota) * 100) : 0;
  checks.push({
    id: 'storage_estimate',
    label: t('diag.estimate.label'),
    status: d.estimateSupported && usagePct > 90 ? 'WARN' : 'PASS',
    actual: d.estimateSupported
      ? `${fmtBytes(d.usage)} / ${fmtBytes(d.quota)}（${usagePct}%）`
      : t('diag.estimate.actualUnsupported'),
    cause: d.estimateSupported && usagePct > 90 ? t('diag.estimate.cause') : undefined,
    fix: d.estimateSupported && usagePct > 90 ? t('diag.estimate.fix') : undefined,
  });

  // 5. Version / display mode
  checks.push({
    id: 'version_display',
    label: t('diag.version.label'),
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
    wlActual = t('diag.wake.actualUnsupported');
    wlCause = t('diag.wake.causeUnsupported');
    wlFix = t('diag.wake.fixUnsupported');
  } else if (d.wakeLock.blocked) {
    wlStatus = 'WARN';
    wlActual = t('diag.wake.actualBlocked');
    wlCause = t('diag.wake.causeBlocked');
    wlFix = t('diag.wake.fixBlocked');
  } else {
    wlActual = t('diag.wake.actualState', { state: d.wakeLock.active ? t('diag.wake.active') : t('diag.wake.inactive') });
  }
  checks.push({ id: 'wake_lock', label: t('diag.wake.label'), status: wlStatus, actual: wlActual, cause: wlCause, fix: wlFix });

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
    audioCause = t('diag.audio.causeClosed');
    audioFix = t('diag.audio.fixClosed');
  } else if (!a.unlocked || a.state === 'suspended' || a.state === 'interrupted') {
    audioStatus = 'WARN';
    audioActual = `AudioContext=${a.unlocked ? a.state : 'uninitialized'} · ${rateText} · muted=${a.muted} · unlocked=${a.unlocked}`;
    audioCause = !a.unlocked
      ? t('diag.audio.causeUninitialized')
      : t('diag.audio.causeSuspended');
    audioFix = t('diag.audio.fixSuspended');
  } else {
    audioActual = `AudioContext=${a.state} · ${rateText} · muted=${a.muted} · unlocked=${a.unlocked}`;
  }
  checks.push({ id: 'audio_state', label: t('diag.audio.label'), status: audioStatus, actual: audioActual, cause: audioCause, fix: audioFix });

  // 3. Canvas filter
  checks.push({
    id: 'canvas_filter',
    label: t('diag.filter.label'),
    status: d.canvasFilter ? 'PASS' : 'WARN',
    actual: `supportsCanvasFilter()=${d.canvasFilter}`,
    cause: d.canvasFilter ? undefined : t('diag.filter.cause'),
    fix: d.canvasFilter ? undefined : t('diag.filter.fix'),
  });

  // 4. Clipboard API
  checks.push({
    id: 'clipboard_api',
    label: t('diag.clipboard.label'),
    status: d.clipboard ? 'PASS' : 'WARN',
    actual: d.clipboard ? t('diag.clipboard.actualOk') : t('diag.clipboard.actualBad'),
    cause: d.clipboard ? undefined : t('diag.clipboard.cause'),
    fix: d.clipboard ? undefined : t('diag.clipboard.fix'),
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
    label: t('diag.errorLog.label'),
    status: errStatus,
    actual: total === 0
      ? t('diag.errorLog.actualNone')
      : t('diag.errorLog.actual', { total, e: d.errorCounts.error, r: d.errorCounts.rejection, l: d.errorCounts.glLost, lr: d.errorCounts.glRestored, time: latest.time, type: latest.type, msg: latest.message }),
    cause: total > 0 ? t('diag.errorLog.cause') : undefined,
    fix: total > 0 ? t('diag.errorLog.fix') : undefined,
  });

  // 7. Device summary
  checks.push({
    id: 'device_info',
    label: t('diag.deviceInfo.label'),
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
  if (fail >= 2 || score < 50) return t('diag.grade.critical');
  if (fail > 0) return t('diag.grade.fault');
  if (warn > 0) return score >= 90 ? t('diag.grade.good') : t('diag.grade.attention');
  return t('diag.grade.healthy');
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
    makeModule('viewport', 1, t('diag.module.viewport'), viewportChecks, snapshot as unknown as Record<string, unknown>),
    makeModule('perf', 2, t('diag.module.perf'), perfChecks, perfData as unknown as Record<string, unknown>),
    makeModule('gameplay', 3, t('diag.module.gameplay'), gameplayChecks, gameplayData as unknown as Record<string, unknown>),
    makeModule('director', 4, t('diag.module.director'), directorChecks, { director: directorData, storage: storageData } as unknown as Record<string, unknown>),
    makeModule('offline', 5, t('diag.module.offline'), offlineChecks, offline as unknown as Record<string, unknown>),
    makeModule('device', 6, t('diag.module.device'), deviceChecks, { ...deviceData, errors } as unknown as Record<string, unknown>),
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
    label: t('diag.vp.clipLabel'),
    status: clipped ? 'FAIL' : 'PASS',
    actual: clipped
      ? t('diag.vp.clipActualBad', { root: r2(minRootBottom), cut, body: bodyBottom, html: htmlBottom, canvas: canvasBottom, clipped: String(s.isClippedByBody) })
      : t('diag.vp.clipActualOk', { body: bodyBottom, html: htmlBottom, canvas: canvasBottom, clipped: String(s.isClippedByBody) }),
    cause: clipped ? t('diag.vp.clipCause') : undefined,
    fix: clipped ? t('diag.vp.clipFix') : undefined,
  });

  // 2. Canvas fills physical screen
  const gap = r2(screenH - canvasBottom);
  const fillBad = fullBleed && canvasBottom < screenH - 2;
  checks.push({
    id: 'fill_screen',
    label: t('diag.vp.fillLabel'),
    status: fillBad ? 'FAIL' : 'PASS',
    actual: fillBad
      ? t('diag.vp.fillActualBad', { canvas: canvasBottom, screen: screenH, gap })
      : t('diag.vp.fillActualOk', { canvas: canvasBottom, screen: screenH, note: fullBleed ? '' : t('diag.vp.fillDesktopNote') }),
    cause: fillBad ? t('diag.vp.fillCause') : undefined,
    fix: fillBad ? t('diag.vp.fillFix') : undefined,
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
    label: t('diag.vp.varLabel'),
    status: varBad ? 'WARN' : 'PASS',
    actual: t('diag.vp.varActual', { gameH, lvh, dlvh: diffLvh, screen: screenH, dscreen: diffScreen }),
    cause: varBad ? t('diag.vp.varCause') : undefined,
    fix: varBad ? t('diag.vp.varFix') : undefined,
  });

  // 4. Background coverage
  const bg = s.phaser.background;
  const bgDelta = n(s.deltas.bgBottom_minus_canvasBottom);
  const bgNone = bg.bgSource === 'none';
  const bgBad = !bgNone && bgDelta < -2;
  checks.push({
    id: 'bg_cover',
    label: t('diag.vp.bgLabel'),
    status: bgNone ? 'WARN' : bgBad ? 'FAIL' : 'PASS',
    actual: bgNone
      ? t('diag.vp.bgActualNone', { canvas: canvasBottom })
      : t('diag.vp.bgActual', { src: bg.bgSource, bottom: bg.bgBottomCss, canvas: canvasBottom, delta: bgDelta }),
    cause: bgNone
      ? t('diag.vp.bgCauseNone')
      : (bgBad ? t('diag.vp.bgCauseBad') : undefined),
    fix: bgNone
      ? t('diag.vp.bgFixNone')
      : (bgBad ? t('diag.vp.bgFixBad') : undefined),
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
  let colorActual = t('diag.vp.colorActual', { color, x: colorDetail.x, y: colorDetail.y, method: colorDetail.method, rgba: colorDetail.rgba });
  let colorCause: string | undefined;
  let colorFix: string | undefined;
  if (color === 'unreadable') {
    colorStatus = 'WARN';
    colorActual = t('diag.vp.colorUnreadable', { method: colorDetail.method });
    colorCause = t('diag.vp.colorCauseUnreadable');
    colorFix = t('diag.vp.colorFixUnreadable');
  } else if (pureBlack && (battle || earth)) {
    colorStatus = 'WARN';
    colorActual = t('diag.vp.colorBlackRegion', { color, x: colorDetail.x, y: colorDetail.y, region: battle ? t('diag.vp.regionBattle') : t('diag.vp.regionEarth') });
    colorCause = t('diag.vp.colorCauseBlack');
    colorFix = t('diag.vp.colorFixBlack');
  } else if (pureBlack) {
    colorActual = t('diag.vp.colorBlackNonBattle', { color, x: colorDetail.x, y: colorDetail.y });
  }
  checks.push({
    id: 'bottom_color',
    label: t('diag.vp.colorLabel'),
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
    label: t('diag.vp.padLabel'),
    status: padBad ? 'WARN' : 'PASS',
    actual: `html padding-top/bottom=${htmlPadTop}/${htmlPadBottom}px · body padding-top/bottom=${bodyPadTop}/${bodyPadBottom}px`,
    cause: padBad ? t('diag.vp.padCause') : undefined,
    fix: padBad ? t('diag.vp.padFix') : undefined,
  });

  // 7. Safe area info
  checks.push({
    id: 'safe_area',
    label: t('diag.vp.safeLabel'),
    status: 'PASS',
    actual: t('diag.vp.safeActual', { top: n(units.safeTop), bottom: n(units.safeBottom), gap: r2(canvasBottom - n(units.safeBottom)), sh: s.stageFrame.styleHeight, ih: s.stageFrame.inlineHeight }),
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
  const battleText = report.meta.inBattle
    ? (report.meta.pausedByDiag ? t('diag.md.battlePausedDiag') : gp.paused ? t('diag.md.battlePaused') : t('diag.md.battleOngoing'))
    : t('diag.md.battleNo');

  lines.push(t('diag.md.title'));
  lines.push(t('diag.md.head', {
    ver: report.meta.appVersion,
    time: report.meta.generatedAt,
    w: vp.window.innerWidth,
    h: vp.window.innerHeight,
    dpr: vp.devicePixelRatio,
    ios: String(dev.isIOS),
    battle: battleText,
  }));
  lines.push('');
  lines.push(t('diag.md.overview', { score: s.score, pass: s.pass, warn: s.warn, fail: s.fail, grade: s.grade }));

  const issues = collectIssueList(report);
  if (issues.length > 0) {
    lines.push('');
    lines.push(t('diag.md.issues', { n: issues.length }));
    for (const it of issues.slice(0, 8)) {
      lines.push(t('diag.md.issueLine', { status: it.status, module: it.moduleTitle, label: it.label, actual: oneLine(it.actual) }));
      if (it.fix) lines.push(t('diag.md.advice', { fix: oneLine(it.fix) }));
    }
    if (issues.length > 8) lines.push(t('diag.md.moreIssues', { n: issues.length - 8 }));
  }

  lines.push('');
  lines.push(t('diag.md.metrics'));
  const vd = vp.deltas;
  lines.push(t('diag.md.vpLine', {
    innerW: vp.window.innerWidth,
    innerH: vp.window.innerHeight,
    cw: vp.dom.canvas.rect.width,
    ch: vp.dom.canvas.rect.height,
    cbottom: vp.dom.canvas.rect.bottom,
    body: vp.dom.body.rect.bottom,
    html: vp.dom.html.rect.bottom,
    screenH: vp.screen.height,
    gameH: vp.meta.cssUnitsPx['--kb-game-h'],
    lvh: vp.meta.cssUnitsPx['100lvh'],
    safeT: vp.meta.cssUnitsPx.safeTop,
    safeB: vp.meta.cssUnitsPx.safeBottom,
    bgDelta: vd.bgBottom_minus_canvasBottom,
    bottom: vd.colorAtSampledBottom,
  }));
  lines.push(t('diag.md.perfLine', {
    avg: perf.fps.avgFps,
    min: perf.fps.minFps,
    p95: perf.fps.p95FrameMs,
    jank: perf.fps.jankFrames,
    children: perf.sceneChildren.total,
    lights: perf.lights.active,
    lightsPool: perf.lights.pool,
    tier: perf.quality.tier,
    lost: String(perf.webgl.contextLost),
    gpu: perf.webgl.gpuRenderer,
    ghosts: perf.ghostBodies.total,
  }));
  lines.push(t('diag.md.gameLine', {
    inv: gp.player.invincibleRemainMs,
    world: gp.player.worldRadius,
    offset: gp.player.centerOffset,
    ebActive: gp.enemyBullets.active,
    ebCap: gp.enemyBullets.cap,
    ebMin: gp.enemyBullets.minRadius,
    ebMax: gp.enemyBullets.maxRadius,
    ebOut: gp.enemyBullets.outOfRange,
    ap: gp.flags.autopilot ? 'on' : 'off',
    tp: String(gp.flags.telemetryPaused),
    lock: gp.flags.lockOn ? 'on' : 'off',
  }));
  lines.push(t('diag.md.dirLine', {
    gen: dir.generation,
    evo: dir.evoLabel,
    rank: dir.scoreRank,
    req: dir.reqPoints,
    batt: r2(dir.batteryMs / 1000),
    battMax: r2(dir.maxBatteryMs / 1000),
    skill: fmtNum(dir.liveSkill),
    ehp: fmtNum(dir.enemyHpMult),
    bhp: fmtNum(dir.bossHpMult),
    bossMs: dir.expectedBossMs,
    logs: dir.logs.length ? dir.logs.map((l) => oneLine(l)).join(' | ').slice(0, 160) : t('diag.common.none'),
  }));
  lines.push(t('diag.md.offLine', {
    online: String(off.onLine),
    sw: off.swRegistered
      ? `active=${off.swActiveState} waiting=${off.swWaiting} controlled=${off.swControlled}`
      : (off.swSupported ? t('diag.md.swUnregistered') : t('diag.md.swUnsupported')),
    buckets: off.cacheNames.length,
    total: off.cacheTotal,
    storage: off.estimateSupported ? `${fmtBytes(off.usage)}/${fmtBytes(off.quota)}` : 'n/a',
    lsKeys: report.storage.keys.length,
    lsSize: fmtBytes(report.storage.totalGameBytes),
  }));
  lines.push(t('diag.md.devLine', {
    wake: dev.wakeLock.supported
      ? (dev.wakeLock.blocked ? 'blocked' : dev.wakeLock.active ? 'active' : 'inactive')
      : 'unsupported',
    audio: dev.audio.state,
    hz: dev.audio.sampleRate ? ` ${dev.audio.sampleRate}Hz` : '',
    muted: String(dev.audio.muted),
    filter: String(dev.canvasFilter),
    clipboard: String(dev.clipboard),
    reduced: String(dev.reducedMotion),
  }));

  lines.push('');
  lines.push(t('diag.md.modules'));
  for (const m of report.modules) {
    lines.push(t('diag.md.moduleLine', {
      i: m.index, title: m.title, status: m.status, pass: m.pass, warn: m.warn, fail: m.fail,
    }));
  }

  lines.push('');
  lines.push(t('diag.md.errors', { n: report.errors.length, max: MAX_ERROR_LOG }));
  if (report.errors.length === 0) {
    lines.push(t('diag.md.none'));
  } else {
    for (const e of report.errors.slice(0, 4)) {
      lines.push(`- ${e.time} [${e.type}] ${oneLine(e.message).slice(0, 120)}${e.stack ? ` | ${oneLine(e.stack).slice(0, 120)}` : ''}`);
    }
    if (report.errors.length > 4) lines.push(t('diag.md.moreErrors', { n: report.errors.length - 4 }));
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
  btn.setAttribute('aria-label', t('diag.settingTitle'));
  btn.title = t('diag.settingTitle');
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
    { key: 'stageFrame', label: t('diag.guide.stageFrame'), color: '#2bff6a', align: 'left' },
    { key: 'gameContainer', label: t('diag.guide.gameContainer'), color: '#ff3348', align: 'center' },
    { key: 'canvas', label: t('diag.guide.canvas'), color: '#ff4fd8', align: 'right' },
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
    { key: 'stageFrame', selector: '#stage-frame', label: t('diag.guide.stageFrame') },
    { key: 'gameContainer', selector: '#game-container', label: t('diag.guide.gameContainer') },
    { key: 'canvas', selector: '#game-container canvas', label: t('diag.guide.canvas') },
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
  btn.textContent = guidesOn ? t('diag.guidesOn') : t('diag.guidesOff');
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
    ${c.cause ? `<p class="kb-diag-cause"><b>${escHtml(t('diag.causeLabel'))}</b>${escHtml(c.cause)}</p>` : ''}
    ${c.fix ? `<p class="kb-diag-fix"><b>${escHtml(t('diag.fixLabel'))}</b>${escHtml(c.fix)}</p>` : ''}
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
    ? `<details class="kb-diag-passgroup"><summary>${escHtml(t('diag.passGroup', { n: passes.length }))}</summary>${passes.map((c) => renderCheckHtml(c, true)).join('')}</details>`
    : '';
  const errorBlock = m.id === 'device' ? renderErrorList(report.errors) : '';
  const updateBlock = m.id === 'offline'
    ? `<div class="kb-diag-inline-actions"><button type="button" class="kb-diag-btn" data-diag-act="check-update">${escHtml(t('diag.checkUpdate'))}</button></div>`
    : '';
  const rawHtml = `<details class="kb-diag-raw"><summary>${escHtml(t('diag.rawJson'))}</summary><pre>${escHtml(JSON.stringify(m.data, null, 2))}</pre></details>`;
  const counts = `${m.fail > 0 ? `${t('diag.count.fail', { n: m.fail })} · ` : ''}${m.warn > 0 ? `${t('diag.count.warn', { n: m.warn })} · ` : ''}${t('diag.count.pass', { n: m.pass })}`;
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
      <div class="kb-diag-score"><b>${s.score}</b><span>${escHtml(t('diag.scoreLabel'))}</span></div>
      <div class="kb-diag-summary">
        <div class="kb-diag-counts">
          <span class="ok">${escHtml(t('diag.count.pass', { n: s.pass }))}</span><span class="sep">·</span>
          <span class="warn">${escHtml(t('diag.count.warn', { n: s.warn }))}</span><span class="sep">·</span>
          <span class="bad">${escHtml(t('diag.count.fail', { n: s.fail }))}</span>
        </div>
        <div class="kb-diag-grade">${escHtml(s.grade)}${s.fail > 0 ? escHtml(t('diag.gradeHintFail')) : s.warn > 0 ? escHtml(t('diag.gradeHintWarn')) : escHtml(t('diag.gradeHintPass'))}</div>
        <div class="kb-diag-meta">${escHtml(t('diag.metaLine', { ver: report.meta.appVersion, w: report.viewport.window.innerWidth, h: report.viewport.window.innerHeight, dpr: report.viewport.devicePixelRatio, ms: report.meta.samplingMs }))}${report.meta.pausedByDiag ? escHtml(t('diag.pausedSafeSuffix')) : ''}</div>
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
      <div class="kb-diag-score"><b>…</b><span>${escHtml(t('diag.scoreLabel'))}</span></div>
      <div class="kb-diag-summary">
        <div class="kb-diag-counts">${escHtml(t('diag.samplingShort'))}</div>
        <div class="kb-diag-grade">${escHtml(t('diag.loadingGrade'))}</div>
      </div>`;
  }
  const mods = panelEl.querySelector<HTMLElement>('[data-diag-role="modules"]');
  if (mods && !currentReport) {
    mods.innerHTML = `<div class="kb-diag-loading">${escHtml(t('diag.loadingModules'))}</div>`;
  }
  panelEl.setAttribute('data-loading', '1');
}

function buildPanel(): HTMLElement {
  ensureStyle();
  const root = document.createElement('div');
  root.id = PANEL_ID;
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', t('diag.panelTitle'));
  root.setAttribute('data-ready', '0');
  root.innerHTML = `
    <div class="kb-diag-card">
      <div class="kb-diag-head">
        <div>
          <h2>${escHtml(t('diag.panelTitle'))}<span>LOCAL · OFFLINE</span></h2>
          <p class="kb-diag-sub" data-diag-role="sub">${escHtml(t('diag.sampling'))}</p>
        </div>
        <button type="button" class="kb-diag-x" data-diag-act="close" aria-label="${escHtml(t('diag.close'))}">✕</button>
      </div>
      <div class="kb-diag-scroll">
        <div class="kb-diag-overview" data-diag-role="overview">
          <div class="kb-diag-score"><b>…</b><span>${escHtml(t('diag.scoreLabel'))}</span></div>
          <div class="kb-diag-summary"><div class="kb-diag-counts">${escHtml(t('diag.samplingShort'))}</div></div>
        </div>
        <div class="kb-diag-copybar">
          <button type="button" class="kb-diag-btn primary" data-diag-act="copy-md">${escHtml(t('diag.copyMd'))}</button>
          <button type="button" class="kb-diag-btn" data-diag-act="copy-json">${escHtml(t('diag.copyJson'))}</button>
        </div>
        <div class="kb-diag-status" data-diag-role="status" role="status"></div>
        <div class="kb-diag-modules" data-diag-role="modules">
          <div class="kb-diag-loading">${escHtml(t('diag.loadingInit'))}</div>
        </div>
        <textarea class="kb-diag-clip" data-diag-role="clipboard" readonly spellcheck="false" autocomplete="off" autocapitalize="off" aria-label="${escHtml(t('diag.clipAria'))}"></textarea>
      </div>
      <div class="kb-diag-foot">
        <button type="button" class="kb-diag-btn" data-diag-act="refresh">${escHtml(t('diag.refresh'))}</button>
        <button type="button" class="kb-diag-btn" data-diag-act="guides" aria-pressed="false">${escHtml(t('diag.guidesOff'))}</button>
        <button type="button" class="kb-diag-btn" data-diag-act="audio-test">${escHtml(t('diag.audioTest'))}</button>
        <button type="button" class="kb-diag-btn" data-diag-act="close">${escHtml(t('diag.close'))}</button>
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
    setStatus(t('diag.status.rechecking'), false);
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
  if (!opts.keepStatus) setStatus(t('diag.status.sampling'), false);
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
      setStatus(t('diag.status.done', { score: report.meta.summary.score, pass: report.meta.summary.pass, warn: report.meta.summary.warn, fail: report.meta.summary.fail }), report.meta.summary.fail > 0);
    }
    return report;
  } catch (err) {
    if (token === runToken && panelEl && panelEl.isConnected) {
      panelEl.setAttribute('data-ready', '1');
      panelEl.removeAttribute('data-loading');
      setStatus(t('diag.status.error', { err: errorMessage(err).slice(0, 140) }), true);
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
      setStatus(t('diag.status.notReady'), true);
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
          ? t('diag.copy.mdDone')
          : t('diag.copy.jsonDone'),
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
    setStatus(t('diag.copy.fallback'), true);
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
    setStatus(t('diag.guidesOnStatus'), false);
  } else {
    setStatus(t('diag.guidesOffStatus'), false);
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
    t('diag.audioStatus', { state: info.state, rate: info.sampleRate ? t('diag.audioHz', { hz: info.sampleRate }) : '', muted: String(info.muted), unlocked: String(info.unlocked) }),
    info.state !== 'running',
  );
  // Silent refresh so the device module reflects the new AudioContext state.
  readyPromise = runDiagnostics({ keepStatus: true });
}

/* ------------------------------------------------------------------ */
/*  SW update check                                                    */
/* ------------------------------------------------------------------ */

async function triggerSwUpdateDetailed(): Promise<{ msg: string; ok: boolean }> {
  if (!('serviceWorker' in navigator)) return { msg: t('diag.update.unsupported'), ok: false };
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg) {
      return { msg: t('diag.update.notRegistered'), ok: false };
    }
    await reg.update();
    return reg.waiting
      ? { msg: t('diag.update.waiting'), ok: true }
      : { msg: t('diag.update.latest'), ok: true };
  } catch (err) {
    return { msg: t('diag.update.failed', { err: errorMessage(err).slice(0, 100) }), ok: false };
  }
}

async function triggerSwUpdate(): Promise<string> {
  return (await triggerSwUpdateDetailed()).msg;
}

async function handleSwUpdateClick(): Promise<void> {
  setStatus(t('diag.update.checking'), false);
  const res = await triggerSwUpdateDetailed();
  setStatus(res.msg, !res.ok);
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
    el.setAttribute('aria-label', t('diag.gate.aria'));
    el.innerHTML = `
      <div class="kb-diag-gate-card">
        <b>${escHtml(t('diag.gate.title'))}</b>
        <p>${escHtml(t('diag.gate.body'))}</p>
        <div class="kb-diag-gate-actions">
          <button type="button" class="kb-diag-gbtn primary" data-gate-act="resume">${escHtml(t('diag.gate.resume'))}</button>
          <button type="button" class="kb-diag-gbtn" data-gate-act="pause">${escHtml(t('diag.gate.pause'))}</button>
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
  setStatus(t('diag.status.sampling'), false);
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
    checkUpdate: () => triggerSwUpdateDetailed().then((res) => {
      setStatus(res.msg, !res.ok);
      return res.msg;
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
