---
receipt: 0520
clauses: [SPEC-app-local§tus-datos, SPEC-finanzas§frontera]
code_sha: f265225
verifier: code
novedad: From Tu registro, in the finco window, you can save a year's package for your accountant with one person's health, school, insurance, tax, payroll and interest movements and a printable LEEME; finco never sends it.
novedad_es: Desde Tu registro, en la ventana de finco, puedes guardar el paquete del año para tu contador con los movimientos de salud, escuela, seguros, impuestos, nómina y rendimientos de una persona y un LEEME para imprimir; finco no lo envía.
---

# 0520 — The year-end package for the accountant

## red

Before this change the only way to hand an accountant a year of movements was «Exportar mis datos», which carries the
whole household (every person, every account, the ledger itself), or copying rows by hand. Nothing selected one person's
year, nothing said which months had no statement, and nothing listed the certificates to ask each bank for.

## green

- `node --test scripts/lib/paquete-contador.test.mjs => 11 passed, none failed @ f265225`. On the invented household of
  `tests/herramientas/hogar-contador.mjs` (Ana, Beto, a joint account and one without a declared holder): Ana's package
  holds exactly her statement movements of the year in the six sections and nothing of Beto, the joint or the holderless
  account; a cash withdrawal never enters, and an uncategorized one is counted, not shipped; a month without a statement is
  drawn as a gap and spelled out, and a month before the card existed is blank, never a zero; `movimientos.csv` has a BOM,
  one header, CRLF and no formula; the .zip is reread before it is published, so a changed .zip or a ledger written meanwhile
  leaves nothing in the folder; a description the cleaning cannot make safe stops the package before anything is written;
  nothing the privacy detector recognizes is in either file; an unknown person or year writes nothing.
- `node --test scripts/lib/paquete-contador-cli.test.mjs => 2 passed, none failed @ f265225`. The real `datos contador`
  saves Ana's package under Node's permission model with no network and no child processes; the privacy gate finds 0 hits
  in both files it holds; a malformed request and a destination inside finco's folders are refused before anything is written.
- `node --test scripts/lib/app-local-contador.test.mjs scripts/lib/personas-hogar.test.mjs => 18 passed, none failed @ f265225`.
  The link sits after «Exportar mis datos»; the page offers the last closed year and the session's person (the first one
  without a session), keeps a chosen year and person, reads by GET and posts nothing; an unknown year or person, a person who holds no account and a household without a ledger offer no save
  link and say why; a name is sent to the window percent-encoded; the route is `solo-mac` and the phone door keeps refusing it.
- Ten consecutive rounds of those four files at that commit, no retries: 31 passed, 0 failed each time
  (`repeticiones.txt` in the task evidence).
- Mutations, each restored afterwards (`mutaciones.txt` in the task evidence): every one of these breaks turns the test
  named for it red.

| Break | Test that fails |
| --- | --- |
| joint accounts counted as the person's | `Ana's package holds her 2025 statement movements…` |
| cash not counted / uncategorized not counted | `what stayed out is counted on the sheet…` |
| a missing month drawn as loaded | `a month without a statement is drawn as a gap…` |
| descriptions not cleaned | `Ana's package holds…`, and the gap test |
| privacy check skipped | `a description the cleaning cannot make safe stops the package…` |
| reread from memory instead of the written file | `the .zip is reread before it is published…` |
| destination inside finco's folders allowed | `the package is saved only outside finco's folders…` |
| CSV without BOM | `movimientos.csv opens in a spreadsheet as written…` |
| the program opens a connection | `the program saves Ana's package with the network and child processes denied…` |
| no link in Tus datos | `«Tu registro» shows «Paquete para tu contador»…` |
| default year is the oldest | `with nothing chosen, the page offers the last closed year…` |
| person not encoded in the window link | `a person who holds no account gets no save link, and a name is sent to the window encoded` |
| unknown year not reported / save link without an account / missing ledger | the page tests named for each |
| the page posts | `with nothing chosen, the page offers…` |
| the page reachable by the phone | `H8: todas las rutas reservadas conservan su clase…` |

## note

Invented data only; no real household was read. Joint accounts stay out of a person's package and are counted on their own
line: a deposit into one may be the other person's (FC-Entry 099). The window's side (`Datos.swift`, `Versiones.swift` and
the `datos` scenario of `tests/herramientas/ventana-mac/main.swift`) was written on a Linux computer: its Foundation-only
files were type-checked with the swift.org Linux toolchain (Swift 6.1.2, `-swift-version 5`) against a stand-in for the
AppKit window, and the link parser was run on the page's links; the save panel, the sync question and the harness scenario
were not run on a Mac. The release job compiles the window on macOS before it publishes.
