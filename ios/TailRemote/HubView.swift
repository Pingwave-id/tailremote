import SwiftUI

struct HubView: View {
    @EnvironmentObject private var model: AppModel
    @EnvironmentObject private var updates: UpdateChecker
    @Environment(\.openURL) private var openURL
    @State private var showAddHost = false
    @State private var renameTarget: SavedHost?
    @State private var renameText = ""
    @State private var editURLTarget: SavedHost?
    @State private var editURLText = ""
    @State private var path: [SavedHost] = []

    var body: some View {
        NavigationStack(path: $path) {
            List {
                if let info = visibleUpdate {
                    Section {
                        updateBanner(info)
                            .listRowBackground(Color.white.opacity(0.06))
                    }
                }
                Section("Computers") {
                    if model.hosts.isEmpty {
                        emptyState
                    } else {
                        ForEach(model.hosts) { host in
                            Button {
                                model.open(host)
                            } label: {
                                hostRow(host)
                            }
                            .buttonStyle(.plain)
                            .swipeActions(edge: .trailing, allowsFullSwipe: false) {
                                Button(role: .destructive) {
                                    model.delete(host)
                                } label: {
                                    Label("Delete", systemImage: "trash")
                                }
                                Button {
                                    renameTarget = host
                                    renameText = host.name
                                } label: {
                                    Label("Rename", systemImage: "pencil")
                                }
                                .tint(.blue)
                                Button {
                                    editURLTarget = host
                                    editURLText = host.urlString
                                } label: {
                                    Label("Edit URL", systemImage: "link")
                                }
                                .tint(.teal)
                            }
                        }
                    }
                }
                Section {
                    Toggle("Auto-connect on launch", isOn: $model.autoConnect)
                    Button {
                        Task { await updates.check(manual: true) }
                    } label: {
                        updateCheckRow
                    }
                    .buttonStyle(.plain)
                    .disabled(isChecking)
                } header: {
                    Text("Settings")
                } footer: {
                    Text("When enabled, opening the app connects to the last host automatically, including when launched from a Shortcuts automation.")
                }
                Section {
                    HStack {
                        Spacer()
                        Text("TailRemote \(updates.currentVersion)\(updates.isBeta ? " (beta)" : "")")
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                        Spacer()
                    }
                    .listRowBackground(Color.clear)
                }
            }
            .listStyle(.insetGrouped)
            .scrollContentBackground(.hidden)
            .background(Color.trBackground.ignoresSafeArea())
            .navigationTitle("TailRemote")
            .toolbar {
                ToolbarItem(placement: .navigationBarTrailing) {
                    Button {
                        showAddHost = true
                    } label: {
                        Image(systemName: "plus")
                    }
                    .accessibilityLabel("Add Host")
                }
            }
            .sheet(isPresented: $showAddHost) {
                AddHostView()
                    .environmentObject(model)
            }
            .alert("Edit Host URL", isPresented: editURLPresented) {
                TextField("URL", text: $editURLText)
                    .keyboardType(.URL)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                Button("Save") {
                    if let target = editURLTarget {
                        model.updateURL(target, to: editURLText)
                    }
                    editURLTarget = nil
                }
                Button("Cancel", role: .cancel) {
                    editURLTarget = nil
                }
            }
            .alert("Rename Host", isPresented: renamePresented) {
                TextField("Name", text: $renameText)
                Button("Save") {
                    if let target = renameTarget {
                        model.rename(target, to: renameText)
                    }
                    renameTarget = nil
                }
                Button("Cancel", role: .cancel) {
                    renameTarget = nil
                }
            }
            .navigationDestination(for: SavedHost.self) { host in
                ViewerScreen(host: host, onExit: {
                    path = []
                }, onEditURL: {
                    editURLTarget = host
                    editURLText = host.urlString
                    path = []
                })
                .id("\(host.id.uuidString)-\(host.urlString)")
            }
            .onAppear {
                if let host = model.activeHost, path.isEmpty {
                    path = [host]
                }
            }
            .onChange(of: model.activeHost) { host in
                if let host {
                    if path.first?.id != host.id {
                        path = [host]
                    }
                } else if !path.isEmpty {
                    path = []
                }
            }
            .onChange(of: path) { newPath in
                if newPath.isEmpty, model.activeHost != nil {
                    model.closeViewer()
                }
            }
        }
        .tint(.blue)
    }

    private var editURLPresented: Binding<Bool> {
        Binding(
            get: { editURLTarget != nil },
            set: { presented in
                if !presented { editURLTarget = nil }
            }
        )
    }

    private var renamePresented: Binding<Bool> {
        Binding(
            get: { renameTarget != nil },
            set: { presented in
                if !presented { renameTarget = nil }
            }
        )
    }

    private var isChecking: Bool {
        if case .checking = updates.status { return true }
        return false
    }

    private var visibleUpdate: UpdateInfo? {
        guard case .available(let info) = updates.status, updates.skippedVersion != info.version else {
            return nil
        }
        return info
    }

    private func updateBanner(_ info: UpdateInfo) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 8) {
                Image(systemName: "arrow.down.circle.fill")
                    .foregroundStyle(.blue)
                Text("Update v\(info.version) available")
                    .font(.headline)
            }
            if let notes = info.notes, !notes.isEmpty {
                Text(notes)
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                    .lineLimit(4)
            }
            HStack(spacing: 12) {
                Button {
                    openURL(info.url)
                } label: {
                    Text("Update")
                        .fontWeight(.semibold)
                        .padding(.horizontal, 14)
                        .padding(.vertical, 8)
                        .background(Color.blue, in: Capsule())
                        .foregroundStyle(.white)
                }
                .buttonStyle(.plain)
                Button {
                    updates.skip(info.version)
                } label: {
                    Text("Later")
                        .padding(.horizontal, 10)
                        .padding(.vertical, 8)
                        .foregroundStyle(.secondary)
                }
                .buttonStyle(.plain)
                Spacer()
            }
        }
        .padding(.vertical, 4)
    }

    private func hostRow(_ host: SavedHost) -> some View {
        HStack(spacing: 12) {
            Image(systemName: "desktopcomputer")
                .font(.title3)
                .foregroundStyle(.blue)
                .frame(width: 30)
            VStack(alignment: .leading, spacing: 2) {
                Text(host.name)
                    .font(.headline)
                    .foregroundStyle(.primary)
                    .lineLimit(1)
                Text(HostURL.displayAddress(host.urlString))
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
            }
            Spacer()
            Image(systemName: "chevron.right")
                .font(.caption.weight(.semibold))
                .foregroundStyle(.tertiary)
        }
        .contentShape(Rectangle())
        .padding(.vertical, 2)
    }

    private var emptyState: some View {
        VStack(spacing: 12) {
            Image("BrandIcon")
                .resizable()
                .scaledToFit()
                .frame(width: 72, height: 72)
                .accessibilityHidden(true)
            Text("No computers yet")
                .font(.headline)
            Text("Scan the QR code in TailRemote on your Mac or PC, or enter its address manually.")
                .font(.footnote)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
            Button {
                showAddHost = true
            } label: {
                Text("Add Host")
                    .fontWeight(.semibold)
                    .padding(.horizontal, 16)
                    .padding(.vertical, 8)
                    .background(Color.blue, in: Capsule())
                    .foregroundStyle(.white)
            }
            .buttonStyle(.plain)
            .padding(.top, 4)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 20)
        .listRowBackground(Color.clear)
        .listRowSeparator(.hidden)
    }

    @ViewBuilder
    private var updateCheckRow: some View {
        HStack(spacing: 12) {
            Label("Check for Updates", systemImage: "arrow.triangle.2.circlepath")
                .foregroundStyle(.primary)
            Spacer()
            switch updates.status {
            case .idle:
                EmptyView()
            case .checking:
                ProgressView()
            case .upToDate:
                Text("Up to date")
                    .foregroundStyle(.secondary)
            case .available(let info):
                Text("v\(info.version) available")
                    .foregroundStyle(.orange)
            case .failed:
                Text("Failed")
                    .foregroundStyle(.red)
            }
        }
        .contentShape(Rectangle())
    }
}

extension Color {
    static let trBackground = Color(red: 9 / 255, green: 9 / 255, blue: 11 / 255)
}
