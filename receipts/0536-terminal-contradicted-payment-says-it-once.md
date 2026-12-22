---
receipt: 0536
clauses: [SPEC-finanzas§pago-hecho]
code_sha: 4dee449
verifier: code
novedad: arreglo: the terminal's list of marked payments no longer repeats the sentence of a payment its statement contradicts.
novedad_es: arreglo: la lista de pagos marcados de la terminal ya no repite la frase de un pago que su estado de cuenta desmiente.
---

# 0536 — The terminal's list says a contradicted payment's sentence once

## red

On an invented ledger (`pago-hecho-sintetico.mjs`) whose October statement carries a payment of another amount,
`pagos --pagos-hechos` printed «el estado de cuenta cubre esa fecha y trae un pago en la ventana, pero de OTRO monto…»
twice under that payment, and «…no trae ningún pago en la ventana…» twice under the one the statement does not show:
once as the state's sentence and once as the effect's, which is the same sentence. The new test against main's
`scripts/pagos.mjs` fails with `2 !== 1`.

## green

- `node --test scripts/lib/pago-hecho-cli.test.mjs => 10 passed, none failed @ 4dee449`. Each contradicted payment says
  its sentence once; a retired payment keeps «la retiraste: se conserva como historia…», its only sentence; a loan
  payment older than its checked balance keeps «esta cifra es posterior al pago: ya lo trae…». A rule that sends every
  effect line through `efectoQueAgrega` drops the retired payment's sentence and fails the test; one that drops the
  effect line whenever the state's sentence prints drops the loan's line and fails it too.

## note

The list prints the state's sentence only for an alert or a mark no document sees, so the effect line passes through
`efectoQueAgrega` (`pagos-palabras.mjs`, receipt 0533) only when that sentence was printed. The app's list, its
preview and the phone already read the same rule. No figure, judge or ledger write changed, and no amount reaches
standard output.
