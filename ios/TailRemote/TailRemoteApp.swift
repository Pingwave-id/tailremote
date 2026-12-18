import SwiftUI

@main
struct TailRemoteApp: App {
    @StateObject private var model = AppModel()
    @Environment(\.scenePhase) private var scenePhase

    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(model)
                .environmentObject(model.updates)
                .onOpenURL { url in
                    model.handleDeepLink(url)
                }
                .onChange(of: scenePhase) { phase in
                    guard phase == .active else { return }
                    Task { await model.updates.checkIfDue() }
                }
                .task {
                    await model.updates.check()
                }
        }
    }
}

struct RootView: View {
    @EnvironmentObject private var model: AppModel
    @EnvironmentObject private var updates: UpdateChecker
    @Environment(\.openURL) private var openURL

    var body: some View {
        Group {
            if let host = model.activeHost {
                ViewerScreen(host: host) {
                    model.closeViewer()
                }
                .id("\(host.id.uuidString)-\(host.urlString)")
            } else {
                HubView()
            }
        }
        .preferredColorScheme(.dark)
        .statusBarHidden(model.activeHost != nil)
        .persistentSystemOverlays(model.activeHost != nil ? .hidden : .automatic)
        .alert(item: $updates.prompt) { info in
            Alert(
                title: Text("Update Available"),
                message: Text(updateMessage(info)),
                primaryButton: .default(Text("Update")) {
                    openURL(info.url)
                },
                secondaryButton: .cancel(Text("Later")) {
                    updates.skip(info.version)
                }
            )
        }
    }

    private func updateMessage(_ info: UpdateInfo) -> String {
        var lines = ["TailRemote \(info.version) is available. You are on \(updates.currentVersion)."]
        if let notes = info.notes, !notes.isEmpty {
            lines.append("")
            lines.append(notes)
        }
        return lines.joined(separator: "\n")
    }
}
