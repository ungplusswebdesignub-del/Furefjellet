// =====================================================================
//  ALT INNHOLD PÅ NETTSIDEN. Endre tekst, tall, delområder og bilder her.
//  Kilder: områdeplan Dalstø – Mjåtveitstø (plankart 17018), presentasjon 11.03.2026 og illustrasjonshefte 27.03.2026.
//  Bilder med ill: true får alltid merkingen under (kravet fra oppdragsgiver).
// =====================================================================

export const ILL = 'Illustrasjonsskisse – endelig arkitektur, boligtyper og utforming er ikke fastlåst';
const I = (src, title, ill = true) => ({ src, title, alt: title, ill });

export default {
  name: 'Furefjellet',
  plan: 'Områdeplan Dalstø – Mjåtveitstø',
  company: 'Furefjellet AS',
  place: 'Frekhaug, Alver',
  meta: {
    title: 'Furefjellet – Områdeplan Dalstø – Mjåtveitstø',
    description: 'Interaktiv presentasjon av områdeplanen for Dalstø – Mjåtveitstø på Frekhaug i Alver: 696,5 daa mellom fire fjorder og kystfuruskog, med inntil 800 boliger over tid.',
    // Delingskort (SMS, iMessage, Snapchat o.l.) krever full adresse
    url: 'https://ungplusswebdesignub-del.github.io/Furefjellet/',
    image: '/images/og-furefjellet.png',
    imageAlt: 'Furefjellet – Dalstø · Mjåtveitstø. Utsikt over fjorden fra Furefjellet, med logo.'
  },

  // ---------- 3D ----------
  model: {
    modelUrl: '/models/furefjellet.glb', // valgfri Blender-modell i public/models – finnes den ikke, brukes volummodellen
    scale: 1, position: [0, 0, 0], rotationY: 0,
    hdrDay: '/models/env-day.hdr',
    hdrNight: '/models/env-night.hdr'
  },
  terrainNote: 'Terreng og høydekoter fra Kartverket og reguleringsplankart (moh.).',

  hero: {
    image: I('/images/hero/utsikt-furefjellet.webp', 'Utsikt fra Furefjellet'),
    kicker: 'Områdeplan Dalstø – Mjåtveitstø',
    lead: 'Et nytt bomiljø mellom fire fjorder og kystfuruskog, 1,5 km fra Frekhaug sentrum. Utviklet i offentlig-privat samarbeid mellom Furefjellet AS og Alver kommune.',
    primary: 'Ta kontakt', secondary: 'Se delområdene',
    cue: 'Dra for å se rundt, scroll for å gå videre'
  },

  quality: {
    tab: 'Kvaliteter og natur',
    title: ['Natur først,', 'så husene'],
    lead: 'Nesten halvparten av planområdet blir liggende som skog, kyststi og turterreng. Boligene legges i lommene mellom, der terrenget og sola gir best plass.',
    stats: [
      { value: 800, prefix: '~', label: 'boenheter over 20–30 år' },
      { value: 284, label: 'ferdig detaljregulert, klare for rammesøknad' },
      { value: 287, suffix: ' daa', label: 'varig vernet grønnstruktur og LNF, 41 % av 696,5 daa' },
      { value: 103.9, dec: 1, suffix: ' moh.', label: 'Furefjellet, med utsikt mot Herdle-, By-, Salhus- og Osterfjorden' }
    ],
    highlights: [
      ['Kyststi og turveier', 'Stinettet følger tråkkene folk allerede går, fra fjæra opp til toppen.'],
      ['BMX-anlegg', 'Om lag 5 000 m² sykkelbane og aktivitetsflate for barn og unge.'],
      ['Kulturminner', 'Steingardene fra 1889 tas vare på, og det gamle torvhuset restaureres.'],
      ['Trygg vei', 'Ny rundkjøring på FV564 og trafikksikring i Mjåtveitmarka, i samarbeid med velforeningen.'],
      ['Massebalanse', '30 300 m³ stein fra området brukes internt. Det sparer tusenvis av lastebillass, og all matjord gjenbrukes.'],
      ['Grunnforhold', 'Fast fjell. Ingen kvikkleire.'],
      ['Elvemuslingen', 'Interne veier saltes ikke, og overvannet ledes til sjøen, så Mjåtveitelva holdes ren.']
    ],
    // hverdagsavstander: [mål, hva]
    distances: [
      ['0 min', 'Kyststi, turveier, BMX-bane og planlagt gårdsbarnehage rett utenfor døren'],
      ['1,5 km', 'Gang- og sykkelvei til Frekhaug senter og hurtigbåtkai, med direktebåt til Bergen sentrum'],
      ['4× / time', 'Bussavganger i rushtiden langs FV564, og trygg skolevei til Sagstad skule og ungdomsskole']
    ],
    // etiketter i 3D-modellen (id = sted i scene.js)
    pois: [
      { id: 'topp', label: 'Furefjellet 103,9 moh.' }, { id: 'kyststi', label: 'Kyststi langs Herdlefjorden' },
      { id: 'bmx', label: 'BMX og ballbinge' }, { id: 'torvhuset', label: 'Torvhuset' },
      { id: 'steingard', label: 'Steingarder fra 1889' }, { id: 'barnehage', label: 'Gårds- og friluftsbarnehage' }
    ]
  },

  zones: {
    tab: 'Delområder',
    title: ['Seks delområder,', 'åpne muligheter'],
    lead: 'Planen setter rammene: antall boliger, høyder og hvor mye som kan bygges. Innenfor dem er arkitektur og boligtyper fortsatt åpne.',
    hint: 'Velg et delområde i listen eller i modellen',
    compare: 'Sammenlign alle',
    compareTitle: 'Oversikt over alle delområder og rammer',
    note: 'Rammene er hentet fra områdeplanen. Tall for utnyttelse gjelder per felt i plankartet.'
  },

  gallery: {
    title: ['Steder og', 'skisser'],
    items: [
      I('/images/gallery/utsikt-kveld.webp', 'Kveld over fjorden', false),
      I('/images/houses/b3-flyperspektiv.webp', 'Referanseeksempel – lavblokker rundt bilfritt tun'),
      I('/images/houses/b2-enebolig-skrent.webp', 'Mulig enebolig i terreng, B2'),
      I('/images/houses/bh-uteliv.webp', 'Uteliv ved barnehagen'),
      I('/images/gallery/uteskole-skog.webp', 'Uteskole i skogen', false),
      I('/images/houses/b1-tun.webp', 'Tun i B1'),
      I('/images/gallery/gardseng.webp', 'Gårdsenga', false),
      I('/images/houses/bt-landskap.webp', 'Videre etapper i landskapet')
    ]
  },

  development: {
    tab: 'Utvikling og kontakt',
    title: ['Bygd trinn', 'for trinn'],
    lead: 'Infrastrukturen bygges ut etter hvert som feltene tas i bruk. Første trinn, B1, kan starte fra eksisterende vei.',
    stats: [
      { value: 68.8, dec: 1, prefix: '+', suffix: ' %', label: 'befolkningsvekst på Frekhaug 2005–2025' },
      { value: 0, suffix: ' kr', label: 'kommunal teknisk risiko' }
    ],
    points: [
      ['Etterspørsel', 'Høyest omsetningshastighet for boliger i Nordhordland.'],
      ['Trinnvis utbygging', 'Vei, vann og avløp bygges i takt med delområdene.'],
      ['Fleksibel boligmiks', 'Planen gir stor frihet i fordeling mellom småhus, rekkehus og leiligheter.']
    ],
    faqTitle: 'Vanlige spørsmål om områdeplanen',
    faq: [
      ['Er boligene og byggene ferdig tegnet?', 'Nei. Planen fastsetter bare de ytre rammene: høyder, utnyttelse og maks antall enheter. Arkitektur og boligtyper er åpne.'],
      ['Hva gjøres med trafikksikkerheten i Mjåtveitmarka og på FV564?', 'Det bygges ny rundkjøring på FV564, 3,25 m bredt fortau, opphøyde gangfelt og støyskjerming til maks 55 dB. Tiltakene gjennomføres i tett samarbeid med velforeningen.'],
      ['Blir det mye anleggstrafikk gjennom eksisterende boligfelt?', 'Nei. Om lag 30 300 m³ sprengstein brukes direkte i egne veier. Det sparer nabolaget for tusenvis av lastebillass, og all matjord gjenbrukes lokalt.'],
      ['Hvordan ivaretas naturen, strandsonen og elvemuslingen i Mjåtveitelva?', '287 daa (41 %) vernes varig som grønnstruktur og LNF, med åpen kyststi. Barnehagens 40 parkeringsplasser blir offentlig utfartsparkering på kveld og helg, og 21 daa ved elva er tilbakeført til LNF. Interne veier saltes ikke, overvann ledes til sjø, og anleggsarbeid stanses automatisk ved turbiditet over 1 FNU.'],
      ['Bygges alle de ~800 boligene samtidig?', 'Nei. 284 enheter er detaljregulert nå, fordelt på fem etapper. Resten er en langsiktig boligreserve over 20–30 år, som krever egne detaljreguleringer senere.'],
      ['Hva er den økonomiske risikoen for Alver kommune?', '0 kr i kommunal teknisk risiko. Teknisk infrastruktur bekostes 100 % privat gjennom utbyggingsavtaler.']
    ],
    docsTitle: 'Offisielle plandokumenter (PDF)',
    docs: [
      { src: '/docs/plankart-2026.pdf', title: 'Plankart, områdeplan Dalstø – Mjåtveitstø (plan 17018)' },
      { src: '/docs/illustrasjonshefte-2026.pdf', title: 'Illustrasjonshefte, 27.03.2026' },
      { src: '/docs/planskildring-2026.pdf', title: 'Planskildring' } // vises automatisk når filen legges i public/docs
    ]
  },

  contact: {
    title: 'Ta kontakt',
    intro: 'Fortell oss hvem du er og hva du lurer på, så svarer vi deg direkte.',
    roles: ['Nabo / nærmiljø', 'Turgåer / friluftsliv', 'Grunneier / samarbeidspartner', 'Annet'],
    topics: ['Hele planområdet', 'Delfelt B1', 'Gårdsbarnehage BH', 'Delfelt B4', 'Delfelt B3', 'Delfelt B2 – Klyngetunet', 'Videre etapper mot vest', 'Natur, kyststi og friluft', 'Vei og trafikk'],
    thanks: 'Takk for henvendelsen', thanksText: 'Vi har mottatt den og svarer deg så snart vi kan.',
    // Tom: skjemaet lager en ferdig utfylt e-post i stedet. Sett f.eks. en Formspree-/Web3Forms-adresse for direkte innsending.
    formEndpoint: '',
    mailTitle: 'Send henvendelsen', mailText: 'Henvendelsen er klar. Trykk knappen under for å sende den fra ditt eget e-postprogram, eller kopier teksten og send den til',
    phone: '', email: 'post@furefjellet.no', address: ['Furefjellet AS', 'Alver']
  },
  // Avslutningsseksjonen nederst: eksempeltekst, byttes ut med endelig innhold
  closing: [
    ['Om utviklingen på Furefjellet', [
      'Furefjellet på Frekhaug i Alver kommune er tenkt utviklet langsiktig og etappevis, slik at hvert nye tun får tid til å finne sin plass i landskapet før neste del bygges.',
      'Kystfuruskogen, bergknausene og utsikten mot fjorden skal være ryggraden i stedet. Nye tunmiljøer legges inn mellom eksisterende vegetasjon, med korte stier mellom tunene og felles uterom der naboer naturlig møtes.'
    ]],
    ['Videre planprosess og medvirkning', [
      'Områdeplanen behandles av Alver kommune, og hver etappe skal gjennom egen detaljering og byggesak. Fremdriften tilpasses kommunal behandling, infrastruktur og behovet i nærmiljøet.',
      'Turstier gjennom området og forbindelsen til kyststien skal holdes åpne så langt det er mulig, også i anleggsperioder. Vi ønsker dialog med naboer, turgåere og lag og foreninger underveis – bruk gjerne skjemaet for innspill og spørsmål.'
    ]]
  ],
  disclaimer: '3D-modell og skisser er illustrasjoner. Endelig arkitektur, boligtyper og utforming er ikke fastlåst.',

  // ---------- Delområder (id = gruppe i 3D-modellen) ----------
  areas: {
    B1: {
      name: 'Delfelt B1', stage: 'Trinn 1', daa: '15,5 daa', fields: 'B03–B05',
      lead: 'Østsiden mot Mjåtveitmarka. Tomannsboliger med saltak langs terrenget, og første felt som kan bygges fra eksisterende vei.',
      units: 'Maks 32', bya: '30–45 %', kote: '+37 til +53', types: 'Tomannsboliger med saltak',
      freedom: 'Plassering, størrelse og uttrykk på husene er åpent innenfor høyder og utnyttelse.',
      frame: [['Felt', 'B03, B04 og B05'], ['Tilkomst', 'Fra eksisterende vei i Mjåtveitmarka'], ['Høyder', 'Bebyggelsen følger kotene, +37 til +53']],
      outdoor: [['Lek', 'Felles lekeareal i tunet'], ['Gange', 'Turvei mot Mjåtveitmarka og videre inn i planområdet'], ['Parkering', 'På egen tomt eller samlet i tunet']],
      images: [I('/images/houses/b1-illustrasjonsplan.webp', 'Illustrasjonsplan B1'), I('/images/houses/b1-gatelop.webp', 'Gateløp i B1'), I('/images/houses/b1-tun.webp', 'Tun i B1')]
    },
    BH: {
      name: 'Gårdsbarnehage BH', stage: 'Trinn 2', daa: '4,9 daa', fields: 'BH',
      lead: 'Gårds- og friluftsbarnehage i dalen mot sør ved Mjåtveitstø. Et lavt klyngetun i tre med dyr, kjøkkenhage og skogen rett utenfor.',
      units: 'Barnehage', bya: '35 %', kote: '+27 til +34', types: 'Lavt klyngetun i tre',
      freedom: 'Bygningenes form og plassering i tunet er ikke låst.',
      frame: [['Areal', '4,9 daa'], ['Høyder', 'Lav bebyggelse mellom +27 og +34'], ['Formål', 'Barnehage med gårdsdrift og friluftsprofil']],
      outdoor: [['Lek', 'Gårdshage, dyr og uteskole i skogen'], ['Matjord', 'All matjord gjenbrukes til frukt- og kjøkkenhage, og den historiske kistegrøfta bevares'], ['Gange', 'Trygg gangforbindelse fra boligfeltene'], ['Parkering', '40 plasser – åpen utfartsparkering for kyststi og turområder på kveld og helg']],
      images: [I('/images/houses/bh-situasjonsplan.webp', 'Situasjonsplan barnehagen'), I('/images/houses/bh-uteliv.webp', 'Uteliv ved barnehagen'), I('/images/houses/bh-overbygd-gate.webp', 'Overbygd gate'), I('/images/houses/bh-gardshage.webp', 'Gårdshagen'), I('/images/houses/bh-gardsdrift.webp', 'Gårdsdrift', false)]
    },
    B4: {
      name: 'Delfelt B4', stage: 'Trinn 3', daa: '12,0 daa', fields: 'B06–B07, BF06–BF08, BF25',
      lead: 'Nordøst for hovedveien. Tomannsboliger, eneboliger og en seksmannsbolig med saltak, rundt det bevarte og restaurerte torvhuset i tørrlødd stein. Eksisterende bolighus i feltet blir stående.',
      units: 'Maks 29', bya: '30–35 %', kote: '+50 til +63', types: 'Tomannsboliger, eneboliger og seksmannsbolig',
      freedom: 'Stor frihet i hustyper og tak, så lenge torvhuset og kulturmiljøet rundt får rom.',
      frame: [['Felt', 'B06, B07, BF06–BF08 og BF25'], ['Kulturminne', 'Torvhuset i tørrlødd stein bevares og restaureres'], ['Høyder', '+50 til +63']],
      outdoor: [['Lek', 'Nærlek ved torvhuset'], ['Gange', 'Turvei mot Furefjellet og B3'], ['Parkering', 'Innenfor feltene, med egen bildelingsplass ved innkjørselen']],
      images: [I('/images/houses/b4-illustrasjonsplan.webp', 'Illustrasjonsplan B4'), I('/images/houses/b4-eksempel-1.webp', 'Eksempel på bebyggelse i B4'), I('/images/houses/b4-eksempel-2.webp', 'Eksempel på bebyggelse i B4')]
    },
    B3: {
      name: 'Delfelt B3', stage: 'Trinn 4', daa: '19,8 daa', fields: 'BK01, BK10, BB01, BB03–BB04',
      lead: 'Oppunder Furefjellet. Fire rekkehusrekker nederst og sju avtrappede leilighetsbygg øverst, rundt et stort bilfritt parktun.',
      units: 'Inntil 196', bya: '45–55 %', kote: '+54,5 til +90', types: 'Rekkehus og leiligheter',
      freedom: 'Fordeling mellom rekkehus og leiligheter, og uttrykket på byggene, er åpent.',
      frame: [['Felt', 'BK01, BK10, BB01, BB03 og BB04'], ['Høyder', 'Avtrappet fra +54,5 til +90'], ['Tun', 'Stort bilfritt parktun mellom byggene']],
      outdoor: [['Lek', 'Ballbinge og BMX-løype i vest'], ['Bilfritt', 'Parktunet er uten biler'], ['Parkering', 'Parkeringskjeller under leilighetsbyggene og mulighet for bildeling']],
      images: [I('/images/houses/b3-illustrasjonsplan.webp', 'Illustrasjonsplan B3'), I('/images/houses/b3-flyperspektiv.webp', 'Referanseeksempel – lavblokker rundt bilfritt tun'), I('/images/houses/b3-leilighetsbygg-ac.webp', 'Leilighetsbygg A–C'), I('/images/houses/b3-leilighetsbygg-de.webp', 'Leilighetsbygg D–E'), I('/images/houses/b3-rekkehus.webp', 'Rekkehus i B3')]
    },
    B2: {
      name: 'Delfelt B2 – Klyngetunet', stage: 'Trinn 5', daa: '11,0 daa', fields: 'BF09–BF10, BF22–BF24, BK08–BK09',
      lead: 'Sør for B4. Et organisk vestlandsk klyngetun, Havråtunet, med rekkehus og kompakte eneboliger rundt et grøntdrag med små gangbroer.',
      units: 'Maks 27', bya: '30–45 %', kote: '+48 til +62', types: 'Rekkehus og kompakte eneboliger',
      freedom: 'Husene kan grupperes fritt i klynger, med grøntdraget som fast ryggrad.',
      frame: [['Felt', 'BF09, BF10, BF22–BF24, BK08 og BK09'], ['Høyder', '+48 til +62'], ['Grøntdrag', 'Bevares gjennom feltet']],
      outdoor: [['Lek', 'Lek og opphold i grøntdraget'], ['Gange', 'Små gangbroer over grøntdraget, og tursti rett til uteskole og gapahuk'], ['Parkering', '28 fellesplasser i utkanten gir bilfritt klyngetun']],
      images: [I('/images/houses/b2-illustrasjonsplan.webp', 'Illustrasjonsplan B2'), I('/images/houses/b2-enebolig-skrent.webp', 'Enebolig i skrent'), I('/images/houses/b2-enebolig-skog.webp', 'Enebolig i skogkant'), I('/images/gallery/klyngetun-referanse.webp', 'Klyngetun, referanse', false)]
    },
    BT: {
      name: 'Videre etapper mot vest', stage: 'Langsiktig', daa: '154,7 daa', fields: 'B/T, B/F/K, B01, B08–B13',
      lead: 'Senere etapper: kombinert bolig og tjenesteyting i nord (22,4 daa) og de vestlige feltene ned mot Dalstø. Til sammen om lag 800 boliger over 20–30 år.',
      units: 'Inntil 800 boliger totalt', bya: '25 % (B/T)', kote: 'Ikke fastsatt', types: 'Åpent',
      freedom: 'Krever egen detaljregulering. Innhold og utforming er helt åpent.',
      frame: [['Felt', 'B/T, B/F/K, B01, B08–B13'], ['Areal', 'B/T 22,4 daa, B08 43,4 daa, B09 31,5 daa'], ['Status', 'Avsatt i områdeplanen, ikke detaljregulert']],
      outdoor: [['Natur', 'Grønnstrukturen mellom feltene ligger fast'], ['Gange', 'Kyststi og turveier knyttes sammen'], ['Tjenester', 'B/T (22,4 daa) åpner for omsorgsboliger, helse, kultur/idrett eller en mulig fremtidig skole. B/F/K åpner for dagligvare/nærbutikk.']],
      images: [I('/images/houses/bt-landskap.webp', 'Videre etapper i landskapet'), I('/images/houses/bt-atrium.webp', 'Atriumhus, mulig bebyggelse')]
    }
  },

  // Trinnvelgeren (vises i fri 3D-visning på laget Delområder): [id, tekst]. Rekkefølgen er utbyggingsrekkefølgen.
  phases: [['alle', 'Alle trinn'], ['B1', '1 · B1'], ['BH', '2 · Barnehage'], ['B4', '3 · B4'], ['B3', '4 · B3'], ['B2', '5 · B2'], ['BT', '20–30 år (~800)']],
  // Horisontkompass fra toppen av Furefjellet: [kompassretning i grader (0 = nord, 90 = øst), tekst]
  horizon: [[245, 'Herdlefjorden & Askøy'], [180, 'Byfjorden · retning Bergen'], [135, 'Frekhaug sentrum (1,5 km) & Salhusfjorden'], [65, 'Osterfjorden'], [315, 'Eldsfjellet (324 moh.)']],
  horizonHint: 'Dra sideveis for 360° utsikt fra Furefjellet (103,9 moh.)',

  // Lagvelgeren over 3D-scenen
  layers: [['oversikt', 'Oversikt'], ['delomrader', 'Delområder (B1–B4 & BH)'], ['gront', 'Grøntdrag & kyststi (287 daa)'], ['vei', 'Vei & gangnett'], ['utsikt', 'Fjordutsikt']]
};
