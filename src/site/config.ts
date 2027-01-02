import type { MessageKey } from '../i18n/types';

/**
 * 官网与社交分享配置
 * ------------------------------------------------------------------
 * 部署到 GitHub Pages 后，建议把 siteUrl 填成完整网址
 * （例如 https://<your-name>.github.io/karman-breach/），
 * 这样各社交平台抓取 og:image 分享预览图时一定使用绝对地址。
 * 留空则自动使用当前访问地址。
 */

export interface SharePlatform {
  id: string;
  name: string;
  /** 图标字符或短标 */
  glyph: string;
  /** 图标主题色 */
  accent: string;
  /** 图标说明 */
  hint: string;
  /** 分享意图类型 */
  kind: 'x' | 'weibo' | 'qzone' | 'wechat' | 'telegram' | 'facebook' | 'copy';
}

export const SITE_CONFIG = {
  title: '卡门线突围',
  english: 'KARMAN BREACH',
  slogan: '从地表一路战至深空',
  shareText: '《卡门线突围》从地表一路战至深空的长局弹幕射击游戏，点击即可免费开玩！',
  /** 在线测试地址；分享链接与 og:image 均使用此绝对地址 */
  siteUrl: 'https://peteliao.github.io/karman-breach/',
  /** 分享预览图（相对 public/ 目录），1200x630 */
  shareImage: './share-og.png',
  /** 分享活动名，用于 utm_campaign */
  campaign: 'karman_breach_share',
  /**
   * 可选：填写接收分享点击 JSON 的 HTTPS 端点，留空则仅存浏览器本地。
   */
  analyticsEndpoint: '',
  /** GitHub 主页 / 仓库地址 */
  repoUrl: 'https://github.com/peteliao',
} as const;

/** 主要社交平台分享图标 */
export const SHARE_PLATFORMS: readonly SharePlatform[] = [
  { id: 'x', name: 'X', glyph: '𝕏', accent: '#e8f4ff', hint: '发推分享', kind: 'x' },
  { id: 'weibo', name: '微博', glyph: '博', accent: '#ffb400', hint: '带图发微博', kind: 'weibo' },
  { id: 'wechat', name: '微信', glyph: '微', accent: '#5cff9d', hint: '复制分享给好友', kind: 'wechat' },
  { id: 'qzone', name: 'QQ', glyph: 'Q', accent: '#3d9bff', hint: '分享到 QQ 空间', kind: 'qzone' },
  { id: 'telegram', name: 'Telegram', glyph: '✈', accent: '#59b9ff', hint: '转发到频道', kind: 'telegram' },
  { id: 'facebook', name: 'Facebook', glyph: 'f', accent: '#7b9dff', hint: '分享到动态', kind: 'facebook' },
  { id: 'copy', name: '复制链接', glyph: '🔗', accent: '#4ff3ff', hint: '复制带图分享链接', kind: 'copy' },
] as const;

export interface SiteFeature {
  /** Display index shown as "01 // FEATURE". */
  no: string;
  titleKey: MessageKey;
  descKey: MessageKey;
  accent: string;
}

export const FEATURES: readonly SiteFeature[] = [
  { no: '01', titleKey: 'site.feat.f1.title', descKey: 'site.feat.f1.desc', accent: 'cyan' },
  { no: '02', titleKey: 'site.feat.f2.title', descKey: 'site.feat.f2.desc', accent: 'violet' },
  { no: '03', titleKey: 'site.feat.f3.title', descKey: 'site.feat.f3.desc', accent: 'pink' },
  { no: '04', titleKey: 'site.feat.f4.title', descKey: 'site.feat.f4.desc', accent: 'amber' },
  { no: '05', titleKey: 'site.feat.f5.title', descKey: 'site.feat.f5.desc', accent: 'green' },
  { no: '06', titleKey: 'site.feat.f6.title', descKey: 'site.feat.f6.desc', accent: 'blue' },
] as const;

export interface SiteStat {
  value: string;
  labelKey: MessageKey;
}

export const STATS: readonly SiteStat[] = [
  { value: '9', labelKey: 'site.stat.s1' },
  { value: '18', labelKey: 'site.stat.s2' },
  { value: '15+', labelKey: 'site.stat.s3' },
  { value: '0', labelKey: 'site.stat.s4' },
] as const;
