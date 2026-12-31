---
receipt: 0559
clauses: [libro-compartido, puente-finanzas]
code_sha: 2f4af4df bb903a68 463a4a82
verifier: code
novedad: Your household can send an expense you paid for your parents to their shared book on the same Mac and then count only your share; a sibling's transfer can be confirmed as their payment, outside your income.
novedad_es: Tu hogar puede mandar al libro compartido de tus padres, en la misma Mac, un gasto que pagaste por ellos y contar solo tu parte; la transferencia de un hermano se confirma como su pago, fuera de tus ingresos.
---

# 0559 — puente a tus finanzas

## red

Each break was made once on the working copy, the named tests were run and failed, and the file was restored from the index; after the last restore only this change remained:

- the concept sent with the row's bank text instead of the confirmed words: the «Para mis padres» test fails (the expense's fields in the parents' book no longer match);
- the other installation's command given this process's whole environment: the «Para mis padres» test fails (a child gets more than `PATH`, `HOME`, `LANG` and `TZ`);
- the command's pipe check removed: the pipe test fails (the command writes its answer to a file);
- the composition counting the bank amount of a linked row: the «Para mis padres» test fails (spending counts $1,800 instead of $600);
- the advisor's reading counting the bank amount: the «Para mis padres» test fails (what the CFO reads is the whole charge);
- the bridge's cards drawn for the partner, and the partner's tap let through: the administrator-only test fails in each;
- the judge's check of a repeated one-use number removed: the judge's repeated-number test and the «Para mis padres» test fail (a lost answer's retry notes a second expense);
- the gate that keeps the bridge's acts to the bridge removed: the judge's gate test fails;
- the sender matched to the first of two people who fit: the sender-matching test fails;
- a payment the sibling noted for another amount offered as confirmable: the other-amount test fails;
- a parents' household that cannot be read shown as zero: the way-back test fails;
- a doubted expense still counting the share: the «Tu parte cambió» test fails;
- migration 0057's guard on what was sent made to do nothing: the record test fails;
- the command's check of the entry's closed fields removed: the refusals test fails (an expense carrying the row's bank text as a field more is no longer refused as `campos-invalidos`);
- the command's check that the account is its administrator's removed: the refusals test fails (another account is no longer refused as `cuenta-ajena`).

The bridge's gate is also removed from a copy of the judge by the falsifier inside `libro-puente.test.mjs`, which asks that the app's channel then reach the bridge's act.

## green

- `node --test scripts/lib/libro-puente.test.mjs scripts/lib/puente-modelo.test.mjs scripts/lib/puente-disco.test.mjs scripts/lib/puente.test.mjs scripts/lib/app-local.test.mjs scripts/lib/libro-juez.test.mjs scripts/lib/libro-fondo.test.mjs scripts/lib/migraciones.test.mjs scripts/decisiones-anexo.test.mjs => 165 pass, 0 fail @ 463a4a82` (the shared book's two bridge acts and their gate, the sender matching, the own record's guards, the app's module and dispatch rules, the shared book's suites and the migration and decision-log guards, and two invented installations, each with its own copy of the code, through the own app's handler and the parents' real command): a $1,800 charge «Para mis padres» is noted there among the book's three people with the confirmed concept, paid by the administrator's person and «visto en el banco de quien pagó», once even when the first answer is lost and the tap is repeated, and here the ledger's composition, which spending and the plan read, and what the CFO reads count $600; «Lo hizo mi hermano» goes to that sibling alone and counts nothing here; a sibling's transfer confirmed as their payment becomes «Pago de un familiar» and leaves income, a payment noted for another amount offers no «Sí», and «No es su pago» sends nothing; the way back shows «Por pagar» and «Por cobrar» per sibling, and a closed parents' household is a gap and a refusal in words, never zero; an expense put in doubt there counts the whole charge again only after «Actualizar»; the partner's page never runs the other installation and their taps are refused; the command answers only to a pipe, gets only `PATH`, `HOME`, `LANG` and `TZ`, and refuses a field more, another account and another version without writing a byte.

## note

- FC-Entry 152 records the decision. No real household was opened: every test builds invented households in temp folders, and a unique mark in a row's bank text is searched for in the parents' ledger, history and files and in what their command received.
- «Por cobrar» is shown on the payments page that `scripts/pagos.mjs --html` writes; the phone's board door and the Mac's board do not read the parents' book yet.
