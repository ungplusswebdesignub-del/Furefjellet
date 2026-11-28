// Kontrollbilder av «Fjordutsikt» ved dag, skumring og kveld. Krever at `npm run dev`/`preview` kjører.
// Bruk: node tests/fjord.mjs [http://localhost:5173/]
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const base = process.argv[2] || 'http://localhost:5173/';
const out = path.join(import.meta.dirname, 'shots'); fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = []; page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(base);
await page.waitForFunction(() => window.__sceneReady && !document.documentElement.classList.contains('loading'), null, { timeout: 40000 });
await page.waitForTimeout(3000);
await page.click('#exploreBtn'); await page.waitForTimeout(1500);
await page.click('#layerSel [data-layer=utsikt]'); await page.waitForTimeout(6000);
for (const [name, hr] of [['dag', 14], ['skumring', 20.5], ['kveld', 22.5]]) {
  await page.evaluate(h => { const r = document.getElementById('hourRange'); r.value = h; r.dispatchEvent(new Event('input', { bubbles: true })); }, hr);
  await page.waitForTimeout(2500);
  await page.screenshot({ path: path.join(out, `fjordutsikt-${name}.jpg`), type: 'jpeg', quality: 85 });
  console.log('  ✓ fjordutsikt-' + name);
}
if (errors.length) console.log('Feil:', errors);
await browser.close();
process.exit(errors.length ? 1 : 0);
