import Foundation

public enum GastoTransportAnswer {
    case answered(status: Int, body: Data)
    /// No answer at all: no connection, a timeout, Tailscale off or the Mac asleep.
    case none
}

/// One POST to a door, JSON, with the key as a bearer when there is one. The app's own implementation never follows a
/// redirect, so a key only ever reaches the door it was sent to.
public protocol GastoTransport {
    func post(to door: GastoDoor, path: String, key: String?, body: Data) async -> GastoTransportAnswer
}

public enum GastoFlushEnd: Equatable {
    /// Nothing waits for this door any more.
    case empty
    case noAnswer
    case notPaired(reason: String)
    case readOnly
    /// The door answered something that settles no line (pending lines, a `409`, a `5xx`): everything stays.
    case kept
    /// The queue could not be written after the door settled lines: what is on disk still has them, and sending them
    /// again is safe.
    case cannotSave
}

public struct GastoFlushReport: Equatable {
    public var settled: [GastoSettled] = []
    public var end: GastoFlushEnd = .empty
}

public enum GastoSync {
    /// Sends what waits for `door`, in batches of 50, with `key`. Lines of another door are never touched. The queue is
    /// saved after every batch that settled lines, and only those lines leave it.
    public static func flush(_ queue: inout GastoQueue, door: GastoDoor, key: String, transport: GastoTransport,
                             save: (GastoQueue) throws -> Void) async -> GastoFlushReport {
        var report = GastoFlushReport()
        while true {
            let batch = queue.batch(for: door)
            if batch.isEmpty { return report }
            let body = try! JSONSerialization.data(withJSONObject: ["lineas": batch.map(\.wire)], options: [.sortedKeys])
            switch await transport.post(to: door, path: GastoContract.linePath, key: key, body: body) {
            case .none:
                report.end = .noAnswer
                return report
            case .answered(let status, let answer):
                switch GastoLineAnswer.parse(status: status, body: answer) {
                case .notPaired(let reason):
                    report.end = .notPaired(reason: reason)
                    return report
                case .readOnly:
                    report.end = .readOnly
                    return report
                case .kept:
                    report.end = .kept
                    return report
                case .results(let results):
                    let settled = queue.apply(results, to: batch)
                    guard !settled.isEmpty else {
                        report.end = .kept
                        return report
                    }
                    report.settled += settled
                    do { try save(queue) } catch {
                        report.end = .cannotSave
                        return report
                    }
                }
            }
        }
    }

    /// Redeems a pairing code.
    public static func pair(_ target: GastoPairTarget, transport: GastoTransport) async -> GastoPairAnswer {
        switch await transport.post(to: target.door, path: GastoContract.pairPath, key: nil, body: target.body) {
        case .none: return .noAnswer
        case .answered(let status, let body): return GastoPairing.answer(status: status, body: body)
        }
    }
}
