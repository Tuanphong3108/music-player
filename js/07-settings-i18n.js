        // --- STREAMING_CHUNK:Binding UI elements for settings and accents... ---
        // --- HỆ THỐNG NGÔN NGỮ (i18n) ---
        // Đọc file .lang kiểu Minecraft (key=value, "#" là comment), áp dụng lên mọi phần
        // tử có data-i18n / data-i18n-title / data-i18n-placeholder. Bao phủ: document
        // chính, cửa sổ PiP (customPipWindow.document) và iframe Metadata Editor
        // (metadataIframe.contentDocument) — cả 2 đều same-origin nên gọi thẳng được,
        // không cần postMessage. Riêng about.html/changelog.html/apps.html do bên khác
        // (Gemini) quản lý nội dung, mình chỉ gửi kèm mã ngôn ngữ qua postMessage để bên
        // đó tự xử lý, không đụng vào nội dung 2 file đó.
        let currentLangDict = {};

        function parseLangFile(text) {
            const dict = {};
            text.split('\n').forEach(line => {
                line = line.trim();
                if (!line || line.startsWith('#')) return;
                const eqIdx = line.indexOf('=');
                if (eqIdx === -1) return;
                dict[line.slice(0, eqIdx).trim()] = line.slice(eqIdx + 1);
            });
            return dict;
        }

        // Chữ riêng theo nền tảng: nếu có khoá "<key>_android" (điện thoại / app Android) hoặc "<key>_pc" (máy tính) thì ưu tiên dùng,
        // để giao diện Android không nhắc tính năng chỉ có trên PC (PiP, thanh tiêu đề...) và ngược lại.
        function platKey(dict, key) {
            if (!dict) return key;
            const de = document.documentElement;
            const phone = de.classList.contains('is-android-app') || de.classList.contains('m-ui') || !!window.IS_ANDROID_APP;
            const k2 = key + (phone ? '_android' : '_pc');
            return dict[k2] !== undefined ? k2 : key;
        }

        function applyTranslations(dict, root) {
            root = root || document;
            root.querySelectorAll('[data-i18n]').forEach(el => {
                const key = platKey(dict, el.getAttribute('data-i18n'));
                if (dict[key] !== undefined) el.innerText = dict[key];
            });
            root.querySelectorAll('[data-i18n-title]').forEach(el => {
                const key = platKey(dict, el.getAttribute('data-i18n-title'));
                if (dict[key] !== undefined) {
                    if (el.hasAttribute('data-tip')) el.setAttribute('data-tip', dict[key]);
                    else el.setAttribute('title', dict[key]);
                    if (el.hasAttribute('aria-label')) el.setAttribute('aria-label', dict[key]);
                }
            });
            // md-select cache chữ hiển thị -> cập nhật lại sau khi dịch
            root.querySelectorAll('md-outlined-select').forEach(sel => {
                try { if (sel.selectedIndex >= 0) sel.selectIndex(sel.selectedIndex); } catch (e) {}
            });
            root.querySelectorAll('[data-i18n-label]').forEach(el => {
                const key = el.getAttribute('data-i18n-label');
                if (dict[key] !== undefined) el.setAttribute('label', dict[key]);
            });
            root.querySelectorAll('[data-i18n-placeholder]').forEach(el => {
                const key = el.getAttribute('data-i18n-placeholder');
                if (dict[key] !== undefined) el.setAttribute('placeholder', dict[key]);
            });
        }

        // Áp dụng ngôn ngữ hiện tại cho PiP (nếu đang mở) và Metadata Editor (nếu đã tải
        // xong) — gọi lại mỗi khi đổi ngôn ngữ, và lúc mới mở/mới tải xong 2 cái đó
        function applyTranslationsEverywhere() {
            applyTranslations(currentLangDict, document);
            // Các UI dựng bằng JS lúc mở (song sheet, dev console, danh sách phát...) tự dịch lại ngay
            try { window.dispatchEvent(new Event('mp-language-changed')); } catch (e) {}
            if (typeof renderLyrics === 'function') renderLyrics();
            if (typeof window.__onAiLanguageChanged === 'function') {
                try { window.__onAiLanguageChanged(); } catch (e) {}
            }
            try {
                if (typeof customPipWindow !== 'undefined' && customPipWindow) {
                    applyTranslations(currentLangDict, customPipWindow.document);
                }
            } catch (err) { /* Cửa sổ PiP có thể chưa sẵn sàng hoặc đã đóng, bỏ qua */ }
            try {
                if (typeof metadataIframe !== 'undefined' && metadataIframe && metadataIframe.contentDocument) {
                    applyTranslations(currentLangDict, metadataIframe.contentDocument);
                }
            } catch (err) { /* metadataIframe có thể chưa kịp khởi tạo, bỏ qua */ }
        }

        // Class nền tảng (m-ui / is-android-app) có thể xuất hiện sau lần dịch đầu -> dịch lại một lần khi nó đổi
        try {
            let lastPhone = null;
            const chk = () => {
                const de = document.documentElement;
                const phone = de.classList.contains('is-android-app') || de.classList.contains('m-ui');
                if (lastPhone === null) { lastPhone = phone; return; }
                if (phone !== lastPhone) { lastPhone = phone; if (typeof currentLangDict !== 'undefined' && currentLangDict) applyTranslations(currentLangDict, document); }
            };
            chk();
            new MutationObserver(chk).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
        } catch (e) {}
        window.__tr = k => (typeof currentLangDict !== 'undefined' && currentLangDict) ? currentLangDict[platKey(currentLangDict, k)] : undefined;
        const EN_FALLBACK = {
            'contextmenu.cut': 'Cut', 'contextmenu.copy': 'Copy', 'contextmenu.paste': 'Paste', 'contextmenu.select_all': 'Select all', 'contextmenu.play_pause': 'Play / Pause', 'contextmenu.add_media': 'Add music / video', 'contextmenu.fullscreen': 'Fullscreen', 'contextmenu.share_current': 'Share current playing file', 'contextmenu.quick_settings': 'Quick Settings', 'topbar.share': 'Share', 'share.no_file': 'No file is playing to share', 'share.unsupported': 'This browser does not support sharing files', 'share.failed': 'Could not share this file', 'share.too_large': 'File is too large to share via browser ({size} MB / max 50 MB)',
            "player.error_title": "Playback error",
            "player.error_code": "Error code: {code}",
            "player.error_desc": "“{name}” may not be supported. Playback may experience some issues.",
            "player.error_google": "Learn more with Google",
            "metaeditor.field_subtitle": "Subtitle Embed",
            "metaeditor.section_subtitle": "Subtitle",
            "metaeditor.saved_subtitle": "Subtitle saved in the app (the video file itself is not modified).",
            'player.video_no_edit': "Video files don't support tag or cover editing yet",
            "settings.cat_mixer": "Equalizer",
            "mixer.preamp": "Volume boost (Preamp)",
            "mixer.preamp_desc": "Raise or lower the level before the filters, from -12 to +12 dB",
            "mixer.eq": "Equalizer",
            "mixer.eq_desc": "Turn on to apply the 5-band equalizer below",
            "mixer.preset": "Presets",
            "mixer.preset_desc": "Pick a sound style quickly, or drag each band below yourself",
            "mixer.preset_flat": "Flat",
            "mixer.preset_bass": "Bass boost",
            "mixer.preset_treble": "Bright treble",
            "mixer.preset_vocal": "Vocal boost",
            "mixer.preset_rock": "Rock",
            "mixer.preset_pop": "Pop",
            "mixer.preset_custom": "Custom",
            "mixer.balance": "Left / right balance",
            "mixer.balance_desc": "Shift the sound to the left (-100) or right (+100) speaker or earbud",
            "mixer.mono": "Mono audio",
            "mixer.mono_desc": "Merge the left and right channels into one, useful when using a single earbud",
            "mixer.compressor": "Normalize volume",
            "mixer.compressor_desc": "Squeezes the gap between quiet and loud parts and helps prevent distortion when boosting",
            "mixer.night": "Night mode",
            "mixer.night_desc": "Stronger dynamic compression to tame loud peaks and keep quiet details audible at low volume",
            "mixer.reset": "Reset equalizer",
            'metaeditor.lrc_title': '🔍 Find lyrics (lrclib.net)', 'metaeditor.lrc_placeholder': 'Song, artist...',
            'metaeditor.lrc_hint': 'Type a song name to find lyrics.', 'metaeditor.lrc_searching': 'Searching...',
            'metaeditor.lrc_none': 'No results found.', 'metaeditor.lrc_error': 'Could not reach lrclib.net. Check your connection and try again.',
            'metaeditor.lrc_instrumental': 'NO LYRICS', 'metaeditor.lrc_back': 'Back', 'metaeditor.lrc_insert': 'Insert',
            'player.locate': 'Locate current track',
            'pl.tab_artists': 'Artists', 'pl.tab_albums': 'Albums', 'pl.albums_empty': 'No albums yet.', 'pl.unknown_album': 'Unknown album', 'pl.various_artists': 'Various artists', 'pl.tab_liked': 'Liked', 'pl.tab_folders': 'Folders', 'contextmenu.info': 'Info & options', 'ss.play': 'Play', 'ss.pause': 'Pause', 'ss.add_queue': 'Add to queue', 'ss.next': 'Next', 'ss.playlist': 'Playlist', 'ss.delete': 'Delete', 'ss.set_sound': 'Set as sound', 'ss.tab_options': 'OPTIONS', 'ss.tab_info': 'INFO', 'ss.already_queue': 'This song is already in the queue', 'ss.added_queue': 'Added to queue', 'ss.is_current': 'This song is playing now', 'ss.next_done': 'Will play next', 'ss.select_playlists': 'Select playlists', 'ss.search_playlists': 'Search for playlists...', 'ss.new': 'New', 'ss.save': 'Save', 'ss.no_playlists': 'No playlists yet.', 'ss.pl_saved': 'Playlists updated', 'ss.pl_nochange': 'No changes', 'ss.need_write': 'Allow "Modify system settings", then come back and tap again', 'ss.use_as': 'Use this song as', 'ss.use_as_desc': 'Choose where Media Player should install this sound.', 'ss.cancel': 'Cancel', 'ss.ringtone': 'Phone ringtone', 'ss.ringtone_d': 'Incoming calls', 'ss.notif': 'Notification sound', 'ss.notif_d': 'Messages and app alerts', 'ss.alarm': 'Alarm sound', 'ss.alarm_d': 'Clock alarms', 'ss.installing': 'Installing sound...', 'ss.sound_done': 'Set as', 'ss.sound_fail': 'Could not set the sound', 'sel.count': '{n} file(s) selected', 'sel.cancel': 'Cancel selection', 'sel.playlist': 'Create playlist', 'sel.delete': 'Delete', 'sel.share': 'Share', 'sel.del_title': 'Delete from device', 'sel.del_msg': 'Permanently delete {n} file(s) from this device? This cannot be undone.', 'sel.del_ok': 'Delete', 'sel.del_done': 'Deleted {n} file(s)', 'sel.del_fail': 'Could not delete {n} file(s)', 'sel.del_playing': 'Cannot delete the currently playing song', 'ss.open_files': 'Open in Files', 'settings.cat_developer': 'Developer Features', 'settings.desc_developer': 'In-app console and debugging tools', 'dev.enable_console': 'Enable Developer Console', 'dev.enable_console_desc': 'Show a </> button in the 3-dot menu to open the Console, run JavaScript commands, and inspect UI overlays right inside the app.', 'dev.console_title': 'Developer Console', 'dev.console_empty': 'No logs yet. Type a JavaScript command below to run.', 'dev.console_placeholder': 'Enter JavaScript command...', 'dev.inspect_hint': 'Tap anywhere to inspect elements at that point (elementsFromPoint)', 'dev.copied': 'Logs copied', 'dev.state_copied': 'Copied', 'dev.logs': 'View native logs', 'dev.export': 'Export diagnostics', 'dev.copy_state': 'Copy app state', 'dev.bridge_test': 'Test Bridge', 'dev.reload': 'Reload page', 'dev.clear_reload': 'Clear cache & reload', 'dev.reset': 'Reset developer settings', 'dev.reset_done': 'Developer settings reset to default.', 'sel.unsupported': 'This action needs the Android app', 'pl.folders_empty': 'No folders yet.', 'pl.folder_home': 'Home', 'pl.artists_empty': 'No artists yet.', 'pl.liked_empty': 'No liked songs yet. Tap the heart next to the Lyrics button to add one.', 'player.like': 'Like',
            'metaeditor.fill_title': 'Fill in info from the lyrics?', 'metaeditor.fill_body': 'The lyrics include track info. Fill the empty fields as shown below?', 'metaeditor.fill_no': 'Don\'t fill', 'metaeditor.fill_yes': 'Fill in',
            'confirmoverwrite.field_genre': 'Genre: ', 'confirmoverwrite.field_composer': 'Composer: ', 'confirmoverwrite.field_lyric': 'Lyric Embed (read-only)',
            'lyric.search_placeholder': 'Search lyrics on LRCLIB',
            'metaeditor.saved_disk': 'Directly overwrote the original file on disk successfully!',
            'metaeditor.saved_download': 'The browser has no permission to write to the original file, so the MP3 with updated tags was downloaded automatically — use the downloaded file to replace the original if you want to keep it permanently.',
            'metaeditor.saved_success': 'Metadata saved successfully!',
            'settings.download_android': 'Download Android app',
            'android.card_title': 'Media Player for Android',
            'android.card_sub': 'Official Android App (APK) • Free & Open Source',
            'android.desc': 'Enjoy the full Media Player experience on your Android phone with a one-handed touch interface, automatic updates synced with the latest web version, and full offline support.',
            'android.f1_title': 'Background Play & Lock Screen',
            'android.f1_desc': 'Keep listening with the screen off or while switching apps, with full notification media controls.',
            'android.f2_title': 'Open With & Folder Scan',
            'android.f2_desc': 'Supports "Open with" and "Share" from other apps, plus adding entire music folders.',
            'android.f3_title': 'Material You Dynamic Color',
            'android.f3_desc': 'Automatically adapts to your Android 12+ wallpaper accent color and stays up to date automatically.',
            'android.download_btn': 'Download',
            'android.no_video_note': 'Note: The Android version of Media Player does not support video playback (audio and lyrics only).',
            'android.github_note': 'Opens the official GitHub Releases page to download MediaPlayer.apk',
            'settings.cat_experimental': 'Experimental',
            'settings.desc_experimental': 'Experimental interface options',
            'exp.new_info': 'New Other Info menu',
            'exp.new_info_desc': 'Use the phone song info sheet (bottom sheet, without the Options tab).',
            'exp.new_settings': 'New Settings menu',
            'exp.new_settings_desc': 'Use the phone Material 3 Expressive Settings layout (card list + two columns).',
            'dev.rerun_gs': 'Re-run the setup guide', 'dev.rerun_gs_desc': 'Open the Getting Started screen again from the beginning', 'dev.rerun_gs_btn': 'Re-run',
            'dev.flags': 'Flags',
            'dev.flags_desc': 'Bring back the old interfaces',
            'dev.flag_old_info': 'Old Other Info menu',
            'dev.flag_old_info_desc': 'Use the PC Info dialog (also in QuickPlay).',
            'dev.flag_old_settings': 'Old Settings menu',
            'dev.flag_old_settings_desc': 'Use the PC Settings layout.',
            'getapp.title': 'Listen better with the Android app',
            'getapp.desc': 'You are using Media Player in a browser. The app plays reliably in the background, has media notification controls and scans music on your device.',
            'getapp.f1_t': 'Reliable background playback',
            'getapp.f1_d': 'The browser will not pause your music when the screen turns off.',
            'getapp.f2_t': 'Automatic music library',
            'getapp.f2_d': 'Add whole folders, use "Open with" and share from other apps.',
            'getapp.f3_t': 'Material You dynamic color',
            'getapp.f3_d': 'Follows your Android 12+ wallpaper colors automatically.',
            'getapp.download': 'Download APK',
            'getapp.releases': 'View on GitHub',
            'getapp.continue': 'Continue on web',
            'getapp.note': 'Requires Android 8.0 or later. Allow installing apps from your browser when asked.',
            'contextmenu.more_options': 'Options',
            'player.drag_reorder': 'Drag to reorder',
            'sel.del_choose_title': 'Delete selected files',
            'sel.rem_queue_done': 'Removed {n} file(s) from queue',
            'dev.always_update': 'Always get up-to-date first',
            'dev.always_update_desc': 'Auto-reload when a new version is found. When off, the update applies on next launch.',
            'settings.cat_guide': 'How to use',
            'settings.desc_guide': 'Learn the features step by step',
            'pl.tab_home': 'Home'
        };
        async function loadLanguage(lang) {
            try {
                // Lấy file ngôn ngữ: mạng (tối đa 3 giây) -> nếu offline/chậm thì dùng bản đã lưu trong localStorage -> cuối cùng mới dùng bảng chữ dự phòng
                const LKEY = 'lang_cache_' + lang;
                let langText = null;
                try {
                    const ac = new AbortController();
                    const to = setTimeout(() => ac.abort(), 3000);
                    const res = await fetch('./language/' + lang + '.lang', { signal: ac.signal });
                    clearTimeout(to);
                    if (!res.ok) throw new Error('HTTP ' + res.status);
                    langText = await res.text();
                    try { localStorage.setItem(LKEY, langText); } catch (e) {}
                } catch (netErr) {
                    try { langText = localStorage.getItem(LKEY); } catch (e) {}
                    if (!langText) {
                        if (lang === 'en') langText = '';   // offline lần đầu: dùng EN_FALLBACK bên dưới thay vì rơi về tiếng Việt
                        else throw netErr;
                    }
                }
                currentLangDict = parseLangFile(langText);
                if (window.IS_ANDROID_APP) {
                    // Bản Android không hỗ trợ video -> bỏ chữ "video" ở các chỗ liên quan tới thêm nhạc
                    ['topbar.addmusic', 'topbar.addmusic_file', 'topbar.addmusic_folder', 'contextmenu.add_media', 'player.load_first_prompt', 'mobile.empty_desc'].forEach(k => {
                        if (typeof currentLangDict[k] === 'string') currentLangDict[k] = currentLangDict[k]
                            .replace(/ \/ video/gi, '').replace(/ hoặc video/gi, '').replace(/ or videos?/gi, '').replace(/ and videos?/gi, '')
                            .replace(/ \/ 视频/g, '').replace(/或视频/g, '').replace(/与视频/g, '')
                            .replace(/ \/ 影片/g, '').replace(/或影片/g, '').replace(/與影片/g, '');
                    });
                }
                // Phòng khi file .lang cũ còn nằm trong cache/chưa được thay: bổ sung sẵn các chữ mới (tiếng Anh)
                if (lang === 'en') Object.keys(EN_FALLBACK).forEach(k => { if (currentLangDict[k] === undefined) currentLangDict[k] = EN_FALLBACK[k]; });
                localStorage.setItem('settings_language', lang);
                document.documentElement.lang = lang;
                applyTranslationsEverywhere();
                const langSelectEl = document.getElementById('setting-language');
                if (langSelectEl) langSelectEl.value = lang;
                // Đồng bộ ngay sang Android native (QuickPlayActivity, widgets, thông báo)
                if (typeof window.__syncSettingsToNative === 'function') window.__syncSettingsToNative(lang);
                else if (window.AndroidBridge) {
                    try { if (window.AndroidBridge.setAppLanguage) window.AndroidBridge.setAppLanguage(lang); } catch (e) {}
                    try { if (window.AndroidBridge.setLanguage) window.AndroidBridge.setLanguage(lang); } catch (e) {}
                }
                // Đồng bộ luôn mã ngôn ngữ cho About/What's New/More apps nếu đang mở
                if (typeof sendThemeToChangelog === 'function') sendThemeToChangelog();
            } catch (err) {
                console.warn('Không tải được file ngôn ngữ "' + lang + '" (kiểm tra thư mục /language/ cạnh file index.html):', err);
            }
        }

        const settingLanguage = document.getElementById('setting-language');
        const gettingStartedOverlay = document.getElementById('getting-started-overlay');
        const gettingStartedIframe = document.getElementById('getting-started-iframe');

        const savedLanguage = localStorage.getItem('settings_language');
        const SUPPORTED_LANGS = ['vi', 'en', 'zh-CN', 'zh-TW'];
        function isSupportedLang(l) { return SUPPORTED_LANGS.indexOf(l) >= 0; }
        function normalizeLangCode(raw) {
            const s = String(raw || '').trim();
            if (!s) return 'en';
            if (/^vi/i.test(s)) return 'vi';
            if (/^zh/i.test(s)) {
                if (/(?:^|[-_])(tw|hk|mo|hant)(?:$|[-_])/i.test(s)) return 'zh-TW';
                return 'zh-CN';
            }
            return 'en';
        }
        function detectDefaultLanguage() {
            try {
                if (window.IS_ANDROID_APP && window.AndroidBridge && typeof window.AndroidBridge.getSystemLanguage === 'function') {
                    const sysLang = String(window.AndroidBridge.getSystemLanguage() || '').trim();
                    if (sysLang) return normalizeLangCode(sysLang);
                }
            } catch (e) {}
            try {
                const navLang = (Array.isArray(navigator.languages) && navigator.languages.length && navigator.languages[0]) || navigator.language || '';
                if (navLang) return normalizeLangCode(navLang);
            } catch (e) {}
            return 'en';
        }
        const initialLanguage = isSupportedLang(savedLanguage) ? savedLanguage : detectDefaultLanguage();

        // --- Màn hình bắt đầu (Getting Started) ---
        // Hiện lại khi F5 nếu chưa hoàn tất: cờ "pending" được đặt ngay khi hiện lần đầu.
        const gsStore = {
            get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
            set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
            del(k) { try { localStorage.removeItem(k); } catch (e) {} }
        };
        const gsDone = gsStore.get('getting_started_done') === 'true';
        const gsShouldShow = gsStore.get('getting_started_pending') === '1' ||
                             (!savedLanguage && !gsDone);
        let gsPermGateOnly = false;
        function needsAndroidPermGate() {
            if (!window.IS_ANDROID_APP || !window.AndroidBridge || typeof window.AndroidBridge.getPermissionsStatus !== 'function') return false;
            try {
                const info = JSON.parse(window.AndroidBridge.getPermissionsStatus() || '{}');
                return !info.media || info.audio === false || info.images === false || info.allFiles === false;
            } catch (e) { return false; }
        }
        function showGettingStartedOverlay() {
            gettingStartedIframe.onload = function () {
                try {
                    const cs = getComputedStyle(document.documentElement);
                    const d = gettingStartedIframe.contentDocument.documentElement;
                    d.style.setProperty('--sat', cs.getPropertyValue('--sat').trim() || '0px');
                    d.style.setProperty('--sab', cs.getPropertyValue('--sab').trim() || '0px');
                } catch (e) {}
            };
            gettingStartedIframe.src = 'getting_started.html';
            gettingStartedOverlay.style.display = 'block';
            // Đang ở màn hình Getting Started: dừng quét thư viện và tạm dừng nhạc; quét lại từ đầu khi kết thúc
            try { if (window.AndroidBridge && typeof window.AndroidBridge.cancelLibraryScan === 'function') window.AndroidBridge.cancelLibraryScan(); } catch (err) {}
            try { if (typeof window.__setMobileLibRefreshing === 'function') ['native', 'manual', 'ptr'].forEach(k => window.__setMobileLibRefreshing(false, k)); } catch (err) {}
            try { if (typeof audio !== 'undefined' && audio && !audio.paused) audio.pause(); } catch (err) {}
            try { if (window.AndroidBridge && typeof window.AndroidBridge.nativePause === 'function') window.AndroidBridge.nativePause(); } catch (err) {}
            if (typeof window.__hideLoadingImmediate === 'function') window.__hideLoadingImmediate();
        }
        function openAndroidPermGateIfNeeded() {
            if (gsShouldShow || !gsDone) return;
            if (!needsAndroidPermGate()) return;
            if (gettingStartedOverlay.style.display === 'block') return;
            gsPermGateOnly = true;
            showGettingStartedOverlay();
        }
        window.__checkAndroidPermGate = openAndroidPermGateIfNeeded;

        // Developer Features (Android) / Experimental (PC): mở lại Getting Started từ đầu
        window.__rerunGettingStarted = function () {
            try { const sc = document.getElementById('settings-close-btn'); if (sc) sc.click(); } catch (e) {}
            gsPermGateOnly = false;
            gsStore.set('getting_started_pending', '1');
            showGettingStartedOverlay();
        };
        let gsCloseTimer = 0;
        function resetGsOverlayState() {
            gettingStartedOverlay.classList.remove('gs-closing');
            gettingStartedOverlay.style.display = 'none';
            gettingStartedIframe.src = 'about:blank';
        }
        function closeGettingStarted(afterClose) {
            gsPermGateOnly = false;
            clearTimeout(gsCloseTimer);
            const runDone = () => {
                if (typeof afterClose === 'function') {
                    try { afterClose(); } catch (err) {}
                }
            };
            if (!gettingStartedOverlay || gettingStartedOverlay.style.display === 'none') {
                if (gettingStartedOverlay) gettingStartedOverlay.classList.remove('gs-closing');
                runDone();
                return;
            }
            const reduceMotion = document.documentElement.classList.contains('reduce-motion') ||
                (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
            if (reduceMotion) {
                resetGsOverlayState();
                runDone();
                return;
            }
            void gettingStartedOverlay.offsetWidth;
            gettingStartedOverlay.classList.add('gs-closing');
            gsCloseTimer = setTimeout(() => {
                resetGsOverlayState();
                runDone();
            }, 430);
        }
        function applyGsSettings(cfg) {
            if (!cfg || typeof cfg !== 'object') return;
            if (isSupportedLang(cfg.lang)) {
                settingLanguage.value = cfg.lang;
                loadLanguage(cfg.lang);
            }
            if (['system', 'light', 'dark'].includes(cfg.theme)) {
                settings.theme = cfg.theme;
                gsStore.set('settings_theme', cfg.theme);
                settingTheme.value = cfg.theme;
                applyTheme(cfg.theme);
            }
            if (typeof cfg.accent === 'string' && (accents[cfg.accent] || (cfg.accent === 'system' && window.IS_ANDROID_APP))) {
                settings.accent = cfg.accent;
                gsStore.set('settings_accent', cfg.accent);
                settingAccent.value = cfg.accent;
                applyAccentColor();
            }
            try { if (cfg.a11y && window.__a11y) window.__a11y.applyConfig(cfg.a11y); } catch (e) {}
            if (typeof cfg.seasonalEv === 'boolean' || typeof cfg.seasonalSe === 'boolean' || typeof cfg.seasonalSp === 'boolean') {
                if (typeof cfg.seasonalSp === 'boolean') { gsStore.set('settings_seasonal_splash', cfg.seasonalSp ? 'true' : 'false'); const x = document.getElementById('setting-seasonal-splash'); if (x) x.selected = cfg.seasonalSp; }
                if (typeof cfg.seasonalEv === 'boolean') { gsStore.set('settings_seasonal_events', cfg.seasonalEv ? 'true' : 'false'); const x = document.getElementById('setting-seasonal-events'); if (x) x.selected = cfg.seasonalEv; }
                if (typeof cfg.seasonalSe === 'boolean') { gsStore.set('settings_seasonal_season', cfg.seasonalSe ? 'true' : 'false'); const x = document.getElementById('setting-seasonal-season'); if (x) x.selected = cfg.seasonalSe; }
                try { if (typeof window.__applySeasonalTheme === 'function') window.__applySeasonalTheme(true); } catch (e) {}
            }
            const sc = parseInt(cfg.scale, 10);
            if (sc >= 50 && sc <= 200) {
                gsStore.set('settings_ui_scale', String(sc));
                const sl = document.getElementById('setting-ui-scale');
                const lb = document.getElementById('ui-scale-value');
                if (sl) sl.value = sc;
                if (lb) lb.textContent = sc + '%';
                applyUiScale(sc);
                if (localStorage.getItem('settings_font_scale_sync') !== 'false') {
                    gsStore.set('settings_font_scale', String(sc));
                    const fsl = document.getElementById('setting-font-scale');
                    const flb = document.getElementById('font-scale-value');
                    if (fsl) fsl.value = sc;
                    if (flb) flb.textContent = sc + '%';
                    applyFontScale(sc);
                }
            }
        }
        function sendGsInit() {
            const w = gettingStartedIframe.contentWindow;
            if (!w) return;
            let sc = parseInt(gsStore.get('settings_ui_scale'), 10);
            if (!(sc >= 50 && sc <= 200)) sc = 100;
            let font = null;
            try { font = fontPayload(); } catch (e) {}
            w.postMessage({
                type: 'gs-init',
                lang: gsStore.get('settings_language') || initialLanguage,
                theme: settings.theme,
                accent: settings.accent,
                scale: sc,
                seasonalEv: (gsStore.get('settings_seasonal_events') || gsStore.get('settings_seasonal')) !== 'false',
                seasonalSe: gsStore.get('settings_seasonal_season') === 'true',
                seasonalSp: gsStore.get('settings_seasonal_splash') !== 'false',
                a11y: (window.__a11y && window.__a11y.state) ? window.__a11y.state() : null,
                parentScale: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ui-scale')) || 1,
                accents: JSON.parse(JSON.stringify(accents)),
                isAndroidDevice: !!window.IS_ANDROID_DEVICE,
                isAndroidApp: !!window.IS_ANDROID_APP,
                permGateOnly: !!gsPermGateOnly,
                systemAccent: systemAccentHex || null,
                font
            }, '*');
        }

        if (gsShouldShow) {
            gsStore.set('getting_started_pending', '1');
            showGettingStartedOverlay();
        } else {
            openAndroidPermGateIfNeeded();
        }
        settingLanguage.value = initialLanguage;
        loadLanguage(initialLanguage);

        window.addEventListener('message', (e) => {
            const d = e.data;
            const fromGs = e.source === gettingStartedIframe.contentWindow;
            if (d && typeof d === 'object' && fromGs) {
                if (d.type === 'gs-ready') {
                    if (typeof window.__hideLoadingImmediate === 'function') window.__hideLoadingImmediate();
                    sendGsInit();
                }
                else if (d.type === 'gs-lang' && isSupportedLang(d.lang)) loadLanguage(d.lang);
                else if (d.type === 'gs-perm-gate-done') {
                    closeGettingStarted(() => {
                        if (window.AndroidBridge && typeof window.AndroidBridge.scanAllDeviceAudio === 'function') {
                            try { window.AndroidBridge.scanAllDeviceAudio(true); } catch (err) {}
                        }
                    });
                }
                else if (d.type === 'gs-prep-finish') {
                    if (typeof window.__gsPrepAfter === 'function') window.__gsPrepAfter();
                }
                else if (d.type === 'gs-imported') {
                    window.__mpGsImportedBackup = true;
                    if (d.settings) applyGsSettings(d.settings);
                }
                else if (d.type === 'gs-done') {
                    applyGsSettings(d.settings);
                    gsStore.set('getting_started_done', 'true');
                    gsStore.del('getting_started_pending');
                    const shouldScan = !!(d.settings && d.settings.scanLibrary);
                    const openGuide = !!d.openGuide;
                    const hadImport = !!window.__mpGsImportedBackup;
                    window.__mpGsImportedBackup = false;
                    if (shouldScan && !hadImport && window.IS_ANDROID_APP && gettingStartedIframe && gettingStartedIframe.contentWindow &&
                        window.AndroidBridge && typeof window.AndroidBridge.scanAllDeviceAudio === 'function' && !window.__gsPrepRunning) {
                        window.__gsPrepRunning = true;
                        const cw = gettingStartedIframe.contentWindow;
                        const post = (m) => { try { cw.postMessage(m, '*'); } catch (err) {} };
                        const baseLen = Array.isArray(window.__mobileLibrary) ? window.__mobileLibrary.length : 0;
                        let finished = false, timer = 0, safety = 0, val = 0;
                        const origDone = window.__onAndroidLibraryScanDone;
                        const finish = () => {
                            if (finished) return; finished = true;
                            clearInterval(timer); clearTimeout(safety);
                            if (window.__onAndroidLibraryScanDone === wrapped) window.__onAndroidLibraryScanDone = origDone;
                            post({ type: 'gs-prep-done' });
                        };
                        const wrapped = function () {
                            let r; try { r = origDone && origDone.apply(this, arguments); } catch (err) {}
                            setTimeout(finish, 250);
                            return r;
                        };
                        window.__onAndroidLibraryScanDone = wrapped;
                        window.__gsPrepAfter = () => {
                            window.__gsPrepRunning = false;
                            window.__gsPrepAfter = null;
                            closeGettingStarted(() => {
                                if (openGuide && typeof window.__openSettingsGuide === 'function') {
                                    setTimeout(() => { try { window.__openSettingsGuide(); } catch (err) {} }, 60);
                                }
                            });
                        };
                        post({ type: 'gs-prep-start' });
                        timer = setInterval(() => {
                            const n = (Array.isArray(window.__mobileLibrary) ? window.__mobileLibrary.length : 0) - baseLen;
                            // tổng chưa biết: tiến dần về 0.92 theo số bài đã thấy + thời gian
                            val = Math.max(val, 0.92 * (1 - Math.exp(-(Math.max(0, n) / 400))), Math.min(0.5, val + 0.004));
                            post({ type: 'gs-prep-progress', value: Math.min(0.92, val) });
                        }, 300);
                        safety = setTimeout(finish, 60000);
                        try { window.AndroidBridge.scanAllDeviceAudio(true); } catch (err) { finish(); }
                        return;
                    }
                    closeGettingStarted(() => {
                        if (hadImport) {
                            if (openGuide) {
                                try { sessionStorage.setItem('mp_open_guide_after_reload', '1'); } catch (err) {}
                            }
                            location.reload();
                            return;
                        }
                        if (shouldScan && window.AndroidBridge && typeof window.AndroidBridge.scanAllDeviceAudio === 'function') {
                            try { window.AndroidBridge.scanAllDeviceAudio(true); } catch (err) {}
                        }
                        if (openGuide && typeof window.__openSettingsGuide === 'function') {
                            setTimeout(() => { try { window.__openSettingsGuide(); } catch (err) {} }, 60);
                        }
                    });
                }
                return;
            }
            if (isSupportedLang(d)) {
                loadLanguage(d);
            } else if (d === 'tutorial done' && fromGs) {
                gsStore.set('getting_started_done', 'true');
                gsStore.del('getting_started_pending');
                if (gettingStartedOverlay && gettingStartedOverlay.style.display !== 'none' && !gettingStartedOverlay.classList.contains('gs-closing')) {
                    closeGettingStarted();
                }
            }
        });

        async function promptReloadForLanguage(lang) {
            const fb = {
                vi: ['Tải lại ứng dụng?', 'Hãy tải lại ứng dụng để áp dụng đầy đủ ngôn ngữ mới.', 'Tải lại'],
                en: ['Reload app?', 'Reload the app to fully apply the new language.', 'Reload'],
                'zh-CN': ['重新加载应用？', '请重新加载应用以完整应用新语言。', '重新加载'],
                'zh-TW': ['重新載入應用程式？', '請重新載入應用程式以完整套用新語言。', '重新載入']
            }[lang] || ['Reload app?', 'Reload the app to fully apply the new language.', 'Reload'];
            const d = currentLangDict || {};
            const title = d['lang.reload_title'] || fb[0];
            const body = d['lang.reload_body'] || fb[1];
            const okText = d['lang.reload_ok'] || fb[2];
            const ok = (typeof confirmDialog === 'function')
                ? await confirmDialog(body, okText, title)
                : confirm(title + '\n' + body);
            if (!ok) return;
            if (typeof window.__reloadWithOverlay === 'function') {
                window.__reloadWithOverlay();
            } else {
                location.reload();
            }
        }

        settingLanguage.addEventListener('change', async (e) => {
            const nextLang = e.target.value;
            const prevLang = localStorage.getItem('settings_language') || initialLanguage;
            if (!nextLang || nextLang === prevLang) return;
            await loadLanguage(nextLang);
            promptReloadForLanguage(nextLang);
        });

        // --- CHƯƠNG TRÌNH ĐIỀU KHIỂN SETTINGS ---
        const settingsBtn = document.getElementById('settings-btn');
        const settingsOverlay = document.getElementById('settings-overlay');
        const settingsDialog = document.getElementById('settings-dialog');
        const settingsCloseBtn = document.getElementById('settings-close-btn');

        const settingMainLyric = document.getElementById('setting-main-lyric');
        const settingPipLyric = document.getElementById('setting-pip-lyric');
        const settingFsLyric = document.getElementById('setting-fs-lyric');
        const perfPreset = document.getElementById('perf-preset');
        const perfMotionSystem = document.getElementById('perf-motion-system');
        const perfMotionSwitch = document.getElementById('perf-motion');
        const perfSwitches = { motion: 'perf-motion', glass: 'perf-glass', albumBlur: 'perf-album-blur', visualizer: 'perf-visualizer' };
        function syncPerfUI() {
            const followSys = !!settings.perf.motionSystem;
            if (perfMotionSystem) perfMotionSystem.checked = followSys;
            for (const [k, id] of Object.entries(perfSwitches)) {
                const sw = document.getElementById(id);
                if (!sw) continue;
                if (k === 'motion') {
                    sw.selected = followSys ? !isSystemReduceMotion() : !!settings.perf.motion;
                    sw.disabled = followSys;
                    sw.style.opacity = followSys ? '0.45' : '';
                    sw.style.pointerEvents = followSys ? 'none' : '';
                } else {
                    sw.selected = !!settings.perf[k];
                }
            }
            perfPreset.value = perfPresetOf(settings.perf);
        }
        window.__syncPerfUI = syncPerfUI;
        syncPerfUI();
        if (perfMotionSystem) {
            perfMotionSystem.addEventListener('change', () => {
                const checked = !!perfMotionSystem.checked;
                settings.perf.motionSystem = checked;
                if (!checked) {
                    settings.perf.motion = !isSystemReduceMotion();
                }
                localStorage.setItem('settings_perf', JSON.stringify(settings.perf));
                syncPerfUI();
                applyMotionEffectSettings();
            });
        }
        for (const [k, id] of Object.entries(perfSwitches)) {
            document.getElementById(id).addEventListener('change', (e) => {
                if (k === 'motion' && settings.perf.motionSystem) return;
                settings.perf[k] = e.target.selected;
                localStorage.setItem('settings_perf', JSON.stringify(settings.perf));
                perfPreset.value = perfPresetOf(settings.perf);
                applyMotionEffectSettings();
            });
        }
        perfPreset.addEventListener('change', (e) => {
            const v = e.target.value;
            if (!PERF_PRESETS[v]) return;     // "Tuỳ chỉnh": giữ nguyên các công tắc hiện tại
            settings.perf = Object.assign({}, PERF_PRESETS[v], { motionSystem: true });
            localStorage.setItem('settings_perf', JSON.stringify(settings.perf));
            syncPerfUI();
            applyMotionEffectSettings();
        });
        const settingWakeLock = document.getElementById('setting-wake-lock');
        const settingDynamicAccent = document.getElementById('setting-dynamic-accent');
        const settingTheme = document.getElementById('setting-theme');
        const settingAccent = document.getElementById('setting-accent');
        if (window.IS_ANDROID_APP) {
            settingAccent.insertAdjacentHTML('afterbegin', '<md-select-option value="system"><div slot="headline" data-i18n="settings.accent_system">Hệ thống (System)</div></md-select-option>');
            try { applyTranslations(currentLangDict, settingAccent); } catch (e) {}
        }

        settingMainLyric.selected = settings.showMainLyric;
        settingPipLyric.selected = settings.showPipLyric;
        settingFsLyric.selected = settings.showFsLyric;
        settingWakeLock.selected = settings.wakeLockEnabled;
        settingDynamicAccent.selected = settings.dynamicAccent;
        settingTheme.value = settings.theme;
        settingAccent.value = settings.accent;

        settingMainLyric.addEventListener('change', (e) => {
            settings.showMainLyric = e.target.selected;
            localStorage.setItem('settings_show_main_lyric', settings.showMainLyric);
            applyLyricVisibility();
        });

        settingPipLyric.addEventListener('change', (e) => {
            settings.showPipLyric = e.target.selected;
            localStorage.setItem('settings_show_pip_lyric', settings.showPipLyric);
            applyLyricVisibility();
            updatePiPUI();
        });

        settingFsLyric.addEventListener('change', (e) => {
            settings.showFsLyric = e.target.selected;
            localStorage.setItem('settings_show_fs_lyric', settings.showFsLyric);
            applyLyricVisibility();
        });

        settingWakeLock.addEventListener('change', (e) => {
            settings.wakeLockEnabled = e.target.selected;
            localStorage.setItem('settings_wake_lock', settings.wakeLockEnabled);
            // Nếu đang ở Full screen mà người dùng tắt/bật công tắc ngay lúc đó -> áp dụng ngay
            if (document.body.classList.contains('fullscreen-active')) {
                if (settings.wakeLockEnabled) requestWakeLock();
                else releaseWakeLock();
            }
        });

        settingDynamicAccent.addEventListener('change', (e) => {
            settings.dynamicAccent = e.target.selected;
            localStorage.setItem('settings_dynamic_accent', settings.dynamicAccent);
            clearDynamicAccentTimer();
            if (settings.dynamicAccent) {
                const t = playlist[currentIndex];
                if (t && t.cover && !audio.paused && !audio.ended) refreshDynamicAccent(t);
                else { dynamicAccentHex = null; applyAccentColor(); }
            } else {
                dynamicAccentHex = null;
                applyAccentColor();
            }
        });

        // --- Bộ trộn âm thanh: giao diện ---
        {
            const $ = id => document.getElementById(id);
            const fmtDb = v => (v > 0 ? '+' : '') + v + ' dB';
            const fmtBal = v => v === 0 ? 'C' : (v < 0 ? 'L ' + (-v) : 'R ' + v);
            const preS = $('mixer-preamp'), balS = $('mixer-balance'), eqOn = $('mixer-eq-on'), monoS = $('mixer-mono'), compS = $('mixer-comp'), nightS = $('mixer-night'), presetS = $('mixer-preset');
            const eqS = [0,1,2,3,4].map(i => $('mixer-eq-' + i));
            function sync() {
                preS.value = mixer.preamp; $('mixer-preamp-val').textContent = fmtDb(mixer.preamp);
                balS.value = mixer.balance; $('mixer-balance-val').textContent = fmtBal(mixer.balance);
                eqOn.selected = mixer.eqOn; monoS.selected = mixer.mono; compS.selected = mixer.comp; if (nightS) nightS.selected = !!mixer.night;
                eqS.forEach((sl, i) => { sl.value = mixer.eq[i]; $('mixer-eq-' + i + '-val').textContent = fmtDb(mixer.eq[i]); sl.disabled = !mixer.eqOn; });
                $('mixer-bands').style.opacity = mixer.eqOn ? '' : '.45';
                presetS.disabled = !mixer.eqOn;
                presetS.value = mixer.preset;
            }
            function changed() { mixerSave(); if (!audioCtx) { try { initVisualizer(); } catch (e) {} } mixerApply(); }
            function detectPreset() {
                const k = Object.keys(MIXER_PRESETS).find(n => MIXER_PRESETS[n].every((v, i) => v === mixer.eq[i]));
                mixer.preset = k || 'custom';
            }
            preS.addEventListener('input', () => { mixer.preamp = +preS.value; $('mixer-preamp-val').textContent = fmtDb(mixer.preamp); changed(); });
            balS.addEventListener('input', () => { mixer.balance = +balS.value; $('mixer-balance-val').textContent = fmtBal(mixer.balance); changed(); });
            eqS.forEach((sl, i) => sl.addEventListener('input', () => {
                mixer.eq[i] = +sl.value; $('mixer-eq-' + i + '-val').textContent = fmtDb(mixer.eq[i]);
                detectPreset(); presetS.value = mixer.preset; changed();
            }));
            eqOn.addEventListener('change', () => { mixer.eqOn = eqOn.selected; sync(); changed(); });
            monoS.addEventListener('change', () => { mixer.mono = monoS.selected; changed(); });
            compS.addEventListener('change', () => { mixer.comp = compS.selected; changed(); });
            if (nightS) nightS.addEventListener('change', () => { mixer.night = nightS.selected; changed(); });
            presetS.addEventListener('change', () => {
                const v = presetS.value;
                if (MIXER_PRESETS[v]) { mixer.eq = MIXER_PRESETS[v].slice(); mixer.preset = v; sync(); changed(); }
            });
            $('mixer-reset-btn').addEventListener('click', () => { mixer = JSON.parse(JSON.stringify(MIXER_DEFAULT)); sync(); changed(); });
            sync();
        }

        settingTheme.addEventListener('change', (e) => {
            settings.theme = e.target.value;
            localStorage.setItem('settings_theme', settings.theme);
            applyTheme(settings.theme);
            if (typeof sendThemeToChangelog === 'function') sendThemeToChangelog();
        });

        // Đăng ký tương tác đổi Accent Color điểm nhấn
        settingAccent.addEventListener('change', (e) => {
            settings.accent = e.target.value;
            localStorage.setItem('settings_accent', settings.accent);
            applyAccentColor();
        });

        window.__mcpSettingsApi = {
            get: () => {
                const isMobile = !!(window.IS_ANDROID_APP || document.documentElement.classList.contains('m-ui'));
                const uiPct = parseInt(localStorage.getItem('settings_ui_scale'), 10);
                const fontPct = parseInt(localStorage.getItem('settings_font_scale'), 10);
                const res = {
                    language: localStorage.getItem('settings_language') || 'vi',
                    theme: settings.theme,
                    accent: settings.accent,
                    dynamicAccent: !!settings.dynamicAccent,
                    showMainLyric: !!settings.showMainLyric,
                    perfPreset: perfPresetOf(settings.perf),
                    perf: Object.assign({}, settings.perf),
                    uiScale: (uiPct >= 50 && uiPct <= 200) ? uiPct : 100,
                    fontScale: (fontPct >= 50 && fontPct <= 200) ? fontPct : 100
                };
                if (!isMobile) res.wakeLockEnabled = !!settings.wakeLockEnabled;
                return res;
            },
            update: (patch) => {
                if (!patch || typeof patch !== 'object') return window.__mcpSettingsApi.get();
                const isMobile = !!(window.IS_ANDROID_APP || document.documentElement.classList.contains('m-ui'));
                if (isSupportedLang(patch.language)) {
                    settingLanguage.value = patch.language;
                    loadLanguage(patch.language);
                }
                if (['system', 'light', 'dark'].includes(patch.theme)) {
                    settings.theme = patch.theme;
                    localStorage.setItem('settings_theme', settings.theme);
                    settingTheme.value = settings.theme;
                    applyTheme(settings.theme);
                    if (typeof sendThemeToChangelog === 'function') sendThemeToChangelog();
                }
                if (typeof patch.accent === 'string' && (accents[patch.accent] || (patch.accent === 'system' && window.IS_ANDROID_APP))) {
                    settings.accent = patch.accent;
                    localStorage.setItem('settings_accent', settings.accent);
                    settingAccent.value = settings.accent;
                    applyAccentColor();
                }
                if (typeof patch.dynamicAccent === 'boolean') {
                    settings.dynamicAccent = patch.dynamicAccent;
                    localStorage.setItem('settings_dynamic_accent', settings.dynamicAccent);
                    if (settingDynamicAccent) settingDynamicAccent.selected = settings.dynamicAccent;
                    if (!settings.dynamicAccent) { dynamicAccentHex = null; applyAccentColor(); }
                    else {
                        const t = playlist[currentIndex];
                        if (t && t.cover && !audio.paused && !audio.ended) refreshDynamicAccent(t);
                    }
                }
                if (typeof patch.showMainLyric === 'boolean') {
                    settings.showMainLyric = patch.showMainLyric;
                    localStorage.setItem('settings_show_main_lyric', settings.showMainLyric);
                    if (settingMainLyric) settingMainLyric.selected = settings.showMainLyric;
                    applyLyricVisibility();
                }
                if (!isMobile && typeof patch.wakeLockEnabled === 'boolean') {
                    settings.wakeLockEnabled = patch.wakeLockEnabled;
                    localStorage.setItem('settings_wake_lock', settings.wakeLockEnabled);
                    if (settingWakeLock) settingWakeLock.selected = settings.wakeLockEnabled;
                    if (document.body.classList.contains('fullscreen-active')) {
                        if (settings.wakeLockEnabled) requestWakeLock();
                        else releaseWakeLock();
                    }
                }
                if (typeof patch.perfPreset === 'string' && PERF_PRESETS[patch.perfPreset]) {
                    settings.perf = Object.assign({}, PERF_PRESETS[patch.perfPreset], { motionSystem: true });
                    localStorage.setItem('settings_perf', JSON.stringify(settings.perf));
                    syncPerfUI();
                    applyMotionEffectSettings();
                } else if (patch.perf && typeof patch.perf === 'object') {
                    ['motion', 'glass', 'albumBlur', 'visualizer', 'motionSystem'].forEach(k => {
                        if (typeof patch.perf[k] === 'boolean') settings.perf[k] = patch.perf[k];
                    });
                    localStorage.setItem('settings_perf', JSON.stringify(settings.perf));
                    syncPerfUI();
                    applyMotionEffectSettings();
                }
                const uiSc = parseInt(patch.uiScale, 10);
                if (uiSc >= 50 && uiSc <= 200) {
                    localStorage.setItem('settings_ui_scale', String(uiSc));
                    const sl = document.getElementById('setting-ui-scale');
                    const lb = document.getElementById('ui-scale-value');
                    if (sl) sl.value = uiSc;
                    if (lb) lb.textContent = uiSc + '%';
                    applyUiScale(uiSc);
                }
                const fontSc = parseInt(patch.fontScale, 10);
                if (fontSc >= 50 && fontSc <= 200) {
                    localStorage.setItem('settings_font_scale_sync', 'false');
                    localStorage.setItem('settings_font_scale', String(fontSc));
                    const scb = document.getElementById('setting-font-scale-sync');
                    const fsl = document.getElementById('setting-font-scale');
                    const flb = document.getElementById('font-scale-value');
                    if (scb) scb.checked = false;
                    if (fsl) { fsl.disabled = false; fsl.value = fontSc; }
                    if (flb) flb.textContent = fontSc + '%';
                    applyFontScale(fontSc);
                }
                return window.__mcpSettingsApi.get();
            }
        };


        // --- Kích thước giao diện & Cỡ chữ (áp dụng khi thả thanh trượt để tránh giật) + Phông chữ ---
        {
            const uiSlider = document.getElementById('setting-ui-scale');
            const uiLabel = document.getElementById('ui-scale-value');
            const fontSlider = document.getElementById('setting-font-scale');
            const fontLabel = document.getElementById('font-scale-value');
            const fontScaleCtrl = document.getElementById('setting-font-scale-ctrl');
            const syncCheckbox = document.getElementById('setting-font-scale-sync');

            let uiPct = parseInt(localStorage.getItem('settings_ui_scale'), 10);
            if (!(uiPct >= 50 && uiPct <= 200)) uiPct = 100;
            uiSlider.value = uiPct;
            uiLabel.textContent = uiPct + '%';

            let isSync = localStorage.getItem('settings_font_scale_sync') !== 'false';
            syncCheckbox.checked = isSync;

            let fontPct;
            if (isSync) {
                fontPct = uiPct;
            } else {
                fontPct = parseInt(localStorage.getItem('settings_font_scale'), 10);
                if (!(fontPct >= 50 && fontPct <= 200)) fontPct = 100;
            }
            fontSlider.value = fontPct;
            fontLabel.textContent = fontPct + '%';

            function updateSyncUI(synced) {
                fontSlider.disabled = synced;
                if (fontScaleCtrl) {
                    fontScaleCtrl.style.opacity = synced ? '0.38' : '1';
                    fontScaleCtrl.style.pointerEvents = synced ? 'none' : '';
                    fontScaleCtrl.style.filter = synced ? 'grayscale(0.8)' : 'none';
                    fontScaleCtrl.style.transition = 'opacity 0.2s ease, filter 0.2s ease';
                }
                if (synced) {
                    fontSlider.value = uiSlider.value;
                    fontLabel.textContent = uiSlider.value + '%';
                    localStorage.setItem('settings_font_scale', uiSlider.value);
                    applyFontScale(parseInt(uiSlider.value, 10));
                }
            }

            updateSyncUI(isSync);

            syncCheckbox.addEventListener('change', () => {
                const checked = !!syncCheckbox.checked;
                localStorage.setItem('settings_font_scale_sync', String(checked));
                updateSyncUI(checked);
                if (!checked) {
                    applyFontScale(parseInt(fontSlider.value, 10));
                }
            });

            uiSlider.addEventListener('input', () => {
                uiLabel.textContent = uiSlider.value + '%';
                if (syncCheckbox.checked) {
                    fontSlider.value = uiSlider.value;
                    fontLabel.textContent = uiSlider.value + '%';
                }
            });

            uiSlider.addEventListener('change', () => {
                localStorage.setItem('settings_ui_scale', uiSlider.value);
                applyUiScale(parseInt(uiSlider.value, 10));
                if (syncCheckbox.checked) {
                    localStorage.setItem('settings_font_scale', uiSlider.value);
                    applyFontScale(parseInt(uiSlider.value, 10));
                }
            });

            fontSlider.addEventListener('input', () => {
                fontLabel.textContent = fontSlider.value + '%';
            });

            fontSlider.addEventListener('change', () => {
                localStorage.setItem('settings_font_scale', fontSlider.value);
                applyFontScale(parseInt(fontSlider.value, 10));
            });

            initFontUI();
        }

        // --- Sao lưu & Khôi phục dữ liệu (Export / Import JSON) ---
        (function initBackupRestoreUI() {
            const exportBtn = document.getElementById('settings-export-data-btn');
            const importBtn = document.getElementById('settings-import-data-btn');
            const importInput = document.getElementById('settings-import-data-input');
            if (!exportBtn || !importBtn || !importInput) return;

            const trB = (k, fb) => (currentLangDict && currentLangDict[k]) || fb;
            // Tệp sao lưu CHỈ gồm: cài đặt, API key (mã hoá), danh sách phát (kèm bài yêu thích) và lời đã dịch.
            // Không lưu lịch sử nghe, thống kê, bộ nhớ đệm, hàng đợi... (khôi phục ở máy khác không cần và làm tệp phình to).
            const MP_PREFIXES = ['settings_', 'mp_flag_', 'mp_exp_', 'm_playlists'];
            const MP_EXACT = new Set([
                'mp_ai_integration_v1', 'mp_ai_lyric_show_v1', 'mp_ai_lyric_trans_v1',                 // AI: cấu hình (API key), bật/tắt lời dịch, lời đã dịch
                'mp_mobile_playlists_v1', 'mp_playlists_v1', 'custom_playlists',                         // danh sách phát
                'mp_liked_v1', 'liked_tracks', 'liked_songs',                                            // bài yêu thích
                'mp_radio_favs_v1',                                                                      // đài Radio yêu thích
                'mp_library_cfg_v1', 'mp_always_up_to_date', 'mp_dev_console', 'a11y_prefs_v1'                        // thiết lập thư viện / dev
            ]);
            const isMpKey = (k) => {
                if (!k || k.startsWith('getting_started_')) return false;
                if (MP_EXACT.has(k)) return true;
                return MP_PREFIXES.some(p => k.startsWith(p));
            };


            // --- Mã hoá API key khi sao lưu (AES-GCM, khoá dẫn xuất từ mật khẩu bằng PBKDF2) ---
            const AI_CFG_LS = 'mp_ai_integration_v1';
            const b64e = (u8) => { let s = ''; u8.forEach(b => { s += String.fromCharCode(b); }); return btoa(s); };
            const b64d = (str) => Uint8Array.from(atob(str), c => c.charCodeAt(0));
            async function deriveBackupKey(pw, salt, iter) {
                const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveKey']);
                return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
            }
            async function encryptSecret(obj, pw) {
                const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12)), iter = 200000;
                const key = await deriveBackupKey(pw, salt, iter);
                const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(obj))));
                return { v: 1, alg: 'AES-GCM', kdf: 'PBKDF2-SHA256', iter, salt: b64e(salt), iv: b64e(iv), data: b64e(ct) };
            }
            async function decryptSecret(box, pw) {
                const key = await deriveBackupKey(pw, b64d(box.salt), box.iter || 200000);
                const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64d(box.iv) }, key, b64d(box.data));
                return JSON.parse(new TextDecoder().decode(pt));
            }
            // --- .mepl = tệp ZIP: settings.json (cài đặt), key.enc (API key đã mã hoá), wallpaper.* (hình nền app) ---
            const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); t[n] = c >>> 0; } return t; })();
            const crc32 = (u8) => { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = CRC_T[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
            function zipStore(entries) {
                const enc = new TextEncoder(), chunks = [], central = [];
                let off = 0;
                const d = new Date();
                const dosTime = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
                const dosDate = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
                entries.forEach((e) => {
                    const name = enc.encode(e.name), data = e.data, crc = crc32(data);
                    const lh = new DataView(new ArrayBuffer(30));
                    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
                    lh.setUint16(10, dosTime, true); lh.setUint16(12, dosDate, true); lh.setUint32(14, crc, true);
                    lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true); lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
                    chunks.push(new Uint8Array(lh.buffer), name, data);
                    const ch = new DataView(new ArrayBuffer(46));
                    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true);
                    ch.setUint16(12, dosTime, true); ch.setUint16(14, dosDate, true); ch.setUint32(16, crc, true);
                    ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true); ch.setUint16(28, name.length, true);
                    ch.setUint32(42, off, true);
                    central.push(new Uint8Array(ch.buffer), name);
                    off += 30 + name.length + data.length;
                });
                let cdSize = 0; central.forEach((c) => { cdSize += c.length; });
                const eo = new DataView(new ArrayBuffer(22));
                eo.setUint32(0, 0x06054b50, true); eo.setUint16(8, entries.length, true); eo.setUint16(10, entries.length, true);
                eo.setUint32(12, cdSize, true); eo.setUint32(16, off, true);
                const all = chunks.concat(central, [new Uint8Array(eo.buffer)]);
                let total = 0; all.forEach((c) => { total += c.length; });
                const out = new Uint8Array(total); let p = 0; all.forEach((c) => { out.set(c, p); p += c.length; });
                return out;
            }
            const isZip = (u8) => u8.length > 22 && u8[0] === 0x50 && u8[1] === 0x4B && (u8[2] === 3 || u8[2] === 5);
            async function zipRead(u8) {
                const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
                let e = -1;
                for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) { if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; } }
                if (e < 0) throw new Error('bad_zip');
                const n = dv.getUint16(e + 10, true); let p = dv.getUint32(e + 16, true);
                const dec = new TextDecoder(), files = {};
                for (let k = 0; k < n; k++) {
                    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('bad_zip');
                    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
                    const nl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lo = dv.getUint32(p + 42, true);
                    const name = dec.decode(u8.subarray(p + 46, p + 46 + nl));
                    const lnl = dv.getUint16(lo + 26, true), lel = dv.getUint16(lo + 28, true), ds = lo + 30 + lnl + lel;
                    let data = u8.subarray(ds, ds + csize);
                    if (method === 8) {
                        if (typeof DecompressionStream !== 'function') throw new Error('no_inflate');
                        data = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
                    } else if (method !== 0) throw new Error('bad_method');
                    files[name] = data;
                    p += 46 + nl + el + cl;
                }
                return files;
            }
            const WP_MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif' };
            const wpExt = (type) => (type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : type === 'image/avif' ? 'avif' : type === 'image/gif' ? 'gif' : 'jpg');
            // Đọc tệp sao lưu (ZIP .mepl mới hoặc JSON cũ) -> đối tượng raw dùng cho restoreFromRaw
            async function parseBackupBuffer(buf) {
                const u8 = new Uint8Array(buf);
                if (!isZip(u8)) return JSON.parse(new TextDecoder().decode(u8));
                const f = await zipRead(u8);
                if (!f['settings.json']) throw new Error('bad_schema');
                const raw = JSON.parse(new TextDecoder().decode(f['settings.json']));
                if (f['key.enc']) { try { raw.secure = JSON.parse(new TextDecoder().decode(f['key.enc'])); } catch (e) {} }
                const wn = Object.keys(f).find((n) => /^wallpaper\.[a-z0-9]+$/i.test(n));
                if (wn) raw._wallpaperBlob = new Blob([f[wn]], { type: WP_MIME[wn.split('.').pop().toLowerCase()] || 'image/jpeg' });
                raw._fromZip = true;
                return raw;
            }
            window.__parseBackupBuffer = parseBackupBuffer;
            const bytesToB64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
            // Hộp thoại nhập mật khẩu -> Promise<string|null> (null = bỏ qua / huỷ)
            function askBackupPassword(title, body, okText, skipText) {
                return new Promise((resolve) => {
                    const old = document.getElementById('backup-pw-dialog'); if (old) old.remove();
                    const dlg = document.createElement('md-dialog');
                    dlg.id = 'backup-pw-dialog';
                    dlg.style.cssText = 'max-width:min(94vw,420px); font-family:var(--app-font);';
                    const esc = (x) => String(x).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
                    dlg.innerHTML = `<div slot="headline">${esc(title)}</div>
                        <div slot="content" style="display:flex;flex-direction:column;gap:14px;font-size:14px;line-height:21px;">
                            <div>${esc(body)}</div>
                            <md-outlined-text-field id="backup-pw-input" type="password" label="${esc(trB('settings.backup_pw_label', 'Mật khẩu'))}" style="width:100%;"></md-outlined-text-field>
                        </div>
                        <div slot="actions">
                            <md-text-button id="backup-pw-skip" type="button">${esc(skipText)}</md-text-button>
                            <md-filled-button id="backup-pw-ok" type="button">${esc(okText)}</md-filled-button>
                        </div>`;
                    document.body.appendChild(dlg);
                    let result = null;
                    const input = dlg.querySelector('#backup-pw-input');
                    const ok = () => { const v = input.value || ''; if (!v) { try { input.focus(); } catch (e) {} return; } result = v; dlg.close(); };
                    dlg.querySelector('#backup-pw-ok').addEventListener('click', ok);
                    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') ok(); });
                    dlg.querySelector('#backup-pw-skip').addEventListener('click', () => dlg.close());
                    dlg.addEventListener('closed', () => { setTimeout(() => dlg.remove(), 300); resolve(result); });
                    dlg.show();
                    setTimeout(() => { try { input.focus(); } catch (e) {} }, 250);
                });
            }

            async function buildBackupPayload() {
                const ls = {};
                try {
                    for (let i = 0; i < localStorage.length; i++) {
                        const k = localStorage.key(i);
                        if (!isMpKey(k)) continue;
                        const v = localStorage.getItem(k);
                        if (typeof v === 'string') ls[k] = v;
                    }
                } catch (e) {}
                let excludedDirs = null;
                try {
                    if (window.AndroidBridge && typeof window.AndroidBridge.getExcludedDirectoriesJson === 'function') {
                        const parsed = JSON.parse(window.AndroidBridge.getExcludedDirectoriesJson() || '[]');
                        if (Array.isArray(parsed)) excludedDirs = parsed;
                    }
                } catch (e) {}
                const payload = {
                    app: 'MediaPlayer',
                    schema: 1,
                    exportedAt: new Date().toISOString(),
                    platform: window.IS_ANDROID_APP ? 'android' : 'pc',
                    localStorage: ls
                };
                if (excludedDirs) payload.excludedDirs = excludedDirs;
                // API key KHÔNG bao giờ ghi dạng thường: hỏi mật khẩu để mã hoá, bỏ qua thì tệp không chứa API key
                try {
                    const cfg = ls[AI_CFG_LS] ? JSON.parse(ls[AI_CFG_LS]) : null;
                    if (cfg && typeof cfg.apiKey === 'string' && cfg.apiKey) {
                        const secretKey = cfg.apiKey;
                        delete cfg.apiKey;
                        ls[AI_CFG_LS] = JSON.stringify(cfg);
                        const pw = (window.crypto && crypto.subtle) ? await askBackupPassword(
                            trB('settings.backup_pw_title_export', 'Mã hoá API key'),
                            trB('settings.backup_pw_body_export', 'Đặt mật khẩu để mã hoá API key trong tệp sao lưu. Cần nhập lại mật khẩu này khi khôi phục. Bỏ qua thì tệp sẽ không chứa API key.'),
                            trB('settings.backup_pw_ok_export', 'Mã hoá'),
                            trB('settings.backup_pw_skip_export', 'Bỏ qua API key')
                        ) : null;
                        if (pw) payload.secure = await encryptSecret({ apiKey: secretKey }, pw);
                    }
                } catch (e) {}
                return payload;
            }


            function showLegacyExportGuide(jsonText, fileName) {
                let dlg = document.getElementById('export-guide-dialog');
                if (dlg) dlg.remove();
                dlg = document.createElement('md-dialog');
                dlg.id = 'export-guide-dialog';
                dlg.style.cssText = 'max-width:min(94vw,480px); font-family:var(--app-font);';
                const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
                dlg.innerHTML = `
                    <div slot="headline">${esc(trB('settings.export_guide_title', 'Phiên bản app này chưa hỗ trợ lưu tệp'))}</div>
                    <div slot="content" style="display:flex;flex-direction:column;gap:12px;font-size:14px;line-height:21px;">
                        <div>${esc(trB('settings.export_guide_intro', 'Bạn có thể tạo tệp sao lưu thủ công bằng ứng dụng quản lý tệp theo các bước sau, hoặc cập nhật app lên bản mới nhất để lưu thẳng vào Downloads/MediaPlayer.'))}</div>
                        <ol style="margin:0;padding-left:20px;display:flex;flex-direction:column;gap:6px;">
                            <li>${esc(trB('settings.export_guide_s1', 'Cài ứng dụng "Material Files" (tác giả Hai Zhang) từ Google Play, rồi mở và cấp quyền truy cập bộ nhớ.'))} <a href="https://play.google.com/store/apps/details?id=me.zhanghai.android.files" target="_blank" rel="noopener" style="color:var(--md-sys-color-primary);font-weight:600;">${esc(trB('settings.export_guide_open_store', 'Mở trên Google Play'))}</a></li>
                            <li>${esc(trB('settings.export_guide_s2', 'Đi vào thư mục bạn muốn lưu, bấm nút + rồi chọn tạo tệp (Create file).'))}</li>
                            <li>${esc(trB('settings.export_guide_s3', 'Đặt tên tệp có đuôi .mepl, ví dụ:'))} <b style="word-break:break-all;">${esc(fileName)}</b></li>
                            <li>${esc(trB('settings.export_guide_s4', 'Mở tệp vừa tạo, bấm "Sao chép dữ liệu" ở đây rồi dán nội dung vào và lưu lại.'))}</li>
                            <li>${esc(trB('settings.export_guide_s5', 'Khi cần khôi phục, vào Cài đặt → Nhập dữ liệu và chọn tệp đó.'))}</li>
                        </ol>
                        <textarea id="export-guide-text" readonly rows="5" style="width:100%;box-sizing:border-box;border-radius:12px;border:1px solid var(--md-sys-color-outline-variant);background:var(--md-sys-color-surface-container-high, transparent);color:var(--md-sys-color-on-surface);padding:10px;font:12px/16px ui-monospace,Menlo,Consolas,monospace;resize:none;"></textarea>
                    </div>
                    <div slot="actions">
                        <md-text-button id="export-guide-close" type="button">${esc(trB('settings.export_guide_close', 'Đóng'))}</md-text-button>
                        <md-filled-button id="export-guide-copy" type="button">${esc(trB('settings.export_guide_copy', 'Sao chép dữ liệu'))}</md-filled-button>
                    </div>`;
                document.body.appendChild(dlg);
                const ta = dlg.querySelector('#export-guide-text');
                ta.value = jsonText;
                dlg.querySelector('#export-guide-close').addEventListener('click', () => dlg.close());
                dlg.querySelector('#export-guide-copy').addEventListener('click', async () => {
                    let ok = false;
                    try { if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(jsonText); ok = true; } } catch (e) {}
                    if (!ok) { try { ta.focus(); ta.select(); ok = document.execCommand('copy'); } catch (e) {} }
                    showToast(ok ? trB('settings.export_guide_copied', 'Đã sao chép dữ liệu sao lưu.') : trB('settings.export_guide_copy_fail', 'Không sao chép được, hãy nhấn giữ trong ô văn bản để chọn và sao chép.'), ok ? 'content_copy' : 'error', 3500);
                });
                dlg.addEventListener('closed', () => setTimeout(() => dlg.remove(), 300));
                dlg.show();
            }

            exportBtn.addEventListener('click', async () => {
                try {
                    const payload = await buildBackupPayload();
                    const now = new Date();
                    const p2 = (n) => String(n).padStart(2, '0');
                    const fileName = `mediaplayer-backup-${now.getFullYear()}-${p2(now.getMonth() + 1)}-${p2(now.getDate())}_${p2(now.getHours())}-${p2(now.getMinutes())}.mepl`;
                    const AB = window.IS_ANDROID_APP ? window.AndroidBridge : null;
                    const canBytes = !!(AB && typeof AB.saveBackupBytes === 'function');

                    // APK cũ chưa nhận được tệp nhị phân: giữ định dạng JSON cũ (vẫn khôi phục được)
                    if (window.IS_ANDROID_APP && !canBytes) {
                        const jsonText = JSON.stringify(payload, null, 2);
                        if (AB && typeof AB.saveBackupFile === 'function') {
                            const savedPath = AB.saveBackupFile(fileName, jsonText);
                            if (savedPath) { showToast(trB('settings.export_saved', 'Đã lưu bản sao lưu vào {path}').replace('{path}', savedPath), 'download_done', 4500); return; }
                        }
                        showLegacyExportGuide(jsonText, fileName);
                        return;
                    }

                    // Định dạng mới: ZIP gồm settings.json + key.enc (nếu có API key) + wallpaper.* (nếu có hình nền)
                    const enc = new TextEncoder();
                    const secure = payload.secure; delete payload.secure;
                    payload.format = 'zip-v2';
                    const entries = [{ name: 'settings.json', data: enc.encode(JSON.stringify(payload, null, 2)) }];
                    if (secure) entries.push({ name: 'key.enc', data: enc.encode(JSON.stringify(secure, null, 2)) });
                    try {
                        const wp = window.__wallpaperIO && await window.__wallpaperIO.get();
                        if (wp && wp.size) entries.push({ name: 'wallpaper.' + wpExt(wp.type), data: new Uint8Array(await wp.arrayBuffer()) });
                    } catch (e) {}
                    const bytes = zipStore(entries);

                    if (canBytes) {
                        const savedPath = AB.saveBackupBytes(fileName, bytesToB64(bytes));
                        if (savedPath) { showToast(trB('settings.export_saved', 'Đã lưu bản sao lưu vào {path}').replace('{path}', savedPath), 'download_done', 4500); return; }
                    }
                    if (window.IS_ANDROID_APP && navigator.share && typeof File === 'function') {
                        try {
                            const f = new File([bytes], fileName, { type: 'application/octet-stream' });
                            if (!navigator.canShare || navigator.canShare({ files: [f] })) {
                                await navigator.share({ files: [f], title: fileName });
                                showToast(trB('settings.export_done', 'Đã xuất tệp sao lưu thành công.'), 'download_done', 3500);
                                return;
                            }
                        } catch (shareErr) {
                            if (shareErr && shareErr.name === 'AbortError') return;
                        }
                    }

                    const blob = new Blob([bytes], { type: 'application/octet-stream' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = fileName;
                    document.body.appendChild(a);
                    a.click();
                    a.remove();
                    setTimeout(() => URL.revokeObjectURL(url), 4000);
                    showToast(trB('settings.export_done', 'Đã xuất tệp sao lưu thành công.'), 'download_done', 3500);
                } catch (err) {
                    showToast(trB('settings.export_err', 'Không thể xuất dữ liệu sao lưu.'), 'error', 4000);
                }
            });

            // Khôi phục dữ liệu từ nội dung tệp sao lưu (dùng chung cho Cài đặt và Getting Started): giải mã API key (hỏi mật khẩu),
            // chỉ ghi các khoá trong danh sách cho phép, trả về số mục đã khôi phục. Không hỏi xác nhận, không tải lại trang.
            async function restoreFromRaw(raw, lsMap) {
                let restoredKey = null;
                if (raw.secure && raw.secure.data) {
                    for (let tries = 0; tries < 3 && !restoredKey; tries++) {
                        const pw = await askBackupPassword(
                            trB('settings.backup_pw_title_import', 'Nhập mật khẩu'),
                            tries ? trB('settings.backup_pw_wrong', 'Mật khẩu chưa đúng, thử lại.') : trB('settings.backup_pw_body_import', 'Tệp này có API key được mã hoá. Nhập mật khẩu đã đặt lúc xuất để khôi phục API key.'),
                            trB('settings.backup_pw_ok_import', 'Giải mã'),
                            trB('settings.backup_pw_skip_import', 'Bỏ qua API key')
                        );
                        if (!pw) break;
                        try { const o = await decryptSecret(raw.secure, pw); if (o && o.apiKey) restoredKey = o.apiKey; } catch (e) {}
                    }
                }
                let count = 0;
                Object.keys(lsMap).forEach((k) => {
                    if (!isMpKey(k)) return;   // tệp cũ có thể chứa cả lịch sử/bộ nhớ đệm: chỉ khôi phục các mục trong danh sách cho phép
                    const v = lsMap[k];
                    if (typeof v === 'string') {
                        try { localStorage.setItem(k, v); count++; } catch (e) {}
                    }
                });
                // Hình nền (chỉ có trong .mepl dạng ZIP): có ảnh thì khôi phục, không có thì bỏ cờ hình nền đã sao chép từ cài đặt
                if (raw._fromZip) {
                    try {
                        if (raw._wallpaperBlob && window.__wallpaperIO) { await window.__wallpaperIO.set(raw._wallpaperBlob); count++; }
                        else { localStorage.removeItem('settings_wallpaper_has'); localStorage.removeItem('settings_wallpaper_hex'); }
                    } catch (e) {}
                }
                if (restoredKey) {
                    try {
                        const c = JSON.parse(localStorage.getItem(AI_CFG_LS) || 'null') || {};
                        c.apiKey = restoredKey;
                        localStorage.setItem(AI_CFG_LS, JSON.stringify(c));
                    } catch (e) {}
                }
                if (Array.isArray(raw.excludedDirs) && window.AndroidBridge && typeof window.AndroidBridge.setExcludedDirectoriesJson === 'function') {
                    try { window.AndroidBridge.setExcludedDirectoriesJson(JSON.stringify(raw.excludedDirs)); count++; } catch (e) {}
                }
                return count;
            }
            window.__restoreBackupRaw = (raw) => {
                const lsMap = raw && typeof raw === 'object' ? (raw.localStorage && typeof raw.localStorage === 'object' ? raw.localStorage : (raw.data && typeof raw.data === 'object' ? raw.data : null)) : null;
                if (!lsMap || (raw.app && raw.app !== 'MediaPlayer')) return Promise.reject(new Error('bad_schema'));
                return restoreFromRaw(raw, lsMap);
            };

            importBtn.addEventListener('click', () => {
                importInput.value = '';
                importInput.click();
            });

            importInput.addEventListener('change', async () => {
                const file = importInput.files && importInput.files[0];
                if (!file) return;
                try {
                    const raw = await parseBackupBuffer(await file.arrayBuffer());
                    const lsMap = raw && typeof raw === 'object'
                        ? (raw.localStorage && typeof raw.localStorage === 'object' ? raw.localStorage : (raw.data && typeof raw.data === 'object' ? raw.data : null))
                        : null;
                    if (!lsMap || (raw.app && raw.app !== 'MediaPlayer')) {
                        showToast(trB('settings.import_invalid', 'Tệp sao lưu không hợp lệ.'), 'error', 4000);
                        return;
                    }
                    const ok = await confirmDialog(
                        trB('settings.import_confirm_body', 'Nhập dữ liệu từ tệp này sẽ ghi đè cài đặt, danh sách phát, bài yêu thích và thư mục loại trừ hiện tại, sau đó ứng dụng sẽ tải lại để áp dụng.'),
                        trB('settings.import_data', 'Nhập dữ liệu'),
                        trB('settings.import_confirm_title', 'Khôi phục từ bản sao lưu?')
                    );
                    if (!ok) return;

                    const count = await restoreFromRaw(raw, lsMap);
                    showToast(trB('settings.import_done', 'Đã khôi phục {n} mục dữ liệu. Đang tải lại...').replace('{n}', String(count)), 'check_circle', 2500);
                    setTimeout(() => location.reload(), 900);
                } catch (err) {
                    showToast(trB('settings.import_invalid', 'Tệp sao lưu không hợp lệ.'), 'error', 4000);
                }
            });
        })();

        // --- Đặt lại cài đặt gốc ---
        document.getElementById('factory-reset-btn').addEventListener('click', async () => {
            // Trong app Android: xóa TOÀN BỘ dữ liệu ứng dụng (cài đặt, danh sách phát, phông chữ, cache WebView...) rồi app tự đóng. Trên PC/web: chỉ xóa dữ liệu trang như cũ.
            const nativeWipe = !!(window.IS_ANDROID_APP && window.AndroidBridge && typeof window.AndroidBridge.factoryResetApp === 'function');
            const ok = await confirmDialog(
                nativeWipe
                    ? (currentLangDict['settings.factory_reset_confirm_android'] || 'Xóa toàn bộ dữ liệu ứng dụng? Cài đặt, danh sách phát, bài đã thích, phông chữ và mọi dữ liệu khác sẽ bị xóa như vừa cài mới, và ứng dụng sẽ tự đóng. Nhạc trên thiết bị không bị ảnh hưởng.')
                    : (currentLangDict['settings.factory_reset_confirm'] || 'Đặt lại toàn bộ cài đặt về mặc định? Phông chữ đã thêm và dữ liệu đã lưu sẽ bị xóa, rồi màn hình bắt đầu sẽ chạy lại.'),
                currentLangDict['settings.factory_reset_btn'] || 'Đặt lại',
                currentLangDict['settings.factory_reset'] || 'Đặt lại cài đặt gốc');
            if (!ok) return;
            if (nativeWipe) {
                try { window.AndroidBridge.factoryResetApp(); return; } catch (e) {}
            }
            const ro = document.getElementById('reset-overlay');
            if (ro) ro.style.display = 'flex';
            await new Promise(r => setTimeout(r, 60));
            // Chỉ xoá đúng các khoá của app này (localStorage dùng chung cho cả tên miền,
            // nên KHÔNG dùng clear() kẻo xoá luôn dữ liệu của các app khác cùng domain).
            const MP_PREFIXES = ['settings_', 'mp_', 'm_playlists', 'lang_cache_', 'changelog_seen_', 'getting_started_'];
            const MP_EXACT = new Set(['a11y_prefs_v1', 'liked_tracks', 'liked_songs', 'custom_playlists']);
            try {
                Object.keys(localStorage).forEach(k => {
                    if (MP_EXACT.has(k) || MP_PREFIXES.some(p => k.startsWith(p))) {
                        try { localStorage.removeItem(k); } catch (e) {}
                    }
                });
            } catch (e) {}
            try { localStorage.setItem('getting_started_pending', '1'); } catch (e) {}
            try {
                await Promise.all(['audioplayer_fonts', 'mp_wallpaper'].map(name => new Promise((res) => {
                    try {
                        const r = indexedDB.deleteDatabase(name);
                        r.onsuccess = r.onerror = r.onblocked = () => res();
                        setTimeout(res, 1500);
                    } catch (e) { res(); }
                })));
            } catch (e) {}
            // Chỉ xoá CacheStorage của Media Player (media-player-* / audio-player-*), giữ nguyên cache của các app khác cùng domain
            if ('caches' in window) {
                try {
                    const cacheKeys = await caches.keys();
                    await Promise.all(
                        cacheKeys
                            .filter(k => k.startsWith('media-player-') || k.startsWith('audio-player-'))
                            .map(k => caches.delete(k).catch(() => false))
                    );
                } catch (e) {}
            }
            // Chỉ huỷ đăng ký Service Worker thuộc phạm vi của Media Player
            if ('serviceWorker' in navigator) {
                try {
                    const appScope = new URL('./', location.href).href;
                    const appSwUrl = new URL('./sw.js', location.href).href;
                    const regs = await navigator.serviceWorker.getRegistrations();
                    await Promise.all(
                        regs
                            .filter(r => r.scope === appScope ||
                                (r.active && r.active.scriptURL === appSwUrl) ||
                                (r.waiting && r.waiting.scriptURL === appSwUrl) ||
                                (r.installing && r.installing.scriptURL === appSwUrl))
                            .map(r => r.unregister().catch(() => false))
                    );
                } catch (e) {}
            }
            await new Promise(r => setTimeout(r, 900));
            location.reload();
        });

        settingsBtn.addEventListener('click', () => {
            const rect = settingsBtn.getBoundingClientRect();
            const btnCx = rect.left + rect.width / 2;
            const btnCy = rect.top + rect.height / 2;
            const originX = btnCx - window.innerWidth / 2;
            const originY = btnCy - window.innerHeight / 2;
            settingsDialog.style.transformOrigin = `calc(50% + ${originX}px) calc(50% + ${originY}px)`;
            const reduceAnim = document.documentElement.classList.contains('reduce-motion');
            if (!reduceAnim) {
                document.body.classList.add('screen-animating');
                setTimeout(() => document.body.classList.remove('screen-animating'), 480);
            }
            settingsOverlay.classList.add('open');
            try { if (window.__stAutoDetail) window.__stAutoDetail(); } catch (e) {}
        });

        settingsCloseBtn.addEventListener('click', () => {
            const reduceAnim = document.documentElement.classList.contains('reduce-motion');
            if (!reduceAnim) {
                document.body.classList.add('screen-animating');
                setTimeout(() => document.body.classList.remove('screen-animating'), 450);
            }
            // Thu nhỏ về giữa rồi đóng (kể cả khi bấm nút đóng/quay lại trong trang hoặc vuốt back)
            settingsDialog.style.transformOrigin = '50% 50%';
            settingsOverlay.classList.add('closing');
            setTimeout(() => settingsOverlay.classList.remove('closing'), 520);
            settingsOverlay.classList.remove('open');
            setTimeout(() => { if (typeof resetSettingsNavigation === 'function') resetSettingsNavigation(); }, reduceAnim ? 0 : 450);
            setTimeout(() => {
                settingsBtn.classList.add('cl-bounce-anim');
                setTimeout(() => settingsBtn.classList.remove('cl-bounce-anim'), 600);
            }, reduceAnim ? 0 : 400); 
        });

        settingsOverlay.addEventListener('click', (e) => {
            if (e.target === settingsOverlay) settingsCloseBtn.click();
        });

        // --- HỆ THỐNG CHANGELOG MODAL ---
        const clIframe = document.querySelector('.st-pane-about .cl-iframe');
        const clLoadingOverlay = document.getElementById('cl-loading-overlay');
        const clLoadingSpinner = document.getElementById('cl-loading-spinner');
        const clLoadingError = document.getElementById('cl-loading-error');

        const clBackBtnWrap = document.getElementById('cl-back-btn-wrap');
        const clBackBtn = document.getElementById('cl-back-btn');
        const clTitle = document.getElementById('cl-title');
        const clMadeByBar = document.getElementById('cl-madeby-bar');
        const clLoadingErrorText = document.getElementById('cl-loading-error-text');

        // --- CHẤM ĐỎ CHANGELOG ---
        // Lưu danh sách bản changelog đã xem; có bản mới (id chưa từng thấy) thì bật chấm đỏ ở Cài đặt/About/What's New.
        // Bấm vào What's New: tắt hết chấm đỏ ngoài app, lưu lại, và chỉ đánh dấu các bản mới ngay trong trang changelog.
        const CL_SEEN_KEY = 'changelog_seen_v1';
        let clUnseen = [];        // các bản mới chưa xem
        let clNewForPage = [];    // các bản mới cần chấm đỏ bên trong trang What's New
        function clLoadSeen() { try { const o = JSON.parse(localStorage.getItem(CL_SEEN_KEY) || 'null'); return o && Array.isArray(o.ids) ? o : null; } catch (e) { return null; } }
        function clSaveSeen(ids, hashes) { try { localStorage.setItem(CL_SEEN_KEY, JSON.stringify({ ids: ids, hashes: hashes || {}, latest: ids[0] || null, count: ids.length, savedAt: Date.now() })); } catch (e) {} }
        let clAllIds = [], clAllHashes = {};
        function clHash(t) { let h = 5381; for (let i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) | 0; return (h >>> 0).toString(36) + ':' + t.length; }
        function clApplyDots() {
            document.body.classList.toggle('cl-unseen', clUnseen.length > 0);
            try { if (clIframe && clIframe.contentWindow && clPage === 'about') clIframe.contentWindow.postMessage({ changelogDot: clUnseen.length > 0 }, '*'); } catch (e) {}
        }
        async function clCheckNew() {
            try {
                const r = await fetch('changelog-asset/index.json?cb=' + Date.now(), { cache: 'no-store' });
                if (!r.ok) return;
                const j = await r.json();
                const ids = (Array.isArray(j) ? j : (j.versions || [])).map(String);
                if (!ids.length) return;
                // Băm nội dung từng bản để phát hiện cả trường hợp bản cũ được sửa nội dung
                const hashes = {};
                await Promise.all(ids.map(async id => {
                    try {
                        const rr = await fetch('changelog-asset/' + id + '.json?cb=' + Date.now(), { cache: 'no-store' });
                        if (rr.ok) hashes[id] = clHash(await rr.text());
                    } catch (e) {}
                }));
                clAllIds = ids; clAllHashes = hashes;
                const seen = clLoadSeen();
                if (!seen) { clSaveSeen(ids, hashes); return; }         // lần đầu: ghi nhận bản hiện tại làm mốc
                const old = seen.hashes || {};
                const hasOld = Object.keys(old).length > 0;
                clUnseen = ids.filter(id => seen.ids.indexOf(id) < 0 || (hasOld && hashes[id] && old[id] && old[id] !== hashes[id]));
                if (!hasOld && !clUnseen.length) clSaveSeen(ids, hashes);   // bản lưu cũ chưa có mã băm: bổ sung, không báo
                clApplyDots();
            } catch (e) { /* offline: bỏ qua */ }
        }
        function clMarkSeen() {
            clNewForPage = clUnseen.slice();
            clUnseen = [];
            if (clAllIds.length) clSaveSeen(clAllIds, clAllHashes);
            clApplyDots();
        }
        // Hoãn việc kiểm tra changelog tới lúc rảnh để không tranh tài nguyên với lúc khởi động
        (window.requestIdleCallback ? (fn) => requestIdleCallback(fn, { timeout: 8000 }) : (fn) => setTimeout(fn, 4000))(() => setTimeout(clCheckNew, 2500));
        document.addEventListener('visibilitychange', () => { if (!document.hidden) clCheckNew(); });

        // 3 "trang" dùng chung 1 dialog, điều hướng giữa chúng qua postMessage từ bên
        // trong iframe (về.html tự gửi 'whatsnew' / 'explore more' khi người dùng bấm
        // vào các mục tương ứng bên trong nó)
        const __isMd1 = document.documentElement.classList.contains('md1');
        const CL_PAGES = {
            about:    { url: __isMd1 ? 'about_md1.html' : 'about.html', title: 'About', errorLabel: 'About', showBack: false, showMadeBy: false },
            whatsnew: { url: __isMd1 ? 'changelog_md1.html' : 'changelog.html', title: "What's New?", errorLabel: "What's New", showBack: true, showMadeBy: false },
            more:     { url: 'https://tuanphong3108.github.io/apps.html?is_embed=true', title: 'More apps', errorLabel: 'More apps', showBack: true, showMadeBy: true }
        };
        let clPage = 'about';

        // Gửi theme hiện tại ("dark" hoặc "light") sang trang đang mở qua postMessage
        function sendThemeToChangelog() {
            if (!clIframe.contentWindow) return;
            // Gửi bảng màu chủ đạo hiện tại (kể cả màu động theo Album Art) để What's New hợp màu app
            try { clIframe.contentWindow.postMessage({ palette: getActivePalette(resolveThemeMode(settings.theme)) }, '*'); } catch (e) {}
            try { clIframe.contentWindow.postMessage({ font: fontPayload() }, '*'); } catch (e) {}
            try { clIframe.contentWindow.postMessage({ fontScale: getFontScaleState().factor }, '*'); } catch (e) {}
            clIframe.contentWindow.postMessage(resolveThemeMode(settings.theme), '*');
            if (clPage === 'about') clIframe.contentWindow.postMessage({ changelogDot: clUnseen.length > 0 }, '*');
            else if (clPage === 'whatsnew') clIframe.contentWindow.postMessage({ changelogNew: clNewForPage }, '*');
            // Về/What's New/More apps do bên Gemini quản lý nội dung -> chỉ gửi thêm mã
            // ngôn ngữ hiện tại ("vi"/"en") qua postMessage để bên đó tự xử lý, không đụng
            // vào nội dung about.html/changelog.html/apps.html
            clIframe.contentWindow.postMessage(localStorage.getItem('settings_language') || 'vi', '*');
        }

        function showChangelogLoadError() {
            clLoadingSpinner.style.display = 'none';
            clLoadingError.style.display = 'flex';
        }
        function hideChangelogLoadError() {
            clLoadingError.style.display = 'none';
            clLoadingSpinner.style.display = 'flex';
        }

        let clLoaded = false;
        let clLoadTimeoutId = null;
        function markChangelogLoaded() {
            clLoaded = true;
            if (clLoadTimeoutId) { clearTimeout(clLoadTimeoutId); clLoadTimeoutId = null; }
            hideChangelogLoadError();
            clLoadingOverlay.classList.add('hidden');
            sendThemeToChangelog();
        }
        clIframe.addEventListener('load', markChangelogLoaded);
        // Phòng trường hợp iframe đã tải xong trước khi script kịp gắn listener (do src được đặt sẵn trong HTML)
        try {
            const clWin = clIframe.contentWindow;
            if (clWin && clWin.location.href !== 'about:blank' && clIframe.contentDocument.readyState === 'complete') {
                markChangelogLoaded();
            }
        } catch (err) { /* bỏ qua, chờ sự kiện load nếu không truy cập được contentDocument */ }

        // Điều hướng sang 1 trang khác trong cùng dialog: đổi header (title + Back button
        // trượt/zoom vào để đẩy title sang phải), thanh "Made by Phong VN" trượt lên nếu
        // cần, rồi nạp URL tương ứng vào iframe kèm cơ chế loading/timeout 5s y hệt cũ
        function clNavigateTo(pageKey) {
            const page = CL_PAGES[pageKey];
            if (!page) return;
            clPage = pageKey;
            if (pageKey !== 'whatsnew') clNewForPage = [];

            clTitle.innerText = page.title;
            clSetEmbedDetail(false);
            // Giao diện điện thoại: dùng luôn thanh đầu của Settings (tiêu đề + nút quay lại) thay vì dựng thêm một thanh nữa
            if (window.__stSetMTitle) window.__stSetMTitle(pageKey === 'about' ? null : page.title);
            clBackBtnWrap.classList.toggle('show', page.showBack);
            clMadeByBar.classList.toggle('show', page.showMadeBy);
            clLoadingErrorText.innerText = 'Không thể tải ' + page.errorLabel + ', vui lòng thử lại bằng cách khởi động lại ứng dụng hoặc liên hệ với Phong VN qua tính năng "Gửi phản hồi"';

            clLoaded = false;
            if (clLoadTimeoutId) clearTimeout(clLoadTimeoutId);
            hideChangelogLoadError();
            clLoadingOverlay.classList.remove('hidden');
            clIframe.src = page.url;

            clLoadTimeoutId = setTimeout(() => {
                if (!clLoaded) showChangelogLoadError();
            }, 5000);
        }

        // Trang con (Changelog / About) đang mở chi tiết một mục -> ẩn thanh đầu của Settings để hiện thanh của chính trang đó
        let clEmbedDetail = false;
        function clSetEmbedDetail(on) {
            on = !!on;
            const dlg = document.getElementById('settings-dialog');
            if (on === clEmbedDetail && dlg.classList.contains('st-embed-detail') === on) return;
            clEmbedDetail = on;
            const hdr = document.getElementById('settings-header');
            if (hdr) dlg.style.setProperty('--st-hdr-h', hdr.offsetHeight + 'px');
            dlg.classList.toggle('st-embed-detail', on);
        }
        // Back thông minh: đang ở trong một mục của Changelog/About -> thoát mục đó; đang ở What's New/More apps -> về About;
        // còn lại trả false để lớp ngoài quay về danh sách Settings hoặc đóng Settings
        // Trang con About / Changelog quay lại: nội dung hiện tại trượt ra theo hướng tay (back thường: sang phải), rồi trang trước trượt vào từ phía ngược lại
        let clAnimating = false;
        function clBackAnimated(fn) {
            const wrap = document.querySelector('.st-pane-about .cl-iframe-wrap');
            const reduce = document.documentElement.classList.contains('reduce-motion');
            const from = (window.__pbRelease && wrap) ? window.__pbRelease(wrap) : null;
            if (reduce || !wrap || !wrap.animate) { fn(); return; }
            if (clAnimating) return;
            clAnimating = true;
            const d = (from && from.dir) || 1;
            const out = wrap.animate([
                { transform: (from && from.transform && from.transform !== 'none') ? from.transform : 'none', opacity: from ? from.opacity : 1 },
                { transform: 'translateX(' + d * 60 + '%)', opacity: 0 }
            ], { duration: 200, easing: 'cubic-bezier(.3,0,.8,.15)', fill: 'forwards' });
            out.onfinish = () => {
                fn();
                wrap.animate([{ transform: 'translateX(' + (-d * 30) + '%)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 280, easing: 'cubic-bezier(.2,.9,.25,1)' });
                try { out.cancel(); } catch (e) {}
                clAnimating = false;
            };
            out.oncancel = () => { clAnimating = false; };
        }
        function clSmartBack() {
            if (!settingsOverlay.classList.contains('open') || currentSettingsTab !== 'about') return false;
            if (clEmbedDetail) {
                clBackAnimated(() => { try { clIframe.contentWindow.postMessage({ embedBack: true }, '*'); } catch (e) { clSetEmbedDetail(false); } });
                return true;
            }
            if (clPage !== 'about') { clBackAnimated(() => clNavigateTo('about')); return true; }
            return false;
        }
        window.__clSmartBack = clSmartBack;
        clBackBtn.addEventListener('click', () => { if (!clSmartBack()) clNavigateTo('about'); });

        // Nhận lệnh điều hướng từ bên trong iframe (About tự gửi ra khi người dùng bấm
        // vào mục "What's New" hoặc "Explore more" bên trong nó)
        window.addEventListener('message', (e) => {
            if (!settingsOverlay.classList.contains('open') || currentSettingsTab !== 'about') return;
            if (e.data && typeof e.data === 'object' && 'embedDetail' in e.data) { if (e.source === clIframe.contentWindow) clSetEmbedDetail(e.data.embedDetail); return; }
            if (e.data === 'whatsnew') { clMarkSeen(); clNavigateTo('whatsnew'); }
            else if (e.data === 'explore more') clNavigateTo('more');
        });

        // Hiện trang About khi người dùng chọn mục About ở sidebar Settings
        function onAboutTabShown() {
            // Phủ lớp loading mỗi lần mở, trừ khi trang hiện tại đã tải xong từ trước
            if (clLoaded) {
                clLoadingOverlay.classList.add('hidden');
                sendThemeToChangelog();
            } else {
                hideChangelogLoadError();
                clLoadingOverlay.classList.remove('hidden');
                // Quá 5 giây mà trang vẫn chưa tải xong -> báo lỗi kèm nút Gửi phản hồi
                if (clLoadTimeoutId) clearTimeout(clLoadTimeoutId);
                clLoadTimeoutId = setTimeout(() => {
                    if (!clLoaded) showChangelogLoadError();
                }, 5000);
            }
        }

        document.getElementById('cl-error-feedback-btn').addEventListener('click', () => {
            settingsCloseBtn.click();
            feedbackBtn.click();
        });

        // --- SIDEBAR DANH MỤC CỦA SETTINGS ---
        let currentSettingsTab = 'general';
        function switchSettingsTab(key) {
            currentSettingsTab = key;
            document.querySelectorAll('.st-tab').forEach(t => t.classList.toggle('active', t.dataset.tab === key));
            document.querySelectorAll('.st-pane').forEach(p => p.classList.toggle('active', p.dataset.pane === key));
            const content = document.querySelector('.st-content');
            if (content) content.scrollTop = 0;
            if (key === 'about') onAboutTabShown();
            if (key === 'guide' && typeof window.__onGuideTabShown === 'function') window.__onGuideTabShown();
            if (key === 'gemini' && typeof window.__onGeminiTabShown === 'function') window.__onGeminiTabShown();
        }
        document.querySelectorAll('.st-tab').forEach(t => t.addEventListener('click', () => switchSettingsTab(t.dataset.tab)));

        // --- TÌM KIẾM TRONG SETTINGS ---
        const stSearchInput = document.getElementById('st-search-input');
        const stSearchBox = document.querySelector('.st-search');
        const stBody = document.querySelector('.st-body');
        function stNorm(str) { return removeVietnameseTones(String(str || '')).toLowerCase().trim(); }
        function enterSettingsSearch() {
            settingsDialog.classList.add('searching');
            stBody.classList.add('searching');
            runSettingsSearch();
        }
        function exitSettingsSearch() {
            stSearchInput.value = '';
            stSearchBox.classList.remove('has-text');
            settingsDialog.classList.remove('searching');
            stBody.classList.remove('searching', 'no-results');
            document.querySelectorAll('.st-pane').forEach(p => p.classList.remove('no-match'));
            document.querySelectorAll('.st-row-hidden').forEach(r => r.classList.remove('st-row-hidden'));
            stSearchInput.blur();
        }
        function runSettingsSearch() {
            const q = stNorm(stSearchInput.value);
            stSearchBox.classList.toggle('has-text', stSearchInput.value.length > 0);
            let total = 0;
            document.querySelectorAll('.st-pane:not(.st-pane-about)').forEach(pane => {
                if (pane.dataset.pane === 'library' && !document.documentElement.classList.contains('m-ui')) {
                    pane.classList.add('no-match');
                    return;
                }
                if (pane.dataset.pane === 'gemini' && !window.IS_ANDROID_APP) {
                    pane.classList.add('no-match');
                    return;
                }
                const paneTitle = stNorm(pane.querySelector('.st-pane-title')?.textContent);
                let shown = 0;
                Array.from(pane.children).forEach(row => {
                    if (row.classList.contains('st-pane-title')) return;
                    // Khớp theo tên + mô tả của cài đặt, hoặc tên danh mục chứa nó
                    const hit = !q || stNorm(row.textContent).includes(q) || paneTitle.includes(q);
                    row.classList.toggle('st-row-hidden', !hit);
                    if (hit) shown++;
                });
                pane.classList.toggle('no-match', shown === 0);
                total += shown;
            });
            stBody.classList.toggle('no-results', total === 0);
        }
        stSearchInput.addEventListener('focus', enterSettingsSearch);
        stSearchBox.addEventListener('click', () => { if (!settingsDialog.classList.contains('searching')) enterSettingsSearch(); });
        stSearchInput.addEventListener('input', runSettingsSearch);
        document.getElementById('st-search-clear').addEventListener('click', (e) => {
            e.preventDefault(); stSearchInput.value = ''; runSettingsSearch(); stSearchInput.focus();
        });
        document.getElementById('st-search-back').addEventListener('click', exitSettingsSearch);
        stSearchInput.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); exitSettingsSearch(); } });

        // Đóng Settings: quay về mục đầu và About quay lại trang chính để lần sau mở lại từ đầu
        function resetSettingsNavigation() {
            exitSettingsSearch();
            clSetEmbedDetail(false);
            if (clPage !== 'about') clNavigateTo('about');
            if (typeof window.__resetGuideNavigation === 'function') window.__resetGuideNavigation();
            switchSettingsTab('general');
            if (window.__stMobileReset) window.__stMobileReset();
        }


        // --- SETTINGS KIỂU ĐIỆN THOẠI: danh sách danh mục -> trang chi tiết (chỉ khi html.m-ui) ---
        (function () {
            const dlg = document.getElementById('settings-dialog');
            const list = document.getElementById('st-m-list');
            const content = document.querySelector('.st-content');
            const mTitle = document.querySelector('.st-title-m');
            const tr = (k, f) => { try { return (window.__tr && window.__tr(k)) || f; } catch (e) { return f; } };
            // Thanh kéo: thêm vạch chấm tròn & tự thu nhỏ chấm khi bị chèn ép để không bị xén thành hình vuông
            const updateSliderTicks = (sl) => {
                if (!sl) return;
                const mn = parseFloat(sl.getAttribute('min'));
                const mx = parseFloat(sl.getAttribute('max'));
                const st = parseFloat(sl.getAttribute('step')) || 1;
                const minV = Number.isFinite(mn) ? mn : 0;
                const maxV = Number.isFinite(mx) ? mx : 100;
                const steps = Math.max(1, Math.round((maxV - minV) / st));
                if (steps > 60) {
                    sl.removeAttribute('ticks');
                    return;
                }
                if (!sl.hasAttribute('ticks')) sl.setAttribute('ticks', '');
                const rawW = sl.clientWidth || parseFloat(sl.style.width) || 200;
                const trackW = Math.max(40, rawW - 32);
                const pitch = trackW / steps;
                // radial-gradient của md-slider đặt tâm tại x=size nên cần size <= pitch * 0.42 để luôn tròn xoe, thoáng và không bị xén cạnh
                const dotSize = Math.max(1.5, Math.min(4, Math.round(pitch * 0.42 * 4) / 4));
                sl.style.setProperty('--md-slider-with-tick-marks-container-size', dotSize + 'px');
                sl.style.setProperty('--md-slider-with-tick-marks-container-shape', '9999px');
            };
            const sliderTickRo = typeof ResizeObserver === 'function'
                ? new ResizeObserver(entries => entries.forEach(e => updateSliderTicks(e.target)))
                : null;
            // Các thanh kéo nằm trong hộp thoại Cài đặt đang ẩn: đo kích thước (ép layout) lúc khởi động là phí, để lúc rảnh
            const initSliderTicks = () => document.querySelectorAll('.st-pane md-slider, .m3-expressive-slider').forEach(sl => {
                updateSliderTicks(sl);
                if (sliderTickRo) sliderTickRo.observe(sl);
            });
            if (typeof requestIdleCallback === 'function') requestIdleCallback(initSliderTicks, { timeout: 3000 }); else setTimeout(initSliderTicks, 1200);
            const META = {
                general: ['#5b8def', 'settings.desc_general', 'Ngôn ngữ, màn hình luôn sáng, đặt lại'],
                library: ['#4c8bf5', 'settings.desc_library', 'Thư mục loại trừ, nghệ sĩ, bộ lọc và quét thư viện'],
                appearance: ['#e0709a', 'settings.desc_appearance', 'Màu chủ đạo, kích thước giao diện và chữ'],
                lyrics: ['#e8a33d', 'settings.desc_lyrics', 'Cách hiển thị lời bài hát'],
                mixer: ['#3fae86', 'settings.desc_mixer', 'Equalizer, preamp, cân bằng trái/phải'],
                performance: ['#9b72e0', 'settings.desc_performance', 'Hiệu ứng và hiệu năng'],
                a11y: ['#14b8a6', 'settings.desc_a11y', 'Giảm chuyển động, tương phản, vùng chạm và trình đọc màn hình'],
                ai: ['#8b5cf6', 'settings.desc_ai', 'Nhà cung cấp AI, API Key, model và prompt tạo playlist'],
                gemini: ['#4285f4', 'settings.desc_gemini', 'Kết nối MCP để Gemini hoặc ChatGPT điều khiển ứng dụng Android'],
                experimental: ['#ff7043', 'settings.desc_experimental', 'Tùy chọn giao diện thử nghiệm'],
                developer: ['#00b894', 'settings.desc_developer', 'Bảng điều khiển (Console) và công cụ gỡ lỗi'],
                android: ['#3ddc84', 'settings.desc_android', 'Tải ứng dụng Android'],
                guide: ['#0ea5e9', 'settings.desc_guide', 'Tìm hiểu từng tính năng theo từng bước'],
                about: ['#7a8794', 'settings.desc_about', 'Thông tin về Media Player']
            };
            document.querySelectorAll('.st-tab').forEach(tab => {
                const key = tab.dataset.tab, m = META[key] || ['#5b8def', '', ''];
                const card = document.createElement('button');
                card.className = 'st-m-card'; card.dataset.tab = key; card.style.setProperty('--hue', m[0]);
                const icon = tab.querySelector('.material-symbols-rounded').textContent;
                const lbl = tab.querySelector('[data-i18n]');
                const fallbackTitle = key === 'ai' ? 'AI Integration (β)' : key;
                card.innerHTML = '<span class="st-m-ic"><span class="material-symbols-rounded">' + icon + '</span></span><span class="st-m-tx"><span class="st-m-t"' + (lbl ? ' data-i18n="' + lbl.getAttribute('data-i18n') + '"' : '') + '></span><span class="st-m-d" data-i18n="' + m[1] + '"></span></span>';
                card.querySelector('.st-m-t').textContent = lbl ? lbl.textContent : fallbackTitle;
                card.querySelector('.st-m-d').textContent = tr(m[1], m[2]);
                if (key === 'android') card.classList.add('st-m-android');
                if (key === 'gemini') card.classList.add('st-m-gemini');
                card.addEventListener('click', () => openDetail(key));
                list.appendChild(card);
            });
            // Bản Android đã là app rồi nên không cần thẻ tải APK
            if (window.IS_ANDROID_APP) list.querySelector('.st-m-android')?.remove();
            // Tab Kết nối với Gemini chỉ dành riêng cho ứng dụng Android
            if (!window.IS_ANDROID_APP) list.querySelector('.st-m-gemini')?.remove();

            function paneTitle(key) {
                const p = document.querySelector('.st-pane[data-pane="' + key + '"] .st-pane-title');
                return p ? p.textContent : '';
            }
            const bigTitle = document.getElementById('st-m-bigtitle');
            function syncMobileHeaderScroll() {
                if (!document.documentElement.classList.contains('st-mui') || dlg.classList.contains('searching')) {
                    dlg.classList.remove('st-m-scrolled');
                    return;
                }
                const isTwoCol = window.matchMedia('(orientation: landscape) and (min-width: 600px)').matches;
                if (isTwoCol) {
                    const activePane = document.querySelector('.st-pane.active');
                    dlg.classList.toggle('st-m-scrolled', content.scrollTop > 4 || !!(activePane && activePane.scrollTop > 4));
                    return;
                }
                if (content.scrollTop <= 2) {
                    dlg.classList.remove('st-m-scrolled');
                    return;
                }
                const inDetail = dlg.classList.contains('st-m-detail');
                const targetTitle = inDetail ? document.querySelector('.st-pane.active .st-pane-title') : bigTitle;
                if (targetTitle && targetTitle.offsetParent !== null && targetTitle.offsetHeight > 0) {
                    const titleRect = targetTitle.getBoundingClientRect();
                    const boxRect = content.getBoundingClientRect();
                    dlg.classList.toggle('st-m-scrolled', titleRect.bottom <= boxRect.top + 2);
                } else {
                    dlg.classList.toggle('st-m-scrolled', content.scrollTop > 48);
                }
            }
            function openDetail(key) {
                switchSettingsTab(key);
                dlg.classList.add('st-m-detail');
                mTitle.textContent = paneTitle(key);
                content.scrollTop = 0;
                const activePane = document.querySelector('.st-pane.active');
                if (activePane) activePane.scrollTop = 0;
                dlg.classList.remove('st-m-scrolled');
                list.querySelectorAll('.st-m-card').forEach(c => c.classList.toggle('on', c.dataset.tab === key));
                refreshPills();
                requestAnimationFrame(syncMobileHeaderScroll);
            }
            window.__stOpenDetail = openDetail;
            window.__openSettingsGuide = function () {
                settingsDialog.style.transformOrigin = '50% 50%';
                settingsOverlay.classList.add('open');
                if (document.documentElement.classList.contains('st-mui')) {
                    openDetail('guide');
                } else {
                    switchSettingsTab('guide');
                }
            };
            // Mở Settings thẳng vào một mục (VD 'ai' = AI Integration)
            window.__openSettingsTab = function (key) {
                settingsDialog.style.transformOrigin = '50% 50%';
                settingsOverlay.classList.add('open');
                if (document.documentElement.classList.contains('st-mui')) openDetail(key);
                else switchSettingsTab(key);
            };
            try {
                if (sessionStorage.getItem('mp_open_guide_after_reload') === '1') {
                    sessionStorage.removeItem('mp_open_guide_after_reload');
                    setTimeout(() => { try { window.__openSettingsGuide(); } catch (e) {} }, 250);
                }
            } catch (e) {}
            // Bố cục 2 cột (máy tính bảng / PC bật New Settings): mở sẵn mục đầu tiên cho khung bên phải khỏi trống
            window.__stAutoDetail = function () {
                if (document.documentElement.classList.contains('st-mui') && !dlg.classList.contains('st-m-detail')
                    && window.matchMedia('(orientation: landscape) and (min-width: 600px)').matches) openDetail('general');
            };
            function closeDetail() {
                dlg.classList.remove('st-m-detail', 'st-m-scrolled');
                list.querySelectorAll('.st-m-card.on').forEach(c => c.classList.remove('on'));
                content.scrollTop = 0;
                requestAnimationFrame(syncMobileHeaderScroll);
            }
            window.__stMobileReset = closeDetail;
            // Quay về trang chính: trang chi tiết trượt ra phải + mờ dần, danh sách hiện dần phía sau (nối tiếp animation vuốt back nếu có)
            let leaving = false;
            function leaveDetail() {
                if (!dlg.classList.contains('st-m-detail')) return false;
                if (leaving) return true;
                const pane = document.querySelector('.st-pane.active');
                const reduce = document.documentElement.classList.contains('reduce-motion');
                const from = window.__pbRelease ? window.__pbRelease(pane) : null;
                if (reduce || !pane || !pane.animate) { closeDetail(); return true; }
                leaving = true;
                const extra = [document.getElementById('st-m-list'), document.getElementById('st-m-bigtitle')].filter(Boolean);
                dlg.classList.add('pb-peek');
                const a = pane.animate([
                    { transform: (from && from.transform !== 'none') ? from.transform : 'none', opacity: from ? from.opacity : 1, borderRadius: from ? from.borderRadius : '0px' },
                    { transform: 'translateX(' + ((from && from.dir) || 1) * 100 + '%) scale(.92)', opacity: 0, borderRadius: '28px' }   // trượt ra theo hướng tay (back thường: sang phải)
                ], { duration: 260, easing: 'cubic-bezier(.3,0,.8,.15)', fill: 'forwards' });
                extra.forEach(x => x.animate([{ opacity: 0, transform: 'scale(.94)' }, { opacity: 1, transform: 'none' }], { duration: 300, easing: 'cubic-bezier(.2,.9,.25,1)' }));
                const done = () => {
                    leaving = false;
                    closeDetail();
                    dlg.classList.remove('pb-peek');
                    try { a.cancel(); } catch (e) {}
                };
                a.onfinish = done; a.oncancel = () => { leaving = false; if (window.__pbKeepPane) window.__pbKeepPane(dlg); dlg.classList.remove('pb-peek'); };
                return true;
            }
            window.__stLeaveDetail = leaveDetail;
            window.__stSetMTitle = (t) => { mTitle.textContent = t == null ? paneTitle(currentSettingsTab) : t; };
            document.getElementById('st-m-back').addEventListener('click', () => {
                if (window.__clSmartBack && window.__clSmartBack()) return;
                if (window.__guideSmartBack && window.__guideSmartBack()) return;
                if (dlg.classList.contains('st-m-detail')) leaveDetail();
                else settingsCloseBtn.click();
            });
            content.addEventListener('scroll', syncMobileHeaderScroll, { passive: true });
            document.querySelectorAll('.st-pane').forEach(p => p.addEventListener('scroll', syncMobileHeaderScroll, { passive: true }));
            window.addEventListener('resize', syncMobileHeaderScroll, { passive: true });

            // Dropdown -> nút "pill" + bottom sheet
            const sheet = document.getElementById('st-sheet');
            const sheetList = sheet.querySelector('.st-sheet-list');
            const sheetTitle = sheet.querySelector('.st-sheet-title');
            function selText(sel) {
                const opt = Array.from(sel.querySelectorAll('md-select-option')).find(o => o.value === sel.value);
                return opt ? (opt.querySelector('[slot="headline"]')?.textContent || opt.textContent).trim() : '';
            }
            function refreshPills() {
                document.querySelectorAll('.st-pane md-outlined-select').forEach(sel => {
                    const pill = sel._pill; if (pill) pill.querySelector('.st-pill-t').textContent = selText(sel);
                });
            }
            function closeSheet() {
                sheet.classList.remove('show');
                setTimeout(() => sheet.classList.remove('open'), 260);
            }
            // Bottom sheet dùng chung: items = [{label, sub, icon, selected, pick()}]
            function openSheetItems(title, items) {
                sheetTitle.textContent = title || '';
                sheetList.innerHTML = '';
                items.forEach(it => {
                    const b = document.createElement('button');
                    b.className = 'st-sheet-opt' + (it.selected ? ' sel' : '');
                    const main = document.createElement('span'); main.className = 'st-opt-main';
                    if (it.icon) { const ic = document.createElement('span'); ic.className = 'material-symbols-rounded'; ic.textContent = it.icon; main.appendChild(ic); }
                    const tx = document.createElement('span'); tx.appendChild(document.createTextNode(it.label));
                    if (it.sub) { const sb = document.createElement('span'); sb.className = 'st-opt-sub'; sb.textContent = it.sub; tx.appendChild(sb); }
                    main.appendChild(tx); b.appendChild(main);
                    const chk = document.createElement('span'); chk.className = 'material-symbols-rounded st-chk'; chk.textContent = 'check'; b.appendChild(chk);
                    b.addEventListener('click', () => { closeSheet(); setTimeout(() => { try { it.pick(); } catch (e) {} }, 60); });
                    sheetList.appendChild(b);
                });
                sheet.classList.add('open');
                requestAnimationFrame(() => requestAnimationFrame(() => sheet.classList.add('show')));
            }
            window.__openSheetItems = openSheetItems;
            // Bottom sheet ở trạng thái đang tải (vòng tròn xoay) / thông báo kèm nút
            function openSheetLoading(title) {
                sheetTitle.textContent = title || '';
                sheetList.innerHTML = '<div style="display:flex;justify-content:center;padding:28px 0 24px;"><m3e-loader style="--m3e-size:44px;"></m3e-loader></div>';
                sheet.classList.add('open');
                requestAnimationFrame(() => requestAnimationFrame(() => sheet.classList.add('show')));
            }
            function openSheetMessage(title, text, btnLabel, onBtn) {
                sheetTitle.textContent = title || '';
                sheetList.innerHTML = '';
                const p = document.createElement('div');
                p.style.cssText = 'padding:4px 8px 14px;opacity:.8;line-height:1.45;font-size:calc(14px * var(--font-scale-factor, 1));';
                p.textContent = text; sheetList.appendChild(p);
                if (btnLabel) {
                    const b = document.createElement('button');
                    b.className = 'st-sheet-opt sel'; b.style.justifyContent = 'center';
                    b.textContent = btnLabel;
                    b.addEventListener('click', () => { try { onBtn(); } catch (e) {} });
                    sheetList.appendChild(b);
                }
                sheet.classList.add('open');
                requestAnimationFrame(() => requestAnimationFrame(() => sheet.classList.add('show')));
            }
            window.__openSheetLoading = openSheetLoading;
            window.__openSheetMessage = openSheetMessage;
            window.__closeSheet = closeSheet;
            const optLabel = (o) => (o.querySelector('[slot="headline"]')?.textContent || o.textContent).trim();
            function openSheet(sel, title) {
                openSheetItems(title, Array.from(sel.querySelectorAll('md-select-option')).map(o => ({
                    label: optLabel(o), selected: o.value === sel.value,
                    pick: () => {
                        if (sel.value !== o.value) {
                            sel.value = o.value;
                            sel.dispatchEvent(new Event('input', { bubbles: true }));
                            sel.dispatchEvent(new Event('change', { bubbles: true }));
                        }
                        refreshPills();
                    }
                })));
            }
            // Menu thả xuống (Hẹn giờ, Thiết bị phát, Thêm nhạc...) và menu Tốc độ -> bottom sheet, chỉ khi đang ở giao diện điện thoại
            const isM = () => document.documentElement.classList.contains('m-ui');
            document.addEventListener('opening', (e) => {
                const menu = e.target;
                if (!isM() || !menu || menu.tagName !== 'MD-MENU') return;
                const anchor = document.getElementById(menu.getAttribute('anchor') || '');
                let title = (anchor && (anchor.title || anchor.getAttribute('aria-label'))) || '';
                if (menu.id === 'sleep-menu') title = document.querySelector('#sleep-dialog [slot="headline"]')?.textContent || title;
                const items = Array.from(menu.querySelectorAll('md-menu-item')).map(mi => ({
                    label: optLabel(mi), sub: mi.querySelector('[slot="supporting-text"]')?.textContent.trim() || '',
                    icon: (mi.querySelector('[slot="start"].material-symbols-rounded, [slot="start"] .material-symbols-rounded') || {}).textContent || '',
                    selected: !!(mi.selected || mi.hasAttribute('selected')),
                    pick: () => mi.click()
                }));
                setTimeout(() => { try { menu.open = false; } catch (_) {} }, 0);
                if (items.length) openSheetItems(title, items);
            }, true);
            // Chọn thiết bị đầu ra (app Android): sheet xoay vòng -> kiểm tra quyền "Thiết bị ở gần" -> liệt kê thiết bị (kể cả Bluetooth)
            let outFlowSeq = 0;
            function runOutputDeviceFlow() {
                const AB = window.AndroidBridge;
                const curL = localStorage.getItem('settings_language') || 'vi';
                const isEn = /^en/i.test(curL), isZhCN = curL === 'zh-CN', isZhTW = curL === 'zh-TW';
                const pick = (vi, en, cn, tw) => isZhTW ? tw : isZhCN ? cn : isEn ? en : vi;
                const title = (document.getElementById('output-device-btn') || {}).title || pick('Chọn thiết bị phát âm thanh', 'Choose audio output device', '选择音频输出设备', '選擇音訊輸出裝置');
                const seq = ++outFlowSeq;
                const S = {
                    permMsg: pick(
                        'Để liệt kê thiết bị Bluetooth (như tai nghe của bạn), Media Player cần quyền "Thiết bị ở gần".',
                        'To list Bluetooth devices (such as your earbuds), Media Player needs the "Nearby devices" permission.',
                        '要列出蓝牙设备（例如耳机），Media Player 需要“附近设备”权限。',
                        '要列出藍牙裝置（例如耳機），Media Player 需要「附近裝置」權限。'
                    ),
                    permBtn: pick('Mở trang cấp quyền', 'Open permission settings', '打开权限设置', '開啟權限設定'),
                    speaker: pick('Loa ngoài', 'Speaker', '扬声器', '揚聲器'),
                    wired: pick('Tai nghe có dây', 'Wired headphones', '有线耳机', '有線耳機'),
                    usb: 'USB', hdmi: 'HDMI',
                    hearing: pick('Máy trợ thính', 'Hearing aid', '助听器', '助聽器'),
                    bt: 'Bluetooth',
                    active: pick('Đang phát ở đây', 'Currently playing', '正在此处播放', '正在此處播放'),
                    switchTo: pick('Chạm để chuyển trong bảng chọn đầu ra của hệ thống', 'Tap to switch in system output picker', '点击在系统输出选择器中切换', '點擊在系統輸出選擇器中切換'),
                    auto: pick('Mặc định hệ thống (tự động)', 'System default (automatic)', '系统默认（自动）', '系統預設（自動）'),
                    none: pick('Không tìm thấy thiết bị đầu ra nào', 'No output devices found', '未找到输出设备', '找不到輸出裝置')
                };
                openSheetLoading(title);
                const showList = () => {
                    if (seq !== outFlowSeq) return;
                    let devs = [];
                    try { devs = JSON.parse(AB.getOutputDevicesJson() || '[]'); } catch (e) {}
                    if (!devs.length) { openSheetMessage(title, S.none); return; }
                    const icons = { speaker: 'smartphone', bluetooth: 'headphones', wired: 'headphones', usb: 'usb', hdmi: 'tv', hearing: 'hearing' };
                    openSheetItems(title, devs.map(d => ({
                        label: d.kind === 'speaker' ? (d.name || S.speaker) : (d.name || S[d.kind] || S.bt),
                        sub: d.active ? S.active : (d.kind === 'bluetooth' ? S.switchTo : ''),
                        icon: icons[d.kind] || 'speaker', selected: !!d.active,
                        pick: () => {
                            if (d.active) return;
                            // Ưu tiên chọn thẳng trong app (ép ExoPlayer xuất ra thiết bị này); nếu native chưa phát/không áp dụng được thì mở bảng đầu ra của hệ thống
                            let ok = false;
                            try { ok = !!(AB.setOutputDevice && AB.setOutputDevice(d.id)); } catch (e) {}
                            if (ok) { closeSheet(); if (typeof showToast === 'function') showToast((d.kind === 'speaker' ? (d.name || S.speaker) : (d.name || S[d.kind] || S.bt))); }
                            else if (AB.openSystemOutputSwitcher) AB.openSystemOutputSwitcher();
                        }
                    })).concat(devs.some(d => d.pref) ? [{
                        label: S.auto, sub: '', icon: 'auto_mode', selected: false,
                        pick: () => { try { AB.setOutputDevice(-1); } catch (e) {} closeSheet(); }
                    }] : []));
                };
                const showNoPerm = () => {
                    if (seq !== outFlowSeq) return;
                    openSheetMessage(title, S.permMsg, S.permBtn, () => { if (AB.openAppPermissionSettings) AB.openAppPermissionSettings(); closeSheet(); });
                };
                setTimeout(() => {
                    try {
                        if (!AB || !AB.hasNearbyPermission) { showList(); return; }
                        if (AB.hasNearbyPermission()) { showList(); return; }
                        window.__onNearbyPermResult = (ok) => {
                            if (seq !== outFlowSeq) return;
                            if (!sheet.classList.contains('open')) return;
                            if (ok) { openSheetLoading(title); setTimeout(showList, 250); } else showNoPerm();
                        };
                        AB.requestNearbyPermission();   // chưa có quyền -> xin; kết quả về __onNearbyPermResult
                    } catch (e) { showList(); }
                }, 350);
            }
            document.addEventListener('click', (e) => {
                const ob = e.target.closest && e.target.closest('#output-device-btn');
                if (!ob || !isM() || !window.IS_ANDROID_APP || !window.AndroidBridge || !window.AndroidBridge.getOutputDevicesJson) return;
                e.stopPropagation(); e.preventDefault();
                if (window.__openConnectDevice) window.__openConnectDevice(); else runOutputDeviceFlow();
            }, true);
            document.addEventListener('click', (e) => {
                const b = e.target.closest && e.target.closest('#speed-btn');
                if (!b || !isM()) return;
                e.stopPropagation(); e.preventDefault();
                const opts = Array.from(document.querySelectorAll('.speed-option'));
                openSheetItems(b.title || 'Speed', opts.map(o => ({ label: o.textContent.trim(), selected: o.classList.contains('active'), pick: () => o.click() })));
            }, true);
            sheet.addEventListener('click', (e) => { if (e.target === sheet) closeSheet(); });
            document.querySelectorAll('.st-pane md-outlined-select').forEach(sel => {
                const pill = document.createElement('button');
                pill.type = 'button'; pill.className = 'st-pill';
                pill.innerHTML = '<span class="st-pill-t"></span><span class="material-symbols-rounded">expand_more</span>';
                sel.after(pill); sel._pill = pill;
                // pill nằm dưới phần chữ của hàng: đưa vào cùng cột với tiêu đề
                const row = sel.parentElement, txt = row.firstElementChild;
                if (txt && txt !== sel && txt !== pill) txt.appendChild(pill);
                pill.addEventListener('click', () => openSheet(sel, txt?.querySelector('span')?.textContent || ''));
                sel.addEventListener('change', refreshPills);
            });
            window.addEventListener('lang-applied', refreshPills);
            setInterval(() => { if (dlg.classList.contains('st-m-detail')) refreshPills(); }, 1000);
            refreshPills();

            // --- TAB "QUẢN LÝ NHẠC" (ONLY MOBILE) ---
            (function initMobileMusicManagement() {
                const LIB_KEY = 'settings_mobile_library_v1';
                const defLib = {
                    minDur: 0, minTracks: 1, artCache: 200, autoScanLrc: true, scanNoMedia: false,
                    lyricsPriority: 'embedded', charDelims: '/, ;, +, &',
                    wordDelims: 'featuring, feat., feat, ft., ft, vs., x',
                    extractTitle: true, groupAlbumArtist: false
                };
                let libCfg = Object.assign({}, defLib);
                try { Object.assign(libCfg, JSON.parse(localStorage.getItem(LIB_KEY) || '{}')); } catch (e) {}
                if (!['embedded', 'local', 'online'].includes(libCfg.lyricsPriority)) libCfg.lyricsPriority = 'embedded';
                if (libCfg.lyricsPriority === 'local') libCfg.autoScanLrc = true;
                const saveLibCfg = () => {
                    if (!['embedded', 'local', 'online'].includes(libCfg.lyricsPriority)) libCfg.lyricsPriority = 'embedded';
                    if (libCfg.lyricsPriority === 'local') libCfg.autoScanLrc = true;
                    try { localStorage.setItem(LIB_KEY, JSON.stringify(libCfg)); } catch (e) {}
                    clearTimeout(saveLibCfg._t);
                    saveLibCfg._t = setTimeout(() => { try { window.dispatchEvent(new Event('library-cfg-changed')); } catch (e) {} }, 250);
                    try {
                        if (window.AndroidBridge && typeof window.AndroidBridge.setLibraryScanPrefs === 'function') {
                            window.AndroidBridge.setLibraryScanPrefs(Number(libCfg.minDur) || 0, !!libCfg.autoScanLrc);
                        }
                        if (window.AndroidBridge && typeof window.AndroidBridge.setScanNoMedia === 'function') window.AndroidBridge.setScanNoMedia(!!libCfg.scanNoMedia);
                        if (window.AndroidBridge && typeof window.AndroidBridge.setArtCacheLimit === 'function') {
                            window.AndroidBridge.setArtCacheLimit(Number(libCfg.artCache) || 200);
                        }
                    } catch (e) {}
                };
                saveLibCfg();

                const minDurSl = document.getElementById('lib-min-dur'), minDurVal = document.getElementById('lib-min-dur-val');
                const minTrSl = document.getElementById('lib-min-tracks'), minTrVal = document.getElementById('lib-min-tracks-val');
                const cacheSl = document.getElementById('lib-art-cache'), cacheVal = document.getElementById('lib-art-cache-val');
                const autoLrcSw = document.getElementById('lib-auto-scan-lrc');
                const autoLrcRow = document.getElementById('lib-auto-scan-lrc-row');
                const charIn = document.getElementById('lib-char-delims'), wordIn = document.getElementById('lib-word-delims');
                const extSw = document.getElementById('lib-extract-title'), grpSw = document.getElementById('lib-group-album-artist');

                const syncAutoLrcLock = () => {
                    const isLocal = libCfg.lyricsPriority === 'local';
                    if (isLocal) libCfg.autoScanLrc = true;
                    if (autoLrcSw) {
                        autoLrcSw.selected = !!libCfg.autoScanLrc;
                        autoLrcSw.disabled = isLocal;
                    }
                    if (autoLrcRow) {
                        autoLrcRow.style.opacity = isLocal ? '0.48' : '';
                        autoLrcRow.style.pointerEvents = isLocal ? 'none' : '';
                    }
                };

                if (minDurSl && minDurVal) {
                    minDurSl.value = libCfg.minDur; minDurVal.textContent = libCfg.minDur + 's';
                    minDurSl.addEventListener('input', () => { libCfg.minDur = +minDurSl.value; minDurVal.textContent = libCfg.minDur + 's'; saveLibCfg(); });
                }
                if (minTrSl && minTrVal) {
                    minTrSl.value = libCfg.minTracks; minTrVal.textContent = String(libCfg.minTracks);
                    minTrSl.addEventListener('input', () => { libCfg.minTracks = +minTrSl.value; minTrVal.textContent = String(libCfg.minTracks); saveLibCfg(); });
                }
                if (cacheSl && cacheVal) {
                    cacheSl.value = libCfg.artCache; cacheVal.textContent = libCfg.artCache + ' MB';
                    cacheSl.addEventListener('input', () => { libCfg.artCache = +cacheSl.value; cacheVal.textContent = libCfg.artCache + ' MB'; saveLibCfg(); });
                }
                const noMediaSw = document.getElementById('lib-scan-nomedia');
                if (noMediaSw) {
                    noMediaSw.selected = !!libCfg.scanNoMedia;
                    noMediaSw.addEventListener('change', () => { libCfg.scanNoMedia = !!noMediaSw.selected; saveLibCfg(); });
                }
                try { if (window.AndroidBridge && typeof window.AndroidBridge.setScanNoMedia === 'function') window.AndroidBridge.setScanNoMedia(!!libCfg.scanNoMedia); } catch (e) {}
                if (autoLrcSw) {
                    autoLrcSw.addEventListener('change', () => {
                        if (libCfg.lyricsPriority === 'local') { syncAutoLrcLock(); return; }
                        libCfg.autoScanLrc = !!autoLrcSw.selected;
                        saveLibCfg();
                        if (typeof window.__reloadTrackLyricsByPriority === 'function') window.__reloadTrackLyricsByPriority();
                    });
                }
                syncAutoLrcLock();
                if (charIn) { charIn.value = libCfg.charDelims; charIn.addEventListener('input', () => { libCfg.charDelims = charIn.value; saveLibCfg(); }); }
                if (wordIn) { wordIn.value = libCfg.wordDelims; wordIn.addEventListener('input', () => { libCfg.wordDelims = wordIn.value; saveLibCfg(); }); }
                if (extSw) { extSw.selected = !!libCfg.extractTitle; extSw.addEventListener('change', () => { libCfg.extractTitle = !!extSw.selected; saveLibCfg(); }); }
                if (grpSw) { grpSw.selected = !!libCfg.groupAlbumArtist; grpSw.addEventListener('change', () => { libCfg.groupAlbumArtist = !!grpSw.selected; saveLibCfg(); }); }

                // Modal Thư mục loại trừ
                const exModal = document.getElementById('lib-excluded-modal');
                const exList = document.getElementById('lib-excluded-list');
                const exSet = new Set();
                function renderExcludedModal() {
                    if (!exList) return;
                    exList.innerHTML = '';
                    let dirs = [];
                    try {
                        if (window.AndroidBridge && typeof window.AndroidBridge.listAudioDirectoriesJson === 'function') {
                            dirs = JSON.parse(window.AndroidBridge.listAudioDirectoriesJson() || '[]');
                        }
                    } catch (e) {}
                    if (!dirs.length) {
                        const em = document.createElement('div');
                        em.style.cssText = 'text-align:center; padding:32px 16px; opacity:.65; font-size:14px;';
                        em.textContent = tr('lib.excluded_dirs_empty', 'Không tìm thấy thư mục chứa nhạc nào trên thiết bị.');
                        exList.appendChild(em);
                        return;
                    }
                    dirs.forEach(item => {
                        const isEx = exSet.has(item.path);
                        const row = document.createElement('div');
                        row.className = 'lib-sub-item' + (isEx ? ' excluded' : '');
                        row.innerHTML =
                            '<span class="material-symbols-rounded" style="color:' + (isEx ? 'inherit' : 'var(--md-sys-color-primary)') + '">' + (isEx ? 'folder_off' : 'folder') + '</span>' +
                            '<div style="flex:1; min-width:0;"><div style="font-weight:700; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;"></div><div style="font-size:11.5px; opacity:.65; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;"></div></div>' +
                            '<span style="font-size:12px; font-weight:700; opacity:.8;">' + item.count + '</span>' +
                            '<span class="material-symbols-rounded" style="color:' + (isEx ? 'inherit' : 'var(--md-sys-color-primary)') + '">' + (isEx ? 'check_box_outline_blank' : 'check_box') + '</span>';
                        row.querySelector('div > div:first-child').textContent = item.name;
                        row.querySelector('div > div:last-child').textContent = item.path;
                        row.addEventListener('click', () => {
                            if (exSet.has(item.path)) exSet.delete(item.path); else exSet.add(item.path);
                            renderExcludedModal();
                        });
                        exList.appendChild(row);
                    });
                }
                document.getElementById('lib-open-excluded')?.addEventListener('click', () => {
                    exSet.clear();
                    try {
                        if (window.AndroidBridge && typeof window.AndroidBridge.getExcludedDirectoriesJson === 'function') {
                            JSON.parse(window.AndroidBridge.getExcludedDirectoriesJson() || '[]').forEach(p => exSet.add(p));
                        }
                    } catch (e) {}
                    renderExcludedModal();
                    exModal?.classList.add('open');
                });
                document.getElementById('lib-excluded-close')?.addEventListener('click', () => exModal?.classList.remove('open'));
                document.getElementById('lib-excluded-save')?.addEventListener('click', () => {
                    try {
                        if (window.AndroidBridge && typeof window.AndroidBridge.setExcludedDirectoriesJson === 'function') {
                            window.AndroidBridge.setExcludedDirectoriesJson(JSON.stringify(Array.from(exSet)));
                        }
                        if (window.AndroidBridge && typeof window.AndroidBridge.scanAllDeviceAudio === 'function') {
                            window.AndroidBridge.scanAllDeviceAudio(true);
                        }
                    } catch (e) {}
                    exModal?.classList.remove('open');
                    showToast(tr('lib.rescan_started', 'Đang quét lại toàn bộ thư viện nhạc...'), 'refresh', 3000);
                });

                // Modal Nghệ sĩ
                const artModal = document.getElementById('lib-artists-modal');
                document.getElementById('lib-open-artists')?.addEventListener('click', () => artModal?.classList.add('open'));
                document.getElementById('lib-artists-close')?.addEventListener('click', () => artModal?.classList.remove('open'));

                // Full Rescan & Rebuild Database
                document.getElementById('lib-full-rescan-btn')?.addEventListener('click', () => {
                    saveLibCfg();
                    if (window.AndroidBridge && typeof window.AndroidBridge.scanAllDeviceAudio === 'function') {
                        window.AndroidBridge.scanAllDeviceAudio(true);
                    }
                    showToast(tr('lib.rescan_started', 'Đang quét lại toàn bộ thư viện nhạc...'), 'refresh', 3000);
                });
                document.getElementById('lib-rebuild-db-btn')?.addEventListener('click', async () => {
                    const ok = await confirmDialog(
                        tr('lib.rebuild_confirm_body', 'Thao tác này sẽ dựng lại toàn bộ thư viện nhạc từ đầu. Các lời bài hát đã nạp thủ công và dữ liệu tạm sẽ bị xóa. Hành động này không thể hoàn tác.'),
                        tr('lib.rebuild_ok', 'Tạo lại'),
                        tr('lib.rebuild_confirm_title', 'Tạo lại cơ sở dữ liệu?')
                    );
                    if (!ok) return;
                    try { localStorage.removeItem('settings_subs'); } catch (e) {}
                    try { localStorage.removeItem('mp_last_card_v1'); } catch (e) {}
                    try { localStorage.removeItem('mp_ai_lyric_trans_v1'); } catch (e) {}
                    if (typeof window.__clearAiLyricTranslations === 'function') window.__clearAiLyricTranslations(true);
                    if (typeof window.__clearMobileMetaCache === 'function') {
                        await window.__clearMobileMetaCache();
                    }
                    if (window.AndroidBridge && typeof window.AndroidBridge.scanAllDeviceAudio === 'function') {
                        window.AndroidBridge.scanAllDeviceAudio(true);
                    } else {
                        if (typeof window.__renderMobileLibraryNow === 'function') window.__renderMobileLibraryNow();
                        if (typeof window.__hydrateMobileLibraryCovers === 'function') window.__hydrateMobileLibraryCovers();
                    }
                    if (typeof playlist !== 'undefined' && typeof currentIndex !== 'undefined' && currentIndex >= 0 && playlist[currentIndex] && typeof hydrateTrackTags === 'function') {
                        setTimeout(() => { try { hydrateTrackTags(playlist[currentIndex], currentIndex); } catch (e) {} }, 150);
                    }
                    showToast(tr('lib.rebuilt_done', 'Đã tạo lại cơ sở dữ liệu và quét lại thư viện!'), 'check_circle', 3500);
                });
                refreshPills();
            })();
        })();


