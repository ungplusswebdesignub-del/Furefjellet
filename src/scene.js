// 3D: ekte terreng (Kartverket DTM + plankart) med en stilisert volummodell av delfeltene i områdeplanen.
// Alt i modellen er illustrasjon – endelig arkitektur og boligtyper er ikke fastlåst.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { N8AOPass } from 'n8ao';
import project from './data/project.js';
import { camState } from './scroll.js';
import { loadGLB, loadHDR } from './model.js';
import { url, has } from './assets.js';

const coarse = matchMedia('(pointer: coarse)').matches;
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const canvas = document.getElementById('scene');
const signalReady = () => { window.__sceneReady = true; window.dispatchEvent(new Event('scene-ready')); };

let renderer = null;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true, powerPreference: 'high-performance' });
} catch (e) {
  document.documentElement.classList.add('no-webgl');
  signalReady();
}
if (renderer) main(renderer).catch(e => { console.error('3D kunne ikke starte:', e); document.documentElement.classList.add('no-webgl'); signalReady(); });

// 16-bit gråtone-PNG (radfilter 0) fra scripts/build-terrain.mjs -> høyder i meter
async function loadHeights(file, meta) {
  const buf = new Uint8Array(await (await fetch(url(file))).arrayBuffer()), dv = new DataView(buf.buffer), idat = [];
  for (let p = 8; p < buf.length;) { const len = dv.getUint32(p); if (String.fromCharCode(...buf.subarray(p + 4, p + 8)) === 'IDAT') idat.push(buf.subarray(p + 8, p + 8 + len)); p += 12 + len; }
  const raw = new Uint8Array(await new Response(new Blob(idat).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
  const W = meta.width, row = 1 + W * 2, h = new Float32Array(W * meta.height);
  for (let y = 0; y < meta.height; y++) {
    if (raw[y * row] !== 0) throw new Error('terrain.png må ha radfilter 0 (kjør scripts/build-terrain.mjs)');
    for (let x = 0; x < W; x++) { const o = y * row + 1 + x * 2; h[y * W + x] = ((raw[o] << 8) | raw[o + 1]) / meta.scale; }
  }
  return h;
}
const loadImage = file => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url(file); });
const pixels = (img, n) => { const c = document.createElement('canvas'); c.width = c.height = n; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, n, n); return x.getImageData(0, 0, n, n).data; };

async function main(renderer) {
  const { smoothstep, lerp, clamp } = THREE.MathUtils;
  const meta = await (await fetch(url('/models/terrain.json'))).json();
  const [heights, maskImg, planImg, orthoImg] = await Promise.all([loadHeights('/models/terrain.png', meta), loadImage('/models/terrain-mask.png'), loadImage('/models/plankart.webp'), has('/models/ortofoto.webp') ? loadImage('/models/ortofoto.webp').catch(() => null) : null]);
  const S = 44, U = S / meta.size, VY = U, BOT = -1.05; // 1 enhet ≈ 22,7 m; ekte 1:1-målestokk (høyder overdrives ikke)
  const N = meta.width, WL = 0.25 * VY; // vannflate litt over 0 moh.

  // ---------- Renderer ----------
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.debug.checkShaderErrors = false;
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap; // færre oppslag enn PCFSoft, og bruker shadow.radius (PCFSoft ignorerer den)
  renderer.shadowMap.autoUpdate = false;

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x12232a, 46, 98);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -90, 220);
  const world = new THREE.Group(); scene.add(world);

  // ---------- Koordinater ----------
  const toW = (e, n) => [(e - meta.origin.e) * U - S / 2, (meta.origin.n + meta.size - n) * U - S / 2];
  const hAt = (x, z) => { // bilineær høyde (meter) i verdenskoordinater
    const gx = clamp((x + S / 2) / S * N - 0.5, 0, N - 1.001), gy = clamp((z + S / 2) / S * N - 0.5, 0, N - 1.001), x0 = gx | 0, y0 = gy | 0, fx = gx - x0, fy = gy - y0, i = y0 * N + x0;
    return lerp(lerp(heights[i], heights[i + 1], fx), lerp(heights[i + N], heights[i + N + 1], fx), fy);
  };
  const yAt = (x, z) => hAt(x, z) * VY;
  const groundY = (x, z) => { const h = hAt(x, z); return h * VY - 0.32 * (1 - smoothstep(h, 0, 1.6)); }; // sjøbunnen senkes godt under vannflaten
  const planPx = pixels(planImg, 512), maskPx = pixels(maskImg, N);
  // Rutenett og symboler i plankartet ble tolket som lave «øyer» i sjøen: estimerte lave piksler omgitt av mye sjø settes til 0
  for (let pass = 0; pass < 3; pass++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x; if (maskPx[i * 4] > 64 || heights[i] > 3 || heights[i] === 0) continue;
    let sea = 0, tot = 0;
    for (let dy = -6; dy <= 6; dy += 2) for (let dx = -6; dx <= 6; dx += 2) { const yy = y + dy, xx = x + dx; if (yy < 0 || xx < 0 || yy >= N || xx >= N) continue; tot++; if (heights[yy * N + xx] === 0) sea++; }
    if (sea / tot > 0.3) heights[i] = 0;
  }
  const planAt = (x, z) => { const px = clamp(((x + S / 2) / S * 512) | 0, 0, 511), py = clamp(((z + S / 2) / S * 512) | 0, 0, 511), i = (py * 512 + px) * 4; return [planPx[i], planPx[i + 1], planPx[i + 2]]; };
  const isGreen = ([r, g, b]) => g > r + 18 && g > b + 10;
  
  // ---------- Lys ----------
  const hemi = new THREE.HemisphereLight(0xf3f1e8, 0x3b4a3a, 0.9); scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff0dc, 3.0); sun.castShadow = true;
  const sm = coarse ? 2048 : 3072; sun.shadow.mapSize.set(sm, sm);
  Object.assign(sun.shadow.camera, { left: -25, right: 25, top: 25, bottom: -25, near: 1, far: 110 });
  sun.shadow.bias = -0.00025; sun.shadow.normalBias = 0.015; sun.shadow.radius = 1.5;
  scene.add(sun, sun.target);

  // ---------- Terreng (500×500 høydepunkter) ----------
  const SEG = 380, tg = new THREE.PlaneGeometry(S, S, SEG, SEG).rotateX(-Math.PI / 2), tp = tg.attributes.position;
  for (let i = 0; i < tp.count; i++) tp.setY(i, groundY(tp.getX(i), tp.getZ(i)));
  tg.computeVertexNormals();
  const orthoPx = orthoImg ? pixels(orthoImg, 512) : null;
  const orthoAt = (x, z) => { if (!orthoPx) return null; const px = clamp(((x + S / 2) / S * 512) | 0, 0, 511), py = clamp(((z + S / 2) / S * 512) | 0, 0, 511), i = (py * 512 + px) * 4; return [orthoPx[i], orthoPx[i + 1], orthoPx[i + 2]]; };
  // Markslag fra flyfotoet (ellers plankartet), glattet til myke flater: skog = mørk vegetasjon, eng = lys grønn (innmark, dalbunn),
  // bart = grått/brunt (svaberg, lyng, bebygde tomter). Terskler kalibrert mot eng i dalen, kystfuruskog, toppen og Mjåtveitmarka.
  const FN = 192, forestF = new Float32Array(FN * FN), meadowF = new Float32Array(FN * FN), bareF = new Float32Array(FN * FN);
  {
    const raws = [forestF, meadowF, bareF].map(() => new Float32Array(FN * FN));
    for (let j = 0; j < FN; j++) for (let i = 0; i < FN; i++) {
      const x = (i + 0.5) / FN * S - S / 2, z = (j + 0.5) / FN * S - S / 2, o = orthoAt(x, z), k = j * FN + i;
      if (hAt(x, z) <= 2) continue;
      if (!o) { raws[0][k] = isGreen(planAt(x, z)) ? 1 : 0; continue; }
      const lum = (o[0] + o[1] + o[2]) / 3, gr = o[1] - (o[0] + o[2]) / 2;
      const meadow = gr >= 15 && lum >= 74, bare = gr < 8 && lum >= 84;
      raws[0][k] = !meadow && !bare && lum < 88 ? 1 : 0; // all mørk vegetasjon er skog, også kroner i skygge (mer blått enn grønt)
      raws[1][k] = meadow ? 1 : 0;
      raws[2][k] = bare ? 1 : 0;
    }
    raws.forEach((raw, r) => { const out = [forestF, meadowF, bareF][r]; for (let j = 0; j < FN; j++) for (let i = 0; i < FN; i++) { let s = 0, n = 0; for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) { const a = i + dx, b = j + dy; if (a < 0 || b < 0 || a >= FN || b >= FN) continue; s += raw[b * FN + a]; n++; } out[j * FN + i] = s / n; } });
  }
  const gridAt = (arr, x, z, n = N) => { const gx = clamp((x + S / 2) / S * n - 0.5, 0, n - 1.001), gy = clamp((z + S / 2) / S * n - 0.5, 0, n - 1.001), x0 = gx | 0, y0 = gy | 0, fx = gx - x0, fy = gy - y0, i = y0 * n + x0; return lerp(lerp(arr[i], arr[i + 1], fx), lerp(arr[i + n], arr[i + n + 1], fx), fy); };
  const forestAt = (x, z) => gridAt(forestF, x, z, FN);
  // Vestlandspalett: frisk eng og innmark, lun kystfuruskog, lyng og lys granitt på toppen og langs sjøen, sand i vika ved Mjåtveitstø
  const cols = new Float32Array(tp.count * 3), c = new THREE.Color();
  const C = { mid: new THREE.Color(0x748e55), meadow: new THREE.Color(0x8da665), lawn: new THREE.Color(0x99ad76), forest: new THREE.Color(0x476440),
    heath: new THREE.Color(0x8d8b5f), granite: new THREE.Color(0xbdb8ab), sand: new THREE.Color(0xe2d4ad), seabed: new THREE.Color(0x55665f) };
  const VIKA = toW(292206, 6714016), bolig = ([r, g, b]) => Math.min(r, g) - b > 60; // gule boligfelt i plankartet: hager rundt de nye husene
  for (let i = 0; i < tp.count; i++) {
    const x = tp.getX(i), z = tp.getZ(i), hm = hAt(x, z), bare = smoothstep(gridAt(bareF, x, z, FN), 0.3, 0.7);
    const top = smoothstep(hm, 72, 92), shore = 1 - smoothstep(hm, 1.4, 4.5), vika = 1 - smoothstep(Math.hypot(x - VIKA[0], z - VIKA[1]), 1.2, 2.4);
    c.copy(C.mid).lerp(C.meadow, smoothstep(gridAt(meadowF, x, z, FN), 0.2, 0.6));
    c.lerp(C.lawn, bare * (1 - top) * 0.85); // bebygde tomter og hager (Mjåtveitmarka, eksisterende hus)
    if (bolig(planAt(x, z))) c.lerp(C.lawn, 0.55);
    c.lerp(C.forest, smoothstep(forestAt(x, z), 0.25, 0.75));
    c.lerp(C.heath, top * (0.45 + 0.4 * bare)); // lyng og mose mot snaufjellet
    c.lerp(vika > 0 ? C.sand : C.granite, shore * (vika > 0 ? Math.max(vika, 0.6) : 0.8));
    if (hm < 0.25) c.copy(C.seabed);
    cols.set([c.r, c.g, c.b], i * 3);
  }
  tg.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  tg.setAttribute('aH', new THREE.BufferAttribute(Float32Array.from({ length: tp.count }, (_, i) => hAt(tp.getX(i), tp.getZ(i))), 1)); // høyde i meter (moh.) for kotene
  const tex = img => { const t = new THREE.Texture(img); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy()); t.needsUpdate = true; return t; };
  const TU = { uNoise: { value: null }, uPlan: { value: tex(planImg) }, uPlanK: { value: 0 }, uGreen: { value: 0 }, uRoad: { value: 0 } };
  // Forhåndsberegnet, repeterende fbm-støy (R, G, B = tre uavhengige felt) – én teksturoppslag i stedet for dusinvis av sin() per piksel
  const noiseTex = (() => {
    const n = 256, d = new Uint8Array(n * n * 4); let seed = 11;
    const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    const octs = [8, 16, 32, 64], w = [0.45, 0.28, 0.17, 0.1];
    for (let ch = 0; ch < 3; ch++) {
      const lats = octs.map(L => Float32Array.from({ length: L * L }, rand));
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        let v = 0;
        octs.forEach((L, k) => { const fx = x / n * L, fy = y / n * L, ix = fx | 0, iy = fy | 0, ux = fx - ix, uy = fy - iy, sx = ux * ux * (3 - 2 * ux), sy = uy * uy * (3 - 2 * uy), a = lats[k], at = (i, j) => a[(j % L) * L + (i % L)];
          v += w[k] * lerp(lerp(at(ix, iy), at(ix + 1, iy), sx), lerp(at(ix, iy + 1), at(ix + 1, iy + 1), sx), sy); });
        d[(y * n + x) * 4 + ch] = v * 255;
      }
    }
    const t = new THREE.DataTexture(d, n, n); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t;
  })();
  TU.uNoise.value = noiseTex;
  const NOISE = 'uniform sampler2D uNoise; float fbm(vec2 p){ return texture2D(uNoise, p * 0.125).r; }\n';
  const lin = hex => { const k = new THREE.Color(hex); return `vec3(${k.r.toFixed(4)}, ${k.g.toFixed(4)}, ${k.b.toFixed(4)})`; };
  const terrainMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.94, metalness: 0 });
  terrainMat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, TU);
    sh.vertexShader = 'attribute float aH; varying vec2 vPU; varying float vH; varying vec3 vTW, vTN;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvPU = uv; vH = aH; vTW = (modelMatrix * vec4(position, 1.0)).xyz; vTN = normal;');
    sh.fragmentShader = 'uniform sampler2D uPlan; uniform float uPlanK, uGreen, uRoad; varying vec2 vPU; varying float vH; varying vec3 vTW, vTN;\n' + NOISE +
      // kote hver `step` meter, bredde w i skjermpiksler; tones ut før linjene blir tettere enn pikslene (ingen flimmer)
      'float iso(float h, float step, float w){ float q = h / step, f = max(fwidth(q), 1e-5), d = abs(fract(q - 0.5) - 0.5) / f; return (1.0 - smoothstep(w * 0.5 - 0.5, w * 0.5 + 0.5, d)) * (1.0 - smoothstep(0.22, 0.45, f)); }\n' + sh.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
      float land = smoothstep(0.6, 1.2, vH);
      // lys granitt med lagdelt steinstruktur i bratte skrenter
      float rock = max(smoothstep(0.24, 0.4, 1.0 - vTN.y), smoothstep(86.0, 100.0, vH) * smoothstep(0.46, 0.62, fbm(vTW.xz * 1.7))) * land; // skrenter og svaberg på toppen
      if (rock > 0.0) { // steinstruktur bare i skrentene: sparer tre teksturoppslag på flatene (MSAA kjører denne flere ganger per piksel)
        float g1 = fbm(vTW.xz * 6.0), g2 = fbm(vTW.xz * 31.0), strata = fbm(vec2(vTW.y * 22.0, (vTW.x + vTW.z) * 1.6));
        diffuseColor.rgb = mix(diffuseColor.rgb, mix(${lin(0xaea99d)}, ${lin(0x6f7c4e)}, smoothstep(0.5, 0.72, g2) * 0.7) * (0.74 + 0.28 * g1 + 0.22 * g2) * (0.84 + 0.32 * strata), rock); // lys kystgranitt med mose/lyng i sprekkene
      }
      diffuseColor.rgb *= 0.96 + 0.08 * fbm(vTW.xz * 70.0);
      float canopy = (1.0 - smoothstep(0.08, 0.17, diffuseColor.r)) * land * (1.0 - rock); // mørk skogbunn: spraglete kroner, så skogen ikke leses som skygge
      diffuseColor.rgb *= mix(1.0, (0.8 + 0.4 * fbm(vTW.xz * 5.0)) * (0.7 + 0.6 * smoothstep(0.35, 0.65, fbm(vTW.xz * 38.0))), canopy);
      if (uPlanK > 0.001) { // plankartet som lett tone og tynne grenselinjer oppå det grønne terrenget – aldri grått eller beige
      vec3 pc = texture2D(uPlan, vPU).rgb, base = diffuseColor.rgb;
      float lum = dot(pc, vec3(0.299, 0.587, 0.114));
      float green = smoothstep(0.03, 0.12, pc.g - max(pc.r, pc.b) * 0.9);
      float yellow = smoothstep(0.12, 0.35, min(pc.r, pc.g) - pc.b);
      vec3 lush = base * vec3(0.86, 1.14, 0.8);
      vec3 plan = base * (1.0 + 0.16 * yellow);                       // byggeområdene litt lysere
      plan = mix(plan, lush, green * 0.45);                            // grønnstrukturen litt friskere
      plan *= 1.0 - 0.3 * (1.0 - smoothstep(0.1, 0.28, lum));          // plangrenser som hårfine linjer
      plan = mix(plan, mix(base * 0.9, lush * 1.08, green), uGreen);   // grønt-lag: grønnstrukturen trer frem
      plan = mix(plan, base * 0.9, uRoad);                             // veg-lag: litt roligere grunn, 3D-veiene løftes frem
      diffuseColor.rgb = mix(base, plan, uPlanK * land);
      }
      // CNC-freste koter: hver 2. m fint, hver 10. m tydelig, aldri under vann
      float k2 = iso(vH, 2.0, 1.0), k10 = iso(vH, 10.0, 1.7);
      diffuseColor.rgb *= 1.0 - land * max(k2 * 0.2, k10 * 0.42);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      { // svakt trappet relieff: en smal frest kant under hver 2-meterskote fanger lyset
        float q = vH / 2.0, f = fwidth(q), riser = smoothstep(0.72, 0.92, fract(q)) * (1.0 - smoothstep(0.12, 0.3, f)) * smoothstep(0.6, 1.2, vH);
        vec3 side = vec3(vTN.x, 0.0, vTN.z); side /= max(length(side), 1e-4);
        normal = normalize(normal + (viewMatrix * vec4(side * (riser - 0.18) * 0.55 * smoothstep(0.005, 0.04, 1.0 - vTN.y), 0.0)).xyz);
        vec2 gn = texture2D(uNoise, vTW.xz * 3.25).gb - 0.5;
        normal = normalize(normal + (viewMatrix * vec4(gn.x, 0.0, gn.y, 0.0)).xyz * (0.04 + 0.42 * smoothstep(0.2, 0.4, 1.0 - vTN.y))); }`);
  };
  const terrain = new THREE.Mesh(tg, terrainMat); terrain.receiveShadow = true; terrain.castShadow = true; world.add(terrain);

  // Slank utstillingsplate: matte, mørke snittvegger etter terrengprofilen og en tynn bronselist (skjules i Fjordutsikt)
  const plinth = [];
  {
    const pos = [], idx = [], half = S / 2, st = S / SEG;
    [i => [-half + i * st, -half], i => [half, -half + i * st], i => [half - i * st, half], i => [-half, half - i * st]].forEach(fn => {
      const b = pos.length / 3;
      for (let i = 0; i <= SEG; i++) { const [x, z] = fn(i); pos.push(x, Math.max(groundY(x, z), WL), z, x, BOT, z); if (i < SEG) { const k = b + i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); } }
    });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    const skirt = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x18242a, roughness: 0.95, side: THREE.DoubleSide })); world.add(skirt);
    const lip = new THREE.Mesh(new THREE.BoxGeometry(S + 0.1, 0.07, S + 0.1), new THREE.MeshStandardMaterial({ color: 0x6e5c46, roughness: 0.5, metalness: 0.35 })); lip.position.y = BOT - 0.035; world.add(lip);
    plinth.push(skirt, lip);
  }

  // ---------- Herdlefjorden ----------
  // Avstand til land (verdensenheter) per rutenettpunkt: to-pass avstandstransform, brukes til dybdefarge og strandlinje
  const shoreD = new Float32Array(N * N);
  {
    const INF = 1e9, d = shoreD, D1 = 1, D2 = Math.SQRT2;
    for (let i = 0; i < N * N; i++) d[i] = heights[i] > 0.4 ? 0 : INF;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = y * N + x; if (x) d[i] = Math.min(d[i], d[i - 1] + D1); if (y) { d[i] = Math.min(d[i], d[i - N] + D1); if (x) d[i] = Math.min(d[i], d[i - N - 1] + D2); if (x < N - 1) d[i] = Math.min(d[i], d[i - N + 1] + D2); } }
    for (let y = N - 1; y >= 0; y--) for (let x = N - 1; x >= 0; x--) { const i = y * N + x; if (x < N - 1) d[i] = Math.min(d[i], d[i + 1] + D1); if (y < N - 1) { d[i] = Math.min(d[i], d[i + N] + D1); if (x < N - 1) d[i] = Math.min(d[i], d[i + N + 1] + D2); if (x) d[i] = Math.min(d[i], d[i + N - 1] + D2); } }
    for (let i = 0; i < N * N; i++) d[i] = Math.min(d[i], 400) * S / N;
  }
  const waterU = { uT: { value: 0 }, uSunD: { value: new THREE.Vector3(0, 1, 0) }, uSunC: { value: new THREE.Color() }, uGl: { value: 1 }, uShal: { value: new THREE.Color(0x3d6e72) }, uDeep: { value: new THREE.Color(0x13303c) }, uSky: { value: new THREE.Color(0xb9c6cc) }, uVista: { value: 0 } };
  const wg = new THREE.PlaneGeometry(S, S, 200, 200).rotateX(-Math.PI / 2);
  { const p = wg.attributes.position; wg.setAttribute('aDepth', new THREE.BufferAttribute(Float32Array.from({ length: p.count }, (_, i) => gridAt(shoreD, p.getX(i), p.getZ(i))), 1)); }
  const waterMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3, metalness: 0.05, transparent: true });
  waterMat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, waterU);
    sh.vertexShader = 'attribute float aDepth; varying float vDep; varying vec3 vWp; varying vec2 vLoc;\n' + sh.vertexShader.replace('#include <begin_vertex>', `vec3 transformed = position; vDep = aDepth; vLoc = position.xz; vWp = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
    sh.fragmentShader = `uniform float uT, uGl, uVista; uniform vec3 uSunD, uSunC, uShal, uDeep, uSky; varying float vDep; varying vec3 vWp; varying vec2 vLoc;
      float wh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float wn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(wh(i), wh(i + vec2(1.0, 0.0)), f.x), mix(wh(i + vec2(0.0, 1.0)), wh(i + vec2(1.0, 1.0)), f.x), f.y); }\n` + sh.fragmentShader
      .replace('#include <color_fragment>', `diffuseColor.rgb = mix(uShal, uDeep, smoothstep(0.08, 3.2, vDep));
        // tynn, lys strandlinje der vannet møter land
        float shore = 1.0 - smoothstep(0.035, 0.035 + max(fwidth(vDep) * 1.5, 0.03), vDep);
        diffuseColor.rgb = mix(diffuseColor.rgb, ${lin(0xcfd8d4)}, shore * 0.75);
        diffuseColor.a = max(mix(0.86, 0.98, smoothstep(0.1, 1.2, vDep)), shore) * (1.0 - uVista * smoothstep(${(S * 0.26).toFixed(2)}, ${(S * 0.49).toFixed(2)}, length(vLoc)));`) // rund uttoning: ingen rette kanter i Fjordutsikt
      .replace('#include <emissivemap_fragment>', `vec3 Vw = isOrthographic ? vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]) : normalize(cameraPosition - vWp);
        vec2 q = vWp.xz * vec2(2.2, 3.4), rp = vec2(wn(q + uT * 0.3) - 0.5, wn(q.yx * 1.1 - uT * 0.27) - 0.5) * 0.09 + vec2(wn(q * 2.7 - uT * 0.5) - 0.5, wn(q.yx * 3.1 + uT * 0.55) - 0.5) * 0.035; // rolige krusninger: små normalutslag gir ingen hvite flekker
        vec3 Nw = normalize(vec3(rp.x, 1.0, rp.y));
        vec3 Hs = normalize(Vw + uSunD); Hs = normalize(vec3(Hs.x * 0.35, Hs.y, Hs.z * 0.35));
        totalEmissiveRadiance += uSunC * pow(max(dot(Nw, Hs), 0.0), 520.0) * uGl * 0.3;
        totalEmissiveRadiance += uSky * pow(1.0 - max(dot(normalize(vec3(rp.x * 0.5, 1.0, rp.y * 0.5)), Vw), 0.0), 3.0) * 0.26 * smoothstep(0.1, 0.6, vDep); // himmelrefleksjon`)
      .replace('#include <opaque_fragment>', 'outgoingLight = min(outgoingLight, vec3(1.5));\n#include <opaque_fragment>');
  };
  const water = new THREE.Mesh(wg, waterMat); water.position.y = WL; water.receiveShadow = true; world.add(water);

  // ---------- Materialer for arkitektmodellen ----------
  const std = (color, roughness = 0.85, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, ...extra });
  const warm = { color: 0x22313a, roughness: 0.2, metalness: 0.55 };
  const M = {
    timber: std(0xc69768, 0.72), lime: std(0xeae5dc, 0.82), stone: std(0x8d877c, 0.96),
    roof: std(0x394247, 0.68, { metalness: 0.2 }), plinth: std(0x595650, 0.92), rail: std(0xb9c0c1, 0.35, { metalness: 0.4 }),
    glass: std(warm.color, warm.roughness, { metalness: warm.metalness }), glassLit: std(warm.color, warm.roughness, { metalness: warm.metalness, emissive: 0xffbd73, emissiveIntensity: 0 }),
    paving: std(0xaaa599, 0.95, { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), lawn: std(0x8ea669, 1, { polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
    deck: std(0x9c8a70, 0.85),
    blackWood: std(0x2e3133, 0.84), warmWood: std(0xa9774c, 0.7), glassRail: std(0xbfd3d6, 0.08, { metalness: 0.35 }), // nye boliger: sortbeiset/koksgrå, varmt tre (kebony), glassrekkverk
    greyWood: std(0xb3aa9a, 0.86), darkWood: std(0x4a4540, 0.88), sand: std(0xe2d3ad, 1, { polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
    sedum: std(0x73865a, 1), tarmac: std(0x5d6264, 0.92, { polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
    future: std(0xffffff, 0.6, { transparent: true, opacity: 0.14, depthWrite: false }), path: std(0xb7a58a, 1),
    lamp: new THREE.MeshStandardMaterial({ color: 0x4a4e50, emissive: 0xffbd73, emissiveIntensity: 0, roughness: 0.5 })
  };
  const edgeMat = new THREE.LineDashedMaterial({ color: 0xffffff, transparent: true, opacity: 0.7, dashSize: 0.06, gapSize: 0.05 }); // stiplet = fremtidig, ikke regulert i detalj
  const m2 = U; // én meter i verdensenheter
  const slopeAz = (x, z) => Math.atan2(yAt(x + 0.3, z) - yAt(x - 0.3, z), yAt(x, z + 0.3) - yAt(x, z - 0.3)); // retning oppover bakken
  const rng = (() => { let s = 7; return () => { s = s * 16807 % 2147483647; return s / 2147483647; }; })();

  // ---------- 3D-veier og turstier (traseer avlest fra plankartet, piksler i 2048×2048) ----------
  const pxW = ([px, py]) => [px / 2048 * S - S / 2, py / 2048 * S - S / 2];
  const ptsW = pts => pts.map(p => (p[0] > 1e5 ? toW(...p) : pxW(p))); // punkter i UTM (Ø, N) eller plankartpiksler
  // UTM-traseene er regulerte senterlinjer i SOSI 17018 (RpJuridiskLinje 1221); utenfor planen avlest fra flyfoto
  const ROADS = [ // [bredde, punkter]
    [0.36, [[292564.9, 6714798], [292564.4, 6714772.4], [292566.1, 6714754.2], [292566.6, 6714735.9], [292565.1, 6714718.9], [292553.1, 6714635.9], [292547.2, 6714602.4], [292542.1, 6714567.6], [292537.5, 6714547.5], [292528.8, 6714526.7],
      [292509, 6714487.9], [292500.6, 6714459.5], [292503.1, 6714429.9], [292529.3, 6714334.6], [292543.3, 6714283.4], [292551.5, 6714251.6], [292558.6, 6714219.6], [292568, 6714192], [292576, 6714160], [292600, 6714140], [292624, 6714132]]], // FV564
    [0.3, [[292528.8, 6714526.7], [1748, 520], [1628, 480], [1558, 425], [1478, 362], [1398, 340], [1338, 362], [1300, 405], [1250, 490], [1190, 600], [1150, 710], [1115, 800], [1080, 900], [1040, 980], [990, 1070], [920, 1120], [840, 1135], [770, 1120], [700, 1090], [680, 1068]]], // hovedveien: B4, B3
    [0.22, [[1628, 480], [1578, 560], [1538, 640], [1498, 730], [1448, 800], [1428, 844]]], // BH: ned til parkeringen (+28,0)
    [0.22, [[292529.3, 6714334.6], [292509.5, 6714329.2], [292489.5, 6714318.3], [292472.9, 6714303.6], [292452.4, 6714295.9], [292421.6, 6714298.7], [292395.8, 6714301]]], // B1: f_KV07 til PP01
    [0.2, [[1150, 710], [292174, 6714465], [292157.5, 6714477.5], [292146.3, 6714490], [292138.8, 6714515], [292134, 6714535], [292125, 6714565], [292110, 6714590], [940, 400]]], // B3 nord og B/T: langs plangrensen som i B3-arket
    [0.2, [[1050, 978], [1000, 970], [958, 940], [910, 920], [868, 888], [820, 855], [785, 845]]], // B3 sør
    [0.2, [[958, 940], [292098.8, 6714362.5], [292106.9, 6714375], [292116.3, 6714385], [292123.8, 6714393.8], [292128.8, 6714402.5], [292131.9, 6714411.3], [292133.8, 6714420], [292135.6, 6714428.8], [292136.3, 6714438.8], [292133.8, 6714447.5], [292127.5, 6714455], [292120, 6714457.5]]], // B3 tun: avlest fra B3-arket, minst 2 m til byggene
    [0.18, [[1135, 820], [1176, 882], [1180, 970], [1160, 1050], [1120, 1108], [1060, 1120], [1030, 1088], [1012, 1042], [1040, 980]]], // B2
    [0.2, [[292421.6, 6714298.7], [292419.7, 6714277.2], [292422.2, 6714260.3], [292420.9, 6714243.6], [292415, 6714231.8], [292414.5, 6714221.2], [292420.8, 6714191.6], [292415.1, 6714167.4], [292408.5, 6714153.2]]], // B1: f_V09 (B04/B05)
    [0.18, [[292472.9, 6714303.6], [292481.3, 6714285.7], [292442.9, 6714156.8]]], // B1: f_V03
    [0.2, [[292529.5, 6714333.6], [292546.6, 6714335.5], [292562.3, 6714334], [292585, 6714338], [292610, 6714344], [292624, 6714346]]], // Mjåtveitmarka: o_KV06 østover
    [0.2, [[292591, 6714338], [292591.3, 6714360], [292592.9, 6714401], [292593.7, 6714442], [292590.4, 6714466], [292583.9, 6714489], [292580.7, 6714531], [292578.2, 6714572], [292570, 6714605], [292556, 6714640]]], // Mjåtveitmarka: boliggata
    [0.16, [[292576, 6714160], [292577, 6714120], [292570, 6714090], [292545, 6714083], [292520.6, 6714086.8], [292501, 6714074.6], [292481.5, 6714057.5], [292474.2, 6714037.9], [292484, 6714008.6], [292498.6, 6713984.2], [292505.9, 6713952.5], [292503.5, 6713915.9], [292504, 6713872]]] // Mjåtveitmarka sør
  ];
  const PATHS = [
    [[232, 760], [292, 812], [312, 930], [372, 1032], [396, 1130], [500, 1222], [602, 1320], [692, 1432], [792, 1528], [902, 1588], [1012, 1600], [292160, 6714020], [292190, 6714031], [292212, 6714036], [292221, 6714032]], // kyststien, ender ved naustene der gårdsvegen slutter
    [[680, 1068], [610, 1130], [560, 1215], [500, 1222]], [[1264, 1138], [1228, 1126], [1160, 1050]] // gangveg fra gårdsvegen mot B2
  ];
  // eksisterende grusveg fra barnehageparkeringen langs barnehagen og ned dalen til gården og naustene i Mjåtveitstø (flyfoto og grunnkart)
  const FARM_ROAD = [[292322.3, 6714387.9], [292313.9, 6714366.3], [292299.3, 6714343.5], [292284.6, 6714315.8], [292268.4, 6714291.4], [292253.7, 6714263.8], [292242.3, 6714244.2], [292232.6, 6714219.8], [292224.4, 6714188.9],
    [292225.5, 6714160], [292226, 6714130], [292226, 6714100], [292226, 6714070], [292224, 6714045], [292221, 6714032]];
  // dagens T-kryss ved Mjåtveitmarka: sidevegen fra vest møter Fv. 564 (ortofoto og grunnkart; rundkjøringen i plankartet er ikke bygget). Felles flatt nivå i krysset.
  const KX = toW(292528.8, 6714526.7), KR = 0.22;
  const KY = Math.max(...Array.from({ length: 13 }, (_, i) => { const a = i / 12 * 6.2832; return groundY(KX[0] + Math.cos(a) * KR, KX[1] + Math.sin(a) * KR); }), WL) + 0.05;
  const RM = 880, roadMask = new Uint8Array(RM * RM);
  const roadAt = (x, z) => roadMask[clamp(((z + S / 2) / S * RM) | 0, 0, RM - 1) * RM + clamp(((x + S / 2) / S * RM) | 0, 0, RM - 1)];
  const stamp = (x, z, r) => { const k = RM / S, cx = (x + S / 2) * k, cz = (z + S / 2) * k, R = r * k; for (let j = Math.floor(cz - R); j <= cz + R; j++) for (let i = Math.floor(cx - R); i <= cx + R; i++) if (i >= 0 && j >= 0 && i < RM && j < RM && (i - cx) ** 2 + (j - cz) ** 2 <= R * R) roadMask[j * RM + i] = 1; };
  // Hevet bånd med kanter: høydeprofilen er maks-utvidet og deretter glattet, så båndet er mykt og aldri havner under bakken
  function ribbon(pts, width, { lift = 0.035, hug = false, over = 0 } = {}) { // hug: følger midten av terrenget (skjæring og fylling) i stedet for øvre kant; over: løft i krysset
    const curve = new THREE.CatmullRomCurve3(pts.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal');
    const n = Math.ceil(curve.getLength() / 0.07), S4 = [];
    for (let i = 0; i <= n; i++) {
      const q = curve.getPointAt(i / n), t = curve.getTangentAt(i / n), nx = -t.z * width / 2, nz = t.x * width / 2;
      const gs = [-1, -0.5, 0, 0.5, 1].map(k => groundY(q.x + nx * k, q.z + nz * k)), raw = Math.max(WL, hug ? gs.reduce((a, b) => a + b) / 5 : Math.max(...gs));
      S4.push({ x: q.x, z: q.z, nx, nz, raw });
    }
    const R = 6, win = (a, i, f) => f(a.slice(Math.max(0, i - R), i + R + 1));
    const hi = S4.map((_, i) => win(S4, i, w => Math.max(...w.map(s => s.raw))));
    const ys = hi.map((_, i) => win(hi, i, w => w.reduce((s, v) => s + v, 0) / w.length) + lift);
    const pos = [], u = [], idx = [], line = [];
    S4.forEach((s, i) => {
      let y = Math.min(ys[i], s.raw + (hug ? 0.04 : 0.08)); // glattet, men aldri en bro over en skråning (maks ca. 1,8 m over bakken)
      y = lerp(y, Math.max(KY, s.raw + lift) + over, 1 - smoothstep(Math.hypot(s.x - KX[0], s.z - KX[1]), KR, KR + 0.8));
      line.push(new THREE.Vector3(s.x, y, s.z)); stamp(s.x, s.z, width / 2 + 0.05);
      [[1, -0.12, 2], [1, 0, 1], [-1, 0, -1], [-1, -0.12, -2]].forEach(([k, dy, uu]) => { pos.push(s.x + s.nx * k, y + dy, s.z + s.nz * k); u.push(uu); });
      if (i < n) for (let k = 0; k < 3; k++) { const a = i * 4 + k, b = a + 4; idx.push(a, b, a + 1, a + 1, b, b + 1); }
    });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aU', new THREE.Float32BufferAttribute(u, 1)); g.setIndex(idx);
    const flatG = g.toNonIndexed(); flatG.computeVertexNormals();
    return { g: flatG, line };
  }
  const roadMat = (base, edge) => {
    const m = new THREE.MeshStandardMaterial({ color: base, roughness: 0.9, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    m.onBeforeCompile = sh => {
      sh.vertexShader = 'attribute float aU; varying float vU;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvU = aU;');
      sh.fragmentShader = 'varying float vU;\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
        float au = abs(vU), aw = max(fwidth(au), 1e-4); diffuseColor.rgb = mix(diffuseColor.rgb, ${lin(edge)}, smoothstep(0.76 - aw, 0.76 + aw, au));`);
    };
    return m;
  };
  const asphalt = roadMat(0x6f7374, 0xd9d6cc), trail = roadMat(0xece6d6, 0xc9c1ad), roadLines = [];
  {
    const add = (list, mat) => { const m = new THREE.Mesh(mergeGeometries(list), mat); m.receiveShadow = true; world.add(m); };
    // Fv. 564 går gjennomgående over krysset; sidevegen legges like under, så hovedvegens kant og dekke ligger øverst
    add(ROADS.map(([w, pts], i) => { const r = ribbon(ptsW(pts), w, { lift: 0.035 + i * 0.0015, over: i ? 0 : 0.012 }); roadLines.push({ w, line: r.line }); return r.g; }), asphalt);
    // turstier: punkter som havner i sjøen skyves opp på land
    const ashore = ([x, z]) => { for (let i = 0; i < 40 && hAt(x, z) < 2.5; i++) { const a = slopeAz(x, z); x += Math.sin(a) * 0.12 + 0.03; z += Math.cos(a) * 0.12 - 0.03; } return [x, z]; };
    const trails = PATHS.map(p => ribbon(ptsW(p).map(ashore), 0.085));
    add([...trails.map(t => t.g), ribbon(ptsW(FARM_ROAD).map(ashore), 0.13, { lift: 0.02, hug: true }).g], trail); roadLines.coast = trails[0].line;
  }

  // Byggesett: alle deler samles per materiale og slås sammen til én mesh per materiale per delområde
  const kit = () => ({ parts: new Map() });
  const clean = g => { const n = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(n.attributes)) if (k !== 'position' && k !== 'normal') n.deleteAttribute(k); return n; };
  const addPart = (K, mat, g) => (K.parts.get(mat) || K.parts.set(mat, []).get(mat)).push(clean(g));
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ'), _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1);
  function put(K, mat, geo, x, y, z, rot = 0, tilt = 0) {
    _e.set(tilt, rot, 0); _q.setFromEuler(_e); _m.compose(_p.set(x, y, z), _q, _s);
    addPart(K, mat, geo.applyMatrix4(_m));
  }
  const box = (K, mat, w, h, d, x, y, z, rot = 0, tilt = 0) => put(K, mat, new THREE.BoxGeometry(w, h, d), x, y, z, rot, tilt);
  function bake(K, group, shadow = true) {
    for (const [mat, list] of K.parts) { const m = new THREE.Mesh(mergeGeometries(list), mat); m.castShadow = shadow; m.receiveShadow = true; group.add(m); }
    K.parts.clear();
  }
  // lokal -> verden for et hus med midtpunkt (cx, cz) og rotasjon rot (lokal X = mønet, langs koten)
  const loc = (cx, cz, rot, lx, lz) => [cx + lx * Math.cos(rot) + lz * Math.sin(rot), cz - lx * Math.sin(rot) + lz * Math.cos(rot)];
  // laveste og høyeste bakkepunkt under hele fotavtrykket (7×7 prøver), så ingen hjørner kan sveve
  function groundSpan(cx, cz, rot, L, D) {
    let lo = Infinity, hi = -Infinity;
    for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) { const [x, z] = loc(cx, cz, rot, i * L / 6, j * D / 6), y = Math.max(groundY(x, z), WL); lo = Math.min(lo, y); hi = Math.max(hi, y); }
    return [lo, hi];
  }
  const footprints = []; // [x, z, radius] – holder trærne unna bygg og tun
  // fotavtrykket pluss en skulder på 1,5 m; prøvene ligger tettere enn de smaleste stiene, så ingen vei slipper mellom dem
  const onRoad = (x, z, rot, L, D, pad = 1.5 * m2) => {
    const a = L + 2 * pad, b = D + 2 * pad, nx = Math.ceil(a / (1.4 * m2)), nz = Math.ceil(b / (1.4 * m2));
    for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) if (roadAt(...loc(x, z, rot, (i / nx - 0.5) * a, (j / nz - 0.5) * b))) return true;
    return false;
  };
  // flytt en husgruppe ut av veibanen: nærmeste ledige plass på tvers av eller langs koten
  function clearOfRoad(x, z, rot, L, D, max = 1.6, pad = 1.5 * m2) {
    if (!onRoad(x, z, rot, L, D, pad)) return [x, z];
    const st = Math.min(0.12, max / 6);
    for (let d = st; d <= max + 1e-6; d += st) for (const [a, b] of [[0, d], [0, -d], [d, 0], [-d, 0], [d, d], [-d, -d], [d, -d], [-d, d]]) { const p = loc(x, z, rot, a, b); if (!onRoad(...p, rot, L, D, pad)) return p; }
    return [x, z];
  }
  // vindusfelter på én fasade: mørkt glass delt i felter, ca. 45 % på eget materiale som tennes om kvelden
  function windows(K, P, rot, y, len, side, lit, alongZ = false) {
    const n = Math.max(1, Math.round(len / (2.4 * m2))), w = len / n;
    for (let i = 0; i < n; i++) {
      const o = -len / 2 + w * (i + 0.5), [x, yy, z] = alongZ ? P(side, y, o) : P(o, y, side);
      box(K, rng() < lit ? M.glassLit : M.glass, alongZ ? 0.1 * m2 : w - 0.2 * m2, 1.5 * m2, alongZ ? w - 0.2 * m2 : 0.1 * m2, x, yy, z, rot);
    }
  }
  // Moderne fasade (nye boliger i B1–B4): store glassfelt med slank ramme, flush med veggen. Front (−z): gulv-til-tak i stueetasjen
  // (alle etasjer i leilighetsbygg), vindusbånd med hjørnevindu over; bakside og gavler: færre, liggende vinduer
  function modernGlaze(K, P, rot, L, D, y0, floors, { lit, wall, apt }) {
    const frame = wall === M.blackWood ? M.warmWood : M.blackWood;
    const pane = (lx, ly, lz, w, h, gable) => { // gable: på kortveggen (x = ±L/2)
      const [x, y, z] = P(lx, ly, lz), [gx, , gz] = P(lx + (gable ? Math.sign(lx) * 0.04 * m2 : 0), ly, lz + (gable ? 0 : Math.sign(lz) * 0.04 * m2));
      box(K, frame, gable ? 0.05 * m2 : w + 0.22 * m2, h + 0.22 * m2, gable ? w + 0.22 * m2 : 0.05 * m2, x, y, z, rot);
      box(K, rng() < lit ? M.glassLit : M.glass, gable ? 0.05 * m2 : w, h, gable ? w : 0.05 * m2, gx, y, gz, rot);
    };
    const fz = -(D / 2 + 0.02 * m2), bz = D / 2 + 0.02 * m2, gx = L / 2 + 0.02 * m2;
    for (let f = 0; f < floors; f++) {
      const yb = y0 + f * 3 * m2, side = f % 2 ? -1 : 1;
      if (f === 0 || apt) { const len = L * 0.84, n = Math.max(1, Math.round(len / (3.4 * m2))), w = len / n - 0.35 * m2; for (let k = 0; k < n; k++) pane(-len / 2 + (k + 0.5) * len / n, yb + 1.4 * m2, fz, w, 2.3 * m2); }
      else { const w = L * 0.56, d = Math.min(D * 0.3, 3 * m2); pane(side * (L / 2 - w / 2 - 0.12 * m2), yb + 1.65 * m2, fz, w, 1.35 * m2); pane(side * gx, yb + 1.65 * m2, -D / 2 + d / 2 + 0.12 * m2, d, 1.35 * m2, true); } // vindusbånd + hjørnevindu
      if (apt) { const len = L * 0.84, n = Math.max(1, Math.round(len / (3.4 * m2))), w = len / n - 0.9 * m2; for (let k = 0; k < n; k++) pane(-len / 2 + (k + 0.5) * len / n, yb + 1.55 * m2, bz, w, 1.5 * m2); } // leiligheter: vinduer i hele baksiden
      else { const bw = Math.min(L * 0.24, 2.8 * m2); for (const sx of [-1, 1]) pane(sx * L * 0.24, yb + 1.6 * m2, bz, bw, 1.25 * m2); }
      if (L > 5 * m2) pane(-side * gx, yb + (f ? 1.65 : 1.4) * m2, D * 0.14, Math.min(D * 0.3, 2.6 * m2), (f ? 1.3 : 2.2) * m2, true);
    }
  }
  // moderne balkonger: hjørnebalkonger med glassrekkverk på leilighetsbygg, ellers treterrasse ved stua og en balkong over
  function modernBalcony(K, P, rot, L, D, y0, floors, apt) {
    const slab = (lx, lz, w, d, y, rail) => {
      const [x, , z] = P(lx, 0, lz); box(K, apt ? M.lime : M.warmWood, w, 0.22 * m2, d, x, y, z, rot);
      if (!rail) return;
      const [rx, , rz] = P(lx, 0, lz - d / 2); box(K, M.glassRail, w, 1.0 * m2, 0.05 * m2, rx, y + 0.6 * m2, rz, rot);
      const [sx, , sz] = P(lx + Math.sign(lx || 1) * w / 2, 0, lz); box(K, M.glassRail, 0.05 * m2, 1.0 * m2, d, sx, y + 0.6 * m2, sz, rot);
    };
    if (apt) { for (let f = 1; f < floors; f++) for (const sx of [-1, 1]) slab(sx * (L / 2 - 1.4 * m2), -(D / 2 + 0.95 * m2), 3.4 * m2, 1.9 * m2, y0 + f * 3 * m2, true); return; }
    slab(0, -(D / 2 + 1.3 * m2), L * 0.75, 2.6 * m2, y0 - 0.1 * m2, false);
    if (floors > 1) slab(-(L * 0.24), -(D / 2 + 0.8 * m2), L * 0.42, 1.6 * m2, y0 + 3 * m2, true);
  }
  // Ett hus: grunnmur helt ned i skråningen, vegger, inntrukne vindusbånd (ramme over og under), tak med utstikk. modern: nye boliger (stramme tak, store glassfelt)
  function house(K, cx, cz, rot, o) {
    const { modern = false, L, D, H, roof = 'saltak', wall = M.timber, pitch = 32, floors = Math.max(1, Math.round(H / (3 * m2))), lit = 0.45, ov = modern ? 0.1 * m2 : 0.7 * m2, balcony = false, setback = false, base = M.plinth, cap = M.roof, roofTop = base, glazed = true } = o;
    const [lo, hi] = groundSpan(cx, cz, rot, L + 0.5 * m2, D + 0.5 * m2), y0 = o.y0 ?? Math.min(hi, lo + (o.maxPlinth ?? Infinity)) + 0.5 * m2, bot = lo - 2.4 * m2, P = (lx, ly, lz) => { const [x, z] = loc(cx, cz, rot, lx, lz); return [x, ly, z]; };
    footprints.push([cx, cz, Math.max(L, D) * 0.5 + 0.1]);
    box(K, base, L + 0.35 * m2, y0 - bot, D + 0.35 * m2, cx, (y0 + bot) / 2, cz, rot);
    const bodyH = setback ? H - 3 * m2 : H, bandF = setback ? floors - 1 : floors;
    box(K, wall, L, bodyH, D, cx, y0 + bodyH / 2, cz, rot);
    if (glazed && modern) modernGlaze(K, P, rot, L, D, y0, bandF, { lit, wall, apt: o.apt });
    else if (glazed) for (let f = 0; f < bandF; f++) {
      const y = y0 + f * 3 * m2 + 1.5 * m2;
      for (const sgn of [-1, 1]) {
        windows(K, P, rot, y, L * 0.82, sgn * (D / 2 + 0.01 * m2), lit);
        for (const dy of [-0.88, 0.88]) { const [x, yy, z] = P(0, y + dy * m2, sgn * (D / 2 + 0.14 * m2)); box(K, wall, L, 0.26 * m2, 0.28 * m2, x, yy, z, rot); } // dyp ramme: glasset ligger inntrukket
        if (L > 7 * m2) windows(K, P, rot, y, D * 0.42, sgn * (L / 2 + 0.01 * m2), lit, true);
      }
    }
    if (balcony && modern) modernBalcony(K, P, rot, L, D, y0, bandF, o.apt);
    else if (balcony) for (let f = 1; f <= bandF - 1; f++) { // utkragede, gjennomgående balkongbånd mot dalsiden
      const y = y0 + f * 3 * m2 + 0.35 * m2, [x, , z] = P(0, 0, -(D / 2 + 0.9 * m2)); box(K, M.lime, L + 0.5 * m2, 0.28 * m2, 1.8 * m2, x, y, z, rot);
      const [rx, , rz] = P(0, 0, -(D / 2 + 1.75 * m2)); box(K, M.rail, L + 0.5 * m2, 0.8 * m2, 0.08 * m2, rx, y + 0.54 * m2, rz, rot);
    }
    const top = y0 + bodyH;
    const prism = pts => new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([a, b]) => new THREE.Vector2(a, b))), { depth: L, bevelEnabled: false }).translate(0, 0, -L / 2).rotateY(Math.PI / 2);
    if (roof === 'saltak') {
      const p = pitch * Math.PI / 180, hw = D / 2 + ov, rh = (D / 2) * Math.tan(p), t = (modern ? 0.16 : 0.3) * m2, sl = hw / Math.cos(p);
      for (const sgn of [-1, 1]) { const [x, y, z] = P(0, top + rh - (hw / 2) * Math.tan(p) + t / 2, sgn * hw / 2); box(K, cap, L + 2 * ov, t, sl, x, y, z, rot, sgn * p); }
      put(K, wall, prism([[-D / 2, 0], [D / 2, 0], [0, rh]]), cx, top, cz, rot);
      if (modern && glazed && rh > 1.6 * m2) for (const sx of [-1, 1]) { const [x, y, z] = P(sx * (L / 2 + 0.03 * m2), top + rh * 0.36, 0); box(K, rng() < lit ? M.glassLit : M.glass, 0.05 * m2, rh * 0.55, D * 0.2, x, y, z, rot); } // høyt, smalt gavlvindu
    } else if (roof === 'pult') {
      const q = (modern ? 12 : 10) * Math.PI / 180, rise = D * Math.tan(q), t = (modern ? 0.18 : 0.3) * m2;
      put(K, wall, prism([[-D / 2, 0], [D / 2, 0], [D / 2, rise]]), cx, top, cz, rot);
      const [x, y, z] = P(0, top + rise / 2 + t / 2, 0); box(K, cap, L + 2 * ov, t, (D + 2 * ov) / Math.cos(q), x, y, z, rot, q); // høy side mot −z, som prismet
    } else if (roof === 'valm') { // pyramideformet valmtak, som på de nesten kvadratiske leilighetsbyggene i B3
      const rh = Math.min(L, D) / 2 * Math.tan(pitch * Math.PI / 180);
      put(K, cap, new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1).rotateY(Math.PI / 4).scale(L + 2 * ov, rh, D + 2 * ov), cx, top + rh / 2, cz, rot);
    } else {
      const crown = (w, d, x, y, z) => { // stram gesims med nedfelt takflate
        const e = modern ? 0.12 * m2 : 0.5 * m2, ins = modern ? 0.5 * m2 : 0.8 * m2;
        box(K, cap, w + e, (modern ? 0.32 : 0.22) * m2, d + e, x, y + (modern ? 0.16 : 0.11) * m2, z, rot);
        box(K, roofTop, w - ins, 0.16 * m2, d - ins, x, y + (modern ? 0.3 : 0.28) * m2, z, rot);
      };
      crown(L, D, cx, top, cz);
      if (setback) { // inntrukket toppetasje med egen gesims og takterrasse foran
        const sL = L * 0.7, sD = D * 0.64, [x, , z] = P(-L * 0.08, 0, D * 0.14);
        const tw = modern ? (wall === M.blackWood ? M.warmWood : M.blackWood) : wall === M.lime ? M.timber : M.lime;
        box(K, tw, sL, 2.9 * m2, sD, x, top + 1.65 * m2, z, rot);
        const Q = (lx, ly, lz) => { const [a, b] = loc(x, z, rot, lx, lz); return [a, ly, b]; };
        if (modern) modernGlaze(K, Q, rot, sL, sD, top + 0.2 * m2, 1, { lit, wall: tw, apt: true });
        else for (const sgn of [-1, 1]) windows(K, Q, rot, top + 1.65 * m2, sL * 0.86, sgn * (sD / 2 + 0.01 * m2), lit);
        crown(sL + 0.6 * m2, sD + 0.6 * m2, x, top + 3.1 * m2, z);
        const [rx, , rz] = P(0, 0, -(D / 2)); box(K, modern ? M.glassRail : M.rail, L, 0.8 * m2, (modern ? 0.05 : 0.08) * m2, rx, top + 0.62 * m2, rz, rot);
      }
    }
    return [lo, hi];
  }
  // flat tunplate under en husgruppe, følger terrenget
  function plate(K, mat, cx, cz, rot, L, D) {
    const g = new THREE.PlaneGeometry(L, D, 14, 10).rotateX(-Math.PI / 2), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const [x, z] = loc(cx, cz, rot, p.getX(i), p.getZ(i)); p.setXYZ(i, x, Math.max(groundY(x, z), WL) + 0.022, z); }
    g.computeVertexNormals(); addPart(K, mat, g);
    footprints.push([cx, cz, Math.min(L, D) * 0.55]);
  }
  const lamps = [], parkTrees = [];

  // ---------- Delfeltene i områdeplanen ----------
  // Plassering fra plankart 17018 (UTM32). Volumene er illustrasjoner av mulig bebyggelse, ikke prosjektert arkitektur.
  const zones = {};
  function zone(id, sites, build) {
    const g = new THREE.Group(); g.userData.zone = id; world.add(g); const K = kit();
    sites.forEach((r, i) => { const [x, z] = toW(r[0], r[1]); build(K, x, z, r[2], slopeAz(x, z), r, i); });
    bake(K, g, id !== 'BT');
    const bx = new THREE.Box3().setFromObject(g), ctr = bx.getCenter(new THREE.Vector3()), size = bx.getSize(new THREE.Vector3());
    zones[id] = { g, ctr, r: Math.max(size.x, size.z) * 0.6 + 0.4, top: new THREE.Vector3(ctr.x, bx.max.y + 0.6, ctr.z), mats: [] };
  }
  const walls = [M.blackWood, M.warmWood, M.lime]; // nye boliger: sortbeiset, varmt tre og lyse flater
  const BH_POLY = [[292318.9, 6714371.5], [292311.5, 6714353.5], [292299.8, 6714330.8], [292289.1, 6714311.2], [292275.7, 6714290.8], [292270.9, 6714282.8], [292289.4, 6714275.7], [292301.3, 6714273.1], [292313.5, 6714274.5],
    [292324.5, 6714277.5], [292329.8, 6714281.6], [292332.2, 6714285.8], [292359.5, 6714331.8], [292367.2, 6714344.8], [292367.5, 6714348], [292356.9, 6714354.3], [292329.1, 6714366.9]]; // SOSI 17018 Alt. 2, flate BH
  const BH_PARK = [[292319.7, 6714390.9], [292379.1, 6714364.5], [292373.3, 6714347.6], [292319, 6714373.2]];
  const inPoly = (P, e, n) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > n) !== (P[j][1] > n) && e < (P[j][0] - P[i][0]) * (n - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) c = !c; return c; };
  // Barnehagetomten og en sone på 5 m rundt den (plankartets gangveger GG01/GS01 og skråningen) holdes fri for boligene
  for (let e = 292265; e <= 292380; e++) for (let n = 6714268; n <= 6714395; n++) if (inPoly(BH_POLY, e, n) || inPoly(BH_PARK, e, n)) stamp(...toW(e, n), 0.7 * m2);
  BH_POLY.forEach((p, i) => { const q = BH_POLY[(i + 1) % BH_POLY.length]; for (let t = 0; t <= 1; t += 0.05) stamp(...toW(lerp(p[0], q[0], t), lerp(p[1], q[1], t)), 5 * m2); });
  // Bebyggelsen i B1–B4: fotavtrykk og retning fra illustrasjonsplanene for delfeltene (17018, 07.03.2023, 1:500), georeferert mot SOSI-plankartet.
  // [Ø, N, lengde m, bredde m, lengderetning (grader fra nord), type, etasjer] – t tomannsbolig/rekkehus, e enebolig, s seksmannsbolig, b leilighetsbygg, g garasje, c carport
  const PLAN = {
    B1: [[292390.4, 6714348.6, 13.2, 7.2, 90, 't'], [292391.8, 6714341.2, 8, 7.2, 0, 'g'], [292417.8, 6714335.2, 13.3, 7.3, 23, 't'], [292390.3, 6714333.6, 13, 7.2, 90, 't'],
      [292425.3, 6714333.5, 13, 7.3, 113, 'g'], [292431.6, 6714329.2, 13.3, 7.3, 23, 't'], [292449.6, 6714321.5, 13.3, 7.3, 23, 't'], [292457, 6714319.8, 13.1, 7.3, 113, 'g'],
      [292370.5, 6714319.6, 13.3, 7.3, 52, 't'], [292463.4, 6714315.6, 13.3, 7.3, 23, 't'], [292376.3, 6714314.5, 8.3, 7.3, 142, 'g'], [292379.8, 6714307.8, 13.3, 7.3, 52, 't'],
      [292352.4, 6714288.4, 15.1, 14, 31, 't'], [292405, 6714287.5, 14, 7, 90, 't'], [292460, 6714282.9, 13.3, 7.2, 76, 't'], [292364.6, 6714281.1, 15.5, 15.1, 121, 't'],
      [292406.9, 6714280, 8, 7, 0, 'g'], [292463.2, 6714276.1, 13.1, 7.3, 165, 'g'], [292405, 6714272.5, 14, 7, 90, 't'], [292463.7, 6714268.4, 13.3, 7.3, 76, 't'],
      [292394.7, 6714255.1, 14.3, 7.3, 31, 't'], [292402.1, 6714252.9, 8.3, 7.3, 121, 'g'], [292450.6, 6714250.7, 13.3, 7.3, 76, 't'], [292407.6, 6714247.5, 14.3, 7.3, 31, 't'],
      [292453.8, 6714243.8, 12.9, 7.3, 166, 'g'], [292454.4, 6714236.2, 13.3, 7.3, 76, 't'], [292433.7, 6714221.9, 14.3, 7.2, 76, 't'], [292403.4, 6714218.9, 15.1, 8.5, 62, 't'],
      [292422.8, 6714216.6, 7.7, 6.8, 162, 'g'], [292437.4, 6714215.1, 13.1, 7.3, 166, 'g'], [292437.5, 6714207.3, 14.3, 7.3, 76, 't'], [292408.7, 6714203.1, 15.1, 8.5, 81, 't'],
      [292438.4, 6714190.6, 14.2, 7.2, 97, 't'], [292408.7, 6714184.1, 15.1, 8.4, 100, 't'], [292437.5, 6714183.2, 12.9, 7.2, 7, 'g'], [292436.6, 6714175.7, 14.2, 7.2, 97, 't'],
      [292422.9, 6714170.5, 7.7, 6.8, 18, 'g'], [292403.3, 6714168.4, 15.1, 8.5, 118, 't'], [292431.5, 6714159.7, 14.3, 7.3, 119, 't'], [292427.9, 6714153.2, 13.1, 7.3, 29, 'g'],
      [292424.3, 6714146.6, 14.3, 7.3, 119, 't']],
    B4: [[292345.2, 6714610.3, 8.7, 7.3, 26, 'g'], [292328.4, 6714592.8, 12.9, 11.9, 24, 'e'], [292362.7, 6714575.8, 6.3, 6.2, 100, 'g'], [292275.5, 6714571, 10.8, 9.3, 53, 't'],
      [292362.2, 6714568.4, 10.3, 9.2, 99, 't'], [292311.9, 6714563.2, 13.3, 12.3, 114, 'e'], [292271.8, 6714562.7, 10.7, 9.3, 53, 't'], [292363.5, 6714561, 10.3, 9.3, 99, 't'],
      [292268.1, 6714554.3, 10.7, 9.2, 53, 't'], [292364.3, 6714553.3, 6.3, 6.3, 9, 'g'], [292334.7, 6714549.3, 14.3, 10.3, 139, 'e'], [292264.3, 6714545.9, 10.8, 9.3, 53, 't'],
      [292298.8, 6714539.5, 6.3, 6.3, 24, 'g'], [292261.6, 6714538.2, 9.3, 8.3, 143, 't'], [292361.8, 6714537, 17.6, 9.6, 90, 'e'], [292306.6, 6714534.9, 12.3, 12.2, 115, 'e'],
      [292248.8, 6714520.4, 9.3, 8.2, 53, 't'], [292253.5, 6714513.9, 9.3, 8.2, 53, 't'], [292258.3, 6714507.5, 9.3, 8.2, 53, 't'], [292263.1, 6714501.1, 9.4, 8.3, 53, 't'],
      [292229.5, 6714497.1, 6.3, 6.3, 117, 'g'], [292228, 6714487.8, 12.3, 11.9, 118, 't'], [292233.2, 6714486.7, 6.3, 6.3, 27, 'g'], [292230.2, 6714478.8, 10.4, 8.3, 27, 't'],
      [292302.4, 6714473.3, 12.3, 10.3, 101, 'e'], [292228.8, 6714456.7, 30.3, 9.3, 116, 's'], [292275.7, 6714453.9, 12.3, 6.3, 125, 'g'], [292267.8, 6714450.3, 9.5, 9.3, 125, 't'],
      [292308.2, 6714449.1, 12.3, 10.3, 102, 'e'], [292275.1, 6714445.2, 9.3, 9.3, 35, 't'], [292287.7, 6714430.4, 12.3, 10.3, 131, 'e']],
    B3: [[292067.3, 6714487, 20.6, 24.4, 118, 'b', 5], [292128.4, 6714484.5, 17.4, 16.4, 140, 'b', 5], [292085.5, 6714477.4, 20.6, 24.4, 118, 'b', 5], [292105.1, 6714449.9, 21, 19, 139, 'b', 5],
      [292164.7, 6714445.5, 15.9, 20.9, 23, 'b', 6], [292115.9, 6714433.4, 22.8, 21.2, 55, 'b', 5], [292158.5, 6714430.9, 15.9, 20.9, 23, 'b', 6], [292151.2, 6714408.3, 16.1, 23.4, 23, 'b', 5],
      [292048.3, 6714398, 20.4, 10.6, 33, 'b', 5], [292144.8, 6714393.5, 16.1, 23.4, 23, 'b', 5], [292059.1, 6714390.5, 21.2, 17.3, 36, 'b', 5], [292075.4, 6714378.6, 23.7, 21.7, 125, 'b', 5],
      [292037, 6714357.6, 10.2, 7.4, 40, 't'], [292114, 6714353.2, 20.4, 18.1, 23, 'b', 5], [292045.9, 6714352.8, 14.5, 12.9, 41, 't'], [292126.4, 6714344.9, 19, 16.2, 23, 'b', 5],
      [292050, 6714343.1, 13.4, 11.8, 61, 't'], [292058.6, 6714337.2, 14.5, 13, 40, 't'], [292078.4, 6714322.4, 10.2, 7.5, 40, 't'], [292087.2, 6714317.7, 14.5, 12.6, 40, 't'],
      [292093.4, 6714312.4, 14.4, 11.2, 40, 't'], [292104.7, 6714307.6, 14.5, 12.9, 40, 't'], [292049.7, 6714306.8, 17, 6.6, 40, 't'], [292055.2, 6714302.1, 16.9, 8.4, 40, 't'],
      [292061.3, 6714296.9, 16.9, 8.4, 40, 't'], [292067.5, 6714291.6, 16.9, 8.4, 40, 't'], [292024, 6714287.2, 12.4, 12.4, 40, 't'], [292074.3, 6714285.8, 16.9, 10.2, 40, 't'],
      [292031.8, 6714280.5, 12.4, 8.7, 40, 't'], [292038.2, 6714275.1, 12.4, 8.7, 40, 't'], [292043.3, 6714270.7, 12.4, 5.1, 40, 't'], [292053.8, 6714265.9, 12.8, 3.3, 130, 'g']],
    B2: [[292199.3, 6714422.8, 30.7, 5.3, 23, 'c'], [292184.5, 6714417.4, 40.3, 5.3, 23, 'c'], [292229.3, 6714411.4, 11.3, 11.3, 140, 't'], [292237.5, 6714411.1, 17, 11, 83, 't'],
      [292238.9, 6714400.6, 17.1, 9.9, 11, 't'], [292249.6, 6714397.9, 12.6, 12.3, 101, 't'], [292256.8, 6714391.9, 14, 11.3, 140, 't'], [292219, 6714391, 11.3, 11.3, 140, 'e'],
      [292231.2, 6714376.4, 11.3, 11.3, 50, 'e'], [292175, 6714371.1, 11.3, 11.3, 140, 't'], [292184.3, 6714369.3, 14.7, 12.3, 101, 't'], [292239, 6714355.9, 11.3, 11.3, 159, 'e'],
      [292166.5, 6714349.7, 12.3, 10.3, 113, 'e'], [292190.1, 6714342.7, 11.3, 11.3, 113, 't'], [292190.9, 6714334.3, 15.4, 10.9, 75, 't'], [292159.1, 6714331, 11.3, 11.3, 23, 'e'],
      [292196.1, 6714327, 11.6, 10.6, 140, 't'], [292189.6, 6714318.6, 16.8, 11.3, 23, 't'], [292189.4, 6714310.5, 11.5, 11.3, 23, 't'], [292213.6, 6714290.5, 11.3, 11.3, 164, 'e'],
      [292144.6, 6714284.4, 10.3, 10.3, 141, 'e'], [292148.9, 6714275.1, 10.3, 5.3, 141, 'g'], [292216.9, 6714269.4, 11.3, 11.3, 123, 'e'], [292157.2, 6714269, 10.3, 10.3, 141, 'e'],
      [292190, 6714260.7, 11.3, 11.3, 129, 'e'], [292127.2, 6714260.2, 11.3, 11.3, 79, 'e'], [292179.2, 6714243.8, 11.3, 11.3, 129, 'e'], [292134.1, 6714240.5, 11.3, 11.3, 169, 'e'],
      [292167.6, 6714227.5, 11.3, 11.3, 129, 'e'], [292146.5, 6714218.9, 11.3, 11.3, 169, 'e']]
  };
  const rotOf = brg => (90 - brg) * Math.PI / 180; // kompassretning for lengdeaksen/mønet -> husets rotasjon
  // ett bygg fra planen: saltak i B1 og B4, flate tak i B2 og B3 (som arkene), valmtak på leilighetsbyggene; house() setter det på terrenget under seg
  // bratt tomt: bygget trappes ned skråningen i inntil tre nivåer (hvert på sin egen bakke) i stedet for å stå på én høy sokkel
  function stepped(K, x, z, rot, o) {
    const [lo, hi] = groundSpan(x, z, rot, o.L, o.D), g = (lx, lz) => groundY(...loc(x, z, rot, lx, lz));
    const alongL = Math.abs(g(o.L / 2, 0) - g(-o.L / 2, 0)) > Math.abs(g(0, o.D / 2) - g(0, -o.D / 2)), len = alongL ? o.L : o.D;
    const n = clamp(Math.min(Math.ceil((hi - lo) / (6 * m2)), Math.floor(len / (5 * m2))), 1, 3);
    for (let i = 0; i < n; i++) {
      const t = (i - (n - 1) / 2) / n * len, [px, pz] = loc(x, z, rot, alongL ? t : 0, alongL ? 0 : t);
      house(K, px, pz, rot, { ...o, L: alongL ? o.L / n : o.L, D: alongL ? o.D : o.D / n, balcony: o.balcony && (alongL || i === 0) });
    }
  }
  const plan = (saltak, pad = -0.05) => (K, x0, z0, L, _, [, , , D, brg, t, etg], i) => { // pad: ønsket klaring til veikant (veimasken er allerede ca. 1 m bredere enn veien)
    const up = slopeAz(x0, z0), r0 = rotOf(brg), rot = -Math.sin(r0) * Math.sin(up) - Math.cos(r0) * Math.cos(up) > 0 ? r0 + Math.PI : r0; // stuefasaden (−z) vender ned mot dalen
    const o = { L: L * m2, D: D * m2, wall: walls[i % 3], modern: true }, [x, z] = clearOfRoad(x0, z0, rot, o.L, o.D, (t === 'b' ? 6 : 3) * m2, pad); // arkene er fra 2023: skyv inntil 3 m (blokker 6 m) bort fra veiene i plankartet
    if (t === 'g' || t === 'c') house(K, x, z, rot, { ...o, H: 2.7 * m2, roof: 'flat', wall: i % 2 ? M.blackWood : M.warmWood, roofTop: M.sedum, glazed: false }); // sedumtak på garasjer og carporter
    else if (t === 'b') stepped(K, x, z, rot, { ...o, H: (etg - 1) * 3 * m2, roof: 'flat', setback: true, apt: true, balcony: true, roofTop: M.sedum, wall: i % 2 ? M.lime : M.warmWood }); // inntrukket toppetasje og hjørnebalkonger; parkering i sokkelen
    else if (saltak || t === 's') stepped(K, x, z, rot, { ...o, H: (t === 's' ? 6.2 : 5.8) * m2, pitch: 38, balcony: true }); // stramt saltak uten utstikk (B1 og B4 har saltak etter planen)
    else if (t === 'e' && i % 2 === 0) stepped(K, x, z, rot, { ...o, H: (6 + (i % 3) * 0.3) * m2, roof: 'flat', balcony: true, roofTop: i % 4 ? M.plinth : M.sedum }); // flatt tak, store glassfelt
    else stepped(K, x, z, rot, { ...o, H: (5.8 + (i % 3) * 0.3) * m2, roof: 'pult', balcony: true }); // pulttak, ulike høyder så tettstilte rekker ikke får sammenfallende takflater
  };
  // Trinn 1 – B1 (B03–B05): tomannsboliger med saltak parvis rundt felles garasjer langs internveiene
  zone('B1', PLAN.B1, plan(true));
  // Trinn 2 – Drømmehagen gårds- og friluftsbarnehage. Fotavtrykk og byggehøyder (k+) fra illustrasjonsplan barnehage 07.03.2023 (1:500),
  // georeferert mot BH-flaten i SOSI-plankartet. Tomten er flat i to nivåer (se scripts/build-terrain.mjs): byggene står på bakken under seg.
  const BH_BUILD = [ // [Ø, N, lengde langs 113°, bredde langs gata (23°), k+ (takhøyde moh.), kledning]
    [292332.2, 6714356.2, 24, 7.7, 30.2, 'g'], [292321.4, 6714355.3, 6.6, 2.9, 32.2, 'd'], [292320, 6714352.2, 6.6, 3.5, 30.8, 'g'], [292318.6, 6714346.6, 6.6, 8.1, 30.1, 'g'],
    [292335.8, 6714342.5, 16.5, 7, 33.5, 'd'], [292317.2, 6714339.8, 7.4, 5.7, 30.4, 'g'], [292311.8, 6714334.3, 7.5, 9.1, 30.1, 'g'], [292326, 6714332.6, 9.5, 11.8, 33.2, 'd'],
    [292345.5, 6714335.6, 7.2, 6.7, 33.1, 'd'], [292341.9, 6714324.7, 7.1, 16.5, 33.7, 'd'], [292306.1, 6714328.7, 3.3, 6, 32.2, 'd'], [292309.6, 6714327.2, 4.1, 6, 30.2, 'g'],
    [292319.3, 6714321.6, 11.3, 7.5, 27.7, 't'], [292304, 6714319.9, 7.5, 7.8, 27.1, 't'], [292326.3, 6714318.6, 3.4, 7.5, 29.4, 'g'], [292313.5, 6714316.8, 7.5, 6.2, 27.1, 't'],
    [292300.8, 6714315.3, 6.6, 3.5, 27.8, 't'], [292311.3, 6714309.5, 7.2, 9.1, 27.1, 't'], [292299.4, 6714312.2, 6.6, 2.9, 29.2, 'g'], [292298.5, 6714308, 7.4, 5.9, 27.1, 't'],
    [292296.2, 6714300.8, 7.5, 9.4, 27.1, 't'], [292307.7, 6714303, 3.6, 6, 27.7, 't'], [292311.2, 6714301.5, 3.6, 6, 29.1, 'g'], [292329.5, 6714349.5, 6.5, 9, 30.1, 'g'],
    [292291.3, 6714294.7, 7.5, 6, 30.2, 'stilt']];
  // flate som følger terrenget (også trappetrinnet mellom nivåene): rutenett på 1,5 m innenfor et polygon i UTM
  function groundPoly(K, mat, poly, lift = 0.02, cell = 1.5) {
    const es = poly.map(p => p[0]), ns = poly.map(p => p[1]), pos = [], V = (e, n) => { const [x, z] = toW(e, n); pos.push(x, Math.max(groundY(x, z), WL) + lift, z); };
    for (let e = Math.min(...es); e < Math.max(...es); e += cell) for (let n = Math.min(...ns); n < Math.max(...ns); n += cell) {
      if (!inPoly(poly, e + cell / 2, n + cell / 2)) continue;
      V(e, n); V(e + cell, n); V(e + cell, n + cell); V(e, n); V(e + cell, n + cell); V(e, n + cell); // mot klokka sett ovenfra (z = sør)
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); addPart(K, mat, g);
  }
  zone('BH', [[292320, 6714330]], K => {
    const rot = -23 * Math.PI / 180, CLAD = { t: M.timber, g: M.greyWood, d: M.darkWood };
    groundPoly(K, M.lawn, BH_POLY, 0.016); groundPoly(K, M.tarmac, BH_PARK, 0.02);
    // parkering (38 plasser): oppstillingsstriper
    { const [a, b, c, d] = BH_PARK.map(([e, n]) => toW(e, n)), y = groundY(...toW(292348, 6714372)) + 0.026;
      for (let i = 1; i < 16; i++) { // to rader med plasser langs langsidene, oppmerket på tvers
        const t = i / 16, top = [lerp(a[0], b[0], t), lerp(a[1], b[1], t)], bot = [lerp(d[0], c[0], t), lerp(d[1], c[1], t)], vx = bot[0] - top[0], vz = bot[1] - top[1], r = Math.atan2(vx, vz), l = Math.hypot(vx, vz) * 0.3;
        box(K, M.lime, 0.012, 0.004, l, top[0] + vx * 0.15, y, top[1] + vz * 0.15, r); box(K, M.lime, 0.012, 0.004, l, bot[0] - vx * 0.15, y, bot[1] - vz * 0.15, r);
      } }
    // byggene: tre i tre nyanser (gyllen, gråpatinert og mørkbeiset), flate tak, store vindusfelt
    for (const [e, n, L, D, k, c] of BH_BUILD) {
      const [x, z] = toW(e, n), hm = Math.max(23.9, hAt(x, z)), H = Math.max(2.8, k - hm) * m2;
      // gulv på bakken midt under bygget (bygg over trappetrinnet får synlig sokkel mot nedre nivå, slik snittene viser)
      if (c !== 'stilt') { house(K, x, z, rot, { L: L * m2, D: D * m2, H, roof: 'flat', wall: CLAD[c], lit: 0.55, roofTop: M.sedum, y0: groundY(x, z) + 0.2 * m2, floors: Math.min(2, Math.max(1, Math.round(H / (3.2 * m2)))) }); continue; }
      // utkraget klasserom på søyler (illustrasjonen 2026), med åpent, overbygd lekeområde under
      const [lo, hi] = groundSpan(x, z, rot, L * m2, D * m2), y1 = hi + 3 * m2, P = (lx, ly, lz) => { const [a, b] = loc(x, z, rot, lx, lz); return [a, ly, b]; };
      box(K, M.darkWood, L * m2, H - 3 * m2, D * m2, x, y1 + (H - 3 * m2) / 2, z, rot);
      for (const sgn of [-1, 1]) windows(K, P, rot, y1 + 1.6 * m2, L * 0.86 * m2, sgn * (D / 2 + 0.01) * m2, 0.7);
      box(K, M.roof, (L + 0.4) * m2, 0.22 * m2, (D + 0.4) * m2, x, y1 + H - 3 * m2 + 0.11 * m2, z, rot);
      for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const [px, , pz] = P(a * (L / 2 - 0.4) * m2, 0, b * (D / 2 - 0.4) * m2), gy = groundY(px, pz) - 0.05; box(K, M.timber, 0.3 * m2, y1 - gy, 0.3 * m2, px, (y1 + gy) / 2, pz, rot); }
      footprints.push([x, z, Math.max(L, D) * m2 * 0.5 + 0.1]);
    }
    // den overbygde gata: belegg, trapp i gata og pergola av limtredragere (illustrasjon 2018)
    const [s0x, s0z] = toW(292303.9, 6714307), [s1x, s1z] = toW(292327.7, 6714352.3), sLen = Math.hypot(s1x - s0x, s1z - s0z), sRot = Math.atan2(s1z - s0z, s1x - s0x), sw = 3.6 * m2;
    const SP = (t, o) => [lerp(s0x, s1x, t) + Math.sin(sRot) * o, lerp(s0z, s1z, t) - Math.cos(sRot) * o];
    plate(K, M.paving, (s0x + s1x) / 2, (s0z + s1z) / 2, -sRot, sLen, sw);
    for (let t = 0.02; t <= 0.99; t += 2.4 * m2 / sLen) {
      const [cx, cz] = SP(t, 0), gy = Math.max(groundY(...SP(t, -sw / 2)), groundY(...SP(t, sw / 2))), top = gy + 3.4 * m2;
      box(K, M.timber, 0.28 * m2, 0.45 * m2, sw + 1.2 * m2, cx, top, cz, -sRot); // dragere på tvers av gata
      if (Math.round(t * sLen / (2.4 * m2)) % 2 === 0) for (const sd of [-1, 1]) { const [px, pz] = SP(t, sd * (sw / 2 + 0.3 * m2)), py = groundY(px, pz) - 0.05; box(K, M.timber, 0.25 * m2, top - py, 0.25 * m2, px, (top + py) / 2, pz, -sRot); }
    }
    // lekeplass på nedre nivå: sandkasse, klatrehytte i stokker (illustrasjonen 2026), huske og lekehytte
    const play = ([e, n], f) => { const [x, z] = toW(e, n); f(x, z, groundY(x, z)); footprints.push([x, z, 0.15]); };
    play([292301.2, 6714281.9], (x, z, y) => { box(K, M.deck, 3.4 * m2, 0.3 * m2, 3.4 * m2, x, y + 0.15 * m2, z, rot); box(K, M.sand, 3 * m2, 0.32 * m2, 3 * m2, x, y + 0.18 * m2, z, rot); });
    play([292312.7, 6714286.4], (x, z, y) => { const L = 3.2 * m2, ht = 2.6 * m2, sl = Math.hypot(ht, 1.6 * m2), a = Math.atan2(ht, 1.6 * m2); for (const sd of [-1, 1]) { const [px, pz] = loc(x, z, rot, 0, sd * 0.8 * m2); box(K, M.timber, L, 0.18 * m2, sl, px, y + ht / 2, pz, rot, sd * (Math.PI / 2 - a)); } });
    play([292326.3, 6714299.1], (x, z, y) => { for (const sd of [-1, 1]) { const [px, pz] = loc(x, z, rot, sd * 1.6 * m2, 0); box(K, M.darkWood, 0.16 * m2, 2.4 * m2, 1.4 * m2, px, y + 1.2 * m2, pz, rot); } box(K, M.darkWood, 3.4 * m2, 0.16 * m2, 0.16 * m2, x, y + 2.4 * m2, z, rot); });
    play([292326.3, 6714305.9], (x, z, y) => house(K, x, z, rot, { L: 2.4 * m2, D: 2 * m2, H: 1.6 * m2, wall: M.timber, pitch: 40, lit: 0, glazed: false, ov: 0.25 * m2 }));
    // lavt gjerde i tre rundt uteområdet (ikke langs parkeringen)
    for (let i = 0; i < BH_POLY.length - 2; i++) {
      const [ax, az] = toW(...BH_POLY[i]), [bx, bz] = toW(...BH_POLY[i + 1]), len = Math.hypot(bx - ax, bz - az), r = Math.atan2(az - bz, bx - ax), n = Math.max(1, Math.round(len / 0.14));
      for (let j = 0; j <= n; j++) { const px = lerp(ax, bx, j / n), pz = lerp(az, bz, j / n), py = groundY(px, pz); box(K, M.deck, 0.012, 1.2 * m2, 0.012, px, py + 0.6 * m2, pz); }
      const ya = groundY(ax, az) + 1.05 * m2, yb = groundY(bx, bz) + 1.05 * m2; box(K, M.deck, len, 0.012, 0.01, (ax + bx) / 2, (ya + yb) / 2, (az + bz) / 2, r, 0);
    }
    // hentesone fra parkeringen langs hovedinngangen
    { const pts = [[292331.6, 6714364.5], [292347.2, 6714357.7], [292350.9, 6714352.2], [292350.4, 6714345.8], [292346.3, 6714343]].map(([e, n]) => toW(e, n));
      const r = ribbon(pts, 0.14, { lift: 0.03 }); addPart(K, trail, r.g); }
    // trær holdes unna tomten; noen løvtrær langs kanten som på planen
    for (let i = 0; i < BH_POLY.length; i++) { const [x, z] = toW(...BH_POLY[i]); footprints.push([x, z, 0.12]); }
    for (let e = 292272; e < 292370; e += 6) for (let n = 6714274; n < 6714392; n += 6) if (inPoly(BH_POLY, e, n) || inPoly(BH_PARK, e, n)) footprints.push([...toW(e, n), 0.14]);
    [[292290, 6714282], [292279, 6714291], [292296, 6714326], [292302, 6714342], [292352, 6714326], [292340, 6714302], [292330, 6714287], [292318, 6714279], [292358, 6714340], [292306, 6714296]].forEach(([e, n]) => parkTrees.push(toW(e, n)));
    [[0.35, 0], [0.65, 0], [0.5, 1.2]].forEach(([t]) => lamps.push(SP(t, 0)));
  });
  // Trinn 3 – B4: rekkehus, eneboliger og en seksmannsbolig rundt torvhuset i tørrlødd stein
  zone('B4', PLAN.B4, plan(true));
  { // Torvhuset: murt i tørrlødd stein
    const [x, z] = toW(292242, 6714464), s = slopeAz(x, z), K = kit();
    const p = clearOfRoad(x, z, s, 9 * m2, 6 * m2); house(K, ...p, s, { L: 9 * m2, D: 6 * m2, H: 2.6 * m2, wall: M.stone, pitch: 35, lit: 0 }); bake(K, zones.B4.g); zones.B4.torv = p;
  }
  // Trinn 4 – B3: avtrappede rekkehus nederst, leilighetsbygg med valmtak og parkering i sokkelen øverst
  zone('B3', PLAN.B3, plan(false, 2 * m2 - 0.05)); // B3: minst 2 m fra veikant (minus margen veimasken allerede har)
  // Trinn 5 – B2 «Havråtunet»: rekkehusklynger og kompakte eneboliger rundt grøntdraget
  zone('B2', PLAN.B2, plan(false));
  { // lys gangbro over grøntdraget, der illustrasjonsplanen for B2 viser den
    const [x0, z0] = toW(292215.5, 6714357.4), [x1, z1] = toW(292227.7, 6714363.6), K = kit(), len = Math.hypot(x1 - x0, z1 - z0), rot = Math.atan2(z0 - z1, x1 - x0);
    const xx = (x0 + x1) / 2, zz = (z0 + z1) / 2, [, hi] = groundSpan(xx, zz, rot, len, 0.1), y = hi + 0.07;
    box(K, M.lime, len, 0.03, 0.09, xx, y, zz, rot);
    for (const sd of [-1, 1]) { const [rx, rz] = loc(xx, zz, rot, 0, sd * 0.045); box(K, M.rail, len, 0.035, 0.008, rx, y + 0.032, rz, rot); }
    for (let k = -2; k <= 2; k++) { const [px, pz] = loc(xx, zz, rot, k * len * 0.24, 0), gy = groundY(px, pz) - 0.06; box(K, M.plinth, 0.022, y - gy, 0.022, px, (y + gy) / 2, pz, rot); }
    bake(K, zones.B2.g);
  }
  // Videre etapper i vest og nordvest – halvtransparente kapasitetsvolumer (de to gamle plassholderne i skråningen over B2/B4 er fjernet)
  zone('BT', [[291855, 6714432], [291931, 6714563], [291999, 6714763]], (K, x, z, k, s) => {
    const n = 3;
    for (let i = 0; i < n; i++) { const [px, pz] = loc(x, z, s, (i - (n - 1) / 2) * 1.0, 0), [lo] = groundSpan(px, pz, s, 20 * m2, 14 * m2); box(K, M.future, 20 * m2, 11 * m2, 14 * m2, px, lo + 5.5 * m2, pz, s); footprints.push([px, pz, 0.55]); }
  });
  zones.BT.g.children.forEach(m => { const e = new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry, 30), edgeMat); e.computeLineDistances(); m.add(e); });
  // Hvert delområde får egne materialkopier, så trinnvelgeren kan tone ned ett område om gangen. Bare tente vindusfelter og lykter lyser om kvelden.
  const glowMats = [M.glassLit, M.lamp];
  Object.values(zones).forEach(z => {
    const map = new Map();
    z.g.traverse(o => {
      if (!o.isMesh) return;
      if (!map.has(o.material)) { const c = o.material.clone(); map.set(o.material, c); if (o.material === M.glassLit) glowMats.push(c); }
      o.material = map.get(o.material);
    });
    z.mats = [...map.values()]; z.k = 1;
  });

  // BMX-anlegget (f_AI, ca. 5 000 m²): grusbane med hopp og doseringer
  {
    const [cx, cz] = toW(291987, 6714436), pts = [];
    for (let i = 0; i <= 64; i++) { const a = i / 64 * Math.PI * 2, r = 1 + 0.25 * Math.sin(a * 3); pts.push(new THREE.Vector3(cx + Math.cos(a) * r * 1.1, 0, cz + Math.sin(a) * r * 0.75)); }
    const curve = new THREE.CatmullRomCurve3(pts, true), p = [], idx = [], NS = 240;
    for (let i = 0; i <= NS; i++) {
      const u = (i % NS) / NS, q = curve.getPointAt(u), t = curve.getTangentAt(u), w = 0.09, nx = -t.z * w, nz = t.x * w, bump = Math.max(0, Math.sin(u * Math.PI * 18)) ** 3 * 0.05, bank = Math.sin(u * Math.PI * 6) * 0.02;
      p.push(q.x + nx, yAt(q.x + nx, q.z + nz) + 0.03 + bump + bank, q.z + nz, q.x - nx, yAt(q.x - nx, q.z - nz) + 0.03 + bump - bank, q.z - nz);
      stamp(q.x, q.z, 0.15);
      if (i < NS) { const k = i * 2; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(idx); g.computeVertexNormals();
    const bmx = new THREE.Mesh(g, M.path); bmx.receiveShadow = bmx.castShadow = true; world.add(bmx);
  }

  const pk = toW(meta.peak.e, meta.peak.n);
  // ---------- Kontekst: eksisterende bebyggelse i Mjåtveitmarka og gården med naust i Mjåtveitstø ----------
  // Plassering, størrelse og mønets retning avlest fra grunnkartet i plankart 17018 og flyfoto (UTM32). Stilisert og nedtonet.
  {
    const K = kit(), g = new THREE.Group(); world.add(g);
    const free = (x, z, rot, L, D, pad = 1 * m2) => Math.abs(x) < S / 2 - 0.3 && Math.abs(z) < S / 2 - 0.3 && hAt(x, z) > 2 && !onRoad(x, z, rot, L, D, pad);
    const dark = { cap: M.roof, lit: 0.3, ov: 0.3 * m2 };
    // Mjåtveitmarka: rekkehusrekker [Ø, N, lengde m, mønets retning], 10 m dype, seksjoner på ca. 6,5 m med hagestripe mot sør/vest
    const ROWS = [[292562.8, 6714563.5, 24, 107.3], [292567.6, 6714544.1, 40, 108.5], [292567.3, 6714523.5, 48, 107.7], [292556.3, 6714505.2, 46, 114.3], [292544.4, 6714482.3, 44, 104],
      [292535.1, 6714457.9, 42, 90], [292536.7, 6714435.1, 44, 85], [292540.8, 6714410.7, 40, 85], [292562, 6714388, 42, 92], [292552.5, 6714368.4, 40, 100],
      [292590, 6714557, 48, 147.5], [292603.5, 6714510, 42, 22.7], [292608.4, 6714433, 22, 21.8], [292608.9, 6714393.3, 17, 29], [292614.4, 6714365.7, 13, 38.8],
      [292580.7, 6714416.4, 40, 163.7], [292581.3, 6714622.2, 42, 111], [292577.9, 6714603.7, 42, 113.7], [292580.7, 6714586.6, 19, 86.8], [292597.9, 6714682.3, 23, 22.8], [292593.3, 6714732.8, 16.6, 114.2]];
    ROWS.forEach(([e, n, len, brg], r) => {
      const [cx, cz] = toW(e, n), rot = rotOf(brg), units = Math.max(2, Math.round(len / 6.5)), uL = len / units * m2, wall = r % 3 === 2 ? M.greyWood : M.lime;
      for (let u = 0; u < units; u++) {
        const [x, z] = loc(cx, cz, rot, (u - (units - 1) / 2) * uL, (u % 2) * 0.6 * m2);
        if (!free(x, z, rot, uL, 10 * m2)) continue;
        house(K, x, z, rot, { ...dark, L: uL - 0.3 * m2, D: 10 * m2, H: 5.6 * m2, wall, pitch: 24 });
        const [gx, gz] = loc(x, z, rot, 0, 7.6 * m2);
        if (!onRoad(gx, gz, rot, uL, 4.6 * m2, 0)) plate(K, M.lawn, gx, gz, rot, uL - 0.4 * m2, 4.6 * m2);
      }
    });
    // blokker og større bygg med flatt tak: [Ø, N, L, D, retning, høyde m]
    [[292588, 6714308.7, 20, 15, 121, 11], [292603.5, 6714286.8, 20, 15, 121, 11], [292601.8, 6714259.1, 20, 15, 121, 11], [292603.5, 6714231.4, 20, 15, 121, 11], [292588, 6714207, 20, 15, 121, 11],
      [292562, 6714294, 60, 16, 165, 9], [292530.2, 6714709.7, 34, 26, 172, 8], [292530.5, 6714667.8, 30, 23, 175, 8], [292546.5, 6714661.7, 48, 14, 12, 8], [292586.4, 6714703.2, 24, 20, 100, 8], [292582.5, 6714656.2, 21.5, 13, 86, 8]]
      .forEach(([e, n, L, D, brg, H], i) => { const [x, z] = toW(e, n), rot = rotOf(brg); if (free(x, z, rot, L * m2, D * m2)) house(K, x, z, rot, { ...dark, L: L * m2, D: D * m2, H: H * m2, roof: 'flat', wall: i % 2 ? M.greyWood : M.lime }); });
    // eneboliger: [Ø, N, L, D, retning]
    [[292479.1, 6714576.6, 10, 8, 78], [292475.4, 6714543.6, 10.4, 9.5, 97.7], [292510.7, 6714517, 11, 8.3, 95.6], [292490.3, 6714510, 12, 10, 100], [292474.7, 6714767.9, 10, 9, 105],
      [292508.7, 6714635.3, 14, 10, 100.7], [292503, 6714597.9, 12, 8, 95], [292475.1, 6714588.7, 12, 9, 165], [292492.2, 6714352, 14, 11, 132.5], [292496.8, 6714336.3, 9.8, 8, 160.7],
      [292474.9, 6714270.9, 12, 7, 131], [292515.9, 6714252.8, 10, 7, 46], [292535.9, 6714252, 10, 8, 49], [292497, 6714282, 12, 10, 160], [292548, 6714216.8, 9, 6.4, 171.6],
      [292524.7, 6714058, 12, 12, 90], [292527, 6714017.7, 13, 13, 90], [292565.6, 6714069, 16, 10, 90], [292531, 6714133, 11, 9, 90]]
      .forEach(([e, n, L, D, brg], i) => { const [x, z] = toW(e, n), rot = rotOf(brg); if (free(x, z, rot, L * m2, D * m2)) house(K, x, z, rot, { ...dark, L: L * m2, D: D * m2, H: 5.8 * m2, wall: [M.lime, M.greyWood, M.darkWood][i % 3], pitch: 30 }); });
    // eksisterende bustader rundt og i B4 («Eksisterande bustad» i delfeltarkene, kontrollert mot flyfoto): [Ø, N, L, D, retning]; små bygg er garasjer/uthus
    [[292278.1, 6714322.3, 9, 8.8, 42.4], [292316.2, 6714410.4, 16.9, 9.5, 37.9], [292331.5, 6714614.5, 10.7, 9.5, 26.6], [292334.3, 6714454.1, 28.8, 13.2, 25.6],
      [292348.9, 6714394.7, 27.6, 12.5, 119.7], [292384, 6714392.2, 11.3, 7.6, 124.5], [292389.8, 6714555.6, 17.4, 9, 163.5], [292401.1, 6714371, 18, 13, 25.7],
      [292416.7, 6714356.4, 12.1, 7.2, 23.2], [292423.4, 6714405.3, 6.1, 4.9, 111.8], [292423.5, 6714384.8, 19.2, 7.3, 40.6], [292428, 6714397.8, 5.8, 5.5, 39.1],
      [292431.3, 6714520.6, 18.3, 12.1, 128.2], [292433.7, 6714413.7, 7.7, 7.3, 120.1], [292440.5, 6714364, 10.3, 10, 132.3], [292444, 6714525.7, 10.3, 7.4, 135]]
      .forEach(([e, n, L, D, brg], i) => { const [x, z] = toW(e, n), rot = rotOf(brg), small = L * D < 45; if (free(x, z, rot, L * m2, D * m2, 0.3 * m2)) stepped(K, x, z, rot, { ...dark, maxPlinth: 3 * m2, L: L * m2, D: D * m2, H: (small ? 3.2 : 5.8) * m2, wall: [M.greyWood, M.lime, M.darkWood][i % 3], pitch: small ? 25 : 30 }); }); // trappes ned bratte tomter i stedet for høy sokkel
    // felles grøntarealer mellom rekkene, med sandkasse og huske
    for (const [e, n, L, D, brg] of [[292560, 6714351, 40, 12, 95], [292568, 6714440, 11, 13, 90]]) {
      const [x, z] = toW(e, n), rot = rotOf(brg), at = lx => { const [px, pz] = loc(x, z, rot, lx * m2, 0); return [px, groundY(px, pz), pz]; };
      plate(K, M.lawn, x, z, rot, L * m2, D * m2);
      { const [px, py, pz] = at(-L * 0.25); box(K, M.deck, 3.4 * m2, 0.3 * m2, 3.4 * m2, px, py + 0.15 * m2, pz, rot); box(K, M.sand, 3 * m2, 0.32 * m2, 3 * m2, px, py + 0.18 * m2, pz, rot); }
      { const [px, py, pz] = at(L * 0.2); for (const sd of [-1, 1]) { const [qx, qz] = loc(px, pz, rot, sd * 1.6 * m2, 0); box(K, M.darkWood, 0.16 * m2, 2.4 * m2, 1.4 * m2, qx, py + 1.2 * m2, qz, rot); } box(K, M.darkWood, 3.4 * m2, 0.16 * m2, 0.16 * m2, px, py + 2.4 * m2, pz, rot); }
    }
    // Mjåtveitstø: våningshus, låve med tilbygg og to uthus [Ø, N, L, D, retning, høyde m, kledning, tente vinduer]
    [[292212.5, 6714108.7, 11, 9, 90, 6.2, M.lime, 0.4], [292243.7, 6714120.3, 15, 10, 10, 7.5, M.darkWood, 0], [292251.8, 6714115.6, 6.5, 4.6, 10, 3.6, M.darkWood, 0],
      [292220.7, 6714087.9, 3.3, 3, 10, 2.6, M.greyWood, 0], [292234, 6714062.3, 5.5, 4, 10, 3, M.timber, 0]]
      .forEach(([e, n, L, D, brg, H, wall, lit]) => house(K, ...toW(e, n), rotOf(brg), { L: L * m2, D: D * m2, H: H * m2, wall, lit, glazed: lit > 0, cap: M.roof, pitch: 36, ov: 0.4 * m2 }));
    // naustene i vika: to grupper med gavlen mot sjøen
    for (const [e, n, brg, D] of [[292214.6, 6714022.4, 18, 4.5], [292220.2, 6714021.4, 18, 4.5], [292224.5, 6714019.3, 18, 4.5], [292202.9, 6714010.8, 170, 3.6], [292206.1, 6714013.3, 170, 3.6]])
      house(K, ...toW(e, n), rotOf(brg), { L: 8.5 * m2, D: D * m2, H: 2.6 * m2, wall: M.darkWood, cap: M.roof, pitch: 38, lit: 0, glazed: false, ov: 0.3 * m2 });
    // liten brygge ut fra vika, bare om enden faktisk står i sjøen
    { const [x0, z0] = toW(292200, 6714002), up = slopeAz(x0, z0), dx = -Math.sin(up), dz = -Math.cos(up), len = 12 * m2, bx = x0 + dx * len / 2, bz = z0 + dz * len / 2, rot = Math.atan2(dx, dz) - Math.PI / 2;
      if (hAt(x0 + dx * len, z0 + dz * len) < 0.5) {
        box(K, M.deck, len, 0.35 * m2, 2.4 * m2, bx, WL + 0.6 * m2, bz, rot);
        for (let k = 0; k < 4; k++) { const t = (k / 3 - 0.5) * len; for (const sd of [-1, 1]) { const [px, pz] = loc(bx, bz, rot, t, sd * 1 * m2); box(K, M.plinth, 0.25 * m2, 3 * m2, 0.25 * m2, px, WL - 0.8 * m2, pz); } }
      } }
    bake(K, g);
  }

  // Pullerter og gatelys: jevnt langs hovedveien og internveiene (ikke FV564), i tunene og i parktunet i B3
  {
    const spots = lamps.map(([x, z]) => [x, Math.max(groundY(x, z), WL), z]);
    roadLines.slice(1).forEach(({ w, line }) => { for (let i = 6; i < line.length - 2; i += 11) { const a = line[i - 1], b = line[i + 1], l = Math.hypot(b.x - a.x, b.z - a.z) || 1; spots.push([line[i].x - (b.z - a.z) / l * (w / 2 + 0.03), line[i].y, line[i].z + (b.x - a.x) / l * (w / 2 + 0.03)]); } });
    const geo = mergeGeometries([clean(new THREE.CylinderGeometry(0.005, 0.007, 0.1, 6).translate(0, 0.03, 0)), clean(new THREE.SphereGeometry(0.016, 8, 6).translate(0, 0.09, 0))]);
    const lampMesh = new THREE.InstancedMesh(geo, M.lamp, spots.length), o = new THREE.Object3D();
    spots.forEach((p, i) => { o.position.set(...p); o.updateMatrix(); lampMesh.setMatrixAt(i, o.matrix); });
    world.add(lampMesh);
  }

  // ---------- Arkitektmodell-trær: slank mørk stamme og en myk krone av sammenslåtte kuler ----------
  {
    const vc = (g, hex) => { const n = clean(g), col = new THREE.Color(hex), a = new Float32Array(n.attributes.position.count * 3); for (let i = 0; i < a.length; i += 3) a.set([col.r, col.g, col.b], i); n.setAttribute('color', new THREE.BufferAttribute(a, 3)); return n; };
    // indeksert: kulene deler hjørnepunkter, ~5× færre verteksberegninger per tre (trærne er den tyngste delen av bildet)
    const tree = (hex, balls) => mergeVertices(mergeGeometries([vc(new THREE.CylinderGeometry(0.007, 0.012, 0.2, 5).translate(0, 0.1, 0), 0x3a332b), ...balls.map(([r, x, y, z]) => vc(new THREE.IcosahedronGeometry(r, 2).translate(x, y, z), hex))]));
    const kinds = [
      tree(0x4a7339, [[0.1, 0, 0.25, 0], [0.075, 0.05, 0.31, 0.02], [0.07, -0.05, 0.3, -0.03], [0.062, 0, 0.37, 0]]),
      tree(0x5c8142, [[0.095, -0.015, 0.24, 0], [0.08, 0.05, 0.27, -0.03], [0.072, 0, 0.33, 0.025]]),
      tree(0x355a33, [[0.082, 0, 0.23, 0], [0.066, 0.012, 0.32, 0], [0.047, 0, 0.4, 0.008]]) // høyere, smalere furu
    ];
    const treeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96 });
    const lists = [[], [], []];
    const free = (x, z) => Math.abs(x) < S / 2 - 0.25 && Math.abs(z) < S / 2 - 0.25 && hAt(x, z) > 2.5 && !roadAt(x, z) && !roadAt(x + 0.1, z) && !roadAt(x - 0.1, z) && !roadAt(x, z + 0.1) && !roadAt(x, z - 0.1) && footprints.every(([fx, fz, r]) => (fx - x) ** 2 + (fz - z) ** 2 > (r + 0.14) ** 2);
    const taken = new Set(), add = (x, z, k) => { const key = Math.round(x / 0.13) + ':' + Math.round(z / 0.13); if (taken.has(key) || !free(x, z)) return false; taken.add(key); lists[k].push([x, z]); return true; };
    // naturlige skogholt: holt-sentre i skogbeltene, trær tettest mot midten, samme treslag dominerer i hvert holt
    for (let t = 0, total = 0; t < 4000 && total < 1700; t++) {
      const cx = (rng() - 0.5) * S, cz = (rng() - 0.5) * S; if (forestAt(cx, cz) < 0.45 || !free(cx, cz)) continue;
      const main = rng() * 3 | 0, R = 0.25 + rng() * 0.6;
      for (let i = 0, n = 6 + R * 28; i < n; i++) { const a = rng() * 6.2832, r = rng() * R, x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r; if (forestAt(x, z) > 0.2 && add(x, z, rng() < 0.75 ? main : rng() * 3 | 0)) total++; }
    }
    // små grupper i kanten av tunene
    for (const q of Object.values(zones)) for (let i = 0; i < 9; i++) { const a = rng() * 6.28, r = q.r * (0.5 + rng() * 0.5), cx = q.ctr.x + Math.cos(a) * r, cz = q.ctr.z + Math.sin(a) * r; for (let k = 0; k < 3; k++) add(cx + (rng() - 0.5) * 0.4, cz + (rng() - 0.5) * 0.4, 1); }
    parkTrees.forEach(([x, z]) => lists[1].push([x, z]));
    const o = new THREE.Object3D(), tc = new THREE.Color();
    lists.forEach((list, k) => {
      const im = new THREE.InstancedMesh(kinds[k], treeMat, list.length);
      list.forEach(([x, z], i) => { const s = 0.62 + rng() * 0.45; o.position.set(x, groundY(x, z) - 0.025, z); o.rotation.set(0, rng() * 6.28, 0); o.scale.set(s, s * (0.9 + rng() * 0.25), s); o.updateMatrix(); im.setMatrixAt(i, o.matrix); const v = 0.9 + rng() * 0.2; im.setColorAt(i, tc.setRGB(v, v, v)); });
      im.castShadow = im.receiveShadow = true; world.add(im);
    });
  }


  // Markør rundt valgt delområde
  const selRing = new THREE.Mesh(new THREE.RingGeometry(0.97, 1.0, 96).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xe8c24a, transparent: true, opacity: 0.95, depthWrite: false, side: THREE.DoubleSide, fog: false }));
  selRing.visible = false; selRing.renderOrder = 4; world.add(selRing);

  // Stedsetiketter (kapittel 02 og lagene). Plassering fra plankart og terrengdata.
  const coastP = (p => [p.x, p.z])(roadLines.coast[Math.floor(roadLines.coast.length * 0.45)]);
  const poiPts = {
    topp: new THREE.Vector3(pk[0], yAt(...pk) + 0.5, pk[1]), kyststi: new THREE.Vector3(coastP[0], yAt(...coastP) + 0.3, coastP[1]),
    bmx: new THREE.Vector3(...((p => [p[0], yAt(...p) + 0.4, p[1]])(toW(291987, 6714436)))), torvhuset: new THREE.Vector3(zones.B4.torv[0], yAt(...zones.B4.torv) + 0.5, zones.B4.torv[1]),
    steingard: new THREE.Vector3(...((p => [p[0], yAt(...p) + 0.3, p[1]])(toW(291978, 6714222)))), barnehage: zones.BH.top.clone()
  };

  // Måker over fjorden
  const birds = [];
  {
    const wgeo = new THREE.BufferGeometry(); wgeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -0.1, 0, 0, 0.12, 0.42, 0.06, 0.02, 0.42, 0.06, 0.02, 0, 0, 0.12, 0.4, 0.06, 0.1, 0.42, 0.06, 0.02, 0.4, 0.06, 0.1, 0.85, 0, 0.14], 3));
    const bm = new THREE.MeshBasicMaterial({ color: 0xc9ccc6, side: THREE.DoubleSide, fog: false });
    [[-12, 14, 9, 7, 0.12, 0], [-4, 16, 11, 6, -0.1, 2], [-14, 6, 13, 8, 0.09, 4]].forEach(([x, z, y, r, sp, ph]) => {
      const g = new THREE.Group(), l = new THREE.Mesh(wgeo, bm), rr = new THREE.Mesh(wgeo, bm); l.scale.x = -1; g.add(l, rr); g.scale.setScalar(0.6); world.add(g); birds.push({ g, l, r: rr, x, z, y, rad: r, sp, ph });
    });
  }

  // ---------- Stjerner, utsikt-kulisse ----------
  // Myke, runde stjerner (ShaderMaterial): variasjon i størrelse og farge, tones helt ut mot horisonten (uDome)
  const starU = { uA: { value: 0 }, uPR: { value: 1 }, uT: { value: 0 } };
  const starMat = dome => new THREE.ShaderMaterial({
    uniforms: { ...starU, uDome: { value: dome ? 1 : 0 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, premultipliedAlpha: true,
    vertexShader: `attribute float aSize, aPh; attribute vec3 aCol; uniform float uPR, uT, uDome; varying vec3 vC; varying float vK;
      void main(){ vec3 d = normalize(mat3(modelMatrix) * position);
        vK = mix(1.0, smoothstep(0.06, 0.3, d.y), uDome) * (0.82 + 0.18 * sin(uT * (0.6 + aPh) + aPh * 40.0)); vC = aCol;
        gl_PointSize = aSize * uPR; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform float uA; varying vec3 vC; varying float vK;
      void main(){ vec2 q = gl_PointCoord - 0.5; float r = dot(q, q) * 4.0; float a = exp(-r * 3.2) * (1.0 - smoothstep(0.7, 1.0, r));
        a *= uA * vK; if (a < 0.003) discard; gl_FragColor = vec4(vC * a, a); }` // < 1: ingen hard bloom
  });
  const starAttrs = (g, n, pos) => {
    const sz = [], col = [], ph = [], tint = [[0.86, 0.9, 1], [1, 0.97, 0.9], [1, 0.9, 0.78], [0.92, 0.94, 0.95]];
    for (let i = 0; i < n; i++) { const r = Math.random(); sz.push(2.2 + Math.pow(r, 5) * 4.4); const t = tint[Math.floor(Math.random() * tint.length)], b = 0.6 + Math.pow(r, 3) * 0.38; col.push(t[0] * b, t[1] * b, t[2] * b); ph.push(Math.random()); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aSize', new THREE.Float32BufferAttribute(sz, 1));
    g.setAttribute('aCol', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('aPh', new THREE.Float32BufferAttribute(ph, 1)); return g;
  };
  // Oversikt (ortografisk kamera): flat stjernebakgrunn bak modellen
  const flatPos = []; for (let i = 0; i < 900; i++) flatPos.push((Math.random() - 0.5) * 170, (Math.random() - 0.5) * 170, -150);
  const stars = new THREE.Points(starAttrs(new THREE.BufferGeometry(), 900, flatPos), starMat(false));
  stars.frustumCulled = false; camera.add(stars); scene.add(camera);
  // Fjordutsikt: ekte 360° kuppel sentrert på kameraet, roterer om himmelpolen (~60° N) med klokkeslettet
  const domePos = []; for (let i = 0; i < 4200; i++) { const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, s = Math.sqrt(1 - u * u); domePos.push(Math.cos(a) * s * 138, u * 138, Math.sin(a) * s * 138); }
  const starDome = new THREE.Points(starAttrs(new THREE.BufferGeometry(), 4200, domePos), starMat(true));
  starDome.frustumCulled = false; starDome.renderOrder = -9.5;
  const starPivot = new THREE.Group(); starPivot.rotation.x = -(90 - 60.4) * Math.PI / 180; starPivot.add(starDome); starPivot.visible = false; scene.add(starPivot);
  const vistaU = { top: { value: new THREE.Color() }, hor: { value: new THREE.Color() }, sea: waterU.uDeep, uA: { value: 0 } }; // samme farge-objekt som fjorden i modellen
  const vista = new THREE.Group(); vista.visible = false; scene.add(vista);
  const ridges = [];
  {
    const vs = 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
    const sky = new THREE.Mesh(new THREE.SphereGeometry(150, 40, 24), new THREE.ShaderMaterial({ side: THREE.BackSide, transparent: true, depthWrite: false, uniforms: vistaU, vertexShader: vs,
      fragmentShader: 'varying vec3 vP; uniform vec3 top, hor; uniform float uA; void main(){ float y = normalize(vP).y; gl_FragColor = vec4(mix(hor, top, pow(clamp(y * 1.5, 0.0, 1.0), 0.6)), uA); }' }));
    sky.renderOrder = -10; vista.add(sky);
    // samme tåke som modellvannet, så overgangen fra modell til kulisse ikke danner en lys «boks»
    const sea = new THREE.Mesh(new THREE.CircleGeometry(149, 64).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ transparent: true, fog: true, uniforms: Object.assign(THREE.UniformsUtils.clone(THREE.UniformsLib.fog), vistaU),
      vertexShader: '#include <fog_pars_vertex>\nvarying vec3 vP; void main(){ vP = position; vec4 mvPosition = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mvPosition;\n#include <fog_vertex>\n}',
      fragmentShader: '#include <fog_pars_fragment>\nvarying vec3 vP; uniform vec3 sea, hor; uniform float uA; void main(){ float r = length(vP.xz); gl_FragColor = vec4(mix(sea, hor, 0.12 + smoothstep(24.0, 145.0, r) * 0.7), uA);\n#include <fog_fragment>\n}' }));
    sea.position.y = WL; sea.renderOrder = -8; vista.add(sea);
    const fb = (x, y) => (Math.sin(x * 1.7 + y * 0.9) + Math.sin(x * 0.6 - y * 1.3) + 2) / 4;
    [[120, 10, 0.28, 3], [98, 6.3, 0.5, 7], [78, 3.3, 0.72, 11]].forEach(([R0, hMax, k, f], li) => {
      const n = 160, pos = [], idx = [];
      for (let i = 0; i <= n; i++) { const a = i / n * Math.PI * 2, h = hMax * (0.25 + 0.75 * fb(Math.cos(a) * f + li * 9, Math.sin(a) * f)); pos.push(Math.cos(a) * R0, h, Math.sin(a) * R0, Math.cos(a) * R0, -0.5, Math.sin(a) * R0); if (i < n) { const b = i * 2; idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); } }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, transparent: true, fog: false })); m.renderOrder = -9 + li * 0.1; vista.add(m); ridges.push([m, k]);
    });
  }
  // «Fjordutsikt»: fra toppen av Furefjellet mot Herdlefjorden i sørvest
  const EYE = { p: new THREE.Vector3(pk[0], yAt(...pk) + 1.1, pk[1]), az: 152, el: 4 };
  const VIEW_D = 6, VIEW_FOV = 56;

  // ---------- Kamera og lag ----------
  const narrow = () => window.innerWidth < 860;
  const pcam = new THREE.PerspectiveCamera(VIEW_FOV, 1, 0.05, 400); scene.add(pcam);
  let activeCam = camera, vb = 0; const dirV = new THREE.Vector3(), eyeV = new THREE.Vector3();
  const D = 34.64, rad = Math.PI / 180;
  let explore = false, exZoom = 1, detailId = null, layer = 'oversikt', chapterLayer = 'oversikt', prMin = false, previewId = null, phase = 'alle';
  const PHASE = { B1: 1, BH: 2, B4: 3, B3: 4, B2: 5, BT: 6 }; // utbyggingsrekkefølge
  const phaseOn = () => explore && !detailId && layer === 'delomrader' && phase !== 'alle';
  const prEl = document.getElementById('prospect');
  const panelShift = () => prEl ? ((prEl.offsetLeft + prEl.offsetWidth) / 2) / Math.max(window.innerWidth, 1) : 0.2;
  const freeMode = () => explore || !!detailId;
  const activeLayer = () => (freeMode() ? layer : chapterLayer);
  function viewFor() {
    const n = narrow(), off = { sx: detailId && !n ? panelShift() : 0, sy: n && detailId ? (prMin ? 0.02 : 0.22) : 0 };
    if (activeLayer() === 'utsikt' && freeMode()) {
      const a = EYE.az * rad, l = EYE.el * rad;
      return { az: EYE.az, el: EYE.el, view: true, tgt: new THREE.Vector3(EYE.p.x - Math.sin(a) * Math.cos(l) * VIEW_D, EYE.p.y - Math.sin(l) * VIEW_D, EYE.p.z - Math.cos(a) * Math.cos(l) * VIEW_D), zoom: camera.top / (VIEW_D * Math.tan(VIEW_FOV * rad / 2)), ...off };
    }
    if (detailId && zones[detailId]) { const z = zones[detailId]; return { az: 32, el: 38, tgt: z.ctr.clone(), zoom: clamp(9 / z.r, 0.9, 2.4) * exZoom * (n ? 0.7 : 1), ...off }; }
    if (phaseOn() && phase !== 'BT') { const z = zones[phase]; return { az: 32, el: 40, tgt: z.ctr.clone(), zoom: clamp(7 / z.r, 0.8, 1.8) * exZoom * (n ? 0.6 : 1), sx: 0, sy: 0 }; }
    if (explore) return { az: 32, el: 40, tgt: new THREE.Vector3(1, 1.3, 0), zoom: (n ? 0.5 : 0.62) * exZoom, sx: 0, sy: 0 };
    return pathView(camState.t);
  }
  // Kamerabane gjennom kapitlene (CatmullRom): az, el, zoom, mål x/y/z, forskyvning x/y
  let path = null;
  function buildCamPath() {
    const n = narrow(), c3 = zones.B3.ctr, c1 = zones.B1.ctr, K = [
      [32, 36, 0.5, 1, 1, 0, 0.12, -0.02],                   // 0   Oversikt
      [150, 22, 0.75, pk[0], 2, pk[1] + 4, 0.18, 0],         // 0.5 over Furefjellet mot fjorden
      [200, 30, 0.85, -2, 0.7, 6, 0.21, 0],                  // 1   Kvaliteter og natur (sør/vest, kyst og grøntdrag)
      [70, 30, 1.1, c1.x, 1.7, c1.z, 0.21, 0],               // 1.5 inn fra Mjåtveitmarka
      [30, 42, 1.05, c3.x + 2, 1.7, c3.z + 1, 0.21, 0],      // 2   Delområder
      [10, 70, 0.75, 2, 0.7, 0, -0.12, 0],                   // 2.5 planoversikt ovenfra (bildestripen), glir mot venstre
      [60, 34, 0.62, 1, 0.7, 0, -0.26, 0]                 // 3   Utvikling og kontakt
    ].map((k, i) => n ? [k[0], k[1], i ? Math.min(k[2] * 0.62, 0.46) : k[2], i ? 1 : k[3], k[4], i ? 0 : k[5], 0, i ? 0.26 : 0.04] : k); // smal skjerm: hele modellen får plass over teksten, aldri innzoomet og avkuttet
    const curve = (a, b, c) => new THREE.CatmullRomCurve3(K.map(k => new THREE.Vector3(k[a], k[b], k[c])), false, 'catmullrom', 0.5);
    path = { a: curve(0, 1, 2), t: curve(3, 4, 5), s: curve(6, 7, 7) };
  }
  const pa = new THREE.Vector3(), pt = new THREE.Vector3(), ps = new THREE.Vector3(), pathGoal = { tgt: pt };
  function pathView(t) {
    if (!path) buildCamPath();
    const u = clamp(t / 3, 0, 1); path.a.getPoint(u, pa); path.t.getPoint(u, pt); path.s.getPoint(u, ps);
    return Object.assign(pathGoal, { az: pa.x, el: pa.y, zoom: pa.z, sx: ps.x, sy: ps.y, view: false });
  }
  let chapter = 'oversikt', goal = viewFor(), onPath = 0;
  const cur = { az: 90, el: 50, tgt: goal.tgt.clone(), zoom: goal.zoom * 0.45, sx: goal.sx, sy: goal.sy };
  const refresh = () => { goal = viewFor(); };
  const drag = { az: 0, el: 0, tAz: 0, tEl: 0, last: 0 };
  let hasGLB = false, hold = true, speed = 1.1, hoverId = null;
  const CH_LAYER = { oversikt: 'oversikt', kvaliteter: 'gront', delomrader: 'delomrader', galleri: 'delomrader', utvikling: 'oversikt' };
  window.addEventListener('chapter', e => { chapter = e.detail; chapterLayer = CH_LAYER[chapter] || 'oversikt'; drag.tAz = drag.tEl = 0; });
  window.addEventListener('intro-start', () => { hold = false; setTimeout(() => { speed = 3.4; onPath = 0; }, 3000); });
  window.addEventListener('explore', e => { explore = e.detail; exZoom = 1; hoverId = null; if (!explore) drag.tAz = drag.tEl = 0; refresh(); });
  window.addEventListener('detail', e => { detailId = e.detail; exZoom = 1; hoverId = null; drag.tAz = drag.tEl = 0; refresh(); });
  window.addEventListener('phase', e => { phase = e.detail; exZoom = 1; refresh(); });
  window.addEventListener('layer', e => { if (e.detail === 'utsikt' || layer === 'utsikt') drag.tAz = 0; layer = e.detail; drag.tEl = 0; refresh(); });
  window.addEventListener('preview', e => { previewId = e.detail; });
  window.addEventListener('prospect-min', e => { prMin = !!e.detail; refresh(); });

  // ---------- Dra, zoom og klikk ----------
  const root = document.documentElement;
  const IGNORE = 'a,button,input,textarea,select,label,.list,.panel,.pin,.tabs,.mood,.cta,.brand,.explore-btn,.facts,.stats,.prospect,.layersel,.sunbar,.compare,.compare-btn,.sound';
  const OPEN = '.chapter,.hero,main,.col';
  const pointers = new Map(); let pinch = 0, ptr = null;
  const raycaster = new THREE.Raycaster(), ndc = new THREE.Vector2();
  function zoneAt(x, y) {
    ndc.set((x / W) * 2 - 1, -(y / H) * 2 + 1); raycaster.setFromCamera(ndc, activeCam);
    const hit = raycaster.intersectObjects(Object.values(zones).map(z => z.g), true)[0]; if (!hit) return null;
    let n = hit.object; while (n && !n.userData.zone) n = n.parent; return n ? n.userData.zone : null;
  }
  let hoverPending = null;
  function hoverTest() { const m = hoverPending; hoverPending = null; if (!m || !freeMode() || ptr) return; hoverId = m.target.closest && m.target.closest(IGNORE) ? null : zoneAt(m.x, m.y); root.classList.toggle('hoverhouse', !!hoverId); }
  window.addEventListener('pointerdown', e => {
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); }
    if (e.button > 0 || e.target.closest(IGNORE)) return;
    ptr = { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, moved: 0, touch: e.pointerType === 'touch', dir: null };
  });
  window.addEventListener('pointermove', e => {
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (freeMode() && pointers.size === 2) { const [a, b] = [...pointers.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) { exZoom = clamp(exZoom * d / pinch, 0.45, 4); refresh(); } pinch = d; return; }
    if (!coarse) {
      const t = e.target, open = t === document.body || t === root || (!!t.closest && !t.closest(IGNORE) && (freeMode() || t.matches(OPEN)));
      root.classList.toggle('grab', open && !(ptr && ptr.moved > 4));
      if (freeMode() && !ptr) { const first = !hoverPending; hoverPending = { x: e.clientX, y: e.clientY, target: t }; if (first) requestAnimationFrame(hoverTest); }
    }
    if (!ptr) return;
    const dx = e.clientX - ptr.x, dy = e.clientY - ptr.y; ptr.x = e.clientX; ptr.y = e.clientY; ptr.moved += Math.abs(dx) + Math.abs(dy);
    if (ptr.moved < 5) return;
    if (ptr.touch && !freeMode()) { // vanlig scroll på mobil: loddrett sveip scroller siden, bare tydelig vannrett sveip dreier modellen
      if (!ptr.dir) { if (ptr.moved < 10) return; ptr.dir = Math.abs(e.clientX - ptr.x0) > Math.abs(e.clientY - ptr.y0) * 1.3 ? 'h' : 'v'; }
      if (ptr.dir !== 'h') return;
    }
    drag.tAz -= dx * 0.28;
    if (!ptr.touch || freeMode()) drag.tEl = clamp(drag.tEl + dy * 0.18, freeMode() ? -20 : -14, freeMode() ? 30 : 16);
    drag.last = performance.now(); document.body.style.userSelect = 'none'; root.classList.add('grabbing'); root.classList.remove('grab');
  });
  const endPtr = e => {
    pointers.delete(e.pointerId); if (pointers.size < 2) pinch = 0;
    document.body.style.userSelect = ''; root.classList.remove('grabbing');
    if (ptr && ptr.moved < 6 && (chapter === 'delomrader' || freeMode()) && e.type === 'pointerup') { const id = zoneAt(e.clientX, e.clientY); if (id) window.dispatchEvent(new CustomEvent('pick', { detail: id })); }
    ptr = null;
  };
  window.addEventListener('pointerup', endPtr); window.addEventListener('pointercancel', endPtr);
  // delområde åpnet fra siden: hjulet blar (main.js lukker kortet), zoomer ikke
  window.addEventListener('wheel', e => { if (!freeMode() || (detailId && !explore) || (e.target.closest && e.target.closest('.prospect,.compare'))) return; e.preventDefault(); exZoom = clamp(exZoom * Math.exp(-e.deltaY * 0.0012), 0.45, 4); refresh(); }, { passive: false });
  const mouse = { x: 0, y: 0, cx: 0, cy: 0 };
  if (!coarse) window.addEventListener('pointermove', e => { mouse.x = (e.clientX / window.innerWidth - 0.5) * 2; mouse.y = (e.clientY / window.innerHeight - 0.5) * 2; });

  // ---------- Miljøkart (prosedyrelt, HDR overstyrer) ----------
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envU = { top: { value: new THREE.Color() }, hor: { value: new THREE.Color() }, bot: { value: new THREE.Color() }, sunCol: { value: new THREE.Color() }, sunDir: { value: new THREE.Vector3(-0.55, 0.65, 0.5).normalize() }, sunK: { value: 1 } };
  const envScene = new THREE.Scene();
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: envU,
    vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying vec3 vD; uniform vec3 top, hor, bot, sunCol, sunDir; uniform float sunK; void main(){ vec3 d = normalize(vD); vec3 c = d.y > 0.0 ? mix(hor, top, pow(d.y, 0.55)) : mix(hor, bot, pow(-d.y, 0.5)); c += sunCol * pow(max(dot(d, sunDir), 0.0), 18.0) * sunK; gl_FragColor = vec4(c, 1.0); }' })));
  const envC = { top: [0x6f9ad0, 0x0b1a3c], hor: [0xe6dccb, 0x35568c], bot: [0x3d4636, 0x0a1016], sun: [0xffd9a8, 0x8fb0ff] };
  const bakeEnv = i => { envU.top.value.set(envC.top[i]); envU.hor.value.set(envC.hor[i]); envU.bot.value.set(envC.bot[i]); envU.sunCol.value.set(envC.sun[i]); envU.sunK.value = i ? 0.8 : 2.4; return pmrem.fromScene(envScene, 0, 0.1, 100).texture; };
  let envDay = bakeEnv(0), envNight = bakeEnv(1); pmrem.dispose();
  scene.environment = envDay;
  const envMats = []; scene.traverse(o => { const m = o.material; if (m && m.isMeshStandardMaterial && !envMats.some(e => e[0] === m)) envMats.push([m, m.roughness >= 0.65 ? 0.3 : 1]); });

  // ---------- Sol (08–21), dag/kveld ----------
  let frames = 0, shadowBusy = 0, hourGoal = 14, hour = 14;
  window.addEventListener('hour', e => { hourGoal = clamp(+e.detail, 8, 22); });
  // Sommersol på Frekhaug (60,5° N): [klokke, kompassretning °, høyde over horisonten °]. Sol i sør ca. kl. 13:20 (sommertid).
  const SUN = [[8, 80, 19], [10.5, 120, 36], [13.3, 180, 52], [16, 238, 40], [19.5, 288, 15], [21, 306, 5], [22, 318, 1]];
  const sunAt = hr => { let i = 1; while (i < SUN.length - 1 && hr > SUN[i][0]) i++; const a = SUN[i - 1], b = SUN[i], t = clamp((hr - a[0]) / (b[0] - a[0]), 0, 1); return [lerp(a[1], b[1], t) * rad, lerp(a[2], b[2], t) * rad]; };
  const SK = [[8, 0xd6e0f2, 2.0], [10, 0xfff0dc, 2.9], [13, 0xffefd2, 3.25], [17, 0xffd9a8, 2.95], [19.5, 0xffbb84, 2.4], [21, 0xffb47c, 1.1], [21.6, 0xffa66e, 0.6]].map(([h, cc, i]) => [h, new THREE.Color(cc), i]); // kveld i rav, ikke rødoransje: rødt lys på kalkstein blir laksrosa
  const sunKey = (hr, out) => { if (hr <= SK[0][0]) { out.copy(SK[0][1]); return SK[0][2]; } for (let i = 1; i < SK.length; i++) if (hr <= SK[i][0]) { const a = SK[i - 1], b = SK[i], t = (hr - a[0]) / (b[0] - a[0]); out.lerpColors(a[1], b[1], t); return lerp(a[2], b[2], t); } out.copy(SK[SK.length - 1][1]); return SK[SK.length - 1][2]; };
  const moonC = new THREE.Color(0x7b9be0), hemiN = new THREE.Color(0x5c8c9c), hemiGD = new THREE.Color(0x46573a), hemiGN = new THREE.Color(0x1a2630), white = new THREE.Color(0xffffff), tmpC = new THREE.Color();
  const fogC = [new THREE.Color(0x12232a), new THREE.Color(0x0a121a)], skyT = [new THREE.Color(0x6288b8), new THREE.Color(0x0a1734)], skyH = [new THREE.Color(0xc9c2b2), new THREE.Color(0x2b4674)], hillC = [new THREE.Color(0x30494c), new THREE.Color(0x0a1526)];
  const wShal = [new THREE.Color(0x3d6e72), new THREE.Color(0x1f4150)], wDeep = [new THREE.Color(0x13303c), new THREE.Color(0x0b1f2d)];
  const dayDir = new THREE.Vector3(), moonDir = new THREE.Vector3(-17, 12, 7).normalize();
  // Kveldslys: bare utvalgte vindusfelter og pullerter gløder (emisjon, fanges av bloom) – ytterveggene aldri
  function applyLight(hr) {
    const n = smoothstep(hr, 21.2, 22), [b, e] = sunAt(hr), el = Math.max(e, 4 * rad); // lav sol holdes litt over horisonten for skyggene
    dayDir.set(Math.sin(b) * Math.cos(el), Math.sin(el), -Math.cos(b) * Math.cos(el)).lerp(moonDir, n).normalize(); // +X øst, +Z sør, −Z nord
    sun.position.copy(dayDir).multiplyScalar(36);
    const inten = sunKey(hr, tmpC);
    // sol -> måne byttes mens lyset er nær null: oransje og blått blandet lineært gir rosa terreng i skumringen
    sun.color.lerpColors(tmpC, moonC, smoothstep(n, 0.5, 0.75)); sun.intensity = inten * 0.82 * (1 - smoothstep(n, 0.3, 0.6)) + 1.1 * smoothstep(n, 0.65, 1);
    // blåtime: kjølig, nøytral fyll fra kl. 20 så de tente vinduene bærer
    hemi.color.copy(tmpC).lerp(white, 0.55).lerp(hemiN, Math.max(n, smoothstep(hr, 20, 21.6) * 0.6)); hemi.groundColor.lerpColors(hemiGD, hemiGN, n); hemi.intensity = lerp(0.66, 0.75, n);
    scene.environment = n < 0.5 ? envDay : envNight;
    const ke = lerp(0.6, 1, smoothstep(dayDir.y, 0.15, 0.65)) * (0.55 + 0.45 * Math.abs(1 - 2 * n));
    envMats.forEach(e => { e[0].envMapIntensity = e[1] * ke; });
    scene.fog.color.lerpColors(fogC[0], fogC[1], n);
    waterU.uShal.value.lerpColors(wShal[0], wShal[1], n); waterU.uDeep.value.lerpColors(wDeep[0], wDeep[1], n);
    waterU.uSunD.value.copy(dayDir); waterU.uSunC.value.copy(sun.color); waterU.uGl.value = lerp(0.8, 0.4, n);
    vistaU.top.value.lerpColors(skyT[0], skyT[1], n); vistaU.hor.value.copy(skyH[0]).lerp(tmpC, smoothstep(hr, 15, 20) * 0.5).lerp(skyH[1], n); vistaU.sea.value.lerpColors(wDeep[0], wDeep[1], n);
    ridges.forEach(([m, k]) => { m.material.color.lerpColors(hillC[0], hillC[1], n).lerp(vistaU.hor.value, 1 - k); });
    const glow = smoothstep(hr, 20.3, 22); // varmt lys i et utvalg vindusbånd og i gatelys fra blåtimen
    glowMats.forEach(m => { m.emissiveIntensity = glow * (m === M.lamp ? 2.6 : 1.7); });
    bloom.enabled = glow > 0.001; // om dagen når ingenting over terskelen (vannet kappes ved 1,5), så bloom er bortkastet
    waterU.uSky.value.copy(vistaU.hor.value).lerp(white, 0.15 * (1 - n));
    bloom.threshold = lerp(1.5, 1.1, n); // over måneopplyst sand (~0,9), under vinduer (1,7) og lykter (2,6)
    renderer.toneMappingExposure = lerp(1.0, 1.08, n); shadowBusy = 30;
    return n;
  }

  // ---------- Post-processing: N8AO + bloom (alfa bevares, så hero-tittelen synes bak modellen) ----------
  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false }));
  composer.setPixelRatio(renderer.getPixelRatio());
  class ScenePass extends Pass {
    constructor() {
      super(); this.camera = camera; this.ao = true; this.needsSwap = false;
      this.quad = new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: { t: { value: null } }, depthTest: false, depthWrite: false, blending: THREE.NoBlending,
        vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: 'uniform sampler2D t; varying vec2 u; void main(){ gl_FragColor = texture2D(t, u); }' }));
    }
    render(r, write, read) { r.setRenderTarget(aoRT); r.clear(); r.render(scene, this.camera); if (!this.ao) { this.quad.material.uniforms.t.value = aoRT.texture; r.setRenderTarget(read); this.quad.render(r); } }
  }
  const makeAO = cam => {
    const a = new N8AOPass(scene, cam, 4, 4); a.autoDetectTransparency = false;
    Object.assign(a.configuration, { autoRenderBeauty: false, transparencyAware: false, gammaCorrection: false, halfRes: true, aoRadius: 0.55, distanceFalloff: 0.6, intensity: 2.2, aoSamples: 8, denoiseSamples: 4, denoiseRadius: 9, denoiseIterations: 1 });
    Object.defineProperty(a, 'frame', { get: () => (frames & 1 ? Infinity : 0), set() {} }); // AO annenhver frame
    a.configuration.color = new THREE.Color(0x0b1418); return a;
  };
  const aoOrtho = makeAO(camera), aoPersp = makeAO(pcam), aoRT = aoOrtho.beautyRenderTarget;
  aoRT.samples = Math.min(4, renderer.capabilities.maxSamples || 4); aoPersp.beautyRenderTarget.dispose(); aoPersp.beautyRenderTarget = aoRT;
  const renderPass = new ScenePass();
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.28, 0.45, 0.85);
  Object.assign(bloom.blendMaterial, { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
  composer.addPass(renderPass); composer.addPass(aoOrtho); composer.addPass(aoPersp); composer.addPass(bloom); composer.addPass(new OutputPass());
  let night = applyLight(hour);

  // ---------- Størrelse ----------
  let W = 1, H = 1;
  function resize(force) {
    if (coarse && !force && W > 1 && canvas.clientWidth === W && Math.abs(canvas.clientHeight - H) < 160) return; // iOS-adressefeltet endrer bare høyden: ingen hopp midt i et sveip
    W = canvas.clientWidth || window.innerWidth; H = canvas.clientHeight || window.innerHeight;
    renderer.setSize(W, H, false); composer.setSize(W, H);
    { const p = renderer.getPixelRatio() * 0.32; bloom.setSize(Math.round(W * p), Math.round(H * p)); }
    const aspect = W / H, halfH = Math.max(13, 16 / aspect), halfW = halfH * aspect; path = null;
    Object.assign(camera, { left: -halfW, right: halfW, top: halfH, bottom: -halfH }); pcam.aspect = aspect; refresh();
  }
  window.addEventListener('resize', () => resize()); resize(true);

  // ---------- Projiserte markører ----------
  const pinEls = [...document.querySelectorAll('.pin')], poiEls = [...document.querySelectorAll('.poi')], pv = new THREE.Vector3();
  const proj = (p, el, clampX) => {
    pv.copy(p); pv.y += world.position.y; pv.project(activeCam);
    let x = (pv.x * 0.5 + 0.5) * W, y = (-pv.y * 0.5 + 0.5) * H; if (clampX) { const minX = W >= 860 ? 580 : 26; x = Math.min(Math.max(x, minX), Math.max(minX, W - el.offsetWidth - 2)); y = Math.min(Math.max(y, 110), H - 60); }
    el.style.transform = `translate3d(${x.toFixed(2)}px,${y.toFixed(2)}px,0)`;
  };
  // Horisontkompass fra toppen: kompassretning (0 = nord) -> punkt 60 enheter (~1,4 km) unna, i øyehøyde
  const horizon = [...document.querySelectorAll('.hz')].map(el => { const b = +el.dataset.bearing * rad; return [el, new THREE.Vector3(EYE.p.x + Math.sin(b) * 60, EYE.p.y + 0.4, EYE.p.z - Math.cos(b) * 60)]; });
  let hzOn = false;
  function updateMarkers(vs) {
    const L = activeLayer(), on = freeMode() && L === 'utsikt' && vs > 0.75;
    if (on !== hzOn) { hzOn = on; root.classList.toggle('horizon-on', on); }
    // punkter bak kameraet skjules; punkter foran men utenfor bildet legges inn mot kanten (smal mobilskjerm)
    if (on) horizon.forEach(([el, p]) => { pv.copy(p).project(activeCam); const out = Math.abs(pv.x) > 0.8; el.style.visibility = pv.z > 1 ? 'hidden' : ''; el.classList.toggle('edge', out); const hw = el.offsetWidth / 2 + 8; el.style.transform = `translate3d(${clamp((pv.x * 0.5 + 0.5) * W, hw, W - hw).toFixed(1)}px,${((-pv.y * 0.5 + 0.5) * H).toFixed(1)}px,0)`; });
    if ((chapter === 'kvaliteter' && !freeMode()) || (freeMode() && L === 'gront')) poiEls.forEach(el => poiPts[el.dataset.poi] && proj(poiPts[el.dataset.poi], el, !freeMode()));
    if ((chapter === 'delomrader' && !freeMode()) || (freeMode() && L === 'delomrader' && !detailId)) pinEls.forEach(el => zones[el.dataset.zone] && proj(zones[el.dataset.zone].top, el));
    root.dataset.layer = L;
  }

  // Lagvisning: plankart på terrenget, grønt / veg, og hvor mye volumene trer frem
  const layerK = { plan: 0, green: 0, road: 0, dim: 0, coast: 0 };
  const LAYERS = { oversikt: [0, 0, 0, 0, 0], delomrader: [0.7, 0, 0, 0, 0], gront: [0.85, 1, 0, 0.45, 1], vei: [0.8, 0, 1, 0.55, 0], utsikt: [0, 0, 0, 0, 0] };
  const baseOpacity = new Map();
  Object.values(zones).forEach(z => z.mats.forEach(m => baseOpacity.set(m, m.opacity)));

  const asphaltC = asphalt.color.clone(), trailC = trail.color.clone(), goldC = new THREE.Color(0xe0b445);

  // ---------- Løkke ----------
  // Adaptiv oppløsning: griper bare inn ved stabilt tunge bilder (snitt > 42 ms i 5 × 120 bilder på rad), aldri under 1,0 på desktop,
  // og skrur skarpheten opp igjen når det er luft. Korte lastetopper (ms > 250, f.eks. fanebytte) ignoreres.
  const PR_MAX = Math.min(window.devicePixelRatio, 2), PR_MIN = Math.min(coarse ? 0.85 : 1, PR_MAX);
  let last = performance.now(), pr = renderer.getPixelRatio(), acc = 0, cnt = 0, slow = 0, fast = 0;
  const setPR = v => { pr = v; renderer.setPixelRatio(pr); composer.setPixelRatio(pr); resize(true); };
  function adapt(ms) {
    if (ms > 250 || hold) return;
    acc += ms; if (++cnt < 120) return;
    const avg = acc / cnt; acc = cnt = 0; slow = avg > 42 ? slow + 1 : 0; fast = avg < 18 ? fast + 1 : 0;
    if (slow >= 5) { slow = 0; if (pr > PR_MIN + 0.01) setPR(Math.max(PR_MIN, pr * 0.85)); else renderPass.ao = false; }
    if (fast >= 3 && pr < PR_MAX - 0.01) { fast = 0; setPR(Math.min(PR_MAX, pr * 1.15)); }
  }
  function frame(now) {
    adapt(now - last);
    const dt = Math.min((now - last) / 1000, 0.05); last = now;
    if (freeMode()) onPath = 0; else { goal = pathView(camState.t); if (speed > 2) onPath = Math.min(1, onPath + dt / 1.8); }
    const k = reduce ? 1 : hold ? 0 : 1 - Math.exp(-dt * lerp(speed, 14, onPath * onPath));
    const da = ((goal.az - cur.az + 540) % 360) - 180;
    cur.az += da * k; cur.el += (goal.el - cur.el) * k; cur.zoom += (goal.zoom - cur.zoom) * k; cur.sx += (goal.sx - cur.sx) * k; cur.sy += (goal.sy - cur.sy) * k; cur.tgt.lerp(goal.tgt, k);
    if (!freeMode() && now - drag.last > 4000) { drag.tAz = 0; drag.tEl = 0; }
    const kd = 1 - Math.exp(-dt * (drag.tAz === 0 && drag.tEl === 0 ? 1.6 : 7));
    drag.az += (drag.tAz - drag.az) * kd; drag.el += (drag.tEl - drag.el) * kd;
    mouse.cx += (mouse.x - mouse.cx) * 0.06; mouse.cy += (mouse.y - mouse.cy) * 0.06;

    const vGoal = goal.view ? 1 : 0; vb += (vGoal - vb) * (reduce ? 1 : 1 - Math.exp(-dt * 2.2)); if (Math.abs(vGoal - vb) < 0.0008) vb = vGoal;
    const vs = vb * vb * (3 - 2 * vb), az = (cur.az + drag.az) * rad, el = clamp(cur.el + drag.el, lerp(20, -14, vs), lerp(70, 88, vs)) * rad; // 20–70° over horisonten: undersiden av platen vises aldri (bare fjordutsikten går ned i øyehøyde)
    camera.position.set(cur.tgt.x + Math.sin(az) * Math.cos(el) * D, cur.tgt.y + Math.sin(el) * D, cur.tgt.z + Math.cos(az) * Math.cos(el) * D);
    camera.position.x += Math.cos(az) * mouse.cx * 1.4; camera.position.z -= Math.sin(az) * mouse.cx * 1.4; camera.position.y -= mouse.cy * 0.9;
    camera.lookAt(cur.tgt); camera.zoom = cur.zoom; camera.setViewOffset(W, H, -cur.sx * W, cur.sy * H, W, H); camera.updateProjectionMatrix();
    activeCam = camera;
    if (vs > 0) { // glid fra ortografisk til perspektiv og ned på toppen av Furefjellet
      const hh = camera.top / cur.zoom, fov = clamp(lerp(1.5, VIEW_FOV / clamp(exZoom, 0.75, 2.2), vs), 1.5, 75), dist = hh / Math.tan(lerp(1.5, VIEW_FOV, vs) * rad / 2);
      dirV.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
      eyeV.copy(cur.tgt).addScaledVector(dirV, dist).lerp(EYE.p, smoothstep(vs, 0.6, 1)); eyeV.y += world.position.y;
      pcam.position.copy(eyeV); pcam.lookAt(eyeV.x - dirV.x, eyeV.y - dirV.y, eyeV.z - dirV.z);
      pcam.fov = fov; pcam.near = Math.max(0.06, dist - 70); pcam.far = dist + 320; pcam.setViewOffset(W, H, -cur.sx * W, cur.sy * H, W, H); pcam.updateProjectionMatrix();
      scene.fog.near = lerp(46 + dist - D, 30, smoothstep(vs, 0.6, 1)); scene.fog.far = lerp(98 + dist - D, 170, smoothstep(vs, 0.6, 1));
      scene.fog.color.lerpColors(fogC[0], fogC[1], night).lerp(vistaU.hor.value, smoothstep(vs, 0.5, 1));
      activeCam = pcam;
    } else { scene.fog.near = 46; scene.fog.far = 98; }
    renderPass.camera = activeCam;
    aoOrtho.enabled = renderPass.ao && activeCam === camera; aoPersp.enabled = renderPass.ao && activeCam === pcam;
    bloom.strength = lerp(0.28, 0.48, night) * lerp(1, 0.4, vs);
    vista.visible = vs > 0.35; plinth.forEach(m => { m.visible = vs <= 0.35; }); waterU.uVista.value = smoothstep(vs, 0.35, 1); if (!hasGLB) zones.BT.g.visible = vs < 0.5; // fremtidige volumer stenger ikke utsikten
    if (vista.visible) { const a = smoothstep(vs, 0.4, 0.95); vistaU.uA.value = a; ridges.forEach(([m]) => { m.material.opacity = a; }); }

    if (Math.abs(hourGoal - hour) > 0.002) { hour += (hourGoal - hour) * (reduce ? 1 : 1 - Math.exp(-dt * 5)); night = applyLight(hour); }
    else if (hour !== hourGoal) { hour = hourGoal; night = applyLight(hour); }
    // stjernene fades jevnt inn i skumringen, aldri om dagen
    starU.uA.value = smoothstep(hour, 20.4, 21.9); starU.uT.value = reduce ? 0 : now / 1000; starU.uPR.value = renderer.getPixelRatio();
    stars.visible = starU.uA.value > 0 && activeCam === camera;
    starPivot.visible = starU.uA.value > 0 && activeCam === pcam; starPivot.position.copy(pcam.position); starDome.rotation.y = hour / 24 * Math.PI * 2;

    // lagene glir mykt over i hverandre
    const tgtL = LAYERS[activeLayer()] || LAYERS.oversikt, kl = reduce ? 1 : 1 - Math.exp(-dt * 3);
    ['plan', 'green', 'road', 'dim', 'coast'].forEach((key, i) => { layerK[key] += (tgtL[i] - layerK[key]) * kl; });
    TU.uPlanK.value = layerK.plan; TU.uGreen.value = layerK.green; TU.uRoad.value = layerK.road;
    // veg-laget farger 3D-veiene gule, grønt-laget løfter frem turstiene
    asphalt.color.copy(asphaltC).lerp(goldC, layerK.road); trail.color.copy(trailC).lerp(goldC, layerK.coast);
    // trinnvelgeren: bygde trinn solide, senere trinn nesten gjennomsiktige; «~800» løfter de fremtidige volumene
    const ph = phaseOn() ? PHASE[phase] : 0;
    for (const [id, z] of Object.entries(zones)) {
      const tk = !ph ? 1 : PHASE[id] > ph ? 0.1 : id === 'BT' ? 2.6 : 1;
      z.k += (tk - z.k) * kl;
      for (const m of z.mats) { const op = Math.min(1, baseOpacity.get(m) * (1 - layerK.dim) * z.k); if (Math.abs(m.opacity - op) > 0.002) { m.opacity = op; m.transparent = op < 0.999; m.depthWrite = op > 0.5; } }
    }

        const t = now / 1000; waterU.uT.value = reduce ? 0 : t;
    if (!reduce) birds.forEach(b => { const a = t * b.sp + b.ph, dir = Math.sign(b.sp); b.g.position.set(b.x + Math.cos(a) * b.rad, b.y + Math.sin(t * 0.3 + b.ph) * 0.5, b.z + Math.sin(a) * b.rad * 0.7); b.g.rotation.set(0, Math.atan2(Math.sin(a) * dir, -Math.cos(a) * 0.7 * dir), -0.22 * dir); const fl = Math.sin(t * 5 + b.ph * 3) * 0.3 * Math.max(0, Math.sin(t * 0.45 + b.ph)); b.l.rotation.z = -fl - 0.08; b.r.rotation.z = fl + 0.08; });

    const active = detailId || (explore ? hoverId || (ph && ph < 6 ? phase : null) : chapter === 'delomrader' ? previewId : null);
    selRing.visible = !!active && vs < 0.3;
    if (active) { const z = zones[active], pulse = 1 + Math.sin(now / 420) * 0.03; selRing.position.set(z.ctr.x, 0.1 + yAt(z.ctr.x, z.ctr.z), z.ctr.z); selRing.scale.setScalar(z.r * pulse); }

    activeCam.updateMatrixWorld(); // markørene projiseres med samme kameramatrise som tegnes i dette bildet (ellers ligger de ett bilde etter og hakker)
    updateMarkers(vs);
    // skyggene er statiske (sol, trær og bygg står stille): tegnes bare på nytt etter applyLight(), ellers aldri
    renderer.shadowMap.needsUpdate = shadowBusy > 0 && frames % 2 === 0; if (shadowBusy > 0) shadowBusy--;
    composer.render(dt);
    if (++frames === 3) signalReady();
    raf = awake() ? requestAnimationFrame(frame) : 0;
  }
  if (import.meta.env.DEV) window.__f = { renderer, bloom, scene, renderPass, aoRT, zones, TU, terrain, water, hAt, cam: () => activeCam, composer, sun };
  // Pause: lerretet er bare dekket når ingen gjennomsiktig kapittel er innenfor 250 px av skjermen (galleri/avslutning er ugjennomsiktige)
  // eller fanen er skjult. 3D-modus og sidepanel tegner alltid, de skjuler avslutningen.
  let raf = 0, started = false; const near = new Set();
  const awake = () => frames < 3 || (!document.hidden && (near.size > 0 || explore || !!detailId));
  const wake = () => { if (started && !raf && awake()) { last = performance.now(); raf = requestAnimationFrame(frame); } };
  const io = new IntersectionObserver(es => { es.forEach(e => e.isIntersecting ? near.add(e.target) : near.delete(e.target)); wake(); }, { rootMargin: '250px 0px' });
  document.querySelectorAll('main > .chapter').forEach(el => io.observe(el));
  document.addEventListener('visibilitychange', wake);
  window.addEventListener('explore', wake); window.addEventListener('detail', wake);
  const begin = () => { started = true; wake(); };

  // ---------- Ekte modell (.glb) og HDR-himmel – brukes automatisk når filene ligger i public/models ----------
  const external = Promise.all([loadGLB(project.model.modelUrl), loadHDR(project.model.hdrDay, renderer), loadHDR(project.model.hdrNight, renderer)]).then(([gltf, d, n]) => {
    if (d) envDay = d; if (n) envNight = n;
    if (gltf) { // shortcut: en Blender-modell legges oppå terrenget og erstatter volumene; navngitte delfelt (Zone_B1 …) kan kobles på senere
      const m = project.model; gltf.scale.setScalar(m.scale); gltf.position.fromArray(m.position); gltf.rotation.y = m.rotationY; world.add(gltf);
      gltf.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
      hasGLB = true; Object.values(zones).forEach(z => { z.g.visible = false; });
    }
    if (d || n || gltf) night = applyLight(hour);
  }).catch(e => console.info('Bruker innebygd modell.', e.message));
  const compiling = (async () => {
    await Promise.race([external, new Promise(r => setTimeout(r, 12000))]);
    renderer.setRenderTarget(aoRT); const c = renderer.compileAsync(scene, camera); renderer.setRenderTarget(null); return c;
  })();
  Promise.race([compiling, new Promise(r => setTimeout(r, 14000))]).then(begin, begin);
}
