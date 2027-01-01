/* Loading Indicator dạng biến đổi hình dạng (Material 3 Expressive), dựng lại theo từng khung hình của bản gốc:
   một khối đặc đổi lần lượt 7 hình (soft burst, cookie 9 cạnh, ngũ giác, pill, sunny, cookie 4 cạnh, oval) rồi quay về soft burst.
   - Mỗi hình giữ ~667ms (7 hình = 4,667ms, khớp bản gốc 70 khung / 15fps); biến đổi bằng spring có overshoot (ζ=0,6, ω=√200) nên khối phình nhẹ khi đổi hình.
   - Cả khối quay đều 360° mỗi vòng 4,667ms và xoay nhanh thêm 1 vòng mỗi lần đổi hình.
   - Hồ sơ bán kính của 7 hình lấy trực tiếp từ các khung hình giữ của GIF gốc (đã gióng theo trục đối xứng, chuẩn hoá theo hình lớn nhất).
   Thuần CSS (animate thuộc tính d / clip-path) nên dùng được cả trong cửa sổ PiP và các trang riêng.
   - <m3e-loader style="--m3e-size:40px"></m3e-loader>  (hoặc window.m3eLoaderSVG cho document khác)
   - window.m3eLoaderCSS: chuỗi CSS để chèn vào document khác (PiP) */
(function () {
    'use strict';
    const TAU = Math.PI * 2;
    const PROFILES = [
        [0.876,0.846,0.761,0.701,0.694,0.746,0.831,0.874,0.856,0.779,0.709,0.692,0.732,0.814,0.871,0.865,0.797,0.719,0.691,0.72,0.797,0.865,0.87,0.813,0.732,0.692,0.709,0.779,0.857,0.875,0.833,0.746,0.695,0.701,0.762,0.846,0.876,0.846,0.761,0.701,0.694,0.746,0.831,0.874,0.856,0.779,0.709,0.692,0.732,0.814,0.871,0.865,0.797,0.719,0.691,0.72,0.797,0.865,0.87,0.813,0.732,0.692,0.709,0.779,0.857,0.875,0.833,0.746,0.695,0.701,0.762,0.846],
        [0.863,0.855,0.835,0.804,0.79,0.803,0.834,0.856,0.863,0.855,0.835,0.804,0.79,0.803,0.834,0.856,0.863,0.855,0.835,0.804,0.79,0.803,0.834,0.856,0.863,0.855,0.835,0.804,0.79,0.803,0.834,0.856,0.863,0.855,0.835,0.804,0.79,0.803,0.834,0.856,0.863,0.855,0.835,0.804,0.79,0.803,0.834,0.856,0.863,0.855,0.835,0.804,0.79,0.803,0.834,0.856,0.863,0.855,0.835,0.804,0.79,0.803,0.834,0.856,0.863,0.855,0.835,0.804,0.79,0.803,0.834,0.856],
        [0.865,0.858,0.839,0.811,0.787,0.77,0.757,0.753,0.755,0.764,0.78,0.8,0.828,0.854,0.863,0.864,0.849,0.822,0.796,0.776,0.762,0.754,0.752,0.76,0.773,0.791,0.816,0.843,0.86,0.864,0.856,0.833,0.806,0.784,0.766,0.755,0.752,0.755,0.767,0.783,0.805,0.834,0.856,0.864,0.862,0.845,0.816,0.791,0.773,0.76,0.753,0.753,0.762,0.776,0.796,0.822,0.849,0.862,0.863,0.853,0.828,0.8,0.78,0.763,0.754,0.752,0.757,0.768,0.788,0.811,0.838,0.859],
        [0.86,0.856,0.853,0.851,0.843,0.841,0.832,0.822,0.812,0.801,0.79,0.777,0.765,0.749,0.737,0.721,0.708,0.699,0.697,0.697,0.709,0.718,0.734,0.752,0.765,0.777,0.789,0.801,0.813,0.824,0.83,0.836,0.848,0.852,0.861,0.858,0.86,0.856,0.853,0.851,0.843,0.841,0.832,0.822,0.812,0.801,0.79,0.777,0.765,0.749,0.737,0.721,0.708,0.699,0.697,0.697,0.709,0.718,0.734,0.752,0.765,0.777,0.789,0.801,0.813,0.824,0.83,0.836,0.848,0.852,0.861,0.858],
        [0.856,0.84,0.794,0.757,0.729,0.73,0.757,0.795,0.838,0.856,0.84,0.794,0.757,0.729,0.73,0.757,0.795,0.838,0.856,0.84,0.794,0.757,0.729,0.73,0.757,0.795,0.838,0.856,0.84,0.794,0.757,0.729,0.73,0.757,0.795,0.838,0.856,0.84,0.794,0.757,0.729,0.73,0.757,0.795,0.838,0.856,0.84,0.794,0.757,0.729,0.73,0.757,0.795,0.838,0.856,0.84,0.794,0.757,0.729,0.73,0.757,0.795,0.838,0.856,0.84,0.794,0.757,0.729,0.73,0.757,0.795,0.838],
        [0.977,0.972,0.958,0.935,0.899,0.851,0.8,0.753,0.727,0.72,0.727,0.755,0.802,0.855,0.899,0.932,0.957,0.972,0.977,0.972,0.958,0.935,0.899,0.851,0.8,0.753,0.727,0.72,0.727,0.755,0.802,0.855,0.899,0.932,0.957,0.972,0.977,0.972,0.958,0.935,0.899,0.851,0.8,0.753,0.727,0.72,0.727,0.755,0.802,0.855,0.899,0.932,0.957,0.972,0.977,0.972,0.958,0.935,0.899,0.851,0.8,0.753,0.727,0.72,0.727,0.755,0.802,0.855,0.899,0.932,0.957,0.972],
        [1,0.992,0.983,0.956,0.925,0.893,0.861,0.828,0.796,0.77,0.744,0.72,0.698,0.682,0.669,0.658,0.651,0.649,0.648,0.65,0.654,0.662,0.669,0.685,0.7,0.722,0.741,0.768,0.798,0.827,0.858,0.89,0.924,0.957,0.976,0.993,1,0.992,0.983,0.956,0.925,0.893,0.861,0.828,0.796,0.77,0.744,0.72,0.698,0.682,0.669,0.658,0.651,0.649,0.648,0.65,0.654,0.662,0.669,0.685,0.7,0.722,0.741,0.768,0.798,0.827,0.858,0.89,0.924,0.957,0.976,0.993]
    ];
    const N = PROFILES[0].length;           // số điểm trên mỗi hình
    const n = PROFILES.length;              // 7 hình
    const LOOP_MS = 4667, STEP_MS = LOOP_MS / n;

    // Spring (ζ=0,6; ω=√200 rad/s) đi từ 0 -> 1 với overshoot ~9,5%
    const W = Math.sqrt(200), Z = 0.6, WD = W * Math.sqrt(1 - Z * Z);
    const spring = t => 1 - Math.exp(-Z * W * t) * (Math.cos(WD * t) + (Z * W / WD) * Math.sin(WD * t));
    const SAMPLES = [0, .04, .08, .12, .16, .21, .27, .34, .44];   // giây trong mỗi bước (phần còn lại là giữ nguyên hình)

    function radii(i, j, p) {               // nội suy hình i -> j theo tiến độ p (p có thể > 1 = overshoot)
        const a = PROFILES[i % n], b = PROFILES[j % n], out = new Array(N);
        for (let k = 0; k < N; k++) out[k] = Math.max(0.05, a[k] + (b[k] - a[k]) * p);
        return out;
    }
    function pathOf(r, scale, cx, cy) {     // đường cong Catmull-Rom (Bézier) qua các điểm: mượt, không lộ cạnh; số lệnh cố định nên nội suy d:path được
        const dg = scale > 2 ? 1 : 3, P = new Array(N);
        for (let k = 0; k < N; k++) {
            const t = k / N * TAU;
            P[k] = [cx + r[k] * scale * Math.cos(t), cy + r[k] * scale * Math.sin(t)];
        }
        const f = v => v.toFixed(dg);
        let d = 'M' + f(P[0][0]) + ' ' + f(P[0][1]);
        for (let k = 0; k < N; k++) {
            const p0 = P[(k + N - 1) % N], p1 = P[k], p2 = P[(k + 1) % N], p3 = P[(k + 2) % N];
            d += 'C' + f(p1[0] + (p2[0] - p0[0]) / 6) + ' ' + f(p1[1] + (p2[1] - p0[1]) / 6) + ' ' + f(p2[0] - (p3[0] - p1[0]) / 6) + ' ' + f(p2[1] - (p3[1] - p1[1]) / 6) + ' ' + f(p2[0]) + ' ' + f(p2[1]);
        }
        return d + 'Z';
    }
    function frames(prop, scale, cx, cy) {
        let s = '';
        const lin = 'animation-timing-function:linear;';
        for (let i = 0; i < n; i++) {
            SAMPLES.forEach(function (ts) {
                const pct = ((i + ts * 1000 / STEP_MS) / n * 100).toFixed(3);
                s += pct + '%{' + prop + ':path("' + pathOf(radii(i, i + 1, spring(ts)), scale, cx, cy) + '");' + lin + '}';
            });
        }
        s += '100%{' + prop + ':path("' + pathOf(PROFILES[0], scale, cx, cy) + '");}';
        return s;
    }
    // Quay: đều 360°/vòng + mỗi lần đổi hình khối xoay nhanh thêm 1 vòng (theo cùng spring, nên cũng nảy nhẹ khi dừng)
    const SPIN_T = [0, .03, .06, .09, .12, .16, .2, .25, .31, .38, .46, .55];
    function spinFrames() {
        let s = '';
        for (let i = 0; i < n; i++) {
            SPIN_T.forEach(function (ts) {
                const t = i * STEP_MS + ts * 1000;
                const ang = 360 * t / LOOP_MS + 360 * (i + spring(ts));
                s += ((t / LOOP_MS) * 100).toFixed(3) + '%{transform:rotate(' + ang.toFixed(1) + 'deg);animation-timing-function:linear;}';
            });
        }
        return s + '100%{transform:rotate(' + (360 + 360 * n) + 'deg);}';
    }
    const D0 = pathOf(PROFILES[0], 1, 0, 0);
    const CSS =
        'm3e-loader,.m3e-ld-wrap{display:inline-block;width:var(--m3e-size,var(--md-circular-progress-size,40px));height:var(--m3e-size,var(--md-circular-progress-size,40px));color:var(--md-sys-color-primary,currentColor);vertical-align:middle;flex:none;}' +
        '.m3e-ld{display:block;width:100%;height:100%;animation:m3eSpin ' + LOOP_MS + 'ms linear infinite;}' +
        '.m3e-ld path{fill:currentColor;d:path("' + D0 + '");animation:m3eMorph ' + LOOP_MS + 'ms linear infinite;}' +
        '.m3e-ptr-ico{display:block;width:26px;height:26px;}' +
        '.m3e-ptr-ico svg{display:block;width:100%;height:100%;}' +
        '.m3e-ptr-ico path{fill:currentColor;}' +
        '.m-ptr-ind.refreshing .m3e-ptr-ico{animation:m3eSpin ' + LOOP_MS + 'ms linear infinite;}' +
        '.m-ptr-ind.refreshing .m3e-ptr-ico path{d:path("' + D0 + '");animation:m3eMorph ' + LOOP_MS + 'ms linear infinite;}' +
        '@keyframes m3eSpin{' + spinFrames() + '}' +
        '@keyframes m3eMorph{' + frames('d', 1, 0, 0) + '}' +
        /* biến thể thay icon đang xoay (nút dịch lời, nút quét lại): hình 22px phủ lên glyph */
        '.m3e-icon-busy{position:relative;color:transparent!important;}' +
        '.m3e-icon-busy::after{content:"";position:absolute;inset:0;margin:auto;width:22px;height:22px;background:var(--md-sys-color-primary,#6750a4);' +
        'clip-path:path("' + pathOf(PROFILES[0], 9.2, 11, 11) + '");animation:m3eSpin ' + LOOP_MS + 'ms linear infinite,m3eClip ' + LOOP_MS + 'ms linear infinite;}' +
        '@keyframes m3eClip{' + frames('clip-path', 9.2, 11, 11) + '}' +
        '@media (prefers-reduced-motion:reduce){.m3e-ld,.m3e-ld path{animation-duration:' + (LOOP_MS * 2) + 'ms;}}';
    const SVG = '<svg class="m3e-ld" viewBox="-1.2 -1.2 2.4 2.4" aria-hidden="true"><path/></svg>';
    // Hình ở vị trí t (0..n-1, có thể lẻ): nội suy bán kính giữa 2 hình kề nhau -> dùng cho kéo-để-làm-mới (biến đổi dần theo độ kéo)
    window.m3eMorphPath = function (t) {
        t = Math.max(0, Math.min(n - 1, t));
        const i = Math.min(n - 2, Math.floor(t)), f = t - i;
        const e = f * f * (3 - 2 * f);
        return pathOf(radii(i, i + 1, e), 1, 0, 0);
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
