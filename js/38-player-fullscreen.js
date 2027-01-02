/* Player Redesign & Immersive Fullscreen Visualizer (5 modes + 5s auto-hide) */
(function () {
    'use strict';

    const MODE_KEY = 'mp_fs_viz_mode';
    const IDLE_MS = 5000;
    const MODES = [
        { id: 'aurora', icon: 'auto_awesome', vi: 'Cực quang', en: 'Aurora', cn: '极光', tw: '極光' },
        { id: 'particles', icon: 'grain', vi: 'Hạt', en: 'Particles', cn: '粒子', tw: '粒子' },
        { id: 'shapes', icon: 'hexagon', vi: 'Hình khối', en: 'Shapes', cn: '几何图形', tw: '幾何圖形' },
        { id: 'bars', icon: 'equalizer', vi: 'Cột', en: 'Bars', cn: '频谱柱', tw: '頻譜柱' },
        { id: 'wave', icon: 'graphic_eq', vi: 'Sóng', en: 'Wave', cn: '声波', tw: '聲波' }
    ];

    function curLang() {
        try {
            return localStorage.getItem('settings_language') || document.documentElement.lang || localStorage.getItem('mp_lang') || 'vi';
        } catch (e) {
            return 'vi';
        }
    }

    function modeLabel(m) {
        const l = curLang();
        if (l === 'zh-TW') return m.tw || m.en;
        if (/^zh/i.test(l)) return m.cn || m.en;
        return /^en/i.test(l) ? m.en : m.vi;
    }

    function label(vi, en, cn, tw) {
        const l = curLang();
        if (l === 'zh-TW') return tw !== undefined ? tw : (window.__phrase ? window.__phrase(vi, en) : en);
        if (/^zh/i.test(l)) return cn !== undefined ? cn : (window.__phrase ? window.__phrase(vi, en) : en);
        return /^en/i.test(l) ? en : vi;
    }

    function init() {
        // 1. Replace top-right 3-dot icon with rotating Settings gear icon
        const mMoreBtn = document.getElementById('m-more-btn');
        if (mMoreBtn) {
            const ico = mMoreBtn.querySelector('.material-symbols-rounded');
            if (ico) ico.textContent = 'settings';
            mMoreBtn.title = label('Cài đặt & khác', 'Settings & more', '设置与更多', '設定與更多');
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
            bmBtn.className = 'btn-m3';
            bmBtn.title = label('Đánh dấu', 'Bookmarks', '书签', '書籤');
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

        // 4. Add "..." button to bottom dock (.controls-group); Queue is already in the top bar
        const controlsGroup = document.querySelector('.player-shell .controls-group');
        if (controlsGroup && !document.getElementById('m-dock-more-btn')) {
            const moreBtn = document.createElement('button');
            moreBtn.type = 'button';
            moreBtn.id = 'm-dock-more-btn';
            moreBtn.className = 'btn-m3 m-only';
            moreBtn.title = label('Tùy chọn khác', 'More options', '更多选项', '更多選項');
            moreBtn.innerHTML = '<span class="material-symbols-rounded" style="font-size:22px;">more_horiz</span>';
            moreBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                toggleDockMenu();
            });
            controlsGroup.appendChild(moreBtn);
        }

        // 5. Build bottom sheet menu for bottom "..." button
        const backdrop = document.createElement('div');
        backdrop.id = 'm-dock-menu-backdrop';
        ['pointerdown', 'touchstart', 'mousedown'].forEach((ev) => {
            backdrop.addEventListener(ev, (e) => {
                e.stopPropagation();
            }, { passive: true });
        });
        backdrop.addEventListener('click', (e) => {
            e.stopPropagation();
            if (e.target === backdrop) closeDockMenu();
        });

        const menu = document.createElement('div');
        menu.id = 'm-dock-menu';
        ['pointerdown', 'touchstart', 'mousedown'].forEach((ev) => {
            menu.addEventListener(ev, (e) => {
                e.stopPropagation();
            }, { passive: true });
        });
        menu.innerHTML = [
            '<div class="m-dock-sheet-grab" aria-hidden="true"></div>',
            '<div class="m-dock-sheet-title">' + label('Tùy chọn khác', 'More options', '更多选项', '更多選項') + '</div>',
            '<button type="button" class="m-dock-menu-item" data-act="speed">',
            '  <span class="m-dock-item-ic"><span class="material-symbols-rounded">speed</span></span>',
            '  <span>' + label('Tốc độ phát', 'Playback speed', '播放速度', '播放速度') + '</span>',
            '  <span class="m-dock-item-sub sab-speed-num" id="m-dock-speed-badge">1.00</span>',
            '</button>',
            '<button type="button" class="m-dock-menu-item" data-act="sleep">',
            '  <span class="m-dock-item-ic"><span class="material-symbols-rounded">timer</span></span>',
            '  <span>' + label('Hẹn giờ ngủ', 'Sleep timer', '睡眠定时', '睡眠定時') + '</span>',
            '  <span class="m-dock-item-sub" id="m-dock-sleep-badge"></span>',
            '</button>',
            '<button type="button" class="m-dock-menu-item" data-act="share">',
            '  <span class="m-dock-item-ic"><span class="material-symbols-rounded">share</span></span>',
            '  <span>' + label('Chia sẻ', 'Share', '分享', '分享') + '</span>',
            '</button>',
            '<button type="button" class="m-dock-menu-item" data-act="eq">',
            '  <span class="m-dock-item-ic"><span class="material-symbols-rounded">graphic_eq</span></span>',
            '  <span>' + label('Bộ cân bằng', 'Equalizer', '均衡器', '等化器') + '</span>',
            '</button>',
            '<button type="button" class="m-dock-menu-item" data-act="fullscreen">',
            '  <span class="m-dock-item-ic"><span class="material-symbols-rounded">fullscreen</span></span>',
            '  <span>' + label('Toàn màn hình', 'Fullscreen', '全屏', '全螢幕') + '</span>',
            '</button>',
            '<button type="button" class="m-dock-menu-item" data-act="playlist">',
            '  <span class="m-dock-item-ic"><span class="material-symbols-rounded">playlist_add</span></span>',
            '  <span>' + label('Thêm vào danh sách phát', 'Add to playlist', '添加到播放列表', '新增至播放列表') + '</span>',
            '</button>'
        ].join('\n');

        document.body.appendChild(backdrop);
        document.body.appendChild(menu);

        let dockCloseTimer = null;
        function openDockMenu() {
            clearTimeout(dockCloseTimer);
            const badge = document.getElementById('sleep-badge');
            const outBadge = document.getElementById('m-dock-sleep-badge');
            if (outBadge) outBadge.textContent = badge ? (badge.textContent || '') : '';
            const speedBadge = document.getElementById('m-dock-speed-badge');
            if (speedBadge && typeof window.__getPlaybackSpeedLabel === 'function') {
                speedBadge.textContent = window.__getPlaybackSpeedLabel();
            }
            backdrop.classList.add('open');
            menu.classList.add('open');
            document.body.classList.add('m-dock-menu-open');
            requestAnimationFrame(() => {
                requestAnimationFrame(() => {
                    backdrop.classList.add('show');
                    menu.classList.add('show');
                });
            });
        }

        function closeDockMenu() {
            backdrop.classList.remove('show');
            menu.classList.remove('show');
            document.body.classList.remove('m-dock-menu-open');
            clearTimeout(dockCloseTimer);
            dockCloseTimer = setTimeout(() => {
                backdrop.classList.remove('open');
                menu.classList.remove('open');
            }, 320);
        }

        function toggleDockMenu() {
            if (menu.classList.contains('open')) closeDockMenu();
            else openDockMenu();
        }

        window.__isDockMenuOpen = () => menu.classList.contains('open');
        window.__closeDockMenu = closeDockMenu;

        // Wire #m-dock-menu and #lm-overlay into Back button & Predictive Back without modifying js/05-android-bridge.js
        (function hookSheetBackAndPb() {
            const closeLmOverlay = () => {
                const lm = document.getElementById('lm-overlay');
                if (!lm) return false;
                if (typeof lm.__closeLm === 'function') {
                    lm.__closeLm();
                } else {
                    lm.classList.remove('show');
                    setTimeout(() => { try { lm.remove(); } catch (e) {} }, 260);
                }
                return true;
            };

            const origCloseSongSheet = window.__closeSongSheet;
            window.__closeSongSheet = function () {
                if (menu.classList.contains('open')) {
                    closeDockMenu();
                    return true;
                }
                if (document.getElementById('lm-overlay')) {
                    closeLmOverlay();
                    return true;
                }
                return typeof origCloseSongSheet === 'function' ? origCloseSongSheet.apply(this, arguments) : false;
            };

            // Predictive Back interception for #m-dock-menu and #lm-overlay
            let pbTarget = null;
            let pbAutoT = 0;
            let pbGotProg = false;
            let pbResetT = 0;

            const clearPbInline = (t) => {
                if (!t) return;
                if (t.sheet) {
                    t.sheet.style.transition = '';
                    t.sheet.style.transform = '';
                    t.sheet.style.transformOrigin = '';
                    t.sheet.style.willChange = '';
                }
                if (t.scrim) {
                    t.scrim.style.transition = '';
                    t.scrim.style.opacity = '';
                    t.scrim.style.willChange = '';
                }
            };

            const getActiveSheetPb = () => {
                if (menu.classList.contains('open')) {
                    return { kind: 'dock', sheet: menu, scrim: backdrop };
                }
                const lm = document.getElementById('lm-overlay');
                const lmSheet = lm && lm.querySelector('.lm-sheet');
                if (lm && lmSheet) {
                    return { kind: 'lyric', sheet: lmSheet, scrim: lm };
                }
                return null;
            };

            const installPbHooks = () => {
                if (window.__dockPbHooked) return;
                if (typeof window.__pbStart !== 'function' || typeof window.__pbProgress !== 'function') return;
                window.__dockPbHooked = true;
                const origStart = window.__pbStart;
                const origProgress = window.__pbProgress;
                const origCancel = window.__pbCancel;
                const origCommit = window.__pbCommit;

                const applyProg = (p, auto) => {
                    if (!pbTarget) return;
                    if (!auto) {
                        pbGotProg = true;
                        if (pbTarget.sheet) pbTarget.sheet.style.transition = 'none';
                        if (pbTarget.scrim) pbTarget.scrim.style.transition = 'none';
                    }
                    const k = Math.min(1, Math.max(0, Number(p) || 0));
                    if (pbTarget.sheet) {
                        pbTarget.sheet.style.transform = 'scale(' + (1 - 0.1 * k).toFixed(3) + ')';
                    }
                    if (pbTarget.scrim) {
                        pbTarget.scrim.style.opacity = (1 - 0.6 * k).toFixed(3);
                    }
                };

                window.__pbStart = function () {
                    clearTimeout(pbAutoT);
                    clearTimeout(pbResetT);
                    if (pbTarget) { clearPbInline(pbTarget); pbTarget = null; }
                    pbGotProg = false;
                    const active = getActiveSheetPb();
                    if (!active) {
                        return origStart.apply(this, arguments);
                    }
                    pbTarget = active;
                    if (pbTarget.sheet) {
                        pbTarget.sheet.style.transformOrigin = '50% 100%';
                        pbTarget.sheet.style.willChange = 'transform';
                        pbTarget.sheet.style.transition = 'none';
                    }
                    if (pbTarget.scrim) {
                        pbTarget.scrim.style.willChange = 'opacity';
                        pbTarget.scrim.style.transition = 'none';
                    }
                    pbAutoT = setTimeout(() => {
                        if (pbGotProg || !pbTarget) return;
                        const tr = 'transform .25s cubic-bezier(.2,0,0,1), opacity .25s ease';
                        if (pbTarget.sheet) pbTarget.sheet.style.transition = tr;
                        if (pbTarget.scrim) pbTarget.scrim.style.transition = tr;
                        applyProg(0.6, true);
                    }, 90);
                };

                window.__pbProgress = function (p, auto) {
                    if (pbTarget) {
                        applyProg(p, auto);
                        return;
                    }
                    return origProgress.apply(this, arguments);
                };

                window.__pbCancel = function () {
                    clearTimeout(pbAutoT);
                    if (pbTarget) {
                        const t = pbTarget;
                        pbTarget = null;
                        if (t.sheet) {
                            t.sheet.style.transition = 'transform .3s cubic-bezier(.2,0,0,1)';
                            t.sheet.style.transform = '';
                        }
                        if (t.scrim) {
                            t.scrim.style.transition = 'opacity .3s ease';
                            t.scrim.style.opacity = '';
                        }
                        pbResetT = setTimeout(() => clearPbInline(t), 340);
                        return;
                    }
                    return typeof origCancel === 'function' ? origCancel.apply(this, arguments) : undefined;
                };

                window.__pbCommit = function () {
                    clearTimeout(pbAutoT);
                    if (pbTarget) {
                        const t = pbTarget;
                        pbTarget = null;
                        if (t.sheet) {
                            t.sheet.style.transition = 'transform .28s cubic-bezier(.3,0,.8,.15)';
                            t.sheet.style.transform = 'translateY(100%)';
                        }
                        if (t.scrim) {
                            t.scrim.style.transition = 'opacity .28s ease';
                            t.scrim.style.opacity = '0';
                        }
                        pbResetT = setTimeout(() => {
                            clearPbInline(t);
                            if (t.kind === 'dock') closeDockMenu();
                            else if (t.kind === 'lyric') closeLmOverlay();
                        }, 180);
                        return;
                    }
                    return typeof origCommit === 'function' ? origCommit.apply(this, arguments) : undefined;
                };
            };

            installPbHooks();
            setTimeout(installPbHooks, 400);
        })();

        menu.addEventListener('click', (e) => {
            const item = e.target.closest('.m-dock-menu-item');
            if (!item) return;
            const act = item.getAttribute('data-act');
            closeDockMenu();
            if (act === 'speed') {
                if (typeof window.__openSpeedSheet === 'function') window.__openSpeedSheet();
            } else if (act === 'sleep') {
                const sleepBtn = document.getElementById('sleep-btn');
                if (sleepBtn) sleepBtn.click();
            } else if (act === 'share') {
                const shareBtn = document.getElementById('share-btn');
                if (shareBtn) shareBtn.click();
            } else if (act === 'eq') {
                if (typeof window.__openSettingsTab === 'function') {
                    window.__openSettingsTab('mixer');
                }
            } else if (act === 'fullscreen') {
                openFullscreenViz();
            } else if (act === 'playlist') {
                const track = (typeof playlist !== 'undefined' && typeof currentIndex === 'number')
                    ? playlist[currentIndex]
                    : null;
                if (track && typeof window.__openPlaylistPicker === 'function') {
                    window.__openPlaylistPicker([track]);
                } else if (track && typeof window.__openCreatePlaylistFromTracks === 'function') {
                    window.__openCreatePlaylistFromTracks([track]);
                } else if (track && typeof window.__openSongSheet === 'function') {
                    window.__openSongSheet(track);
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
        let fftData = new Uint8Array(128);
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
            const phIcon = artWrap && artWrap.querySelector('.m-fs-art-ph .material-symbols-rounded');
            if (phIcon) phIcon.textContent = window.__radioActive ? 'radio' : 'music_note';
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

            // Fullscreen lyric line gated by #setting-fs-lyric or settings.fsLyricEnabled
            const fsLyricSwitch = document.getElementById('setting-fs-lyric');
            const showLyric = fsLyricSwitch
                ? !!(fsLyricSwitch.selected || fsLyricSwitch.checked)
                : (typeof settings !== 'undefined' && settings && !!settings.fsLyricEnabled);
            if (showLyric && !window.__radioActive) {
                const candidates = [
                    document.querySelector('#lyric-overlay .lyric-line.active'),
                    document.querySelector('#m-lyric-list .m-lyric-line.active'),
                    document.getElementById('top-active-lyric'),
                    document.getElementById('fs-lyric')
                ];
                let picked = null;
                for (let i = 0; i < candidates.length; i++) {
                    const txt = candidates[i] ? (candidates[i].textContent || '').trim() : '';
                    if (txt) { picked = candidates[i]; break; }
                }
                if (picked) {
                    const origEl = picked.querySelector('.lyric-orig');
                    const transEl = picked.querySelector('.lyric-trans-inline');
                    const escHtml = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
                    if (origEl || transEl) {
                        const oTxt = origEl ? origEl.textContent.trim() : '';
                        const tTxt = transEl ? transEl.textContent.trim() : '';
                        fsLyricEl.innerHTML =
                            (oTxt ? `<div class="m-fs-lyric-orig">${escHtml(oTxt)}</div>` : '') +
                            (tTxt ? `<div class="m-fs-lyric-trans" style="font-size:0.78em;opacity:0.82;margin-top:4px;font-weight:500;">${escHtml(tTxt)}</div>` : '');
                    } else {
                        // Preserve visual line breaks between lyric line and Lyric by / Lyric powered credit lines
                        const clone = picked.cloneNode(true);
                        clone.querySelectorAll('br').forEach(br => br.replaceWith('\n'));
                        clone.querySelectorAll('div, p, span').forEach(el => {
                            if (el.children.length === 0 && /lyric\s+(by|powered)/i.test(el.textContent || '')) {
                                el.before(document.createTextNode('\n'));
                            }
                        });
                        const lines = (clone.textContent || '')
                            .split(/\n+/)
                            .map(s => s.trim())
                            .filter(Boolean);
                        fsLyricEl.innerHTML = lines.map((ln, idx) =>
                            /lyric\s+(by|powered)/i.test(ln)
                                ? `<div style="font-size:0.7em;opacity:0.65;margin-top:3px;font-weight:500;">${escHtml(ln)}</div>`
                                : `<div${idx > 0 ? ' style="font-size:0.82em;opacity:0.85;margin-top:3px;"' : ''}>${escHtml(ln)}</div>`
                        ).join('');
                    }
                    fsLyricEl.classList.add('enabled');
                } else {
                    fsLyricEl.classList.remove('enabled');
                    fsLyricEl.innerHTML = '';
                }
            } else {
                fsLyricEl.classList.remove('enabled');
                fsLyricEl.innerHTML = '';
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
            // Dùng đúng nguồn FFT của app (js/03-audio-engine.js): ưu tiên __nativeFft trên Android, fallback analyser toàn cục
            const an = (typeof analyser !== 'undefined' && analyser) ? analyser : (window.analyser || null);
            if (an && an.frequencyBinCount && fftData.length !== an.frequencyBinCount) {
                fftData = new Uint8Array(an.frequencyBinCount);
            }
            if (typeof window.__nativeFft === 'function') {
                try {
                    if (window.__nativeFft(fftData)) got = true;
                } catch (e) {}
            }
            if (!got && an && typeof an.getByteFrequencyData === 'function') {
                try {
                    an.getByteFrequencyData(fftData);
                    got = true;
                } catch (e) {}
            }
            const audioEl = document.getElementById('audio-element');
            const isPlaying = window.__radioActive ? !!window.__radioIsPlaying : (audioEl && !audioEl.paused);
            // Fallback sang dataArray toàn cục nếu khung hiện tại chưa đọc được trực tiếp từ analyser
            const src = (got && fftData.some(v => v > 0))
                ? fftData
                : ((typeof dataArray !== 'undefined' && dataArray && dataArray.length) ? dataArray : fftData);
            const hasSignal = got || src.some(v => v > 0);
            let sum = 0;
            const n = smoothBins.length;
            for (let i = 0; i < n; i++) {
                // Nhóm dải tần thấp→cao đều nhau theo phổ nhạc thật (tập trung 72% dải đầu cho độ nảy rõ)
                const idx = Math.min(src.length - 1, Math.floor((i / n) * src.length * 0.72));
                const raw = (hasSignal && isPlaying) ? (src[idx] / 255) : 0;
                const target = Math.min(1, raw * 1.35);
                const k = target > smoothBins[i] ? 0.48 : 0.18;
                smoothBins[i] += (target - smoothBins[i]) * k;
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
            const cy = h * 0.5;
            const energy = sampleFft();
            const bass = (smoothBins[0] + smoothBins[1] + smoothBins[2] + smoothBins[3]) / 4;
            const [r, g, b] = getAccentRGB();
            // Cho ảnh bìa tròn nảy nhẹ theo nhịp bass thật
            if (artWrap) {
                const artScale = 1 + bass * 0.12;
                artWrap.style.transform = 'scale(' + artScale.toFixed(4) + ')';
            }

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
                    // Bán kính lấy từ phổ tần đã làm mượt, đối xứng theo góc (liên tục ở chỗ nối), rồi nối bằng đường cong bậc hai nên không còn cạnh sắc
                    const steps = 72, pts = new Array(steps);
                    for (let i = 0; i < steps; i++) {
                        const a = (i / steps) * Math.PI * 2;
                        const tt = Math.abs((i / steps) * 2 - 1) * (smoothBins.length - 1);
                        const i0 = Math.floor(tt), i1 = Math.min(smoothBins.length - 1, i0 + 1), fr = tt - i0;
                        const bin = smoothBins[i0] * (1 - fr) + smoothBins[i1] * fr;
                        const wave = Math.sin(a * cfg.lobes + timePhase * cfg.speed) * (cfg.amp + bass * 0.12 + bin * 0.05);
                        const rad = baseR * (cfg.mul + wave);
                        pts[i] = [cx + Math.cos(a) * rad, cy + Math.sin(a) * rad];
                    }
                    ctx.moveTo((pts[steps - 1][0] + pts[0][0]) / 2, (pts[steps - 1][1] + pts[0][1]) / 2);
                    for (let i = 0; i < steps; i++) {
                        const p1 = pts[i], p2 = pts[(i + 1) % steps];
                        ctx.quadraticCurveTo(p1[0], p1[1], (p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2);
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
            // Đảm bảo bộ phân tích âm thanh (Web Audio) đã khởi tạo giống sóng nhạc của app
            try {
                if (typeof initVisualizer === 'function') initVisualizer();
                if (typeof audioCtx !== 'undefined' && audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
            } catch (e) {}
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

        // Keep FS info & audio quality pill updated cleanly (sync on timeupdate for real-time lyrics)
        const audioElForFs = document.getElementById('audio-element');
        if (audioElForFs) {
            audioElForFs.addEventListener('timeupdate', () => {
                if (fs.classList.contains('open')) syncFsInfo();
            }, { passive: true });
        }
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
