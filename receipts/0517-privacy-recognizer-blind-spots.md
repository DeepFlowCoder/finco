---
receipt: 0517
clauses: [SPEC-privacy-finanzas§1]
code_sha: 9e595f3
verifier: code
novedad: arreglo: A question to your CFO that carries an RFC in lowercase, a card number written with dots, or a CLABE or account number with repeated digits is now stopped before it leaves.
novedad_es: arreglo: Una pregunta a tu CFO que trae un RFC en minúsculas, una tarjeta escrita con puntos o una CLABE o cuenta con dígitos repetidos ahora se frena antes de salir.
---

# 0517 — The detector reports padded CLABEs, lowercase RFCs and dotted cards

## red

With invented values built at run time, main's `scanLine` (686fc1e) returned nothing for an 18-digit CLABE holding six zeros, for 10- and 11-digit accounts holding six equal digits, for an RFC in lowercase or mixed case, and for a Luhn-valid card written as four groups of four separated by dots. The run-of-six placeholder exemption covered the first two, the RFC pattern was uppercase only and dots did not separate card digits. The new tests against main's module: 3 fail, 27 pass. On main, the «Tu semana» CFO route handed each of three such questions to a fake `claude` placed first on `PATH`.

## green

- `node --test scripts/lib/finance-recognizers.test.mjs => 30 pass, 0 fail @ 9e595f3`. Each form above is reported under its own category. A number that one digit fills except for at most two places stays a placeholder: the card-activity fixture's padded references and the PDF fixtures' repeated-digit folios. With that slack set to zero, the placeholder test fails.
- The same CFO route with the change refuses the three questions on screen and launches nothing.
- Every added line and message of every commit reachable from the repository's branches and pull request heads, the tracked tree, and the title and body of every pull request scan with 0 findings.

## note

- The card path keeps the run-of-six exemption and the CURP pattern stays uppercase only; this change does not touch them.
- Every user of `scanLine` inherits the change: the pre-push hook, the pull request text check, the privacy gate, the PDF anchor check, the release notes check, and the CFO question and advisor envelope gates.
- Values in tests are invented and built at run time; no real household data was opened.
