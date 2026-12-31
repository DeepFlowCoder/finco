---
receipt: 0556
clauses: [SPEC-app-local§hogar]
code_sha: 0016c81 29377e3 8839567 37fb767 e883f09 e67c658 8242cab 15bdfe3 c580e2e 6f7ba3a cf4d7ee ab6499d 901c5b1 834effd d905a48 4ebf21d 76c5972 0939e0a da23663 079a6c6 e04dacc 016f2f5 26ac31f dfd142a 80d56a0 17a6394 33d3043 8eced12 8be902d 0659e45 1ae97ab 3d19bba
verifier: code
---

# 0556 — the iPhone app opens the household's phone door

The iPhone app (`ios/`, `docs/iphone.md`) and what it relies on from the phone door. FC-Entry 115 records its rules.
It has no `novedad`: the app reaches no one until it is published to testers, and that step carries its own line.

## red

Each falsifier below broke one guard on a private copy of the tree at 29377e3 and ran the tests that guard it. Each run
failed, and the unbroken copy passed: the contract 5 of 5, the cover judge 5 of 5, FincoCore 26 tests with no failure.
A second set, at 8242cab, broke the notice rules and the «Emparejado» time the same way; the unbroken copy passed
FincoCore 32 tests with no failure. A third set, at 834effd, broke the page's dialog and the notice's zone the same
way; the unbroken copy passed FincoCore 38 tests with no failure. A fourth set, at ca30e96, broke how a tap answers a
page's dialog; the unbroken copy passed FincoCore 39 tests with no failure. A fifth set, at 016f2f5, broke the app's
start page and the journey's judge of the cover; the unbroken copy passed the contract 5 of 5 and FincoCore 39 tests
with no failure. These five ran before the branch was last brought up to date with a newer `main`, at the commit named
here by its id after that update. A sixth set, at ed60f96, judged the journey's notice matcher and the test host's
switcher mark against the versions they replace. A seventh set, at 8eced12, ran the test build's switch for a
refused Keychain read, an eighth, at 8be902d, broke the read that switch refuses, a ninth, at 0659e45, judged
that step's check of the cover against the one it replaces, and a tenth, at 3d19bba, broke the judge of the app
switcher's pictures in both appearances and ran the simulator's Face ID ask. These are the only falsifiers this
receipt claims.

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
- At the fifth set: the contract's home page back on the board fails the QR test, whose door now ends an entry on «Tus
  tarjetas», and the mirror test; the Swift mirror's home back on the board alone fails the mirror test and
  `testTheDoorsAddresses`. The journey's judge of a pairing under the cover, built and run on Linux with seven
  invented records, accepts the order the journey expects and refuses a prompt after the cover rose again, a second
  prompt, a pairing that arrived uncovered, a prompt before its request waited, a request that waited with no pairing
  and no prompt at all; the check it replaces accepted the first two of those.
- At the sixth set: the journey's notice matcher, copied into a Linux harness and judged on lines FincoCore's
  `AparatosTime` writes, names the row whose door time is brought back from the household's day and refuses the same
  minute on another day, the door's time left on the household's day and another minute; the hour-and-minute matcher
  it replaces named the second and the third. The test host's switcher mark, run on Linux with a stand-in for the
  simulator's snapshots folder: at 0547a4b a picture saved before the mark counted, and with nothing newer an earlier
  white picture counted again; at ed60f96 nothing counted until a new picture was saved, which then did.
- At the seventh set: `TestMode.refusesThisRead`, built and run on Linux with a stand-in lock of the same shape as
  `OSAllocatedUnfairLock`, answers true, false, false to three reads with both launch arguments, and false to every
  read with either argument alone and in a build without `DEBUG`.
- At the eighth set: `Vault.swift` and `TestMode.swift`, built and run on Linux against stand-ins of the Keychain
  and LocalAuthentication that refuse a query that may not ask, and show a second prompt the person cancels for one
  that may: the first ask after a Face ID that passed notes `granted no-interaction:-25308`, the record the
  journey requires, the retry `granted no-interaction:0`, and a face that does not match `refused`. With the read's
  `interactionNotAllowed` removed, the first ask notes `granted interaction:-128` after a second prompt, which the
  journey refuses. The stand-ins say nothing of what iOS's Keychain returns; the journey reads that on the runner.
- At the ninth set: the refused-read step's judge of the cover, copied from the journey's source into a Linux harness
  with the step's wait, on records read as the app wrote them. It passes the one prompt whose lift comes after the
  lock's message, a prompt lifted before it and events before the launch's ask, and fails a second prompt after the
  first and a cover that never lifts. The check at 2edd216, cut where the test first read the count, failed the
  late lift and passed the second prompt.
- At the tenth set: against the cover judge's tests, the judge it replaces, which knows only the light cover, fails
  the dark cover's test; with no dark cover that test fails too; with the dark cover set to the dark appearance's
  secondary background it fails that test and the uniform-color test; with each pixel allowed either cover, white
  text on the dark cover passes and that test fails; with the appearance taken as the one the picture differs from
  most, four tests fail. The test host, run on Linux against the real door with stand-ins for the simulator's snapshots
  folder and `sips`: a light cover and a dark one, in either order, pass; a light cover alone passes after the
  20-second wait; a dark page beside a light cover, a dark cover alone, and a light page beside a dark cover or beside
  a light cover each fail. The host at 0ada22d, which judged only the newest picture, refused a light cover followed
  by a dark one, as the first run on the runner did, and passed a light page followed by a light cover.
  `Vault.swift` at 1ae97ab, built and run on Linux against the eighth set's stand-ins, with `evaluateAccessControl`
  refusing at once with code -1000 as the simulator did and `evaluatePolicy` answering as a simulated Face ID: the
  device branch notes `refused:-1000` for every ask; the simulator branch notes `granted no-interaction:-25308` on
  the first ask, the record the journey requires, `granted no-interaction:0` on the retry and `refused:-1` for a face
  that does not match.
- The journey's source, typechecked on Linux against signatures-only stand-ins of XCTest and XCUI: at 1f57d6a it fails
  with 62 errors, each a call that awaits inside an assertion's autoclosure; at 901c5b1, 834effd, 4ebf21d, 76c5972,
  0939e0a, da23663, e04dacc, 016f2f5, dfd142a, ed60f96, 8eced12, 8be902d and 0659e45 it typechecks.
  `ios/Finco/Vault.swift` at 17a6394, 8eced12, 8be902d and 1ae97ab, both branches at the last, typechecks against
  stand-ins of Security, LocalAuthentication and CoreFoundation the same way. The stand-ins prove only well-formed
  Swift against those signatures; the CI's build checks the real ones.
- The workflow's checks were run on invented inputs: the test-results reader passes one passed case and fails a skipped
  case and no case; the picture check, at 834effd, passes a full set built from the journey's own 38 screenshot names
  and names a missing screenshot and a missing app switcher picture. At da23663 the journey's 38 names, «07-cards»
  among them, are the workflow's list.

Not falsified here: the journey (`ios/FincoUITests/JourneyTests.swift`) and the app's own code build only with Xcode,
so they run only on the CI's macOS runner, after the push. The test host's routes were run on Linux against the real
door: the redirected session check and the count of redirects received, the invented page, the refused and forwarded
«Salir», the count of «Entrar» the door answered, the door's answer to «Entrar» and to the session check held and
released (and reported undelivered when its client had gone), and one row revoked by id; at 834effd, a held «Salir»
that reaches the door only while its client waits, the statement uploads counted, each live row's «Emparejado» cell,
and the request to end the page's processes refused where no simulator runs; at 76c5972, against stand-in processes on
Linux, the request to end the page's process ended only a web content process whose parent is this simulator's
`launchd_sim`, and refused another simulator's page, this simulator's other programs, a web content process under no
simulator and an id that is not a process's, leaving each of them running; at da23663, with the door on the household's
own day, «Tus tarjetas» lists «Abrir el tablero», which the same reading on the clock's own day did not, the board it
opens offers «Mandar estado», and the live row keeps the time of day the clock gave it.

## green

- `node --test scripts/lib/aparatos-iphone.test.mjs => 5 pass, 0 fail @ 016f2f5`: the QR, the entry page's own form
  and the cookie the app reads, a well-formed code the door did not draw refused in its own words with no session,
  «Salir» closing the session with a 303 to the entry page, the door's refusals, and the Swift mirror.
- `node --test scripts/lib/iphone-cover.test.mjs => 6 pass, 0 fail @ 3d19bba`: invented 402 × 874 pictures, one at
  three times that scale, and the dark appearance's cover.
- FincoCore: 39 tests, 0 failures @ 016f2f5, with the stand-in above.
- The fast batch passed in the pre-commit hook of every code commit.

## note

- Every household, statement and Mac name here is invented (`maquina-sint.tail0000.ts.net`); no real data was opened.
- The app's own code and the journey on the iPhone simulator run only on the CI's macOS runner (`.github/workflows/ios.yml`),
  after the push; what only a real iPhone shows (the camera, Face ID with the passcode fallback, the Keychain on the
  device, a real tailnet) waits for the app on a device.
- The journey's first run on the runner, at 0ada22d, failed: every Face ID ask was refused at once with no prompt,
  and the newest app switcher picture was the dark one. The tenth set answers both.
