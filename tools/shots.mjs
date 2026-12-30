// Screenshots of the built game. Usage: node tools/shots.mjs <outDir>
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require('/opt/node22/lib/node_modules/playwright')); }
const out = process.argv[2] || '.';
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && errors.push(m.text()));
await page.goto('file://' + new URL('../dist/index.html', import.meta.url).pathname);
await page.waitForFunction(() => window.__game, null, { timeout: 90000 });
await page.waitForTimeout(6000);
await page.screenshot({ path: `${out}/menu.png` });
await page.click('#go');
await page.waitForFunction(() => window.__game.state.mode === 'race', null, { timeout: 120000 });
await page.keyboard.down('w');
await page.waitForFunction(() => window.__game.state.time > 3, null, { timeout: 240000 });
await page.screenshot({ path: `${out}/race.png` });
await page.keyboard.down('Shift');
await page.waitForFunction(() => window.__game.state.time > 5, null, { timeout: 240000 });
await page.screenshot({ path: `${out}/wheelie.png` });
console.log([...new Set(errors)].slice(0, 15).join('\n') || 'no errors');
await browser.close();
