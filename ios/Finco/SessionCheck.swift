import FincoCore
import Foundation

/// The app's own question to the door after each Face ID, before any page shows: does the session still live?
enum SessionCheck {
    static func run(door: Door, cookie: String) async -> ProbeResult {
        let configuration = URLSessionConfiguration.ephemeral
        // Only this request's own header carries the cookie, and nothing the door answers is kept.
        configuration.httpShouldSetCookies = false
        configuration.httpCookieAcceptPolicy = .never
        configuration.urlCache = nil
        configuration.timeoutIntervalForResource = 15
        let session = URLSession(configuration: configuration)
        defer { session.finishTasksAndInvalidate() }
        var request = URLRequest(url: door.probe, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 15)
        request.setValue(door.cookieHeader(value: cookie), forHTTPHeaderField: "Cookie")
        do {
            let (data, response) = try await session.data(for: request)
            let status = (response as? HTTPURLResponse)?.statusCode ?? 0
            return SessionProbe.classify(status: status, body: String(decoding: data, as: UTF8.self))
        } catch {
            // No answer at all, whatever the reason: the screen that says what to check.
            return .outage
        }
    }
}
