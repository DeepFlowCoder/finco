# finco's iPhone app

The iPhone app opens the pages of the household that finco serves from the Mac, behind Face ID. It is a native shell
around the phone door (`onboarding-formulario.mjs --hogar`, the door that `ops/hogar.sh` and «Aparatos» turn on): the
pages are the door's own, and the app adds pairing, a session kept in the Keychain, the Face ID rules and native screens
for a Mac that does not answer and for a session that ended. The door, its session judge, its routes and its sessions do
not change for it: to the door the app is one more browser, listed in «Aparatos» and revoked there.

- Code: `ios/`, a SwiftUI app for iOS 18 or later, bundle id `io.github.deepflowcoder.finco`, iPhone only. The pure
  logic (pairing, links, the session probe, the outage rules, the away clock) is the `FincoCore` Swift package in
  `ios/FincoCore`, with its XCTest tests. No third-party package, no analytics, no host but the paired door.
- Project: `ios/project.yml`, generated with XcodeGen by `bash ios/xcodegen/generate.sh <scratch folder>` (the version
  and sha256 it trusts are in `ios/xcodegen/SHA256SUMS`). The `.xcodeproj` is never committed.
- What the app relies on from the door is pinned in `scripts/lib/app-local/contrato-aparatos.mjs` (`IPHONE_APP`) and
  mirrored in `ios/FincoCore/Sources/FincoCore/DoorContract.swift`; `scripts/lib/aparatos-iphone.test.mjs` fails when
  the two differ or when the door stops doing what the app reads.
- Screen text is Spanish; code and these notes are English.

## Pairing

1. On the Mac, «Aparatos» → «Emparejar un aparato de <persona>» shows a QR and an 8-character code. The QR carries
   `http://<the Mac's tailnet name>:8094/entrar?codigo=<code>`; the window lasts two minutes and the code is single-use.
2. In the app, «Escanear el código» reads that QR with the camera. Or the person types the code (with or without its
   dash, in any case) and the Mac's tailnet name, which the app remembers after the first pairing.
3. The app accepts only a door it may reach: http, port 8094 and a `*.ts.net` name, with a code of the door's alphabet.
   Anything else is refused on the pairing screen before anything opens.
4. The app opens the door's own entry page in a web view with a non-persistent store, the code already in its field.
   The person taps «Entrar». The door answers with its session cookie (`hogar_sesion`) and a redirect to `/tablero`;
   the app cancels that redirect, takes the cookie out of the web view's store into the Keychain and asks Face ID to
   read it back, as every opening does.

## Session

- The cookie is the pairing's one credential. It sits in the Keychain behind `.biometryCurrentSet` with the device
  passcode as the fallback, accessible only when a passcode is set and on this iPhone only: no backup and no other
  device reads it, and a new Face ID enrolment ends it.
- Every web view uses a non-persistent store and gets the cookie after each Face ID, so nothing a page kept outlives a
  lock. The app never writes the cookie anywhere else.
- After Face ID the app asks the door whether the session lives (`GET /manifest.webmanifest`, which needs a session)
  before showing a page.

## Face ID

- Face ID is asked on every start and when the app comes back after 5 minutes or more away; a shorter trip comes back
  to the same page. A failed or cancelled Face ID shows the lock screen with «Abrir con Face ID» and no page.
- In the app switcher the app shows a blank cover, never a page or one of its own screens.
- Leaving the app closes anything a page presented, such as a file picker or a dialog.

## Links

- Pages of the paired door (same scheme, host and port) open inside the app.
- Other `https` addresses open in Safari.
- Everything else is ignored: plain http to another host, the door's name on another port, and other schemes such as
  `shortcuts:`, `mailto:` or `tel:`. The «Conectar el atajo «Gasto»» link of «Anota un gasto» is a `shortcuts:` link, so
  it does nothing inside the app.
- A page's file field opens the iPhone's file picker, so «Tus estados de cuenta» sends PDFs from Files.

## «Tu Mac no contesta»

A door that does not answer in 15 seconds, a refused connection (Tailscale off on either side) and a 502, 503 or 504
(what `tailscale serve` answers when the door behind it is down) show a native screen, «Tu Mac no contesta», with what to
check in order: the Mac on and awake, Tailscale on in the iPhone and the Mac, the household open in finco on the Mac,
and the phone door on in «Aparatos». «Intentar otra vez» asks the door again.

## Pairing again

When the door refuses the session (revoked in «Aparatos», 30 days without use, or a pairing the door no longer accepts
for this iPhone: the reasons are `IPHONE_APP.pairAgain`), the app drops the cookie from the Keychain and shows «Empareja
este iPhone otra vez» with the scanner and the code field. Any other refusal of a page is the door's own page.

## The connection

The door stays http on port 8094 inside Tailscale (`docs/atajo-gasto.md`): Tailscale encrypts the traffic between the
iPhone and the Mac. The app's App Transport Security allows plain http only to `*.ts.net` names, in Debug and Release
alike; every other host keeps the https rule. Serving the door over https is a separate question, not decided here.

## How it is tested

- `swift test --package-path ios/FincoCore`: the pure rules.
- `node --test scripts/lib/aparatos-iphone.test.mjs`: the door contract, against finco's real door handler.
- `.github/workflows/ios.yml`, on every pull request and push to `main`: the FincoCore tests, an ad hoc signed
  simulator build, and one journey (`ios/FincoUITests/JourneyTests.swift`) against finco's real phone door with an
  invented household. `tests/herramientas/iphone-test-host.mjs` runs that door and stands in for `tailscale serve` on
  the invented tailnet name `maquina-sint.tail0000.ts.net`, which the workflow points at the runner's loopback, so the
  journey goes through the same App Transport Security exception as a Release build. The journey pairs with the QR's
  text, fails and passes Face ID, reads the app switcher's picture, stops the door and Tailscale, follows a link and
  sends an invented PDF from Files, pairs again by code after «Aparatos» revokes the app, and waits five minutes away.
  Its screenshots and the app switcher's picture are the run's `ios-journey` artifact. Then a Release build is checked:
  only the `ts.net` exception, none of the test switches, only system libraries and no embedded framework.
- The test build reads two launch arguments that a Release build compiles out: `-FincoUITest` (keeps the Keychain item
  without the passcode requirement, which the simulator cannot meet, and draws an invisible count of Face ID requests)
  and `-FincoUITestQR <text>` (what «Escanear el código» reads instead of the camera).
- What only a real iPhone shows: the camera reading the QR, the Keychain item behind Face ID with the passcode
  fallback, and http to the Mac's tailnet name over a real tailnet.
