---
receipt: 0557
clauses: [libro-compartido]
code_sha: e2678529
verifier: code
novedad: A household can be of the kind «Libro compartido»: its own ledger holds the book's people, expenses, payments, templates and history, and balances are derived on every read by one judge.
novedad_es: Un hogar puede ser de tipo «Libro compartido»: su propio libro guarda las personas, gastos, pagos, plantillas e historial, y los saldos se calculan en cada lectura con un solo juez.
---

# 0557 — libro compartido

## red

Each break was made once on a copy of the code and the named test failed; the code was restored after each. This list is the evidence accumulated across the versions of this change, not the result of one round:

- the token without the rows the person saw: the restore test fails (a confirmation seen before a restore applies to the history that followed);
- a signature of an account without its own prefix: the test that a writer with no person signs with their account fails;
- the settlement check of a corrected payment left permissive: the test that a retired person is not charged again by a correction fails;
- the share worked in Number instead of BigInt: the near-equal weights test fails (person 1 gets ...496 instead of ...495);
- reading a receipt without refusing links: the plain-file test fails;
- no protection against INSERT OR REPLACE on the person table: the swap test fails;
- reading the book without checking the household's list: the access test fails;
- saving without the lock of the list of people: the concurrent-revocation test fails;
- a flag with no value accepted: the terminal flag test fails;
- the kind file read through a link: the kind-link test fails;
- the kind file's destination not judged before creating folders: the start-confinement test fails;
- a leftover half-built ledger not cleared: the cut-off start test fails;
- the device always «mac»: the write-record test fails;
- the UPDATE guards removed from the migration: the UPDATE OR REPLACE test fails;
- a screen that throws left unhandled: the terminal screen-write test fails;
- a flag taking the next flag as its value: the terminal flag-follows-flag test fails;
- a settle-up step of any size: the settle-up step test fails;
- an account text equal to the author's signature read as that person's: the collision test fails.
- a start that refuses any existing ledger: the interrupted-start test fails;
- the screen result ignored after a save: the terminal confirmation test fails;
- amounts printed in cents without a unit: the terminal balances test fails.
- a start that always builds a new book: the restart-keeps-the-book tests fail (three);
- orphan locks of the book's own acts not retired: the killed-start retry test fails;
- the probe without the refuse option: the volume-not-fit test fails (the process ends);
- the start's guard returned to its earlier form (refuse a declared finances kind only when a started book exists): the declared-kind test fails at its no-ledger case (the start was not refused); with the guard now in the code, both cases pass;
- a value also written to stdout: the active-screen test fails;
- every balance shown with its sign flipped while the suggested payment stays right: the active-screen test fails on the exact balance lines;
- an entry of the imported history changed in the copy while the expense and its receipt stay: the export and import test fails;
- the receipts left out of the export: the populated-book export and import test fails;
- the household's common check left out of the read and the save: the link tests (a ledger that is a link to another household's, a list folder that is a link, a context with no root) fail;
- the close of cut-off receipts removed from the household's open, read and save: the tests of a cut save, of a staged receipt, of a failure after the commit and the terminal exit-4 test fail (four);
- a staged receipt deleted when the ledger cannot be read: the unreadable-ledger test fails;
- the first access after a really killed save made by the export: the export recovery removed, three tests fail (cut export, first access, finances and link); the dead writer's lock not cleared, the first-access test fails; the import's check of the copy's receipts removed, the folder-import test fails; the exact-path check removed, the other-path test fails; the finances guard removed, two tests fail; the read's check after its snapshot removed, the overlapping-read test fails;
- the links of the destinations not judged, a dangling one included: the link tests of the book, of each destination and of the kind fail (four);
- recovery without the strict kind: the line that leaves a household of finances or a missing kind alone removed, four tests fail (finances never recovered, kind and identity, export of finances, finances with an old identity);
- the generation check of the export removed: the generation-change test fails; the whole-set check of receipts removed (`completo`): the incomplete-book test fails;
- the clearing of the dead writer's other locks removed: the first-export test (the list of people's lock is taken afterwards) fails; the clearing before the move to a unit household removed: the import over the original layout fails;
- the staged receipt not counted in the folder source: the folder-import tests fail (two), the summary with it and without it differ;
- the failure thrown before the note of what was closed is written: the later-file disk failure test fails.
- the importer's kind rule (a finance source still judged as a book) and the check at inspection removed, the refusal of a copy known to be incomplete moved after the migration: the finances-source test and the two folder-import tests fail; the receipt limit widened: the over-limit test fails;
- the clearing of dead locks widened to every orphan lock of the book again: the other-installation test fails; the export's references checked against nothing, and the thrown error without the count of what was closed: the other-bytes test (and the final-file test) and the partial-recovery test fail;
- the closer's reading of an unreadable kind swallowed again: the unreadable-kind test fails; the recovery's note and the refusal's note both failing (the file seam on the write log): the sinRegistro answer removed, the double-failure test fails; the recovery note sent to the book's own folder instead of the retained log: the first-export test, which reads the retained log by its known layout, fails.
- the declaration judged by the sealed bytes: the 4096-byte limit removed, and the exact-name rule removed (each fails the declaration test); the table of expenses missing taken as no receipts (export and import, the missing-table test fails in both); the receipt-limit predicate removed in the export and in the inspection (the over-limit test fails in each); the failure after the recovery thrown as it came (the later-failure test fails); the receipts' mode left as the source had it (the private-files test fails); the physical check of the household's resources before clearing locks removed (the link-into-the-neighbour test fails); the export's check that the declaration that travels is the one judged removed (the changed-kind test fails). Observed red only together: the staged-file hash check and the comparison of every installed file each refuse a file that changes during the install (the comparison runs after the staged check), so removing one leaves the test green and removing both turns it red; the check of the prepared generation's kind has no red of its own; the staged-file-changes-during-install test is red only for the code it expects.

- the declaration read once from the sealed bytes, the exact-name rule in the shared reading, the kind read again before the closer, the lock clearing limited to the book's checked resources, the bounded reads and the cleanup that cannot replace the outcome (each of these tests failed against the code before it and passes now): the finances-expense-shape test, the case-name and folder-in-place test, the kind-turns-to-finances test (the staged file was removed and the record written), the restore-points-link test, the over-limit-read test, the failed-cleanup test (the lock stayed taken) and the import safety-copy wording test.
- the three journeys of the previous round, each by its own mutation: a finances source judged as a book fails the finances ZIP round trip (and the folder test of the finances source); the inspection's check of the receipts left out fails the destination-without-pointer test (it also fails the two folder tests of a staged receipt); the staged-receipt-changes-during-install test fails only when both the staged file's hash check and the comparison of every installed file are removed, since either one alone already refuses that case, so neither control has a red of its own.

The test that a writer with no person in the book may note was red against the previous judge, which answered `sin-persona-en-el-libro` for that act, and is green against the code now.

Earlier in this change: the token without the book's id, a doubt clarified always back to `dicho`, no settlement check on correction, a receipt taken from the request, authorship by account, a save that migrates, the token comparison replaced by false and the payer's remainder removed each failed their named tests. The judge's falsifier removes eleven named controls from a copy of the judge and asks that the guarded act then pass; it covers those controls only, not every one.

## green

- `node --test scripts/lib/libro-cuentas.test.mjs scripts/lib/libro-disco.test.mjs scripts/lib/libro-juez.test.mjs scripts/libro.test.mjs scripts/libro-ejecutable.test.mjs scripts/libro-exportar-importar.test.mjs scripts/libro-importar-fallos.test.mjs scripts/libro-pantalla.test.mjs => 206 pass, 0 fail @ e2678529`: the 4,200 example is four purchases among three that give +1,000, -200 and -800, then settle to zero on disk; cents are whole; a restore point brings the rows back and an earlier confirmation is refused; a settle-up step never passes one payment; each refusal names its closed reason.
- The export and screen tests (`scripts/libro-exportar-importar.test.mjs`, `scripts/libro-pantalla.test.mjs`): a populated book exported and imported into another household keeps its kind, the book's identity, people, expense, shares and history rows, balances, the expense's receipt reference and the receipt bytes; a restore point is checked by the same tables' content; with a pseudo-terminal as the screen and stdout and stderr redirected apart, names and an exact balance reach only the screen.
- The failure of the receipt's name and of the write record's note after a change are induced with a test-only hook and observed from the terminal (exit 4, one expense, one history row); a kill between the commit and the name is a child process killed by SIGKILL at the rename (its lock and staged file are the real ones), and a short write (the standard whole-buffer write replaced the hand loop) has no direct test.
- The `.parcial-*` test observes only the export's exclusion rule; no break of how the book names its own temporary files was observed.
- The JPEG sample of the tests is assembled segment by segment and was not decoded by a viewer; the PDF sample was read by poppler's `pdfinfo`.

## note

- FC-Entry 119 to 138 record the decision. No real household was opened.

Round 18: the five tests below failed against the code before it and pass now: a zip whose declaration is a directory entry or whose list names it in another case (refused before any pointer, generation or backup); a file that grows after its size was checked, read at its cap without being loaded whole (measured on the descriptor's reads); a receipt that grows before the export's last read, refused at the receipt's cap; an import that failed after its safety copy closed a receipt, which now says that the copy and the closing remain; and the export whose cleanup fails, which now reports the pending cleanup apart from the delivered copy. The neighbour's-locks tests now identify the neighbour's ledger, list of people and household resources by name and holder instead of counting orphans. The Finanzas test proves that the importer interprets no expense references of a finances household; the ledger counts and the integrity hash still walk its tables.

Round 19: five tests failed against the code before it and pass now: the zip with a directory entry, a child under the declaration's name or a list row that names it in another case; the bounded read that holds the reported size and refuses growth by a byte; two real claims of which one fails to release; an import that fails after the pointer changed (the message only); and a direct test of the bounded copy with a cap, which rounds 20 and 21 replaced with tests that import real folders. The tests observe the opened path of each read, and the neighbour's three locks are compared before and after a successful export too.

Round 20: six tests failed against the code before it and pass now, each with invented households: a pointer that cannot be read after a change was tried (neither household claimed, journal kept); an import whose lock release fails once (result says cleanup pending, the exit hook stays armed and finishes the release); a release whose leftover could not be deleted and is retried after another claim took the path (the successor's claim stays, the leftover goes); a source folder's receipt that grows between inspection and copy (refused at the confirmed bytes, read at most the confirmed size); a world-readable source receipt imported under a restrictive process mask; and an import whose safety copy left a temporary folder (the returned result says so). The test of the import that fails after the pointer changed now also checks the pointer, the book it opens and the journal. The export that delivers its zip and then fails to release its locks is observed on the real lock (zip kept, `sinLiberar`, exit hook finishes), which passed before too.

Round 21: four tests failed against the code before it and pass now, each with invented households: a file that appears in a source folder after its inspection (not read at all, the folder refused); a receipt whose folder or zip source is world-readable (0600 in the generation before the install step runs, observed in the install hook); a pointer that is gone or names an unknown household after a change was tried (both generations and the journal stay, no claim about the active one); and a failed import whose answer keeps the safety copy next to the state, and an error without a category of its own followed by a failed cleanup. The import that fails after the pointer changed now also verifies the received restore point with its verifier and that the import's claims were released; the export whose release fails once checks that its claim is still taken before the registered exit hook runs and released after. The two lock-release tests (the import's and the export's) call the registered exit handler and do not end the process; the restore-point test uses the verifier and checks that the claims were released.


Round 22 (seven findings; the import tests moved to `scripts/libro-importar-fallos.test.mjs` with the shared fixtures in `tests/herramientas/libro-casa.mjs`, so no file passes the line cap): four tests failed against the code before it and pass now, each with invented households: a source folder whose receipts folder is 0555 (imports; the generation takes the mode at the end) with a stray pointer file in the source (not in the generation; the old code copied it and refused the folder); a safety copy that fails with a system error while its temporary folder cannot be removed (the answer says the import was interrupted and something is left to clean); an active import that fails after the safety copy closed a receipt (the answer says «del hogar anterior», one safety copy, one closed receipt in the previous household); and a restore point corrupted right after it moved (the previous household stays, and finishing the import again refuses while the point does not verify). The other three changes strengthen tests that passed before: the receipt-mode test observes the mode after staging, seen from the install hook before the install step's chmod (not the first write), with a restrictive mask for the folder case and a permissive one for the zip case, which fails with 0644 under mask 022 if production stops asking 0600; the pointer-gone test reads the journal's two ids against the two households and verifies the restore point; the import tests' comments sit above the helpers they describe.

Round 24 (seven findings): three tests failed against the code before it and pass now, each with invented households: a restore point removed after the journal named it and before the household closed (the journal holds the id before activation; both households stay, the answer says the point could not be checked, and finishing the import again refuses); a source folder whose `data`, `data/libro` and receipts folders are all 0555 with a pending receipt (imports, the household takes the modes at the end, the source is unchanged); and a safety copy that fails with its own code while its temporary folder stays (the code is kept, the leftover is said once, «No se cambió nada» is gone, the pointer is unchanged). The receipt the safety copy closed is now read in the previous household named by the journal and in the safety copy's zip, in the active case and in the case of a pointer that is gone, and compared with the fixture's bytes. The Mac window's notice for a pending recovery (round 23) was not compiled here.
