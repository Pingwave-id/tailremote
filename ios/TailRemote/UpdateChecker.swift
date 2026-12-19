import Foundation

@MainActor
final class UpdateChecker: ObservableObject {
    enum Status: Equatable {
        case idle
        case checking
        case upToDate
        case available(UpdateInfo)
        case failed(String)
    }

    // Change these two URLs when serving the feed from your own domain.
    static let feedURL = URL(string: "https://github.com/Pingwave-id/tailremote/releases/latest/download/latest.json")!
    static let fallbackUpdateURL = URL(string: "https://github.com/Pingwave-id/tailremote/releases")!

    private static let skippedKey = "tailremote.skippedUpdateVersion"
    private static let lastCheckKey = "tailremote.lastUpdateCheckTimestamp"
    private static let minimumCheckInterval: TimeInterval = 30 * 60

    @Published private(set) var status: Status = .idle
    @Published var prompt: UpdateInfo?
    @Published private(set) var skippedVersion: String

    let currentVersion: String
    let isBeta: Bool
    private let defaults: UserDefaults
    private var promptedVersion: String?

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        if let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String,
           !version.isEmpty {
            self.currentVersion = version
        } else {
            self.currentVersion = "0"
        }
        self.isBeta = (Bundle.main.object(forInfoDictionaryKey: "TRBuildChannel") as? String) == "beta"
        self.skippedVersion = defaults.string(forKey: Self.skippedKey) ?? ""
    }

    func check(manual: Bool = false) async {
        if case .checking = status { return }
        status = .checking
        var request = URLRequest(url: Self.feedURL)
        request.cachePolicy = .reloadIgnoringLocalCacheData
        request.timeoutInterval = 15
        request.setValue("no-cache", forHTTPHeaderField: "Cache-Control")
        do {
            let (data, response) = try await URLSession.shared.data(for: request)
            if let http = response as? HTTPURLResponse, !(200...299).contains(http.statusCode) {
                throw URLError(.badServerResponse)
            }
            defaults.set(Date().timeIntervalSince1970, forKey: Self.lastCheckKey)
            if let info = AppUpdate.availableUpdate(
                feedData: data,
                currentVersion: currentVersion,
                fallbackURL: Self.fallbackUpdateURL
            ) {
                status = .available(info)
                if manual || (info.version != skippedVersion && promptedVersion != info.version) {
                    promptedVersion = info.version
                    prompt = info
                }
            } else {
                status = .upToDate
            }
        } catch {
            status = .failed(error.localizedDescription)
        }
    }

    func checkIfDue() async {
        let last = defaults.double(forKey: Self.lastCheckKey)
        if last > 0, Date().timeIntervalSince1970 - last < Self.minimumCheckInterval { return }
        await check()
    }

    func skip(_ version: String) {
        skippedVersion = version
        defaults.set(version, forKey: Self.skippedKey)
        if prompt?.version == version {
            prompt = nil
        }
    }

    func clearPrompt() {
        prompt = nil
    }
}
