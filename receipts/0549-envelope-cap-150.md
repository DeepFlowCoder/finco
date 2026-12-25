---
receipt: 0549
clauses: [SPEC-finanzas§asesor]
code_sha: 3e2b925
verifier: code
novedad: change: the CFO may send more envelopes per month than before; the per-run ceiling and the kind of data in an envelope do not change.
novedad_es: cambio: el CFO puede enviar más sobres al mes que antes; el tope por corrida y el tipo de dato de un sobre no cambian.
---

# 0549 — the monthly envelope cap is 150

## red

On main (3e2b925), `TOPE_SOBRES_POR_MES` is 60. With the constant put back to 60 on this change, `bitacora.test.mjs` and `consulta-cfo-pestana.test.mjs` fail 6 tests (the typed cap in the counters, the denial at the 151st call and the cap's own test).

## green

- `node --test scripts/lib/asesor/bitacora.test.mjs scripts/lib/asesor/consulta-cfo-pestana.test.mjs scripts/lib/asesor/consulta-cfo.test.mjs scripts/lib/asesor/bitacora-e2e.test.mjs scripts/lib/asesor/junta-sola.test.mjs scripts/lib/asesor/ops-asesor.test.mjs scripts/lib/app-local-asesor.test.mjs => 90 pass, 0 fail @ 3e2b925`. The cap's own test, the denial at the last call, the counters of both tabs and the junta guard pass with the cap at 150.
- The fast batch of `scripts/tandas.mjs` passes whole (4179 tests) and the slow one passes whole (1869 tests, 3 skipped by their own conditions). A first slow run failed `junta-sola.test.mjs` because it typed numbers that came from the old cap; they are now derived from the new one.
- Every text that states the cap reads the constant: the counters of «Tu CFO» and «Tu semana», the denial at the cap, the junta prompt, the terminal acknowledgement of `ops/cfo-junta.sh` and the sentence of the proposals screen, which had a typed number.
- The per-run ceiling is untouched. FC-Entry 110 in `decisions.md` records the widening.

## note

- The 60 in `tablero.mjs` (verification marker cells) is unrelated.
- Invented households only; no real data was opened.
