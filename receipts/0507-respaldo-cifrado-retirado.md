---
receipt: 0507
clauses: [SPEC-app-local§registro]
code_sha: 89cc864
verifier: code
novedad: The encrypted backup script no longer ships, and Tus datos now says what protects a copy: the plain export you guard and your own backup tool.
novedad_es: El guion de respaldo cifrado ya no viene en el paquete, y «Tus datos» dice qué protege una copia: la exportación sin cifrar que tú guardas y tu propia herramienta de respaldo.
---

# 0507 — the encrypted backup script leaves the package

## red

In the installed layout `ops/respaldo-cifrado.sh` exited 128 with no message and wrote nothing: it required git, and the package's git always fails. It also carried the project's old name and copied the whole tree. The README, the installer notes, the site and the Vision still promised it.

## green

- `node --test $(node scripts/tandas.mjs rapidas) => 3877 pass, 0 fail @ 89cc864` with the script removed and the texts changed.
- `node --test scripts/lib/datos.test.mjs scripts/lib/datos-unidad.test.mjs scripts/lib/app-local-salud.test.mjs scripts/lib/ops-app.test.mjs => 86 pass, 0 fail @ 89cc864`.
- The script had no test of its own, so there is nothing to add to `pruebas-retiradas.mjs`; no `green` cites it.

## note

«Tus datos» now says that a copy is protected by the plain export the administrator guards and by the household's own backup tool. The Vision sentence in `STRATEGY.md` is edited to match. If the encryption design later delivers an encrypted household, its closed volume becomes the encrypted copy.
