// Smoke test of the built game. Usage: node tools/shots.mjs <outDir> [webgpu|webgl]
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require('/opt/node22/lib/node_modules/playwright')); }
const out = process.argv[2] || '.', api = process.argv[3] || 'webgpu';
// WebGPU only works headed here: run with `xvfb-run -a node tools/shots.mjs <dir> webgpu`
const webgpu = api === 'webgpu';
const args = webgpu ? ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
const browser = await chromium.launch({ headless: !webgpu, args: [...args, '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !m.text().includes('GPU stall') && errors.push(m.text().slice(0, 300)));
await page.addInitScript(() => localStorage.setItem('offroad-beasts.settings', '{"preset":"high"}'));
// file:// is not a secure context for WebGPU everywhere, so serve from localhost
const { createServer } = await import('node:http');
const fs = await import('node:fs');
const { readFileSync } = fs;
const html = readFileSync(new URL('../dist/index.html', import.meta.url));
const server = createServer((_, res) => res.writeHead(200, { 'content-type': 'text/html' }).end(html)).listen(0);
await page.goto(`http://localhost:${server.address().port}/`);
// headless Chromium cannot screenshot a WebGPU canvas, so copy it out right after a frame is drawn
const grab = async (name) => {
  const url = await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => done(document.getElementById('view').toDataURL()))));
  const { writeFileSync } = fs;
  writeFileSync(`${out}/${api}-${name}-canvas.png`, Buffer.from(url.split(',')[1], 'base64'));
};
try {
  await page.waitForFunction(() => window.__game, null, { timeout: 120000 });
  console.log('renderer:', await page.textContent('#gpu'));
  await page.waitForTimeout(4000);
  await page.screenshot({ path: `${out}/${api}-menu.png` });
  await grab('menu');
  await page.click('[data-go="settings"]');
  await page.screenshot({ path: `${out}/${api}-settings.png` });
  await page.click('#settings-back');
  await page.click('#go');
  await page.waitForFunction(() => window.__game.state.mode === 'race', null, { timeout: 200000 });
  await page.keyboard.down('w');
  await page.waitForFunction(() => window.__game.state.time > 2.5, null, { timeout: 250000 });
  await page.screenshot({ path: `${out}/${api}-race.png` });
  await grab('race');
} catch (e) { console.log(e.message.split('\n')[0]); }
console.log([...new Set(errors)].slice(0, 12).join('\n') || 'no errors');
await browser.close();
server.close();
