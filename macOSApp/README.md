# macOS · 优幕 1.0.6（开发预览）

先在 Mac 安装 JDK 17、Gradle 8.x、Xcode，执行 `bash build-backend.sh`；打开 `YouMu.xcodeproj`，选择 `YouMuMacOS` scheme。Swift AppKit 宿主通过私有 JSON 进程桥调用 `backend/` 编译的原有 Kotlin 核心，不使用 Windows SWT。构建会复制共享 UI 和后台运行时。需针对当前 CPU 架构构建，分发前完成签名及公证。

完整构建方法、已实现范围与未移植功能见 [Apple 平台移植说明](../appleShared/README.md)。未实际执行 macOS 构建与运行验证。

DLNA 投屏代码及签名、网络权限、真机验收：见 [投屏修复说明](../投屏修复说明.md)。
