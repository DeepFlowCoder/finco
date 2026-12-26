---
receipt: 0551
clauses: [SPEC-finanzas§pago-hecho]
code_sha: 2fed32f
verifier: code
novedad: change: a payment you marked as paid stops being offered on the board and in «Ya lo pagué» and shows as done with «Deshacer»; half a payment keeps the other half due.
novedad_es: cambio: un pago que marcaste como pagado deja de ofrecerse en el tablero y en «Ya lo pagué» y aparece como hecho con «Deshacer»; la mitad de un pago deja la otra mitad pendiente.
---

# 0551 — marked payment board

## red

On the invented household, with `pagadoDelPeriodo` forced to return nothing, the journey fails at its first assertion after the mark (the board keeps «Paga Alfa sint») and the two period and partial tests fail. With the model's effect filter removed, the refinancing-without-loan test fails; with the target read from the agenda cell instead of the amount «Ya lo pagué» offers, the half-payment test fails; with the «Deshacer» form moved out of the shape the role filter judges, the role test fails.

## green

- `node --test scripts/lib/pago-marcado-recorrido.test.mjs scripts/lib/pago-marcado-tablero.test.mjs => 5 pass, 0 fail @ 2fed32f`: the journey over HTTP on the real app (mark in full, board and «Ya lo pagué» stop offering it, «Tu semana» says «Hecho», undo offers both again, the retired mark stays in the history), exactly half, a mark the model cannot let move the figure, the next due date, and «Deshacer» per role on the phone and in the Mac's pair face.
- The weekly recommendation is untouched; the household is invented and no real data was opened.

## note

- FC-Entry 111 records the decision.
