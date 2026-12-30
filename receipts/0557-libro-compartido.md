---
receipt: 0557
clauses: [libro-compartido]
code_sha: 4137fea8
verifier: code
novedad: A household can be of the kind «Libro compartido»: its own ledger holds the book's people, expenses, payments, templates and history, and balances are derived on every read by one judge.
novedad_es: Un hogar puede ser de tipo «Libro compartido»: su propio libro guarda las personas, gastos, pagos, plantillas e historial, y los saldos se calculan en cada lectura con un solo juez.
---

# 0557 — libro compartido

## red

Each guard was broken once on invented households and its tests failed: with the token comparison in `aplicar` replaced by false, the repeated-save test and the terminal door's save test fail; with the payer's remainder removed from the split, the three tests of 100.00 among three, one cent among two and a payer outside the split fail; the judge's own falsifier removes eleven named controls from a copy of the judge and asks that the guarded act then pass.

## green

- `node --test scripts/lib/libro-cuentas.test.mjs scripts/lib/libro-disco.test.mjs scripts/lib/libro-juez.test.mjs scripts/libro.test.mjs => 0 fail @ 4137fea8`: the 4,200 example gives +1,000, -200 and -800; cents are whole; each refusal names its closed reason; a repeated or stale save changes nothing; the history keeps what a correction replaced.
- The fast batch passed in the pre-commit hook on this code.

## note

- FC-Entry 119 and 120 record the decision. No real household was opened.
