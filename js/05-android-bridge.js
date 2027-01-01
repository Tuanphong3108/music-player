        // --- CẦU NỐI VỚI APP ANDROID (WebView) ---
        // App native gọi window.__nativeOpenFiles([{url,name,type}]) với url dạng
        // https://appassets.local/f/<id> (được app chặn request và trả dữ liệu content://).
        (function () {
            const AB = window.AndroidBridge;
            if (!AB) return;
            if (window.IS_ANDROID_DEVICE !== false && new URLSearchParams(location.search).get('android') === 'true') {
                window.IS_ANDROID_APP = true;
                document.documentElement.classList.add('is-android-app');
            }
            const applyNavBarMode = (mode) => {
                const isBtn = mode === 'buttons';
                const norm = isBtn ? 'buttons' : 'gesture';
                const docEl = document.documentElement;
                docEl.classList.toggle('nav-buttons', isBtn);
                docEl.classList.toggle('nav-gesture', !isBtn);
                docEl.dataset.navMode = norm;
                window.__androidNavMode = norm;
            };
            window.__onAndroidNavModeChange = function (mode) {
                try { applyNavBarMode(mode); } catch (e) {}
            };
            (function initNavBarMode() {
                try {
                    if (typeof AB.getNavBarMode === 'function') {
                        applyNavBarMode(AB.getNavBarMode());
                        return;
                    }
                } catch (e) {}
                // Fallback cho APK cũ chưa có getNavBarMode(): đo env(safe-area-inset-bottom) bị truyền trùng từ thanh 3 nút (>= 36px)
                const probeNavMode = () => {
                    try {
                        if (!document.body) return;
                        const p = document.createElement('div');
                        p.style.cssText = 'position:fixed;left:-9999px;bottom:0;height:env(safe-area-inset-bottom,0px);width:1px;pointer-events:none;visibility:hidden;';
                        document.body.appendChild(p);
                        const h = p.getBoundingClientRect().height || 0;
                        p.remove();
                        applyNavBarMode(h >= 36 ? 'buttons' : 'gesture');
                    } catch (e) {}
                };
                if (document.body) probeNavMode();
                else document.addEventListener('DOMContentLoaded', probeNavMode, { once: true });
                window.addEventListener('resize', probeNavMode, { passive: true });
            })();
            window.__nativeOpenFiles = async function (list) {
                window.__ingestBusy = (window.__ingestBusy || 0) + 1;
                try {
                    const files = [];
                    const disallowVideoOnAndroid = !!(window.IS_ANDROID_APP || /[?&]android=true/.test(location.search) || document.documentElement.classList.contains('is-android-app'));
                    const isLibraryBatch = Array.isArray(list) && list.length > 0 && list.every(x => x && x.fromLibrary);
                    const isExternalBatch = Array.isArray(list) && list.length > 0 && !isLibraryBatch;
                    if (isExternalBatch) {
                        window.__externalOpenActive = true;
                        window.__nativeBoot = null;
                        window.__restoreOnce = null;
                        if (typeof window.__cancelUiRestore === 'function') window.__cancelUiRestore();
                    }
                    for (const it of list || []) {
                        const name = it.name || 'media';
                        const ext = (name.match(/\.([^.]+)$/) || ['', ''])[1].toLowerCase();
                        if ((it.type || '').startsWith('video/') || VIDEO_EXTS.includes(ext)) {
                            if (disallowVideoOnAndroid) continue;
                            // Video: phát trực tiếp qua URL stream HTTP Range của app native (tránh fetch() tải nguyên tệp vào RAM và tránh mở decoder phụ)
                            const url = it.url, size = it.size;
                            const f = new File([], name, { type: it.type || 'video/mp4', lastModified: it.modified || Date.now() });
                            Object.defineProperty(f, 'size', { get: () => size });
                            f.__nativeUrl = url;
                            const part = async (a, b) => (await fetch(url, { headers: { Range: 'bytes=' + a + '-' + (Math.min(b, size) - 1) } })).arrayBuffer();
                            f.slice = (a = 0, b = size) => ({ arrayBuffer: () => part(a, b), size: Math.max(0, Math.min(b, size) - a) });
                            f.arrayBuffer = () => part(0, size);
                            files.push(f);
                            continue;
                        }
                        if (it.fromLibrary && it.url) {
                            // Tệp quét từ thư viện thiết bị: nạp metadata & ảnh bìa tức thì, chỉ tải tệp thành blob khi người dùng bấm phát (hết MEDIA_ERR_NETWORK & không tốn RAM)
                            const size = Number(it.size) || 0;
                            const f = new File([], name, { type: it.type || 'audio/mpeg', lastModified: it.modified || Date.now() });
                            Object.defineProperty(f, 'size', { get: () => size });
                            f.__nativeUrl = it.url;
                            f.__nativeStreamUrl = it.url;
                            f.__nativeArtUrl = it.artUrl || null;
                            f.__nativeLrcUrl = it.lrcUrl || '';
                            f.__metaTitle = it.title || '';
                            f.__metaArtist = it.artist || '';
                            f.__metaAlbum = it.album || '';
                            f.__metaAlbumArtist = it.albumArtist || '';
                            f.__metaYear = it.year || '';
                            f.__nativeId = it.id || ((it.url || '').match(/\/f\/([^/?#]+)/) || [])[1] || null;
                            f.__nativeLocation = it.location || it.uri || '';
                            f.__nativeName = name;
                            f.__fromLibrary = true;
                            const part = async (a, b) => (await fetch(it.url, { headers: { Range: 'bytes=' + a + '-' + (Math.min(b, size) - 1) } })).arrayBuffer();
                            f.slice = (a = 0, b = size) => ({ arrayBuffer: () => part(a, b), size: Math.max(0, Math.min(b, size) - a) });
                            f.arrayBuffer = async () => (await fetch(it.url)).arrayBuffer();
                            files.push(f);
                            continue;
                        }
                        let b;
                        try {
                            const r = await fetch(it.url);
                            if (!r.ok) throw new Error('HTTP ' + r.status);
                            b = await r.blob();
                        } catch (err) {
                            // Một tệp lỗi không được làm mất cả lượt mở: báo rồi bỏ qua tệp đó
                            console.log('native-open fetch failed', name, err);
                            try { if (typeof showToast === 'function') showToast((document.documentElement.lang === 'vi' ? 'Không đọc được tệp: ' : 'Could not read file: ') + name, 'error'); } catch (e2) {}
                            continue;
                        }
                        const f = new File([b], name, { type: it.type || b.type || '' });
                        f.__nativeId = it.id || ((it.url || '').match(/\/f\/([^/?#]+)/) || [])[1] || null;
                        f.__nativeLocation = it.location || it.uri || '';
                        f.__nativeName = name;
                        files.push(f);
                    }
                    if (isLibraryBatch) {
                        if (typeof window.__setMobileLibRefreshing === 'function') window.__setMobileLibRefreshing(true, 'native');
                        window.__plDefer = true;
                        clearTimeout(window.__plDeferT);
                        window.__plDeferT = setTimeout(() => { if (window.__plFlush) window.__plFlush(); }, 30000);   // phòng khi không nhận được tín hiệu quét xong
                    }
                    if (files.length) {
                        const qpItem = isExternalBatch ? (list || []).find(x => x && (x.expandPlayer || typeof x.startPlay === 'boolean' || x.startMs > 0)) : null;
                        const isFromQuickPlay = !!qpItem;
                        const qpWantsPlay = isFromQuickPlay && qpItem.startPlay !== false;
                        if (isExternalBatch) {
                            window.__restoreOnce = {
                                pos: (qpItem && qpItem.startMs > 0) ? (qpItem.startMs / 1000) : 0,
                                play: qpWantsPlay,
                                fromQuickPlay: isFromQuickPlay
                            };
                        }
                        await handleFiles(files, isLibraryBatch ? { noPlay: true } : undefined);
                        // Mở từ sheet mini (QuickPlayActivity): chốt lại đúng vị trí & trạng thái phát/tạm dừng sau khi metadata sẵn sàng
                        const stIt = isExternalBatch ? (list || []).find(x => x && (x.startMs > 0 || x.startPlay === false)) : null;
                        if (stIt) {
                            let tries = 0;
                            const iv = setInterval(() => {
                                try {
                                    if ((audio.duration > 0 && audio.readyState >= 1) || ++tries > 40) {
                                        clearInterval(iv);
                                        if (stIt.startMs > 0) audio.currentTime = stIt.startMs / 1000;
                                        if (stIt.startPlay === false && !audio.paused) audio.pause();
                                    }
                                } catch (e) { clearInterval(iv); }
                            }, 150);
                        }
                        if (isLibraryBatch && document.documentElement.classList.contains('m-ui')) {
                            if (typeof window.__syncMobileLibraryFromPlaylist === 'function') window.__syncMobileLibraryFromPlaylist();
                            if (typeof window.__renderMobileLibrary === 'function') window.__renderMobileLibrary();
                            if (typeof window.__refreshMobileLibraryViews === 'function') window.__refreshMobileLibraryViews();
                            if (typeof window.__hydrateMobileLibraryCovers === 'function') window.__hydrateMobileLibraryCovers();
                        } else if (isExternalBatch && document.documentElement.classList.contains('m-ui')) {
                            document.body.classList.remove('m-early-card');
                            document.body.classList.add('m-mini-visible');
                            const wantsExpand = (list || []).some(x => x && x.expandPlayer);
                            if (wantsExpand) {
                                document.body.classList.remove('m-playlist-open', 'lyrics-open', 'm-more-open');
                                document.body.classList.add('m-player-expanded');
                                try { if (typeof updateFsUI === 'function') updateFsUI(); } catch (e) {}
                                try {
                                    if (AB && typeof AB.onQpTransitionReady === 'function') {
                                        requestAnimationFrame(() => requestAnimationFrame(() => {
                                            try { AB.onQpTransitionReady(); } catch (e) {}
                                        }));
                                    }
                                } catch (e) {}
                            }
                            if (typeof window.__syncMobileMiniPlayer === 'function') window.__syncMobileMiniPlayer();
                        }
                    } else if (isExternalBatch && (list || []).some(x => x && x.expandPlayer)) {
                        try { if (AB && typeof AB.onQpTransitionReady === 'function') AB.onQpTransitionReady(); } catch (e) {}
                    }
                } catch (e) { console.log('native-open failed', e); }
                finally { window.__ingestBusy = Math.max(0, (window.__ingestBusy || 1) - 1); }
            };
            window.__clearLibraryTracksBeforeScan = function () {
                try {
                    if (typeof window.__setMobileLibRefreshing === 'function') window.__setMobileLibRefreshing(true, 'native');
                    if (Array.isArray(window.__mobileLibrary)) {
                        window.__mobileLibrary = window.__mobileLibrary.filter(tr => tr && !(tr.file && tr.file.__fromLibrary));
                    }
                    // Chỉ giữ bài đang phát nếu có; các bài cũ của lần quét trước trên Mobile sẽ được nạp lại tươi từ đợt quét mới (tránh sót bài hoặc trùng bài)
                    for (let i = playlist.length - 1; i >= 0; i--) {
                        const tr = playlist[i];
                        if (tr && tr.file && tr.file.__fromLibrary && i !== currentIndex) {
                            if (tr.url && tr.url.startsWith('blob:')) URL.revokeObjectURL(tr.url);
                            playlist.splice(i, 1);
                            if (currentIndex > i) currentIndex--;
                        }
                    }
                    if (shuffleInitialized) generateShuffleOrder();
                    updatePlaylistUI();
                } catch (e) {}
            };
            window.__onAndroidPermissionsUpdated = function (info) {
                try {
                    const w = gettingStartedIframe && gettingStartedIframe.contentWindow;
                    if (w && w.__gsOnPermissionsUpdated) w.__gsOnPermissionsUpdated(info);
                    if (typeof window.__checkAndroidPermGate === 'function') window.__checkAndroidPermGate();
                } catch (e) {}
            };
            window.__onAndroidLibraryScanDone = function (count, missingPerm) {
                try {
                    if (typeof window.__finishMobilePtr === 'function') window.__finishMobilePtr();
                    if (missingPerm) {
                        if (typeof window.__setMobileLibRefreshing === 'function') {
                            window.__setMobileLibRefreshing(false, 'native');
                            window.__setMobileLibRefreshing(false, 'manual');
                            window.__setMobileLibRefreshing(false, 'ptr');
                        }
                        return;
                    }
                    // Sau khi quét xong toàn bộ danh sách, đồng bộ lại playlist tạm nếu chưa phát bài riêng lẻ để không bị thiếu bài
                    if (!window.__queueRestored && !window.__externalOpenActive && Array.isArray(window.__mobileLibrary) && window.__mobileLibrary.length > 0 && playlist.length < window.__mobileLibrary.length) {
                        const curTr = playlist[currentIndex] || null;
                        playlist.length = 0;
                        window.__mobileLibrary.forEach(t => playlist.push(t));
                        currentIndex = curTr ? playlist.indexOf(curTr) : -1;
                        if (shuffleInitialized) generateShuffleOrder();
                    }
                    if (typeof window.__renderMobileLibrary === 'function') window.__renderMobileLibrary();
                    if (typeof window.__refreshMobileLibraryViews === 'function') window.__refreshMobileLibraryViews();
                    clearTimeout(window.__plDeferT);
                    const isMobileHomeHiddenQueue = document.documentElement.classList.contains('m-ui')
                        && !document.body.classList.contains('m-playlist-open')
                        && !document.body.classList.contains('m-player-expanded');
                    if (isMobileHomeHiddenQueue) {
                        window.__plDefer = true;
                        window.__plDirty = true;
                    } else {
                        window.__plDefer = false; window.__plDirty = false;
                        setTimeout(() => updatePlaylistUI(), 0);
                    }
                    // Tự động đọc ảnh bìa / tag nhúng ở nền TRƯỚC khi tắt cờ quét native để thanh tiến trình không chớp tắt giữa 2 pha
                    if (document.documentElement.classList.contains('m-ui') && Array.isArray(window.__mobileLibrary) && typeof window.__hydrateMobileLibraryCovers === 'function') {
                        window.__hydrateMobileLibraryCovers();
                    }
                    if (typeof window.__setMobileLibRefreshing === 'function') {
                        window.__setMobileLibRefreshing(false, 'native');
                        window.__setMobileLibRefreshing(false, 'manual');
                        window.__setMobileLibRefreshing(false, 'ptr');
                    }
                } catch (e) {}
            };
            if (window.IS_ANDROID_APP && AB && typeof AB.scanAllDeviceAudio === 'function') {
                setTimeout(() => {
                    try {
                        if (localStorage.getItem('getting_started_done') === 'true') {
                            if (typeof window.__setMobileLibRefreshing === 'function') window.__setMobileLibRefreshing(true, 'native');
                            AB.scanAllDeviceAudio(false);
                        }
                    } catch (e) {}
                }, 600);
            }
            window.__nativeCmd = function (c) {
                if (c.startsWith('seek:')) { audio.currentTime = parseFloat(c.slice(5)) / 1000; return; }
                if (c.startsWith('play_index:')) {
                    const idx = parseInt(c.slice(11), 10);
                    if (Number.isFinite(idx) && idx >= 0 && idx < playlist.length) playTrack(idx);
                    return;
                }
                if (c === 'open_lyrics') {
                    if (typeof isLyricVisible !== 'undefined' && !isLyricVisible) {
                        const lb = document.getElementById('lyric-btn');
                        if (lb) lb.click();
                    }
                    return;
                }
                const id = { toggle: 'play-btn', next: 'next-btn', prev: 'prev-btn', shuffle: 'shuffle-btn', repeat: 'repeat-btn' }[c];
                const el = id && document.getElementById(id);
                if (el) el.click();
            };
            // Theo dõi thứ tự mở của các md-dialog để Back đóng đúng cái trên cùng
            (function () {
                const stack = [];
                document.addEventListener('open', (e) => { const d = e.target; if (d && d.tagName === 'MD-DIALOG') { const i = stack.indexOf(d); if (i >= 0) stack.splice(i, 1); stack.push(d); } }, true);
                document.addEventListener('closed', (e) => { const d = e.target; const i = stack.indexOf(d); if (i >= 0) stack.splice(i, 1); }, true);
                window.__mdTopDialog = function () {
                    for (let i = stack.length - 1; i >= 0; i--) if (stack[i].open) return stack[i];
                    // dự phòng: dialog đang mở mà chưa kịp ghi nhận
                    return Array.from(document.querySelectorAll('md-dialog')).filter(d => d.open).pop() || null;
                };
            })();
            const handleBackNavigation = function () {
                try {
                    if (window.__closeConnectDevice && window.__closeConnectDevice()) return true;
                    const isElShown = (el) => {
                        if (!el) return false;
                        const st = getComputedStyle(el);
                        if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity || '1') <= 0.05) return false;
                        const r = el.getBoundingClientRect();
                        return r.width > 0 && r.height > 0;
                    };
                    if (window.__closeShareLayers && window.__closeShareLayers()) return true;
                    const shareSheet = document.getElementById('share-sheet');
                    if (shareSheet && (shareSheet.classList.contains('open') || shareSheet.classList.contains('show'))) {
                        // Sheet lỗi của picker (có nút "I understand"): Back = bấm nút đó
                        const pickBtn = document.getElementById('share-sheet-btn');
                        if (pickBtn && !pickBtn.hidden) { pickBtn.click(); return true; }
                        if (isElShown(shareSheet)) return true;
                        shareSheet.classList.remove('open', 'show');
                    }
                    if (typeof gettingStartedOverlay !== 'undefined' && gettingStartedOverlay && gettingStartedOverlay.style.display === 'block') {
                        try {
                            const gw = (typeof gettingStartedIframe !== 'undefined' && gettingStartedIframe) ? gettingStartedIframe.contentWindow : null;
                            if (gw && typeof gw.__gsAndroidBack === 'function' && gw.__gsAndroidBack()) return true;
                        } catch (e) {}
                        return true;
                    }
                    // Dialog của Material Web (md-dialog) nằm trong top layer nên luôn nằm trên mọi thứ khác -> đóng trước
                    const mdTop = window.__mdTopDialog && window.__mdTopDialog();
                    if (mdTop) { try { mdTop.close(); } catch (e) { mdTop.open = false; } return true; }
                    // Sửa Thumbnail: đóng lớp trên cùng trước (xác nhận lưu -> cắt/xoay -> trình sửa thumbnail), dùng đúng nút Huỷ/Đóng của từng lớp
                    for (const [mid, bid] of [['save-thumb-confirm-modal', 'btn-save-thumb-cancel'], ['crop-rotate-modal', 'btn-crop-cancel'], ['thumbnail-editor-modal', 'thumb-editor-close']]) {
                        const m = document.getElementById(mid);
                        if (m && m.classList.contains('open')) {
                            const bb = document.getElementById(bid);
                            if (bb) bb.click(); else m.classList.remove('open');
                            return true;
                        }
                    }
                    // Hộp thoại xác nhận ghi đè metadata nổi trên iframe -> hủy đúng luồng để iframe thoát trạng thái đang lưu
                    const confirmOv = document.getElementById('confirm-overwrite-modal');
                    if (confirmOv && confirmOv.classList.contains('open')) {
                        const cBtn = document.getElementById('confirm-overwrite-cancel');
                        if (cBtn) cBtn.click();
                        else confirmOv.classList.remove('open');
                        return true;
                    }
                    // Màn hình chờ mở Metadata Editor
                    const metaLoadOv = document.getElementById('metadata-loading-overlay');
                    if (metaLoadOv && isElShown(metaLoadOv)) {
                        const okBtn = document.getElementById('metadata-timeout-ok');
                        if (okBtn) okBtn.click();
                        else metaLoadOv.style.display = 'none';
                        return true;
                    }
                    // Iframe Metadata Editor đang mở -> đóng lớp con hoặc gọi tryClose() (báo xác nhận nếu có thay đổi chưa lưu)
                    if (typeof window.__handleMetadataEditorBack === 'function' && window.__handleMetadataEditorBack()) {
                        return true;
                    }
                    // Bottom sheet tùy chọn / thông tin bài hát (z-index 9400–9600) nằm trên trình phát & playlist -> đóng trước
                    if (typeof window.__closeSongSheet === 'function' && window.__closeSongSheet()) {
                        return true;
                    }
                    // Bottom sheet AI Daily Mix Generator (z-index 9300)
                    if (typeof window.__handleMobileHomeAiBack === 'function' && window.__handleMobileHomeAiBack()) {
                        return true;
                    }
                    const stSheet = document.getElementById('st-sheet');
                    if (stSheet && (stSheet.classList.contains('open') || stSheet.classList.contains('show'))) {
                        stSheet.classList.remove('show');
                        setTimeout(() => stSheet.classList.remove('open'), 260);
                        return true;
                    }
                    const fabMenu = document.getElementById('mp-fab-menu');
                    if (fabMenu && fabMenu.classList.contains('open')) {
                        const items = fabMenu.querySelector('.mfm-items');
                        const scrim = fabMenu.querySelector('.mfm-scrim');
                        const pb = (items && window.__pbRelease) ? window.__pbRelease(items) : null;
                        const reduceMenu = document.documentElement.classList.contains('reduce-motion') || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
                        const closeFab = () => {
                            if (scrim) scrim.click();
                            else fabMenu.classList.remove('open');
                            if (items) { items.style.transform = ''; items.style.opacity = ''; }
                            if (scrim) scrim.style.opacity = '';
                        };
                        if (items && items.animate && !reduceMenu) {
                            const sDir = pb && pb.dir ? pb.dir : 1;
                            const fromT = (pb && pb.transform) ? pb.transform : 'translateX(0) scale(1)';
                            const fromO = (pb && pb.opacity != null) ? parseFloat(pb.opacity) : 1;
                            if (scrim) scrim.animate([{ opacity: scrim.style.opacity || 1 }, { opacity: 0 }], { duration: 160, easing: 'ease-out', fill: 'forwards' });
                            const a = items.animate([{ transform: fromT, opacity: fromO }, { transform: 'translateX(' + (sDir * 44) + 'px) scale(.92)', opacity: 0 }], { duration: 170, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' });
                            a.onfinish = () => { closeFab(); try { a.cancel(); } catch (e) {} };
                        } else closeFab();
                        return true;
                    }
                    const openMenus = Array.from(document.querySelectorAll('md-menu, .m3-dropdown, .ctxl')).filter(el => {
                        if (el.tagName === 'MD-MENU') return !!el.open;
                        return isElShown(el);
                    });
                    if (openMenus.length) {
                        openMenus.forEach(el => {
                            const pb = window.__pbRelease ? window.__pbRelease(el) : null;
                            const sDir = pb && pb.dir ? pb.dir : 1;
                            if (el.tagName === 'MD-MENU') {
                                try { if (typeof el.close === 'function') el.close(); } catch (e) {}
                                try { el.open = false; } catch (e) {}
                                el.removeAttribute('open');
                            } else {
                                const fin = () => { el.classList.remove('show', 'open'); el.style.display = 'none'; el.style.transition = ''; el.style.transform = ''; el.style.opacity = ''; el.style.transformOrigin = ''; };
                                const reduceMenu = document.documentElement.classList.contains('reduce-motion') || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
                                if (el.animate && !reduceMenu) {
                                    el.style.transformOrigin = el.style.transformOrigin || 'top right';
                                    const fromT = (pb && pb.transform) ? pb.transform : 'translateX(0) scale(1)';
                                    const fromO = (pb && pb.opacity != null) ? parseFloat(pb.opacity) : 1;
                                    const a = el.animate([{ transform: fromT, opacity: fromO }, { transform: 'translateX(' + (sDir * 40) + 'px) scale(.92)', opacity: 0 }], { duration: 160, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' });
                                    a.onfinish = () => { fin(); try { a.cancel(); } catch (e) {} };
                                } else fin();
                            }
                        });
                        return true;
                    }
                    const updBanner = document.getElementById('android-update-banner');
                    if (updBanner && updBanner.classList.contains('show')) {
                        const disBtn = document.getElementById('android-update-dismiss');
                        if (disBtn) disBtn.click();
                        else { updBanner.classList.remove('show', 'fullscreen-toast'); }
                        return true;
                    }
                    const getZ = (el) => {
                        const z = parseFloat(getComputedStyle(el).zIndex);
                        return Number.isFinite(z) ? z : 0;
                    };
                    const openModal = Array.from(document.querySelectorAll('.cl-overlay.open, .cl-overlay[style*="display: flex"], .cl-overlay[style*="display: block"], dialog[open]'))
                        .filter(el => {
                            const st = getComputedStyle(el);
                            return st.display !== 'none' && st.visibility !== 'hidden' && parseFloat(st.opacity || '1') > 0.05;
                        })
                        .sort((a, b) => getZ(b) - getZ(a))[0];
                    if (openModal) {
                        if (openModal.id === 'settings-overlay') {
                            const stDlg = document.getElementById('settings-dialog');
                            if (stDlg && stDlg.classList.contains('searching')) {
                                exitSettingsSearch();
                                return true;
                            }
                            // Đang ở trong một mục Changelog/About hoặc What's New/More apps -> thoát lớp đó trước
                            if (window.__clSmartBack && window.__clSmartBack()) return true;
                            if (window.__guideSmartBack && window.__guideSmartBack()) return true;
                            if (stDlg && stDlg.classList.contains('st-m-detail')) {
                                if (window.__stLeaveDetail) { window.__stLeaveDetail(); return true; }
                                const mBack = document.getElementById('st-m-back');
                                if (mBack) mBack.click();
                                else if (typeof window.__stMobileReset === 'function') window.__stMobileReset();
                                return true;
                            }
                            const sClose = document.getElementById('settings-close-btn');
                            if (sClose) sClose.click();
                            else openModal.classList.remove('open');
                        } else if (openModal.id === 'more-info-modal') {
                            openModal.classList.remove('open');
                        } else if (openModal.tagName === 'DIALOG' && typeof openModal.close === 'function') {
                            openModal.close();
                        } else {
                            openModal.classList.remove('open');
                            if (openModal.style.display && openModal.style.display !== 'none') openModal.style.display = 'none';
                        }
                        return true;
                    }
                    if (document.body.classList.contains('m-more-open')) {
                        const topExtra = document.querySelector('.top-extra');
                        const pb = (topExtra && window.__pbRelease) ? window.__pbRelease(topExtra) : null;
                        const reduceMenu = document.documentElement.classList.contains('reduce-motion') || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
                        const finMore = () => {
                            document.body.classList.remove('m-more-open', 'm-more-closing');
                            if (topExtra) { topExtra.style.display = ''; topExtra.style.transform = ''; topExtra.style.opacity = ''; }
                            const lyricBtn = document.getElementById('lyric-btn');
                            if (lyricBtn) lyricBtn.style.pointerEvents = '';
                        };
                        if (topExtra && topExtra.animate && !reduceMenu) {
                            const sDir = pb && pb.dir ? pb.dir : 1;
                            const fromT = (pb && pb.transform) ? pb.transform : 'translateX(0) scale(1)';
                            const fromO = (pb && pb.opacity != null) ? parseFloat(pb.opacity) : 1;
                            topExtra.style.display = 'flex';
                            const a = topExtra.animate([{ transform: fromT, opacity: fromO }, { transform: 'translateX(' + (sDir * 44) + 'px) scale(.92)', opacity: 0 }], { duration: 170, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' });
                            a.onfinish = () => { finMore(); try { a.cancel(); } catch (e) {} };
                        } else finMore();
                        return true;
                    }
                    if (document.body.classList.contains('m-playlist-open')) {
                        const plMore = document.getElementById('m-pl-more-popup');
                        if (plMore && plMore.classList.contains('open')) {
                            const pb = window.__pbRelease ? window.__pbRelease(plMore) : null;
                            const reduceMenu = document.documentElement.classList.contains('reduce-motion') || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
                            const finPlMore = () => {
                                plMore.classList.remove('open');
                                plMore.style.display = '';
                                plMore.style.transform = '';
                                plMore.style.opacity = '';
                            };
                            if (plMore.animate && !reduceMenu) {
                                const sDir = pb && pb.dir ? pb.dir : 1;
                                const fromT = (pb && pb.transform) ? pb.transform : 'translateX(0) scale(1)';
                                const fromO = (pb && pb.opacity != null) ? parseFloat(pb.opacity) : 1;
                                plMore.style.display = 'flex';
                                const a = plMore.animate([{ transform: fromT, opacity: fromO }, { transform: 'translateX(' + (sDir * 44) + 'px) scale(.92)', opacity: 0 }], { duration: 170, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' });
                                a.onfinish = () => { finPlMore(); try { a.cancel(); } catch (e) {} };
                            } else finPlMore();
                            return true;
                        }
                        if (typeof window.__exitQueueSelect === 'function' && window.__exitQueueSelect()) return true;
                        document.body.classList.remove('m-playlist-open');
                        return true;
                    }
                    if (document.body.classList.contains('lyrics-open')) {
                        if (typeof window.__mLyricBackClose === 'function') {
                            window.__mLyricBackClose();
                            return true;
                        }
                        if (typeof closeLyrics === 'function') closeLyrics();
                        else if (typeof toggleLyrics === 'function') toggleLyrics();
                        const lo = document.getElementById('lyric-overlay') || (typeof lyricOverlay !== 'undefined' ? lyricOverlay : null);
                        const lb = document.getElementById('lyric-btn') || (typeof lyricBtn !== 'undefined' ? lyricBtn : null);
                        if (typeof isLyricVisible !== 'undefined') isLyricVisible = false;
                        document.body.classList.remove('lyrics-open', 'm-lyric-ui');
                        if (lo) {
                            lo.classList.remove('visible');
                            lo.style.opacity = '';
                            lo.style.visibility = '';
                            lo.style.display = '';
                            lo.style.pointerEvents = '';
                        }
                        if (lb) lb.classList.remove('active');
                        return true;
                    }
                    if (document.body.classList.contains('m-player-expanded')) {
                        (window.__mpMorph || (f => f()))(() => {
                            document.body.classList.remove('m-player-expanded');
                            if (currentIndex >= 0 && playlist[currentIndex]) document.body.classList.add('m-mini-visible');
                        });
                        return true;
                    }
                    if (typeof window.__closeMobilePlDetailIfOpen === 'function' && window.__closeMobilePlDetailIfOpen()) {
                        return true;
                    }
                    return false;
                } catch (e) { return false; }
            };
            window.__androidHandleBack = handleBackNavigation;

            // ===== Predictive Back: xem trước theo ngón tay vuốt (Android 14+: app nhận tiến trình từ OnBackAnimationCallback) =====
            // - Có lớp phủ (Settings, sheet, hộp thoại, playlist, lyric...): lớp trên cùng thu nhỏ + trượt + bo góc.
            // - Đang ở màn hình chính: TOÀN BỘ UI mờ dần và lùi ra sau; thả tay thì zoom-out + fade-out rồi hiện hộp thoại thoát;
            //   khi hộp thoại đóng (Ở lại / chạy nền) UI zoom-in + fade-in về như cũ.
            (function () {
                let els = [], root = false, dir = 1, timer = 0, cur = null, gotProg = false, autoT = 0;
                const saved = new Map();   // giá trị inline gốc của từng phần tử -> khôi phục chính xác (vd. settings-dialog có border-radius:0 inline)
                const z = (e) => { const v = parseFloat(getComputedStyle(e).zIndex); return Number.isFinite(v) ? v : 0; };
                const visible = (e) => { const st = getComputedStyle(e); return st.display !== 'none' && st.visibility !== 'hidden' && parseFloat(st.opacity || '1') > 0.05; };
                const rootEls = () => ['.app-container', '#m-empty'].map(q => document.querySelector(q)).filter(Boolean);
                const exitOv = document.getElementById('exit-confirm-overlay');
                const $id = (i) => document.getElementById(i);
                const hasOpen = (e) => !!e && (e.classList.contains('open') || e.classList.contains('show'));
                const mk = (el, kind, o) => Object.assign({ el, kind, scrim: null, origin: '', isOpen: null, extra: [] }, o || {});
                function target() {
                    if (document.body.classList.contains('screen-animating')) return null;
                    // Lớp chia sẻ mới (menu Chia sẻ, Recap / Thống kê bài hát, Lyric Card) nằm trên cùng
                    const smO = $id('sm-overlay');
                    if (smO && smO.querySelector('.sm-sheet')) return mk(smO.querySelector('.sm-sheet'), smO.classList.contains('pc') ? 'card' : 'sheet', { scrim: smO, isOpen: () => !!smO.isConnected && smO.classList.contains('show') });
                    const rcO = $id('rc-overlay');
                    if (rcO && rcO.querySelector('.rc-sheet')) return mk(rcO.querySelector('.rc-sheet'), 'card', { isOpen: () => !!rcO.isConnected });
                    const lcO = $id('lyric-card-modal');
                    if (lcO && lcO.classList.contains('show') && lcO.querySelector('.lc-dialog')) return mk(lcO.querySelector('.lc-dialog'), 'card', { isOpen: () => lcO.classList.contains('show') });
                    const md = window.__mdTopDialog && window.__mdTopDialog();
                    if (md) return mk((md.shadowRoot && md.shadowRoot.querySelector('.container')) || md, 'card');
                    const openMenu = Array.from(document.querySelectorAll('md-menu, .m3-dropdown, .ctxl')).filter(el => {
                        if (el.tagName === 'MD-MENU') return !!el.open && visible(el);
                        return visible(el);
                    }).sort((a, b) => z(b) - z(a))[0];
                    if (openMenu) {
                        const isM = openMenu.tagName === 'MD-MENU';
                        return mk(openMenu, 'menu', {
                            origin: openMenu.style.transformOrigin || '50% 0%',
                            isOpen: () => isM ? !!openMenu.open : visible(openMenu)
                        });
                    }
                    const fabMenu = $id('mp-fab-menu');
                    if (fabMenu && fabMenu.classList.contains('open') && fabMenu.querySelector('.mfm-items')) {
                        return mk(fabMenu.querySelector('.mfm-items'), 'menu', {
                            scrim: fabMenu.querySelector('.mfm-scrim'),
                            origin: '100% 100%',
                            isOpen: () => fabMenu.classList.contains('open')
                        });
                    }
                    const confirmOv = $id('confirm-overwrite-modal');
                    if (confirmOv && confirmOv.classList.contains('open')) return mk(confirmOv.firstElementChild || confirmOv, 'card', { isOpen: () => confirmOv.classList.contains('open') });
                    if (typeof window.__isMetadataEditorOpen === 'function' && window.__isMetadataEditorOpen()) {
                        const mf = $id('metadata-iframe');
                        if (mf) return mk(mf, 'page');
                    }
                    const ssClockMissing = $id('ss-clock-missing-dlg');
                    if (ssClockMissing && ssClockMissing.classList.contains('open')) return mk(ssClockMissing.querySelector('.ssd-card') || ssClockMissing, 'card', { isOpen: () => ssClockMissing.classList.contains('open') });
                    const ssClockAlarm = $id('ss-clock-alarm-screen');
                    if (ssClockAlarm && ssClockAlarm.classList.contains('open')) return mk(ssClockAlarm, 'page', { isOpen: () => ssClockAlarm.classList.contains('open') });
                    const ssAlarmMode = $id('ss-alarm-mode-dlg');
                    if (ssAlarmMode && ssAlarmMode.classList.contains('open')) return mk(ssAlarmMode.querySelector('.ssd-card') || ssAlarmMode, 'card', { isOpen: () => ssAlarmMode.classList.contains('open') });
                    const ssSoundConfirm = $id('ss-sound-confirm-dlg');
                    if (ssSoundConfirm && ssSoundConfirm.classList.contains('open')) return mk(ssSoundConfirm.querySelector('.ssd-card') || ssSoundConfirm, 'card', { isOpen: () => ssSoundConfirm.classList.contains('open') });
                    const ssSound = $id('ss-sound-dlg');
                    if (ssSound && ssSound.classList.contains('open')) return mk(ssSound.querySelector('.ssd-card') || ssSound, 'card', { isOpen: () => ssSound.classList.contains('open') });
                    const ssPl = $id('ss-pl-screen');
                    if (ssPl && ssPl.classList.contains('open')) return mk(ssPl, 'page', { isOpen: () => ssPl.classList.contains('open') });
                    const ssRoot = $id('ss-root');
                    if (ssRoot && ssRoot.classList.contains('open')) return mk(ssRoot.querySelector('#ss-box') || ssRoot, 'sheet', { scrim: ssRoot.querySelector('.ss-scrim'), isOpen: () => ssRoot.classList.contains('open') });
                    const mhAi = $id('mh-ai-scrim');
                    if (mhAi && mhAi.classList.contains('open')) return mk(mhAi.querySelector('#mh-ai-box') || mhAi, 'sheet', { scrim: mhAi, isOpen: () => mhAi.classList.contains('open') });
                    const cdSheet = $id('cd-sheet');
                    if (cdSheet && cdSheet.classList.contains('open')) return mk(cdSheet.querySelector('.cd-box') || cdSheet, 'sheet', { scrim: cdSheet.querySelector('.cd-scrim'), isOpen: () => cdSheet.classList.contains('open') });
                    const sh = $id('st-sheet');
                    if (hasOpen(sh)) return mk(sh.querySelector('.st-sheet-box'), 'sheet', { isOpen: () => hasOpen(sh) });
                    const ov = Array.from(document.querySelectorAll('.cl-overlay.open, dialog[open]')).filter(visible).sort((a, b) => z(b) - z(a))[0];
                    if (ov && ov.id === 'settings-overlay') {
                        const dlg = $id('settings-dialog');
                        const inAbout = !!document.querySelector('.st-pane.st-pane-about.active');
                        const sub = inAbout && ((dlg.classList.contains('st-embed-detail')) || (typeof clPage !== 'undefined' && clPage !== 'about'));
                        const isOpen = () => ov.classList.contains('open');
                        if (dlg.classList.contains('searching')) return mk(document.querySelector('.st-body') || dlg, 'inner', { isOpen: () => dlg.classList.contains('searching') });
                        const wasEmbedDetail = dlg.classList.contains('st-embed-detail');
                        if (sub) return mk(document.querySelector('.st-pane-about .cl-iframe-wrap') || dlg, 'inner', { isOpen: () => wasEmbedDetail ? dlg.classList.contains('st-embed-detail') : (typeof clPage !== 'undefined' && clPage !== 'about') });
                        if (dlg.classList.contains('st-m-detail')) {
                            const pane = document.querySelector('.st-pane.active');
                            if (pane) return mk(pane, 'detail', { peek: dlg, extra: [$id('st-m-list'), $id('st-m-bigtitle')].filter(Boolean) });
                        }
                        // Settings dạng điện thoại: cả màn hình trượt ra theo hướng tay
                        if (document.documentElement.classList.contains('st-mui')) return mk(dlg, 'slide', { isOpen });
                        return mk(dlg, 'center', { isOpen });
                    }
                    if (ov) return mk(ov.tagName === 'DIALOG' ? ov : (ov.firstElementChild || ov), 'page', { isOpen: () => ov.tagName === 'DIALOG' ? ov.open : ov.classList.contains('open') });
                    const b = document.body.classList;
                    if (b.contains('m-more-open')) return mk(document.querySelector('.top-extra'), 'menu', { origin: '100% 0%', isOpen: () => b.contains('m-more-open') });
                    const plMore = $id('m-pl-more-popup');
                    if (b.contains('m-playlist-open') && plMore && plMore.classList.contains('open')) {
                        return mk(plMore, 'menu', { origin: '50% 100%', isOpen: () => plMore.classList.contains('open') });
                    }
                    if (b.contains('m-playlist-open')) return mk(document.querySelector('.playlist-card'), 'page', { isOpen: () => b.contains('m-playlist-open') });
                    if (b.contains('lyrics-open')) return mk($id('lyric-overlay'), 'page', { isOpen: () => b.contains('lyrics-open') });
                    const mhPage = $id('mh-page-overlay');
                    if (mhPage && mhPage.classList.contains('open') && !b.contains('m-player-expanded')) {
                        return mk(mhPage, 'page', { isOpen: () => mhPage.classList.contains('open') });
                    }
                    if (!b.contains('m-player-expanded') && !b.contains('m-playlist-open') && !b.contains('lyrics-open')) {
                        const pldT = window.__getMobilePlDetailPbTarget && window.__getMobilePlDetailPbTarget();
                        if (pldT && pldT.el) {
                            if (pldT.onPrepare) pldT.onPrepare();
                            return mk(pldT.el, 'detail', { peekBlur: true, extra: pldT.extra || [], onEnd: pldT.onEnd, isOpen: pldT.isOpen });
                        }
                        const fldT = window.__getMobileFoldersPbTarget && window.__getMobileFoldersPbTarget();
                        if (fldT && fldT.el) {
                            const fldExtra = fldT.onPrepare ? fldT.onPrepare() : [];
                            return mk(fldT.el, 'sheet', { origin: '50% 100%', peekBlur: true, extra: fldExtra || [], onEnd: fldT.onEnd, isOpen: fldT.isOpen });
                        }
                    }
                    return null;
                }
                function begin(e, origin, keepOrigin) {
                    if (!e) return;
                    if (!saved.has(e)) saved.set(e, { t: e.style.transform, tr: e.style.transition, br: e.style.borderRadius, o: e.style.opacity, f: e.style.filter, wc: e.style.willChange, to: (keepOrigin && origin) ? origin : e.style.transformOrigin });
                    e.style.transition = 'none'; e.style.willChange = 'transform, opacity, filter';
                    if (origin) e.style.transformOrigin = origin;
                }
                // Khi bỏ pb-peek, rule "animation: none" của pane đang hiện biến mất -> animation mở của pane chạy lại. Giữ "animation: none" cho pane đó (pb-keep) cho tới khi nó không còn active.
                window.__pbKeepPane = function (dlg) {
                    if (!dlg || !dlg.querySelectorAll) return;
                    dlg.querySelectorAll('.st-pane.active').forEach(p => {
                        p.classList.add('pb-keep');
                        if (!p.__pbKeepObs) {
                            p.__pbKeepObs = new MutationObserver(() => { if (!p.classList.contains('active')) { p.classList.remove('pb-keep'); p.__pbKeepObs.disconnect(); p.__pbKeepObs = null; } });
                            p.__pbKeepObs.observe(p, { attributes: true, attributeFilter: ['class'] });
                        }
                    });
                };
                function restoreSilent() {
                    clearTimeout(timer);
                    saved.forEach((v, e) => { e.style.transform = v.t; e.style.transition = v.tr; e.style.borderRadius = v.br; e.style.opacity = v.o; e.style.filter = v.f; e.style.willChange = v.wc; e.style.transformOrigin = v.to; });
                    saved.clear();
                    if (cur && cur.peek) { window.__pbKeepPane(cur.peek); cur.peek.classList.remove('pb-peek'); }
                    if (cur && cur.onEnd) { try { cur.onEnd(); } catch (e) {} }
                    els = []; root = false; cur = null;
                }
                function reset(animated) {
                    const list = Array.from(new Set([...saved.keys(), ...els]));
                    if (!list.length) { els = []; root = false; cur = null; return; }
                    clearTimeout(timer);
                    list.forEach(e => {
                        const v = saved.get(e) || { t: '', o: '', f: '', br: '' };
                        e.style.transition = animated ? 'transform .3s cubic-bezier(.2,0,0,1), opacity .3s, filter .3s, border-radius .25s' : 'none';
                        e.style.transform = v.t; e.style.opacity = v.o; e.style.filter = v.f; e.style.borderRadius = v.br;
                    });
                    timer = setTimeout(restoreSilent, animated ? 360 : 0);
                }
                // Chờ lớp mục tiêu đóng thật rồi mới thả style inline để animation đóng của CSS chạy tiếp từ trạng thái hiện tại
                function whenClosed(c, ms) {
                    const t0 = performance.now();
                    (function chk() {
                        if (cur !== c) return;
                        if (!c.isOpen || !c.isOpen()) { restoreSilent(); return; }
                        if (performance.now() - t0 > (ms || 260)) { reset(true); return; }
                        requestAnimationFrame(chk);
                    })();
                }
                window.__pbStart = function (edge) {
                    clearTimeout(autoT); gotProg = false;
                    restoreSilent();
                    dir = edge === 1 ? -1 : 1;
                    const t = target();
                    if (t && t.el) {
                        cur = t; els = [t.el]; root = false;
                        begin(t.el, t.origin || (t.kind === 'sheet' ? '50% 100%' : (t.kind === 'center' || t.kind === 'card' || t.kind === 'menu' ? '50% 50%' : '')), t.kind === 'center');
                        if (t.scrim) begin(t.scrim);
                        t.extra.forEach(x => begin(x));
                        if (t.peek) { t.peek.classList.add('pb-peek'); t.extra.forEach(x => { x.style.opacity = '0'; x.style.transform = 'scale(.94)'; }); }
                        if (t.peekBlur) { t.extra.forEach(x => { x.style.opacity = '0'; x.style.transform = 'scale(.92)'; x.style.filter = 'blur(5px)'; }); }
                    } else { cur = { kind: 'root', el: null, extra: [] }; els = rootEls(); root = true; els.forEach(e => begin(e)); }
                    // Một số ROM (vd. HyperOS) chỉ gửi start/invoked, không gửi tiến trình vuốt: tự chạy hiệu ứng xem trước cố định
                    autoT = setTimeout(() => {
                        if (gotProg || !cur || !els.length) return;
                        const tr = 'transform .25s cubic-bezier(.2,0,0,1), opacity .25s, filter .25s, border-radius .25s';
                        els.concat(cur.scrim ? [cur.scrim] : []).forEach(e => { e.style.transition = tr; });
                        window.__pbProgress(0.6, true);
                    }, 90);
                };
                window.__pbProgress = function (p, auto) {
                    if (!auto) {
                        if (!gotProg && cur && els.length) els.concat(cur.scrim ? [cur.scrim] : []).forEach(e => { e.style.transition = 'none'; });   // tiến trình thật tới sau hiệu ứng tự chạy -> bám ngón tay, không trễ
                        gotProg = true;
                    }
                    window.__pbProgN = (window.__pbProgN || 0) + 1;
                    if (!cur || !els.length) return;
                    const k = Math.min(1, Math.max(0, p)), e0 = els[0];
                    switch (cur.kind) {
                        case 'root': {
                            const t = 'scale(' + (1 - 0.08 * k).toFixed(3) + ')', o = (1 - 0.45 * k).toFixed(3), f = 'blur(' + (k * 5).toFixed(1) + 'px)';
                            els.forEach(e => { e.style.transform = t; e.style.opacity = o; e.style.filter = f; });
                            break;
                        }
                        case 'sheet':   // đáy vẫn chạm cạnh dưới màn hình, chỉ thu nhỏ theo trục đáy
                            e0.style.transform = 'scale(' + (1 - 0.1 * k).toFixed(3) + ')';
                            if (cur.scrim) cur.scrim.style.opacity = (1 - 0.6 * k).toFixed(3);
                            if (cur.peekBlur) {
                                e0.style.opacity = (1 - 0.25 * k).toFixed(3);
                                cur.extra.forEach(x => {
                                    x.style.opacity = k.toFixed(3);
                                    x.style.transform = 'scale(' + (0.92 + 0.08 * k).toFixed(3) + ')';
                                    x.style.filter = 'blur(' + ((1 - k) * 5).toFixed(1) + 'px)';
                                });
                            }
                            break;
                        case 'card':
                            e0.style.transform = 'scale(' + (1 - 0.12 * k).toFixed(3) + ')'; e0.style.opacity = (1 - 0.3 * k).toFixed(3);
                            break;
                        case 'menu':
                            e0.style.transform = 'translateX(' + (dir * k * 36).toFixed(1) + 'px) scale(' + (1 - 0.12 * k).toFixed(3) + ')';
                            e0.style.opacity = (1 - 0.45 * k).toFixed(3);
                            if (cur.scrim) cur.scrim.style.opacity = (1 - 0.6 * k).toFixed(3);
                            break;
                        case 'slide':   // cả màn hình dịch + thu nhỏ nhẹ theo hướng tay, góc bo dần
                            e0.style.transform = 'translateX(' + (dir * k * 56).toFixed(1) + 'px) scale(' + (1 - 0.1 * k).toFixed(3) + ')'; e0.style.borderRadius = Math.round(k * 28) + 'px'; e0.style.opacity = (1 - 0.2 * k).toFixed(3);
                            break;
                        case 'center':  // thu nhỏ về giữa, góc bo dần
                            e0.style.transform = 'scale(' + (1 - 0.14 * k).toFixed(3) + ')'; e0.style.borderRadius = Math.round(k * 32) + 'px'; e0.style.opacity = (1 - 0.25 * k).toFixed(3);
                            break;
                        case 'detail':  // trang chi tiết trượt ra, trang chính hiện dần phía sau
                            if (cur.peekBlur) {
                                e0.style.transform = 'translateX(' + (dir * k * 84).toFixed(1) + 'px) scale(' + (1 - 0.12 * k).toFixed(3) + ')';
                                e0.style.opacity = (1 - 0.35 * k).toFixed(3);
                                cur.extra.forEach(x => {
                                    x.style.opacity = k.toFixed(3);
                                    x.style.transform = 'scale(' + (0.92 + 0.08 * k).toFixed(3) + ')';
                                    x.style.filter = 'blur(' + ((1 - k) * 5).toFixed(1) + 'px)';
                                });
                            } else {
                                e0.style.transform = 'translateX(' + (dir * k * 56).toFixed(1) + 'px) scale(' + (1 - 0.14 * k).toFixed(3) + ')'; e0.style.borderRadius = Math.round(k * 28) + 'px';
                                e0.style.opacity = (1 - 0.25 * k).toFixed(3);
                                cur.extra.forEach(x => { x.style.opacity = k.toFixed(3); x.style.transform = 'scale(' + (0.94 + 0.06 * k).toFixed(3) + ')'; });
                            }
                            break;
                        case 'inner':
                            e0.style.transform = 'translateX(' + (dir * k * 32).toFixed(1) + 'px) scale(' + (1 - 0.06 * k).toFixed(3) + ')'; e0.style.opacity = (1 - 0.3 * k).toFixed(3);
                            break;
                        default: {
                            const t = 'translateX(' + (dir * k * 24).toFixed(1) + 'px) scale(' + (1 - 0.1 * k).toFixed(3) + ')', r = Math.round(k * 28) + 'px';
                            els.forEach(e => { e.style.transform = t; e.style.borderRadius = r; });
                        }
                    }
                };
                window.__pbCancel = function () { clearTimeout(autoT); reset(true); };
                // TẠM THỜI: chẩn đoán cho Java (toast)
                window.__pbDebugInfo = function () {
                    try { const n = window.__pbProgN || 0; window.__pbProgN = 0; const e0 = els[0]; return 'js#' + n + '/' + (cur ? cur.kind : 'nocur') + '|' + els.length + '|' + (e0 ? ((e0.id || e0.className || e0.tagName) + '').slice(0, 24) + '|' + e0.style.transform + '|' + (document.body.className.match(/screen-animating/) ? 'ANIM' : '-') : 'noel'); } catch (e) { return 'ERR ' + e.message; }
                };
                function restoreRoot() { document.body.classList.remove('pb-receded'); reset(true); }
                // Trang chi tiết Settings lấy trạng thái hiện tại để tự chạy tiếp animation thoát rồi trả phần tử về nguyên trạng
                window.__pbRelease = function (el) {
                    if (!cur) return null;
                    let from = null;
                    try { if (el) { const cs = getComputedStyle(el); from = { transform: cs.transform === 'none' ? '' : cs.transform, opacity: cs.opacity, borderRadius: cs.borderRadius, dir: dir }; } } catch (e) {}
                    restoreSilent();
                    return from;
                };
                window.__pbCommit = function () {
                    clearTimeout(autoT);
                    if (!cur) return;
                    clearTimeout(timer);
                    const c = cur;
                    if (c.kind === 'root') {
                        // Toàn bộ UI zoom-out + fade-out; hộp thoại thoát hiện ra từ phía Java ngay sau đó
                        els.forEach(e => {
                            e.style.transition = 'transform .28s cubic-bezier(.3,0,.8,.15), opacity .28s, filter .28s';
                            e.style.transform = 'scale(.8)'; e.style.opacity = '0'; e.style.filter = 'blur(8px)';
                        });
                        document.body.classList.add('pb-receded');
                        // Back được xử lý theo cách khác (menu, banner...) và không hiện hộp thoại -> trả UI về
                        timer = setTimeout(() => { if (!exitOv || !exitOv.classList.contains('open')) restoreRoot(); }, 700);
                    } else if (c.kind === 'sheet') {
                        // Bottom sheet: trượt xuống khỏi màn hình (thay vì biến mất), nền tối mờ dần
                        c.el.style.transition = 'transform .3s cubic-bezier(.3,0,.8,.15)';
                        c.el.style.transform = 'translateY(100%)';
                        if (c.scrim) { c.scrim.style.transition = 'opacity .3s ease'; c.scrim.style.opacity = '0'; }
                        timer = setTimeout(() => {
                            if (cur !== c) return;
                            if (c.isOpen && c.isOpen()) reset(true);          // back không đóng sheet này -> trả về
                            else timer = setTimeout(() => { if (cur === c) restoreSilent(); }, 420);
                        }, 140);
                    } else if (c.kind === 'slide') {
                        // Trượt hẳn ra khỏi màn hình theo hướng tay rồi mới đóng
                        c.el.style.transition = 'transform .3s cubic-bezier(.3,0,.8,.15), opacity .3s ease, border-radius .3s';
                        c.el.style.transform = 'translateX(' + (dir * 105) + '%)'; c.el.style.opacity = '0.6'; c.el.style.borderRadius = '28px';
                        timer = setTimeout(() => {
                            if (cur !== c) return;
                            if (c.isOpen && c.isOpen()) reset(true);
                            else timer = setTimeout(() => { if (cur === c) restoreSilent(); }, 420);
                        }, 140);
                    } else if (c.kind === 'center' || (c.isOpen && c.kind !== 'detail')) {
                        whenClosed(c, 320);
                    } else if (c.kind === 'detail') {
                        // __stLeaveDetail() gọi __pbRelease để lấy trạng thái hiện tại; nếu không ai gọi thì trả về sau 400ms
                        timer = setTimeout(() => { if (cur === c) reset(true); }, 400);
                    } else {
                        const keep = c;
                        timer = setTimeout(() => { if (cur === keep) reset(true); }, 140);
                    }
                };
                // Thoát có animation: UI zoom-out + fade-out, cả cửa sổ mờ dần về nền tối rồi mới gọi lệnh thoát (cb).
                // restore = true (chạy nền): sau đó trả UI về nguyên trạng để lúc mở lại app không bị trống.
                window.__pbExitAnim = function (cb, restore) {
                    window.__pbExiting = true;
                    clearTimeout(timer);
                    if (!els.length) els = rootEls();
                    els.forEach(e => {
                        e.style.willChange = 'transform, opacity, filter';
                        e.style.transition = 'transform .3s cubic-bezier(.3,0,.8,.15), opacity .3s, filter .3s';
                        e.style.transform = 'scale(.8)'; e.style.opacity = '0'; e.style.filter = 'blur(8px)';
                    });
                    document.body.classList.add('pb-receded');
                    const h = document.documentElement;
                    h.style.transition = 'opacity .3s ease-out'; h.style.opacity = '0';
                    setTimeout(() => { try { cb(); } catch (e) {} }, 300);
                    if (restore) setTimeout(() => {
                        h.style.transition = 'none'; h.style.opacity = '';
                        window.__pbExiting = false;
                        els.forEach(e => { e.style.transition = 'none'; e.style.transform = ''; e.style.opacity = ''; e.style.filter = ''; });
                        document.body.classList.remove('pb-receded'); restoreSilent();
                    }, 900);
                };
                // Hộp thoại thoát đóng (Ở lại / Chạy nền / bấm ra ngoài) -> UI zoom-in + fade-in
                if (exitOv) new MutationObserver(() => {
                    if (!window.__pbExiting && !exitOv.classList.contains('open') && document.body.classList.contains('pb-receded')) {
                        clearTimeout(timer);
                        if (!els.length) els = rootEls();
                        els.forEach(e => { e.style.transform = 'scale(.8)'; e.style.opacity = '0'; e.style.filter = 'blur(8px)'; e.style.transition = 'none'; });
                        requestAnimationFrame(() => requestAnimationFrame(restoreRoot));
                    }
                }).observe(exitOv, { attributes: true, attributeFilter: ['class'] });
            })();
            try {
                if (!window.__androidPopstateBound) {
                    window.__androidPopstateBound = true;
                    history.pushState({ mpBackGuard: 1 }, '');
                    window.addEventListener('popstate', () => {
                        const handled = handleBackNavigation();
                        if (!handled && AB && AB.__nativeBackFallback) {
                            AB.__nativeBackFallback();
                        } else {
                            try { history.pushState({ mpBackGuard: 1 }, ''); } catch (e) {}
                        }
                    });
                }
            } catch (e) {}
            let triggerAndroidUpdateCheck = null;
            window.__showExitConfirmDialog = function () {
                try {
                    const ov = document.getElementById('exit-confirm-overlay');
                    if (!ov) {
                        if (AB && AB.exitBackground) AB.exitBackground();
                        return;
                    }
                    const isEn = /^en/i.test(localStorage.getItem('settings_language') || '');
                    const tEl = document.getElementById('exit-confirm-title');
                    const bgEl = document.getElementById('exit-bg-label');
                    const fullEl = document.getElementById('exit-full-label');
                    const stayEl = document.getElementById('exit-stay-label');
                    if (tEl) tEl.textContent = window.__phrase('Bạn muốn thoát?', 'Do you want to exit?');
                    if (bgEl) bgEl.textContent = window.__phrase('Chạy dưới nền', 'Run in background');
                    if (fullEl) fullEl.textContent = window.__phrase('Thoát hẳn', 'Exit completely');
                    if (stayEl) stayEl.textContent = window.__phrase('Ở lại', 'Stay');
                    ov.classList.add('open');
                } catch (e) {}
            };
            (function () {
                const ov = document.getElementById('exit-confirm-overlay');
                if (!ov) return;
                const hideExitDialog = () => ov.classList.remove('open');
                const bgBtn = document.getElementById('exit-bg-btn');
                const fullBtn = document.getElementById('exit-full-btn');
                const stayBtn = document.getElementById('exit-stay-btn');
                const anim = (fn, restore) => { if (window.__pbExitAnim) window.__pbExitAnim(fn, restore); else fn(); };
                if (bgBtn) bgBtn.addEventListener('click', () => {
                    hideExitDialog();
                    anim(() => {
                        try {
                            if (window.AndroidBridge && window.AndroidBridge.exitBackground) window.AndroidBridge.exitBackground();
                            else if (AB && AB.exitBackground) AB.exitBackground();
                        } catch (e) {}
                    }, true);
                });
                if (fullBtn) fullBtn.addEventListener('click', () => {
                    hideExitDialog();
                    anim(() => {
                        try {
                            if (window.AndroidBridge && window.AndroidBridge.exitAppCompletely) window.AndroidBridge.exitAppCompletely();
                            else if (AB && AB.exitAppCompletely) AB.exitAppCompletely();
                        } catch (e) {}
                    }, false);
                });
                if (stayBtn) stayBtn.addEventListener('click', hideExitDialog);
                ov.addEventListener('click', (e) => { if (e.target === ov) hideExitDialog(); });
            })();
            window.__androidPing = function () {
                try {
                    const lang = localStorage.getItem('settings_language') || 'vi';
                    if (typeof window.__syncSettingsToNative === 'function') window.__syncSettingsToNative(lang);
                    else {
                        if (AB && AB.setAppLanguage) AB.setAppLanguage(lang);
                        if (AB && AB.setLanguage) AB.setLanguage(lang);
                    }
                    if (AB && AB.pongReady) AB.pongReady();
                    // Mỗi lần app ping trang (mở app, quay lại từ nền) thì kiểm tra bản cập nhật luôn; giãn tối thiểu 30 giây để khỏi chạm giới hạn API của GitHub
                    const now = Date.now();
                    if (typeof triggerAndroidUpdateCheck === 'function') {
                        if (now - (window.__lastUpdCheckAt || 0) > 30000) { window.__lastUpdCheckAt = now; triggerAndroidUpdateCheck(); }
                    } else {
                        window.__pendingUpdCheck = true;   // hàm kiểm tra chưa nạp xong: sẽ chạy ngay khi sẵn sàng
                    }
                    if (typeof window.__reverifyLibraryMetadata === 'function') window.__reverifyLibraryMetadata('resume');
                } catch (e) {}
            };
            try {
                const syncNativeLang = (overrideLang) => {
                    try {
                        const lang = overrideLang || localStorage.getItem('settings_language') || 'vi';
                        if (AB && AB.setAppLanguage) AB.setAppLanguage(lang);
                        if (AB && AB.setLanguage) AB.setLanguage(lang);
                    } catch (e) {}
                };
                window.__syncNativeLang = syncNativeLang;
                const langSel = document.getElementById('setting-language');
                if (langSel) langSel.addEventListener('change', () => {
                    const v = langSel.value || localStorage.getItem('settings_language') || 'vi';
                    if (typeof window.__syncSettingsToNative === 'function') window.__syncSettingsToNative(v);
                    else syncNativeLang(v);
                });
                window.addEventListener('storage', (ev) => {
                    if (ev && ev.key === 'settings_language') {
                        if (typeof window.__syncSettingsToNative === 'function') window.__syncSettingsToNative(ev.newValue || undefined);
                        else syncNativeLang(ev.newValue || undefined);
                    }
                });
                syncNativeLang();
                if (AB && AB.pongReady) AB.pongReady();
            } catch (e) {}

            // --- HIỂN THỊ THÔNG BÁO MÃ LỖI KHI APP VỪA TỰ HỦY / BỊ ĐÓNG ĐỘT NGỘT Ở NỀN (CHỈ ANDROID) ---
            (function checkLastAndroidCrash() {
                if (!AB || typeof AB.consumeLastCrashInfo !== 'function') return;
                setTimeout(() => {
                    try {
                        const raw = AB.consumeLastCrashInfo();
                        if (!raw) return;
                        const info = JSON.parse(raw);
                        if (!info || !info.code) return;
                        if (info.code === 'BG_TASK_REMOVED' || info.code === 'BG_SYS_USER_STOPPED') return;

                        // Khôi phục lại accent color gốc (bỏ màu động còn sót nếu có)
                        try {
                            if (typeof setDynamicAccent === 'function') setDynamicAccent(null);
                            else if (typeof applyAccentColor === 'function') applyAccentColor();
                        } catch (e) {}

                        const isEn = /^en/i.test(localStorage.getItem('settings_language') || '');
                        const code = String(info.code || 'UNKNOWN');
                        const reason = String(info.reason || '').trim();
                        const ts = Number(info.ts) || 0;
                        const timeText = ts ? new Date(ts).toLocaleString(isEn ? 'en-US' : 'vi-VN') : '';

                        const EXPLAIN = {
                            BG_WEBVIEW_RENDER_CRASH: [
                                'Tiến trình hiển thị (WebView) gặp lỗi và bị sập khi ứng dụng đang chạy ở nền. Ứng dụng đã tự dọn widget, khôi phục màu chủ đạo và tải lại sạch sẽ.',
                                'The WebView rendering process crashed while running in the background. Widgets and accent colors were reset and the app reloaded cleanly.'
                            ],
                            BG_WEBVIEW_RENDER_OOM: [
                                'Hệ thống Android đã thu hồi tiến trình WebView do thiếu RAM khi ứng dụng ở nền. Ứng dụng đã tự dọn sạch và khởi động lại từ đầu.',
                                'Android reclaimed the WebView process due to low memory while in the background. The app cleaned up and reloaded fresh.'
                            ],
                            FG_WEBVIEW_RENDER_CRASH: [
                                'Tiến trình hiển thị (WebView) vừa bị sập đột ngột. Ứng dụng đã tự khôi phục giao diện và đặt lại widget.',
                                'The WebView rendering process crashed unexpectedly. The app restored the interface and reset widgets.'
                            ],
                            FG_WEBVIEW_RENDER_OOM: [
                                'Thiết bị cạn RAM khiến hệ thống đóng tiến trình hiển thị (WebView). Ứng dụng đã tự tải lại.',
                                'The device ran low on memory and closed the WebView renderer. The app reloaded automatically.'
                            ],
                            BG_LOW_MEMORY_KILL: [
                                'Hệ thống báo thiếu RAM nghiêm trọng (TRIM_MEMORY_COMPLETE) khi ứng dụng đang chạy ở nền nên ứng dụng đã chủ động tự dọn widget, khôi phục màu và thoát sạch.',
                                'The system reported critical low memory (TRIM_MEMORY_COMPLETE) in the background, so the app safely reset widgets, restored accent color, and exited.'
                            ],
                            BG_TASK_REMOVED: [
                                'Tác vụ ứng dụng đã bị đóng hoặc gạt khỏi đa nhiệm trong khi đang chạy ở nền. Toàn bộ widget và màu chủ đạo đã được đặt lại.',
                                'The app task was closed or removed from recents while running in the background. Widgets and accent color were reset.'
                            ],
                            APP_UNCAUGHT_EXCEPTION: [
                                'Ứng dụng gặp ngoại lệ không xử lý được ở tầng Android native và phải khởi động lại.',
                                'The app encountered an unhandled native Android exception and had to restart.'
                            ],
                            BG_STALE_WATCHDOG: [
                                'Ứng dụng ngừng phản hồi hoặc bị hệ thống dừng đột ngột khi đang phát nhạc ở nền.',
                                'The app stopped responding or was unexpectedly terminated by the system while playing in the background.'
                            ],
                            BG_SYS_LOW_MEMORY: [
                                'Hệ thống Android (Low Memory Killer) đã đóng tiến trình ứng dụng ở nền để giải phóng RAM.',
                                'Android Low Memory Killer terminated the app process in the background to free up RAM.'
                            ],
                            BG_SYS_FREEZER: [
                                'Hệ thống đã đóng băng và dừng ứng dụng khi chạy nền để tiết kiệm pin. Bạn nên tắt tối ưu hóa pin cho Media Player trong Cài đặt.',
                                'The system froze and stopped the app in the background to save battery. Consider disabling battery optimization for Media Player in Settings.'
                            ],
                            BG_SYS_ANR: [
                                'Ứng dụng bị hệ thống dừng do không phản hồi (ANR).',
                                'The system stopped the app because it became unresponsive (ANR).'
                            ],
                            BG_SYS_CRASH: [
                                'Tiến trình ứng dụng vừa gặp sự cố sập hệ thống (Crash).',
                                'The app process previously terminated due to a crash.'
                            ],
                            BG_SYS_EXCESSIVE_RESOURCE: [
                                'Hệ thống đã dừng ứng dụng ở nền do sử dụng nhiều tài nguyên (CPU/Pin).',
                                'The system stopped the app in the background due to excessive resource usage.'
                            ],
                            BG_SYS_USER_STOPPED: [
                                'Ứng dụng đã bị buộc dừng từ hệ thống trước đó.',
                                'The app was previously force-stopped by the system.'
                            ],
                            BG_SYS_SIGNALED: [
                                'Tiến trình ứng dụng bị hệ thống ngắt đột ngột (SIGKILL).',
                                'The app process was abruptly terminated by the system (SIGKILL).'
                            ]
                        };
                        const pair = EXPLAIN[code] || [
                            'Ứng dụng vừa bị đóng đột ngột ở nền và đã tự động dọn dẹp widget, khôi phục màu chủ đạo để khởi động lại sạch sẽ.',
                            'The app was unexpectedly closed in the background and automatically reset widgets and accent colors for a clean restart.'
                        ];
                        const descText = window.__phrase(pair[0], pair[1]);

                        const ov = document.createElement('div');
                        ov.id = 'android-crash-overlay';
                        ov.className = 'cl-overlay open';
                        ov.style.cssText = 'z-index: 9600; padding: 16px;';

                        const box = document.createElement('div');
                        box.className = 'cl-dialog';
                        box.style.cssText = 'max-width: 420px; width: 100%; height: auto; max-height: 85vh; border-radius: 28px; overflow: hidden; background: var(--md-sys-color-surface); color: var(--md-sys-color-on-surface); display: flex; flex-direction: column;';

                        const body = document.createElement('div');
                        body.style.cssText = 'padding: 24px 22px 18px; display: flex; flex-direction: column; gap: 14px; overflow-y: auto;';

                        const head = document.createElement('div');
                        head.style.cssText = 'display: flex; align-items: center; gap: 14px;';
                        head.innerHTML = '<div style="width:48px;height:48px;border-radius:16px;background:color-mix(in srgb, var(--md-sys-color-error, #F2B8B5) 22%, transparent);color:var(--md-sys-color-error, #F2B8B5);display:grid;place-items:center;flex-shrink:0;"><span class="material-symbols-rounded" style="font-size:26px;">warning</span></div>';
                        const hTx = document.createElement('div');
                        hTx.style.cssText = 'display:flex;flex-direction:column;gap:2px;min-width:0;';
                        const hTitle = document.createElement('h3');
                        hTitle.style.cssText = 'margin:0;font-size:18px;font-weight:800;line-height:1.25;';
                        hTitle.textContent = window.__phrase('Ứng dụng vừa bị đóng đột ngột', 'App recovered from an unexpected stop');
                        const hSub = document.createElement('div');
                        hSub.style.cssText = 'font-size:12px;opacity:.68;';
                        hSub.textContent = timeText || (window.__phrase('Phiên chạy trước', 'Previous session'));
                        hTx.appendChild(hTitle);
                        hTx.appendChild(hSub);
                        head.appendChild(hTx);

                        const pDesc = document.createElement('p');
                        pDesc.style.cssText = 'margin:0;font-size:14px;line-height:1.5;opacity:.9;';
                        pDesc.textContent = descText;

                        const detailCard = document.createElement('div');
                        detailCard.style.cssText = 'padding:12px 14px;border-radius:16px;background:color-mix(in srgb, var(--md-sys-color-surface-variant) 55%, var(--md-sys-color-surface));font-family:monospace;font-size:12px;line-height:1.5;word-break:break-word;display:flex;flex-direction:column;gap:4px;';
                        const codeLine = document.createElement('div');
                        codeLine.style.fontWeight = '700';
                        codeLine.textContent = (window.__phrase('Mã lỗi: ', 'Error code: ')) + code;
                        detailCard.appendChild(codeLine);
                        if (reason) {
                            const rLine = document.createElement('div');
                            rLine.style.opacity = '0.82';
                            rLine.textContent = (window.__phrase('Chi tiết: ', 'Details: ')) + reason;
                            detailCard.appendChild(rLine);
                        }

                        const foot = document.createElement('div');
                        foot.style.cssText = 'display:flex;justify-content:flex-end;gap:10px;padding:12px 20px 18px;';

                        const copyBtn = document.createElement('button');
                        copyBtn.type = 'button';
                        copyBtn.className = 'btn-m3';
                        copyBtn.style.cssText = 'width:auto;height:42px;padding:0 16px;border-radius:999px;background:var(--md-sys-color-surface-variant);color:var(--md-sys-color-on-surface);font-weight:700;display:inline-flex;align-items:center;gap:6px;';
                        copyBtn.innerHTML = '<span class="material-symbols-rounded" style="font-size:18px;">content_copy</span><span>' + (window.__phrase('Sao chép', 'Copy')) + '</span>';
                        copyBtn.addEventListener('click', () => {
                            const payload = `Code: ${code}${timeText ? '\nTime: ' + timeText : ''}${reason ? '\nDetails: ' + reason : ''}`;
                            try { navigator.clipboard.writeText(payload); } catch (e) {}
                            if (typeof showToast === 'function') showToast(window.__phrase('Đã sao chép mã lỗi', 'Copied error code'), 'content_copy', 2200);
                        });

                        const okBtn = document.createElement('button');
                        okBtn.type = 'button';
                        okBtn.className = 'btn-m3';
                        okBtn.style.cssText = 'width:auto;height:42px;padding:0 22px;border-radius:999px;background:var(--md-sys-color-primary);color:var(--md-sys-color-on-primary);font-weight:700;';
                        okBtn.textContent = window.__phrase('Đã hiểu', 'Got it');
                        const closeOv = () => { ov.classList.remove('open'); setTimeout(() => ov.remove(), 220); };
                        okBtn.addEventListener('click', closeOv);
                        ov.addEventListener('click', (ev) => { if (ev.target === ov) closeOv(); });

                        foot.appendChild(copyBtn);
                        foot.appendChild(okBtn);
                        body.appendChild(head);
                        body.appendChild(pDesc);
                        body.appendChild(detailCard);
                        box.appendChild(body);
                        box.appendChild(foot);
                        ov.appendChild(box);
                        document.body.appendChild(ov);
                    } catch (e) {}
                }, 700);
            })();
            window.__onAndroidLeaveApp = function () {
                try {
                    const tr = playlist[currentIndex];
                    if (tr && tr.isVideo && !audio.paused && !audio.ended && AB && AB.enterVideoPip) {
                        const vw = audio.videoWidth || 16;
                        const vh = audio.videoHeight || 9;
                        AB.enterVideoPip(vw, vh);
                    }
                } catch (e) {}
            };
            window.__onAndroidPipModeChanged = function (inPip) {
                try {
                    document.documentElement.classList.toggle('android-pip-mode', !!inPip);
                    document.body.classList.toggle('android-pip-mode', !!inPip);
                } catch (e) {}
            };
            if (window.__pendingNativeFiles) { const q = window.__pendingNativeFiles; window.__pendingNativeFiles = null; window.__nativeOpenFiles(q); }
            // Trạng thái chính xác cho MediaSession: playing | paused | buffering | ended | error | none
            const mediaState = () => {
                if (!(playlist[currentIndex] && audio.currentSrc)) return 'none';
                if (audio.error) return 'error';
                if (audio.ended) return 'ended';
                if (audio.paused) return (window.__trackSwitchUntil || 0) > Date.now() ? 'buffering' : 'paused';
                if (audio.seeking || audio.readyState < 3) return 'buffering';
                return 'playing';
            };
            const bufferedMs = () => {
                try {
                    const b = audio.buffered, t = audio.currentTime || 0;
                    for (let i = 0; i < b.length; i++) if (t >= b.start(i) - 0.25 && t <= b.end(i) + 0.25) return Math.round(b.end(i) * 1000);
                } catch (e) {}
                return 0;
            };
            let nativeSvcBootedId = '';
            const report = () => {
                try {
                    const ns = window.__nativeAudioState;
                    if (ns && ns.mode === 'native') {
                        // Vẫn cần gọi setMediaState lúc nạp/đổi bài (khi đã có duration thật) để đánh thức MediaService trên mọi bản APK,
                        // nhưng không gửi đè khi dur = 0 (tránh --:--) và không spam định kỳ mỗi giây (NativeAudio tự cập nhật MediaService).
                        const curDur = (isFinite(audio.duration) && audio.duration > 0) ? Math.round(audio.duration * 1000) : (ns.dur > 0 ? Math.round(ns.dur) : 0);
                        if (!ns.loaded || curDur <= 0) return;
                        if (nativeSvcBootedId === String(ns.id || '') && !ns.paused) return;
                        nativeSvcBootedId = String(ns.id || '');
                        const t = document.getElementById('track-name'), ar = document.getElementById('track-artist');
                        const artist = ((ar && ar.textContent) || '').split('|')[0].trim();
                        const st = mediaState();
                        if (st === 'none') return;
                        const title = (t && t.textContent) || '';
                        const pos = Math.round((audio.currentTime || 0) * 1000);
                        const rate = audio.playbackRate || 1;
                        if (AB.setMediaState) AB.setMediaState(st, title, artist, pos, curDur, rate, bufferedMs());
                        else AB.setState(st === 'playing' || st === 'buffering', title, artist, pos, curDur, rate);
                        return;
                    }
                    nativeSvcBootedId = '';
                    const t = document.getElementById('track-name'), ar = document.getElementById('track-artist');
                    const artist = ((ar && ar.textContent) || '').split('|')[0].trim();
                    const st = mediaState(), active = st !== 'none';
                    const title = active ? ((t && t.textContent) || '') : '', art = active ? artist : '';
                    const pos = active ? Math.round((audio.currentTime || 0) * 1000) : 0;
                    const dur = (active && isFinite(audio.duration)) ? Math.round(audio.duration * 1000) : 0;
                    const rate = active ? (audio.playbackRate || 1) : 0;
                    if (AB.setMediaState) AB.setMediaState(st, title, art, pos, dur, rate, active ? bufferedMs() : 0);
                    else AB.setState(st === 'playing' || st === 'buffering', title, art, pos, dur, rate);
                } catch (e) {}
            };
            window.__reportMediaState = report;
            const sendArt = () => {
                try {
                    const img = document.getElementById('art-img');
                    if (!img || img.classList.contains('hidden') || !img.naturalWidth) { AB.setArtwork(''); return; }
                    const c = document.createElement('canvas'), n = 320;
                    c.width = n; c.height = n;
                    const k = Math.max(n / img.naturalWidth, n / img.naturalHeight);
                    const w = img.naturalWidth * k, h = img.naturalHeight * k;
                    c.getContext('2d').drawImage(img, (n - w) / 2, (n - h) / 2, w, h);
                    AB.setArtwork(c.toDataURL('image/jpeg', 0.8).split(',')[1]);
                } catch (e) {}
            };
            // Mọi sự kiện đổi trạng thái -> gửi ngay; khi đang phát thì chốt lại vị trí đúng mỗi giây (timeupdate chỉ ~4 lần/giây và không đều)
            ['play', 'playing', 'pause', 'ended', 'loadedmetadata', 'durationchange', 'seeking', 'seeked', 'waiting', 'stalled', 'canplay', 'ratechange', 'emptied', 'error', 'abort'].forEach(ev => audio.addEventListener(ev, report));
            let lastWidgetModesKey = '';
            let lastWidgetQueueJson = '';
            const syncWidgetsExtra = () => {
                try {
                    if (AB && AB.setWidgetDetails) {
                        const sh = !!isShuffle, rp = Number(repeatMode) || 0;
                        const mKey = (sh ? '1' : '0') + '|' + rp;
                        if (mKey !== lastWidgetModesKey) {
                            lastWidgetModesKey = mKey;
                            AB.setWidgetDetails(sh, rp, 0, 0);
                        }
                    }
                    if (AB && AB.setWidgetQueue) {
                        const upcoming = [];
                        if (Array.isArray(playlist) && playlist.length > 0 && currentIndex >= 0) {
                            const order = (isShuffle && Array.isArray(shuffleOrder) && shuffleOrder.length === playlist.length)
                                ? shuffleOrder
                                : playlist.map((_, i) => i);
                            const curPos = order.indexOf(currentIndex);
                            const startPos = curPos >= 0 ? curPos : 0;
                            const maxItems = Math.min(4, Math.max(0, order.length - 1));
                            for (let step = 1; step <= maxItems; step++) {
                                const realIdx = order[(startPos + step) % order.length];
                                const item = playlist[realIdx];
                                if (item) {
                                    upcoming.push({
                                        index: realIdx,
                                        title: item.name || '',
                                        artist: item.artist || ''
                                    });
                                }
                            }
                        }
                        const qJson = JSON.stringify(upcoming);
                        if (qJson !== lastWidgetQueueJson) {
                            lastWidgetQueueJson = qJson;
                            AB.setWidgetQueue(qJson);
                        }
                    }
                } catch (e) {}
            };
            window.__syncAndroidWidgets = syncWidgetsExtra;
            setInterval(() => {
                const isNat = !!(window.__nativeAudioState && window.__nativeAudioState.mode === 'native');
                if (!isNat && !audio.paused && !audio.ended) report();
                syncWidgetsExtra();
            }, 1000);
            ['play', 'pause', 'ended', 'loadedmetadata', 'seeked'].forEach(ev => audio.addEventListener(ev, syncWidgetsExtra));
            audio.addEventListener('loadedmetadata', () => { sendArt(); report(); setTimeout(() => { sendArt(); report(); }, 1500); });
            // Chuyển bài: xóa ngay ảnh bìa cũ trong MediaSession, rồi gửi ảnh mới ngay khi nó tải xong (kể cả ảnh nhúng nạp muộn)
            audio.addEventListener('loadstart', sendArt);
            audio.addEventListener('playing', () => { window.__trackSwitchUntil = 0; });
            audio.addEventListener('pause', () => {
                const left = (window.__trackSwitchUntil || 0) - Date.now();
                if (left > 0) setTimeout(report, left + 80);
            });
            const artEl = document.getElementById('art-img');
            if (artEl) artEl.addEventListener('load', () => setTimeout(sendArt, 60));
            // Khung app (thanh trạng thái / điều hướng) ăn theo màu accent: theo dõi theme-color của trang
            const themeMeta = document.getElementById('theme-meta');
            const sendTheme = () => {
                try {
                    const cv = document.createElement('canvas').getContext('2d');
                    cv.fillStyle = '#000'; cv.fillStyle = themeMeta.getAttribute('content');
                    AB.setThemeColor(cv.fillStyle);
                } catch (e) {}
            };
            if (themeMeta) { new MutationObserver(sendTheme).observe(themeMeta, { attributes: true, attributeFilter: ['content'] }); sendTheme(); }

            // Widget màn hình chính ăn theo màu accent đang chọn trong app (nền = primary-container, nhấn = primary)
            let widgetColorTimer = null, lastWidgetColors = '';
            const sendWidgetColors = () => {
                try {
                    if (!AB.setWidgetColors) return;
                    const cs = getComputedStyle(document.documentElement);
                    const cv = document.createElement('canvas').getContext('2d');
                    const norm = (v, d) => { cv.fillStyle = '#000'; cv.fillStyle = (v || '').trim() || d; return cv.fillStyle; };
                    const bg = norm(cs.getPropertyValue('--md-sys-color-primary-container'), '#4F378B');
                    const ac = norm(cs.getPropertyValue('--md-sys-color-primary'), '#D0BCFF');
                    if (bg[0] !== '#' || ac[0] !== '#') return;
                    const key = bg + ac;
                    if (key === lastWidgetColors) return;
                    lastWidgetColors = key;
                    AB.setWidgetColors(bg, ac);
                } catch (e) {}
            };
            const queueWidgetColors = () => { clearTimeout(widgetColorTimer); widgetColorTimer = setTimeout(sendWidgetColors, 400); };
            new MutationObserver(queueWidgetColors).observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'class', 'data-theme'] });
            setTimeout(sendWidgetColors, 1500);

            // Sheet mini khi mở nhạc từ app khác: gửi cài đặt Blur / màu theo Album Art + bảng màu accent tĩnh (khi không dùng màu ảnh bìa)
            let lastQuickPrefs = '', quickPrefsTimer = null;
            const sendQuickPrefs = (overrideLang) => {
                try {
                    if (!AB.setQuickPlayPrefs || typeof settings === 'undefined') return;
                    const mode = resolveThemeMode(settings.theme);
                    const pal = (settings.accent === 'system' && typeof systemAccentHex !== 'undefined' && systemAccentHex)
                        ? buildPaletteFromHex(systemAccentHex, mode)
                        : ((accents[settings.accent] || accents.purple)[mode]);
                    const lang = overrideLang || localStorage.getItem('settings_language') || 'vi';
                    const o = { dyn: !!settings.dynamicAccent, glass: !!(settings.perf && settings.perf.glass), mode, lang, pal: {} };
                    ['primary', 'onPrimary', 'primaryContainer', 'onPrimaryContainer', 'secondaryContainer', 'surface', 'onSurface', 'surfaceVariant', 'onSurfaceVariant']
                        .forEach(k => { o.pal[k] = pal[k]; });
                    const js = JSON.stringify(o);
                    if (js === lastQuickPrefs) return;
                    lastQuickPrefs = js;
                    AB.setQuickPlayPrefs(js);
                } catch (e) {}
            };
            const queueQuickPrefs = () => { clearTimeout(quickPrefsTimer); quickPrefsTimer = setTimeout(() => sendQuickPrefs(), 500); };
            window.__syncSettingsToNative = (overrideLang) => {
                try {
                    const lang = overrideLang || localStorage.getItem('settings_language') || 'vi';
                    if (AB && AB.setAppLanguage) AB.setAppLanguage(lang);
                    if (AB && AB.setLanguage) AB.setLanguage(lang);
                    clearTimeout(quickPrefsTimer);
                    clearTimeout(widgetColorTimer);
                    sendQuickPrefs(lang);
                    sendWidgetColors();
                } catch (e) {}
            };
            new MutationObserver(queueQuickPrefs).observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme', 'style'] });
            document.addEventListener('change', () => { clearTimeout(quickPrefsTimer); sendQuickPrefs(); }, true);
            setTimeout(() => sendQuickPrefs(), 1800);

            // Công tắc "Tắt tối ưu hóa pin" (chỉ hiện trên Android app)
            (function () {
                const row = document.getElementById('setting-battery-opt-row');
                const sw = document.getElementById('setting-battery-opt');
                if (!row || !sw) return;
                row.style.display = 'flex';
                const applyState = (ignored) => {
                    const ok = !!ignored;
                    sw.selected = ok;
                    sw.disabled = ok;
                    row.style.opacity = ok ? '0.6' : '1';
                };
                window.__onAndroidBatteryOptResult = (ignored) => {
                    applyState(ignored);
                    try {
                        const gf = document.getElementById('getting-started-iframe');
                        if (gf && gf.contentWindow && gf.contentWindow.__gsOnBatteryOptResult) {
                            gf.contentWindow.__gsOnBatteryOptResult(ignored);
                        }
                    } catch (e) {}
                };
                let initialIgnored = false;
                try {
                    if (AB && typeof AB.isIgnoringBatteryOptimizations === 'function') {
                        initialIgnored = !!AB.isIgnoringBatteryOptimizations();
                    }
                } catch (e) {}
                applyState(initialIgnored);
                sw.addEventListener('change', () => {
                    if (sw.disabled) {
                        sw.selected = true;
                        return;
                    }
                    if (!sw.selected) return;
                    try {
                        if (AB && typeof AB.requestIgnoreBatteryOptimizations === 'function') {
                            AB.requestIgnoreBatteryOptimizations();
                        } else {
                            applyState(false);
                        }
                    } catch (e) {
                        applyState(false);
                    }
                });
            })();

            // Truyền phiên bản app Android vào trang và đối chiếu với Release mới nhất trên GitHub
            function parseVerParts(raw) {
                const m = String(raw || '').trim().match(/(\d+(?:\.\d+)*)/);
                return m ? m[1].split('.').map(n => parseInt(n, 10) || 0) : [0];
            }
            function compareVerParts(a, b) {
                const len = Math.max(a.length, b.length);
                for (let i = 0; i < len; i++) {
                    const av = a[i] || 0, bv = b[i] || 0;
                    if (av > bv) return 1;
                    if (av < bv) return -1;
                }
                return 0;
            }
            const curVerName = (AB.getAppVersion && AB.getAppVersion()) || '';
            const curVerCode = (AB.getAppVersionCode && AB.getAppVersionCode()) || 0;
            window.ANDROID_APP_VERSION = curVerName;
            window.ANDROID_APP_VERSION_CODE = curVerCode;

            // Mũi tên xuống ở đáy ghi chú cập nhật khi còn nội dung bên dưới chưa cuộn tới
            function setupUpdateDescScrollHint(descEl) {
                const hint = document.createElement('div');
                hint.className = 'upd-more';
                hint.innerHTML = '<button type="button" aria-label="Scroll down"><span class="material-symbols-rounded">keyboard_arrow_down</span></button>';
                descEl.appendChild(hint);
                const update = () => {
                    const more = descEl.scrollHeight - descEl.scrollTop - descEl.clientHeight > 8;
                    hint.classList.toggle('show', more);
                };
                hint.querySelector('button').addEventListener('click', () => descEl.scrollBy({ top: Math.max(120, descEl.clientHeight * 0.7), behavior: 'smooth' }));
                if (!descEl.__hintBound) {
                    descEl.__hintBound = true;
                    descEl.addEventListener('scroll', () => descEl.__hintUpdate && descEl.__hintUpdate(), { passive: true });
                    try { new ResizeObserver(() => descEl.__hintUpdate && descEl.__hintUpdate()).observe(descEl); } catch (e) {}
                }
                descEl.__hintUpdate = update;
                update(); setTimeout(update, 150); setTimeout(update, 600);
            }
            window.__setupUpdHint = setupUpdateDescScrollHint;
            // Render markdown gọn cho ghi chú phát hành: tiêu đề, in đậm/nghiêng, code, danh sách (lồng nhau), liên kết, đoạn văn
            function escHtml(t) { return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
            function renderReleaseMarkdown(md) {
                const inline = (t) => escHtml(t)
                    .replace(/`([^`]+)`/g, '<code>$1</code>')
                    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
                    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')
                    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
                const lines = String(md || '').replace(/\r\n?/g, '\n').split('\n');
                let out = '', stack = [], para = [];
                const flushPara = () => { if (para.length) { out += '<p>' + para.map(inline).join('<br>') + '</p>'; para = []; } };
                // Mỗi cấp danh sách: <ul><li>…</li></ul>
                const closeLists = (depth) => { while (stack.length > depth) { out += '</li></ul>'; stack.pop(); } };
                for (const raw of lines) {
                    const line = raw.replace(/\s+$/, '');
                    if (!line.trim()) { flushPara(); closeLists(0); continue; }
                    let m;
                    if ((m = line.match(/^(#{1,6})\s+(.*)$/))) { flushPara(); closeLists(0); out += '<h' + Math.min(m[1].length + 2, 6) + '>' + inline(m[2]) + '</h' + Math.min(m[1].length + 2, 6) + '>'; continue; }
                    if ((m = line.match(/^(\s*)[-*+]\s+(.*)$/))) {
                        flushPara();
                        const depth = Math.floor(m[1].replace(/\t/g, '  ').length / 2) + 1;
                        if (depth > stack.length) { while (stack.length < depth) { out += '<ul><li>'; stack.push(1); } }
                        else { closeLists(depth); out += '</li><li>'; }
                        out += inline(m[2]);
                        continue;
                    }
                    if (stack.length && /^\s+\S/.test(line)) { out += '<br>' + inline(line.trim()); continue; }   // dòng nối tiếp của mục danh sách
                    closeLists(0); para.push(line.trim());
                }
                flushPara(); closeLists(0);
                return out;
            }
            const banner = document.getElementById('android-update-banner');
            const iconEl = document.getElementById('android-update-icon');
            const titleEl = document.getElementById('android-update-title');
            const subEl = document.getElementById('android-update-sub');
            const descEl = document.getElementById('android-update-desc');
            const linkEl = document.getElementById('android-update-link');
            const dismissEl = document.getElementById('android-update-dismiss');
            const moreUpdateBtn = document.getElementById('m-more-update-btn');
            if (dismissEl && banner) {
                dismissEl.addEventListener('click', () => {
                    banner.classList.remove('show');
                    banner.classList.remove('fullscreen-toast');
                });
            }

            let updateCheckBound = false;
            triggerAndroidUpdateCheck = async function checkGitHubAndroidRelease() {
                if (!banner || (!curVerName && !curVerCode)) return;
                try {
                    // Mỗi bản (thường / MD1) chỉ xét release của chính nó (tag md1-v... là của MD1), không theo "Latest"
                    const isMd1 = !!window.__MD1;
                    // Dùng ETag (304 không tính vào giới hạn 60 lượt/giờ của GitHub) + lưu bản gần nhất để khi bị chặn API vẫn hiện được toast.
                    // Khóa bắt đầu bằng tmp_ nên không bị đồng bộ 2 chiều sang app kia.
                    const CK = 'tmp_upd_rel_v2';
                    let cache = null;
                    try { cache = JSON.parse(localStorage.getItem(CK) || 'null'); } catch (e) {}
                    let list = null;
                    try {
                        const headers = { Accept: 'application/vnd.github+json' };
                        if (cache && cache.etag && cache.ed === (isMd1 ? 'md1' : 'std')) headers['If-None-Match'] = cache.etag;
                        const res = await fetch('https://api.github.com/repos/Tuanphong3108/music-player/releases?per_page=30', { headers });
                        if (res.status === 304 && cache && Array.isArray(cache.list)) {
                            list = cache.list;
                        } else if (res.ok) {
                            const full = await res.json();
                            if (Array.isArray(full)) {
                                list = full.filter(r => r && !r.draft && !r.prerelease && Array.isArray(r.assets)
                                    && /^md1-/i.test(String(r.tag_name || '')) === isMd1
                                    && r.assets.some(a => /\.apk$/i.test(a.name || '')))
                                    .map(r => ({ tag_name: r.tag_name, name: r.name, body: r.body, html_url: r.html_url, published_at: r.published_at, draft: false, prerelease: false,
                                        assets: r.assets.filter(a => /\.apk$/i.test(a.name || '')).map(a => ({ name: a.name, browser_download_url: a.browser_download_url })) }));
                                try { localStorage.setItem(CK, JSON.stringify({ ed: isMd1 ? 'md1' : 'std', etag: res.headers.get('ETag') || '', list: list.slice(0, 5) })); } catch (e) {}
                            }
                        }
                    } catch (e) {}
                    if (!list && cache && cache.ed === (isMd1 ? 'md1' : 'std') && Array.isArray(cache.list)) list = cache.list;   // bị chặn/mất mạng: dùng bản đã lưu
                    if (!Array.isArray(list) || !list.length) return;
                    const candidates = list.filter(r => r && !r.draft && !r.prerelease && Array.isArray(r.assets)
                        && /^md1-/i.test(String(r.tag_name || '')) === isMd1
                        && r.assets.some(a => /\.apk$/i.test(a.name || '')));
                    if (!candidates.length) return;
                    candidates.sort((a, b) => compareVerParts(parseVerParts(b.tag_name), parseVerParts(a.tag_name))
                        || String(b.published_at || '').localeCompare(String(a.published_at || '')));
                    const rel = candidates[0];
                    const tag = String(rel.tag_name || '').trim().replace(/^md1-/i, '');
                    if (!tag) return;
                    const remoteParts = parseVerParts(tag);
                    const localParts = parseVerParts(curVerName);
                    const hasNewer = compareVerParts(remoteParts, localParts) > 0
                        || (/^latest$/i.test(tag) && Number(curVerCode) > 0 && String(rel.published_at || '') > String(localStorage.getItem('mp_android_apk_pub') || ''));
                    if (!hasNewer) return;
                    const displayVer = /^latest$/i.test(tag) ? (rel.name || 'latest') : tag;
                    const apkAsset = rel.assets.find(a => /\.apk$/i.test(a.name || ''));
                    const dlUrl = (apkAsset && apkAsset.browser_download_url) || rel.html_url || 'https://github.com/Tuanphong3108/music-player/releases';
                    const curL = localStorage.getItem('settings_language') || document.documentElement.lang || 'vi';
                    const pick = (vi, en, cn, tw) => curL === 'zh-TW' ? tw : (curL === 'zh-CN' || /^zh/i.test(curL)) ? cn : /^en/i.test(curL) ? en : vi;
                    const requiresCleanReinstall = compareVerParts(remoteParts, [1, 3, 49]) >= 0
                        && (Number(curVerCode) > 0 ? Number(curVerCode) <= 348 : compareVerParts(localParts, [1, 3, 48]) <= 0);
                    const progWrap = document.getElementById('android-update-progress-wrap');
                    const progFill = document.getElementById('android-update-progress');
                    const progText = document.getElementById('android-update-progress-text');
                    const btnInner = document.getElementById('android-update-btn');
                    const fromVer = curVerName || String(curVerCode);
                    const toVer = displayVer;
                    const releaseNotes = (rel.body && String(rel.body).trim())
                        || pick(
                            'Bản cập nhật mới cải thiện hiệu năng, sửa lỗi và tối ưu trải nghiệm trên Android.',
                            'Includes improvements, bug fixes, and smoother Android experience.',
                            '包含性能改进、问题修复以及更流畅的 Android 体验。',
                            '包含效能改進、問題修正以及更流暢的 Android 體驗。'
                        );

                    if (iconEl) iconEl.style.fontSize = '36px';
                    if (titleEl) titleEl.textContent = pick('Đã có bản cập nhật cho ứng dụng Android', 'Android app update available', '有可用的 Android 应用更新', '有可用的 Android 應用程式更新');
                    if (subEl) subEl.textContent = pick(
                        `Phiên bản ${fromVer} → ${toVer}`,
                        `Version ${fromVer} → ${toVer}`,
                        `版本 ${fromVer} → ${toVer}`,
                        `版本 ${fromVer} → ${toVer}`
                    );
                    if (descEl) {
                        const cleanReinstallNotice = requiresCleanReinstall
                            ? `<div style="margin:0 0 12px;padding:12px 14px;border-radius:16px;background:var(--md-sys-color-error-container,#93000a);color:var(--md-sys-color-on-error-container,#ffdad6);font-size:13px;line-height:1.45;">
                                <div style="display:flex;align-items:center;gap:8px;font-weight:700;margin-bottom:4px;">
                                    <span class="material-symbols-rounded" style="font-size:18px;">warning</span>
                                    <span>${escHtml(pick('Cần gỡ bản cũ trước khi cài bản mới', 'Uninstall old version required', '需要先卸载旧版本', '需要先解除安裝舊版本'))}</span>
                                </div>
                                <div>${escHtml(pick(
                                    'Từ phiên bản này, ứng dụng sử dụng chữ ký bảo mật mới nên Android không cho cài đè lên bản cũ (v1.3.48 trở xuống). Hãy tải tệp APK bằng trình duyệt về thư mục Tải xuống, gỡ cài đặt ứng dụng hiện tại rồi cài bản mới. Tệp nhạc trên máy sẽ không bị ảnh hưởng.',
                                    'This release uses a new signing key for security. Android cannot install it over older versions (v1.3.48 and earlier). Download the APK via your browser first, uninstall the current app, then install the downloaded APK. Your music files on the device are not affected.',
                                    '此版本使用了新的安全签名密钥，Android 无法覆盖安装旧版本（v1.3.48 及更早版本）。请先通过浏览器下载 APK 到下载文件夹，卸载当前应用后再安装新 APK。设备上的音乐文件不受影响。',
                                    '此版本使用了新的安全簽章金鑰，Android 無法覆蓋安裝舊版本（v1.3.48 及更早版本）。請先透過瀏覽器下載 APK 至下載資料夾，解除安裝目前應用程式後再安裝新 APK。裝置上的音樂檔案不受影響。'
                                ))}</div>
                            </div>`
                            : '';
                        descEl.innerHTML = cleanReinstallNotice + '<p>' + escHtml(pick(
                            `Nâng cấp từ phiên bản ${fromVer} lên ${toVer}.`,
                            `Upgrade from ${fromVer} to ${toVer}.`,
                            `从版本 ${fromVer} 升级至 ${toVer}。`,
                            `從版本 ${fromVer} 升級至 ${toVer}。`
                        )) + '</p>' + renderReleaseMarkdown(releaseNotes);
                        setupUpdateDescScrollHint(descEl);
                    }
                    if (dismissEl) dismissEl.textContent = pick('Hủy', 'Cancel', '取消', '取消');
                    if (btnInner) { btnInner.textContent = pick('Cập nhật', 'Update', '更新', '更新'); btnInner.disabled = false; }
                    if (progWrap) progWrap.classList.remove('show');

                    let updateConfirmed = false;
                    const openConfirmFullscreen = () => {
                        updateConfirmed = true;
                        if (banner) {
                            banner.classList.add('show');
                            banner.classList.add('fullscreen-toast');
                        }
                        if (dismissEl) {
                            dismissEl.style.display = '';
                            dismissEl.textContent = pick('Hủy', 'Cancel', '取消', '取消');
                        }
                        if (btnInner) {
                            btnInner.textContent = requiresCleanReinstall
                                ? pick('Tải APK (trình duyệt)', 'Download APK (browser)', '下载 APK（浏览器）', '下載 APK（瀏覽器）')
                                : pick('Cập nhật', 'Update', '更新', '更新');
                            btnInner.disabled = false;
                        }
                        if (progWrap) progWrap.classList.remove('show');
                    };

                    const triggerDownloadNow = () => {
                        if (requiresCleanReinstall) {
                            if (progWrap) progWrap.classList.add('show');
                            if (progFill) progFill.setAttribute('value', '1');
                            if (progText) {
                                progText.textContent = pick(
                                    'Đang mở trình duyệt để lưu APK vào Tải xuống. Hãy gỡ bản cũ rồi cài tệp vừa tải.',
                                    'Opening browser to save APK to Downloads. Uninstall the old app, then install the new APK.',
                                    '正在打开浏览器将 APK 保存到下载文件夹。请卸载旧应用后再安装新 APK。',
                                    '正在開啟瀏覽器將 APK 儲存至下載資料夾。請解除安裝舊應用程式後再安裝新 APK。'
                                );
                            }
                            const w = window.open(dlUrl, '_blank', 'noopener');
                            if (!w) window.location.href = dlUrl;
                            return;
                        }
                        if (dismissEl) {
                            dismissEl.style.display = '';
                            dismissEl.textContent = pick('Hủy', 'Cancel', '取消', '取消');
                        }
                        if (btnInner) {
                            btnInner.disabled = true;
                            btnInner.textContent = pick('Cập nhật', 'Update', '更新', '更新');
                        }
                        if (progWrap) progWrap.classList.add('show');
                        if (progFill) progFill.setAttribute('value', '0');
                        if (progText) progText.textContent = pick('Đang tải bản cập nhật... 0%', 'Downloading update... 0%', '正在下载更新... 0%', '正在下載更新... 0%');
                        const apkUrl = (apkAsset && apkAsset.browser_download_url) || '';
                        if (AB && AB.startUpdateDownload && apkUrl) {
                            AB.startUpdateDownload(apkUrl);
                        } else if (apkUrl) {
                            window.location.href = apkUrl;
                        } else {
                            window.open(dlUrl, '_blank', 'noopener');
                        }
                    };

                    if (dismissEl && banner) {
                        dismissEl.onclick = function (ev) {
                            ev.preventDefault();
                            if (AB && AB.cancelUpdateDownload) AB.cancelUpdateDownload();
                            banner.classList.remove('show');
                            banner.classList.remove('fullscreen-toast');
                        };
                    }

                    if (moreUpdateBtn) {
                        moreUpdateBtn.classList.add('has-update');
                        if (!updateCheckBound) {
                            moreUpdateBtn.addEventListener('click', (e) => {
                                e.stopPropagation();
                                document.body.classList.remove('m-more-open');
                                openConfirmFullscreen();
                            });
                        }
                    }

                    if (linkEl) {
                        linkEl.href = dlUrl;
                        linkEl.onclick = function (ev) {
                            ev.preventDefault();
                            if (!updateConfirmed) {
                                openConfirmFullscreen();
                                return;
                            }
                            triggerDownloadNow();
                        };
                    }
                    if (btnInner && !updateCheckBound) {
                        btnInner.addEventListener('click', function (ev) {
                            ev.preventDefault();
                            ev.stopPropagation();
                            if (!updateConfirmed) {
                                openConfirmFullscreen();
                                return;
                            }
                            triggerDownloadNow();
                        });
                    }
                    updateCheckBound = true;
                    window.__onAndroidUpdateProgress = function (pct, doneBytes, totalBytes) {
                        if (progWrap) progWrap.classList.add('show');
                        if (pct >= 0) {
                            if (progFill) progFill.setAttribute('value', String(Math.min(1, pct / 100)));
                            if (progText) progText.textContent = pick('Đang tải bản cập nhật... ', 'Downloading update... ', '正在下载更新... ', '正在下載更新... ') + pct + '%';
                        } else {
                            const mb = (doneBytes / (1024 * 1024)).toFixed(2);
                            if (progFill) progFill.removeAttribute('value');
                            if (progText) progText.textContent = pick(`Đang tải... ${mb} MB`, `Downloading... ${mb} MB`, `正在下载... ${mb} MB`, `正在下載... ${mb} MB`);
                        }
                        if (pct >= 100 && progText) {
                            progText.textContent = pick('Đang mở trình cài đặt...', 'Opening installer...', '正在打开安装程序...', '正在開啟安裝程式...');
                        }
                    };
                    window.__onAndroidUpdateInstalled = function () {
                        if (banner) {
                            banner.classList.remove('show');
                            banner.classList.remove('fullscreen-toast');
                        }
                    };
                    window.__onAndroidUpdateError = function (errMsg) {
                        if (banner) {
                            banner.classList.add('show');
                            banner.classList.add('fullscreen-toast');
                        }
                        if (progWrap) progWrap.classList.add('show');
                        if (progText) {
                            progText.textContent = pick('Lỗi cập nhật: ', 'Update failed: ', '更新失败：', '更新失敗：') + errMsg;
                        }
                        if (dismissEl) {
                            dismissEl.style.display = '';
                            dismissEl.textContent = pick('Hủy', 'Cancel', '取消', '取消');
                        }
                        if (btnInner) {
                            btnInner.disabled = false;
                            btnInner.textContent = pick('Thử lại', 'Retry', '重试', '重試');
                        }
                    };
                    if (dismissEl) dismissEl.textContent = pick('Để sau', 'Later', '稍后', '稍後');
                    if (btnInner) btnInner.textContent = pick('Cập nhật', 'Update', '更新', '更新');
                    banner.classList.add('show');
                } catch (e) {}
            };
            if (typeof triggerAndroidUpdateCheck === 'function') { window.__lastUpdCheckAt = Date.now(); window.__pendingUpdCheck = false; triggerAndroidUpdateCheck(); }
            window.__checkAndroidReleaseUpdate = function (force) {
                try {
                    if (typeof triggerAndroidUpdateCheck !== 'function') return;
                    const now = Date.now();
                    const gap = force ? 10000 : 30000;
                    if (now - (window.__lastUpdCheckAt || 0) < gap) return;
                    window.__lastUpdCheckAt = now;
                    triggerAndroidUpdateCheck();
                } catch (e) {}
            };
        })();

        window.__checkAppUpdates = function (force) {
            try { if (typeof window.__swCheckUpdate === 'function') window.__swCheckUpdate(!!force); } catch (e) {}
            try { if (typeof window.__checkAndroidReleaseUpdate === 'function') window.__checkAndroidReleaseUpdate(!!force); } catch (e) {}
        };

        if ('serviceWorker' in navigator) {
            const hadSwController = !!navigator.serviceWorker.controller;
            let swReloading = false;
            let swReloadPending = false;
            // Banner "Có bản mới" (khi công tắc Always get up-to-date first tắt): bấm Tải lại mới áp dụng
            const swTr = (k, f) => { try { return (window.__tr && window.__tr(k)) || f; } catch (e) { return f; } };
            let updBanner = null;
            function showUpdateBanner() {
                if (updBanner && document.body.contains(updBanner)) return;
                updBanner = document.createElement('div');
                updBanner.id = 'sw-update-banner';
                updBanner.setAttribute('role', 'status');
                updBanner.innerHTML = '<span class="material-symbols-rounded">system_update</span><span class="swu-text"></span><button type="button" class="swu-go"></button><button type="button" class="swu-x" aria-label="x"><span class="material-symbols-rounded">close</span></button>';
                const paint = () => {
                    if (!updBanner) return;
                    updBanner.querySelector('.swu-text').textContent = swTr('sw.update_banner', 'Có bản cập nhật mới');
                    updBanner.querySelector('.swu-go').textContent = swTr('sw.update_reload', 'Tải lại');
                };
                paint();
                window.addEventListener('mp-language-changed', paint);
                updBanner.querySelector('.swu-go').addEventListener('click', () => { swReloading = true; if (window.__reloadWithOverlay) window.__reloadWithOverlay(); else location.reload(); });
                updBanner.querySelector('.swu-x').addEventListener('click', () => { updBanner.classList.remove('show'); setTimeout(() => { if (updBanner) { updBanner.remove(); } }, 300); });
                document.body.appendChild(updBanner);
                requestAnimationFrame(() => requestAnimationFrame(() => updBanner && updBanner.classList.add('show')));
            }
            const isPlayingNow = () => { try { return !!(audio && !audio.paused && !audio.ended); } catch (e) { return false; } };
            const triggerSwReload = () => {
                if (!hadSwController || swReloading) return;
                // Công tắc Developer "Always get up-to-date first": tắt (mặc định) thì không tự reload, bản mới áp dụng ở lần mở sau
                try { if (localStorage.getItem('settings_sw_always_update') !== 'true') { showUpdateBanner(); return; } } catch (e) { return; }
                // Đang mở tệp từ app Files (launchQueue) -> không reload kẻo bay mất tệp vừa truyền sang
                if (window.__launchQueueActive) { swReloadPending = true; return; }
                // Đang phát nhạc thì không tải lại giữa chừng: đợi tới khi tạm dừng/hết bài (bản mới sẽ áp dụng ở lần mở sau nếu không kịp)
                if (isPlayingNow() && !(window.__nativeAudioState && window.IS_ANDROID_APP)) { swReloadPending = true; return; }
                swReloading = true;
                location.reload();
            };
            try {
                audio.addEventListener('pause', () => {
                    if (swReloadPending && !isPlayingNow()) setTimeout(() => { if (swReloadPending && !isPlayingNow()) { swReloadPending = false; triggerSwReload(); } }, 1500);
                });
            } catch (e) {}
            navigator.serviceWorker.addEventListener('controllerchange', triggerSwReload);
            navigator.serviceWorker.addEventListener('message', (ev) => {
                if (ev && ev.data && ev.data.type === 'SW_UPDATED') triggerSwReload();
            });
            window.addEventListener('load', () => {
                navigator.serviceWorker.register('./sw.js?v=2026_12_02_android_only_history_y1z2abcdefghijklmnopqrstuvwxyzABCDDEFGHIJKLMNOPQRSTUVWXYZ23456789012345678901234567890123456789abcdefghijklmnopqrstuvwxzABC', { updateViaCache: 'none' })
                    .then(registration => {
                        console.log('SW Registered with scope:', registration.scope);
                        try { registration.update(); } catch (e) {}
                        // App có thể chạy ngầm rất lâu: mỗi lần quay lại app hoặc làm mới thư viện thì kiểm tra bản mới
                        let lastSwCheck = Date.now();
                        const recheck = (force) => {
                            const isForce = force === true;
                            if (!isForce && document.visibilityState !== 'visible') return;
                            const gap = isForce ? 5000 : 30000;
                            if (Date.now() - lastSwCheck < gap) return;
                            lastSwCheck = Date.now();
                            try { registration.update(); } catch (e) {}
                        };
                        window.__swCheckUpdate = (force) => recheck(!!force);
                        document.addEventListener('visibilitychange', () => recheck(false));
                        window.addEventListener('focus', () => recheck(false));
                    })
                    .catch(err => console.log('SW Registration failed:', err));
            });
        }


        // --- Màn hình gợi ý tải app Android (khi dùng trình duyệt trên Android, không phải trong app) ---
        (function () {
                        function show() {
                try {
                    const ua = navigator.userAgent || '';
                    if (!/Android/i.test(ua) || window.IS_ANDROID_APP || window.AndroidBridge) return;
                    if (/[?&]android=true/.test(location.search) || document.documentElement.classList.contains('is-android-app')) return;
                    const ov = document.getElementById('get-app-overlay');
                    if (!ov) return;
                    ov.classList.add('ga-show');
                    // Nút đổi ngôn ngữ (Tiếng Việt <-> English); màn hình này không có nút bỏ qua
                    const langBtn = document.getElementById('ga-lang'), langLbl = document.getElementById('ga-lang-label');
                    const curLang = () => /^en/i.test((function () { try { return localStorage.getItem('settings_language') || ''; } catch (e) { return ''; } })()) ? 'en' : 'vi';
                    const paintLang = () => { if (langLbl) langLbl.textContent = curLang() === 'en' ? 'Tiếng Việt' : 'English'; };
                    paintLang();
                    if (langBtn) langBtn.onclick = async function () {
                        const next = curLang() === 'en' ? 'vi' : 'en';
                        try { localStorage.setItem('settings_language', next); } catch (e) {}
                        try { const sel = document.getElementById('setting-language'); if (sel) sel.value = next; } catch (e) {}
                        try { if (typeof loadLanguage === 'function') await loadLanguage(next); } catch (e) {}
                        paintLang();
                    };
                } catch (e) {}
            }
            if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', show); else show();
        })();
