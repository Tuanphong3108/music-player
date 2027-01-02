/*! loading-screen.js — Màn hình chờ (splash) dùng chung. Đi kèm css/loading-screen.css
 *
 * Việc nó làm: tự dựng lớp phủ "tên app + By ... + vòng quay", đưa lên top layer (popover) che mọi thứ, đợi trang + phông chữ + icon tải xong
 * (có trần thời gian để không bao giờ kẹt) rồi trượt lên và mờ dần. Có nút "Báo cáo" (mailto viết cứng, không phụ thuộc JS) hiện sau ~8 giây nếu bị kẹt.
 *
 * Dùng ở repo khác (đặt ngay đầu <body>, sau khi đã nạp js/24-m3e-loader.js nếu muốn có vòng quay):
 *   <link rel="stylesheet" href="css/loading-screen.css">
 *   <script src="js/loading-screen.js" data-title="Clock" data-by="By Phong VN" data-report-mail="you@example.com"></script>
 *
 * Cấu hình: thuộc tính data-* trên thẻ <script> (kebab-case) hoặc window.LoadingScreenConfig = {...} đặt trước khi nạp:
 *   title, by, reportMail, reportLabel, reportTitle   chữ hiển thị / địa chỉ mail của nút Báo cáo
 *   font ("Google Sans Flex"), iconFont ("Material Symbols Rounded"; "" = không đợi), iconProbe   phông cần đợi trước khi ẩn
 *   minShow (700ms), maxWait (6000ms), doneMs (1300ms)   thời gian tối thiểu hiện / trần chờ / chờ animation trượt xong
 *   autoFinish (true)   false = tự gọi LoadingScreen.finish() khi app sẵn sàng
 * API: LoadingScreen.finish() (ẩn có animation), LoadingScreen.finishNow() (ẩn ngay), LoadingScreen.isActive().
 * Sự kiện khi ẩn xong: "loading-done" và "mp-loading-done" (tên cũ, giữ để tương thích). Html có class .lo-active trong lúc đang hiện.
 * Móc tuỳ chọn: window.__splashSeasonPre(overlay) -> số ms cần chờ thêm trước khi chữ trượt lên (hiệu ứng theo mùa).
 * Nếu HTML đã có sẵn <div id="loading-overlay"> thì dùng luôn, không dựng lại.
 */
(function () {
    'use strict';
    if (window.LoadingScreen) return;
    var cur = document.currentScript, ds = (cur && cur.dataset) || {};
    var cfg = {
        title: 'Media Player', by: 'By Phong VN',
        reportMail: 'phongvn406@gmail.com', reportLabel: 'BÁO CÁO', reportTitle: 'Báo cáo lỗi khẩn cấp',
        font: 'Google Sans Flex', iconFont: 'Material Symbols Rounded', iconProbe: 'play_arrow pause skip_next settings',
        minShow: 700, maxWait: 6000, doneMs: 1300, autoFinish: true
    };
    function assign(src) {
        if (!src) return;
        Object.keys(src).forEach(function (k) {
            if (!(k in cfg)) return;
            var v = src[k];
            if (typeof cfg[k] === 'number') v = Number(v);
            else if (typeof cfg[k] === 'boolean') v = !(v === false || v === 'false' || v === '0');
            cfg[k] = v;
        });
    }
    assign(window.LoadingScreenConfig);
    assign(ds);   // dataset đã tự đổi data-report-mail -> reportMail

    var root = document.documentElement;
    var loader = document.getElementById('loading-overlay');
    function build() {
        if (loader) return;
        loader = document.createElement('div');
        loader.id = 'loading-overlay';
        loader.setAttribute('popover', 'manual');
        var t = document.createElement('div'); t.id = 'loading-title'; t.setAttribute('role', 'img'); t.setAttribute('aria-label', cfg.title); t.textContent = cfg.title;
        var by = document.createElement('div'); by.id = 'loading-by'; by.textContent = cfg.by;
        var ind = document.createElement('div'); ind.id = 'loading-ind'; ind.setAttribute('aria-hidden', 'true'); ind.appendChild(document.createElement('m3e-loader'));
        // Nút Báo cáo: href mailto tối giản viết thẳng, không phụ thuộc JS khác -> luôn mở đúng mail kể cả khi app kẹt ở Loading
        var a = document.createElement('a'); a.id = 'loading-report-btn'; a.title = cfg.reportTitle; a.setAttribute('data-i18n-title', 'loading.report_title');
        a.href = 'mailto:' + cfg.reportMail;
        var s = document.createElement('span'); s.setAttribute('data-i18n', 'loading.report_btn'); s.textContent = cfg.reportLabel; a.appendChild(s);
        loader.append(t, by, ind, a);
        (document.body || root).appendChild(loader);
    }
    build();
    // Đưa lên top layer (che cả mini player, toast, popover khác) ngay khi có DOM
    try { root.classList.add('lo-active'); loader.showPopover(); } catch (e) {}

    var hidden = false, waitTimer = 0, doneTimer = 0;
    function emitDone() {
        window.dispatchEvent(new Event('loading-done'));
        window.dispatchEvent(new Event('mp-loading-done'));
    }
    function finishNow() {
        clearTimeout(waitTimer); clearTimeout(doneTimer);
        hidden = true;
        if (loader) {
            loader.style.transition = 'none';
            loader.classList.add('fin', 'done');
            loader.style.opacity = '0'; loader.style.visibility = 'hidden'; loader.style.display = 'none';
            try { loader.hidePopover(); } catch (e) {}
        }
        if (root.classList.contains('lo-active')) { root.classList.remove('lo-active'); emitDone(); }
    }
    var t0 = performance.now();
    function finish() {
        if (hidden) return; hidden = true;
        loader.classList.add('ready');
        var wait = Math.max(0, cfg.minShow - (performance.now() - t0));
        waitTimer = setTimeout(function () {
            loader.classList.add('fin');   // ẩn vòng quay trước khi splash mờ / chạy hiệu ứng theo mùa
            var pre = 0;
            try { if (typeof window.__splashSeasonPre === 'function') pre = window.__splashSeasonPre(loader) || 0; } catch (e) {}
            waitTimer = setTimeout(function () {
                loader.classList.add('done');
                doneTimer = setTimeout(function () {
                    loader.style.visibility = 'hidden';
                    try { loader.hidePopover(); } catch (e) {}
                    root.classList.remove('lo-active');
                    emitDone();
                }, cfg.doneMs);
            }, pre);
        }, wait);
    }
    function show() {
        clearTimeout(waitTimer); clearTimeout(doneTimer);
        hidden = false;
        build();
        loader.style.transition = 'opacity .18s ease';
        loader.style.display = 'flex';
        loader.style.visibility = 'visible';
        loader.style.opacity = '1';
        loader.classList.remove('fin', 'done');
        loader.classList.add('ready');
        try { root.classList.add('lo-active'); loader.showPopover(); } catch (e) {}
    }
    window.LoadingScreen = { finish: finish, finishNow: finishNow, show: show, isActive: function () { return root.classList.contains('lo-active'); }, config: cfg };
    window.__hideLoadingImmediate = finishNow;   // tên cũ

    // Hiện chữ tiêu đề ngay khi phông sẵn sàng (hoặc sau 600ms); đợi trang + phông + icon rồi mới ẩn, có trần cfg.maxWait để không bao giờ kẹt
    var fonts = document.fonts;
    function safe(p) { return Promise.resolve(p).catch(function () {}); }
    function loadFont(spec, txt) { return (fonts && fonts.load) ? safe(fonts.load(spec, txt)) : Promise.resolve(); }
    Promise.race([loadFont('700 48px "' + cfg.font + '"', cfg.title), new Promise(function (r) { setTimeout(r, 600); })])
        .then(function () { loader.classList.add('ready'); });
    if (cfg.autoFinish) {
        var pageLoaded = new Promise(function (r) { document.readyState === 'complete' ? r() : window.addEventListener('load', r, { once: true }); });
        var waits = [pageLoaded, loadFont('400 24px "' + cfg.font + '"', 'Aa'), loadFont('700 24px "' + cfg.font + '"', 'Aa'), fonts && fonts.ready ? safe(fonts.ready) : Promise.resolve()];
        if (cfg.iconFont) waits.push(loadFont('24px "' + cfg.iconFont + '"', cfg.iconProbe));
        Promise.race([Promise.all(waits), new Promise(function (r) { setTimeout(r, cfg.maxWait); })]).then(finish);
    }
})();
