// Bottom sheet tùy chọn bài hát (giao diện điện thoại): mở từ nút "Thông tin khác" ở trình phát hoặc dấu ⋮ của một bài > Info.
// Tab OPTIONS: Play / Thích / Chia sẻ / Thêm vào hàng đợi / Phát tiếp theo / Danh sách phát / Xóa / Đặt làm âm thanh + nút bút chì (Metadata Editor)
// Tab INFO: thông tin chi tiết của tệp.
(function () {
    'use strict';
    const T = (k, f) => { try { return (window.__tr && window.__tr(k)) || f; } catch (e) { return f; } };
    const isM = () => document.documentElement.classList.contains('m-ui');
    const AB = () => window.AndroidBridge;
    const toast = (m, ic) => { try { showToast(m, ic || 'info'); } catch (e) {} };
    const keyOf = (t) => (window.__plApi ? window.__plApi.key(t) : String((t && (t.nativeLocation || t.rawName || t.name)) || '').toLowerCase());
    const sameTrack = (a, b) => !!a && !!b && (a === b || (keyOf(a) && keyOf(a) === keyOf(b)));
    const esc = (v) => String(v == null ? '' : v).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

    let root = null, track = null, tab = 'options', infoSeq = 0;

    function icon(name, fill) { return '<span class="material-symbols-rounded"' + (fill ? ' style="font-variation-settings:\'FILL\' 1;"' : '') + '>' + name + '</span>'; }

    function build() {
        if (root) return;
        root = document.createElement('div');
        root.id = 'ss-root';
        root.innerHTML =
            '<div class="ss-scrim" id="ss-scrim"></div>' +
            '<div class="ss-box" id="ss-box" role="dialog" aria-modal="true" tabindex="-1">' +
            '<button type="button" class="ss-pc-close" id="ss-pc-close" title="' + esc(T('misc.close', 'Đóng')) + '" data-i18n-title="misc.close" aria-label="' + esc(T('misc.close', 'Đóng')) + '">' + icon('close') + '</button>' +
            '<div class="ss-grip"></div>' +
            '<div class="ss-body">' +
            '<div class="ss-head"><div class="ss-art" id="ss-art"></div><div class="ss-title" id="ss-title"></div>' +
            '<button type="button" class="ss-edit" id="ss-edit" title="Metadata">' + icon('edit') + '</button></div>' +
            '<div class="ss-pane active" id="ss-pane-options">' +
            '<div class="ss-row">' +
            '<button type="button" class="ss-btn ss-play" id="ss-play">' + icon('play_arrow', true) + '<span>' + T('ss.play', 'Phát') + '</span></button>' +
            '<button type="button" class="ss-btn ss-like" id="ss-like">' + icon('favorite', true) + '</button>' +
            '<button type="button" class="ss-btn ss-share" id="ss-share">' + icon('share') + '</button>' +
            '</div>' +
            '<div class="ss-row">' +
            '<button type="button" class="ss-btn ss-queue" id="ss-queue">' + icon('playlist_add') + '<span>' + T('ss.add_queue', 'Thêm vào hàng đợi') + '</span></button>' +
            '<button type="button" class="ss-btn ss-next" id="ss-next">' + icon('queue_music') + '<span>' + T('ss.next', 'Tiếp theo') + '</span></button>' +
            '</div>' +
            '<div class="ss-row">' +
            '<button type="button" class="ss-btn ss-pl" id="ss-pl">' + icon('playlist_add') + '<span>' + T('ss.playlist', 'Danh sách phát') + '</span></button>' +
            '<button type="button" class="ss-btn ss-del" id="ss-del">' + icon('delete_forever') + '<span>' + T('ss.delete', 'Xóa') + '</span></button>' +
            '</div>' +
            '<div class="ss-row">' +
            '<button type="button" class="ss-btn ss-sound" id="ss-sound">' + icon('notifications_active') + '<span>' + T('ss.set_sound', 'Đặt làm âm thanh') + '</span></button>' +
            '</div>' +
            '</div>' +
            '<div class="ss-pane" id="ss-pane-info"><div class="ss-info" id="ss-info"></div></div>' +
            '</div>' +
            '<div class="ss-tabs">' +
            '<button type="button" class="ss-tab on" data-tab="options">' + icon('menu') + '<span>' + T('ss.tab_options', 'TÙY CHỌN') + '</span></button>' +
            '<button type="button" class="ss-tab" data-tab="info">' + icon('info', true) + '<span>' + T('ss.tab_info', 'THÔNG TIN') + '</span></button>' +
            '</div>' +
            '</div>';
        document.body.appendChild(root);

        const $ = (id) => root.querySelector('#' + id);
        const scrim = $('ss-scrim');
        const boxEl = $('ss-box');
        // Chặn sự kiện chạm/nhấn xuyên xuống thanh seek hoặc giao diện phía sau (không gọi preventDefault ở touchstart để chạm ra ngoài vẫn bắn click đóng sheet trên mobile)
        ['pointerdown', 'touchstart', 'mousedown'].forEach(ev => {
            scrim.addEventListener(ev, (e) => { e.stopPropagation(); }, { passive: true });
            boxEl.addEventListener(ev, (e) => { e.stopPropagation(); }, { passive: true });
        });
        scrim.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); close(); });
        boxEl.addEventListener('click', (e) => { e.stopPropagation(); });
        const pcCloseBtn = $('ss-pc-close');
        if (pcCloseBtn) pcCloseBtn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); close(); });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && root && root.classList.contains('open')) {
                if (typeof window.__closeSongSheet === 'function') window.__closeSongSheet();
                else close();
            }
        });
        root.querySelectorAll('.ss-tab').forEach(b => b.addEventListener('click', () => setTab(b.dataset.tab, true)));
        $('ss-edit').addEventListener('click', editMetadata);
        $('ss-play').addEventListener('click', playNow);
        $('ss-like').addEventListener('click', () => { if (track && window.__toggleLiked) { window.__toggleLiked(track); syncLike(); } });
        $('ss-share').addEventListener('click', shareTrack);
        $('ss-queue').addEventListener('click', addToQueue);
        $('ss-next').addEventListener('click', playNext);
        $('ss-pl').addEventListener('click', openPlaylistPicker);
        $('ss-del').addEventListener('click', () => {
            if (!track) return;
            const t = track;
            close();
            if (typeof window.__deleteTracksFlow === 'function') window.__deleteTracksFlow([t]);
        });
        $('ss-sound').addEventListener('click', openSoundDialog);

        // Vuốt xuống ở tay nắm để đóng
        const box = $('ss-box'), grip = root.querySelector('.ss-grip');
        let y0 = null;
        grip.addEventListener('pointerdown', (e) => { y0 = e.clientY; try { grip.setPointerCapture(e.pointerId); } catch (er) {} });
        grip.addEventListener('pointermove', (e) => { if (y0 == null) return; const dy = Math.max(0, e.clientY - y0); box.style.transition = 'none'; box.style.transform = 'translateY(' + dy + 'px)'; });
        const end = (e) => {
            if (y0 == null) return;
            const dy = Math.max(0, e.clientY - y0); y0 = null;
            box.style.transition = '';
            if (dy > 90) close(); else box.style.transform = '';
        };
        grip.addEventListener('pointerup', end);
        grip.addEventListener('pointercancel', end);
    }

    function boxEl0() { return root && root.querySelector('#ss-box'); }
    // Đổi tab: trượt NGUYÊN khung sheet (nền + tiêu đề + nội dung) xuống, giữ nguyên khung nút tab và nền tối;
    // đổi nội dung, (đợi tải xong) rồi trượt khung lên lại. getTabs() lấy lại khung nút sau khi đổi (nó có thể được dựng lại)
    window.__tabSlide = window.__tabSlide || function (box, getTabs, swap, ready) {
        const reduce = document.documentElement.classList.contains('reduce-motion') || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
        const tabs0 = getTabs();
        if (!box || !tabs0 || reduce || !box.animate) { swap(); return; }
        if (box.__tabBusy) return;
        box.__tabBusy = true;
        const d0 = Math.max(80, box.offsetHeight - (tabs0.offsetHeight || 0));
        const ease = 'cubic-bezier(.4,0,1,1)';
        const anims = [];
        const track = (a) => { if (a) anims.push(a); return a; };
        const clearTracked = () => {
            while (anims.length) {
                const a = anims.pop();
                try { a.oncancel = null; a.onfinish = null; a.cancel(); } catch (e) {}
            }
        };
        const cleanup = () => {
            clearTracked();
            box.__tabBusy = false;
        };
        const a1 = track(box.animate([{ translate: '0 0' }, { translate: '0 ' + d0 + 'px' }], { duration: 230, easing: ease, fill: 'forwards' }));
        track(tabs0.animate([{ translate: '0 0' }, { translate: '0 ' + (-d0) + 'px' }], { duration: 230, easing: ease, fill: 'forwards' }));
        a1.oncancel = cleanup;
        a1.onfinish = async () => {
            a1.oncancel = null;
            try {
                swap();
                const tabs1 = getTabs() || tabs0;
                const d1 = Math.max(80, box.offsetHeight - (tabs1.offsetHeight || 0));
                clearTracked();
                try { track(box.animate([{ translate: '0 ' + d1 + 'px' }, { translate: '0 ' + d1 + 'px' }], { duration: 1, fill: 'forwards' })); } catch (e) {}
                try { track(tabs1.animate([{ translate: '0 ' + (-d1) + 'px' }, { translate: '0 ' + (-d1) + 'px' }], { duration: 1, fill: 'forwards' })); } catch (e) {}
                try { if (ready) await Promise.race([Promise.resolve(ready()), new Promise(r => setTimeout(r, 1200))]); } catch (e) {}
                const d2 = Math.max(80, box.offsetHeight - (tabs1.offsetHeight || 0));
                const e2 = 'cubic-bezier(.2,.9,.25,1)';
                clearTracked();
                const b = box.animate([{ translate: '0 ' + d2 + 'px' }, { translate: '0 0' }], { duration: 400, easing: e2 });
                tabs1.animate([{ translate: '0 ' + (-d2) + 'px' }, { translate: '0 0' }], { duration: 400, easing: e2 });
                b.onfinish = b.oncancel = () => { box.__tabBusy = false; };
            } catch (e) {
                cleanup();
            }
        };
    };

    function setTab(t, animate) {
        if (animate && t !== tab) {
            let p = null;
            window.__tabSlide(boxEl0(), () => root.querySelector('.ss-tabs'), () => { applyTab(t); }, () => null);
            return;
        }
        applyTab(t);
    }
    let infoPromise = null;
    function applyTab(t) {
        tab = t;
        root.querySelectorAll('.ss-tab').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
        const pOpt = root.querySelector('#ss-pane-options');
        const pInf = root.querySelector('#ss-pane-info');
        pOpt.classList.toggle('active', t === 'options');
        pInf.classList.toggle('active', t === 'info');
        pOpt.style.display = t === 'options' ? 'block' : 'none';
        pInf.style.display = t === 'info' ? 'block' : 'none';
        const body = root.querySelector('.ss-body');
        if (body) body.scrollTop = 0;
        if (t === 'info') infoPromise = loadInfo();
    }

    function renderInfoCards(items) {
        if (!Array.isArray(items) || !items.length) return '';
        return '<div class="ss-info-group">' + items.map((it, i) =>
            '<div class="ss-info-card" style="--i:' + i + '">' +
            '<span class="material-symbols-rounded ss-info-ic">' + esc(it.icon || 'info') + '</span>' +
            '<div class="ss-info-txt">' +
            '<div class="ss-info-lbl">' + esc(it.label || '') + '</div>' +
            '<div class="ss-info-val">' + esc(it.value || '') + '</div>' +
            (it.action === 'open-folder' ? '<button type="button" class="ss-info-act" data-act="open-folder"><span class="material-symbols-rounded">folder_open</span><span>' + esc(T('ss.open_files', 'Mở trong Thư mục')) + '</span></button>' : '') +
            '</div></div>'
        ).join('') + '</div>';
    }

    async function loadInfo() {
        const el = root.querySelector('#ss-info');
        const curTrack = track;
        const seq = ++infoSeq;
        el.innerHTML = '<div class="ss-info-loading"><m3e-loader></m3e-loader><span>' + esc(T('ss.loading', 'Đang tải...')) + '</span></div>';
        if (!curTrack) { el.innerHTML = ''; return; }
        try {
            if (typeof window.__buildMoreInfoData === 'function') {
                const data = await window.__buildMoreInfoData(curTrack);
                if (seq !== infoSeq || track !== curTrack) return;
                let html = renderInfoCards(data.items);
                if (data.lyricItems && data.lyricItems.length) {
                    html += '<div class="ss-info-sec">' + esc(data.lyricTitle || 'Lyric Information') + '</div>' + renderInfoCards(data.lyricItems);
                }
                el.innerHTML = html;
                el.querySelectorAll('[data-act="open-folder"]').forEach(b => b.addEventListener('click', () => {
                    const t = curTrack;
                    close();
                    setTimeout(() => { if (typeof window.__openTrackInFolders === 'function') window.__openTrackInFolders(t); }, 120);
                }));
            } else if (typeof window.__buildMoreInfoRows === 'function') {
                const rows = await window.__buildMoreInfoRows(curTrack);
                if (seq !== infoSeq || track !== curTrack) return;
                el.innerHTML = rows.join('');
            }
        } catch (e) { if (seq === infoSeq) el.innerHTML = ''; }
    }

    function syncLike() {
        const b = root.querySelector('#ss-like');
        const on = !!(track && window.__isLiked && window.__isLiked(track));
        b.classList.toggle('on', on);
        b.firstChild.style.fontVariationSettings = on ? "'FILL' 1" : "'FILL' 0";
    }

    function syncPlayBtn() {
        const b = root.querySelector('#ss-play');
        const cur = playlist[currentIndex];
        const isCur = sameTrack(cur, track);
        const playing = isCur && !audio.paused;
        b.firstChild.textContent = playing ? 'pause' : 'play_arrow';
        b.lastChild.textContent = playing ? T('ss.pause', 'Tạm dừng') : T('ss.play', 'Phát');
    }

    let closeTimer = 0;

    function setBackgroundBlocked(blocked) {
        document.body.classList.toggle('ss-open', !!blocked);
        const app = document.querySelector('.app-container');
        if (app) {
            try { app.inert = !!blocked; } catch (e) {}
        }
    }

    function open(tr, startTab) {
        if (!tr) return;
        build();
        clearTimeout(closeTimer);
        track = tr;
        const art = root.querySelector('#ss-art');
        art.innerHTML = tr.cover ? '<img alt="" src="' + esc(tr.cover) + '">' : icon('music_note');
        root.querySelector('#ss-title').textContent = tr.name || '';
        root.querySelector('#ss-del').style.display = (AB() && typeof AB().deleteNativeFiles === 'function') ? '' : 'none';
        root.querySelector('#ss-sound').style.display = (AB() && typeof AB().setAsSound === 'function') ? '' : 'none';
        syncLike(); syncPlayBtn();
        const pcCloseBtn = root.querySelector('#ss-pc-close');
        if (pcCloseBtn) {
            const closeLbl = T('misc.close', 'Đóng');
            pcCloseBtn.title = closeLbl;
            pcCloseBtn.setAttribute('aria-label', closeLbl);
        }
        const infoOnly = !document.documentElement.classList.contains('m-ui');   // PC (Experimental): chỉ có tab INFO
        root.classList.toggle('ss-info-only', infoOnly);
        setTab(infoOnly ? 'info' : (startTab || 'options'));
        // Gỡ focus khỏi thanh seek / nút nền rồi khóa nền & chuyển focus thẳng vào sheet
        try {
            if (document.activeElement && !root.contains(document.activeElement) && typeof document.activeElement.blur === 'function') {
                document.activeElement.blur();
            }
        } catch (e) {}
        setBackgroundBlocked(true);
        root.style.display = 'block';
        void root.offsetWidth;
        root.classList.add('open');
        const box = root.querySelector('#ss-box');
        if (box) {
            try { box.focus({ preventScroll: true }); } catch (e) { try { box.focus(); } catch (e2) {} }
        }
    }

    function close() {
        if (!root) return;
        clearTimeout(closeTimer);
        root.classList.remove('open');
        const box = root.querySelector('#ss-box'); box.style.transform = '';
        // Giữ khóa nền suốt thời gian trượt đóng để cú chạm tắt sheet không bị lọt xuống thanh seek
        closeTimer = setTimeout(() => {
            if (!root.classList.contains('open')) {
                root.style.display = 'none';
                setBackgroundBlocked(false);
            }
        }, 280);
    }
    function openDlg(dlg) {
        if (!dlg) return;
        clearTimeout(dlg._closeTimer);
        dlg.style.pointerEvents = '';
        dlg.style.display = 'flex';
        void dlg.offsetWidth;
        dlg.classList.add('open');
    }
    function closeDlg(dlg) {
        if (!dlg) return;
        clearTimeout(dlg._closeTimer);
        dlg.classList.remove('open');
        dlg.style.pointerEvents = 'none';
        dlg._closeTimer = setTimeout(() => {
            if (!dlg.classList.contains('open')) dlg.style.display = 'none';
        }, 230);
    }
    window.__closeSongSheet = function () {
        const cm = document.getElementById('ss-clock-missing-dlg');
        const ca = document.getElementById('ss-clock-alarm-screen');
        const am = document.getElementById('ss-alarm-mode-dlg');
        const sc = document.getElementById('ss-sound-confirm-dlg');
        const pl = document.getElementById('ss-pl-screen'), sd = document.getElementById('ss-sound-dlg');
        if (cm && cm.classList.contains('open')) { closeDlg(cm); return true; }
        if (ca && ca.classList.contains('open')) { closeClockAlarmPicker(ca); return true; }
        if (am && am.classList.contains('open')) { closeDlg(am); return true; }
        if (sc && sc.classList.contains('open')) { closeDlg(sc); return true; }
        if (sd && sd.classList.contains('open')) { closeDlg(sd); return true; }
        if (pl && pl.classList.contains('open')) { pl.classList.remove('open'); return true; }
        if (root && root.classList.contains('open')) { close(); return true; }
        return false;
    };

    // ---------- Hành động ----------
    function playNow() {
        if (!track) return;
        const cur = playlist[currentIndex];
        if (sameTrack(cur, track)) {
            if (audio.paused) audio.play().catch(() => {}); else audio.pause();
            syncPlayBtn();
            return;
        }
        close();
        const idx = playlist.findIndex(t => sameTrack(t, track));
        if (idx >= 0) playTrack(idx);
        else if (window.__plApi) window.__plApi.replaceAndPlay((window.__plApi.pool() || []).slice(), track);
    }

    function afterQueueChange() {
        try { updatePlaylistUI(); } catch (e) {}
        try { if (typeof window.__syncNativeQueue === 'function') window.__syncNativeQueue(); } catch (e) {}
        try { if (typeof window.__saveQueueNow === 'function') window.__saveQueueNow(); } catch (e) {}
    }

    function addToQueue() {
        if (!track) return;
        if (playlist.some(t => sameTrack(t, track))) { toast(T('ss.already_queue', 'Bài này đã có trong hàng đợi'), 'queue_music'); close(); return; }
        playlist.push(track);
        const idx = playlist.length - 1;
        if (shuffleInitialized) shuffleOrder.splice(Math.floor(Math.random() * (shuffleOrder.length + 1)), 0, idx);
        afterQueueChange();
        toast(T('ss.added_queue', 'Đã thêm vào hàng đợi'), 'playlist_add');
        close();
    }

    // Đưa bài lên ngay sau bài đang phát (cả thứ tự Playlist lẫn thứ tự Shuffle)
    function playNext() {
        if (!track) return;
        const cur = playlist[currentIndex];
        if (!cur) { addToQueue(); return; }
        if (sameTrack(cur, track)) { toast(T('ss.is_current', 'Bài này đang phát'), 'music_note'); close(); return; }
        const shufTracks = shuffleInitialized ? shuffleOrder.map(i => playlist[i]).filter(Boolean) : null;
        const existing = playlist.findIndex(t => sameTrack(t, track));
        const item = existing >= 0 ? playlist[existing] : track;
        if (existing >= 0) playlist.splice(existing, 1);
        const ci = playlist.indexOf(cur);
        playlist.splice(ci + 1, 0, item);
        currentIndex = playlist.indexOf(cur);
        if (shufTracks) {
            const rest = shufTracks.filter(t => t !== item);
            const sp = rest.indexOf(cur);
            rest.splice(sp >= 0 ? sp + 1 : 0, 0, item);
            shuffleOrder = rest.map(t => playlist.indexOf(t)).filter(i => i >= 0);
        }
        afterQueueChange();
        toast(T('ss.next_done', 'Sẽ phát tiếp theo'), 'queue_music');
        close();
    }

    // API cho Gemini (MCP): thêm vào hàng đợi / phát tiếp theo mà không cần mở sheet. Trả về 'added' | 'moved' | 'exists' | 'current'
    window.__queueApi = {
        add(t) {
            if (!t) return 'invalid';
            if (playlist.some(x => sameTrack(x, t))) return 'exists';
            playlist.push(t);
            const idx = playlist.length - 1;
            if (shuffleInitialized) shuffleOrder.splice(Math.floor(Math.random() * (shuffleOrder.length + 1)), 0, idx);
            afterQueueChange();
            return 'added';
        },
        next(t) {
            if (!t) return 'invalid';
            const cur = playlist[currentIndex];
            if (!cur) return this.add(t);
            if (sameTrack(cur, t)) return 'current';
            const shufTracks = shuffleInitialized ? shuffleOrder.map(i => playlist[i]).filter(Boolean) : null;
            const existing = playlist.findIndex(x => sameTrack(x, t));
            const item = existing >= 0 ? playlist[existing] : t;
            if (existing >= 0) playlist.splice(existing, 1);
            const ci = playlist.indexOf(cur);
            playlist.splice(ci + 1, 0, item);
            currentIndex = playlist.indexOf(cur);
            if (shufTracks) {
                const rest = shufTracks.filter(x => x !== item);
                const sp = rest.indexOf(cur);
                rest.splice(sp >= 0 ? sp + 1 : 0, 0, item);
                shuffleOrder = rest.map(x => playlist.indexOf(x)).filter(i => i >= 0);
            }
            afterQueueChange();
            return existing >= 0 ? 'moved' : 'added';
        }
    };

    function shareTrack() {
        if (!track) return;
        const ab = AB();
        if (!ab || typeof ab.shareNativeFiles !== 'function') {
            if (sameTrack(playlist[currentIndex], track) && typeof shareCurrentFile === 'function') { close(); shareCurrentFile(); }
            else toast(T('sel.unsupported', 'Chức năng này cần app Android'), 'info');
            return;
        }
        const t = track;
        close();
        try { if (typeof openShareSheet === 'function') openShareSheet('locating'); } catch (e) {}
        const err = ab.shareNativeFiles(JSON.stringify([{
            id: String(t.nativeId || ''), loc: String(t.nativeLocation || ''),
            name: String(t.nativeName || ((t.name || 'media') + '.' + (t.ext || 'mp3').toLowerCase())), mime: String((t.file && t.file.type) || '')
        }]));
        if (err) { try { closeShareSheet(); } catch (e) {} toast('Chia sẻ lỗi: ' + err, 'error'); }
    }

    // Bút chì: mở Metadata Editor của bài (editor làm việc trên bài đang chọn nên nếu chưa phải bài hiện tại thì chuyển sang bài đó trước)
    function editMetadata() {
        if (!track) return;
        const t = track;
        close();
        const openEd = () => { const b = document.getElementById('btn-edit-metadata-fields'); if (b) b.click(); };
        if (sameTrack(playlist[currentIndex], t)) { openEd(); return; }
        let idx = playlist.findIndex(x => sameTrack(x, t));
        if (idx < 0) { playlist.push(t); idx = playlist.length - 1; if (shuffleInitialized) shuffleOrder.push(idx); afterQueueChange(); }
        const done = () => { audio.removeEventListener('loadedmetadata', done); clearTimeout(tm); setTimeout(openEd, 120); };
        const tm = setTimeout(done, 2500);
        audio.addEventListener('loadedmetadata', done);
        playTrack(idx);
    }

    // ---------- Màn "Chọn danh sách phát" (hỗ trợ cả 1 bài lẫn nhiều bài) ----------
    function closePlaylistPicker(scr) {
        scr = scr || document.getElementById('ss-pl-screen');
        if (!scr) return;
        scr.classList.remove('open');
        scr.style.transform = '';
        setTimeout(() => { if (!scr.classList.contains('open')) scr.style.display = 'none'; }, 310);
    }

    function openPlaylistPicker() {
        if (!track) return;
        openPlaylistPickerForTracks([track]);
    }

    function openPlaylistPickerForTracks(tracksList) {
        if (!window.__plApi) return;
        const api = window.__plApi;
        const targetTracks = Array.isArray(tracksList) ? tracksList.filter(Boolean) : [];
        if (!targetTracks.length) return;
        const tks = [];
        const tkSet = new Set();
        targetTracks.forEach(t => {
            const k = keyOf(t);
            if (k && !tkSet.has(k)) { tkSet.add(k); tks.push(k); }
        });
        if (!tks.length) return;
        const isSingle = tks.length === 1;

        let scr = document.getElementById('ss-pl-screen');
        if (!scr) {
            scr = document.createElement('div');
            scr.id = 'ss-pl-screen';
            scr.innerHTML =
                '<div class="ssp-grip"></div><h2 class="ssp-title"></h2>' +
                '<label class="ssp-search"><input id="ssp-q" type="text" autocomplete="off"></label>' +
                '<div class="ssp-newrow"><button type="button" class="ssp-new" id="ssp-new">' + icon('playlist_add') + '<span></span></button></div>' +
                '<div class="ssp-list" id="ssp-list"></div>' +
                '<div class="ssp-actions">' +
                '<button type="button" class="ssp-cancel" id="ssp-cancel">' + icon('close') + '<span></span></button>' +
                '<button type="button" class="ssp-save" id="ssp-save">' + icon('save', true) + '<span></span></button>' +
                '</div>';
            document.body.appendChild(scr);
            // Vuốt xuống ở tay nắm để đóng màn chọn danh sách phát
            const grip = scr.querySelector('.ssp-grip');
            if (grip) {
                let py0 = null;
                grip.addEventListener('pointerdown', (e) => { py0 = e.clientY; try { grip.setPointerCapture(e.pointerId); } catch (er) {} });
                grip.addEventListener('pointermove', (e) => { if (py0 == null) return; const dy = Math.max(0, e.clientY - py0); scr.style.transition = 'none'; scr.style.transform = 'translateY(' + dy + 'px)'; });
                const endDrag = (e) => {
                    if (py0 == null) return;
                    const dy = Math.max(0, e.clientY - py0); py0 = null;
                    scr.style.transition = '';
                    if (dy > 90) closePlaylistPicker(scr); else scr.style.transform = '';
                };
                grip.addEventListener('pointerup', endDrag);
                grip.addEventListener('pointercancel', endDrag);
            }
        }
        scr.querySelector('.ssp-title').textContent = T('ss.select_playlists', 'Chọn danh sách phát');
        const q = scr.querySelector('#ssp-q');
        q.placeholder = T('ss.search_playlists', 'Tìm danh sách phát...');
        q.value = '';
        scr.querySelector('#ssp-new span:last-child').textContent = T('ss.new', 'Mới');
        const cancelBtn = scr.querySelector('#ssp-cancel');
        if (cancelBtn) {
            cancelBtn.querySelector('span:last-child').textContent = T('ss.cancel', 'Hủy');
            cancelBtn.onclick = () => closePlaylistPicker(scr);
        }
        scr.querySelector('#ssp-save span:last-child').textContent = T('ss.save', 'Lưu');

        const pls = api.load().filter(p => p && p.mode !== 'smart' && p.mode !== 'virtual');
        const want = new Map();
        const orig = new Map();
        pls.forEach(p => {
            const pSet = new Set((p.trackKeys || []).map(k => String(k).toLowerCase()));
            const allIn = tks.every(k => pSet.has(k));
            want.set(p.id, allIn);
            orig.set(p.id, allIn);
        });

        const list = scr.querySelector('#ssp-list');
        const render = () => {
            const term = (typeof removeVietnameseTones === 'function' ? removeVietnameseTones(q.value) : q.value).toLowerCase().trim();
            list.innerHTML = '';
            const shown = pls.filter(p => !term || (typeof removeVietnameseTones === 'function' ? removeVietnameseTones(p.name || '') : (p.name || '')).toLowerCase().includes(term));
            if (!shown.length) { list.innerHTML = '<div class="ssp-empty">' + esc(T('ss.no_playlists', 'Chưa có danh sách phát nào.')) + '</div>'; return; }
            shown.forEach(p => {
                const row = document.createElement('div');
                row.className = 'ssp-row';
                let cover = ''; try { cover = api.cover(p, 56, api.resolve(p)); } catch (e) {}
                const cnt = (p.trackKeys || []).length;
                row.innerHTML = '<div class="ssp-cover">' + cover + '</div><div class="ssp-meta"><div class="ssp-name"></div><div class="ssp-cnt"></div></div>' +
                    '<span class="ssp-check' + (want.get(p.id) ? ' on' : '') + '">' + icon('check', true) + '</span>';
                row.querySelector('.ssp-name').textContent = p.name || '';
                row.querySelector('.ssp-cnt').textContent = T('pl.tracks_count', '{n} bài hát').replace('{n}', cnt);
                row.addEventListener('click', () => { want.set(p.id, !want.get(p.id)); row.querySelector('.ssp-check').classList.toggle('on', want.get(p.id)); });
                list.appendChild(row);
            });
        };
        q.oninput = render;
        render();
        scr.querySelector('#ssp-new').onclick = () => {
            closePlaylistPicker(scr);
            if (root && root.classList.contains('open')) close();
            if (typeof window.__openCreatePlaylistFromTracks === 'function') window.__openCreatePlaylistFromTracks(targetTracks);
        };
        scr.querySelector('#ssp-save').onclick = () => {
            const all = api.load();
            let changed = 0;
            all.forEach(p => {
                if (!want.has(p.id) || want.get(p.id) === orig.get(p.id)) return;
                p.trackKeys = Array.isArray(p.trackKeys) ? p.trackKeys : [];
                const pSet = new Set(p.trackKeys.map(k => String(k).toLowerCase()));
                if (want.get(p.id)) {
                    // Chỉ thêm các bài chưa có sẵn trong danh sách phát (không thêm trùng)
                    tks.forEach(k => {
                        if (!pSet.has(k)) { p.trackKeys.push(k); pSet.add(k); changed++; }
                    });
                } else {
                    const before = p.trackKeys.length;
                    p.trackKeys = p.trackKeys.filter(k => !tkSet.has(String(k).toLowerCase()));
                    changed += (before - p.trackKeys.length);
                }
            });
            if (changed) { api.save(all); api.rerender(); }
            closePlaylistPicker(scr);
            if (root && root.classList.contains('open')) close();
            toast(changed ? T('ss.pl_saved', 'Đã cập nhật danh sách phát') : T('ss.pl_nochange', 'Không có thay đổi'), 'playlist_add_check');
        };
        scr.style.display = 'flex';
        list.scrollTop = 0;
        void scr.offsetWidth;
        scr.classList.add('open');
    }

    // ---------- Đặt làm âm thanh ----------
    function openSoundDialog() {
        if (!track) return;
        const ab = AB();
        if (!ab || typeof ab.setAsSound !== 'function') return;
        let dlg = document.getElementById('ss-sound-dlg');
        if (!dlg) {
            dlg = document.createElement('div');
            dlg.id = 'ss-sound-dlg';
            dlg.innerHTML = '<div class="ssd-card"><div class="ssd-head"><span class="ssd-ic">' + icon('notifications_active') + '</span><h3></h3></div><p class="ssd-desc"></p>' +
                '<div class="ssd-opts"></div><div class="ssd-foot"><button type="button" class="ssd-cancel"></button></div></div>';
            document.body.appendChild(dlg);
            dlg.addEventListener('click', (e) => { if (e.target === dlg) closeDlg(dlg); });
            dlg.querySelector('.ssd-cancel').addEventListener('click', () => closeDlg(dlg));
        }
        dlg.querySelector('h3').textContent = T('ss.use_as', 'Dùng bài này làm');
        dlg.querySelector('.ssd-desc').textContent = T('ss.use_as_desc', 'Chọn nơi Media Player sẽ cài âm thanh này.');
        dlg.querySelector('.ssd-cancel').textContent = T('ss.cancel', 'Hủy');
        const opts = [
            ['ringtone', 'music_note', T('ss.ringtone', 'Nhạc chuông điện thoại'), T('ss.ringtone_d', 'Cuộc gọi đến'), T('ss.type_ringtone', 'Nhạc chuông'), T('ss.type_ringtone_lower', 'nhạc chuông')],
            ['notification', 'notifications_active', T('ss.notif', 'Âm thông báo'), T('ss.notif_d', 'Tin nhắn và thông báo ứng dụng'), T('ss.type_notif', 'Âm thông báo'), T('ss.type_notif_lower', 'âm thông báo')],
            ['alarm', 'alarm', T('ss.alarm', 'Âm báo thức'), T('ss.alarm_d', 'Báo thức đồng hồ'), T('ss.type_alarm', 'Âm báo thức'), T('ss.type_alarm_lower', 'âm báo thức')]
        ];
        const box = dlg.querySelector('.ssd-opts'); box.innerHTML = '';
        opts.forEach(([type, ic, name, desc, shortType, lowerType]) => {
            const b = document.createElement('button');
            b.type = 'button'; b.className = 'ssd-opt';
            b.innerHTML = '<span class="ssd-oic">' + icon(ic) + '</span><span class="ssd-ot"><b></b><small></small></span>';
            b.querySelector('b').textContent = name; b.querySelector('small').textContent = desc;
            b.addEventListener('click', () => {
                const t = track;
                closeDlg(dlg);
                if (type === 'alarm') {
                    openAlarmModeDialog(t);
                    return;
                }
                if (typeof ab.canWriteSettings === 'function' && !ab.canWriteSettings()) {
                    toast(T('ss.need_write', 'Hãy bật "Cho phép sửa đổi cài đặt hệ thống" rồi quay lại bấm lại'), 'settings');
                    try { ab.openWriteSettings(); } catch (e) {}
                    return;
                }
                openSoundConfirmDialog(t, type, ic, shortType, lowerType);
            });
            box.appendChild(b);
        });
        openDlg(dlg);
    }

    function openAlarmModeDialog(t) {
        if (!t) return;
        const ab = AB();
        let dlg = document.getElementById('ss-alarm-mode-dlg');
        if (!dlg) {
            dlg = document.createElement('div');
            dlg.id = 'ss-alarm-mode-dlg';
            dlg.className = 'ssd-dlg';
            dlg.innerHTML = '<div class="ssd-card"><div class="ssd-head"><span class="ssd-ic">' + icon('alarm') + '</span><h3></h3></div><p class="ssd-desc"></p>' +
                '<div class="ssd-opts"></div><div class="ssd-foot"><button type="button" class="ssd-cancel"></button></div></div>';
            document.body.appendChild(dlg);
            dlg.addEventListener('click', (e) => { if (e.target === dlg) closeDlg(dlg); });
            dlg.querySelector('.ssd-cancel').addEventListener('click', () => closeDlg(dlg));
        }
        dlg.querySelector('h3').textContent = T('ss.alarm_mode_title', 'Đặt âm báo thức');
        dlg.querySelector('.ssd-desc').textContent = T('ss.alarm_mode_desc', 'Chọn nơi bạn muốn đặt âm thanh báo thức này.');
        dlg.querySelector('.ssd-cancel').textContent = T('ss.cancel', 'Hủy');
        const box = dlg.querySelector('.ssd-opts');
        box.innerHTML = '';
        const modeOpts = [
            ['default', 'notifications_active', T('ss.alarm_default', 'Đặt làm âm thanh mặc định'), T('ss.alarm_default_d', 'Âm báo thức mặc định của hệ thống Android')],
            ['clock', 'alarm', T('ss.alarm_in_clock', 'Đặt trong ứng dụng Đồng hồ'), T('ss.alarm_in_clock_d', 'Chọn báo thức trong Đồng hồ bởi Phong VN')]
        ];
        modeOpts.forEach(([mode, ic, name, desc]) => {
            const b = document.createElement('button');
            b.type = 'button'; b.className = 'ssd-opt';
            b.innerHTML = '<span class="ssd-oic">' + icon(ic) + '</span><span class="ssd-ot"><b></b><small></small></span>';
            b.querySelector('b').textContent = name; b.querySelector('small').textContent = desc;
            b.addEventListener('click', () => {
                closeDlg(dlg);
                if (mode === 'default') {
                    if (ab && typeof ab.canWriteSettings === 'function' && !ab.canWriteSettings()) {
                        toast(T('ss.need_write', 'Hãy bật "Cho phép sửa đổi cài đặt hệ thống" rồi quay lại bấm lại'), 'settings');
                        try { ab.openWriteSettings(); } catch (e) {}
                        return;
                    }
                    openSoundConfirmDialog(t, 'alarm', 'alarm', T('ss.type_alarm', 'Âm báo thức'), T('ss.type_alarm_lower', 'âm báo thức'));
                } else {
                    openClockAlarmFlow({ kind: 'track', track: t });
                }
            });
            box.appendChild(b);
        });
        openDlg(dlg);
    }

    function openClockMissingDialog() {
        const ab = AB();
        let dlg = document.getElementById('ss-clock-missing-dlg');
        if (!dlg) {
            dlg = document.createElement('div');
            dlg.id = 'ss-clock-missing-dlg';
            dlg.className = 'ssd-dlg';
            dlg.innerHTML = '<div class="ssd-card"><div class="ssd-head"><span class="ssd-ic sca-err-ic">' + icon('error', true) + '</span><h3></h3></div><p class="ssd-desc"></p>' +
                '<div class="ssd-foot"><button type="button" class="ssd-cancel"></button><button type="button" class="ssd-confirm"></button></div></div>';
            document.body.appendChild(dlg);
            dlg.addEventListener('click', (e) => { if (e.target === dlg) closeDlg(dlg); });
            dlg.querySelector('.ssd-cancel').addEventListener('click', () => closeDlg(dlg));
        }
        dlg.querySelector('h3').textContent = T('ss.clock_missing_title', 'Ối, có vẻ đã xảy ra lỗi');
        dlg.querySelector('.ssd-desc').textContent = T('ss.clock_missing_desc', 'Bạn chưa cài đặt ứng dụng Đồng hồ bởi Phong VN, hãy cài đặt và thử lại.');
        dlg.querySelector('.ssd-cancel').textContent = T('ss.cancel', 'Hủy');
        const dlBtn = dlg.querySelector('.ssd-confirm');
        dlBtn.textContent = T('ss.clock_download', 'Tải xuống');
        dlBtn.onclick = () => {
            closeDlg(dlg);
            if (ab && typeof ab.openClockDownloadPage === 'function') {
                ab.openClockDownloadPage();
            } else {
                try { window.open('https://github.com/Tuanphong3108/clock/releases', '_blank', 'noopener'); } catch (e) {}
            }
        };
        openDlg(dlg);
    }

    function closeClockAlarmPicker(scr) {
        scr = scr || document.getElementById('ss-clock-alarm-screen');
        if (!scr) return;
        scr.classList.remove('open');
        scr.style.transform = '';
        setTimeout(() => { if (!scr.classList.contains('open')) scr.style.display = 'none'; }, 310);
    }

    function safeMpHash(str) {
        let h = 5381;
        const s = String(str || '');
        for (let i = 0; i < s.length; i++) {
            h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
        }
        return h.toString(36);
    }

    function formatClockDays(daysMask) {
        const d = Number(daysMask) || 0;
        if (d === 0) return T('ss.clock_once', 'Một lần');
        if ((d & 127) === 127) return T('ss.clock_every_day', 'Hàng ngày');
        const isEn = (document.documentElement.lang || '').toLowerCase().startsWith('en') || (localStorage.getItem('lang') || '') === 'en';
        const labels = isEn ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] : ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
        const out = [];
        for (let i = 0; i < 7; i++) if (d & (1 << i)) out.push(labels[i]);
        return out.join(', ');
    }

    function openClockAlarmFlow(payload) {
        if (!payload) return;
        const ab = AB();
        const installed = !!(ab && typeof ab.isClockAppInstalled === 'function' && ab.isClockAppInstalled());
        if (!installed) {
            openClockMissingDialog();
            return;
        }
        let sourceId = '', sourceObj = null, sourceLabel = '';
        if (payload.kind === 'playlist') {
            const tracks = Array.isArray(payload.tracks) ? payload.tracks : [];
            const paths = tracks.map(x => x && x.nativeLocation).filter(Boolean);
            if (!paths.length) {
                toast(T('pl.empty_alarm', 'Danh sách phát này chưa có tệp nhạc nào trên thiết bị.'), 'error');
                return;
            }
            const plId = String(payload.id || 'playlist');
            sourceLabel = String(payload.name || 'Playlist');
            sourceId = 'mp_p_' + safeMpHash(plId);
            sourceObj = { k: 'p', n: sourceLabel, pl: plId, p: paths };
        } else if (payload.kind === 'album') {
            const tracks = Array.isArray(payload.tracks) ? payload.tracks : [];
            const paths = tracks.map(x => x && x.nativeLocation).filter(Boolean);
            if (!paths.length) {
                toast(T('pl.empty_alarm', 'Album này chưa có tệp nhạc nào trên thiết bị.'), 'error');
                return;
            }
            const alId = String(payload.id || '').toLowerCase();
            sourceLabel = String(payload.name || 'Album');
            sourceId = 'mp_al_' + safeMpHash(alId);
            sourceObj = { k: 'album', n: sourceLabel, pl: alId, p: paths };
        } else if (payload.kind === 'artist') {
            const tracks = Array.isArray(payload.tracks) ? payload.tracks : [];
            const paths = tracks.map(x => x && x.nativeLocation).filter(Boolean);
            if (!paths.length) {
                toast(T('pl.empty_alarm', 'Nghệ sĩ này chưa có tệp nhạc nào trên thiết bị.'), 'error');
                return;
            }
            const arId = String(payload.id || '').toLowerCase();
            sourceLabel = String(payload.name || 'Artist');
            sourceId = 'mp_ar_' + safeMpHash(arId);
            sourceObj = { k: 'artist', n: sourceLabel, pl: arId, p: paths };
        } else {
            const t = payload.track;
            const p = t && t.nativeLocation;
            if (!p) {
                toast(T('ss.sound_fail', 'Không đặt được âm thanh'), 'error');
                return;
            }
            sourceLabel = String((t && (t.name || t.rawName)) || 'Song');
            sourceId = 'mp_t_' + safeMpHash(p);
            sourceObj = { k: 't', n: sourceLabel, p: [String(p)] };
        }

        let res = { ok: false, alarms: [], error: 'PROVIDER_UNAVAILABLE' };
        try {
            if (typeof ab.getClockAlarmsJson === 'function') {
                res = JSON.parse(ab.getClockAlarmsJson() || '{}');
            }
        } catch (e) { res = { ok: false, alarms: [], error: String(e) }; }
        if (!res.ok) {
            if (res.error === 'NOT_INSTALLED') { openClockMissingDialog(); return; }
            toast(T('ss.clock_provider_err', 'Không thể kết nối với ứng dụng Đồng hồ. Hãy cập nhật ứng dụng Đồng hồ rồi thử lại.'), 'error');
            return;
        }
        const alarms = Array.isArray(res.alarms) ? res.alarms.slice() : [];
        alarms.sort((a, b) => ((a.hour || 0) * 60 + (a.minute || 0)) - ((b.hour || 0) * 60 + (b.minute || 0)));

        let scr = document.getElementById('ss-clock-alarm-screen');
        if (!scr) {
            scr = document.createElement('div');
            scr.id = 'ss-clock-alarm-screen';
            scr.innerHTML =
                '<div class="ssp-grip"></div>' +
                '<h2 class="ssp-title"></h2>' +
                '<div class="sca-sub" id="sca-sub"></div>' +
                '<div class="ssp-list" id="sca-list"></div>' +
                '<div class="ssp-actions">' +
                '<button type="button" class="ssp-cancel" id="sca-cancel">' + icon('close') + '<span></span></button>' +
                '<button type="button" class="ssp-save" id="sca-done">' + icon('check', true) + '<span></span></button>' +
                '</div>';
            document.body.appendChild(scr);
            const grip = scr.querySelector('.ssp-grip');
            if (grip) {
                let py0 = null;
                grip.addEventListener('pointerdown', (e) => { py0 = e.clientY; try { grip.setPointerCapture(e.pointerId); } catch (er) {} });
                grip.addEventListener('pointermove', (e) => { if (py0 == null) return; const dy = Math.max(0, e.clientY - py0); scr.style.transition = 'none'; scr.style.transform = 'translateY(' + dy + 'px)'; });
                const endDrag = () => {
                    if (py0 == null) return;
                    const dy = parseFloat((scr.style.transform.match(/translateY\(([^)]+)px\)/) || [0, 0])[1]) || 0;
                    py0 = null;
                    scr.style.transition = '';
                    if (dy > 90) closeClockAlarmPicker(scr); else scr.style.transform = '';
                };
                grip.addEventListener('pointerup', endDrag);
                grip.addEventListener('pointercancel', endDrag);
            }
        }
        scr.querySelector('.ssp-title').textContent = T('ss.clock_pick_title', 'Chọn báo thức');
        scr.querySelector('#sca-sub').textContent = sourceLabel;
        scr.querySelector('#sca-cancel span:last-child').textContent = T('ss.cancel', 'Hủy');
        scr.querySelector('#sca-done span:last-child').textContent = T('ss.done', 'Xong');
        scr.querySelector('#sca-cancel').onclick = () => closeClockAlarmPicker(scr);

        const picked = new Set();
        const list = scr.querySelector('#sca-list');
        list.innerHTML = '';
        if (!alarms.length) {
            list.innerHTML = '<div class="ssp-empty">' + esc(T('ss.clock_pick_empty', 'Chưa có báo thức nào trong ứng dụng Đồng hồ.')) + '</div>';
        } else {
            alarms.forEach(a => {
                const aid = Number(a.id);
                const hh = String(a.hour || 0).padStart(2, '0');
                const mm = String(a.minute || 0).padStart(2, '0');
                const lbl = String(a.label || '').trim() || T('ss.clock_no_label', 'Báo thức');
                const daysStr = formatClockDays(a.days);
                const snd = String(a.soundLabel || '').trim();
                const row = document.createElement('div');
                row.className = 'ssp-row sca-row' + (a.enabled ? '' : ' sca-off');
                row.innerHTML =
                    '<div class="sca-time">' + hh + ':' + mm + '</div>' +
                    '<div class="ssp-meta"><div class="ssp-name"></div><div class="ssp-cnt"></div></div>' +
                    '<span class="ssp-check">' + icon('check', true) + '</span>';
                row.querySelector('.ssp-name').textContent = lbl;
                row.querySelector('.ssp-cnt').textContent = snd ? (daysStr + ' • ' + snd) : daysStr;
                row.addEventListener('click', () => {
                    if (picked.has(aid)) picked.delete(aid);
                    else picked.add(aid);
                    row.querySelector('.ssp-check').classList.toggle('on', picked.has(aid));
                });
                list.appendChild(row);
            });
        }

        scr.querySelector('#sca-done').onclick = () => {
            if (!picked.size) {
                toast(T('ss.clock_pick_none', 'Hãy chọn ít nhất một báo thức'), 'alarm');
                return;
            }
            let out = { ok: false };
            try {
                out = JSON.parse(ab.setClockAlarmsSound(JSON.stringify(Array.from(picked)), sourceId, JSON.stringify(sourceObj)) || '{}');
            } catch (e) { out = { ok: false, error: String(e) }; }
            if (out && out.ok) {
                closeClockAlarmPicker(scr);
                if (root && root.classList.contains('open')) close();
                toast(T('ss.clock_done_ok', 'Đã đặt âm báo thức cho {n} báo thức trong Đồng hồ').replace('{n}', out.count || picked.size), 'check_circle');
            } else {
                toast(T('ss.clock_done_fail', 'Không đặt được âm báo thức trong Đồng hồ'), 'error');
            }
        };

        scr.style.display = 'flex';
        list.scrollTop = 0;
        void scr.offsetWidth;
        scr.classList.add('open');
    }
    window.__openClockAlarmFlow = openClockAlarmFlow;

    function openSoundConfirmDialog(t, type, ic, shortType, lowerType) {
        if (!t) return;
        const ab = AB();
        if (!ab || typeof ab.setAsSound !== 'function') return;
        let cdlg = document.getElementById('ss-sound-confirm-dlg');
        if (!cdlg) {
            cdlg = document.createElement('div');
            cdlg.id = 'ss-sound-confirm-dlg';
            cdlg.innerHTML = '<div class="ssd-card"><div class="ssd-head"><span class="ssd-ic"></span><h3></h3></div><p class="ssd-desc"></p>' +
                '<div class="ssd-foot"><button type="button" class="ssd-cancel"></button><button type="button" class="ssd-confirm"></button></div></div>';
            document.body.appendChild(cdlg);
            cdlg.addEventListener('click', (e) => { if (e.target === cdlg) closeDlg(cdlg); });
            cdlg.querySelector('.ssd-cancel').addEventListener('click', () => closeDlg(cdlg));
        }
        const fileName = String(t.nativeName || (t.file && t.file.name) || ((t.name || 'sound') + '.' + (t.ext || 'mp3').toLowerCase()));
        cdlg.querySelector('.ssd-ic').innerHTML = icon(ic || 'notifications_active');
        cdlg.querySelector('h3').textContent = T('ss.confirm_title', 'Đặt làm {type}').replace('{type}', shortType);
        cdlg.querySelector('.ssd-desc').textContent = T('ss.confirm_body', 'Bạn có muốn đặt "{file}" làm {type} không?')
            .replace('{file}', fileName)
            .replace('{type}', lowerType);
        cdlg.querySelector('.ssd-cancel').textContent = T('ss.cancel', 'Hủy');
        const okBtn = cdlg.querySelector('.ssd-confirm');
        okBtn.textContent = T('ss.confirm_ok', 'Đặt');
        okBtn.onclick = () => {
            closeDlg(cdlg);
            close();
            toast(T('ss.installing', 'Đang cài đặt âm thanh...'), 'notifications_active');
            ab.setAsSound(String(t.nativeId || ''), String(t.nativeLocation || ''), fileName, type);
        };
        openDlg(cdlg);
    }
    window.__onSetSoundResult = function (r) {
        try {
            if (r && r.ok) {
                const names = { ringtone: T('ss.ringtone', 'Nhạc chuông điện thoại'), notification: T('ss.notif', 'Âm thông báo'), alarm: T('ss.alarm', 'Âm báo thức') };
                toast(T('ss.sound_done', 'Đã đặt làm') + ': ' + (names[r.type] || ''), 'check_circle');
            } else if (r && r.error === 'NO_PERMISSION') {
                toast(T('ss.need_write', 'Hãy bật "Cho phép sửa đổi cài đặt hệ thống" rồi quay lại bấm lại'), 'settings');
                try { AB().openWriteSettings(); } catch (e) {}
            } else {
                toast(T('ss.sound_fail', 'Không đặt được âm thanh') + (r && r.error ? ' (' + r.error + ')' : ''), 'error');
            }
        } catch (e) {}
    };

    window.__openSongSheet = open;
    // Đổi ngôn ngữ: dựng lại sheet để chữ đổi ngay (giữ nguyên bài + tab đang mở)
    window.addEventListener('mp-language-changed', () => {
        if (!root) return;
        const was = root.classList.contains('open'), tr = track, tb = tab;
        clearTimeout(closeTimer); root.remove(); root = null; setBackgroundBlocked(false);
        if (was && tr) { try { open(tr, tb); } catch (e) {} }
    });
    window.__openPlaylistPicker = openPlaylistPickerForTracks;

    // Dấu ⋮ của một bài > Info
    document.addEventListener('DOMContentLoaded', hook);
    if (document.readyState !== 'loading') hook();
    function hook() {
        const ci = document.getElementById('cm-info');
        if (!ci || ci._ssHooked) return;
        ci._ssHooked = true;
        ci.addEventListener('click', () => {
            const cm = document.getElementById('context-menu');
            const tr = (typeof targetMenuIndex === 'number' && targetMenuIndex > -1 && playlist[targetMenuIndex]) || window.__lrcFallbackTrack || null;
            if (cm) cm.style.display = 'none';
            if (!tr) return;
            if (window.__flags && !window.__flags.useSheet() && typeof window.__openMoreInfoModal === 'function') window.__openMoreInfoModal(tr);
            else open(tr);
        });
    }
    // Đồng bộ nút Play khi trạng thái phát thay đổi lúc sheet đang mở
    ['play', 'pause'].forEach(ev => audio.addEventListener(ev, () => { if (root && root.classList.contains('open')) syncPlayBtn(); }));
})();
