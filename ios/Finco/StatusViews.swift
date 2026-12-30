import SwiftUI

struct LockView: View {
    let model: AppModel
    let message: String?

    var body: some View {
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
        }
        .padding(32)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("lock-screen")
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
            }
            .padding(32)
        }
    }
}
