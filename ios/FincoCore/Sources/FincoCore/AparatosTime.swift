import Foundation

/// A moment as «Aparatos» writes it in its «Emparejado» column (`scripts/lib/app-local/pantallas/aparatos.mjs`, the
/// door's short date and the hour and minute): `9 oct, 14:05`. The person reads both side by side to find a row, so
/// the app writes it the same way, in this iPhone's time zone, which is the Mac's when both are at home.
public enum AparatosTime {
    /// The door's own short months (`scripts/lib/fecha-palabras.mjs`).
    static let months = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"]

    public static func label(_ date: Date, timeZone: TimeZone = .current) -> String {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = timeZone
        let parts = calendar.dateComponents([.month, .day, .hour, .minute], from: date)
        guard let month = parts.month, let day = parts.day, let hour = parts.hour, let minute = parts.minute else { return "" }
        let twoDigits = { (value: Int) in value < 10 ? "0\(value)" : "\(value)" }
        return "\(day) \(months[month - 1]), \(twoDigits(hour)):\(twoDigits(minute))"
    }
}
