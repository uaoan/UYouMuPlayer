<div align="center">

<img src="desktopApp/src/main/resources/youmu-icon.png" width="96" alt="YouMu icon" />

# YouMu (UYouMuPlayer)

**Bring-your-own-source · Cross-platform video player (Android / Windows)**

Install a source, press play — one consistent, lightweight experience on both platforms.

[![Platform](https://img.shields.io/badge/Platform-Android%20%7C%20Windows-blue)](#build--run)
[![Kotlin](https://img.shields.io/badge/Kotlin-2.1.20-7F52FF?logo=kotlin&logoColor=white)](https://kotlinlang.org/)
[![Compose](https://img.shields.io/badge/Compose%20Multiplatform-1.8.0-4285F4)](https://www.jetbrains.com/compose-multiplatform/)
[![Android](https://img.shields.io/badge/Android-8.0%2B%20(API%2026)-3DDC84?logo=android&logoColor=white)](#build--run)

[简体中文](README.md) | **English**

</div>

---

## Overview

YouMu is a video player for **Android** and **Windows**. It **ships with no video content whatsoever**. Instead, it aggregates online resources through user-installable "video sources" (an API manifest + JS rules): install from the online repository with one click, import a local file, or paste a configuration directly. Installed sources take effect immediately, with version checking and update reminders.

The entire UI and player are built with **HTML + CSS + JS**, running inside a native WebView and bridged to a Kotlin core, delivering native-like interaction and motion. Android and Windows share the same frontend pages and the same Kotlin core logic, so the experience is identical on both platforms.

> ⚠️ This project is for learning and technical research only. All video content comes from third-party sources installed by the user. Follow your local laws and regulations, and only access or cache content you are entitled to watch and save. See the [Disclaimer](#disclaimer).

## Screenshots

### Windows Desktop

| Home · Category poster wall | Details · Resume / Favorite / Cache |
| :---: | :---: |
| ![Windows home](screenshots/desktop-home.png) | ![Windows details](screenshots/desktop-detail.png) |

| Player · Episode sidebar | Watch history |
| :---: | :---: |
| ![Windows player](screenshots/desktop-player.png) | ![Windows history](screenshots/desktop-history.png) |

| Settings | Downloads · Local media library |
| :---: | :---: |
| ![Windows settings](screenshots/desktop-settings.png) | ![Windows downloads](screenshots/desktop-downloads.png) |

### Android

| Home | Player | History | Favorites | Settings |
| :---: | :---: | :---: | :---: | :---: |
| ![Android home](screenshots/android-home.jpg) | ![Android player](screenshots/android-player.jpg) | ![Android history](screenshots/android-history.jpg) | ![Android favorites](screenshots/android-favorites.jpg) | ![Android settings](screenshots/android-settings.jpg) |

## Features

### Video Source Management
- **Online repository**: browse available sources from a remote index and install with one click; refresh, retry, and installed-state markers
- **Local / paste install**: import local files or paste a configuration directly
- **Strict install verification**: manifest ID and version must match the index; per-file SHA-256 checks; rejects tampering and silent downgrades
- **Lifecycle management**: enable / disable, edit, drag to reorder, search, multi-select delete, delete all
- **Version updates**: detects differences between installed sources and the repository, prompts to update; reinstall/downgrade only with explicit user confirmation
- **Source accounts**: login support for sources that require it (account panel, slider puzzle captcha, guest registration, logout)

### Browsing & Search
- Category navigation + dynamic filters (region / year / etc., declared by each source)
- Adaptive poster grid: three columns on phones, more equal-width columns on wide screens
- Global search; title details with synopsis, tags, episodes, and multiple playback lines

### Player
- **Gestures**: horizontal swipe to seek, left-side vertical swipe for brightness, right-side for volume
- **Playback speed**: multiple presets + hold-to-speed-up (release to restore)
- Aspect ratio switching, sleep timer, skip intro/outro, screen lock
- Episode and line switching, seek-bar scrubbing preview
- **Resume playback**: per-episode position memory — leave and come back right where you stopped
- **Danmaku**: toggle, styling, Dandanplay matching
- **Multiple playback engines**:
  - Android: WebView (default) / ExoPlayer (Media3, software/hardware decoding switch, HLS)
  - Windows: WebView2 (default) / mpv / EasyPlayer extension engines (bring your own binaries, see build notes)
- **Picture & audio enhancement**: sharpening, Anime4K-lite upscaling (non-AI approximation), Android equalizer / loudness enhancer, color filters (options reflect actual engine capabilities)

### Caching & Downloads
- Download manager: pause / resume / delete tasks, live progress and throughput
- **Play while downloading**: completed contiguous HLS segments are published as a playable event playlist
- Local media library: completed collection management, offline playback, cache path view / open folder
- Android SAF export (completed media files only)

### Casting
- DLNA TV casting with playback control
- Media requiring custom headers is served through a temporary LAN relay restricted to the selected TV's IP (media paths only, session-isolated)

### Data Management
- **History / favorites**: search, edit, drag to reorder, delete one, clear all
- **Backup & restore**: history, favorites, and per-episode progress in a unified JSON backup; local snapshots, file import/export, copy/paste as text, HTTPS import/upload; merge or overwrite modes
- **LAN transfer (YouMu-LAN-2)**: automatic device discovery on the same LAN, manual verification of an 8-digit pairing code, ECDH P-256 + AES-256-GCM encrypted channel; transfer viewing data and copy/migrate cached media, with pausable/resumable/stoppable tasks and live byte/rate display

### Settings
- **Content**: video sources, download manager, data management
- **Playback**: player settings (speed / gestures / decoding / enhancement / sleep timer, etc.), cast control, danmaku settings, hotkey customization (Windows — single keys or chords, extra mouse buttons supported)
- **Appearance**: theme switching
- **Other**: minimize to tray on close (Windows), announcements & update check, about

## Source Code Layout

```
UYouMuPlayer/
├── shared/                  # Kotlin core shared by both platforms (com.umovie.core)
│   └── src/main/kotlin/com/umovie/core/
│       ├── Core.kt / HostApi.kt        # JS ↔ native bridge contract (API-1)
│       ├── ModuleStore.kt              # source repository, install, verification, version policy
│       ├── ModuleRuntime.kt            # source JS rule runtime (Rhino / QuickJS)
│       ├── QuickJsHost.kt / JsCompat.kt# QuickJS backend & JS compatibility rewriting
│       ├── Store.kt                    # history, favorites, progress, settings persistence
│       ├── DownloadCenter.kt           # cache download task center
│       ├── HlsCachePlan.kt / HlsPartialPlaylist.kt  # HLS caching & play-while-downloading
│       ├── LanTransfer.kt / LanWire.kt / LanFlow.kt # encrypted LAN transfer
│       ├── LanCachePolicy.kt           # cache copy/migrate safety policy
│       ├── CastRelay.kt / CastRoutes.kt / DlnaController.kt  # casting & relay
│       ├── Danmaku.kt                  # danmaku fetching & matching
│       ├── ProxyServer.kt / Http.kt    # local media proxy & OkHttp networking
│       ├── AppTransfer.kt              # announcements, update check, backup transfer
│       ├── HgPackage.kt / HgCrypto.kt  # experimental HG protocol adapter
│       └── VersionPolicy.kt / ModuleFilePolicy.kt   # version & file verification policies
├── ui/                      # frontend shared by both platforms (HTML + CSS + JS)
│   ├── index.html / app.css            # page skeleton & all styles
│   ├── core.js                         # bridge wrapper, shared state
│   ├── pages.js                        # home / search / details / history / favorites / settings
│   ├── player.js                       # HTML player (gestures, speed, episodes, danmaku…)
│   ├── cast.js / lan-transfer.js       # casting & LAN transfer UI
│   ├── data-app.js                     # data management (backup / import / export)
│   ├── anime4k.js / hls.min.js         # picture enhancement & HLS playback
│   └── easy-adapter.js                 # EasyPlayer engine adapter
├── androidApp/              # Android shell (Jetpack Compose + WebView)
│   └── src/main/java/com/umovie/app/
│       ├── MainActivity.kt             # Compose host & WebView bridge
│       ├── NativePlayback.kt           # ExoPlayer / Media3 native playback
│       ├── CacheService.kt             # foreground download service
│       └── CacheDocuments.kt           # SAF cache file export
├── desktopApp/              # Windows shell (Compose Desktop + SWT WebView2)
│   └── src/main/kotlin/com/umovie/desktop/
│       ├── Main.kt                     # window, tray, single instance
│       ├── DesktopBridge.kt            # WebView2 bridge
│       ├── MpvPlayback.kt              # mpv JSON IPC extension engine
│       ├── ModuleTest.kt               # headless module-engine self-test
│       └── SourceAudit.kt              # manual source diagnostic task
├── screenshots/             # README screenshots
└── tests/                   # JS / Kotlin / browser regression test records
```

**Architecture note**: the frontend never touches the network or disk directly. Everything goes through the `HostApi` bridge into the Kotlin core (OkHttp requests, source rule execution, persistence, downloads, encrypted transfer), keeping behavior identical across platforms with a clear security boundary.

## Build & Run

### Requirements

| Dependency | Version |
| --- | --- |
| JDK | 17 |
| Gradle | 8.11+ (tested with 8.14) |
| Android SDK | compileSdk 35 / minSdk 26 |
| Kotlin / Compose | 2.1.20 / 1.8.0 |
| Windows runtime | WebView2 Runtime (preinstalled on most Win10/11) |

### Common commands

```powershell
# Run the desktop app in debug mode
gradle :desktopApp:run

# Android release APK (signing config required, see below)
gradle :androidApp:assembleRelease

# Windows EXE installer (setup wizard + desktop shortcut + Start menu)
gradle :desktopApp:packageExe

# Module-engine self-test
gradle :desktopApp:moduleTest
```

### Android signing

Signing credentials are not committed. Create `keystore.properties` in the repository root (excluded by `.gitignore`):

```properties
storeFile=release.keystore
storePassword=your-password
keyAlias=your-alias
keyPassword=your-password
```

Without this file the release build is unsigned; everything else still works.

### Windows extension engines

The default WebView2 engine works out of the box. For mpv / EasyPlayer you must provide **legal, complete** distribution components and licenses yourself, place them under `desktopApp/bundled-resources/windows-x64/engines/` (see the README there), then build with:

```powershell
gradle :desktopApp:packageExe -PrequireBundledEngines=true
```

## Source Protocol

- Standard sources follow the **API-1 contract**: `manifest.json` (metadata / categories / version) + `main.js` (CommonJS rules exporting catalog, search, detail, and playback-resolution methods), executed by Rhino with a QuickJS fallback.
- Experimental basic HG protocol adaptation (`HgPackage.kt`) — **not a full port**; only trusted, structurally valid packages are accepted.
- Repository indexes and files are fetched over HTTPS and verified. Only install sources you trust.

## Support the Project

YouMu is free and open source, developed and maintained in spare time. If you find it useful, consider buying the author a coffee ☕ — your support keeps the updates coming.

| WeChat Pay | Alipay |
| :---: | :---: |
| ![WeChat donation QR](screenshots/donate-wechat.png) | ![Alipay donation QR](screenshots/donate-alipay.jpg) |

- Donations are **entirely voluntary** and unlock nothing — every user gets the same full experience.
- After scanning, verify the payee nickname (WeChat: 七桐(\*俭), Alipay: 世浅(\*俭)) to make sure the QR code has not been replaced by an impostor.
- Beyond donating, filing issues, contributing code, improving docs, or simply giving the project a ⭐ Star are all wonderful ways to support it.

## Disclaimer

- This project is an open-source player shell and source-loading framework. It **does not store, provide, or distribute any video content**; all content comes from third-party sources installed by the user.
- Posters, frames, and any watermarks/ads visible inside the screenshots originate from third-party sources, are unrelated to this project, and do not represent its views.
- Users must comply with local laws and copyright requirements, and only access, cache, or transfer content they are entitled to use. This project provides no DRM or paywall circumvention.
- Any disputes or liabilities arising from the use of third-party sources are the sole responsibility of the user.

## License

No open-source license has been selected yet. Please add a `LICENSE` file before the first public release.