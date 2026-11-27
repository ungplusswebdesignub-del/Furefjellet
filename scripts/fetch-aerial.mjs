// Henter flyfoto (Esri World Imagery, WebMercator-ruter) og resampler til nøyaktig samme UTM32-utsnitt som terrain.json.
// Kjør: node scripts/fetch-aerial.mjs  -> public/models/ortofoto.webp (2048×2048, rad 0 = nord) + ortofoto.json (kilde/kreditering)
// Uten nett beholdes eksisterende fil; finnes ingen, bruker 3D-scenen de prosedyrelle terrengfargene.
import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..'), out = path.join(root, 'public/models');
const meta = JSON.parse(fs.readFileSync(path.join(out, 'terrain.json'), 'utf8'));
const PX = 2048, Z = 17, TILE = 256, URL = (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;

// ---- UTM32 (EUREF89 ≈ WGS84) <-> geografiske koordinater, Snyder (USGS PP 1395) ----
const a = 6378137, f = 1 / 298.257223563, e2 = f * (2 - f), ep2 = e2 / (1 - e2), k0 = 0.9996, lon0 = 9 * Math.PI / 180;
const Mf = p => a * ((1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256) * p - (3 * e2 / 8 + 3 * e2 ** 2 / 32 + 45 * e2 ** 3 / 1024) * Math.sin(2 * p) + (15 * e2 ** 2 / 256 + 45 * e2 ** 3 / 1024) * Math.sin(4 * p) - (35 * e2 ** 3 / 3072) * Math.sin(6 * p));
function toLatLon(E, N) {
  const x = E - 500000, mu = N / k0 / (a * (1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256)), e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
  const p1 = mu + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * Math.sin(2 * mu) + (21 * e1 ** 2 / 16 - 55 * e1 ** 4 / 32) * Math.sin(4 * mu) + (151 * e1 ** 3 / 96) * Math.sin(6 * mu) + (1097 * e1 ** 4 / 512) * Math.sin(8 * mu);
  const s = Math.sin(p1), c = Math.cos(p1), t = Math.tan(p1), C1 = ep2 * c * c, T1 = t * t, N1 = a / Math.sqrt(1 - e2 * s * s), R1 = a * (1 - e2) / (1 - e2 * s * s) ** 1.5, D = x / (N1 * k0);
  const lat = p1 - (N1 * t / R1) * (D * D / 2 - (5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * ep2) * D ** 4 / 24 + (61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * ep2 - 3 * C1 * C1) * D ** 6 / 720);
  const lon = lon0 + (D - (1 + 2 * T1 + C1) * D ** 3 / 6 + (5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * ep2 + 24 * T1 * T1) * D ** 5 / 120) / c;
  return [lat, lon];
}
function toUTM(lat, lon) {
  const s = Math.sin(lat), c = Math.cos(lat), t = Math.tan(lat), N = a / Math.sqrt(1 - e2 * s * s), T = t * t, C = ep2 * c * c, A = c * (lon - lon0);
  return [k0 * N * (A + (1 - T + C) * A ** 3 / 6 + (5 - 18 * T + T * T + 72 * C - 58 * ep2) * A ** 5 / 120) + 500000,
    k0 * (Mf(lat) + N * t * (A * A / 2 + (5 - T + 9 * C + 4 * C * C) * A ** 4 / 24 + (61 - 58 * T + T * T + 600 * C - 330 * ep2) * A ** 6 / 720))];
}
// selvtest: toppen av Furefjellet tur-retur, og at den havner på Frekhaug-kanten (~60,5° N, ~5,2° Ø)
{
  const [la, lo] = toLatLon(meta.peak.e, meta.peak.n), [E, N] = toUTM(la, lo), deg = 180 / Math.PI;
  if (Math.hypot(E - meta.peak.e, N - meta.peak.n) > 0.05 || Math.abs(la * deg - 60.5) > 0.2 || Math.abs(lo * deg - 5.25) > 0.3) throw new Error(`UTM-omregning feil: ${la * deg}, ${lo * deg}`);
  console.log(`toppen: ${(la * deg).toFixed(5)}° N, ${(lo * deg).toFixed(5)}° Ø (tur-retur ${Math.hypot(E - meta.peak.e, N - meta.peak.n).toFixed(4)} m)`);
}
const merc = (lat, lon) => { const n = TILE * 2 ** Z; return [(lon * 180 / Math.PI + 180) / 360 * n, (1 - Math.log(Math.tan(lat) + 1 / Math.cos(lat)) / Math.PI) / 2 * n]; };

// ---- hent rutene som dekker utsnittet ----
const { e: e0, n: n0 } = meta.origin, S = meta.size;
const corners = [[e0, n0], [e0 + S, n0], [e0, n0 + S], [e0 + S, n0 + S]].map(([E, N]) => merc(...toLatLon(E, N)));
const tx0 = Math.floor(Math.min(...corners.map(c => c[0])) / TILE) - 1, tx1 = Math.floor(Math.max(...corners.map(c => c[0])) / TILE) + 1;
const ty0 = Math.floor(Math.min(...corners.map(c => c[1])) / TILE) - 1, ty1 = Math.floor(Math.max(...corners.map(c => c[1])) / TILE) + 1;
const cols = tx1 - tx0 + 1, rows = ty1 - ty0 + 1, MW = cols * TILE, MH = rows * TILE;
console.log(`henter ${cols * rows} ruter (zoom ${Z})`);
const jobs = []; for (let y = ty0; y <= ty1; y++) for (let x = tx0; x <= tx1; x++) jobs.push([x, y]);
const tiles = [];
try {
  for (let i = 0; i < jobs.length; i += 6) await Promise.all(jobs.slice(i, i + 6).map(async ([x, y]) => {
    const r = await fetch(URL(Z, x, y), { headers: { 'User-Agent': 'terrain-model-build/1.0' }, signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(`rute ${x},${y}: HTTP ${r.status}`);
    tiles.push({ input: await sharp(Buffer.from(await r.arrayBuffer())).resize(TILE, TILE).removeAlpha().toBuffer(), left: (x - tx0) * TILE, top: (y - ty0) * TILE });
  }));
} catch (err) {
  console.warn('Fikk ikke hentet flyfoto (' + err.message + '). Beholder eksisterende fil / prosedyrelle farger.');
  process.exit(0);
}
const mosaic = await sharp({ create: { width: MW, height: MH, channels: 3, background: '#000' } }).composite(tiles).removeAlpha().raw().toBuffer(); // composite gir RGBA; vi leser 3 kanaler

// ---- resampling: hver utpiksel (UTM) -> lat/lon -> WebMercator -> bilineært oppslag ----
const img = Buffer.alloc(PX * PX * 3), ox = tx0 * TILE, oy = ty0 * TILE;
for (let j = 0; j < PX; j++) for (let i = 0; i < PX; i++) {
  const [mx, my] = merc(...toLatLon(e0 + (i + 0.5) / PX * S, n0 + S - (j + 0.5) / PX * S));
  const fx = mx - ox - 0.5, fy = my - oy - 0.5, x0 = Math.max(0, Math.min(MW - 2, fx | 0)), y0 = Math.max(0, Math.min(MH - 2, fy | 0)), u = fx - x0, v = fy - y0;
  for (let ch = 0; ch < 3; ch++) {
    const p = (yy, xx) => mosaic[(yy * MW + xx) * 3 + ch];
    img[(j * PX + i) * 3 + ch] = (p(y0, x0) * (1 - u) + p(y0, x0 + 1) * u) * (1 - v) + (p(y0 + 1, x0) * (1 - u) + p(y0 + 1, x0 + 1) * u) * v;
  }
}
await sharp(img, { raw: { width: PX, height: PX, channels: 3 } }).webp({ quality: 86 }).toFile(path.join(out, 'ortofoto.webp'));
fs.writeFileSync(path.join(out, 'ortofoto.json'), JSON.stringify({ source: 'Esri World Imagery', attribution: 'Flyfoto: Esri, Maxar, Earthstar Geographics', zoom: Z, crs: meta.crs, origin: meta.origin, size: S, width: PX, height: PX, rowOrder: 'nord først' }, null, 2));
console.log(`ortofoto.webp ${PX}×${PX} skrevet (${(fs.statSync(path.join(out, 'ortofoto.webp')).size / 1024 | 0)} kB)`);
