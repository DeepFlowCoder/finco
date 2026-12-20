---
receipt: 0511
clauses: [SPEC-app-local§registro]
code_sha: 5376789
verifier: code
novedad: Finco keeps one update engine, the package engine that installs and goes back from the app. A copy run from source now changes version by hand with git, and the phone accepts it only after an explicit recorded act.
novedad_es: finco conserva un solo motor de versiones, el del paquete que instala y vuelve desde la app. Una copia corrida desde el código cambia de versión a mano con git, y el teléfono la acepta sólo después de un acto explícito que la registra.
---

# 0511 — one update engine: the package engine

## red

Two update engines ran side by side: the folder-of-use engine (install and go-back by git checkout, its icon installer and its window commands) and the package engine that installs `finco.app`. Their promises could drift apart, and the folder engine's tests reached into the git checkout. The shared core (the installed-version record and its reader) lived in the folder engine's files.

## green

- Each guard of the package engine was broken once in a scratch copy of the tree, and the test named for it failed, the worktree untouched. `node --test scripts/lib/actualizar-paquete.test.mjs => fails with the guard removed, passes with it`.
  - lock: `tomarCandados([], …)` → the write-lock test fails.
  - interrupted install: the refusal of `version-recuperacion-pendiente` removed → the interrupted-install test fails.
  - cut after the journal: the copy kept beside the app always taken from `anterior` → the cut-after-journal and cut-during-restore tests fail.
  - retention: the protection of the point the record names removed → the retention test fails.
  - inverse steps: the undo of a moved file removed → the inverse-steps test fails.
  - copy lookup: the copy kept beside the app read by phase, not by its recorded version → the promoted-copy and cut-after-journal tests fail.
  - git-era record: the finished record from the git installer refused → the git-era test fails.
  - judge refusal: the previous record not put back → the judge-refusal test fails.
  - offer reader: the install-phase condition put back on Volver → the cut-install offer test fails.
  - destinations: a menu destination changed → the window contract test fails.
  - Recorded act: the record written under the household unit's folder → the migrated-household test fails; the judge's refusal ignored → the judge-refusal test fails; the checkout root taken from the script's own folder → the copy test fails; the judge's refusal not restored → the judge-refusal test fails.
  - Reconciliation: a data folder created without the private helper → the private-folder test fails.
  - Offer reader: an offer of the retired engine shown → its test fails; a pending install reading the saved offer → its test fails; an «a medias» offer kept after a finished install → its test fails.
  - Cleanup after the final record: the cleanup error sent to the undo → the cleanup test fails.
  - Superseded: the earlier offer-reader break (`oferta-volver-fase`) no longer matches any line and is not counted; its guard is covered by `oferta-volver-registro`.
  - Phone and app routes: a change route accepted by the local app or skipped by the phone gate → the two route tests fail (`node --test scripts/lib/version-rutas.test.mjs => both route tests fail`).
  - Icon: the retired icon command put back in the Aparatos message → the Aparatos test fails.
- The end-to-end path of a manual change, in a migrated household: the phone gate refuses the new tag until the act records it where the gate reads it, then the real gate accepts (`node --test scripts/lib/version-recorrido-telefono.test.mjs => 1 pass`; ten runs in a row passed). Sabotage: the act writing the record under `hogares/<id>/data` fails it (`version-recorrido-telefono` run on that copy: 1 fail).
- The recorded tag act refuses a lightweight tag, a tree with changes and a HEAD outside the tag, and writes nothing then (`node --test scripts/lib/version-registrar-tag.test.mjs => 10 pass`).
- Fast gate (`node --test` over the `rapidas` tanda) at the code commit: 3979 tests, 3979 pass, 0 fail, exit 0.
- Slow gate (`lentas`) at the code commit: 1609 tests, 1606 pass, 1 fail, 2 skipped, exit 1. The one failure is the page test in `scripts/lib/lenguaje-claro.test.mjs` (`tablero-nivel-simulado.html` has two filled buttons); it fails the same way on untouched main, so it is not part of this change.
- The retired test files that old receipts cite in a `green` are listed in `scripts/lib/pruebas-retiradas.mjs`, so the daily canary does not raise on them.

## note

The package engine's promises are unchanged. Its tests now pin the lock, cut-state, interrupted-install, retention and inverse-step promises that the folder engine's tests used to carry. A copy run from source changes version by hand with git, closes the app, keeps a backup of the household data, and records the verified tag with `scripts/version-registrar.mjs`; old code still cannot write a newer ledger (`scripts/lib/guardia-esquema.mjs`). The Swift window changes are not compiled here (no Swift compiler on this machine); a live install and go-back on a Mac are not proven by this receipt.
