/* Menu Chia sẻ (bottom sheet): chia sẻ tệp này / thống kê nghe nhạc / Lyric Card. */
(function () {
    'use strict';
    function curLang() { return localStorage.getItem('settings_language') || document.documentElement.lang || 'vi'; }
    function T(vi, en, cn, tw) { var l = curLang(); if (l === 'zh-TW') return tw !== undefined ? tw : (window.__phrase ? window.__phrase(vi, en) : en); if (/^zh/i.test(l)) return cn !== undefined ? cn : (window.__phrase ? window.__phrase(vi, en) : en); return /^en/i.test(l) ? en : vi; }

    function closeMenu() {
        var o = document.getElementById('sm-overlay'); if (!o) return false;
        o.classList.remove('show'); setTimeout(function () { o.remove(); }, 220); return true;
    }
    function hasLyrics() { return !!document.querySelector('.lyric-line'); }

    function openMenu(opts) {
        closeMenu();
        var oCfg = opts && typeof opts === 'object' ? opts : null;
        var isCurrent = !oCfg || oCfg.isCurrent !== false;
        var onShareFile = (oCfg && typeof oCfg.onShareFile === 'function') ? oCfg.onShareFile : null;
        var curOnlyMsg = T('Chỉ hỗ trợ bài đang phát', 'Current track only', '仅支持当前播放歌曲', '僅支援目前播放歌曲');
        var pc = !document.documentElement.classList.contains('m-ui');
        var items = [
            { id: 'file', icon: 'audio_file', t: T('Chia sẻ tệp này', 'Share this file', '分享此文件', '分享此檔案'), d: isCurrent ? T('Gửi tệp nhạc đang phát', 'Send the current audio file', '发送当前播放的音频文件', '傳送目前播放的音訊檔案') : T('Gửi tệp nhạc đã chọn', 'Send the selected audio file', '发送所选音频文件', '傳送所選音訊檔案'), ok: true },
            pc ? null : { id: 'stats', icon: 'insights', t: T('Chia sẻ thống kê nghe nhạc', 'Share listening stats', '分享听歌统计', '分享聽歌統計'), d: isCurrent ? T('Thẻ thống kê của bài đang phát', 'Stats card for the current track', '当前歌曲的统计卡片', '目前歌曲的統計卡片') : curOnlyMsg, ok: isCurrent },
            { id: 'lyric', icon: 'style', t: T('Chia sẻ Lyric Card', 'Share Lyric Card', '分享歌词卡片', '分享歌詞卡片'), d: !isCurrent ? curOnlyMsg : (hasLyrics() ? T('Chọn câu hát để tạo thẻ', 'Pick lines to make a card', '选择歌词制作卡片', '選擇歌詞製作卡片') : T('Bài này chưa có lời', 'This track has no lyrics', '这首歌暂无歌词', '這首歌尚無歌詞')), ok: isCurrent && hasLyrics() }
        ].filter(Boolean);
        var o = document.createElement('div'); o.id = 'sm-overlay';
        if (pc) o.classList.add('pc');
        o.innerHTML = '<div class="sm-sheet" role="dialog" aria-modal="true">' + (pc ? '' : '<div class="sm-grab"></div>') + '<h2>' + T('Chia sẻ', 'Share', '分享', '分享') + '</h2>' +
            items.map(function (it) {
                return '<button type="button" class="sm-item" data-sm="' + it.id + '"' + (it.ok ? '' : ' disabled') + '><span class="sm-ic material-symbols-rounded">' + it.icon + '</span><span class="sm-tx"><b>' + it.t + '</b><small>' + it.d + '</small></span></button>';
            }).join('') + '</div>';
        document.body.appendChild(o);
        requestAnimationFrame(function () { o.classList.add('show'); });
        o.addEventListener('click', function (e) {
            if (e.target === o) { closeMenu(); return; }
            var b = e.target.closest('[data-sm]'); if (!b || b.disabled) return;
            var id = b.dataset.sm; closeMenu();
            if (id === 'file') {
                if (onShareFile) onShareFile();
                else window.__shareCurrentFile && window.__shareCurrentFile();
                return;
            }
            setTimeout(function () {
                if (id === 'stats') { window.__openTrackRecap && window.__openTrackRecap(); }
                else if (id === 'lyric') { window.__openLyricCard && window.__openLyricCard(); }
            }, 120);
        });
    }
    window.__openShareMenu = openMenu;
    // Nút Back của Android: đóng lớp trên cùng trong nhóm chia sẻ (menu, Recap, Lyric Card)
    window.__closeShareLayers = function () {
        return closeMenu() || (window.__closeRecapCard && window.__closeRecapCard()) || (window.__closeLyricCard && window.__closeLyricCard()) || (window.__closeYearRecap && window.__closeYearRecap()) || (window.__closeBookmarks && window.__closeBookmarks()) || false;
    };
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && closeMenu()) e.stopPropagation(); }, true);
})();
