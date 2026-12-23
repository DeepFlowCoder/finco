---
receipt: 0544
clauses: [SPEC-app-local§registro, STRATEGY§vision]
code_sha: 8139aad
verifier: code
novedad: The Mac window's top bar has «Ocultar montos», which draws the board without amounts until you turn it off, and «Tu registro» lists every way data can leave this Mac and whether each one is on.
novedad_es: la barra de la ventana de la Mac trae «Ocultar montos», que dibuja el tablero sin montos hasta que lo apagues, y «Tu registro» dice cada camino por el que un dato puede salir de esta Mac y si está encendido.
---

# 0544 — hide the Mac window's amounts, and show what leaves this Mac

## red

Nothing in the Mac window hid amounts on demand, and no screen listed every way data can leave this Mac with its real state.
Each new test fails against code that breaks what it guards (one break at a time, restored from the index after each):
the hidden board drawn with amounts, every page or every form running while hidden, the notice forgetting the page it
replaces, a route outside the app's table refused while hidden, an unreadable marker read as «shown», a phone reading or
changing the Mac's mode, the control drawn on a phone, «Mostrar montos» returning to another site, the mode written without
its private file, the mode travelling with an export, the accountant's row missing from the registry, a door's row reading
«(Tailscale)..», the panel missing from or breaking «Tu registro», a new view module importing the network, and the partner
at the Mac refused the eye or «Mostrar montos» (FC-Entry 106).
On a Mac, the window harness fails against each earlier window script (one run and three more each): without the
reload, `atras` shows the restored pages unasked (`volvio` false, one visit each); with the reload and no mark,
`atras-formulario` stays blank on the in-page link's entry after Back (`volvio` false, `enviosTrasAtras` empty) and
Recargar sends the form again (`enviosTrasRecargar` 3); with the mark and no in-page fix, the refusal still brings Back
to the section (`volvio` true) but the in-page link's entry and a section opened with a fragment are missed
(`anclaMarcada` and `recargo` false).

## green

- `node --test $(node scripts/tandas.mjs rapidas) => 4111 tests, none failed @ 8139aad`.
- `node --test $(node scripts/tandas.mjs lentas) => 1737 tests, 1735 passed, 2 skipped, none failed @ 8139aad`.
- `node --test scripts/lib/ocultar-montos.test.mjs scripts/lib/salidas-de-la-mac.test.mjs scripts/lib/app-local.test.mjs scripts/lib/datos.test.mjs scripts/lib/hogar-unidad.test.mjs scripts/lib/personas-hogar.test.mjs scripts/lib/agentes-app.test.mjs scripts/lib/nada-se-enciende-solo.test.mjs => 10 consecutive runs of 219 tests, none failed @ 8139aad`.
- `node tests/herramientas/arnes-visual.mjs --only montos => 11 pages, 88 measurements, rules within the closed list @ 8139aad`.
- `node tests/herramientas/arnes-visual.mjs --only salidas => 2 pages, 16 measurements, rules within the closed list @ 8139aad`.
- `node --test scripts/lib/quien-mac.test.mjs scripts/lib/quien-mac-receptor.test.mjs => 10 consecutive runs of 13 tests, none failed @ 8139aad`.
- `arnes atras servidor-falso.sh apagar-falso.sh <carpeta> => 10 rounds on macOS 15 (WebKit 20621), each back and forward asking for the page again @ 8139aad`.
- `arnes atras-formulario servidor-falso.sh apagar-falso.sh <carpeta> => 10 rounds on macOS 15, the form sent once through Back, the in-page link and Recargar @ 8139aad`.

## note

Every check runs on invented households (`tests/fixtures/tablero-hogar`) with stand-in programs for launchctl, lsof and
Tailscale; nothing reads `data/` or a real statement. The panel reads availability and the dates finco keeps, not network
traffic. Hiding follows the small step chosen (FC-Entry 105): only the board is drawn without amounts, and every other page
of the window answers a notice until the amounts are shown again. The bar's control shows only its eye icon, with its words
as its accessible name and tooltip; where the bar runs short the version and «Buscar versión nueva» give way («…») instead of
the destinations overlapping it. The visual harness sets no `data-ventana` and measures no overlap, so the window's bar was
measured apart in headless Chrome, from 320 to 1300 px, with and without the identity row, in Liberation Sans (Helvetica's
widths) and DejaVu Sans: against main, no new overlap, overflow or height change.

After the independent review the captain chose two changes (FC-Entry 106): anyone at the Mac may hide or show the amounts,
while phones stay refused, and the window's start-up script reloads a page WebKit restores for Back or Forward. A later
review choice (FC-Entry 107) keeps that reload from sending a form again: a form's result comes back as its section's page,
also from the entry an in-page link on the result adds. The window harness's `atras` and `atras-formulario` scenarios
(`tests/herramientas/ventana-mac/main.swift`, its fake server sending `no-store` and counting visits and form sends) check
both; CI only compiles them, and they run by hand on a Mac. The harness exits with its fake server still listening, so
a loop of rounds runs `apagar-falso.sh` after each one; without it, every round after the first fails on a busy port.
