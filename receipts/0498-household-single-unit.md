---
receipt: 0498
clauses: [SPEC-app-local§hogar]
code_sha: b51d22b
verifier: code
---

# 0498 — The household as one unit

## red

The household was three folders (`data/`, `config/`, `output/`) that an import would have had to replace one after
another, so a failure between two renames left a mixed household, and about seventy readers and launchers named
`data/…` directly. The tests of `hogar-unidad.test.mjs` fail against these changes to the resolver, each applied to a
copy of the tree (kept in `mutations.txt`, `mutations-review-repairs.txt`, `mutations-round3.txt` and `mutations-round4.txt`): retained state moved with the household,
no recovery of an interrupted move, no lock before moving, a mixed entry merged, the pointer written before the
moves, a missing generation falling back to the legacy folders, a linked folder moved, restore points looked up inside
the generation, recovery retiring the locks of any act, a journal of any shape accepted, an entry present in neither
place published, a link among the entries moved, a linked generations folder followed, a stale writer let through
after the migration, a reader that finishes the move by itself, retained names matched case-sensitively, the version
writers' temporaries moved with the household, and the layout read before the locks. The last round adds: a journal that is not a regular file, an entry the
journal does not list on resume, a link inside an entry, locks left without a journal, `custodia-ingreso` writing
without the lock, the phone-access command loading the household on import, the installer reopening through the
legacy `mkdir`, its tray path left relative, and a copy tool ignoring an occupied pointer. Each is caught by at least
one test; the copy tool's pointer-first publication (M10) was first missed and is caught since the cut-between-two-names test.
The tests added in the third round fail against their own breakages (`mutations-round5.txt`): a destination check that
looks only at the pointer, a disabled destination-code check, the pointer published last, the household resource
dropped from the locks, an empty lock directory claimed over, `citarShell` quoting only spaces, a journal that allows
duplicates, the installer reopening without recovering first, `hogar.mjs` resolving the household before a revocation,
and a migrator that takes no locks (the independent SQLite writer test). The fourth round adds: `tickets`, `terminaciones-estados`, `transferencias-detalle`, `reconciliar` and
`regresion-estados` writing without the household locks (each lock removed on its own, the test fails), the CLI
refusal ignoring a busy writer, the two CLIs that resolved their defaults when loaded (made eager again, the test
fails) and the form's unsaved notice replaced by the saved one.

## green

- `hogar-unidad.test.mjs` and `carpeta-a-la-app.test.mjs`, ten runs in a row each (kept in `repeats-round3.txt`).
  The household files the tests move are a JSON store, a PDF and a ledger file; the open-writer test appends to a
  JSON file, not to the ledger. The killed-process tests start a real child, kill it with SIGKILL after the second
  move, and reopen through the CLI `recuperar`, through the packaged installer's own `preparar_uso`, and through the
  phone-access command `hogar.mjs revocar`, which must work while the journal exists.
- Fast and slow batches: see the report of the version that carries this receipt; the numbers are not repeated here
  because they belong to a commit, not to this file.
- The synthetic end-to-end run in `e2e-synthetic-migration.txt` migrates a scratch install with the CLI
  (`migrar`), then resolves paths through the CLI `ruta`; the later call of the ledger-creating wrapper
  (`crear-libro.mjs`) only refuses because the book already exists in the unit. No real household data was opened.
- Not covered by a test: a mount point inside the installation and the atomic creation of a lock directory with its
  owner. A SQLite writer in another process and the order in which the copy tool publishes the pointer are covered
  by `hogar-unidad.test.mjs` and `carpeta-a-la-app.test.mjs`.
- `node --test scripts/lib/hogar-unidad.test.mjs => 38 pass, 0 fail`
- `node --test scripts/lib/formulario-no-guardado.test.mjs => 1 pass, 0 fail`

## note

- Migration is an explicit act with the app closed, not automatic at start: long-running processes hold path
  constants. A reader never finishes a move; the launchers, the installer and the CLI `ruta` recover first. Restart
  the app, the phone door and the services after a migration; a writer that resolved the old path before it is
  refused once the pointer exists (`hogar-migrado`).
- The advisor's proposals and last meeting stay with the installation (`data/asesor/` is retained whole): they are
  bound to the installation's key. An import that should replace them needs its own decision.
