---
receipt: 0543
clauses: [SPEC-app-local§gasto-habitos, SPEC-app-local§suscripciones]
code_sha: 4fb1adb
verifier: code
novedad: improvement: «Tu gasto» is much shorter (the lower bands start folded) and each «Suscripciones» list shows its first six charges, with the rest one tap away.
novedad_es: mejora: «Tu gasto» es mucho más corta (las franjas de abajo empiezan plegadas) y cada lista de «Suscripciones» muestra sus seis primeros cargos, con el resto a un toque.
---

# 0543 — shorter «Tu gasto», bounded «Suscripciones»

## red

The visual harness (invented households, Chrome, 1100 px, light) measured «Tu gasto» at 5115 px and «Suscripciones» at 5173 px,
with its «por decidir» band at 2061 px and growing with every detected charge. With the cap raised to 600 the new
«acotada» test fails; with the folds removed the new «plegado» test fails.

## green

- `node tests/herramientas/arnes-visual.mjs --only gasto => «Tu gasto» 3109 px at 1100 (5115 before), 4860 at 430 (9091 before), rules within the closed list @ 4fb1adb`.
- `node --test scripts/lib/app-local-gasto.test.mjs scripts/lib/app-local-suscripciones.test.mjs => 10 consecutive runs, none failed @ 4fb1adb`.
- `node --test $(node scripts/tandas.mjs rapidas) => 4102 tests, none failed @ 4fb1adb`.
- `node --test $(node scripts/tandas.mjs lentas) => 1708 tests, 1706 passed, 2 skipped, none failed @ 4fb1adb`.

## note

The folded bands (hábitos, «Lo que puedes mover», Fugas, «Lo que esta pantalla no ve») keep all their HTML; they only start closed.
The six-charge cap applies per section (Atención, por decidir, Comisiones); the folded charges stay inside the same form, so «Ver qué pasaría» still sees every decision.
