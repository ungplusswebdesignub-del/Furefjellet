# Furefjellet – prosjektregler

Interaktiv presentasjon av områdeplan Dalstø – Mjåtveitstø (Vite + three.js). Alt innhold i `src/data/project.js`.

## Miljø
- Windows PowerShell. Bruk alltid `npm.cmd run build` og `npm.cmd test`.
- `npm.cmd test` = `node tests/visual.mjs` (Playwright via Edge, trenger `npm.cmd run dev` på :5173). Ikke bruk `npx playwright test` (ikke installert).
- Byggesteget skal gi 0 feil, testen «Alt ok» og 0 konsollfeil.

## Filsikkerhet
- Kontroll- og testbilder lagres KUN i `tests/shots/` (ignorert av git).
- Skriv aldri filer utenfor prosjektmappen (aldri `C:\c` e.l.). Hjelpeskript i scratchpad, og slettes etterpå.
- Kjør aldri `git reset --hard` eller `git clean`. Lokale endringer legges til side med `git stash`.
- Kildefiler i `_underlag/` er ikke i git; `.claude/settings.local.json` er privat.

## PC-bytte (skole-PC og hjemme-PC)
- Før endringer: `git fetch origin main` og `git status`. Ligger mappen bak: `git pull --ff-only origin main`.
- Etter ferdig arbeid: commit og `git push origin main` (GitHub Pages bygger fra `main`).

## Design- og innholdskrav
- Nordisk arkitektstil: Archivo, fjordskifer `#12232a`, kalkstein, rapsgult som eneste aksent, hårfine linjer.
- Logo: den grønne Furefjellet-logoen i `src/logo.js` (sporet fra `public/images/furefjellet-logo.png`). Ikke tegn den på nytt fritt.
- Alle illustrasjoner og 3D-visningen har fast `ILL`-merking: «Illustrasjonsskisse – endelig arkitektur, boligtyper og utforming er ikke fastlåst».
- Ingen salgsinnhold: ingen priser, kjøp, «til salgs», «solgt», «ledig», boligkjøpsskjema, plantegninger, romlister eller lånekalkulator.
- Fakta (antall boliger, daa, kotehøyder, %-BYA) skal stamme fra plankart/underlag. Ikke finn på tall.

## Hurtigkommandoer
- `/synk` – hent siste versjon fra GitHub og bygg.
- `/publiser` – bygg, test, commit og push til `main`.
