---
receipt: 0511
clauses: [SPEC-app-local§registro]
code_sha: 3a78bd921fa069483ae85e3856c4188ee11e9bde
verifier: code
novedad: One update engine is left: the package engine that installs and goes back from the app. The folder-of-use tools (ops/version.sh, carpeta-de-uso, a-la-app and the icon installer) are gone, and a copy run from source changes version by hand with git.
---

# 0511 — one update engine: the package engine

## red

Two update engines ran side by side: the folder-of-use engine (`ops/version.sh`, `ops/carpeta-de-uso.sh`, the icon installer and its window commands) and the package engine. Their promises could drift apart, and the folder engine's tests reached into the git checkout. The shared core (version record, household copy primitives) lived in the folder engine's files.

## green

- Sabotage of the package engine's promises, one at a time, each run restored from git afterwards. Each one fails exactly its matching test and no other, in `scripts/lib/actualizar-paquete.test.mjs` (17 tests before the sabotage, all passing without it):
  - lock: `tomarCandados([], …)` in `actualizar-paquete.mjs` → the write-lock test fails (16 pass, 1 fail).
  - interrupted install: the guard that declares `version-recuperacion-pendiente` removed → only the interrupted-install test fails.
  - retention: `p.id !== id && p.id !== protegido` cut to `p.id !== id` in `restauracion-disco.mjs` → only the retention test fails.
  - inverse steps: `if (p.movido)` replaced by `if (false && p.movido)` in `version-restaurar.mjs` → only the inverse-steps test fails.
- Fast gate (`node --test` over the `rapidas` tanda) at `3a78bd921fa069483ae85e3856c4188ee11e9bde`: 3884 tests, 3884 pass, 0 fail, exit 0.
- Slow tanda (`lentas`), run before the last rebase onto main: 1567 tests, 1565 pass, 0 fail, exit 0.
- The retired test files that old receipts cite in a `green` (`carpeta-a-la-app`, `instalar-version`, `version-ofertas`) are listed in `scripts/lib/pruebas-retiradas.mjs`, so the daily canary does not raise on them.

## note

The package engine's promises are unchanged. Its tests now pin the lock, interrupted-install, retention and inverse-step promises that the folder engine's tests used to carry. From source, a version changes by hand with git (`git fetch origin --tags && git checkout --detach vX.Y`); old code still cannot write a newer ledger (`scripts/lib/guardia-esquema.mjs`). A live install on a Mac is not proven here; it needs the captain's Mac.
