![UYouMuPlayer Icon](desktopApp/src/main/resources/youmu-icon.png)
# UYouMuPlayer

**Free Source · Cross-platform Media Player (Android / Windows)**

Install sources and start watching, a consistent lightweight viewing experience across both platforms.

[![Platform](https://img.shields.io/badge/Platform-Android%20%7C%20Windows-blue)](#Build-and-Run)
[![Kotlin](https://img.shields.io/badge/Kotlin-2.1.20-7F52FF?logo=kotlin&logoColor=white)](https://kotlinlang.org/)
[![Compose](https://img.shields.io/badge/Compose%20Multiplatform-1.8.0-4285F4)](https://www.jetbrains.com/compose-multiplatform/)
[![Android](https://img.shields.io/badge/Android-8.0%2B%20(API%2026)-3DDC84?logo=android&logoColor=white)](#Build-and-Run)

[简体中文](README.md) | **English**

---

## Introduction

UYouMuPlayer is a cross-platform media player for **Android** and **Windows**. It does **not** embed or provide any media content itself. Instead, it aggregates online resources through freely installable "video sources" (API interfaces + JS rules). Sources can be installed with one click from online repositories, imported from local files, or entered directly in the editor. Installed sources take effect immediately, with support for source version detection and update reminders.

The entire interface and player are implemented in **HTML + CSS + JS**, running inside a native WebView and bridged to the Kotlin native layer to deliver near-native interactions and animations. Android and Windows share the same frontend pages and the same core Kotlin logic, ensuring a fully consistent experience on both platforms.

> 
> ⚠️ This project is for learning and technical research only. All media content comes from third-party video sources installed by the user. Please comply with local laws and regulations, and only access and cache content that you have the right to view and save. See the [Disclaimer](#Disclaimer) for details.

## Sponsorship and Donation

UYouMuPlayer is an open-source project maintained by an individual. It is permanently free and contains no paid features. If you find it helpful, you may scan the code to buy the developer a coffee. Donations are completely voluntary; they do not unlock features or affect functionality in any way. All proceeds will go toward ongoing application development and server maintenance.

  ![WeChat Payment QR Code](ui/wechat-pay.png)
    
  ![Alipay QR Code](ui/alipay-pay.jpg)

## Interface Preview

### Windows Desktop

| Home Page · Category Poster Wall | Media Details · Resume / Favorite / Cache |
| --- | --- |
| ![Windows Home](images/windows/01.png) | ![Windows Details](images/windows/03.png) |

| Player · Sidebar Episode Selection | Playback History |
| --- | --- |
| ![Windows Player](images/windows/04.png) | ![Windows Playback History](images/windows/05.png) |

| Search Center | Application Settings |
| --- | --- |
| ![Windows Search](images/windows/02.png) | ![Windows Settings](images/windows/07.png) |

| Watch Together |
| --- |
| ![Windows Watch Together](images/windows/06.png) |

### Android Mobile

| Home Page | Playback Page | Playback History | Search | Settings | Details | Download Center |
| --- | --- | --- | --- | --- | --- | --- |
| ![Android Home](images/android/01.jpg) | ![Android Playback](images/android/04.jpg) | ![Android History](images/android/05.jpg) | ![Android Search](images/android/02.jpg) | ![Android Settings](images/android/07.jpg) | ![Android Details](images/android/03.jpg) | ![Android Download Center](images/android/06.jpg) |

## Features

### Video Source Management

- **Online Repository Installation**: Browse available sources from remote indexes and install them with one click. Supports refresh, retry, and installed status marking.
- **Local / Editor Installation**: Import local files or paste configurations directly for installation.
- **Strict Installation Validation**: Manifest ID, index ID, and version must match. Every file is verified with SHA-256 checksums to reject tampering and silent downgrades.
- **Source Lifecycle Management**: Enable / disable, edit, drag to reorder, search, multi-select delete, and bulk delete.
- **Version Updates**: Automatically detect version differences between installed sources and the repository and prompt for updates. Sources can be reinstalled from the index after explicit user confirmation.
- **Source Account Login**: Support sources requiring login (account panel, slider captcha, guest registration, logout).

### Browsing and Search

- Category navigation + category filters (source / region / year, etc., dynamically generated from filters declared by the source).
- Adaptive poster grid: three columns on mobile, with additional equal-width columns automatically added on wide screens.
- Global search and media details (summary, tags, episodes, multiple playback routes).

### Player

- **Gesture Controls**: Swipe left or right to adjust progress, swipe up or down on the left side to adjust brightness, swipe up or down on the right side to adjust volume.
- **Playback Speed**: Multiple speed presets plus temporary speed boost on long press (resets on release).
- Aspect ratio switching, sleep timer, skip opening and ending credits, screen lock.
- Episode selection and playback route switching, progress bar preview on drag.
- **Playback Resume**: Record playback position for each episode and resume where you left off.
- **Danmaku**: Toggle, style adjustment, DanDanPlay matching.
- **Multiple Playback Engines**:
  - Android: WebView (default) / ExoPlayer (Media3, supports software / hardware decoding switching and HLS).
  - Windows: WebView2 (default) / mpv / EasyPlayer extension engines (you must prepare the distribution binaries yourself; see build instructions).
- **Image Enhancement**: Sharpening, Anime4K-lite super-resolution (non-AI approximation algorithm), Android equalizer / loudness enhancement, color filters (available capabilities depend on the engine).

### Caching and Download

- Download management: pause / resume / cancel tasks, real-time progress and speed display.
- **Play While Downloading**: Completed continuous HLS segments are immediately exposed as a playable playlist.
- Local Media Library: manage completed collections, offline playback, view / open cache directories.
- Android SAF file export (only exposes completed media files).

### Casting

- DLNA TV casting and casting control.
- Media requiring custom headers can be accessed via a temporary local network relay restricted to the TV IP (media path only, isolated sessions).

### Data Management

- **Playback History / Favorites**: search, edit, drag to reorder, delete individual entries, clear all.
- **Backup and Restore**: unified JSON backup for history, favorites, and per-episode progress. Supports local snapshots, file import and export, text copy and paste, HTTPS import / upload, with merge or overwrite modes.
- **LAN Transfer (YouMu-LAN-2)**: automatic device discovery on the same local network, manual verification with an 8-digit pairing code, ECDH P-256 + AES-256-GCM encrypted channel. Supports transferring viewing data and copying / migrating caches. Tasks can be paused, resumed, or stopped with real-time byte count and transfer speed.

### Settings Center

- **Content**: video sources, download management, data management.
- **Playback**: playback settings (speed / gestures / decoding / image enhancement / sleep timer, etc.), casting control, danmaku settings, shortcut settings (Windows, custom single keys or combinations, supporting mouse side buttons).
- **Appearance**: theme switching.
- **Others**: minimize to tray on close (Windows), announcements and version checks, about page.

## Source Code Structure

```
UYouMuPlayer/
├── shared/                  # Shared Kotlin core for both platforms (com.umovie.core)
│   └── src/main/kotlin/com/umovie/core/
│       ├── Core.kt / HostApi.kt        # JS ↔ native bridge contract (API-1)
│       ├── ModuleStore.kt              # Video source repository, installation, validation, version policy
│       ├── ModuleRuntime.kt            # Source JS rule runtime (Rhino / QuickJS)
│       ├── QuickJsHost.kt / JsCompat.kt# QuickJS backend and JS compatibility rewrites
│       ├── Store.kt                    # Persistence for history, favorites, progress, settings
│       ├── DownloadCenter.kt           # Cache and download task center
│       ├── HlsCachePlan.kt / HlsPartialPlaylist.kt  # HLS caching and play-while-downloading
│       ├── LanTransfer.kt / LanWire.kt / LanFlow.kt # Encrypted LAN transfer
│       ├── LanCachePolicy.kt           # Security policy for cache copy / migration
│       ├── CastRelay.kt / CastRoutes.kt / DlnaController.kt  # Casting and relay
│       ├── Danmaku.kt                  # Danmaku retrieval and matching
│       ├── ProxyServer.kt / Http.kt    # Local media proxy and OkHttp network layer
│       ├── AppTransfer.kt              # Announcements, version checks, backup transfer
│       ├── HgPackage.kt / HgCrypto.kt  # Experimental HG protocol adaptation
│       └── VersionPolicy.kt / ModuleFilePolicy.kt   # Version and file validation policy
├── ui/                      # Shared frontend for both platforms (HTML + CSS + JS)
│   ├── index.html / app.css            # Page skeleton and all styles
│   ├── core.js                         # Bridge wrapper and global state
│   ├── pages.js                        # Home / search / details / history / favorites / settings pages
│   ├── player.js                       # HTML player (gestures, speed, episodes, danmaku…)
│   ├── cast.js / lan-transfer.js       # Casting and LAN transfer UI
│   ├── data-app.js                     # Data management (backup / import export)
│   ├── anime4k.js / hls.min.js         # Image enhancement and HLS playback
│   └── easy-adapter.js                 # EasyPlayer engine adaptation
├── androidApp/              # Android shell (Jetpack Compose + WebView)
│   └── src/main/java/com/umovie/app/
│       ├── MainActivity.kt             # Compose host and WebView bridge
│       ├── NativePlayback.kt           # ExoPlayer / Media3 native playback
│       ├── CacheService.kt             # Foreground download service
│       └── CacheDocuments.kt           # SAF cache file export
├── desktopApp/              # Windows shell (Compose Desktop + SWT WebView2)
│   └── src/main/kotlin/com/umovie/desktop/
│       ├── Main.kt                     # Window, tray, single instance
│       ├── DesktopBridge.kt            # WebView2 bridge
│       ├── MpvPlayback.kt              # mpv JSON IPC extension engine
│       ├── ModuleTest.kt               # Headless module engine self-test
│       └── SourceAudit.kt              # Manual source diagnosis tasks
├── screenshots/             # README screenshots
└── tests/                   # JS / Kotlin / browser regression test records
```

**Architecture Notes**: Frontend pages do not access the network or disk directly. All operations go through the `HostApi` bridge to the Kotlin core (OkHttp requests, source rule execution, data persistence, downloads, encrypted transfers). This ensures consistent behavior on both platforms and a clear security boundary.

## Build and Run

### Environment Requirements

| Dependency | Version |
| --- | --- |
| JDK | 17 |
| Gradle | 8.11+ (tested with 8.14) |
| Android SDK | compileSdk 35 / minSdk 26 |
| Kotlin / Compose | 2.1.20 / 1.8.0 |
| Windows Runtime | WebView2 Runtime (usually included with Win10 / Win11) |

### Common Commands

```
# Run desktop app for debugging
gradle :desktopApp:run

# Build Android release package (signature configuration required, see below)
gradle :androidApp:assembleRelease

# Build Windows EXE installer (setup wizard + desktop shortcut + start menu entry)
gradle :desktopApp:packageExe

# Run module engine self-test
gradle :desktopApp:moduleTest
```

### Android Signing

Signing information is not committed to the repository. Create `keystore.properties` in the repository root (excluded by `.gitignore`):

```
storeFile=release.keystore
storePassword=your-password
keyAlias=your-alias
keyPassword=your-password
```

If this file is missing, the release build will remain unsigned, and all other functionality remains unaffected.

### Windows Extension Engines

The default WebView2 engine works out of the box. For mpv / EasyPlayer engines, you must provide legitimate, complete distribution binaries and licenses yourself and place them under `desktopApp/bundled-resources/windows-x64/engines/` (see the README inside that folder). Then run:

```
gradle :desktopApp:packageExe -PrequireBundledEngines=true
```

## Video Source Protocol

- Standard sources follow the **API-1 contract**: `manifest.json` (metadata / categories / version) + `main.js` (CommonJS rules exporting methods for categories, catalogs, search, details, playback parsing, etc.). Execution uses Rhino, with a fallback to QuickJS on failure.
- Experimental basic support for the HG protocol (`HgPackage.kt`). This is **not a full port** and only accepts trusted, well-formed packages.
- Source repository indexes and files are downloaded over HTTPS and validated. Only install video sources from trusted providers.

## Disclaimer

- This project is an open-source player shell and source loading framework. It **does not store, provide, or distribute any media content**. All content comes from third-party sources installed by the user.
- Media posters, footage, and any watermarks or advertisements visible in screenshots originate from third-party sources and are unrelated to this project and do not represent its stance.
- Users must comply with local laws and copyright requirements and only access, cache, and transfer content that they are authorized to use. This project does not provide any DRM or payment circumvention mechanisms.
- Any disputes or liabilities arising from the use of third-party sources are the sole responsibility of the user.

## License

This project has not yet been assigned an open-source license. Please add a `LICENSE` file before official release.