/* ===== GIAO DIỆN THEO MÙA & SỰ KIỆN =====
 * - Tự nhận diện: Tết Nguyên Đán (có lịch âm Việt Nam), ngày lễ Việt Nam, ngày lễ quốc tế, và mùa (Xuân / Thu / Đông; Hè giữ nguyên).
 * - Mỗi giao diện = màu chủ đạo riêng + hiệu ứng nhẹ (hoa/tuyết/lá/đèn lồng... rơi hoặc bay).
 * - Bật/tắt: Cài đặt > Giao diện (mặc định Bật). Ép kích hoạt: Flags / Experimental (mặc định "Theo mùa" = tự động theo ngày).
 * - Màu động theo ảnh bìa (nếu đang bật và có bài phát) vẫn được ưu tiên hơn màu theo mùa.
 */
(function initSeasonalTheme() {
    'use strict';

    const KEY_ON = 'settings_seasonal';          // 'false' = tắt; mặc định bật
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
        { id: 'tet', vi: 'Tết Nguyên Đán', en: 'Lunar New Year (Tết)', seed: '#D32F2F', fx: ['🌸', '🏵️', '🧧', '🏮'], dir: 'down', n: 16,
          test: (s, l) => !l.leap && ((l.m === 12 && l.d >= 25) || (l.m === 1 && l.d <= 6)) },
        { id: 'hung_kings', vi: 'Giỗ Tổ Hùng Vương', en: 'Hung Kings Festival', seed: '#C62828', fx: ['⭐', '🏵️'], dir: 'down', n: 12,
          test: (s, l) => !l.leap && l.m === 3 && l.d >= 9 && l.d <= 11 },
        { id: 'mid_autumn', vi: 'Tết Trung Thu', en: 'Mid-Autumn Festival', seed: '#F9A825', fx: ['🏮', '🥮', '🌕', '✨'], dir: 'up', n: 14,
          test: (s, l) => !l.leap && l.m === 8 && l.d >= 13 && l.d <= 16 },
        { id: 'christmas', vi: 'Giáng Sinh', en: 'Christmas', seed: '#2E7D32', fx: ['❄️', '❄️', '🎄', '⭐'], dir: 'down', n: 22,
          test: (s) => inRange(s, 12, 20, 12, 26) },
        { id: 'new_year', vi: 'Năm mới (Dương lịch)', en: "New Year's", seed: '#5C6BC0', fx: ['🎆', '✨', '🎉', '⭐'], dir: 'up', n: 16,
          test: (s) => inRange(s, 12, 31, 1, 2) },
        { id: 'valentine', vi: 'Valentine', en: "Valentine's Day", seed: '#D81B60', fx: ['💖', '💗', '🌹'], dir: 'up', n: 14,
          test: (s) => inRange(s, 2, 13, 2, 14) },
        { id: 'womens_day', vi: 'Ngày Quốc tế Phụ nữ / Phụ nữ Việt Nam', en: "Women's Day", seed: '#EC407A', fx: ['🌷', '🌸', '💐'], dir: 'down', n: 12,
          test: (s) => inRange(s, 3, 8, 3, 8) || inRange(s, 10, 20, 10, 20) },
        { id: 'liberation', vi: '30/4 – 1/5', en: 'Reunification & Labour Day', seed: '#D32F2F', fx: ['⭐', '🇻🇳'], dir: 'down', n: 12,
          test: (s) => inRange(s, 4, 29, 5, 1) },
        { id: 'childrens_day', vi: 'Quốc tế Thiếu nhi', en: "Children's Day", seed: '#039BE5', fx: ['🎈', '🌈', '⭐'], dir: 'up', n: 12,
          test: (s) => inRange(s, 6, 1, 6, 1) },
        { id: 'national_day', vi: 'Quốc khánh 2/9', en: 'National Day (Sep 2)', seed: '#C62828', fx: ['⭐', '🇻🇳', '🎆'], dir: 'down', n: 12,
          test: (s) => inRange(s, 9, 1, 9, 3) },
        { id: 'halloween', vi: 'Halloween', en: 'Halloween', seed: '#EF6C00', fx: ['🎃', '🦇', '👻'], dir: 'down', n: 14,
          test: (s) => inRange(s, 10, 28, 10, 31) },
        { id: 'teachers_day', vi: 'Ngày Nhà giáo Việt Nam', en: "Teachers' Day (Vietnam)", seed: '#F9A825', fx: ['🌻', '📚', '🌼'], dir: 'down', n: 10,
          test: (s) => inRange(s, 11, 20, 11, 20) },
        // Theo mùa (Bắc bán cầu / khí hậu miền Bắc): Xuân 2-4, Hè 5-7 (giữ nguyên), Thu 8-10, Đông 11-1
        { id: 'spring', vi: 'Mùa xuân', en: 'Spring', seed: '#43A047', fx: ['🌸', '🌼', '🍃'], dir: 'down', n: 9,
          test: (s) => s.m >= 2 && s.m <= 4 },
        { id: 'autumn', vi: 'Mùa thu', en: 'Autumn', seed: '#E65100', fx: ['🍂', '🍁'], dir: 'down', n: 9,
          test: (s) => s.m >= 8 && s.m <= 10 },
        { id: 'winter', vi: 'Mùa đông', en: 'Winter', seed: '#0288D1', fx: ['❄️'], dir: 'down', n: 9,
          test: (s) => s.m === 11 || s.m === 12 || s.m === 1 }
    ];
    const byId = (id) => THEMES.find(t => t.id === id) || null;
    const isEn = () => {
        try { const l = (localStorage.getItem('settings_language') || document.documentElement.lang || '').toLowerCase(); return l.startsWith('en'); } catch (e) { return false; }
    };
    const nameOf = (t) => (isEn() ? t.en : t.vi);

    function detect(date) {
        const d = date || new Date();
        const s = { d: d.getDate(), m: d.getMonth() + 1, y: d.getFullYear() };
        let l = { d: 0, m: 0, y: 0, leap: 0 };
        try { l = solarToLunar(s.d, s.m, s.y, 7); } catch (e) {}
        for (const t of THEMES) { try { if (t.test(s, l)) return t; } catch (e) {} }
        return null;
    }
    window.__seasonalDetect = detect;

    // ---------- TRẠNG THÁI ----------
    const enabled = () => { try { return localStorage.getItem(KEY_ON) !== 'false'; } catch (e) { return true; } };
    const forced = () => { try { return localStorage.getItem(KEY_FORCE) || 'auto'; } catch (e) { return 'auto'; } };
    let current = null;

    function resolveActive() {
        const f = forced();
        if (f && f !== 'auto') { const t = byId(f); if (t) return t; }   // Ép kích hoạt: bất kể công tắc Giao diện
        if (!enabled()) return null;
        return detect(new Date());
    }

    // ---------- HIỆU ỨNG HẠT ----------
    const css = `
    #seasonal-fx { position: fixed; inset: 0; pointer-events: none; overflow: hidden; z-index: 900; contain: strict; }
    #seasonal-fx .sfx { position: absolute; top: 0; left: 0; will-change: transform, opacity; user-select: none; line-height: 1; opacity: 0;
        animation: sfxDown var(--dur) linear var(--delay) infinite; }
    #seasonal-fx.up .sfx { animation-name: sfxUp; }
    #seasonal-fx.paused .sfx { animation-play-state: paused; }
    @keyframes sfxDown {
        0%   { transform: translate3d(var(--x), -8vh, 0) rotate(0deg); opacity: 0; }
        8%   { opacity: var(--o); }
        50%  { transform: translate3d(calc(var(--x) + var(--sway)), 52vh, 0) rotate(calc(var(--rot) * .5)); }
        92%  { opacity: var(--o); }
        100% { transform: translate3d(var(--x), 108vh, 0) rotate(var(--rot)); opacity: 0; }
    }
    @keyframes sfxUp {
        0%   { transform: translate3d(var(--x), 108vh, 0) rotate(0deg); opacity: 0; }
        10%  { opacity: var(--o); }
        50%  { transform: translate3d(calc(var(--x) + var(--sway)), 50vh, 0) rotate(calc(var(--rot) * .5)); }
        90%  { opacity: var(--o); }
        100% { transform: translate3d(var(--x), -10vh, 0) rotate(var(--rot)); opacity: 0; }
    }`;
    let styleEl = null, fxEl = null;
    function ensureStyle() {
        if (styleEl) return;
        styleEl = document.createElement('style');
        styleEl.id = 'seasonal-fx-style';
        styleEl.textContent = css;
        document.head.appendChild(styleEl);
    }
    const motionAllowed = () => {
        const root = document.documentElement;
        if (root.classList.contains('reduce-motion') || root.classList.contains('reduce-effects')) return false;
        try { if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return false; } catch (e) {}
        return true;
    };
    function clearFx() { if (fxEl) { fxEl.remove(); fxEl = null; } }
    function buildFx(theme) {
        clearFx();
        if (!theme || !motionAllowed()) return;
        ensureStyle();
        fxEl = document.createElement('div');
        fxEl.id = 'seasonal-fx';
        fxEl.setAttribute('aria-hidden', 'true');
        if (theme.dir === 'up') fxEl.classList.add('up');
        const isPc = window.innerWidth >= 900;
        const n = Math.round(theme.n * (isPc ? 1.3 : 0.8));
        const vw = Math.max(320, window.innerWidth);
        for (let i = 0; i < n; i++) {
            const p = document.createElement('span');
            p.className = 'sfx';
            p.textContent = theme.fx[i % theme.fx.length];
            const size = 14 + Math.random() * 14;
            p.style.fontSize = size.toFixed(0) + 'px';
            p.style.setProperty('--x', (Math.random() * (vw - 24)).toFixed(0) + 'px');
            p.style.setProperty('--sway', ((Math.random() - 0.5) * 90).toFixed(0) + 'px');
            p.style.setProperty('--rot', ((Math.random() - 0.5) * 540).toFixed(0) + 'deg');
            p.style.setProperty('--o', (0.45 + Math.random() * 0.4).toFixed(2));
            p.style.setProperty('--dur', (11 + Math.random() * 12).toFixed(1) + 's');
            p.style.setProperty('--delay', (-Math.random() * 20).toFixed(1) + 's');
            fxEl.appendChild(p);
        }
        document.body.appendChild(fxEl);
        if (document.hidden) fxEl.classList.add('paused');
    }

    // ---------- ÁP DỤNG ----------
    function apply(force) {
        const next = resolveActive();
        const changed = (next ? next.id : '') !== (current ? current.id : '');
        current = next;
        window.__seasonalSeed = next ? next.seed : null;
        window.__seasonalTheme = next ? next.id : null;
        document.documentElement.setAttribute('data-seasonal', next ? next.id : '');
        if (changed || force) {
            try { if (typeof applyAccentColor === 'function') applyAccentColor(document.body.classList.contains('fullscreen-active') ? 'dark' : undefined); } catch (e) {}
            buildFx(next);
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
        const auto = mk('auto', isEn() ? 'Seasonal (default)' : 'Theo mùa (mặc định)');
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
            const h = o.querySelector('[slot=headline]'); if (h) h.textContent = isEn() ? 'Seasonal (default)' : 'Theo mùa (mặc định)';
        });
        const cur = document.getElementById('seasonal-current');
        if (cur) {
            const t = current;
            cur.textContent = t ? ((isEn() ? 'Now: ' : 'Đang áp dụng: ') + nameOf(t)) : (isEn() ? 'No seasonal theme right now' : 'Hiện chưa có giao diện theo mùa');
        }
    }
    function bindUi() {
        const sw = document.getElementById('setting-seasonal-theme');
        if (sw && !sw.__bound) {
            sw.__bound = true;
            sw.selected = enabled();
            sw.addEventListener('change', () => {
                try { localStorage.setItem(KEY_ON, sw.selected ? 'true' : 'false'); } catch (e) {}
                apply(true);
            });
        }
        ['setting-flag-seasonal', 'setting-exp-seasonal'].forEach((id) => {
            const sel = document.getElementById(id);
            if (!sel || sel.__bound) return;
            sel.__bound = true;
            fillSelect(sel);
            const sync = () => { try { sel.value = forced(); } catch (e) {} };
            setTimeout(sync, 0);
            sel.addEventListener('change', () => {
                try { localStorage.setItem(KEY_FORCE, sel.value || 'auto'); } catch (e) {}
                ['setting-flag-seasonal', 'setting-exp-seasonal'].forEach(o => { const x = document.getElementById(o); if (x && x !== sel) { try { x.value = sel.value; } catch (e) {} } });
                apply(true);
            });
        });
        refreshLabels();
    }

    // ---------- KHỞI ĐỘNG ----------
    bindUi();
    apply(true);
    // Đổi ngày / quay lại app: xác định lại; ẩn app thì tạm dừng hạt cho đỡ tốn pin
    document.addEventListener('visibilitychange', () => {
        if (fxEl) fxEl.classList.toggle('paused', document.hidden);
        if (!document.hidden) apply(false);
    });
    setInterval(() => apply(false), 30 * 60 * 1000);
    // Giảm hiệu ứng / giảm chuyển động bật-tắt: dựng lại hoặc gỡ hạt
    try {
        let lastAllowed = motionAllowed();
        new MutationObserver(() => {
            const now = motionAllowed();
            if (now !== lastAllowed) { lastAllowed = now; buildFx(current); }
        }).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    } catch (e) {}
    window.addEventListener('storage', (e) => { if (e.key === KEY_ON || e.key === KEY_FORCE) apply(true); });
})();
