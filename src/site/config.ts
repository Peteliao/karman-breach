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

export const FEATURES = [
  {
    no: '01',
    title: '长局多幕，拒绝短关',
    desc: '15 / 20 / 25 分钟与无限延战四种目标时长，3 分钟一幕，侦察 → 混战 → 精英暴走 → 中 Boss 层层推进，检查点支持阵亡续战。',
    accent: 'cyan',
  },
  {
    no: '02',
    title: '动态 AI 导演',
    desc: '实时统计你的走位、受击与火力，收紧或放松弹幕密度，配合保底与配额机制，让每一次突围都惊险却公平。',
    accent: 'violet',
  },
  {
    no: '03',
    title: 'AI 副驾 / 主动托管',
    desc: '势场避弹副驾替你挡刀、协同开火；AI AUTO 芯片可在关键时刻接管 6~12 秒，手动操作随时夺回控制权。',
    accent: 'pink',
  },
  {
    no: '04',
    title: '18 张强化 + 机体觉醒',
    desc: '每幕三选一构筑火力流派，满级后解锁 MK-I ~ MK-III 觉醒形态，金色弹道与叠加特效一路升级。',
    accent: 'amber',
  },
  {
    no: '05',
    title: '桌面与触屏双端适配',
    desc: '竖屏 540×960 自适应，键盘、鼠标与单指拖拽均可游玩；移动端配 BOMB / AI AUTO 快捷按钮。',
    accent: 'green',
  },
  {
    no: '06',
    title: 'PWA 离线可玩',
    desc: '首次打开自动缓存游戏资源，断网也能起飞；新版本仅在你确认后更新，绝不打断战斗。',
    accent: 'blue',
  },
] as const;

export const STATS = [
  { value: '9', label: '深渊关卡' },
  { value: '18', label: '强化卡牌' },
  { value: '15+', label: '分钟长局' },
  { value: '0', label: '广告 / 内购' },
] as const;
