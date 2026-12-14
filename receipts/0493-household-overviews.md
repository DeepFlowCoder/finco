---
receipt: 0493
clauses: [SPEC-app-local§identidad, SPEC-app-local§gasto-habitos, SPEC-tablero§14]
code_sha: 0643f93
verifier: code
novedad: The dashboard separates the daily figure from its limit. Spending compares categories with their averages, and the register shows the next step for each account.
---

# 0493 — household overviews

## red

Fourteen screen checks rejected the previous renderers on the synthetic household. The daily
range was part of a single sentence, the spending summary lacked a named average mark, and the
account list did not provide a table row with three signed steps and one continuation.

## green

- `node --test scripts/lib/tablero-hogar.test.mjs scripts/lib/app-local-gasto.test.mjs => 74 pass, 0 fail @ 0643f93`: the synthetic daily range, pay-period limit, missing measurements, payment precision, period filters, average and category comparisons.
- `node --test scripts/lib/app-local-registro.test.mjs scripts/lib/inicio-por-cuenta.test.mjs => 26 pass, 0 fail @ 0643f93`: the next step and its destination, account filters, optional steps, missing sources and waiting for a statement.

## note

FC-Entry 087 changes the presentation, not the calculations or editing permissions. The local
trend selector remains the only script on the spending screen. The screen rules are in
[the design language](../docs/design-language.md#reading-the-three-overview-screens).
