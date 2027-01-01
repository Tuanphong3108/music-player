/* Vòng tiến độ quanh ảnh bìa của mini player: chỉ đọc audio.currentTime / duration, không đụng logic phát nhạc. */
(function () {
    'use strict';
    var prg = null, audio = null, raf = 0, last = -1;
    function update() {
        raf = 0;
        if (!prg || !audio) return;
        var d = audio.duration, t = audio.currentTime, p = (isFinite(d) && d > 0 && isFinite(t)) ? Math.max(0, Math.min(100, t / d * 100)) : 0;
        p = Math.round(p * 10) / 10;
        if (p === last) return;
        last = p;
        prg.style.setProperty('--mini-prog', String(p));
    }
    function sched() { if (!raf) raf = requestAnimationFrame(update); }
    function init() {
        prg = document.getElementById('m-mini-ring-prg');
        audio = document.getElementById('audio-element');
        if (!prg || !audio) return;
        ['timeupdate', 'seeked', 'loadedmetadata', 'durationchange', 'emptied', 'ended'].forEach(function (ev) { audio.addEventListener(ev, sched); });
        sched();
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
