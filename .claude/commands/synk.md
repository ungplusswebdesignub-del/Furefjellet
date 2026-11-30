---
description: Hent siste versjon fra GitHub (origin/main) og bygg
---
Synkroniser denne PC-en med GitHub uten å overskrive lokalt arbeid:

1. Kjør `git status` og `git fetch origin main`. Vis kort om mappen ligger foran/bak og om det finnes lokale endringer.
2. Har mappen ulagrede endringer, spør meg om de skal commites eller legges til side med `git stash` før du henter. Bruk aldri `git reset --hard` eller `git clean`.
3. Kjør `git pull --ff-only origin main`. Feiler den (historikken har delt seg), stopp og forklar hva som skjedde i stedet for å tvinge noe.
4. Kjør `npm.cmd run build` og bekreft 0 feil.
5. Svar kort: hvilke commits som kom inn, og byggeresultatet.
