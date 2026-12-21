# 🎵 Media Player

> 现代、流畅且功能丰富的本地音频**与视频**播放器（纯客户端与 Hybrid Android），基于 **Material Design 3 Expressive** 构建。全面支持**电脑端（Web / PWA）**与 **Android 8.0+ 手机及平板（原生 APK）**。

---

## 📸 在线体验与下载

* 🌐 **Web / PWA（电脑端）：** [tuanphong3108.github.io/music-player](https://tuanphong3108.github.io/music-player/) *（首次加载后支持 100% 离线使用）*
* 📱 **Android 应用（APK）：** 前往 [GitHub Releases](https://github.com/Tuanphong3108/music-player/releases/) 下载最新版 `MediaPlayer.apk` *（需要 Android 8.0 Oreo / API 26 或更高版本）*

> 💡 **使用建议：**
> * **PC / 笔记本电脑：** 使用基于 Chromium 的浏览器（Chrome、Edge、Brave 等）并安装为 **PWA**，以完整体验 *File System Access API*、拖放文件夹及直接从电脑打开文件。
> * **Android 手机 / 平板：** 安装**官方 APK**，即可享受独立后台运行的原生 Media3/ExoPlayer 播放器、单手触控界面、QuickPlay 底部面板、4 款桌面小部件，以及直接将 ID3 标签写回设备存储的能力。

---

## 🖼️ 界面预览（Preview）

### 💻 电脑端（Web / PWA）
![带音频频谱可视化与播放队列的音乐播放器](screenshots/pc-home.png)
![带同步歌词的视频播放](screenshots/pc-video.png)
![同步歌词（Synced Lyrics）](screenshots/pc-lyrics.png)
![歌词翻译与基于专辑封面的动态配色](screenshots/pc-lyrics-translated.png)
![元数据编辑器](screenshots/pc-metadata-editor.png)

### 📱 手机端（Android / Mobile UI）
<p align="center">
  <img src="screenshots/mobile-home.jpg" alt="主页与 Daily Mix" width="160" />
  <img src="screenshots/mobile-folders.jpg" alt="音乐文件夹" width="160" />
  <img src="screenshots/mobile-subfolders.jpg" alt="文件夹详情" width="160" />
  <img src="screenshots/mobile-lyrics.jpg" alt="同步歌词与翻译" width="160" />
  <img src="screenshots/mobile-player.jpg" alt="正在播放" width="160" />
</p>

---

## 🌟 核心亮点（通用与 Web / PWA）

### 🎧 播放器与媒体库管理
* **100% 本地与隐私保护（Offline-first）：** 所有音频、视频、封面和歌词均直接在设备本地处理，绝不将个人数据上传至服务器。
* **智能媒体库：** 清晰划分**歌曲**、**播放列表（Custom Playlists）**、**我喜欢的歌曲（Liked Songs）**和**播放队列**（支持拖放排序）。
* **极速搜索与筛选：** 支持按歌名、歌手、专辑、流派、作曲搜索；自动忽略越南语声调与特殊符号，并提供一键定位当前播放歌曲的按钮。
* **灵活的播放控制：**
  * **智能随机播放：** 开启随机播放时，在前 5 秒内点击*上一首*将切回上一曲，超过 5 秒则回到 `0:00`。
  * **播放速度（Playback Speed）**平滑自定义调节。
  * **睡眠定时器（Sleep Timer）：** 可设置指定分钟数或 `N` 首歌曲后自动暂停播放（结束时附带提醒通知）。
  * **音频输出设备切换：** 在扬声器、有线耳机与蓝牙耳机之间快速切换。

### 🎬 视频播放（Web / PC 版）
* **多格式支持：** 支持 `mp4`、`m4v`、`webm`、`mkv`、`mov`、`ogv`、`3gp`、`avi`（取决于浏览器支持的编解码器）；自动截取视频帧作为列表封面。
* **全屏与智能画中画（PiP）：** 画中画悬浮窗自动匹配视频宽高比，鼠标静止时自动隐藏控制栏，打开播放列表时临时切换显示封面。
* **内嵌字幕（LRC Subtitle）：** 为每个视频文件保存并自动重新应用 `.lrc` 字幕。

### 🎚️ 音频混音器（Audio Mixer）与频谱可视化
* **前置增益（Preamp）：** `-12 dB` 至 `+12 dB` 调节范围。
* **5 段均衡器（`60Hz`、`230Hz`、`910Hz`、`3.6kHz`、`14kHz`）：** 内置多种预设（*平坦、重低音、明亮高音、人声突出、摇滚、流行*）。
* **进阶信号处理：** **左右声道平衡（Balance）**、**单声道模式（Mono）**与**音量标准化（Compressor）**，均衡不同歌曲音量并减少破音。
* **音频频谱（Visualizer）：** 实时频谱分析，并随主题强调色同步变色。

### 📝 强大的标签与元数据编辑器
* **多格式读写：** 支持读取 `MP3`、`FLAC`、`M4A`、`OGG`、`OPUS`、`WAV` 等标签，直接编辑**歌名、歌手、专辑、年份、流派、作曲、内嵌歌词**。
* **集成 LRCLIB（`lrclib.net`）：** 在编辑器内直接搜索同步歌词，插入前可预览，并自动从歌词标签补全空白元数据字段。
* **封面管理（Cover Art）：** 支持查看、下载、更换新图、直接裁剪为正方形（Crop）或旋转封面。
* **覆盖写入原文件：** 通过 PC 端的 *File System Access API* 或 Android 端的文件访问权限，将修改直接保存回磁盘原文件，无需重新下载副本。

### 🎤 同步歌词（Lyrics）与 🤖 AI 播放列表
* **卡拉 OK 同步（`.lrc`）：** 歌词随进度平滑实时滚动，显示歌词作者与 LRCLIB 来源；自动扫描同目录下的 `.lrc` 文件。
* **AI 集成（β）：** 基于本地现有音乐库通过 AI 生成智能播放列表（可自定义 AI 服务商、API Key、模型与提示词）。

### 🎨 MD3 Expressive 界面与性能优化
* **Material Design 3 Expressive：** 动态波形进度条（*Wavy Progress*）、*Overshoot / Spring* 弹簧动效、可变字体 **Google Sans Flex**（搭配 Minecraft 字体用于技术细节显示）。
* **深度个性化：** 浅色 / 深色 / 跟随系统主题、10 套强调色方案或**从专辑封面自动提取动态配色**，支持界面缩放与字号调整，支持**越南语、英语、简体中文与繁体中文**。
* **低配设备优化：** 提供 4 档预设配置（*完整 / 均衡 / 省电 / 极速性能*），并可单独开关动画效果、毛玻璃（`backdrop-filter`）、模糊封面背景和音频频谱。

---

## 📱 Android 版独占功能（Native + WebView）

Android 版并非简单的 WebView 封装，而是直接融合了 **Android 原生层（Media3 / ExoPlayer）**，实现媲美原生应用的性能与体验：

* **独立后台原生播放器（`NativeAudio` + `MediaService`）：**
  * 音频直接运行于独立音频优先级线程的 **Media3 ExoPlayer** — 熄屏或 WebView 休眠时也不会卡顿或被系统冻结。
  * 原生音频链路内置 **DSP MixerProcessor**（5 段 EQ、Preamp、Mono、Compressor、Balance 以及同步至界面的 128 段 FFT 频谱）。
  * 为缺少跳转索引的文件自动构建 **WebM/MKV Cue Indexer**，在不损失音质的前提下恢复精准拖动进度。
  * 自动恢复播放会话、队列、随机/循环模式，并在进程异常时安全清理状态。
* **快速播放面板（`QuickPlayActivity`）：**
  * 从文件管理器或其他应用点击打开音频文件时，**悬浮 Bottom Sheet** 几乎瞬间弹出（无需等待 WebView 加载）。
  * 根据专辑封面自动变色，配备波形进度条、完整的**选项 / 信息双标签页**，并可通过缩放过渡无缝进入主应用的**全屏播放器**。
* **4 款桌面小部件系统：**
  * **3 款播放器小部件：** 自适应尺寸（`4×2`）、极简方形（`2×2`）及全功能控制版（`4×2`，含随机与循环按钮）。
  * **队列小部件（Queue Widget）：** 显示即将播放的曲目列表，支持在桌面直接点击切歌。
  * 背景、文字与按钮颜色自动同步 **Material You** 或当前歌曲动态配色（Android 12+）。
* **手机与平板界面深度适配：**
  * 单手触控布局搭配**胶囊形迷你播放器**（横向滑动即可停止并隐藏，点击展开全屏播放器），独立的媒体库首页，平板横屏自动切换**双栏并排视图**。
  * 完整支持 **Predictive Back** 预测性返回手势（Android 13/14+）及 **Edge-to-Edge** 沉浸式全面屏显示（Android 15/16）。
* **系统工具与应用内更新：**
  * 通过 MediaStore 扫描设备全部音乐，支持**排除文件夹**、读取多格式内嵌歌词（`ID3v2`、`MP4/M4A`、`Vorbis Comment`），可将歌曲设为**铃声 / 通知音 / 闹钟**，支持多文件分享及直接从 GitHub Releases **自动检查与下载 APK 更新**。
  * **Developer Features：** 开启开关即可在屏幕下半部弹出 **Native Console** 窗口（将 WebView 上推），支持捕获 JS 日志、直接执行命令、检查界面覆层及查看应用 logcat。

---

## ⌨️ 键盘快捷键（电脑端）

| 快捷键 | 操作 |
| :--- | :--- |
| **`Space`** | 暂停 / 继续播放 |
| **`←` / `→`** | 后退 / 快进 5 秒 |
| **`Ctrl` + `←` / `→`** | 切换上一首 / 下一首 |
| **`↑` / `↓`** | 增加 / 降低 5% 音量 |
| **`Ctrl` + `O`** | 打开文件选择对话框添加音乐/视频 |
| **`M`** | 静音 / 取消静音（Mute / Unmute） |
| **`F11`** | 切换全屏模式（Full Screen） |

---

## 🛠️ 技术栈

* **界面与 Web 核心：** HTML5、CSS3、Tailwind CSS、Material Web Components（`@material/web` — MD3 Expressive）、Google Sans Flex。
* **元数据与歌词处理：** `jsmediatags`、`browser-id3-writer`、LRCLIB API，以及原生 Java 内嵌歌词解析器与 WebM 索引器。
* **音频引擎：** Web Audio API（Web / PC 端）与 **AndroidX Media3 ExoPlayer 1.4.1** 配合自定义 `AudioProcessor` DSP（Android 端）。
* **Android 平台：** Java 17、`compileSdk 36`、`targetSdk 36`、`minSdk 26`（Android 8.0+）、AndroidX Core & WebKit，通过 GitHub Actions 自动构建并发布 APK。

---

## 🚀 安装指南

### 1. 电脑端（PWA）
1. 使用 Chrome 或 Edge 访问 [Media Player](https://tuanphong3108.github.io/music-player/)。
2. 点击地址栏或右上角设置按钮旁的**安装（Install）**图标。
3. 确认**安装**，即可作为独立应用使用并支持完全离线运行。

### 2. Android 端（APK）
1. 前往 [Releases](https://github.com/Tuanphong3108/music-player/releases/) 页面下载最新版 `MediaPlayer.apk`。
2. 打开 APK 文件进行安装（若系统提示，请允许从此来源安装应用）。
3. 打开应用并按照引导授予音频 / 图片 / 文件访问权限。

---

## 📝 许可证（License）

本项目基于开源协议 [MIT License](https://github.com/Tuanphong3108/music-player/blob/main/LICENSE) 发布。

由 **[Phong VN](https://tuanphong3108.github.io)** 用 ❤️ 开发 — [Tuanphong3108/music-player](https://github.com/Tuanphong3108/music-player)。
