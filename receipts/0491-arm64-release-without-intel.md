---
receipt: 0491
clauses: [SPEC-app-local§versiones]
code_sha: 96a5a2d
verifier: code
novedad: arreglo: When the Intel build fails, the Apple Silicon .dmg is still published, and the release notes say there is no Intel .dmg.
---

# 0491 — the arm64 dmg is published when the Intel build fails

A version tag used to publish nothing when the Intel build failed or timed out. Since 96a5a2d, the
release workflow publishes the Apple Silicon dmg alone in that case, and its notes say so. The Intel
dmg still goes out whenever it passes the same package checks. The commit that did this is 96a5a2d,
on main before this receipt.

## red

Not measured here. Before 96a5a2d a failed Intel leg held the whole release back, and the workflow
did not publish a dmg without its Intel leg.

## green

- `actionlint .github/workflows/release.yml => exit 0 @ 96a5a2d`: the workflow file parses and its
  expressions and jobs are valid.
- The publish path itself runs only on a version tag. Its first real run is the v1.5 tag; this
  receipt does not claim it has run yet.

## note

- The release notes, in English, tell an Intel Mac user that finco stays on the version it has.
