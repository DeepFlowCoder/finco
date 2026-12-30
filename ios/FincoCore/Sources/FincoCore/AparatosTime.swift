import Foundation

/// A moment as «Aparatos» writes it in its «Emparejado» column (`scripts/lib/app-local/pantallas/aparatos.mjs`, the
/// door's short date and the hour and minute): `9 oct, 14:05`. «Aparatos» writes it on the Mac's clock and the app on
/// this iPhone's, which may be in another time zone, so the app also names its own zone.
public enum AparatosTime {
    /// The door's own short months (`scripts/lib/fecha-palabras.mjs`).
    static let months = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"]

    public static func label(_ date: Date, timeZone: TimeZone = .current) -> String {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = timeZone
        let parts = calendar.dateComponents([.month, .day, .hour, .minute], from: date)
        guard let month = parts.month, let day = parts.day, let hour = parts.hour, let minute = parts.minute else { return "" }
        return "\(day) \(months[month - 1]), \(twoDigits(hour)):\(twoDigits(minute))"
    }

    /// The zone `label` read the moment in, as its offset from UTC at that moment: `UTC-6`, `UTC+5:30`, `UTC`.
    public static func zone(_ date: Date, timeZone: TimeZone = .current) -> String {
        let seconds = timeZone.secondsFromGMT(for: date)
        guard seconds != 0 else { return "UTC" }
        let sign = seconds < 0 ? "-" : "+", minutes = abs(seconds) / 60
        return "UTC\(sign)\(minutes / 60)" + (minutes % 60 == 0 ? "" : ":\(twoDigits(minutes % 60))")
    }

    private static func twoDigits(_ value: Int) -> String { value < 10 ? "0\(value)" : "\(value)" }
}
