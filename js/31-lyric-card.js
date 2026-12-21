// --- LYRIC CARD GENERATOR (PC & MOBILE, M3 EXPRESSIVE) ---
(function () {
    const MAX_LINES = 4;
    const lcLang = () => localStorage.getItem('settings_language') || document.documentElement.lang || 'vi';
    const T = (vi, en, cn, tw) => {
        const l = lcLang();
        if (l === 'zh-TW') return tw !== undefined ? tw : (window.__phrase ? window.__phrase(vi, en) : en);
        if (/^zh/i.test(l)) return cn !== undefined ? cn : (window.__phrase ? window.__phrase(vi, en) : en);
        return /^en/i.test(l) ? en : vi;
    };
    let selectedIndices = [];
    let currentStyle = 'album'; // 'album' | 'dark' | 'light'
    let includeTrans = true;
    let currentTrackRef = null;
    let cachedCoverImg = null;
    let cachedCoverSrc = '';
    let cachedPalette = null;

    function getTrack() {
        try {
            const st = window.__mcpPlayerApi && window.__mcpPlayerApi.getState ? window.__mcpPlayerApi.getState() : null;
            if (st && st.track) return st.track;
        } catch (e) {}
        return null;
    }

    function getTranslation(track) {
        try {
            if (typeof window.__getAiLyricTranslation === 'function') {
                return window.__getAiLyricTranslation(track);
            }
        } catch (e) {}
        return null;
    }

    function injectStyles() {
        if (document.getElementById('lyric-card-style')) return;
        const st = document.createElement('style');
        st.id = 'lyric-card-style';
        st.textContent = `
          #lyric-card-modal{position:fixed;inset:0;z-index:9620;display:none;align-items:center;justify-content:center;padding:20px;background:rgba(0,0,0,.56);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);opacity:0;transition:opacity .24s cubic-bezier(.2,0,0,1);}
          #lyric-card-modal.open{display:flex;}
          #lyric-card-modal.show{opacity:1;}
          .lc-dialog{width:min(880px,100%);max-height:min(88vh,760px);display:flex;flex-direction:column;background:var(--md-sys-color-surface-container-low,var(--md-sys-color-surface));color:var(--md-sys-color-on-surface);border-radius:28px;border:1px solid var(--playlist-border);box-shadow:0 24px 64px rgba(0,0,0,.38);overflow:hidden;font-family:var(--app-font);transform:scale(.95);transition:transform .32s var(--mp-spring-spatial,cubic-bezier(.2,0,0,1));}
          #lyric-card-modal.show .lc-dialog{transform:scale(1);}
          .lc-head{display:flex;align-items:center;gap:12px;padding:16px 20px;border-bottom:1px solid var(--playlist-border);background:var(--md-sys-color-surface-container,var(--md-sys-color-surface));flex-shrink:0;}
          .lc-head h3{margin:0;flex:1;font-size:calc(19px * var(--font-scale-factor,1));font-weight:700;}
          .lc-close{width:40px;height:40px;border-radius:50%;border:none;background:var(--md-sys-color-surface-variant);color:var(--md-sys-color-on-surface-variant);display:grid;place-items:center;cursor:pointer;transition:transform .18s var(--mp-spring-spatial),background .18s;}
          .lc-close:active{transform:scale(.92);}
          .lc-body{flex:1;min-height:0;display:grid;grid-template-columns:340px 1fr;gap:20px;padding:20px;overflow-y:auto;}
          .lc-preview-col{display:flex;flex-direction:column;align-items:center;gap:14px;}
          .lc-canvas-wrap{width:100%;max-width:320px;aspect-ratio:4/5;border-radius:22px;overflow:hidden;box-shadow:0 14px 36px rgba(0,0,0,.28);background:#121216;display:grid;place-items:center;}
          #lc-canvas{width:100%;height:100%;display:block;}
          .lc-chips{display:flex;flex-wrap:wrap;gap:8px;justify-content:center;}
          .lc-chip{display:inline-flex;align-items:center;gap:6px;padding:8px 14px;border-radius:999px;border:1px solid var(--playlist-border);background:var(--md-sys-color-surface);color:var(--md-sys-color-on-surface);font-family:var(--app-font);font-size:calc(13px * var(--font-scale-factor,1));font-weight:700;cursor:pointer;transition:transform .18s var(--mp-spring-spatial),background .18s,border-color .18s;}
          .lc-chip:active{transform:scale(.95);}
          .lc-chip.active{background:var(--md-sys-color-primary-container);color:var(--md-sys-color-on-primary-container);border-color:var(--md-sys-color-primary);}
          .lc-lines-col{display:flex;flex-direction:column;min-height:0;gap:10px;}
          .lc-lines-hint{font-size:calc(13px * var(--font-scale-factor,1));opacity:.72;font-weight:600;display:flex;align-items:center;justify-content:space-between;gap:8px;}
          .lc-lines-list{flex:1;min-height:200px;overflow-y:auto;display:flex;flex-direction:column;gap:6px;padding-right:4px;}
          .lc-line-btn{width:100%;text-align:left;padding:11px 14px;border-radius:16px;border:1px solid transparent;background:color-mix(in srgb,var(--md-sys-color-on-surface) 6%,transparent);color:var(--md-sys-color-on-surface);font-family:var(--app-font);font-size:calc(14.5px * var(--font-scale-factor,1));font-weight:600;line-height:1.4;cursor:pointer;display:flex;align-items:flex-start;gap:10px;transition:transform .16s var(--mp-spring-spatial),background .16s,border-color .16s;}
          .lc-line-btn:active{transform:scale(.985);}
          .lc-line-btn.sel{background:var(--md-sys-color-secondary-container);color:var(--md-sys-color-on-secondary-container);border-color:var(--md-sys-color-primary);font-weight:700;}
          .lc-line-chk{font-size:18px;margin-top:2px;opacity:.45;flex-shrink:0;}
          .lc-line-btn.sel .lc-line-chk{opacity:1;color:var(--md-sys-color-primary);}
          .lc-foot{display:flex;align-items:center;justify-content:flex-end;gap:10px;padding:14px 20px;border-top:1px solid var(--playlist-border);background:var(--md-sys-color-surface-container,var(--md-sys-color-surface));flex-shrink:0;}
          .lc-btn-sec{display:inline-flex;align-items:center;gap:8px;padding:11px 20px;border-radius:999px;border:none;background:var(--md-sys-color-secondary-container);color:var(--md-sys-color-on-secondary-container);font-family:var(--app-font);font-size:calc(14px * var(--font-scale-factor,1));font-weight:700;cursor:pointer;transition:transform .18s var(--mp-spring-spatial);}
          .lc-btn-pri{display:inline-flex;align-items:center;gap:8px;padding:11px 22px;border-radius:999px;border:none;background:var(--md-sys-color-primary);color:var(--md-sys-color-on-primary);font-family:var(--app-font);font-size:calc(14px * var(--font-scale-factor,1));font-weight:700;cursor:pointer;transition:transform .18s var(--mp-spring-spatial);}
          .lc-btn-sec:active,.lc-btn-pri:active{transform:scale(.96);}
          html.m-ui #lyric-card-modal{padding:0;}
          html.m-ui .lc-dialog{width:100%;height:100%;max-height:100%;border-radius:0;border:none;}
          html.m-ui .lc-head{padding-top:calc(12px + var(--sat,env(safe-area-inset-top,0px)));}
          html.m-ui .lc-body{grid-template-columns:1fr;padding:16px;gap:16px;}
          html.m-ui .lc-canvas-wrap{max-width:250px;}
          html.m-ui .lc-foot{padding:12px 16px calc(14px + var(--sab,env(safe-area-inset-bottom,0px)));justify-content:space-between;}
          html.m-ui .lc-foot .lc-btn-sec,html.m-ui .lc-foot .lc-btn-pri{flex:1;justify-content:center;}
          html.reduce-motion #lyric-card-modal,html.reduce-motion .lc-dialog{transition:none !important;transform:none !important;}
        `;
        document.head.appendChild(st);
    }

    function ensureModal() {
        injectStyles();
        let modal = document.getElementById('lyric-card-modal');
        if (modal) return modal;
        modal = document.createElement('div');
        modal.id = 'lyric-card-modal';
        modal.setAttribute('role', 'dialog');
        modal.setAttribute('aria-modal', 'true');
        modal.innerHTML = `
          <div class="lc-dialog">
            <div class="lc-head">
              <span class="material-symbols-rounded" style="color:var(--md-sys-color-primary);">style</span>
              <h3>Lyric Card</h3>
              <button type="button" class="lc-close" id="lc-close-btn" aria-label="${T('Đóng', 'Close', '关闭', '關閉')}"><span class="material-symbols-rounded">close</span></button>
            </div>
            <div class="lc-body">
              <div class="lc-preview-col">
                <div class="lc-canvas-wrap"><canvas id="lc-canvas" width="1080" height="1350"></canvas></div>
                <div class="lc-chips" id="lc-style-chips">
                  <button type="button" class="lc-chip active" data-lc-style="album">${T('Album', 'Album', '专辑', '專輯')}</button>
                  <button type="button" class="lc-chip" data-lc-style="dark">${T('Tối', 'Dark', '深色', '深色')}</button>
                  <button type="button" class="lc-chip" data-lc-style="light">${T('Sáng', 'Light', '浅色', '淺色')}</button>
                  <button type="button" class="lc-chip" id="lc-trans-chip" style="display:none;"><span class="material-symbols-rounded" style="font-size:16px;">translate</span><span id="lc-trans-label">${T('Kèm dịch', 'With translation', '附带翻译', '附帶翻譯')}</span></button>
                </div>
              </div>
              <div class="lc-lines-col">
                <div class="lc-lines-hint">
                  <span id="lc-hint-text">${T('Chọn tối đa 4 câu lời bài hát', 'Pick up to 4 lyric lines', '最多选择 4 句歌词', '最多選擇 4 句歌詞')}</span>
                  <span id="lc-sel-count">0/4</span>
                </div>
                <div class="lc-lines-list" id="lc-lines-list"></div>
              </div>
            </div>
            <div class="lc-foot">
              <button type="button" class="lc-btn-sec" id="lc-download-btn"><span class="material-symbols-rounded" style="font-size:19px;">download</span><span id="lc-dl-label">${T('Tải PNG', 'Save PNG', '保存 PNG', '儲存 PNG')}</span></button>
              <button type="button" class="lc-btn-pri" id="lc-share-btn"><span class="material-symbols-rounded" style="font-size:19px;">share</span><span id="lc-share-label">${T('Chia sẻ', 'Share', '分享', '分享')}</span></button>
            </div>
          </div>
        `;
        document.body.appendChild(modal);

        modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });
        document.getElementById('lc-close-btn').addEventListener('click', closeModal);
        document.querySelectorAll('[data-lc-style]').forEach(btn => {
            btn.addEventListener('click', () => {
                currentStyle = btn.getAttribute('data-lc-style') || 'album';
                document.querySelectorAll('[data-lc-style]').forEach(b => b.classList.toggle('active', b === btn));
                drawCard();
            });
        });
        document.getElementById('lc-trans-chip').addEventListener('click', (e) => {
            includeTrans = !includeTrans;
            e.currentTarget.classList.toggle('active', includeTrans);
            drawCard();
        });
        document.getElementById('lc-download-btn').addEventListener('click', downloadCard);
        document.getElementById('lc-share-btn').addEventListener('click', shareCard);
        return modal;
    }

    function loadCover(src) {
        return new Promise((resolve) => {
            if (!src) { cachedCoverImg = null; cachedCoverSrc = ''; cachedPalette = null; resolve(null); return; }
            if (cachedCoverSrc === src && cachedCoverImg) { resolve(cachedCoverImg); return; }
            const img = new Image();
            img.crossOrigin = 'anonymous';
            img.onload = () => {
                cachedCoverImg = img;
                cachedCoverSrc = src;
                cachedPalette = extractPalette(img);
                resolve(img);
            };
            img.onerror = () => { cachedCoverImg = null; cachedCoverSrc = ''; cachedPalette = null; resolve(null); };
            img.src = src;
        });
    }

    function extractPalette(img) {
        try {
            const c = document.createElement('canvas');
            c.width = 16; c.height = 16;
            const ctx = c.getContext('2d');
            ctx.drawImage(img, 0, 0, 16, 16);
            const d = ctx.getImageData(0, 0, 16, 16).data;
            let r1 = 0, g1 = 0, b1 = 0, n1 = 0;
            let r2 = 0, g2 = 0, b2 = 0, n2 = 0;
            for (let i = 0; i < d.length; i += 4) {
                const y = Math.floor((i / 4) / 16);
                if (y < 8) { r1 += d[i]; g1 += d[i + 1]; b1 += d[i + 2]; n1++; }
                else { r2 += d[i]; g2 += d[i + 1]; b2 += d[i + 2]; n2++; }
            }
            const darken = (r, g, b, f) => `rgb(${Math.round(r * f)},${Math.round(g * f)},${Math.round(b * f)})`;
            return {
                top: darken(r1 / n1, g1 / n1, b1 / n1, 0.52),
                bot: darken(r2 / n2, g2 / n2, b2 / n2, 0.34)
            };
        } catch (e) {
            return null;
        }
    }

    function roundRect(ctx, x, y, w, h, r) {
        ctx.beginPath();
        ctx.moveTo(x + r, y);
        ctx.arcTo(x + w, y, x + w, y + h, r);
        ctx.arcTo(x + w, y + h, x, y + h, r);
        ctx.arcTo(x, y + h, x, y, r);
        ctx.arcTo(x, y, x + w, y, r);
        ctx.closePath();
    }

    function wrapLines(ctx, text, maxWidth) {
        const words = String(text || '').trim().split(/\s+/).filter(Boolean);
        if (!words.length) return [];
        const out = [];
        let line = words[0];
        for (let i = 1; i < words.length; i++) {
            const test = line + ' ' + words[i];
            if (ctx.measureText(test).width <= maxWidth) line = test;
            else { out.push(line); line = words[i]; }
        }
        out.push(line);
        return out;
    }

    function drawCard() {
        const canvas = document.getElementById('lc-canvas');
        if (!canvas || !currentTrackRef) return;
        const ctx = canvas.getContext('2d');
        const W = canvas.width, H = canvas.height;
        const track = currentTrackRef;
        const cs = getComputedStyle(document.documentElement);
        const primary = cs.getPropertyValue('--md-sys-color-primary').trim() || '#D0BCFF';

        // Background
        if (currentStyle === 'light') {
            ctx.fillStyle = '#F7F4EE';
            ctx.fillRect(0, 0, W, H);
            const g = ctx.createRadialGradient(W * 0.2, H * 0.15, 40, W * 0.5, H * 0.5, W * 0.9);
            g.addColorStop(0, 'rgba(103,80,164,0.10)');
            g.addColorStop(1, 'rgba(247,244,238,0)');
            ctx.fillStyle = g;
            ctx.fillRect(0, 0, W, H);
        } else if (currentStyle === 'dark') {
            ctx.fillStyle = '#121217';
            ctx.fillRect(0, 0, W, H);
            const g = ctx.createRadialGradient(W * 0.8, H * 0.2, 40, W * 0.5, H * 0.5, W * 0.9);
            g.addColorStop(0, 'rgba(208,188,255,0.22)');
            g.addColorStop(1, 'rgba(18,18,23,0)');
            ctx.fillStyle = g;
            ctx.fillRect(0, 0, W, H);
        } else {
            const pal = cachedPalette;
            const g = ctx.createLinearGradient(0, 0, W * 0.3, H);
            g.addColorStop(0, pal ? pal.top : '#3B2D5E');
            g.addColorStop(1, pal ? pal.bot : '#171322');
            ctx.fillStyle = g;
            ctx.fillRect(0, 0, W, H);
            if (cachedCoverImg) {
                ctx.save();
                ctx.globalAlpha = 0.24;
                ctx.filter = 'blur(64px)';
                ctx.drawImage(cachedCoverImg, -80, -80, W + 160, H + 160);
                ctx.restore();
            }
            ctx.fillStyle = 'rgba(0,0,0,0.26)';
            ctx.fillRect(0, 0, W, H);
        }

        const isLight = currentStyle === 'light';
        const fg = isLight ? '#1C1B1F' : '#FFFFFF';
        const subFg = isLight ? 'rgba(28,27,31,0.68)' : 'rgba(255,255,255,0.72)';
        const fontFam = '"Google Sans Flex", "Roboto", sans-serif';
        const pad = 84;

        // Header: cover + title/artist
        const covSize = 124;
        if (cachedCoverImg) {
            ctx.save();
            roundRect(ctx, pad, pad, covSize, covSize, 24);
            ctx.clip();
            ctx.drawImage(cachedCoverImg, pad, pad, covSize, covSize);
            ctx.restore();
        } else {
            ctx.save();
            roundRect(ctx, pad, pad, covSize, covSize, 24);
            ctx.fillStyle = isLight ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.12)';
            ctx.fill();
            ctx.fillStyle = subFg;
            ctx.font = `700 44px ${fontFam}`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('♪', pad + covSize / 2, pad + covSize / 2 + 2);
            ctx.restore();
        }

        const metaX = pad + covSize + 28;
        const metaMaxW = W - pad - metaX;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillStyle = fg;
        ctx.font = `800 36px ${fontFam}`;
        const title = String(track.name || track.title || 'Unknown Track');
        let tDisp = title;
        while (ctx.measureText(tDisp).width > metaMaxW && tDisp.length > 3) tDisp = tDisp.slice(0, -2) + '…';
        ctx.fillText(tDisp, metaX, pad + 22);

        ctx.fillStyle = subFg;
        ctx.font = `600 28px ${fontFam}`;
        const artist = String(track.artist || '');
        let aDisp = artist;
        while (ctx.measureText(aDisp).width > metaMaxW && aDisp.length > 3) aDisp = aDisp.slice(0, -2) + '…';
        ctx.fillText(aDisp, metaX, pad + 72);

        // Selected lyric lines
        const trInfo = includeTrans ? getTranslation(track) : null;
        const items = selectedIndices
            .slice()
            .sort((a, b) => a - b)
            .map(idx => ({
                text: (track.lyrics[idx] && track.lyrics[idx].text) || '',
                trans: (trInfo && trInfo.active && Array.isArray(trInfo.lines)) ? (trInfo.lines[idx] || '') : ''
            }))
            .filter(x => x.text.trim());

        const totalChars = items.reduce((s, x) => s + x.text.length + (x.trans ? x.trans.length * 0.7 : 0), 0);
        const fontSize = totalChars > 180 ? 38 : (totalChars > 110 ? 44 : 52);
        const lineH = Math.round(fontSize * 1.32);
        const transFont = Math.round(fontSize * 0.62);
        const transH = Math.round(transFont * 1.32);

        const textTop = pad + covSize + 72;
        const textMaxH = H - pad - 80 - textTop;
        const maxW = W - pad * 2;

        // Measure total height to vertically center nicely
        const blocks = [];
        for (const it of items) {
            ctx.font = `800 ${fontSize}px ${fontFam}`;
            const mainWrapped = wrapLines(ctx, it.text, maxW);
            let transWrapped = [];
            if (it.trans) {
                ctx.font = `600 ${transFont}px ${fontFam}`;
                transWrapped = wrapLines(ctx, it.trans, maxW);
            }
            const bh = mainWrapped.length * lineH + (transWrapped.length ? 8 + transWrapped.length * transH : 0);
            blocks.push({ mainWrapped, transWrapped, bh });
        }
        const gapBetween = items.length > 2 ? 26 : 34;
        const totalBlockH = blocks.reduce((s, b, i) => s + b.bh + (i > 0 ? gapBetween : 0), 0);
        let curY = textTop + Math.max(0, (textMaxH - totalBlockH) / 2);

        // Subtle accent quote bar
        ctx.fillStyle = isLight ? '#6750A4' : primary;
        roundRect(ctx, pad, curY - 4, 8, Math.min(textMaxH, Math.max(48, totalBlockH + 8)), 4);
        ctx.fill();

        const textX = pad + 28;
        const textWrapW = maxW - 28;
        for (const it of items) {
            ctx.font = `800 ${fontSize}px ${fontFam}`;
            const mainWrapped = wrapLines(ctx, it.text, textWrapW);
            ctx.fillStyle = fg;
            for (const wl of mainWrapped) {
                if (curY + lineH > H - pad - 70) break;
                ctx.fillText(wl, textX, curY);
                curY += lineH;
            }
            if (it.trans) {
                ctx.font = `600 ${transFont}px ${fontFam}`;
                const transWrapped = wrapLines(ctx, it.trans, textWrapW);
                ctx.fillStyle = subFg;
                curY += 6;
                for (const tl of transWrapped) {
                    if (curY + transH > H - pad - 70) break;
                    ctx.fillText(tl, textX, curY);
                    curY += transH;
                }
            }
            curY += gapBetween;
        }

        // Footer watermark
        ctx.fillStyle = subFg;
        ctx.font = `700 24px ${fontFam}`;
        ctx.textAlign = 'left';
        ctx.fillText('MEDIA PLAYER', pad, H - pad - 24);
    }

    function renderLinePicker(track) {
        const list = document.getElementById('lc-lines-list');
        const cntEl = document.getElementById('lc-sel-count');
        if (!list) return;
        list.innerHTML = '';
        (track.lyrics || []).forEach((l, i) => {
            const txt = String(l.text || '').trim();
            if (!txt) return;
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'lc-line-btn' + (selectedIndices.includes(i) ? ' sel' : '');
            btn.innerHTML = `<span class="material-symbols-rounded lc-line-chk">${selectedIndices.includes(i) ? 'check_circle' : 'radio_button_unchecked'}</span><span>${txt.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</span>`;
            btn.addEventListener('click', () => {
                const pos = selectedIndices.indexOf(i);
                if (pos >= 0) {
                    if (selectedIndices.length > 1) selectedIndices.splice(pos, 1);
                } else {
                    if (selectedIndices.length >= MAX_LINES) selectedIndices.shift();
                    selectedIndices.push(i);
                }
                renderLinePicker(track);
                drawCard();
            });
            list.appendChild(btn);
        });
        if (cntEl) cntEl.textContent = `${selectedIndices.length}/${MAX_LINES}`;
    }

    async function openModal() {
        const track = getTrack();
        if (!track || !Array.isArray(track.lyrics) || !track.lyrics.length) {
            if (typeof showToast === 'function') showToast(T('Bài hát chưa có lời để tạo Lyric Card', 'No lyrics available to create a Lyric Card', '这首歌暂无歌词，无法创建歌词卡片', '這首歌尚無歌詞，無法建立歌詞卡片'), 'info', 2400);
            return;
        }
        currentTrackRef = track;
        const modal = ensureModal();
        const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
        const closeBtn = document.getElementById('lc-close-btn');
        if (closeBtn) closeBtn.setAttribute('aria-label', T('Đóng', 'Close', '关闭', '關閉'));
        const stAlbum = modal.querySelector('[data-lc-style="album"]'); if (stAlbum) stAlbum.textContent = T('Album', 'Album', '专辑', '專輯');
        const stDark = modal.querySelector('[data-lc-style="dark"]'); if (stDark) stDark.textContent = T('Tối', 'Dark', '深色', '深色');
        const stLight = modal.querySelector('[data-lc-style="light"]'); if (stLight) stLight.textContent = T('Sáng', 'Light', '浅色', '淺色');
        setTxt('lc-trans-label', T('Kèm dịch', 'With translation', '附带翻译', '附帶翻譯'));
        setTxt('lc-hint-text', T('Chọn tối đa 4 câu lời bài hát', 'Pick up to 4 lyric lines', '最多选择 4 句歌词', '最多選擇 4 句歌詞'));
        setTxt('lc-dl-label', T('Tải PNG', 'Save PNG', '保存 PNG', '儲存 PNG'));
        setTxt('lc-share-label', T('Chia sẻ', 'Share', '分享', '分享'));

        // Preselect active line + next line (or first 2 non-empty lines)
        const nonEmpty = track.lyrics.map((l, i) => ({ i, txt: String(l.text || '').trim() })).filter(x => x.txt);
        const activeEl = document.querySelector('#lyric-overlay .lyric-line.active');
        let startPos = 0;
        if (activeEl) {
            const allLines = Array.from(document.querySelectorAll('#lyric-overlay .lyric-line'));
            const domIdx = allLines.indexOf(activeEl);
            const found = nonEmpty.findIndex(x => x.i >= domIdx);
            if (found >= 0) startPos = found;
        }
        selectedIndices = nonEmpty.slice(startPos, startPos + 2).map(x => x.i);
        if (!selectedIndices.length && nonEmpty.length) selectedIndices = [nonEmpty[0].i];

        const trInfo = getTranslation(track);
        const transChip = document.getElementById('lc-trans-chip');
        if (transChip) {
            const hasTr = !!(trInfo && trInfo.active && Array.isArray(trInfo.lines) && trInfo.lines.some(Boolean));
            transChip.style.display = hasTr ? 'inline-flex' : 'none';
            transChip.classList.toggle('active', hasTr && includeTrans);
        }

        renderLinePicker(track);
        modal.classList.add('open');
        requestAnimationFrame(() => modal.classList.add('show'));
        await loadCover(track.cover || '');
        drawCard();
    }

    function closeModal() {
        const modal = document.getElementById('lyric-card-modal');
        if (!modal) return;
        modal.classList.remove('show');
        setTimeout(() => modal.classList.remove('open'), 240);
    }

    function canvasToBlob(canvas) {
        return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    }

    function safeFileName(track) {
        const raw = (track && (track.name || track.title)) || 'lyric-card';
        return raw.replace(/[\\/:*?"<>|]+/g, '_').trim().slice(0, 60) + '_lyric_card.png';
    }

    async function downloadCard() {
        const canvas = document.getElementById('lc-canvas');
        if (!canvas) return;
        const blob = await canvasToBlob(canvas);
        if (!blob) return;
        await window.__exportImage.save(blob, safeFileName(currentTrackRef));
    }

    async function shareCard() {
        const canvas = document.getElementById('lc-canvas');
        if (!canvas) return;
        const blob = await canvasToBlob(canvas);
        if (!blob) return;
        await window.__exportImage.share(blob, safeFileName(currentTrackRef), (currentTrackRef && (currentTrackRef.name || currentTrackRef.title)) || 'Lyric Card');
    }

    window.__openLyricCard = openModal;
    window.__closeLyricCard = function () { const m = document.getElementById('lyric-card-modal'); if (m && m.classList.contains('show')) { closeModal(); return true; } return false; };
})();
