import { SITE_CONFIG, SHARE_PLATFORMS, type SharePlatform } from './config';

export type EventType =
  | 'pageview'
  | 'play'
  | 'share'
  | 'back_to_site'
  | 'install_prompt'
  | 'install_open'
  | 'install_dismiss';

export interface SiteEvent {
  /** epoch ms */
  t: number;
  type: EventType;
  /** 分享平台 id */
  channel?: string;
  /** 本次访问归因 utm_source */
  source: string;
  medium: string;
  campaign: string;
  referrer: string;
}

export interface Attribution {
  source: string;
  medium: string;
  campaign: string;
  referrer: string;
  firstSeen: number;
}

const EVENTS_KEY = 'kb-site-analytics-v1';
const ATTRIBUTION_KEY = 'kb-site-attribution-v1';
const MAX_EVENTS = 1500;

function get(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function set(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // private mode / quota: keep in memory only
  }
}

function remove(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // ignore
  }
}

function parseEvents(raw: string | null): SiteEvent[] {
  if (!raw) return [];
  try {
    const data = JSON.parse(raw);
    return Array.isArray(data)
      ? data.filter((e) => e && typeof e.t === 'number' && typeof e.type === 'string')
      : [];
  } catch {
    return [];
  }
}

let memoryEvents: SiteEvent[] = parseEvents(get(EVENTS_KEY));
let attribution: Attribution = loadAttribution();

function loadAttribution(): Attribution {
  const params = new URLSearchParams(window.location.search);
  const utmSource = (params.get('utm_source') || '').trim().toLowerCase();
  const utmMedium = (params.get('utm_medium') || '').trim().toLowerCase();
  const utmCampaign = (params.get('utm_campaign') || '').trim().toLowerCase();
  const referrer = document.referrer || '';

  let stored: Attribution | null = null;
  const raw = get(ATTRIBUTION_KEY);
  if (raw) {
    try {
      stored = JSON.parse(raw) as Attribution;
    } catch {
      stored = null;
    }
  }

  // Keep first non-direct campaign attribution for this browser.
  if (utmSource || (stored && stored.source !== 'direct')) {
    const next: Attribution = {
      source: utmSource || (stored?.source && stored.source !== 'direct' ? stored.source : 'direct'),
      medium: utmMedium || stored?.medium || (utmSource ? 'social' : 'none'),
      campaign: utmCampaign || stored?.campaign || (utmSource ? SITE_CONFIG.campaign : 'direct'),
      referrer: referrer || stored?.referrer || '',
      firstSeen: stored?.firstSeen || Date.now(),
    };
    set(ATTRIBUTION_KEY, JSON.stringify(next));
    return next;
  }

  if (stored) return stored;
  const fallback: Attribution = {
    source: 'direct',
    medium: 'none',
    campaign: 'direct',
    referrer,
    firstSeen: Date.now(),
  };
  set(ATTRIBUTION_KEY, JSON.stringify(fallback));
  return fallback;
}

export function getAttribution(): Attribution {
  return attribution;
}

export function listEvents(): SiteEvent[] {
  return memoryEvents.slice();
}

export function track(type: EventType, channel?: string): void {
  const event: SiteEvent = {
    t: Date.now(),
    type,
    channel,
    source: attribution.source,
    medium: attribution.medium,
    campaign: attribution.campaign,
    referrer: attribution.referrer,
  };
  memoryEvents.push(event);
  if (memoryEvents.length > MAX_EVENTS) memoryEvents = memoryEvents.slice(-MAX_EVENTS);
  set(EVENTS_KEY, JSON.stringify(memoryEvents));

  const endpoint = SITE_CONFIG.analyticsEndpoint;
  if (endpoint && typeof navigator.sendBeacon === 'function') {
    try {
      navigator.sendBeacon(endpoint, new Blob([JSON.stringify(event)], { type: 'application/json' }));
    } catch {
      // analytics must never break navigation
    }
  }
}

/** 生成带来源标记的官网分享链接（打开后带有 og:image 预览卡片） */
export function buildShareUrl(platformId: string): string {
  const base = SITE_CONFIG.siteUrl || window.location.href;
  const url = new URL(base);
  url.search = '';
  url.hash = '';
  url.searchParams.set('utm_source', `share_${platformId}`);
  url.searchParams.set('utm_medium', 'social');
  url.searchParams.set('utm_campaign', SITE_CONFIG.campaign);
  return url.toString();
}

/** 生成分享预览图的绝对地址 */
export function buildShareImageUrl(): string {
  return new URL(SITE_CONFIG.shareImage, SITE_CONFIG.siteUrl || window.location.href).toString();
}

/** 构造各平台分享/跳转链接；微信无网页分享接口，返回 null 改为弹窗复制 */
export function buildShareIntent(platform: SharePlatform, shareUrl: string, imageUrl: string): string | null {
  const text = encodeURIComponent(SITE_CONFIG.shareText);
  const url = encodeURIComponent(shareUrl);
  const pic = encodeURIComponent(imageUrl);
  switch (platform.kind) {
    case 'x':
      return `https://twitter.com/intent/tweet?text=${text}&url=${url}`;
    case 'weibo':
      return `https://service.weibo.com/share/share.php?url=${url}&title=${text}&pic=${pic}`;
    case 'qzone':
      return `https://sns.qzone.qq.com/cgi-bin/qzshare/cgi_qzshare_onekey?url=${url}&title=${text}&pics=${pic}&summary=${text}`;
    case 'telegram':
      return `https://t.me/share/url?url=${url}&text=${text}`;
    case 'facebook':
      return `https://www.facebook.com/sharer/sharer.php?u=${url}&quote=${text}`;
    default:
      return null;
  }
}

export interface AnalyticsSummary {
  visits: number;
  plays: number;
  shares: number;
  shareByPlatform: Record<string, number>;
  playBySource: Record<string, number>;
}

export function summarize(): AnalyticsSummary {
  const shareByPlatform: Record<string, number> = {};
  for (const p of SHARE_PLATFORMS) shareByPlatform[p.id] = 0;
  const playBySource: Record<string, number> = {};
  let visits = 0;
  let plays = 0;
  let shares = 0;

  for (const e of memoryEvents) {
    if (e.type === 'pageview') visits += 1;
    else if (e.type === 'play') {
      plays += 1;
      const src = e.source || 'direct';
      playBySource[src] = (playBySource[src] || 0) + 1;
    } else if (e.type === 'share') {
      shares += 1;
      if (e.channel) shareByPlatform[e.channel] = (shareByPlatform[e.channel] || 0) + 1;
    }
  }
  return { visits, plays, shares, shareByPlatform, playBySource };
}

export function resetAnalytics(): void {
  memoryEvents = [];
  remove(EVENTS_KEY);
  remove(ATTRIBUTION_KEY);
  attribution = loadAttribution();
}
