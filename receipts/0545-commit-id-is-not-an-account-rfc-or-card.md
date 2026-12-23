---
receipt: 0545
clauses: [SPEC-privacy-finanzas§1]
code_sha: 2708376
verifier: code
---

# 0545 — A commit ID that release notes cite is not an account, an RFC or a card number

## red

Release notes cite each commit whole and by its declared line's name, `releases/lineas/<first 12 hex digits>.md`. Main's `scanLine` (fffc0fe) read both forms as personal data. Over 200000 random commit IDs written as the notes write them, main reported 3079 names (2487 as `account`, 592 as `rfc`) and 132 whole IDs as `card`. `version-cuenta.test.mjs` builds notes from new commits on every run and failed now and then with `notas-privacidad`: with every commit date fixed to one second, 6 of 160 seconds failed. An invented notes commit with one name of each kind and a card-shaped `hasta` made `juzgar-commits.mjs` exit 1 with four findings. The new tests against main's module: 45 pass, 3 fail.

## green

- `node --test scripts/lib/finance-recognizers.test.mjs => 43 pass, 0 fail @ 2708376`. A declared line's name and a whole 40-digit lowercase commit ID are not reported as `rfc`, `account` or `card`. Still reported: an RFC, account or card beside either form; twelve hex digits outside a declared line's path, in another folder or after a glued prefix; a name of 13 digits, an uppercase name and a `.mdx` path; an uppercase ID, one of 39 or 41 digits and one glued to a letter; a card that runs past an ID's end; and a card in a 16-digit hex token.
- Twelve one-at-a-time breaks each turn a test red: removing either exemption, exempting any 12 hex digits, dropping either boundary of the declared line, accepting 13 digits or any case in it, accepting any case, 39 to 41 digits or no left boundary in a commit ID, testing overlap instead of containment, and letting the card rule skip every hex digest.
- `node --test scripts/lib/version.test.mjs => 5 pass, 0 fail @ 2708376`. Notes that `renderNotas` writes for invented commits whose names read as an account and as an RFC, up to a `hasta` holding a Luhn run, give no hit to `countHits`, the check `auditarVersiones` runs on them.
- With every commit date fixed, `version-cuenta.test.mjs` passes at all 160 seconds, including the 6 that fail on main. Over the same 200000 random commit IDs, none is reported.
- The same invented notes commit through `juzgar-commits.mjs` exits 0 with 0 findings. Every tracked file through `privacy-gate.mjs`: 0 findings.
- The fast batch (4111 pass, 0 fail) and the slow batch (1711 pass, 2 skipped, 0 fail) at 2708376.
- `juzgarPregunta`, the judge of a question the person types for the advisor, now lets out a question that names only such a name or such an ID. It still refuses one with an invented account beside a declared line's name, or with the same twelve hex digits outside its path.

## note

- The maintainer approved this change to a privacy rule before code: FC-Entry 104.
- The exemptions prevent accidents and are no defense against evasion: a number padded with hex letters into a whole commit ID or a declared line's name is not reported, as with a whole hex digest or a whole UUID.
- The card rule skips only a whole 40-digit ID, not every digest length the account rule skips, because a card written without spaces is itself a 16-digit hex token.
- Values in tests and measurements are invented and built at run time; no real household data was opened.
