---
receipt: 0529
clauses: [SPEC-finanzas§pago-hecho, SPEC-app-local§semana]
code_sha: 92e42ae
verifier: code
novedad: «Ya lo pagué» shows each payment with its due day and plain buttons, and each button shows what would change before you confirm; «Tu semana» and corrections say where each button leads, and dates read in words.
novedad_es: «Ya lo pagué» muestra cada pago con su día límite y botones claros, y cada botón te enseña qué cambiaría antes de confirmar; «Tu semana» y corregir dicen adónde lleva cada botón, y las fechas se leen en palabras.
---

# 0529 — «Ya lo pagué», «Tu semana» and corrections read in plain words

## red

On the invented household of `tests/fixtures/tablero-hogar`, «Ya lo pagué» listed each debt with internal words
(«gasto_fijo», «(del modelo)», «simular»), a raw `2026-10-09` date and preselected choices. «Tu semana» named its
sources and buttons by finco's inner parts («el juez», «denominador», «Abrir la puerta», «Abrir la vista»), and the
correction page labelled each line `elegir p2:2`. The harness's closed list held 108 lines of raw dates across the
exported pages. Pictures of the three screens taken on `main` before this change, at 1100 and 390 px, show each of these.

## green

- `node --test scripts/lib/app-local-pagos.test.mjs => 21 passed, none failed @ 92e42ae`. Each debt is one row with its
  name, kind and «vence el 9 oct»; a card offers «Pagué el total», «El mínimo» and «Otro monto», a loan or a fixed cost
  «Pagué lo previsto» and «Otro monto», nothing chosen. Each press shows Antes and Después and writes nothing until the
  «sí»; a stale preview and a busy lock save nothing.
- `node --test scripts/lib/pagos-pantalla.test.mjs => 33 passed, none failed @ 92e42ae`. The payments view imports only
  page code and wording modules, and the names module's only import is the date formatter.
- `node --test scripts/lib/asuntos-cfo.test.mjs => 8 passed, none failed @ 92e42ae`. «Tu semana» names each source and
  destination in words, and an unknown destination falls back to «Abrir».
- `node --test scripts/lib/app-local-corregir.test.mjs => 17 passed, none failed @ 92e42ae`. Each line's button reads
  «Corregir línea N de la página M».
- `node --test scripts/lib/fecha-palabras.test.mjs => 7 passed, none failed @ 92e42ae`. A date reads «9 oct» or
  «octubre 2026»; a file name or anything not exactly a date comes back unchanged.
- `node --test scripts/lib/lenguaje-claro.test.mjs => 11 passed, none failed @ 92e42ae`. The removed words are on the
  closed list of what a screen may not say.
- `node tests/herramientas/arnes-visual.mjs --no-captures --out <folder in the temp dir> => exit 0, 245 pages within the closed list, no raw-date lines @ 92e42ae`.

## note

A local visit in Chrome on the invented household pressed every button of «Ya lo pagué» and read the ledger after each
request: previews wrote nothing, only confirmations saved. A partner in read-only mode through the household door sees
every row with no form and no button note. At 1100 and 390 px every button of a row measured the same height with the
same gap to its neighbours, and an open «Cambiar el día» or «Otro monto» took the whole column. Pictures at 1100 and
390 px went with the pull request. No figure, judge or rule changed.
