import SwiftUI

struct AddHostView: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.dismiss) private var dismiss
    @State private var showScanner = false
    @State private var dismissAfterScanner = false

    var body: some View {
        NavigationStack {
            List {
                Section {
                    Button {
                        showScanner = true
                    } label: {
                        Label("Scan QR Code", systemImage: "qrcode.viewfinder")
                    }
                    NavigationLink {
                        ManualHostForm {
                            dismiss()
                        }
                    } label: {
                        Label("Enter Address Manually", systemImage: "keyboard")
                    }
                } footer: {
                    Text("Scan the QR code shown in TailRemote on the host, or type its address.")
                }
            }
            .navigationTitle("Add Host")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") {
                        dismiss()
                    }
                }
            }
            .sheet(isPresented: $showScanner, onDismiss: {
                if dismissAfterScanner {
                    dismissAfterScanner = false
                    dismiss()
                }
            }) {
                QRScannerScreen { code in
                    guard HostURL.normalize(code) != nil else { return false }
                    model.connect(urlString: code)
                    dismissAfterScanner = true
                    showScanner = false
                    return true
                }
            }
        }
        .tint(.blue)
    }
}

struct ManualHostForm: View {
    @EnvironmentObject private var model: AppModel
    let onDone: () -> Void
    @State private var name = ""
    @State private var address = ""
    @State private var errorMessage: String?
    @FocusState private var addressFocused: Bool

    var body: some View {
        Form {
            Section {
                TextField("Name (optional)", text: $name)
                TextField("Address", text: $address)
                    .keyboardType(.URL)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .focused($addressFocused)
            } header: {
                Text("Computer")
            } footer: {
                Text("Examples: https://mac.tailnet.ts.net:7443 or http://192.168.1.20:7444")
            }
            if let errorMessage {
                Section {
                    Text(errorMessage)
                        .foregroundStyle(.red)
                }
            }
            Section {
                Button {
                    submit()
                } label: {
                    Text("Add & Connect")
                        .fontWeight(.semibold)
                        .frame(maxWidth: .infinity)
                }
                .disabled(address.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }
        }
        .navigationTitle("Manual Address")
        .navigationBarTitleDisplayMode(.inline)
        .onAppear {
            addressFocused = true
        }
    }

    private func submit() {
        guard HostURL.normalize(address) != nil else {
            errorMessage = "Enter a valid http:// or https:// address."
            return
        }
        errorMessage = nil
        model.connect(urlString: address, name: name)
        onDone()
    }
}
