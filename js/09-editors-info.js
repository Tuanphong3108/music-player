        // --- STREAMING_CHUNK:Linking Metadata and Thumbnail Editors... ---
        // --- HỆ THỐNG METADATA & THUMBNAIL EDITORS ---
        const editMetadataBtn = document.getElementById('edit-metadata-btn');
        const editOptionsModal = document.getElementById('edit-options-modal');
        const editOptionsClose = document.getElementById('edit-options-close');
        
        const btnEditThumbnail = document.getElementById('btn-edit-thumbnail');
        const btnEditMetadataFields = document.getElementById('btn-edit-metadata-fields');

        const metadataIframe = document.getElementById('metadata-iframe');
        const confirmOverwriteModal = document.getElementById('confirm-overwrite-modal');

        let pendingMetadata = null;

        // Phụ đề của video được lưu trong trình duyệt (không ghi được vào tệp video), khoá theo tên + dung lượng tệp
        const subKey = f => f ? (f.name + '|' + f.size) : '';
        function loadVideoSubtitle(f) { try { return (JSON.parse(localStorage.getItem('settings_subs') || '{}'))[subKey(f)] || ''; } catch (e) { return ''; } }
        function saveVideoSubtitle(f, text) {
            try {
                const all = JSON.parse(localStorage.getItem('settings_subs') || '{}');
                if (text) all[subKey(f)] = text; else delete all[subKey(f)];
                localStorage.setItem('settings_subs', JSON.stringify(all));
            } catch (e) { showToast('Không lưu được phụ đề (bộ nhớ trình duyệt đầy?)'); }
        }

        editMetadataBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (currentIndex === -1) {
                showToast(currentLangDict['player.load_first_prompt'] || "Hãy nạp tệp nhạc hoặc video và phát để sử dụng trình chỉnh sửa!");
                return;
            }
            // Video: chỉ có Subtitle Embed -> mở thẳng trình chỉnh sửa, không cần bảng chọn (không có ảnh bìa để sửa)
            btnEditMetadataFields.click();
        });

        editOptionsClose.addEventListener('click', () => editOptionsModal.classList.remove('open'));

        // --- HỆ THỐNG "GỬI PHẢN HỒI" (FEEDBACK QUA MAILTO) ---
        const feedbackBtn = document.getElementById('feedback-btn');
        const feedbackModal = document.getElementById('feedback-modal');
        const feedbackClose = document.getElementById('feedback-close');
        const feedbackContent = document.getElementById('feedback-content');
        const feedbackError = document.getElementById('feedback-error');
        const feedbackSubmit = document.getElementById('feedback-submit');
        const feedbackTypeBug = document.getElementById('feedback-type-bug');
        const feedbackTypeSuggestion = document.getElementById('feedback-type-suggestion');
        const feedbackIncludeSysinfo = document.getElementById('feedback-include-sysinfo');

        // Đọc đúng version đang hiển thị ở góc trên bên trái app (span cạnh icon library_music)
        function getAppVersionText() {
            const versionEl = document.querySelector('.top-bar .brand span:not(.material-symbols-rounded)');
            return versionEl ? versionEl.innerText.trim() : 'Không rõ';
        }

        function getBrowserInfo() {
            const ua = navigator.userAgent;
            let m = ua.match(/Edg\/([\d.]+)/);
            if (m) return 'Microsoft Edge ' + m[1];
            m = ua.match(/OPR\/([\d.]+)/);
            if (m) return 'Opera ' + m[1];
            m = ua.match(/Chrome\/([\d.]+)/);
            if (m) return 'Google Chrome ' + m[1];
            m = ua.match(/Firefox\/([\d.]+)/);
            if (m) return 'Mozilla Firefox ' + m[1];
            m = ua.match(/Version\/([\d.]+).*Safari/);
            if (m) return 'Safari ' + m[1];
            return ua;
        }

        function getPlatformInfo() {
            const ua = navigator.userAgent;
            if (/Windows NT 10\.0/.test(ua)) return 'Windows 10/11';
            if (/Windows NT/.test(ua)) return 'Windows';
            if (/Mac OS X/.test(ua)) return 'macOS';
            if (/Android/.test(ua)) return 'Android';
            if (/iPhone|iPad|iPod/.test(ua)) return 'iOS';
            if (/Linux/.test(ua)) return 'Linux';
            return navigator.platform || 'Không rõ';
        }

        function formatFeedbackTimestamp(d) {
            const pad = (n) => String(n).padStart(2, '0');
            return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
        }

        feedbackBtn.addEventListener('click', () => {
            feedbackIncludeSysinfo.checked = true; // Mỗi lần mở dialog đều tự bật lại
            feedbackModal.classList.add('open');
        });
        feedbackClose.addEventListener('click', () => feedbackModal.classList.remove('open'));
        feedbackModal.addEventListener('click', (e) => {
            if (e.target === feedbackModal) feedbackModal.classList.remove('open');
        });

        function requestMobileSysInfoPermission() {
            return new Promise((resolve) => {
                const ab = window.AndroidBridge;
                if (!ab || typeof ab.requestSystemInfoPermission !== 'function') {
                    resolve(false);
                    return;
                }
                try {
                    if (typeof ab.hasSystemInfoPermission === 'function' && ab.hasSystemInfoPermission()) {
                        resolve(true);
                        return;
                    }
                } catch (e) {}
                let settled = false;
                const done = (ok) => {
                    if (settled) return;
                    settled = true;
                    clearTimeout(timer);
                    window.__onSystemInfoPermResult = prevCb;
                    resolve(!!ok);
                };
                const prevCb = window.__onSystemInfoPermResult;
                const timer = setTimeout(() => done(false), 15000);
                window.__onSystemInfoPermResult = (ok) => done(ok);
                try { ab.requestSystemInfoPermission(); } catch (e) { done(false); }
            });
        }

        function buildMobileSysInfoLines() {
            const lines = [];
            let nativeInfo = null;
            try {
                if (window.AndroidBridge && typeof window.AndroidBridge.getSystemInfoJson === 'function') {
                    nativeInfo = JSON.parse(window.AndroidBridge.getSystemInfoJson() || 'null');
                }
            } catch (e) { nativeInfo = null; }

            if (nativeInfo && typeof nativeInfo === 'object') {
                if (nativeInfo.appVersionName || nativeInfo.appVersionCode) {
                    lines.push('Android APK: ' + (nativeInfo.appVersionName || '?') + (nativeInfo.appVersionCode ? ' (code ' + nativeInfo.appVersionCode + ')' : ''));
                }
                const devParts = [nativeInfo.manufacturer, nativeInfo.model].filter(Boolean);
                const devExtra = [nativeInfo.device, nativeInfo.hardware].filter(Boolean).join(', ');
                if (devParts.length) lines.push('Device: ' + devParts.join(' ') + (devExtra ? ' (' + devExtra + ')' : ''));
                if (nativeInfo.brand && nativeInfo.brand.toLowerCase() !== String(nativeInfo.manufacturer || '').toLowerCase()) {
                    lines.push('Brand / Product: ' + nativeInfo.brand + (nativeInfo.product ? ' / ' + nativeInfo.product : ''));
                }
                if (nativeInfo.soc || nativeInfo.cpuCores || nativeInfo.abis) {
                    const cpuParts = [];
                    if (nativeInfo.soc) cpuParts.push(nativeInfo.soc);
                    if (nativeInfo.cpuCores) cpuParts.push(nativeInfo.cpuCores + ' cores');
                    if (nativeInfo.abis) cpuParts.push(nativeInfo.abis);
                    lines.push('CPU / SoC: ' + cpuParts.join(' • '));
                }
                if (nativeInfo.androidRelease || nativeInfo.sdkInt) {
                    lines.push('Android OS: Android ' + (nativeInfo.androidRelease || '?') + ' (API ' + (nativeInfo.sdkInt || '?') + ')' + (nativeInfo.securityPatch ? ' • Patch ' + nativeInfo.securityPatch : ''));
                }
                if (nativeInfo.buildDisplay) lines.push('Build: ' + nativeInfo.buildDisplay);
                if (nativeInfo.ramTotalMb) {
                    lines.push('RAM: ' + nativeInfo.ramAvailMb + ' MB free / ' + nativeInfo.ramTotalMb + ' MB total' + (nativeInfo.lowMemory ? ' (Low Memory)' : ''));
                }
                if (nativeInfo.storageTotalGb) {
                    lines.push('Storage: ' + nativeInfo.storageAvailGb + ' GB free / ' + nativeInfo.storageTotalGb + ' GB total');
                }
                if (nativeInfo.screen) lines.push('Screen: ' + nativeInfo.screen);
                if (typeof nativeInfo.batteryPct === 'number') {
                    lines.push('Battery: ' + nativeInfo.batteryPct + '%' + (nativeInfo.batteryCharging ? ' (Charging)' : ''));
                }
                if (nativeInfo.networkType) {
                    const netExtra = [nativeInfo.carrier, nativeInfo.cellularGen].filter(Boolean).join(' • ');
                    lines.push('Network: ' + nativeInfo.networkType + (netExtra ? ' (' + netExtra + ')' : ''));
                }
                if (nativeInfo.webViewVersion) lines.push('WebView: ' + nativeInfo.webViewVersion);
                if (nativeInfo.locale || nativeInfo.timezone) {
                    lines.push('Locale / TZ: ' + (nativeInfo.locale || '?') + ' • ' + (nativeInfo.timezone || '?'));
                }
                if (nativeInfo.permissions && typeof nativeInfo.permissions === 'object') {
                    const p = nativeInfo.permissions;
                    const yn = v => v ? 'YES' : 'NO';
                    lines.push('Permissions: audio=' + yn(p.audio) + ', images=' + yn(p.images) + ', allFiles=' + yn(p.allFiles) + ', notif=' + yn(p.notifications) + ', batteryOpt=' + yn(p.battery) + ', phoneState=' + yn(nativeInfo.phoneStateGranted));
                }
            } else {
                // Fallback cho APK cũ chưa có getSystemInfoJson() hoặc trình duyệt mobile
                if (navigator.deviceMemory) lines.push('Device RAM (approx): ' + navigator.deviceMemory + ' GB');
                if (navigator.hardwareConcurrency) lines.push('CPU Cores: ' + navigator.hardwareConcurrency);
                if (window.screen) lines.push('Screen: ' + screen.width + 'x' + screen.height + ' (DPR ' + (window.devicePixelRatio || 1) + ')');
                try { lines.push('Timezone: ' + Intl.DateTimeFormat().resolvedOptions().timeZone); } catch (e) {}
                lines.push('Online: ' + (navigator.onLine ? 'YES' : 'NO'));
            }
            try {
                const qLen = (typeof playlist !== 'undefined' && Array.isArray(playlist)) ? playlist.length : 0;
                const idx = (typeof currentIndex === 'number') ? currentIndex : -1;
                lines.push('Queue: ' + qLen + ' tracks (index ' + idx + ', shuffle ' + (typeof isShuffle !== 'undefined' && isShuffle ? 'ON' : 'OFF') + ', repeat ' + (typeof repeatMode !== 'undefined' ? repeatMode : 0) + ')');
            } catch (e) {}
            return lines;
        }

        feedbackSubmit.addEventListener('click', async () => {
            const content = feedbackContent.value.trim();
            if (!content) {
                feedbackError.style.display = 'block';
                feedbackContent.focus();
                return;
            }
            feedbackError.style.display = 'none';

            const feedbackType = feedbackTypeSuggestion.checked ? 'Gợi ý tính năng' : 'Báo cáo lỗi';
            const subject = 'Phản hồi về Media Player';
            const timeStr = formatFeedbackTimestamp(new Date());
            const isMobileFeedback = !!(window.IS_ANDROID_APP || document.documentElement.classList.contains('m-ui'));

            let includeSys = !!feedbackIncludeSysinfo.checked;
            let mobilePermDenied = false;
            if (includeSys && isMobileFeedback) {
                const permTitle = (currentLangDict && currentLangDict['feedback.sysinfo_perm_title']) || 'Cho phép truy cập thông tin hệ thống?';
                const permBody = (currentLangDict && currentLangDict['feedback.sysinfo_perm_body']) || 'Media Player muốn đọc thông tin thiết bị, hệ điều hành, RAM, bộ nhớ, pin và cấu hình ứng dụng để điền vào email phản hồi giúp chẩn đoán lỗi chính xác hơn.';
                const permOk = (currentLangDict && currentLangDict['feedback.sysinfo_perm_allow']) || 'Cho phép';
                const allowed = await confirmDialog(permBody, permOk, permTitle);
                if (!allowed) {
                    includeSys = false;
                    mobilePermDenied = true;
                } else if (window.IS_ANDROID_APP) {
                    await requestMobileSysInfoPermission();
                }
            }

            let body;
            if (includeSys) {
                const onOff = v => v ? 'ON' : 'OFF';
                const themeLabels = { system: 'System', light: 'Light', dark: 'Dark' };
                const settingAccentEl = document.getElementById('setting-accent');
                const accentLabel = (settingAccentEl && settingAccentEl.displayText) || settings.accent;

                const parts = [
                    'Loại: ' + feedbackType,
                    'Nội dung: ' + content,
                    '────────────────────────────',
                    'Media Player Version:\n' + getAppVersionText(),
                    'Language: ' + (localStorage.getItem('settings_language') || 'vi'),
                    'UI scale: ' + (localStorage.getItem('settings_ui_scale') || '100') + '%',
                    'Font scale: ' + (localStorage.getItem('settings_font_scale') || '100') + '%',
                    'Font scale sync: ' + ((localStorage.getItem('settings_font_scale_sync') !== 'false') ? 'ON' : 'OFF'),
                    'Font: ' + (localStorage.getItem('settings_font') || 'default'),
                    'Main Player Lyric: ' + onOff(settings.showMainLyric),
                    'PiP Lyric: ' + onOff(settings.showPipLyric),
                    'Fullscreen Lyric: ' + onOff(settings.showFsLyric),
                    'Performance preset: ' + perfPresetOf(settings.perf) + ' (motion ' + onOff(settings.perf.motion) + ', glass ' + onOff(settings.perf.glass) + ', album blur ' + onOff(settings.perf.albumBlur) + ', visualizer ' + onOff(settings.perf.visualizer) + ')',
                    'Keep Screen Awake in Fullscreen: ' + onOff(settings.wakeLockEnabled),
                    'Dynamic Accent from Album Art: ' + onOff(settings.dynamicAccent),
                    'Theme: ' + (themeLabels[settings.theme] || settings.theme),
                    'Accent Color: ' + accentLabel,
                    'Browser:\n' + getBrowserInfo(),
                    'Platform:\n' + getPlatformInfo()
                ];
                if (isMobileFeedback) {
                    const mobileLines = buildMobileSysInfoLines();
                    if (mobileLines.length) {
                        parts.push('── Mobile System Info ──');
                        mobileLines.forEach(l => parts.push(l));
                    }
                }
                parts.push('Thời gian:\n' + timeStr);
                parts.push('[Nội dung email được tạo tự động từ hệ thống của Media Player]');
                body = parts.join('\n');
            } else {
                body = 'Loại: ' + feedbackType + '\n'
                    + 'Nội dung: ' + content + '\n'
                    + (mobilePermDenied ? 'Người dùng từ chối cấp quyền truy cập thông tin hệ thống\n' : 'Người dùng không cung cấp thông tin hệ thống\n')
                    + 'Thời gian:\n' + timeStr + '\n'
                    + '[Nội dung email được tạo tự động từ hệ thống của Media Player]';
            }

            // Trên Android WebView: mặc định mở thẳng ứng dụng email qua mailto, không hiện bảng chọn webmail
            if (window.IS_ANDROID_APP) {
                window.location.href = buildMailUrl('mailto', { subject, body });
                feedbackModal.classList.remove('open');
                feedbackContent.value = '';
                feedbackTypeBug.checked = true;
                feedbackTypeSuggestion.checked = false;
                return;
            }

            // Hỏi người dùng muốn gửi bằng dịch vụ mail nào
            pendingMail = { subject, body };
            mailDialog.show();
        });

        const MAIL_TO = 'phongvn406@gmail.com';
        let pendingMail = null;
        const mailDialog = document.getElementById('mail-provider-dialog');
        function buildMailUrl(kind, m) {
            const su = encodeURIComponent(m.subject), bo = encodeURIComponent(m.body), to = encodeURIComponent(MAIL_TO);
            switch (kind) {
                case 'gmail': return 'https://mail.google.com/mail/?view=cm&fs=1&to=' + to + '&su=' + su + '&body=' + bo;
                case 'outlook': return 'https://outlook.live.com/mail/0/deeplink/compose?to=' + to + '&subject=' + su + '&body=' + bo;
                case 'yahoo': return 'https://compose.mail.yahoo.com/?to=' + to + '&subject=' + su + '&body=' + bo;
                default: return 'mailto:' + MAIL_TO + '?subject=' + su + '&body=' + bo;
            }
        }
        mailDialog.querySelectorAll('[data-mail]').forEach(el => el.addEventListener('click', () => {
            if (!pendingMail) return;
            const url = buildMailUrl(el.dataset.mail, pendingMail);
            if (el.dataset.mail === 'mailto') window.open(url, '_blank', 'noopener'); else window.open(url, '_blank', 'noopener');
            pendingMail = null;
            mailDialog.close();
            feedbackModal.classList.remove('open');
            feedbackContent.value = '';
            feedbackTypeBug.checked = true;
            feedbackTypeSuggestion.checked = false;
        }));
        document.getElementById('mail-provider-cancel').addEventListener('click', () => mailDialog.close());

        // --- STREAMING_CHUNK:Setting up the "Thông tin khác" (file info) panel... ---
        // --- HỆ THỐNG "THÔNG TIN KHÁC" (FILE INFO) ---
        const moreInfoBtn = document.getElementById('more-info-btn');
        const moreInfoModal = document.getElementById('more-info-modal');
        const moreInfoClose = document.getElementById('more-info-close');
        const moreInfoBody = document.getElementById('more-info-body');

        function formatFileSizeVi(bytes) {
            if (!bytes && bytes !== 0) return currentLangDict['moreinfo.unknown'] || 'Không rõ';
            const mb = bytes / (1024 * 1024);
            const locale = savedLanguage === 'zh-TW' ? 'zh-TW' : (savedLanguage === 'zh-CN' || /^zh/i.test(savedLanguage || '')) ? 'zh-CN' : savedLanguage === 'en' ? 'en-US' : 'vi-VN';
            return mb.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' MB';
        }

        function formatModifiedDateVi(timestamp) {
            if (!timestamp) return currentLangDict['moreinfo.unknown'] || 'Không rõ';
            const d = new Date(timestamp);
            const now = new Date();
            const isSameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
            const yesterday = new Date(now); yesterday.setDate(now.getDate() - 1);
            const locale = savedLanguage === 'zh-TW' ? 'zh-TW' : (savedLanguage === 'zh-CN' || /^zh/i.test(savedLanguage || '')) ? 'zh-CN' : savedLanguage === 'en' ? 'en-US' : 'vi-VN';
            const timeStr = d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
            if (isSameDay(d, now)) return `${currentLangDict['moreinfo.today_at'] || 'Hôm nay lúc'} ${timeStr}`;
            if (isSameDay(d, yesterday)) return `${currentLangDict['moreinfo.yesterday_at'] || 'Hôm qua lúc'} ${timeStr}`;
            return `${d.toLocaleDateString(locale)} ${currentLangDict['moreinfo.at'] || 'lúc'} ${timeStr}`;
        }

        // Định dạng thời lượng kiểu HH:MM:SS, tự ẩn phần Giờ nếu bài hát dưới 1 tiếng
        function formatDurationVi(totalSeconds) {
            if (!isFinite(totalSeconds) || totalSeconds < 0) return '0:00';
            const total = Math.round(totalSeconds);
            const h = Math.floor(total / 3600);
            const m = Math.floor((total % 3600) / 60);
            const s = total % 60;
            const pad = (n) => String(n).padStart(2, '0');
            return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
        }

        function moreInfoRowHTML(icon, label, value) {
            return `<div style="display:flex; gap:16px; align-items:flex-start;">
                <span class="material-symbols-rounded" style="font-size:22px; opacity:0.75; margin-top:1px;">${icon}</span>
                <div style="min-width:0;">
                    <div style="font-size: calc(13px * var(--font-scale-factor, 1)); opacity:0.6;">${label}</div>
                    <div style="font-size: calc(15px * var(--font-scale-factor, 1)); font-weight:600; word-break:break-word;">${value}</div>
                </div>
            </div>`;
        }

        // Đọc thông số kỹ thuật (tần số lấy mẫu, bitrate, định dạng & cấu trúc tệp thật) trực tiếp từ header tệp
        async function probeAudioInfo(track) {
            if (track._tech && track._tech.realFmt !== undefined) return track._tech;
            const f = track.file;
            const info = { rate: 0, kbps: 0, fmt: (track.ext || '').replace('.', '').toUpperCase(), realFmt: '', realExts: [] };
            try {
                const head = new Uint8Array(await f.slice(0, 262144).arrayBuffer());
                const dv = new DataView(head.buffer);
                const str = (o, n) => {
                    if (o < 0 || o + n > head.length) return '';
                    let s = '';
                    for (let i = 0; i < n; i++) s += String.fromCharCode(head[o + i]);
                    return s;
                };
                const asciiScan = (limit) => {
                    const len = Math.min(head.length, limit);
                    let s = '';
                    for (let i = 0; i < len; i++) {
                        const c = head[i];
                        s += (c >= 32 && c <= 126) ? String.fromCharCode(c) : ' ';
                    }
                    return s;
                };

                if (head.length >= 4 && head[0] === 0x1A && head[1] === 0x45 && head[2] === 0xDF && head[3] === 0xA3) {
                    // EBML: WebM / Matroska (MKV/MKA)
                    const txt = asciiScan(16384);
                    const isWebm = /webm/i.test(txt);
                    const container = isWebm ? 'WebM' : 'Matroska (MKV/MKA)';
                    let codec = '';
                    if (txt.includes('A_OPUS')) { codec = 'Opus'; info.rate = info.rate || 48000; }
                    else if (txt.includes('A_VORBIS')) codec = 'Vorbis';
                    else if (txt.includes('A_AAC')) codec = 'AAC';
                    else if (txt.includes('A_MPEG/L3')) codec = 'MP3';
                    else if (txt.includes('A_FLAC')) codec = 'FLAC';
                    else if (txt.includes('A_PCM')) codec = 'PCM';
                    info.fmt = isWebm ? 'WEBM' : 'MKA';
                    info.realFmt = codec ? `${container} (${codec})` : container;
                    info.realExts = isWebm ? ['webm', 'weba'] : ['mkv', 'mka', 'webm'];
                } else if (head.length >= 12 && str(4, 4) === 'ftyp') {
                    // ISO BMFF: MP4 / M4A / 3GP
                    const brand = str(8, 4).trim();
                    const isM4a = /^M4A$/i.test(brand) || /^M4B$/i.test(brand);
                    const container = isM4a ? 'M4A (MP4)' : `MP4 (${brand || 'ISO'})`;
                    const txt = asciiScan(65536);
                    let codec = '';
                    if (txt.includes('Opus') || txt.includes('dOps')) { codec = 'Opus'; info.rate = info.rate || 48000; }
                    else if (txt.includes('alac')) codec = 'ALAC';
                    else if (txt.includes('fLaC')) codec = 'FLAC';
                    else if (txt.includes('mp4a')) codec = 'AAC';
                    info.fmt = isM4a ? 'M4A' : 'MP4';
                    info.realFmt = codec ? `${container} • ${codec}` : container;
                    info.realExts = ['m4a', 'mp4', 'm4b', 'aac', '3gp', 'mov'];
                } else if (str(0, 4) === 'RIFF' && str(8, 4) === 'WAVE') {
                    let o = 12;
                    while (o + 8 < head.length) {
                        const id = str(o, 4), sz = dv.getUint32(o + 4, true);
                        if (id === 'fmt ') { info.rate = dv.getUint32(o + 12, true); info.kbps = Math.round(dv.getUint32(o + 16, true) * 8 / 1000); info.fmt = 'WAV'; break; }
                        o += 8 + sz + (sz & 1);
                    }
                    info.realFmt = 'WAV (RIFF/PCM)';
                    info.realExts = ['wav', 'wave'];
                } else if (str(0, 4) === 'fLaC') {
                    info.rate = (head[18] << 12) | (head[19] << 4) | (head[20] >> 4);
                    info.fmt = 'FLAC';
                    info.realFmt = 'FLAC (Lossless)';
                    info.realExts = ['flac'];
                } else if (str(0, 4) === 'OggS') {
                    const i = str(0, 400).indexOf('OpusHead');
                    const v = Array.from(head.subarray(0, 400)).findIndex((_, k) => head[k] === 1 && str(k + 1, 6) === 'vorbis');
                    if (i >= 0) { info.rate = 48000; info.fmt = 'OPUS'; info.realFmt = 'OGG (Opus)'; info.realExts = ['ogg', 'opus', 'oga']; }
                    else if (v >= 0) { info.rate = dv.getUint32(v + 12, true); const nb = dv.getInt32(v + 20, true); if (nb > 0) info.kbps = Math.round(nb / 1000); info.fmt = 'OGG'; info.realFmt = 'OGG (Vorbis)'; info.realExts = ['ogg', 'oga']; }
                    else { info.fmt = 'OGG'; info.realFmt = 'OGG'; info.realExts = ['ogg', 'oga', 'opus']; }
                } else if (str(0, 4) === 'FORM' && (str(8, 4) === 'AIFF' || str(8, 4) === 'AIFC')) {
                    info.fmt = 'AIFF';
                    info.realFmt = 'AIFF';
                    info.realExts = ['aif', 'aiff', 'aifc'];
                } else if (head.length >= 4 && head[0] === 0x30 && head[1] === 0x26 && head[2] === 0xB2 && head[3] === 0x75) {
                    info.fmt = 'WMA';
                    info.realFmt = 'WMA (ASF)';
                    info.realExts = ['wma', 'asf'];
                } else {
                    let o = 0;
                    const hasId3 = str(0, 3) === 'ID3';
                    if (hasId3) o = 10 + ((head[6] << 21) | (head[7] << 14) | (head[8] << 7) | head[9]);
                    if (o < head.length - 4 || hasId3) {
                        let buf = head;
                        if (o + 4 > head.length) buf = new Uint8Array(await f.slice(o, o + 4096).arrayBuffer()), o = 0;
                        const RATES = [[11025, 12000, 8000], [0, 0, 0], [22050, 24000, 16000], [44100, 48000, 32000]];
                        const BR = { 11: [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448], 12: [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256], 13: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], 21: [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256], 22: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160], 23: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160] };
                        const ADTS_RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
                        for (let k = o; k < buf.length - 4 && k < o + 8192; k++) {
                            if (buf[k] === 0xFF && (buf[k + 1] & 0xF6) === 0xF0) {
                                // ADTS AAC syncword (0xFFF, layer === 0)
                                const sri = (buf[k + 2] >> 2) & 0x0F;
                                if (sri < ADTS_RATES.length) {
                                    info.rate = ADTS_RATES[sri];
                                    info.fmt = 'AAC';
                                    info.realFmt = 'AAC (ADTS)';
                                    info.realExts = ['aac', 'adts'];
                                    break;
                                }
                            }
                            if (buf[k] === 0xFF && (buf[k + 1] & 0xE0) === 0xE0) {
                                const ver = (buf[k + 1] >> 3) & 3, layer = (buf[k + 1] >> 1) & 3, bi = buf[k + 2] >> 4, ri = (buf[k + 2] >> 2) & 3;
                                if (ver === 1 || layer === 0 || bi === 0 || bi === 15 || ri === 3) continue;
                                info.rate = RATES[ver][ri];
                                const key = (ver === 3 ? 1 : 2) * 10 + (4 - layer);
                                info.kbps = (BR[key] || [])[bi] || 0;
                                const verName = ver === 3 ? 'MPEG-1' : (ver === 2 ? 'MPEG-2' : 'MPEG-2.5');
                                const layerName = layer === 1 ? 'Layer III' : (layer === 2 ? 'Layer II' : 'Layer I');
                                info.fmt = layer === 1 ? 'MP3' : (layer === 2 ? 'MP2' : 'MP1');
                                info.realFmt = `${info.fmt} (${verName} ${layerName})`;
                                info.realExts = layer === 1 ? ['mp3'] : (layer === 2 ? ['mp2', 'mp3'] : ['mp1', 'mp3']);
                                break;
                            }
                        }
                        if (!info.realFmt && hasId3) {
                            info.fmt = 'MP3';
                            info.realFmt = 'MP3 (ID3)';
                            info.realExts = ['mp3'];
                        }
                    }
                }
            } catch (e) {}
            if (!info.kbps && f.size) {
                let dur = (track === playlist[currentIndex]) ? audio.duration : (track.duration || track.dur || 0);
                if (!isFinite(dur) || dur <= 0) dur = await probeDurationOnly(f);
                if (dur > 0) info.kbps = Math.round(f.size * 8 / dur / 1000);
            }
            track._tech = info;
            return info;
        }

        // Đọc thời lượng thẳng từ header tệp (nhanh, không cần decode): MP3 (Xing/Info/VBRI hoặc ước CBR), FLAC, WAV
        async function parseDurationFromHeader(file) {
            try {
                const buf = new Uint8Array(await file.slice(0, 131072).arrayBuffer());
                const dv = new DataView(buf.buffer);
                const str = (o, n) => String.fromCharCode.apply(null, buf.subarray(o, o + n));
                if (str(0, 4) === 'fLaC') {
                    let o = 4;
                    while (o + 4 < buf.length) {
                        const type = buf[o] & 0x7F, last = buf[o] & 0x80, len = (buf[o + 1] << 16) | (buf[o + 2] << 8) | buf[o + 3];
                        if (type === 0 && o + 4 + 18 <= buf.length) {
                            const rate = (buf[o + 14] << 12) | (buf[o + 15] << 4) | (buf[o + 16] >> 4);
                            const total = (buf[o + 17] & 0x0F) * 4294967296 + dv.getUint32(o + 18);
                            return rate > 0 ? total / rate : 0;
                        }
                        if (last) break;
                        o += 4 + len;
                    }
                    return 0;
                }
                if (str(0, 4) === 'RIFF' && str(8, 4) === 'WAVE') {
                    let o = 12, byteRate = 0;
                    while (o + 8 < buf.length) {
                        const id = str(o, 4), len = dv.getUint32(o + 4, true);
                        if (id === 'fmt ') byteRate = dv.getUint32(o + 16, true);
                        else if (id === 'data') return byteRate > 0 ? Math.min(len, file.size - o - 8) / byteRate : 0;
                        o += 8 + len + (len & 1);
                    }
                    return 0;
                }
                // MP3
                let o = 0;
                if (str(0, 3) === 'ID3') o = 10 + (((buf[6] & 0x7F) << 21) | ((buf[7] & 0x7F) << 14) | ((buf[8] & 0x7F) << 7) | (buf[9] & 0x7F));
                let tail = buf, base = 0;
                if (o + 4096 > buf.length) { tail = new Uint8Array(await file.slice(o, o + 8192).arrayBuffer()); base = o; o = 0; }
                else { tail = buf; base = 0; }
                const dv2 = new DataView(tail.buffer);
                const RATES = [[11025, 12000, 8000], [0, 0, 0], [22050, 24000, 16000], [44100, 48000, 32000]];
                const BR = { 13: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], 12: [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384], 11: [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448], 23: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160], 22: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160], 21: [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256] };
                for (let k = o; k < tail.length - 8 && k < o + 8192; k++) {
                    if (tail[k] !== 0xFF || (tail[k + 1] & 0xE0) !== 0xE0) continue;
                    const ver = (tail[k + 1] >> 3) & 3, layer = (tail[k + 1] >> 1) & 3, bi = tail[k + 2] >> 4, ri = (tail[k + 2] >> 2) & 3;
                    if (ver === 1 || layer === 0 || bi === 0 || bi === 15 || ri === 3) continue;
                    const rate = RATES[ver][ri];
                    const mpeg1 = ver === 3;
                    const kbps = (BR[(mpeg1 ? 1 : 2) * 10 + (4 - layer)] || [])[bi] || 0;
                    if (!rate || !kbps) continue;
                    const spf = layer === 3 ? 384 : (layer === 2 || mpeg1 ? 1152 : 576);
                    const mono = ((tail[k + 3] >> 6) & 3) === 3;
                    const side = mpeg1 ? (mono ? 17 : 32) : (mono ? 9 : 17);
                    const x = k + 4 + side;
                    const tag = x + 4 <= tail.length ? String.fromCharCode(tail[x], tail[x + 1], tail[x + 2], tail[x + 3]) : '';
                    if ((tag === 'Xing' || tag === 'Info') && x + 12 <= tail.length) {
                        const flags = dv2.getUint32(x + 4);
                        if (flags & 1) { const frames = dv2.getUint32(x + 8); return frames * spf / rate; }
                    }
                    const vb = k + 4 + 32;
                    if (vb + 18 <= tail.length && String.fromCharCode(tail[vb], tail[vb + 1], tail[vb + 2], tail[vb + 3]) === 'VBRI') {
                        return dv2.getUint32(vb + 14) * spf / rate;
                    }
                    // CBR: ước từ kích thước phần âm thanh
                    const audioBytes = file.size - (base + k) - (/* ID3v1 */ 128 > file.size ? 0 : 0);
                    return audioBytes > 0 ? audioBytes * 8 / (kbps * 1000) : 0;
                }
            } catch (e) {}
            return 0;
        }

        async function probeDurationOnly(file) {
            const h = await parseDurationFromHeader(file);
            if (h > 0) return h;
            return probeDurationViaAudio(file);
        }

        function probeDurationViaAudio(file) {
            return new Promise(resolve => {
                let url = null;
                const a = new Audio();
                const done = (v) => { try { a.removeAttribute('src'); a.load(); } catch (e) {} if (url) URL.revokeObjectURL(url); resolve(v); };
                const t = setTimeout(() => done(0), 4000);
                a.preload = 'metadata';
                a.onloadedmetadata = () => { clearTimeout(t); done(isFinite(a.duration) ? a.duration : 0); };
                a.onerror = () => { clearTimeout(t); done(0); };
                try { url = URL.createObjectURL(file); a.src = url; } catch (e) { clearTimeout(t); done(0); }
            });
        }

        async function buildMoreInfoData(track) {
            if (!track) return { items: [], lyricTitle: '', lyricItems: [] };
            const isCur = track === playlist[currentIndex];
            let tech = null;
            if (track.file) {
                try { tech = await probeAudioInfo(track); } catch (e) { tech = null; }
            }

            // Bài chưa phát: chưa có thời lượng -> đọc nhanh metadata bằng audio tạm
            let knownDur = isCur ? audio.duration : (track.duration || track.dur || 0);
            if ((!isFinite(knownDur) || knownDur <= 0) && track.file) {
                const d = await probeDurationOnly(track.file);
                if (d > 0) { knownDur = d; if (!isCur) track.duration = d; }
            }

            const unknownStr = currentLangDict['moreinfo.unknown'] || 'Không rõ';
            const fileStr = currentLangDict['moreinfo.file_type'] || 'Tệp';
            const rawFilePath = (track.nativeLocation || (track.file && (track.file.webkitRelativePath || track.file.path)) || '').trim();
            const items = [];
            items.push({
                icon: 'music_note',
                label: (track.file && track.file.type) || `${fileStr} ${track.ext || ''}`.trim(),
                value: formatFileSizeVi(track.file ? track.file.size : null)
            });
            // Dòng "Định dạng theo cấu trúc tệp" ngay bên dưới dòng Định dạng tệp
            {
                const extClean = (track.ext || '').replace(/^\./, '').toLowerCase();
                const structParts = [];
                structParts.push((tech && tech.realFmt) ? tech.realFmt : unknownStr);
                if (tech && tech.realFmt && extClean && Array.isArray(tech.realExts) && tech.realExts.length && !tech.realExts.includes(extClean)) {
                    const mismatchTpl = currentLangDict['moreinfo.ext_mismatch'] || 'khác đuôi {ext}';
                    structParts.push(mismatchTpl.replace('{ext}', '.' + extClean));
                }
                try {
                    if (window.AndroidBridge && typeof window.AndroidBridge.nativeAudioState === 'function') {
                        const ns = JSON.parse(window.AndroidBridge.nativeAudioState() || '{}');
                        if (ns && ns.loaded && ns.seekable === false && (!track.nativeId || !ns.id || String(ns.id) === String(track.nativeId))) {
                            structParts.push(currentLangDict['moreinfo.unseekable'] || 'Không hỗ trợ tua');
                        }
                    }
                } catch (e) {}
                items.push({
                    icon: 'data_object',
                    label: currentLangDict['moreinfo.structure_format'] || 'Định dạng theo cấu trúc tệp',
                    value: structParts.join(' • ')
                });
            }
            if (rawFilePath) {
                items.push({
                    icon: 'folder',
                    label: currentLangDict['moreinfo.file_path'] || 'File Path',
                    value: rawFilePath,
                    action: track.nativeLocation ? 'open-folder' : ''
                });
            }
            if (tech && (tech.rate || tech.kbps)) {
                const parts = [];
                if (tech.rate) parts.push((tech.rate / 1000).toLocaleString(savedLanguage === 'en' ? 'en-US' : 'vi-VN', { maximumFractionDigits: 1 }) + ' kHz');
                if (tech.kbps) parts.push(tech.kbps + ' kbps');
                if (tech.fmt) parts.push(tech.fmt);
                items.push({
                    icon: 'graphic_eq',
                    label: currentLangDict['moreinfo.quality'] || 'Chất lượng âm thanh',
                    value: parts.join(' • ')
                });
            }
            items.push({
                icon: 'calendar_month',
                label: currentLangDict['moreinfo.date_modified'] || 'Ngày sửa đổi',
                value: formatModifiedDateVi(track.file ? track.file.lastModified : null)
            });
            // Không đọc được thời lượng (0:00) thì ẩn luôn mục này
            if (isFinite(knownDur) && knownDur > 0) items.push({
                icon: 'schedule',
                label: currentLangDict['moreinfo.duration'] || 'Thời lượng',
                value: formatDurationVi(knownDur)
            });
            const isUnknownMeta = (v) => !v || /^(<unknown>|unknown(\s+(artist|album))?|không\s+rõ(\s+(nghệ\s+sĩ|album))?)$/i.test(String(v).trim());
            items.push({ icon: 'edit', label: currentLangDict['moreinfo.title_label'] || 'Tên bài hát', value: track.name || unknownStr });
            items.push({ icon: 'person', label: currentLangDict['moreinfo.artist_label'] || 'Nghệ sĩ', value: window.__artistLabel(track.artist) });
            items.push({ icon: 'album', label: currentLangDict['moreinfo.album_label'] || 'Đĩa nhạc', value: window.__albumLabel(track.album) });
            items.push({ icon: 'edit_note', label: currentLangDict['moreinfo.composer_label'] || 'Nhà soạn nhạc', value: isUnknownMeta(track.composer) ? unknownStr : track.composer });
            if (track.year) items.push({ icon: 'calendar_today', label: currentLangDict['moreinfo.year_label'] || 'Năm', value: String(track.year) });

            const lyInfo = lyricInfoList(track);
            const lyricTitle = lyInfo.length ? (currentLangDict['moreinfo.lyric_info'] || 'Lyric Information') : '';
            const lyricItems = lyInfo.map(([k, v]) => ({
                icon: LRC_INFO_ICONS[k] || 'info',
                label: currentLangDict['moreinfo.lrc_' + k] || LRC_INFO_LABELS[k] || k,
                value: String(v || '')
            }));
            return { items, lyricTitle, lyricItems };
        }
        window.__buildMoreInfoData = buildMoreInfoData;

        async function buildMoreInfoRows(track) {
            const data = await buildMoreInfoData(track);
            const rows = data.items.map(it => moreInfoRowHTML(it.icon, escHtml(it.label), escHtml(it.value)));
            if (data.lyricItems.length) {
                rows.push(`<div style="font-size: calc(13px * var(--font-scale-factor, 1)); font-weight:700; opacity:0.85; margin-top:8px; padding-top:14px; border-top:1px solid var(--playlist-border);">${escHtml(data.lyricTitle)}</div>`);
                data.lyricItems.forEach(it => rows.push(moreInfoRowHTML(it.icon, escHtml(it.label), escHtml(it.value))));
            }
            return rows;
        }
        window.__buildMoreInfoRows = buildMoreInfoRows;
        window.__openMoreInfoModal = (tr) => openMoreInfoModal(tr);

        async function openMoreInfoModal(tr) {
            const track = (tr && tr.name !== undefined) ? tr : playlist[currentIndex];
            if (!track) return;
            const rows = await buildMoreInfoRows(track);
            moreInfoBody.innerHTML = rows.join('');
            moreInfoModal.classList.add('open');
        }

        // Cập nhật trạng thái nút "Thông tin khác": chỉ xám khi chưa có bài nào đang chọn;
        // bài bị lỗi/không phát được vẫn bấm mở được để xem File Path và cấu trúc tệp
        function updateMoreInfoBtnState() {
            const track = playlist[currentIndex];
            moreInfoBtn.disabled = !track;
        }

        moreInfoBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (window.__flags && window.__flags.useSheet() && typeof window.__openSongSheet === 'function') { window.__openSongSheet(playlist[currentIndex]); return; }
            openMoreInfoModal();
        });
        moreInfoClose.addEventListener('click', () => moreInfoModal.classList.remove('open'));
        moreInfoModal.addEventListener('click', (e) => {
            if (e.target === moreInfoModal) moreInfoModal.classList.remove('open');
        });

        // Test nền: mỗi khi audio nạp xong metadata thành công -> bài hát này "mở được",
        // bật nút; nếu audio báo lỗi (file hỏng/không hỗ trợ) -> giữ nút tắt (xám)
        audio.addEventListener('loadedmetadata', () => {
            document.body.classList.toggle('has-video', audio.videoWidth > 0);
            if (!audioCtx) { try { initVisualizer(); } catch (e) {} }
            if (typeof pipSyncVideo === 'function') pipSyncVideo(false);
            const track = playlist[currentIndex];
            if (track) track.canOpen = true;
            updateMoreInfoBtnState();
        });
        audio.addEventListener('error', () => {
            const track = playlist[currentIndex];
            if (track) track.canOpen = false;
            updateMoreInfoBtnState();
        });

        let metadataLoadTimeoutId = null;
        let metadataEditorRevealed = false;
        let metadataEditorReady = false;      // true khi iframe đã tải xong LẦN ĐẦU (chỉ 1 lần duy nhất)
        let metadataEditorPendingOpen = false; // true nếu người dùng bấm mở trước khi kịp tải xong lần đầu

        function clearMetadataLoadTimeout() {
            if (metadataLoadTimeoutId) {
                clearTimeout(metadataLoadTimeoutId);
                metadataLoadTimeoutId = null;
            }
        }

        function showMetadataLoadTimeoutError() {
            document.getElementById('metadata-loading-spinner').style.display = 'none';
            document.getElementById('metadata-loading-timeout-dialog').style.display = 'block';
        }

        function hideMetadataLoadTimeoutError() {
            document.getElementById('metadata-loading-timeout-dialog').style.display = 'none';
            document.getElementById('metadata-loading-spinner').style.display = 'flex';
        }

        // Hàm dùng chung để hiện iframe trình chỉnh sửa + chạy animation trượt vào —
        // gọi từ cả nhánh nhận 'load_success' thật lẫn nhánh bấm "Vẫn tiếp tục",
        // để 2 trường hợp luôn có animation giống hệt nhau, và idempotent để
        // load_success đến muộn (sau khi đã bấm Vẫn tiếp tục) không làm gì thêm nữa.
        function revealMetadataEditor() {
            if (metadataEditorRevealed) return;
            metadataEditorRevealed = true;
            clearMetadataLoadTimeout();
            hideMetadataLoadTimeoutError();
            document.getElementById('metadata-loading-overlay').style.display = 'none';
            metadataIframe.style.right = '0';
        }
        window.__isMetadataEditorOpen = function () {
            if (!metadataIframe) return false;
            const r = metadataIframe.style.right;
            return r === '0' || r === '0px';
        };
        window.__handleMetadataEditorBack = function () {
            if (!window.__isMetadataEditorOpen()) return false;
            try {
                const cw = metadataIframe.contentWindow;
                if (cw && typeof cw.__metaAndroidBack === 'function') {
                    cw.__metaAndroidBack();
                    return true;
                }
                if (cw) {
                    cw.postMessage({ type: 'androidBack' }, '*');
                    return true;
                }
            } catch (e) {}
            metadataIframe.style.right = 'calc(-1 * var(--vw))';
            return true;
        };

        let pendingCover;   // undefined = không đổi; null = xoá; dataURL = ảnh mới (chỉ ghi khi bấm Lưu)
        function sendLoadDataToEditor() {
            const track = playlist[currentIndex];
            if (!track) return;
            pendingCover = undefined;
            metadataIframe.contentWindow.postMessage({
                type: 'load',
                title: track.name || '',
                artist: /^(<unknown>|unknown( artist)?)$/i.test(String(track.artist || '').trim()) ? '' : (track.artist || ''),
                album: /^(<unknown>|unknown( album)?)$/i.test(String(track.album || '').trim()) ? '' : (track.album || ''),
                genre: track.genre || '',
                composer: track.composer || '',
                lyric: track.lyricsRaw || '',
                video: !!track.isVideo,
                cover: track.cover || ''
            }, '*');
        }

        // CHIẾN LƯỢC MỚI: tải iframe trình chỉnh sửa DUY NHẤT MỘT LẦN ngay lúc vào
        // trang (ẩn sẵn ngoài rìa phải màn hình qua CSS right:-100vw có sẵn), thay vì
        // tạo mới document mỗi lần bấm mở — việc gán lại srcdoc liên tục mỗi lần mở
        // trước đây chính là thứ khiến "Metadata Editor tải lâu hơn" sau một thời gian
        // dùng: mỗi lần mở là parse + chạy lại toàn bộ HTML/CSS/JS của editor từ đầu.
        // Giờ mở/đóng chỉ là trượt qua trượt lại, document iframe sống xuyên suốt phiên.
        metadataIframe.onload = () => {
            metadataEditorReady = true;
            updateFontScaleFactor();
            applyTranslations(currentLangDict, metadataIframe.contentDocument);
            if (metadataEditorPendingOpen) {
                metadataEditorPendingOpen = false;
                sendLoadDataToEditor();
                if (openLrcSearchPending) { openLrcSearchPending = false; metadataIframe.contentWindow.postMessage({ type: 'openLrcSearch' }, '*'); }
            }
        };
        metadataIframe.srcdoc = document.getElementById('metadata-editor-template').innerHTML;

        btnEditMetadataFields.addEventListener('click', () => {
            editOptionsModal.classList.remove('open');
            metadataEditorRevealed = false;

            if (metadataEditorReady) {
                // Editor đã sống sẵn từ trước -> chỉ cần gửi dữ liệu bài hiện tại, gần
                // như tức thì, không cần hiện màn hình loading/đợi gì nữa
                sendLoadDataToEditor();
                return;
            }

            // Hiếm khi xảy ra: người dùng bấm mở ngay khi editor còn đang tải lần đầu
            hideMetadataLoadTimeoutError();
            document.getElementById('metadata-loading-overlay').style.display = 'flex';
            metadataEditorPendingOpen = true;

            clearMetadataLoadTimeout();
            metadataLoadTimeoutId = setTimeout(() => {
                if (!metadataEditorRevealed) {
                    showMetadataLoadTimeoutError();
                }
            }, 10000);
        });

        document.getElementById('metadata-timeout-ok').addEventListener('click', () => {
            clearMetadataLoadTimeout();
            metadataEditorPendingOpen = false;
            document.getElementById('metadata-loading-overlay').style.display = 'none';
            // KHÔNG đụng vào srcdoc nữa -> để iframe tiếp tục tải nền, sẵn sàng cho lần thử sau
        });

        document.getElementById('metadata-timeout-continue').addEventListener('click', () => {
            // Vẫn tiếp tục: không còn chờ tải xong nữa, hiện iframe ra ngay với animation
            // trượt y hệt lúc tải thành công bình thường
            revealMetadataEditor();
        });

        window.addEventListener('message', async (e) => {
            const d = e.data;
            if (!d) return;

            if (d === 'load_success') {
                revealMetadataEditor();
            }
            // Khi nhận được "close" từ iframe: CHỈ vuốt iframe ra rìa phải, không đụng
            // tới srcdoc/document của nó -> giữ nguyên trạng thái sống, mở lại lần sau
            // tức thì. Việc dọn form về rỗng do chính iframe tự làm sau ~1s (đã xử lý
            // bên trong template, đồng bộ với thời lượng animation trượt ra).
            else if (d === 'close') {
                metadataIframe.style.right = 'calc(-1 * var(--vw))'; 
                refreshCurrentTrackUI(); // Cập nhật tên/nghệ sĩ/lời bài hát tại chỗ tức thì
            }
            else if (d && d.type === 'artOptions') {
                openAlbumArtDialog();
            }
            else if (d && d.type === 'save' && d.video) {
                // Video: không ghi vào tệp, chỉ lưu phụ đề trong ứng dụng (theo tên + dung lượng tệp)
                const track = playlist[currentIndex];
                if (track) {
                    track.lyricsRaw = d.lyric || '';
                    track.lyrics = d.lyric ? parseLRC(d.lyric) : null;
                    saveVideoSubtitle(track.file, d.lyric || '');
                    renderLyrics(); updatePlaylistUI(); updateFsUI();
                    if (typeof updatePiPUI === 'function') updatePiPUI();
                }
                metadataIframe.contentWindow.postMessage({ type: 'saved', persisted: 'app' }, '*');
            }
            else if (d && d.type === 'save') {
                pendingMetadata = d;
                const titlePrefix = currentLangDict['confirmoverwrite.field_title'] || "Tên: ";
                const artistPrefix = currentLangDict['confirmoverwrite.field_artist'] || "Nghệ sĩ: ";
                const albumPrefix = currentLangDict['confirmoverwrite.field_album'] || "Album: ";
                const untitledStr = currentLangDict['moreinfo.untitled'] || "Chưa đặt tên";
                const unknownStr = currentLangDict['moreinfo.unknown'] || "Chưa rõ";
                document.getElementById('overwrite-details-title').innerText = titlePrefix + (d.title || (playlist[currentIndex] && playlist[currentIndex].file ? playlist[currentIndex].file.name.replace(/\.[^/.]+$/, '') : untitledStr));
                document.getElementById('overwrite-details-artist').innerText = artistPrefix + (d.artist || unknownStr);
                document.getElementById('overwrite-details-album').innerText = albumPrefix + (d.album || unknownStr);
                document.getElementById('overwrite-details-genre').innerText = (currentLangDict['confirmoverwrite.field_genre'] || 'Thể loại: ') + (d.genre || '-');
                document.getElementById('overwrite-details-composer').innerText = (currentLangDict['confirmoverwrite.field_composer'] || 'Nhà soạn nhạc: ') + (d.composer || '-');
                {
                    const wrap = document.getElementById('overwrite-art-wrap'), im = document.getElementById('overwrite-art-img'), no = document.getElementById('overwrite-art-none');
                    wrap.style.display = pendingCover === undefined ? 'none' : '';
                    if (pendingCover) { im.src = pendingCover; im.style.display = 'block'; no.style.display = 'none'; }
                    else { im.removeAttribute('src'); im.style.display = 'none'; no.style.display = ''; }
                }
                { const ly = document.getElementById('overwrite-details-lyric'); ly.value = d.lyric || ''; ly.scrollTop = 0; }
                confirmOverwriteModal.classList.add('open');
            }
        });

        document.getElementById('confirm-overwrite-cancel').addEventListener('click', () => {
            confirmOverwriteModal.classList.remove('open');
            metadataIframe.contentWindow.postMessage('cancelSave', '*');
            pendingMetadata = null;
        });

        document.getElementById('confirm-overwrite-save').addEventListener('click', async () => {
            confirmOverwriteModal.classList.remove('open');
            if (!pendingMetadata) return;

            const trk = playlist[currentIndex];
            const oldCover = trk ? { cover: trk.cover, buf: trk.newCoverBuffer } : null;
            if (trk && pendingCover !== undefined) {
                if (pendingCover) {
                    try { trk.newCoverBuffer = await (await fetch(pendingCover)).arrayBuffer(); trk.cover = pendingCover; } catch (e) {}
                } else { trk.cover = null; trk.newCoverBuffer = null; }
            }
            const result = await writeAudioMetadata(pendingMetadata);
            if (!result.ok && trk && oldCover) { trk.cover = oldCover.cover; trk.newCoverBuffer = oldCover.buf; }
            if (result.ok) {
                metadataIframe.contentWindow.postMessage({ type: 'saved', persisted: result.persisted }, '*');
                
                const track = playlist[currentIndex];
                if (pendingCover !== undefined) {
                    if (track.cover) { artImg.src = track.cover; artImg.classList.remove('hidden'); artPlaceholder.classList.add('hidden'); bgPreview.style.backgroundImage = `url(${track.cover})`; }
                    else { artImg.classList.add('hidden'); artPlaceholder.classList.remove('hidden'); bgPreview.style.backgroundImage = 'none'; }
                    if (!audio.paused) refreshDynamicAccent(track);
                    pendingCover = undefined;
                }
                trackNameEl.innerText = track.name;
                trackArtistEl.innerText = `${window.__artistLabel(track.artist)} | ${track.ext}`;
                renderLyrics();
                applyMarquee();
                updatePlaylistUI();
                updateMediaSession();
                updateFsUI();
                if(typeof updatePiPUI === 'function') updatePiPUI();
            } else {
                metadataIframe.contentWindow.postMessage({ type: 'fail', error: result.error || '' }, '*');
            }
            pendingMetadata = null;
        });

        // --- NHẬN DIỆN NGÔN NGỮ LỜI BÀI HÁT (dùng cho mã ngôn ngữ ISO 639-2 của frame USLT) ---
        // Lưu ý: browser-id3-writer lưu text bằng UTF-16 nên tự thân đã hỗ trợ đầy đủ
        // Unicode (tiếng Việt có dấu, tiếng Trung, Nhật, Hàn...); hàm này chỉ chọn đúng
        // mã ngôn ngữ hiển thị trong tag, không ảnh hưởng đến việc mã hoá ký tự.
        function detectLyricLanguageCode(text) {
            if (!text) return 'und';
            if (/[\u3040-\u30ff]/.test(text)) return 'jpn';       // Hiragana / Katakana
            if (/[\uac00-\ud7a3]/.test(text)) return 'kor';       // Hangul (Hàn)
            if (/[\u4e00-\u9fff]/.test(text)) return 'chi';       // Chữ Hán (Trung)
            if (/[àáạảãăằắặẳẵâầấậẩẫèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i.test(text)) return 'vie'; // Có dấu tiếng Việt
            return 'eng';
        }

        // Gỡ bỏ toàn bộ thẻ ID3v2 cũ ở đầu tệp (kể cả khi trước đó bị chồng nhiều lớp) trước khi ghi thẻ mới bằng ID3Writer
        function stripId3v2Headers(arrayBuffer) {
            const bytes = new Uint8Array(arrayBuffer);
            let offset = 0;
            while (offset + 10 <= bytes.length
                && bytes[offset] === 0x49 && bytes[offset + 1] === 0x44 && bytes[offset + 2] === 0x33) {
                const ver = bytes[offset + 3];
                const flags = bytes[offset + 5];
                if (ver < 2 || ver > 4) break;
                const b6 = bytes[offset + 6], b7 = bytes[offset + 7], b8 = bytes[offset + 8], b9 = bytes[offset + 9];
                if ((b6 | b7 | b8 | b9) & 0x80) break;
                const tagSize = (b6 << 21) | (b7 << 14) | (b8 << 7) | b9;
                const footerSize = (ver === 4 && (flags & 0x10)) ? 10 : 0;
                const next = offset + 10 + tagSize + footerSize;
                if (next <= offset || next > bytes.length) break;
                offset = next;
            }
            return offset > 0 ? arrayBuffer.slice(offset) : arrayBuffer;
        }

        function syncUpdatedTrackToLibraries(track) {
            if (!track) return;
            const matchId = (t) => (t && (t.nativeLocation || t.rawName || t.name || '')).toLowerCase();
            const tid = matchId(track);
            const nid = track.nativeId ? String(track.nativeId) : '';
            const pools = [];
            if (Array.isArray(window.__mobileLibrary)) pools.push(window.__mobileLibrary);
            if (Array.isArray(playlist)) pools.push(playlist);
            pools.forEach(arr => {
                arr.forEach(item => {
                    if (!item || item === track) return;
                    const same = (nid && item.nativeId && String(item.nativeId) === nid)
                        || (tid && matchId(item) === tid);
                    if (!same) return;
                    item.file = track.file;
                    item.name = track.name;
                    item.artist = track.artist;
                    item.album = track.album;
                    item.genre = track.genre;
                    item.composer = track.composer;
                    item.cover = track.cover;
                    item._hasRealCover = track._hasRealCover;
                    item.lyrics = track.lyrics;
                    item.lyricsRaw = track.lyricsRaw;
                    item._embeddedLyricsRaw = track._embeddedLyricsRaw;
                    item._fullTagsHydrated = true;
                    item._tagsHydrated = true;
                    item._lyricNativeTried = true;
                    item._metaLoading = false;
                    item._metaLoaded = true;
                    item._bgCoverChecked = true;
                    item._metaFromCache = true;
                    item._unsavedLocalEdit = track._unsavedLocalEdit;
                    item._tech = null;
                    item.url = track.url;
                    item._blobLoaded = track._blobLoaded;
                });
            });
        }

        async function writeAudioMetadata(meta) {
            const track = playlist[currentIndex];
            if (!track || !track.file) {
                return { ok: false, persisted: false, error: 'Source audio file reference is missing.' };
            }
            if (typeof ID3Writer !== 'function') {
                return { ok: false, persisted: false, error: 'ID3Writer library is not loaded (check internet connection or reload the app).' };
            }

            try {
                let rawBuffer;
                try {
                    rawBuffer = await track.file.arrayBuffer();
                } catch (readErr) {
                    throw new Error('Failed to read audio file: ' + (readErr && readErr.message ? readErr.message : String(readErr)));
                }
                if (!rawBuffer || rawBuffer.byteLength === 0) {
                    throw new Error('Audio file buffer is empty (0 bytes).');
                }
                const cleanBuffer = stripId3v2Headers(rawBuffer);
                const writer = new ID3Writer(cleanBuffer);

                if (!meta.title) meta.title = (track.file && track.file.name ? track.file.name : track.name).replace(/\.[^/.]+$/, '');
                writer.setFrame('TIT2', meta.title || '')
                      .setFrame('TPE1', [meta.artist || ''])
                      .setFrame('TALB', meta.album || '')
                      .setFrame('TCON', [meta.genre || ''])
                      .setFrame('TCOM', [meta.composer || '']);

                if (meta.lyric) {
                    writer.setFrame('USLT', {
                        language: detectLyricLanguageCode(meta.lyric),
                        description: 'Lyrics',
                        lyrics: meta.lyric
                    });
                }

                let coverBuffer = null;
                if (track.newCoverBuffer) {
                    coverBuffer = track.newCoverBuffer;
                } else if (track.cover && track.cover.startsWith('data:')) {
                    const res = await fetch(track.cover);
                    if (!res.ok) throw new Error('Failed to read cover image (HTTP ' + res.status + ').');
                    coverBuffer = await res.arrayBuffer();
                }

                if (coverBuffer && coverBuffer.byteLength > 0) {
                    try {
                        writer.setFrame('APIC', {
                            type: 3,
                            data: coverBuffer,
                            description: 'Cover',
                            useUnicodeEncoding: false
                        });
                    } catch (apicErr) {
                        throw new Error('Cover image (APIC) unsupported or invalid: ' + (apicErr && apicErr.message ? apicErr.message : String(apicErr)));
                    }
                }

                writer.addTag();
                const taggedBuffer = writer.arrayBuffer;
                const taggedBlob = new Blob([taggedBuffer], { type: 'audio/mpeg' });

                // persisted = true chỉ khi ghi thành công THẲNG vào file gốc trên đĩa.
                // Nếu không có fileHandle (mở nhạc kiểu <input type=file> cũ, hoặc trình
                // duyệt không hỗ trợ File System Access API) hoặc bị từ chối quyền ghi,
                // mọi thay đổi chỉ tồn tại tạm trong bộ nhớ (blob) của phiên làm việc này
                // — KHÔNG có cách nào để bất kỳ web app nào ghi thẳng vào ổ cứng trong
                // trường hợp đó, đây là giới hạn bảo mật cứng của trình duyệt, không phải bug.
                let persisted = false;
                if (track.fileHandle) {
                    try {
                        const writable = await track.fileHandle.createWritable();
                        await writable.write(taggedBlob);
                        await writable.close();
                        persisted = true;
                        console.log("Đã ghi đè trực tiếp lên ổ cứng thông qua File System Access API!");
                    } catch (fsErr) {
                        console.warn("Lỗi ghi trực tiếp đĩa (thiếu quyền ghi hoặc handle đã cũ), chỉ giữ lưu trữ tạm thời:", fsErr);
                    }
                }
                if (!persisted && window.AndroidBridge && typeof window.AndroidBridge.overwriteFileChunk === 'function' && (track.nativeId || track.nativeLocation || track.nativeName)) {
                    try {
                        const CH = 768 * 1024;
                        const txId = 'ov_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
                        const total = taggedBlob.size;
                        let okWrite = true;
                        let needPerm = false;
                        for (let o = 0; o < total || o === 0; o += CH) {
                            const buf = new Uint8Array(await taggedBlob.slice(o, o + CH).arrayBuffer());
                            let bin = '';
                            for (let i = 0; i < buf.length; i += 8192) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 8192));
                            const err = window.AndroidBridge.overwriteFileChunk(
                                track.nativeId || '',
                                track.nativeLocation || '',
                                txId,
                                btoa(bin),
                                o + CH >= total,
                                track.nativeName || (track.file && track.file.name) || ''
                            );
                            if (err) {
                                console.warn("Lỗi ghi đè tệp qua khung app Android:", err);
                                if (err === 'NEED_FILE_PERMISSION') needPerm = true;
                                okWrite = false;
                                break;
                            }
                            if (total === 0) break;
                        }
                        if (needPerm) {
                            showToast(tr2('metadata.android_need_file_perm', 'Vui lòng cấp quyền truy cập tệp để ghi đè vào tệp gốc, sau đó bấm Lưu lại.'), 'folder_open');
                        }
                        if (okWrite) {
                            persisted = true;
                            console.log("Đã ghi đè trực tiếp tệp gốc thông qua AndroidBridge!");
                        }
                    } catch (abErr) {
                        console.warn("Lỗi gửi dữ liệu ghi đè tới khung app Android:", abErr);
                    }
                }

                const wasPlaying = !audio.paused && !audio.ended;
                const prevTime = (isFinite(audio.currentTime) && audio.currentTime > 0) ? audio.currentTime : 0;

                const origFileName = track.nativeName || (track.file && track.file.name) || ((meta.title || track.name) + ".mp3");
                const newFile = new File([taggedBlob], origFileName, { type: 'audio/mpeg', lastModified: Date.now() });
                newFile.__nativeId = track.nativeId || null;
                newFile.__nativeLocation = track.nativeLocation || '';
                newFile.__nativeName = origFileName;
                newFile.__fromLibrary = !!track.fromLibrary;
                delete track.newCoverBuffer;
                track.file = newFile;
                track.name = meta.title || track.name;
                track.artist = meta.artist || 'UNKNOWN ARTIST';
                track.album = meta.album || 'Unknown Album';
                track.genre = meta.genre || '';       // Trống -> để trắng thật sự, không giữ lại giá trị cũ
                track.composer = meta.composer || ''; // Trống -> để trắng thật sự, không giữ lại giá trị cũ
                track._hasRealCover = !!track.cover;
                track.lyrics = meta.lyric ? parseLRC(meta.lyric) : null;
                track.lyricsRaw = meta.lyric || "";
                track._embeddedLyricsRaw = meta.lyric || "";
                track._fullTagsHydrated = true;
                track._tagsHydrated = true;
                track._lyricNativeTried = true;
                track._metaLoading = false;
                track._metaLoaded = true;
                track._bgCoverChecked = true;
                track._metaFromCache = true;
                track._unsavedLocalEdit = !persisted;
                track._tech = null;

                if (persisted && window.IS_ANDROID_APP && track.fromLibrary && track.nativeStreamUrl) {
                    // Đã ghi đè thẳng xuống tệp gốc trên Android -> giữ nguyên luồng Native ExoPlayer và nạp lại metadata mới tại đúng vị trí đang nghe
                    if (track.url && track.url.startsWith('blob:')) {
                        try { URL.revokeObjectURL(track.url); } catch (e) {}
                    }
                    track.url = track.nativeStreamUrl;
                    track._blobLoaded = false;
                    if (prevTime > 0) window.__restoreStartMs = Math.round(prevTime * 1000);
                    audio.src = track.nativeStreamUrl;
                    if (wasPlaying) audio.play().catch(() => {});
                } else {
                    if (track.url && track.url.startsWith('blob:')) {
                        try { URL.revokeObjectURL(track.url); } catch (e) {}
                    }
                    track.url = URL.createObjectURL(newFile);
                    track._blobLoaded = true;
                    audio.src = track.url;
                    if (prevTime > 0) {
                        audio.addEventListener('loadedmetadata', () => {
                            try { audio.currentTime = Math.min(prevTime, isFinite(audio.duration) ? audio.duration : prevTime); } catch (e) {}
                        }, { once: true });
                    }
                    if (wasPlaying) audio.play().catch(() => {});
                }

                syncUpdatedTrackToLibraries(track);
                if (typeof window.__saveTrackMetaToCache === 'function') {
                    try { window.__saveTrackMetaToCache(track); } catch (e) {}
                }
                if (typeof window.__renderMobileLibrary === 'function') {
                    try { window.__renderMobileLibrary(); } catch (e) {}
                }
                if (typeof window.__refreshMobileLibraryViews === 'function') {
                    try { window.__refreshMobileLibraryViews(); } catch (e) {}
                }
                if (typeof window.__syncMobileMiniPlayer === 'function') {
                    try { window.__syncMobileMiniPlayer(); } catch (e) {}
                }

                // Không ghi thẳng được vào file gốc -> tự động tải file đã cập nhật thẻ về
                // máy, để người dùng không mất thay đổi khi tải lại trang / mở lại file gốc.
                if (!persisted) {
                    const dlUrl = URL.createObjectURL(taggedBlob);
                    const a = document.createElement('a');
                    a.href = dlUrl;
                    a.download = newFile.name;
                    document.body.appendChild(a);
                    a.click();
                    a.remove();
                    setTimeout(() => URL.revokeObjectURL(dlUrl), 5000);
                }

                return { ok: true, persisted };
            } catch (err) {
                const errMsg = err && err.message ? err.message : String(err || 'Unknown error');
                console.error("Lỗi biên soạn tag ID3:", err);
                return { ok: false, persisted: false, error: errMsg };
            }
        }


        // --- STREAMING_CHUNK:Preparing the Interactive Thumbnail Cropper... ---
        // --- HỆ THỐNG THUMBNAIL EDITOR (CẮT & XOAY) ---
        const thumbnailEditorModal = document.getElementById('thumbnail-editor-modal');
        const thumbEditorClose = document.getElementById('thumb-editor-close');
        const thumbEditorPreview = document.getElementById('thumb-editor-preview');
        const thumbEditorPlaceholder = document.getElementById('thumb-editor-placeholder');
        
        const btnThumbUpload = document.getElementById('btn-thumb-upload');
        const btnThumbDelete = document.getElementById('btn-thumb-delete');
        const btnThumbCancel = document.getElementById('btn-thumb-cancel');

        const thumbFileInput = document.getElementById('thumb-file-input');
        const cropRotateModal = document.getElementById('crop-rotate-modal');
        const cropCanvas = document.getElementById('crop-canvas');
        const cropZoomSlider = document.getElementById('crop-zoom-slider');
        const btnCropRotate = document.getElementById('btn-crop-rotate');
        const btnCropCancel = document.getElementById('btn-crop-cancel');
        const btnCropOk = document.getElementById('btn-crop-ok');

        const saveThumbConfirmModal = document.getElementById('save-thumb-confirm-modal');
        const saveThumbPreview = document.getElementById('save-thumb-preview');
        const btnSaveThumbCancel = document.getElementById('btn-save-thumb-cancel');
        const btnSaveThumbOk = document.getElementById('btn-save-thumb-ok');

        let cropImg = new Image();
        let zoomValue = 1;
        let rotationDegrees = 0; 
        let panX = 0, panY = 0;
        let isDraggingCrop = false;
        let startDragX = 0, startDragY = 0;
        let currentCroppedDataUrl = null;

        function openAlbumArtDialog() {
            editOptionsModal.classList.remove('open');
            thumbnailEditorModal.classList.add('open');
            
            const track = playlist[currentIndex];
            const curCover = pendingCover !== undefined ? pendingCover : (track && track.cover);
            if (curCover) {
                thumbEditorPreview.src = curCover;
                thumbEditorPreview.style.display = 'block';
                thumbEditorPlaceholder.style.display = 'none';
                btnThumbDelete.style.display = 'inline-flex'; 
            } else {
                thumbEditorPreview.style.display = 'none';
                thumbEditorPlaceholder.style.display = 'block';
                btnThumbDelete.style.display = 'none';
            }
        }
        btnEditThumbnail.addEventListener('click', openAlbumArtDialog);

        thumbEditorClose.addEventListener('click', () => thumbnailEditorModal.classList.remove('open'));
        btnThumbCancel.addEventListener('click', () => thumbnailEditorModal.classList.remove('open'));

        btnThumbDelete.addEventListener('click', () => {
            pendingCover = null;
            thumbnailEditorModal.classList.remove('open');
            try { metadataIframe.contentWindow.postMessage({ type: 'coverChanged', cover: '' }, '*'); } catch (e) {}
        });

        btnThumbUpload.addEventListener('click', () => thumbFileInput.click());

        thumbFileInput.addEventListener('change', (e) => {
            const file = e.target.files[0];
            if (!file) return;

            const reader = new FileReader();
            reader.onload = (ev) => {
                cropImg.onload = () => {
                    thumbnailEditorModal.classList.remove('open');
                    cropRotateModal.classList.add('open');
                    
                    zoomValue = 1;
                    cropZoomSlider.value = 1;
                    rotationDegrees = 0;
                    panX = 0;
                    panY = 0;
                    
                    drawCropCanvas();
                };
                cropImg.src = ev.target.result;
            };
            reader.readAsDataURL(file);
            thumbFileInput.value = ''; 
        });

        // Khung cắt vuông FRAME (px preview) nằm giữa canvas 300x300. Ảnh luôn được phủ kín khung (kiểu "cover"), không lộ nền.
        const CROP_SIZE = 300, CROP_MARGIN = 20, CROP_FRAME = CROP_SIZE - CROP_MARGIN * 2;
        // Tỉ lệ phủ kín khung (ảnh xoay 90° vẫn có cạnh nhỏ nhất như cũ)
        function cropBaseScale() {
            const w = cropImg.naturalWidth || cropImg.width, h = cropImg.naturalHeight || cropImg.height;
            return CROP_FRAME / Math.min(w, h);
        }
        // Giữ ảnh luôn phủ kín khung sau khi kéo/phóng/xoay
        function clampCropPan() {
            const w = cropImg.naturalWidth || cropImg.width, h = cropImg.naturalHeight || cropImg.height;
            const sc = cropBaseScale() * zoomValue;
            const swap = rotationDegrees % 180 !== 0;
            const rw = (swap ? h : w) * sc, rh = (swap ? w : h) * sc;
            const mx = Math.max(0, (rw - CROP_FRAME) / 2), my = Math.max(0, (rh - CROP_FRAME) / 2);
            panX = Math.min(mx, Math.max(-mx, panX));
            panY = Math.min(my, Math.max(-my, panY));
        }
        function drawCropCanvas() {
            const ctx = cropCanvas.getContext('2d');
            const cw = cropCanvas.width = CROP_SIZE;
            const ch = cropCanvas.height = CROP_SIZE;
            clampCropPan();

            ctx.clearRect(0, 0, cw, ch);
            ctx.save();
            ctx.translate(cw / 2 + panX, ch / 2 + panY);
            ctx.rotate((rotationDegrees * Math.PI) / 180);
            const sc = cropBaseScale() * zoomValue;
            const w = cropImg.naturalWidth || cropImg.width, h = cropImg.naturalHeight || cropImg.height;
            ctx.drawImage(cropImg, -w * sc / 2, -h * sc / 2, w * sc, h * sc);
            ctx.restore();

            // Phần ngoài khung được làm tối, khung có viền + góc bo
            const primary = (getComputedStyle(document.documentElement).getPropertyValue('--md-sys-color-primary') || '#d0bcff').trim() || '#d0bcff';
            const R = 16;
            ctx.save();
            ctx.beginPath();
            ctx.rect(0, 0, cw, ch);
            ctx.roundRect(CROP_MARGIN, CROP_MARGIN, CROP_FRAME, CROP_FRAME, R);
            ctx.fillStyle = 'rgba(0,0,0,0.5)';
            ctx.fill('evenodd');
            ctx.restore();
            ctx.strokeStyle = primary;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.roundRect(CROP_MARGIN, CROP_MARGIN, CROP_FRAME, CROP_FRAME, R);
            ctx.stroke();
        }

        cropZoomSlider.addEventListener('input', (e) => {
            zoomValue = parseFloat(cropZoomSlider.value) || 1;
            drawCropCanvas();
        });

        btnCropRotate.addEventListener('click', () => {
            rotationDegrees = (rotationDegrees + 90) % 360;
            drawCropCanvas();
        });

        const registerDragEvents = (element) => {
            let sx = 0, sy = 0, spx = 0, spy = 0;
            const ratio = () => { const r = cropCanvas.getBoundingClientRect(); return r.width ? cropCanvas.width / r.width : 1; };
            const onStart = (clientX, clientY) => {
                isDraggingCrop = true;
                sx = clientX; sy = clientY; spx = panX; spy = panY;
            };
            const onMove = (clientX, clientY) => {
                if (!isDraggingCrop) return;
                const k = ratio();
                panX = spx + (clientX - sx) * k;
                panY = spy + (clientY - sy) * k;
                drawCropCanvas();
            };
            const onEnd = () => isDraggingCrop = false;

            element.addEventListener('mousedown', (e) => onStart(e.clientX, e.clientY));
            window.addEventListener('mousemove', (e) => onMove(e.clientX, e.clientY));
            window.addEventListener('mouseup', onEnd);

            element.addEventListener('touchstart', (e) => {
                if (e.touches.length === 1) onStart(e.touches[0].clientX, e.touches[0].clientY);
            });
            window.addEventListener('touchmove', (e) => {
                if (isDraggingCrop && e.touches.length === 1) {
                    e.preventDefault();
                    onMove(e.touches[0].clientX, e.touches[0].clientY);
                }
            }, { passive: false });
            window.addEventListener('touchend', onEnd);
        };
        registerDragEvents(cropCanvas);

        btnCropCancel.addEventListener('click', () => {
            cropRotateModal.classList.remove('open');
            thumbnailEditorModal.classList.add('open');
        });

        btnCropOk.addEventListener('click', () => {
            // Xuất đúng vùng trong khung ở độ phân giải gốc của ảnh (không vượt 4096, không nhỏ hơn 300)
            const w = cropImg.naturalWidth || cropImg.width, h = cropImg.naturalHeight || cropImg.height;
            clampCropPan();
            const nativePerFrame = 1 / (cropBaseScale() * zoomValue);        // px ảnh gốc ứng với 1px khung
            const OUT = Math.round(Math.min(4096, Math.max(300, CROP_FRAME * nativePerFrame)));
            const k = OUT / CROP_FRAME;                                       // hệ số phóng từ khung -> ảnh xuất
            const finalCanvas = document.createElement('canvas');
            finalCanvas.width = OUT;
            finalCanvas.height = OUT;
            const finalCtx = finalCanvas.getContext('2d');
            finalCtx.imageSmoothingQuality = 'high';
            finalCtx.fillStyle = '#000';
            finalCtx.fillRect(0, 0, OUT, OUT);
            finalCtx.save();
            finalCtx.translate(OUT / 2 + panX * k, OUT / 2 + panY * k);
            finalCtx.rotate((rotationDegrees * Math.PI) / 180);
            const sc = cropBaseScale() * zoomValue * k;
            finalCtx.drawImage(cropImg, -w * sc / 2, -h * sc / 2, w * sc, h * sc);
            finalCtx.restore();

            currentCroppedDataUrl = finalCanvas.toDataURL('image/jpeg', 0.92);
            
            cropRotateModal.classList.remove('open');
            saveThumbConfirmModal.classList.add('open');
            saveThumbPreview.src = currentCroppedDataUrl;
        });

        btnSaveThumbCancel.addEventListener('click', () => {
            saveThumbConfirmModal.classList.remove('open');
            cropRotateModal.classList.add('open');
        });

        btnSaveThumbOk.addEventListener('click', () => {
            saveThumbConfirmModal.classList.remove('open');
            if (!currentCroppedDataUrl) return;
            // Chỉ gửi vào Metadata Editor, chưa ghi vào tệp: chỉ lưu khi bấm Lưu ở đó
            pendingCover = currentCroppedDataUrl;
            try { metadataIframe.contentWindow.postMessage({ type: 'coverChanged', cover: currentCroppedDataUrl }, '*'); } catch (e) {}
        });
