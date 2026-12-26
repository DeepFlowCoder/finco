---
receipt: 0555
clauses: [SPEC-F2§B10]
code_sha: 704e387
verifier: code
novedad: new: when neither the reading nor the bank's CSV makes a statement match its totals, «Corregir» lets the person load it anyway with a written reason; it enters marked «sin cuadrar, por tu decisión», never as an exact match.
novedad_es: nuevo: cuando ni la lectura ni el CSV del banco hacen cuadrar un estado con sus totales, «Corregir» deja cargarlo con una razón escrita; entra marcado «sin cuadrar, por tu decisión», nunca como cuadre exacto.
---

# 0555 — load unmatched statement by decision

## red

Each guard of the new tests was broken once and the tests failed: with the balance assertion written for a marked month, the test that expects none fails; with the «nothing to mark» check removed, the test where the bank's CSV reconciles the month and the flag is still given fails (the month would take the mark). Without the flag, the same statement is still refused by name and nothing is written.

## green

- `node --test scripts/lib/sin-cuadrar-cli.test.mjs => 9 pass, 0 fail @ 704e387`, ten runs in a row, no retries: the synthetic Santander credit statement and an invented Amex statement 2 cents off (inside the tolerance, untyped) load as read with one `estado_sin_cuadrar` row, no balance assertion, no observed card balance and a trail without amounts; a reason under ten characters or another difference than the one shown is refused and writes nothing; a CSV that does not reconcile is reported and the load still goes through with `csv_intentado = 1`; a CSV that does reconcile wins; withdrawing removes the rows and the mark and keeps the withdrawal trail; the CFO's load arguments never carry the flag.
- `node --test --test-name-pattern="§SC-1" scripts/lib/app-local-corregir.test.mjs => pass @ 704e387`, ten runs: the screen shows the difference, signs the plan (a foreign token is 409), writes only on the final click and lists the marked month on its entry page.
- The fast batch passed in the pre-commit hook and the slow batch (1935 tests, 0 fail, 11 skipped) on this code.

## note

- FC-Entry 113 records the decision and the table's shape.
- The coverage map still counts a marked month as loaded; it has no assertion, so the balance checks read it as not evaluable. No real statement was opened.
