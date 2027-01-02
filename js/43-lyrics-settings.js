/* ============================================================
   Cài đặt -> Lời bài hát (Lyrics Settings) — Logic (PC + Mobile)
   ============================================================ */
(function () {
    const STORAGE_KEY = 'mp_lyrics_settings_v2';
    const LIB_KEY = 'settings_mobile_library_v1';

    const DEFAULTS = {
        fontSizeSp: 22,
        wordHighlight: 'sweep',     // 'sweep' | 'fade' | 'instant'
        duetLayout: true,
        backingVocals: true,
        playerInlineLyric: true,    // sync với #setting-main-lyric
        keepAwake: true,            // sync với lyric_keep_awake
        blurEnabled: true,
        blurAmount: 2.0,
        upcomingFont: 'app',
        upcomingWeight: 'auto',
        upcomingEffect: 'fill',     // 'fill' | 'stroke'
        activeFont: 'app',
        activeWeight: 'auto',
        activeEffect: 'fill',       // 'fill' | 'stroke'
        activeExtraSp: 0,
        lrclibEnabled: true,
        lyricsPriority: 'embedded', // 'embedded' | 'online' | 'local'
        embeddedErrorAction: 'ask'  // 'ask' | 'online' | 'keep'
    };

    const FONT_PRESETS = {
        app:     { family: "var(--app-font, 'Google Sans Flex', sans-serif)", style: 'normal', ls: 'normal', stretch: 'normal' },
        system:  { family: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif", style: 'normal', ls: 'normal', stretch: 'normal' },
        compact: { family: "var(--app-font, 'Google Sans Flex', sans-serif)", style: 'normal', ls: '-0.03em', stretch: 'condensed' },
        wide:    { family: "var(--app-font, 'Google Sans Flex', sans-serif)", style: 'normal', ls: '0.07em', stretch: 'expanded' },
        narrow:  { family: "'Arial Narrow', var(--app-font, 'Google Sans Flex', sans-serif)", style: 'normal', ls: '-0.015em', stretch: 'condensed' },
        italic:  { family: "var(--app-font, 'Google Sans Flex', sans-serif)", style: 'italic', ls: 'normal', stretch: 'normal' },
        poster:  { family: "'Impact', 'Arial Black', var(--app-font, sans-serif)", style: 'normal', ls: '0.02em', stretch: 'normal' },
        tall:    { family: "'Trebuchet MS', var(--app-font, 'Google Sans Flex', sans-serif)", style: 'normal', ls: '0.01em', stretch: 'semi-condensed' }
    };

    const tr = (k, fallback) => {
        try { return (typeof window.__tr === 'function' && window.__tr(k)) || fallback; } catch (e) { return fallback; }
    };

    function loadCfg() {
        const cfg = Object.assign({}, DEFAULTS);
        try {
            const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
            if (raw && typeof raw === 'object') Object.assign(cfg, raw);
        } catch (e) {}
        try {
            const ka = localStorage.getItem('lyric_keep_awake');
            if (ka !== null) cfg.keepAwake = ka !== 'false';
        } catch (e) {}
        try {
            const lib = JSON.parse(localStorage.getItem(LIB_KEY) || '{}');
            if (lib && (lib.lyricsPriority === 'embedded' || lib.lyricsPriority === 'local' || lib.lyricsPriority === 'online')) {
                cfg.lyricsPriority = lib.lyricsPriority;
            }
        } catch (e) {}
        try {
            const rawFs = parseInt(localStorage.getItem('lyric_font_scale') || '', 10);
            if (Number.isFinite(rawFs) && !localStorage.getItem(STORAGE_KEY)) {
                cfg.fontSizeSp = Math.max(14, Math.min(38, Math.round((rawFs / 100) * 22)));
            }
        } catch (e) {}
        return cfg;
    }

    let cfg = loadCfg();

    function saveCfg(opts) {
        opts = opts || {};
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg)); } catch (e) {}
        if (!opts.skipFontScale) {
            try {
                const scalePct = Math.max(70, Math.min(150, Math.round((cfg.fontSizeSp / 22) * 100)));
                localStorage.setItem('lyric_font_scale', String(scalePct));
                document.documentElement.style.setProperty('--lyric-font-scale', (scalePct / 100).toFixed(2));
            } catch (e) {}
        }
        try { localStorage.setItem('lyric_keep_awake', String(!!cfg.keepAwake)); } catch (e) {}
        // Đồng bộ ưu tiên nguồn lời sang settings_mobile_library_v1
        try {
            const lib = JSON.parse(localStorage.getItem(LIB_KEY) || '{}');
            lib.lyricsPriority = cfg.lyricsPriority;
            if (cfg.lyricsPriority === 'local') lib.autoScanLrc = true;
            localStorage.setItem(LIB_KEY, JSON.stringify(lib));
        } catch (e) {}
        applyToDOM();
        if (typeof window.__syncLyricAwake === 'function') {
            try { window.__syncLyricAwake(); } catch (e) {}
        }
        if (opts.reloadLyrics && typeof window.__reloadTrackLyricsByPriority === 'function') {
            try { window.__reloadTrackLyricsByPriority(); } catch (e) {}
        }
        if (opts.rerenderLyrics && typeof renderLyrics === 'function') {
            try { renderLyrics(); if (typeof syncLyrics === 'function') syncLyrics(); } catch (e) {}
        }
    }

    function applyFontVarsTo(root, prefix, presetKey, weightKey, defaultWeight) {
        const p = FONT_PRESETS[presetKey] || FONT_PRESETS.app;
        root.setProperty(`--lys-${prefix}-font`, p.family);
        root.setProperty(`--lys-${prefix}-style`, p.style);
        root.setProperty(`--lys-${prefix}-ls`, p.ls || 'normal');
        root.setProperty(`--lys-${prefix}-stretch`, p.stretch || 'normal');
        const w = (weightKey && weightKey !== 'auto') ? String(weightKey) : String(defaultWeight);
        root.setProperty(`--lys-${prefix}-weight`, w);
    }

    function applyVarsAndClassesToDoc(doc) {
        if (!doc || !doc.documentElement || !doc.body) return;
        const root = doc.documentElement.style;
        const body = doc.body;
        root.setProperty('--lys-base-sp', `${cfg.fontSizeSp}px`);
        root.setProperty('--lys-active-extra-sp', `${cfg.activeExtraSp}px`);
        root.setProperty('--lys-blur-mult', String(Number(cfg.blurAmount).toFixed(1)));

        applyFontVarsTo(root, 'upcoming', cfg.upcomingFont, cfg.upcomingWeight, 600);
        applyFontVarsTo(root, 'active', cfg.activeFont, cfg.activeWeight, 800);

        body.classList.toggle('lys-blur-on', !!cfg.blurEnabled);
        body.classList.toggle('lys-blur-off', !cfg.blurEnabled);
        body.classList.toggle('lys-duet-on', !!cfg.duetLayout);
        body.classList.toggle('lys-backing-on', !!cfg.backingVocals);
        body.classList.toggle('lys-backing-off', !cfg.backingVocals);
        body.classList.toggle('lys-upcoming-stroke', cfg.upcomingEffect === 'stroke');
        body.classList.toggle('lys-active-stroke', cfg.activeEffect === 'stroke');

        body.classList.remove('lys-hl-sweep', 'lys-hl-fade', 'lys-hl-instant');
        body.classList.add('lys-hl-' + (cfg.wordHighlight || 'sweep'));

        if (doc !== document && doc.head) {
            let st = doc.getElementById('lys-pip-style');
            if (!st) {
                st = doc.createElement('style');
                st.id = 'lys-pip-style';
                doc.head.appendChild(st);
            }
            st.textContent =
                '@keyframes lysPipSweep{0%{background-position:100% 0}100%{background-position:0% 0}}' +
                '@keyframes lysPipFade{0%{opacity:.35}100%{opacity:1}}' +
                '#pip-lyric{' +
                    'font-family:var(--lys-active-font) !important;' +
                    'font-weight:var(--lys-active-weight) !important;' +
                    'font-style:var(--lys-active-style) !important;' +
                    'letter-spacing:var(--lys-active-ls,normal) !important;' +
                    'font-stretch:var(--lys-active-stretch,normal) !important;' +
                    'font-size:clamp(12px,calc((var(--lys-base-sp,22px) + var(--lys-active-extra-sp,0px)) * 0.72),30px) !important;' +
                '}' +
                'body.lys-active-stroke #pip-lyric .lyric-orig,' +
                'body.lys-active-stroke #pip-lyric{' +
                    'color:transparent !important;' +
                    '-webkit-text-stroke:1.1px var(--pip-primary,#D0BCFF) !important;' +
                '}' +
                'body.lys-hl-sweep:not(.lys-active-stroke) #pip-lyric .lyric-orig{' +
                    'background:linear-gradient(90deg,var(--pip-primary,#D0BCFF) 0%,var(--pip-primary,#D0BCFF) 46%,rgba(255,255,255,.45) 60%,rgba(255,255,255,.45) 100%);' +
                    'background-size:220% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;' +
                    'animation:lysPipSweep 2.6s ease-in-out infinite alternate;' +
                '}' +
                'body.lys-hl-fade:not(.lys-active-stroke) #pip-lyric .lyric-orig{animation:lysPipFade .45s ease both;}' +
                'body.lys-hl-instant #pip-lyric .lyric-orig{animation:none !important;transition:none !important;}' +
                'body.lys-backing-on #pip-lyric .lyric-bg-vocal{display:block;font-size:.68em;font-weight:500;opacity:.72;margin-top:2px;line-height:1.25;}' +
                'body.lys-backing-off #pip-lyric .lyric-bg-vocal{display:inline;font-size:inherit;opacity:inherit;margin-top:0;}';
        }
    }

    function applyToDOM() {
        applyVarsAndClassesToDoc(document);

        // Đồng bộ sang cửa sổ Document PiP nếu đang mở
        try {
            const pipWin = (typeof customPipWindow !== 'undefined' && customPipWindow) ? customPipWindow : window.customPipWindow;
            if (pipWin && !pipWin.closed && pipWin.document) {
                applyVarsAndClassesToDoc(pipWin.document);
            }
        } catch (e) {}

        const prevUp = document.getElementById('lys-prev-upcoming-box');
        const prevAct = document.getElementById('lys-prev-active-box');
        if (prevUp) prevUp.classList.toggle('lys-effect-stroke', cfg.upcomingEffect === 'stroke');
        if (prevAct) prevAct.classList.toggle('lys-effect-stroke', cfg.activeEffect === 'stroke');

        const blurRow = document.getElementById('lys-blur-amount-card');
        if (blurRow) blurRow.classList.toggle('lys-disabled', !cfg.blurEnabled);

        const sizeVal = document.getElementById('lys-font-size-val');
        if (sizeVal) sizeVal.textContent = `${cfg.fontSizeSp} sp`;
        const blurVal = document.getElementById('lys-blur-amount-val');
        if (blurVal) blurVal.textContent = `${Number(cfg.blurAmount).toFixed(1).replace('.', ',')}x`;
        const extraVal = document.getElementById('lys-active-extra-val');
        if (extraVal) extraVal.textContent = `+${cfg.activeExtraSp} sp`;
    }

    window.__syncLyricsSettingsToDoc = applyVarsAndClassesToDoc;

    async function fetchOnlineLyrics(track) {
        if (!track || !cfg.lrclibEnabled) return '';
        const title = String(track.name || track.rawName || '').trim();
        const artist = String(track.artist || '').replace(/UNKNOWN ARTIST/i, '').trim();
        if (!title) return '';
        const dur = Math.round(Number(track.duration) || (typeof audio !== 'undefined' && audio && Number.isFinite(audio.duration) ? audio.duration : 0));
        try {
            const p = new URLSearchParams({ track_name: title });
            if (artist) p.set('artist_name', artist);
            if (dur > 0) p.set('duration', String(dur));
            const r = await fetch('https://lrclib.net/api/get?' + p.toString());
            if (r && r.ok) {
                const j = await r.json();
                if (j && (j.syncedLyrics || j.plainLyrics)) {
                    return String(j.syncedLyrics || j.plainLyrics);
                }
            }
        } catch (e) {}
        try {
            const q = artist ? `${title} ${artist}` : title;
            const r2 = await fetch('https://lrclib.net/api/search?q=' + encodeURIComponent(q));
            if (r2 && r2.ok) {
                const arr = await r2.json();
                if (Array.isArray(arr) && arr.length) {
                    const hit = arr.find(x => x && x.syncedLyrics) || arr.find(x => x && x.plainLyrics);
                    if (hit) return String(hit.syncedLyrics || hit.plainLyrics);
                }
            }
        } catch (e) {}
        return '';
    }

    window.__getLyricsSettings = () => Object.assign({}, cfg);
    window.__applyLyricsSettings = applyToDOM;
    window.__fetchOnlineLyrics = fetchOnlineLyrics;

    function syncControlsFromCfg() {
        const setVal = (id, val) => { const el = document.getElementById(id); if (el) el.value = val; };
        const setSw = (id, val) => { const el = document.getElementById(id); if (el) el.selected = !!val; };

        setVal('lys-font-size', cfg.fontSizeSp);
        setVal('lys-word-highlight', cfg.wordHighlight);
        setSw('lys-duet-layout', cfg.duetLayout);
        setSw('lys-backing-vocals', cfg.backingVocals);
        setSw('lys-keep-awake', cfg.keepAwake);
        setSw('lys-blur-enabled', cfg.blurEnabled);
        setVal('lys-blur-amount', cfg.blurAmount);
        setVal('lys-upcoming-font', cfg.upcomingFont);
        setVal('lys-upcoming-weight', cfg.upcomingWeight);
        setVal('lys-upcoming-effect', cfg.upcomingEffect);
        setVal('lys-active-font', cfg.activeFont);
        setVal('lys-active-weight', cfg.activeWeight);
        setVal('lys-active-effect', cfg.activeEffect);
        setVal('lys-active-extra', cfg.activeExtraSp);
        setSw('lys-lrclib-enabled', cfg.lrclibEnabled);
        setVal('lys-priority', cfg.lyricsPriority);
        setVal('lys-embedded-error', cfg.embeddedErrorAction);

        const mainSw = document.getElementById('setting-main-lyric');
        if (mainSw) cfg.playerInlineLyric = !!mainSw.selected;

        applyToDOM();
        document.querySelectorAll('.st-pane[data-pane="lyrics"] md-outlined-select').forEach(sel => {
            try { sel.dispatchEvent(new Event('mp-refresh-pill')); } catch (e) {}
        });
    }

    function bindEvents() {
        const bindSlider = (id, key, isFloat, onAfter) => {
            const el = document.getElementById(id);
            if (!el) return;
            const onUpdate = () => {
                cfg[key] = isFloat ? parseFloat(el.value) : parseInt(el.value, 10);
                saveCfg(onAfter);
            };
            el.addEventListener('input', onUpdate);
            el.addEventListener('change', onUpdate);
        };
        const bindSelect = (id, key, opts) => {
            const el = document.getElementById(id);
            if (!el) return;
            el.addEventListener('change', () => {
                cfg[key] = el.value;
                saveCfg(opts);
            });
        };
        const bindSwitch = (id, key, opts) => {
            const el = document.getElementById(id);
            if (!el) return;
            el.addEventListener('change', () => {
                cfg[key] = !!el.selected;
                saveCfg(opts);
            });
        };

        bindSlider('lys-font-size', 'fontSizeSp', false);
        bindSelect('lys-word-highlight', 'wordHighlight');
        bindSwitch('lys-duet-layout', 'duetLayout', { rerenderLyrics: true });
        bindSwitch('lys-backing-vocals', 'backingVocals', { rerenderLyrics: true });
        bindSwitch('lys-keep-awake', 'keepAwake');
        bindSwitch('lys-blur-enabled', 'blurEnabled');
        bindSlider('lys-blur-amount', 'blurAmount', true);

        bindSelect('lys-upcoming-font', 'upcomingFont');
        bindSelect('lys-upcoming-weight', 'upcomingWeight');
        bindSelect('lys-upcoming-effect', 'upcomingEffect');
        bindSelect('lys-active-font', 'activeFont');
        bindSelect('lys-active-weight', 'activeWeight');
        bindSelect('lys-active-effect', 'activeEffect');
        bindSlider('lys-active-extra', 'activeExtraSp', false);

        bindSwitch('lys-lrclib-enabled', 'lrclibEnabled', { reloadLyrics: true });
        bindSelect('lys-priority', 'lyricsPriority', { reloadLyrics: true });
        bindSelect('lys-embedded-error', 'embeddedErrorAction', { reloadLyrics: true });

        window.addEventListener('mp-lyric-font-scale-changed', (ev) => {
            const pct = Number(ev && ev.detail);
            if (Number.isFinite(pct)) {
                cfg.fontSizeSp = Math.max(14, Math.min(38, Math.round((pct / 100) * 22)));
                saveCfg({ skipFontScale: true });
                const sl = document.getElementById('lys-font-size');
                if (sl) sl.value = cfg.fontSizeSp;
            }
        });

        document.getElementById('lys-reset-font-btn')?.addEventListener('click', () => {
            cfg.fontSizeSp = DEFAULTS.fontSizeSp;
            cfg.blurEnabled = DEFAULTS.blurEnabled;
            cfg.blurAmount = DEFAULTS.blurAmount;
            cfg.upcomingFont = DEFAULTS.upcomingFont;
            cfg.upcomingWeight = DEFAULTS.upcomingWeight;
            cfg.upcomingEffect = DEFAULTS.upcomingEffect;
            cfg.activeFont = DEFAULTS.activeFont;
            cfg.activeWeight = DEFAULTS.activeWeight;
            cfg.activeEffect = DEFAULTS.activeEffect;
            cfg.activeExtraSp = DEFAULTS.activeExtraSp;
            saveCfg();
            syncControlsFromCfg();
            if (typeof showToast === 'function') {
                showToast(tr('lys.reset_font_done', 'Đã đặt lại phông chữ lời bài hát về mặc định!'), 'restart_alt', 2800);
            }
        });

        document.getElementById('lys-reset-imported-btn')?.addEventListener('click', async () => {
            const ok = (typeof confirmDialog === 'function')
                ? await confirmDialog(
                    tr('lib.reset_lyrics_confirm', 'Bạn có chắc muốn xóa toàn bộ lời bài hát đã nhập khỏi danh sách hiện tại?'),
                    tr('misc.confirm', 'Xác nhận'),
                    tr('lys.reset_imported', 'Đặt lại toàn bộ lời bài hát đã nhập')
                )
                : confirm(tr('lib.reset_lyrics_confirm', 'Bạn có chắc muốn xóa toàn bộ lời bài hát đã nhập?'));
            if (!ok) return;
            if (typeof playlist !== 'undefined' && Array.isArray(playlist)) {
                playlist.forEach(t => {
                    if (t) {
                        t.lyrics = null;
                        t.lyricsRaw = '';
                        t._manualLyrics = false;
                        t._onlineLyricsRaw = '';
                        t._onlineLyricsTried = false;
                    }
                });
            }
            if (typeof renderLyrics === 'function') renderLyrics();
            if (typeof updatePlaylistUI === 'function') updatePlaylistUI();
            if (typeof showToast === 'function') {
                showToast(tr('lib.lyrics_reset_done', 'Đã xóa toàn bộ lời bài hát đã nhập!'), 'check_circle', 3000);
            }
        });
    }

    function init() {
        if (!document.querySelector('.st-pane[data-pane="lyrics"]')) return;
        syncControlsFromCfg();
        bindEvents();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        setTimeout(init, 0);
    }
    applyToDOM();
})();
