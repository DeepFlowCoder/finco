import FincoCore
import Foundation

/// The app's own requests to the door, outside the web view: the session check after each Face ID, and «Salir» for a
/// session this iPhone could not keep.
enum SessionCheck {
    /// Does the session still live? Asked before any page shows.
    static func run(door: Door, cookie: String) async -> ProbeResult {
        await probe(door: door, cookie: cookie).result
    }

    /// The same check, and the household's name as its door's manifest says it when the session lives.
    static func probe(door: Door, cookie: String) async -> (result: ProbeResult, name: String?) {
        let wait = TestMode.checkTimeout ?? 15
        var request = URLRequest(url: door.probe, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: wait)
        request.setValue(door.cookieHeader(value: cookie), forHTTPHeaderField: "Cookie")
        // No answer at all, whatever the reason: the screen that says what to check.
        guard let (data, answer) = await send(request, to: door, wait: wait) else { return (.outage, nil) }
        let body = String(decoding: data, as: UTF8.self)
        let result = SessionProbe.classify(status: answer.statusCode, body: body)
        return (result, result.opensDoor ? Household.name(inManifest: body) : nil)
    }

    /// The door's own «Salir» for this session, as the page's form sends it. True only when the door's answer says it
    /// closed the session; false for any other answer and for none, when the session may still be live.
    static func signOut(door: Door, cookie: String) async -> Bool {
        var request = URLRequest(url: door.signOut, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 15)
        request.httpMethod = "POST"
        request.setValue(door.cookieHeader(value: cookie), forHTTPHeaderField: "Cookie")
        request.setValue(door.origin, forHTTPHeaderField: "Origin")
        request.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
        request.httpBody = Data()
        guard let (_, answer) = await send(request, to: door, wait: 15) else { return false }
        return SessionProbe.signedOut(status: answer.statusCode, location: answer.value(forHTTPHeaderField: "Location"), door: door)
    }

    /// Only the paired door's own answer counts: a redirect is never followed, so no other address ever receives the
    /// session or answers for the Mac, and a redirect is itself the answer.
    private static func send(_ request: URLRequest, to door: Door, wait: TimeInterval) async -> (Data, HTTPURLResponse)? {
        let configuration = URLSessionConfiguration.ephemeral
        // Only this request's own header carries the cookie, and nothing the door answers is kept.
        configuration.httpShouldSetCookies = false
        configuration.httpCookieAcceptPolicy = .never
        configuration.urlCache = nil
        configuration.timeoutIntervalForResource = wait
        let session = URLSession(configuration: configuration)
        defer { session.finishTasksAndInvalidate() }
        guard let (data, response) = try? await session.data(for: request, delegate: StayOnTheDoor()),
              let http = response as? HTTPURLResponse, let url = http.url, door.contains(url) else { return nil }
        return (data, http)
    }
}

private final class StayOnTheDoor: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}
