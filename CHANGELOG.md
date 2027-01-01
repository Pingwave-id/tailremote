# Changelog

All notable changes to TailRemote are documented in this file.
Each release section is the single source of truth for GitHub Release notes (extracted via `python3 scripts/extract-changelog.py <version>`).

## v2.6.0 (2027-01-02)

### Highlights
- **Selected upstream v2.6.0 adoption (Windows and web/iOS only)**: Cherry-picked upstream fixes onto this fork's structure, preserving fork customizations (own update feed, beta labels, iOS native viewer, consolidated input/encoder modules). macOS/Linux-only changes are not included; this fork targets Windows + web/iOS.
- **Rotated displays**: DXGI desktop duplication frames rotate correctly on portrait/rotated Windows displays, including the bordered WGC tray-bridge fallback on Windows 10.
- **HEVC reliability**: Missing SPS colour description metadata is injected into keyframes, live resolution/frame-rate changes stabilize without shader recompiles or encoder rebuilds on the same GPU, and shader views are reused on the capture hot path.
- **TailRTC hardening**: Wire parsers tightened, audio RED framing negotiated in SDP answers, TailOpus table bounds enforced, SRTP HMAC-SHA1 computed via reusable EVP contexts, early keyframe requests when NACK spans multi-frame gaps, frame boundaries preserved when the send queue expires, and deferred retransmissions retained under audio pacing.
- **Firewall scopes preserved**: Custom remote-address scopes on TailRemote firewall rules survive rule sync, including when adding a replacement rule fails.
- **TailVision image quality engine**: Content-aware bitrate budgeting (Data Saver caps by resolution and frame rate, motion-limited pacing for still content) and tuned NVENC rate control on Windows, with smoothed burst-delivery pacing in TailRTC. Set `TAILREMOTE_TAILVISION=0` to fall back to legacy rate control; `tailremote status` reports `TailVision: on` or `off`, and the web HUD marks when it is disabled.
- **HDR10 streaming (opt-in by display)**: Windows hosts capture HDR displays to P010 and encode HEVC Main10 when the viewer negotiates it, with automatic SDR downgrade when duplication or the encoder refuses 10-bit. The web viewer enables HDR automatically in Maxxing mode when the display is HDR, Data Saver is off, and the viewer supports dynamic range; WebKit HDR10 negotiation and an `H.265 HDR` HUD label are included, plus GPU composition for HDR on Android.
- **Single-viewer session takeover**: Reconnecting from the same browser tab (stable per-device clientId) replaces the previous session cleanly, including across IP changes, instead of leaving stuck sessions behind.
- **Clipboard in service mode**: Clipboard files are now read through a user-session probe when the host runs as SYSTEM, clipboard text falls back to the same probe for plain text, and clipboard downloads open under the session user with reparse-point hardening.

### Fixes
- **Windows**: Remote unlock explains the protected install-folder requirement and turns off for unprotected Setup folders; file drops resolve the active Explorer tab folder; service install refuses unprotected paths with the correct setup stage; periodic idle background update checks removed; the app relaunches in the interactive user session after SYSTEM updates; webmanifest files served as `application/manifest+json`; copy-link feedback on Hub peer names; click-to-copy disabled on offline and wakeable peer rows.
- **Web viewer**: Tap-to-resume prompt when the browser blocks autoplay, muted resume after play rejection, viewer refresh rate re-probed on playback and visibility changes, jitter buffer updates skipped on WebKit, long presses split into right clicks and left drags, pinch gestures skipped during audio unlock, JIS IME toggle releases send a full key tap, zoomed touch view stays steady across soft-keyboard resizes, soft-keyboard baseline height scoped to the active viewport width, zoom/frame-resize/drag cursor shapes aligned, and the top control bar can be dragged horizontally with center snap and remembered position.
- **Soft keyboard IME**: Committed text is diffed per grapheme across composition sessions so IME candidate text is never lost or duplicated around Enter, composition is flushed when a new composition starts or a Ctrl/Alt/Meta modifier is latched mid-composition, latched shortcuts fire during composition, and pending IME text flushes on blur and soft-keyboard close.
- **Bounds tightening**: Shared HTTP, transfer path, and capture-fit parsers unified; mDNS decoding, transfer leases, Wake-on-LAN, updater, installer archive extraction, and MiniQr bounds hardened.

This fork adopts selected upstream v2.6.0 changes for Windows and web/iOS. The Direct Network TLS/approval rework, binary input framing unification, upstream host/web cleanup refactors, and macOS/Linux-only changes are not included.

## v2.5.2 (2026-12-29)

### Fixes
- **iOS saved-host repair**: The iOS app gains **Edit URL** for saved hosts (swipe action in the hub list and a button on the connect-error screen, with a hint when the hostname cannot be found). Saved hosts whose `*.ts.net` name stops resolving, for example after a tailnet rename, can now be repaired in place instead of being deleted and re-added.

## v2.5.1 (2026-12-27)

### Highlights
- **Selected upstream v2.5.0 + v2.5.1 adoption (Windows and web/iOS only)**: Cherry-picked upstream fixes onto this fork's structure, preserving fork customizations (own update feed, beta labels, iOS native viewer, consolidated input/encoder modules). macOS/Linux-only changes are not included; this fork targets Windows + web/iOS.
- **LAN audio continuity**: Audio/video media clocks aligned on Windows (exact 960-sample RTP timestamp steps), video keyframe bursts bounded while audio is flowing, pacer debt bound, native WebRTC audio buffering (playout targets applied to video only), and NetEQ smoothness asserted in release smoke.
- **Transport and BWE**: SCTP receive buffering rework, ABORT verification-tag validation, bandwidth-estimation congestion fixes (transient-delay growth, backoff, idle recovery, silence restart with burst tracking), hover/NACK pacing, and Windows timer/MMCSS improvements.
- **Live stream resize**: Data Saver drops to 1x and streams resize live on Windows without encoder recreation; H.264/HEVC SDP levels are negotiated for the maximum refresh tier with fallback probing at the requested fps.
- **Mobile/web polish**: Bottom overscroll slack and pan above the mouse dock, deferred-tap and velocity mouse improvements, IME key normalization with committed-text flush before Enter, empty-code Shift resolution by key location, space/punctuation physical shortcuts when soft modifiers are latched, storage access guards for restricted browsers, and auth cards lifted above the mobile soft keyboard.

### Fixes
- **Windows**: Intel QSV async MFT stream-change candidate selection; settings user ACL preserved across service install/remove; mapped-network-drive (`\\?\UNC\`) folder uploads; hardened ownership/DACL on installed and updated files; PnP virtual-display restart when elevated with localized headless errors; Wake-on-LAN local-subnet broadcast matching; tray quit closes open panels; NumLock emitted as non-extended scan code 0x45; PeerRelay paths classified separately from DERP.
- **Web viewer**: Session recovers when the reliable input DataChannel closes mid-stream; auto-reconnect stops when the browser WebRTC API is unavailable; codec picker removed (codec chosen automatically, `?codec=h264|h265` debug override); HEVC decode-stall overlay streamlined; stats polling stops for inactive/retiring sessions.

This fork adopts selected upstream v2.5.0/v2.5.1 changes for Windows and web/iOS. HDR10 automatic negotiation, pen/binary focus frames, the full binary DataChannel migration, the TailRTC BWE module refactor, the upstream HostState and web hot-path refactors, mDNS `deviceId` advertising, the Android inputmode proxy rework, Get Tailscale panel UI, and macOS/Linux-only changes are not included.

## v2.4.0 (2026-12-22)

### Highlights
- **Selected upstream v2.3.2 + v2.4.0 adoption (Windows and web/iOS only)**: Cherry-picked upstream fixes onto this fork's structure, preserving fork customizations (own update feed, beta labels, iOS native viewer, GDI fps and pacing fixes). macOS/Linux-only changes are not included; this fork targets Windows + web/iOS.
- **Mobile touch gestures**: Momentum pan/scroll inertia, rubber-band overscroll bounce, one-handed tap-and-drag thumb zoom with deferred tap click, velocity-based touch mouse acceleration, and a tighter 45 ms tap pulse in the web viewer.
- **Direct Network without Tailscale**: Direct Network now defaults on when Tailscale is not installed and no preference was ever saved, auth cookies persist across restarts, the host advertises `_tailremote._tcp` via mDNS in both Direct and Tailscale Serve modes, and authenticated remote Tailscale viewers can list peers via `GET /api/peers`.
- **iOS/iPadOS WebKit H.265**: Automatic H.265 selection on iOS/iPadOS with explicit `fmtp level-id` insertion in Safari offers and a supported-only HEVC fallback probe.
- **Stalled-video watchdog**: Two-stage presentation watchdog rebinds the media stream and requests a keyframe when decoded frames stop presenting (iPad Safari PWA), escalating to reconnect on repeat stalls.

### Fixes
- **Windows Remote Unlock reliability**: WGC init guarded by an SEH trampoline with DXGI fallback, remote cursor stays visible in touch-suppressed/mouseless/Session 0 states, Direct2D software render fallback for blank panels, software-bridge PID suppression cooldown expiry, updater drain and installer COM/SYSTEM launch hardening, display-mode locking, and software NV12 sample/buffer reuse.
- **Transport and audio**: TailRTC TX slab expanded to 2048 slots with keyframe deferral under backpressure, LAN impairment thresholds raised (queueing 35 ms, loss 2%), hover settle retransmits paced past 60 Hz, NACK impairment marking throttled, SDP video port / SCTP offer leak fixes, and Opus audio payload ceiling unified at 1200 bytes.
- **Web viewer**: Folder drops fail cleanly on read error instead of reporting partial uploads as success, 1:1 scroll position preserved across display panel refresh, touch cursor scale restored after tap, Android soft-keyboard dismissal and wheel curve fixes, offer resolution limits refreshed on preference changes, and user-facing errors sanitized of hashes/status codes.

This fork adopts selected upstream v2.3.2/v2.4.0 changes for Windows and web/iOS. The binary DataChannel protocol migration, the large web hot-path refactor, HDR10/wide-gamut streaming, macOS/Linux-only changes (Ubuntu/Debian packages, Wayland portal, 120 Hz macOS virtual displays), and the upstream HostState refactor are not included.

## v2.3.0-beta5 (2026-12-19)

### Fixes
- **iOS viewer back navigation**: tapping a computer now pushes the viewer onto the hub navigation stack with the standard iOS back button, instead of a floating button over the remote desktop. The floating button was removed from the remote page. Auto-connect and deep links still open the viewer directly and keep the back button in sync.

## v2.3.0-beta4 (2026-12-19)

### Fixes
- **Desktop viewer stuck at a low codec level**: failed decoder capability probes in the web viewer were cached forever, so one transient failure (occluded window, busy GPU) pinned that browser to a low H.264 level and a downscaled, blurry stream. Failed probes are now retried on every connection and the capability cache was reset.
- **Beta builds are now labeled**: prerelease builds carry a build-time beta flag shown as "beta" in the Windows panel footer, exposed as `update.beta` in the host status payload (web viewer title and diagnostics), and marked "(beta)" in the iOS hub version footer. Stable builds are unaffected.
- **iOS viewer back button**: the viewer screen now has a clear back button (chevron plus "Hosts") at the top left instead of only a small grid icon at the top right.
- **Prerelease Windows artifacts**: tag builds now keep the full prerelease version in artifact names and in the binary beta flag instead of collapsing to the numeric base version.

## v2.3.0-beta3 (2026-12-19)

### Fixes
- **Blurry remote desktop on direct paths with 15-40 ms RTT**: video pacing treated those paths as impaired WAN paths with a burst allowance smaller than one 1080p frame, spreading keyframes over about 100 ms and reading back as false queueing delay, which pinned congestion control to roughly 2-5 Mbps and left desktop text soft. Pacing bursts now cover whole frames on every path, clean-path detection extends to 40 ms RTT, and the initial bitrate boost applies up to 40 ms, so direct connections ramp to full quality instead of staying bitrate-starved. Also fixed a constant NaN expression in the BWE test that MSVC rejects.

## v2.3.0-beta2 (2026-12-19)

### Fixes
- **Blurry desktop text after motion stops (Windows)**: after scrolling or dragging, static text could stay soft because P-frames kept predicting from a low-quality motion frame. The Windows video pipeline now sends one intra refresh frame once the post-motion settle burst completes, so stationary text re-encodes sharply instead of staying smeared.
- **Sharper first frame (Windows)**: the startup bitrate budget rose from 0.06 to 0.09 bits per pixel, giving the initial keyframe and early motion frames more headroom before congestion control adapts the rate.

## v2.3.0-beta1 (2026-12-19)

### Fixes
- **Viewer stuck at 30 fps after upgrade**: legacy viewer preferences that only stored `fps=30` (from an older 30 Hz display or viewer) were inferred as Data Saver, silently capping every session at 30 fps and 3 Mbps. Data Saver is now only inferred from the legacy explicit low bitrate choices, so Auto mode negotiates the best frame rate the display and viewer support again. Users who intentionally use Data Saver keep it, since the mode is saved explicitly.
- **Windows software capture honoring the negotiated frame rate**: the GDI software capture fallback spaced frames at a fixed 33 ms (about 30 fps) regardless of the negotiated rate. It now derives its capture interval from the negotiated fps (60/90/120 included), so software-capture hosts are no longer capped at 30 fps.
- **Session diagnostics**: the session stats endpoint now reports the active capture mode (`dxgi`, `wgc`, `wgc_bridge`, `gdi_software`, `gdi_secure`) alongside the encoder, making fps bottlenecks identifiable from the diagnostics already collected.

## v2.3.0 (2026-12-19)

### Highlights
- **Selected upstream v2.3.0 security and reliability adoption**: Integrated upstream hardening for TailRTC SDP, DTLS, SRTCP, and SCTP parsing, Windows privileged boundaries, updater and installer ACLs, firewall rules, WinHTTP redirects, settings ACLs, direct-auth rate limiting, and clipboard privacy while preserving this fork's own update feed and UI customizations.
- **Opus stereo audio and Windows playback device tracking**: Negotiated stereo Opus audio end-to-end and followed Windows default playback device changes automatically.
- **Windows streaming and input fixes**: Improved WGC capture cadence, timer resolution, pointer handling, bitrate preservation across reconfiguration, H.264 Main profile probing, fullscreen system key locking, Ctrl+Wheel routing, stale mouse button release, cursor hiding, fractional wheel accumulation, and held-key release on disconnect.
- **Direct Network and Tailscale reliability**: Resolved active IPv4 link-local `169.254.x.x` Direct Network ICE candidates, failed closed on invalid Tailscale Serve status JSON, and kept WinRT MTA initialized across the WGC tray bridge server lifetime.
- **Web and clipboard polish**: Added manual display mode controls for phone viewers, Opus stereo SDP offers, clipboard paste timeouts, multi-file export, bounded Windows clipboard text reads, and TailHTTP TCP_NODELAY.

### Fixes
- **TailRTC protocol hardening**: Added bounded SDP parsing, control-character rejection, DTLS and SRTCP validation, SCTP checks, and Opus stereo fmtp handling.
- **Windows privileged boundary hardening**: Added protected staging directories, reparse-point checks, service install path trust, VDD named pipe flags, installer ACLs, and firewall rule boundaries.
- **Windows update and install safety**: Rejected WinHTTP HTTPS downgrades, passed uninstall paths through the environment, and tightened updater payload verification and installer cleanup.
- **Windows auth and privacy**: Added direct-auth rate limiting, settings ACLs, concealed clipboard filtering, and session-user clipboard file reads.
- **Viewer and input fixes**: Added manual display controls, Ctrl+Wheel routing, stale button release, cursor hiding, fractional wheel accumulation, and held-key release on disconnect.
- **Build and packaging**: Pinned actions and tools, added privileged boundary tests, and refreshed the own GitHub release feed.

This fork adopts selected upstream v2.3.0 changes. HDR10 and wide-gamut streaming, macOS and Linux-only changes, release-notes update dialogs, and the large Windows/web refactors are not included.

## v2.2.1 (2026-12-18)

### Fixes
- **Black or blank video in Chrome and WebKit viewers**: Rebind the `MediaStream` when tracks arrive so WebKit paints frames instead of staying black, wait for a bound stream before calling `play()`, fall back to muted playback without muting sound the user enabled, and show a localized tap-to-start prompt when autoplay is blocked. Added `webkit-playsinline` for iOS browsers and stopped auto-selecting H.265 on Chrome iOS.

### Improvements
- **Automatic update prompts**: The Windows panel and web viewer now offer **Update now** or **Later** when a new version is available. **Later** hides that version until the next release, while the version button in the panel footer still updates manually.

## v2.2.0 (2026-12-17)

### Highlights
- **Phone-matched macOS virtual displays**: Create a dedicated macOS virtual display matched to your iPhone or Android screen aspect ratio straight from your phone browser, giving you a macOS desktop monitor fit to your phone.
- **1-click inline display switcher and iPad/mobile Match Screen polish**: Added a flat inline display switcher in the viewer toolbar for 2 to 4 displays (#28), streamlined the Display popover with aligned action controls, and added orientation-aware and standalone PWA stage matching for iPad and mobile viewers (#91, #92).
- **Default Chromium browser support**: Launch the frameless viewer in your default Chromium-based browser (such as Brave, Edge, Vivaldi, Arc, or Helium) across macOS, Windows, and Linux instead of forcing Chrome (#32).
- **Linux update notifications and 1-click terminal upgrade**: Added automatic update checks, a footer update pill, and a 1-click terminal upgrade launcher to the Linux Wayland panel.
- **Weak-network pacing, on-demand viewer locales, and leaner builds**: Improved low-RTT weak-network congestion pacing and playout delay, switched non-English viewer language packs to load on demand with local caching, simplified user-facing error copy across web, macOS, Windows, and Linux, rendered the app icon in the Windows installer header, and trimmed binary overhead across platforms.
- **Signed installer sizes**: macOS `.dmg` `541 KB` (`524 KB` `.tar.xz` OTA), Windows `setup.exe` `512 KB`, Arch Linux `.pkg.tar.zst` `262 KB`.

### Fixes
- **macOS auto-hide Dock reveal**: Preserve exact screen-edge pointer coordinates and deltas so the macOS auto-hide Dock reveals reliably from remote browsers (#39).
- **macOS display wake after unlock**: Keep the macOS user-activity power assertion alive across display wake and active remote sessions so unlocked displays do not immediately turn off again (#107).
- **macOS Tailscale detection and readiness**: Detect the Tailscale binary inside localized macOS application bundles (#82) and report a clear readiness error when Tailscale is running in userspace networking mode (#84).
- **iPad hardware keyboard shortcuts**: Release modifier-chord keys omitted by Apple browsers and restore stage focus so hardware keyboard shortcuts keep working (#88).
- **International keyboards and IME keys**: Sync the Wayland virtual keyboard keymap and active layout group with the Linux host (#73), map Korean Han/Eng (`Lang1` / `HangulMode`) to `VK_HANGUL` on Windows (#93), and map remaining IME, media, context menu, and `IntlHash` key codes across hosts.
- **Web viewer clipboard and foreground watchdog**: Restore the missing decoded-frame helper in the foreground watchdog (#65) and add HTTP and Safari clipboard sync fallbacks in the web viewer.
- **Windows virtual display and Remote Unlock diagnostics**: Detect when the virtual display driver is disabled in status and display creation (#67), report structured Remote Unlock setup failures including unconfigured stopped services (#69), and refresh secure desktop state cleanly after blocking capture reads.
- **Direct Network custom port visibility**: Keep the Direct Network port editor visible while Direct Network is disabled on macOS and Windows so you can configure a custom port before enabling it (#105).
- **Release, packaging, and security hardening**: Remove Arch package UFW hook mutations and pin `esbuild` across release builds (#56), document plain HTTP transport for LAN and VPN Direct Network mode in `SECURITY.md` (#61), and enforce fail-closed macOS Developer ID signing and notarization in release workflows (#62).

## v2.1.0 (2026-12-15)

### Highlights
- **Faster trans-Pacific WAN and Wi-Fi frame pacing**: Aligned Windows and macOS capture cadence with RTT-adaptive playout delay, PeakConstrainedVBR, and congestion pacing for smoother 60 fps browser streaming with zero freezes.
- **Windows Ctrl+Alt+Del (SAS) support**: Added a Ctrl+Alt+Del button in the viewer toolbar backed by the Windows Remote Unlock service (#24, #51).
- **Native file drag-and-drop and Linux Direct Network persistence**: Improved macOS/Windows drop-target handling and native drag injection, plus Linux Direct Network persistence, Wake-on-LAN relay, and XDG Omarchy theme support.
- **Linux system OpenSSL 3 and leaner binaries**: Switched Linux `tailrtc` builds to system OpenSSL 3 with leaner macOS, Windows, and Arch Linux packages.
- **Signed installer sizes**: macOS `.dmg` `540 KB` (`522 KB` `.tar.xz` OTA), Windows `setup.exe` `512 KB`, Arch Linux `.pkg.tar.zst` `258 KB`.

### Fixes
- **macOS self-updater bundle validation**: Resolve symlinks via `realpath` and verify bundle ID and app structure before replacing the installed app (#27), and fix menu bar update click handling (#19).
- **Linux Xwayland startup crash**: Added XKB lock indicator definitions to the Linux virtual keyboard keymap so `fcitx5` and Xwayland no longer crash on host startup (#30).
- **Windows lock screen and display switching**: Respawn the Windows capture thread on secure desktop switches (#33), preserve virtual display refresh rate across mode changes, and keep WebRTC sessions connected during display mode switches (#42).
- **Direct Network adapter ranking**: Prioritize physical LAN interfaces over virtual/host-only adapters on Windows and exclude `198.18.0.0/15` on macOS (#38).
- **Notch-aware Match Screen and display mode sync**: Use usable fullscreen viewport dimensions on notched MacBooks (#40) and prevent stale status refreshes from overwriting applied display modes.
- **Input and wake reliability**: Forward mouse Back/Forward side buttons instead of triggering browser navigation (#25), preserve physical key forwarding with active CJK IMEs (#26), and recover macOS capture cleanly after sleep/wake.
- **Release pipeline hardening**: Pin build tool and action versions and restrict release asset overwrites to drafts (#56).

## v2.0.0 (2026-12-12)

### Highlights
- **Native Linux / Omarchy (Arch Linux & Hyprland) host**: Pure-C11 host packaged as a `~293 KB` Arch `.pkg.tar.zst` with a native Wayland control panel, hardware VA-API (AMD & Intel) and NVENC H.264/HEVC encoding, PipeWire Opus stereo audio, virtual displays, Wayland drag-and-drop and clipboard sync, automatic DPMS display wake and sleep inhibit, Wake-on-LAN (`/api/wake`), and automatic `ufw` `tailscale0` rule setup on package install.
- **Cross-platform file drag-and-drop & clipboard polish**: Seamless file drag-and-drop, file-manager drop targeting, and clipboard sync across macOS, Windows, and Linux.
- **Streaming, TailHTTP & visual polish**: Streaming and latency improvements, TailHTTP static file and bundled web asset optimizations, automatic system and browser language detection across all 9 locales, updated 3D app icons, and mobile touch viewer refinements (one-handed mouse dock hold-and-slide drag, responsive dock scaling, grouped arrow keys, **Maxxing** and **Data Saver** stream modes, and compact WebRTC stats in **Copy for AI** diagnostics).
- **Reliability & updates**: Windows GPU-less VM software capture and H.264 fallback, more reliable automatic Windows Firewall setup across all network profiles, independent per-platform update version tracking, and improved Hub window stability across platforms.

## v1.2.2 (2026-12-10)

### Fixes
- **macOS launch crash fix**: Fixed an Objective-C runtime crash (`SIGABRT`) that could occur when opening or resizing the TailRemote Hub window in `v1.2.1`. Windows binaries are unchanged from the signed `v1.2.1` release.

## v1.2.1 (2026-12-10)

### Highlights
- **Both installers back under 500 KB**: Trimmed binary and packaging overhead across both platforms and added a strict `< 500 KB` CI size gate on every release.
- **Windows hardware encoder sharpness & bitrate control**: Improved NVIDIA NVENC, Intel Quick Sync, and AMD AMF rate control and post-scroll text refinement across 1080p, 1440p, and 4K.
- **High-RTT weak-network recovery**: Improved TailRTC congestion recovery, NACK/RTX pacing, and static-frame refinement on 150-240 ms links.

### Fixes
- **macOS Spaces & Mission Control shortcuts (#14)**: Preserved native CoreGraphics arrow and function key classification flags so `Ctrl+Arrow` switches Spaces and triggers Mission Control reliably from remote browsers.
- **Windows hybrid-GPU Remote Unlock Lock Screen (#16)**: Hardened secure desktop capture with cross-adapter DXGI output fallback and a safe secure-desktop fallback path on hybrid-GPU laptops running in SYSTEM service mode.

## v1.2.0 (2026-12-10)

### Highlights
- **Razor-sharp 1440p60 / 4K60 text clarity & weak-network recovery**: Overhauled TailRTC pacing, congestion recovery, and post-scroll refinement across macOS and Windows. Cuts 1440p60 HEVC full p99 latency by 85% (17.2 ms vs. 113.0 ms), cuts 4K60 HEVC CPU usage by 50%, snaps dense text sharp within half a second of stopping, and keeps high-RTT / lossy links crisp and responsive.
- **Wake-on-LAN & Tailnet relay wake**: Wake sleeping machines on your LAN directly from the macOS/Windows panel, browser viewer, or `tailremote wake` CLI, automatically relaying magic packets through any online peer on the same network.
- **Self-contained Windows `TailOpus` (128 kbps) & `MiniQr`**: Replaced third-party `libopus` and `qrcodegen` with zero-dependency in-tree encoders for cleaner 128 kbps stereo audio and a leaner Windows host.
- **Folder drag-and-drop & instant clipboard transfer**: Drop full folders recursively with independent transfer jobs, live progress queue, and immediate remote clipboard upload.
- **Windows HDR-to-SDR tone-mapping**: Automatically captures Windows HDR desktops in FP16 and tone-maps to BT.709 SDR so colors stay accurate instead of washed out.
- **Chrome-first frameless Connect**: Clicking Connect on macOS or Windows now prioritizes Chrome (`--app` frameless window) for the best WebRTC hardware HEVC experience, falling back cleanly to Edge, Brave, or the system browser.

### Fixes
- **Non-US keyboards & dead keys**: Inject Windows Set-1 hardware scan codes and forward dead keys accurately across international layouts.
- **Windows reliability**: Skip background Tailscale peer discovery in LAN-only mode (#8), fix WGC `FrameArrivedHandler` COM marshaling (#10), accept Tailscale `/subproc` in non-elevated Serve checks (#11), and fix Win10 WGC stalls and cross-GPU readback.
- **Web & mobile viewer**: Click-to-expand top bar, 120s auto-reconnect across host reboots, iPad Safari pinch-zoom and Magic Keyboard cursor fixes, Android Chrome tab-switcher zoom preservation, English-only diagnostic telemetry, and hardened viewer state transitions.
- **macOS virtual displays & viewport scaling**: Retry virtual display activation cleanly and cap ScreenCaptureKit capture size to the viewer's physical display resolution.
- **Release integrity**: Added SLSA build-provenance attestations and pinned all release workflow actions to immutable commit SHAs.

## v1.1.0 (2026-12-08)

### Highlights
- **Both installers under 500 KB**: Offloaded DTLS/SRTP crypto to native OS libraries (`CommonCrypto`/`Security.framework` on macOS, Windows CNG on Windows), trimmed DTLS client code and unused dependencies, bringing both signed installers below 500 KB (macOS notarized `.dmg` 474 KB, Windows EV-signed `setup.exe` 484 KB, `TailRemote.exe` under 1 MB).
- **10-byte binary input protocol**: Replaced JSON on the high-frequency mouse, wheel, and keyboard DataChannel hot path with fixed-size binary frames (-92% payload size).
- **Streamlined zero-JSON CLI**: Removed `--json`, `devices`, and `open` (run `tailremote` with no arguments to open the window). `tailremote status` now expands version, displays, active sessions, and Tailnet peers in one plain-text view, and `tailremote update` upgrades in place.

### Fixes
- **Android Chrome + Retina macOS**: Probe and upgrade HEVC `level-id` so Android Chrome no longer clamps Retina Mac capture down to 922x598.
- **Windows audio**: Auto-reopen WASAPI loopback on `AUDCLNT_E_DEVICE_INVALIDATED` (display wake / resolution switch) and keep web Sound button state in sync.
- **macOS**: Fixed background Tailscale peer refresh flicker in LAN-only Direct Network mode (#8).
- **Windows**: Fixed physical display adapter resolution via CCD on hybrid-GPU laptops (#7).
- **Windows**: Direct-launch the user's default browser via `AssocQueryStringW(ASSOCF_IS_PROTOCOL)` to avoid the Windows 11 "Select an app to open this 'https' link" prompt with Firefox and other non-Chromium browsers.
- **macOS & Windows**: Added a brief grace window on wake / network switch so transient Tailscale blips do not flash disconnect errors.
- **Web**: Stripped dangling `<link rel="modulepreload">` tags from release bundles (eliminating console 404s on load).

## v1.0.2 (2026-12-07)

### Highlights
- **Instant sharp Frame 0 & overhauled congestion control**: 12 Mbps LAN startup with crisp idle keyframes on macOS, 72% lower P95 queue delay, and eliminated 4K semi-idle bitrate starvation.
- **Native image & rich HTML clipboard**: Preserved images and rich HTML across macOS, Windows, and web viewer paste without breaking remote clipboard ownership.
- **One-click "Copy for AI" troubleshooting**: Concise plain-language error cards across macOS, Windows, and web with a sanitized diagnostic bundle referencing `SKILL.md`.

### Fixes
- **macOS & Web**: Fixed >4K Retina codec negotiation so high-DPI displays no longer fall back to 720p.
- **Windows**: Fixed Tailscale Serve 403 errors for non-admin users via Win32 SCM status checks and `net.selfIps`.
- **Windows**: Restored the fullscreen button in Chromium `--app=` standalone windows and replaced raster badges with crisp Direct2D vectors.
- **macOS**: Handled stale `/usr/local/bin/tailscale` wrapper scripts cleanly.

## v1.0.1 (2026-12-07)

### Highlights
- **Lower end-to-end latency**: Decoupled A/V sync, 1 ms Windows capture/pacing, and split hover mouse movement onto an unreliable unordered DataChannel (`PR-SCTP`) to eliminate head-of-line blocking on lossy Wi-Fi.
- **Smarter large-file transfer pacing**: Dynamically throttles HTTP file uploads (`HTTPTransferPacer`) when TailRTC GCC detects congestion during an active desktop session, restoring full speed once clear.
- **Native image & file paste**: Browser `paste` event now handles images (including TIFF) and Finder/Explorer file paste cleanly.

### Fixes
- **Web**: Instant sharp recovery when returning to a backgrounded browser tab or macOS fullscreen Space.
- **macOS**: Fixed bottom-bar updater layout bounce and refreshed `latest.json` before retrying failed updates.

## v1.0.0 (2026-12-06)

### Highlights
- **Custom pure-C WebRTC engine (`TailRTC`)**: Hardware-accelerated HEVC/H.264 video (`VideoToolbox`, NVENC, AMF, QuickSync), Opus audio, congestion control, and data channels with zero `libwebrtc` dependency.
- **Zero-framework native hosts**: Pure AppKit + `Network.framework` (`TailHTTP`) on macOS (signed & notarized `.dmg`), and pure Win32/Direct2D + Winsock2 (`TailHTTP`) on Windows (GlobalSign EV-signed installer).
- **In-session hot display switching & virtual displays**: Native HiDPI virtual displays on headless Macs, 1-click signed virtual display driver on Windows, and seamless display switching without reconnecting.
- **Desktop & touch viewer**: Frameless desktop app window, GPU local cursor and touch dock on phones/tablets, 3-zone drag-and-drop file transfer, and optional Lock Screen / UAC unlock helper.
- **CLI & AI agent ready**: `tailremote` CLI and `SKILL.md`.
