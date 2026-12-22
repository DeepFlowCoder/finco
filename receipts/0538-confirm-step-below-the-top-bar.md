---
receipt: 0538
clauses: [SPEC-app-local§registro]
code_sha: 869be6c
verifier: code
novedad: arreglo: «Confirmar un dato» opens with its heading below the top bar, on the Mac and on the phone.
novedad_es: arreglo: «Confirmar un dato» abre con su título debajo de la barra de arriba, en la Mac y en el teléfono.
---

# 0538 — «Confirmar un dato» stops below the top bar

## red

On the invented household of `tests/fixtures/tablero-hogar`, `/registro#confirmar-un-dato` (where the set-up list's
link, «Tu semana», `/huecos` and `ops/huecos.sh` lead) made the browser scroll the step to the window's top edge,
and the sticky top bar covered its heading «Confirmar un dato»: the heading started at 0 px under a bar of 56 px in the
Mac window (1280 × 820), at 0 px under the 94 px bar with the «¿Quién eres?» identity row, and at -0.3 px under the
94 px bar of the phone (390 × 844). With the step's `scroll-margin-top` taken out, the new test fails with «Mac window:
#confirmar-un-dato («Confirmar un dato») starts at 0 px, inside the bar that ends at 56 px».

## green

- `node --test scripts/lib/app-local-huecos.test.mjs => 43 passed, none failed @ 869be6c`. Its new §H-42 renders the
  page in headless Chrome frames of each view's size, opened at the step's fragment, and checks that the step starts
  below the bar, no more than 5 px below it, and that the point at the centre of its heading belongs to the heading. It
  fails without the step's `scroll-margin-top`, with a fixed 60 px margin (Mac window with its identity row: step at
  60 px under a 94 px bar) and with a third row of the bar counted again up to 760 px (phone: step 47.7 px below the
  94 px bar).

## note

The step reuses `--alto-cabeza` (marco.mjs, receipt 0535), the same sum of the bar's sizes the payment rows use. The
Chrome check moved from `por-decidir.test.mjs` to `tests/herramientas/stop-below-the-bar.mjs`, so the payments page,
this step and the phone's identity line (receipt 0537) share it. The payments test still fails without its rows'
margin («starts at -0.3125 px, inside the bar that ends at 56 px»), and the identity-line test still fails on the bar
from before receipt 0537 («Salir» at 115 px, «Novedades» at 71 px). `por-decidir.test.mjs` no longer spawns Chrome
itself, so a `// tanda: lenta` line keeps it in the slow batch, where it already ran. Only Chrome was run: the Mac
window and the phone's Safari use WebKit, which supports `scroll-margin-top` on fragment navigation.
