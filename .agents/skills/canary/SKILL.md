---
name: canary
description: Use when touching the daily canary or self-audit, writing a receipt's `green`, or deleting a test a receipt cites.
user-invocable: false
metadata:
  internal: true
---

## The daily canary is INSTALLED; it does not install itself
The tracked plist does not load into launchd just by existing: `sh ops/canary.sh instalar` is the
captain's act. **The guard against silence lives in `self-audit`** (`canary cargado en launchd`;
`lib/canary-cargado.mjs`); the live wrapper is `scripts/self-audit-cron.sh` (the plist calls it). →
`ops/canary.sh`, `ops/README.md`. **`self-audit --no-reexec` is the CI gate**: the `green` cites `command => result` INSIDE one pair of backticks («`cmd` => …» comes out INVALID);
older ones in prose or with the arrow outside live in the CLOSED lists of `recibos-heredados.mjs`, which only shrink (0386, 0482).
## The public copy's daily canary runs on GitHub Actions
`.github/workflows/canary.yml` runs `node scripts/self-audit.mjs` (full, with re-execution) on `main` once a day
(cron in the file) and on `workflow_dispatch`, with Node pinned to 26 and no secrets (only the run's `GITHUB_TOKEN`,
with `issues: write`). A failed audit fails the run and opens or comments on the `canary-alarma` issue. Without a
development folder (no `receipts/` history) `self-audit` no longer asks for a launchd job: it requires this flow
(`veredictoFlujoCanary` in `scripts/lib/canary-cargado.mjs`), including every system package `suite.yml` installs:
the `green` commands it re-runs are suite tests, and the runner image has no poppler. `ops/canary.sh` is unchanged and still serves the
development folder. GitHub disables scheduled workflows in a public repository after 60 days without activity:
re-enable them from the Actions tab, then dispatch a run to confirm.

**Deleting a test that a `green` cites** requires listing it in `lib/pruebas-retiradas.mjs` in the same PR (receipt 0484 (private archive)): without the entry, the daily canary run raises ALARMA, and no PR check catches it.
