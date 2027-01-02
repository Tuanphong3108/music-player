/* ===== RADIO MODULE (Radio Browser API, Android + PC) ===== */
(function initRadioModule() {
    'use strict';

    const API_MIRRORS = [
        'https://de1.api.radio-browser.info',
        'https://at1.api.radio-browser.info',
        'https://nl1.api.radio-browser.info',
        'https://fr1.api.radio-browser.info'
    ];
    const LS_RECENT = 'mp_radio_recent_v1';
    const MAX_RECENT = 5;
    const LS_FAVS = 'mp_radio_favs_v1';
    const LS_COUNTRY = 'mp_radio_country_v1';
    const LS_COUNTRY_NAME = 'mp_radio_country_name_v1';

    const GENRES = [
        { tag: 'pop', label: 'Pop' },
        { tag: 'rock', label: 'Rock' },
        { tag: 'news', get label() { return R('radio.genre_news', 'Tin tức'); } },
        { tag: 'talk', get label() { return R('radio.genre_talk', 'Trò chuyện'); } },
        { tag: 'jazz', label: 'Jazz' },
        { tag: 'lofi', label: 'Lo-fi' },
        { tag: 'classical', get label() { return R('radio.genre_classical', 'Cổ điển'); } },
        { tag: 'electronic', get label() { return R('radio.genre_electronic', 'Điện tử'); } },
        { tag: 'ballad', label: 'Ballad' }
    ];

    // Đa ngôn ngữ: lấy từ file .lang (window.__tr), chưa có thì dùng chuỗi tiếng Việt gốc
    function R(key, vi) { try { var r = window.__tr && window.__tr(key); return r || vi; } catch (e) { return vi; } }

    const isHttpsPage = location.protocol === 'https:';
    const isMobileMode = () => document.documentElement.classList.contains('m-ui');
    let workingMirror = null;

    function loadJson(key, fallback) {
        try {
            const v = JSON.parse(localStorage.getItem(key) || 'null');
            return v === null ? fallback : v;
        } catch (e) { return fallback; }
    }
    function saveJson(key, val) {
        try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {}
    }

    const state = {
        countryCode: localStorage.getItem(LS_COUNTRY) || 'VN',
        countryName: localStorage.getItem(LS_COUNTRY_NAME) || 'Việt Nam',
        selectedGenre: '',
        searchQuery: '',
        popularExpanded: false,
        trendingExpanded: false,
        topExpanded: false,
        topOffset: 0,
        recent: loadJson(LS_RECENT, []).slice(0, MAX_RECENT),
        favs: loadJson(LS_FAVS, []),
        popularStations: [],
        trendingStations: [],
        topStations: [],
        searchStations: [],
        countries: [],
        countriesLoaded: false,
        loadedOnce: false,
        loadingMain: false,
        loadingSearch: false,
        activeList: [],
        currentIdx: -1,
        currentStation: null,
        isPlaying: false,
        loading: false,
        errorMsg: ''
    };

    // Dedicated <audio> element (bypasses Web Audio AudioContext so CORS-less streams still play audio!)
    function makeRadioEl(id, cors) {
        const el = document.createElement('audio');
        el.id = id;
        el.preload = 'none';
        el.style.display = 'none';
        if (cors) el.crossOrigin = 'anonymous';
        document.body.appendChild(el);
        return el;
    }
    // plainAudio: phát mọi luồng (kể cả không có CORS) nhưng KHÔNG đưa qua Web Audio.
    // vizAudio: yêu cầu CORS để đi qua Web Audio (analyser) -> sóng nhạc/visualizer nảy theo đài; nếu đài không cho CORS thì tự lùi về plainAudio.
    const plainAudio = makeRadioEl('radio-audio-element', false);
    const vizAudio = makeRadioEl('radio-audio-viz', true);
    let radioAudio = vizAudio;
    let vizSrcNode = null;
    let vizFellBack = false;
    const otherRadioEl = () => (radioAudio === vizAudio ? plainAudio : vizAudio);
    function releaseEl(el) { try { el.pause(); el.removeAttribute('src'); el.load(); } catch (e) {} }
    function ensureRadioGraph() {
        if (vizSrcNode) return;
        try {
            if (typeof audioCtx === 'undefined' || !audioCtx) { if (typeof initVisualizer === 'function') initVisualizer(); }
            if (typeof audioCtx === 'undefined' || !audioCtx || typeof mx === 'undefined' || !mx || !mx.pre) return;
            vizSrcNode = audioCtx.createMediaElementSource(vizAudio);
            vizSrcNode.connect(mx.pre);
        } catch (e) {}
    }
    function resumeRadioCtx() { try { if (typeof audioCtx !== 'undefined' && audioCtx && audioCtx.state === 'suspended') audioCtx.resume(); } catch (e) {} }
    Object.defineProperty(window, '__radioIsPlaying', { get: function () { return !!(window.__radioActive && state.isPlaying && !radioAudio.paused); } });

    window.__radioActive = false;

    function esc(str) {
        return String(str == null ? '' : str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function pickStreamUrl(st) {
        if (!st) return '';
        const a = String(st.url_resolved || '').trim();
        const b = String(st.url || '').trim();
        if (isHttpsPage) {
            if (a.startsWith('https://')) return a;
            if (b.startsWith('https://')) return b;
        }
        return a || b;
    }

    function stationId(st) {
        return st ? (st.stationuuid || st.url_resolved || st.url || st.name || '') : '';
    }

    function isFav(st) {
        const id = stationId(st);
        return state.favs.some(x => stationId(x) === id);
    }

    function formatSubtitle(st) {
        const parts = [];
        if (st.country) parts.push(st.country);
        if (st.tags) {
            const t = String(st.tags).split(',').map(s => s.trim()).filter(Boolean).slice(0, 2).join(', ');
            if (t) parts.push(t);
        }
        const tech = [];
        if (st.codec && st.codec !== 'UNKNOWN') tech.push(st.codec);
        if (st.bitrate && Number(st.bitrate) > 0) tech.push(st.bitrate + ' kbps');
        if (tech.length) parts.push(tech.join(' '));
        return parts.join(' · ') || R('radio.live_radio', 'Radio trực tiếp');
    }

    function currentAppLocale() {
        try {
            const l = localStorage.getItem('settings_language') || document.documentElement.lang || 'vi';
            return String(l || 'vi');
        } catch (e) { return 'vi'; }
    }

    function countryDisplayName(code, fallback) {
        try {
            const loc = currentAppLocale();
            const dn = new Intl.DisplayNames([loc], { type: 'region' });
            const out = dn.of(String(code || '').toUpperCase());
            if (out) return out;
        } catch (e) {}
        return fallback || code || '';
    }

    function showNotice(msg, icon) {
        if (typeof showToast === 'function') showToast(msg, icon || 'radio');
    }

    // Fetch helper with mirror fallback and timeout
    async function apiFetch(pathAndQuery) {
        const mirrors = workingMirror
            ? [workingMirror, ...API_MIRRORS.filter(m => m !== workingMirror)]
            : API_MIRRORS;
        let lastErr = null;
        for (const base of mirrors) {
            const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
            const timer = ctrl ? setTimeout(() => ctrl.abort(), 7000) : 0;
            try {
                const res = await fetch(base + pathAndQuery, {
                    signal: ctrl ? ctrl.signal : undefined,
                    headers: { 'Accept': 'application/json' }
                });
                if (!res.ok) throw new Error('HTTP ' + res.status);
                const data = await res.json();
                workingMirror = base;
                return data;
            } catch (e) {
                lastErr = e;
            } finally {
                if (timer) clearTimeout(timer);
            }
        }
        throw lastErr || new Error('Radio API unavailable');
    }

    function httpsParam() {
        return isHttpsPage ? '&is_https=true' : '';
    }

    async function loadMainSections() {
        if (state.loadingMain) return;
        state.loadingMain = true;
        state.errorMsg = '';
        renderAll();
        try {
            const cc = encodeURIComponent(state.countryCode);
            const [pop, trend, top] = await Promise.all([
                apiFetch(`/json/stations/bycountrycodeexact/${cc}?hidebroken=true&order=votes&reverse=true&limit=24${httpsParam()}`),
                apiFetch(`/json/stations/topvote/24?hidebroken=true${httpsParam()}`),
                apiFetch(`/json/stations/topclick/24?hidebroken=true${httpsParam()}`)
            ]);
            state.popularStations = Array.isArray(pop) ? pop : [];
            state.trendingStations = Array.isArray(trend) ? trend : [];
            state.topStations = Array.isArray(top) ? top : [];
            state.topOffset = state.topStations.length;
            state.loadedOnce = true;
        } catch (e) {
            state.errorMsg = R('radio.err_load_list', 'Không tải được danh sách đài. Vui lòng kiểm tra mạng và thử lại.');
        } finally {
            state.loadingMain = false;
            renderAll();
        }
    }

    async function loadPopularOnly() {
        try {
            const cc = encodeURIComponent(state.countryCode);
            const pop = await apiFetch(`/json/stations/bycountrycodeexact/${cc}?hidebroken=true&order=votes&reverse=true&limit=24${httpsParam()}`);
            state.popularStations = Array.isArray(pop) ? pop : [];
        } catch (e) {
            showNotice(R('radio.err_load_country', 'Không tải được đài của quốc gia này'), 'error');
        }
        renderAll();
    }

    async function loadMoreTop() {
        try {
            const more = await apiFetch(`/json/stations/topclick/20?offset=${state.topOffset}&hidebroken=true${httpsParam()}`);
            if (Array.isArray(more) && more.length) {
                const seen = new Set(state.topStations.map(stationId));
                more.forEach(s => { if (!seen.has(stationId(s))) state.topStations.push(s); });
                state.topOffset += more.length;
                state.topExpanded = true;
            }
        } catch (e) {
            showNotice(R('radio.err_load_more', 'Không tải thêm được đài'), 'error');
        }
        renderAll();
    }

    let searchSeq = 0;
    async function runSearchOrGenre() {
        const q = state.searchQuery.trim();
        const tag = state.selectedGenre;
        if (!q && !tag) {
            state.searchStations = [];
            state.loadingSearch = false;
            renderAll();
            return;
        }
        const seq = ++searchSeq;
        state.loadingSearch = true;
        renderAll();
        try {
            let url = `/json/stations/search?hidebroken=true&order=clickcount&reverse=true&limit=36${httpsParam()}`;
            if (q) url += `&name=${encodeURIComponent(q)}`;
            if (tag) url += `&tag=${encodeURIComponent(tag)}`;
            const rows = await apiFetch(url);
            if (seq !== searchSeq) return;
            state.searchStations = Array.isArray(rows) ? rows : [];
        } catch (e) {
            if (seq !== searchSeq) return;
            state.searchStations = [];
            showNotice(R('radio.err_search', 'Lỗi khi tìm đài Radio'), 'error');
        } finally {
            if (seq === searchSeq) {
                state.loadingSearch = false;
                renderAll();
            }
        }
    }

    async function ensureCountries() {
        if (state.countriesLoaded && state.countries.length) return;
        try {
            const rows = await apiFetch('/json/countries?order=name&hidebroken=true');
            if (Array.isArray(rows)) {
                state.countries = rows
                    .filter(c => c.iso_3166_1 && Number(c.stationcount) > 0)
                    .map(c => ({
                        code: String(c.iso_3166_1).toUpperCase(),
                        name: countryDisplayName(c.iso_3166_1, c.name),
                        rawName: c.name || '',
                        count: Number(c.stationcount) || 0
                    }))
                    .sort((a, b) => a.name.localeCompare(b.name, currentAppLocale()));
                state.countriesLoaded = true;
            }
        } catch (e) {
            showNotice(R('radio.err_load_countries', 'Không tải được danh sách quốc gia'), 'error');
        }
    }

    // --- PC Radio Queue inside #playlist-card ---
    let pcRadioQueueEl = null;
    let savedPlTitle = '';
    let savedTrackCount = '';

    function ensurePcRadioQueueEl() {
        if (pcRadioQueueEl) return pcRadioQueueEl;
        const card = document.getElementById('playlist-card');
        if (!card) return null;
        pcRadioQueueEl = document.createElement('div');
        pcRadioQueueEl.id = 'pc-radio-queue';
        const anchor = document.getElementById('playlist-container');
        if (anchor && anchor.parentNode === card) {
            card.insertBefore(pcRadioQueueEl, anchor.nextSibling);
        } else {
            card.appendChild(pcRadioQueueEl);
        }
        return pcRadioQueueEl;
    }

    function renderPcRadioQueue() {
        if (isMobileMode()) return;
        const el = ensurePcRadioQueueEl();
        if (!el) return;
        const plTitle = document.getElementById('pl-title');
        const trkCnt = document.getElementById('track-count');
        if (window.__radioActive) {
            if (plTitle && !savedPlTitle) savedPlTitle = plTitle.textContent;
            if (trkCnt && !savedTrackCount) savedTrackCount = trkCnt.textContent;
            if (plTitle) plTitle.textContent = R('radio.queue_title', 'Hàng đợi Radio');
            if (trkCnt) trkCnt.textContent = String(state.activeList.length);
            el.innerHTML = state.activeList.map((st, i) => {
                const active = state.currentStation && stationId(state.currentStation) === stationId(st);
                return `<div class="rq-item${active ? ' active' : ''}" data-rq-idx="${i}">
                    <div class="rq-art">${renderStationArtSafe(st)}</div>
                    <div class="rq-meta">
                        <div class="rq-name">${esc(st.name || 'Radio')}</div>
                        <div class="rq-sub">${esc(formatSubtitle(st))}</div>
                    </div>
                </div>`;
            }).join('');
            el.querySelectorAll('.rq-item').forEach(row => {
                row.addEventListener('click', () => {
                    const st = state.activeList[Number(row.dataset.rqIdx)];
                    if (st) playStation(st, state.activeList);
                });
            });
        } else {
            if (plTitle && savedPlTitle) { plTitle.textContent = savedPlTitle; savedPlTitle = ''; }
            if (trkCnt && savedTrackCount) { trkCnt.textContent = savedTrackCount; savedTrackCount = ''; }
        }
    }

    // --- Playback control (safe separation from local Web Audio / AudioContext) ---
    function syncPlayerBarForRadio() {
        const st = state.currentStation;
        if (!window.__radioActive || !st) return;
        const nameEl = document.getElementById('track-name');
        const artistEl = document.getElementById('track-artist');
        const curEl = document.getElementById('current-time');
        const seekEl = document.getElementById('seek-slider');
        const infoBtn = document.getElementById('more-info-btn');
        const artImg = document.getElementById('art-img');
        const artPh = document.getElementById('art-placeholder');
        const playBtn = document.getElementById('play-btn');
        const playIcon = playBtn && playBtn.querySelector('.material-symbols-rounded');
        const mMiniTitle = document.getElementById('m-mini-title');
        const mMiniArtist = document.getElementById('m-mini-artist');
        const mMiniPlay = document.getElementById('m-mini-play');
        const mMiniPlayIcon = mMiniPlay && mMiniPlay.querySelector('.material-symbols-rounded');

        if (nameEl) nameEl.textContent = st.name || 'Radio';
        if (artistEl) artistEl.textContent = (st.country || 'LIVE RADIO').toUpperCase();
        {
            const nc = document.getElementById('name-container');
            const nw = document.getElementById('track-name-wrapper');
            if (nc) nc.classList.remove('is-scrolling');
            if (nw) {
                nw.style.animationDuration = '';
                nw.style.animation = '';
                nw.querySelectorAll('.clone').forEach(c => c.remove());
            }
            if (typeof applyMarquee === 'function') { try { applyMarquee(); } catch (e) {} }
        }
        if (curEl) curEl.textContent = 'LIVE';
        if (seekEl) { seekEl.disabled = true; seekEl.value = 0; }
        if (infoBtn) infoBtn.disabled = false;
        const likeBtn = document.getElementById('like-btn');
        if (likeBtn) {
            likeBtn.classList.remove('active');
            syncRadioLike();
        }
        if (mMiniTitle) mMiniTitle.textContent = st.name || 'Radio';
        if (mMiniArtist) mMiniArtist.textContent = st.country || 'LIVE RADIO';

        syncRadioPlayBtn();
        applyRadioLoadingUi();

        // Clear previous track's background cover and lyrics
        const bgPrev = document.getElementById('bg-preview');
        if (bgPrev) bgPrev.style.backgroundImage = '';
        const topLyric = document.getElementById('top-active-lyric');
        if (topLyric) topLyric.innerHTML = '';
        const fsLyric = document.getElementById('fs-lyric');
        if (fsLyric) fsLyric.innerHTML = '';

        const favUrl = (st.favicon || '').trim();
        const safeFav = isHttpsPage && favUrl.startsWith('http://') ? '' : favUrl;
        if (artImg && artPh) {
            artImg.onerror = null;
            if (safeFav) {
                artImg.src = safeFav;
                artImg.classList.remove('hidden');
                artPh.classList.add('hidden');
                artImg.onerror = () => {
                    artImg.removeAttribute('src');
                    artImg.classList.add('hidden');
                    artPh.classList.remove('hidden');
                    artPh.textContent = 'radio';
                };
            } else {
                artImg.removeAttribute('src');
                artImg.classList.add('hidden');
                artPh.classList.remove('hidden');
                artPh.textContent = 'radio';
            }
        }
        const mMiniArt = document.getElementById('m-mini-art');
        if (mMiniArt) {
            if (safeFav) {
                mMiniArt.innerHTML = `<img src="${esc(safeFav)}" alt="" referrerpolicy="no-referrer" style="width:100%;height:100%;object-fit:cover;border-radius:inherit;" onerror="this.parentNode.innerHTML='<span class=\\'material-symbols-rounded\\'>radio</span>';">`;
            } else {
                mMiniArt.innerHTML = '<span class="material-symbols-rounded">radio</span>';
            }
        }
        renderPcRadioQueue();
        syncRadioMediaSession(true);
        if (typeof updateFsUI === 'function') { try { updateFsUI(); } catch (e) {} }
        if (typeof updatePiPUI === 'function') { try { updatePiPUI(); } catch (e) {} }
    }

    function syncRadioAndroidSession(active) {
        const AB = window.AndroidBridge;
        if (!AB) return;
        try {
            if (!active || !state.currentStation) {
                try { if (typeof AB.setRadioArtworkUrl === 'function') AB.setRadioArtworkUrl(''); } catch (e) {}
                if (typeof window.__reportMediaState === 'function') {
                    window.__reportMediaState();
                } else if (typeof AB.setMediaState === 'function') {
                    AB.setMediaState('none', '', '', 0, 0, 0, 0);
                } else if (typeof AB.setState === 'function') {
                    AB.setState(false, '', '', 0, 0, 0);
                }
                return;
            }
            const st = state.currentStation;
            const msState = state.isPlaying ? 'playing' : 'paused';
            const title = st.name || 'Radio';
            const artist = st.country || 'LIVE RADIO';
            if (typeof AB.setMediaState === 'function') {
                // buf = -1 is the LIVE Radio sentinel read by MediaService.java
                AB.setMediaState(msState, title, artist, 0, 0, 0, -1);
            } else if (typeof AB.setState === 'function') {
                AB.setState(!!state.isPlaying, title, artist, 0, 0, 0);
            }
            // Ảnh bìa MediaSession/thông báo = logo đài (thay vì ảnh bìa bài local cũ)
            try {
                if (typeof AB.setRadioArtworkUrl === 'function') {
                    const fav = String(st.favicon || '').trim();
                    AB.setRadioArtworkUrl(/^https?:\/\//i.test(fav) ? fav : '');
                }
            } catch (e) {}
        } catch (e) {}
    }

    function syncRadioMediaSession(active) {
        syncRadioAndroidSession(active);
        if (!('mediaSession' in navigator)) return;
        const ms = navigator.mediaSession;
        if (!active || !state.currentStation) {
            try { if (typeof updateMediaSession === 'function') updateMediaSession(); } catch (e) {}
            try { if (typeof syncMediaSessionState === 'function') syncMediaSessionState(); } catch (e) {}
            return;
        }
        const st = state.currentStation;
        const favUrl = (st.favicon || '').trim();
        const safeFav = favUrl && !(isHttpsPage && favUrl.startsWith('http://')) ? favUrl : '';
        try {
            ms.metadata = new MediaMetadata({
                title: st.name || 'Radio',
                artist: st.country || 'LIVE RADIO',
                album: 'LIVE RADIO',
                artwork: safeFav ? [{ src: safeFav, sizes: '512x512', type: 'image/png' }] : []
            });
        } catch (e) {}
        try { ms.playbackState = state.isPlaying ? 'playing' : 'paused'; } catch (e) {}
        try { if (typeof ms.setPositionState === 'function') ms.setPositionState(); } catch (e) {}
        // Hide Next, Previous, and seek controls; only allow Play / Pause
        ['previoustrack', 'nexttrack', 'seekto', 'seekbackward', 'seekforward'].forEach(act => {
            try { ms.setActionHandler(act, null); } catch (e) {}
        });
        try {
            ms.setActionHandler('play', () => {
                if (window.__radioActive && radioAudio.paused) toggleRadioPlayPause();
            });
            ms.setActionHandler('pause', () => {
                if (window.__radioActive && !radioAudio.paused) toggleRadioPlayPause();
            });
        } catch (e) {}
    }

    function restoreLocalTrackUI() {
        const nameEl = document.getElementById('track-name');
        const artistEl = document.getElementById('track-artist');
        const artImg = document.getElementById('art-img');
        const artPh = document.getElementById('art-placeholder');
        const curEl = document.getElementById('current-time');
        const durEl = document.getElementById('duration');
        const playBtn = document.getElementById('play-btn');
        const playIcon = playBtn && playBtn.querySelector('.material-symbols-rounded');

        let curTrack = null;
        try {
            if (typeof playlist !== 'undefined' && typeof currentIndex !== 'undefined' && currentIndex >= 0) {
                curTrack = playlist[currentIndex] || null;
            }
        } catch (e) {}

        const likeBtn = document.getElementById('like-btn');
        if (likeBtn) likeBtn.classList.remove('radio-fav-on');
        try { if (typeof window.__syncLikeBtn === 'function') window.__syncLikeBtn(); } catch (e) {}
        if (curTrack) {
            if (nameEl) nameEl.textContent = curTrack.name || 'Song name';
            if (artistEl) artistEl.textContent = (curTrack.artist || 'ARTIST | FILE').toUpperCase();
            if (artImg && artPh) {
                artImg.onerror = null;
                if (curTrack.cover) {
                    artImg.src = curTrack.cover;
                    artImg.classList.remove('hidden');
                    artPh.classList.add('hidden');
                } else {
                    artImg.removeAttribute('src');
                    artImg.classList.add('hidden');
                    artPh.classList.remove('hidden');
                    artPh.textContent = 'music_note';
                }
            }
            if (playIcon && localAudio) playIcon.textContent = localAudio.paused ? 'play_arrow' : 'pause';
            document.body.classList.toggle('is-playing', !!(localAudio && !localAudio.paused && !localAudio.ended));
            if (curEl && durEl && localAudio && typeof formatTime === 'function') {
                curEl.textContent = formatTime(localAudio.currentTime || 0, localAudio.duration || 0);
                durEl.textContent = formatTime(localAudio.duration || 0, localAudio.duration || 0);
            }
        } else {
            if (nameEl) nameEl.textContent = 'Song name';
            if (artistEl) artistEl.textContent = 'ARTIST | FILE';
            if (artImg && artPh) {
                artImg.onerror = null;
                artImg.removeAttribute('src');
                artImg.classList.add('hidden');
                artPh.classList.remove('hidden');
                artPh.textContent = 'music_note';
            }
            if (playIcon) playIcon.textContent = 'play_arrow';
            if (curEl) curEl.textContent = '0:00';
            if (durEl) durEl.textContent = '0:00';
        }
        const mMiniArt = document.getElementById('m-mini-art');
        if (mMiniArt) {
            if (curTrack && curTrack.cover) {
                mMiniArt.innerHTML = `<img src="${esc(curTrack.cover)}" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:inherit;" onerror="this.parentNode.innerHTML='<span class=\\'material-symbols-rounded\\'>music_note</span>';">`;
            } else {
                mMiniArt.innerHTML = '<span class="material-symbols-rounded">music_note</span>';
            }
        }
    }

    function stopRadioMode(silent) {
        if (!window.__radioActive) return;
        window.__radioActive = false;
        state.isPlaying = false;
        try { plainAudio.pause(); vizAudio.pause(); } catch (e) {}
        setRadioLoading(false);
        document.body.classList.remove('radio-playing');
        const seekEl = document.getElementById('seek-slider');
        if (seekEl) seekEl.disabled = false;
        const infoBtn = document.getElementById('more-info-btn');
        if (infoBtn) {
            try {
                const hasLocal = typeof currentIndex !== 'undefined' && currentIndex >= 0 && typeof playlist !== 'undefined' && playlist[currentIndex];
                infoBtn.disabled = !hasLocal;
            } catch (e) {}
        }
        restoreLocalTrackUI();
        if (typeof applyMarquee === 'function') { try { applyMarquee(); } catch (e) {} }
        renderPcRadioQueue();
        syncRadioMediaSession(false);
        if (typeof updatePiPUI === 'function') { try { updatePiPUI(); } catch (e) {} }
        if (!silent) renderAll();
    }
    window.__stopRadioMode = stopRadioMode;

    function switchPcToMediaTab() {
        if (isMobileMode() || !document.body.classList.contains('pc-radio-open')) return;
        document.body.classList.remove('pc-radio-open');
        const tabs = document.getElementById('pc-mode-tabs');
        if (tabs) {
            tabs.querySelectorAll('.pc-mode-tab').forEach(b => {
                const on = b.dataset.mode === 'media';
                b.classList.toggle('active', on);
                b.setAttribute('aria-selected', on ? 'true' : 'false');
            });
        }
    }
    window.__switchPcToMediaTab = switchPcToMediaTab;

    // Pause radio and auto-switch PC back to Media tab whenever local #audio-element starts playing (incl. opening from Explorer)
    const localAudio = document.getElementById('audio-element');
    if (localAudio) {
        localAudio.addEventListener('play', () => {
            if (window.__radioActive) stopRadioMode(false);
            switchPcToMediaTab();
        });
    }

    function slimStation(st) {
        return {
            stationuuid: st.stationuuid || '',
            name: st.name || 'Radio',
            url: st.url || '',
            url_resolved: st.url_resolved || '',
            favicon: st.favicon || '',
            homepage: st.homepage || '',
            country: st.country || '',
            countrycode: st.countrycode || '',
            tags: st.tags || '',
            codec: st.codec || '',
            bitrate: st.bitrate || 0,
            votes: st.votes || 0,
            clickcount: st.clickcount || 0
        };
    }

    function pushRecent(st) {
        const id = stationId(st);
        const slim = slimStation(st);
        state.recent = [slim, ...state.recent.filter(x => stationId(x) !== id)].slice(0, MAX_RECENT);
        saveJson(LS_RECENT, state.recent);
    }

    // Nút tim của player: dùng chính class 'liked' của app (đã có màu + icon đặc) để sáng lên khi đài đang nghe nằm trong yêu thích
    function syncRadioLike() {
        if (!window.__radioActive) return;
        const b = document.getElementById('like-btn');
        if (!b) return;
        const on = !!(state.currentStation && isFav(state.currentStation));
        b.disabled = false;
        b.classList.toggle('liked', on);
        b.classList.toggle('radio-fav-on', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    // Nút Play/Pause của player: giữ đồng bộ theo trạng thái Radio để event 'pause' bất đồng bộ từ localAudio không ghi đè về play_arrow
    function syncRadioPlayBtn() {
        if (!window.__radioActive) return;
        const iconName = state.isPlaying ? 'pause' : 'play_arrow';
        const playBtn = document.getElementById('play-btn');
        const playIcon = playBtn && playBtn.querySelector('.material-symbols-rounded');
        const mMiniPlay = document.getElementById('m-mini-play');
        const mMiniPlayIcon = mMiniPlay && mMiniPlay.querySelector('.material-symbols-rounded');
        if (playIcon) playIcon.textContent = iconName;
        if (mMiniPlayIcon) mMiniPlayIcon.textContent = iconName;
        document.body.classList.toggle('is-playing', !!state.isPlaying);
    }

    (function () {
        const a = document.getElementById('audio-element');
        // 11-liked.js tự đồng bộ nút tim theo bài local (tắt 'liked', khoá nút) mỗi khi audio đổi trạng thái -> chạy lại sau nó
        if (a) ['loadedmetadata', 'play', 'emptied', 'pause'].forEach(ev => a.addEventListener(ev, () => setTimeout(() => { syncRadioLike(); syncRadioPlayBtn(); }, 0)));
        document.addEventListener('mp-liked-changed', () => setTimeout(syncRadioLike, 0));
    })();

    function toggleFav(st) {
        const id = stationId(st);
        if (isFav(st)) {
            state.favs = state.favs.filter(x => stationId(x) !== id);
            showNotice(R('radio.fav_removed', 'Đã bỏ khỏi đài yêu thích'), 'heart_broken');
        } else {
            state.favs = [slimStation(st), ...state.favs];
            showNotice(R('radio.fav_added', 'Đã thêm vào đài yêu thích'), 'favorite');
        }
        saveJson(LS_FAVS, state.favs);
        if (window.__radioActive && state.currentStation && stationId(state.currentStation) === id) {
            syncRadioLike();
        }
        renderAll();
    }

    function clearAndroidQueue() {
        if (!isMobileMode()) return;
        try {
            if (typeof playlist !== 'undefined' && Array.isArray(playlist)) playlist.length = 0;
            if (typeof shuffleOrder !== 'undefined' && Array.isArray(shuffleOrder)) shuffleOrder.length = 0;
            if (typeof currentIndex !== 'undefined') currentIndex = -1;
            if (typeof updatePlaylistUI === 'function') updatePlaylistUI();
            const trkCnt = document.getElementById('track-count');
            if (trkCnt) trkCnt.textContent = '0';
        } catch (e) {}
    }

    function playStation(st, listContext) {
        if (!st) return;
        const url = pickStreamUrl(st);
        if (!url) {
            showNotice(R('radio.err_no_url', 'Đài này không có đường dẫn phát hợp lệ'), 'error');
            return;
        }
        if (isHttpsPage && url.startsWith('http://')) {
            showNotice(R('radio.err_mixed', 'Trình duyệt chặn luồng HTTP trên trang HTTPS. Hãy chọn đài khác có HTTPS.'), 'lock');
            return;
        }

        // Stop local player if running, release Android NativeAudio so MediaService accepts LIVE Radio, and clear local Queue on Android
        try { if (localAudio && !localAudio.paused) localAudio.pause(); } catch (e) {}
        try {
            if (window.AndroidBridge && typeof window.AndroidBridge.nativeAudioStop === 'function') {
                const ns = window.__nativeAudioState;
                if (!ns || ns.mode === 'native' || ns.loaded || ns.pending) {
                    window.AndroidBridge.nativeAudioStop();
                    if (ns) {
                        ns.mode = 'web';
                        ns.loaded = false;
                        ns.pending = false;
                        ns.paused = true;
                    }
                }
            }
        } catch (e) {}
        clearAndroidQueue();

        window.__radioActive = true;
        document.body.classList.add('radio-playing', 'm-mini-visible');
        state.currentStation = st;
        if (Array.isArray(listContext) && listContext.length) {
            state.activeList = listContext;
            state.currentIdx = listContext.findIndex(x => stationId(x) === stationId(st));
        } else {
            state.activeList = [st];
            state.currentIdx = 0;
        }

        // Sync volume from main slider
        const volEl = document.getElementById('volume-slider');
        if (volEl) radioAudio.volume = Math.max(0, Math.min(1, Number(volEl.value) / 100));

        // Mỗi đài: thử đường có CORS (để sóng nhạc bắt được âm thanh) trước, lỗi thì lùi về đường thường
        vizFellBack = false;
        releaseEl(plainAudio);
        radioAudio = vizAudio;
        radioAudio.volume = volEl ? Math.max(0, Math.min(1, Number(volEl.value) / 100)) : 1;
        ensureRadioGraph();
        resumeRadioCtx();
        radioAudio.src = url;
        state.isPlaying = true;
        setRadioLoading(true);
        setTimeout(applyRadioLoadingUi, 80);
        pushRecent(st);
        syncPlayerBarForRadio();
        renderAll();

        const p = radioAudio.play();
        if (p && typeof p.catch === 'function') {
            p.catch((err) => {
                // Lỗi CORS / bị ngắt do chuyển sang đường dự phòng sẽ được xử lý ở sự kiện error
                if (err && (err.name === 'NotSupportedError' || err.name === 'AbortError') && (vizFellBack || radioAudio === vizAudio)) return;
                state.isPlaying = false;
                setRadioLoading(false);
                syncPlayerBarForRadio();
                showNotice(R('radio.err_play', 'Không phát được đài này (có thể đài đang ngoại tuyến)'), 'error');
            });
        }
    }

    function toggleRadioPlayPause() {
        if (!window.__radioActive || !state.currentStation) return;
        if (radioAudio.paused) {
            state.isPlaying = true;
            resumeRadioCtx();
            setRadioLoading(true);
            syncPlayerBarForRadio();
            radioAudio.play().catch(() => {
                state.isPlaying = false;
                syncPlayerBarForRadio();
                showNotice(R('radio.err_replay', 'Không phát lại được đài'), 'error');
            });
        } else {
            radioAudio.pause();
            state.isPlaying = false;
            syncPlayerBarForRadio();
        }
    }

    function stepRadioStation(delta) {
        if (!window.__radioActive || !state.activeList.length) return;
        let idx = state.currentIdx;
        if (idx < 0) idx = 0;
        idx = (idx + delta + state.activeList.length) % state.activeList.length;
        playStation(state.activeList[idx], state.activeList);
    }

    // Trạng thái đang tải (giống nhạc local): icon loading ở nút Play/Pause + Mini Player, kể cả khi đài đang phát mà bị đứt quãng tải lại
    function applyRadioLoadingUi() {
        const on = !!(state.loading && window.__radioActive);
        try { if (typeof setPlayBtnLoading === 'function') setPlayBtnLoading(on); } catch (e) {}
        const mp = document.getElementById('m-mini-play');
        if (mp) mp.classList.toggle('is-loading', on);
    }
    function setRadioLoading(v) {
        state.loading = !!v;
        applyRadioLoadingUi();
    }
    // Suy ra từ trạng thái thật của phần tử audio: đang "phát" mà chưa đủ dữ liệu (readyState < 3) mới là đang tải
    function refreshRadioLoading() {
        if (!window.__radioActive) return;
        const a = radioAudio;
        const actuallyPlaying = !a.paused && !a.ended && !a.error;
        if (actuallyPlaying && !state.isPlaying) {
            state.isPlaying = true;
            syncRadioPlayBtn();
        }
        const on = actuallyPlaying && a.readyState < 3;
        if (on !== state.loading) setRadioLoading(on);
    }
    setInterval(refreshRadioLoading, 400);
    function bindRadioEl(el) {
        const mine = () => el === radioAudio;
        ['canplay', 'canplaythrough', 'timeupdate', 'progress'].forEach(ev => el.addEventListener(ev, () => { if (mine()) refreshRadioLoading(); }));
        el.addEventListener('playing', () => { if (!mine()) return; state.isPlaying = true; setRadioLoading(false); syncPlayerBarForRadio(); });
        el.addEventListener('pause', () => { if (!mine()) return; setRadioLoading(false); if (window.__radioActive) { state.isPlaying = false; syncPlayerBarForRadio(); } });
        el.addEventListener('loadstart', () => { if (mine() && window.__radioActive && el.src) setRadioLoading(true); });
        el.addEventListener('waiting', () => { if (mine() && window.__radioActive && !el.paused) setRadioLoading(true); });
        el.addEventListener('error', () => {
            if (!mine()) return;
            // Đài không cho CORS -> phát bằng phần tử thường (không có sóng nhạc nhưng vẫn nghe được)
            if (el === vizAudio && !vizFellBack && window.__radioActive && el.getAttribute('src')) {
                vizFellBack = true;
                const url = el.getAttribute('src');
                const vol = el.volume;
                releaseEl(vizAudio);
                radioAudio = plainAudio;
                radioAudio.volume = vol;
                radioAudio.src = url;
                setRadioLoading(true);
                radioAudio.play().catch(() => { state.isPlaying = false; setRadioLoading(false); syncPlayerBarForRadio(); });
                return;
            }
            onRadioStreamError();
        });
    }
    bindRadioEl(plainAudio);
    bindRadioEl(vizAudio);
    function onRadioStreamError() {
        setRadioLoading(false);
        if (!window.__radioActive) return;
        state.isPlaying = false;
        syncPlayerBarForRadio();
        showNotice(R('radio.err_stream', 'Luồng Radio bị gián đoạn hoặc không hỗ trợ'), 'error');
    }

    // Capture-phase interceptors on player buttons when Radio mode is active
    const interceptClick = (id, fn) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.addEventListener('click', (e) => {
            if (!window.__radioActive) return;
            e.preventDefault();
            e.stopImmediatePropagation();
            fn();
        }, true);
    };
    interceptClick('play-btn', toggleRadioPlayPause);
    interceptClick('m-mini-play', toggleRadioPlayPause);
    interceptClick('prev-btn', () => stepRadioStation(-1));
    interceptClick('m-mini-prev', () => stepRadioStation(-1));
    interceptClick('next-btn', () => stepRadioStation(1));
    interceptClick('m-mini-next', () => stepRadioStation(1));
    interceptClick('duration', () => {});
    interceptClick('more-info-btn', openRadioInfoModal);
    interceptClick('like-btn', () => {
        if (state.currentStation) toggleFav(state.currentStation);
    });
    interceptClick('share-btn', shareCurrentRadioStation);

    // --- Share Radio station (Android direct OS share / PC dialog with Copy + OS Share) ---
    let shareOverlay = null;
    function ensureShareOverlay() {
        if (shareOverlay) return shareOverlay;
        shareOverlay = document.createElement('div');
        shareOverlay.id = 'radio-share-overlay';
        shareOverlay.className = 'cl-overlay';
        shareOverlay.addEventListener('click', (e) => {
            if (e.target === shareOverlay) closeShareOverlay();
        });
        document.body.appendChild(shareOverlay);
        return shareOverlay;
    }

    function closeShareOverlay() {
        if (shareOverlay) shareOverlay.classList.remove('open');
    }

    function shareCurrentRadioStation() {
        const st = state.currentStation;
        if (!st) return;
        const streamUrl = pickStreamUrl(st);
        if (!streamUrl) {
            showNotice(R('radio.err_share_url', 'Đài này không có đường dẫn hợp lệ để chia sẻ'), 'error');
            return;
        }
        const title = st.name || 'Radio';
        const shareText = `${title}\n${streamUrl}`;

        if (isMobileMode()) {
            try {
                if (window.AndroidBridge && typeof window.AndroidBridge.shareText === 'function') {
                    window.AndroidBridge.shareText(shareText);
                    return;
                }
            } catch (e) {}
            if (navigator.share) {
                navigator.share({ title, text: title, url: streamUrl }).catch(() => {});
                return;
            }
        }

        const ov = ensureShareOverlay();
        ov.innerHTML = `
            <div class="cl-dialog radio-share-dialog" role="dialog" aria-modal="true">
                <div class="rc-head">
                    <h3>${R('radio.share_title', 'Chia sẻ đài Radio')}</h3>
                    <button type="button" class="btn-m3" id="rs-close-btn" title="${R('radio.close', 'Đóng')}"><span class="material-symbols-rounded">close</span></button>
                </div>
                <div style="font-size:0.9rem;opacity:0.8;">${esc(title)}</div>
                <input type="text" class="rs-link-box" id="rs-link-input" readonly value="${esc(streamUrl)}">
                <div class="rs-actions">
                    <button type="button" class="rs-btn tonal" id="rs-copy-btn">
                        <span class="material-symbols-rounded">content_copy</span>
                        <span>${R('radio.copy', 'Sao chép')}</span>
                    </button>
                    <button type="button" class="rs-btn primary" id="rs-os-share-btn">
                        <span class="material-symbols-rounded">share</span>
                        <span>${R('radio.share', 'Chia sẻ')}</span>
                    </button>
                </div>
            </div>
        `;
        ov.classList.add('open');
        const inp = ov.querySelector('#rs-link-input');
        if (inp) { inp.focus(); inp.select(); }
        ov.querySelector('#rs-close-btn').addEventListener('click', closeShareOverlay);
        ov.querySelector('#rs-copy-btn').addEventListener('click', () => {
            if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(streamUrl).then(() => showNotice(R('radio.copied_station', 'Đã sao chép đường dẫn đài'), 'content_copy')).catch(() => {});
            } else if (inp) {
                inp.select();
                try { document.execCommand('copy'); showNotice(R('radio.copied_station', 'Đã sao chép đường dẫn đài'), 'content_copy'); } catch (e) {}
            }
        });
        ov.querySelector('#rs-os-share-btn').addEventListener('click', () => {
            if (navigator.share) {
                navigator.share({ title, text: title, url: streamUrl }).catch(() => {});
            } else {
                showNotice(R('radio.err_share_unsupported', 'Trình duyệt không hỗ trợ cửa sổ chia sẻ hệ điều hành'), 'info');
            }
        });
    }

    // Block seeking while LIVE Radio is active
    const seekElGuard = document.getElementById('seek-slider');
    if (seekElGuard) {
        ['input', 'change', 'mousedown', 'touchstart'].forEach(evt => {
            seekElGuard.addEventListener(evt, (e) => {
                if (!window.__radioActive) return;
                e.preventDefault();
                e.stopImmediatePropagation();
                seekElGuard.value = 0;
            }, true);
        });
    }

    // --- Radio Station Info Modal ---
    let infoOverlay = null;
    function ensureInfoOverlay() {
        if (infoOverlay) return infoOverlay;
        infoOverlay = document.createElement('div');
        infoOverlay.id = 'radio-info-overlay';
        infoOverlay.className = 'cl-overlay';
        infoOverlay.addEventListener('click', (e) => {
            if (e.target === infoOverlay) closeRadioInfoModal();
        });
        document.body.appendChild(infoOverlay);
        return infoOverlay;
    }

    function openRadioInfoModal() {
        const st = state.currentStation;
        if (!st) return;
        const ov = ensureInfoOverlay();
        const streamUrl = pickStreamUrl(st);
        const tech = [
            st.codec && st.codec !== 'UNKNOWN' ? st.codec : '',
            st.bitrate && Number(st.bitrate) > 0 ? st.bitrate + ' kbps' : ''
        ].filter(Boolean).join(' · ') || R('radio.unknown', 'Không rõ');
        const tags = st.tags ? String(st.tags).split(',').map(s => s.trim()).filter(Boolean).slice(0, 6).join(', ') : R('radio.unknown', 'Không rõ');
        const fav = isFav(st);
        const safeHome = st.homepage && /^https?:\/\//i.test(st.homepage) ? st.homepage : '';

        ov.innerHTML = `
            <div class="cl-dialog radio-info-dialog" role="dialog" aria-modal="true">
                <div class="rc-sheet-handle"></div>
                <div class="rc-head">
                    <h3>${R('radio.info_title', 'Thông tin đài Radio')}</h3>
                    <button type="button" class="btn-m3" id="ri-close-btn" title="${R('radio.close', 'Đóng')}"><span class="material-symbols-rounded">close</span></button>
                </div>
                <div class="ri-hero">
                    <div class="ri-art">${renderStationArtSafe(st)}</div>
                    <div class="ri-title-wrap">
                        <h4 class="ri-name">${esc(st.name || 'Radio')}</h4>
                        <span class="ri-live-pill">LIVE</span>
                    </div>
                </div>
                <div class="ri-rows">
                    <div class="ri-row"><span class="ri-label">${R('radio.status', 'Trạng thái')}</span><span class="ri-value">${state.isPlaying ? R('radio.live_now', 'Đang phát trực tiếp') : R('radio.paused', 'Tạm dừng')}</span></div>
                    <div class="ri-row"><span class="ri-label">${R('radio.country', 'Quốc gia')}</span><span class="ri-value">${esc(st.country || R('radio.unknown', 'Không rõ'))}${st.countrycode ? ` (${esc(String(st.countrycode).toUpperCase())})` : ''}</span></div>
                    <div class="ri-row"><span class="ri-label">${R('radio.genres', 'Thể loại')}</span><span class="ri-value">${esc(tags)}</span></div>
                    <div class="ri-row"><span class="ri-label">${R('radio.quality', 'Chất lượng')}</span><span class="ri-value">${esc(tech)}</span></div>
                    ${st.votes ? `<div class="ri-row"><span class="ri-label">${R('radio.votes', 'Bình chọn')}</span><span class="ri-value">${Number(st.votes).toLocaleString(document.documentElement.lang || 'vi')}</span></div>` : ''}
                    ${st.clickcount ? `<div class="ri-row"><span class="ri-label">${R('radio.clicks', 'Lượt nghe')}</span><span class="ri-value">${Number(st.clickcount).toLocaleString(document.documentElement.lang || 'vi')}</span></div>` : ''}
                    <div class="ri-row"><span class="ri-label">Stream URL</span><span class="ri-value">${esc(streamUrl || R('radio.none', 'Không có'))}</span></div>
                </div>
                <div class="ri-actions">
                    <button type="button" class="ri-act-btn" id="ri-fav-btn">
                        <span class="material-symbols-rounded" style="font-variation-settings:'FILL' ${fav ? 1 : 0}">${fav ? 'favorite' : 'favorite'}</span>
                        <span>${fav ? R('radio.unfav', 'Bỏ yêu thích') : R('radio.fav', 'Yêu thích')}</span>
                    </button>
                    <button type="button" class="ri-act-btn" id="ri-copy-btn">
                        <span class="material-symbols-rounded">content_copy</span>
                        <span>${R('radio.copy_link', 'Sao chép link')}</span>
                    </button>
                    ${safeHome ? `<a class="ri-act-btn" href="${esc(safeHome)}" target="_blank" rel="noopener"><span class="material-symbols-rounded">open_in_new</span><span>${R('radio.homepage', 'Trang chủ')}</span></a>` : ''}
                </div>
            </div>
        `;
        ov.classList.add('open');
        ov.querySelector('#ri-close-btn').addEventListener('click', closeRadioInfoModal);
        ov.querySelector('#ri-fav-btn').addEventListener('click', () => {
            toggleFav(st);
            openRadioInfoModal();
        });
        ov.querySelector('#ri-copy-btn').addEventListener('click', () => {
            if (streamUrl && navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(streamUrl).then(() => showNotice(R('radio.copied_stream', 'Đã sao chép đường dẫn stream'), 'content_copy')).catch(() => {});
            }
        });
    }

    function closeRadioInfoModal() {
        if (infoOverlay) infoOverlay.classList.remove('open');
    }

    // Keep volume synced
    const volSlider = document.getElementById('volume-slider');
    if (volSlider) {
        volSlider.addEventListener('input', (e) => {
            radioAudio.volume = Math.max(0, Math.min(1, Number(e.target.value) / 100));
        });
    }
    const muteBtn = document.getElementById('mute-btn');
    if (muteBtn) {
        muteBtn.addEventListener('click', () => {
            setTimeout(() => {
                if (volSlider) radioAudio.volume = Math.max(0, Math.min(1, Number(volSlider.value) / 100));
            }, 0);
        });
    }

    // --- Country picker modal / bottom sheet ---
    let countryOverlay = null;
    function ensureCountryOverlay() {
        if (countryOverlay) return countryOverlay;
        countryOverlay = document.createElement('div');
        countryOverlay.id = 'radio-country-overlay';
        countryOverlay.className = 'cl-overlay';
        countryOverlay.innerHTML = `
            <div class="cl-dialog radio-country-dialog" role="dialog" aria-modal="true">
                <div class="rc-sheet-handle"></div>
                <div class="rc-head">
                    <h3>${R('radio.pick_country', 'Chọn quốc gia')}</h3>
                    <button type="button" class="btn-m3" id="rc-close-btn" title="${R('radio.close', 'Đóng')}"><span class="material-symbols-rounded">close</span></button>
                </div>
                <div class="rc-search-box">
                    <div class="radio-search-wrap" style="max-width:none;">
                        <span class="material-symbols-rounded">search</span>
                        <input type="text" class="radio-search-input" id="rc-search-input" placeholder="${R('radio.search_country', 'Tìm kiếm quốc gia')}">
                    </div>
                </div>
                <div class="rc-list" id="rc-country-list"></div>
            </div>
        `;
        document.body.appendChild(countryOverlay);
        countryOverlay.addEventListener('click', (e) => {
            if (e.target === countryOverlay) closeCountryPicker();
        });
        countryOverlay.querySelector('#rc-close-btn').addEventListener('click', closeCountryPicker);
        const inp = countryOverlay.querySelector('#rc-search-input');
        inp.addEventListener('input', () => renderCountryList(inp.value));
        return countryOverlay;
    }

    function renderCountryList(filterText) {
        if (!countryOverlay) return;
        const list = countryOverlay.querySelector('#rc-country-list');
        if (!state.countriesLoaded) {
            list.innerHTML = '<div class="radio-loading"><m3e-loader style="--md-circular-progress-size:36px;"></m3e-loader></div>';
            return;
        }
        const loc = currentAppLocale();
        const localized = state.countries.map(c => ({
            code: c.code,
            name: countryDisplayName(c.code, c.rawName || c.name),
            rawName: c.rawName || '',
            count: c.count
        })).sort((a, b) => a.name.localeCompare(b.name, loc));
        const q = String(filterText || '').trim().toLowerCase();
        const rows = q
            ? localized.filter(c =>
                c.name.toLowerCase().includes(q) ||
                c.rawName.toLowerCase().includes(q) ||
                c.code.toLowerCase().includes(q))
            : localized;
        if (!rows.length) {
            list.innerHTML = '<div class="radio-empty">' + R('radio.no_country', 'Không tìm thấy quốc gia phù hợp.') + '</div>';
            return;
        }
        list.innerHTML = rows.map(c => `
            <button type="button" class="rc-item${c.code === state.countryCode ? ' active' : ''}" data-cc="${esc(c.code)}" data-name="${esc(c.name)}">
                <span class="rc-item-name">${esc(c.name)}</span>
                <span class="rc-item-count">${R('radio.count_stations', '{n} đài').replace('{n}', c.count)}</span>
            </button>
        `).join('');
        list.querySelectorAll('.rc-item').forEach(btn => {
            btn.addEventListener('click', () => {
                state.countryCode = btn.dataset.cc;
                state.countryName = btn.dataset.name;
                localStorage.setItem(LS_COUNTRY, state.countryCode);
                localStorage.setItem(LS_COUNTRY_NAME, state.countryName);
                closeCountryPicker();
                loadPopularOnly();
            });
        });
    }

    async function openCountryPicker() {
        const ov = ensureCountryOverlay();
        ov.classList.add('open');
        const inp = ov.querySelector('#rc-search-input');
        inp.value = '';
        renderCountryList('');
        await ensureCountries();
        renderCountryList(inp.value);
    }

    function closeCountryPicker() {
        if (countryOverlay) countryOverlay.classList.remove('open');
    }

    // --- DOM Rendering (shared template for both PC and Android containers) ---
    function stationArtHtml(st, imgCls) {
        const fav = (st.favicon || '').trim();
        const ok = fav && !(isHttpsPage && fav.startsWith('http://'));
        return ok
            ? `<img src="${esc(fav)}" alt="" loading="lazy" referrerpolicy="no-referrer" class="${imgCls || ''}" onerror="this.remove();">`
            + `<span class="material-symbols-rounded" style="position:relative;">radio</span>`
            : `<span class="material-symbols-rounded">radio</span>`;
    }

    function renderStationArtSafe(st) {
        const fav = (st.favicon || '').trim();
        const ok = fav && !(isHttpsPage && fav.startsWith('http://'));
        if (!ok) return '<span class="material-symbols-rounded">radio</span>';
        return `<img src="${esc(fav)}" alt="" loading="lazy" referrerpolicy="no-referrer" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;background:var(--md-sys-color-secondary-container);" onerror="this.remove();"><span class="material-symbols-rounded">radio</span>`;
    }

    function buildStationRow(st, idx, listKey) {
        const playing = window.__radioActive && state.currentStation && stationId(state.currentStation) === stationId(st);
        const fav = isFav(st);
        return `
            <div class="radio-card${playing ? ' playing' : ''}" data-list="${listKey}" data-idx="${idx}" role="button" tabindex="0">
                <div class="radio-card-art">${renderStationArtSafe(st)}</div>
                <div class="radio-card-info">
                    <div class="radio-card-title">${esc(st.name || 'Radio')}</div>
                    <div class="radio-card-sub">${esc(formatSubtitle(st))}</div>
                </div>
                <div class="radio-card-actions">
                    <button type="button" class="radio-icon-btn${fav ? ' fav-on' : ''}" data-act="fav" title="${R('radio.fav', 'Yêu thích')}">
                        <span class="material-symbols-rounded">favorite</span>
                    </button>
                    <button type="button" class="radio-icon-btn" data-act="copy" title="${R('radio.copy_stream', 'Sao chép link stream')}">
                        <span class="material-symbols-rounded">content_copy</span>
                    </button>
                </div>
            </div>
        `;
    }

    function buildRadioHtml() {
        const recentHtml = state.recent.length
            ? `<div class="radio-section">
                <div class="radio-sec-head"><h3 class="radio-sec-title">${R('radio.recent', 'Phát gần đây')}</h3></div>
                <div class="radio-recent-row">
                    ${state.recent.map((st, i) => {
                        const playing = window.__radioActive && state.currentStation && stationId(state.currentStation) === stationId(st);
                        return `<button type="button" class="radio-recent-card${playing ? ' playing' : ''}" data-list="recent" data-idx="${i}">
                            <div class="radio-recent-art">${renderStationArtSafe(st)}</div>
                            <span class="radio-recent-name">${esc(st.name)}</span>
                        </button>`;
                    }).join('')}
                </div>
            </div>`
            : '';

        const genresHtml = `
            <div class="radio-section">
                <div class="radio-sec-head"><h3 class="radio-sec-title">${R('radio.genres', 'Thể loại')}</h3></div>
                <div class="radio-genres-row">
                    ${GENRES.map(g => `<button type="button" class="radio-genre-chip${state.selectedGenre === g.tag ? ' active' : ''}" data-tag="${esc(g.tag)}">${esc(g.label)}</button>`).join('')}
                </div>
            </div>
        `;

        const filtering = !!(state.searchQuery.trim() || state.selectedGenre);
        let bodyHtml = '';
        if (filtering) {
            if (state.loadingSearch) {
                bodyHtml = '<div class="radio-loading"><m3e-loader style="--md-circular-progress-size:40px;"></m3e-loader></div>';
            } else if (!state.searchStations.length) {
                bodyHtml = '<div class="radio-empty">' + R('radio.no_station', 'Không tìm thấy đài Radio nào phù hợp.') + '</div>';
            } else {
                const label = state.selectedGenre
                    ? R('radio.genre_results', 'Kết quả thể loại {g}').replace('{g}', GENRES.find(g => g.tag === state.selectedGenre)?.label || state.selectedGenre)
                    : R('radio.search_results', 'Kết quả tìm kiếm');
                bodyHtml = `<div class="radio-section">
                    <div class="radio-sec-head"><h3 class="radio-sec-title">${esc(label)}</h3></div>
                    <div class="radio-list">${state.searchStations.map((st, i) => buildStationRow(st, i, 'search')).join('')}</div>
                </div>`;
            }
        } else if (state.loadingMain && !state.loadedOnce) {
            bodyHtml = '<div class="radio-loading"><m3e-loader style="--md-circular-progress-size:44px;"></m3e-loader></div>';
        } else if (state.errorMsg && !state.loadedOnce) {
            bodyHtml = `<div class="radio-empty">${esc(state.errorMsg)} <button type="button" class="radio-text-btn" data-act="retry" style="margin-left:0;">${R('radio.retry', 'Thử lại')}</button></div>`;
        } else {
            const favsHtml = state.favs.length
                ? `<div class="radio-section">
                    <div class="radio-sec-head"><h3 class="radio-sec-title">${R('radio.fav', 'Yêu thích')}</h3></div>
                    <div class="radio-list">${state.favs.map((st, i) => buildStationRow(st, i, 'favs')).join('')}</div>
                </div>`
                : '';

            const popShow = state.popularExpanded ? state.popularStations : state.popularStations.slice(0, 8);
            const popHtml = `<div class="radio-section">
                <div class="radio-sec-head">
                    <h3 class="radio-sec-title">${R('radio.popular_in', 'Phổ biến tại {c}').replace('{c}', esc(countryDisplayName(state.countryCode, state.countryName)))}</h3>
                    <button type="button" class="radio-country-pill" data-act="country">
                        <span class="material-symbols-rounded">public</span>
                        <span>${esc(state.countryCode)}</span>
                    </button>
                </div>
                ${popShow.length
                    ? `<div class="radio-list">${popShow.map((st, i) => buildStationRow(st, i, 'popular')).join('')}</div>`
                    : `<div class="radio-empty">${R('radio.none_country', 'Chưa có đài phù hợp cho quốc gia này.')}</div>`}
                ${state.popularStations.length > 8
                    ? `<button type="button" class="radio-text-btn" data-act="toggle-pop">${state.popularExpanded ? R('radio.collapse', 'Thu gọn') : R('radio.more', 'Xem thêm')}</button>`
                    : ''}
            </div>`;

            const trendShow = state.trendingExpanded ? state.trendingStations : state.trendingStations.slice(0, 8);
            const trendHtml = `<div class="radio-section">
                <div class="radio-sec-head"><h3 class="radio-sec-title">${R('radio.trending', 'Thịnh hành hiện nay')}</h3></div>
                <div class="radio-list">${trendShow.map((st, i) => buildStationRow(st, i, 'trending')).join('')}</div>
                ${state.trendingStations.length > 8
                    ? `<button type="button" class="radio-text-btn" data-act="toggle-trend">${state.trendingExpanded ? R('radio.collapse', 'Thu gọn') : R('radio.more', 'Xem thêm')}</button>`
                    : ''}
            </div>`;

            const topShow = state.topExpanded ? state.topStations : state.topStations.slice(0, 8);
            const topHtml = `<div class="radio-section">
                <div class="radio-sec-head"><h3 class="radio-sec-title">${R('radio.top', 'Nghe nhiều nhất')}</h3></div>
                <div class="radio-list">${topShow.map((st, i) => buildStationRow(st, i, 'top')).join('')}</div>
                <button type="button" class="radio-text-btn" data-act="more-top">${R('radio.more', 'Xem thêm')}</button>
            </div>`;

            bodyHtml = favsHtml + popHtml + trendHtml + topHtml;
        }

        return `
            <div class="radio-header">
                <h2 class="radio-title">${R('radio.title', 'Radio')}</h2>
                <p class="radio-subtitle">${R('radio.subtitle', 'Các đài trực tiếp từ khắp thế giới')}</p>
            </div>
            <div class="radio-search-wrap">
                <span class="material-symbols-rounded">search</span>
                <input type="text" class="radio-search-input" data-role="radio-search" placeholder="${R('radio.search', 'Tìm kiếm đài')}" value="${esc(state.searchQuery)}">
                <button type="button" class="radio-search-clear${state.searchQuery ? ' show' : ''}" data-act="clear-search" title="${R('radio.clear_search', 'Xóa tìm kiếm')}">
                    <span class="material-symbols-rounded" style="font-size:18px;">close</span>
                </button>
            </div>
            ${recentHtml}
            ${genresHtml}
            ${bodyHtml}
            <div class="radio-credit">
                ${R('radio.credit', 'Danh mục đài do {link} cung cấp, một dự án cộng đồng miễn phí.').replace('{link}', '<a href="https://www.radio-browser.info/" target="_blank" rel="noopener">Radio Browser (radio-browser.info)</a>')}
            </div>
        `;
    }

    function getListByKey(key) {
        if (key === 'recent') return state.recent;
        if (key === 'favs') return state.favs;
        if (key === 'popular') return state.popularStations;
        if (key === 'trending') return state.trendingStations;
        if (key === 'top') return state.topStations;
        if (key === 'search') return state.searchStations;
        return [];
    }

    let searchTimer = 0;
    function bindRadioContainer(root) {
        if (!root) return;
        const searchInp = root.querySelector('[data-role="radio-search"]');
        if (searchInp) {
            searchInp.addEventListener('input', () => {
                state.searchQuery = searchInp.value;
                const clr = root.querySelector('[data-act="clear-search"]');
                if (clr) clr.classList.toggle('show', !!state.searchQuery);
                clearTimeout(searchTimer);
                searchTimer = setTimeout(runSearchOrGenre, 350);
            });
        }
        const clearBtn = root.querySelector('[data-act="clear-search"]');
        if (clearBtn) {
            clearBtn.addEventListener('click', () => {
                state.searchQuery = '';
                runSearchOrGenre();
            });
        }
        root.querySelectorAll('.radio-genre-chip').forEach(chip => {
            chip.addEventListener('click', () => {
                const tag = chip.dataset.tag || '';
                state.selectedGenre = state.selectedGenre === tag ? '' : tag;
                runSearchOrGenre();
            });
        });
        const countryBtn = root.querySelector('[data-act="country"]');
        if (countryBtn) countryBtn.addEventListener('click', openCountryPicker);
        const retryBtn = root.querySelector('[data-act="retry"]');
        if (retryBtn) retryBtn.addEventListener('click', loadMainSections);
        const togglePop = root.querySelector('[data-act="toggle-pop"]');
        if (togglePop) togglePop.addEventListener('click', () => { state.popularExpanded = !state.popularExpanded; renderAll(); });
        const toggleTrend = root.querySelector('[data-act="toggle-trend"]');
        if (toggleTrend) toggleTrend.addEventListener('click', () => { state.trendingExpanded = !state.trendingExpanded; renderAll(); });
        const moreTop = root.querySelector('[data-act="more-top"]');
        if (moreTop) moreTop.addEventListener('click', loadMoreTop);

        root.querySelectorAll('[data-list][data-idx]').forEach(el => {
            el.addEventListener('click', (e) => {
                const actBtn = e.target.closest('[data-act]');
                const list = getListByKey(el.dataset.list);
                const st = list[Number(el.dataset.idx)];
                if (!st) return;
                if (actBtn) {
                    e.stopPropagation();
                    if (actBtn.dataset.act === 'fav') {
                        toggleFav(st);
                    } else if (actBtn.dataset.act === 'copy') {
                        const u = pickStreamUrl(st);
                        if (u && navigator.clipboard && navigator.clipboard.writeText) {
                            navigator.clipboard.writeText(u).then(() => showNotice(R('radio.copied_stream', 'Đã sao chép đường dẫn stream'), 'content_copy')).catch(() => {});
                        }
                    }
                    return;
                }
                playStation(st, list);
            });
        });
    }

    function renderInto(host) {
        if (!host) return;
        const activeInp = host.querySelector('[data-role="radio-search"]');
        const keepFocus = activeInp && document.activeElement === activeInp;
        const selStart = keepFocus ? activeInp.selectionStart : 0;
        const prevScroll = host.firstElementChild ? host.firstElementChild.scrollTop : 0;
        host.innerHTML = `<div class="radio-root">${buildRadioHtml()}</div>`;
        bindRadioContainer(host.firstElementChild);
        if (host.firstElementChild) host.firstElementChild.scrollTop = prevScroll;
        if (keepFocus) {
            const ni = host.querySelector('[data-role="radio-search"]');
            if (ni) {
                ni.focus();
                try { ni.setSelectionRange(selStart, selStart); } catch (e) {}
            }
        }
    }

    const pcView = document.getElementById('pc-radio-view');
    const mobilePane = document.getElementById('m-pane-radio');

    function renderAll() {
        const isPcOpen = document.body.classList.contains('pc-radio-open');
        const isMobOpen = mobilePane && mobilePane.classList.contains('active');
        if (isPcOpen && pcView) renderInto(pcView);
        if (isMobOpen && mobilePane) renderInto(mobilePane);
    }

    function ensureLoaded() {
        if (!state.loadedOnce && !state.loadingMain) loadMainSections();
        else renderAll();
    }

    // --- PC top-bar mode switch (Tab 1: Media, Tab 2: Radio) ---
    let wasLocalPlayingBeforeRadio = false;
    const pcTabs = document.getElementById('pc-mode-tabs');
    if (pcTabs) {
        pcTabs.querySelectorAll('.pc-mode-tab').forEach(btn => {
            btn.addEventListener('click', () => {
                const mode = btn.dataset.mode;
                const openRadio = mode === 'radio';
                const wasRadioOpen = document.body.classList.contains('pc-radio-open');

                pcTabs.querySelectorAll('.pc-mode-tab').forEach(b => {
                    const on = b === btn;
                    b.classList.toggle('active', on);
                    b.setAttribute('aria-selected', on ? 'true' : 'false');
                });

                if (!wasRadioOpen && openRadio) {
                    // Media -> Radio: remember if local music was playing, then auto-pause it
                    wasLocalPlayingBeforeRadio = !!(localAudio && !localAudio.paused && !localAudio.ended);
                    if (wasLocalPlayingBeforeRadio) {
                        try { localAudio.pause(); } catch (e) {}
                    }
                    document.body.classList.add('pc-radio-open');
                    ensureLoaded();
                } else if (wasRadioOpen && !openRadio) {
                    // Radio -> Media: stop Radio if active, restore local UI/cover, then resume local music if it was playing before
                    if (window.__radioActive) stopRadioMode(false);
                    document.body.classList.remove('pc-radio-open');
                    restoreLocalTrackUI();
                    if (localAudio && wasLocalPlayingBeforeRadio) {
                        wasLocalPlayingBeforeRadio = false;
                        localAudio.play().catch(() => {});
                    } else {
                        wasLocalPlayingBeforeRadio = false;
                    }
                }
            });
        });
    }

    // --- Android #m-lib-tabs integration (next to Playlists tab) ---
    const mLibTabs = document.getElementById('m-lib-tabs');
    if (mLibTabs && mobilePane) {
        const radioTab = mLibTabs.querySelector('.m-lib-tab[data-mlib="radio"]');
        if (radioTab) {
            const activateRadioPane = () => {
                mLibTabs.querySelectorAll('.m-lib-tab').forEach(t => t.classList.toggle('active', t === radioTab));
                document.querySelectorAll('#m-library-home .m-lib-pane').forEach(p => {
                    p.classList.toggle('active', p === mobilePane);
                });
                ensureLoaded();
            };
            mLibTabs.addEventListener('click', (e) => {
                const btn = e.target.closest('.m-lib-tab');
                if (!btn) return;
                const isRadio = btn.dataset.mlib === 'radio';
                if (isRadio) {
                    activateRadioPane();
                } else {
                    mobilePane.classList.remove('active');
                }
            });
            // Load immediately if Radio is activated programmatically (e.g. restored on startup by 12-ui-restore.js)
            const paneObs = new MutationObserver(() => {
                if (mobilePane.classList.contains('active')) ensureLoaded();
            });
            paneObs.observe(mobilePane, { attributes: true, attributeFilter: ['class'] });
            if (mobilePane.classList.contains('active') || radioTab.classList.contains('active')) {
                activateRadioPane();
            }
        }
    }
    window.__radioPip = {
        getState: () => {
            const st = state.currentStation;
            const fav = st && st.favicon ? String(st.favicon).trim() : '';
            const safeFav = fav && !(isHttpsPage && fav.startsWith('http://')) ? fav : '';
            return {
                active: !!window.__radioActive,
                station: st,
                isPlaying: !!state.isPlaying,
                list: Array.isArray(state.activeList) ? state.activeList : [],
                currentIdx: state.currentIdx,
                faviconUrl: safeFav,
                formatSubtitle: formatSubtitle
            };
        },
        playAt: (idx) => {
            const st = state.activeList[idx];
            if (st) playStation(st, state.activeList);
        },
        pause: () => {
            if (!window.__radioActive) return false;
            try { plainAudio.pause(); vizAudio.pause(); } catch (e) {}
            state.isPlaying = false;
            setRadioLoading(false);
            syncPlayerBarForRadio();
            renderAll();
            return true;
        }
    };

    // --- PC Media Control Fullscreen button (mirrors #fullscreen-btn) ---
    const pcFsBtn = document.getElementById('pc-fullscreen-btn');
    const origFsBtn = document.getElementById('fullscreen-btn');
    if (pcFsBtn && origFsBtn) {
        const syncPcFsIcon = () => {
            const ic = pcFsBtn.querySelector('.material-symbols-rounded');
            if (ic) ic.textContent = document.fullscreenElement ? 'fullscreen_exit' : 'fullscreen';
        };
        pcFsBtn.addEventListener('click', () => {
            origFsBtn.click();
        });
        document.addEventListener('fullscreenchange', syncPcFsIcon);
        syncPcFsIcon();
    }
})();
