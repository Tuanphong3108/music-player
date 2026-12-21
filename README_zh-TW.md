# 🎵 Media Player

> 現代、流暢且功能豐富的本機音訊**與影片**播放器（純用戶端與 Hybrid Android），基於 **Material Design 3 Expressive** 建構。完整支援**電腦端（Web / PWA）**與 **Android 8.0+ 手機及平板（原生 APK）**。

---

## 📸 線上體驗與下載

* 🌐 **Web / PWA（電腦端）：** [tuanphong3108.github.io/music-player](https://tuanphong3108.github.io/music-player/) *（首次載入後支援 100% 離線使用）*
* 📱 **Android 應用程式（APK）：** 前往 [GitHub Releases](https://github.com/Tuanphong3108/music-player/releases/) 下載最新版 `MediaPlayer.apk` *（需要 Android 8.0 Oreo / API 26 或更高版本）*

> 💡 **使用建議：**
> * **PC / 筆記型電腦：** 使用基於 Chromium 的瀏覽器（Chrome、Edge、Brave 等）並安裝為 **PWA**，以完整體驗 *File System Access API*、拖放資料夾及直接從電腦開啟檔案。
> * **Android 手機 / 平板：** 安裝**官方 APK**，即可享受獨立背景執行的原生 Media3/ExoPlayer 播放器、單手觸控介面、QuickPlay 底部面板、4 款主畫面小工具，以及直接將 ID3 標籤寫回裝置儲存空間的能力。

---

## 🖼️ 介面預覽（Preview）

### 💻 電腦端（Web / PWA）
![帶音訊頻譜視覺化與播放佇列的音樂播放器](screenshots/pc-home.png)
![帶同步歌詞的影片播放](screenshots/pc-video.png)
![同步歌詞（Synced Lyrics）](screenshots/pc-lyrics.png)
![歌詞翻譯與基於專輯封面的動態配色](screenshots/pc-lyrics-translated.png)
![中繼資料編輯器](screenshots/pc-metadata-editor.png)

### 📱 手機端（Android / Mobile UI）
<p align="center">
  <img src="screenshots/mobile-home.jpg" alt="首頁與 Daily Mix" width="160" />
  <img src="screenshots/mobile-folders.jpg" alt="音樂資料夾" width="160" />
  <img src="screenshots/mobile-subfolders.jpg" alt="資料夾詳情" width="160" />
  <img src="screenshots/mobile-lyrics.jpg" alt="同步歌詞與翻譯" width="160" />
  <img src="screenshots/mobile-player.jpg" alt="正在播放" width="160" />
</p>

---

## 🌟 核心亮點（通用與 Web / PWA）

### 🎧 播放器與媒體庫管理
* **100% 本機與隱私保護（Offline-first）：** 所有音訊、影片、封面與歌詞皆直接在裝置本機處理，絕不將個人資料上傳至伺服器。
* **智慧媒體庫：** 清晰劃分**歌曲**、**播放清單（Custom Playlists）**、**喜歡的歌曲（Liked Songs）**與**播放佇列**（支援拖放排序）。
* **極速搜尋與篩選：** 支援依歌名、歌手、專輯、曲風、作曲搜尋；自動忽略越南語聲調與特殊符號，並提供一鍵定位目前播放歌曲的按鈕。
* **彈性的播放控制：**
  * **智慧隨機播放：** 開啟隨機播放時，在前 5 秒內點擊*上一首*將切回上一曲，超過 5 秒則回到 `0:00`。
  * **播放速度（Playback Speed）**平滑自訂調整。
  * **睡眠定時器（Sleep Timer）：** 可設定指定分鐘數或 `N` 首歌曲後自動暫停播放（結束時附帶提醒通知）。
  * **音訊輸出裝置切換：** 在喇叭、有線耳機與藍牙耳機之間快速切換。

### 🎬 影片播放（Web / PC 版）
* **多格式支援：** 支援 `mp4`、`m4v`、`webm`、`mkv`、`mov`、`ogv`、`3gp`、`avi`（視瀏覽器支援的編解碼器而定）；自動擷取影片影格作為清單封面。
* **全螢幕與智慧子母畫面（PiP）：** 子母畫面懸浮窗自動符合影片長寬比，滑鼠靜止時自動隱藏控制列，開啟播放清單時暫時切換顯示封面。
* **內嵌字幕（LRC Subtitle）：** 為每個影片檔案儲存並自動重新套用 `.lrc` 字幕。

### 🎚️ 音訊混音器（Audio Mixer）與頻譜視覺化
* **前置增益（Preamp）：** `-12 dB` 至 `+12 dB` 調整範圍。
* **5 段等化器（`60Hz`、`230Hz`、`910Hz`、`3.6kHz`、`14kHz`）：** 內建多種預設（*平坦、重低音、明亮高音、人聲突出、搖滾、流行*）。
* **進階訊號處理：** **左右聲道平衡（Balance）**、**單聲道模式（Mono）**與**音量標準化（Compressor）**，均衡不同歌曲音量並減少破音。
* **音訊頻譜（Visualizer）：** 即時頻譜分析，並隨主題強調色同步變色。

### 📝 強大的標籤與中繼資料編輯器
* **多格式讀寫：** 支援讀取 `MP3`、`FLAC`、`M4A`、`OGG`、`OPUS`、`WAV` 等標籤，直接編輯**歌名、歌手、專輯、年份、曲風、作曲、內嵌歌詞**。
* **整合 LRCLIB（`lrclib.net`）：** 在編輯器內直接搜尋同步歌詞，插入前可預覽，並自動從歌詞標籤補全空白中繼資料欄位。
* **封面管理（Cover Art）：** 支援檢視、下載、更換新圖、直接裁切為正方形（Crop）或旋轉封面。
* **覆寫原檔案：** 透過 PC 端的 *File System Access API* 或 Android 端的檔案存取權限，將修改直接存回磁碟原檔案，無需重新下載副本。

### 🎤 同步歌詞（Lyrics）與 🤖 AI 播放清單
* **卡拉 OK 同步（`.lrc`）：** 歌詞隨進度平滑即時捲動，顯示歌詞作者與 LRCLIB 來源；自動掃描同目錄下的 `.lrc` 檔案。
* **AI 整合（β）：** 根據本機現有音樂庫透過 AI 產生智慧播放清單（可自訂 AI 服務商、API Key、模型與提示詞）。

### 🎨 MD3 Expressive 介面與效能最佳化
* **Material Design 3 Expressive：** 動態波形進度條（*Wavy Progress*）、*Overshoot / Spring* 彈簧動效、可變字型 **Google Sans Flex**（搭配 Minecraft 字型用於技術細節顯示）。
* **深度個人化：** 淺色 / 深色 / 跟隨系統主題、10 套強調色方案或**從專輯封面自動擷取動態配色**，支援介面縮放與字體大小調整，支援**越南語、英語、簡體中文與繁體中文**。
* **低階裝置最佳化：** 提供 4 檔預設設定（*完整 / 均衡 / 省電 / 極速效能*），並可單獨開關動畫效果、毛玻璃（`backdrop-filter`）、模糊封面背景與音訊頻譜。

---

## 📱 Android 版獨佔功能（Native + WebView）

Android 版並非單純的 WebView 封裝，而是直接整合了 **Android 原生層（Media3 / ExoPlayer）**，實現媲美原生應用程式的效能與體驗：

* **獨立背景原生播放器（`NativeAudio` + `MediaService`）：**
  * 音訊直接執行於獨立音訊優先權執行緒的 **Media3 ExoPlayer** — 關閉螢幕或 WebView 休眠時也不會卡頓或被系統凍結。
  * 原生音訊鏈路內建 **DSP MixerProcessor**（5 段 EQ、Preamp、Mono、Compressor、Balance 以及同步至介面的 128 段 FFT 頻譜）。
  * 為缺少跳轉索引的檔案自動建構 **WebM/MKV Cue Indexer**，在不損失音質的前提下恢復精準拖曳進度。
  * 自動恢復播放工作階段、佇列、隨機/重複模式，並在處理程序異常時安全清理狀態。
* **快速播放面板（`QuickPlayActivity`）：**
  * 從檔案管理員或其他應用程式點擊開啟音訊檔案時，**懸浮 Bottom Sheet** 幾乎瞬間彈出（無需等待 WebView 載入）。
  * 根據專輯封面自動變色，配備波形進度條、完整的**選項 / 資訊雙分頁**，並可透過縮放過渡無縫進入主應用程式的**全螢幕播放器**。
* **4 款主畫面小工具系統：**
  * **3 款播放器小工具：** 自適應尺寸（`4×2`）、極簡方形（`2×2`）及全功能控制版（`4×2`，含隨機與重複按鈕）。
  * **佇列小工具（Queue Widget）：** 顯示即將播放的曲目清單，支援在主畫面直接點擊切歌。
  * 背景、文字與按鈕顏色自動同步 **Material You** 或目前歌曲動態配色（Android 12+）。
* **手機與平板介面深度適配：**
  * 單手觸控佈局搭配**膠囊形迷你播放器**（橫向滑動即可停止並隱藏，點擊展開全螢幕播放器），獨立的媒體庫首頁，平板橫向自動切換**雙欄並排檢視**。
  * 完整支援 **Predictive Back** 預測性返回手勢（Android 13/14+）及 **Edge-to-Edge** 沉浸式全螢幕顯示（Android 15/16）。
* **系統工具與應用程式內更新：**
  * 透過 MediaStore 掃描裝置全部音樂，支援**排除資料夾**、讀取多格式內嵌歌詞（`ID3v2`、`MP4/M4A`、`Vorbis Comment`），可將歌曲設為**鈴聲 / 通知音 / 鬧鐘**，支援多檔案分享及直接從 GitHub Releases **自動檢查與下載 APK 更新**。
  * **Developer Features：** 開啟開關即可在螢幕下半部彈出 **Native Console** 視窗（將 WebView 上推），支援擷取 JS 日誌、直接執行指令、檢查介面覆層及檢視應用程式 logcat。

---

## ⌨️ 鍵盤快速鍵（電腦端）

| 快速鍵 | 操作 |
| :--- | :--- |
| **`Space`** | 暫停 / 繼續播放 |
| **`←` / `→`** | 倒退 / 快進 5 秒 |
| **`Ctrl` + `←` / `→`** | 切換上一首 / 下一首 |
| **`↑` / `↓`** | 增加 / 降低 5% 音量 |
| **`Ctrl` + `O`** | 開啟檔案選擇對話方塊新增音樂/影片 |
| **`M`** | 靜音 / 取消靜音（Mute / Unmute） |
| **`F11`** | 切換全螢幕模式（Full Screen） |

---

## 🛠️ 技術堆疊

* **介面與 Web 核心：** HTML5、CSS3、Tailwind CSS、Material Web Components（`@material/web` — MD3 Expressive）、Google Sans Flex。
* **中繼資料與歌詞處理：** `jsmediatags`、`browser-id3-writer`、LRCLIB API，以及原生 Java 內嵌歌詞解析器與 WebM 索引器。
* **音訊引擎：** Web Audio API（Web / PC 端）與 **AndroidX Media3 ExoPlayer 1.4.1** 搭配自訂 `AudioProcessor` DSP（Android 端）。
* **Android 平台：** Java 17、`compileSdk 36`、`targetSdk 36`、`minSdk 26`（Android 8.0+）、AndroidX Core & WebKit，透過 GitHub Actions 自動建置並發佈 APK。

---

## 🚀 安裝指南

### 1. 電腦端（PWA）
1. 使用 Chrome 或 Edge 前往 [Media Player](https://tuanphong3108.github.io/music-player/)。
2. 點擊網址列或右上角設定按鈕旁的**安裝（Install）**圖示。
3. 確認**安裝**，即可作為獨立應用程式使用並支援完全離線執行。

### 2. Android 端（APK）
1. 前往 [Releases](https://github.com/Tuanphong3108/music-player/releases/) 頁面下載最新版 `MediaPlayer.apk`。
2. 開啟 APK 檔案進行安裝（若系統提示，請允許從此來源安裝應用程式）。
3. 開啟應用程式並依照引導授予音訊 / 圖片 / 檔案存取權限。

---

## 📝 授權條款（License）

本專案基於開源授權條款 [MIT License](https://github.com/Tuanphong3108/music-player/blob/main/LICENSE) 發佈。

由 **[Phong VN](https://tuanphong3108.github.io)** 用 ❤️ 開發 — [Tuanphong3108/music-player](https://github.com/Tuanphong3108/music-player)。
