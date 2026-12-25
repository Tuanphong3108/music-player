// ===== Yêu thích (Liked): nút trái tim cạnh nút Lyric + lưu danh sách bài đã thích =====
(function () {
    const LIKE_KEY = 'mp_liked_v1';
    const keyOf = (t) => (t && (t.nativeLocation || t.rawName || t.name || '')).toLowerCase();
    let likedSet = new Set();
    try { likedSet = new Set(JSON.parse(localStorage.getItem(LIKE_KEY) || '[]')); } catch (e) {}
    const save = () => { try { localStorage.setItem(LIKE_KEY, JSON.stringify(Array.from(likedSet))); } catch (e) {} };

    window.__isLiked = (t) => !!t && likedSet.has(keyOf(t));
    // Nạp lại danh sách Thích từ localStorage (dùng khi đồng bộ 2 chiều vừa ghi dữ liệu mới từ app kia)
    window.__reloadLikedFromStorage = function () {
        let next;
        try { next = new Set(JSON.parse(localStorage.getItem(LIKE_KEY) || '[]')); } catch (e) { return false; }
        const same = next.size === likedSet.size && Array.from(next).every(x => likedSet.has(x));
        if (same) return false;
        likedSet = next;
        syncBtn();
        document.dispatchEvent(new Event('mp-liked-changed'));
        return true;
    };
    window.__toggleLiked = function (t) {
        if (!t) return false;
        const k = keyOf(t); if (!k) return false;
        const on = !likedSet.has(k);
        if (on) likedSet.add(k); else likedSet.delete(k);
        save();
        syncBtn();
        document.dispatchEvent(new Event('mp-liked-changed'));
        return on;
    };

    const btn = document.getElementById('like-btn');
    function syncBtn() {
        if (!btn) return;
        const t = (typeof playlist !== 'undefined' && typeof currentIndex !== 'undefined') ? playlist[currentIndex] : null;
        const on = window.__isLiked(t);
        btn.classList.toggle('liked', on);
        btn.disabled = !t;
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    window.__syncLikeBtn = syncBtn;
    if (btn) {
        btn.addEventListener('click', () => {
            const t = playlist[currentIndex];
            if (!t) return;
            const on = window.__toggleLiked(t);
            const curL = localStorage.getItem('settings_language') || document.documentElement.lang || 'vi';
            const pickL = (vi, en, cn, tw) => curL === 'zh-TW' ? tw : (curL === 'zh-CN' || /^zh/i.test(curL)) ? cn : /^en/i.test(curL) ? en : vi;
            try { showToast(on ? pickL('Đã thêm vào Yêu thích', 'Added to Liked', '已添加到喜欢', '已新增至喜歡') : pickL('Đã bỏ khỏi Yêu thích', 'Removed from Liked', '已从喜欢中移除', '已從喜歡中移除'), on ? 'favorite' : 'heart_minus', 1800); } catch (e) {}
        });
    }
    ['loadedmetadata', 'play', 'emptied'].forEach(ev => { try { audio.addEventListener(ev, syncBtn); } catch (e) {} });
    syncBtn();
})();


// ===== Trái tim đỏ ở góc dưới bên phải ảnh bìa của bài đã thích (danh sách thư viện, Queue, thẻ Trang chủ) =====
(function () {
    const keyOf = (t) => (t && (t.nativeLocation || t.rawName || t.name || '')).toLowerCase();
    const ART_SEL = '.m-lib-art, .q-numart';
    function rowKey(row) {
        if (row.dataset && row.dataset.tid) return row.dataset.tid;
        if (row.classList.contains('song-item') && row.dataset.index != null && typeof playlist !== 'undefined') return keyOf(playlist[+row.dataset.index]);
        return '';
    }
    function decorate(row) {
        const art = row.querySelector(ART_SEL);
        if (!art) return;
        const k = rowKey(row);
        // Tab Yêu thích đã có trái tim ở bên phải mỗi dòng -> không thêm trái tim ở ảnh bìa (tránh trùng)
        const dup = !!row.querySelector('[aria-label="Unlike"]');
        const liked = !dup && !!k && !!(window.__isLiked && window.__isLiked({ name: k, rawName: k, nativeLocation: k }));
        const has = art.querySelector(':scope > .liked-badge');
        if (liked && !has) {
            const b = document.createElement('span');
            b.className = 'liked-badge material-symbols-rounded';
            b.setAttribute('aria-hidden', 'true');
            b.textContent = 'favorite';
            art.appendChild(b);
        } else if (!liked && has) has.remove();
    }
    const ROW_SEL = '.m-lib-item[data-tid], .song-item[data-index]';
    function decorateAll() { document.querySelectorAll(ROW_SEL).forEach(decorate); }
    const pending = new Set(); let raf = 0;
    function queue(row) { pending.add(row); if (!raf) raf = requestAnimationFrame(() => { raf = 0; pending.forEach((r) => { if (r.isConnected) decorate(r); }); pending.clear(); }); }
    new MutationObserver((list) => {
        for (const m of list) {
            m.addedNodes.forEach((n) => {
                if (n.nodeType !== 1 || (n.classList && n.classList.contains('liked-badge'))) return;
                const r = n.closest && n.closest(ROW_SEL);
                if (r) queue(r);
                else if (n.querySelectorAll) n.querySelectorAll(ROW_SEL).forEach(queue);
            });
        }
    }).observe(document.body, { childList: true, subtree: true });
    document.addEventListener('mp-liked-changed', decorateAll);
    decorateAll();
})();
