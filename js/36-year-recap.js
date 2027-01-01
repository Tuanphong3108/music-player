/* Year Recap: màn hình story "Bản nhìn lại" cả năm (10 trang, tự chuyển, chạm để qua trang).
 * - Dữ liệu lấy từ lịch sử nghe qua window.__recapSource() (js/20-mobile-home.js), chỉ đọc, không ghi gì.
 * - Mở bằng window.__openYearRecap([năm]); nút "Tạo Recap" ở Thống kê > Năm nay và thẻ ở Home đều gọi hàm này.
 * - Thẻ ở Home chỉ hiện từ 20/12 đến hết tháng 1 năm sau (window.__yearRecapCardHtml / __yearRecapBindCard).
 * - Chia sẻ dùng lại thẻ canvas cũ (window.__openRecapCard). Đóng bằng window.__closeYearRecap() (nút Back của Android). */
(function () {
    'use strict';

    var PAGE_MS = 7000;
    var MIN_SEC = 30 * 60;   // nghe chưa đủ 30 phút trong năm thì chưa có Recap
    // Xoay vòng 6 cặp màu theo vai trò Material của chính app (đổi theo theme / hình nền); app chỉ định nghĩa một phần
    // các vai trò nên mỗi màu có phương án dự phòng, và trang liền kề luôn khác màu nhau
    var C = function (n) { return 'var(--md-sys-color-' + n + ')'; };
    var PALETTES = [
        [C('primary'), C('on-primary')],
        [C('primary-container'), C('on-primary-container')],
        ['var(--md-sys-color-tertiary-container, color-mix(in srgb, ' + C('primary-container') + ' 55%, ' + C('surface') + '))', 'var(--md-sys-color-on-tertiary-container, ' + C('on-surface') + ')'],
        [C('secondary-container'), 'var(--md-sys-color-on-secondary-container, ' + C('on-surface') + ')'],
        ['color-mix(in srgb, ' + C('primary') + ' 38%, ' + C('surface') + ')', C('on-surface')],
        ['var(--md-sys-color-tertiary, color-mix(in srgb, ' + C('primary') + ' 70%, ' + C('secondary-container') + '))', 'var(--md-sys-color-on-tertiary, ' + C('on-primary') + ')']
    ];
    var BACKDROPS = [[58, 56], [-34, -4], [52, -10], [-38, 52], [56, 30], [-30, 20]];   // vị trí (% màn hình) của hình trang trí ở từng trang

    // ---------- Tiện ích ----------
    function lang() {
        try {
            var l = localStorage.getItem('settings_language') || document.documentElement.lang || '';
            if (l === 'zh-TW') return 'zh-TW';
            if (/^zh/i.test(l)) return 'zh-CN';
            return /^en/i.test(l) ? 'en' : 'vi';
        } catch (e) { return 'vi'; }
    }
    function T(vi, en) {
        var l = lang();
        if (l === 'vi') return vi;
        if (l === 'en') return en;
        return window.__phrase ? window.__phrase(vi, en) : en;
    }
    function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
    function reduceMotion() { try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } }
    function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
    function fmtShort(sec) {
        sec = Math.max(0, Math.round(sec));
        var vi = lang() === 'vi';
        if (sec < 60) return sec + 's';
        var tm = Math.round(sec / 60);
        if (tm < 60) return tm + (vi ? 'ph' : 'm');
        var h = Math.floor(tm / 60), m = tm % 60;
        return h + (vi ? 'g' : 'h') + (m ? m + (vi ? 'ph' : 'm') : '');
    }
    function fmtLong(sec) {
        var tm = Math.max(0, Math.round(sec / 60)), h = Math.floor(tm / 60), m = tm % 60;
        if (h <= 0) return m + T(' phút', ' min');
        return h + T(' giờ', ' h') + (m ? ' ' + m + T(' phút', ' min') : '');
    }
    function artistLabel(a) { try { return window.__artistLabel ? window.__artistLabel(a) : (a || 'Unknown Artist'); } catch (e) { return a || 'Unknown Artist'; } }
    function albumLabel(a) { try { return window.__albumLabel ? window.__albumLabel(a) : (a || 'Unknown Album'); } catch (e) { return a || 'Unknown Album'; } }
    function isUnknown(s) { return !s || /^unknown/i.test(String(s).trim()); }
    function dayIndex(d) { return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000); }

    // ---------- Tính toán ----------
    function compute(year) {
        if (typeof window.__recapSource !== 'function') return null;
        var src = window.__recapSource();
        var start = new Date(year, 0, 1).getTime(), end = new Date(year + 1, 0, 1).getTime();
        var live = new Map();
        (src.pool || []).forEach(function (tr) {
            var m = tr && src.meta(tr);
            if (!m) return;
            live.set(m.k, { m: m, tr: tr });
            if (tr.nativeLocation) live.set(String(tr.nativeLocation).toLowerCase(), { m: m, tr: tr });
        });
        var ev = [];
        (src.events || []).forEach(function (e) {
            var ts = Number(e.ts) || 0;
            if (ts < start || ts >= end) return;
            var l = live.get(String(e.k || '').toLowerCase());
            ev.push(l
                ? { ts: ts, sec: Number(e.sec) || 0, k: l.m.k, t: l.m.title, ar: l.m.artist, al: l.m.album, g: l.m.genre, tr: l.tr }
                : { ts: ts, sec: Number(e.sec) || 0, k: e.k, t: e.t || e.k, ar: e.ar, al: e.al, g: e.g, tr: null });
        });
        if (!ev.length) return null;
        var tot0 = 0; ev.forEach(function (e) { tot0 += e.sec; });
        if (tot0 < MIN_SEC) return { tooLittle: true };
        ev.sort(function (a, b) { return a.ts - b.ts; });

        var totalSec = 0; ev.forEach(function (e) { totalSec += e.sec; });
        var now = Date.now();
        var elapsedDays = Math.max(1, Math.ceil((Math.min(now, end) - start) / 86400000));

        function agg(idFn, nameFn, subFn) {
            var m = new Map();
            ev.forEach(function (e) {
                var id = idFn(e); if (!id) return;
                var c = m.get(id);
                if (!c) { c = { id: id, name: nameFn(e), sub: subFn ? subFn(e) : '', sec: 0, plays: 0, cover: '', k: e.k, songs: new Set(), tr: null }; m.set(id, c); }
                c.sec += e.sec; c.plays += 1; c.songs.add(e.k);
                if (!c.cover && e.tr && e.tr.cover) { c.cover = e.tr.cover; c.tr = e.tr; }
            });
            return Array.from(m.values()).sort(function (a, b) { return (b.sec - a.sec) || (b.plays - a.plays); });
        }
        var songs = agg(function (e) { return e.k; }, function (e) { return e.t || e.k; }, function (e) { return artistLabel(e.ar); });
        var artists = agg(function (e) { return String(e.ar || 'Unknown Artist').toLowerCase(); }, function (e) { return artistLabel(e.ar); });
        var albums = agg(function (e) { return String(e.al || 'Unknown Album').toLowerCase(); }, function (e) { return albumLabel(e.al); }, function (e) { return artistLabel(e.ar); });
        var genres = agg(function (e) { return String(e.g || 'Unknown').toLowerCase(); }, function (e) { return e.g || 'Unknown'; });
        // Bìa cho nghệ sĩ / album lấy từ bài nghe nhiều nhất của họ nếu bài đầu tiên không có bìa
        function topCover(list, keyFn) {
            list.forEach(function (x) {
                if (x.cover) return;
                for (var i = 0; i < songs.length; i++) {
                    var s = songs[i];
                    if (s.cover && keyFn(x, s)) { x.cover = s.cover; break; }
                }
            });
        }
        var songMeta = new Map(); ev.forEach(function (e) { if (!songMeta.has(e.k)) songMeta.set(e.k, e); });
        topCover(artists, function (x, s) { var e = songMeta.get(s.k); return e && String(e.ar || 'Unknown Artist').toLowerCase() === x.id; });
        topCover(albums, function (x, s) { var e = songMeta.get(s.k); return e && String(e.al || 'Unknown Album').toLowerCase() === x.id; });

        // Theo tháng / giờ / thứ (tách thời lượng qua ranh giới giờ, ngày, tháng)
        var months = new Array(12).fill(0), hours = new Array(24).fill(0), wdays = new Array(7).fill(0);
        var dayMap = new Map();
        ev.forEach(function (e) {
            var cur = e.ts, remain = Math.max(0, e.sec);
            if (remain <= 0) {
                var d0 = new Date(cur), di0 = dayIndex(d0);
                if (!dayMap.has(di0)) dayMap.set(di0, { di: di0, date: new Date(d0.getFullYear(), d0.getMonth(), d0.getDate()), sec: 0 });
                return;
            }
            while (remain > 0 && cur < end) {
                var cd = new Date(cur);
                var nextHour = new Date(cd.getFullYear(), cd.getMonth(), cd.getDate(), cd.getHours() + 1, 0, 0, 0).getTime();
                if (nextHour <= cur) nextHour = cur + 3600000;
                var segEnd = Math.min(nextHour, end);
                var chunkSec = Math.min(remain, (segEnd - cur) / 1000);
                if (chunkSec <= 0) break;
                months[cd.getMonth()] += chunkSec;
                hours[cd.getHours()] += chunkSec;
                wdays[cd.getDay()] += chunkSec;
                var di = dayIndex(cd), c = dayMap.get(di);
                if (!c) { c = { di: di, date: new Date(cd.getFullYear(), cd.getMonth(), cd.getDate()), sec: 0 }; dayMap.set(di, c); }
                c.sec += chunkSec;
                cur = segEnd;
                remain -= chunkSec;
            }
        });
        var bestMonth = 0; months.forEach(function (v, i) { if (v > months[bestMonth]) bestMonth = i; });
        var bestWday = 0; wdays.forEach(function (v, i) { if (v > wdays[bestWday]) bestWday = i; });
        var bestDay = null; dayMap.forEach(function (v) { if (!bestDay || v.sec > bestDay.sec) bestDay = v; });
        var dayKeys = Array.from(dayMap.keys()).sort(function (a, b) { return a - b; });
        var streak = 0, run = 0, prev = null;
        dayKeys.forEach(function (d) { run = (prev !== null && d === prev + 1) ? run + 1 : 1; if (run > streak) streak = run; prev = d; });
        // Phiên nghe: cách nhau <= 20 phút là cùng một phiên
        var sessions = [], lastS = null;
        ev.forEach(function (e) {
            if (lastS && e.ts - lastS.end <= 20 * 60000) { lastS.end = e.ts + e.sec * 1000; lastS.sec += e.sec; }
            else { lastS = { end: e.ts + e.sec * 1000, sec: e.sec }; sessions.push(lastS); }
        });
        var longestSession = sessions.reduce(function (m, s) { return Math.max(m, s.sec); }, 0);
        // Khung giờ
        function sumH(from, to) { var s = 0; for (var h = from; h !== to; h = (h + 1) % 24) s += hours[h]; return s; }
        var parts = [
            { id: 'morning', sec: sumH(5, 11), icon: 'coffee' },
            { id: 'afternoon', sec: sumH(11, 17), icon: 'light_mode' },
            { id: 'evening', sec: sumH(17, 22), icon: 'wb_twilight' },
            { id: 'night', sec: sumH(22, 5), icon: 'bedtime' }
        ];
        var persona = parts.slice().sort(function (a, b) { return b.sec - a.sec; })[0];

        return {
            soFar: year === new Date().getFullYear() && new Date().getMonth() < 11,
            year: year, events: ev, totalSec: totalSec, totalPlays: ev.length, elapsedDays: elapsedDays,
            avgPerDay: totalSec / elapsedDays, activeDays: dayKeys.length,
            songs: songs, artists: artists, albums: albums, genres: genres,
            months: months, bestMonth: bestMonth, hours: hours, wdays: wdays, bestWday: bestWday, bestDay: bestDay,
            streak: streak, longestSession: longestSession, persona: persona, first: ev[0]
        };
    }

    // ---------- Hình dạng ----------
    // Đường cong Bézier mượt (Catmull-Rom) thay cho đa giác: không lộ cạnh ở kích thước lớn; mọi hình có cùng số lệnh nên biến hình (d:path) nội suy được
    function cookiePath(n, amp, steps, scale) {
        var N = 72, P = [], i, f = function (v) { return (Math.round(v * 10000) / 10000).toString(); };
        for (i = 0; i < N; i++) {
            var a = (i / N) * Math.PI * 2, r = 0.5 * (1 - amp * (1 - Math.cos(n * a)) / 2);
            P.push([(0.5 + r * Math.cos(a)) * scale, (0.5 + r * Math.sin(a)) * scale]);
        }
        var d = 'M' + f(P[0][0]) + ',' + f(P[0][1]);
        for (i = 0; i < N; i++) {
            var p0 = P[(i + N - 1) % N], p1 = P[i], p2 = P[(i + 1) % N], p3 = P[(i + 2) % N];
            d += 'C' + f(p1[0] + (p2[0] - p0[0]) / 6) + ',' + f(p1[1] + (p2[1] - p0[1]) / 6) + ' ' + f(p2[0] - (p3[0] - p1[0]) / 6) + ',' + f(p2[1] - (p3[1] - p1[1]) / 6) + ' ' + f(p2[0]) + ',' + f(p2[1]);
        }
        return d + 'Z';
    }
    var COOKIE = cookiePath(12, 0.11, 180, 1);        // toạ độ 0..1 cho clipPath
    var COOKIE100 = cookiePath(12, 0.11, 180, 100);   // toạ độ 0..100 cho SVG viewBox 100
    var MORPH = [cookiePath(10, 0.2, 160, 100), cookiePath(12, 0.1, 160, 100), cookiePath(8, 0.34, 160, 100), cookiePath(9, 0.13, 160, 100)];
    function ensureKeyframes() {
        if (document.getElementById('yr-kf')) return;
        var st = document.createElement('style'); st.id = 'yr-kf';
        st.textContent = '@keyframes yrMorph{0%,100%{d:path("' + MORPH[0] + '")}25%{d:path("' + MORPH[1] + '")}50%{d:path("' + MORPH[2] + '")}75%{d:path("' + MORPH[3] + '")}}';
        document.head.appendChild(st);
    }
    function backdropHtml() { return '<svg class="yr-bd" viewBox="0 0 100 100" aria-hidden="true"><path d="' + MORPH[0] + '"/></svg>'; }
    function initials(name) {
        var w = String(name || '').split(/\s+/).filter(Boolean).slice(0, 2).map(function (x) { return x.charAt(0).toUpperCase(); }).join('');
        return w || '♪';
    }
    function defsHtml() {
        return '<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs><clipPath id="yr-cookie" clipPathUnits="objectBoundingBox"><path d="' + COOKIE + '"/></clipPath></defs></svg>';
    }
    function monoHtml(name, cls) { return '<span class="' + cls + ' yr-mono">' + esc(initials(name)) + '</span>'; }
    function coverHtml(src, cls, mono) {
        if (!src && mono) return monoHtml(mono, cls);
        if (src) return '<img class="' + cls + '" src="' + esc(src) + '" alt="" draggable="false" onerror="this.replaceWith(Object.assign(document.createElement(\'span\'),{className:\'' + cls + ' yr-nocover material-symbols-rounded\',textContent:\'music_note\'}))">';
        return '<span class="' + cls + ' yr-nocover material-symbols-rounded">music_note</span>';
    }
    function rankRow(rank, cover, title, sub, val, round, mono) {
        return '<div class="yr-row a"><b>' + rank + '</b>' + coverHtml(cover, 'yr-rc' + (round ? ' round' : ''), mono ? title : '') +
            '<span class="yr-rt"><i>' + esc(title) + '</i>' + (sub ? '<em>' + esc(sub) + '</em>' : '') + '</span><span class="yr-rv">' + esc(val) + '</span></div>';
    }
    function monthName(i) {
        if (lang() === 'vi') return 'Tháng ' + (i + 1);
        try { return new Date(2000, i, 1).toLocaleString(lang() === 'en' ? 'en' : lang(), { month: 'long' }); } catch (e) { return 'Month ' + (i + 1); }
    }
    function wdayName(i) {
        var vi = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
        if (lang() === 'vi') return vi[i];
        try { return new Date(2023, 0, 1 + i).toLocaleString(lang(), { weekday: 'long' }); } catch (e) { return vi[i]; }
    }
    function fmtDate(d) {
        if (lang() === 'vi') return d.getDate() + ' thg ' + (d.getMonth() + 1) + ', ' + d.getFullYear();
        try { return d.toLocaleDateString(lang(), { day: 'numeric', month: 'short', year: 'numeric' }); } catch (e) { return d.toDateString(); }
    }

    // ---------- Các trang ----------
    function buildPages(D) {
        var Y = D.year, pages = [], i;
        var sec = function (n) { return Math.max(0, n); };

        pages.push({ pal: 0, html: function () {
            return '<div class="yr-p yr-center">' +
                '<div class="yr-kick a">' + T('Bản nhìn lại Media Player', 'Media Player Recap') + (D.soFar ? '<small>' + T('Tính đến hôm nay', 'So far this year') + '</small>' : '') + '</div>' +
                '<div class="yr-hero a"><svg viewBox="0 0 100 100" class="yr-hero-bg" aria-hidden="true"><path d="' + COOKIE100 + '"/></svg><span>' + Y + '</span></div>' +
                '<h1 class="yr-h1 a">' + T('Năm âm nhạc của bạn', 'Your year in music') + '</h1>' +
                '<p class="yr-lead a">' + T('Nhìn lại những giai điệu, nghệ sĩ và khoảnh khắc đồng hành cùng bạn suốt cả năm.', 'A look back at the tunes, artists and moments that kept you company all year.') + '</p>' +
                '<div class="yr-hint a">' + T('Chạm để tiếp tục', 'Tap to continue') + ' <span class="material-symbols-rounded">arrow_forward</span></div></div>';
        } });

        var mins = Math.round(D.totalSec / 60), hrs = Math.round(D.totalSec / 3600);
        pages.push({ pal: 1, blob: true, html: function () {
            return '<div class="yr-p">' +
                '<div class="yr-k a">' + T('Trong năm ' + Y + ' bạn đã nghe', 'In ' + Y + ' you listened for') + '</div>' +
                '<div class="yr-big a"><span class="yr-count" data-to="' + mins + '">' + mins + '</span></div>' +
                '<div class="yr-unit a">' + T('phút', 'minutes') + '</div>' +
                '<p class="yr-lead a">' + (hrs >= 1 ? T('Tương đương khoảng ' + hrs + ' giờ nghe nhạc liên tục.', 'About ' + hrs + ' hours of non-stop music.') : T('Hành trình âm nhạc của bạn mới bắt đầu.', 'Your music journey is just getting started.')) + '</p>' +
                '<div class="yr-tiles">' +
                '<div class="yr-tile a"><span>' + T('Trung bình mỗi ngày', 'Daily average') + '</span><b>' + fmtShort(D.avgPerDay) + '</b></div>' +
                '<div class="yr-tile a"><span>' + T('Số ngày có nghe nhạc', 'Days with music') + '</span><b>' + D.activeDays + '</b></div></div></div>';
        } });

        pages.push({ pal: 2, html: function () {
            var mx = Math.max.apply(null, D.months) || 1, bars = '';
            for (i = 0; i < 12; i++) {
                var h = D.months[i] > 0 ? Math.max(0.1, D.months[i] / mx) : 0;
                bars += '<div class="yr-mcol' + (i === D.bestMonth ? ' on' : '') + '"><div class="yr-mbar"><i style="--h:' + h.toFixed(3) + ';--d:' + (i * 45) + 'ms"></i></div><span>' + (i + 1) + '</span></div>';
            }
            return '<div class="yr-p">' +
                '<div class="yr-k a">' + T('Tháng nghe nhạc nhiều nhất', 'Your top month') + '</div>' +
                '<div class="yr-big sm a">' + esc(monthName(D.bestMonth)) + '</div>' +
                '<div class="yr-lead a">' + esc(fmtLong(D.months[D.bestMonth])) + ' ' + T('nghe nhạc', 'of music') + '</div>' +
                '<div class="yr-mbars a">' + bars + '</div></div>';
        } });

        pages.push({ pal: 3, html: function () {
            var mx = Math.max.apply(null, D.hours) || 1, bars = '', R0 = 62, R1 = 150;
            for (i = 0; i < 24; i++) {
                var ang = (i / 24) * 360, len = 14 + (D.hours[i] / mx) * (R1 - R0 - 14);
                bars += '<rect class="yr-hb" x="-5" y="' + (-R0 - len).toFixed(1) + '" width="10" height="' + len.toFixed(1) + '" rx="5" transform="rotate(' + ang + ')" style="--d:' + (i * 28) + 'ms"/>';
            }
            var per = { morning: [T('Chú chim sớm', 'Early bird'), T('Bạn bắt đầu ngày mới với âm nhạc. Buổi sáng là thời gian nghe nhạc chủ yếu của bạn.', 'You start the day with music. Mornings are when you listen most.')],
                afternoon: [T('Nhịp buổi chiều', 'Afternoon groover'), T('Âm nhạc tiếp thêm năng lượng cho bạn giữa ngày. Buổi chiều là lúc bạn nghe nhiều nhất.', 'Music keeps you going through the day. Afternoons are when you listen most.')],
                evening: [T('Hồn buổi tối', 'Evening soul'), T('Bạn thư giãn cùng âm nhạc khi ngày dần tắt. Buổi tối là thời gian nghe nhạc chủ yếu của bạn.', 'You unwind with music as the day fades. Evenings are when you listen most.')],
                night: [T('Cú đêm', 'Night owl'), T('Càng khuya bạn càng hợp với âm nhạc. Ban đêm là thời gian nghe nhạc chủ yếu của bạn.', 'The later it gets, the better the music. Nights are when you listen most.')] }[D.persona.id];
            var use24h = (function () {
                try {
                    var opts = new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions();
                    if (opts && (opts.hourCycle === 'h23' || opts.hourCycle === 'h24')) return true;
                    if (opts && (opts.hourCycle === 'h11' || opts.hourCycle === 'h12')) return false;
                    if (opts && typeof opts.hour12 === 'boolean') return !opts.hour12;
                } catch (e) {}
                return lang() === 'vi';
            })();
            var clLbl = use24h ? ['00:00', '06:00', '12:00', '18:00'] : ['12 AM', '6 AM', '12 PM', '6 PM'];
            return '<div class="yr-p yr-center">' +
                '<div class="yr-k a">' + T('Đồng hồ nghe nhạc của bạn', 'Your listening clock') + '</div>' +
                '<div class="yr-clock a"><svg viewBox="-170 -170 340 340" aria-hidden="true">' + bars + '</svg>' +
                '<i class="yr-cl t">' + clLbl[0] + '</i><i class="yr-cl r">' + clLbl[1] + '</i><i class="yr-cl b">' + clLbl[2] + '</i><i class="yr-cl l">' + clLbl[3] + '</i>' +
                '<div class="yr-clc"><svg viewBox="0 0 100 100"><path d="' + COOKIE100 + '"/></svg><span class="material-symbols-rounded">' + D.persona.icon + '</span></div></div>' +
                '<h2 class="yr-h2 a">' + esc(per[0]) + '</h2><p class="yr-lead a">' + esc(per[1]) + '</p>' +
                '<div class="yr-chip a">' + T('Ngày yêu thích: ', 'Favourite day: ') + esc(wdayName(D.bestWday)) + '</div></div>';
        } });

        pages.push({ pal: 4, blob: true, html: function () {
            var f = D.first;
            return '<div class="yr-p">' +
                '<div class="yr-k a">' + T('Chuỗi ngày dài nhất', 'Longest streak') + '</div>' +
                '<div class="yr-big a"><span class="yr-count" data-to="' + D.streak + '">' + D.streak + '</span></div>' +
                '<div class="yr-unit a">' + T('ngày liên tiếp', 'days in a row') + '</div>' +
                '<div class="yr-tiles">' +
                '<div class="yr-tile a"><span>' + T('Phiên nghe dài nhất', 'Longest session') + '</span><b>' + fmtShort(D.longestSession) + '</b></div>' +
                '<div class="yr-tile a"><span>' + T('Ngày nghe nhiều nhất', 'Busiest day') + '</span><b class="s">' + esc(fmtDate(D.bestDay.date)) + '</b><small>' + fmtShort(D.bestDay.sec) + '</small></div></div>' +
                '<div class="yr-first a">' + coverHtml(f.tr && f.tr.cover, 'yr-rc big') + '<span class="yr-rt"><em>' + T('Bài hát đầu tiên trong năm', 'First song of the year') + '</em><i>' + esc(f.t) + '</i><em>' + esc(artistLabel(f.ar)) + '</em></span></div></div>';
        } });

        var g0 = D.genres.filter(function (g) { return !isUnknown(g.id); });
        if (g0.length) pages.push({ pal: 5, blob: true, html: function () {
            var pct = function (x) { return Math.round(x.sec / Math.max(1, D.totalSec) * 100); };
            return '<div class="yr-p">' +
                '<div class="yr-k a">' + T('Thể loại hàng đầu của bạn', 'Your top genre') + '</div>' +
                '<div class="yr-big sm a">' + esc(g0[0].name) + '</div>' +
                '<div class="yr-lead a">' + T(pct(g0[0]) + '% tổng thời gian nghe của bạn', pct(g0[0]) + '% of your listening time') + '</div>' +
                '<div class="yr-rows">' + g0.slice(0, 3).map(function (g, n) { return '<div class="yr-row a ' + (n === 0 ? 'hl' : '') + '"><b class="yr-rank">' + (n + 1) + '</b><span class="yr-rt"><i>' + esc(g.name) + '</i></span><span class="yr-rv">' + pct(g) + '%</span></div>'; }).join('') + '</div></div>';
        } });

        var a0 = D.albums.filter(function (a) { return !isUnknown(a.id); });
        if (a0.length) pages.push({ pal: 0, html: function () {
            var a = a0[0], b = a0[1];
            return '<div class="yr-p">' +
                '<div class="yr-k a">' + T('Album hàng đầu', 'Your top album') + '</div>' +
                '<div class="yr-stack a">' + (b ? coverHtml(b.cover, 'yr-stack-b') : '') + coverHtml(a.cover, 'yr-stack-a') + '</div>' +
                '<h2 class="yr-h2 left a">' + esc(a.name) + '</h2><div class="yr-lead left a">' + esc(a.sub) + '</div>' +
                '<div class="yr-chips a"><span>' + fmtShort(a.sec) + '</span><span>' + a.plays + ' ' + T('lượt phát', 'plays') + '</span></div>' +
                (b ? rankRow(2, b.cover, b.name, '', fmtShort(b.sec), false) : '') +
                '<p class="yr-foot a">' + T('Bạn đã nghe ' + a0.length + ' album khác nhau', 'You listened to ' + a0.length + ' different albums') + '</p></div>';
        } });

        var r0 = D.artists.filter(function (a) { return !isUnknown(a.id); });
        if (r0.length) pages.push({ pal: 1, html: function () {
            var a = r0[0], b = r0[1];
            return '<div class="yr-p">' +
                '<div class="yr-k a">' + T('Nghệ sĩ hàng đầu', 'Your top artist') + '</div>' +
                '<div class="yr-cookie a">' + coverHtml(a.cover, 'yr-cookie-img', a.name) + '</div>' +
                '<h2 class="yr-h2 left a">' + esc(a.name) + '</h2>' +
                '<div class="yr-chips a"><span>' + fmtShort(a.sec) + '</span><span>' + a.songs.size + ' ' + T('bài hát', 'songs') + '</span></div>' +
                (b ? rankRow(2, b.cover, b.name, '', fmtShort(b.sec), true, true) : '') +
                '<p class="yr-foot a">' + T('Bạn đã nghe ' + r0.length + ' nghệ sĩ khác nhau', 'You listened to ' + r0.length + ' different artists') + '</p></div>';
        } });

        pages.push({ pal: 2, html: function () {
            var s = D.songs[0];
            return '<div class="yr-p tight">' +
                '<div class="yr-k a">' + T('Bài hát hàng đầu', 'Your top song') + '</div>' +
                '<div class="yr-vinyl a"><i class="yr-disc"></i>' + coverHtml(s.cover, 'yr-vinyl-img') + '</div>' +
                '<h2 class="yr-h2 left clamp a">' + esc(s.name) + '</h2><div class="yr-lead left clamp1 a">' + esc(s.sub) + '</div>' +
                '<div class="yr-chips a"><span>' + s.plays + ' ' + T('lượt phát', 'plays') + '</span><span>' + fmtShort(s.sec) + '</span></div>' +
                '<div class="yr-rows">' + D.songs.slice(1, 5).map(function (x, n) { return rankRow(n + 2, x.cover, x.name, x.sub, '', false); }).join('') + '</div>' +
                '<p class="yr-foot a">' + T('Bạn đã nghe ' + D.songs.length + ' bài hát khác nhau', 'You listened to ' + D.songs.length + ' different songs') + '</p></div>';
        } });

        pages.push({ pal: 3, last: true, html: function () {
            var g = g0[0], r = r0[0], s = D.songs[0], al = a0[0];
            function item(label, name, cover, round) {
                return '<div class="yr-sitem a">' + (cover !== null ? coverHtml(cover, 'yr-rc' + (round ? ' round' : ''), round ? name : '') : '') + '<span class="yr-rt"><em>' + label + '</em><i>' + esc(name) + '</i></span></div>';
            }
            return '<div class="yr-p yr-sum">' +
                '<div class="yr-k a">' + T('Nhìn lại cả năm của bạn', 'Your year at a glance') + '</div>' +
                '<div class="yr-card a"><div class="yr-card-h"><svg viewBox="0 0 100 100" aria-hidden="true"><path d="' + COOKIE100 + '"/></svg><span>' + T('Bản nhìn lại Media Player', 'Media Player Recap') + '</span></div>' +
                '<h2>' + T('Âm nhạc năm ' + Y + ' của tôi', 'My ' + Y + ' in music') + '</h2>' +
                '<div class="yr-card-m"><span>' + T('Số phút đã nghe', 'Minutes listened') + '</span><b>' + mins + '</b></div>' +
                (r ? item(T('Nghệ sĩ hàng đầu', 'Top artist'), r.name, r.cover, true) : '') +
                item(T('Bài hát hàng đầu', 'Top song'), s.name, s.cover, false) +
                (g ? item(T('Thể loại hàng đầu', 'Top genre'), g.name, null) : '') +
                (al ? item(T('Album hàng đầu', 'Top album'), al.name, al.cover, false) : '') + '</div>' +
                '<div class="yr-acts a">' +
                '<button type="button" class="yr-btn pri" data-yr="share"><span class="material-symbols-rounded">share</span>' + T('Chia sẻ', 'Share') + '</button>' +
                '<button type="button" class="yr-btn sec" data-yr="mix"><span class="material-symbols-rounded">play_arrow</span>' + T('Phát mix tổng kết', 'Play recap mix') + '</button>' +
                '<button type="button" class="yr-btn out" data-yr="save"><span class="material-symbols-rounded">playlist_add</span>' + T('Lưu thành danh sách phát', 'Save as playlist') + '</button>' +
                '<button type="button" class="yr-btn txt" data-yr="again"><span class="material-symbols-rounded">replay</span>' + T('Xem lại', 'Watch again') + '</button></div></div>';
        } });
        return pages;
    }

    // ---------- Màn hình story ----------
    var S = null; // phiên đang mở
    var yrWakeLock = null;

    function yrAcquireWakeLock() {
        try {
            if (!S || !('wakeLock' in navigator) || yrWakeLock) return;
            navigator.wakeLock.request('screen').then(function (wl) {
                if (!S) { try { wl.release(); } catch (e) {} return; }
                yrWakeLock = wl;
                wl.addEventListener('release', function () { yrWakeLock = null; });
            }).catch(function () {});
        } catch (e) {}
    }
    function yrReleaseWakeLock() {
        if (yrWakeLock) {
            try { yrWakeLock.release(); } catch (e) {}
            yrWakeLock = null;
        }
    }

    function setBackgroundBlocked(b) {
        document.body.classList.toggle('yr-open', !!b);
        var app = document.querySelector('.app-container');
        if (app) { try { app.inert = !!b; } catch (e) {} }
    }
    function applyPalette(o, idx) {
        var p = PALETTES[idx % PALETTES.length];
        o.style.setProperty('--yr-bg', p[0]);
        o.style.setProperty('--yr-fg', p[1]);
        var bd = BACKDROPS[idx % BACKDROPS.length];
        o.style.setProperty('--bd-x', bd[0] + '%'); o.style.setProperty('--bd-y', bd[1] + '%');
        try {
            var m = document.getElementById('theme-meta');
            if (m) {
                if (S && !S.prevTheme) S.prevTheme = m.getAttribute('content');
                var pr = document.createElement('i'); pr.style.cssText = 'position:absolute;width:0;height:0;visibility:hidden;background:' + p[0];
                o.appendChild(pr); var c = getComputedStyle(pr).backgroundColor; pr.remove();
                if (c) m.setAttribute('content', c);
            }
        } catch (e) {}
    }
    function countUp(root) {
        root.querySelectorAll('.yr-count').forEach(function (el) {
            var to = Number(el.dataset.to) || 0;
            if (reduceMotion() || to < 2) { el.textContent = String(to); return; }
            var t0 = performance.now(), dur = 1100;
            el.textContent = '0';
            (function step(t) {
                if (!el.isConnected) return;
                var k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
                el.textContent = String(Math.round(to * e));
                if (k < 1) requestAnimationFrame(step);
            })(t0);
        });
    }
    function layoutBars() {
        if (!S) return;
        S.fills.forEach(function (f, i) {
            f.style.transform = 'scaleX(' + (i < S.idx ? 1 : i === S.idx ? S.prog : 0) + ')';
        });
    }
    function show(idx, dir) {
        if (!S) return;
        idx = Math.max(0, Math.min(S.pages.length - 1, idx));
        var page = S.pages[idx], o = S.el, stage = o.querySelector('.yr-stage');
        S.idx = idx; S.prog = 0; S.last = !!page.last;
        applyPalette(o, idx);
        o.classList.toggle('is-last', S.last);
        stage.querySelectorAll('.yr-pg').forEach(function (prev) {
            if (prev.classList.contains('out')) { prev.remove(); return; }
            prev.classList.add('out');
            prev.classList.toggle('back', dir < 0);
            setTimeout(function () { if (prev.parentNode) prev.remove(); }, 380);
        });
        var pg = document.createElement('div');
        pg.className = 'yr-pg' + (dir < 0 ? ' back' : '');
        pg.innerHTML = page.html();
        pg.querySelectorAll('.a').forEach(function (el, n) { el.style.setProperty('--i', n); });
        stage.appendChild(pg);
        if (S.last) pg.scrollTop = 0;
        countUp(pg);
        layoutBars();
        S.t0 = performance.now(); S.pausedAcc = 0;
    }
    function go(delta) {
        if (!S) return;
        var n = S.idx + delta;
        if (n < 0) { show(0, -1); return; }
        if (n >= S.pages.length) return;
        show(n, delta);
    }
    function tick(t) {
        if (!S) return;
        S.raf = requestAnimationFrame(tick);
        var dt = t - (S.lastT || t); S.lastT = t;
        if (S.last || S.paused || S.holding || document.hidden) return;
        S.prog += dt / PAGE_MS;
        if (S.prog >= 1) { S.prog = 1; layoutBars(); go(1); return; }
        layoutBars();
    }
    function setPaused(p) {
        if (!S) return;
        S.paused = p;
        var b = S.el.querySelector('[data-yr="pause"] span');
        if (b) b.textContent = p ? 'play_arrow' : 'pause';
        S.el.classList.toggle('is-paused', p);
    }

    function close() {
        if (!S) return false;
        var o = S.el, s = S;
        cancelAnimationFrame(s.raf);
        document.removeEventListener('visibilitychange', s.vis);
        yrReleaseWakeLock();
        window.__yrLockAccent = false;
        try { var m = document.getElementById('theme-meta'); if (m && s.prevTheme) m.setAttribute('content', s.prevTheme); } catch (e) {}
        if (s.prevPlayback && window.__mcpPlayerApi && typeof window.__mcpPlayerApi.restoreSnapshot === 'function') {
            try { window.__mcpPlayerApi.restoreSnapshot(s.prevPlayback); } catch (e) {}
        } else if (typeof s.prevRepeat === 'number' && window.__mcpPlayerApi && typeof window.__mcpPlayerApi.setRepeat === 'function') {
            try { window.__mcpPlayerApi.setRepeat(s.prevRepeat); } catch (e) {}
        }
        if (s.prevShuffle && window.__mcpPlayerApi && typeof window.__mcpPlayerApi.setShuffle === 'function') {
            try { window.__mcpPlayerApi.setShuffle(true); } catch (e) {}
        }
        try {
            if (typeof window.__refreshDynamicAccent === 'function') {
                var cur = (typeof playlist !== 'undefined' && typeof currentIndex === 'number') ? playlist[currentIndex] : null;
                if (cur) window.__refreshDynamicAccent(cur, false);
            }
        } catch (e) {}
        S = null;
        o.classList.add('closing');
        setTimeout(function () { o.remove(); if (!document.getElementById('yr-overlay')) setTimeout(function () { if (!document.getElementById('yr-overlay')) setBackgroundBlocked(false); }, 120); }, reduceMotion() ? 0 : 260);
        return true;
    }

    function summaryTracks(D, n) {
        var out = [], seen = new Set();
        var src = window.__recapSource ? window.__recapSource() : { pool: [] };
        var byKey = new Map();
        (src.pool || []).forEach(function (tr) { var m = src.meta(tr); if (m) byKey.set(m.k, tr); });
        D.songs.forEach(function (s) { var tr = byKey.get(String(s.k || '').toLowerCase()) || byKey.get(s.k); if (tr && !seen.has(tr)) { seen.add(tr); out.push(tr); } });
        return out.slice(0, n || 30);
    }
    function toast(msg) { try { window.showToast && window.showToast(msg, 'info', 2600); } catch (e) {} }

    function actions(D, act) {
        if (act === 'again') { show(0, -1); setPaused(false); return; }
        if (act === 'share') {
            var s = D.songs[0], r = D.artists[0], g = D.genres.filter(function (x) { return !isUnknown(x.id); })[0];
            var pick = function (x) { return x ? { name: x.name, sub: x.sub || '', sec: x.sec, plays: x.plays } : null; };
            if (window.__openRecapCard) window.__openRecapCard({ periodLabel: String(D.year), totalSec: D.totalSec, totalPlays: D.totalPlays, cover: (s && s.cover) || '', topSong: pick(s), topArtist: pick(r), topGenre: pick(g) });
            return;
        }
        var tracks = summaryTracks(D, 30);
        if (!tracks.length) { toast(T('Không còn bài nào của bản tổng kết trong thư viện', 'None of the recap tracks are in your library anymore')); return; }
        if (act === 'mix') {
            if (S) S.prevPlayback = null;
            if (window.__plApi && window.__plApi.replaceAndPlay) { window.__plApi.replaceAndPlay(tracks, tracks[0]); toast(T('Đang phát mix tổng kết (' + tracks.length + ' bài)', 'Playing recap mix (' + tracks.length + ' songs)')); }
        } else if (act === 'save') {
            var api = window.__plApi;
            if (api && typeof api.load === 'function' && typeof api.save === 'function') {
                var plName = T('Bản nhìn lại ' + D.year + ' của bạn', 'Your Recap ' + D.year);
                var plId = 'pl_recap_' + D.year;
                var keyFn = api.key || function (t) { return String((t && (t.nativeLocation || t.rawName || t.name)) || '').toLowerCase(); };
                var trackKeys = [], seenK = new Set();
                tracks.forEach(function (t) {
                    var k = keyFn(t);
                    if (k && !seenK.has(k)) { seenK.add(k); trackKeys.push(k); }
                });
                var pls = api.load();
                var existing = pls.find(function (x) { return x && x.id === plId; });
                if (existing) {
                    existing.name = plName;
                    existing.recap = true;
                    existing.mode = 'manual';
                    existing.trackKeys = trackKeys;
                } else {
                    pls.unshift({
                        id: plId,
                        name: plName,
                        mode: 'manual',
                        recap: true,
                        coverType: 'default',
                        coverImage: '',
                        iconBg: '#93c5fd',
                        iconName: 'history',
                        iconShape: 'circle',
                        starSides: 5,
                        starCurve: 0.15,
                        starRot: 0,
                        starScale: 1,
                        trackKeys: trackKeys
                    });
                }
                api.save(pls);
                if (typeof api.rerender === 'function') api.rerender();
                toast(T('Đã lưu danh sách phát "' + plName + '"', 'Saved playlist "' + plName + '"'));
                close();
                if (typeof window.__setMobileNav === 'function') {
                    window.__setMobileNav('playlists', plId);
                }
            } else if (typeof window.__openPlaylistPicker === 'function') {
                window.__openPlaylistPicker(tracks);
            } else if (typeof window.__openCreatePlaylistFromTracks === 'function') {
                window.__openCreatePlaylistFromTracks(tracks);
            }
        }
    }

    async function open(year) {
        if (S) return false;
        year = Number(year) || seasonYear() || new Date().getFullYear();
        try { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); } catch (e) {}
        var o = document.createElement('div');
        o.id = 'yr-overlay'; o.setAttribute('role', 'dialog'); o.setAttribute('aria-modal', 'true'); o.setAttribute('aria-label', 'Recap'); o.tabIndex = -1;
        applyPaletteInit(o);
        o.innerHTML = defsHtml() +
            '<div class="yr-load"><m3e-loader style="--m3e-size:72px"></m3e-loader><p>' + T('Đang tổng hợp bản nhìn lại của bạn…', 'Putting your recap together…') + '</p></div>';
        ensureKeyframes();
        document.body.appendChild(o);
        S = { el: o, loading: true, pages: [], idx: 0, prog: 0 };
        window.__yrLockAccent = true;
        yrAcquireWakeLock();
        setBackgroundBlocked(true);
        ['pointerdown', 'touchstart', 'mousedown'].forEach(function (ev) { o.addEventListener(ev, function (e) { e.stopPropagation(); }, { passive: true }); });
        try { o.focus({ preventScroll: true }); } catch (e) {}

        var t0 = performance.now();
        await wait(60);   // cho trình duyệt vẽ lớp loading trước khi tính toán
        var D = null;
        try { D = compute(year); } catch (e) { D = null; }
        if (!S || S.el !== o) return false;   // đã bị đóng trong lúc tính
        if (!D || D.tooLittle) {
            close();
            toast(D ? T('Cần nghe ít nhất 30 phút trong năm ' + year + ' để có bản nhìn lại', 'Listen for at least 30 minutes in ' + year + ' to get a recap')
                    : T('Chưa có dữ liệu nghe nhạc năm ' + year + ' để tạo bản nhìn lại', 'No listening data for ' + year + ' yet'));
            return false;
        }
        var pages = buildPages(D);
        // Nạp trước ảnh bìa dùng trong các trang (tối đa 2,5 giây) để animation không bị khựng
        var covers = [];
        [D.songs, D.artists, D.albums].forEach(function (l) { l.slice(0, 5).forEach(function (x) { if (x.cover && covers.indexOf(x.cover) < 0) covers.push(x.cover); }); });
        await Promise.race([Promise.all(covers.slice(0, 14).map(function (src) {
            return new Promise(function (r) { var im = new Image(); im.onload = im.onerror = function () { r(); }; im.src = src; });
        })), wait(2500)]);
        var rest = 1000 - (performance.now() - t0);
        if (rest > 0) await wait(rest);
        if (!S || S.el !== o) return false;

        var segs = pages.map(function () { return '<span class="yr-seg"><i></i></span>'; }).join('');
        o.innerHTML = defsHtml() +
            backdropHtml() +
            '<div class="yr-story"><div class="yr-bars">' + segs + '</div>' +
            '<div class="yr-top"><button type="button" class="yr-ib" data-yr="pause" aria-label="' + T('Tạm dừng', 'Pause') + '"><span class="material-symbols-rounded">pause</span></button>' +
            '<button type="button" class="yr-ib" data-yr="close" aria-label="' + T('Đóng', 'Close') + '"><span class="material-symbols-rounded">close</span></button></div>' +
            '<div class="yr-stage"></div>' +
            '<div class="yr-tap l" data-yr="prev"></div><div class="yr-tap r" data-yr="next"></div></div>';
        o.classList.add('ready');
        S.loading = false; S.pages = pages; S.D = D; S.fills = Array.prototype.slice.call(o.querySelectorAll('.yr-seg i'));
        S.vis = function () { S.lastT = 0; if (document.visibilityState === 'visible') yrAcquireWakeLock(); }; document.addEventListener('visibilitychange', S.vis);

        o.addEventListener('click', function (e) {
            var b = e.target.closest('[data-yr]'); if (!b || !S) return;
            var a = b.dataset.yr;
            if (a === 'close') { e.preventDefault(); close(); }
            else if (a === 'pause') { setPaused(!S.paused); }
            else if (a === 'share' || a === 'mix' || a === 'save' || a === 'again') actions(S.D, a);
        });
        // Chạm: bên trái = trang trước, bên phải = trang sau; giữ ngón tay = tạm dừng
        var holdTimer = 0, held = false;
        function down() { held = false; clearTimeout(holdTimer); holdTimer = setTimeout(function () { held = true; if (S) S.holding = true; }, 220); }
        function up(dir) { clearTimeout(holdTimer); if (S) S.holding = false; if (!held) go(dir); held = false; }
        o.querySelectorAll('.yr-tap').forEach(function (t) {
            var dir = t.dataset.yr === 'prev' ? -1 : 1;
            t.addEventListener('pointerdown', down);
            t.addEventListener('pointerup', function () { up(dir); });
            t.addEventListener('pointercancel', function () { clearTimeout(holdTimer); if (S) S.holding = false; });
            t.addEventListener('contextmenu', function (e) { e.preventDefault(); });
        });
        o.addEventListener('keydown', function (e) {
            if (e.key === 'ArrowRight') go(1); else if (e.key === 'ArrowLeft') go(-1); else if (e.key === ' ') { e.preventDefault(); setPaused(!S.paused); }
        });
        try {
            // Tắt Shuffle trong lúc xem Recap (Daily Remix phát đúng thứ tự); trạng thái cũ được khôi phục khi đóng
            var api0 = window.__mcpPlayerApi;
            if (api0 && typeof api0.captureSnapshot === 'function' && typeof api0.setShuffle === 'function') {
                S.prevShuffle = !!api0.captureSnapshot().isShuffle;
                if (S.prevShuffle) api0.setShuffle(false);
            }
        } catch (e) {}
        try {
            var isPlaying = document.body.classList.contains('is-playing') || (typeof audio !== 'undefined' && audio && !audio.paused);
            var hasTrack = (typeof playlist !== 'undefined' && Array.isArray(playlist) && typeof currentIndex === 'number' && currentIndex >= 0 && currentIndex < playlist.length && !!playlist[currentIndex]);
            if ((!isPlaying || !hasTrack) && typeof window.__getDailyMix === 'function' && window.__plApi && typeof window.__plApi.replaceAndPlay === 'function') {
                var mix = window.__getDailyMix();
                var mixTracks = (mix && Array.isArray(mix.tracks)) ? mix.tracks.filter(Boolean) : [];
                if (mixTracks.length) {
                    if (window.__mcpPlayerApi && typeof window.__mcpPlayerApi.captureSnapshot === 'function') {
                        S.prevPlayback = window.__mcpPlayerApi.captureSnapshot();
                        S.prevRepeat = S.prevPlayback.repeatMode;
                    }
                    if (window.__mcpPlayerApi && typeof window.__mcpPlayerApi.setRepeat === 'function') {
                        window.__mcpPlayerApi.setRepeat('all');
                    }
                    window.__plApi.replaceAndPlay(mixTracks, mixTracks[0]);
                }
            }
        } catch (e) {}
        show(0, 1);
        S.lastT = 0; S.raf = requestAnimationFrame(tick);
        return true;
    }
    function applyPaletteInit(o) { applyPalette(o, 0); }

    // Năm đang trong mùa Recap (20/12 -> hết tháng 1 năm sau), 0 nếu không; nút Tạo Recap ở Thống kê dùng để giữ Recap năm trước tới hết tháng 1
    window.__yearRecapSeasonYear = function () { return seasonYear(); };
    window.__openYearRecap = function (year) { open(year); return true; };
    window.__closeYearRecap = function () { return close(); };
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && S && !document.getElementById('rc-overlay') && close()) e.stopPropagation(); }, true);

    // ---------- Thẻ ở Home (20/12 -> hết tháng 1 năm sau) ----------
    function seasonYear() {
        var d = new Date(), m = d.getMonth();
        if (m === 11 && d.getDate() >= 20) return d.getFullYear();
        if (m === 0) return d.getFullYear() - 1;
        return 0;
    }
    function dismissKey(y) { return 'mp_yr_recap_dismiss_' + y; }
    function hasData(y) {
        try {
            if (typeof window.__recapSource !== 'function') return false;
            var a = new Date(y, 0, 1).getTime(), b = new Date(y + 1, 0, 1).getTime(), tot = 0;
            (window.__recapSource().events || []).forEach(function (e) { var t = Number(e.ts) || 0; if (t >= a && t < b) tot += Number(e.sec) || 0; });
            return tot >= MIN_SEC;
        } catch (e) { return false; }
    }
    window.__yearRecapCardHtml = function () {
        var y = seasonYear();
        if (!y) return '';
        try { if (localStorage.getItem(dismissKey(y))) return ''; } catch (e) {}
        if (!hasData(y)) return '';
        return '<section class="mh-yr-card" id="mh-yr-card" data-year="' + y + '">' +
            '<svg class="mh-yr-blob" viewBox="0 0 100 100" aria-hidden="true"><path d="' + COOKIE100 + '"/></svg>' +
            '<button type="button" class="mh-yr-x" id="mh-yr-x" aria-label="' + T('Đóng', 'Dismiss') + '"><span class="material-symbols-rounded">close</span></button>' +
            '<div class="mh-yr-k">' + T('Bản nhìn lại Media Player', 'Media Player Recap') + '</div>' +
            '<h2>' + T('Bản nhìn lại ' + y + ' của bạn đã sẵn sàng', 'Your ' + y + ' Recap is ready') + '</h2>' +
            '<p>' + T('Cùng thưởng thức lại những bài hát, nghệ sĩ và khoảnh khắc đã tạo nên năm nay của bạn.', 'Relive the songs, artists and moments that made your year.') + '</p>' +
            '<button type="button" class="mh-yr-open" id="mh-yr-open"><span class="material-symbols-rounded">auto_awesome</span>' + T('Mở bản nhìn lại', 'Open Recap') + '</button></section>';
    };
    window.__yearRecapBindCard = function (root) {
        var card = root && root.querySelector('#mh-yr-card');
        if (!card) return;
        var y = Number(card.dataset.year) || new Date().getFullYear();
        var op = card.querySelector('#mh-yr-open'), x = card.querySelector('#mh-yr-x');
        if (op) op.addEventListener('click', function () { open(y); });
        if (x) x.addEventListener('click', function (e) {
            e.stopPropagation();
            try { localStorage.setItem(dismissKey(y), '1'); } catch (er) {}
            card.classList.add('gone');
            setTimeout(function () { card.remove(); }, reduceMotion() ? 0 : 320);
        });
    };
})();
