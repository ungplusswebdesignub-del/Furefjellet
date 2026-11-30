---
description: Bygg, test, commit og push til GitHub (main)
argument-hint: [commit-melding]
---
Publiser endringene til GitHub Pages:

1. Kjør `git fetch origin main` og `git status`. Ligger mappen bak GitHub, kjør `/synk`-stegene først.
2. Kjør `npm.cmd run build` – må gi 0 feil.
3. Kjør `npm.cmd test` (krever at `npm.cmd run dev` kjører på :5173; start den ved behov) – må ende med «Alt ok» og 0 konsollfeil. Stopp og rapporter hvis noe feiler.
4. Se over `git status`: ingen filer fra `tests/shots/`, `_underlag/`, `.claude/settings.local.json` eller hemmeligheter skal med.
5. `git add -A`, deretter `git commit` med en kort norsk melding som beskriver endringen (bruk «$ARGUMENTS» hvis den er gitt).
6. `git push origin main`, og svar kort med commit-hash og hva som ble publisert.
