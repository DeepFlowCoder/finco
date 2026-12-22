---
receipt: 0526
clauses: [SPEC-F2§B10]
code_sha: 097aee9
verifier: code
novedad: arreglo: A statement whose total is off by a few cents now says, when it loads, that the difference is a known kind and is marked for review, instead of saying it matches.
novedad_es: arreglo: Un estado cuyo total no cuadra por unos centavos ahora dice, al cargarlo, que la diferencia es de un tipo conocido y queda marcada para revisarla, en vez de decir que cuadra.
---

# 0526 — A statement off by a few cents is told as an explained difference

## red

An invented Amex statement (`estadoAmex` in `tests/herramientas/recorrido-estados.mjs`) whose printed charges are two
cents above its rows entered the ledger typed `descuadre-explicable` with a residual of two cents, but the ingest printed
«CUADRA»: `acuseDeIngesta` read `cuadra` and the load list said its movements matched the statement's total. The Estados
result list said only how many movements entered. With the parent's `scripts/ingesta-pdf.mjs` restored, the new 2-cent
test fails on exactly that (`cuadra`, expected `explicable`); the 0- and 60-cent tests pass.

The invented statement had hidden the case: its section title sat right above the summary header, the reader joined
it into «saldo anterior», the previous balance was lost and the explainable verdict could type no difference.

## green

- `node --test scripts/lib/diferencia-explicada.test.mjs => 4 pass, 0 fail @ 097aee9`. 0 cents enters untyped as a
  match; 2 and 60 cents enter typed with residuals of 2 and 60, and the acknowledgement reads `explicable`.
- `node --test scripts/lib/recorrido-hogar.test.mjs => 11 pass, 0 fail @ 097aee9`. A second Amex month two cents off
  enters through the card's «Traer el estado»; the result says the difference is explained, the ledger stores it typed
  and «Cuadre y continuidad» shows «Diferencia explicada» for February while January stays «Cuadra».
- `node --test scripts/lib/app-local-estados.test.mjs => 14 pass, 0 fail @ 097aee9`. The page contract accepts
  `explicable` on an entered statement and refuses an unknown verification.

## note

The judge is unchanged: the ledger already stored the typed verdict; only the line the app reads now follows it. The
dry run still prints «OK — CUADRA» inside `tolerancia_centavos`, which the CFO's gate reads as `cuadra`; changing what
that gate lets through is a judge change left for its own decision. All statements are invented.
