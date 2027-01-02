import FincoCore
import SwiftUI

/// «Escanear el código» reads the «Aparatos» QR; the code field takes its 8 characters, with the last Mac name used
/// already in its field.
struct PairView: View {
    let model: AppModel
    let again: Bool
    let message: String?
    @State private var scanning = false
    @State private var code = ""
    @State private var address: String
    @State private var problem: String?
    @State private var showingAddressHelp = false

    init(model: AppModel, again: Bool, message: String?) {
        self.model = model
        self.again = again
        self.message = message
        _address = State(initialValue: model.suggestedHost)
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                // Another household is already paired: the way back to it, with Face ID.
                if !model.book.isEmpty {
                    Button(Copy.pairBack) { model.cancelPairing() }
                        .accessibilityIdentifier("pair-back")
                }
                Text(again ? Copy.pairAgainTitle : Copy.pairTitle)
                    .font(.title2.weight(.semibold))
                    .accessibilityIdentifier("pair-title")
                Text(again ? Copy.pairAgainHelp(household: model.forgottenName) : Copy.pairHelp)
                    .foregroundStyle(.secondary)
                if let shown = problem ?? message {
                    Text(shown).foregroundStyle(.red).accessibilityIdentifier("pair-problem")
                }
                Button {
                    problem = nil
                    scanning = true
                } label: {
                    Label(Copy.scanButton, systemImage: "qrcode.viewfinder").frame(maxWidth: .infinity)
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.large)
                .accessibilityIdentifier("scan-button")
                Divider().padding(.vertical, 8)
                Text(Copy.codeLabel).font(.footnote).foregroundStyle(.secondary)
                TextField(Copy.codePlaceholder, text: $code)
                    .textInputAutocapitalization(.characters)
                    .autocorrectionDisabled()
                    .textFieldStyle(.roundedBorder)
                    .accessibilityIdentifier("code-field")
                HStack(spacing: 6) {
                    Text(Copy.addressLabel).font(.footnote).foregroundStyle(.secondary)
                    Button { showingAddressHelp.toggle() } label: { Image(systemName: "info.circle") }
                        .accessibilityLabel(Copy.pairAnotherInfo)
                        .accessibilityIdentifier("address-help-button")
                }
                if showingAddressHelp {
                    Text(Copy.pairAnotherHelp).font(.footnote).foregroundStyle(.secondary)
                        .accessibilityIdentifier("address-help")
                }
                TextField(Copy.addressPlaceholder, text: $address)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .keyboardType(.URL)
                    .textFieldStyle(.roundedBorder)
                    .accessibilityIdentifier("address-field")
                Button(Copy.openEntry, action: submit)
                    .buttonStyle(.bordered)
                    .accessibilityIdentifier("open-entry-button")
                Divider().padding(.vertical, 8)
                Button(Copy.gastoOpen) { model.openGasto() }
                    .accessibilityIdentifier("gasto-open")
            }
            .padding(24)
        }
        .accessibilityIdentifier("pair-screen")
        .sheet(isPresented: $scanning) {
            ScanSheet(onCode: scanned, onDenied: {
                scanning = false
                problem = Copy.cameraDenied
            }, onCancel: { scanning = false })
        }
    }

    private func scanned(_ text: String) {
        scanning = false
        do {
            model.enter(try Pairing.parseQR(text))
        } catch {
            problem = Copy.notFincoCode
        }
    }

    private func submit() {
        // A reason from an earlier try would hide the one this try gets from the Keychain.
        problem = nil
        do {
            model.enter(try Pairing.typed(code: code, address: address))
        } catch PairingError.invalidAddress {
            problem = Copy.invalidAddress
        } catch {
            problem = Copy.invalidCode
        }
    }
}

/// The camera over the whole sheet. The debug build's CI journey, on a simulator with no camera, reads the QR's text
/// from its launch arguments when it taps the stand-in's button (TestMode).
struct ScanSheet: View {
    /// The text the test build's stand-in button reads, in place of the camera.
    var injected: String? = TestMode.scannedQR
    var title = Copy.scanButton
    let onCode: (String) -> Void
    let onDenied: () -> Void
    let onCancel: () -> Void

    var body: some View {
        NavigationStack {
            Group {
                if let injected {
                    Color.black.overlay {
                        Button("QR de prueba") { onCode(injected) }.accessibilityIdentifier("test-scan")
                    }
                } else {
                    QRScannerView(onCode: onCode, onDenied: onDenied)
                }
            }
            .ignoresSafeArea(edges: .bottom)
            .navigationTitle(title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(Copy.cancel, action: onCancel)
                }
            }
        }
    }
}
