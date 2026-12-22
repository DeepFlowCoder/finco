---
receipt: 0539
clauses: [SPEC-app-local§por-decidir, SPEC-app-local§version-en-la-cabeza]
code_sha: 69ca9f5
verifier: code
novedad: arreglo: in a very narrow Mac window, «Ya lo pagué» and «Confirmar un dato» open with the debt's name or the heading below the top bar.
novedad_es: arreglo: en una ventana de la Mac muy angosta, «Ya lo pagué» y «Confirmar un dato» abren con el nombre de la deuda o el título debajo de la barra de arriba.
---

# 0539 — The narrow Mac window's top bar has a height the stopping point knows

## red

On the invented household of `tests/fixtures/tablero-hogar`, the payments page as the Mac window serves it (its pages
marked with `data-ventana`, which shows the update control beside the version), opened at the row «Ya lo pagué» links
to, in headless Chrome at 320 × 820. At 480 px and below the window let the bar's first row (finco, the version,
«Buscar versión nueva» and «apagar la app») wrap wherever the words' widths said, and `--alto-cabeza` counted one
line. With an installed version and the wide fallback font (DejaVu Sans) the bar stood 117 px alone, 162 px for the
captain after «¿Quién eres?» and 118 px for the partner, against a stopping point of 56, 94 and 94 px; the first row
wrapped from 440 px down. With a font of Helvetica's widths (Liberation Sans) it wrapped from 400 px down.
`/registro#confirmar-un-dato` hid its heading the same way. With the narrow window added to
`tests/herramientas/stop-below-the-bar.mjs`, both tests fail on the code before this change: «Mac window at 320 px:
#pago-tarjeta-alfa-sint («Alfa sint») starts at 59.984375 px, inside the bar that ends at 117 px», and the same for
«Confirmar un dato» at 59.671875 px.

## green

- `node --test scripts/lib/por-decidir.test.mjs => 36 passed, none failed @ 69ca9f5`. Its «Ya lo pagué» test opens
  the window at 320 px alone, for the captain and for the partner, through the shared helper, and checks that the
  row starts below the bar, no more than 5 px below it, with the debt's name uncovered.
- `node --test scripts/lib/app-local-huecos.test.mjs => 43 passed, none failed @ 69ca9f5`. Its «Confirmar un dato»
  test runs through the same helper and views. Both tests fail with the bar's grid taken out (the row starts at
  96.984375 px, inside a bar that ends at 117 px) and with the new sums taken out (at 59.984375 px, inside a bar that
  ends at 93 px).

## note

From 480 px down the window's first row now always takes two lines of 44 px, placed by a grid: «finco», the version
and «apagar la app», then the update control alone. Measured in Chrome from 260 to 480 px, in both fonts, with
«Buscar versión nueva», «Actualizar a v1.10» and the long «⊘ editado sin versión», the bar ends where `--alto-cabeza`
says (93 px alone, 138 px with «¿Quién eres?») and the row stops 4 px below it. The cost is a taller bar where one
line used to fit: from about 400 to 480 px, and for the partner, who has no «apagar la app», at every width up to
480 px. Browsers, the phone door and windows wider than 480 px are unchanged: their pictures are identical byte for
byte. Still open: with a long «⊘» version such as «⊘ editado sin versión» and «¿Quién eres?», a window from 481 px
to about 520 px wide (575 px in the wide font) wraps its first row too. Only Chrome was run; the Mac window uses
WebKit.
