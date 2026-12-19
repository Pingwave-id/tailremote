import AVFoundation
import SwiftUI
import UIKit
import WebKit

struct ViewerScreen: View {
    let host: SavedHost
    let onExit: () -> Void
    @State private var reloadSeed = 0
    @State private var loadError: String?
    @State private var isLoading = true

    private var hostURL: URL? {
        URL(string: host.urlString)
    }

    var body: some View {
        ZStack {
            Color.trBackground.ignoresSafeArea()
            if let url = hostURL {
                TailRemoteWebView(
                    url: url,
                    reloadSeed: reloadSeed,
                    onLoad: {
                        loadError = nil
                        isLoading = false
                    },
                    onFail: { message in
                        loadError = message
                        isLoading = false
                    }
                )
                .ignoresSafeArea()
            }
            if hostURL != nil && isLoading && loadError == nil {
                VStack(spacing: 12) {
                    ProgressView()
                        .tint(.white)
                    Text("Connecting to \(host.name)…")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                }
            }
            if hostURL == nil {
                Text("Invalid host address.")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
            if let message = loadError {
                VStack(spacing: 14) {
                    Image(systemName: "wifi.exclamationmark")
                        .font(.system(size: 36))
                        .foregroundStyle(.secondary)
                    Text("Couldn't reach \(host.name)")
                        .font(.headline)
                    Text(message)
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                        .multilineTextAlignment(.center)
                    Text(HostURL.displayAddress(host.urlString))
                        .font(.caption.monospaced())
                        .foregroundStyle(.secondary)
                    HStack(spacing: 12) {
                        Button("Retry") {
                            loadError = nil
                            isLoading = true
                            reloadSeed += 1
                        }
                        .buttonStyle(.borderedProminent)
                        Button("Hosts") {
                            onExit()
                        }
                        .buttonStyle(.bordered)
                    }
                    .padding(.top, 4)
                }
                .padding(24)
                .frame(maxWidth: 340)
                .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
                .padding(24)
            }
            VStack {
                HStack {
                    Button {
                        onExit()
                    } label: {
                        HStack(spacing: 4) {
                            Image(systemName: "chevron.left")
                                .font(.system(size: 13, weight: .semibold))
                            Text("Hosts")
                                .font(.system(size: 13, weight: .semibold))
                        }
                        .foregroundStyle(.white)
                        .padding(.horizontal, 12)
                        .frame(height: 38)
                        .background(.black.opacity(0.55), in: Capsule())
                        .overlay(Capsule().strokeBorder(.white.opacity(0.18), lineWidth: 1))
                    }
                    .accessibilityLabel("Back to hosts")
                    Spacer()
                }
                Spacer()
            }
            .padding(.horizontal, 10)
            .padding(.top, 6)
        }
        .onAppear(perform: activateAudioSession)
        .onDisappear {
            try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        }
    }

    private func activateAudioSession() {
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(.playback, mode: .default)
        try? session.setActive(true)
    }
}

private final class AccessoryHiddenWebView: WKWebView {
    override var inputAccessoryView: UIView? {
        return nil
    }
}

private struct TailRemoteWebView: UIViewRepresentable {
    let url: URL
    let reloadSeed: Int
    let onLoad: () -> Void
    let onFail: (String) -> Void

    func makeCoordinator() -> Coordinator {
        Coordinator(onLoad: onLoad, onFail: onFail)
    }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .default()
        configuration.allowsInlineMediaPlayback = true
        configuration.mediaTypesRequiringUserActionForPlayback = []
        configuration.preferences.isElementFullscreenEnabled = true
        let controller = WKUserContentController()
        controller.addUserScript(
            WKUserScript(source: Self.standaloneShim, injectionTime: .atDocumentStart, forMainFrameOnly: false)
        )
        configuration.userContentController = controller

        let webView = AccessoryHiddenWebView(frame: .zero, configuration: configuration)
        webView.isOpaque = false
        webView.backgroundColor = UIColor(red: 9 / 255, green: 9 / 255, blue: 11 / 255, alpha: 1)
        webView.navigationDelegate = context.coordinator
        webView.uiDelegate = context.coordinator
        webView.allowsBackForwardNavigationGestures = false
        webView.allowsLinkPreview = false
        webView.scrollView.bounces = false
        webView.scrollView.isScrollEnabled = false
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.scrollView.pinchGestureRecognizer?.isEnabled = false
        context.coordinator.webView = webView
        context.coordinator.load(url)
        return webView
    }

    func updateUIView(_ webView: WKWebView, context: Context) {
        context.coordinator.onLoad = onLoad
        context.coordinator.onFail = onFail
        if context.coordinator.lastReloadSeed != reloadSeed {
            context.coordinator.lastReloadSeed = reloadSeed
            context.coordinator.load(url)
        } else if context.coordinator.lastURL != url {
            context.coordinator.load(url)
        }
    }

    private static let standaloneShim = """
    (function () {
      try {
        Object.defineProperty(navigator, 'standalone', { get: function () { return true; } });
      } catch (e) {}
    })();
    """

    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate {
        weak var webView: WKWebView?
        var lastURL: URL?
        var lastReloadSeed = 0
        var onLoad: () -> Void
        var onFail: (String) -> Void

        init(onLoad: @escaping () -> Void, onFail: @escaping (String) -> Void) {
            self.onLoad = onLoad
            self.onFail = onFail
        }

        func load(_ url: URL) {
            lastURL = url
            webView?.load(URLRequest(url: url))
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            onLoad()
        }

        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
            report(error)
        }

        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
            report(error)
        }

        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            if let lastURL {
                load(lastURL)
            }
        }

        func webView(
            _ webView: WKWebView,
            decidePolicyFor navigationAction: WKNavigationAction,
            decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
        ) {
            guard let target = navigationAction.request.url else {
                decisionHandler(.allow)
                return
            }
            let scheme = target.scheme?.lowercased() ?? ""
            if scheme == "about" || scheme == "blob" || scheme == "data" {
                decisionHandler(.allow)
                return
            }
            if scheme == "http" || scheme == "https" {
                let isMainFrame = navigationAction.targetFrame?.isMainFrame ?? true
                if isMainFrame && !isSameOrigin(target) {
                    UIApplication.shared.open(target)
                    decisionHandler(.cancel)
                } else {
                    decisionHandler(.allow)
                }
                return
            }
            UIApplication.shared.open(target)
            decisionHandler(.cancel)
        }

        func webView(
            _ webView: WKWebView,
            createWebViewWith configuration: WKWebViewConfiguration,
            for navigationAction: WKNavigationAction,
            windowFeatures: WKWindowFeatures
        ) -> WKWebView? {
            if let url = navigationAction.request.url {
                if isSameOrigin(url) {
                    webView.load(URLRequest(url: url))
                } else {
                    UIApplication.shared.open(url)
                }
            }
            return nil
        }

        private func isSameOrigin(_ target: URL) -> Bool {
            guard let lastURL else { return true }
            return HostURL.originKey(lastURL) == HostURL.originKey(target)
        }

        private func report(_ error: Error) {
            let nsError = error as NSError
            if nsError.domain == NSURLErrorDomain && nsError.code == NSURLErrorCancelled { return }
            if nsError.domain == "WebKitErrorDomain" && nsError.code == 102 { return }
            onFail(error.localizedDescription)
        }
    }
}
