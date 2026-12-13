/* Material 3 Expressive: chuyển cảnh liền mạch (container transform) giữa Mini Player <-> Player,
   và animation thu về cho menu 3 chấm.
   - Dùng View Transitions API (WebView Chromium >= 111); không hỗ trợ thì đổi trạng thái ngay như cũ. */
(function () {
    'use strict';
    var root = document.documentElement, body = document.body;
    var reduce = function () { return root.classList.contains('reduce-motion') || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches); };
    var supported = typeof document.startViewTransition === 'function';
    if (supported) root.classList.add('vt-ok');

    window.__mpMorph = function (fn) {
        if (!supported || reduce() || !root.classList.contains('m-ui')) { fn(); return; }
        try {
            body.classList.add('mp-morphing');
            var t = document.startViewTransition(function () { fn(); });
            var done = function () { body.classList.remove('mp-morphing'); };
            t.finished.then(done, done);
            // Chốt an toàn: nếu chuyển cảnh kẹt (WebView chậm/ẩn) thì bỏ qua để trang luôn nhận được thao tác chạm
            setTimeout(function () { try { t.skipTransition(); } catch (e) {} done(); }, 1200);
        } catch (e) { body.classList.remove('mp-morphing'); fn(); }
    };

    // Menu 3 chấm: giữ hiển thị ngắn để chạy animation thu về
    var wasOpen = body.classList.contains('m-more-open'), timer = 0;
    new MutationObserver(function () {
        var open = body.classList.contains('m-more-open');
        // Chỉ chạm vào class khi thật sự đổi trạng thái: classList.add/remove luôn ghi lại thuộc tính -> sẽ kích hoạt lại observer (vòng lặp vô hạn)
        if (open === wasOpen) return;
        if (open) { clearTimeout(timer); if (body.classList.contains('m-more-closing')) body.classList.remove('m-more-closing'); }
        else if (wasOpen && !reduce()) {
            body.classList.add('m-more-closing');
            clearTimeout(timer);
            timer = setTimeout(function () { body.classList.remove('m-more-closing'); }, 320);
        }
        wasOpen = open;
    }).observe(body, { attributes: true, attributeFilter: ['class'] });
})();

/* Đóng hộp thoại / sheet đang có ô nhập được focus -> bỏ focus để bàn phím ảo tự đóng theo (không phải bấm Back) */
(function () {
    'use strict';
    function blurIfInside(box) {
        try {
            var a = document.activeElement;
            if (!a || a === document.body) return;
            if (box === a || (box.contains && box.contains(a))) {
                if (a.blur) a.blur();
                // md-text-field: ô input thật nằm trong shadow DOM
                if (a.shadowRoot && a.shadowRoot.activeElement && a.shadowRoot.activeElement.blur) a.shadowRoot.activeElement.blur();
            }
        } catch (e) {}
    }
    // md-dialog: sự kiện close/closed không nổi bọt -> bắt ở pha capture
    ['close', 'closed'].forEach(function (t) {
        document.addEventListener(t, function (e) { if (e.target && e.target.tagName === 'MD-DIALOG') blurIfInside(e.target); }, true);
    });
    // Overlay/sheet tự làm: mất class 'open' / 'show' hoặc bị ẩn
    new MutationObserver(function (list) {
        for (var i = 0; i < list.length; i++) {
            var m = list[i], el = m.target;
            if (!el || el.nodeType !== 1) continue;
            var old = m.oldValue || '';
            if (m.attributeName === 'class') {
                var cls = el.className && el.className.split ? el.className : '';
                if ((/\b(open|show)\b/.test(old)) && !/\b(open|show)\b/.test(cls)) blurIfInside(el);
            } else if (m.attributeName === 'style') {
                if (el.style && el.style.display === 'none' && !/display:\s*none/.test(old)) blurIfInside(el);
            }
        }
    }).observe(document.documentElement, { subtree: true, attributes: true, attributeOldValue: true, attributeFilter: ['class', 'style'] });
})();

// Tab thư viện + chip thống kê: nhấn là phình rộng ra (đẩy nút bên cạnh), nhả ra thì thu về. Tối thiểu 180ms để cú chạm nhanh vẫn thấy hiệu ứng.
(function () {
    var SEL = '.m-lib-tab, .mh-pill-chip';
    var MIN_MS = 180, down = null;
    function keyOf(el) { return el.dataset.stRange ? 'r:' + el.dataset.stRange : el.dataset.mlib ? 'l:' + el.dataset.mlib : ''; }
    function release(el, t0) {
        var wait = Math.max(0, MIN_MS - (performance.now() - t0));
        setTimeout(function () { el.classList.remove('mp-pressed'); }, wait);
    }
    document.addEventListener('pointerdown', function (e) {
        var el = e.target.closest && e.target.closest(SEL);
        if (!el) return;
        down = { el: el, t0: performance.now(), key: keyOf(el) };
        el.classList.add('mp-pressed');
    }, true);
    function end() { if (down) { release(down.el, down.t0); } }
    document.addEventListener('pointerup', end, true);
    document.addEventListener('pointercancel', function () { if (down) { release(down.el, down.t0); down = null; } }, true);
    document.addEventListener('click', function (e) {
        var el = e.target.closest && e.target.closest(SEL);
        if (!el) return;
        var d = down; down = null;
        if (!d) { // bàn phím / click giả: phình nhanh rồi thu
            el.classList.add('mp-pressed'); release(el, performance.now()); return;
        }
        // Chip thống kê bị dựng lại ngay khi bấm: áp hiệu ứng thu về cho nút mới cùng khoá
        if (!d.el.isConnected && d.key) {
            var attr = d.key.charAt(0) === 'r' ? '[data-st-range="' + d.key.slice(2) + '"]' : '[data-mlib="' + d.key.slice(2) + '"]';
            var n = document.querySelector(attr);
            if (n) {
                n.style.transition = 'none';
                n.classList.add('mp-pressed');
                void n.offsetWidth;
                n.style.transition = '';
                requestAnimationFrame(function () { setTimeout(function () { n.classList.remove('mp-pressed'); }, Math.max(30, MIN_MS - (performance.now() - d.t0))); });
            }
        }
    }, false);
})();
