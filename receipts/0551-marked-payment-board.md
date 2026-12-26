---
receipt: 0551
clauses: [SPEC-finanzas§pago-hecho]
code_sha: b3917a4
verifier: code
novedad: arreglo: a payment you marked as paid stops being offered on the board and in «Ya lo pagué» and shows as done with «Deshacer»; half a payment keeps the other half due.
novedad_es: arreglo: un pago que marcaste como pagado deja de ofrecerse en el tablero y en «Ya lo pagué» y aparece como hecho con «Deshacer»; la mitad de un pago deja la otra mitad pendiente.
---

# 0551 — marked payment board

## red

On the invented household, with the mark reading forced to return nothing, the journey fails at its first assertion after the mark (the board keeps «Paga Alfa sint») and the period and partial tests fail. With the card's remainder taken from the marks instead of the statement's figure, the half, the three-thousand and the statement-already-counts-it tests fail; with it taken from the model's `tras_pagos` cell (every due date of the card), the two-due-dates test fails; with a credit in favour required to be exactly zero, the credit test fails; with the minimum taken off even without a statement, the no-statement test fails; with the minimum's gap given another reason than the model's, the declared-minimum test fails; with the mark's debt effect asked instead of the statement's period, the two tests that put the registered balance and the statement on opposite sides of the mark fail; with a due date ignored when marks are matched, the loan-renewal and two-due-dates tests fail; with contradicted marks counted both where they are matched and where they are taken off, the contradicting-statement test fails; with a known zero treated as a gap, the statement-leaves-zero test fails; with the sheet gate not read on the board, the unverified-card test fails; with the «Deshacer» form moved out of the shape the role filter judges, the role test fails.

## green

- `node --test scripts/lib/pago-marcado-recorrido.test.mjs scripts/lib/pago-marcado-tablero.test.mjs => 16 pass, 0 fail @ 6711411` (its code is b3917a4's: the later commits change only documents): the journey over HTTP on the real app (the person presses the «Pagué el total» button the page offers; the board and «Ya lo pagué» stop offering the payment, «Tu semana» says «Hecho», undo offers both again, the retired mark stays in the history), exactly half and three of eight thousand (what is left, not what was marked), a statement that already counts the payment but still asks for money, a statement that confirms it and leaves zero, a statement that contradicts a mark that held, two due dates of one card with a small mark on the second, a payment the registered balance holds but the statement does not, the same the other way round, a statement that leaves a credit in favour, a card with no statement and a card with a statement but no declared minimum (the minimum left stays unknown, with the model's reason), a card whose sheet is not verified (a mark reveals and closes nothing), a loan's next due date inside the agenda window, and «Deshacer» per role on the phone's face and the Mac's pair face.
- The weekly recommendation is untouched; the household is invented and no real data was opened.

## note

- FC-Entry 111 records the decision.
