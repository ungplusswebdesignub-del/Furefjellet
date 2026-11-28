// npm test  – Playwright-test (bruker installert Edge). Krever at `npm run dev` eller `npm run preview` kjører.
// Bruk: node tests/visual.mjs [desktop|mobile|laptop] [http://localhost:5173/]
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const only = process.argv[2], base = process.argv[3] || 'http://localhost:5173/';
const out = path.join(import.meta.dirname, 'shots'); fs.mkdirSync(out, { recursive: true });
const sizes = { desktop: [1440, 900], laptop: [1000, 700], mobile: [390, 844] };
const browser = await chromium.launch({ channel: 'msedge', args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
let failed = 0;
setTimeout(() => { console.log('\nTidsavbrudd – avslutter'); browser.close().finally(() => process.exit(2)); }, 420000).unref(); // henger aldri
const check = (name, ok, info = '') => { if (!ok) failed++; console.log((ok ? '  ✓ ' : '  ✗ ') + name, info); };

for (const [mode, [width, height]] of Object.entries(sizes)) {
  if (only && only !== mode) continue;
  console.log('\n' + mode, width + '×' + height);
  const mobile = mode === 'mobile';
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile });
  const page = await ctx.newPage(), errors = [];
  page.on('console', m => { if (['error', 'warning'].includes(m.type()) && !/Tracking Prevention/.test(m.text())) errors.push(m.type() + ': ' + m.text()); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('response', r => { if (r.status() >= 400) errors.push(r.status() + ' ' + r.url()); });
  const shot = n => page.screenshot({ path: path.join(out, `${mode}-${n}.jpg`), type: 'jpeg', quality: 82 });
  const wait = ms => page.waitForTimeout(ms);
  const fps = () => page.evaluate(() => new Promise(r => { let n = 0, t = performance.now(), l = t, worst = 0; (function f(x) { if (n) worst = Math.max(worst, x - l); l = x; n++; performance.now() - t > 3000 ? r({ fps: +(n / 3).toFixed(1), worst: Math.round(worst) }) : requestAnimationFrame(f); })(t); }));
  const tab = async id => { await page.click(`.tabs a[data-chapter=${id}]`); await wait(4200); };

  const t0 = Date.now();
  await page.goto(base);
  await page.waitForFunction(() => window.__sceneReady && !document.documentElement.classList.contains('loading'), null, { timeout: 40000 });
  console.log('  lastet på', ((Date.now() - t0) / 1000).toFixed(1), 's');
  await wait(5000);
  await shot('hero');

  // Hero-tittelen skal synes gjennom lerretet: alfa 0 over «F», 1 midt i modellen
  const alpha = await page.evaluate(() => new Promise(r => requestAnimationFrame(() => {
    const c = document.getElementById('scene'), t = document.querySelector('.hero-title').getBoundingClientRect(), o = document.createElement('canvas'); o.width = innerWidth; o.height = innerHeight;
    const x = o.getContext('2d', { willReadFrequently: true }); requestAnimationFrame(() => { x.drawImage(c, 0, 0, innerWidth, innerHeight); const a = (px, py) => x.getImageData(px, py, 1, 1).data[3]; r([a(t.left + 30, t.top + t.height * 0.4), a(innerWidth * 0.6, innerHeight * 0.5)]); });
  })));
  console.log('  alfa (tittel, modell)', alpha);
  console.log('  ytelse', JSON.stringify(await fps()), 'px-tetthet', await page.evaluate(() => (document.getElementById('scene').width / innerWidth).toFixed(2)));

  // Kontinuerlig kamera: mål jevnhet mens siden ruller fra topp til bunn
  const run = fps(); await page.mouse.move(width / 2, height / 2);
  for (let i = 0; i < 26; i++) { if (mobile) await page.evaluate(() => scrollBy(0, 140)); else await page.mouse.wheel(0, 170); await wait(90); }
  console.log('  under scroll', JSON.stringify(await run)); await wait(1500); await shot('midt-i-scroll');

  await tab('kvaliteter'); await shot('kvaliteter');
  await tab('delomrader'); await shot('delomrader');
  await page.evaluate(() => document.getElementById('galleri').scrollIntoView({ block: 'center' })); await wait(2500); await shot('galleri');
  await tab('utvikling'); await shot('utvikling');
  await tab('delomrader');

  // Ingen salgsinnhold igjen (krav fra oppdragsgiver)
  const text = await page.evaluate(() => document.body.innerText);
  check('ingen pris, status eller lånekalkulator', !/mill\.|Ledig|Reservert|Finansiering|Rom & plan|kalkulator/i.test(text));
  console.log('  bilder i galleriet (merket)', await page.$$eval('.strip .shot', s => s.length + ' (' + s.filter(x => x.querySelector('.ill')).length + ')'));
  // Galleriet er et rutenett: alle bilder innenfor skjermbredden, ingen sidelengs forskyvning
  check('galleri-rutenett uten sidelengs scroll', await page.evaluate(() => { const t = document.querySelector('.strip-track'); return getComputedStyle(t).display === 'grid' && [...t.querySelectorAll('.shot')].every(s => { const r = s.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth + 1; }); }));
  // Lysboks: forrige/neste, piltaster og teller
  const nShots = await page.$$eval('.strip [data-full]', b => b.length);
  if (nShots) {
    await page.evaluate(() => document.querySelector('.strip [data-full]').scrollIntoView({ block: 'center' })); await wait(800);
    await page.evaluate(() => document.querySelector('.strip [data-full]').click()); await wait(500);
    check('lysboks åpnet', await page.evaluate(() => document.getElementById('lightbox').open), await page.textContent('#lbCount'));
    if (nShots > 1) {
      await page.keyboard.press('ArrowRight'); await wait(200);
      check('piltast → neste', (await page.textContent('#lbCount')) === `2 / ${nShots}`);
      await page.click('#lbPrev'); await wait(200);
      check('Forrige-knapp', (await page.textContent('#lbCount')) === `1 / ${nShots}`);
      await page.keyboard.press('ArrowLeft'); await wait(200);
      check('piltast ← går rundt', (await page.textContent('#lbCount')) === `${nShots} / ${nShots}`);
    }
    check('bildet passer i skjermen', await page.evaluate(() => { const r = document.querySelector('#lightbox img').getBoundingClientRect(); return r.width <= innerWidth * 0.9 + 1 && r.height <= innerHeight * 0.78 + 1; }));
    await shot('lysboks');
    await page.keyboard.press('Escape'); await wait(300);
    check('lysboks lukket', !(await page.evaluate(() => document.getElementById('lightbox').open)));
  }

  for (const id of ['B3', 'BH']) {
    await page.evaluate(i => document.querySelector(`.row[data-zone=${i}]`).scrollIntoView({ block: 'center' }), id); await wait(1500);
    await page.click(`.row[data-zone=${id}]`); await wait(3500);
    check(id + ' åpnet', (await page.textContent('#prKicker')).length > 4, await page.textContent('#prName')); await shot('omrade-' + id);
    check(id + ' skisser merket', await page.$$eval('#prShots .shot', s => s.length > 0 && s.some(x => x.querySelector('.ill'))));
    if (id === 'B3') {
      for (const l of ['gront', 'vei', 'utsikt']) { await page.click(`#layerSel [data-layer=${l}]`); await wait(l === 'utsikt' ? 5200 : 2500); await shot(`lag-${l}-${id}`); }
      console.log('  Fjordutsikt', JSON.stringify(await fps()));
      check('horisontkompass synlig', await page.evaluate(() => document.documentElement.classList.contains('horizon-on') && [...document.querySelectorAll('.hz')].some(e => e.style.visibility !== 'hidden')));
      await page.click('.mood [data-mood=night]'); await wait(2500); await shot('utsikt-natt'); await page.click('.mood [data-mood=day]');
      await page.click('#layerSel [data-layer=delomrader]'); await wait(2500);
      if (mobile && await page.evaluate(() => document.getElementById('prospect').classList.contains('min'))) { await page.click('#prMin'); await wait(1000); }
    }
    await page.click('#prClose'); await wait(2500);
  }
  check('tilbake på scrollbanen', !(await page.evaluate(() => document.documentElement.classList.contains('detail')))); await shot('etter-lukking');

  // Trinnvelger: trinn 3 (B4) -> B3 tones ned, B1 står solid
  await page.click('#exploreBtn'); await wait(1500); await page.click('#layerSel [data-layer=delomrader]'); await wait(1500);
  check('trinnvelger synlig', await page.isVisible('#phaseBar [data-phase=B4]'));
  await page.click('#phaseBar [data-phase=B4]'); await wait(3000); await shot('trinn-3');
  check('senere trinn tonet ned', await page.evaluate(() => __f.zones.B3.mats[0].opacity < 0.3 && __f.zones.B1.mats[0].opacity > 0.9));
  // Ingen verktøylinjer oppå hverandre
  const overlap = await page.evaluate(() => {
    const r = ['#exploreBtn', '#layerSel', '#phaseBar', '#sunbar', '#exploreHint', '.badge3d'].map(s => document.querySelector(s)).filter(e => getComputedStyle(e).visibility !== 'hidden' && +getComputedStyle(e).opacity > 0.5).map(e => [e.id || e.className, e.getBoundingClientRect()]);
    const out = []; for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) { const [a, A] = r[i], [b, B] = r[j]; if (A.left < B.right && B.left < A.right && A.top < B.bottom && B.top < A.bottom) out.push(a + '/' + b); } return out;
  });
  check('ingen overlappende verktøylinjer', overlap.length === 0, overlap.join(', '));
  await page.click('#phaseBar [data-phase=alle]'); await page.click('#exploreBtn'); await wait(1500);

  await page.evaluate(() => document.getElementById('compareBtn').scrollIntoView({ block: 'center' })); await wait(1500);
  await page.click('#compareBtn'); await wait(500); check('sammenlign', await page.isVisible('#cmpTable')); await page.keyboard.press('Escape');
  await page.click('#soundBtn'); check('lyd på', (await page.getAttribute('#soundBtn', 'aria-label')) === 'Lyd: På'); await page.click('#soundBtn');
  await page.click('#exploreBtn'); await wait(2500); await shot('utforsk');
  await page.click('#sunPlay'); await wait(3000); check('døgnet spilles', (await page.getAttribute('#sunPlay', 'aria-pressed')) === 'true', await page.textContent('#hourOut')); await page.click('#sunPlay');
  await page.click('#exploreBtn'); await wait(1500);
  await page.click('.mood [data-mood=night]'); await tab('oversikt'); await wait(2500); await shot('kveld');
  check('ingen horisontal scroll', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

  // Skjema uten endepunkt: ferdig utfylt e-post i stedet for at henvendelsen forsvinner
  await page.evaluate(() => document.getElementById('kontakt').scrollIntoView({ block: 'start' })); await wait(1200); await shot('kontakt');
  check('avslutning: to eksempelkort og fire footer-kolonner', await page.evaluate(() => document.querySelectorAll('#kontakt .ex-card').length === 2 && document.querySelector('.foot-grid').children.length === 4 && !!document.querySelector('.foot-bottom .ill')));
  await page.evaluate(() => document.querySelector('.footer').scrollIntoView({ block: 'end' })); await wait(800); await shot('footer');
  await page.evaluate(() => document.getElementById('contact-form').scrollIntoView({ block: 'center' })); await wait(800);
  await page.fill('#navn', 'Test Testesen'); await page.fill('#epost', 'test@example.com'); await page.fill('#melding', 'Hei');
  await page.click('#contact-form [type=submit]'); await wait(400);
  check('e-postfallback', (await page.getAttribute('#mailLink', 'href')).startsWith('mailto:') && await page.isVisible('#copyMsg'));

  // Direktelenke åpner delområdet
  await page.goto(base + '#delfelt=BH'); await page.waitForFunction(() => window.__sceneReady && !document.documentElement.classList.contains('loading'), null, { timeout: 40000 }); await wait(2500);
  check('direktelenke #delfelt=BH', (await page.textContent('#prName')).includes('barnehage'));
  check('0 konsollfeil', errors.length === 0); [...new Set(errors)].forEach(e => console.log('     ', e.slice(0, 400)));
  await ctx.close();
}
await browser.close();
console.log(failed ? `\n${failed} feil` : '\nAlt ok');
process.exit(failed ? 1 : 0);
