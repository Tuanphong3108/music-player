package com.tuanphong.mediaplayer;

import android.content.Context;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;

import androidx.mediarouter.media.MediaControlIntent;
import androidx.mediarouter.media.MediaRouteSelector;
import androidx.mediarouter.media.MediaRouter;

import com.google.android.gms.cast.Cast;
import com.google.android.gms.cast.CastMediaControlIntent;
import com.google.android.gms.cast.MediaInfo;
import com.google.android.gms.cast.MediaLoadRequestData;
import com.google.android.gms.cast.MediaMetadata;
import com.google.android.gms.cast.MediaSeekOptions;
import com.google.android.gms.cast.framework.CastContext;
import com.google.android.gms.cast.framework.CastSession;
import com.google.android.gms.cast.framework.SessionManagerListener;
import com.google.android.gms.cast.framework.media.RemoteMediaClient;
import com.google.android.gms.common.images.WebImage;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Google Cast: tìm thiết bị Cast, kết nối và "phản chiếu" trình phát native lên thiết bị đó.
 * Trình phát ExoPlayer trong máy vẫn chạy (làm đồng hồ/nguồn sự thật cho giao diện) nhưng bị tắt tiếng khi đang cast;
 * mọi thay đổi (đổi bài, phát/tạm dừng, tua) được chuyển tiếp sang RemoteMediaClient.
 */
final class CastController {
    private static final Handler main = new Handler(Looper.getMainLooper());
    private static Context app;
    private static CastContext cc;
    private static MediaRouter router;
    private static MediaRouteSelector selector;
    private static boolean discovering;
    private static boolean listening;
    private static String lastLoadedId = "";
    private static final MediaRouter.Callback routeCb = new MediaRouter.Callback() {};
    private static volatile boolean casting;
    private static volatile String castName = "";
    private static volatile int volPct = -1;
    private static Cast.Listener castListener;
    private static CastSession listenedSession;

    /** Chạy trên luồng chính và chờ kết quả (MediaRouter/SessionManager chỉ gọi được ở luồng chính). */
    private static <T> T onMain(java.util.concurrent.Callable<T> c, T def) {
        try {
            if (Looper.myLooper() == Looper.getMainLooper()) return c.call();
            final java.util.concurrent.FutureTask<T> ft = new java.util.concurrent.FutureTask<>(c);
            main.post(ft);
            return ft.get(1500, java.util.concurrent.TimeUnit.MILLISECONDS);
        } catch (Throwable t) { return def; }
    }

    private static boolean ensure(Context c) {
        if (cc != null) return true;
        try {
            app = c.getApplicationContext();
            cc = CastContext.getSharedInstance(app);
            router = MediaRouter.getInstance(app);
            selector = new MediaRouteSelector.Builder()
                    .addControlCategory(CastMediaControlIntent.categoryForCast(CastMediaControlIntent.DEFAULT_MEDIA_RECEIVER_APPLICATION_ID))
                    .build();
            if (!listening) {
                listening = true;
                cc.getSessionManager().addSessionManagerListener(new SessionManagerListener<CastSession>() {
                    @Override public void onSessionStarted(CastSession s, String id) { onStarted(); }
                    @Override public void onSessionResumed(CastSession s, boolean was) { onStarted(); }
                    @Override public void onSessionEnded(CastSession s, int err) { onEnded(); }
                    @Override public void onSessionStarting(CastSession s) {}
                    @Override public void onSessionStartFailed(CastSession s, int err) { onEnded(); }
                    @Override public void onSessionEnding(CastSession s) {}
                    @Override public void onSessionResuming(CastSession s, String id) {}
                    @Override public void onSessionResumeFailed(CastSession s, int err) { onEnded(); }
                    @Override public void onSessionSuspended(CastSession s, int reason) {}
                }, CastSession.class);
            }
            return true;
        } catch (Throwable t) { cc = null; return false; }
    }

    static void init(Context c) { main.post(() -> ensure(c)); }

    // ---- Tìm thiết bị ----
    static void startDiscovery(Context c) {
        main.post(() -> {
            if (!ensure(c) || discovering) return;
            try { router.addCallback(selector, routeCb, MediaRouter.CALLBACK_FLAG_PERFORM_ACTIVE_SCAN | MediaRouter.CALLBACK_FLAG_REQUEST_DISCOVERY); discovering = true; } catch (Throwable ignored) {}
        });
    }
    static void stopDiscovery() {
        main.post(() -> {
            if (!discovering || router == null) return;
            try { router.removeCallback(routeCb); } catch (Throwable ignored) {}
            discovering = false;
        });
    }

    /** Danh sách thiết bị Cast thấy được: [{id,name,connected,connecting}] (chạy trên luồng chính). */
    static String devicesJson() { return onMain(CastController::devicesJsonMain, "[]"); }
    private static String devicesJsonMain() {
        final JSONArray arr = new JSONArray();
        if (router == null || selector == null) return arr.toString();
        try {
            for (MediaRouter.RouteInfo r : router.getRoutes()) {
                if (r.isDefaultOrBluetooth() || !r.matchesSelector(selector)) continue;
                JSONObject o = new JSONObject();
                o.put("id", r.getId());
                o.put("name", r.getName());
                o.put("connected", r.isSelected());
                o.put("connecting", r.isConnecting());
                arr.put(o);
            }
        } catch (Throwable ignored) {}
        return arr.toString();
    }

    static boolean isCasting() { return casting; }
    static String castingName() { return castName; }

    static void connect(final Context c, final String routeId) {
        main.post(() -> {
            if (!ensure(c) || routeId == null) return;
            try {
                for (MediaRouter.RouteInfo r : router.getRoutes()) {
                    if (routeId.equals(r.getId())) { r.select(); return; }
                }
            } catch (Throwable ignored) {}
        });
    }
    static void disconnect() {
        main.post(() -> {
            try { if (cc != null) cc.getSessionManager().endCurrentSession(true); } catch (Throwable ignored) {}
            try { if (router != null) router.unselect(MediaRouter.UNSELECT_REASON_STOPPED); } catch (Throwable ignored) {}
        });
    }

    // ---- Âm lượng thiết bị Cast (0..100) ----
    static int volumePercent() { return volPct; }
    static void setVolumePercent(final int pct) {
        volPct = Math.max(0, Math.min(100, pct));
        main.post(() -> { try { CastSession s = cc.getSessionManager().getCurrentCastSession(); if (s != null) s.setVolume(Math.max(0, Math.min(100, pct)) / 100.0); } catch (Throwable ignored) {} });
    }

    // ---- Phản chiếu trình phát native ----
    private static void onStarted() {
        lastLoadedId = "";
        try {
            CastSession s = cc.getSessionManager().getCurrentCastSession();
            casting = s != null && s.isConnected();
            castName = (s != null && s.getCastDevice() != null) ? s.getCastDevice().getFriendlyName() : "";
            volPct = s == null ? -1 : readVolPct(s);
            attachVolumeListener(s);
        } catch (Throwable t) { casting = true; }
        NativeAudio.post(NativeAudio::castSync);       // tải bài đang phát lên thiết bị Cast, rồi tắt tiếng ở máy
    }
    /** Âm lượng thiết bị Cast (0..100); đang tắt tiếng thì coi là 0. */
    private static int readVolPct(CastSession s) {
        try { return s.isMute() ? 0 : (int) Math.round(s.getVolume() * 100); } catch (Throwable t) { return volPct; }
    }
    /** Nghe thay đổi âm lượng từ phía thiết bị (remote TV, nút trên loa, app Google Home...) và đẩy sang giao diện. */
    private static void attachVolumeListener(final CastSession s) {
        detachVolumeListener();
        if (s == null) return;
        castListener = new Cast.Listener() {
            @Override public void onVolumeChanged() {
                int v = readVolPct(s);
                if (v == volPct) return;
                volPct = v;
                final MainActivity a = MainActivity.instance;
                if (a != null) a.callJs("window.__onCastVolume&&window.__onCastVolume(" + v + ")");
            }
        };
        try { s.addCastListener(castListener); listenedSession = s; } catch (Throwable ignored) { castListener = null; }
    }
    private static void detachVolumeListener() {
        try { if (listenedSession != null && castListener != null) listenedSession.removeCastListener(castListener); } catch (Throwable ignored) {}
        castListener = null; listenedSession = null;
    }
    private static void onEnded() {
        detachVolumeListener();
        lastLoadedId = "";
        casting = false; castName = ""; volPct = -1;
        NativeAudio.post(NativeAudio::castEnded);
    }

    private static RemoteMediaClient client() {
        try { CastSession s = cc.getSessionManager().getCurrentCastSession(); return s == null || !s.isConnected() ? null : s.getRemoteMediaClient(); } catch (Throwable t) { return null; }
    }

    static void load(final String id, final String title, final String artist, final long posMs, final boolean play) {
        main.post(() -> {
            final RemoteMediaClient rc = client();
            if (rc == null || id == null || id.isEmpty() || app == null) return;
            String base = CastServer.baseUrl(app);
            if (base == null) return;
            MediaMetadata md = new MediaMetadata(MediaMetadata.MEDIA_TYPE_MUSIC_TRACK);
            md.putString(MediaMetadata.KEY_TITLE, title == null ? "" : title);
            md.putString(MediaMetadata.KEY_ARTIST, artist == null ? "" : artist);
            md.addImage(new WebImage(Uri.parse(base + "/art/" + Uri.encode(id))));
            MediaInfo info = new MediaInfo.Builder(base + "/t/" + Uri.encode(id))
                    .setStreamType(MediaInfo.STREAM_TYPE_BUFFERED)
                    .setContentType(CastServer.mimeFor(app, id))
                    .setMetadata(md)
                    .build();
            lastLoadedId = id;
            rc.load(new MediaLoadRequestData.Builder().setMediaInfo(info).setAutoplay(play).setCurrentTime(Math.max(0, posMs)).build());
        });
    }
    static void play() { main.post(() -> { RemoteMediaClient rc = client(); if (rc != null) rc.play(); }); }
    static void pause() { main.post(() -> { RemoteMediaClient rc = client(); if (rc != null) rc.pause(); }); }
    static void seek(final long ms) {
        main.post(() -> { RemoteMediaClient rc = client(); if (rc != null) rc.seek(new MediaSeekOptions.Builder().setPosition(Math.max(0, ms)).build()); });
    }
    static String lastId() { return lastLoadedId; }
}
