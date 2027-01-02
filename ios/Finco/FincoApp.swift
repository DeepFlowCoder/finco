import FincoCore
import SwiftUI
import UIKit
import WebKit

@main
struct FincoApp: App {
    @State private var model = AppModel()
    @State private var shield = PrivacyShield()
    @Environment(\.scenePhase) private var scenePhase

    var body: some Scene {
        WindowGroup {
            RootView(model: model)
                .task { model.didBecomeActive() }
                .onChange(of: scenePhase) { _, phase in
                    switch phase {
                    case .active:
                        // The model decides first whether the page may show again; the cover lifts once the window
                        // under it holds that decision.
                        model.didBecomeActive()
                        shield.lower(over: model)
                    case .background:
                        shield.raise(over: model)
                        model.didEnterBackground()
                    default:
                        shield.raise(over: model)
                    }
                }
        }
    }
}

struct RootView: View {
    let model: AppModel

    var body: some View {
        GeometryReader { screen in
            content
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .safeAreaInset(edge: .top, spacing: 0) {
                    // Two fifths of the screen at most: the screen under the notices keeps its own way forward.
                    if !model.notices.shown.isEmpty { NoticeBanner(model: model, maxHeight: screen.size.height * 0.4) }
                }
        }
        .sheet(isPresented: Bindable(model).gastoOpen) {
            GastoScreen(model: model.gasto, suggestedHost: model.suggestedHost, close: { model.gastoOpen = false })
        }
        .overlay(alignment: .topLeading) {
            if TestMode.on {
                VStack {
                    // Numbers go in verbatim: an interpolated Text formats them for the locale, such as 27,936 under
                    // es_MX, which the journey cannot read back as a number.
                    Text(verbatim: String(model.unlockAsks)).accessibilityIdentifier("unlock-asks")
                    Text(model.coverAndFaceID.joined(separator: " ")).accessibilityIdentifier("cover-and-faceid")
                    Text(model.keychainReads.joined(separator: " ")).accessibilityIdentifier("keychain-reads")
                    Text(verbatim: String(model.coverLifts)).accessibilityIdentifier("cover-lifts")
                    Text(model.lastUncovered).accessibilityIdentifier("last-uncovered")
                    Text(verbatim: String(model.staleChecks)).accessibilityIdentifier("stale-checks")
                    Text(model.lastStaleCheck).accessibilityIdentifier("last-stale-check")
                    Text(verbatim: String(model.entriesLeftWaiting)).accessibilityIdentifier("entries-left-waiting")
                    Text(verbatim: String(model.pageProcess)).accessibilityIdentifier("page-process")
                    Text(verbatim: model.selectedID ?? "").accessibilityIdentifier("household-id")
                    Text(verbatim: model.renameStatus).accessibilityIdentifier("household-rename")
                    #if DEBUG
                    if TestMode.primesFaceID { FaceIDPrimer() }
                    #endif
                }
                .font(.system(size: 1)).opacity(0.01).allowsHitTesting(false)
            }
        }
    }

    @ViewBuilder
    private var content: some View {
        switch model.phase {
        case .pairing(let again, let message):
            PairView(model: model, again: again, message: message)
        case .entering(let target, let attempt):
            EntryView(model: model, target: target, attempt: attempt)
                .id(attempt)
        case .locked(let message):
            LockView(model: model, message: message)
        case .connecting:
            ConnectingView()
        case .web:
            if let door = model.door, let cookie = model.cookie {
                // One household's door and session per view: a switch is a new view with its own non-persistent store.
                DoorWebView(model: model, door: door, cookie: cookie)
                    .id("\(door.id) \(model.webEpoch)")
                    .sheet(isPresented: Bindable(model).showingHouseholds) { HouseholdList(model: model) }
            }
        case .outage:
            OutageView(model: model)
        case .incompatible(let fit):
            IncompatibleView(model: model, fit: fit)
        }
    }
}

/// This iPhone's pairings, opened by the page's own «Tus hogares» link: the households it keeps, «Personas de este hogar» (the door's own page for the open household) and «Emparejar otro hogar».
/// Only what the Keychain keeps is listed; no door lists another household and the app never asks one. One pairing shows
/// itself as a plain row, with the way to pair another.
struct HouseholdList: View {
    let model: AppModel

    var body: some View {
        NavigationStack {
            List {
                // A phone with one pairing shows the open household as a plain row: nothing to choose.
                if !model.book.showsSwitcher, let open = model.selectedID.flatMap({ model.book.household($0) }) {
                    Section {
                        Label(open.name, systemImage: "checkmark").accessibilityIdentifier("household-open")
                    }
                }
                if model.book.showsSwitcher {
                    Section {
                        ForEach(model.book.households) { household in
                            Button {
                                model.switchTo(household.id)
                            } label: {
                                if household.id == model.selectedID {
                                    Label(household.name, systemImage: "checkmark")
                                } else {
                                    Text(household.name)
                                }
                            }
                            .accessibilityIdentifier("household-\(household.door.port)")
                        }
                    }
                }
                Section {
                    Button(Copy.householdPeople) { model.openPeoplePage() }
                        .accessibilityIdentifier("household-people")
                    Button(Copy.pairAnother) { model.pairAnother() }
                        .accessibilityIdentifier("pair-another")
                }
            }
            .navigationTitle(Copy.householdsTitle)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button(Copy.closeList) { model.showingHouseholds = false }
                        .accessibilityIdentifier("households-close")
                }
            }
        }
        .presentationDetents([.medium])
        .accessibilityIdentifier("household-list")
    }
}

/// Sessions the door may have opened for this iPhone that it neither keeps nor saw closed: when and to which Mac each
/// «Entrar» went, above whatever the person is doing, until they read them. Within `maxHeight` the notices scroll when
/// they do not fit, and «Entendido» stays under them.
struct NoticeBanner: View {
    let model: AppModel
    let maxHeight: CGFloat

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            ViewThatFits(in: .vertical) {
                words
                ScrollView { words }
            }
            Button(Copy.understood) { model.dismissNotices() }
                .font(.footnote.weight(.semibold))
                .accessibilityIdentifier("notice-dismiss")
        }
        .padding(12)
        .frame(maxWidth: .infinity, maxHeight: maxHeight, alignment: .topLeading)
        // The tint goes over the system background, not straight over the screen below: that screen scrolls under the
        // notices, and through the tint alone its words showed.
        .background(Color.yellow.opacity(0.18))
        .background(.background)
    }

    private var words: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(Copy.openSessionTitle).font(.subheadline.weight(.semibold))
            ForEach(model.notices.shown, id: \.id) { notice in
                Text(Copy.openSessionRow(host: notice.host, household: model.householdName(forDoorID: notice.host), sentAt: AparatosTime.label(notice.sentAt),
                                         zone: AparatosTime.zone(notice.sentAt)))
                    .accessibilityIdentifier("open-session-notice-line")
            }
            Text(Copy.openSessionHelp).foregroundStyle(.secondary)
        }
        .font(.footnote)
        .frame(maxWidth: .infinity, alignment: .leading)
        // Each session that may be open is its own line for VoiceOver too, read on its own.
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("open-session-notice")
    }
}

/// iOS keeps a picture of the screen for the app switcher once the app leaves the front, and anyone near the iPhone
/// sees the screen while Control Center or a call is over it: neither may show a page of the household, however
/// recently Face ID passed. A blank window above every other covers the app's own screens and everything presented over
/// them, the scanner, the file picker and a page's dialog included.
@MainActor
final class PrivacyShield {
    private var window: UIWindow?
    /// Every raise takes the next number: a lift still waiting for an earlier activation never uncovers a later one.
    private var raised = 0

    func raise(over model: AppModel) {
        raised += 1
        if window == nil {
            guard let scene = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }).first else { return }
            let cover = UIViewController()
            cover.view.backgroundColor = .systemBackground
            cover.view.accessibilityIdentifier = "privacy-cover"
            let window = UIWindow(windowScene: scene)
            window.windowLevel = .alert + 1
            window.rootViewController = cover
            self.window = window
        }
        window?.isHidden = false
        if window != nil { model.coverRaised() }
    }

    /// Lifts the cover for this activation once the screen under it may be seen. A lock takes the page out of the
    /// window on a later SwiftUI pass than the one that decided it, so the cover checks again every frame until then;
    /// Core Animation commits the lift together with the window as it is at that moment, so no frame shows the page.
    func lower(over model: AppModel) {
        guard let window, !window.isHidden else { return model.coverLifted(uncoveredPages: nil) }
        let mine = raised
        Task { [weak self] in
            while let self, self.raised == mine {
                if model.screenIsSafe {
                    let pages = TestMode.on ? Self.pagesShowing(besides: window) : nil
                    window.isHidden = true
                    model.coverLifted(uncoveredPages: pages)
                    return
                }
                try? await Task.sleep(for: .milliseconds(16))
            }
        }
    }

    /// The test build's own reading of what a lift uncovers: the door's pages in the scene's other windows, found by
    /// walking them, not by the web view the model knows.
    private static func pagesShowing(besides cover: UIWindow) -> Int {
        func pages(in view: UIView) -> Int {
            guard !view.isHidden, view.alpha > 0 else { return 0 }
            return (view is WKWebView ? 1 : 0) + view.subviews.reduce(0) { $0 + pages(in: $1) }
        }
        return cover.windowScene?.windows.filter { $0 !== cover }.reduce(0) { $0 + pages(in: $1) } ?? 0
    }
}
