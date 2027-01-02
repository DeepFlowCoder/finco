import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// The app's own POST to a door. A redirect is never followed, so a key only reaches the door it was sent to, and an
/// answer counts only when it comes from that door's address.
public struct GastoURLSessionTransport: GastoTransport {
    public let timeout: TimeInterval

    public init(timeout: TimeInterval = 15) {
        self.timeout = timeout
    }

    public func post(to door: GastoDoor, path: String, key: String?, body: Data) async -> GastoTransportAnswer {
        let url: URL
        switch path {
        case GastoContract.pairPath: url = door.pairURL
        case GastoContract.linePath: url = door.lineURL
        default: return .none
        }
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: timeout)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        if let key { request.setValue("Bearer \(key)", forHTTPHeaderField: "Authorization") }
        request.httpBody = body
        let configuration = URLSessionConfiguration.ephemeral
        configuration.httpShouldSetCookies = false
        configuration.httpCookieAcceptPolicy = .never
        configuration.urlCache = nil
        configuration.timeoutIntervalForResource = timeout
        let session = URLSession(configuration: configuration, delegate: StayOnTheDoor(), delegateQueue: nil)
        defer { session.finishTasksAndInvalidate() }
        guard let (data, response) = try? await session.data(for: request), let http = response as? HTTPURLResponse,
              let answered = http.url, door.contains(answered) else { return .none }
        return .answered(status: http.statusCode, body: data)
    }
}

private final class StayOnTheDoor: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}
