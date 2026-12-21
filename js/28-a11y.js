// Hỗ trợ tiếp cận (theo bộ kỹ năng mgifford/accessibility-skills: user-personalization, keyboard, touch-pointer, aria-live-regions, color-contrast)
// - Mỗi tuỳ chọn là một "chiều" độc lập, lưu an toàn (allowlist, try/catch, khoá có phiên bản), "Mặc định" = theo hệ thống.
// - Bổ sung cho cài đặt hệ thống (TalkBack, cỡ chữ, tương phản...), không thay thế và không chặn zoom.
(function () {
    'use strict';
    var KEY = 'a11y_prefs_v1';
    var DEFAULTS = { motion: false, contrast: false, cues: false, targets: false, transparency: false, announce: true };
    var root = document.documentElement;
    var prefs = load();

    function load() {
        var p = Object.assign({}, DEFAULTS);
        try {
            var o = JSON.parse(localStorage.getItem(KEY) || 'null');
            if (o && typeof o === 'object') Object.keys(DEFAULTS).forEach(function (k) { if (typeof o[k] === 'boolean') p[k] = o[k]; });
        } catch (e) {}
        return p;
    }
    function save() { try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch (e) {} }

    var mqContrast = window.matchMedia ? matchMedia('(prefers-contrast: more)') : null;
    function applyAttrs() {
        var more = prefs.contrast || !!(mqContrast && mqContrast.matches);
        if (more) root.setAttribute('data-a11y-contrast', 'more'); else root.removeAttribute('data-a11y-contrast');
        root.toggleAttribute('data-a11y-cues', !!prefs.cues);
        root.toggleAttribute('data-a11y-targets', !!prefs.targets);
    }
    if (mqContrast && mqContrast.addEventListener) mqContrast.addEventListener('change', applyAttrs);

    // Giảm chuyển động / giảm trong suốt dùng chung bộ máy "Hiệu năng & hiệu ứng" sẵn có để hai nơi luôn đồng bộ
    function perfReady() { try { return typeof settings !== 'undefined' && settings && settings.perf && typeof applyMotionEffectSettings === 'function'; } catch (e) { return false; } }
    function writePerf() {
        try { localStorage.setItem('settings_perf', JSON.stringify(settings.perf)); } catch (e) {}
        try { applyMotionEffectSettings(); } catch (e) {}
        try { if (typeof window.__syncPerfUI === 'function') window.__syncPerfUI(); } catch (e) {}
    }
    function setMotion(on) {
        if (!perfReady()) return;
        if (on) { settings.perf.motionSystem = false; settings.perf.motion = false; }
        else { settings.perf.motionSystem = true; settings.perf.motion = true; }
        writePerf();
    }
    function setTransparency(on) {
        if (!perfReady()) return;
        settings.perf.glass = !on;
        writePerf();
    }
    function motionIsReduced() { return document.documentElement.classList.contains('reduce-motion'); }
    function glassIsOff() { return document.documentElement.classList.contains('no-glass'); }

    function set(k, v) {
        if (!(k in DEFAULTS)) return;
        prefs[k] = !!v;
        if (k === 'motion') setMotion(prefs.motion);
        else if (k === 'transparency') setTransparency(prefs.transparency);
        save(); applyAttrs(); syncUI();
    }
    // Áp cấu hình từ màn hình Getting Started (chỉ các chiều được truyền vào)
    function applyConfig(cfg) {
        if (!cfg || typeof cfg !== 'object') return;
        Object.keys(DEFAULTS).forEach(function (k) { if (typeof cfg[k] === 'boolean') set(k, cfg[k]); });
    }
    function reset() {
        prefs = Object.assign({}, DEFAULTS);
        setMotion(false); setTransparency(false);
        save(); applyAttrs(); syncUI();
    }

    // ---- UI trong Cài đặt ----
    var IDS = { motion: 'a11y-motion', contrast: 'a11y-contrast', cues: 'a11y-cues', targets: 'a11y-targets', transparency: 'a11y-transparency', announce: 'a11y-announce' };
    function syncUI() {
        Object.keys(IDS).forEach(function (k) {
            var el = document.getElementById(IDS[k]);
            if (!el) return;
            var v = prefs[k];
            if (k === 'motion') v = motionIsReduced();
            if (k === 'transparency') v = glassIsOff();
            if (el.selected !== v) el.selected = v;
        });
    }
    function bindUI() {
        Object.keys(IDS).forEach(function (k) {
            var el = document.getElementById(IDS[k]);
            if (!el || el.__a11yBound) return;
            el.__a11yBound = true;
            el.addEventListener('change', function () {
                if (el.selected === (k === 'motion' ? motionIsReduced() : k === 'transparency' ? glassIsOff() : prefs[k])) return;
                set(k, el.selected);
            });
        });
        var rb = document.getElementById('a11y-reset');
        if (rb && !rb.__a11yBound) {
            rb.__a11yBound = true;
            rb.addEventListener('click', function () {
                reset();
                try { var tr = window.__tr && window.__tr('a11y.reset_done'); if (typeof window.showToast === 'function') window.showToast(tr || 'Done'); } catch (e) {}
                announce(((window.__tr && window.__tr('a11y.reset_done')) || 'Accessibility options reset'), true);
            });
        }
        syncUI();
    }
    // Đồng bộ lại khi mở Cài đặt hoặc khi đổi ở mục Hiệu năng
    document.addEventListener('change', function (e) { if (e.target && /^perf-/.test(e.target.id || '')) setTimeout(syncUI, 0); }, true);
    document.addEventListener('click', function (e) { if (e.target && e.target.closest && e.target.closest('#settings-dialog, #settings-overlay')) setTimeout(syncUI, 60); }, true);

    // ---- Vùng thông báo cho trình đọc màn hình (role=status, polite) ----
    var live = document.createElement('div');
    live.id = 'a11y-live';
    live.className = 'a11y-sr-only';
    live.setAttribute('role', 'status');
    live.setAttribute('aria-live', 'polite');
    live.setAttribute('aria-atomic', 'true');
    function mountLive() { if (!live.isConnected && document.body) document.body.appendChild(live); }
    var lastMsg = '', liveTimer = 0;
    function announce(msg, force) {
        if (!msg || (!prefs.announce && !force)) return;
        mountLive();
        if (msg === lastMsg && !force) return;
        lastMsg = msg;
        clearTimeout(liveTimer);
        liveTimer = setTimeout(function () { live.textContent = msg; }, 50);
    }
    window.__a11yAnnounce = announce;

    // Đọc tên bài khi đổi bài (không đọc lại khi cùng bài)
    var lastTrack = '';
    function trackChanged() {
        try {
            if (typeof playlist === 'undefined' || typeof currentIndex === 'undefined' || currentIndex < 0) return;
            var tr = playlist[currentIndex];
            if (!tr) return;
            var id = (tr.nativeId || tr.name || '') + '|' + currentIndex;
            if (id === lastTrack) return;
            lastTrack = id;
            var curL = localStorage.getItem('settings_language') || root.lang || 'vi';
            var pfx = curL === 'zh-TW' ? '正在播放：' : (curL === 'zh-CN' || /^zh/i.test(curL)) ? '正在播放：' : /^en/i.test(curL) ? 'Now playing: ' : 'Đang phát: ';
            var sep = (curL === 'zh-TW' || curL === 'zh-CN' || /^zh/i.test(curL) || /^vi/i.test(curL)) ? ' — ' : ' by ';
            announce(pfx + (tr.name || '') + (tr.artist ? sep + tr.artist : ''));
        } catch (e) {}
    }
    function bindAudio() {
        try { if (typeof audio !== 'undefined' && audio.addEventListener) audio.addEventListener('loadedmetadata', function () { setTimeout(trackChanged, 400); }); } catch (e) {}
    }

    // ---- Tên truy cập cho nút chỉ có biểu tượng + ẩn chữ ligature của icon khỏi trình đọc màn hình ----
    var NAMES = {
        play_arrow: ['Phát', 'Play', '播放', '播放'], pause: ['Tạm dừng', 'Pause', '暂停', '暫停'], skip_next: ['Bài tiếp theo', 'Next', '下一首', '下一首'], skip_previous: ['Bài trước', 'Previous', '上一首', '上一首'],
        shuffle: ['Phát ngẫu nhiên', 'Shuffle', '随机播放', '隨機播放'], repeat: ['Lặp lại', 'Repeat', '循环播放', '循環播放'], repeat_one: ['Lặp một bài', 'Repeat one', '单曲循环', '單曲循環'], close: ['Đóng', 'Close', '关闭', '關閉'],
        arrow_back: ['Quay lại', 'Back', '返回', '返回'], more_vert: ['Tuỳ chọn khác', 'More options', '更多选项', '更多選項'], more_horiz: ['Tuỳ chọn khác', 'More options', '更多选项', '更多選項'], queue_music: ['Danh sách phát', 'Queue', '播放队列', '播放佇列'],
        expand_more: ['Thu gọn', 'Collapse', '收起', '收合'], keyboard_arrow_down: ['Thu gọn', 'Collapse', '收起', '收合'], expand_less: ['Mở rộng', 'Expand', '展开', '展開'], favorite: ['Yêu thích', 'Like', '喜欢', '喜歡'], favorite_border: ['Yêu thích', 'Like', '喜欢', '喜歡'],
        search: ['Tìm kiếm', 'Search', '搜索', '搜尋'], add: ['Thêm', 'Add', '添加', '新增'], delete: ['Xoá', 'Delete', '删除', '刪除'], edit: ['Sửa', 'Edit', '编辑', '編輯'], settings: ['Cài đặt', 'Settings', '设置', '設定'], lyrics: ['Lời bài hát', 'Lyrics', '歌词', '歌詞'],
        volume_up: ['Âm lượng', 'Volume', '音量', '音量'], volume_off: ['Bật tiếng', 'Unmute', '取消静音', '取消靜音'], check: ['Xong', 'Done', '完成', '完成'], refresh: ['Làm mới', 'Refresh', '刷新', '重新整理'], share: ['Chia sẻ', 'Share', '分享', '分享'],
        fullscreen: ['Toàn màn hình', 'Fullscreen', '全屏', '全螢幕'], fullscreen_exit: ['Thoát toàn màn hình', 'Exit fullscreen', '退出全屏', '退出全螢幕'], headphones: ['Thiết bị phát', 'Output device', '输出设备', '輸出裝置'],
        sort: ['Sắp xếp', 'Sort', '排序', '排序'], remove: ['Bớt', 'Decrease', '减少', '減少'], restart_alt: ['Đặt lại', 'Reset', '重置', '重設'], download: ['Tải xuống', 'Download', '下载', '下載'], info: ['Thông tin', 'Info', '信息', '資訊'],
        bedtime: ['Hẹn giờ ngủ', 'Sleep timer', '睡眠定时', '睡眠定時'], speed: ['Tốc độ', 'Speed', '播放速度', '播放速度'], menu: ['Menu', 'Menu', '菜单', '選單'], home: ['Trang chủ', 'Home', '首页', '首頁'], clear: ['Xoá', 'Clear', '清除', '清除']
    };
    function nameFor(icon) {
        var n = NAMES[icon]; if (!n) return '';
        var l = localStorage.getItem('settings_language') || root.lang || 'vi';
        return l === 'zh-TW' ? n[3] : (l === 'zh-CN' || /^zh/i.test(l)) ? n[2] : /^en/i.test(l) ? n[1] : n[0];
    }
    var ICON_SEL = '.material-symbols-rounded, .ms, [class*="material-symbols"]';
    function labelOne(btn) {
        if (btn.__a11yDone) return;
        if (btn.hasAttribute('aria-label') || btn.hasAttribute('aria-labelledby')) { btn.__a11yDone = true; return; }
        var icons = btn.querySelectorAll(ICON_SEL), iconText = '';
        var clone = btn.textContent.trim();
        if (icons.length) { iconText = Array.prototype.map.call(icons, function (i) { return i.textContent.trim(); }).join(' '); }
        var visible = clone;
        if (iconText) visible = clone.replace(iconText, '').trim();
        if (visible) { btn.__a11yDone = true; return; }       // có chữ hiển thị: đã có tên
        var t = btn.getAttribute('title') || btn.getAttribute('data-tooltip');
        var nm = t || (icons.length === 1 ? nameFor(iconText) : '');
        if (nm) { btn.setAttribute('aria-label', nm); btn.__a11yDone = true; }
    }
    function hideIcons(scope) {
        scope.querySelectorAll(ICON_SEL).forEach(function (i) { if (!i.hasAttribute('aria-hidden')) i.setAttribute('aria-hidden', 'true'); });
    }
    var BTN_SEL = 'button, [role="button"], md-icon-button, md-filled-icon-button, md-filled-tonal-icon-button, md-outlined-icon-button';
    function scan(scope) {
        if (!scope || scope.nodeType !== 1) return;
        try {
            if (scope.matches && scope.matches(BTN_SEL)) labelOne(scope);
            scope.querySelectorAll(BTN_SEL).forEach(labelOne);
            if (scope.matches && scope.matches(ICON_SEL)) { if (!scope.hasAttribute('aria-hidden')) scope.setAttribute('aria-hidden', 'true'); }
            hideIcons(scope);
        } catch (e) {}
    }
    var pending = new Set(), scanTimer = 0;
    function queue(n) {
        pending.add(n);
        if (scanTimer) return;
        scanTimer = setTimeout(function () {
            scanTimer = 0;
            var arr = Array.from(pending); pending.clear();
            arr.forEach(function (n) { if (n.isConnected) scan(n); });
        }, 400);
    }
    function observe() {
        scan(document.body);
        new MutationObserver(function (ms) {
            for (var i = 0; i < ms.length; i++) {
                var m = ms[i];
                if (m.type === 'childList') m.addedNodes.forEach(function (n) { if (n.nodeType === 1) queue(n); });
            }
        }).observe(document.body, { childList: true, subtree: true });
    }

    function init() {
        applyAttrs();
        mountLive();
        bindUI();
        bindAudio();
        observe();
        // Áp lại giảm chuyển động / trong suốt lần đầu: chỉ khi người dùng đã bật ở đây (đồng bộ với mục Hiệu năng)
        syncUI();
    }
    applyAttrs();
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();

    window.__a11y = { state: function () { return { motion: motionIsReduced(), contrast: !!prefs.contrast, cues: !!prefs.cues, targets: !!prefs.targets }; }, get: function () { return Object.assign({}, prefs); }, set: set, applyConfig: applyConfig, reset: reset, sync: syncUI };
})();
