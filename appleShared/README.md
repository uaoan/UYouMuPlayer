# 优幕 1.0.7 Apple 平台移植工程（开发预览）

本目录与 `iosApp/`、`macOSApp/` 组成真实 Swift 原生工程，不是 Android APK/Windows EXE 的封装。Android、Windows 继续使用根项目原有 Gradle 模块；苹果端不加入根 Gradle 构建图，避免破坏原有构建。

- `Sources/WebHost.swift`：WKWebView、主框架同源校验、原有 JSON 消息桥和启动/崩溃恢复。
- `Sources/BridgeTypes.swift`、`Sources/FileActions.swift`：JSON 协议及真实文件导入/导出。
- `prepare-ui.py`：在构建时复制根 `ui/` 的真实界面资源并仅对苹果平台适配 CSS、播放引擎及显示文本；不改 Android/Windows 的界面脚本。要求 Python 3。
- `generate-projects.py`：可选维护脚本（需要 Pillow），用于重新生成已经提交的 Xcode 工程及图标；一般构建无需运行它。

## 构建

在 macOS 安装 Xcode（建议 16 或更新版本），完成 Xcode 首次启动及平台组件安装。iOS 目标最低 iOS/iPadOS 16，macOS 目标最低 12。打开 `iosApp/YouMu.xcodeproj` 或 `macOSApp/YouMu.xcodeproj`，选择对应 scheme；真机需配置自己的 Signing Team。工程不包含签名证书和安装包。

- iOS：Swift Package Manager 会获取锁定的 ZIPFoundation 0.9.19；可尝试 `xcodebuild -project iosApp/YouMu.xcodeproj -scheme YouMuIOS -sdk iphonesimulator CODE_SIGNING_ALLOWED=NO build`。
- macOS：先安装 JDK 17 和 Gradle 8.x，运行 `bash macOSApp/build-backend.sh`，再打开 Xcode，或执行 `xcodebuild -project macOSApp/YouMu.xcodeproj -scheme YouMuMacOS build`。后台构建生成的 JRE/依赖与当前 Mac CPU 架构相关。分发前需完成嵌套 JVM 签名、公证等工作；没有打包现成 JVM。

## 重要：当前不是全功能 1:1 完成版

现有 Android/Windows 的完整 Kotlin 核心和 UI 保留。macOS 用 AppKit + WKWebView + 私有标准输入输出 JSON 通道调用原 JVM 核心；iOS 使用 UIKit + WKWebView + JavaScriptCore + Foundation/URLSession + Network 的新原生实现。两端均复用真实的主题、首页、筛选、缓存界面、弹幕及播放器界面，而不是重画一套。iOS 不加载 JVM，不使用 Windows 或 Android 的原生 API。

| 功能 | iOS 实现范围 | macOS 实现范围 |
|---|---|---|
| 真实首页、筛选、展开、骨架、首页缓存、主题 | 共享 UI + Swift 存储接口 | 共享 UI + 原 Core |
| 导入视频源 ZIP、文件夹、文件、导出 | UIDocumentPicker + ZIPFoundation | NSOpenPanel/NSSavePanel + 原 Core |
| 视频源列表、手工安装/编辑、普通 API-1 同步 JS 规则、分类/搜索/详情/账户/解析 | JavaScriptCore 和部分 host API，兼容性未验证 | 原 Core，含规则运行时；需实际验证 QuickJS/Rhino/JDK |
| 网络视频播放、普通 HLS 在线代理 | WKWebView 与 Swift HTTP 媒体代理；未验证全部媒体类型 | WKWebView + 原 Core 媒体代理 |
| 观看历史、收藏、进度、主题布局、备份 | Swift JSON 持久化及导入导出；完整格式兼容待测 | 原 Core |
| 下载任务、进度、合并合集、完整本地优先播放、下载更多 | 普通 MP4 下载与本地 Range 服务，复用 UI；恢复下载可能从头开始 | 原 Core |
| 视频源自带弹幕 | 移植查询、数据归一化，复用共享 UI | 原 Core |
| HLS/加密媒体离线缓存、边下边播、系统持续后台下载 | 未完成 | 原 Core 路径保留，未实测 |
| 内置分类频道、在线规则索引/安装/更新 | 已补充 Swift HTTP 与数据转换实现；真实接口和 Xcode 编译待验证 | 原 Core |
| 直播源管理、直播清单与公告 | 已补充直播源 CRUD、ZIP 导入导出、HTTP 清单及公告接口；待真机验证 | 原 Core |
| LogVar | 尚未移植 | 原 Core；本地 Node 依赖需要专门适配 macOS，未完成 |
| DLNA 投屏 | Swift SSDP、SOAP、普通视频和已完成 MP4 本地投屏中转；未实机验证 | Swift SSDP + 原 Core 设备控制及中转；未实机验证 |
| LAN 传输、一起看 | 未移植原生协议 | 原 Core 入口已接入，互操作待测 |
| 本地文件迁移、外部下载目录 | 未完成；iOS 默认应用沙盒 | 文件夹选择已接通，Core 的本地迁移仍为 Windows 专属 |
| 全屏、鼠标、拖拽、缩放、文件选择 | UIKit/系统文件选择器；无 Android 系统返回手势 | AppKit 系统窗口，非 Windows 自定义标题栏 |
| ExoPlayer、专用 DRM/解码、系统音量、后台画中画 | 未移植 ExoPlayer/AVPlayer 专用播放器，使用 WebKit；系统音量用音量键；后台画中画未完整接通 | WKWebView，不是 WebView2；自定义 PiP 与本地托盘能力未完成 |

UI 中某些未移植功能仍保留入口（用于后续接通）；不保证其可用，不返回伪造成功结果。脚本执行、网络代理、媒体格式、文件权限、数据导入和长时间运行均需要安全审计及真机验证。只安装可信的视频源规则。HTTP 规则兼容需要 ATS 放行；上架前应收窄网络权限，并检查 Apple 对下载/执行动态代码及版权内容的审核要求。

## 验证范围

Linux 环境已执行 Swift 前端语法检查、Info.plist / project.pbxproj 格式检查、Foundation-only macOS 私有进程桥类型检查、共享 JS 语法检查和 Chromium 模拟界面测试；没有 Apple SDK、Xcode 或 iOS/macOS 真机。没有完成原生编译、链接、签名、运行或四端端到端测试。源文件及测试不是已验证可发布安装包。

验收：Xcode 编译两个目标；安装实际测试源验证首页/筛选/验证码/搜索/详情/播放器；缓存普通 MP4 后断网播放；检验源文件批量导入、历史/备份、弹幕、旋转和窗口调整；补齐缺失协议后与 Android/Windows 互测。

## DLNA 投屏（v7 修复）

详见 [投屏修复及签名说明](../投屏修复说明.md)。iOS 真机自动搜索需要 Apple 授权的 multicast entitlement 和本地网络授权；macOS 不需要该组播 entitlement，但需要本地网络授权和可达网络。
