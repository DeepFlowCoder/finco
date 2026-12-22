---
receipt: 0525
clauses: [SPEC-app-local§por-decidir]
code_sha: 9150879
verifier: code
novedad: arreglo: each payment in the board's «Por decidir» says who gives its amount, the statement and its month, or why the amount is missing and that the payment agenda says so.
novedad_es: arreglo: cada pago de «Por decidir» en el tablero dice de dónde sale su monto, el estado de cuenta y su mes, o por qué falta y que lo dice la agenda de pagos.
---

# 0525 — Each «Por decidir» payment row names who says its amount

## red

On an empty invented household with a fixed clock, one card and its invented January statement entered through the
app, the first «Por decidir» row read only «fecha límite · para no pagar intereses». The row's plain words replaced the
line of context the matter brought, so no source was named. With a Santander credit card the row showed its amount to
avoid interest with no source. With a BBVA card it showed the gap and the minimum, with no reason and no source. With
the two source files of the parent commit restored, the two unit tests that read the row's context and step 3 of the
journey fail on exactly that.

The BBVA gap is the payments judge's verdict, not a defect of the row. The invented BBVA statement prints no deferred
balance, its profile closes on the total debt, and without the deferred balance the amount to avoid interest does not
exist. The judge is unchanged.

## green

- `node --test scripts/lib/por-decidir.test.mjs => 34 passed, none failed @ 9150879`. A row whose amount comes from a
  statement names the statement and its month. A row without the amount draws the gap, says the judge's reason and
  names the payment agenda. A cut-off row and a date outside «Próximos 7 días» name the agenda too.
- `node --test scripts/lib/recorrido-hogar.test.mjs => 10 passed, none failed @ 9150879`. In the new-household journey,
  a Santander credit card whose invented statement prints a total and a deferred balance gets a first row with its
  amount to avoid interest, its minimum and «del estado de cuenta de ene 2026».

## note

The reason for an unmeasured deferred balance lost its developer aside about NULL values. The same words show in
«Próximos 7 días» and wherever the app explains that missing amount. Every scenario uses invented cards and statements.
