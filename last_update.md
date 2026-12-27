# Last Update — Adopsi upstream v2.3.2 + v2.4.0 (Windows + web/iOS)

Tanggal: 2026-12-22
Branch: `adopt-upstream-v2.4.0` (dari `main` @ `5fa9873` / v2.3.0-beta5)
Sumber: [LewisOrton/tailremote](https://github.com/LewisOrton/tailremote) releases v2.3.1, v2.3.2, v2.4.0
Scope fork: **Windows + web/iOS saja** (macOS/Linux tidak diadopsi/di-ship)

## Ringkasan

Sebanyak 47 commit cherry-pick selektif dari upstream v2.3.2 (Windows hotfix) dan v2.4.0,
diadaptasi ke struktur fork (API parameter-passing, bukan refactor HostState upstream;
update feed, beta label, dan iOS native viewer fork dipertahankan). Detail per fitur ada
di section `## v2.4.0` pada `CHANGELOG.md`.

## Yang diadopsi

### Windows host
- Remote cursor tetap terlihat pada keadaan touch-suppressed / tanpa mouse fisik / Session 0.
- WGC init di-guard SEH trampoline (`SehGuard.c`) dengan fallback DXGI — mencegah crash `0xc0000409` di service SYSTEM.
- Direct2D software render fallback untuk panel kosong/putih.
- Tray/software-bridge PID suppression dengan cooldown expiry 60 detik (+ `isSoftwareBridgePidSuppressed`).
- Updater drain, installer COM/SYSTEM launch, display-mode locking (`displayModeMutex` di-thread lewat `registerCommonRoutes`), software NV12 sample/buffer reuse (`acquireSoftwareInput`).
- `GET /api/peers` kini boleh untuk viewer Tailscale remote yang terautentikasi (updater check tetap lokal-saja).
- mDNS `_tailremote._tcp` advertiser baru (`windows/host/mdns/DirectMdns.*`): mode Direct Network dan mode Tailscale Serve (TXT `url` HTTPS), lifecycle disinkron `syncMdnsLocked` mengikuti perubahan authority tailnet & config Direct.
- Direct Network default ON bila Tailscale tidak terinstall dan preferensi belum pernah disimpan (`parseDirectConfig` + `isTailscaleInstalled`, mengikuti path `Program Files\Tailscale\tailscale.exe` fork).
- Cookie auth Direct Network persisten (Max-Age).
- Nama peer Tailscale yang di-rename kini ditampilkan apa adanya (`resolvePeerDisplayName` + helpers sanitasi DNS).
- Fix wraparound tick 32-bit di updater (`GetTickCount64` elapsed).

### Web / iOS viewer
- H.265 otomatis di iOS/iPadOS WebKit + insert `fmtp level-id` untuk offer Safari + fallback probe supported-only/bare.
- Presentation watchdog dua tahap untuk video stall (rebind stream + keyframe, lalu reconnect).
- Gestur sentuh mode Direct ala map: pan dengan momentum/inertia, rubber-band overscroll bounce, thumb-zoom satu tangan (tap-and-drag vertikal) dengan tap click tertunda melewati zoom window 150 ms (`commitTap`/`flushPendingTap`), pointer acceleration berbasis kecepatan, click pulse diperketat 45 ms, PWA shell lebih cepat tampil.
- Folder drop gagal bersih saat read error (tidak lagi melaporkan sukses parsial).
- Posisi scroll 1:1 dipertahankan saat panel display di-refresh; skala touch cursor pulih setelah tap.
- Offer resolution limits di-refresh saat preferensi berubah; error ke user disanitasi (hash, status code, `0x...` dibuang/di-lokalisasi).
- Keyboard dismissal Android, kurva wheel, dan cap ukuran offer diperbaiki.

### TailRTC
- TX slab 2048 slot + defer recovery keyframe saat backpressure.
- Threshold impairment jalur LAN dinaikkan (queueing 35 ms, loss 2%, jendela impairment 3 dtk, NACK >= 4); clean-path memakai `min_rtt` dengan threshold fork 40 ms; burst pacer non-overuse dipertahankan dari fix fork beta3.
- Hover settle retransmit di-pace melewati 60 Hz.
- Fix SDP: candidate di section video memakai `answer_port` (fallback 9), bukan `local_port` mentah.
- Fix leak SCTP di `tailrtc_handle_offer`: state SCTP lama di-destroy sebelum dibuat ulang dan pada jalur gagal DTLS/answer-gen.
- Plafon payload audio Opus diseragamkan 1200 byte (`TAILRTC_AUDIO_MAX_PAYLOAD`) di tailrtc + buffer Loopback Windows (dulu 480).

## Adaptasi khusus fork (tidak cherry-pick mentah)

- `4cbf3da` sebagian besar **tidak** diadopsi (bergantung refactor HostState + jalur warna HDR10); hanya fix tick-wraparound yang diport.
- `8b6502f` (dedup helper STUN/DTLS) sempat diadopsi lalu **di-revert** (`fe53e78`) karena mengasumsikan state multi-pending-peer ICE upstream (`pending_peers`, `dtls_rx_seen`) yang fork tidak punya; hanya fix SDP port + SCTP leak yang diport manual.
- `052982e` (`/api/peers`) diimplementasikan sebagai penghapusan guard lokal di struktur fork, tanpa refactor HostState.
- mDNS diintegrasikan manual ke lifecycle `serve()`/`applyDirectConfigLocked` fork; `displayModeMutex` di-thread sebagai parameter baru `registerCommonRoutes`.
- `acquireSoftwareInput` diport ke `Encoder.cpp` terkonsolidasi fork (fork tidak punya `EncoderFrame.cpp`).
- Defer-tap diport ke `input.js` terkonsolidasi fork (tanpa modul `input-soft-keyboard.js` dan fitur swap Ctrl/Cmd upstream).
- Test fork diselaraskan ke perilaku/spelling upstream baru (`mouseGain` berbasis kecepatan, pinch lock-relative, pulse 45 ms, semantik slack keyboard zoom, stub `commitTap`/`addEventListener` harness, cooldown assertion baru), dan skenario test H.265 Main10 dihapus (runtime fork tidak mendukung HDR10/Main10).

## Yang sengaja tidak diadopsi

- Migrasi protokol DataChannel ke binary penuh (breaking compatibility viewer lama; hot-path input fork sudah binary).
- Refactor besar web hot-path (`f9267dd`) dan sentralisasi state HostState upstream (fondasi `052982e`/`4cbf3da`).
- HDR10 / wide-gamut (Display P3, BT.2020), 120 Hz virtual display macOS, paket Linux `.deb`/Wayland portal/VA-API fixes, OTA `.tar.xz` macOS.
- Penghapusan unit test mock upstream (`aa8e9d9`) — test fork dipertahankan.
- Meta Smart App Banner iOS upstream (app-id aplikasi upstream, bukan IPA fork).
- Test baru upstream yang harness-nya tidak kompatibel dengan struktur fork: `test_peers_auth` (HostState), live DNS-SD publish/resolve mDNS, smoke check desktop untuk defer-tap di file `web_desktop_checks.py` yang fork hapus, dan contract test audio `session/audio.c`.

## Verifikasi

Semua dijalankan lokal sebelum rilis:

- Build Windows MSVC (Ninja, `TAILREMOTE_BUILD_TESTS=ON`): sukses penuh termasuk `TailRemote.exe`, panel, installer, CLI, dan semua test.
- `ctest` Windows: **20/20 lulus** (termasuk `test_direct_network`, `test_wgc_seh`, `test_software_fallback` yang diperbarui).
- TailRTC standalone (`TAILRTC_BUILD_TESTS=ON`): **8/8 lulus**.
- Node test web (`node --test tests/*.test.mjs`): **175/175 lulus**.
- `py_compile` untuk smoke test python yang diubah: OK.

Belum diverifikasi: e2e browser smoke berbasis CDP (`tests/web_smoke.py`) dan uji device nyata
(iOS Safari H.265/watchdog, Remote Unlock Windows 10 mode SYSTEM, mDNS resolve antar-device).
Sebaiknya dicek manual sebelum mengumumkan rilis ke pengguna.

## Follow-up 2026-12-23 — versi IPA iOS diselaraskan ke 2.4.0

`MARKETING_VERSION` di `ios/project.yml` masih `2.3.0` saat rilis v2.4.0 terbit, sehingga app iOS
membandingkan versi bundle 2.3.0 dengan `latest.json` 2.4.0 dan terus meminta update, sementara
IPA di release juga bernama/berversi 2.3.0 (loop). Diperbaiki dengan bump `MARKETING_VERSION`
ke `2.4.0`, rebuild IPA via workflow iOS, dan mengganti aset IPA di GitHub Release v2.4.0
(`TailRemote-2.3.0-unsigned.ipa` → `TailRemote-2.4.0-unsigned.ipa`). Isi native app tidak berubah.

## Adopsi upstream v2.5.0 + v2.5.1 (2026-12-27)

Branch `adopt-upstream-v2.5.1` dari `main` @ `3125b4b`. Cherry-pick selektif ~35 commit upstream
v2.5.0/v2.5.1 untuk Windows + web/iOS + TailRTC, diadaptasi ke struktur fork. Detail fitur ada di
section `## v2.5.1` pada `CHANGELOG.md`. `MARKETING_VERSION` iOS langsung dibump ke `2.5.1`
agar tidak mengulang loop update v2.4.0.

Tidak diadopsi (defer/skip): HDR10 otomatis, pen/binary focus frames, migrasi binary DataChannel
penuh, refactor modul BWE upstream, refactor HostState/web hot-path, mDNS `deviceId`, rework
Android inputmode proxy, UI Get Tailscale di panel, packaging BCJ2/Zopfli, cleanup yang
bergantung PeerCache, penghapusan test upstream, dan semua perubahan macOS/Linux.

Verifikasi lokal: build Windows MSVC penuh sukses; ctest Windows 22/22; TailRTC standalone 8/8;
node test web 198/198 (termasuk clipboard-read, datachannel-recovery e2e dengan Chrome lokal).

## Rilis

- Merge branch ini ke `main`, push, lalu tag **`v2.4.0`** di `main` dan push tag.
- Workflow `build-windows.yml` (trigger tag `v*`) membangun paket unsigned Windows,
  men-generate `latest.json`, dan mem-publish GitHub Release dengan catatan dari section
  `## v2.4.0` di `CHANGELOG.md` (via `scripts/extract-changelog.py`).
- Workflow `ios.yml` (trigger tag `v*`) membangun IPA unsigned dan meng-upload-nya ke release yang sama.
