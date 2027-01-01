/* Nút "Tải lại" (thông báo cập nhật, Developer Console): hiện lớp phủ + icon loading ở giữa rồi mới reload.
 * window.__reloadWithOverlay([việc_cần_làm_trước]) - việc trước (nếu có, có thể async) chạy trong lúc lớp phủ đang hiện. */
(function () {
    'use strict';
    window.__reloadWithOverlay = function (pre) {
        if (document.getElementById('reload-overlay')) return;
        try {
            var d = document.createElement('div');
            d.id = 'reload-overlay';
            d.setAttribute('role', 'status');
            d.style.cssText = 'position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;' +
                'background:color-mix(in srgb,var(--md-sys-color-surface,#121216) 90%,transparent);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);' +
                'color:var(--md-sys-color-primary,#c4cfff);opacity:0;transition:opacity .22s ease;';
            d.innerHTML = '<m3e-loader style="--m3e-size:56px"></m3e-loader>';
            document.body.appendChild(d);
            requestAnimationFrame(function () { requestAnimationFrame(function () { d.style.opacity = '1'; }); });
        } catch (e) { }
        var go = function () { setTimeout(function () { location.reload(); }, 380); };
        try { Promise.resolve(typeof pre === 'function' ? pre() : null).then(go, go); } catch (e) { go(); }
    };
})();
