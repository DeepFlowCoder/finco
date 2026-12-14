---
receipt: 0490
clauses: [SPEC-app-local§versiones]
code_sha: f32144d
verifier: code
novedad: The installer now ships the licenses of the libraries it carries (poppler, tesseract, Node), so the .dmg is complete.
---

# 0490 — installer ships licenses

The installer collects the license text of every program and library it packages and places it in
the package, with a NOTICES file that lists what is included and where its source is. Libraries
under LGPL and MPL are listed by name, and their license texts are kept beside them. The commit
that did this is f32144d, on main before this receipt.

## red

The test file came with f32144d, so no run before that commit exists to show the packaging failing
without it. The red case is not measured here.

## green

- `node --test scripts/lib/package-licenses.test.mjs => 9 pass, 0 fail @ f32144d`: the license
  packaging, the source lookup for each bottle, and the FreeType acknowledgment in NOTICES.

## note

- The release notes list this change as a visible one; the rest of f32144d (the helper scripts and
  folder names) is internal and is not counted here.
