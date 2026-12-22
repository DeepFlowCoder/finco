---
receipt: 0519
clauses: [SPEC-privacy-finanzas§1]
code_sha: 5369574
verifier: code
novedad: arreglo: A question to your CFO that carries a CURP in lowercase or a card number with six repeated digits is now stopped before it leaves.
novedad_es: arreglo: Una pregunta a tu CFO que trae una CURP en minúsculas o una tarjeta con seis dígitos repetidos ahora se frena antes de salir.
---

# 0519 — The detector reports lowercase CURPs and cards holding six equal digits

## red

With invented values built at run time, main's `scanLine` (5b11522) returned nothing for a CURP in lowercase or mixed case, and for a Luhn-valid 16- or 15-digit card holding six equal digits, contiguous or with the six digits as one separated group. The CURP pattern was uppercase only and the card path kept the run-of-six placeholder exemption. The new tests against main's module: 3 fail, 30 pass. On main, the «Tu semana» CFO route handed both kinds of question to a fake `claude` placed first on `PATH`.

## green

- `node --test scripts/lib/finance-recognizers.test.mjs => 33 pass, 0 fail @ 5369574`. Both forms are reported under their own category, and a lowercase CURP is not also reported as an RFC. Without the case-insensitive CURP pattern, with the card path back on the run-of-six exemption, or with no placeholder exemption for cards, the matching test fails.
- The same CFO route with the change refuses both questions on screen and launches nothing.
- Every added line and message of every commit reachable from the repository's branches and pull request heads, and the tracked tree, scan with 0 findings. Every pull request title and body scans with no finding from these two rules.

## note

- A card is now a placeholder only when one digit fills it except for at most two places, the rule CLABE and account numbers follow. It is judged on its digits, so a separated placeholder such as an all-zero or `4111…1` test card is exempt too, where before only its contiguous form was.
- The RFC rule, unchanged here, reports the lowercase hex last group of a UUID in one pull request body's attachment address; that is left for a separate change.
- Values in tests are invented and built at run time; no real household data was opened.
