/* ===== Connect device (Output Device) — bottom sheet kiểu "Get ready to connect / Controls / Devices" cho app Android ===== */
(function () {
    'use strict';
    const AB = () => window.AndroidBridge;
    const T = (k, f) => { try { return (window.__tr && window.__tr(k)) || f; } catch (e) { return f; } };
    const esc = (x) => String(x == null ? '' : x).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const icon = (n, cls) => '<span class="material-symbols-rounded' + (cls ? ' ' + cls : '') + '">' + n + '</span>';

    let root = null, tab = 'controls', page = 'main', scanning = false, scanTimer = 0, pollTimer = 0, lastSig = '', seq = 0;
    const state = { devs: [], paired: [], cast: [], castState: { casting: false, name: '' }, conn: { wifi: false, bt: false }, vol: 0 };

    function readState() {
        const ab = AB(); if (!ab) return;
        try { state.devs = JSON.parse(ab.getOutputDevicesJson ? ab.getOutputDevicesJson() : '[]') || []; } catch (e) { state.devs = []; }
        try { state.paired = JSON.parse(ab.getPairedBluetoothJson ? ab.getPairedBluetoothJson() : '[]') || []; } catch (e) { state.paired = []; }
        try { state.conn = JSON.parse(ab.getConnectivityJson ? ab.getConnectivityJson() : '{}') || {}; } catch (e) { state.conn = {}; }
        try { state.cast = JSON.parse(ab.getCastDevicesJson ? ab.getCastDevicesJson() : '[]') || []; } catch (e) { state.cast = []; }
        try { state.castState = JSON.parse(ab.getCastStateJson ? ab.getCastStateJson() : '{}') || {}; } catch (e) { state.castState = {}; }
        try { if (ab.getMusicVolumePercent) state.vol = ab.getMusicVolumePercent(); } catch (e) {}
    }
    const playing = () => { try { return typeof audio !== 'undefined' && audio && !audio.paused && !audio.ended; } catch (e) { return false; } };
    const kindIcon = { speaker: 'speaker', bluetooth: 'bluetooth', wired: 'headphones', usb: 'usb', hdmi: 'tv', hearing: 'hearing' };
    function devName(d) {
        if (d.kind === 'speaker') return T('cd.speaker', 'Loa ngoài');
        return d.name || (d.kind === 'wired' ? T('cd.wired', 'Tai nghe có dây') : 'Bluetooth');
    }
    // Chỉ hiển thị thiết bị thực sự khả dụng (đang kết nối đầu ra âm thanh hoặc thiết bị Cast đang trực tuyến)
    function isDeviceAvailable(d) {
        if (!d) return false;
        return !!(d.kind === 'speaker' || d.kind === 'bluetooth' || d.kind === 'wired' || d.kind === 'usb' || d.kind === 'hdmi' || d.kind === 'hearing');
    }

    // ---------- Render ----------
    function permHtml(denied) {
        return `<div class="cd-perm">
            <h2 class="cd-h1">${esc(T('cd.perm_title', 'Sẵn sàng kết nối'))}</h2>
            <p class="cd-lead">${esc(T('cd.perm_desc', 'Cho phép Media Player thấy các thiết bị ở gần để bạn chọn loa, tai nghe Bluetooth và giữ âm thanh đồng bộ.'))}</p>
            <div class="cd-card cd-perm-card"><div class="cd-perm-row"><span class="cd-ico">${icon('bluetooth')}</span><div><b>${esc(T('cd.perm_nearby', 'Thiết bị ở gần'))}</b><span>${esc(T('cd.perm_nearby_d', 'Cần để xem và điều khiển thiết bị âm thanh Bluetooth đang kết nối.'))}</span></div></div></div>
            ${denied ? `<p class="cd-warn">${esc(T('cd.perm_denied', 'Quyền chưa được cấp. Mở cài đặt để cấp quyền "Thiết bị ở gần".'))}</p>` : ''}
            <button type="button" class="cd-primary" data-act="${denied ? 'settings' : 'allow'}">${esc(denied ? T('cd.open_settings', 'Mở cài đặt') : T('cd.allow', 'Cho phép truy cập'))}</button>
            <p class="cd-foot">${esc(T('cd.perm_foot', 'Quyền này chỉ dùng để kết nối thiết bị: chọn loa, tai nghe Bluetooth và giữ âm thanh đồng bộ.'))}</p>
        </div>`;
    }
    function controlsHtml() {
        const active = state.devs.find(d => d.active) || state.devs.find(d => d.kind === 'speaker');
        const cs = state.castState || {};
        const casting = !!cs.casting;
        const isPhone = !casting && (!active || active.kind === 'speaker');
        const title = casting ? (cs.name || 'Cast') : (isPhone ? T('cd.this_phone', 'Điện thoại này') : devName(active));
        const sub = (casting ? T('cd.casting', 'Đang cast') : (isPhone ? T('cd.local_playback', 'Phát trên máy') : T('cd.playing_here', 'Đang phát ở đây'))) + ' • ' + (playing() ? T('cd.playing', 'Đang phát') : T('cd.paused', 'Tạm dừng'));
        const ic = casting ? 'cast_connected' : (isPhone ? 'smartphone' : (kindIcon[active.kind] || 'speaker'));
        const v = Math.max(0, Math.min(100, Math.round(state.vol)));
        const volIc = v === 0 ? 'volume_off' : (v < 45 ? 'volume_down' : 'volume_up');
        const wifi = !!state.conn.wifi, bt = !!state.conn.bt;
        return `<div class="cd-card cd-now">
                <div class="cd-now-top"><span class="cd-ico big">${icon(ic)}</span><div class="cd-now-t"><b>${esc(title)}</b><span>${esc(sub)}</span></div>${casting ? `<button type="button" class="cd-stop" data-act="castoff" aria-label="${esc(T('cd.disconnect', 'Ngắt kết nối'))}">${icon('cancel_presentation')}</button>` : ''}</div>
                <div class="cd-vol-row"><span>${esc(casting ? T('cd.device_volume', 'Âm lượng thiết bị') : T('cd.phone_volume', 'Âm lượng máy'))}</span><b id="cd-vol-pct">${v}%</b></div>
                <div class="cd-vol" id="cd-vol" style="--p:${v}%" role="slider" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${v}">
                    <div class="cd-vol-active"><span class="cd-vol-ic">${icon(volIc)}</span></div>
                    <div class="cd-vol-handle"></div>
                    <div class="cd-vol-inactive"><span class="cd-vol-stop"></span></div>
                </div>
            </div>
            <div class="cd-sec"><div><h3>${esc(T('cd.connectivity', 'Kết nối'))}</h3><p>${esc(T('cd.connectivity_d', 'Quản lý sóng đang bật và quét lại'))}</p></div><button type="button" class="cd-round${scanning ? ' spin' : ''}" data-act="rescan" aria-label="${esc(T('cd.rescan', 'Quét lại'))}">${icon('refresh')}</button></div>
            <div class="cd-chips">
                <button type="button" class="cd-chip${wifi ? ' on' : ''}" data-act="wifi"><span class="cd-ico">${icon(wifi ? 'wifi' : 'wifi_off')}</span><div><b>${esc(T('cd.wifi', 'Wi‑Fi'))}</b><span>${esc(wifi ? T('cd.connected', 'Đã kết nối') : T('cd.not_connected', 'Chưa kết nối'))}</span></div></button>
                <button type="button" class="cd-chip${bt ? ' on' : ''}" data-act="bt"><span class="cd-ico">${icon(bt ? 'bluetooth' : 'bluetooth_disabled')}</span><div><b>Bluetooth</b><span>${esc(bt ? T('cd.on', 'Bật') : T('cd.off', 'Tắt'))}</span></div></button>
            </div>`;
    }
    function devicesHtml() {
        const rows = [];
        (state.cast || []).forEach((c, i) => rows.push({ icon: c.connected ? 'cast_connected' : 'cast', name: c.name, status: c.connected ? T('cd.casting', 'Đang cast') : (c.connecting ? T('cd.connecting', 'Đang kết nối...') : T('cd.cast_ready', 'Sẵn sàng cast')), active: !!c.connected, i, type: 'cast' }));
        state.devs.forEach((d, i) => {
            if (!isDeviceAvailable(d)) return;
            rows.push({ icon: kindIcon[d.kind] || 'speaker', name: devName(d), status: d.active ? T('cd.playing_here', 'Đang phát ở đây') : T('cd.connected', 'Đã kết nối'), active: !!d.active, i, type: 'out' });
        });
        const sub = rows.length ? T('cd.tap_connect', 'Chạm để kết nối') : T('cd.no_devices', 'Chưa có thiết bị');
        let body;
        if (rows.length) {
            body = rows.map(r => `<button type="button" class="cd-dev${r.active ? ' on' : ''}" data-act="dev" data-type="${r.type}" data-i="${r.i}"><span class="cd-ico">${icon(r.icon)}</span><div class="cd-dev-txt"><b>${esc(r.name)}</b><span class="cd-st">${esc(r.status)}</span></div><span class="cd-dev-end">${r.active ? icon('check_circle') : icon('chevron_right')}</span></button>`).join('');
        } else if (scanning) {
            body = '<div class="cd-skel"></div><div class="cd-skel"></div>';
        } else {
            body = `<div class="cd-empty">${icon('devices')}<b>${esc(T('cd.searching', 'Đang tìm thiết bị...'))}</b><span>${esc(T('cd.searching_d', 'Hãy bật loa hoặc TV và cùng mạng Wi‑Fi với điện thoại.'))}</span></div>`;
        }
        return `${scanning ? `<div class="cd-pill">${icon('autorenew', 'spin')}<span>${esc(T('cd.scanning', 'Đang quét thiết bị ở gần'))}</span></div>` : ''}
            <div class="cd-sec"><div><h3>${esc(T('cd.nearby', 'Thiết bị ở gần'))}</h3><p>${esc(sub)}</p></div><button type="button" class="cd-round${scanning ? ' spin' : ''}" data-act="rescan" aria-label="${esc(T('cd.rescan', 'Quét lại'))}">${icon('refresh')}</button></div>
            ${scanning ? '<md-linear-progress indeterminate class="cd-lp"></md-linear-progress>' : '<div class="cd-lp-gap"></div>'}
            <div class="cd-list">${body}</div>`;
    }
    function mainHtml() {
        return `<div class="cd-head"><div class="cd-grab"></div><h2 class="cd-h1 cd-title">${esc(T('cd.title', 'Kết nối thiết bị'))}</h2></div>
            <div class="cd-body" id="cd-body">${tab === 'controls' ? controlsHtml() : devicesHtml()}</div>
            <div class="cd-foot-bar"><div class="cd-tabs" role="tablist"><button type="button" class="${tab === 'controls' ? 'on' : ''}" data-act="tab" data-tab="controls">${icon('tune')}<span>${esc(T('cd.tab_controls', 'Điều khiển'))}</span></button><button type="button" class="${tab === 'devices' ? 'on' : ''}" data-act="tab" data-tab="devices">${icon('devices')}<span>${esc(T('cd.tab_devices', 'Thiết bị'))}</span></button></div></div>`;
    }
    function render(force) {
        if (!root) return;
        const box = root.querySelector('.cd-box');
        if (page === 'perm' || page === 'denied') { box.innerHTML = '<div class="cd-head"><div class="cd-grab"></div></div><div class="cd-body">' + permHtml(page === 'denied') + '</div>'; return; }
        const sig = JSON.stringify([tab, scanning, state.devs, state.cast, state.castState, state.conn, tab === 'controls' ? state.vol : 0, playing()]);
        if (!force && sig === lastSig) return;
        lastSig = sig;
        const prevBody = box.querySelector('#cd-body');
        const scrollTop = prevBody ? prevBody.scrollTop : 0;
        box.innerHTML = mainHtml();
        const nextBody = box.querySelector('#cd-body');
        if (nextBody && scrollTop) nextBody.scrollTop = scrollTop;
        bindVolume();
    }
    function bindVolume() {
        const el = root && root.querySelector('#cd-vol'); if (!el) return;
        let down = false;
        const set = (e) => {
            const r = el.getBoundingClientRect();
            const p = Math.max(0, Math.min(100, Math.round((e.clientX - r.left) / r.width * 100)));
            state.vol = p;
            el.style.setProperty('--p', p + '%');
            el.setAttribute('aria-valuenow', String(p));
            const icEl = el.querySelector('.cd-vol-ic .material-symbols-rounded');
            if (icEl) icEl.textContent = p === 0 ? 'volume_off' : (p < 45 ? 'volume_down' : 'volume_up');
            const t = root.querySelector('#cd-vol-pct'); if (t) t.textContent = p + '%';
            try { AB().setMusicVolumePercent && AB().setMusicVolumePercent(p); } catch (x) {}
        };
        el.addEventListener('pointerdown', (e) => { down = true; el.classList.add('dragging'); try { el.setPointerCapture(e.pointerId); } catch (x) {} set(e); });
        el.addEventListener('pointermove', (e) => { if (down) set(e); });
        const up = () => { down = false; el.classList.remove('dragging'); lastSig = ''; };
        el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    }

    // ---------- Actions ----------
    function startScan() {
        scanning = true; clearTimeout(scanTimer);
        readState(); render(true);
        scanTimer = setTimeout(() => { scanning = false; readState(); lastSig = ''; render(true); }, 4000);
    }
    function onAct(e) {
        const b = e.target.closest('[data-act]'); if (!b) return;
        const act = b.dataset.act, ab = AB();
        if (act === 'tab') { tab = b.dataset.tab; lastSig = ''; render(true); if (tab === 'devices') startScan(); return; }
        if (act === 'rescan') { startScan(); return; }
        if (act === 'wifi') { try { ab.openConnectivitySettings('wifi'); } catch (x) {} return; }
        if (act === 'bt') { try { ab.openConnectivitySettings('bluetooth'); } catch (x) {} return; }
        if (act === 'settings') { try { ab.openAppPermissionSettings(); } catch (x) {} return; }
        if (act === 'allow') { requestPerm(); return; }
        if (act === 'castoff') { try { ab.castDisconnect(); } catch (x) {} setTimeout(() => { readState(); lastSig = ''; render(true); }, 600); return; }
        if (act === 'dev') {
            if (b.dataset.type === 'cast') {
                const c = state.cast[+b.dataset.i]; if (!c) return;
                try { if (c.connected) ab.castDisconnect(); else ab.castConnect(c.id); } catch (x) {}
                setTimeout(() => { readState(); lastSig = ''; render(true); }, 800);
                return;
            }
            if (b.dataset.type === 'paired') { try { ab.openSystemOutputSwitcher(); } catch (x) {} return; }
            const d = state.devs[+b.dataset.i]; if (!d || d.active) return;
            let ok = false;
            try { ok = !!(ab.setOutputDevice && ab.setOutputDevice(d.id)); } catch (x) {}
            if (ok) { setTimeout(() => { readState(); lastSig = ''; render(true); }, 400); if (typeof showToast === 'function') showToast(devName(d)); }
            else { try { ab.openSystemOutputSwitcher(); } catch (x) {} }
        }
    }
    function requestPerm() {
        const ab = AB(), my = ++seq;
        window.__onNearbyPermResult = (ok) => {
            if (!root || my !== seq) return;
            if (ok) { page = 'main'; tab = 'controls'; readState(); lastSig = ''; render(true); startPoll(); }
            else { page = 'denied'; render(true); }
        };
        try { ab.requestNearbyPermission(); } catch (e) { page = 'denied'; render(true); }
    }
    function startPoll() {
        try { AB().startCastDiscovery && AB().startCastDiscovery(); } catch (e) {}
        clearInterval(pollTimer);
        pollTimer = setInterval(() => { if (!root) return; readState(); render(false); }, 2000);
    }

    // ---------- Open / close ----------
    function build() {
        root = document.createElement('div');
        root.id = 'cd-sheet';
        root.innerHTML = '<div class="cd-scrim"></div><div class="cd-box" role="dialog" aria-modal="true"></div>';
        document.body.appendChild(root);
        root.querySelector('.cd-scrim').addEventListener('click', close);
        root.addEventListener('click', onAct);
        // vuốt xuống ở phần đầu sheet để đóng
        let sy = null;
        root.addEventListener('pointerdown', (e) => { if (e.target.closest('.cd-head')) sy = e.clientY; });
        root.addEventListener('pointerup', (e) => { if (sy != null && e.clientY - sy > 48) close(); sy = null; });
    }
    function open() {
        if (root) return;
        build();
        tab = 'controls'; page = 'main'; lastSig = '';
        readState();
        let has = true;
        try { if (AB().hasNearbyPermission) has = !!AB().hasNearbyPermission(); } catch (e) {}
        if (!has) { page = 'perm'; }
        render(true);
        requestAnimationFrame(() => requestAnimationFrame(() => root && root.classList.add('open')));
        if (has) startPoll();
    }
    function close() {
        if (!root) return false;
        const r = root; root = null;
        clearInterval(pollTimer); clearTimeout(scanTimer); scanning = false; seq++;
        try { AB().stopCastDiscovery && AB().stopCastDiscovery(); } catch (e) {}
        r.classList.remove('open');
        setTimeout(() => r.remove(), 320);
        return true;
    }
    window.__openConnectDevice = open;
    window.__closeConnectDevice = () => !!(root && close());
    window.addEventListener('mp-language-changed', () => { if (root) render(true); });
})();
