# TailRemote for iOS

Small native SwiftUI wrapper around the TailRemote web viewer. It is meant for personal use (sideload / registered devices), not the App Store.

## What it does

- Loads the host-served viewer straight from your Mac/PC (`https://<host>.ts.net:7443` or a direct `http://` address), so web viewer updates do not need a new iOS build.
- Saves hosts locally, with QR scanning (the same QR shown by the desktop host) and manual URL entry. Swipe a host to rename or delete it.
- Auto-connects to the last host on launch. Disable **Auto-connect on launch** in Settings to always start on the host list.
- Keeps WebRTC video inline, allows media playback without a tap, enables the Fullscreen API, hides the status bar in the viewer, and makes Safari/WebKit treat the app as standalone.
- Uses the host origin for requests, cookies and storage, so token bootstrap links (`/T/<token>` and `/?token=...`) keep working.
- Opens non-host links in Safari instead of navigating the viewer away from your computer.
- Checks for updates on launch, when returning to the app, and from **Check for Updates** in Settings.

## Project layout

- `ios/project.yml` — XcodeGen spec (app + unit tests).
- `ios/TailRemote/` — SwiftUI app, viewer, QR scanner, host storage and update checker.
- `ios/TailRemoteTests/` — unit tests for URL handling, host storage, deep links and update comparison.
- `.github/workflows/ios.yml` — builds/tests on a macOS runner and uploads an IPA artifact.

## Updates

The app compares its `MARKETING_VERSION` with the version in:

`https://github.com/Pingwave-id/tailremote/releases/latest/download/latest.json`

If the feed has a newer version, the app shows an alert and an in-app banner. The **Update** button opens `platforms.ios.urls[0]` when the feed provides one, otherwise the repository releases page. **Later** skips that version; **Check for Updates** still prompts manually.

The feed and fallback URLs are constants in `ios/TailRemote/UpdateChecker.swift`. The feed is published as the `latest.json` asset of this repository's GitHub Releases. GitHub release assets are only reachable without authentication when the repository is public; for a private repository, host `latest.json` and the installers on a public HTTPS endpoint and change `feedURL` there.

## CI and signing

`iOS` runs on pushes/PRs touching `ios/**` or `.github/workflows/ios.yml`, and on manual dispatch. It:

1. Generates `TailRemote.xcodeproj` with XcodeGen.
2. Runs unit tests on an available iPhone Simulator.
3. Archives the app and uploads `TailRemote-iOS-signed-<version>` or `TailRemote-iOS-unsigned-<version>`.

Without secrets it always builds an **unsigned** IPA. The unsigned IPA is not directly installable; re-sign it on Windows/macOS with your certificate or Apple ID (for example with Sideloadly/AltStore), or configure the signing secrets below.

### Signed builds (personal development profile)

Create an App ID for `com.pingwave.tailremote` (or change `PRODUCT_BUNDLE_IDENTIFIER` in `ios/project.yml` and the test bundle ID), register your device UDID, and create an **iOS Development** certificate and provisioning profile that includes that device. Then add these repository secrets:

| Secret | Value |
| --- | --- |
| `IOS_CERT_P12` | Base64 of the `.p12` containing the Apple Development certificate and private key |
| `IOS_CERT_PASSWORD` | Password used when exporting the `.p12` |
| `IOS_PROVISIONING_PROFILE` | Base64 of the `.mobileprovision` file |
| `IOS_TEAM_ID` | Your Apple Developer Team ID |

Base64 on Windows PowerShell:

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("cert.p12")) | Set-Clipboard
```

On macOS: `base64 -i cert.p12 | pbcopy` (same for the `.mobileprovision` file). Add the values under **Settings → Secrets and variables → Actions**, or with `gh secret set`.

Pull requests never use signing secrets, even when configured. Manual dispatches and pushes to `main` produce the signed artifact when all four secrets are present. The archive uses manual signing with the `Apple Development` identity and the UUID of the uploaded profile.

Download the IPA from the workflow run's **Artifacts** section. A signed development build installs on registered devices via Xcode's Devices window, Apple Configurator, or a sideloading tool that accepts an already-signed IPA. Development profiles expire after one year; regenerate the profile and update the secret when needed. This workflow does not export an App Store/TestFlight build (that needs an App Store distribution profile and export step).

## Shortcuts

The app appears in Shortcuts' **Open App** action once installed.

- To open TailRemote and reconnect to the last host: use **Open App → TailRemote** and leave **Auto-connect on launch** enabled.
- To open (and save) a specific host: use **Open URLs** with:

  ```text
  tailremote://open?url=<percent-encoded host URL>&name=<optional name>
  ```

  Example:

  ```text
  tailremote://open?url=https%3A%2F%2Fmac.tailnet.ts.net%3A7443%2FT%2Fabc123&name=Mac
  ```

  The `name` parameter is optional. Percent-encode the host URL (including any `/T/<token>` or `?token=` part) in the Shortcuts URL field or with `[uri]::EscapeDataString('...')` in PowerShell.

## Installing and first run

1. Download and unpack the IPA artifact.
2. Sign/install it for your device (see above).
3. Allow **Local Network** and **Camera** access when prompted.
4. On your computer, open TailRemote and show its QR code (or copy the viewer URL).
5. In the app tap **+ → Scan QR Code**, or **Enter Address Manually**. Examples: `https://mac.tailnet.ts.net:7443` or `http://192.168.1.20:7444`.
6. The viewer opens; the round grid button at the top right returns to the host list.

Hosts are deduplicated by scheme + host + port; scanning a newer QR code from the same computer updates its stored URL/token. A host URL that contains `/T/<token>` or `?token=` stores that token in the app's local preferences so reconnecting stays authenticated; the host list itself only displays the scheme, host and port.

## Real-device checks still needed

These cannot be verified on Windows or in a simulator:

- QR scanning in the camera and the first-run permission prompts.
- Touch, scrolling, keyboard input and reconnect behavior in the viewer.
- WebRTC video/audio with the ringer switch silent and after backgrounding/foregrounding (the viewer sets the audio session to `.playback`; WebKit may still pause media on background).
- Tailscale HTTPS and direct LAN HTTP connectivity, including local-network permission.
- Shortcuts **Open App** and `tailremote://open?...` automation.
