// --- KẾT NỐI VỚI GEMINI (MCP + OAUTH CONNECTOR, CHỈ ANDROID APP) ---
(function () {
    const tr = (k, f, vars) => {
        let s = f;
        try { if (window.__tr) s = window.__tr(k) || f; } catch (e) {}
        if (vars && typeof vars === 'object') {
            Object.keys(vars).forEach(vk => { s = s.replaceAll('{' + vk + '}', String(vars[vk])); });
        }
        return s;
    };
    const AB = () => window.AndroidBridge;
    const FIXED_WORKER_URL = 'https://music-player-mcp.phongvn406.workers.dev';

    let secretVisible = false;
    let currentCfg = {
        enabled: false,
        workerUrl: FIXED_WORKER_URL,
        clientId: '',
        clientSecret: ''
    };
    let currentStatus = 'disabled';

    function genRandomHex(bytes) {
        const arr = new Uint8Array(bytes);
        if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(arr);
        else for (let i = 0; i < bytes; i++) arr[i] = Math.floor(Math.random() * 256);
        return Array.from(arr, b => b.toString(16).padStart(2, '0')).join('');
    }

    function normalizeWorkerUrl(u) {
        let s = String(u || '').trim().replace(/\/+$/, '');
        if (!s) return '';
        if (!/^https:\/\//i.test(s)) return '';
        try {
            const parsed = new URL(s);
            return parsed.origin;
        } catch (e) { return ''; }
    }

    function loadConfig() {
        const ab = AB();
        if (ab && typeof ab.geminiMcpGetConfig === 'function') {
            try {
                const raw = ab.geminiMcpGetConfig();
                if (raw) {
                    const obj = JSON.parse(raw);
                    currentCfg = {
                        enabled: !!obj.enabled,
                        workerUrl: FIXED_WORKER_URL,
                        clientId: String(obj.clientId || ''),
                        clientSecret: String(obj.clientSecret || '')
                    };
                    return;
                }
            } catch (e) {}
        }
        try {
            const saved = JSON.parse(localStorage.getItem('gemini_mcp_cfg_v1') || 'null');
            if (saved && typeof saved === 'object') {
                currentCfg = {
                    enabled: !!saved.enabled,
                    workerUrl: FIXED_WORKER_URL,
                    clientId: String(saved.clientId || ''),
                    clientSecret: String(saved.clientSecret || '')
                };
            }
        } catch (e) {}
        if (!currentCfg.clientId) currentCfg.clientId = 'mp_' + genRandomHex(8);
        if (!currentCfg.clientSecret) currentCfg.clientSecret = 'mps_' + genRandomHex(24);
    }

    function saveConfigToNative(cfg) {
        try { localStorage.setItem('gemini_mcp_cfg_v1', JSON.stringify(cfg)); } catch (e) {}
        const ab = AB();
        if (ab && typeof ab.geminiMcpSaveConfig === 'function') {
            try { ab.geminiMcpSaveConfig(JSON.stringify(cfg)); } catch (e) {}
        }
    }

    function maskSecret(s) {
        if (!s) return '—';
        if (secretVisible) return s;
        return '•'.repeat(Math.min(28, Math.max(12, s.length)));
    }

    function renderStatus(status, detail) {
        currentStatus = status || (currentCfg.enabled ? 'disconnected' : 'disabled');
        const pill = document.getElementById('gem-status-pill');
        const txt = document.getElementById('gem-status-text');
        if (!pill || !txt) return;
        pill.classList.remove('is-connected', 'is-connecting', 'is-error');
        let label = tr('gemini.status_disabled', 'Đang tắt');
        if (!currentCfg.enabled) {
            label = tr('gemini.status_disabled', 'Đang tắt');
        } else if (currentStatus === 'connected') {
            pill.classList.add('is-connected');
            label = tr('gemini.status_connected', 'Đã kết nối');
        } else if (currentStatus === 'connecting') {
            pill.classList.add('is-connecting');
            label = tr('gemini.status_connecting', 'Đang kết nối...');
        } else if (currentStatus === 'error') {
            pill.classList.add('is-error');
            label = detail ? (tr('gemini.status_disconnected', 'Chưa kết nối') + ' (' + detail + ')') : tr('gemini.status_disconnected', 'Chưa kết nối');
        } else {
            label = tr('gemini.status_disconnected', 'Chưa kết nối');
        }
        txt.textContent = label;
    }

    function renderEndpoints() {
        const base = FIXED_WORKER_URL;
        const mcpEl = document.getElementById('gem-ep-mcp');
        const authEl = document.getElementById('gem-ep-auth');
        const tokenEl = document.getElementById('gem-ep-token');
        if (mcpEl) mcpEl.textContent = base + '/mcp';
        if (authEl) authEl.textContent = base + '/oauth/authorize';
        if (tokenEl) tokenEl.textContent = base + '/oauth/token';
    }

    function renderUI() {
        const sw = document.getElementById('gem-enable-switch');
        const idEl = document.getElementById('gem-client-id');
        const secEl = document.getElementById('gem-client-secret');
        const togBtn = document.getElementById('gem-toggle-secret');
        const togIco = document.getElementById('gem-toggle-secret-ico');

        if (sw) sw.selected = !!currentCfg.enabled;
        if (idEl) idEl.textContent = currentCfg.clientId || '—';
        if (secEl) secEl.textContent = maskSecret(currentCfg.clientSecret);
        if (togIco) togIco.textContent = secretVisible ? 'visibility_off' : 'visibility';
        if (togBtn) togBtn.title = secretVisible ? tr('gemini.hide_secret', 'Ẩn khoá') : tr('gemini.show_secret', 'Hiện khoá');
        renderEndpoints();

        const ab = AB();
        if (ab && typeof ab.geminiMcpGetStatus === 'function') {
            try { renderStatus(ab.geminiMcpGetStatus()); } catch (e) { renderStatus(currentStatus); }
        } else {
            renderStatus(currentStatus);
        }
    }

    async function copyText(val, label) {
        if (!val || val === '—') return;
        try {
            await navigator.clipboard.writeText(val);
            if (typeof showToast === 'function') showToast(tr('gemini.copied', 'Đã sao chép {label}', { label }), 'content_copy', 2200);
            try { AB()?.haptic?.('confirm'); } catch (e) {}
        } catch (e) {
            const ta = document.createElement('textarea');
            ta.value = val;
            ta.style.cssText = 'position:fixed;left:-9999px;opacity:0;';
            document.body.appendChild(ta);
            ta.select();
            try { document.execCommand('copy'); } catch (ex) {}
            ta.remove();
            if (typeof showToast === 'function') showToast(tr('gemini.copied', 'Đã sao chép {label}', { label }), 'content_copy', 2200);
        }
    }

    async function syncCredsToWorker(workerUrl, clientId, clientSecret, silent) {
        const base = FIXED_WORKER_URL;
        if (!clientId || !clientSecret) return;
        try {
            const res = await fetch(base + '/api/register', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ clientId, clientSecret })
            });
            if (!res.ok) throw new Error('HTTP ' + res.status);
            if (!silent && typeof showToast === 'function') showToast(tr('gemini.sync_ok', 'Đã đồng bộ thông tin kết nối với máy chủ'), 'cloud_done', 2200);
        } catch (e) {
            if (!silent && typeof showToast === 'function') showToast(tr('gemini.sync_fail', 'Không đồng bộ được thông tin kết nối: {err}', { err: e.message || e }), 'warning', 3200);
        }
    }

    function initSettingsUI() {
        if (!window.IS_ANDROID_APP) return;
        loadConfig();
        renderUI();
        if (currentCfg.clientId && currentCfg.clientSecret) {
            syncCredsToWorker(FIXED_WORKER_URL, currentCfg.clientId, currentCfg.clientSecret, true);
        }

        const sw = document.getElementById('gem-enable-switch');
        const reconnBtn = document.getElementById('gem-reconnect-btn');
        const copyIdBtn = document.getElementById('gem-copy-id');
        const copySecBtn = document.getElementById('gem-copy-secret');
        const togSecBtn = document.getElementById('gem-toggle-secret');
        const regenBtn = document.getElementById('gem-regen-btn');

        document.getElementById('gem-howto-btn')?.addEventListener('click', () => {
            if (typeof window.__openGuideTopic === 'function') window.__openGuideTopic('gemini_connect');
        });

        sw?.addEventListener('change', async () => {
            currentCfg.enabled = !!sw.selected;
            currentCfg.workerUrl = FIXED_WORKER_URL;
            saveConfigToNative(currentCfg);
            renderUI();
            if (currentCfg.enabled) {
                await syncCredsToWorker(FIXED_WORKER_URL, currentCfg.clientId, currentCfg.clientSecret);
                try { AB()?.geminiMcpReconnect?.(); } catch (e) {}
            }
        });

        reconnBtn?.addEventListener('click', async () => {
            renderStatus('connecting');
            await syncCredsToWorker(FIXED_WORKER_URL, currentCfg.clientId, currentCfg.clientSecret);
            try { AB()?.geminiMcpReconnect?.(); } catch (e) {}
        });

        copyIdBtn?.addEventListener('click', () => copyText(currentCfg.clientId, tr('gemini.client_id', 'Tên máy khách')));
        copySecBtn?.addEventListener('click', () => copyText(currentCfg.clientSecret, tr('gemini.client_secret', 'Khoá OAuth máy khách')));

        togSecBtn?.addEventListener('click', () => {
            secretVisible = !secretVisible;
            renderUI();
        });

        document.querySelectorAll('[data-gem-copy-ep]').forEach(btn => {
            btn.addEventListener('click', () => {
                const kind = btn.getAttribute('data-gem-copy-ep');
                const el = document.getElementById('gem-ep-' + kind);
                const lbl = kind === 'mcp' ? tr('gemini.mcp_url', 'MCP URL')
                    : kind === 'auth' ? tr('gemini.auth_url', 'Authorization URL')
                    : tr('gemini.token_url', 'Token URL');
                if (el) copyText(el.textContent, lbl);
            });
        });

        regenBtn?.addEventListener('click', async () => {
            const ok = typeof confirmDialog === 'function'
                ? await confirmDialog(
                    tr('gemini.regen_confirm_body', 'Mã cũ sẽ ngừng hoạt động ngay lập tức. Bạn sẽ cần cập nhật lại Connector trên Gemini hoặc ChatGPT bằng 2 mã mới.'),
                    tr('misc.confirm', 'Xác nhận'),
                    tr('gemini.regen_confirm_title', 'Tạo lại Tên máy khách & Khoá OAuth?')
                )
                : true;
            if (!ok) return;
            const ab = AB();
            if (ab && typeof ab.geminiMcpRegenerateCredentials === 'function') {
                try {
                    const obj = JSON.parse(ab.geminiMcpRegenerateCredentials() || '{}');
                    if (obj.clientId) currentCfg.clientId = obj.clientId;
                    if (obj.clientSecret) currentCfg.clientSecret = obj.clientSecret;
                } catch (e) {}
            } else {
                currentCfg.clientId = 'mp_' + genRandomHex(8);
                currentCfg.clientSecret = 'mps_' + genRandomHex(24);
                saveConfigToNative(currentCfg);
            }
            secretVisible = true;
            renderUI();
            await syncCredsToWorker(FIXED_WORKER_URL, currentCfg.clientId, currentCfg.clientSecret);
            try { AB()?.geminiMcpReconnect?.(); } catch (e) {}
            if (typeof showToast === 'function') showToast(tr('gemini.regen_done', 'Đã tạo bộ mã mới và cập nhật kết nối!'), 'check_circle', 2800);
        });
    }

    window.__onGeminiTabShown = function () {
        loadConfig();
        renderUI();
        if (currentCfg.clientId && currentCfg.clientSecret) {
            syncCredsToWorker(FIXED_WORKER_URL, currentCfg.clientId, currentCfg.clientSecret, true);
        }
    };
    window.__onGeminiMcpStatus = function (status, detail) {
        renderStatus(status, detail);
    };
    window.__onNativeMcpModesSync = function (modes) {
        try {
            if (!modes || typeof modes !== 'object') return;
            if (typeof modes.shuffle === 'boolean') window.__mcpPlayerApi?.setShuffle?.(modes.shuffle);
            if (modes.repeat !== undefined && modes.repeat !== null) window.__mcpPlayerApi?.setRepeat?.(modes.repeat);
            if (modes.cancelSleep) window.__mcpSleepApi?.clear?.();
            else if (Number(modes.sleepMinutes) > 0) window.__mcpSleepApi?.setTime?.(Number(modes.sleepMinutes));
            else if (Number(modes.sleepTracks) > 0) window.__mcpSleepApi?.setTracks?.(Number(modes.sleepTracks));
        } catch (e) {}
    };

    // --- DOM BRIDGE CHO PHƯƠNG ÁN B (NATIVE ANDROID -> WEBVIEW) ---
    function isVisibleEl(el) {
        if (!el || !el.getBoundingClientRect) return false;
        const st = getComputedStyle(el);
        if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity || '1') <= 0.02) return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
    }

    function bestSelector(el) {
        if (!el) return '';
        if (el.id) return '#' + CSS.escape(el.id);
        const tab = el.getAttribute('data-tab');
        if (tab) return '[data-tab="' + tab + '"]';
        const cls = Array.from(el.classList || []).slice(0, 2).join('.');
        return el.tagName.toLowerCase() + (cls ? '.' + cls : '');
    }

    function listVisibleUiElements(limit) {
        const cap = Math.max(10, Math.min(120, Number(limit) || 60));
        const selectors = 'button, a[href], input, textarea, [role="button"], [role="tab"], .st-tab, .st-m-card, .m-lib-item, .m-lib-tab, .playlist-item, md-switch, md-filled-button, md-filled-tonal-button, md-outlined-button, md-text-button';
        const nodes = Array.from(document.querySelectorAll(selectors));
        const out = [];
        for (const el of nodes) {
            if (!isVisibleEl(el)) continue;
            const r = el.getBoundingClientRect();
            if (r.bottom < 0 || r.top > window.innerHeight || r.right < 0 || r.left > window.innerWidth) continue;
            const text = (el.innerText || el.getAttribute('aria-label') || el.getAttribute('title') || el.getAttribute('placeholder') || '').replace(/\s+/g, ' ').trim();
            out.push({
                id: el.id || '',
                selector: bestSelector(el),
                tag: el.tagName.toLowerCase(),
                text: text.slice(0, 80),
                rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]
            });
            if (out.length >= cap) break;
        }
        return out;
    }

    function findTargetElement(args) {
        const sel = args && args.selector ? String(args.selector).trim() : '';
        const id = args && args.id ? String(args.id).trim() : '';
        const text = args && args.text ? String(args.text).trim().toLowerCase() : '';
        if (id) {
            const byId = document.getElementById(id.replace(/^#/, ''));
            if (byId && isVisibleEl(byId)) return byId;
        }
        if (sel) {
            try {
                const list = Array.from(document.querySelectorAll(sel));
                const vis = list.find(isVisibleEl);
                if (vis) return vis;
            } catch (e) {}
        }
        if (text) {
            const candidates = Array.from(document.querySelectorAll('button, [role="button"], .st-tab, .st-m-card, .m-lib-item, .m-lib-tab, .playlist-item, a, md-filled-button, md-filled-tonal-button, md-outlined-button, md-text-button, md-switch'));
            const exact = candidates.find(el => isVisibleEl(el) && ((el.innerText || el.getAttribute('aria-label') || el.getAttribute('title') || '').trim().toLowerCase() === text));
            if (exact) return exact;
            const partial = candidates.find(el => isVisibleEl(el) && ((el.innerText || el.getAttribute('aria-label') || el.getAttribute('title') || '').trim().toLowerCase().includes(text)));
            if (partial) return partial;
        }
        return null;
    }

    function getLibraryPool() {
        if (window.__mobileLibrary && window.__mobileLibrary.length) return window.__mobileLibrary;
        if (typeof playlist !== 'undefined' && Array.isArray(playlist) && playlist.length) return playlist;
        return [];
    }

    async function ensureLibraryPool() {
        let pool = getLibraryPool();
        if (pool.length) return pool;
        const ab = AB();
        if (ab && typeof ab.scanAllDeviceAudio === 'function') {
            try { ab.scanAllDeviceAudio(false); } catch (e) {}
            for (let i = 0; i < 20; i++) {
                await new Promise(r => setTimeout(r, 250));
                pool = getLibraryPool();
                if (pool.length) return pool;
            }
        }
        return pool;
    }

    function normSearch(s) {
        let str = String(s || '').toLowerCase().trim();
        if (typeof removeVietnameseTones === 'function') {
            try { str = removeVietnameseTones(str).toLowerCase(); } catch (e) {}
        }
        return str;
    }

    function trackKeyOf(t) {
        if (!t) return '';
        if (typeof window.__trackKey === 'function') {
            try { return window.__trackKey(t); } catch (e) {}
        }
        return String(t.location || t.nativeLocation || t.name || t.title || '').toLowerCase();
    }

    function serializeTrack(t, idx) {
        if (!t) return null;
        return {
            index: idx,
            key: trackKeyOf(t),
            title: t.title || t.name || '',
            artist: t.artist || '',
            album: t.album || '',
            duration: Number(t.duration) || 0,
            year: t.year || '',
            genre: t.genre || '',
            nativeId: t.nativeId || t.id || ''
        };
    }

    function findTracksByQuery(pool, query) {
        const q = normSearch(query);
        if (!q) return [];
        const exact = [];
        const partial = [];
        for (let i = 0; i < pool.length; i++) {
            const t = pool[i];
            const title = normSearch(t.title || t.name || '');
            const artist = normSearch(t.artist || '');
            const album = normSearch(t.album || '');
            const full = (title + ' ' + artist + ' ' + album).trim();
            if (title === q || full === q) exact.push({ track: t, index: i });
            else if (title.includes(q) || artist.includes(q) || album.includes(q) || full.includes(q)) partial.push({ track: t, index: i });
        }
        return exact.concat(partial);
    }

    function resolveTrackFromArgs(pool, args) {
        if (args && args.key) {
            const k = String(args.key).toLowerCase();
            const idx = pool.findIndex(t => trackKeyOf(t) === k);
            if (idx >= 0) return { track: pool[idx], index: idx };
        }
        if (args && args.query) {
            const m = findTracksByQuery(pool, args.query);
            if (m.length) return m[0];
        }
        if (args && Number.isFinite(Number(args.index))) {
            const i = Math.trunc(Number(args.index));
            if (i >= 0 && i < pool.length) return { track: pool[i], index: i };
        }
        return null;
    }

    function getAppStateSnapshot() {
        const pState = window.__mcpPlayerApi?.getState ? window.__mcpPlayerApi.getState() : null;
        const curIdx = pState ? pState.currentIndex : (typeof currentIndex !== 'undefined' ? currentIndex : -1);
        const cur = (typeof playlist !== 'undefined' && curIdx >= 0 && curIdx < playlist.length) ? playlist[curIdx] : null;
        const a = typeof audio !== 'undefined' ? audio : document.getElementById('audio-element');
        const playing = document.body.classList.contains('is-playing') || (a && !a.paused);
        const rawRepeat = pState ? pState.repeatMode : (typeof repeatMode !== 'undefined' ? repeatMode : 0);
        const repeatStr = Number(rawRepeat) === 2 ? 'one' : (Number(rawRepeat) === 1 ? 'all' : 'off');
        return {
            playing: !!playing,
            track: cur ? {
                title: cur.title || cur.name || '',
                artist: cur.artist || '',
                album: cur.album || '',
                duration: Number(cur.duration) || 0,
                nativeId: cur.nativeId || '',
                index: curIdx,
                queueLength: pState ? pState.playlistLength : (typeof playlist !== 'undefined' ? playlist.length : 0)
            } : null,
            positionMs: a && Number.isFinite(a.currentTime) ? Math.round(a.currentTime * 1000) : 0,
            durationMs: a && Number.isFinite(a.duration) ? Math.round(a.duration * 1000) : 0,
            shuffle: pState ? !!pState.isShuffle : (typeof isShuffle !== 'undefined' ? !!isShuffle : document.getElementById('shuffle-btn')?.classList.contains('active')),
            repeat: repeatStr,
            sleepTimer: window.__mcpSleepApi?.getState ? window.__mcpSleepApi.getState() : null,
            ui: {
                playerExpanded: document.body.classList.contains('m-player-expanded'),
                playlistOpen: document.body.classList.contains('m-playlist-open'),
                lyricsOpen: document.body.classList.contains('lyrics-open'),
                settingsOpen: document.getElementById('settings-overlay')?.classList.contains('open') || false
            }
        };
    }

    // Chuyển bài bằng lệnh Gemini (nhất là lúc tắt màn hình / Repeat One) thỉnh thoảng làm bài mới phát tiếp từ vị trí của bài cũ.
    // Kiểm tra lại ngay sau khi chuyển: nếu native đang ở đúng bài mới nhưng đã quá ~2.5s thì tua về 0:00.
    function guardStartAtZero() {
        const AB = window.AndroidBridge;
        if (!AB || typeof AB.nativeAudioState !== 'function') return;
        const t0 = Date.now();
        const check = () => {
            try {
                if (Date.now() - t0 > 4000) return;
                const tr = (typeof playlist !== 'undefined' && typeof currentIndex === 'number') ? playlist[currentIndex] : null;
                const want = tr && tr.nativeId ? String(tr.nativeId) : '';
                if (!want) return;
                const st = JSON.parse(AB.nativeAudioState() || 'null');
                if (st && st.loaded && String(st.id) === want && (st.pos || 0) > 2500) {
                    if (typeof window.__nativeCmd === 'function') window.__nativeCmd('seek:0');
                    else if (typeof AB.nativeAudioSeek === 'function') AB.nativeAudioSeek(0);
                }
            } catch (e) {}
        };
        [600, 1500, 2600].forEach(ms => setTimeout(check, ms));
    }

    async function withTempRepeatOff(fn) {
        const api = window.__mcpPlayerApi;
        const prevMode = api?.getState ? Number(api.getState().repeatMode) || 0 : 0;
        const prevStr = prevMode === 2 ? 'one' : (prevMode === 1 ? 'all' : 'off');
        const changed = prevMode !== 0 && typeof api?.setRepeat === 'function';
        if (changed) {
            api.setRepeat('off');
            try { window.__syncNativeQueue?.(); } catch (e) {}
        }
        let ok = false;
        try {
            const res = await fn();
            ok = res !== false;
            if (ok) guardStartAtZero();
            return res;
        } finally {
            if (changed) {
                if (ok) {
                    await new Promise(r => setTimeout(r, 150));
                }
                try {
                    api.setRepeat(prevStr);
                    window.__syncNativeQueue?.();
                } catch (e) {}
            }
        }
    }

    async function runUiTool(tool, args) {
        args = args || {};
        switch (tool) {
            case 'get_app_state':
                return { ok: true, state: getAppStateSnapshot() };
            case 'get_library_tracks': {
                const pool = await ensureLibraryPool();
                const q = normSearch(args.query || '');
                const qArtist = normSearch(args.artist || '');
                const qAlbum = normSearch(args.album || '');
                let matched = [];
                for (let i = 0; i < pool.length; i++) {
                    const t = pool[i];
                    const title = normSearch(t.title || t.name || '');
                    const artist = normSearch(t.artist || '');
                    const album = normSearch(t.album || '');
                    if (q && !title.includes(q) && !artist.includes(q) && !album.includes(q)) continue;
                    if (qArtist && !artist.includes(qArtist)) continue;
                    if (qAlbum && !album.includes(qAlbum)) continue;
                    matched.push(serializeTrack(t, i));
                }
                const offset = Math.max(0, Math.trunc(Number(args.offset) || 0));
                const limit = Math.max(1, Math.min(150, Math.trunc(Number(args.limit) || 50)));
                return {
                    ok: true,
                    total: matched.length,
                    offset,
                    limit,
                    tracks: matched.slice(offset, offset + limit)
                };
            }
            case 'get_track_metadata': {
                const pool = await ensureLibraryPool();
                let found = resolveTrackFromArgs(pool, args);
                if (!found) {
                    const pState = window.__mcpPlayerApi?.getState?.();
                    if (pState?.track) found = { track: pState.track, index: pState.currentIndex };
                }
                if (!found || !found.track) return { ok: false, error: 'Track not found' };
                const t = found.track;
                const meta = {
                    index: found.index,
                    key: trackKeyOf(t),
                    title: t.title || t.name || '',
                    artist: t.artist || '',
                    album: t.album || '',
                    albumArtist: t.albumArtist || '',
                    year: t.year || '',
                    genre: t.genre || '',
                    composer: t.composer || '',
                    duration: Number(t.duration) || 0,
                    location: t.location || t.nativeLocation || '',
                    nativeId: t.nativeId || ''
                };
                const nid = t.nativeId || t.id;
                const loc = t.location || t.nativeLocation || '';
                if (nid && (AB()?.readTrackMetadataJsonLoc || AB()?.readTrackMetadataJson)) {
                    try {
                        const raw = (loc && AB()?.readTrackMetadataJsonLoc)
                            ? AB().readTrackMetadataJsonLoc(String(nid), String(loc))
                            : AB().readTrackMetadataJson(String(nid));
                        if (raw) {
                            const j = JSON.parse(raw);
                            if (j.title) meta.title = j.title;
                            if (j.artist) meta.artist = j.artist;
                            if (j.album) meta.album = j.album;
                            if (j.albumArtist) meta.albumArtist = j.albumArtist;
                            if (j.year) meta.year = j.year;
                            if (j.genre) meta.genre = j.genre;
                            if (j.composer) meta.composer = j.composer;
                            if (j.hasPicture !== undefined) meta.hasPicture = !!j.hasPicture;
                            if (args.includeLyrics && j.lyrics) meta.lyrics = j.lyrics;
                        }
                    } catch (e) {}
                }
                return { ok: true, metadata: meta };
            }
            case 'get_library_summary': {
                const pool = await ensureLibraryPool();
                const type = ['artists', 'albums', 'genres', 'all'].includes(args.type) ? args.type : 'all';
                const limit = Math.max(1, Math.min(100, Math.trunc(Number(args.limit) || 20)));
                const tally = (field) => {
                    const m = new Map();
                    pool.forEach(t => {
                        const raw = String(t[field] || '').trim();
                        if (!raw) return;
                        const k = raw.toLowerCase();
                        const e = m.get(k) || { name: raw, trackCount: 0 };
                        e.trackCount++;
                        m.set(k, e);
                    });
                    return Array.from(m.values()).sort((a, b) => b.trackCount - a.trackCount || a.name.localeCompare(b.name)).slice(0, limit);
                };
                const out = { ok: true, totalTracks: pool.length, totalDurationSeconds: Math.round(pool.reduce((a, t) => a + (Number(t.duration) || 0), 0)) };
                if (type === 'artists' || type === 'all') out.artists = tally('artist');
                if (type === 'albums' || type === 'all') out.albums = tally('album');
                if (type === 'genres' || type === 'all') out.genres = tally('genre');
                return out;
            }
            case 'get_lyrics': {
                const pool = await ensureLibraryPool();
                let found = resolveTrackFromArgs(pool, args);
                if (!found) {
                    const pState = window.__mcpPlayerApi?.getState?.();
                    if (pState?.track) found = { track: pState.track, index: pState.currentIndex };
                }
                if (!found || !found.track) return { ok: false, error: 'Track not found' };
                const t = found.track;
                const includeTimestamps = args.includeTimestamps !== false;
                let lines = Array.isArray(t.lyrics) && t.lyrics.length ? t.lyrics.map(l => ({ time: Number(l.time), text: String(l.text || '') })) : [];
                if (!lines.length) {
                    const nid = t.nativeId || t.id;
                    const loc = t.location || t.nativeLocation || '';
                    if (nid && (AB()?.readTrackMetadataJsonLoc || AB()?.readTrackMetadataJson)) {
                        try {
                            const raw = (loc && AB()?.readTrackMetadataJsonLoc)
                                ? AB().readTrackMetadataJsonLoc(String(nid), String(loc))
                                : AB().readTrackMetadataJson(String(nid));
                            const j = raw ? JSON.parse(raw) : null;
                            if (j && j.lyrics) {
                                const rawLines = String(j.lyrics).split(/\r?\n/);
                                const lrcRe = /^\[(\d{1,2}):(\d{2}(?:\.\d{1,3})?)\](.*)$/;
                                const parsed = [];
                                let hasTs = false;
                                for (const rl of rawLines) {
                                    const m = rl.match(lrcRe);
                                    if (m) {
                                        hasTs = true;
                                        parsed.push({ time: parseInt(m[1], 10) * 60 + parseFloat(m[2]), text: m[3].trim() });
                                    } else if (rl.trim()) {
                                        parsed.push({ time: -1, text: rl.trim() });
                                    }
                                }
                                lines = hasTs ? parsed.filter(x => x.time >= 0) : parsed;
                            }
                        } catch (e) {}
                    }
                }
                const synced = lines.length > 0 && lines[0].time >= 0;
                const fmtTs = (sec) => {
                    const s = Math.max(0, Number(sec) || 0);
                    const mm = String(Math.floor(s / 60)).padStart(2, '0');
                    const ss = (s % 60).toFixed(2).padStart(5, '0');
                    return `[${mm}:${ss}]`;
                };
                const lyricsText = lines.map(l => (synced && includeTimestamps && l.time >= 0) ? `${fmtTs(l.time)} ${l.text}` : l.text).join('\n');
                return {
                    ok: true,
                    track: {
                        index: found.index,
                        key: trackKeyOf(t),
                        title: t.title || t.name || '',
                        artist: t.artist || '',
                        album: t.album || ''
                    },
                    hasLyrics: lines.length > 0,
                    synced,
                    lineCount: lines.length,
                    lyrics: lyricsText,
                    lines: lines.slice(0, 300).map(l => (synced && includeTimestamps) ? l : { text: l.text })
                };
            }
            case 'get_queue': {
                if (!window.__mcpPlayerApi?.getQueue) return { ok: false, error: 'Queue API unavailable' };
                const offset = Math.max(0, Math.trunc(Number(args.offset) || 0));
                const limit = Math.max(1, Math.min(150, Math.trunc(Number(args.limit) || 50)));
                const q = window.__mcpPlayerApi.getQueue(offset, limit);
                return {
                    ok: true,
                    total: q.total,
                    currentIndex: q.currentIndex,
                    shuffle: q.shuffle,
                    repeat: q.repeat,
                    offset: q.offset,
                    limit: q.limit,
                    items: q.items || []
                };
            }
            case 'play_queue_item': {
                const curQueue = (typeof playlist !== 'undefined' && Array.isArray(playlist)) ? playlist : [];
                if (!curQueue.length) return { ok: false, error: 'Queue is empty' };
                let targetIdx = -1;
                if (Number.isFinite(Number(args.index))) {
                    targetIdx = Math.trunc(Number(args.index));
                } else if (args.key) {
                    const k = String(args.key).toLowerCase();
                    targetIdx = curQueue.findIndex(t => trackKeyOf(t) === k);
                } else if (args.query) {
                    const m = findTracksByQuery(curQueue, args.query);
                    if (m.length) targetIdx = m[0].index;
                }
                if (targetIdx < 0 || targetIdx >= curQueue.length) {
                    return { ok: false, error: 'Track not found in current queue' };
                }
                const played = await withTempRepeatOff(() => !!window.__mcpPlayerApi?.playIndex?.(targetIdx));
                if (!played) {
                    return { ok: false, error: 'Failed to play queue index ' + targetIdx };
                }
                return {
                    ok: true,
                    source: 'queue',
                    index: targetIdx,
                    track: serializeTrack(curQueue[targetIdx], targetIdx),
                    state: getAppStateSnapshot()
                };
            }
            case 'add_to_queue': {
                const api = window.__queueApi;
                if (!api) return { ok: false, error: 'Queue API unavailable' };
                const pool = await ensureLibraryPool();
                const next = String(args.position || 'end').toLowerCase() === 'next';
                const reqs = [];
                if (Array.isArray(args.queries)) args.queries.slice(0, 20).forEach(q => { if (q) reqs.push({ query: String(q) }); });
                if (args.query || args.key) reqs.push({ query: args.query, key: args.key });
                if (!reqs.length) return { ok: false, error: 'Cần query, key hoặc queries' };
                const results = [];
                // Thêm "tiếp theo" theo thứ tự ngược để thứ tự nghe đúng như người dùng liệt kê
                const list = next ? reqs.slice().reverse() : reqs;
                for (const r of list) {
                    const found = resolveTrackFromArgs(pool, r);
                    if (!found) { results.push({ query: r.query || r.key, status: 'not_found' }); continue; }
                    const status = next ? api.next(found.track) : api.add(found.track);
                    results.push({ query: r.query || r.key, status, track: serializeTrack(found.track, -1) });
                }
                if (next) results.reverse();
                try { window.__syncNativeQueue?.(); } catch (e) {}
                const okCount = results.filter(x => x.status === 'added' || x.status === 'moved').length;
                return { ok: okCount > 0 || results.some(x => x.status === 'exists' || x.status === 'current'), position: next ? 'next' : 'end', results, queueLength: (typeof playlist !== 'undefined' ? playlist.length : 0), state: getAppStateSnapshot() };
            }
            case 'reorder_queue': {
                const curQueue = (typeof playlist !== 'undefined' && Array.isArray(playlist)) ? playlist : [];
                if (!curQueue.length) return { ok: false, error: 'Queue is empty' };
                let fromIdx = Number.isFinite(Number(args.fromIndex)) ? Math.trunc(Number(args.fromIndex)) : -1;
                if (fromIdx < 0 && args.moveQuery) {
                    const m = findTracksByQuery(curQueue, args.moveQuery);
                    if (m.length) fromIdx = m[0].index;
                }
                const toIdx = Number.isFinite(Number(args.toIndex)) ? Math.trunc(Number(args.toIndex)) : -1;
                if (!window.__mcpPlayerApi?.reorderQueue?.(fromIdx, toIdx)) {
                    return { ok: false, error: 'Invalid fromIndex or toIndex for queue reorder' };
                }
                return {
                    ok: true,
                    fromIndex: fromIdx,
                    toIndex: toIdx,
                    queue: window.__mcpPlayerApi.getQueue(0, 50)
                };
            }
            case 'remove_from_queue': {
                const curQueue = (typeof playlist !== 'undefined' && Array.isArray(playlist)) ? playlist : [];
                if (!curQueue.length) return { ok: false, error: 'Queue is empty' };
                const indices = new Set();
                if (Number.isFinite(Number(args.index))) indices.add(Math.trunc(Number(args.index)));
                if (Array.isArray(args.indices)) {
                    for (const x of args.indices) {
                        if (Number.isFinite(Number(x))) indices.add(Math.trunc(Number(x)));
                    }
                }
                if (args.query) {
                    for (const m of findTracksByQuery(curQueue, args.query)) indices.add(m.index);
                }
                if (args.key) {
                    const k = String(args.key).toLowerCase();
                    const idx = curQueue.findIndex(t => trackKeyOf(t) === k);
                    if (idx >= 0) indices.add(idx);
                }
                const sortedDesc = Array.from(indices).filter(i => i >= 0 && i < curQueue.length).sort((a, b) => b - a);
                if (!sortedDesc.length) return { ok: false, error: 'No matching tracks found in queue' };
                let removedCount = 0;
                for (const i of sortedDesc) {
                    if (window.__mcpPlayerApi?.removeFromQueue?.(i)) removedCount++;
                }
                return {
                    ok: true,
                    removedCount,
                    state: getAppStateSnapshot()
                };
            }
            case 'play_track': {
                const pool = await ensureLibraryPool();
                if (typeof args.shuffle === 'boolean') {
                    window.__mcpPlayerApi?.setShuffle?.(args.shuffle);
                }
                if (Number.isFinite(Number(args.queueIndex)) || args.inQueue) {
                    const curQueue = (typeof playlist !== 'undefined' && Array.isArray(playlist)) ? playlist : [];
                    let qi = Number.isFinite(Number(args.queueIndex)) ? Math.trunc(Number(args.queueIndex))
                        : (Number.isFinite(Number(args.index)) ? Math.trunc(Number(args.index)) : -1);
                    if (qi < 0 && args.query) {
                        const m = findTracksByQuery(curQueue, args.query);
                        if (m.length) qi = m[0].index;
                    }
                    if (qi >= 0) {
                        const played = await withTempRepeatOff(() => !!window.__mcpPlayerApi?.playIndex?.(qi));
                        if (played) {
                            return { ok: true, source: 'queue', index: qi, track: serializeTrack(curQueue[qi], qi), state: getAppStateSnapshot() };
                        }
                    }
                    return { ok: false, error: 'Track not found in current queue' };
                }
                if (args.liked) {
                    const likedTracks = pool.filter(t => typeof window.__isLiked === 'function' && window.__isLiked(t));
                    if (!likedTracks.length) return { ok: false, error: 'No liked songs found' };
                    const startIdx = args.shuffle ? Math.floor(Math.random() * likedTracks.length) : 0;
                    await withTempRepeatOff(() => { window.__plApi?.replaceAndPlay?.(likedTracks, startIdx); return true; });
                    return { ok: true, source: 'liked', count: likedTracks.length, state: getAppStateSnapshot() };
                }
                if (args.playlistId || args.playlistName) {
                    const pls = window.__plApi?.load?.() || [];
                    const pid = String(args.playlistId || '').trim();
                    const pname = normSearch(args.playlistName || '');
                    const pl = pls.find(p => (pid && p.id === pid) || (pname && normSearch(p.name) === pname))
                        || pls.find(p => pname && normSearch(p.name).includes(pname));
                    if (!pl) return { ok: false, error: 'Playlist not found' };
                    const tracks = window.__plApi?.resolve?.(pl) || [];
                    if (!tracks.length) return { ok: false, error: 'Playlist is empty' };
                    const startIdx = args.shuffle ? Math.floor(Math.random() * tracks.length) : 0;
                    await withTempRepeatOff(() => { window.__plApi?.replaceAndPlay?.(tracks, startIdx); return true; });
                    return { ok: true, source: 'playlist', playlist: { id: pl.id, name: pl.name }, count: tracks.length, state: getAppStateSnapshot() };
                }
                if (!args.query && !args.key && Number.isFinite(Number(args.index))) {
                    const qi = Math.trunc(Number(args.index));
                    const played = await withTempRepeatOff(() => !!window.__mcpPlayerApi?.playIndex?.(qi));
                    if (played) {
                        return { ok: true, source: 'queue', index: qi, state: getAppStateSnapshot() };
                    }
                }
                const found = resolveTrackFromArgs(pool, args);
                if (!found) return { ok: false, error: 'Track not found in library' };
                const curQueue = (typeof playlist !== 'undefined' && Array.isArray(playlist)) ? playlist : [];
                const targetKey = trackKeyOf(found.track);
                const qIdx = curQueue.findIndex(t => trackKeyOf(t) === targetKey);
                if (qIdx >= 0) {
                    const played = await withTempRepeatOff(() => !!window.__mcpPlayerApi?.playIndex?.(qIdx));
                    if (played) {
                        return { ok: true, source: 'queue', index: qIdx, track: serializeTrack(found.track, qIdx), state: getAppStateSnapshot() };
                    }
                }
                if (window.__plApi?.replaceAndPlay) {
                    await withTempRepeatOff(() => { window.__plApi.replaceAndPlay([found.track], 0); return true; });
                    return { ok: true, source: 'library', track: serializeTrack(found.track, 0), state: getAppStateSnapshot() };
                }
                return { ok: false, error: 'Playback API unavailable' };
            }
            case 'set_playback_modes': {
                if (typeof args.shuffle === 'boolean') {
                    window.__mcpPlayerApi?.setShuffle?.(args.shuffle);
                }
                if (args.repeat !== undefined && args.repeat !== null) {
                    window.__mcpPlayerApi?.setRepeat?.(args.repeat);
                }
                if (args.cancelSleep) {
                    window.__mcpSleepApi?.clear?.();
                } else if (Number(args.sleepMinutes) > 0) {
                    window.__mcpSleepApi?.setTime?.(Number(args.sleepMinutes));
                } else if (Number(args.sleepTracks) > 0) {
                    window.__mcpSleepApi?.setTracks?.(Number(args.sleepTracks));
                }
                try { window.__syncNativeQueue?.(); } catch (e) {}
                try { window.__syncNativeSleep?.(true); } catch (e) {}
                return {
                    ok: true,
                    state: getAppStateSnapshot()
                };
            }
            case 'get_listening_stats': {
                if (typeof window.__getListeningStatsForMcp !== 'function') {
                    return { ok: false, error: 'Listening stats API unavailable' };
                }
                const range = String(args.range || '7d').toLowerCase();
                const stats = await window.__getListeningStatsForMcp(range);
                return { ok: true, stats };
            }
            case 'list_playlists': {
                const pls = window.__plApi?.load?.() || [];
                return {
                    ok: true,
                    playlists: pls.map(p => ({
                        id: p.id,
                        name: p.name,
                        ai: !!(p.ai || String(p.id || '').startsWith('pl_ai_')),
                        mode: p.mode || 'manual',
                        trackCount: window.__plApi?.resolve ? window.__plApi.resolve(p).length : (p.trackKeys?.length || 0),
                        createdAt: p.createdAt || 0
                    }))
                };
            }
            case 'create_playlist': {
                if (!window.__plApi?.load || !window.__plApi?.save) {
                    return { ok: false, error: 'Playlist API unavailable' };
                }
                const pool = await ensureLibraryPool();
                const name = String(args.name || '').trim() || 'AI Playlist';
                const keys = [];
                const seen = new Set();
                const addTrack = (t) => {
                    const k = trackKeyOf(t);
                    if (k && !seen.has(k)) { seen.add(k); keys.push(k); }
                };
                if (Array.isArray(args.keys)) {
                    for (const k of args.keys) {
                        const m = resolveTrackFromArgs(pool, { key: k });
                        if (m) addTrack(m.track);
                    }
                }
                if (Array.isArray(args.queries)) {
                    for (const q of args.queries) {
                        const m = findTracksByQuery(pool, q);
                        if (m.length) addTrack(m[0].track);
                    }
                }
                const pl = {
                    id: 'pl_ai_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
                    name,
                    ai: true,
                    mode: 'manual',
                    trackKeys: keys,
                    coverType: 'default',
                    createdAt: Date.now()
                };
                const pls = window.__plApi.load();
                pls.unshift(pl);
                window.__plApi.save(pls);
                try { window.__plApi.rerender?.(); } catch (e) {}
                try { window.__refreshMobileLibraryViews?.(); } catch (e) {}
                if (args.autoPlay && keys.length) {
                    const resolved = window.__plApi.resolve(pl);
                    if (resolved.length) window.__plApi.replaceAndPlay?.(resolved, 0);
                }
                return {
                    ok: true,
                    playlist: {
                        id: pl.id,
                        name: pl.name,
                        ai: true,
                        trackCount: keys.length
                    }
                };
            }
            case 'edit_playlist': {
                if (!window.__plApi?.load || !window.__plApi?.save) {
                    return { ok: false, error: 'Playlist API unavailable' };
                }
                const pls = window.__plApi.load();
                const pid = String(args.id || '').trim();
                const pname = normSearch(args.name || '');
                const idx = pls.findIndex(p => (pid && p.id === pid) || (pname && normSearch(p.name) === pname));
                if (idx < 0) return { ok: false, error: 'Playlist not found' };
                if (args.delete) {
                    const removed = pls.splice(idx, 1)[0];
                    window.__plApi.save(pls);
                    try { window.__plApi.rerender?.(); } catch (e) {}
                    try { window.__refreshMobileLibraryViews?.(); } catch (e) {}
                    return { ok: true, deleted: { id: removed.id, name: removed.name } };
                }
                const pl = pls[idx];
                if (args.newName && String(args.newName).trim()) pl.name = String(args.newName).trim();
                const pool = await ensureLibraryPool();
                let keys = Array.isArray(pl.trackKeys) ? pl.trackKeys.slice() : [];
                if (pl.mode === 'smart' && !keys.length && window.__plApi.resolve) {
                    keys = window.__plApi.resolve(pl).map(trackKeyOf).filter(Boolean);
                    pl.mode = 'manual';
                }
                const seen = new Set(keys.map(k => String(k).toLowerCase()));
                if (Array.isArray(args.addKeys)) {
                    for (const k of args.addKeys) {
                        const m = resolveTrackFromArgs(pool, { key: k });
                        if (m) {
                            const tk = trackKeyOf(m.track);
                            if (tk && !seen.has(tk.toLowerCase())) { seen.add(tk.toLowerCase()); keys.push(tk); }
                        }
                    }
                }
                if (Array.isArray(args.addQueries)) {
                    for (const q of args.addQueries) {
                        const m = findTracksByQuery(pool, q);
                        if (m.length) {
                            const tk = trackKeyOf(m[0].track);
                            if (tk && !seen.has(tk.toLowerCase())) { seen.add(tk.toLowerCase()); keys.push(tk); }
                        }
                    }
                }
                if (Array.isArray(args.removeKeys) && args.removeKeys.length) {
                    const rem = new Set(args.removeKeys.map(k => String(k).toLowerCase()));
                    keys = keys.filter(k => !rem.has(String(k).toLowerCase()));
                }
                if (Array.isArray(args.removeQueries) && args.removeQueries.length) {
                    const rem = new Set();
                    for (const q of args.removeQueries) {
                        for (const m of findTracksByQuery(pool, q)) rem.add(trackKeyOf(m.track).toLowerCase());
                    }
                    keys = keys.filter(k => !rem.has(String(k).toLowerCase()));
                }
                if (Array.isArray(args.removeIndices) && args.removeIndices.length) {
                    const remIdx = new Set(args.removeIndices.map(n => Math.trunc(Number(n))));
                    keys = keys.filter((_, i) => !remIdx.has(i));
                }
                if (args.reorder && typeof args.reorder === 'object') {
                    const f = Math.trunc(Number(args.reorder.fromIndex));
                    const t = Math.trunc(Number(args.reorder.toIndex));
                    if (Number.isInteger(f) && Number.isInteger(t) && f >= 0 && f < keys.length && t >= 0 && t < keys.length && f !== t) {
                        const [moved] = keys.splice(f, 1);
                        keys.splice(t, 0, moved);
                    }
                }
                if (Array.isArray(args.orderedKeys) && args.orderedKeys.length) {
                    const valid = new Set(keys.map(k => String(k).toLowerCase()));
                    const nextOrder = [];
                    const used = new Set();
                    for (const okKey of args.orderedKeys) {
                        const match = keys.find(k => String(k).toLowerCase() === String(okKey).toLowerCase());
                        if (match && valid.has(String(match).toLowerCase()) && !used.has(String(match).toLowerCase())) {
                            used.add(String(match).toLowerCase());
                            nextOrder.push(match);
                        }
                    }
                    for (const k of keys) {
                        if (!used.has(String(k).toLowerCase())) nextOrder.push(k);
                    }
                    keys = nextOrder;
                }
                pl.trackKeys = keys;
                window.__plApi.save(pls);
                try { window.__plApi.rerender?.(); } catch (e) {}
                try { window.__refreshMobileLibraryViews?.(); } catch (e) {}
                return {
                    ok: true,
                    playlist: {
                        id: pl.id,
                        name: pl.name,
                        ai: !!(pl.ai || String(pl.id || '').startsWith('pl_ai_')),
                        trackCount: keys.length
                    }
                };
            }
            case 'get_liked_songs': {
                const pool = await ensureLibraryPool();
                const likedTracks = [];
                for (let i = 0; i < pool.length; i++) {
                    if (typeof window.__isLiked === 'function' && window.__isLiked(pool[i])) {
                        likedTracks.push(serializeTrack(pool[i], i));
                    }
                }
                const offset = Math.max(0, Math.trunc(Number(args.offset) || 0));
                const limit = Math.max(1, Math.min(150, Math.trunc(Number(args.limit) || 50)));
                return {
                    ok: true,
                    total: likedTracks.length,
                    offset,
                    limit,
                    tracks: likedTracks.slice(offset, offset + limit)
                };
            }
            case 'toggle_like': {
                if (typeof window.__toggleLiked !== 'function' || typeof window.__isLiked !== 'function') {
                    return { ok: false, error: 'Liked API unavailable' };
                }
                const pool = await ensureLibraryPool();
                let target = resolveTrackFromArgs(pool, args)?.track;
                if (!target) {
                    const pState = window.__mcpPlayerApi?.getState?.();
                    target = pState?.track || null;
                }
                if (!target) return { ok: false, error: 'Track not found' };
                const cur = !!window.__isLiked(target);
                const want = typeof args.liked === 'boolean' ? args.liked : !cur;
                if (cur !== want) window.__toggleLiked(target);
                return {
                    ok: true,
                    liked: !!window.__isLiked(target),
                    track: serializeTrack(target, -1)
                };
            }
            case 'get_settings': {
                if (!window.__mcpSettingsApi?.get) return { ok: false, error: 'Settings API unavailable' };
                return { ok: true, settings: window.__mcpSettingsApi.get() };
            }
            case 'update_settings': {
                if (!window.__mcpSettingsApi?.update) return { ok: false, error: 'Settings API unavailable' };
                return { ok: true, settings: window.__mcpSettingsApi.update(args) };
            }
            case 'list_ui_elements':
                return { ok: true, elements: listVisibleUiElements(args.limit) };
            case 'tap_element': {
                const el = findTargetElement(args);
                if (!el) return { ok: false, error: 'Element not found or not visible' };
                el.scrollIntoView({ block: 'center', behavior: 'instant' });
                el.click();
                return {
                    ok: true,
                    tapped: bestSelector(el),
                    text: (el.innerText || el.getAttribute('aria-label') || el.getAttribute('title') || '').trim().slice(0, 80)
                };
            }
            case 'input_text': {
                const el = findTargetElement(args) || document.activeElement;
                if (!el || !('value' in el)) return { ok: false, error: 'Input element not found' };
                el.focus();
                el.value = String(args.value || '');
                el.dispatchEvent(new Event('input', { bubbles: true }));
                el.dispatchEvent(new Event('change', { bubbles: true }));
                if (args.submit) {
                    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
                }
                return { ok: true, target: bestSelector(el), value: el.value };
            }
            case 'scroll_view': {
                const dir = String(args.direction || 'down').toLowerCase();
                const amount = Number(args.amount) || 420;
                const delta = (dir === 'up' || dir === 'left') ? -amount : amount;
                const target = (args.selector && document.querySelector(args.selector))
                    || document.querySelector('#settings-overlay.open .st-content')
                    || document.querySelector('.m-lib-list')
                    || document.querySelector('.playlist-items')
                    || document.scrollingElement || document.documentElement;
                if (target) target.scrollBy({ top: delta, behavior: 'smooth' });
                return { ok: true, scrolledBy: delta };
            }
            case 'navigate_back': {
                const handled = typeof window.__androidHandleBack === 'function' ? !!window.__androidHandleBack() : false;
                return { ok: true, handled };
            }
            case 'media_control': {
                const act = String(args.action || '').toLowerCase();
                if (act === 'play' || act === 'pause' || act === 'toggle') {
                    if (window.__mcpPlayerApi?.playPause) {
                        window.__mcpPlayerApi.playPause(act);
                    } else {
                        const a = typeof audio !== 'undefined' ? audio : document.getElementById('audio-element');
                        const isPlaying = document.body.classList.contains('is-playing') || (a && !a.paused);
                        if (act === 'toggle' || (act === 'play' && !isPlaying) || (act === 'pause' && isPlaying)) {
                            document.getElementById('play-btn')?.click();
                        }
                    }
                } else if (act === 'next') {
                    await withTempRepeatOff(() => {
                        if (window.__mcpPlayerApi?.next) window.__mcpPlayerApi.next();
                        else document.getElementById('next-btn')?.click();
                        return true;
                    });
                } else if (act === 'prev' || act === 'previous') {
                    await withTempRepeatOff(() => {
                        if (window.__mcpPlayerApi?.prev) window.__mcpPlayerApi.prev();
                        else document.getElementById('prev-btn')?.click();
                        return true;
                    });
                } else if (act === 'shuffle') {
                    document.getElementById('shuffle-btn')?.click();
                } else if (act === 'repeat') {
                    document.getElementById('repeat-btn')?.click();
                } else if (act === 'seek' && Number.isFinite(Number(args.position_ms))) {
                    if (typeof window.__nativeCmd === 'function') window.__nativeCmd('seek:' + Math.max(0, Number(args.position_ms)));
                } else {
                    return { ok: false, error: 'Unknown media_control action: ' + act };
                }
                return { ok: true, action: act, state: getAppStateSnapshot() };
            }
            default:
                return { ok: false, error: 'Unsupported tool: ' + tool };
        }
    }

    window.__geminiMcpUi = {
        exec: function (cmdId, tool, argsJson) {
            Promise.resolve().then(async () => {
                const args = typeof argsJson === 'string' ? JSON.parse(argsJson || '{}') : (argsJson || {});
                return await runUiTool(tool, args);
            }).then(res => {
                try {
                    AB()?.geminiMcpPostResult?.(String(cmdId), JSON.stringify(res || { ok: true }));
                } catch (e) {}
            }).catch(e => {
                const errRes = { ok: false, error: String(e && e.message ? e.message : e) };
                try {
                    AB()?.geminiMcpPostResult?.(String(cmdId), JSON.stringify(errRes));
                } catch (ex) {}
            });
        }
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initSettingsUI, { once: true });
    } else {
        initSettingsUI();
    }
})();
