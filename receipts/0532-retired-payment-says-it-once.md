---
receipt: 0532
clauses: [SPEC-finanzas§pago-hecho]
code_sha: 5c4345e
verifier: code
novedad: arreglo: «Ya lo pagué» no longer repeats the sentence of a retired payment in «Los pagos que marcaste».
novedad_es: arreglo: «Ya lo pagué» ya no repite la frase de un pago retirado en «Los pagos que marcaste».
---

# 0532 — A retired payment says its sentence once

## red

On the invented household of `tests/fixtures/tablero-hogar`, with two card payments marked and the first one retired
through the page, «Los pagos que marcaste» showed «la retiraste: se conserva como historia y no mueve ninguna cifra»
twice, one line under the other. The list draws a mark's state with its sentence and, under it, what the mark does to
the debt figure; for a mark that moves no figure the model's effect sentence is the state's own. The new test against
main's view fails with `2 !== 1`.

## green

- `node --test scripts/lib/app-local-pagos.test.mjs => 22 passed, none failed @ 5c4345e`. A card payment and a fixed
  cost marked and retired through the page each say the sentence once; a loan payment the figure already includes
  keeps the line «esta cifra es posterior al pago: ya lo trae…». A view that drops every effect line fails the test.

## note

The list compares the two sentences, so a payment its statement contradicts (another amount, or none found) also says
its sentence once there. The payment preview's «Quedaría» line and the phone's list of marked payments still draw both
sentences for such a payment; this change does not touch them. No figure, judge or rule changed. Pictures of the list
before and after, at 1100 and 390 px, went with the pull request.
