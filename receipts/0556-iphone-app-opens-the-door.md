---
receipt: 0556
clauses: [SPEC-app-local§hogar]
code_sha: e9a1b47 ad3f446 2495e2d 3b58d4d 8e37130 a98a590 c9554e1 83dd28b beef753 745e9fc 56d80af 8941f5e 9f649ae 562a3f4 a03f2ee ee5ef80 9191489 6128f9d
verifier: code
---

# 0556 — the iPhone app opens the household's phone door

The iPhone app (`ios/`, `docs/iphone.md`) and what it relies on from the phone door. FC-Entry 115 records its rules.
It has no `novedad`: the app reaches no one until it is published to testers, and that step carries its own line.

## red

Each falsifier below broke one guard on a private copy of the tree at ad3f446 and ran the tests that guard it. Each run
failed, and the unbroken copy passed: the contract 5 of 5, the cover judge 5 of 5, FincoCore 26 tests with no failure.
A second set, at c9554e1, broke the notice rules and the «Emparejado» time the same way; the unbroken copy passed
FincoCore 32 tests with no failure. A third set, at 562a3f4, broke the page's dialog and the notice's zone the same
way; the unbroken copy passed FincoCore 38 tests with no failure. A fourth set, at 2908f9e, broke how a tap answers a
page's dialog; the unbroken copy passed FincoCore 39 tests with no failure. These are the only falsifiers this receipt
claims.

- Contract (`aparatos-iphone.test.mjs`): with the entry form's field renamed in the contract, all five tests fail; with
  «Salir» moved to another path, the «Salir» test and the Swift mirror test fail; with the door's «Salir» answering 302,
  the «Salir» test fails; with the door accepting any well-formed code (the code comparison skipped), the refused-code
  test fails; with the Swift mirror's «Salir» path, or its «Salir» status, changed alone, the mirror test fails.
- Cover judge (`iphone-cover.test.mjs`): the clock's box two points taller, the clock and the status icons as one band
  across the top, the home indicator's box wider or taller, and boxes not scaled to the picture each fail at least one
  of the tests that refuse a figure beside or under those boxes, or judge a picture at the screen's scale; a tolerance
  of the whole range fails those and the uniform-color test; reading every BMP top-down fails the reader, the pass and
  the refusal tests. The judge of the previous version, against these tests, fails two of them.
- FincoCore, built and run with a minimal XCTest stand-in on Linux (the CI runs `swift test` on macOS): https leaving
  the app without a tap fails `testOtherHttpsLeavesTheAppOnlyOnATap`; a blank document as its own page kept inside,
  or any `about:` address kept inside a frame, fails `testABlankDocumentStaysOnlyInsideAFrame`; every door page taken
  for the entry page fails `testSigningOutEndsOnTheDoorsOwnEntryPage` and
  `testAnyOtherAnswerLeavesTheCloseUnconfirmed`; a sign-out answer judged without its status, or without where it
  leads, fails `testAnyOtherAnswerLeavesTheCloseUnconfirmed`; an answer cut short that leaves the page fails
  `testAnAnswerCutShortFailsTheLoadToo`; WebKit's «cannot show URL» taken as a failure fails
  `testOnlyAStopThatWasMeantLeavesThePageAsItIs`; a stored pairing whose Mac's name is not judged again, or whose
  session is empty, fails `testAnItemThatIsNotAPairingIsNoPairing`.
- FincoCore at the second set: a new launch that keeps waiting notices hidden fails
  `testANewLaunchShowsWhatAnEarlierOneLeftWaiting` and `testEntendidoTakesWhatIsShownAndKeepsWhatStillWaits`;
  «Entendido» taking a notice still waiting fails `testEntendidoTakesWhatIsShownAndKeepsWhatStillWaits`; a close that
  leaves a waiting notice hidden fails `testALeftEntrarIsShownOnlyOnceItsAnswerCannotSettleIt`; an answer that settles
  nothing fails `testAnAnswerThatSettlesItLeavesNothingToShow`; a left entry shown at once fails
  `testALeftEntrarIsShownOnlyOnceItsAnswerCannotSettleIt`, `testANewLaunchShowsWhatAnEarlierOneLeftWaiting` and
  `testEntendidoTakesWhatIsShownAndKeepsWhatStillWaits`; English months, an hour without its leading zero, or the time
  zone ignored each fail `testItWritesAMomentAsTheEmparejadoColumnDoes`.
- FincoCore at the third set: a page's dialog answered when any page goes fails
  `testAPageTakenAwayAnswersItsOpenDialogAsCancelledOnce` and `testANewerPagesDialogStaysWhenAnOlderPageGoes`; a tap
  that leaves the dialog open fails `testATapGivesTheOnlyAnswer`; a new dialog that leaves the earlier one unanswered
  fails `testADialogStillOpenIsAnsweredBeforeTheNextShows`; a dialog taken away with no answer fails those two, that
  one and `testLeavingTheAppAnswersWhicheverDialogIsOpen`; the zone's sign flipped, its minutes dropped, or UTC itself
  written as an offset each fail `testTheSameMomentOnTwoClocksNamesEachZone`.
- FincoCore at the fourth set: a tap answering whichever dialog is open fails
  `testALateTapOnADialogTheSamePageReplacedLeavesTheNewerOneWaiting`; a tap that leaves the dialog open fails that test
  and `testATapGivesTheOnlyAnswer`; a page's dialog answered when any page goes fails
  `testANewerPagesDialogStaysWhenAnOlderPageGoes` and `testAPageTakenAwayAnswersItsOpenDialogAsCancelledOnce`; a new
  dialog that leaves the earlier one unanswered fails `testADialogStillOpenIsAnsweredBeforeTheNextShows` and the late-tap
  test; a dialog taken away with no answer fails five tests.
- The journey's source, typechecked on Linux against signatures-only stand-ins of XCTest and XCUI: at daf047e it fails
  with 62 errors, each a call that awaits inside an assertion's autoclosure; at 9f649ae, 562a3f4, ee5ef80, 9191489 and
6128f9d it typechecks. The
  stand-ins prove only well-formed Swift against those signatures; the CI's build checks the real ones.
- The workflow's checks were run on invented inputs: the test-results reader passes one passed case and fails a skipped
  case and no case; the picture check, at 562a3f4, passes a full set built from the journey's own 38 screenshot names
  and names a missing screenshot and a missing app switcher picture.

Not falsified here: the journey (`ios/FincoUITests/JourneyTests.swift`) and the app's own code build only with Xcode,
so they run only on the CI's macOS runner, after the push. The test host's routes were run on Linux against the real
door: the redirected session check and the count of redirects received, the invented page, the refused and forwarded
«Salir», the count of «Entrar» the door answered, the door's answer to «Entrar» and to the session check held and
released (and reported undelivered when its client had gone), and one row revoked by id; at 562a3f4, a held «Salir»
that reaches the door only while its client waits, the statement uploads counted, each live row's «Emparejado» cell,
and the request to end the page's processes refused where no simulator runs; at 9191489, against stand-in processes on
Linux, the request to end the page's process ended only a web content process whose parent is this simulator's
`launchd_sim`, and refused another simulator's page, this simulator's other programs, a web content process under no
simulator and an id that is not a process's, leaving each of them running.

## green

- `node --test scripts/lib/aparatos-iphone.test.mjs => 5 pass, 0 fail @ 2908f9e`: the QR, the entry page's own form
  and the cookie the app reads, a well-formed code the door did not draw refused in its own words with no session,
  «Salir» closing the session with a 303 to the entry page, the door's refusals, and the Swift mirror.
- `node --test scripts/lib/iphone-cover.test.mjs => 5 pass, 0 fail @ 2908f9e`: invented 402 × 874 pictures, and one at
  three times that scale.
- FincoCore: 39 tests, 0 failures @ 2908f9e, with the stand-in above.
- The fast batch passed in the pre-commit hook of every code commit.

## note

- Every household, statement and Mac name here is invented (`maquina-sint.tail0000.ts.net`); no real data was opened.
- The app's own code and the journey on the iPhone simulator run only on the CI's macOS runner (`.github/workflows/ios.yml`),
  after the push; what only a real iPhone shows (the camera, Face ID with the passcode fallback, the Keychain on the
  device, a real tailnet) waits for the app on a device.
