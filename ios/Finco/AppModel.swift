import FincoCore
import Foundation
import Observation

enum Phase: Equatable {
    /// The pairing screen; `again` once this iPhone's pairing no longer opens the door.
    case pairing(again: Bool, message: String?)
    /// The door's entry page with the code in its field, waiting for «Entrar»; `attempt` is the one it belongs to.
    case entering(PairingTarget, attempt: Int)
    case locked(message: String?)
    /// Face ID passed; the app asks the door whether the session still lives.
    case connecting
    case web
    case outage(retry: OutageRetry)
    /// The door answered, but this app and the door speak contracts that no longer match; the pairing stays.
    case incompatible(Compatibility)

    /// How the test build's record of the privacy cover names the screen it uncovered.
    var name: String {
        switch self {
        case .pairing: return "pairing"
        case .entering: return "entering"
        case .locked: return "locked"
        case .connecting: return "connecting"
        case .web: return "web"
        case .outage: return "outage"
        case .incompatible: return "incompatible"
        }
    }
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
    private static let noticesKey = "openSessionNotices"
    private static let lastHouseholdKey = "lastHousehold"

    private(set) var phase: Phase
    /// The paired door and its session, read together from the Keychain with Face ID and dropped when the app locks.
    private(set) var door: Door?
    private(set) var cookie: String?
    /// The pairings this iPhone keeps, read from the Keychain's attributes without Face ID. Nothing lists another
    /// household than these, and the app never asks a door for one.
    private(set) var book: PairingBook
    /// The household the app opens or shows: the last one used while it is still paired. Its id is its door's.
    private(set) var selectedID: String?
    /// The Mac's name the pairing form starts with: the last one used, kept in the app's defaults as a suggestion only.
    private(set) var suggestedHost: String
    /// A new value makes a new web view, with a new non-persistent store: nothing a page kept outlives a lock.
    private(set) var webEpoch = 0
    /// How many times this launch asked for Face ID; the test build shows it, because the simulator can answer a prompt
    /// faster than a UI test can see the lock screen.
    private(set) var unlockAsks = 0
    /// The test build's record, in order, of what the privacy cover and Face ID did: `raise`, `lift`, `paired` (a new
    /// pairing reached the app), `deferred` (a Face ID request waited for the cover) and `ask`. The journey reads the
    /// order once the app is back, since the cover hides what happened under it. Outside the test build it stays empty.
    private(set) var coverAndFaceID: [String] = []
    /// The test build's record, in order, of each Face ID answer and the Keychain read after it (`TestMode.noteRead`),
    /// taken when the answer reaches the app. Outside the test build it stays empty.
    private(set) var keychainReads: [String] = []
    /// Sessions the door may have opened for this iPhone that it neither keeps nor saw closed, kept in the app's
    /// defaults until the person reads them.
    private(set) var notices: OpenSessionNotices
    /// The test build's record of the privacy cover: how many times it lifted, and what the last lift uncovered, the
    /// phase and how many pages of the door its own walk of the windows found.
    private(set) var coverLifts = 0
    private(set) var lastUncovered = ""
    /// How many session checks answered after the app had left the state that asked them, and what the last of them
    /// said, such as `alive`: the test build shows both, so that a check that failed is not taken for the door's answer.
    private(set) var staleChecks = 0
    private(set) var lastStaleCheck = ""
    /// The process the door's page runs in, by the test build's reading when its load finished; 0 while a load is
    /// under way, when the reading failed and outside the test build, so a reading always belongs to the page shown.
    private(set) var pageProcess: Int32 = 0
    /// The entries the person left after «Entrar», alive off screen until the door's answer says what they opened.
    private var leftEntries: [UUID: EntryWebView.Coordinator] = [:]
    var entriesLeftWaiting: Int { leftEntries.count }
    let bridge = WebBridge()
    /// «Anota un gasto», the native screen: its state, and whether it shows over whatever the app is on.
    let gasto = GastoModel()
    var gastoOpen = false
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
    @ObservationIgnored private weak var shownEntry: EntryWebView.Coordinator?
    /// The privacy cover is up, and a Face ID request waits for it to lift.
    @ObservationIgnored private var covered = false
    @ObservationIgnored private var unlockWhenUncovered = false

    init() {
        suggestedHost = UserDefaults.standard.string(forKey: Self.suggestionKey) ?? ""
        var kept = UserDefaults.standard.data(forKey: Self.noticesKey)
            .flatMap { try? JSONDecoder().decode(OpenSessionNotices.self, from: $0) } ?? OpenSessionNotices()
        kept.launched()
        notices = kept
        book = PairingBook(Vault.households())
        selectedID = UserDefaults.standard.string(forKey: Self.lastHouseholdKey)
        phase = Vault.exists() ? .locked(message: nil) : .pairing(again: false, message: nil)
        saveNotices()
    }

    // MARK: «Anota un gasto»

    func openGasto() {
        gastoOpen = true
    }

    /// The phone page's «Conectar el atajo «Gasto»» link, taken instead of opening Shortcuts: the screen redeems its code.
    func gastoLinkTapped(_ target: GastoPairTarget) {
        gastoOpen = true
        Task { await gasto.redeem(target) }
    }

    // MARK: pairing

    func enter(_ target: PairingTarget) {
        suggestedHost = target.door.host
        attempt += 1
        // «Entrar» spends the code and opens a session at the door: an iPhone that could not keep it would leave a live
        // row in «Aparatos» with no app behind it. Both checks come before the code is spent.
        guard Vault.canProtect() else { return phase = .pairing(again: pairingAgain, message: Copy.cannotKeep) }
        // What is left of an earlier pairing of this same household goes first: a new one could not take its place in the
        // Keychain. Another household's pairing stays.
        guard Vault.clear(target.door.id) else { return phase = .pairing(again: pairingAgain, message: Copy.forgetFailed) }
        // The household's item is gone, so it leaves the list and the selection with it.
        book.remove(target.door.id)
        if selectedID == target.door.id { select(nil) }
        phase = .entering(target, attempt: attempt)
    }

    /// The entry page on screen, so that «Cancelar» can keep its exchange with the door alive.
    func entryShown(_ entry: EntryWebView.Coordinator) {
        shownEntry = entry
    }

    /// «Cancelar» leaves at once. An «Entrar» the door has not answered yet stays alive off screen until it does: a
    /// session it opens is closed at the door, and one this iPhone cannot see closed becomes a notice, which leaves
    /// whatever the person does next as it is.
    func cancelEntry() {
        attempt += 1
        if let entry = shownEntry, let sentAt = entry.leave() {
            leftEntries[entry.id] = entry
            notices.wait(entry.id, host: entry.target.door.id, sentAt: sentAt)
            saveNotices()
        }
        phase = .pairing(again: pairingAgain, message: nil)
    }

    /// The entry page got the door's cookie: the Mac and the cookie go to the Keychain together, and Face ID reads them
    /// back as every opening does. Until the Keychain takes it, the cookie lives only in this call.
    func paired(_ entry: EntryWebView.Coordinator, cookie value: String) async {
        guard entry.attempt == attempt else {
            // The person left this attempt before its cookie came: the session it opened is closed, never kept.
            return await close(entry, cookie: value, closedMessage: nil)
        }
        do {
            let door = entry.target.door
            try Vault.save(StoredPairing(door: door, cookie: value))
        } catch {
            // The door already spent the code and opened the session: close it there, so «Aparatos» lists it revoked.
            return await close(entry, cookie: value, closedMessage: Copy.storeFailedClosed)
        }
        UserDefaults.standard.set(entry.target.door.host, forKey: Self.suggestionKey)
        // The door says the household's name at its first session check, which this pairing's Face ID opening makes.
        book.keep(Household(door: entry.target.door, name: Household.fallbackName(for: entry.target.door)))
        select(entry.target.door.id)
        pairingAgain = false
        record("paired")
        // The cookie may come while the app is away: the lock screen waits under the cover, and Face ID with it.
        phase = .locked(message: nil)
        requestUnlock()
    }

    /// «Salir» at the door for a session this iPhone does not keep. Its notice waits from before the door is asked, so
    /// that an app that ends before the answer still shows it on its next launch; a close the door did not confirm shows
    /// it at once. Only the attempt still on screen goes back to pairing, saying `closedMessage` once the door confirmed.
    private func close(_ entry: EntryWebView.Coordinator, cookie: String, closedMessage: String?) async {
        let host = entry.target.door.id, sentAt = entry.sentAt ?? Date()
        notices.wait(entry.id, host: host, sentAt: sentAt)
        saveNotices()
        let closed = await SessionCheck.signOut(door: entry.target.door, cookie: cookie)
        leftEntries[entry.id] = nil
        if closed {
            notices.settle(entry.id)
        } else {
            notices.show(entry.id, host: host, sentAt: sentAt)
        }
        saveNotices()
        guard case .entering(_, let shown) = phase, shown == entry.attempt else { return }
        attempt += 1
        phase = .pairing(again: pairingAgain, message: closed ? closedMessage : nil)
    }

    /// A left entry's «Entrar» ended with no session reaching this iPhone: `mayBeOpen` when the door's answer never
    /// came whole, so the app cannot tell whether it opened one.
    func leftEntryEnded(_ entry: EntryWebView.Coordinator, mayBeOpen: Bool) {
        guard leftEntries.removeValue(forKey: entry.id) != nil else { return }
        if mayBeOpen {
            notices.show(entry.id, host: entry.target.door.id, sentAt: entry.sentAt ?? Date())
        } else {
            notices.settle(entry.id)
        }
        saveNotices()
    }

    /// «Entendido» on the notice.
    func dismissNotices() {
        notices.dismiss()
        saveNotices()
    }

    private func saveNotices() {
        UserDefaults.standard.set(try? JSONEncoder().encode(notices), forKey: Self.noticesKey)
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

    /// Face ID from a scene change or a new pairing, neither of which can wait for it. The flag is taken before this
    /// returns: the app becomes active again when the prompt itself goes away, and that turn must find the prompt's
    /// answer still pending, not a free slot for a second prompt.
    private func requestUnlock() {
        guard !authenticating else { return }
        authenticating = true
        Task { await authenticate() }
    }

    /// Asks Face ID, unless the privacy cover is up: then the request waits for the cover to lift, so the cover always
    /// lifts first over the lock screen, since a prompt that came first would take the app away again and leave the
    /// first screen it uncovers to chance. The cover is read in the turn that starts the prompt, with no suspension
    /// between the two, and not where the prompt was asked for: the app can leave between those, whoever asked (a scene
    /// change, a new pairing, the button, «Reintentar»).
    private func authenticate() async {
        // Any request to ask again came while this one waited to start: the prompt this call asks, now or once the
        // cover lifts, is the one it wanted.
        askAgain = false
        guard !covered else {
            authenticating = false
            unlockWhenUncovered = true
            phase = .locked(message: nil)
            return record("deferred")
        }
        unlockAsks += 1
        record("ask")
        phase = .locked(message: nil)
        let started = operation
        // The household this opening is for is read first: a change of selection while Face ID waits is another opening.
        guard let opening = book.opening(last: selectedID)?.id ?? selectedID else {
            authenticating = false
            return pairAgain()
        }
        if selectedID != opening { select(opening) }
        let asked = Vault.ask(opening, reason: Copy.unlockReason)
        let result = await asked.value
        keychainReads += TestMode.takeReadNotes()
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
            select(stored.door.id)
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
        let probed = await SessionCheck.probe(door: door, cookie: cookie)
        let result = probed.result
        guard mine == operation else {
            staleChecks += 1
            lastStaleCheck = Self.name(of: result)
            return
        }
        switch result {
        case .alive, .door:
            if let name = probed.name { nameSeen(name, for: door) }
            webEpoch += 1
            phase = .web
        case .pairAgain:
            pairAgain()
        case .outage:
            phase = .outage(retry: .session)
        case .incompatible(let fit):
            if let name = probed.name { nameSeen(name, for: door) }
            phase = .incompatible(fit)
        }
    }

    private static func name(of result: ProbeResult) -> String {
        switch result {
        case .alive: return "alive"
        case .outage: return "outage"
        case .incompatible(let fit): return "incompatible \(fit)"
        case .pairAgain(let reason): return "pair-again \(reason)"
        case .door(let status): return "door \(status)"
        }
    }

    /// The page goes and the session leaves memory; only a new Face ID reads it back.
    private func lock() {
        operation += 1
        cookie = nil
        webEpoch += 1
        phase = .locked(message: nil)
    }

    /// Only a new code mends a pairing that no longer opens the door, whether the door refused it or this iPhone can no
    /// longer read it or hand it to its page: the dead pairing leaves the Keychain, the door's name stays in the form.
    private func pairAgain() {
        pairingAgain = true
        phase = .pairing(again: true, message: forget() ? nil : Copy.forgetFailed)
    }

    /// «Emparejar este iPhone otra vez» on a lock that could not open the pairing. A Keychain item that no longer opens,
    /// as a new Face ID enrolment may leave it, fails every try and may outlive deleting the app: without this the app
    /// would stay on the lock, and getting out would rest on reinstalling it. Forgetting asks no Face ID; the session at
    /// the Mac lives until «Aparatos» revokes it or it expires unused.
    func pairAgainFromLock() {
        guard case .locked(let message) = phase, message != nil else { return }
        pairAgain()
    }

    /// Ends the pairing in memory and in the Keychain. False when the Keychain kept the item: the pairing screen says
    /// so, and the next pairing removes it before it spends a code.
    private func forget() -> Bool {
        operation += 1
        cookie = nil
        webEpoch += 1
        guard let id = door?.id ?? selectedID else { return true }
        forgottenName = book.household(id)?.name
        // Only this household's pairing goes; every other household stays paired and signed in at its own door.
        book.remove(id)
        if selectedID == id { select(nil) }
        door = nil
        return Vault.clear(id)
    }

    /// The web view could not take the cookie into its store, so no page of the door would open with it.
    func sessionUnusable() {
        pairAgain()
    }

    // MARK: households

    /// The household whose pairing was just forgotten, for the pairing screen's help.
    private(set) var forgottenName: String?
    /// The Keychain's answer to the last rename, shown in the test build only.
    private(set) var renameStatus = ""

    /// The name a notice names its door's household by: the list's, else the row's.
    func householdName(forDoorID id: String) -> String? {
        book.household(id)?.name ?? Household.fallbackName(forDoorID: id)
    }

    /// The list of this iPhone's pairings is open over the page, asked by the page's own «Tus hogares» link.
    var showingHouseholds = false

    /// «Personas de este hogar» in the list lets the door's own «Tus hogares» page load once, for the household open: its
    /// people and their roles. Any other request for that page is the app's list again.
    @ObservationIgnored private var peoplePageAllowed = false

    func openPeoplePage() {
        guard phase == .web, let door, let view = bridge.webView else { return }
        showingHouseholds = false
        peoplePageAllowed = true
        view.load(URLRequest(url: door.households, timeoutInterval: 15))
    }

    /// True once for the load `openPeoplePage` asked for.
    func takesPeoplePass() -> Bool {
        defer { peoplePageAllowed = false }
        return peoplePageAllowed
    }

    /// The page's «Tus hogares» link was tapped: the app answers it with its own list, never the door's page, which lists
    /// only the household of its own door.
    func householdsAsked() {
        guard phase == .web else { return }
        showingHouseholds = true
    }

    /// The name of the household open: the household's, as its door says it.
    var householdName: String {
        selectedID.flatMap { book.household($0)?.name } ?? door?.host ?? ""
    }

    private func select(_ id: String?) {
        selectedID = id
        if let id { UserDefaults.standard.set(id, forKey: Self.lastHouseholdKey) } else { UserDefaults.standard.removeObject(forKey: Self.lastHouseholdKey) }
    }

    /// The door's manifest names the household: the list says it, the item's label keeps it, and so do the «Gasto» keys,
    /// which Siri reads with the iPhone locked.
    private func nameSeen(_ name: String, for door: Door) {
        // Before the list's check: the «Gasto» keys may lack a name the list already has, as after an update.
        Task { await gasto.named(name, for: GastoDoor(host: door.host, port: door.port)) }
        guard book.household(door.id)?.name != name else { return }
        book.keep(Household(door: door, name: name))
        renameStatus = "\(door.id)=\(Vault.rename(door.id, to: name))"
    }

    /// A household chosen in the list. Its own session opens with its own Face ID: nothing of the household shown is
    /// kept for it, and its web view gets a new non-persistent store.
    func switchTo(_ id: String) {
        showingHouseholds = false
        guard phase == .web, id != selectedID, book.household(id) != nil else { return }
        bridge.closePresented()
        select(id)
        lock()
        door = nil
        requestUnlock()
    }

    /// «Emparejar otro hogar»: the pairing screen, with the way back to the household that was open.
    func pairAnother() {
        showingHouseholds = false
        guard phase == .web else { return }
        bridge.closePresented()
        pairingAgain = false
        lock()
        door = nil
        phase = .pairing(again: false, message: nil)
    }

    /// «Volver a mi hogar» on the pairing screen: Face ID again, for the household that was open or the first one kept.
    func cancelPairing() {
        guard case .pairing = phase, !book.isEmpty else { return }
        phase = .locked(message: nil)
        requestUnlock()
    }

    // MARK: while a page shows

    /// «Salir» on a page, which the door answers by closing the session, removing its cookie and sending the page to
    /// its entry page: the cookie left the page's store or another took its place, or the door said the session is
    /// closed when the page went there. The pairing ends with it, on the app's own pairing screen.
    func signedOut() {
        guard phase == .web else { return }
        pairingAgain = false
        phase = .pairing(again: false, message: forget() ? nil : Copy.forgetFailed)
    }

    /// A page went to the door's entry page, which «Salir» does once the door closed the session. The door says whether
    /// it did; a page that only links there keeps the pairing.
    func entryPageAsked() {
        guard let door, let cookie, phase == .web else { return }
        let mine = operation
        Task {
            let result = await SessionCheck.run(door: door, cookie: cookie)
            if case .pairAgain = result, mine == operation, phase == .web { signedOut() }
        }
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

    /// A page of the door started loading: the process the last one ran in no longer names the page.
    func pageLoadStarted() {
        pageProcess = 0
    }

    /// A page of the door finished loading, in `process` by the test build's reading; nil outside it.
    func pageLoaded(process: Int32?) {
        pageProcess = process ?? 0
    }

    func retry() {
        if case .incompatible = phase {
            Task { if cookie != nil { await check() } else { await unlock() } }
            return
        }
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
        if phase == .web { bridge.cancelDialog() }
        leftAt = now
    }

    /// Runs before the cover lifts, so the lock is in place before anything of the page could show again.
    func didBecomeActive(now: Date = Date()) {
        let away = AwayClock.needsUnlock(leftAt: leftAt, now: now)
        leftAt = nil
        switch phase {
        case .web, .connecting, .outage(retry: .session), .incompatible:
            guard away else { return }
            if phase == .web { bridge.closePresented() }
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

    func coverRaised() {
        covered = true
        record("raise")
    }

    /// The screen is uncovered as it is now, and a Face ID request that waited for it goes. `uncoveredPages` is the
    /// test build's own count of the door's pages in a window at that moment; nil when no cover lifted, or outside the
    /// test build.
    func coverLifted(uncoveredPages: Int?) {
        covered = false
        if let uncoveredPages {
            coverLifts += 1
            lastUncovered = "\(phase.name) \(uncoveredPages)"
            record("lift")
        }
        if unlockWhenUncovered {
            unlockWhenUncovered = false
            requestUnlock()
        }
    }

    private func record(_ event: String) {
        if TestMode.on { coverAndFaceID.append(event) }
    }
}
