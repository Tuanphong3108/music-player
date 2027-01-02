package com.tuanphong.mediaplayer;

import android.app.*;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.os.SystemClock;

/**
 * Phát nền + điều khiển phát qua MediaSession của hệ thống (màn hình khoá, trình phát media trong Cài đặt nhanh,
 * tai nghe/Bluetooth). Android bắt buộc dịch vụ nền có 1 thông báo nên dùng kênh IMPORTANCE_MIN (im lặng, thu gọn).
 */
public class MediaService extends Service {
    static final String ACTION_UPDATE = "update";
    static final String ACTION_ART = "art";
    static final String ACTION_NATIVE_SYNC = "native_sync";
    static final String ACTION_GEMINI_MCP_SYNC = "gemini_mcp_sync";
    static final String EXTRA_FG_START = "_fg_start";
    static final String CH = "keep_in_background";
    static MediaService inst;
    private static volatile org.json.JSONObject pendingNative;
    private MediaSession session;
    private boolean playing = false;
    private boolean inForeground = false;
    private PowerManager.WakeLock wake;
    private final android.os.Handler fgHandler = new android.os.Handler(android.os.Looper.getMainLooper());
    private final Runnable stopFgRunnable = () -> {
        if (!playing) {
            try {
                stopForeground(STOP_FOREGROUND_DETACH);
            } catch (Throwable ignored) {}
        }
    };

    /** Giữ CPU thức khi đang phát để tắt màn hình không làm nhạc giật/ngắt (tự nhả khi dừng, có hạn 30 phút để không rò pin). */
    private void holdWake(boolean on) {
        try {
            if (on) {
                if (wake == null) {
                    PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
                    wake = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "mediaplayer:playback");
                    wake.setReferenceCounted(false);
                }
                wake.acquire(30 * 60 * 1000L);
            } else if (wake != null && wake.isHeld()) {
                wake.release();
            }
        } catch (Throwable ignored) {}
    }
    private String title = "", artist = "";
    private long pos = 0, dur = 0;
    private float speed = 0f;
    private Bitmap art;
    /** playing | paused | buffering | ended | error | none (trang gửi sang). */
    private String state = "none";
    private long buffered = 0;
    private boolean artDirty = false;
    private boolean seekable = true;
    private boolean isRadio = false;
    private long stamp = 0;   // elapsedRealtime tại thời điểm trang chụp vị trí -> vị trí hệ thống nội suy chính xác, không trễ theo độ trễ IPC

    @Override
    public void onCreate() {
        super.onCreate();
        inst = this;
        session = new MediaSession(this, "MediaPlayer");
        session.setCallback(new MediaSession.Callback() {
            @Override public void onPlay() { if (isRadio || MediaWidgetProvider.radioNow(MediaService.this)) { if (!playing) cmd("toggle"); } else if (NativeAudio.active()) NativeAudio.play(); else if (!NativeAudio.resumeFromSaved(MediaService.this) && !playing) cmd("toggle"); }
            @Override public void onPause() { if (isRadio || MediaWidgetProvider.radioNow(MediaService.this)) { if (playing) cmd("toggle"); } else if (NativeAudio.active()) NativeAudio.pause(); else if (playing) cmd("toggle"); }
            @Override public void onSkipToNext() { skip(true); }
            @Override public void onSkipToPrevious() { skip(false); }
            @Override public void onSeekTo(long p) { android.util.Log.d("MPSeek", "onSeekTo " + p + " active=" + NativeAudio.active() + " metaDur=" + dur + " curPos=" + pos); if (NativeAudio.active()) NativeAudio.seek(p); else if (playing || !NativeAudio.resumeFromSaved(MediaService.this, p, false)) cmd("seek:" + p); }
            @Override public void onStop() { NativeAudio.release(); clearSession(); stopSelf(); }
        });
        session.setActive(false);
        try { GeminiMcpClient.get(this).ensureConnected(false); } catch (Throwable ignored) {}
    }

    /** Bài kế/trước: nếu trang đang mở trên màn hình thì để trang quyết; nếu ở nền/tắt màn hình thì app tự chuyển bài bằng trình phát native để không bị loạn/chồng lệnh. */
    private void skip(final boolean next) {
        // Hàng đợi/shuffle/repeat do native giữ: luôn để native chuyển bài, trang chỉ nhận lại qua sự kiện "advanced"
        if (NativeAudio.active()) {
            if (next) { if (!NativeAudio.advanceManual()) NativeAudio.seek(0); } else NativeAudio.previous();
            return;
        }
        cmd(next ? "next" : "prev");
    }

    /** Sự kiện từ trình phát native -> cập nhật phiên phát/thông báo ngay cả khi trang web không phản hồi; tự khởi chạy MediaService nếu chưa chạy. */
    static void onNative(org.json.JSONObject o) {
        if (o == null) return;
        MediaService s = inst;
        if (s == null) {
            if (!NativeAudio.active()) return;
            pendingNative = o;
            try {
                android.content.Context ctx = MainActivity.instance != null
                        ? MainActivity.instance.getApplicationContext()
                        : NativeAudio.appContext();
                if (ctx != null) {
                    Intent si = new Intent(ctx, MediaService.class)
                            .setAction(ACTION_NATIVE_SYNC)
                            .putExtra(EXTRA_FG_START, true);
                    ctx.startForegroundService(si);
                }
            } catch (Throwable ignored) {}
            return;
        }
        try { s.applyNative(o); } catch (Throwable ignored) {}
    }

    private static final long TRANSITION_GRACE_MS = 4000;
    private long lastPlayingAt = 0;
    private final Runnable graceRecheck = () -> {
        try { if (NativeAudio.active()) NativeAudio.syncToMediaService(); } catch (Throwable ignored) {}
    };

    private void applyNative(org.json.JSONObject o) {
        if (!NativeAudio.active() || o == null || !o.has("st")) return;
        String st = o.optString("st");
        boolean pwr = o.optBoolean("pwr");
        String ns = o.optBoolean("err") ? "error" : "ended".equals(st) ? "ended"
                : (pwr ? ("buffering".equals(st) ? "buffering" : "playing") : "paused");
        String t = o.optString("title"), ar = o.optString("artist"), incomingId = o.optString("id");
        long d = o.optLong("dur", 0);
        boolean idChanged = !incomingId.isEmpty() && !incomingId.equals(curTrackId);
        boolean titleChanged = !t.isEmpty() && !t.equals(title);
        boolean trackChanged = idChanged || (incomingId.isEmpty() && curTrackId.isEmpty() && titleChanged);
        // Chuyển bài: khoảnh khắc hết bài / nạp bài kế có thể báo "paused/ended" ngắn -> giữ trạng thái đang phát (foreground + wakelock) tối đa ~4s
        // để Android không coi service là nhàn rỗi và kill trong lúc chuyển. Người dùng chủ động tạm dừng (không đổi bài, không hết bài) thì không bị ảnh hưởng.
        long nowRt = SystemClock.elapsedRealtime();
        boolean isSleepStop = "sleep".equals(o.optString("ev")) || o.optBoolean("sleepFired");
        if (isSleepStop) {
            fgHandler.removeCallbacks(graceRecheck);
            lastPlayingAt = 0;
        } else if ("playing".equals(ns) || "buffering".equals(ns)) lastPlayingAt = nowRt;
        else if (!o.optBoolean("err") && ("ended".equals(st) || trackChanged) && nowRt - lastPlayingAt < TRANSITION_GRACE_MS) {
            ns = "buffering";
            fgHandler.removeCallbacks(graceRecheck);
            fgHandler.postDelayed(graceRecheck, TRANSITION_GRACE_MS + 250);
        }
        boolean sk = o.optBoolean("seekable", true);
        boolean metaChanged = trackChanged || titleChanged || !ns.equals(state) || (d > 0 && d != dur) || (sk != seekable) || isRadio;
        isRadio = false;
        seekable = sk;
        if (idChanged) {
            curTrackId = incomingId;
            loadingArtForId = "";
            artRetries = 0;
            art = null;
            artDirty = true;
            loadNativeArtworkForId(incomingId, t);
        } else if (trackChanged) {
            artRetries = 0;
            art = null;
            artDirty = true;
        } else if (!incomingId.isEmpty() && (art == null || art.isRecycled()) && !incomingId.equals(loadingArtForId)) {
            loadNativeArtworkForId(incomingId, t);
        }
        if (!t.isEmpty()) { title = t; artist = ar; }
        if (d > 0) dur = d;
        state = ns;
        playing = "playing".equals(ns) || "buffering".equals(ns);
        holdWake(playing);
        pos = o.optLong("pos", 0);
        buffered = o.optLong("buf", 0);
        stamp = SystemClock.elapsedRealtime();
        speed = playing ? (float) o.optDouble("rate", 1.0) : 0f;
        if (!metaChanged && session != null && session.isActive()) publishPlaybackOnly(); else publish();
    }

    private volatile String curTrackId = "";
    private volatile String loadingArtForId = "";
    private final android.util.LruCache<String, Bitmap> artMemCache = new android.util.LruCache<>(12);

    /** Trích xuất trực tiếp ảnh bìa nhúng từ tệp gốc trên luồng nền Android khi đổi bài, không phụ thuộc WebView gửi lên. */
    private void loadNativeArtworkForId(final String nativeId, final String expectedTitle) {
        if (nativeId == null || nativeId.isEmpty()) return;
        loadingArtForId = nativeId;
        Bitmap cached = artMemCache.get(nativeId);
        if (cached != null && !cached.isRecycled()) {
            loadingArtForId = "";
            art = cached;
            artDirty = false;
            publish();
            return;
        }
        new Thread(() -> {
            android.media.MediaMetadataRetriever mmr = null;
            boolean loaded = false;
            try {
                mmr = new android.media.MediaMetadataRetriever();
                String directPath = MainActivity.resolveLocation(nativeId);
                if (directPath == null) directPath = NativeAudio.locForId(nativeId);   // thư viện chưa quét lại: lấy đường dẫn từ hàng đợi native đã lưu
                android.net.Uri src = MainActivity.resolveServed(nativeId);
                boolean dsSet = false;
                if (directPath != null && new java.io.File(directPath).canRead()) {
                    try {
                        mmr.setDataSource(directPath);
                        dsSet = true;
                    } catch (Throwable ignored) {}
                }
                if (!dsSet && src != null) {
                    try {
                        mmr.setDataSource(this, src);
                        dsSet = true;
                    } catch (Throwable ignored) {}
                }
                byte[] pic = null;
                if (dsSet) {
                    try { pic = mmr.getEmbeddedPicture(); } catch (Throwable ignored) {}
                }
                if ((pic == null || pic.length == 0) && directPath != null) pic = folderCoverBytes(directPath);   // không có ảnh nhúng: thử cover.jpg/folder.jpg cùng thư mục
                if (!dsSet && (pic == null || pic.length == 0)) {
                    scheduleArtRetry(nativeId, expectedTitle);
                    return;
                }
                if (pic == null || pic.length == 0) return;
                BitmapFactory.Options bounds = new BitmapFactory.Options();
                bounds.inJustDecodeBounds = true;
                BitmapFactory.decodeByteArray(pic, 0, pic.length, bounds);
                int sample = 1;
                int maxDim = Math.max(bounds.outWidth, bounds.outHeight);
                while (maxDim / (sample * 2) >= 320) sample *= 2;
                BitmapFactory.Options opts = new BitmapFactory.Options();
                opts.inSampleSize = sample;
                Bitmap decoded = BitmapFactory.decodeByteArray(pic, 0, pic.length, opts);
                if (decoded == null) return;
                int bw = decoded.getWidth(), bh = decoded.getHeight();
                int side = Math.min(bw, bh);
                Bitmap cropped = (bw != bh && side > 0)
                        ? Bitmap.createBitmap(decoded, (bw - side) / 2, (bh - side) / 2, side, side)
                        : decoded;
                Bitmap scaled = (cropped.getWidth() > 320 || cropped.getHeight() > 320)
                        ? Bitmap.createScaledBitmap(cropped, 320, 320, true)
                        : cropped;
                if (scaled != cropped) cropped.recycle();
                if (cropped != decoded) decoded.recycle();
                artMemCache.put(nativeId, scaled);
                loaded = true;
                final Bitmap finalBmp = scaled;
                fgHandler.post(() -> {
                    if (nativeId.equals(loadingArtForId)) loadingArtForId = "";
                    if (isRadio) return;   // đang nghe Radio: không để ảnh bìa bài local nạp trễ đè lên logo đài
                    if (!nativeId.equals(curTrackId) && (expectedTitle == null || !expectedTitle.equals(title))) {
                        return;
                    }
                    art = finalBmp;
                    artDirty = false;
                    publish();
                });
            } catch (Throwable ignored) {
                scheduleArtRetry(nativeId, expectedTitle);
            } finally {
                if (mmr != null) { try { mmr.release(); } catch (Throwable ignored) {} }
                if (!loaded && nativeId.equals(loadingArtForId)) loadingArtForId = "";
            }
        }, "media-service-art").start();
    }

    /** Ảnh bìa do WebView gửi xuống (fallback khi native không đọc được từ tệp). */
    static void provideArt(final String id, final byte[] raw) {
        final MediaService s = inst;
        if (s == null || raw == null || raw.length == 0) return;
        s.fgHandler.post(() -> {
            try {
                Bitmap b = BitmapFactory.decodeByteArray(raw, 0, raw.length);
                if (b == null) return;
                s.artMemCache.put(id, b);
                if (id.equals(s.loadingArtForId)) s.loadingArtForId = "";
                if (id.equals(s.curTrackId) && (s.art == null || s.art.isRecycled())) {
                    s.art = b;
                    s.artDirty = false;
                    s.publish();
                }
            } catch (Throwable ignored) {}
        });
    }

    private int artRetries = 0;
    private void scheduleArtRetry(final String nativeId, final String expectedTitle) {
        fgHandler.post(() -> {
            if (artRetries >= 8 || !nativeId.equals(curTrackId) || art != null) return;
            artRetries++;
            fgHandler.postDelayed(() -> {
                if (nativeId.equals(curTrackId) && art == null) loadNativeArtworkForId(nativeId, expectedTitle);
            }, 2500);
        });
    }

    private static byte[] folderCoverBytes(String path) {
        try {
            java.io.File dir = new java.io.File(path).getParentFile();
            if (dir == null) return null;
            String[] names = { "cover.jpg", "cover.png", "folder.jpg", "folder.png", "albumart.jpg", "AlbumArt.jpg", "front.jpg", "Cover.jpg", "Folder.jpg" };
            for (String n : names) {
                java.io.File f = new java.io.File(dir, n);
                if (f.isFile() && f.canRead() && f.length() < 8L * 1024 * 1024) {
                    java.io.FileInputStream in = new java.io.FileInputStream(f);
                    try { java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream(); byte[] buf = new byte[16384]; int r; while ((r = in.read(buf)) > 0) bo.write(buf, 0, r); return bo.toByteArray(); }
                    finally { try { in.close(); } catch (Throwable ignored) {} }
                }
            }
        } catch (Throwable ignored) {}
        return null;
    }

    private void cmd(String c) { if (MainActivity.instance != null) MainActivity.instance.sendCmd(c); }

    private String resolveLang() {
        try {
            String saved = getSharedPreferences("app", MODE_PRIVATE).getString("lang", "");
            if (saved != null && !saved.isEmpty()) {
                String s = saved.toLowerCase(java.util.Locale.ROOT);
                if (s.startsWith("vi")) return "vi";
                if (s.startsWith("zh")) {
                    if (s.contains("tw") || s.contains("hk") || s.contains("mo") || s.contains("hant")) return "zh-TW";
                    return "zh-CN";
                }
                if (s.startsWith("en")) return "en";
            }
        } catch (Throwable ignored) {}
        String tag = "";
        try {
            java.util.Locale loc = getResources().getConfiguration().getLocales().get(0);
            if (loc != null) tag = loc.toLanguageTag();
        } catch (Throwable ignored) {}
        if (tag == null || tag.isEmpty()) {
            try { tag = java.util.Locale.getDefault().toLanguageTag(); } catch (Throwable ignored) {}
        }
        String lower = tag == null ? "" : tag.toLowerCase(java.util.Locale.ROOT);
        if (lower.startsWith("vi")) return "vi";
        if (lower.startsWith("zh")) {
            if (lower.contains("-tw") || lower.contains("-hk") || lower.contains("-mo") || lower.contains("-hant")) return "zh-TW";
            return "zh-CN";
        }
        return "en";
    }

    private String tr(String vi, String en, String zhCn, String zhTw) {
        String l = resolveLang();
        if ("zh-TW".equals(l)) return zhTw;
        if ("zh-CN".equals(l)) return zhCn;
        if ("en".equals(l)) return en;
        return vi;
    }

    private void ensureChannel(NotificationManager nm) {
        if (nm == null) return;
        try { nm.deleteNotificationChannel("playback"); } catch (Throwable ignored) {}   // kênh cũ "Phát nhạc"
        // Danh mục "Keep in Background": im lặng (không âm thanh/rung/popup), chỉ để giữ app chạy nền
        NotificationChannel ch = new NotificationChannel(CH, "Keep in Background", NotificationManager.IMPORTANCE_LOW);
        ch.setDescription(tr("Giữ trình phát chạy dưới nền", "Keep the player running in the background", "保持播放器在后台运行", "保持播放器在背景執行"));
        ch.setSound(null, null);
        ch.enableVibration(false);
        ch.enableLights(false);
        ch.setShowBadge(false);
        nm.createNotificationChannel(ch);
    }

    /** Đáp ứng ngay hợp đồng startForegroundService() -> startForeground() để không bao giờ dính ForegroundServiceDidNotStartInTimeException. */
    private void ensureForegroundStarted() {
        try {
            NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            ensureChannel(nm);
            PendingIntent open = PendingIntent.getActivity(this, 0,
                    new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE);
            Notification.Builder b = new Notification.Builder(this, CH)
                    .setSmallIcon(R.drawable.ic_stat_music_note)
                    .setContentTitle(title.isEmpty() ? "Media Player" : title)
                    .setContentText(artist)
                    .setContentIntent(open)
                    .setOngoing(true)
                    .setOnlyAlertOnce(true)
                    .setVisibility(Notification.VISIBILITY_PUBLIC);
            Notification n = b.build();
            if (Build.VERSION.SDK_INT >= 29) startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            else startForeground(1, n);
            inForeground = true;
        } catch (Throwable ignored) {}
    }

    @Override
    public int onStartCommand(Intent i, int flags, int id) {
        if (!inForeground || (i != null && i.getBooleanExtra(EXTRA_FG_START, false)) || (i == null && GeminiMcpClient.isEnabled(this))) {
            ensureForegroundStarted();
        }
        try {
            if (GeminiMcpClient.isEnabled(this)) {
                GeminiMcpClient.get(this).ensureConnected(true);
            }
            if (i == null && GeminiMcpClient.isEnabled(this)) {
                return START_STICKY;
            }
            return handleCommand(i);
        } catch (Throwable t) {
            return GeminiMcpClient.isEnabled(this) ? START_STICKY : START_NOT_STICKY;   // lỗi cập nhật phiên phát không được phép làm sập cả app
        }
    }

    private int handleCommand(Intent i) {
        String a = i == null ? null : i.getAction();
        if (ACTION_GEMINI_MCP_SYNC.equals(a)) {
            try { GeminiMcpClient.get(this).ensureConnected(true); } catch (Throwable ignored) {}
            return START_STICKY;
        }
        if (a != null && a.startsWith("cmd:")) {
            String c = a.substring(4);
            if (NativeAudio.active() && !MediaWidgetProvider.radioNow(this)) {
                if ("toggle".equals(c)) { NativeAudio.toggle(); return START_NOT_STICKY; }
                if ("next".equals(c)) { skip(true); return START_NOT_STICKY; }
                if ("prev".equals(c)) { skip(false); return START_NOT_STICKY; }
                if (c.startsWith("seek:")) { try { NativeAudio.seek(Long.parseLong(c.substring(5))); } catch (Throwable ignored) {} return START_NOT_STICKY; }
            }
            cmd(c);
            return START_NOT_STICKY;
        }
        if (i != null && ACTION_NATIVE_SYNC.equals(a)) {
            org.json.JSONObject snap = pendingNative != null ? pendingNative : (NativeAudio.active() ? NativeAudio.snapshot("sync") : null);
            pendingNative = null;
            if (snap != null && NativeAudio.active()) {
                applyNative(snap);
                NativeAudio.syncToMediaService();
            } else {
                clearSession();
            }
            return START_NOT_STICKY;
        }
        if (i != null && ACTION_ART.equals(a)) {
            // Album art cho MediaSession/Notification do native tự đọc trực tiếp từ tệp nhạc
            return START_NOT_STICKY;
        } else if (i != null) {
            // Khi trình phát native (ExoPlayer) đang hoạt động thì dùng snapshot thread-safe từ NativeAudio (vẫn đảm bảo startForeground) -> không để WebView ghi đè --:-- / 0:00
            if (NativeAudio.active()) {
                applyNative(NativeAudio.snapshot("sync"));
                NativeAudio.syncToMediaService();
                return START_NOT_STICKY;
            }
            String ns = nz(i.getStringExtra("state"));
            boolean metaChanged;
            String t = nz(i.getStringExtra("title")), ar = nz(i.getStringExtra("artist"));
            long d = i.getLongExtra("dur", 0);
            long incomingBuf = i.getLongExtra("buf", 0);
            boolean r = i.getBooleanExtra("radio", false) || incomingBuf == -1L;
            if (ns.isEmpty()) ns = i.getBooleanExtra("playing", false) ? "playing" : "paused";   // APK/bản trang cũ chỉ gửi playing
            metaChanged = !t.equals(title) || !ar.equals(artist) || d != dur || !ns.equals(state) || (r != isRadio);
            boolean radioNewStation = r && (!isRadio || !t.equals(title));
            if (radioNewStation) {
                // Radio: bỏ hẳn ảnh bìa/ID bài local cũ (kể cả luồng trích ảnh nền đang chạy), rồi nạp logo đài
                art = null;
                artDirty = true;
                curTrackId = "";
                loadingArtForId = "";
            }
            isRadio = r;
            if (radioNewStation) fgHandler.post(this::loadRadioArt);
            state = ns;
            seekable = !r;
            playing = "playing".equals(ns) || "buffering".equals(ns);
            holdWake(playing);
            title = t; artist = ar; dur = r ? 0 : d;
            pos = r ? 0 : i.getLongExtra("pos", 0);
            buffered = r ? 0 : incomingBuf;
            stamp = i.getLongExtra("stamp", 0);
            speed = (playing && !r) ? i.getFloatExtra("speed", 1f) : 0f;
            if (!metaChanged && !artDirty && session != null && session.isActive()) { publishPlaybackOnly(); return START_NOT_STICKY; }
        }
        publish();
        return START_NOT_STICKY;
    }

    // ---- Logo đài Radio làm ảnh bìa MediaSession / thông báo / Widget ----
    private static volatile String radioArtUrl = "";
    private final android.util.LruCache<String, Bitmap> radioArtCache = new android.util.LruCache<>(8);

    static void provideRadioArtUrl(final String url) {
        radioArtUrl = url == null ? "" : url.trim();
        final MediaService s = inst;
        if (s != null) s.fgHandler.post(s::loadRadioArt);
    }

    private void loadRadioArt() {
        final String url = radioArtUrl;
        if (!isRadio || url.isEmpty()) return;
        Bitmap cached = radioArtCache.get(url);
        if (cached != null && !cached.isRecycled()) {
            if (art != cached) { art = cached; artDirty = false; publish(); }
            return;
        }
        new Thread(() -> {
            Bitmap out = null;
            String[] tries = url.startsWith("http://") ? new String[]{"https://" + url.substring(7), url} : new String[]{url};
            for (String u : tries) {
                java.io.InputStream in = null;
                java.net.HttpURLConnection c = null;
                try {
                    c = (java.net.HttpURLConnection) new java.net.URL(u).openConnection();
                    c.setConnectTimeout(6000); c.setReadTimeout(8000);
                    c.setRequestProperty("User-Agent", "Mozilla/5.0");
                    c.setInstanceFollowRedirects(true);
                    if (c.getResponseCode() / 100 != 2) continue;
                    in = c.getInputStream();
                    java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream();
                    byte[] buf = new byte[8192]; int n; int total = 0; boolean tooBig = false;
                    while ((n = in.read(buf)) > 0) { total += n; if (total > 4 * 1024 * 1024) { tooBig = true; break; } bo.write(buf, 0, n); }
                    if (tooBig) continue;
                    byte[] raw = bo.toByteArray();
                    BitmapFactory.Options bounds = new BitmapFactory.Options();
                    bounds.inJustDecodeBounds = true;
                    BitmapFactory.decodeByteArray(raw, 0, raw.length, bounds);
                    int sample = 1, maxDim = Math.max(bounds.outWidth, bounds.outHeight);
                    while (maxDim / (sample * 2) >= 320) sample *= 2;
                    BitmapFactory.Options o = new BitmapFactory.Options();
                    o.inSampleSize = sample;
                    Bitmap dec = BitmapFactory.decodeByteArray(raw, 0, raw.length, o);
                    if (dec == null) continue;
                    int w = dec.getWidth(), h = dec.getHeight(), side = Math.min(w, h);
                    Bitmap sq = (w != h && side > 0) ? Bitmap.createBitmap(dec, (w - side) / 2, (h - side) / 2, side, side) : dec;
                    out = (sq.getWidth() > 320) ? Bitmap.createScaledBitmap(sq, 320, 320, true) : sq;
                    break;
                } catch (Throwable ignored) {
                } finally {
                    try { if (in != null) in.close(); } catch (Throwable ignored) {}
                    if (c != null) c.disconnect();
                }
            }
            final Bitmap res = out;
            if (res == null) return;
            fgHandler.post(() -> {
                radioArtCache.put(url, res);
                if (isRadio && url.equals(radioArtUrl)) { art = res; artDirty = false; publish(); }
            });
        }, "radio-art").start();
    }

    private void clearSession() {
        playing = false;
        seekable = true;
        isRadio = false;
        holdWake(false);
        MediaWidgetProvider.savePlaybackState(this, false, "", "", "", 0, false);
        QueueWidgetProvider.clearQueue(this);
        if (session != null) {
            try {
                session.setPlaybackState(new PlaybackState.Builder()
                        .setState(PlaybackState.STATE_NONE, 0, 0f, SystemClock.elapsedRealtime())
                        .build());
                session.setMetadata(null);
                session.setActive(false);
            } catch (Exception ignored) {}
        }
        try {
            stopForeground(STOP_FOREGROUND_REMOVE);
        } catch (Exception ignored) {}
        inForeground = false;
        try {
            NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            if (nm != null) nm.cancel(1);
        } catch (Exception ignored) {}
    }

    private static String nz(String s) { return s == null ? "" : s; }

    private PendingIntent act(String c) {
        Intent i = new Intent(this, MediaService.class).setAction("cmd:" + c);
        return PendingIntent.getService(this, c.hashCode(), i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }


    /** Album art hiện có trong MediaSession của Media Player (không phải của app khác); null nếu chưa có phiên/ảnh. */
    static Bitmap sessionArt() {
        MediaService s = inst;
        if (s == null || s.session == null) return null;
        try {
            android.media.session.MediaController c = s.session.getController();
            MediaMetadata md = c == null ? null : c.getMetadata();
            if (md == null) return null;
            Bitmap b = md.getBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART);
            return b != null ? b : md.getBitmap(MediaMetadata.METADATA_KEY_ART);
        } catch (Throwable ignored) { return null; }
    }

    private Bitmap lastWidgetArt;
    /** Đồng bộ ảnh bìa từ MediaSession sang widget (lưu tệp để vẫn còn khi tiến trình bị kill) và làm mới widget khi ảnh đổi. */
    private void syncWidgetArt() {
        try {
            if (art == lastWidgetArt) return;
            lastWidgetArt = art;
            MediaWidgetProvider.saveArtwork(this, art);
        } catch (Throwable ignored) {}
    }

    /** Đọc trực tiếp vị trí và thời lượng từ MediaSession (tự nội suy theo tốc độ phát khi đang phát) để Widget không phụ thuộc WebView. */
    static long[] readSessionProgress() {
        MediaService s = inst;
        if (s == null || s.session == null) return null;
        try {
            android.media.session.MediaController ctrl = s.session.getController();
            if (ctrl == null) return null;
            PlaybackState ps = ctrl.getPlaybackState();
            MediaMetadata md = ctrl.getMetadata();
            if (ps == null && md == null) return null;
            long durMs = md != null ? Math.max(0L, md.getLong(MediaMetadata.METADATA_KEY_DURATION)) : 0L;
            long posMs = 0L;
            if (ps != null) {
                posMs = Math.max(0L, ps.getPosition());
                if (ps.getState() == PlaybackState.STATE_PLAYING) {
                    long elapsed = Math.max(0L, SystemClock.elapsedRealtime() - ps.getLastPositionUpdateTime());
                    float spd = ps.getPlaybackSpeed() > 0f ? ps.getPlaybackSpeed() : 1f;
                    posMs += (long) (elapsed * spd);
                }
            }
            if (durMs > 0L) posMs = Math.min(posMs, durMs);
            return new long[]{ posMs, durMs };
        } catch (Throwable ignored) {
            return null;
        }
    }

    /** Chỉ cập nhật PlaybackState (mỗi giây): không dựng lại thông báo, vị trí + thời điểm chụp + tốc độ + bộ đệm đều chính xác. */
    private void publishPlaybackOnly() {
        if (session == null) return;
        long actions = isRadio
                ? (PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_STOP)
                : (PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE
                        | PlaybackState.ACTION_SKIP_TO_NEXT | PlaybackState.ACTION_SKIP_TO_PREVIOUS | PlaybackState.ACTION_STOP);
        if (!isRadio && seekable) actions |= PlaybackState.ACTION_SEEK_TO;
        int st;
        switch (state) {
            case "playing": st = PlaybackState.STATE_PLAYING; break;
            case "buffering": st = PlaybackState.STATE_BUFFERING; break;
            case "error": st = PlaybackState.STATE_ERROR; break;
            case "ended": st = PlaybackState.STATE_PAUSED; break;   // hết bài: giữ ở cuối bài, vẫn bấm Phát lại được từ thanh điều khiển hệ thống
            default: st = PlaybackState.STATE_PAUSED;
        }
        long p = isRadio ? 0L : pos;
        if (!isRadio && dur > 0) p = Math.max(0, Math.min(p, dur));
        float sp = (!isRadio && st == PlaybackState.STATE_PLAYING) ? (speed > 0f ? speed : 1f) : 0f;
        long when = stamp > 0 ? stamp : SystemClock.elapsedRealtime();
        PlaybackState.Builder pb = new PlaybackState.Builder()
                .setActions(actions)
                .setState(st, p, sp, when);
        if (buffered > 0) pb.setBufferedPosition(Math.max(p, buffered));
        if (st == PlaybackState.STATE_ERROR) pb.setErrorMessage(tr("Không phát được tệp này", "Unable to play this file", "无法播放此文件", "無法播放此檔案"));
        session.setPlaybackState(pb.build());
        if (!isRadio) MediaWidgetProvider.saveProgress(this, p, dur);
    }

    private void publish() {
        if (title.isEmpty() && dur <= 0 && !playing) {
            clearSession();
            return;
        }
        if (session != null && !session.isActive()) session.setActive(true);
        MediaMetadata.Builder mb = new MediaMetadata.Builder()
                .putString(MediaMetadata.METADATA_KEY_TITLE, title)
                .putString(MediaMetadata.METADATA_KEY_ARTIST, artist);
        if (isRadio) {
            mb.putString(MediaMetadata.METADATA_KEY_ALBUM, "LIVE RADIO");
        } else {
            mb.putLong(MediaMetadata.METADATA_KEY_DURATION, dur);
        }
        if (art != null && !art.isRecycled()) {
            mb.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, art);
            mb.putBitmap(MediaMetadata.METADATA_KEY_ART, art);
        }
        session.setMetadata(mb.build());
        syncWidgetArt();
        publishPlaybackOnly();
        MediaWidgetProvider.savePlaybackState(this, playing, title, artist, null, 0, isRadio);
        if (!isRadio) MediaWidgetProvider.saveProgress(this, pos, dur);

        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        ensureChannel(nm);
        PendingIntent open = PendingIntent.getActivity(this, 0,
                new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder b = new Notification.Builder(this, CH);
        b.setSmallIcon(R.drawable.ic_stat_music_note)
                .setContentTitle(title.isEmpty() ? "Media Player" : title)
                .setContentText(artist)
                .setContentIntent(open)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setVisibility(Notification.VISIBILITY_PUBLIC);
        if (isRadio) {
            b.setStyle(new Notification.MediaStyle().setMediaSession(session.getSessionToken()).setShowActionsInCompactView(0))
                    .addAction(playing ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play,
                            playing ? tr("Dừng", "Pause", "暂停", "暫停") : tr("Phát", "Play", "播放", "播放"), act("toggle"));
        } else {
            b.setStyle(new Notification.MediaStyle().setMediaSession(session.getSessionToken()).setShowActionsInCompactView(0, 1, 2))
                    .addAction(android.R.drawable.ic_media_previous, tr("Trước", "Previous", "上一首", "上一首"), act("prev"))
                    .addAction(playing ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play,
                            playing ? tr("Dừng", "Pause", "暂停", "暫停") : tr("Phát", "Play", "播放", "播放"), act("toggle"))
                    .addAction(android.R.drawable.ic_media_next, tr("Sau", "Next", "下一首", "下一首"), act("next"));
        }
        if (art != null && !art.isRecycled()) b.setLargeIcon(art);
        Notification n = b.build();
        // Android 12+ có thể từ chối startForeground khi app đang ở nền (ForegroundServiceStartNotAllowedException) -> không để làm sập app
        try {
            if (Build.VERSION.SDK_INT >= 29) startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            else startForeground(1, n);
            inForeground = true;
            fgHandler.removeCallbacks(stopFgRunnable);
            // Luôn giữ thông báo foreground khi còn phiên (kể cả tạm dừng) để Android không kill app dưới nền; chỉ gỡ khi clearSession/đóng app.
        } catch (Throwable fe) {
            try { nm.notify(1, n); } catch (Throwable ignored) {}
        }
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        // Task của sheet mini (QuickPlayActivity) bị gỡ khi đóng sheet: không phải người dùng đóng app chính, đừng dừng phiên phát
        try {
            android.content.ComponentName cn = rootIntent == null ? null : rootIntent.getComponent();
            if (cn != null ? cn.getClassName().endsWith("QuickPlayActivity")
                    : (rootIntent != null && Intent.ACTION_VIEW.equals(rootIntent.getAction()))) {
                super.onTaskRemoved(rootIntent);
                return;
            }
        } catch (Throwable ignored) {}
        // Người dùng vuốt lên đóng app khỏi đa nhiệm: đánh dấu thoát chủ động, dọn widget/màu sạch sẽ và KHÔNG ghi mã lỗi
        NativeAudio.release();
        clearSession();
        try {
            getSharedPreferences("crash_report", MODE_PRIVATE).edit()
                    .putBoolean("clean_exit", true)
                    .remove("code").remove("reason").remove("ts")
                    .commit();
        } catch (Throwable ignored) {}
        try { MediaWidgetProvider.resetToIdle(this); } catch (Throwable ignored) {}
        try { MediaWidgetProvider.resetWidgetColors(this); } catch (Throwable ignored) {}
        stopSelf();
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        inst = null;
        NativeAudio.release();
        clearSession();
        if (session != null) { session.release(); session = null; }
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent i) { return null; }
}
