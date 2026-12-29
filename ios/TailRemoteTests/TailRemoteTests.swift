import XCTest
@testable import TailRemote

final class HostURLTests: XCTestCase {
    func testNormalizeAddsSchemeAndDefaultPort() {
        XCTAssertEqual(
            HostURL.normalize("mac.tailnet.ts.net")?.absoluteString,
            "https://mac.tailnet.ts.net:7443"
        )
        XCTAssertEqual(
            HostURL.normalize("  HTTP://192.168.1.20:7444/T/AbCd  ")?.absoluteString,
            "http://192.168.1.20:7444/T/AbCd"
        )
        XCTAssertEqual(
            HostURL.normalize("https://mac.tailnet.ts.net/?token=secret123")?.absoluteString,
            "https://mac.tailnet.ts.net:7443/?token=secret123"
        )
    }

    func testNormalizeRejectsUnsupportedOrInvalidInput() {
        XCTAssertNil(HostURL.normalize(""))
        XCTAssertNil(HostURL.normalize("   "))
        XCTAssertNil(HostURL.normalize("ftp://mac.tailnet.ts.net"))
        XCTAssertNil(HostURL.normalize("javascript:alert(1)"))
        XCTAssertNil(HostURL.normalize("https://"))
        XCTAssertNil(HostURL.normalize("not a valid host"))
    }

    func testOriginKeyIgnoresCasePathAndToken() {
        let tokenPath = HostURL.normalize("https://mac.tailnet.ts.net/T/one")!
        let queryToken = HostURL.normalize("HTTPS://MAC.tailnet.ts.net:7443/?token=two")!
        XCTAssertEqual(HostURL.originKey(tokenPath), HostURL.originKey(queryToken))
        XCTAssertEqual(HostURL.originKey(tokenPath), "https://mac.tailnet.ts.net:7443")
    }

    func testDisplayAddressHidesPathAndToken() {
        XCTAssertEqual(
            HostURL.displayAddress("http://192.168.1.20:7444/T/secret"),
            "http://192.168.1.20:7444"
        )
        XCTAssertEqual(
            HostURL.displayAddress("https://mac.tailnet.ts.net:7443/?token=secret"),
            "https://mac.tailnet.ts.net:7443"
        )
    }
}

final class AppUpdateTests: XCTestCase {
    private let fallbackURL = URL(string: "https://github.com/Pingwave-id/tailremote/releases")!

    func testAvailableUpdateUsesNewerFeedAndIOSPlatformURL() {
        let feed = """
        {
          "version": "2.2.2",
          "notes": "  Fixes reconnect and audio.  ",
          "platforms": {
            "ios": { "urls": ["https://example.com/TailRemote-2.2.2.ipa"] }
          }
        }
        """.data(using: .utf8)!

        let info = AppUpdate.availableUpdate(feedData: feed, currentVersion: "2.2.1", fallbackURL: fallbackURL)

        XCTAssertEqual(info?.version, "2.2.2")
        XCTAssertEqual(info?.notes, "Fixes reconnect and audio.")
        XCTAssertEqual(info?.url.absoluteString, "https://example.com/TailRemote-2.2.2.ipa")
    }

    func testAvailableUpdateFallsBackToReleasePageWithoutIOSPlatform() {
        let feed = """
        {
          "version": "v2.3.0",
          "notes": "   ",
          "platforms": {
            "windows-x64": { "urls": ["https://example.com/windows.zip"] }
          }
        }
        """.data(using: .utf8)!

        let info = AppUpdate.availableUpdate(feedData: feed, currentVersion: "2.2.1", fallbackURL: fallbackURL)

        XCTAssertEqual(info?.version, "v2.3.0")
        XCTAssertNil(info?.notes)
        XCTAssertEqual(info?.url, fallbackURL)
    }

    func testNoUpdateForSameOlderOrInvalidFeed() {
        let same = #"{"version":"2.2.1","platforms":{}}"#.data(using: .utf8)!
        let older = #"{"version":"2.2.0","platforms":{}}"#.data(using: .utf8)!
        let invalid = "not json".data(using: .utf8)!

        XCTAssertNil(AppUpdate.availableUpdate(feedData: same, currentVersion: "2.2.1", fallbackURL: fallbackURL))
        XCTAssertNil(AppUpdate.availableUpdate(feedData: older, currentVersion: "2.2.1", fallbackURL: fallbackURL))
        XCTAssertNil(AppUpdate.availableUpdate(feedData: invalid, currentVersion: "2.2.1", fallbackURL: fallbackURL))
    }

    func testVersionComparisonIsNumeric() {
        XCTAssertEqual(AppUpdate.compareVersions("2.10.0", "2.9.9"), .orderedDescending)
        XCTAssertEqual(AppUpdate.compareVersions("2.2", "2.2.0"), .orderedSame)
        XCTAssertEqual(AppUpdate.compareVersions("v2.2.1", "2.2.2"), .orderedAscending)
    }
}

final class AppModelTests: XCTestCase {
    private func makeDefaults() -> (defaults: UserDefaults, suite: String) {
        let suite = "TailRemoteTests.\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suite)!
        defaults.removePersistentDomain(forName: suite)
        return (defaults, suite)
    }

    private func cleanup(_ defaults: UserDefaults, _ suite: String) {
        defaults.removePersistentDomain(forName: suite)
    }

    @MainActor
    func testConnectPersistsAndAutoOpensLastHost() {
        let (defaults, suite) = makeDefaults()
        defer { cleanup(defaults, suite) }

        let model = AppModel(defaults: defaults)
        XCTAssertTrue(model.autoConnect)
        XCTAssertNil(model.activeHost)

        XCTAssertTrue(model.connect(urlString: "http://192.168.1.20:7444/T/abc", name: "Desk"))
        XCTAssertEqual(model.hosts.count, 1)
        XCTAssertEqual(model.hosts.first?.name, "Desk")
        XCTAssertEqual(model.activeHost?.urlString, "http://192.168.1.20:7444/T/abc")

        let relaunched = AppModel(defaults: defaults)
        XCTAssertEqual(relaunched.hosts.count, 1)
        XCTAssertEqual(relaunched.activeHost?.id, model.activeHost?.id)
        XCTAssertEqual(relaunched.activeHost?.name, "Desk")
    }

    @MainActor
    func testConnectingSameOriginUpdatesURLWithoutDuplicating() {
        let (defaults, suite) = makeDefaults()
        defer { cleanup(defaults, suite) }
        let model = AppModel(defaults: defaults)

        XCTAssertTrue(model.connect(urlString: "https://mac.tailnet.ts.net/T/old", name: "Mac"))
        XCTAssertTrue(model.connect(urlString: "https://MAC.tailnet.ts.net:7443/T/new"))
        XCTAssertEqual(model.hosts.count, 1)
        XCTAssertEqual(model.hosts.first?.name, "Mac")
        XCTAssertEqual(model.hosts.first?.urlString, "https://mac.tailnet.ts.net:7443/T/new")
        XCTAssertFalse(model.connect(urlString: "ftp://mac.tailnet.ts.net"))
    }

    @MainActor
    func testAutoConnectDisabledStartsAtHub() {
        let (defaults, suite) = makeDefaults()
        defer { cleanup(defaults, suite) }
        let model = AppModel(defaults: defaults)
        model.autoConnect = false
        XCTAssertTrue(model.connect(urlString: "http://192.168.1.20:7444/T/abc"))

        let relaunched = AppModel(defaults: defaults)
        XCTAssertEqual(relaunched.hosts.count, 1)
        XCTAssertNil(relaunched.activeHost)
    }

    @MainActor
    func testRenameDeleteAndCloseViewer() {
        let (defaults, suite) = makeDefaults()
        defer { cleanup(defaults, suite) }
        let model = AppModel(defaults: defaults)
        XCTAssertTrue(model.connect(urlString: "https://mac.tailnet.ts.net:7443", name: "Mac"))
        let host = model.hosts[0]

        model.rename(host, to: "  Studio Mac  ")
        XCTAssertEqual(model.hosts.first?.name, "Studio Mac")
        XCTAssertEqual(model.activeHost?.name, "Studio Mac")
        model.rename(model.hosts[0], to: "   ")
        XCTAssertEqual(model.hosts.first?.name, "Studio Mac")

        model.closeViewer()
        XCTAssertNil(model.activeHost)

        model.delete(model.hosts[0])
        XCTAssertTrue(model.hosts.isEmpty)
        XCTAssertNil(AppModel(defaults: defaults).activeHost)
    }

    @MainActor
    func testUpdateURLNormalizesSyncsActiveHostAndPersists() {
        let (defaults, suite) = makeDefaults()
        defer { cleanup(defaults, suite) }
        let model = AppModel(defaults: defaults)
        XCTAssertTrue(model.connect(urlString: "https://mac.oldtailnet.ts.net:7443", name: "Mac"))
        let host = model.hosts[0]

        model.updateURL(host, to: "mac.newtailnet.ts.net")
        XCTAssertEqual(model.hosts.first?.urlString, "https://mac.newtailnet.ts.net:7443")
        XCTAssertEqual(model.activeHost?.urlString, "https://mac.newtailnet.ts.net:7443")
        XCTAssertEqual(AppModel(defaults: defaults).hosts.first?.urlString, "https://mac.newtailnet.ts.net:7443")

        model.updateURL(model.hosts[0], to: "ftp://mac.newtailnet.ts.net")
        XCTAssertEqual(model.hosts.first?.urlString, "https://mac.newtailnet.ts.net:7443")
    }

    @MainActor
    func testDeepLinkConnectsToRequestedHost() {
        let (defaults, suite) = makeDefaults()
        defer { cleanup(defaults, suite) }
        let model = AppModel(defaults: defaults)

        let link = URL(string: "tailremote://open?url=https%3A%2F%2Fmac.tailnet.ts.net%3A7443%2FT%2Fabc&name=Office%20Mac")!
        model.handleDeepLink(link)

        XCTAssertEqual(model.hosts.count, 1)
        XCTAssertEqual(model.activeHost?.name, "Office Mac")
        XCTAssertEqual(model.activeHost?.urlString, "https://mac.tailnet.ts.net:7443/T/abc")
        XCTAssertNotNil(model.activeHost?.lastUsed)
    }

    @MainActor
    func testDeepLinkIgnoresOtherRoutes() {
        let (defaults, suite) = makeDefaults()
        defer { cleanup(defaults, suite) }
        let model = AppModel(defaults: defaults)

        model.handleDeepLink(URL(string: "tailremote://settings?url=https://example.com")!)
        model.handleDeepLink(URL(string: "tailremote://open?url=ftp://example.com")!)
        model.handleDeepLink(URL(string: "https://example.com/open?url=https://example.com")!)

        XCTAssertTrue(model.hosts.isEmpty)
        XCTAssertNil(model.activeHost)
    }
}

final class UpdateCheckerTests: XCTestCase {
    @MainActor
    func testFeedAndFallbackURLsStayConfigured() {
        XCTAssertEqual(
            UpdateChecker.feedURL.absoluteString,
            "https://github.com/Pingwave-id/tailremote/releases/latest/download/latest.json"
        )
        XCTAssertEqual(
            UpdateChecker.fallbackUpdateURL.absoluteString,
            "https://github.com/Pingwave-id/tailremote/releases"
        )
    }

    @MainActor
    func testSkipPersistsVersionAndClearsPrompt() {
        let suite = "TailRemoteTests.\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suite)!
        defer { defaults.removePersistentDomain(forName: suite) }

        let checker = UpdateChecker(defaults: defaults)
        let info = UpdateInfo(version: "9.9.9", notes: "Big update", url: URL(string: "https://example.com")!)
        checker.prompt = info
        checker.skip("9.9.9")

        XCTAssertNil(checker.prompt)
        XCTAssertEqual(checker.skippedVersion, "9.9.9")
        XCTAssertEqual(UpdateChecker(defaults: defaults).skippedVersion, "9.9.9")
    }
}
