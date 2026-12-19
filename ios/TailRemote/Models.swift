import Foundation

struct SavedHost: Codable, Identifiable, Equatable, Hashable {
    let id: UUID
    var name: String
    var urlString: String
    var lastUsed: Date?
}

enum HostURL {
    static let defaultPort = 7443

    static func normalize(_ input: String) -> URL? {
        var text = input.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return nil }
        if !text.contains("://") {
            text = "https://" + text
        }
        guard var components = URLComponents(string: text) else { return nil }
        guard let scheme = components.scheme?.lowercased(), scheme == "http" || scheme == "https" else {
            return nil
        }
        guard let host = components.host?.lowercased(), !host.isEmpty else { return nil }
        components.scheme = scheme
        components.host = host
        if components.port == nil {
            components.port = defaultPort
        }
        components.fragment = nil
        return components.url
    }

    static func originKey(_ url: URL) -> String {
        let scheme = (url.scheme ?? "https").lowercased()
        let host = (url.host ?? "").lowercased()
        let port = url.port ?? defaultPort
        return "\(scheme)://\(host):\(port)"
    }

    static func displayName(for url: URL) -> String {
        url.host ?? url.absoluteString
    }

    static func displayAddress(_ urlString: String) -> String {
        guard let url = URL(string: urlString) else { return urlString }
        let scheme = url.scheme ?? "https"
        let host = url.host ?? urlString
        if let port = url.port {
            return "\(scheme)://\(host):\(port)"
        }
        return "\(scheme)://\(host)"
    }
}

struct UpdateFeed: Decodable {
    struct Platform: Decodable {
        let urls: [String]?
    }

    let version: String
    let notes: String?
    let platforms: [String: Platform]?
}

struct UpdateInfo: Identifiable, Equatable {
    let version: String
    let notes: String?
    let url: URL

    var id: String { version }
}

enum AppUpdate {
    static func compareVersions(_ lhs: String, _ rhs: String) -> ComparisonResult {
        let left = numericParts(lhs)
        let right = numericParts(rhs)
        let count = max(left.count, right.count)
        for index in 0..<count {
            let a = index < left.count ? left[index] : 0
            let b = index < right.count ? right[index] : 0
            if a < b { return .orderedAscending }
            if a > b { return .orderedDescending }
        }
        return .orderedSame
    }

    static func availableUpdate(feedData: Data, currentVersion: String, fallbackURL: URL) -> UpdateInfo? {
        guard let feed = try? JSONDecoder().decode(UpdateFeed.self, from: feedData),
              compareVersions(feed.version, currentVersion) == .orderedDescending else {
            return nil
        }
        let platformURL = feed.platforms?["ios"]?.urls?.first.flatMap { URL(string: $0) }
        let notes = feed.notes?.trimmingCharacters(in: .whitespacesAndNewlines)
        return UpdateInfo(
            version: feed.version,
            notes: (notes?.isEmpty ?? true) ? nil : notes,
            url: platformURL ?? fallbackURL
        )
    }

    private static func numericParts(_ value: String) -> [Int] {
        let trimmed = value.trimmingCharacters(in: .whitespacesAndNewlines)
        let stripped = (trimmed.hasPrefix("v") || trimmed.hasPrefix("V")) ? String(trimmed.dropFirst()) : trimmed
        return stripped.split(separator: ".").map { part in
            let digits = part.prefix(while: { $0.isNumber })
            return Int(String(digits)) ?? 0
        }
    }
}
