/* Material 3 Expressive: phản hồi rung (haptic) đi cùng chuyển động.
   Dùng AndroidBridge.haptic nếu có (app Android), nếu không thì bỏ qua (không ép navigator.vibrate trên trình duyệt). */
(function () {
    'use strict';
    var B = function () { try { return window.AndroidBridge && typeof window.AndroidBridge.haptic === 'function' ? window.AndroidBridge : null; } catch (e) { return null; } };
    var last = 0;
    function hap(kind) {
        var b = B(); if (!b) return;
        var now = Date.now(); if (now - last < 40) return; last = now;
        try { b.haptic(kind); } catch (e) {}
    }
    window.__haptic = hap;

    var TICK = 'button, .btn-m3, .m-lib-tab, .m-lib-icon-btn, .m-lib-shuffle-btn, .st-m-card, .lib-nav-row, .song-item, .pl-tab-btn, md-filled-button, md-filled-tonal-button, md-outlined-button, md-text-button, md-menu-item, md-radio, md-checkbox';
    document.addEventListener('pointerdown', function (e) {
        if (e.pointerType === 'mouse') return;
        var t = e.target && e.target.closest ? e.target.closest(TICK) : null;
        if (!t) return;
        if (t.closest('md-switch')) return;
        hap(t.matches('.m-lib-tab, .pl-tab-btn') ? 'segment' : 'tick');
    }, { passive: true, capture: true });

    // Công tắc: rung theo trạng thái bật / tắt
    document.addEventListener('change', function (e) {
        var t = e.target;
        if (t && t.tagName === 'MD-SWITCH') hap(t.selected ? 'toggle_on' : 'toggle_off');
    }, true);
    document.addEventListener('click', function (e) {
        var t = e.target && e.target.closest ? e.target.closest('md-switch') : null;
        if (t) setTimeout(function () { hap(t.selected ? 'toggle_on' : 'toggle_off'); }, 0);
    }, true);

    // Thanh trượt: rung nhẹ mỗi bước giá trị
    document.addEventListener('input', function (e) {
        var t = e.target;
        if (t && t.tagName === 'MD-SLIDER') {
            var v = String(t.value);
            if (t.__hv !== v) { t.__hv = v; hap('segment'); }
        }
    }, true);
})();
