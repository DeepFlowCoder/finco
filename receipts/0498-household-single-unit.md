---
receipt: 0498
clauses: [SPEC-app-local§hogar]
code_sha: 4a4008d
verifier: code
---

# 0498 — The household as one unit

## red

The household was three folders (`data/`, `config/`, `output/`) that an import would have had to replace one after
another, so a failure between two renames left a mixed household. There was no resolver: about seventy readers and
launchers named `data/…` directly. The new tests fail against the mutations below (each applied to the resolver, see
the kept transcript `mutations.txt`): retained state moved with the household, a reader that does not finish an
interrupted migration, no write lock before moving, a mixed entry merged, the pointer written before the moves, a
missing generation falling back to the legacy folders, a linked folder moved, and restore points looked up inside the
generation. Each is caught by at least one test (8 of 8).

## green

- `node --test scripts/lib/hogar-unidad.test.mjs => 12 pass, 0 fail` @ 4a4008d, ten runs in a row. A synthetic
  existing install migrates into one generation; the phone, advisor, restore-point, version and write-history files
  keep path, bytes and inode; an interruption at every cut reopens one complete household; a held write lock stops
  the move; a writer holding the ledger open keeps writing into the migrated household.
- `node --test $(node scripts/tandas.mjs rapidas) => 3871 pass, 0 fail` @ 4a4008d.
- `node --test $(node scripts/tandas.mjs lentas) => 1441 pass, 0 fail` @ 4a4008d.
- A synthetic end-to-end run (a scratch install built from fixtures, migrated with `ops/hogar-unidad.sh migrar`, then
  read through the app's own CLIs) is kept in `e2e-synthetic-migration.txt`; no real household data was opened.

## note

- Migration is an explicit act with the app closed, not automatic at start: long-running processes hold path
  constants. Restart the app, the phone door and the services after it.
- `carpeta-de-uso mudar` refuses a unit install (`carpeta-hogar-en-unidad`) until an import replaces the pointer.
