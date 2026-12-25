// <wavy-progress> — Material 3 Expressive wavy linear progress indicator
// Spec (m3.material.io): track 4dp, wavelength 40dp (indeterminate: 20dp), amplitude 3dp, wave speed 40dp/s, gap 4dp (edge-to-edge), stop dot 4dp, round caps, 4dp side insets.
// Có thuộc tính `value` (0..1) → determinate; không có (hoặc "") → indeterminate (2-segment disjoint motion, 1800ms cycle).
// Màu: --wp-color (active + stop indicator = primary), --wp-track (track = secondary-container).
// Sóng tự phẳng mượt ở 0% / 100% và khi bật reduce-motion (app hoặc hệ thống).
(function () {
    const WL = 40, WL_IND = 20, AMP = 3, STROKE = 4, GAP = 4, DOT = 4, H = 12, CYCLE = 1800;
    const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

    // Cubic-bezier solver chuẩn cho 2 đoạn indeterminate của Material Components (LinearIndeterminateDisjointAnimatorDelegate)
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

    class WavyProgress extends HTMLElement {
        static get observedAttributes() { return ['value']; }
        constructor() {
            super();
            this._cv = null;
            this._raf = 0;
            this._amp = 0;
            this._phase = 0;
            this._last = 0;
            this._shown = 0;
            this._onVis = () => { if (!document.hidden) this._kick(); };
        }
        connectedCallback() {
            if (!this._cv) {
                this.style.display = this.style.display || 'block';
                this._cv = document.createElement('canvas');
                this._cv.style.cssText = 'display:block;width:100%;height:' + H + 'px;pointer-events:none';
                this.appendChild(this._cv);
                this.setAttribute('role', 'progressbar');
            }
            this.attributeChangedCallback();
            if (!this._ro) this._ro = new ResizeObserver(() => this._kick());
            this._ro.observe(this);
            document.addEventListener('visibilitychange', this._onVis);
            this._kick();
        }
        disconnectedCallback() {
            cancelAnimationFrame(this._raf);
            this._raf = 0;
            this._last = 0;
            if (this._ro) this._ro.disconnect();
            document.removeEventListener('visibilitychange', this._onVis);
        }
        attributeChangedCallback() {
            if (this._cv) {
                this.setAttribute('aria-valuemin', '0');
                this.setAttribute('aria-valuemax', '100');
                if (this.indeterminate) this.removeAttribute('aria-valuenow');
                else this.setAttribute('aria-valuenow', String(Math.round(clamp(+this.getAttribute('value'), 0, 1) * 100)));
            }
            this._kick();
        }
        get indeterminate() { const v = this.getAttribute('value'); return v === null || v === '' || isNaN(+v); }
        _kick() { if (!this._raf && this.isConnected) this._raf = requestAnimationFrame(t => this._frame(t)); }
        _isReducedMotion() {
            return document.documentElement.classList.contains('reduce-motion');
        }
        _frame(now) {
            this._raf = 0;
            if (!this.isConnected || document.hidden || !this._cv.getClientRects().length) { this._last = 0; return; }
            const dt = Math.min(64, now - (this._last || now));
            this._last = now;
            const reduce = this._isReducedMotion();
            const ind = this.indeterminate;
            const target = ind ? 0 : clamp(+this.getAttribute('value'), 0, 1);
            if (!ind) {
                this._shown += (target - this._shown) * (1 - Math.exp(-dt / 90));
                if (Math.abs(target - this._shown) < 0.0005) this._shown = target;
            }
            // Phẳng mượt ở 0-10% và 95-100%, uốn sóng ở khoảng giữa (10%..95%)
            const wavy = ind || (this._shown > 0.10 && this._shown < 0.95);
            const ta = (!reduce && wavy) ? 1 : 0;
            this._amp += (ta - this._amp) * (1 - Math.exp(-dt / 140));
            if (Math.abs(ta - this._amp) < 0.004) this._amp = ta;
            // Wave speed = 40dp/s (1 bước sóng / giây), tiếp tục uốn lượn liên tục như thanh seek
            if (this._amp > 0 || ind) this._phase = (this._phase + (dt / 1000) * Math.PI * 2 * 1) % (Math.PI * 2);
            this._draw(now);
            const moving = ind || this._amp > 0.004 || ta > 0.004 || Math.abs(this._shown - target) > 0.001;
            if (moving) this._raf = requestAnimationFrame(t => this._frame(t));
            else this._last = 0;
        }
        _draw(now) {
            const cv = this._cv, W = cv.clientWidth;
            if (!W) return;
            const dpr = window.devicePixelRatio || 1;
            if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) {
                cv.width = Math.round(W * dpr);
                cv.height = Math.round(H * dpr);
            }
            const ctx = cv.getContext('2d');
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx.clearRect(0, 0, W, H);
            const cs = getComputedStyle(this);
            const colA = cs.getPropertyValue('--wp-color').trim() || cs.getPropertyValue('--md-sys-color-primary').trim() || '#d0bcff';
            const colT = cs.getPropertyValue('--wp-track').trim() || cs.getPropertyValue('--md-sys-color-secondary-container').trim() || 'rgba(255,255,255,.18)';
            const cy = H / 2;
            if (document.documentElement.classList.contains('md1')) {
                const isDark = document.documentElement.classList.contains('theme-dark');
                const accent = cs.getPropertyValue('--md-sys-color-secondary').trim() || (isDark ? '#FF80AB' : '#FF4081');
                const track = isDark ? 'rgba(255,255,255,0.2)' : 'rgba(63,81,181,0.22)';
                ctx.lineCap = 'butt';
                ctx.lineWidth = 4;
                ctx.strokeStyle = track;
                ctx.beginPath(); ctx.moveTo(0, cy); ctx.lineTo(W, cy); ctx.stroke();
                ctx.strokeStyle = accent;
                if (this.indeterminate) {
                    const t = (now % 1400) / 1400;
                    const s = Math.max(0, (t < 0.5 ? t * 0.7 : 0.35 + (t - 0.5) * 1.3) - 0.1);
                    const e = Math.min(1, t < 0.5 ? t * 1.7 : 0.85 + (t - 0.5) * 0.5);
                    ctx.beginPath(); ctx.moveTo(s * W, cy); ctx.lineTo(e * W, cy); ctx.stroke();
                } else if (this._shown > 0.001) {
                    ctx.beginPath(); ctx.moveTo(0, cy); ctx.lineTo(this._shown * W, cy); ctx.stroke();
                }
                return;
            }
            const x0 = 4 + STROKE / 2, x1 = W - 4 - STROKE / 2, L = x1 - x0;
            if (L <= 1) return;

            let segs = [];
            if (this.indeterminate) {
                const ms = now % IND_CYCLE;
                const h1 = lerpTbl(IND_H1, ms), t1 = lerpTbl(IND_T1, ms);
                if (ms < 1170 && h1 - t1 > 0.0005) segs.push([t1, h1]);
                const h2 = lerpTbl(IND_H2, ms), t2 = lerpTbl(IND_T2, ms);
                if (ms >= 680 && ms < 1670 && h2 - t2 > 0.0005) segs.push([t2, h2]);

                segs.sort((a, b) => a[0] - b[0]);
                // Khe mép-tới-mép chuẩn 4dp (GAP + STROKE khi lineCap='round')
                const gf = (GAP + STROKE) / L;
                for (let i = 1; i < segs.length; i++) {
                    const lo = segs[i - 1][1] + gf;
                    if (segs[i][0] < lo) segs[i][0] = lo;
                }
                segs = segs.filter(g => g[1] - g[0] > 0.0005);
            } else if (this._shown > 0.001) {
                segs = [[0, Math.max(this._shown, 0.5 / L)]];
            }

            // Track: phần bù của các đoạn active, chừa khe mép-tới-mép đúng 4dp (GAP + STROKE)
            ctx.lineCap = 'round';
            ctx.lineWidth = STROKE;
            ctx.strokeStyle = colT;
            let cur = 0;
            const gapShift = GAP + STROKE;
            // Đoạn active quá ngắn (mới nhú / sắp tắt) thì khe với track hẹp lại cho tới khi đủ dài (đo từ video: ~2px → 7px trong ~100ms)
            const gapOf = (sg) => this.indeterminate ? gapShift * clamp(((sg[1] - sg[0]) * L + 2) / 10, 0.3, 1) : gapShift;
            const trackTo = (a, b, gl, gr, gSeg, hSeg) => {
                const s = x0 + a * L + (gl ? gapOf(gSeg) : 0);
                const e = x0 + b * L - (gr ? gapOf(hSeg) : 0);
                if (e - s > 0.5) {
                    ctx.beginPath();
                    ctx.moveTo(s, cy);
                    ctx.lineTo(e, cy);
                    ctx.stroke();
                }
            };
            let prevSg = null;
            segs.forEach(sg => {
                if (sg[0] > cur) trackTo(cur, sg[0], cur > 0, true, prevSg, sg);
                cur = Math.max(cur, sg[1]);
                prevSg = sg;
            });
            if (cur < 1) trackTo(cur, 1, cur > 0, false, prevSg, null);

            // Stop indicator (chấm dừng 4dp màu primary ở cuối track — chỉ cho determinate, ẩn khi active tiến sát)
            if (!this.indeterminate) {
                const activeRight = segs.length ? (x0 + segs[segs.length - 1][1] * L) : -Infinity;
                if (activeRight + STROKE / 2 < x1 - DOT / 2 - 1) {
                    ctx.fillStyle = colA;
                    ctx.beginPath();
                    ctx.arc(x1, cy, DOT / 2, 0, Math.PI * 2);
                    ctx.fill();
                }
            }

            // Active wavy indicator
            ctx.strokeStyle = colA;
            segs.forEach(sg => {
                const a = x0 + sg[0] * L, b = x0 + sg[1] * L;
                if (b - a < (this.indeterminate ? 0.05 : 0.5)) return;
                const amp = AMP * this._amp;
                const ind = this.indeterminate;
                const wl = ind ? WL_IND : WL;
                ctx.beginPath();
                if (amp < 0.05) {
                    ctx.moveTo(a, cy);
                    ctx.lineTo(b, cy);
                } else {
                    // Indeterminate: sóng giữ nguyên biên độ tới sát hai đầu (đoạn ngắn hiện đúng một khúc sóng), không vuốt phẳng đầu mút
                    const tp = (ind ? 0 : 8);
                    let last = a;
                    for (let px = a; px <= b; px += 1.5) {
                        last = px;
                        const edge = tp ? Math.max(0, Math.min(1, (px - a) / tp, (b - px) / tp)) : 1;
                        const y = cy + Math.sin((px / wl) * Math.PI * 2 + this._phase) * amp * edge;
                        if (px === a) ctx.moveTo(px, y); else ctx.lineTo(px, y);
                    }
                    const yb = cy + Math.sin((b / wl) * Math.PI * 2 + this._phase) * amp * (tp ? 0 : 1);
                    if (b > last) ctx.lineTo(b, yb);
                }
                ctx.stroke();
            });
        }
    }
    if (!customElements.get('wavy-progress')) customElements.define('wavy-progress', WavyProgress);
})();
