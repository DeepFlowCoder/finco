---
receipt: 0530
clauses: [SPEC-privacy-finanzas§1]
code_sha: 1a68879
verifier: code
---

# 0530 — A UUID's digits are not an account or a card number

## red

After receipt 0521 stopped reading a UUID's last group as an RFC, main's `scanLine` (ec22cd5) still read the digits of a whole UUID as an account or a card number. GitHub names each pull request attachment with a random UUID: over 200000 random v4 UUIDs written as attachment addresses, main reported 1 in 80 as `account` (ten or eleven digits in a row in the last group) and 1 in 2439 as `card` (a run of digits across the groups that passes Luhn). An invented pull request body with one address of each kind made `texto-pr.mjs` exit 1 with one `account` line and one `card` line. The new tests against main's module: 39 pass, 2 fail.

## green

- `node --test scripts/lib/finance-recognizers.test.mjs => 41 pass, 0 fail @ 1a68879`. Digits inside a whole UUID, lowercase or uppercase, bare or in an attachment address, are not reported as `account` or `card`, including a card that ends where the UUID ends before a space. An account or a card beside a UUID, after part of one, glued to a letter, in a UUID whose last group has 13 characters or a letter beyond f, and a card that runs past a UUID's end are still reported. Removing either exemption, measuring the card with its trailing separator, testing overlap instead of containment, dropping the left boundary, leaving the last group open, letting the groups hold any letter or judging only the last group each turn a test red. Searching the line for UUIDs once per candidate turns the linear-time test red.
- The same invented body through `texto-pr.mjs` exits 1 with only the line that holds an invented account beside an address. Over the same 200000 UUIDs, none is reported.
- The title and body of all 94 pull requests scan with 0 findings, as on main.
- Every tracked file and this receipt through `privacy-gate.mjs`: 0 findings.
- `juzgarPregunta`, the judge of a question the person types for the advisor, still refuses a question with an invented account or card, alone or beside a UUID; a question naming only an invented UUID whose last group holds ten digits in a row now leaves.

## note

- The exemption prevents accidents and is no defense against evasion: a number padded with hex letters into the shape of a whole UUID is not reported, as with a whole hex digest. About 79 random UUIDs in 80 already passed the detector, so the change adds no new kind of identifier to what can leave.
- `scanLine` now finds a line's UUIDs once: a first version that searched the line again for each candidate number took 44 seconds on a line of 20000 ten-digit numbers, where main takes milliseconds.
- Values in tests are invented and built at run time; no real household data was opened.
