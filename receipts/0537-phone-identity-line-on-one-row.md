---
receipt: 0537
clauses: [SPEC-app-local§hogar]
code_sha: e6c463b
verifier: code
novedad: arreglo: on the phone, «Estás como», «Novedades» and «Salir» fit one line of the top bar, so the bar covers less of the screen.
novedad_es: arreglo: en el teléfono, «Estás como», «Novedades» y «Salir» caben en un renglón de la barra de arriba, que ya tapa menos pantalla.
---

# 0537 — The phone's identity line keeps one row

## red

On the invented household of `tests/fixtures/tablero-hogar`, the payments page as the household door serves it to
«Pareja sintética» on a 390 × 844 phone, in headless Chrome with the wide fallback font (DejaVu Sans): the identity
line «Estás como: Pareja sintética · Novedades · Salir» needed about 368 px of the 358 px row, so «Salir» dropped
alone to a third line and the sticky bar stood 138 px instead of 94. It did the same at 375 and 360 px, and at 320 px
the name took a line of its own above «Novedades · Salir» (bar of 113.5 px). The new test fails on the code before
this change with «phone 390: «Salir» sits at 115 px and «Novedades» at 71 px».

## green

- `node --test scripts/lib/por-decidir.test.mjs => 36 passed, none failed @ e6c463b`. The new test renders the page
  at 390 and 320 px and checks that the name, «Novedades» and «Salir» share one line and that the bar is 94 px; at
  390 px the name takes one line. It fails with the phone's old spacing (the name takes two lines at 390 px) and with
  a row that may wrap again (at 320 px the name sits at 58.75 px, «Novedades» at 90.5 px). The test for «Ya lo
  pagué» now also checks that the payment row stops no more than 5 px below the bar; with the third row that
  `--alto-cabeza` added up to 760 px put back, it fails with «phone: the row of «Alfa sint» stops 48.484375 px below
  the bar that ends at 94 px».

## note

The row's height no longer depends on the font: the identity row never wraps, and the name gives way inside it (a
second line, then «…»). That is why `--alto-cabeza` (receipt 0535) drops its third row on narrow screens. With a
font of Helvetica's widths (Liberation Sans) the line already fit at 390 px before this change, so on an iPhone that
third row most likely stopped a payment row 48 px below the bar. Only Chrome was run; WebKit (the Mac window and
the iPhone's Safari) was not.
