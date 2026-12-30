---
receipt: 0556
clauses: [SPEC-app-local§hogar]
code_sha: 8c0d4b0 0617d25
verifier: code
---

# 0556 — the iPhone app opens the household's phone door

The iPhone app (`ios/`, `docs/iphone.md`) and what it relies on from the phone door. FC-Entry 115 records its rules.
It has no `novedad`: the app reaches no one until it is published to testers, and that step carries its own line.

## red

Each guard of the new and edited tests was broken once on a private copy of the tree, and the tests failed:

- Contract (`aparatos-iphone.test.mjs`): with the entry form's field renamed in the contract, all five tests fail; with
  «Salir» moved to another path, the «Salir» test and the Swift mirror test fail; with the door accepting any
  well-formed code (the code comparison skipped), the refused-code test fails; with the Swift mirror's «Salir» path
  changed alone, the mirror test fails.
- Cover judge (`iphone-cover.test.mjs`): a status band two points taller, a home indicator mask nine points taller or
  as wide as the picture each fail the test that refuses a figure outside them; a tolerance of the whole range fails it
  and the uniform-color test; reading every BMP top-down fails the reader, the pass and the refusal tests.
- FincoCore, built and run with a minimal XCTest stand-in on Linux (the CI runs `swift test` on macOS): https leaving
  the app without a tap fails `testOtherHttpsLeavesTheAppOnlyOnATap`; a blank document as its own page kept inside
  fails `testABlankDocumentStaysOnlyInsideAFrame`; every door page taken for the entry page fails
  `testSigningOutEndsOnTheDoorsOwnEntryPage`; a stored pairing whose Mac's name is not judged again, or whose session
  is empty, fails `testAnItemThatIsNotAPairingIsNoPairing`.
- The workflow's two new checks were run on invented inputs: the test-results reader passes one passed case and fails a
  skipped case and no case; the picture check passes a full set and names a missing screenshot and a missing app
  switcher picture.

## green

- `node --test scripts/lib/aparatos-iphone.test.mjs => 5 pass, 0 fail @ 0617d25`: the QR, the entry page's own form
  and the cookie the app reads, a well-formed code the door did not draw refused in its own words with no session,
  «Salir» closing the session and ending on the entry page, the door's refusals, and the Swift mirror.
- `node --test scripts/lib/iphone-cover.test.mjs => 4 pass, 0 fail @ 0617d25`: invented 402 × 874 pictures.
- FincoCore: 23 tests, 0 failures @ 8c0d4b0, with the stand-in above.
- The fast batch passed in the pre-commit hook of both code commits.

## note

- Every household, statement and Mac name here is invented (`maquina-sint.tail0000.ts.net`); no real data was opened.
- The app's own code and the journey on the iPhone simulator run only on the CI's macOS runner (`.github/workflows/ios.yml`),
  after the push; what only a real iPhone shows (the camera, Face ID with the passcode fallback, the Keychain on the
  device, a real tailnet) waits for the app on a device.
