---
receipt: 0542
clauses: [SPEC-app-local§registro]
code_sha: 38d8846
verifier: code
novedad: improvement: the phone pages fit the width of every iPhone, and a «Mandar a finco» Shortcut sends shared text as a gasto.
novedad_es: mejora: las páginas del teléfono caben en el ancho de cualquier iPhone, y el atajo «Mandar a finco» manda como gasto un texto compartido.
---

# 0542 — finco pages on an iPhone

## red

On the invented households of the visual harness, at 390 px the harness counted 1274 targets under 44 px; after its metric
was fixed (a checkbox's label is its target, a link inside a sentence is none) the real ones were the «una tarjeta» /
«un préstamo» buttons of the empty board (29 px: 2 per page at 320, 390 and 430). At 320 px the tag «Saldo hoy: el documento
dice otra cosa» of «Ver todos los datos» was cut by its card (nowrap). With the .ini-enlace fix taken out the harness reads
2 small targets on app-vacio at each width; with it, 0.

## green

- `node tests/herramientas/arnes-visual.mjs => 246 pages × 320/390/430/1100 × light/dark, no horizontal overflow at any iPhone width, 0 small targets, rules within the closed list @ 38d8846`.
- `node --test scripts/lib/atajo-gasto-archivo.test.mjs => 20 passed @ 38d8846`; the new «Mandar a finco» test fails when the
  shortcut is not declared for the share sheet (`WFWorkflowTypes` empty).
- `node --test $(node scripts/tandas.mjs lentas) => 1741 tests, none failed @ 38d8846`; the fast batch ran 4062 tests with one failure, the receipt marker without its file (this file).

## note

Not built here: a service worker with an offline page, and a wake-only push. They need three decisions the maintainer holds
(https for the phone door, a JavaScript exception to the zero-script rule of the app, and an exemption in the network
audit for a file that calls fetch). The shortcut sends text only: a PDF with a key would be a second route for the key.
Only Chrome was run; the shortcut file is unsigned here (signing needs the Mac).
