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
import com.google.android.gms.cast.MediaQueueItem;
import com.google.android.gms.cast.MediaSeekOptions;
import com.google.android.gms.cast.MediaStatus;
import com.google.android.gms.cast.framework.CastContext;
import com.google.android.gms.cast.framework.CastSession;
import com.google.android.gms.cast.framework.SessionManagerListener;
import com.google.android.gms.cast.framework.media.RemoteMediaClient;
import com.google.android.gms.common.images.WebImage;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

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
    private static volatile long lastLocalSeekAt = 0L;
    private static volatile long lastLocalSeekMs = -1L;
    private static volatile long lastLocalPlayStateAt = 0L;
    private static final MediaRouter.Callback routeCb = new MediaRouter.Callback() {};
    private static volatile boolean casting;
    private static volatile String castName = "";
    private static volatile int volPct = -1;
    private static Cast.Listener castListener;
    private static CastSession listenedSession;
    private static RemoteMediaClient.Callback remoteCb;
    private static RemoteMediaClient listenedClient;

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
        main.post(() -> { try { CastSession s = cc.getSessionManager().getCurrentCastSession(); if (s != null) { if (s.isMute() && volPct > 0) s.setMute(false); s.setVolume(Math.max(0, Math.min(100, pct)) / 100.0); } } catch (Throwable ignored) {} });
    }
    static void toggleMute() {
        main.post(() -> {
            try {
                CastSession s = cc.getSessionManager().getCurrentCastSession();
                if (s == null) return;
                boolean nextMute = !s.isMute();
                s.setMute(nextMute);
                int v = nextMute ? 0 : (int) Math.round(s.getVolume() * 100);
                volPct = v;
                final MainActivity a = MainActivity.instance;
                if (a != null) a.callJs("window.__onCastVolume&&window.__onCastVolume(" + v + ")");
            } catch (Throwable ignored) {}
        });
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
            attachRemoteCallback(s == null ? null : s.getRemoteMediaClient());
        } catch (Throwable t) { casting = true; }
        NativeAudio.post(NativeAudio::castSync);       // tải hàng đợi & bài đang phát lên thiết bị Cast, rồi tắt tiếng ở máy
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
    private static String extractIdFromMediaInfo(MediaInfo mi) {
        if (mi == null) return "";
        String cid = mi.getContentId();
        if (cid == null) return "";
        int idx = cid.lastIndexOf("/t/");
        if (idx < 0) return "";
        String raw = cid.substring(idx + 3);
        int q = raw.indexOf('?');
        if (q >= 0) raw = raw.substring(0, q);
        try { return Uri.decode(raw); } catch (Throwable t) { return raw; }
    }

    private static void attachRemoteCallback(final RemoteMediaClient rc) {
        if (rc == null) return;
        if (listenedClient == rc && remoteCb != null) return;
        detachRemoteCallback();
        remoteCb = new RemoteMediaClient.Callback() {
            @Override
            public void onStatusUpdated() {
                if (!casting) return;
                try {
                    MediaStatus ms = rc.getMediaStatus();
                    if (ms == null) return;
                    MediaInfo mi = ms.getMediaInfo();
                    if (mi == null && ms.getCurrentItemId() != MediaQueueItem.INVALID_ITEM_ID) {
                        MediaQueueItem qi = ms.getQueueItemById(ms.getCurrentItemId());
                        if (qi != null) mi = qi.getMedia();
                    }
                    String id = extractIdFromMediaInfo(mi);
                    if (id.isEmpty()) return;
                    int ps = ms.getPlayerState();
                    boolean playing = (ps == MediaStatus.PLAYER_STATE_PLAYING || ps == MediaStatus.PLAYER_STATE_BUFFERING);
                    long pos = Math.max(0L, rc.getApproximateStreamPosition());
                    if (!id.equals(lastLoadedId)) {
                        lastLoadedId = id;
                        NativeAudio.onCastTrackChanged(id, playing, pos);
                        return;
                    }
                    long nowEl = android.os.SystemClock.elapsedRealtime();
                    if ((ps == MediaStatus.PLAYER_STATE_PLAYING || ps == MediaStatus.PLAYER_STATE_PAUSED)
                            && nowEl - lastLocalPlayStateAt >= 1800L) {
                        NativeAudio.onCastPlayStateChanged(ps == MediaStatus.PLAYER_STATE_PLAYING);
                    }
                    if (nowEl - lastLocalSeekAt < 1800L) return;
                    if (ps != MediaStatus.PLAYER_STATE_PLAYING && ps != MediaStatus.PLAYER_STATE_PAUSED && ps != MediaStatus.PLAYER_STATE_BUFFERING) return;
                    NativeAudio.onCastSeeked(pos);
                } catch (Throwable ignored) {}
            }
        };
        try {
            rc.registerCallback(remoteCb);
            listenedClient = rc;
        } catch (Throwable ignored) {
            remoteCb = null;
            listenedClient = null;
        }
    }

    private static void detachRemoteCallback() {
        try {
            if (listenedClient != null && remoteCb != null) listenedClient.unregisterCallback(remoteCb);
        } catch (Throwable ignored) {}
        remoteCb = null;
        listenedClient = null;
    }

    private static void onEnded() {
        detachVolumeListener();
        detachRemoteCallback();
        lastLoadedId = "";
        lastLocalSeekAt = 0L;
        lastLocalSeekMs = -1L;
        lastLocalPlayStateAt = 0L;
        casting = false; castName = ""; volPct = -1;
        NativeAudio.post(NativeAudio::castEnded);
    }

    private static RemoteMediaClient client() {
        try { CastSession s = cc.getSessionManager().getCurrentCastSession(); return s == null || !s.isConnected() ? null : s.getRemoteMediaClient(); } catch (Throwable t) { return null; }
    }

    private static MediaInfo buildMediaInfo(String base, String id, String title, String artist) {
        MediaMetadata md = new MediaMetadata(MediaMetadata.MEDIA_TYPE_MUSIC_TRACK);
        md.putString(MediaMetadata.KEY_TITLE, title == null ? "" : title);
        md.putString(MediaMetadata.KEY_ARTIST, artist == null ? "" : artist);
        md.addImage(new WebImage(Uri.parse(base + "/art/" + Uri.encode(id))));
        return new MediaInfo.Builder(base + "/t/" + Uri.encode(id))
                .setStreamType(MediaInfo.STREAM_TYPE_BUFFERED)
                .setContentType(CastServer.mimeFor(app, id))
                .setMetadata(md)
                .build();
    }

    private static int mapCastRepeat(int repeatMode) {
        if (repeatMode == 1) return MediaStatus.REPEAT_MODE_REPEAT_ALL;
        if (repeatMode == 2) return MediaStatus.REPEAT_MODE_REPEAT_SINGLE;
        return MediaStatus.REPEAT_MODE_REPEAT_OFF;
    }

    static void load(final String id, final String title, final String artist, final long posMs, final boolean play) {
        main.post(() -> {
            final RemoteMediaClient rc = client();
            if (rc == null || id == null || id.isEmpty() || app == null) return;
            String base = CastServer.baseUrl(app);
            if (base == null) return;
            attachRemoteCallback(rc);
            MediaInfo info = buildMediaInfo(base, id, title, artist);
            lastLoadedId = id;
            lastLocalSeekAt = android.os.SystemClock.elapsedRealtime();
            lastLocalSeekMs = Math.max(0, posMs);
            lastLocalPlayStateAt = lastLocalSeekAt;
            rc.load(new MediaLoadRequestData.Builder().setMediaInfo(info).setAutoplay(play).setCurrentTime(Math.max(0, posMs)).build());
        });
    }

    /** Đẩy toàn bộ hàng đợi (tối đa 120 bài quanh vị trí hiện tại) lên thiết bị Cast để tự chuyển bài khi tắt màn hình. */
    static void loadQueue(final String[] ids, final String[] titles, final String[] artists, final int startIndex, final long posMs, final boolean play, final int repeatMode) {
        main.post(() -> {
            final RemoteMediaClient rc = client();
            if (rc == null || app == null || ids == null || ids.length == 0 || startIndex < 0 || startIndex >= ids.length) return;
            String base = CastServer.baseUrl(app);
            if (base == null) return;
            attachRemoteCallback(rc);
            int total = ids.length;
            int maxItems = 120;
            int from = 0;
            int to = total;
            if (total > maxItems) {
                from = Math.max(0, Math.min(total - maxItems, startIndex - 20));
                to = from + maxItems;
            }
            List<MediaQueueItem> list = new ArrayList<>(to - from);
            int adjStart = -1;
            for (int i = from; i < to; i++) {
                String id = ids[i];
                if (id == null || id.isEmpty()) continue;
                String t = (titles != null && i < titles.length) ? titles[i] : "";
                String a = (artists != null && i < artists.length) ? artists[i] : "";
                MediaInfo info = buildMediaInfo(base, id, t, a);
                MediaQueueItem qi = new MediaQueueItem.Builder(info)
                        .setAutoplay(true)
                        .setPreloadTime(5.0)
                        .build();
                if (i == startIndex) adjStart = list.size();
                list.add(qi);
            }
            if (list.isEmpty() || adjStart < 0) return;
            lastLoadedId = ids[startIndex];
            lastLocalSeekAt = android.os.SystemClock.elapsedRealtime();
            lastLocalSeekMs = Math.max(0L, posMs);
            lastLocalPlayStateAt = lastLocalSeekAt;
            MediaQueueItem[] items = list.toArray(new MediaQueueItem[0]);
            rc.queueLoad(items, adjStart, mapCastRepeat(repeatMode), Math.max(0L, posMs), null);
            if (!play) {
                main.postDelayed(() -> {
                    RemoteMediaClient rc2 = client();
                    if (rc2 != null) rc2.pause();
                }, 400);
            }
        });
    }

    static void setRepeatMode(final int repeatMode) {
        main.post(() -> {
            RemoteMediaClient rc = client();
            if (rc != null) {
                try { rc.queueSetRepeatMode(mapCastRepeat(repeatMode), null); } catch (Throwable ignored) {}
            }
        });
    }
    static void play() {
        lastLocalPlayStateAt = android.os.SystemClock.elapsedRealtime();
        main.post(() -> { RemoteMediaClient rc = client(); if (rc != null) rc.play(); });
    }
    static void pause() {
        lastLocalPlayStateAt = android.os.SystemClock.elapsedRealtime();
        main.post(() -> { RemoteMediaClient rc = client(); if (rc != null) rc.pause(); });
    }
    static void seek(final long ms) {
        lastLocalSeekAt = android.os.SystemClock.elapsedRealtime();
        lastLocalSeekMs = Math.max(0L, ms);
        main.post(() -> { RemoteMediaClient rc = client(); if (rc != null) rc.seek(new MediaSeekOptions.Builder().setPosition(Math.max(0, ms)).build()); });
    }
    static String lastId() { return lastLoadedId; }
}
