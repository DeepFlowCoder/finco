---
receipt: 0541
clauses: [SPEC-app-local§por-decidir, SPEC-app-local§version-en-la-cabeza]
code_sha: c3dcdc3
verifier: code
novedad: arreglo: in a narrow Mac window on code edited without a version, «Ya lo pagué» and «Confirmar un dato» open below the top bar after «¿Quién eres?».
novedad_es: arreglo: en una ventana de la Mac angosta con código editado sin versión, «Ya lo pagué» y «Confirmar un dato» abren debajo de la barra de arriba después de «¿Quién eres?».
---

# 0541 — The window's first bar row stays on one line beside a long version chip

## red

On the invented household of `tests/fixtures/tablero-hogar`, pages as the Mac window serves them (marked with
`data-ventana`) after «¿Quién eres?», with the version chip swapped for the long ones of code edited after its last
version («⊘ editado sin versión», «⊘ +12 sin versión», «⊘ código distinto»), measured in headless Chrome every 3 px
from 470 to 790 px. From 481 px up the identity row makes the bar a wrapping row, and for the captain «finco», the
chip, «Buscar versión nueva» and «apagar la app» did not fit one line: «apagar la app» dropped to a second line, the
bar stood 142 px against a stopping point (`--alto-cabeza`) of 94 px. With the wide fallback font (DejaVu Sans) that
happened from 482 to 578 px with «⊘ editado sin versión» (to 551 and 545 px with the other two); with a font of
Helvetica's widths (Liberation Sans) from 482 to 515 px. The partner, who has no «apagar la app», and every width from
600 to 1300 px kept the counted height. With a view at 500 px on edited code added to
`tests/herramientas/stop-below-the-bar.mjs`, both tests that use it fail on the code before this change: «Mac window at
500 px on edited code, the captain after «¿Quién eres?»: #pago-tarjeta-alfa-sint («Alfa sint») starts at 98.484375 px,
inside the bar that ends at 142 px», and the same for «Confirmar un dato» at 98.1875 px.

## green

- `node --test scripts/lib/por-decidir-chrome.test.mjs scripts/lib/app-local-huecos.test.mjs => 45 passed, none failed @ c3dcdc3`.
  The «Ya lo pagué» and «Confirmar un dato» tests open the window at 500 px on edited code, for the captain and for
  the partner after «¿Quién eres?», through the shared helper, and check that the row starts below the bar, no more
  than 5 px below it, with its name uncovered.

## note

From 481 to 760 px, in the window with the identity row and the update control, a grid places the first row on one
line, as the grid below 480 px already does: the version and the control give way («…»), neither narrower than a
control's 44 px. The same sweep after the change, over six chips (none, the three long ones, an installed version and
an installed version with an offer), alone, for the captain and for the partner, in both fonts, found the bar at the
height `--alto-cabeza` counts in all 3852 views. Every box of the bar, compared before and after in 900 views (320 to
1280 px, the window and a browser, the household door, both fonts), moved only in the window from 481 to 760 px with the
identity row: for the captain only where the row used to break, and for the partner only the empty navigation, 4 px
narrower and never drawn. The cost is a shortened chip and «Buscar versión nueva» where they did not fit: at 481 px in
the wide font they read «⊘ editado sin …» and «Buscar ver…». Only Chrome was run; the Mac window uses WebKit.
