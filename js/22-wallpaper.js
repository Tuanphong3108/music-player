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
    const DB = 'mp_wallpaper', STORE = 'kv', KEY = 'img', MAX_SIDE = 1920;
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

    // ---- lớp hình nền ----
    let layer = null, url = null, hasImg = false;
    const opacity = () => { const v = parseInt(ls.get(K_OP), 10); return isNaN(v) ? 60 : Math.min(100, Math.max(0, v)); };
    const blur = () => { const v = parseInt(ls.get(K_BL), 10); return isNaN(v) ? 0 : Math.min(100, Math.max(0, v)); };
    function applyBlur(p) {
        if (!layer) return;
        layer.style.filter = p > 0 ? `blur(${(p * 0.4).toFixed(1)}px)` : '';
        layer.style.transform = p > 0 ? `scale(${(1 + p * 0.0015).toFixed(3)})` : '';   // phóng nhẹ để viền không bị lộ
    }
    const accentOn = () => ls.get(K_ACC) === 'true';
    function ensureLayer() {
        if (layer) return layer;
        layer = document.createElement('div');
        layer.id = 'custom-wallpaper';
        layer.setAttribute('aria-hidden', 'true');
        const amb = document.querySelector('.ambient-bg');
        if (amb && amb.parentNode) amb.parentNode.insertBefore(layer, amb.nextSibling); else document.body.insertBefore(layer, document.body.firstChild);
        return layer;
    }
    function showBlob(blob) {
        if (url) { try { URL.revokeObjectURL(url); } catch (e) {} }
        url = blob ? URL.createObjectURL(blob) : null;
        hasImg = !!blob;
        const l = ensureLayer();
        l.style.backgroundImage = url ? `url("${url}")` : '';
        l.style.opacity = hasImg ? String(opacity() / 100) : '0';
        applyBlur(blur());
        document.documentElement.classList.toggle('has-wallpaper', hasImg);
        queueFrame();
    }
    function reapplyColor() {
        try { if (typeof applyAccentColor === 'function') applyAccentColor(); } catch (e) {}
    }
    async function updateSeed() {
        if (hasImg && accentOn()) {
            let hex = ls.get(K_HEX);
            if (!hex && url && typeof extractDominantColor === 'function') {
                hex = await extractDominantColor(url);
                if (hex) ls.set(K_HEX, hex);
            }
            window.__wallpaperSeed = hex || null;
        } else window.__wallpaperSeed = null;
        reapplyColor();
        syncUi();
    }

    // ---- xử lý ảnh tải lên ----
    function toBlob(file) {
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
    const toast = (m, icon) => { try { if (typeof showToast === 'function') showToast(m, icon || 'check_circle', 2500); } catch (e) {} };

    async function setFromFile(file) {
        if (!file || !/^image\//.test(file.type || 'image/')) { toast(tr('settings.wallpaper_bad', 'Không đọc được hình ảnh này.'), 'error'); return false; }
        try {
            const blob = await toBlob(file);
            await saveBlob(blob);
            ls.set(K_HAS, '1'); ls.del(K_HEX);
            showBlob(blob);
            await updateSeed();
            toast(tr('settings.wallpaper_done', 'Đã đặt hình nền.'));
            return true;
        } catch (e) { toast(tr('settings.wallpaper_bad', 'Không đọc được hình ảnh này.'), 'error'); return false; }
    }
    async function clearWallpaper() {
        try { await delBlob(); } catch (e) {}
        ls.del(K_HAS); ls.del(K_HEX);
        showBlob(null);
        window.__wallpaperSeed = null;
        reapplyColor();
        syncUi();
    }

    // ---- khung app Android: cho hình nền tràn ra sau thanh trạng thái / điều hướng ----
    // Trang chỉ vẽ trong WebView (giữa 2 thanh), nên: (1) kéo các lớp nền ra đúng cỡ toàn màn hình,
    // (2) dựng lại y hệt nền đó bằng canvas rồi gửi cho app vẽ phía sau 2 thanh.
    let frameTimer = null, frameSent = false, frameImgEl = null;
    const bridge = () => { const b = window.AndroidBridge; return b && b.setFrameImage && b.getFrameMetrics ? b : null; };
    const stretch = (el, m, k) => { if (el) { el.style.left = m ? `${-m[0] * k}px` : ''; el.style.top = m ? `${-m[1] * k}px` : ''; el.style.right = m ? `${-m[2] * k}px` : ''; el.style.bottom = m ? `${-m[3] * k}px` : ''; } };
    function queueFrame() { if (!bridge()) return; clearTimeout(frameTimer); frameTimer = setTimeout(() => { renderFrame().catch(() => {}); }, 250); }
    async function renderFrame() {
        const AB = bridge(); if (!AB) return;
        const amb = document.querySelector('.ambient-bg');
        if (!hasImg || !url) {
            stretch(layer, null); stretch(amb, null);
            if (frameSent) { AB.setFrameImage('', false, false); frameSent = false; }
            return;
        }
        const m = JSON.parse(AB.getFrameMetrics() || 'null');
        if (!m || !m[4] || !m[5]) return;
        const zoom = parseFloat(getComputedStyle(document.documentElement).zoom) || 1, dpr = window.devicePixelRatio || 1;
        stretch(layer, m, 1 / (dpr * zoom)); stretch(amb, m, 1 / (dpr * zoom));
        const src = url;
        if (!frameImgEl || frameImgEl.src !== src) { frameImgEl = new Image(); frameImgEl.src = src; }
        await frameImgEl.decode();
        if (src !== url) return;
        const q = 0.5, w = Math.round(m[4] * q), h = Math.round(m[5] * q);
        const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
        const g = cv.getContext('2d');
        g.fillStyle = getComputedStyle(document.body.parentElement).backgroundColor; g.fillRect(0, 0, w, h);
        const cols = amb ? (getComputedStyle(amb).backgroundImage.match(/rgba?\([^)]*\)/g) || []) : [];
        if (cols.length === 3) {
            const cx = w * 0.8, cy = h * 0.2, rg = g.createRadialGradient(cx, cy, 0, cx, cy, Math.hypot(cx, h - cy));
            rg.addColorStop(0, cols[0]); rg.addColorStop(0.6, cols[1]); rg.addColorStop(1, cols[2]);
            g.fillStyle = rg; g.fillRect(0, 0, w, h);
        }
        const p = blur(), z = p > 0 ? 1 + p * 0.0015 : 1;
        const s = Math.max(w / frameImgEl.naturalWidth, h / frameImgEl.naturalHeight) * z;
        const dw = frameImgEl.naturalWidth * s, dh = frameImgEl.naturalHeight * s;
        g.globalAlpha = opacity() / 100;
        if (p > 0) g.filter = `blur(${(p * 0.4 * zoom * dpr * q).toFixed(1)}px)`;
        g.drawImage(frameImgEl, (w - dw) / 2, (h - dh) / 2, dw, dh);
        g.filter = 'none'; g.globalAlpha = 1;
        // icon thanh hệ thống tối hay sáng tuỳ độ sáng của dải ảnh nằm sau nó
        const isLight = (y, bh) => {
            const d = g.getImageData(0, Math.max(0, y), w, Math.max(1, bh)).data; let sum = 0, n = 0;
            for (let i = 0; i < d.length; i += 64) { sum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; n++; }
            return sum / n > 140;
        };
        const th = Math.round(m[1] * q), bh = Math.round(m[3] * q);
        AB.setFrameImage(cv.toDataURL('image/jpeg', 0.85), isLight(0, th), isLight(h - bh, bh));
        frameSent = true;
    }
    window.__onFrameInsets = queueFrame;
    window.addEventListener('resize', queueFrame);
    new MutationObserver(queueFrame).observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'class', 'data-theme'] });

    // ---- giao diện trong Cài đặt ----
    let ui = null;
    function syncUi() {
        if (!ui) return;
        ui.root.classList.toggle('has-img', hasImg);
        ui.more.classList.toggle('open', hasImg);
        if (hasImg && url) ui.thumb.style.backgroundImage = `url("${url}")`;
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
        const apply = async (f) => { if (await setFromFile(f) && dlg && dlg.open) dlg.close(); };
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
        ui.slider.addEventListener('change', () => { ls.set(K_OP, String(Math.round(ui.slider.value))); setVal(); queueFrame(); });
        const setB = () => { const v = Math.round(ui.bslider.value); if (!isNaN(v)) ui.bval.textContent = v + '%'; };
        ui.bslider.addEventListener('input', () => { setB(); applyBlur(ui.bslider.value); });
        ui.bslider.addEventListener('change', () => { ls.set(K_BL, String(Math.round(ui.bslider.value))); setB(); queueFrame(); });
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
        if (ls.get(K_HAS) !== '1') { syncUi(); return; }
        try {
            const blob = await loadBlob();
            if (blob) { showBlob(blob); await updateSeed(); }
            else { ls.del(K_HAS); window.__wallpaperSeed = null; reapplyColor(); syncUi(); }
        } catch (e) { syncUi(); }
    })();
    window.addEventListener('storage', (e) => { if (e.key === K_OP && layer && hasImg) layer.style.opacity = String(opacity() / 100); });
})();
