/* Recap Card: thẻ tổng kết nghe nhạc (tháng / năm) dựng bằng <canvas>, lưu PNG hoặc chia sẻ. */
(function () {
    'use strict';
    var W = 1080, H = 1350;
    var STYLES = [
        { id: 'accent', vi: 'Màu nhấn', en: 'Accent', cn: '强调色', tw: '強調色' },
        { id: 'dark', vi: 'Tối', en: 'Dark', cn: '深色', tw: '深色' },
        { id: 'soft', vi: 'Dịu', en: 'Soft', cn: '柔和', tw: '柔和' }
    ];
    var data = null, style = 'accent', coverImg = null;

    function curLang() { return localStorage.getItem('settings_language') || document.documentElement.lang || 'vi'; }
    function T(vi, en, cn, tw) { var l = curLang(); if (l === 'zh-TW') return tw !== undefined ? tw : (window.__phrase ? window.__phrase(vi, en) : en); if (/^zh/i.test(l)) return cn !== undefined ? cn : (window.__phrase ? window.__phrase(vi, en) : en); return /^en/i.test(l) ? en : vi; }
    function cssVar(n, fb) { var v = getComputedStyle(document.documentElement).getPropertyValue(n).trim(); return v || fb; }
    function appFont() { return cssVar('--app-font', 'sans-serif'); }
    function fmtDur(sec) {
        sec = Math.max(0, Math.round(sec || 0));
        var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60);
        return h > 0 ? h + 'h ' + String(m).padStart(2, '0') + 'm' : m + 'm';
    }
    function rr(ctx, x, y, w, h, r) {
        ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
        ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
    }
    function fit(ctx, text, maxW, size, weight) {
        var s = size;
        ctx.font = weight + ' ' + s + 'px ' + appFont();
        while (ctx.measureText(text).width > maxW && s > 22) { s -= 2; ctx.font = weight + ' ' + s + 'px ' + appFont(); }
        var t = String(text);
        while (ctx.measureText(t).width > maxW && t.length > 1) t = t.slice(0, -1);
        return t === String(text) ? t : t.replace(/\s+$/, '') + '…';
    }
    function palette(id) {
        var pri = cssVar('--md-sys-color-primary', '#6750A4'), onPri = cssVar('--md-sys-color-on-primary', '#fff');
        var ter = cssVar('--md-sys-color-tertiary', '#7D5260');
        var pc = cssVar('--md-sys-color-primary-container', '#EADDFF'), onPc = cssVar('--md-sys-color-on-primary-container', '#21005D');
        if (id === 'dark') return { bg1: '#141218', bg2: '#1d1b22', fg: '#F5EFF7', sub: 'rgba(245,239,247,.66)', chip: 'rgba(255,255,255,.09)', accent: pri };
        if (id === 'soft') return { bg1: pc, bg2: pc, fg: onPc, sub: onPc + 'B3', chip: 'rgba(255,255,255,.45)', accent: pri };
        return { bg1: pri, bg2: ter, fg: onPri, sub: onPri + 'CC', chip: 'rgba(255,255,255,.18)', accent: onPri };
    }

    function drawTrack(canvas) {
        var ctx = canvas.getContext('2d'), P = palette(style), d = data, F = appFont();
        canvas.width = W; canvas.height = H;
        var g = ctx.createLinearGradient(0, 0, W, H); g.addColorStop(0, P.bg1); g.addColorStop(1, P.bg2);
        ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
        ctx.save(); ctx.globalAlpha = .12; ctx.fillStyle = P.fg;
        ctx.beginPath(); ctx.arc(W - 90, 150, 300, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(60, H - 120, 220, 0, Math.PI * 2); ctx.fill(); ctx.restore();
        ctx.textBaseline = 'alphabetic';
        ctx.fillStyle = P.sub; ctx.font = '700 38px ' + F; ctx.fillText(T('THỐNG KÊ BÀI HÁT', 'TRACK STATS', '歌曲统计', '歌曲統計'), 80, 120);
        var cs = 440, cx = (W - cs) / 2, cy = 170;
        ctx.save(); rr(ctx, cx, cy, cs, cs, 72); ctx.clip();
        if (coverImg) ctx.drawImage(coverImg, cx, cy, cs, cs);
        else { ctx.fillStyle = 'rgba(255,255,255,.18)'; ctx.fillRect(cx, cy, cs, cs); ctx.fillStyle = P.fg; ctx.font = '400 220px "Material Symbols Rounded"'; ctx.textAlign = 'center'; ctx.fillText('music_note', cx + cs / 2, cy + cs / 2 + 70); ctx.textAlign = 'left'; }
        ctx.restore();
        ctx.textAlign = 'center';
        ctx.fillStyle = P.fg; ctx.fillText(fit(ctx, d.trackName || '—', W - 160, 64, 800), W / 2, 690);
        ctx.fillStyle = P.sub; ctx.fillText(fit(ctx, d.trackArtist || '', W - 160, 38, 600), W / 2, 746);
        ctx.textAlign = 'left';
        var bw = (W - 160 - 24) / 2;
        var boxes = [[T('LƯỢT PHÁT', 'PLAYS', '播放次数', '播放次數'), String(d.totalPlays)], [T('THỜI GIAN NGHE', 'LISTENING TIME', '收听时长', '收聽時長'), fmtDur(d.totalSec)]];
        boxes.forEach(function (it, i) {
            var x = 80 + i * (bw + 24);
            rr(ctx, x, 800, bw, 220, 56); ctx.fillStyle = P.chip; ctx.fill();
            ctx.fillStyle = P.sub; ctx.font = '700 28px ' + F; ctx.fillText(it[0], x + 40, 862);
            ctx.fillStyle = P.fg; ctx.font = '800 84px ' + F; ctx.fillText(it[1], x + 40, 968);
        });
        var rows = [];
        if (d.rank) rows.push([T('Xếp hạng', 'Rank', '排名', '排名'), '#' + d.rank + (d.ranked ? ' / ' + d.ranked : '')]);
        if (d.firstTs) rows.push([T('Nghe lần đầu', 'First played', '首次播放', '首次播放'), d.firstTs]);
        if (d.lastTs) rows.push([T('Nghe gần nhất', 'Last played', '最近播放', '最近播放'), d.lastTs]);
        rr(ctx, 80, 1050, W - 160, 200, 56); ctx.fillStyle = P.chip; ctx.fill();
        var cw = (W - 160) / Math.max(1, rows.length);
        rows.forEach(function (r, i) {
            var x = 80 + i * cw + cw / 2;
            ctx.textAlign = 'center';
            ctx.fillStyle = P.sub; ctx.font = '700 26px ' + F; ctx.fillText(r[0].toUpperCase(), x, 1130);
            ctx.fillStyle = P.fg; ctx.font = '800 46px ' + F; ctx.fillText(r[1], x, 1196);
        });
        ctx.fillStyle = P.sub; ctx.font = '600 30px ' + F; ctx.textAlign = 'center';
        ctx.fillText('Media Player', W / 2, H - 50); ctx.textAlign = 'left';
    }

    function draw(canvas) {
        if (data && data.mode === 'track') return drawTrack(canvas);
        var ctx = canvas.getContext('2d'), P = palette(style), d = data, F = appFont();
        canvas.width = W; canvas.height = H;
        var g = ctx.createLinearGradient(0, 0, W, H); g.addColorStop(0, P.bg1); g.addColorStop(1, P.bg2);
        ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
        // hình trang trí mờ
        ctx.save(); ctx.globalAlpha = .12; ctx.fillStyle = P.fg;
        ctx.beginPath(); ctx.arc(W - 90, 150, 300, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(60, H - 120, 220, 0, Math.PI * 2); ctx.fill(); ctx.restore();

        ctx.fillStyle = P.sub; ctx.font = '700 38px ' + F; ctx.textBaseline = 'alphabetic';
        ctx.fillText(T('NGHE NHẠC', 'LISTENING', '听歌', '聽歌') + ' · ' + d.periodLabel.toUpperCase(), 80, 120);
        ctx.fillStyle = P.fg; ctx.font = '800 92px ' + F; ctx.fillText('Recap', 80, 220);

        // thời gian nghe
        rr(ctx, 80, 270, W - 160, 230, 56); ctx.fillStyle = P.chip; ctx.fill();
        ctx.fillStyle = P.sub; ctx.font = '600 34px ' + F; ctx.fillText(T('Tổng thời gian nghe', 'Total listening time', '总收听时长', '總收聽時長'), 124, 336);
        ctx.fillStyle = P.fg; ctx.font = '800 120px ' + F; ctx.fillText(fmtDur(d.totalSec), 124, 458);
        ctx.fillStyle = P.sub; ctx.font = '600 34px ' + F; ctx.textAlign = 'right';
        ctx.fillText(d.totalPlays + ' ' + T('lượt phát', 'plays', '次播放', '次播放'), W - 124, 458); ctx.textAlign = 'left';

        // top bài hát
        rr(ctx, 80, 530, W - 160, 380, 56); ctx.fillStyle = P.chip; ctx.fill();
        var cs = 260, cx = 124, cy = 590;
        ctx.save(); rr(ctx, cx, cy, cs, cs, 40); ctx.clip();
        if (coverImg) ctx.drawImage(coverImg, cx, cy, cs, cs);
        else { ctx.fillStyle = 'rgba(255,255,255,.18)'; ctx.fillRect(cx, cy, cs, cs); ctx.fillStyle = P.fg; ctx.font = '400 150px "Material Symbols Rounded"'; ctx.textAlign = 'center'; ctx.fillText('music_note', cx + cs / 2, cy + cs / 2 + 40); ctx.textAlign = 'left'; }
        ctx.restore();
        var tx = cx + cs + 44, tw = W - 124 - tx;
        ctx.fillStyle = P.sub; ctx.font = '700 32px ' + F; ctx.fillText(T('BÀI HÁT SỐ 1', 'TOP SONG', '最常播放歌曲', '最常播放歌曲'), tx, 650);
        ctx.fillStyle = P.fg; ctx.fillText(fit(ctx, d.topSong ? d.topSong.name : '—', tw, 52, 800), tx, 724);
        ctx.fillStyle = P.sub; ctx.fillText(fit(ctx, d.topSong ? d.topSong.sub : '', tw, 36, 600), tx, 780);
        ctx.font = '700 32px ' + F; ctx.fillStyle = P.fg;
        ctx.fillText(d.topSong ? d.topSong.plays + ' ' + T('lượt', 'plays', '次', '次') + ' · ' + fmtDur(d.topSong.sec) : '', tx, 850);

        // nghệ sĩ + thể loại
        var bw = (W - 160 - 24) / 2;
        [[T('NGHỆ SĨ SỐ 1', 'TOP ARTIST', '最常听歌手', '最常聽歌手'), d.topArtist], [T('THỂ LOẠI NHIỀU NHẤT', 'TOP GENRE', '最常听流派', '最常聽曲風'), d.topGenre]].forEach(function (it, i) {
            var x = 80 + i * (bw + 24);
            rr(ctx, x, 940, bw, 250, 56); ctx.fillStyle = P.chip; ctx.fill();
            ctx.fillStyle = P.sub; ctx.font = '700 28px ' + F; ctx.fillText(it[0], x + 40, 1004);
            ctx.fillStyle = P.fg; ctx.fillText(fit(ctx, it[1] ? it[1].name : '—', bw - 80, 48, 800), x + 40, 1084);
            ctx.fillStyle = P.sub; ctx.font = '600 32px ' + F; ctx.fillText(it[1] ? fmtDur(it[1].sec) : '', x + 40, 1146);
        });
        ctx.fillStyle = P.sub; ctx.font = '600 30px ' + F; ctx.textAlign = 'center';
        ctx.fillText('Media Player', W / 2, H - 70); ctx.textAlign = 'left';
    }

    // Xuất ảnh dùng chung (Lyric Card + Recap): trong app Android dùng cầu nối gốc vì WebView không hỗ trợ <a download> / navigator.share(files)
    function blobToB64(blob) {
        return new Promise(function (res, rej) {
            var r = new FileReader(); r.onload = function () { res(String(r.result).split(',')[1] || ''); }; r.onerror = rej; r.readAsDataURL(blob);
        });
    }
    window.__exportImage = {
        async save(blob, name) {
            var AB = window.AndroidBridge;
            if (AB && typeof AB.saveBackupBytes === 'function') {
                var path = AB.saveBackupBytes(name, await blobToB64(blob));
                if (path) { if (typeof showToast === 'function') showToast(T('Đã lưu vào ', 'Saved to ', '已保存到 ', '已儲存至 ') + path, 'download_done', 3500); return true; }
            }
            var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
            document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
            if (typeof showToast === 'function') showToast(T('Đã lưu ảnh!', 'Image saved!', '已保存图片！', '已儲存圖片！'), 'download_done', 2200);
            return true;
        },
        async share(blob, name, title) {
            var AB = window.AndroidBridge;
            if (AB && typeof AB.shareChunk === 'function') {
                var b64 = await blobToB64(blob);
                var err = AB.shareChunk(String(Date.now()), b64, true, name, 'image/png');
                if (!err) return true;
            }
            var f = new File([blob], name, { type: 'image/png' });
            if (navigator.share && (!navigator.canShare || navigator.canShare({ files: [f] }))) {
                try { await navigator.share({ files: [f], title: title || name }); return true; } catch (e) { if (e && e.name === 'AbortError') return true; }
            }
            return this.save(blob, name);
        }
    };

    function loadCover(url) {
        return new Promise(function (res) {
            if (!url) return res(null);
            var im = new Image(); im.crossOrigin = 'anonymous';
            im.onload = function () { res(im); }; im.onerror = function () { res(null); };
            im.src = url;
        });
    }
    function toBlob(c) { return new Promise(function (r) { c.toBlob(r, 'image/png'); }); }
    function fname() { return (data.mode === 'track' ? 'track_stats_' + String(data.trackName || '') : 'recap_' + String(data.periodLabel)).replace(/[^\w\-]+/g, '_') + '.png'; }
    async function save() { var b = await toBlob(document.getElementById('rc-canvas')); if (b) await window.__exportImage.save(b, fname()); }
    async function share() { var b = await toBlob(document.getElementById('rc-canvas')); if (b) await window.__exportImage.share(b, fname(), 'Recap'); }

    var closeTimer = 0;
    function setBackgroundBlocked(blocked) {
        document.body.classList.toggle('rc-open', !!blocked);
        var app = document.querySelector('.app-container');
        if (app) { try { app.inert = !!blocked; } catch (e) {} }
    }
    function close() {
        clearTimeout(closeTimer);
        var o = document.getElementById('rc-overlay');
        if (o) o.remove();
        // Giữ khóa nền ngắn sau khi đóng để cú chạm tắt dialog không lọt xuống thanh seek
        closeTimer = setTimeout(function () {
            if (!document.getElementById('rc-overlay')) setBackgroundBlocked(false);
        }, 280);
    }
    function render() { var c = document.getElementById('rc-canvas'); if (c) draw(c); document.querySelectorAll('#rc-overlay [data-rc-style]').forEach(function (b) { b.classList.toggle('on', b.dataset.rcStyle === style); }); }

    async function open(payload) {
        data = payload; coverImg = await loadCover(payload.cover);
        try { await document.fonts.load('150px "Material Symbols Rounded"', 'music_note'); } catch (e) {}
        clearTimeout(closeTimer);
        var prev = document.getElementById('rc-overlay');
        if (prev) prev.remove();
        try {
            if (document.activeElement && typeof document.activeElement.blur === 'function') {
                document.activeElement.blur();
            }
        } catch (e) {}
        setBackgroundBlocked(true);
        var o = document.createElement('div'); o.id = 'rc-overlay';
        o.innerHTML = '<div class="rc-sheet" role="dialog" aria-modal="true" aria-label="Recap" tabindex="-1">' +
            '<div class="rc-head"><button type="button" class="rc-x" id="rc-close" aria-label="Close"><span class="material-symbols-rounded">close</span></button><h2>' + (payload.mode === 'track' ? T('Thống kê bài hát', 'Track stats', '歌曲统计', '歌曲統計') : T('Thẻ Recap', 'Recap card', '听歌回顾卡片', '聽歌回顧卡片')) + '</h2></div>' +
            '<div class="rc-stage"><canvas id="rc-canvas"></canvas></div>' +
            '<div class="rc-styles">' + STYLES.map(function (s) { return '<button type="button" class="rc-chip" data-rc-style="' + s.id + '">' + T(s.vi, s.en, s.cn, s.tw) + '</button>'; }).join('') + '</div>' +
            '<div class="rc-actions"><button type="button" class="rc-btn sec" id="rc-save"><span class="material-symbols-rounded">download</span>' + T('Tải PNG', 'Save PNG', '保存 PNG', '儲存 PNG') + '</button>' +
            '<button type="button" class="rc-btn pri" id="rc-share"><span class="material-symbols-rounded">share</span>' + T('Chia sẻ', 'Share', '分享', '分享') + '</button></div></div>';
        document.body.appendChild(o);
        ['pointerdown', 'touchstart', 'mousedown'].forEach(function (ev) {
            o.addEventListener(ev, function (e) { e.stopPropagation(); }, { passive: true });
        });
        o.addEventListener('click', function (e) { if (e.target === o) { e.preventDefault(); e.stopPropagation(); close(); } });
        o.querySelector('#rc-close').addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); close(); });
        o.querySelector('#rc-save').addEventListener('click', save);
        o.querySelector('#rc-share').addEventListener('click', share);
        o.querySelectorAll('[data-rc-style]').forEach(function (b) { b.addEventListener('click', function () { style = b.dataset.rcStyle; render(); }); });
        render();
        var sheet = o.querySelector('.rc-sheet');
        if (sheet) { try { sheet.focus({ preventScroll: true }); } catch (e) { try { sheet.focus(); } catch (e2) {} } }
    }
    window.__openRecapCard = open;
    window.__closeRecapCard = function () { if (document.getElementById('rc-overlay')) { close(); return true; } return false; };
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && window.__closeRecapCard()) e.stopPropagation(); }, true);
})();
