---
receipt: 0505
clauses: [SPEC-app-local§tus-datos]
code_sha: 29babb6
verifier: code
novedad: arreglo: Importing a backup into a fresh install asks for one «sí» instead of warning that the app already has your data.
---

# 0505 — Import into a fresh install asks one «sí»

## red

Importing a backup into a fresh install, whose ledger is empty, warned that the app already held data, which was not true and made the import look dangerous.

## green

- `node --test scripts/lib/datos-libro-vacio.test.mjs => 6 pass, 0 fail @ 29babb6`. Over the empty ledger of a fresh install the import asks one confirmation and nothing about existing data; over a household that holds something the person made it still asks the second confirmation.
- `node --test scripts/lib/arranque-vacio.test.mjs => 12 pass, 0 fail @ 29babb6`.

## note

Measured on synthetic fixtures only; no real household was read. Shipped in pull request #43 (commit 24b52c9).
