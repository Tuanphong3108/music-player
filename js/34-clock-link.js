// Liên kết với app Clock: đẩy danh sách bài + danh sách phát (thủ công) xuống native để Clock chọn làm chuông báo thức / hẹn giờ.
// Chỉ gửi đường dẫn tệp thật (nativeLocation); Clock đọc qua ClockLinkProvider (chỉ cho đúng gói com.tuanphong.clock).
(function () {
    'use strict';
    const AB = window.AndroidBridge;
    if (!AB || typeof AB.setClockLibrary !== 'function') return;
    const PL_KEY = 'mp_mobile_playlists_v1';
    let last = '', timer = null;

    function build() {
        const list = (typeof playlist !== 'undefined' && Array.isArray(playlist)) ? playlist : [];
        const byKey = new Map();
        const tracks = [];
        list.forEach(t => {
            const p = t && t.nativeLocation;
            if (!p || t.isVideo) return;
            const key = String(p).toLowerCase();
            if (byKey.has(key)) return;
            byKey.set(key, p);
            tracks.push({ p: p, t: String(t.name || t.rawName || ''), a: String(t.artist || '') });
        });
        let pls = [];
        try { pls = JSON.parse(localStorage.getItem(PL_KEY) || '[]'); } catch (e) {}
        const playlists = [];
        (Array.isArray(pls) ? pls : []).forEach(pl => {
            if (!pl || !pl.id) return;
            let paths = [];
            if (pl.mode === 'smart') {
                // Danh sách phát thông minh: tính từ thống kê nghe (top / gần đây / lâu chưa nghe)
                try {
                    const api = window.__plApi;
                    paths = ((api && api.resolve(pl)) || []).map(t => t && t.nativeLocation && byKey.get(String(t.nativeLocation).toLowerCase())).filter(Boolean);
                } catch (e) {}
            } else if (Array.isArray(pl.trackKeys)) {
                paths = pl.trackKeys.map(k => byKey.get(String(k).toLowerCase())).filter(Boolean);
            }
            if (paths.length) playlists.push({ id: String(pl.id), n: String(pl.name || ''), p: paths, k: pl.mode === 'smart' ? 'smart' : (pl.ai ? 'ai' : '') });
        });
        return { v: 1, tracks: tracks, playlists: playlists };
    }

    function send() {
        try {
            const o = build();
            if (!o.tracks.length) return;   // thư viện chưa nạp xong: đừng ghi đè bản cũ bằng danh sách rỗng
            const js = JSON.stringify(o);
            if (js === last) return;
            last = js;
            AB.setClockLibrary(js);
        } catch (e) {}
    }
    const queue = () => { clearTimeout(timer); timer = setTimeout(send, 1500); };

    setTimeout(send, 5000);
    setInterval(send, 30000);
    document.addEventListener('visibilitychange', () => { if (document.hidden) send(); else queue(); });
    window.addEventListener('pagehide', send);
    window.addEventListener('storage', queue);
})();
