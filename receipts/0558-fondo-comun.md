---
receipt: 0558
clauses: [libro-compartido, fondo-comun]
code_sha: 5c66ed36
verifier: code
novedad: A shared book can have a common fund that receives contributions and pays expenses; what it holds is worked out like every balance and shown with the balances.
novedad_es: Un libro compartido puede tener un fondo común que recibe aportaciones y paga gastos; lo que tiene se calcula como cualquier saldo y se muestra con los saldos.
---

# 0558 — fondo común

## red

Each break was made once on the working copy, the named tests were run and failed, and the file was restored from the index; after the last restore only this change remained:

- `aplicar` never migrating a started book: the test of a book started before 0056 fails (its first approved save cannot write the fund);
- `aplicar` migrating before it judges: the same test fails (a refused save changed the ledger's shape);
- the people of an unmigrated book read without `es_fondo`: the same test fails (the save answers `simulacion-caducada` to the token shown before it);
- the trigger against a second fund removed: the database-guards test fails (a plain insert hits the unique index with another message, and INSERT OR REPLACE swaps the fund out);
- the CHECK on a linked or weighted fund removed: the database-guards test fails;
- the trigger that keeps `es_fondo` fixed removed: the database-guards test fails;
- the fund let into an expense's split, and into a template's split on update: the database-guards test fails in each;
- the database cap counting the fund again: the cap test fails (the twelfth person is refused);
- settle-up taking money out of a fund that holds it: the arithmetic fund example and the terminal balances test fail;
- the terminal listing the fund as a person, and naming a step into the fund as «paga a»: the terminal balances test fails in each.

The judge's controls (the fund never takes a share, one fund per book, no person act touches the fund, only the administrator opens it from the Mac) are removed one by one from a copy of the judge by the falsifier inside `libro-juez.test.mjs`, which asks that the act each guards then pass.

## green

- `node --test scripts/lib/libro-cuentas.test.mjs scripts/lib/libro-juez.test.mjs scripts/lib/libro-fondo.test.mjs scripts/lib/libro-disco.test.mjs scripts/libro.test.mjs scripts/libro-pantalla.test.mjs scripts/libro-ejecutable.test.mjs scripts/libro-exportar-importar.test.mjs scripts/lib/migraciones.test.mjs scripts/decisiones-anexo.test.mjs => 237 pass, 0 fail @ 5c66ed36` (the shared book's suites, the export and import of a populated book on the new shape, and the migration and decision-log guards): three siblings put 3,000, 2,000 and 1,000 into the fund and 4,500 is paid from it among them, which leaves +1,500, +500 and -500 with 1,500 in the fund, and only the 500 between two siblings is a step to settle up; a fund that spent more than it received is put back by those who owe, the largest debt first; each fund act saves with the token of its simulation and one history row; a book started before 0056 takes it at its first approved save and keeps its balances; the database refuses each write the judge never makes.

## note

- FC-Entry 150 records the decision. No real household was opened: every test builds an invented household in a temp folder.
- The phone's «Saldos» and «Resumen del mes» sheets do not exist for a shared book yet; the fund's line is shown today by the terminal's `saldos`, and those sheets take it from the same arithmetic when they are built.
