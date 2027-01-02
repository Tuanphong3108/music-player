(function () {
    'use strict';
    const CFG_KEY = 'mp_ai_integration_v1';
    const USAGE_KEY = 'mp_ai_usage_v1';
    const MODELS_CACHE_KEY = 'mp_gemini_models_v1';
    const LYRIC_TRANS_KEY = 'mp_ai_lyric_trans_v1';
    const LYRIC_SHOW_KEY = 'mp_ai_lyric_show_v1';
    const CUSTOM_LANG_VAL = '__custom__';
    const TRANSLATE_LANGS = ['Tiếng Việt', 'English', '日本語', '한국어', '中文 (简体)', 'Français', 'Español', 'Deutsch', CUSTOM_LANG_VAL];
    const PRESET_LANG_BY_CODE = {
        vi: 'Tiếng Việt',
        en: 'English',
        ja: '日本語',
        ko: '한국어',
        zh: '中文 (简体)',
        fr: 'Français',
        es: 'Español',
        de: 'Deutsch'
    };

    function detectDeviceTranslateLang() {
        let raw = '';
        try {
            const list = Array.isArray(navigator.languages) && navigator.languages.length
                ? navigator.languages
                : [navigator.language || navigator.userLanguage || ''];
            raw = String(list.find(Boolean) || '').trim();
        } catch (e) {}
        if (!raw) return 'English';

        const norm = raw.replace(/_/g, '-');
        const lower = norm.toLowerCase();
        const base = lower.split('-')[0];

        if (base === 'zh') {
            if (/(^|-)hant($|-)|(^|-)(tw|hk|mo)($|-)/.test(lower)) {
                return '中文 (繁體)';
            }
            return '中文 (简体)';
        }

        if (PRESET_LANG_BY_CODE[base]) {
            return PRESET_LANG_BY_CODE[base];
        }

        if (typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function') {
            for (const displayLocale of [norm, 'en']) {
                try {
                    const dn = new Intl.DisplayNames([displayLocale], { type: 'language' });
                    const name = dn.of(norm) || dn.of(base);
                    if (name && name.toLowerCase() !== lower && name.toLowerCase() !== base) {
                        return name.charAt(0).toUpperCase() + name.slice(1);
                    }
                } catch (e) {}
            }
        }
        return base ? base.toUpperCase() : 'English';
    }
    const DEFAULT_PROMPTS = {
        curator: "You are 'Vibe-Engine', a professional music curator. Analyze the user's request and listening profile to provide smart music recommendations from the local library. Always prioritize flow, emotional coherence, and exact metadata matching. Respond strictly in valid JSON.",
        creative: "You are 'Vibe-Engine' in creative discovery mode. Craft adventurous, mood-rich local playlists with unexpected transitions while honoring every constraint. Respond strictly in valid JSON."
    };
    const MOODS = ['Chill', 'Energetic', 'Happy', 'Dark', 'Romantic', 'Melancholic'];
    const MOOD_KEYS = { Chill: 'ai.mood_chill', Energetic: 'ai.mood_energetic', Happy: 'ai.mood_happy', Dark: 'ai.mood_dark', Romantic: 'ai.mood_romantic', Melancholic: 'ai.mood_melancholic' };
    const ACTIVITIES = ['Workout', 'Focus', 'Road trip', 'Party', 'Study', 'Late night'];
    const ACT_KEYS = { Workout: 'ai.act_workout', Focus: 'ai.act_focus', 'Road trip': 'ai.act_road_trip', Party: 'ai.act_party', Study: 'ai.act_study', 'Late night': 'ai.act_late_night' };
    const ERAS = ['Any era', '70s', '80s', '90s', '2000s', '2010s', '2020s'];
    const PROVIDERS = ['Google Gemini'];

    function tr(key, fallback, vars) {
        let s = (typeof window.__tr === 'function' && window.__tr(key)) || fallback || key;
        if (vars && typeof vars === 'object') {
            Object.keys(vars).forEach(k => { s = s.replace(new RegExp('\\{' + k + '\\}', 'g'), String(vars[k])); });
        }
        return s;
    }

    function loadModelsCache(apiKey) {
        if (!apiKey) return [];
        try {
            const raw = JSON.parse(localStorage.getItem(MODELS_CACHE_KEY) || 'null');
            if (raw && raw.keyHash === hashKey(apiKey) && Array.isArray(raw.models)) {
                return raw.models.filter(Boolean);
            }
        } catch (e) {}
        return [];
    }
    function saveModelsCache(apiKey, models) {
        if (!apiKey) return;
        try {
            localStorage.setItem(MODELS_CACHE_KEY, JSON.stringify({ keyHash: hashKey(apiKey), models: models || [] }));
        } catch (e) {}
    }
    function hashKey(k) {
        let h = 2166136261;
        for (let i = 0; i < k.length; i++) { h ^= k.charCodeAt(i); h = Math.imul(h, 16777619); }
        return String(h >>> 0);
    }

    function loadCfg() {
        let saved = {};
        try { saved = JSON.parse(localStorage.getItem(CFG_KEY) || '{}') || {}; } catch (e) {}
        const apiKey = typeof saved.apiKey === 'string' ? saved.apiKey.trim() : '';
        const cachedModels = loadModelsCache(apiKey);
        const savedModel = typeof saved.model === 'string' ? saved.model.trim() : '';
        const model = apiKey && savedModel && (!cachedModels.length || cachedModels.includes(savedModel))
            ? savedModel
            : (apiKey && cachedModels.length ? cachedModels[0] : '');
        const defaultLang = detectDeviceTranslateLang();
        return {
            provider: 'Google Gemini',
            safeToken: saved.safeToken !== false,
            apiKey,
            model,
            preset: saved.preset === 'creative' ? 'creative' : 'curator',
            systemPrompt: typeof saved.systemPrompt === 'string' && saved.systemPrompt.trim() ? saved.systemPrompt : DEFAULT_PROMPTS.curator,
            translateLang: (typeof saved.translateLang === 'string' && saved.translateLang.trim()) ? saved.translateLang.trim() : defaultLang,
            bilingualLyrics: saved.bilingualLyrics !== false
        };
    }
    function saveCfg(nextCfg) {
        const clean = Object.assign({}, nextCfg, { provider: 'Google Gemini' });
        try { localStorage.setItem(CFG_KEY, JSON.stringify(clean)); } catch (e) {}
    }
    function loadUsage() {
        try {
            const u = JSON.parse(localStorage.getItem(USAGE_KEY) || '{}') || {};
            return { runs: Number(u.runs) || 0, tokensEst: Number(u.tokensEst) || 0, lastPlaylist: u.lastPlaylist || '' };
        } catch (e) { return { runs: 0, tokensEst: 0, lastPlaylist: '' }; }
    }
    function addUsage(tokens, plName) {
        const cur = loadUsage();
        const next = { runs: cur.runs + 1, tokensEst: cur.tokensEst + (Number(tokens) || 0), lastPlaylist: plName || cur.lastPlaylist };
        try { localStorage.setItem(USAGE_KEY, JSON.stringify(next)); } catch (e) {}
        return next;
    }

    let cfg = loadCfg();
    let fetchedModels = loadModelsCache(cfg.apiKey);
    let fetchingModels = false;
    let lastModelError = '';
    let labOpen = false;
    let pendingOpenLabAfterSetup = false;
    let labState = {
        name: '', prompt: '', moods: new Set(), activities: new Set(),
        era: 'Any era', energy: 3, discovery: 3, minSongs: 12, maxSongs: 24,
        prioGenres: '', avoidGenres: '', prefLang: '', prioFavs: true, avoidExplicit: false
    };

    async function fetchGeminiModels(apiKey, silent) {
        const key = String(apiKey || '').trim();
        if (!key) {
            fetchedModels = [];
            lastModelError = '';
            cfg.model = '';
            saveCfg(cfg);
            syncAllSettingsHosts();
            return [];
        }
        fetchingModels = true;
        lastModelError = '';
        syncAllSettingsHosts();
        try {
            const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models?key=' + encodeURIComponent(key));
            const data = await res.json();
            if (!res.ok) throw new Error((data && data.error && data.error.message) || ('HTTP ' + res.status));
            const list = (Array.isArray(data && data.models) ? data.models : [])
                .filter(m => m && Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
                .map(m => String(m.name || '').replace(/^models\//, ''))
                .filter(name => name && !/embedding|imagen|veo|aqa/i.test(name));
            fetchedModels = Array.from(new Set(list));
            saveModelsCache(key, fetchedModels);
            if (!cfg.model || !fetchedModels.includes(cfg.model)) {
                cfg.model = fetchedModels[0] || '';
            }
            saveCfg(cfg);
            fetchingModels = false;
            syncAllSettingsHosts();
            if (!silent && typeof showToast === 'function') {
                showToast(tr('ai.toast_models_loaded', 'Đã tải {n} mô hình Gemini!', { n: fetchedModels.length }), 'check_circle', 2200);
            }
            return fetchedModels;
        } catch (err) {
            fetchingModels = false;
            lastModelError = (err && err.message) ? err.message : String(err);
            syncAllSettingsHosts();
            if (!silent && typeof showToast === 'function') {
                showToast(tr('ai.toast_models_err', 'Không tải được danh sách mô hình: {err}', { err: lastModelError }), 'error', 3500);
            }
            return [];
        }
    }

    function injectStyles() {
        if (document.getElementById('ai-playlist-lab-style')) return;
        const st = document.createElement('style');
        st.id = 'ai-playlist-lab-style';
        st.textContent = `
          body:has(#ai-playlist-lab-modal.open) #settings-overlay{z-index:9650;}
          body:has(#ai-playlist-lab-modal.open) #st-sheet{z-index:9660;}
          #ai-settings-host{display:contents;}
          html:not(.m-ui) .ai-mobile-only{display:none !important;}
          html.m-ui .ai-pc-only{display:none !important;}
          .ai-sr{display:flex;gap:24px;justify-content:space-between;align-items:center;padding-bottom:20px;border-bottom:1px solid var(--playlist-border);}
          .ai-sr.ai-sr-col{flex-direction:column;align-items:stretch;gap:12px;}
          .ai-sr-text{display:flex;flex-direction:column;gap:4px;min-width:0;flex:1;}
          .ai-sr-t{font-size:calc(16px * var(--font-scale-factor, 1));font-weight:700;}
          .ai-sr-d{font-size:calc(12px * var(--font-scale-factor, 1));opacity:.6;line-height:1.45;}
          .ai-sr-banner{flex-direction:column;align-items:stretch;gap:4px;background:var(--md-sys-color-secondary-container);color:var(--md-sys-color-on-secondary-container);border-radius:20px;padding:16px 20px !important;border:none;}
          .ai-sr.ai-sr-col .ai-sheet-trigger{align-self:flex-start;max-width:100%;}
          #ai-settings-host > .ai-sr:last-child{border-bottom:none;padding-bottom:0;}
          /* PC Settings UI: dùng đúng quy chuẩn hàng ngang + md-outlined-select / md-outlined-text-field / md-filled-tonal-button */
          html:not(.m-ui) .ai-sr.ai-sr-select-row{flex-direction:row;align-items:center;justify-content:space-between;gap:24px;}
          html:not(.m-ui) .ai-sr.ai-sr-key-row{flex-direction:row;align-items:center;justify-content:space-between;gap:24px;}
          html:not(.m-ui) .ai-sr.ai-sr-usage-row{flex-direction:row;align-items:center;justify-content:space-between;gap:24px;}
          html:not(.m-ui) .ai-sr .ai-sheet-trigger{display:none !important;}
          html:not(.m-ui) .ai-sr md-outlined-select.m3-select{flex-shrink:0;min-width:210px;}
          html:not(.m-ui) .ai-key-ctrl{display:flex;align-items:center;gap:10px;flex-shrink:0;}
          html:not(.m-ui) .ai-key-ctrl .ai-input{width:240px;height:48px;border-radius:16px;border-color:var(--md-sys-color-outline);background:transparent;}
          html:not(.m-ui) .ai-key-ctrl .ai-input:hover,html:not(.m-ui) .ai-key-ctrl .ai-input:focus{border-color:var(--md-sys-color-primary);}
          html:not(.m-ui) .ai-key-ctrl md-filled-tonal-button{--md-filled-tonal-button-label-text-font:var(--app-font);--md-filled-tonal-button-container-shape:16px;height:48px;flex-shrink:0;}
          html:not(.m-ui) .ai-sr md-text-button{--md-text-button-label-text-font:var(--app-font);font-family:var(--app-font);flex-shrink:0;}
          html.m-ui .ai-sr md-outlined-select.m3-select{display:none !important;}
          html.m-ui .ai-key-ctrl{display:flex;flex-direction:column;align-items:stretch;gap:10px;width:100%;}
          html.st-mui .st-pane > #ai-settings-host{display:flex;flex-direction:column;gap:2px;background:none !important;padding:0 !important;border-radius:0 !important;border:none !important;}
          html.st-mui .ai-sr:not(.ai-sr-banner){background:var(--md-sys-color-surface-container, color-mix(in srgb, var(--md-sys-color-surface-variant) 60%, var(--md-sys-color-surface)));padding:18px 20px;border:none;border-radius:8px;}
          html.st-mui #ai-settings-host > .ai-sr:first-child{border-radius:28px 28px 8px 8px;}
          html.st-mui #ai-settings-host > .ai-sr:last-child{border-radius:8px 8px 28px 28px;padding-bottom:18px;}
          html.st-mui #ai-settings-host > .ai-sr:only-child{border-radius:28px;}
          html.st-mui .ai-sr-banner{margin-bottom:10px;}
          html.st-mui .ai-sr-banner + .ai-sr{border-radius:28px 28px 8px 8px !important;}
          .ai-st-group{display:flex;flex-direction:column;gap:2px;margin-bottom:20px;}
          .ai-st-sec{font-size:calc(12px * var(--font-scale-factor, 1));font-weight:700;letter-spacing:.4px;color:var(--md-sys-color-primary);margin:0 0 8px;padding:0 4px;text-transform:uppercase;}
          .ai-st-card{background:var(--md-sys-color-surface-container, color-mix(in srgb, var(--md-sys-color-surface-variant) 60%, var(--md-sys-color-surface)));border-radius:8px;padding:16px 20px;display:flex;flex-direction:column;gap:14px;border:none;}
          .ai-st-group > .ai-st-card:first-of-type{border-radius:24px 24px 8px 8px;}
          .ai-st-group > .ai-st-card:last-of-type{border-radius:8px 8px 24px 24px;}
          .ai-st-group > .ai-st-card:only-of-type{border-radius:24px;}
          .ai-row-flex{display:flex;align-items:center;gap:14px;justify-content:space-between;flex-wrap:wrap;}
          .ai-ico-box{width:40px;height:40px;border-radius:14px;background:color-mix(in srgb,var(--md-sys-color-primary) 16%,transparent);color:var(--md-sys-color-primary);display:grid;place-items:center;flex-shrink:0;}
          .ai-card-title{font-size:calc(16px * var(--font-scale-factor, 1));font-weight:700;color:var(--md-sys-color-on-surface);}
          .ai-card-desc{font-size:calc(12.5px * var(--font-scale-factor, 1));line-height:1.45;color:var(--md-sys-color-on-surface-variant);opacity:.78;margin-top:2px;}
          .ai-pill-btn{display:inline-flex;align-items:center;gap:6px;padding:9px 16px;border-radius:999px;border:1px solid var(--playlist-border);font-family:var(--app-font);font-size:calc(13px * var(--font-scale-factor, 1));font-weight:700;cursor:pointer;background:var(--md-sys-color-surface);color:var(--md-sys-color-on-surface);transition:transform .2s var(--mp-spring-spatial),background .2s,border-color .2s;}
          .ai-pill-btn:active,.ai-chip:active,.ai-reset-btn:active,.ai-gen-btn:active,.ai-save-btn:active{transform:scale(.96);}
          .ai-pill-btn.active,.ai-pill-btn.sel{background:var(--md-sys-color-secondary-container);color:var(--md-sys-color-on-secondary-container);border-color:var(--md-sys-color-primary);}
          .ai-sheet-trigger{display:inline-flex;align-items:center;gap:8px;padding:10px 14px 10px 18px;border-radius:999px;border:none;background:var(--md-sys-color-secondary-container);color:var(--md-sys-color-on-secondary-container);font-family:var(--app-font);font-size:calc(14px * var(--font-scale-factor, 1));font-weight:700;cursor:pointer;transition:transform .2s var(--mp-spring-spatial),opacity .2s;}
          .ai-sheet-trigger:active:not(:disabled){transform:scale(.96);}
          .ai-sheet-trigger:disabled{opacity:.45;cursor:default;}
          .ai-input,.ai-textarea{width:100%;box-sizing:border-box;border-radius:16px;border:1px solid var(--playlist-border);background:var(--md-sys-color-surface);color:var(--md-sys-color-on-surface);font-family:var(--app-font);font-size:calc(14px * var(--font-scale-factor, 1));padding:12px 16px;outline:none;transition:border-color .2s;}
          .ai-input:focus,.ai-textarea:focus{border-color:var(--md-sys-color-primary);}
          .ai-textarea{min-height:110px;resize:vertical;line-height:1.45;}
          .ai-save-btn{align-self:flex-start;padding:10px 22px;border-radius:999px;border:none;font-family:var(--app-font);font-size:calc(14px * var(--font-scale-factor, 1));font-weight:700;cursor:pointer;background:var(--md-sys-color-primary);color:var(--md-sys-color-on-primary);transition:transform .2s var(--mp-spring-spatial),opacity .2s;}
          .ai-save-btn:disabled{opacity:.4;cursor:not-allowed;}
          .ai-switch{position:relative;display:inline-block;width:52px;height:30px;flex-shrink:0;}
          .ai-switch input{opacity:0;width:0;height:0;}
          .ai-switch-track{position:absolute;inset:0;border-radius:999px;background:var(--md-sys-color-surface-variant);border:2px solid var(--md-sys-color-outline);transition:.28s var(--mp-spring-spatial);display:flex;align-items:center;padding:0 4px;cursor:pointer;}
          .ai-switch-thumb{width:18px;height:18px;border-radius:50%;background:var(--md-sys-color-outline);transition:.28s var(--mp-spring-spatial);display:grid;place-items:center;}
          .ai-switch input:checked + .ai-switch-track{background:var(--md-sys-color-primary);border-color:var(--md-sys-color-primary);}
          .ai-switch input:checked + .ai-switch-track .ai-switch-thumb{transform:translateX(22px);width:20px;height:20px;background:var(--md-sys-color-on-primary);color:var(--md-sys-color-primary);}
          #ai-playlist-lab-modal{position:fixed;inset:0;z-index:9600;display:none;flex-direction:column;background:var(--md-sys-color-surface);color:var(--md-sys-color-on-surface);font-family:var(--app-font);padding-top:0;opacity:0;transform:scale(.95);transition:opacity .28s cubic-bezier(.2,0,0,1),transform .36s cubic-bezier(.2,0,0,1);}
          #ai-playlist-lab-modal.open{display:flex;}
          #ai-playlist-lab-modal.show{opacity:1;transform:scale(1);}
          html.reduce-motion #ai-playlist-lab-modal{transition:none !important;transform:none !important;}
          .ai-modal-top{display:flex;align-items:center;gap:14px;padding:12px 20px;border-bottom:1px solid var(--playlist-border);background:var(--md-sys-color-surface-container, var(--md-sys-color-surface));flex-shrink:0;}
          .ai-modal-top h2{margin:0;font-size:calc(22px * var(--font-scale-factor, 1));font-weight:700;flex:1;font-family:var(--app-font);}
          .ai-icon-btn{width:48px;height:48px;border-radius:50%;border:none;background:var(--md-sys-color-secondary-container);color:var(--md-sys-color-on-secondary-container);display:inline-flex;align-items:center;justify-content:center;cursor:pointer;flex-shrink:0;transition:transform .2s var(--mp-spring-spatial),background .2s;}
          .ai-icon-btn:active{transform:scale(.92);}
          .ai-modal-body{flex:1;overflow-y:auto;padding:18px 16px 112px;}
          .ai-banner-info{background:var(--md-sys-color-secondary-container);color:var(--md-sys-color-on-secondary-container);border-radius:24px;padding:16px 20px;margin-bottom:20px;display:flex;flex-direction:column;gap:10px;border:1px solid var(--playlist-border);}
          .ai-chip-wrap{display:flex;flex-wrap:wrap;gap:8px;}
          .ai-chip{padding:9px 15px;border-radius:999px;border:1px solid var(--playlist-border);background:var(--md-sys-color-surface);color:var(--md-sys-color-on-surface);font-family:var(--app-font);font-size:calc(13px * var(--font-scale-factor, 1));font-weight:700;cursor:pointer;transition:transform .2s var(--mp-spring-spatial),background .2s,border-color .2s;}
          .ai-chip.active{background:var(--md-sys-color-secondary-container);color:var(--md-sys-color-on-secondary-container);border-color:var(--md-sys-color-primary);}
          .ai-seg-5{display:grid;grid-template-columns:repeat(5,1fr);border-radius:18px;overflow:hidden;border:1px solid var(--playlist-border);background:var(--md-sys-color-surface);}
          .ai-seg-5 button{border:none;border-right:1px solid var(--playlist-border);background:transparent;color:var(--md-sys-color-on-surface);padding:10px 4px;font-family:var(--app-font);font-size:calc(13.5px * var(--font-scale-factor, 1));font-weight:700;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:3px;transition:background .2s,color .2s;}
          .ai-seg-5 button:last-child{border-right:none;}
          .ai-seg-5 button.active{background:var(--md-sys-color-secondary-container);color:var(--md-sys-color-on-secondary-container);}
          .ai-two-col{display:grid;grid-template-columns:1fr 1fr;gap:12px;}
          .ai-lab-footer{position:fixed;left:0;right:0;bottom:0;z-index:9610;display:flex;align-items:center;justify-content:space-between;gap:14px;padding:12px 18px calc(14px + env(safe-area-inset-bottom, 0px));background:var(--md-sys-color-surface-container, var(--md-sys-color-surface));border-top:1px solid var(--playlist-border);}
          .ai-reset-btn{padding:12px 22px;border-radius:999px;border:none;background:var(--md-sys-color-surface-variant);color:var(--md-sys-color-on-surface-variant);font-family:var(--app-font);font-size:calc(14px * var(--font-scale-factor, 1));font-weight:700;cursor:pointer;transition:transform .2s var(--mp-spring-spatial);}
          .ai-gen-btn{padding:13px 24px;border-radius:999px;border:none;background:var(--md-sys-color-primary);color:var(--md-sys-color-on-primary);font-family:var(--app-font);font-size:calc(15px * var(--font-scale-factor, 1));font-weight:700;cursor:pointer;display:inline-flex;align-items:center;gap:8px;transition:transform .2s var(--mp-spring-spatial),opacity .2s;}
          .ai-gen-btn:disabled{opacity:.5;cursor:wait;}
          #ai-local-sheet{position:fixed;inset:0;z-index:9700;display:none;align-items:flex-end;justify-content:center;background:rgba(0,0,0,0);transition:background .25s;}
          #ai-local-sheet.open{display:flex;background:rgba(0,0,0,.5);}
          #ai-local-sheet.show{background:rgba(0,0,0,.5);}
          #ai-local-sheet .ai-ls-box{width:100%;max-width:560px;max-height:80%;overflow-y:auto;background:var(--md-sys-color-surface-container-high, var(--md-sys-color-surface));color:var(--md-sys-color-on-surface);border-radius:28px 28px 0 0;padding:12px 16px calc(20px + env(safe-area-inset-bottom, 0px));display:flex;flex-direction:column;gap:4px;transform:translateY(100%);transition:transform .3s cubic-bezier(.2,.8,.2,1);}
          #ai-local-sheet.show .ai-ls-box{transform:translateY(0);}
          #ai-local-sheet .ai-ls-grip{width:36px;height:4px;border-radius:2px;background:currentColor;opacity:.3;margin:0 auto 8px;flex:0 0 auto;}
          #ai-local-sheet .ai-ls-title{font-weight:700;font-size:calc(18px * var(--font-scale-factor, 1));padding:4px 8px 10px;font-family:var(--app-font);}
          #ai-local-sheet .ai-ls-opt{width:100%;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:16px 18px;border:none;border-radius:18px;background:color-mix(in srgb, var(--md-sys-color-on-surface) 7%, transparent);color:inherit;font-family:var(--app-font);font-size:calc(16px * var(--font-scale-factor, 1));font-weight:600;text-align:left;cursor:pointer;}
          #ai-local-sheet .ai-ls-opt.sel{background:var(--md-sys-color-secondary-container);color:var(--md-sys-color-on-secondary-container);font-weight:700;}
          #ai-local-sheet .ai-ls-opt .st-chk{visibility:hidden;font-size:20px;}
          #ai-local-sheet .ai-ls-opt.sel .st-chk{visibility:visible;}
          html:not(.m-ui) #ai-local-sheet{display:none !important;}
          #ai-pc-menu{
            --md-ref-typeface-plain: var(--app-font);
            --md-ref-typeface-brand: var(--app-font);
            --md-sys-typescale-body-large-font: var(--app-font);
            --md-sys-typescale-label-large-font: var(--app-font);
            --md-menu-container-color: var(--md-sys-color-surface-variant);
            --md-menu-container-shape: 16px;
            --md-menu-item-container-color: transparent;
            --md-menu-item-label-text-color: var(--md-sys-color-on-surface);
            --md-menu-item-selected-container-color: var(--md-sys-color-primary-container);
            --md-menu-item-selected-label-text-color: var(--md-sys-color-on-primary-container);
            --md-menu-item-hover-state-layer-color: var(--md-sys-color-primary);
            --md-menu-item-focus-state-layer-color: var(--md-sys-color-primary);
            --md-menu-item-label-text-font: var(--app-font);
            --md-menu-item-label-text-weight: 600;
            --md-menu-item-selected-label-text-weight: 700;
            --md-menu-item-one-line-container-height: 44px;
            font-family: var(--app-font);
            z-index: 9800;
            --md-menu-z-index: 9800;
          }
          #ai-pc-menu md-menu-item{font-family: var(--app-font); min-width: 190px;}
          #ai-pc-menu md-menu-item[selected]{background: var(--md-sys-color-primary-container); color: var(--md-sys-color-on-primary-container);}
          .lyric-translate-btn{position:absolute;top:16px;right:16px;height:44px;z-index:16;display:inline-flex;align-items:center;gap:6px;padding:0 16px;border-radius:22px;background:var(--md-sys-color-surface-variant);color:var(--md-sys-color-on-surface-variant);border:1px solid var(--playlist-border);cursor:pointer;font-family:var(--app-font);font-size:calc(13.5px * var(--font-scale-factor, 1));font-weight:700;opacity:0;pointer-events:none;transition:var(--m3-transition),background .2s,color .2s;}
          .lyric-translate-btn:hover{background:var(--md-sys-color-secondary-container);color:var(--md-sys-color-on-secondary-container);}
          .lyric-translate-btn.active{background:var(--md-sys-color-primary-container);color:var(--md-sys-color-on-primary-container);border-color:var(--md-sys-color-primary);}
          .lyric-translate-btn.busy .material-symbols-rounded,#m-lyric-translate.busy .material-symbols-rounded{color:transparent!important;position:relative;}.lyric-translate-btn.busy .material-symbols-rounded::after,#m-lyric-translate.busy .material-symbols-rounded::after{content:'';position:absolute;inset:0;margin:auto;width:22px;height:22px;background:var(--md-sys-color-primary,#6750a4);animation:m3eSpin 4.2s linear infinite,m3eClip 4.2s infinite;}
          .lyric-translate-btn .material-symbols-rounded{font-size:19px;}
          body.lyrics-open .lyric-translate-btn{opacity:1;pointer-events:auto;}
          body.fullscreen-active .lyric-translate-btn,html.m-ui .lyric-translate-btn{display:none !important;}
          #m-lyric-translate.active{background:var(--md-sys-color-primary-container) !important;color:var(--md-sys-color-on-primary-container) !important;}
          .lyric-trans-sub{font-size:.66em;font-weight:500;opacity:.76;margin-top:4px;line-height:1.38;}
          .lyric-line.active .lyric-trans-sub{opacity:.9;}
          .lyric-trans-inline{display:block;font-size:.66em;font-weight:600;opacity:.85;margin-top:4px;line-height:1.32;}
        `;
        document.head.appendChild(st);
    }

    function ensureLocalSheet() {
        if (document.getElementById('ai-local-sheet')) return;
        const sh = document.createElement('div');
        sh.id = 'ai-local-sheet';
        sh.innerHTML = `<div class="ai-ls-box"><div class="ai-ls-grip"></div><div class="ai-ls-title" id="ai-ls-title"></div><div id="ai-ls-list"></div></div>`;
        document.body.appendChild(sh);
        sh.addEventListener('click', (e) => { if (e.target === sh) closeLocalSheet(); });
    }
    function closeLocalSheet() {
        const sh = document.getElementById('ai-local-sheet');
        if (!sh) return;
        sh.classList.remove('show');
        setTimeout(() => sh.classList.remove('open'), 260);
    }
    function isLocalSheetOpen() {
        const sh = document.getElementById('ai-local-sheet');
        return !!(sh && (sh.classList.contains('open') || sh.classList.contains('show')));
    }
    function ensurePcMenu() {
        let menu = document.getElementById('ai-pc-menu');
        if (menu) return menu;
        menu = document.createElement('md-menu');
        menu.id = 'ai-pc-menu';
        menu.setAttribute('positioning', 'popover');
        menu.setAttribute('anchor-corner', 'end-end');
        menu.setAttribute('menu-corner', 'start-end');
        document.body.appendChild(menu);
        return menu;
    }
    function openPcDropdownMenu(options, currentVal, onPick, anchorEl) {
        injectStyles();
        const menu = ensurePcMenu();
        menu.open = false;
        menu.innerHTML = '';
        options.forEach(opt => {
            const val = typeof opt === 'string' ? opt : opt.value;
            const lbl = typeof opt === 'string' ? opt : opt.label;
            const isSel = val === currentVal;
            const item = document.createElement('md-menu-item');
            if (isSel) item.setAttribute('selected', '');
            item.innerHTML = `<div slot="headline">${String(lbl).replace(/&/g, '&amp;').replace(/</g, '&lt;')}</div>${isSel ? '<span class="material-symbols-rounded" slot="end" style="font-size:18px;color:var(--md-sys-color-primary);">check</span>' : ''}`;
            item.addEventListener('click', () => {
                menu.open = false;
                setTimeout(() => onPick(val), 20);
            });
            menu.appendChild(item);
        });
        if (anchorEl) menu.anchorElement = anchorEl;
        requestAnimationFrame(() => { menu.open = true; });
    }
    function openChoiceSheet(title, options, currentVal, onPick, anchorEl) {
        // Trên PC: luôn dùng Material Web Dropdown (<md-menu>), KHÔNG dùng Bottom Sheet
        if (!document.documentElement.classList.contains('m-ui')) {
            openPcDropdownMenu(options, currentVal, onPick, anchorEl || document.activeElement);
            return;
        }
        if (typeof window.__openSheetItems === 'function') {
            window.__openSheetItems(title, options.map(opt => {
                const val = typeof opt === 'string' ? opt : opt.value;
                const lbl = typeof opt === 'string' ? opt : opt.label;
                return {
                    label: lbl,
                    icon: 'check_circle',
                    selected: val === currentVal,
                    pick: () => onPick(val)
                };
            }));
            return;
        }
        injectStyles();
        ensureLocalSheet();
        const sh = document.getElementById('ai-local-sheet');
        const listEl = document.getElementById('ai-ls-list');
        document.getElementById('ai-ls-title').textContent = title || '';
        listEl.innerHTML = '';
        options.forEach(opt => {
            const val = typeof opt === 'string' ? opt : opt.value;
            const lbl = typeof opt === 'string' ? opt : opt.label;
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'ai-ls-opt' + (val === currentVal ? ' sel' : '');
            btn.innerHTML = `<span>${lbl}</span><span class="material-symbols-rounded st-chk">check</span>`;
            btn.addEventListener('click', () => { closeLocalSheet(); setTimeout(() => onPick(val), 60); });
            listEl.appendChild(btn);
        });
        sh.classList.add('open');
        requestAnimationFrame(() => requestAnimationFrame(() => sh.classList.add('show')));
    }

    function renderSettingsMarkup(containerId) {
        const host = document.getElementById(containerId);
        if (!host) return;
        const usage = loadUsage();
        const hasKey = !!(cfg.apiKey && cfg.apiKey.trim());
        const modelLabel = fetchingModels
            ? tr('ai.model_loading', 'Đang tải mô hình...')
            : (!hasKey ? tr('ai.model_enter_key', 'Nhập API key trước') : (cfg.model || tr('ai.model_none', 'Chưa chọn mô hình')));
        const modelDesc = fetchingModels
            ? tr('ai.model_desc_loading', 'Đang tải danh sách mô hình Gemini từ Google AI Studio...')
            : (!hasKey
                ? tr('ai.model_desc_empty', 'Danh sách mô hình sẽ trống cho đến khi bạn nhập Gemini API key.')
                : (lastModelError
                    ? tr('ai.model_desc_error', 'Lỗi tải mô hình: {err}', { err: lastModelError })
                    : (fetchedModels.length
                        ? tr('ai.model_desc_loaded', 'Đã tải {n} mô hình Gemini.', { n: fetchedModels.length })
                        : tr('ai.model_desc_tap', 'Chạm để tải danh sách mô hình Gemini.'))));

        const esc = v => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
        const isMobileUi = document.documentElement.classList.contains('m-ui');
        const modelOptionsHtml = (!hasKey || fetchingModels || !fetchedModels.length)
            ? `<md-select-option value="" selected><div slot="headline">${esc(modelLabel)}</div></md-select-option>`
            : fetchedModels.map(m => `<md-select-option value="${esc(m)}"${m === cfg.model ? ' selected' : ''}><div slot="headline">${esc(m)}</div></md-select-option>`).join('');
        const langList = TRANSLATE_LANGS.slice();
        if (cfg.translateLang && !langList.includes(cfg.translateLang)) langList.unshift(cfg.translateLang);
        const langOptionsHtml = langList.map(l => {
            const lbl = l === CUSTOM_LANG_VAL ? tr('ai.translate_custom', 'Tùy chỉnh...') : l;
            return `<md-select-option value="${esc(l)}"${l === cfg.translateLang ? ' selected' : ''}><div slot="headline">${esc(lbl)}</div></md-select-option>`;
        }).join('');
        const savedTransCount = countSavedTranslations();
        const usageDescHtml = isMobileUi
            ? (esc(tr('ai.usage_desc_mobile', 'Đã tạo {runs} danh sách phát • Đã lưu {trans} bản dịch lời • Ước tính {tokens} token', { runs: usage.runs, trans: savedTransCount, tokens: usage.tokensEst }))
                + (usage.lastPlaylist ? esc(tr('ai.usage_desc_mobile_latest', ' • Gần nhất: {name}', { name: usage.lastPlaylist })) : ''))
            : esc(tr('ai.usage_desc_pc', 'Đã lưu {trans} bản dịch lời bài hát trong ứng dụng • Ước tính {tokens} token', { trans: savedTransCount, tokens: usage.tokensEst }));

        host.innerHTML = `
          ${pendingOpenLabAfterSetup ? `<div class="ai-sr ai-sr-banner ai-mobile-only">
            <div class="ai-sr-t">${esc(tr('ai.setup_banner_title', 'Thiết lập AI lần đầu để tạo danh sách phát'))}</div>
            <div class="ai-sr-d">${esc(tr('ai.setup_banner_desc', 'Nhập Gemini API Key rồi bấm Lưu — hệ thống sẽ tải danh sách mô hình và mở AI Playlist Lab.'))}</div>
          </div>` : ''}
          <div class="ai-sr ai-sr-col ai-sr-select-row">
            <div class="ai-sr-text"><span class="ai-sr-t">${esc(tr('ai.provider', 'Nhà cung cấp'))}</span><span class="ai-sr-d">${esc(isMobileUi ? tr('ai.provider_desc_mobile', 'Nhà cung cấp AI dùng để tạo danh sách phát và dịch lời bài hát') : tr('ai.provider_desc_pc', 'Nhà cung cấp AI dùng cho các tính năng thông minh (dịch lời bài hát)'))}</span></div>
            <md-outlined-select class="m3-select" data-ai-select="provider" value="Google Gemini">
              <md-select-option value="Google Gemini" selected><div slot="headline">Google Gemini</div></md-select-option>
            </md-outlined-select>
            <button type="button" class="ai-sheet-trigger" data-ai-open-sheet="provider"><span>Google Gemini</span><span class="material-symbols-rounded" style="font-size:20px;">expand_more</span></button>
          </div>
          <div class="ai-sr ai-sr-col ai-sr-select-row">
            <div class="ai-sr-text"><span class="ai-sr-t">${esc(tr('ai.translate_lang', 'Ngôn ngữ dịch lời bài hát'))}</span><span class="ai-sr-d">${esc(tr('ai.translate_lang_desc', 'Bản dịch được lưu trực tiếp trong ứng dụng (tự xóa khi đặt lại cài đặt gốc hoặc tạo lại cơ sở dữ liệu).'))}</span></div>
            <md-outlined-select class="m3-select" data-ai-select="translateLang">
              ${langOptionsHtml}
            </md-outlined-select>
            <button type="button" class="ai-sheet-trigger" data-ai-open-sheet="translateLang"><span>${esc(cfg.translateLang)}</span><span class="material-symbols-rounded" style="font-size:20px;">expand_more</span></button>
          </div>
          <div class="ai-sr ai-sr-row">
            <div class="ai-sr-text"><span class="ai-sr-t">${esc(tr('ai.bilingual', 'Hiển thị lời song ngữ'))}</span><span class="ai-sr-d" data-ai-desc="bilingualLyrics">${esc(cfg.bilingualLyrics ? tr('ai.bilingual_on', 'Bật — hiện lời gốc kèm bản dịch ngay bên dưới.') : tr('ai.bilingual_off', 'Tắt — chỉ hiển thị lời đã dịch.'))}</span></div>
            <md-switch icons data-ai-field="bilingualLyrics"${cfg.bilingualLyrics ? ' selected' : ''}>
              <span class="material-symbols-rounded" slot="on-icon">check</span>
              <span class="material-symbols-rounded" slot="off-icon">close</span>
            </md-switch>
          </div>
          <div class="ai-sr ai-sr-col ai-sr-key-row">
            <div class="ai-sr-text"><span class="ai-sr-t">${esc(tr('ai.api_key', 'Google Gemini API Key'))}</span><span class="ai-sr-d">${esc(tr('ai.api_key_desc', 'Lấy tại Google AI Studio (aistudio.google.com)'))}</span></div>
            <div class="ai-key-ctrl">
              <input type="password" class="ai-input" data-ai-field="apiKey" placeholder="${esc(tr('ai.api_key_placeholder', 'Dán Gemini API key...'))}" value="${esc(cfg.apiKey || '')}">
              <md-filled-tonal-button class="ai-pc-only" type="button" data-ai-action="save-key">${esc(tr('ai.save_fetch', 'Lưu & tải mô hình'))}</md-filled-tonal-button>
              <button type="button" class="ai-save-btn ai-mobile-only" data-ai-action="save-key">${esc(tr('ai.save_fetch', 'Lưu & tải mô hình'))}</button>
            </div>
          </div>
          <div class="ai-sr ai-sr-col ai-sr-select-row">
            <div class="ai-sr-text"><span class="ai-sr-t">${esc(tr('ai.model', 'Mô hình AI'))}</span><span class="ai-sr-d">${esc(modelDesc)}</span></div>
            <md-outlined-select class="m3-select" data-ai-select="model"${(!hasKey || fetchingModels || !fetchedModels.length) ? ' disabled' : ''}>
              ${modelOptionsHtml}
            </md-outlined-select>
            <button type="button" class="ai-sheet-trigger" data-ai-open-sheet="model"${(!hasKey || fetchingModels) ? ' disabled' : ''}><span>${esc(modelLabel)}</span><span class="material-symbols-rounded" style="font-size:20px;">${fetchingModels ? 'sync' : 'expand_more'}</span></button>
          </div>
          <div class="ai-sr ai-sr-row ai-mobile-only">
            <div class="ai-sr-text"><span class="ai-sr-t">${esc(tr('ai.safe_token', 'Chế độ tiết kiệm token'))}</span><span class="ai-sr-d" data-ai-desc="safeToken">${esc(cfg.safeToken ? tr('ai.safe_token_on', 'Bật — nhanh & tiết kiệm, chỉ gửi metadata rút gọn của bài hát cho AI.') : tr('ai.safe_token_off', 'Tắt — gửi đầy đủ metadata và bộ lọc.'))}</span></div>
            <md-switch icons data-ai-field="safeToken"${cfg.safeToken ? ' selected' : ''}>
              <span class="material-symbols-rounded" slot="on-icon">check</span>
              <span class="material-symbols-rounded" slot="off-icon">close</span>
            </md-switch>
          </div>
          <div class="ai-sr ai-sr-col ai-mobile-only">
            <div class="ai-sr-text"><span class="ai-sr-t">${esc(tr('ai.system_prompt', 'System Prompt'))}</span><span class="ai-sr-d">${esc(tr('ai.system_prompt_desc', 'Tùy chỉnh cách AI hành xử và trả về JSON.'))}</span></div>
            <div class="ai-chip-wrap">
              <button type="button" class="ai-pill-btn${cfg.preset === 'curator' ? ' active' : ''}" data-ai-preset="curator">${esc(tr('ai.preset_curator', 'Giám tuyển chuyên nghiệp'))}</button>
              <button type="button" class="ai-pill-btn${cfg.preset === 'creative' ? ' active' : ''}" data-ai-preset="creative">${esc(tr('ai.preset_creative', 'Sáng tạo'))}</button>
            </div>
            <textarea class="ai-textarea" data-ai-field="systemPrompt">${esc(cfg.systemPrompt)}</textarea>
            <button type="button" class="ai-save-btn" data-ai-action="save-prompt">${esc(tr('ai.save', 'Lưu'))}</button>
          </div>
          <div class="ai-sr ai-sr-col ai-sr-usage-row">
            <div class="ai-sr-text"><span class="ai-sr-t">${esc(tr('ai.usage', 'Mức sử dụng AI'))}</span><span class="ai-sr-d">${usageDescHtml}</span></div>
            ${savedTransCount > 0 ? `<md-text-button class="ai-pc-only" type="button" data-ai-action="clear-trans">${esc(tr('ai.clear_trans', 'Xóa bản dịch đã lưu'))}</md-text-button><button type="button" class="ai-pill-btn ai-mobile-only" data-ai-action="clear-trans"><span class="material-symbols-rounded" style="font-size:17px;">delete_sweep</span><span>${esc(tr('ai.clear_trans', 'Xóa bản dịch đã lưu'))}</span></button>` : ''}
          </div>
        `;

        // Đồng bộ sự kiện cho <md-outlined-select> trên PC
        const pcModelSel = host.querySelector('[data-ai-select="model"]');
        if (pcModelSel) {
            if (cfg.model && fetchedModels.includes(cfg.model)) pcModelSel.value = cfg.model;
            pcModelSel.addEventListener('change', () => {
                const v = pcModelSel.value;
                if (v) {
                    cfg.model = v;
                    saveCfg(cfg);
                    syncAllSettingsHosts();
                }
            });
        }
        const pcLangSel = host.querySelector('[data-ai-select="translateLang"]');
        if (pcLangSel) {
            pcLangSel.value = cfg.translateLang;
            pcLangSel.addEventListener('change', async () => {
                const val = pcLangSel.value;
                let chosen = val;
                if (val === CUSTOM_LANG_VAL) {
                    const custom = await askText(tr('ai.translate_custom_title', 'Ngôn ngữ dịch tùy chỉnh'), tr('ai.translate_custom_label', 'Ví dụ: Tiếng Việt, English, Thai...'));
                    if (!custom || !custom.trim()) { syncAllSettingsHosts(); return; }
                    chosen = custom.trim();
                }
                cfg.translateLang = chosen;
                saveCfg(cfg);
                syncAllSettingsHosts();
                syncAiTranslateBtn();
                if (typeof renderLyrics === 'function') renderLyrics();
                if (typeof syncLyrics === 'function') syncLyrics();
            });
        }

        host.querySelector('[data-ai-open-sheet="provider"]')?.addEventListener('click', () => {
            openChoiceSheet(tr('ai.provider', 'Nhà cung cấp'), PROVIDERS, 'Google Gemini', () => {
                cfg.provider = 'Google Gemini';
                saveCfg(cfg);
                syncAllSettingsHosts();
            });
        });
        host.querySelector('[data-ai-open-sheet="model"]')?.addEventListener('click', async () => {
            if (!cfg.apiKey) return;
            const list = fetchedModels.length ? fetchedModels : await fetchGeminiModels(cfg.apiKey, false);
            if (!list.length) return;
            openChoiceSheet(tr('ai.model', 'Mô hình AI'), list, cfg.model, (val) => {
                cfg.model = val;
                saveCfg(cfg);
                syncAllSettingsHosts();
            });
        });
        host.querySelector('[data-ai-open-sheet="translateLang"]')?.addEventListener('click', () => {
            openTranslateLangPicker(false);
        });
        host.querySelector('[data-ai-field="bilingualLyrics"]')?.addEventListener('change', (e) => {
            cfg.bilingualLyrics = !!e.target.selected;
            saveCfg(cfg);
            const descEl = host.querySelector('[data-ai-desc="bilingualLyrics"]');
            if (descEl) {
                descEl.textContent = cfg.bilingualLyrics
                    ? tr('ai.bilingual_on', 'Bật — hiện lời gốc kèm bản dịch ngay bên dưới.')
                    : tr('ai.bilingual_off', 'Tắt — chỉ hiển thị lời đã dịch.');
            }
            if (typeof renderLyrics === 'function') renderLyrics();
            if (typeof syncLyrics === 'function') syncLyrics();
        });
        host.querySelectorAll('[data-ai-action="clear-trans"]').forEach(btn => {
            btn.addEventListener('click', () => {
                clearAllLyricTranslations(false);
                syncAllSettingsHosts();
            });
        });
        host.querySelector('[data-ai-field="safeToken"]')?.addEventListener('change', (e) => {
            cfg.safeToken = !!e.target.selected;
            saveCfg(cfg);
            const descEl = host.querySelector('[data-ai-desc="safeToken"]');
            if (descEl) {
                descEl.textContent = cfg.safeToken
                    ? tr('ai.safe_token_on', 'Bật — nhanh & tiết kiệm, chỉ gửi metadata rút gọn của bài hát cho AI.')
                    : tr('ai.safe_token_off', 'Tắt — gửi đầy đủ metadata và bộ lọc.');
            }
        });
        host.querySelectorAll('[data-ai-preset]').forEach(btn => {
            btn.addEventListener('click', () => {
                const p = btn.dataset.aiPreset;
                cfg.preset = p;
                cfg.systemPrompt = DEFAULT_PROMPTS[p] || DEFAULT_PROMPTS.curator;
                saveCfg(cfg);
                syncAllSettingsHosts();
            });
        });
        const maybeContinueToLab = () => {
            if (pendingOpenLabAfterSetup && hasAiConfigured()) {
                pendingOpenLabAfterSetup = false;
                syncAllSettingsHosts();
                const closeBtn = document.getElementById('settings-close-btn');
                if (closeBtn) closeBtn.click();
                setTimeout(() => openAiLab(true), 220);
            }
        };
        host.querySelectorAll('[data-ai-action="save-key"]').forEach(btn => {
            btn.addEventListener('click', async () => {
                const inp = host.querySelector('[data-ai-field="apiKey"]');
                cfg.apiKey = (inp?.value || '').trim();
                if (!cfg.apiKey) {
                    cfg.model = '';
                    fetchedModels = [];
                    saveCfg(cfg);
                    syncAllSettingsHosts();
                    return;
                }
                saveCfg(cfg);
                if (typeof showToast === 'function') showToast(tr('ai.toast_saving_key', 'Đang lưu API Key & tải danh sách mô hình Gemini...'), 'sync', 2000);
                await fetchGeminiModels(cfg.apiKey, false);
                maybeContinueToLab();
            });
        });
        host.querySelector('[data-ai-action="save-prompt"]')?.addEventListener('click', () => {
            const ta = host.querySelector('[data-ai-field="systemPrompt"]');
            const sp = host.querySelector('[data-ai-field="safeToken"]');
            if (ta) cfg.systemPrompt = ta.value;
            if (sp) cfg.safeToken = !!sp.selected;
            saveCfg(cfg);
            if (typeof showToast === 'function') showToast(tr('ai.toast_saved_cfg', 'Đã lưu cấu hình AI!'), 'check_circle', 2200);
            syncAllSettingsHosts();
            maybeContinueToLab();
        });
    }

    function syncAllSettingsHosts() {
        cfg = loadCfg();
        renderSettingsMarkup('ai-settings-host');
    }

    function openAiSettingsInApp(fromLab) {
        injectStyles();
        ensureModals();
        pendingOpenLabAfterSetup = !!(fromLab && !hasAiConfigured());
        syncAllSettingsHosts();
        const settingsBtn = document.getElementById('settings-btn');
        const settingsOverlay = document.getElementById('settings-overlay');
        if (settingsBtn && settingsOverlay && !settingsOverlay.classList.contains('open')) {
            settingsBtn.click();
        }
        setTimeout(() => {
            const dlg = document.getElementById('settings-dialog');
            const tabBtn = document.querySelector('.st-tab[data-tab="ai"]');
            const mCard = document.querySelector('#st-m-list .st-m-card[data-tab="ai"]');
            if (document.documentElement.classList.contains('m-ui') && dlg && !dlg.classList.contains('st-m-detail') && mCard) {
                mCard.click();
            } else if (tabBtn) {
                tabBtn.click();
            }
            const pane = document.querySelector('.st-pane[data-pane="ai"]');
            if (pane) pane.scrollTop = 0;
        }, 60);
    }

    let smState = {
        view: 'prompt', // 'prompt' | 'tune' | 'result'
        prompt: '',
        length: 'auto', // 'auto' | 15 | 25 | 50 | 'custom'
        customMin: 10,
        customMax: 25,
        energy: 'auto', // 'auto' | 'chill' | 'steady' | 'upbeat'
        likedOnly: false,
        thinking: false,
        lastQuery: '',
        lastName: '',
        lastTokens: 0,
        resultKeys: [],
        resultTracks: []
    };
    const smLang = (vi, en, cn, tw) => {
        const l = localStorage.getItem('settings_language') || document.documentElement.lang || 'vi';
        if (l === 'zh-TW') return tw;
        if (l === 'zh-CN') return cn;
        return /^en/i.test(l) ? en : vi;
    };
    function smEnergyLabel(e) {
        if (e === 'chill') return smLang('Êm dịu', 'Mellow', '舒缓', '舒緩');
        if (e === 'steady') return smLang('Đều đặn', 'Steady', '平稳', '平穩');
        if (e === 'upbeat') return smLang('Sôi động', 'Upbeat', '动感', '動感');
        return smLang('Tự động', 'Auto', '自动', '自動');
    }
    function smLengthLabel(len) {
        if (len === 'auto') return smLang('Tự động', 'Auto', '自动', '自動');
        if (len === 'custom') {
            const mn = Math.max(1, Math.min(500, parseInt(smState.customMin, 10) || 1));
            const mx = Math.max(mn, Math.min(500, parseInt(smState.customMax, 10) || mn));
            return smLang(`${mn}–${mx} bài`, `${mn}–${mx} songs`, `${mn}–${mx} 首`, `${mn}–${mx} 首`);
        }
        return smLang(`Tối đa ${len}`, `Up to ${len}`, `最多 ${len}`, `最多 ${len}`);
    }
    function smFindFullTrackMap() {
        const map = new Map();
        const add = (t, idx) => {
            if (!t) return;
            const loc = String(t.nativeLocation || t.rawName || t.name || '');
            const key = (loc || (t.name + '|' + idx)).toLowerCase();
            if (!map.has(key)) map.set(key, t);
        };
        if (Array.isArray(window.__mobileLibrary)) window.__mobileLibrary.forEach(add);
        if (typeof playlist !== 'undefined' && Array.isArray(playlist)) playlist.forEach(add);
        return map;
    }
    function smShuffle(arr) {
        const a = arr.slice();
        for (let i = a.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            const tmp = a[i]; a[i] = a[j]; a[j] = tmp;
        }
        return a;
    }
    function smBuildSuggestions() {
        const artists = [];
        const seenAr = new Set();
        const erasMap = new Set();
        const fullMap = smFindFullTrackMap();
        fullMap.forEach(t => {
            const ar = String(t.artist || '').trim();
            if (ar && ar.toUpperCase() !== 'UNKNOWN ARTIST' && ar.toLowerCase() !== 'various artists' && !seenAr.has(ar.toLowerCase())) {
                seenAr.add(ar.toLowerCase());
                artists.push({ icon: 'person', text: ar, shape: 'shape-circle' });
            }
            const rawYear = t.year || t.releaseYear || (t.date ? String(t.date).slice(0, 4) : '');
            const y = parseInt(rawYear, 10);
            if (y >= 1950 && y <= 2039) {
                const dec = Math.floor(y / 10) * 10;
                erasMap.add(dec);
            }
        });
        const eraList = Array.from(erasMap)
            .sort((a, b) => b - a)
            .map(dec => ({ icon: 'history', text: `${dec}s`, shape: 'shape-circle' }));
        if (!eraList.length) {
            eraList.push(
                { icon: 'history', text: '2020s', shape: 'shape-circle' },
                { icon: 'history', text: '2010s', shape: 'shape-circle' },
                { icon: 'history', text: '2000s', shape: 'shape-circle' }
            );
        }

        const feelings = [
            { icon: 'graphic_eq', text: smLang('Chill', 'Chill', '轻松', '輕鬆'), shape: 'shape-diamond' },
            { icon: 'bolt', text: smLang('Năng lượng', 'Energy', '活力', '活力'), shape: 'shape-diamond' },
            { icon: 'auto_awesome', text: smLang('Sảng khoái', 'Refreshing', '清爽', '清爽'), shape: 'shape-diamond' },
            { icon: 'bedtime', text: smLang('Thư giãn', 'Mellow', '舒缓', '舒緩'), shape: 'shape-diamond' },
            { icon: 'celebration', text: smLang('Tiệc tùng', 'Party', '派对', '派對'), shape: 'shape-diamond' },
            { icon: 'favorite', text: smLang('Tâm trạng', 'Moody', '感性', '感性'), shape: 'shape-diamond' }
        ];
        const activities = [
            { icon: 'fitness_center', text: smLang('Tập luyện', 'Workout', '运动健身', '運動健身'), shape: 'shape-cookie' },
            { icon: 'headphones', text: smLang('Tập trung học', 'Study focus', '学习专注', '學習專注'), shape: 'shape-cookie' },
            { icon: 'wb_sunny', text: smLang('Buổi sáng vui tươi', 'Bright morning', '阳光早晨', '陽光早晨'), shape: 'shape-cookie' },
            { icon: 'nightlight', text: smLang('Đêm muộn', 'Late night', '深夜', '深夜'), shape: 'shape-cookie' },
            { icon: 'directions_car', text: smLang('Lái xe đường dài', 'Road trip', '公路旅行', '公路旅行'), shape: 'shape-cookie' },
            { icon: 'spa', text: smLang('Buổi tối thư giãn', 'Relaxing evening', '放松夜晚', '放鬆夜晚'), shape: 'shape-cookie' }
        ];

        const sArtists = smShuffle(artists);
        const sFeelings = smShuffle(feelings);
        const sActivities = smShuffle(activities);
        const sEras = smShuffle(eraList);

        const r1 = [sFeelings[0], sArtists[0], sEras[0], sActivities[0], sArtists[3]].filter(Boolean);
        const r2 = [sActivities[1], sArtists[1], sFeelings[1], sEras[1], sFeelings[2]].filter(Boolean);
        const r3 = [sEras[2] || sFeelings[3], sFeelings[4], sArtists[2], sActivities[2], sArtists[4]].filter(Boolean);
        return [r1, r2, r3];
    }
    function smFitPromptFont(inp) {
        if (!inp) return;
        const len = (inp.value || '').length;
        let sz = 26;
        if (len > 110) sz = 16;
        else if (len > 75) sz = 18;
        else if (len > 48) sz = 20;
        else if (len > 28) sz = 22;
        else if (len > 16) sz = 24;
        inp.style.fontSize = sz + 'px';
    }
    function smChipShape(icon) {
        if (icon === 'person' || icon === 'history') return 'shape-circle';
        if (icon === 'graphic_eq' || icon === 'auto_awesome' || icon === 'celebration') return 'shape-diamond';
        return 'shape-cookie';
    }
    function smSetView(view) {
        smState.view = view;
        const lab = document.getElementById('ai-playlist-lab-modal');
        if (!lab) return;
        lab.querySelectorAll('.sm-view').forEach(v => v.classList.toggle('active', v.dataset.smView === view));
        const backBtn = lab.querySelector('#sm-back-btn');
        const badge = lab.querySelector('#sm-badge');
        const topTitle = lab.querySelector('#sm-top-title');
        if (view === 'prompt') {
            if (backBtn) backBtn.style.display = 'none';
            if (badge) badge.style.display = 'grid';
            if (topTitle) topTitle.textContent = 'Smart Mix';
        } else if (view === 'tune') {
            if (backBtn) backBtn.style.display = 'grid';
            if (badge) badge.style.display = 'none';
            if (topTitle) topTitle.textContent = smLang('Tinh chỉnh bản phối của bạn', 'Tune your mix', '微调你的混音', '微調你的混音');
        } else {
            if (backBtn) backBtn.style.display = 'grid';
            if (badge) badge.style.display = 'none';
            if (topTitle) topTitle.textContent = 'Smart Mix';
            const rb = lab.querySelector('.sm-res-body');
            if (rb) {
                rb.scrollTop = 0;
                requestAnimationFrame(() => { rb.scrollTop = 0; });
            }
        }
        smSyncUI();
    }
    function smSyncUI() {
        const lab = document.getElementById('ai-playlist-lab-modal');
        if (!lab) return;
        const sheet = lab.querySelector('.sm-sheet');
        if (sheet) {
            sheet.classList.toggle('is-thinking', !!smState.thinking);
            sheet.classList.toggle('is-expanded', smState.view === 'result' || !!smState.thinking);
        }
        const sub = lab.querySelector('#sm-subtitle');
        if (sub) {
            sub.textContent = smState.thinking
                ? smLang('Đang suy nghĩ...', 'Thinking...', '正在思考...', '正在思考...')
                : smLang('Tạo bản phối từ thư viện nhạc của bạn', 'Build a mix from your music library', '从你的音乐库创建混音', '從你的音樂庫建立混音');
        }
        const sendBtn = lab.querySelector('#sm-send-btn');
        const inp = lab.querySelector('#sm-prompt-input');
        smFitPromptFont(inp);
        const hasTxt = !!(inp && inp.value.trim());
        if (sendBtn) {
            sendBtn.classList.toggle('ready', hasTxt && !smState.thinking);
            sendBtn.disabled = !!smState.thinking;
        }
        const sumLen = lab.querySelector('#sm-sum-len');
        const sumEn = lab.querySelector('#sm-sum-en');
        const sumLiked = lab.querySelector('#sm-sum-liked');
        if (sumLen) sumLen.textContent = smLengthLabel(smState.length);
        if (sumEn) sumEn.textContent = smEnergyLabel(smState.energy);
        if (sumLiked) sumLiked.style.display = smState.likedOnly ? 'inline-flex' : 'none';

        lab.querySelectorAll('[data-sm-len]').forEach(b => b.classList.toggle('active', String(smState.length) === b.dataset.smLen));
        const customBox = lab.querySelector('#sm-custom-len');
        if (customBox) customBox.classList.toggle('open', smState.length === 'custom');
        lab.querySelectorAll('[data-sm-energy]').forEach(b => b.classList.toggle('active', smState.energy === b.dataset.smEnergy));
        const likedSw = lab.querySelector('#sm-liked-switch');
        if (likedSw) likedSw.selected = !!smState.likedOnly;
    }
    function smRenderSuggestions() {
        const wrap = document.getElementById('sm-chip-rows');
        if (!wrap) return;
        wrap.innerHTML = '';
        smBuildSuggestions().forEach(row => {
            const rowEl = document.createElement('div');
            rowEl.className = 'sm-chip-row';
            row.forEach(item => {
                const b = document.createElement('button');
                b.type = 'button';
                b.className = 'sm-sugg-chip';
                const shp = item.shape || smChipShape(item.icon);
                b.innerHTML = `<span class="sm-chip-ico ${shp}"><span class="material-symbols-rounded">${item.icon}</span></span><span class="sm-chip-lbl"></span>`;
                b.querySelector('.sm-chip-lbl').textContent = item.text;
                b.onclick = () => {
                    const inp = document.getElementById('sm-prompt-input');
                    if (inp) { inp.value = item.text; smState.prompt = item.text; smSyncUI(); inp.focus(); }
                };
                rowEl.appendChild(b);
            });
            wrap.appendChild(rowEl);
        });
    }
    function smRenderResult() {
        const lab = document.getElementById('ai-playlist-lab-modal');
        if (!lab) return;
        const qEl = lab.querySelector('#sm-res-query');
        const pillEl = lab.querySelector('#sm-res-pill');
        const nameInp = lab.querySelector('#sm-res-name');
        const listEl = lab.querySelector('#sm-res-list');
        if (qEl) qEl.textContent = smState.lastQuery || smState.lastName || 'Smart Mix';
        const totalSec = smState.resultTracks.reduce((acc, t) => acc + (isFinite(t?.duration) ? Number(t.duration) : 0), 0);
        const totalMin = Math.max(1, Math.round(totalSec / 60));
        if (pillEl) {
            pillEl.textContent = totalSec > 0
                ? smLang(`${smState.resultTracks.length} bài hát phù hợp • ${totalMin} phút`, `${smState.resultTracks.length} matching songs • ${totalMin} min`, `${smState.resultTracks.length} 首匹配歌曲 • ${totalMin} 分钟`, `${smState.resultTracks.length} 首符合歌曲 • ${totalMin} 分鐘`)
                : smLang(`${smState.resultTracks.length} bài hát phù hợp`, `${smState.resultTracks.length} matching songs`, `${smState.resultTracks.length} 首匹配歌曲`, `${smState.resultTracks.length} 首符合歌曲`);
        }
        if (nameInp) nameInp.value = smState.lastName || 'Smart Mix';
        if (listEl) {
            listEl.innerHTML = '';
            smState.resultTracks.forEach(trObj => {
                if (!trObj) return;
                const row = document.createElement('div');
                row.className = 'sm-res-row';
                row.innerHTML =
                    '<div class="sm-res-art">' + (trObj.cover ? `<img src="${trObj.cover}" alt="" onerror="this.remove()">` : '<span class="material-symbols-rounded">music_note</span>') + '</div>' +
                    '<div class="sm-res-meta"><div class="sm-res-title"></div><div class="sm-res-artist"></div></div>' +
                    '<button type="button" class="sm-res-info-btn" aria-label="Info"><span class="material-symbols-rounded">info</span></button>';
                row.querySelector('.sm-res-title').textContent = trObj.name || '';
                row.querySelector('.sm-res-artist').textContent = trObj.artist || 'UNKNOWN ARTIST';
                row.querySelector('.sm-res-info-btn').onclick = (e) => {
                    e.stopPropagation();
                    if (typeof window.__openSongSheet === 'function') window.__openSongSheet(trObj);
                };
                row.onclick = () => {
                    const idx = smState.resultTracks.indexOf(trObj);
                    if (typeof playlist !== 'undefined' && Array.isArray(playlist) && typeof playTrack === 'function') {
                        playlist.length = 0;
                        smState.resultTracks.forEach(x => { if (x) playlist.push(x); });
                        if (typeof currentIndex !== 'undefined') currentIndex = -1;
                        playTrack(Math.max(0, idx));
                        document.body.classList.add('m-mini-visible');
                    }
                };
                listEl.appendChild(row);
            });
        }
    }

    function ensureModals() {
        const oldModal = document.getElementById('ai-settings-modal');
        if (oldModal) oldModal.remove();

        if (!document.getElementById('ai-playlist-lab-modal')) {
            const lab = document.createElement('div');
            lab.id = 'ai-playlist-lab-modal';
            lab.className = 'sm-modal';
            lab.innerHTML = `
              <div class="sm-sheet" role="dialog" aria-modal="true">
                <div class="sm-atmosphere" aria-hidden="true"></div>
                <div class="sm-top">
                  <div class="sm-top-left">
                    <button type="button" class="sm-round-btn" id="sm-back-btn" style="display:none;" aria-label="Back"><span class="material-symbols-rounded">arrow_back</span></button>
                    <div class="sm-badge" id="sm-badge"><span class="material-symbols-rounded" style="font-variation-settings:'FILL' 1;">auto_awesome</span></div>
                    <div class="sm-title-txt" id="sm-top-title">Smart Mix</div>
                  </div>
                  <button type="button" class="sm-round-btn" id="ai-lab-close" aria-label="Close"><span class="material-symbols-rounded">close</span></button>
                </div>

                <div class="sm-view active" data-sm-view="prompt">
                  <div class="sm-prompt-scroll">
                    <div class="sm-stage" aria-hidden="true">
                      <div class="sm-dot-wave"></div>
                      <div class="sm-orbs">
                        <span class="sm-orb"></span><span class="sm-orb"></span><span class="sm-orb"></span><span class="sm-orb"></span>
                      </div>
                    </div>
                    <h2 class="sm-heading" id="sm-heading">${smLang('Bạn muốn nghe gì?', 'What do you want to hear?', '你想听什么？', '你想聽什麼？')}</h2>
                    <div class="sm-subtitle" id="sm-subtitle">${smLang('Tạo bản phối từ thư viện nhạc của bạn', 'Build a mix from your music library', '从你的音乐库创建混音', '從你的音樂庫建立混音')}</div>
                    <div class="sm-input-row">
                      <textarea class="sm-prompt-input" id="sm-prompt-input" rows="2" placeholder="${smLang('Nghệ sĩ, thể loại, tâm trạng hoặc hoạt động', 'Artist, genre, mood, or activity', '艺术家、流派、心情或活动', '演出者、曲風、心情或活動')}"></textarea>
                      <button type="button" class="sm-send-btn" id="sm-send-btn" aria-label="Generate">
                        <span class="material-symbols-rounded sm-send-ico" style="font-size:26px;">arrow_forward</span>
                        <span class="sm-send-eq" aria-hidden="true"><i></i><i></i><i></i></span>
                      </button>
                    </div>
                    <div class="sm-chip-scroll">
                      <div class="sm-chip-rows" id="sm-chip-rows"></div>
                    </div>
                  </div>
                  <button type="button" class="sm-tune-summary" id="sm-open-tune">
                    <span class="sm-tune-ico"><span class="material-symbols-rounded">tune</span></span>
                    <span class="sm-tune-meta">
                      <div class="sm-tune-meta-title">${smLang('Tinh chỉnh bản phối của bạn', 'Tune your mix', '微调你的混音', '微調你的混音')}</div>
                      <div class="sm-tune-meta-lines">
                        <span class="sm-tune-pill"><span class="material-symbols-rounded">format_list_bulleted</span><em style="font-style:normal;" id="sm-sum-len">${smLang('Tự động', 'Auto', '自动', '自動')}</em></span>
                        <span class="sm-tune-pill"><span class="material-symbols-rounded">bolt</span><em style="font-style:normal;" id="sm-sum-en">${smLang('Tự động', 'Auto', '自动', '自動')}</em></span>
                        <span class="sm-tune-pill sm-tune-pill--liked" id="sm-sum-liked" style="display:none;"><span class="material-symbols-rounded" style="font-variation-settings:'FILL' 1;">favorite</span>${smLang('Bài đã thích', 'Liked', '已喜欢', '已喜歡')}</span>
                      </div>
                    </span>
                    <span class="material-symbols-rounded" style="opacity:.7;">chevron_right</span>
                  </button>
                </div>

                <div class="sm-view" data-sm-view="tune">
                  <div class="sm-tune-body">
                    <h2 class="sm-tune-heading">${smLang('Bạn muốn nghe gì?', 'What do you want to hear?', '你想听什么？', '你想聽什麼？')}</h2>
                    <div class="sm-tune-card">
                      <div class="sm-tune-card-title">${smLang('Độ dài danh sách phát', 'Playlist length', '播放列表长度', '播放清單長度')}</div>
                      <div class="sm-tune-chips">
                        <button type="button" class="sm-tune-chip active" data-sm-len="auto">${smLang('Tự động', 'Auto', '自动', '自動')}</button>
                        <button type="button" class="sm-tune-chip" data-sm-len="15">${smLang('Tối đa 15', 'Up to 15', '最多 15', '最多 15')}</button>
                        <button type="button" class="sm-tune-chip" data-sm-len="25">${smLang('Tối đa 25', 'Up to 25', '最多 25', '最多 25')}</button>
                        <button type="button" class="sm-tune-chip" data-sm-len="50">${smLang('Tối đa 50', 'Up to 50', '最多 50', '最多 50')}</button>
                        <button type="button" class="sm-tune-chip" data-sm-len="custom">${smLang('Tùy chỉnh', 'Custom', '自定义', '自訂')}</button>
                      </div>
                      <div class="sm-custom-len" id="sm-custom-len">
                        <div class="sm-custom-len-inner">
                          <label class="sm-custom-len-field" for="sm-custom-min">
                            <span class="sm-custom-len-lbl">${smLang('Tối thiểu', 'Min', '最少', '最少')}</span>
                            <input type="number" class="sm-custom-len-input" id="sm-custom-min" min="1" max="500" inputmode="numeric" value="${smState.customMin}">
                          </label>
                          <label class="sm-custom-len-field" for="sm-custom-max">
                            <span class="sm-custom-len-lbl">${smLang('Tối đa', 'Max', '最多', '最多')}</span>
                            <input type="number" class="sm-custom-len-input" id="sm-custom-max" min="1" max="500" inputmode="numeric" value="${smState.customMax}">
                          </label>
                        </div>
                      </div>
                    </div>
                    <div class="sm-tune-card">
                      <div class="sm-tune-card-title">${smLang('Năng lượng', 'Energy', '能量感', '能量感')}</div>
                      <div class="sm-tune-chips">
                        <button type="button" class="sm-tune-chip active" data-sm-energy="auto">${smLang('Tự động', 'Auto', '自动', '自動')}</button>
                        <button type="button" class="sm-tune-chip" data-sm-energy="chill">${smLang('Êm dịu', 'Mellow', '舒缓', '舒緩')}</button>
                        <button type="button" class="sm-tune-chip" data-sm-energy="steady">${smLang('Đều đặn', 'Steady', '平稳', '平穩')}</button>
                        <button type="button" class="sm-tune-chip" data-sm-energy="upbeat">${smLang('Sôi động', 'Upbeat', '动感', '動感')}</button>
                      </div>
                    </div>
                    <div class="sm-tune-card sm-liked-card" id="sm-liked-card">
                      <div>
                        <div class="sm-liked-card-title">${smLang('Chỉ bài đã thích', 'Liked songs only', '仅已喜欢的歌曲', '僅已喜歡的歌曲')}</div>
                        <div class="sm-liked-card-sub">${smLang('Chỉ chọn bài hát từ danh sách Yêu thích của bạn.', 'Only pick tracks from your Liked songs.', '仅从你喜欢的歌曲中挑选。', '僅從你喜歡的歌曲中挑選。')}</div>
                      </div>
                      <md-switch icons id="sm-liked-switch">
                        <span class="material-symbols-rounded" slot="on-icon">check</span>
                        <span class="material-symbols-rounded" slot="off-icon">close</span>
                      </md-switch>
                    </div>
                    <div class="sm-tune-note">${smLang('Tự động tuân theo yêu cầu của bạn. Việc chọn năng lượng sẽ thêm điều kiện; có thể có ít bài hát phù hợp hơn.', 'Auto follows your prompt. Choosing an energy adds a constraint and may match fewer songs.', '自动将完全遵循你的要求。选择能量会增加筛选条件，匹配歌曲可能更少。', '自動將完全遵循你的要求。選擇能量會增加篩選條件，符合歌曲可能更少。')}</div>
                  </div>
                  <div class="sm-tune-footer">
                    <button type="button" class="sm-done-btn" id="sm-tune-done">${smLang('Xong', 'Done', '完成', '完成')}</button>
                  </div>
                </div>

                <div class="sm-view" data-sm-view="result">
                  <div class="sm-res-body">
                    <h2 class="sm-res-query" id="sm-res-query">Smart Mix</h2>
                    <div class="sm-res-pill" id="sm-res-pill">0 bài hát phù hợp</div>
                    <div class="sm-res-name-wrap">
                      <label class="sm-res-name-lbl" for="sm-res-name">${smLang('Tên danh sách phát', 'Playlist name', '播放列表名称', '播放清單名稱')}</label>
                      <input type="text" class="sm-res-name-input" id="sm-res-name" autocomplete="off">
                    </div>
                    <div class="sm-res-list" id="sm-res-list"></div>
                  </div>
                  <div class="sm-res-bar">
                    <div class="sm-res-pill-bar">
                      <button type="button" class="sm-res-edit-btn" id="sm-res-edit" aria-label="Edit prompt"><span class="material-symbols-rounded">edit</span></button>
                      <button type="button" class="sm-res-save-btn" id="sm-res-save"><span class="material-symbols-rounded">playlist_add</span><span>${smLang('Lưu danh sách', 'Save playlist', '保存列表', '儲存清單')}</span></button>
                    </div>
                    <button type="button" class="sm-res-play-btn" id="sm-res-play" aria-label="Play mix"><span class="material-symbols-rounded">play_arrow</span></button>
                  </div>
                </div>
              </div>
            `;
            document.body.appendChild(lab);
            bindLabEvents(lab);
        }
        smRenderSuggestions();
    }

    // Hộp thoại nhập văn bản dùng md-dialog (thay cho prompt() mặc định của trình duyệt/WebView)
    function askText(title, label) {
        return new Promise((resolve) => {
            let dlg = document.getElementById('ai-prompt-dialog');
            if (!dlg) {
                if (!document.getElementById('ai-prompt-dialog-style')) {
                    const st = document.createElement('style');
                    st.id = 'ai-prompt-dialog-style';
                    st.textContent = `#ai-prompt-dialog{--md-ref-typeface-plain:var(--app-font);--md-ref-typeface-brand:var(--app-font);--md-dialog-container-color:var(--md-sys-color-surface);--md-dialog-container-shape:24px;--md-dialog-headline-color:var(--md-sys-color-on-surface);--md-dialog-headline-font:var(--app-font);--md-dialog-headline-weight:700;--md-text-button-label-text-font:var(--app-font);--md-text-button-label-text-color:var(--md-sys-color-primary);--md-filled-button-label-text-font:var(--app-font);--md-filled-button-container-color:var(--md-sys-color-primary);--md-filled-button-label-text-color:var(--md-sys-color-on-primary);--md-outlined-text-field-input-text-font:var(--app-font);--md-outlined-text-field-label-text-font:var(--app-font);font-family:var(--app-font);color:var(--md-sys-color-on-surface);}#ai-prompt-dialog::part(scrim){background:#000;}#ai-prompt-dialog md-outlined-text-field{width:100%;}`;
                    document.head.appendChild(st);
                }
                dlg = document.createElement('md-dialog');
                dlg.id = 'ai-prompt-dialog';
                dlg.style.cssText = 'max-width:min(92vw,420px);font-family:var(--app-font);';
                dlg.innerHTML = `<div slot="headline" id="ai-prompt-title"></div>
                    <form slot="content" id="ai-prompt-form" method="dialog" onsubmit="return false;"><md-outlined-text-field id="ai-prompt-input" type="text"></md-outlined-text-field></form>
                    <div slot="actions"><md-text-button id="ai-prompt-cancel" data-i18n="ai.dialog_cancel">${tr('ai.dialog_cancel', 'Hủy')}</md-text-button><md-filled-button id="ai-prompt-ok" data-i18n="ai.dialog_add">${tr('ai.dialog_add', 'Thêm')}</md-filled-button></div>`;
                document.body.appendChild(dlg);
            }
            const input = dlg.querySelector('#ai-prompt-input');
            dlg.querySelector('#ai-prompt-title').textContent = title || '';
            const cBtn = dlg.querySelector('#ai-prompt-cancel'), oBtn = dlg.querySelector('#ai-prompt-ok');
            if (cBtn) cBtn.textContent = tr('ai.dialog_cancel', 'Hủy');
            if (oBtn) oBtn.textContent = tr('ai.dialog_add', 'Thêm');
            input.label = label || '';
            input.value = '';
            let done = false;
            const finish = (val) => {
                if (done) return;
                done = true;
                cleanup();
                dlg.close();
                resolve(val);
            };
            const onOk = () => finish((input.value || '').trim());
            const onCancel = () => finish('');
            const onKey = (e) => { if (e.key === 'Enter') { e.preventDefault(); onOk(); } };
            const onClosed = () => finish('');
            const okBtn = dlg.querySelector('#ai-prompt-ok'), cancelBtn = dlg.querySelector('#ai-prompt-cancel');
            function cleanup() {
                okBtn.removeEventListener('click', onOk);
                cancelBtn.removeEventListener('click', onCancel);
                input.removeEventListener('keydown', onKey);
                dlg.removeEventListener('closed', onClosed);
            }
            okBtn.addEventListener('click', onOk);
            cancelBtn.addEventListener('click', onCancel);
            input.addEventListener('keydown', onKey);
            dlg.addEventListener('closed', onClosed);
            dlg.show();
            setTimeout(() => { try { input.focus(); } catch (e) {} }, 150);
        });
    }

    function updateSegButtons(containerSelector, val) {
        document.querySelectorAll(containerSelector + ' button').forEach(b => {
            const n = Number(b.dataset.val);
            const active = n === val;
            b.classList.toggle('active', active);
            b.innerHTML = active ? ('<span class="material-symbols-rounded" style="font-size:18px;">check</span>' + n) : String(n);
        });
    }

    function bindLabEvents(lab) {
        lab.addEventListener('click', (e) => {
            if (e.target === lab) closeAiLab();
        });
        lab.querySelector('#ai-lab-close')?.addEventListener('click', () => closeAiLab());
        lab.querySelector('#sm-back-btn')?.addEventListener('click', () => smSetView('prompt'));
        lab.querySelector('#sm-open-tune')?.addEventListener('click', () => smSetView('tune'));
        lab.querySelector('#sm-tune-done')?.addEventListener('click', () => smSetView('prompt'));
        lab.querySelector('#sm-res-edit')?.addEventListener('click', () => smSetView('prompt'));

        const inp = lab.querySelector('#sm-prompt-input');
        if (inp) {
            inp.addEventListener('input', () => {
                smState.prompt = inp.value || '';
                smSyncUI();
            });
            inp.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    if (!smState.thinking && inp.value.trim()) handleGeneratePlaylist();
                }
            });
        }
        lab.querySelector('#sm-send-btn')?.addEventListener('click', () => {
            if (smState.thinking) return;
            handleGeneratePlaylist();
        });

        lab.querySelectorAll('[data-sm-len]').forEach(b => b.addEventListener('click', () => {
            const v = b.dataset.smLen;
            if (v === 'auto' || v === 'custom') smState.length = v;
            else smState.length = Number(v) || 'auto';
            smSyncUI();
            if (v === 'custom') {
                setTimeout(() => { try { lab.querySelector('#sm-custom-min')?.focus(); } catch (e) {} }, 180);
            }
        }));
        const cMin = lab.querySelector('#sm-custom-min');
        const cMax = lab.querySelector('#sm-custom-max');
        const syncCustomRange = (normalize) => {
            let mn = parseInt(cMin && cMin.value, 10);
            let mx = parseInt(cMax && cMax.value, 10);
            if (!isFinite(mn) || mn < 1) mn = normalize ? 1 : smState.customMin;
            if (!isFinite(mx) || mx < 1) mx = normalize ? mn : smState.customMax;
            mn = Math.max(1, Math.min(500, mn));
            mx = Math.max(1, Math.min(500, mx));
            if (normalize && mn > mx) {
                const t = mn; mn = mx; mx = t;
            }
            smState.customMin = mn;
            smState.customMax = mx;
            if (normalize) {
                if (cMin) cMin.value = String(mn);
                if (cMax) cMax.value = String(mx);
            }
            smSyncUI();
        };
        if (cMin) {
            cMin.addEventListener('input', () => syncCustomRange(false));
            cMin.addEventListener('blur', () => syncCustomRange(true));
        }
        if (cMax) {
            cMax.addEventListener('input', () => syncCustomRange(false));
            cMax.addEventListener('blur', () => syncCustomRange(true));
        }
        lab.querySelectorAll('[data-sm-energy]').forEach(b => b.addEventListener('click', () => {
            smState.energy = b.dataset.smEnergy || 'auto';
            smSyncUI();
        }));

        const likedCard = lab.querySelector('#sm-liked-card');
        const likedSw = lab.querySelector('#sm-liked-switch');
        if (likedSw) {
            likedSw.addEventListener('change', () => {
                smState.likedOnly = !!likedSw.selected;
                smSyncUI();
            });
        }
        if (likedCard) {
            likedCard.addEventListener('click', (e) => {
                if (e.target && e.target.closest && e.target.closest('md-switch')) return;
                smState.likedOnly = !smState.likedOnly;
                smSyncUI();
            });
        }

        lab.querySelector('#sm-res-save')?.addEventListener('click', () => {
            if (!smState.resultKeys.length) return;
            const nameInp = lab.querySelector('#sm-res-name');
            const plName = (nameInp && nameInp.value.trim()) || smState.lastName || 'Smart Mix';
            const PL_KEY = 'mp_mobile_playlists_v1';
            let pls = [];
            try { pls = JSON.parse(localStorage.getItem(PL_KEY) || '[]') || []; } catch (e) {}
            const newPl = {
                id: 'pl_ai_' + Date.now(),
                name: plName,
                mode: 'manual',
                ai: true,
                coverType: 'default',
                trackKeys: smState.resultKeys.slice()
            };
            pls.unshift(newPl);
            localStorage.setItem(PL_KEY, JSON.stringify(pls));
            addUsage(smState.lastTokens, plName);
            closeAiLab();
            if (typeof window.__refreshMobileLibraryViews === 'function') window.__refreshMobileLibraryViews();
            if (typeof window.__setMobileNav === 'function') window.__setMobileNav('playlists', newPl.id);
            if (typeof showToast === 'function') {
                showToast(tr('ai.toast_pl_created', 'Đã tạo "{name}" ({n} bài)!', { name: plName, n: smState.resultKeys.length }), 'auto_awesome', 3500);
            }
        });

        lab.querySelector('#sm-res-play')?.addEventListener('click', () => {
            if (!smState.resultTracks.length) return;
            if (typeof playlist !== 'undefined' && Array.isArray(playlist) && typeof playTrack === 'function') {
                playlist.length = 0;
                smState.resultTracks.forEach(x => { if (x) playlist.push(x); });
                if (typeof currentIndex !== 'undefined') currentIndex = -1;
                playTrack(0);
                document.body.classList.add('m-mini-visible');
                closeAiLab();
            }
        });
    }

    const $ = (id) => document.getElementById(id);

    function hasAiConfigured() {
        cfg = loadCfg();
        return !!(cfg.apiKey && cfg.apiKey.trim());
    }

    function openAiLab(forceOpenLab) {
        injectStyles();
        ensureModals();
        syncAllSettingsHosts();
        if (!forceOpenLab && !hasAiConfigured()) {
            openAiSettingsInApp(true);
            return;
        }
        const lab = document.getElementById('ai-playlist-lab-modal');
        if (!lab) return;
        labOpen = true;
        lab.classList.add('open');
        if (document.documentElement.classList.contains('reduce-motion')) {
            lab.classList.add('show');
        } else {
            requestAnimationFrame(() => requestAnimationFrame(() => lab.classList.add('show')));
        }
    }
    function closeAiLab() {
        const lab = document.getElementById('ai-playlist-lab-modal');
        labOpen = false;
        pendingOpenLabAfterSetup = false;
        if (!lab) return;
        lab.classList.remove('show');
        if (document.documentElement.classList.contains('reduce-motion')) {
            lab.classList.remove('open');
        } else {
            setTimeout(() => { if (!labOpen) lab.classList.remove('open'); }, 280);
        }
    }

    function handleAndroidBackForAi() {
        if (isLocalSheetOpen()) {
            closeLocalSheet();
            return true;
        }
        const stSheet = document.getElementById('st-sheet');
        if (stSheet && (stSheet.classList.contains('show') || stSheet.classList.contains('open'))) {
            if (typeof window.__closeSheet === 'function') window.__closeSheet();
            return true;
        }
        const lab = document.getElementById('ai-playlist-lab-modal');
        if (lab && (labOpen || lab.classList.contains('open'))) {
            closeAiLab();
            return true;
        }
        const settingsOverlay = document.getElementById('settings-overlay');
        if (pendingOpenLabAfterSetup && settingsOverlay && settingsOverlay.classList.contains('open')) {
            pendingOpenLabAfterSetup = false;
            document.getElementById('settings-close-btn')?.click();
            return true;
        }
        return false;
    }

    function collectLibraryMetadata() {
        const pool = [];
        const seen = new Set();
        const addItem = (t, idx) => {
            if (!t) return;
            const loc = String(t.nativeLocation || t.rawName || t.name || '');
            const key = (loc || (t.name + '|' + idx)).toLowerCase();
            if (seen.has(key)) return;
            seen.add(key);
            const ext = String(t.ext || (String(t.name || '').split('.').pop()) || '').toLowerCase();
            const fileType = (t.file && t.file.type) ? String(t.file.type) : (ext ? ('audio/' + ext) : 'audio/*');
            pool.push({
                index: pool.length,
                key,
                title: String(t.name || ''),
                artist: String(t.artist || 'UNKNOWN ARTIST'),
                album: String(t.album || ''),
                year: String(t.year || ''),
                genre: String(t.genre || ''),
                fileType,
                extension: ext,
                durationSec: Math.round(Number(t.duration) || 0),
                liked: !!(window.__isLiked && window.__isLiked(t))
            });
        };
        if (Array.isArray(window.__mobileLibrary)) window.__mobileLibrary.forEach(addItem);
        if (typeof playlist !== 'undefined' && Array.isArray(playlist)) playlist.forEach(addItem);
        return cfg.safeToken ? pool.slice(0, 120) : pool.slice(0, 350);
    }

    function parseJsonResponse(rawText) {
        const cleaned = String(rawText || '').replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();
        const start = cleaned.indexOf('{');
        const end = cleaned.lastIndexOf('}');
        const jsonStr = (start >= 0 && end > start) ? cleaned.slice(start, end + 1) : cleaned;
        return JSON.parse(jsonStr);
    }

    async function callAiForPlaylist(tracks, reqSpec) {
        cfg = loadCfg();
        if (!cfg.apiKey) throw new Error(tr('ai.err_no_key', 'Chưa nhập Google Gemini API Key.'));
        let activeModel = cfg.model;
        if (!activeModel) {
            const list = await fetchGeminiModels(cfg.apiKey, true);
            activeModel = list[0] || '';
        }
        if (!activeModel) throw new Error(tr('ai.err_no_model', 'Không tìm thấy mô hình Gemini khả dụng cho API Key này.'));

        const schemaInstruction = `Return ONLY a single valid JSON object (no markdown fences, no commentary) with exact schema: {"playlistName":"string","description":"string","trackKeys":["string"]}. Pick only from provided items' "key" values, between ${reqSpec.minSongs} and ${reqSpec.maxSongs} songs.`;
        const userPayload = JSON.stringify({
            request: reqSpec,
            tracks: tracks.map(t => cfg.safeToken
                ? { key: t.key, title: t.title, artist: t.artist, type: t.fileType, ext: t.extension }
                : { key: t.key, title: t.title, artist: t.artist, album: t.album, year: t.year, genre: t.genre, type: t.fileType, ext: t.extension, durationSec: t.durationSec, liked: t.liked })
        });
        const sysMsg = `${cfg.systemPrompt}\n\n${schemaInstruction}`;

        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(activeModel)}:generateContent?key=${encodeURIComponent(cfg.apiKey)}`;
        const res = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                systemInstruction: { parts: [{ text: sysMsg }] },
                contents: [{ role: 'user', parts: [{ text: userPayload }] }],
                generationConfig: { responseMimeType: 'application/json', temperature: Math.min(1.4, 0.4 + reqSpec.discovery * 0.18) }
            })
        });
        const data = await res.json();
        if (!res.ok) throw new Error((data && data.error && data.error.message) || ('HTTP ' + res.status));
        const txt = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
        const estTokens = Number(data?.usageMetadata?.totalTokenCount) || Math.round((sysMsg.length + userPayload.length + txt.length) / 4);
        return { parsed: parseJsonResponse(txt), tokensEst: estTokens };
    }

    async function handleGeneratePlaylist() {
        if (!hasAiConfigured()) {
            openAiSettingsInApp(true);
            return;
        }
        const promptTxt = (document.getElementById('sm-prompt-input')?.value || smState.prompt || '').trim();
        if (!promptTxt) {
            if (typeof showToast === 'function') showToast(smLang('Hãy nhập mô tả hoặc chọn một gợi ý trước nhé!', 'Enter a prompt or pick a suggestion first!', '请先输入描述或选择建议！', '請先輸入描述或選擇建議！'), 'info', 2600);
            document.getElementById('sm-prompt-input')?.focus();
            return;
        }
        let tracks = collectLibraryMetadata();
        if (smState.likedOnly) {
            tracks = tracks.filter(t => t.liked);
            if (!tracks.length) {
                if (typeof showToast === 'function') showToast(smLang('Bạn chưa có bài hát nào trong mục Yêu thích!', 'You have no liked songs yet!', '你还没有喜欢的歌曲！', '你還沒有喜歡的歌曲！'), 'favorite', 3000);
                return;
            }
        }
        if (!tracks.length) {
            if (typeof showToast === 'function') showToast(tr('ai.toast_empty_lib', 'Thư viện nhạc đang trống, hãy thêm nhạc trước!'), 'music_off', 3000);
            return;
        }
        smState.thinking = true;
        smSyncUI();
        try {
            let maxS, minS;
            if (smState.length === 'custom') {
                const a = Math.max(1, Math.min(500, parseInt(smState.customMin, 10) || 1));
                const b = Math.max(1, Math.min(500, parseInt(smState.customMax, 10) || a));
                minS = Math.min(tracks.length, Math.min(a, b));
                maxS = Math.min(tracks.length, Math.max(a, b));
            } else {
                maxS = smState.length === 'auto' ? 25 : Number(smState.length);
                minS = Math.min(tracks.length, smState.length === 'auto' ? 8 : Math.max(5, Math.floor(maxS * 0.6)));
            }
            const energyMap = { auto: 3, chill: 2, steady: 3, upbeat: 5 };
            const spec = {
                feel: promptTxt,
                energyMode: smState.energy,
                energy: energyMap[smState.energy] || 3,
                discovery: 3,
                minSongs: minS,
                maxSongs: Math.min(tracks.length, maxS),
                likedSongsOnly: !!smState.likedOnly,
                prioritizeFavorites: !!smState.likedOnly
            };
            const { parsed, tokensEst } = await callAiForPlaylist(tracks, spec);
            const validKeys = new Set(tracks.map(t => t.key));
            const rawKeys = Array.isArray(parsed?.trackKeys) ? parsed.trackKeys : [];
            const chosenKeys = [];
            const seenChosen = new Set();
            for (const rk of rawKeys) {
                const k = String(rk || '').toLowerCase().trim();
                if (k && validKeys.has(k) && !seenChosen.has(k)) {
                    seenChosen.add(k);
                    chosenKeys.push(k);
                }
            }
            if (!chosenKeys.length) throw new Error(tr('ai.err_no_valid_tracks', 'AI không trả về bài hát hợp lệ nào trong thư viện.'));

            const fullMap = smFindFullTrackMap();
            smState.lastQuery = promptTxt;
            smState.lastName = String(parsed?.playlistName || '').trim() || promptTxt;
            smState.lastTokens = tokensEst;
            smState.resultKeys = chosenKeys;
            smState.resultTracks = chosenKeys.map(k => fullMap.get(k)).filter(Boolean);
            smRenderResult();
            smSetView('result');
        } catch (err) {
            if (typeof showToast === 'function') {
                showToast(tr('ai.toast_pl_err', 'Lỗi tạo danh sách phát AI: {err}', { err: (err && err.message ? err.message : String(err)) }), 'error', 4200);
            }
        } finally {
            smState.thinking = false;
            smSyncUI();
        }
    }

    // ===== DỊCH LỜI BÀI HÁT BẰNG AI (LƯU TRONG APP, XÓA KHI RESET / REBUILD DB) =====
    let lyricTranslating = false;
    function loadTransMap() {
        try {
            const o = JSON.parse(localStorage.getItem(LYRIC_TRANS_KEY) || '{}');
            return (o && typeof o === 'object') ? o : {};
        } catch (e) { return {}; }
    }
    function saveTransMap(map) {
        try { localStorage.setItem(LYRIC_TRANS_KEY, JSON.stringify(map || {})); } catch (e) {}
    }
    function countSavedTranslations() {
        return Object.keys(loadTransMap()).length;
    }
    function isShowTranslatedOn() {
        try { return localStorage.getItem(LYRIC_SHOW_KEY) !== 'false'; } catch (e) { return true; }
    }
    function setShowTranslatedOn(on) {
        try { localStorage.setItem(LYRIC_SHOW_KEY, on ? 'true' : 'false'); } catch (e) {}
    }
    function lyricTrackStorageKey(track) {
        if (!track) return '';
        const base = String(track.nativeLocation || track.rawName || track.name || '').toLowerCase().trim();
        const artist = String(track.artist || '').toLowerCase().trim();
        const lrcHash = hashKey(String(track.lyricsRaw || (Array.isArray(track.lyrics) ? track.lyrics.map(x => x.text).join('\n') : '')));
        return base + '|' + artist + '|' + lrcHash;
    }
    function getSavedTranslation(track, lang) {
        if (!track || !Array.isArray(track.lyrics) || !track.lyrics.length) return null;
        const map = loadTransMap();
        const entry = map[lyricTrackStorageKey(track)];
        if (!entry || !Array.isArray(entry.lines)) return null;
        if (lang && String(entry.lang || '').toLowerCase() !== String(lang).toLowerCase()) return null;
        return entry;
    }
    function getActiveLyricTranslation(track) {
        if (!track || !isShowTranslatedOn()) return null;
        cfg = loadCfg();
        const entry = getSavedTranslation(track, cfg.translateLang) || getSavedTranslation(track, '');
        if (!entry) return null;
        return { active: true, bilingual: !!cfg.bilingualLyrics, lang: entry.lang || cfg.translateLang, lines: entry.lines };
    }
    function clearAllLyricTranslations(silent) {
        try { localStorage.removeItem(LYRIC_TRANS_KEY); } catch (e) {}
        if (typeof renderLyrics === 'function') renderLyrics();
        if (typeof syncLyrics === 'function') syncLyrics();
        syncAiTranslateBtn();
        if (!silent && typeof showToast === 'function') {
            showToast(tr('ai.toast_trans_cleared', 'Đã xóa toàn bộ bản dịch lời bài hát đã lưu!'), 'delete_sweep', 2600);
        }
    }
    function syncAiTranslateBtn() {
        const pcBtn = document.getElementById('lyric-translate-btn');
        const pcLbl = document.getElementById('lyric-translate-label');
        const mBtn = document.getElementById('m-lyric-translate');
        const track = (typeof playlist !== 'undefined' && typeof currentIndex !== 'undefined' && currentIndex >= 0) ? playlist[currentIndex] : null;
        const hasLyrics = !!(track && Array.isArray(track.lyrics) && track.lyrics.length > 0);
        cfg = loadCfg();
        const saved = hasLyrics ? getSavedTranslation(track, cfg.translateLang) : null;
        const active = !!(saved && isShowTranslatedOn());
        [pcBtn, mBtn].forEach(b => {
            if (!b) return;
            b.classList.toggle('active', active);
            b.classList.toggle('busy', lyricTranslating);
            b.disabled = lyricTranslating;
            const ico = b.querySelector('.material-symbols-rounded');
            if (ico) ico.textContent = lyricTranslating ? 'sync' : 'translate';
        });
        if (pcBtn) {
            pcBtn.style.display = hasLyrics ? '' : 'none';
            pcBtn.title = saved
                ? (active
                    ? tr('ai.translate_tip_active', 'Đang hiển thị bản dịch ({lang}) — bấm để ẩn, chuột phải đổi ngôn ngữ', { lang: cfg.translateLang })
                    : tr('ai.translate_tip_saved', 'Đã có bản dịch ({lang}) — bấm để hiện', { lang: cfg.translateLang }))
                : tr('ai.translate_tip_new', 'Dịch lời sang {lang} bằng AI (chuột phải để đổi ngôn ngữ)', { lang: cfg.translateLang });
        }
        if (pcLbl) {
            pcLbl.textContent = lyricTranslating ? tr('ai.translating', 'Đang dịch...') : (active ? cfg.translateLang : tr('ai.translate_btn', 'Dịch'));
        }
    }
    function openTranslateLangPicker(translateAfter, anchorEl) {
        cfg = loadCfg();
        const list = TRANSLATE_LANGS.slice();
        if (cfg.translateLang && !list.includes(cfg.translateLang)) list.unshift(cfg.translateLang);
        const options = list.map(l => l === CUSTOM_LANG_VAL ? { value: CUSTOM_LANG_VAL, label: tr('ai.translate_custom', 'Tùy chỉnh...') } : l);
        openChoiceSheet(tr('ai.translate_lang', 'Ngôn ngữ dịch lời bài hát'), options, cfg.translateLang, async (val) => {
            let chosen = val;
            if (val === CUSTOM_LANG_VAL) {
                const custom = await askText(tr('ai.translate_custom_title', 'Ngôn ngữ dịch tùy chỉnh'), tr('ai.translate_custom_label', 'Ví dụ: Tiếng Việt, English, Thai...'));
                if (!custom || !custom.trim()) return;
                chosen = custom.trim();
            }
            cfg.translateLang = chosen;
            saveCfg(cfg);
            syncAllSettingsHosts();
            syncAiTranslateBtn();
            if (translateAfter) {
                await translateCurrentTrackLyrics(true);
            } else {
                if (typeof renderLyrics === 'function') renderLyrics();
                if (typeof syncLyrics === 'function') syncLyrics();
            }
        }, anchorEl);
    }
    async function callAiForLyricTranslation(track, targetLang) {
        cfg = loadCfg();
        if (!cfg.apiKey) throw new Error(tr('ai.err_no_key', 'Chưa nhập Google Gemini API Key.'));
        let activeModel = cfg.model;
        if (!activeModel) {
            const list = await fetchGeminiModels(cfg.apiKey, true);
            activeModel = list[0] || '';
        }
        if (!activeModel) throw new Error(tr('ai.err_no_model', 'Không tìm thấy mô hình Gemini khả dụng cho API Key này.'));

        const items = [];
        track.lyrics.forEach((l, i) => {
            const txt = String(l && l.text || '').trim();
            if (txt) items.push({ i, t: txt });
        });
        if (!items.length) throw new Error(tr('ai.err_no_lyric_content', 'Lời bài hát không có nội dung để dịch.'));

        const sysMsg = `You are an expert song lyric translator. First detect the primary language of the lyrics. If the lyrics are ALREADY predominantly written in "${targetLang}" (same language, ignoring occasional loanwords, names, or short foreign phrases), return ONLY {"sameLanguage":true,"detectedLanguage":"<detected language>","lines":[]} and do NOT translate. Otherwise, translate every lyric line naturally into "${targetLang}" preserving poetic tone, emotion, and line-by-line alignment, and return ONLY a valid JSON object with exact schema: {"sameLanguage":false,"detectedLanguage":"<detected language>","lines":[{"i":0,"t":"translated line"}]}. Keep the exact "i" indices from the input. Do not merge or skip lines.`;
        const userPayload = JSON.stringify({
            title: String(track.name || ''),
            artist: String(track.artist || ''),
            targetLanguage: targetLang,
            lines: items
        });
        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(activeModel)}:generateContent?key=${encodeURIComponent(cfg.apiKey)}`;
        const res = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                systemInstruction: { parts: [{ text: sysMsg }] },
                contents: [{ role: 'user', parts: [{ text: userPayload }] }],
                generationConfig: { responseMimeType: 'application/json', temperature: 0.3 }
            })
        });
        const data = await res.json();
        if (!res.ok) throw new Error((data && data.error && data.error.message) || ('HTTP ' + res.status));
        const txt = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
        const parsed = parseJsonResponse(txt);
        const estTokens = Number(data?.usageMetadata?.totalTokenCount) || Math.round((sysMsg.length + userPayload.length + txt.length) / 4);
        if (parsed && parsed.sameLanguage === true) {
            return { sameLanguage: true, detectedLanguage: String(parsed.detectedLanguage || targetLang), lines: [], tokensEst: estTokens };
        }
        const out = new Array(track.lyrics.length).fill('');
        if (Array.isArray(parsed && parsed.lines)) {
            parsed.lines.forEach((row, pos) => {
                if (typeof row === 'string') {
                    if (items[pos]) out[items[pos].i] = row.trim();
                } else if (row && typeof row.i === 'number' && row.i >= 0 && row.i < out.length) {
                    out[row.i] = String(row.t || '').trim();
                }
            });
        }
        return { sameLanguage: false, detectedLanguage: String((parsed && parsed.detectedLanguage) || ''), lines: out, tokensEst: estTokens };
    }
    async function translateCurrentTrackLyrics(forceRetranslate) {
        if (lyricTranslating) return;
        const track = (typeof playlist !== 'undefined' && typeof currentIndex !== 'undefined' && currentIndex >= 0) ? playlist[currentIndex] : null;
        if (!track || !Array.isArray(track.lyrics) || !track.lyrics.length) {
            if (typeof showToast === 'function') showToast(tr('ai.toast_no_lyrics', 'Bài hát này chưa có lời để dịch!'), 'lyrics', 2600);
            return;
        }
        cfg = loadCfg();
        const existing = getSavedTranslation(track, cfg.translateLang);
        if (existing && !forceRetranslate) {
            const nextShow = !isShowTranslatedOn();
            setShowTranslatedOn(nextShow);
            if (typeof renderLyrics === 'function') renderLyrics();
            if (typeof syncLyrics === 'function') syncLyrics();
            syncAiTranslateBtn();
            if (typeof showToast === 'function') {
                showToast(nextShow
                    ? tr('ai.toast_trans_shown', 'Đang hiển thị bản dịch ({lang})', { lang: cfg.translateLang })
                    : tr('ai.toast_trans_hidden', 'Đã ẩn bản dịch lời bài hát'), 'translate', 2000);
            }
            return;
        }
        if (!hasAiConfigured()) {
            openAiSettingsInApp(false);
            if (typeof showToast === 'function') showToast(tr('ai.toast_need_key', 'Hãy nhập Google Gemini API Key để dịch lời bài hát!'), 'key', 3000);
            return;
        }
        lyricTranslating = true;
        syncAiTranslateBtn();
        try {
            if (typeof showToast === 'function') showToast(tr('ai.toast_translating', 'Đang dịch lời sang {lang}...', { lang: cfg.translateLang }), 'translate', 2400);
            const { sameLanguage, lines, tokensEst } = await callAiForLyricTranslation(track, cfg.translateLang);
            if (sameLanguage) {
                addUsage(tokensEst, 'Kiểm tra ngôn ngữ: ' + (track.name || 'Lyric'));
                syncAllSettingsHosts();
                if (typeof showToast === 'function') {
                    showToast(tr('ai.toast_same_lang', 'Lời bài hát đã ở ngôn ngữ {lang} rồi, không cần dịch!', { lang: cfg.translateLang }), 'info', 3200);
                }
                return;
            }
            if (!lines.some(Boolean)) throw new Error(tr('ai.err_no_valid_trans', 'AI không trả về dòng dịch hợp lệ.'));
            const map = loadTransMap();
            const storageKey = lyricTrackStorageKey(track);
            map[storageKey] = { lang: cfg.translateLang, lines, ts: Date.now() };
            // Giới hạn nhẹ ~80 bài để không phình localStorage quá lớn
            const keys = Object.keys(map);
            if (keys.length > 80) {
                keys.sort((a, b) => (map[a].ts || 0) - (map[b].ts || 0));
                keys.slice(0, keys.length - 80).forEach(k => delete map[k]);
            }
            saveTransMap(map);
            setShowTranslatedOn(true);
            addUsage(tokensEst, 'Dịch: ' + (track.name || 'Lyric'));
            syncAllSettingsHosts();
            if (typeof renderLyrics === 'function') renderLyrics();
            if (typeof syncLyrics === 'function') syncLyrics();
            if (typeof showToast === 'function') showToast(tr('ai.toast_trans_done', 'Đã dịch & lưu lời ({lang})!', { lang: cfg.translateLang }), 'check_circle', 3000);
        } catch (err) {
            if (typeof showToast === 'function') {
                showToast(tr('ai.toast_trans_err', 'Lỗi dịch lời bài hát: {err}', { err: (err && err.message ? err.message : String(err)) }), 'error', 4000);
            }
        } finally {
            lyricTranslating = false;
            syncAiTranslateBtn();
        }
    }

    function migrateLegacyAiPlaylists() {
        try {
            const legacyRaw = localStorage.getItem('mp_user_playlists_v1');
            if (!legacyRaw) return;
            const legacy = JSON.parse(legacyRaw);
            if (!Array.isArray(legacy) || !legacy.length) {
                localStorage.removeItem('mp_user_playlists_v1');
                return;
            }
            const PL_KEY = 'mp_mobile_playlists_v1';
            let cur = [];
            try { cur = JSON.parse(localStorage.getItem(PL_KEY) || '[]') || []; } catch (e) {}
            const seenIds = new Set(cur.map(p => p && p.id).filter(Boolean));
            let moved = 0;
            legacy.forEach(p => {
                if (!p || !p.id || seenIds.has(p.id)) return;
                if (p.iconShape === 'clover') p.iconShape = 'star';
                if (p.iconBg === '#7c3aed') p.iconBg = '#c4b5fd';
                cur.unshift(p);
                seenIds.add(p.id);
                moved++;
            });
            if (moved > 0) {
                localStorage.setItem(PL_KEY, JSON.stringify(cur));
                if (typeof window.__refreshMobileLibraryViews === 'function') window.__refreshMobileLibraryViews();
            }
            localStorage.removeItem('mp_user_playlists_v1');
        } catch (e) {}
    }

    document.addEventListener('DOMContentLoaded', () => {
        injectStyles();
        ensureModals();
        migrateLegacyAiPlaylists();
        syncAllSettingsHosts();
        if (cfg.apiKey && !fetchedModels.length) {
            fetchGeminiModels(cfg.apiKey, true);
        }
        document.getElementById('m-pl-ai-btn')?.addEventListener('click', () => openAiLab(false));
        const pcTrBtn = document.getElementById('lyric-translate-btn');
        if (pcTrBtn) {
            pcTrBtn.addEventListener('click', () => translateCurrentTrackLyrics(false));
            pcTrBtn.addEventListener('contextmenu', (e) => { e.preventDefault(); openTranslateLangPicker(true, pcTrBtn); });
        }
        const mTrBtn = document.getElementById('m-lyric-translate');
        if (mTrBtn) {
            let lpTimer = 0, lpFired = false;
            mTrBtn.addEventListener('pointerdown', () => {
                lpFired = false;
                clearTimeout(lpTimer);
                lpTimer = setTimeout(() => { lpFired = true; openTranslateLangPicker(true); }, 550);
            });
            ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => mTrBtn.addEventListener(ev, () => clearTimeout(lpTimer)));
            mTrBtn.addEventListener('click', () => { if (lpFired) { lpFired = false; return; } translateCurrentTrackLyrics(false); });
        }
        syncAiTranslateBtn();
        document.querySelector('.st-tab[data-tab="ai"]')?.addEventListener('click', () => {
            syncAllSettingsHosts();
            if (cfg.apiKey && !fetchedModels.length && !fetchingModels) {
                fetchGeminiModels(cfg.apiKey, true);
            }
        });
        const prevAndroidBack = window.__androidHandleBack;
        window.__androidHandleBack = function () {
            if (handleAndroidBackForAi()) return true;
            return typeof prevAndroidBack === 'function' ? prevAndroidBack.apply(this, arguments) : false;
        };
    });
    window.__openAiPlaylistLab = () => openAiLab(false);
    window.__openAiSettings = () => openAiSettingsInApp(false);
    window.__handleAndroidBackAi = handleAndroidBackForAi;
    window.__getAiLyricTranslation = getActiveLyricTranslation;
    window.__clearAiLyricTranslations = clearAllLyricTranslations;
    window.__syncAiTranslateBtn = syncAiTranslateBtn;
    window.__translateCurrentLyrics = () => translateCurrentTrackLyrics(false);
    window.__onAiLanguageChanged = function () {
        syncAllSettingsHosts();
        syncAiTranslateBtn();
    };
})();
