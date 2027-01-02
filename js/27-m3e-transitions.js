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

// Tab thư viện + chip thống kê: chỉ khi thực sự nhấn mới phình rộng ra (đẩy nút ở 2 bên, trừ đầu/cuối chỉ đẩy 1 hướng), nhả ra thì thu về.
(function () {
    var SEL = '.m-lib-tab, .mh-pill-chip';
    var MIN_MS = 180, TOUCH_DELAY_MS = 55, MOVE_PX = 8;
    var down = null, relTimer = 0, activeEl = null;

    function keyOf(el) { return el.dataset.stRange ? 'r:' + el.dataset.stRange : el.dataset.mlib ? 'l:' + el.dataset.mlib : ''; }
    function visibleSiblings(el) {
        var p = el && el.parentElement;
        if (!p) return [];
        var out = [], ch = p.children;
        for (var i = 0; i < ch.length; i++) {
            var c = ch[i];
            if (c.matches && c.matches(SEL) && getComputedStyle(c).display !== 'none') out.push(c);
        }
        return out;
    }
    function clearPress(el) {
        clearTimeout(relTimer);
        var target = el || activeEl;
        if (!target) return;
        target.classList.remove('mp-pressed');
        var p = target.parentElement;
        if (p) {
            var ch = p.children;
            for (var i = 0; i < ch.length; i++) {
                ch[i].classList.remove('mp-pressed');
                ch[i].style.removeProperty('--mp-tx');
            }
        }
        if (target === activeEl) activeEl = null;
    }
    function applyPress(el, instant) {
        if (activeEl && activeEl !== el) clearPress(activeEl);
        clearTimeout(relTimer);
        var items = visibleSiblings(el), idx = items.indexOf(el), last = items.length - 1;
        var tx = '0px';
        if (items.length >= 2 && idx !== -1) {
            if (idx === 0) tx = '0px';
            else if (idx === last) tx = 'calc(var(--mp-press-grow) * -2)';
            else tx = 'calc(var(--mp-press-grow) * -1)';
        }
        if (instant) {
            for (var i = 0; i < items.length; i++) items[i].style.transition = 'none';
        }
        for (var j = 0; j < items.length; j++) {
            items[j].style.setProperty('--mp-tx', tx);
        }
        el.classList.add('mp-pressed');
        activeEl = el;
        if (instant) {
            void el.offsetWidth;
            for (var k = 0; k < items.length; k++) items[k].style.transition = '';
        }
    }
    function scheduleRelease(el, t0) {
        clearTimeout(relTimer);
        var wait = Math.max(0, MIN_MS - (performance.now() - t0));
        relTimer = setTimeout(function () { clearPress(el); }, wait);
    }
    function cancelDown() {
        if (!down) return;
        clearTimeout(down.delayTimer);
        clearTimeout(down.cleanupTimer);
        down.moved = true;
        if (down.active) clearPress(down.el);
        down = null;
    }

    document.addEventListener('pointerdown', function (e) {
        if (!e.isTrusted) return;
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        var el = e.target.closest && e.target.closest(SEL);
        if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true') return;
        if (down) cancelDown();
        var d = { el: el, key: keyOf(el), id: e.pointerId, x: e.clientX, y: e.clientY, t0: 0, moved: false, active: false, up: false, delayTimer: 0, cleanupTimer: 0 };
        down = d;
        if (e.pointerType === 'touch') {
            // Chờ nhẹ để phân biệt chạm thật với vuốt/cuộn ngang
            d.delayTimer = setTimeout(function () {
                if (down !== d || d.moved) return;
                d.active = true;
                d.t0 = performance.now();
                applyPress(d.el, false);
            }, TOUCH_DELAY_MS);
        } else {
            d.active = true;
            d.t0 = performance.now();
            applyPress(d.el, false);
        }
    }, true);

    document.addEventListener('pointermove', function (e) {
        if (!down || e.pointerId !== down.id) return;
        if (Math.abs(e.clientX - down.x) > MOVE_PX || Math.abs(e.clientY - down.y) > MOVE_PX) cancelDown();
    }, true);

    document.addEventListener('scroll', function () {
        if (down && !down.up) cancelDown();
    }, true);

    document.addEventListener('pointerup', function (e) {
        if (!down || e.pointerId !== down.id) return;
        var d = down;
        d.up = true;
        clearTimeout(d.delayTimer);
        if (d.moved) { down = null; return; }
        if (d.active) {
            scheduleRelease(d.el, d.t0);
        } else {
            // Chạm nhanh (< 55ms): giữ chờ sự kiện click thật kích hoạt; tự dọn nếu click không nổ
            d.cleanupTimer = setTimeout(function () { if (down === d) down = null; }, 90);
        }
    }, true);

    document.addEventListener('pointercancel', function (e) {
        if (!down || e.pointerId !== down.id) return;
        cancelDown();
    }, true);

    function findReplacement(key) {
        if (!key) return null;
        var attr = key.charAt(0) === 'r' ? '[data-st-range="' + key.slice(2) + '"]' : '[data-mlib="' + key.slice(2) + '"]';
        return document.querySelector(attr);
    }

    document.addEventListener('click', function (e) {
        if (!e.isTrusted) return;
        var el = e.target.closest && e.target.closest(SEL);
        if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true') return;
        var d = down;
        if (d) {
            clearTimeout(d.delayTimer);
            clearTimeout(d.cleanupTimer);
            down = null;
            if (d.moved) return;
            var target = el.isConnected ? el : findReplacement(d.key);
            if (!target) return;
            if (!d.active) {
                var now = performance.now();
                if (target !== el) {
                    // Chip thống kê vừa bị dựng lại sau chạm nhanh: cho 1 frame trạng thái nghỉ rồi mới phình & thu
                    requestAnimationFrame(function () {
                        applyPress(target, false);
                        scheduleRelease(target, now);
                    });
                } else {
                    applyPress(target, false);
                    scheduleRelease(target, now);
                }
                return;
            }
            // Chip thống kê bị dựng lại khi đang nhấn giữ: giữ nguyên độ phình rồi thu về
            if (target !== el) {
                applyPress(target, true);
                requestAnimationFrame(function () {
                    clearTimeout(relTimer);
                    relTimer = setTimeout(function () { clearPress(target); }, Math.max(30, MIN_MS - (performance.now() - d.t0)));
                });
            }
            return;
        }
        // Kích hoạt bằng bàn phím (Enter/Space)
        if (e.detail === 0) {
            var t0 = performance.now();
            applyPress(el, false);
            scheduleRelease(el, t0);
        }
    }, false);
})();

/* Tự động cuộn lên đầu khi mở chi tiết Playlist / Album / Folder / Artist.
   - Back từ chi tiết ra danh sách: KHÔNG cuộn danh sách (giữ nguyên vị trí cũ).
   - Chuyển tab qua lại (.m-lib-tab): cuộn tab mới về đầu. */
(function () {
    'use strict';
    var DETAIL_SEL = '[id$="-detail"]';
    var LIST_SEL = '[id$="-detail-list"], .m-pld-list-wrap, .m-lib-list, .m-scroll-list, .m-lib-grid';

    function scrollPaneToTop(pane) {
        if (!pane) return;
        pane.scrollTop = 0;
        if (pane.classList.contains('is-scrolled')) pane.classList.remove('is-scrolled');
        var kids = pane.querySelectorAll(LIST_SEL);
        for (var i = 0; i < kids.length; i++) kids[i].scrollTop = 0;
    }

    function watchDetails() {
        var panes = document.querySelectorAll(DETAIL_SEL);
        if (!panes.length) return;
        for (var i = 0; i < panes.length; i++) {
            (function (pane) {
                if (pane.__smScrollWatched) return;
                pane.__smScrollWatched = true;
                var wasActive = pane.classList.contains('active');
                new MutationObserver(function () {
                    var isActive = pane.classList.contains('active');
                    if (isActive && !wasActive) {
                        scrollPaneToTop(pane);
                        requestAnimationFrame(function () { scrollPaneToTop(pane); });
                        setTimeout(function () { scrollPaneToTop(pane); }, 60);
                    }
                    wasActive = isActive;
                }).observe(pane, { attributes: true, attributeFilter: ['class'] });
            })(panes[i]);
        }
    }

    // Chuyển tab thư viện (.m-lib-tab): cuộn pane đích về đầu
    document.addEventListener('click', function (e) {
        var tab = e.target && e.target.closest ? e.target.closest('.m-lib-tab') : null;
        if (!tab) return;
        var key = tab.dataset && tab.dataset.mlib;
        if (!key) return;
        requestAnimationFrame(function () {
            var pane = document.getElementById('m-pane-' + key) || document.querySelector('.m-lib-pane.active');
            if (pane && !/-detail$/.test(pane.id || '')) scrollPaneToTop(pane);
        });
    }, false);

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watchDetails);
    else watchDetails();
    window.addEventListener('load', watchDetails);
})();
