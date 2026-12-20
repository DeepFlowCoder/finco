---
receipt: 0514
clauses: [SPEC-finanzas§ingesta, SPEC-app-local§versiones]
code_sha: a255463
verifier: code
novedad: arreglo: A writer can reopen the ledger after an interrupted transaction without manual recovery.
novedad_es: arreglo: Después de una interrupción, finco puede volver a guardar sin que tengas que reparar el libro a mano.
---

# 0514 — Reopen the ledger after an interrupted transaction

## red

A synthetic writer committed one row, deleted it and spilled new rows to disk in another transaction, then died by SIGKILL before committing. The first write open failed its schema check with `SQLITE_READONLY_ROLLBACK`. A second case with a committed future migration failed for the same reason instead of reporting the unknown schema.

## green

- `node --test scripts/lib/ledger-crash.test.mjs => 2 passed, 0 failed @ a255463`. A read-only query refuses recovery. The first writer sees only the committed row, gets `ok` from `integrity_check`, and saves a new row visible to the next reader. The other writer refuses the future migration restored by rollback. The test file took less than one second on Linux, so the fast suite includes it.

## note

SQLite, not finco, decides when rollback is necessary and performs it under its own locks. The recovery connection opens only an existing database; schema compatibility is still required before an application write.
