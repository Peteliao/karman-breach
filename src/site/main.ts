import './site.css';
import { setupPwa } from '../pwa';
import { FEATURES, SITE_CONFIG, STATS } from './config';
import { getAttribution, track } from './analytics';
import { setupInstallGuide } from './installGuide';
import { syncDisplayModeClass } from '../utils/displayMode';
import {
  bootstrapI18n,
  setLocale,
  getLocale,
  onLocaleChange,
  t,
  LOCALES,
  LOCALE_NAMES,
  type Locale,
  type MessageKey,
} from '../i18n';

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

const $ = <T extends HTMLElement = HTMLElement>(selector: string): T => {
  const el = document.querySelector<T>(selector);
  if (!el) throw new Error(`Missing element: ${selector}`);
  return el;
};

const escapeHtml = (text: string): string =>
  text.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch] || ch));

/* ------------------------------------------------------------------ */
/*  Render static sections                                             */
/* ------------------------------------------------------------------ */

const ACCENT_MAP: Record<string, string> = {
  cyan: '#4ff3ff',
  violet: '#a78bfa',
  pink: '#ff4fd8',
  amber: '#ffc857',
  green: '#5cff9d',
  blue: '#3d9bff',
};

function renderStaticSections(): void {
  $('#stats-grid').innerHTML = STATS.map(
    (s) => `<div class="stat"><strong>${escapeHtml(s.value)}</strong><span>${escapeHtml(t(s.labelKey))}</span></div>`,
  ).join('');

  $('#feature-grid').innerHTML = FEATURES.map(
    (f) => `<article class="feature-card" style="--card-accent:${ACCENT_MAP[f.accent] || '#4ff3ff'}">
      <div class="feature-no">${escapeHtml(f.no)} // FEATURE</div>
      <h3>${escapeHtml(t(f.titleKey))}</h3>
      <p>${escapeHtml(t(f.descKey))}</p>
    </article>`,
  ).join('');

  const repo = $('#footer-repo') as HTMLAnchorElement;
  repo.href = SITE_CONFIG.repoUrl;
}

/** Translates every `[data-i18n]` / `[data-i18n-aria]` node plus page metadata. */
function applySiteI18n(): void {
  document.querySelectorAll<HTMLElement>('[data-i18n]').forEach((el) => {
    const key = el.dataset.i18n as MessageKey | undefined;
    if (key) el.textContent = t(key);
  });
  document.querySelectorAll<HTMLElement>('[data-i18n-aria]').forEach((el) => {
    const key = el.dataset.i18nAria as MessageKey | undefined;
    if (key) el.setAttribute('aria-label', t(key));
  });
  const desc = document.querySelector<HTMLMetaElement>('meta[name="description"]');
  if (desc) desc.content = t('site.metaDesc');
  const ogTitle = document.querySelector<HTMLMetaElement>('meta[property="og:title"]');
  if (ogTitle) ogTitle.content = t('site.metaTitle');
  const twTitle = document.querySelector<HTMLMetaElement>('meta[name="twitter:title"]');
  if (twTitle) twTitle.content = t('site.metaTitle');
  if (!inGame) document.title = t('site.metaTitle');
}

/* ------------------------------------------------------------------ */
/*  Landing <-> Game switching                                         */
/* ------------------------------------------------------------------ */

const siteRoot = $('#site-root');
const gameRoot = $('#game-root');
const siteBack = $('#site-back');
let gameModule: typeof import('../game') | null = null;
let inGame = false;

async function enterGame(pushHistory = true): Promise<void> {
  if (inGame) return;
  inGame = true;
  const source = getAttribution().source;
  track('play', source !== 'direct' ? source : undefined);

  siteRoot.hidden = true;
  gameRoot.hidden = false;
  document.body.classList.remove('kb-site');
  document.body.classList.add('kb-game');
  document.documentElement.classList.add('kb-game');
  document.title = t('meta.title');
  // Sync the standalone class again right before boot (display-mode may have
  // changed while the user sat on the landing page).
  syncDisplayModeClass();
  window.scrollTo(0, 0);
  document.documentElement.scrollTop = 0;
  document.body.scrollTop = 0;

  if (pushHistory) {
    const url = new URL(window.location.href);
    url.searchParams.set('play', '1');
    window.history.pushState({ kbView: 'game' }, '', url.toString());
  }

  if (!gameModule) gameModule = await import('../game');
  gameModule.bootGame();
  gameModule.resumeGame();
}

function leaveGame(pushHistory = true): void {
  if (!inGame) return;
  inGame = false;
  gameModule?.suspendGame();
  siteBack.classList.remove('is-visible');

  gameRoot.hidden = true;
  siteRoot.hidden = false;
  document.body.classList.remove('kb-game');
  document.body.classList.add('kb-site');
  document.documentElement.classList.remove('kb-game');
  document.title = t('site.metaTitle');
  track('back_to_site');

  if (pushHistory) {
    const url = new URL(window.location.href);
    url.searchParams.delete('play');
    window.history.pushState({ kbView: 'site' }, '', url.toString());
  }
}

function bindPlayButtons(): void {
  document.addEventListener('click', (event) => {
    if ((event.target as HTMLElement).closest('[data-play]')) {
      void enterGame();
    }
  });
  siteBack.addEventListener('click', () => leaveGame());

  window.addEventListener('popstate', () => {
    const params = new URLSearchParams(window.location.search);
    if (params.has('play') || params.has('debug')) void enterGame(false);
    else leaveGame(false);
  });
}

/* ------------------------------------------------------------------ */
/*  Boot                                                               */
/* ------------------------------------------------------------------ */

function applyStaticDomLocale(): void {
  const back = document.querySelector<HTMLElement>('#site-back .back-label');
  if (back) back.textContent = t('ui.siteBack');
  const backBtn = document.getElementById('site-back');
  if (backBtn) {
    backBtn.setAttribute('aria-label', t('ui.siteBack'));
    backBtn.setAttribute('title', t('ui.siteBack'));
  }
  const rotate = document.getElementById('rotate-hint');
  if (rotate) rotate.textContent = t('ui.rotateHint');
}

function renderSiteLanguagePicker(): void {
  const host = document.getElementById('site-lang');
  if (!host) return;
  const current = getLocale();
  const options = LOCALES.map(
    (loc) => `<option value="${loc}" lang="${loc}"${loc === current ? ' selected' : ''}>${escapeHtml(LOCALE_NAMES[loc])}</option>`,
  ).join('');
  host.innerHTML = `<span class="site-lang-wrap"><select id="site-lang-select" class="site-lang-select" aria-label="${escapeHtml(t('site.langAria'))}">${options}</select></span>`;
  const select = host.querySelector<HTMLSelectElement>('select');
  select?.addEventListener('change', () => {
    const next = select.value as Locale;
    if (next !== getLocale()) setLocale(next);
  });
}

function main(): void {
  bootstrapI18n();
  syncDisplayModeClass();
  applySiteI18n();
  renderSiteLanguagePicker();
  onLocaleChange(() => {
    applyStaticDomLocale();
    applySiteI18n();
    renderStaticSections();
    renderSiteLanguagePicker();
    syncDisplayModeClass();
  });
  applyStaticDomLocale();
  try {
    window.matchMedia?.('(display-mode: standalone)')?.addEventListener?.('change', syncDisplayModeClass);
  } catch {
    /* older Safari */
  }
  renderStaticSections();
  bindPlayButtons();
  // iOS「添加到主屏幕」引导：非 iOS / 已安装为桌面 PWA 时内部直接跳过。
  setupInstallGuide();
  track('pageview');
  // setupPwa() silently no-ops on non-secure LAN HTTP; this extra guard keeps
  // the boot path resilient even if a browser blocks other APIs.
  try {
    setupPwa();
  } catch {
    /* LAN HTTP / private browsing: never block entering the game */
  }

  const params = new URLSearchParams(window.location.search);
  const directGame =
    !params.has('site') &&
    ((params.has('play') && params.get('play') !== '0') || params.has('debug'));
  if (directGame) void enterGame(false);
}

main();
