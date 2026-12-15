/* Mở rộng window.__mcpSettingsApi (js/07) để get_settings / update_settings phản ánh ĐÚNG các mục có thật trong Cài đặt.
   Mỗi khoá ánh xạ tới một control thật trong Settings và đi qua chính trình xử lý sự kiện của control đó (cùng đường với khi người dùng bấm tay). */
(function () {
    'use strict';
    var base = window.__mcpSettingsApi;
    if (!base) return;
    var $ = function (id) { return document.getElementById(id); };

    // key -> { id, type: switch|checkbox|select|slider|text }
    var REG = {
        seasonalEvents: { id: 'setting-seasonal-events', type: 'switch' },
        seasonalSeason: { id: 'setting-seasonal-season', type: 'switch' },
        seasonalSplash: { id: 'setting-seasonal-splash', type: 'switch' },
        wallpaperOpacity: { id: 'wallpaper-opacity', type: 'slider' },
        wallpaperBlur: { id: 'wallpaper-blur', type: 'slider' },
        wallpaperAccent: { id: 'setting-wallpaper-accent', type: 'switch' },
        fontScaleSync: { id: 'setting-font-scale-sync', type: 'checkbox' },
        font: { id: 'setting-font', type: 'select' },
        showPipLyric: { id: 'setting-pip-lyric', type: 'switch', pcOnly: true },
        showFullscreenLyric: { id: 'setting-fs-lyric', type: 'switch', pcOnly: true },
        minDurationSeconds: { id: 'lib-min-dur', type: 'slider' },
        minTracksPerGroup: { id: 'lib-min-tracks', type: 'slider' },
        artCacheMb: { id: 'lib-art-cache', type: 'slider' },
        autoScanLrc: { id: 'lib-auto-scan-lrc', type: 'switch' },
        scanNomedia: { id: 'lib-scan-nomedia', type: 'switch' },
        lyricsPriority: { id: 'lib-lyrics-priority', type: 'select' },
        extractTitle: { id: 'lib-extract-title', type: 'switch' },
        groupAlbumArtist: { id: 'lib-group-album-artist', type: 'switch' },
        charDelimiters: { id: 'lib-char-delims', type: 'text' },
        wordDelimiters: { id: 'lib-word-delims', type: 'text' }
    };
    var MIXER = {
        preampDb: { id: 'mixer-preamp', type: 'slider' },
        balance: { id: 'mixer-balance', type: 'slider' },
        equalizerOn: { id: 'mixer-eq-on', type: 'switch' },
        preset: { id: 'mixer-preset', type: 'select' },
        mono: { id: 'mixer-mono', type: 'switch' },
        compressor: { id: 'mixer-comp', type: 'switch' }
    };
    var BASE_KEYS = ['language', 'theme', 'accent', 'dynamicAccent', 'showMainLyric', 'wakeLockEnabled', 'perfPreset', 'perf', 'uiScale', 'fontScale'];
    var PC_ONLY_BASE = ['wakeLockEnabled'];
    var A11Y_KEYS = ['motion', 'contrast', 'cues', 'targets', 'transparency', 'announce'];
    function isMobileUi() {
        return !!(window.IS_ANDROID_APP || document.documentElement.classList.contains('m-ui'));
    }
    function isKeyAvailable(k) {
        if (!isMobileUi()) return true;
        if (PC_ONLY_BASE.indexOf(k) >= 0) return false;
        if (REG[k] && REG[k].pcOnly) return false;
        return true;
    }

    function readCtl(d) {
        var el = $(d.id);
        if (!el) return undefined;
        if (d.type === 'switch') return !!el.selected;
        if (d.type === 'checkbox') return !!el.checked;
        if (d.type === 'slider') return +el.value;
        return el.value;
    }
    function fire(el, names) { names.forEach(function (n) { el.dispatchEvent(new Event(n, { bubbles: true })); }); }
    function writeCtl(d, v) {
        var el = $(d.id);
        if (!el) return 'Mục này không có trên thiết bị / giao diện hiện tại';
        if (d.type === 'switch' || d.type === 'checkbox') {
            if (typeof v !== 'boolean') return 'Cần giá trị true/false';
            if (el.disabled) return 'Mục đang bị khoá bởi một cài đặt khác';
            if (d.type === 'switch') { if (!!el.selected !== v) { el.selected = v; fire(el, ['input', 'change']); } }
            else if (!!el.checked !== v) { el.checked = v; fire(el, ['input', 'change']); }
            return null;
        }
        if (d.type === 'slider') {
            var n = Number(v);
            if (!isFinite(n)) return 'Cần một số';
            var mn = el.min !== '' && el.min != null ? +el.min : -Infinity, mx = el.max !== '' && el.max != null ? +el.max : Infinity, st = +el.step || 1;
            n = Math.min(mx, Math.max(mn, n));
            n = (isFinite(mn) ? mn : 0) + Math.round((n - (isFinite(mn) ? mn : 0)) / st) * st;
            if (el.disabled) return 'Mục đang bị khoá bởi một cài đặt khác';
            if (+el.value !== n) { el.value = n; fire(el, ['input', 'change']); }
            return null;
        }
        if (d.type === 'select') {
            var opts = Array.prototype.map.call(el.querySelectorAll('md-select-option'), function (o) { return o.value || o.getAttribute('value') || ''; });
            if (opts.length && opts.indexOf(String(v)) < 0) return 'Giá trị không hợp lệ, chọn một trong: ' + opts.join(', ');
            if (el.value !== String(v)) { el.value = String(v); fire(el, ['input', 'change']); }
            return null;
        }
        if (typeof v !== 'string') return 'Cần một chuỗi';
        if (el.value !== v) { el.value = v; fire(el, ['input', 'change']); }
        return null;
    }
    function options(id) {
        var el = $(id);
        return el ? Array.prototype.map.call(el.querySelectorAll('md-select-option'), function (o) { return o.value || o.getAttribute('value') || ''; }) : [];
    }

    var baseGet = base.get, baseUpdate = base.update;

    base.get = function () {
        var out = baseGet.apply(base, arguments) || {};
        if (isMobileUi()) {
            PC_ONLY_BASE.forEach(function (k) { delete out[k]; });
        }
        Object.keys(REG).forEach(function (k) {
            if (!isKeyAvailable(k)) return;
            var v = readCtl(REG[k]);
            if (v !== undefined) out[k] = v;
        });
        var mixer = {}, has = false;
        Object.keys(MIXER).forEach(function (k) { var v = readCtl(MIXER[k]); if (v !== undefined) { mixer[k] = v; has = true; } });
        var eq = [0, 1, 2, 3, 4].map(function (i) { return readCtl({ id: 'mixer-eq-' + i, type: 'slider' }); });
        if (eq.every(function (x) { return x !== undefined; })) { mixer.equalizerBandsDb = eq; has = true; }
        if (has) out.mixer = mixer;
        try {
            if (window.__a11y) {
                var a = Object.assign({}, window.__a11y.get()), st = window.__a11y.state();
                a.motion = !!st.motion;
                out.accessibility = a;
            }
        } catch (e) {}
        out.options = { font: options('setting-font'), lyricsPriority: options('lib-lyrics-priority'), mixerPreset: options('mixer-preset'), accent: options('setting-accent') };
        return out;
    };

    base.update = function (patch) {
        if (!patch || typeof patch !== 'object') return base.get();
        // Phần cũ do js/07 xử lý
        var basePatch = {};
        var applied = [];
        BASE_KEYS.forEach(function (k) {
            if (k in patch && isKeyAvailable(k)) {
                basePatch[k] = patch[k];
                applied.push(k);
            }
        });
        if (Object.keys(basePatch).length) baseUpdate.call(base, basePatch);

        var errors = {}, unknown = [];

        Object.keys(patch).forEach(function (k) {
            if (k === 'mixer' || k === 'accessibility') return;
            if (BASE_KEYS.indexOf(k) >= 0) {
                if (!isKeyAvailable(k)) unknown.push(k);
                return;
            }
            if (REG[k] && isKeyAvailable(k)) {
                var e = writeCtl(REG[k], patch[k]);
                if (e) errors[k] = e; else applied.push(k);
            } else unknown.push(k);
        });
        if (patch.mixer && typeof patch.mixer === 'object') {
            Object.keys(patch.mixer).forEach(function (k) {
                var key = 'mixer.' + k;
                if (MIXER[k]) { var e = writeCtl(MIXER[k], patch.mixer[k]); if (e) errors[key] = e; else applied.push(key); }
                else if (k === 'equalizerBandsDb') {
                    var arr = patch.mixer[k];
                    if (!Array.isArray(arr) || arr.length !== 5) { errors[key] = 'Cần mảng 5 số (dB) cho 5 dải tần'; return; }
                    var bad = null;
                    arr.forEach(function (v, i) { var e = writeCtl({ id: 'mixer-eq-' + i, type: 'slider' }, v); if (e) bad = e; });
                    if (bad) errors[key] = bad; else applied.push(key);
                } else unknown.push(key);
            });
        }
        if (patch.accessibility && typeof patch.accessibility === 'object' && window.__a11y) {
            Object.keys(patch.accessibility).forEach(function (k) {
                var key = 'accessibility.' + k;
                if (A11Y_KEYS.indexOf(k) < 0) { unknown.push(key); return; }
                if (typeof patch.accessibility[k] !== 'boolean') { errors[key] = 'Cần giá trị true/false'; return; }
                try { window.__a11y.set(k, patch.accessibility[k]); applied.push(key); } catch (e) { errors[key] = String(e && e.message || e); }
            });
        }
        var res = base.get();
        res.result = { applied: applied, errors: errors, unknownKeys: unknown };
        if (unknown.length) res.result.note = 'Các khoá này không tồn tại trong Cài đặt của app nên đã bị bỏ qua.';
        return res;
    };
})();
