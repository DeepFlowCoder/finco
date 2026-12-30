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
    case session
    case entry(PairingTarget)
}

@MainActor
@Observable
final class AppModel {
    private static let hostKey = "pairedHost"

    private(set) var phase: Phase
    /// The paired door. Its name is no secret, so it stays in the app's defaults and the pairing screen offers it again.
    private(set) var door: Door?
    /// The session cookie, read from the Keychain with Face ID and dropped when the app locks.
    private(set) var cookie: String?
    /// A new value makes a new web view, with a new non-persistent store: nothing a page kept outlives a lock.
    private(set) var webEpoch = 0
    /// How many times this launch asked for Face ID; the test build shows it, because the simulator can answer a prompt
    /// faster than a UI test can see the lock screen.
    private(set) var unlockAsks = 0
    let bridge = WebBridge()
    private let vault = Vault()
    @ObservationIgnored private var unlocking = false
    @ObservationIgnored private var rechecking = false
    @ObservationIgnored private var pairingAgain = false
    @ObservationIgnored private var leftAt: Date?

    init() {
        door = UserDefaults.standard.string(forKey: Self.hostKey).map { Door(host: $0) }
        phase = door == nil ? .pairing(again: false, message: nil) : .locked(message: nil)
    }

    // MARK: pairing

    func enter(_ target: PairingTarget) {
        phase = .entering(target)
    }

    func cancelEntry() {
        phase = .pairing(again: pairingAgain, message: nil)
    }

    /// The entry page got the door's cookie: it goes to the Keychain, and Face ID reads it back as every opening does.
    func paired(_ target: PairingTarget, cookie value: String) async {
        do {
            try vault.save(value)
        } catch {
            return phase = .pairing(again: pairingAgain, message: Copy.storeFailed)
        }
        UserDefaults.standard.set(target.door.host, forKey: Self.hostKey)
        door = target.door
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
        guard let door else { return phase = .pairing(again: false, message: nil) }
        guard !unlocking else { return }
        unlocking = true
        defer { unlocking = false }
        unlockAsks += 1
        phase = .locked(message: nil)
        let vault = vault
        let result: Result<String, Error> = await Task.detached {
            Result { try vault.load(reason: Copy.unlockReason) }
        }.value
        switch result {
        case .success(let value):
            cookie = value
            leftAt = nil
            await check(door: door, cookie: value)
        case .failure(VaultError.missing):
            pairAgain()
        case .failure:
            phase = .locked(message: Copy.unlockFailed)
        }
    }

    private func check(door: Door, cookie value: String) async {
        phase = .connecting
        let result = await SessionCheck.run(door: door, cookie: value)
        // The app locked while the door was answering: that answer opens nothing.
        guard cookie == value else { return }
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

    /// Only pairing again mends a session the door revoked or let expire: the dead cookie leaves the Keychain, the
    /// door's name stays for the pairing screen.
    private func pairAgain() {
        vault.clear()
        cookie = nil
        pairingAgain = true
        webEpoch += 1
        phase = .pairing(again: true, message: nil)
    }

    /// The web view could not take the cookie into its store, so no page of the door would open with it.
    func sessionUnusable() {
        pairAgain()
    }

    // MARK: while a page shows

    /// A page of the door answered 403. It may be the person's role; if the session itself died, pair again.
    func pageRefused() {
        guard let door, let cookie, !rechecking else { return }
        rechecking = true
        Task {
            defer { rechecking = false }
            let result = await SessionCheck.run(door: door, cookie: cookie)
            if case .pairAgain = result, self.cookie == cookie, phase == .web { pairAgain() }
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
            Task {
                if let door, let cookie { await check(door: door, cookie: cookie) } else { await unlock() }
            }
        }
    }

    // MARK: leaving and coming back

    func didEnterBackground(now: Date = Date()) {
        switch phase {
        case .web:
            bridge.closePresented()
            leftAt = now
        case .connecting, .outage:
            leftAt = now
        default:
            break
        }
    }

    func didBecomeActive(now: Date = Date()) async {
        switch phase {
        case .web, .connecting, .outage:
            let away = AwayClock.needsUnlock(leftAt: leftAt, now: now)
            leftAt = nil
            guard away else { return }
            cookie = nil
            webEpoch += 1
            await unlock()
        case .locked(let message) where message == nil:
            // After a refusal the person taps the button: coming back from the cancelled prompt must not ask again.
            await unlock()
        default:
            break
        }
    }
}
