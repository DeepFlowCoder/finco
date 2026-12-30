import Darwin
import Network
import XCTest

/// The iPhone app against finco's real phone door on the CI runner, over an invented household
/// (tests/herramientas/iphone-test-host.mjs, which also stands in for `tailscale serve` on the Mac's invented tailnet
/// name): pair with the «Aparatos» QR, the Face ID rules, the app switcher's cover, «Tu Mac no contesta», a link inside
/// the door and its file field, pairing again by code after «Aparatos» revokes the app, and five minutes away. One
/// journey, because a pairing is single-use and every later step needs the paired app.
///
/// Whether Face ID was asked is read from the app's own count, which the test build draws invisibly: the simulator
/// answers a prompt faster than the lock screen can be seen.
final class JourneyTests: XCTestCase {
    private let launch = ["-FincoUITest", "-AppleLanguages", "(es)", "-AppleLocale", "es_MX"]
    private let app = XCUIApplication()
    private var control: Control!

    private var board: XCUIElement { app.webViews.links["Mandar estado"].firstMatch }
    private var lockScreen: XCUIElement { app.descendants(matching: .any)["lock-screen"] }
    private var outage: XCUIElement { app.staticTexts["outage-title"] }

    override func setUpWithError() throws {
        // A failed check lets the later steps still run and report; each step past pairing opens the board itself.
        continueAfterFailure = true
        let port = ProcessInfo.processInfo.environment["FINCO_CONTROL_PORT"].flatMap(UInt16.init)
        control = Control(port: try XCTUnwrap(port, "the CI step passes FINCO_CONTROL_PORT"))
    }

    func testPairUnlockUseAndPairAgain() throws {
        let pairing = try control.get("/pair")
        let qr = try XCTUnwrap(pairing["url"] as? String, "«Aparatos» gives the QR's text")

        try XCTContext.runActivity(named: "Pair with the «Aparatos» QR; Face ID reads the session back") { _ in
            app.launchArguments = launch + ["-FincoUITestQR", qr]
            app.launch()
            XCTAssertTrue(app.staticTexts["pair-title"].waitForExistence(timeout: 30), "a new install opens on the pairing screen")
            keep("1-pair")
            app.buttons["scan-button"].tap()
            let enter = app.webViews.buttons["Entrar"].firstMatch
            XCTAssertTrue(enter.waitForExistence(timeout: 30), "the QR opens the door's entry page inside the app")
            keep("2-entry")
            enter.tap()
            XCTAssertTrue(waitAsks(1, timeout: 30), "storing the door's session asks Face ID to read it back")
            XCTAssertTrue(lockScreen.exists, "the lock screen shows while Face ID is asked")
            XCTAssertEqual(app.webViews.count, 0, "no page shows while Face ID is asked")

            Self.post("com.apple.BiometricKit_Sim.pearl.nomatch")
            Thread.sleep(forTimeInterval: 3)
            keep("3-face-not-matched")
            XCTAssertEqual(app.webViews.count, 0, "a face that does not match opens no page")
            XCTAssertTrue(lockScreen.exists, "a face that does not match leaves the app locked")
            let refused = app.staticTexts["lock-message"]
            if !refused.waitForExistence(timeout: 5) {
                if let cancel = systemElement(NSPredicate(format: "label IN %@", ["Cancelar", "Cancel"]), of: .button, timeout: 20) {
                    cancel.tap()
                } else {
                    attachTree("3b-no-cancel-button")
                    XCTFail("the system's Face ID prompt offers no Cancelar after a face that does not match")
                }
            }
            XCTAssertTrue(refused.waitForExistence(timeout: 20), "a cancelled Face ID says so on the lock screen")
            XCTAssertEqual(asks(), 1, "a cancelled Face ID is not asked again by itself")
            XCTAssertEqual(app.webViews.count, 0, "a cancelled Face ID opens no page")
            keep("4-face-cancelled")
            app.buttons["unlock-button"].tap()
            XCTAssertTrue(waitAsks(2, timeout: 30), "«Abrir con Face ID» asks again")
            XCTAssertTrue(matchFace(until: board, timeout: 90), "a matching face opens the board inside the app")
            keep("5-board")
            let rows = try devices()
            XCTAssertEqual(rows.filter { $0["estado"] as? String == "viva" }.count, 1, "«Aparatos» lists the app as one live browser: \(rows)")
        }

        XCTContext.runActivity(named: "Every start asks Face ID before any page") { _ in
            app.terminate()
            app.launchArguments = launch
            app.launch()
            XCTAssertTrue(waitAsks(1, timeout: 30), "opening the app asks Face ID")
            XCTAssertTrue(lockScreen.exists, "the lock screen shows first")
            XCTAssertEqual(app.webViews.count, 0, "no page before Face ID passes")
            keep("6-locked-on-start")
            XCTAssertTrue(matchFace(until: board, timeout: 90), "Face ID opens the board")
        }

        try XCTContext.runActivity(named: "The app switcher keeps a blank cover, and a short trip does not ask again") { _ in
            guard openBoard() else { return }
            let before = asks()
            _ = try control.get("/switcher/mark")
            XCUIDevice.shared.press(.home)
            let picture = try control.get("/switcher")
            XCTAssertEqual(picture["found"] as? Bool, true, "iOS saved the app's picture for the app switcher")
            XCTAssertEqual(picture["uniform"] as? Bool, true, "the app switcher's picture is one blank color: \(picture)")
            app.activate()
            XCTAssertTrue(board.waitForExistence(timeout: 20), "coming back soon shows the same board")
            XCTAssertEqual(asks(), before, "a trip under five minutes does not ask Face ID")
        }

        try XCTContext.runActivity(named: "A Mac that does not answer shows «Tu Mac no contesta»") { _ in
            guard openBoard() else { return }
            let before = asks()
            _ = try control.get("/door/stop")
            let week = app.webViews.links["Tu semana"].firstMatch
            XCTAssertTrue(week.waitForExistence(timeout: 10), "the board links «Tu semana»")
            week.tap()
            XCTAssertTrue(outage.waitForExistence(timeout: 30), "a stopped door (502 from tailscale serve) shows «Tu Mac no contesta»")
            XCTAssertEqual(app.descendants(matching: .any).matching(identifier: "outage-check").count, 4,
                           "the screen lists the four things to check")
            XCTAssertEqual(app.webViews.count, 0, "no raw error page")
            keep("7-outage-door-stopped")

            _ = try control.get("/tailscale/refuse")
            app.buttons["retry-button"].tap()
            Thread.sleep(forTimeInterval: 2)
            XCTAssertTrue(outage.waitForExistence(timeout: 30), "a refused connection, as with Tailscale off, shows it too")
            keep("8-outage-refused")

            _ = try control.get("/tailscale/hang")
            app.buttons["retry-button"].tap()
            XCTAssertTrue(app.descendants(matching: .any)["connecting"].waitForExistence(timeout: 5), "trying again waits for the Mac")
            XCTAssertTrue(outage.waitForExistence(timeout: 40), "a Mac that never answers shows it after the timeout")
            keep("9-outage-timeout")

            _ = try control.get("/tailscale/pass")
            _ = try control.get("/door/start")
            app.buttons["retry-button"].tap()
            XCTAssertTrue(board.waitForExistence(timeout: 30), "trying again with the door back opens the board")
            XCTAssertEqual(asks(), before, "trying again does not ask Face ID")
        }

        try XCTContext.runActivity(named: "A door link opens inside the app, and its file field sends an invented PDF") { _ in
            guard openBoard() else { return }
            board.tap()
            XCTAssertTrue(app.webViews.staticTexts["Tus estados de cuenta"].firstMatch.waitForExistence(timeout: 30),
                          "«Mandar estado» opens «Tus estados de cuenta» inside the app")
            XCTAssertNotEqual(XCUIApplication(bundleIdentifier: "com.apple.mobilesafari").state, .runningForeground,
                              "a door page never goes to Safari")
            keep("10-statements")
            let field = app.webViews.buttons.matching(NSPredicate(format: "label CONTAINS[c] 'PDF' OR label CONTAINS[c] 'archivo' OR label CONTAINS[c] 'file'")).firstMatch
            XCTAssertTrue(reveal(field), "the page shows its file field")
            field.tap()
            // A web file field may first offer a menu; with only PDFs accepted it may open the picker at once.
            systemElement(NSPredicate(format: "label IN %@", ["Elegir archivos", "Seleccionar archivos", "Explorar archivos",
                                                              "Choose Files", "Elegir archivo", "Choose File"]), timeout: 5)?.tap()
            keep("11-picker")
            let named = NSPredicate(format: "label BEGINSWITH 'estado-inventado'")
            var found = systemElement(named, timeout: 10)
            if found == nil {
                systemElement(NSPredicate(format: "label IN %@", ["Explorar", "Browse"]), timeout: 10)?.tap()
                systemElement(NSPredicate(format: "label IN %@", ["En mi iPhone", "On My iPhone"]), timeout: 10)?.tap()
                found = systemElement(named, timeout: 20)
            }
            guard let file = found else {
                attachTree("12-no-file-in-picker")
                return XCTFail("the system file picker shows the invented PDF in On My iPhone")
            }
            keep("12-picker-file")
            file.tap()
            // The field takes several files, so the picker asks to confirm the selection.
            systemElement(NSPredicate(format: "label IN %@", ["Abrir", "Open"]), of: .button, timeout: 5)?.tap()
            let send = app.webViews.buttons["Mandar a la Mac"].firstMatch
            XCTAssertTrue(reveal(send), "back on the page, its send button shows")
            send.tap()
            let answer = app.webViews.staticTexts.matching(NSPredicate(format: "label CONTAINS 'llegó a la bandeja de tu Mac'")).firstMatch
            XCTAssertTrue(answer.waitForExistence(timeout: 30), "the door answers inside the app that the PDF reached the Mac")
            keep("13-statement-sent")
            let received = try control.get("/received")["pdfs"] as? [String] ?? []
            XCTAssertEqual(received.count, 1, "the household's statements tray holds the PDF: \(received)")
        }

        try XCTContext.runActivity(named: "Revoked in «Aparatos»: «Empareja este iPhone otra vez», then by code") { _ in
            let revoked = try control.get("/revoke")["revoked"] as? Int
            XCTAssertEqual(revoked, 1, "«Aparatos» revokes the app's one browser row")
            app.terminate()
            app.launchArguments = launch
            app.launch()
            XCTAssertTrue(waitAsks(1, timeout: 30))
            let title = app.staticTexts["pair-title"]
            XCTAssertTrue(matchFace(until: title, timeout: 90), "a revoked session leads to the pairing screen")
            XCTAssertEqual(title.label, "Empareja este iPhone otra vez")
            XCTAssertTrue(app.buttons["scan-button"].exists, "with «Escanear el código»")
            let address = app.textFields["address-field"]
            XCTAssertEqual(address.value as? String, URL(string: qr)?.host, "the Mac's name is already in its field")
            XCTAssertEqual(app.webViews.count, 0, "no page of the door")
            keep("14-pair-again")

            let code = try XCTUnwrap(try control.get("/pair")["code"] as? String)
            let field = app.textFields["code-field"]
            field.tap()
            field.typeText(code.lowercased())
            app.buttons["open-entry-button"].tap()
            let enter = app.webViews.buttons["Entrar"].firstMatch
            XCTAssertTrue(enter.waitForExistence(timeout: 30), "the typed code opens the entry page")
            enter.tap()
            XCTAssertTrue(waitAsks(2, timeout: 30))
            XCTAssertTrue(matchFace(until: board, timeout: 90), "pairing again opens the board")
            keep("15-paired-again")
            let rows = try devices().map { $0["estado"] as? String ?? "" }.sorted()
            XCTAssertEqual(rows, ["revocada", "viva"], "«Aparatos» lists the old row revoked and a new one live")
        }

        XCTContext.runActivity(named: "Five minutes away asks Face ID again, and the page is gone until it passes") { _ in
            guard openBoard() else { return }
            let before = asks()
            XCUIDevice.shared.press(.home)
            Thread.sleep(forTimeInterval: 305)
            app.activate()
            XCTAssertTrue(waitAsks(before + 1, timeout: 30), "coming back after five minutes asks Face ID again")
            XCTAssertTrue(lockScreen.exists)
            XCTAssertEqual(app.webViews.count, 0, "the page is gone while Face ID is asked")
            keep("16-locked-after-five-minutes")
            XCTAssertTrue(matchFace(until: board, timeout: 90), "Face ID opens the board again")
        }
    }

    // MARK: helpers

    /// The board, from a new start when the step before left the app elsewhere.
    private func openBoard() -> Bool {
        if board.exists { return true }
        app.terminate()
        app.launchArguments = launch
        app.launch()
        XCTAssertTrue(waitAsks(1, timeout: 30))
        guard matchFace(until: board, timeout: 90) else {
            keep("board-not-opened")
            XCTFail("the board did not open, so this step cannot run")
            return false
        }
        return true
    }

    private func devices() throws -> [[String: Any]] {
        try control.get("/devices")["rows"] as? [[String: Any]] ?? []
    }

    /// The app's own count of Face ID requests this launch.
    private func asks() -> Int {
        Int(app.staticTexts["unlock-asks"].label) ?? -1
    }

    private func waitAsks(_ count: Int, timeout: TimeInterval) -> Bool {
        let deadline = Date().addingTimeInterval(timeout)
        while Date() < deadline {
            if asks() == count { return true }
            Thread.sleep(forTimeInterval: 0.5)
        }
        return false
    }

    /// Posts the simulator's matching face once a second until `element` shows.
    private func matchFace(until element: XCUIElement, timeout: TimeInterval) -> Bool {
        let deadline = Date().addingTimeInterval(timeout)
        while Date() < deadline {
            Self.post("com.apple.BiometricKit_Sim.pearl.match")
            if element.waitForExistence(timeout: 1) { return true }
        }
        return false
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
        let places = [app, XCUIApplication(bundleIdentifier: "com.apple.springboard"),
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

    /// Scrolls the page until `element` can be tapped.
    private func reveal(_ element: XCUIElement) -> Bool {
        guard element.waitForExistence(timeout: 20) else { return false }
        for _ in 0..<8 where !element.isHittable {
            app.webViews.firstMatch.swipeUp()
        }
        return element.isHittable
    }

    private func keep(_ name: String) {
        let shot = XCTAttachment(screenshot: app.screenshot())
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

/// The test host's control door on the runner's loopback, read as JSON. A plain HTTP/1.0 GET over Network: App
/// Transport Security has judged a bare IP address differently across iOS versions, and this connection is no part of
/// what the journey tests.
struct Control {
    let port: UInt16

    func get(_ path: String, timeout: TimeInterval = 120) throws -> [String: Any] {
        let reply = Reply()
        let connection = NWConnection(host: "127.0.0.1", port: NWEndpoint.Port(rawValue: port)!, using: .tcp)
        connection.stateUpdateHandler = { state in
            switch state {
            case .ready:
                connection.send(content: Data("GET \(path) HTTP/1.0\r\nHost: 127.0.0.1\r\n\r\n".utf8),
                                completion: .contentProcessed { error in if let error { reply.finish(error) } })
                Self.receive(connection, into: reply)
            case .failed(let error), .waiting(let error):
                reply.finish(error)
            default:
                break
            }
        }
        connection.start(queue: .global())
        let finished = reply.done.wait(timeout: .now() + timeout) == .success
        connection.cancel()
        guard finished else { throw ControlError.noAnswer(path) }
        let (data, error) = reply.result
        if let error { throw error }
        guard let split = data.range(of: Data("\r\n\r\n".utf8)),
              let head = String(data: data[..<split.lowerBound], encoding: .utf8) else { throw ControlError.notHTTP(path) }
        let body = data[split.upperBound...]
        guard head.hasPrefix("HTTP/1.1 200") || head.hasPrefix("HTTP/1.0 200") else {
            throw ControlError.refused(path, String(decoding: body, as: UTF8.self))
        }
        guard let json = try JSONSerialization.jsonObject(with: body) as? [String: Any] else { throw ControlError.notHTTP(path) }
        return json
    }

    private static func receive(_ connection: NWConnection, into reply: Reply) {
        connection.receive(minimumIncompleteLength: 1, maximumLength: 65536) { data, _, complete, error in
            if let data { reply.append(data) }
            if let error { return reply.finish(error) }
            if complete { return reply.finish(nil) }
            receive(connection, into: reply)
        }
    }
}

enum ControlError: Error {
    case noAnswer(String)
    case notHTTP(String)
    case refused(String, String)
}

/// What the connection's callbacks, on Network's own queue, hand back to the waiting test.
private final class Reply: @unchecked Sendable {
    let done = DispatchSemaphore(value: 0)
    private let lock = NSLock()
    private var data = Data()
    private var error: Error?
    private var finished = false

    func append(_ more: Data) {
        lock.withLock { data.append(more) }
    }

    func finish(_ failure: Error?) {
        let first = lock.withLock { () -> Bool in
            guard !finished else { return false }
            finished = true
            error = failure
            return true
        }
        if first { done.signal() }
    }

    var result: (Data, Error?) {
        lock.withLock { (data, error) }
    }
}
