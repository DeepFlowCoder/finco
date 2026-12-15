---
receipt: 0498
clauses: [SPEC-app-local§hogar]
code_sha: 0af4f14
verifier: code
---

# 0498 — The household as one unit

## red

The household was three folders (`data/`, `config/`, `output/`) that an import would have had to replace one after
another, so a failure between two renames left a mixed household, and about seventy readers and launchers named
`data/…` directly. The tests of `hogar-unidad.test.mjs` fail against these changes to the resolver, each applied to a
copy of the tree (kept in `mutations.txt` and `mutations-review-repairs.txt`): retained state moved with the household,
no recovery of an interrupted move, no lock before moving, a mixed entry merged, the pointer written before the
moves, a missing generation falling back to the legacy folders, a linked folder moved, restore points looked up inside
the generation, recovery retiring the locks of any act, a journal of any shape accepted, an entry present in neither
place published, a link among the entries moved, a linked generations folder followed, a stale writer let through
after the migration, a reader that finishes the move by itself, retained names matched case-sensitively, the version
writers' temporaries moved with the household, and the layout read before the locks. Each is caught by at least one
test.

## green

- `node --test scripts/lib/hogar-unidad.test.mjs => 21 pass, 0 fail` and
  `node --test scripts/lib/categorizacion-local.test.mjs => 14 pass, 0 fail`, ten runs in a row each (kept in
  `repeats-review-repairs.txt`). The household files the tests move are a JSON store, a PDF and a ledger file; the
  open-writer test appends to a JSON file, not to the ledger. The killed-process test starts a real child process,
  kills it with SIGKILL after the second move, checks that its locks stay behind, and reopens through the CLI.
- Fast and slow batches: see the report of the version that carries this receipt; the numbers are not repeated here
  because they belong to a commit, not to this file.
- The synthetic end-to-end run in `e2e-synthetic-migration.txt` migrates a scratch install with the CLI
  (`migrar`), then resolves paths through the CLI `ruta`; the later call of the ledger-creating wrapper
  (`crear-libro.mjs`) only refuses because the book already exists in the unit. No real household data was opened.
- Not covered by a test: the packaged installer's reopening order (`instalador/preparar.sh`) and the copy tools
  moving a unit install (`carpeta-de-uso`). The installer calls the CLI `ruta`, whose recovery is tested; the copy
  tools are covered only by the existing tests of the legacy layout.

## note

- Migration is an explicit act with the app closed, not automatic at start: long-running processes hold path
  constants. A reader never finishes a move; the launchers, the installer and the CLI `ruta` recover first. Restart
  the app, the phone door and the services after a migration; a writer that resolved the old path before it is
  refused once the pointer exists (`hogar-migrado`).
- The advisor's proposals and last meeting stay with the installation (`data/asesor/` is retained whole): they are
  bound to the installation's key. An import that should replace them needs its own decision.
