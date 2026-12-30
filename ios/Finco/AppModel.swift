import FincoCore
import Foundation
import Observation

enum Phase: Equatable {
    /// The pairing screen; `again` once the door no longer knows this iPhone's session.
    case pairing(again: Bool, message: String?)
    /// The door's entry page with the code in its field, waiting for «Entrar».
    case entering(PairingTarget)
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
    let bridge = WebBridge()
    /// The Face ID prompt is up: a second request would only cancel it.
    @ObservationIgnored private var authenticating = false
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
        // «Entrar» spends the code and opens a session at the door: an iPhone that could not keep it would leave a live
        // row in «Aparatos» with no app behind it.
        guard Vault.canProtect() else { return phase = .pairing(again: pairingAgain, message: Copy.storeFailed) }
        phase = .entering(target)
    }

    func cancelEntry() {
        phase = .pairing(again: pairingAgain, message: nil)
    }

    /// The entry page got the door's cookie: the Mac and the cookie go to the Keychain together, and Face ID reads them
    /// back as every opening does. Until the Keychain takes it, the cookie lives only in this call.
    func paired(_ target: PairingTarget, cookie value: String) async {
        do {
            try Vault.save(StoredPairing(door: target.door, cookie: value))
        } catch {
            // The door already opened the session: close it there, so «Aparatos» keeps no row for it.
            await SessionCheck.signOut(door: target.door, cookie: value)
            return phase = .pairing(again: pairingAgain, message: Copy.storeFailed)
        }
        UserDefaults.standard.set(target.door.host, forKey: Self.suggestionKey)
        pairingAgain = false
        await unlock()
    }

    /// The door sent its home page after «Entrar» without a session cookie in the view's store.
    func entryFailed() {
        phase = .pairing(again: pairingAgain, message: Copy.pairFailed)
    }

    func entryUnreachable(_ target: PairingTarget) {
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
        guard started == operation else { return }
        switch result {
        case .success(let stored):
            door = stored.door
            cookie = stored.cookie
            leftAt = nil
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
        forget()
        pairingAgain = true
        phase = .pairing(again: true, message: nil)
    }

    private func forget() {
        operation += 1
        Vault.clear()
        cookie = nil
        webEpoch += 1
    }

    /// The web view could not take the cookie into its store, so no page of the door would open with it.
    func sessionUnusable() {
        pairAgain()
    }

    // MARK: while a page shows

    /// «Salir» on a page: the door closed this iPhone's session and sent the entry page, which here is the app's own
    /// pairing screen. The cookie gone from the page's store means the same.
    func signedOut() {
        guard phase == .web else { return }
        forget()
        pairingAgain = false
        phase = .pairing(again: false, message: nil)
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

    func didEnterBackground(now: Date = Date()) {
        switch phase {
        case .web:
            bridge.closePresented()
            leftAt = now
        case .connecting, .outage(retry: .session):
            leftAt = now
        default:
            break
        }
    }

    /// Runs before the cover lifts, so the lock is in place before anything of the page could show again.
    func didBecomeActive(now: Date = Date()) {
        switch phase {
        case .web, .connecting, .outage(retry: .session):
            let away = AwayClock.needsUnlock(leftAt: leftAt, now: now)
            leftAt = nil
            guard away else { return }
            lock()
            requestUnlock()
        case .locked(let message) where message == nil:
            // After a refusal the person taps the button: coming back from the cancelled prompt must not ask again.
            requestUnlock()
        default:
            break
        }
    }
}
