---
receipt: 0519
clauses: [SPEC-privacy-finanzas§1]
code_sha: 609ddc9
verifier: code
novedad: arreglo: A question to your CFO that carries a CURP in lowercase or a card number with six repeated digits is now stopped before it leaves.
novedad_es: arreglo: Una pregunta a tu CFO que trae una CURP en minúsculas o una tarjeta con seis dígitos repetidos ahora se frena antes de salir.
---

# 0519 — The detector reports lowercase CURPs and cards holding six equal digits

## red

With invented values built at run time, main's `scanLine` (57bcb56) returned nothing for a CURP in lowercase or mixed case, and for a Luhn-valid 16- or 15-digit card holding six equal digits, contiguous or with the six digits as one separated group. The CURP pattern was uppercase only and the card path kept the run-of-six placeholder exemption. The new tests against main's module: 2 fail, 34 pass. On main, the «Tu semana» CFO route handed both kinds of question to a fake `claude` placed first on `PATH`.

## green

- `node --test scripts/lib/finance-recognizers.test.mjs => 36 pass, 0 fail @ 609ddc9`. Both forms are reported under their own category, and a lowercase CURP is not also reported as an RFC. Without the case-insensitive CURP pattern, with the card path back on the run-of-six exemption, with no placeholder exemption for cards, or with the placeholder judged on the digits whatever separates them, the matching test fails.
- `node --test scripts/lib/asesor/consulta-cfo.test.mjs => 30 pass, 0 fail @ 609ddc9`. Its questions type the spaced test card and expect it refused; judging the placeholder on the digits alone had made 3 of them fail.
- The same CFO route with the change refuses both questions on screen and launches nothing.
- Every added line and message of every commit reachable from the repository's branches and pull request heads, and the tracked tree, scan with 0 findings. Every pull request title and body scans with no finding from these two rules.

## note

- A card is now a placeholder only when one digit fills it except for at most two places, the rule CLABE and account numbers follow, and only when written without separators. A card typed in groups is reported, as before, so the change only adds findings.
- The RFC rule, unchanged here, reports the lowercase hex last group of a UUID in one pull request body's attachment address; that is left for a separate change.
- Values in tests are invented and built at run time; no real household data was opened.
