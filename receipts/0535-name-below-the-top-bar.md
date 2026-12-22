---
receipt: 0535
clauses: [SPEC-app-local§por-decidir]
code_sha: 8411327
verifier: code
novedad: arreglo: «Ya lo pagué» opens the payments page with the debt's name below the top bar, on the Mac and on the phone.
novedad_es: arreglo: «Ya lo pagué» abre la página de pagos con el nombre de la deuda debajo de la barra de arriba, en la Mac y en el teléfono.
---

# 0535 — The debt's name stops below the top bar

## red

On the invented household of `tests/fixtures/tablero-hogar`, with both loans marked as paid this month, «Ya lo pagué»
on the board's first card opens `/pagos#pago-tarjeta-alfa-sint`. The browser scrolled that row to the window's top
edge, and the sticky top bar covered it: the row started at 0 px under a bar of 56 px in the Mac window (1280 × 820),
of 94 px in the Mac window with the «¿Quién eres?» identity line, and of 138 px on the phone (390 × 844), where the
household door's identity line wraps to two lines. In every view the debt's name «Alfa sint» was hidden. With the
row's `scroll-margin-top` taken out, the new test fails with «Mac window: the row of «Alfa sint» starts at -0.3125 px,
inside the bar that ends at 56 px».

## green

- `node --test scripts/lib/por-decidir.test.mjs => 35 passed, none failed @ 8411327`. The new test renders the page in
  headless Chrome frames of each view's size, opened at the link's fragment, and checks that the row starts below the
  bar and that the point at the centre of the debt's name belongs to the name. It fails without the row's
  `scroll-margin-top`, without the bar's identity-line height (94 px bar, row at 59.7 px) and without the narrow
  window's third line (138 px bar, row at 98.5 px).

## note

`--alto-cabeza` (marco.mjs) adds up the bar's own sizes, since CSS cannot read an element's height and the screens run
no script. If the bar's rows or sizes change, that sum changes with them; the test catches a bar taller than the sum
in the three views it renders. Only Chrome was run: the Mac window and the phone's Safari use WebKit, which supports
`scroll-margin-top` on fragment navigation. `/registro#confirmar-un-dato` still stops its heading under the bar; this
change does not touch it. Pictures of the three views before and after went with the pull request.
