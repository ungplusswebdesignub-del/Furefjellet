// Bygger hele siden som HTML fra src/data/project.js (kjøres av Vite ved dev og build).
import p, { ILL } from './data/project.js';
import { logoMark, LOGO_SUB } from './logo.js';

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const lines = a => a.map(l => `<span class="ln"><span class="ln-i">${esc(l)}</span></span>`).join('');
const ids = Object.keys(p.areas);
const stat = s => `<div><dd class="count" data-count="${s.value}"${s.dec ? ` data-dec="${s.dec}"` : ''}${s.prefix ? ` data-prefix="${esc(s.prefix)}"` : ''}${s.suffix ? ` data-suffix="${esc(s.suffix)}"` : ''}>${esc(s.prefix || '')}${String(s.value).replace('.', ',')}${esc(s.suffix || '')}</dd><dt>${esc(s.label)}</dt></div>`;

// Bilde med fast merking når det er en illustrasjon
export const frame = (img, has, cls = '') => has.has(img.src)
  ? `<figure class="shot ${cls}"><button type="button" data-full=".${img.src}" data-title="${esc(img.title)}" aria-label="Vis ${esc(img.alt)} i fullskjerm"><img src=".${img.src}" alt="${esc(img.alt)}" loading="lazy" decoding="async"><span class="zoom-hint" aria-hidden="true">Klikk for fullskjerm</span></button>${img.ill ? `<span class="ill">${esc(ILL)}</span>` : ''}<figcaption>${esc(img.title)}</figcaption></figure>`
  : '';

export function head(has) {
  const hero = p.hero.image.src, m = p.meta, img = m.url + m.image.replace(/^\//, '');
  return `<title>${esc(m.title)}</title>
<meta name="description" content="${esc(m.description)}">
<link rel="canonical" href="${m.url}">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..125,300..800&display=swap" rel="stylesheet">
<meta property="og:type" content="website"><meta property="og:locale" content="nb_NO"><meta property="og:site_name" content="${esc(p.name)}">
<meta property="og:url" content="${m.url}"><meta property="og:title" content="${esc(m.title)}"><meta property="og:description" content="${esc(m.description)}">
<meta property="og:image" content="${img}"><meta property="og:image:type" content="image/png"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="${esc(m.imageAlt)}">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(m.title)}"><meta name="twitter:description" content="${esc(m.description)}"><meta name="twitter:image" content="${img}"><meta name="twitter:image:alt" content="${esc(m.imageAlt)}">${has.has(hero) ? `<style>.no-webgl body{background:url(.${hero}) center/cover fixed #12232a}</style>` : ''}`;
}

export function page(has) {
  const ch = [['oversikt', 'Oversikt'], ['kvaliteter', p.quality.tab], ['delomrader', p.zones.tab], ['utvikling', p.development.tab]];
  const c = p.contact, docs = p.development.docs.filter(d => has.has(d.src));
  return `
<div id="loader" role="status" aria-label="Laster">
  <div class="ld-inner">${logoMark(true, 'ld-mark')}<p class="ld-title">${esc(p.name)}</p><p class="ld-sub">${esc(LOGO_SUB)}</p><div class="ld-line"><span></span></div></div>
</div>
<canvas id="scene" aria-hidden="true"></canvas>

<button class="explore-btn glass" id="exploreBtn" type="button" aria-pressed="false">
  <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.5l5.5 3v7L8 14.5l-5.5-3v-7z M8 8l5.5-3.5M8 8L2.5 4.5M8 8v6.5" fill="none" stroke="currentColor" stroke-width="1"/></svg>
  <span id="exploreLbl">Utforsk i 3D</span>
</button>
<p class="explore-hint" id="exploreHint">Dra for å rotere, scroll for å zoome, klikk et delområde</p>

<header class="top">
  <a class="brand" href="#oversikt" aria-label="${esc(p.name)}, til toppen">${logoMark()}${esc(p.name)}</a>
  <nav class="tabs glass" aria-label="Kapitler">${ch.map(([id, t], i) => `<a href="#${id}" data-chapter="${id}"><i>0${i + 1}</i>${esc(t)}</a>`).join('')}</nav>
  <div class="top-right">
    <button type="button" class="sound glass" id="soundBtn" aria-pressed="false" aria-label="Lyd: Av" title="Lyd: Av">
      <svg viewBox="0 0 18 16" aria-hidden="true"><path d="M1 6v4h3l4 3V3L4 6z" fill="currentColor"/><path class="s-on" d="M11 5.5a3.5 3.5 0 010 5M13 3.5a6.5 6.5 0 010 9" fill="none" stroke="currentColor" stroke-width="1.2"/><path class="s-off" d="M11.5 6l4 4M15.5 6l-4 4" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>
    </button>
    <div class="mood glass" role="group" aria-label="Lysstemning">
      <button type="button" data-mood="day" aria-pressed="true" aria-label="Dag"><svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="3" fill="currentColor"/><path d="M8 1v2M8 13v2M1 8h2M13 8h2M3 3l1.4 1.4M11.6 11.6L13 13M13 3l-1.4 1.4M4.4 11.6L3 13" stroke="currentColor" stroke-width="1.2"/></svg><span>Dag</span></button>
      <button type="button" data-mood="night" aria-pressed="false" aria-label="Kveld"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M13 9.5A5.5 5.5 0 016.5 3 5.5 5.5 0 1013 9.5z" fill="currentColor"/></svg><span>Kveld</span></button>
    </div>
    <a class="cta" href="#kontakt">${esc(p.hero.primary)}</a>
  </div>
</header>

<div class="pins">${ids.map(id => `<button class="pin" data-zone="${id}" aria-label="Åpne ${esc(p.areas[id].name)}"><span class="dot"></span><span class="tip">${esc(p.areas[id].name)}</span></button>`).join('')}</div>
<div class="pois" aria-hidden="true">${p.quality.pois.map(o => `<span class="poi" data-poi="${o.id}"><i></i>${esc(o.label)}</span>`).join('')}</div>
<div class="badge3d" aria-hidden="true"><b>${esc(ILL)}</b><span>${esc(p.terrainNote)}</span></div>

<main>
  <section class="chapter hero" id="oversikt" data-chapter="oversikt" data-cam="0">
    <p class="hero-kicker">${esc(p.hero.kicker)}</p>
    <h1 class="display hero-title">${lines([p.name])}</h1>
    <div class="hero-foot">
      <p class="hero-lead">${esc(p.hero.lead)}</p>
      <div class="hero-actions"><a class="btn" href="#kontakt">${esc(p.hero.primary)}</a><a class="btn btn-line" href="#delomrader">${esc(p.hero.secondary)}</a></div>
    </div>
    <p class="scroll-cue"><span class="cue-line"></span>${esc(p.hero.cue)}</p>
  </section>

  <section class="chapter" id="kvaliteter" data-chapter="kvaliteter" data-cam="1">
    <div class="col">
      <h2 class="display lines">${lines(p.quality.title)}</h2>
      <p class="lead rv">${esc(p.quality.lead)}</p>
      <dl class="stats rv">${p.quality.stats.map(stat).join('')}</dl>
      <dl class="near rv" aria-label="Hverdagsavstander">${p.quality.distances.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
      <ul class="facts rv">${p.quality.highlights.map(([k, v]) => `<li><b>${esc(k)}</b><p>${esc(v)}</p></li>`).join('')}</ul>
    </div>
  </section>

  <section class="chapter" id="delomrader" data-chapter="delomrader" data-cam="2">
    <div class="col">
      <h2 class="display lines">${lines(p.zones.title)}</h2>
      <p class="lead rv">${esc(p.zones.lead)}</p>
      <ol class="list glass rv" id="zoneList">${ids.map(id => { const a = p.areas[id]; return `<li><button class="row" data-zone="${id}" aria-label="Åpne ${esc(a.name)}"><span class="r-num">${esc(a.stage)}</span><span class="r-name">${esc(a.name)}</span><span class="r-meta">${esc(a.units)}${/^(\d|Maks|Inntil)/.test(a.units) && !/totalt/.test(a.units) ? ' enheter' : ''}</span></button></li>`; }).join('')}</ol>
      <div class="list-tools rv"><button type="button" class="btn btn-line compare-btn" id="compareBtn">${esc(p.zones.compare)}</button><p class="hint">${esc(p.zones.hint)}</p></div>
    </div>
  </section>

  <section class="strip" id="galleri" data-chapter="galleri" data-cam="2.5" aria-label="Steder og skisser">
    <div class="strip-head"><h2 class="display lines">${lines(p.gallery.title)}</h2></div>
    <div class="strip-view"><div class="strip-track">${p.gallery.items.map(i => frame(i, has)).join('')}</div></div>
  </section>

  <section class="chapter" id="utvikling" data-chapter="utvikling" data-cam="3">
    <div class="col col-right">
      <h2 class="display lines">${lines(p.development.title)}</h2>
      <p class="lead rv">${esc(p.development.lead)}</p>
      <dl class="stats stats-2 rv">${p.development.stats.map(stat).join('')}</dl>
      <ul class="facts rv">${p.development.points.map(([k, v]) => `<li><b>${esc(k)}</b><p>${esc(v)}</p></li>`).join('')}</ul>
      <section class="faq rv" aria-labelledby="faqTitle">
        <h3 class="sub-title" id="faqTitle">${esc(p.development.faqTitle)}</h3>
        ${p.development.faq.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}
      </section>
      ${docs.length ? `<section class="docs rv" aria-labelledby="docsTitle">
        <h3 class="sub-title" id="docsTitle">${esc(p.development.docsTitle)}</h3>
        <ul>${docs.map(d => `<li><a href=".${d.src}" target="_blank" rel="noopener">${esc(d.title)}<span>PDF</span></a></li>`).join('')}</ul>
      </section>` : ''}
    </div>
  </section>

  <section class="closing" id="kontakt" aria-labelledby="kontaktTitle">
    <div class="closing-head"><h2 class="display" id="kontaktTitle">Prosjektinformasjon og innspill</h2></div>
    <div class="closing-grid">
      <div class="closing-info">${p.closing.map(([t, txt]) => `<article class="ex-card"><span class="ex-tag">Eksempeltekst – forslag til innhold</span><h3>${esc(t)}</h3>${txt.map(s => `<p>${esc(s)}</p>`).join('')}</article>`).join('')}</div>
      <div class="panel glass">
        <h3 class="panel-title">${esc(c.title)}</h3>
        <p class="form-intro">${esc(c.intro)}</p>
        <form id="contact-form" novalidate>
          <div class="field"><span class="lbl" id="roleLbl">Jeg er</span><div class="chips" role="radiogroup" aria-labelledby="roleLbl">${c.roles.map((r, i) => `<button type="button" class="chip" role="radio" data-role="${esc(r)}" aria-checked="${i === 0}">${esc(r)}</button>`).join('')}</div></div>
          <div class="field"><label for="tema">Gjelder</label><select id="tema" name="tema"><option value="" disabled selected>Velg tema – f.eks. Natur, kyststi og friluft</option>${c.topics.map(t => `<option>${esc(t)}</option>`).join('')}</select></div>
          <div class="field"><label for="navn">Navn</label><input id="navn" name="navn" type="text" autocomplete="name" placeholder="F.eks. Kari Nordmann" required><span class="error" aria-live="polite"></span></div>
          <div class="field"><label for="epost">E-post</label><input id="epost" name="epost" type="email" autocomplete="email" placeholder="F.eks. kari@eksempel.no" required><span class="error" aria-live="polite"></span></div>
          <div class="field"><label for="telefon">Telefon (valgfritt)</label><input id="telefon" name="telefon" type="tel" autocomplete="tel" placeholder="F.eks. 900 00 000"><span class="error" aria-live="polite"></span></div>
          <div class="field"><label for="melding">Melding</label><textarea id="melding" name="melding" rows="5" placeholder="Eksempel: Jeg går ofte turen fra Frekhaug sentrum ned mot sjøen. Blir dagens tursti gjennom furuskogen bevart, og hvordan er adkomsten til kyststien tenkt i anleggsperioden? Det hadde også vært fint å vite om det kommer parkering ved turstartpunktet."></textarea></div>
          <button type="submit" class="btn">Send innspill</button>
        </form>
        <div class="confirm" id="confirm" role="status" tabindex="-1" hidden>
          <h3 class="panel-title" id="confirmTitle">${esc(c.thanks)}</h3>
          <p id="confirmText">${esc(c.thanksText)}</p>
          <div class="mail-out" id="mailOut" hidden>
            <a class="btn" id="mailLink" href="mailto:${esc(c.email)}">Åpne e-post til ${esc(c.email)}</a>
            <button type="button" class="btn btn-line" id="copyMsg">Kopier meldingstekst</button>
          </div>
          <button type="button" class="btn btn-line" id="reset">Send en ny henvendelse</button>
        </div>
      </div>
    </div>
  </section>
</main>

<footer class="footer">
  <div class="foot-grid">
    <div><p class="foot-brand">${logoMark()}<span>${esc(p.name)}<small>${esc(LOGO_SUB)}</small></span></p><p class="dim">${esc(p.plan)}</p><p class="foot-about">Eksempeltekst: Furefjellet er et langsiktig stedsutviklingsprosjekt på Frekhaug i Alver, der nye tun skal bygges etappevis med kystfuruskogen og sjøen som ramme.</p></div>
    <nav aria-label="Hurtiglenker"><p class="foot-h">Hurtiglenker</p><ul>${[...ch, ['galleri', 'Steder og skisser'], ['kontakt', 'Innspill']].map(([id, t]) => `<li><a href="#${id}">${esc(t)}</a></li>`).join('')}</ul></nav>
    <div><p class="foot-h">Plandokumenter</p><ul>${docs.length ? docs.map(d => `<li><a href=".${d.src}" target="_blank" rel="noopener">${esc(d.title)}</a></li>`).join('') : '<li class="dim">Legges ut når de er klare</li>'}</ul></div>
    <div><p class="foot-h">Kontakt <span class="ex-tag">Eksempel</span></p><p>${c.address.map(esc).join('<br>')}<br>${c.phone ? `<a href="tel:${esc(c.phone.replace(/\s/g, ''))}">${esc(c.phone)}</a><br>` : ''}<a href="mailto:${esc(c.email)}">${esc(c.email)}</a></p><p class="dim foot-small">Kontaktinformasjonen er et eksempel og kan endres.</p></div>
  </div>
  <div class="foot-bottom dim"><span>© <span id="year">2026</span> ${esc(p.company)}, ${esc(p.place)}</span><span class="ill foot-ill">${esc(ILL)}</span></div>
</footer>

<!-- Delområde: sidepanel, lagvelger og solbar -->
<aside class="prospect glass" id="prospect" aria-label="Delområde" aria-hidden="true" hidden>
  <div class="pr-head">
    <span class="pr-status" id="prStatus"></span>
    <span class="pr-head-r">
      <button type="button" class="pr-link" id="prLink" aria-live="polite">Kopier lenke</button>
      <button type="button" class="pr-min" id="prMin" aria-expanded="true" aria-controls="prospect">Minimer</button>
      <button type="button" class="pr-close" id="prClose" aria-label="Lukk delområdet (Esc)">✕</button>
    </span>
  </div>
  <div class="pr-scroll">
    <p class="pr-kicker" id="prKicker"></p>
    <h3 class="pr-name" id="prName"></h3>
    <p class="pr-lead" id="prLead"></p>
    <dl class="pr-key" id="prKey"></dl>
    <h4 class="pr-h">Regulert ramme</h4><ul class="pr-list" id="prFrame"></ul>
    <h4 class="pr-h">Arkitektonisk frihet</h4><p class="pr-free" id="prFree"></p>
    <h4 class="pr-h">Utomhus og nærmiljø</h4><ul class="pr-list" id="prOut"></ul>
    <h4 class="pr-h">Skisser og bilder</h4><div class="pr-shots" id="prShots"></div>
    <p class="pr-note">${esc(p.zones.note)}</p>
    <p class="pr-note pr-keys">Piltaster bytter delområde, 1–5 velger lag, Esc lukker</p>
  </div>
  <div class="pr-foot">
    <div class="pr-nav">
      <button type="button" class="pr-step" id="prPrev">Forrige</button>
      <button type="button" class="pr-step" id="prNext">Neste</button>
    </div>
    <button type="button" class="btn pr-cta" id="prCta">Spør om dette delområdet</button>
  </div>
</aside>

<div class="layersel glass" id="layerSel" role="group" aria-label="Lag i 3D-modellen">${p.layers.map(([id, t], i) => `<button type="button" data-layer="${id}" aria-pressed="${i === 0}">${esc(t)}</button>`).join('')}</div>
<div class="phasebar" id="phaseBar" role="group" aria-label="Utbyggingstrinn">${p.phases.map(([id, t], i) => `<button type="button" data-phase="${id}" aria-pressed="${i === 0}">${esc(t)}</button>`).join('')}</div>
<div class="horizon" aria-hidden="true">${p.horizon.map(([b, t]) => `<span class="hz" data-bearing="${b}"><i></i>${esc(t)}</span>`).join('')}</div>
<p class="horizon-hint">${esc(p.horizonHint)}</p>

<div class="sunbar glass" id="sunbar">
  <button type="button" class="sun-play" id="sunPlay" aria-pressed="false" aria-label="Spill av døgnet">
    <svg viewBox="0 0 12 12" aria-hidden="true"><path class="i-play" d="M2.5 1v10l8-5z"/><path class="i-pause" d="M2 1h3v10H2zM7 1h3v10H7z"/></svg>
  </button>
  <div class="sun-quick" role="group" aria-label="Hurtigvalg for sol">
    <button type="button" data-hour="8.5">Morgen</button>
    <button type="button" data-hour="13">Dag</button>
    <button type="button" data-hour="19">Kveldssol</button>
  </div>
  <label class="sun-slider">
    <span>Sol</span>
    <input type="range" id="hourRange" min="8" max="22" step="0.05" value="14" aria-label="Klokkeslett for sol, 08:00 til 22:00">
    <output id="hourOut" for="hourRange">14:00</output>
  </label>
</div>

<div class="compare" id="compare" role="dialog" aria-modal="true" aria-labelledby="cmpTitle" hidden>
  <div class="cmp-inner glass">
    <div class="cmp-head"><h3 class="panel-title" id="cmpTitle">${esc(p.zones.compareTitle)}</h3><button type="button" class="pr-close" id="cmpClose" aria-label="Lukk oversikten (Esc)">✕</button></div>
    <div class="cmp-scroll"><table class="cmp-table" id="cmpTable"></table></div>
    <p class="pr-note">${esc(p.zones.note)}</p>
  </div>
</div>
<dialog class="lightbox" id="lightbox" aria-label="Bilde">
  <div class="lb-stage"><img alt=""></div>
  <button type="button" class="lb-nav lb-prev" id="lbPrev" aria-label="Forrige bilde (←)"><span aria-hidden="true">←</span> Forrige</button>
  <button type="button" class="lb-nav lb-next" id="lbNext" aria-label="Neste bilde (→)">Neste <span aria-hidden="true">→</span></button>
  <div class="lb-bar"><p class="lb-title" id="lbTitle"></p><span class="lb-count" id="lbCount" aria-live="polite"></span><span class="ill" id="lbIll" hidden>${esc(ILL)}</span></div>
  <button type="button" class="pr-close lb-close" aria-label="Lukk bilde (Esc)">✕</button>
</dialog>`;
}
