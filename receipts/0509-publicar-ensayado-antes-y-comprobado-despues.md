---
receipt: 0509
clauses: [SPEC-app-local§version-en-la-cabeza]
code_sha: d7ca5bb
verifier: code
novedad: The download page now says finco is for Macs with Apple silicon only, and a version is offered only after the previous one installed it and went back on an invented household.
novedad_es: La página de descargas ahora dice que finco es sólo para Macs con Apple silicon, y una versión se ofrece sólo después de que la anterior la instaló y volvió, sobre un hogar inventado.
---

# 0509 — Publish rehearsed before and verified after

## red

A release ran when someone pushed a tag, built an Intel dmg that often failed, and ended green without anyone reading the published release. Nothing installed the previous version over the new one before offering it.

## green

- `node --test scripts/lib/publicacion-flujos.test.mjs scripts/lib/decidir-publicacion.test.mjs scripts/lib/comprobar-publicada.test.mjs scripts/lib/node-fijado.test.mjs scripts/lib/version-cuenta.test.mjs => all pass @ d7ca5bb`.
- `node --test scripts/lib/ensayo-publicacion.test.mjs => 3 pass, 0 fail @ d7ca5bb`: a sound pair passes, a failing migration and a version that does not start are rejected.

## note

Synthetic data only. The rehearsal ran on Linux with stand-ins for the macOS tools; a real macOS run and a real GitHub run are not exercised before merge.
