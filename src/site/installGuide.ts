import { onLocaleChange, t, type MessageKey } from '../i18n';
import { isStandaloneDisplay } from '../utils/displayMode';
import { track } from './analytics';

/**
 * iOS「添加到主屏幕」引导
 * ------------------------------------------------------------------
 * 手机浏览器里打开的官网无法像桌面 PWA 那样全屏运行。iOS 上只有把网页
 * 「添加到主屏幕」，再从桌面图标启动，才会进入 standalone 模式（没有地址栏、
 * 可离线、页面自己接管状态栏与 Home 横条安全区）。
 *
 * 本模块只在 iOS 且尚未以独立模式运行时激活：
 *   - 首屏停留约 1.6s 后弹出底部轻量提示条，不遮挡页面滚动与主按钮；
 *   - 点「查看步骤」展开三步图示引导（Safari 与非 Safari 浏览器文案不同，
 *     微信等内置浏览器会先引导用 Safari 打开）；
 *   - 关闭提示 3 天内不再自动弹出，「不再提示」永久记住；以桌面图标启动后
 *     整个引导（含页脚入口）自动消失；
 *   - 页脚保留「添加到主屏幕」按钮，用户随时可以主动打开步骤。
 */

type InstallMode = 'safari' | 'other';
type InstallStage = 'prompt' | 'steps';

const STORAGE_KEY = 'kb-ios-install-guide-v1';
const PROMPT_DELAY_MS = 1600;
const SNOOZE_CLOSE_MS = 3 * 24 * 60 * 60 * 1000;
const SNOOZE_OK_MS = 7 * 24 * 60 * 60 * 1000;

interface InstallGuideState {
  /** 点过「不再提示」：永久关闭，页脚入口也一并隐藏。 */
  dismissed: boolean;
  /** 在此之前不再自动弹出提示条（页脚入口仍可手动打开步骤）。 */
  snoozeUntil: number;
}

function readState(): InstallGuideState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const data = JSON.parse(raw) as Partial<InstallGuideState>;
      return {
        dismissed: data.dismissed === true,
        snoozeUntil: typeof data.snoozeUntil === 'number' && Number.isFinite(data.snoozeUntil) ? data.snoozeUntil : 0,
      };
    }
  } catch {
    /* 隐私模式 / 数据损坏：按首次访问处理 */
  }
  return { dismissed: false, snoozeUntil: 0 };
}

function writeState(state: InstallGuideState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* 隐私模式 / 配额：仅本次会话生效 */
  }
}

/**
 * iOS 上无法直接安装为独立 Web App 的浏览器 / 应用内 WebView：
 * Chrome / Firefox / Edge / Opera / DuckDuckGo，以及微信、QQ、微博、钉钉、
 * 飞书、支付宝、UC、夸克、百度、Google App、Facebook、Instagram、抖音、小红书等。
 */
const NON_SAFARI_UA =
  /CriOS|FxiOS|EdgiOS|OPiOS|OPT\/|DuckDuckGo|MicroMessenger|MQQBrowser|QQ\/|Weibo|DingTalk|Feishu|Lark|AlipayClient|UCBrowser|Quark|baiduboxapp|SogouMobileBrowser|GSA\/|FBAN|FBAV|Instagram|Line\/|BytedanceWebview|aweme|xhs/i;

/**
 * 返回当前 iOS 设备应使用的引导模式；非 iOS 返回 null。
 * - `safari`：iOS Safari（含 iPadOS 桌面 UA），可直接「分享 → 添加到主屏幕」；
 * - `other`：iOS 上的其他浏览器或 App 内置 WebView，需要先转到 Safari。
 */
export function detectIOSInstallMode(): InstallMode | null {
  if (typeof navigator === 'undefined') return null;
  const ua = navigator.userAgent || '';
  const platform = navigator.platform || '';
  const touchPoints = typeof navigator.maxTouchPoints === 'number' ? navigator.maxTouchPoints : 0;
  // iPadOS 13+ 默认请求桌面站点，UA 与 macOS 相同，只能靠多点触控区分。
  const isIOS = /iPad|iPhone|iPod/.test(ua) || (platform === 'MacIntel' && touchPoints > 1);
  if (!isIOS) return null;
  const looksSafari = /Safari\//.test(ua) && /Version\//.test(ua) && !NON_SAFARI_UA.test(ua);
  return looksSafari ? 'safari' : 'other';
}

/* ---------- 内联 SVG 图标（跟随 currentColor，无外部资源） ---------- */

const ICON_SHARE =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="m8 7 4-4 4 4"/><path d="M6 11H5a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-6a2 2 0 0 0-2-2h-1"/></svg>';
const ICON_ADD =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="3.5" width="17" height="17" rx="4.5"/><path d="M12 8v8M8 12h8"/></svg>';
const ICON_CHECK =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
const ICON_MORE =
  '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>';
const ICON_COMPASS =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="m15.6 8.4-2.1 5.1-5.1 2.1 2.1-5.1z" fill="currentColor" stroke="none"/></svg>';

interface GuideStep {
  icon: string;
  key: MessageKey;
  /** 高亮 Safari 底部工具栏的分享按钮（蓝色脉冲）。 */
  share?: boolean;
}

const STEPS: Record<InstallMode, readonly GuideStep[]> = {
  safari: [
    { icon: ICON_SHARE, key: 'site.install.safari.s1', share: true },
    { icon: ICON_ADD, key: 'site.install.safari.s2' },
    { icon: ICON_CHECK, key: 'site.install.safari.s3' },
  ],
  other: [
    { icon: ICON_MORE, key: 'site.install.other.s1' },
    { icon: ICON_COMPASS, key: 'site.install.other.s2' },
    { icon: ICON_ADD, key: 'site.install.other.s3' },
  ],
};

export function setupInstallGuide(): void {
  const root = document.getElementById('ios-install-guide');
  const footerBtn = document.getElementById('footer-install');
  const mode = detectIOSInstallMode();
  if (!root || !mode) return;
  // 已从桌面图标以独立模式启动（安装成功）：不需要任何引导。
  if (isStandaloneDisplay()) return;
  if (readState().dismissed) return;

  const card = root.querySelector<HTMLElement>('.install-guide-card');
  const sub = root.querySelector<HTMLElement>('#install-guide-sub');
  const stepsEl = root.querySelector<HTMLElement>('#install-guide-steps');
  const okBtn = root.querySelector<HTMLButtonElement>('[data-install-ok]');
  const siteRoot = document.getElementById('site-root');

  footerBtn?.removeAttribute('hidden');

  const render = (): void => {
    if (sub) {
      const key: MessageKey = mode === 'safari' ? 'site.install.subtitle' : 'site.install.subtitleOther';
      sub.dataset.i18n = key;
      sub.textContent = t(key);
    }
    if (!stepsEl) return;
    stepsEl.textContent = '';
    STEPS[mode].forEach((step, index) => {
      const li = document.createElement('li');
      li.className = 'install-guide-step';
      const no = document.createElement('span');
      no.className = 'install-step-no';
      no.textContent = String(index + 1);
      const icon = document.createElement('span');
      icon.className = `install-step-icon${step.share ? ' is-share' : ''}`;
      icon.setAttribute('aria-hidden', 'true');
      icon.innerHTML = step.icon;
      const text = document.createElement('span');
      text.className = 'install-step-text';
      text.textContent = t(step.key);
      li.append(no, icon, text);
      stepsEl.appendChild(li);
    });
  };

  let stage: InstallStage | null = null;

  const setStage = (next: InstallStage | null): void => {
    const prev = stage;
    if (next !== null && next === prev) return;
    stage = next;
    if (!next) {
      root.hidden = true;
      root.classList.remove('is-open', 'is-steps');
      if (card) {
        card.setAttribute('role', 'region');
        card.removeAttribute('aria-modal');
      }
      return;
    }
    root.hidden = false;
    root.classList.toggle('is-steps', next === 'steps');
    if (card) {
      if (next === 'steps') {
        card.setAttribute('role', 'dialog');
        card.setAttribute('aria-modal', 'true');
      } else {
        card.setAttribute('role', 'region');
        card.removeAttribute('aria-modal');
      }
    }
    // 重新触发入场动画（先移除再强制回流，然后加回 is-open）。
    root.classList.remove('is-open');
    void root.offsetWidth;
    root.classList.add('is-open');
    if (next === 'steps') okBtn?.focus({ preventScroll: true });
    if (prev !== next) track(next === 'steps' ? 'install_open' : 'install_prompt', mode);
  };

  const snooze = (ms: number): void => {
    writeState({ dismissed: false, snoozeUntil: Date.now() + ms });
    setStage(null);
  };

  const dismissForever = (): void => {
    writeState({ dismissed: true, snoozeUntil: 0 });
    footerBtn?.setAttribute('hidden', '');
    setStage(null);
    track('install_dismiss', mode);
  };

  const openSteps = (): void => setStage('steps');

  root.addEventListener('click', (event) => {
    const target = event.target as HTMLElement | null;
    if (!target) return;
    if (target.closest('[data-install-never]')) {
      dismissForever();
      return;
    }
    if (target.closest('[data-install-ok]')) {
      snooze(SNOOZE_OK_MS);
      return;
    }
    if (target.closest('[data-install-close]')) {
      snooze(SNOOZE_CLOSE_MS);
      return;
    }
    if (target.closest('[data-install-open]')) openSteps();
  });
  footerBtn?.addEventListener('click', openSteps);
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && stage) {
      event.preventDefault();
      snooze(SNOOZE_CLOSE_MS);
    }
  });

  render();
  onLocaleChange(render);

  // 自动提示：首屏稳定后再出现，避免与首屏渲染抢注意力。
  window.setTimeout(() => {
    if (stage) return;
    if (isStandaloneDisplay()) return;
    const state = readState();
    if (state.dismissed || state.snoozeUntil > Date.now()) return;
    // 直接进入游戏（?play=1）时官网处于隐藏状态，不弹出提示。
    if (siteRoot?.hidden) return;
    setStage('prompt');
  }, PROMPT_DELAY_MS);
}
