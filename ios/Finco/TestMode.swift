import Foundation
import WebKit
import os

/// The CI journey's switches. Only a debug build reads them, so a release build can never take a scanned text from its
/// launch arguments or keep its Keychain item without the device passcode requirement.
enum TestMode {
    static var on: Bool {
        #if DEBUG
        return ProcessInfo.processInfo.arguments.contains("-FincoUITest")
        #else
        return false
        #endif
    }

    /// `-FincoUITestKeychainRefuses`: the Keychain does not take a new pairing, so the journey sees what the app does
    /// with a session the door opened and this iPhone could not keep.
    static var keychainRefuses: Bool {
        #if DEBUG
        return on && ProcessInfo.processInfo.arguments.contains("-FincoUITestKeychainRefuses")
        #else
        return false
        #endif
    }

    /// `-FincoUITestKeychainReadRefused`: the first read of the kept pairing after Face ID passed never reaches the
    /// Keychain and is refused as a device's Keychain refuses a query that may not ask, errSecInteractionNotAllowed, so the
    /// journey sees what the app does then. Every later read goes to the Keychain.
    static func refusesThisRead() -> Bool {
        #if DEBUG
        guard on, ProcessInfo.processInfo.arguments.contains("-FincoUITestKeychainReadRefused") else { return false }
        return reads.withLock { state in
            defer { state.toRefuse = 0 }
            return state.toRefuse > 0
        }
        #else
        return false
        #endif
    }

    /// Notes what a Face ID answer and the Keychain read after it did, for the test build's record: `granted`, or
    /// `refused:` and the error's code, such as `refused:-2` for a cancelled prompt; then for the read whether its query
    /// allowed interaction and the status the Keychain returned, such as `no-interaction:0`, or `stand-in:-25308` for the
    /// refusal `-FincoUITestKeychainReadRefused` stands in for.
    static func noteRead(_ note: String) {
        #if DEBUG
        guard on else { return }
        reads.withLock { $0.notes.append(note) }
        #endif
    }

    /// The notes since the last call, in order.
    static func takeReadNotes() -> [String] {
        #if DEBUG
        guard on else { return [] }
        return reads.withLock { state in
            defer { state.notes = [] }
            return state.notes
        }
        #else
        return []
        #endif
    }

    #if DEBUG
    private struct Reads {
        var toRefuse = 1
        var notes: [String] = []
    }

    // The read runs off the main thread.
    private static let reads = OSAllocatedUnfairLock(initialState: Reads())
    #endif

    /// `-FincoUITestCheckTimeout <seconds>`: how long the session check waits for the door, longer than the journey's
    /// five minutes away, so the answer the test host holds reaches the app only after it locked.
    static var checkTimeout: TimeInterval? {
        #if DEBUG
        let args = ProcessInfo.processInfo.arguments
        guard on, let index = args.firstIndex(of: "-FincoUITestCheckTimeout"), index + 1 < args.count else { return nil }
        return TimeInterval(args[index + 1])
        #else
        return nil
        #endif
    }

    /// The process `webView`'s page runs in, which the journey asks the test host to end, and only that one: WebKit
    /// names it only through a private property, so a release build never reads it.
    @MainActor
    static func pageProcess(of webView: WKWebView) -> Int32? {
        #if DEBUG
        let property = "_webProcessIdentifier"
        guard on, webView.responds(to: NSSelectorFromString(property)) else { return nil }
        return (webView.value(forKey: property) as? NSNumber)?.int32Value
        #else
        return nil
        #endif
    }

    /// `-FincoUITestQR <text>`: what «Escanear el código» reads, in place of the camera the simulator does not have.
    static var scannedQR: String? {
        #if DEBUG
        let args = ProcessInfo.processInfo.arguments
        guard on, let index = args.firstIndex(of: "-FincoUITestQR"), index + 1 < args.count else { return nil }
        return args[index + 1]
        #else
        return nil
        #endif
    }
}
