import FincoCore
import Foundation
import Observation

enum Phase: Equatable {
    /// The pairing screen; `again` once the door no longer knows this iPhone's session.
    case pairing(again: Bool, message: String?)
    /// The door's entry page with the code in its field, waiting for «Entrar»; `attempt` is the one it belongs to.
    case entering(PairingTarget, attempt: Int)
    case locked(message: String?)
    /// Face ID passed; the app asks the door whether the session still lives.
    case connecting
    case web
    case outage(retry: OutageRetry)
}

/// What «Intentar otra vez» on «Tu Mac no contesta» tries again.
enum OutageRetry: Equatable {
    /// The paired session: its check, after Face ID.
    case session
    /// An entry page not yet answered: no session exists, so nothing asks Face ID for it.
    case entry(PairingTarget)
}

@MainActor
@Observable
final class AppModel {
    private static let suggestionKey = "pairedHost"

    private(set) var phase: Phase
    /// The paired door and its session, read together from the Keychain with Face ID and dropped when the app locks.
    private(set) var door: Door?
    private(set) var cookie: String?
    /// The Mac's name the pairing form starts with: the last one used, kept in the app's defaults as a suggestion only.
    private(set) var suggestedHost: String
    /// A new value makes a new web view, with a new non-persistent store: nothing a page kept outlives a lock.
    private(set) var webEpoch = 0
    /// How many times this launch asked for Face ID; the test build shows it, because the simulator can answer a prompt
    /// faster than a UI test can see the lock screen.
    private(set) var unlockAsks = 0
    /// How many times the privacy cover lifted with a page of the door still in a window. The test build shows it: a
    /// return that locks must lift it over the lock screen, never over the page.
    private(set) var coverLiftsOverPage = 0
    let bridge = WebBridge()
    /// The Face ID prompt is up: a second request would only cancel it.
    @ObservationIgnored private var authenticating = false
    /// A long absence made the pending Face ID answer stale: once it comes back, Face ID is asked again.
    @ObservationIgnored private var askAgain = false
    /// Every entry page shown takes the next number, and «Cancelar» or its page's end takes one too. What an entry page
    /// reports under an older number belongs to an attempt the person already left.
    @ObservationIgnored private var attempt = 0
    /// Every lock, pairing change and session check takes the next number. An answer that comes back under an older one
    /// is about a state the app already left, and opens nothing.
    @ObservationIgnored private var operation = 0
    @ObservationIgnored private var rechecking = false
    @ObservationIgnored private var pairingAgain = false
    @ObservationIgnored private var leftAt: Date?

    init() {
        suggestedHost = UserDefaults.standard.string(forKey: Self.suggestionKey) ?? ""
        phase = Vault.exists() ? .locked(message: nil) : .pairing(again: false, message: nil)
    }

    // MARK: pairing

    func enter(_ target: PairingTarget) {
        suggestedHost = target.door.host
        attempt += 1
        // «Entrar» spends the code and opens a session at the door: an iPhone that could not keep it would leave a live
        // row in «Aparatos» with no app behind it. Both checks come before the code is spent.
        guard Vault.canProtect() else { return phase = .pairing(again: pairingAgain, message: Copy.cannotKeep) }
        // What is left of an earlier pairing goes first: a new one could not take its place in the Keychain.
        guard Vault.clear() else { return phase = .pairing(again: pairingAgain, message: Copy.forgetFailed) }
        phase = .entering(target, attempt: attempt)
    }

    func cancelEntry() {
        attempt += 1
        phase = .pairing(again: pairingAgain, message: nil)
    }

    /// The entry page got the door's cookie: the Mac and the cookie go to the Keychain together, and Face ID reads them
    /// back as every opening does. Until the Keychain takes it, the cookie lives only in this call.
    func paired(_ target: PairingTarget, cookie value: String, attempt: Int) async {
        guard attempt == self.attempt else {
            // The person left this attempt before its cookie came: the session it opened is closed, never kept.
            return await close(target, cookie: value, attempt: attempt, closedMessage: nil)
        }
        do {
            try Vault.save(StoredPairing(door: target.door, cookie: value))
        } catch {
            // The door already spent the code and opened the session: close it there, so «Aparatos» lists it revoked.
            return await close(target, cookie: value, attempt: attempt, closedMessage: Copy.storeFailedClosed)
        }
        UserDefaults.standard.set(target.door.host, forKey: Self.suggestionKey)
        pairingAgain = false
        await unlock()
    }

    /// «Salir» at the door for a session this iPhone does not keep, and the pairing screen says what became of it:
    /// `closedMessage` when the door confirmed, how to end it in «Aparatos» when it did not. A pairing the person has
    /// started since keeps its own screen.
    private func close(_ target: PairingTarget, cookie: String, attempt: Int, closedMessage: String?) async {
        let closed = await SessionCheck.signOut(door: target.door, cookie: cookie)
        guard let message = closed ? closedMessage : Copy.sessionLeftOpen else { return }
        switch phase {
        case .pairing:
            phase = .pairing(again: pairingAgain, message: message)
        case .entering(_, let shown) where shown == attempt:
            self.attempt += 1
            phase = .pairing(again: pairingAgain, message: message)
        default:
            break
        }
    }

    /// The door sent its home page after «Entrar» without a session cookie in the view's store.
    func entryFailed(attempt: Int) {
        guard attempt == self.attempt else { return }
        self.attempt += 1
        phase = .pairing(again: pairingAgain, message: Copy.pairFailed)
    }

    /// The entry page did not load. Its attempt ends with it: a cookie that still comes from it is closed, not kept.
    func entryUnreachable(_ target: PairingTarget, attempt: Int) {
        guard attempt == self.attempt else { return }
        self.attempt += 1
        phase = .outage(retry: .entry(target))
    }

    // MARK: opening

    func unlock() async {
        guard !authenticating else { return }
        authenticating = true
        await authenticate()
    }

    /// Face ID from a scene change, which cannot wait for it. The flag is taken before this returns: the app becomes
    /// active again when the prompt itself goes away, and that turn must find the prompt's answer still pending, not a
    /// free slot for a second prompt.
    private func requestUnlock() {
        guard !authenticating else { return }
        authenticating = true
        Task { await authenticate() }
    }

    private func authenticate() async {
        unlockAsks += 1
        phase = .locked(message: nil)
        let started = operation
        let result: Result<StoredPairing, Error> = await Task.detached {
            Result { try Vault.load(reason: Copy.unlockReason) }
        }.value
        authenticating = false
        guard started == operation else {
            if askAgain {
                askAgain = false
                requestUnlock()
            }
            return
        }
        switch result {
        case .success(let stored):
            // The time away is kept: if the app left while Face ID was being answered, coming back still counts it.
            door = stored.door
            cookie = stored.cookie
            await check()
        case .failure(VaultError.missing):
            pairAgain()
        case .failure:
            phase = .locked(message: Copy.unlockFailed)
        }
    }

    private func check() async {
        guard let door, let cookie else { return }
        operation += 1
        let mine = operation
        phase = .connecting
        let result = await SessionCheck.run(door: door, cookie: cookie)
        guard mine == operation else { return }
        switch result {
        case .alive, .door:
            webEpoch += 1
            phase = .web
        case .pairAgain:
            pairAgain()
        case .outage:
            phase = .outage(retry: .session)
        }
    }

    /// The page goes and the session leaves memory; only a new Face ID reads it back.
    private func lock() {
        operation += 1
        cookie = nil
        webEpoch += 1
        phase = .locked(message: nil)
    }

    /// Only pairing again mends a session the door revoked or let expire: the dead pairing leaves the Keychain, the
    /// door's name stays in the pairing form.
    private func pairAgain() {
        pairingAgain = true
        phase = .pairing(again: true, message: forget() ? nil : Copy.forgetFailed)
    }

    /// Ends the pairing in memory and in the Keychain. False when the Keychain kept the item: the pairing screen says
    /// so, and the next pairing removes it before it spends a code.
    private func forget() -> Bool {
        operation += 1
        cookie = nil
        webEpoch += 1
        return Vault.clear()
    }

    /// The web view could not take the cookie into its store, so no page of the door would open with it.
    func sessionUnusable() {
        pairAgain()
    }

    // MARK: while a page shows

    /// The session cookie left the page's store, or another took its place: «Salir» on a page, which the door answers
    /// by closing the session and removing its cookie. The pairing ends with it, on the app's own pairing screen.
    func signedOut() {
        guard phase == .web else { return }
        pairingAgain = false
        phase = .pairing(again: false, message: forget() ? nil : Copy.forgetFailed)
    }

    /// A page of the door answered 403. It may be the person's role; if the session itself died, pair again.
    func pageRefused() {
        guard let door, let cookie, !rechecking else { return }
        rechecking = true
        let mine = operation
        Task {
            defer { rechecking = false }
            let result = await SessionCheck.run(door: door, cookie: cookie)
            if case .pairAgain = result, mine == operation, phase == .web { pairAgain() }
        }
    }

    func doorStoppedAnswering() {
        phase = .outage(retry: .session)
    }

    func retry() {
        guard case .outage(let what) = phase else { return }
        switch what {
        case .entry(let target):
            enter(target)
        case .session:
            Task { if cookie != nil { await check() } else { await unlock() } }
        }
    }

    // MARK: leaving and coming back

    /// Every state keeps the time it left: a Face ID or a session check still running may open the page while the app
    /// is away.
    func didEnterBackground(now: Date = Date()) {
        if phase == .web { bridge.closePresented() }
        leftAt = now
    }

    /// Runs before the cover lifts, so the lock is in place before anything of the page could show again.
    func didBecomeActive(now: Date = Date()) {
        let away = AwayClock.needsUnlock(leftAt: leftAt, now: now)
        leftAt = nil
        switch phase {
        case .web, .connecting, .outage(retry: .session):
            guard away else { return }
            lock()
            requestUnlock()
        case .locked(let message) where message == nil:
            if away && authenticating {
                // That Face ID answers for the person before the absence: it opens nothing, and the prompt comes again.
                operation += 1
                askAgain = true
            }
            // After a refusal the person taps the button: coming back from the cancelled prompt must not ask again.
            requestUnlock()
        default:
            break
        }
    }

    // MARK: the privacy cover

    /// Whether the screen may be seen as it is now: a page of the door only while the app is open on it.
    var screenIsSafe: Bool { phase == .web || !bridge.pageOnScreen }

    func coverLifted() {
        if bridge.pageOnScreen { coverLiftsOverPage += 1 }
    }
}
