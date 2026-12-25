/* Giao diện MD1: tự sinh luật bo góc vuông (4px) từ css/app.css hiện tại nên luôn theo kịp bản chính.
   Chỉ chạy khi <html class="md1">. Giữ nguyên hình tròn/viên thuốc (nút tròn, chip, switch, thanh trượt...). */
(function () {
    if (!document.documentElement.classList.contains('md1')) return;
    var KEEP = /(chip|pill|avatar|dot|badge|fab|switch|seek|slider|thumb|round|circle|icon-btn|knob|handle|wave|progress|ring|cover-dot|toggle)/i;
    function mapRadius(v) {
        return v.split(/\s+/).map(function (t) {
            var m = /^(\d+(?:\.\d+)?)px$/.exec(t);
            if (m) { var n = parseFloat(m[1]); if (n >= 8 && n <= 60) return '4px'; }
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
