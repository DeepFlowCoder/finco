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
    @ObservationIgnored private let center: GastoCenter

    init(center: GastoCenter = Gasto.center) {
        self.center = center
    }

    var liveHomes: [GastoHome] { homes.filter(\.live) }
    var mustChoose: Bool { liveHomes.count > 1 }
    var door: GastoDoor? { mustChoose ? liveHomes.first { $0.id == chosen }?.door : liveHomes.first?.door }

    func refresh() async {
        guard let kept = await center.homes() else {
            problem = Copy.gastoCannotKeep
            return
        }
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
        case .queued(let report, let count):
            text = ""
            show(report, waiting: count, door: door)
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
            show(report, waiting: homes.first { $0.door == door }?.waiting ?? 0, door: door)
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
                status = Copy.gastoPaired(target.door.household)
                if let flush = result.flush { show(flush, waiting: 0, door: target.door) }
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

    private func clearMessages() {
        results = []
        status = nil
        problem = nil
        readOnly = false
    }

    private func show(_ report: GastoFlushReport, waiting count: Int, door: GastoDoor) {
        results += report.settled.compactMap { settled in settled.word.map { "\($0.rawValue): \(settled.line.texto)" } }
        switch report.end {
        case .empty: break
        case .noAnswer, .kept, .cannotSave: status = Copy.gastoSaved(max(count, 1))
        case .notPaired: problem = Copy.gastoNotPaired(home: door.household, waiting: max(count, 1))
        case .readOnly: readOnly = true
        }
    }
}
