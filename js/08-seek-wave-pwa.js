        // --- Trạng thái "chưa có bài" + nút Thêm ở giữa, class is-playing cho nút Play ---
        (function () {
            const body = document.body;
            const hasAnyTrack = () => (typeof playlist !== 'undefined' && playlist.length > 0)
                || (Array.isArray(window.__mobileLibrary) && window.__mobileLibrary.length > 0);
            const sync = () => body.classList.toggle('no-track', !hasAnyTrack());
            document.getElementById('m-empty-add').addEventListener('click', () => document.getElementById('add-music-trigger').click());
            audio.addEventListener('play', () => body.classList.add('is-playing'));
            audio.addEventListener('pause', () => body.classList.remove('is-playing'));
            audio.addEventListener('ended', () => body.classList.remove('is-playing'));
            new MutationObserver(sync).observe(document.getElementById('playlist-container'), { childList: true });
            sync(); setInterval(sync, 1500);
        })();


        // --- Thanh tua dạng sóng MD3E: wavelength 40dp, biên độ 3dp, nét 4dp, khe 4dp, chấm dừng Ø4 (theo spec wavy linear progress indicator) ---
        // Dùng cho thanh tua chính (PC + điện thoại), thanh tua trong Lyric View (điện thoại) và PiP.
        // Khi bài đang load: chuyển sang dạng indeterminate (2 đoạn chạy không %) và ẩn con trỏ kéo cho tới khi load xong.
        (function () {
            const WL = 40, WL_IND = 20, AMP = 3, STROKE = 4, GAP = 4, DOT = 4, THUMB = 6, CYCLE = 1800;
            const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
            // Chuyển động indeterminate đo từng khung hình (30fps) từ video màn hình tham chiếu: bảng [ms, vị trí 0..1] cho 2 đoạn × (đầu, đuôi).
            // Chu kỳ ≈ 1770ms; đoạn 1: đầu 0→920ms, đuôi 300→1170ms; đoạn 2: đầu 680→1420ms, đuôi 950→1670ms; ~100ms cuối chỉ còn track.
            const IND_CYCLE = 1770;
            const IND_H1 = [[0, 0], [20, .003], [80, .013], [150, .031], [220, .046], [280, .075], [350, .108], [420, .152], [480, .2], [550, .262], [620, .339], [680, .429], [750, .542], [820, .686], [850, .776], [880, .879], [920, 1]];
            const IND_T1 = [[0, 0], [300, 0], [350, .01], [420, .026], [480, .051], [550, .079], [620, .115], [680, .159], [750, .21], [820, .276], [880, .356], [950, .45], [1020, .57], [1080, .721], [1150, .931], [1170, 1]];
            const IND_H2 = [[0, 0], [680, 0], [720, .01], [780, .033], [850, .059], [920, .095], [980, .144], [1050, .203], [1120, .28], [1180, .37], [1250, .488], [1320, .645], [1380, .856], [1420, 1]];
            const IND_T2 = [[0, 0], [950, 0], [980, .013], [1050, .036], [1120, .064], [1180, .105], [1250, .153], [1320, .215], [1380, .294], [1450, .394], [1520, .517], [1580, .685], [1650, .921], [1670, 1]];
            function lerpTbl(tb, ms) {
                if (ms <= tb[0][0]) return tb[0][1];
                for (let i = 1; i < tb.length; i++) {
                    if (ms <= tb[i][0]) {
                        const a = tb[i - 1], b = tb[i];
                        return a[1] + (b[1] - a[1]) * ((ms - a[0]) / (b[0] - a[0]));
                    }
                }
                return tb[tb.length - 1][1];
            }
            function makeBezier(x1, y1, x2, y2) {
                const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
                const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
                const sx = t => ((ax * t + bx) * t + cx) * t;
                const sy = t => ((ay * t + by) * t + cy) * t;
                const dx = t => (3 * ax * t + 2 * bx) * t + cx;
                return x => {
                    if (x <= 0) return 0;
                    if (x >= 1) return 1;
                    let t = x;
                    for (let i = 0; i < 6; i++) {
                        const err = sx(t) - x, d = dx(t);
                        if (Math.abs(err) < 1e-5 || Math.abs(d) < 1e-6) break;
                        t = clamp(t - err / d, 0, 1);
                    }
                    return sy(t);
                };
            }
            const L1_HEAD = makeBezier(0.2, 0.0, 0.8, 1.0);
            const L1_TAIL = makeBezier(0.4, 0.0, 1.0, 1.0);
            const L2_HEAD = makeBezier(0.0, 0.0, 0.65, 1.0);
            const L2_TAIL = makeBezier(0.1, 0.0, 0.45, 1.0);

            let trackLoading = false;
            function applyTrackLoadingClass(on) {
                trackLoading = !!on;
                document.body.classList.toggle('track-loading', trackLoading);
                try {
                    if (typeof customPipWindow !== 'undefined' && customPipWindow && customPipWindow.document && customPipWindow.document.body) {
                        customPipWindow.document.body.classList.toggle('track-loading', trackLoading);
                    }
                } catch (e) {}
            }
            window.__setTrackLoading = applyTrackLoadingClass;
            const hasActiveSource = () => !!(audio.currentSrc || audio.getAttribute('src') || (window.__nativeAudioState && window.__nativeAudioState.mode === 'native' && window.__nativeAudioState.id));
            ['loadstart', 'waiting'].forEach(ev => audio.addEventListener(ev, () => {
                if (hasActiveSource()) applyTrackLoadingClass(true);
            }));
            ['loadeddata', 'canplay', 'canplaythrough', 'playing', 'error', 'emptied', 'abort'].forEach(ev => audio.addEventListener(ev, () => {
                applyTrackLoadingClass(false);
            }));

            function makeWave(slider, host, before, trackColor, thumbW, opts) {
                opts = opts || {};
                const doc = opts.doc || document, win = opts.win || window, primaryVar = opts.primaryVar || '--md-sys-color-primary';
                const cv = doc.createElement('canvas'); cv.className = 'seek-wave';
                host.insertBefore(cv, before || slider);
                const ctx = cv.getContext('2d');
                let amp = 0, phase = 0, last = 0, raf = 0, colT = 0, colSyncTimer = null, colP = '#d0bcff', colV = 'rgba(255,255,255,.18)';
                if (trackLoading && doc.body) doc.body.classList.add('track-loading');
                function readColors(now) {
                    colT = now || performance.now();
                    const cs = win.getComputedStyle(doc.documentElement);
                    colP = cs.getPropertyValue(primaryVar).trim() || colP;
                    colV = trackColor ? trackColor : (cs.getPropertyValue('--md-sys-color-surface-variant').trim() || colV);
                }
                function colors(now) {
                    if (now - colT < 500) return;
                    readColors(now);
                }
                function scheduleColorSync() {
                    clearTimeout(colSyncTimer);
                    colSyncTimer = setTimeout(() => {
                        readColors(performance.now());
                        draw(performance.now());
                    }, 500);
                }
                function readLiveRatio() {
                    const mn = +slider.min || 0, mx = +slider.max || 100;
                    if (!slider.__dragging && isFinite(audio.duration) && audio.duration > 0) {
                        const r = audio.ended ? 1 : Math.min(1, Math.max(0, audio.currentTime / audio.duration));
                        const nextVal = mn + r * (mx - mn);
                        if (Math.abs((+slider.value) - nextVal) > 1e-4) {
                            slider.value = nextVal;
                            if (slider.id === 'seek-slider' && typeof updateSliderFill === 'function') {
                                try { updateSliderFill(slider); } catch (e) {}
                            }
                        }
                        return r;
                    }
                    return Math.min(1, Math.max(0, ((+slider.value) - mn) / ((mx - mn) || 1)));
                }
                function isLoadingNow() {
                    const ns = window.__nativeAudioState;
                    const nativeBuf = !!(ns && ns.mode === 'native' && ns.loaded && ns.st === 'buffering');
                    return trackLoading || nativeBuf || !!(doc.body && doc.body.classList.contains('track-loading'));
                }
                function drawIndeterminate(now, W, H) {
                    const cy = H / 2;
                    if (doc.documentElement.classList.contains('md1')) {
                        const trackH = 3, x0 = 0, x1 = W, L = x1 - x0;
                        if (L <= 1) return;
                        ctx.lineCap = 'butt';
                        ctx.lineWidth = trackH;
                        ctx.strokeStyle = colV;
                        ctx.beginPath(); ctx.moveTo(x0, cy); ctx.lineTo(x1, cy); ctx.stroke();
                        const t = (now % 1400) / 1400;
                        const s = t < 0.5 ? (t * 2) * 0.35 : 0.35 + ((t - 0.5) * 2) * 0.65;
                        const e = t < 0.5 ? (t * 2) * 0.85 : Math.min(1, 0.85 + ((t - 0.5) * 2) * 0.25);
                        ctx.strokeStyle = colP;
                        ctx.beginPath(); ctx.moveTo(x0 + Math.max(0, s - 0.1) * L, cy); ctx.lineTo(x0 + Math.min(1, e) * L, cy); ctx.stroke();
                        return;
                    }
                    const x0 = 4 + STROKE / 2, x1 = W - 4 - STROKE / 2, L = x1 - x0;
                    if (L <= 1) return;
                    const ms = now % IND_CYCLE;
                    let segs = [];
                    const h1 = lerpTbl(IND_H1, ms), t1 = lerpTbl(IND_T1, ms);
                    if (ms < 1170 && h1 - t1 > 0.0005) segs.push([t1, h1]);
                    const h2 = lerpTbl(IND_H2, ms), t2 = lerpTbl(IND_T2, ms);
                    if (ms >= 680 && ms < 1670 && h2 - t2 > 0.0005) segs.push([t2, h2]);
                    segs.sort((a, b) => a[0] - b[0]);
                    const gf = (GAP + STROKE) / L;
                    for (let i = 1; i < segs.length; i++) {
                        const lo = segs[i - 1][1] + gf;
                        if (segs[i][0] < lo) segs[i][0] = lo;
                    }
                    segs = segs.filter(g => g[1] - g[0] > 0.0005);

                    ctx.lineCap = 'round';
                    ctx.lineWidth = STROKE;
                    ctx.strokeStyle = colV;
                    let cur = 0;
                    const gapShift = GAP + STROKE;
                    // Đoạn mới nhú / sắp tắt quá ngắn thì khe với track hẹp lại (đo từ video tham chiếu)
                    const gapOf = (sg) => gapShift * clamp(((sg[1] - sg[0]) * L + 2) / 10, 0.3, 1);
                    const trackTo = (a, b, gl, gr, gSeg, hSeg) => {
                        const s = x0 + a * L + (gl ? gapOf(gSeg) : 0);
                        const e = x0 + b * L - (gr ? gapOf(hSeg) : 0);
                        if (e - s > 0.5) {
                            ctx.beginPath(); ctx.moveTo(s, cy); ctx.lineTo(e, cy); ctx.stroke();
                        }
                    };
                    let prevSg = null;
                    segs.forEach(sg => {
                        if (sg[0] > cur) trackTo(cur, sg[0], cur > 0, true, prevSg, sg);
                        cur = Math.max(cur, sg[1]);
                        prevSg = sg;
                    });
                    if (cur < 1) trackTo(cur, 1, cur > 0, false, prevSg, null);

                    ctx.strokeStyle = colP;
                    const aCur = AMP * amp;
                    segs.forEach(sg => {
                        const a = x0 + sg[0] * L, b = x0 + sg[1] * L;
                        if (b - a < 0.05) return;
                        ctx.beginPath();
                        if (aCur < 0.05) {
                            ctx.moveTo(a, cy); ctx.lineTo(b, cy);
                        } else {
                            // Indeterminate: bước sóng 20dp, giữ nguyên biên độ tới sát hai đầu đoạn
                            let last = a;
                            for (let px = a; px <= b; px += 1.5) {
                                last = px;
                                const y = cy + Math.sin((px / WL_IND) * Math.PI * 2 + phase) * aCur;
                                if (px === a) ctx.moveTo(px, y); else ctx.lineTo(px, y);
                            }
                            if (b > last) ctx.lineTo(b, cy + Math.sin((b / WL_IND) * Math.PI * 2 + phase) * aCur);
                        }
                        ctx.stroke();
                    });
                }
                function draw(now, liveRatio) {
                    const W = cv.clientWidth, H = cv.clientHeight; if (!W || !H) return;
                    const dpr = win.devicePixelRatio || 1;
                    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
                    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
                    colors(now);
                    if (isLoadingNow()) {
                        drawIndeterminate(now, W, H);
                        return;
                    }
                    const p = (typeof liveRatio === 'number') ? liveRatio : readLiveRatio();
                    if (doc.documentElement.classList.contains('md1')) {
                        const cy = H / 2, pad = 6, usable = Math.max(1, W - pad * 2), cx = pad + usable * p;
                        const isDark = doc.documentElement.classList.contains('theme-dark');
                        const accent = csGet('--md-sys-color-secondary') || (isDark ? '#FF80AB' : '#FF4081');
                        const track = isDark ? 'rgba(255,255,255,.26)' : 'rgba(0,0,0,.26)';
                        ctx.lineCap = 'butt';
                        ctx.lineWidth = 2;
                        ctx.strokeStyle = track;
                        ctx.beginPath(); ctx.moveTo(pad, cy); ctx.lineTo(W - pad, cy); ctx.stroke();
                        ctx.strokeStyle = accent;
                        ctx.beginPath(); ctx.moveTo(pad, cy); ctx.lineTo(cx, cy); ctx.stroke();
                        if (slider.__dragging) {
                            ctx.fillStyle = isDark ? 'rgba(255,128,171,.24)' : 'rgba(255,64,129,.22)';
                            ctx.beginPath(); ctx.arc(cx, cy, 14, 0, Math.PI * 2); ctx.fill();
                        }
                        ctx.fillStyle = accent;
                        ctx.beginPath(); ctx.arc(cx, cy, slider.__dragging ? 7 : 6, 0, Math.PI * 2); ctx.fill();
                        return;
                        function csGet(k) { try { return win.getComputedStyle(doc.documentElement).getPropertyValue(k).trim(); } catch (e) { return ''; } }
                    }
                    const tw = thumbW || THUMB;
                    const x = tw / 2 + (W - tw) * p, cy = H / 2;
                    ctx.lineCap = 'round'; ctx.lineWidth = STROKE;
                    const tx = x + tw / 2 + GAP;
                    if (tx < W - STROKE / 2) {
                        ctx.strokeStyle = colV; ctx.beginPath(); ctx.moveTo(tx, cy); ctx.lineTo(W - STROKE / 2, cy); ctx.stroke();
                        ctx.fillStyle = colP; ctx.beginPath(); ctx.arc(W - STROKE / 2, cy, DOT / 2, 0, Math.PI * 2); ctx.fill();
                    }
                    // Sóng (theo ChromeOS): sin thuần cắt hai đầu, không thu biên độ; đuôi chạm sát con trỏ và nhấp nhô theo pha
                    const xe = x - tw / 2 + 1;
                    if (xe > STROKE / 2) {
                        ctx.strokeStyle = colP; ctx.beginPath();
                        const a = AMP * amp;
                        const yAt = px => cy + Math.sin((px / WL) * Math.PI * 2 + phase) * a;
                        for (let px = STROKE / 2; px <= xe; px += 1.5) {
                            const y = yAt(px);
                            if (px === STROKE / 2) ctx.moveTo(px, y); else ctx.lineTo(px, y);
                        }
                        ctx.lineTo(xe, yAt(xe)); ctx.stroke();
                    }
                }
                function stopRaf() {
                    if (raf) { win.cancelAnimationFrame(raf); raf = 0; }
                    last = 0;
                }
                function frame(now) {
                    raf = 0;
                    if (doc.hidden || !cv.offsetParent) { last = 0; return; }
                    const dt = Math.min(64, now - (last || now)); last = now;
                    const reduce = document.documentElement.classList.contains('reduce-motion');
                    const loading = isLoadingNow();
                    if (doc.body) doc.body.classList.toggle('track-loading', loading);
                    const prog = loading ? 0 : readLiveRatio();
                    const wavy = loading || (prog > 0.05 && prog < 0.98);
                    const isActivelyPlaying = (!audio.paused && !audio.ended)
                        || !!(window.__nativeAudioState && window.__nativeAudioState.mode === 'native' && !window.__nativeAudioState.paused && !window.__nativeAudioState.ended);
                    const target = ((loading || isActivelyPlaying) && !reduce && wavy) ? 1 : 0;
                    amp += (target - amp) * (1 - Math.exp(-dt / 140));      // giảm/tăng dần về 0 <-> 1
                    if (Math.abs(target - amp) < 0.004) amp = target;
                    if (amp > 0 || loading) phase += (dt / 1000) * Math.PI * 2;          // 1 wavelength / giây (waveSpeed mặc định MD3E)
                    draw(now, prog);
                    if (loading || isActivelyPlaying || amp > 0 || target) raf = win.requestAnimationFrame(frame); else last = 0;
                }
                const kick = () => { if (!raf) raf = win.requestAnimationFrame(frame); };
                ['loadstart', 'waiting', 'loadeddata', 'canplay', 'canplaythrough', 'play', 'playing', 'pause', 'seeking', 'seeked', 'timeupdate', 'loadedmetadata', 'durationchange', 'ended', 'error', 'emptied', 'abort'].forEach(e => audio.addEventListener(e, kick));
                doc.addEventListener('visibilitychange', () => { if (doc.hidden) stopRaf(); else kick(); });
                slider.addEventListener('input', kick);
                win.addEventListener('resize', kick);
                new win.MutationObserver(() => { kick(); scheduleColorSync(); }).observe(doc.documentElement, { attributes: true, attributeFilter: ['style', 'class'] });
                new win.MutationObserver(kick).observe(doc.body, { attributes: true, attributeFilter: ['class'] });
                win.matchMedia('(prefers-color-scheme: light)').addEventListener('change', scheduleColorSync);
                kick();
            }
            window.__makeWave = makeWave;
            makeWave(document.getElementById('seek-slider'), document.querySelector('.seek-container'), null, null, 6);
            const ls = document.getElementById('m-lyric-seek');
            if (ls) makeWave(ls, ls.parentElement, null, 'rgba(255,255,255,.22)', 8);
        })();

        // --- HỆ THỐNG PWA INSTALL ---
        let deferredPrompt;
        const installWrapper = document.getElementById('install-wrapper');
        const installBtn = document.getElementById('install-btn');

        window.addEventListener('beforeinstallprompt', (e) => {
            e.preventDefault();
            deferredPrompt = e;
            const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone;
            if (!isStandalone) {
                installWrapper.style.display = 'block';
            }
        });

        installBtn.addEventListener('click', async () => {
            if (deferredPrompt) {
                deferredPrompt.prompt();
                const { outcome } = await deferredPrompt.userChoice;
                if (outcome === 'accepted') {
                    console.log('Đã đồng ý cài đặt PWA');
                } else {
                    console.log('Đã huỷ cài đặt PWA');
                }
                deferredPrompt = null;
                installWrapper.style.display = 'none';
            }
        });

        window.addEventListener('appinstalled', () => {
            installWrapper.style.display = 'none';
            deferredPrompt = null;
            console.log('PWA đã được cài đặt vào hệ thống');
        });

        // Thiết lập menu Dropdown cho nút Thêm nhạc (+) hỗ trợ File System Access API
        const addMusicTrigger = document.getElementById('add-music-trigger');
        const addMusicMenu = document.getElementById('add-music-menu');

        // ===== Hiệu ứng nút Thêm nhạc =====
        // mở hộp thoại chọn tệp: icon lật (flip) -> mũi tên xuống
        // đóng hộp thoại mà không thêm gì: mũi tên nảy lên + xoay, về chỗ cũ thì thành icon cũ và nảy xuống nhẹ
        // đã chọn tệp: icon xoay tròn (Material circular progress) -> tick -> 1s sau về icon cũ
        const addIco = document.getElementById('add-music-icon');
        const addSpin = document.getElementById('add-music-spinner');
        let addSeq = 0, addIdleTimer = null, addPickerPending = false;
        const addAnim = (el, kf, ms, easing) => {
            const a = el.animate(kf, { duration: ms, easing: easing || 'ease', fill: 'none' });
            return a.finished.catch(() => {});
        };
        const addStop = () => { addSeq++; clearTimeout(addIdleTimer); [addIco, addSpin].forEach(el => el.getAnimations().forEach(a => a.cancel())); return addSeq; };
        const addShowIcon = (name) => { addSpin.style.display = 'none'; addIco.style.display = ''; addIco.textContent = name; };
        async function addFlipTo(name) {
            if (addIco.style.display !== 'none' && addIco.textContent === name) return;
            const my = addStop();
            if (addIco.style.display === 'none') {   // đang xoay tròn -> hiện lại icon
                addSpin.style.display = 'none'; addIco.style.display = '';
            } else {
                await addAnim(addIco, [{ transform: 'rotateY(0deg)' }, { transform: 'rotateY(90deg)' }], 170, 'ease-in');
                if (my !== addSeq) return;
            }
            addIco.textContent = name;
            await addAnim(addIco, [{ transform: 'rotateY(-90deg)' }, { transform: 'rotateY(0deg)' }], 190, 'ease-out');
        }
        const addBtnArrow = () => addFlipTo('arrow_downward');   // menu Thêm nhạc đang mở
        const addBtnFolder = () => addFlipTo('folder_open');     // hộp thoại chọn tệp đang mở
        async function addBtnCancel() {
            addPickerPending = false;
            addStop();   // huỷ vòng xoay đang chờ hiện (nếu có)
            await addFlipTo('add_circle');
        }
        let addBusyReady = Promise.resolve();
        function addBtnBusy() {
            const my = addStop();
            addPickerPending = false;
            addBusyReady = (async () => {
                if (addIco.style.display !== 'none') {
                    await addAnim(addIco, [{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(0)', opacity: 0 }], 160, 'ease-in');
                    if (my !== addSeq) return;
                }
                addIco.style.display = 'none'; addSpin.style.display = '';
                await addAnim(addSpin, [{ transform: 'scale(0)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], 240, 'cubic-bezier(.34,1.56,.64,1)');
            })();
            return addBusyReady;
        }
        async function addBtnDone() {
            const my0 = addSeq;
            await addBusyReady;                      // chờ vòng xoay hiện xong (thêm nhanh quá thì vẫn thấy)
            if (my0 !== addSeq) return;
            await new Promise(r => setTimeout(r, 250));
            if (my0 !== addSeq) return;
            const my = addStop();
            if (addSpin.style.display !== 'none') {
                await addAnim(addSpin, [{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(0)', opacity: 0 }], 160, 'ease-in');
                if (my !== addSeq) return;
            }
            addShowIcon('check');
            await addAnim(addIco, [{ transform: 'scale(0)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], 280, 'cubic-bezier(.34,1.56,.64,1)');
            if (my !== addSeq) return;
            addIdleTimer = setTimeout(async () => {
                if (my !== addSeq) return;
                await addAnim(addIco, [{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(0)', opacity: 0 }], 160, 'ease-in');
                if (my !== addSeq) return;
                addIco.textContent = 'add_circle';
                addAnim(addIco, [{ transform: 'scale(0)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], 280, 'cubic-bezier(.34,1.56,.64,1)');
            }, 1000);
        }
        window.addBtnArrow = addBtnArrow; window.addBtnCancel = addBtnCancel;

        // Ctrl + O: mở menu Thêm nhạc ngay tại vị trí con trỏ chuột (bấm nút thì vẫn mở dưới nút như cũ)
        let addMenuAtMouse = false, lastMouse = null;
        window.addEventListener('mousemove', (e) => { lastMouse = { x: e.clientX, y: e.clientY }; }, { passive: true });
        const addMenuAnchor = {   // "neo ảo" cho fixMenuPlacement: con trỏ chuột hoặc nút Thêm
            get offsetWidth() { return addMenuAtMouse ? 0 : addMusicTrigger.offsetWidth; },
            getBoundingClientRect() {
                if (addMenuAtMouse && lastMouse) return { left: lastMouse.x, right: lastMouse.x, top: lastMouse.y, bottom: lastMouse.y, width: 0, height: 0 };
                return addMusicTrigger.getBoundingClientRect();
            }
        };
        window.__openAddMenuAtMouse = function () {
            if (!window.showOpenFilePicker && !window.AndroidBridge) { addBtnFolder(); document.getElementById('file-input').click(); return; }
            if (addMusicMenu.open) { addMusicMenu.open = false; return; }
            addMenuAtMouse = !!lastMouse;
            addMusicMenu.open = true;
        };
        addMusicTrigger.addEventListener('click', (e) => {
            e.stopPropagation();
            addMenuAtMouse = false;
            if (window.showOpenFilePicker || window.AndroidBridge) {
                addMusicMenu.open = !addMusicMenu.open;
            } else {
                addBtnFolder();
                document.getElementById('file-input').click();
            }
        });
        hookMenuPlacement(addMusicMenu, addMenuAnchor);
        // Menu thêm nhạc đang mở -> icon lật thành mũi tên; đóng mà không chọn gì -> lật về icon cũ
        addMusicMenu.addEventListener('opening', () => { addPickerPending = false; addBtnArrow(); });
        addMusicMenu.addEventListener('closed', () => { addMenuAtMouse = false; if (!addPickerPending) addBtnCancel(); });
        // Hộp thoại chọn tệp kiểu truyền thống bị đóng mà không chọn gì
        document.getElementById('file-input').addEventListener('cancel', () => addBtnCancel());

        document.getElementById('btn-fs-pick-files').addEventListener('click', async () => {
            addPickerPending = true; addBtnFolder();
            if (window.AndroidBridge && AndroidBridge.pickFiles) { AndroidBridge.pickFiles(); return; }
            try {
                const fileHandles = await window.showOpenFilePicker({
                    multiple: true,
                    excludeAcceptAllOption: false,
                    types: [{
                        description: 'Audio / Video / Lyrics',
                        accept: {
                            'audio/*': ['.mp3', '.ogg', '.oga', '.opus', '.wav', '.m4a', '.aac', '.flac', '.wma'],
                            'video/*': ['.mp4', '.m4v', '.webm', '.mkv', '.mov', '.ogv'],
                            'text/plain': ['.lrc']
                        }
                    }]
                });
                const files = [];
                for (const handle of fileHandles) {
                    try {
                        if (handle.queryPermission && (await handle.queryPermission({ mode: 'read' })) !== 'granted') {
                            if (handle.requestPermission) await handle.requestPermission({ mode: 'read' });
                        }
                        const file = await handle.getFile();
                        file.fileHandle = handle;
                        files.push(file);
                    } catch (fileErr) {
                        console.warn('Không đọc được tệp từ File System handle:', handle && handle.name, fileErr);
                    }
                }
                if (files.length) {
                    await handleFiles(files);
                } else {
                    addBtnCancel();
                    if (typeof showToast === 'function') showToast('Không đọc được tệp đã chọn từ hệ thống tệp.', 'error', 3500);
                }
            } catch (err) {
                addBtnCancel();
                if (!err || err.name !== 'AbortError') {
                    console.error("Lỗi chọn file bằng File System Access API:", err);
                    if (typeof showToast === 'function') showToast('Không mở được tệp: ' + (err && err.message ? err.message : String(err)), 'error', 3800);
                }
            }
        });

        document.getElementById('btn-fs-pick-directory').addEventListener('click', async () => {
            addPickerPending = true; addBtnFolder();
            if (window.AndroidBridge && AndroidBridge.pickFolder) { AndroidBridge.pickFolder(); return; }
            try {
                const dirHandle = await window.showDirectoryPicker({ mode: 'read' });
                if (dirHandle.queryPermission && (await dirHandle.queryPermission({ mode: 'read' })) !== 'granted') {
                    if (dirHandle.requestPermission) await dirHandle.requestPermission({ mode: 'read' });
                }
                const files = [];
                async function walkDir(dir, depth) {
                    if (depth > 6) return;
                    for await (const entry of dir.values()) {
                        try {
                            if (entry.kind === 'file') {
                                const file = await entry.getFile();
                                file.fileHandle = entry;
                                files.push(file);
                            } else if (entry.kind === 'directory') {
                                await walkDir(entry, depth + 1);
                            }
                        } catch (entryErr) {
                            console.warn('Bỏ qua mục không đọc được trong thư mục:', entry && entry.name, entryErr);
                        }
                    }
                }
                await walkDir(dirHandle, 0);
                if (files.length) {
                    await handleFiles(files);
                } else {
                    addBtnCancel();
                    if (typeof showToast === 'function') showToast('Thư mục không có tệp nhạc/video nào đọc được.', 'info', 3000);
                }
            } catch (err) {
                addBtnCancel();
                if (!err || err.name !== 'AbortError') {
                    console.error("Lỗi chọn thư mục bằng File System Access API:", err);
                    if (typeof showToast === 'function') showToast('Không đọc được thư mục: ' + (err && err.message ? err.message : String(err)), 'error', 3800);
                }
            }
        });



