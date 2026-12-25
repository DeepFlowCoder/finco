---
receipt: 0549
clauses: [SPEC-finanzas§asesor]
code_sha: 3e2b925
verifier: code
novedad: change: the CFO may send up to 150 envelopes per month instead of 60; the per-run ceiling stays at 8 and an envelope holds the same kind of data.
novedad_es: cambio: el CFO puede enviar hasta 150 sobres al mes en vez de 60; el tope por corrida sigue en 8 y un sobre lleva el mismo tipo de dato.
---

# 0549 — the monthly envelope cap is 150

## red

On main (3e2b925), `TOPE_SOBRES_POR_MES` is 60. With the constant put back to 60 on this change, `bitacora.test.mjs` and `consulta-cfo-pestana.test.mjs` fail 6 tests (the typed cap in the counters, the denial at the 151st call and the cap's own test).

## green

- `node --test $(node scripts/tandas.mjs rapidas)`: 4179 pass, 0 fail on the change.
- `node --test $(node scripts/tandas.mjs lentas)`: 1869 tests, 1866 pass, 0 fail (the rest skipped by their own conditions). A first run failed `junta-sola.test.mjs` («con 53 sobres gastados…»): it typed 53, 52 and 59, which came from 60; they are now 143, 142 and 149, derived from the same cap and the 8-envelope run goal.
- Every text that states the cap reads the constant: the counters of «Tu CFO» and «Tu semana», the denial at the cap, the junta prompt, the terminal acknowledgement of `ops/cfo-junta.sh` and the sentence of the proposals screen (which had a typed 60).
- `TOPE_MAX_POR_CORRIDA` stays 8. FC-Entry 110 in `decisions.md` records the widening.

## note

- The 60 in `tablero.mjs` (verification marker cells) is unrelated.
- Invented households only; no real data was opened.
