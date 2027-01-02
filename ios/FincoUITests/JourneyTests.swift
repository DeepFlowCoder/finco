import Darwin
import UIKit
import XCTest

/// The iPhone app against finco's real phone door on the CI runner, over an invented household
/// (tests/herramientas/iphone-test-host.mjs, which also stands in for `tailscale serve` on the Mac's invented tailnet
/// name): pair with the «Aparatos» QR, the Face ID rules, the app switcher's cover over the scanner, «Tus
/// tarjetas», the file picker and a page's dialog, «Tu Mac no contesta», a link inside the door and its file field, a link out, a page
/// that navigates by itself and a session check that is redirected, «Salir», a code the door refuses, an entry page the
/// Mac does not answer, pairing by code, a session the iPhone cannot keep, an «Entrar» left before the door's answer,
/// pairing again after «Aparatos» revokes the app, and five minutes away from «Tus tarjetas», from a Face ID prompt and from
/// a session check. After the first, which needs the app newly installed on the runner's simulator and fails on a used
/// install, each case reaches the start it needs through the app itself, a kept pairing on «Tus tarjetas» or the
/// pairing screen with nothing kept, after the test host is put back to a door that answers and holds nothing; so a case
/// that fails, or that XCTest ends early, leaves the next one to run from its own start. XCTest runs them in the order
/// of their names, which is the order the workflow requires.
///
/// Whether Face ID was asked, the order of what the privacy cover and Face ID did, what the cover uncovered when it
/// lifted, which session checks answered too late, how many left entries still wait and which process the page runs in
/// are read from the app's own record, which the test build draws invisibly: the simulator answers a prompt faster
/// than the lock screen can be seen, and a screenshot comes after the first frame. `.github/workflows/ios.yml` requires
/// every picture this journey keeps by name once it passes.
@MainActor
final class JourneyTests: XCTestCase {
    private let launch = ["-FincoUITest", "-AppleLanguages", "(es)", "-AppleLocale", "es_MX"]
    /// The iPhone's clock is in another zone than the Mac's (iphone-test-host.mjs), so the notice of a session that may
    /// be open has to say whose time it gives.
    private let iPhoneZone = "Asia/Tokyo"
    /// The bound for every wait on the door's entry page and on the door's answer to «Entrar»: the page showing «Entrar»
    /// or failing to load, that answer reaching the stand-in or the app, and what the app does with it, from Face ID to
    /// the «Salir» of a session it cannot keep and the notice when the door does not confirm that close. Each waits on the
    /// door and on WebKit's own page and cookie processes. On a loaded runner the first case's «Entrar» took over a minute
    /// to reach Face ID while the same step took seconds in later cases; the app's own part is a moment, so a bound under
    /// that fails a working app. A link of the door's page waits as long for what it opens (`follow`).
    private let doorAndWebKit: TimeInterval = 120
    private var app: XCUIApplication!
    private var control: Control!
    /// The Mac's name, read from the last QR «Aparatos» drew.
    private var mac: String?

    /// «Tus tarjetas», the page the door opens a phone on: its bar links what is done, «Hechas», and no other page does.
    private var cards: XCUIElement { app.webViews.links.matching(NSPredicate(format: "label BEGINSWITH 'Hechas'")).firstMatch }
    private var sendStatement: XCUIElement { app.webViews.links["Mandar estado"].firstMatch }
    private var lockScreen: XCUIElement { app.descendants(matching: .any)["lock-screen"] }
    private var outage: XCUIElement { app.staticTexts["outage-title"] }
    private var pairTitle: XCUIElement { app.staticTexts["pair-title"] }
    private var enter: XCUIElement { app.webViews.buttons["Entrar"].firstMatch }
    private var inventedPage: XCUIElement { app.webViews.staticTexts["Página inventada de la prueba"].firstMatch }
    private var problem: XCUIElement { app.staticTexts["pair-problem"] }
    private var notice: XCUIElement { app.descendants(matching: .any).matching(identifier: "open-session-notice").firstMatch }
    private var safari: XCUIApplication { XCUIApplication(bundleIdentifier: "com.apple.mobilesafari") }

    func test01PairWithTheQR() async throws {
        try await begin()
        // This case's start is the new install, which no other case can make again: «Aparatos» lists no browser row
        // only before any pairing. On a used install, or with a listing it cannot read, it fails and pairs nothing,
        // rather than pass from another start.
        let rows = try await devices()
        guard rows.isEmpty else {
            return XCTFail("the app is not newly installed: «Aparatos» already lists \(rows.count) browser rows")
        }
        primeFaceID()
        let pair = try await control.get("/pair")
        let qr = try XCTUnwrap(pair["url"] as? String, "«Aparatos» gives the QR's text")
        try await pairWithTheQR(qr)
    }

    func test02EveryStartAsksFaceID() async throws {
        try await begin()
        guard try await toTheCards() else { return }
        everyStartAsksFaceID()
    }

    func test03AReadRefusedAfterFaceID() async throws {
        try await begin()
        guard try await toTheCards() else { return }
        try await aReadRefusedAfterFaceID()
    }

    func test04TheSwitcherCoversTheCards() async throws {
        try await begin()
        guard try await toTheCards() else { return }
        try await theSwitcherShowsTheCoverOverTheCards()
    }

    func test05AMacThatDoesNotAnswer() async throws {
        try await begin()
        guard try await toTheCards() else { return }
        try await aMacThatDoesNotAnswer()
    }

    func test06ADoorLinkAndItsFileField() async throws {
        try await begin()
        guard try await toTheCards() else { return }
        try await aDoorLinkAndItsFileField()
    }

    func test07TheBoundariesOfAnInventedPage() async throws {
        try await begin()
        guard try await toTheCards() else { return }
        try await theBoundariesOfAnInventedPage()
    }

    func test08SigningOutAndPairingByCode() async throws {
        try await begin()
        guard let mine = try await toCardsOnANewPairing() else { return }
        try await signingOutAndPairingByCode(mine: mine)
    }

    func test09RevokedInAparatos() async throws {
        try await begin()
        guard let mine = try await toCardsOnANewPairing() else { return }
        try await revokedInAparatos(mine: mine)
    }

    func test10ASessionThisIPhoneCannotKeep() async throws {
        try await begin()
        guard try await toThePairingScreen() else { return }
        try await aSessionThisIPhoneCannotKeep()
    }

    func test11AnEntrarLeftBeforeItsAnswer() async throws {
        try await begin()
        guard try await toThePairingScreen() else { return }
        try await anEntrarLeftBeforeItsAnswer()
    }

    func test12FiveMinutesAway() async throws {
        try await begin()
        guard try await toTheCards() else { return }
        try await fiveMinutesAway()
    }

    func test13FiveMinutesAwayWhileFaceIDIsAsked() async throws {
        try await begin()
        guard try await toTheCards() else { return }
        try await fiveMinutesAwayWhileFaceIDIsAsked()
    }

    func test14FiveMinutesAwayWhileTheMacIsAsked() async throws {
        try await begin()
        guard try await toTheCards() else { return }
        try await fiveMinutesAwayWhileTheMacIsAsked()
    }

    func test15NotingAnExpenseWithTheGastoKey() async throws {
        try await begin()
        guard try await toThePairingScreen() else { return }
        try await notingAnExpenseWithTheGastoKey()
    }

    func test16TheGastoLinkOfThePhonePage() async throws {
        try await begin()
        guard try await toTheCards() else { return }
        try await theGastoLinkOfThePhonePage()
    }

    func test17TwoHouseholdsOnTwoDoors() async throws {
        try await begin()
        guard try await toCardsOnANewPairing() != nil else { return }
        try await twoHouseholdsOnTwoDoors()
    }

    // MARK: each case's start

    /// The test host back to a door that answers, a stand-in that forwards and holds nothing, whatever the case before
    /// left; the app is started by the case's own way in.
    private func begin() async throws {
        // A failed check lets the case's later checks still run and report.
        continueAfterFailure = true
        let port = ProcessInfo.processInfo.environment["FINCO_CONTROL_PORT"].flatMap(Int.init)
        control = Control(port: try XCTUnwrap(port, "the CI step passes FINCO_CONTROL_PORT"))
        app = XCUIApplication()
        app.launchEnvironment["TZ"] = iPhoneZone
        let reset = try await control.get("/reset")
        XCTAssertEqual(reset["reset"] as? Bool, true, "the test host is back to its start: \(reset)")
    }

    /// «Tus tarjetas» on a new start: Face ID on the kept pairing, or a new code when none is kept or the kept one no
    /// longer opens. The checks of each step are the cases' that own it; a failure here names the start this case needed.
    private func toTheCards() async throws -> Bool {
        relaunch()
        if firstScreen() == .locked { _ = matchFace(untilAnyOf: [cards, pairTitle, outage], timeout: 90) }
        if outage.exists {
            app.buttons["retry-button"].tap()
            _ = cards.waitForExistence(timeout: 30)
        }
        if pairTitle.exists {
            dismissNotices()
            // A kept pairing the door no longer takes was already asked Face ID for in this launch.
            let asked = asks()
            try await pairOnce()
            if waitAsks(asked + 1, timeout: doorAndWebKit) { _ = matchFace(until: cards, timeout: 90) }
        }
        guard cards.waitForExistence(timeout: 5) else {
            keep("cards-not-opened")
            XCTFail("«Tus tarjetas» did not open, so this case cannot run")
            return false
        }
        dismissNotices()
        return true
    }

    /// The pairing screen on a new start with no pairing kept and no browser row live at the door, so the rows a case
    /// reads are its own: «Aparatos» revokes every live row, a start's session check then finds the kept pairing
    /// revoked and the app forgets it, and the start after that has nothing to ask Face ID for.
    private func toThePairingScreen() async throws -> Bool {
        _ = try await control.get("/revoke")
        relaunch()
        if firstScreen() == .locked { _ = matchFace(untilAnyOf: [pairTitle, outage], timeout: 90) }
        relaunch()
        guard pairTitle.waitForExistence(timeout: 30), asks() == 0 else {
            keep("pairing-screen-not-reached")
            XCTFail("the app did not start on the pairing screen with nothing kept, so this case cannot run")
            return false
        }
        dismissNotices()
        return true
    }

    /// «Tus tarjetas» on a pairing this case makes with a new code, the only browser row live at the door: its id.
    private func toCardsOnANewPairing() async throws -> String? {
        guard try await toThePairingScreen() else { return nil }
        let asked = asks()
        try await pairOnce()
        guard waitAsks(asked + 1, timeout: doorAndWebKit), matchFace(until: cards, timeout: 90) else {
            keep("cards-not-opened")
            XCTFail("a new code did not open «Tus tarjetas», so this case cannot run")
            return nil
        }
        return try await newestLiveRow()
    }

    private enum Start { case locked, pairing, cards, unknown }

    /// What a new start shows first: Face ID asked over the lock screen, the pairing screen or «Tus tarjetas».
    private func firstScreen(timeout: TimeInterval = 30) -> Start {
        let deadline = Date().addingTimeInterval(timeout)
        while Date() < deadline {
            if asks() >= 1 { return .locked }
            if pairTitle.exists { return .pairing }
            if cards.exists { return .cards }
            Thread.sleep(forTimeInterval: 0.5)
        }
        return .unknown
    }

    /// «Entendido» on the notices a case before left, which outlive a restart.
    private func dismissNotices() {
        guard notice.exists else { return }
        app.buttons["notice-dismiss"].tap()
        XCTAssertTrue(waitGone(notice, timeout: 10), "«Entendido» takes the notices of a case before away")
    }

    // MARK: steps

    /// Has the simulator answer one Face ID request, in a launch that pairs nothing, before the first one a case judges.
    /// On the runner that case's request, the first since the simulator booted, twice ended with -1000 ("UI service
    /// connection invalidated") and no prompt, once with a face posted before any prompt and once with none, while every
    /// later request of those runs showed its prompt. This answer is not judged, and the case's own request is still
    /// the first of a new launch.
    private func primeFaceID() {
        app.launchArguments = launch + ["-FincoUITestPrimeFaceID"]
        app.launch()
        let record = app.staticTexts["face-id-primer"]
        var steps: [String] = []
        let deadline = Date().addingTimeInterval(60)
        while Date() < deadline {
            steps = record.exists ? record.label.split(separator: " ").map(String.init) : []
            if steps.contains(where: { $0 == "granted" || $0.hasPrefix("refused:") }) { break }
            if steps.contains("prompt") { Self.post("com.apple.BiometricKit_Sim.pearl.match") }
            Thread.sleep(forTimeInterval: 1)
        }
        XCTContext.runActivity(named: "The simulator's first Face ID request: \(steps)") { _ in }
    }

    private func pairWithTheQR(_ qr: String) async throws {
        app.launchArguments = launch + ["-FincoUITestQR", qr]
        app.launch()
        XCTAssertTrue(pairTitle.waitForExistence(timeout: 30), "a new install opens on the pairing screen")
        keep("01-pair")
        app.buttons["scan-button"].tap()
        let scan = app.buttons["test-scan"]
        XCTAssertTrue(scan.waitForExistence(timeout: 10), "«Escanear el código» opens the scanner")
        keep("02-scanner")
        try await expectCoverInTheSwitcher("the scanner")
        XCTAssertTrue(scan.waitForExistence(timeout: 10), "coming back finds the scanner open")
        scan.tap()
        XCTAssertTrue(enter.waitForExistence(timeout: doorAndWebKit), "the QR opens the door's entry page inside the app")
        keep("03-entry")
        enter.tap()
        XCTAssertTrue(waitAsks(1, timeout: doorAndWebKit), "storing the door's session asks Face ID to read it back")
        XCTAssertTrue(lockScreen.exists, "the lock screen shows while Face ID is asked")
        XCTAssertEqual(app.webViews.count, 0, "no page shows while Face ID is asked")
        keep("04-locked-while-pairing")
        XCTAssertEqual(keychainReads(), [], "Face ID's request waits for a face: nothing has answered it")

        let refused = app.staticTexts["lock-message"]
        XCTAssertTrue(waitPromptOverTheApp(timeout: 30), "Face ID's prompt comes over the app: \(coverAndFaceID())")
        let cancel = failFace(until: refused, timeout: 40)
        keep("05-face-not-matched")
        XCTAssertEqual(app.webViews.count, 0, "a face that does not match opens no page")
        XCTAssertTrue(lockScreen.exists, "a face that does not match leaves the app locked")
        if let cancel {
            cancel.tap()
        } else if !refused.exists {
            attachTree("05b-no-cancel-button")
            XCTFail("the system's Face ID prompt offers no Cancelar after a face that does not match")
        }
        XCTAssertTrue(refused.waitForExistence(timeout: 20), "a cancelled Face ID says so on the lock screen")
        XCTAssertNil(Self.refusedFaceFault(keychainReads()), "\(keychainReads())")
        XCTAssertEqual(asks(), 1, "a cancelled Face ID is not asked again by itself")
        XCTAssertEqual(app.webViews.count, 0, "a cancelled Face ID opens no page")
        keep("06-face-cancelled")
        app.buttons["unlock-button"].tap()
        XCTAssertTrue(waitAsks(2, timeout: 30), "«Abrir con Face ID» asks again")
        XCTAssertTrue(matchFace(until: cards, timeout: 90), "a matching face opens «Tus tarjetas» inside the app")
        keep("07-cards")
        let rows = try await devices()
        XCTAssertEqual(rows.filter { $0["estado"] as? String == "viva" }.count, 1, "«Aparatos» lists the app as one live browser: \(rows)")
    }

    private func everyStartAsksFaceID() {
        relaunch()
        XCTAssertTrue(waitAsks(1, timeout: 30), "opening the app asks Face ID")
        XCTAssertTrue(lockScreen.exists, "the lock screen shows first")
        XCTAssertEqual(app.webViews.count, 0, "no page before Face ID passes")
        keep("08-locked-on-start")
        XCTAssertTrue(matchFace(until: cards, timeout: 90), "Face ID opens «Tus tarjetas»")
    }

    /// Face ID passes and the read after it is refused. In the CI journey the Simulator's Keychain returned the item
    /// for this read, so the test build injects errSecInteractionNotAllowed in place of the Keychain's answer; the
    /// record still reads, from the query itself, that it carries the context the read was handed and forbids
    /// interaction, though not whether that context is the one Face ID answered. The app stays locked, with no page and
    /// no session check, until «Abrir con Face ID» asks again; the same lock also offers to pair again.
    private func aReadRefusedAfterFaceID() async throws {
        app.terminate()
        app.launchArguments = launch + ["-FincoUITestKeychainReadRefused"]
        app.launch()
        XCTAssertTrue(waitAsks(1, timeout: 30), "opening the app asks Face ID")
        let checks = try await control.get("/probe")
        let probes = try XCTUnwrap(checks["probes"] as? Int)
        let refused = app.staticTexts["lock-message"]
        XCTAssertTrue(matchFace(until: refused, timeout: 90), "a read refused after Face ID locks the app")
        XCTAssertEqual(refused.label, "No se pudo confirmar que eres tú.")
        XCTAssertEqual(keychainReads(), ["granted", "no-interaction:injected:-25308"],
                       "Face ID passed; the read's query, its context forbidding interaction, got the injected refusal")
        // The app's record from its own ask, not from when this test read the count: Face ID's prompt raised the cover,
        // and its lift may come after the lock's message.
        let sinceTheAsk = { Array(self.coverAndFaceID().drop { $0 != "ask" }) }
        let deadline = Date().addingTimeInterval(20)
        while sinceTheAsk().last == "raise" && Date() < deadline { try await Task.sleep(for: .milliseconds(500)) }
        let record = sinceTheAsk()
        XCTAssertNil(Self.refusedReadCoverFault(record), "\(record)")
        try await Task.sleep(for: .seconds(5))
        XCTAssertEqual(sinceTheAsk(), record, "nothing raised the cover or asked while the lock waited")
        XCTAssertEqual(keychainReads().count, 2, "and nothing read the Keychain")
        XCTAssertEqual(asks(), 1, "the refused read asked no Face ID of its own")
        XCTAssertTrue(lockScreen.exists)
        XCTAssertEqual(app.webViews.count, 0, "a refused read opens no page")
        let unchecked = try await control.get("/probe")
        XCTAssertEqual(unchecked["probes"] as? Int, probes, "a refused read asks the Mac nothing")
        XCTAssertTrue(app.buttons["lock-pair-again"].exists, "a lock that could not open the pairing offers pairing again")
        let note = app.staticTexts["lock-pair-again-note"]
        XCTAssertTrue(note.exists, "and says before the tap what pairing again gives up")
        XCTAssertTrue(note.label.hasPrefix("Volver a emparejar olvida el emparejamiento de «"), note.label)
        XCTAssertTrue(note.label.hasSuffix(" en este iPhone: necesitarás un código nuevo de «Aparatos». No cierra la sesión en tu Mac."),
                      note.label)
        keep("08b-keychain-refused-the-read")
        app.buttons["unlock-button"].tap()
        XCTAssertTrue(waitAsks(2, timeout: 30), "«Abrir con Face ID» asks again")
        XCTAssertTrue(matchFace(until: cards, timeout: 90), "Face ID and a read the Keychain takes open «Tus tarjetas»")
        XCTAssertEqual(keychainReads().dropFirst(2), ["granted", "no-interaction:0"],
                       "the retry's query, its context forbidding interaction, got the item from the Keychain")
        let checked = try await control.get("/probe")
        XCTAssertEqual(checked["probes"] as? Int, probes + 1, "through one session check")

        // A Keychain item that no longer opens, as a new Face ID enrolment may leave it, fails every read the same way
        // and may outlive deleting the app: the lock's way out is pairing again, not reinstalling.
        app.terminate()
        app.launchArguments = launch + ["-FincoUITestKeychainReadRefused"]
        app.launch()
        XCTAssertTrue(waitAsks(1, timeout: 30))
        XCTAssertTrue(lockScreen.exists)
        XCTAssertFalse(app.buttons["lock-pair-again"].exists, "the lock Face ID is asked over does not offer it")
        XCTAssertFalse(note.exists)
        XCTAssertTrue(matchFace(until: refused, timeout: 90), "the same refused read locks the app again")
        let pairAgain = app.buttons["lock-pair-again"]
        XCTAssertTrue(pairAgain.waitForExistence(timeout: 10))
        pairAgain.tap()
        XCTAssertTrue(pairTitle.waitForExistence(timeout: 10), "pairing again leaves the lock")
        XCTAssertEqual(pairTitle.label, "Empareja este iPhone otra vez")
        XCTAssertEqual(asks(), 1, "forgetting the pairing asks no Face ID")
        XCTAssertEqual(app.webViews.count, 0, "and opens no page")
        let forgotten = try await control.get("/probe")
        XCTAssertEqual(forgotten["probes"] as? Int, probes + 1, "and asks the Mac nothing")
        keep("08c-lock-offers-pairing-again")
        relaunch()
        XCTAssertTrue(pairTitle.waitForExistence(timeout: 30), "the next start opens the pairing screen, not the lock")
        XCTAssertEqual(pairTitle.label, "Empareja este iPhone con tu Mac")
        XCTAssertFalse(lockScreen.exists, "the Keychain item is gone")
    }

    private func theSwitcherShowsTheCoverOverTheCards() async throws {
        let before = asks(), lifted = lifts()
        try await expectCoverInTheSwitcher("«Tus tarjetas»")
        XCTAssertTrue(cards.waitForExistence(timeout: 20), "coming back soon shows «Tus tarjetas» again")
        XCTAssertEqual(asks(), before, "a trip under five minutes does not ask Face ID")
        XCTAssertTrue(waitLifts(lifted + 1, timeout: 10), "coming back soon lifts the cover once")
        XCTAssertEqual(uncovered(), "web 1", "it lifts over the same page")
    }

    private func aMacThatDoesNotAnswer() async throws {
        let before = asks()
        _ = try await control.get("/door/stop")
        XCTAssertTrue(cards.waitForExistence(timeout: 10), "«Tus tarjetas» links «Hechas»")
        XCTAssertTrue(follow(cards, until: { outage.exists }, timeout: doorAndWebKit),
                      "a stopped door (502 from tailscale serve) shows «Tu Mac no contesta»")
        XCTAssertEqual(app.descendants(matching: .any).matching(identifier: "outage-check").count, 4,
                       "the screen lists the four things to check")
        XCTAssertEqual(app.webViews.count, 0, "no raw error page")
        keep("09-outage-door-stopped")

        _ = try await control.get("/tailscale/refuse")
        app.buttons["retry-button"].tap()
        try await Task.sleep(for: .seconds(2))
        XCTAssertTrue(outage.waitForExistence(timeout: 30), "a refused connection, as with Tailscale off, shows it too")
        keep("10-outage-refused")

        _ = try await control.get("/tailscale/hang")
        app.buttons["retry-button"].tap()
        XCTAssertTrue(app.descendants(matching: .any)["connecting"].waitForExistence(timeout: 5), "trying again waits for the Mac")
        keep("11-connecting")
        XCTAssertTrue(outage.waitForExistence(timeout: 40), "a Mac that never answers shows it after the timeout")
        keep("12-outage-timeout")

        _ = try await control.get("/tailscale/pass")
        _ = try await control.get("/door/start")
        app.buttons["retry-button"].tap()
        XCTAssertTrue(cards.waitForExistence(timeout: 30), "trying again with the door back opens «Tus tarjetas»")
        XCTAssertEqual(asks(), before, "trying again does not ask Face ID")
    }

    /// «Anota un gasto» against the real door: a «Gasto» key from «Aparatos» paired by its QR, an expense noted and settled
    /// by the door (noted, or in «Por revisar»), a key «Aparatos» revokes that keeps the expense in the queue across a restart,
    /// and pairing again, which sends what waited.
    private func notingAnExpenseWithTheGastoKey() async throws {
        _ = try await control.get("/gasto/revoke")
        let firstPairing = try await control.get("/gasto/pair")
        let first = try XCTUnwrap(firstPairing["url"] as? String, "«Aparatos» gives the «Gasto» QR's text")
        openGasto(launching: ["-FincoUITestGastoReset", "-FincoUITestGastoQR", first])
        XCTAssertTrue(app.staticTexts["gasto-pair-title"].waitForExistence(timeout: 10), "the screen shows the key's pairing")
        XCTAssertFalse(app.textFields["gasto-text"].exists, "with no key there is nothing to note yet")
        keep("41-gasto-no-key")
        scanGastoQR()
        let paired = app.staticTexts["gasto-status"]
        XCTAssertTrue(paired.waitForExistence(timeout: doorAndWebKit), "the door gives the key")
        XCTAssertEqual(paired.label, "Listo: este iPhone ya anota gastos en Hogar 1.")
        let keys = try await control.get("/gasto/keys")
        XCTAssertEqual(keys["live"] as? Int, 1, "«Aparatos» lists the key as live")
        XCTAssertFalse(app.staticTexts["gasto-home-question"].exists, "one household is not asked")
        keep("37-gasto-paired")

        note("230 tacos amex")
        let settled = NSPredicate(format: "label IN %@", ["Anotado: 230 tacos amex", "Por revisar: 230 tacos amex"])
        let result = app.staticTexts.matching(settled).firstMatch
        XCTAssertTrue(result.waitForExistence(timeout: doorAndWebKit), "the door's own words, noted or in «Por revisar»")
        XCTAssertFalse(app.staticTexts["gasto-waiting"].exists, "a settled line leaves the queue")
        keep("38-gasto-noted")

        _ = try await control.get("/gasto/revoke")
        note("17 té amex")
        let stopped = app.staticTexts["gasto-problem"]
        XCTAssertTrue(stopped.waitForExistence(timeout: doorAndWebKit), "a refused key says the iPhone stopped being paired")
        XCTAssertTrue(stopped.label.contains("dejó de estar emparejado"), stopped.label)
        XCTAssertFalse(stopped.label.contains("espera"), "the count is in its own line, once: \(stopped.label)")
        XCTAssertEqual(app.staticTexts["gasto-waiting"].label, "En este iPhone espera 1 gasto.")
        XCTAssertEqual(app.staticTexts["gasto-pair-title"].label, "Emparejar otra vez", "and offers pairing again")
        keep("39-gasto-refused-key-kept")

        // The queue is a file: the expense is still there after the app ends, and pairing again sends it.
        let secondPairing = try await control.get("/gasto/pair")
        let second = try XCTUnwrap(secondPairing["url"] as? String)
        openGasto(launching: ["-FincoUITestGastoQR", second])
        XCTAssertEqual(app.staticTexts["gasto-waiting"].label, "En este iPhone espera 1 gasto.", "the queue outlives the app")
        scanGastoQR()
        let sent = NSPredicate(format: "label IN %@", ["Anotado: 17 té amex", "Por revisar: 17 té amex"])
        XCTAssertTrue(app.staticTexts.matching(sent).firstMatch.waitForExistence(timeout: doorAndWebKit),
                      "pairing again sends what waited, and the door settles it")
        XCTAssertTrue(waitGone(app.staticTexts["gasto-waiting"], timeout: 10), "nothing waits any more")
        keep("40-gasto-paired-again")
    }

    /// The board's «Anotar gasto» page offers «Conectar el atajo «Gasto»»; the link it then shows is taken by the app in place of
    /// Shortcuts: «Anota un gasto» opens and the door's key is paired, under the name the household's page says. A second
    /// household's key, typed by its code, goes by its row, «Hogar 2», since the app never opened its door, and «¿En qué
    /// hogar?» then names each household.
    private func theGastoLinkOfThePhonePage() async throws {
        _ = try await control.get("/gasto/revoke")
        guard openTheBoard() else { return }
        let note = app.webViews.links["Anotar gasto"].firstMatch
        let connect = app.webViews.buttons["Conectar el atajo «Gasto»"].firstMatch
        XCTAssertTrue(follow(note, until: { connect.exists }, timeout: doorAndWebKit), "«Anotar gasto» offers «Conectar el atajo «Gasto»»")
        let link = app.webViews.links["Abrir «Gasto emparejar»"].firstMatch
        XCTAssertTrue(follow(connect, until: { link.exists }, timeout: doorAndWebKit), "the page opens a pairing window and shows its link")
        link.tap()
        XCTAssertTrue(app.descendants(matching: .any)["gasto-screen"].waitForExistence(timeout: 20), "the app takes the link and opens «Anota un gasto»")
        let paired = app.staticTexts["gasto-status"]
        XCTAssertTrue(paired.waitForExistence(timeout: doorAndWebKit), "the door gives the key")
        XCTAssertEqual(paired.label, "Listo: este iPhone ya anota gastos en Hogar de Capitán sintético.",
                       "the household opened in the app goes by the name its page says")
        let keys = try await control.get("/gasto/keys")
        XCTAssertEqual(keys["live"] as? Int, 1, "«Aparatos» lists the key as live")
        keep("42-gasto-page-link-paired")

        let started = try await control.get("/second/start")
        XCTAssertEqual(started["second"] as? String, "started")
        let secondPairing = try await control.get("/second/gasto/pair")
        let secondLink = try XCTUnwrap((secondPairing["url"] as? String).flatMap { URL(string: $0) }, "the second household's «Gasto» QR")
        XCTAssertEqual(secondLink.port, 8194, "the second household's «Gasto» QR names its own door: \(secondLink)")
        let mac = try XCTUnwrap(secondLink.host)
        let code = try XCTUnwrap(secondPairing["code"] as? String)
        app.buttons["gasto-pair-open"].tap()
        let address = app.textFields["gasto-address"]
        XCTAssertTrue(address.waitForExistence(timeout: 10), "«Emparejar otro hogar» opens the key's pairing")
        // The address first, while no keyboard covers it. A tap at the field's right edge puts the cursor after the Mac's
        // name the field already holds, so the deletes clear all of it.
        address.coordinate(withNormalizedOffset: CGVector(dx: 0.98, dy: 0.5)).tap()
        if let held = address.value as? String, !held.isEmpty, held != address.placeholderValue {
            address.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: held.count))
        }
        address.typeText("\(mac):8194")
        let codeField = app.textFields["gasto-code"]
        codeField.tap()
        codeField.typeText(code)
        app.typeText("\n")
        XCTAssertTrue(waitGone(app.keyboards.firstMatch, timeout: 10), "Return puts the keyboard away")
        app.buttons["gasto-pair"].tap()
        let pairedSecond = app.staticTexts.matching(NSPredicate(format: "label == %@", "Listo: este iPhone ya anota gastos en Hogar 2.")).firstMatch
        XCTAssertTrue(pairedSecond.waitForExistence(timeout: doorAndWebKit), "a door the app never opened goes by its row: \(paired.label)")
        XCTAssertTrue(app.staticTexts["gasto-home-question"].waitForExistence(timeout: 10), "with two households the screen asks «¿En qué hogar?»")
        XCTAssertTrue(app.buttons["gasto-home-8094"].label.contains("Hogar de Capitán sintético"),
                      "the first household by its page's name: \(app.buttons["gasto-home-8094"].label)")
        XCTAssertTrue(app.buttons["gasto-home-8194"].label.contains("Hogar 2"), "the second by its row: \(app.buttons["gasto-home-8194"].label)")
        keep("47-gasto-two-households")
        _ = try await control.get("/second/stop")
    }

    /// The app started with `arguments` on whatever screen offers «Anota un gasto», and the screen open.
    private func openGasto(launching arguments: [String]) {
        app.terminate()
        app.launchArguments = launch + arguments
        app.launch()
        let open = app.buttons["gasto-open"]
        XCTAssertTrue(open.waitForExistence(timeout: 60), "the start screen offers «Anota un gasto»")
        open.tap()
        XCTAssertTrue(app.descendants(matching: .any)["gasto-screen"].waitForExistence(timeout: 10), "«Anota un gasto» opens")
    }

    /// «Escanear el QR de «Gasto»» reads the test build's text in place of the camera.
    private func scanGastoQR() {
        app.buttons["gasto-scan"].tap()
        let stand = app.buttons["test-scan"]
        XCTAssertTrue(stand.waitForExistence(timeout: 10), "the scanner's stand-in button")
        stand.tap()
    }

    /// Return sends the line, as Siri's phrase does through the same queue.
    private func note(_ text: String) {
        let field = app.textFields["gasto-text"]
        XCTAssertTrue(field.waitForExistence(timeout: 10), "the screen offers the expense field once it holds a key")
        field.tap()
        field.typeText(text + "\n")
    }

    private func aDoorLinkAndItsFileField() async throws {
        guard openTheBoard() else { return }
        let statements = app.webViews.staticTexts["Tus estados de cuenta"].firstMatch
        XCTAssertTrue(follow(sendStatement, until: { statements.exists }, timeout: doorAndWebKit),
                      "«Mandar estado» opens «Tus estados de cuenta» inside the app")
        XCTAssertNotEqual(XCUIApplication(bundleIdentifier: "com.apple.mobilesafari").state, .runningForeground,
                          "a door page never goes to Safari")
        keep("13-statements")
        let named = NSPredicate(format: "label BEGINSWITH 'estado-inventado'")
        guard openPicker(showing: named) != nil else { return }
        keep("14-picker")
        try await expectCoverInTheSwitcher("the file picker")
        // iOS may keep the picker open or close it while the app is away; the PDF is picked from it either way.
        guard let file = systemElement(named, timeout: 5) ?? openPicker(showing: named) else { return }
        keep("15-picker-file")
        file.tap()
        // The field takes several files, so the picker asks to confirm the selection.
        systemElement(NSPredicate(format: "label IN %@", ["Abrir", "Open"]), of: .button, timeout: 5)?.tap()
        let send = app.webViews.buttons["Mandar a la Mac"].firstMatch
        XCTAssertTrue(reveal(send), "back on the page, its send button shows")
        let unsent = try await control.get("/received")
        let earlier = try XCTUnwrap(unsent["posts"] as? Int)
        send.tap()
        let answer = app.webViews.staticTexts.matching(NSPredicate(format: "label CONTAINS 'llegó a la bandeja de tu Mac'")).firstMatch
        XCTAssertTrue(answer.waitForExistence(timeout: 30), "the door answers inside the app that the PDF reached the Mac")
        keep("16-statement-sent")
        let tray = try await control.get("/received")
        XCTAssertEqual((tray["pdfs"] as? [String])?.count, 1, "the household's statements tray holds the PDF: \(tray)")
        XCTAssertEqual(tray["posts"] as? Int, earlier + 1, "one tap sent «Mandar a la Mac» once: \(tray)")

        // iOS ends the page's process while it shows the answer to «Mandar a la Mac»: the last page read comes back,
        // and the PDF is not sent again.
        guard let page = waitPageProcess(timeout: 30) else {
            XCTFail("the test build names the process the answer's page runs in, so nothing else is ended")
            return
        }
        let end = try await control.get("/page/end?pid=\(page)")
        XCTAssertEqual(end["ended"] as? Int, page, "the test host ended the page's own process: \(end)")
        XCTAssertTrue(waitGone(answer, timeout: 30), "the answer's page went with its process")
        XCTAssertTrue(app.webViews.staticTexts["Tus estados de cuenta"].firstMatch.waitForExistence(timeout: 30),
                      "«Tus estados de cuenta» comes back, the last page read")
        XCTAssertFalse(answer.exists, "as read, not as the answer to the form")
        XCTAssertEqual(outage.exists, false)
        XCTAssertNotNil(waitPageProcess(besides: page, timeout: 30), "the page came back in a new process, named after it loaded")
        keep("16b-statements-after-the-page-ended")
        let after = try await control.get("/received")
        XCTAssertEqual(after["posts"] as? Int, earlier + 1, "the door received no second «Mandar a la Mac»")
        XCTAssertEqual((after["pdfs"] as? [String])?.count, 1, "the tray still holds one PDF: \(after)")
    }

    /// An invented page the test host serves in place of «Tus tarjetas», and a redirect in place of the session check's
    /// answer: the page's dialog under the app switcher's cover, a navigation the person did not tap, a link they tap
    /// to an invented address, and a session check that does not follow the redirect. No page of the household changes.
    private func theBoundariesOfAnInventedPage() async throws {
        _ = try await control.get("/lab/on")
        relaunch()
        XCTAssertTrue(waitAsks(1, timeout: 30))
        guard matchFace(until: inventedPage, timeout: 90) else {
            keep("invented-page-not-opened")
            _ = try await control.get("/lab/off")
            return XCTFail("the invented page did not open, so this step cannot run")
        }
        let lab = try await control.get("/lab")
        XCTAssertEqual(lab["redirected"] as? Int, 1, "the session check of this launch received the door's redirect")
        XCTAssertEqual(lab["followed"] as? Int, 0, "the session check takes the door's redirect as its answer and never follows it")
        keep("17-invented-page")

        app.webViews.buttons["Preguntar"].firstMatch.tap()
        XCTAssertTrue(app.alerts.firstMatch.waitForExistence(timeout: 10), "the page's confirm() shows as the app's dialog")
        keep("18-dialog")
        try await expectCoverInTheSwitcher("a page's dialog")
        XCTAssertTrue(app.webViews.staticTexts["Respuesta: no"].firstMatch.waitForExistence(timeout: 20),
                      "leaving the app answered the dialog as cancelled")
        XCTAssertFalse(app.alerts.firstMatch.exists, "no dialog waits after coming back")
        keep("19-dialog-cancelled-on-leaving")

        app.webViews.buttons["Navegar sola"].firstMatch.tap()
        XCTAssertTrue(app.webViews.staticTexts["Navegación pedida"].firstMatch.waitForExistence(timeout: 10))
        try await Task.sleep(for: .seconds(3))
        XCTAssertNotEqual(safari.state, .runningForeground, "a navigation nobody tapped does not leave the app")
        XCTAssertTrue(inventedPage.exists, "the page stays where it was")

        let before = asks()
        app.webViews.links["Enlace externo inventado"].firstMatch.tap()
        XCTAssertTrue(safari.wait(for: .runningForeground, timeout: 30), "a link the person taps to another site goes to iOS, which opens it")
        keep("20-link-out", of: safari)
        safari.terminate()
        app.activate()
        XCTAssertTrue(inventedPage.waitForExistence(timeout: 20), "coming back finds the same page")
        XCTAssertEqual(asks(), before, "a short trip to another app does not ask Face ID")
        _ = try await control.get("/lab/off")
    }

    /// `mine` is the app's own browser row, the only one live when the case starts.
    private func signingOutAndPairingByCode(mine: String) async throws {
        let start = try await rowIDs()
        let salir = app.webViews.buttons["Salir"].firstMatch
        XCTAssertTrue(reveal(salir, towardTheTop: true), "the door's pages offer «Salir»")
        salir.tap()
        XCTAssertTrue(pairTitle.waitForExistence(timeout: 30), "«Salir» ends on the app's own pairing screen")
        XCTAssertEqual(pairTitle.label, "Empareja este iPhone con tu Mac")
        XCTAssertEqual(app.webViews.count, 0, "not the door's entry page")
        let signedOut = try await row(mine)
        XCTAssertEqual(signedOut["estado"] as? String, "revocada", "«Salir» closed the app's session at the door")
        relaunch()
        XCTAssertTrue(pairTitle.waitForExistence(timeout: 30), "after «Salir» the app starts on the pairing screen")
        XCTAssertEqual(asks(), 0, "with no pairing kept, nothing asks Face ID")
        keep("21-signed-out")

        let code = try await drawCode()
        typeCode(Self.anotherCode(than: code))
        XCTAssertTrue(enter.waitForExistence(timeout: doorAndWebKit), "a code of the right shape opens the entry page")
        enter.tap()
        let denied = app.webViews.staticTexts.matching(NSPredicate(format: "label CONTAINS 'No se pudo entrar (codigo-incorrecto)'")).firstMatch
        XCTAssertTrue(denied.waitForExistence(timeout: doorAndWebKit), "a code the door did not draw shows the door's refusal")
        keep("22-entry-refused")
        XCTAssertEqual(asks(), 0, "a refused code asks no Face ID")
        XCTAssertFalse(cards.exists, "a refused code does not open «Tus tarjetas»")
        let afterRefusal = try await statesSince(start)
        XCTAssertEqual(afterRefusal, [], "a refused code opens no session")
        app.buttons["entry-cancel"].tap()
        XCTAssertTrue(pairTitle.waitForExistence(timeout: 10), "«Cancelar» goes back to the pairing screen")

        _ = try await control.get("/tailscale/refuse")
        typeCode(code)
        XCTAssertTrue(outage.waitForExistence(timeout: doorAndWebKit), "an entry page the Mac does not answer shows «Tu Mac no contesta»")
        keep("23-entry-mac-unreachable")
        app.buttons["outage-cancel"].tap()
        XCTAssertTrue(pairTitle.waitForExistence(timeout: 10), "«Cancelar» there goes back to the pairing screen")
        XCTAssertEqual(asks(), 0, "an entry page that never came asks no Face ID")
        _ = try await control.get("/tailscale/pass")

        // A new code: the door keeps a pairing window open two minutes.
        let fresh = try await drawCode()
        typeCode(fresh)
        XCTAssertTrue(enter.waitForExistence(timeout: doorAndWebKit), "the right code opens the entry page")
        let posted = try await entries()
        _ = try await control.get("/door/stop")
        enter.tap()
        XCTAssertTrue(outage.waitForExistence(timeout: doorAndWebKit), "an «Entrar» the Mac does not answer shows «Tu Mac no contesta»")
        keep("24-entry-interrupted")
        XCTAssertEqual(asks(), 0, "an «Entrar» that opened no session asks no Face ID")
        _ = try await control.get("/door/start")
        app.buttons["retry-button"].tap()
        XCTAssertTrue(enter.waitForExistence(timeout: doorAndWebKit), "«Intentar otra vez» loads the entry page again")
        let retried = try await entries()
        XCTAssertEqual(retried, posted, "trying again sent no «Entrar» by itself")
        enter.tap()
        XCTAssertTrue(waitAsks(1, timeout: doorAndWebKit), "storing the new session asks Face ID to read it back")
        XCTAssertTrue(matchFace(until: cards, timeout: 90), "the right code pairs and opens «Tus tarjetas»")
        keep("25-paired-by-code")
        let answered = try await entries(), paired = try await statesSince(start), old = try await row(mine)
        XCTAssertEqual(answered, posted + 1, "the door answered one «Entrar» for that code")
        XCTAssertEqual(paired, ["viva"], "«Aparatos» lists a new row live")
        XCTAssertEqual(old["estado"] as? String, "revocada", "beside the signed-out row")

        // On one runner the store's notice that «Salir» took the session cookie out had not come 30 s later.
        let byCode = try await newestLiveRow()
        app.terminate()
        app.launchArguments = launch + ["-FincoUITestNoCookieNotices"]
        app.launch()
        XCTAssertTrue(waitAsks(1, timeout: 30), "opening the app asks Face ID")
        XCTAssertTrue(matchFace(until: cards, timeout: 90), "Face ID opens «Tus tarjetas» on the pairing by code")
        XCTAssertTrue(reveal(salir, towardTheTop: true), "the door's pages offer «Salir»")
        salir.tap()
        XCTAssertTrue(pairTitle.waitForExistence(timeout: 30),
                      "with no notice that the cookie left, the door's answer ends «Salir» on the pairing screen")
        XCTAssertEqual(pairTitle.label, "Empareja este iPhone con tu Mac", "the same screen as the first «Salir»")
        XCTAssertEqual(app.webViews.count, 0, "not the door's entry page")
        let closed = try await row(byCode)
        XCTAssertEqual(closed["estado"] as? String, "revocada", "that «Salir» closed the session at the door")
    }

    /// The page's own household link on «Tus tarjetas» («name ▾»): the app answers it with its own list of pairings.
    private var householdLink: XCUIElement {
        // The ▾ is aria-hidden, so the link's name is the household's own name the page draws: «Hogar de …».
        app.webViews.links.matching(NSPredicate(format: "label BEGINSWITH 'Hogar de'")).firstMatch
    }

    private func openHouseholds() {
        XCTAssertTrue(householdLink.waitForExistence(timeout: 30), "«Tus tarjetas» draws its household link")
        householdLink.tap()
        XCTAssertTrue(app.buttons["pair-another"].waitForExistence(timeout: 10), "the app's own list opens, not the door's page")
    }

    /// The app's own record of which household's door is open: its door's id, the Mac's name and the door's port.
    private func householdID() -> String { app.staticTexts["household-id"].label }

    /// Two invented households on one invented Mac, on two doors (8094 and 8194) with their own cookies: the first is
    /// open on «Tus tarjetas» when this starts. One pairing shows no list of households, the second household
    /// pairs from the page's own household link, the app's list then names both and only both, each opens with its own Face ID, and «Salir» in one
    /// ends only that household's session.
    private func twoHouseholdsOnTwoDoors() async throws {
        let mac = try XCTUnwrap(self.mac, "the first pairing named the Mac")
        XCTAssertTrue(householdLink.waitForExistence(timeout: 30), "«Tus tarjetas» names the household with its own link")
        XCTAssertEqual(householdID(), "\(mac):8094", "the first household's door is the one open")
        keep("43-one-household")
        openHouseholds()
        XCTAssertTrue(app.buttons["household-people"].exists, "the list offers the open household's people")
        XCTAssertFalse(app.buttons["household-8094"].exists, "an iPhone with one pairing shows no household to choose")
        XCTAssertTrue(app.staticTexts["household-open"].exists || app.otherElements["household-open"].exists, "it shows the open household as a plain row")
        app.buttons["pair-another"].tap()
        XCTAssertTrue(pairTitle.waitForExistence(timeout: 10), "«Emparejar otro hogar» opens the pairing screen")
        XCTAssertTrue(app.buttons["pair-back"].exists, "with a household paired, the pairing screen offers the way back")

        // The second household's door, its own «Aparatos» and a code that only it drew.
        let started = try await control.get("/second/start")
        XCTAssertEqual(started["second"] as? String, "started")
        let pair = try await control.get("/second/pair")
        let qr = try XCTUnwrap(pair["url"] as? String)
        XCTAssertEqual(URL(string: qr)?.port, 8194, "the second household's QR names its own door: \(qr)")
        let code = try XCTUnwrap(pair["code"] as? String)
        let address = app.textFields["address-field"]
        // A tap at the field's right edge puts the cursor after the Mac's name the field already holds, so the deletes clear all of it.
        address.coordinate(withNormalizedOffset: CGVector(dx: 0.98, dy: 0.5)).tap()
        if let held = address.value as? String, !held.isEmpty, held != address.placeholderValue {
            address.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: held.count))
        }
        address.typeText("\(mac):8194")
        typeCode(code)
        XCTAssertTrue(enter.waitForExistence(timeout: doorAndWebKit), "the second household's code opens its entry page")
        let asked = asks()
        enter.tap()
        XCTAssertTrue(waitAsks(asked + 1, timeout: doorAndWebKit), "storing the second session asks Face ID to read it back")
        XCTAssertTrue(matchFace(until: cards, timeout: 90), "the second household opens on its own «Tus tarjetas»")
        XCTAssertEqual(householdID(), "\(mac):8194", "the second household's door is the one open")
        XCTAssertTrue(app.webViews.links.matching(NSPredicate(format: "label == 'Hogar de los padres'")).firstMatch.waitForExistence(timeout: 10),
                      "the second household's page says the name the list gives it")
        keep("44-second-household")

        // Each door holds one session of this iPhone, and the second pairing opened none at the first.
        let firstRows = try await devices().filter { $0["estado"] as? String == "viva" }
        let secondRows = try await control.get("/second/devices")
        let secondLive = (secondRows["rows"] as? [[String: Any]] ?? []).filter { $0["estado"] as? String == "viva" }
        XCTAssertEqual(firstRows.count, 1, "the first household's «Aparatos» lists one live browser")
        XCTAssertEqual(secondLive.count, 1, "the second household's «Aparatos» lists one live browser")

        // The Keychain took the second household's name, and a new start lists both by it and opens the last one with its own Face ID.
        XCTAssertTrue(app.staticTexts["household-rename"].label.hasSuffix(":8194=0"),
                      "the Keychain took the name on the second item: \(app.staticTexts["household-rename"].label)")
        relaunch()
        XCTAssertTrue(waitAsks(1, timeout: 30), "a start with two pairings asks one Face ID")
        XCTAssertTrue(matchFace(until: cards, timeout: 90), "and opens the household that was open")
        XCTAssertEqual(householdID(), "\(mac):8194", "the last household is the one that opens")
        openHouseholds()
        XCTAssertTrue(app.buttons["household-8194"].waitForExistence(timeout: 10))
        XCTAssertTrue(app.buttons["household-8194"].label.contains("Hogar de los padres"),
                      "a new start lists the second household by the name its door said: \(app.buttons["household-8194"].label)")
        XCTAssertTrue(app.buttons["household-8094"].label.contains("Hogar de Capitán sintético"),
                      "and the first by the name its own page says: \(app.buttons["household-8094"].label)")
        XCTAssertTrue(app.buttons["pair-another"].exists, "and «Emparejar otro hogar»")
        XCTAssertEqual(app.buttons.matching(NSPredicate(format: "identifier MATCHES 'household-[0-9]+'")).count, 2,
                       "it lists this iPhone's pairings and no other")
        keep("45-switcher")
        let beforeSwitch = asks()
        app.buttons["household-8094"].tap()
        XCTAssertTrue(waitAsks(beforeSwitch + 1, timeout: 60), "opening another household asks Face ID")
        XCTAssertTrue(matchFace(until: cards, timeout: 90), "the first household opens on its own «Tus tarjetas»")
        XCTAssertEqual(householdID(), "\(mac):8094")
        let afterFirst = try await devices().filter { $0["estado"] as? String == "viva" }
        XCTAssertEqual(afterFirst.count, 1, "switching opened no other session at the first door")

        // «Salir» in the second household ends only that household's session.
        openHouseholds()
        app.buttons["household-8194"].tap()
        XCTAssertTrue(matchFace(until: cards, timeout: 90), "the second household opens again")
        XCTAssertEqual(householdID(), "\(mac):8194")
        let salir = app.webViews.buttons["Salir"].firstMatch
        XCTAssertTrue(reveal(salir, towardTheTop: true), "the door's pages offer «Salir»")
        salir.tap()
        XCTAssertTrue(pairTitle.waitForExistence(timeout: 30), "«Salir» ends on the app's own pairing screen")
        let secondAfter = try await control.get("/second/devices")
        let secondStates = (secondAfter["rows"] as? [[String: Any]] ?? []).map { $0["estado"] as? String ?? "" }
        XCTAssertEqual(secondStates, ["revocada"], "«Salir» closed the second household's session at its door")
        let firstStill = try await devices().filter { $0["estado"] as? String == "viva" }
        XCTAssertEqual(firstStill.count, 1, "the first household's session stays live")
        XCTAssertTrue(app.buttons["pair-back"].exists, "the first household is still paired")
        keep("46-second-signed-out")
        let beforeBack = asks()
        app.buttons["pair-back"].tap()
        XCTAssertTrue(waitAsks(beforeBack + 1, timeout: 60), "going back asks Face ID")
        XCTAssertTrue(matchFace(until: cards, timeout: 90), "the first household opens, with no list: only one is paired")
        XCTAssertEqual(householdID(), "\(mac):8094")
        openHouseholds()
        XCTAssertFalse(app.buttons["household-8194"].exists, "a household signed out is no longer listed")
        _ = try await control.get("/second/stop")
        // «Personas de este hogar» lets the door's own «Tus hogares» page load, and the app's list closes.
        app.buttons["household-people"].tap()
        XCTAssertTrue(app.webViews.staticTexts["Tus hogares"].firstMatch.waitForExistence(timeout: 30), "the door's own «Tus hogares» page loads")
        XCTAssertFalse(app.buttons["pair-another"].exists, "and the app's list is closed")
    }

    /// `mine` is the app's own browser row, the only one live when the case starts.
    private func revokedInAparatos(mine: String) async throws {
        let start = try await rowIDs()
        let qr = try await control.get("/pair")["url"] as? String
        let host = qr.flatMap { URL(string: $0)?.host }
        let revoked = try await control.get("/revoke")["revoked"] as? Int
        XCTAssertEqual(revoked, 1, "«Aparatos» revokes the app's one live browser row")
        relaunch()
        XCTAssertTrue(waitAsks(1, timeout: 30))
        XCTAssertTrue(matchFace(until: pairTitle, timeout: 90), "a revoked session leads to the pairing screen")
        XCTAssertEqual(pairTitle.label, "Empareja este iPhone otra vez")
        XCTAssertTrue(app.buttons["scan-button"].exists, "with «Escanear el código»")
        XCTAssertEqual(app.textFields["address-field"].value as? String, host, "the Mac's name is already in its field")
        XCTAssertEqual(app.webViews.count, 0, "no page of the door")
        keep("26-pair-again")
        let afterRevoking = try await row(mine)
        XCTAssertEqual(afterRevoking["estado"] as? String, "revocada")

        // Before a new entry replaces it, the dead pairing has left the Keychain: the next start asks nothing.
        relaunch()
        XCTAssertTrue(pairTitle.waitForExistence(timeout: 30), "after a revocation the app starts on the pairing screen")
        XCTAssertEqual(asks(), 0, "with the dead pairing gone, nothing asks Face ID")
        let asked = asks()
        try await pairOnce()
        XCTAssertTrue(waitAsks(asked + 1, timeout: doorAndWebKit), "storing the new session asks Face ID to read it back")
        XCTAssertTrue(matchFace(until: cards, timeout: 90), "pairing again opens «Tus tarjetas»")
        let repaired = try await statesSince(start), old = try await row(mine)
        XCTAssertEqual(repaired, ["viva"], "«Aparatos» lists a new row live")
        XCTAssertEqual(old["estado"] as? String, "revocada", "beside the revoked one")
    }

    /// The test build's Keychain refuses the new pairing after the door spent its code: the app closes that session at
    /// the door and says whether the door confirmed it.
    private func aSessionThisIPhoneCannotKeep() async throws {
        app.terminate()
        app.launchArguments = launch + ["-FincoUITestKeychainRefuses"]
        app.launch()
        XCTAssertTrue(pairTitle.waitForExistence(timeout: 30))
        let start = try await rowIDs()

        try await pairOnce()
        XCTAssertTrue(problem.waitForExistence(timeout: doorAndWebKit), "the pairing screen says what became of the session")
        XCTAssertTrue(problem.label.contains("tu Mac ya cerró esa sesión"), problem.label)
        XCTAssertEqual(asks(), 0, "a session the iPhone did not keep asks no Face ID")
        keep("27-not-kept-closed")
        let closedAtTheDoor = try await statesSince(start)
        XCTAssertEqual(closedAtTheDoor, ["revocada"], "the door closed that session")

        _ = try await control.get("/signout/refuse")
        try await pairOnce()
        XCTAssertTrue(notice.waitForExistence(timeout: doorAndWebKit), "a close the door did not confirm leaves a notice")
        XCTAssertTrue(noticeText().contains("no confirmó que se cerró"), noticeText())
        let first = try await newestLiveRow()
        let linesFirst = noticeLines()
        XCTAssertEqual(linesFirst.count, 1, "one line for the one session that may be open: \(linesFirst)")
        let namedFirst = try await rowsNamed(by: linesFirst.first ?? "")
        XCTAssertEqual(namedFirst, [first], "the line names the moment of that session's «Entrar»")
        XCTAssertEqual(problem.exists, false, "the notice says it; the pairing screen keeps no other reason")
        keep("28-not-kept-left-open")
        let leftOpen = try await statesSince(start)
        XCTAssertEqual(leftOpen, ["revocada", "viva"])
        _ = try await control.get("/signout/pass")

        // «Cancelar» while the door's answer to that «Salir» is still to come, and the app ends before it: the notice
        // was kept before the door was asked, so the next start shows it beside the first, and with the largest text
        // both, «Entendido» and the pairing screen's own way forward stay within reach.
        _ = try await control.get("/signout/hold")
        let secondFrom = Date()
        try await pairOnce()
        let signOutHeld = try await waitHeldSignOut()
        let secondTo = Date()
        XCTAssertTrue(signOutHeld, "the app sent «Salir» for the session it could not keep")
        let second = try await newestLiveRow()
        app.buttons["entry-cancel"].tap()
        XCTAssertTrue(pairTitle.waitForExistence(timeout: 10), "«Cancelar» leaves at once")
        app.terminate()
        let lateSignOut = try await control.get("/signout/release")
        XCTAssertEqual(lateSignOut["delivered"] as? Bool, false, "the app ended before the answer")
        app.launchArguments = launch + ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"]
        app.launch()
        XCTAssertTrue(pairTitle.waitForExistence(timeout: 30))
        XCTAssertTrue(notice.waitForExistence(timeout: 10), "the next start shows the notice of the close nobody confirmed")
        let linesBoth = noticeLines()
        XCTAssertEqual(linesBoth.count, 2, "one line for each session that may be open: \(linesBoth)")
        XCTAssertEqual(linesBoth.first, linesFirst.first, "the earlier line stays as it was")
        // Both «Entrar» may have left in the same minute, so the new line is told by the moment its own left, which this
        // test read on the same clock, and not by «Aparatos»' rows.
        let interrupted = linesBoth.dropFirst().first ?? ""
        let givesItsMoment = try await line(interrupted, givesAMomentFrom: secondFrom, to: secondTo)
        XCTAssertTrue(givesItsMoment, "the new line gives the moment the interrupted close's «Entrar» left: \(interrupted)")
        XCTAssertTrue(app.buttons["notice-dismiss"].isHittable, "«Entendido» stays on screen under the notices")
        // The pairing screen scrolls under the notices. This journey's own screenshot at the largest text once showed
        // its words through the notices' band, so the band must look the same before and after it scrolls.
        let bandAtRest = try noticeBand()
        let forward = app.buttons["open-entry-button"]
        var swipes = 0
        for _ in 0..<12 where !forward.isHittable {
            app.scrollViews["pair-screen"].swipeUp()
            swipes += 1
        }
        XCTAssertTrue(forward.isHittable, "the pairing screen still scrolls to «Abrir la entrada»")
        XCTAssertGreaterThan(swipes, 0, "the pairing screen had to scroll under the notices to reach «Abrir la entrada»")
        let bandScrolled = try noticeBand()
        XCTAssertEqual(bandScrolled.count, bandAtRest.count, "the notices' band kept its size while the screen scrolled")
        XCTAssertEqual(changedPixels(bandAtRest, bandScrolled), 0,
                       "nothing of the pairing screen shows through the notices once it scrolls under them")
        keep("28b-notices-after-a-restart")
        for id in [first, second] {
            let revoke = try await control.get("/revoke?id=\(id)")
            XCTAssertEqual(revoke["revoked"] as? Int, 1, "«Aparatos» ends a row the notice names")
        }
        app.buttons["notice-dismiss"].tap()
        XCTAssertTrue(waitGone(notice, timeout: 10), "«Entendido» takes the notice away")
        let allRevoked = try await statesSince(start)
        XCTAssertEqual(allRevoked, ["revocada", "revocada", "revocada"])
    }

    /// «Entrar» sent and «Cancelar» before the door's answer reaches the app: the app leaves at once, closes at the door
    /// the session that answer brings, and keeps a notice when it cannot confirm the close, without replacing the newer
    /// attempt. The test host holds the door's answer at the stand-in, the session already open at the door.
    private func anEntrarLeftBeforeItsAnswer() async throws {
        relaunch()
        XCTAssertTrue(pairTitle.waitForExistence(timeout: 30))
        let start = try await rowIDs()

        // The answer comes back and the door confirms the close it leads to: nothing to tell the person.
        _ = try await control.get("/entries/hold")
        try await pairOnce()
        let firstHeld = try await waitHeldEntry()
        XCTAssertTrue(firstHeld, "the door answered «Entrar» and the stand-in holds that answer")
        let first = try await newestLiveRow()
        app.buttons["entry-cancel"].tap()
        XCTAssertTrue(pairTitle.waitForExistence(timeout: 10), "«Cancelar» leaves at once, before the door's answer")
        XCTAssertEqual(asks(), 0, "leaving asks no Face ID")
        XCTAssertFalse(cards.exists, "leaving does not open «Tus tarjetas»")
        XCTAssertFalse(notice.exists, "nothing is uncertain yet")
        XCTAssertEqual(leftWaiting(), 1, "the entry left waits off screen for the door's answer")
        keep("29-entrar-left")
        let firstRelease = try await control.get("/entries/release")
        XCTAssertEqual(firstRelease["delivered"] as? Bool, true, "the held answer reached the app")
        XCTAssertTrue(waitLeftWaiting(0, timeout: doorAndWebKit), "the answer settled the entry left")
        let closed = try await row(first)
        XCTAssertEqual(closed["estado"] as? String, "revocada", "the app closed at the door the session that answer opened")
        XCTAssertEqual(closed["motivo"] as? String, "salir", "with its own «Salir»")
        XCTAssertFalse(notice.exists, "a close the door confirmed needs no notice")
        XCTAssertEqual(asks(), 0)

        // The answer comes while a newer attempt shows, and the door does not confirm the close it leads to.
        _ = try await control.get("/signout/refuse")
        let signOuts = try await control.get("/signout")
        let refused = try XCTUnwrap(signOuts["refused"] as? Int)
        _ = try await control.get("/entries/hold")
        try await pairOnce()
        let secondHeld = try await waitHeldEntry()
        XCTAssertTrue(secondHeld)
        let second = try await newestLiveRow()
        app.buttons["entry-cancel"].tap()
        XCTAssertTrue(pairTitle.waitForExistence(timeout: 10))
        typeCode(try await drawCode())
        XCTAssertTrue(enter.waitForExistence(timeout: doorAndWebKit), "a newer attempt opens its entry page")
        let secondRelease = try await control.get("/entries/release")
        XCTAssertEqual(secondRelease["delivered"] as? Bool, true)
        XCTAssertTrue(notice.waitForExistence(timeout: doorAndWebKit), "a close the door did not confirm leaves a notice")
        let signOutsNow = try await control.get("/signout")
        XCTAssertEqual(signOutsNow["refused"] as? Int, refused + 1,
                       "the notice follows the app's own «Salir», which the stand-in refused")
        XCTAssertTrue(enter.exists, "the notice leaves the newer attempt on screen")
        XCTAssertEqual(leftWaiting(), 0)
        let lines = noticeLines()
        XCTAssertEqual(lines.count, 1, "one line for the one session that may be open: \(lines)")
        let named = try await rowsNamed(by: lines.first ?? "")
        XCTAssertEqual(named, [second], "the line names the moment of the left session's «Entrar», the only live row then")
        let secondRow = try await row(second)
        XCTAssertEqual(secondRow["estado"] as? String, "viva", "that session is still live at the door")
        keep("30-notice-over-a-newer-entry")

        // The newer attempt pairs on its own, its answer reaching the app while Notification Center is over it, the app
        // still running under the cover: Face ID waits until the app is back and the cover lifted. Revoking the row the
        // notice named leaves it working, after a relaunch too.
        _ = try await control.get("/signout/pass")
        _ = try await control.get("/entries/hold")
        let mark = coverAndFaceID().count
        enter.tap()
        let newerHeld = try await waitHeldEntry()
        XCTAssertTrue(newerHeld)
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: 0))
            .press(forDuration: 0.1, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: 0.7)))
        XCTAssertTrue(waitCoverAndFaceID(since: mark, holding: "raise", timeout: 20), "Notification Center over the app raised the cover")
        let coveredRelease = try await control.get("/entries/release")
        XCTAssertEqual(coveredRelease["delivered"] as? Bool, true, "the door's answer left while the cover was up")
        XCTAssertTrue(waitCoverAndFaceID(since: mark, holding: "deferred", timeout: doorAndWebKit),
                      "the pairing reached the app under the cover and its Face ID request waits: \(coverAndFaceID())")
        XCTAssertEqual(asks(), 0, "no Face ID while the cover is up")
        // Pulling Notification Center down may hand the app back for an instant, which lifts the cover and raises it
        // again before the pull ends: coming back is read from a mark taken as the app leaves, not from a count of
        // lifts.
        let away = coverAndFaceID().count
        XCUIDevice.shared.press(.home)
        app.activate()
        XCTAssertTrue(waitCoverAndFaceID(since: away, holding: "lift", timeout: 30), "coming back lifts the cover")
        XCTAssertTrue(waitAsks(1, timeout: 30), "storing the new session asks Face ID to read it back once the app is back")
        XCTAssertTrue(matchFace(until: cards, timeout: 90), "the newer attempt pairs and opens «Tus tarjetas»")
        // Every step from Notification Center to «Tus tarjetas», each judged against the cover as it stood then.
        let steps = Array(coverAndFaceID().dropFirst(mark))
        XCTAssertEqual(steps.first, "raise", "the cover was up before anything else happened: \(steps)")
        XCTAssertEqual(Self.coveredPairingFault(["raise", "paired", "deferred", "lift", "raise", "ask"]),
                       "Face ID was asked under the cover", "the judge refuses a prompt after the cover rose again")
        XCTAssertEqual(Self.coveredPairingFault(["raise", "paired", "deferred", "lift", "ask", "raise", "lift", "ask"]),
                       "Face ID was asked 2 times", "and a second prompt")
        XCTAssertNil(Self.coveredPairingFault(steps),
                     "the pairing came under the cover, its Face ID waited, and was asked once, with the cover down: \(steps)")
        XCTAssertTrue(notice.exists, "the notice stays until the person reads it")
        keep("31-paired-after-a-left-entrar")
        for id in named {
            let revoke = try await control.get("/revoke?id=\(id)")
            XCTAssertEqual(revoke["revoked"] as? Int, 1, "«Aparatos» revokes the row the notice named")
        }
        relaunch()
        XCTAssertTrue(waitAsks(1, timeout: 30))
        XCTAssertTrue(matchFace(until: cards, timeout: 90), "the newer pairing still opens «Tus tarjetas»")
        XCTAssertTrue(notice.waitForExistence(timeout: 10), "the notice is still there after a relaunch")
        app.buttons["notice-dismiss"].tap()
        XCTAssertTrue(waitGone(notice, timeout: 10), "«Entendido» takes the notice away")
        keep("32-paired-notice-read")
        let rows = try await statesSince(start)
        XCTAssertEqual(rows, ["revocada", "revocada", "viva"],
                       "«Aparatos» lists both left rows revoked and the newer pairing live")
    }

    private func fiveMinutesAway() async throws {
        let before = asks(), lifted = lifts()
        XCUIDevice.shared.press(.home)
        try await Task.sleep(for: .seconds(305))
        app.activate()
        XCTAssertTrue(waitAsks(before + 1, timeout: 30), "coming back after five minutes asks Face ID again")
        XCTAssertTrue(lockScreen.exists)
        XCTAssertEqual(app.webViews.count, 0, "the page is gone while Face ID is asked")
        XCTAssertEqual(lifts(), lifted + 1, "the cover lifted once before Face ID was asked")
        XCTAssertEqual(uncovered(), "locked 0", "it lifted over the lock screen, with no page of the door in a window")
        keep("33-locked-after-five-minutes")
        XCTAssertTrue(matchFace(until: cards, timeout: 90), "Face ID opens «Tus tarjetas» again")
    }

    /// Away five minutes from a Face ID prompt nobody answered: whatever that prompt says afterwards opens nothing.
    private func fiveMinutesAwayWhileFaceIDIsAsked() async throws {
        relaunch()
        XCTAssertTrue(waitAsks(1, timeout: 30), "opening the app asks Face ID")
        let lifted = lifts()
        XCUIDevice.shared.press(.home)
        try await Task.sleep(for: .seconds(305))
        app.activate()
        XCTAssertTrue(waitLifts(lifted + 1, timeout: 30), "coming back lifts the cover")
        XCTAssertEqual(uncovered(), "locked 0", "it lifted over the lock screen, with no page of the door in a window")
        XCTAssertTrue(lockScreen.exists)
        XCTAssertEqual(app.webViews.count, 0)
        keep("34-locked-after-five-minutes-face-id")
        // iOS may have cancelled the prompt while the app was away; then the person asks again.
        if app.staticTexts["lock-message"].waitForExistence(timeout: 5) { app.buttons["unlock-button"].tap() }
        XCTAssertTrue(matchFace(until: cards, timeout: 90), "Face ID opens «Tus tarjetas»")
        XCTAssertGreaterThanOrEqual(asks(), 2, "«Tus tarjetas» opened on a Face ID asked after coming back, not the one from before")
    }

    /// Away five minutes while the app was still asking the Mac: the test host holds that session check until the app
    /// locked, and its answer then opens nothing; «Tus tarjetas» opens only through the check of a new Face ID. The test
    /// build waits longer than the five minutes for that answer, which the release build gives up on after 15 seconds.
    private func fiveMinutesAwayWhileTheMacIsAsked() async throws {
        app.terminate()
        app.launchArguments = launch + ["-FincoUITestCheckTimeout", "420"]
        app.launch()
        XCTAssertTrue(waitAsks(1, timeout: 30))
        _ = try await control.get("/probe/hold")
        let checks = try await control.get("/probe")
        let probes = try XCTUnwrap(checks["probes"] as? Int)
        // A Face ID request waits for the cover to lift, so none lifts while its prompt is up: the next lift is the one
        // after the prompt closes, and it may come after «connecting» shows.
        let prompted = lifts()
        let connecting = app.descendants(matching: .any)["connecting"]
        XCTAssertTrue(matchFace(until: connecting, timeout: 90), "Face ID passes and the app asks the Mac")
        XCTAssertTrue(waitLifts(prompted + 1, timeout: 10), "the cover lifts once the prompt closes")
        let checkHeld = try await waitProbes(probes + 1)
        XCTAssertTrue(checkHeld, "the stand-in holds that session check")
        let lifted = prompted + 1, late = staleChecks()
        XCUIDevice.shared.press(.home)
        try await Task.sleep(for: .seconds(305))
        app.activate()
        XCTAssertTrue(waitAsks(2, timeout: 30), "coming back after five minutes asks Face ID again")
        XCTAssertEqual(lifts(), lifted + 1, "the cover lifted once before Face ID was asked")
        XCTAssertEqual(uncovered(), "locked 0", "it lifted over the lock screen, with no page of the door in a window")
        XCTAssertTrue(lockScreen.exists)
        XCTAssertEqual(app.webViews.count, 0)
        keep("35-locked-after-five-minutes-check")
        let lateCheck = try await control.get("/probe/release")
        XCTAssertEqual(lateCheck["delivered"] as? Bool, true, "the held answer reached the app")
        XCTAssertTrue(waitStaleChecks(late + 1, timeout: 30), "the app took that answer as one for a state it left")
        XCTAssertEqual(lastStaleCheck(), "alive", "the answer that came late was the door's own, for a live session")
        XCTAssertTrue(lockScreen.exists, "that answer opened nothing")
        XCTAssertEqual(app.webViews.count, 0)
        XCTAssertEqual(asks(), 2)
        keep("36-late-check-opened-nothing")
        XCTAssertTrue(matchFace(until: cards, timeout: 90), "Face ID opens «Tus tarjetas»")
        let checksAfter = try await control.get("/probe")
        XCTAssertEqual(checksAfter["probes"] as? Int, probes + 2, "through a new session check")
    }

    // MARK: helpers

    /// Home, the app switcher's picture iOS saved, and back: the picture must be the blank cover.
    private func expectCoverInTheSwitcher(_ over: String) async throws {
        _ = try await control.get("/switcher/mark")
        XCUIDevice.shared.press(.home)
        let picture = try await control.get("/switcher")
        XCTAssertEqual(picture["found"] as? Bool, true, "iOS saved the app's picture for the app switcher over \(over)")
        XCTAssertEqual(picture["covered"] as? Bool, true, "the app switcher's picture over \(over) is the blank cover: \(picture)")
        app.activate()
    }

    /// A new code typed on the pairing screen and «Entrar» on the door's page.
    private func pairOnce() async throws {
        typeCode(try await drawCode())
        XCTAssertTrue(enter.waitForExistence(timeout: doorAndWebKit), "the typed code opens the entry page")
        enter.tap()
    }

    private func relaunch() {
        app.terminate()
        app.launchArguments = launch
        app.launch()
    }

    /// The board, from «Tus tarjetas», through the notice card that brings its headline there, after every card that
    /// asks for something: one card shows at a time, so the list shows them all.
    private func openTheBoard() -> Bool {
        let open = app.webViews.links["Abrir el tablero"].firstMatch
        let all = app.webViews.links["Ver todas en lista"].firstMatch
        // «Ver todas en lista» ends the card, where the page's message box, sticky at its bottom, can cover it.
        if !open.exists && all.exists && reveal(all) { _ = follow(all, until: { open.exists }, timeout: doorAndWebKit) }
        guard reveal(open) else {
            XCTFail("«Tus tarjetas» carries the board's headline with «Abrir el tablero»")
            return false
        }
        guard follow(open, until: { sendStatement.exists }, timeout: doorAndWebKit) else {
            keep("board-not-opened")
            XCTFail("«Abrir el tablero» opens the board with «Mandar estado», so this step cannot run")
            return false
        }
        return true
    }

    /// Taps the page's file field and returns the invented PDF as the system picker lists it.
    private func openPicker(showing named: NSPredicate) -> XCUIElement? {
        let field = app.webViews.buttons.matching(NSPredicate(format: "label CONTAINS[c] 'PDF' OR label CONTAINS[c] 'archivo' OR label CONTAINS[c] 'file'")).firstMatch
        guard reveal(field) else {
            XCTFail("the page shows its file field")
            return nil
        }
        field.tap()
        // A web file field may first offer a menu; with only PDFs accepted it may open the picker at once.
        systemElement(NSPredicate(format: "label IN %@", ["Elegir archivos", "Seleccionar archivos", "Explorar archivos",
                                                          "Choose Files", "Elegir archivo", "Choose File"]), timeout: 5)?.tap()
        if let found = systemElement(named, timeout: 10) { return found }
        systemElement(NSPredicate(format: "label IN %@", ["Explorar", "Browse"]), timeout: 10)?.tap()
        systemElement(NSPredicate(format: "label IN %@", ["En mi iPhone", "On My iPhone"]), timeout: 10)?.tap()
        if let found = systemElement(named, timeout: 20) { return found }
        attachTree("no-file-in-picker")
        XCTFail("the system file picker shows the invented PDF in On My iPhone")
        return nil
    }

    /// The code into its field, replacing whatever it held, the Mac's name from «Aparatos»' QR when its field holds
    /// none, as on a new install no QR paired, and «Abrir la entrada».
    private func typeCode(_ code: String) {
        let field = app.textFields["code-field"]
        field.tap()
        if let held = field.value as? String, !held.isEmpty, held != field.placeholderValue {
            field.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: held.count))
        }
        field.typeText(code.lowercased())
        let address = app.textFields["address-field"]
        let named = address.value as? String ?? ""
        if let mac, named.isEmpty || named == address.placeholderValue {
            address.tap()
            address.typeText(mac)
        }
        // Return puts the keyboard away first: in one CI run a tap on «Abrir la entrada», just above the keyboard,
        // changed nothing, and the run's record named no cause.
        app.typeText("\n")
        XCTAssertTrue(waitGone(app.keyboards.firstMatch, timeout: 10), "Return puts the keyboard away")
        app.buttons["open-entry-button"].tap()
    }

    /// A code of the door's shape that is not the one it drew: its first character moved one place in the alphabet.
    private static func anotherCode(than code: String) -> String {
        let alphabet = Array("ABCDEFGHJKMNPQRSTUVWXYZ23456789")
        let letters = Array(code.uppercased().filter { $0 != "-" && $0 != " " })
        guard let first = letters.first, let at = alphabet.firstIndex(of: first) else { return code + "X" }
        return String([alphabet[(at + 1) % alphabet.count]] + letters.dropFirst())
    }

    /// How many «Entrar» the door itself answered.
    private func entries() async throws -> Int {
        let answered = try await control.get("/entries")
        return try XCTUnwrap(answered["posted"] as? Int)
    }

    /// Each call opens a new browser pairing in «Aparatos», as its button does, and gives that pairing's code; the
    /// Mac's name is its QR's host.
    private func drawCode() async throws -> String {
        let pair = try await control.get("/pair")
        mac = (pair["url"] as? String).flatMap { URL(string: $0)?.host }
        return try XCTUnwrap(pair["code"] as? String, "«Aparatos» draws a code")
    }

    /// Whether the stand-in has received that many session checks: the app shows «connecting» before its check leaves.
    private func waitProbes(_ count: Int) async throws -> Bool {
        for _ in 0..<80 {
            if try await control.get("/probe")["probes"] as? Int == count { return true }
            try await Task.sleep(for: .milliseconds(250))
        }
        return false
    }

    /// Whether the app's own «Salir» waits at the stand-in, before the door sees it.
    private func waitHeldSignOut() async throws -> Bool {
        let deadline = Date().addingTimeInterval(doorAndWebKit)
        while Date() < deadline {
            if try await control.get("/signout")["held"] as? Bool == true { return true }
            try await Task.sleep(for: .milliseconds(250))
        }
        return false
    }

    /// Whether the door's answer to the «Entrar» just tapped waits at the stand-in.
    private func waitHeldEntry() async throws -> Bool {
        let deadline = Date().addingTimeInterval(doorAndWebKit)
        while Date() < deadline {
            if try await control.get("/entries")["held"] as? Bool == true { return true }
            try await Task.sleep(for: .milliseconds(250))
        }
        return false
    }

    /// The live browser row the door opened last: rows are listed in the order the door opened them.
    private func newestLiveRow() async throws -> String {
        let rows = try await devices()
        return try XCTUnwrap(rows.last { $0["estado"] as? String == "viva" }?["id"] as? String, "a live browser row")
    }

    private func row(_ id: String) async throws -> [String: Any] {
        let rows = try await devices()
        return try XCTUnwrap(rows.first { $0["id"] as? String == id }, "the browser row \(id)")
    }

    /// The notice's lines as the banner draws them, one for each session that may be open; each names the Mac and gives
    /// its time on this iPhone's clock with the zone.
    private func noticeLines() -> [String] {
        let lines = notice.staticTexts.matching(identifier: "open-session-notice-line").allElementsBoundByIndex.map(\.label)
        for line in lines {
            XCTAssertTrue(line.contains("maquina-sint.tail0000.ts.net"), "the line names the Mac: \(line)")
            XCTAssertTrue(line.contains("hora de este iPhone (UTC+9)"), "the line says whose clock and zone its time is: \(line)")
        }
        XCTAssertTrue(noticeText().contains("la columna «Emparejado» usa la hora de la Mac"),
                      "and the notice, that «Aparatos» uses the Mac's: \(noticeText())")
        return lines
    }

    /// Every word of the notice: its title, its lines and its help.
    private func noticeText() -> String {
        notice.staticTexts.allElementsBoundByIndex.map(\.label).joined(separator: "\n")
    }

    /// The notices' band as the screen shows it, the screen's full width from the notices' first words down to
    /// «Entendido», as RGBA bytes, 8 bits a channel.
    private func noticeBand() throws -> [UInt8] {
        let shot = XCUIScreen.main.screenshot().image
        let picture = try XCTUnwrap(shot.cgImage, "the screenshot has pixels")
        let top = notice.frame.minY * shot.scale
        let bottom = app.buttons["notice-dismiss"].frame.maxY * shot.scale
        let band = try XCTUnwrap(picture.cropping(to: CGRect(x: 0, y: top, width: CGFloat(picture.width),
                                                             height: bottom - top).integral),
                                 "the notices' band lies within the screenshot")
        let width = band.width, height = band.height
        var bytes = [UInt8](repeating: 0, count: width * height * 4)
        let drawn = bytes.withUnsafeMutableBytes { buffer -> Bool in
            guard let context = CGContext(data: buffer.baseAddress, width: width, height: height, bitsPerComponent: 8,
                                          bytesPerRow: width * 4, space: CGColorSpace(name: CGColorSpace.sRGB)!,
                                          bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return false }
            context.draw(band, in: CGRect(x: 0, y: 0, width: width, height: height))
            return true
        }
        XCTAssertTrue(drawn, "the notices' band drew into bytes")
        return bytes
    }

    /// How many pixels of two bands differ in red, green or blue by more than 16 levels of 255; bands of different sizes
    /// count every pixel. The test-only readouts at the top left draw at 1% opacity and move a channel by a few levels
    /// when a count changes; words of the screen under a see-through band move it by far more.
    private func changedPixels(_ one: [UInt8], _ other: [UInt8]) -> Int {
        guard one.count == other.count else { return max(one.count, other.count) / 4 }
        return stride(from: 0, to: one.count, by: 4).filter { i in
            (0..<3).contains { abs(Int(one[i + $0]) - Int(other[i + $0])) > 16 }
        }.count
    }

    /// A moment as the notice writes it: day, month, hour and minute on this iPhone's clock, the month in the door's own
    /// words, as in «el 10 oct, 05:05, hora de este iPhone».
    private func noticeMoment(_ date: Date, months: [String]) throws -> String {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = try XCTUnwrap(TimeZone(identifier: iPhoneZone))
        let at = calendar.dateComponents([.month, .day, .hour, .minute], from: date)
        let month = try XCTUnwrap(at.month), day = try XCTUnwrap(at.day)
        let hour = try XCTUnwrap(at.hour), minute = try XCTUnwrap(at.minute)
        return "el \(day) \(months[month - 1]), " + String(format: "%02d:%02d", hour, minute) + ", hora de este iPhone"
    }

    /// Whether `line` gives a moment between `from` and `to`, read on this iPhone's clock.
    private func line(_ line: String, givesAMomentFrom from: Date, to: Date) async throws -> Bool {
        let months = try await doorClock().months
        // Half a minute apart, every minute in between is read once at least.
        let moments = try (Array(stride(from: from, through: to, by: 30)) + [to]).map { try noticeMoment($0, months: months) }
        return moments.contains { line.contains($0) }
    }

    /// The live browser rows `line` names, found as the person finds them: by the moment its «Entrar» left, which the
    /// line gives on this iPhone's clock with its zone. A row the door opened in that minute, or the next, since the
    /// door opens the session a moment after «Entrar» left, is one it names. «Aparatos» writes the same moment on the
    /// Mac's clock, another zone here, so the line must not read as the row's «Emparejado» text.
    private func rowsNamed(by line: String) async throws -> [String] {
        let iso = ISO8601DateFormatter()
        iso.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let clock = try await doorClock()
        var named: [String] = []
        for row in try await devices() where row["estado"] as? String == "viva" {
            let id = try XCTUnwrap(row["id"] as? String)
            let stamped = try XCTUnwrap((row["creada"] as? String).flatMap { iso.date(from: $0) }, "the row's creation time: \(row)")
            // The door runs on the invented household's day, whole days from this clock: its moment comes back to this
            // clock before the iPhone's reading of it is compared, day and month included.
            let opened = stamped.addingTimeInterval(TimeInterval(-clock.days * 86_400))
            let mac = try XCTUnwrap(row["emparejado"] as? String, "«Aparatos» draws the row's «Emparejado»: \(row)")
            XCTAssertFalse(line.contains(mac), "«Emparejado» says \(mac) on the Mac's clock, which the line does not: \(line)")
            func gives(_ text: String) throws -> Bool {
                try [opened, opened.addingTimeInterval(-60)].contains { text.contains(try noticeMoment($0, months: clock.months)) }
            }
            let sameMinuteOtherDay = try noticeMoment(opened.addingTimeInterval(86_400), months: clock.months)
            XCTAssertFalse(try gives(sameMinuteOtherDay), "the same minute on another day names no row: \(sameMinuteOtherDay)")
            if try gives(line) { named.append(id) }
        }
        return named
    }

    /// How many whole days the door's clock runs from this one, and the door's short month words, January first.
    private func doorClock() async throws -> (days: Int, months: [String]) {
        let answer = try await control.get("/devices")
        let days = try XCTUnwrap(answer["days"] as? Int, "the door's clock: \(answer)")
        let months = try XCTUnwrap((answer["months"] as? [String]).flatMap { $0.count == 12 ? $0 : nil },
                                   "the door's word for each month, January first: \(answer)")
        return (days, months)
    }

    /// A listing whose `rows` is missing or not a list of rows fails the case: read as no rows, it would pass the first
    /// case's new-install check.
    private func devices() async throws -> [[String: Any]] {
        let answer = try await control.get("/devices")
        return try XCTUnwrap(answer["rows"] as? [[String: Any]], "«Aparatos» lists its browser rows: \(answer)")
    }

    /// The ids of every browser row «Aparatos» lists now.
    private func rowIDs() async throws -> Set<String> {
        Set(try await devices().compactMap { $0["id"] as? String })
    }

    /// The states of the browser rows the door opened since `start`, in the order it opened them.
    private func statesSince(_ start: Set<String>) async throws -> [String] {
        try await devices().filter { !start.contains($0["id"] as? String ?? "") }.map { $0["estado"] as? String ?? "" }
    }

    /// The app's own count of Face ID requests this launch.
    private func asks() -> Int {
        Int(app.staticTexts["unlock-asks"].label) ?? -1
    }

    /// What the privacy cover and Face ID did this launch, in order, by the app's own record: `raise`, `lift`, `paired`,
    /// `deferred` and `ask`.
    private func coverAndFaceID() -> [String] {
        // Before the first event the record is an empty text, which may not be drawn at all.
        let record = app.staticTexts["cover-and-faceid"]
        return record.exists ? record.label.split(separator: " ").map(String.init) : []
    }

    /// The test build's record of each Face ID answer and the Keychain read after it this launch: `granted`, or
    /// `refused:` and the error's code, then the context the read's query carried and the status it got.
    private func keychainReads() -> [String] {
        let record = app.staticTexts["keychain-reads"]
        return record.exists ? record.label.split(separator: " ").map(String.init) : []
    }

    /// What is wrong with the record of the one Face ID answer a face that did not match, or «Cancelar», left: nil when
    /// it is that refusal and nothing read the Keychain after it.
    private static func refusedFaceFault(_ reads: [String]) -> String? {
        // A face that did not match ends as LAError.authenticationFailed (-1) and «Cancelar» as userCancel (-2). A Face ID
        // the simulator cannot ask, such as biometryNotAvailable (-6) or -1000 where the call is not supported, also
        // refuses, but with no prompt: that refusal must not pass for the one this step makes.
        guard let answer = reads.first else { return "no answer in the record" }
        guard ["refused:-1", "refused:-2"].contains(answer) else {
            return "answered \(answer), not a face that did not match or «Cancelar»"
        }
        return reads.count == 1 ? nil : "a read after the refusal: \(reads)"
    }

    /// What is wrong with the app's record of the cover and Face ID from a launch's one ask to the lock a refused read
    /// left: nil when nothing happened after the ask but Face ID's own prompt raising the cover once and lifting it.
    private static func refusedReadCoverFault(_ steps: [String]) -> String? {
        guard steps.first == "ask" else { return "no ask in the record" }
        switch Array(steps.dropFirst()) {
        case [], ["raise", "lift"]: return nil
        case ["raise"]: return "the prompt's cover never lifted"
        default: return "more than Face ID's one prompt after the ask"
        }
    }

    /// What is wrong with a pairing that reached the app under the cover, read from the app's record of the cover and
    /// Face ID: nil when the pairing and its waiting request came under the cover and Face ID was asked once, after the
    /// request waited and with the cover down. The prompt raises and lifts the cover again, after its ask.
    private static func coveredPairingFault(_ steps: [String]) -> String? {
        var covered = false, paired = false, waited = false, asks = 0
        for step in steps {
            switch step {
            case "raise": covered = true
            case "lift": covered = false
            case "paired" where !covered: return "the pairing reached the app uncovered"
            case "paired": paired = true
            case "deferred" where !covered || !paired: return "a request waited outside the covered pairing"
            case "deferred": waited = true
            case "ask" where covered: return "Face ID was asked under the cover"
            case "ask" where !waited: return "Face ID was asked before its request waited"
            case "ask": asks += 1
            default: return "an unknown step \(step)"
            }
        }
        return asks == 1 ? nil : "Face ID was asked \(asks) times"
    }

    /// Whether the app's record holds `event` past its first `since` entries, read while the cover is up too.
    private func waitCoverAndFaceID(since: Int, holding event: String, timeout: TimeInterval) -> Bool {
        let deadline = Date().addingTimeInterval(timeout)
        while Date() < deadline {
            if coverAndFaceID().dropFirst(since).contains(event) { return true }
            Thread.sleep(forTimeInterval: 0.5)
        }
        return false
    }

    /// The app's own count of the privacy cover lifting this launch.
    private func lifts() -> Int {
        Int(app.staticTexts["cover-lifts"].label) ?? -1
    }

    /// What the last lift uncovered, by the test build's own walk of the windows: the phase and how many pages of the
    /// door were in a window, such as `locked 0`.
    private func uncovered() -> String {
        app.staticTexts["last-uncovered"].label
    }

    /// The app's own count of session checks that answered after it had left the state that asked them.
    private func staleChecks() -> Int {
        Int(app.staticTexts["stale-checks"].label) ?? -1
    }

    /// What the last of those session checks said, such as `alive` for the door's 200, or `outage` for none.
    private func lastStaleCheck() -> String {
        app.staticTexts["last-stale-check"].label
    }

    /// How many entries the person left after «Entrar» still wait off screen for the door's answer.
    private func leftWaiting() -> Int {
        Int(app.staticTexts["entries-left-waiting"].label) ?? -1
    }

    /// The process the door's page runs in, by the test build's reading: 0 while a load is under way or when the build
    /// could not read it, -1 when its label is not a number.
    private func pageProcess() -> Int {
        Int(app.staticTexts["page-process"].label) ?? -1
    }

    /// The process the page shown runs in, once the test build names one, read after that page's load finished, other
    /// than `ended`; nil when none comes in `timeout`.
    private func waitPageProcess(besides ended: Int = 0, timeout: TimeInterval) -> Int? {
        let deadline = Date().addingTimeInterval(timeout)
        while Date() < deadline {
            let process = pageProcess()
            if process > 0 && process != ended { return process }
            Thread.sleep(forTimeInterval: 0.25)
        }
        return nil
    }

    private func waitLifts(_ count: Int, timeout: TimeInterval) -> Bool { waitCount(count, of: lifts, timeout: timeout) }
    private func waitStaleChecks(_ count: Int, timeout: TimeInterval) -> Bool { waitCount(count, of: staleChecks, timeout: timeout) }
    private func waitLeftWaiting(_ count: Int, timeout: TimeInterval) -> Bool { waitCount(count, of: leftWaiting, timeout: timeout) }

    private func waitCount(_ count: Int, of read: () -> Int, timeout: TimeInterval) -> Bool {
        let deadline = Date().addingTimeInterval(timeout)
        while Date() < deadline {
            if read() == count { return true }
            Thread.sleep(forTimeInterval: 0.5)
        }
        return false
    }

    private func waitGone(_ element: XCUIElement, timeout: TimeInterval) -> Bool {
        let deadline = Date().addingTimeInterval(timeout)
        while Date() < deadline {
            if !element.exists { return true }
            Thread.sleep(forTimeInterval: 0.5)
        }
        return false
    }

    private func waitAsks(_ count: Int, timeout: TimeInterval) -> Bool { waitCount(count, of: asks, timeout: timeout) }

    /// Posts the simulator's matching face once a second until `element` shows.
    private func matchFace(until element: XCUIElement, timeout: TimeInterval) -> Bool {
        let deadline = Date().addingTimeInterval(timeout)
        while Date() < deadline {
            Self.post("com.apple.BiometricKit_Sim.pearl.match")
            if element.waitForExistence(timeout: 1) { return true }
        }
        return false
    }

    /// Posts the simulator's matching face once a second until one of `elements` shows.
    private func matchFace(untilAnyOf elements: [XCUIElement], timeout: TimeInterval) -> Bool {
        let deadline = Date().addingTimeInterval(timeout)
        while Date() < deadline {
            Self.post("com.apple.BiometricKit_Sim.pearl.match")
            let next = Date().addingTimeInterval(1)
            repeat {
                if elements.contains(where: { $0.exists }) { return true }
                Thread.sleep(forTimeInterval: 0.25)
            } while Date() < next
        }
        return false
    }

    /// Whether Face ID's prompt came over the app after its last request, by the app's record: the cover rises after
    /// the last `ask`, as the prompt takes the app from the person.
    private func waitPromptOverTheApp(timeout: TimeInterval) -> Bool {
        let deadline = Date().addingTimeInterval(timeout)
        while Date() < deadline {
            let steps = coverAndFaceID()
            if let ask = steps.lastIndex(of: "ask"), steps[ask...].contains("raise") { return true }
            Thread.sleep(forTimeInterval: 0.25)
        }
        return false
    }

    /// Posts the simulator's face that does not match until Face ID's prompt offers «Cancelar», and gives that button;
    /// nil once `ended` shows or the time runs out. Call it once the prompt is over the app, so the answer it leaves is
    /// that prompt's. A prompt that shows may still not listen at once (in one run a single face went unanswered), so
    /// faces are posted again, each waiting five seconds for the prompt's answer, so that a face that reached it is not
    /// followed by another while that answer comes.
    private func failFace(until ended: XCUIElement, timeout: TimeInterval) -> XCUIElement? {
        let cancel = NSPredicate(format: "label IN %@", ["Cancelar", "Cancel"])
        let deadline = Date().addingTimeInterval(timeout)
        while Date() < deadline && !ended.exists {
            Self.post("com.apple.BiometricKit_Sim.pearl.nomatch")
            if let button = systemElement(cancel, of: .button, timeout: 5) { return button }
        }
        return nil
    }

    /// The iOS SDK's Swift modules do not export notify.h, so notify_post is looked up in libSystem by name.
    private static func post(_ name: String) {
        typealias NotifyPost = @convention(c) (UnsafePointer<CChar>) -> UInt32
        guard let symbol = dlsym(UnsafeMutableRawPointer(bitPattern: -2), "notify_post") else { return }
        _ = unsafeBitCast(symbol, to: NotifyPost.self)(name)
    }

    /// Something the system draws (the Face ID prompt, the file picker) in the app or over it, once it can be tapped.
    private func systemElement(_ predicate: NSPredicate, of type: XCUIElement.ElementType = .any,
                               timeout: TimeInterval) -> XCUIElement? {
        let places: [XCUIApplication] = [app, XCUIApplication(bundleIdentifier: "com.apple.springboard"),
                                         XCUIApplication(bundleIdentifier: "com.apple.CoreAuthUI")]
        let deadline = Date().addingTimeInterval(timeout)
        repeat {
            for place in places {
                let element = place.descendants(matching: type).matching(predicate).firstMatch
                if element.exists && element.isHittable { return element }
            }
            Thread.sleep(forTimeInterval: 0.5)
        } while Date() < deadline
        return nil
    }

    /// Scrolls the page until `element` can be tapped: down the page, or back toward its top.
    private func reveal(_ element: XCUIElement, towardTheTop: Bool = false) -> Bool {
        guard element.waitForExistence(timeout: 20) else { return false }
        for _ in 0..<8 where !element.isHittable {
            if towardTheTop { app.webViews.firstMatch.swipeDown() } else { app.webViews.firstMatch.swipeUp() }
        }
        return element.isHittable
    }

    /// Taps a link of the door's page until `opened` holds, tapping again while the page never began to follow it. In
    /// one CI run the page's process answered the journey's checks slowly for over a minute after a start, one check in
    /// 29.5 s, and a tap on «Hechas» in that time started no load: the app's record still named the process of the page
    /// before, where a load that starts reads 0. That record is read once, with the page's load finished, and again
    /// just before each new tap, after the slow check of the link, so a load that started is left to finish.
    private func follow(_ link: XCUIElement, until opened: () -> Bool, timeout: TimeInterval) -> Bool {
        let deadline = Date().addingTimeInterval(timeout)
        guard let shown = waitPageProcess(timeout: timeout) else {
            XCTFail("the page shown named no process, so a tap on its link cannot be told to have started a load")
            return false
        }
        while true {
            link.tap()
            let again = min(deadline, Date().addingTimeInterval(10))
            while Date() < again && pageProcess() == shown && !opened() { Thread.sleep(forTimeInterval: 0.5) }
            guard Date() < deadline, link.exists, pageProcess() == shown, !opened() else { break }
        }
        while Date() < deadline && !opened() { Thread.sleep(forTimeInterval: 0.5) }
        return opened()
    }

    private func keep(_ name: String, of shown: XCUIApplication? = nil) {
        let shot = XCTAttachment(screenshot: (shown ?? app).screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }

    private func attachTree(_ name: String) {
        for (place, tree) in [("app", app.debugDescription),
                              ("springboard", XCUIApplication(bundleIdentifier: "com.apple.springboard").debugDescription)] {
            let text = XCTAttachment(string: tree)
            text.name = "\(name)-\(place)"
            text.lifetime = .keepAlways
            add(text)
        }
        keep(name)
    }
}

/// The test host's control door on the runner's loopback, read as JSON. `localhost` is a local name, which the test
/// runner's own App Transport Security allows over http (NSAllowsLocalNetworking in its Info.plist, ios/project.yml);
/// finco's app allows no such name.
struct Control {
    let port: Int

    func get(_ path: String, timeout: TimeInterval = 120) async throws -> [String: Any] {
        let url = try XCTUnwrap(URL(string: "http://localhost:\(port)\(path)"))
        let (data, response) = try await URLSession.shared.data(for: URLRequest(url: url, timeoutInterval: timeout))
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard status == 200 else { throw ControlError.refused(path, status, String(decoding: data, as: UTF8.self)) }
        guard let json = try JSONSerialization.jsonObject(with: data) as? [String: Any] else { throw ControlError.notJSON(path) }
        return json
    }
}

enum ControlError: Error {
    case refused(String, Int, String)
    case notJSON(String)
}
