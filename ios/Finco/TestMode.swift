import Foundation
import LocalAuthentication
import SwiftUI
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
    /// Keychain; the test build injects errSecInteractionNotAllowed, the status for a query that would need
    /// interaction it may not show, so the journey sees what the app does with a refused read. Every later read goes
    /// to the Keychain.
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
    /// `refused:` and the error's code, such as `refused:-2` for a cancelled prompt; then for the read the context its
    /// query carried and the status, such as `no-interaction:0` from the Keychain, or `no-interaction:injected:-25308`
    /// for the status `-FincoUITestKeychainReadRefused` injects.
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

    /// `-FincoUITestPrimeFaceID`: the app asks Face ID once as it opens, for no pairing and with nothing read after it,
    /// so the journey can have the simulator answer one request before the first one it judges.
    static var primesFaceID: Bool {
        #if DEBUG
        return on && ProcessInfo.processInfo.arguments.contains("-FincoUITestPrimeFaceID")
        #else
        return false
        #endif
    }

    /// `-FincoUITestNoCookieNotices`: the page's view drops WebKit's notices that its cookies changed, as on the runner
    /// where the notice that «Salir» took the session cookie out had not come 30 s later.
    static var dropsCookieNotices: Bool {
        #if DEBUG
        return on && ProcessInfo.processInfo.arguments.contains("-FincoUITestNoCookieNotices")
        #else
        return false
        #endif
    }

    /// `-FincoUITestGastoReset`: the app starts with no «Gasto» key, no household's name beside the keys and an empty queue.
    static var resetsGasto: Bool {
        #if DEBUG
        return on && ProcessInfo.processInfo.arguments.contains("-FincoUITestGastoReset")
        #else
        return false
        #endif
    }

    /// `-FincoUITestGastoQR <text>`: what «Escanear el QR de «Gasto»» reads, in place of the camera.
    static var scannedGastoQR: String? {
        #if DEBUG
        let args = ProcessInfo.processInfo.arguments
        guard on, let index = args.firstIndex(of: "-FincoUITestGastoQR"), index + 1 < args.count else { return nil }
        return args[index + 1]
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

#if DEBUG
/// The one Face ID request of `-FincoUITestPrimeFaceID`, and the test build's record of it: `asked`, `prompt` once the
/// prompt takes the app from the person, then `granted`, or `refused:` and the error's code.
struct FaceIDPrimer: View {
    @Environment(\.scenePhase) private var scenePhase
    @State private var steps: [String] = []
    // Kept by the view: a local would be released once the call returns, before its request answers.
    @State private var context = LAContext()

    var body: some View {
        Text(steps.joined(separator: " "))
            .accessibilityIdentifier("face-id-primer")
            .onChange(of: scenePhase) { _, phase in
                if phase != .active && steps == ["asked"] { steps.append("prompt") }
            }
            .task {
                steps = ["asked"]
                let answer: String = await withCheckedContinuation { done in
                    context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: Copy.unlockReason) { granted, error in
                        done.resume(returning: granted ? "granted" : "refused:\((error as NSError?)?.code ?? 0)")
                    }
                }
                steps.append(answer)
            }
    }
}
#endif
