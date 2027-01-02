import Foundation

/// The sessions the door may have opened for this iPhone that the app neither keeps nor saw closed: an «Entrar» the
/// person left before the door answered it, or a «Salir» of the app's own that the door did not confirm. Each one
/// waits while its answer can still reach this launch, and is shown from the moment the app can no longer tell what
/// the door did, until the person reads it. A notice never takes the screen: the pairing or page the person is on
/// stays.
public struct OpenSessionNotices: Codable, Equatable {
    public struct Notice: Codable, Equatable {
        public let id: UUID
        /// The door's id (the Mac's tailnet name and the door's port; a notice kept by the first version holds the bare name) and
        /// when «Entrar» was sent: «Aparatos» on that Mac lists the session in its
        /// «Emparejado» column at about that time.
        public let host: String
        public let sentAt: Date
        /// False while the door's answer may still come back to this launch and settle it.
        public fileprivate(set) var due: Bool
    }

    public private(set) var notices: [Notice] = []

    public init() {}

    /// What the person sees now, oldest first.
    public var shown: [Notice] { notices.filter(\.due) }

    /// An «Entrar» the person left: its answer may still close the session or say none was opened.
    public mutating func wait(_ id: UUID, host: String, sentAt: Date) {
        guard !notices.contains(where: { $0.id == id }) else { return }
        notices.append(Notice(id: id, host: host, sentAt: sentAt, due: false))
    }

    /// The door's answer settled it: the session is closed, or none was opened.
    public mutating func settle(_ id: UUID) {
        notices.removeAll { $0.id == id }
    }

    /// The session may still be open and nothing more will say otherwise.
    public mutating func show(_ id: UUID, host: String, sentAt: Date) {
        if let index = notices.firstIndex(where: { $0.id == id }) {
            notices[index].due = true
        } else {
            notices.append(Notice(id: id, host: host, sentAt: sentAt, due: true))
        }
    }

    /// A new launch: no answer an earlier one waited for can reach it, so every notice it kept is shown.
    public mutating func launched() {
        for index in notices.indices { notices[index].due = true }
    }

    /// «Entendido»: the notices shown go; one still waiting for its answer stays.
    public mutating func dismiss() {
        notices.removeAll(where: \.due)
    }
}
