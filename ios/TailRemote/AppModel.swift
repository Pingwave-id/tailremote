import Foundation

@MainActor
final class AppModel: ObservableObject {
    private static let hostsKey = "tailremote.ios.hosts"
    private static let lastHostKey = "tailremote.ios.lastHostID"
    private static let autoConnectKey = "tailremote.ios.autoConnect"

    @Published private(set) var hosts: [SavedHost]
    @Published var activeHost: SavedHost?
    @Published var autoConnect: Bool {
        didSet { defaults.set(autoConnect, forKey: Self.autoConnectKey) }
    }

    let updates = UpdateChecker()
    private let defaults: UserDefaults

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        if let data = defaults.data(forKey: Self.hostsKey),
           let decoded = try? JSONDecoder().decode([SavedHost].self, from: data) {
            self.hosts = decoded
        } else {
            self.hosts = []
        }
        if defaults.object(forKey: Self.autoConnectKey) == nil {
            self.autoConnect = true
        } else {
            self.autoConnect = defaults.bool(forKey: Self.autoConnectKey)
        }
        if self.autoConnect,
           let rawID = defaults.string(forKey: Self.lastHostKey),
           let id = UUID(uuidString: rawID),
           let host = self.hosts.first(where: { $0.id == id }) {
            self.activeHost = host
        } else {
            self.activeHost = nil
        }
    }

    @discardableResult
    func connect(urlString: String, name: String? = nil) -> Bool {
        guard let url = HostURL.normalize(urlString) else { return false }
        let origin = HostURL.originKey(url)
        let trimmedName = name?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let existing = hosts.first { host in
            guard let existingURL = URL(string: host.urlString) else { return false }
            return HostURL.originKey(existingURL) == origin
        }
        var host: SavedHost
        if let existing {
            host = existing
            host.urlString = url.absoluteString
            if !trimmedName.isEmpty {
                host.name = trimmedName
            }
        } else {
            host = SavedHost(
                id: UUID(),
                name: trimmedName.isEmpty ? HostURL.displayName(for: url) : trimmedName,
                urlString: url.absoluteString,
                lastUsed: nil
            )
        }
        host.lastUsed = Date()
        hosts.removeAll { $0.id == host.id }
        hosts.insert(host, at: 0)
        saveHosts()
        defaults.set(host.id.uuidString, forKey: Self.lastHostKey)
        activeHost = host
        return true
    }

    func open(_ host: SavedHost) {
        var updated = host
        updated.lastUsed = Date()
        hosts.removeAll { $0.id == updated.id }
        hosts.insert(updated, at: 0)
        saveHosts()
        defaults.set(updated.id.uuidString, forKey: Self.lastHostKey)
        activeHost = updated
    }

    func updateURL(_ host: SavedHost, to urlString: String) {
        guard let url = HostURL.normalize(urlString),
              let index = hosts.firstIndex(where: { $0.id == host.id }) else { return }
        hosts[index].urlString = url.absoluteString
        if activeHost?.id == host.id {
            activeHost?.urlString = url.absoluteString
        }
        saveHosts()
    }

    func rename(_ host: SavedHost, to name: String) {
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty,
              let index = hosts.firstIndex(where: { $0.id == host.id }) else { return }
        hosts[index].name = trimmed
        if activeHost?.id == host.id {
            activeHost?.name = trimmed
        }
        saveHosts()
    }

    func delete(_ host: SavedHost) {
        hosts.removeAll { $0.id == host.id }
        if defaults.string(forKey: Self.lastHostKey) == host.id.uuidString {
            defaults.removeObject(forKey: Self.lastHostKey)
        }
        saveHosts()
    }

    func closeViewer() {
        activeHost = nil
    }

    func handleDeepLink(_ url: URL) {
        guard url.scheme?.lowercased() == "tailremote",
              let components = URLComponents(url: url, resolvingAgainstBaseURL: false),
              components.host?.lowercased() == "open",
              let target = components.queryItems?.first(where: { $0.name == "url" })?.value else {
            return
        }
        let name = components.queryItems?.first(where: { $0.name == "name" })?.value
        connect(urlString: target, name: name)
    }

    private func saveHosts() {
        if let data = try? JSONEncoder().encode(hosts) {
            defaults.set(data, forKey: Self.hostsKey)
        }
    }
}
