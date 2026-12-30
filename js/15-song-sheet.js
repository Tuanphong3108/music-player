// Bottom sheet tùy chọn bài hát (giao diện điện thoại): mở từ nút "Thông tin khác" ở trình phát hoặc dấu ⋮ của một bài > Info.
// Tab OPTIONS: Play / Thích / Chia sẻ / Thêm vào hàng đợi / Phát tiếp theo / Danh sách phát / Xóa / Đặt làm âm thanh + nút bút chì (Metadata Editor)
// Tab INFO: thông tin chi tiết của tệp.
(function () {
    'use strict';
    const T = (k, f) => { try { return (window.__tr && window.__tr(k)) || f; } catch (e) { return f; } };
    const AMPM = (() => { const l = (localStorage.getItem('settings_language') || document.documentElement.lang || 'vi'); if (l === 'en' || /^en/i.test(l)) return ['AM', 'PM']; if (/^zh/i.test(l)) return ['上午', '下午']; return ['SA', 'CH']; })();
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
        // Ở MD1 (dialog giữa màn hình): ẩn dialog, hiện vòng loading MWC ở giữa rồi hiện lại (không trượt xuống)
        if (document.documentElement.classList.contains('md1')) {
            box.__tabBusy = true;
            const host = box.parentNode || document.body;
            const prevOpacity = box.style.opacity;
            const prevVis = box.style.visibility;
            const prevPE = box.style.pointerEvents;
            let loader = null;
            const showLoader = () => {
                if (loader) return;
                loader = document.createElement('div');
                loader.className = 'md1-dlg-tab-loader';
                loader.style.cssText = 'position:fixed;inset:0;display:flex;align-items:center;justify-content:center;pointer-events:none;z-index:100000;';
                const cp = document.createElement('md-circular-progress');
                cp.setAttribute('indeterminate', '');
                cp.setAttribute('aria-label', 'Loading');
                cp.style.setProperty('--md-circular-progress-size', '40px');
                loader.appendChild(cp);
                host.appendChild(loader);
            };
            const hideLoader = () => {
                if (loader && loader.parentNode) loader.parentNode.removeChild(loader);
                loader = null;
            };
            const restore = () => {
                hideLoader();
                box.style.opacity = prevOpacity;
                box.style.visibility = prevVis;
                box.style.pointerEvents = prevPE;
                box.__tabBusy = false;
            };
            const aOut = box.animate(
                [{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(0.96)' }],
                { duration: 150, easing: 'cubic-bezier(0.4,0,1,1)', fill: 'forwards' }
            );
            aOut.oncancel = restore;
            aOut.onfinish = async () => {
                aOut.oncancel = null;
                try {
                    box.style.visibility = 'hidden';
                    box.style.pointerEvents = 'none';
                    showLoader();
                    const t0 = Date.now();
                    swap();
                    try { if (ready) await Promise.race([Promise.resolve(ready()), new Promise(r => setTimeout(r, 1200))]); } catch (e) {}
                    const remain = Math.max(0, 180 - (Date.now() - t0));
                    if (remain > 0) await new Promise(r => setTimeout(r, remain));
                    hideLoader();
                    try { aOut.cancel(); } catch (e) {}
                    box.style.visibility = prevVis;
                    box.style.opacity = prevOpacity;
                    box.style.pointerEvents = prevPE;
                    const aIn = box.animate(
                        [{ opacity: 0, transform: 'scale(0.96)' }, { opacity: 1, transform: 'scale(1)' }],
                        { duration: 180, easing: 'cubic-bezier(0,0,0.2,1)' }
                    );
                    aIn.onfinish = aIn.oncancel = () => { box.__tabBusy = false; };
                } catch (e) {
                    restore();
                }
            };
            return;
        }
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

    function openShareForTrack(t, closeFirst) {
        if (!t) return;
        const isCurrent = sameTrack(playlist[currentIndex], t);
        const doShareFile = () => {
            const ab = AB();
            if (!ab || typeof ab.shareNativeFiles !== 'function') {
                if (isCurrent && typeof shareCurrentFile === 'function') shareCurrentFile();
                else toast(T('sel.unsupported', 'Chức năng này cần app Android'), 'info');
                return;
            }
            try { if (typeof openShareSheet === 'function') openShareSheet('locating'); } catch (e) {}
            const err = ab.shareNativeFiles(JSON.stringify([{
                id: String(t.nativeId || ''), loc: String(t.nativeLocation || ''),
                name: String(t.nativeName || ((t.name || 'media') + '.' + (t.ext || 'mp3').toLowerCase())), mime: String((t.file && t.file.type) || '')
            }]));
            if (err) {
                try { closeShareSheet(); } catch (e) {}
                const curL = localStorage.getItem('settings_language') || document.documentElement.lang || 'vi';
                const msg = curL === 'zh-TW' ? '分享錯誤: ' : (curL === 'zh-CN' || /^zh/i.test(curL)) ? '分享错误: ' : /^en/i.test(curL) ? 'Share error: ' : 'Chia sẻ lỗi: ';
                toast(msg + err, 'error');
            }
        };
        if (typeof window.__openShareMenu === 'function') {
            if (closeFirst) {
                close();
                setTimeout(() => {
                    try { window.__openShareMenu({ track: t, isCurrent, onShareFile: doShareFile }); } catch (e) {}
                }, 80);
            } else {
                try { window.__openShareMenu({ track: t, isCurrent, onShareFile: doShareFile }); } catch (e) {}
            }
            return;
        }
        if (closeFirst) close();
        doShareFile();
    }

    function shareTrack() {
        if (!track) return;
        openShareForTrack(track, true);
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
        const curL = (document.documentElement.lang || localStorage.getItem('settings_language') || localStorage.getItem('lang') || 'vi');
        const labels = curL === 'zh-TW'
            ? ['週一', '週二', '週三', '週四', '週五', '週六', '週日']
            : (curL === 'zh-CN' || /^zh/i.test(curL))
                ? ['周一', '周二', '周三', '周四', '周五', '周六', '周日']
                : /^en/i.test(curL)
                    ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
                    : ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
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
        // Giờ theo chế độ 12/24 giờ của máy; 12 giờ thì buổi chiều thêm chữ PM nhỏ
        const is24H = () => { try { return window.AndroidBridge && AndroidBridge.is24Hour ? !!AndroidBridge.is24Hour() : !/AM|PM/i.test(new Intl.DateTimeFormat(navigator.language, { hour: 'numeric' }).format(new Date(2000, 0, 1, 15))); } catch (e) { return true; } };
        const hmText = (h, m) => { const mm = String(m).padStart(2, '0'); return is24H() ? String(h).padStart(2, '0') + ':' + mm : ((h % 12) || 12) + ':' + mm + (h >= 12 ? ' ' + AMPM[1] : ''); };
        const setHMEl = (el, h, m) => {
            if (!el) return;
            const mm = String(m).padStart(2, '0');
            if (is24H()) { el.textContent = String(h).padStart(2, '0') + ':' + mm; return; }
            el.textContent = ((h % 12) || 12) + ':' + mm;
            if (h >= 12) { const s = document.createElement('small'); s.className = 'ampm-s'; s.textContent = AMPM[1]; el.append(s); }
        };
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
                '<button type="button" class="sca-add" id="sca-add" aria-label="Thêm báo thức mới">' + icon('add') + '</button>' +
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
        const addBtn = scr.querySelector('#sca-add');
        if (addBtn) addBtn.setAttribute('aria-label', T('ss.clock_add_alarm', 'Tạo báo thức mới'));
        scr.querySelector('#sca-cancel').onclick = () => closeClockAlarmPicker(scr);

        const picked = new Set();
        const list = scr.querySelector('#sca-list');
        function renderAlarmList(arr, scrollToId) {
            list.innerHTML = '';
            if (!arr.length) {
                list.innerHTML = '<div class="ssp-empty">' + esc(T('ss.clock_pick_empty', 'Chưa có báo thức nào trong ứng dụng Đồng hồ.')) + '</div>';
                return;
            }
            let targetEl = null;
            arr.forEach(a => {
                const aid = Number(a.id);
                const hh = String(a.hour || 0).padStart(2, '0');
                const mm = String(a.minute || 0).padStart(2, '0');
                const lbl = String(a.label || '').trim() || T('ss.clock_no_label', 'Báo thức');
                const daysStr = formatClockDays(a.days);
                const snd = String(a.soundLabel || '').trim();
                const row = document.createElement('div');
                row.className = 'ssp-row sca-row' + (a.enabled ? '' : ' sca-off');
                row.innerHTML =
                    '<div class="sca-time"></div>' +
                    '<div class="ssp-meta"><div class="ssp-name"></div><div class="ssp-cnt"></div></div>' +
                    '<span class="ssp-check">' + icon('check', true) + '</span>';
                setHMEl(row.querySelector('.sca-time'), Number(a.hour) || 0, Number(a.minute) || 0);
                row.querySelector('.ssp-name').textContent = lbl;
                row.querySelector('.ssp-cnt').textContent = snd ? (daysStr + ' • ' + snd) : daysStr;
                if (picked.has(aid)) row.querySelector('.ssp-check').classList.add('on');
                row.addEventListener('click', () => {
                    if (picked.has(aid)) picked.delete(aid);
                    else picked.add(aid);
                    row.querySelector('.ssp-check').classList.toggle('on', picked.has(aid));
                });
                list.appendChild(row);
                if (scrollToId && aid === Number(scrollToId)) targetEl = row;
            });
            if (targetEl && typeof targetEl.scrollIntoView === 'function') {
                setTimeout(() => targetEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 60);
            }
        }
        renderAlarmList(alarms);

        function openCreateClockAlarmSheet() {
            const pad2 = n => String(n).padStart(2, '0');
            const fmtHM = (h, m) => hmText(h, m);
            const DAY_LABELS = [
                T('ss.clock_day_mon', 'T2'),
                T('ss.clock_day_tue', 'T3'),
                T('ss.clock_day_wed', 'T4'),
                T('ss.clock_day_thu', 'T5'),
                T('ss.clock_day_fri', 'T6'),
                T('ss.clock_day_sat', 'T7'),
                T('ss.clock_day_sun', 'CN'),
            ];

            const oneShotText = (h, m) => {
                const now = new Date();
                return (h * 60 + m) > (now.getHours() * 60 + now.getMinutes())
                    ? T('ss.clock_today', 'Hôm nay')
                    : T('ss.clock_tomorrow', 'Ngày mai');
            };
            const maskText = (mask, h, m) => {
                if (!mask) return oneShotText(h, m);
                if (mask === 127) return T('ss.clock_everyday', 'Mỗi ngày');
                if (mask === 31) return T('ss.clock_weekdays', 'Thứ 2–Thứ 6');
                return DAY_LABELS.filter((_, i) => (mask >> i) & 1).join(' ');
            };

            const dflt = new Date(Date.now() + 3600000);
            let sHour = dflt.getHours();
            let sMin = dflt.getMinutes();
            let sMask = 0;
            let sLabel = '';
            let sVibrate = true;
            let bsUnit = 'hour';
            let bsKeyboard = false;
            let bsDialOpen = true;
            let bsDragging = false;

            let ov = document.getElementById('ss-clock-create-sheet');
            if (!ov) {
                ov = document.createElement('div');
                ov.id = 'ss-clock-create-sheet';
                ov.className = 'scc-overlay';
                ov.innerHTML =
                    '<div class="scc-sheet scc-alarm-editor-sheet" role="dialog" aria-modal="true">' +
                        '<div class="scc-handle"></div>' +
                        '<div class="scc-bs-tp-row">' +
                            '<button type="button" id="scc-bs-hour" class="scc-bs-tp-box active" style="line-height:1">06</button>' +
                            '<input type="text" id="scc-bs-hour-in" class="scc-bs-tp-box" inputmode="numeric" maxlength="2" style="line-height:1" hidden>' +
                            '<span class="scc-bs-tp-colon" style="line-height:1">:</span>' +
                            '<button type="button" id="scc-bs-min" class="scc-bs-tp-box" style="line-height:1">00</button>' +
                            '<input type="text" id="scc-bs-min-in" class="scc-bs-tp-box" inputmode="numeric" maxlength="2" style="line-height:1" hidden>' +
                            '<div id="scc-bs-ampm" class="scc-bs-tp-ampm" role="group" aria-label="AM/PM" hidden>' +
                                '<button type="button" id="scc-bs-am" class="scc-bs-tp-ampm-btn"></button>' +
                                '<button type="button" id="scc-bs-pm" class="scc-bs-tp-ampm-btn"></button>' +
                            '</div>' +
                        '</div>' +
                        '<div id="scc-bs-dial-wrap" class="scc-bs-tp-dial-wrap">' +
                            '<div id="scc-bs-dial" class="scc-tp-dial scc-bs-tp-dial" style="position:relative;width:240px;height:240px;margin:0 auto;padding:0;border:0;box-sizing:border-box;border-radius:50%;background:var(--md-sys-color-surface-container-high,var(--md-sys-color-surface-variant))">' +
                                '<div class="scc-tp-center" style="position:absolute;left:120px;top:120px;margin:0;transform:translate(-50%,-50%)"></div>' +
                                '<div id="scc-bs-hand" class="scc-tp-hand" style="position:absolute;left:120px;top:120px;margin:0;transform-origin:50% 0"></div>' +
                                '<div id="scc-bs-sel" class="scc-tp-sel" style="position:absolute;left:120px;top:30px;margin:0;transform:translate(-50%,-50%)"></div>' +
                            '</div>' +
                            '<button type="button" id="scc-bs-mode-btn" class="scc-bs-tp-mode-btn" aria-label="Đổi kiểu nhập">' + icon('keyboard') + '</button>' +
                        '</div>' +
                        '<div id="scc-days" class="scc-days-row scc-bs-days-row" role="group"></div>' +
                        '<div class="scc-status-row"><span id="scc-status-text"></span></div>' +
                        '<input type="text" id="scc-name-input" class="scc-name-input" maxlength="80">' +
                        '<div class="scc-sound-row">' +
                            '<div class="scc-sound-pill scc-readonly" id="scc-sound-row">' +
                                icon('music_note') +
                                '<span class="scc-sound-val" id="scc-sound-val"></span>' +
                            '</div>' +
                            '<button type="button" id="scc-vibrate-btn" class="scc-vibrate-btn on" aria-pressed="true">' +
                                icon('vibration') +
                            '</button>' +
                        '</div>' +
                        '<div class="scc-actions scc-bs-actions">' +
                            '<button type="button" id="scc-cancel" class="scc-pill outlined scc-cancel-btn"></button>' +
                            '<button type="button" id="scc-save" class="scc-pill primary scc-save-btn">' +
                                icon('check') +
                                '<span class="scc-save-lbl"></span>' +
                            '</button>' +
                        '</div>' +
                    '</div>';
                document.body.appendChild(ov);
            }

            const hBtn = ov.querySelector('#scc-bs-hour');
            const mBtn = ov.querySelector('#scc-bs-min');
            const hIn = ov.querySelector('#scc-bs-hour-in');
            const mIn = ov.querySelector('#scc-bs-min-in');
            const ampmWrap = ov.querySelector('#scc-bs-ampm');
            const amBtn = ov.querySelector('#scc-bs-am');
            const pmBtn = ov.querySelector('#scc-bs-pm');
            const dialWrap = ov.querySelector('#scc-bs-dial-wrap');
            const dial = ov.querySelector('#scc-bs-dial');
            const modeBtn = ov.querySelector('#scc-bs-mode-btn');
            const nameInput = ov.querySelector('#scc-name-input');
            const vibBtn = ov.querySelector('#scc-vibrate-btn');
            const statusEl = ov.querySelector('#scc-status-text');

            const blurAllInputs = () => {
                try { if (hIn) hIn.blur(); } catch (e) {}
                try { if (mIn) mIn.blur(); } catch (e) {}
                try { if (nameInput) nameInput.blur(); } catch (e) {}
                try {
                    const ae = document.activeElement;
                    if (ae && typeof ae.blur === 'function' && ae !== document.body) ae.blur();
                } catch (e) {}
            };

            const closeSheet = () => {
                blurAllInputs();
                bsDragging = false;
                if (dial) dial.classList.remove('dragging');
                ov.classList.remove('open');
                setTimeout(() => { if (!ov.classList.contains('open')) ov.style.display = 'none'; }, 280);
            };
            ov.onclick = (e) => { if (e.target === ov) closeSheet(); };

            function buildBsDial() {
                if (!dial) return;
                dial.querySelectorAll('.scc-tp-num').forEach(el => el.remove());
                const cx = 120, cy = 120;
                const isHour = bsUnit === 'hour';
                const is24 = is24H();
                const items = isHour
                    ? [
                        ...Array.from({ length: 12 }, (_, i) => ({ val: i === 0 ? 12 : i, label: is24 ? pad2(i === 0 ? 12 : i) : String(i === 0 ? 12 : i), idx: i, r: 90, inner: false })),
                        ...(is24 ? Array.from({ length: 12 }, (_, i) => ({ val: i === 0 ? 0 : i + 12, label: pad2(i === 0 ? 0 : i + 12), idx: i, r: 58, inner: true })) : []),
                      ]
                    : Array.from({ length: 12 }, (_, i) => ({ val: i * 5, label: pad2(i * 5), idx: i, r: 90, inner: false }));
                items.forEach(it => {
                    const ang = (it.idx * 30 - 90) * (Math.PI / 180);
                    const sp = document.createElement('span');
                    sp.className = 'scc-tp-num' + (it.inner ? ' inner' : '');
                    sp.dataset.val = String(it.val);
                    sp.textContent = it.label;
                    sp.style.position = 'absolute';
                    sp.style.left = (cx + it.r * Math.cos(ang)).toFixed(1) + 'px';
                    sp.style.top = (cy + it.r * Math.sin(ang)).toFixed(1) + 'px';
                    sp.style.width = '36px';
                    sp.style.height = '36px';
                    sp.style.margin = '0';
                    sp.style.padding = '0';
                    sp.style.transform = 'translate(-50%, -50%)';
                    sp.style.display = 'flex';
                    sp.style.alignItems = 'center';
                    sp.style.justifyContent = 'center';
                    sp.style.lineHeight = '1';
                    dial.appendChild(sp);
                });
            }

            function paintBsTimePicker(rebuildDial) {
                if (rebuildDial) buildBsDial();
                const is24 = is24H();
                const hShow = is24 ? pad2(sHour) : String((sHour % 12) || 12).padStart(2, '0');
                hBtn.textContent = hShow;
                mBtn.textContent = pad2(sMin);
                ampmWrap.hidden = is24;
                amBtn.textContent = AMPM[0];
                pmBtn.textContent = AMPM[1];
                amBtn.classList.toggle('on', sHour < 12);
                pmBtn.classList.toggle('on', sHour >= 12);
                hIn.value = hShow;
                mIn.value = pad2(sMin);
                hBtn.classList.toggle('active', bsUnit === 'hour');
                mBtn.classList.toggle('active', bsUnit === 'minute');
                hBtn.hidden = bsKeyboard;
                mBtn.hidden = bsKeyboard;
                hIn.hidden = !bsKeyboard;
                mIn.hidden = !bsKeyboard;
                dialWrap.hidden = !bsDialOpen && !bsKeyboard;
                dial.hidden = bsKeyboard;
                modeBtn.innerHTML = icon(bsKeyboard ? 'schedule' : 'keyboard');
                modeBtn.setAttribute('aria-label', T('ss.clock_tp_mode_aria', 'Đổi kiểu nhập'));
                statusEl.textContent = maskText(sMask, sHour, sMin);
                if (!bsDialOpen || bsKeyboard) return;
                const cx = 120, cy = 120;
                const isHour = bsUnit === 'hour';
                const val = isHour ? (is24 ? sHour : ((sHour % 12) || 12)) : sMin;
                const isInner = is24 && isHour && (val === 0 || val >= 13);
                const r = isInner ? 58 : 90;
                const deg = isHour ? ((val % 12) * 30) : (val * 6);
                const rad = (deg - 90) * (Math.PI / 180);
                const hand = ov.querySelector('#scc-bs-hand');
                hand.style.height = r + 'px';
                hand.style.transform = 'translateX(-50%) rotate(' + (deg - 180) + 'deg)';
                const sel = ov.querySelector('#scc-bs-sel');
                sel.style.left = (cx + r * Math.cos(rad)).toFixed(1) + 'px';
                sel.style.top = (cy + r * Math.sin(rad)).toFixed(1) + 'px';
                dial.querySelectorAll('.scc-tp-num').forEach(el => {
                    el.classList.toggle('selected', Number(el.dataset.val) === val);
                });
            }

            function handleBsDial(clientX, clientY, isFinal) {
                const rect = dial.getBoundingClientRect();
                const dx = clientX - (rect.left + rect.width / 2);
                const dy = clientY - (rect.top + rect.height / 2);
                const dist = Math.hypot(dx, dy);
                let deg = Math.atan2(dy, dx) * (180 / Math.PI) + 90;
                if (deg < 0) deg += 360;
                if (bsUnit === 'hour') {
                    const idx = Math.round(deg / 30) % 12;
                    const is24 = is24H();
                    const isInner = is24 && dist < rect.width * 0.31;
                    const nextH = is24
                        ? (isInner ? (idx === 0 ? 0 : idx + 12) : (idx === 0 ? 12 : idx))
                        : (idx % 12) + (sHour >= 12 ? 12 : 0);
                    if (nextH !== sHour) { sHour = nextH; paintBsTimePicker(false); }
                    if (isFinal) { bsUnit = 'minute'; paintBsTimePicker(true); }
                } else {
                    const nextM = Math.round(deg / 6) % 60;
                    if (nextM !== sMin) { sMin = nextM; paintBsTimePicker(false); }
                }
            }

            dial.onpointerdown = (e) => {
                e.preventDefault();
                blurAllInputs();
                bsDragging = true;
                dial.classList.add('dragging');
                try { dial.setPointerCapture(e.pointerId); } catch (er) {}
                handleBsDial(e.clientX, e.clientY, false);
            };
            dial.onpointermove = (e) => { if (bsDragging) handleBsDial(e.clientX, e.clientY, false); };
            const endD = (e) => {
                if (!bsDragging) return;
                bsDragging = false;
                dial.classList.remove('dragging');
                handleBsDial(e.clientX, e.clientY, true);
            };
            dial.onpointerup = endD;
            dial.onpointercancel = endD;

            const hourFromInput = (raw) => {
                const n = parseInt(raw, 10) || 0;
                if (is24H()) return Math.max(0, Math.min(23, n));
                return (Math.max(1, Math.min(12, n || 12)) % 12) + (sHour >= 12 ? 12 : 0);
            };
            const syncKbInputs = () => {
                const rh = (hIn.value || '').replace(/\D/g, '');
                const rm = (mIn.value || '').replace(/\D/g, '');
                if (rh !== '') sHour = hourFromInput(rh);
                if (rm !== '') sMin = Math.max(0, Math.min(59, parseInt(rm, 10) || 0));
            };

            hBtn.onclick = () => {
                if (bsDialOpen && bsUnit === 'hour' && !bsKeyboard) { bsDialOpen = false; }
                else { bsDialOpen = true; bsUnit = 'hour'; bsKeyboard = false; }
                paintBsTimePicker(true);
            };
            mBtn.onclick = () => {
                if (bsDialOpen && bsUnit === 'minute' && !bsKeyboard) { bsDialOpen = false; }
                else { bsDialOpen = true; bsUnit = 'minute'; bsKeyboard = false; }
                paintBsTimePicker(true);
            };
            amBtn.onclick = () => { sHour = sHour % 12; paintBsTimePicker(false); };
            pmBtn.onclick = () => { sHour = (sHour % 12) + 12; paintBsTimePicker(false); };
            hIn.oninput = (e) => {
                const dg = e.target.value.replace(/\D/g, '').slice(0, 2);
                e.target.value = dg;
                if (dg !== '') sHour = hourFromInput(dg);
                if (dg.length === 2) {
                    e.target.value = is24H() ? pad2(sHour) : String((sHour % 12) || 12).padStart(2, '0');
                    mIn.focus();
                    mIn.select();
                }
                statusEl.textContent = maskText(sMask, sHour, sMin);
            };
            mIn.oninput = (e) => {
                const dg = e.target.value.replace(/\D/g, '').slice(0, 2);
                e.target.value = dg;
                if (dg !== '') sMin = Math.max(0, Math.min(59, parseInt(dg, 10) || 0));
                if (dg.length === 2) e.target.value = pad2(sMin);
                statusEl.textContent = maskText(sMask, sHour, sMin);
            };
            hIn.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); mIn.focus(); mIn.select(); } };
            mIn.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); syncKbInputs(); blurAllInputs(); } };
            modeBtn.onclick = () => {
                if (bsKeyboard) {
                    syncKbInputs();
                    blurAllInputs();
                }
                bsKeyboard = !bsKeyboard;
                if (!bsKeyboard) bsDialOpen = true;
                paintBsTimePicker(!bsKeyboard);
                if (bsKeyboard) setTimeout(() => { const t = bsUnit === 'minute' ? mIn : hIn; t.focus(); t.select(); }, 40);
            };

            const syncVibBtn = (on) => {
                sVibrate = !!on;
                vibBtn.classList.toggle('on', sVibrate);
                vibBtn.setAttribute('aria-pressed', String(sVibrate));
                vibBtn.setAttribute('aria-label', T('ss.clock_vibrate', 'Rung'));
            };
            vibBtn.onclick = () => syncVibBtn(!sVibrate);

            // Gắn dữ liệu & sự kiện mỗi lần mở
            nameInput.value = sLabel;
            nameInput.placeholder = T('ss.clock_label_ph', 'Nhập tên...');
            nameInput.setAttribute('aria-label', T('ss.clock_label_title', 'Tên chuông báo'));
            nameInput.oninput = (e) => { sLabel = e.target.value; };
            nameInput.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); blurAllInputs(); } };
            ov.querySelector('#scc-sound-val').textContent = sourceLabel;
            syncVibBtn(sVibrate);
            ov.querySelector('#scc-cancel').textContent = T('ss.cancel', 'Hủy');
            ov.querySelector('#scc-save .scc-save-lbl').textContent = T('ss.save', 'Lưu');

            const daysWrap = ov.querySelector('#scc-days');
            daysWrap.innerHTML = '';
            DAY_LABELS.forEach((lbl, i) => {
                const b = document.createElement('button');
                b.type = 'button';
                b.textContent = lbl;
                b.setAttribute('aria-pressed', 'false');
                b.onclick = () => {
                    sMask ^= (1 << i);
                    b.setAttribute('aria-pressed', String(!!((sMask >> i) & 1)));
                    statusEl.textContent = maskText(sMask, sHour, sMin);
                };
                daysWrap.appendChild(b);
            });
            paintBsTimePicker(true);

            ov.querySelector('#scc-cancel').onclick = closeSheet;
            ov.querySelector('#scc-save').onclick = () => {
                if (bsKeyboard) syncKbInputs();
                if (typeof ab.createClockAlarm !== 'function') {
                    toast(T('ss.clock_create_need_update', 'Hãy cập nhật Media Player và Đồng hồ để tạo báo thức mới.'), 'error');
                    return;
                }
                const payloadObj = {
                    hour: sHour,
                    minute: sMin,
                    days: sMask,
                    startDate: '',
                    endDate: '',
                    label: (nameInput.value || '').trim(),
                    vibrate: !!sVibrate,
                    isWakeup: false,
                    shuffle: false,
                    enabled: true,
                };
                let createdRes = { ok: false };
                try {
                    createdRes = JSON.parse(ab.createClockAlarm(JSON.stringify(payloadObj), sourceId, JSON.stringify(sourceObj)) || '{}');
                } catch (e) { createdRes = { ok: false, error: String(e) }; }
                if (!createdRes || !createdRes.ok) {
                    if (createdRes && createdRes.error === 'UNKNOWN_METHOD') {
                        toast(T('ss.clock_update_required', 'Hãy cập nhật ứng dụng Đồng hồ để tạo báo thức mới từ đây.'), 'error');
                    } else {
                        toast(T('ss.clock_create_fail', 'Không tạo được báo thức mới trong Đồng hồ'), 'error');
                    }
                    return;
                }
                closeSheet();
                const newId = Number(createdRes.id || (createdRes.alarm && createdRes.alarm.id) || 0);
                if (newId > 0) picked.add(newId);
                // Tải lại danh sách từ Đồng hồ để đồng bộ đầy đủ
                let refreshed = null;
                try {
                    const rr = JSON.parse(ab.getClockAlarmsJson() || '{}');
                    if (rr && rr.ok && Array.isArray(rr.alarms)) refreshed = rr.alarms;
                } catch (e) {}
                if (refreshed) {
                    alarms.length = 0;
                    refreshed.forEach(x => alarms.push(x));
                } else if (createdRes.alarm) {
                    alarms.push(createdRes.alarm);
                }
                alarms.sort((a, b) => ((a.hour || 0) * 60 + (a.minute || 0)) - ((b.hour || 0) * 60 + (b.minute || 0)));
                renderAlarmList(alarms, newId);
                toast(T('ss.clock_create_ok', 'Đã tạo báo thức mới {time}').replace('{time}', fmtHM(sHour, sMin)), 'check_circle');
            };

            ov.style.display = 'flex';
            void ov.offsetWidth;
            ov.classList.add('open');
        }

        if (addBtn) addBtn.onclick = openCreateClockAlarmSheet;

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
                const names = {
                    ringtone: T('ss.type_ringtone_lower', T('ss.ringtone', 'nhạc chuông')),
                    notification: T('ss.type_notif_lower', T('ss.notif', 'âm thông báo')),
                    alarm: T('ss.type_alarm_lower', T('ss.alarm', 'âm báo thức'))
                };
                toast(T('ss.sound_done', 'Đã đặt làm {type}!').replace('{type}', names[r.type] || r.type || ''), 'check_circle');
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
        if (ci && !ci._ssHooked) {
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
        const cs = document.getElementById('cm-share');
        if (cs && !cs._ssHooked) {
            cs._ssHooked = true;
            cs.addEventListener('click', () => {
                const cm = document.getElementById('context-menu');
                const tr = (typeof targetMenuIndex === 'number' && targetMenuIndex > -1 && playlist[targetMenuIndex]) || window.__lrcFallbackTrack || null;
                if (cm) cm.style.display = 'none';
                if (!tr) return;
                openShareForTrack(tr, false);
            });
        }
    }
    // Đồng bộ nút Play khi trạng thái phát thay đổi lúc sheet đang mở
    ['play', 'pause'].forEach(ev => audio.addEventListener(ev, () => { if (root && root.classList.contains('open')) syncPlayBtn(); }));
})();
