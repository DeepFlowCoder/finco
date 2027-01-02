import FincoCore
import SwiftUI

/// «Anota un gasto», the app's own screen: it serves Siri and the times when the Mac does not answer; with a connection
/// the page's message box in «Tus tarjetas» is the way. It needs no Face ID: it holds only the «Gasto» key and the lines
/// that wait, and shows the door's own result words, nothing else of the ledger.
struct GastoScreen: View {
    let model: GastoModel
    let close: () -> Void
    @State private var scanning = false
    @State private var code = ""
    @State private var address = ""

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    if model.mustChoose { homePicker }
                    note
                    messages
                    if model.waiting > 0 { waiting }
                    Divider().padding(.vertical, 8)
                    pairing
                }
                .padding(24)
            }
            .navigationTitle(Copy.gastoTitle)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(Copy.gastoClose, action: close).accessibilityIdentifier("gasto-close")
                }
            }
        }
        .accessibilityIdentifier("gasto-screen")
        .task { await model.refresh() }
        .sheet(isPresented: $scanning) {
            ScanSheet(injected: TestMode.scannedGastoQR, title: Copy.gastoScan, onCode: { payload in
                scanning = false
                model.scanned(payload)
            }, onDenied: {
                scanning = false
            }, onCancel: { scanning = false })
        }
    }

    private var homePicker: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(Copy.gastoHomeQuestion).font(.headline).accessibilityIdentifier("gasto-home-question")
            ForEach(model.liveHomes) { home in
                Button {
                    model.chosen = home.id
                } label: {
                    Label(home.name, systemImage: model.chosen == home.id ? "checkmark.circle.fill" : "circle")
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                .buttonStyle(.bordered)
                .accessibilityIdentifier("gasto-home-\(home.door.port)")
            }
        }
    }

    private var note: some View {
        VStack(alignment: .leading, spacing: 12) {
            TextField(Copy.gastoPlaceholder, text: Bindable(model).text)
                .textFieldStyle(.roundedBorder)
                .submitLabel(.send)
                .onSubmit { Task { await model.send() } }
                .accessibilityIdentifier("gasto-text")
            Button {
                Task { await model.send() }
            } label: {
                Text(Copy.gastoSend).frame(maxWidth: .infinity)
            }
            .buttonStyle(.borderedProminent)
            .controlSize(.large)
            .disabled(model.busy)
            .accessibilityIdentifier("gasto-send")
        }
    }

    @ViewBuilder
    private var messages: some View {
        ForEach(Array(model.results.enumerated()), id: \.offset) { _, line in
            Text(line).accessibilityIdentifier("gasto-result")
        }
        if let status = model.status { Text(status).foregroundStyle(.secondary).accessibilityIdentifier("gasto-status") }
        if let problem = model.problem { Text(problem).foregroundStyle(.red).accessibilityIdentifier("gasto-problem") }
        if model.readOnly { Text(Copy.gastoReadOnly).foregroundStyle(.red).accessibilityIdentifier("gasto-read-only") }
    }

    private var waiting: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(Copy.gastoWaiting(model.waiting)).accessibilityIdentifier("gasto-waiting")
            Button(Copy.gastoResend) { Task { await model.resend() } }
                .buttonStyle(.bordered)
                .disabled(model.busy)
                .accessibilityIdentifier("gasto-resend")
        }
    }

    private var pairing: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(model.refusedHome == nil ? Copy.gastoPairTitle : Copy.gastoPairAgain).font(.headline)
                .accessibilityIdentifier("gasto-pair-title")
            Text(Copy.gastoPairHelp).font(.footnote).foregroundStyle(.secondary)
            Button {
                scanning = true
            } label: {
                Label(Copy.gastoScan, systemImage: "qrcode.viewfinder").frame(maxWidth: .infinity)
            }
            .buttonStyle(.bordered)
            .accessibilityIdentifier("gasto-scan")
            TextField(Copy.codePlaceholder, text: $code)
                .textInputAutocapitalization(.characters)
                .autocorrectionDisabled()
                .textFieldStyle(.roundedBorder)
                .accessibilityIdentifier("gasto-code")
            TextField(Copy.addressPlaceholder, text: $address)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .keyboardType(.URL)
                .textFieldStyle(.roundedBorder)
                .accessibilityIdentifier("gasto-address")
            Button(Copy.gastoPairAgain) { model.typed(code: code, address: address) }
                .buttonStyle(.bordered)
                .accessibilityIdentifier("gasto-pair")
        }
    }
}
