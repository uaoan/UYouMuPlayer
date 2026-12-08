# iOS / iPadOS · 优幕 1.0.6（开发预览）

打开 `YouMu.xcodeproj`，选择 `YouMuIOS` scheme，使用 iOS 16+ 模拟器或签名后的真机。依赖 ZIPFoundation（SPM），共享 UI 在构建时复制。Swift 原生入口：`Sources/AppDelegate.swift`；原生业务接口：`NativeCore.swift`；规则执行：`RuleEngine.swift`；媒体与静态资源 HTTP 服务：`LocalHTTP.swift`。

完整构建方法、已实现范围与未移植功能见 [Apple 平台移植说明](../appleShared/README.md)。本工程尚未使用 Xcode 实际编译及真机测试，不是全部功能已完成的版本。

DLNA 投屏代码及签名、网络权限、真机验收：见 [投屏修复说明](../投屏修复说明.md)。
