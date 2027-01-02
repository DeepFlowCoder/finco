---
receipt: 0560
clauses: [SPEC-app-local§hogar]
code_sha: 86a9780
verifier: code
---

# 0560 — the iPhone app is built, signed and uploaded to TestFlight in GitHub Actions

`scripts/lib/testflight.mjs` (App Store Connect calls, no npm packages), `scripts/testflight.mjs`, `ops/dev/testflight/subir.sh`,
the `testflight*.yml` workflows and the build-time icon. `docs/iphone.md` «TestFlight» describes them.
It has no `novedad`: nothing uploads until the one-time setup is done and a version tag follows; that step carries its own line.

## red

Each falsifier broke one guard on a private copy of the tree and ran `scripts/lib/testflight.test.mjs`; each run failed
and the unbroken copy passed 14 of 14:

- the build-number loop removed: the «always rises» and renewal tests fail;
- the host and `/v1/` path check removed: the host-pinning test fails;
- `redirect: "follow"`: the same test fails;
- the ATS judge of the built app replaced by `false`: the built-app test fails;
- always adding to the group: the finish test fails;
- renewal always due: the renewal test fails;
- an alpha channel in the icon's header: the icon test fails;
- the token's lifetime, the key text in a refusal, the answer in an error, the missing-record check, the re-mint age,
  the `vX.Y` tag pattern, an INVALID build accepted, the group choice by name, feedback left on and the `/v1/` prefix
  dropped: each fails exactly the test that guards it.

## green

Tests 14 of 14; the fast batch passed in the commit hook. Workflows parse as YAML and `pinned-actions.test.mjs` and
`publicacion-flujos.test.mjs` pass. The first upload and the iOS journey run only on the pushed branch and on a tag.

## note

`release.yml` runs on `main`, and an environment with a `v*` tag rule refuses main, so its `testflight` job only
dispatches `testflight.yml` on the tag and watches it; the macOS build and the key live in that workflow.
