import './site.css';
import { setupPwa } from '../pwa';
import { FEATURES, SITE_CONFIG, SHARE_PLATFORMS, STATS, type SharePlatform } from './config';
import {
  buildShareImageUrl,
  buildShareIntent,
  buildShareUrl,
  getAttribution,
  resetAnalytics,
  summarize,
  track,
} from './analytics';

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

let toastTimer: number | null = null;
function showToast(message: string): void {
  let toast = document.getElementById('site-toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'site-toast';
    toast.className = 'site-toast';
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
    document.body.appendChild(toast);
  }
  toast.textContent = message;
  toast.classList.add('is-visible');
  if (toastTimer !== null) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast?.classList.remove('is-visible'), 2400);
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to legacy copy
  }
  try {
    const input = document.createElement('textarea');
    input.value = text;
    input.style.position = 'fixed';
    input.style.opacity = '0';
    document.body.appendChild(input);
    input.select();
    const ok = document.execCommand('copy');
    input.remove();
    return ok;
  } catch {
    return false;
  }
}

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
    (s) => `<div class="stat"><strong>${escapeHtml(s.value)}</strong><span>${escapeHtml(s.label)}</span></div>`,
  ).join('');

  $('#feature-grid').innerHTML = FEATURES.map(
    (f) => `<article class="feature-card" style="--card-accent:${ACCENT_MAP[f.accent] || '#4ff3ff'}">
      <div class="feature-no">${escapeHtml(f.no)} // FEATURE</div>
      <h3>${escapeHtml(f.title)}</h3>
      <p>${escapeHtml(f.desc)}</p>
    </article>`,
  ).join('');

  $('#share-icons').innerHTML = SHARE_PLATFORMS.map((p) => `
    <button class="share-icon" type="button" data-share="${p.id}" title="${escapeHtml(p.hint)}" style="--share-accent:${p.accent}">
      <span class="share-icon-mark">${escapeHtml(p.glyph)}</span>
      <span class="share-icon-name">${escapeHtml(p.name)}</span>
      <span class="share-icon-count" data-share-count="${p.id}">0 次</span>
    </button>`).join('');

  const repo = $('#footer-repo') as HTMLAnchorElement;
  repo.href = SITE_CONFIG.repoUrl;
}

/** 用绝对地址更新 OG / Twitter 图片 meta，确保分享卡片显示预览图 */
function syncShareMeta(): void {
  const imageUrl = buildShareImageUrl();
  for (const selector of ['meta[property="og:image"]', 'meta[name="twitter:image"]']) {
    document.querySelector(selector)?.setAttribute('content', imageUrl);
  }
}

/* ------------------------------------------------------------------ */
/*  Share interactions & click stats                                   */
/* ------------------------------------------------------------------ */

let activeSharePlatform = SHARE_PLATFORMS[0].id;

function renderShareStats(): void {
  const s = summarize();
  $('#share-total').textContent = `累计 ${s.shares} 次`;
  $('#share-stat-chips').innerHTML = SHARE_PLATFORMS.map(
    (p) => `<span class="stat-chip">${escapeHtml(p.name)}<b>${s.shareByPlatform[p.id] || 0}</b></span>`,
  ).join('');
  for (const p of SHARE_PLATFORMS) {
    const el = document.querySelector<HTMLElement>(`[data-share-count="${p.id}"]`);
    if (el) el.textContent = `${s.shareByPlatform[p.id] || 0} 次`;
  }
}

function showSharePreview(platformId: string): string {
  activeSharePlatform = platformId;
  const url = buildShareUrl(platformId);
  $('#share-url-display').textContent = url;
  const meta = SHARE_PLATFORMS.find((p) => p.id === platformId);
  $('#share-last-platform').textContent = meta ? `当前：${meta.name} · ${meta.hint}` : '已生成分享链接';
  return url;
}

function openWechatModal(shareUrl: string): void {
  const modal = $('#wechat-modal');
  $('#wechat-share-url').textContent = shareUrl;
  modal.hidden = false;
}

function closeWechatModal(): void {
  $('#wechat-modal').hidden = true;
}

function bindShareEvents(): void {
  $('#share-icons').addEventListener('click', (event) => {
    const btn = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-share]');
    if (!btn) return;
    const id = btn.dataset.share || '';
    const platform = SHARE_PLATFORMS.find((p) => p.id === id);
    if (!platform) return;

    const shareUrl = showSharePreview(id);
    const imageUrl = buildShareImageUrl();
    track('share', id);
    renderShareStats();

    if (platform.kind === 'wechat') {
      openWechatModal(shareUrl);
      return;
    }
    if (platform.kind === 'copy') {
      void copyText(shareUrl).then((ok) => showToast(ok ? '已复制带预览图的分享链接' : `复制失败：${shareUrl}`));
      return;
    }
    const intent = buildShareIntent(platform, shareUrl, imageUrl);
    if (intent) window.open(intent, '_blank', 'noopener,noreferrer');
  });

  $('#copy-share-link').addEventListener('click', () => {
    const url = buildShareUrl(activeSharePlatform);
    void copyText(url).then((ok) => showToast(ok ? '分享链接已复制' : `复制失败：${url}`));
  });

  $('#download-share-image').addEventListener('click', () => {
    const a = document.createElement('a');
    a.href = SITE_CONFIG.shareImage;
    a.download = 'karman-breach-share.png';
    document.body.appendChild(a);
    a.click();
    a.remove();
    showToast('分享预览图已开始下载');
  });

  $('#wechat-copy').addEventListener('click', () => {
    const url = $('#wechat-share-url').textContent || buildShareUrl('wechat');
    void copyText(url).then((ok) => showToast(ok ? '已复制，可粘贴到微信分享' : `复制失败：${url}`));
  });
  $('#wechat-modal').addEventListener('click', (event) => {
    if ((event.target as HTMLElement).closest('[data-close-wechat]')) closeWechatModal();
  });
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !$('#wechat-modal').hidden) closeWechatModal();
  });

  $('#reset-analytics').addEventListener('click', () => {
    if (!window.confirm('确定清空本机记录的分享点击统计吗？')) return;
    resetAnalytics();
    renderShareStats();
    showToast('已清空分享统计');
  });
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
  window.scrollTo(0, 0);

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

function main(): void {
  renderStaticSections();
  bindShareEvents();
  bindPlayButtons();
  syncShareMeta();
  showSharePreview(SHARE_PLATFORMS[0].id);
  renderShareStats();
  track('pageview');
  setupPwa();

  const params = new URLSearchParams(window.location.search);
  const directGame =
    !params.has('site') &&
    ((params.has('play') && params.get('play') !== '0') || params.has('debug'));
  if (directGame) void enterGame(false);
}

main();
