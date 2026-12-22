---
receipt: 0522
clauses: [SPEC-privacy-finanzas§1]
code_sha: a71da77
verifier: code
novedad: arreglo: A question to your CFO that carries an RFC or a CURP with six repeated characters, such as one of someone born on the eleventh of November of two thousand eleven, is now stopped before it leaves.
novedad_es: arreglo: Una pregunta a tu CFO que trae un RFC o una CURP con seis caracteres repetidos, como la de alguien nacido el once de noviembre de dos mil once, ahora se frena antes de salir.
---

# 0522 — The detector reports RFCs and CURPs dated 11/11/11

## red

With invented values built at run time, main's `scanLine` (5b11522) returned nothing for an RFC of a person or a company dated 111111, for a CURP dated 111111, for an RFC dated 991111 whose homoclave starts with 11, and for a CURP whose letters repeat six times. The run-of-six placeholder exemption covered each of them, and 111111 (11 November 1911 or 2011) is the one real date made of six equal digits. The new tests against main's module: 2 fail, 31 pass. On main, the «Tu semana» CFO route handed a question carrying such an RFC, and one carrying such a CURP, to a fake `claude` placed first on `PATH`.

## green

- `node --test scripts/lib/finance-recognizers.test.mjs => 33 pass, 0 fail @ a71da77`. Six equal characters exempt an RFC or a CURP only when its date's month is impossible, so the documents fixtures' all-zero RFC marker stays exempt. With the old run-of-six exemption back, the two reporting tests fail; with no exemption for RFC and CURP, or with month 00 read as possible, the placeholder test fails.
- The same CFO route with the change refuses both questions on screen and launches nothing.
- Every added line and message of every commit reachable from the repository's branches and pull request heads, the tracked tree, and the title and body of every pull request gain no finding over main's detector.

## note

- The added lines of public history held two RFC-shaped tokens before this change, both that marker, and no CURP-shaped one.
- The month bound is the whole check: a day is not judged, so a placeholder with a real month and an impossible day is reported.
- Values in tests are invented and built at run time; no real household data was opened.
