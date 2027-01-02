import AppIntents
import FincoCore

/// A household as Siri and Shortcuts offer it when there is more than one, by the name its door's manifest last said in the
/// app; «Hogar 1» or «Hogar 2» for one the app never opened.
struct HogarEntity: AppEntity {
    static var typeDisplayRepresentation: TypeDisplayRepresentation = "Hogar"
    static var defaultQuery = HogarQuery()

    let id: String
    let name: String

    var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(name)") }
}

struct HogarQuery: EntityQuery {
    func entities(for identifiers: [String]) async throws -> [HogarEntity] {
        try await suggestedEntities().filter { identifiers.contains($0.id) }
    }

    func suggestedEntities() async throws -> [HogarEntity] {
        await Gasto.center.homes()?.homes.filter(\.live).map { HogarEntity(id: $0.id, name: $0.name) } ?? []
    }
}

/// «Anota un gasto en finco»: Siri, Shortcuts and the Action button note one expense through the same queue and the same
/// «Gasto» key as the screen. It opens no screen and asks no Face ID, so it works while the iPhone is locked; with two
/// households it asks «¿En qué hogar?».
struct AnotarGastoIntent: AppIntent {
    static var title: LocalizedStringResource = "Anota un gasto"
    static var description = IntentDescription("Anota un gasto en finco, por ejemplo «230 tacos amex».")
    static var openAppWhenRun = false

    @Parameter(title: "Gasto", requestValueDialog: "¿Qué gasto anoto?")
    var texto: String

    @Parameter(title: "Hogar", requestValueDialog: "¿En qué hogar?")
    var hogar: HogarEntity?

    static var parameterSummary: some ParameterSummary {
        Summary("Anota \(\.$texto)")
    }

    func perform() async throws -> some IntentResult & ProvidesDialog {
        let center = Gasto.center
        guard let kept = await center.homes() else {
            return .result(dialog: IntentDialog(stringLiteral: Copy.gastoCannotKeep))
        }
        let live = kept.homes.filter(\.live)
        let home: GastoHome
        switch live.count {
        case 0:
            return .result(dialog: IntentDialog(stringLiteral: Copy.gastoSiriNoHome))
        case 1:
            home = live[0]
        default:
            guard let hogar, let chosen = live.first(where: { $0.id == hogar.id }) else {
                throw $hogar.needsValueError("¿En qué hogar?")
            }
            home = chosen
        }
        return .result(dialog: IntentDialog(stringLiteral: Self.words(for: await center.note(texto, in: home.door), home: home)))
    }

    /// What Siri says: the door's own result words, or what happened to the line on this iPhone.
    static func words(for note: GastoNote, home: GastoHome) -> String {
        switch note {
        case .invalidText(let why): return why == .empty ? Copy.gastoEmpty : Copy.gastoInvalid
        case .unknownDoor: return Copy.gastoSiriNoHome
        case .cannotKeep: return Copy.gastoCannotKeep
        case .queued(let report, let waiting):
            switch report.end {
            case .empty: return report.settled.compactMap { $0.word?.rawValue }.joined(separator: ". ")
            case .notPaired: return Copy.gastoNotPaired(home: home.name, waiting: max(waiting, 1))
            case .readOnly: return Copy.gastoReadOnly
            case .noAnswer, .kept, .cannotSave: return Copy.gastoSaved(max(waiting, 1))
            }
        }
    }
}

struct FincoShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: AnotarGastoIntent(), phrases: ["Anota un gasto en \(.applicationName)"],
                    shortTitle: "Anota un gasto", systemImageName: "square.and.pencil")
    }
}
