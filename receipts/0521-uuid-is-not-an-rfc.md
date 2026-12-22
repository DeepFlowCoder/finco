---
receipt: 0521
clauses: [SPEC-privacy-finanzas§1]
code_sha: 0e90e37
verifier: code
---

# 0521 — A UUID's last group is not an RFC

## red

Since receipt 0517 made the RFC pattern case-insensitive, main's `scanLine` (75fb083) reported the lowercase hex last group of a UUID as an RFC whenever it read as three letters a-f, six digits and three more characters. GitHub names each pull request attachment with a random UUID: one pull request carried such an address twice on one line of its body, and `texto-pr.mjs` on that title and body exits 1 with one `rfc` line. Over 200000 random v4 UUIDs written as attachment addresses, main reports 1 in 312 as `rfc`. The two new tests against main's module: 2 fail, 36 pass.

## green

- `node --test scripts/lib/finance-recognizers.test.mjs => 38 pass, 0 fail @ 0e90e37`. An RFC-shaped last group of a whole UUID, lowercase or uppercase, bare or in an attachment address, is not reported. The same characters are still reported beside a UUID, after only part of one, after a head holding a letter beyond f, after a head glued to a letter, and an RFC appended to a UUID head. Removing the exemption, exempting any twelve hex characters, dropping the left boundary or letting the head hold any letter each turns a test red.
- The same title and body through `texto-pr.mjs` exit 0. Over the same 200000 UUIDs, none is reported as `rfc`.
- The title and body of all 93 pull requests scan with 0 findings. That body has since been edited and no longer carries the address; before the edit, the two findings on that line were main's only ones.
- Every tracked file and this receipt through `privacy-gate.mjs`: 0 findings.

## note

- The exemption covers the RFC rule only. The same UUIDs still read as an account number about 1 in 80 times, when the last group holds ten or eleven digits in a row, and as a card about 1 in 2500 times; that is left for a separate change.
- Values in tests are invented and built at run time; no real household data was opened.
