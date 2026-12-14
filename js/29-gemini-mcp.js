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

    let secretVisible = false;
    let currentCfg = {
        enabled: false,
        workerUrl: '',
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
                        workerUrl: String(obj.workerUrl || ''),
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
                    workerUrl: String(saved.workerUrl || ''),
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
        const base = normalizeWorkerUrl(currentCfg.workerUrl);
        const mcpEl = document.getElementById('gem-ep-mcp');
        const authEl = document.getElementById('gem-ep-auth');
        const tokenEl = document.getElementById('gem-ep-token');
        if (mcpEl) mcpEl.textContent = base ? base + '/mcp' : '—';
        if (authEl) authEl.textContent = base ? base + '/oauth/authorize' : '—';
        if (tokenEl) tokenEl.textContent = base ? base + '/oauth/token' : '—';
    }

    function renderUI() {
        const sw = document.getElementById('gem-enable-switch');
        const urlIn = document.getElementById('gem-worker-url');
        const idEl = document.getElementById('gem-client-id');
        const secEl = document.getElementById('gem-client-secret');
        const togBtn = document.getElementById('gem-toggle-secret');
        const togIco = document.getElementById('gem-toggle-secret-ico');

        if (sw) sw.selected = !!currentCfg.enabled;
        if (urlIn && document.activeElement !== urlIn) urlIn.value = currentCfg.workerUrl || '';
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

    async function syncCredsToWorker(workerUrl, clientId, clientSecret) {
        const base = normalizeWorkerUrl(workerUrl);
        if (!base || !clientId || !clientSecret) return;
        try {
            const res = await fetch(base + '/api/register', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ clientId, clientSecret })
            });
            if (!res.ok) throw new Error('HTTP ' + res.status);
            if (typeof showToast === 'function') showToast(tr('gemini.sync_ok', 'Đã đồng bộ mã với Worker'), 'cloud_done', 2200);
        } catch (e) {
            if (typeof showToast === 'function') showToast(tr('gemini.sync_fail', 'Không đồng bộ được mã lên Worker: {err}', { err: e.message || e }), 'warning', 3200);
        }
    }

    function initSettingsUI() {
        if (!window.IS_ANDROID_APP) return;
        loadConfig();
        renderUI();

        const sw = document.getElementById('gem-enable-switch');
        const urlIn = document.getElementById('gem-worker-url');
        const saveBtn = document.getElementById('gem-save-url-btn');
        const reconnBtn = document.getElementById('gem-reconnect-btn');
        const copyIdBtn = document.getElementById('gem-copy-id');
        const copySecBtn = document.getElementById('gem-copy-secret');
        const togSecBtn = document.getElementById('gem-toggle-secret');
        const regenBtn = document.getElementById('gem-regen-btn');

        sw?.addEventListener('change', () => {
            currentCfg.enabled = !!sw.selected;
            if (urlIn) {
                const norm = normalizeWorkerUrl(urlIn.value);
                if (norm) currentCfg.workerUrl = norm;
            }
            saveConfigToNative(currentCfg);
            if (currentCfg.enabled && currentCfg.workerUrl) {
                syncCredsToWorker(currentCfg.workerUrl, currentCfg.clientId, currentCfg.clientSecret);
            }
            renderUI();
        });

        saveBtn?.addEventListener('click', async () => {
            const raw = urlIn ? urlIn.value : '';
            const norm = normalizeWorkerUrl(raw);
            if (!norm) {
                if (typeof showToast === 'function') showToast(tr('gemini.invalid_url', 'URL Worker không hợp lệ (cần bắt đầu bằng https://)'), 'error', 2800);
                return;
            }
            currentCfg.workerUrl = norm;
            currentCfg.enabled = true;
            saveConfigToNative(currentCfg);
            renderUI();
            if (typeof showToast === 'function') showToast(tr('gemini.saved_url', 'Đã lưu URL Worker!'), 'check_circle', 2200);
            await syncCredsToWorker(currentCfg.workerUrl, currentCfg.clientId, currentCfg.clientSecret);
            try { AB()?.geminiMcpReconnect?.(); } catch (e) {}
        });

        reconnBtn?.addEventListener('click', () => {
            try { AB()?.geminiMcpReconnect?.(); } catch (e) {}
            renderStatus('connecting');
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
                    tr('gemini.regen_confirm_body', 'Mã cũ sẽ ngừng hoạt động ngay lập tức. Bạn sẽ cần cập nhật lại Connector trên Gemini bằng 2 mã mới.'),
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
            if (currentCfg.workerUrl) {
                await syncCredsToWorker(currentCfg.workerUrl, currentCfg.clientId, currentCfg.clientSecret);
                try { AB()?.geminiMcpReconnect?.(); } catch (e) {}
            }
            if (typeof showToast === 'function') showToast(tr('gemini.regen_done', 'Đã tạo bộ mã mới và đồng bộ với Worker!'), 'check_circle', 2800);
        });
    }

    window.__onGeminiTabShown = function () {
        loadConfig();
        renderUI();
    };
    window.__onGeminiMcpStatus = function (status, detail) {
        renderStatus(status, detail);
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

    function getAppStateSnapshot() {
        const cur = (typeof playlist !== 'undefined' && typeof currentIndex !== 'undefined' && currentIndex >= 0)
            ? playlist[currentIndex] : null;
        const a = typeof audio !== 'undefined' ? audio : document.getElementById('audio-element');
        const playing = document.body.classList.contains('is-playing') || (a && !a.paused);
        return {
            playing: !!playing,
            track: cur ? {
                title: cur.title || cur.name || '',
                artist: cur.artist || '',
                album: cur.album || '',
                index: currentIndex,
                queueLength: typeof playlist !== 'undefined' ? playlist.length : 0
            } : null,
            positionMs: a && Number.isFinite(a.currentTime) ? Math.round(a.currentTime * 1000) : 0,
            durationMs: a && Number.isFinite(a.duration) ? Math.round(a.duration * 1000) : 0,
            shuffle: typeof isShuffle !== 'undefined' ? !!isShuffle : document.getElementById('shuffle-btn')?.classList.contains('active'),
            repeat: typeof repeatMode !== 'undefined' ? repeatMode : 0,
            ui: {
                playerExpanded: document.body.classList.contains('m-player-expanded'),
                playlistOpen: document.body.classList.contains('m-playlist-open'),
                lyricsOpen: document.body.classList.contains('lyrics-open'),
                settingsOpen: document.getElementById('settings-overlay')?.classList.contains('open') || false
            }
        };
    }

    function runUiTool(tool, args) {
        args = args || {};
        switch (tool) {
            case 'get_app_state':
                return { ok: true, state: getAppStateSnapshot() };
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
                    const a = typeof audio !== 'undefined' ? audio : document.getElementById('audio-element');
                    const isPlaying = document.body.classList.contains('is-playing') || (a && !a.paused);
                    if (act === 'toggle' || (act === 'play' && !isPlaying) || (act === 'pause' && isPlaying)) {
                        document.getElementById('play-btn')?.click();
                    }
                } else if (act === 'next') {
                    document.getElementById('next-btn')?.click();
                } else if (act === 'prev' || act === 'previous') {
                    document.getElementById('prev-btn')?.click();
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
            let res;
            try {
                const args = typeof argsJson === 'string' ? JSON.parse(argsJson || '{}') : (argsJson || {});
                res = runUiTool(tool, args);
            } catch (e) {
                res = { ok: false, error: String(e && e.message ? e.message : e) };
            }
            try {
                AB()?.geminiMcpPostResult?.(String(cmdId), JSON.stringify(res));
            } catch (e) {}
            return res;
        }
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initSettingsUI, { once: true });
    } else {
        initSettingsUI();
    }
})();
