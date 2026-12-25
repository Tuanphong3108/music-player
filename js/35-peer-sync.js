/* ===== Đồng bộ 2 chiều an toàn giữa Media Player và Media Player MD1 (Android) ===== */
(function () {
    'use strict';

    const AB = () => window.AndroidBridge;
    const META_KEY = 'mp_sync_meta_v1';
    const BACKUP_KEY = '__mp_sync_backup_v1';
    const LAST_SYNC_KEY = 'mp_last_sync_ts';
    const SKIP_EXACT = new Set([
        META_KEY,
        BACKUP_KEY,
        LAST_SYNC_KEY,
        'mp_sync_enabled',
        'android_last_scan_ts',
        'gs_done',
        'gs_done_md1',
        'mp_listening_history_v1'
    ]);
    const SKIP_PREFIX = ['__mp_sync_', 'mp_peer_sync', 'mp_sw_', 'tmp_', 'debug_', 'mp_ui_restore_', 'mp_boot_', 'mp_sync_'];

    let busy = false;
    let lastRunAt = 0;

    function tr(key, fallback, vars) {
        let s = fallback;
        try {
            if (typeof window.__tr === 'function') {
                const v = window.__tr(key);
                if (v && v !== key) s = v;
            }
        } catch (e) {}
        if (vars && typeof s === 'string') {
            Object.keys(vars).forEach(k => {
                s = s.replace(new RegExp('\\{' + k + '\\}', 'g'), String(vars[k]));
            });
        }
        return s;
    }

    function toast(msg, ic) {
        try { if (typeof showToast === 'function') showToast(msg, ic || 'sync'); } catch (e) {}
    }

    function isAvailable() {
        const ab = AB();
        if (!ab || typeof ab.isPeerMediaPlayerInstalled !== 'function') return false;
        try { return !!ab.isPeerMediaPlayerInstalled(); } catch (e) { return false; }
    }

    function peerName() {
        const ab = AB();
        try {
            if (ab && typeof ab.getPeerAppName === 'function') return ab.getPeerAppName() || 'Media Player';
        } catch (e) {}
        return 'Media Player';
    }

    function shouldSkipKey(k) {
        if (!k || typeof k !== 'string') return true;
        if (SKIP_EXACT.has(k)) return true;
        for (let i = 0; i < SKIP_PREFIX.length; i++) {
            if (k.indexOf(SKIP_PREFIX[i]) === 0) return true;
        }
        return false;
    }

    function isEmptyValue(v) {
        if (v == null) return true;
        const s = String(v).trim();
        return s === '' || s === 'null' || s === 'undefined';
    }

    function isEmptyCollectionJson(v) {
        if (isEmptyValue(v)) return true;
        const s = String(v).trim();
        return s === '[]' || s === '{}';
    }

    function readLocalStorageData() {
        const data = {};
        try {
            for (let i = 0; i < localStorage.length; i++) {
                const k = localStorage.key(i);
                if (shouldSkipKey(k)) continue;
                const val = localStorage.getItem(k);
                if (val != null) data[k] = val;
            }
        } catch (e) {}
        return data;
    }

    function readLocalMeta() {
        try {
            const raw = localStorage.getItem(META_KEY);
            const obj = raw ? JSON.parse(raw) : {};
            return (obj && typeof obj === 'object') ? obj : {};
        } catch (e) {
            return {};
        }
    }

    function saveLocalMeta(meta) {
        try { localStorage.setItem(META_KEY, JSON.stringify(meta || {})); } catch (e) {}
    }

    function parseSnap(raw) {
        if (!raw || typeof raw !== 'string') return null;
        try {
            const o = JSON.parse(raw);
            if (!o || typeof o !== 'object' || !o.data || typeof o.data !== 'object') return null;
            return {
                ts: Number(o.ts) || 0,
                data: o.data,
                meta: (o.meta && typeof o.meta === 'object') ? o.meta : {}
            };
        } catch (e) {
            return null;
        }
    }

    function safeJsonParse(raw) {
        try { return JSON.parse(raw); } catch (e) { return undefined; }
    }

    function mergeLikedArrays(aRaw, bRaw) {
        const a = safeJsonParse(aRaw);
        const b = safeJsonParse(bRaw);
        if (!Array.isArray(a) || !Array.isArray(b)) return null;
        const seen = new Set();
        const out = [];
        const add = (x) => {
            if (x == null) return;
            const s = String(x).trim();
            if (!s) return;
            const low = s.toLowerCase();
            if (seen.has(low)) return;
            seen.add(low);
            out.push(s);
        };
        a.forEach(add);
        b.forEach(add);
        return JSON.stringify(out);
    }

    function mergePlaylists(aRaw, bRaw, aTs, bTs) {
        const a = safeJsonParse(aRaw);
        const b = safeJsonParse(bRaw);
        if (!Array.isArray(a) || !Array.isArray(b)) return null;
        const map = new Map();
        const put = (pl, srcTs) => {
            if (!pl || typeof pl !== 'object' || !pl.id) return;
            const id = String(pl.id);
            const cur = map.get(id);
            if (!cur) {
                map.set(id, { pl: Object.assign({}, pl), ts: Number(pl.updatedAt) || srcTs || 0 });
                return;
            }
            const plTs = Number(pl.updatedAt) || srcTs || 0;
            const newer = plTs >= cur.ts ? pl : cur.pl;
            const older = plTs >= cur.ts ? cur.pl : pl;
            const merged = Object.assign({}, older, newer);
            if (merged.mode !== 'smart' && (Array.isArray(pl.trackKeys) || Array.isArray(cur.pl.trackKeys))) {
                const seen = new Set();
                const keys = [];
                const addK = (k) => {
                    if (!k) return;
                    const s = String(k);
                    const low = s.toLowerCase();
                    if (seen.has(low)) return;
                    seen.add(low);
                    keys.push(s);
                };
                (Array.isArray(older.trackKeys) ? older.trackKeys : []).forEach(addK);
                (Array.isArray(newer.trackKeys) ? newer.trackKeys : []).forEach(addK);
                merged.trackKeys = keys;
            }
            map.set(id, { pl: merged, ts: Math.max(plTs, cur.ts) });
        };
        a.forEach(p => put(p, aTs));
        b.forEach(p => put(p, bTs));
        return JSON.stringify(Array.from(map.values()).map(v => v.pl));
    }

    function mergeStatsValue(aRaw, bRaw) {
        const a = safeJsonParse(aRaw);
        const b = safeJsonParse(bRaw);
        if (Array.isArray(a) && Array.isArray(b)) {
            const seen = new Set();
            const out = [];
            const add = (it) => {
                if (!it || typeof it !== 'object') {
                    const key = JSON.stringify(it);
                    if (!seen.has(key)) { seen.add(key); out.push(it); }
                    return;
                }
                const key = (it.ts != null || it.k != null || it.t != null)
                    ? String(it.ts || '') + '|' + String(it.k || '') + '|' + String(it.t || '')
                    : JSON.stringify(it);
                if (seen.has(key)) return;
                seen.add(key);
                out.push(it);
            };
            a.forEach(add);
            b.forEach(add);
            return JSON.stringify(out);
        }
        if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) {
            const out = Object.assign({}, a);
            Object.keys(b).forEach(k => {
                if (typeof out[k] === 'number' && typeof b[k] === 'number') {
                    out[k] = Math.max(out[k], b[k]);
                } else if (out[k] === undefined || isEmptyValue(out[k])) {
                    out[k] = b[k];
                }
            });
            return JSON.stringify(out);
        }
        return null;
    }

    function mergeAiConfig(aRaw, bRaw, tA, tB) {
        const a = safeJsonParse(aRaw);
        const b = safeJsonParse(bRaw);
        if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return null;
        const newer = tB > tA ? b : a;
        const older = tB > tA ? a : b;
        const out = Object.assign({}, older, newer);
        // Tuyệt đối không ghi đè API key đã có bằng chuỗi rỗng
        if (isEmptyValue(out.apiKey) && !isEmptyValue(older.apiKey)) {
            out.apiKey = older.apiKey;
        }
        return JSON.stringify(out);
    }

    function mergeObjectUnion(aRaw, bRaw, tA, tB) {
        const a = safeJsonParse(aRaw);
        const b = safeJsonParse(bRaw);
        if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) || Array.isArray(b)) return null;
        const out = tB > tA ? Object.assign({}, a, b) : Object.assign({}, b, a);
        // Giữ lại mọi key không rỗng từ cả 2 bên (tránh mất bài đã dịch)
        Object.keys(a).forEach(k => { if (isEmptyValue(out[k]) && !isEmptyValue(a[k])) out[k] = a[k]; });
        Object.keys(b).forEach(k => { if (isEmptyValue(out[k]) && !isEmptyValue(b[k])) out[k] = b[k]; });
        return JSON.stringify(out);
    }

    function mergePair(baseData, baseMeta, baseTs, incData, incMeta, incTs) {
        const merged = Object.assign({}, baseData);
        const meta = Object.assign({}, baseMeta);
        let changedFromInc = 0;
        const keys = new Set([...Object.keys(baseData), ...Object.keys(incData)]);
        keys.forEach(k => {
            if (shouldSkipKey(k)) return;
            const hasA = Object.prototype.hasOwnProperty.call(baseData, k);
            const hasB = Object.prototype.hasOwnProperty.call(incData, k);
            if (!hasB) {
                if (!meta[k]) meta[k] = baseTs || 0;
                return;
            }
            const a = hasA ? baseData[k] : undefined;
            const b = incData[k];
            if (isEmptyValue(b)) return; // Tuyệt đối không ghi đè bằng giá trị rỗng
            if (!hasA || isEmptyValue(a)) {
                merged[k] = b;
                meta[k] = Number(incMeta[k]) || incTs || Date.now();
                changedFromInc++;
                return;
            }
            if (a === b) {
                meta[k] = Math.max(Number(baseMeta[k]) || 0, Number(incMeta[k]) || 0, baseTs || 0);
                return;
            }
            // Gộp thông minh cho các dữ liệu quan trọng
            if (k === 'mp_liked_v1') {
                const m = mergeLikedArrays(a, b);
                if (m !== null) {
                    if (m !== a) changedFromInc++;
                    merged[k] = m;
                    meta[k] = Math.max(Number(baseMeta[k]) || baseTs || 0, Number(incMeta[k]) || incTs || 0, Date.now());
                    return;
                }
            }
            if (k === 'mp_mobile_playlists_v1') {
                const m = mergePlaylists(a, b, Number(baseMeta[k]) || baseTs || 0, Number(incMeta[k]) || incTs || 0);
                if (m !== null) {
                    if (m !== a) changedFromInc++;
                    merged[k] = m;
                    meta[k] = Math.max(Number(baseMeta[k]) || baseTs || 0, Number(incMeta[k]) || incTs || 0, Date.now());
                    return;
                }
            }
            if (k === 'mp_ai_lyric_trans_v1' || k === 'mp_gemini_models_v1') {
                const m = mergeObjectUnion(a, b, Number(baseMeta[k]) || baseTs || 0, Number(incMeta[k]) || incTs || 0);
                if (m !== null) {
                    if (m !== a) changedFromInc++;
                    merged[k] = m;
                    meta[k] = Math.max(Number(baseMeta[k]) || baseTs || 0, Number(incMeta[k]) || incTs || 0, Date.now());
                    return;
                }
            }
            if (k === 'mp_ai_integration_v1') {
                const m = mergeAiConfig(a, b, Number(baseMeta[k]) || baseTs || 0, Number(incMeta[k]) || incTs || 0);
                if (m !== null) {
                    if (m !== a) changedFromInc++;
                    merged[k] = m;
                    meta[k] = Math.max(Number(baseMeta[k]) || baseTs || 0, Number(incMeta[k]) || incTs || 0, Date.now());
                    return;
                }
            }
            if (/hist|stat|log|play_count/i.test(k)) {
                const m = mergeStatsValue(a, b);
                if (m !== null) {
                    if (m !== a) changedFromInc++;
                    merged[k] = m;
                    meta[k] = Math.max(Number(baseMeta[k]) || baseTs || 0, Number(incMeta[k]) || incTs || 0, Date.now());
                    return;
                }
            }
            // Không ghi đè collection có dữ liệu bằng collection rỗng
            if (!isEmptyCollectionJson(a) && isEmptyCollectionJson(b)) return;
            if (isEmptyCollectionJson(a) && !isEmptyCollectionJson(b)) {
                merged[k] = b;
                meta[k] = Number(incMeta[k]) || incTs || Date.now();
                changedFromInc++;
                return;
            }
            // So sánh timestamp: bản mới hơn thắng
            const tA = Number(baseMeta[k]) || baseTs || 0;
            const tB = Number(incMeta[k]) || incTs || 0;
            if (tB > tA) {
                merged[k] = b;
                meta[k] = tB;
                changedFromInc++;
            } else {
                meta[k] = tA;
            }
        });
        return { data: merged, meta, changedFromInc };
    }

    function blobToBase64(blob) {
        return new Promise((resolve) => {
            try {
                const r = new FileReader();
                r.onload = () => {
                    const s = String(r.result || '');
                    const idx = s.indexOf(',');
                    resolve(idx >= 0 ? s.slice(idx + 1) : s);
                };
                r.onerror = () => resolve('');
                r.readAsDataURL(blob);
            } catch (e) { resolve(''); }
        });
    }

    function base64ToBlob(b64, mime) {
        try {
            const bin = atob(b64);
            const len = bin.length;
            const u8 = new Uint8Array(len);
            for (let i = 0; i < len; i++) u8[i] = bin.charCodeAt(i);
            return new Blob([u8], { type: mime || 'image/jpeg' });
        } catch (e) { return null; }
    }

    async function syncWallpaperTwoWay() {
        const ab = AB();
        if (!ab || !window.__wallpaperIO || typeof ab.getLocalWallpaperMeta !== 'function') return false;
        try {
            const parseM = (s) => { try { const o = s ? JSON.parse(s) : null; return (o && o.ts) ? o : null; } catch (e) { return null; } };
            const localMeta = parseM(ab.getLocalWallpaperMeta());
            const peerMeta = parseM(ab.getPeerWallpaperMeta());
            const curBlob = await window.__wallpaperIO.get();

            // Xuất hình nền hiện tại xuống file nội bộ nếu chưa có hoặc mới hơn
            if (curBlob && curBlob.size > 0 && curBlob.size < 24 * 1024 * 1024) {
                const needExport = !localMeta || localMeta.size !== curBlob.size;
                if (needExport) {
                    const b64 = await blobToBase64(curBlob);
                    if (b64) ab.saveLocalWallpaperBase64(b64, curBlob.type || 'image/jpeg', Date.now());
                }
            }

            const lm = parseM(ab.getLocalWallpaperMeta());
            const pm = parseM(ab.getPeerWallpaperMeta());
            if (!lm && pm) {
                if (ab.pullWallpaperFromPeer()) {
                    const b64 = ab.getLocalWallpaperBase64();
                    const bl = b64 ? base64ToBlob(b64, pm.mime) : null;
                    if (bl) { await window.__wallpaperIO.set(bl); return true; }
                }
            } else if (lm && !pm) {
                ab.pushWallpaperToPeer();
            } else if (lm && pm) {
                if (pm.ts > lm.ts) {
                    if (ab.pullWallpaperFromPeer()) {
                        const b64 = ab.getLocalWallpaperBase64();
                        const bl = b64 ? base64ToBlob(b64, pm.mime) : null;
                        if (bl) { await window.__wallpaperIO.set(bl); return true; }
                    }
                } else if (lm.ts > pm.ts) {
                    ab.pushWallpaperToPeer();
                } else if (!curBlob) {
                    const b64 = ab.getLocalWallpaperBase64();
                    const bl = b64 ? base64ToBlob(b64, lm.mime) : null;
                    if (bl) { await window.__wallpaperIO.set(bl); return true; }
                }
            }
        } catch (e) {}
        return false;
    }

    function runPeerSync(reason, showFeedback) {
        const ab = AB();
        if (!ab || !isAvailable()) return { ok: false, reason: 'unavailable' };
        if (busy) return { ok: false, reason: 'busy' };
        const now = Date.now();
        if (!showFeedback && now - lastRunAt < 8000) return { ok: false, reason: 'throttled' };

        busy = true;
        lastRunAt = now;
        try {
            const localData = readLocalStorageData();
            const localMeta = readLocalMeta();
            const localTs = Number(localStorage.getItem(LAST_SYNC_KEY)) || now;

            // 1. Đọc snapshot cục bộ (phòng trường hợp app kia vừa push dữ liệu mới lúc app này đang đóng)
            let localSnap = null;
            try {
                if (typeof ab.readLocalSyncSnapshot === 'function') {
                    localSnap = parseSnap(ab.readLocalSyncSnapshot());
                }
            } catch (e) {}

            // 2. Đọc snapshot trực tiếp từ app kia
            let peerSnap = null;
            try {
                if (typeof ab.readPeerSyncData === 'function') {
                    peerSnap = parseSnap(ab.readPeerSyncData());
                }
            } catch (e) {}

            let merged = { data: localData, meta: localMeta, changedFromInc: 0 };
            if (localSnap) {
                const r1 = mergePair(merged.data, merged.meta, localTs, localSnap.data, localSnap.meta, localSnap.ts);
                merged = { data: r1.data, meta: r1.meta, changedFromInc: merged.changedFromInc + r1.changedFromInc };
            }
            if (peerSnap) {
                const r2 = mergePair(merged.data, merged.meta, localTs, peerSnap.data, peerSnap.meta, peerSnap.ts);
                merged = { data: r2.data, meta: r2.meta, changedFromInc: merged.changedFromInc + r2.changedFromInc };
            }

            // 3. Nếu có dữ liệu mới từ bản kia, LUÔN sao lưu localStorage cũ trước khi ghi
            if (merged.changedFromInc > 0 && Object.keys(localData).length > 0) {
                try {
                    localStorage.setItem(BACKUP_KEY, JSON.stringify({ ts: now, data: localData }));
                } catch (e) {}
            }

            // 4. Áp dụng dữ liệu đã gộp vào localStorage (bảo vệ try/catch từng key)
            let applied = 0;
            Object.keys(merged.data).forEach(k => {
                if (shouldSkipKey(k)) return;
                const nv = merged.data[k];
                if (nv == null) return;
                if (localData[k] !== nv) {
                    try {
                        localStorage.setItem(k, nv);
                        applied++;
                    } catch (e) {}
                }
            });
            saveLocalMeta(merged.meta);
            try { localStorage.setItem(LAST_SYNC_KEY, String(now)); } catch (e) {}

            // 5. Đẩy snapshot đã gộp lên cả 2 bên (chỉ đẩy nếu có dữ liệu)
            const keyCount = Object.keys(merged.data).length;
            let pushed = false;
            if (keyCount > 0) {
                const payload = JSON.stringify({ v: 1, ts: now, data: merged.data, meta: merged.meta });
                try {
                    if (typeof ab.saveLocalSyncSnapshot === 'function') ab.saveLocalSyncSnapshot(payload);
                } catch (e) {}
                try {
                    if (typeof ab.pushPeerSyncData === 'function') pushed = !!ab.pushPeerSyncData(payload);
                } catch (e) {}
            }

            // 6. Đồng bộ 2 chiều dữ liệu nghe nhạc native (listening_history.mepl) + hình nền (IndexedDB)
            let histAdded = 0;
            try {
                if (typeof ab.syncListeningHistoryTwoWay === 'function') {
                    const hr = JSON.parse(ab.syncListeningHistoryTwoWay() || '{}');
                    if (hr && hr.added > 0) histAdded = hr.added;
                }
            } catch (e) {}
            try { syncWallpaperTwoWay(); } catch (e) {}

            if (showFeedback) {
                const totalChanged = applied + histAdded;
                if (totalChanged > 0) {
                    toast(tr('settings.peer_sync_done', 'Đã đồng bộ 2 chiều với {app} ({n} mục cập nhật)', { app: peerName(), n: totalChanged }), 'sync');
                } else if (pushed && keyCount > 0) {
                    toast(tr('settings.peer_sync_pushed', 'Đã gửi {n} mục sang {app}', { app: peerName(), n: keyCount }), 'sync');
                } else if (!peerSnap) {
                    toast(tr('settings.peer_sync_empty_peer', '{app} chưa có bản sao dữ liệu — hãy mở {app} một lần rồi thử lại', { app: peerName() }), 'info');
                } else {
                    toast(tr('settings.peer_sync_done', 'Đã đồng bộ 2 chiều với {app} ({n} mục cập nhật)', { app: peerName(), n: 0 }), 'sync');
                }
            }
            try { console.log('[PeerSync]', { reason, localKeys: Object.keys(localData).length, hasLocalSnap: !!localSnap, hasPeerSnap: !!peerSnap, applied, histAdded, pushed, keyCount }); } catch (e) {}
            return { ok: true, applied, histAdded, pushed, keyCount };
        } catch (e) {
            if (showFeedback) {
                toast(tr('settings.peer_sync_fail', 'Không thể đồng bộ với {app}', { app: peerName() }), 'error');
            }
            return { ok: false, error: String(e) };
        } finally {
            busy = false;
        }
    }

    function applyRowLabels() {
        const app = peerName();
        const tEl = document.getElementById('setting-peer-sync-title');
        const dEl = document.getElementById('setting-peer-sync-desc');
        if (tEl) tEl.textContent = tr('settings.peer_sync', 'Đồng bộ 2 chiều với {app}', { app });
        if (dEl) dEl.textContent = tr('settings.peer_sync_desc', 'Tự động gộp và đồng bộ an toàn danh sách phát, bài yêu thích, lịch sử nghe và cài đặt giữa 2 bản ứng dụng đã cài (luôn sao lưu trước khi ghi đè).', { app });
    }

    function init() {
        const row = document.getElementById('setting-peer-sync-row');
        const sw = document.getElementById('setting-peer-sync');
        if (!row || !sw) return;

        if (!isAvailable()) {
            row.style.display = 'none';
            return;
        }

        const ab = AB();
        row.style.display = 'flex';
        applyRowLabels();

        const isEnabled = () => {
            try { return !!ab.getPeerSyncEnabled(); } catch (e) { return false; }
        };
        sw.selected = isEnabled();

        sw.addEventListener('change', () => {
            const on = !!sw.selected;
            try { ab.setPeerSyncEnabled(on); } catch (e) {}
            if (on) {
                const res = runPeerSync('toggle', true);
                if (res && res.ok && res.applied > 0) {
                    setTimeout(() => { try { location.reload(); } catch (e) {} }, 900);
                }
            } else {
                toast(tr('settings.peer_sync_off', 'Đã tắt đồng bộ 2 chiều'), 'sync_disabled');
            }
        });

        // Luôn giữ snapshot cục bộ mới nhất (chỉ ghi nội bộ app này, không đụng app kia)
        // để khi bật đồng bộ ở app kia là kéo được dữ liệu ngay lập tức.
        function saveLocalOnlySnapshot() {
            try {
                const localData = readLocalStorageData();
                if (!Object.keys(localData).length) return;
                const localMeta = readLocalMeta();
                const payload = JSON.stringify({ v: 1, ts: Date.now(), data: localData, meta: localMeta });
                if (typeof ab.saveLocalSyncSnapshot === 'function') ab.saveLocalSyncSnapshot(payload);
            } catch (e) {}
        }

        // Đồng bộ tự động khi đang bật; nếu chưa bật thì vẫn lưu snapshot nội bộ để app kia đọc được
        if (isEnabled()) {
            setTimeout(() => runPeerSync('boot', false), 1200);
        } else {
            setTimeout(saveLocalOnlySnapshot, 1500);
        }

        document.addEventListener('visibilitychange', () => {
            if (isEnabled()) runPeerSync(document.hidden ? 'hide' : 'show', false);
            else if (document.hidden) saveLocalOnlySnapshot();
        });
        window.addEventListener('pagehide', () => {
            if (isEnabled()) runPeerSync('pagehide', false);
            else saveLocalOnlySnapshot();
        });
        setInterval(() => {
            if (!document.hidden && isEnabled()) runPeerSync('interval', false);
        }, 60000);

        // Cập nhật nhãn khi đổi ngôn ngữ
        const origLangObs = new MutationObserver(() => applyRowLabels());
        origLangObs.observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
    }

    window.__runPeerSync = runPeerSync;
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init, { once: true });
    } else {
        init();
    }
})();
