/**
 * Generates the PWA / iOS home-screen icons procedurally (no external assets).
 * Usage: node scripts/generate-pwa-icons.mjs
 * Requires a local Chrome/Edge (uses the project's playwright-core devDependency).
 */
import { chromium } from 'playwright-core';
import { mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';

const candidates = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter(Boolean);
const executablePath = candidates.find((p) => existsSync(p));
if (!executablePath) {
  console.error('No Chrome/Edge executable found. Set CHROME_PATH and retry.');
  process.exit(1);
}

const outDir = path.resolve('public');
await mkdir(outDir, { recursive: true });

const browser = await chromium.launch({ executablePath, headless: true });
const page = await browser.newPage();

async function renderIcon(size, scale) {
  const dataUrl = await page.evaluate(({ size, scale }) => {
    const cv = document.createElement('canvas');
    cv.width = size;
    cv.height = size;
    const ctx = cv.getContext('2d');
    if (!ctx) throw new Error('2d context unavailable');
    const s = size / 512;
    const TAU = Math.PI * 2;

    const draw = () => {
      // ---- deep-space backdrop (full bleed) ----
      const bg = ctx.createLinearGradient(0, 0, 0, size);
      bg.addColorStop(0, '#071228');
      bg.addColorStop(0.5, '#040a1c');
      bg.addColorStop(1, '#02030c');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, size, size);

      const glow = ctx.createRadialGradient(size * 0.5, size * 0.42, 0, size * 0.5, size * 0.42, size * 0.62);
      glow.addColorStop(0, 'rgba(79,243,255,0.26)');
      glow.addColorStop(0.55, 'rgba(80,96,255,0.10)');
      glow.addColorStop(1, 'rgba(2,3,12,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, size, size);

      // deterministic star dust
      let seed = 1337;
      const rand = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
      };
      for (let i = 0; i < 70; i++) {
        const x = rand() * 512;
        const y = rand() * 512;
        const r = 0.6 + rand() * 1.6;
        ctx.fillStyle = `rgba(${rand() > 0.5 ? '200,235,255' : '255,255,255'},${0.18 + rand() * 0.45})`;
        ctx.beginPath();
        ctx.arc(x * s, y * s, r * s, 0, TAU);
        ctx.fill();
      }

      // ---- artwork (scaled around the centre for safe-zone variants) ----
      ctx.save();
      ctx.translate(size / 2, size / 2);
      ctx.scale(s * scale, s * scale);
      ctx.translate(-256, -256);

      // orbit ring behind the fighter
      ctx.save();
      ctx.translate(256, 282);
      ctx.rotate(-0.34);
      ctx.strokeStyle = 'rgba(79,243,255,0.55)';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.ellipse(0, 0, 196, 70, 0, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([14, 16]);
      ctx.strokeStyle = 'rgba(167,139,250,0.5)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(0, 0, 222, 86, 0, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
      // bright node on the ring
      ctx.fillStyle = '#ffffff';
      ctx.shadowColor = '#5fe8ff';
      ctx.shadowBlur = 16;
      ctx.beginPath();
      ctx.arc(-196, 0, 6, 0, TAU);
      ctx.fill();
      ctx.restore();

      // wing glow
      ctx.save();
      ctx.shadowColor = '#5fe8ff';
      ctx.shadowBlur = 30;

      // outer wings (violet → cyan)
      const wingGrad = ctx.createLinearGradient(90, 300, 240, 400);
      wingGrad.addColorStop(0, '#a78bfa');
      wingGrad.addColorStop(0.5, '#4f7dff');
      wingGrad.addColorStop(1, '#4ff3ff');
      ctx.fillStyle = wingGrad;
      ctx.beginPath();
      ctx.moveTo(222, 238);
      ctx.lineTo(92, 316);
      ctx.lineTo(120, 388);
      ctx.lineTo(216, 350);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(290, 238);
      ctx.lineTo(420, 316);
      ctx.lineTo(392, 388);
      ctx.lineTo(296, 350);
      ctx.closePath();
      ctx.fill();

      // tail fins
      ctx.fillStyle = '#3b6fd6';
      ctx.beginPath();
      ctx.moveTo(208, 352);
      ctx.lineTo(164, 430);
      ctx.lineTo(220, 402);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(304, 352);
      ctx.lineTo(348, 430);
      ctx.lineTo(292, 402);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // engine flames
      ctx.save();
      ctx.shadowColor = '#ffc857';
      ctx.shadowBlur = 22;
      const flame = ctx.createLinearGradient(0, 388, 0, 458);
      flame.addColorStop(0, '#fff6d8');
      flame.addColorStop(0.45, '#ffd76a');
      flame.addColorStop(1, 'rgba(255,138,60,0)');
      ctx.fillStyle = flame;
      ctx.beginPath();
      ctx.moveTo(232, 388);
      ctx.lineTo(244, 456);
      ctx.lineTo(256, 408);
      ctx.lineTo(268, 456);
      ctx.lineTo(280, 388);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // main fuselage
      ctx.save();
      ctx.shadowColor = '#5fe8ff';
      ctx.shadowBlur = 24;
      const hull = ctx.createLinearGradient(180, 80, 330, 400);
      hull.addColorStop(0, '#ffffff');
      hull.addColorStop(0.35, '#c9f4ff');
      hull.addColorStop(0.72, '#6fd0f2');
      hull.addColorStop(1, '#25558f');
      ctx.fillStyle = hull;
      ctx.beginPath();
      ctx.moveTo(256, 62);
      ctx.lineTo(294, 186);
      ctx.lineTo(316, 318);
      ctx.lineTo(288, 392);
      ctx.lineTo(256, 356);
      ctx.lineTo(224, 392);
      ctx.lineTo(196, 318);
      ctx.lineTo(218, 186);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(240,252,255,0.85)';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.restore();

      // centre spine + panel lines
      ctx.strokeStyle = 'rgba(255,255,255,0.82)';
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(256, 112);
      ctx.lineTo(256, 336);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(10,40,80,0.45)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(232, 208);
      ctx.lineTo(280, 208);
      ctx.moveTo(226, 304);
      ctx.lineTo(286, 304);
      ctx.stroke();

      // cockpit
      ctx.save();
      ctx.shadowColor = '#4ff3ff';
      ctx.shadowBlur = 18;
      const cock = ctx.createRadialGradient(248, 216, 2, 256, 234, 34);
      cock.addColorStop(0, '#ffffff');
      cock.addColorStop(0.45, '#7ef5ff');
      cock.addColorStop(1, '#123c86');
      ctx.fillStyle = cock;
      ctx.beginPath();
      ctx.ellipse(256, 232, 18, 34, 0, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();

      // wing accent strips
      ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      ctx.lineWidth = 3.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(204, 268);
      ctx.lineTo(120, 318);
      ctx.moveTo(308, 268);
      ctx.lineTo(392, 318);
      ctx.stroke();

      ctx.restore(); // artwork

      // subtle inner vignette (keeps edges deep-space dark for rounded masks)
      const vig = ctx.createRadialGradient(size / 2, size / 2, size * 0.34, size / 2, size / 2, size * 0.72);
      vig.addColorStop(0, 'rgba(0,0,0,0)');
      vig.addColorStop(1, 'rgba(1,2,8,0.55)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, size, size);
    };

    draw();
    return cv.toDataURL('image/png');
  }, { size, scale });
  return Buffer.from(dataUrl.split(',')[1], 'base64');
}

const jobs = [
  ['pwa-192x192.png', 192, 0.94],
  ['pwa-512x512.png', 512, 0.94],
  ['pwa-192x192-maskable.png', 192, 0.74],
  ['pwa-512x512-maskable.png', 512, 0.74],
  ['apple-touch-icon.png', 180, 0.88],
];
for (const [name, size, scale] of jobs) {
  const png = await renderIcon(size, scale);
  await writeFile(path.join(outDir, name), png);
  console.log(`generated public/${name} (${size}x${size}, ${png.length} bytes)`);
}
await browser.close();
