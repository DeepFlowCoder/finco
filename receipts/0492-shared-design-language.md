---
receipt: 0492
clauses: [SPEC-app-local§identidad, SPEC-tablero§14]
code_sha: 9d1ab11
verifier: code
novedad: Amounts and dates use the reading font with aligned digits. Underlined tabs mark the current view, and missing data keeps its sign next to the explanation.
---

# 0492 — shared design language

## red

The previous app used the code font for amounts and dates, small labels below 13 px and
parenthesized plurals even for a single row. Seventeen screen checks rejected the previous
renderers on synthetic inputs, including the inset shadow on the chosen adjustment level.
In a separate disposable copy, the seven shared checks caught
changes to contrast, type size, clamping, provenance, zero counts, signs and agreement.

## green

- `node --test scripts/lib/design-language.test.mjs scripts/lib/identidad-app.test.mjs => 11 pass, 0 fail @ 9d1ab11`:
  the synthetic household, the app and phone styles, category colours, contrast in both themes,
  the shared HTML helpers and singular and plural forms, including an unknown publication margin.

## note

FC-Entry 086 changes the face of amounts and dates, not their values. The original palette stays
in one table. The shared parts and the checks for synthetic exports are in `docs/design-language.md`.
