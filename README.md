<div align="center">

<img src="desktopApp/src/main/resources/youmu-icon.png" width="96" alt="优幕图标" />

# 优幕 UYouMuPlayer

**自由源 · 跨平台影视播放器（Android / Windows）**

装源即看，双端一致的轻量观影体验。

[![Platform](https://img.shields.io/badge/平台-Android%20%7C%20Windows-blue)](#构建与运行)
[![Kotlin](https://img.shields.io/badge/Kotlin-2.1.20-7F52FF?logo=kotlin&logoColor=white)](https://kotlinlang.org/)
[![Compose](https://img.shields.io/badge/Compose%20Multiplatform-1.8.0-4285F4)](https://www.jetbrains.com/compose-multiplatform/)
[![Android](https://img.shields.io/badge/Android-8.0%2B%20(API%2026)-3DDC84?logo=android&logoColor=white)](#构建与运行)

**简体中文** | [English](README_EN.md)

</div>

---

## 简介

优幕是一款跨 **Android** 与 **Windows** 双平台的影视播放器。它本身**不内置、不提供任何影视内容**，而是通过可自由安装的「视频源」（API 接口 + JS 规则）聚合网络资源：在线仓库一键安装、本地文件导入、编辑框输入安装均可，装好即生效，并支持源版本检测与更新提醒。

整个界面与播放器由 **HTML + CSS + JS** 实现，运行在原生 WebView 中，与 Kotlin 原生层桥接，获得贴近原生的交互与动效；Android 与 Windows 共享同一套前端页面和同一套 Kotlin 核心逻辑，双端体验完全一致。

> ⚠️ 本项目仅供学习与技术研究。所有影视内容均来自用户自行安装的第三方视频源，请遵守当地法律法规，仅访问和缓存你有权观看与保存的内容。详见[免责声明](#免责声明)。

## 界面预览

### Windows 桌面端

| 首页 · 分类海报墙 | 影视详情 · 续播/收藏/缓存 |
| :---: | :---: |
| ![Windows 首页](screenshots/desktop-home.png) | ![Windows 详情](screenshots/desktop-detail.png) |

| 播放器 · 侧栏选集 | 播放历史 |
| :---: | :---: |
| ![Windows 播放器](screenshots/desktop-player.png) | ![Windows 播放历史](screenshots/desktop-history.png) |

| 设置中心 | 下载管理 · 本地媒体库 |
| :---: | :---: |
| ![Windows 设置](screenshots/desktop-settings.png) | ![Windows 下载管理](screenshots/desktop-downloads.png) |

### Android 移动端

| 首页 | 播放页 | 播放历史 | 我的收藏 | 设置 |
| :---: | :---: | :---: | :---: | :---: |
| ![Android 首页](screenshots/android-home.jpg) | ![Android 播放页](screenshots/android-player.jpg) | ![Android 历史](screenshots/android-history.jpg) | ![Android 收藏](screenshots/android-favorites.jpg) | ![Android 设置](screenshots/android-settings.jpg) |

## 功能特性

### 视频源管理
- **在线仓库安装**：从远程索引浏览可用源，一键安装；支持刷新、重试与已安装状态标记
- **本地安装 / 编辑框安装**：支持本地文件导入与直接粘贴配置安装
- **严格安装校验**：清单 ID 与索引 ID、版本必须一致，逐文件 SHA-256 校验，拒绝篡改与静默降级
- **源生命周期管理**：启用 / 禁用、编辑、拖动排序、搜索、多选删除、全部删除
- **版本更新**：自动检测已安装源与仓库版本差异，提示更新；用户明确确认后可按索引重装
- **源账号登录**：支持需要登录的源（账号面板、滑块拼图验证码、游客注册、退出登录）

### 浏览与搜索
- 分类导航 + 分类筛选（来源 / 地区 / 年份等，由源声明的筛选项动态生成）
- 海报网格自适应：手机三列，宽屏按宽度自动增加等宽列
- 全局搜索、影视详情（简介、标签、剧集、多播放线路）

### 播放器
- **手势操控**：左右滑动调节进度，左侧上下滑调亮度，右侧上下滑调音量
- **倍速播放**：多档倍速 + 长按临时倍速（松开恢复）
- 画面比例切换、定时关闭、跳过片头片尾、屏幕锁定
- 选集与多线路切换，进度条拖动预览
- **记忆播放**：逐集记录播放位置，退出后回来接着看
- **弹幕**：开关、样式调节、弹弹play 匹配
- **多播放内核**：
  - Android：WebView（默认）/ ExoPlayer（Media3，支持软解 / 硬解切换、HLS）
  - Windows：WebView2（默认）/ mpv / EasyPlayer 扩展内核（需自行准备发行组件，见构建说明）
- **音画增强**：锐化、Anime4K-lite 超分（非 AI 近似算法）、Android 均衡器 / 响度增强、色彩滤镜（按内核显示实际支持能力）

### 缓存与下载
- 下载管理：任务暂停 / 继续 / 删除，实时进度与网速
- **边下边播**：普通 HLS 已完成的连续分片即时发布为可播放列表
- 本地媒体库：已完成合集管理、离线播放、缓存路径查看 / 打开目录
- Android SAF 文件导出（仅暴露已完成的媒体文件）

### 投屏
- DLNA 电视投屏与投屏控制
- 需要请求头的媒体经限定电视 IP 的临时局域网中继访问（仅媒体路径，会话隔离）

### 数据管理
- **播放历史 / 收藏**：搜索、编辑、拖动排序、单条删除、清空
- **备份与恢复**：历史、收藏、逐集进度统一 JSON 备份，支持本地快照、文件导入导出、文本复制粘贴、HTTPS 导入 / 上传，合并或覆盖两种模式
- **局域网互传（YouMu-LAN-2）**：同一局域网内设备自动发现，8 位配对码人工核对，ECDH P-256 + AES-256-GCM 加密通道；支持观看数据互传与缓存复制 / 迁移，任务可暂停 / 继续 / 停止，实时字节与速率显示

### 设置中心
- **内容**：视频源、下载管理、数据管理
- **播放**：播放设置（倍速 / 手势 / 解码 / 画质增强 / 定时关闭等）、投屏控制、弹幕设置、快捷键设置（Windows，自定义单键或组合键，支持鼠标侧键）
- **外观**：主题切换
- **其他**：关闭时隐藏到托盘（Windows）、公告与版本检查、关于

## 源码结构

```
UYouMuPlayer/
├── shared/                  # 双端共享 Kotlin 核心（com.umovie.core）
│   └── src/main/kotlin/com/umovie/core/
│       ├── Core.kt / HostApi.kt        # JS ↔ 原生桥接合约（API-1）
│       ├── ModuleStore.kt              # 视频源仓库、安装、校验、版本策略
│       ├── ModuleRuntime.kt            # 源 JS 规则运行时（Rhino / QuickJS）
│       ├── QuickJsHost.kt / JsCompat.kt# QuickJS 后端与 JS 兼容改写
│       ├── Store.kt                    # 历史、收藏、进度、设置持久化
│       ├── DownloadCenter.kt           # 缓存下载任务中心
│       ├── HlsCachePlan.kt / HlsPartialPlaylist.kt  # HLS 缓存与边下边播
│       ├── LanTransfer.kt / LanWire.kt / LanFlow.kt # 局域网加密互传
│       ├── LanCachePolicy.kt           # 缓存复制 / 迁移安全策略
│       ├── CastRelay.kt / CastRoutes.kt / DlnaController.kt  # 投屏与中继
│       ├── Danmaku.kt                  # 弹幕获取与匹配
│       ├── ProxyServer.kt / Http.kt    # 本地媒体代理与 OkHttp 网络层
│       ├── AppTransfer.kt              # 公告、版本检查、数据备份传输
│       ├── HgPackage.kt / HgCrypto.kt  # 实验性 HG 协议适配
│       └── VersionPolicy.kt / ModuleFilePolicy.kt   # 版本与文件校验策略
├── ui/                      # 双端共享前端（HTML + CSS + JS）
│   ├── index.html / app.css            # 页面骨架与全部样式
│   ├── core.js                         # 桥接封装、公共状态
│   ├── pages.js                        # 首页 / 搜索 / 详情 / 历史 / 收藏 / 设置等页面
│   ├── player.js                       # HTML 播放器（手势、倍速、选集、弹幕…）
│   ├── cast.js / lan-transfer.js       # 投屏与局域网互传界面
│   ├── data-app.js                     # 数据管理（备份 / 导入导出）
│   ├── anime4k.js / hls.min.js         # 画质增强与 HLS 播放
│   └── easy-adapter.js                 # EasyPlayer 内核适配
├── androidApp/              # Android 壳（Jetpack Compose + WebView）
│   └── src/main/java/com/umovie/app/
│       ├── MainActivity.kt             # Compose 宿主与 WebView 桥
│       ├── NativePlayback.kt           # ExoPlayer / Media3 原生播放
│       ├── CacheService.kt             # 前台下载服务
│       └── CacheDocuments.kt           # SAF 缓存文件导出
├── desktopApp/              # Windows 壳（Compose Desktop + SWT WebView2）
│   └── src/main/kotlin/com/umovie/desktop/
│       ├── Main.kt                     # 窗口、托盘、单实例
│       ├── DesktopBridge.kt            # WebView2 桥接
│       ├── MpvPlayback.kt              # mpv JSON IPC 扩展内核
│       ├── ModuleTest.kt               # 模块引擎无头自检
│       └── SourceAudit.kt              # 手动源诊断任务
├── screenshots/             # README 截图
└── tests/                   # JS / Kotlin / 浏览器回归测试记录
```

**架构要点**：前端页面不直接访问网络与磁盘，一切经 `HostApi` 桥接由 Kotlin 核心完成（OkHttp 请求、源规则执行、数据持久化、下载、加密传输），因此双端行为一致、安全边界清晰。

## 构建与运行

### 环境要求

| 依赖 | 版本 |
| --- | --- |
| JDK | 17 |
| Gradle | 8.11+（实测 8.14） |
| Android SDK | compileSdk 35 / minSdk 26 |
| Kotlin / Compose | 2.1.20 / 1.8.0 |
| Windows 运行环境 | WebView2 Runtime（Win10/11 一般自带） |

### 常用命令

```powershell
# 桌面端调试运行
gradle :desktopApp:run

# Android 正式包（需签名配置，见下）
gradle :androidApp:assembleRelease

# Windows EXE 安装程序（安装向导 + 桌面快捷方式 + 开始菜单）
gradle :desktopApp:packageExe

# 模块引擎自检
gradle :desktopApp:moduleTest
```

### Android 签名

签名信息不入库。在仓库根目录创建 `keystore.properties`（已被 `.gitignore` 排除）：

```properties
storeFile=release.keystore
storePassword=你的密码
keyAlias=你的别名
keyPassword=你的密码
```

未提供该文件时 Release 构建不签名，其余功能不受影响。

### Windows 扩展内核

默认 WebView2 内核开箱即用。mpv / EasyPlayer 内核需自行准备**合法、完整**的发行组件与许可证，放入 `desktopApp/bundled-resources/windows-x64/engines/`（见目录内 README），然后：

```powershell
gradle :desktopApp:packageExe -PrequireBundledEngines=true
```

## 视频源协议

- 标准源采用 **API-1 合约**：`manifest.json`（元信息 / 分类 / 版本）+ `main.js`（CommonJS 规则，导出分类、目录、搜索、详情、播放解析等方法），由 Rhino 执行，失败时回退 QuickJS。
- 实验性支持 HG 协议基础适配（`HgPackage.kt`），**非完整移植**，仅接受可信、结构合规的包。
- 源仓库索引与文件均经 HTTPS 下载并校验；请只安装可信来源的视频源。

## 捐赠支持

优幕免费且开源，开发和维护全靠业余时间。如果这个项目对你有帮助，欢迎请作者喝杯咖啡 ☕，你的支持是持续更新的最大动力。

| 微信赞赏 | 支付宝 |
| :---: | :---: |
| ![微信收款码](screenshots/donate-wechat.png) | ![支付宝收款码](screenshots/donate-alipay.jpg) |

- 捐赠**完全自愿**，不解锁任何功能，软件对所有用户一视同仁。
- 扫码后请核对收款昵称（微信：七桐(\*俭)，支付宝：世浅(\*俭)），谨防他人替换二维码冒名收款。
- 除了捐赠，提交 Issue、贡献代码、帮助完善文档、给项目点个 ⭐ Star，都是非常好的支持方式。

## 免责声明

- 本项目为开源播放器外壳与源加载框架，**不存储、不提供、不传播任何影视内容**；所有内容来自用户自行安装的第三方源。
- 截图中的影视海报、画面及画面内出现的任何水印 / 广告均来自第三方源，与本项目无关，不代表本项目立场。
- 使用者应遵守当地法律法规与内容版权要求，仅访问、缓存、转移你有权使用的内容；本项目不提供任何 DRM 或付费机制绕过。
- 因使用第三方源产生的任何纠纷与责任，由使用者自行承担。

## 许可证

本项目尚未指定开源许可证，正式发布前请补充 `LICENSE` 文件。