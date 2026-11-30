// <wavy-progress> — Material 3 Expressive wavy linear progress indicator
// Spec: track 4dp, wavelength 40dp, amplitude 3dp, gap 4dp, stop dot 4dp, round caps.
// Có thuộc tính `value` (0..1) → determinate; không có (hoặc "") → indeterminate (không có %).
// Theo spec M3E: active + stop indicator = primary, track = secondary container; stop indicator chỉ cho determinate; inset 4dp hai bên; đặt aria-label khi dùng.
// Màu: --wp-color (active), --wp-track (track). Sóng phẳng dần khi ≤5% hoặc ≥98% (theo MD3E), reduce-motion thì phẳng.
(function () {
    const WL = 40, AMP = 3, STROKE = 4, GAP = 4, DOT = 4, H = 12, CYCLE = 2200;
    const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
    const easeOut = t => 1 - Math.pow(1 - t, 3), easeIn = t => t * t * t;
    class WavyProgress extends HTMLElement {
        static get observedAttributes() { return ['value']; }
        constructor() { super(); this._cv = null; this._raf = 0; this._amp = 0; this._phase = 0; this._last = 0; this._shown = 0; }
        connectedCallback() {
            if (!this._cv) {
                this.style.display = this.style.display || 'block';
                this._cv = document.createElement('canvas');
                this._cv.style.cssText = 'display:block;width:100%;height:' + H + 'px;pointer-events:none';
                this.appendChild(this._cv);
                this.setAttribute('role', 'progressbar'); this.attributeChangedCallback();
                this._ro = new ResizeObserver(() => this._kick());
                this._ro.observe(this);
            }
            this._kick();
        }
        disconnectedCallback() { cancelAnimationFrame(this._raf); this._raf = 0; }
        attributeChangedCallback() {
            if (this._cv) {
                this.setAttribute('aria-valuemin', '0'); this.setAttribute('aria-valuemax', '100');
                if (this.indeterminate) this.removeAttribute('aria-valuenow'); else this.setAttribute('aria-valuenow', String(Math.round(clamp(+this.getAttribute('value'), 0, 1) * 100)));
            }
            this._kick();
        }
        get indeterminate() { const v = this.getAttribute('value'); return v === null || v === '' || isNaN(+v); }
        _kick() { if (!this._raf && this.isConnected) this._raf = requestAnimationFrame(t => this._frame(t)); }
        _frame(now) {
            this._raf = 0;
            if (!this.isConnected || document.hidden || !this._cv.offsetParent) { this._last = 0; return; }
            const dt = Math.min(64, now - (this._last || now)); this._last = now;
            const reduce = document.documentElement.classList.contains('reduce-motion');
            const ind = this.indeterminate;
            const target = +this.getAttribute('value');
            if (!ind) this._shown += (clamp(target, 0, 1) - this._shown) * (1 - Math.exp(-dt / 90));
            const wavy = ind || (this._shown > 0.05 && this._shown < 0.98);
            const ta = (wavy && !reduce) ? 1 : 0;
            this._amp += (ta - this._amp) * (1 - Math.exp(-dt / 140));
            if (Math.abs(ta - this._amp) < .004) this._amp = ta;
            this._phase += (dt / 1000) * Math.PI * 2;
            this._draw(now);
            if (ind || this._amp !== ta || Math.abs(this._shown - clamp(target, 0, 1)) > .001) this._raf = requestAnimationFrame(t => this._frame(t));
            else this._last = 0;
        }
        _draw(now) {
            const cv = this._cv, W = cv.clientWidth; if (!W) return;
            const dpr = window.devicePixelRatio || 1;
            if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
            const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
            const cs = getComputedStyle(this);
            const colA = cs.getPropertyValue('--wp-color').trim() || cs.getPropertyValue('--md-sys-color-primary').trim() || '#d0bcff';
            const colT = cs.getPropertyValue('--wp-track').trim() || cs.getPropertyValue('--md-sys-color-secondary-container').trim() || 'rgba(255,255,255,.18)';
            const cy = H / 2, x0 = 4 + STROKE / 2, x1 = W - 4 - STROKE / 2, L = x1 - x0;
            let segs = [];
            if (this.indeterminate) {
                const u0 = (now % CYCLE) / CYCLE;
                // Mỗi đoạn trượt từ trái sang phải, dài ra rồi ngắn lại (grow/shrink), phần còn lại là track
                const ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
                [0, .5].forEach(off => {
                    const u = (u0 + off) % 1;
                    const len = .12 + .26 * Math.sin(Math.PI * u);
                    const head = (1 + .38) * ease(u) - .0, tail = head - len;
                    const h = clamp(head, 0, 1), t = clamp(tail, 0, 1);
                    if (h - t > .004) segs.push([t, h]);
                });
                segs.sort((a, b) => a[0] - b[0]);
                const gf = (GAP * 2 + STROKE) / L; // chừa khe giữa các đoạn
                for (let i = 1; i < segs.length; i++) { const lo = segs[i - 1][1] + gf; if (segs[i][0] < lo) segs[i][0] = lo; }
                segs = segs.filter(g => g[1] - g[0] > .01);
            } else if (this._shown > .001) segs = [[0, Math.max(this._shown, .5 / L)]];
            // track: phần bù, chừa khe GAP ở hai đầu tiếp giáp đoạn active
            ctx.lineCap = 'round'; ctx.lineWidth = STROKE; ctx.strokeStyle = colT;
            let cur = 0;
            const trackTo = (a, b, gl, gr) => {
                const s = x0 + a * L + (gl ? GAP + STROKE / 2 : 0), e = x0 + b * L - (gr ? GAP + STROKE / 2 : 0);
                if (e - s > 0.5) { ctx.beginPath(); ctx.moveTo(s, cy); ctx.lineTo(e, cy); ctx.stroke(); }
            };
            segs.forEach(sg => { if (sg[0] > cur) trackTo(cur, sg[0], cur > 0, true); cur = Math.max(cur, sg[1]); });
            if (cur < 1) trackTo(cur, 1, cur > 0, false);
            // chấm dừng ở cuối track (chỉ khi cuối track hiển thị)
            if (!this.indeterminate && (!segs.length || segs[segs.length - 1][1] < .985)) { ctx.fillStyle = colA; ctx.beginPath(); ctx.arc(x1, cy, DOT / 2, 0, Math.PI * 2); ctx.fill(); }
            // active wavy
            ctx.strokeStyle = colA;
            segs.forEach(sg => {
                const a = x0 + sg[0] * L, b = x0 + sg[1] * L;
                if (b - a < .5) return;
                const amp = AMP * this._amp * Math.min(1, (b - a) / 30);
                ctx.beginPath();
                for (let px = a; px <= b; px += 1.5) {
                    const edge = Math.min(1, (px - a) / 8, (b - px) / 8);
                    const y = cy + Math.sin((px / WL) * Math.PI * 2 - this._phase) * amp * Math.max(0, edge);
                    if (px === a) ctx.moveTo(px, y); else ctx.lineTo(px, y);
                }
                ctx.lineTo(b, cy); ctx.stroke();
            });
        }
    }
    if (!customElements.get('wavy-progress')) customElements.define('wavy-progress', WavyProgress);
})();
