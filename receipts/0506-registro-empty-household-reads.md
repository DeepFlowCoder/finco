---
receipt: 0506
clauses: [SPEC-app-local§registro]
code_sha: 29babb6
verifier: code
novedad: arreglo: «Tu registro» says there are no accounts, cards or loans yet only when the household really has none, even if other rows exist.
---

# 0506 — Tu registro: the empty-household welcome reads the datos action

## red

With no accounts, cards or loans, «Tu registro» said the household was empty even when its ledger held other rows, and the welcome read the importer's judge straight from a route, which the layer rules forbid.

## green

- `node --test scripts/lib/arranque-vacio.test.mjs => 12 pass, 0 fail @ 29babb6`, including the case with no accounts, cards or loans over other rows.
- `node --test scripts/lib/datos-libro-vacio.test.mjs => 6 pass, 0 fail @ 29babb6`. The datos action's `hogarConDatos` answers as the importer's judge does: true for a household with something the person made, false over the empty ledger of a fresh install, and false when the household cannot be read.

## note

Measured on synthetic fixtures only. Shipped in pull requests #45 (commit abdc325) and #46 (commit 29babb6); the route now asks the datos action, which the slow suite needs.
