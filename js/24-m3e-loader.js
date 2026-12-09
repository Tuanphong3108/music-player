/* Loading Indicator dạng biến đổi hình dạng (Material 3 Expressive):
   một khối đặc đổi liên tục giữa 7 hình (soft burst, cookie 9 cạnh, ngũ giác, pill, sunny, cookie 4 cạnh, oval) trong khi xoay.
   Thuần CSS (animate thuộc tính d / clip-path) nên dùng được cả trong cửa sổ PiP và các trang riêng.
   - <m3e-loader style="--m3e-size:40px"></m3e-loader>  (hoặc window.m3eLoaderSVG cho document khác)
   - window.m3eLoaderCSS: chuỗi CSS để chèn vào document khác (PiP) */
(function () {
    'use strict';
    const N = 72, TAU = Math.PI * 2;
    const lobes = (k, a, b) => t => a + b * Math.cos(k * t);
    const poly = (n, round) => t => {
        const s = TAU / n, m = ((t % s) + s) % s - s / 2;
        const r = Math.cos(Math.PI / n) / Math.cos(m);
        return r * (1 - round) + round;
    };
    const superEllipse = (a, b, p) => t => Math.pow(Math.pow(Math.abs(Math.cos(t)) / a, p) + Math.pow(Math.abs(Math.sin(t)) / b, p), -1 / p);
    const SHAPES = [
        lobes(10, .80, .13),                 // soft burst
        lobes(9, .86, .09),                  // cookie 9 cạnh
        t => poly(5, .55)(t - Math.PI / 2) * .96,   // ngũ giác bo tròn
        superEllipse(1, .5, 2.6),            // pill
        lobes(8, .82, .14),                  // sunny
        lobes(4, .82, .15),                  // cookie 4 cạnh
        superEllipse(1, .72, 2)              // oval
    ];
    function pts(fn, scale, cx, cy) {
        let out = [], max = 0;
        for (let i = 0; i < N; i++) max = Math.max(max, fn(i / N * TAU));
        for (let i = 0; i < N; i++) {
            const t = i / N * TAU, r = fn(t) / max * scale;
            out.push((cx + r * Math.cos(t)).toFixed(3) + ' ' + (cy + r * Math.sin(t)).toFixed(3));
        }
        return out;
    }
    const pathStr = (fn, scale, cx, cy) => 'M' + pts(fn, scale, cx, cy).join('L') + 'Z';
    function frames(prop, make) {
        const n = SHAPES.length, ease = 'animation-timing-function:cubic-bezier(.4,0,.2,1);';
        let s = '';
        for (let i = 0; i <= n; i++) s += (i / n * 100).toFixed(3) + '%{' + prop + ':' + make(SHAPES[i % n]) + ';' + ease + '}';
        return s;
    }
    const CSS =
        'm3e-loader,.m3e-ld-wrap{display:inline-block;width:var(--m3e-size,var(--md-circular-progress-size,40px));height:var(--m3e-size,var(--md-circular-progress-size,40px));color:var(--md-sys-color-primary,currentColor);vertical-align:middle;flex:none;}' +
        '.m3e-ld{display:block;width:100%;height:100%;animation:m3eSpin 4.2s linear infinite;}' +
        '.m3e-ld path{fill:currentColor;d:path("' + pathStr(SHAPES[0], 1, 0, 0) + '");animation:m3eMorph 4.2s infinite;}' +
        '.m3e-ptr-ico{display:block;width:26px;height:26px;}' +
        '.m3e-ptr-ico svg{display:block;width:100%;height:100%;}' +
        '.m3e-ptr-ico path{fill:currentColor;}' +
        '.m-ptr-ind.refreshing .m3e-ptr-ico{animation:m3eSpin 4.2s linear infinite;}' +
        '.m-ptr-ind.refreshing .m3e-ptr-ico path{d:path("' + pathStr(SHAPES[0], 1, 0, 0) + '");animation:m3eMorph 4.2s infinite;}' +
        '@keyframes m3eSpin{to{transform:rotate(720deg);}}' +
        '@keyframes m3eMorph{' + frames('d', f => 'path("' + pathStr(f, 1, 0, 0) + '")') + '}' +
        /* biến thể thay icon đang xoay (nút dịch lời, nút quét lại): hình 22px phủ lên glyph */
        '.m3e-icon-busy{position:relative;color:transparent!important;}' +
        '.m3e-icon-busy::after{content:"";position:absolute;inset:0;margin:auto;width:22px;height:22px;background:var(--md-sys-color-primary,#6750a4);' +
        'clip-path:path("' + pathStr(SHAPES[0], 8.7, 11, 11) + '");animation:m3eSpin 4.2s linear infinite,m3eClip 4.2s infinite;}' +
        '@keyframes m3eClip{' + frames('clip-path', f => 'path("' + pathStr(f, 8.7, 11, 11) + '")') + '}';
    const SVG = '<svg class="m3e-ld" viewBox="-1.27 -1.27 2.54 2.54" aria-hidden="true"><path/></svg>';
    // Hình ở vị trí t (0..SHAPES.length-1, có thể lẻ): nội suy bán kính giữa 2 hình kề nhau -> dùng cho kéo-để-làm-mới (biến đổi dần theo độ kéo)
    const NORM = SHAPES.map(fn => { let m = 0; for (let i = 0; i < N; i++) m = Math.max(m, fn(i / N * TAU)); return Array.from({ length: N }, (_, i) => fn(i / N * TAU) / m); });
    window.m3eMorphPath = function (t) {
        const n = SHAPES.length;
        t = Math.max(0, Math.min(n - 1, t));
        const i = Math.min(n - 2, Math.floor(t)), f = t - i;
        const e = f * f * (3 - 2 * f);
        let d = '';
        for (let k = 0; k < N; k++) {
            const r = NORM[i][k] * (1 - e) + NORM[i + 1][k] * e, a = k / N * TAU;
            d += (k ? 'L' : 'M') + (r * Math.cos(a)).toFixed(3) + ' ' + (r * Math.sin(a)).toFixed(3);
        }
        return d + 'Z';
    };
    window.m3eLoaderCSS = CSS;
    window.m3eLoaderSVG = SVG;
    function inject() {
        if (document.getElementById('m3e-loader-css')) return;
        const st = document.createElement('style');
        st.id = 'm3e-loader-css';
        st.textContent = CSS;
        (document.head || document.documentElement).appendChild(st);
    }
    inject();
    if (window.customElements && !customElements.get('m3e-loader')) {
        customElements.define('m3e-loader', class extends HTMLElement {
            connectedCallback() {
                if (!this.firstElementChild) this.innerHTML = SVG;
                if (!this.hasAttribute('role')) this.setAttribute('role', 'progressbar');
            }
        });
    }
})();
