import { chromium } from 'playwright-core';
import { preview } from 'vite';
import fs from 'node:fs';

const CHROME_CANDIDATES = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
];
const executablePath = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
if (!executablePath) {
  console.error('No Chrome/Edge executable found');
  process.exit(1);
}

const results = [];
const check = (name, cond, detail = '') => {
  results.push({ name, pass: !!cond, detail });
  console.log(`${cond ? 'PASS' : 'FAIL'} | ${name}${detail ? ` | ${detail}` : ''}`);
  if (!cond) process.exitCode = 1;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const server = await preview({ preview: { port: 4173, host: '127.0.0.1', strictPort: true }, logLevel: 'error' });
  const url = 'http://127.0.0.1:4173/';
  const browser = await chromium.launch({
    executablePath,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  const errors = [];

  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
    });
    await page.addInitScript(() => {
      window.__openedUrls = [];
      window.open = (u) => {
        window.__openedUrls.push(String(u));
        return null;
      };
    });

    // ---------- 1. desktop landing & share preview ----------
    await page.goto(`${url}?site=1&debug=1`, { waitUntil: 'load' });
    await sleep(250);
    const desktop = await page.evaluate(() => {
      const img = document.querySelector('.share-card img');
      return {
        siteVisible: !document.getElementById('site-root').hidden,
        gameHidden: document.getElementById('game-root').hidden,
        overflow: document.documentElement.scrollWidth - window.innerWidth,
        shareCount: document.querySelectorAll('.share-icon').length,
        featureCount: document.querySelectorAll('.feature-card').length,
        promoRemoved: !document.getElementById('promo') && !document.getElementById('analytics'),
        imageLoaded: !!img && img.complete && img.naturalWidth === 1200,
        ogImage: document.querySelector('meta[property="og:image"]')?.getAttribute('content') || '',
        twitterCard: document.querySelector('meta[name="twitter:card"]')?.getAttribute('content') || '',
        previewUrl: document.getElementById('share-url-display').textContent,
        gameBundleLoaded: !!window.__karmanGame,
      };
    });
    check('桌面端默认展示官网且游戏未加载', desktop.siteVisible && desktop.gameHidden && !desktop.gameBundleLoaded);
    check('旧推广卡片与分析看板已移除', desktop.promoRemoved);
    check('桌面端无横向溢出', desktop.overflow <= 1, `overflow=${desktop.overflow}px`);
    check('渲染 6 个特色卡片与 7 个分享图标', desktop.featureCount === 6 && desktop.shareCount === 7);
    check('分享预览图 1200x630 正常加载', desktop.imageLoaded);
    check('OG / Twitter 图片 meta 为绝对地址', desktop.ogImage === 'https://peteliao.github.io/karman-breach/share-og.png' && desktop.twitterCard === 'summary_large_image', desktop.ogImage);
    check('默认生成带 UTM 的分享链接', desktop.previewUrl.includes('utm_source=share_x'), desktop.previewUrl);

    // ---------- 2. share icon clicks & stats ----------
    await page.click('[data-share="x"]');
    await page.click('[data-share="weibo"]');
    await page.click('[data-share="wechat"]');
    await sleep(150);
    const shareState = await page.evaluate(() => ({
      opened: window.__openedUrls,
      modalVisible: !document.getElementById('wechat-modal').hidden,
      modalUrl: document.getElementById('wechat-share-url').textContent,
      total: document.getElementById('share-total').textContent,
      xCount: document.querySelector('[data-share-count="x"]').textContent,
      weiboCount: document.querySelector('[data-share-count="weibo"]').textContent,
      wechatCount: document.querySelector('[data-share-count="wechat"]').textContent,
      storedEvents: JSON.parse(localStorage.getItem('kb-site-analytics-v1') || '[]').filter((e) => e.type === 'share').length,
    }));
    const xIntent = shareState.opened.find((u) => u.startsWith('https://twitter.com/intent/tweet'));
    const weiboIntent = shareState.opened.find((u) => u.startsWith('https://service.weibo.com/share/share.php'));
    check('X 图标生成分享链接并跳转', !!xIntent && xIntent.includes('utm_source%3Dshare_x'), xIntent || '');
    check('微博图标跳转链接携带预览图 pic 参数', !!weiboIntent && weiboIntent.includes('pic=https%3A%2F%2Fpeteliao.github.io%2Fkarman-breach%2Fshare-og.png'), weiboIntent || '');
    check('微信图标弹出带图分享卡片', shareState.modalVisible && shareState.modalUrl.includes('utm_source=share_wechat'));
    check('各平台分享点击计数生效并持久化', shareState.total.includes('3') && shareState.xCount === '1 次' && shareState.weiboCount === '1 次' && shareState.wechatCount === '1 次' && shareState.storedEvents === 3,
      `${shareState.total} / stored=${shareState.storedEvents}`);

    await page.click('#wechat-modal .share-modal-close');
    await page.click('#copy-share-link');
    await sleep(100);

    // ---------- 3. play button -> game -> back to site ----------
    await page.click('#hero-play');
    const enter = await page.evaluate(() => ({
      siteHidden: document.getElementById('site-root').hidden,
      gameVisible: !document.getElementById('game-root').hidden,
      bodyClass: document.body.className,
      url: window.location.search,
    }));
    check('点击官网按钮进入游戏', enter.siteHidden && enter.gameVisible && enter.bodyClass.includes('kb-game') && enter.url.includes('play=1'));

    let titleReady = false;
    let lastScenes = '';
    for (let i = 0; i < 160; i++) {
      const state = await page.evaluate(() => ({
        ready: !!window.__karmanGame && window.__karmanGame.scene.isActive('TitleScene'),
        scenes: window.__karmanGame ? window.__karmanGame.scene.getScenes().map((s) => s.sys.settings.key + ':' + s.sys.settings.status).join(',') : 'no-game',
      }));
      titleReady = state.ready;
      lastScenes = state.scenes;
      if (titleReady) break;
      await sleep(150);
    }
    check('游戏懒加载后 TitleScene 正常启动', titleReady, lastScenes);

    await page.click('#site-back');
    await sleep(120);
    const back = await page.evaluate(() => ({
      siteVisible: !document.getElementById('site-root').hidden,
      gameHidden: document.getElementById('game-root').hidden,
      bodyClass: document.body.className,
    }));
    check('返回官网按钮正常且游戏冻结', back.siteVisible && back.gameHidden && back.bodyClass.includes('kb-site'));

    // ---------- 4. mobile responsive ----------
    const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const mp = await mobile.newPage();
    mp.on('pageerror', (e) => errors.push(`mobile pageerror: ${e.message}`));
    mp.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`mobile console.error: ${msg.text()}`);
    });
    await mp.goto(`${url}?site=1`, { waitUntil: 'load' });
    await sleep(200);
    const mInfo = await mp.evaluate(() => ({
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      navHidden: getComputedStyle(document.querySelector('.nav-links')).display === 'none',
      heroBtnWidth: document.getElementById('hero-play').getBoundingClientRect().width,
      featureCols: getComputedStyle(document.getElementById('feature-grid')).gridTemplateColumns.split(' ').length,
      shareCols: getComputedStyle(document.getElementById('share-icons')).gridTemplateColumns.split(' ').length,
    }));
    check('移动端无横向溢出', mInfo.overflow <= 1, `overflow=${mInfo.overflow}px`);
    check('移动端导航收起且按钮全宽', mInfo.navHidden && mInfo.heroBtnWidth > 300, `btn=${Math.round(mInfo.heroBtnWidth)}px`);
    check('移动端卡片单列、分享图标三列', mInfo.featureCols === 1 && mInfo.shareCols === 3);

    await mp.click('#hero-play');
    await sleep(900);
    const mGame = await mp.evaluate(() => {
      const canvas = document.querySelector('#game-container canvas');
      return {
        visible: !document.getElementById('game-root').hidden,
        canvasW: canvas ? canvas.getBoundingClientRect().width : 0,
        canvasH: canvas ? canvas.getBoundingClientRect().height : 0,
        winW: window.innerWidth,
        winH: window.innerHeight,
      };
    });
    check('移动端点击按钮可进入游戏且画布适配', mGame.visible && mGame.canvasW <= mGame.winW + 1 && mGame.canvasH <= mGame.winH + 1,
      `canvas=${Math.round(mGame.canvasW)}x${Math.round(mGame.canvasH)} viewport=${mGame.winW}x${mGame.winH}`);

    check('全流程无 JS 报错', errors.length === 0, errors.slice(0, 3).join(' | '));
  } finally {
    await browser.close();
    await server.httpServer.close();
  }

  console.log(`\n${results.filter((r) => r.pass).length}/${results.length} checks passed`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
