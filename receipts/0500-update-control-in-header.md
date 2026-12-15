---
receipt: 0500
clauses: [SPEC-app-local§version-en-la-cabeza]
code_sha: 6b57f57
verifier: code
novedad: The Mac window now shows the installed version at the top left beside finco, with a compact «Actualizar a vX» (or «Buscar versión nueva») control, and the app menu has «Buscar versión nueva…» under «Acerca de finco».
---

# 0500 — Update control in the header

## red

The version sat after the four sections and the only ways to look for or install a new version were the «Ir» menu and
Novedades. A cached offer was never visible from the header.

## green

- `node --test scripts/lib/version-cabeza.test.mjs => 16 pass, 0 fail` @ 6b57f57. The chip follows the brand; an offer
  newer than the verified install reads «Actualizar a v1.6» and asks for that version; a missing, equal, older, errored
  or «al día» offer, or unverified code, reads the manual search and never «al día»; an offer of another commit is not
  shown; `--hogar` carries neither chip nor control.
- Window harness, scenario `versiones`, compiled with `swiftc` from `scripts/ventana-mac` and `tests/herramientas/ventana-mac`
  (invented servers and installers only): a link naming a version the window no longer offers shows a notice and asks
  nothing; the link for the offered version opens the existing confirmation; the app menu lists «Buscar versión nueva…» second,
  and «Ir» keeps ⇧⌘U; the window marks its pages with `data-ventana`, the only pages that show the control.
- The icon-dropping and wrap rules apply only under `html[data-ventana]` (the window's mark): at 900 and 761 px the window row drops
  icons and shows the control, the same page without the mark keeps its icons and shows none.
- Harness `buscaYVaANovedades` needs the window's offer to move to a new value, exactly one more `--consultar` in the fake
  `ofertas` log, and the path to end on /novedades; with the `.buscar` action disabled it reads false.
- Mutants (each reverted): dropping the newer-than-installed guard, the `?v=` target or the verified-install check fails the
  `version-cabeza` tests; dropping the window's target refusal makes harness `ofertaCambio` and `pideLaMostrada` false.
- Screenshots at 380, 414, 760, 761, 949, 950 and 1150 px show no overlap; a page without the window mark shows no control.

## note

- Native confirmation buttons stay AppKit's own size: `NSAlert` does not expose a 26 px visual or 44 px hit area.
- Nothing was installed or released; no real household data was opened.
