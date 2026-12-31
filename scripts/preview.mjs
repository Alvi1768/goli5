// Screenshots of each pitch with real Three.js, taken on CI.
import { chromium, devices } from 'playwright-core';
import fs from 'node:fs';
import { createServer } from '../server/index.js';
const app = createServer({ dataDir: '/tmp/preview-data' }), port = await app.listen(0);
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
fs.mkdirSync('shots', { recursive: true });
const errors = [];
for (const map of ['goli', 'village', 'school', 'club']) {
  const ctx = await browser.newContext({ ...devices['Pixel 7'], viewport: { width: 850, height: 390 }, deviceScaleFactor: 1 });
  await ctx.addInitScript(m => { localStorage.setItem('goli.setup', JSON.stringify({ map: m })); localStorage.setItem('goli.settings', JSON.stringify({ quality: 'medium' })); }, map);
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(map + ': ' + e.message));
  page.on('console', m => m.type() === 'error' && errors.push(map + ': ' + m.text()));
  await page.goto(`http://localhost:${port}`);
  await page.getByRole('button', { name: /^Match/ }).click({ force: true });
  await page.getByRole('button', { name: 'Kick off' }).click({ force: true });
  await page.waitForSelector('#hud:not([hidden])', { timeout: 60000 });
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `shots/${map}-kickoff.jpg`, quality: 85 });
  await page.locator('#bB').tap(); await page.waitForTimeout(6000);
  await page.screenshot({ path: `shots/${map}-play.jpg`, quality: 85 });
  await ctx.close();
}
fs.writeFileSync('shots/errors.txt', errors.join('\n') || 'none');
await browser.close(); app.close(); process.exit(0);
