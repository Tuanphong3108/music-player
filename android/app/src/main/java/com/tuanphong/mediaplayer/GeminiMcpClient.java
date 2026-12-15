package com.tuanphong.mediaplayer;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.EOFException;
import java.io.File;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.Socket;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

import javax.net.ssl.SSLSocket;
import javax.net.ssl.SSLSocketFactory;

/**
 * Kết nối WebSocket nền tới Cloudflare Worker MCP để Gemini có thể điều khiển
 * cả trình phát native (khi tắt màn hình / ở nền) lẫn giao diện WebView (Phương án B).
 */
final class GeminiMcpClient {
    private static final String PREFS = "gemini_mcp";
    private static final String FIXED_WORKER_URL = "https://music-player-mcp.phongvn406.workers.dev";
    private static final SecureRandom RNG = new SecureRandom();
    private static final Handler UI = new Handler(Looper.getMainLooper());
    private static final ExecutorService IO_EXEC = Executors.newCachedThreadPool();

    private static volatile GeminiMcpClient instance;
    private final Context appCtx;
    private final AtomicBoolean running = new AtomicBoolean(false);
    private final AtomicBoolean netCallbackRegistered = new AtomicBoolean(false);
    private volatile String status = "disabled";
    private volatile String statusDetail = "";
    private volatile Socket activeSocket;
    private volatile OutputStream activeOut;
    private final Object writeLock = new Object();
    private final Map<String, Boolean> pendingUiCmds = new ConcurrentHashMap<>();
    private final List<String[]> pendingHeadlessCmds = new ArrayList<>();
    private WebView headlessWeb;
    private boolean headlessReady = false;
    private static final long HEADLESS_IDLE_MS = 120000L;    // WebView nền tự huỷ sau 2 phút không có lệnh (máy yếu, tiết kiệm RAM)
    private static final long HEADLESS_READY_TIMEOUT_MS = 25000L;
    private final Runnable headlessIdleRunnable = this::destroyHeadlessWebView;
    private Thread wsThread;
    private PowerManager.WakeLock cpuLock;
    private int backoffMs = 2000;
    private final Runnable healthCheckRunnable = new Runnable() {
        @Override
        public void run() {
            if (!isEnabled(appCtx)) return;
            ensureConnected(true);
            UI.postDelayed(this, 45000L);
        }
    };

    private GeminiMcpClient(Context ctx) {
        this.appCtx = ctx.getApplicationContext();
        ensureCredentials(this.appCtx);
        registerNetworkCallback();
    }

    static boolean isEnabled(Context ctx) {
        if (ctx == null) return false;
        try {
            return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean("enabled", false);
        } catch (Throwable ignored) {
            return false;
        }
    }

    private void registerNetworkCallback() {
        if (!netCallbackRegistered.compareAndSet(false, true)) return;
        try {
            ConnectivityManager cm = (ConnectivityManager) appCtx.getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return;
            NetworkRequest req = new NetworkRequest.Builder()
                    .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                    .build();
            cm.registerNetworkCallback(req, new ConnectivityManager.NetworkCallback() {
                @Override
                public void onAvailable(Network network) {
                    if (isEnabled(appCtx)) {
                        IO_EXEC.execute(() -> ensureConnected(true));
                    }
                }
            });
        } catch (Throwable ignored) {
            netCallbackRegistered.set(false);
        }
    }

    static GeminiMcpClient get(Context ctx) {
        if (instance == null) {
            synchronized (GeminiMcpClient.class) {
                if (instance == null) instance = new GeminiMcpClient(ctx);
            }
        }
        return instance;
    }

    private static String randomHex(int bytes) {
        byte[] b = new byte[bytes];
        RNG.nextBytes(b);
        StringBuilder sb = new StringBuilder(bytes * 2);
        for (byte v : b) sb.append(String.format(java.util.Locale.ROOT, "%02x", v & 0xff));
        return sb.toString();
    }

    static synchronized JSONObject ensureCredentials(Context ctx) {
        SharedPreferences sp = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String id = sp.getString("clientId", "");
        String sec = sp.getString("clientSecret", "");
        if (id == null || id.isEmpty() || sec == null || sec.isEmpty()) {
            id = "mp_" + randomHex(8);
            sec = "mps_" + randomHex(24);
            sp.edit().putString("clientId", id).putString("clientSecret", sec).apply();
        }
        JSONObject o = new JSONObject();
        try {
            o.put("enabled", sp.getBoolean("enabled", false));
            o.put("workerUrl", FIXED_WORKER_URL);
            o.put("clientId", id);
            o.put("clientSecret", sec);
        } catch (Throwable ignored) {}
        return o;
    }

    static synchronized JSONObject regenerateCredentials(Context ctx) {
        SharedPreferences sp = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String id = "mp_" + randomHex(8);
        String sec = "mps_" + randomHex(24);
        sp.edit().putString("clientId", id).putString("clientSecret", sec).apply();
        return ensureCredentials(ctx);
    }

    static void saveConfig(Context ctx, String json) {
        try {
            JSONObject o = new JSONObject(json == null ? "{}" : json);
            SharedPreferences sp = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            SharedPreferences.Editor ed = sp.edit();
            if (o.has("enabled")) ed.putBoolean("enabled", o.optBoolean("enabled", false));
            ed.putString("workerUrl", FIXED_WORKER_URL);
            if (o.has("clientId") && !o.optString("clientId", "").isEmpty()) ed.putString("clientId", o.optString("clientId"));
            if (o.has("clientSecret") && !o.optString("clientSecret", "").isEmpty()) ed.putString("clientSecret", o.optString("clientSecret"));
            ed.apply();
        } catch (Throwable ignored) {}
    }

    private static String normalizeUrl(String raw) {
        if (raw == null) return "";
        String s = raw.trim().replaceAll("/+$", "");
        if (!s.startsWith("https://") && !s.startsWith("http://")) return "";
        return s;
    }

    String getStatus() {
        return status;
    }

    private void setStatus(String st, String detail) {
        status = st;
        statusDetail = detail == null ? "" : detail;
        final MainActivity act = MainActivity.instance;
        if (act != null) {
            act.callJs("window.__onGeminiMcpStatus&&window.__onGeminiMcpStatus("
                    + JSONObject.quote(status) + "," + JSONObject.quote(statusDetail) + ")");
        }
    }

    synchronized void syncFromPrefs() {
        ensureConnected(false);
    }

    synchronized void ensureConnected(boolean forceCheck) {
        registerNetworkCallback();
        JSONObject cfg = ensureCredentials(appCtx);
        boolean enabled = cfg.optBoolean("enabled", false);
        if (!enabled) {
            stop();
            setStatus("disabled", "");
            return;
        }
        UI.removeCallbacks(healthCheckRunnable);
        UI.postDelayed(healthCheckRunnable, 45000L);
        ensureServiceAlive();
        if (!running.get()) {
            backoffMs = 2000;
            startLoop();
            return;
        }
        Socket s = activeSocket;
        if (s == null || s.isClosed()) {
            reconnect();
            return;
        }
        if (forceCheck) {
            final Socket target = s;
            IO_EXEC.execute(() -> {
                try {
                    if (activeSocket == target && !target.isClosed()) {
                        sendWsFrame(0x1, "{\"type\":\"ping\"}".getBytes(StandardCharsets.UTF_8));
                    }
                } catch (Throwable e) {
                    stopSocketOnly();
                    reconnect();
                }
            });
        }
    }

    private void ensureServiceAlive() {
        if (GeminiService.inst != null) return;
        try {
            Intent si = new Intent(appCtx, GeminiService.class);
            if (Build.VERSION.SDK_INT >= 26) appCtx.startForegroundService(si);
            else appCtx.startService(si);
        } catch (Throwable ignored) {}
    }

    synchronized void reconnect() {
        stopSocketOnly();
        backoffMs = 2000;
        JSONObject cfg = ensureCredentials(appCtx);
        if (!cfg.optBoolean("enabled", false)) {
            stop();
            setStatus("disabled", "");
            return;
        }
        UI.removeCallbacks(healthCheckRunnable);
        UI.postDelayed(healthCheckRunnable, 45000L);
        if (!running.get()) startLoop();
    }

    private synchronized void startLoop() {
        if (running.getAndSet(true)) return;
        holdCpu(true);
        wsThread = new Thread(this::runLoop, "gemini-mcp-ws");
        wsThread.start();
    }

    /** Giữ CPU thức khi kết nối Gemini đang bật (người dùng chủ động bật) để tắt màn hình không làm đứt WebSocket. */
    private synchronized void holdCpu(boolean on) {
        try {
            if (on) {
                if (cpuLock == null) {
                    PowerManager pm = (PowerManager) appCtx.getSystemService(Context.POWER_SERVICE);
                    cpuLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "mediaplayer:gemini");
                    cpuLock.setReferenceCounted(false);
                }
                if (!cpuLock.isHeld()) cpuLock.acquire();
            } else if (cpuLock != null && cpuLock.isHeld()) {
                cpuLock.release();
            }
        } catch (Throwable ignored) {}
    }

    synchronized void stop() {
        UI.removeCallbacks(healthCheckRunnable);
        running.set(false);
        holdCpu(false);
        try { appCtx.stopService(new Intent(appCtx, GeminiService.class)); } catch (Throwable ignored) {}
        stopSocketOnly();
        if (wsThread != null) {
            try { wsThread.interrupt(); } catch (Throwable ignored) {}
            wsThread = null;
        }
    }

    private void stopSocketOnly() {
        Socket s = activeSocket;
        activeSocket = null;
        activeOut = null;
        if (s != null) {
            try { s.close(); } catch (Throwable ignored) {}
        }
    }

    private void runLoop() {
        while (running.get()) {
            JSONObject cfg = ensureCredentials(appCtx);
            boolean enabled = cfg.optBoolean("enabled", false);
            String workerUrl = FIXED_WORKER_URL;
            String clientId = cfg.optString("clientId", "");
            String clientSecret = cfg.optString("clientSecret", "");
            if (!enabled || clientId.isEmpty() || clientSecret.isEmpty()) {
                setStatus("disabled", "");
                break;
            }
            try {
                setStatus("connecting", "");
                connectOnce(workerUrl, clientId, clientSecret);
            } catch (Throwable e) {
                if (!running.get()) break;
                setStatus("error", e.getMessage());
            }
            if (!running.get()) break;
            try {
                Thread.sleep(backoffMs);
            } catch (InterruptedException ie) {
                break;
            }
            backoffMs = Math.min(20000, backoffMs * 2);
        }
        running.set(false);
        holdCpu(false);
    }

    private void connectOnce(String workerUrl, String clientId, String clientSecret) throws Exception {
        Uri uri = Uri.parse(workerUrl);
        String scheme = uri.getScheme() == null ? "https" : uri.getScheme().toLowerCase();
        String host = uri.getHost();
        if (host == null || host.isEmpty()) throw new IllegalArgumentException("Invalid host");
        int port = uri.getPort();
        if (port <= 0) port = "http".equals(scheme) ? 80 : 443;

        String path = "/ws?clientId=" + URLEncoder.encode(clientId, "UTF-8")
                + "&secret=" + URLEncoder.encode(clientSecret, "UTF-8");

        Socket sock;
        if ("http".equals(scheme)) {
            sock = new Socket(host, port);
        } else {
            SSLSocketFactory factory = (SSLSocketFactory) SSLSocketFactory.getDefault();
            SSLSocket ssl = (SSLSocket) factory.createSocket(host, port);
            ssl.startHandshake();
            sock = ssl;
        }
        sock.setSoTimeout(45000);
        activeSocket = sock;

        OutputStream out = sock.getOutputStream();
        InputStream in = sock.getInputStream();
        activeOut = out;

        byte[] keyBytes = new byte[16];
        RNG.nextBytes(keyBytes);
        String wsKey = Base64.encodeToString(keyBytes, Base64.NO_WRAP);

        String req = "GET " + path + " HTTP/1.1\r\n"
                + "Host: " + host + "\r\n"
                + "Upgrade: websocket\r\n"
                + "Connection: Upgrade\r\n"
                + "Sec-WebSocket-Key: " + wsKey + "\r\n"
                + "Sec-WebSocket-Version: 13\r\n\r\n";
        out.write(req.getBytes(StandardCharsets.US_ASCII));
        out.flush();

        String statusLine = readHttpLine(in);
        if (statusLine == null || !statusLine.contains("101")) {
            throw new IllegalStateException("Handshake failed: " + statusLine);
        }
        while (true) {
            String line = readHttpLine(in);
            if (line == null || line.isEmpty()) break;
        }

        backoffMs = 2000;
        setStatus("connected", "");

        final Socket pingTarget = sock;
        Thread pingThread = new Thread(() -> {
            while (running.get() && activeSocket == pingTarget && !pingTarget.isClosed()) {
                try {
                    Thread.sleep(25000);
                    if (activeSocket == pingTarget && !pingTarget.isClosed()) {
                        sendWsFrame(0x1, "{\"type\":\"ping\"}".getBytes(StandardCharsets.UTF_8));
                    }
                } catch (Throwable ignored) {
                    break;
                }
            }
        }, "gemini-mcp-ping");
        pingThread.start();

        try {
            while (running.get() && !sock.isClosed()) {
                int b0 = in.read();
                if (b0 < 0) break;
                int b1 = in.read();
                if (b1 < 0) break;
                int opcode = b0 & 0x0F;
                boolean masked = (b1 & 0x80) != 0;
                long len = b1 & 0x7F;
                if (len == 126) {
                    len = ((in.read() & 0xFF) << 8) | (in.read() & 0xFF);
                } else if (len == 127) {
                    len = 0;
                    for (int i = 0; i < 8; i++) len = (len << 8) | (in.read() & 0xFF);
                }
                byte[] mask = new byte[4];
                if (masked) readFully(in, mask);
                byte[] payload = new byte[(int) len];
                if (len > 0) readFully(in, payload);
                if (masked) {
                    for (int i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4];
                }

                if (opcode == 0x8) { // Close
                    break;
                } else if (opcode == 0x9) { // Ping
                    sendWsFrame(0xA, payload);
                } else if (opcode == 0x1) { // Text
                    final String msg = new String(payload, StandardCharsets.UTF_8);
                    IO_EXEC.execute(() -> handleIncomingMessage(msg));
                }
            }
        } finally {
            stopSocketOnly();
        }
    }

    private void handleIncomingMessage(String raw) {
        try {
            JSONObject msg = new JSONObject(raw);
            String type = msg.optString("type", "");
            if ("pong".equals(type)) return;
            if (!"cmd".equals(type)) return;

            String cmdId = msg.optString("id", "");
            String tool = msg.optString("tool", "");
            JSONObject args = msg.optJSONObject("args");
            if (args == null) args = new JSONObject();

            // 1. Điều khiển phát nhạc & thư viện trực tiếp qua NativeAudio / MediaStore (chạy được cả khi app ở nền / tắt màn hình, không cần chờ WebView)
            MainActivity act = MainActivity.instance;
            boolean actForeground = act != null && !act.isFinishing() && !act.isDestroyed() && !act.isInBackgroundForMedia();

            if ("media_control".equals(tool) && (NativeAudio.active() || !actForeground)) {
                JSONObject res = handleNativeMediaControl(args);
                if (res != null) {
                    sendCommandResult(cmdId, true, res, null);
                    return;
                }
            }
            if ("get_app_state".equals(tool) && !actForeground && NativeAudio.active()) {
                JSONObject state = new JSONObject();
                state.put("native", mcpNativeSnapshot(null, null));
                try {
                    JSONObject qObj = new JSONObject(NativeAudio.queueStateJson());
                    qObj.put("repeat", repeatModeStr(qObj.optInt("repeat", 0)));
                    state.put("queue", qObj);
                } catch (Throwable ignored) {}
                sendCommandResult(cmdId, true, new JSONObject().put("ok", true).put("state", state), null);
                return;
            }
            if (!actForeground) {
                JSONObject nativeRes = tryHandleBackgroundToolNatively(tool, args);
                if (nativeRes != null) {
                    boolean ok = nativeRes.optBoolean("ok", true);
                    sendCommandResult(cmdId, ok, nativeRes, ok ? null : nativeRes.optString("error", "Command failed"));
                    return;
                }
            }

            // 2. Chuyển tiếp vào WebView (MainActivity nếu đang mở trên màn hình, hoặc Headless WebView nền)
            pendingUiCmds.put(cmdId, Boolean.TRUE);
            final String fArgs = args.toString();
            if (actForeground) {
                UI.post(() -> act.dispatchGeminiMcpUi(cmdId, tool, fArgs));
                // Watchdog: trang của MainActivity có thể bị kẹt/đơ -> sau 4s chưa có kết quả thì chuyển sang WebView nền
                UI.postDelayed(() -> {
                    if (pendingUiCmds.containsKey(cmdId)) ensureHeadlessAndDispatch(cmdId, tool, fArgs, true);
                }, 4000L);
            } else {
                // MainActivity đang ở nền hoặc đã đóng -> đi thẳng sang Headless WebView, không chờ watchdog vô ích
                UI.post(() -> ensureHeadlessAndDispatch(cmdId, tool, fArgs, true));
            }
        } catch (Throwable e) {
            // ignore malformed
        }
    }

    private static String repeatModeStr(int mode) {
        if (mode == 2) return "one";
        if (mode == 1) return "all";
        return "off";
    }

    private static JSONObject mcpNativeSnapshot(Boolean shuffleOverride, Integer repeatOverride) {
        JSONObject snap = NativeAudio.snapshot("mcp");
        try {
            if (shuffleOverride != null) snap.put("shuffle", shuffleOverride.booleanValue());
            int rep = repeatOverride != null ? repeatOverride.intValue() : snap.optInt("repeat", 0);
            snap.put("repeat", repeatModeStr(rep));
        } catch (Throwable ignored) {}
        return snap;
    }

    private JSONObject handleNativeMediaControl(JSONObject args) throws Exception {
        String action = args.optString("action", "").toLowerCase(java.util.Locale.ROOT);
        if (!NativeAudio.active()) {
            if ("play".equals(action) || "toggle".equals(action)) {
                if (NativeAudio.resumeFromSaved(appCtx)) {
                    JSONObject out = new JSONObject();
                    out.put("ok", true);
                    out.put("action", action);
                    out.put("resumed", true);
                    out.put("native", mcpNativeSnapshot(null, null));
                    return out;
                }
            }
            return null;
        }
        Boolean nextShuffle = null;
        Integer nextRepeat = null;
        switch (action) {
            case "play": NativeAudio.play(); break;
            case "pause": NativeAudio.pause(); break;
            case "toggle": NativeAudio.toggle(); break;
            case "next": if (!NativeAudio.advanceManual()) NativeAudio.seek(0); break;
            case "prev":
            case "previous": NativeAudio.previous(); break;
            case "seek": NativeAudio.seek(Math.max(0L, args.optLong("position_ms", 0L))); break;
            case "shuffle": {
                final boolean sh = !NativeAudio.isShuffleEnabled();
                nextShuffle = sh;
                NativeAudio.post(() -> NativeAudio.setShuffleEnabled(sh));
                break;
            }
            case "repeat": {
                final int rm = (NativeAudio.getRepeat() + 1) % 3;
                nextRepeat = rm;
                NativeAudio.setRepeat(rm);
                break;
            }
            default:
                return null;
        }
        JSONObject nativeSnap = mcpNativeSnapshot(nextShuffle, nextRepeat);
        if (nextShuffle != null || nextRepeat != null) {
            MainActivity act = MainActivity.instance;
            if (act != null && !act.isFinishing() && !act.isDestroyed()) {
                JSONObject syncObj = new JSONObject();
                if (nextShuffle != null) syncObj.put("shuffle", nextShuffle.booleanValue());
                if (nextRepeat != null) syncObj.put("repeat", nextRepeat.intValue());
                act.evalAck("window.__onNativeMcpModesSync&&window.__onNativeMcpModesSync(" + syncObj.toString() + ")");
            }
        }
        JSONObject out = new JSONObject();
        out.put("ok", true);
        out.put("action", action);
        out.put("native", nativeSnap);
        return out;
    }

    private static String normSearch(String s) {
        if (s == null) return "";
        String t = s.trim().toLowerCase(java.util.Locale.ROOT).replace('đ', 'd');
        String nfd = java.text.Normalizer.normalize(t, java.text.Normalizer.Form.NFD);
        return nfd.replaceAll("\\p{InCombiningDiacriticalMarks}+", "");
    }

    private static boolean isExcludedPath(String parentDir, java.util.Set<String> excluded) {
        if (excluded == null || excluded.isEmpty() || parentDir == null || parentDir.isEmpty()) return false;
        String norm = parentDir;
        while (norm.length() > 1 && norm.endsWith("/")) norm = norm.substring(0, norm.length() - 1);
        for (String ex : excluded) {
            if (ex != null && !ex.isEmpty() && (norm.equalsIgnoreCase(ex) || norm.toLowerCase(java.util.Locale.ROOT).startsWith(ex.toLowerCase(java.util.Locale.ROOT) + "/"))) {
                return true;
            }
        }
        return false;
    }

    private static boolean isSystemSoundPath(String path) {
        if (path == null || path.isEmpty()) return false;
        String norm = path.replace('\\', '/').toLowerCase(java.util.Locale.ROOT);
        return norm.contains("/notifications/")
                || norm.contains("/ringtones/")
                || norm.contains("/alarms/")
                || norm.contains("/media/audio/notifications/")
                || norm.contains("/media/audio/ringtones/")
                || norm.contains("/media/audio/alarms/")
                || norm.contains("/media/audio/ui/")
                || norm.startsWith("/system/media/audio/")
                || norm.startsWith("/product/media/audio/")
                || norm.startsWith("/system_ext/media/audio/");
    }

    private List<JSONObject> queryDeviceTracks() {
        List<JSONObject> list = new ArrayList<>();
        SharedPreferences appSp = appCtx.getSharedPreferences("app", Context.MODE_PRIVATE);
        int minDurSec = Math.max(0, appSp.getInt("min_duration_sec", 0));
        long minDurMs = minDurSec * 1000L;
        java.util.Set<String> excluded = appSp.getStringSet("excluded_dirs", null);

        Uri audioUri = android.provider.MediaStore.Audio.Media.EXTERNAL_CONTENT_URI;
        String[] proj = new String[]{
                android.provider.MediaStore.Audio.Media._ID,
                android.provider.MediaStore.Audio.Media.DATA,
                android.provider.MediaStore.Audio.Media.DISPLAY_NAME,
                android.provider.MediaStore.Audio.Media.TITLE,
                android.provider.MediaStore.Audio.Media.ARTIST,
                android.provider.MediaStore.Audio.Media.ALBUM,
                android.provider.MediaStore.Audio.Media.DURATION,
                android.provider.MediaStore.Audio.Media.IS_MUSIC,
                android.provider.MediaStore.Audio.Media.IS_NOTIFICATION,
                android.provider.MediaStore.Audio.Media.IS_RINGTONE,
                android.provider.MediaStore.Audio.Media.IS_ALARM
        };
        try (Cursor c = appCtx.getContentResolver().query(
                audioUri, proj, android.provider.MediaStore.Audio.Media.DATA + " IS NOT NULL",
                null, android.provider.MediaStore.Audio.Media.DATE_ADDED + " DESC")) {
            if (c == null) return list;
            int idCol = c.getColumnIndex(android.provider.MediaStore.Audio.Media._ID);
            int dataCol = c.getColumnIndex(android.provider.MediaStore.Audio.Media.DATA);
            int dispCol = c.getColumnIndex(android.provider.MediaStore.Audio.Media.DISPLAY_NAME);
            int titleCol = c.getColumnIndex(android.provider.MediaStore.Audio.Media.TITLE);
            int artCol = c.getColumnIndex(android.provider.MediaStore.Audio.Media.ARTIST);
            int albCol = c.getColumnIndex(android.provider.MediaStore.Audio.Media.ALBUM);
            int durCol = c.getColumnIndex(android.provider.MediaStore.Audio.Media.DURATION);
            int isMusicCol = c.getColumnIndex(android.provider.MediaStore.Audio.Media.IS_MUSIC);
            int isNotifCol = c.getColumnIndex(android.provider.MediaStore.Audio.Media.IS_NOTIFICATION);
            int isRingCol = c.getColumnIndex(android.provider.MediaStore.Audio.Media.IS_RINGTONE);
            int isAlarmCol = c.getColumnIndex(android.provider.MediaStore.Audio.Media.IS_ALARM);
            while (c.moveToNext()) {
                long aid = idCol >= 0 ? c.getLong(idCol) : -1L;
                String path = dataCol >= 0 ? c.getString(dataCol) : null;
                if (path == null || path.isEmpty()) continue;
                File f = new File(path);
                if (!f.exists() || f.length() <= 0) continue;
                String parent = f.getParent();
                if (parent != null && parent.contains("/.")) continue;
                if (isExcludedPath(parent, excluded)) continue;
                if (isSystemSoundPath(path)) continue;

                String disp = dispCol >= 0 ? c.getString(dispCol) : f.getName();
                if (disp == null || disp.isEmpty()) disp = f.getName();
                String ln = disp.toLowerCase(java.util.Locale.ROOT);
                if (ln.endsWith(".mp4") || ln.endsWith(".m4v") || ln.endsWith(".webm")
                        || ln.endsWith(".mkv") || ln.endsWith(".mov") || ln.endsWith(".ogv")
                        || ln.endsWith(".3gp") || ln.endsWith(".avi")) continue;

                boolean isMusic = isMusicCol < 0 || c.getInt(isMusicCol) != 0;
                boolean isSys = (isNotifCol >= 0 && c.getInt(isNotifCol) != 0)
                        || (isRingCol >= 0 && c.getInt(isRingCol) != 0)
                        || (isAlarmCol >= 0 && c.getInt(isAlarmCol) != 0);
                if (isSys && !isMusic) continue;

                long durMs = durCol >= 0 ? c.getLong(durCol) : 0L;
                if (minDurMs > 0 && durMs > 0 && durMs < minDurMs) continue;

                String mTitle = titleCol >= 0 ? c.getString(titleCol) : "";
                String mArtist = artCol >= 0 ? c.getString(artCol) : "";
                String mAlbum = albCol >= 0 ? c.getString(albCol) : "";
                if (mArtist == null || "<unknown>".equalsIgnoreCase(mArtist.trim())) mArtist = "";
                if (mAlbum == null || "<unknown>".equalsIgnoreCase(mAlbum.trim())) mAlbum = "";
                String displayTitle = (mTitle != null && !mTitle.trim().isEmpty()) ? mTitle.trim() : disp.replaceFirst("\\.[^.]+$", "");

                JSONObject o = new JSONObject();
                o.put("aid", aid);
                o.put("path", path);
                o.put("key", path.toLowerCase(java.util.Locale.ROOT));
                o.put("name", disp);
                o.put("title", displayTitle);
                o.put("artist", mArtist.trim());
                o.put("album", mAlbum.trim());
                o.put("duration", durMs / 1000.0);
                list.add(o);
            }
        } catch (Throwable ignored) {}
        return list;
    }

    private String ensureServedTrack(JSONObject track) {
        String path = track.optString("path", "");
        long aid = track.optLong("aid", -1L);
        String fid = MainActivity.idForLocation(path);
        if (fid != null && MainActivity.resolveServed(fid) != null) return fid;
        Uri u = aid >= 0
                ? android.content.ContentUris.withAppendedId(android.provider.MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, aid)
                : Uri.fromFile(new File(path));
        fid = String.valueOf(MainActivity.nextId.getAndIncrement());
        MainActivity.served.put(fid, u);
        MainActivity.servedLocations.put(fid, path);
        return fid;
    }

    private JSONObject findTrackInLibrary(List<JSONObject> pool, JSONObject args) {
        String key = args.optString("key", "").trim().toLowerCase(java.util.Locale.ROOT);
        if (!key.isEmpty()) {
            for (int i = 0; i < pool.size(); i++) {
                JSONObject t = pool.get(i);
                if (key.equals(t.optString("key", ""))) {
                    try { t.put("index", i); } catch (Throwable ignored) {}
                    return t;
                }
            }
        }
        String query = args.optString("query", "").trim();
        if (!query.isEmpty()) {
            String q = normSearch(query);
            JSONObject partial = null;
            for (int i = 0; i < pool.size(); i++) {
                JSONObject t = pool.get(i);
                String title = normSearch(t.optString("title", ""));
                String name = normSearch(t.optString("name", ""));
                String artist = normSearch(t.optString("artist", ""));
                String album = normSearch(t.optString("album", ""));
                String full = (title + " " + artist + " " + album).trim();
                if (title.equals(q) || name.equals(q) || full.equals(q)) {
                    try { t.put("index", i); } catch (Throwable ignored) {}
                    return t;
                }
                if (partial == null && (title.contains(q) || name.contains(q) || artist.contains(q) || album.contains(q) || full.contains(q))) {
                    try { t.put("index", i); } catch (Throwable ignored) {}
                    partial = t;
                }
            }
            if (partial != null) return partial;
        }
        if (args.has("index") && !args.isNull("index")) {
            int idx = args.optInt("index", -1);
            if (idx >= 0 && idx < pool.size()) {
                JSONObject t = pool.get(idx);
                try { t.put("index", idx); } catch (Throwable ignored) {}
                return t;
            }
        }
        return null;
    }

    private JSONObject readRealMeta(String fid) {
        try {
            if (fid == null || fid.isEmpty()) return null;
            String raw = MainActivity.extractMetadataJsonStatic(appCtx, fid, false);
            if (raw != null && !raw.isEmpty()) return new JSONObject(raw);
        } catch (Throwable ignored) {}
        return null;
    }

    private JSONObject tryHandleBackgroundToolNatively(String tool, JSONObject args) {
        try {
            switch (tool) {
                case "get_lyrics": {
                    List<JSONObject> pool = queryDeviceTracks();
                    JSONObject found = findTrackInLibrary(pool, args);
                    if (found == null) {
                        JSONObject snap = mcpNativeSnapshot(null, null);
                        String curLoc = snap.optString("curLoc", "").toLowerCase(java.util.Locale.ROOT);
                        if (!curLoc.isEmpty()) {
                            for (int i = 0; i < pool.size(); i++) {
                                if (curLoc.equals(pool.get(i).optString("key", ""))) {
                                    found = pool.get(i);
                                    found.put("index", i);
                                    break;
                                }
                            }
                        }
                    }
                    if (found == null) {
                        return new JSONObject().put("ok", false).put("error", "Track not found");
                    }
                    String path = found.optString("path", "");
                    String fid = ensureServedTrack(found);
                    String rawLyrics = "";
                    if (!path.isEmpty()) {
                        String lrcPath = path.replaceFirst("\\.[^.]+$", ".lrc");
                        File lrcFile = new File(lrcPath);
                        if (lrcFile.exists() && lrcFile.isFile() && lrcFile.length() > 0 && lrcFile.length() <= 512 * 1024) {
                            try (java.io.InputStream is = new java.io.FileInputStream(lrcFile)) {
                                ByteArrayOutputStream bo = new ByteArrayOutputStream();
                                byte[] buf = new byte[4096];
                                int n;
                                while ((n = is.read(buf)) >= 0) bo.write(buf, 0, n);
                                rawLyrics = new String(bo.toByteArray(), StandardCharsets.UTF_8);
                            } catch (Throwable ignored) {}
                        }
                    }
                    JSONObject realMeta = readRealMeta(fid);
                    if (rawLyrics.trim().isEmpty() && realMeta != null) {
                        rawLyrics = realMeta.optString("lyrics", "");
                    }
                    String title = found.optString("title", found.optString("name", ""));
                    String artist = found.optString("artist", "");
                    String album = found.optString("album", "");
                    if (realMeta != null) {
                        if (!realMeta.optString("title", "").trim().isEmpty()) title = realMeta.optString("title").trim();
                        if (!realMeta.optString("artist", "").trim().isEmpty()) artist = realMeta.optString("artist").trim();
                        if (!realMeta.optString("album", "").trim().isEmpty()) album = realMeta.optString("album").trim();
                    }
                    boolean includeTs = args.optBoolean("includeTimestamps", true);
                    java.util.regex.Pattern lrcPat = java.util.regex.Pattern.compile("^\\[(\\d{1,2}):(\\d{2}(?:\\.\\d{1,3})?)\\](.*)$");
                    List<JSONObject> parsed = new ArrayList<>();
                    boolean hasTs = false;
                    if (rawLyrics != null && !rawLyrics.trim().isEmpty()) {
                        String[] rawArr = rawLyrics.split("\\r?\\n");
                        for (String rl : rawArr) {
                            java.util.regex.Matcher m = lrcPat.matcher(rl);
                            if (m.matches()) {
                                hasTs = true;
                                double tSec = Integer.parseInt(m.group(1)) * 60.0 + Double.parseDouble(m.group(2));
                                JSONObject lo = new JSONObject();
                                lo.put("time", Math.round(tSec * 100.0) / 100.0);
                                lo.put("text", m.group(3).trim());
                                parsed.add(lo);
                            } else if (!rl.trim().isEmpty()) {
                                JSONObject lo = new JSONObject();
                                lo.put("time", -1);
                                lo.put("text", rl.trim());
                                parsed.add(lo);
                            }
                        }
                    }
                    List<JSONObject> finalLines = new ArrayList<>();
                    for (JSONObject lo : parsed) {
                        if (hasTs && lo.optDouble("time", -1) < 0) continue;
                        finalLines.add(lo);
                    }
                    StringBuilder sb = new StringBuilder();
                    JSONArray linesArr = new JSONArray();
                    for (int i = 0; i < finalLines.size(); i++) {
                        JSONObject lo = finalLines.get(i);
                        double ts = lo.optDouble("time", -1);
                        String txt = lo.optString("text", "");
                        if (sb.length() > 0) sb.append('\n');
                        if (hasTs && includeTs && ts >= 0) {
                            int mm = (int) (ts / 60.0);
                            double ss = ts - mm * 60.0;
                            sb.append(String.format(java.util.Locale.ROOT, "[%02d:%05.2f] %s", mm, ss, txt));
                        } else {
                            sb.append(txt);
                        }
                        if (i < 300) {
                            JSONObject outLine = new JSONObject();
                            if (hasTs && includeTs) outLine.put("time", ts);
                            outLine.put("text", txt);
                            linesArr.put(outLine);
                        }
                    }
                    JSONObject trk = new JSONObject();
                    trk.put("index", found.optInt("index", 0));
                    trk.put("key", found.optString("key", ""));
                    trk.put("title", title);
                    trk.put("artist", artist);
                    trk.put("album", album);
                    return new JSONObject()
                            .put("ok", true)
                            .put("track", trk)
                            .put("hasLyrics", !finalLines.isEmpty())
                            .put("synced", hasTs && !finalLines.isEmpty())
                            .put("lineCount", finalLines.size())
                            .put("lyrics", sb.toString())
                            .put("lines", linesArr);
                }
                case "get_library_tracks": {
                    List<JSONObject> pool = queryDeviceTracks();
                    String q = normSearch(args.optString("query", ""));
                    String qArtist = normSearch(args.optString("artist", ""));
                    String qAlbum = normSearch(args.optString("album", ""));
                    List<JSONObject> matched = new ArrayList<>();
                    for (int i = 0; i < pool.size(); i++) {
                        JSONObject t = pool.get(i);
                        String title = normSearch(t.optString("title", ""));
                        String name = normSearch(t.optString("name", ""));
                        String artist = normSearch(t.optString("artist", ""));
                        String album = normSearch(t.optString("album", ""));
                        if (!q.isEmpty() && !title.contains(q) && !name.contains(q) && !artist.contains(q) && !album.contains(q)) continue;
                        if (!qArtist.isEmpty() && !artist.contains(qArtist)) continue;
                        if (!qAlbum.isEmpty() && !album.contains(qAlbum)) continue;
                        JSONObject item = new JSONObject();
                        item.put("index", i);
                        item.put("key", t.optString("key", ""));
                        item.put("title", t.optString("title", ""));
                        item.put("artist", t.optString("artist", ""));
                        item.put("album", t.optString("album", ""));
                        item.put("duration", t.optDouble("duration", 0));
                        matched.add(item);
                    }
                    int offset = Math.max(0, args.optInt("offset", 0));
                    int limit = Math.max(1, Math.min(150, args.optInt("limit", 50)));
                    JSONArray arr = new JSONArray();
                    for (int i = offset; i < Math.min(matched.size(), offset + limit); i++) {
                        arr.put(matched.get(i));
                    }
                    JSONObject out = new JSONObject();
                    out.put("ok", true);
                    out.put("total", matched.size());
                    out.put("offset", offset);
                    out.put("limit", limit);
                    out.put("tracks", arr);
                    return out;
                }
                case "set_playback_modes": {
                    Boolean nextShuffle = null;
                    Integer nextRepeat = null;
                    JSONObject webSync = new JSONObject();
                    if (args.has("shuffle") && !args.isNull("shuffle")) {
                        final boolean sh = args.optBoolean("shuffle", false);
                        nextShuffle = sh;
                        webSync.put("shuffle", sh);
                        NativeAudio.post(() -> NativeAudio.setShuffleEnabled(sh));
                    }
                    if (args.has("repeat") && !args.isNull("repeat")) {
                        Object repObj = args.opt("repeat");
                        int mode = 0;
                        if (repObj instanceof Number) {
                            mode = ((Number) repObj).intValue();
                        } else {
                            String rs = String.valueOf(repObj).trim().toLowerCase(java.util.Locale.ROOT);
                            if ("one".equals(rs) || "2".equals(rs)) mode = 2;
                            else if ("all".equals(rs) || "1".equals(rs)) mode = 1;
                        }
                        mode = Math.max(0, Math.min(2, mode));
                        nextRepeat = mode;
                        webSync.put("repeat", mode);
                        NativeAudio.setRepeat(mode);
                    }
                    if (args.optBoolean("cancelSleep", false)) {
                        webSync.put("cancelSleep", true);
                        NativeAudio.post(() -> NativeAudio.setSleep(0L, 0));
                    } else if (args.optInt("sleepMinutes", 0) > 0) {
                        final int mins = args.optInt("sleepMinutes", 0);
                        final long endAt = System.currentTimeMillis() + mins * 60000L;
                        webSync.put("sleepMinutes", mins);
                        NativeAudio.post(() -> NativeAudio.setSleep(endAt, 0));
                    } else if (args.optInt("sleepTracks", 0) > 0) {
                        final int tr = args.optInt("sleepTracks", 0);
                        webSync.put("sleepTracks", tr);
                        NativeAudio.post(() -> NativeAudio.setSleep(0L, tr));
                    }
                    MainActivity act = MainActivity.instance;
                    if (act != null && !act.isFinishing() && !act.isDestroyed() && webSync.length() > 0) {
                        act.evalAck("window.__onNativeMcpModesSync&&window.__onNativeMcpModesSync(" + webSync.toString() + ")");
                    }
                    JSONObject nativeSnap = mcpNativeSnapshot(nextShuffle, nextRepeat);
                    JSONObject state = new JSONObject();
                    state.put("native", nativeSnap);
                    return new JSONObject().put("ok", true).put("state", state);
                }
                case "get_queue": {
                    String qRaw = NativeAudio.active() ? NativeAudio.queueStateJson() : NativeAudio.persistedQueueJson(appCtx);
                    JSONObject q = new JSONObject(qRaw == null || qRaw.isEmpty() ? "{}" : qRaw);
                    JSONArray ids = q.optJSONArray("ids");
                    JSONArray locs = q.optJSONArray("locations");
                    int total = ids == null ? 0 : ids.length();
                    int offset = Math.max(0, args.optInt("offset", 0));
                    int limit = Math.max(1, Math.min(150, args.optInt("limit", 50)));
                    String curId = q.optString("curId", "");
                    int curIdx = -1;
                    JSONArray items = new JSONArray();
                    if (ids != null) {
                        for (int i = 0; i < total; i++) {
                            if (!curId.isEmpty() && curId.equals(ids.optString(i, ""))) curIdx = i;
                        }
                        for (int i = offset; i < Math.min(total, offset + limit); i++) {
                            String loc = locs == null ? "" : locs.optString(i, "");
                            String nm = loc.isEmpty() ? "" : new File(loc).getName().replaceFirst("\\.[^.]+$", "");
                            JSONObject it = new JSONObject();
                            it.put("index", i);
                            it.put("nativeId", ids.optString(i, ""));
                            it.put("key", loc.toLowerCase(java.util.Locale.ROOT));
                            it.put("title", nm);
                            items.put(it);
                        }
                    }
                    JSONObject out = new JSONObject();
                    out.put("ok", true);
                    out.put("total", total);
                    out.put("currentIndex", curIdx);
                    out.put("shuffle", q.optBoolean("shuffle", false));
                    out.put("repeat", repeatModeStr(q.optInt("repeat", 0)));
                    out.put("offset", offset);
                    out.put("limit", limit);
                    out.put("items", items);
                    return out;
                }
                case "play_queue_item": {
                    if (!NativeAudio.active()) return null;
                    JSONObject q = new JSONObject(NativeAudio.queueStateJson());
                    JSONArray ids = q.optJSONArray("ids");
                    JSONArray locs = q.optJSONArray("locations");
                    int total = ids == null ? 0 : ids.length();
                    if (total == 0) return new JSONObject().put("ok", false).put("error", "Queue is empty");
                    int targetIdx = -1;
                    if (args.has("index") && !args.isNull("index")) {
                        targetIdx = args.optInt("index", -1);
                    } else if (!args.optString("key", "").isEmpty() && locs != null) {
                        String k = args.optString("key", "").toLowerCase(java.util.Locale.ROOT);
                        for (int i = 0; i < total; i++) {
                            if (k.equals(locs.optString(i, "").toLowerCase(java.util.Locale.ROOT))) { targetIdx = i; break; }
                        }
                    } else if (!args.optString("query", "").isEmpty() && locs != null) {
                        String nq = normSearch(args.optString("query", ""));
                        for (int i = 0; i < total; i++) {
                            String nm = normSearch(new File(locs.optString(i, "")).getName());
                            if (nm.contains(nq)) { targetIdx = i; break; }
                        }
                    }
                    if (targetIdx < 0 || targetIdx >= total || !NativeAudio.playQueueIndex(appCtx, targetIdx)) {
                        return new JSONObject().put("ok", false).put("error", "Track not found in current queue");
                    }
                    String qFid = ids != null ? ids.optString(targetIdx, "") : "";
                    String qLoc = locs != null ? locs.optString(targetIdx, "") : "";
                    String resolvedFid = MainActivity.reconcileId(qFid, qLoc);
                    if (resolvedFid != null && !resolvedFid.isEmpty()) qFid = resolvedFid;
                    JSONObject realMeta = readRealMeta(qFid);
                    JSONObject nativeSnap = mcpNativeSnapshot(null, null);
                    if (!qFid.isEmpty() && !qFid.equals(nativeSnap.optString("id", ""))) {
                        nativeSnap.put("id", qFid);
                        if (!qLoc.isEmpty()) nativeSnap.put("curLoc", qLoc);
                        nativeSnap.put("loaded", true);
                        nativeSnap.put("pwr", true);
                    }
                    if (realMeta != null) {
                        if (!realMeta.optString("title", "").isEmpty()) nativeSnap.put("title", realMeta.optString("title"));
                        if (!realMeta.optString("artist", "").isEmpty()) nativeSnap.put("artist", realMeta.optString("artist"));
                    }
                    JSONObject state = new JSONObject();
                    state.put("native", nativeSnap);
                    return new JSONObject().put("ok", true).put("source", "queue").put("index", targetIdx).put("state", state);
                }
                case "play_track": {
                    if (args.optBoolean("liked", false)
                            || !args.optString("playlistId", "").isEmpty()
                            || !args.optString("playlistName", "").isEmpty()) {
                        return null;
                    }
                    if (args.has("shuffle") && !args.isNull("shuffle")) {
                        final boolean sh = args.optBoolean("shuffle", false);
                        NativeAudio.post(() -> NativeAudio.setShuffleEnabled(sh));
                    }
                    if ((args.has("queueIndex") || args.optBoolean("inQueue", false)) && NativeAudio.active()) {
                        int qi = args.has("queueIndex") ? args.optInt("queueIndex", -1) : args.optInt("index", -1);
                        if (qi >= 0 && NativeAudio.playQueueIndex(appCtx, qi)) {
                            JSONObject state = new JSONObject();
                            state.put("native", mcpNativeSnapshot(null, null));
                            return new JSONObject().put("ok", true).put("source", "queue").put("index", qi).put("state", state);
                        }
                        return null;
                    }
                    List<JSONObject> pool = queryDeviceTracks();
                    JSONObject found = findTrackInLibrary(pool, args);
                    if (found == null) {
                        return new JSONObject().put("ok", false).put("error", "Track not found in library");
                    }
                    String fid = ensureServedTrack(found);
                    String title = found.optString("title", found.optString("name", ""));
                    String artist = found.optString("artist", "");
                    String album = found.optString("album", "");
                    String path = found.optString("path", "");
                    JSONObject realMeta = readRealMeta(fid);
                    if (realMeta != null) {
                        String rt = realMeta.optString("title", "").trim();
                        String ra = realMeta.optString("artist", "").trim();
                        String ral = realMeta.optString("album", "").trim();
                        if (!rt.isEmpty()) title = rt;
                        if (!ra.isEmpty()) artist = ra;
                        if (!ral.isEmpty()) album = ral;
                    }

                    boolean reusedQueue = false;
                    if (NativeAudio.active()) {
                        try {
                            JSONObject q = new JSONObject(NativeAudio.queueStateJson());
                            JSONArray locs = q.optJSONArray("locations");
                            if (locs != null) {
                                for (int i = 0; i < locs.length(); i++) {
                                    if (path.equalsIgnoreCase(locs.optString(i, ""))) {
                                        reusedQueue = true;
                                        break;
                                    }
                                }
                            }
                        } catch (Throwable ignored) {}
                    }
                    if (!reusedQueue) {
                        JSONObject qObj = new JSONObject();
                        qObj.put("ids", new JSONArray().put(fid));
                        qObj.put("titles", new JSONArray().put(title));
                        qObj.put("artists", new JSONArray().put(artist));
                        qObj.put("locations", new JSONArray().put(path));
                        qObj.put("shuffle", false);
                        qObj.put("repeat", NativeAudio.getRepeat());
                        NativeAudio.setQueue(qObj.toString());
                    }
                    NativeAudio.load(appCtx, fid, title, artist, 0L, true, 1f, 1f);

                    JSONObject trackOut = new JSONObject();
                    trackOut.put("index", found.optInt("index", 0));
                    trackOut.put("key", found.optString("key", ""));
                    trackOut.put("title", title);
                    trackOut.put("artist", artist);
                    trackOut.put("album", album);
                    trackOut.put("duration", found.optDouble("duration", 0));
                    trackOut.put("nativeId", fid);

                    JSONObject nativeSnap = mcpNativeSnapshot(null, null);
                    if (!fid.equals(nativeSnap.optString("id", ""))) {
                        nativeSnap.put("id", fid);
                        nativeSnap.put("curLoc", path);
                        nativeSnap.put("title", title);
                        nativeSnap.put("artist", artist);
                        nativeSnap.put("loaded", true);
                        nativeSnap.put("pwr", true);
                    }
                    JSONObject state = new JSONObject();
                    state.put("native", nativeSnap);
                    return new JSONObject()
                            .put("ok", true)
                            .put("source", reusedQueue ? "queue" : "library")
                            .put("track", trackOut)
                            .put("state", state);
                }
                default:
                    return null;
            }
        } catch (Throwable e) {
            return null;
        }
    }

    void postUiResult(String cmdId, String resultJson) {
        if (cmdId == null || cmdId.isEmpty()) return;
        if (pendingUiCmds.remove(cmdId) == null) return; // đã trả kết quả rồi (tránh gửi trùng)
        try {
            JSONObject data = new JSONObject(resultJson == null ? "{}" : resultJson);
            boolean ok = data.optBoolean("ok", true);
            sendCommandResult(cmdId, ok, data, ok ? null : data.optString("error", "UI command failed"));
        } catch (Throwable e) {
            sendCommandResult(cmdId, false, null, String.valueOf(e.getMessage()));
        }
    }

    private void sendCommandResult(String cmdId, boolean ok, JSONObject data, String error) {
        try {
            JSONObject payload = new JSONObject();
            payload.put("type", "res");
            payload.put("id", cmdId);
            payload.put("ok", ok);
            if (data != null) payload.put("data", data);
            if (error != null) payload.put("error", error);
            sendWsFrame(0x1, payload.toString().getBytes(StandardCharsets.UTF_8));
        } catch (Throwable ignored) {}
    }

    private void sendWsFrame(int opcode, byte[] payload) throws Exception {
        OutputStream out = activeOut;
        if (out == null) return;
        byte[] mask = new byte[4];
        RNG.nextBytes(mask);
        ByteArrayOutputStream bo = new ByteArrayOutputStream();
        bo.write(0x80 | (opcode & 0x0F));
        int len = payload == null ? 0 : payload.length;
        if (len <= 125) {
            bo.write(0x80 | len);
        } else if (len <= 65535) {
            bo.write(0x80 | 126);
            bo.write((len >> 8) & 0xFF);
            bo.write(len & 0xFF);
        } else {
            bo.write(0x80 | 127);
            for (int i = 7; i >= 0; i--) bo.write((int) ((len >> (8 * i)) & 0xFF));
        }
        bo.write(mask);
        if (payload != null) {
            for (int i = 0; i < len; i++) bo.write(payload[i] ^ mask[i % 4]);
        }
        synchronized (writeLock) {
            if (activeOut != null) {
                activeOut.write(bo.toByteArray());
                activeOut.flush();
            }
        }
    }

    private static String readHttpLine(InputStream in) throws Exception {
        ByteArrayOutputStream bo = new ByteArrayOutputStream();
        int prev = -1;
        while (true) {
            int b = in.read();
            if (b < 0) return bo.size() == 0 ? null : bo.toString("UTF-8");
            if (b == '\n' && prev == '\r') {
                byte[] arr = bo.toByteArray();
                return new String(arr, 0, Math.max(0, arr.length - 1), StandardCharsets.UTF_8);
            }
            bo.write(b);
            prev = b;
        }
    }

    void destroyHeadlessWebView() {
        UI.post(() -> {
            UI.removeCallbacks(headlessIdleRunnable);
            headlessReady = false;
            pendingHeadlessCmds.clear();
            if (headlessWeb != null) {
                try { headlessWeb.loadUrl("about:blank"); } catch (Throwable ignored) {}
                try { headlessWeb.destroy(); } catch (Throwable ignored) {}
                headlessWeb = null;
            }
        });
    }

    private void ensureHeadlessAndDispatch(final String cmdId, final String tool, final String argsJson) {
        ensureHeadlessAndDispatch(cmdId, tool, argsJson, false);
    }

    private void ensureHeadlessAndDispatch(final String cmdId, final String tool, final String argsJson, final boolean force) {
        MainActivity act = MainActivity.instance;
        if (!force && act != null && !act.isFinishing() && !act.isDestroyed()) {
            act.dispatchGeminiMcpUi(cmdId, tool, argsJson);
            return;
        }
        if (headlessWeb == null) {
            try {
                headlessReady = false;
                headlessWeb = new WebView(appCtx);
                WebSettings ws = headlessWeb.getSettings();
                ws.setJavaScriptEnabled(true);
                ws.setDomStorageEnabled(true);
                ws.setDatabaseEnabled(true);
                ws.setAllowFileAccess(true);
                ws.setAllowContentAccess(true);
                ws.setMediaPlaybackRequiresUserGesture(false);
                ws.setCacheMode(WebSettings.LOAD_DEFAULT);
                ws.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
                ws.setUserAgentString(ws.getUserAgentString() + " MediaPlayerApp/1.0");
                try { headlessWeb.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false); } catch (Throwable ignored) {}
                headlessWeb.addJavascriptInterface(new HeadlessBridge(), "AndroidBridge");
                headlessWeb.setWebViewClient(new WebViewClient() {
                    @Override
                    public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                        Uri u = request != null ? request.getUrl() : null;
                        if (u != null && MainActivity.ASSET_HOST.equals(u.getHost()) && u.getPath() != null) {
                            String p = u.getPath();
                            if (p.startsWith("/meta/")) {
                                String fid = MainActivity.reconcileId(p.substring(6), u.getQueryParameter("loc"));
                                String json = fid == null ? null : MainActivity.extractMetadataJsonStatic(appCtx, fid, true);
                                if (json != null && !json.isEmpty()) {
                                    byte[] data = json.getBytes(StandardCharsets.UTF_8);
                                    return new WebResourceResponse("application/json", "utf-8", new java.io.ByteArrayInputStream(data));
                                }
                            }
                        }
                        return super.shouldInterceptRequest(view, request);
                    }

                    @Override
                    public void onPageFinished(WebView view, String url) {
                        if (url != null && url.startsWith("https://tuanphong3108.github.io/")) {
                            headlessReady = true;
                            List<String[]> copy = new ArrayList<>(pendingHeadlessCmds);
                            pendingHeadlessCmds.clear();
                            for (String[] item : copy) {
                                if (item != null && item.length >= 3) {
                                    dispatchHeadlessAttempt(item[0], item[1], item[2], 0);
                                }
                            }
                        }
                    }
                });
                headlessWeb.loadUrl(MainActivity.APP_URL);
            } catch (Throwable e) {
                postUiResult(cmdId, "{\"ok\":false,\"error\":" + JSONObject.quote("Headless WebView init failed: " + e.getMessage()) + "}");
                return;
            }
        }
        try {
            headlessWeb.onResume();
            headlessWeb.resumeTimers();
        } catch (Throwable ignored) {}
        UI.removeCallbacks(headlessIdleRunnable);
        UI.postDelayed(headlessIdleRunnable, HEADLESS_IDLE_MS);
        if (!headlessReady) {
            pendingHeadlessCmds.add(new String[]{cmdId, tool, argsJson});
            // Không để Gemini chờ vô hạn nếu trang nền không tải được
            UI.postDelayed(() -> {
                for (int i = pendingHeadlessCmds.size() - 1; i >= 0; i--) {
                    String[] it = pendingHeadlessCmds.get(i);
                    if (it != null && cmdId.equals(it[0])) {
                        pendingHeadlessCmds.remove(i);
                        postUiResult(cmdId, "{\"ok\":false,\"error\":\"WebView nền chưa tải xong sau 25 giây (có thể máy đang thiếu RAM hoặc chưa có mạng lần đầu). Hãy thử lại hoặc mở app.\"}");
                        destroyHeadlessWebView();   // lần sau dựng lại từ đầu
                        return;
                    }
                }
            }, HEADLESS_READY_TIMEOUT_MS);
            return;
        }
        dispatchHeadlessAttempt(cmdId, tool, argsJson, 0);
    }

    private void dispatchHeadlessAttempt(final String cmdId, final String tool, final String argsJson, final int attempt) {
        if (headlessWeb == null) {
            postUiResult(cmdId, "{\"ok\":false,\"error\":\"Headless WebView destroyed\"}");
            return;
        }
        try {
            headlessWeb.evaluateJavascript("!!(window.__geminiMcpUi&&window.__geminiMcpUi.exec)", val -> {
                if ("true".equals(val)) {
                    String js = "window.__geminiMcpUi.exec("
                            + JSONObject.quote(cmdId) + ","
                            + JSONObject.quote(tool) + ","
                            + JSONObject.quote(argsJson)
                            + ");";
                    headlessWeb.evaluateJavascript(js, null);
                } else if (attempt < 15) {
                    UI.postDelayed(() -> dispatchHeadlessAttempt(cmdId, tool, argsJson, attempt + 1), 200);
                } else {
                    postUiResult(cmdId, "{\"ok\":false,\"error\":\"Headless UI bridge unavailable\"}");
                }
            });
        } catch (Throwable e) {
            postUiResult(cmdId, "{\"ok\":false,\"error\":" + JSONObject.quote(String.valueOf(e.getMessage())) + "}");
        }
    }

    private void callHeadlessJs(final String js) {
        UI.post(() -> {
            if (headlessWeb != null) {
                try { headlessWeb.evaluateJavascript(js, null); } catch (Throwable ignored) {}
            }
        });
    }

    private final class HeadlessBridge {
        @JavascriptInterface public boolean nativeAudioAvailable() { return true; }
        @JavascriptInterface public String nativeAudioState() { return NativeAudio.stateJson(); }
        @JavascriptInterface public String nativeAudioQueueState() { return NativeAudio.queueStateJson(); }
        @JavascriptInterface public String nativeAudioSavedState() { return NativeAudio.persistedSessionJson(appCtx); }
        @JavascriptInterface public String nativeAudioSavedQueue() { return NativeAudio.persistedQueueJson(appCtx); }
        @JavascriptInterface public int nativeAudioSessionId() { return NativeAudio.sessionId(); }
        @JavascriptInterface public void consumeSleepEndedNotice() { NativeAudio.consumeSleepEndedNotice(); }
        @JavascriptInterface public void nativeAudioLoad(final String id, final String title, final String artist, final long startMs, final boolean play, final float vol, final float rate) {
            NativeAudio.lastAck = android.os.SystemClock.elapsedRealtime();
            NativeAudio.post(() -> NativeAudio.load(appCtx, id, title, artist, startMs, play, vol, rate));
        }
        @JavascriptInterface public void nativeAudioPlay() { NativeAudio.post(NativeAudio::play); }
        @JavascriptInterface public void nativeAudioPause() { NativeAudio.post(NativeAudio::pause); }
        @JavascriptInterface public void nativeAudioSeek(final long ms) { NativeAudio.post(() -> NativeAudio.seek(ms)); }
        @JavascriptInterface public void nativeAudioVolume(final float v) { NativeAudio.post(() -> NativeAudio.setVolume(v)); }
        @JavascriptInterface public void nativeAudioRate(final float r) { NativeAudio.post(() -> NativeAudio.setRate(r)); }
        @JavascriptInterface public void nativeAudioStop() { NativeAudio.post(NativeAudio::stop); }
        @JavascriptInterface public void nativeAudioSetSleep(final long endAtMs, final int tracks) { NativeAudio.post(() -> NativeAudio.setSleep(endAtMs, tracks)); }
        @JavascriptInterface public void nativeAudioMixer(String json) { NativeAudio.setMixer(json); }
        @JavascriptInterface public void nativeAudioViz(boolean on) { NativeAudio.setViz(on); }
        @JavascriptInterface public String nativeAudioFft() { return NativeAudio.fftBase64(); }
        @JavascriptInterface public void nativeAudioSetQueue(String json) { NativeAudio.setQueue(json); }
        @JavascriptInterface public void nativeAudioSetRepeat(final int mode) { NativeAudio.setRepeat(mode); }
        @JavascriptInterface public void nativeAudioSetShuffle(final boolean enabled) { NativeAudio.post(() -> NativeAudio.setShuffleEnabled(enabled)); }
        @JavascriptInterface public boolean nativeAudioGetShuffle() { return NativeAudio.isShuffleEnabled(); }

        @JavascriptInterface
        public String readTrackMetadataJson(String nativeId) {
            return MainActivity.extractMetadataJsonStatic(appCtx, nativeId, true);
        }

        @JavascriptInterface
        public String readTrackMetadataJsonLoc(String nativeId, String loc) {
            String fid = MainActivity.reconcileId(nativeId, loc);
            return fid == null ? "" : MainActivity.extractMetadataJsonStatic(appCtx, fid, true);
        }

        @JavascriptInterface
        public void scanAllDeviceAudio(boolean clearExisting) {
            final int gen = MainActivity.scanGen.incrementAndGet();
            IO_EXEC.execute(() -> {
                try {
                    android.net.Uri audioUri = android.provider.MediaStore.Audio.Media.EXTERNAL_CONTENT_URI;
                    String[] proj = new String[]{
                            android.provider.MediaStore.Audio.Media._ID,
                            android.provider.MediaStore.Audio.Media.DATA,
                            android.provider.MediaStore.Audio.Media.DISPLAY_NAME,
                            android.provider.MediaStore.Audio.Media.TITLE,
                            android.provider.MediaStore.Audio.Media.ARTIST,
                            android.provider.MediaStore.Audio.Media.ALBUM,
                            android.provider.MediaStore.Audio.Media.DURATION,
                            android.provider.MediaStore.Audio.Media.SIZE,
                            android.provider.MediaStore.Audio.Media.DATE_MODIFIED,
                            android.provider.MediaStore.Audio.Media.MIME_TYPE
                    };
                    JSONArray batch = new JSONArray();
                    try (Cursor c = appCtx.getContentResolver().query(audioUri, proj, null, null, null)) {
                        if (c != null) {
                            int idCol = c.getColumnIndex(android.provider.MediaStore.Audio.Media._ID);
                            int dataCol = c.getColumnIndex(android.provider.MediaStore.Audio.Media.DATA);
                            int dispCol = c.getColumnIndex(android.provider.MediaStore.Audio.Media.DISPLAY_NAME);
                            int titleCol = c.getColumnIndex(android.provider.MediaStore.Audio.Media.TITLE);
                            int artCol = c.getColumnIndex(android.provider.MediaStore.Audio.Media.ARTIST);
                            int albCol = c.getColumnIndex(android.provider.MediaStore.Audio.Media.ALBUM);
                            int durCol = c.getColumnIndex(android.provider.MediaStore.Audio.Media.DURATION);
                            int sizeCol = c.getColumnIndex(android.provider.MediaStore.Audio.Media.SIZE);
                            int modCol = c.getColumnIndex(android.provider.MediaStore.Audio.Media.DATE_MODIFIED);
                            int mimeCol = c.getColumnIndex(android.provider.MediaStore.Audio.Media.MIME_TYPE);
                            while (c.moveToNext()) {
                                if (MainActivity.scanGen.get() != gen) return;
                                long aid = idCol >= 0 ? c.getLong(idCol) : -1L;
                                String path = dataCol >= 0 ? c.getString(dataCol) : null;
                                if (path == null || path.isEmpty()) continue;
                                Uri u = android.content.ContentUris.withAppendedId(audioUri, aid);
                                String fid = MainActivity.idForLocation(path);
                                if (fid == null) {
                                    fid = String.valueOf(MainActivity.nextId.getAndIncrement());
                                    MainActivity.served.put(fid, u);
                                    MainActivity.servedLocations.put(fid, path);
                                }
                                String disp = dispCol >= 0 ? c.getString(dispCol) : new File(path).getName();
                                JSONObject o = new JSONObject();
                                o.put("id", fid);
                                o.put("location", path);
                                o.put("uri", u.toString());
                                o.put("url", "https://" + MainActivity.ASSET_HOST + "/f/" + fid);
                                o.put("artUrl", "https://" + MainActivity.ASSET_HOST + "/art/" + fid);
                                o.put("name", disp != null ? disp : "");
                                if (titleCol >= 0 && c.getString(titleCol) != null) o.put("title", c.getString(titleCol));
                                if (artCol >= 0 && c.getString(artCol) != null) o.put("artist", c.getString(artCol));
                                if (albCol >= 0 && c.getString(albCol) != null) o.put("album", c.getString(albCol));
                                if (durCol >= 0) o.put("duration", c.getLong(durCol) / 1000.0);
                                if (sizeCol >= 0) o.put("size", c.getLong(sizeCol));
                                if (modCol >= 0) o.put("modified", c.getLong(modCol) * 1000L);
                                if (mimeCol >= 0 && c.getString(mimeCol) != null) o.put("type", c.getString(mimeCol));
                                o.put("fromLibrary", true);
                                batch.put(o);
                            }
                        }
                    }
                    if (batch.length() > 0) {
                        callHeadlessJs("window.__onAndroidLibraryBatch&&window.__onAndroidLibraryBatch(" + JSONObject.quote(batch.toString()) + "," + clearExisting + ")");
                    }
                    callHeadlessJs("window.__onAndroidLibraryScanDone&&window.__onAndroidLibraryScanDone(" + batch.length() + ",false)");
                } catch (Throwable t) {
                    callHeadlessJs("window.__onAndroidLibraryScanDone&&window.__onAndroidLibraryScanDone(0,false)");
                }
            });
        }

        @JavascriptInterface public String peekNativeListeningLog(int maxCount) { return ListeningLogStore.peekJson(appCtx, maxCount); }
        @JavascriptInterface public void ackNativeListeningLog(int count) { ListeningLogStore.acknowledge(appCtx, count); }
        @JavascriptInterface public String readNativeListeningHistory() { return ListeningLogStore.readHistoryMepl(appCtx); }
        @JavascriptInterface public boolean writeNativeListeningHistory(String content, boolean sync) { return ListeningLogStore.writeHistoryMepl(appCtx, content, sync); }
        @JavascriptInterface public void setMediaState(String state, String title, String artist, long posMs, long durMs, float speed, long bufMs) {
            Intent i = new Intent(appCtx, MediaService.class);
            i.setAction(MediaService.ACTION_UPDATE);
            i.putExtra("state", state == null ? "none" : state);
            i.putExtra("title", title);
            i.putExtra("artist", artist);
            i.putExtra("pos", posMs);
            i.putExtra("dur", durMs);
            i.putExtra("speed", speed);
            i.putExtra("buf", bufMs);
            i.putExtra("stamp", android.os.SystemClock.elapsedRealtime());
            try { appCtx.startService(i); } catch (Throwable ignored) {}
        }
        @JavascriptInterface public void setState(boolean playing, String title, String artist, long posMs, long durMs) {
            setMediaState(playing ? "playing" : "paused", title, artist, posMs, durMs, playing ? 1f : 0f, 0L);
        }
        @JavascriptInterface public void setAppLanguage(String lang) {
            if (lang != null) appCtx.getSharedPreferences("app", Context.MODE_PRIVATE).edit().putString("lang", lang.trim().toLowerCase()).apply();
        }
        @JavascriptInterface public void setLanguage(String lang) {
            if (lang != null) {
                String norm = lang.trim().toLowerCase().startsWith("en") ? "en" : "vi";
                appCtx.getSharedPreferences("app", Context.MODE_PRIVATE).edit().putString("lang", norm).apply();
            }
        }
        @JavascriptInterface public String getSystemLanguage() {
            String l = java.util.Locale.getDefault().getLanguage();
            return (l != null && l.startsWith("en")) ? "en" : "vi";
        }
        @JavascriptInterface public boolean isSystemDarkMode() {
            int mode = appCtx.getResources().getConfiguration().uiMode & android.content.res.Configuration.UI_MODE_NIGHT_MASK;
            return mode == android.content.res.Configuration.UI_MODE_NIGHT_YES;
        }
        @JavascriptInterface public boolean isSystemReduceMotion() { return false; }
        @JavascriptInterface public String getNavBarMode() { return "gesture"; }
        @JavascriptInterface public boolean isGestureNavigation() { return true; }
        @JavascriptInterface public int getNavBarBottomDp() { return 0; }
        @JavascriptInterface public void setUiFlags(boolean oldInfo) {
            appCtx.getSharedPreferences("app", Context.MODE_PRIVATE).edit().putBoolean("old_info", oldInfo).apply();
        }
        @JavascriptInterface public void setArtCacheLimit(int mb) {
            appCtx.getSharedPreferences("app", Context.MODE_PRIVATE).edit().putInt("art_cache_mb", Math.max(50, Math.min(1000, mb))).apply();
        }
        @JavascriptInterface public void pongReady() {}
        @JavascriptInterface public String geminiMcpGetConfig() { return ensureCredentials(appCtx).toString(); }
        @JavascriptInterface public String geminiMcpGetStatus() { return getStatus(); }
        @JavascriptInterface public void geminiMcpPostResult(String cmdId, String resultJson) { postUiResult(cmdId, resultJson); }
    }

    private static void readFully(InputStream in, byte[] buf) throws Exception {
        int off = 0;
        while (off < buf.length) {
            int r = in.read(buf, off, buf.length - off);
            if (r < 0) throw new EOFException();
            off += r;
        }
    }
}
