import Foundation

/// The door's own words for a line it settled; the app shows nothing else of the ledger.
public enum GastoWord: String, Equatable {
    case noted = "Anotado"
    case review = "Por revisar"
    case denied = "Negado"

    init?(state: String) {
        switch state {
        case GastoContract.stateNoted: self = .noted
        case GastoContract.stateReview: self = .review
        case GastoContract.stateDenied: self = .denied
        default: return nil
        }
    }
}

public struct GastoLineResult: Equatable {
    public let id: String
    public let state: String
}

public struct GastoSettled: Equatable {
    public let line: GastoLine
    /// Nil for a state the contract does not document: the line still leaves the queue, the door having settled it.
    public let word: GastoWord?
}

/// What the door answered to a batch.
public enum GastoLineAnswer: Equatable {
    case results([GastoLineResult])
    /// `403` with one of the reasons that mean this iPhone is no longer paired.
    case notPaired(reason: String)
    /// `403` for a person who only reads.
    case readOnly
    /// Anything else, a `409` for a write in progress, a `400`, a `5xx` or a body that is not the documented shape: the
    /// batch stays as it is.
    case kept(status: Int)

    /// `200 {"resultados":[{"id","estado",…}]}`; a `403` carries `{"estado":"negado","motivo":"…"}`.
    public static func parse(status: Int, body: Data) -> GastoLineAnswer {
        let json = (try? JSONSerialization.jsonObject(with: body)) as? [String: Any]
        if status == 200 {
            guard let rows = json?["resultados"] as? [[String: Any]] else { return .kept(status: status) }
            return .results(rows.compactMap { row in
                guard let id = row["id"] as? String, let state = row["estado"] as? String, !state.isEmpty else { return nil }
                return GastoLineResult(id: id, state: state)
            })
        }
        if status == 403, let reason = json?["motivo"] as? String {
            if GastoContract.notPaired.contains(reason) { return .notPaired(reason: reason) }
            if reason == GastoContract.readOnlyReason { return .readOnly }
        }
        return .kept(status: status)
    }
}

/// The on-device queue: every line waits here, with its id, before anything is sent, and leaves only when its door
/// settled it.
public struct GastoQueue: Equatable, Codable {
    public private(set) var lines: [GastoLine]

    public init(lines: [GastoLine] = []) {
        self.lines = lines
    }

    public var count: Int { lines.count }

    public func count(for door: GastoDoor) -> Int { lines.filter { $0.door == door }.count }

    public mutating func add(_ new: [GastoLine]) {
        let known = Set(lines.map(\.id))
        lines += new.filter { !known.contains($0.id) }
    }

    /// The next batch for one door: its own lines only, oldest first, at most 50.
    public func batch(for door: GastoDoor) -> [GastoLine] {
        Array(lines.filter { $0.door == door }.prefix(GastoContract.batchSize))
    }

    /// Drops only the lines of `sent` whose id came back with a state that is not `pendiente`; a line the door left
    /// pending, one it did not mention and an id it was never sent stay or change nothing. An id answered twice counts once.
    @discardableResult
    public mutating func apply(_ results: [GastoLineResult], to sent: [GastoLine]) -> [GastoSettled] {
        let sentIds = Set(sent.map(\.id))
        var settled: [GastoSettled] = []
        var done = Set<String>()
        for result in results where result.state != GastoContract.statePending && sentIds.contains(result.id) && !done.contains(result.id) {
            guard let line = lines.first(where: { $0.id == result.id && sent.contains($0) }) else { continue }
            done.insert(result.id)
            settled.append(GastoSettled(line: line, word: GastoWord(state: result.state)))
        }
        lines.removeAll { done.contains($0.id) }
        return settled
    }

    public func encoded() -> Data {
        // Encoding plain values cannot fail.
        try! JSONEncoder().encode(self)
    }

    public static func decode(_ data: Data) -> GastoQueue? {
        try? JSONDecoder().decode(GastoQueue.self, from: data)
    }
}
