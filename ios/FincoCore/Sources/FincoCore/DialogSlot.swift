/// The one dialog a page of the door has up: the page that asked for it, and the answer WebKit waits for when nobody
/// taps. WebKit raises an exception for a dialog whose answer never comes or comes twice, so each dialog is answered
/// exactly once: by a tap, by leaving the app, or as cancelled when the app takes its page away, which leaves a newer
/// page's dialog as it is.
public struct DialogSlot<Dialog> {
    private var open: (page: ObjectIdentifier, dialog: Dialog, cancel: () -> Void)?

    public init() {}

    /// `page` shows `dialog`, and `cancel` answers it when nobody taps. A dialog still open is answered as cancelled
    /// first and returned, for the caller to take off the screen.
    public mutating func show(_ dialog: Dialog, for page: AnyObject, cancel: @escaping () -> Void) -> Dialog? {
        let earlier = self.cancel()
        open = (ObjectIdentifier(page), dialog, cancel)
        return earlier
    }

    /// A tap on `page`'s dialog: true when the dialog still waits for its answer, which the tap then gives; false when
    /// it was already answered as cancelled.
    public mutating func tapped(for page: AnyObject) -> Bool {
        guard open?.page == ObjectIdentifier(page) else { return false }
        open = nil
        return true
    }

    /// Answers the open dialog as cancelled, only `page`'s when a page is named, and returns it for the caller to take
    /// off the screen; nil when there was none to answer.
    @discardableResult
    public mutating func cancel(for page: AnyObject? = nil) -> Dialog? {
        guard let shown = open, page.map({ ObjectIdentifier($0) == shown.page }) ?? true else { return nil }
        open = nil
        shown.cancel()
        return shown.dialog
    }
}
