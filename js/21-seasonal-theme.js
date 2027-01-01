/* ===== GIAO DIỆN THEO MÙA & SỰ KIỆN =====
 * - Tự nhận diện: Tết Nguyên Đán (có lịch âm Việt Nam), ngày lễ Việt Nam, ngày lễ quốc tế, và mùa (Xuân / Thu / Đông; Hè giữ nguyên).
 * - Sự kiện = màu chủ đạo riêng + trang trí; Mùa (Xuân/Thu/Đông) chỉ trang trí, KHÔNG đổi màu app. Trang trí trang bằng SVG ở mép trên (dây đèn, cờ, đèn lồng, cành hoa...) và hạt nhỏ rơi cho Đông/Giáng Sinh.
 * - Bật/tắt: Cài đặt > Giao diện (mặc định Bật). Ép kích hoạt: Flags / Experimental (mặc định "Theo mùa" = tự động theo ngày).
 * - Màu động theo ảnh bìa (nếu đang bật và có bài phát) vẫn được ưu tiên hơn màu theo mùa.
 */
(function initSeasonalTheme() {
    'use strict';

    const KEY_EV = 'settings_seasonal_events';   // 'false' = tắt; mặc định bật (sự kiện: đổi màu + trang trí)
    const KEY_SE = 'settings_seasonal_season';   // 'true' = bật; mặc định TẮT (mùa: chỉ trang trí)
    const KEY_SP = 'settings_seasonal_splash';   // 'false' = tắt; mặc định BẬT (hiệu ứng màn hình khởi động theo mùa)
    const KEY_OLD = 'settings_seasonal';         // khoá cũ (một công tắc chung) — dùng làm giá trị khởi đầu
    const KEY_FORCE = 'mp_flag_seasonal_force';  // 'auto' | id giao diện

    // ---------- LỊCH ÂM VIỆT NAM (thuật toán Hồ Ngọc Đức, múi giờ +7) ----------
    const PI = Math.PI, floor = Math.floor;
    function jdFromDate(dd, mm, yy) {
        const a = floor((14 - mm) / 12), y = yy + 4800 - a, m = mm + 12 * a - 3;
        let jd = dd + floor((153 * m + 2) / 5) + 365 * y + floor(y / 4) - floor(y / 100) + floor(y / 400) - 32045;
        if (jd < 2299161) jd = dd + floor((153 * m + 2) / 5) + 365 * y + floor(y / 4) - 32083;
        return jd;
    }
    function newMoonDay(k, tz) {
        const T = k / 1236.85, T2 = T * T, T3 = T2 * T, dr = PI / 180;
        let Jd1 = 2415020.75933 + 29.53058868 * k + 0.0001178 * T2 - 0.000000155 * T3;
        Jd1 += 0.00033 * Math.sin((166.56 + 132.87 * T - 0.009173 * T2) * dr);
        const M = 359.2242 + 29.10535608 * k - 0.0000333 * T2 - 0.00000347 * T3;
        const Mpr = 306.0253 + 385.81691806 * k + 0.0107306 * T2 + 0.00001236 * T3;
        const F = 21.2964 + 390.67050646 * k - 0.0016528 * T2 - 0.00000239 * T3;
        let C1 = (0.1734 - 0.000393 * T) * Math.sin(M * dr) + 0.0021 * Math.sin(2 * dr * M);
        C1 = C1 - 0.4068 * Math.sin(Mpr * dr) + 0.0161 * Math.sin(dr * 2 * Mpr);
        C1 -= 0.0004 * Math.sin(dr * 3 * Mpr);
        C1 = C1 + 0.0104 * Math.sin(dr * 2 * F) - 0.0051 * Math.sin(dr * (M + Mpr));
        C1 = C1 - 0.0074 * Math.sin(dr * (M - Mpr)) + 0.0004 * Math.sin(dr * (2 * F + M));
        C1 = C1 - 0.0004 * Math.sin(dr * (2 * F - M)) - 0.0006 * Math.sin(dr * (2 * F + Mpr));
        C1 = C1 + 0.0010 * Math.sin(dr * (2 * F - Mpr)) + 0.0005 * Math.sin(dr * (2 * Mpr + M));
        const dt = T < -11
            ? 0.001 + 0.000839 * T + 0.0002261 * T2 - 0.00000845 * T3 - 0.000000081 * T * T3
            : -0.000278 + 0.000265 * T + 0.000262 * T2;
        return floor(Jd1 + C1 - dt + 0.5 + tz / 24);
    }
    function sunLongitude(jdn, tz) {
        const T = (jdn - 2451545.5 - tz / 24) / 36525, T2 = T * T, dr = PI / 180;
        const M = 357.52910 + 35999.05030 * T - 0.0001559 * T2 - 0.00000048 * T * T2;
        const L0 = 280.46645 + 36000.76983 * T + 0.0003032 * T2;
        let DL = (1.914600 - 0.004817 * T - 0.000014 * T2) * Math.sin(dr * M);
        DL += (0.019993 - 0.000101 * T) * Math.sin(dr * 2 * M) + 0.000290 * Math.sin(dr * 3 * M);
        let L = (L0 + DL) * dr;
        L -= PI * 2 * floor(L / (PI * 2));
        return floor(L / PI * 6);
    }
    function lunarMonth11(yy, tz) {
        const off = jdFromDate(31, 12, yy) - 2415021;
        const k = floor(off / 29.530588853);
        let nm = newMoonDay(k, tz);
        if (sunLongitude(nm, tz) >= 9) nm = newMoonDay(k - 1, tz);
        return nm;
    }
    function leapMonthOffset(a11, tz) {
        const k = floor((a11 - 2415021.076998695) / 29.530588853 + 0.5);
        let last = 0, i = 1, arc = sunLongitude(newMoonDay(k + i, tz), tz);
        do { last = arc; i++; arc = sunLongitude(newMoonDay(k + i, tz), tz); } while (arc !== last && i < 14);
        return i - 1;
    }
    /** Dương -> Âm: trả về { d, m, y, leap } */
    function solarToLunar(dd, mm, yy, tz) {
        tz = tz == null ? 7 : tz;
        const dayNumber = jdFromDate(dd, mm, yy);
        const k = floor((dayNumber - 2415021.076998695) / 29.530588853);
        let monthStart = newMoonDay(k + 1, tz);
        if (monthStart > dayNumber) monthStart = newMoonDay(k, tz);
        let a11 = lunarMonth11(yy, tz), b11 = a11, lunarYear;
        if (a11 >= monthStart) { lunarYear = yy; a11 = lunarMonth11(yy - 1, tz); }
        else { lunarYear = yy + 1; b11 = lunarMonth11(yy + 1, tz); }
        const lunarDay = dayNumber - monthStart + 1;
        const diff = floor((monthStart - a11) / 29);
        let leap = 0, lunarMonth = diff + 11;
        if (b11 - a11 > 365) {
            const lm = leapMonthOffset(a11, tz);
            if (diff >= lm) { lunarMonth = diff + 10; if (diff === lm) leap = 1; }
        }
        if (lunarMonth > 12) lunarMonth -= 12;
        if (lunarMonth >= 11 && diff < 4) lunarYear -= 1;
        return { d: lunarDay, m: lunarMonth, y: lunarYear, leap };
    }
    window.__solarToLunarVN = solarToLunar;

    // ---------- DANH SÁCH GIAO DIỆN ----------
    // seed: màu chủ đạo; fx: emoji hiệu ứng; dir: 'down' (rơi) | 'up' (bay lên); n: số hạt
    // test(solar{d,m,y}, lunar{d,m,y,leap}) -> true nếu hôm nay thuộc dịp này. Thứ tự = độ ưu tiên (sự kiện trước, mùa sau).
    const inRange = (s, m1, d1, m2, d2) => {
        const v = s.m * 100 + s.d, a = m1 * 100 + d1, b = m2 * 100 + d2;
        return a <= b ? (v >= a && v <= b) : (v >= a || v <= b);
    };
    const THEMES = [
        { id: 'tet', vi: 'Tết Nguyên Đán', en: 'Lunar New Year (Tết)', cn: '春节（越南新年）', tw: '春節（越南新年）', seed: '#D32F2F', fx: ['🌸', '🏵️', '🧧', '🏮'], dir: 'down', n: 16,
          test: (s, l) => !l.leap && l.m === 1 && l.d >= 1 && l.d <= 3 },   // mùng 1, 2, 3 tháng Giêng
        { id: 'hung_kings', vi: 'Giỗ Tổ Hùng Vương', en: 'Hung Kings Festival', cn: '雄王祭祖节', tw: '雄王祭祖節', seed: '#C62828', fx: ['⭐', '🏵️'], dir: 'down', n: 12,
          test: (s, l) => !l.leap && l.m === 3 && l.d >= 9 && l.d <= 11 },
        { id: 'mid_autumn', vi: 'Tết Trung Thu', en: 'Mid-Autumn Festival', cn: '中秋节', tw: '中秋節', seed: '#F9A825', fx: ['🏮', '🥮', '🌕', '✨'], dir: 'up', n: 14,
          test: (s, l) => !l.leap && l.m === 8 && l.d >= 13 && l.d <= 16 },
        { id: 'christmas', vi: 'Giáng Sinh', en: 'Christmas', cn: '圣诞节', tw: '聖誕節', seed: '#2E7D32', fx: ['❄️', '❄️', '🎄', '⭐'], dir: 'down', n: 22,
          test: (s) => inRange(s, 12, 20, 12, 26) },
        { id: 'new_year', vi: 'Năm mới (Dương lịch)', en: "New Year's", cn: '元旦', tw: '元旦', seed: '#5C6BC0', fx: ['🎆', '✨', '🎉', '⭐'], dir: 'up', n: 16,
          test: (s) => inRange(s, 12, 31, 1, 2) },
        { id: 'valentine', vi: 'Valentine', en: "Valentine's Day", cn: '情人节', tw: '情人節', seed: '#D81B60', fx: ['💖', '💗', '🌹'], dir: 'up', n: 14,
          test: (s) => inRange(s, 2, 13, 2, 14) },
        { id: 'womens_day', vi: 'Ngày Quốc tế Phụ nữ / Phụ nữ Việt Nam', en: "Women's Day", cn: '国际妇女节 / 越南妇女节', tw: '國際婦女節 / 越南婦女節', seed: '#EC407A', fx: ['🌷', '🌸', '💐'], dir: 'down', n: 12,
          test: (s) => inRange(s, 3, 8, 3, 8) || inRange(s, 10, 20, 10, 20) },
        { id: 'liberation', vi: 'Ngày Giải phóng miền Nam 30/4', en: 'Reunification Day (Apr 30)', cn: '越南南方解放日（4月30日）', tw: '越南南方解放日（4月30日）', seed: '#D32F2F', fx: ['⭐'], dir: 'down', n: 12,
          test: (s) => inRange(s, 4, 30, 4, 30) },
        { id: 'labour_day', vi: 'Quốc tế Lao động 1/5', en: 'International Labour Day (May 1)', cn: '国际劳动节（5月1日）', tw: '國際勞動節（5月1日）', seed: '#C62828', fx: ['⭐'], dir: 'down', n: 12,
          test: (s) => inRange(s, 5, 1, 5, 1) },
        { id: 'childrens_day', vi: 'Quốc tế Thiếu nhi', en: "Children's Day", cn: '国际儿童节', tw: '國際兒童節', seed: '#039BE5', fx: ['🎈', '🌈', '⭐'], dir: 'up', n: 12,
          test: (s) => inRange(s, 6, 1, 6, 1) },
        { id: 'national_day', vi: 'Quốc khánh 2/9', en: 'National Day (Sep 2)', cn: '越南国庆节（9月2日）', tw: '越南國慶節（9月2日）', seed: '#C62828', fx: ['⭐', '🇻🇳', '🎆'], dir: 'down', n: 12,
          test: (s) => inRange(s, 9, 1, 9, 3) },
        { id: 'halloween', vi: 'Halloween', en: 'Halloween', cn: '万圣节', tw: '萬聖節', seed: '#EF6C00', fx: ['🎃', '🦇', '👻'], dir: 'down', n: 14,
          test: (s) => inRange(s, 10, 28, 10, 31) },
        { id: 'teachers_day', vi: 'Ngày Nhà giáo Việt Nam', en: "Teachers' Day (Vietnam)", cn: '越南教师节', tw: '越南教師節', seed: '#F9A825', fx: ['🌻', '📚', '🌼'], dir: 'down', n: 10,
          test: (s) => inRange(s, 11, 20, 11, 20) },
        // Theo mùa (khí hậu miền Bắc): Xuân 2-4, Hè 5-7 (không đổi màu, chỉ có hiệu ứng splash + mặt trời), Thu 8-10, Đông 11-1
        { id: 'spring', season: true, vi: 'Mùa xuân', en: 'Spring', cn: '春季', tw: '春季', seed: '#43A047', fx: ['🌸', '🌼', '🍃'], dir: 'down', n: 9,
          test: (s) => s.m >= 2 && s.m <= 4 },
        { id: 'summer', season: true, vi: 'Mùa hè', en: 'Summer', cn: '夏季', tw: '夏季', seed: '#F9A825', fx: ['☀️'], dir: 'down', n: 0,
          test: (s) => s.m >= 5 && s.m <= 7 },
        { id: 'autumn', season: true, vi: 'Mùa thu', en: 'Autumn', cn: '秋季', tw: '秋季', seed: '#E65100', fx: ['🍂', '🍁'], dir: 'down', n: 9,
          test: (s) => s.m >= 8 && s.m <= 10 },
        { id: 'winter', season: true, vi: 'Mùa đông', en: 'Winter', cn: '冬季', tw: '冬季', seed: '#0288D1', fx: ['❄️'], dir: 'down', n: 9,
          test: (s) => s.m === 11 || s.m === 12 || s.m === 1 }
    ];
    const byId = (id) => THEMES.find(t => t.id === id) || null;
    const curLang = () => {
        try { return localStorage.getItem('settings_language') || document.documentElement.lang || 'vi'; } catch (e) { return 'vi'; }
    };
    const pick = (vi, en, cn, tw) => {
        const l = curLang();
        return l === 'zh-TW' ? tw : (l === 'zh-CN' || /^zh/i.test(l)) ? cn : /^en/i.test(l) ? en : vi;
    };
    const nameOf = (t) => pick(t.vi, t.en, t.cn || t.en, t.tw || t.cn || t.en);

    function detect(date, filtered) {
        const d = date || new Date();
        const s = { d: d.getDate(), m: d.getMonth() + 1, y: d.getFullYear() };
        let l = { d: 0, m: 0, y: 0, leap: 0 };
        try { l = solarToLunar(s.d, s.m, s.y, 7); } catch (e) {}
        for (const t of THEMES) { try { if (filtered === 'season') { if (!t.season) continue; } else if (filtered && (t.season ? !seasonOn() : !eventsOn())) continue; if (t.test(s, l)) return t; } catch (e) {} }
        return null;
    }
    window.__seasonalDetect = detect;

    // ---------- TRẠNG THÁI ----------
    const flagOn = (k) => { try { const v = localStorage.getItem(k); return (v === null ? localStorage.getItem(KEY_OLD) : v) !== 'false'; } catch (e) { return true; } };
    const eventsOn = () => flagOn(KEY_EV);
    const splashOn = () => { try { return localStorage.getItem(KEY_SP) !== 'false'; } catch (e) { return true; } };
    const seasonOn = () => { try { return localStorage.getItem(KEY_SE) === 'true'; } catch (e) { return false; } };   // mặc định TẮT
    const forced = () => { try { return localStorage.getItem(KEY_FORCE) || 'auto'; } catch (e) { return 'auto'; } };
    let current = null;

    function resolveActive() {
        const f = forced();
        if (f && f !== 'auto') { const t = byId(f); if (t) return t; }   // Ép kích hoạt: bất kể công tắc Giao diện
        return detect(new Date(), true);
    }

    // ---------- TRANG TRÍ TRANG ----------
    // Mỗi giao diện = một bộ trang trí vẽ bằng SVG ở mép trên trang (dây đèn, cờ, đèn lồng, cành hoa, mạng nhện...) + (tuỳ dịp) hạt nhỏ rơi.
    // Chỉ là lớp trang trí: pointer-events none, nằm dưới hộp thoại/menu; tự đứng yên khi bật Giảm chuyển động.
    const css = `
    #seasonal-deco { position: fixed; top: var(--sat, env(safe-area-inset-top, 0px)); left: 0; width: 100%; height: 130px; pointer-events: none; z-index: 900; overflow: hidden; contain: layout paint; }
    #seasonal-deco.snowcap { top: 0; }
    #seasonal-deco svg { display: block; width: 100%; height: 100%; overflow: visible; }
    #seasonal-deco .sw { transform-box: fill-box; transform-origin: 50% 0; animation: sdSway var(--d,5s) ease-in-out var(--dl,0s) infinite alternate; }
    #seasonal-deco .tw { animation: sdTwinkle var(--d,2.4s) ease-in-out var(--dl,0s) infinite alternate; }
    #seasonal-deco.still .sw, #seasonal-deco.still .tw, #seasonal-deco.paused .sw, #seasonal-deco.paused .tw { animation: none; }
    @keyframes sdSway { from { transform: rotate(-3.5deg); } to { transform: rotate(3.5deg); } }
    @keyframes sdTwinkle { from { opacity: .45; } to { opacity: 1; } }
    #seasonal-fall { position: fixed; inset: 0; pointer-events: none; overflow: hidden; z-index: 899; contain: strict; }
    #seasonal-fall i { position: absolute; top: 0; left: 0; display: block; border-radius: 50%; background: var(--sd-flake, #fff);
        box-shadow: 0 0 4px var(--sd-flake, #fff); opacity: 0; will-change: transform, opacity;
        animation: sdFall var(--dur) linear var(--delay) infinite; }
    #seasonal-fall i.petal { border-radius: 70% 0 70% 0; box-shadow: none; }
    #seasonal-fall.paused i { animation-play-state: paused; }
    @keyframes sdFall {
        0%   { transform: translate3d(var(--x), -4vh, 0); opacity: 0; }
        8%   { opacity: var(--o); }
        50%  { transform: translate3d(calc(var(--x) + var(--sway)), 50vh, 0) rotate(var(--rot)); }
        92%  { opacity: var(--o); }
        100% { transform: translate3d(var(--x), 104vh, 0) rotate(calc(var(--rot) * 2)); opacity: 0; }
    }`;
    let styleEl = null, decoEl = null, fallEl = null;
    const motionAllowed = () => {
        const root = document.documentElement;
        if (root.classList.contains('reduce-motion') || root.classList.contains('reduce-effects')) return false;
        try { if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return false; } catch (e) {}
        return true;
    };
    const isLightUi = () => {
        try {
            const c = getComputedStyle(document.documentElement).getPropertyValue('--md-sys-color-surface').trim();
            const m = /^#([0-9a-f]{6})$/i.exec(c); if (!m) return false;
            const n = parseInt(m[1], 16); const r = n >> 16, g = (n >> 8) & 255, b = n & 255;
            return (0.299 * r + 0.587 * g + 0.114 * b) > 150;
        } catch (e) { return false; }
    };
    function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

    // --- các hình treo (gốc toạ độ = điểm treo, hướng xuống) ---
    const STAR5 = (cx, cy, r) => { let p = []; for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.42 : r; p.push((cx + Math.cos(a) * rr).toFixed(1) + ',' + (cy + Math.sin(a) * rr).toFixed(1)); } return p.join(' '); };
    const SH = {
        flag: (c) => `<polygon points="-10,0 10,0 0,24" fill="${c}"/>`,
        flagStar: () => `<polygon points="-11,0 11,0 0,27" fill="#DA251D"/><polygon points="${STAR5(0, 10, 5.5)}" fill="#FFCD00"/>`,
        heart: (c) => `<path d="M0,18 C-15,7 -10,-4 0,4 C10,-4 15,7 0,18Z" fill="${c}"/>`,
        bulb: (c) => `<rect x="-2.5" y="0" width="5" height="4" rx="1" fill="#4a5a4a"/><circle cx="0" cy="11" r="9" fill="${c}" opacity=".22"/><ellipse cx="0" cy="10" rx="4.4" ry="6.2" fill="${c}"/>`,
        lantern: (c, g) => `<line x1="0" y1="0" x2="0" y2="4" stroke="${g}" stroke-width="1.2"/><rect x="-5" y="3" width="10" height="3" rx="1.2" fill="${g}"/><ellipse cx="0" cy="16" rx="10.5" ry="11" fill="${c}"/><path d="M0,5 C-4,11 -4,21 0,27 M0,5 C4,11 4,21 0,27" stroke="${g}" stroke-opacity=".55" stroke-width="1" fill="none"/><rect x="-5" y="26" width="10" height="3" rx="1.2" fill="${g}"/><line x1="0" y1="29" x2="0" y2="37" stroke="${g}" stroke-width="1.4"/><circle cx="0" cy="38" r="1.8" fill="${g}"/>`,
        pumpkin: () => `<ellipse cx="0" cy="12" rx="12" ry="10" fill="#EF6C00"/><path d="M0,3 C-6,6 -6,18 0,22 M0,3 C6,6 6,18 0,22" stroke="#BF5600" stroke-width="1.2" fill="none"/><rect x="-1.5" y="-1" width="3" height="5" rx="1" fill="#5B8C2A"/><polygon points="-6,9 -2,9 -4,13" fill="#3b2300"/><polygon points="2,9 6,9 4,13" fill="#3b2300"/><path d="M-5,16 L-2,18 L0,16 L2,18 L5,16" stroke="#3b2300" stroke-width="1.4" fill="none"/>`,
        bat: () => `<path d="M0,6 C-3,3 -6,2 -13,5 C-10,6 -9,9 -7,11 C-5,9 -3,9 -2,11 L0,8 L2,11 C3,9 5,9 7,11 C9,9 10,6 13,5 C6,2 3,3 0,6Z" fill="#8f84a8"/>`,
        flower: (c, mid) => { let s = ''; for (let i = 0; i < 5; i++) { const a = i * 2 * Math.PI / 5 - Math.PI / 2; s += `<circle cx="${(Math.cos(a) * 5).toFixed(1)}" cy="${(8 + Math.sin(a) * 5).toFixed(1)}" r="4.2" fill="${c}"/>`; } return s + `<circle cx="0" cy="8" r="2.6" fill="${mid}"/>`; },
        leaf: (c) => `<path d="M0,0 C9,7 9,19 0,28 C-9,19 -9,7 0,0Z" fill="${c}"/><path d="M0,2 L0,26" stroke="#00000033" stroke-width="1"/>`,
        sparkle: (c) => `<path d="M0,0 L2.2,8 L10,10 L2.2,12 L0,20 L-2.2,12 L-10,10 L-2.2,8Z" fill="${c}"/>`,
        balloon: (c) => `<ellipse cx="0" cy="12" rx="8" ry="10" fill="${c}"/><path d="M0,22 L-2,25 L2,25Z" fill="${c}"/><path d="M0,25 C-3,30 3,33 0,38" stroke="#ffffff88" stroke-width="1" fill="none"/>`,
        book: (c) => `<rect x="-8" y="0" width="16" height="20" rx="2" fill="${c}"/><rect x="-5" y="3" width="10" height="2" fill="#ffffffaa"/><rect x="-5" y="8" width="7" height="2" fill="#ffffff66"/>`
    };

    // dây võng qua cả chiều rộng + treo vật phẩm lên dây
    function bunting(W, o) {
        const segW = o.segW || 70, segs = Math.max(2, Math.round(W / segW)), sw = W / segs, y0 = o.y0 || 2, sag = o.sag || 9;
        let d = '', items = '';
        const rand = rng(o.seed || 7);
        for (let i = 0; i < segs; i++) {
            const x0 = i * sw, x1 = x0 + sw;
            d += (i ? '' : `M${x0.toFixed(1)},${y0} `) + `Q${(x0 + sw / 2).toFixed(1)},${(y0 + sag * 2).toFixed(1)} ${x1.toFixed(1)},${y0} `;
            const n = o.per || 3;
            for (let j = 0; j < n; j++) {
                const t = (j + 0.5) / n, x = x0 + sw * t, y = y0 + 4 * sag * t * (1 - t);
                items += `<g transform="translate(${x.toFixed(1)},${y.toFixed(1)})"><g class="${o.anim || ''}" style="--d:${(o.dur || 2.4) + rand()}s;--dl:${(-rand() * 3).toFixed(2)}s">${o.shape(i * n + j, rand)}</g></g>`;
            }
        }
        return `<path d="${d}" fill="none" stroke="${o.string || '#8a8a8a'}" stroke-width="1.6" stroke-linecap="round"/>${items}`;
    }
    // cành hoa từ góc trên-trái (flip để sang phải)
    function branch(blossom, mid, wood, sc, flip, W, seed) {
        const rand = rng(seed || 3);
        const pts = [[10, 6], [38, 20], [66, 24], [96, 42], [122, 46], [150, 62], [28, 36], [58, 48], [88, 22], [112, 24], [140, 40], [48, 8], [80, 8]];
        let s = `<path d="M0,0 C20,10 40,22 70,24 S120,42 156,64" fill="none" stroke="${wood}" stroke-width="3.2" stroke-linecap="round"/>` +
            `<path d="M28,13 C32,28 40,34 30,44" fill="none" stroke="${wood}" stroke-width="2.2" stroke-linecap="round"/>` +
            `<path d="M96,32 C100,18 108,12 118,10" fill="none" stroke="${wood}" stroke-width="2" stroke-linecap="round"/>`;
        pts.forEach(([x, y]) => { s += `<g transform="translate(${x},${y}) rotate(${(rand() * 72).toFixed(0)}) scale(${(0.8 + rand() * 0.5).toFixed(2)})">${SH.flower(blossom, mid)}</g>`; });
        const tr = flip ? `translate(${W},0) scale(${-sc},${sc})` : `scale(${sc})`;
        return `<g transform="${tr}">${s}</g>`;
    }
    function web() {
        let s = '', R = 70;
        for (let a = 0; a <= 90; a += 22.5) { const r = a * Math.PI / 180; s += `<line x1="0" y1="0" x2="${(Math.cos(r) * R).toFixed(1)}" y2="${(Math.sin(r) * R).toFixed(1)}"/>`; }
        for (let k = 1; k <= 4; k++) { const rr = k * R / 4; let p = ''; for (let a = 0; a <= 90; a += 22.5) { const r = a * Math.PI / 180; p += (a ? 'Q' + (Math.cos((a - 11.25) * Math.PI / 180) * rr * 0.9).toFixed(1) + ',' + (Math.sin((a - 11.25) * Math.PI / 180) * rr * 0.9).toFixed(1) + ' ' : 'M') + (Math.cos(r) * rr).toFixed(1) + ',' + (Math.sin(r) * rr).toFixed(1) + ' '; } s += `<path d="${p}" fill="none"/>`; }
        return `<g stroke="#e8e4f0" stroke-opacity=".6" stroke-width="1" fill="none">${s}</g>`;
    }

    // Bố cục từng giao diện: trả về chuỗi SVG theo chiều rộng W
    const DECOR = {
        christmas: (W) => bunting(W, { string: '#2E7D32', per: 3, sag: 9, seed: 11, anim: 'tw', shape: (i) => SH.bulb(['#E53935', '#FDD835', '#42A5F5', '#FFFFFF', '#66BB6A'][i % 5]) }),
        winter: (W, L) => snowcap(W, L),
        new_year: (W) => bunting(W, { string: '#C9A227', per: 3, sag: 8, seed: 5, anim: 'tw', shape: (i) => SH.sparkle(['#FFD54F', '#7986CB', '#FFFFFF', '#F06292'][i % 4]) }),
        valentine: (W) => bunting(W, { string: '#E91E63', per: 3, sag: 9, seed: 9, anim: 'sw', dur: 4, shape: (i) => SH.heart(['#E91E63', '#F06292', '#C2185B', '#FF80AB'][i % 4]) }),
        womens_day: (W) => bunting(W, { string: '#43A047', per: 3, sag: 9, seed: 4, anim: 'sw', dur: 4, shape: (i) => SH.flower(['#F06292', '#FF8A65', '#BA68C8', '#FFD54F'][i % 4], '#FFF59D') }),
        liberation: (W) => bunting(W, { string: '#B71C1C', per: 3, sag: 8, seed: 2, anim: 'sw', dur: 4.5, shape: () => SH.flagStar() }),
        labour_day: (W) => bunting(W, { string: '#B71C1C', per: 3, sag: 8, seed: 3, anim: 'sw', dur: 4.5, shape: (i) => i % 2 ? SH.flagStar() : SH.flag('#C62828') }),
        national_day: (W) => bunting(W, { string: '#B71C1C', per: 3, sag: 8, seed: 2, anim: 'sw', dur: 4.5, shape: () => SH.flagStar() }),
        hung_kings: (W) => bunting(W, { string: '#B71C1C', per: 3, sag: 8, seed: 6, anim: 'sw', dur: 4.5, shape: (i) => i % 2 ? SH.flagStar() : SH.flag('#FFCD00') }),
        childrens_day: (W) => bunting(W, { string: '#8d8d8d', per: 3, sag: 8, seed: 8, anim: 'sw', dur: 4, shape: (i) => SH.balloon(['#EF5350', '#42A5F5', '#FFCA28', '#66BB6A', '#AB47BC'][i % 5]) }),
        teachers_day: (W) => bunting(W, { string: '#43A047', per: 3, sag: 9, seed: 12, anim: 'sw', dur: 4, shape: (i) => i % 3 === 1 ? SH.book(['#1976D2', '#E64A19', '#388E3C'][i % 3]) : SH.flower('#FFCA28', '#6D4C41') }),
        mid_autumn: (W) => {
            const n = Math.max(4, Math.round(W / 95)), step = W / n, rand = rng(21);
            let s = bunting(W, { string: '#8d6e63', per: 0, seed: 1, shape: () => '' }), x = step / 2;
            for (let i = 0; i < n; i++, x += step) {
                const len = 8 + rand() * 38;
                s += `<g transform="translate(${x.toFixed(1)},0)"><line x1="0" y1="0" x2="0" y2="${len.toFixed(0)}" stroke="#8d6e63" stroke-width="1.2"/><g transform="translate(0,${len.toFixed(0)})"><g class="sw" style="--d:${(4 + rand() * 2).toFixed(1)}s;--dl:${(-rand() * 3).toFixed(1)}s">${SH.lantern(i % 2 ? '#FFB300' : '#F57C00', '#FFE082')}</g></g></g>`;
            }
            return s + `<g transform="translate(${W - 34},26)"><circle r="12" fill="#FFF3C4" opacity=".95"/><circle cx="4" cy="-3" r="2.6" fill="#F5DE9A"/><circle cx="-4" cy="4" r="2" fill="#F5DE9A"/></g>`;
        },
        halloween: (W) => {
            let s = `<g transform="translate(0,0)">${web()}</g><g transform="translate(${W},0) scale(-1,1)">${web()}</g>`;
            s += `<g transform="translate(80,0)">${bunting(W - 160, { string: '#6a4c7a', per: 2, sag: 8, seed: 13, anim: 'sw', dur: 4, shape: (i) => i % 2 ? SH.bat() : SH.pumpkin() })}</g>`;
            return s;
        },
        tet: (W) => {
            const sc = Math.max(0.62, Math.min(1.1, W / 520)), rand = rng(31);
            let s = branch('#F48FB1', '#FFF59D', '#6D4C41', sc, false, W, 3) + branch('#FFD54F', '#FF8F00', '#6D4C41', sc, true, W, 8);
            [[0.4, 22], [0.6, 40]].forEach(([k, len], i) => {
                s += `<g transform="translate(${(W * k).toFixed(1)},0)"><line x1="0" y1="0" x2="0" y2="${len}" stroke="#8d6e63" stroke-width="1.2"/><g transform="translate(0,${len})"><g class="sw" style="--d:${(4 + rand()).toFixed(1)}s;--dl:${(-rand() * 3).toFixed(1)}s">${SH.lantern('#D32F2F', '#FFD54F')}</g></g></g>`;
            });
            return s;
        },
        spring: (W) => { const sc = Math.max(0.55, Math.min(1, W / 600)); return branch('#F8BBD0', '#FFF59D', '#795548', sc, true, W, 17); },
        autumn: (W) => {
            const sc = Math.max(0.7, Math.min(1.1, W / 520));
            const rand = rng(41); let s = '';
            const cols = ['#E65100', '#BF360C', '#F9A825', '#8D6E63', '#D84315'];
            const n = Math.max(5, Math.round(W / 70));
            for (let i = 0; i < n; i++) {
                const x = (i + 0.5) * W / n + (rand() - 0.5) * 20, len = 6 + rand() * 24;
                s += `<g transform="translate(${x.toFixed(1)},0)"><line x1="0" y1="0" x2="0" y2="${len.toFixed(0)}" stroke="#8d6e63" stroke-width="1"/><g transform="translate(0,${len.toFixed(0)}) scale(${(1.15 * sc + rand() * 0.35).toFixed(2)})"><g class="sw" style="--d:${(3 + rand() * 2).toFixed(1)}s;--dl:${(-rand() * 3).toFixed(1)}s">${SH.leaf(cols[i % cols.length])}</g></g></g>`;
            }
            return s;
        }
    };
    function snowcap(W, light) {
        let d = `M0,0 L0,6 `, x = 0, rand = rng(55);
        while (x < W) { const w = 16 + rand() * 18, h = 5 + rand() * 7; d += `q${(w / 2).toFixed(1)},${h.toFixed(1)} ${w.toFixed(1)},0 `; x += w; }
        d += `L${x.toFixed(1)},0Z`;
        return `<path d="${d}" fill="${light ? '#cfe3f5' : '#f4f9ff'}" opacity="${light ? '.95' : '.92'}"/>`;
    }
    // hạt nhỏ rơi: Đông/Giáng Sinh = hạt trắng; Xuân/Tết = cánh hoa hồng rất ít
    const FALL = {
        winter: { n: 30, kind: 'flake' }, christmas: { n: 36, kind: 'flake' },
        spring: { n: 8, kind: 'petal', color: '#F8BBD0' }, tet: { n: 10, kind: 'petal', color: '#F8BBD0' }
    };

    function clearDeco() { if (decoEl) { decoEl.remove(); decoEl = null; } if (fallEl) { fallEl.remove(); fallEl = null; } }
    function buildDeco(theme) {
        clearDeco();
        if (!theme) return;
        const builder = DECOR[theme.id];
        if (!styleEl) { styleEl = document.createElement('style'); styleEl.id = 'seasonal-deco-style'; styleEl.textContent = css; document.head.appendChild(styleEl); }
        const light = isLightUi();
        // chiều rộng bố cục thật (an toàn khi trang đang zoom theo UI Scale): đo từ chính lớp trang trí
        const probe = document.createElement('div');
        probe.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:0;pointer-events:none;visibility:hidden';
        document.body.appendChild(probe);
        const W = Math.max(280, Math.round(probe.clientWidth || window.innerWidth));
        probe.remove();
        // màn hình lớn (PC): phóng to trang trí cho cân đối, giữ mật độ tương đương
        const k = Math.min(1.6, Math.max(1, W / 900));
        if (builder) {
            decoEl = document.createElement('div');
            decoEl.id = 'seasonal-deco';
            decoEl.setAttribute('aria-hidden', 'true');
            if (theme.id === 'winter') decoEl.classList.add('snowcap');   // tuyết phủ mép trên màn hình thì giữ nguyên; các trang trí khác né thanh trạng thái
            decoEl.style.height = Math.round(130 * k) + 'px';
            const iw = Math.round(W / k);
            decoEl.innerHTML = `<svg viewBox="0 0 ${iw} 130" preserveAspectRatio="xMidYMin meet" xmlns="http://www.w3.org/2000/svg">${builder(iw, light)}</svg>`;
            if (!motionAllowed()) decoEl.classList.add('still');
            if (document.hidden) decoEl.classList.add('paused');
            document.body.appendChild(decoEl);
        }
        const f = FALL[theme.id];
        if (f && motionAllowed()) {
            fallEl = document.createElement('div');
            fallEl.id = 'seasonal-fall';
            fallEl.setAttribute('aria-hidden', 'true');
            fallEl.style.setProperty('--sd-flake', f.kind === 'flake' ? (light ? '#9db9d4' : '#ffffff') : f.color);
            const n = Math.round(f.n * Math.min(2.4, Math.max(0.8, W / 640))), rand = rng(99);
            for (let i = 0; i < n; i++) {
                const p = document.createElement('i');
                if (f.kind === 'petal') p.className = 'petal';
                const size = (f.kind === 'flake' ? 2 + rand() * 3 : 7 + rand() * 4) * (W >= 900 ? 1.25 : 1);
                p.style.width = size.toFixed(1) + 'px'; p.style.height = (f.kind === 'flake' ? size : size * 0.7).toFixed(1) + 'px';
                p.style.setProperty('--x', (rand() * (W - 8)).toFixed(0) + 'px');
                p.style.setProperty('--sway', ((rand() - 0.5) * 70).toFixed(0) + 'px');
                p.style.setProperty('--rot', ((rand() - 0.5) * 300).toFixed(0) + 'deg');
                p.style.setProperty('--o', (f.kind === 'flake' ? 0.5 + rand() * 0.45 : 0.7).toFixed(2));
                p.style.setProperty('--dur', (f.kind === 'flake' ? 9 + rand() * 9 : 12 + rand() * 8).toFixed(1) + 's');
                p.style.setProperty('--delay', (-rand() * 18).toFixed(1) + 's');
                fallEl.appendChild(p);
            }
            if (document.hidden) fallEl.classList.add('paused');
            document.body.appendChild(fallEl);
        }
    }
    let lastSig = '';
    const sigOf = () => (current ? current.id : '') + '|' + (motionAllowed() ? 1 : 0) + '|' + (isLightUi() ? 1 : 0) + '|' + Math.round(((document.documentElement.clientWidth || window.innerWidth)) / 40);
    function rebuildIfNeeded(force) { const s = sigOf(); if (force || s !== lastSig) { lastSig = s; buildDeco(current); } }

    // ---------- ÁP DỤNG ----------
    function apply(force) {
        const next = resolveActive();
        const changed = (next ? next.id : '') !== (current ? current.id : '');
        current = next;
        window.__seasonalSeed = (next && !next.season) ? next.seed : null;   // mùa chỉ trang trí, không đổi màu app (chỉ sự kiện mới đổi)
        window.__seasonalTheme = next ? next.id : null;
        document.documentElement.setAttribute('data-seasonal', next ? next.id : '');
        if (changed || force) {
            try { if (typeof applyAccentColor === 'function') applyAccentColor(document.body.classList.contains('fullscreen-active') ? 'dark' : undefined); } catch (e) {}
            rebuildIfNeeded(true);
            try { if (typeof window.__summerSunAbort === 'function' && !isSummer()) window.__summerSunAbort(); scheduleSun(true); } catch (e) {}
        }
        refreshLabels();
    }
    window.__applySeasonalTheme = apply;

    // ---------- GIAO DIỆN CÀI ĐẶT ----------
    function fillSelect(sel) {
        if (!sel || sel.__seasonalFilled) return;
        sel.__seasonalFilled = true;
        const mk = (val, text) => {
            const o = document.createElement('md-select-option');
            o.setAttribute('value', val);
            const h = document.createElement('div'); h.slot = 'headline'; h.textContent = text;
            o.appendChild(h);
            return o;
        };
        const auto = mk('auto', pick('Theo mùa (mặc định)', 'Seasonal (default)', '跟随季节（默认）', '跟隨季節（預設）'));
        auto.dataset.seasonalAuto = '1';
        sel.appendChild(auto);
        THEMES.forEach(t => { const o = mk(t.id, nameOf(t)); o.dataset.seasonalId = t.id; sel.appendChild(o); });
    }
    function refreshLabels() {
        document.querySelectorAll('[data-seasonal-id]').forEach(o => {
            const t = byId(o.dataset.seasonalId); const h = o.querySelector('[slot=headline]');
            if (t && h) h.textContent = nameOf(t);
        });
        document.querySelectorAll('[data-seasonal-auto]').forEach(o => {
            const h = o.querySelector('[slot=headline]'); if (h) h.textContent = pick('Theo mùa (mặc định)', 'Seasonal (default)', '跟随季节（默认）', '跟隨季節（預設）');
        });
        const cur = document.getElementById('seasonal-current');
        if (cur) {
            const t = current;
            cur.textContent = t ? (pick('Đang áp dụng: ', 'Now: ', '当前应用：', '目前套用：') + nameOf(t)) : pick('Hiện chưa có giao diện theo mùa', 'No seasonal theme right now', '当前无季节主题', '目前無季節主題');
        }
    }
    function bindUi() {
        [['setting-seasonal-events', KEY_EV, eventsOn], ['setting-seasonal-season', KEY_SE, seasonOn], ['setting-seasonal-splash', KEY_SP, splashOn]].forEach(([id, key, get]) => {
            const sw = document.getElementById(id);
            if (!sw || sw.__bound) return;
            sw.__bound = true;
            sw.selected = get();
            sw.addEventListener('change', () => {
                try { localStorage.setItem(key, sw.selected ? 'true' : 'false'); } catch (e) {}
                apply(true);
            });
        });
        // Flags (giao diện điện thoại): thay dropdown bằng nút dạng "pill" mở bottom sheet, giống các mục khác trong Cài đặt
        const flagSel = document.getElementById('setting-flag-seasonal');
        if (flagSel && !flagSel.__pill) {
            const pill = document.createElement('button');
            pill.type = 'button'; pill.id = 'flag-seas-pill'; pill.className = 'st-pill';
            pill.innerHTML = '<span class="st-pill-t"></span><span class="material-symbols-rounded">expand_more</span>';
            flagSel.after(pill); flagSel.__pill = pill;
            const layout = () => {
                const m = document.documentElement.classList.contains('m-ui') && typeof window.__openSheetItems === 'function';
                pill.style.display = m ? 'inline-flex' : 'none';
                flagSel.style.display = m ? 'none' : '';
                const opt = forced() === 'auto' ? null : byId(forced());
                pill.querySelector('.st-pill-t').textContent = opt ? nameOf(opt) : pick('Theo mùa (mặc định)', 'Seasonal (default)', '跟随季节（默认）', '跟隨季節（預設）');
            };
            pill.addEventListener('click', () => {
                const cur = forced();
                const items = [{ label: pick('Theo mùa (mặc định)', 'Seasonal (default)', '跟随季节（默认）', '跟隨季節（預設）'), selected: cur === 'auto', pick: () => choose('auto') }]
                    .concat(THEMES.map(t => ({ label: nameOf(t), selected: cur === t.id, pick: () => choose(t.id) })));
                window.__openSheetItems(pick('Giao diện theo mùa & sự kiện', 'Seasonal & event theme', '季节与节日主题', '季節與節日主題'), items);
            });
            function choose(v) {
                try { localStorage.setItem(KEY_FORCE, v); } catch (e) {}
                ['setting-flag-seasonal', 'setting-exp-seasonal'].forEach(o => { const x = document.getElementById(o); if (x) { try { x.value = v; } catch (e) {} } });
                apply(true); layout();
            }
            flagSel.__layout = layout;
            layout();
            try { new MutationObserver(layout).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] }); } catch (e) {}
        }
        ['setting-flag-seasonal', 'setting-exp-seasonal'].forEach((id) => {
            const sel = document.getElementById(id);
            if (!sel || sel.__bound) return;
            sel.__bound = true;
            fillSelect(sel);
            const sync = () => {
                try { sel.value = forced(); } catch (e) {}
                // pill của Cài đặt (giao diện điện thoại) được tạo trước khi danh sách mục có mặt: cập nhật chữ cho nó
                if (sel._pill) { const f = forced(), t = f === 'auto' ? null : byId(f); const el = sel._pill.querySelector('.st-pill-t'); if (el) el.textContent = t ? nameOf(t) : pick('Theo mùa (mặc định)', 'Seasonal (default)', '跟随季节（默认）', '跟隨季節（預設）'); }
            };
            setTimeout(sync, 0); setTimeout(sync, 800);
            sel.addEventListener('change', () => {
                try { localStorage.setItem(KEY_FORCE, sel.value || 'auto'); } catch (e) {}
                ['setting-flag-seasonal', 'setting-exp-seasonal'].forEach(o => { const x = document.getElementById(o); if (x && x !== sel) { try { x.value = sel.value; } catch (e) {} } });
                sync(); const fs = document.getElementById('setting-flag-seasonal'); if (fs && fs.__layout) fs.__layout();
                apply(true);
            });
        });
        refreshLabels();
    }

    // ---------- MÙA HÈ ----------
    // 1) Splash: trước khi chữ "Media Player" trượt lên có ánh sáng mặt trời + đàn chim bay phía trên; ánh sáng chạy theo chữ khi trượt lên.
    // 2) Màn hình chính: sau một lúc ngẫu nhiên, dấu + xoay thành mặt trời + tia sáng, ép Accent Color sang Yellow 5 giây rồi trả lại như cũ.
    const sunCss = `
    #lo-bg { position: absolute; inset: 0; pointer-events: none; opacity: 0; }
    #lo-sun, #lo-birds { position: absolute; inset: 0; pointer-events: none; overflow: hidden; z-index: 1; }
    #loading-overlay #loading-title, #loading-overlay #loading-by { position: relative; z-index: 3; }
    #lo-sun { display: grid; place-items: center; }
    #lo-sun .glow { position: absolute; width: min(120vw, 760px); aspect-ratio: 1; border-radius: 50%; opacity: 0;
        background: radial-gradient(circle, rgba(255,240,170,.8) 0%, rgba(255,193,7,.4) 26%, rgba(255,152,0,.15) 50%, rgba(255,152,0,0) 70%); }
    #lo-sun .streak { position: absolute; left: 50%; top: 50%; width: min(130vw, 1000px); height: auto; transform: translate(-50%, -50%); overflow: visible; opacity: 0; }
    #lo-sun .streak path { fill: none; stroke-linecap: round; }
    #loading-overlay.done #lo-sun, #loading-overlay.done #lo-birds { transform: translateY(-110vh); transition: transform .65s cubic-bezier(.5,0,.85,.3); }
    #lo-birds .bird { position: absolute; left: 0; top: 0; width: 36px; height: 20px; overflow: visible; will-change: transform; }
    #lo-birds .bird path { fill: none; stroke: currentColor; stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round;
        d: path("M0,4 Q6,-5 13,4 Q20,-5 26,4"); animation: loFlap .42s ease-in-out infinite alternate; }
    @keyframes loFlap { from { d: path("M0,3 Q6,-6 13,4 Q20,-6 26,3"); } to { d: path("M0,1 Q6,7 13,3 Q20,7 26,1"); } }
    #sun-fx { position: fixed; z-index: 901; pointer-events: none; width: 190px; height: 190px; margin: -95px 0 0 -95px; opacity: 0; }
    #sun-fx .g { position: absolute; inset: 0; border-radius: 50%; background: radial-gradient(circle, rgba(255,230,120,.75) 0%, rgba(255,193,7,.35) 34%, rgba(255,152,0,0) 68%); }
    #sun-fx .r { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; filter: drop-shadow(0 0 6px rgba(255,255,255,.9)); }
        .sun-ico-on { color: #FFB300 !important; text-shadow: 0 0 10px rgba(255,193,7,.9), 0 0 22px rgba(255,152,0,.6); }`;
    let sunStyleEl = null;
    const ensureSunStyle = () => { if (sunStyleEl) return; sunStyleEl = document.createElement('style'); sunStyleEl.id = 'seasonal-sun-style'; sunStyleEl.textContent = sunCss; document.head.appendChild(sunStyleEl); };
    const isSummer = () => !!(current && current.id === 'summer');


    // ---------- SPLASH CÁC MÙA KHÁC ----------
    // Xuân: cánh hoa đào bay + ánh bình minh · Thu: lá vàng rơi + nắng vàng dịu · Đông: tuyết nhẹ + ánh trăng, tông lạnh
    const SPLASH = {
        spring: { dark: ['#ffb7c5', '#c2607f', '#3b1626'], light: ['#fff0f4', '#ffd0dc', '#f7a9bd'], ttl: ['#FFD6E2', '#C2185B'], by: ['#ffe9ef', '#8a2250'], cols: ['#ffc2d1', '#ffadc4', '#ff93b3', '#ffe0e8'], shape: 'petal', n: 26, glow: ['rgba(255,214,170,.9)', 'rgba(255,160,150,.35)'], gy: '100%' },
        autumn: { dark: ['#e8913a', '#9a5518', '#34200a'], light: ['#fff1d6', '#ffd08a', '#f0a24a'], ttl: ['#FFD98A', '#BF5B00'], by: ['#ffeccb', '#7a3d00'], cols: ['#e65100', '#ef6c00', '#f9a825', '#bf360c', '#ffb300'], shape: 'leaf', n: 22, glow: ['rgba(255,226,150,.85)', 'rgba(255,170,60,.3)'], gy: '0%' },
        winter: { dark: ['#4a79b0', '#1d3a63', '#0a1428'], light: ['#f2f8ff', '#cfe3f8', '#a9c8ea'], ttl: ['#E3F0FF', '#1E3A5F'], by: ['#d6e8ff', '#2d4f7a'], cols: ['#ffffff'], shape: 'snow', n: 46, glow: ['rgba(235,244,255,.95)', 'rgba(170,205,255,.35)'], gy: '22%' }
    };
    function splashOther(loader, id) {
        const c = SPLASH[id]; if (!c) return 0;
        const light = isLightUi(), pal = light ? c.light : c.dark, H = window.innerHeight, W = window.innerWidth;
        const bg = document.createElement('div'); bg.id = 'lo-bg';
        bg.style.background = `radial-gradient(circle at 50% 48%, ${pal[0]} 0%, ${pal[1]} 55%, ${pal[2]} 100%)`;
        loader.insertBefore(bg, loader.firstChild);
        bg.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 1700, easing: 'ease-in-out', fill: 'forwards' });
        const sun = document.createElement('div'); sun.id = 'lo-sun';
        const sz = id === 'winter' ? Math.min(W * 0.5, 300) : Math.min(W * 1.1, 720);
        const gl = document.createElement('div'); gl.className = 'glow';
        gl.style.cssText = `width:${sz}px;background:radial-gradient(circle,${c.glow[0]} 0%,${c.glow[1]} 40%,rgba(255,255,255,0) 70%);` + (id === 'winter' ? `margin-top:-${H * 0.28}px;` : id === 'spring' ? `margin-top:${H * 0.45}px;` : `margin-top:-${H * 0.4}px;`);
        sun.appendChild(gl);
        if (id === 'winter') {   // mặt trăng
            const moon = document.createElement('div');
            moon.style.cssText = `position:absolute;width:${Math.min(W * 0.16, 90)}px;aspect-ratio:1;border-radius:50%;margin-top:-${H * 0.28}px;background:radial-gradient(circle at 36% 34%,#fff 0%,#eef4ff 55%,#c9d9f0 100%);box-shadow:0 0 40px 12px rgba(220,235,255,.55);opacity:0`;
            sun.appendChild(moon); moon.animate([{ opacity: 0, transform: 'scale(.7)' }, { opacity: 1, transform: 'scale(1)' }], { duration: 1500, delay: 200, easing: 'ease-out', fill: 'forwards' });
        }
        if (id === 'autumn') {   // vệt nắng vàng dịu xiên
            const beam = document.createElement('div');
            beam.style.cssText = 'position:absolute;inset:-20%;opacity:0;background:repeating-linear-gradient(115deg,rgba(255,220,140,0) 0 90px,rgba(255,220,140,.16) 90px 150px,rgba(255,220,140,0) 150px 260px);-webkit-mask-image:linear-gradient(180deg,#000,transparent 80%);mask-image:linear-gradient(180deg,#000,transparent 80%)';
            sun.appendChild(beam); beam.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 1600, fill: 'forwards' });
        }
        gl.animate([{ opacity: 0, transform: 'scale(.5)' }, { opacity: 1, transform: 'scale(1)' }], { duration: 1500, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'forwards' });
        const fx = document.createElement('div'); fx.id = 'lo-birds';
        const NS = 'http://www.w3.org/2000/svg', r = rng(id.length * 31 + 7);
        const n = Math.round(c.n * Math.min(1.8, Math.max(0.7, W / 700)));
        for (let i = 0; i < n; i++) {
            const col = c.cols[i % c.cols.length], size = c.shape === 'snow' ? 2.5 + r() * 4 : 11 + r() * 10;
            const e = document.createElementNS(NS, 'svg');
            e.setAttribute('viewBox', '-10 -10 20 20'); e.style.cssText = `position:absolute;left:0;top:0;width:${size}px;height:${size}px;overflow:visible;opacity:${c.shape === 'snow' ? .5 + r() * .5 : .9}`;
            e.innerHTML = c.shape === 'petal' ? `<path d="M0,-8 C6,-8 8,1 0,9 C-8,1 -6,-8 0,-8Z M0,-8 L0,-3" fill="${col}"/>`
                : c.shape === 'leaf' ? `<path d="M0,-9 C8,-4 8,5 0,9 C-8,5 -8,-4 0,-9Z" fill="${col}"/><path d="M0,-8 L0,9" stroke="rgba(90,30,0,.45)" stroke-width="1" fill="none"/>`
                : `<circle r="8" fill="${col}"/>`;
            fx.appendChild(e);
            const x0 = r() * W, drift = (c.shape === 'snow' ? 40 : 160) * (r() - .3), dur = 2800 + r() * 2200, del = r() * 1100, rot = (r() - .5) * 720;
            e.animate([
                { transform: `translate(${x0}px,${-30}px) rotate(0deg)` },
                { transform: `translate(${x0 + drift * .5 + (r() - .5) * 60}px,${H * .5}px) rotate(${rot / 2}deg)`, offset: .5 },
                { transform: `translate(${x0 + drift}px,${H + 30}px) rotate(${rot}deg)` }
            ], { duration: dur, delay: del, easing: 'linear', fill: 'both' });
        }
        loader.appendChild(sun); loader.appendChild(fx);
        const ttl = loader.querySelector('#loading-title'), by = loader.querySelector('#loading-by'), k = light ? 1 : 0;
        if (ttl) ttl.animate([{ color: getComputedStyle(ttl).color }, { color: c.ttl[k], textShadow: light ? '0 2px 14px rgba(255,255,255,.7)' : '0 2px 16px rgba(0,0,0,.45)' }], { duration: 1500, delay: 250, easing: 'ease-in-out', fill: 'forwards' });
        if (by) by.animate([{ color: getComputedStyle(by).color }, { color: c.by[k] }], { duration: 1500, delay: 250, easing: 'ease-in-out', fill: 'forwards' });
        return 2000;
    }

    // Gọi từ màn hình chờ ngay trước khi chữ trượt lên. Trả về số ms cần đợi (0 = không có hiệu ứng).
    window.__splashSeasonPre = function (loader) {
        try {
            if (!loader || !motionAllowed() || !splashOn()) return 0;
            // màn hình khởi động theo mùa độc lập với công tắc trang trí theo mùa: mùa hiện tại (hoặc mùa được ép trong Flags)
            const fId = forced(), fT = (fId && fId !== 'auto') ? byId(fId) : null;
            const spT = fT ? (fT.season ? fT : null) : detect(new Date(), 'season');
            if (!spT) return 0;
            ensureSunStyle();
            if (spT.id !== 'summer') return splashOther(loader, spT.id);
            const light = isLightUi();
            const sun = document.createElement('div'); sun.id = 'lo-sun';
            sun.innerHTML = '<div class="glow"></div>' + crescentSvg('streak', 250, true);
            const birds = document.createElement('div'); birds.id = 'lo-birds';
            // nền tự fade sáng dần (chỉ ở splash), chữ chuyển vàng rồi mới trượt lên; chữ nằm trên lớp ánh sáng (z-index 3)
            const bg = document.createElement('div'); bg.id = 'lo-bg';
            bg.style.background = light
                ? 'radial-gradient(circle at 50% 48%, #fff7cf 0%, #ffe38a 55%, #ffc94d 100%)'
                : 'radial-gradient(circle at 50% 48%, #ffb84a 0%, #b9701c 50%, #4a2c0a 100%)';
            loader.insertBefore(bg, loader.firstChild);
            bg.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 1700, easing: 'ease-in-out', fill: 'forwards' });
            const ttl = loader.querySelector('#loading-title'), by = loader.querySelector('#loading-by');
            const yel = light ? '#F57F17' : '#FFE680', yelBy = light ? '#8a5200' : '#fff3c4';
            if (ttl) ttl.animate([{ color: getComputedStyle(ttl).color, textShadow: '0 0 0 rgba(0,0,0,0)' }, { color: yel, textShadow: light ? '0 2px 14px rgba(255,255,255,.7)' : '0 2px 16px rgba(110,50,0,.65)' }], { duration: 1500, delay: 250, easing: 'ease-in-out', fill: 'forwards' });
            if (by) by.animate([{ color: getComputedStyle(by).color }, { color: yelBy }], { duration: 1500, delay: 250, easing: 'ease-in-out', fill: 'forwards' });
            birds.animate([{ color: light ? '#6d4c1f' : '#fff1c9' }, { color: '#4a2c0a' }], { duration: 1600, fill: 'forwards' });
            const H = window.innerHeight, W = window.innerWidth;
            // đàn chim bay hình chữ V từ trái sang phải, phía trên chữ
            const flock = [[0, 0], [-34, -15], [-34, 15], [-68, -30], [-68, 30], [-102, -45], [-102, 45]];
            const baseY = H * 0.26;
            flock.forEach(([dx, dy], i) => {
                const b = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
                b.setAttribute('class', 'bird'); b.setAttribute('viewBox', '-2 -8 30 22');
                b.innerHTML = '<path/>';
                b.firstChild.style.animationDelay = (-(i * 0.07)).toFixed(2) + 's';
                birds.appendChild(b);
                const sc = 0.9 + (i % 3) * 0.12;
                const x0 = -140 + dx, x1 = W + 80 + dx, y = baseY + dy;
                b.animate([
                    { transform: `translate(${x0}px, ${y + 10}px) scale(${sc})` },
                    { transform: `translate(${(x0 + x1) / 2}px, ${y - 12}px) scale(${sc})`, offset: 0.55 },
                    { transform: `translate(${x1}px, ${y - 4}px) scale(${sc})` }
                ], { duration: 2700, easing: 'linear', fill: 'forwards' });
            });
            loader.appendChild(sun); loader.appendChild(birds);
            const glow = sun.querySelector('.glow'), streak = sun.querySelector('.streak');
            glow.animate([{ opacity: 0, transform: 'scale(.35)' }, { opacity: 1, transform: 'scale(1)' }], { duration: 950, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'forwards' });
            streak.animate([{ opacity: 0, transform: 'translate(-50%,-50%) rotate(-25deg) scale(.55)' }, { opacity: 1, offset: .35 }, { opacity: 1, transform: 'translate(-50%,-50%) rotate(8deg) scale(1)' }], { duration: 2000, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'forwards' });
            return 2000;
        } catch (e) { return 0; }
    };

    // Vầng sáng lưỡi liềm kiểu lens flare (trắng): vòng tròn bị khoét lệch -> hai đầu thon, mép có vân toả tia + vài đốm lục giác mờ
    let crId = 0;
    function crescentSvg(cls, R, hex) {
        const id = 'cr' + (++crId), cut = R * 0.07, k = R / 300;
        const body = `<circle r="${R}" fill="url(#${id}g)"/><circle r="${(R * 0.95).toFixed(1)}" fill="none" stroke="#fff" stroke-width="${(R * 0.12).toFixed(1)}" stroke-dasharray="${(1.1 * k + .3).toFixed(2)} ${(4.6 * k + .4).toFixed(2)}" opacity=".55"/>`;
        let ghosts = '';
        if (hex) ghosts = [[-.42, .30, 20], [-.62, .46, 12], [-.2, .15, 9]].map(([a, b, r]) => `<polygon points="${[0,1,2,3,4,5].map(i => (a * R + Math.cos(i * Math.PI / 3) * r * k * 1.6).toFixed(1) + ',' + (b * R + Math.sin(i * Math.PI / 3) * r * k * 1.6).toFixed(1)).join(' ')}" fill="rgba(255,255,255,.08)" stroke="rgba(255,255,255,.3)" stroke-width="${(1.6 * k + .3).toFixed(1)}"/>`).join('');
        return `<svg class="${cls}" viewBox="${-R * 1.3} ${-R * 1.3} ${R * 2.6} ${R * 2.6}" xmlns="http://www.w3.org/2000/svg">`
            + `<defs><radialGradient id="${id}g"><stop offset=".8" stop-color="#fff" stop-opacity="0"/><stop offset=".96" stop-color="#fff" stop-opacity=".75"/><stop offset="1" stop-color="#fff"/></radialGradient>`
            + `<mask id="${id}m" maskUnits="userSpaceOnUse" x="${-R * 1.3}" y="${-R * 1.3}" width="${R * 2.6}" height="${R * 2.6}"><circle r="${R}" fill="#fff"/><circle cx="${(cut * 1.5).toFixed(1)}" cy="${(-cut).toFixed(1)}" r="${(R * 1.01).toFixed(1)}" fill="#000"/></mask>`
            + `<filter id="${id}s" x="-5%" y="-5%" width="110%" height="110%"><feGaussianBlur stdDeviation="${(R * 0.012).toFixed(1)}"/></filter><filter id="${id}b" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="${(R * 0.05).toFixed(1)}"/></filter></defs>`
            + `<g filter="url(#${id}b)" opacity=".95"><g mask="url(#${id}m)">${body}</g></g><g opacity=".3" filter="url(#${id}s)"><g mask="url(#${id}m)">${body}</g></g>${ghosts}</svg>`;
    }
    // --- Dấu + (nút Thêm nhạc trên thanh trên, và nút + lớn khi chưa có nhạc) xoay thành mặt trời ---
    let sunBusy = false, sunTimer = null;
    function sunTargets() {
        const t = [];
        const top = document.getElementById('add-music-icon');
        const spin = document.getElementById('add-music-spinner');
        if (top && top.offsetParent && !(spin && spin.style.display !== 'none')) t.push(top);
        const emptyBox = document.getElementById('m-empty');
        const big = document.querySelector('#m-empty-add .material-symbols-rounded');
        if (big && emptyBox && emptyBox.offsetParent) t.push(big);
        return t;
    }
    function canRunSun() {
        if (!isSummer() || !motionAllowed() || document.hidden || sunBusy) return false;
        if (document.documentElement.classList.contains('lo-active')) return false;
        const so = document.getElementById('settings-overlay'); if (so && so.classList.contains('open')) return false;
        if (document.body.classList.contains('fullscreen-active')) return false;
        return sunTargets().length > 0;
    }
    function runSun() {
        if (!canRunSun()) return false;
        sunBusy = true; ensureSunStyle();
        const targets = sunTargets(), cleanups = [];
        const reapply = () => { try { if (typeof applyAccentColor === 'function') applyAccentColor(); } catch (e) {} };
        // ép Accent Color sang Yellow trong 5 giây
        window.__forceAccent = 'yellow'; reapply();
        targets.forEach((ico) => {
            const orig = ico.textContent;
            const r = ico.getBoundingClientRect();
            const fx = document.createElement('div'); fx.id = 'sun-fx';
            fx.style.left = (r.left + r.width / 2) + 'px'; fx.style.top = (r.top + r.height / 2) + 'px';
            fx.innerHTML = '<div class="g"></div>' + crescentSvg('r', 70, false);
            document.body.appendChild(fx);
            const rays = fx.querySelector('.r');
            fx.animate([{ opacity: 0, transform: 'scale(.4)' }, { opacity: 1, transform: 'scale(1)' }], { duration: 700, easing: 'ease-out', fill: 'forwards' });
            const spinA = rays.animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }], { duration: 9000, iterations: Infinity });
            // xoay một vòng, đổi sang biểu tượng mặt trời giữa chừng
            ico.animate([{ transform: 'rotate(0deg) scale(1)' }, { transform: 'rotate(180deg) scale(1.25)', offset: 0.5 }, { transform: 'rotate(360deg) scale(1)' }], { duration: 700, easing: 'cubic-bezier(.4,0,.2,1)' });
            const t1 = setTimeout(() => { ico.textContent = 'wb_sunny'; ico.classList.add('sun-ico-on'); }, 330);
            const idleSpin = ico.animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }], { duration: 7000, iterations: Infinity, delay: 700 });
            const t2 = setTimeout(() => {   // trả về dấu + như cũ
                try { idleSpin.cancel(); spinA.cancel(); } catch (e) {}
                ico.animate([{ transform: 'rotate(0deg) scale(1)' }, { transform: 'rotate(-180deg) scale(1.2)', offset: 0.5 }, { transform: 'rotate(-360deg) scale(1)' }], { duration: 600, easing: 'cubic-bezier(.4,0,.2,1)' });
                fx.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 500, fill: 'forwards' });
                setTimeout(() => { if (ico.textContent === 'wb_sunny') ico.textContent = orig; ico.classList.remove('sun-ico-on'); }, 270);
                setTimeout(() => fx.remove(), 650);
            }, 4400);
            cleanups.push(() => { clearTimeout(t1); clearTimeout(t2); try { idleSpin.cancel(); spinA.cancel(); } catch (e) {} if (ico.textContent === 'wb_sunny') ico.textContent = orig; ico.classList.remove('sun-ico-on'); fx.remove(); });
        });
        setTimeout(() => {
            window.__forceAccent = null; reapply();
            sunBusy = false;
            scheduleSun(false);
        }, 5000);
        window.__summerSunAbort = () => { cleanups.forEach(f => f()); window.__forceAccent = null; reapply(); sunBusy = false; };
        return true;
    }
    function scheduleSun(first) {
        clearTimeout(sunTimer);
        if (!isSummer()) return;
        const forcedNow = forced() === 'summer';
        const ms = first ? (forcedNow ? 8000 : 25000 + Math.random() * 45000) : (forcedNow ? 20000 : 240000 + Math.random() * 300000);
        const attempt = () => { if (!runSun()) sunTimer = setTimeout(attempt, 20000); };
        sunTimer = setTimeout(attempt, ms);
    }
    window.__runSummerSun = runSun;   // gọi tay để thử: __runSummerSun()

    // ---------- KHỞI ĐỘNG ----------
    bindUi();
    apply(true);
    // Đổi ngày / quay lại app: xác định lại
    document.addEventListener('visibilitychange', () => {
        [decoEl, fallEl].forEach(el => { if (el) el.classList.toggle('paused', document.hidden); });
        if (!document.hidden) apply(false);
    });
    // Đổi kích thước / chế độ sáng-tối / bật giảm chuyển động: dựng lại trang trí cho khớp (gộp lại, không dựng liên tục)
    let rbTimer = null;
    const scheduleRebuild = () => { clearTimeout(rbTimer); rbTimer = setTimeout(() => rebuildIfNeeded(false), 250); };
    window.addEventListener('resize', scheduleRebuild);
    try { new MutationObserver(scheduleRebuild).observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style'] }); } catch (e) {}
    setInterval(() => apply(false), 30 * 60 * 1000);
    window.addEventListener('storage', (e) => { if (e.key === KEY_EV || e.key === KEY_SE || e.key === KEY_SP || e.key === KEY_OLD || e.key === KEY_FORCE) apply(true); });
})();
