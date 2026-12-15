---
receipt: 0500
clauses: [SPEC-app-local§version-en-la-cabeza]
code_sha: ba9ab5d
verifier: code
novedad: The Mac window now shows the installed version at the top left beside finco, with a compact «Actualizar a vX» (or «Buscar versión nueva») control, and the app menu has «Buscar versión nueva…» under «Acerca de finco».
---

# 0500 — Update control in the header

## red

The version sat after the four sections and the only ways to look for or install a new version were the «Ir» menu and
Novedades. A cached offer was never visible from the header.

## green

- `node --test scripts/lib/version-cabeza.test.mjs => 16 pass, 0 fail` @ ba9ab5d. The chip follows the brand; an offer
  newer than the verified install reads «Actualizar a v1.6» and asks for that version; a missing, equal, older, errored
  or «al día» offer, or unverified code, reads the manual search and never «al día»; an offer of another commit is not
  shown; `--hogar` carries neither chip nor control.
- Window harness, scenario `versiones`, compiled with `swiftc` from `scripts/ventana-mac` and `tests/herramientas/ventana-mac`
  (invented servers and installers only): a link naming a version the window no longer offers shows a notice and asks
  nothing; the link for the offered version opens the existing confirmation; the app menu lists «Buscar versión nueva…» second,
  and «Ir» keeps ⇧⌘U.

## note

- Native confirmation buttons stay AppKit's own size: `NSAlert` does not expose a 26 px visual or 44 px hit area.
- Nothing was installed or released; no real household data was opened.
