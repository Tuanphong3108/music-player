/* Menu Chia sẻ (bottom sheet): chia sẻ tệp này / thống kê nghe nhạc / Lyric Card. */
(function () {
    'use strict';
    function isVi() { return (document.documentElement.lang || 'vi').toLowerCase().indexOf('vi') === 0; }
    function T(vi, en) { return isVi() ? vi : en; }

    function closeMenu() {
        var o = document.getElementById('sm-overlay'); if (!o) return false;
        o.classList.remove('show'); setTimeout(function () { o.remove(); }, 220); return true;
    }
    function hasLyrics() { return !!document.querySelector('.lyric-line'); }

    function openMenu() {
        closeMenu();
        var pc = !document.documentElement.classList.contains('m-ui');
        var items = [
            { id: 'file', icon: 'audio_file', t: T('Chia sẻ tệp này', 'Share this file'), d: T('Gửi tệp nhạc đang phát', 'Send the current audio file'), ok: true },
            pc ? null : { id: 'stats', icon: 'insights', t: T('Chia sẻ thống kê nghe nhạc', 'Share listening stats'), d: T('Thẻ Recap của tháng này', 'Recap card for this month'), ok: true },
            { id: 'lyric', icon: 'style', t: T('Chia sẻ Lyric Card', 'Share Lyric Card'), d: hasLyrics() ? T('Chọn câu hát để tạo thẻ', 'Pick lines to make a card') : T('Bài này chưa có lời', 'This track has no lyrics'), ok: hasLyrics() }
        ].filter(Boolean);
        var o = document.createElement('div'); o.id = 'sm-overlay';
        if (pc) o.classList.add('pc');
        o.innerHTML = '<div class="sm-sheet" role="dialog" aria-modal="true">' + (pc ? '' : '<div class="sm-grab"></div>') + '<h2>' + T('Chia sẻ', 'Share') + '</h2>' +
            items.map(function (it) {
                return '<button type="button" class="sm-item" data-sm="' + it.id + '"' + (it.ok ? '' : ' disabled') + '><span class="sm-ic material-symbols-rounded">' + it.icon + '</span><span class="sm-tx"><b>' + it.t + '</b><small>' + it.d + '</small></span></button>';
            }).join('') + '</div>';
        document.body.appendChild(o);
        requestAnimationFrame(function () { o.classList.add('show'); });
        o.addEventListener('click', function (e) {
            if (e.target === o) { closeMenu(); return; }
            var b = e.target.closest('[data-sm]'); if (!b || b.disabled) return;
            var id = b.dataset.sm; closeMenu();
            setTimeout(function () {
                if (id === 'file') { window.__shareCurrentFile && window.__shareCurrentFile(); }
                else if (id === 'stats') { window.__openListeningRecap && window.__openListeningRecap('month'); }
                else if (id === 'lyric') { window.__openLyricCard && window.__openLyricCard(); }
            }, 120);
        });
    }
    window.__openShareMenu = openMenu;
    // Nút Back của Android: đóng lớp trên cùng trong nhóm chia sẻ (menu, Recap, Lyric Card)
    window.__closeShareLayers = function () {
        return closeMenu() || (window.__closeRecapCard && window.__closeRecapCard()) || (window.__closeLyricCard && window.__closeLyricCard()) || false;
    };
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && closeMenu()) e.stopPropagation(); }, true);
})();
