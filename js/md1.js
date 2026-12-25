/* Giao diện MD1: tự sinh luật bo góc vuông (2px) từ css/app.css hiện tại nên luôn theo kịp bản chính,
   đồng thời chuyển các trang about/changelog/getting_started sang bản *_md1.html riêng.
   Chỉ chạy khi <html class="md1">. Giữ nguyên hình tròn/viên thuốc (nút tròn, avatar, switch, thumb...). */
(function () {
    if (!document.documentElement.classList.contains('md1')) return;
    // Bản MD1 giữ biểu tượng cũ (music_note.png), bản chính dùng music_note_md3e.png
    function swapLogos() {
        var imgs = document.querySelectorAll('img[src="music_note_md3e.png"]');
        for (var i = 0; i < imgs.length; i++) imgs[i].setAttribute('src', 'music_note.png');
    }
    swapLogos();
    document.addEventListener('DOMContentLoaded', swapLogos);

    // Bản MD1 dùng bảng màu và phông Roboto cố định: ẩn các mục đổi phông chữ, màu chủ đạo, màu theo bài hát/hình nền (không áp dụng ở MD1)
    function hideUnsupportedSettings() {
        ['setting-accent', 'setting-dynamic-accent', 'setting-wallpaper-accent', 'setting-font'].forEach(function (id) {
            var el = document.getElementById(id);
            if (!el) return;
            var row = el.closest('div[style*="justify-content: space-between"]');
            if (row) row.style.display = 'none';
        });
    }
    hideUnsupportedSettings();
    document.addEventListener('DOMContentLoaded', hideUnsupportedSettings);
    var MD1_PAGE_MAP = {
        'about.html': 'about_md1.html',
        'changelog.html': 'changelog_md1.html',
        'getting_started.html': 'getting_started_md1.html'
    };
    function rewriteIframeSrc(ifr) {
        if (!ifr || ifr.tagName !== 'IFRAME') return;
        var raw = ifr.getAttribute('src');
        if (!raw) return;
        var keys = Object.keys(MD1_PAGE_MAP);
        for (var i = 0; i < keys.length; i++) {
            var from = keys[i], to = MD1_PAGE_MAP[from];
            if (raw === from || raw.indexOf('./' + from) === 0 || raw.indexOf(from + '?') === 0 || raw.indexOf('./' + from + '?') === 0) {
                ifr.setAttribute('src', raw.replace(from, to));
                break;
            }
        }
    }
    function scanIframes() {
        var list = document.querySelectorAll('iframe[src]');
        for (var i = 0; i < list.length; i++) rewriteIframeSrc(list[i]);
    }
    function stripMd3SliderTicks() {
        var sls = document.querySelectorAll('md-slider[ticks]');
        for (var i = 0; i < sls.length; i++) sls[i].removeAttribute('ticks');
    }
    function replaceOneLoader(el) {
        if (!el || el.tagName !== 'M3E-LOADER' || el.getAttribute('data-md1-mwc') === '1') return;
        el.setAttribute('data-md1-mwc', '1');
        var rawSize = '';
        try {
            var st = el.getAttribute('style') || '';
            var mm = /--m3e-size\s*:\s*([^;]+)/i.exec(st);
            if (mm) rawSize = mm[1].trim();
            if (!rawSize && window.getComputedStyle) {
                rawSize = getComputedStyle(el).getPropertyValue('--m3e-size').trim();
            }
        } catch (e) {}
        var cp = document.createElement('md-circular-progress');
        cp.setAttribute('indeterminate', '');
        cp.setAttribute('aria-label', 'Loading');
        if (rawSize) cp.style.setProperty('--md-circular-progress-size', rawSize);
        if (el.className) cp.className = el.className;
        el.innerHTML = '';
        el.appendChild(cp);
    }
    function replaceM3eLoaders(root) {
        if (!root || !root.querySelectorAll) return;
        if (root.tagName === 'M3E-LOADER') replaceOneLoader(root);
        var list = root.querySelectorAll('m3e-loader');
        for (var i = 0; i < list.length; i++) replaceOneLoader(list[i]);
    }
    try {
        var mo = new MutationObserver(function (muts) {
            for (var i = 0; i < muts.length; i++) {
                var m = muts[i];
                if (m.type === 'attributes' && m.target) {
                    if (m.attributeName === 'src') rewriteIframeSrc(m.target);
                    else if (m.attributeName === 'ticks' && m.target.tagName === 'MD-SLIDER') m.target.removeAttribute('ticks');
                } else if (m.addedNodes) {
                    for (var j = 0; j < m.addedNodes.length; j++) {
                        var n = m.addedNodes[j];
                        if (n.nodeType !== 1) continue;
                        if (n.tagName === 'IFRAME') rewriteIframeSrc(n);
                        else if (n.tagName === 'M3E-LOADER') replaceOneLoader(n);
                        else if (n.querySelectorAll) {
                            var ifs = n.querySelectorAll('iframe[src]');
                            for (var k = 0; k < ifs.length; k++) rewriteIframeSrc(ifs[k]);
                            replaceM3eLoaders(n);
                        }
                    }
                }
            }
        });
        mo.observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['src', 'ticks'] });
    } catch (e) {}

    var KEEP = /(avatar|dot|badge|fab|switch|thumb|round|circle|icon-btn|knob|handle|ring|cover-dot|toggle|radio)/i;
    function mapRadius(v) {
        return v.split(/\s+/).map(function (t) {
            var m = /^(\d+(?:\.\d+)?)px$/.exec(t);
            if (m) { var n = parseFloat(m[1]); if (n >= 8 && n <= 60) return '2px'; }
            return t;
        }).join(' ');
    }
    function prefix(sel) {
        return sel.split(/,(?![^(]*\))/).map(function (s) {
            s = s.trim();
            if (!s || KEEP.test(s)) return '';
            if (/^html\b/.test(s)) return 'html.md1' + s.slice(4);
            if (/^:root/.test(s)) return ':root.md1' + s.slice(5);
            return 'html.md1 ' + s;
        }).filter(Boolean).join(',');
    }
    function walk(rules, out) {
        for (var i = 0; i < rules.length; i++) {
            var r = rules[i];
            if (r.type === 1 && r.style) {
                var br = r.style.getPropertyValue('border-radius');
                if (!br || /%|var\(|calc\(|inherit|999|9999/.test(br)) continue;
                var nv = mapRadius(br);
                if (nv === br) continue;
                var sel = prefix(r.selectorText || '');
                if (sel) out.push(sel + '{border-radius:' + nv + ' !important}');
            } else if ((r.type === 4 || r.type === 12) && r.cssRules) {
                var inner = [];
                walk(r.cssRules, inner);
                if (inner.length) out.push((r.type === 4 ? '@media ' + r.conditionText : '@supports ' + r.conditionText) + '{' + inner.join('') + '}');
            }
        }
    }
    function build() {
        scanIframes();
        stripMd3SliderTicks();
        replaceM3eLoaders(document);
        var out = [];
        for (var i = 0; i < document.styleSheets.length; i++) {
            var ss = document.styleSheets[i], rules;
            try { rules = ss.cssRules; } catch (e) { continue; }
            if (!rules || ss.ownerNode && ss.ownerNode.id === 'md1-radius') continue;
            walk(rules, out);
        }
        var st = document.getElementById('md1-radius') || document.createElement('style');
        st.id = 'md1-radius';
        st.textContent = out.join('\n');
        if (!st.parentNode) document.head.appendChild(st);
    }
    if (document.readyState === 'complete') build(); else window.addEventListener('load', build);
})();
