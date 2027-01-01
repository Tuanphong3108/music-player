/* Vòng tiến độ quanh ảnh bìa của mini player: chỉ đọc audio.currentTime / duration, không đụng logic phát nhạc. */
(function () {
    'use strict';
    var prgs = [], audio = null, raf = 0, last = -1;
    function update() {
        raf = 0;
        if (!prgs.length || !audio) return;
        var d = audio.duration, t = audio.currentTime, p = (isFinite(d) && d > 0 && isFinite(t)) ? Math.max(0, Math.min(100, t / d * 100)) : 0;
        p = Math.round(p * 10) / 10;
        if (p === last) return;
        last = p;
        prgs.forEach(function (e) { e.style.setProperty('--mini-prog', String(p)); });
    }
    function sched() { if (!raf) raf = requestAnimationFrame(update); }
    function init() {
        prgs = Array.prototype.slice.call(document.querySelectorAll('.m-mini-ring .prg'));
        audio = document.getElementById('audio-element');
        if (!prgs.length || !audio) return;
        ['timeupdate', 'seeked', 'loadedmetadata', 'durationchange', 'emptied', 'ended'].forEach(function (ev) { audio.addEventListener(ev, sched); });
        sched();
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
