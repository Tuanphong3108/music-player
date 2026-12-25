/* ===== Đồng bộ 2 chiều thực sự (Shared File + Tombstone) giữa Media Player và Media Player MD1 ===== */
(function () {
    'use strict';

    const AB = () => window.AndroidBridge;
    const META_KEY_V2 = 'mp_sync_meta_v2';
    const META_KEY_V1 = 'mp_sync_meta_v1';
    const BACKUP_KEY = '__mp_sync_backup_v1';
    const LAST_SYNC_KEY = 'mp_last_sync_ts';
    const SKIP_EXACT = new Set([
        META_KEY_V2,
        META_KEY_V1,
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
    let lastKnownLocal = null; // Map<key, value> đang theo dõi để phát hiện thêm/sửa/xóa ngay khi dùng app
    let lastAppliedSharedTs = 0;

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

    // metaV2: { [key]: { ts: number, del: boolean } }
    function readLocalMetaV2() {
        try {
            const raw = localStorage.getItem(META_KEY_V2);
            if (raw) {
                const obj = JSON.parse(raw);
                if (obj && typeof obj === 'object') return obj;
            }
            // Chuyển đổi từ meta v1 nếu có
            const raw1 = localStorage.getItem(META_KEY_V1);
            if (raw1) {
                const o1 = JSON.parse(raw1);
                const out = {};
                if (o1 && typeof o1 === 'object') {
                    Object.keys(o1).forEach(k => {
                        const t = Number(o1[k]) || 0;
                        if (t > 0) out[k] = { ts: t, del: false };
                    });
                }
                return out;
            }
        } catch (e) {}
        return {};
    }

    function saveLocalMetaV2(meta) {
        try { localStorage.setItem(META_KEY_V2, JSON.stringify(meta || {})); } catch (e) {}
    }

    function safeJsonParse(raw) {
        try { return JSON.parse(raw); } catch (e) { return undefined; }
    }

    // Parse cả định dạng v2 ({ v: 2, updatedAt, keys: { k: { v, ts, del } } }) và v1 ({ v: 1, ts, data, meta })
    function parseState(raw) {
        if (!raw || typeof raw !== 'string') return null;
        try {
            const o = JSON.parse(raw);
            if (!o || typeof o !== 'object') return null;
            if (o.keys && typeof o.keys === 'object') {
                const keys = {};
                Object.keys(o.keys).forEach(k => {
                    if (shouldSkipKey(k)) return;
                    const e = o.keys[k];
                    if (!e || typeof e !== 'object') return;
                    keys[k] = {
                        v: e.del ? undefined : e.v,
                        ts: Number(e.ts) || Number(o.updatedAt) || 0,
                        del: !!e.del
                    };
                });
                return { updatedAt: Number(o.updatedAt) || 0, keys };
            }
            if (o.data && typeof o.data === 'object') {
                const keys = {};
                const tsDef = Number(o.ts) || 0;
                const m = (o.meta && typeof o.meta === 'object') ? o.meta : {};
                Object.keys(o.data).forEach(k => {
                    if (shouldSkipKey(k)) return;
                    const val = o.data[k];
                    if (val == null) return;
                    const kt = (m[k] && typeof m[k] === 'object') ? (Number(m[k].ts) || tsDef) : (Number(m[k]) || tsDef);
                    keys[k] = { v: val, ts: kt, del: false };
                });
                return { updatedAt: tsDef, keys };
            }
        } catch (e) {}
        return null;
    }

    function buildStatePayload(keysMap, now) {
        const clean = {};
        const dataV1 = {};
        const metaV1 = {};
        Object.keys(keysMap).forEach(k => {
            if (shouldSkipKey(k)) return;
            const e = keysMap[k];
            if (!e || typeof e !== 'object') return;
            const ts = Number(e.ts) || now;
            if (e.del) {
                clean[k] = { ts, del: true };
            } else if (e.v != null) {
                clean[k] = { v: e.v, ts, del: false };
                dataV1[k] = e.v;
                metaV1[k] = ts;
            }
        });
        return {
            v2Json: JSON.stringify({ v: 2, updatedAt: now, keys: clean }),
            v1Json: Object.keys(dataV1).length > 0 ? JSON.stringify({ v: 1, ts: now, data: dataV1, meta: metaV1 }) : ''
        };
    }

    // ===== Gộp 3 chiều: dùng bản gốc (lần đồng bộ trước) để biết bên nào THÊM, bên nào XÓA =====
    const BASE_KEY = 'mp_sync_base_v2';
    const BASE_KEYS = ['mp_liked_v1', 'mp_mobile_playlists_v1'];
    function readBase() {
        try { const o = JSON.parse(localStorage.getItem(BASE_KEY) || '{}'); return (o && typeof o === 'object') ? o : {}; } catch (e) { return {}; }
    }
    function saveBase(finalKeys) {
        try {
            const out = {};
            BASE_KEYS.forEach(k => { const e = finalKeys[k]; if (e && !e.del && e.v != null) out[k] = e.v; });
            localStorage.setItem(BASE_KEY, JSON.stringify(out));
        } catch (e) {}
    }
    function merge3Strings(baseRaw, aRaw, bRaw) {
        const base = safeJsonParse(baseRaw), a = safeJsonParse(aRaw), b = safeJsonParse(bRaw);
        if (!Array.isArray(base) || !Array.isArray(a) || !Array.isArray(b)) return null;
        const norm = (x) => String(x == null ? '' : x).trim();
        const low = (x) => norm(x).toLowerCase();
        const bs = new Set(base.map(low)), as = new Set(a.map(low)), bb = new Set(b.map(low));
        const removed = new Set();
        bs.forEach(k => { if (!as.has(k) || !bb.has(k)) removed.add(k); });
        const seen = new Set(), out = [];
        // Giữ thứ tự: bản a trước, rồi phần thêm mới của b
        a.concat(b).forEach(x => {
            const s = norm(x), l = s.toLowerCase();
            if (!s || seen.has(l) || removed.has(l)) return;
            seen.add(l); out.push(s);
        });
        return JSON.stringify(out);
    }
    function merge3Playlists(baseRaw, aRaw, bRaw, aTs, bTs) {
        const base = safeJsonParse(baseRaw), a = safeJsonParse(aRaw), b = safeJsonParse(bRaw);
        if (!Array.isArray(base) || !Array.isArray(a) || !Array.isArray(b)) return null;
        const idx = (arr) => { const m = new Map(); arr.forEach(p => { if (p && p.id != null) m.set(String(p.id), p); }); return m; };
        const mb = idx(base), ma = idx(a), mbb = idx(b);
        const removed = new Set();
        mb.forEach((_, id) => { if (!ma.has(id) || !mbb.has(id)) removed.add(id); });
        const ids = [];
        const seenId = new Set();
        a.concat(b).forEach(p => { if (p && p.id != null) { const id = String(p.id); if (!seenId.has(id)) { seenId.add(id); ids.push(id); } } });
        const out = [];
        ids.forEach(id => {
            if (removed.has(id)) return;
            const pa = ma.get(id), pb = mbb.get(id), p0 = mb.get(id);
            if (pa && !pb) { out.push(pa); return; }
            if (pb && !pa) { out.push(pb); return; }
            const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
            if (same(pa, pb)) { out.push(pa); return; }
            if (p0 && same(pa, p0)) { out.push(pb); return; }   // chỉ b sửa
            if (p0 && same(pb, p0)) { out.push(pa); return; }   // chỉ a sửa
            const tA = Number(pa.updatedAt) || aTs || 0, tB = Number(pb.updatedAt) || bTs || 0;
            const newer = tB > tA ? pb : pa, older = tB > tA ? pa : pb;
            const merged = Object.assign({}, older, newer);
            if (merged.mode !== 'smart' && (Array.isArray(pa.trackKeys) || Array.isArray(pb.trackKeys))) {
                const bk = new Set((p0 && Array.isArray(p0.trackKeys) ? p0.trackKeys : []).map(x => String(x).toLowerCase()));
                const ka = new Set((Array.isArray(pa.trackKeys) ? pa.trackKeys : []).map(x => String(x).toLowerCase()));
                const kb = new Set((Array.isArray(pb.trackKeys) ? pb.trackKeys : []).map(x => String(x).toLowerCase()));
                const rem = new Set(); bk.forEach(k => { if (!ka.has(k) || !kb.has(k)) rem.add(k); });
                const seen = new Set(), keys = [];
                (Array.isArray(pa.trackKeys) ? pa.trackKeys : []).concat(Array.isArray(pb.trackKeys) ? pb.trackKeys : []).forEach(k => {
                    const l = String(k).toLowerCase();
                    if (!k || seen.has(l) || rem.has(l)) return;
                    seen.add(l); keys.push(k);
                });
                merged.trackKeys = keys;
            }
            out.push(merged);
        });
        return JSON.stringify(out);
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

    function mergeAiConfig(aRaw, bRaw, tA, tB) {
        const a = safeJsonParse(aRaw);
        const b = safeJsonParse(bRaw);
        if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return null;
        const newer = tB > tA ? b : a;
        const older = tB > tA ? a : b;
        const out = Object.assign({}, older, newer);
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
        Object.keys(a).forEach(k => { if (isEmptyValue(out[k]) && !isEmptyValue(a[k])) out[k] = a[k]; });
        Object.keys(b).forEach(k => { if (isEmptyValue(out[k]) && !isEmptyValue(b[k])) out[k] = b[k]; });
        return JSON.stringify(out);
    }

    // Gộp 2 bản ghi (aEntry là bản chuẩn hiện tại, bEntry là bản đến mới) có hỗ trợ tombstone (del: true)
    function resolveEntry(k, aEntry, bEntry, allowSmartMerge) {
        if (!aEntry && !bEntry) return null;
        if (aEntry && !bEntry) return aEntry;
        if (!aEntry && bEntry) return bEntry;

        const tA = Number(aEntry.ts) || 0;
        const tB = Number(bEntry.ts) || 0;
        const delA = !!aEntry.del;
        const delB = !!bEntry.del;

        if (delA && delB) return { ts: Math.max(tA, tB), del: true };
        if (delB && !delA) {
            return tB > tA ? { ts: tB, del: true } : aEntry;
        }
        if (delA && !delB) {
            return tA >= tB ? { ts: tA, del: true } : bEntry;
        }

        const a = aEntry.v;
        const b = bEntry.v;
        if (isEmptyValue(b) && !isEmptyValue(a)) return aEntry;
        if (isEmptyValue(a) && !isEmptyValue(b)) return bEntry;
        if (a === b) return { v: a, ts: Math.max(tA, tB), del: false };

        if (allowSmartMerge) {
            const baseRaw = readBase()[k];
            if (baseRaw != null && (k === 'mp_liked_v1' || k === 'mp_mobile_playlists_v1')) {
                const m3 = (k === 'mp_liked_v1') ? merge3Strings(baseRaw, a, b) : merge3Playlists(baseRaw, a, b, tA, tB);
                if (m3 !== null) return { v: m3, ts: Math.max(tA, tB), del: false };
            }
            if (k === 'mp_liked_v1') {
                // Chưa có bản gốc: union cho an toàn (không mất bài)
                // Nếu chênh lệch thời gian nhỏ (2 bên cùng sửa gần nhau) thì union để khỏi mất bài
                {
                    const m = mergeLikedArrays(a, b);
                    if (m !== null) return { v: m, ts: Math.max(tA, tB), del: false };
                }
            }
            if (k === 'mp_mobile_playlists_v1') {
                if (Math.abs(tA - tB) < 60000) {
                    const m = mergePlaylists(a, b, tA, tB);
                    if (m !== null) return { v: m, ts: Math.max(tA, tB), del: false };
                }
            }
            if (k === 'mp_ai_lyric_trans_v1' || k === 'mp_gemini_models_v1') {
                const m = mergeObjectUnion(a, b, tA, tB);
                if (m !== null) return { v: m, ts: Math.max(tA, tB), del: false };
            }
            if (k === 'mp_ai_integration_v1') {
                const m = mergeAiConfig(a, b, tA, tB);
                if (m !== null) return { v: m, ts: Math.max(tA, tB), del: false };
            }
        }

        if (!isEmptyCollectionJson(a) && isEmptyCollectionJson(b) && tB <= tA) return aEntry;
        if (tB > tA) return { v: b, ts: tB, del: false };
        return { v: a, ts: tA, del: false };
    }

    // So sánh dữ liệu nhận từ app kia với dữ liệu hiện có TRƯỚC khi ghi đè. Trả về lý do chặn, hoặc '' nếu an toàn.
    const SHRINK_GUARD_MIN = 5;
    function countItems(v) {
        if (Array.isArray(v)) return v.length;
        if (v && typeof v === 'object') return Object.keys(v).length;
        return -1;
    }
    function sameJson(a, b) {
        if (a === b) return true;
        const pa = safeJsonParse(a), pb = safeJsonParse(b);
        if (pa === undefined || pb === undefined) return false;
        try { return JSON.stringify(pa) === JSON.stringify(pb); } catch (e) { return false; }
    }
    function checkIncoming(k, localVal, incomingVal) {
        if (localVal == null) return '';
        if (sameJson(localVal, incomingVal)) return 'same';
        const pl = safeJsonParse(localVal);
        const pi = safeJsonParse(incomingVal);
        // Dữ liệu cục bộ là JSON hợp lệ nhưng bản nhận về hỏng -> không ghi
        if (pl !== undefined && pl !== null && typeof pl === 'object' && pi === undefined) return 'corrupt';
        // Thích/playlist đã được gộp 3 chiều theo bản gốc nên việc giảm số mục là chủ ý (xóa), không chặn
        if (BASE_KEYS.indexOf(k) >= 0 && readBase()[k] != null) return '';
        const cl = countItems(pl), ci = countItems(pi);
        if (cl >= 0 && ci >= 0) {
            // Bản nhận về rỗng trong khi bản hiện có còn dữ liệu
            if (ci === 0 && cl > 0) return 'empty';
            // Bị rút mạnh số mục (mất hơn nửa) -> nghi ngờ ghi nhầm, giữ bản hiện có
            if (cl >= SHRINK_GUARD_MIN && ci < cl / 2) return 'shrink';
        }
        return '';
    }

    // Phát hiện mọi thay đổi cục bộ (thêm, sửa, xóa) kể từ lần theo dõi trước
    function captureLocalDiff(localData, localMeta, now) {
        let dirtyCount = 0;
        const localEntries = {};
        if (!lastKnownLocal) {
            // Lần đầu boot: giữ nguyên timestamp cũ từ localMeta (không đè timestamp mới giả tạo lên dữ liệu cũ)
            Object.keys(localData).forEach(k => {
                const m = localMeta[k];
                const ts = (m && !m.del && Number(m.ts) > 0) ? Number(m.ts) : 0;
                localEntries[k] = { v: localData[k], ts, del: false };
            });
            Object.keys(localMeta).forEach(k => {
                if (shouldSkipKey(k)) return;
                if (localMeta[k] && localMeta[k].del && !Object.prototype.hasOwnProperty.call(localData, k)) {
                    localEntries[k] = { ts: Number(localMeta[k].ts) || 0, del: true };
                }
            });
            return { localEntries, dirtyCount: 0 };
        }

        // So sánh với lastKnownLocal để gán timestamp = now cho đúng các key vừa được thêm/sửa/xóa
        Object.keys(localData).forEach(k => {
            const val = localData[k];
            const prev = lastKnownLocal[k];
            const m = localMeta[k];
            if (prev === undefined || prev !== val) {
                localEntries[k] = { v: val, ts: now, del: false };
                dirtyCount++;
            } else {
                const ts = (m && !m.del && Number(m.ts) > 0) ? Number(m.ts) : 0;
                localEntries[k] = { v: val, ts, del: false };
            }
        });
        Object.keys(lastKnownLocal).forEach(k => {
            if (!Object.prototype.hasOwnProperty.call(localData, k)) {
                localEntries[k] = { ts: now, del: true };
                dirtyCount++;
            }
        });
        // Giữ lại các tombstone cũ chưa bị ghi đè
        Object.keys(localMeta).forEach(k => {
            if (shouldSkipKey(k)) return;
            if (!Object.prototype.hasOwnProperty.call(localEntries, k) && localMeta[k] && localMeta[k].del) {
                localEntries[k] = { ts: Number(localMeta[k].ts) || 0, del: true };
            }
        });
        return { localEntries, dirtyCount };
    }

    function readSharedAndFallbackStates() {
        const ab = AB();
        let sharedState = null;
        let localSnap = null;
        let peerSnap = null;
        let sharedSupported = false;
        try {
            if (ab && typeof ab.getSharedSyncPath === 'function') {
                sharedSupported = !!ab.getSharedSyncPath();
            }
            if (ab && typeof ab.readSharedSyncState === 'function') {
                sharedState = parseState(ab.readSharedSyncState());
            }
        } catch (e) {}
        try {
            if (ab && typeof ab.readLocalSyncSnapshot === 'function') {
                localSnap = parseState(ab.readLocalSyncSnapshot());
            }
        } catch (e) {}
        try {
            if (ab && typeof ab.readPeerSyncData === 'function') {
                peerSnap = parseState(ab.readPeerSyncData());
            }
        } catch (e) {}
        return { sharedState, localSnap, peerSnap, sharedSupported };
    }

    function writeStatesOut(keysMap, now) {
        const ab = AB();
        if (!ab) return { sharedWrote: false, pushed: false };
        const { v2Json, v1Json } = buildStatePayload(keysMap, now);
        let sharedWrote = false;
        let pushed = false;
        try {
            if (typeof ab.writeSharedSyncState === 'function') {
                sharedWrote = !!ab.writeSharedSyncState(v2Json);
            }
        } catch (e) {}
        if (v1Json) {
            try {
                if (typeof ab.saveLocalSyncSnapshot === 'function') ab.saveLocalSyncSnapshot(v1Json);
            } catch (e) {}
            try {
                if (typeof ab.pushPeerSyncData === 'function') pushed = !!ab.pushPeerSyncData(v1Json);
            } catch (e) {}
        }
        return { sharedWrote, pushed };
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
            const curBlob = await window.__wallpaperIO.get();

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
        if (!showFeedback && reason !== 'live_write' && now - lastRunAt < 2000) {
            return { ok: false, reason: 'throttled' };
        }

        busy = true;
        lastRunAt = now;
        try {
            const localData = readLocalStorageData();
            const localMeta = readLocalMetaV2();
            const { localEntries, dirtyCount } = captureLocalDiff(localData, localMeta, now);

            const { sharedState, localSnap, peerSnap, sharedSupported } = readSharedAndFallbackStates();

            // Gộp nguồn từ xa theo thứ tự ưu tiên: peerSnap -> localSnap -> sharedState (sharedState là nguồn chung chính)
            const remoteKeys = {};
            const mergeRemote = (st) => {
                if (!st || !st.keys) return;
                Object.keys(st.keys).forEach(k => {
                    if (shouldSkipKey(k)) return;
                    remoteKeys[k] = resolveEntry(k, remoteKeys[k], st.keys[k], true);
                });
            };
            mergeRemote(peerSnap);
            mergeRemote(localSnap);
            mergeRemote(sharedState);

            // So sánh từng key giữa cục bộ và file chung: ghi mới HOẶC loại bỏ theo tombstone
            const allKeys = new Set([...Object.keys(localEntries), ...Object.keys(remoteKeys)]);
            const finalKeys = {};
            let appliedWrites = 0;
            let appliedDeletes = 0;
            let needRemoteWrite = dirtyCount > 0 || !sharedState;

            const toWrite = [];
            const skippedKeys = [];
            const toDelete = [];
            allKeys.forEach(k => {
                if (shouldSkipKey(k)) return;
                const le = localEntries[k];
                const re = remoteKeys[k];
                const winner = resolveEntry(k, le, re, true);
                if (!winner) return;
                finalKeys[k] = winner;

                if (winner.del) {
                    if (Object.prototype.hasOwnProperty.call(localData, k)) {
                        toDelete.push(k);
                    }
                    if (!re || !re.del || (Number(winner.ts) || 0) > (Number(re.ts) || 0)) {
                        needRemoteWrite = true;
                    }
                } else {
                    if (localData[k] !== winner.v) {
                        const why = checkIncoming(k, localData[k], winner.v);
                        if (why === 'same') {
                            // Nội dung giống nhau (chỉ khác cách viết): không cần ghi
                        } else if (why) {
                            // Nghi ngờ ghi nhầm: giữ nguyên bản hiện có và để nó được đẩy sang app kia
                            skippedKeys.push(k + ':' + why);
                            finalKeys[k] = { v: localData[k], ts: now, del: false };
                            needRemoteWrite = true;
                            return;
                        } else {
                            toWrite.push([k, winner.v]);
                        }
                    }
                    if (!re || re.del || re.v !== winner.v || (Number(winner.ts) || 0) > (Number(re.ts) || 0)) {
                        needRemoteWrite = true;
                    }
                }
            });

            // Sao lưu localStorage cũ trước khi áp dụng cập nhật/xóa từ app kia
            if ((toWrite.length > 0 || toDelete.length > 0) && Object.keys(localData).length > 0) {
                try {
                    localStorage.setItem(BACKUP_KEY, JSON.stringify({ ts: now, data: localData }));
                } catch (e) {}
            }

            // Áp dụng ghi mới / sửa đổi
            toWrite.forEach(([k, val]) => {
                try {
                    localStorage.setItem(k, val);
                    appliedWrites++;
                } catch (e) {}
            });

            // Áp dụng loại bỏ (chỉ xóa khi có tombstone mới hơn từ bên kia)
            toDelete.forEach(k => {
                try {
                    localStorage.removeItem(k);
                    appliedDeletes++;
                } catch (e) {}
            });

            // Làm mới trạng thái trong bộ nhớ (UI) cho dữ liệu vừa nhận từ app kia, tránh việc app ghi đè lại bằng bản cũ
            if (appliedWrites + appliedDeletes > 0) {
                try { if (typeof window.__reloadLikedFromStorage === 'function') window.__reloadLikedFromStorage(); } catch (e) {}
                try {
                    const ks = toWrite.map(x => x[0]).concat(toDelete);
                    document.dispatchEvent(new CustomEvent('mp-peer-sync-applied', { detail: { keys: ks, reason } }));
                } catch (e) {}
            }

            // Lưu meta v2 + cập nhật mốc lastKnownLocal mới nhất
            const nextMeta = {};
            Object.keys(finalKeys).forEach(k => {
                nextMeta[k] = { ts: Number(finalKeys[k].ts) || now, del: !!finalKeys[k].del };
            });
            saveLocalMetaV2(nextMeta);
            saveBase(finalKeys);
            lastKnownLocal = readLocalStorageData();
            try { localStorage.setItem(LAST_SYNC_KEY, String(now)); } catch (e) {}

            // Luôn ghi vào file dùng chung khi có thay đổi cục bộ hoặc file chung chưa có/chưa đồng bộ
            let sharedWrote = false;
            let pushed = false;
            if (needRemoteWrite && Object.keys(finalKeys).length > 0) {
                const wr = writeStatesOut(finalKeys, now);
                sharedWrote = wr.sharedWrote;
                pushed = wr.pushed;
            }
            if (sharedState && sharedState.updatedAt > lastAppliedSharedTs) {
                lastAppliedSharedTs = sharedState.updatedAt;
            }

            // Đồng bộ lịch sử nghe nhạc native (union-only an toàn, có shared_history.mepl) + hình nền
            let histAdded = 0;
            if (reason !== 'live_write') {
                try {
                    if (typeof ab.syncListeningHistoryTwoWay === 'function') {
                        const hr = JSON.parse(ab.syncListeningHistoryTwoWay() || '{}');
                        if (hr && hr.added > 0) histAdded = hr.added;
                    }
                } catch (e) {}
                try { syncWallpaperTwoWay(); } catch (e) {}
            }

            const totalChanged = appliedWrites + appliedDeletes + histAdded;
            if (showFeedback) {
                if (totalChanged > 0) {
                    toast(tr('settings.peer_sync_done', 'Đã đồng bộ 2 chiều với {app} ({n} mục cập nhật)', { app: peerName(), n: totalChanged }), 'sync');
                } else if ((sharedWrote || pushed) && Object.keys(finalKeys).length > 0) {
                    toast(tr('settings.peer_sync_pushed', 'Đã gửi {n} mục sang {app}', { app: peerName(), n: Object.keys(finalKeys).length }), 'sync');
                } else if (!sharedState && !peerSnap) {
                    toast(tr('settings.peer_sync_empty_peer', '{app} chưa có bản sao dữ liệu — hãy mở {app} một lần rồi thử lại', { app: peerName() }), 'info');
                } else {
                    toast(tr('settings.peer_sync_done', 'Đã đồng bộ 2 chiều với {app} ({n} mục cập nhật)', { app: peerName(), n: 0 }), 'sync');
                }
            }
            try {
                console.log('[PeerSync v2]', {
                    reason,
                    sharedSupported,
                    sharedWrote,
                    pushed,
                    dirtyCount,
                    appliedWrites,
                    appliedDeletes,
                    histAdded,
                    skipped: skippedKeys,
                    totalKeys: Object.keys(finalKeys).length
                });
            } catch (e) {}
            return { ok: true, applied: appliedWrites + appliedDeletes, appliedWrites, appliedDeletes, histAdded, sharedWrote, pushed, sharedSupported };
        } catch (e) {
            if (showFeedback) {
                toast(tr('settings.peer_sync_fail', 'Không thể đồng bộ với {app}', { app: peerName() }), 'error');
            }
            return { ok: false, error: String(e) };
        } finally {
            busy = false;
        }
    }

    // Theo dõi liên tục khi người dùng đang dùng app: hễ có key thêm/sửa/xóa là ghi thẳng vào file dùng chung
    function checkLiveLocalChanges() {
        if (busy || !lastKnownLocal) return;
        const cur = readLocalStorageData();
        let changed = false;
        const curKeys = Object.keys(cur);
        const prevKeys = Object.keys(lastKnownLocal);
        if (curKeys.length !== prevKeys.length) {
            changed = true;
        } else {
            for (let i = 0; i < curKeys.length; i++) {
                const k = curKeys[i];
                if (lastKnownLocal[k] !== cur[k]) { changed = true; break; }
            }
        }
        if (changed) {
            runPeerSync('live_write', false);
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

        function saveLocalOnlySnapshot() {
            try {
                const localData = readLocalStorageData();
                if (!Object.keys(localData).length) return;
                const localMeta = readLocalMetaV2();
                const now = Date.now();
                const entries = {};
                Object.keys(localData).forEach(k => {
                    const m = localMeta[k];
                    entries[k] = { v: localData[k], ts: (m && Number(m.ts)) || now, del: false };
                });
                const { v1Json } = buildStatePayload(entries, now);
                if (v1Json && typeof ab.saveLocalSyncSnapshot === 'function') ab.saveLocalSyncSnapshot(v1Json);
            } catch (e) {}
        }

        if (isEnabled()) {
            setTimeout(() => runPeerSync('boot', false), 1000);
        } else {
            setTimeout(saveLocalOnlySnapshot, 1500);
        }

        // Mỗi khi vào app hoặc rời app: so sánh 2 chiều (ghi mới + loại bỏ tombstone) & ghi file dùng chung
        document.addEventListener('visibilitychange', () => {
            if (isEnabled()) runPeerSync(document.hidden ? 'hide' : 'show', false);
            else if (document.hidden) saveLocalOnlySnapshot();
        });
        window.addEventListener('pagehide', () => {
            if (isEnabled()) runPeerSync('pagehide', false);
            else saveLocalOnlySnapshot();
        });

        // Ghi live mỗi 2.5s khi người dùng đang thao tác trong app
        setInterval(() => {
            if (!document.hidden && isEnabled()) checkLiveLocalChanges();
        }, 2500);

        // Định kỳ kiểm tra file dùng chung phòng trường hợp app kia cập nhật khi đang chạy song song
        setInterval(() => {
            if (!document.hidden && isEnabled()) runPeerSync('interval', false);
        }, 30000);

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
