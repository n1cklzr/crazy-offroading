// Screenshots of the built game. Usage: node tools/shots.mjs <outDir> [webgpu|webgl] [menu|race|phone|close]
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require('/opt/node22/lib/node_modules/playwright')); }
const [out = '.', api = 'webgl', scene = 'menu'] = process.argv.slice(2);
// WebGPU only works headed here: run with `xvfb-run -a node tools/shots.mjs <dir> webgpu`
const webgpu = api === 'webgpu', phone = scene === 'phone';
const args = webgpu ? ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
const browser = await chromium.launch({ headless: !webgpu, args: [...args, '--ignore-gpu-blocklist'] });
const page = await browser.newPage(phone ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } : { viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.stack.slice(0, 400)));
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !m.text().includes('GPU stall') && errors.push(m.text().slice(0, 300)));
await page.addInitScript((r) => localStorage.setItem('offroad-beasts.settings', JSON.stringify({ preset: 'medium', scenery: 0.35, renderer: r })), webgpu ? 'auto' : 'webgl');
// file:// is not a secure context for WebGPU everywhere, so serve from localhost
const html = readFileSync(new URL('../dist/index.html', import.meta.url));
const server = createServer((_, res) => res.writeHead(200, { 'content-type': 'text/html' }).end(html)).listen(0);
await page.goto(`http://localhost:${server.address().port}/`);
const shot = (name) => page.screenshot({ path: `${out}/${api}-${scene}-${name}.png`, timeout: 60000 });
const race = async (key) => {
  await page.evaluate((k) => { window.__game.choose(k); window.__game.start(); window.__game.state.countdown = 0.1; }, key);
  await page.waitForFunction(() => window.__game.state.mode === 'race', null, { timeout: 60000 });
};
try {
  await page.waitForFunction(() => window.__game, null, { timeout: 60000 });
  console.log('renderer:', await page.textContent('#gpu'));
  if (scene === 'menu') {
    for (const key of ['light', 'hyper', 'ultra']) { await page.waitForTimeout(1500); await shot(key); await page.click('#next'); }
    await page.click('#open-settings'); await page.waitForTimeout(400); await shot('settings'); await page.click('#settings-back');
    await page.click('#open-controls'); await page.waitForTimeout(400); await shot('controls'); await page.click('#controls-back');
  } else if (phone) {
    await page.waitForTimeout(1500); await shot('menu');
    await page.tap('#open-controls'); await page.waitForTimeout(400); await shot('controls'); await page.tap('#controls-back');
    await page.tap('#go'); await page.waitForTimeout(2500); await shot('race');
    await page.tap('#pause-button'); await page.waitForTimeout(400); await shot('pause');
  } else {
    await race(process.argv[5] || 'ultra');
    await page.keyboard.down('w');
    await page.waitForFunction(() => window.__game.state.time > 2.5, null, { timeout: 60000 });
    await shot('race');
  }
} catch (e) { console.log(e.message.split('\n')[0]); }
console.log([...new Set(errors)].slice(0, 8).join('\n') || 'no errors');
await browser.close();
server.close();
