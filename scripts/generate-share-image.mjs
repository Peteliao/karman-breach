/**
 * 生成社交分享预览图 public/share-og.png (1200x630)
 * 用于 X / 微博 / Telegram / Facebook 等平台分享链接时展示图片卡片。
 * 运行：node scripts/generate-share-image.mjs
 */
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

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

const html = `<!doctype html><html><head><meta charset="utf-8"><style>
* { box-sizing: border-box; margin: 0; padding: 0; }
body {
  width: 1200px; height: 630px; overflow: hidden;
  font-family: "Microsoft YaHei", "PingFang SC", "Segoe UI", sans-serif;
  color: #eaf6ff;
  background:
    radial-gradient(ellipse 60% 55% at 20% 18%, rgba(36, 110, 210, .38), transparent 68%),
    radial-gradient(ellipse 55% 50% at 84% 28%, rgba(135, 70, 215, .34), transparent 70%),
    radial-gradient(ellipse 80% 45% at 50% 100%, rgba(20, 125, 165, .24), transparent 70%),
    #02040c;
  position: relative;
}
.stars {
  position: absolute; inset: 0; opacity: .85;
  background-image:
    radial-gradient(1.6px 1.6px at 8% 14%, #fff, transparent),
    radial-gradient(1px 1px at 17% 62%, #9fdcff, transparent),
    radial-gradient(2px 2px at 28% 22%, #fff, transparent),
    radial-gradient(1px 1px at 39% 78%, #c9b8ff, transparent),
    radial-gradient(1.6px 1.6px at 52% 12%, #fff, transparent),
    radial-gradient(1px 1px at 63% 48%, #9fdcff, transparent),
    radial-gradient(2px 2px at 74% 18%, #fff, transparent),
    radial-gradient(1px 1px at 88% 64%, #c9b8ff, transparent),
    radial-gradient(1.6px 1.6px at 94% 26%, #fff, transparent),
    radial-gradient(1px 1px at 6% 86%, #9fdcff, transparent);
  background-size: 520px 420px;
}
.arc {
  position: absolute; left: -15%; right: -15%; bottom: -46%; height: 78%;
  border-radius: 50% 50% 0 0;
  border-top: 2px solid rgba(79, 243, 255, .55);
  box-shadow: 0 -12px 60px rgba(79, 243, 255, .2);
  background: repeating-linear-gradient(0deg, transparent 0 42px, rgba(79, 243, 255, .05) 42px 43px),
              repeating-linear-gradient(90deg, transparent 0 60px, rgba(79, 243, 255, .04) 60px 61px);
}
.frame {
  position: absolute; inset: 24px;
  border: 1px solid rgba(95, 232, 255, .22); border-radius: 18px;
}
.frame::before {
  content: ""; position: absolute; left: 0; top: 0; width: 220px; height: 3px;
  background: linear-gradient(90deg, #4ff3ff, rgba(79,243,255,0));
}
.content {
  position: absolute; left: 74px; top: 74px; width: 700px; z-index: 3;
}
.eyebrow {
  display: inline-flex; align-items: center; gap: 10px;
  font-family: "Consolas", monospace; font-size: 16px; font-weight: 700;
  letter-spacing: 3px; color: #4ff3ff;
  padding: 9px 16px; border-radius: 999px;
  border: 1px solid rgba(79, 243, 255, .35); background: rgba(79, 243, 255, .08);
}
.dot { width: 8px; height: 8px; border-radius: 50%; background: #4ff3ff; box-shadow: 0 0 14px #4ff3ff; }
h1 { margin: 34px 0 12px; font-size: 96px; font-weight: 900; letter-spacing: 4px; line-height: 1.05; text-shadow: 0 10px 40px rgba(0,0,0,.65); }
h1 em { font-style: normal; color: #4ff3ff; text-shadow: 0 0 36px rgba(79, 243, 255, .5); }
.sub { font-size: 30px; font-weight: 600; color: #a7c6e4; letter-spacing: 2px; }
.desc { margin-top: 22px; font-size: 18px; line-height: 1.7; color: #8aa2bd; max-width: 620px; }
.badges { margin-top: 34px; display: flex; gap: 12px; }
.badge {
  font-size: 15px; font-weight: 700; padding: 9px 16px; border-radius: 9px;
  border: 1px solid rgba(95, 232, 255, .28); background: rgba(9, 20, 42, .72); color: #c9e9ff;
}
.badge.primary {
  border-color: rgba(79, 243, 255, .85);
  background: linear-gradient(135deg, #62f4ff, #35b9f5); color: #03101f;
}
.right { position: absolute; right: 60px; top: 68px; width: 360px; height: 494px; z-index: 2; }
.bullet { position: absolute; width: 7px; height: 7px; border-radius: 50%; background: #ff6a9c; box-shadow: 0 0 14px #ff4fd8, 0 0 4px #fff; }
.hud {
  position: absolute; left: 74px; bottom: 52px; z-index: 3;
  font-family: "Consolas", monospace; font-size: 14px; letter-spacing: 2px; color: #5f7896;
}
</style></head><body>
<div class="stars"></div><div class="arc"></div><div class="frame"></div>
<div class="content">
  <div class="eyebrow"><span class="dot"></span>KARMAN BREACH // 100 KM ABOVE EARTH</div>
  <h1>卡门线<em>突围</em></h1>
  <div class="sub">穿越大气层，冲破最后一道防线</div>
  <div class="desc">从地表一路战至深空的纵版弹幕射击游戏 · 长局多幕 · 动态 AI 导演 · AI 副驾 · 18 张强化卡</div>
  <div class="badges">
    <span class="badge primary">免费开玩</span>
    <span class="badge">桌面 / 手机自适应</span>
    <span class="badge">PWA 离线可玩</span>
  </div>
</div>
<div class="right">
  <svg width="360" height="494" viewBox="0 0 360 494" fill="none">
    <ellipse cx="180" cy="205" rx="165" ry="70" stroke="#4ff3ff" stroke-opacity=".55" stroke-width="2"/>
    <ellipse cx="180" cy="205" rx="190" ry="88" stroke="#a78bfa" stroke-opacity=".35" stroke-width="1.5"/>
    <circle cx="180" cy="205" r="112" fill="#4ff3ff" fill-opacity=".05"/>
    <g fill="#ff6a9c">
      <circle cx="60" cy="70" r="4"/><circle cx="120" cy="115" r="4"/><circle cx="185" cy="62" r="4"/>
      <circle cx="250" cy="120" r="4"/><circle cx="310" cy="80" r="4"/><circle cx="85" cy="175" r="4"/>
      <circle cx="285" cy="195" r="4"/><circle cx="145" cy="150" r="4"/><circle cx="220" cy="165" r="4"/>
      <circle cx="65" cy="255" r="4"/><circle cx="300" cy="270" r="4"/><circle cx="110" cy="290" r="4"/>
    </g>
    <g stroke="#4ff3ff" stroke-width="2" stroke-opacity=".5">
      <line x1="180" y1="320" x2="180" y2="410"/>
      <line x1="155" y1="330" x2="130" y2="400"/>
      <line x1="205" y1="330" x2="230" y2="400"/>
    </g>
    <path d="M180 246 244 390 180 365 116 390Z" fill="#4ff3ff" fill-opacity=".94" stroke="#dff8ff" stroke-width="2"/>
    <path d="M180 246 180 365 116 390Z" fill="#a78bfa" fill-opacity=".72"/>
    <path d="M180 365 193 430 180 415 167 430Z" fill="#ffd76a"/>
    <circle cx="180" cy="325" r="9" fill="#ffffff"/>
  </svg>
</div>
<div class="hud">ALT 100.0 KM · ACT 01 · AI COPILOT READY</div>
</body></html>`;

const browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  await page.setContent(html, { waitUntil: 'load' });
  const out = path.resolve('public/share-og.png');
  await page.screenshot({ path: out, type: 'png' });
  console.log(`Generated ${out}`);
} finally {
  await browser.close();
}
