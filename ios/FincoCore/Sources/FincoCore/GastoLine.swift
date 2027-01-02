import Foundation

public enum GastoTextError: Error, Equatable {
    case empty
    /// A line over the door's 300 characters, or one with a control character (a tab is allowed): the door would refuse it as `texto-invalido`.
    case invalid
}

/// One expense as noted on this iPhone: the text, the day it was noted, and the door and household it was noted in. The
/// door and household never change afterwards: a line is sent only to the door it was noted in, with that door's key.
public struct GastoLine: Equatable, Codable {
    public let id: String
    public let texto: String
    /// `YYYY-MM-DD`, the iPhone's own day when it was dictated or typed.
    public let capturada: String
    public let host: String
    public let port: Int
    public let household: String

    public var door: GastoDoor { GastoDoor(host: host, port: port) }

    /// One line is one expense: each non-blank line of `text` is its own `GastoLine`, with its own id. `household` is the
    /// name the household goes by when the line is noted; without one, the door's «Hogar N».
    public static func make(text: String, door: GastoDoor, household: String? = nil, now: Date, calendar: Calendar = .current,
                            random: () -> UInt32 = { UInt32.random(in: 0...UInt32.max) }) throws -> [GastoLine] {
        let rows = text.components(separatedBy: .newlines).map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
        guard !rows.isEmpty else { throw GastoTextError.empty }
        // The door counts UTF-16 units and refuses control characters other than a tab (`textoDe`, acciones/atajo-gasto.mjs).
        for row in rows where row.utf16.count > GastoContract.maxTextLength || row.unicodeScalars.contains(where: { GastoLine.refused($0) }) {
            throw GastoTextError.invalid
        }
        let day = calendar.dateComponents([.year, .month, .day, .hour, .minute, .second], from: now)
        let captured = String(format: "%04d-%02d-%02d", day.year ?? 0, day.month ?? 0, day.day ?? 0)
        let stamp = captured.replacingOccurrences(of: "-", with: "")
            + String(format: "%02d%02d%02d", day.hour ?? 0, day.minute ?? 0, day.second ?? 0)
        return rows.enumerated().map { index, row in
            GastoLine(id: "\(stamp)-\(index + 1)-\(String(random(), radix: 16))", texto: row, capturada: captured,
                      host: door.host, port: door.port, household: household ?? door.fallbackName)
        }
    }

    private static func refused(_ scalar: Unicode.Scalar) -> Bool {
        let value = scalar.value
        return value <= 0x08 || (0x0b...0x1f).contains(value) || value == 0x7f
    }

    /// The line as the door reads it: no door, no household.
    var wire: [String: String] { ["id": id, "texto": texto, "capturada": capturada] }
}
