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
    // Static HTML check: crawlers (X / OG) do NOT execute JS, so the absolute
    // HTTPS image URL must be present in the raw index.html itself.
    const rawHtml = fs.readFileSync('index.html', 'utf8');
    const ogMatch = rawHtml.match(/<meta property="og:image" content="([^"]+)"/);
    const twMatch = rawHtml.match(/<meta name="twitter:image" content="([^"]+)"/);
    const expectedImage = 'https://peteliao.github.io/karman-breach/share-og.png';
    check('静态 HTML 中 OG / Twitter 图片为绝对 HTTPS 地址',
      ogMatch?.[1] === expectedImage && twMatch?.[1] === expectedImage,
      `og=${ogMatch?.[1]} twitter=${twMatch?.[1]}`);
    check('静态 HTML 中 twitter:card 为 summary_large_image',
      /<meta name="twitter:card" content="summary_large_image"/.test(rawHtml));

    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
    });

    // ---------- 1. desktop landing ----------
    await page.goto(`${url}?site=1&debug=1`, { waitUntil: 'load' });
    await sleep(250);
    const desktop = await page.evaluate(() => ({
      siteVisible: !document.getElementById('site-root').hidden,
      gameHidden: document.getElementById('game-root').hidden,
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      shareCount: document.querySelectorAll('.share-icon').length,
      shareSection: !!document.getElementById('share'),
      wechatModal: !!document.getElementById('wechat-modal'),
      shareNav: !!document.querySelector('.nav-links a[href="#share"]'),
      featureCount: document.querySelectorAll('.feature-card').length,
      promoRemoved: !document.getElementById('promo') && !document.getElementById('analytics'),
      gameBundleLoaded: !!window.__karmanGame,
    }));
    check('桌面端默认展示官网且游戏未加载', desktop.siteVisible && desktop.gameHidden && !desktop.gameBundleLoaded);
    check('旧推广卡片与分析看板已移除', desktop.promoRemoved);
    check('桌面端无横向溢出', desktop.overflow <= 1, `overflow=${desktop.overflow}px`);
    check('一键分享区块与微信弹窗已移除',
      desktop.shareCount === 0 && !desktop.shareSection && !desktop.wechatModal && !desktop.shareNav);
    check('渲染 6 个特色卡片', desktop.featureCount === 6);

    // ---------- 2. play button -> game -> back to site ----------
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

    // ---------- 2b. 桌面端「← 官网」按钮位于舞台左上角内侧 ----------
    // 舞台宽度为 min(100vw, --kb-vh * 540 / 960) 且没有 540px 上限：窗口高于 960px
    // （高窗口 / 2K·4K 屏 / 浏览器缩放 < 100%）时舞台会宽于 540px，极窄高窗口时舞台
    // 还会垂直居中。返回按钮必须跟随真实舞台几何，停在卡片左上角内侧（左 16px / 上 10px），
    // 既不漂到窗口最左，也不骑在卡片边框上，更不能压到顶栏的 KARMAN 标语文案。
    console.log('\n--- desktop back pill inside stage corner ---');
    const backCases = [
      { w: 1280, h: 800, dpr: 1, label: '1280×800 常规桌面' },
      { w: 1440, h: 1200, dpr: 1, label: '1440×1200 高窗口' },
      { w: 1920, h: 1250, dpr: 1, label: '1920×1250 2K 窗口' },
      { w: 2560, h: 1271, dpr: 0.75, label: '2560×1271 @75% 缩放' },
      { w: 640, h: 1300, dpr: 1, label: '640×1300 窄高窗口（舞台垂直居中）' },
    ];
    for (const c of backCases) {
      const bctx = await browser.newContext({ viewport: { width: c.w, height: c.h }, deviceScaleFactor: c.dpr });
      const bp = await bctx.newPage();
      bp.on('pageerror', (e) => errors.push(`${c.label} pageerror: ${e.message}`));
      await bp.goto(`${url}?play=1&debug=1&splash=0`, { waitUntil: 'domcontentloaded' });
      await bp.waitForFunction(() => !!window.__karmanGame && window.__karmanGame.scene.isActive('TitleScene'), null, { timeout: 40000 });
      await sleep(900);
      const b = await bp.evaluate(() => {
        const btnEl = document.getElementById('site-back');
        const btn = btnEl.getBoundingClientRect();
        const stage = document.getElementById('stage-frame').getBoundingClientRect();
        return {
          visible: btnEl.classList.contains('is-visible'),
          btnL: btn.left, btnR: btn.right, btnT: btn.top, btnB: btn.bottom,
          stageL: stage.left, stageR: stage.right, stageT: stage.top, stageB: stage.bottom,
          stageW: stage.width, stageH: stage.height,
          innerW: window.innerWidth, innerH: window.innerHeight,
        };
      });
      const metaX = b.stageL + 126 * (b.stageW / 540);
      check(`桌面 ${c.label}: 「官网」按钮停在舞台左上角内侧（左 +16 / 上 +10）`,
        b.visible
          && b.btnL >= b.stageL + 8 && b.btnL <= b.stageL + 32
          && b.btnT >= b.stageT + 4 && b.btnT <= b.stageT + 24
          && b.btnR <= b.stageR - 8 && b.btnB <= b.stageB - 8
          && b.btnL >= 0 && b.btnT >= 0,
        `stage=${b.stageL.toFixed(1)},${b.stageT.toFixed(1)} ${b.stageW.toFixed(1)}×${b.stageH.toFixed(1)} btn=${b.btnL.toFixed(1)},${b.btnT.toFixed(1)}..${b.btnR.toFixed(1)},${b.btnB.toFixed(1)}`);
      check(`桌面 ${c.label}: 「官网」按钮不压顶栏 KARMAN 标语（game x=126）`,
        b.btnR <= metaX - 8,
        `btnR=${b.btnR.toFixed(1)} metaX=${metaX.toFixed(1)}`);
      if (c.w === 2560) await bp.screenshot({ path: 'qa/desktop-back-75zoom.png' });
      if (c.w === 640) await bp.screenshot({ path: 'qa/desktop-back-640x1300.png' });
      await bctx.close();
    }

    // ---------- 3. mobile responsive ----------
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
    }));
    check('移动端无横向溢出', mInfo.overflow <= 1, `overflow=${mInfo.overflow}px`);
    check('移动端导航收起且按钮全宽', mInfo.navHidden && mInfo.heroBtnWidth > 300, `btn=${Math.round(mInfo.heroBtnWidth)}px`);
    check('移动端卡片单列', mInfo.featureCols === 1);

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
