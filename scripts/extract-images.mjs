// Engangsskript: plukker ut og optimaliserer bilder fra presentasjonen (.pptx) og illustrasjonsheftet (.pdf) i _underlag/.
// Kjør: node scripts/extract-images.mjs   -> public/images/{hero,gallery,houses}/*.webp
// Utvalget er gjort ved å se på alle bildene. Avisklipp, logoer, ikoner, tegneseriefigurer og bilder med uklare rettigheter er utelatt.
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { createCanvas } from '@napi-rs/canvas';
import sharp from 'sharp';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..'), U = path.join(root, '_underlag'), pub = path.join(root, 'public/images');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'furefjellet-'));
execFileSync('tar', ['-xf', path.join(U, 'Presentasjon av områdeplan Dalstø Mjåtveitstø_Furefjellet AS_260311.pptx'), '-C', tmp, 'ppt/media']); // .pptx er en zip
const media = f => path.join(tmp, 'ppt/media', f);

// [kildefil i pptx, mål, rotasjon] – tre bilder ligger opp-ned (180°) i presentasjonen
const PPTX = [
  ['image14.jpeg', 'gallery/utsikt-kveld.webp', 180], ['image33.jpeg', 'gallery/gardseng.webp', 180], ['image37.jpeg', 'houses/bh-gardsdrift.webp', 180],
  ['image15.jpeg', 'gallery/klyngetun-referanse.webp'], ['image35.jpeg', 'gallery/torvhuset.webp'], ['image16.jpg', 'gallery/uteskole-skog.webp'],
  ['image32.jpeg', 'houses/b3-flyperspektiv.webp'], ['image26.png', 'houses/b1-illustrasjonsplan.webp'], ['image23.jpeg', 'houses/b1-gatelop.webp'], ['image24.jpeg', 'houses/b1-tun.webp'],
  ['image27.png', 'houses/b2-illustrasjonsplan.webp'], ['image28.png', 'houses/b2-enebolig-skrent.webp'], ['image29.png', 'houses/b2-enebolig-skog.webp'],
  ['image31.png', 'houses/b3-illustrasjonsplan.webp'], ['image18.png', 'houses/b4-illustrasjonsplan.webp'],
  ['image39.jpeg', 'houses/bh-uteliv.webp'], ['image40.jpeg', 'houses/bh-overbygd-gate.webp'], ['image38.jpeg', 'houses/bh-gardshage.webp'],
  ['image45.jpeg', 'houses/bt-landskap.webp'], ['image17.jpeg', 'houses/bt-atrium.webp']
];
// [side i illustrasjonsheftet, mål, utsnitt x0 y0 x1 y1 (andel av siden)]
const PDF = [
  [1, 'hero/utsikt-furefjellet.webp', [0, 0.1, 1, 0.75]], [9, 'houses/b3-leilighetsbygg-ac.webp', [0.31, 0.134, 0.985, 0.657]], [10, 'houses/b3-leilighetsbygg-de.webp', [0.31, 0.134, 0.98, 0.676]],
  [11, 'houses/b3-rekkehus.webp', [0.31, 0.134, 0.985, 0.69]], [16, 'houses/b4-eksempel-1.webp', [0.34, 0.13, 0.72, 0.43]], [16, 'houses/b4-eksempel-2.webp', [0.34, 0.44, 0.72, 0.77]],
  [18, 'houses/bh-situasjonsplan.webp', [0.23, 0.11, 0.745, 0.77]]
];
const save = async (img, to, max = 1800) => { fs.mkdirSync(path.dirname(path.join(pub, to)), { recursive: true }); const i = await img.resize({ width: max, height: max, fit: 'inside', withoutEnlargement: true }).webp({ quality: 80 }).toFile(path.join(pub, to)); console.log(to.padEnd(38), i.width + '×' + i.height, (i.size / 1024 | 0) + ' kB'); };

for (const [f, to, rot] of PPTX) { let img = sharp(media(f)).flatten({ background: '#ffffff' }); if (rot) img = img.rotate(rot); await save(img, to); }
const doc = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(path.join(U, 'Illustrasjonshefte Furefjellet, 27.03.2026.pdf'))), verbosity: 0 }).promise;
for (const [p, to, [x0, y0, x1, y1]] of PDF) {
  const page = await doc.getPage(p), vp = page.getViewport({ scale: 4000 / page.getViewport({ scale: 1 }).width });
  const c = createCanvas(vp.width, vp.height), ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, vp.width, vp.height);
  await page.render({ canvasContext: ctx, viewport: vp }).promise;
  const left = Math.round(x0 * vp.width), top = Math.round(y0 * vp.height);
  await save(sharp(c.toBuffer('image/png')).extract({ left, top, width: Math.round(x1 * vp.width) - left, height: Math.round(y1 * vp.height) - top }), to, 2200);
}
fs.rmSync(tmp, { recursive: true, force: true });

// Offisielle plandokumenter med ryddige navn (lenkes fra «Utvikling og kontakt»)
fs.mkdirSync(path.join(root, 'public/docs'), { recursive: true });
[['17018 Furefjellet Plankart.pdf', 'plankart-2026.pdf'], ['Illustrasjonshefte Furefjellet, 27.03.2026.pdf', 'illustrasjonshefte-2026.pdf']]
  .forEach(([from, to]) => { fs.copyFileSync(path.join(U, from), path.join(root, 'public/docs', to)); console.log('docs/' + to); });
