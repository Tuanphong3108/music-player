/* ===== Connect device (Output Device) — Material 3 Expressive bottom sheet cho app Android ===== */
(function () {
    'use strict';
    const AB = () => window.AndroidBridge;
    const T = (k, f) => { try { return (window.__tr && window.__tr(k)) || f; } catch (e) { return f; } };
    const esc = (x) => String(x == null ? '' : x).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const icon = (n, cls) => '<span class="material-symbols-rounded' + (cls ? ' ' + cls : '') + '">' + n + '</span>';

    let root = null, tab = 'controls', page = 'main', scanning = false, scanTimer = 0, pollTimer = 0, lastSig = '', lastBaseSig = '', seq = 0;
    let volDragging = false, volDragEndAt = 0;
    const btUiState = new Map();
    const state = { devs: [], btDevs: [], cast: [], castState: { casting: false, name: '' }, conn: { wifi: false, wifiName: '', bt: false }, vol: 0 };

    function clearBtUi(addr) {
        const cur = btUiState.get(addr);
        if (cur && cur.timer) clearTimeout(cur.timer);
        btUiState.delete(addr);
    }
    function clearAllBtUi() {
        btUiState.forEach(v => { if (v && v.timer) clearTimeout(v.timer); });
        btUiState.clear();
    }
    function btErrMsg(reason) {
        switch (reason) {
            case 'timeout': return T('cd.bt_err_timeout', 'Hết thời gian kết nối');
            case 'connect_failed': return T('cd.bt_err_connect_failed', 'Không thể kết nối với thiết bị');
            case 'pair_failed': return T('cd.bt_err_pair_failed', 'Ghép đôi không thành công');
            case 'bt_off': return T('cd.bt_err_bt_off', 'Bluetooth đang tắt');
            case 'no_permission': return T('cd.bt_err_no_permission', 'Thiếu quyền Thiết bị ở gần');
            case 'a2dp_blocked': return T('cd.bt_err_a2dp_blocked', 'Không thể mở luồng âm thanh Bluetooth');
            case 'proxy_unavailable': return T('cd.bt_err_proxy_unavailable', 'Dịch vụ âm thanh Bluetooth chưa sẵn sàng');
            case 'invalid_device': return T('cd.bt_err_invalid_device', 'Thiết bị không hợp lệ');
            default: return T('cd.bt_err_unknown', 'Kết nối thất bại');
        }
    }
    function setBtError(addr, reason) {
        if (!addr) return;
        clearBtUi(addr);
        const timer = setTimeout(() => {
            clearBtUi(addr);
            if (root) render(false);
        }, 7000);
        btUiState.set(addr, { status: 'error', reason: reason || 'unknown', timer });
        if (root) render(false);
    }
    function setBtConnecting(addr) {
        if (!addr) return;
        clearBtUi(addr);
        const timer = setTimeout(() => setBtError(addr, 'timeout'), 12000);
        btUiState.set(addr, { status: 'connecting', timer });
        if (root) render(false);
    }

    function readState() {
        const ab = AB(); if (!ab) return;
        try { state.devs = JSON.parse(ab.getOutputDevicesJson ? ab.getOutputDevicesJson() : '[]') || []; } catch (e) { state.devs = []; }
        try { state.btDevs = JSON.parse(ab.getBluetoothAudioDevicesJson ? ab.getBluetoothAudioDevicesJson() : '[]') || []; } catch (e) { state.btDevs = []; }
        try { state.conn = JSON.parse(ab.getConnectivityJson ? ab.getConnectivityJson() : '{}') || {}; } catch (e) { state.conn = {}; }
        try { state.cast = JSON.parse(ab.getCastDevicesJson ? ab.getCastDevicesJson() : '[]') || []; } catch (e) { state.cast = []; }
        try { state.castState = JSON.parse(ab.getCastStateJson ? ab.getCastStateJson() : '{}') || {}; } catch (e) { state.castState = {}; }
        try { if (!volDragging && Date.now() >= volDragEndAt && ab.getMusicVolumePercent) state.vol = ab.getMusicVolumePercent(); } catch (e) {}
        if (btUiState.size) {
            const connectedBtNames = new Set(state.devs.filter(d => d.kind === 'bluetooth').map(d => (d.name || '').trim().toLowerCase()));
            for (const [addr, st] of btUiState.entries()) {
                if (st.status !== 'connecting') continue;
                const found = (state.btDevs || []).find(d => d.address === addr);
                if (found && (found.connected || connectedBtNames.has((found.name || '').trim().toLowerCase()))) {
                    clearBtUi(addr);
                }
            }
        }
    }
    const playing = () => { try { if (window.__radioActive) return !!window.__radioIsPlaying; return typeof audio !== 'undefined' && audio && !audio.paused && !audio.ended; } catch (e) { return false; } };
    const kindIcon = { speaker: 'smartphone', bluetooth: 'bluetooth_audio', wired: 'headphones', usb: 'usb', hdmi: 'tv', hearing: 'hearing' };
    function devName(d) {
        if (d.kind === 'speaker') return d.name || T('cd.speaker', 'Loa ngoài');
        return d.name || (d.kind === 'wired' ? T('cd.wired', 'Tai nghe có dây') : 'Bluetooth');
    }

    // ---------- Render ----------
    function permHtml(denied) {
        return `<div class="cd-body"><div class="cd-perm">
            <h2 class="cd-h1">${esc(T('cd.perm_title', 'Sẵn sàng kết nối'))}</h2>
            <p class="cd-lead">${esc(T('cd.perm_desc', 'Cho phép Media Player thấy các thiết bị ở gần để bạn chọn loa, tai nghe Bluetooth và giữ âm thanh đồng bộ.'))}</p>
            <div class="cd-card cd-perm-card"><div class="cd-perm-row"><span class="cd-ico">${icon('bluetooth')}</span><div><b>${esc(T('cd.perm_nearby', 'Thiết bị ở gần'))}</b><span>${esc(T('cd.perm_nearby_d', 'Cần để xem và điều khiển thiết bị âm thanh Bluetooth đang kết nối.'))}</span></div></div></div>
            ${denied ? `<p class="cd-warn">${esc(T('cd.perm_denied', 'Quyền chưa được cấp. Mở cài đặt để cấp quyền "Thiết bị ở gần".'))}</p>` : ''}
            <button type="button" class="cd-primary" data-act="${denied ? 'settings' : 'allow'}">${esc(denied ? T('cd.open_settings', 'Mở cài đặt') : T('cd.allow', 'Cho phép truy cập'))}</button>
            <p class="cd-foot">${esc(T('cd.perm_foot', 'Quyền này chỉ dùng để kết nối thiết bị: chọn loa, tai nghe Bluetooth và giữ âm thanh đồng bộ.'))}</p>
        </div></div>`;
    }
    function controlsHtml() {
        const active = state.devs.find(d => d.active) || state.devs.find(d => d.kind === 'speaker');
        const cs = state.castState || {};
        const casting = !!cs.casting;
        const isPhone = !casting && (!active || active.kind === 'speaker');
        const title = casting ? (cs.name || 'Cast') : (isPhone ? T('cd.this_phone', 'Điện thoại này') : devName(active));
        const sub = (casting ? T('cd.casting', 'Đang cast') : (isPhone ? T('cd.local_playback', 'Phát trên máy') : T('cd.playing_here', 'Đang phát ở đây'))) + ' • ' + (playing() ? T('cd.playing', 'Đang phát') : T('cd.paused', 'Tạm dừng'));
        const ic = casting ? 'cast_connected' : (isPhone ? 'smartphone' : (kindIcon[active.kind] || 'smartphone'));
        const v = Math.max(0, Math.min(100, Math.round(state.vol)));
        const wifi = !!state.conn.wifi, bt = !!state.conn.bt;
        const wifiName = (state.conn && state.conn.wifiName) ? String(state.conn.wifiName).trim() : '';
        const wifiSub = wifi ? (wifiName || T('cd.connected', 'Đã kết nối')) : T('cd.not_connected', 'Chưa kết nối');
        const volIco = v === 0 ? 'volume_off' : (v < 50 ? 'volume_down' : 'volume_up');
        return `<div class="cd-card cd-now">
                <div class="cd-now-top">
                    <span class="cd-ico big">${icon(ic)}</span>
                    <div class="cd-now-t"><b>${esc(title)}</b><span>${esc(sub)}</span></div>
                    ${casting ? `<button type="button" class="cd-stop" data-act="castoff" aria-label="${esc(T('cd.disconnect', 'Ngắt kết nối'))}">${icon('close')}</button>` : ''}
                </div>
                <div class="cd-vol-row"><span>${esc(casting ? T('cd.device_volume', 'Âm lượng thiết bị') : T('cd.phone_volume', 'Âm lượng máy'))}</span><b id="cd-vol-pct">${v}%</b></div>
                <div class="cd-vol" id="cd-vol" role="slider" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${v}" style="--p:${v}%">
                    <div class="cd-vol-active"></div><span class="cd-vol-ic">${icon(volIco)}</span>
                    <div class="cd-vol-handle"></div>
                    <div class="cd-vol-inactive"><span class="cd-vol-stop"></span></div>
                </div>
            </div>
            <div class="cd-sec"><div><h3>${esc(T('cd.connectivity', 'Kết nối'))}</h3><p>${esc(T('cd.connectivity_d', 'Quản lý sóng đang bật và quét lại'))}</p></div><button type="button" class="cd-round${scanning ? ' spin' : ''}" data-act="rescan" aria-label="${esc(T('cd.rescan', 'Quét lại'))}">${icon('refresh')}</button></div>
            <div class="cd-chips">
                <button type="button" class="cd-chip${wifi ? ' on' : ''}" data-act="wifi"><span class="cd-ico">${icon(wifi ? 'wifi' : 'wifi_off')}</span><div><b>${esc(T('cd.wifi', 'Wi‑Fi'))}</b><span>${esc(wifiSub)}</span></div></button>
                <button type="button" class="cd-chip${bt ? ' on' : ''}" data-act="bt"><span class="cd-ico">${icon(bt ? 'bluetooth' : 'bluetooth_disabled')}</span><div><b>Bluetooth</b><span>${esc(bt ? T('cd.on', 'Bật') : T('cd.off', 'Tắt'))}</span></div></button>
            </div>`;
    }
    function devicesHtml() {
        const rows = [];
        // Chỉ hiển thị các thiết bị thật sự khả dụng (Cast đang phát hiện trên mạng + thiết bị đầu ra âm thanh đang kết nối)
        (state.cast || []).forEach((c, i) => rows.push({
            icon: c.connected ? 'cast_connected' : 'cast',
            name: c.name,
            status: c.connected ? T('cd.casting', 'Đang cast') : (c.connecting ? T('cd.connecting', 'Đang kết nối...') : T('cd.cast_ready', 'Sẵn sàng cast')),
            active: !!c.connected,
            i,
            type: 'cast'
        }));
        state.devs.forEach((d, i) => rows.push({
            icon: kindIcon[d.kind] || 'smartphone',
            name: devName(d),
            status: d.active ? T('cd.playing_here', 'Đang phát ở đây') : T('cd.connected', 'Đã kết nối'),
            active: !!d.active,
            i,
            type: 'out'
        }));
        const connectedBtNames = new Set(state.devs.filter(d => d.kind === 'bluetooth').map(d => (d.name || '').trim().toLowerCase()));
        (state.btDevs || []).forEach((d, i) => {
            const nm = (d.name || '').trim();
            if (!nm || d.connected || connectedBtNames.has(nm.toLowerCase())) return;
            const ui = d.address ? btUiState.get(d.address) : null;
            const isConnecting = (ui && ui.status === 'connecting') || !!d.connecting;
            const isError = ui && ui.status === 'error';
            rows.push({
                icoHtml: isError ? icon('close') : (isConnecting ? '<m3e-loader style="--m3e-size:22px"></m3e-loader>' : icon('bluetooth_audio')),
                cls: isError ? ' is-error' : (isConnecting ? ' is-connecting' : ''),
                name: nm,
                status: isError ? btErrMsg(ui.reason) : (isConnecting ? T('cd.connecting', 'Đang kết nối...') : (d.bonded ? T('cd.bt_paired', 'Đã ghép đôi • Chạm để kết nối') : T('cd.bt_available', 'Thiết bị âm thanh Bluetooth'))),
                active: false,
                i,
                type: 'bt'
            });
        });
        const sub = rows.length ? T('cd.tap_connect', 'Chạm để kết nối') : T('cd.no_devices', 'Chưa có thiết bị');
        let body;
        if (rows.length) {
            body = rows.map(r => `<button type="button" class="cd-dev${r.active ? ' on' : ''}${r.cls || ''}" data-act="dev" data-type="${r.type}" data-i="${r.i}">
                <span class="cd-ico">${r.icoHtml || icon(r.icon)}</span>
                <div class="cd-dev-txt"><b>${esc(r.name)}</b><span class="cd-st">${esc(r.status)}</span></div>
                ${r.active ? `<span class="cd-dev-end">${icon('check_circle')}</span>` : `<span class="cd-dev-end">${icon('chevron_right')}</span>`}
            </button>`).join('');
        } else if (scanning) {
            body = '<div class="cd-skel"></div><div class="cd-skel"></div>';
        } else {
            body = `<div class="cd-empty">${icon('devices')}<b>${esc(T('cd.searching', 'Đang tìm thiết bị...'))}</b><span>${esc(T('cd.searching_d', 'Hãy bật loa hoặc TV và cùng mạng Wi‑Fi với điện thoại.'))}</span></div>`;
        }
        return `<div class="cd-sec cd-sec-top"><div><h3>${esc(T('cd.nearby', 'Thiết bị ở gần'))}</h3><p>${esc(scanning ? T('cd.scanning', 'Đang quét thiết bị ở gần') : sub)}</p></div><button type="button" class="cd-round${scanning ? ' spin' : ''}" data-act="rescan" aria-label="${esc(T('cd.rescan', 'Quét lại'))}">${icon('refresh')}</button></div>
            ${scanning ? `<wavy-progress class="cd-lp" aria-label="${esc(T('cd.scanning', 'Đang quét'))}"></wavy-progress>` : '<div class="cd-lp-gap"></div>'}
            <div class="cd-list">${body}</div>`;
    }
    function mainHtml() {
        return `<div class="cd-head"><div class="cd-grab"></div><h2 class="cd-h1 cd-title">${esc(T('cd.title', 'Kết nối thiết bị'))}</h2></div>
            <div class="cd-body" id="cd-body">${tab === 'controls' ? controlsHtml() : devicesHtml()}</div>
            <div class="cd-foot-bar"><div class="cd-tabs" role="tablist"><button type="button" role="tab" aria-selected="${tab === 'controls'}" class="${tab === 'controls' ? 'on' : ''}" data-act="tab" data-tab="controls">${icon('tune')}<span>${esc(T('cd.tab_controls', 'Điều khiển'))}</span></button><button type="button" role="tab" aria-selected="${tab === 'devices'}" class="${tab === 'devices' ? 'on' : ''}" data-act="tab" data-tab="devices">${icon('devices')}<span>${esc(T('cd.tab_devices', 'Thiết bị'))}</span></button></div></div>`;
    }
    function updateVolumeDom(p) {
        if (!root) return;
        const el = root.querySelector('#cd-vol');
        if (!el) return;
        const v = Math.max(0, Math.min(100, Math.round(p)));
        el.style.setProperty('--p', v + '%');
        el.setAttribute('aria-valuenow', String(v));
        const icEl = el.querySelector('.cd-vol-ic .material-symbols-rounded');
        if (icEl) icEl.textContent = v === 0 ? 'volume_off' : (v < 50 ? 'volume_down' : 'volume_up');
        const aw = el.offsetWidth * v / 100;
        el.classList.toggle('ic-r', aw < 52);
        el.classList.toggle('ic-z', aw < 12);
        const t = root.querySelector('#cd-vol-pct');
        if (t) t.textContent = v + '%';
    }
    function render(force) {
        if (!root) return;
        // Không phá hủy DOM lúc ngón tay đang kéo thanh âm lượng (tránh bị tự thả tay khi poll 2s chạy)
        if (volDragging && !force) return;
        const box = root.querySelector('.cd-box');
        if (page === 'perm' || page === 'denied') { box.innerHTML = '<div class="cd-head"><div class="cd-grab"></div></div>' + permHtml(page === 'denied'); return; }
        const btUiSig = Array.from(btUiState.entries()).map(([k, v]) => [k, v.status, v.reason || '']);
        const baseSig = JSON.stringify([tab, scanning, state.devs, state.btDevs, btUiSig, state.cast, state.castState, state.conn, playing()]);
        const sig = JSON.stringify([baseSig, tab === 'controls' ? Math.round(state.vol) : 0]);
        if (!force && sig === lastSig) return;
        // Nếu chỉ âm lượng thay đổi ở tab Điều khiển -> cập nhật thẳng DOM thanh âm lượng, không dựng lại cả sheet
        if (!force && tab === 'controls' && baseSig === lastBaseSig && root.querySelector('#cd-vol')) {
            lastSig = sig;
            updateVolumeDom(state.vol);
            return;
        }
        lastBaseSig = baseSig;
        lastSig = sig;
        const prevBody = box.querySelector('#cd-body');
        const prevScroll = prevBody ? prevBody.scrollTop : 0;
        box.innerHTML = mainHtml();
        requestAnimationFrame(() => updateVolumeDom(state.vol));
        const nextBody = box.querySelector('#cd-body');
        if (nextBody && prevScroll) nextBody.scrollTop = prevScroll;
        bindVolume();
    }
    function bindVolume() {
        const el = root && root.querySelector('#cd-vol'); if (!el) return;
        let down = false, activePid = null;
        const set = (e) => {
            const r = el.getBoundingClientRect();
            if (!r.width) return;
            const p = Math.max(0, Math.min(100, Math.round((e.clientX - r.left) / r.width * 100)));
            state.vol = p;
            updateVolumeDom(p);
            try { AB().setMusicVolumePercent && AB().setMusicVolumePercent(p); } catch (x) {}
        };
        el.addEventListener('pointerdown', (e) => {
            e.preventDefault();
            e.stopPropagation();
            down = true;
            volDragging = true;
            activePid = e.pointerId;
            el.classList.add('dragging');
            try { el.setPointerCapture(e.pointerId); } catch (x) {}
            set(e);
        });
        el.addEventListener('pointermove', (e) => {
            if (!down || (activePid != null && e.pointerId !== activePid)) return;
            e.preventDefault();
            e.stopPropagation();
            set(e);
        });
        const up = (e) => {
            if (!down) return;
            if (e && activePid != null && e.pointerId != null && e.pointerId !== activePid) return;
            down = false;
            volDragging = false;
            volDragEndAt = Date.now() + 600;
            if (activePid != null) {
                try { if (el.hasPointerCapture && el.hasPointerCapture(activePid)) el.releasePointerCapture(activePid); } catch (x) {}
            }
            activePid = null;
            el.classList.remove('dragging');
            lastSig = JSON.stringify([lastBaseSig, Math.round(state.vol)]);
        };
        el.addEventListener('pointerup', up);
        el.addEventListener('pointercancel', up);
        el.addEventListener('lostpointercapture', up);
    }

    // ---------- Actions ----------
    function startScan() {
        scanning = true; clearTimeout(scanTimer);
        try { AB().startCastDiscovery && AB().startCastDiscovery(); } catch (e) {}
        try { AB().startBluetoothDiscovery && AB().startBluetoothDiscovery(); } catch (e) {}
        readState(); render(true);
        scanTimer = setTimeout(() => { scanning = false; readState(); lastSig = ''; render(true); }, 5000);
    }
    function onAct(e) {
        const b = e.target.closest('[data-act]'); if (!b) return;
        const act = b.dataset.act, ab = AB();
        if (act === 'tab') {
            if (b.dataset.tab === tab) return;
            const go = () => { tab = b.dataset.tab; lastSig = ''; render(true); if (tab === 'devices') startScan(); };
            if (window.__tabSlide) window.__tabSlide(root.querySelector('.cd-box'), () => root.querySelector('.cd-foot-bar'), go, () => new Promise(r => setTimeout(r, 120)));
            else go();
            return;
        }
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
            if (b.dataset.type === 'bt') {
                const d = state.btDevs[+b.dataset.i]; if (!d || !d.address) return;
                const cur = btUiState.get(d.address);
                if (cur && cur.status === 'connecting') return;
                if (!ab.connectBluetoothAudioDevice) {
                    setBtError(d.address, 'connect_failed');
                    return;
                }
                setBtConnecting(d.address);
                try { ab.connectBluetoothAudioDevice(d.address); } catch (x) { setBtError(d.address, 'connect_failed'); }
                return;
            }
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
        try { AB().startBluetoothDiscovery && AB().startBluetoothDiscovery(); } catch (e) {}
        clearInterval(pollTimer);
        pollTimer = setInterval(() => { if (!root || volDragging) return; readState(); render(false); }, 2000);
    }

    // ---------- Open / close ----------
    function build() {
        root = document.createElement('div');
        root.id = 'cd-sheet';
        root.innerHTML = '<div class="cd-scrim"></div><div class="cd-box" role="dialog" aria-modal="true"></div>';
        document.body.appendChild(root);
        // Chặn sự kiện chạm/nhấn lọt xuống thanh tua hoặc giao diện phía sau
        ['pointerdown', 'touchstart', 'mousedown'].forEach(ev => {
            root.addEventListener(ev, (e) => { e.stopPropagation(); }, { passive: true });
        });
        root.querySelector('.cd-scrim').addEventListener('click', close);
        root.addEventListener('click', onAct);
        // vuốt xuống ở tay nắm/header để đóng
        let sy = null;
        root.addEventListener('pointerdown', (e) => { if (e.target.closest('.cd-head')) sy = e.clientY; });
        root.addEventListener('pointerup', (e) => { if (sy != null && e.clientY - sy > 40) close(); sy = null; });
    }
    function open() {
        if (root) return;
        build();
        clearAllBtUi();
        tab = 'controls'; page = 'main'; lastSig = ''; lastBaseSig = ''; volDragging = false; volDragEndAt = 0;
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
        volDragging = false; volDragEndAt = 0;
        clearInterval(pollTimer); clearTimeout(scanTimer); clearAllBtUi(); scanning = false; seq++;
        try { AB().stopCastDiscovery && AB().stopCastDiscovery(); } catch (e) {}
        try { AB().stopBluetoothDiscovery && AB().stopBluetoothDiscovery(); } catch (e) {}
        r.classList.remove('open');
        setTimeout(() => r.remove(), 320);
        return true;
    }
    // Native đẩy xuống khi thiết bị Cast đổi âm lượng (remote TV, nút loa...) -> cập nhật thanh ngay
    window.__onCastVolume = (v) => {
        v = Math.max(0, Math.min(100, Math.round(+v)));
        if (isNaN(v) || volDragging || Date.now() < volDragEndAt) return;
        state.vol = v;
        if (root) { try { updateVolumeDom(v); } catch (e) {} }
    };
    window.__onBtConnectResult = (address, status, reason) => {
        if (!address) return;
        if (status === 'connected') {
            clearBtUi(address);
            readState();
            if (root) render(false);
        } else if (status === 'error') {
            setBtError(address, reason || 'connect_failed');
        }
    };
    window.__openConnectDevice = open;
    window.__closeConnectDevice = () => !!(root && close());
    window.addEventListener('mp-language-changed', () => { if (root) render(true); });
})();
