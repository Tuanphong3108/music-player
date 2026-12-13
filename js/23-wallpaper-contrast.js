// Hình nền tùy chỉnh: chữ nằm trực tiếp trên nền (không thuộc nút / hộp) tự đổi sáng hoặc tối theo vùng ảnh phía dưới.
(function () {
    const root = document.documentElement;
    const W = 90;
    let map = null, mw = 0, mh = 0, mapKey = '', img = null, timer = null, last = 0, lastBars = '';
    const orig = new WeakMap();
    const SKIP = 'input, textarea, select, option, svg, script, style, #custom-wallpaper, .material-symbols-rounded, .material-symbols-outlined, .material-icons';   // icon giữ nguyên màu chủ đạo

    const ctx2d = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    function rgba(css) {
        const m = /^rgba?\(([^)]+)\)/.exec(css);
        if (m) { const v = m[1].split(/[ ,\/]+/).map(parseFloat); return [v[0], v[1], v[2], v.length > 3 ? v[3] : 1]; }
        const c = ctx2d.canvas; c.width = c.height = 1;
        ctx2d.fillStyle = '#000'; ctx2d.fillStyle = css; ctx2d.fillRect(0, 0, 1, 1);
        const d = ctx2d.getImageData(0, 0, 1, 1).data;
        return [d[0], d[1], d[2], d[3] / 255];
    }
    const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    const lum = (r, g, b) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    const ratio = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

    // dựng bản thu nhỏ của đúng thứ đang hiện: màu nền + ảnh (cover, theo độ mờ)
    async function buildMap() {
        const layer = document.getElementById('custom-wallpaper');
        const imgEl = layer && layer.querySelector('.wp-img');
        const m = layer && /url\("?(.*?)"?\)/.exec(layer.style.backgroundImage);
        const src = (layer && layer.dataset.wpSrc) || (imgEl && imgEl.getAttribute('src')) || (m && m[1]) || '';
        if (!src) return false;
        const r = layer.getBoundingClientRect();
        if (!r.width || !r.height) return false;
        const surface = getComputedStyle(root).backgroundColor, op = parseFloat(layer.style.opacity);
        const h = Math.max(1, Math.round(W * r.height / r.width));
        const key = [src, surface, op, h].join('|');
        if (key === mapKey) return true;
        if (!img || img.src !== src) { img = new Image(); img.src = src; }
        await img.decode();
        const cv = document.createElement('canvas'); cv.width = W; cv.height = h;
        const g = cv.getContext('2d', { willReadFrequently: true });
        g.fillStyle = surface; g.fillRect(0, 0, W, h);
        const s = Math.max(W / img.naturalWidth, h / img.naturalHeight), dw = img.naturalWidth * s, dh = img.naturalHeight * s;
        g.globalAlpha = isNaN(op) ? 0.6 : op;
        g.drawImage(img, (W - dw) / 2, (h - dh) / 2, dw, dh);
        map = g.getImageData(0, 0, W, h).data; mw = W; mh = h; mapKey = key;
        return true;
    }
    // độ sáng trung bình của vùng nền sau một hình chữ nhật trên màn hình
    function under(r, box) {
        const cl = (v, n) => Math.max(0, Math.min(n - 1, v));
        const x0 = cl(Math.floor((r.left - box.left) / box.width * mw), mw), x1 = cl(Math.floor((r.right - box.left) / box.width * mw), mw);
        const y0 = cl(Math.floor((r.top - box.top) / box.height * mh), mh), y1 = cl(Math.floor((r.bottom - box.top) / box.height * mh), mh);
        let sum = 0, n = 0;
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const i = (y * mw + x) * 4; sum += lum(map[i], map[i + 1], map[i + 2]); n++; }
        return sum / n;
    }
    // chữ có nằm trong nút / hộp có nền riêng không
    function boxed(el, cache) {
        if (!el || el === document.body || el === root) return false;
        let v = cache.get(el);
        if (v === undefined) {
            if (el.matches(SKIP) || el.matches('.visual-stage, #m-lyric-panel, .lyric-overlay, .playlist-card') || el.tagName.startsWith('MD-')) v = true;   // khung có ảnh / video riêng: giữ màu chủ đạo
            else {
                const cs = getComputedStyle(el);
                v = rgba(cs.backgroundColor)[3] >= 0.35 || cs.backgroundImage !== 'none' || boxed(el.parentElement, cache);
            }
            cache.set(el, v);
        }
        return v;
    }
    function clearAll() { document.querySelectorAll('[data-wpc],[data-wpci]').forEach((e) => { e.removeAttribute('data-wpc'); e.removeAttribute('data-wpci'); }); }
    function bars(box) {
        const AB = window.AndroidBridge;
        if (!AB || !AB.setBarIcons) return;
        let v = ['', ''];
        if (box && root.classList.contains('e2e')) {
            const cache = new Map(), W2 = window.innerWidth, H = window.innerHeight;
            v = [12, H - 12].map((y) => {
                const hit = document.elementFromPoint(W2 / 2, y);
                if (hit && boxed(hit, cache)) return '';   // thanh đang nằm trên một bề mặt đặc: theo theme như cũ
                return under({ left: 0, right: W2, top: y - 10, bottom: y + 10 }, box) > 0.18 ? 'light' : 'dark';
            });
        }
        if (v.join() !== lastBars) { lastBars = v.join(); AB.setBarIcons(v[0], v[1]); }
    }
    async function scan() {
        last = Date.now();
        if (!root.classList.contains('has-wallpaper')) { clearAll(); mapKey = ''; bars(null); return; }
        if (!(await buildMap())) return;
        const box = document.getElementById('custom-wallpaper').getBoundingClientRect();
        const cache = new Map(), seen = new Set(), H = window.innerHeight, Wv = window.innerWidth;
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        const range = document.createRange();
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            const el = node.parentElement;
            if (!el || seen.has(el) || !node.nodeValue.trim()) continue;
            seen.add(el);
            range.selectNodeContents(node);
            const r = range.getBoundingClientRect();
            if (!r.width || !r.height || r.bottom <= 0 || r.top >= H || r.right <= 0 || r.left >= Wv) continue;
            if (boxed(el, cache)) { el.removeAttribute('data-wpc'); continue; }
            if (!el.hasAttribute('data-wpc')) orig.set(el, getComputedStyle(el).color);
            const c = rgba(orig.get(el) || getComputedStyle(el).color);
            if (c[3] === 0) continue;
            const bg = under(r, box);
            const wasT = el.getAttribute('data-wpc');
            if (ratio(lum(c[0], c[1], c[2]), bg) >= (wasT ? 5.4 : 4.5)) { if (wasT) el.removeAttribute('data-wpc'); continue; }   // có độ trễ để không nháy
            const want = ratio(1, bg) >= ratio(0.01, bg) ? 'light' : 'dark';
            if (el.getAttribute('data-wpc') !== want) el.setAttribute('data-wpc', want);
        }
        // Icon: đặt thuộc tính lên phần tử CHA (data-wpci) vì JS của app hay thay mới thẻ icon (vd. tai nghe), gắn lên icon sẽ bị nháy.
        // Icon cạnh chữ đã đổi màu -> theo chữ; icon đứng riêng giữ màu chủ đạo, trừ khi chìm vào nền (tương phản < 3, có độ trễ)
        const seenPar = new Set();
        document.querySelectorAll('.material-symbols-rounded, .material-symbols-outlined').forEach((ic) => {
            const par = ic.parentElement;
            if (!par || seenPar.has(par)) return;
            seenPar.add(par);
            const setP = (v) => { const cur = par.getAttribute('data-wpci'); if (v) { if (cur !== v) par.setAttribute('data-wpci', v); } else if (cur) par.removeAttribute('data-wpci'); };
            if (boxed(par, cache)) { setP(null); return; }
            const sib = par.querySelector(':scope > [data-wpc]:not(.material-symbols-rounded):not(.material-symbols-outlined)');
            if (sib) { setP(sib.getAttribute('data-wpc')); return; }
            const r = ic.getBoundingClientRect();
            if (!r.width || !r.height || r.bottom <= 0 || r.top >= H || r.right <= 0 || r.left >= Wv) return;
            const was = par.getAttribute('data-wpci');
            if (!was) orig.set(par, getComputedStyle(ic).color);
            const c = rgba(orig.get(par) || getComputedStyle(ic).color), bg = under(r, box);
            if (c[3] === 0 || ratio(lum(c[0], c[1], c[2]), bg) >= (was ? 3.8 : 3)) { setP(null); return; }
            setP(was || (ratio(1, bg) >= ratio(0.0, bg) ? 'light' : 'dark'));
        });
        bars(box);
    }
    function queue() {
        if (timer) return;
        timer = setTimeout(() => { timer = null; scan().catch(() => {}); }, Math.max(60, 180 - (Date.now() - last)));
    }
    // đổi theme / hình nền: bỏ màu đã ép để đo lại màu gốc, đợi hết hiệu ứng chuyển màu rồi quét
    function reset() { clearAll(); mapKey = ''; setTimeout(queue, 450); setTimeout(queue, 1300); }
    new MutationObserver(reset).observe(root, { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] });
    new MutationObserver((list) => {
        if (!root.classList.contains('has-wallpaper')) return;
        if (list.some((m) => m.target.id === 'custom-wallpaper')) reset(); else queue();
    }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class', 'style', 'open'] });
    ['scroll', 'transitionend', 'animationend'].forEach((t) => document.addEventListener(t, () => { if (root.classList.contains('has-wallpaper')) queue(); }, { capture: true, passive: true }));
    window.addEventListener('resize', queue);
    setTimeout(queue, 800);
})();
