/* Đánh dấu (Bookmark) + nhắc tiếp tục nghe bài dài.
 * - Chỉ LẮNG NGHE sự kiện của <audio id="audio-element"> (trên Android đã được giả lập bởi 13-native-audio.js), không sửa logic phát nhạc.
 * - Đánh dấu: thêm từ Song Sheet (tại vị trí đang phát), xem ở màn hình "Đánh dấu" (gom theo bài), bấm để nhảy tới đúng giây.
 * - Tiếp tục nghe: cài đặt Tắt / Hỏi / Tự động; chỉ áp dụng cho bài dài hơn ngưỡng (mặc định 20 phút).
 * - Dữ liệu: localStorage mp_audio_bookmarks_v1, mp_long_resume_v1. Đóng bằng window.__closeBookmarks() (nút Back của Android). */
(function () {
    'use strict';
    var BM_KEY = 'mp_audio_bookmarks_v1', RS_KEY = 'mp_long_resume_v1', MAX_POS = 200;

    function lang() {
        try {
            var l = localStorage.getItem('settings_language') || document.documentElement.lang || '';
            if (l === 'zh-TW') return 'zh-TW';
            if (/^zh/i.test(l)) return 'zh-CN';
            return /^en/i.test(l) ? 'en' : 'vi';
        } catch (e) { return 'vi'; }
    }
    function T(vi, en) {
        var l = lang();
        if (l === 'vi') return vi;
        if (l === 'en') return en;
        return window.__phrase ? window.__phrase(vi, en) : en;
    }
    function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
    function toast(m, ic) { try { window.showToast && window.showToast(m, ic || 'info'); } catch (e) { } }
    function ic(n, fill) { return '<span class="material-symbols-rounded"' + (fill ? ' style="font-variation-settings:\'FILL\' 1"' : '') + '>' + n + '</span>'; }
    function fmt(sec) {
        sec = Math.max(0, Math.floor(sec || 0));
        var h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60;
        return (h ? h + ':' + (m < 10 ? '0' : '') + m : m) + ':' + (s < 10 ? '0' : '') + s;
    }
    // Đánh dấu chỉ dành cho điện thoại (giao diện m-ui); PC không có màn hình / nút / cài đặt Đánh dấu
    function mobileUi() { return document.documentElement.classList.contains('m-ui'); }
    function getAudio() { return document.getElementById('audio-element'); }
    function keyOf(t) {
        try { if (window.__plApi && window.__plApi.key) return window.__plApi.key(t) || ''; } catch (e) { }
        return String((t && (t.nativeLocation || t.rawName || t.name)) || '').toLowerCase();
    }
    function curTrack() {
        try { if (typeof playlist !== 'undefined' && typeof currentIndex !== 'undefined' && playlist[currentIndex]) return playlist[currentIndex]; } catch (e) { }
        return null;
    }
    function pool() { try { return (window.__plApi && window.__plApi.pool && window.__plApi.pool()) || []; } catch (e) { return []; } }
    function findTrack(k) {
        var p = pool();
        for (var i = 0; i < p.length; i++) if (keyOf(p[i]) === k) return p[i];
        var c = curTrack();
        return c && keyOf(c) === k ? c : null;
    }
    function meta(t) {
        var m = null;
        try { m = window.__recapSource && window.__recapSource().meta(t); } catch (e) { }
        return {
            title: (m && m.title) || t.title || t.name || '',
            artist: (m && m.artist) || t.artist || '',
            cover: t.cover || ''
        };
    }

    // ---------- Lưu trữ ----------
    function loadBm() { try { var a = JSON.parse(localStorage.getItem(BM_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
    function saveBm(a) { try { localStorage.setItem(BM_KEY, JSON.stringify(a)); } catch (e) { } }
    function loadRs() {
        var d = { mode: 'off', min: 20, rewind: 5, pos: {} };
        try { var o = JSON.parse(localStorage.getItem(RS_KEY) || '{}'); if (o && typeof o === 'object') { d.mode = o.mode === 'ask' || o.mode === 'auto' ? o.mode : 'off'; d.min = +o.min > 0 ? +o.min : 20; d.rewind = o.rewind >= 0 ? +o.rewind : 5; d.pos = o.pos && typeof o.pos === 'object' ? o.pos : {}; } } catch (e) { }
        return d;
    }
    var RS = loadRs();
    function saveRs() {
        try {
            var ks = Object.keys(RS.pos);
            if (ks.length > MAX_POS) {
                ks.sort(function (a, b) { return (RS.pos[a].t || 0) - (RS.pos[b].t || 0); });
                ks.slice(0, ks.length - MAX_POS).forEach(function (k) { delete RS.pos[k]; });
            }
            localStorage.setItem(RS_KEY, JSON.stringify(RS));
        } catch (e) { }
    }

    // ---------- Đánh dấu ----------
    function addBookmark(track, ts, title) {
        var k = keyOf(track), m = meta(track), a = loadBm();
        a.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), k: k, title: title || (T('Đánh dấu ', 'Bookmark ') + fmt(ts)), st: m.title, ar: m.artist, ts: Math.floor(ts), ct: Date.now() });
        saveBm(a);
        toast(T('Đã thêm đánh dấu tại ', 'Bookmark added at ') + fmt(ts), 'bookmark_added');
    }
    function seekWhenReady(au, sec) {
        var done = false;
        function go() { if (done) return; done = true; cleanup(); try { au.currentTime = sec; if (au.paused) { var p = au.play(); p && p.catch && p.catch(function () { }); } } catch (e) { } }
        function cleanup() { au.removeEventListener('loadedmetadata', go); au.removeEventListener('canplay', go); clearTimeout(tm); }
        au.addEventListener('loadedmetadata', go); au.addEventListener('canplay', go);
        var tm = setTimeout(go, 8000);
    }
    var jumping = 0;
    function jump(bm) {
        var au = getAudio(); if (!au) return;
        var cur = curTrack();
        closeOverlay();
        jumping = Date.now();
        if (cur && keyOf(cur) === bm.k) { try { au.currentTime = bm.ts; if (au.paused) au.play(); } catch (e) { } return; }
        var tr = findTrack(bm.k);
        if (!tr || !window.__plApi || !window.__plApi.replaceAndPlay) { toast(T('Không tìm thấy bài này trong thư viện', 'Track not found in the library'), 'error'); return; }
        window.__plApi.replaceAndPlay([tr], tr);
        seekWhenReady(au, bm.ts);
    }

    // ---------- Màn hình Đánh dấu ----------
    var ov = null, openKey = null;
    function buildOverlay() {
        if (ov) return;
        ov = document.createElement('div');
        ov.id = 'bm-overlay';
        ov.innerHTML = '<div class="bm-bar"><button type="button" class="bm-back" aria-label="Back">' + ic('arrow_back') + '</button><h2 class="bm-title"></h2></div><div class="bm-list"></div>';
        document.body.appendChild(ov);
        ov.querySelector('.bm-back').addEventListener('click', closeOverlay);
        ov.querySelector('.bm-list').addEventListener('click', onListClick);
    }
    function groups() {
        var a = loadBm(), g = {}, order = [];
        a.forEach(function (b) { if (!g[b.k]) { g[b.k] = []; order.push(b.k); } g[b.k].push(b); });
        order.forEach(function (k) { g[k].sort(function (x, y) { return x.ts - y.ts; }); });
        order.sort(function (x, y) { return Math.max.apply(null, g[y].map(function (b) { return b.ct; })) - Math.max.apply(null, g[x].map(function (b) { return b.ct; })); });
        return { g: g, order: order };
    }
    function render() {
        if (!ov) return;
        ov.querySelector('.bm-title').textContent = T('Đánh dấu', 'Bookmarks');
        var G = groups(), h = '';
        if (!G.order.length) {
            h = '<div class="bm-empty">' + ic('bookmark', true) + '<p>' + esc(T('Chưa có đánh dấu nào', 'No bookmarks yet')) + '</p><span>' + esc(T('Mở tùy chọn bài đang phát rồi chọn "Thêm đánh dấu" để lưu lại đúng đoạn bạn muốn nghe lại.', 'Open the options of the playing song and choose "Add bookmark" to save the exact spot.')) + '</span></div>';
        }
        G.order.forEach(function (k) {
            var list = G.g[k], f = list[0], tr = findTrack(k), cover = tr && tr.cover;
            var open = openKey === k;
            h += '<div class="bm-card' + (open ? ' open' : '') + '" data-k="' + esc(k) + '"><button type="button" class="bm-head" data-act="toggle">' +
                '<span class="bm-art">' + (cover ? '<img src="' + esc(cover) + '" alt="">' : ic('music_note', true)) + '</span>' +
                '<span class="bm-meta"><b>' + esc(f.st || k) + '</b><i>' + esc(f.ar || '') + '</i></span>' +
                '<span class="bm-count">' + list.length + '</span>' + ic('expand_more') + '</button><div class="bm-items"><div class="bm-inner">';
            list.forEach(function (b) {
                h += '<div class="bm-item" data-id="' + esc(b.id) + '"><button type="button" class="bm-go" data-act="go">' + ic('play_arrow', true) + '<span class="bm-it"><b>' + esc(b.title) + '</b><i>' + fmt(b.ts) + '</i></span></button>' +
                    '<button type="button" class="bm-ib" data-act="rename" aria-label="Rename">' + ic('edit') + '</button>' +
                    '<button type="button" class="bm-ib" data-act="del" aria-label="Delete">' + ic('delete') + '</button></div>';
            });
            h += '</div></div></div>';
        });
        ov.querySelector('.bm-list').innerHTML = h;
    }
    function onListClick(e) {
        var btn = e.target.closest('[data-act]'); if (!btn) return;
        var card = btn.closest('.bm-card'), act = btn.dataset.act;
        if (act === 'toggle') { var k = card.dataset.k; openKey = openKey === k ? null : k; card.classList.toggle('open', openKey === k); return; }
        var id = btn.closest('.bm-item').dataset.id, a = loadBm(), b = a.filter(function (x) { return x.id === id; })[0];
        if (!b) return;
        if (act === 'go') jump(b);
        else if (act === 'del') { saveBm(a.filter(function (x) { return x.id !== id; })); render(); }
        else if (act === 'rename') askTitle(b.title, function (v) { b.title = v; saveBm(a); render(); }, T('Đổi tên đánh dấu', 'Rename bookmark'));
    }
    function openOverlay() {
        if (!mobileUi()) return;
        buildOverlay(); render();
        requestAnimationFrame(function () { ov.classList.add('open'); });
        try { var c = document.getElementById('ss-root'); c && c.classList.contains('open') && window.__closeSongSheet && window.__closeSongSheet(); } catch (e) { }
    }
    function closeOverlay() {
        if (!ov || !ov.classList.contains('open')) return false;
        ov.classList.remove('open'); return true;
    }
    window.__openBookmarks = openOverlay;
    window.__closeBookmarks = closeOverlay;

    // ---------- Hộp thoại nhập tên ----------
    function askTitle(def, ok, heading) {
        var d = document.createElement('div');
        d.className = 'bm-dlg';
        d.innerHTML = '<div class="bm-dlg-card"><h3>' + esc(heading) + '</h3><input type="text" maxlength="60" value="' + esc(def) + '"><div class="bm-dlg-foot"><button type="button" data-x="0">' + esc(T('Hủy', 'Cancel')) + '</button><button type="button" data-x="1" class="pri">' + esc(T('Lưu', 'Save')) + '</button></div></div>';
        document.body.appendChild(d);
        var inp = d.querySelector('input');
        requestAnimationFrame(function () { d.classList.add('open'); inp.focus(); inp.select(); });
        function close() { d.classList.remove('open'); setTimeout(function () { d.remove(); }, 200); }
        function done() { var v = inp.value.trim(); if (!v) v = def; close(); ok(v); }
        d.addEventListener('click', function (e) { if (e.target === d) close(); var x = e.target.closest('[data-x]'); if (!x) return; if (x.dataset.x === '1') done(); else close(); });
        inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') done(); else if (e.key === 'Escape') { e.stopPropagation(); close(); } });
    }

    // ---------- Song Sheet: chèn hàng nút ----------
    var sheetTrack = null;
    function injectSheet() {
        if (!mobileUi()) return;
        var root = document.getElementById('ss-root'); if (!root) return;
        var pane = root.querySelector('#ss-pane-options'); if (!pane) return;
        var old = pane.querySelector('.bm-ss-row'); if (old) old.remove();
        var row = document.createElement('div');
        row.className = 'ss-row bm-ss-row';
        var cur = curTrack(), canAdd = cur && sheetTrack && keyOf(cur) === keyOf(sheetTrack);
        var n = loadBm().length;
        row.innerHTML = (canAdd ? '<button type="button" class="ss-btn bm-ss-add">' + ic('bookmark_add') + '<span>' + esc(T('Thêm đánh dấu', 'Add bookmark')) + '</span></button>' : '') +
            '<button type="button" class="ss-btn bm-ss-list">' + ic('bookmarks') + '<span>' + esc(T('Đánh dấu', 'Bookmarks')) + (n ? ' (' + n + ')' : '') + '</span></button>';
        pane.insertBefore(row, pane.lastElementChild && pane.lastElementChild.classList.contains('ss-row') ? pane.lastElementChild : null);
        var add = row.querySelector('.bm-ss-add');
        if (add) add.addEventListener('click', function () {
            var au = getAudio(), ts = au ? au.currentTime : 0, tr = sheetTrack;
            try { window.__closeSongSheet && window.__closeSongSheet(); } catch (e) { }
            askTitle(T('Đánh dấu ', 'Bookmark ') + fmt(ts), function (v) { addBookmark(tr, ts, v); }, T('Thêm đánh dấu', 'Add bookmark'));
        });
        row.querySelector('.bm-ss-list').addEventListener('click', openOverlay);
    }
    function hookSheet() {
        var orig = window.__openSongSheet;
        if (typeof orig !== 'function' || orig.__bm) return;
        var w = function (t) {
            sheetTrack = t;
            var r = orig.apply(this, arguments);
            injectSheet(); setTimeout(injectSheet, 0);
            return r;
        };
        w.__bm = true;
        window.__openSongSheet = w;
    }
    window.addEventListener('mp-language-changed', function () { setTimeout(function () { injectSheet(); injectSettings(true); render(); }, 50); });

    // ---------- Cài đặt ----------
    function chipsHtml(id, opts, val) {
        return '<div class="bm-st-chips" id="' + id + '">' + opts.map(function (o) {
            var active = String(o[0]) === String(val);
            return '<button type="button" class="bm-st-chip' + (active ? ' active' : '') + '" data-val="' + esc(o[0]) + '">' + esc(o[1]) + '</button>';
        }).join('') + '</div>';
    }
    function rowHtml(id, title, desc, ctl, hidden, col) {
        return '<div class="bm-st-row' + (col ? ' bm-st-col' : '') + '" id="' + id + '"' + (hidden ? ' hidden' : '') + '><div class="bm-st-txt"><span class="bm-st-t">' + esc(title) + '</span><span class="bm-st-d">' + esc(desc) + '</span></div>' + ctl + '</div>';
    }
    function injectSettings(force) {
        var pane = document.querySelector('.st-pane[data-pane="general"]'); if (!pane) return;
        var ex = pane.querySelector('#bm-st-block');
        if (ex) { if (!force) return; ex.remove(); }
        var b = document.createElement('div'); b.id = 'bm-st-block';
        b.innerHTML =
            '<div class="bm-st-head">' + esc(mobileUi() ? T('Đánh dấu và tiếp tục nghe', 'Bookmarks and resume') : T('Tiếp tục nghe', 'Resume')) + '</div>' +
            (mobileUi() ? rowHtml('bm-st-open', T('Đánh dấu', 'Bookmarks'), T('Xem và quản lý các đánh dấu trong bài', 'View and manage bookmarks inside songs'), '<button type="button" class="bm-st-btn" id="bm-st-open-btn">' + esc(T('Mở', 'Open')) + '</button>') : '') +
            rowHtml('bm-st-mode', T('Tiếp tục nghe bài dài', 'Resume long audio'), T('Nhớ vị trí của podcast, sách nói, mix dài để nghe tiếp', 'Remember the position of podcasts, audiobooks and long mixes'),
                chipsHtml('bm-sel-mode', [['off', T('Tắt', 'Off')], ['ask', T('Hỏi trước', 'Ask first')], ['auto', T('Tự động', 'Automatic')]], RS.mode), false, true) +
            rowHtml('bm-st-min', T('Độ dài tối thiểu', 'Minimum length'), T('Chỉ áp dụng cho bài dài hơn mức này', 'Only for songs longer than this'),
                chipsHtml('bm-sel-min', [10, 20, 30, 45, 60, 90, 120].map(function (m) { return [m, m + ' ' + T('phút', 'min')]; }), RS.min), RS.mode === 'off', true) +
            rowHtml('bm-st-rw', T('Tua lại khi tiếp tục', 'Rewind on resume'), T('Lùi lại một chút để bắt kịp nội dung', 'Step back a little to catch up'),
                chipsHtml('bm-sel-rw', [0, 5, 10, 15, 30].map(function (s) { return [s, s + ' ' + T('giây', 'sec')]; }), RS.rewind), RS.mode === 'off', true);
        pane.appendChild(b);
        var ob = b.querySelector('#bm-st-open-btn'); if (ob) ob.addEventListener('click', openOverlay);
        function hook(id, fn) {
            var wrap = b.querySelector('#' + id);
            if (!wrap) return;
            wrap.addEventListener('click', function (e) {
                var btn = e.target && e.target.closest ? e.target.closest('.bm-st-chip') : null;
                if (!btn) return;
                var val = btn.dataset.val;
                wrap.querySelectorAll('.bm-st-chip').forEach(function (c) { c.classList.toggle('active', c === btn); });
                fn(val);
                saveRs();
            });
        }
        hook('bm-sel-mode', function (v) { RS.mode = v; b.querySelector('#bm-st-min').hidden = b.querySelector('#bm-st-rw').hidden = v === 'off'; });
        hook('bm-sel-min', function (v) { RS.min = +v; });
        hook('bm-sel-rw', function (v) { RS.rewind = +v; });
    }

    // ---------- Tiếp tục nghe ----------
    var lastSave = 0, decided = false, userSeekAfter = false, snack = null, snackTm = 0;
    function isRestoring() { return !!(window.__pendingRestoreSession || window.__restoreStartMs && Date.now() - window.__restoreStartMs < 4000); }
    function longEnough(au) { return RS.mode !== 'off' && isFinite(au.duration) && au.duration >= RS.min * 60; }
    function savePos(au, force) {
        if (RS.mode === 'off' || !longEnough(au)) return;
        var now = Date.now(); if (!force && now - lastSave < 5000) return;
        var t = curTrack(); if (!t) return; var k = keyOf(t); if (!k) return;
        lastSave = now;
        if (au.currentTime < 10 || au.currentTime > au.duration - 30) { delete RS.pos[k]; saveRs(); return; }
        RS.pos[k] = { p: Math.floor(au.currentTime), d: Math.floor(au.duration), t: now };
        saveRs();
    }
    function hideSnack() { clearTimeout(snackTm); if (snack) { var s = snack; snack = null; s.classList.remove('open'); setTimeout(function () { s.remove(); }, 250); } }
    function showSnack(au, rec) {
        hideSnack();
        var s = document.createElement('div'); s.className = 'bm-snack';
        s.setAttribute('role', 'status'); s.setAttribute('aria-live', 'polite');
        s.innerHTML = '<span class="material-symbols-rounded bm-sn-ic" aria-hidden="true">history</span>' +
            '<span class="bm-sn-t">' + esc(T('Tiếp tục từ ', 'Resume from ') + fmt(rec.p) + '?') + '</span>' +
            '<div class="bm-sn-act">' +
            '<button type="button" data-x="0">' + esc(T('Bắt đầu lại', 'Start over')) + '</button>' +
            '<button type="button" data-x="1" class="pri">' + esc(T('Tiếp tục', 'Resume')) + '</button>' +
            '</div>';
        document.body.appendChild(s); snack = s;
        requestAnimationFrame(function () { s.classList.add('open'); });
        s.addEventListener('click', function (e) {
            var x = e.target.closest('[data-x]'); if (!x) return;
            if (x.dataset.x === '1') { try { au.currentTime = Math.max(0, rec.p - RS.rewind); } catch (er) { } }
            else { var t = curTrack(); if (t) { delete RS.pos[keyOf(t)]; saveRs(); } }
            hideSnack();
        });
        snackTm = setTimeout(hideSnack, 14000);
    }
    function decide(au) {
        if (decided) return;
        if (!isFinite(au.duration) || au.duration <= 0) return;
        decided = true;
        if (jumping && Date.now() - jumping < 15000) return;
        if (RS.mode === 'off' || isRestoring() || au.currentTime > 3 || !longEnough(au)) return;
        var t = curTrack(); if (!t) return;
        var rec = RS.pos[keyOf(t)];
        if (!rec || rec.p < 10 || rec.p > au.duration - 30) return;
        if (RS.mode === 'auto') {
            try { au.currentTime = Math.max(0, rec.p - RS.rewind); } catch (e) { }
            toast(T('Tiếp tục từ ', 'Resumed from ') + fmt(rec.p), 'history');
        } else showSnack(au, rec);
    }
    function initAudio() {
        var au = getAudio(); if (!au) return false;
        ['loadstart', 'emptied'].forEach(function (ev) { au.addEventListener(ev, function () { decided = false; hideSnack(); }); });
        au.addEventListener('loadedmetadata', function () { decide(au); });
        au.addEventListener('durationchange', function () { decide(au); });
        au.addEventListener('playing', function () { decide(au); });
        au.addEventListener('timeupdate', function () { if (!decided) decide(au); savePos(au, false); });
        au.addEventListener('pause', function () { if (decided && !au.ended) savePos(au, true); });
        au.addEventListener('ended', function () { var t = curTrack(); if (t && RS.pos[keyOf(t)]) { delete RS.pos[keyOf(t)]; saveRs(); } });
        au.addEventListener('seeking', function () { if (snack && au.currentTime > 3) hideSnack(); });
        return true;
    }

    function init() {
        hookSheet(); injectSettings(false);
        if (!initAudio()) { var n = 0, iv = setInterval(function () { if (initAudio() || ++n > 40) clearInterval(iv); }, 500); }
        // Nếu pane Cài đặt được dựng muộn
        var tries = 0, iv2 = setInterval(function () { injectSettings(false); hookSheet(); if (++tries > 20) clearInterval(iv2); }, 1500);
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
