---
name: release-and-workflows
description: Use when preparing or publishing a version, changing pinned Node/PDF readers, or editing a `uses:` in .github/workflows.
user-invocable: false
metadata:
  internal: true
---

## A release publishes itself from the merge of its notes, and nobody pushes a tag
`release.yml` starts after the `suite` of a `main` commit that adds a version's notes file under `releases/` and ends green only when the version is
published and verified (gate, draft, rehearsal on an invented household, from the version after v1.9 the household journey on the installed dmg, publish, live check): see `releases/README.md` «Publishing a
version». Why: a hand-pushed tag skipped every check. Five rules ride with it: every `uses:` is pinned by full commit SHA (a tag
can move; `pinned-actions.test.mjs` judges all workflows); the bundled Node is pinned by version and hash in
`ops/dev/node-fijado.json` (change it only with `descargar-node.mjs --proponer`); the PDF readers by formula version, Homebrew
bottle and file hash in `ops/dev/lectores-fijados.json`, and packaging pours exactly those bottles, fetched by digest
(change it only with `empaquetar.sh --proponer-lectores` or a failed build's proposal); the number is derived (`feat` → minor, only `fix`
→ patch, 2.0 reserved in `MAYORES_APROBADAS`); every `feat`/`fix` in a range is covered by a receipt or a `releases/lineas/<sha12>.md`
line, each with its `novedad_es`, or the audit is red; a line is declared after merge for the commit on `main`, and notes are written from `main` with no commits of their own
(the pull request's `auditar --base` refuses a line naming the pull request's own commit, or notes whose `hasta` is one,
since the squash replaces it). `node scripts/version.mjs proponer` prints the number and notes. Releases are
Apple silicon only. A tag already on the notes commit does not block a repeat (the ruleset forbids deleting it: `publicar` resumes). Repository settings (tag rules, immutable releases) are not in this repo's files.
## Actions are pinned by commit SHA, with the version in a comment
Every `uses:` in `.github/workflows` reads `owner/repo@<full SHA> # vX.Y.Z`: a tag can be moved to other code
after review, a SHA cannot. `scripts/lib/pinned-actions.test.mjs` denies any other form, and the repository's
SHA-pinning setting makes GitHub refuse it too. To update a pin, take the SHA of the new release tag and change
the comment with it. Tags `v*` and the default branch are guarded by rulesets (no update, no deletion, no force
push): see the repository's settings, not this file, for their current state.
