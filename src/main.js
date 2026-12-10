// UI: preloader, kapitler, tellere, delområder (sidepanel), sammenligning, lagvelger, sol-simulator og kontaktskjema.
// Kommuniserer med 3D-scenen (scene.js) via CustomEvents:
//   UI -> scene: "chapter", "explore", "detail", "layer", "hour", "intro-start", "preview", "prospect-min"
//   scene -> UI: "scene-ready", "pick"
import project from './data/project.js';
import { assets } from './assets.js';
import { frame } from './render.js';
import { initScroll, initReveals, heroIntro, lenis } from './scroll.js';
import { setSound, click } from './audio.js';

const html = document.documentElement;
const $ = id => document.getElementById(id);
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const names = { oversikt: 'Oversikt', kvaliteter: project.quality.tab, delomrader: project.zones.tab, utvikling: project.development.tab };
const tabs = [...document.querySelectorAll('.tabs a')];
const emit = (name, detail) => window.dispatchEvent(new CustomEvent(name, { detail }));
let current = null, selected = null, exploring = false, detail = null;

let loading = true;
const lenisSync = () => { if (!lenis) return; if (loading || exploring || detail || !$('compare').hidden) lenis.stop(); else lenis.start(); };
function goTo(id) {
  const el = $(id);
  if (!el) return;
  if (lenis) lenis.scrollTo(el, { duration: 1.4 });
  else el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth' });
}

// ---------- Preloader ----------
(function preload() {
  const loader = $('loader'), bar = loader.querySelector('.ld-line span');
  const sceneReady = new Promise(res => {
    if (window.__sceneReady) res(); else window.addEventListener('scene-ready', () => res(), { once: true });
    setTimeout(res, 15000); // sikkerhetsnett på trege maskiner
  });
  requestAnimationFrame(() => { bar.style.transition = 'transform 1s cubic-bezier(.6,0,.2,1)'; bar.style.transform = 'scaleX(.88)'; });
  Promise.all([sceneReady, new Promise(r => setTimeout(r, reduce ? 200 : 1050))]).then(() => {
    bar.style.transition = 'transform .25s ease'; bar.style.transform = 'scaleX(1)';
    setTimeout(() => {
      loader.classList.add('done'); html.classList.remove('loading');
      loading = false; lenisSync();
      emit('intro-start'); heroIntro(reduce); refreshScroll();
      if (location.hash.includes('=')) setTimeout(applyHash, 600); // delt direktelenke
      setTimeout(() => loader.remove(), 1400);
    }, 280);
  });
})();

// ---------- Kapitler ----------
function setChapter(id) {
  if (!id || id === current) return;
  current = id;
  html.dataset.chapter = id;
  if (names[id]) tabs.forEach(a => a.setAttribute('aria-current', a.dataset.chapter === id));
  emit('chapter', id);
  if (id !== 'delomrader') selectZone(null);
}
const refreshScroll = initScroll({ reduce, onChapter: setChapter });
document.querySelectorAll('a[href^="#"]').forEach(a => a.addEventListener('click', e => {
  const id = a.getAttribute('href').slice(1);
  if ($(id)) { e.preventDefault(); goTo(id); }
}));
setChapter('oversikt');

// ---------- Avsløringer og tellere ----------
initReveals(reduce);
function countUp(el) {
  const to = +el.dataset.count, dec = +(el.dataset.dec || 0), pre = el.dataset.prefix || '', suf = el.dataset.suffix || '';
  const show = v => { el.textContent = pre + v.toLocaleString('nb-NO', { minimumFractionDigits: dec, maximumFractionDigits: dec }) + suf; };
  if (reduce) { show(to); return; }
  const t0 = performance.now(), dur = 1800;
  (function tick(now) {
    const k = Math.min((now - t0) / dur, 1);
    show(to * (1 - Math.pow(1 - k, 4)));
    if (k < 1) requestAnimationFrame(tick);
  })(t0);
}
const cObs = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { countUp(e.target); cObs.unobserve(e.target); } }), { threshold: .6 });
document.querySelectorAll('.count').forEach(el => cObs.observe(el));

// ---------- Delområder: liste, 3D-markører og klikk i modellen ----------
const AREAS = project.areas, ORDER = Object.keys(AREAS);
const rows = [...document.querySelectorAll('.row')], pins = [...document.querySelectorAll('.pin')];
function selectZone(id) {
  if (id === selected) return;
  selected = id; // forhåndsvisning: ring rundt feltet i 3D mens musen er over en rad
  rows.forEach(r => r.classList.toggle('on', r.dataset.zone === id));
  pins.forEach(p => p.classList.toggle('on', p.dataset.zone === id));
  emit('preview', id);
}
rows.forEach(r => {
  const id = r.dataset.zone;
  r.addEventListener('mouseenter', () => { if (!matchMedia('(pointer: coarse)').matches) selectZone(id); });
  r.addEventListener('mouseleave', () => selectZone(null));
  r.addEventListener('focus', () => selectZone(id));
  r.addEventListener('blur', () => selectZone(null));
  r.addEventListener('click', () => openZone(id));
});
pins.forEach(p => p.addEventListener('click', () => openZone(p.dataset.zone)));
window.addEventListener('pick', e => openZone(e.detail));

// ---------- Sidepanel for delområdet ----------
const prospect = $('prospect');
prospect.hidden = false;
const KEYS = a => [['Boliger', a.units], ['Feltareal', a.daa], ['Utnyttelse', a.bya], ['Kotehøyder', a.kote], ['Boligtyper', a.types]];
const li = list => list.map(([k, v]) => `<li><b>${k}</b>${v}</li>`).join('');
function renderZone(id) {
  const a = AREAS[id];
  $('prStatus').textContent = a.stage; $('prKicker').textContent = 'Felt ' + a.fields; $('prName').textContent = a.name; $('prLead').textContent = a.lead;
  $('prKey').innerHTML = KEYS(a).map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
  $('prFrame').innerHTML = li(a.frame); $('prFree').textContent = a.freedom; $('prOut').innerHTML = li(a.outdoor);
  $('prShots').innerHTML = a.images.map(i => frame(i, assets)).join('');
  prospect.querySelector('.pr-scroll').scrollTop = 0;
}
function openZone(id) {
  if (!AREAS[id]) return;
  const first = !detail;
  if (!$('compare').hidden) closeCompare(true);
  detail = id;
  selectZone(null);
  if (html.classList.contains('vista')) setLayer('delomrader'); // ellers blir kameraet stående på Fjordutsikt
  html.classList.add('detail');
  if (first) setMin(false);
  prospect.setAttribute('aria-hidden', 'false');
  renderZone(id);
  emit('detail', id);
  lenisSync();
  if (first) setTimeout(() => $('prClose').focus({ preventScroll: true }), 500);
}
function closeZone() {
  if (!detail) return;
  detail = null;
  html.classList.remove('detail');
  setMin(false);
  prospect.setAttribute('aria-hidden', 'true');
  emit('detail', null);
  lenisSync();
}
// Delområde åpnet fra siden: hjul/touchpad utenfor panelet lukker kortet og blar videre på siden (ikke låst fast)
window.addEventListener('wheel', e => {
  if (!detail || exploring || e.ctrlKey || Math.abs(e.deltaY) < Math.abs(e.deltaX) || (e.target.closest && e.target.closest('.prospect,.compare'))) return;
  closeZone();
}, { passive: true });
// Mobil: felle panelet ned for å se modellen
function setMin(on) {
  prospect.classList.toggle('min', on);
  const b = $('prMin'); b.setAttribute('aria-expanded', !on); b.textContent = on ? 'Vis delområdet' : 'Minimer';
  emit('prospect-min', on);
}
$('prMin').addEventListener('click', () => setMin(!prospect.classList.contains('min')));
$('prClose').addEventListener('click', closeZone);
const step = dir => { const i = ORDER.indexOf(detail); openZone(ORDER[(i + dir + ORDER.length) % ORDER.length]); };
$('prPrev').addEventListener('click', () => step(-1));
$('prNext').addEventListener('click', () => step(1));
$('prCta').addEventListener('click', () => {
  const name = AREAS[detail].name, tema = $('tema'), opt = [...tema.options].find(o => o.text.startsWith(name.split(' – ')[0]) || name.startsWith(o.text));
  closeZone();
  if (exploring) setExplore(false);
  if (opt) tema.value = opt.value;
  setTimeout(() => goTo('kontakt'), 120);
});

// ---------- Oversikt over alle delområder og rammer ----------
const compare = $('compare');
let cmpOpener = null;
(function buildCompare() {
  const cols = ORDER.map(id => AREAS[id]);
  const row = (k, fn) => `<tr><th scope="row">${k}</th>${cols.map(a => `<td>${fn(a)}</td>`).join('')}</tr>`;
  $('cmpTable').innerHTML =
    `<thead><tr><th></th>${ORDER.map(id => `<th scope="col"><span class="cn">${AREAS[id].name}</span><button type="button" class="go" data-go="${id}">Åpne</button></th>`).join('')}</tr></thead><tbody>` +
    row('Trinn', a => a.stage) + row('Felt i planen', a => a.fields) + row('Feltareal (byggeområder)', a => a.daa) + row('Boliger', a => a.units) + row('Utnyttelse', a => a.bya) +
    row('Kotehøyder', a => a.kote) + row('Boligtyper', a => a.types) + row('Arkitektonisk frihet', a => a.freedom) + '</tbody>';
})();
function openCompare() { cmpOpener = document.activeElement; compare.hidden = false; lenisSync(); setTimeout(() => $('cmpClose').focus(), 30); }
function closeCompare(silent) { compare.hidden = true; lenisSync(); if (!silent && cmpOpener && cmpOpener.focus) cmpOpener.focus({ preventScroll: true }); }
$('compareBtn').addEventListener('click', openCompare);
$('cmpClose').addEventListener('click', () => closeCompare());
compare.addEventListener('click', e => { if (e.target === compare) closeCompare(); });
$('cmpTable').addEventListener('click', e => { const b = e.target.closest('[data-go]'); if (b) openZone(b.dataset.go); });
compare.addEventListener('keydown', e => { // enkel fokusfelle
  if (e.key !== 'Tab') return;
  const f = [...compare.querySelectorAll('button')]; if (!f.length) return;
  const first = f[0], lastEl = f[f.length - 1];
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); lastEl.focus(); }
  else if (!e.shiftKey && document.activeElement === lastEl) { e.preventDefault(); first.focus(); }
});

// ---------- Utforsk 3D fritt og lagvelger ----------
const exBtn = $('exploreBtn'), exLbl = $('exploreLbl'), layerSel = $('layerSel');
function setExplore(on) {
  exploring = on;
  html.classList.toggle('explore', on);
  exBtn.setAttribute('aria-pressed', on);
  exLbl.textContent = on ? 'Lukk 3D-visning' : 'Utforsk i 3D';
  if (on) selectZone(null);
  lenisSync();
  emit('explore', on);
}
exBtn.addEventListener('click', () => setExplore(!exploring));
function setLayer(id) {
  if (!detail && !exploring) setExplore(true); // lagene vises i fri 3D-visning
  layerSel.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.layer === id));
  html.classList.toggle('vista', id === 'utsikt');
  emit('layer', id);
}
layerSel.addEventListener('click', e => { const b = e.target.closest('button'); if (b) setLayer(b.dataset.layer); });
// Utbyggingstrinn: bygde trinn solide, senere trinn tones ned (scene.js)
const phaseBar = $('phaseBar');
phaseBar.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  phaseBar.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b));
  emit('phase', b.dataset.phase);
});

// ---------- Direktelenker: #delfelt=B3 eller #lag=gront ----------
const LAYER_IDS = project.layers.map(l => l[0]);
function applyHash() {
  const q = new URLSearchParams(location.hash.slice(1)), z = q.get('delfelt'), l = q.get('lag');
  if (z && AREAS[z]) openZone(z);
  else if (l && LAYER_IDS.includes(l)) setLayer(l);
}
window.addEventListener('hashchange', applyHash);
const prLink = $('prLink');
prLink.addEventListener('click', async () => {
  const link = location.href.split('#')[0] + '#delfelt=' + detail;
  try { await navigator.clipboard.writeText(link); prLink.textContent = 'Kopiert ✓'; }
  catch { window.prompt('Kopier lenken:', link); }
  setTimeout(() => { prLink.textContent = 'Kopier lenke'; }, 2000);
});
window.addEventListener('keydown', e => {
  if (e.key !== 'Escape' || lightbox.open) return;
  if (!compare.hidden) closeCompare(); else if (detail) closeZone(); else if (exploring) setExplore(false);
});
// Tastatursnarveier i 3D-visningen (ikke mens man skriver i et felt)
window.addEventListener('keydown', e => {
  if ((!detail && !exploring) || !compare.hidden || lightbox.open || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.target.closest && e.target.closest('input,textarea,select,[contenteditable]')) return;
  if (detail && e.key === 'ArrowRight') { e.preventDefault(); step(1); }
  else if (detail && e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
  else if (project.layers[+e.key - 1]) setLayer(project.layers[+e.key - 1][0]);
});

// ---------- Sol-simulator (kl. 08:00–21:00) og Dag/Kveld ----------
const range = $('hourRange'), hourOut = $('hourOut');
const moodBtns = [...document.querySelectorAll('.mood button')];
const quick = [...document.querySelectorAll('.sun-quick button')];
let mood = 'day';
const fmt = h => { let hh = Math.floor(h), mm = Math.round((h - hh) * 60); if (mm === 60) { hh++; mm = 0; } return String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0'); };
function setHour(h) {
  h = Math.min(22, Math.max(8, +h));
  range.value = h; hourOut.textContent = fmt(h);
  range.setAttribute('aria-valuetext', fmt(h));
  const m = h >= 21.4 ? 'night' : 'day';
  if (m !== mood) { mood = m; html.dataset.mood = m; }
  moodBtns.forEach(b => b.setAttribute('aria-pressed', b.dataset.mood === mood));
  quick.forEach(b => b.classList.toggle('on', Math.abs(+b.dataset.hour - h) < 0.3));
  emit('hour', h);
}
// «Spill av døgnet»: 08:00 → 22:00 på ca. 19 sekunder
const playBtn = $('sunPlay'), DAY_MS = 19000;
let playing = 0, playPos = 8, paused = false;
function stopPlay(keep) {
  cancelAnimationFrame(playing); playing = 0; paused = !!keep;
  playBtn.setAttribute('aria-pressed', 'false'); playBtn.setAttribute('aria-label', 'Spill av døgnet');
}
function startPlay() {
  if (!paused || playPos >= 22) playPos = 8;
  let t0 = performance.now();
  playBtn.setAttribute('aria-pressed', 'true'); playBtn.setAttribute('aria-label', 'Sett døgnet på pause');
  const tick = now => {
    if (!detail && !exploring) { stopPlay(); return; }
    playPos = Math.min(22, playPos + Math.min(Math.max(now - t0, 0), 100) / DAY_MS * 14); t0 = now;
    setHour(playPos);
    if (playPos >= 22) stopPlay(); else playing = requestAnimationFrame(tick);
  };
  playing = requestAnimationFrame(tick);
}
playBtn.addEventListener('click', () => { if (playing) stopPlay(true); else startPlay(); });
['pointerdown', 'keydown'].forEach(ev => range.addEventListener(ev, () => stopPlay()));
range.addEventListener('input', () => { stopPlay(); setHour(range.value); });
quick.forEach(b => b.addEventListener('click', () => { stopPlay(); setHour(b.dataset.hour); }));
moodBtns.forEach(b => b.addEventListener('click', () => { stopPlay(); setHour(b.dataset.mood === 'night' ? 22 : 14); }));
setHour(14);

// ---------- Lyd og lysboks ----------
const soundBtn = $('soundBtn');
soundBtn.addEventListener('click', () => {
  const on = soundBtn.getAttribute('aria-pressed') !== 'true', t = 'Lyd: ' + (on ? 'På' : 'Av');
  soundBtn.setAttribute('aria-pressed', on); soundBtn.setAttribute('aria-label', t); soundBtn.title = t; setSound(on);
});
document.addEventListener('click', e => { if (e.target.closest('button,a')) click(); }, true);
const lightbox = $('lightbox');
// Lysboks: blar gjennom alle bildene i samme gruppe (galleriet eller ett delområde)
let lbGroup = [], lbIdx = 0;
function lbShow(i) {
  lbIdx = (i + lbGroup.length) % lbGroup.length;
  const b = lbGroup[lbIdx], im = lightbox.querySelector('img');
  im.src = b.dataset.full; im.alt = b.querySelector('img').alt;
  $('lbTitle').textContent = b.dataset.title || im.alt;
  $('lbCount').textContent = `${lbIdx + 1} / ${lbGroup.length}`;
  $('lbIll').hidden = !b.parentElement.querySelector('.ill');
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-full]');
  if (b) {
    const group = b.closest('.strip-track, #prShots');
    lbGroup = group ? [...group.querySelectorAll('[data-full]')] : [b];
    lightbox.classList.toggle('single', lbGroup.length < 2);
    lbShow(lbGroup.indexOf(b)); lightbox.showModal();
  } else if (lightbox.open) {
    if (e.target.closest('#lbPrev')) lbShow(lbIdx - 1);
    else if (e.target.closest('#lbNext')) lbShow(lbIdx + 1);
    else if (e.target === lightbox || e.target.closest('.lb-close') || e.target.classList.contains('lb-stage')) lightbox.close();
  }
});
lightbox.addEventListener('keydown', e => {
  if (e.key === 'ArrowLeft') { e.preventDefault(); lbShow(lbIdx - 1); }
  else if (e.key === 'ArrowRight') { e.preventDefault(); lbShow(lbIdx + 1); }
});
let swipeX = null;
lightbox.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse') swipeX = e.clientX; });
lightbox.addEventListener('pointerup', e => {
  if (swipeX === null) return;
  const dx = e.clientX - swipeX; swipeX = null;
  if (Math.abs(dx) > 50 && lbGroup.length > 1) lbShow(lbIdx + (dx < 0 ? 1 : -1));
});

$('year').textContent = new Date().getFullYear();

// ---------- Kontaktskjema ----------
const form = $('contact-form'), confirmBox = $('confirm');
const chips = [...form.querySelectorAll('.chip')];
chips.forEach(c => c.addEventListener('click', () => chips.forEach(x => x.setAttribute('aria-checked', x === c))));
const rules = {
  navn: v => v.trim().length >= 2 || 'Skriv inn navnet ditt.',
  epost: v => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim()) || 'Skriv inn en gyldig e-postadresse.',
  telefon: v => !v.trim() || /^[+\d][\d\s]{6,}$/.test(v.trim()) || 'Skriv inn et gyldig telefonnummer, eller la feltet stå tomt.'
};
function validate(input) {
  const rule = rules[input.name];
  if (!rule) return true;
  const r = rule(input.value), msg = r === true ? '' : r;
  input.setAttribute('aria-invalid', msg ? 'true' : 'false');
  input.parentElement.querySelector('.error').textContent = msg;
  return !msg;
}
form.querySelectorAll('input').forEach(i => i.addEventListener('blur', () => validate(i)));
let msgText = '';
form.addEventListener('submit', async e => {
  e.preventDefault();
  const inputs = [...form.querySelectorAll('input')];
  const res = inputs.map(validate);
  if (res.includes(false)) { inputs[res.indexOf(false)].focus(); return; }
  const v = n => form.elements[n].value.trim(), c = project.contact;
  const data = { rolle: chips.find(x => x.getAttribute('aria-checked') === 'true').dataset.role, tema: v('tema') || 'Generelt', navn: v('navn'), epost: v('epost'), telefon: v('telefon'), melding: v('melding') };
  msgText = `Rolle: ${data.rolle}\nGjelder: ${data.tema}\nNavn: ${data.navn}\nE-post: ${data.epost}\nTelefon: ${data.telefon || '–'}\n\n${data.melding}`;
  let sent = false;
  if (c.formEndpoint) { // direkte innsending (Formspree, Web3Forms o.l.)
    try { sent = (await fetch(c.formEndpoint, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(data) })).ok; } catch { sent = false; }
  }
  // Uten endepunkt, eller hvis innsendingen feiler: ferdig utfylt e-post, så ingen henvendelse går tapt
  $('confirmTitle').textContent = sent ? c.thanks : c.mailTitle;
  $('confirmText').textContent = sent ? c.thanksText : `${c.mailText} ${c.email}.`;
  $('mailOut').hidden = sent;
  $('mailLink').href = `mailto:${c.email}?subject=${encodeURIComponent(`Furefjellet – ${data.tema} (${data.rolle})`)}&body=${encodeURIComponent(msgText)}`;
  form.hidden = true; confirmBox.hidden = false; confirmBox.focus();
});
$('copyMsg').addEventListener('click', async e => {
  const b = e.currentTarget;
  try { await navigator.clipboard.writeText(msgText); b.textContent = 'Kopiert ✓'; } catch { window.prompt('Kopier teksten:', msgText); }
  setTimeout(() => { b.textContent = 'Kopier meldingstekst'; }, 2000);
});
$('reset').addEventListener('click', () => {
  form.reset(); chips.forEach((c, i) => c.setAttribute('aria-checked', i === 0));
  form.hidden = false; confirmBox.hidden = true; form.querySelector('input').focus();
});

import('./scene.js'); // 3D lastes etter at siden er klar
