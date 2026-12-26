---
receipt: 0552
clauses: [SPEC-F2§D1]
code_sha: 67d0e53
verifier: code
novedad: arreglo: a BBVA card in a month without purchases in instalments now shows how much to pay to avoid interest, when its statement's own figures prove nothing is deferred.
novedad_es: arreglo: una tarjeta BBVA en un mes sin compras a meses ahora muestra cuánto pagar para no generar intereses, cuando las cifras de su propio estado prueban que no hay diferido.
---

# 0552 — bbva deferred zero proved

## red

With the reader as it was before this change, the test whose flow block closes with «Saldo cargos» equal to «Saldo deudor total» fails (the deferred balance stays null), and the journey's new step fails: the BBVA row reads «no se midió cuánto del saldo está diferido a meses» with a dash and only the minimum. With a reader that returns zero for every missing line, four tests fail: the two balances apart, the block not closing, the block unread, and the block's total not the totals' total. Without the check that the block's total is the one the totals read, the two-readings test fails.

## green

- `node --test scripts/lib/pdf-estado-bbva.test.mjs scripts/lib/aserciones-alcance.test.mjs => 55 pass, 0 fail @ 67d0e53`: zero only when the synthetic statement prints no deferred line and its flow block closes with equal balances; null when the balances differ, the block does not close, the block is unread, or the block's total is not the totals' total; a printed line is read as before; an absent and a zero deferred balance still read alike in the footer-to-summary term.
- `node --test scripts/lib/recorrido-hogar.test.mjs => 12 pass, 0 fail @ 67d0e53`: on the invented household, a BBVA card added after its January statement shows «$1,100» to avoid interest «del estado de cuenta de ene 2026» beside «mín. $300» in «Por decidir».
- The fast batch (4257 pass, 0 fail) and the slow batch (1908 pass, 0 fail, 11 skipped) pass on this code before its rebase onto an unrelated lock fix. The app served on an invented household with a fixed clock shows the amount on the board, in «Próximos 7 días» and in «Ya lo pagué», and «Tu registro» drops its «Diferido a meses» gap line.

## note

- FC-Entry 112 records the decision. The payments judge does not change: a missing deferred balance is still unknown.
- It applies to BBVA statements loaded after this change. A statement already in a ledger keeps NULL until it is loaded again or the next month's arrives; doing that on a real ledger is the household's own step on its Mac, and no real statement was opened here.
