---
receipt: 0556
clauses: [SPEC-app-local§hogar]
code_sha: f281ca7 d4181a2 46234b7 49c7e71 d2a6f21 354949f ee296be 0f24165 57684b5 6643c3c 91c7f90 f57e260 73556af 21dd5e7 067d398 492b356 702963f e87aa51 87babbc 38e6918 5ea83c3 978d5c9 96797b6 ea7c1af 12a26a5 e9efb08 562ac19 8a40b7d d8e62a1 72ba8e0 095a9f1 f26cd8e e7d4bcb 7bd83c9 d70f0fb efad969 9c939a8 8a32d00 2376a84 1e2ca40 ba60aab 4c04825 c234d11 b8d2e5a 53dc411 5237185 799b255 255c705 10457a6 7142944 4b2b726 33aa327 3ffed0d 2544c35 ff9deba 7bbb3dc ef31fe5 9de52db 46fd5b4 f7aa829 35febbc 3c91737 0ea7291 a9059b8 b13b6e3 da81561 6a169be 9a32229 7eeebf0 0a5232b 88a65f6 6fac252 f70090e 22b0271 c40a991
verifier: code
---

# 0556 — the iPhone app opens the household's phone door

The iPhone app (`ios/`, `docs/iphone.md`) and what it relies on from the phone door. FC-Entry 155 records its rules.
It has no `novedad`: the app reaches no one until it is published to testers, and that step carries its own line.

## red

Each falsifier below broke one guard on a private copy of the tree at d4181a2 and ran the tests that guard it. Each run
failed, and the unbroken copy passed: the contract 5 of 5, the cover judge 5 of 5, FincoCore 26 tests with no failure.
A second set, at ee296be, broke the notice rules and the «Emparejado» time the same way; the unbroken copy passed
FincoCore 32 tests with no failure. A third set, at 21dd5e7, broke the page's dialog and the notice's zone the same
way; the unbroken copy passed FincoCore 38 tests with no failure. A fourth set, at 4e0c66c, broke how a tap answers a
page's dialog; the unbroken copy passed FincoCore 39 tests with no failure. A fifth set, at 978d5c9, broke the app's
start page and the journey's judge of the cover; the unbroken copy passed the contract 5 of 5 and FincoCore 39 tests
with no failure. A sixth set, at 3d31a81, judged the journey's notice matcher and the test host's
switcher mark against the versions they replace. A seventh set, at 8a40b7d, ran the test build's switch for a
refused Keychain read, an eighth, at d8e62a1, broke the read that switch refuses, a ninth, at 72ba8e0, judged
that step's check of the cover against the one it replaces, a tenth, at f26cd8e, broke the judge of the app
switcher's pictures in both appearances and ran the simulator's Face ID ask, and an eleventh, at 7bd83c9, wrote over a
switcher picture the host had judged and judged the journey's check of a refused Face ID. Every set here ran
before the branch was last brought up to date with a newer `main`; each commit is named here by its id after that
update. A twelfth, at d70f0fb, ran the refused read against a Keychain that hands the item to any context, a
thirteenth, at efad969 and f041ccd, broke the context that read's query carries and the one `ask` hands that read,
a fourteenth, at 2376a84, sent the test host a page's fetch of the session check's path beside the app's check, and
a fifteenth, at ba60aab, took each part of the test host's `/reset` out in turn, a sixteenth, at 53dc411 and
5ceb7c4, had the door answer an «Entrar» only after `/reset`, and a seventeenth, at 7142944 and d3f9e28, gave the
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
  simulator's snapshots folder: at dbc7e61 a picture saved before the mark counted, and with nothing newer an earlier
  white picture counted again; at 3d31a81 nothing counted until a new picture was saved, which then did.
- At the seventh set: `TestMode.refusesThisRead`, built and run on Linux with a stand-in lock of the same shape as
  `OSAllocatedUnfairLock`, answers true, false, false to three reads with both launch arguments, and false to every
  read with either argument alone and in a build without `DEBUG`.
- At the eighth set: `Vault.swift` and `TestMode.swift`, built and run on Linux against stand-ins of the Keychain
  and LocalAuthentication that refuse a query that may not ask, and show a second prompt the person cancels for one
  that may: the first ask after a Face ID that passed notes `granted no-interaction:-25308`, the record the
  journey required at d8e62a1, the retry `granted no-interaction:0`, and a face that does not match `refused`. With
  the read's `interactionNotAllowed` removed, the first ask notes `granted interaction:-128` after a second prompt,
  which that journey refused. The stand-ins say nothing of what iOS's Keychain returns; that journey was to read it
  on the runner, where the simulator's Keychain returned the item instead (the twelfth set).
- At the ninth set: the refused-read step's judge of the cover, copied from the journey's source into a Linux harness
  with the step's wait, on records read as the app wrote them. It passes the one prompt whose lift comes after the
  lock's message, a prompt lifted before it and events before the launch's ask, and fails a second prompt after the
  first and a cover that never lifts. The check at 3b53b45, cut where the test first read the count, failed the
  late lift and passed the second prompt.
- At the tenth set: against the cover judge's tests, the judge it replaces, which knows only the light cover, fails
  the dark cover's test; with no dark cover that test fails too; with the dark cover set to the dark appearance's
  secondary background it fails that test and the uniform-color test; with each pixel allowed either cover, white
  text on the dark cover passes and that test fails; with the appearance taken as the one the picture differs from
  most, four tests fail. The test host, run on Linux against the real door with stand-ins for the simulator's snapshots
  folder and `sips`: a light cover and a dark one, in either order, pass; a light cover alone passes after the
  20-second wait; a dark page beside a light cover, a dark cover alone, and a light page beside a dark cover or beside
  a light cover each fail. The host at 8d45b27, which judged only the newest picture, refused a light cover followed
  by a dark one and passed a light page followed by a light cover. These pictures are the stand-in's: the first run
  on the runner showed one picture, the newest, black edge to edge. `Vault.swift` at 095a9f1, built and run on Linux
  against the eighth set's stand-ins, with a stand-in `evaluateAccessControl` that refuses at once with code -1000,
  the code Apple's forums report for that call in the Simulator, and `evaluatePolicy` answering as a simulated Face
  ID: the device branch notes `refused:-1000` for every ask; the simulator branch notes
  `granted no-interaction:-25308` on the first ask, the record the journey then required, `granted no-interaction:0` on
  the retry and `refused:-1` for a face that does not match.
- Eleventh set. The test host, on Linux with the same stand-ins, judged a light cover and then found a dark page
  written over it at the same path two seconds later: at e7d4bcb it keeps `switcher-1.png` byte for byte the light
  cover it judged and `switcher-1-2.png` the dark page; at f26cd8e it keeps the dark page as `switcher-1.png` while
  reporting that picture light and covered. At e7d4bcb the tenth set's eight cases answer as they did at f26cd8e. The
  journey's check of a refused Face ID (`refusedFaceFault`), cut from the source at 7bd83c9 and run on Linux, passes
  `refused:-1` and `refused:-2` and fails an empty record, `refused` with no code, `refused:-1000`, `refused:-6`,
  `refused:-4`, `granted no-interaction:0` and a read after `refused:-2`; with any refusal allowed, the first four
  of those refusals pass. The check that nothing has answered before the face reads the record that
  `AppModel.authenticate` fills when it draws the refusal, which the runner's `04-locked-while-pairing` already
  showed.
- Twelfth set. `Vault.swift` at c5c2408 and at d70f0fb, simulator branch, built and run on Linux against the eighth
  set's stand-ins and against a stand-in Keychain that hands the item to any context, as the runner's simulator did.
  At c5c2408 the first ask after a Face ID that passed opens the item with that Keychain and notes
  `granted no-interaction:0`, the runner's record, which the journey refuses. At d70f0fb it stays locked with either
  Keychain and notes `granted stand-in:-25308`, the record the journey required at d70f0fb, and the retry notes
  `granted no-interaction:0`; without `-FincoUITestKeychainReadRefused`, the first ask opens the item and the journey
  refuses it. The refusal there is a status the test build injects, not one a Keychain returned.
- Thirteenth set. `Vault.swift`'s simulator branch at 15d364d and at efad969, built and run on Linux against the
  twelfth set's Keychain that hands the item to any context, and judged by the two records the refused-read step
  expects, read from `JourneyTests.swift` at the same revision. Unbroken, both pass. With the context left out of the
  read's query, or a fresh context forbidding interaction in its place, the copy at 15d364d still passes both records
  (`granted stand-in:-25308`, `granted no-interaction:0`); at efad969 both records fail, noting `no-context` or
  `other-context` before the injected status and before the Keychain's `0`. With the read's `interactionNotAllowed`
  removed, both records fail at efad969 (`interaction:injected:-25308`, `interaction:0`), where at 15d364d only the
  retry's did. The records compare the query's context with the one the read was handed, so they cannot see which
  context Face ID answered. At f041ccd, whose code is efad969's, the harness adds a check of its own, which the
  journey does not make: its stand-in Face ID keeps each context it answered, and a probe put at the read's query
  keeps the context the query carries. Unbroken, both asks query the context Face ID answered. With `ask` handing the
  read a fresh context in place of that one, both records still pass (`granted no-interaction:injected:-25308`,
  `granted no-interaction:0`) and that check fails on both asks; it fails too with no context or another context in
  the query, and holds with a context that may ask, which the records refuse.
- Fourteenth set. The test host at 2376a84 and at 73f2c38, run on Linux against the real door with `xcrun` stubbed,
  each got one GET of the manifest with the app's CFNetwork user agent and one with WebKit's. At 2376a84 the app's
  request counts as one session check and the page's fetch as one of the pages' own; with a hold set, the page's fetch
  is answered at once and the app's request waits until its release, which reports it delivered; in the lab only the
  app's request is redirected. At 73f2c38 the page's fetch counts as a session check, the hold catches it in place of
  the app's request, whose release then reports nothing delivered, and the lab redirects it too.
- Fifteenth set. The test host at ba60aab, on a copy of the tree run on Linux against the real door with `xcrun`
  stubbed, was left as a failed case may leave it: a session check held, «Entrar» set to be held, «Salir» set to be
  refused, the invented page on and the door stopped. With `/reset` whole, the held check ended at once with no
  answer, and afterwards the door answered the session check, «Tus tarjetas», «Salir» and «Entrar» itself (403 without
  a session), with nothing redirected, refused or held; a request left hanging also ended at once, and after a refusal
  the door answered again. With the ending of held requests taken out, the held check and the hanging request ran to
  their own 30-second limit; with the door's start taken out, every request got 502; with the switches kept, the check
  was redirected, «Tus tarjetas» was the invented page, «Salir» was refused and «Entrar» was held.
- Sixteenth set. The test host at 53dc411 and at 5ceb7c4, run on Linux against the real door with `xcrun` stubbed,
  with the door, its own child, paused so that its answer to an «Entrar» sent while a hold was set came only after
  `/reset`. At 53dc411 that answer ended at once unanswered, nothing was held afterwards, and a new «Entrar» was held
  and its answer, the door's own 403, reached its client on release. At 5ceb7c4 the late answer was held: its client
  waited until its own limit, and the test host reported an answer held before the new «Entrar» was sent.
- Seventeenth set. `devices()` and the first case's start up to its new-install check, cut unchanged from the journey
  at 7142944 and at d3f9e28 and run on Linux against a stand-in of the test host's control client. At 7142944 a
  listing with an empty list of rows goes on to ask for a pairing, one with a row fails the case and pairs nothing,
  and each of five listings it cannot read (no rows, rows as text, as null, as one row outside a list, or a list
  holding a number) stops the case with an error before it pairs. At d3f9e28 each of those five went on to ask for a
  pairing.
- The journey's source, typechecked on Linux against signatures-only stand-ins of XCTest and XCUI: at dce283a it fails
  with 62 errors, each a call that awaits inside an assertion's autoclosure; at 73556af, 21dd5e7, 492b356, 702963f,
  e87aa51, 87babbc, 5ea83c3, 978d5c9, ea7c1af, 3d31a81, 8a40b7d, d8e62a1, 72ba8e0, 7bd83c9, d70f0fb, efad969, f041ccd,
  8a32d00, 4c04825, 5237185, 799b255, 10457a6 and 4b2b726 it typechecks. `ios/Finco/Vault.swift` at e9efb08, 8a40b7d,
  d8e62a1, 095a9f1, d70f0fb, efad969 and f041ccd, both branches at the last four, typechecks against stand-ins of
  Security, LocalAuthentication and CoreFoundation the same way. The stand-ins prove only well-formed Swift against
  those signatures; the CI's build checks the real ones.
- The workflow's checks were run on invented inputs: the test-results reader passes one passed case and fails a skipped
  case and no case; the picture check, at 21dd5e7, passes a full set built from the journey's own 38 screenshot names
  and names a missing screenshot and a missing app switcher picture. At 87babbc the journey's 38 names, «07-cards»
  among them, are the workflow's list. At c234d11 the check of the journey's fourteen cases passes all fourteen
  passed in the order of their names, and fails one skipped, one failed, one missing, two swapped, the old single case
  and no case.

Not falsified here: the journey (`ios/FincoUITests/JourneyTests.swift`) and the app's own code build only with Xcode,
so they run only on the CI's macOS runner, after the push. The test host's routes were run on Linux against the real
door: the redirected session check and the count of redirects received, the invented page, the refused and forwarded
«Salir», the count of «Entrar» the door answered, the door's answer to «Entrar» and to the session check held and
released (and reported undelivered when its client had gone), and one row revoked by id; at 21dd5e7, a held «Salir»
that reaches the door only while its client waits, the statement uploads counted, each live row's «Emparejado» cell,
and the request to end the page's processes refused where no simulator runs; at 702963f, against stand-in processes on
Linux, the request to end the page's process ended only a web content process whose parent is this simulator's
`launchd_sim`, and refused another simulator's page, this simulator's other programs, a web content process under no
simulator and an id that is not a process's, leaving each of them running; at 87babbc, with the door on the household's
own day, «Tus tarjetas» lists «Abrir el tablero», which the same reading on the clock's own day did not, the board it
opens offers «Mandar estado», and the live row keeps the time of day the clock gave it.

## green

- `node --test scripts/lib/aparatos-iphone.test.mjs => 5 pass, 0 fail @ 978d5c9`: the QR, the entry page's own form
  and the cookie the app reads, a well-formed code the door did not draw refused in its own words with no session,
  «Salir» closing the session with a 303 to the entry page, the door's refusals, and the Swift mirror.
- `node --test scripts/lib/iphone-cover.test.mjs => 6 pass, 0 fail @ f26cd8e`: invented 402 × 874 pictures, one at
  three times that scale, and the dark appearance's cover.
- FincoCore: 39 tests, 0 failures @ 978d5c9, with the stand-in above.
- The fast batch passed in the pre-commit hook of every code commit.

## note

- Every household, statement and Mac name here is invented (`maquina-sint.tail0000.ts.net`); no real data was opened.
- The app's own code and the journey on the iPhone simulator run only on the CI's macOS runner (`.github/workflows/ios.yml`),
  after the push; what only a real iPhone shows (the camera, Face ID with the passcode fallback, the Keychain on the
  device, a real tailnet) waits for the app on a device.
- The journey's first run on the runner was at 0ada22d, the pushed head that bringing the branch up to date with a
  newer `main` rewrote, now 8d45b27. It failed: the test build, which noted no error code then, recorded every Face ID
  answer as `refused`; its `04-locked-while-pairing`, taken before any face was sent, already showed «No se pudo
  confirmar que eres tú.» with no system prompt; and the newest app switcher picture, the only one judged, was black
  edge to edge. That the Simulator does not support `evaluateAccessControl` is what Apple's forums report, not
  something the run showed. The tenth and eleventh sets answer both failures.
- The second run on the runner, at c5c2408, passed pairing by the QR's text, the failed and cancelled Face ID and a
  new start, then failed the refused read: the simulator's Keychain handed the kept item to a context no Face ID
  answer had opened, the record read `granted no-interaction:0`, and «Tus tarjetas» opened where the lock's message
  was expected. The journey then ended without running its later steps, and the log does not say why. The twelfth
  and thirteenth sets answer the failure with a status the test build injects and a record of the context the read's
  query carries. What an iPhone's Keychain returns for that read no check of this change observes.
- The third run on the runner, at 73f2c38, passed the refused read's lock and its injected record, the three ways «Tu
  Mac no contesta» shows and both trips to the app switcher, and failed three checks of the journey's own. After its
  one post of the face that does not match, `05-face-not-matched` shows the prompt still scanning, with no «Cancelar»,
  where at c5c2408 the same single post was answered; the likely cause is that the face was posted before the prompt
  listened, which the screenshot cannot show, since it does not say when Face ID began to listen. The retry that
  opened «Tus tarjetas» after the refused read raised the stand-in's count of session checks by two for its one, and
  that count did not record who sent each request. The fourteenth set shows that the stand-in then counted a page's
  own fetch of the manifest, the check's path, as a check, the likely second; it shows how the test host classified
  those two kinds of request, not who sent each one in that run. And «Ver todas en lista» lay under the message box
  that `main` added to the bottom of «Tus tarjetas» while this branch was open, so the tap had no point to land on.
  9c939a8 posts the face again until the prompt answers, 8a32d00 scrolls the link into view first and 2376a84 counts
  only the app's own request. The journey again ended at its next await after a failure, as at c5c2408, and the last
  60 lines of the log do not say why; 1e2ca40 keeps the `xcodebuild` log in the run's artifact, and 255c705 adds its
  error stream to it.
- After the third run the journey was split into fourteen cases (ba60aab, 4c04825, c234d11 and b8d2e5a). In both
  failed runs XCTest ended the one test method at its next await after a failure, so a failure hid every later step.
  Each case now resets the test host and reaches its own start through the app, so a failure ends only its own case.
  Every check of a step stays; those that read «Aparatos» compare only the rows opened since the case started, and the
  case for a revoked app now pairs again itself.
- A review of the split found three gaps, which 53dc411, 5237185 and 799b255 close: an answer to «Entrar» still on its
  way at a reset could be held for the next case (the sixteenth set); pairing again in a launch that had already asked
  Face ID waited for a count of one, which the earlier ask already met, so each wait now counts from before the entry,
  and the revoked case starts the app again before pairing to see that nothing asks Face ID; and the first case made
  its own clean start when the install was not new, where it now fails and pairs nothing. A second review found that
  the first case still read a listing it could not read as no rows, and 7142944 makes it fail.
- The fourth run on the runner, at 067f960, the split journey's first, passed thirteen of its fourteen cases, after
  FincoCore's 39 tests and the test build. `test06ADoorLinkAndItsFileField` failed: back from the app switcher, where
  the trip with the file picker open was judged covered, the picker was gone, and the file field tapped again opened
  none for over a minute (`no-file-in-picker`: the field reads no files selected, with nothing over the page). Leaving
  the app dismissed everything a page had presented, the picker with the rest. That WebKit's field opens no other
  picker after one closed from outside is a reading of WebKit's behavior, which the run shows only as the dead field.
  33aa327 keeps the picker open while the app is away and closes it when the lock after five minutes takes the page; no
  case opens the picker before a five-minute absence, so no run shows that close.
- The fifth run on the runner, at 5fafc75, passed ten of its fourteen cases after FincoCore's 39 tests and the test
  build. The PDF picked with the file picker kept open across the trip to the app switcher reached the door's tray
  (`16-statement-sent`). Four cases failed, each in the journey's own code or the test build's record:
  `test06ADoorLinkAndItsFileField` could not read the page's process as a number, since an interpolated `Text` drew it
  for the locale (27,936 under es_MX), and ff9deba draws every count as plain digits;
  `test11AnEntrarLeftBeforeItsAnswer` waited for one more lift than it had counted, since pulling Notification Center
  down handed the app back for an instant (the record reads `raise lift raise paired deferred deferred lift ask raise
  lift`, which its judge passed), and 7bbb3dc reads coming back from a mark taken as the app leaves;
  `test01PairWithTheQR` got -1000 from Face ID with no «Cancelar», its face posted two seconds after «Entrar» while
  `04-locked-while-pairing` shows the lock screen with no prompt, where the passing run's shows the prompt, and ef31fe5
  posts the face once the record shows the prompt's cover after the ask; and in `test08SigningOutAndPairingByCode` a
  tap on «Abrir la entrada», just above the keyboard, changed nothing, with the code still in its field and no message,
  a cause the run does not name, and 9de52db puts the keyboard away with Return before that tap. After that case's next
  tap found nothing, XCTest ended it while its body still ran, and the runner restarted before the next case, which
  passed.
- The sixth run on the runner, at 0aa01a1, passed thirteen of its fourteen cases after FincoCore's 39 tests and the test
  build, among them the file picker's PDF reaching the door's tray and all four trips to the app switcher covered.
  `test01PairWithTheQR` failed its three checks right after «Entrar»: Face ID was asked about 66 seconds after the tap,
  past the case's 30-second bound; `04-locked-while-pairing`, taken after, shows the lock screen, and the rest of the
  case passed. The app's code was the fifth run's, where the same step took about 2 seconds, and the later cases of this
  run reached Face ID from «Entrar» in seconds. The slowness came before the app's own pairing step: the entry page took
  23 seconds to show its «Entrar», where the fifth run's took 6, and while that page was on screen each read of the app
  took up to 31 seconds, and at most about 3 once it left. 46fd5b4 gives the waits on the entry page and on the door's
  answer to «Entrar» in the steps that pair one bound of 120 seconds, and f7aa829 gives it to every other wait on that
  page and that answer, from the stand-in seeing it to the notice and Face ID that follow; neither changes a check.
- The seventh run on the runner, at 01b5b4b, passed thirteen of its fourteen cases after FincoCore's 39 tests and the
  test build, among them `test10ASessionThisIPhoneCannotKeep` and `test11AnEntrarLeftBeforeItsAnswer` with the bounds
  of f7aa829. In `test01PairWithTheQR` Face ID was asked about a second after «Entrar», no prompt came over the app in
  the 30 seconds the case waits for it, and the request ended with -1000 with no face posted; «Abrir con Face ID» then
  showed its prompt and a matching face opened «Tus tarjetas», and every later request of the run showed its prompt.
  The fifth run's -1000 came on the same request, the first since the simulator booted, so its early face is not shown
  to be the cause. 35febbc has the simulator answer one Face ID request, in a launch that pairs nothing, before that
  case asks its own, and 3c91737 keeps the simulator's log of its Face ID services in the run's artifact; neither
  changes a check.
- The eighth run on the runner, at b79320b, ran no case: FincoCore's tests and the test build passed, and the test host
  ended before its control door answered because the door it starts had not printed that it listens within the host's
  30 seconds, its log empty. Nothing in the door had changed since the seventh run, where the whole start took a few
  seconds, and this runner's simulator boot took about 8 minutes, where the seventh's took under 5. 0ea7291 gives the
  door 90 seconds, under the journey's 120-second wait on the control door, and logs how long the invented household
  and each door start took; a9059b8 ends the job's wait for the host once the host has exited; neither changes a check.
- The ninth run on the runner, at 0d67833, passed thirteen of its fourteen cases; the test host had the invented
  household ready in about a second and its door started in under one. In `test08SigningOutAndPairingByCode` «Salir»
  closed the session at the door, which listed its row as revoked, but the app stayed on «Tus tarjetas» for the 30
  seconds the case waits. The app ended a pairing only on WebKit's notice that the session cookie left the page's
  store, and cancelled the door's redirect to its entry page without asking anything, so with no notice nothing ended;
  in the fifth, sixth and seventh runs the same step reached the pairing screen in about a second. b13b6e3 has the app
  ask the door whether the session lives when a page goes to the entry page, and end the pairing when the door says it
  is closed; the door contract test now pins that answer, and failed when the door's reason for a revoked session was
  replaced with one outside the app's list. da81561 has `test08` start the app again with a test build switch that
  drops those notices, and sign out once more; 6a169be has that last «Salir» check the pairing screen's words, as the
  first does.
- The run on the runner at 6493fa8 passed all fourteen cases after FincoCore's 39 tests and the test build. Its
  `28b-notices-after-a-restart`, at the largest text, shows the pairing screen's words through the open-session
  notices once that screen scrolled under them to reach «Abrir la entrada»: the notices were a yellow tint with nothing
  under it. The seventh run's shows the same. 9a32229 has `test10ASessionThisIPhoneCannotKeep` compare the notices'
  band before and after that scroll, and 7eeebf0 puts the system background under the tint.
- An independent audit of the whole change by a second model found that a lock whose Keychain item no longer opens,
  as a new Face ID enrolment may leave it, had no way out: its only control was «Abrir con Face ID», and the item
  may outlive deleting the app. 0a5232b has `test03AReadRefusedAfterFaceID` expect «Emparejar este iPhone otra
  vez» on the refused lock, and not on the lock Face ID is asked over, and 88a65f6 adds it. The same audit found that
  the guide gave every unanswered load 15 seconds, which holds only for the loads the app starts.
- A cancelled Face ID leaves that same lock, when «Abrir con Face ID» would still open the pairing, so 6fac252 has the
  case expect a note above the button that says it forgets the pairing on this iPhone, needs a new code and does not
  close the session at the Mac, and 22b0271 adds it. f70090e has the workflow require `08c-lock-offers-pairing-again`
  once the journey passes.
- The run on the runner at bc259bb, the journey and workflow as they are here with the opaque notices and the lock's
  «Emparejar este iPhone otra vez» and its note taken out, failed where those checks stand. In
  `test10ASessionThisIPhoneCannotKeep` the notices' band kept its size while the pairing screen scrolled under it, and
  348901 of its pixels changed; in `test03AReadRefusedAfterFaceID` the refused lock showed neither the button nor its
  note, and the case's later steps failed too, since XCTest dispatched no more events after the missing note. The same
  run failed `test02EveryStartAsksFaceID`, which neither change touches: after Face ID and a granted read the door's
  page answered nothing, and the app showed «Tu Mac no contesta» for the rest of the case's 90 seconds; the seven runs
  before it whose logs were kept passed that case. bc259bb is not on the branch and keeps the id it was pushed as.
- The run on the runner at 446f64c, with both fixes, passed `test02EveryStartAsksFaceID`,
  `test03AReadRefusedAfterFaceID` and `test10ASessionThisIPhoneCannotKeep` and failed only
  `test05AMacThatDoesNotAnswer`. After that case started, the door's page answered the journey's checks slowly for
  over a minute, one check in 29.5 seconds where the same check took under one in the run at bc259bb, and the tap on
  «Hechas» in that time started no load: the app's record of the page's process still named the page before, where a
  load that starts reads 0, and with the door stopped the page stayed as it was. The run at bc259bb had the same kind
  of stall, two checks of 24.5 and 25.9 seconds, before its `test02EveryStartAsksFaceID` failed; none of the seven
  passing runs before it had a check over 10.5 seconds. 6a2df12 has the journey tap a link of the door's page again while
  the page never began to follow it, at «Hechas», «Mandar estado», «Ver todas en lista» and «Abrir el tablero», and
  4d9d879 reads the page's process once, after its load finished, and again just before each new tap, so a load the
  first tap started during a slow check of the link is left to finish.
- Each run on the runner is named by its head's id after the branch was last brought up to date with a newer `main`;
  the pull request's checks show the ids pushed then: f8ab969 for c5c2408, 07fc213 for 73f2c38, 9697ce1 for 067f960,
  837c126 for 5fafc75, 09b0a01 for 0aa01a1, 8be48ed for 01b5b4b, fedcea7 for b79320b, 7d3787e for 0d67833
  and b1e1d13 for 6493fa8.
