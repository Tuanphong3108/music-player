/* ===== HÌNH NỀN TÙY CHỈNH (PC + Android) =====
 * Ảnh người dùng tải lên được thu nhỏ (tối đa 1920px) và lưu trong IndexedDB; lớp #custom-wallpaper nằm ngay trên nền ambient.
 * - settings_wallpaper_opacity : độ mờ hình nền, 0-100 (mặc định 60)
 * - settings_wallpaper_blur    : độ nhòe, 0-100 (mặc định 0, tối đa ~40px)
 * - settings_wallpaper_accent  : 'true' = lấy màu chủ đạo từ hình nền (mặc định tắt) -> khoá dropdown Màu chủ đạo
 * Thứ tự ưu tiên màu: ép mùa hè > màu theo album art > sự kiện > hình nền > hệ thống > màu đã chọn (xem getActivePalette ở js/01).
 */
(function () {
    'use strict';
    const K_OP = 'settings_wallpaper_opacity', K_BL = 'settings_wallpaper_blur', K_ACC = 'settings_wallpaper_accent', K_HAS = 'settings_wallpaper_has', K_HEX = 'settings_wallpaper_hex';
    const DB = 'mp_wallpaper', STORE = 'kv', KEY = 'img', MAX_SIDE = 1920, MAX_VIDEO_BYTES = 200 * 1024 * 1024, MAX_VIDEO_SEC = 600;
    const isVideo = (b) => !!b && /^video\//.test(b.type || '');
    const ls = {
        get: (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } },
        set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} },
        del: (k) => { try { localStorage.removeItem(k); } catch (e) {} }
    };
    const tr = (k, f) => { try { const v = typeof window.__tr === 'function' ? window.__tr(k) : undefined; return v !== undefined ? v : f; } catch (e) { return f; } };

    // ---- IndexedDB ----
    const openDb = () => new Promise((res, rej) => {
        try {
            const rq = indexedDB.open(DB, 1);
            rq.onupgradeneeded = () => rq.result.createObjectStore(STORE);
            rq.onsuccess = () => res(rq.result);
            rq.onerror = () => rej(rq.error);
        } catch (e) { rej(e); }
    });
    const idb = async (mode, fn) => {
        const db = await openDb();
        return new Promise((res, rej) => {
            const t = db.transaction(STORE, mode), st = t.objectStore(STORE), r = fn(st);
            t.oncomplete = () => { db.close(); res(r && r.result); };
            t.onerror = t.onabort = () => { db.close(); rej(t.error); };
        });
    };
    const saveBlob = (b) => idb('readwrite', (s) => s.put(b, KEY));
    const loadBlob = () => idb('readonly', (s) => s.get(KEY));
    const delBlob = () => idb('readwrite', (s) => s.delete(KEY));

    // Dùng cho sao lưu/khôi phục .mepl: lấy / đặt nguyên tệp ảnh nền đã lưu (không xử lý lại)
    window.__wallpaperIO = {
        get: async () => { try { if (ls.get(K_HAS) !== '1') return null; const b = (await loadBlob()) || null; return isVideo(b) ? null : b; } catch (e) { return null; } },   // video quá nặng nên không đưa vào bản sao lưu
        set: async (blob) => { await saveBlob(blob); ls.set(K_HAS, '1'); ls.del(K_HEX); }
    };

    // ---- lớp hình nền ----
    let layer = null, wpImg = null, wpVid = null, url = null, curBlob = null, curPoster = '', hasImg = false;
    const opacity = () => { const v = parseInt(ls.get(K_OP), 10); return isNaN(v) ? 60 : Math.min(100, Math.max(0, v)); };
    const blur = () => { const v = parseInt(ls.get(K_BL), 10); return isNaN(v) ? 0 : Math.min(100, Math.max(0, v)); };
    function applyBlur(p) {
        document.documentElement.classList.toggle('wp-blur', p > 0);   // Queue đổi kiểu theo việc hình nền có nhòe hay không
        if (!layer) return;
        layer.style.filter = p > 0 ? `blur(${(p * 0.4).toFixed(1)}px)` : '';
        layer.style.transform = p > 0 ? `scale(${(1 + p * 0.0015).toFixed(3)}) translateZ(0)` : (hasImg ? 'translateZ(0)' : '');   // phóng nhẹ để viền không bị lộ + tách layer GPU cho mượt
    }
    const accentOn = () => ls.get(K_ACC) === 'true';
    function ensureLayer() {
        if (layer) return layer;
        layer = document.createElement('div');
        layer.id = 'custom-wallpaper';
        layer.setAttribute('aria-hidden', 'true');
        wpImg = document.createElement('img');
        wpImg.className = 'wp-img';
        wpImg.alt = '';
        wpImg.decoding = 'async';
        layer.appendChild(wpImg);
        wpVid = document.createElement('video');
        wpVid.className = 'wp-img';
        wpVid.muted = true; wpVid.defaultMuted = true; wpVid.loop = true; wpVid.autoplay = true; wpVid.playsInline = true;
        wpVid.setAttribute('muted', ''); wpVid.setAttribute('playsinline', ''); wpVid.setAttribute('disablepictureinpicture', ''); wpVid.disableRemotePlayback = true;
        wpVid.preload = 'auto';
        wpVid.style.display = 'none';
        const vidReady = () => setVideoLoading(false);
        wpVid.addEventListener('loadeddata', vidReady);
        wpVid.addEventListener('canplay', vidReady);
        wpVid.addEventListener('error', vidReady);
        layer.appendChild(wpVid);
        const amb = document.querySelector('.ambient-bg');
        if (amb && amb.parentNode) amb.parentNode.insertBefore(layer, amb.nextSibling); else document.body.insertBefore(layer, document.body.firstChild);
        return layer;
    }
    // Video nền: chỉ chạy khi app đang hiện và người dùng không bật "giảm chuyển động" (khi đó giữ khung hình đầu); dừng khi ẩn app để tiết kiệm pin
    function syncVideoPlay() {
        if (!wpVid || !wpVid.src) return;
        const stop = document.hidden || document.documentElement.classList.contains('reduce-motion');
        try {
            if (stop) wpVid.pause();
            else { const p = wpVid.play(); if (p && p.catch) p.catch(() => {}); }
        } catch (e) {}
    }
    document.addEventListener('visibilitychange', syncVideoPlay);
    new MutationObserver(syncVideoPlay).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    // Khung hình đại diện của video (ảnh xem trước trong Cài đặt + trích màu chủ đạo)
    function posterFromWallpaperVideo(blob) {
        return new Promise((resolve) => {
            if (!wpVid || curBlob !== blob) return resolve('');
            const draw = () => {
                try {
                    const v = wpVid, r = Math.min(1, 320 / Math.max(v.videoWidth, v.videoHeight, 1));
                    const cv = document.createElement('canvas');
                    cv.width = Math.max(1, Math.round(v.videoWidth * r)); cv.height = Math.max(1, Math.round(v.videoHeight * r));
                    cv.getContext('2d').drawImage(v, 0, 0, cv.width, cv.height);
                    resolve(cv.toDataURL('image/jpeg', 0.8));
                } catch (e) { resolve(''); }
            };
            if (wpVid.readyState >= 2 && wpVid.videoWidth) return draw();
            const t = setTimeout(() => resolve(''), 6000);
            wpVid.addEventListener('loadeddata', () => { clearTimeout(t); draw(); }, { once: true });
        });
    }
    function videoPoster(blob) {
        return new Promise((resolve) => {
            const u = URL.createObjectURL(blob), v = document.createElement('video');
            let done = false;
            const fin = (r) => { if (done) return; done = true; try { URL.revokeObjectURL(u); } catch (e) {} v.removeAttribute('src'); resolve(r || ''); };
            v.muted = true; v.playsInline = true; v.preload = 'auto';
            v.onloadeddata = () => { try { v.currentTime = Math.min(0.5, (v.duration || 1) / 4); } catch (e) { fin(''); } };
            v.onseeked = () => {
                try {
                    const r = Math.min(1, 320 / Math.max(v.videoWidth, v.videoHeight, 1));
                    const cv = document.createElement('canvas');
                    cv.width = Math.max(1, Math.round(v.videoWidth * r)); cv.height = Math.max(1, Math.round(v.videoHeight * r));
                    cv.getContext('2d').drawImage(v, 0, 0, cv.width, cv.height);
                    fin(cv.toDataURL('image/jpeg', 0.8));
                } catch (e) { fin(''); }
            };
            v.onerror = () => fin('');
            setTimeout(() => fin(''), 8000);
            v.src = u;
        });
    }
    // Video nền chưa tải xong: ẩn khung video, hiện vòng tải ở nền; xong thì cho video hiện lại
    let wpLoader = null;
    function setVideoLoading(on) {
        if (!wpLoader && on) {
            wpLoader = document.createElement('div');
            wpLoader.id = 'wp-video-loader';
            wpLoader.setAttribute('aria-hidden', 'true');
            wpLoader.appendChild(document.createElement('m3e-loader'));
            const l = ensureLayer();
            l.parentNode.insertBefore(wpLoader, l.nextSibling);
        }
        if (wpLoader) wpLoader.classList.toggle('show', !!on);
        if (wpVid) wpVid.classList.toggle('wp-loading', !!on);
    }
    // Trích 1 khung hình tĩnh (tối đa 160px) cho ô xem trước của ảnh động để không phải decode/chạy song song 2 bản trong Cài đặt
    async function animatedPoster(blob) {
        const animMime = await getAnimatedMime(blob);
        if (!animMime) return '';
        if (typeof window.ImageDecoder === 'function') {
            let dec = null;
            try {
                dec = new window.ImageDecoder({ data: await blob.arrayBuffer(), type: animMime });
                const res = await dec.decode({ frameIndex: 0 });
                const f = res && res.image;
                if (f) {
                    const r = Math.min(1, 160 / Math.max(f.displayWidth || f.codedWidth || 1, f.displayHeight || f.codedHeight || 1));
                    const cv = document.createElement('canvas');
                    cv.width = Math.max(1, Math.round((f.displayWidth || f.codedWidth || 1) * r));
                    cv.height = Math.max(1, Math.round((f.displayHeight || f.codedHeight || 1) * r));
                    cv.getContext('2d').drawImage(f, 0, 0, cv.width, cv.height);
                    try { f.close(); } catch (e) {}
                    return cv.toDataURL('image/jpeg', 0.8);
                }
            } catch (e) {}
            finally { try { if (dec && typeof dec.close === 'function') dec.close(); } catch (e) {} }
        }
        return new Promise((resolve) => {
            const u = URL.createObjectURL(blob), img = new Image();
            img.onload = () => {
                try {
                    const r = Math.min(1, 160 / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
                    const cv = document.createElement('canvas');
                    cv.width = Math.max(1, Math.round((img.naturalWidth || 1) * r));
                    cv.height = Math.max(1, Math.round((img.naturalHeight || 1) * r));
                    cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
                    URL.revokeObjectURL(u);
                    resolve(cv.toDataURL('image/jpeg', 0.8));
                } catch (e) { URL.revokeObjectURL(u); resolve(''); }
            };
            img.onerror = () => { URL.revokeObjectURL(u); resolve(''); };
            img.src = u;
        });
    }
    function showBlob(blob) {
        if (url) { try { URL.revokeObjectURL(url); } catch (e) {} }
        curBlob = blob || null;
        curPoster = '';
        if (isVideo(blob)) posterFromWallpaperVideo(blob).then((p) => p || videoPoster(blob)).then((p) => { if (curBlob === blob) { curPoster = p; syncUi(); } });
        else if (blob) animatedPoster(blob).then((p) => { if (curBlob === blob && p) { curPoster = p; syncUi(); } });
        url = blob ? URL.createObjectURL(blob) : null;
        hasImg = !!blob;
        const l = ensureLayer();
        l.style.backgroundImage = '';
        l.dataset.wpSrc = url || '';
        const vid = isVideo(blob);
        if (wpImg) {
            if (url && !vid) {
                wpImg.src = url;
                wpImg.style.display = 'block';
            } else {
                wpImg.removeAttribute('src');
                wpImg.style.display = 'none';
            }
        }
        if (wpVid) {
            if (url && vid) {
                setVideoLoading(true);
                wpVid.src = url;
                wpVid.style.display = 'block';
                syncVideoPlay();
            } else {
                try { wpVid.pause(); } catch (e) {}
                wpVid.removeAttribute('src');
                try { wpVid.load(); } catch (e) {}
                wpVid.style.display = 'none';
                setVideoLoading(false);
            }
        }
        l.style.opacity = hasImg ? String(opacity() / 100) : '0';
        applyBlur(blur());
        document.documentElement.classList.toggle('has-wallpaper', hasImg);
        syncFrame();
    }
    function reapplyColor() {
        try { if (typeof applyAccentColor === 'function') applyAccentColor(); } catch (e) {}
    }
    async function getAnimatedMime(blob) {
        if (!blob) return '';
        if (blob.type === 'image/gif' || /\.gif$/i.test(blob.name || '')) return 'image/gif';
        try {
            const head = new Uint8Array(await blob.slice(0, 4096).arrayBuffer());
            if (head.length >= 6) {
                const gifHdr = String.fromCharCode(head[0], head[1], head[2], head[3], head[4], head[5]);
                if (gifHdr === 'GIF87a' || gifHdr === 'GIF89a') return 'image/gif';
            }
            // Animated WebP: RIFF....WEBP với VP8X (cờ animation bit 1) hoặc chunk ANIM
            if (head.length >= 16) {
                const riff = String.fromCharCode(head[0], head[1], head[2], head[3]);
                const webp = String.fromCharCode(head[8], head[9], head[10], head[11]);
                if (riff === 'RIFF' && webp === 'WEBP') {
                    const chunk = String.fromCharCode(head[12], head[13], head[14], head[15]);
                    if (chunk === 'VP8X' && head.length >= 21 && (head[20] & 0x02)) return 'image/webp';
                    for (let i = 12; i + 4 <= head.length; i++) {
                        if (head[i] === 0x41 && head[i + 1] === 0x4E && head[i + 2] === 0x49 && head[i + 3] === 0x4D) return 'image/webp';
                    }
                }
            }
            // APNG: chữ ký PNG + chunk acTL trước IDAT
            if (head.length >= 8 && head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4E && head[3] === 0x47) {
                for (let i = 8; i + 4 <= head.length; i++) {
                    if (head[i] === 0x61 && head[i + 1] === 0x63 && head[i + 2] === 0x54 && head[i + 3] === 0x4C) return 'image/png';
                }
            }
        } catch (e) {}
        return '';
    }
    // Với ảnh động (GIF / WebP động / APNG): chỉ giải mã frame đầu tiên (index 0) để trích màu chủ đạo
    async function getColorSourceForBlob(blob, fallbackUrl) {
        if (isVideo(blob)) { const p = curPoster || await videoPoster(blob); return { src: p || fallbackUrl, revoke: null }; }
        const animMime = await getAnimatedMime(blob);
        if (!blob || !animMime) return { src: fallbackUrl, revoke: null };
        if (typeof window.ImageDecoder === 'function') {
            let dec = null;
            try {
                dec = new window.ImageDecoder({ data: await blob.arrayBuffer(), type: animMime });
                const res = await dec.decode({ frameIndex: 0 });
                const imgFrame = res && res.image;
                if (imgFrame) {
                    const cv = document.createElement('canvas');
                    cv.width = 48; cv.height = 48;
                    cv.getContext('2d').drawImage(imgFrame, 0, 0, 48, 48);
                    try { imgFrame.close(); } catch (e) {}
                    return { src: cv.toDataURL('image/png'), revoke: null };
                }
            } catch (e) {}
            finally { try { if (dec && typeof dec.close === 'function') dec.close(); } catch (e) {} }
        }
        const u0 = URL.createObjectURL(blob);
        return { src: u0, revoke: () => { try { URL.revokeObjectURL(u0); } catch (e) {} } };
    }
    async function updateSeed() {
        if (hasImg && accentOn()) {
            let hex = ls.get(K_HEX);
            if (!hex && url && typeof extractDominantColor === 'function') {
                const { src, revoke } = await getColorSourceForBlob(curBlob, url);
                try {
                    hex = await extractDominantColor(src);
                    if (hex) ls.set(K_HEX, hex);
                } finally { if (revoke) revoke(); }
            }
            window.__wallpaperSeed = hex || null;
        } else window.__wallpaperSeed = null;
        reapplyColor();
        syncUi();
    }

    // ---- xử lý ảnh tải lên ----
    async function toBlob(file) {
        if (/^video\//.test(file.type || '')) {
            if (file.size > MAX_VIDEO_BYTES) { const e = new Error('big'); e.size = file.size; throw e; }
            const blob = new Blob([file], { type: file.type });
            await new Promise((resolve, reject) => {
                const u = URL.createObjectURL(blob), v = document.createElement('video');
                const t = setTimeout(() => { URL.revokeObjectURL(u); reject(new Error('timeout')); }, 10000);
                v.preload = 'metadata'; v.muted = true;
                v.onloadedmetadata = () => {
                    clearTimeout(t); URL.revokeObjectURL(u);
                    if (!(v.videoWidth > 0 && v.videoHeight > 0)) return reject(new Error('novideo'));
                    if (isFinite(v.duration) && v.duration > MAX_VIDEO_SEC + 0.5) { const e = new Error('long'); e.dur = v.duration; return reject(e); }
                    resolve();
                };
                v.onerror = () => { clearTimeout(t); URL.revokeObjectURL(u); reject(new Error('vdecode')); };
                v.src = u;
            });
            return blob;
        }
        const animMime = await getAnimatedMime(file);
        if (animMime) {
            const buf = await file.arrayBuffer();
            const blob = new Blob([buf], { type: animMime });
            await new Promise((resolve, reject) => {
                const u = URL.createObjectURL(blob), img = new Image();
                img.onload = () => { URL.revokeObjectURL(u); resolve(); };
                img.onerror = () => { URL.revokeObjectURL(u); reject(new Error('decode')); };
                img.src = u;
            });
            return blob;
        }
        return new Promise((resolve, reject) => {
            const u = URL.createObjectURL(file), img = new Image();
            img.onload = () => {
                try {
                    const r = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
                    const w = Math.max(1, Math.round(img.naturalWidth * r)), h = Math.max(1, Math.round(img.naturalHeight * r));
                    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
                    cv.getContext('2d').drawImage(img, 0, 0, w, h);
                    cv.toBlob((b) => { URL.revokeObjectURL(u); b ? resolve(b) : reject(new Error('encode')); }, 'image/jpeg', 0.88);
                } catch (e) { URL.revokeObjectURL(u); reject(e); }
            };
            img.onerror = () => { URL.revokeObjectURL(u); reject(new Error('decode')); };
            img.src = u;
        });
    }
    const toast = (m, icon) => { try { if (typeof showToast === 'function') showToast(m, icon || 'check_circle', icon === 'error' ? 4500 : 2500); } catch (e) {} };

    async function setFromFile(file) {
        if (!file) return false;
        if (!/^(image|video)\//.test(file.type || 'image/')) { toast(tr('settings.wallpaper_notmedia', 'Tệp này không phải ảnh hoặc video.'), 'error'); return false; }
        try {
            const blob = await toBlob(file);
            await saveBlob(blob);
            ls.set(K_HAS, '1'); ls.del(K_HEX);
            showBlob(blob);
            await updateSeed();
            toast(tr('settings.wallpaper_done', 'Đã đặt hình nền.'));
            return true;
        } catch (e) {
            const m = e && e.message;
            let msg;
            if (m === 'big') msg = tr('settings.wallpaper_video_big', 'Video nặng {size} MB, tối đa 200 MB.').replace('{size}', (e.size / 1048576).toFixed(0));
            else if (m === 'long') msg = tr('settings.wallpaper_video_long', 'Video dài {dur} giây, tối đa 60 giây (1 phút).').replace('{dur}', Math.round(e.dur));
            else if (m === 'vdecode' || m === 'novideo' || m === 'timeout') msg = tr('settings.wallpaper_video_bad', 'Không đọc được video này (định dạng hoặc codec không được hỗ trợ).');
            else msg = tr('settings.wallpaper_bad', 'Không đọc được hình ảnh này.');
            toast(msg, 'error');
            return false;
        }
    }
    async function clearWallpaper() {
        try { await delBlob(); } catch (e) {}
        ls.del(K_HAS); ls.del(K_HEX);
        showBlob(null);
        window.__wallpaperSeed = null;
        reapplyColor();
        syncUi();
    }

    // ---- Android: WebView luôn tràn toàn màn hình (có hay không có hình nền); CSS (html.e2e) chừa chỗ cho thanh trạng thái / điều hướng ----
    let frameOn = false, frameCss = null;
    const bridge = () => { const b = window.AndroidBridge; return b && b.setEdgeToEdge && b.getFrameMetrics ? b : null; };
    function syncFrame() {
        const AB = bridge(); if (!AB) return;
        if (!frameOn) { frameOn = true; AB.setEdgeToEdge(true); }
        const root = document.documentElement;
        let m = null;
        try { m = JSON.parse(AB.getFrameMetrics()); } catch (e) {}
        const on = !!m;
        root.classList.toggle('e2e', on);
        if (!frameCss) { frameCss = document.createElement('style'); document.head.appendChild(frameCss); }
        const k = (window.devicePixelRatio || 1) * (parseFloat(getComputedStyle(root).zoom) || 1);
        const css = on ? `html.e2e{--sat:${(m[0] / k).toFixed(2)}px;--sab:${(m[1] / k).toFixed(2)}px}` : '';
        if (frameCss.textContent !== css) frameCss.textContent = css;
    }
    // app gọi lại sau khi đổi chế độ / xoay máy / bật bàn phím; đợi một nhịp để WebView đổi kích thước xong
    window.__onFrameInsets = () => { syncFrame(); setTimeout(syncFrame, 300); };
    window.addEventListener('resize', syncFrame);
    new MutationObserver(() => { if (frameOn) syncFrame(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['style'] });

    // ---- giao diện trong Cài đặt ----
    let ui = null;
    function syncUi() {
        if (!ui) return;
        ui.root.classList.toggle('has-img', hasImg);
        ui.more.classList.toggle('open', hasImg);
        ui.thumb.classList.toggle('is-video', hasImg && isVideo(curBlob));
        if (hasImg && url) { const th = (isVideo(curBlob) || curPoster) ? curPoster : url; ui.thumb.style.backgroundImage = th ? `url("${th}")` : ''; }
        ui.sw.selected = accentOn();
        ui.slider.value = opacity(); ui.val.textContent = opacity() + '%';
        ui.bslider.value = blur(); ui.bval.textContent = blur() + '%';
        const lock = hasImg && accentOn();
        const sel = document.getElementById('setting-accent');
        if (sel) { sel.disabled = lock; sel.style.opacity = lock ? '0.45' : ''; sel.style.pointerEvents = lock ? 'none' : ''; }
    }
    function bind() {
        const root = document.getElementById('wallpaper-setting');
        if (!root || ui) return;
        ui = {
            root,
            file: root.querySelector('#wallpaper-file'),
            up: root.querySelector('#wallpaper-upload'),
            thumb: root.querySelector('#wallpaper-thumb'),
            change: root.querySelector('#wallpaper-change'),
            del: root.querySelector('#wallpaper-remove'),
            more: root.querySelector('#wallpaper-more'),
            slider: root.querySelector('#wallpaper-opacity'),
            val: root.querySelector('#wallpaper-opacity-val'),
            bslider: root.querySelector('#wallpaper-blur'),
            bval: root.querySelector('#wallpaper-blur-val'),
            sw: root.querySelector('#setting-wallpaper-accent')
        };
        const openPicker = () => { ui.file.value = ''; ui.file.click(); };
        // Điện thoại: mở thẳng trình chọn ảnh. Máy tính: mở hộp thoại có khung kéo thả + nút Tải lên.
        const isPhone = () => document.documentElement.classList.contains('m-ui') || !!window.IS_ANDROID_APP || /iPhone|iPad|iPod|Mobi/i.test(navigator.userAgent || '');
        const dlg = document.getElementById('wallpaper-dialog'), drop = document.getElementById('wallpaper-drop');
        const pick = () => { if (!isPhone() && dlg && typeof dlg.show === 'function') dlg.show(); else openPicker(); };
        const sheet = document.getElementById('wp-busy-sheet');
        let sheetT = 0;
        const busy = (on) => {
            if (isPhone() || !dlg || !drop) {
                if (!sheet) return;
                clearTimeout(sheetT);
                if (on) { sheet.classList.add('open'); requestAnimationFrame(() => requestAnimationFrame(() => sheet.classList.add('show'))); }
                else { sheet.classList.remove('show'); sheetT = setTimeout(() => sheet.classList.remove('open'), 520); }
            } else drop.classList.toggle('busy', on);   // PC: khung chọn ảnh hiện vòng tải
        };
        const apply = async (f) => {
            busy(true);
            let ok = false;
            try { ok = await setFromFile(f); } finally { busy(false); }
            if (ok && dlg && dlg.open) dlg.close();
        };
        if (dlg && drop) {
            drop.addEventListener('click', openPicker);   // nút Tải lên nằm trong khung nên dùng chung sự kiện này
            document.getElementById('wallpaper-dialog-cancel').addEventListener('click', () => dlg.close());
            // chặn sự kiện lan lên window, nếu không ảnh thả vào sẽ bị nạp như tệp nhạc
            ['dragenter', 'dragover'].forEach((t) => dlg.addEventListener(t, (e) => { e.preventDefault(); e.stopPropagation(); drop.classList.add('over'); }));
            dlg.addEventListener('dragleave', (e) => { if (!dlg.contains(e.relatedTarget)) drop.classList.remove('over'); });
            dlg.addEventListener('drop', (e) => {
                e.preventDefault(); e.stopPropagation(); drop.classList.remove('over');
                const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
                if (f) apply(f);
            });
            dlg.addEventListener('close', () => drop.classList.remove('over'));
        }
        ui.up.addEventListener('click', pick);
        ui.thumb.addEventListener('click', pick);
        ui.change.addEventListener('click', pick);
        ui.del.addEventListener('click', clearWallpaper);
        ui.file.addEventListener('change', () => { const f = ui.file.files && ui.file.files[0]; if (f) apply(f); });
        const setVal = () => { const v = Math.round(ui.slider.value); if (!isNaN(v)) ui.val.textContent = v + '%'; };
        ui.slider.addEventListener('input', () => { setVal(); if (layer && hasImg) layer.style.opacity = String(ui.slider.value / 100); });
        ui.slider.addEventListener('change', () => { ls.set(K_OP, String(Math.round(ui.slider.value))); setVal(); });
        const setB = () => { const v = Math.round(ui.bslider.value); if (!isNaN(v)) ui.bval.textContent = v + '%'; };
        ui.bslider.addEventListener('input', () => { setB(); applyBlur(ui.bslider.value); });
        ui.bslider.addEventListener('change', () => { ls.set(K_BL, String(Math.round(ui.bslider.value))); setB(); });
        ui.sw.addEventListener('change', () => { ls.set(K_ACC, ui.sw.selected ? 'true' : 'false'); updateSeed(); });
        setVal(); setB(); syncUi();
        // md-slider có thể chưa được định nghĩa lúc này -> đặt lại giá trị khi đã sẵn sàng
        if (window.customElements && customElements.whenDefined) customElements.whenDefined('md-slider').then(() => { ui.slider.value = opacity(); ui.bslider.value = blur(); });
    }

    // ---- khởi động ----
    (async function init() {
        // dùng màu đã trích sẵn để không bị nháy màu khi mở app
        if (ls.get(K_HAS) === '1' && accentOn() && ls.get(K_HEX)) { window.__wallpaperSeed = ls.get(K_HEX); reapplyColor(); }
        bind();
        syncFrame();
        if (ls.get(K_HAS) !== '1') { syncUi(); return; }
        try {
            const blob = await loadBlob();
            if (blob) { showBlob(blob); await updateSeed(); }
            else { ls.del(K_HAS); window.__wallpaperSeed = null; reapplyColor(); syncUi(); }
        } catch (e) { syncUi(); }
    })();
    window.addEventListener('storage', (e) => { if (e.key === K_OP && layer && hasImg) layer.style.opacity = String(opacity() / 100); });
})();
