---
receipt: 0556
clauses: [SPEC-app-local§hogar]
code_sha: 6c00b3d ff420c2 d348edc 04cf52f 9bc9410 1f18448 bf5eab7 7aff852 39bfd16 7220658 da3a1c1 c103f8e 51a03bc 07d2694 91a750b e109ebb b055828 b8f3d90 0e25309 0b45b40 a99620b e12faf6 5102f67 b5be2a5 7f842e8 0dcecd7 c4e5e46 0801e28 9fffcaa 621df35 2a80612 20b86bb f58aae7 4a5207d 37dfb5f 95cd425 b64852c cb579db 73d998e 88ac6b1 e37e036 4cd42bd 72f7d5d 814a94e 4e7417e 762cb00 e7fe4c0 c819de6 c28a52f 71bc5ba 9a55059 90ffffe f276440 948bf19 ffa11be 6513e01 8a2cba2 000f2c2 f73ce9d 3ba1370 0236458 9f38993 cdc2fea e837820 ce99bb9 8106478 b40117f 3da6539 837d2fd
verifier: code
---

# 0556 — the iPhone app opens the household's phone door

The iPhone app (`ios/`, `docs/iphone.md`) and what it relies on from the phone door. FC-Entry 155 records its rules.
It has no `novedad`: the app reaches no one until it is published to testers, and that step carries its own line.

## red

Each falsifier below broke one guard on a private copy of the tree at ff420c2 and ran the tests that guard it. Each run
failed, and the unbroken copy passed: the contract 5 of 5, the cover judge 5 of 5, FincoCore 26 tests with no failure.
A second set, at bf5eab7, broke the notice rules and the «Emparejado» time the same way; the unbroken copy passed
FincoCore 32 tests with no failure. A third set, at 07d2694, broke the page's dialog and the notice's zone the same
way; the unbroken copy passed FincoCore 38 tests with no failure. A fourth set, at 22734c2, broke how a tap answers a
page's dialog; the unbroken copy passed FincoCore 39 tests with no failure. A fifth set, at e12faf6, broke the app's
start page and the journey's judge of the cover; the unbroken copy passed the contract 5 of 5 and FincoCore 39 tests
with no failure. A sixth set, at 2127b8f, judged the journey's notice matcher and the test host's
switcher mark against the versions they replace. A seventh set, at 0801e28, ran the test build's switch for a
refused Keychain read, an eighth, at 9fffcaa, broke the read that switch refuses, a ninth, at 621df35, judged
that step's check of the cover against the one it replaces, a tenth, at 20b86bb, broke the judge of the app
switcher's pictures in both appearances and ran the simulator's Face ID ask, and an eleventh, at 4a5207d, wrote over a
switcher picture the host had judged and judged the journey's check of a refused Face ID. Every set here ran
before the branch was last brought up to date with a newer `main`; each commit is named here by its id after that
update. A twelfth, at 37dfb5f, ran the refused read against a Keychain that hands the item to any context, a
thirteenth, at 95cd425 and 57516e3, broke the context that read's query carries and the one `ask` hands that read,
a fourteenth, at 73d998e, sent the test host a page's fetch of the session check's path beside the app's check, and
a fifteenth, at e37e036, took each part of the test host's `/reset` out in turn, a sixteenth, at 4e7417e and
d55154a, had the door answer an «Entrar» only after `/reset`, and a seventeenth, at 71bc5ba and 9ffa426, gave the
first case listings of «Aparatos» it cannot read.
These are the only falsifiers this receipt claims.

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
  simulator's snapshots folder: at 4979ada a picture saved before the mark counted, and with nothing newer an earlier
  white picture counted again; at 2127b8f nothing counted until a new picture was saved, which then did.
- At the seventh set: `TestMode.refusesThisRead`, built and run on Linux with a stand-in lock of the same shape as
  `OSAllocatedUnfairLock`, answers true, false, false to three reads with both launch arguments, and false to every
  read with either argument alone and in a build without `DEBUG`.
- At the eighth set: `Vault.swift` and `TestMode.swift`, built and run on Linux against stand-ins of the Keychain
  and LocalAuthentication that refuse a query that may not ask, and show a second prompt the person cancels for one
  that may: the first ask after a Face ID that passed notes `granted no-interaction:-25308`, the record the
  journey required at 9fffcaa, the retry `granted no-interaction:0`, and a face that does not match `refused`. With
  the read's `interactionNotAllowed` removed, the first ask notes `granted interaction:-128` after a second prompt,
  which that journey refused. The stand-ins say nothing of what iOS's Keychain returns; that journey was to read it
  on the runner, where the simulator's Keychain returned the item instead (the twelfth set).
- At the ninth set: the refused-read step's judge of the cover, copied from the journey's source into a Linux harness
  with the step's wait, on records read as the app wrote them. It passes the one prompt whose lift comes after the
  lock's message, a prompt lifted before it and events before the launch's ask, and fails a second prompt after the
  first and a cover that never lifts. The check at 2d2a1a2, cut where the test first read the count, failed the
  late lift and passed the second prompt.
- At the tenth set: against the cover judge's tests, the judge it replaces, which knows only the light cover, fails
  the dark cover's test; with no dark cover that test fails too; with the dark cover set to the dark appearance's
  secondary background it fails that test and the uniform-color test; with each pixel allowed either cover, white
  text on the dark cover passes and that test fails; with the appearance taken as the one the picture differs from
  most, four tests fail. The test host, run on Linux against the real door with stand-ins for the simulator's snapshots
  folder and `sips`: a light cover and a dark one, in either order, pass; a light cover alone passes after the
  20-second wait; a dark page beside a light cover, a dark cover alone, and a light page beside a dark cover or beside
  a light cover each fail. The host at dc36725, which judged only the newest picture, refused a light cover followed
  by a dark one and passed a light page followed by a light cover. These pictures are the stand-in's: the first run
  on the runner showed one picture, the newest, black edge to edge. `Vault.swift` at 2a80612, built and run on Linux
  against the eighth set's stand-ins, with a stand-in `evaluateAccessControl` that refuses at once with code -1000,
  the code Apple's forums report for that call in the Simulator, and `evaluatePolicy` answering as a simulated Face
  ID: the device branch notes `refused:-1000` for every ask; the simulator branch notes
  `granted no-interaction:-25308` on the first ask, the record the journey then required, `granted no-interaction:0` on
  the retry and `refused:-1` for a face that does not match.
- Eleventh set. The test host, on Linux with the same stand-ins, judged a light cover and then found a dark page
  written over it at the same path two seconds later: at f58aae7 it keeps `switcher-1.png` byte for byte the light
  cover it judged and `switcher-1-2.png` the dark page; at 20b86bb it keeps the dark page as `switcher-1.png` while
  reporting that picture light and covered. At f58aae7 the tenth set's eight cases answer as they did at 20b86bb. The
  journey's check of a refused Face ID (`refusedFaceFault`), cut from the source at 4a5207d and run on Linux, passes
  `refused:-1` and `refused:-2` and fails an empty record, `refused` with no code, `refused:-1000`, `refused:-6`,
  `refused:-4`, `granted no-interaction:0` and a read after `refused:-2`; with any refusal allowed, the first four
  of those refusals pass. The check that nothing has answered before the face reads the record that
  `AppModel.authenticate` fills when it draws the refusal, which the runner's `04-locked-while-pairing` already
  showed.
- Twelfth set. `Vault.swift` at c8b01e3 and at 37dfb5f, simulator branch, built and run on Linux against the eighth
  set's stand-ins and against a stand-in Keychain that hands the item to any context, as the runner's simulator did.
  At c8b01e3 the first ask after a Face ID that passed opens the item with that Keychain and notes
  `granted no-interaction:0`, the runner's record, which the journey refuses. At 37dfb5f it stays locked with either
  Keychain and notes `granted stand-in:-25308`, the record the journey required at 37dfb5f, and the retry notes
  `granted no-interaction:0`; without `-FincoUITestKeychainReadRefused`, the first ask opens the item and the journey
  refuses it. The refusal there is a status the test build injects, not one a Keychain returned.
- Thirteenth set. `Vault.swift`'s simulator branch at 8be6fef and at 95cd425, built and run on Linux against the
  twelfth set's Keychain that hands the item to any context, and judged by the two records the refused-read step
  expects, read from `JourneyTests.swift` at the same revision. Unbroken, both pass. With the context left out of the
  read's query, or a fresh context forbidding interaction in its place, the copy at 8be6fef still passes both records
  (`granted stand-in:-25308`, `granted no-interaction:0`); at 95cd425 both records fail, noting `no-context` or
  `other-context` before the injected status and before the Keychain's `0`. With the read's `interactionNotAllowed`
  removed, both records fail at 95cd425 (`interaction:injected:-25308`, `interaction:0`), where at 8be6fef only the
  retry's did. The records compare the query's context with the one the read was handed, so they cannot see which
  context Face ID answered. At 57516e3, whose code is 95cd425's, the harness adds a check of its own, which the
  journey does not make: its stand-in Face ID keeps each context it answered, and a probe put at the read's query
  keeps the context the query carries. Unbroken, both asks query the context Face ID answered. With `ask` handing the
  read a fresh context in place of that one, both records still pass (`granted no-interaction:injected:-25308`,
  `granted no-interaction:0`) and that check fails on both asks; it fails too with no context or another context in
  the query, and holds with a context that may ask, which the records refuse.
- Fourteenth set. The test host at 73d998e and at 162a4ee, run on Linux against the real door with `xcrun` stubbed,
  each got one GET of the manifest with the app's CFNetwork user agent and one with WebKit's. At 73d998e the app's
  request counts as one session check and the page's fetch as one of the pages' own; with a hold set, the page's fetch
  is answered at once and the app's request waits until its release, which reports it delivered; in the lab only the
  app's request is redirected. At 162a4ee the page's fetch counts as a session check, the hold catches it in place of
  the app's request, whose release then reports nothing delivered, and the lab redirects it too.
- Fifteenth set. The test host at e37e036, on a copy of the tree run on Linux against the real door with `xcrun`
  stubbed, was left as a failed case may leave it: a session check held, «Entrar» set to be held, «Salir» set to be
  refused, the invented page on and the door stopped. With `/reset` whole, the held check ended at once with no
  answer, and afterwards the door answered the session check, «Tus tarjetas», «Salir» and «Entrar» itself (403 without
  a session), with nothing redirected, refused or held; a request left hanging also ended at once, and after a refusal
  the door answered again. With the ending of held requests taken out, the held check and the hanging request ran to
  their own 30-second limit; with the door's start taken out, every request got 502; with the switches kept, the check
  was redirected, «Tus tarjetas» was the invented page, «Salir» was refused and «Entrar» was held.
- Sixteenth set. The test host at 4e7417e and at d55154a, run on Linux against the real door with `xcrun` stubbed,
  with the door, its own child, paused so that its answer to an «Entrar» sent while a hold was set came only after
  `/reset`. At 4e7417e that answer ended at once unanswered, nothing was held afterwards, and a new «Entrar» was held
  and its answer, the door's own 403, reached its client on release. At d55154a the late answer was held: its client
  waited until its own limit, and the test host reported an answer held before the new «Entrar» was sent.
- Seventeenth set. `devices()` and the first case's start up to its new-install check, cut unchanged from the journey
  at 71bc5ba and at 9ffa426 and run on Linux against a stand-in of the test host's control client. At 71bc5ba a
  listing with an empty list of rows goes on to ask for a pairing, one with a row fails the case and pairs nothing,
  and each of five listings it cannot read (no rows, rows as text, as null, as one row outside a list, or a list
  holding a number) stops the case with an error before it pairs. At 9ffa426 each of those five went on to ask for a
  pairing.
- The journey's source, typechecked on Linux against signatures-only stand-ins of XCTest and XCUI: at 4b84608 it fails
  with 62 errors, each a call that awaits inside an assertion's autoclosure; at 51a03bc, 07d2694, e109ebb, b055828,
  b8f3d90, 0e25309, a99620b, e12faf6, b5be2a5, 2127b8f, 0801e28, 9fffcaa, 621df35, 4a5207d, 37dfb5f, 95cd425, 57516e3,
  cb579db, 4cd42bd, 762cb00, e7fe4c0, c28a52f and 9a55059 it typechecks. `ios/Finco/Vault.swift` at 0dcecd7, 0801e28,
  9fffcaa, 2a80612, 37dfb5f, 95cd425 and 57516e3, both branches at the last four, typechecks against stand-ins of
  Security, LocalAuthentication and CoreFoundation the same way. The stand-ins prove only well-formed Swift against
  those signatures; the CI's build checks the real ones.
- The workflow's checks were run on invented inputs: the test-results reader passes one passed case and fails a skipped
  case and no case; the picture check, at 07d2694, passes a full set built from the journey's own 38 screenshot names
  and names a missing screenshot and a missing app switcher picture. At 0e25309 the journey's 38 names, «07-cards»
  among them, are the workflow's list. At 72f7d5d the check of the journey's fourteen cases passes all fourteen
  passed in the order of their names, and fails one skipped, one failed, one missing, two swapped, the old single case
  and no case.

Not falsified here: the journey (`ios/FincoUITests/JourneyTests.swift`) and the app's own code build only with Xcode,
so they run only on the CI's macOS runner, after the push. The test host's routes were run on Linux against the real
door: the redirected session check and the count of redirects received, the invented page, the refused and forwarded
«Salir», the count of «Entrar» the door answered, the door's answer to «Entrar» and to the session check held and
released (and reported undelivered when its client had gone), and one row revoked by id; at 07d2694, a held «Salir»
that reaches the door only while its client waits, the statement uploads counted, each live row's «Emparejado» cell,
and the request to end the page's processes refused where no simulator runs; at b055828, against stand-in processes on
Linux, the request to end the page's process ended only a web content process whose parent is this simulator's
`launchd_sim`, and refused another simulator's page, this simulator's other programs, a web content process under no
simulator and an id that is not a process's, leaving each of them running; at 0e25309, with the door on the household's
own day, «Tus tarjetas» lists «Abrir el tablero», which the same reading on the clock's own day did not, the board it
opens offers «Mandar estado», and the live row keeps the time of day the clock gave it.

## green

- `node --test scripts/lib/aparatos-iphone.test.mjs => 5 pass, 0 fail @ e12faf6`: the QR, the entry page's own form
  and the cookie the app reads, a well-formed code the door did not draw refused in its own words with no session,
  «Salir» closing the session with a 303 to the entry page, the door's refusals, and the Swift mirror.
- `node --test scripts/lib/iphone-cover.test.mjs => 6 pass, 0 fail @ 20b86bb`: invented 402 × 874 pictures, one at
  three times that scale, and the dark appearance's cover.
- FincoCore: 39 tests, 0 failures @ e12faf6, with the stand-in above.
- The fast batch passed in the pre-commit hook of every code commit.

## note

- Every household, statement and Mac name here is invented (`maquina-sint.tail0000.ts.net`); no real data was opened.
- The app's own code and the journey on the iPhone simulator run only on the CI's macOS runner (`.github/workflows/ios.yml`),
  after the push; what only a real iPhone shows (the camera, Face ID with the passcode fallback, the Keychain on the
  device, a real tailnet) waits for the app on a device.
- The journey's first run on the runner was at 0ada22d, the pushed head that bringing the branch up to date with a
  newer `main` rewrote, now dc36725. It failed: the test build, which noted no error code then, recorded every Face ID
  answer as `refused`; its `04-locked-while-pairing`, taken before any face was sent, already showed «No se pudo
  confirmar que eres tú.» with no system prompt; and the newest app switcher picture, the only one judged, was black
  edge to edge. That the Simulator does not support `evaluateAccessControl` is what Apple's forums report, not
  something the run showed. The tenth and eleventh sets answer both failures.
- The second run on the runner, at c8b01e3, passed pairing by the QR's text, the failed and cancelled Face ID and a
  new start, then failed the refused read: the simulator's Keychain handed the kept item to a context no Face ID
  answer had opened, the record read `granted no-interaction:0`, and «Tus tarjetas» opened where the lock's message
  was expected. The journey then ended without running its later steps, and the log does not say why. The twelfth
  and thirteenth sets answer the failure with a status the test build injects and a record of the context the read's
  query carries. What an iPhone's Keychain returns for that read no check of this change observes.
- The third run on the runner, at 162a4ee, passed the refused read's lock and its injected record, the three ways «Tu
  Mac no contesta» shows and both trips to the app switcher, and failed three checks of the journey's own. After its
  one post of the face that does not match, `05-face-not-matched` shows the prompt still scanning, with no «Cancelar»,
  where at c8b01e3 the same single post was answered; the likely cause is that the face was posted before the prompt
  listened, which the screenshot cannot show, since it does not say when Face ID began to listen. The retry that
  opened «Tus tarjetas» after the refused read raised the stand-in's count of session checks by two for its one, and
  that count did not record who sent each request. The fourteenth set shows that the stand-in then counted a page's
  own fetch of the manifest, the check's path, as a check, the likely second; it shows how the test host classified
  those two kinds of request, not who sent each one in that run. And «Ver todas en lista» lay under the message box
  that `main` added to the bottom of «Tus tarjetas» while this branch was open, so the tap had no point to land on.
  b64852c posts the face again until the prompt answers, cb579db scrolls the link into view first and 73d998e counts
  only the app's own request. The journey again ended at its next await after a failure, as at c8b01e3, and the last
  60 lines of the log do not say why; 88ac6b1 keeps the `xcodebuild` log in the run's artifact, and c819de6 adds its
  error stream to it.
- After the third run the journey was split into fourteen cases (e37e036, 4cd42bd, 72f7d5d and 814a94e). In both
  failed runs XCTest ended the one test method at its next await after a failure, so a failure hid every later step.
  Each case now resets the test host and reaches its own start through the app, so a failure ends only its own case.
  Every check of a step stays; those that read «Aparatos» compare only the rows opened since the case started, and the
  case for a revoked app now pairs again itself.
- A review of the split found three gaps, which 4e7417e, 762cb00 and e7fe4c0 close: an answer to «Entrar» still on its
  way at a reset could be held for the next case (the sixteenth set); pairing again in a launch that had already asked
  Face ID waited for a count of one, which the earlier ask already met, so each wait now counts from before the entry,
  and the revoked case starts the app again before pairing to see that nothing asks Face ID; and the first case made
  its own clean start when the install was not new, where it now fails and pairs nothing. A second review found that
  the first case still read a listing it could not read as no rows, and 71bc5ba makes it fail.
- The fourth run on the runner, at d90d553, the split journey's first, passed thirteen of its fourteen cases, after
  FincoCore's 39 tests and the test build. `test06ADoorLinkAndItsFileField` failed: back from the app switcher, where
  the trip with the file picker open was judged covered, the picker was gone, and the file field tapped again opened
  none for over a minute (`no-file-in-picker`: the field reads no files selected, with nothing over the page). Leaving
  the app dismissed everything a page had presented, the picker with the rest. That WebKit's field opens no other
  picker after one closed from outside is a reading of WebKit's behavior, which the run shows only as the dead field.
  90ffffe keeps the picker open while the app is away and closes it when the lock after five minutes takes the page; no
  case opens the picker before a five-minute absence, so no run shows that close.
- The fifth run on the runner, at 24aa073, passed ten of its fourteen cases after FincoCore's 39 tests and the test
  build. The PDF picked with the file picker kept open across the trip to the app switcher reached the door's tray
  (`16-statement-sent`). Four cases failed, each in the journey's own code or the test build's record:
  `test06ADoorLinkAndItsFileField` could not read the page's process as a number, since an interpolated `Text` drew it
  for the locale (27,936 under es_MX), and ffa11be draws every count as plain digits;
  `test11AnEntrarLeftBeforeItsAnswer` waited for one more lift than it had counted, since pulling Notification Center
  down handed the app back for an instant (the record reads `raise lift raise paired deferred deferred lift ask raise
  lift`, which its judge passed), and 6513e01 reads coming back from a mark taken as the app leaves;
  `test01PairWithTheQR` got -1000 from Face ID with no «Cancelar», its face posted two seconds after «Entrar» while
  `04-locked-while-pairing` shows the lock screen with no prompt, where the passing run's shows the prompt, and 8a2cba2
  posts the face once the record shows the prompt's cover after the ask; and in `test08SigningOutAndPairingByCode` a
  tap on «Abrir la entrada», just above the keyboard, changed nothing, with the code still in its field and no message,
  a cause the run does not name, and 000f2c2 puts the keyboard away with Return before that tap. After that case's next
  tap found nothing, XCTest ended it while its body still ran, and the runner restarted before the next case, which
  passed.
- The sixth run on the runner, at bff2508, passed thirteen of its fourteen cases after FincoCore's 39 tests and the test
  build, among them the file picker's PDF reaching the door's tray and all four trips to the app switcher covered.
  `test01PairWithTheQR` failed its three checks right after «Entrar»: Face ID was asked about 66 seconds after the tap,
  past the case's 30-second bound; `04-locked-while-pairing`, taken after, shows the lock screen, and the rest of the
  case passed. The app's code was the fifth run's, where the same step took about 2 seconds, and the later cases of this
  run reached Face ID from «Entrar» in seconds. The slowness came before the app's own pairing step: the entry page took
  23 seconds to show its «Entrar», where the fifth run's took 6, and while that page was on screen each read of the app
  took up to 31 seconds, and at most about 3 once it left. f73ce9d gives the waits on the entry page and on the door's
  answer to «Entrar» in the steps that pair one bound of 120 seconds, and 3ba1370 gives it to every other wait on that
  page and that answer, from the stand-in seeing it to the notice and Face ID that follow; neither changes a check.
- The seventh run on the runner, at c2bb913, passed thirteen of its fourteen cases after FincoCore's 39 tests and the
  test build, among them `test10ASessionThisIPhoneCannotKeep` and `test11AnEntrarLeftBeforeItsAnswer` with the bounds
  of 3ba1370. In `test01PairWithTheQR` Face ID was asked about a second after «Entrar», no prompt came over the app in
  the 30 seconds the case waits for it, and the request ended with -1000 with no face posted; «Abrir con Face ID» then
  showed its prompt and a matching face opened «Tus tarjetas», and every later request of the run showed its prompt.
  The fifth run's -1000 came on the same request, the first since the simulator booted, so its early face is not shown
  to be the cause. 0236458 has the simulator answer one Face ID request, in a launch that pairs nothing, before that
  case asks its own, and 9f38993 keeps the simulator's log of its Face ID services in the run's artifact; neither
  changes a check.
- The eighth run on the runner, at 6faf736, ran no case: FincoCore's tests and the test build passed, and the test host
  ended before its control door answered because the door it starts had not printed that it listens within the host's
  30 seconds, its log empty. Nothing in the door had changed since the seventh run, where the whole start took a few
  seconds, and this runner's simulator boot took about 8 minutes, where the seventh's took under 5. cdc2fea gives the
  door 90 seconds, under the journey's 120-second wait on the control door, and logs how long the invented household
  and each door start took; e837820 ends the job's wait for the host once the host has exited; neither changes a check.
- The ninth run on the runner, at af2178b, passed thirteen of its fourteen cases; the test host had the invented
  household ready in about a second and its door started in under one. In `test08SigningOutAndPairingByCode` «Salir»
  closed the session at the door, which listed its row as revoked, but the app stayed on «Tus tarjetas» for the 30
  seconds the case waits. The app ended a pairing only on WebKit's notice that the session cookie left the page's
  store, and cancelled the door's redirect to its entry page without asking anything, so with no notice nothing ended;
  in the fifth, sixth and seventh runs the same step reached the pairing screen in about a second. ce99bb9 has the app
  ask the door whether the session lives when a page goes to the entry page, and end the pairing when the door says it
  is closed; the door contract test now pins that answer, and failed when the door's reason for a revoked session was
  replaced with one outside the app's list. 8106478 has `test08` start the app again with a test build switch that
  drops those notices, and sign out once more; b40117f has that last «Salir» check the pairing screen's words, as the
  first does.
- The run on the runner at b1e1d13 passed all fourteen cases after FincoCore's 39 tests and the test build. Its
  `28b-notices-after-a-restart`, at the largest text, shows the pairing screen's words through the open-session
  notices once that screen scrolled under them to reach «Abrir la entrada»: the notices were a yellow tint with nothing
  under it. The seventh run's shows the same. 3da6539 has `test10ASessionThisIPhoneCannotKeep` compare the notices'
  band before and after that scroll, and 837d2fd puts the system background under the tint.
- Each run on the runner is named by its head's id after the branch was last brought up to date with a newer `main`;
  the pull request's checks show the ids pushed then: f8ab969 for c8b01e3, 07fc213 for 162a4ee, 9697ce1 for d90d553,
  837c126 for 24aa073, 09b0a01 for bff2508, 8be48ed for c2bb913, fedcea7 for 6faf736 and 7d3787e for af2178b.
