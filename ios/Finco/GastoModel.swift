import FincoCore
import Foundation
import Observation

/// What «Anota un gasto» shows and does. The door's own words, «Anotado», «Por revisar» and «Negado», are all it shows of
/// the ledger.
@MainActor
@Observable
final class GastoModel {
    private(set) var homes: [GastoHome] = []
    private(set) var waiting = 0
    /// The household the person chose when there is more than one; never guessed.
    var chosen: String?
    var text = ""
    private(set) var results: [String] = []
    private(set) var status: String?
    private(set) var problem: String?
    private(set) var readOnly = false
    /// The household whose key the door refused: pairing again is offered for it.
    private(set) var refusedHome: GastoHome?
    private(set) var busy = false
    /// False until the queue and keys were read once, so the screen does not show «pair first» for a moment.
    private(set) var loaded = false
    @ObservationIgnored private let center: GastoCenter

    init(center: GastoCenter = Gasto.center) {
        self.center = center
    }

    var liveHomes: [GastoHome] { homes.filter(\.live) }
    /// «Mandar ahora» needs a household whose key the door has not refused and that has expenses waiting.
    var canResend: Bool { liveHomes.contains { $0.waiting > 0 } }
    var mustChoose: Bool { liveHomes.count > 1 }
    var door: GastoDoor? { mustChoose ? liveHomes.first { $0.id == chosen }?.door : liveHomes.first?.door }

    func refresh() async {
        guard let kept = await center.homes() else {
            problem = Copy.gastoCannotKeep
            return
        }
        loaded = true
        homes = kept.homes
        waiting = kept.waiting
        refusedHome = kept.homes.first { !$0.live && $0.waiting > 0 } ?? kept.homes.first { !$0.live }
        if chosen != nil, !liveHomes.contains(where: { $0.id == chosen }) { chosen = nil }
    }

    func send() async {
        guard !busy else { return }
        clearMessages()
        guard let door else {
            problem = mustChoose ? Copy.gastoChooseHome : Copy.gastoNoHome
            return
        }
        busy = true
        defer { busy = false }
        switch await center.note(text, in: door) {
        case .invalidText(let why):
            problem = why == .empty ? Copy.gastoEmpty : Copy.gastoInvalid
        case .unknownDoor:
            problem = Copy.gastoNoHome
        case .cannotKeep:
            problem = Copy.gastoCannotKeep
        case .queued(let report, _):
            text = ""
            show(report, door: door)
        }
        await refresh()
    }

    /// «Mandar ahora»: every household with a key that the door has not refused.
    func resend() async {
        guard !busy else { return }
        clearMessages()
        busy = true
        defer { busy = false }
        guard let reports = await center.resend() else {
            problem = Copy.gastoCannotKeep
            return
        }
        await refresh()
        for (door, report) in reports.sorted(by: { $0.key.port < $1.key.port }) {
            show(report, door: door)
        }
        if reports.isEmpty { status = Copy.gastoNothingWaits }
    }

    func scanned(_ payload: String) {
        guard let target = try? GastoPairing.parseLink(payload) else {
            clearMessages()
            problem = Copy.gastoNotACode
            return
        }
        Task { await redeem(target) }
    }

    func typed(code: String, address: String) {
        do {
            let target = try GastoPairing.typed(code: code, address: address)
            Task { await redeem(target) }
        } catch PairingError.invalidAddress {
            clearMessages()
            problem = Copy.invalidAddress
        } catch {
            clearMessages()
            problem = Copy.invalidCode
        }
    }

    /// Redeems the code with `POST /atajo/emparejar`, for the «Aparatos» QR, a typed code or the phone page's link.
    func redeem(_ target: GastoPairTarget) async {
        while busy { try? await Task.sleep(for: .milliseconds(50)) }
        busy = true
        defer { busy = false }
        clearMessages()
        let result = await center.pair(target)
        switch result.answer {
        case .paired:
            if result.kept {
                if let flush = result.flush { show(flush, door: target.door) }
                if problem == nil, !readOnly { status = Copy.gastoPaired(result.household) }
            } else {
                problem = Copy.gastoPairNotKept
            }
        case .readOnly: readOnly = true
        case .refused(let reason): problem = Copy.gastoRefused(reason)
        case .unusable: problem = Copy.gastoPairFailed
        case .noAnswer: problem = Copy.gastoNoAnswer
        }
        await refresh()
    }

    /// A household's name, as its door's manifest said it when the app opened it: kept beside its «Gasto» key for Siri,
    /// and shown here at once when this screen was already read.
    func named(_ name: String, for door: GastoDoor) async {
        guard await center.named(name, for: door), loaded else { return }
        await refresh()
    }

    private func name(of door: GastoDoor) -> String {
        homes.first { $0.door == door }?.name ?? door.fallbackName
    }

    private func clearMessages() {
        results = []
        status = nil
        problem = nil
        readOnly = false
    }

    private func show(_ report: GastoFlushReport, door: GastoDoor) {
        results += report.settled.compactMap { settled in settled.word.map { "\($0.rawValue): \(settled.line.texto)" } }
        switch report.end {
        case .empty: break
        case .noAnswer, .kept, .cannotSave: status = Copy.gastoSavedNote
        case .notPaired: problem = Copy.gastoNotPairedNote(home: name(of: door))
        case .readOnly: readOnly = true
        }
    }
}
