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
