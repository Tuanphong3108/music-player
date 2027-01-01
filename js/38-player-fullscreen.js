/* Player Redesign & Immersive Fullscreen Visualizer (5 modes + 5s auto-hide) */
(function () {
    'use strict';

    const MODE_KEY = 'mp_fs_viz_mode';
    const IDLE_MS = 5000;
    const MODES = [
        { id: 'aurora', icon: 'auto_awesome', vi: 'Cực quang', en: 'Aurora' },
        { id: 'particles', icon: 'grain', vi: 'Hạt', en: 'Particles' },
        { id: 'shapes', icon: 'hexagon', vi: 'Hình khối', en: 'Shapes' },
        { id: 'bars', icon: 'equalizer', vi: 'Cột', en: 'Bars' },
        { id: 'wave', icon: 'graphic_eq', vi: 'Sóng', en: 'Wave' }
    ];

    function isEn() {
        try {
            const lang = document.documentElement.lang || localStorage.getItem('mp_lang') || 'vi';
            return String(lang).toLowerCase().startsWith('en');
        } catch (e) {
            return false;
        }
    }

    function modeLabel(m) {
        return isEn() ? m.en : m.vi;
    }

    function label(vi, en) {
        return isEn() ? en : vi;
    }

    function init() {
        // 1. Replace top-right 3-dot icon with rotating Settings gear icon
        const mMoreBtn = document.getElementById('m-more-btn');
        if (mMoreBtn) {
            const ico = mMoreBtn.querySelector('.material-symbols-rounded');
            if (ico) ico.textContent = 'settings';
            mMoreBtn.title = label('Cài đặt & khác', 'Settings & more');
            mMoreBtn.addEventListener('click', () => {
                setTimeout(() => {
                    mMoreBtn.classList.toggle('m-gear-open', document.body.classList.contains('m-more-open'));
                }, 0);
            });
            const obs = new MutationObserver(() => {
                mMoreBtn.classList.toggle('m-gear-open', document.body.classList.contains('m-more-open'));
            });
            obs.observe(document.body, { attributes: true, attributeFilter: ['class'] });
        }

        // 2. Add Bookmark button to expanded mobile player top bar (next to output device pill)
        const topActions = document.getElementById('top-actions');
        if (topActions && !document.getElementById('m-player-bookmark-btn')) {
            const bmBtn = document.createElement('button');
            bmBtn.type = 'button';
            bmBtn.id = 'm-player-bookmark-btn';
            bmBtn.className = 'btn-m3 m-only';
            bmBtn.title = label('Đánh dấu', 'Bookmarks');
            bmBtn.innerHTML = '<span class="material-symbols-rounded" style="font-variation-settings:\'FILL\' 1">bookmark</span>';
            bmBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                if (typeof window.__openBookmarks === 'function') {
                    window.__openBookmarks();
                }
            });
            if (mMoreBtn && mMoreBtn.parentNode === topActions) {
                topActions.insertBefore(bmBtn, mMoreBtn);
            } else {
                topActions.appendChild(bmBtn);
            }
        }

        // 3. Audio quality pill between current-time and duration
        const timeLabels = document.querySelector('.player-shell .time-labels');
        let qualityPill = document.getElementById('m-audio-quality-pill');
        if (timeLabels && !qualityPill) {
            qualityPill = document.createElement('span');
            qualityPill.id = 'm-audio-quality-pill';
            const durEl = document.getElementById('duration');
            if (durEl && durEl.parentNode === timeLabels) {
                timeLabels.insertBefore(qualityPill, durEl);
            } else {
                timeLabels.appendChild(qualityPill);
            }
        }

        function updateQualityPill() {
            if (!qualityPill) return;
            try {
                const track = (typeof window.playlist !== 'undefined' && typeof window.currentIndex === 'number')
                    ? window.playlist[window.currentIndex]
                    : null;
                const audioEl = document.getElementById('audio-element');
                const parts = [];
                if (track && track.name) {
                    const m = String(track.name).match(/\.([a-z0-9]{2,5})$/i);
                    if (m) parts.push(m[1].toUpperCase());
                }
                if (track && track.bitrate) {
                    parts.push(Math.round(track.bitrate) + ' kbps');
                } else if (track && track.size && audioEl && audioEl.duration > 1 && isFinite(audioEl.duration)) {
                    const kbps = Math.round((track.size * 8) / audioEl.duration / 1000);
                    if (kbps > 16 && kbps < 5000) parts.push(kbps + ' kbps');
                }
                if (track && track.sampleRate) {
                    parts.push((track.sampleRate / 1000).toFixed(1).replace(/\.0$/, '') + ' kHz');
                }
                if (parts.length) {
                    qualityPill.textContent = parts.join(' · ');
                    qualityPill.classList.add('has-quality');
                } else {
                    qualityPill.textContent = '';
                    qualityPill.classList.remove('has-quality');
                }
            } catch (e) {}
        }

        // 4. Add Queue & "..." buttons to bottom dock (.controls-group)
        const controlsGroup = document.querySelector('.player-shell .controls-group');
        if (controlsGroup && !document.getElementById('m-dock-more-btn')) {
            const qBtn = document.createElement('button');
            qBtn.type = 'button';
            qBtn.id = 'm-dock-queue-btn';
            qBtn.className = 'btn-m3 m-only';
            qBtn.title = label('Hàng đợi', 'Queue');
            qBtn.innerHTML = '<span class="material-symbols-rounded" style="font-size:20px;">queue_music</span>';
            qBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                const plBtn = document.getElementById('m-playlist-btn');
                if (plBtn) plBtn.click();
            });
            controlsGroup.appendChild(qBtn);

            const moreBtn = document.createElement('button');
            moreBtn.type = 'button';
            moreBtn.id = 'm-dock-more-btn';
            moreBtn.className = 'btn-m3 m-only';
            moreBtn.title = label('Tùy chọn khác', 'More options');
            moreBtn.innerHTML = '<span class="material-symbols-rounded" style="font-size:22px;">more_horiz</span>';
            moreBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                toggleDockMenu();
            });
            controlsGroup.appendChild(moreBtn);
        }

        // 5. Build floating popup menu for bottom "..." button
        const backdrop = document.createElement('div');
        backdrop.id = 'm-dock-menu-backdrop';
        backdrop.addEventListener('click', closeDockMenu);

        const menu = document.createElement('div');
        menu.id = 'm-dock-menu';
        menu.innerHTML = [
            '<button type="button" class="m-dock-menu-item" data-act="sleep">',
            '  <span class="material-symbols-rounded">timer</span>',
            '  <span>' + label('Hẹn giờ ngủ', 'Sleep timer') + '</span>',
            '  <span class="m-dock-item-sub" id="m-dock-sleep-badge"></span>',
            '</button>',
            '<div class="m-dock-sleep-sub" id="m-dock-sleep-sub">',
            '  <button type="button" class="m-dock-sleep-chip" data-sleep="off">' + label('Tắt', 'Off') + '</button>',
            '  <button type="button" class="m-dock-sleep-chip" data-sleep="15">15p</button>',
            '  <button type="button" class="m-dock-sleep-chip" data-sleep="30">30p</button>',
            '  <button type="button" class="m-dock-sleep-chip" data-sleep="45">45p</button>',
            '  <button type="button" class="m-dock-sleep-chip" data-sleep="60">1h</button>',
            '  <button type="button" class="m-dock-sleep-chip" data-sleep="120">2h</button>',
            '  <button type="button" class="m-dock-sleep-chip" data-sleep="custom">' + label('Tùy chỉnh', 'Custom') + '</button>',
            '</div>',
            '<button type="button" class="m-dock-menu-item" data-act="share">',
            '  <span class="material-symbols-rounded">share</span>',
            '  <span>' + label('Chia sẻ', 'Share') + '</span>',
            '</button>',
            '<button type="button" class="m-dock-menu-item" data-act="eq">',
            '  <span class="material-symbols-rounded">graphic_eq</span>',
            '  <span>' + label('Bộ cân bằng', 'Equalizer') + '</span>',
            '</button>',
            '<button type="button" class="m-dock-menu-item" data-act="fullscreen">',
            '  <span class="material-symbols-rounded">fullscreen</span>',
            '  <span>' + label('Toàn màn hình', 'Fullscreen') + '</span>',
            '</button>',
            '<button type="button" class="m-dock-menu-item" data-act="playlist">',
            '  <span class="material-symbols-rounded">playlist_add</span>',
            '  <span>' + label('Thêm vào danh sách phát', 'Add to playlist') + '</span>',
            '</button>'
        ].join('\n');

        document.body.appendChild(backdrop);
        document.body.appendChild(menu);

        function openDockMenu() {
            const badge = document.getElementById('sleep-badge');
            const outBadge = document.getElementById('m-dock-sleep-badge');
            if (outBadge) outBadge.textContent = badge ? (badge.textContent || '') : '';
            backdrop.classList.add('open');
            menu.classList.add('open');
        }

        function closeDockMenu() {
            backdrop.classList.remove('open');
            menu.classList.remove('open');
            const sub = document.getElementById('m-dock-sleep-sub');
            if (sub) sub.classList.remove('open');
        }

        function toggleDockMenu() {
            if (menu.classList.contains('open')) closeDockMenu();
            else openDockMenu();
        }

        menu.addEventListener('click', (e) => {
            const chip = e.target.closest('.m-dock-sleep-chip');
            if (chip) {
                const val = chip.getAttribute('data-sleep');
                const target = document.querySelector('#sleep-menu md-menu-item[data-sleep="' + val + '"]');
                if (target) target.click();
                closeDockMenu();
                return;
            }
            const item = e.target.closest('.m-dock-menu-item');
            if (!item) return;
            const act = item.getAttribute('data-act');
            if (act === 'sleep') {
                const sub = document.getElementById('m-dock-sleep-sub');
                if (sub) sub.classList.toggle('open');
                return;
            }
            closeDockMenu();
            if (act === 'share') {
                const shareBtn = document.getElementById('share-btn');
                if (shareBtn) shareBtn.click();
            } else if (act === 'eq') {
                if (typeof window.__openSettingsTab === 'function') {
                    window.__openSettingsTab('mixer');
                }
            } else if (act === 'fullscreen') {
                openFullscreenViz();
            } else if (act === 'playlist') {
                const ssPl = document.getElementById('ss-playlist');
                if (ssPl) {
                    ssPl.click();
                } else if (typeof window.__openCurrentSongPlaylists === 'function') {
                    window.__openCurrentSongPlaylists();
                } else {
                    const plBtn = document.getElementById('m-playlist-btn');
                    if (plBtn) plBtn.click();
                }
            }
        });

        // 6. Build Immersive Fullscreen Visualizer Overlay
        const fs = document.createElement('div');
        fs.id = 'm-fs-overlay';
        fs.innerHTML = [
            '<canvas id="m-fs-canvas"></canvas>',
            '<div class="m-fs-top">',
            '  <button type="button" class="m-fs-back-btn" id="m-fs-back-btn" aria-label="Back">',
            '    <span class="material-symbols-rounded">arrow_back</span>',
            '  </button>',
            '  <div class="m-fs-mode-wrap">',
            '    <button type="button" class="m-fs-mode-pill" id="m-fs-mode-pill">',
            '      <span class="material-symbols-rounded">auto_awesome</span>',
            '      <span id="m-fs-mode-label"></span>',
            '    </button>',
            '    <div class="m-fs-mode-menu" id="m-fs-mode-menu">',
            MODES.map(m =>
                '<button type="button" class="m-fs-mode-opt" data-mode="' + m.id + '">' +
                '<span class="material-symbols-rounded">' + m.icon + '</span>' +
                '<span>' + modeLabel(m) + '</span></button>'
            ).join(''),
            '    </div>',
            '  </div>',
            '</div>',
            '<div class="m-fs-center">',
            '  <div class="m-fs-art-wrap" id="m-fs-art-wrap">',
            '    <img id="m-fs-art-img" src="" alt="cover">',
            '    <div class="m-fs-art-ph"><span class="material-symbols-rounded">music_note</span></div>',
            '  </div>',
            '  <div id="m-fs-lyric"></div>',
            '</div>',
            '<div class="m-fs-card">',
            '  <h2 id="m-fs-title">Studio Standby</h2>',
            '  <p id="m-fs-artist">—</p>',
            '  <div class="m-fs-controls">',
            '    <button type="button" class="m-fs-ctl-btn" id="m-fs-prev"><span class="material-symbols-rounded">skip_previous</span></button>',
            '    <button type="button" class="m-fs-ctl-btn m-fs-ctl-play" id="m-fs-play"><span class="material-symbols-rounded">play_arrow</span></button>',
            '    <button type="button" class="m-fs-ctl-btn" id="m-fs-next"><span class="material-symbols-rounded">skip_next</span></button>',
            '  </div>',
            '</div>'
        ].join('\n');
        document.body.appendChild(fs);

        const canvas = document.getElementById('m-fs-canvas');
        const ctx = canvas.getContext('2d');
        const backBtn = document.getElementById('m-fs-back-btn');
        const modePill = document.getElementById('m-fs-mode-pill');
        const modeLabelEl = document.getElementById('m-fs-mode-label');
        const modeMenu = document.getElementById('m-fs-mode-menu');
        const artWrap = document.getElementById('m-fs-art-wrap');
        const artImg = document.getElementById('m-fs-art-img');
        const fsTitleEl = document.getElementById('m-fs-title');
        const fsArtistEl = document.getElementById('m-fs-artist');
        const fsLyricEl = document.getElementById('m-fs-lyric');
        const fsPrev = document.getElementById('m-fs-prev');
        const fsPlay = document.getElementById('m-fs-play');
        const fsNext = document.getElementById('m-fs-next');

        let currentMode = localStorage.getItem(MODE_KEY) || 'aurora';
        if (!MODES.some(m => m.id === currentMode)) currentMode = 'aurora';
        let rafId = null;
        let idleTimer = null;
        let wakeLock = null;
        let timePhase = 0;
        let fftData = new Uint8Array(64);
        let smoothBins = new Float32Array(32);

        const particles = Array.from({ length: 48 }, () => ({
            x: Math.random(),
            y: Math.random(),
            r: 2 + Math.random() * 6,
            vx: (Math.random() - 0.5) * 0.0008,
            vy: -(0.0004 + Math.random() * 0.0012),
            a: 0.25 + Math.random() * 0.55
        }));

        function updateModeUI() {
            const m = MODES.find(x => x.id === currentMode) || MODES[0];
            modeLabelEl.textContent = modeLabel(m);
            modeMenu.querySelectorAll('.m-fs-mode-opt').forEach(btn => {
                btn.classList.toggle('active', btn.getAttribute('data-mode') === currentMode);
            });
        }
        updateModeUI();

        function resetIdle() {
            fs.classList.remove('m-fs-idle');
            clearTimeout(idleTimer);
            if (fs.classList.contains('open')) {
                idleTimer = setTimeout(() => {
                    modeMenu.classList.remove('open');
                    fs.classList.add('m-fs-idle');
                }, IDLE_MS);
            }
        }

        function syncFsInfo() {
            const srcArt = document.getElementById('art-img');
            if (srcArt && srcArt.src && !srcArt.classList.contains('hidden')) {
                artImg.src = srcArt.src;
                artWrap.classList.add('has-img');
            } else {
                artWrap.classList.remove('has-img');
            }
            const t = document.getElementById('track-name');
            const a = document.getElementById('track-artist');
            if (t) fsTitleEl.textContent = t.textContent || '';
            if (a) fsArtistEl.textContent = a.textContent || '';

            const playBtn = document.getElementById('play-btn');
            const playIcon = playBtn ? playBtn.querySelector('.material-symbols-rounded') : null;
            const fsPlayIcon = fsPlay.querySelector('.material-symbols-rounded');
            if (playIcon && fsPlayIcon) {
                fsPlayIcon.textContent = playIcon.textContent.trim() === 'pause' ? 'pause' : 'play_arrow';
            }

            // Fullscreen lyric line gated by #setting-fs-lyric
            const fsLyricSwitch = document.getElementById('setting-fs-lyric');
            const showLyric = fsLyricSwitch ? !!fsLyricSwitch.selected : false;
            if (showLyric) {
                const activeLine = document.querySelector('#lyric-overlay .lyric-line.active')
                    || document.getElementById('fs-lyric')
                    || document.getElementById('top-active-lyric');
                fsLyricEl.textContent = activeLine ? (activeLine.textContent || '').trim() : '';
                fsLyricEl.classList.add('enabled');
            } else {
                fsLyricEl.classList.remove('enabled');
                fsLyricEl.textContent = '';
            }
        }

        async function acquireWakeLock() {
            const sw = document.getElementById('setting-wake-lock');
            if (!sw || !sw.selected || !('wakeLock' in navigator)) return;
            try {
                wakeLock = await navigator.wakeLock.request('screen');
                wakeLock.addEventListener('release', () => { wakeLock = null; });
            } catch (e) {}
        }

        async function releaseWakeLock() {
            if (wakeLock) {
                try { await wakeLock.release(); } catch (e) {}
                wakeLock = null;
            }
        }

        function resizeCanvas() {
            const dpr = Math.min(window.devicePixelRatio || 1, 2);
            const w = window.innerWidth;
            const h = window.innerHeight;
            canvas.width = Math.round(w * dpr);
            canvas.height = Math.round(h * dpr);
            canvas.style.width = w + 'px';
            canvas.style.height = h + 'px';
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        }

        function sampleFft() {
            let got = false;
            if (typeof window.__nativeFft === 'function') {
                try {
                    const ok = window.__nativeFft(fftData);
                    if (ok !== false) got = true;
                } catch (e) {}
            }
            if (!got && window.analyser && typeof window.analyser.getByteFrequencyData === 'function') {
                try {
                    if (window.analyser.frequencyBinCount && fftData.length !== window.analyser.frequencyBinCount) {
                        fftData = new Uint8Array(Math.min(128, window.analyser.frequencyBinCount));
                    }
                    window.analyser.getByteFrequencyData(fftData);
                    got = true;
                } catch (e) {}
            }
            let sum = 0;
            const n = smoothBins.length;
            const audioEl = document.getElementById('audio-element');
            const isPlaying = audioEl && !audioEl.paused;
            for (let i = 0; i < n; i++) {
                const idx = Math.floor((i / n) * fftData.length);
                let target = got ? (fftData[idx] / 255) : 0;
                if (target < 0.02 && isPlaying) {
                    target = 0.08 + 0.14 * Math.abs(Math.sin(timePhase * 1.9 + i * 0.45));
                } else if (!isPlaying) {
                    target *= 0.25;
                }
                smoothBins[i] += (target - smoothBins[i]) * 0.22;
                sum += smoothBins[i];
            }
            return sum / n;
        }

        function getAccentRGB() {
            const c = getComputedStyle(document.documentElement).getPropertyValue('--md-sys-color-primary').trim();
            if (c && c.startsWith('#') && c.length === 7) {
                return [
                    parseInt(c.slice(1, 3), 16),
                    parseInt(c.slice(3, 5), 16),
                    parseInt(c.slice(5, 7), 16)
                ];
            }
            return [210, 214, 224];
        }

        function renderFrame() {
            if (!fs.classList.contains('open')) return;
            timePhase += 0.016;
            const w = window.innerWidth;
            const h = window.innerHeight;
            const cx = w / 2;
            const cy = h * 0.48;
            const energy = sampleFft();
            const bass = (smoothBins[0] + smoothBins[1] + smoothBins[2] + smoothBins[3]) / 4;
            const [r, g, b] = getAccentRGB();

            ctx.fillStyle = '#121214';
            ctx.fillRect(0, 0, w, h);

            if (currentMode === 'aurora') {
                // Soft radial aurora rays rotating slowly
                const rayCount = 8;
                ctx.save();
                ctx.translate(cx, cy);
                for (let i = 0; i < rayCount; i++) {
                    const angle = (i / rayCount) * Math.PI * 2 + timePhase * 0.18;
                    const len = Math.max(w, h) * (0.55 + bass * 0.25);
                    ctx.save();
                    ctx.rotate(angle);
                    const grad = ctx.createRadialGradient(0, 0, 24, 0, 0, len);
                    grad.addColorStop(0, `rgba(${r},${g},${b},${0.16 + energy * 0.18})`);
                    grad.addColorStop(0.45, `rgba(${r},${g},${b},${0.06 + bass * 0.08})`);
                    grad.addColorStop(1, 'rgba(18,18,20,0)');
                    ctx.fillStyle = grad;
                    ctx.beginPath();
                    ctx.moveTo(0, 0);
                    ctx.lineTo(-len * 0.24, len);
                    ctx.lineTo(len * 0.24, len);
                    ctx.closePath();
                    ctx.fill();
                    ctx.restore();
                }
                ctx.restore();
            } else if (currentMode === 'particles') {
                const glow = ctx.createRadialGradient(cx, cy, 40, cx, cy, Math.min(w, h) * 0.45);
                glow.addColorStop(0, `rgba(${r},${g},${b},${0.18 + bass * 0.16})`);
                glow.addColorStop(1, 'rgba(18,18,20,0)');
                ctx.fillStyle = glow;
                ctx.fillRect(0, 0, w, h);

                for (const p of particles) {
                    const boost = 1 + bass * 1.4;
                    p.x += p.vx * boost;
                    p.y += p.vy * boost;
                    if (p.y < -0.05) { p.y = 1.05; p.x = Math.random(); }
                    if (p.x < -0.05) p.x = 1.05;
                    if (p.x > 1.05) p.x = -0.05;
                    ctx.fillStyle = `rgba(${r},${g},${b},${Math.min(0.9, p.a * (0.65 + energy))})`;
                    ctx.beginPath();
                    ctx.arc(p.x * w, p.y * h, p.r * (0.9 + energy * 0.6), 0, Math.PI * 2);
                    ctx.fill();
                }
            } else if (currentMode === 'shapes') {
                // Layered morphing organic harmonic polygons behind the circular cover
                const baseR = Math.min(w, h) * 0.24;
                const layers = [
                    { mul: 1.55, alpha: 0.18, speed: 0.45, lobes: 11, amp: 0.13 },
                    { mul: 1.34, alpha: 0.26, speed: -0.35, lobes: 9, amp: 0.11 },
                    { mul: 1.15, alpha: 0.34, speed: 0.28, lobes: 7, amp: 0.08 }
                ];
                for (let l = 0; l < layers.length; l++) {
                    const cfg = layers[l];
                    ctx.fillStyle = `rgba(${r},${g},${b},${cfg.alpha})`;
                    ctx.beginPath();
                    const steps = 120;
                    for (let i = 0; i <= steps; i++) {
                        const a = (i / steps) * Math.PI * 2;
                        const bin = smoothBins[i % smoothBins.length];
                        const wave = Math.sin(a * cfg.lobes + timePhase * cfg.speed) * (cfg.amp + bass * 0.12 + bin * 0.08);
                        const rad = baseR * (cfg.mul + wave);
                        const px = cx + Math.cos(a) * rad;
                        const py = cy + Math.sin(a) * rad;
                        if (i === 0) ctx.moveTo(px, py);
                        else ctx.lineTo(px, py);
                    }
                    ctx.closePath();
                    ctx.fill();
                }
            } else if (currentMode === 'bars') {
                // Vertical rounded frequency bars anchored at bottom
                const count = 28;
                const pad = 20;
                const avail = w - pad * 2;
                const step = avail / count;
                const barW = Math.max(4, step * 0.56);
                const maxH = h * 0.38;
                const baseY = h - 22;
                ctx.fillStyle = `rgba(${r},${g},${b},0.88)`;
                for (let i = 0; i < count; i++) {
                    const binIdx = Math.floor((i / count) * smoothBins.length);
                    const v = smoothBins[binIdx];
                    const bh = Math.max(barW, v * maxH);
                    const bx = pad + i * step + (step - barW) / 2;
                    const by = baseY - bh;
                    ctx.beginPath();
                    const rad = barW / 2;
                    ctx.roundRect(bx, by, barW, bh, rad);
                    ctx.fill();
                }
            } else if (currentMode === 'wave') {
                // Mirrored horizontal waveform ribbon behind cover
                const amp = h * (0.08 + energy * 0.18);
                const grad = ctx.createLinearGradient(0, cy - amp, 0, cy + amp);
                grad.addColorStop(0, `rgba(${r},${g},${b},0.82)`);
                grad.addColorStop(0.5, `rgba(${r},${g},${b},0.36)`);
                grad.addColorStop(1, `rgba(${r},${g},${b},0.82)`);
                ctx.fillStyle = grad;
                ctx.beginPath();
                const pts = 64;
                for (let i = 0; i <= pts; i++) {
                    const t = i / pts;
                    const x = t * w;
                    const env = Math.sin(t * Math.PI);
                    const bIdx = Math.floor(Math.abs(t - 0.5) * 2 * (smoothBins.length - 1));
                    const val = smoothBins[bIdx] * env * amp * (0.75 + 0.35 * Math.sin(i * 0.7 + timePhase * 2.5));
                    const y = cy - Math.max(3, val);
                    if (i === 0) ctx.moveTo(x, y);
                    else ctx.lineTo(x, y);
                }
                for (let i = pts; i >= 0; i--) {
                    const t = i / pts;
                    const x = t * w;
                    const env = Math.sin(t * Math.PI);
                    const bIdx = Math.floor(Math.abs(t - 0.5) * 2 * (smoothBins.length - 1));
                    const val = smoothBins[bIdx] * env * amp * (0.75 + 0.35 * Math.sin(i * 0.7 + timePhase * 2.5));
                    const y = cy + Math.max(3, val);
                    ctx.lineTo(x, y);
                }
                ctx.closePath();
                ctx.fill();
            }

            rafId = requestAnimationFrame(renderFrame);
        }

        function openFullscreenViz() {
            resizeCanvas();
            fs.classList.add('open');
            document.body.classList.add('m-fs-open');
            syncFsInfo();
            resetIdle();
            acquireWakeLock();
            if (document.documentElement.requestFullscreen && !document.fullscreenElement) {
                document.documentElement.requestFullscreen().catch(() => {});
            }
            if (rafId) cancelAnimationFrame(rafId);
            rafId = requestAnimationFrame(renderFrame);
        }

        function closeFullscreenViz() {
            fs.classList.remove('open', 'm-fs-idle');
            modeMenu.classList.remove('open');
            document.body.classList.remove('m-fs-open');
            clearTimeout(idleTimer);
            if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
            releaseWakeLock();
            if (document.fullscreenElement && document.exitFullscreen) {
                document.exitFullscreen().catch(() => {});
            }
        }

        window.__openFullscreenViz = openFullscreenViz;
        window.__closeFullscreenViz = closeFullscreenViz;

        backBtn.addEventListener('click', (e) => { e.stopPropagation(); closeFullscreenViz(); });
        modePill.addEventListener('click', (e) => {
            e.stopPropagation();
            modeMenu.classList.toggle('open');
            resetIdle();
        });
        modeMenu.addEventListener('click', (e) => {
            const btn = e.target.closest('.m-fs-mode-opt');
            if (!btn) return;
            e.stopPropagation();
            currentMode = btn.getAttribute('data-mode');
            try { localStorage.setItem(MODE_KEY, currentMode); } catch (err) {}
            updateModeUI();
            modeMenu.classList.remove('open');
            resetIdle();
        });

        fsPrev.addEventListener('click', (e) => {
            e.stopPropagation();
            const b = document.getElementById('prev-btn');
            if (b) b.click();
            resetIdle();
            setTimeout(syncFsInfo, 120);
        });
        fsPlay.addEventListener('click', (e) => {
            e.stopPropagation();
            const b = document.getElementById('play-btn');
            if (b) b.click();
            resetIdle();
            setTimeout(syncFsInfo, 80);
        });
        fsNext.addEventListener('click', (e) => {
            e.stopPropagation();
            const b = document.getElementById('next-btn');
            if (b) b.click();
            resetIdle();
            setTimeout(syncFsInfo, 120);
        });

        fs.addEventListener('click', (e) => {
            if (!e.target.closest('.m-fs-mode-wrap')) modeMenu.classList.remove('open');
            resetIdle();
        });

        window.addEventListener('resize', () => {
            if (fs.classList.contains('open')) resizeCanvas();
        });
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible' && fs.classList.contains('open')) acquireWakeLock();
        });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && fs.classList.contains('open')) closeFullscreenViz();
        });

        // Keep FS info & audio quality pill updated cleanly
        setInterval(() => {
            updateQualityPill();
            if (fs.classList.contains('open')) syncFsInfo();
        }, 700);
        updateQualityPill();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
