// Screenshots of the built game. Usage: node tools/shots.mjs <outDir> [webgpu|webgl] [menu|race|phone] [bike]
// PRESET=high picks the quality, AT=0.17 starts the race that far round the lap, SIZE=1280x720 the window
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
const [width, height] = (process.env.SIZE || '1280x720').split('x').map(Number);
const browser = await chromium.launch({ headless: !webgpu, args: [...args, '--ignore-gpu-blocklist'] });
const page = await browser.newPage(phone ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } : { viewport: { width, height } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.stack.slice(0, 400)));
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !m.text().includes('GPU stall') && errors.push(m.text().slice(0, 300)));
await page.addInitScript(({ renderer, preset }) => localStorage.setItem('offroad-beasts.settings', JSON.stringify({ preset, ...(preset === 'medium' ? { scenery: 0.35 } : {}), autoRes: false, renderer })), { renderer: webgpu ? 'auto' : 'webgl', preset: process.env.PRESET || 'medium' });
// file:// is not a secure context for WebGPU everywhere, so serve from localhost
const html = readFileSync(new URL('../index.html', import.meta.url));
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
    if (process.env.AT) await page.evaluate((at) => {
      const g = window.__game, s = at * g.world.length;
      g.player.reset(s);
      g.player.vel.copy(g.world.pointAt(s).tan).multiplyScalar(13);
      Object.assign(g.state, { s, total: s });
      g.snapCamera();
    }, Number(process.env.AT));
    await page.keyboard.down('w');
    await page.waitForFunction((t) => window.__game.state.time > t, Number(process.env.FOR || 2.5), { timeout: 60000 });
    await shot(process.env.AT ? `race-${process.env.AT}` : 'race');
  }
} catch (e) { console.log(e.message.split('\n')[0]); }
console.log([...new Set(errors)].slice(0, 8).join('\n') || 'no errors');
await browser.close();
server.close();
