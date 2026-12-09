// Engangsskript: terrengunderlag for 3D-modellen. Kjør: node scripts/build-terrain.mjs  (råfilene i _underlag/ er ikke i git)
//  1. Plankartet (PDF) georefereres via rutenettet og lagres som drapering: public/models/plankart.webp
//  2. Kartverket DTM (Meland 5pkt 2015, 0,25 m, EUREF89 UTM32) sys sammen til ett 16-bit høydekart: public/models/terrain.png + terrain.json
//  3. Utenfor laserdekningen estimeres terrenget fra plankartets kotehøyder; sjø (hvitt uten koter i plankartet) settes til 0 moh.
import { fromFile } from 'geotiff';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { createCanvas } from '@napi-rs/canvas';
import sharp from 'sharp';
import zlib from 'node:zlib';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..'), U = path.join(root, '_underlag');
const dir = path.join(U, 'Hoydata furufjellet/Meland 5pkt 2015/data/dtm'), out = path.join(root, 'public/models');
// Utsnitt rundt planområdet: Furefjellet i nordvest, Mjåtveitmarka i øst, Herdlefjorden i sør
const AREA = { e0: 291625, n0: 6713800, size: 1000 }, RES = 2; // meter per piksel
const W = AREA.size / RES, H = W, SCALE = 500; // høyde lagres som meter * 500 (2 mm, maks 131 m)
const toPx = (e, n) => [(e - AREA.e0) / RES, (AREA.n0 + AREA.size - n) / RES];

// ---------- 1. Plankartet som georeferert bilde ----------
const PX = 2048, doc = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(path.join(U, '17018 Furefjellet Plankart.pdf'))), verbosity: 0 }).promise;
const page = await doc.getPage(1), items = (await page.getTextContent()).items;
const fit = (re, key) => { // PDF-punkt -> UTM-meter ut fra rutenettets Ø/N-tekster
  const p = items.filter(i => re.test(i.str.trim())).map(i => [i.transform[key], +i.str.trim().slice(1)]);
  if (p.length < 4) throw new Error('Fant ikke rutenettet i plankartet');
  const n = p.length, mx = p.reduce((a, q) => a + q[0], 0) / n, mv = p.reduce((a, q) => a + q[1], 0) / n; let s = 0, d = 0;
  p.forEach(([x, v]) => { s += (x - mx) * (v - mv); d += (x - mx) ** 2; }); return v => mx + (v - mv) / (s / d);
};
const pdfX = fit(/^Ø29\d{4}$/, 4), pdfY = fit(/^N671\d{4}$/, 5);
const scale = PX / (pdfX(AREA.e0 + AREA.size) - pdfX(AREA.e0)), vp = page.getViewport({ scale });
const canvas = createCanvas(PX, PX), ctx = canvas.getContext('2d');
ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, PX, PX);
await page.render({ canvasContext: ctx, viewport: vp, transform: [1, 0, 0, 1, -pdfX(AREA.e0) * scale, -(vp.height - pdfY(AREA.n0 + AREA.size) * scale)] }).promise;
const planPng = canvas.toBuffer('image/png');
await sharp(planPng).webp({ quality: 92, smartSubsample: true }).toFile(path.join(out, 'plankart.webp'));
console.log('plankart.webp', PX + '×' + PX);

// Sjø = områder i plankartet uten koter/farge, sammenhengende med kanten av utsnittet
const plan = await sharp(planPng).greyscale().resize(W, H, { kernel: 'cubic' }).raw().toBuffer(); // én verdi per terrengpiksel
const white = new Uint8Array(W * H);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { // nesten bare hvitt i 7×7 (14 m): tåler tynne rutenettlinjer, ikke tette koter
  let w = 0; for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) { const xx = Math.min(W - 1, Math.max(0, x + dx)), yy = Math.min(H - 1, Math.max(0, y + dy)); if (plan[yy * W + xx] >= 238) w++; }
  white[y * W + x] = w >= 44;
}
const sea = new Uint8Array(W * H), queue = [];
for (let k = 0; k < W; k++) for (const i of [k, (H - 1) * W + k, k * W, k * W + W - 1]) if (white[i] && !sea[i]) { sea[i] = 1; queue.push(i); }
while (queue.length) { const i = queue.pop(), x = i % W, y = (i / W) | 0; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const xx = x + dx, yy = y + dy, j = yy * W + xx; if (xx >= 0 && yy >= 0 && xx < W && yy < H && white[j] && !sea[j]) { sea[j] = 1; queue.push(j); } } }

// ---------- 2. Laserdata (5 GeoTIFF-ruter + .tfw), avgrenset av klippefilen (.sos) ----------
const heights = new Float32Array(W * H).fill(NaN);
const tiles = fs.readdirSync(dir).filter(f => f.endsWith('-dtm.tif'));
if (tiles.length < 5) throw new Error('Fant ' + tiles.length + ' GeoTIFF-ruter, ventet minst 5'); // flere ruter i mappen tas med automatisk
// Utenfor klippefilen betyr 0 «ingen data»; innenfor er 0 havnivå
const sos = fs.readFileSync(path.join(dir, '../../metadata/Meland 5pkt 2015_Klippefil.sos'), 'utf8');
const [oN, oE] = sos.match(/ORIGO-N.\s+(\d+)\s+(\d+)/).slice(1).map(Number), unit = +sos.match(/ENHET\s+([\d.]+)/)[1];
const clip = sos.split('.FLATE')[0].split('\n').filter(l => /^\d+ \d+/.test(l)).map(l => { const [n, e] = l.split(/\s+/).map(Number); return [oE + e * unit, oN + n * unit]; });
const inside = (e, n) => { let c = false; for (let i = 0, j = clip.length - 1; i < clip.length; j = i++) { const [xi, yi] = clip[i], [xj, yj] = clip[j]; if ((yi > n) !== (yj > n) && e < (xj - xi) * (n - yi) / (yj - yi) + xi) c = !c; } return c; };
for (const f of tiles) {
  const [a, , , d, e, nn] = fs.readFileSync(path.join(dir, f.replace(/\.tif$/, '.tfw')), 'utf8').trim().split(/\s+/).map(Number); // A D B E C F
  const img = await (await fromFile(path.join(dir, f))).getImage();
  const tw = img.getWidth(), th = img.getHeight(), nodata = img.getGDALNoData();
  const e0 = e - a / 2, nTop = nn - d / 2; // hjørnet av øvre venstre piksel
  const x0 = Math.max(0, Math.round((e0 - AREA.e0) / RES)), x1 = Math.min(W, Math.round((e0 + tw * a - AREA.e0) / RES));
  const y0 = Math.max(0, Math.round((AREA.n0 + AREA.size - nTop) / RES)), y1 = Math.min(H, Math.round((AREA.n0 + AREA.size - (nTop + th * d)) / RES));
  if (x1 <= x0 || y1 <= y0) continue;
  const win = [Math.round((AREA.e0 + x0 * RES - e0) / a), Math.round((AREA.n0 + AREA.size - y0 * RES - nTop) / d), 0, 0];
  win[2] = win[0] + Math.round((x1 - x0) * RES / a); win[3] = win[1] + Math.round((y1 - y0) * RES / -d);
  const [band] = await img.readRasters({ window: win, width: x1 - x0, height: y1 - y0, resampleMethod: 'bilinear' });
  let bad = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const v = band[(y - y0) * (x1 - x0) + (x - x0)];
    if (!Number.isFinite(v) || v === nodata || v < -50 || v > 500) { bad++; continue; } // NODATA (-32767 osv.) blir hull, aldri spiker
    if (!inside(AREA.e0 + (x + 0.5) * RES, AREA.n0 + AREA.size - (y + 0.5) * RES)) continue;
    heights[y * W + x] = Math.max(0, v);
  }
  console.log(f, `${x1 - x0}×${y1 - y0} px`, bad ? bad + ' NODATA forkastet' : 'ingen NODATA');
}

// ---------- 3. Estimat utenfor laserdekningen ----------
// shortcut: B1, B2, B4, BH og B/T ligger utenfor de leverte laserrutene; terrenget der er et IDW-estimat. Legg flere Kartverket-ruter i dtm-mappen og kjør på nytt for målt terreng.
const measured = new Uint8Array(W * H); let est = 0;
heights.forEach((v, i) => { if (!Number.isNaN(v)) measured[i] = 1; else if (sea[i]) heights[i] = 0; else est++; });
const KOTER = [[292422, 6714320, 53], [292389, 6714208, 46], [292394, 6714267, 50], [292353, 6714282, 48], [292429, 6714199, 50], [292229, 6714347, 60], [292158, 6714347, 64], [292204, 6714277, 58], [292164, 6714236, 58], [292271, 6714422, 62],
  [292256, 6714537, 60], [292225, 6714442, 63], [292321, 6714540, 62], [292140, 6714269, 61], [292320, 6714325, 34], [292295, 6714303, 31], [292049, 6714277, 57], [292080, 6714313, 64], [292055, 6714379, 80], [292106, 6714339, 74],
  [292136, 6714452, 74], [292103, 6714438, 84], [292072, 6714480, 90], [292295, 6714446, 61], [292426, 6714511, 51], [292345, 6714382, 39], [292375, 6714384, 46], [292382, 6714359, 48], [292404, 6714427, 47], [292365, 6714445, 46],
  [292358, 6714415, 44], [292391, 6714488, 50], [292036, 6714338, 64], [292180, 6714329, 62], [292236, 6714390, 60], [292296, 6714525, 61], [292355, 6714541, 61]]; // «BH k+» i plankart 17018 (19.03.2026); bakken antas ca. 7 m under
const known = i => measured[i] || sea[i];
// Terrengkoter «+NN.N» i 2D-illustrasjonsplanen (07.03.2023, 1:2000, nord opp), georeferert mot byggene i delfeltarkene. De er bedre enn k−7,
// særlig i dalsidene rundt barnehagen (k−7 la sidene langs adkomstveien 7–9 m for høyt). Bare koter i estimerte piksler brukes.
const ILL = path.join(root, 'referanser/17018_2D illustrasjonsplan hele planområdet_Furefjellet_07.03.2023_A0.pdf');
if (!fs.existsSync(ILL)) throw new Error('Mangler ' + ILL);
const illItems = (await (await (await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(ILL)), verbosity: 0 }).promise).getPage(1)).getTextContent()).items;
const SPOT = illItems.filter(t => /^\+\s*\d{1,3}([.,]\d)?$/.test(t.str.trim())).map(t => [(t.transform[4] + t.width / 2) / 1.4173 + 291274, (t.transform[5] + t.transform[3] / 3) / 1.4173 + 6713501.3, +t.str.replace(/[+\s]/g, '').replace(',', '.')])
  .filter(([e, n]) => { const [x, y] = toPx(e, n).map(Math.floor); return x >= 0 && y >= 0 && x < W && y < H && !known(y * W + x); });
if (SPOT.length < 100) throw new Error('Fant bare ' + SPOT.length + ' terrengkoter i illustrasjonsplanen');
const samples = KOTER.filter(([e, n]) => !SPOT.some(s => Math.hypot(s[0] - e, s[1] - n) < 30)).map(([e, n, k]) => [...toPx(e, n), k - 7, 6])
  .concat(SPOT.map(([e, n, v]) => [...toPx(e, n), v, 8]));
console.log(SPOT.length, 'terrengkoter fra illustrasjonsplanen,', samples.length - SPOT.length, 'k−7-punkter uten kote i nærheten');
for (let y = 0; y < H; y += 3) for (let x = 0; x < W; x += 3) { // kanten av målt terreng og kystlinjen
  const i = y * W + x; if (!known(i)) continue;
  let edge = false; for (const [dx, dy] of [[3, 0], [-3, 0], [0, 3], [0, -3]]) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < W && yy < H && !known(yy * W + xx)) edge = true; }
  if (edge) samples.push([x, y, heights[i], sea[i] ? 1.5 : 1]);
}
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const i = y * W + x; if (known(i)) continue;
  let s = 0, ws = 0;
  for (const [sx, sy, sh, sw] of samples) { const w = sw / ((sx - x) ** 2 + (sy - y) ** 2 + 4) ** 1.6; s += w * sh; ws += w; }
  heights[i] = Math.max(0.6, s / ws); // land holdes over sjøen
}
for (let pass = 0; pass < 6; pass++) for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; if (!known(i)) heights[i] = Math.max(0.6, (heights[i] * 4 + heights[i - 1] + heights[i + 1] + heights[i - W] + heights[i + W]) / 8); }

// ---------- 3b. Barnehagetomten (BH) og dalbunnen ned mot Mjåtveitstø ----------
// IDW-estimatet over la barnehagen i en lukket skål: byggehøydene i nabofeltene (k−7) dannet en rygg på 35–40 moh. tvers over dalen sør for tomten.
// Tegningene viser noe annet (illustrasjonsplan barnehage 07.03.2023 og snitt A–D 06.11.2018): flat tomt i to nivåer, ca. +23,9 i sør og +26,9 i nord
// (3 m trapp i den overbygde gata), parkering på +28,0, og dalbunnen fortsetter ned til elvedalen der laserdataene tar over (+12 ved N 6714110).
// Endrer bare estimerte piksler; målt terreng og sjø står urørt.
const sstep = t => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const BH_POLY = [[292318.9, 6714371.5], [292311.5, 6714353.5], [292299.8, 6714330.8], [292289.1, 6714311.2], [292275.7, 6714290.8], [292270.9, 6714282.8], [292289.4, 6714275.7], [292301.3, 6714273.1], [292313.5, 6714274.5],
  [292324.5, 6714277.5], [292329.8, 6714281.6], [292332.2, 6714285.8], [292359.5, 6714331.8], [292367.2, 6714344.8], [292367.5, 6714348], [292356.9, 6714354.3], [292329.1, 6714366.9]]; // SOSI 17018 Alt. 2, flate BH (4,93 daa)
const BH_PARK = [[292319.7, 6714390.9], [292379.1, 6714364.5], [292373.3, 6714347.6], [292319, 6714373.2]]; // parkering +28,0 (illustrasjonsplanen)
const VALLEY = [[292220, 6714110, 12], [292236, 6714172, 16.6], [292254, 6714232, 20.6], [292272, 6714284, 23.9]]; // dalbunn: målt elvedal -> nedre platå
// Nivå i gatas ramme (q langs den overbygde gata, retning 23°; p på tvers mot sørøst). Trappen i gata ligger ved q 33–36 (snitt B-B);
// på sørøstsiden står k+33,2 og k+33,7 på nedre nivå, så trinnet der ligger lenger nord (q 44–47, snitt C-C).
const bhLevel = (e, n) => {
  const de = e - 292302.6, dn = n - 6714303.2, q = 0.3907 * de + 0.9205 * dn, p = 0.9205 * de - 0.3907 * dn;
  return 23.9 + 3 * Math.min(sstep((q - 33) / 3.5), Math.max(sstep((q - 44) / 3), 1 - sstep((p - 4) / 3)));
};
const inPoly = (P, e, n) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > n) !== (P[j][1] > n) && e < (P[j][0] - P[i][0]) * (n - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) c = !c; return c; };
const nearest = (P, e, n, closed = true) => { // nærmeste punkt på polygonkanten/linjen: [avstand, e, n, segment, t]
  let best = [Infinity]; for (let i = 0; i < P.length - (closed ? 0 : 1); i++) {
    const [a, b] = [P[i], P[(i + 1) % P.length]], dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((e - a[0]) * dx + (n - a[1]) * dy) / (dx * dx + dy * dy)));
    const pe = a[0] + dx * t, pn = a[1] + dy * t, d = Math.hypot(e - pe, n - pn); if (d < best[0]) best = [d, pe, pn, i, t];
  } return best;
};
let bhChanged = 0;
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const i = y * W + x; if (known(i)) continue;
  const e = AREA.e0 + (x + 0.5) * RES, n = AREA.n0 + AREA.size - (y + 0.5) * RES, h0 = heights[i];
  // dalbunnen: senk (aldri hev) til en jevn bunn ca. 20 m bred med sider på ca. 1:2,4
  const [dv, , , seg, t] = nearest(VALLEY, e, n, false);
  if (dv < 80) { const hv = VALLEY[seg][2] + (VALLEY[seg + 1][2] - VALLEY[seg][2]) * t + Math.max(0, dv - 10) * 0.42; heights[i] -= (1 - sstep((dv - 35) / 40)) * Math.max(0, heights[i] - hv); }
  // tomt og parkering: helt flate; overgang til terrenget over 20 m
  let level;
  if (inPoly(BH_POLY, e, n)) level = bhLevel(e, n); else if (inPoly(BH_PARK, e, n)) level = 28;
  if (level !== undefined) heights[i] = level;
  else {
    const a = nearest(BH_POLY, e, n), b = nearest(BH_PARK, e, n), [d, pe, pn] = a[0] <= b[0] ? a : b;
    if (d < 20) heights[i] += ((a[0] <= b[0] ? bhLevel(pe, pn) : 28) - heights[i]) * (1 - sstep(d / 20)); // dalsidene stiger 8–16 m over 15–35 m som i snitt C-C og D-D
  }
  if (Math.abs(heights[i] - h0) > 0.05) bhChanged++;
}
// selvsjekk: tomten er flat i begge nivåer og ingen skål mot sør
{ const at = (e, n) => heights[Math.floor((AREA.n0 + AREA.size - n) / RES) * W + Math.floor((e - AREA.e0) / RES)];
  const chk = [[at(292300, 6714290), 23.9], [at(292335, 6714345), 26.9], [at(292345, 6714372), 28]];
  if (chk.some(([v, w]) => Math.abs(v - w) > 0.05)) throw new Error('BH-platå feil: ' + JSON.stringify(chk));
  let prev = Infinity; for (const [e, n] of [[292272, 6714284], [292254, 6714232], [292236, 6714172], [292222, 6714120]]) { const v = at(e, n); if (v > prev + 0.3) throw new Error('dalbunnen stiger mot sjøen ved ' + e + ',' + n); prev = v; }
  console.log(`BH-platå +23,9 / +26,9, parkering +28,0, dalbunn ned mot sjøen; ${bhChanged} piksler justert`); }

// ---------- Skriv ----------
let min = Infinity, max = -Infinity, maxAt = 0;
heights.forEach((v, i) => { if (!Number.isFinite(v)) throw new Error('hull igjen i piksel ' + i); if (v < min) min = v; if (v > max) { max = v; maxAt = i; } });
const raw = Buffer.alloc(H * (1 + W * 2)); // 16-bit gråtone, radfilter 0: enkel å lese i nettleseren uten bibliotek
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) raw.writeUInt16BE(Math.round(heights[y * W + x] * SCALE), y * (1 + W * 2) + 1 + x * 2);
const chunk = (type, data) => { const b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length, 0); b.write(type, 4, 'latin1'); data.copy(b, 8); b.writeUInt32BE(zlib.crc32(b.subarray(4, 8 + data.length)), 8 + data.length); return b; };
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 16; ihdr[9] = 0;
fs.writeFileSync(path.join(out, 'terrain.png'), Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]));
// maske: 255 = målt laserdata, 128 = sjø, 0 = estimert
await sharp(Buffer.from(measured.map((m, i) => m ? 255 : sea[i] ? 128 : 0)), { raw: { width: W, height: H, channels: 1 } }).png().toFile(path.join(out, 'terrain-mask.png'));
const meta = { crs: 'EUREF89 UTM32 (EPSG:25832)', source: 'Kartverket, Meland 5pkt 2015 (DTM) + plankart 17018 (19.03.2026)', origin: { e: AREA.e0, n: AREA.n0 }, size: AREA.size, resolution: RES, width: W, height: H, scale: SCALE,
  min: +min.toFixed(2), max: +max.toFixed(2), peak: { e: AREA.e0 + (maxAt % W + 0.5) * RES, n: AREA.n0 + AREA.size - (Math.floor(maxAt / W) + 0.5) * RES },
  estimatedShare: +(est / (W * H)).toFixed(3), note: 'Rad 0 er nord. terrain-mask.png: 255 målt, 128 sjø, 0 estimert fra plankartets koter.' };
fs.writeFileSync(path.join(out, 'terrain.json'), JSON.stringify(meta, null, 2));
console.log(`terrain.png ${W}×${H}, ${min.toFixed(1)}–${max.toFixed(1)} moh., topp ${meta.peak.e},${meta.peak.n}; ${(meta.estimatedShare * 100).toFixed(0)} % estimert`);

// Selvsjekk: les PNG-en tilbake slik scene.js gjør, og sammenlign toppunktet
const png = fs.readFileSync(path.join(out, 'terrain.png')), back = zlib.inflateSync(png.subarray(41, 41 + png.readUInt32BE(33)));
const row = Math.floor(maxAt / W), v = back.readUInt16BE(row * (1 + W * 2) + 1 + (maxAt % W) * 2) / SCALE;
if (back[row * (1 + W * 2)] !== 0 || Math.abs(v - max) > 0.005) throw new Error('PNG-kontroll feilet: ' + v + ' mot ' + max);
console.log('kontroll ok:', v.toFixed(2), 'moh. lest tilbake fra PNG');
