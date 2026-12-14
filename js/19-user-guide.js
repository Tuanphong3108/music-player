/* ===== HOW TO USE (USER GUIDE) — Material 3 Expressive, OS-aware, Bilingual ===== */
(function initUserGuideModule() {
    const root = document.getElementById('guide-root');
    if (!root) return;

    let guideData = null;
    let loadingPromise = null;
    let activeTopicId = null;

    const isEn = () => {
        try {
            const l = localStorage.getItem('settings_language') || document.documentElement.lang || '';
            return /^en/i.test(l);
        } catch (e) { return false; }
    };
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
        const baseLoc = topic[lang] || topic.vi || {};
        const platOv = (group === 'desktop' && topic.desktop) ? topic.desktop : null;
        const ovLoc = platOv ? (platOv[lang] || platOv.vi || {}) : {};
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
        const CACHE_KEY = 'mp_guide_data_cache_v6';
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
        const en = lang === 'en';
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
                                <div class="gd-mp-title">${en ? 'Now Playing' : 'Đang phát nhạc'}</div>
                                <div class="gd-mp-sub">${en ? 'Tap to expand player' : 'Chạm để mở toàn màn hình'}</div>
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
                        <span class="on">${en ? 'Songs' : 'Bài hát'}</span>
                        <span>${en ? 'Playlists' : 'Danh sách phát'}</span>
                        <span>${en ? 'Artists' : 'Nghệ sĩ'}</span>
                        <span>${en ? 'Liked' : 'Yêu thích'}</span>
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
                        <span>${en ? 'Search queue...' : 'Tìm trong hàng đợi...'}</span>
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
                                <b>${en ? 'Living Room TV' : 'TV Phòng khách'}</b>
                                <span>Google Cast • ${en ? 'Connected' : 'Đã kết nối'}</span>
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
                        <span class="on"><span class="material-symbols-rounded">tune</span>${en ? 'Controls' : 'Điều khiển'}</span>
                        <span><span class="material-symbols-rounded">devices</span>${en ? 'Devices' : 'Thiết bị'}</span>
                    </div>
                </div>`;
            case 'output_pc':
                return `
                <div class="gd-mock gd-mock-cd" aria-hidden="true">
                    <div class="gd-out-row on">
                        <span class="gd-out-ic"><span class="material-symbols-rounded">headphones</span></span>
                        <div class="gd-cd-txt">
                            <b>${en ? 'Headphones (Bluetooth)' : 'Tai nghe (Bluetooth)'}</b>
                            <span>${en ? 'Active output' : 'Đang xuất âm thanh'}</span>
                        </div>
                        <span class="gd-eq-mini lg"><i></i><i></i><i></i></span>
                        <span class="material-symbols-rounded gd-out-chk">check_circle</span>
                    </div>
                    <div class="gd-out-row">
                        <span class="gd-out-ic"><span class="material-symbols-rounded">speaker</span></span>
                        <div class="gd-cd-txt">
                            <b>${en ? 'PC Speakers' : 'Loa máy tính'}</b>
                            <span>${en ? 'System default' : 'Mặc định hệ thống'}</span>
                        </div>
                    </div>
                </div>`;
            case 'mixer':
                return `
                <div class="gd-mock gd-mock-eq-wrap" aria-hidden="true">
                    <div class="gd-eq-presets">
                        <span class="on">${en ? 'Bass boost' : 'Bass mạnh'}</span>
                        <span>${en ? 'Flat' : 'Phẳng'}</span>
                        <span>${en ? 'Vocal' : 'Giọng hát'}</span>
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
                        <div class="gd-lrc-line l1">${en ? 'Feel the rhythm in the air...' : 'Cảm nhận giai điệu vang lên...'}</div>
                        <div class="gd-lrc-line l2">${en ? 'Every beat lights up the night' : 'Từng nhịp trống sáng bừng màn đêm'}</div>
                        <div class="gd-lrc-line l3">${en ? 'Dancing till the morning light' : 'Hoà cùng ánh sáng sớm mai'}</div>
                    </div>
                </div>`;
            case 'ai':
                return `
                <div class="gd-mock gd-mock-ai" aria-hidden="true">
                    <div class="gd-ai-head">
                        <span class="gd-ai-badge"><span class="material-symbols-rounded gd-ai-spin">auto_awesome</span><span>Google Gemini</span></span>
                        ${isAnd ? `<span class="gd-ai-chip">${en ? 'AI Playlist Lab' : 'Tạo Playlist AI'}</span>` : ''}
                        <span class="gd-ai-chip">${en ? 'Bilingual Lyrics' : 'Dịch lời song ngữ'}</span>
                    </div>
                    <div class="gd-ai-card">
                        <div class="gd-ai-orig">${en ? 'Từng nhịp trống sáng bừng màn đêm' : 'Every beat lights up the night'}</div>
                        <div class="gd-ai-tr">${en ? 'Every beat lights up the night' : 'Từng nhịp trống sáng bừng màn đêm'}</div>
                    </div>
                </div>`;
            case 'gemini':
                return `
                <div class="gd-mock gd-mock-gem" aria-hidden="true">
                    <div class="gd-gem-bubble me">${en ? 'Play some chill songs' : 'Bật vài bài nhạc chill đi'}</div>
                    <div class="gd-gem-bubble ai">
                        <span class="gd-gem-tool"><span class="material-symbols-rounded">hub</span>Media Player</span>
                        <div class="gd-gem-np">
                            <span class="gd-gem-art"><span class="material-symbols-rounded">music_note</span></span>
                            <span class="gd-gem-meta"><b>${en ? 'Now playing' : 'Đang phát'}</b><i>${en ? 'Chill mix' : 'Nhạc chill'}</i></span>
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
                            <div><b>Quick Play</b><span>${en ? 'Instant sheet' : 'Phát nhanh'}</span></div>
                        </div>
                    </div>
                </div>`;
            case 'troubleshoot':
                return `
                <div class="gd-mock gd-mock-fix" aria-hidden="true">
                    <div class="gd-fix-row">
                        <span class="material-symbols-rounded">${isAnd ? 'battery_saver' : 'headphones'}</span>
                        <span>${isAnd ? (en ? 'Unrestricted battery' : 'Pin không hạn chế') : (en ? 'Chromium audio output' : 'Đầu ra âm thanh Chromium')}</span>
                        ${isAnd
                            ? '<span class="gd-sw"><span class="gd-sw-thumb"><span class="material-symbols-rounded">check</span></span></span>'
                            : '<span class="material-symbols-rounded gd-fix-ok">check_circle</span>'}
                    </div>
                    <div class="gd-fix-row">
                        <span class="material-symbols-rounded">feedback</span>
                        <span>${en ? 'Bug report & diagnostics' : 'Gửi phản hồi & chẩn đoán'}</span>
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
        const en = lang === 'en';
        switch (type) {
            case 'gem_step_copy':
                return `
                <div class="gd-sm" aria-hidden="true">
                    <div class="gd-sm-top">
                        <span class="gd-sm-pill on"><span class="material-symbols-rounded">hub</span>${en ? 'Connected' : 'Đã kết nối'}</span>
                        <span class="gd-sm-sw"><i></i></span>
                    </div>
                    <div class="gd-sm-kv">
                        <span class="gd-sm-k">MCP URL</span>
                        <code>https://…workers.dev/mcp</code>
                        <span class="gd-sm-cp"><span class="material-symbols-rounded">content_copy</span></span>
                    </div>
                    <div class="gd-sm-kv">
                        <span class="gd-sm-k">${en ? 'Client ID' : 'Tên máy khách'}</span>
                        <code>mp_1d1413966db843b2</code>
                        <span class="gd-sm-cp"><span class="material-symbols-rounded">content_copy</span></span>
                    </div>
                    <div class="gd-sm-kv">
                        <span class="gd-sm-k">${en ? 'Client secret' : 'Khoá OAuth'}</span>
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
                        <span>${en ? 'Discover' : 'Khám phá'}</span>
                        <span class="on">${en ? 'Connectors' : 'Trình kết nối'}</span>
                        <span>${en ? 'Skills' : 'Kỹ năng'}</span>
                    </div>
                </div>`;
            case 'gem_step_url':
                return `
                <div class="gd-sm gd-sm-dlg" aria-hidden="true">
                    <div class="gd-sm-dh">
                        <b>${en ? 'Connect to MCP server' : 'Kết nối với máy chủ MCP'}</b>
                        <span class="material-symbols-rounded">close</span>
                    </div>
                    <div class="gd-sm-lbl">${en ? 'MCP server URL' : 'URL của máy chủ MCP'}</div>
                    <div class="gd-sm-inp hl">
                        <span>https://music-player-mcp.phongvn406.workers.dev/mcp</span>
                    </div>
                    <div class="gd-sm-more">
                        <span>${en ? 'Additional settings' : 'Cài đặt bổ sung'}</span>
                        <span class="gd-sm-more-btn">${en ? 'Show more' : 'Hiện thêm'} <span class="material-symbols-rounded">unfold_more</span></span>
                    </div>
                    <div class="gd-sm-acts">
                        <span class="gd-sm-btn ghost">${en ? 'Cancel' : 'Huỷ'}</span>
                        <span class="gd-sm-btn">${en ? 'Next' : 'Tiếp theo'}</span>
                    </div>
                </div>`;
            case 'gem_step_creds':
                return `
                <div class="gd-sm gd-sm-dlg" aria-hidden="true">
                    <div class="gd-sm-dh">
                        <b>${en ? 'Connect to MCP server' : 'Kết nối với máy chủ MCP'}</b>
                        <span class="gd-sm-more-btn">${en ? 'Show less' : 'Ẩn bớt'} <span class="material-symbols-rounded">unfold_less</span></span>
                    </div>
                    <div class="gd-sm-lbl">${en ? 'Client ID' : 'Mã ứng dụng khách'}</div>
                    <div class="gd-sm-inp hl"><span>mp_1d1413966db843b2</span></div>
                    <div class="gd-sm-lbl">${en ? 'Client secret' : 'Khoá bí mật của ứng dụng khách'}</div>
                    <div class="gd-sm-inp hl"><span>••••••••••••••••••••••</span></div>
                    <div class="gd-sm-acts">
                        <span class="gd-sm-btn ghost">${en ? 'Cancel' : 'Huỷ'}</span>
                        <span class="gd-sm-btn pri">${en ? 'Next' : 'Tiếp theo'}</span>
                    </div>
                </div>`;
            case 'gem_step_risk':
                return `
                <div class="gd-sm gd-sm-dlg" aria-hidden="true">
                    <div class="gd-sm-gem-hd">
                        <span class="material-symbols-rounded">auto_awesome</span>
                        <b>${en ? 'Connect this MCP server' : 'Kết nối máy chủ MCP này'}</b>
                    </div>
                    <div class="gd-sm-chk hl">
                        <span class="gd-sm-box on"><span class="material-symbols-rounded">check</span></span>
                        <span>${en ? 'I understand and accept the security & privacy risks...' : 'Tôi hiểu và chấp nhận các rủi ro về bảo mật và quyền riêng tư...'}</span>
                    </div>
                    <div class="gd-sm-acts">
                        <span class="gd-sm-btn ghost">${en ? 'Cancel' : 'Huỷ'}</span>
                        <span class="gd-sm-btn pri">${en ? 'Connect' : 'Kết nối'}</span>
                    </div>
                </div>`;
            case 'gem_step_google':
                return `
                <div class="gd-sm gd-sm-dlg" aria-hidden="true">
                    <div class="gd-sm-ghead">
                        <span class="gd-sm-g">G</span>
                        <b>${en ? 'Link your Google Account with [Custom]' : 'Liên kết Tài khoản Google của bạn với [Tuỳ chỉnh]'}</b>
                    </div>
                    <div class="gd-sm-scroll">
                        <span class="material-symbols-rounded">arrow_downward</span>
                        <span>${en ? 'Scroll to the bottom' : 'Kéo xuống cuối trang'}</span>
                    </div>
                    <div class="gd-sm-col-acts">
                        <span class="gd-sm-pill-btn ghost">${en ? 'Cancel' : 'Huỷ'}</span>
                        <span class="gd-sm-pill-btn pri">${en ? 'Agree and continue' : 'Đồng ý và tiếp tục'}</span>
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
                            <span>${en ? 'Link account with AI Assistant?' : 'Liên kết tài khoản với Trợ lý AI?'}</span>
                        </div>
                    </div>
                    <div class="gd-sm-cid">Client ID: mp_1d1413966db843b2</div>
                    <div class="gd-sm-link-btn">${en ? 'Liên kết & Cho phép kết nối' : 'Liên kết & Cho phép kết nối'}</div>
                </div>`;
            case 'gem_step_done':
                return `
                <div class="gd-sm gd-sm-dlg" aria-hidden="true">
                    <div class="gd-sm-dh">
                        <b>${en ? 'Save custom app' : 'Lưu ứng dụng tuỳ chỉnh'}</b>
                        <span class="gd-sm-btn pri sm">${en ? 'Connect' : 'Kết nối'}</span>
                    </div>
                    <div class="gd-sm-tools">
                        <span><span class="material-symbols-rounded">check</span>get_app_state</span>
                        <span><span class="material-symbols-rounded">check</span>play_track</span>
                        <span><span class="material-symbols-rounded">check</span>get_queue</span>
                    </div>
                    <div class="gd-sm-toast">
                        <span>${en ? 'Media Player Android is connected and ready to use' : 'Media Player Android đã được kết nối và sẵn sàng để sử dụng'}</span>
                        <b>${en ? 'Try now' : 'Thử ngay'}</b>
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
            const lang = isEn() ? 'en' : 'vi';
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
        const lang = isEn() ? 'en' : 'vi';
        const os = detectOS();
        const group = effectiveGroup();

        if (!guideData) {
            root.innerHTML = `<div class="gd-loading"><m3e-loader style="--m3e-size:36px;"></m3e-loader></div>`;
            ensureData().then(() => render()).catch(() => {
                root.innerHTML = `<div class="gd-error"><span class="material-symbols-rounded">menu_book</span><p>${esc(lang === 'en' ? 'Could not load the user guide. Please check your connection and try again.' : 'Không thể tải hướng dẫn sử dụng. Hãy kiểm tra kết nối và thử lại.')}</p><md-filled-tonal-button type="button" id="gd-retry-btn">${esc(lang === 'en' ? 'Retry' : 'Thử lại')}</md-filled-tonal-button></div>`;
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
        const heroTitle = lang === 'en' ? 'How to use Media Player' : 'Hướng dẫn sử dụng Media Player';
        const heroSub = lang === 'en' ? 'Learn the features step by step' : 'Tìm hiểu từng tính năng theo từng bước';
        const countText = lang === 'en' ? `${topics.length} topics` : `${topics.length} chủ đề`;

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
        const backText = lang === 'en' ? 'All topics' : 'Tất cả chủ đề';
        const tryBtn = r.tryAction;
        const canTry = tryBtn && isTryActionAvailableOnDevice(tryBtn.id);
        const tryLabel = tryBtn ? (lang === 'en' ? tryBtn.label_en : tryBtn.label_vi) : '';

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
