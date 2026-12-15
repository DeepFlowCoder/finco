---
receipt: 0501
clauses: [SPEC-app-local§identidad]
code_sha: 3e123c5
verifier: code
novedad: You can export your data to one .zip from Tu registro and import a folder or .zip, with checks before anything is written.
---

# 0501 — Tus datos: export and import

## red

Before the change there was no way to move a household between Macs: copying `~/finco` by hand could take a ledger mid-write, a pairing, or an older ledger the new code would refuse.

## green

- `node --test scripts/lib/datos.test.mjs => 21 pass, 0 fail @ 3e123c5`, ten consecutive runs, no retries. Synthetic households only: identical round trip, each rejection (absolute and `..` paths, links, special files, changed fingerprint, damaged, foreign-key-broken or newer ledger, newer format), a swap that fails at each of five steps and restores, a v1.4-era ledger that migrates with its restore point.
- Mutation checks, each restored: dropping the `data/tablero` exclusion, the fingerprint comparison on import, the reread comparison on export and the reverse restore of a failed swap each turned at least one of those tests red.
- Window: the `datos` scenario of `tests/herramientas/ventana-mac/main.swift`, run by hand because `falsar-ventana-mac.sh` is not in this repository, passes: a request that is not a click on the main frame asks for nothing, a synced folder asks first, importing over data needs two yes answers and runs with the server stopped.
- `node --test` over the rapid and slow lanes of `scripts/tandas.mjs`: the only failures found were fixed in this commit (a regex false positive in a comment, and a FIFO rejection that lost its name-free message).

## note

Measured on synthetic data only; no real household was read.
