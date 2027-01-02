/* ===== MOBILE HOME TAB (PixelPlayer-inspired, Material 3 Expressive, Native Android App only) ===== */
(function initMobileHomeModule() {
    'use strict';

    const isNativeAndroid = !!(window.IS_ANDROID_APP || document.documentElement.classList.contains('is-android-app'));
    const paneHome = document.getElementById('m-pane-home');
    if (!paneHome || !isNativeAndroid) {
        // Native Android app only: hide Home tab/pane and Developer Recreate Daily Mix row on Web/PC
        try {
            const homeTabBtn = document.querySelector('#m-lib-tabs .m-lib-tab[data-mlib="home"]');
            if (homeTabBtn) homeTabBtn.style.display = 'none';
            if (paneHome) {
                paneHome.classList.remove('active');
                paneHome.style.display = 'none';
            }
            const devRow = document.getElementById('dev-recreate-daily-mix-row');
            if (devRow) devRow.style.display = 'none';
        } catch (e) {}
        return;
    }

    const HISTORY_KEY = 'mp_listening_history_v1';
    const DAILY_MIX_KEY = 'mp_daily_mix_cache_v1';
    const STATS_KEY = 'mp_mobile_play_stats_v1';
    const AI_CFG_KEY = 'mp_ai_integration_v1';
    // Unlimited listening history stored in Android app-internal listening_history.mepl
    const LS_RECENT_BACKUP_LIMIT = 400; // Lightweight mirror in localStorage as instant boot fallback

    // Navigation & UI state inside Home tab
    let collageSeed = (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;
    let cachedCollageSeed = null;
    let cachedCollageItems = null;
    let view = 'main'; // 'main' | 'daily_mix' | 'stats'

    function pickNextCollageLayout() {
        window.__mhCollageEnter = true;
        collageSeed = ((collageSeed * 1664525 + 1013904223) ^ (Date.now() & 0xffff)) >>> 0;
        cachedCollageItems = null;
    }

    // Procedural collision-free M3 Expressive collage generator (no fixed presets)
    function generateDynamicCollage(count, seed) {
        if (cachedCollageItems && cachedCollageSeed === seed && cachedCollageItems.length === count) {
            return cachedCollageItems;
        }
        const W = 340;
        const H = 316;
        const PAD = 6;
        const GAP = 8;

        // Deterministic PRNG (Mulberry32) per seed
        let s = (seed || 1) >>> 0;
        const rnd = () => {
            s = (s + 0x6D2B79F5) >>> 0;
            let t = Math.imul(s ^ (s >>> 15), 1 | s);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
        const range = (min, max) => min + rnd() * (max - min);
        const pick = (arr) => arr[Math.floor(rnd() * arr.length)];

        const SHAPE_DEFS = [
            { cls: 'mh-shape-circle',   aspect: [1, 1],       rot: [0, 0],     counterRot: false },
            { cls: 'mh-shape-squircle', aspect: [1, 1],       rot: [-16, 16],  counterRot: false },
            { cls: 'mh-shape-cookie6',  aspect: [1, 1],       rot: [-14, 14],  counterRot: false },
            { cls: 'mh-shape-cookie8',  aspect: [1, 1],       rot: [-12, 12],  counterRot: false },
            { cls: 'mh-shape-pill',     aspect: [0.68, 0.78], rot: [-28, 28],  counterRot: true  },
            { cls: 'mh-shape-pill',     aspect: [1.35, 1.65], rot: [-16, 16],  counterRot: false },
            { cls: 'mh-shape-card',     aspect: [0.76, 0.88], rot: [-12, 12],  counterRot: false },
            { cls: 'mh-shape-card',     aspect: [1.18, 1.38], rot: [-12, 12],  counterRot: false }
        ];

        // Visual size hierarchy (hero -> medium -> accent) shuffled across the 5 tracks
        const sizeTiers = [
            [126, 144],
            [102, 118],
            [92, 108],
            [78, 96],
            [64, 82]
        ];

        // Track indices shuffled so the largest shape isn't always track 0
        const order = Array.from({ length: count }, (_, i) => i);
        for (let i = order.length - 1; i > 0; i--) {
            const j = Math.floor(rnd() * (i + 1));
            [order[i], order[j]] = [order[j], order[i]];
        }

        const rotBBox = (w, h, deg) => {
            const rad = Math.abs(deg) * Math.PI / 180;
            const c = Math.cos(rad);
            const sn = Math.sin(rad);
            return { bw: w * c + h * sn, bh: w * sn + h * c };
        };

        const items = new Array(count);
        const placed = [];

        // Keep track of used shape classes to encourage variety
        const usedCls = new Map();

        for (let step = 0; step < count; step++) {
            const trackIdx = order[step];
            const tier = sizeTiers[Math.min(step, sizeTiers.length - 1)];
            // Pick shape (prefer shapes not used twice already)
            let def = pick(SHAPE_DEFS);
            for (let t = 0; t < 5; t++) {
                const cand = pick(SHAPE_DEFS);
                if ((usedCls.get(cand.cls) || 0) < 2) { def = cand; break; }
            }
            usedCls.set(def.cls, (usedCls.get(def.cls) || 0) + 1);

            const base = range(tier[0], tier[1]);
            const asp = range(def.aspect[0], def.aspect[1]);
            let w = Math.round(base * Math.sqrt(asp));
            let h = Math.round(base / Math.sqrt(asp));
            // Keep dimensions reasonable inside container
            w = Math.max(54, Math.min(162, w));
            h = Math.max(54, Math.min(168, h));

            const rot = (def.rot[0] === 0 && def.rot[1] === 0) ? 0 : Math.round(range(def.rot[0], def.rot[1]));
            const { bw, bh } = rotBBox(w, h, rot);

            // Sample candidate positions to find the cleanest non-overlapping spot
            let bestCx = W / 2;
            let bestCy = H / 2;
            let bestPenalty = Infinity;

            const minCx = PAD + bw / 2;
            const maxCx = Math.max(minCx, W - PAD - bw / 2);
            const minCy = PAD + bh / 2;
            const maxCy = Math.max(minCy, H - PAD - bh / 2);

            for (let attempt = 0; attempt < 48; attempt++) {
                const cx = range(minCx, maxCx);
                const cy = range(minCy, maxCy);
                let penalty = 0;
                for (let k = 0; k < placed.length; k++) {
                    const o = placed[k];
                    const ox = (bw / 2 + o.bw / 2 + GAP) - Math.abs(cx - o.cx);
                    const oy = (bh / 2 + o.bh / 2 + GAP) - Math.abs(cy - o.cy);
                    if (ox > 0 && oy > 0) {
                        penalty += ox * oy + 500;
                    }
                }
                // Slight preference for balanced spread across the canvas
                const edgeDist = Math.min(cx - minCx, maxCx - cx, cy - minCy, maxCy - cy);
                penalty -= edgeDist * 0.05;
                if (penalty < bestPenalty) {
                    bestPenalty = penalty;
                    bestCx = cx;
                    bestCy = cy;
                    if (penalty <= 0) break;
                }
            }

            const node = {
                trackIdx,
                cls: def.cls,
                w, h, rot,
                counterRot: def.counterRot && Math.abs(rot) >= 14,
                bw, bh,
                cx: bestCx,
                cy: bestCy,
                z: step + 1
            };
            placed.push(node);
            items[trackIdx] = node;
        }

        // Iterative separation + strict boundary clamping (shrink gently if needed so 0 overlap is guaranteed)
        const clampNode = (n) => {
            const minCx = PAD + n.bw / 2;
            const maxCx = Math.max(minCx, W - PAD - n.bw / 2);
            const minCy = PAD + n.bh / 2;
            const maxCy = Math.max(minCy, H - PAD - n.bh / 2);
            n.cx = Math.min(maxCx, Math.max(minCx, n.cx));
            n.cy = Math.min(maxCy, Math.max(minCy, n.cy));
        };

        for (let round = 0; round < 6; round++) {
            let hadOverlap = false;
            for (let iter = 0; iter < 50; iter++) {
                hadOverlap = false;
                for (let i = 0; i < placed.length; i++) {
                    for (let j = i + 1; j < placed.length; j++) {
                        const a = placed[i];
                        const b = placed[j];
                        const dx = b.cx - a.cx;
                        const dy = b.cy - a.cy;
                        const ox = (a.bw / 2 + b.bw / 2 + GAP) - Math.abs(dx);
                        const oy = (a.bh / 2 + b.bh / 2 + GAP) - Math.abs(dy);
                        if (ox > 0 && oy > 0) {
                            hadOverlap = true;
                            if (ox < oy) {
                                const push = (ox / 2) + 0.5;
                                const dir = dx >= 0 ? 1 : -1;
                                a.cx -= dir * push;
                                b.cx += dir * push;
                            } else {
                                const push = (oy / 2) + 0.5;
                                const dir = dy >= 0 ? 1 : -1;
                                a.cy -= dir * push;
                                b.cy += dir * push;
                            }
                            clampNode(a);
                            clampNode(b);
                        }
                    }
                }
                if (!hadOverlap) break;
            }
            if (!hadOverlap) break;
            // Still tight: scale all pieces down 6% and relax again
            for (let i = 0; i < placed.length; i++) {
                const n = placed[i];
                n.w = Math.max(46, Math.round(n.w * 0.94));
                n.h = Math.max(46, Math.round(n.h * 0.94));
                const bb = rotBBox(n.w, n.h, n.rot);
                n.bw = bb.bw;
                n.bh = bb.bh;
                clampNode(n);
            }
        }

        // Convert to percentage coordinates relative to virtual 340x316 canvas
        const result = items.map(n => ({
            cls: n.cls,
            leftPct: (((n.cx - n.w / 2) / W) * 100).toFixed(2),
            topPct: (((n.cy - n.h / 2) / H) * 100).toFixed(2),
            widthPct: ((n.w / W) * 100).toFixed(2),
            heightPct: ((n.h / H) * 100).toFixed(2),
            rot: n.rot,
            counterRot: n.counterRot,
            iconSize: Math.max(22, Math.min(54, Math.round(Math.min(n.w, n.h) * 0.42))),
            z: n.z
        }));

        cachedCollageSeed = seed;
        cachedCollageItems = result;
        return result;
    }
    let statsRange = 'week'; // 'today' | 'week' | 'month' | 'year' | 'all'
    let timelineMetric = 'time'; // 'time' | 'plays' | 'avg'
    let topCategory = 'song'; // 'song' | 'album' | 'artist' | 'genre'
    let aiSheetOpen = false;
    let aiGenerating = false;
    let pageOverlay = null;
    let pageCloseTimer = 0;
    let aiScrim = null;
    let aiCloseTimer = 0;

    function ensurePageOverlay() {
        if (pageOverlay && document.body.contains(pageOverlay)) return pageOverlay;
        pageOverlay = document.getElementById('mh-page-overlay');
        if (!pageOverlay) {
            pageOverlay = document.createElement('div');
            pageOverlay.id = 'mh-page-overlay';
            pageOverlay.setAttribute('aria-hidden', 'true');
            document.body.appendChild(pageOverlay);
        }
        return pageOverlay;
    }

    function ensureAiScrim() {
        if (aiScrim && document.body.contains(aiScrim)) return aiScrim;
        aiScrim = document.getElementById('mh-ai-scrim');
        if (!aiScrim) {
            aiScrim = document.createElement('div');
            aiScrim.id = 'mh-ai-scrim';
            aiScrim.className = 'mh-sheet-scrim';
            aiScrim.setAttribute('aria-hidden', 'true');
            document.body.appendChild(aiScrim);
        }
        return aiScrim;
    }

    function openSubpage(targetView) {
        const wasOpen = view !== 'main' && pageOverlay && pageOverlay.classList.contains('open');
        view = targetView;
        clearTimeout(pageCloseTimer);
        const ov = ensurePageOverlay();
        renderSubpageContent(ov, false);
        ov.setAttribute('aria-hidden', 'false');
        if (!wasOpen) {
            ov.scrollTop = 0;
            ov.classList.remove('open');
            void ov.offsetWidth;
            requestAnimationFrame(() => ov.classList.add('open'));
        }
    }

    function closeSubpage() {
        if (aiSheetOpen) closeAiSheet();
        if (!pageOverlay || !pageOverlay.classList.contains('open')) {
            view = 'main';
            return;
        }
        view = 'main';
        pageOverlay.classList.remove('open');
        pageOverlay.setAttribute('aria-hidden', 'true');
        clearTimeout(pageCloseTimer);
        pageCloseTimer = setTimeout(() => {
            if (view === 'main' && pageOverlay) pageOverlay.innerHTML = '';
        }, 360);
    }

    function openAiSheet() {
        clearTimeout(aiCloseTimer);
        aiSheetOpen = true;
        const scrim = ensureAiScrim();
        scrim.innerHTML = renderAiSheetBoxHtml();
        bindAiSheetEvents(scrim);
        scrim.setAttribute('aria-hidden', 'false');
        scrim.classList.remove('open');
        void scrim.offsetWidth;
        requestAnimationFrame(() => scrim.classList.add('open'));
    }

    function closeAiSheet() {
        aiSheetOpen = false;
        if (!aiScrim) return;
        aiScrim.classList.remove('open');
        aiScrim.setAttribute('aria-hidden', 'true');
        clearTimeout(aiCloseTimer);
        aiCloseTimer = setTimeout(() => {
            if (!aiSheetOpen && aiScrim) aiScrim.innerHTML = '';
        }, 340);
    }

    // Active listening session tracker
    let sessionTrackKey = '';
    let sessionMeta = null;
    let sessionStartedAt = 0;
    let sessionListenedSec = 0;
    let lastTickMs = 0;

    const curLang = () => {
        try {
            const l = localStorage.getItem('settings_language') || document.documentElement.lang || '';
            if (l === 'zh-TW') return 'zh-TW';
            if (l === 'zh-CN' || /^zh/i.test(l)) return 'zh-CN';
            return /^en/i.test(l) ? 'en' : 'vi';
        } catch (e) { return 'vi'; }
    };
    const isEn = () => curLang() === 'en';
    const curLocale = () => {
        const l = curLang();
        return l === 'zh-TW' ? 'zh-TW' : l === 'zh-CN' ? 'zh-CN' : l === 'en' ? 'en-US' : 'vi-VN';
    };
    const T = (vi, en, cn, tw) => {
        const l = curLang();
        if (l === 'zh-TW') return tw !== undefined ? tw : (cn !== undefined ? cn : (window.__phrase ? window.__phrase(vi, en) : en));
        if (l === 'zh-CN') return cn !== undefined ? cn : (window.__phrase ? window.__phrase(vi, en) : en);
        return l === 'en' ? en : vi;
    };
    const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

    const keyOf = (t) => {
        if (window.__plApi && typeof window.__plApi.key === 'function') return window.__plApi.key(t);
        return String((t && (t.nativeLocation || t.rawName || t.name)) || '').toLowerCase();
    };
    const isTrackLiked = (t) => {
        if (!t) return false;
        try {
            if (typeof window.__isLiked === 'function') return !!window.__isLiked(t);
        } catch (e) {}
        try {
            const arr = JSON.parse(localStorage.getItem('mp_liked_v1') || '[]');
            if (Array.isArray(arr)) return arr.includes(keyOf(t));
        } catch (e) {}
        return false;
    };
    const getPool = () => {
        try {
            if (window.__plApi && typeof window.__plApi.pool === 'function') {
                const p = window.__plApi.pool();
                if (Array.isArray(p)) return p;
            }
        } catch (e) {}
        return Array.isArray(window.playlist) ? window.playlist : [];
    };

    // ===== UNLIMITED NATIVE ANDROID LISTENING HISTORY ENGINE (internal listening_history.mepl) =====
    let historyMem = null; // Array of { ts, sec, k, t, ar, al, g, p, src }
    let historySaveTimer = 0;

    const SRC_TO_CODE = { web: 0, native_bg: 1, quick_play: 2 };
    const CODE_TO_SRC = ['web', 'native_bg', 'quick_play'];

    function packHistoryV2(events) {
        const trackMap = new Map();
        const tracks = [];
        const packed = [];
        for (let i = 0; i < events.length; i++) {
            const ev = events[i];
            if (!ev || !ev.k) continue;
            let tid = trackMap.get(ev.k);
            if (tid === undefined) {
                tid = tracks.length;
                trackMap.set(ev.k, tid);
                tracks.push([
                    ev.k,
                    ev.t || '',
                    ev.ar || 'Unknown Artist',
                    ev.al || 'Unknown Album',
                    ev.g || 'Unknown'
                ]);
            } else {
                // Enrich track metadata if a later event has real artist/album/genre
                const row = tracks[tid];
                if (ev.t && (!row[1] || row[1] === row[0])) row[1] = ev.t;
                if (ev.ar && ev.ar !== 'Unknown Artist' && row[2] === 'Unknown Artist') row[2] = ev.ar;
                if (ev.al && ev.al !== 'Unknown Album' && row[3] === 'Unknown Album') row[3] = ev.al;
                if (ev.g && ev.g !== 'Unknown' && row[4] === 'Unknown') row[4] = ev.g;
            }
            const srcCode = typeof ev.src === 'number' ? ev.src : (SRC_TO_CODE[ev.src] || 0);
            packed.push([
                Math.round(Number(ev.ts) || 0),
                Math.max(0, Math.min(7200, Math.round(Number(ev.sec) || 0))),
                tid,
                ev.p ? 1 : 0,
                srcCode
            ]);
        }
        return { v: 2, tracks, events: packed };
    }

    function unpackHistoryV2(blob) {
        if (!blob || typeof blob !== 'object') return [];
        if (Array.isArray(blob)) return blob;
        if (blob.v === 2 && Array.isArray(blob.tracks) && Array.isArray(blob.events)) {
            const tracks = blob.tracks;
            const out = new Array(blob.events.length);
            let n = 0;
            for (let i = 0; i < blob.events.length; i++) {
                const e = blob.events[i];
                if (!Array.isArray(e) || e.length < 3) continue;
                const tr = tracks[e[2]];
                if (!tr || !tr[0]) continue;
                out[n++] = {
                    ts: e[0] || 0,
                    sec: e[1] || 0,
                    k: tr[0],
                    t: tr[1] || tr[0],
                    ar: tr[2] || 'Unknown Artist',
                    al: tr[3] || 'Unknown Album',
                    g: tr[4] || 'Unknown',
                    p: e[3] ? 1 : 0,
                    src: CODE_TO_SRC[e[4] || 0] || 'web'
                };
            }
            out.length = n;
            return out;
        }
        return [];
    }

    function pruneHistoryInPlace(arr) {
        // Unlimited retention: never drop old events or cap total count
        if (!Array.isArray(arr) || !arr.length) return [];
        // Gộp bản ghi "đuôi" trùng (cùng bài + cùng mốc bắt đầu với bản ghi lượt phát ngay trước) vào lượt phát đó:
        // trước đây mỗi lượt nghe bị ghi 2 bản (lượt phát p:1 + bản chốt phiên) làm số Plays bị nhân đôi
        let dup = false;
        for (let i = 1; i < arr.length; i++) {
            const a = arr[i], b = arr[i - 1];
            if (a && b && !a.p && a.k === b.k && a.ts === b.ts) { dup = true; break; }
        }
        if (!dup) return arr;
        const out = [];
        for (let i = 0; i < arr.length; i++) {
            const a = arr[i], b = out[out.length - 1];
            if (a && b && !a.p && a.k === b.k && a.ts === b.ts) {
                b.sec = Math.min(7200, (b.sec || 0) + (a.sec || 0));
            } else out.push(a);
        }
        return out;
    }

    function hasNativeHistoryStore() {
        const ab = window.AndroidBridge;
        return !!(window.IS_ANDROID_APP && ab && typeof ab.readNativeListeningHistory === 'function' && typeof ab.writeNativeListeningHistory === 'function');
    }

    function readHistoryNativeMepl() {
        if (!hasNativeHistoryStore()) return null;
        try {
            const raw = window.AndroidBridge.readNativeListeningHistory();
            if (!raw) return null;
            return JSON.parse(raw);
        } catch (e) { return null; }
    }

    function writeHistoryNativeMepl(events, sync) {
        if (!hasNativeHistoryStore()) return false;
        try {
            const packed = packHistoryV2(events);
            return !!window.AndroidBridge.writeNativeListeningHistory(JSON.stringify(packed), !!sync);
        } catch (e) { return false; }
    }

    async function persistHistoryStore(events, immediate) {
        return writeHistoryNativeMepl(events, !!immediate);
    }

    function loadHistoryFromLocalStorage() {
        try {
            const raw = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
            return Array.isArray(raw) ? raw : unpackHistoryV2(raw);
        } catch (e) { return []; }
    }

    function loadHistory() {
        if (Array.isArray(historyMem)) return historyMem;
        historyMem = pruneHistoryInPlace(loadHistoryFromLocalStorage());
        return historyMem;
    }

    function saveHistory(arr, immediate) {
        const clean = pruneHistoryInPlace(Array.isArray(arr) ? arr : []);
        historyMem = clean;
        // Keep lightweight recent mirror in localStorage so synchronous startup is never empty
        try {
            const recent = clean.length > LS_RECENT_BACKUP_LIMIT ? clean.slice(clean.length - LS_RECENT_BACKUP_LIMIT) : clean;
            localStorage.setItem(HISTORY_KEY, JSON.stringify(recent));
        } catch (e) {}
        // Persist unlimited listening history into Android app-internal listening_history.mepl
        clearTimeout(historySaveTimer);
        if (immediate) {
            persistHistoryStore(clean, true);
        } else {
            historySaveTimer = setTimeout(() => { persistHistoryStore(historyMem || [], false); }, 500);
        }
    }

    function resolveLibraryMetaForKey(k, fallbackTitle, fallbackArtist, fallbackAlbum, fallbackGenre) {
        const lk = String(k || '').toLowerCase();
        const pool = getPool();
        let found = null;
        if (lk && pool.length) {
            for (let i = 0; i < pool.length; i++) {
                const tr = pool[i];
                if (!tr) continue;
                const tk = keyOf(tr);
                if (tk === lk || (tr.nativeLocation && String(tr.nativeLocation).toLowerCase() === lk)) {
                    found = tr;
                    break;
                }
            }
        }
        if (found) {
            const m = extractTrackMeta(found);
            if (m) return m;
        }
        const cleanTitle = String(fallbackTitle || lk.split(/[\\/]/).pop() || 'Untitled').replace(/\.[^/.]+$/, '');
        return {
            k: lk || cleanTitle.toLowerCase(),
            title: cleanTitle,
            artist: String(fallbackArtist || '').trim() || 'Unknown Artist',
            album: String(fallbackAlbum || '').trim() || 'Unknown Album',
            genre: String(fallbackGenre || '').trim() || 'Unknown'
        };
    }

    let syncingNativeLog = false;
    async function syncNativeListeningLog(renderAfter) {
        if (syncingNativeLog) return 0;
        const ab = window.AndroidBridge;
        if (!ab || typeof ab.peekNativeListeningLog !== 'function' || typeof ab.ackNativeListeningLog !== 'function') return 0;
        syncingNativeLog = true;
        let totalMerged = 0;
        try {
            // Drain all pending batches (5000 lines per call) without capping
            while (true) {
                let resp = null;
                try { resp = JSON.parse(ab.peekNativeListeningLog(5000) || '{}'); } catch (e) { break; }
                const rawCount = Number(resp && resp.count) || 0;
                const evs = Array.isArray(resp && resp.events) ? resp.events : [];
                if (rawCount <= 0) break;

                if (evs.length > 0) {
                    const hist = loadHistory();
                    for (let i = 0; i < evs.length; i++) {
                        const ne = evs[i];
                        if (!ne || (!ne.k && !ne.t)) continue;
                        const meta = resolveLibraryMetaForKey(ne.k, ne.t, ne.ar, ne.al, ne.g);
                        const ts = Number(ne.ts) || Date.now();
                        const sec = Math.max(1, Math.min(7200, Math.round(Number(ne.sec) || 0)));
                        const pFlag = ne.p ? 1 : 0;
                        const src = (ne.src === 'quick_play' || ne.src === 'native_bg') ? ne.src : 'native_bg';

                        // Merge consecutive chunks of the same native session (e.g. 10s periodic background flushes) into one event
                        const last = hist[hist.length - 1];
                        if (!pFlag && last && last.k === meta.k && Math.abs(ts - (last.ts || 0)) < 180000) {
                            last.sec = Math.min(7200, (last.sec || 0) + sec);
                        } else {
                            hist.push({
                                ts,
                                sec,
                                k: meta.k,
                                t: meta.title,
                                ar: meta.artist,
                                al: meta.album,
                                g: meta.genre,
                                p: pFlag,
                                src
                            });
                        }
                        totalMerged++;
                    }
                    const persisted = await persistHistoryStore(pruneHistoryInPlace(hist), true);
                    saveHistory(hist, !persisted);
                }
                // Acknowledge only after WebView has persisted this batch
                try { ab.ackNativeListeningLog(rawCount); } catch (e) { break; }
                if (rawCount < 5000) break;
            }
            if (totalMerged > 0 && renderAfter) {
                if (paneHome.classList.contains('active') || (pageOverlay && pageOverlay.classList.contains('open'))) {
                    render();
                }
            }
        } catch (e) {
        } finally {
            syncingNativeLog = false;
        }
        return totalMerged;
    }

    async function hydrateHistoryFromNative() {
        const nativeBlob = readHistoryNativeMepl();
        const nativeEvents = unpackHistoryV2(nativeBlob);
        const lsEvents = loadHistoryFromLocalStorage();
        let merged = nativeEvents.length ? nativeEvents : [];

        // One-time merge from localStorage into Native internal .mepl if newer events exist
        const mergeNewer = (base, extraList) => {
            if (!extraList.length) return base;
            if (!base.length) return extraList.slice();
            const lastTs = base[base.length - 1]?.ts || 0;
            const extra = extraList.filter(e => e && (e.ts || 0) > lastTs);
            return extra.length ? base.concat(extra) : base;
        };
        merged = mergeNewer(merged, lsEvents);
        if (Array.isArray(historyMem) && historyMem.length) {
            merged = mergeNewer(merged, historyMem);
        }

        merged.sort((a, b) => (a.ts || 0) - (b.ts || 0));
        historyMem = pruneHistoryInPlace(merged);
        if (historyMem.length) {
            await persistHistoryStore(historyMem, false);
        }
        await syncNativeListeningLog(false);
        if (paneHome.classList.contains('active') || (pageOverlay && pageOverlay.classList.contains('open'))) {
            render();
        }
    }

    function loadLegacyStats() {
        try { return JSON.parse(localStorage.getItem(STATS_KEY) || '{}') || {}; } catch (e) { return {}; }
    }

    function extractTrackMeta(t) {
        if (!t) return null;
        const k = keyOf(t);
        if (!k) return null;
        const artist = String(t.artist || '').trim() || 'Unknown Artist';
        const album = String(t.album || '').trim() || 'Unknown Album';
        const genre = String(t.genre || '').trim() || 'Unknown';
        const title = String(t.title || t.name || t.rawName || 'Untitled').replace(/\.[^/.]+$/, '');
        return { k, title, artist, album, genre };
    }

    function commitSession(force) {
        if (!sessionTrackKey || !sessionMeta) return;
        const sec = Math.round(sessionListenedSec);
        if (sec >= 3 || force) {
            const hist = loadHistory();
            const now = Date.now();
            // Merge if last event is same track within 15s (avoid duplicate on seek/pause)
            const last = hist[hist.length - 1];
            if (last && last.k === sessionTrackKey && last.p && sessionStartedAt && last.ts === sessionStartedAt) {
                // Phiên này đã có bản ghi lượt phát (p:1) ở đầu phiên: cộng thêm giây vào đó, không tạo thêm một "lượt phát" nữa
                last.sec = Math.min(7200, (last.sec || 0) + Math.max(0, sec));
            } else if (last && last.k === sessionTrackKey && (now - (last.ts || 0)) < 15000 && sec < 10) {
                last.sec = (last.sec || 0) + Math.max(0, sec);
                last.ts = now;
            } else if (sec >= 2) {
                hist.push({
                    ts: sessionStartedAt || now,
                    sec: Math.min(sec, 7200),
                    k: sessionMeta.k,
                    t: sessionMeta.title,
                    ar: sessionMeta.artist,
                    al: sessionMeta.album,
                    g: sessionMeta.genre
                });
            }
            saveHistory(hist);
        }
        sessionListenedSec = 0;
        sessionStartedAt = 0;
        lastTickMs = 0;
    }

    window.__statsSleepPause = function () { try { window.__statsSleepBlock = true; lastTickMs = 0; } catch (e) {} };

    // Wrap __recordMobilePlayStat to log play start & flush previous session
    function hookTelemetry() {
        const orig = window.__recordMobilePlayStat;
        if (orig && !orig.__mpHomeWrapped) {
            const wrapped = function (track) {
                try { orig.apply(this, arguments); } catch (e) {}
                try {
                    commitSession(false);
                    const meta = extractTrackMeta(track);
                    if (meta) {
                        sessionTrackKey = meta.k;
                        sessionMeta = meta;
                        sessionStartedAt = Date.now();
                        sessionListenedSec = 0;
                        lastTickMs = Date.now();
                        // Immediately record a lightweight play event so counts update right away
                        const hist = loadHistory();
                        hist.push({
                            ts: sessionStartedAt,
                            sec: 1,
                            k: meta.k,
                            t: meta.title,
                            ar: meta.artist,
                            al: meta.album,
                            g: meta.genre,
                            p: 1
                        });
                        saveHistory(hist);
                    }
                } catch (e) {}
            };
            wrapped.__mpHomeWrapped = true;
            window.__recordMobilePlayStat = wrapped;
        }

        const audioEl = document.getElementById('audio-element');
        if (audioEl && !audioEl.__mpHomeBound) {
            audioEl.__mpHomeBound = true;
            audioEl.addEventListener('timeupdate', () => {
                if (audioEl.paused || window.__statsSleepBlock) return;
                const now = Date.now();
                if (!sessionTrackKey) {
                    const cur = (Array.isArray(window.playlist) && typeof window.currentIndex === 'number')
                        ? window.playlist[window.currentIndex]
                        : null;
                    const meta = extractTrackMeta(cur);
                    if (meta) {
                        sessionTrackKey = meta.k;
                        sessionMeta = meta;
                        sessionStartedAt = now;
                    }
                }
                if (lastTickMs > 0) {
                    const dt = (now - lastTickMs) / 1000;
                    if (dt > 0 && dt < 5) {
                        sessionListenedSec += dt;
                        // Periodically flush seconds into latest history event every ~10s
                        if (sessionListenedSec >= 10 && sessionTrackKey) {
                            const hist = loadHistory();
                            const last = hist[hist.length - 1];
                            if (last && last.k === sessionTrackKey) {
                                last.sec = (last.sec || 0) + Math.round(sessionListenedSec);
                                saveHistory(hist);
                                sessionListenedSec = 0;
                            }
                        }
                    }
                }
                lastTickMs = now;
            }, { passive: true });
            audioEl.addEventListener('pause', () => { lastTickMs = 0; }, { passive: true });
            // Hẹn giờ tạm dừng: dừng tính giờ nghe cho tới khi người dùng chủ động phát lại
            audioEl.addEventListener('play', () => { window.__statsSleepBlock = false; lastTickMs = 0; }, { passive: true });
            audioEl.addEventListener('ended', () => { commitSession(false); }, { passive: true });
        }
    }

    // Build unified events list (history + fallback hydration from legacy mp_mobile_play_stats_v1)
    function getAllEvents() {
        const hist = loadHistory();
        if (hist.length > 0) return hist;
        const legacy = loadLegacyStats();
        const pool = getPool();
        const byKey = new Map();
        pool.forEach(t => { if (t) byKey.set(keyOf(t), t); });
        const out = [];
        Object.keys(legacy).forEach(k => {
            const st = legacy[k];
            if (!st || !st.count) return;
            const tr = byKey.get(k);
            const meta = tr ? extractTrackMeta(tr) : { k, title: k.split(/[\\/]/).pop() || k, artist: 'Unknown Artist', album: 'Unknown Album', genre: 'Unknown' };
            const dur = (tr && tr.duration && tr.duration > 0) ? Math.min(tr.duration, 300) : 180;
            const ts = st.last || Date.now();
            for (let i = 0; i < Math.min(st.count, 50); i++) {
                out.push({ ts: ts - i * 3600000, sec: Math.round(dur * 0.7), k: meta.k, t: meta.title, ar: meta.artist, al: meta.album, g: meta.genre, p: 1 });
            }
        });
        return out;
    }

    // ===== DAILY MIX ENGINE =====
    function todayKey(d) {
        const dt = d || new Date();
        return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
    }

    let lastKnownDateKey = todayKey();
    let midnightRefreshTimer = 0;

    function isDailyMixCacheFresh(cached) {
        if (!cached || typeof cached !== 'object') return false;
        const now = new Date();
        const curKey = todayKey(now);
        if (cached.date !== curKey) return false;
        if (cached.year != null && cached.year !== now.getFullYear()) return false;
        if (cached.month != null && cached.month !== (now.getMonth() + 1)) return false;
        if (cached.day != null && cached.day !== now.getDate()) return false;
        return true;
    }

    function hashSeed(str) {
        let h = 2166136261;
        for (let i = 0; i < str.length; i++) {
            h ^= str.charCodeAt(i);
            h = Math.imul(h, 16777619);
        }
        return h >>> 0;
    }

    function buildDailyMixFromHistory(opts) {
        const options = opts || {};
        const pool = getPool();
        const now = new Date();
        const curKey = todayKey(now);
        if (!pool.length) {
            try { localStorage.removeItem(DAILY_MIX_KEY); } catch (e) {}
            return { tracks: [], subtitle: T('Dựa trên lịch sử nghe', 'Based on History', '基于听歌历史', '依據聽歌記錄'), isAi: false, prompt: '' };
        }

        // Aggregate listening history (mp_listening_history_v1 + legacy mp_mobile_play_stats_v1)
        const historyMap = new Map();
        const events = getAllEvents();
        events.forEach(ev => {
            if (!ev || !ev.k) return;
            let rec = historyMap.get(ev.k);
            if (!rec) {
                rec = { plays: 0, sec: 0, last: 0 };
                historyMap.set(ev.k, rec);
            }
            if (ev.p) rec.plays += 1;
            else if (!rec.plays) rec.plays += 1;
            rec.sec += Math.max(0, Number(ev.sec) || 0);
            if ((ev.ts || 0) > rec.last) rec.last = ev.ts || 0;
        });
        const legacy = loadLegacyStats();
        Object.keys(legacy).forEach(k => {
            const st = legacy[k];
            if (!st) return;
            let rec = historyMap.get(k);
            if (!rec) {
                rec = { plays: 0, sec: 0, last: 0 };
                historyMap.set(k, rec);
            }
            rec.plays = Math.max(rec.plays, Number(st.count) || 0);
            rec.last = Math.max(rec.last, Number(st.last) || 0);
        });

        const salt = options.salt != null ? String(options.salt) : '';
        const seedBase = hashSeed('mp_daily_' + curKey + (salt ? '_' + salt : ''));
        const nowMs = Date.now();
        const randWeight = options.manual ? 5.6 : 4.2;

        const scored = pool.map((t, idx) => {
            const k = keyOf(t);
            const rec = historyMap.get(k);
            const likedBonus = isTrackLiked(t) ? 12 : 0;
            const playScore = rec ? Math.min(8, rec.plays || 0) * 1.4 : 0;
            const timeScore = rec ? Math.min(6, (rec.sec || 0) / 180) * 0.8 : 0;
            const recencyBonus = (rec && rec.last) ? (Math.max(0, 1 - (nowMs - rec.last) / (14 * 86400000)) * 3.0) : 0;
            const rand = ((hashSeed(k + '_' + idx + '_' + salt) ^ seedBase) % 1000) / 1000;
            return { t, k, score: likedBonus + playScore + timeScore + recencyBonus + rand * randWeight };
        });
        scored.sort((a, b) => b.score - a.score);
        const picked = scored.slice(0, Math.min(30, pool.length));
        const hasLiked = picked.some(x => isTrackLiked(x.t));
        const sub = hasLiked
            ? T('Ưu tiên bài đã thích & lịch sử nghe', 'Prioritizing Liked & History', '优先喜欢的歌曲与听歌历史', '優先喜歡的歌曲與聽歌記錄')
            : T('Dựa trên lịch sử nghe', 'Based on History', '基于听歌历史', '依據聽歌記錄');

        try {
            localStorage.setItem(DAILY_MIX_KEY, JSON.stringify({
                v: 2,
                date: curKey,
                year: now.getFullYear(),
                month: now.getMonth() + 1,
                day: now.getDate(),
                createdAt: nowMs,
                keys: picked.map(x => x.k),
                isAi: false,
                subtitle: sub
            }));
        } catch (e) {}

        lastKnownDateKey = curKey;
        return {
            tracks: picked.map(x => x.t),
            subtitle: sub,
            isAi: false,
            prompt: ''
        };
    }

    function getDailyMix() {
        const pool = getPool();
        if (!pool.length) return { tracks: [], subtitle: T('Dựa trên lịch sử nghe', 'Based on History', '基于听歌历史', '依據聽歌記錄'), isAi: false, prompt: '' };

        const byKey = new Map();
        pool.forEach(t => { if (t) byKey.set(keyOf(t), t); });

        // Check cached daily mix for today (auto-expires when day, month, or year changes)
        try {
            const cached = JSON.parse(localStorage.getItem(DAILY_MIX_KEY) || 'null');
            if (isDailyMixCacheFresh(cached) && (cached.isAi || cached.v === 2) && Array.isArray(cached.keys) && cached.keys.length) {
                const resolved = cached.keys.map(k => byKey.get(k)).filter(Boolean);
                if (resolved.length >= Math.min(3, pool.length)) {
                    const hasLikedCached = resolved.some(isTrackLiked);
                    const dynSub = cached.prompt
                        ? String(cached.prompt).slice(0, 38)
                        : (cached.isAi
                            ? T('Tạo bởi AI hôm nay', 'AI Curated Today', '今日由 AI 精选', '今日由 AI 精選')
                            : (hasLikedCached
                                ? T('Ưu tiên bài đã thích & lịch sử nghe', 'Prioritizing Liked & History', '优先喜欢的歌曲与听歌历史', '優先喜歡的歌曲與聽歌記錄')
                                : T('Dựa trên lịch sử nghe', 'Based on History', '基于听歌历史', '依據聽歌記錄')));
                    return {
                        tracks: resolved,
                        subtitle: dynSub,
                        isAi: !!cached.isAi,
                        prompt: cached.prompt || ''
                    };
                }
            }
        } catch (e) {}

        return buildDailyMixFromHistory({ manual: false });
    }

    function recreateDailyMixFromHistory(opts) {
        const options = opts || {};
        const res = buildDailyMixFromHistory({
            manual: !!options.manual,
            salt: options.manual ? Date.now() : ''
        });
        if (options.rotateLayout !== false) pickNextCollageLayout();
        if (paneHome.classList.contains('active') || (pageOverlay && pageOverlay.classList.contains('open'))) {
            render();
        }
        return res;
    }

    function checkDateRolloverAndRefresh(force) {
        const curKey = todayKey();
        let cacheStale = false;
        try {
            const cached = JSON.parse(localStorage.getItem(DAILY_MIX_KEY) || 'null');
            if (cached && !isDailyMixCacheFresh(cached)) cacheStale = true;
        } catch (e) {}

        if (force || curKey !== lastKnownDateKey || cacheStale) {
            lastKnownDateKey = curKey;
            recreateDailyMixFromHistory({ manual: false, rotateLayout: true });
        }
    }

    function scheduleMidnightDailyMixRefresh() {
        clearTimeout(midnightRefreshTimer);
        const now = new Date();
        const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1);
        const delay = Math.max(1000, nextMidnight.getTime() - now.getTime());
        midnightRefreshTimer = setTimeout(() => {
            checkDateRolloverAndRefresh(true);
            scheduleMidnightDailyMixRefresh();
        }, delay);
    }

    function saveCustomDailyMix(tracks, prompt, isAi) {
        try {
            const now = new Date();
            localStorage.setItem(DAILY_MIX_KEY, JSON.stringify({
                v: 2,
                date: todayKey(now),
                year: now.getFullYear(),
                month: now.getMonth() + 1,
                day: now.getDate(),
                createdAt: Date.now(),
                keys: tracks.map(t => keyOf(t)),
                isAi: !!isAi,
                prompt: prompt || '',
                subtitle: prompt ? prompt.slice(0, 38) : (isAi ? T('Tạo bởi AI hôm nay', 'AI Curated Today', '今日由 AI 精选', '今日由 AI 精選') : T('Dựa trên lịch sử nghe', 'Based on History', '基于听歌历史', '依據聽歌記錄'))
            }));
        } catch (e) {}
    }

    // ===== FORMATTING HELPERS =====
    function fmtDurationHM(totalSec) {
        const s = Math.max(0, Math.round(totalSec || 0));
        if (s < 60) return s + 's';
        const h = Math.floor(s / 3600);
        const m = Math.floor((s % 3600) / 60);
        if (h > 0) return `${h} h ${m} m`;
        return `${m} m`;
    }
    function fmtClockHMS(totalSec) {
        const s = Math.max(0, Math.round(totalSec || 0));
        const h = Math.floor(s / 3600);
        const m = Math.floor((s % 3600) / 60);
        const sec = s % 60;
        const p2 = n => String(n).padStart(2, '0');
        return h > 0 ? `${p2(h)}:${p2(m)}:${p2(sec)}` : `${p2(m)}:${p2(sec)}`;
    }
    function trackTitle(t) {
        return String((t && (t.title || t.name || t.rawName)) || 'Untitled').replace(/\.[^/.]+$/, '');
    }
    function trackArtist(t) {
        return String((t && t.artist) || '').trim() || 'Unknown Artist';
    }
    function artImgOrIcon(t, iconSize) {
        if (t && t.cover) {
            return `<img src="${esc(t.cover)}" alt="" loading="lazy" onerror="this.remove()">`;
        }
        return `<span class="material-symbols-rounded" style="font-size:${iconSize || 28}px;font-variation-settings:'FILL' 1;">music_note</span>`;
    }

    function scallopedBadgeSvg(iconName, colorVar) {
        return `
        <div class="mh-scallop" style="--sc-bg:${colorVar || 'var(--md-sys-color-primary-container)'};--sc-fg:var(--md-sys-color-on-primary-container)">
            <svg viewBox="0 0 100 100" aria-hidden="true">
                <path fill="currentColor" d="M50 3 C56 3 60 9 66 11 C72 13 79 11 83 16 C88 21 86 28 89 34 C91 40 97 44 97 50 C97 56 91 60 89 66 C86 72 88 79 83 84 C79 89 72 87 66 89 C60 91 56 97 50 97 C44 97 40 91 34 89 C28 87 21 89 17 84 C12 79 14 72 11 66 C9 60 3 56 3 50 C3 44 9 40 11 34 C14 28 12 21 17 16 C21 11 28 13 34 11 C40 9 44 3 50 3 Z"/>
            </svg>
            <span class="material-symbols-rounded">${esc(iconName)}</span>
        </div>`;
    }

    // ===== STATS COMPUTATION =====
    function rangeStartTs(range) {
        const now = new Date();
        if (range === 'today') {
            return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
        }
        if (range === 'week') {
            const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
            const day = (d.getDay() + 6) % 7; // Monday = 0
            d.setDate(d.getDate() - day);
            return d.getTime();
        }
        if (range === 'month') {
            return new Date(now.getFullYear(), now.getMonth(), 1).getTime();
        }
        if (range === 'year') {
            return new Date(now.getFullYear(), 0, 1).getTime();
        }
        return 0;
    }

    function computeStats(range) {
        const all = getAllEvents();
        const start = rangeStartTs(range);
        // Lấy metadata MỚI NHẤT từ thư viện (nếu bài còn trong danh sách) thay vì bản chụp lúc nghe,
        // để khi sửa tên / nghệ sĩ / album / thể loại thì thống kê cũng cập nhật theo.
        const liveMeta = new Map();
        try {
            getPool().forEach(tr => {
                const m = tr && extractTrackMeta(tr);
                if (!m) return;
                liveMeta.set(m.k, m);
                if (tr.nativeLocation) liveMeta.set(String(tr.nativeLocation).toLowerCase(), m);
            });
        } catch (e) {}
        const events = all.filter(e => (e.ts || 0) >= start).map(e => {
            const m = liveMeta.get(String(e.k || '').toLowerCase());
            return m ? Object.assign({}, e, { t: m.title, ar: m.artist, al: m.album, g: m.genre }) : e;
        });
        const totalSec = events.reduce((a, e) => a + (Number(e.sec) || 0), 0);
        const totalPlays = events.length;

        // Days elapsed in range
        const now = Date.now();
        let days = 1;
        if (range === 'week') days = Math.max(1, Math.ceil((now - start) / 86400000));
        else if (range === 'month') days = Math.max(1, new Date().getDate());
        else if (range === 'year') days = Math.max(1, Math.ceil((now - start) / 86400000));
        else if (range === 'all' && events.length) {
            const minTs = events.reduce((m, e) => Math.min(m, e.ts || now), now);
            days = Math.max(1, Math.ceil((now - minTs) / 86400000));
        }
        const avgPerDaySec = Math.round(totalSec / days);

        // Group sessions (events separated by <= 20 min belong to same session)
        const sorted = events.slice().sort((a, b) => (a.ts || 0) - (b.ts || 0));
        const sessions = [];
        sorted.forEach(ev => {
            const last = sessions[sessions.length - 1];
            if (last && (ev.ts - last.endTs) <= 20 * 60000) {
                last.endTs = ev.ts + (ev.sec || 0) * 1000;
                last.sec += (ev.sec || 0);
                last.plays += 1;
            } else {
                sessions.push({ startTs: ev.ts, endTs: ev.ts + (ev.sec || 0) * 1000, sec: ev.sec || 0, plays: 1 });
            }
        });
        const totalSessions = sessions.length;
        const avgSessionSec = totalSessions ? Math.round(totalSec / totalSessions) : 0;
        const longestSessionSec = sessions.reduce((m, s) => Math.max(m, s.sec), 0);
        const sessionsPerDay = totalSessions ? (totalSessions / days) : 0;

        // Most active day
        const byDay = new Map();
        events.forEach(ev => {
            const d = new Date(ev.ts || now);
            const dk = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
            const cur = byDay.get(dk) || { key: dk, date: d, sec: 0, plays: 0 };
            cur.sec += (ev.sec || 0);
            cur.plays += 1;
            byDay.set(dk, cur);
        });
        let mostActiveDay = null;
        byDay.forEach(v => {
            if (!mostActiveDay || v.sec > mostActiveDay.sec) mostActiveDay = v;
        });

        // Aggregations
        const agg = (fn) => {
            const m = new Map();
            events.forEach(ev => {
                const info = fn(ev);
                if (!info || !info.id) return;
                const cur = m.get(info.id) || { id: info.id, name: info.name, sub: info.sub || '', sec: 0, plays: 0, key: ev.k };
                cur.sec += (ev.sec || 0);
                cur.plays += 1;
                m.set(info.id, cur);
            });
            return Array.from(m.values()).sort((a, b) => (b.sec - a.sec) || (b.plays - a.plays));
        };

        const topSongs = agg(ev => ({ id: ev.k, name: ev.t || ev.k, sub: window.__artistLabel(ev.ar) }));
        const topArtists = agg(ev => ({ id: (ev.ar || 'Unknown Artist').toLowerCase(), name: window.__artistLabel(ev.ar), sub: '' }));
        const topAlbums = agg(ev => ({ id: (ev.al || 'Unknown Album').toLowerCase(), name: window.__albumLabel(ev.al), sub: ev.ar ? window.__artistLabel(ev.ar) : '' }));
        const topGenres = agg(ev => ({ id: (ev.g || 'Unknown').toLowerCase(), name: ev.g || 'Unknown', sub: '' }));

        // Track concentration (top 3 tracks share of listening time)
        const top3Sec = topSongs.slice(0, 3).reduce((a, x) => a + x.sec, 0);
        const concentrationPct = totalSec > 0 ? Math.round((top3Sec / totalSec) * 100) : 0;

        // Monthly bars (last 7 months for Home preview)
        const nowD = new Date();
        const months = [];
        for (let i = 6; i >= 0; i--) {
            const d = new Date(nowD.getFullYear(), nowD.getMonth() - i, 1);
            const mIdx = d.getMonth();
            const yr = d.getFullYear();
            const label = curLang() === 'en'
                ? d.toLocaleString('en', { month: 'short' })
                : (curLang() === 'zh-CN' || curLang() === 'zh-TW')
                    ? `${mIdx + 1}月`
                    : `thg ${mIdx + 1}`;
            let sec = 0, plays = 0;
            all.forEach(ev => {
                const ed = new Date(ev.ts || 0);
                if (ed.getFullYear() === yr && ed.getMonth() === mIdx) {
                    sec += (ev.sec || 0);
                    plays += 1;
                }
            });
            months.push({ label, sec, plays });
        }

        // Timeline buckets for selected range
        const buckets = [];
        if (range === 'today') {
            for (let h = 0; h < 24; h += 4) {
                const label = `${String(h).padStart(2, '0')}h`;
                let sec = 0, plays = 0;
                events.forEach(ev => {
                    const eh = new Date(ev.ts || 0).getHours();
                    if (eh >= h && eh < h + 4) { sec += (ev.sec || 0); plays += 1; }
                });
                buckets.push({ label, sec, plays, avg: plays ? Math.round(sec / plays) : 0 });
            }
        } else if (range === 'week') {
            const labels = curLang() === 'en' ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
                : curLang() === 'zh-TW' ? ['週一', '週二', '週三', '週四', '週五', '週六', '週日']
                : curLang() === 'zh-CN' ? ['周一', '周二', '周三', '周四', '周五', '周六', '周日']
                : ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
            for (let i = 0; i < 7; i++) {
                const d = new Date(start + i * 86400000);
                let sec = 0, plays = 0;
                events.forEach(ev => {
                    const ed = new Date(ev.ts || 0);
                    if (ed.getDate() === d.getDate() && ed.getMonth() === d.getMonth() && ed.getFullYear() === d.getFullYear()) {
                        sec += (ev.sec || 0); plays += 1;
                    }
                });
                buckets.push({ label: labels[i], sec, plays, avg: plays ? Math.round(sec / plays) : 0 });
            }
        } else if (range === 'month') {
            for (let w = 0; w < 4; w++) {
                const label = curLang() === 'en' ? `W${w + 1}` : (curLang() === 'zh-TW' ? `第${w + 1}週` : (curLang() === 'zh-CN' ? `第${w + 1}周` : `Tuần ${w + 1}`));
                let sec = 0, plays = 0;
                events.forEach(ev => {
                    const day = new Date(ev.ts || 0).getDate();
                    const wi = Math.min(3, Math.floor((day - 1) / 7));
                    if (wi === w) { sec += (ev.sec || 0); plays += 1; }
                });
                buckets.push({ label, sec, plays, avg: plays ? Math.round(sec / plays) : 0 });
            }
        } else {
            months.forEach(m => buckets.push({ label: m.label, sec: m.sec, plays: m.plays, avg: m.plays ? Math.round(m.sec / m.plays) : 0 }));
        }

        return {
            totalSec, totalPlays, avgPerDaySec,
            totalSessions, avgSessionSec, longestSessionSec, sessionsPerDay, mostActiveDay,
            topSongs, topArtists, topAlbums, topGenres,
            concentrationPct, months, buckets
        };
    }

    // ===== PLAYBACK HELPERS =====
    function playList(tracks, startTrack, shuffleFirst) {
        if (!Array.isArray(tracks) || !tracks.length) return;
        let list = tracks.slice();
        if (shuffleFirst) {
            for (let i = list.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [list[i], list[j]] = [list[j], list[i]];
            }
        }
        const first = startTrack || list[0];
        if (window.__plApi && typeof window.__plApi.replaceAndPlay === 'function') {
            window.__plApi.replaceAndPlay(list, first, 'daily_mix');
        }
    }

    function openTrackOptions(tr) {
        if (!tr) return;
        if (typeof window.__openSongSheet === 'function') {
            window.__openSongSheet(tr);
        }
    }

    // ===== AI DAILY MIX GENERATOR =====
    async function runAiDailyMix(promptText, minSongs, maxSongs) {
        const pool = getPool();
        if (!pool.length) return;
        const minN = Math.max(3, Math.min(50, parseInt(minSongs, 10) || 5));
        const maxN = Math.max(minN, Math.min(50, parseInt(maxSongs, 10) || 15));
        const targetN = Math.min(pool.length, Math.max(minN, Math.min(maxN, Math.round((minN + maxN) / 2))));
        const cleanPrompt = String(promptText || '').trim();

        let cfg = null;
        try { cfg = JSON.parse(localStorage.getItem(AI_CFG_KEY) || 'null'); } catch (e) {}

        let chosen = null;

        // Không nhập câu lệnh vẫn gửi cho AI (dựa trên bài đã thích / lịch sử nghe), không để thuật toán tự tạo
        const aiPrompt = cleanPrompt || T('Tạo danh sách phát đa dạng, hợp gu nghe của tôi, ưu tiên bài đã thích và nghe nhiều', 'Create a varied daily mix that fits my taste, prioritizing liked and often-played tracks');
        if (cfg && cfg.apiKey) {
            try {
                const model = cfg.model || 'gemini-2.5-flash';
                // Put liked tracks first so they are never truncated out of the 180-track sample
                const likedEntries = [];
                const otherEntries = [];
                pool.forEach((t, i) => {
                    const liked = isTrackLiked(t);
                    const entry = {
                        i,
                        title: trackTitle(t),
                        artist: trackArtist(t),
                        album: t.album || '',
                        genre: t.genre || ''
                    };
                    if (liked) {
                        entry.liked = true;
                        likedEntries.push(entry);
                    } else {
                        otherEntries.push(entry);
                    }
                });
                const sample = likedEntries.concat(otherEntries).slice(0, 180);
                const sys = `You are a music curator. Pick between ${minN} and ${maxN} tracks from the provided local library matching the user's vibe. Strongly prioritize tracks marked with "liked": true whenever they fit the vibe (placing them near the top), and fill the remaining slots with other fitting tracks. Return ONLY a JSON object: {"indices":[0,2,5]}`;
                const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(cfg.apiKey)}`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        contents: [{ role: 'user', parts: [{ text: `${sys}\n\nVibe: ${aiPrompt}\n\nLibrary:\n${JSON.stringify(sample)}` }] }],
                        generationConfig: { responseMimeType: 'application/json', temperature: 0.7 }
                    })
                });
                if (res.ok) {
                    const data = await res.json();
                    const txt = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
                    const parsed = JSON.parse(txt.replace(/```json|```/g, '').trim());
                    if (parsed && Array.isArray(parsed.indices)) {
                        const uniq = [];
                        const seen = new Set();
                        parsed.indices.forEach(idx => {
                            if (Number.isInteger(idx) && pool[idx] && !seen.has(idx)) {
                                seen.add(idx);
                                uniq.push(pool[idx]);
                            }
                        });
                        if (uniq.length >= Math.min(3, pool.length)) chosen = uniq.slice(0, maxN);
                    }
                }
            } catch (e) {}
        }

        // Smart local keyword/vibe fallback if no API key or network failed (prioritizing liked tracks)
        if (!chosen) {
            const tokens = cleanPrompt.toLowerCase().split(/[\s,.;!?]+/).filter(w => w.length >= 2);
            const scored = pool.map(t => {
                const hay = `${trackTitle(t)} ${trackArtist(t)} ${t.album || ''} ${t.genre || ''}`.toLowerCase();
                let s = Math.random() * 2;
                if (isTrackLiked(t)) s += 6;
                tokens.forEach(w => { if (hay.includes(w)) s += 5; });
                return { t, s };
            });
            scored.sort((a, b) => b.s - a.s);
            chosen = scored.slice(0, targetN).map(x => x.t);
        }

        saveCustomDailyMix(chosen, cleanPrompt, !!(cfg && cfg.apiKey));
        aiGenerating = false;
        pickNextCollageLayout();
        closeAiSheet();
        renderMainHome();
        if (view === 'daily_mix' && pageOverlay && pageOverlay.classList.contains('open')) {
            renderSubpageContent(pageOverlay, true);
        }
        if (typeof window.showToast === 'function') {
            window.showToast(
                T(`Đã tạo Daily Mix mới (${chosen.length} bài)!`, `Generated new Daily Mix (${chosen.length} songs)!`, `已生成新的 Daily Mix（${chosen.length} 首）！`, `已產生新的 Daily Mix（${chosen.length} 首）！`),
                'auto_awesome',
                3000
            );
        }
    }

    // ===== RENDERERS =====
    function renderMainHome() {
        const mix = getDailyMix();
        const stats = computeStats('year');
        const collageTracks = [];
        for (let i = 0; i < 5; i++) {
            collageTracks.push(mix.tracks[i] || (mix.tracks.length ? mix.tracks[i % mix.tracks.length] : null));
        }
        const collageLayout = generateDynamicCollage(5, collageSeed);
        const collageEnter = window.__mhCollageEnter !== false; window.__mhCollageEnter = false;
        const top4 = mix.tracks.slice(0, 4);
        const topTrack = stats.topSongs[0];
        const maxMonthSec = Math.max(1, ...stats.months.map(m => m.sec));

        paneHome.innerHTML = `
        <div class="mh-scroll">
            <section class="mh-hero">
                <div class="mh-hero-row">
                    <div class="mh-hero-text">
                        <h1 class="mh-display">${esc(T('Mix của\nbạn', 'Your\nMix', '你的\n精选', '你的\n精選')).replace('\n', '<br>')}</h1>
                        <p class="mh-sub">${esc(T('Mix hôm nay dành cho bạn', "Today's Mix for you", '今日为你定制的精选', '今日為你打造的精選'))}</p>
                    </div>
                    <button type="button" class="mh-shuffle-fab" id="mh-hero-shuffle" title="${esc(T('Phát ngẫu nhiên', 'Shuffle', '随机播放', '隨機播放'))}" aria-label="${esc(T('Phát ngẫu nhiên', 'Shuffle', '随机播放', '隨機播放'))}">
                        <span class="material-symbols-rounded">shuffle</span>
                    </button>
                </div>

                <div class="mh-collage mh-collage-dyn${collageEnter ? ' mh-col-enter' : ''}" id="mh-hero-collage" aria-label="Daily Mix">
                    ${collageTracks.map((tr, i) => {
                        const it = collageLayout[i];
                        const itemStyle = `--i:${i};left:${it.leftPct}%;top:${it.topPct}%;width:${it.widthPct}%;height:${it.heightPct}%;z-index:${it.z};${it.rot ? `transform:rotate(${it.rot}deg);` : ''}`;
                        const innerStyle = it.counterRot ? `--mh-crot:${-it.rot}deg;` : '';
                        return `
                    <div class="mh-col-item ${it.cls}${it.counterRot ? ' has-crot' : ''}${i % 2 ? ' mh-ccw' : ''}" style="${itemStyle}" role="button" tabindex="0" data-mh-collage-idx="${i}" data-mh-k="${esc(tr ? (keyOf(tr) || '') : '')}" title="${esc(tr ? trackTitle(tr) : '')}">
                        <div class="mh-col-inner" style="${innerStyle}">${artImgOrIcon(tr, it.iconSize)}</div>
                    </div>`;
                    }).join('')}
                </div>
            </section>

            ${window.__yearRecapCardHtml ? window.__yearRecapCardHtml() : ''}

            <section class="mh-card mh-daily-card">
                <div class="mh-daily-head" id="mh-daily-head-open">
                    <div class="mh-daily-htxt">
                        <h2>${esc(T('DAILY MIX', 'DAILY MIX'))}</h2>
                        <p>${esc(mix.subtitle)}</p>
                    </div>
                    <div class="mh-daily-minis" aria-hidden="true">
                        <span class="mh-mini-s s1">${artImgOrIcon(collageTracks[0], 18)}</span>
                        <span class="mh-mini-s s2">${artImgOrIcon(collageTracks[1], 18)}</span>
                        <span class="mh-mini-s s3">${artImgOrIcon(collageTracks[2], 18)}</span>
                    </div>
                </div>

                <div class="mh-daily-list">
                    ${top4.length ? top4.map((tr, idx) => `
                    <div class="mh-track-row" data-mh-mix-idx="${idx}" data-mh-k="${esc(keyOf(tr) || '')}">
                        <div class="mh-track-tx">
                            <div class="mh-track-t">${esc(trackTitle(tr))}</div>
                            <div class="mh-track-a">${esc(trackArtist(tr))}</div>
                        </div>
                        <button type="button" class="mh-track-more" data-mh-more-idx="${idx}" aria-label="More">
                            <span class="material-symbols-rounded">more_vert</span>
                        </button>
                    </div>`).join('') : `
                    <div class="mh-empty-inline">
                        <span class="material-symbols-rounded">library_music</span>
                        <span>${esc(T('Chưa có bài hát nào trong thư viện', 'No songs in your library yet', '音乐库中暂无歌曲', '音樂庫中尚無歌曲'))}</span>
                    </div>`}
                </div>

                <button type="button" class="mh-daily-foot" id="mh-open-daily-mix">
                    <span>${esc(T('Xem toàn bộ Daily Mix', 'Check all of Daily Mix', '查看全部 Daily Mix', '查看全部 Daily Mix'))}</span>
                    <span class="material-symbols-rounded">arrow_forward</span>
                </button>
            </section>

            <section class="mh-card mh-stats-card" id="mh-open-stats-card">
                <div class="mh-stats-head">
                    <div>
                        <h3>${esc(T('Thống kê nghe nhạc', 'Listening stats', '听歌统计', '聽歌統計'))}</h3>
                        <p>${esc(T('Từ đầu năm', 'Year to Date', '年初至今', '年初至今'))}</p>
                    </div>
                    <button type="button" class="mh-round-arrow" id="mh-open-stats-btn" aria-label="${esc(T('Mở thống kê', 'Open stats', '打开统计', '開啟統計'))}">
                        <span class="material-symbols-rounded">arrow_forward</span>
                    </button>
                </div>

                <div class="mh-stats-body">
                    <div class="mh-stats-big">${esc(fmtDurationHM(stats.totalSec))}</div>
                    <div class="mh-stats-grid2">
                        <div>
                            <div class="mh-st-lbl">${esc(T('Tổng lượt phát', 'Total plays', '总播放次数', '總播放次數'))}</div>
                            <div class="mh-st-val">${stats.totalPlays}</div>
                        </div>
                        <div>
                            <div class="mh-st-lbl">${esc(T('Trung bình/ngày', 'Avg per day', '日均时长', '日均時長'))}</div>
                            <div class="mh-st-val">${esc(fmtDurationHM(stats.avgPerDaySec))}</div>
                        </div>
                    </div>

                    <div class="mh-st-top">
                        <div class="mh-st-lbl">${esc(T('Bài nghe nhiều nhất', 'Top track', '最常听歌曲', '最常聽歌曲'))}</div>
                        ${topTrack ? `
                        <div class="mh-st-top-t">${esc(topTrack.name)}</div>
                        <div class="mh-st-top-s">${esc(topTrack.sub)} • ${esc(fmtDurationHM(topTrack.sec))} • ${topTrack.plays} ${esc(T('lượt phát', 'plays', '次播放', '次播放'))}</div>
                        ` : `<div class="mh-st-top-s">${esc(T('Chưa có dữ liệu nghe', 'No playback data yet', '暂无听歌数据', '尚無聽歌資料'))}</div>`}
                    </div>

                    <div class="mh-mini-bars" aria-hidden="true">
                        ${stats.months.map(m => {
                            const ratio = m.sec > 0 ? Math.max(0.22, m.sec / maxMonthSec) : 0.14;
                            const h = Math.round(12 + ratio * 52);
                            return `
                            <div class="mh-mbar-col">
                                <div class="mh-mbar-wrap"><span class="mh-mbar ${m.sec > 0 ? 'has' : ''}" style="height:${h}px"></span></div>
                                <span class="mh-mbar-lbl">${esc(m.label)}</span>
                            </div>`;
                        }).join('')}
                    </div>
                </div>
            </section>
        </div>`;

        syncNowPlaying(true);
        paneHome.querySelector('#mh-hero-shuffle')?.addEventListener('click', () => {
            pickNextCollageLayout();
            renderMainHome();
            playList(mix.tracks, null, true);
        });
        paneHome.querySelectorAll('[data-mh-collage-idx]').forEach(el => {
            el.addEventListener('click', (e) => {
                e.stopPropagation();
                const idx = parseInt(el.dataset.mhCollageIdx, 10);
                const tr = mix.tracks[idx] || mix.tracks[0];
                if (tr) playList(mix.tracks, tr, false);
            });
        });
        if (window.__yearRecapBindCard) window.__yearRecapBindCard(paneHome);
        paneHome.querySelector('#mh-daily-head-open')?.addEventListener('click', () => openSubpage('daily_mix'));
        paneHome.querySelector('#mh-open-daily-mix')?.addEventListener('click', () => openSubpage('daily_mix'));
        paneHome.querySelector('#mh-open-stats-card')?.addEventListener('click', () => openSubpage('stats'));

        paneHome.querySelectorAll('[data-mh-mix-idx]').forEach(row => {
            row.addEventListener('click', (e) => {
                if (e.target.closest('.mh-track-more')) return;
                const idx = parseInt(row.dataset.mhMixIdx, 10);
                if (mix.tracks[idx]) playList(mix.tracks, mix.tracks[idx], false);
            });
        });
        paneHome.querySelectorAll('[data-mh-more-idx]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const idx = parseInt(btn.dataset.mhMoreIdx, 10);
                if (mix.tracks[idx]) openTrackOptions(mix.tracks[idx]);
            });
        });
    }

    // Bài đang phát: sáng viền các ô/hàng tương ứng trong trang phụ (Daily Mix…)
    function currentTrackKey() {
        try {
            // playlist/currentIndex là biến toàn cục kiểu let (không nằm trên window) nên đọc trực tiếp
            const pl = (typeof playlist !== 'undefined') ? playlist : window.playlist;
            const ci = (typeof currentIndex !== 'undefined') ? currentIndex : window.currentIndex;
            const cur = (Array.isArray(pl) && typeof ci === 'number' && ci >= 0) ? pl[ci] : null;
            return cur ? (keyOf(cur) || '') : '';
        } catch (e) { return ''; }
    }
    let lastNowKey = null, lastNowPlaying = null, lastNowSrc = null;
    function syncNowPlaying(force) {
        const ov = document;
        const SEL = '#m-pane-home [data-mh-k], #mh-page-overlay [data-mh-k]';
        const k = currentTrackKey();
        const src = window.__activePlaybackSource || null;
        let playing = false;
        try { const a = document.getElementById('audio-element'); playing = !!(a && !a.paused && !a.ended); } catch (e) {}
        if (!force && k === lastNowKey && playing === lastNowPlaying && src === lastNowSrc && !ov.querySelector(SEL.split(',').map(x => x.trim() + ':not([data-mh-now-init])').join(','))) return;
        lastNowKey = k; lastNowPlaying = playing; lastNowSrc = src;
        ov.querySelectorAll(SEL).forEach(el => {
            el.setAttribute('data-mh-now-init', '1');
            const on = (src === 'daily_mix') && !!k && el.getAttribute('data-mh-k') === k;
            el.classList.toggle('mh-now', on);
            el.classList.toggle('mh-now-paused', on && !playing);
        });
    }
    window.__syncHomeNowPlaying = syncNowPlaying;
    (function bindNowPlaying() {
        const a = document.getElementById('audio-element');
        if (a && !a.__mhNowBound) {
            a.__mhNowBound = true;
            ['play', 'playing', 'pause', 'loadstart', 'loadedmetadata', 'emptied', 'ended'].forEach(ev => a.addEventListener(ev, () => syncNowPlaying(true), { passive: true }));
        }
        // Dự phòng khi chuyển bài qua đường native (không bắn sự kiện audio): kiểm tra nhẹ khi trang phụ đang mở
        setInterval(() => {
            if (!document.hidden) syncNowPlaying();
        }, 700);
    })();

    function renderDailyMixDetail(host) {
        const mix = getDailyMix();
        const totalDur = mix.tracks.reduce((a, t) => a + (Number(t && t.duration) || 0), 0);
        const t0 = mix.tracks[0], t1 = mix.tracks[1], t2 = mix.tracks[2];

        host.innerHTML = `
        <div class="mh-scroll mh-subview">
            <div class="mh-top-nav">
                <button type="button" class="mh-nav-circle" id="mh-dm-back" aria-label="Back">
                    <span class="material-symbols-rounded">arrow_back</span>
                </button>
            </div>

            <div class="mh-dm-collage">
                <div class="mh-dm-c1" role="button" tabindex="0" data-mh-dm-art="0" data-mh-k="${esc(t0 ? keyOf(t0) : '')}" title="${esc(t0 ? trackTitle(t0) : '')}">${artImgOrIcon(t0, 40)}</div>
                <div class="mh-dm-c2" role="button" tabindex="0" data-mh-dm-art="1" data-mh-k="${esc(t1 ? keyOf(t1) : '')}" title="${esc(t1 ? trackTitle(t1) : '')}">${artImgOrIcon(t1, 56)}</div>
                <div class="mh-dm-c3" role="button" tabindex="0" data-mh-dm-art="2" data-mh-k="${esc(t2 ? keyOf(t2) : '')}" title="${esc(t2 ? trackTitle(t2) : '')}">${artImgOrIcon(t2, 38)}</div>
            </div>

            <div class="mh-dm-title-row">
                <div>
                    <h2 class="mh-dm-title">Daily Mix</h2>
                    <p class="mh-dm-meta">${mix.tracks.length} ${esc(T('bài hát', 'songs', '首歌曲', '首歌曲'))}${totalDur > 0 ? ` • ${esc(fmtClockHMS(totalDur))}` : ''}</p>
                </div>
                <button type="button" class="mh-ai-star-btn" id="mh-dm-ai-btn" title="${esc(T('Tạo Daily Mix bằng AI', 'AI Playlist Generator', '使用 AI 生成 Daily Mix', '使用 AI 產生 Daily Mix'))}">
                    ${scallopedBadgeSvg('auto_awesome', 'var(--md-sys-color-primary-container)')}
                </button>
            </div>

            <div class="mh-dm-actions">
                <button type="button" class="mh-big-pill primary" id="mh-dm-play">
                    <span class="material-symbols-rounded">play_arrow</span>
                    <span>${esc(T('Phát ngay', 'Play it', '立即播放', '立即播放'))}</span>
                </button>
                <button type="button" class="mh-big-pill tonal" id="mh-dm-shuffle">
                    <span class="material-symbols-rounded">shuffle</span>
                    <span>${esc(T('Trộn bài', 'Shuffle', '随机播放', '隨機播放'))}</span>
                </button>
            </div>

            <div class="mh-dm-list">
                ${mix.tracks.map((tr, idx) => `
                <div class="mh-dm-row" data-mh-dm-idx="${idx}" data-mh-k="${esc(keyOf(tr) || '')}">
                    <div class="mh-dm-thumb">${artImgOrIcon(tr, 22)}</div>
                    <div class="mh-track-tx">
                        <div class="mh-track-t">${esc(trackTitle(tr))}</div>
                        <div class="mh-track-a">${esc(trackArtist(tr))}</div>
                    </div>
                    <button type="button" class="mh-track-more" data-mh-dm-more="${idx}" aria-label="More">
                        <span class="material-symbols-rounded">more_vert</span>
                    </button>
                </div>`).join('')}
            </div>
        </div>`;

        syncNowPlaying();
        host.querySelector('#mh-dm-back')?.addEventListener('click', () => closeSubpage());
        host.querySelector('#mh-dm-play')?.addEventListener('click', () => playList(mix.tracks, mix.tracks[0], false));
        host.querySelector('#mh-dm-shuffle')?.addEventListener('click', () => playList(mix.tracks, null, true));
        host.querySelector('#mh-dm-ai-btn')?.addEventListener('click', () => openAiSheet());
        host.querySelectorAll('[data-mh-dm-art]').forEach(el => {
            el.addEventListener('click', () => {
                const idx = parseInt(el.dataset.mhDmArt, 10);
                const tr = mix.tracks[idx] || mix.tracks[0];
                if (tr) playList(mix.tracks, tr, false);
            });
        });

        host.querySelectorAll('[data-mh-dm-idx]').forEach(row => {
            row.addEventListener('click', (e) => {
                if (e.target.closest('.mh-track-more')) return;
                const idx = parseInt(row.dataset.mhDmIdx, 10);
                if (mix.tracks[idx]) playList(mix.tracks, mix.tracks[idx], false);
            });
        });
        host.querySelectorAll('[data-mh-dm-more]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const idx = parseInt(btn.dataset.mhDmMore, 10);
                if (mix.tracks[idx]) openTrackOptions(mix.tracks[idx]);
            });
        });
    }

    function renderAiSheetBoxHtml() {
        return `
        <div class="mh-sheet-box" id="mh-ai-box" role="dialog" aria-modal="true">
            <div class="mh-sheet-grip"></div>
            <div class="mh-ai-head">
                <div class="mh-ai-drop"><span class="material-symbols-rounded">auto_awesome</span></div>
                <div>
                    <h3>Daily Mix</h3>
                    <p>${esc(T('Trình tạo Playlist AI', 'AI Playlist Generator', 'AI 播放列表生成器', 'AI 播放清單產生器'))}</p>
                </div>
            </div>
            <p class="mh-ai-desc">${esc(T('Mô tả tâm trạng, khung cảnh hoặc hoạt động để AI chọn lọc danh sách phát phù hợp từ thư viện của bạn.', 'Describe the vibe, mood, or activity and let AI curate the perfect playlist from your library.', '描述心情、场景或活动，让 AI 从您的音乐库中精选歌单。', '描述心情、場景或活動，讓 AI 從您的音樂庫中精選清單。'))}</p>
            <div class="mh-ai-size-card">
                <div class="mh-ai-size-t">${esc(T('Số lượng bài hát', 'Playlist size', '歌曲数量', '歌曲數量'))}</div>
                <div class="mh-ai-size-grid">
                    <label class="mh-ai-field">
                        <span>${esc(T('Tối thiểu', 'Min songs', '最少', '最少'))}</span>
                        <input type="number" id="mh-ai-min" min="3" max="50" value="5">
                    </label>
                    <label class="mh-ai-field">
                        <span>${esc(T('Tối đa', 'Max songs', '最多', '最多'))}</span>
                        <input type="number" id="mh-ai-max" min="5" max="50" value="15">
                    </label>
                </div>
            </div>
            <textarea id="mh-ai-prompt" class="mh-ai-textarea" rows="3" placeholder="${esc(T('VD: Nhạc chill buổi tối, tập trung học bài, năng lượng chạy bộ...', 'e.g. Chill evening vibes, upbeat workout energy...', '例如：夜晚放松、专注学习、跑步活力...', '例如：夜晚放鬆、專注學習、跑步活力...'))}"></textarea>
            <button type="button" class="mh-ai-gen-btn" id="mh-ai-go" ${aiGenerating ? 'disabled' : ''}>
                <span class="material-symbols-rounded">${aiGenerating ? 'hourglass_top' : 'auto_awesome'}</span>
                <span>${esc(aiGenerating ? T('Đang tạo danh sách...', 'Generating...', '正在生成...', '正在產生...') : T('Tạo Playlist', 'Generate Playlist', '生成歌单', '產生清單'))}</span>
            </button>
        </div>`;
    }

    function bindAiSheetEvents(scrim) {
        const box = scrim.querySelector('#mh-ai-box');
        scrim.onclick = (e) => {
            if (e.target === scrim && !aiGenerating) closeAiSheet();
        };
        box?.addEventListener('click', (e) => e.stopPropagation());
        const goBtn = scrim.querySelector('#mh-ai-go');
        goBtn?.addEventListener('click', () => {
            if (aiGenerating) return;
            // Chưa có API key -> mở Settings > AI Integration
            let hasKey = false;
            try { const c = JSON.parse(localStorage.getItem(AI_CFG_KEY) || 'null'); hasKey = !!(c && c.apiKey); } catch (e) {}
            if (!hasKey) {
                closeAiSheet();
                if (typeof window.__openSettingsTab === 'function') window.__openSettingsTab('ai');
                if (typeof window.showToast === 'function') window.showToast(T('Cần nhập API key để dùng AI tạo Daily Mix', 'Add an API key to generate a Daily Mix with AI'), 'key', 3000);
                return;
            }
            const minV = scrim.querySelector('#mh-ai-min')?.value || 5;
            const maxV = scrim.querySelector('#mh-ai-max')?.value || 15;
            const pr = scrim.querySelector('#mh-ai-prompt')?.value || '';
            aiGenerating = true;
            goBtn.disabled = true;
            goBtn.innerHTML = `<span class="material-symbols-rounded">hourglass_top</span><span>${esc(T('Đang tạo danh sách...', 'Generating...'))}</span>`;
            runAiDailyMix(pr, minV, maxV);
        });
    }

    // Thống kê nghe nhạc của bài đang phát -> thẻ chia sẻ
    window.__openTrackRecap = function () {
        let tr = null;
        try { const st0 = window.__mcpPlayerApi && window.__mcpPlayerApi.getState && window.__mcpPlayerApi.getState(); tr = st0 && st0.track; } catch (e) {}
        const meta = tr && extractTrackMeta(tr);
        if (!meta) { try { window.showToast && showToast(T('Chưa có bài đang phát', 'Nothing is playing'), 'info', 2200); } catch (e) {} return false; }
        const key = String(meta.k || '').toLowerCase();
        const evs = getAllEvents().filter(e => String(e.k || '').toLowerCase() === key);
        if (!evs.length) { try { window.showToast && showToast(T('Bài này chưa có dữ liệu nghe', 'No listening data for this track yet'), 'info', 2500); } catch (e) {} return false; }
        const totalSec = evs.reduce((a, e) => a + (Number(e.sec) || 0), 0);
        const times = evs.map(e => e.ts || 0).filter(Boolean);
        const all = computeStats('all');
        const rankIdx = all.topSongs.findIndex(x => String(x.id || '').toLowerCase() === key);
        const fmtD = ts => { const d = new Date(ts); return d.getDate() + '/' + (d.getMonth() + 1) + '/' + d.getFullYear(); };
        window.__openRecapCard && window.__openRecapCard({
            mode: 'track',
            periodLabel: T('Bài hát', 'Track'),
            trackName: meta.title || (tr.title || tr.name || ''), trackArtist: meta.artist || tr.artist || '',
            cover: (tr && tr.cover) || '',
            totalSec, totalPlays: evs.length,
            rank: rankIdx >= 0 ? rankIdx + 1 : 0, ranked: all.topSongs.length,
            firstTs: times.length ? fmtD(Math.min.apply(null, times)) : '', lastTs: times.length ? fmtD(Math.max.apply(null, times)) : ''
        });
        return true;
    };

    // Nguồn dữ liệu cho màn Recap năm (js/36-year-recap.js): toàn bộ lượt nghe + thư viện hiện tại (chỉ đọc)
    window.__recapSource = function () {
        return { events: getAllEvents(), pool: getPool(), meta: extractTrackMeta, keyOf: keyOf };
    };

    // Mở thẻ Recap cho khoảng 'month' | 'year' (dùng từ trang Thống kê và từ menu Chia sẻ)
    window.__openListeningRecap = function (range) {
        range = range === 'year' ? 'year' : 'month';
        if (range === 'year' && typeof window.__openYearRecap === 'function') return window.__openYearRecap();
        const st = computeStats(range);
        if (!st.totalPlays) { try { window.showToast && showToast(T('Chưa có dữ liệu nghe nhạc để tạo thẻ', 'No listening data yet'), 'info', 2500); } catch (e) {} return false; }
        const top = st.topSongs[0];
        let cover = '';
        try {
            if (top) {
                const tr = getPool().find(x => { const m = extractTrackMeta(x); return m && m.k === top.id; });
                cover = (tr && tr.cover) || '';
            }
        } catch (e) {}
        const now = new Date();
        const periodLabel = range === 'year' ? String(now.getFullYear()) : (curLang() === 'zh-CN' || curLang() === 'zh-TW' ? (now.getFullYear() + '年' + (now.getMonth() + 1) + '月') : T('Tháng ', 'Month ') + (now.getMonth() + 1) + '/' + now.getFullYear());
        const pick = (arr) => arr[0] ? { name: arr[0].name, sub: arr[0].sub || '', sec: arr[0].sec, plays: arr[0].plays } : null;
        window.__openRecapCard && window.__openRecapCard({
            periodLabel, totalSec: st.totalSec, totalPlays: st.totalPlays, cover,
            topSong: pick(st.topSongs), topArtist: pick(st.topArtists), topGenre: pick(st.topGenres)
        });
        return true;
    };

    function renderListeningStats(host) {
        const st = computeStats(statsRange);
        const ranges = [
            { id: 'today', vi: 'Hôm nay', en: 'Today', cn: '今天', tw: '今天' },
            { id: 'week', vi: 'Tuần này', en: 'Week to Date', cn: '本周', tw: '本週' },
            { id: 'month', vi: 'Tháng này', en: 'Month to Date', cn: '本月', tw: '本月' },
            { id: 'year', vi: 'Năm nay', en: 'Year to Date', cn: '今年', tw: '今年' },
            { id: 'all', vi: 'Tất cả', en: 'All Time', cn: '全部时间', tw: '全部時間' }
        ];
        const metrics = [
            { id: 'time', vi: 'Thời gian nghe', en: 'Listening time', cn: '收听时长', tw: '聆聽時長' },
            { id: 'plays', vi: 'Lượt phát', en: 'Play count', cn: '播放次数', tw: '播放次數' },
            { id: 'avg', vi: 'TB phiên nghe', en: 'Avg. session', cn: '平均会话', tw: '平均會話' }
        ];
        const cats = [
            { id: 'song', vi: 'Bài hát', en: 'Song', cn: '歌曲', tw: '歌曲' },
            { id: 'album', vi: 'Album', en: 'Album', cn: '专辑', tw: '專輯' },
            { id: 'artist', vi: 'Nghệ sĩ', en: 'Artist', cn: '歌手', tw: '歌手' },
            { id: 'genre', vi: 'Thể loại', en: 'Genre', cn: '流派', tw: '類型' }
        ];

        const hasTimelineData = st.totalPlays > 0;
        const bucketVal = (b) => timelineMetric === 'plays' ? b.plays : (timelineMetric === 'avg' ? b.avg : b.sec);
        const maxBucket = Math.max(1, ...st.buckets.map(bucketVal));

        const catList = topCategory === 'album' ? st.topAlbums
            : (topCategory === 'artist' ? st.topArtists
                : (topCategory === 'genre' ? st.topGenres : st.topSongs));
        const maxCat = Math.max(1, ...(catList.slice(0, 5).map(x => x.sec)));

        const pool = getPool();
        const coverByKey = new Map();
        const coverByAlbum = new Map();
        pool.forEach(t => {
            if (!t || !t.cover) return;
            const k = keyOf(t);
            if (k && !coverByKey.has(k)) coverByKey.set(k, t.cover);
            const al = String(t.album || '').trim().toLowerCase();
            if (al && al !== 'unknown album' && !coverByAlbum.has(al)) coverByAlbum.set(al, t.cover);
        });
        const resolveStatCover = (item, kind) => {
            if (!item) return '';
            if (kind === 'song') return coverByKey.get(item.id) || (item.key ? coverByKey.get(item.key) : '') || '';
            if (kind === 'album') return coverByAlbum.get(item.id) || (item.key ? coverByKey.get(item.key) : '') || '';
            return '';
        };
        const renderRankBadge = (num, coverUrl, variant) => {
            if (coverUrl) {
                return `<span class="mh-rank-art ${variant}"><img src="${esc(coverUrl)}" alt="" loading="lazy" onerror="this.parentNode.classList.add('no-art');this.remove();"><span class="mh-rank-art-num">${num}</span></span>`;
            }
            return `<span class="mh-rank-art ${variant} no-art"><span class="mh-rank-art-num">${num}</span></span>`;
        };

        const activeDayLabel = st.mostActiveDay
            ? st.mostActiveDay.date.toLocaleDateString(curLocale(), { weekday: 'short', month: 'short', day: 'numeric' })
            : '—';
        const activeDaySub = st.mostActiveDay
            ? `${fmtDurationHM(st.mostActiveDay.sec)} • ${st.mostActiveDay.plays} ${T('lượt phát', 'plays', '次播放', '次播放')}`
            : T('Chưa có lượt phát nào', 'No playback yet', '暂无播放记录', '尚無播放記錄');

        host.innerHTML = `
        <div class="mh-scroll mh-subview mh-stats-page">
            <div class="mh-top-nav between">
                <button type="button" class="mh-nav-circle" id="mh-st-back" aria-label="Back">
                    <span class="material-symbols-rounded">arrow_back</span>
                </button>
                <button type="button" class="mh-nav-circle" id="mh-st-refresh" aria-label="Refresh">
                    <span class="material-symbols-rounded">refresh</span>
                </button>
            </div>

            <h1 class="mh-page-title">${esc(T('Thống kê nghe nhạc', 'Listening Stats', '听歌统计', '聽歌統計'))}</h1>

            <div class="mh-chip-scroll" role="tablist">
                ${ranges.map(r => `<button type="button" class="mh-pill-chip ${statsRange === r.id ? 'on' : ''}" data-st-range="${r.id}">${esc(T(r.vi, r.en, r.cn, r.tw))}</button>`).join('')}
            </div>

            <div class="mh-stat-tiles">
                <div class="mh-stat-tile primary">
                    <span>${esc(T('Thời gian nghe', 'Listening', '收听时长', '聆聽時長'))}</span>
                    <strong>${st.totalSec > 0 ? esc(fmtDurationHM(st.totalSec)) : '--'}</strong>
                </div>
                <div class="mh-stat-tile tertiary">
                    <span>${esc(T('Lượt phát', 'Plays', '播放次数', '播放次數'))}</span>
                    <strong>${st.totalPlays > 0 ? st.totalPlays : '--'}</strong>
                </div>
            </div>

            ${(() => {
                const ySeason = statsRange === 'year' && window.__yearRecapSeasonYear ? window.__yearRecapSeasonYear() : 0;
                if (ySeason) return `<button type="button" class="mh-recap-btn" id="mh-st-recap"><span class="material-symbols-rounded">auto_awesome</span>${esc(T('Tạo Recap ' + ySeason, 'Create ' + ySeason + ' Recap', '生成 ' + ySeason + ' Recap', '產生 ' + ySeason + ' Recap'))}</button>`;
                return (statsRange === 'month' || statsRange === 'year') && st.totalPlays > 0 ? `<button type="button" class="mh-recap-btn" id="mh-st-recap"><span class="material-symbols-rounded">auto_awesome</span>${esc(T('Tạo thẻ Recap', 'Create Recap card', '生成 Recap 卡片', '產生 Recap 卡片'))}</button>` : '';
            })()}

            <div class="mh-sec-head">
                <h2>${esc(T('Dòng thời gian nghe', 'Listening timeline', '听歌时间线', '聽歌時間線'))}</h2>
                <p>${esc(T('Tổng thời lượng nghe trong khoảng thời gian đã chọn. Các cột giúp bạn dễ so sánh thói quen nghe nhạc.', 'Total listening captured in the selected range. Daily bars make week-to-week habits easy to compare.', '所选时间范围内的总收听时长，柱状图方便对比听歌习惯。', '所選時間範圍內的總聆聽時長，長條圖方便對比聽歌習慣。'))}</p>
            </div>
            <div class="mh-chip-wrap">
                ${metrics.map(m => `<button type="button" class="mh-sm-chip ${timelineMetric === m.id ? 'on' : ''}" data-st-metric="${m.id}">${esc(T(m.vi, m.en, m.cn, m.tw))}</button>`).join('')}
            </div>

            <div class="mh-panel-card">
                ${hasTimelineData ? `
                <div class="mh-timeline-bars">
                    ${st.buckets.map(b => {
                        const v = bucketVal(b);
                        const h = v > 0 ? Math.max(12, Math.round((v / maxBucket) * 96)) : 8;
                        return `
                        <div class="mh-tbar-col">
                            <span class="mh-tbar-v">${v > 0 ? (timelineMetric === 'plays' ? v : String(fmtDurationHM(v)).replace(/\s+/g, '')) : ''}</span>
                            <div class="mh-tbar-track"><span class="mh-tbar ${v > 0 ? 'has' : ''}" style="height:${h}px"></span></div>
                            <span class="mh-tbar-l">${esc(b.label)}</span>
                        </div>`;
                    }).join('')}
                </div>` : `
                <div class="mh-empty-state">
                    ${scallopedBadgeSvg('play_circle', 'var(--md-sys-color-primary-container)')}
                    <h4>${esc(T('Chưa có dữ liệu nghe nhạc', 'No listening data yet'))}</h4>
                    <p>${esc(T('Hãy bấm phát nhạc để bắt đầu ghi lại dòng thời gian nghe của bạn', 'Press play to start building your listening timeline'))}</p>
                </div>`}
            </div>

            <div class="mh-sec-head">
                <h2>${esc(T('Danh mục hàng đầu', 'Top categories', '热门分类', '熱門分類'))}</h2>
                <p>${esc(T('So sánh cách bạn nghe theo thể loại, nghệ sĩ, album và bài hát.', 'Compare how you listen across genres, artists, albums, and songs.', '按流派、歌手、专辑和歌曲对比您的收听偏好。', '依類型、歌手、專輯與歌曲對比您的聆聽偏好。'))}</p>
            </div>
            <div class="mh-chip-wrap">
                ${cats.map(c => `<button type="button" class="mh-sm-chip ${topCategory === c.id ? 'on' : ''}" data-st-cat="${c.id}">${esc(T(c.vi, c.en, c.cn, c.tw))}</button>`).join('')}
            </div>

            <div class="mh-panel-card">
                ${catList.length ? `
                <div class="mh-rank-list">
                    ${catList.slice(0, 5).map((item, i) => `
                    <div class="mh-rank-row">
                        ${renderRankBadge(i + 1, resolveStatCover(item, topCategory), 'cat')}
                        <div class="mh-rank-body">
                            <div class="mh-rank-top">
                                <span class="mh-rank-name">${esc(item.name)}</span>
                                <span class="mh-rank-meta">${esc(fmtDurationHM(item.sec))}</span>
                            </div>
                            <div class="mh-rank-bar"><span style="width:${Math.max(8, Math.round((item.sec / maxCat) * 100))}%"></span></div>
                        </div>
                    </div>`).join('')}
                </div>` : `
                <div class="mh-empty-state">
                    ${scallopedBadgeSvg('music_note', 'var(--md-sys-color-primary-container)')}
                    <h4>${esc(T('Chưa có dữ liệu danh mục', 'No category data yet'))}</h4>
                    <p>${esc(T('Bấm phát nhạc để hiển thị các điểm nổi bật của bạn', 'Press play to surface your listening highlights'))}</p>
                </div>`}
            </div>

            <div class="mh-panel-card mh-habits-card">
                <h3>${esc(T('Thói quen nghe nhạc', 'Listening habits'))}</h3>
                <div class="mh-habit-row">
                    <span class="material-symbols-rounded">history</span>
                    <div><span>${esc(T('Tổng số phiên nghe', 'Total sessions'))}</span><strong>${st.totalSessions}</strong></div>
                </div>
                <div class="mh-habit-row">
                    <span class="material-symbols-rounded">hearing</span>
                    <div><span>${esc(T('Phiên trung bình', 'Avg session'))}</span><strong>${esc(fmtDurationHM(st.avgSessionSec))}</strong></div>
                </div>
                <div class="mh-habit-row">
                    <span class="material-symbols-rounded">bolt</span>
                    <div><span>${esc(T('Phiên dài nhất', 'Longest session'))}</span><strong>${st.longestSessionSec > 0 ? esc(fmtDurationHM(st.longestSessionSec)) : '—'}</strong></div>
                </div>
                <div class="mh-habit-row">
                    <span class="material-symbols-rounded">auto_graph</span>
                    <div><span>${esc(T('Số phiên / ngày', 'Sessions/day'))}</span><strong>${st.sessionsPerDay.toFixed(1)}</strong></div>
                </div>
                <div class="mh-habit-active">
                    <span class="mh-habit-cal"><span class="material-symbols-rounded">calendar_month</span></span>
                    <div>
                        <div class="mh-ha-lbl">${esc(T('Ngày hoạt động nhiều nhất', 'Most active day'))}</div>
                        <div class="mh-ha-val">${esc(activeDayLabel)}</div>
                        <div class="mh-ha-sub">${esc(activeDaySub)}</div>
                    </div>
                </div>
            </div>

            <div class="mh-tinted-outer primary">
                <h3>${esc(T('Nghệ sĩ hàng đầu', 'Top artists'))}</h3>
                <div class="mh-tinted-inner">
                    ${st.topArtists.length ? st.topArtists.slice(0, 5).map((ar, idx) => `
                    <div class="mh-simple-rank">
                        <span class="mh-sr-idx">${idx + 1}</span>
                        <span class="mh-sr-name">${esc(ar.name)}</span>
                        <span class="mh-sr-val">${esc(fmtDurationHM(ar.sec))}</span>
                    </div>`).join('') : `
                    <div class="mh-empty-state compact">
                        ${scallopedBadgeSvg('music_note', 'var(--md-sys-color-primary-container)')}
                        <h4>${esc(T('Chưa có nghệ sĩ hàng đầu', 'No top artists'))}</h4>
                        <p>${esc(T('Tiếp tục nghe nhạc và nghệ sĩ yêu thích của bạn sẽ xuất hiện ở đây.', 'Keep listening and your favorite artists will show up here.'))}</p>
                    </div>`}
                </div>
            </div>

            <div class="mh-tinted-outer tertiary">
                <h3>${esc(T('Album hàng đầu', 'Top albums'))}</h3>
                <div class="mh-tinted-inner">
                    ${st.topAlbums.length ? st.topAlbums.slice(0, 5).map((al, idx) => `
                    <div class="mh-simple-rank">
                        <span class="mh-sr-idx">${idx + 1}</span>
                        <span class="mh-sr-name">${esc(al.name)}</span>
                        <span class="mh-sr-val">${esc(fmtDurationHM(al.sec))}</span>
                    </div>`).join('') : `
                    <div class="mh-empty-state compact">
                        ${scallopedBadgeSvg('album', 'var(--md-sys-color-primary-container)')}
                        <h4>${esc(T('Chưa có album hàng đầu', 'No top albums'))}</h4>
                        <p>${esc(T('Các album bạn hay nghe lại sẽ xuất hiện tại đây.', 'Albums you revisit often will appear here.'))}</p>
                    </div>`}
                </div>
            </div>

            <div class="mh-panel-card">
                <div class="mh-card-head-in">
                    <h3>${esc(T('Độ tập trung bài hát', 'Track concentration'))}</h3>
                    <p>${esc(T('Tỷ lệ thời gian nghe phân bổ vào các bài hát hàng đầu của bạn.', 'How your listening time is distributed across your top tracks.'))}</p>
                </div>
                <div class="mh-tinted-inner">
                    ${st.totalSec > 0 ? `
                    <div class="mh-conc-box">
                        <div class="mh-conc-big">${st.concentrationPct}%</div>
                        <p>${esc(T('thời gian nghe dành cho Top 3 bài hát hàng đầu', 'of listening time spent on your Top 3 tracks'))}</p>
                        <div class="mh-conc-track"><span style="width:${st.concentrationPct}%"></span></div>
                    </div>` : `
                    <div class="mh-empty-state compact">
                        ${scallopedBadgeSvg('auto_graph', 'var(--md-sys-color-primary-container)')}
                        <h4>${esc(T('Chưa có dữ liệu tập trung', 'No concentration data yet'))}</h4>
                        <p>${esc(T('Nghe thêm bài hát để xem mức độ tập trung gu nhạc của bạn.', 'Play more tracks to see how focused your listening is.'))}</p>
                    </div>`}
                </div>
            </div>

            <div class="mh-panel-card">
                <div class="mh-card-head-in">
                    <h3>${esc(T('Bài hát trong khoảng này', 'Tracks in this range'))}</h3>
                    <p>${esc(T('Những bài nghe nhiều nhất (theo thời gian nghe) trong khoảng thời gian đã chọn.', 'Most listened tracks (by listening time) for the selected time range.'))}</p>
                </div>
                <div class="mh-tinted-inner">
                    ${st.topSongs.length ? st.topSongs.slice(0, 8).map((sg, idx) => `
                    <div class="mh-simple-rank clickable" data-st-play-key="${esc(sg.id)}">
                        ${renderRankBadge(idx + 1, resolveStatCover(sg, 'song'), 'track')}
                        <div class="mh-sr-col">
                            <span class="mh-sr-name">${esc(sg.name)}</span>
                            <span class="mh-sr-sub">${esc(sg.sub)}</span>
                        </div>
                        <span class="mh-sr-val">${esc(fmtDurationHM(sg.sec))}</span>
                    </div>`).join('') : `
                    <div class="mh-empty-state compact">
                        ${scallopedBadgeSvg('music_note', 'var(--md-sys-color-primary-container)')}
                        <h4>${esc(T('Chưa có bài hát hàng đầu', 'No top tracks'))}</h4>
                        <p>${esc(T('Nghe các bài yêu thích để thấy chúng nổi bật tại đây.', 'Listen to your favorites to see them highlighted here.'))}</p>
                    </div>`}
                </div>
            </div>
        </div>`;

        host.querySelector('#mh-st-recap')?.addEventListener('click', () => window.__openListeningRecap && window.__openListeningRecap(statsRange));
        host.querySelector('#mh-st-back')?.addEventListener('click', () => closeSubpage());
        host.querySelector('#mh-st-refresh')?.addEventListener('click', () => {
            try { syncNativeListeningLog(true); } catch (e) {}
            renderSubpageContent(host, true);
        });
        host.querySelectorAll('[data-st-range]').forEach(b => b.addEventListener('click', () => { statsRange = b.dataset.stRange; renderSubpageContent(host, true); }));
        host.querySelectorAll('[data-st-metric]').forEach(b => b.addEventListener('click', () => { timelineMetric = b.dataset.stMetric; renderSubpageContent(host, true); }));
        host.querySelectorAll('[data-st-cat]').forEach(b => b.addEventListener('click', () => { topCategory = b.dataset.stCat; renderSubpageContent(host, true); }));

        host.querySelectorAll('[data-st-play-key]').forEach(row => {
            row.addEventListener('click', () => {
                const k = row.dataset.stPlayKey;
                const pool = getPool();
                const found = pool.find(t => keyOf(t) === k);
                if (found) playList(pool, found, false);
            });
        });
    }

    function renderSubpageContent(host, keepScroll) {
        const y = keepScroll ? host.scrollTop : 0;
        const chipX = keepScroll ? (host.querySelector('.mh-chip-scroll')?.scrollLeft || 0) : 0;
        if (view === 'daily_mix') renderDailyMixDetail(host);
        else if (view === 'stats') renderListeningStats(host);
        if (keepScroll) {
            host.scrollTop = y;
            const cs = host.querySelector('.mh-chip-scroll');
            if (cs && chipX) cs.scrollLeft = chipX;
        }
    }

    // Listening Stats tự cập nhật mỗi phút khi đang mở trang (nút refresh cập nhật ngay)
    setInterval(() => {
        if (view !== 'stats' || document.hidden || !pageOverlay || !pageOverlay.classList.contains('open')) return;
        try { syncNativeListeningLog(true); } catch (e) {}
        renderSubpageContent(pageOverlay, true);
    }, 60000);

    function render() {
        hookTelemetry();
        renderMainHome();
        if (view !== 'main' && pageOverlay && pageOverlay.classList.contains('open')) {
            renderSubpageContent(pageOverlay, true);
        }
    }

    // Public hooks called by js/04-mobile-ui.js, js/05-android-bridge.js & Settings > Developer Features
    window.__renderMobileHome = function () {
        checkDateRolloverAndRefresh(false);
        syncNativeListeningLog(true);
        render();
    };
    window.__recreateDailyMixFromHistory = function (opts) {
        return recreateDailyMixFromHistory(Object.assign({ manual: true, rotateLayout: true }, opts || {}));
    };
    window.__getDailyMix = getDailyMix;
    window.__handleMobileHomeAiBack = function () {
        if (aiSheetOpen && aiScrim && aiScrim.classList.contains('open')) {
            if (!aiGenerating) closeAiSheet();
            return true;
        }
        return false;
    };
    window.__handleMobileHomeBack = function () {
        if (window.__handleMobileHomeAiBack()) return true;
        if (view !== 'main' && pageOverlay && pageOverlay.classList.contains('open')) {
            closeSubpage();
            return true;
        }
        return false;
    };

    window.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            window.__handleMobileHomeBack();
        }
    });

    window.addEventListener('mp-language-changed', () => {
        render();
        if (aiSheetOpen && !aiGenerating && aiScrim && aiScrim.classList.contains('open')) {
            const minVal = aiScrim.querySelector('#mh-ai-min')?.value || '5';
            const maxVal = aiScrim.querySelector('#mh-ai-max')?.value || '15';
            const prVal = aiScrim.querySelector('#mh-ai-prompt')?.value || '';
            aiScrim.innerHTML = renderAiSheetBoxHtml();
            const minEl = aiScrim.querySelector('#mh-ai-min');
            const maxEl = aiScrim.querySelector('#mh-ai-max');
            const prEl = aiScrim.querySelector('#mh-ai-prompt');
            if (minEl) minEl.value = minVal;
            if (maxEl) maxEl.value = maxVal;
            if (prEl) prEl.value = prVal;
            bindAiSheetEvents(aiScrim);
        }
    });

    // When user likes/unlikes a track, refresh non-AI Daily Mix cache so liked tracks are prioritized immediately
    document.addEventListener('mp-liked-changed', () => {
        try {
            const cached = JSON.parse(localStorage.getItem(DAILY_MIX_KEY) || 'null');
            if (cached && !cached.isAi) localStorage.removeItem(DAILY_MIX_KEY);
        } catch (e) {}
        if (paneHome.classList.contains('active') || (pageOverlay && pageOverlay.classList.contains('open'))) render();
    });

    // Developer Features > Recreate Daily Mix button
    const devRecreateBtn = document.getElementById('dev-recreate-daily-mix-btn');
    if (devRecreateBtn) {
        devRecreateBtn.addEventListener('click', () => {
            const res = recreateDailyMixFromHistory({ manual: true, rotateLayout: true });
            const n = res && Array.isArray(res.tracks) ? res.tracks.length : 0;
            if (typeof showToast === 'function') {
                if (n > 0) {
                    showToast(
                        T(`Đã tạo lại Daily Mix (${n} bài hát) dựa trên lịch sử nghe`, `Recreated Daily Mix (${n} tracks) from listening history`, `已根据听歌历史重新生成 Daily Mix（${n} 首）`, `已根據聽歌歷史重新產生 Daily Mix（${n} 首）`),
                        'refresh',
                        3200
                    );
                } else {
                    showToast(
                        T('Đã xóa cache Daily Mix. Hãy thêm bài hát vào thư viện để tạo mới.', 'Cleared Daily Mix cache. Add songs to your library to build a new mix.'),
                        'info',
                        3200
                    );
                }
            }
        });
    }

    // Auto-recreate Daily Mix at 00:00 local midnight and whenever day/month changes on resume
    scheduleMidnightDailyMixRefresh();
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden) {
            syncNativeListeningLog(true);
            checkDateRolloverAndRefresh(false);
            scheduleMidnightDailyMixRefresh();
        } else {
            commitSession(false);
        }
    });
    window.addEventListener('focus', () => {
        syncNativeListeningLog(true);
        checkDateRolloverAndRefresh(false);
    });
    window.addEventListener('pagehide', () => {
        commitSession(false);
    });

    // Hydrate unlimited Native internal .mepl listening history + drain any pending native background / Quick Play logs
    hydrateHistoryFromNative();

    // Rotate expressive collage layout whenever user returns to Home tab
    let wasHomeActive = paneHome.classList.contains('active');
    try {
        const homeClassObs = new MutationObserver(() => {
            const nowActive = paneHome.classList.contains('active');
            if (nowActive && !wasHomeActive) {
                checkDateRolloverAndRefresh(false);
                pickNextCollageLayout();
                renderMainHome();
            }
            wasHomeActive = nowActive;
        });
        homeClassObs.observe(paneHome, { attributes: true, attributeFilter: ['class'] });
    } catch (e) {}

    // Initial render
    hookTelemetry();
    checkDateRolloverAndRefresh(false);
    if (paneHome.classList.contains('active')) {
        setTimeout(() => render(), 60);
    }

    window.__getListeningStatsForMcp = async function (range) {
        const valid = ['today', 'week', 'month', 'year', 'all'];
        const r = valid.includes(range) ? range : 'week';
        try { await syncNativeListeningLog(false); } catch (e) {}
        const st = computeStats(r);
        return {
            range: r,
            totalSec: st.totalSec,
            totalMinutes: Math.round((st.totalSec / 60) * 10) / 10,
            totalPlays: st.totalPlays,
            totalSessions: st.totalSessions,
            avgPerDaySec: st.avgPerDaySec,
            avgSessionSec: st.avgSessionSec,
            longestSessionSec: st.longestSessionSec,
            concentrationPct: st.concentrationPct,
            mostActiveDay: st.mostActiveDay ? { date: st.mostActiveDay.key, sec: st.mostActiveDay.sec, plays: st.mostActiveDay.plays } : null,
            topSongs: st.topSongs.slice(0, 10).map(x => ({ title: x.name, artist: x.sub, sec: x.sec, plays: x.plays })),
            topArtists: st.topArtists.slice(0, 10).map(x => ({ name: x.name, sec: x.sec, plays: x.plays })),
            topAlbums: st.topAlbums.slice(0, 10).map(x => ({ name: x.name, artist: x.sub, sec: x.sec, plays: x.plays })),
            topGenres: st.topGenres.slice(0, 10).map(x => ({ name: x.name, sec: x.sec, plays: x.plays })),
            buckets: st.buckets
        };
    };
})();
