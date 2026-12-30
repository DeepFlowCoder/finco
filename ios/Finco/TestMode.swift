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

    /// `-FincoUITestKeychainReadRefused`: the first read of the kept pairing after Face ID passed goes to the Keychain
    /// with a context no answer opened, so the Keychain itself refuses it, and the journey sees what the app does then.
    /// Every later read takes the context its answer opened.
    static func refusesThisRead() -> Bool {
        #if DEBUG
        guard on, ProcessInfo.processInfo.arguments.contains("-FincoUITestKeychainReadRefused") else { return false }
        return readsToRefuse.withLock { left in
            defer { left = 0 }
            return left > 0
        }
        #else
        return false
        #endif
    }

    #if DEBUG
    // The read runs off the main thread.
    private static let readsToRefuse = OSAllocatedUnfairLock(initialState: 1)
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
