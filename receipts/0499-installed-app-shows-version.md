---
receipt: 0499
clauses: [SPEC-app-local§version-en-la-cabeza]
code_sha: b2f8c14
verifier: code
novedad: The Mac app installed with the disk image now shows its version number in the header, in Novedades and in «Código en uso», and Novedades shows the release notes in Spanish.
---

# 0499 — The installed app shows its version

## red

The folder finco.app installs has no git (the package ships a stand-in `git` that always fails), so `medirAdelanto`
could not compare the running code with the registered version: the header read «⊘ versión sin comparar»,
Novedades said no number and «Código en uso» had no revision. Novedades also drew the v1.5 and v1.6 notes in
English on an otherwise Spanish screen.

## green

- `node --test scripts/lib/version-cabeza.test.mjs => 13 pass, 0 fail` @ b2f8c14. In a folder without `.git` that
  carries `.finco-code-manifest.json`, `medirAdelanto` proves the registered tag and commit byte for byte (the
  same `checkCode` the phone door uses): equal reads as installed, a changed file as edited, another tag as
  «código distinto» with no invented count, an unreadable manifest as not compared. The folder with git is
  unchanged (its earlier tests still pass). `versionDeManifiesto` gives «Código en uso» its tag and revision,
  and null once a file differs.
- `node --test scripts/lib/notas-es.test.mjs scripts/lib/hogar-cara.test.mjs => 7 pass, 0 fail` @ b2f8c14. The
  published v1.5 and v1.6 notes come out with Spanish bullets; a note whose bullet count no longer matches the
  translation stays as published. Without `enEspanol` the first test fails.

## note

- A new version's notes need an entry in `scripts/lib/notas-es.mjs`; without one Novedades shows the English
  text, never a guess.
- Tests use invented data only; no real household data was opened.
