// Tốc độ phát + Lặp A-B (M3 Expressive: Bottom Sheet trên Mobile, Dialog trên PC)
(function () {
    'use strict';

    const SPEED_KEY = 'mp_playback_speed_v1';
    const MIN_SPEED = 0.25;
    const MAX_SPEED = 2.5;
    const STEP = 0.05;
    const PRESETS = [0.75, 1, 1.25, 1.5, 1.75, 2];

    const getLang = () => localStorage.getItem('settings_language') || document.documentElement.lang || 'vi';
    const L = (vi, en, cn, tw) => {
        const l = getLang();
        if (l === 'zh-TW') return tw;
        if (l === 'zh-CN') return cn;
        return /^en/i.test(l) ? en : vi;
    };
    const isVi = () => !/^en|^zh/i.test(getLang());
    const isAndroidUI = () => document.documentElement.classList.contains('m-ui');
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    const round2 = (v) => Math.round(v * 100) / 100;
    const fmtSpeedNum = (v, fixed2) => {
        const n = round2(clamp(Number(v) || 1, MIN_SPEED, MAX_SPEED));
        const s = fixed2 ? n.toFixed(2) : String(n);
        return isVi() ? s.replace('.', ',') : s;
    };
    const fmtSpeed = (v, fixed2) => fmtSpeedNum(v, fixed2) + (isAndroidUI() ? '' : '×');
    const fmtTime = (sec) => {
        sec = Math.max(0, Math.floor(Number(sec) || 0));
        const h = Math.floor(sec / 3600);
        const m = Math.floor((sec % 3600) / 60);
        const s = sec % 60;
        const p2 = (x) => String(x).padStart(2, '0');
        return h > 0 ? `${h}:${p2(m)}:${p2(s)}` : `${p2(m)}:${p2(s)}`;
    };
    const getAudio = () => (typeof audio !== 'undefined' && audio) ? audio : document.querySelector('audio');
    const getTrackKey = () => {
        try {
            if (typeof playlist !== 'undefined' && typeof currentIndex !== 'undefined' && playlist[currentIndex]) {
                const t = playlist[currentIndex];
                if (window.__plApi && typeof window.__plApi.key === 'function') return window.__plApi.key(t);
                return String(t.nativeLocation || t.rawName || t.name || '').toLowerCase();
            }
        } catch (e) {}
        return '';
    };

    // State
    let defaultSpeed = (() => {
        try {
            const v = parseFloat(localStorage.getItem(SPEED_KEY) || '1');
            return isFinite(v) ? clamp(round2(v), MIN_SPEED, MAX_SPEED) : 1;
        } catch (e) { return 1; }
    })();
    const trackSpeeds = new Map(); // trackKey -> speed (chỉ bài này)
    let currentSpeed = defaultSpeed;
    let onlyThisSong = false;

    let abA = null;
    let abB = null;
    let abError = '';
    let lastTrackKey = '';
    let rafId = 0;

    let root = null;
    let ui = {};

    function applyAudioSpeed(spd) {
        const a = getAudio();
        if (!a) return;
        const s = clamp(round2(Number(spd) || 1), MIN_SPEED, MAX_SPEED);
        currentSpeed = s;
        try {
            a.preservesPitch = true;
            a.mozPreservesPitch = true;
            a.webkitPreservesPitch = true;
        } catch (e) {}
        try { a.playbackRate = s; } catch (e) {}
        const btn = document.getElementById('speed-btn');
        if (btn) {
            btn.textContent = isAndroidUI()
                ? fmtSpeedNum(s, true)
                : (isVi() ? String(s).replace('.', ',') : String(s)) + 'x';
        }
        const dockBadge = document.getElementById('m-dock-speed-badge');
        if (dockBadge) {
            dockBadge.textContent = fmtSpeedNum(s, true);
        }
    }

    function setSpeed(val) {
        const s = clamp(round2(Number(val) || 1), MIN_SPEED, MAX_SPEED);
        const tk = getTrackKey();
        if (onlyThisSong && tk) {
            trackSpeeds.set(tk, s);
        } else {
            defaultSpeed = s;
            try { localStorage.setItem(SPEED_KEY, String(s)); } catch (e) {}
        }
        applyAudioSpeed(s);
        syncUI();
    }

    function clearAbLoop(silent) {
        abA = null;
        abB = null;
        abError = '';
        stopAbRaf();
        renderMarkers();
        if (!silent) syncUI();
    }

    function startAbRaf() {
        if (rafId) return;
        const tick = () => {
            rafId = 0;
            if (abA == null || abB == null) return;
            const a = getAudio();
            if (a && !a.paused && !a.ended) {
                if (a.currentTime >= abB) {
                    try { a.currentTime = abA; } catch (e) {}
                }
            }
            rafId = requestAnimationFrame(tick);
        };
        rafId = requestAnimationFrame(tick);
    }
    function stopAbRaf() {
        if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    }

    function renderMarkers() {
        const a = getAudio();
        const dur = (a && isFinite(a.duration) && a.duration > 0) ? a.duration : 0;
        const hosts = document.querySelectorAll('.seek-container, .mlp-seek');
        hosts.forEach(host => {
            let layer = host.querySelector('.ab-loop-markers');
            if (abA == null && abB == null) {
                if (layer) layer.remove();
                return;
            }
            if (!layer) {
                layer = document.createElement('div');
                layer.className = 'ab-loop-markers';
                layer.setAttribute('aria-hidden', 'true');
                host.appendChild(layer);
            }
            if (!dur) {
                layer.innerHTML = '';
                return;
            }
            let html = '';
            if (abA != null && abB != null && abB > abA) {
                const pA = clamp((abA / dur) * 100, 0, 100);
                const pB = clamp((abB / dur) * 100, 0, 100);
                html += `<div class="ab-loop-range" style="left:${pA}%;width:${Math.max(0, pB - pA)}%;"></div>`;
            }
            if (abA != null) {
                const pA = clamp((abA / dur) * 100, 0, 100);
                html += `<div class="ab-marker ab-marker-a" style="left:${pA}%;"></div>`;
            }
            if (abB != null) {
                const pB = clamp((abB / dur) * 100, 0, 100);
                html += `<div class="ab-marker ab-marker-b" style="left:${pB}%;"></div>`;
            }
            layer.innerHTML = html;
        });
    }

    function syncTrackChange() {
        const tk = getTrackKey();
        if (tk && tk !== lastTrackKey) {
            lastTrackKey = tk;
            clearAbLoop(true);
            if (trackSpeeds.has(tk)) {
                onlyThisSong = true;
                applyAudioSpeed(trackSpeeds.get(tk));
            } else {
                onlyThisSong = false;
                applyAudioSpeed(defaultSpeed);
            }
            if (root && root.classList.contains('open')) syncUI();
        }
    }

    function buildUI() {
        if (root) return;
        root = document.createElement('div');
        root.id = 'speed-ab-root';
        root.setAttribute('role', 'dialog');
        root.setAttribute('aria-modal', 'true');
        root.innerHTML =
            '<div class="sab-scrim"></div>' +
            '<div class="sab-panel">' +
            '<div class="sab-handle"></div>' +
            '<div class="sab-header">' +
            '<h3 class="sab-title" id="sab-title"></h3>' +
            '<div class="sab-val-wrap" id="sab-val-wrap">' +
            '<button type="button" class="sab-val-btn" id="sab-val-btn"><span class="material-symbols-rounded">edit</span><span id="sab-val-txt">1,00×</span></button>' +
            '<input type="number" step="0.05" min="0.25" max="2.5" class="sab-val-input" id="sab-val-input" aria-label="Speed">' +
            '</div>' +
            '</div>' +
            '<div class="sab-slider-row">' +
            '<button type="button" class="sab-step-btn" id="sab-minus" aria-label="Decrease"><span class="material-symbols-rounded">remove</span></button>' +
            '<div class="sab-slider-wrap" id="sab-slider-wrap">' +
            '<div class="sab-track-bg"><div class="sab-track-fill" id="sab-track-fill"></div><div class="sab-track-dot"></div></div>' +
            '<div class="sab-thumb-bar" id="sab-thumb-bar"></div>' +
            '<input type="range" class="sab-range-input" id="sab-range" min="' + MIN_SPEED + '" max="' + MAX_SPEED + '" step="' + STEP + '" value="1">' +
            '</div>' +
            '<button type="button" class="sab-step-btn" id="sab-plus" aria-label="Increase"><span class="material-symbols-rounded">add</span></button>' +
            '</div>' +
            '<div class="sab-section-lbl" id="sab-preset-lbl"></div>' +
            '<div class="sab-presets" id="sab-presets"></div>' +
            '<p class="sab-helper" id="sab-pitch-note"></p>' +
            '<div class="sab-toggle-card" id="sab-only-card">' +
            '<div><div class="sab-toggle-title" id="sab-only-title"></div><div class="sab-toggle-sub" id="sab-only-sub"></div></div>' +
            '<md-switch id="sab-only-switch" icons></md-switch>' +
            '</div>' +
            '<div class="sab-ab-head" id="sab-ab-title"></div>' +
            '<p class="sab-ab-desc" id="sab-ab-desc"></p>' +
            '<div class="sab-ab-group">' +
            '<button type="button" class="sab-ab-btn" id="sab-set-a"></button>' +
            '<button type="button" class="sab-ab-btn" id="sab-set-b"></button>' +
            '<button type="button" class="sab-ab-btn" id="sab-clear-ab"></button>' +
            '</div>' +
            '<button type="button" class="sab-done-btn" id="sab-done"></button>' +
            '</div>';
        document.body.appendChild(root);

        const $ = (id) => root.querySelector('#' + id);
        ui = {
            scrim: root.querySelector('.sab-scrim'),
            panel: root.querySelector('.sab-panel'),
            handle: root.querySelector('.sab-handle'),
            title: $('sab-title'),
            valWrap: $('sab-val-wrap'),
            valBtn: $('sab-val-btn'),
            valTxt: $('sab-val-txt'),
            valInput: $('sab-val-input'),
            minus: $('sab-minus'),
            plus: $('sab-plus'),
            sliderWrap: $('sab-slider-wrap'),
            trackFill: $('sab-track-fill'),
            thumbBar: $('sab-thumb-bar'),
            range: $('sab-range'),
            presetLbl: $('sab-preset-lbl'),
            presets: $('sab-presets'),
            pitchNote: $('sab-pitch-note'),
            onlyCard: $('sab-only-card'),
            onlySwitch: $('sab-only-switch'),
            onlyTitle: $('sab-only-title'),
            onlySub: $('sab-only-sub'),
            abTitle: $('sab-ab-title'),
            abDesc: $('sab-ab-desc'),
            setA: $('sab-set-a'),
            setB: $('sab-set-b'),
            clearAB: $('sab-clear-ab'),
            done: $('sab-done')
        };

        // Build preset chips
        PRESETS.forEach(p => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'sab-chip';
            b.dataset.speed = String(p);
            b.textContent = fmtSpeed(p, false);
            b.onclick = () => setSpeed(p);
            ui.presets.appendChild(b);
        });

        ui.scrim.onclick = close;
        ui.done.onclick = close;
        ui.minus.onclick = () => setSpeed(currentSpeed - STEP);
        ui.plus.onclick = () => setSpeed(currentSpeed + STEP);

        ui.range.addEventListener('pointerdown', () => ui.sliderWrap.classList.add('dragging'));
        const endDrag = () => ui.sliderWrap.classList.remove('dragging');
        ui.range.addEventListener('pointerup', endDrag);
        ui.range.addEventListener('pointercancel', endDrag);
        ui.range.addEventListener('input', () => setSpeed(parseFloat(ui.range.value)));

        // Inline manual speed edit
        ui.valBtn.onclick = () => {
            ui.valWrap.classList.add('editing');
            ui.valInput.value = currentSpeed.toFixed(2);
            setTimeout(() => { ui.valInput.focus(); ui.valInput.select(); }, 20);
        };
        const commitManual = () => {
            if (!ui.valWrap.classList.contains('editing')) return;
            ui.valWrap.classList.remove('editing');
            const raw = String(ui.valInput.value || '').replace(',', '.');
            const v = parseFloat(raw);
            if (isFinite(v)) setSpeed(v);
        };
        ui.valInput.addEventListener('blur', commitManual);
        ui.valInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') { e.preventDefault(); commitManual(); }
            if (e.key === 'Escape') { e.stopPropagation(); ui.valWrap.classList.remove('editing'); }
        });

        // Only this song toggle (<md-switch> của app)
        const applyOnlyToggle = (nextVal) => {
            const tk = getTrackKey();
            onlyThisSong = !!nextVal;
            if (onlyThisSong && tk) {
                trackSpeeds.set(tk, currentSpeed);
            } else if (!onlyThisSong && tk) {
                trackSpeeds.delete(tk);
                applyAudioSpeed(defaultSpeed);
            }
            syncUI();
        };
        if (ui.onlySwitch) {
            ui.onlySwitch.addEventListener('change', () => applyOnlyToggle(!!ui.onlySwitch.selected));
        }
        ui.onlyCard.onclick = (e) => {
            if (e.target && e.target.closest && e.target.closest('md-switch')) return;
            applyOnlyToggle(!onlyThisSong);
        };

        // A-B Repeat actions
        ui.setA.onclick = () => {
            const a = getAudio();
            if (!a || !isFinite(a.duration) || a.duration <= 0) return;
            const cur = a.currentTime;
            abA = cur;
            abError = '';
            if (abB != null && abB < abA + 0.5) abB = null;
            if (abA != null && abB != null) startAbRaf(); else stopAbRaf();
            renderMarkers();
            syncUI();
        };
        ui.setB.onclick = () => {
            const a = getAudio();
            if (!a || abA == null) return;
            const cur = a.currentTime;
            if (cur < abA + 0.5) {
                abError = L(
                    'B phải sau A ít nhất nửa giây.',
                    'B must be at least half a second after A.',
                    'B 点必须至少在 A 点之后半秒。',
                    'B 點必須至少在 A 點之後半秒。'
                );
                syncUI();
                return;
            }
            abError = '';
            abB = cur;
            startAbRaf();
            renderMarkers();
            syncUI();
        };
        ui.clearAB.onclick = () => clearAbLoop(false);

        // Swipe down handle on mobile
        let y0 = null;
        ui.handle.addEventListener('pointerdown', (e) => {
            y0 = e.clientY;
            try { ui.handle.setPointerCapture(e.pointerId); } catch (er) {}
        });
        ui.handle.addEventListener('pointermove', (e) => {
            if (y0 == null) return;
            const dy = Math.max(0, e.clientY - y0);
            ui.panel.style.transition = 'none';
            ui.panel.style.transform = `translateY(${dy}px)`;
        });
        const endSwipe = (e) => {
            if (y0 == null) return;
            const dy = Math.max(0, e.clientY - y0);
            y0 = null;
            ui.panel.style.transition = '';
            ui.panel.style.transform = '';
            if (dy > 80) close();
        };
        ui.handle.addEventListener('pointerup', endSwipe);
        ui.handle.addEventListener('pointercancel', endSwipe);

        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && root && root.classList.contains('open')) close();
        });
    }

    function syncUI() {
        if (!root) return;
        ui.title.textContent = L('Tốc độ phát', 'Playback speed', '播放速度', '播放速度');
        ui.valTxt.textContent = fmtSpeed(currentSpeed, true);
        ui.range.value = String(currentSpeed);
        const pct = clamp(((currentSpeed - MIN_SPEED) / (MAX_SPEED - MIN_SPEED)) * 100, 0, 100);
        ui.trackFill.style.width = `${pct}%`;
        ui.thumbBar.style.left = `${pct}%`;

        ui.presetLbl.textContent = L('Tốc độ cài đặt sẵn', 'Preset speeds', '预设速度', '預設速度');
        ui.presets.querySelectorAll('.sab-chip').forEach(b => {
            const p = parseFloat(b.dataset.speed);
            b.textContent = fmtSpeed(p, false);
            b.classList.toggle('active', Math.abs(p - currentSpeed) < 0.005);
        });

        ui.pitchNote.textContent = L(
            'Giữ nguyên cao độ cho tất cả bài hát.',
            'Pitch is preserved for all songs.',
            '所有歌曲均保持原音高。',
            '所有歌曲均保持原音高。'
        );
        ui.onlyTitle.textContent = L('Chỉ bài này', 'This song only', '仅当前歌曲', '僅目前歌曲');
        ui.onlySub.textContent = L(
            'Các bài khác phát ở tốc độ thường ngày của bạn.',
            'Other songs play at your usual speed.',
            '其他歌曲按您的默认速度播放。',
            '其他歌曲依您的預設速度播放。'
        );
        ui.onlyCard.classList.toggle('on', onlyThisSong);
        if (ui.onlySwitch) ui.onlySwitch.selected = !!onlyThisSong;

        ui.abTitle.textContent = L('Lặp A-B', 'A-B Repeat', 'A-B 复读', 'A-B 重複');
        ui.setA.textContent = L('Đặt A', 'Set A', '设为 A', '設為 A');
        ui.setB.textContent = L('Đặt B', 'Set B', '设为 B', '設為 B');
        ui.clearAB.textContent = L('Xóa', 'Clear', '清除', '清除');
        ui.done.textContent = L('Xong', 'Done', '完成', '完成');

        const hasA = abA != null;
        const hasB = abB != null;
        ui.setA.classList.toggle('active', hasA);
        ui.setB.classList.toggle('active', hasB);
        ui.setB.disabled = !hasA;
        ui.clearAB.disabled = !hasA && !hasB;

        if (abError) {
            ui.abDesc.textContent = abError;
            ui.abDesc.classList.add('error');
        } else if (hasA && hasB) {
            ui.abDesc.classList.remove('error');
            ui.abDesc.textContent = L(
                `Đang lặp từ ${fmtTime(abA)} đến ${fmtTime(abB)}`,
                `Looping from ${fmtTime(abA)} to ${fmtTime(abB)}`,
                `正在循环 ${fmtTime(abA)} 至 ${fmtTime(abB)}`,
                `正在循環 ${fmtTime(abA)} 至 ${fmtTime(abB)}`
            );
        } else if (hasA) {
            ui.abDesc.classList.remove('error');
            ui.abDesc.textContent = L(
                `Đã đặt A tại ${fmtTime(abA)}. Giờ hãy đặt B.`,
                `A set at ${fmtTime(abA)}. Now set B.`,
                `已在 ${fmtTime(abA)} 设置 A。请设置 B。`,
                `已在 ${fmtTime(abA)} 設定 A。請設定 B。`
            );
        } else {
            ui.abDesc.classList.remove('error');
            ui.abDesc.textContent = L(
                'Đặt A ở nơi đoạn bắt đầu, rồi B ở nơi đoạn kết thúc. Đoạn sẽ lặp lại cho đến khi bạn xóa hoặc đổi bài.',
                'Set A where the section starts, then B where it ends. It repeats until cleared or you change songs.',
                '在片段开始处设 A，结束处设 B。片段将循环播放直到清除或切歌。',
                '在片段開始處設 A，結束處設 B。片段將循環播放直到清除或切歌。'
            );
        }
    }

    function open() {
        buildUI();
        syncTrackChange();
        syncUI();
        root.classList.add('open');
    }

    function close() {
        if (!root) return;
        ui.valWrap.classList.remove('editing');
        root.classList.remove('open');
    }

    // Public hooks
    window.__openSpeedSheet = open;
    window.__closeSpeedSheet = close;
    window.__getPlaybackSpeedLabel = () => fmtSpeedNum(currentSpeed, true);
    window.__clearAbLoop = () => clearAbLoop(false);
    window.__getAbLoopState = () => ({ a: abA, b: abB });

    function init() {
        const legacyDd = document.getElementById('speed-dropdown');
        if (legacyDd) legacyDd.classList.add('sab-disabled');

        // Intercept PC & Mobile speed button click in capture phase
        document.addEventListener('click', (e) => {
            const btn = e.target && e.target.closest && e.target.closest('#speed-btn');
            if (!btn) return;
            e.preventDefault();
            e.stopPropagation();
            if (legacyDd) legacyDd.classList.remove('show', 'open');
            open();
        }, true);

        const a = getAudio();
        if (a) {
            a.addEventListener('loadedmetadata', () => {
                syncTrackChange();
                applyAudioSpeed(currentSpeed);
                renderMarkers();
            });
            a.addEventListener('play', () => {
                applyAudioSpeed(currentSpeed);
                if (abA != null && abB != null) startAbRaf();
            });
            a.addEventListener('pause', stopAbRaf);
            a.addEventListener('timeupdate', () => {
                if (abA != null && abB != null && a.currentTime >= abB) {
                    try { a.currentTime = abA; } catch (e) {}
                }
            });
            a.addEventListener('emptied', () => clearAbLoop(false));
        }

        // Apply saved default speed immediately
        applyAudioSpeed(defaultSpeed);
        setInterval(syncTrackChange, 1200);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
