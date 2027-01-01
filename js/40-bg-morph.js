/* Nền hình biến đổi cho toàn app (giống nền Recap), chỉ hiện khi CHƯA đặt hình nền tùy chỉnh.
 * Tắt / bật ở Cài đặt > Giao diện (localStorage settings_bg_morph, mặc định bật). Tự đứng yên khi bật giảm chuyển động / tiết kiệm pin. */
(function () {
    'use strict';
    var KEY = 'settings_bg_morph';
    var P = ["M100.00,50.00L98.71,53.41L95.42,56.38L91.57,58.84L88.74,61.11L87.87,63.78L88.83,67.29L90.50,71.53L91.41,75.88L90.45,79.39L87.41,81.39L82.99,81.86L78.44,81.58L74.81,81.76L72.54,83.41L71.25,86.81L70.11,91.23L68.29,95.27L65.45,97.55L61.81,97.38L57.96,95.17L54.44,92.27L51.41,90.28L48.59,90.28L45.56,92.27L42.04,95.17L38.19,97.38L34.55,97.55L31.71,95.27L29.89,91.23L28.75,86.81L27.46,83.41L25.19,81.76L21.56,81.58L17.01,81.86L12.59,81.39L9.55,79.39L8.59,75.88L9.50,71.53L11.17,67.29L12.13,63.78L11.26,61.11L8.43,58.84L4.58,56.38L1.29,53.41L0.00,50.00L1.29,46.59L4.58,43.62L8.43,41.16L11.26,38.89L12.13,36.22L11.17,32.71L9.50,28.47L8.59,24.12L9.55,20.61L12.59,18.61L17.01,18.14L21.56,18.42L25.19,18.24L27.46,16.59L28.75,13.19L29.89,8.77L31.71,4.73L34.55,2.45L38.19,2.62L42.04,4.83L45.56,7.73L48.59,9.72L51.41,9.72L54.44,7.73L57.96,4.83L61.81,2.62L65.45,2.45L68.29,4.73L70.11,8.77L71.25,13.19L72.54,16.59L74.81,18.24L78.44,18.42L82.99,18.14L87.41,18.61L90.45,20.61L91.41,24.12L90.50,28.47L88.83,32.71L87.87,36.22L88.74,38.89L91.57,41.16L95.42,43.62L98.71,46.59Z","M100.00,50.00L99.05,53.43L96.78,56.57L94.48,59.46L93.31,62.42L93.46,65.82L94.10,69.63L93.96,73.37L92.22,76.38L89.05,78.37L85.43,79.73L82.41,81.30L80.43,83.80L79.08,87.22L77.50,90.77L75.00,93.30L71.56,94.20L67.70,93.80L64.05,93.25L60.90,93.72L58.03,95.55L55.05,98.01L51.74,99.75L48.26,99.75L44.95,98.01L41.97,95.55L39.10,93.72L35.95,93.25L32.30,93.80L28.44,94.20L25.00,93.30L22.50,90.77L20.92,87.22L19.57,83.80L17.59,81.30L14.57,79.73L10.95,78.37L7.78,76.38L6.04,73.37L5.90,69.63L6.54,65.82L6.69,62.42L5.52,59.46L3.22,56.57L0.95,53.43L0.00,50.00L0.95,46.57L3.22,43.43L5.52,40.54L6.69,37.58L6.54,34.18L5.90,30.37L6.04,26.63L7.78,23.62L10.95,21.63L14.57,20.27L17.59,18.70L19.57,16.20L20.92,12.78L22.50,9.23L25.00,6.70L28.44,5.80L32.30,6.20L35.95,6.75L39.10,6.28L41.97,4.45L44.95,1.99L48.26,0.25L51.74,0.25L55.05,1.99L58.03,4.45L60.90,6.28L64.05,6.75L67.70,6.20L71.56,5.80L75.00,6.70L77.50,9.23L79.08,12.78L80.43,16.20L82.41,18.70L85.43,20.27L89.05,21.63L92.22,23.62L93.96,26.63L94.10,30.37L93.46,34.18L93.31,37.58L94.48,40.54L96.78,43.43L99.05,46.57Z","M100.00,50.00L98.59,53.40L94.79,56.29L89.72,58.44L84.86,60.00L81.49,61.46L80.32,63.50L81.24,66.61L83.45,70.90L85.70,75.94L86.78,80.86L85.91,84.68L82.96,86.61L78.48,86.45L73.37,84.65L68.62,82.26L64.90,80.55L62.37,80.62L60.70,82.93L59.27,87.18L57.46,92.32L54.93,96.93L51.73,99.64L48.27,99.64L45.07,96.93L42.54,92.32L40.73,87.18L39.30,82.93L37.63,80.62L35.10,80.55L31.38,82.26L26.63,84.65L21.52,86.45L17.04,86.61L14.09,84.68L13.22,80.86L14.30,75.94L16.55,70.90L18.76,66.61L19.68,63.50L18.51,61.46L15.14,60.00L10.28,58.44L5.21,56.29L1.41,53.40L0.00,50.00L1.41,46.60L5.21,43.71L10.28,41.56L15.14,40.00L18.51,38.54L19.68,36.50L18.76,33.39L16.55,29.10L14.30,24.06L13.22,19.14L14.09,15.32L17.04,13.39L21.52,13.55L26.63,15.35L31.37,17.74L35.10,19.45L37.63,19.38L39.30,17.07L40.73,12.82L42.54,7.68L45.07,3.07L48.27,0.36L51.73,0.36L54.93,3.07L57.46,7.68L59.27,12.82L60.70,17.07L62.37,19.38L64.90,19.45L68.62,17.74L73.37,15.35L78.48,13.55L82.96,13.39L85.91,15.32L86.78,19.14L85.70,24.06L83.45,29.10L81.24,33.39L80.32,36.50L81.49,38.54L84.86,40.00L89.72,41.56L94.79,43.71L98.59,46.60Z","M100.00,50.00L99.26,53.44L97.29,56.65L94.75,59.51L92.41,62.16L90.88,64.88L90.31,67.95L90.39,71.48L90.50,75.31L89.95,79.02L88.30,82.14L85.52,84.30L81.95,85.49L78.16,86.05L74.67,86.58L71.75,87.67L69.34,89.66L67.14,92.41L64.76,95.42L61.95,97.91L58.68,99.24L55.16,99.11L51.67,97.73L48.40,95.72L45.39,93.88L42.45,92.84L39.33,92.81L35.86,93.51L32.11,94.28L28.35,94.38L25.00,93.30L22.39,90.94L20.60,87.63L19.39,84.00L18.26,80.65L16.68,77.96L14.31,75.93L11.21,74.24L7.84,72.42L4.89,70.08L3.02,67.10L2.53,63.61L3.29,59.93L4.70,56.37L5.99,53.08L6.50,50.00L5.99,46.92L4.70,43.63L3.29,40.07L2.53,36.39L3.02,32.90L4.89,29.92L7.84,27.58L11.21,25.76L14.31,24.07L16.68,22.04L18.26,19.35L19.39,16.00L20.60,12.37L22.39,9.06L25.00,6.70L28.35,5.62L32.11,5.72L35.86,6.49L39.33,7.19L42.45,7.16L45.39,6.12L48.40,4.28L51.67,2.27L55.16,0.89L58.68,0.76L61.95,2.09L64.76,4.58L67.14,7.59L69.34,10.34L71.75,12.33L74.67,13.42L78.16,13.95L81.95,14.51L85.52,15.70L88.30,17.86L89.95,20.98L90.50,24.69L90.39,28.52L90.31,32.05L90.88,35.12L92.41,37.84L94.75,40.49L97.29,43.35L99.26,46.56Z"];
    var root = document.documentElement;
    function lang() {
        try { var l = localStorage.getItem('settings_language') || root.lang || ''; if (l === 'zh-TW') return 'zh-TW'; if (/^zh/i.test(l)) return 'zh-CN'; return /^en/i.test(l) ? 'en' : 'vi'; } catch (e) { return 'vi'; }
    }
    function T(vi, en) { var l = lang(); if (l === 'vi') return vi; if (l === 'en') return en; return window.__phrase ? window.__phrase(vi, en) : en; }
    function on() { try { return localStorage.getItem(KEY) !== '0'; } catch (e) { return true; } }
    function apply() { root.classList.toggle('no-bg-morph', !on()); }
    function path(i) { return '<path d="' + P[i] + '"/>'; }
    function build() {
        if (document.getElementById('app-morph-bg')) return;
        var d = document.createElement('div');
        d.id = 'app-morph-bg'; d.setAttribute('aria-hidden', 'true');
        d.innerHTML = '<svg class="amb a" viewBox="0 0 100 100">' + path(0) + '</svg><svg class="amb b" viewBox="0 0 100 100">' + path(2) + '</svg>';
        var amb = document.querySelector('.ambient-bg');
        if (amb && amb.parentNode) amb.parentNode.insertBefore(d, amb.nextSibling); else document.body.insertBefore(d, document.body.firstChild);
    }
    function injectSetting(force) {
        var anchor = document.getElementById('wallpaper-setting');
        if (!anchor) return;
        var ex = document.getElementById('bg-morph-row');
        if (ex) { if (!force) return; ex.remove(); }
        var row = document.createElement('div');
        row.id = 'bg-morph-row';
        row.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:24px;padding:20px 0;border-bottom:1px solid var(--playlist-border);';
        row.innerHTML = '<div style="display:flex;flex-direction:column;gap:4px;"><span style="font-size:calc(16px * var(--font-scale-factor, 1));font-weight:700;">' + T('Nền hình biến đổi', 'Morphing background') + '</span>' +
            '<span style="font-size:calc(12px * var(--font-scale-factor, 1));opacity:.6;">' + T('Hình khối chuyển động nhẹ ở nền app khi chưa dùng hình nền tùy chỉnh', 'Softly moving shapes behind the app when no custom wallpaper is set') + '</span></div>' +
            '<md-switch icons id="setting-bg-morph"><span class="material-symbols-rounded" slot="on-icon">check</span><span class="material-symbols-rounded" slot="off-icon">close</span></md-switch>';
        anchor.parentNode.insertBefore(row, anchor);
        var sw = row.querySelector('#setting-bg-morph');
        sw.selected = on();
        sw.addEventListener('change', function () { try { localStorage.setItem(KEY, sw.selected ? '1' : '0'); } catch (e) { } apply(); });
    }
    function init() { build(); apply(); injectSetting(false); var n = 0, iv = setInterval(function () { injectSetting(false); if (++n > 20) clearInterval(iv); }, 1500); }
    window.addEventListener('mp-language-changed', function () { setTimeout(function () { injectSetting(true); }, 50); });
    apply();
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
