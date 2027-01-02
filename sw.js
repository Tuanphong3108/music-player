const CACHE_PREFIX = 'media-player-';
const LEGACY_PREFIX = 'audio-player-';   // tên cũ trước khi đổi sang Media Player, để dọn cache cũ
const CACHE_VERSION = 'v2027_01_02_radio_hide_speed_android';
const SHELL_CACHE = `${CACHE_PREFIX}shell-${CACHE_VERSION}`;
// Cache runtime (font icon, thư viện CDN...) KHÔNG gắn phiên bản: trước đây mỗi lần SW cập nhật là bị xoá sạch,
// mà font đã nằm trong bộ nhớ trang nên không được tải lại -> offline mất icon.
const RUNTIME_CACHE = `${CACHE_PREFIX}runtime`;
const RUNTIME_OLD_PREFIX = `${CACHE_PREFIX}runtime-`;

const APP_SHELL = [
  './',
  './index.html',
  './css/app.css',
  './css/loading-screen.css',
  './css/md1.css',
  './css/year-recap.css',
  './css/bookmarks.css',
  './css/collage-motion.css',
  './css/mini-ring.css',
  './css/bg-morph.css',
  './css/player-fs.css',
  './css/radio.css',
  './css/lyrics-settings.css',
  './css/pl-detail.css',
  './css/speed-ab.css',
  './css/smart-mix.css',
  './language/vi.lang',
  './language/en.lang',
  './language/zh-CN.lang',
  './language/zh-TW.lang',
  './js/00-phrasebook.js',
  './js/01-theme-fonts.js',
  './js/02-player-core.js',
  './js/03-audio-engine.js',
  './js/04-mobile-ui.js',
  './js/05-android-bridge.js',
  './js/06-pip.js',
  './js/07-settings-i18n.js',
  './js/08-seek-wave-pwa.js',
  './js/09-editors-info.js',
  './js/10-fullscreen-hotkeys.js',
  './js/11-liked.js',
  './js/12-ui-restore.js',
  './js/13-native-audio.js',
  './js/14-ai-playlist.js',
  './js/15-song-sheet.js',
  './js/16-dev-console.js',
  './js/17-connect-device.js',
  './js/18-wavy-progress.js',
  './js/19-user-guide.js',
  './js/20-mobile-home.js',
  './js/21-seasonal-theme.js',
  './js/22-wallpaper.js',
  './js/23-wallpaper-contrast.js',
  './js/24-m3e-loader.js',
  './js/loading-screen.js',
  './js/25-fab-menu.js',
  './js/26-m3e-haptics.js',
  './js/27-m3e-transitions.js',
  './js/28-a11y.js',
  './js/29-gemini-mcp.js',
  './js/30-mcp-settings.js',
  './js/31-lyric-card.js',
  './js/32-recap-card.js',
  './js/33-share-menu.js',
  './js/34-clock-link.js',
  './js/35-peer-sync.js',
  './js/36-year-recap.js',
  './js/37-bookmarks.js',
  './js/38-player-fullscreen.js',
  './js/39-mini-ring.js',
  './js/40-bg-morph.js',
  './js/41-reload-overlay.js',
  './js/42-radio.js',
  './js/43-lyrics-settings.js',
  './js/44-speed-ab.js',
  './js/md1.js',
  './guide-data.json',
  './index_md1.html',
  './index_indev.html',
  './changelog.html',
  './changelog_md1.html',
  './changelog_indev.html',
  './about.html',
  './about_md1.html',
  './getting_started.html',
  './getting_started_md1.html',
  './404.html',
  './manifest.json',
  './manifest_md1.json',
  './minecraft.ttf',
  './MinecraftTen-VGORe.ttf',
  './error.png',
  './error-dark.png',
  './music_note.png',
  './music_note_md3e.png',
  './icon_md3e_192.png',
  './icon_md3e_512.png',
  './icon_md1_192.png',
  './icon_md1_512.png'
];

const CDN_HOSTS = new Set([
  'fonts.googleapis.com',
  'fonts.gstatic.com',
  'cdnjs.cloudflare.com',
  'cdn.jsdelivr.net',
  'esm.run',
  'tuanphong3108.github.io',
  'cdn.tailwindcss.com',
  'unpkg.com',
  'code.jquery.com'
]);

// Link CSS phông chữ cần có sẵn khi offline (tải best-effort lúc cài đặt)
const FONT_CSS_PRECACHE = [
  'https://fonts.googleapis.com/css2?family=Google+Sans+Flex:wght@100..1000&display=swap',
  'https://fonts.googleapis.com/css2?family=Google+Sans+Flex:wght,ROND@100..1000,0..100&display=swap',
  'https://fonts.googleapis.com/css2?family=Material+Symbols+Rounded:opsz,wght,FILL,GRAD@20..48,100..700,0..1,-50..200',
];

const CACHEABLE_DESTINATIONS = new Set([
  'script',
  'style',
  'font',
  'image',
  'worker'
]);

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    // cache:'reload' để bỏ qua HTTP cache của GitHub Pages (max-age 10 phút) -> không precache nhầm bản cũ
    await cache.addAll(APP_SHELL.map(u => new Request(u, { cache: 'reload' })));
    const rt = await caches.open(RUNTIME_CACHE);
    await Promise.all(FONT_CSS_PRECACHE.map(async (url) => {
      try {
        // Tải CSS dạng cors để đọc được link file phông (woff2) và lưu luôn, nếu không offline sẽ mất icon
        const res = await fetch(url, { mode: 'cors' });
        if (res && res.ok) {
          const txt = await res.clone().text();
          await rt.put(url, res);
          const urls = Array.from(new Set((txt.match(/https:\/\/fonts\.gstatic\.com\/[^)'"\s]+/g) || [])));
          await Promise.all(urls.map(u => rt.match(u).then(h => h || fetch(u, { mode: 'cors' }).then(r => r.ok && rt.put(u, r))).catch(() => {})));
          return;
        }
      } catch (e) {}
      try { const res = await fetch(new Request(url, { mode: 'no-cors' })); await rt.put(url, res); } catch (e) {}
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const cacheNames = await caches.keys();
    // Chuyển dữ liệu từ cache runtime kiểu cũ (có hậu tố phiên bản) sang cache runtime cố định rồi mới xoá
    try {
      const rt = await caches.open(RUNTIME_CACHE);
      for (const name of cacheNames.filter(n => n.startsWith(RUNTIME_OLD_PREFIX))) {
        const oc = await caches.open(name);
        for (const req of await oc.keys()) {
          if (!(await rt.match(req))) { const r = await oc.match(req); if (r) await rt.put(req, r); }
        }
      }
    } catch (e) {}
    await Promise.all(cacheNames
      .filter(name => (name.startsWith(CACHE_PREFIX) || name.startsWith(LEGACY_PREFIX)) && name !== SHELL_CACHE && name !== RUNTIME_CACHE)
      .map(name => caches.delete(name)));
    await self.clients.claim();
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of clients) {
      try { c.postMessage({ type: 'SW_UPDATED', version: CACHE_VERSION }); } catch (e) {}
    }
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || request.headers.has('range')) return;

  const requestUrl = new URL(request.url);
  const scopeUrl = new URL(self.registration.scope);
  const isSameOrigin = requestUrl.origin === scopeUrl.origin;

  if (request.mode === 'navigate' && isSameOrigin) {
    event.respondWith(staleWhileRevalidateNavigation(request));
    return;
  }

  // File ngôn ngữ / changelog nạp bằng fetch() có destination rỗng -> trước đây không qua SW nên offline là hỏng (rơi về tiếng Việt)
  if (isSameOrigin && /\.lang$/i.test(requestUrl.pathname) && requestUrl.href.startsWith(scopeUrl.href)) {
    event.respondWith(networkFirstWithTimeout(request, 3000));
    return;
  }

  const isAllowedCdn = !isSameOrigin && CDN_HOSTS.has(requestUrl.hostname);
  if (!CACHEABLE_DESTINATIONS.has(request.destination) || (!isSameOrigin && !isAllowedCdn)) return;

  if (isSameOrigin) {
    event.respondWith(staleWhileRevalidateAsset(request));
  } else {
    event.respondWith(cacheFirstAsset(request));
  }
});

async function staleWhileRevalidateNavigation(request) {
  const shellCache = await caches.open(SHELL_CACHE);
  // ignoreSearch: app Android mở "index.html?android=true" nên khớp cache theo đường dẫn, không thì offline bị rơi vào lỗi
  const cachedPage = (await caches.match(request)) || (await caches.match(request, { ignoreSearch: true }));
  const networkPromise = fetch(request, { cache: 'no-cache' }).then(async (response) => {
    if (response && response.ok) {
      await shellCache.put(request, response.clone());
    }
    return response;
  }).catch(() => null);

  if (cachedPage) {
    eventOrBackground(networkPromise);
    return cachedPage;
  }

  const indexUrl = new URL('./index.html', self.registration.scope);
  const cachedIndex = await caches.match(indexUrl.href, { ignoreSearch: true });
  const networkResponse = cachedIndex
    ? await Promise.race([networkPromise, new Promise(r => setTimeout(() => r(null), 4000))])
    : await networkPromise;
  if (networkResponse) return networkResponse;
  if (cachedIndex) {
    eventOrBackground(networkPromise);
    return cachedIndex;
  }

  return new Response('Bạn đang offline và trang này chưa được lưu trên thiết bị.', {
    status: 503,
    statusText: 'Offline',
    headers: { 'Content-Type': 'text/plain; charset=utf-8' }
  });
}

// Ưu tiên bản mới nhất; mạng chậm/offline quá 3 giây thì trả bản đã lưu ngay
async function networkFirstWithTimeout(request, ms) {
  const cache = await caches.open(RUNTIME_CACHE);
  const net = fetch(request).then(async (response) => {
    if (response && response.ok) { try { await cache.put(request, response.clone()); } catch (e) {} }
    return response;
  });
  const cachedLookup = () => caches.match(request);
  try {
    return await Promise.race([
      net,
      new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))
    ]);
  } catch (e) {
    const cached = await cachedLookup();
    if (cached) { net.catch(() => {}); return cached; }
    try { return await net; } catch (e2) { return Response.error(); }
  }
}

async function staleWhileRevalidateAsset(request) {
  const cachedResponse = await caches.match(request);
  const fetchPromise = fetch(request, isSameOrigin_(request) ? { cache: 'no-cache' } : undefined).then(async (response) => {
    if (response && response.ok && (response.type === 'basic' || response.type === 'cors')) {
      const runtimeCache = await caches.open(RUNTIME_CACHE);
      await runtimeCache.put(request, response.clone());
    }
    return response;
  }).catch(() => null);

  if (cachedResponse) {
    eventOrBackground(fetchPromise);
    return cachedResponse;
  }
  const networkResponse = await fetchPromise;
  return networkResponse || Response.error();
}

function eventOrBackground(promise) {
  try { promise.catch(() => {}); } catch (e) {}
}

async function cacheFirstAsset(request) {
  const cachedResponse = await caches.match(request);
  if (cachedResponse) return cachedResponse;

  const response = await fetch(request);
  const isCdn = CDN_HOSTS.has(new URL(request.url).hostname);
  // <link rel="stylesheet"> tới Google Fonts là no-cors -> response "opaque" (ok=false), vẫn phải cache
  const cacheable = (response.ok && (response.type === 'basic' || response.type === 'cors'))
    || (isCdn && response.type === 'opaque');
  if (cacheable) {
    const runtimeCache = await caches.open(RUNTIME_CACHE);
    await runtimeCache.put(request, response.clone());
  }
  return response;
}

self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async () => {
    const scopeUrl = new URL(self.registration.scope);
    const requestedUrl = event.notification.data?.url;
    let targetUrl = scopeUrl.href;

    if (requestedUrl) {
      const candidate = new URL(requestedUrl, scopeUrl);
      if (candidate.origin === scopeUrl.origin && candidate.href.startsWith(scopeUrl.href)) {
        targetUrl = candidate.href;
      }
    }

    const windowClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windowClients) {
      if (new URL(client.url).origin === scopeUrl.origin && 'focus' in client) {
        if ('navigate' in client && client.url !== targetUrl) await client.navigate(targetUrl);
        return client.focus();
      }
    }
    return self.clients.openWindow(targetUrl);
  })());
});

function isSameOrigin_(req) { try { return new URL(req.url).origin === new URL(self.registration.scope).origin; } catch (e) { return false; } }
