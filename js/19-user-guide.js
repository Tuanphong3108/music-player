/* ===== HOW TO USE (USER GUIDE) — Material 3 Expressive, OS-aware, Bilingual ===== */
(function initUserGuideModule() {
    const root = document.getElementById('guide-root');
    if (!root) return;

    let guideData = null;
    let loadingPromise = null;
    let activeTopicId = null;
    let platformOverride = 'auto'; // 'auto' | 'android' | 'desktop'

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
        if (platformOverride === 'android' || platformOverride === 'desktop') return platformOverride;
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
        const CACHE_KEY = 'mp_guide_data_cache_v3';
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

    // Mini-UI minh họa theo chuẩn Material 3 Expressive, tự ăn theo màu Theme & Accent hiện tại
    function buildMockup(type, lang) {
        const en = lang === 'en';
        switch (type) {
            case 'player':
                return `
                <div class="gd-mock gd-mock-player" aria-hidden="true">
                    <div class="gd-mp-art"><span class="material-symbols-rounded">music_note</span></div>
                    <div class="gd-mp-info">
                        <div class="gd-mp-bar w70"></div>
                        <div class="gd-mp-bar w45 dim"></div>
                        <div class="gd-mp-wave"><span></span><span></span><span></span><span></span><span></span><span></span><span></span></div>
                    </div>
                    <div class="gd-mp-play"><span class="material-symbols-rounded">pause</span></div>
                </div>`;
            case 'library':
                return `
                <div class="gd-mock gd-mock-lib" aria-hidden="true">
                    <div class="gd-lib-chips">
                        <span class="on">${en ? 'Songs' : 'Bài hát'}</span>
                        <span>${en ? 'Playlists' : 'Danh sách phát'}</span>
                        <span>${en ? 'Liked' : 'Yêu thích'}</span>
                    </div>
                    <div class="gd-lib-rows">
                        <div class="gd-lib-row"><i class="gd-dot"></i><div class="gd-mp-bar w60"></div><span class="material-symbols-rounded">favorite</span></div>
                        <div class="gd-lib-row"><i class="gd-dot alt"></i><div class="gd-mp-bar w75"></div><span class="material-symbols-rounded">more_vert</span></div>
                    </div>
                </div>`;
            case 'queue_pc':
                return `
                <div class="gd-mock gd-mock-lib" aria-hidden="true">
                    <div class="gd-qpc-search">
                        <span class="material-symbols-rounded">search</span>
                        <span>${en ? 'Search queue...' : 'Tìm trong hàng đợi...'}</span>
                        <kbd>Ctrl+F</kbd>
                        <span class="material-symbols-rounded">sort</span>
                    </div>
                    <div class="gd-lib-rows">
                        <div class="gd-lib-row"><i class="gd-dot"></i><div class="gd-mp-bar w70"></div><span class="material-symbols-rounded">my_location</span></div>
                        <div class="gd-lib-row"><i class="gd-dot alt"></i><div class="gd-mp-bar w60"></div><span class="material-symbols-rounded">drag_indicator</span></div>
                    </div>
                </div>`;
            case 'connect':
                return `
                <div class="gd-mock gd-mock-cd" aria-hidden="true">
                    <div class="gd-cd-card">
                        <span class="material-symbols-rounded">cast_connected</span>
                        <div class="gd-cd-txt">
                            <b>${en ? 'Living Room TV' : 'TV Phòng khách'}</b>
                            <span>Google Cast • 68%</span>
                        </div>
                    </div>
                    <div class="gd-cd-vol"><div class="gd-cd-fill"><span class="material-symbols-rounded">volume_up</span></div><div class="gd-cd-thumb"></div></div>
                </div>`;
            case 'output_pc':
                return `
                <div class="gd-mock gd-mock-cd" aria-hidden="true">
                    <div class="gd-cd-card">
                        <span class="material-symbols-rounded">headphones</span>
                        <div class="gd-cd-txt">
                            <b>${en ? 'Headphones (Bluetooth)' : 'Tai nghe (Bluetooth)'}</b>
                            <span>${en ? 'Active output' : 'Đang xuất âm thanh'}</span>
                        </div>
                        <span class="material-symbols-rounded" style="margin-left:auto;font-size:18px;color:var(--md-sys-color-primary);">check_circle</span>
                    </div>
                    <div class="gd-cd-card dim">
                        <span class="material-symbols-rounded">speaker</span>
                        <div class="gd-cd-txt">
                            <b>${en ? 'PC Speakers' : 'Loa máy tính'}</b>
                            <span>${en ? 'System default' : 'Mặc định hệ thống'}</span>
                        </div>
                    </div>
                </div>`;
            case 'mixer':
                return `
                <div class="gd-mock gd-mock-eq" aria-hidden="true">
                    <div class="gd-eq-col"><div class="gd-eq-track"><div class="gd-eq-fill" style="height:72%"></div></div><span>60</span></div>
                    <div class="gd-eq-col"><div class="gd-eq-track"><div class="gd-eq-fill" style="height:56%"></div></div><span>230</span></div>
                    <div class="gd-eq-col"><div class="gd-eq-track"><div class="gd-eq-fill" style="height:44%"></div></div><span>910</span></div>
                    <div class="gd-eq-col"><div class="gd-eq-track"><div class="gd-eq-fill" style="height:68%"></div></div><span>3.6k</span></div>
                    <div class="gd-eq-col"><div class="gd-eq-track"><div class="gd-eq-fill" style="height:82%"></div></div><span>14k</span></div>
                </div>`;
            case 'lyrics':
                return `
                <div class="gd-mock gd-mock-lrc" aria-hidden="true">
                    <div class="gd-lrc-line dim">${en ? 'Feel the rhythm in the air...' : 'Cảm nhận giai điệu vang lên...'}</div>
                    <div class="gd-lrc-line active">${en ? 'Every beat lights up the night' : 'Từng nhịp trống sáng bừng màn đêm'}</div>
                    <div class="gd-lrc-line dim">${en ? 'Synced live from LRCLIB' : 'Đồng bộ trực tiếp từ LRCLIB'}</div>
                </div>`;
            case 'backup':
                return `
                <div class="gd-mock gd-mock-bk" aria-hidden="true">
                    <div class="gd-bk-node"><span class="material-symbols-rounded">${effectiveGroup() === 'android' ? 'smartphone' : 'computer'}</span></div>
                    <div class="gd-bk-arrow"><span class="gd-bk-pill">.json</span><span class="material-symbols-rounded">sync_alt</span></div>
                    <div class="gd-bk-node on"><span class="material-symbols-rounded">settings_backup_restore</span></div>
                </div>`;
            case 'shortcuts':
                return `
                <div class="gd-mock gd-mock-kbd" aria-hidden="true">
                    <div class="gd-kbd-grid"><kbd>Space</kbd><kbd>← / →</kbd><kbd>Ctrl+F</kbd><kbd>F11</kbd><kbd>Alt+F</kbd></div>
                    <div class="gd-pip-pill"><span class="material-symbols-rounded">picture_in_picture_alt</span><span>${en ? 'Floating PiP Window' : 'Cửa sổ nổi PiP'}</span></div>
                </div>`;
            case 'widgets':
                return `
                <div class="gd-mock gd-mock-wid" aria-hidden="true">
                    <div class="gd-wid-tile"><span class="material-symbols-rounded">widgets</span><div><b>${en ? 'Home Widgets' : 'Widget màn hình'}</b><span>${en ? '3 Material You sizes' : '3 kiểu Material You'}</span></div></div>
                    <div class="gd-wid-tile alt"><span class="material-symbols-rounded">bolt</span><div><b>Quick Play</b><span>${en ? 'Open With & Ringtone' : 'Mở nhanh & Nhạc chuông'}</span></div></div>
                </div>`;
            case 'troubleshoot':
                return `
                <div class="gd-mock gd-mock-fix" aria-hidden="true">
                    <div class="gd-fix-row"><span class="material-symbols-rounded">battery_saver</span><span>${en ? 'Unrestricted background battery' : 'Pin không hạn chế chạy nền'}</span><span class="material-symbols-rounded gd-fix-ok">check_circle</span></div>
                    <div class="gd-fix-row"><span class="material-symbols-rounded">feedback</span><span>${en ? 'Direct bug report & diagnostics' : 'Báo lỗi trực tiếp & chẩn đoán'}</span><span class="material-symbols-rounded gd-fix-ok">send</span></div>
                </div>`;
            case 'theme':
            default:
                return `
                <div class="gd-mock gd-mock-theme" aria-hidden="true">
                    <span class="gd-swatch" style="--sw:#d0bcff"></span>
                    <span class="gd-swatch" style="--sw:#7ddc84"></span>
                    <span class="gd-swatch on" style="--sw:var(--md-sys-color-primary)"></span>
                    <span class="gd-swatch" style="--sw:#ffb4a2"></span>
                    <span class="gd-swatch" style="--sw:#74d1ea"></span>
                </div>`;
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
            root.innerHTML = `<div class="gd-loading"><md-circular-progress indeterminate style="--md-circular-progress-size:36px;"></md-circular-progress></div>`;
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

    function renderPlatformBar(lang, os) {
        const autoLabel = lang === 'en' ? `Auto (${os.labelEn})` : `Tự động (${os.labelVi})`;
        const ver = getVersionLabel();
        return `
        <div class="gd-os-bar">
            <div class="gd-os-badge">
                <span class="material-symbols-rounded">${esc(os.icon)}</span>
                <span>${esc(lang === 'en' ? 'Detected:' : 'Hệ điều hành:')} <b>${esc(lang === 'en' ? os.labelEn : os.labelVi)}</b>${ver ? ` • ${esc(ver)}` : ''}</span>
            </div>
            <div class="gd-os-switch" role="tablist" aria-label="Platform guide filter">
                <button type="button" class="${platformOverride === 'auto' ? 'on' : ''}" data-gd-plat="auto">${esc(autoLabel)}</button>
                <button type="button" class="${platformOverride === 'android' ? 'on' : ''}" data-gd-plat="android">Android</button>
                <button type="button" class="${platformOverride === 'desktop' ? 'on' : ''}" data-gd-plat="desktop">PC</button>
            </div>
        </div>`;
    }

    function renderOverview(topics, lang, os, group) {
        const heroTitle = lang === 'en' ? 'How to use Media Player' : 'Hướng dẫn sử dụng Media Player';
        const heroSub = lang === 'en' ? 'Learn the features step by step' : 'Tìm hiểu từng tính năng theo từng bước';
        const countText = lang === 'en' ? `${topics.length} topics for ${group === 'android' ? 'Android' : 'PC'}` : `${topics.length} chủ đề cho ${group === 'android' ? 'Android' : 'PC'}`;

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
            ${renderPlatformBar(lang, os)}
            <div class="gd-topic-list">
                ${topics.map(t => {
                    const r = resolveTopic(t, lang, group);
                    const onlyAndroid = Array.isArray(t.platforms) && t.platforms.length === 1 && t.platforms[0] === 'android';
                    const onlyDesktop = Array.isArray(t.platforms) && t.platforms.length === 1 && t.platforms[0] === 'desktop';
                    return `
                    <button type="button" class="gd-topic-card" data-gd-topic="${esc(r.id)}" style="--gd-hue:${esc(r.hue)}">
                        <span class="gd-topic-ic"><span class="material-symbols-rounded">${esc(r.icon)}</span></span>
                        <span class="gd-topic-tx">
                            <span class="gd-topic-t">${esc(r.title)}${onlyAndroid ? '<em class="gd-tag">Android</em>' : (onlyDesktop ? '<em class="gd-tag">PC</em>' : '')}</span>
                            <span class="gd-topic-d">${esc(r.subtitle)}</span>
                        </span>
                        <span class="gd-topic-meta">${r.steps.length}</span>
                        <span class="material-symbols-rounded gd-topic-arr">chevron_right</span>
                    </button>`;
                }).join('')}
            </div>
        </div>`;

        bindPlatformSwitch();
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
        const otherPlatNote = tryBtn && !canTry
            ? (lang === 'en'
                ? `Available on ${group === 'android' ? 'Android' : 'PC'} only`
                : `Chỉ khả dụng trên ${group === 'android' ? 'Android' : 'PC'}`)
            : '';

        root.innerHTML = `
        <div class="gd-wrap gd-detail" style="--gd-hue:${esc(r.hue)}">
            <div class="gd-detail-top">
                <button type="button" class="gd-back-chip" id="gd-back-btn">
                    <span class="material-symbols-rounded">arrow_back</span>
                    <span>${esc(backText)}</span>
                </button>
                <span class="gd-os-mini"><span class="material-symbols-rounded">${esc(group === 'android' ? 'android' : os.icon)}</span>${esc(group === 'android' ? 'Android' : (platformOverride === 'desktop' ? 'PC' : (lang === 'en' ? os.labelEn : os.labelVi)))}</span>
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
                        ${Array.isArray(st.kbd) && st.kbd.length ? `<div class="gd-kbd-row">${st.kbd.map(k => `<kbd>${esc(k)}</kbd>`).join('')}</div>` : ''}
                    </div>
                </li>`).join('')}
            </ol>

            ${canTry ? `
            <div class="gd-try-bar">
                <md-filled-button type="button" id="gd-try-btn" style="font-family:var(--app-font); --md-filled-button-label-text-font:var(--app-font);">
                    <span class="material-symbols-rounded" slot="icon">${esc(tryBtn.icon || 'arrow_forward')}</span>
                    <span>${esc(tryLabel)}</span>
                </md-filled-button>
            </div>` : (otherPlatNote ? `<div class="gd-try-note"><span class="material-symbols-rounded">info</span><span>${esc(otherPlatNote)}</span></div>` : '')}
        </div>`;

        const backBtn = root.querySelector('#gd-back-btn');
        if (backBtn) backBtn.addEventListener('click', () => { activeTopicId = null; render(); });
        const tryEl = root.querySelector('#gd-try-btn');
        if (tryEl && canTry) tryEl.addEventListener('click', () => runTryAction(tryBtn.id));
    }

    function bindPlatformSwitch() {
        root.querySelectorAll('[data-gd-plat]').forEach(btn => {
            btn.addEventListener('click', () => {
                platformOverride = btn.dataset.gdPlat || 'auto';
                render();
            });
        });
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
