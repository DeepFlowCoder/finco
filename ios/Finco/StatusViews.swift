import FincoCore
import SwiftUI

struct LockView: View {
    let model: AppModel
    let message: String?

    var body: some View {
        // Large text, or notices above it, may leave less room than the lock needs: then it scrolls to its button.
        ViewThatFits(in: .vertical) {
            lock.frame(maxWidth: .infinity, maxHeight: .infinity)
            ScrollView { lock }
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("lock-screen")
    }

    private var lock: some View {
        VStack(spacing: 20) {
            Image(systemName: "lock.fill").font(.system(size: 44)).foregroundStyle(.secondary)
                .accessibilityHidden(true)
            Text(Copy.lockedTitle).font(.title2.weight(.semibold)).multilineTextAlignment(.center)
            if let message {
                Text(message).foregroundStyle(.secondary).multilineTextAlignment(.center)
                    .accessibilityIdentifier("lock-message")
            }
            Button(Copy.unlockButton) { Task { await model.unlock() } }
                .buttonStyle(.borderedProminent)
                .controlSize(.large)
                .accessibilityIdentifier("unlock-button")
            // Siri's screen: it holds only the «Gasto» key and what waits, so it needs no Face ID.
            Button(Copy.gastoOpen) { model.openGasto() }
                .accessibilityIdentifier("gasto-open")
            // Only after a try failed: the lock Face ID is asked over offers no way around it. A cancelled Face ID shows
            // it too, when «Abrir con Face ID» would still open the pairing, so the note says what the tap gives up.
            if message != nil {
                VStack(spacing: 8) {
                    Text(Copy.lockPairAgainNote(household: model.householdName)).font(.footnote).foregroundStyle(.secondary)
                        .multilineTextAlignment(.center)
                        .accessibilityIdentifier("lock-pair-again-note")
                    Button(Copy.lockPairAgain) { model.pairAgainFromLock() }
                        .accessibilityIdentifier("lock-pair-again")
                }
            }
        }
        .padding(32)
        .frame(maxWidth: .infinity)
    }
}

struct ConnectingView: View {
    var body: some View {
        VStack(spacing: 16) {
            ProgressView()
            Text(Copy.connecting).foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("connecting")
    }
}

/// «Tu Mac no contesta»: what to check, in the order that usually finds it.
struct OutageView: View {
    let model: AppModel

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Image(systemName: "desktopcomputer.trianglebadge.exclamationmark")
                    .font(.system(size: 44)).foregroundStyle(.secondary).accessibilityHidden(true)
                Text(Copy.outageTitle).font(.title2.weight(.semibold)).accessibilityIdentifier("outage-title")
                Text(Copy.outageIntro)
                ForEach(Array(Copy.outageChecks.enumerated()), id: \.offset) { index, check in
                    HStack(alignment: .top, spacing: 8) {
                        Text("\(index + 1).").monospacedDigit()
                        Text(check)
                    }
                    .accessibilityElement(children: .combine)
                    .accessibilityIdentifier("outage-check")
                }
                Button(Copy.retry) { model.retry() }
                    .buttonStyle(.borderedProminent)
                    .controlSize(.large)
                    .accessibilityIdentifier("retry-button")
                Button(Copy.gastoOpen) { model.openGasto() }
                    .buttonStyle(.bordered)
                    .accessibilityIdentifier("gasto-open")
                // An entry page that never answered may be a mistyped Mac name: back to the code and the name.
                if case .outage(retry: .entry) = model.phase {
                    Button(Copy.cancel) { model.cancelEntry() }
                        .buttonStyle(.bordered)
                        .accessibilityIdentifier("outage-cancel")
                }
            }
            .padding(32)
        }
    }
}

/// The app and the door no longer understand each other: says who updates, never a blank or broken page.
struct IncompatibleView: View {
    let model: AppModel
    let fit: Compatibility

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Image(systemName: "arrow.triangle.2.circlepath")
                    .font(.system(size: 44)).foregroundStyle(.secondary).accessibilityHidden(true)
                Text(fit == .appTooOld ? Copy.appTooOldTitle : Copy.doorTooOldTitle)
                    .font(.title2.weight(.semibold)).accessibilityIdentifier("incompatible-title")
                Text(fit == .appTooOld ? Copy.appTooOldBody : Copy.doorTooOldBody)
                    .accessibilityIdentifier("incompatible-body")
                Button(Copy.retry) { model.retry() }
                    .buttonStyle(.borderedProminent)
                    .controlSize(.large)
                    .accessibilityIdentifier("retry-button")
            }
            .padding(32)
        }
    }
}
