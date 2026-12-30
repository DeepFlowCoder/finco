---
receipt: 0557
clauses: [libro-compartido]
code_sha: 5608deb5
verifier: code
novedad: A household can be of the kind «Libro compartido»: its own ledger holds the book's people, expenses, payments, templates and history, and balances are derived on every read by one judge.
novedad_es: Un hogar puede ser de tipo «Libro compartido»: su propio libro guarda las personas, gastos, pagos, plantillas e historial, y los saldos se calculan en cada lectura con un solo juez.
---

# 0557 — libro compartido

## red

Each break was made once on a copy of the code and the named tests failed; the code was restored after each:

- the token without the book's id: the «another book» test of the judge and of the disk module fail;
- clarifying a doubted payment always back to `dicho`: the test that a confirmed payment stays uncorrectable fails;
- no settlement check when a payment is corrected: the retired-person correction test fails;
- publishing the receipt the request names instead of the one the write names: the persona/payment-act and kept-receipt tests fail;
- authorship by account instead of by the book person: the identity test, the judge table rows for author acts and the falsifier fail;
- a save that migrates before judging: the refused-save test fails (it finds the ledger changed).

Earlier in this change: the token comparison replaced by false failed the repeated-save test, and removing the payer's remainder failed three cents tests. The judge's falsifier removes eleven named controls from a copy of the judge and asks that the guarded act then pass; it covers those controls only, not every one.

## green

- `node --test scripts/lib/libro-cuentas.test.mjs scripts/lib/libro-disco.test.mjs scripts/lib/libro-juez.test.mjs scripts/libro.test.mjs => 0 fail @ 5608deb5`: the 4,200 example gives +1,000, -200 and -800; cents are whole; each refusal names its closed reason; a repeated or stale save changes nothing; the history keeps what a correction replaced.
- The fast batch passed in the pre-commit hook on the earlier version of this code; the final version is gated again before the push.

## note

- FC-Entry 119, 120 and 121 record the decision. No real household was opened.
