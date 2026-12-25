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
        'gs_done_md1'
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

            if (showFeedback) {
                toast(tr('settings.peer_sync_done', 'Đã đồng bộ 2 chiều với {app} ({n} mục cập nhật)', { app: peerName(), n: applied }), 'sync');
            }
            return { ok: true, applied, pushed, keyCount };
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

        // Đồng bộ tự động khi đang bật
        if (isEnabled()) {
            setTimeout(() => runPeerSync('boot', false), 1200);
        }

        document.addEventListener('visibilitychange', () => {
            if (!isEnabled()) return;
            runPeerSync(document.hidden ? 'hide' : 'show', false);
        });
        window.addEventListener('pagehide', () => {
            if (!isEnabled()) return;
            runPeerSync('pagehide', false);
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
