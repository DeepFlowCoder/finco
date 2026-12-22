---
receipt: 0533
clauses: [SPEC-finanzas§pago-hecho]
code_sha: fd3b1d6
verifier: code
novedad: arreglo: «Ya lo pagué» no longer repeats the sentence of a payment its statement contradicts, in the preview or on the phone.
novedad_es: arreglo: «Ya lo pagué» ya no repite la frase de un pago que su estado de cuenta desmiente, ni en la vista previa ni en el teléfono.
---

# 0533 — A contradicted payment says its sentence once

## red

On an invented ledger (`pago-hecho-sintetico.mjs`) whose October statement carries a payment of another amount, the
«Quedaría» line of the payment preview showed «el estado de cuenta cubre esa fecha y trae un pago en la ventana, pero
de OTRO monto…» twice, and the phone's «Pagos que marcaste» drew both that sentence and «…no trae ningún pago en la
ventana…» twice under their payments. A mark that moves no figure carries its state's own sentence as its effect's.
Both new tests against main's views fail with `2 !== 1`.

## green

- `node --test scripts/lib/app-local-pagos.test.mjs scripts/lib/pago-hecho.test.mjs => 56 passed, none failed @ fd3b1d6`.
  The preview of a payment of another amount and of one the statement does not show says its sentence once; on the
  phone each such payment says it once; a loan payment the figure already includes keeps «esta cifra es posterior al
  pago: ya lo trae…» in both places. A rule that drops every effect line fails both tests and receipt 0532's.

## note

The rule that draws the effect line only when it adds a sentence is `efectoQueAgrega` in `pagos-palabras.mjs`; the list
of marks that receipt 0532 fixed now reads it too. The phone view's import guard (`pagos-pantalla.test.mjs`, test (1))
lists `pagos-palabras` as a fourth wording module and fails if it imports more than `nombres-del-hogar`, so no domain
module reaches the view through it. No figure, judge or ledger write changed. Pictures of the preview at
1100 px and of the phone's list at 390 px, before and after, went with the pull request.
