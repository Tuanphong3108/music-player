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
            if (this._amp > 0 || ind) this._phase = (this._phase + (dt / 1000) * Math.PI * 2 * (ind ? 2 : 1)) % (Math.PI * 2);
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
            const cy = H / 2, x0 = 4 + STROKE / 2, x1 = W - 4 - STROKE / 2, L = x1 - x0;
            if (L <= 1) return;

            let segs = [];
            if (this.indeterminate) {
                const ms = now % CYCLE;
                // Line 1: head 0..750ms, tail 333..1183ms
                const h1 = L1_HEAD(clamp(ms / 750, 0, 1));
                const t1 = L1_TAIL(clamp((ms - 333) / 850, 0, 1));
                if (h1 - t1 > 0.004) segs.push([t1, h1]);
                // Line 2: head 1000..1567ms, tail 1267..1800ms
                const h2 = L2_HEAD(clamp((ms - 1000) / 567, 0, 1));
                const t2 = L2_TAIL(clamp((ms - 1267) / 533, 0, 1));
                if (h2 - t2 > 0.004) segs.push([t2, h2]);

                segs.sort((a, b) => a[0] - b[0]);
                // Khe mép-tới-mép chuẩn 4dp (GAP + STROKE khi lineCap='round')
                const gf = (GAP + STROKE) / L;
                for (let i = 1; i < segs.length; i++) {
                    const lo = segs[i - 1][1] + gf;
                    if (segs[i][0] < lo) segs[i][0] = lo;
                }
                segs = segs.filter(g => g[1] - g[0] > 0.006);
            } else if (this._shown > 0.001) {
                segs = [[0, Math.max(this._shown, 0.5 / L)]];
            }

            // Track: phần bù của các đoạn active, chừa khe mép-tới-mép đúng 4dp (GAP + STROKE)
            ctx.lineCap = 'round';
            ctx.lineWidth = STROKE;
            ctx.strokeStyle = colT;
            let cur = 0;
            const gapShift = GAP + STROKE;
            const trackTo = (a, b, gl, gr) => {
                const s = x0 + a * L + (gl ? gapShift : 0);
                const e = x0 + b * L - (gr ? gapShift : 0);
                if (e - s > 0.5) {
                    ctx.beginPath();
                    ctx.moveTo(s, cy);
                    ctx.lineTo(e, cy);
                    ctx.stroke();
                }
            };
            segs.forEach(sg => {
                if (sg[0] > cur) trackTo(cur, sg[0], cur > 0, true);
                cur = Math.max(cur, sg[1]);
            });
            if (cur < 1) trackTo(cur, 1, cur > 0, false);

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
                if (b - a < 0.5) return;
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
