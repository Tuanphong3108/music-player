/* ===== HOW TO USE (USER GUIDE) — Material 3 Expressive, OS-aware, Bilingual ===== */
(function initUserGuideModule() {
    const root = document.getElementById('guide-root');
    if (!root) return;

    let guideData = null;
    let loadingPromise = null;
    let activeTopicId = null;

    const curLang = () => {
        try {
            const l = localStorage.getItem('settings_language') || document.documentElement.lang || 'vi';
            if (l === 'zh-TW') return 'zh-TW';
            if (l === 'zh-CN' || /^zh/i.test(l)) return 'zh-CN';
            if (/^en/i.test(l)) return 'en';
            return 'vi';
        } catch (e) { return 'vi'; }
    };
    const isEn = () => curLang() === 'en';
    const pick = (lang, vi, en, cn, tw) => lang === 'zh-TW' ? tw : lang === 'zh-CN' ? cn : lang === 'en' ? en : vi;
    const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

    function detectOS() {
        const ua = navigator.userAgent || '';
        const plat = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || '';
        if (window.IS_ANDROID_APP || document.documentElement.classList.contains('is-android-app')) {
            return { group: 'android', os: 'android_app', labelVi: 'Android App', labelEn: 'Android App', icon: 'android' };
        }
        if (window.IS_ANDROID_DEVICE || /Android/i.test(ua)) {
            return { group: 'android', os: 'android_web', labelVi: 'Android', labelEn: 'Android', icon: 'smartphone' };
        }
        if (/CrOS/i.test(ua)) {
            return { group: 'desktop', os: 'chromeos', labelVi: 'ChromeOS', labelEn: 'ChromeOS', icon: 'laptop_chromebook' };
        }
        if (/Win/i.test(plat) || /Windows/i.test(ua)) {
            return { group: 'desktop', os: 'windows', labelVi: 'Windows', labelEn: 'Windows', icon: 'desktop_windows' };
        }
        if (/Mac/i.test(plat) || /Macintosh/i.test(ua)) {
            if (navigator.maxTouchPoints > 1) {
                return { group: 'android', os: 'ipad', labelVi: 'iPadOS', labelEn: 'iPadOS', icon: 'tablet_mac' };
            }
            return { group: 'desktop', os: 'macos', labelVi: 'macOS', labelEn: 'macOS', icon: 'laptop_mac' };
        }
        if (/iPhone|iPad|iPod/i.test(ua)) {
            return { group: 'android', os: 'ios', labelVi: 'iOS', labelEn: 'iOS', icon: 'phone_iphone' };
        }
        if (/Linux/i.test(plat) || /Linux/i.test(ua)) {
            return { group: 'desktop', os: 'linux', labelVi: 'Linux', labelEn: 'Linux', icon: 'computer' };
        }
        return { group: 'desktop', os: 'web', labelVi: 'PC / Web', labelEn: 'PC / Web', icon: 'devices' };
    }

    function effectiveGroup() {
        return detectOS().group;
    }

    // Trả về metadata (title, subtitle, intro, icon, mockup, tryAction) đã áp dụng override cho nhóm nền tảng hiện tại
    function resolveTopic(topic, lang, group) {
        const baseLoc = topic[lang] || (lang === 'zh-TW' ? topic['zh-CN'] : null) || topic.en || topic.vi || {};
        const platOv = (group === 'desktop' && topic.desktop) ? topic.desktop : null;
        const ovLoc = platOv ? (platOv[lang] || (lang === 'zh-TW' ? platOv['zh-CN'] : null) || platOv.en || platOv.vi || {}) : {};
        return {
            id: topic.id,
            hue: (platOv && platOv.hue) || topic.hue || '#5b8def',
            icon: (platOv && platOv.icon) || topic.icon || 'menu_book',
            mockup: (platOv && platOv.mockup) || topic.mockup || 'theme',
            title: ovLoc.title || baseLoc.title || '',
            subtitle: ovLoc.subtitle || baseLoc.subtitle || '',
            intro: ovLoc.intro || baseLoc.intro || '',
            steps: (baseLoc.steps || []).filter(s => !Array.isArray(s.platforms) || s.platforms.includes(group)),
            tryAction: (platOv && platOv.tryAction) ? platOv.tryAction : (topic.tryAction || null)
        };
    }

    // Kiểm tra action Try it có khả dụng trên thiết bị thực đang chạy không (khi user chuyển xem chéo Android/PC)
    function isTryActionAvailableOnDevice(actionId) {
        const isMobileUI = document.documentElement.classList.contains('m-ui') || !!window.IS_ANDROID_APP;
        if (actionId === 'open_connect_device' || actionId === 'open_library_settings') return isMobileUI;
        if (actionId === 'open_add_music_pc' || actionId === 'open_output_device_pc' || actionId === 'open_pip_pc') return !isMobileUI;
        return true;
    }

    async function ensureData() {
        if (guideData) return guideData;
        if (loadingPromise) return loadingPromise;
        const CACHE_KEY = 'mp_guide_data_cache_v7';
        loadingPromise = (async () => {
            try {
                const res = await fetch('./guide-data.json', { cache: 'no-cache' });
                if (!res.ok) throw new Error('HTTP ' + res.status);
                const json = await res.json();
                guideData = json;
                try { localStorage.setItem(CACHE_KEY, JSON.stringify(json)); } catch (e) {}
                return json;
            } catch (err) {
                try {
                    const cached = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
                    if (cached && Array.isArray(cached.topics)) {
                        guideData = cached;
                        return cached;
                    }
                } catch (e) {}
                throw err;
            } finally {
                loadingPromise = null;
            }
        })();
        return loadingPromise;
    }

    // Mini-UI minh họa khớp giao diện thật của app (Android & PC), có animation mượt theo chuẩn Material 3 Expressive
    function buildMockup(type, lang) {
        const T = (vi, en, cn, tw) => pick(lang, vi, en, cn, tw);
        const isAnd = effectiveGroup() === 'android';
        const wavySvg = `
            <div class="gd-wavy">
                <div class="gd-wavy-act">
                    <svg class="gd-wavy-svg" height="12">
                        <defs>
                            <pattern id="gdWavePat" width="24" height="12" patternUnits="userSpaceOnUse">
                                <path d="M0 6 Q 6 1.5, 12 6 T 24 6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>
                            </pattern>
                        </defs>
                        <rect x="0" y="0" width="100%" height="12" fill="url(#gdWavePat)"/>
                    </svg>
                </div>
                <span class="gd-wavy-thumb"></span>
                <div class="gd-wavy-rest"></div>
            </div>`;
        switch (type) {
            case 'player':
                if (isAnd) {
                    return `
                    <div class="gd-mock gd-mock-player-and" aria-hidden="true">
                        <div class="gd-and-mini">
                            <div class="gd-mp-art"><span class="material-symbols-rounded">music_note</span></div>
                            <div class="gd-mp-info">
                                <div class="gd-mp-title">${T('Đang phát nhạc', 'Now Playing', '正在播放', '正在播放')}</div>
                                <div class="gd-mp-sub">${T('Chạm để mở toàn màn hình', 'Tap to expand player', '轻点展开播放器', '輕點展開播放器')}</div>
                            </div>
                            <span class="material-symbols-rounded gd-mp-heart">favorite</span>
                            <div class="gd-mp-play gd-morph"><span class="material-symbols-rounded">pause</span></div>
                        </div>
                        ${wavySvg}
                    </div>`;
                }
                return `
                <div class="gd-mock gd-mock-player-pc" aria-hidden="true">
                    <div class="gd-pc-bar">
                        <div class="gd-pc-left">
                            <div class="gd-mp-art sm"><span class="material-symbols-rounded">music_note</span></div>
                            <div class="gd-mp-info">
                                <div class="gd-mp-bar w75"></div>
                                <div class="gd-mp-bar w45 dim"></div>
                            </div>
                        </div>
                        <div class="gd-pc-ctrls">
                            <span class="material-symbols-rounded dim">shuffle</span>
                            <span class="material-symbols-rounded">skip_previous</span>
                            <div class="gd-mp-play sm gd-morph"><span class="material-symbols-rounded">pause</span></div>
                            <span class="material-symbols-rounded">skip_next</span>
                            <span class="material-symbols-rounded dim">repeat</span>
                        </div>
                        <div class="gd-pc-right">
                            <span class="gd-pc-spd">1x</span>
                            <span class="material-symbols-rounded">picture_in_picture_alt</span>
                        </div>
                    </div>
                    ${wavySvg}
                </div>`;
            case 'library':
                return `
                <div class="gd-mock gd-mock-lib" aria-hidden="true">
                    <div class="gd-lib-chips">
                        <span class="on">${T('Bài hát', 'Songs', '歌曲', '歌曲')}</span>
                        <span>${T('Danh sách phát', 'Playlists', '播放列表', '播放清單')}</span>
                        <span>${T('Nghệ sĩ', 'Artists', '歌手', '歌手')}</span>
                        <span>${T('Yêu thích', 'Liked', '喜欢', '喜歡')}</span>
                    </div>
                    <div class="gd-lib-rows">
                        <div class="gd-lib-row active">
                            <i class="gd-dot"><span class="gd-eq-mini"><i></i><i></i><i></i></span></i>
                            <div class="gd-mp-info"><div class="gd-mp-bar w60"></div><div class="gd-mp-bar w45 dim"></div></div>
                            <span class="material-symbols-rounded gd-heart-pop">favorite</span>
                        </div>
                        <div class="gd-lib-row">
                            <i class="gd-dot alt"><span class="material-symbols-rounded">music_note</span></i>
                            <div class="gd-mp-info"><div class="gd-mp-bar w75"></div><div class="gd-mp-bar w45 dim"></div></div>
                            <span class="material-symbols-rounded gd-more-pulse">more_vert</span>
                        </div>
                    </div>
                </div>`;
            case 'queue_pc':
                return `
                <div class="gd-mock gd-mock-lib" aria-hidden="true">
                    <div class="gd-qpc-search">
                        <span class="material-symbols-rounded">search</span>
                        <span>${T('Tìm trong hàng đợi...', 'Search queue...', '搜索播放队列...', '搜尋播放佇列...')}</span>
                        <kbd>Ctrl+F</kbd>
                        <span class="material-symbols-rounded gd-qpc-ic">my_location</span>
                        <span class="material-symbols-rounded gd-qpc-ic on">sort</span>
                    </div>
                    <div class="gd-lib-rows">
                        <div class="gd-lib-row active">
                            <i class="gd-dot"><span class="gd-eq-mini"><i></i><i></i><i></i></span></i>
                            <div class="gd-mp-bar w70"></div>
                            <span class="material-symbols-rounded">drag_indicator</span>
                        </div>
                        <div class="gd-lib-row gd-drag-row">
                            <i class="gd-dot alt"><span class="material-symbols-rounded">music_note</span></i>
                            <div class="gd-mp-bar w60"></div>
                            <span class="material-symbols-rounded">drag_indicator</span>
                        </div>
                    </div>
                </div>`;
            case 'connect':
                return `
                <div class="gd-mock gd-mock-cd-real" aria-hidden="true">
                    <div class="gd-cd-now">
                        <div class="gd-cd-now-top">
                            <span class="gd-cd-ico"><span class="material-symbols-rounded">cast_connected</span></span>
                            <div class="gd-cd-txt">
                                <b>${T('TV Phòng khách', 'Living Room TV', '客厅电视', '客廳電視')}</b>
                                <span>Google Cast • ${T('Đã kết nối', 'Connected', '已连接', '已連線')}</span>
                            </div>
                            <span class="gd-cd-stop"><span class="material-symbols-rounded">cast_connected</span></span>
                        </div>
                        <div class="gd-cd-vol-anim">
                            <div class="gd-cd-vol-act"><span class="material-symbols-rounded">volume_up</span></div>
                            <div class="gd-cd-vol-handle"></div>
                            <div class="gd-cd-vol-inact"><span class="gd-cd-vol-dot"></span></div>
                        </div>
                    </div>
                    <div class="gd-cd-tabs">
                        <span class="on"><span class="material-symbols-rounded">tune</span>${T('Điều khiển', 'Controls', '控制', '控制')}</span>
                        <span><span class="material-symbols-rounded">devices</span>${T('Thiết bị', 'Devices', '设备', '裝置')}</span>
                    </div>
                </div>`;
            case 'output_pc':
                return `
                <div class="gd-mock gd-mock-cd" aria-hidden="true">
                    <div class="gd-out-row on">
                        <span class="gd-out-ic"><span class="material-symbols-rounded">headphones</span></span>
                        <div class="gd-cd-txt">
                            <b>${T('Tai nghe (Bluetooth)', 'Headphones (Bluetooth)', '耳机（蓝牙）', '耳機（藍牙）')}</b>
                            <span>${T('Đang xuất âm thanh', 'Active output', '当前输出', '目前輸出')}</span>
                        </div>
                        <span class="gd-eq-mini lg"><i></i><i></i><i></i></span>
                        <span class="material-symbols-rounded gd-out-chk">check_circle</span>
                    </div>
                    <div class="gd-out-row">
                        <span class="gd-out-ic"><span class="material-symbols-rounded">speaker</span></span>
                        <div class="gd-cd-txt">
                            <b>${T('Loa máy tính', 'PC Speakers', '电脑扬声器', '電腦喇叭')}</b>
                            <span>${T('Mặc định hệ thống', 'System default', '系统默认', '系統預設')}</span>
                        </div>
                    </div>
                </div>`;
            case 'mixer':
                return `
                <div class="gd-mock gd-mock-eq-wrap" aria-hidden="true">
                    <div class="gd-eq-presets">
                        <span class="on">${T('Bass mạnh', 'Bass boost', '重低音', '重低音')}</span>
                        <span>${T('Phẳng', 'Flat', '平坦', '平坦')}</span>
                        <span>${T('Giọng hát', 'Vocal', '人声', '人聲')}</span>
                    </div>
                    <div class="gd-eq-bars">
                        <div class="gd-eq-col"><div class="gd-eq-track"><div class="gd-eq-fill b1"></div></div><span>60</span></div>
                        <div class="gd-eq-col"><div class="gd-eq-track"><div class="gd-eq-fill b2"></div></div><span>230</span></div>
                        <div class="gd-eq-col"><div class="gd-eq-track"><div class="gd-eq-fill b3"></div></div><span>910</span></div>
                        <div class="gd-eq-col"><div class="gd-eq-track"><div class="gd-eq-fill b4"></div></div><span>3.6k</span></div>
                        <div class="gd-eq-col"><div class="gd-eq-track"><div class="gd-eq-fill b5"></div></div><span>14k</span></div>
                    </div>
                </div>`;
            case 'lyrics':
                return `
                <div class="gd-mock gd-mock-lrc" aria-hidden="true">
                    <div class="gd-lrc-pill"><span class="material-symbols-rounded">lyrics</span><span>LRCLIB • .lrc</span></div>
                    <div class="gd-lrc-stage">
                        <div class="gd-lrc-line l1">${T('Cảm nhận giai điệu vang lên...', 'Feel the rhythm in the air...', '感受空气中的节奏...', '感受空氣中的節奏...')}</div>
                        <div class="gd-lrc-line l2">${T('Từng nhịp trống sáng bừng màn đêm', 'Every beat lights up the night', '每个节拍点亮夜空', '每個節拍點亮夜空')}</div>
                        <div class="gd-lrc-line l3">${T('Hoà cùng ánh sáng sớm mai', 'Dancing till the morning light', '随着晨光翩翩起舞', '隨著晨光翩翩起舞')}</div>
                    </div>
                </div>`;
            case 'ai':
                return `
                <div class="gd-mock gd-mock-ai" aria-hidden="true">
                    <div class="gd-ai-head">
                        <span class="gd-ai-badge"><span class="material-symbols-rounded gd-ai-spin">auto_awesome</span><span>Google Gemini</span></span>
                        ${isAnd ? `<span class="gd-ai-chip">${T('Tạo Playlist AI', 'AI Playlist Lab', 'AI 歌单实验室', 'AI 播放清單實驗室')}</span>` : ''}
                        <span class="gd-ai-chip">${T('Dịch lời song ngữ', 'Bilingual Lyrics', '双语歌词', '雙語歌詞')}</span>
                    </div>
                    <div class="gd-ai-card">
                        <div class="gd-ai-orig">${T('Every beat lights up the night', 'Từng nhịp trống sáng bừng màn đêm', 'Every beat lights up the night', 'Every beat lights up the night')}</div>
                        <div class="gd-ai-tr">${T('Từng nhịp trống sáng bừng màn đêm', 'Every beat lights up the night', '每个节拍点亮夜空', '每個節拍點亮夜空')}</div>
                    </div>
                </div>`;
            case 'gemini':
                return `
                <div class="gd-mock gd-mock-gem" aria-hidden="true">
                    <div class="gd-gem-bubble me">${T('Bật vài bài nhạc chill đi', 'Play some chill songs', '放几首放松的歌吧', '放幾首放鬆的歌吧')}</div>
                    <div class="gd-gem-bubble ai">
                        <span class="gd-gem-tool"><span class="material-symbols-rounded">hub</span>Media Player</span>
                        <div class="gd-gem-np">
                            <span class="gd-gem-art"><span class="material-symbols-rounded">music_note</span></span>
                            <span class="gd-gem-meta"><b>${T('Đang phát', 'Now playing', '正在播放', '正在播放')}</b><i>${T('Nhạc chill', 'Chill mix', '放松歌单', '放鬆歌單')}</i></span>
                            <span class="gd-gem-eq"><u></u><u></u><u></u><u></u></span>
                        </div>
                    </div>
                </div>`;
            case 'backup':
                return `
                <div class="gd-mock gd-mock-bk" aria-hidden="true">
                    <div class="gd-bk-node"><span class="material-symbols-rounded">${isAnd ? 'smartphone' : 'computer'}</span></div>
                    <div class="gd-bk-flow">
                        <div class="gd-bk-track"></div>
                        <span class="gd-bk-packet">.mepl</span>
                    </div>
                    <div class="gd-bk-node on">
                        <span class="material-symbols-rounded">folder</span>
                        <span class="gd-bk-ok"><span class="material-symbols-rounded">check</span></span>
                    </div>
                </div>`;
            case 'shortcuts':
                return `
                <div class="gd-mock gd-mock-kbd" aria-hidden="true">
                    <div class="gd-kbd-grid">
                        <kbd class="k1">Space</kbd><kbd class="k2">← / →</kbd><kbd class="k3">Ctrl+F</kbd><kbd class="k4">F11</kbd>
                    </div>
                    <div class="gd-pip-win">
                        <div class="gd-pip-top">
                            <span class="material-symbols-rounded">picture_in_picture_alt</span>
                            <span>Media Player • PiP</span>
                        </div>
                        <div class="gd-pip-body">
                            <div class="gd-mp-art xs"><span class="material-symbols-rounded">music_note</span></div>
                            <div class="gd-mp-info"><div class="gd-mp-bar w70"></div><div class="gd-mp-bar w45 dim"></div></div>
                            <span class="gd-eq-mini"><i></i><i></i><i></i></span>
                            <span class="gd-pip-btn"><span class="material-symbols-rounded">pause</span></span>
                        </div>
                    </div>
                </div>`;
            case 'widgets':
                return `
                <div class="gd-mock gd-mock-wid" aria-hidden="true">
                    <div class="gd-wid-card">
                        <div class="gd-wid-art"><span class="material-symbols-rounded">music_note</span></div>
                        <div class="gd-wid-info">
                            <div class="gd-mp-bar w75"></div>
                            <div class="gd-wid-ctrls">
                                <span class="material-symbols-rounded">skip_previous</span>
                                <span class="gd-wid-play"><span class="material-symbols-rounded">pause</span></span>
                                <span class="material-symbols-rounded">skip_next</span>
                            </div>
                        </div>
                    </div>
                    <div class="gd-qp-sheet">
                        <span class="gd-qp-grab"></span>
                        <div class="gd-qp-row">
                            <span class="material-symbols-rounded">bolt</span>
                            <div><b>Quick Play</b><span>${T('Phát nhanh', 'Instant sheet', '快速播放', '快速播放')}</span></div>
                        </div>
                    </div>
                </div>`;
            case 'troubleshoot':
                return `
                <div class="gd-mock gd-mock-fix" aria-hidden="true">
                    <div class="gd-fix-row">
                        <span class="material-symbols-rounded">${isAnd ? 'battery_saver' : 'headphones'}</span>
                        <span>${isAnd ? T('Pin không hạn chế', 'Unrestricted battery', '无限制电池', '無限制電池') : T('Đầu ra âm thanh Chromium', 'Chromium audio output', 'Chromium 音频输出', 'Chromium 音訊輸出')}</span>
                        ${isAnd
                            ? '<span class="gd-sw"><span class="gd-sw-thumb"><span class="material-symbols-rounded">check</span></span></span>'
                            : '<span class="material-symbols-rounded gd-fix-ok">check_circle</span>'}
                    </div>
                    <div class="gd-fix-row">
                        <span class="material-symbols-rounded">feedback</span>
                        <span>${T('Gửi phản hồi & chẩn đoán', 'Bug report & diagnostics', '反馈与诊断信息', '意見回饋與診斷資訊')}</span>
                        <span class="material-symbols-rounded gd-fix-send">send</span>
                    </div>
                </div>`;
            case 'theme':
            default:
                return `
                <div class="gd-mock gd-mock-theme-wrap" aria-hidden="true">
                    <div class="gd-theme-preview">
                        <div class="gd-tp-art"><span class="material-symbols-rounded">palette</span></div>
                        <div class="gd-mp-info"><div class="gd-mp-bar w70"></div><div class="gd-mp-bar w45 dim"></div></div>
                        <span class="gd-tp-btn"><span class="material-symbols-rounded">play_arrow</span></span>
                    </div>
                    <div class="gd-swatch-row">
                        <span class="gd-swatch s1" style="--sw:#d0bcff"></span>
                        <span class="gd-swatch s2" style="--sw:#7ddc84"></span>
                        <span class="gd-swatch s3" style="--sw:#ffb4a2"></span>
                        <span class="gd-swatch s4" style="--sw:#74d1ea"></span>
                    </div>
                </div>`;
        }
    }

    function buildStepMockup(type, lang) {
        const T = (vi, en, cn, tw) => pick(lang, vi, en, cn, tw);
        switch (type) {
            case 'gem_step_copy':
                return `
                <div class="gd-sm" aria-hidden="true">
                    <div class="gd-sm-top">
                        <span class="gd-sm-pill on"><span class="material-symbols-rounded">hub</span>${T('Đã kết nối', 'Connected', '已连接', '已連線')}</span>
                        <span class="gd-sm-sw"><i></i></span>
                    </div>
                    <div class="gd-sm-kv">
                        <span class="gd-sm-k">MCP URL</span>
                        <code>https://…workers.dev/mcp</code>
                        <span class="gd-sm-cp"><span class="material-symbols-rounded">content_copy</span></span>
                    </div>
                    <div class="gd-sm-kv">
                        <span class="gd-sm-k">${T('Tên máy khách', 'Client ID', '客户端 ID', '用戶端 ID')}</span>
                        <code>mp_1d1413966db843b2</code>
                        <span class="gd-sm-cp"><span class="material-symbols-rounded">content_copy</span></span>
                    </div>
                    <div class="gd-sm-kv">
                        <span class="gd-sm-k">${T('Khoá OAuth', 'Client secret', 'OAuth 密钥', 'OAuth 密鑰')}</span>
                        <code>mps_••••••••••••••••</code>
                        <span class="gd-sm-cp"><span class="material-symbols-rounded">content_copy</span></span>
                    </div>
                </div>`;
            case 'gem_step_plus':
                return `
                <div class="gd-sm gd-sm-web" aria-hidden="true">
                    <div class="gd-sm-addr">
                        <span class="material-symbols-rounded">lock</span>
                        <span>gemini.google.com/customize/connectors</span>
                    </div>
                    <div class="gd-sm-bar">
                        <span class="material-symbols-rounded">drag_handle</span>
                        <div class="gd-sm-bar-r">
                            <span class="material-symbols-rounded">search</span>
                            <span class="gd-sm-plus-hl"><span class="material-symbols-rounded">add</span></span>
                        </div>
                    </div>
                    <div class="gd-sm-tabs">
                        <span>${T('Khám phá', 'Discover', '发现', '探索')}</span>
                        <span class="on">${T('Trình kết nối', 'Connectors', '连接器', '連接器')}</span>
                        <span>${T('Kỹ năng', 'Skills', '技能', '技能')}</span>
                    </div>
                </div>`;
            case 'gem_step_url':
                return `
                <div class="gd-sm gd-sm-dlg" aria-hidden="true">
                    <div class="gd-sm-dh">
                        <b>${T('Kết nối với máy chủ MCP', 'Connect to MCP server', '连接到 MCP 服务器', '連線至 MCP 伺服器')}</b>
                        <span class="material-symbols-rounded">close</span>
                    </div>
                    <div class="gd-sm-lbl">${T('URL của máy chủ MCP', 'MCP server URL', 'MCP 服务器 URL', 'MCP 伺服器 URL')}</div>
                    <div class="gd-sm-inp hl">
                        <span>https://music-player-mcp.phongvn406.workers.dev/mcp</span>
                    </div>
                    <div class="gd-sm-more">
                        <span>${T('Cài đặt bổ sung', 'Additional settings', '其他设置', '其他設定')}</span>
                        <span class="gd-sm-more-btn">${T('Hiện thêm', 'Show more', '显示更多', '顯示更多')} <span class="material-symbols-rounded">unfold_more</span></span>
                    </div>
                    <div class="gd-sm-acts">
                        <span class="gd-sm-btn ghost">${T('Huỷ', 'Cancel', '取消', '取消')}</span>
                        <span class="gd-sm-btn">${T('Tiếp theo', 'Next', '下一步', '下一步')}</span>
                    </div>
                </div>`;
            case 'gem_step_creds':
                return `
                <div class="gd-sm gd-sm-dlg" aria-hidden="true">
                    <div class="gd-sm-dh">
                        <b>${T('Kết nối với máy chủ MCP', 'Connect to MCP server', '连接到 MCP 服务器', '連線至 MCP 伺服器')}</b>
                        <span class="gd-sm-more-btn">${T('Ẩn bớt', 'Show less', '收起', '收合')} <span class="material-symbols-rounded">unfold_less</span></span>
                    </div>
                    <div class="gd-sm-lbl">${T('Mã ứng dụng khách', 'Client ID', '客户端 ID', '用戶端 ID')}</div>
                    <div class="gd-sm-inp hl"><span>mp_1d1413966db843b2</span></div>
                    <div class="gd-sm-lbl">${T('Khoá bí mật của ứng dụng khách', 'Client secret', '客户端密钥', '用戶端密鑰')}</div>
                    <div class="gd-sm-inp hl"><span>••••••••••••••••••••••</span></div>
                    <div class="gd-sm-acts">
                        <span class="gd-sm-btn ghost">${T('Huỷ', 'Cancel', '取消', '取消')}</span>
                        <span class="gd-sm-btn pri">${T('Tiếp theo', 'Next', '下一步', '下一步')}</span>
                    </div>
                </div>`;
            case 'gem_step_risk':
                return `
                <div class="gd-sm gd-sm-dlg" aria-hidden="true">
                    <div class="gd-sm-gem-hd">
                        <span class="material-symbols-rounded">auto_awesome</span>
                        <b>${T('Kết nối máy chủ MCP này', 'Connect this MCP server', '连接此 MCP 服务器', '連線此 MCP 伺服器')}</b>
                    </div>
                    <div class="gd-sm-chk hl">
                        <span class="gd-sm-box on"><span class="material-symbols-rounded">check</span></span>
                        <span>${T('Tôi hiểu và chấp nhận các rủi ro về bảo mật và quyền riêng tư...', 'I understand and accept the security & privacy risks...', '我理解并接受安全与隐私风险...', '我瞭解並接受安全性與隱私權風險...')}</span>
                    </div>
                    <div class="gd-sm-acts">
                        <span class="gd-sm-btn ghost">${T('Huỷ', 'Cancel', '取消', '取消')}</span>
                        <span class="gd-sm-btn pri">${T('Kết nối', 'Connect', '连接', '連線')}</span>
                    </div>
                </div>`;
            case 'gem_step_google':
                return `
                <div class="gd-sm gd-sm-dlg" aria-hidden="true">
                    <div class="gd-sm-ghead">
                        <span class="gd-sm-g">G</span>
                        <b>${T('Liên kết Tài khoản Google của bạn với [Tuỳ chỉnh]', 'Link your Google Account with [Custom]', '将您的 Google 账号关联至 [自定义]', '將您的 Google 帳戶連結至 [自訂]')}</b>
                    </div>
                    <div class="gd-sm-scroll">
                        <span class="material-symbols-rounded">arrow_downward</span>
                        <span>${T('Kéo xuống cuối trang', 'Scroll to the bottom', '滚动到底部', '捲動至底部')}</span>
                    </div>
                    <div class="gd-sm-col-acts">
                        <span class="gd-sm-pill-btn ghost">${T('Huỷ', 'Cancel', '取消', '取消')}</span>
                        <span class="gd-sm-pill-btn pri">${T('Đồng ý và tiếp tục', 'Agree and continue', '同意并继续', '同意並繼續')}</span>
                    </div>
                </div>`;
            case 'gem_step_link':
                return `
                <div class="gd-sm gd-sm-dlg" aria-hidden="true">
                    <div class="gd-sm-addr">
                        <span class="material-symbols-rounded">lock</span>
                        <span>music-player-mcp.phongvn406.workers.dev</span>
                    </div>
                    <div class="gd-sm-app-hd">
                        <span class="gd-sm-app-ic"><span class="material-symbols-rounded">play_arrow</span></span>
                        <div>
                            <b>Media Player Android</b>
                            <span>${T('Liên kết tài khoản với Trợ lý AI?', 'Link account with AI Assistant?', '将账号关联至 AI 助手？', '將帳戶連結至 AI 助理？')}</span>
                        </div>
                    </div>
                    <div class="gd-sm-cid">Client ID: mp_1d1413966db843b2</div>
                    <div class="gd-sm-link-btn">${T('Liên kết & Cho phép kết nối', 'Liên kết & Cho phép kết nối', '关联并允许连接', '連結並允許連線')}</div>
                </div>`;
            case 'gem_step_done':
                return `
                <div class="gd-sm gd-sm-dlg" aria-hidden="true">
                    <div class="gd-sm-dh">
                        <b>${T('Lưu ứng dụng tuỳ chỉnh', 'Save custom app', '保存自定义应用', '儲存自訂應用程式')}</b>
                        <span class="gd-sm-btn pri sm">${T('Kết nối', 'Connect', '连接', '連線')}</span>
                    </div>
                    <div class="gd-sm-tools">
                        <span><span class="material-symbols-rounded">check</span>get_app_state</span>
                        <span><span class="material-symbols-rounded">check</span>play_track</span>
                        <span><span class="material-symbols-rounded">check</span>get_queue</span>
                    </div>
                    <div class="gd-sm-toast">
                        <span>${T('Media Player Android đã được kết nối và sẵn sàng để sử dụng', 'Media Player Android is connected and ready to use', 'Media Player Android 已连接并可立即使用', 'Media Player Android 已連線並可立即使用')}</span>
                        <b>${T('Thử ngay', 'Try now', '立即试用', '立即試用')}</b>
                    </div>
                </div>`;
            default:
                return '';
        }
    }

    function runTryAction(actionId) {
        const closeSettings = () => {
            const btn = document.getElementById('settings-close-btn');
            if (btn) btn.click();
        };
        const goTab = (tabKey) => {
            const isMSettings = document.documentElement.classList.contains('st-mui');
            if (isMSettings) {
                const card = document.querySelector('#st-m-list .st-m-card[data-tab="' + tabKey + '"]');
                if (card) { card.click(); return true; }
            }
            const tab = document.querySelector('.st-tab[data-tab="' + tabKey + '"]');
            if (tab) { tab.click(); return true; }
            return false;
        };

        switch (actionId) {
            case 'rerun_gs':
                if (typeof window.__rerunGettingStarted === 'function') window.__rerunGettingStarted();
                break;
            case 'open_library_settings':
                if (!goTab('library')) closeSettings();
                break;
            case 'open_add_music_pc':
                closeSettings();
                setTimeout(() => {
                    const trig = document.getElementById('add-music-trigger');
                    if (trig) trig.click();
                }, 320);
                break;
            case 'open_output_device_pc':
                closeSettings();
                setTimeout(() => {
                    const ob = document.getElementById('output-device-btn');
                    if (ob) ob.click();
                }, 320);
                break;
            case 'open_connect_device':
                closeSettings();
                setTimeout(() => {
                    if (typeof window.__openConnectDevice === 'function') window.__openConnectDevice();
                    else {
                        const ob = document.getElementById('output-device-btn');
                        if (ob) ob.click();
                    }
                }, 320);
                break;
            case 'open_mixer':
                goTab('mixer');
                break;
            case 'open_lyrics_settings':
                goTab('lyrics');
                break;
            case 'open_ai_settings':
                goTab('ai');
                break;
            case 'open_gemini_settings':
                goTab('gemini');
                break;
            case 'open_backup':
                goTab('general');
                setTimeout(() => {
                    const el = document.getElementById('settings-export-data-btn');
                    if (el) {
                        const block = el.closest('div[style*="border-bottom"]') || el.parentElement;
                        if (block && block.scrollIntoView) block.scrollIntoView({ behavior: 'smooth', block: 'center' });
                        if (block) {
                            block.classList.remove('gd-flash-target');
                            void block.offsetWidth;
                            block.classList.add('gd-flash-target');
                            setTimeout(() => block.classList.remove('gd-flash-target'), 1400);
                        }
                    }
                }, 120);
                break;
            case 'open_appearance':
                goTab('appearance');
                break;
            case 'open_pip_pc':
                closeSettings();
                setTimeout(() => {
                    const pb = document.getElementById('pip-btn');
                    if (pb) pb.click();
                }, 320);
                break;
            case 'open_feedback_dialog':
                closeSettings();
                setTimeout(() => {
                    const fb = document.getElementById('feedback-btn');
                    if (fb) fb.click();
                }, 220);
                break;
        }
    }

    function getVersionLabel() {
        try {
            if (window.IS_ANDROID_APP && window.AndroidBridge && typeof window.AndroidBridge.getAppVersionName === 'function') {
                const v = window.AndroidBridge.getAppVersionName();
                if (v) return 'Android v' + v;
            }
        } catch (e) {}
        return (guideData && guideData.version) ? ('v' + guideData.version) : '';
    }

    function syncHeaderTitle() {
        if (typeof window.__stSetMTitle !== 'function') return;
        const activePane = document.querySelector('.st-pane.active');
        if (!activePane || activePane.dataset.pane !== 'guide') return;
        if (activeTopicId && guideData) {
            const lang = curLang();
            const group = effectiveGroup();
            const topic = guideData.topics.find(t => t.id === activeTopicId);
            if (topic) {
                const resolved = resolveTopic(topic, lang, group);
                if (resolved.title) {
                    window.__stSetMTitle(resolved.title);
                    return;
                }
            }
        }
        window.__stSetMTitle(null);
    }

    function render() {
        const lang = curLang();
        const os = detectOS();
        const group = effectiveGroup();

        if (!guideData) {
            root.innerHTML = `<div class="gd-loading"><m3e-loader style="--m3e-size:36px;"></m3e-loader></div>`;
            ensureData().then(() => render()).catch(() => {
                root.innerHTML = `<div class="gd-error"><span class="material-symbols-rounded">menu_book</span><p>${esc(pick(lang, 'Không thể tải hướng dẫn sử dụng. Hãy kiểm tra kết nối và thử lại.', 'Could not load the user guide. Please check your connection and try again.', '无法加载使用指南，请检查网络连接后重试。', '無法載入使用指南，請檢查網路連線後重試。'))}</p><md-filled-tonal-button type="button" id="gd-retry-btn">${esc(pick(lang, 'Thử lại', 'Retry', '重试', '重試'))}</md-filled-tonal-button></div>`;
                const rb = root.querySelector('#gd-retry-btn');
                if (rb) rb.addEventListener('click', () => { guideData = null; render(); });
            });
            return;
        }

        const topics = guideData.topics.filter(t => !Array.isArray(t.platforms) || t.platforms.includes(group));

        if (activeTopicId && !topics.some(t => t.id === activeTopicId)) {
            activeTopicId = null;
        }

        if (activeTopicId) {
            renderDetail(topics.find(t => t.id === activeTopicId), lang, os, group);
        } else {
            renderOverview(topics, lang, os, group);
        }
        syncHeaderTitle();
    }

    function renderOverview(topics, lang, os, group) {
        const heroTitle = pick(lang, 'Hướng dẫn sử dụng Media Player', 'How to use Media Player', 'Media Player 使用指南', 'Media Player 使用指南');
        const heroSub = pick(lang, 'Tìm hiểu từng tính năng theo từng bước', 'Learn the features step by step', '分步了解各项功能', '分步瞭解各項功能');
        const countText = pick(lang, `${topics.length} chủ đề`, `${topics.length} topics`, `${topics.length} 个主题`, `${topics.length} 個主題`);

        root.innerHTML = `
        <div class="gd-wrap gd-overview">
            <div class="gd-hero">
                <div class="gd-hero-ic"><span class="material-symbols-rounded">menu_book</span></div>
                <div class="gd-hero-txt">
                    <h4>${esc(heroTitle)}</h4>
                    <p>${esc(heroSub)}</p>
                </div>
                <span class="gd-hero-pill">${esc(countText)}</span>
            </div>
            <div class="gd-topic-list">
                ${topics.map(t => {
                    const r = resolveTopic(t, lang, group);
                    return `
                    <button type="button" class="gd-topic-card" data-gd-topic="${esc(r.id)}" style="--gd-hue:${esc(r.hue)}">
                        <span class="gd-topic-ic"><span class="material-symbols-rounded">${esc(r.icon)}</span></span>
                        <span class="gd-topic-tx">
                            <span class="gd-topic-t">${esc(r.title)}</span>
                            <span class="gd-topic-d">${esc(r.subtitle)}</span>
                        </span>
                        <span class="gd-topic-meta">${r.steps.length}</span>
                        <span class="material-symbols-rounded gd-topic-arr">chevron_right</span>
                    </button>`;
                }).join('')}
            </div>
        </div>`;

        root.querySelectorAll('[data-gd-topic]').forEach(btn => {
            btn.addEventListener('click', () => {
                activeTopicId = btn.dataset.gdTopic;
                render();
                const content = document.querySelector('.st-content');
                const pane = document.querySelector('.st-pane[data-pane="guide"]');
                if (content) content.scrollTop = 0;
                if (pane) pane.scrollTop = 0;
            });
        });
    }

    function renderDetail(topic, lang, os, group) {
        const r = resolveTopic(topic, lang, group);
        const backText = pick(lang, 'Tất cả chủ đề', 'All topics', '全部主题', '全部主題');
        const tryBtn = r.tryAction;
        const canTry = tryBtn && isTryActionAvailableOnDevice(tryBtn.id);
        const tryLabel = tryBtn ? (lang === 'zh-TW' ? (tryBtn.label_zh_tw || tryBtn.label_zh_cn || tryBtn.label_en || tryBtn.label_vi) : lang === 'zh-CN' ? (tryBtn.label_zh_cn || tryBtn.label_en || tryBtn.label_vi) : lang === 'en' ? tryBtn.label_en : tryBtn.label_vi) : '';

        root.innerHTML = `
        <div class="gd-wrap gd-detail" style="--gd-hue:${esc(r.hue)}">
            <div class="gd-detail-top">
                <button type="button" class="gd-back-chip" id="gd-back-btn">
                    <span class="material-symbols-rounded">arrow_back</span>
                    <span>${esc(backText)}</span>
                </button>
            </div>

            <div class="gd-detail-head">
                <div class="gd-topic-ic big"><span class="material-symbols-rounded">${esc(r.icon)}</span></div>
                <div class="gd-detail-htxt">
                    <h4>${esc(r.title)}</h4>
                    <p>${esc(r.intro)}</p>
                </div>
            </div>

            ${buildMockup(r.mockup, lang)}

            <ol class="gd-steps">
                ${r.steps.map((st, idx) => `
                <li class="gd-step">
                    <span class="gd-step-num">${idx + 1}</span>
                    <div class="gd-step-body">
                        <div class="gd-step-t">${esc(st.title)}</div>
                        <div class="gd-step-d">${esc(st.desc)}</div>
                        ${st.link ? `<a class="gd-step-link" href="${esc(st.link)}" target="_blank" rel="noopener"><span class="material-symbols-rounded">open_in_new</span><span>${esc(st.link)}</span></a>` : ''}
                        ${Array.isArray(st.kbd) && st.kbd.length ? `<div class="gd-kbd-row">${st.kbd.map(k => `<kbd>${esc(k)}</kbd>`).join('')}</div>` : ''}
                        ${st.mockup ? buildStepMockup(st.mockup, lang) : ''}
                    </div>
                </li>`).join('')}
            </ol>

            ${canTry ? `
            <div class="gd-try-bar">
                <md-filled-button type="button" id="gd-try-btn" style="font-family:var(--app-font); --md-filled-button-label-text-font:var(--app-font);">
                    <span class="material-symbols-rounded" slot="icon">${esc(tryBtn.icon || 'arrow_forward')}</span>
                    <span>${esc(tryLabel)}</span>
                </md-filled-button>
            </div>` : ''}
        </div>`;

        const backBtn = root.querySelector('#gd-back-btn');
        if (backBtn) backBtn.addEventListener('click', () => { activeTopicId = null; render(); });
        const tryEl = root.querySelector('#gd-try-btn');
        if (tryEl && canTry) tryEl.addEventListener('click', () => runTryAction(tryBtn.id));
    }

    // Back thông minh: đang xem chi tiết một chủ đề trong How to use -> quay về danh sách chủ đề trước
    window.__guideSmartBack = function () {
        const stOv = document.getElementById('settings-overlay');
        const activePane = document.querySelector('.st-pane.active');
        if (!stOv || !stOv.classList.contains('open')) return false;
        if (!activePane || activePane.dataset.pane !== 'guide') return false;
        if (activeTopicId) {
            activeTopicId = null;
            render();
            return true;
        }
        return false;
    };

    // Mở thẳng một chủ đề trong How to use (VD nút "Cách kết nối" ở trang Kết nối với Gemini)
    window.__openGuideTopic = function (id) {
        activeTopicId = id;
        if (typeof window.__openSettingsGuide === 'function') window.__openSettingsGuide();
        else render();
        setTimeout(() => {
            const content = document.querySelector('.st-content');
            const pane = document.querySelector('.st-pane[data-pane="guide"]');
            if (content) content.scrollTop = 0;
            if (pane) pane.scrollTop = 0;
        }, 80);
    };

    window.__onGuideTabShown = function () {
        render();
    };

    window.__resetGuideNavigation = function () {
        activeTopicId = null;
    };

    window.addEventListener('mp-language-changed', () => {
        if (guideData) render();
    });
})();
