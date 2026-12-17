---
receipt: 0504
clauses: [SPEC-app-local§por-decidir]
code_sha: 29babb6
verifier: code
novedad: Open matters appear as «Por decidir» cards above the household board, up to three, and the block disappears when nothing is open.
---

# 0504 — Por decidir: open matters above the household board

## red

The open matters of the household had no place of their own on the board: a decision waiting for the captain sat among the figures, where it was easy to miss.

## green

- `node --test scripts/lib/por-decidir.test.mjs => 21 pass, 0 fail @ 29babb6`. The cards come from the same open matters the board reads, at most three, a role that can answer in buttons gets the act card, a read-only role gets none, a phone never gets the window-only cards, and the simulated and refused cards name categories and dates, never internal ids.

## note

Measured on synthetic fixtures only. Shipped in pull request #42 (commit 4bb7c1a). FC-Entry 096.
