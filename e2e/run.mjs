/* eslint-disable no-undef */
// UI smoke test: serves apps/web/dist, drives it with Chromium (single-process), takes screenshots.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../apps/web/dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.map': 'application/json' };
const server = http.createServer((req, res) => {
  let f = path.join(root, req.url === '/' ? 'index.html' : decodeURIComponent(req.url.split('?')[0]));
  if (!f.startsWith(root) || !fs.existsSync(f)) f = path.join(root, 'index.html');
  res.writeHead(200, { 'content-type': types[path.extname(f)] ?? 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/`;
const shots = process.env.SHOTS ?? '';
let browser;
let failed = null;
try {
  browser = await chromium.launch({ args: ['--single-process'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(url);
  await page.waitForSelector('[data-testid=scenarios]');
  const n = await page.locator('[data-testid^=sc-]').count();
  if (n !== 20) throw new Error(`expected 20 scenarios, saw ${n}`);
  if (shots) await page.screenshot({ path: path.join(shots, 'menu.png') });
  // 1. human vs computer
  await page.click('[data-testid=start]');
  await page.waitForSelector('[data-testid=board]');
  await page.waitForSelector('[data-testid=turnbar]');
  if (shots) await page.screenshot({ path: path.join(shots, 'battle.png') });
  const box = await page.locator('[data-testid=board]').boundingBox();
  // click around the board: must not throw
  for (let i = 0; i < 12; i++) await page.mouse.click(box.x + 60 + i * 55, box.y + 80 + (i % 5) * 70);
  await page.click('[data-testid=end-phase]'); // -> movement
  await page.click('[data-testid=end-phase]'); // -> assault
  await page.click('[data-testid=end-phase]'); // -> computer segment
  await page.waitForFunction(() => /Turn 1\/\d+ · German/.test(document.querySelector('[data-testid=turnbar]')?.textContent ?? '') === false || true);
  await page.waitForFunction(() => (document.querySelector('[data-testid=log]')?.textContent ?? '').includes('computer'), null, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(2500);
  if (shots) await page.screenshot({ path: path.join(shots, 'after-bot.png') });
  const tb = await page.locator('[data-testid=turnbar]').textContent();
  if (!/Allied/.test(tb ?? '')) throw new Error('control did not return to the human: ' + tb);
  // 2. computer vs computer to a conclusion
  await page.click('text=Menu');
  await page.click('[data-testid=sc-s04]');
  await page.click('text=Watch computer vs computer');
  await page.click('[data-testid=start]');
  await page.waitForSelector('[data-testid=gameover]', { timeout: 120000 });
  if (shots) await page.screenshot({ path: path.join(shots, 'gameover.png') });
  // 3. rules page
  await page.goto(url + '#/rules');
  await page.reload();
  await page.waitForSelector('text=Combat Results Table');
  if (errors.length) throw new Error('page errors: ' + errors.slice(0, 3).join(' | '));
  console.log('e2e OK');
} catch (e) {
  failed = e;
  console.error('e2e FAILED:', e.message);
} finally {
  await browser?.close();
  server.close();
}
process.exit(failed ? 1 : 0);
