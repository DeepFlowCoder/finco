---
receipt: 0513
clauses: [SPEC-app-local§por-decidir]
code_sha: da207bf
verifier: code
novedad: arreglo: While you preview a change of level, the board highlights only the button to save it.
novedad_es: arreglo: Al simular un cambio de nivel, el tablero destaca sólo el botón para guardarlo.
---

# 0513 — One primary action while confirming a level

## red

The exported level preview failed `boton-lleno-unico`. The complete synthetic household showed two filled controls; with only income entered, the guided start added a third.

## green

- `node --test --test-concurrency=1 scripts/lib/por-decidir.test.mjs scripts/lib/app-local-nivel.test.mjs scripts/lib/inicio-guiado.test.mjs => 40 passed, none failed @ da207bf`. The level confirmation owns the only filled button in both households. Saving the simulated level and refusing an expired confirmation still work.

- `node --test scripts/lib/lenguaje-claro.test.mjs => 10 passed, none failed @ da207bf`. The exported preview passes the original page rules.

## note

The page rule and its exception list did not change. Both scenarios use invented households.
