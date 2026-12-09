/* FAB menu kiểu Material 3 Expressive cho Thư viện (điện thoại):
   nút "+" mở ra danh sách hành động (Thêm tệp / Thêm thư mục / Phát ngẫu nhiên), các mục bung ra bằng spring,
   nút chính biến đổi hình dạng (tròn ↔ bo vuông) và đổi icon thành dấu đóng. Dùng lại các nút sẵn có nên không đổi logic. */
(function () {
    'use strict';
    function T(vi, en) { return /^vi/i.test(document.documentElement.lang || navigator.language || '') ? vi : en; }
    function build() {
        if (document.getElementById('mp-fab-menu')) return;
        const wrap = document.createElement('div');
        wrap.id = 'mp-fab-menu';
        wrap.innerHTML =
            '<div class="mfm-scrim"></div>' +
            '<div class="mfm-items" role="menu">' +
            '<button type="button" class="mfm-item" data-act="shuffle" role="menuitem" style="--i:2"><span class="material-symbols-rounded">shuffle</span><span class="mfm-lab"></span></button>' +
            '<button type="button" class="mfm-item" data-act="folder" role="menuitem" style="--i:1"><span class="material-symbols-rounded">folder_open</span><span class="mfm-lab"></span></button>' +
            '<button type="button" class="mfm-item" data-act="files" role="menuitem" style="--i:0"><span class="material-symbols-rounded">file_open</span><span class="mfm-lab"></span></button>' +
            '</div>' +
            '<button type="button" class="mfm-fab" aria-haspopup="menu" aria-expanded="false"><span class="material-symbols-rounded mfm-ic">add</span></button>';
        document.body.appendChild(wrap);
        const labs = { shuffle: T('Phát ngẫu nhiên', 'Shuffle'), folder: T('Thêm thư mục', 'Add folder'), files: T('Thêm tệp', 'Add files') };
        wrap.querySelectorAll('.mfm-item').forEach(b => { b.querySelector('.mfm-lab').textContent = labs[b.dataset.act]; });
        const fab = wrap.querySelector('.mfm-fab'), ic = wrap.querySelector('.mfm-ic');
        const set = open => {
            wrap.classList.toggle('open', open);
            fab.setAttribute('aria-expanded', String(open));
            ic.textContent = open ? 'close' : 'add';
        };
        fab.addEventListener('click', () => set(!wrap.classList.contains('open')));
        wrap.querySelector('.mfm-scrim').addEventListener('click', () => set(false));
        wrap.querySelectorAll('.mfm-item').forEach(b => b.addEventListener('click', () => {
            set(false);
            const act = b.dataset.act;
            if (act === 'shuffle') {
                const s = document.getElementById('mh-hero-shuffle') || document.getElementById('shuffle-btn');
                if (s) s.click();
            } else {
                const id = act === 'folder' ? 'btn-fs-pick-directory' : 'btn-fs-pick-files';
                const t = document.getElementById(id);
                if (t) t.click();
                else { const trig = document.getElementById('add-music-trigger'); if (trig) trig.click(); }
            }
        }));
        document.addEventListener('keydown', e => { if (e.key === 'Escape') set(false); });
    }
    function init() { if (document.documentElement.classList.contains('m-ui')) build(); }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
    window.addEventListener('load', init);
})();
