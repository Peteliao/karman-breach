import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { writeFile } from 'node:fs/promises';

/** Renders all mini-boss hulls + turrets into a collage PNG for visual review. */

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
import fs from 'node:fs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const server = await preview({ preview: { port: 4176, host: '127.0.0.1', strictPort: true }, logLevel: 'error' });
  const browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 600, height: 1000 } });
  page.on('pageerror', (e) => console.error('pageerror:', e.message));
  await page.goto('http://127.0.0.1:4176/?debug=1&auto=1&mode=campaign&stage=0&preset=min15', { waitUntil: 'load' });
  const start = Date.now();
  while (Date.now() - start < 25000) {
    if (await page.evaluate(() => {
      const g = window.__karmanGame;
      return !!g && g.scene.isActive('GameScene') && g.scene.isActive('HUDScene');
    })) break;
    await sleep(120);
  }
  await sleep(1200);
  const dataUrl = await page.evaluate(() => {
    const gs = window.__karmanGame.scene.getScene('GameScene');
    const defs = window.__karmanMiniBossDefs;
    const cols = 3;
    const cellW = 200;
    const cellH = 170;
    const cv = document.createElement('canvas');
    cv.width = cols * cellW;
    cv.height = Math.ceil(defs.length / cols) * cellH;
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#05070f';
    ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.font = '10px monospace';
    defs.forEach((d, i) => {
      const cx = (i % cols) * cellW;
      const cy = Math.floor(i / cols) * cellH;
      const hull = gs.textures.get(d.texture).getSourceImage();
      const turret = gs.textures.get(d.turretTexture).getSourceImage();
      // hull centered in cell
      ctx.drawImage(hull, cx + (cellW - 180) / 2, cy + 8);
      // turret pods at the def offsets (relative to hull centre at cell centre)
      const hcx = cx + cellW / 2;
      const hcy = cy + 8 + 75;
      for (const [ox, oy] of d.partOffsets) {
        ctx.drawImage(turret, hcx + ox - 23, hcy + oy - 23);
      }
      ctx.fillStyle = '#7ef5ff';
      ctx.fillText(`${d.name}`, cx + 6, cy + cellH - 6);
      ctx.strokeStyle = 'rgba(90,140,200,0.35)';
      ctx.strokeRect(cx + 0.5, cy + 0.5, cellW - 1, cellH - 1);
    });
    return cv.toDataURL('image/png');
  });
  await writeFile('qa/mini_boss_collage.png', Buffer.from(dataUrl.split(',')[1], 'base64'));
  console.log('saved qa/mini_boss_collage.png');
  await browser.close();
  await new Promise((r) => server.httpServer.close(r));
}

main().catch((e) => {
  console.error('FATAL', e);
  process.exit(1);
});
