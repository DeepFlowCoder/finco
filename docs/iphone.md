# finco's iPhone app

The iPhone app uses Face ID on the iPhone to unlock the session it keeps there; the Mac asks no Face ID. On the Mac,
finco checks that session before it serves the household's pages. It is a native shell around the phone door
(`onboarding-formulario.mjs --hogar`, the door that `ops/hogar.sh` and «Aparatos» turn on): the pages are the door's
own, and the app adds pairing, a session kept in the Keychain, the Face ID rules and native screens for a Mac that does
not answer and for a session that ended. The door, its session judge, its routes and its sessions do not change for it:
to the door the app is one more browser, listed in «Aparatos» and revoked there.

- Code: `ios/`, a SwiftUI app for iOS 18 or later, bundle id `io.github.deepflowcoder.finco`, iPhone only. The pure
  logic (pairing, links, the session probe, the outage rules, the away clock) is the `FincoCore` Swift package in
  `ios/FincoCore`, with its XCTest tests. No third-party package, no analytics, no host but the paired door; the «Gasto» key goes only to the door it was paired with (a line never moves to another one).
- Project: `ios/project.yml`, generated with XcodeGen by `bash ios/xcodegen/generate.sh <scratch folder>` (the version
  and sha256 it trusts are in `ios/xcodegen/SHA256SUMS`). The `.xcodeproj` is never committed.
- What the app relies on from the door is pinned in `scripts/lib/app-local/contrato-aparatos.mjs` (`IPHONE_APP`) and
  mirrored in `ios/FincoCore/Sources/FincoCore/DoorContract.swift`; `scripts/lib/aparatos-iphone.test.mjs` fails when
  the two differ or when the door stops doing what the app reads.
- Screen text is Spanish; code and these notes are English.

## Pairing

1. On the Mac, «Aparatos» → «Emparejar un aparato de <persona>» shows a QR and an 8-character code. The QR carries
   `http://<the Mac's tailnet name>:<the household's door port>/entrar?codigo=<code>` (8094 for the first household,
   8194 for the second); the window lasts two minutes and the code is single-use.
2. In the app, «Escanear el código» reads that QR with the camera. Or the person types the code (with or without its
   dash, in any case) and the Mac's tailnet name; the field starts with the last name used, a suggestion kept in the
   app's settings and never the name the session is sent to.
3. The app accepts only a door it may reach: http, a `*.ts.net` name, a port that is a row of the installations'
   closed table and a code of the door's alphabet. Anything else is refused on the pairing screen before anything
   opens. So is an iPhone without a passcode, which could not keep the session: the door would spend the code and list
   a browser no app holds. Before the entry page opens, the app removes any earlier pairing of that same door from the
   Keychain (never another household's); when the Keychain keeps it, the pairing screen says so and no code is spent.
   The rows are `FILAS_DE_HOGAR` in `scripts/lib/instalaciones-hogar.mjs`, mirrored as `DoorContract.ports` and
   `DoorContract.cookies` (row N is the Nth of each) and in `IPHONE_APP.ports` and `IPHONE_APP.cookies`;
   `scripts/lib/aparatos-iphone.test.mjs` fails when the three differ and proves a second household's real door draws
   its QR on its row's port and sets its row's cookie. The QR names the port; the cookie's name comes from the table,
   never from the QR. A typed address without a port is the first household's door; for the second, type
   `<name>:8194` or scan its QR.
4. The app opens the door's own entry page in a web view with a non-persistent store, the code already in its field.
   The person taps «Entrar». The door answers with its session cookie (`hogar_sesion`) and a redirect to «Tus
   tarjetas» (`/tarjetas`), the page the door opens a phone on; the app cancels that redirect, takes the cookie out of
   the web view's store into the Keychain and asks Face ID to read it back, as every opening does. Every opening then
   shows «Tus tarjetas». A code the door refuses shows the door's own words on that page, and
   «Cancelar» goes back to the pairing screen at once, even while «Entrar» waits for the door's answer.
5. If the Keychain does not take the cookie, the app sends the door's «Salir» for that session, so its row in
   «Aparatos» reads revoked. When the Mac confirms it, the pairing screen says a new code is needed.
6. An entry left with «Cancelar» after «Entrar» stays alive off screen until the door's answer arrives, for at most 90
   seconds. A session that answer brings is closed with «Salir» the same way; a refusal ends it quietly.
7. Whenever the app cannot confirm such a close (the Mac refused or did not answer «Salir», or a left entry got no
   answer it could read), it keeps a notice above every screen, «Quizá quedó abierta una sesión de este iPhone», until
   the person taps «Entendido». It never replaces the screen showing. Each session gets its own line, which VoiceOver
   reads on its own, naming the Mac and the time «Entrar» left, on the iPhone's clock with its zone (such as
   «UTC-6»); the notice also says that the «Emparejado» column of «Aparatos» uses the Mac's clock, which may be in
   another zone. It says to revoke a browser row only when it is the only one paired at that moment, and to revoke
   none when it cannot be told apart: a session nobody uses ends by itself after 30 days. The notice is kept in the
   app's settings before the app sends «Salir» and when an entry is left, so an app ended before the door's answer
   shows it on the next start; it carries no cookie, only the Mac's name and the time. It may sometimes name a session
   the Mac did close, when the answer that would have said so never reached the iPhone. The notice takes at most two
   fifths of the screen and scrolls within it, so «Entendido» and the screen below stay within reach with the largest
   text; that screen scrolls under the notice, which hides it.

## Session

- The cookie is the pairing's one credential. It sits in the Keychain together with the door (the Mac's tailnet name
  and the door's port) as one value, in one item for each household, behind `.biometryCurrentSet` with the device passcode as the fallback, accessible only when a passcode is set
  and on this iPhone only: no backup and no other device reads it. Apple documents that a new Face ID enrolment
  invalidates the `.biometryCurrentSet` constraint, and that `.or` needs only one of the two; it does not say whether
  the passcode still opens the item after a new enrolment, and that has not been observed. An item that no longer
  opens leaves the session at the Mac live until «Aparatos» revokes it or it expires unused; on the iPhone, the lock's
  «Emparejar este iPhone otra vez» forgets it. After Face ID the session goes only to the Mac stored with it.
- Every web view uses a non-persistent store and gets the cookie after each Face ID, so nothing a page kept outlives a
  lock. The app never writes the cookie anywhere else.
- After Face ID the app asks the door whether the session lives (`GET /manifest.webmanifest`, which needs a session)
  before showing a page. That request follows no redirect: only the paired door's own answer counts.
- «Salir» on a page closes the session at the door, which removes the session cookie and sends the entry page. The
  cookie leaving the page's store, or being replaced there, ends the pairing; so does the door's answer to a session
  check the app sends when a page goes to the entry page, if it says the session is closed, since on one runner the
  store's notice that the cookie left had not come 30 seconds after «Salir». The app then shows its own pairing screen
  and drops the pairing from the Keychain, and when the Keychain keeps it the screen says so (the next pairing removes
  it before it spends a code). In «Aparatos» the closed session stays as a revoked row. A page that only goes to the
  entry page while its session lives is stopped there and ends nothing.

## Households

A Mac can hold two households, each its own installation with its own door (port 8094 and 8194), its own session cookie
(`hogar_sesion`, `hogar_sesion_2`) and its own people. The iPhone pairs with each one separately.

- Each pairing is its own Keychain item, named by its door (`<Mac's name>:<port>`), behind the same Face ID rule, holding
  the door's host and port and the cookie. The item's label holds the household's name so the list can show
  the pairings without asking Face ID. The name is the one the door's pages say for the household (the Mac's own name for it, or «Hogar de <owner>»
  before it is listed), carried in the web manifest under `hogar` (`householdField`, the same answer the session check
  reads), so no extra request is made and the page, the list and the notes say one name: a household is called «finco» or
  «finco 2» until that check says the name, and the label follows it. The manifest's `name` stays the installed web app's. The one item of the first version of the app, which named no door, is not read
  as a household's and is dropped when the next pairing is kept.
- The app draws no bar of its own: «Tus tarjetas» names the household with its own link («name ▾», to «Tus hogares»),
  and the app answers that link (`Door.isHouseholds`, a main-frame GET of `/hogares`) with its own list instead of the
  door's page, which on a phone lists only its own household. The list names this iPhone's pairings, when there is more
  than one, and «Emparejar otro hogar»; with one pairing it shows the open household as a plain row, nothing to choose, and «Emparejar otro hogar». No door lists another
  household and the app never asks one: the list is what the Keychain keeps. The list's «Personas de este hogar» loads the door's own «Tus hogares» page once for the open household (its people and
  roles); any other request for that page is the list again. Only «Tus tarjetas» and the door's «Tus hogares» page (under «Hogar actual») name the household; other pages name none.
- Choosing another household locks the app's page, asks Face ID and opens that household's own session. Its web view is a
  new one with its own non-persistent store, so the cookie of one household never reaches another's page. The app's own
  requests (the session check, «Salir») go to the door that opened the session: `SessionCheck.send` sends the cookie only where `Door.contains` says the
  address is that door's, by scheme, host and port.
- «Emparejar otro hogar» opens the pairing screen, which offers «Volver a mi hogar» while any household is paired. A
  new pairing becomes the household the app opens next.
- Removing a pairing is «Salir» on its pages (or the lock's «Emparejar este iPhone otra vez»): it ends only that
  household's session and Keychain item. The others stay paired and signed in.
- Offline expenses (the «Gasto» queue): each queued line keeps the door it was noted in (host and port) and goes only
  there, with that door's «Gasto» key, whichever household is open; switching household never moves a line. A shared
  book (the parents') takes no «Gasto» key, so it offers no offline line and is never a choice of «¿En qué hogar?»; only a
  household whose door takes «Gasto» is asked there.

## Face ID

- Face ID is asked on every start and when the app comes back after 5 minutes or more away; a shorter trip comes back
  to the same page. A failed or cancelled Face ID shows the lock screen with «Abrir con Face ID» and no page; with the
  largest text the lock screen scrolls. That lock, and not the one Face ID is asked over, also offers «Emparejar este
  iPhone otra vez», which forgets the pairing on this iPhone without asking Face ID and opens the pairing screen; a
  note above it says so, that a new code from «Aparatos» is needed and that the session at the Mac stays open. A
  cancelled Face ID shows it too, when «Abrir con Face ID» would still open the pairing. A Keychain item that no
  longer opens fails every try and may outlive deleting the app, so getting back in does not rest on reinstalling it.
- The time away counts from leaving in every state, Face ID and the session check included: coming back after 5
  minutes asks again, and the answer of a Face ID asked before the absence opens nothing.
- Whenever the app is not in front (the app switcher, Control Center, a call) a blank window covers it, above
  everything it presents: the scanner, the file picker and a page's dialog too. Coming back, the app first decides
  whether Face ID is due, and the cover lifts only once a door page left in the window has been replaced by the lock
  screen, or the page is the one the app is open on. Face ID is asked only after the cover lifted: a prompt makes the
  app inactive, which raises the cover again, so asking first would leave its order to chance. The cover is read in
  the same turn that starts the prompt, not when it was asked for, so a request from a new pairing, the button or
  «Reintentar» waits too when the app left in between. A new pairing whose session arrives while the app is away
  waits the same way, on the lock screen under the cover. The Keychain read after that one answer may not ask
  again: a read the answer does not open fails to the lock screen and its «Abrir con Face ID».
- Leaving the app answers a page's dialog as cancelled, the one answer that takes no step for the person, and takes
  it off the screen. The file picker stays open under the cover: the person may have left to fetch that very file,
  and a picker closed from outside never tells WebKit, whose file field then opens nothing until the page loads
  again. The lock after 5 minutes away closes whatever the page presented, the file picker included, before the
  cover lifts. A page the app takes away (for the lock screen, «Tu Mac no contesta», the pairing screen or a new page
  view) takes its open dialog with it, answered as cancelled once; a newer page's dialog stays, and a late tap on a
  dialog the page already replaced answers nothing.

## Links

- Pages of the paired door (same scheme, host and port) open inside the app.
- Another `https` link the person taps goes to iOS, which opens it in the browser they chose or in the app that claims
  the link; the app never promises Safari.
- Everything else is ignored: an `https` load nobody tapped (a redirect, a script, a frame), plain http to another host,
  the door's name on another port, a blank document as a page of its own, `about:` addresses other than the
  `about:blank` and `about:srcdoc` a page's frames hold, and other schemes such as `shortcuts:`, `mailto:` or `tel:`.
  The «Conectar el atajo «Gasto»» link of the phone page is a `shortcuts:` link, which the app takes instead of opening Shortcuts: it opens «Anota un gasto» and redeems the pairing code in it, for the paired Mac only (any of its doors), so a page never pairs the app with another Mac.
- A page's file field opens the iPhone's file picker, so «Tus estados de cuenta» sends PDFs from Files.

## «Tu Mac no contesta»

A load the app starts itself (a door page after Face ID, the entry page, the session check, «Intentar otra vez») that
gets no answer in 15 seconds, a link or a form inside a page that gets none within WebKit's own, longer limit, a refused
connection (Tailscale off on either side), an answer cut short before the page arrives and a 502, 503 or 504 (what
`tailscale serve` answers when the door behind it is down) show a native screen, «Tu Mac no contesta», with what to
check in order: the Mac on and awake, Tailscale on in the iPhone and the Mac, the household open in finco on the Mac,
and the phone door on in «Aparatos». Only a stop the app meant (a cancelled load) leaves the page as it is. «Intentar
otra vez» asks the door again by loading a page, never by sending a form again: after an entry that broke off, the entry
page opens again and the person taps «Entrar» once more. When it was the entry page that did not answer, «Cancelar» also
goes back to the pairing screen, where a mistyped Mac name can be corrected; no Face ID is asked for an entry page,
since no session exists yet. When iOS ends the page's web process, the app loads again, the same way, the last door page
it opened by reading it (never the answer to a form), or «Tus tarjetas». A page view the app has already replaced acts
on nothing it reports afterwards.

## Versions: the app and the door keep a numbered contract

The app updates by itself in TestFlight; the Mac updates when the administrator clicks «Actualizar», and «Volver» can
take it back. So the two can carry different versions. What they must agree on is a **contract number**
(`CONTRATO.historial` in `scripts/lib/app-local/contrato-aparatos.mjs`, mirrored in `DoorContract.swift`). It rises
only when one side stops understanding the other.

- The door's session check (the manifest) names `contrato`, the number it speaks, and `contratoMinimo`, the oldest it
  still accepts. The app carries `contract` (its own) and `oldestDoor` (the oldest door number it works with). A door
  that names neither predates numbering: it speaks 0 and accepts 0.
- `Compatibility` (FincoCore) compares them after a live session check. An app older than `contratoMinimo` shows
  «Actualiza finco en TestFlight»; a door older than `oldestDoor` shows «finco en tu Mac necesita su actualización», which
  only the household's administrator installs. Both keep the pairing, offer «Intentar otra vez» and never show a blank page.
- **Rules.** A door keeps accepting a number for at least 90 days after the release that replaced it (a TestFlight build
  lasts 90 days): an entry of the history that ends earlier is red in `contrato-app-puerta.test.mjs`. The app works with the
  door of the previous release (`oldestDoor` is at most `contract - 1`), so «Volver» never locks phones out.
- **Raising the number.** Add a history entry for the new number with the date of its release in the old one's
  `reemplazadoEn`; set `aceptadoHasta` of the old one only 90 days or more after that date; raise `IPHONE_APP.contract`
  (it follows the history) and the Swift mirror. Raise `oldestDoor` only when the door of the previous release also
  speaks the new number's reading.

## Pairing again

When the door refuses the session (revoked in «Aparatos», 30 days without use, or a pairing the door no longer accepts
for this iPhone: the reasons are `IPHONE_APP.pairAgain`), the app drops the pairing from the Keychain and shows
«Empareja este iPhone otra vez» with the scanner and the code field. Any other refusal of a page is the door's own page.
The same screen shows when the Keychain item is gone or cannot be read as a pairing, or the web view cannot take its
cookie. Its text says only that this iPhone needs a new code from «Aparatos»: the app cannot tell whether the Mac closed
that session, and a request from another address is only marked there for review.

## Noting an expense

The app also has a native «Anota un gasto» screen and an App Intent («Anota un gasto en finco») for Siri, Shortcuts
and the Action button. They serve Siri and the times the Mac does not answer, and open without Face ID from the lock
screen, the outage screen and the pairing screen. They use the «Gasto» key of `docs/atajo-gasto.md`, not the session:
the key is its own Keychain item (after first unlock, this device only), the queue is the file
`gasto-pendiente.json` in Application Support, and each line keeps the door and household it was noted in. The pairing
code comes from the «Aparatos» QR, the phone page's «Conectar el atajo «Gasto»» link (taken by the app instead of
opening Shortcuts), or typed. The screen, its «Listo» and Siri name each household by the name the app last read from
its door's manifest, which every opening of a household keeps beside the «Gasto» keys; a door the app never opened is
«Hogar 1» or «Hogar 2». The rules and their tests are in `docs/atajo-gasto.md`.

The queue file is protected until the first unlock after the iPhone starts, the same protection as the «Gasto» key, so Siri
can keep a line while the iPhone is locked. Before that first unlock it can read neither, and the intent says to unlock
the iPhone and keeps nothing.

## The connection

The door stays http on its household's port (8094 or 8194) inside Tailscale (`docs/atajo-gasto.md`): Tailscale encrypts the traffic between the
iPhone and the Mac. The app's App Transport Security allows plain http only to `*.ts.net` names, in Debug and Release
alike; every other host keeps the https rule. Serving the door over https is a separate question, not decided here.

## TestFlight

Each published version of finco carries its iPhone app to TestFlight, built and signed in GitHub Actions: nobody needs
Xcode or a Mac for it. The app reaches testers only through the internal group «Interno».

- **When.** `release.yml` has a job `testflight` after `publicar`. That run is on `main`, and the App Store Connect key
  lives in the GitHub environment `testflight`, whose deployment rule allows tags matching `v*` only; so the job starts
  `testflight.yml` on the tag `publicar` created, waits for it and ends red when it does. Nothing uploads without the
  version approval: a tag exists only after a release was published, and `testflight.yml` refuses a tag whose release
  is not published, a branch and any other ref. A red TestFlight never un-publishes a version.
- **What the build does** (`ops/dev/testflight/subir.sh`, on `macos-26` with the Xcode of `ios.yml`): draws the icon,
  generates the project with the pinned XcodeGen, archives with cloud signing (`xcodebuild -allowProvisioningUpdates`
  with the key), stops if the archived app is not the Release app (`node scripts/testflight.mjs bundle`: one plain-http
  exception for `ts.net`, no test switch, the icon present, `ITSAppUsesNonExemptEncryption` set to NO), exports with destination `upload`, waits for Apple to
  process the build, adds it to «Interno» (a group with automatic distribution needs no add) and turns the group's
  tester feedback off, so no screenshot leaves through TestFlight; if Apple refuses that the run says so and the upload stands.
- **Encryption.** `ios/project.yml` sets `ITSAppUsesNonExemptEncryption` to NO: finco uses only the encryption iOS provides
  (https and the Keychain), so Apple asks no export-compliance question per build and every upload, each renewal
  included, can be installed at once. `bundle` refuses a build without it.
- **The version.** `MARKETING_VERSION` is the tag's version (`v1.13` is `1.13`). The build number always rises: the
  version itself for the first upload, then `1.13.1`, `1.13.2` for a rebuild, because iOS takes one to three integers.
  A re-run of a failed `testflight` job after an upload therefore uploads one more build.
- **The icon** is drawn from `scripts/lib/icono-finanzas.mjs` at build time (`node scripts/icono-ios.mjs`) as one
  opaque 1024 px PNG with no alpha channel, into `ios/Finco/Assets.xcassets/AppIcon.appiconset/`, whose two
  `Contents.json` files are the only committed part; the image is ignored by git. `ios.yml` draws it too and runs the upload's own
  judge (`node scripts/testflight.mjs bundle`) on its Release build: the icon named `AppIcon` with `Assets.car` (App Store
  Connect errors 90713 and 90022), one `ts.net` http exception, no test switch and the encryption declaration.
- **Where the key lives.** Four secrets of the environment `testflight`: `FINCO_ASC_KEY` (the `.p8`),
  `FINCO_ASC_KEY_ID`, `FINCO_ASC_ISSUER_ID` and `FINCO_ASC_TEAM_ID`, set without anyone reading them. The key needs the
  Admin role: App Manager cannot use cloud-managed distribution certificates, and `subir.sh` says so when xcodebuild
  answers «Cloud signing permission error». The App Store Connect calls are `scripts/lib/testflight.mjs`: no npm
  package, ES256 signed with `node:crypto`, and only `api.appstoreconnect.apple.com`, never following a redirect.
- **Builds expire after 90 days.** `testflight-renew.yml` runs daily with no secret and starts `testflight.yml` with
  `renew` on the newest published tag (`ops/dev/testflight/lanzar.sh`, which `release.yml` uses too) and waits for that
  run, so a failed renewal is a red scheduled run. The run builds the same code with a higher build number only when the
  newest build of the version is 75 days old, and otherwise ends green having built nothing.
- **Checking the key.** `testflight-key-check.yml`, run by hand with a version tag as the ref, prints only «works» or
  «does not work» and the reason. It cannot show the key's role; the first upload does.
- **Setting it up, once, before the first version tag after this merged:** the App ID
  `io.github.deepflowcoder.finco` (Certificates, Identifiers & Profiles); the app record in App Store Connect (the API
  cannot create one; a descriptive name if «finco» is taken); an internal group «Interno» with automatic distribution,
  the household's phone owner as tester; at least one registered iPhone on the team (the archive signs for development
  first); the environment `testflight` with its `v*` tag rule, created before that tag because GitHub creates a missing
  environment with no rules; and its four secrets. The environment comes first.
- **Not yet.** The SDK rule of April 2027 (iOS 27) needs an Xcode of that SDK; the
  pin in `testflight.yml` and `ios.yml` moves together.

## How it is tested

- `swift test --package-path ios/FincoCore`: the pure rules.
- `node --test scripts/lib/aparatos-iphone.test.mjs`: the door contract, against finco's real door handler, for both households' rows.
- `node --test scripts/lib/contrato-app-puerta.test.mjs`: the contract number's 90-day rule and the app's previous-release rule.
- `node --test scripts/lib/testflight.test.mjs`: the App Store Connect module (token, one host, build numbers, renewal,
  waiting for processing) against a fake API, and the opaque icon.
- `.github/workflows/ios.yml`, on every pull request and push to `main`: the FincoCore tests, an ad hoc signed
  simulator build, and a journey of seventeen cases (`ios/FincoUITests/JourneyTests.swift`) against finco's real phone
  door with an invented household. `tests/herramientas/iphone-test-host.mjs` runs that door and stands in for
  `tailscale serve` on the invented tailnet name `maquina-sint.tail0000.ts.net`, which the workflow points at the
  runner's loopback, so the journey goes through the same App Transport Security exception as a Release build. The
  test host and its door run on the household's own day, whole days from the runner's, so «Tus tarjetas» shows the
  board's card as it does for a household whose statements are current. Its stand-in counts as a session check only
  the app's own request for the manifest, not the fetch WebKit makes of the same path for each door page. Each case
  first puts the test host back to a door that answers and a stand-in that holds nothing. The first case needs the app
  newly installed, which no case can make again; every other case reaches the start it needs through the app itself:
  Face ID on a kept pairing, or a new code, up to «Tus tarjetas»; or the pairing screen with nothing kept and no
  browser row live at the door, so the rows it reads are its own. A case that fails, or that XCTest ends early, leaves
  the next to run from its own start. XCTest runs them one at a time in the order of their names, which the scheme in
  `ios/project.yml` keeps, so the first finds the new install. The cases:
  - `test01PairWithTheQR` requires the new install, and on a used one, where «Aparatos» already lists a browser row,
    or with a listing of «Aparatos» it cannot read, fails and pairs nothing. It first has the simulator answer one Face
    ID request, in a launch that pairs nothing and whose answer it does not judge: on the runner this case's request,
    the first since the simulator booted, twice ended with -1000 ("UI service connection invalidated") and no prompt,
    once with a face posted before any prompt and once with none, while every later request of those runs showed its
    prompt. Then it pairs with the QR's text, fails the Face ID asked to read the stored session back, passes the
    second one «Abrir con Face ID» asks, and reads the app switcher's picture over the scanner; the failed Face ID must
    find its request still unanswered, and its prompt over the app (the cover rising after the ask, in the test build's
    record), before the simulated face that does not match, which the case posts until the prompt offers «Cancelar» (in
    one runner run a single face went unanswered), and end as that face or «Cancelar» (`LAError` codes -1 and -2 in the
    test build's record), never as a refusal with no prompt, such as a Face ID the simulator cannot ask;
  - `test02EveryStartAsksFaceID` starts the app again: Face ID is asked over the lock screen before any page;
  - `test03AReadRefusedAfterFaceID` passes Face ID while the test build injects `errSecInteractionNotAllowed`, the
    status for a query that would need interaction it may not show, in place of the Keychain's answer to the read that
    follows: in the CI run the simulator's Keychain returned the item for this read, to a context no answer had opened,
    so the case cannot get a refusal from it. The test build's record shows the answer granted, the query carrying the
    context the read was handed, with interaction forbidden, and the injected status (that this is the context Face ID
    answered the record cannot show; a Linux harness in receipt 0556 checks it); the cover rises for that one prompt
    only, and the app stays locked with no page and no session check until «Abrir con Face ID» asks again, whose read,
    its query carrying its context the same way, gets the item from the Keychain. That refused lock, and not the one
    Face ID is asked over, offers «Emparejar este iPhone otra vez», above it a note that it forgets the pairing on
    this iPhone, needs a new code and does not close the session at the Mac: on a start refused again, its tap asks
    no Face ID and no session check and opens «Empareja este iPhone otra vez», and the next start opens the pairing
    screen;
  - `test04TheSwitcherCoversTheCards` reads the app switcher's picture over «Tus tarjetas»; coming back within five
    minutes lifts the cover once, over the same page, and asks no Face ID;
  - `test05AMacThatDoesNotAnswer` stops the door, then Tailscale, then has the stand-in never answer: «Tu Mac no
    contesta» each time, and «Tus tarjetas» again once the door is back, with no Face ID;
  - `test06ADoorLinkAndItsFileField` opens the board from its card on «Tus tarjetas», follows its link to «Tus
    estados de cuenta» and sends an invented PDF from Files, reading the app switcher's picture over the file picker
    and then picking the PDF from that picker, or from the file field again if iOS closed it, one upload for one tap,
    then has the test host end the page's own web content process, which the test build names once that page has
    loaded, while it shows the door's answer: «Tus estados de cuenta» comes back in a new process, named once it has
    loaded, and the PDF is not sent again. The test host ends a process only after reading that its program is a
    WebContent whose parent is that simulator's `launchd_sim`, and otherwise ends nothing, so Safari's pages and
    another simulator's are never touched;
  - `test07TheBoundariesOfAnInventedPage` opens an invented page the test host serves in place of «Tus tarjetas»,
    where the session check must not follow a redirect, a dialog, under the app switcher's cover, is answered as
    cancelled on leaving, a navigation nobody tapped stays in the app and a tapped link to an invented `.example`
    address goes to iOS (the workflow points those names at the runner, where nothing answers);
  - `test08SigningOutAndPairingByCode` signs out with «Salir», is refused a wrong code, cancels an entry whose Mac
    does not answer, retries one cut short without sending «Entrar» again, and pairs by code; then starts the app with
    WebKit's notices of cookie changes dropped and signs out again, which only the door's answer can end;
  - `test09RevokedInAparatos` has «Aparatos» revoke the app: the next start leads to «Empareja este iPhone otra vez»,
    with the scanner and the Mac's name already in its field; the start after it asks no Face ID, since the dead
    pairing left the Keychain, and pairing again by code opens «Tus tarjetas» on a new live row beside the revoked
    one;
  - `test10ASessionThisIPhoneCannotKeep` sees a session the Keychain refuses closed at the door, and the notice it
    keeps when the door does not confirm that close; then ends the app while the test host holds that «Salir», and the
    next start, with the largest text, shows a line for each session that may be open, the new one told by the moment
    its «Entrar» left on the test's own clock, «Entendido», and the pairing screen's way forward, and the notices look
    the same before and after that screen scrolls under them;
  - `test11AnEntrarLeftBeforeItsAnswer` leaves an entry with «Cancelar» while the test host holds the door's answer to
    «Entrar»: the session that answer brings is closed with no notice, and when the door refuses that «Salir» while a
    newer entry shows, the notice names the row by the day and time «Entrar» left on the iPhone's clock, which is in
    another zone than the Mac's (the test host writes the Mac's times in `America/Mexico_City`, the journey runs the
    app in `Asia/Tokyo`), and the door's time is brought back from the household's day before it is compared; the
    newer entry's answer then reaches the app while Notification Center is over it, and the app's own record, each
    step judged against the cover as it stood then, shows the cover raised, the pairing and its Face ID request waiting
    under it, the lift, and then one ask, with the cover down, until «Tus tarjetas» opens; the notice outlives a
    restart until «Entendido». An app iOS has suspended in the background gets that answer only once it runs again,
    which the simulator does not reproduce on demand;
  - `test15NotingAnExpenseWithTheGastoKey` pairs the «Gasto» key with the QR's text, notes an expense and finds it
    «Anotado» or «Por revisar», has the door revoke the key and finds the queue kept with the iPhone no longer paired, and
    pairs again;
  - `test16TheGastoLinkOfThePhonePage` opens the board, follows «Anotar gasto» and «Conectar el atajo «Gasto»», taps the
    link the page then shows and finds the app, not Shortcuts, opening «Anota un gasto» and pairing the key under the
    name the household's page says; it then types the code of a second household's key (`/second/gasto/pair`), which
    goes by «Hogar 2» since the app never opened that door, and finds «¿En qué hogar?» naming both;
  - `test12FiveMinutesAway`, `test13FiveMinutesAwayWhileFaceIDIsAsked` and `test14FiveMinutesAwayWhileTheMacIsAsked`
    wait five minutes away: on a page, during Face ID and while the test host holds the session check, whose late
    answer, the door's own for a live session, opens nothing; each return lifts the cover once, over the lock screen
    with no door page in a window, before Face ID is asked.
  - `test17TwoHouseholdsOnTwoDoors` starts a second invented household on the same invented Mac (`/second/start` of the
    test host: its own folder, people and ledger, row 2's door 8194 and cookie, and a stand-in of its own), pairs it from
    the app's list («Emparejar otro hogar», opened from the page's own household link) by its own code and address, checks that
    the app draws no bar, that the list shows exactly the two pairings (and only the open one, as a plain row, with one), that a start with both
    pairings lists each under the name its door said, that each opens with its own Face ID
    and session, that each door's «Aparatos» lists one live browser, and that «Salir» in the second revokes only its
    session while the first stays paired and live.

  The workflow requires every case to have run and passed, in that order, and their named screenshots to exist; they,
  the app switcher's pictures, the whole `xcodebuild` log, its output and errors both, the test host's log with how
  long the household and the door took to start (`test-host.log`), the door's own (`door.log`) and the simulator's
  own log of its Face ID services (`local-authentication.log`) are the run's `ios-journey` artifact. The test host
  gives the door 90 seconds to start, under the journey's 120-second wait on its control door. Only a switcher picture iOS saved after the journey's mark counts, told by the files' own times, since the
  test host's clock runs on the household's day. iOS may save a picture in the dark appearance beside the light one
  the workflow sets: in the first run the newest one was black edge to edge. Every picture saved after the mark is
  judged, until both appearances are seen or 20 seconds have passed: a picture counts as covered only when every pixel
  outside the clock, the status icons and the home indicator (boxes in points, scaled to the picture) is one cover
  color, the system background's white in the light appearance or its black in the dark one
  (`tests/herramientas/blank-cover.mjs`, with its own test). Every picture must be covered and at least one must be
  light; the first light one is kept as `switcher-N.png` and any other beside it. iOS may write a picture again at the
  same path, so each is read once and the PNG kept is made from the very pixels judged. Then a Release build for the
  simulator is checked: only the `ts.net` exception, none of the test switches nor the private WebKit property the
  test build reads, only system libraries and no embedded framework. That binary compiles the simulator's way of
  asking Face ID (below); a TestFlight build for an iPhone compiles the other, which no workflow reads.
- The test build reads these launch arguments, which a Release build compiles out (`ios/Finco/TestMode.swift`):
  `-FincoUITest` (keeps the Keychain item without the passcode requirement, which the simulator cannot meet, and
  draws an invisible record: Face ID requests, what the cover and Face ID did in order, each Face ID answer with the
  error code of a refusal, the context the Keychain read's query carried and the status it got, cover lifts
  and what the last one uncovered, session checks answered too late and what the last of them said, left entries
  still waiting, and the process the page runs in, read through WebKit's private `_webProcessIdentifier`),
  `-FincoUITestPrimeFaceID` (the app asks Face ID once as it opens, for no pairing and with nothing read after it,
  and draws what that request did),
  `-FincoUITestNoCookieNotices` (the page's view drops WebKit's notices that its cookies changed),
  `-FincoUITestQR <text>` (what «Escanear el código» reads instead of the camera, when the journey taps the scanner's
  stand-in button),
  `-FincoUITestKeychainRefuses` (the Keychain does not take a new pairing when it is saved),
  `-FincoUITestKeychainReadRefused` (the first read of the kept pairing after a Face ID that passed never reaches
  the Keychain, and the test build injects `errSecInteractionNotAllowed`) and `-FincoUITestCheckTimeout <seconds>`
  (how long the session check waits, so a held check can outlast five minutes away). The test host's control routes
  are listed at the top of `tests/herramientas/iphone-test-host.mjs`.
- A simulator build asks Face ID with `evaluatePolicy(.deviceOwnerAuthentication)` instead of
  `evaluateAccessControl`: the simulator refused every `evaluateAccessControl` at once, with no prompt, and Apple's
  forums report the call unsupported there. The journey therefore proves the prompt and its answers, and the item's
  own constraint is asked on an iPhone only.
- What only a real iPhone shows: the camera reading the QR, the Keychain item behind Face ID with the passcode
  fallback, and http to the Mac's tailnet name over a real tailnet. What an iPhone's Keychain returns for a read its
  answer did not open is observed nowhere: the journey injects its status, and the app locks on any status but
  success, except a missing item, which asks to pair again.
