# 优幕 TV（UYouMuPlayer TV）

优幕播放器的 **Android TV 独立分支**，从手机/平板端 `UYouMuPlayer` 拆分而来（原项目未做任何修改）。
面向电视大屏与遥控器操作重新设计：全遥控器焦点导航、Liquid Glass 视觉体系、10 尺 UI 排版、原生播放内核。

| 项目 | 值 |
| --- | --- |
| 应用名 | 优幕 TV |
| applicationId / namespace | `com.umovie.tv` |
| versionName / versionCode | `1.0.9-TV` / `4` |
| 最低 / 目标 SDK | 与原项目一致（Android TV，`android.software.leanback` 非必需，同时出现在普通桌面） |
| 发布包 | `dist/UMovieTV-v1.0.9-AndroidTV.apk`（约 56.7 MB，release，WebView 调试已关闭；体积增大是因为内置了 Node.js 24.21.0 运行时 `libnode.so`，用于弹幕 LogVar 服务） |
| 工程结构 | `shared`（共用原生核心） + `tvApp`（TV 壳） + `ui-tv`（TV 前端） |

> 本目录是与 `../UYouMuPlayer` 完全独立的 Gradle 工程，可单独打开、单独构建。

---

## 一、遥控器键位

### 全局（导航模式）

| 按键 | 作用 |
| --- | --- |
| 方向键 ↑ ↓ ← → | 移动光标/焦点（自动滚动到可见区域，列表、网格、长页面均可） |
| OK / 确认（DPAD_CENTER / ENTER） | 触发当前焦点组件：卡片、按钮、开关、滑块、输入框…… |
| 返回（BACK） | 关闭当前弹层/面板 → 退回上一页（播放器内一次返回即退出播放） |
| 菜单（MENU） | 打开/关闭「快捷菜单」；若当前有弹层，会先关闭弹层再打开快捷菜单 |
| 音量键 | 系统 / 电视原生音量（TV 版播放器内不再做音量调节） |

### 快捷菜单（MENU 键）

10 项玻璃网格：`首页 / 分类 / 直播 / 搜索 / 播放历史 / 我的收藏 / 视频源管理 / 刷新当前页 / 设置 / 关于与更新`，方向键移动、OK 跳转、BACK / MENU 关闭。

### 播放器内（光标选择模式）

播放控件面板显示时，方向键是**移动光标**在控件间选择，不再直接触发快进/音量：

| 按键 | 作用 |
| --- | --- |
| ← / → | 在同一行控件间移动光标（顶栏按钮 / 进度条 / 底部控制按钮） |
| ↑ / ↓ | 在相邻行间切换并落到水平最接近的控件（如 顶部按钮 ↔ 锁定 ↔ 进度条 ↔ 底部控制条） |
| OK（光标在按钮上） | 点击该按钮（播放/暂停、下一集、倍速、匹配弹幕、弹幕设置、选集、还原屏幕、全屏、收藏、更多……） |
| OK（光标在进度条上） | 播放 / 暂停 |
| ← / →（光标在进度条上） | 快退 / 快进 10 秒（带 HUD，可连续按键连续调节） |
| ← / →（控件面板隐藏时） | 直接快退 / 快进 10 秒，并唤出面板把光标落在进度条上，继续按可连续调节 |
| ↑ / ↓ / OK（面板隐藏时） | ↑/↓ 唤出面板并把光标回到上次位置；OK 播放/暂停 |
| 菜单（MENU） | 打开「播放设置」面板（倍速、解码、画面比例、字幕等） |
| 媒体键 快进/快退/上一集/下一集/播放暂停 | 对应操作 |
| 返回（BACK） | 直接退出播放返回上一页（自动恢复原焦点）；面板隐藏时不会误触 |

> 音量调节已从播放器移除：音量键交回 Android 系统 / 电视遥控器原生音量控制；面板隐藏时 ↑/↓ 仅用于唤出面板。
> v1.0.9 起：进入播放器时若检测到系统媒体音量为 0（此前旧版遥控器 ↑/↓ 曾把系统媒体音量写为 0），会自动恢复到 0.6，避免「有画面无声音」。
> v1.0.9 起：播放器右上角按钮不再用图标，全部改为中文文字胶囊：`视频 / 定时 / 收藏 / 缓存 / 设置`；投屏与一起看入口已移除。
> 滑块类组件（播放设置里的拖动条）：光标落到滑块上时，←/→ 调节数值，↑/↓ 移动光标去选择上下其他组件，不会再误改数值。

### 文本输入（搜索框、输入弹窗）

| 按键 | 作用 |
| --- | --- |
| OK（焦点在输入框） | 唤起系统输入法，进入文本编辑模式 |
| 编辑模式下方向键 / OK | 交给输入法（选择候选、移动光标） |
| 返回（BACK） | 收起输入法，回到导航模式（焦点仍在输入框，可继续左右移动到按钮） |

### 滑块拼图验证码（视频源账号登录 / 注册）

| 按键 | 作用 |
| --- | --- |
| 方向键 | 光标可落到滑块轨道 `.sc-track`（显示光标 + 胶囊焦点环 + 轻微放大） |
| OK | 「拿起」拼图，进入拖动模式（轨道发光高亮，提示变为「← → 移动拼图 · 再按确认键放下」） |
| ← / → | 左右移动拼图块（短按细调约 6px，长按连发自动加速），拼图块与滑块手柄同步移动 |
| OK | 「放下」拼图并生成拖动轨迹（含真实 startTime/stopTime 与轨迹点），提示「已拖动，可提交」；再按 OK 可从当前位置继续拿起微调 |
| 返回（BACK） | 拖动中：取消本次拿起并恢复到拿起前的位置/状态（弹窗不关）；未拖动时：关闭弹窗 |
| 提交 | 光标移到「登录/提交验证」按 OK，自动携带 `captchaId + track` 提交 |

---

## 二、焦点与光标系统（TV 核心）

实现位于 `ui-tv/tv.js`（焦点引擎）+ `ui-tv/tv.css`（视觉），原生侧在 `tvApp/.../MainActivity.kt`。

- **光标**：一个带柔光拖尾的玻璃箭头光标，跟随焦点移动（带飞行过渡动画）。
- **聚焦态**：发光描边 + 外发光光晕 + 一束扫过的入射高光；卡片/按钮放大（约 1.06×–1.15×，Apple TV 式 spring 回弹），**失焦时带缩小回落动画**。
- **焦点环严格贴合组件自身圆角**：首页 `<div class="card">`、分类/直播 `<button class="card">` 统一取 `.card-cover` 的真实圆角（环 = 圆角 + 5px 内边距），分类与直播页与首页完全一致，不再出现椭圆/胶囊状错位；其余组件按自身计算圆角（胶囊按钮→胶囊环，圆形图标按钮→正圆环，进度条/滑块→胶囊环）。
- **全量可聚焦**：所有带 `onclick` 的组件都会自动纳入焦点表——导航栏、分类 Tab、筛选 chips、海报卡片、详情按钮、设置项、开关、下拉框、滑块、视频源卡片及其排序/开关/删除按钮、悬浮「＋添加」按钮、Toast、**播放器全部控件（顶栏按钮、进度条、底部控制条、锁定）**、**滑块拼图验证码轨道**等。
- **弹层自动接管焦点**：公告弹窗、更新弹窗、确认框、输入框、底部面板（sheet）、快捷菜单出现后焦点自动进入并在关闭后回到原组件。
  - 对话框初始焦点优先：文本输入框 → 主按钮 → 操作区首项；右上角关闭 × 始终可达。
  - 面板优先正文首个可聚焦项；搜索页落地即聚焦搜索框。
- **滑块（custom-range）**：作为独立焦点目标，←/→ 步进并触发真实 input/change 事件，聚焦时轨道与旋钮高亮。
- **异步内容落焦**：直播/详情等页面数据返回后，若用户尚未手动移动焦点，自动落到首批卡片或详情主按钮（播放/续播），不会卡在页头。
- **滚动可达**：视口外但位于可滚动容器内的元素同样参与导航，焦点移动时自动滚动到视野中央。
- **文本输入流**：OK 进入编辑 → 原生弹出输入法 → 编辑中方向键/OK 交给输入法 → BACK 收起键盘恢复导航，全过程不被 WebView 抢焦点。
- **播放器光标**：面板显示时复用同一套光标/焦点环/缩放，按「行」导航（顶栏按钮 / 锁定·中央播放 / 进度条 / 底部控制条）；面板自动隐藏（播放中 3.5 秒无操作）时自动清掉焦点与焦点环，此时 ←/→ 直接快进快退并把光标放到进度条；暂停时面板常驻。
- **原生解码画面透出**：`tv.css` 在 `app.css` 之后加载，对 `html.native-video` 状态显式把 `body/#app/#main/#page/.player-page/.player-stage/.video-wrap` 背景设为透明并隐藏 `body::before` 极光层，WebView 全透明后底层 Media3 `TextureView` 视频画面正常显示（修复此前“有声有进度但画面全黑”）。

---

## 三、UI 设计语言（iOS 27 + macOS 27 + MIUI X + Apple TV）

`ui-tv/tv.css`（约 71 KB）是一套完整的 10 尺 Liquid Glass 视觉系统，覆盖并重排了全部页面布局：

- **材质**：多层液态玻璃（背景模糊 + 饱和度提升 + 内侧高光描边 + 渐变压暗），深色星云底 + 顶部/底部环境光；大圆角（20–28px）与胶囊化控件。
- **顶栏**：悬浮玻璃胶囊顶栏，左侧品牌标 + 首页/分类/直播/历史/收藏/设置 六个 Tab（当前页为亮色胶囊），右侧时钟与搜索圆钮。
- **首页**：6 列 2:3 海报墙（Apple TV Top Shelf 式大卡），聚焦卡放大并带光环。
- **分类**：玻璃胶囊子分类 + 筛选 chips + 排序控制 + 6 列网格。
- **直播**：4 列 16:9 频道卡，初始落首个频道。
- **历史 / 收藏**：胶囊日期分组 + 行卡式列表，行内「× 删除」可达。
- **搜索**：一体式玻璃胶囊搜索框（聚焦时外发光），搜索历史 chips，结果 6 列网格。
- **设置 / 播放设置 / 视频源 / 关于 / 布局编辑**：两列玻璃分组卡片，23 项设置全部可聚焦；播放设置页 14 个自定义滑块；视频源页胶囊 Tab + 源卡片 + 按钮组，底部居中悬浮「＋ 添加」胶囊。
- **弹窗 / 面板**：大圆角液态玻璃对话框、底部/居中面板、Toast，统一焦点环样式。
- **动效**：焦点移动 spring 缩放、光环呼吸、入射光扫过、弹层出入场、顶栏/Tab 切换过渡。
- **图标**：全部矢量/自绘，无系统默认控件样式。

截图见 [`docs/screenshots`](docs/screenshots)（共 33 张，均为模拟器 1920×1080 实测截图）。

### v1.0.9 变更摘要

- **主题（深色 / 浅色 / 跟随系统）生效**：TV 端不再强制深色，设置页「主题」实时切换浅色液态玻璃主题（浅蓝极光、白色玻璃组、蓝色高亮焦点环/光标），无需重启。
- **弹幕配置 · LogVar 可直接启动**：`libnode.so`（Node.js 24.21.0）与 `libc++_shared.so` 按 ABI 内置进 APK，配合 TV 专用的 `tools/android-node-launcher`（启动前预加载同目录 `libc++_shared`），解决 Android 10+ 数据目录 dlopen 失败与 `libc++_shared.so not found`；弹幕可真实渲染上屏。
- **搜索页滚动跟随**：焦点上下移动时，当前搜索结果面板自动滚动让焦点项保持在可视区（此前列表固定停在顶部）。
- **移除功能**：播放器投屏 / 一起看（含设置页「一起看 / 投屏控制」分组）与设置页「外观主题」入口全部移除；原 Android 端不受影响。
- **播放器右上角中文文字按钮**、**无声修复**、**搜索滚动**、**键位**详见上文章节。

---

## 四、工程结构

```
UYouMuPlayerTV/
├── settings.gradle.kts        # rootProject.name = "UMoviePlayerTV"; include(":shared", ":tvApp")
├── build.gradle.kts / gradle.properties / local.properties
├── keystore.properties / release.keystore   # 发布签名（与手机端独立）
├── shared/                    # 共用原生核心（Ktor 代理/缓存/解析/源管理）
│   └── .../ProxyServer.kt     # 仅一处改动：uiTypes 增加 "tv.css"、"tv.js"
├── tvApp/                     # Android TV 壳（原 androidApp 的 TV 改写）
│   ├── build.gradle.kts
│   └── src/main/
│       ├── AndroidManifest.xml          # LEANBACK_LAUNCHER、tv_banner、强制横屏
│       ├── res/values/{themes,strings}.xml
│       ├── res/drawable-xhdpi/tv_banner.png
│       ├── jniLibs/{arm64-v8a,armeabi-v7a}/   # libnode.so + libc++_shared.so（Node 24.21.0 运行时）+ liblogvar_node.so（TV 自编译启动器）
│       └── java/com/umovie/tv/
│           ├── MainActivity.kt          # 遥控桥接 dispatchKeyEvent、横屏锁、沉浸全屏、IME、JS Bridge
│           ├── NativePlayback.kt        # 原生播放（Media3）
│           ├── CacheService.kt / CacheDocuments.kt / AndroidPosterDecoder.kt
├── ui-tv/                     # TV 前端（原 ui 复制后改造）
│   ├── index.html             # 引入 tv.css / tv.js，新增 #tv-topbar
│   ├── tv.js                  # 焦点引擎 / 顶栏 / 快捷菜单 / 光标 / 播放器按键 / IME 流程
│   ├── tv.css                 # TV 液态玻璃视觉系统
│   ├── player.js              # 增加 st.tv 控制接口（seekBy/showUI/enterFs/暂停等，已移除音量接口）
│   └── core.js / pages.js / category.js / live.js / …（与原 ui 同源）
├── tools/android-node-launcher/node_launcher.c   # TV 自编译 LogVar Node 启动器（预加载 libc++_shared 后启动 libnode.so）
├── dist/UMovieTV-v1.0.9-AndroidTV.apk
└── docs/screenshots/*.png
```

### 原生 ↔ JS 通道

- `MainActivity.dispatchKeyEvent` 统一拦截遥控按键并转发到 JS：`window.__tvKey(name, repeat)`，`name ∈ up / down / left / right / okDown / ok / back / menu / media_*`（音量键不再拦截，交给系统原生音量）。
- 自定义按键接管：JS 可通过 `TV.setKeyCapture(fn)` 临时接管全部按键（滑块拼图拖动模式即用此机制，`fn` 返回 `true` 表示已消费）。
- 文本编辑模式下方向键与 OK 交给输入法，BACK 映射为 `textBack`；`Bridge.setKeyMode("nav" | "text")` 由 JS 切换。
- `device.showIme / hideIme` 控制软键盘；`device.orientation` 在 TV 端被忽略，永远保持 `SENSOR_LANDSCAPE`（避免播放器退出后被切成竖屏条）。
- 发布包已设置 `WebView.setWebContentsDebuggingEnabled(false)`；需要 chrome://inspect 调试焦点时把 `MainActivity.kt` 中该行临时改为 `true` 重新编译即可。

---

## 五、构建

环境：JDK 17、Android SDK、Gradle 8.x（与原项目一致）。

```powershell
cd D:\Code---Project\Android\UYouMuPlayerTV

# 发布包
gradle :tvApp:assembleRelease --console=plain --no-daemon -q

# 调试包
gradle :tvApp:assembleDebug --console=plain

# 产物
# tvApp\build\outputs\apk\release\tvApp-release.apk
# tvApp\build\outputs\apk\debug\tvApp-debug.apk
```

安装到模拟器/真机：

```powershell
adb install -r dist\UMovieTV-v1.0.9-AndroidTV.apk
adb shell monkey -p com.umovie.tv -c android.intent.category.LEANBACK_LAUNCHER 1
```

> 若遇到 `mergeDexRelease` 目录被残留的 Gradle/Kotlin 守护进程锁住：结束 `GradleDaemon`、`kotlin-compiler-embeddable`、`KotlinCompileDaemon` 的 java 进程，删除 `tvApp\build\intermediates\dex\release\mergeDexRelease` 后重试。

---

## 六、与原版 Android 端的关系

- 原项目 `../UYouMuPlayer` **未做任何改动**。
- TV 版复用同一套原生核心 `shared`（数据源解析、代理、缓存、源管理逻辑与手机端一致，已安装的源/收藏/历史在本机独立存储于 `com.umovie.tv` 下）。
- TV 前端在 `ui-tv` 内独立演进：TV 专属逻辑全部集中在 `tv.js` / `tv.css`，仅在 `index.html` 引入并新增顶栏节点；`player.js` 仅新增 `st.tv` 接口；`ProxyServer.kt` 仅把两个新静态文件名加入白名单。

---

## 七、实测验证记录（Android TV 16 模拟器，1920×1080 @ 320dpi）

| 场景 | 结果 |
| --- | --- |
| 公告弹窗 | 4 个焦点（复制公告 / 我知道了 / 关闭 × / 弹窗自身），上下左右 + OK 流畅，关闭后回原焦点 |
| 更新弹窗 | 复制更新内容 / 稍后再说 / 前往下载 + 关闭 × + 更新链接，稍后再说关闭后回原焦点 |
| 确认框 / 输入框 | 可聚焦可点击；输入框 OK 唤起输入法 → 输入文本 → BACK 收起 → 焦点回导航 |
| 首页海报墙 | 6 列 2:3，聚焦放大 1.115× + 光环 + 光标 + 入射光，失焦回落 |
| 分类页 | 子 Tab / 筛选 chips / 排序 / 6 列网格，上下滚动正常 |
| 直播页 | 4 列 16:9，初始落首个直播卡 |
| 历史 / 收藏 | 胶囊日期、行卡光环、「× 删除」按钮可达 |
| 设置页 | 两列玻璃组，23 项全部可聚焦，OK 打开子页、BACK 返回恢复焦点 |
| 播放设置页 | 14 个 custom-range：←/→ 调节数值并触发真实事件，↑/↓ 离开滑块移动焦点选择其他组件（不再误改数值） |
| 搜索页 | 落地即聚焦搜索胶囊 → OK 输入 → 右移搜索 → 结果 6 列网格 |
| 视频源管理 | 源卡片、排序/开关/删除按钮、底部悬浮「＋ 添加」 |
| 快捷菜单 | MENU 打开 10 项 5 列玻璃网格，导航并跳转 |
| 播放器画面（v1.0.9 修复） | 原生解码下画面正常显示（此前 tv.css 的 `!important` 黑色播放页背景 + 极光底盖住 TextureView → 有声有进度但黑屏）；播放中 3.5s 后控件面板隐藏、光标消失 |
| 播放器光标（v1.0.9） | 面板显示时默认落焦播放键；→ 依次 c-next → 倍速 → 匹配弹幕 → 弹幕设置 → 全屏；↑ 进度条 → 锁定；↓ 回控制条；OK 播放/暂停、倍速等按钮正常；长按行边界停在边缘；MENU 打开播放设置、BACK 关面板回原控件 | 
| 播放器进度（v1.0.9） | 面板隐藏时 → 直接 +10s（79.1s→89.1s）并唤出面板把光标落在进度条（胶囊焦点环 + 光标）；光标在进度条时连续 ←/→ 连续调节（109.98→119.98）；OK 在进度条上切换播放/暂停；音量调节已删除 |
| 分类 / 直播焦点环（v1.0.9） | 环尺寸 = 封面 rect + 5px pad、圆角 15px（封面圆角 10px + pad），与首页一致贴合卡片并放大；不再椭圆 |
| 滑块拼图验证码（v1.0.9） | 方向键可达轨道（胶囊焦点环 + 光标），OK 拿起 → ←/→ 移动拼图（10×→ 3← = 42px）→ OK 放下（done）；再按 OK 继续微调、BACK 取消恢复原位；提交流程携带 `captchaId + track`（真实 epoch 起止时间、down/move×N/up 轨迹），登录成功关闭弹窗 |
| 发布包冒烟（v1.0.9） | 安装 → 启动 → 公告弹窗 OK → 首页首卡聚焦 → OK 进详情 → OK 播放画面正常显示 → → 快进 10s HUD + 进度条光标；MENU 快捷菜单 → 直播页焦点环贴合 |
| 移除入口（v1.0.9） | 设置页共 20 项，已无「一起看 / 投屏控制 / 外观主题」；播放器顶栏已无投屏、一起看按钮 |
| 播放器中文按钮（v1.0.9） | 顶栏右侧为 `视频 / 定时 / 收藏 / 缓存 / 设置` 中文文字胶囊，焦点环/光标可达可点击；原 app.css 中隐藏收藏/缓存的规则已由 tv.css 覆盖 |
| 无声修复（v1.0.9） | 模拟器把系统媒体音量置 0 后打开历史首条 → 自动恢复 0.6（系统 STREAM_MUSIC 0→9/15），音频轨活跃可出声；遥控器 ←/→/↑/↓ 不再改动音量 |
| 搜索滚动跟随（v1.0.9） | 搜索「霸王别姬」连按 ↓：结果面板 scrollTop 0→24→272→533→787→1035→1296→1544，焦点环稳定在可视区中部 |
| 弹幕配置 LogVar（v1.0.9） | 开启服务返回成功；状态 running / 127.0.0.1:9321 LISTEN / Node.js 24.21.0 就绪；播放《云边孤桥》弹幕真实上屏 |
| 主题适配（v1.0.9） | 设置页切「浅色」：公告、首页、设置、分类、直播、搜索、详情、LogVar 面板全部实时变浅色液态玻璃；切「深色」即时恢复；重启后保持上次选择 |
| 滑块上下键（v1.0.9） | 播放设置「弹幕」页：焦点在「顶部留白」滑块(22px) 按 ↑ → 焦点移到「弹幕滚动效果动画」，按 ↓ 回滑块且数值仍为 22；→ 22→23、← 23→22；播放设置页「默认片头」同：↑/↓ 移动焦点不改值，→ 4→5、← 5→4 |
| 发布包冒烟（v1.0.9） | `UMovieTV-v1.0.9-AndroidTV.apk` 安装启动正常，浅色主题持久生效，WebView 调试端口已关闭（无 webview_devtools socket） |