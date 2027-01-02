package com.tuanphong.mediaplayer;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.net.ConnectivityManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Message;
import android.provider.DocumentsContract;
import android.provider.OpenableColumns;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.*;
import android.widget.FrameLayout;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import android.util.Base64;
import androidx.core.content.FileProvider;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

public class MainActivity extends Activity {
    private boolean triedCacheOnly = false;
    static final String APP_URL = BuildConfig.APP_URL;
    static final String ASSET_HOST = "appassets.local";
    static MainActivity instance;
    /** Đang chỉ khởi động lại WebView (recreate): giữ dịch vụ + trình phát native sống, không đưa widget về trạng thái chưa phát. */
    static volatile boolean keepPlaybackOnRecreate = false;

    private WebView web;
    private FrameLayout root;
    private View customView;
    private WebChromeClient.CustomViewCallback customCb;
    private ValueCallback<Uri[]> filePathCb;
    static final Map<String, Uri> served = new java.util.concurrent.ConcurrentHashMap<>();
    static final Map<String, String> servedLocations = new java.util.concurrent.ConcurrentHashMap<>();
    static Uri resolveServed(String id) { return id == null ? null : served.get(id); }
    static String resolveLocation(String id) { return id == null ? null : servedLocations.get(id); }
    static String idForLocation(String loc) {
        if (loc == null || loc.isEmpty()) return null;
        for (Map.Entry<String, String> e : servedLocations.entrySet()) {
            if (loc.equalsIgnoreCase(e.getValue())) return e.getKey();
        }
        return null;
    }
    /** Id native tăng dần theo từng lần chạy tiến trình nên id lưu cũ của web có thể trỏ nhầm sang tệp khác sau khi quét lại. Nếu web gửi kèm đường dẫn (loc) thì đối chiếu: khớp thì giữ, lệch thì dùng id đúng của đường dẫn đó, không có thì trả null (404) thay vì đọc nhầm tệp. */
    static String reconcileId(String fid, String loc) {
        if (loc == null || loc.isEmpty()) return fid;
        String cur = fid == null ? null : servedLocations.get(fid);
        if (cur != null && cur.equalsIgnoreCase(loc)) return fid;
        return idForLocation(loc);
    }
    private final Map<String, Long> servedAlbumIds = new java.util.concurrent.ConcurrentHashMap<>();
    static final Map<String, File> cachedMediaFiles = new java.util.concurrent.ConcurrentHashMap<>();
    // Thế hệ quét thư viện: tăng lên khi bắt đầu quét mới hoặc huỷ quét -> các lượt quét cũ tự dừng và không đẩy kết quả nữa
    static final java.util.concurrent.atomic.AtomicInteger scanGen = new java.util.concurrent.atomic.AtomicInteger(0);
    static final java.util.concurrent.atomic.AtomicInteger nextId = new java.util.concurrent.atomic.AtomicInteger(1);
    private boolean pageReady = false;
    private volatile String navBarMode = "gesture";
    private volatile int navBarBottomDp = 0;
    private final List<JSONObject> pending = new ArrayList<>();
    private final List<String[]> pendingMcpUiCmds = new ArrayList<>();
    private final android.os.Handler pingHandler = new android.os.Handler(android.os.Looper.getMainLooper());
    private boolean appLeftHome = false;
    /** Đã rời app (về Home/đa nhiệm/tắt màn hình): lúc này trình phát native là chủ duy nhất, WebView không được điều khiển nó nữa. */
    boolean hasLeftApp() {
        if (!appLeftHome) return false;
        try { if (isInPictureInPictureMode()) return false; } catch (Throwable ignored) {}
        return true;
    }
    boolean isInBackgroundForMedia() {
        return appLeftHome || !hasWindowFocus();
    }
    private boolean pageResponded = false;
    private boolean hangAlertShown = false;
    private boolean updateInstallPending = false;
    private long updateInstallLaunchedAt = 0L;
    private boolean waitingUnknownSourcePermission = false;
    private String pendingUpdateUrl = null;
    private volatile boolean updateDownloadCancelled = false;
    private android.view.View hangOverlay = null;
    private android.view.View loadingOverlay = null;
    private android.widget.LinearLayout contentStack = null;
    private NativeDevConsole devConsole = null;
    private android.animation.ValueAnimator md3ArcAnimator = null;
    private android.animation.ValueAnimator md3RotAnimator = null;
    private String appLang = "vi";
    private android.graphics.Typeface googleSansFlexRegular = null;
    private android.graphics.Typeface googleSansFlexBold = null;
    private final Runnable showLoadingOverlayRunnable = () -> {
        if (appLeftHome || pageResponded || hangAlertShown) return;
        showMd3LoadingOverlay();
    };
    private int autoRecoveries = 0;
    private int pingRetries = 0;
    private int blankStrikes = 0;
    private final Runnable loadTimeoutRunnable = () -> {
        if (appLeftHome || pageResponded) return;
        onWatchdogTimeout();
    };
    private final Runnable pingTimeoutRunnable = () -> {
        if (appLeftHome || pageResponded) return;
        // Quay lại app mà trang không trả lời ping: tự tải lại trước (tối đa 2 lần), chỉ hiện "Trang không phản hồi" khi vẫn không được
        // Vừa mở khóa/quay lại, JS thường bị trễ vài giây: ping lại vài lần với thời gian chờ dài hơn rồi mới coi là treo (trước đây 4s là reload ngay)
        if (pingRetries < 3 && web != null && pageReady) {
            pingRetries++;
            pingHandler.removeCallbacks(MainActivity.this.pingTimeoutRunnable);
            pingHandler.postDelayed(MainActivity.this.pingTimeoutRunnable, 5000L);
            callJs("window.__androidPing&&window.__androidPing()");
            return;
        }
        if (autoRecoveries < 2) { autoRecoveries++; recoverPage(); return; }
        onWatchdogTimeout();
    };
    private static final long AUTO_RELOAD_TIMEOUT_MS = 15000L;
    private static final long PING_TIMEOUT_MS = 4000L;   // quay lại app: chờ phản hồi ngắn rồi tự phục hồi

    /** Quá thời gian chờ mà trang không phản hồi: hiển thị trực tiếp màn hình "Trang không phản hồi". */
    private void onWatchdogTimeout() {
        showUnresponsiveDialog();
    }

    private static volatile boolean recreateTriedAfterHang = false;
    private final Runnable blankCheckRunnable = this::checkPageBlank;

    /** Trang trắng xóa (WebView mất nội dung sau khi bị đóng băng/thu hồi RAM nhưng app vẫn sống): tự làm mới. */
    private void scheduleBlankCheck(long delayMs) {
        pingHandler.removeCallbacks(blankCheckRunnable);
        pingHandler.postDelayed(blankCheckRunnable, delayMs);
    }

    private void checkPageBlank() {
        if (web == null || isFinishing() || isDestroyed() || appLeftHome || !pageReady || !pageResponded) return;
        String url = web.getUrl();
        if (url == null || !url.startsWith("https://tuanphong3108.github.io/")) return;
        final WebView w = web;
        try {
            w.evaluateJavascript("(function(){var a=document.querySelector('.app-container');return !!(document.body&&a&&a.getBoundingClientRect().height>0)})()", value -> {
                boolean ok = "true".equals(value);
                if (ok) { blankStrikes = 0; return; }
                // Chưa chắc là trắng thật (vừa mở khóa, layout chưa kịp): kiểm tra lại 2 lần cách nhau 3s trước khi tải lại
                if (++blankStrikes < 3) { scheduleBlankCheck(3000L); return; }
                blankStrikes = 0;
                pageResponded = false;
                if (autoRecoveries < 2) { autoRecoveries++; recoverPage(); } else showUnresponsiveDialog();
            });
        } catch (Throwable ignored) {}
    }

    private void recoverPage() {
        try {
            pageReady = false;
            pageResponded = false;
            web.onResume();
            web.resumeTimers();
            web.stopLoading();
            web.loadUrl(APP_URL);
        } catch (Throwable ignored) {}
        pingHandler.removeCallbacks(loadTimeoutRunnable);
        pingHandler.removeCallbacks(pingTimeoutRunnable);
        pingHandler.postDelayed(loadTimeoutRunnable, AUTO_RELOAD_TIMEOUT_MS);
    }
    private final Runnable installerTimeoutRunnable = () -> {
        if (!updateInstallPending) return;
        updateInstallPending = false;
        callJs("window.__onAndroidUpdateError&&window.__onAndroidUpdateError(" + JSONObject.quote(
                isEnglishLang() ? "Installer timed out after 10s" : "Trình cài đặt không phản hồi sau 10 giây") + ")");
    };

    private static final String CRASH_PREFS = "crash_report";
    private static volatile boolean selfDestructing = false;

    private static boolean wasPlayingBeforeCrash(Context ctx) {
        if (ctx == null) return false;
        try {
            if (NativeAudio.isCurrentlyPlaying()) return true;
        } catch (Throwable ignored) {}
        try {
            String raw = ctx.getSharedPreferences("native_session_backup", MODE_PRIVATE).getString("session_json", "");
            if (raw != null && !raw.isEmpty()) {
                JSONObject o = new JSONObject(raw);
                if (o.optBoolean("pwr", false)) return true;
            }
        } catch (Throwable ignored) {}
        return false;
    }

    static void recordCrashSync(Context ctx, String code, String reason) {
        if (ctx == null) return;
        try {
            boolean wasPlaying = wasPlayingBeforeCrash(ctx);
            ctx.getSharedPreferences(CRASH_PREFS, MODE_PRIVATE).edit()
                    .putString("code", code == null ? "BG_UNKNOWN_KILL" : code)
                    .putString("reason", reason == null ? "" : reason)
                    .putLong("ts", System.currentTimeMillis())
                    .putBoolean("was_playing", wasPlaying)
                    .putBoolean("clean_exit", false)
                    .commit();
        } catch (Throwable ignored) {}
    }

    static void recordCrashSyncIfEmpty(Context ctx, String code, String reason) {
        if (ctx == null) return;
        try {
            String existing = ctx.getSharedPreferences(CRASH_PREFS, MODE_PRIVATE).getString("code", "");
            if (existing == null || existing.isEmpty()) {
                recordCrashSync(ctx, code, reason);
            }
        } catch (Throwable ignored) {}
    }

    void destroyWebViewForSelfDestruct() { destroyWebView(true); }

    /** Dọn hẳn WebView của Activity này. pauseAll=false khi chỉ đóng Activity (tiến trình vẫn sống vì dịch vụ Gemini): không pauseTimers vì nó đóng băng JS của TẤT CẢ WebView trong tiến trình. */
    void destroyWebView(boolean pauseAll) {
        final WebView w = web;
        web = null;
        pageReady = false;
        pageResponded = false;
        if (w == null) return;
        Runnable tearDown = () -> {
            try { w.stopLoading(); } catch (Throwable ignored) {}
            try { w.onPause(); } catch (Throwable ignored) {}
            if (pauseAll && !keepPlaybackOnRecreate) {
                try { w.pauseTimers(); } catch (Throwable ignored) {}
            }
            try { w.loadUrl("about:blank"); } catch (Throwable ignored) {}
            try {
                if (w.getParent() instanceof ViewGroup) ((ViewGroup) w.getParent()).removeView(w);
                else if (root != null) root.removeView(w);
            } catch (Throwable ignored) {}
            try { w.removeAllViews(); } catch (Throwable ignored) {}
            try { w.destroy(); } catch (Throwable ignored) {}
        };
        try {
            if (android.os.Looper.myLooper() == android.os.Looper.getMainLooper()) tearDown.run();
            else runOnUiThread(tearDown);
        } catch (Throwable ignored) {}
    }

    /** Combo "tự hủy thần chưởng" khi phát hiện app bị đóng/kill ở nền:
     * 1) Ghi mã lỗi đồng bộ xuống đĩa  2) Reset toàn bộ widget  3) Khôi phục accent color
     * 4) Đánh sập WebView để lần mở sau load lại sạch  5) Tắt dịch vụ & đóng hẳn tiến trình ở nền. */
    static void triggerBackgroundSelfDestruct(Context ctx, String code, String reason) {
        if (ctx == null || selfDestructing) return;
        selfDestructing = true;
        try { recordCrashSync(ctx, code, reason); } catch (Throwable ignored) {}
        try { NativeAudio.release(); } catch (Throwable ignored) {}
        try { MediaWidgetProvider.resetToIdle(ctx); } catch (Throwable ignored) {}
        try { MediaWidgetProvider.resetWidgetColors(ctx); } catch (Throwable ignored) {}
        try { ctx.stopService(new Intent(ctx, MediaService.class)); } catch (Throwable ignored) {}
        final MainActivity act = instance;
        if (act != null) {
            try { act.destroyWebViewForSelfDestruct(); } catch (Throwable ignored) {}
            // Không finishAndRemoveTask(): giữ thẻ app trong đa nhiệm để người dùng bấm vào mở lại được sau khi sập
        }
        try { android.os.Process.killProcess(android.os.Process.myPid()); } catch (Throwable ignored) {}
    }

    /** Kiểm tra lịch sử thoát tiến trình trên Android 11+ (API 30+) để bắt cả trường hợp hệ thống kill cứng bằng SIGKILL/LMK/Freezer ở nền. */
    private void checkHistoricalExitInfo() {
        if (Build.VERSION.SDK_INT < 30) return;
        try {
            android.content.SharedPreferences sp = getSharedPreferences(CRASH_PREFS, MODE_PRIVATE);
            boolean wasClean = sp.getBoolean("clean_exit", false);
            boolean wasPlaying = sp.getBoolean("live_playing", false);
            sp.edit().putBoolean("clean_exit", false).putBoolean("live_playing", false).apply();
            String alreadyRecorded = sp.getString("code", "");
            long lastHandledTs = sp.getLong("last_exit_info_ts", 0L);

            android.app.ActivityManager am = (android.app.ActivityManager) getSystemService(ACTIVITY_SERVICE);
            if (am == null) return;
            List<android.app.ApplicationExitInfo> reasons = am.getHistoricalProcessExitReasons(getPackageName(), 0, 1);
            if (reasons == null || reasons.isEmpty()) return;
            android.app.ApplicationExitInfo info = reasons.get(0);
            long exitTs = info.getTimestamp();
            if (exitTs <= lastHandledTs) return;
            sp.edit().putLong("last_exit_info_ts", exitTs).apply();

            int r = info.getReason();
            // Bỏ qua mọi trường hợp người dùng chủ động đóng (bấm Thoát hẳn, vuốt lên khỏi đa nhiệm, hoặc tự buộc dừng)
            if (wasClean
                    || r == android.app.ApplicationExitInfo.REASON_EXIT_SELF
                    || r == android.app.ApplicationExitInfo.REASON_USER_REQUESTED
                    || r == android.app.ApplicationExitInfo.REASON_USER_STOPPED) {
                return;
            }
            if (alreadyRecorded != null && !alreadyRecorded.isEmpty()) return;
            // Không báo khi nhạc đang tạm dừng/không phát lúc tiến trình chết (hệ thống dọn app ở nền là bình thường)
            if (!wasPlaying) return;
            // Vuốt đóng thủ công trên một số ROM (Xiaomi...) trả về REASON_OTHER dạng "o-kill": coi là người dùng chủ động
            String d0 = info.getDescription();
            if (r == android.app.ApplicationExitInfo.REASON_OTHER && d0 != null && d0.toLowerCase(java.util.Locale.ROOT).contains("kill")) return;

            String code;
            switch (r) {
                case android.app.ApplicationExitInfo.REASON_LOW_MEMORY:
                    code = "BG_SYS_LOW_MEMORY"; break;
                case android.app.ApplicationExitInfo.REASON_CRASH:
                case android.app.ApplicationExitInfo.REASON_CRASH_NATIVE:
                    code = "BG_SYS_CRASH"; break;
                case android.app.ApplicationExitInfo.REASON_ANR:
                    code = "BG_SYS_ANR"; break;
                case android.app.ApplicationExitInfo.REASON_EXCESSIVE_RESOURCE_USAGE:
                    code = "BG_SYS_EXCESSIVE_RESOURCE"; break;
                case android.app.ApplicationExitInfo.REASON_SIGNALED:
                    code = "BG_SYS_SIGNALED"; break;
                case android.app.ApplicationExitInfo.REASON_FREEZER:
                    code = "BG_SYS_FREEZER"; break;
                default:
                    code = "BG_SYS_EXIT_" + r; break;
            }
            String desc = info.getDescription();
            if (desc == null || desc.trim().isEmpty()) desc = "System terminated process (reason=" + r + ", status=" + info.getStatus() + ")";
            recordCrashSync(this, code, desc);
            MediaWidgetProvider.resetToIdle(this);
            MediaWidgetProvider.resetWidgetColors(this);
        } catch (Throwable ignored) {}
    }

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        if (getIntent() != null && getIntent().getBooleanExtra("qp_expand", false)) {
            try {
                if (Build.VERSION.SDK_INT >= 34) {
                    overrideActivityTransition(Activity.OVERRIDE_TRANSITION_OPEN, 0, 0);
                }
            } catch (Throwable ignored) {}
            overridePendingTransition(0, 0);
        }
        selfDestructing = false;
        checkHistoricalExitInfo();
        // Activity mới = WebView mới = chưa phát gì (kể cả khi app vừa sập rồi mở lại): đưa các widget về trạng thái chưa mở bài nào
        if (!keepPlaybackOnRecreate) MediaWidgetProvider.resetToIdle(this);
        keepPlaybackOnRecreate = false;
        setupPredictiveBack();
        instance = this;
        try { GeminiMcpClient.get(this).destroyHeadlessWebView(); } catch (Throwable ignored) {}
        try { GeminiMcpClient.get(this).ensureConnected(true); } catch (Throwable ignored) {}
        root = new FrameLayout(this);
        themeColor = getSharedPreferences("app", MODE_PRIVATE).getInt("theme", 0xFF1C1B1F);
        contentStack = new android.widget.LinearLayout(this);
        contentStack.setOrientation(android.widget.LinearLayout.VERTICAL);
        web = new WebView(this);
        contentStack.addView(web, new android.widget.LinearLayout.LayoutParams(-1, 0, 1f));
        devConsole = new NativeDevConsole(this, new NativeDevConsole.Host() {
            @Override public WebView getWebView() { return web; }
            @Override public boolean isEnglish() { return isEnglishLang(); }
        });
        contentStack.addView(devConsole.getView(), devConsole.createLayoutParams());
        root.addView(contentStack, new FrameLayout.LayoutParams(-1, -1));
        setContentView(root);
        navBarMode = detectNavBarMode(null);
        androidx.core.view.ViewCompat.setOnApplyWindowInsetsListener(root, (v, insets) -> {
            if (customView != null) {
                v.setPadding(0, 0, 0, 0);
                updateFrameInsets(0, 0);
                return insets;
            }
            androidx.core.graphics.Insets bars = insets.getInsets(
                    androidx.core.view.WindowInsetsCompat.Type.systemBars()
                            | androidx.core.view.WindowInsetsCompat.Type.displayCutout()
                            | androidx.core.view.WindowInsetsCompat.Type.ime());
            androidx.core.graphics.Insets sys = insets.getInsets(
                    androidx.core.view.WindowInsetsCompat.Type.systemBars()
                            | androidx.core.view.WindowInsetsCompat.Type.displayCutout());
            // Tràn viền: không đệm trên/dưới; riêng khi bàn phím mở vẫn đệm đáy để ô nhập không bị che
            int keyboard = bars.bottom > sys.bottom ? bars.bottom : 0;
            v.setPadding(bars.left, edgeToEdge ? 0 : bars.top, bars.right, edgeToEdge ? keyboard : bars.bottom);
            updateFrameInsets(sys.top, keyboard > 0 ? 0 : sys.bottom);
            try {
                androidx.core.graphics.Insets nav = insets.getInsets(
                        androidx.core.view.WindowInsetsCompat.Type.navigationBars());
                float d = getResources().getDisplayMetrics().density;
                int bDp = d > 0f ? Math.round(nav.bottom / d) : 0;
                String mode = detectNavBarMode(insets);
                boolean changed = !mode.equals(navBarMode) || bDp != navBarBottomDp;
                navBarMode = mode;
                navBarBottomDp = bDp;
                if (changed) pushNavBarModeToJs();
            } catch (Throwable ignored) {}
            return androidx.core.view.WindowInsetsCompat.CONSUMED;
        });
        applyTheme(themeColor);
        NativeAudio.warmUp(this);

        if (Build.VERSION.SDK_INT >= 33 &&
                getSharedPreferences("app", MODE_PRIVATE).getBoolean("gs_done", false) &&
                checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 1);
        }

        // Lần chạm đầu vào ô nhập phải bật được bàn phím: WebView cần giữ focus ngay từ đầu và lấy lại khi bị chạm
        web.setFocusable(true);
        web.setFocusableInTouchMode(true);
        web.requestFocus();
        web.setOnTouchListener((v, ev) -> {
            if (ev.getAction() == android.view.MotionEvent.ACTION_DOWN && !v.hasFocus()) v.requestFocus();
            return false;
        });
        WebSettings s = web.getSettings();
        s.setSupportMultipleWindows(true);
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowContentAccess(true);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        // Giảm tải khởi động trên máy yếu: bỏ kiểm tra Safe Browsing mỗi lần tải, tắt zoom, nâng ưu tiên tiến trình hiển thị, bật tăng tốc phần cứng
        try { s.setSafeBrowsingEnabled(false); } catch (Throwable ignored) {}
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setSaveFormData(false);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        try { web.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false); } catch (Throwable ignored) {}
        s.setUserAgentString(s.getUserAgentString() + " MediaPlayerApp/1.0");
        web.addJavascriptInterface(new Bridge(), "AndroidBridge");

        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                if (ASSET_HOST.equals(u.getHost()) && u.getPath() != null && u.getPath().startsWith("/f/")) {
                    String fid = u.getPath().substring(3);
                    Uri src = served.get(fid);
                    if (src != null) {
                        try {
                            return serveContent(src, servedLocations.get(fid), r.getRequestHeaders());
                        } catch (Throwable e) { /* fallthrough */ }
                    }
                    return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", new HashMap<>(), null);
                }
                if (ASSET_HOST.equals(u.getHost()) && u.getPath() != null && u.getPath().startsWith("/art/")) {
                    String fid = reconcileId(u.getPath().substring(5), u.getQueryParameter("loc"));
                    if (fid == null) return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", new HashMap<>(), null);
                    return serveArtwork(fid);
                }
                if (ASSET_HOST.equals(u.getHost()) && u.getPath() != null && u.getPath().startsWith("/meta/")) {
                    String fid = reconcileId(u.getPath().substring(6), u.getQueryParameter("loc"));
                    if (fid == null) return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", new HashMap<>(), null);
                    return serveMetadata(fid);
                }
                return null;
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                Uri url = r.getUrl();
                String scheme = url != null ? url.getScheme() : null;
                if ("intent".equalsIgnoreCase(scheme)) {
                    try {
                        Intent intent = Intent.parseUri(url.toString(), Intent.URI_INTENT_SCHEME);
                        if (intent.resolveActivity(getPackageManager()) != null) {
                            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                            startActivity(intent);
                            return true;
                        }
                        String fallbackUrl = intent.getStringExtra("browser_fallback_url");
                        if (fallbackUrl != null && !fallbackUrl.isEmpty()) {
                            Intent fb = new Intent(Intent.ACTION_VIEW, Uri.parse(fallbackUrl));
                            fb.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                            startActivity(fb);
                        }
                    } catch (Throwable ignored) {}
                    return true;
                }
                String host = url != null ? url.getHost() : null;
                if (host != null && (host.equals("tuanphong3108.github.io") || host.equals(ASSET_HOST))) return false;
                try {
                    Intent viewIntent = new Intent(Intent.ACTION_VIEW, url);
                    viewIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(viewIntent);
                } catch (Exception ignored) {}
                return true;
            }

            @Override
            public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (r.isForMainFrame()) {
                    // Chưa có Service Worker phục vụ được thì thử dựng từ bộ nhớ đệm của WebView trước, hết cách mới hiện trang offline
                    if (!triedCacheOnly && !r.getUrl().toString().startsWith("file:")) {
                        triedCacheOnly = true;
                        try { v.getSettings().setCacheMode(WebSettings.LOAD_CACHE_ELSE_NETWORK); } catch (Throwable ignored) {}
                        v.loadUrl(APP_URL);
                        return;
                    }
                    triedCacheOnly = false;
                    try { v.getSettings().setCacheMode(WebSettings.LOAD_DEFAULT); } catch (Throwable ignored) {}
                    if (edgeToEdge) { edgeToEdge = false; applyEdgeToEdge(); }
                    v.loadUrl("file:///android_asset/offline.html");
                }
            }

            @Override
            public boolean onRenderProcessGone(WebView v, android.webkit.RenderProcessGoneDetail detail) {
                boolean didCrash = false;
                int prio = -1;
                if (detail != null) {
                    try { didCrash = detail.didCrash(); } catch (Throwable ignored) {}
                    try { prio = detail.rendererPriorityAtExit(); } catch (Throwable ignored) {}
                }
                String detailMsg = (didCrash ? "WebView renderer crashed" : "WebView renderer killed by OS (low memory/background)")
                        + (prio >= 0 ? " (priority=" + prio + ")" : "");
                if (appLeftHome && !didCrash && NativeAudio.active()) {
                    // Đang phát nhạc ở nền (âm thanh chạy bằng native + dịch vụ foreground) mà hệ thống chỉ thu hồi tiến trình WebView vì thiếu RAM:
                    // không tự huỷ cả app nữa (nhạc không bị ngắt, không hiện lỗi). Bỏ WebView cũ, lần quay lại app sẽ dựng lại sạch.
                    pageReady = false;
                    pageResponded = false;
                    pingHandler.removeCallbacks(loadTimeoutRunnable);
                    pingHandler.removeCallbacks(pingTimeoutRunnable);
                    destroyWebViewForSelfDestruct();
                    autoRecoveries = 0;
                    keepPlaybackOnRecreate = true;
                    if (!isFinishing() && !isDestroyed()) pingHandler.post(() -> { try { recreate(); } catch (Throwable ignored) {} });
                    return true;
                }
                if (appLeftHome) {
                    // Đang chạy ở nền mà WebView bị sập/kill -> BOOM tự hủy toàn bộ để lần mở sau tải sạch và hiện mã lỗi
                    triggerBackgroundSelfDestruct(MainActivity.this,
                            didCrash ? "BG_WEBVIEW_RENDER_CRASH" : "BG_WEBVIEW_RENDER_OOM",
                            detailMsg);
                    return true;
                }
                // Đang mở trên màn hình: ghi mã lỗi, reset widget + khôi phục accent, hủy WebView cũ và dựng lại
                recordCrashSync(MainActivity.this,
                        didCrash ? "FG_WEBVIEW_RENDER_CRASH" : "FG_WEBVIEW_RENDER_OOM",
                        detailMsg);
                MediaWidgetProvider.resetToIdle(MainActivity.this);
                MediaWidgetProvider.resetWidgetColors(MainActivity.this);
                pageReady = false;
                pageResponded = false;
                pingHandler.removeCallbacks(loadTimeoutRunnable);
                pingHandler.removeCallbacks(pingTimeoutRunnable);
                destroyWebViewForSelfDestruct();
                autoRecoveries = 0;
                keepPlaybackOnRecreate = true;
                if (!isFinishing() && !isDestroyed()) pingHandler.post(() -> { try { recreate(); } catch (Throwable ignored) {} });
                return true;
            }

            @Override
            public void onPageStarted(WebView v, String url, android.graphics.Bitmap favicon) {
                super.onPageStarted(v, url, favicon);
                // Không dựng lớp phủ "đang tải" che WebView khi mở app nữa: để người dùng thấy trang tự hiện ra (giao diện web có sẵn bản khôi phục nhanh).
                pingHandler.removeCallbacks(showLoadingOverlayRunnable);
            }

            @Override
            public void onPageFinished(WebView v, String url) {
                if (triedCacheOnly && url != null && !url.startsWith("file:")) {
                    triedCacheOnly = false;
                    try { v.getSettings().setCacheMode(WebSettings.LOAD_DEFAULT); } catch (Throwable ignored) {}
                }
                pingHandler.removeCallbacks(showLoadingOverlayRunnable);
                if (url.startsWith("https://tuanphong3108.github.io/")) {
                    pageReady = true;
                    pushNavBarModeToJs();
                    flushPending();
                    flushPendingMcpUiCmds();
                    if (pendingWidgetCmd != null && !pendingWidgetCmd.isEmpty()) {
                        final String wcmd = pendingWidgetCmd;
                        pendingWidgetCmd = null;
                        pingHandler.postDelayed(() -> handleWidgetCmd(wcmd), 150);
                    }
                    scheduleBlankCheck(5000L);
                    if (!appLeftHome && !pageResponded) sendHandshakePing();
                } else {
                    pageReady = false;
                    pingHandler.removeCallbacks(loadTimeoutRunnable);
                    pingHandler.removeCallbacks(pingTimeoutRunnable);
                    pingHandler.removeCallbacks(blankCheckRunnable);
                    hideMd3LoadingOverlay();
                }
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            // Liên kết mở tab mới (target=_blank / window.open): mở bằng trình duyệt mặc định của máy
            @Override
            public boolean onCreateWindow(WebView v, boolean isDialog, boolean isUserGesture, Message resultMsg) {
                final WebView tmp = new WebView(v.getContext());
                tmp.setWebViewClient(new WebViewClient() {
                    private boolean done = false;
                    private void go(WebView w, String url) {
                        if (done || url == null || url.equals("about:blank")) return;
                        done = true;
                        try {
                            Intent it = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                            it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                            startActivity(it);
                        } catch (Exception ignored) {}
                        w.post(() -> { try { w.stopLoading(); w.destroy(); } catch (Throwable ignored) {} });
                    }
                    @Override public boolean shouldOverrideUrlLoading(WebView w, WebResourceRequest r) { go(w, r.getUrl().toString()); return true; }
                    @Override public void onPageStarted(WebView w, String url, Bitmap fav) { go(w, url); }
                });
                WebView.WebViewTransport t = (WebView.WebViewTransport) resultMsg.obj;
                t.setWebView(tmp);
                resultMsg.sendToTarget();
                return true;
            }

            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (filePathCb != null) filePathCb.onReceiveValue(null);
                filePathCb = cb;
                String[] accept = (p != null) ? p.getAcceptTypes() : null;
                boolean wantsImage = false, wantsVideo = false;
                boolean wantsPlaylist = false;
                boolean wantsFont = false;
                boolean wantsJson = false;
                if (accept != null) {
                    for (String a : accept) {
                        if (a == null) continue;
                        String low = a.toLowerCase();
                        if (low.contains("video/")) wantsVideo = true;
                        if (low.contains("image/") || low.contains("video/") || low.endsWith(".png") || low.endsWith(".jpg") || low.endsWith(".jpeg") || low.endsWith(".webp")) {
                            wantsImage = true;
                        } else if (low.contains("mpegurl") || low.endsWith(".m3u") || low.endsWith(".m3u8")) {
                            wantsPlaylist = true;
                        } else if (low.contains("font/") || low.endsWith(".ttf") || low.endsWith(".otf") || low.endsWith(".woff") || low.endsWith(".woff2")) {
                            wantsFont = true;
                        } else if (low.contains("json") || low.endsWith(".json")) {
                            wantsJson = true;
                        }
                    }
                }
                boolean allowMultiple = (p != null && p.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                if (wantsImage) {
                    try {
                        Intent imgIntent = new Intent(Intent.ACTION_GET_CONTENT);
                        imgIntent.addCategory(Intent.CATEGORY_OPENABLE);
                        if (wantsVideo) {
                            imgIntent.setType("*/*");
                            imgIntent.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"image/*", "video/*"});
                        } else {
                            imgIntent.setType("image/*");
                        }
                        if (allowMultiple) imgIntent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                        startActivityForResult(Intent.createChooser(imgIntent, null), 42);
                        pickerState("waiting");
                        return true;
                    } catch (Exception e) {
                        filePathCb = null; cb.onReceiveValue(null); return false;
                    }
                }
                Intent i = new Intent(Intent.ACTION_GET_CONTENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                if (wantsPlaylist || wantsFont || wantsJson) {
                    i.setType("*/*");
                } else {
                    i.setType("audio/*");
                    i.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"audio/*", "text/*", "application/x-subrip"});
                }
                i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, allowMultiple);
                try { startActivityForResult(Intent.createChooser(i, null), 42); }
                catch (Exception e) { filePathCb = null; cb.onReceiveValue(null); return false; }
                pickerState("waiting");
                return true;
            }

            @Override
            public boolean onConsoleMessage(android.webkit.ConsoleMessage cm) {
                if (devConsole != null) devConsole.onWebConsoleMessage(cm);
                return super.onConsoleMessage(cm);
            }

            @Override
            public void onShowCustomView(View view, CustomViewCallback cb) {
                if (customView != null) { cb.onCustomViewHidden(); return; }
                customView = view; customCb = cb;
                if (devConsole != null) devConsole.hide();
                root.addView(view, new FrameLayout.LayoutParams(-1, -1));
                web.setVisibility(View.GONE);
                hideBars(true);
            }

            @Override
            public void onHideCustomView() {
                if (customView == null) return;
                root.removeView(customView);
                customView = null;
                web.setVisibility(View.VISIBLE);
                if (customCb != null) customCb.onCustomViewHidden();
                hideBars(false);
            }
        });

        try { web.onResume(); web.resumeTimers(); } catch (Throwable ignored) {}
        boolean restored = false;
        if (b != null && !keepPlaybackOnRecreate) {
            try { restored = (web.restoreState(b) != null); } catch (Throwable ignored) {}
        }
        keepPlaybackOnRecreate = false;
        if (!restored) web.loadUrl(APP_URL); // SW của trang tự phục vụ offline; lỗi thì rơi về offline.html
        appLang = getSharedPreferences("app", MODE_PRIVATE).getString("lang", getSystemLangCode());
        pingHandler.post(this::ensureGoogleSansFlexLoaded);   // không chặn luồng giao diện lúc khởi động
        armLoadWatchdog();
        handleIntent(getIntent());
    }

    private static String normalizeLangCode(String raw) {
        if (raw == null) return "en";
        String s = raw.trim().toLowerCase(java.util.Locale.US);
        if (s.isEmpty()) return "en";
        if (s.startsWith("vi")) return "vi";
        if (s.startsWith("zh")) {
            if (s.contains("-tw") || s.contains("_tw") || s.contains("-hk") || s.contains("_hk")
                    || s.contains("-mo") || s.contains("_mo") || s.contains("hant")) {
                return "zh-TW";
            }
            return "zh-CN";
        }
        return "en";
    }

    private String getSystemLangCode() {
        try {
            java.util.Locale loc = null;
            android.content.res.Configuration sysCfg = android.content.res.Resources.getSystem().getConfiguration();
            if (sysCfg != null && !sysCfg.getLocales().isEmpty()) {
                loc = sysCfg.getLocales().get(0);
            }
            if (loc == null) loc = java.util.Locale.getDefault();
            if (loc != null) {
                String tag = loc.toLanguageTag();
                if (tag != null && !tag.isEmpty()) return normalizeLangCode(tag);
                return normalizeLangCode(loc.getLanguage());
            }
        } catch (Throwable ignored) {}
        return "en";
    }

    private boolean isEnglishLang() {
        return "en".equalsIgnoreCase(appLang);
    }

    private void ensureGoogleSansFlexLoaded() {
        if (googleSansFlexRegular != null && googleSansFlexBold != null) return;
        try {
            File fontDir = new File(getCacheDir(), "fonts");
            if (!fontDir.exists()) fontDir.mkdirs();
            File regFile = new File(fontDir, "GoogleSansFlex-Regular.ttf");
            if (regFile.exists() && regFile.length() > 1024) {
                googleSansFlexRegular = android.graphics.Typeface.createFromFile(regFile);
                googleSansFlexBold = android.graphics.Typeface.create(googleSansFlexRegular, android.graphics.Typeface.BOLD);
                return;
            }
            new Thread(() -> {
                java.net.HttpURLConnection conn = null;
                java.io.InputStream in = null;
                java.io.FileOutputStream out = null;
                try {
                    java.net.HttpURLConnection cssConn = (java.net.HttpURLConnection) new java.net.URL(
                            "https://fonts.googleapis.com/css2?family=Google+Sans+Flex:wght@400;700").openConnection();
                    cssConn.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14)");
                    cssConn.setConnectTimeout(8000);
                    cssConn.setReadTimeout(8000);
                    java.io.BufferedReader br = new java.io.BufferedReader(new java.io.InputStreamReader(cssConn.getInputStream()));
                    StringBuilder sb = new StringBuilder();
                    String line;
                    while ((line = br.readLine()) != null) sb.append(line).append('\n');
                    br.close();
                    cssConn.disconnect();
                    java.util.regex.Matcher m = java.util.regex.Pattern.compile("url\\((https://fonts\\.gstatic\\.com/[^)]+\\.(?:ttf|woff2))\\)").matcher(sb.toString());
                    if (m.find() && m.group(1).endsWith(".ttf")) {
                        conn = (java.net.HttpURLConnection) new java.net.URL(m.group(1)).openConnection();
                        conn.setConnectTimeout(10000);
                        conn.setReadTimeout(10000);
                        in = conn.getInputStream();
                        out = new java.io.FileOutputStream(regFile);
                        byte[] buf = new byte[8192];
                        int n;
                        while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
                        out.flush();
                        out.close(); out = null;
                        in.close(); in = null;
                        android.graphics.Typeface tf = android.graphics.Typeface.createFromFile(regFile);
                        android.graphics.Typeface boldTf = android.graphics.Typeface.create(tf, android.graphics.Typeface.BOLD);
                        runOnUiThread(() -> {
                            googleSansFlexRegular = tf;
                            googleSansFlexBold = boldTf;
                        });
                    }
                } catch (Throwable ignored) {
                } finally {
                    try { if (out != null) out.close(); } catch (Exception ignored) {}
                    try { if (in != null) in.close(); } catch (Exception ignored) {}
                    try { if (conn != null) conn.disconnect(); } catch (Exception ignored) {}
                }
            }).start();
        } catch (Throwable ignored) {}
    }

    private void applyFontToView(android.widget.TextView tv, boolean bold) {
        if (tv == null) return;
        android.graphics.Typeface tf = bold ? googleSansFlexBold : googleSansFlexRegular;
        if (tf != null) {
            tv.setTypeface(tf, bold ? android.graphics.Typeface.BOLD : android.graphics.Typeface.NORMAL);
        } else {
            tv.setTypeface(tv.getTypeface(), bold ? android.graphics.Typeface.BOLD : android.graphics.Typeface.NORMAL);
        }
    }

    private void showMd3LoadingOverlay() {
        runOnUiThread(() -> {
            if (isFinishing() || isDestroyed() || root == null || loadingOverlay != null) return;
            final float d = getResources().getDisplayMetrics().density;
            android.widget.FrameLayout box = new android.widget.FrameLayout(this);
            box.setBackgroundColor(themeColor != 0 ? themeColor : 0xFF1C1B1F);
            box.setClickable(true);
            box.setFocusable(true);

            final int sizePx = (int) (64 * d);
            final int accentHex = (themeColor != 0 ? themeColor : 0xFFD0BCFF);
            double lum = (0.299 * ((accentHex >> 16) & 255) + 0.587 * ((accentHex >> 8) & 255) + 0.114 * (accentHex & 255)) / 255.0;
            final int shapeColor = lum > 0.65 ? 0xFF4F378B : 0xFFD0BCFF;

            // Chuỗi hình dạng đặc trưng của Material 3 Expressive Loading Indicator (biến đổi mượt giữa các đa giác bo góc / sao)
            final int shapeCount = 7;
            final int[] shapeLobes = new int[]{0, 4, 6, 8, 12, 5, 7};
            final float[] shapeInnerRatio = new float[]{1.0f, 0.78f, 0.84f, 0.88f, 0.92f, 0.62f, 0.76f};
            final float[] shapeCornerRound = new float[]{1.0f, 0.52f, 0.45f, 0.40f, 0.35f, 0.48f, 0.42f};

            android.view.View spinner = new android.view.View(this) {
                float morphProgress = 0f;
                float spinAngle = 0f;

                private android.graphics.Path buildMorphPath(float cx, float cy, float baseR, float progress) {
                    int total = shapeCount;
                    float scaled = progress * total;
                    int idxA = ((int) Math.floor(scaled)) % total;
                    if (idxA < 0) idxA += total;
                    int idxB = (idxA + 1) % total;
                    float frac = scaled - (float) Math.floor(scaled);
                    // Spring/Expressive ease cho bước chuyển hình dạng
                    float t = frac * frac * (3f - 2f * frac);

                    int lobesA = shapeLobes[idxA];
                    int lobesB = shapeLobes[idxB];
                    float innerA = shapeInnerRatio[idxA];
                    float innerB = shapeInnerRatio[idxB];
                    float roundA = shapeCornerRound[idxA];
                    float roundB = shapeCornerRound[idxB];

                    android.graphics.Path path = new android.graphics.Path();
                    int samples = 96;
                    for (int i = 0; i <= samples; i++) {
                        double theta = (i * 2.0 * Math.PI) / samples;
                        float rA = radiusForShape(baseR, lobesA, innerA, roundA, theta);
                        float rB = radiusForShape(baseR, lobesB, innerB, roundB, theta);
                        float r = rA + (rB - rA) * t;
                        float x = cx + (float) (Math.cos(theta) * r);
                        float y = cy + (float) (Math.sin(theta) * r);
                        if (i == 0) path.moveTo(x, y);
                        else path.lineTo(x, y);
                    }
                    path.close();
                    return path;
                }

                private float radiusForShape(float baseR, int lobes, float innerRatio, float roundness, double theta) {
                    if (lobes <= 0) {
                        // Hình tròn chuẩn M3 Expressive
                        return baseR;
                    }
                    if (lobes == 4 && innerRatio > 0.72f) {
                        // Squircle / rounded square expressive: góc bo tròn mềm mại, cạnh hơi phồng
                        double c = Math.cos(theta);
                        double s = Math.sin(theta);
                        double p = 2.8;
                        double denom = Math.pow(Math.pow(Math.abs(c), p) + Math.pow(Math.abs(s), p), 1.0 / p);
                        float sq = (float) (1.0 / Math.max(denom, 0.0001));
                        return baseR * (0.86f + 0.16f * sq * (0.7f + 0.3f * roundness));
                    }
                    // Đa giác / cánh sao Expressive bo góc mượt
                    double wave = Math.cos(lobes * theta);
                    float normalized = (float) ((wave + 1.0) * 0.5);
                    float smoothWave = (float) Math.pow(normalized, 0.65 + (1.0 - roundness) * 0.7);
                    float minFactor = innerRatio;
                    float maxFactor = 1.03f;
                    return baseR * (minFactor + (maxFactor - minFactor) * smoothWave);
                }

                @Override
                protected void onDraw(android.graphics.Canvas canvas) {
                    super.onDraw(canvas);
                    float cx = getWidth() * 0.5f;
                    float cy = getHeight() * 0.5f;
                    float baseR = Math.min(cx, cy) * 0.84f;

                    canvas.save();
                    canvas.rotate(spinAngle, cx, cy);
                    android.graphics.Path morphPath = buildMorphPath(cx, cy, baseR, morphProgress);
                    android.graphics.Paint fillPaint = new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
                    fillPaint.setStyle(android.graphics.Paint.Style.FILL);
                    fillPaint.setColor(shapeColor);
                    canvas.drawPath(morphPath, fillPaint);
                    canvas.restore();
                }
            };

            android.widget.FrameLayout.LayoutParams lp = new android.widget.FrameLayout.LayoutParams(sizePx, sizePx);
            lp.gravity = android.view.Gravity.CENTER;
            box.addView(spinner, lp);

            loadingOverlay = box;
            root.addView(loadingOverlay, new FrameLayout.LayoutParams(-1, -1));

            // Biến đổi hình dạng liên tục theo nhịp Material 3 Expressive + xoay nhẹ
            md3ArcAnimator = android.animation.ValueAnimator.ofFloat(0f, 1f);
            md3ArcAnimator.setDuration(4200);
            md3ArcAnimator.setRepeatCount(android.animation.ValueAnimator.INFINITE);
            md3ArcAnimator.setRepeatMode(android.animation.ValueAnimator.RESTART);
            md3ArcAnimator.setInterpolator(new android.view.animation.LinearInterpolator());
            md3ArcAnimator.addUpdateListener(anim -> {
                float p = (float) anim.getAnimatedValue();
                try {
                    java.lang.reflect.Field fMorph = spinner.getClass().getDeclaredField("morphProgress");
                    fMorph.setAccessible(true);
                    fMorph.setFloat(spinner, p);
                    spinner.invalidate();
                } catch (Throwable ignored) {}
            });
            md3ArcAnimator.start();

            md3RotAnimator = android.animation.ValueAnimator.ofFloat(0f, 360f);
            md3RotAnimator.setDuration(3600);
            md3RotAnimator.setRepeatCount(android.animation.ValueAnimator.INFINITE);
            md3RotAnimator.setInterpolator(new android.view.animation.LinearInterpolator());
            md3RotAnimator.addUpdateListener(anim -> {
                float deg = (float) anim.getAnimatedValue();
                try {
                    java.lang.reflect.Field fRot = spinner.getClass().getDeclaredField("spinAngle");
                    fRot.setAccessible(true);
                    fRot.setFloat(spinner, deg);
                    spinner.invalidate();
                } catch (Throwable ignored) {}
            });
            md3RotAnimator.start();
        });
    }

    private void hideMd3LoadingOverlay() {
        pingHandler.removeCallbacks(showLoadingOverlayRunnable);
        runOnUiThread(() -> {
            final android.view.View targetOverlay = loadingOverlay;
            final android.animation.ValueAnimator arcAnim = md3ArcAnimator;
            final android.animation.ValueAnimator rotAnim = md3RotAnimator;
            loadingOverlay = null;
            md3ArcAnimator = null;
            md3RotAnimator = null;
            if (targetOverlay == null) {
                if (arcAnim != null) arcAnim.cancel();
                if (rotAnim != null) rotAnim.cancel();
                return;
            }
            targetOverlay.setClickable(false);
            targetOverlay.animate()
                    .alpha(0f)
                    .setDuration(280)
                    .setInterpolator(new android.view.animation.PathInterpolator(0.2f, 0f, 0f, 1f))
                    .withEndAction(() -> {
                        if (arcAnim != null) arcAnim.cancel();
                        if (rotAnim != null) rotAnim.cancel();
                        if (root != null) {
                            try { root.removeView(targetOverlay); } catch (Throwable ignored) {}
                        }
                    })
                    .start();
        });
    }

    private void armLoadWatchdog() {
        appLeftHome = false;
        pageResponded = false;
        hangAlertShown = false;
        hideUnresponsiveDialog();
        pingHandler.removeCallbacks(loadTimeoutRunnable);
        pingHandler.removeCallbacks(pingTimeoutRunnable);
        pingHandler.postDelayed(loadTimeoutRunnable, AUTO_RELOAD_TIMEOUT_MS);
    }

    private void cancelWatchdogOnLeave() {
        appLeftHome = true;
        pingHandler.removeCallbacks(showLoadingOverlayRunnable);
        pingHandler.removeCallbacks(loadTimeoutRunnable);
        pingHandler.removeCallbacks(pingTimeoutRunnable);
    }

    private void sendHandshakePing() {
        if (appLeftHome || pageResponded || hangAlertShown) return;
        pingHandler.removeCallbacks(loadTimeoutRunnable);
        pingHandler.removeCallbacks(pingTimeoutRunnable);
        pingHandler.postDelayed(pingTimeoutRunnable, PING_TIMEOUT_MS);
        callJs("window.__androidPing&&window.__androidPing()");
    }

    private void showUnresponsiveDialog() {
        if (appLeftHome || pageResponded || hangAlertShown) return;
        hangAlertShown = true;
        hideMd3LoadingOverlay();
        runOnUiThread(() -> {
            if (isFinishing() || isDestroyed() || hangOverlay != null) return;
            boolean en = isEnglishLang();
            android.widget.LinearLayout box = new android.widget.LinearLayout(this);
            box.setOrientation(android.widget.LinearLayout.VERTICAL);
            box.setGravity(android.view.Gravity.CENTER);
            int pad = (int) (28 * getResources().getDisplayMetrics().density);
            box.setPadding(pad, pad, pad, pad);
            box.setBackgroundColor(0xEE141218);
            box.setClickable(true);
            box.setFocusable(true);

            android.widget.TextView title = new android.widget.TextView(this);
            title.setText(en ? "Page not responding" : "Trang không phản hồi");
            title.setTextColor(0xFFFFFFFF);
            title.setTextSize(20f);
            applyFontToView(title, true);
            title.setGravity(android.view.Gravity.CENTER);

            android.widget.TextView desc = new android.widget.TextView(this);
            desc.setText(en
                    ? "The app waited over 15 seconds without receiving a response from the web page."
                    : "Ứng dụng đã chờ quá 15 giây nhưng không nhận được phản hồi từ trang web.");
            desc.setTextColor(0xFFD0C9DC);
            desc.setTextSize(14f);
            applyFontToView(desc, false);
            desc.setGravity(android.view.Gravity.CENTER);
            android.widget.LinearLayout.LayoutParams descLp = new android.widget.LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            descLp.topMargin = (int) (10 * getResources().getDisplayMetrics().density);
            descLp.bottomMargin = (int) (22 * getResources().getDisplayMetrics().density);
            desc.setLayoutParams(descLp);

            android.widget.LinearLayout actionsRow = new android.widget.LinearLayout(this);
            actionsRow.setOrientation(android.widget.LinearLayout.HORIZONTAL);
            actionsRow.setGravity(android.view.Gravity.CENTER);

            int btnPadH = (int) (24 * getResources().getDisplayMetrics().density);
            int btnPadV = (int) (12 * getResources().getDisplayMetrics().density);

            android.widget.Button waitBtn = new android.widget.Button(this);
            waitBtn.setText(en ? "Wait" : "Chờ");
            waitBtn.setAllCaps(false);
            waitBtn.setTextColor(0xFFE6E0E9);
            waitBtn.setTextSize(15f);
            applyFontToView(waitBtn, true);
            android.graphics.drawable.GradientDrawable waitBg = new android.graphics.drawable.GradientDrawable();
            waitBg.setColor(0xFF332D41);
            waitBg.setCornerRadius(999f);
            waitBtn.setBackground(pillRipple(waitBg, 0x33FFFFFF));
            pillReset(waitBtn);
            waitBtn.setPadding(btnPadH, btnPadV, btnPadH, btnPadV);
            waitBtn.setOnClickListener(v -> {
                hangAlertShown = false;
                hideUnresponsiveDialog();
                showMd3LoadingOverlay();
                pingHandler.removeCallbacks(loadTimeoutRunnable);
                pingHandler.removeCallbacks(pingTimeoutRunnable);
                pingHandler.postDelayed(pageReady ? pingTimeoutRunnable : loadTimeoutRunnable, pageReady ? PING_TIMEOUT_MS : AUTO_RELOAD_TIMEOUT_MS);
                if (pageReady) callJs("window.__androidPing&&window.__androidPing()");
            });
            android.widget.LinearLayout.LayoutParams waitLp = new android.widget.LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            waitLp.rightMargin = (int) (12 * getResources().getDisplayMetrics().density);
            waitBtn.setLayoutParams(waitLp);

            android.widget.Button restartBtn = new android.widget.Button(this);
            restartBtn.setText(en ? "Restart WebView" : "Khởi động lại WebView");
            restartBtn.setAllCaps(false);
            restartBtn.setTextColor(0xFF1C1B1F);
            restartBtn.setTextSize(15f);
            applyFontToView(restartBtn, true);
            android.graphics.drawable.GradientDrawable bg = new android.graphics.drawable.GradientDrawable();
            bg.setColor(0xFFD0BCFF);
            bg.setCornerRadius(999f);
            restartBtn.setBackground(pillRipple(bg, 0x33000000));
            pillReset(restartBtn);
            restartBtn.setPadding(btnPadH, btnPadV, btnPadH, btnPadV);
            restartBtn.setOnClickListener(v -> restartWebView());

            actionsRow.addView(waitBtn);
            actionsRow.addView(restartBtn);

            box.addView(title);
            box.addView(desc);
            box.addView(actionsRow);
            hangOverlay = box;
            root.addView(hangOverlay, new FrameLayout.LayoutParams(-1, -1));
        });
    }

    /** Nền bo tròn hoàn toàn + hiệu ứng ripple cũng bo theo, thay cho nền mặc định của Button. */
    private android.graphics.drawable.Drawable pillRipple(android.graphics.drawable.GradientDrawable bg, int rippleColor) {
        android.graphics.drawable.GradientDrawable mask = new android.graphics.drawable.GradientDrawable();
        mask.setColor(0xFFFFFFFF);
        mask.setCornerRadius(999f);
        return new android.graphics.drawable.RippleDrawable(
                android.content.res.ColorStateList.valueOf(rippleColor), bg, mask);
    }

    /** Bỏ độ cao/viền mặc định của Button để hình viên thuốc không bị méo. */
    private void pillReset(android.widget.Button b) {
        b.setMinHeight(0); b.setMinimumHeight(0); b.setMinWidth(0); b.setMinimumWidth(0);
        b.setStateListAnimator(null);
        b.setElevation(0f);
        b.setSingleLine(true);
    }

    private void hideUnresponsiveDialog() {
        runOnUiThread(() -> {
            if (hangOverlay != null) {
                root.removeView(hangOverlay);
                hangOverlay = null;
            }
        });
    }

    /** Ngắt WebView treo rồi dựng WebView mới; nếu đã thử recreate mà vẫn treo thì khởi động lại hẳn tiến trình app. */
    private void restartWebView() {
        hangAlertShown = false;
        hideUnresponsiveDialog();
        pingHandler.removeCallbacks(loadTimeoutRunnable);
        pingHandler.removeCallbacks(pingTimeoutRunnable);
        pingHandler.removeCallbacks(blankCheckRunnable);
        autoRecoveries = 0;
        if (recreateTriedAfterHang) {
            recreateTriedAfterHang = false;
            keepPlaybackOnRecreate = false;
            restartApp();
            return;
        }
        recreateTriedAfterHang = true;
        keepPlaybackOnRecreate = true;
        destroyWebViewForSelfDestruct();
        try { recreate(); } catch (Throwable t) { keepPlaybackOnRecreate = false; restartApp(); }
    }

    private void restartApp() {
        pingHandler.removeCallbacks(loadTimeoutRunnable);
        pingHandler.removeCallbacks(pingTimeoutRunnable);
        try {
            Intent intent = getPackageManager().getLaunchIntentForPackage(getPackageName());
            if (intent != null) {
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
                startActivity(intent);
            }
        } catch (Throwable ignored) {}
        finish();
        android.os.Process.killProcess(android.os.Process.myPid());
    }

    private int themeColor = 0xFF1C1B1F;

    // WebView tràn toàn màn hình (vẽ cả sau thanh trạng thái / điều hướng); trang tự chừa khoảng theo getFrameMetrics().
    private boolean edgeToEdge;
    private final int[] frameInsets = new int[2]; // trên, dưới (px)

    private void applyEdgeToEdge() {
        if (Build.VERSION.SDK_INT < 35) {
            getWindow().setStatusBarColor(edgeToEdge ? Color.TRANSPARENT : themeColor);
            getWindow().setNavigationBarColor(edgeToEdge ? Color.TRANSPARENT : themeColor);
            if (customView == null) getWindow().getDecorView().setSystemUiVisibility(barFlags());
        }
        if (Build.VERSION.SDK_INT >= 29) getWindow().setNavigationBarContrastEnforced(!edgeToEdge);
        if (root != null && customView == null) androidx.core.view.ViewCompat.requestApplyInsets(root);
    }

    // Icon thanh hệ thống theo vùng hình nền phía sau: "light" = nền sáng (icon tối), "dark" = nền tối, "" = theo theme
    private String barTop = "", barBottom = "";

    private void applyBarIcons() {
        double lum = (0.299 * ((themeColor >> 16) & 255) + 0.587 * ((themeColor >> 8) & 255) + 0.114 * (themeColor & 255)) / 255.0;
        try {
            androidx.core.view.WindowInsetsControllerCompat ctrl =
                    androidx.core.view.WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
            if (ctrl != null) {
                ctrl.setAppearanceLightStatusBars(barTop.isEmpty() ? lum > 0.6 : barTop.equals("light"));
                ctrl.setAppearanceLightNavigationBars(barBottom.isEmpty() ? lum > 0.6 : barBottom.equals("light"));
            }
        } catch (Throwable ignored) {}
    }

    private void pushFrameInsets() {
        if (web != null) web.post(() -> web.evaluateJavascript("window.__onFrameInsets&&window.__onFrameInsets()", null));
    }

    private void updateFrameInsets(int top, int bottom) {
        if (frameInsets[0] == top && frameInsets[1] == bottom) return;
        frameInsets[0] = top; frameInsets[1] = bottom;
        pushFrameInsets();
    }

    private int barFlags() {
        double lum = (0.299 * ((themeColor >> 16) & 255) + 0.587 * ((themeColor >> 8) & 255) + 0.114 * (themeColor & 255)) / 255.0;
        int f = View.SYSTEM_UI_FLAG_VISIBLE;
        if (edgeToEdge) f |= View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION;
        if (lum > 0.6) {
            f |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        }
        return f;
    }

    /** Khung app (thanh trạng thái, thanh điều hướng, nền WebView) ăn theo màu accent của trang, tương thích Edge-to-Edge SDK 35-37. */
    void applyTheme(int c) {
        final int newColor = 0xFF000000 | c;
        if (edgeToEdge && newColor == themeColor) return;   // không làm gì thừa -> không khựng
        themeColor = newColor;
        if (edgeToEdge) {
            // Tràn viền: màu thanh trạng thái / nút điều hướng do WebView vẽ (lớp phủ trong trang), khung native để trong suốt
            // và KHÔNG đổi màu / không relayout nữa -> hết khựng khi đổi màu chủ đạo. Chỉ cập nhật màu icon thanh hệ thống.
            applyBarIcons();
            return;
        }
        if (Build.VERSION.SDK_INT < 35) {
            getWindow().setStatusBarColor(themeColor);
            getWindow().setNavigationBarColor(themeColor);
        }
        if (root != null) root.setBackgroundColor(themeColor);
        if (web != null) web.setBackgroundColor(themeColor);
        double lum = (0.299 * ((themeColor >> 16) & 255) + 0.587 * ((themeColor >> 8) & 255) + 0.114 * (themeColor & 255)) / 255.0;
        boolean lightBars = lum > 0.6;
        try {
            androidx.core.view.WindowInsetsControllerCompat ctrl =
                    androidx.core.view.WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
            if (ctrl != null) {
                ctrl.setAppearanceLightStatusBars(lightBars);
                ctrl.setAppearanceLightNavigationBars(lightBars);
            }
        } catch (Throwable ignored) {}
        if (Build.VERSION.SDK_INT < 35 && customView == null) {
            getWindow().getDecorView().setSystemUiVisibility(barFlags());
        }
        if (edgeToEdge) applyEdgeToEdge();
        if (!barTop.isEmpty() || !barBottom.isEmpty()) applyBarIcons();
    }

    private void hideBars(boolean hide) {
        try {
            androidx.core.view.WindowInsetsControllerCompat ctrl =
                    androidx.core.view.WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
            if (ctrl != null) {
                ctrl.setSystemBarsBehavior(androidx.core.view.WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                if (hide) ctrl.hide(androidx.core.view.WindowInsetsCompat.Type.systemBars());
                else ctrl.show(androidx.core.view.WindowInsetsCompat.Type.systemBars());
            }
        } catch (Throwable ignored) {}
        if (Build.VERSION.SDK_INT < 35) {
            getWindow().getDecorView().setSystemUiVisibility(hide
                    ? View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                      | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                    : barFlags());
        }
        if (root != null) {
            if (hide) root.setPadding(0, 0, 0, 0);
            else androidx.core.view.ViewCompat.requestApplyInsets(root);
        }
    }

    private boolean isOnline() {
        ConnectivityManager cm = (ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE);
        return cm != null && cm.getActiveNetworkInfo() != null && cm.getActiveNetworkInfo().isConnected();
    }

    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        setIntent(i);
        handleIntent(i);
    }

    private static final String MANAGED_SOUNDS_PREFS = "managed_sounds";
    private static final java.util.concurrent.atomic.AtomicBoolean cleaningManagedSounds = new java.util.concurrent.atomic.AtomicBoolean(false);
    private volatile long lastManagedSoundCleanupAt = 0L;
    private android.database.ContentObserver systemSoundObserver;

    private static boolean isManagedSoundAlbum(String album) {
        if (album == null) return false;
        String a = album.trim();
        return a.startsWith("Media Player Ringtone")
                || a.startsWith("Media Player Notification")
                || a.startsWith("Media Player Alarm");
    }

    private java.util.Set<String> loadManagedSoundKeys() {
        java.util.Set<String> keys = new java.util.HashSet<>();
        try {
            String raw = getSharedPreferences(MANAGED_SOUNDS_PREFS, MODE_PRIVATE).getString("items", "[]");
            JSONArray arr = new JSONArray(raw == null || raw.isEmpty() ? "[]" : raw);
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.optJSONObject(i);
                if (o == null) continue;
                String p = o.optString("path", "").trim();
                String u = o.optString("uri", "").trim();
                if (!p.isEmpty()) keys.add("p:" + p.toLowerCase(java.util.Locale.US));
                if (!u.isEmpty()) keys.add("u:" + u.toLowerCase(java.util.Locale.US));
                long mid = parseMediaStoreId(u);
                if (mid >= 0) keys.add("id:" + mid);
            }
        } catch (Throwable ignored) {}
        return keys;
    }

    private static long parseMediaStoreId(String uriStr) {
        if (uriStr == null || uriStr.isEmpty()) return -1L;
        try {
            return android.content.ContentUris.parseId(Uri.parse(uriStr));
        } catch (Throwable ignored) {
            return -1L;
        }
    }

    private static boolean isManagedSoundTracked(java.util.Set<String> keys, String path, String uriStr, long mediaId) {
        if (keys == null || keys.isEmpty()) return false;
        if (mediaId >= 0 && keys.contains("id:" + mediaId)) return true;
        if (path != null && !path.isEmpty() && keys.contains("p:" + path.toLowerCase(java.util.Locale.US))) return true;
        if (uriStr != null && !uriStr.isEmpty() && keys.contains("u:" + uriStr.toLowerCase(java.util.Locale.US))) return true;
        return false;
    }

    static void recordManagedSound(Context ctx, String typeLabel, int rtType, String soundId, String albumTag, Uri outUri, String outPath) {
        if (ctx == null) return;
        try {
            android.content.SharedPreferences sp = ctx.getSharedPreferences(MANAGED_SOUNDS_PREFS, MODE_PRIVATE);
            String raw = sp.getString("items", "[]");
            JSONArray arr = new JSONArray(raw == null || raw.isEmpty() ? "[]" : raw);
            JSONObject item = new JSONObject();
            item.put("type", typeLabel);
            item.put("rtType", rtType);
            item.put("id", soundId);
            item.put("album", albumTag);
            item.put("uri", outUri != null ? outUri.toString() : "");
            item.put("path", outPath != null ? outPath : "");
            item.put("createdAt", System.currentTimeMillis());
            arr.put(item);
            sp.edit().putString("items", arr.toString()).apply();
        } catch (Throwable ignored) {}
    }

    private static byte[] buildId3TalbFrame(String albumTag, boolean v24) {
        byte[] textBytes;
        byte[] payload;
        if (v24) {
            textBytes = albumTag.getBytes(java.nio.charset.StandardCharsets.UTF_8);
            payload = new byte[1 + textBytes.length];
            payload[0] = 0x03; // UTF-8
            System.arraycopy(textBytes, 0, payload, 1, textBytes.length);
        } else {
            textBytes = albumTag.getBytes(java.nio.charset.StandardCharsets.UTF_16LE);
            payload = new byte[3 + textBytes.length];
            payload[0] = 0x01; // UTF-16 with BOM
            payload[1] = (byte) 0xFF;
            payload[2] = (byte) 0xFE;
            System.arraycopy(textBytes, 0, payload, 3, textBytes.length);
        }
        int sz = payload.length;
        byte[] frame = new byte[10 + sz];
        frame[0] = 'T'; frame[1] = 'A'; frame[2] = 'L'; frame[3] = 'B';
        if (v24) {
            frame[4] = (byte) ((sz >> 21) & 0x7F);
            frame[5] = (byte) ((sz >> 14) & 0x7F);
            frame[6] = (byte) ((sz >> 7) & 0x7F);
            frame[7] = (byte) (sz & 0x7F);
        } else {
            frame[4] = (byte) ((sz >>> 24) & 0xFF);
            frame[5] = (byte) ((sz >>> 16) & 0xFF);
            frame[6] = (byte) ((sz >>> 8) & 0xFF);
            frame[7] = (byte) (sz & 0xFF);
        }
        frame[8] = 0; frame[9] = 0;
        System.arraycopy(payload, 0, frame, 10, sz);
        return frame;
    }

    private static int readFullyBytes(InputStream in, byte[] dst, int off, int len) throws java.io.IOException {
        int total = 0;
        while (total < len) {
            int r = in.read(dst, off + total, len - total);
            if (r < 0) break;
            total += r;
        }
        return total;
    }

    private static boolean isLikelyRawMp3(byte[] buf, int len) {
        if (buf == null || len < 4) return false;
        if (len >= 8 && buf[4] == 'f' && buf[5] == 't' && buf[6] == 'y' && buf[7] == 'p') return false;
        if (buf[0] == 'O' && buf[1] == 'g' && buf[2] == 'g' && buf[3] == 'S') return false;
        if (buf[0] == 'f' && buf[1] == 'L' && buf[2] == 'a' && buf[3] == 'C') return false;
        if (buf[0] == 'R' && buf[1] == 'I' && buf[2] == 'F' && buf[3] == 'F') return false;
        if (buf[0] == 'F' && buf[1] == 'O' && buf[2] == 'R' && buf[3] == 'M') return false;
        int b0 = buf[0] & 0xFF, b1 = buf[1] & 0xFF, b2 = buf[2] & 0xFF, b3 = buf[3] & 0xFF;
        if (b0 == 0x1A && b1 == 0x45 && b2 == 0xDF && b3 == 0xA3) return false;
        if (b0 == 0x30 && b1 == 0x26 && b2 == 0xB2 && b3 == 0x75) return false;
        int i = 0;
        int limit = Math.min(len - 4, 512);
        while (i < limit && buf[i] == 0) i++;
        if (i >= limit) return false;
        int h0 = buf[i] & 0xFF, h1 = buf[i + 1] & 0xFF, h2 = buf[i + 2] & 0xFF;
        if (h0 == 0xFF && (h1 & 0xF6) == 0xF0) return false; // ADTS AAC
        if (h0 == 0xFF && (h1 & 0xE0) == 0xE0) {
            int ver = (h1 >> 3) & 3;
            int layer = (h1 >> 1) & 3;
            int bi = (h2 >> 4) & 0xF;
            int ri = (h2 >> 2) & 3;
            return ver != 1 && layer != 0 && bi != 0 && bi != 15 && ri != 3;
        }
        return false;
    }

    /** Sao chép tệp âm thanh sang đích; nếu đúng là MP3 thì ghi khung ID3v2 TALB = albumTag để MediaStore và các app khác nhận đúng Album. */
    static long copySoundStreamWithAlbum(InputStream in, java.io.OutputStream os, String albumTag, boolean isMp3) throws java.io.IOException {
        byte[] buf = new byte[65536];
        long total = 0L;
        if (!isMp3 || albumTag == null || albumTag.isEmpty()) {
            int r;
            while ((r = in.read(buf)) != -1) { os.write(buf, 0, r); total += r; }
            os.flush();
            return total;
        }
        byte[] hdr = new byte[10];
        int hRead = readFullyBytes(in, hdr, 0, 10);
        if (hRead < 10) {
            if (hRead > 0) { os.write(hdr, 0, hRead); total += hRead; }
            os.flush();
            return total;
        }
        if (hdr[0] == 'I' && hdr[1] == 'D' && hdr[2] == '3') {
            int ver = hdr[3] & 0xFF;
            int rev = hdr[4] & 0xFF;
            int flags = hdr[5] & 0xFF;
            boolean syncSafeOk = ((hdr[6] | hdr[7] | hdr[8] | hdr[9]) & 0x80) == 0;
            int tagSize = ((hdr[6] & 0x7F) << 21) | ((hdr[7] & 0x7F) << 14) | ((hdr[8] & 0x7F) << 7) | (hdr[9] & 0x7F);
            if (syncSafeOk && (ver == 3 || ver == 4) && (flags & 0xC0) == 0 && tagSize >= 0 && tagSize <= 16 * 1024 * 1024) {
                byte[] tagBody = new byte[tagSize];
                int bodyRead = readFullyBytes(in, tagBody, 0, tagSize);
                if (bodyRead == tagSize) {
                    boolean v24 = (ver == 4);
                    byte[] ftr = null;
                    int fRead = 0;
                    if (v24 && (flags & 0x10) != 0) {
                        ftr = new byte[10];
                        fRead = readFullyBytes(in, ftr, 0, 10);
                    }
                    java.io.ByteArrayOutputStream kept = new java.io.ByteArrayOutputStream(tagSize + 128);
                    int pos = 0;
                    while (pos + 10 <= tagBody.length) {
                        if (tagBody[pos] == 0) break;
                        boolean validId = true;
                        for (int k = 0; k < 4; k++) {
                            int ch = tagBody[pos + k] & 0xFF;
                            if (!((ch >= 'A' && ch <= 'Z') || (ch >= '0' && ch <= '9'))) { validId = false; break; }
                        }
                        if (!validId) break;
                        int fsize = v24
                                ? (((tagBody[pos + 4] & 0x7F) << 21) | ((tagBody[pos + 5] & 0x7F) << 14) | ((tagBody[pos + 6] & 0x7F) << 7) | (tagBody[pos + 7] & 0x7F))
                                : (((tagBody[pos + 4] & 0xFF) << 24) | ((tagBody[pos + 5] & 0xFF) << 16) | ((tagBody[pos + 6] & 0xFF) << 8) | (tagBody[pos + 7] & 0xFF));
                        if (fsize < 0 || pos + 10 + fsize > tagBody.length) break;
                        boolean isTalb = tagBody[pos] == 'T' && tagBody[pos + 1] == 'A' && tagBody[pos + 2] == 'L' && tagBody[pos + 3] == 'B';
                        if (!isTalb) kept.write(tagBody, pos, 10 + fsize);
                        pos += 10 + fsize;
                    }
                    kept.write(buildId3TalbFrame(albumTag, v24));
                    byte[] newBody = kept.toByteArray();
                    int nsz = newBody.length;
                    byte[] newHdr = new byte[]{
                            'I', 'D', '3', (byte) ver, (byte) rev, 0,
                            (byte) ((nsz >> 21) & 0x7F), (byte) ((nsz >> 14) & 0x7F),
                            (byte) ((nsz >> 7) & 0x7F), (byte) (nsz & 0x7F)
                    };
                    os.write(newHdr); total += newHdr.length;
                    os.write(newBody); total += newBody.length;
                    if (ftr != null && fRead > 0 && !(fRead == 10 && ftr[0] == '3' && ftr[1] == 'D' && ftr[2] == 'I')) {
                        os.write(ftr, 0, fRead); total += fRead;
                    }
                    int r;
                    while ((r = in.read(buf)) != -1) { os.write(buf, 0, r); total += r; }
                    os.flush();
                    return total;
                }
                os.write(hdr, 0, hRead); total += hRead;
                if (bodyRead > 0) { os.write(tagBody, 0, bodyRead); total += bodyRead; }
                int r;
                while ((r = in.read(buf)) != -1) { os.write(buf, 0, r); total += r; }
                os.flush();
                return total;
            }
            os.write(hdr, 0, hRead); total += hRead;
            int r;
            while ((r = in.read(buf)) != -1) { os.write(buf, 0, r); total += r; }
            os.flush();
            return total;
        }
        // Không có ID3v2 ở đầu: chỉ chèn ID3v2.3 nếu dữ liệu thực sự là MPEG audio (tránh làm hỏng M4A/AAC/OGG/FLAC/WAV bị đặt sai đuôi)
        byte[] peek = new byte[1024];
        System.arraycopy(hdr, 0, peek, 0, hRead);
        int extra = readFullyBytes(in, peek, hRead, peek.length - hRead);
        int peekLen = hRead + extra;
        if (isLikelyRawMp3(peek, peekLen)) {
            byte[] talb = buildId3TalbFrame(albumTag, false);
            int padLen = 128;
            int nsz = talb.length + padLen;
            byte[] newHdr = new byte[]{
                    'I', 'D', '3', 3, 0, 0,
                    (byte) ((nsz >> 21) & 0x7F), (byte) ((nsz >> 14) & 0x7F),
                    (byte) ((nsz >> 7) & 0x7F), (byte) (nsz & 0x7F)
            };
            os.write(newHdr); total += newHdr.length;
            os.write(talb); total += talb.length;
            os.write(new byte[padLen]); total += padLen;
        }
        os.write(peek, 0, peekLen); total += peekLen;
        int r;
        while ((r = in.read(buf)) != -1) { os.write(buf, 0, r); total += r; }
        os.flush();
        return total;
    }

    /** Kiểm tra âm thanh mặc định của hệ thống; tự xóa các tệp âm thanh do Media Player tạo ra nếu không còn được đặt làm mặc định nữa. */
    private void cleanupUnusedManagedSoundsAsync() {
        cleanupUnusedManagedSoundsAsync(false);
    }

    private void cleanupUnusedManagedSoundsAsync(boolean bypassCooldown) {
        long now = android.os.SystemClock.elapsedRealtime();
        if (!bypassCooldown && now - lastManagedSoundCleanupAt < 1200L) return;
        lastManagedSoundCleanupAt = now;
        new Thread(() -> cleanupUnusedManagedSoundsSync(this, null), "cleanup-sounds").start();
    }

    private void registerSystemSoundObserver() {
        if (systemSoundObserver != null) return;
        try {
            systemSoundObserver = new android.database.ContentObserver(pingHandler) {
                @Override
                public void onChange(boolean selfChange, Uri uri) {
                    pingHandler.postDelayed(() -> cleanupUnusedManagedSoundsAsync(true), 450L);
                }
            };
            android.content.ContentResolver cr = getContentResolver();
            Uri[] targets = new Uri[]{
                    android.provider.Settings.System.getUriFor(android.provider.Settings.System.RINGTONE),
                    android.provider.Settings.System.getUriFor(android.provider.Settings.System.NOTIFICATION_SOUND),
                    android.provider.Settings.System.getUriFor(android.provider.Settings.System.ALARM_ALERT)
            };
            for (Uri tu : targets) {
                if (tu != null) {
                    try { cr.registerContentObserver(tu, true, systemSoundObserver); } catch (Throwable ignored) {}
                }
            }
        } catch (Throwable ignored) {}
    }

    private void unregisterSystemSoundObserver() {
        if (systemSoundObserver == null) return;
        try { getContentResolver().unregisterContentObserver(systemSoundObserver); } catch (Throwable ignored) {}
        systemSoundObserver = null;
    }

    private static long extractAudioIdFromUri(Uri u) {
        if (u == null) return -1L;
        String s = u.toString();
        long directId = parseMediaStoreId(s);
        if (directId >= 0) return directId;
        try {
            java.util.List<String> segs = u.getPathSegments();
            if (segs != null && !segs.isEmpty()) {
                for (int i = segs.size() - 1; i >= 0; i--) {
                    String seg = segs.get(i);
                    if (seg != null && seg.matches("\\d+")) {
                        return Long.parseLong(seg);
                    }
                }
            }
        } catch (Throwable ignored) {}
        return -1L;
    }

    private static String resolveDefaultSoundUriString(Context ctx, int rtType) {
        try {
            Uri u = android.media.RingtoneManager.getActualDefaultRingtoneUri(ctx, rtType);
            if (u != null) return u.toString();
        } catch (Throwable ignored) {}
        String settingKey = (rtType == android.media.RingtoneManager.TYPE_NOTIFICATION)
                ? android.provider.Settings.System.NOTIFICATION_SOUND
                : ((rtType == android.media.RingtoneManager.TYPE_ALARM)
                ? android.provider.Settings.System.ALARM_ALERT
                : android.provider.Settings.System.RINGTONE);
        try {
            String raw = android.provider.Settings.System.getString(ctx.getContentResolver(), settingKey);
            return raw == null ? "" : raw.trim();
        } catch (Throwable ignored) {
            return "";
        }
    }

    private static void collectActiveSystemSounds(Context ctx, java.util.Set<String> activeUris,
                                                 java.util.Set<Long> activeIds, java.util.Set<String> activePaths) {
        final int[] types = {
                android.media.RingtoneManager.TYPE_RINGTONE,
                android.media.RingtoneManager.TYPE_NOTIFICATION,
                android.media.RingtoneManager.TYPE_ALARM
        };
        for (int rt : types) {
            try {
                String uStr = resolveDefaultSoundUriString(ctx, rt);
                if (uStr.isEmpty() || "null".equalsIgnoreCase(uStr)) continue;
                String low = uStr.toLowerCase(java.util.Locale.US);
                activeUris.add(low);
                int qIdx = low.indexOf('?');
                if (qIdx > 0) activeUris.add(low.substring(0, qIdx));
                Uri u = Uri.parse(uStr);
                long mid = extractAudioIdFromUri(u);
                if (mid >= 0) activeIds.add(mid);
                String p = resolveUriPathSimple(ctx, u);
                if (p != null && !p.isEmpty() && !p.startsWith("content://")) {
                    activePaths.add(p.toLowerCase(java.util.Locale.US));
                }
            } catch (Throwable ignored) {}
        }
    }

    private static boolean isSoundEntryStillActive(String uStr, String pStr, long mid,
                                                   java.util.Set<String> activeUris,
                                                   java.util.Set<Long> activeIds,
                                                   java.util.Set<String> activePaths) {
        String lowU = uStr == null ? "" : uStr.trim().toLowerCase(java.util.Locale.US);
        String baseU = lowU;
        int qIdx = baseU.indexOf('?');
        if (qIdx > 0) baseU = baseU.substring(0, qIdx);
        long resolvedMid = mid >= 0 ? mid : extractAudioIdFromUri(lowU.isEmpty() ? null : Uri.parse(lowU));
        return (!lowU.isEmpty() && (activeUris.contains(lowU) || activeUris.contains(baseU)))
                || (resolvedMid >= 0 && activeIds.contains(resolvedMid))
                || (pStr != null && !pStr.isEmpty() && activePaths.contains(pStr.trim().toLowerCase(java.util.Locale.US)));
    }

    static void cleanupUnusedManagedSoundsSync(Context ctx, String skipSoundId) {
        if (ctx == null || !cleaningManagedSounds.compareAndSet(false, true)) return;
        try {
            java.util.Set<String> activeUris = new java.util.HashSet<>();
            java.util.Set<Long> activeIds = new java.util.HashSet<>();
            java.util.Set<String> activePaths = new java.util.HashSet<>();
            collectActiveSystemSounds(ctx, activeUris, activeIds, activePaths);

            android.content.ContentResolver cr = ctx.getContentResolver();
            android.content.SharedPreferences sp = ctx.getSharedPreferences(MANAGED_SOUNDS_PREFS, MODE_PRIVATE);
            String raw = sp.getString("items", "[]");
            JSONArray arr = new JSONArray(raw == null || raw.isEmpty() ? "[]" : raw);
            JSONArray kept = new JSONArray();
            long nowWall = System.currentTimeMillis();
            boolean changed = false;

            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.optJSONObject(i);
                if (o == null) continue;
                String sid = o.optString("id", "");
                String uStr = o.optString("uri", "");
                String pStr = o.optString("path", "");
                long createdAt = o.optLong("createdAt", 0L);
                long mid = extractAudioIdFromUri(uStr.isEmpty() ? null : Uri.parse(uStr));

                boolean isFresh = (skipSoundId != null && skipSoundId.equals(sid)) || (nowWall - createdAt < 4000L);
                boolean isActive = isSoundEntryStillActive(uStr, pStr, mid, activeUris, activeIds, activePaths);

                if (isFresh || isActive) {
                    kept.put(o);
                } else {
                    changed = true;
                    deleteManagedSoundEntry(cr, uStr, pStr);
                }
            }
            if (changed) {
                sp.edit().putString("items", kept.toString()).apply();
            }

            // Quét thêm MediaStore để dọn các tệp mồ côi mang Album "Media Player <loại> <ID>" (vd. sau khi cài lại app)
            try {
                android.net.Uri audioUri = android.provider.MediaStore.Audio.Media.EXTERNAL_CONTENT_URI;
                String[] proj = new String[]{
                        android.provider.MediaStore.Audio.Media._ID,
                        android.provider.MediaStore.Audio.Media.DATA,
                        android.provider.MediaStore.Audio.Media.ALBUM
                };
                String sel = android.provider.MediaStore.Audio.Media.ALBUM + " LIKE 'Media Player Ringtone %' OR "
                        + android.provider.MediaStore.Audio.Media.ALBUM + " LIKE 'Media Player Notification %' OR "
                        + android.provider.MediaStore.Audio.Media.ALBUM + " LIKE 'Media Player Alarm %'";
                try (Cursor c = cr.query(audioUri, proj, sel, null, null)) {
                    if (c != null) {
                        int idCol = c.getColumnIndex(android.provider.MediaStore.Audio.Media._ID);
                        int dataCol = c.getColumnIndex(android.provider.MediaStore.Audio.Media.DATA);
                        int albCol = c.getColumnIndex(android.provider.MediaStore.Audio.Media.ALBUM);
                        while (c.moveToNext()) {
                            long mid = idCol >= 0 ? c.getLong(idCol) : -1L;
                            String pStr = dataCol >= 0 ? c.getString(dataCol) : "";
                            String alb = albCol >= 0 ? c.getString(albCol) : "";
                            if (!isManagedSoundAlbum(alb)) continue;
                            if (skipSoundId != null && alb.endsWith(skipSoundId)) continue;
                            Uri itemUri = mid >= 0 ? android.content.ContentUris.withAppendedId(audioUri, mid) : null;
                            String uStr = itemUri != null ? itemUri.toString() : "";
                            if (!isSoundEntryStillActive(uStr, pStr, mid, activeUris, activeIds, activePaths)) {
                                deleteManagedSoundEntry(cr, uStr, pStr);
                            }
                        }
                    }
                }
            } catch (Throwable ignored) {}
        } catch (Throwable ignored) {
        } finally {
            cleaningManagedSounds.set(false);
        }
    }

    static String resolveUriPathSimple(Context ctx, Uri u) {
        if (ctx == null || u == null) return "";
        try {
            if ("file".equalsIgnoreCase(u.getScheme())) {
                String p = u.getPath();
                return p == null ? "" : p;
            }
            String[] proj = (Build.VERSION.SDK_INT >= 29)
                    ? new String[]{"_data", "relative_path", OpenableColumns.DISPLAY_NAME}
                    : new String[]{"_data", OpenableColumns.DISPLAY_NAME};
            try (Cursor c = ctx.getContentResolver().query(u, proj, null, null, null)) {
                if (c != null && c.moveToFirst()) {
                    int dataIdx = c.getColumnIndex("_data");
                    if (dataIdx >= 0 && !c.isNull(dataIdx)) {
                        String absPath = c.getString(dataIdx);
                        if (absPath != null && !absPath.trim().isEmpty()) return absPath.trim();
                    }
                    if (Build.VERSION.SDK_INT >= 29) {
                        int relIdx = c.getColumnIndex("relative_path");
                        int nameIdx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                        String rel = (relIdx >= 0 && !c.isNull(relIdx)) ? c.getString(relIdx) : "";
                        String disp = (nameIdx >= 0 && !c.isNull(nameIdx)) ? c.getString(nameIdx) : "";
                        if (rel != null && !rel.isEmpty()) return "/storage/emulated/0/" + rel + (disp != null ? disp : "");
                    }
                }
            }
        } catch (Throwable ignored) {}
        return "";
    }

    private static void deleteManagedSoundEntry(android.content.ContentResolver cr, String uriStr, String pathStr) {
        if (uriStr != null && !uriStr.isEmpty()) {
            try { cr.delete(Uri.parse(uriStr), null, null); } catch (Throwable ignored) {}
        }
        if (pathStr != null && !pathStr.isEmpty() && !pathStr.startsWith("content://")) {
            try {
                File f = pathStr.startsWith("file://") ? new File(Uri.parse(pathStr).getPath()) : new File(pathStr);
                if (f.exists()) f.delete();
            } catch (Throwable ignored) {}
        }
    }

    // ===== Chọn nhiều bài ở màn hình chính: chia sẻ / xóa trên máy =====
    private void setAsSoundImpl(final String id, final String loc, final String name, final String type) {
        new Thread(() -> {
            String err = null;
            try {
                if (!android.provider.Settings.System.canWrite(this)) throw new Exception("NO_PERMISSION");
                String path = resolvePathOf(id, loc);
                Uri src = (id == null || id.isEmpty()) ? null : served.get(id);
                File direct = null;
                if (path != null && !path.isEmpty() && !path.startsWith("content://")) {
                    try { File f = path.startsWith("file://") ? new File(Uri.parse(path).getPath()) : new File(path); if (f.isFile() && f.canRead()) direct = f; } catch (Throwable ignored) {}
                }
                if (direct == null && src == null && path != null && path.startsWith("content://")) src = Uri.parse(path);
                if (direct == null && src == null) throw new Exception("NOT_FOUND");
                String base = (name == null || name.trim().isEmpty()) ? (direct != null ? direct.getName() : "sound") : name.trim();
                if (base.lastIndexOf('.') < 1) base = base + ".mp3";
                base = base.replaceAll("[\\\\/:*?\"<>|]", "_");
                String lowBase = base.toLowerCase(java.util.Locale.US);
                String mime = guessAudioMime(lowBase);
                boolean isMp3 = lowBase.endsWith(".mp3") || "audio/mpeg".equalsIgnoreCase(mime);
                int rtType; String relDir; String typeLabel; boolean isRing = false, isNotif = false, isAlarm = false;
                if ("notification".equals(type)) { rtType = android.media.RingtoneManager.TYPE_NOTIFICATION; relDir = android.os.Environment.DIRECTORY_NOTIFICATIONS; typeLabel = "Notification"; isNotif = true; }
                else if ("alarm".equals(type)) { rtType = android.media.RingtoneManager.TYPE_ALARM; relDir = android.os.Environment.DIRECTORY_ALARMS; typeLabel = "Alarm"; isAlarm = true; }
                else { rtType = android.media.RingtoneManager.TYPE_RINGTONE; relDir = android.os.Environment.DIRECTORY_RINGTONES; typeLabel = "Ringtone"; isRing = true; }
                String soundId = String.valueOf(System.currentTimeMillis());
                String albumTag = "Media Player " + typeLabel + " " + soundId;
                String title = base.substring(0, base.lastIndexOf('.'));
                android.content.ContentResolver cr = getContentResolver();
                Uri out;
                String outPath = "";
                android.content.ContentValues cv = new android.content.ContentValues();
                cv.put(android.provider.MediaStore.MediaColumns.DISPLAY_NAME, base);
                cv.put(android.provider.MediaStore.MediaColumns.TITLE, title);
                cv.put(android.provider.MediaStore.MediaColumns.MIME_TYPE, mime);
                cv.put(android.provider.MediaStore.Audio.Media.IS_RINGTONE, isRing);
                cv.put(android.provider.MediaStore.Audio.Media.IS_NOTIFICATION, isNotif);
                cv.put(android.provider.MediaStore.Audio.Media.IS_ALARM, isAlarm);
                cv.put(android.provider.MediaStore.Audio.Media.IS_MUSIC, false);
                if (Build.VERSION.SDK_INT >= 29) {
                    cv.put(android.provider.MediaStore.MediaColumns.RELATIVE_PATH, relDir);
                    cv.put(android.provider.MediaStore.MediaColumns.IS_PENDING, 1);
                    // Xóa bản đã cài trước đó (cùng tên + cùng thư mục) để không bị trùng
                    try { cr.delete(android.provider.MediaStore.Audio.Media.EXTERNAL_CONTENT_URI,
                            android.provider.MediaStore.MediaColumns.DISPLAY_NAME + "=? AND " + android.provider.MediaStore.MediaColumns.RELATIVE_PATH + " LIKE ?",
                            new String[]{base, relDir + "%"}); } catch (Throwable ignored) {}
                    try {
                        android.content.ContentValues cvWithAlbum = new android.content.ContentValues(cv);
                        cvWithAlbum.put(android.provider.MediaStore.Audio.Media.ALBUM, albumTag);
                        out = cr.insert(android.provider.MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, cvWithAlbum);
                    } catch (Throwable ignored) {
                        out = cr.insert(android.provider.MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, cv);
                    }
                    if (out == null) throw new Exception("INSERT_FAILED");
                    long written;
                    try (InputStream in = direct != null ? new java.io.FileInputStream(direct) : cr.openInputStream(src);
                         java.io.OutputStream os = cr.openOutputStream(out, "w")) {
                        if (in == null || os == null) throw new Exception("IO");
                        written = copySoundStreamWithAlbum(in, os, albumTag, isMp3);
                    } catch (Throwable copyErr) {
                        try { cr.delete(out, null, null); } catch (Throwable ignored) {}
                        throw copyErr;
                    }
                    if (written <= 0) {
                        try { cr.delete(out, null, null); } catch (Throwable ignored) {}
                        throw new Exception("EMPTY");
                    }
                    android.content.ContentValues doneCv = new android.content.ContentValues();
                    doneCv.put(android.provider.MediaStore.MediaColumns.IS_PENDING, 0);
                    cr.update(out, doneCv, null, null);
                    outPath = resolveUriLocation(out);
                } else {
                    File dir = android.os.Environment.getExternalStoragePublicDirectory(relDir);
                    if (!dir.exists()) dir.mkdirs();
                    File dst = new File(dir, base);
                    long written;
                    try (InputStream in = direct != null ? new java.io.FileInputStream(direct) : cr.openInputStream(src);
                         FileOutputStream os = new FileOutputStream(dst)) {
                        if (in == null) throw new Exception("IO");
                        written = copySoundStreamWithAlbum(in, os, albumTag, isMp3);
                    } catch (Throwable copyErr) {
                        try { if (dst.exists()) dst.delete(); } catch (Throwable ignored) {}
                        throw copyErr;
                    }
                    if (written <= 0) {
                        try { if (dst.exists()) dst.delete(); } catch (Throwable ignored) {}
                        throw new Exception("EMPTY");
                    }
                    outPath = dst.getAbsolutePath();
                    try { cr.delete(android.provider.MediaStore.Audio.Media.getContentUriForPath(outPath),
                            android.provider.MediaStore.MediaColumns.DATA + "=?", new String[]{outPath}); } catch (Throwable ignored) {}
                    cv.put(android.provider.MediaStore.MediaColumns.DATA, outPath);
                    cv.put(android.provider.MediaStore.Audio.Media.ALBUM, albumTag);
                    out = cr.insert(android.provider.MediaStore.Audio.Media.getContentUriForPath(outPath), cv);
                    if (out == null) {
                        try { if (dst.exists()) dst.delete(); } catch (Throwable ignored) {}
                        throw new Exception("INSERT_FAILED");
                    }
                }
                android.media.RingtoneManager.setActualDefaultRingtoneUri(this, rtType, out);
                recordManagedSound(this, typeLabel, rtType, soundId, albumTag, out, outPath);
                cleanupUnusedManagedSoundsSync(this, soundId);
            } catch (Throwable t) {
                err = String.valueOf(t.getMessage() != null ? t.getMessage() : t);
            }
            JSONObject r = new JSONObject();
            try { r.put("ok", err == null); r.put("type", type == null ? "" : type); if (err != null) r.put("error", err); } catch (Throwable ignored) {}
            callJs("window.__onSetSoundResult&&__onSetSoundResult(" + r + ")");
        }, "set-sound").start();
    }

    private static final int REQ_DELETE_MEDIA = 77;
    private final List<Integer> delDoneKeys = new ArrayList<>();
    private final List<Integer> delPendingKeys = new ArrayList<>();
    private int delFailed = 0;

    private String resolvePathOf(String id, String loc) {
        String path = (id != null && !id.isEmpty()) ? servedLocations.get(id) : null;
        if ((path == null || path.isEmpty()) && loc != null && !loc.trim().isEmpty()) path = loc.trim();
        return path;
    }

    private String shareMany(final org.json.JSONArray arr) {
        new Thread(() -> {
            try {
                callJs("window.__onAndroidShareStatus&&window.__onAndroidShareStatus('preparing')");
                File dir = new File(getCacheDir(), "share");
                if (!dir.exists()) dir.mkdirs();
                File[] old = dir.listFiles();
                if (old != null) for (File of : old) { try { of.delete(); } catch (Throwable ignored) {} }
                ArrayList<Uri> out = new ArrayList<>();
                for (int n = 0; n < arr.length(); n++) {
                    JSONObject o = arr.getJSONObject(n);
                    String id = o.optString("id", ""), loc = o.optString("loc", "");
                    String path = resolvePathOf(id, loc);
                    Uri src = id.isEmpty() ? null : served.get(id);
                    if (src == null && path != null && (path.startsWith("content://") || path.startsWith("file://"))) { try { src = Uri.parse(path); } catch (Throwable ignored) {} }
                    File direct = null;
                    if (path != null && !path.isEmpty() && !path.startsWith("content://")) {
                        try { File f = path.startsWith("file://") ? new File(Uri.parse(path).getPath()) : new File(path); if (f.isFile() && f.canRead() && f.length() > 0) direct = f; } catch (Throwable ignored) {}
                    }
                    String nm = o.optString("name", "");
                    if (nm.trim().isEmpty()) nm = direct != null ? direct.getName() : (src != null ? displayName(src) : "media" + n + ".mp3");
                    nm = nm.replaceAll("[\\\\/:*?\"<>|]", "_");
                    File dst = new File(dir, (n + 1) + "_" + nm);
                    boolean copied = false;
                    try (InputStream in = direct != null ? new java.io.FileInputStream(direct) : (src != null ? getContentResolver().openInputStream(src) : null);
                         FileOutputStream os = new FileOutputStream(dst)) {
                        if (in != null) { byte[] buf = new byte[65536]; int r; while ((r = in.read(buf)) != -1) os.write(buf, 0, r); os.flush(); copied = dst.length() > 0; }
                    } catch (Throwable ignored) {}
                    if (copied) out.add(FileProvider.getUriForFile(this, getPackageName() + ".fp", dst));
                }
                if (out.isEmpty()) {
                    callJs("window.__onAndroidShareStatus&&window.__onAndroidShareStatus('error')");
                    callJs("window.showToast&&showToast(" + JSONObject.quote(isEnglishLang() ? "Could not read files to share" : "Không đọc được tệp để chia sẻ") + ")");
                    return;
                }
                final ArrayList<Uri> uris = out;
                runOnUiThread(() -> {
                    try {
                        Intent i = new Intent(uris.size() == 1 ? Intent.ACTION_SEND : Intent.ACTION_SEND_MULTIPLE);
                        i.setType("audio/*");
                        if (uris.size() == 1) i.putExtra(Intent.EXTRA_STREAM, uris.get(0)); else i.putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris);
                        android.content.ClipData cd = android.content.ClipData.newRawUri("", uris.get(0));
                        for (int k = 1; k < uris.size(); k++) cd.addItem(new android.content.ClipData.Item(uris.get(k)));
                        i.setClipData(cd);
                        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        Intent ch = Intent.createChooser(i, null);
                        ch.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        callJs("window.__onAndroidShareStatus&&window.__onAndroidShareStatus('done')");
                        startActivity(ch);
                    } catch (Exception e) {
                        callJs("window.__onAndroidShareStatus&&window.__onAndroidShareStatus('error')");
                    }
                });
            } catch (Throwable t) {
                callJs("window.__onAndroidShareStatus&&window.__onAndroidShareStatus('error')");
            }
        }, "share-many").start();
        return "";
    }

    private Uri mediaStoreUriForPath(String path) {
        if (path == null || path.isEmpty() || path.startsWith("content://")) return null;
        try (Cursor c = getContentResolver().query(android.provider.MediaStore.Files.getContentUri("external"),
                new String[]{android.provider.MediaStore.Files.FileColumns._ID},
                android.provider.MediaStore.Files.FileColumns.DATA + "=?", new String[]{path}, null)) {
            if (c != null && c.moveToFirst()) return android.content.ContentUris.withAppendedId(android.provider.MediaStore.Files.getContentUri("external"), c.getLong(0));
        } catch (Throwable ignored) {}
        return null;
    }

    private void deleteMany(final org.json.JSONArray arr) {
        new Thread(() -> {
            synchronized (delDoneKeys) { delDoneKeys.clear(); delPendingKeys.clear(); delFailed = 0; }
            ArrayList<Uri> needReq = new ArrayList<>();
            ArrayList<String> scanPaths = new ArrayList<>();
            for (int n = 0; n < arr.length(); n++) {
                try {
                    JSONObject o = arr.getJSONObject(n);
                    int k = o.optInt("k", n);
                    String id = o.optString("id", ""), loc = o.optString("loc", "");
                    String path = resolvePathOf(id, loc);
                    Uri u = id.isEmpty() ? null : served.get(id);
                    boolean ok = false;
                    if (path != null && !path.isEmpty() && !path.startsWith("content://")) {
                        try {
                            File f = path.startsWith("file://") ? new File(Uri.parse(path).getPath()) : new File(path);
                            if (!f.exists()) ok = true;
                            else if (f.delete()) { ok = true; scanPaths.add(f.getAbsolutePath()); }
                        } catch (Throwable ignored) {}
                    }
                    if (!ok && u != null) {
                        try { if (android.provider.DocumentsContract.isDocumentUri(this, u)) ok = android.provider.DocumentsContract.deleteDocument(getContentResolver(), u); } catch (Throwable ignored) {}
                        if (!ok && "content".equals(u.getScheme())) {
                            try { ok = getContentResolver().delete(u, null, null) > 0; } catch (Throwable ignored) {}
                        }
                    }
                    if (!ok && Build.VERSION.SDK_INT >= 30) {
                        Uri mu = (u != null && "media".equals(u.getAuthority())) ? u : mediaStoreUriForPath(path);
                        if (mu != null) { needReq.add(mu); synchronized (delDoneKeys) { delPendingKeys.add(k); } continue; }
                    }
                    synchronized (delDoneKeys) { if (ok) delDoneKeys.add(k); else delFailed++; }
                } catch (Throwable t) { synchronized (delDoneKeys) { delFailed++; } }
            }
            if (!scanPaths.isEmpty()) {
                try { android.media.MediaScannerConnection.scanFile(getApplicationContext(), scanPaths.toArray(new String[0]), null, null); } catch (Throwable ignored) {}
            }
            if (!needReq.isEmpty() && Build.VERSION.SDK_INT >= 30) {
                final ArrayList<Uri> reqUris = needReq;
                runOnUiThread(() -> {
                    try {
                        android.app.PendingIntent pi = android.provider.MediaStore.createDeleteRequest(getContentResolver(), reqUris);
                        startIntentSenderForResult(pi.getIntentSender(), REQ_DELETE_MEDIA, null, 0, 0, 0);
                    } catch (Throwable t) {
                        synchronized (delDoneKeys) { delFailed += delPendingKeys.size(); delPendingKeys.clear(); }
                        reportDelete();
                    }
                });
            } else {
                reportDelete();
            }
        }, "delete-many").start();
    }

    private void reportDelete() {
        JSONObject r = new JSONObject();
        try {
            org.json.JSONArray d = new org.json.JSONArray();
            synchronized (delDoneKeys) { for (int k : delDoneKeys) d.put(k); r.put("failed", delFailed); }
            r.put("deleted", d);
        } catch (Throwable ignored) {}
        callJs("window.__onNativeDeleteResult&&__onNativeDeleteResult(" + r + ")");
    }

    private volatile boolean pendingExternalOpen = false;
    private volatile long pendingStartMs = -1;      // từ sheet mini (QuickPlayActivity): bắt đầu từ vị trí này
    private volatile boolean pendingStartPlay = true;
    private volatile boolean pendingExpandPlayer = false;
    private volatile String pendingWidgetCmd = null;
    private View qpTransitionVeil = null;
    private final Runnable qpVeilFallback = this::dismissQpTransitionVeil;

    /** Hiện lớp phủ đồng màu với sheet QuickPlay rồi mờ dần sang giao diện Full Player (tránh hiệu ứng nhảy app). */
    private void showQpTransitionVeil(final int color) {
        runOnUiThread(() -> {
            if (isFinishing() || isDestroyed() || root == null) return;
            pingHandler.removeCallbacks(qpVeilFallback);
            if (qpTransitionVeil != null) {
                try { qpTransitionVeil.animate().cancel(); } catch (Throwable ignored) {}
                try { root.removeView(qpTransitionVeil); } catch (Throwable ignored) {}
                qpTransitionVeil = null;
            }
            View v = new View(this);
            v.setBackgroundColor(color != 0 ? (0xFF000000 | color) : themeColor);
            v.setAlpha(1f);
            v.setClickable(true);
            qpTransitionVeil = v;
            root.addView(v, new FrameLayout.LayoutParams(-1, -1));
            overridePendingTransition(0, 0);
            pingHandler.postDelayed(qpVeilFallback, 1200L);
        });
    }

    private void dismissQpTransitionVeil() {
        runOnUiThread(() -> {
            pingHandler.removeCallbacks(qpVeilFallback);
            final View v = qpTransitionVeil;
            if (v == null) return;
            qpTransitionVeil = null;
            v.animate().alpha(0f).setDuration(220)
                    .setInterpolator(new android.view.animation.DecelerateInterpolator())
                    .withEndAction(() -> {
                        try { if (root != null) root.removeView(v); } catch (Throwable ignored) {}
                    }).start();
        });
    }

    private void handleIntent(Intent i) {
        if (i == null) return;
        String a = i.getAction();
        List<Uri> uris = new ArrayList<>();
        if (Intent.ACTION_VIEW.equals(a) && i.getData() != null) uris.add(i.getData());
        else if (Intent.ACTION_SEND.equals(a)) {
            Uri u = i.getParcelableExtra(Intent.EXTRA_STREAM);
            if (u != null) uris.add(u);
        } else if (Intent.ACTION_SEND_MULTIPLE.equals(a)) {
            ArrayList<Uri> l = i.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
            if (l != null) uris.addAll(l);
        }
        if (uris.isEmpty() && (Intent.ACTION_VIEW.equals(a) || Intent.ACTION_SEND.equals(a) || Intent.ACTION_SEND_MULTIPLE.equals(a) || Intent.ACTION_EDIT.equals(a))) {
            // Một số trình quản lý tệp (vd. Files của ChromeOS) gửi tệp qua ClipData thay vì data/EXTRA_STREAM
            android.content.ClipData cd = i.getClipData();
            if (cd != null) {
                for (int k = 0; k < cd.getItemCount(); k++) {
                    Uri cu = cd.getItemAt(k).getUri();
                    if (cu != null) uris.add(cu);
                }
            }
        }
        if (uris.isEmpty()) {
            String widgetCmd = i.getStringExtra("widget_cmd");
            if (widgetCmd != null && !widgetCmd.isEmpty()) {
                i.removeExtra("widget_cmd");
                handleWidgetCmd(widgetCmd);
            }
            return;
        }
        pendingStartMs = i.getLongExtra("qp_pos", -1);
        pendingStartPlay = i.getBooleanExtra("qp_play", true);
        boolean qpExpand = i.getBooleanExtra("qp_expand", false);
        int qpBgColor = i.getIntExtra("qp_bg_color", 0);
        i.removeExtra("qp_pos"); i.removeExtra("qp_play"); i.removeExtra("qp_expand"); i.removeExtra("qp_bg_color");
        i.setAction(Intent.ACTION_MAIN); // tránh nạp lại khi xoay màn hình
        pendingExternalOpen = true;
        if (qpExpand) {
            pendingExpandPlayer = true;
            showQpTransitionVeil(qpBgColor != 0 ? qpBgColor : themeColor);
        }
        NativeAudio.stop(); // dừng bài cũ ngay để trang ưu tiên mở tệp từ nguồn ngoài thay vì khôi phục nguồn cũ
        queueUris(uris, true);
    }


    /** Trả ảnh bìa nhúng trực tiếp bên trong chính tệp nhạc theo id (không fallback sang albumart chung của thư mục để tránh gán nhầm ảnh bài khác). */
    private long artCacheLimitBytes() {
        return Math.max(50, getSharedPreferences("app", MODE_PRIVATE).getInt("art_cache_mb", 200)) * 1024L * 1024L;
    }

    private volatile long lastArtTrimAt = 0;
    /** Xóa các ảnh bìa cũ nhất khi bộ nhớ đệm vượt giới hạn (giảm xuống ~85% để khỏi dọn liên tục). */
    private void trimArtCache() {
        long now = System.currentTimeMillis();
        if (now - lastArtTrimAt < 4000) return;
        lastArtTrimAt = now;
        try {
            File[] fs = new File(getCacheDir(), "art").listFiles();
            if (fs == null) return;
            long total = 0;
            for (File f : fs) total += f.length();
            long limit = artCacheLimitBytes();
            if (total <= limit) return;
            java.util.Arrays.sort(fs, (a, b) -> Long.compare(a.lastModified(), b.lastModified()));
            long target = (long) (limit * 0.85);
            for (File f : fs) {
                if (total <= target) break;
                long len = f.length();
                if (f.delete()) total -= len;
            }
        } catch (Throwable ignored) {}
    }

    private WebResourceResponse serveArtwork(String fid) {
        Map<String, String> h = new HashMap<>();
        h.put("Access-Control-Allow-Origin", "*");
        h.put("Cache-Control", "no-store, must-revalidate");
        Uri src = served.get(fid);
        if (src == null) return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", h, null);
        byte[] bytes = null;
        String mimeType = "image/jpeg";
        // Bộ nhớ đệm ảnh bìa trên đĩa (giới hạn theo cài đặt "Giới hạn bộ nhớ đệm ảnh bìa"): bài đã đọc rồi thì khỏi mở lại tệp nhạc
        File artFile = null;
        try {
            String keySrc = (servedLocations.get(fid) != null ? servedLocations.get(fid) : String.valueOf(src));
            long stamp = 0L;
            try { File kf = new File(keySrc); if (kf.exists()) stamp = kf.lastModified() ^ kf.length(); } catch (Throwable ignored) {}
            java.security.MessageDigest md = java.security.MessageDigest.getInstance("SHA-1");
            byte[] dg = md.digest((keySrc + "|" + stamp).getBytes("UTF-8"));
            StringBuilder hx = new StringBuilder();
            for (int i = 0; i < 10; i++) hx.append(String.format("%02x", dg[i]));
            File dir = new File(getCacheDir(), "art");
            if (!dir.exists()) dir.mkdirs();
            artFile = new File(dir, hx.toString());
            if (artFile.isFile() && artFile.length() > 0) {
                java.io.FileInputStream fis = new java.io.FileInputStream(artFile);
                bytes = new byte[(int) artFile.length()];
                int off = 0, rd;
                while (off < bytes.length && (rd = fis.read(bytes, off, bytes.length - off)) > 0) off += rd;
                fis.close();
                if (off != bytes.length) bytes = null;
                else { try { artFile.setLastModified(System.currentTimeMillis()); } catch (Throwable ignored) {} }
            }
        } catch (Throwable ignored) { bytes = null; }
        boolean fromArtCache = bytes != null;
        android.media.MediaMetadataRetriever mmr = null;
        if (!fromArtCache) {
        try {
            mmr = new android.media.MediaMetadataRetriever();
            String directPath = servedLocations.get(fid);
            if (directPath != null && new File(directPath).canRead()) {
                mmr.setDataSource(directPath);
            } else {
                mmr.setDataSource(this, src);
            }
            bytes = mmr.getEmbeddedPicture();
        } catch (Throwable ignored) {
        } finally {
            if (mmr != null) { try { mmr.release(); } catch (Throwable ignored) {} }
        }
        if (bytes != null && bytes.length > 0 && artFile != null) {
            try (java.io.FileOutputStream fos = new java.io.FileOutputStream(artFile)) { fos.write(bytes); } catch (Throwable ignored) {}
            trimArtCache();
        }
        }
        if (bytes != null && bytes.length > 0) {
            if (bytes.length >= 4 && bytes[0] == (byte) 0x89 && bytes[1] == 0x50 && bytes[2] == 0x4E && bytes[3] == 0x47) {
                mimeType = "image/png";
            } else if (bytes.length >= 12 && bytes[0] == 0x52 && bytes[1] == 0x49 && bytes[2] == 0x46 && bytes[3] == 0x46
                    && bytes[8] == 0x57 && bytes[9] == 0x45 && bytes[10] == 0x42 && bytes[11] == 0x50) {
                mimeType = "image/webp";
            }
            h.put("Content-Length", String.valueOf(bytes.length));
            return new WebResourceResponse(mimeType, null, 200, "OK", h, new java.io.ByteArrayInputStream(bytes));
        }
        return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", h, null);
    }

    /** Đọc metadata + (tuỳ chọn) ảnh bìa thu nhỏ 144px dạng base64 từ chính tệp gốc qua MediaMetadataRetriever. */
    private String extractMetadataJsonInternal(String nativeId, boolean includeThumb) {
        return extractMetadataJsonStatic(this, nativeId, includeThumb);
    }

    static String extractMetadataJsonStatic(Context ctx, String nativeId, boolean includeThumb) {
        if (ctx == null || nativeId == null || nativeId.isEmpty()) return "";
        Uri src = served.get(nativeId);
        String directPath = servedLocations.get(nativeId);
        if (src == null && (directPath == null || directPath.isEmpty())) return "";
        android.media.MediaMetadataRetriever mmr = null;
        try {
            mmr = new android.media.MediaMetadataRetriever();
            if (directPath != null && new File(directPath).canRead()) {
                mmr.setDataSource(directPath);
            } else if (src != null) {
                mmr.setDataSource(ctx, src);
            } else {
                return "";
            }
            JSONObject o = new JSONObject();
            String t = mmr.extractMetadata(android.media.MediaMetadataRetriever.METADATA_KEY_TITLE);
            String ar = mmr.extractMetadata(android.media.MediaMetadataRetriever.METADATA_KEY_ARTIST);
            if (ar == null || ar.trim().isEmpty() || "<unknown>".equalsIgnoreCase(ar.trim())) {
                ar = mmr.extractMetadata(android.media.MediaMetadataRetriever.METADATA_KEY_ALBUMARTIST);
            }
            String al = mmr.extractMetadata(android.media.MediaMetadataRetriever.METADATA_KEY_ALBUM);
            String yr = mmr.extractMetadata(android.media.MediaMetadataRetriever.METADATA_KEY_YEAR);
            if (yr == null || yr.trim().isEmpty()) {
                String dt = mmr.extractMetadata(android.media.MediaMetadataRetriever.METADATA_KEY_DATE);
                if (dt != null && dt.trim().length() >= 4) yr = dt.trim().substring(0, 4);
            }
            String gn = mmr.extractMetadata(android.media.MediaMetadataRetriever.METADATA_KEY_GENRE);
            String cp = mmr.extractMetadata(android.media.MediaMetadataRetriever.METADATA_KEY_COMPOSER);
            if (cp == null || cp.trim().isEmpty()) {
                cp = mmr.extractMetadata(android.media.MediaMetadataRetriever.METADATA_KEY_WRITER);
            }
            if (t != null && !t.trim().isEmpty()) o.put("title", t.trim());
            if (ar != null && !ar.trim().isEmpty() && !"<unknown>".equalsIgnoreCase(ar.trim())) o.put("artist", ar.trim());
            if (al != null && !al.trim().isEmpty() && !"<unknown>".equalsIgnoreCase(al.trim())) o.put("album", al.trim());
            try {
                String aa0 = mmr.extractMetadata(android.media.MediaMetadataRetriever.METADATA_KEY_ALBUMARTIST);
                if (aa0 != null && !aa0.trim().isEmpty() && !"<unknown>".equalsIgnoreCase(aa0.trim())) o.put("albumArtist", aa0.trim());
            } catch (Throwable ignored) {}
            if (yr != null && !yr.trim().isEmpty()) o.put("year", yr.trim());
            if (gn != null && !gn.trim().isEmpty()) o.put("genre", gn.trim());
            if (cp != null && !cp.trim().isEmpty()) o.put("composer", cp.trim());

            try {
                String embeddedLyrics = EmbeddedLyricsReader.read(ctx, directPath, src);
                if (embeddedLyrics != null && !embeddedLyrics.isEmpty()) {
                    o.put("lyrics", embeddedLyrics);
                }
            } catch (Throwable ignored) {}

            byte[] pic = mmr.getEmbeddedPicture();
            if (pic != null && pic.length > 0) {
                o.put("hasPicture", true);
                o.put("artUrl", "https://" + ASSET_HOST + "/art/" + nativeId);
                if (includeThumb) {
                    try {
                        android.graphics.BitmapFactory.Options bounds = new android.graphics.BitmapFactory.Options();
                        bounds.inJustDecodeBounds = true;
                        android.graphics.BitmapFactory.decodeByteArray(pic, 0, pic.length, bounds);
                        int sample = 1;
                        int maxDim = Math.max(bounds.outWidth, bounds.outHeight);
                        while (maxDim / (sample * 2) >= 144) sample *= 2;
                        android.graphics.BitmapFactory.Options opts = new android.graphics.BitmapFactory.Options();
                        opts.inSampleSize = sample;
                        android.graphics.Bitmap bmp = android.graphics.BitmapFactory.decodeByteArray(pic, 0, pic.length, opts);
                        if (bmp != null) {
                            int bw = bmp.getWidth(), bh = bmp.getHeight();
                            int s = Math.min(bw, bh);
                            android.graphics.Bitmap cropped = (bw != bh && s > 0)
                                    ? android.graphics.Bitmap.createBitmap(bmp, (bw - s) / 2, (bh - s) / 2, s, s)
                                    : bmp;
                            android.graphics.Bitmap scaled = (cropped.getWidth() > 144 || cropped.getHeight() > 144)
                                    ? android.graphics.Bitmap.createScaledBitmap(cropped, 144, 144, true)
                                    : cropped;
                            java.io.ByteArrayOutputStream bos = new java.io.ByteArrayOutputStream();
                            scaled.compress(android.graphics.Bitmap.CompressFormat.JPEG, 78, bos);
                            byte[] jpg = bos.toByteArray();
                            if (scaled != cropped) scaled.recycle();
                            if (cropped != bmp) cropped.recycle();
                            bmp.recycle();
                            if (jpg.length > 0) {
                                o.put("thumb", "data:image/jpeg;base64," + android.util.Base64.encodeToString(jpg, android.util.Base64.NO_WRAP));
                            }
                        }
                    } catch (Throwable ignored) {}
                }
            } else {
                o.put("hasPicture", false);
            }
            return o.toString();
        } catch (Throwable ignored) {
            return "";
        } finally {
            if (mmr != null) { try { mmr.release(); } catch (Throwable ignored) {} }
        }
    }

    /** Endpoint bất đồng bộ /meta/<id> chạy trên luồng IO của WebView để JS đọc song song 3 tệp cùng lúc mà không chặn UI. */
    private WebResourceResponse serveMetadata(String fid) {
        Map<String, String> h = new HashMap<>();
        h.put("Access-Control-Allow-Origin", "*");
        h.put("Cache-Control", "no-store, must-revalidate");
        String json = extractMetadataJsonInternal(fid, true);
        if (json == null || json.isEmpty()) {
            return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", h, null);
        }
        byte[] data = json.getBytes(java.nio.charset.StandardCharsets.UTF_8);
        h.put("Content-Length", String.valueOf(data.length));
        return new WebResourceResponse("application/json", "utf-8", 200, "OK", h, new java.io.ByteArrayInputStream(data));
    }

    /** Lấy hoặc tạo bản sao cục bộ trong cache/media_stream/ để phát Range nhanh, seek chuẩn bằng RandomAccessFile và không bị mất quyền URI khi chạy nền. */
    private File ensureLocalSeekableFile(Uri src) {
        return ensureLocalSeekableFile(src, null);
    }

    private File ensureLocalSeekableFile(Uri src, String directPath) {
        if (directPath != null && !directPath.isEmpty()) {
            try {
                File direct = new File(directPath);
                if (direct.exists() && direct.isFile() && direct.canRead() && direct.length() > 0) {
                    return direct;
                }
            } catch (Throwable ignored) {}
        }
        String key = src.toString();
        File existing = cachedMediaFiles.get(key);
        if (existing != null && existing.exists() && existing.length() > 0) return existing;
        try {
            File dir = new File(getCacheDir(), "media_stream");
            if (!dir.exists()) dir.mkdirs();
            File[] oldFiles = dir.listFiles();
            if (oldFiles != null && oldFiles.length > 6) {
                java.util.Arrays.sort(oldFiles, (a, b) -> Long.compare(a.lastModified(), b.lastModified()));
                for (int i = 0; i < oldFiles.length - 4; i++) {
                    try { oldFiles[i].delete(); } catch (Throwable ignored) {}
                }
            }
            String safeName = displayName(src).replaceAll("[\\\\/:*?\"<>|]", "_");
            String hash = Integer.toHexString(key.hashCode());
            File outFile = new File(dir, hash + "_" + safeName);
            long expectedSize = querySize(src);
            if (outFile.exists() && outFile.length() > 0 && (expectedSize <= 0 || outFile.length() == expectedSize)) {
                outFile.setLastModified(System.currentTimeMillis());
                cachedMediaFiles.put(key, outFile);
                return outFile;
            }
            File tmpFile = new File(dir, hash + "_" + System.nanoTime() + ".tmp");
            try (InputStream in = getContentResolver().openInputStream(src);
                 FileOutputStream out = new FileOutputStream(tmpFile)) {
                if (in == null) return null;
                byte[] buf = new byte[65536];
                int r;
                while ((r = in.read(buf)) != -1) out.write(buf, 0, r);
                out.flush();
            }
            if (tmpFile.exists() && tmpFile.length() > 0) {
                if (outFile.exists()) outFile.delete();
                if (tmpFile.renameTo(outFile) && outFile.length() > 0) {
                    cachedMediaFiles.put(key, outFile);
                    return outFile;
                }
                return tmpFile;
            }
        } catch (Throwable ignored) {}
        return null;
    }

    /** Phát nội dung content:// kèm hỗ trợ HTTP Range để video tua/phát theo từng đoạn, không nạp cả tệp vào RAM. */
    private WebResourceResponse serveContent(Uri src, String directPath, Map<String, String> reqHeaders) throws Exception {
        String mime = getContentResolver().getType(src);
        if (mime == null || "application/octet-stream".equals(mime) || "video/*".equals(mime) || "audio/*".equals(mime)) {
            String name = displayName(src).toLowerCase();
            if (name.endsWith(".mp4") || name.endsWith(".m4v")) mime = "video/mp4";
            else if (name.endsWith(".webm")) mime = "video/webm";
            else if (name.endsWith(".mkv")) mime = "video/x-matroska";
            else if (name.endsWith(".mp3")) mime = "audio/mpeg";
            else if (name.endsWith(".flac")) mime = "audio/flac";
            else if (name.endsWith(".m4a") || name.endsWith(".aac")) mime = "audio/mp4";
            else if (name.endsWith(".ogg") || name.endsWith(".oga")) mime = "audio/ogg";
            else if (name.endsWith(".opus")) mime = "audio/opus";
            else if (name.endsWith(".wav")) mime = "audio/wav";
            else if (mime == null) mime = "application/octet-stream";
        }
        Map<String, String> h = new HashMap<>();
        h.put("Access-Control-Allow-Origin", "*");
        h.put("Accept-Ranges", "bytes");

        final File localFile = ensureLocalSeekableFile(src, directPath);
        long total = (localFile != null && localFile.exists()) ? localFile.length() : -1;
        android.content.res.AssetFileDescriptor afd = null;
        if (total <= 0) {
            afd = getContentResolver().openAssetFileDescriptor(src, "r");
            total = afd == null ? -1 : afd.getLength();
            if (total <= 0) {
                long queried = querySize(src);
                if (queried > 0) total = queried;
            }
        }
        if (total <= 0) {
            if (afd != null) afd.close();
            InputStream in = getContentResolver().openInputStream(src);
            return new WebResourceResponse(mime, null, 200, "OK", h, in);
        }
        String range = null;
        if (reqHeaders != null) for (Map.Entry<String, String> e : reqHeaders.entrySet()) if ("range".equalsIgnoreCase(e.getKey())) range = e.getValue();
        long rangeStart = 0, rangeEnd = total - 1;
        boolean partial = false;
        if (range != null && range.startsWith("bytes=")) {
            try {
                String[] p = range.substring(6).split(",")[0].trim().split("-", -1);
                if (p[0].isEmpty()) { long n = Long.parseLong(p[1]); rangeStart = Math.max(0, total - n); }
                else { rangeStart = Long.parseLong(p[0]); if (p.length > 1 && !p[1].isEmpty()) rangeEnd = Math.min(rangeEnd, Long.parseLong(p[1])); }
                if (rangeStart > rangeEnd || rangeStart >= total) {
                    if (afd != null) afd.close();
                    h.put("Content-Range", "bytes */" + total);
                    return new WebResourceResponse(mime, null, 416, "Range Not Satisfiable", h, null);
                }
                partial = true;
            } catch (Exception ex) { rangeStart = 0; rangeEnd = total - 1; partial = false; }
        }
        final long start = rangeStart;
        final long end = rangeEnd;
        final long len = end - start + 1;
        final android.content.res.AssetFileDescriptor fafd = afd;
        InputStream bounded = new InputStream() {
            java.io.RandomAccessFile raf = null;
            InputStream raw = null;
            long toSkip = start;
            long left = len;
            boolean closed = false;

            private void ensureStream() throws java.io.IOException {
                if (raf != null || raw != null) return;
                if (localFile != null && localFile.exists()) {
                    raf = new java.io.RandomAccessFile(localFile, "r");
                    raf.seek(toSkip);
                    return;
                }
                try {
                    raw = getContentResolver().openInputStream(src);
                } catch (Throwable ignored) {}
                if (raw == null && fafd != null) raw = fafd.createInputStream();
                if (raw == null) throw new java.io.IOException("Cannot open stream");
                long rem = toSkip;
                while (rem > 0) {
                    long sk = raw.skip(rem);
                    if (sk > 0) {
                        rem -= sk;
                    } else {
                        byte[] tmp = new byte[(int) Math.min(8192, rem)];
                        int r = raw.read(tmp);
                        if (r <= 0) break;
                        rem -= r;
                    }
                }
            }

            @Override public synchronized int read() throws java.io.IOException {
                byte[] b = new byte[1];
                int r = read(b, 0, 1);
                return r < 0 ? -1 : (b[0] & 0xff);
            }

            @Override public synchronized int read(byte[] b, int off, int n) throws java.io.IOException {
                if (closed || left <= 0 || n <= 0) return -1;
                ensureStream();
                int r;
                if (raf != null) {
                    r = raf.read(b, off, (int) Math.min(n, left));
                } else {
                    r = raw.read(b, off, (int) Math.min(n, left));
                }
                if (r > 0) left -= r;
                return r;
            }

            @Override public synchronized int available() throws java.io.IOException {
                if (closed || left <= 0) return 0;
                return (int) Math.min(left, 65536);
            }

            @Override public synchronized void close() throws java.io.IOException {
                if (closed) return;
                closed = true;
                try {
                    if (raf != null) raf.close();
                    if (raw != null) raw.close();
                } finally {
                    if (fafd != null) fafd.close();
                }
            }
        };
        h.put("Content-Length", String.valueOf(len));
        if (partial) {
            h.put("Content-Range", "bytes " + start + "-" + end + "/" + total);
            return new WebResourceResponse(mime, null, 206, "Partial Content", h, bounded);
        }
        return new WebResourceResponse(mime, null, 200, "OK", h, bounded);
    }

    private long querySize(Uri u) {
        try (Cursor c = getContentResolver().query(u, null, null, null, null)) {
            if (c != null && c.moveToFirst()) { int ix = c.getColumnIndex(OpenableColumns.SIZE); if (ix >= 0 && !c.isNull(ix)) return c.getLong(ix); }
        } catch (Exception ignored) {}
        return -1;
    }

    private long queryModified(Uri u) {
        try (Cursor c = getContentResolver().query(u, null, null, null, null)) {
            if (c != null && c.moveToFirst()) { int ix = c.getColumnIndex("last_modified"); if (ix >= 0 && !c.isNull(ix)) return c.getLong(ix); }
        } catch (Exception ignored) {}
        return 0;
    }

    private String displayName(Uri u) {
        String n = null;
        try (Cursor c = getContentResolver().query(u, null, null, null, null)) {
            if (c != null && c.moveToFirst()) {
                int ix = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (ix >= 0) n = c.getString(ix);
            }
        } catch (Exception ignored) {}
        if (n == null) { n = u.getLastPathSegment(); if (n == null) n = "media"; }
        return n;
    }

    private void flushPending() {
        if (!pageReady || pending.isEmpty()) return;
        JSONArray arr = new JSONArray();
        boolean hadExternal = false;
        for (JSONObject o : pending) {
            if (o != null && o.optBoolean("fromExternal", false)) hadExternal = true;
            arr.put(o);
        }
        pending.clear();
        String js = "(function(l){if(window.__nativeOpenFiles)window.__nativeOpenFiles(l);else window.__pendingNativeFiles=(window.__pendingNativeFiles||[]).concat(l);})(" + arr + ");";
        web.evaluateJavascript(js, null);
        if (hadExternal) pendingExternalOpen = false;
    }

    private void startSvc(Intent i) {
        try {
            if (MediaService.inst != null) {
                startService(i);
            } else {
                i.putExtra(MediaService.EXTRA_FG_START, true);
                startForegroundService(i);
            }
        } catch (Exception e) {
            try {
                i.putExtra(MediaService.EXTRA_FG_START, true);
                startForegroundService(i);
            } catch (Exception ignored) {}
        }
    }

    /** Chạy JS và ghi nhận trang còn phản hồi (callback chỉ chạy khi renderer xử lý xong) — dùng để biết WebView còn sống cho trình phát native. */
    void evalAck(final String js) {
        runOnUiThread(() -> { if (web != null) web.evaluateJavascript(js, v -> NativeAudio.lastAck = android.os.SystemClock.elapsedRealtime()); });
    }

    /** Thăm dò WebView: còn phản hồi trong ~900ms thì alive, không thì dead (chỉ gọi một trong hai, một lần). */
    void probeWeb(final Runnable alive, final Runnable dead) {
        final boolean[] done = { false };
        final android.os.Handler h = new android.os.Handler(android.os.Looper.getMainLooper());
        runOnUiThread(() -> {
            if (web == null) { dead.run(); return; }
            h.postDelayed(() -> { if (!done[0]) { done[0] = true; dead.run(); } }, 900);
            web.evaluateJavascript("1", v -> { if (!done[0]) { done[0] = true; NativeAudio.lastAck = android.os.SystemClock.elapsedRealtime(); alive.run(); } });
        });
    }

    void pickerState(String st) { callJs("window.__onAndroidPicker&&window.__onAndroidPicker('" + st + "')"); }

    void callJs(final String js) {
        runOnUiThread(() -> { if (web != null) web.evaluateJavascript(js, null); });
    }

    private boolean isDisallowedVideoUri(Uri u) {
        if (u == null) return true;
        String mime = null;
        try { mime = getContentResolver().getType(u); } catch (Exception ignored) {}
        if (mime != null && mime.toLowerCase().startsWith("video/")) return true;
        String ln = displayName(u).toLowerCase();
        return ln.endsWith(".mp4") || ln.endsWith(".m4v") || ln.endsWith(".webm")
                || ln.endsWith(".mkv") || ln.endsWith(".mov") || ln.endsWith(".ogv")
                || ln.endsWith(".3gp") || ln.endsWith(".avi");
    }

    private String resolveUriLocation(Uri u) {
        if (u == null) return "";
        try {
            if ("file".equalsIgnoreCase(u.getScheme())) {
                String p = u.getPath();
                if (p != null && !p.isEmpty()) return p;
            }
            String[] proj = (Build.VERSION.SDK_INT >= 29)
                    ? new String[]{"_data", "relative_path", OpenableColumns.DISPLAY_NAME}
                    : new String[]{"_data", OpenableColumns.DISPLAY_NAME};
            try (Cursor c = getContentResolver().query(u, proj, null, null, null)) {
                if (c != null && c.moveToFirst()) {
                    int dataIdx = c.getColumnIndex("_data");
                    if (dataIdx >= 0 && !c.isNull(dataIdx)) {
                        String absPath = c.getString(dataIdx);
                        if (absPath != null && !absPath.trim().isEmpty()) return absPath.trim();
                    }
                    if (Build.VERSION.SDK_INT >= 29) {
                        int relIdx = c.getColumnIndex("relative_path");
                        int nameIdx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                        String rel = (relIdx >= 0 && !c.isNull(relIdx)) ? c.getString(relIdx) : "";
                        String disp = (nameIdx >= 0 && !c.isNull(nameIdx)) ? c.getString(nameIdx) : "";
                        if (rel != null && !rel.isEmpty()) {
                            return "/storage/emulated/0/" + rel + (disp != null ? disp : "");
                        }
                    }
                }
            } catch (Throwable ignored) {}
            if (DocumentsContract.isDocumentUri(this, u)) {
                String docId = DocumentsContract.getDocumentId(u);
                if (docId != null && docId.startsWith("primary:")) {
                    return "/storage/emulated/0/" + docId.substring("primary:".length());
                }
                if (docId != null && docId.startsWith("raw:")) {
                    return docId.substring("raw:".length());
                }
            }
        } catch (Throwable ignored) {}
        return u.toString();
    }

    private void takePersistableRwPermission(Uri u, Intent sourceIntent) {
        if (u == null) return;
        try {
            int flags = Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;
            if (sourceIntent != null) {
                int granted = sourceIntent.getFlags() & flags;
                if (granted != 0) flags = granted;
            }
            getContentResolver().takePersistableUriPermission(u, flags);
        } catch (Throwable ignored) {
            try {
                getContentResolver().takePersistableUriPermission(u, Intent.FLAG_GRANT_READ_URI_PERMISSION);
            } catch (Throwable ignored2) {}
        }
    }

    private final java.util.concurrent.ExecutorService prefetchExec = java.util.concurrent.Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "media-prefetch");
        t.setPriority(Thread.MIN_PRIORITY);
        return t;
    });

    /** Sao chép sẵn tệp nhạc đầu tiên vào cache nền, để lúc phát không phải chờ sao chép nên không bị khựng ở đầu bài. */
    private void prefetchFirst(List<Uri> uris) {
        if (uris == null || uris.isEmpty()) return;
        final Uri first = uris.get(0);
        prefetchExec.execute(() -> { try { ensureLocalSeekableFile(first); } catch (Throwable ignored) {} });
    }

    private void queueUris(List<Uri> uris) {
        queueUris(uris, false);
    }

    private void queueUris(List<Uri> uris, boolean fromExternal) {
        prefetchFirst(uris);
        for (Uri u : uris) {
            try {
                if (isDisallowedVideoUri(u)) continue;
                String id = String.valueOf(nextId.getAndIncrement());
                String loc = resolveUriLocation(u);
                served.put(id, u);
                if (loc != null && !loc.isEmpty()) servedLocations.put(id, loc);
                JSONObject o = new JSONObject();
                o.put("id", id);
                o.put("location", loc);
                o.put("uri", u.toString());
                o.put("url", "https://" + ASSET_HOST + "/f/" + id);
                o.put("name", displayName(u));
                String t = getContentResolver().getType(u);
                o.put("type", t == null ? "" : t);
                o.put("size", querySize(u));
                o.put("modified", queryModified(u));
                if (fromExternal) o.put("fromExternal", true);
                if (fromExternal && pendingStartMs > 0) { o.put("startMs", pendingStartMs); o.put("startPlay", pendingStartPlay); NativeAudio.allowStartPosUntil = android.os.SystemClock.elapsedRealtime() + 10000L; }
                if (fromExternal && pendingExpandPlayer) o.put("expandPlayer", true);
                pending.add(o);
            } catch (Exception ignored) {}
        }
        if (fromExternal) { pendingStartMs = -1; pendingExpandPlayer = false; }
        flushPending();
    }

    /** Duyệt đệ quy thư mục (SAF tree) lấy file nhạc + lời/phụ đề đi kèm (bỏ qua video). */
    private void scanTree(final Uri tree) {
        new Thread(() -> {
            List<Uri> out = new ArrayList<>();
            try {
                String rootId = DocumentsContract.getTreeDocumentId(tree);
                walk(tree, rootId, out, 0);
            } catch (Exception ignored) {}
            runOnUiThread(() -> {
                if (out.isEmpty()) callJs("window.addBtnCancel&&addBtnCancel()");
                else queueUris(out);
            });
        }).start();
    }

    private void walk(Uri tree, String docId, List<Uri> out, int depth) {
        if (depth > 6) return;
        Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, docId);
        try (Cursor c = getContentResolver().query(children, new String[]{
                DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_MIME_TYPE,
                DocumentsContract.Document.COLUMN_DISPLAY_NAME}, null, null, null)) {
            if (c == null) return;
            while (c.moveToNext()) {
                String id = c.getString(0), mime = c.getString(1), name = c.getString(2);
                if (DocumentsContract.Document.MIME_TYPE_DIR.equals(mime)) { walk(tree, id, out, depth + 1); continue; }
                String ln = name == null ? "" : name.toLowerCase();
                if (mime != null && mime.toLowerCase().startsWith("video/")) continue;
                if (ln.endsWith(".mp4") || ln.endsWith(".m4v") || ln.endsWith(".webm")
                        || ln.endsWith(".mkv") || ln.endsWith(".mov") || ln.endsWith(".ogv")
                        || ln.endsWith(".3gp") || ln.endsWith(".avi")) continue;
                if ((mime != null && mime.startsWith("audio/"))
                        || ln.endsWith(".lrc") || ln.endsWith(".srt") || ln.endsWith(".vtt")
                        || ln.endsWith(".mp3") || ln.endsWith(".flac") || ln.endsWith(".m4a") || ln.endsWith(".ogg") || ln.endsWith(".opus")
                        || ln.endsWith(".wav"))
                    out.add(DocumentsContract.buildDocumentUriUsingTree(tree, id));
            }
        } catch (Exception ignored) {}
    }

    void sendCmd(final String cmd) {
        runOnUiThread(() -> { if (web != null) web.evaluateJavascript("window.__nativeCmd&&window.__nativeCmd('" + cmd + "')", null); });
    }

    /** Khi người dùng thao tác trên Widget: cố gắng đánh thức WebView (onResume/resumeTimers), gửi lệnh + ép đồng bộ UI & widget; nếu WebView bị đóng băng thì fallback sang trình phát native. */
    void handleWidgetCmd(final String cmd) {
        if (cmd == null || cmd.isEmpty()) return;
        runOnUiThread(() -> {
            // Phát bằng ExoPlayer: xử lý play/pause/next/prev thẳng ở native (không phụ thuộc WebView đang ở nền).
            // Trước đây lệnh chạy ở cả JS lẫn đường dự phòng 900ms nên có lúc bị thực hiện 2 lần (toggle hai lần = như không bấm).
            if (NativeAudio.active() && !MediaWidgetProvider.radioNow(this) && ("toggle".equals(cmd) || "next".equals(cmd) || "prev".equals(cmd))) {
                runNativeWidgetFallback(cmd);
                if (web != null && pageReady) {
                    pingHandler.postDelayed(() -> {
                        try {
                            web.evaluateJavascript("try{window.__syncMobileMiniPlayer&&window.__syncMobileMiniPlayer();window.__reportMediaState&&window.__reportMediaState();window.__syncAndroidWidgets&&window.__syncAndroidWidgets();}catch(e){}", null);
                        } catch (Throwable ignored) {}
                    }, 350);
                }
                return;
            }
            if (web == null || !pageReady) {
                pendingWidgetCmd = cmd;
                if (NativeAudio.active()) runNativeWidgetFallback(cmd);
                return;
            }
            try { web.onResume(); web.resumeTimers(); } catch (Throwable ignored) {}
            final boolean[] acked = { false };
            final String js = "(function(){try{"
                    + "if(window.__nativeCmd)window.__nativeCmd(" + JSONObject.quote(cmd) + ");"
                    + "if(window.__syncMobileMiniPlayer)window.__syncMobileMiniPlayer();"
                    + "if(window.__reportMediaState)window.__reportMediaState();"
                    + "if(window.__syncAndroidWidgets)window.__syncAndroidWidgets();"
                    + "}catch(e){}return 1;})()";
            pingHandler.postDelayed(() -> {
                if (!acked[0]) {
                    if (NativeAudio.active()) runNativeWidgetFallback(cmd);
                    if (web != null) {
                        try { web.onResume(); web.resumeTimers(); } catch (Throwable ignored) {}
                    }
                }
            }, 900);
            try {
                web.evaluateJavascript(js, v -> {
                    acked[0] = true;
                    NativeAudio.lastAck = android.os.SystemClock.elapsedRealtime();
                    pingHandler.postDelayed(() -> {
                        if (web != null) {
                            try {
                                web.evaluateJavascript("try{window.__syncMobileMiniPlayer&&window.__syncMobileMiniPlayer();window.__reportMediaState&&window.__reportMediaState();window.__syncAndroidWidgets&&window.__syncAndroidWidgets();}catch(e){}", null);
                            } catch (Throwable ignored) {}
                        }
                    }, 300);
                });
            } catch (Throwable ignored) {
                if (NativeAudio.active()) runNativeWidgetFallback(cmd);
            }
        });
    }

    private void runNativeWidgetFallback(String cmd) {
        if ("toggle".equals(cmd)) NativeAudio.toggle();
        else if ("next".equals(cmd)) { if (!NativeAudio.advanceManual()) NativeAudio.seek(0); }
        else if ("prev".equals(cmd)) NativeAudio.previous();
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == 101 && hasMediaPermissionInternal() && hasImagesPermissionInternal() && !hasAllFilesAccessInternal()) {
            openAllFilesAccessSettings();   // đã cho đọc nhạc & toàn bộ hình ảnh -> chuyển tiếp sang cấp quyền toàn bộ tệp
        }
        if (requestCode == 104) {
            callJs("window.__onNearbyPermResult&&window.__onNearbyPermResult(" + hasNearbyPermissionInternal() + ")");
        }
        if (requestCode == 106) {
            callJs("window.__onSystemInfoPermResult&&window.__onSystemInfoPermResult(" + hasSystemInfoPermissionInternal() + ")");
        }
        if (requestCode == 101 || requestCode == 102 || requestCode == 103 || requestCode == 105) {
            callJs("window.__onAndroidPermissionsUpdated&&window.__onAndroidPermissionsUpdated(" + getPermissionsStatusJson() + ")");
        }
    }

    private boolean hasSystemInfoPermissionInternal() {
        return checkSelfPermission(Manifest.permission.READ_PHONE_STATE) == PackageManager.PERMISSION_GRANTED;
    }

    private String getPermissionsStatusJson() {
        boolean audio = hasMediaPermissionInternal();
        boolean images = hasImagesPermissionInternal();
        boolean allFiles = hasAllFilesAccessInternal();
        boolean media = audio && images && allFiles;
        boolean notif = hasNotificationPermissionInternal();
        boolean battery = isIgnoringBatteryOptimizationsInternal();
        try {
            JSONObject o = new JSONObject();
            o.put("media", media);
            o.put("audio", audio);
            o.put("images", images);
            o.put("allFiles", allFiles);
            o.put("notifications", notif);
            o.put("battery", battery);
            return o.toString();
        } catch (Throwable ignored) {
            return "{\"media\":" + media + ",\"audio\":" + audio + ",\"images\":" + images + ",\"allFiles\":" + allFiles + ",\"notifications\":" + notif + ",\"battery\":" + battery + "}";
        }
    }

    /** Quyền "Truy cập tất cả hình ảnh" (Android 13+): kiểm tra đúng READ_MEDIA_IMAGES (chọn một phần READ_MEDIA_VISUAL_USER_SELECTED vẫn trả false). */
    private boolean hasImagesPermissionInternal() {
        if (Build.VERSION.SDK_INT >= 33) {
            return checkSelfPermission(Manifest.permission.READ_MEDIA_IMAGES) == PackageManager.PERMISSION_GRANTED;
        }
        return checkSelfPermission(Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED;
    }

    /** Quyền "Quản lý toàn bộ tệp" (Android 11+) - cần để Metadata Editor ghi trực tiếp vào tệp nhạc. */
    private boolean hasAllFilesAccessInternal() {
        if (Build.VERSION.SDK_INT >= 30) {
            try { return android.os.Environment.isExternalStorageManager(); } catch (Throwable t) { return false; }
        }
        return checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED;
    }

    /** Đủ quyền để app dùng: đọc nhạc + truy cập tất cả hình ảnh + truy cập toàn bộ tệp. */
    private boolean hasFullMediaAccessInternal() {
        return hasMediaPermissionInternal() && hasImagesPermissionInternal() && hasAllFilesAccessInternal();
    }

    private void openAllFilesAccessSettings() {
        if (Build.VERSION.SDK_INT >= 30) {
            try {
                Intent i = new Intent(android.provider.Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION);
                i.setData(Uri.parse("package:" + getPackageName()));
                startActivity(i);
            } catch (Throwable ex) {
                try { startActivity(new Intent(android.provider.Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION)); } catch (Throwable ignored) {}
            }
        } else {
            requestPermissions(new String[]{Manifest.permission.WRITE_EXTERNAL_STORAGE}, 103);
        }
    }

    private volatile String cachedWifiSsid = "";
    private ConnectivityManager.NetworkCallback wifiSsidCallback = null;
    private boolean wifiSsidCallbackHadLoc = false;

    private static String cleanWifiSsid(String raw) {
        if (raw == null) return "";
        String s = raw.trim();
        if (s.length() >= 2 && s.startsWith("\"") && s.endsWith("\"")) {
            s = s.substring(1, s.length() - 1).trim();
        }
        if (s.isEmpty() || "<unknown ssid>".equalsIgnoreCase(s) || "0x".equalsIgnoreCase(s)) return "";
        return s;
    }

    private void ensureWifiSsidCallback(ConnectivityManager cm) {
        if (cm == null || Build.VERSION.SDK_INT < 31) return;
        boolean hasLoc = checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
        if (wifiSsidCallback != null && (!hasLoc || wifiSsidCallbackHadLoc)) return;
        if (wifiSsidCallback != null) {
            try { cm.unregisterNetworkCallback(wifiSsidCallback); } catch (Throwable ignored) {}
            wifiSsidCallback = null;
        }
        wifiSsidCallbackHadLoc = hasLoc;
        try {
            android.net.NetworkRequest req = new android.net.NetworkRequest.Builder()
                    .addTransportType(android.net.NetworkCapabilities.TRANSPORT_WIFI)
                    .build();
            wifiSsidCallback = new ConnectivityManager.NetworkCallback(ConnectivityManager.NetworkCallback.FLAG_INCLUDE_LOCATION_INFO) {
                @Override
                public void onCapabilitiesChanged(android.net.Network network, android.net.NetworkCapabilities nc) {
                    try {
                        if (nc != null && nc.getTransportInfo() instanceof android.net.wifi.WifiInfo) {
                            String ssid = cleanWifiSsid(((android.net.wifi.WifiInfo) nc.getTransportInfo()).getSSID());
                            if (!ssid.isEmpty()) cachedWifiSsid = ssid;
                        }
                    } catch (Throwable ignored) {}
                }
                @Override
                public void onLost(android.net.Network network) {
                    cachedWifiSsid = "";
                }
            };
            cm.registerNetworkCallback(req, wifiSsidCallback);
        } catch (Throwable ignored) {}
    }

    @SuppressWarnings("deprecation")
    private String resolveWifiSsid(android.net.NetworkCapabilities nc) {
        try {
            if (Build.VERSION.SDK_INT >= 29 && nc != null && nc.getTransportInfo() instanceof android.net.wifi.WifiInfo) {
                String s = cleanWifiSsid(((android.net.wifi.WifiInfo) nc.getTransportInfo()).getSSID());
                if (!s.isEmpty()) {
                    cachedWifiSsid = s;
                    return s;
                }
            }
        } catch (Throwable ignored) {}
        if (!cachedWifiSsid.isEmpty()) return cachedWifiSsid;
        try {
            android.net.wifi.WifiManager wm = (android.net.wifi.WifiManager) getApplicationContext().getSystemService(WIFI_SERVICE);
            if (wm != null) {
                android.net.wifi.WifiInfo wi = wm.getConnectionInfo();
                if (wi != null) {
                    String s = cleanWifiSsid(wi.getSSID());
                    if (!s.isEmpty()) return s;
                }
            }
        } catch (Throwable ignored) {}
        return "";
    }

    // ===== Chọn thiết bị đầu ra (Bluetooth cần quyền "Thiết bị ở gần" = BLUETOOTH_CONNECT + BLUETOOTH_SCAN trên Android 12+) =====
    private boolean hasNearbyPermissionInternal() {
        boolean ok = true;
        if (Build.VERSION.SDK_INT >= 31) {
            ok = checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED
                    && checkSelfPermission(Manifest.permission.BLUETOOTH_SCAN) == PackageManager.PERMISSION_GRANTED;
        }
        // Android 17: Google Cast + máy chủ HTTP cục bộ cần quyền mạng cục bộ (cùng nhóm "Thiết bị ở gần")
        if (ok && Build.VERSION.SDK_INT >= 37) {
            ok = checkSelfPermission("android.permission.ACCESS_LOCAL_NETWORK") == PackageManager.PERMISSION_GRANTED;
        }
        return ok;
    }

    private android.bluetooth.BluetoothA2dp btA2dpProxy = null;
    private boolean btA2dpBinding = false;
    private boolean btReceiverRegistered = false;
    private volatile boolean btDiscovering = false;
    private volatile String pendingBtConnectAddress = null;
    private final java.util.Map<String, JSONObject> discoveredBtAudio = new java.util.concurrent.ConcurrentHashMap<>();

    private static boolean isBluetoothAudioDevice(android.bluetooth.BluetoothDevice d) {
        if (d == null) return false;
        try {
            android.bluetooth.BluetoothClass bc = d.getBluetoothClass();
            if (bc == null) return false;
            int major = bc.getMajorDeviceClass();
            if (major == android.bluetooth.BluetoothClass.Device.Major.AUDIO_VIDEO) {
                if (bc.hasService(android.bluetooth.BluetoothClass.Service.AUDIO)
                        || bc.hasService(android.bluetooth.BluetoothClass.Service.RENDER)) {
                    return true;
                }
                int dc = bc.getDeviceClass();
                return dc == android.bluetooth.BluetoothClass.Device.AUDIO_VIDEO_HEADPHONES
                        || dc == android.bluetooth.BluetoothClass.Device.AUDIO_VIDEO_LOUDSPEAKER
                        || dc == android.bluetooth.BluetoothClass.Device.AUDIO_VIDEO_PORTABLE_AUDIO
                        || dc == android.bluetooth.BluetoothClass.Device.AUDIO_VIDEO_CAR_AUDIO
                        || dc == android.bluetooth.BluetoothClass.Device.AUDIO_VIDEO_HIFI_AUDIO
                        || dc == android.bluetooth.BluetoothClass.Device.AUDIO_VIDEO_WEARABLE_HEADSET
                        || dc == android.bluetooth.BluetoothClass.Device.AUDIO_VIDEO_HANDSFREE
                        || dc == android.bluetooth.BluetoothClass.Device.AUDIO_VIDEO_MICROPHONE
                        || dc == android.bluetooth.BluetoothClass.Device.AUDIO_VIDEO_UNCATEGORIZED;
            }
            if (major != android.bluetooth.BluetoothClass.Device.Major.PHONE
                    && major != android.bluetooth.BluetoothClass.Device.Major.COMPUTER
                    && major != android.bluetooth.BluetoothClass.Device.Major.PERIPHERAL
                    && major != android.bluetooth.BluetoothClass.Device.Major.IMAGING
                    && bc.hasService(android.bluetooth.BluetoothClass.Service.AUDIO)
                    && bc.hasService(android.bluetooth.BluetoothClass.Service.RENDER)) {
                return true;
            }
        } catch (Throwable ignored) {}
        return false;
    }

    private void ensureBtA2dpProxy() {
        if (btA2dpProxy != null || btA2dpBinding) return;
        try {
            android.bluetooth.BluetoothAdapter ad = android.bluetooth.BluetoothAdapter.getDefaultAdapter();
            if (ad == null) return;
            btA2dpBinding = true;
            ad.getProfileProxy(getApplicationContext(), new android.bluetooth.BluetoothProfile.ServiceListener() {
                @Override
                public void onServiceConnected(int profile, android.bluetooth.BluetoothProfile proxy) {
                    btA2dpBinding = false;
                    if (profile == android.bluetooth.BluetoothProfile.A2DP && proxy instanceof android.bluetooth.BluetoothA2dp) {
                        btA2dpProxy = (android.bluetooth.BluetoothA2dp) proxy;
                    }
                }
                @Override
                public void onServiceDisconnected(int profile) {
                    btA2dpBinding = false;
                    if (profile == android.bluetooth.BluetoothProfile.A2DP) btA2dpProxy = null;
                }
            }, android.bluetooth.BluetoothProfile.A2DP);
        } catch (Throwable ignored) {
            btA2dpBinding = false;
        }
    }

    private final android.content.BroadcastReceiver btDiscoveryReceiver = new android.content.BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (intent == null) return;
            String act = intent.getAction();
            try {
                if (android.bluetooth.BluetoothDevice.ACTION_FOUND.equals(act)) {
                    android.bluetooth.BluetoothDevice d = intent.getParcelableExtra(android.bluetooth.BluetoothDevice.EXTRA_DEVICE);
                    if (d != null && isBluetoothAudioDevice(d)) {
                        String addr = d.getAddress();
                        String nm = d.getName();
                        if (addr != null && !addr.isEmpty() && nm != null && !nm.trim().isEmpty()) {
                            JSONObject o = new JSONObject();
                            o.put("name", nm.trim());
                            o.put("address", addr);
                            o.put("bonded", d.getBondState() == android.bluetooth.BluetoothDevice.BOND_BONDED);
                            o.put("connected", false);
                            o.put("connecting", false);
                            discoveredBtAudio.put(addr, o);
                        }
                    }
                } else if (android.bluetooth.BluetoothAdapter.ACTION_DISCOVERY_STARTED.equals(act)) {
                    btDiscovering = true;
                } else if (android.bluetooth.BluetoothAdapter.ACTION_DISCOVERY_FINISHED.equals(act)) {
                    btDiscovering = false;
                } else if (android.bluetooth.BluetoothDevice.ACTION_BOND_STATE_CHANGED.equals(act)) {
                    android.bluetooth.BluetoothDevice d = intent.getParcelableExtra(android.bluetooth.BluetoothDevice.EXTRA_DEVICE);
                    int bs = intent.getIntExtra(android.bluetooth.BluetoothDevice.EXTRA_BOND_STATE, android.bluetooth.BluetoothDevice.BOND_NONE);
                    int prevBs = intent.getIntExtra(android.bluetooth.BluetoothDevice.EXTRA_PREVIOUS_BOND_STATE, android.bluetooth.BluetoothDevice.BOND_NONE);
                    if (d != null && d.getAddress() != null) {
                        JSONObject prev = discoveredBtAudio.get(d.getAddress());
                        if (prev != null) prev.put("bonded", bs == android.bluetooth.BluetoothDevice.BOND_BONDED);
                        if (bs == android.bluetooth.BluetoothDevice.BOND_BONDED && d.getAddress().equalsIgnoreCase(pendingBtConnectAddress)) {
                            pendingBtConnectAddress = null;
                            if (!connectA2dpDevice(d)) {
                                if (prev != null) prev.put("connecting", false);
                                notifyBtConnectResult(d.getAddress(), "error", "a2dp_blocked");
                            }
                        } else if (bs == android.bluetooth.BluetoothDevice.BOND_NONE && (prevBs == android.bluetooth.BluetoothDevice.BOND_BONDING || d.getAddress().equalsIgnoreCase(pendingBtConnectAddress))) {
                            if (d.getAddress().equalsIgnoreCase(pendingBtConnectAddress)) pendingBtConnectAddress = null;
                            if (prev != null) prev.put("connecting", false);
                            notifyBtConnectResult(d.getAddress(), "error", "pair_failed");
                        }
                    }
                } else if (android.bluetooth.BluetoothA2dp.ACTION_CONNECTION_STATE_CHANGED.equals(act)) {
                    android.bluetooth.BluetoothDevice d = intent.getParcelableExtra(android.bluetooth.BluetoothDevice.EXTRA_DEVICE);
                    int st = intent.getIntExtra(android.bluetooth.BluetoothProfile.EXTRA_STATE, android.bluetooth.BluetoothProfile.STATE_DISCONNECTED);
                    int prevSt = intent.getIntExtra(android.bluetooth.BluetoothProfile.EXTRA_PREVIOUS_STATE, android.bluetooth.BluetoothProfile.STATE_DISCONNECTED);
                    if (d != null && d.getAddress() != null) {
                        JSONObject prev = discoveredBtAudio.get(d.getAddress());
                        if (prev != null) {
                            prev.put("connected", st == android.bluetooth.BluetoothProfile.STATE_CONNECTED);
                            prev.put("connecting", st == android.bluetooth.BluetoothProfile.STATE_CONNECTING);
                        }
                        if (st == android.bluetooth.BluetoothProfile.STATE_CONNECTED) {
                            notifyBtConnectResult(d.getAddress(), "connected", "");
                        } else if (st == android.bluetooth.BluetoothProfile.STATE_DISCONNECTED && prevSt == android.bluetooth.BluetoothProfile.STATE_CONNECTING) {
                            notifyBtConnectResult(d.getAddress(), "error", "connect_failed");
                        }
                    }
                }
            } catch (Throwable ignored) {}
        }
    };

    private void registerBtDiscoveryReceiver() {
        if (btReceiverRegistered) return;
        try {
            android.content.IntentFilter f = new android.content.IntentFilter();
            f.addAction(android.bluetooth.BluetoothDevice.ACTION_FOUND);
            f.addAction(android.bluetooth.BluetoothAdapter.ACTION_DISCOVERY_STARTED);
            f.addAction(android.bluetooth.BluetoothAdapter.ACTION_DISCOVERY_FINISHED);
            f.addAction(android.bluetooth.BluetoothDevice.ACTION_BOND_STATE_CHANGED);
            f.addAction(android.bluetooth.BluetoothA2dp.ACTION_CONNECTION_STATE_CHANGED);
            if (Build.VERSION.SDK_INT >= 33) {
                registerReceiver(btDiscoveryReceiver, f, Context.RECEIVER_EXPORTED);
            } else {
                registerReceiver(btDiscoveryReceiver, f);
            }
            btReceiverRegistered = true;
        } catch (Throwable ignored) {}
    }

    private void startBluetoothDiscoveryInternal() {
        try {
            if (!hasNearbyPermissionInternal()) return;
            android.bluetooth.BluetoothAdapter ad = android.bluetooth.BluetoothAdapter.getDefaultAdapter();
            if (ad == null || !ad.isEnabled()) return;
            ensureBtA2dpProxy();
            registerBtDiscoveryReceiver();
            if (ad.isDiscovering()) ad.cancelDiscovery();
            ad.startDiscovery();
        } catch (Throwable ignored) {}
    }

    private void stopBluetoothDiscoveryInternal() {
        try {
            btDiscovering = false;
            android.bluetooth.BluetoothAdapter ad = android.bluetooth.BluetoothAdapter.getDefaultAdapter();
            if (ad != null && hasNearbyPermissionInternal() && ad.isDiscovering()) {
                ad.cancelDiscovery();
            }
        } catch (Throwable ignored) {}
    }

    private String getBluetoothAudioDevicesJsonInternal() {
        JSONArray arr = new JSONArray();
        try {
            if (!hasNearbyPermissionInternal()) return arr.toString();
            android.bluetooth.BluetoothAdapter ad = android.bluetooth.BluetoothAdapter.getDefaultAdapter();
            if (ad == null || !ad.isEnabled()) return arr.toString();
            ensureBtA2dpProxy();
            java.util.Set<String> connectedAddrs = new java.util.HashSet<>();
            if (btA2dpProxy != null) {
                try {
                    for (android.bluetooth.BluetoothDevice cd : btA2dpProxy.getConnectedDevices()) {
                        if (cd != null && cd.getAddress() != null) connectedAddrs.add(cd.getAddress().toUpperCase(java.util.Locale.US));
                    }
                } catch (Throwable ignored) {}
            }
            java.util.LinkedHashMap<String, JSONObject> merged = new java.util.LinkedHashMap<>();
            java.util.Set<android.bluetooth.BluetoothDevice> bonded = ad.getBondedDevices();
            if (bonded != null) {
                for (android.bluetooth.BluetoothDevice d : bonded) {
                    if (!isBluetoothAudioDevice(d)) continue;
                    String addr = d.getAddress();
                    if (addr == null || addr.isEmpty()) continue;
                    String nm = d.getName() == null ? "" : d.getName().trim();
                    if (nm.isEmpty()) continue;
                    boolean isConn = connectedAddrs.contains(addr.toUpperCase(java.util.Locale.US));
                    JSONObject prev = discoveredBtAudio.get(addr);
                    boolean isConnecting = prev != null && prev.optBoolean("connecting", false) && !isConn;
                    JSONObject o = new JSONObject();
                    o.put("name", nm);
                    o.put("address", addr);
                    o.put("bonded", true);
                    o.put("connected", isConn);
                    o.put("connecting", isConnecting);
                    merged.put(addr.toUpperCase(java.util.Locale.US), o);
                }
            }
            for (java.util.Map.Entry<String, JSONObject> e : discoveredBtAudio.entrySet()) {
                String k = e.getKey().toUpperCase(java.util.Locale.US);
                if (!merged.containsKey(k)) {
                    JSONObject o = new JSONObject(e.getValue().toString());
                    o.put("connected", connectedAddrs.contains(k));
                    merged.put(k, o);
                }
            }
            for (JSONObject o : merged.values()) arr.put(o);
        } catch (Throwable ignored) {}
        return arr.toString();
    }

    private boolean connectA2dpDevice(android.bluetooth.BluetoothDevice dev) {
        if (dev == null) return false;
        try {
            if (btA2dpProxy != null) {
                java.lang.reflect.Method m = android.bluetooth.BluetoothA2dp.class.getMethod("connect", android.bluetooth.BluetoothDevice.class);
                m.setAccessible(true);
                Object res = m.invoke(btA2dpProxy, dev);
                if (res instanceof Boolean && (Boolean) res) return true;
            }
        } catch (Throwable ignored) {}
        return false;
    }

    private void notifyBtConnectResult(String address, String status, String reason) {
        if (address == null) return;
        callJs("window.__onBtConnectResult&&window.__onBtConnectResult("
                + JSONObject.quote(address) + ","
                + JSONObject.quote(status == null ? "" : status) + ","
                + JSONObject.quote(reason == null ? "" : reason) + ")");
    }

    private boolean connectBluetoothAudioDeviceInternal(String address) {
        try {
            if (address == null || address.trim().isEmpty()) {
                notifyBtConnectResult(address, "error", "invalid_device");
                return false;
            }
            if (!hasNearbyPermissionInternal()) {
                notifyBtConnectResult(address, "error", "no_permission");
                return false;
            }
            android.bluetooth.BluetoothAdapter ad = android.bluetooth.BluetoothAdapter.getDefaultAdapter();
            if (ad == null || !ad.isEnabled()) {
                notifyBtConnectResult(address, "error", "bt_off");
                return false;
            }
            if (ad.isDiscovering()) ad.cancelDiscovery();
            ensureBtA2dpProxy();
            android.bluetooth.BluetoothDevice dev = ad.getRemoteDevice(address.trim());
            if (dev == null) {
                notifyBtConnectResult(address, "error", "invalid_device");
                return false;
            }
            JSONObject entry = discoveredBtAudio.get(dev.getAddress());
            if (entry != null) entry.put("connecting", true);
            if (dev.getBondState() != android.bluetooth.BluetoothDevice.BOND_BONDED) {
                pendingBtConnectAddress = dev.getAddress();
                if (dev.createBond()) return true;
                pendingBtConnectAddress = null;
                if (entry != null) entry.put("connecting", false);
                notifyBtConnectResult(dev.getAddress(), "error", "pair_failed");
                return false;
            }
            if (btA2dpProxy == null) {
                if (entry != null) entry.put("connecting", false);
                notifyBtConnectResult(dev.getAddress(), "error", "proxy_unavailable");
                return false;
            }
            if (connectA2dpDevice(dev)) return true;
            if (entry != null) entry.put("connecting", false);
            notifyBtConnectResult(dev.getAddress(), "error", "a2dp_blocked");
        } catch (Throwable ignored) {
            notifyBtConnectResult(address, "error", "connect_failed");
        }
        return false;
    }

    private String phoneDeviceName(String fallback) {
        try {
            String n = android.provider.Settings.Global.getString(getContentResolver(), "device_name");
            if (n != null && !n.trim().isEmpty()) return n.trim();
        } catch (Throwable ignored) {}
        String model = Build.MODEL == null ? "" : Build.MODEL.trim();
        String mf = Build.MANUFACTURER == null ? "" : Build.MANUFACTURER.trim();
        if (!model.isEmpty()) {
            if (!mf.isEmpty() && !model.toLowerCase().startsWith(mf.toLowerCase())) {
                return mf.substring(0, 1).toUpperCase() + mf.substring(1) + " " + model;
            }
            return model;
        }
        return fallback == null ? "" : fallback;
    }

    private String getOutputDevicesJsonInternal() {
        JSONArray arr = new JSONArray();
        try {
            android.media.AudioManager am = (android.media.AudioManager) getSystemService(AUDIO_SERVICE);
            android.media.AudioDeviceInfo[] devs = am.getDevices(android.media.AudioManager.GET_DEVICES_OUTPUTS);
            java.util.Set<Integer> routed = new java.util.HashSet<>();
            if (Build.VERSION.SDK_INT >= 33) {
                try {
                    android.media.AudioAttributes aa = new android.media.AudioAttributes.Builder()
                            .setUsage(android.media.AudioAttributes.USAGE_MEDIA)
                            .setContentType(android.media.AudioAttributes.CONTENT_TYPE_MUSIC).build();
                    for (android.media.AudioDeviceInfo d : am.getAudioDevicesForAttributes(aa)) routed.add(d.getId());
                } catch (Throwable ignored) {}
            }
            boolean anyBt = false, anyWired = false;
            List<JSONObject> items = new ArrayList<>();
            for (android.media.AudioDeviceInfo d : devs) {
                int t = d.getType();
                String kind;
                if (t == android.media.AudioDeviceInfo.TYPE_BUILTIN_SPEAKER) kind = "speaker";
                else if (t == android.media.AudioDeviceInfo.TYPE_BLUETOOTH_A2DP || (Build.VERSION.SDK_INT >= 31 && (t == android.media.AudioDeviceInfo.TYPE_BLE_HEADSET || t == android.media.AudioDeviceInfo.TYPE_BLE_SPEAKER || t == android.media.AudioDeviceInfo.TYPE_BLE_BROADCAST))) { kind = "bluetooth"; anyBt = true; }
                else if (t == android.media.AudioDeviceInfo.TYPE_WIRED_HEADPHONES || t == android.media.AudioDeviceInfo.TYPE_WIRED_HEADSET) { kind = "wired"; anyWired = true; }
                else if (t == android.media.AudioDeviceInfo.TYPE_USB_DEVICE || t == android.media.AudioDeviceInfo.TYPE_USB_HEADSET || t == android.media.AudioDeviceInfo.TYPE_USB_ACCESSORY) { kind = "usb"; anyWired = true; }
                else if (t == android.media.AudioDeviceInfo.TYPE_HDMI || t == android.media.AudioDeviceInfo.TYPE_HDMI_ARC) kind = "hdmi";
                else if (t == android.media.AudioDeviceInfo.TYPE_HEARING_AID) kind = "hearing";
                else continue;   // bỏ SCO/cuộc gọi/ống nghe
                JSONObject o = new JSONObject();
                o.put("id", d.getId());
                o.put("kind", kind);
                CharSequence nm = d.getProductName();
                String nmStr = nm == null ? "" : nm.toString();
                // Loa ngoài: hiện tên thiết bị (tên người dùng đặt trong Cài đặt, không có thì hãng + model)
                if ("speaker".equals(kind)) nmStr = phoneDeviceName(nmStr);
                o.put("name", nmStr);
                items.add(o);
            }
            for (JSONObject o : items) {
                boolean active;
                if (Build.VERSION.SDK_INT >= 33 && !routed.isEmpty()) active = routed.contains(o.getInt("id"));
                else {
                    String k = o.getString("kind");
                    active = anyBt ? k.equals("bluetooth") : anyWired ? (k.equals("wired") || k.equals("usb")) : k.equals("speaker");
                }
                int pref = NativeAudio.preferredOutputId();
                if (pref >= 0) { boolean has = false; for (JSONObject x : items) if (x.getInt("id") == pref) has = true; if (has) { active = o.getInt("id") == pref; o.put("pref", active); } }
                o.put("active", active);
                arr.put(o);
            }
        } catch (Throwable ignored) {}
        return arr.toString();
    }

    private boolean hasMediaPermissionInternal() {
        if (Build.VERSION.SDK_INT >= 33) {
            return checkSelfPermission(Manifest.permission.READ_MEDIA_AUDIO) == PackageManager.PERMISSION_GRANTED;
        }
        return checkSelfPermission(Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED;
    }

    private boolean hasNotificationPermissionInternal() {
        if (Build.VERSION.SDK_INT >= 33) {
            return checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED;
        }
        return true;
    }

    private java.util.Set<String> getExcludedDirsSet() {
        java.util.Set<String> raw = getSharedPreferences("app", MODE_PRIVATE).getStringSet("excluded_dirs", null);
        java.util.Set<String> out = new java.util.HashSet<>();
        if (raw != null) {
            for (String p : raw) {
                if (p != null && !p.trim().isEmpty()) {
                    String norm = p.trim();
                    while (norm.length() > 1 && norm.endsWith("/")) norm = norm.substring(0, norm.length() - 1);
                    out.add(norm);
                }
            }
        }
        return out;
    }

    private boolean isPathExcluded(String parentDir, java.util.Set<String> excluded) {
        if (excluded.isEmpty() || parentDir == null || parentDir.isEmpty()) return false;
        String norm = parentDir;
        while (norm.length() > 1 && norm.endsWith("/")) norm = norm.substring(0, norm.length() - 1);
        for (String ex : excluded) {
            if (norm.equalsIgnoreCase(ex) || norm.toLowerCase().startsWith(ex.toLowerCase() + "/")) {
                return true;
            }
        }
        return false;
    }

    private boolean isSystemSoundFilePath(String path) {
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

    private boolean isAudioFileName(String ln) {
        if (ln == null) return false;
        return ln.endsWith(".mp3") || ln.endsWith(".m4a") || ln.endsWith(".aac")
                || ln.endsWith(".flac") || ln.endsWith(".ogg") || ln.endsWith(".oga")
                || ln.endsWith(".opus") || ln.endsWith(".wav") || ln.endsWith(".wma")
                || ln.endsWith(".amr") || ln.endsWith(".3ga") || ln.endsWith(".m4b")
                || ln.endsWith(".alac") || ln.endsWith(".aiff") || ln.endsWith(".aif");
    }

    private String guessAudioMime(String ln) {
        if (ln == null) return "audio/mpeg";
        if (ln.endsWith(".flac")) return "audio/flac";
        if (ln.endsWith(".m4a") || ln.endsWith(".aac") || ln.endsWith(".m4b")) return "audio/mp4";
        if (ln.endsWith(".ogg") || ln.endsWith(".oga")) return "audio/ogg";
        if (ln.endsWith(".opus")) return "audio/opus";
        if (ln.endsWith(".wav")) return "audio/wav";
        return "audio/mpeg";
    }

    private void walkStorageForAudio(File dir, int depth, java.util.Set<String> excluded,
                                     boolean autoScanLrc, boolean scanNoMedia, int gen,
                                     java.util.Map<String, String> lrcByStem,
                                     List<File> outAudio, java.util.Set<String> visitedDirs) {
        if (gen != scanGen.get()) return;
        if (dir == null || depth > 24 || !dir.isDirectory() || !dir.canRead()) return;
        String dirPath = dir.getAbsolutePath();
        if (dirPath.contains("/.")) return;
        String lowPath = dirPath.toLowerCase();
        if (lowPath.endsWith("/android/data") || lowPath.endsWith("/android/obb")
                || lowPath.contains("/android/data/") || lowPath.contains("/android/obb/")) return;
        if (depth == 1) {
            String top = dir.getName() == null ? "" : dir.getName().toLowerCase();
            if ("android".equals(top) || "obb".equals(top) || "coloros".equals(top)
                    || "miui".equals(top) || "heytap".equals(top)
                    || "notifications".equals(top) || "ringtones".equals(top) || "alarms".equals(top)) return;
        }
        if (isPathExcluded(dirPath, excluded)) return;
        try {
            String canon = dir.getCanonicalPath();
            if (visitedDirs != null && !visitedDirs.add(canon)) return;
        } catch (Throwable ignored) {}
        File[] children = dir.listFiles();
        if (children == null) return;
        for (File ch : children) {
            if (ch == null) continue;
            String nm = ch.getName();
            if (nm == null || nm.startsWith(".")) continue;
            if (ch.isDirectory()) {
                if (!scanNoMedia && new File(ch, ".nomedia").exists()) continue;
                walkStorageForAudio(ch, depth + 1, excluded, autoScanLrc, scanNoMedia, gen, lrcByStem, outAudio, visitedDirs);
            } else if (ch.isFile() && ch.length() > 0) {
                String ln = nm.toLowerCase();
                if (autoScanLrc && ln.endsWith(".lrc")) {
                    int dot = nm.lastIndexOf('.');
                    String stem = (dot > 0 ? nm.substring(0, dot) : nm).toLowerCase();
                    String key = dirPath.toLowerCase() + "/" + stem;
                    if (!lrcByStem.containsKey(key)) {
                        lrcByStem.put(key, Uri.fromFile(ch).toString());
                    }
                } else if (isAudioFileName(ln)) {
                    outAudio.add(ch);
                }
            }
        }
    }

    private void scanAllDeviceAudioInternal(final boolean clearExisting) {
        if (!hasMediaPermissionInternal() && !hasAllFilesAccessInternal()) {
            callJs("window.__onAndroidLibraryScanDone&&window.__onAndroidLibraryScanDone(0, true)");
            return;
        }
        final int gen = scanGen.incrementAndGet();
        new Thread(() -> {
            // Dọn trước các tệp nhạc chuông/thông báo/báo thức do Media Player tạo ra nếu không còn là mặc định của hệ thống
            cleanupUnusedManagedSoundsSync(this, null);
            java.util.Set<String> managedSoundKeys = loadManagedSoundKeys();
            List<JSONObject> phase1 = new ArrayList<>();
            java.util.Set<String> seenPaths = new java.util.HashSet<>();
            java.util.Set<String> excluded = getExcludedDirsSet();
            android.content.SharedPreferences appSp = getSharedPreferences("app", MODE_PRIVATE);
            int minDurSec = Math.max(0, appSp.getInt("min_duration_sec", 0));
            long minDurMs = minDurSec * 1000L;
            boolean autoScanLrc = appSp.getBoolean("auto_scan_lrc", true);
            final boolean scanNoMedia = appSp.getBoolean("scan_nomedia", false);
            java.util.Map<String, String> lrcByStem = new java.util.HashMap<>();
            if (autoScanLrc) try {
                // Quét cả tệp .lrc qua MediaStore.Files nếu có quyền để tự ghép lời bài hát
                android.net.Uri filesUri = android.provider.MediaStore.Files.getContentUri("external");
                try (Cursor fc = getContentResolver().query(filesUri,
                        new String[]{android.provider.MediaStore.MediaColumns._ID, android.provider.MediaStore.MediaColumns.DATA},
                        "LOWER(" + android.provider.MediaStore.MediaColumns.DATA + ") LIKE '%.lrc'",
                        null, null)) {
                    if (fc != null) {
                        int idCol = fc.getColumnIndex(android.provider.MediaStore.MediaColumns._ID);
                        int dataCol = fc.getColumnIndex(android.provider.MediaStore.MediaColumns.DATA);
                        while (fc.moveToNext()) {
                            String lrcPath = dataCol >= 0 ? fc.getString(dataCol) : null;
                            if (lrcPath == null || lrcPath.isEmpty()) continue;
                            File lf = new File(lrcPath);
                            String parent = lf.getParent();
                            if (isPathExcluded(parent, excluded)) continue;
                            String name = lf.getName();
                            int dot = name.lastIndexOf('.');
                            String stem = (dot > 0 ? name.substring(0, dot) : name).toLowerCase();
                            String key = (parent == null ? "" : parent.toLowerCase()) + "/" + stem;
                            long fid = idCol >= 0 ? fc.getLong(idCol) : -1L;
                            if (fid >= 0) {
                                lrcByStem.put(key, android.content.ContentUris.withAppendedId(filesUri, fid).toString());
                            }
                        }
                    }
                } catch (Throwable ignored) {}
            } catch (Throwable ignored) {}

            // PHA 1 (Tức thì): Quét MediaStore không chặn bởi MediaMetadataRetriever -> đẩy ngay lên giao diện
            try {
                android.net.Uri audioUri = android.provider.MediaStore.Audio.Media.EXTERNAL_CONTENT_URI;
                String[] proj = new String[]{
                        android.provider.MediaStore.Audio.Media._ID,
                        android.provider.MediaStore.Audio.Media.DISPLAY_NAME,
                        android.provider.MediaStore.Audio.Media.DATA,
                        android.provider.MediaStore.Audio.Media.MIME_TYPE,
                        android.provider.MediaStore.Audio.Media.SIZE,
                        android.provider.MediaStore.Audio.Media.DATE_MODIFIED,
                        android.provider.MediaStore.Audio.Media.DURATION,
                        android.provider.MediaStore.Audio.Media.TITLE,
                        android.provider.MediaStore.Audio.Media.ARTIST,
                        android.provider.MediaStore.Audio.Media.ALBUM,
                        android.provider.MediaStore.Audio.Media.ALBUM_ID,
                        android.provider.MediaStore.Audio.Media.YEAR,
                        android.provider.MediaStore.Audio.Media.IS_MUSIC,
                        android.provider.MediaStore.Audio.Media.IS_NOTIFICATION,
                        android.provider.MediaStore.Audio.Media.IS_RINGTONE,
                        android.provider.MediaStore.Audio.Media.IS_ALARM
                };
                if (Build.VERSION.SDK_INT >= 30) {
                    // ALBUM_ARTIST chỉ có trong MediaStore từ Android 11
                    proj = java.util.Arrays.copyOf(proj, proj.length + 1);
                    proj[proj.length - 1] = "album_artist";
                }
                String sel = android.provider.MediaStore.Audio.Media.DATA + " IS NOT NULL";
                try (Cursor c = getContentResolver().query(audioUri, proj, sel, null,
                        android.provider.MediaStore.Audio.Media.DATE_ADDED + " DESC")) {
                    if (c != null) {
                        int idCol = c.getColumnIndexOrThrow(android.provider.MediaStore.Audio.Media._ID);
                        int nameCol = c.getColumnIndex(android.provider.MediaStore.Audio.Media.DISPLAY_NAME);
                        int dataCol = c.getColumnIndex(android.provider.MediaStore.Audio.Media.DATA);
                        int mimeCol = c.getColumnIndex(android.provider.MediaStore.Audio.Media.MIME_TYPE);
                        int sizeCol = c.getColumnIndex(android.provider.MediaStore.Audio.Media.SIZE);
                        int modCol = c.getColumnIndex(android.provider.MediaStore.Audio.Media.DATE_MODIFIED);
                        int durCol = c.getColumnIndex(android.provider.MediaStore.Audio.Media.DURATION);
                        int titleCol = c.getColumnIndex(android.provider.MediaStore.Audio.Media.TITLE);
                        int artistCol = c.getColumnIndex(android.provider.MediaStore.Audio.Media.ARTIST);
                        int albumCol = c.getColumnIndex(android.provider.MediaStore.Audio.Media.ALBUM);
                        int albumIdCol = c.getColumnIndex(android.provider.MediaStore.Audio.Media.ALBUM_ID);
                        int albumArtistCol = c.getColumnIndex("album_artist");
                        int yearCol = c.getColumnIndex(android.provider.MediaStore.Audio.Media.YEAR);
                        int isMusicCol = c.getColumnIndex(android.provider.MediaStore.Audio.Media.IS_MUSIC);
                        int isNotifCol = c.getColumnIndex(android.provider.MediaStore.Audio.Media.IS_NOTIFICATION);
                        int isRingCol = c.getColumnIndex(android.provider.MediaStore.Audio.Media.IS_RINGTONE);
                        int isAlarmCol = c.getColumnIndex(android.provider.MediaStore.Audio.Media.IS_ALARM);
                        while (c.moveToNext()) {
                            long audioId = c.getLong(idCol);
                            String path = dataCol >= 0 ? c.getString(dataCol) : null;
                            if (path == null || path.isEmpty()) continue;
                            File f = new File(path);
                            if (!f.exists() || f.length() <= 0) continue;
                            String parent = f.getParent();
                            if (parent != null && parent.contains("/.")) continue;
                            if (isPathExcluded(parent, excluded)) continue;

                            String dispName = (nameCol >= 0 ? c.getString(nameCol) : null);
                            if (dispName == null || dispName.isEmpty()) dispName = f.getName();
                            String ln = dispName.toLowerCase();
                            if (ln.endsWith(".mp4") || ln.endsWith(".m4v") || ln.endsWith(".webm")
                                    || ln.endsWith(".mkv") || ln.endsWith(".mov") || ln.endsWith(".ogv")
                                    || ln.endsWith(".3gp") || ln.endsWith(".avi")) continue;

                            boolean isMusic = isMusicCol < 0 || c.getInt(isMusicCol) != 0;
                            boolean isSysSound = (isNotifCol >= 0 && c.getInt(isNotifCol) != 0)
                                    || (isRingCol >= 0 && c.getInt(isRingCol) != 0)
                                    || (isAlarmCol >= 0 && c.getInt(isAlarmCol) != 0);
                            if (isSysSound && !isMusic) {
                                seenPaths.add(path.toLowerCase());
                                continue;
                            }

                            long durMs = durCol >= 0 ? c.getLong(durCol) : 0L;
                            if (minDurMs > 0 && durMs > 0 && durMs < minDurMs) {
                                seenPaths.add(path.toLowerCase());
                                continue;
                            }

                            String mTitle = titleCol >= 0 ? c.getString(titleCol) : "";
                            String mArtist = artistCol >= 0 ? c.getString(artistCol) : "";
                            String mAlbum = albumCol >= 0 ? c.getString(albumCol) : "";
                            int mYear = yearCol >= 0 ? c.getInt(yearCol) : 0;
                            if (mArtist == null || "<unknown>".equalsIgnoreCase(mArtist.trim())) mArtist = "";
                            if (mAlbum == null || "<unknown>".equalsIgnoreCase(mAlbum.trim())) mAlbum = "";
                            Uri itemUri = android.content.ContentUris.withAppendedId(audioUri, audioId);
                            if (isManagedSoundAlbum(mAlbum) || isManagedSoundTracked(managedSoundKeys, path, itemUri.toString(), audioId)) {
                                // Double-check: nếu không còn là âm thanh mặc định của hệ thống thì dọn ngay cả trong lúc quét
                                cleanupUnusedManagedSoundsSync(MainActivity.this, null);
                                managedSoundKeys = loadManagedSoundKeys();
                                if (isManagedSoundAlbum(mAlbum) || isManagedSoundTracked(managedSoundKeys, path, itemUri.toString(), audioId)) {
                                    seenPaths.add(path.toLowerCase());
                                    continue;
                                }
                            }
                            if (isSystemSoundFilePath(path)) continue;

                            seenPaths.add(path.toLowerCase());
                            String id = idForLocation(path);
                            if (id == null || served.get(id) == null) {
                                id = String.valueOf(nextId.getAndIncrement());
                            }
                            served.put(id, itemUri);
                            servedLocations.put(id, path);
                            long albumId = albumIdCol >= 0 ? c.getLong(albumIdCol) : -1L;
                            if (albumId > 0) servedAlbumIds.put(id, albumId);

                            JSONObject o = new JSONObject();
                            o.put("id", id);
                            o.put("location", path);
                            o.put("uri", itemUri.toString());
                            o.put("url", "https://" + ASSET_HOST + "/f/" + id);
                            o.put("artUrl", "https://" + ASSET_HOST + "/art/" + id);
                            o.put("name", dispName);
                            if (mTitle != null && !mTitle.trim().isEmpty()) o.put("title", mTitle.trim());
                            if (!mArtist.trim().isEmpty()) o.put("artist", mArtist.trim());
                            if (!mAlbum.trim().isEmpty()) o.put("album", mAlbum.trim());
                            if (albumArtistCol >= 0) {
                                String aa = c.getString(albumArtistCol);
                                if (aa != null && !aa.trim().isEmpty() && !"<unknown>".equalsIgnoreCase(aa.trim())) o.put("albumArtist", aa.trim());
                            }
                            if (mYear > 0) o.put("year", String.valueOf(mYear));
                            String mime = mimeCol >= 0 ? c.getString(mimeCol) : "";
                            o.put("type", (mime == null || mime.isEmpty()) ? guessAudioMime(ln) : mime);
                            o.put("size", sizeCol >= 0 ? c.getLong(sizeCol) : f.length());
                            o.put("modified", modCol >= 0 ? c.getLong(modCol) * 1000L : f.lastModified());
                            o.put("fromLibrary", true);

                            int dot = dispName.lastIndexOf('.');
                            String stem = (dot > 0 ? dispName.substring(0, dot) : dispName).toLowerCase();
                            String lrcKey = (parent == null ? "" : parent.toLowerCase()) + "/" + stem;
                            String lrcUriStr = lrcByStem.get(lrcKey);
                            if (lrcUriStr != null) {
                                String lrcId = String.valueOf(nextId.getAndIncrement());
                                served.put(lrcId, Uri.parse(lrcUriStr));
                                o.put("lrcUrl", "https://" + ASSET_HOST + "/f/" + lrcId);
                            }
                            phase1.add(o);
                        }
                    }
                }
            } catch (Throwable ignored) {}

            if (gen != scanGen.get()) return;
            final boolean clearedInPhase1 = clearExisting;
            if (!phase1.isEmpty()) {
                final List<JSONObject> batch1 = phase1;
                runOnUiThread(() -> {
                    if (gen != scanGen.get()) return;
                    if (clearedInPhase1) {
                        callJs("window.__clearLibraryTracksBeforeScan&&window.__clearLibraryTracksBeforeScan()");
                    }
                    // Chia đợt ~500 bài: những bài đầu hiện sớm, trang không phải xử lý một cục JSON khổng lồ
                    final int CH = 500;
                    for (int from = 0; from < batch1.size(); from += CH) {
                        final List<JSONObject> part = new ArrayList<>(batch1.subList(from, Math.min(batch1.size(), from + CH)));
                        pingHandler.postDelayed(() -> { if (gen != scanGen.get()) return; pending.addAll(part); flushPending(); }, from == 0 ? 0 : (from / CH) * 60L);
                    }
                });
            }

            // PHA 2 (Chạy nền đầy đủ): Luôn quét hết toàn bộ cây thư mục trên bộ nhớ để không bỏ sót bài/thư mục nào (kể cả khi MediaStore chưa kịp cập nhật)
            List<File> fsAudioFiles = new ArrayList<>();
            try {
                File extRoot = android.os.Environment.getExternalStorageDirectory();
                if (extRoot != null && extRoot.exists() && extRoot.canRead()) {
                    java.util.Set<String> visited = new java.util.HashSet<>();
                    walkStorageForAudio(extRoot, 0, excluded, autoScanLrc, scanNoMedia, gen, lrcByStem, fsAudioFiles, visited);
                    // Thẻ SD / ổ USB: gốc suy ra từ thư mục riêng của app trên từng volume (…/Android/data/<pkg>/files)
                    try {
                        File[] vols = getExternalFilesDirs(null);
                        if (vols != null) for (File vd : vols) {
                            if (vd == null) continue;
                            String vp = vd.getAbsolutePath();
                            int ai = vp.indexOf("/Android/");
                            if (ai <= 0) continue;
                            File vr = new File(vp.substring(0, ai));
                            if (vr.equals(extRoot)) continue;
                            walkStorageForAudio(vr, 0, excluded, autoScanLrc, scanNoMedia, gen, lrcByStem, fsAudioFiles, visited);
                        }
                    } catch (Throwable ignored) {}
                }
            } catch (Throwable ignored) {}

            if (gen != scanGen.get()) return;
            List<JSONObject> phase2 = new ArrayList<>();
            for (File f : fsAudioFiles) {
                try {
                    String path = f.getAbsolutePath();
                    if (seenPaths.contains(path.toLowerCase())) continue;
                    Uri itemUri = Uri.fromFile(f);
                    if (isManagedSoundTracked(managedSoundKeys, path, itemUri.toString(), -1L)) continue;
                    if (isSystemSoundFilePath(path)) continue;
                    String dispName = f.getName();
                    String ln = dispName.toLowerCase();
                    String parent = f.getParent();

                    seenPaths.add(path.toLowerCase());
                    String id = String.valueOf(nextId.getAndIncrement());
                    served.put(id, itemUri);
                    servedLocations.put(id, path);

                    JSONObject o = new JSONObject();
                    o.put("id", id);
                    o.put("location", path);
                    o.put("uri", itemUri.toString());
                    o.put("url", "https://" + ASSET_HOST + "/f/" + id);
                    o.put("artUrl", "https://" + ASSET_HOST + "/art/" + id);
                    o.put("name", dispName);
                    o.put("type", guessAudioMime(ln));
                    o.put("size", f.length());
                    o.put("modified", f.lastModified());
                    o.put("fromLibrary", true);

                    int dot = dispName.lastIndexOf('.');
                    String stem = (dot > 0 ? dispName.substring(0, dot) : dispName).toLowerCase();
                    String lrcKey = (parent == null ? "" : parent.toLowerCase()) + "/" + stem;
                    String lrcUriStr = lrcByStem.get(lrcKey);
                    if (lrcUriStr != null) {
                        String lrcId = String.valueOf(nextId.getAndIncrement());
                        served.put(lrcId, Uri.parse(lrcUriStr));
                        o.put("lrcUrl", "https://" + ASSET_HOST + "/f/" + lrcId);
                    }
                    phase2.add(o);
                } catch (Throwable ignored) {}
            }

            final long doneDelay = phase1.isEmpty() ? 0L : ((phase1.size() - 1) / 500) * 60L + 150L;   // sau đợt bài cuối đã được gửi
            final int totalCount = phase1.size() + phase2.size();
            final boolean needClearHere = clearedInPhase1 && phase1.isEmpty();
            final List<JSONObject> batch2 = phase2;
            runOnUiThread(() -> {
                if (gen != scanGen.get()) return;
                if (needClearHere) {
                    callJs("window.__clearLibraryTracksBeforeScan&&window.__clearLibraryTracksBeforeScan()");
                }
                if (!batch2.isEmpty()) {
                    pending.addAll(batch2);
                    flushPending();
                }
                pingHandler.postDelayed(() -> { if (gen != scanGen.get()) return; callJs("window.__onAndroidLibraryScanDone&&window.__onAndroidLibraryScanDone(" + totalCount + ", false)"); }, doneDelay);
            });
        }).start();
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        if (req == 43 || req == 44) {
            boolean gotPick = res == RESULT_OK && data != null && (data.getData() != null || data.getClipData() != null);
            // Người dùng bấm Huỷ/Back trong picker -> chỉ đóng sheet, quay lại màn hình trước; có kết quả OK nhưng rỗng mới báo lỗi
            pickerState(gotPick || res != RESULT_OK ? "done" : "error");
            if (res != RESULT_OK || data == null) { callJs("window.addBtnCancel&&addBtnCancel()"); }
            else if (req == 44 && data.getData() != null) {
                takePersistableRwPermission(data.getData(), data);
                scanTree(data.getData());
            } else {
                List<Uri> l = new ArrayList<>();
                if (data.getClipData() != null) {
                    for (int k = 0; k < data.getClipData().getItemCount(); k++) {
                        Uri itemUri = data.getClipData().getItemAt(k).getUri();
                        takePersistableRwPermission(itemUri, data);
                        l.add(itemUri);
                    }
                } else if (data.getData() != null) {
                    takePersistableRwPermission(data.getData(), data);
                    l.add(data.getData());
                }
                if (l.isEmpty()) callJs("window.addBtnCancel&&addBtnCancel()"); else queueUris(l);
            }
        } else if (req == 46) {
            waitingUnknownSourcePermission = false;
            String resumeUrl = pendingUpdateUrl;
            pendingUpdateUrl = null;
            if (canInstallUnknownSources()) {
                File apkFile = new File(new File(getCacheDir(), "updates"), "MediaPlayer-update.apk");
                if (apkFile.exists() && apkFile.length() > 0) {
                    launchApkInstaller(apkFile);
                } else if (resumeUrl != null && !resumeUrl.isEmpty()) {
                    startUpdateDownloadInternal(resumeUrl);
                }
            } else {
                callJs("window.__onAndroidUpdateError&&window.__onAndroidUpdateError(" + JSONObject.quote(
                        isEnglishLang() ? "Permission to install from this source was not granted" : "Chưa cấp quyền cài đặt ứng dụng từ nguồn này") + ")");
            }
        } else if (req == 45) {
            pingHandler.removeCallbacks(installerTimeoutRunnable);
            updateInstallPending = false;
            updateInstallLaunchedAt = 0L;
            if (res == RESULT_OK) {
                callJs("window.__onAndroidUpdateInstalled&&window.__onAndroidUpdateInstalled()");
            } else if (res == RESULT_CANCELED) {
                callJs("window.__onAndroidUpdateError&&window.__onAndroidUpdateError(" + JSONObject.quote(
                        isEnglishLang() ? "Installation cancelled by user or installer error" : "Trình cài đặt đã hủy hoặc báo lỗi cài đặt") + ")");
            }
        } else if (req == 42 && filePathCb != null) {
            Uri[] out = null;
            if (res == RESULT_OK && data != null) {
                if (data.getClipData() != null) {
                    int n = data.getClipData().getItemCount();
                    out = new Uri[n];
                    for (int k = 0; k < n; k++) out[k] = data.getClipData().getItemAt(k).getUri();
                } else if (data.getData() != null) out = new Uri[]{data.getData()};
            }
            filePathCb.onReceiveValue(out);
            filePathCb = null;
            pickerState((out != null && out.length > 0) || res != RESULT_OK ? "done" : "error");
        } else if (req == REQ_DELETE_MEDIA) {
            synchronized (delDoneKeys) {
                if (res == RESULT_OK) delDoneKeys.addAll(delPendingKeys); else delFailed += delPendingKeys.size();
                delPendingKeys.clear();
            }
            reportDelete();
        } else if (req == 47) {
            boolean ignored = isIgnoringBatteryOptimizationsInternal();
            callJs("window.__onAndroidBatteryOptResult&&window.__onAndroidBatteryOptResult(" + ignored + ")");
        }
        super.onActivityResult(req, res, data);
    }

    // ===== Predictive Back (Android 13+ opt-in, mặc định bắt buộc từ Android 16) =====
    // PRIORITY_OVERLAY: WebView (Chromium) tự đăng ký callback back riêng khi có lịch sử điều hướng (history.pushState của mpBackGuard) và sẽ cướp sự kiện nếu dùng DEFAULT.
    // Đăng ký OnBackInvokedCallback thay cho onBackPressed. Từ API 34 dùng OnBackAnimationCallback để nhận tiến trình vuốt
    // và chuyển cho trang chạy hiệu ứng xem trước (thu nhỏ + trượt lớp trên cùng) trước khi quyết định quay lại.
    private Object backCallback;
    private static final boolean PB_DEBUG = false;
    private boolean pbDbgShown, pbStartedSeen;
    private int pbProgCount; private float pbProgMax;

    private void setupPredictiveBack() {
        if (Build.VERSION.SDK_INT < 33) return;
        try {
            final android.window.OnBackInvokedCallback cb;
            if (Build.VERSION.SDK_INT >= 34) {
                cb = new android.window.OnBackAnimationCallback() {
                    @Override public void onBackStarted(android.window.BackEvent e) {
                        if (devConsole != null && devConsole.isVisible()) return;
                        pbDbgShown = true; pbStartedSeen = true; pbProgCount = 0; pbProgMax = 0f;
                        callJs("window.__pbStart&&__pbStart(" + e.getSwipeEdge() + ")");
                    }
                    @Override public void onBackProgressed(android.window.BackEvent e) {
                        pbProgCount++; pbProgMax = Math.max(pbProgMax, e.getProgress());
                        if (devConsole != null && devConsole.isVisible()) return;
                        callJs("window.__pbProgress&&__pbProgress(" + e.getProgress() + "," + e.getSwipeEdge() + ")");
                        if (!pbDbgShown && e.getProgress() > 0.3f) {
                            pbDbgShown = true;
                            runOnUiThread(() -> { if (web != null) web.evaluateJavascript("(function(){return typeof window.__pbStart+'/'+(window.__pbDebugInfo?window.__pbDebugInfo():'noinfo')})()", r -> pbDebug("PB js: " + r)); });
                        }
                    }
                    @Override public void onBackCancelled() {
                        
                        if (devConsole != null && devConsole.isVisible()) return;
                        callJs("window.__pbCancel&&__pbCancel()");
                    }
                    @Override public void onBackInvoked() {
                        if (devConsole != null && devConsole.isVisible()) { devConsole.hide(); return; }
                        final boolean st = pbStartedSeen; pbStartedSeen = false;
                        runOnUiThread(() -> { if (web != null) web.evaluateJavascript("(function(){return typeof window.__pbStart+'/'+(window.__pbDebugInfo?window.__pbDebugInfo():'noinfo')})()", r -> pbDebug("started=" + st + " prog=" + pbProgCount + "/" + pbProgMax + " js=" + r)); });
                        callJs("window.__pbCommit&&__pbCommit()");
                        handleBack();
                    }
                };
            } else {
                cb = new android.window.OnBackInvokedCallback() {
                    @Override public void onBackInvoked() { handleBack(); }
                };
            }
            backCallback = cb;
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(android.window.OnBackInvokedDispatcher.PRIORITY_OVERLAY, cb);
            pbDebug("PB registered API " + Build.VERSION.SDK_INT);
        } catch (Throwable t) { backCallback = null; pbDebug("PB register FAIL: " + t); }
    }

    // TẠM THỜI: chẩn đoán Predictive Back (toast), xoá sau khi tìm ra nguyên nhân
    private void pbDebug(String m) {
        if (!PB_DEBUG) return;
        runOnUiThread(() -> android.widget.Toast.makeText(this, m, android.widget.Toast.LENGTH_SHORT).show());
    }

    private void teardownPredictiveBack() {
        if (Build.VERSION.SDK_INT >= 33 && backCallback != null) {
            try { getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback((android.window.OnBackInvokedCallback) backCallback); } catch (Throwable ignored) {}
            backCallback = null;
        }
    }

    @Override
    public void onBackPressed() {   // Android < 13 (hoặc khi hệ thống vẫn gọi kiểu cũ)
        handleBack();
    }

    private void handleBack() {
        runOnUiThread(() -> {
            if (devConsole != null && devConsole.isVisible()) {
                devConsole.hide();
                return;
            }
            if (customView != null && web != null && web.getWebChromeClient() != null) {
                web.getWebChromeClient().onHideCustomView();
                return;
            }
            if (web == null) {
                try { moveTaskToBack(true); } catch (Throwable ignored) {}
                return;
            }
            web.evaluateJavascript(
                    "(function(){try{if(window.__androidHandleBack&&window.__androidHandleBack())return 'handled';}catch(e){}try{if(window.__showExitConfirmDialog){window.__showExitConfirmDialog();return 'dialog';}}catch(e){}return 'fallback';})()",
                    result -> {
                        String val = result == null ? "" : result.replace("\"", "");
                        if (!"handled".equals(val) && !"dialog".equals(val)) {
                            try { moveTaskToBack(true); } catch (Throwable ignored) {}
                        }
                    }
            );
        });
    }

    @Override
    protected void onSaveInstanceState(Bundle b) {
        super.onSaveInstanceState(b);
        try { if (web != null) web.saveState(b); } catch (Throwable ignored) {}
    }

    @Override
    public void onConfigurationChanged(android.content.res.Configuration c) {
        super.onConfigurationChanged(c);
        callJs("window.__systemAccentChanged&&__systemAccentChanged()");
        callJs("window.__systemThemeChanged&&__systemThemeChanged()");
    }

    @Override
    protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        cancelWatchdogOnLeave();
        callJs("window.__onAndroidLeaveApp&&window.__onAndroidLeaveApp()");
    }

    @Override
    public void onPictureInPictureModeChanged(boolean isInPictureInPictureMode, android.content.res.Configuration newConfig) {
        super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig);
        hideBars(isInPictureInPictureMode);
        callJs("window.__onAndroidPipModeChanged&&window.__onAndroidPipModeChanged(" + isInPictureInPictureMode + ")");
    }

    @Override
    public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        // Khi app đang ở nền và hệ thống báo sắp bị kill vì cạn RAM (TRIM_MEMORY_COMPLETE): chủ động kích hoạt combo tự hủy sạch sẽ
        // Đang có phiên nhạc (dịch vụ foreground giữ app): không tự huỷ — giữ nguyên tiến trình/WebView để quay lại app là hiện ngay thay vì khởi động nguội.
        if (appLeftHome && level >= TRIM_MEMORY_COMPLETE && !NativeAudio.active()) {
            triggerBackgroundSelfDestruct(this, "BG_LOW_MEMORY_KILL",
                    "System triggered TRIM_MEMORY_COMPLETE (level=" + level + ") while app was in background");
        }
    }

    /** Chế độ Tiết kiệm pin của Android đang bật? */
    private boolean powerSaveOn() {
        try {
            android.os.PowerManager pm = (android.os.PowerManager) getSystemService(Context.POWER_SERVICE);
            return pm != null && pm.isPowerSaveMode();
        } catch (Throwable ignored) { return false; }
    }

    private boolean powerSaveReceiverOn = false;
    private final android.content.BroadcastReceiver powerSaveReceiver = new android.content.BroadcastReceiver() {
        @Override public void onReceive(Context c, Intent i) {
            callJs("window.__onPowerSaveChanged&&window.__onPowerSaveChanged(" + powerSaveOn() + ")");
        }
    };

    @Override
    protected void onStart() {
        super.onStart();
        appLeftHome = false;   // quay lại app: trả quyền điều khiển cho WebView (trang sẽ hỏi lại vị trí/bài từ native)
        try {
            if (!powerSaveReceiverOn) {
                android.content.IntentFilter psf = new android.content.IntentFilter(android.os.PowerManager.ACTION_POWER_SAVE_MODE_CHANGED);
                if (Build.VERSION.SDK_INT >= 33) registerReceiver(powerSaveReceiver, psf, Context.RECEIVER_NOT_EXPORTED);
                else registerReceiver(powerSaveReceiver, psf);
                powerSaveReceiverOn = true;
            }
            if (pageReady) callJs("window.__onPowerSaveChanged&&window.__onPowerSaveChanged(" + powerSaveOn() + ")");
        } catch (Throwable ignored) {}
        // Đánh thức WebView sớm nhất có thể (trước onResume) để khung hình/JS chạy lại ngay khi quay về app
        try {
            if (web != null) {
                web.onResume(); web.resumeTimers();
                web.setVisibility(View.VISIBLE);
                web.postInvalidateOnAnimation();
            }
        } catch (Throwable ignored) {}
    }

    @Override
    protected void onStop() {
        super.onStop();
        try { NativeAudio.saveBackupSync(this); } catch (Throwable ignored) {}
        try { if (powerSaveReceiverOn) { unregisterReceiver(powerSaveReceiver); powerSaveReceiverOn = false; } } catch (Throwable ignored) {}
        cancelWatchdogOnLeave();
        if (!isInPictureInPictureMode()) {
            callJs("window.__onAndroidLeaveApp&&window.__onAndroidLeaveApp()");
        }
    }

    private boolean canInstallUnknownSources() {
        try {
            return getPackageManager().canRequestPackageInstalls();
        } catch (Throwable ignored) {
            return false;
        }
    }

    private void openUnknownSourcesSettings(String apkUrl) {
        waitingUnknownSourcePermission = true;
        pendingUpdateUrl = apkUrl;
        runOnUiThread(() -> {
            try {
                Intent i = new Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES);
                i.setData(Uri.parse("package:" + getPackageName()));
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivityForResult(i, 46);
            } catch (Throwable ex) {
                try {
                    Intent fallback = new Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES);
                    fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivityForResult(fallback, 46);
                } catch (Throwable ex2) {
                    waitingUnknownSourcePermission = false;
                    pendingUpdateUrl = null;
                    callJs("window.__onAndroidUpdateError&&window.__onAndroidUpdateError(" + JSONObject.quote(
                            isEnglishLang() ? "Cannot open install permission screen: " + ex2 : "Không mở được trang cấp quyền cài đặt: " + ex2) + ")");
                }
            }
        });
    }

    private void launchApkInstaller(File apkFile) {
        if (apkFile == null || !apkFile.exists()) {
            if (pendingUpdateUrl != null && !pendingUpdateUrl.isEmpty()) {
                String retryUrl = pendingUpdateUrl;
                pendingUpdateUrl = null;
                startUpdateDownloadInternal(retryUrl);
            } else {
                callJs("window.__onAndroidUpdateError&&window.__onAndroidUpdateError(" + JSONObject.quote(
                        isEnglishLang() ? "Update APK file not found" : "Không tìm thấy tệp APK cập nhật") + ")");
            }
            return;
        }
        final Uri apkUri = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".fp", apkFile);
        runOnUiThread(() -> {
            try {
                if (updateDownloadCancelled) return;
                Intent installIntent = new Intent(Intent.ACTION_VIEW);
                installIntent.setDataAndType(apkUri, "application/vnd.android.package-archive");
                installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                updateInstallPending = true;
                updateInstallLaunchedAt = android.os.SystemClock.elapsedRealtime();
                pingHandler.removeCallbacks(installerTimeoutRunnable);
                pingHandler.postDelayed(installerTimeoutRunnable, 10000);
                startActivityForResult(installIntent, 45);
            } catch (Throwable ex) {
                updateInstallPending = false;
                pingHandler.removeCallbacks(installerTimeoutRunnable);
                callJs("window.__onAndroidUpdateError&&window.__onAndroidUpdateError(" + JSONObject.quote(String.valueOf(ex)) + ")");
            }
        });
    }

    @Override
    protected void onResume() {
        super.onResume();
        try { GeminiMcpClient.get(this).ensureConnected(true); } catch (Throwable ignored) {}
        try { if (web != null && !web.hasFocus()) web.requestFocus(); } catch (Throwable ignored) {}
        registerSystemSoundObserver();
        cleanupUnusedManagedSoundsAsync(true);
        pingHandler.postDelayed(() -> cleanupUnusedManagedSoundsAsync(true), 900L);
        try { if (pageReady && hasNearbyPermissionInternal()) callJs("window.__onNearbyPermResult&&window.__onNearbyPermResult(true)"); } catch (Throwable ignored) {}
        try { if (pageReady) callJs("window.__onAndroidPermissionsUpdated&&window.__onAndroidPermissionsUpdated(" + getPermissionsStatusJson() + ")"); } catch (Throwable ignored) {}
        if (waitingUnknownSourcePermission) {
            pingHandler.postDelayed(() -> {
                if (!waitingUnknownSourcePermission) return;
                waitingUnknownSourcePermission = false;
                String resumeUrl = pendingUpdateUrl;
                pendingUpdateUrl = null;
                if (canInstallUnknownSources()) {
                    File apkFile = new File(new File(getCacheDir(), "updates"), "MediaPlayer-update.apk");
                    if (apkFile.exists() && apkFile.length() > 0) {
                        launchApkInstaller(apkFile);
                    } else if (resumeUrl != null && !resumeUrl.isEmpty()) {
                        startUpdateDownloadInternal(resumeUrl);
                    }
                } else {
                    callJs("window.__onAndroidUpdateError&&window.__onAndroidUpdateError(" + JSONObject.quote(
                            isEnglishLang() ? "Permission to install from this source was not granted" : "Chưa cấp quyền cài đặt ứng dụng từ nguồn này") + ")");
                }
            }, 250);
        }
        if (updateInstallPending && android.os.SystemClock.elapsedRealtime() - updateInstallLaunchedAt > 1200) {
            pingHandler.removeCallbacks(installerTimeoutRunnable);
            updateInstallPending = false;
            updateInstallLaunchedAt = 0L;
            callJs("window.__onAndroidUpdateError&&window.__onAndroidUpdateError(" + JSONObject.quote(
                    isEnglishLang() ? "Installer closed without completing update" : "Trình cài đặt đã đóng hoặc gặp lỗi khi cài") + ")");
        }
        appLeftHome = false;
        if (NativeAudio.hasPendingSleepEndedNotice()) {
            NativeAudio.notifyWebSleepEndedIfReady();
        }
        NativeAudio.post(() -> NativeAudio.setVolume(1f));
        try { if (web != null) { web.onResume(); web.resumeTimers(); } } catch (Throwable ignored) {}
        if (pageReady) scheduleBlankCheck(5000L);
        if (pageResponded && pageReady && !hangAlertShown) {
            // Trang từng chạy bình thường: kiểm tra lại sau khi quay về từ nền (có thể đã bị đóng băng)
            pageResponded = false;
            autoRecoveries = 0;
            pingRetries = 0;
            pingHandler.removeCallbacks(loadTimeoutRunnable);
            pingHandler.removeCallbacks(pingTimeoutRunnable);
            pingHandler.postDelayed(pingTimeoutRunnable, PING_TIMEOUT_MS);
            callJs("window.__androidPing&&window.__androidPing()");
        } else if (!pageResponded && !hangAlertShown) {
            pingHandler.removeCallbacks(loadTimeoutRunnable);
            pingHandler.removeCallbacks(pingTimeoutRunnable);
            pingHandler.postDelayed(pageReady ? pingTimeoutRunnable : loadTimeoutRunnable, pageReady ? PING_TIMEOUT_MS : AUTO_RELOAD_TIMEOUT_MS);
            if (pageReady) sendHandshakePing();
        }
        callJs("window.__systemAccentChanged&&__systemAccentChanged()");
        callJs("window.__systemThemeChanged&&__systemThemeChanged()");
        callJs("window.__onAndroidPipModeChanged&&window.__onAndroidPipModeChanged(false)");
        callJs("window.__onAndroidBatteryOptResult&&window.__onAndroidBatteryOptResult(" + isIgnoringBatteryOptimizationsInternal() + ")");
        if (pageReady) {
            callJs("window.__onAndroidAppResume&&window.__onAndroidAppResume()");
            NativeAudio.notifyWebSleepEndedIfReady();
        }
    }

    @Override
    public boolean dispatchKeyEvent(android.view.KeyEvent event) {
        if (event != null && CastController.isCasting()) {
            int code = event.getKeyCode();
            if (code == android.view.KeyEvent.KEYCODE_VOLUME_UP || code == android.view.KeyEvent.KEYCODE_VOLUME_DOWN) {
                if (event.getAction() == android.view.KeyEvent.ACTION_DOWN) {
                    int cur = CastController.volumePercent();
                    if (cur < 0) cur = 50;
                    int next = Math.max(0, Math.min(100, cur + (code == android.view.KeyEvent.KEYCODE_VOLUME_UP ? 1 : -1)));
                    CastController.setVolumePercent(next);
                    callJs("window.__onCastVolume&&window.__onCastVolume(" + next + ")");
                }
                return true;
            }
            if (code == android.view.KeyEvent.KEYCODE_VOLUME_MUTE) {
                if (event.getAction() == android.view.KeyEvent.ACTION_DOWN && event.getRepeatCount() == 0) {
                    CastController.toggleMute();
                }
                return true;
            }
        }
        return super.dispatchKeyEvent(event);
    }

    @Override
    protected void onDestroy() {
        teardownPredictiveBack();
        stopBluetoothDiscoveryInternal();
        if (btReceiverRegistered) {
            try { unregisterReceiver(btDiscoveryReceiver); } catch (Throwable ignored) {}
            btReceiverRegistered = false;
        }
        if (btA2dpProxy != null) {
            try {
                android.bluetooth.BluetoothAdapter ad = android.bluetooth.BluetoothAdapter.getDefaultAdapter();
                if (ad != null) ad.closeProfileProxy(android.bluetooth.BluetoothProfile.A2DP, btA2dpProxy);
            } catch (Throwable ignored) {}
            btA2dpProxy = null;
        }
        if (instance == this) instance = null;
        updateInstallPending = false;
        updateDownloadCancelled = true;
        hideMd3LoadingOverlay();
        pingHandler.removeCallbacks(installerTimeoutRunnable);
        pingHandler.removeCallbacks(loadTimeoutRunnable);
        pingHandler.removeCallbacks(pingTimeoutRunnable);
        pingHandler.removeCallbacks(blankCheckRunnable);
        // Tiến trình có thể sống tiếp (dịch vụ Gemini): không để WebView cũ bị bỏ lại chạy ngầm và làm kẹt trang ở lần mở sau
        try { destroyWebView(false); } catch (Throwable ignored) {}
        if (!keepPlaybackOnRecreate) {
            try { NativeAudio.saveBackupSync(this); } catch (Exception ignored) {}
            try { NativeAudio.release(); } catch (Exception ignored) {}
            if (!GeminiMcpClient.isEnabled(this)) {
                try { stopService(new Intent(this, MediaService.class)); } catch (Exception ignored) {}
            } else {
                try { GeminiMcpClient.get(this).ensureConnected(true); } catch (Exception ignored) {}
            }
        }
        super.onDestroy();
    }

    private void flushPendingMcpUiCmds() {
        if (pendingMcpUiCmds.isEmpty()) return;
        List<String[]> copy = new ArrayList<>(pendingMcpUiCmds);
        pendingMcpUiCmds.clear();
        for (String[] item : copy) {
            if (item != null && item.length >= 3) {
                dispatchGeminiMcpUiAttempt(item[0], item[1], item[2], 0);
            }
        }
    }

    void dispatchGeminiMcpUi(final String cmdId, final String tool, final String argsJson) {
        if (web == null || isFinishing() || isDestroyed()) {
            GeminiMcpClient.get(this).postUiResult(cmdId, "{\"ok\":false,\"error\":\"WebView is not available\"}");
            return;
        }
        try { web.onResume(); web.resumeTimers(); } catch (Throwable ignored) {}
        if (!pageReady) {
            pendingMcpUiCmds.add(new String[]{cmdId, tool, argsJson == null ? "{}" : argsJson});
            return;
        }
        dispatchGeminiMcpUiAttempt(cmdId, tool, argsJson == null ? "{}" : argsJson, 0);
    }

    private void dispatchGeminiMcpUiAttempt(final String cmdId, final String tool, final String argsJson, final int attempt) {
        if (web == null || isFinishing() || isDestroyed()) {
            GeminiMcpClient.get(this).postUiResult(cmdId, "{\"ok\":false,\"error\":\"WebView is not available\"}");
            return;
        }
        try {
            web.evaluateJavascript("!!(window.__geminiMcpUi&&window.__geminiMcpUi.exec)", val -> {
                if ("true".equals(val)) {
                    NativeAudio.grantMcpOverride(8000L);
                    String js = "window.__geminiMcpUi.exec("
                            + JSONObject.quote(cmdId) + ","
                            + JSONObject.quote(tool) + ","
                            + JSONObject.quote(argsJson)
                            + ");";
                    callJs(js);
                } else if (attempt < 15) {
                    pingHandler.postDelayed(() -> dispatchGeminiMcpUiAttempt(cmdId, tool, argsJson, attempt + 1), 200);
                } else {
                    GeminiMcpClient.get(MainActivity.this).postUiResult(cmdId, "{\"ok\":false,\"error\":\"UI bridge unavailable\"}");
                }
            });
        } catch (Throwable e) {
            GeminiMcpClient.get(this).postUiResult(cmdId, "{\"ok\":false,\"error\":" + JSONObject.quote(String.valueOf(e.getMessage())) + "}");
        }
    }

    class Bridge {
        private FileOutputStream shareOut; private File shareFile; private String shareId;

        // Giữ màn hình sáng (màn hình Lyric): bật/tắt FLAG_KEEP_SCREEN_ON của cửa sổ
        @JavascriptInterface
        public void setKeepScreenOn(boolean on) {
            runOnUiThread(() -> {
                try {
                    if (on) getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                    else getWindow().clearFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                } catch (Throwable ignored) {}
            });
        }

        // Ẩn bàn phím mềm triệt để ở tầng Android (tránh WebView chuyển sang bàn phím fallback/mật khẩu khi JS blur)
        @JavascriptInterface
        public void hideKeyboard() {
            runOnUiThread(() -> {
                try {
                    View target = getCurrentFocus();
                    if (target == null) target = web;
                    if (target == null) target = root;
                    if (target == null && getWindow() != null) target = getWindow().getDecorView();
                    if (target != null) {
                        android.view.inputmethod.InputMethodManager imm =
                                (android.view.inputmethod.InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
                        if (imm != null && target.getWindowToken() != null) {
                            imm.hideSoftInputFromWindow(target.getWindowToken(), 0);
                        }
                        if (Build.VERSION.SDK_INT >= 30 && target.getWindowInsetsController() != null) {
                            target.getWindowInsetsController().hide(android.view.WindowInsets.Type.ime());
                        }
                    }
                    if (web != null) web.clearFocus();
                } catch (Throwable ignored) {}
            });
        }

        // Phản hồi rung (haptic) theo cử chỉ, dùng API của View nên không cần quyền VIBRATE
        @JavascriptInterface
        public void haptic(final String kind) {
            runOnUiThread(() -> {
                try {
                    if (web == null) return;
                    int c;
                    int sdk = Build.VERSION.SDK_INT;
                    switch (kind == null ? "tick" : kind) {
                        case "toggle_on":  c = sdk >= 34 ? android.view.HapticFeedbackConstants.TOGGLE_ON  : android.view.HapticFeedbackConstants.CONTEXT_CLICK; break;
                        case "toggle_off": c = sdk >= 34 ? android.view.HapticFeedbackConstants.TOGGLE_OFF : android.view.HapticFeedbackConstants.CLOCK_TICK; break;
                        case "confirm":    c = sdk >= 30 ? android.view.HapticFeedbackConstants.CONFIRM : android.view.HapticFeedbackConstants.CONTEXT_CLICK; break;
                        case "heavy":      c = android.view.HapticFeedbackConstants.LONG_PRESS; break;
                        case "segment":    c = sdk >= 34 ? android.view.HapticFeedbackConstants.SEGMENT_TICK : android.view.HapticFeedbackConstants.CLOCK_TICK; break;
                        default:           c = android.view.HapticFeedbackConstants.CLOCK_TICK;
                    }
                    web.performHapticFeedback(c);
                } catch (Throwable ignored) {}
            });
        }

        @JavascriptInterface
        public String shareChunk(String id, String b64, boolean last, String name, String mime) {
            try {
                if (shareOut == null || !id.equals(shareId)) {
                    callJs("window.__onAndroidShareStatus&&window.__onAndroidShareStatus('locating')");
                    File dir = new File(getCacheDir(), "share");
                    dir.mkdirs();
                    File[] old = dir.listFiles();
                    if (old != null) for (File f : old) f.delete();
                    shareId = id;
                    shareFile = new File(dir, name.replaceAll("[\\\\/:*?\"<>|]", "_"));
                    shareOut = new FileOutputStream(shareFile);
                    callJs("window.__onAndroidShareStatus&&window.__onAndroidShareStatus('preparing')");
                }
                shareOut.write(Base64.decode(b64, Base64.DEFAULT));
                if (last) {
                    shareOut.close(); shareOut = null;
                    callJs("window.__onAndroidShareStatus&&window.__onAndroidShareStatus('sharing')");
                    final Uri u = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".fp", shareFile);
                    final String m = (mime == null || mime.isEmpty()) ? "*/*" : mime;
                    runOnUiThread(() -> {
                        try {
                            Intent i = new Intent(Intent.ACTION_SEND);
                            i.setType(m);
                            i.putExtra(Intent.EXTRA_STREAM, u);
                            i.setClipData(android.content.ClipData.newRawUri("", u));
                            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                            Intent ch = Intent.createChooser(i, null);
                            ch.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                            callJs("window.__onAndroidShareStatus&&window.__onAndroidShareStatus('done')");
                            startActivity(ch);
                        } catch (Exception e) {
                            callJs("window.__onAndroidShareStatus&&window.__onAndroidShareStatus('error')");
                            callJs("window.showToast&&showToast(" + JSONObject.quote("Không mở được khung chia sẻ: " + e) + ")");
                        }
                    });
                }
                return "";
            } catch (Throwable e) {
                try { if (shareOut != null) shareOut.close(); } catch (Exception ignored) {}
                shareOut = null;
                callJs("window.__onAndroidShareStatus&&window.__onAndroidShareStatus('error')");
                return String.valueOf(e);
            }
        }

        /** Chia sẻ trực tiếp tệp gốc trên thiết bị (không đi vòng qua WebView fetch/Base64) để tránh lỗi Failed to fetch và nhanh tức thì. */
        @JavascriptInterface
        public String shareNativeFile(final String nativeId, final String nativeLocation, final String name, final String mime) {
            try {
                String resolvedPath = (nativeId != null && !nativeId.isEmpty()) ? servedLocations.get(nativeId) : null;
                if ((resolvedPath == null || resolvedPath.isEmpty()) && nativeLocation != null && !nativeLocation.trim().isEmpty()) {
                    resolvedPath = nativeLocation.trim();
                }
                Uri resolvedUri = (nativeId != null && !nativeId.isEmpty()) ? served.get(nativeId) : null;
                if (resolvedUri == null && resolvedPath != null && (resolvedPath.startsWith("content://") || resolvedPath.startsWith("file://"))) {
                    try { resolvedUri = Uri.parse(resolvedPath); } catch (Throwable ignored) {}
                }
                File directFile = null;
                if (resolvedPath != null && !resolvedPath.isEmpty() && !resolvedPath.startsWith("content://")) {
                    try {
                        File f = resolvedPath.startsWith("file://")
                                ? new File(Uri.parse(resolvedPath).getPath())
                                : new File(resolvedPath);
                        if (f.exists() && f.isFile() && f.canRead() && f.length() > 0) {
                            directFile = f;
                        }
                    } catch (Throwable ignored) {}
                }
                if (directFile == null && resolvedUri == null) {
                    return "NOT_FOUND";
                }

                final File srcFile = directFile;
                final Uri srcUri = resolvedUri;
                final String rawName = (name != null && !name.trim().isEmpty())
                        ? name.trim()
                        : (srcFile != null ? srcFile.getName() : (srcUri != null ? displayName(srcUri) : "media.mp3"));
                final String safeName = rawName.replaceAll("[\\\\/:*?\"<>|]", "_");
                final String finalMime = (mime != null && !mime.trim().isEmpty())
                        ? mime.trim()
                        : guessAudioMime(safeName.toLowerCase());

                callJs("window.__onAndroidShareStatus&&window.__onAndroidShareStatus('locating')");
                new Thread(() -> {
                    try {
                        callJs("window.__onAndroidShareStatus&&window.__onAndroidShareStatus('preparing')");
                        File dir = new File(getCacheDir(), "share");
                        if (!dir.exists()) dir.mkdirs();
                        File[] old = dir.listFiles();
                        if (old != null) {
                            for (File of : old) {
                                try { of.delete(); } catch (Throwable ignored) {}
                            }
                        }
                        File outFile = new File(dir, safeName.isEmpty() ? "media.mp3" : safeName);
                        boolean copied = false;
                        if (srcFile != null) {
                            try (InputStream in = new java.io.FileInputStream(srcFile);
                                 FileOutputStream out = new FileOutputStream(outFile)) {
                                byte[] buf = new byte[65536];
                                int r;
                                while ((r = in.read(buf)) != -1) out.write(buf, 0, r);
                                out.flush();
                                copied = outFile.exists() && outFile.length() > 0;
                            } catch (Throwable ignored) {}
                        }
                        if (!copied && srcUri != null) {
                            try (InputStream in = getContentResolver().openInputStream(srcUri);
                                 FileOutputStream out = new FileOutputStream(outFile)) {
                                if (in != null) {
                                    byte[] buf = new byte[65536];
                                    int r;
                                    while ((r = in.read(buf)) != -1) out.write(buf, 0, r);
                                    out.flush();
                                    copied = outFile.exists() && outFile.length() > 0;
                                }
                            } catch (Throwable ignored) {}
                        }
                        if (!copied) {
                            callJs("window.__onAndroidShareStatus&&window.__onAndroidShareStatus('error')");
                            callJs("window.showToast&&showToast(" + JSONObject.quote(
                                    isEnglishLang() ? "Could not read file to share" : "Không đọc được tệp để chia sẻ") + ")");
                            return;
                        }
                        callJs("window.__onAndroidShareStatus&&window.__onAndroidShareStatus('sharing')");
                        final Uri u = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".fp", outFile);
                        final String m = (finalMime == null || finalMime.isEmpty()) ? "audio/*" : finalMime;
                        runOnUiThread(() -> {
                            try {
                                Intent i = new Intent(Intent.ACTION_SEND);
                                i.setType(m);
                                i.putExtra(Intent.EXTRA_STREAM, u);
                                i.setClipData(android.content.ClipData.newRawUri("", u));
                                i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                                Intent ch = Intent.createChooser(i, null);
                                ch.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                                callJs("window.__onAndroidShareStatus&&window.__onAndroidShareStatus('done')");
                                startActivity(ch);
                            } catch (Exception e) {
                                callJs("window.__onAndroidShareStatus&&window.__onAndroidShareStatus('error')");
                                callJs("window.showToast&&showToast(" + JSONObject.quote("Không mở được khung chia sẻ: " + e) + ")");
                            }
                        });
                    } catch (Throwable t) {
                        callJs("window.__onAndroidShareStatus&&window.__onAndroidShareStatus('error')");
                        callJs("window.showToast&&showToast(" + JSONObject.quote("Chia sẻ lỗi: " + t) + ")");
                    }
                }).start();
                return "";
            } catch (Throwable e) {
                callJs("window.__onAndroidShareStatus&&window.__onAndroidShareStatus('error')");
                return String.valueOf(e);
            }
        }

        // ===== Trình phát native (ExoPlayer) =====
        @JavascriptInterface public boolean nativeAudioAvailable() { return true; }
        @JavascriptInterface public boolean is24Hour() { try { return android.text.format.DateFormat.is24HourFormat(MainActivity.this); } catch (Exception e) { return true; } }
        @JavascriptInterface public String nativeAudioState() { return NativeAudio.stateJson(); }
        @JavascriptInterface public String nativeAudioQueueState() { return NativeAudio.queueStateJson(); }
        @JavascriptInterface public String nativeAudioSavedState() { return NativeAudio.persistedSessionJson(MainActivity.this); }
        @JavascriptInterface public String nativeAudioSavedQueue() { return NativeAudio.persistedQueueJson(MainActivity.this); }

        /** Nạp trực tiếp danh sách đường dẫn tệp (/storage/... hoặc content://...) khi khôi phục phiên để không bỏ sót các bài ngoài MediaStore hoặc thêm thủ công. */
        @JavascriptInterface
        public String importLocationsForRestore(String locationsJson) {
            JSONArray out = new JSONArray();
            try {
                JSONArray arr = new JSONArray(locationsJson == null ? "[]" : locationsJson);
                java.util.Set<String> seen = new java.util.HashSet<>();
                for (int i = 0; i < arr.length(); i++) {
                    String raw = arr.optString(i, "").trim();
                    if (raw.isEmpty()) continue;
                    String low = raw.toLowerCase();
                    if (seen.contains(low)) continue;
                    seen.add(low);

                    String existingId = idForLocation(raw);
                    if (existingId != null && served.containsKey(existingId)) {
                        Uri eu = served.get(existingId);
                        String eloc = servedLocations.get(existingId);
                        String ename = (eloc != null && !eloc.startsWith("content://")) ? new File(eloc).getName() : displayName(eu);
                        JSONObject o = new JSONObject();
                        o.put("id", existingId);
                        o.put("location", eloc != null ? eloc : raw);
                        o.put("uri", eu.toString());
                        o.put("url", "https://" + ASSET_HOST + "/f/" + existingId);
                        o.put("artUrl", "https://" + ASSET_HOST + "/art/" + existingId);
                        o.put("name", ename);
                        o.put("type", guessAudioMime(ename.toLowerCase()));
                        o.put("size", querySize(eu));
                        o.put("modified", queryModified(eu));
                        o.put("fromLibrary", true);
                        out.put(o);
                        continue;
                    }

                    if (raw.startsWith("content://")) {
                        try {
                            Uri u = Uri.parse(raw);
                            try (android.content.res.AssetFileDescriptor afd = getContentResolver().openAssetFileDescriptor(u, "r")) {
                                if (afd == null) continue;
                            }
                            if (isDisallowedVideoUri(u)) continue;
                            String id = String.valueOf(nextId.getAndIncrement());
                            String resolvedLoc = resolveUriLocation(u);
                            String locToStore = (resolvedLoc != null && !resolvedLoc.isEmpty()) ? resolvedLoc : raw;
                            served.put(id, u);
                            servedLocations.put(id, locToStore);
                            String dispName = displayName(u);
                            String mime = getContentResolver().getType(u);
                            JSONObject o = new JSONObject();
                            o.put("id", id);
                            o.put("location", locToStore);
                            o.put("uri", u.toString());
                            o.put("url", "https://" + ASSET_HOST + "/f/" + id);
                            o.put("artUrl", "https://" + ASSET_HOST + "/art/" + id);
                            o.put("name", dispName);
                            o.put("type", (mime == null || mime.isEmpty()) ? guessAudioMime(dispName.toLowerCase()) : mime);
                            o.put("size", querySize(u));
                            o.put("modified", queryModified(u));
                            o.put("fromLibrary", true);
                            out.put(o);
                        } catch (Throwable ignored) {}
                    } else {
                        try {
                            File f = raw.startsWith("file://") ? new File(Uri.parse(raw).getPath()) : new File(raw);
                            if (!f.exists() || !f.isFile() || !f.canRead() || f.length() <= 0) continue;
                            String dispName = f.getName();
                            String ln = dispName.toLowerCase();
                            if (ln.endsWith(".mp4") || ln.endsWith(".m4v") || ln.endsWith(".webm")
                                    || ln.endsWith(".mkv") || ln.endsWith(".mov") || ln.endsWith(".ogv")
                                    || ln.endsWith(".3gp") || ln.endsWith(".avi")) continue;
                            Uri itemUri = Uri.fromFile(f);
                            String absPath = f.getAbsolutePath();
                            String id = String.valueOf(nextId.getAndIncrement());
                            served.put(id, itemUri);
                            servedLocations.put(id, absPath);
                            JSONObject o = new JSONObject();
                            o.put("id", id);
                            o.put("location", absPath);
                            o.put("uri", itemUri.toString());
                            o.put("url", "https://" + ASSET_HOST + "/f/" + id);
                            o.put("artUrl", "https://" + ASSET_HOST + "/art/" + id);
                            o.put("name", dispName);
                            o.put("type", guessAudioMime(ln));
                            o.put("size", f.length());
                            o.put("modified", f.lastModified());
                            o.put("fromLibrary", true);
                            int dot = dispName.lastIndexOf('.');
                            if (dot > 0 && f.getParentFile() != null) {
                                File lrcFile = new File(f.getParentFile(), dispName.substring(0, dot) + ".lrc");
                                if (lrcFile.exists() && lrcFile.isFile() && lrcFile.canRead()) {
                                    String lrcId = String.valueOf(nextId.getAndIncrement());
                                    served.put(lrcId, Uri.fromFile(lrcFile));
                                    o.put("lrcUrl", "https://" + ASSET_HOST + "/f/" + lrcId);
                                }
                            }
                            out.put(o);
                        } catch (Throwable ignored) {}
                    }
                }
            } catch (Throwable ignored) {}
            return out.toString();
        }
        /** Nạp trực tiếp các tệp nhạc từ đường dẫn/URI đã lưu (dùng khi khôi phục bài nằm ngoài thư viện quét hoặc chưa kịp có trong danh sách). */
        @JavascriptInterface
        public String importFilesByPaths(String pathsJson) {
            JSONArray out = new JSONArray();
            try {
                JSONArray arr = new JSONArray(pathsJson == null ? "[]" : pathsJson);
                java.util.Set<String> seen = new java.util.HashSet<>();
                for (int i = 0; i < arr.length(); i++) {
                    String raw = arr.optString(i, "").trim();
                    if (raw.isEmpty()) continue;
                    String low = raw.toLowerCase();
                    if (seen.contains(low)) continue;
                    seen.add(low);

                    Uri itemUri = null;
                    String resolvedLoc = raw;
                    String dispName = "";
                    long size = 0L;
                    long mod = System.currentTimeMillis();
                    File directFile = null;

                    if (raw.startsWith("content://")) {
                        try {
                            Uri u = Uri.parse(raw);
                            try (InputStream testIn = getContentResolver().openInputStream(u)) {
                                if (testIn != null) itemUri = u;
                            }
                            if (itemUri != null) {
                                dispName = displayName(itemUri);
                            }
                        } catch (Throwable ignored) {}
                    } else {
                        try {
                            File f = raw.startsWith("file://") ? new File(Uri.parse(raw).getPath()) : new File(raw);
                            if (f.exists() && f.isFile() && f.canRead() && f.length() > 0) {
                                directFile = f;
                                resolvedLoc = f.getAbsolutePath();
                                itemUri = Uri.fromFile(f);
                                dispName = f.getName();
                                size = f.length();
                                mod = f.lastModified();
                            }
                        } catch (Throwable ignored) {}
                    }

                    if (itemUri == null) continue;
                    if (dispName == null || dispName.isEmpty()) {
                        int sl = resolvedLoc.lastIndexOf('/');
                        dispName = sl >= 0 ? resolvedLoc.substring(sl + 1) : resolvedLoc;
                    }
                    String ln = dispName.toLowerCase();
                    if (ln.endsWith(".mp4") || ln.endsWith(".m4v") || ln.endsWith(".webm")
                            || ln.endsWith(".mkv") || ln.endsWith(".mov") || ln.endsWith(".ogv")
                            || ln.endsWith(".3gp") || ln.endsWith(".avi")) continue;

                    String id = idForLocation(resolvedLoc);
                    if (id == null || id.isEmpty() || served.get(id) == null) {
                        id = String.valueOf(nextId.getAndIncrement());
                        served.put(id, itemUri);
                        servedLocations.put(id, resolvedLoc);
                    }

                    JSONObject o = new JSONObject();
                    o.put("id", id);
                    o.put("location", resolvedLoc);
                    o.put("uri", itemUri.toString());
                    o.put("url", "https://" + ASSET_HOST + "/f/" + id);
                    o.put("artUrl", "https://" + ASSET_HOST + "/art/" + id);
                    o.put("name", dispName);
                    o.put("type", guessAudioMime(ln));
                    o.put("size", size);
                    o.put("modified", mod);
                    o.put("fromLibrary", false);
                    o.put("fromRestore", true);

                    if (directFile != null) {
                        try {
                            File parentDir = directFile.getParentFile();
                            int dot = dispName.lastIndexOf('.');
                            String stem = dot > 0 ? dispName.substring(0, dot) : dispName;
                            if (parentDir != null) {
                                File lrcFile = new File(parentDir, stem + ".lrc");
                                if (lrcFile.exists() && lrcFile.isFile() && lrcFile.canRead()) {
                                    String lrcId = String.valueOf(nextId.getAndIncrement());
                                    served.put(lrcId, Uri.fromFile(lrcFile));
                                    o.put("lrcUrl", "https://" + ASSET_HOST + "/f/" + lrcId);
                                }
                            }
                        } catch (Throwable ignored) {}
                    }
                    out.put(o);
                }
            } catch (Throwable ignored) {}
            return out.toString();
        }
        @JavascriptInterface public void consumeSleepEndedNotice() { NativeAudio.consumeSleepEndedNotice(); }
        @JavascriptInterface public int nativeAudioSessionId() { return NativeAudio.sessionId(); }
        @JavascriptInterface public void nativeAudioLoad(final String id, final String title, final String artist, final long startMs, final boolean play, final float vol, final float rate) { if (NativeAudio.nativeOwnsPlayback()) return;
            NativeAudio.lastAck = android.os.SystemClock.elapsedRealtime();
            NativeAudio.post(() -> NativeAudio.load(MainActivity.this, id, title, artist, startMs, play, vol, rate));
        }
        @JavascriptInterface public void nativeAudioPlay() { if (NativeAudio.nativeOwnsPlayback()) return; NativeAudio.post(NativeAudio::play); }
        @JavascriptInterface public void nativeAudioPause() { if (NativeAudio.nativeOwnsPlayback()) return; NativeAudio.post(NativeAudio::pause); }
        @JavascriptInterface public void nativeAudioSeek(final long ms) { if (NativeAudio.nativeOwnsPlayback()) return; NativeAudio.post(() -> NativeAudio.seek(ms)); }
        @JavascriptInterface public void nativeAudioVolume(final float v) { NativeAudio.post(() -> NativeAudio.setVolume(v)); }
        @JavascriptInterface public void nativeAudioRate(final float r) { if (NativeAudio.nativeOwnsPlayback()) return; NativeAudio.post(() -> NativeAudio.setRate(r)); }
        @JavascriptInterface public void nativeAudioStop() { if (NativeAudio.nativeOwnsPlayback()) return; NativeAudio.post(NativeAudio::stop); }
        @JavascriptInterface public void nativeAudioSetSleep(final long endAtMs, final int tracks) { NativeAudio.post(() -> NativeAudio.setSleep(endAtMs, tracks)); }
        @JavascriptInterface public void nativeAudioMixer(String json) { NativeAudio.setMixer(json); }
        @JavascriptInterface public void nativeAudioViz(boolean on) { NativeAudio.setViz(on); }
        @JavascriptInterface public String nativeAudioFft() { return NativeAudio.fftBase64(); }
        @JavascriptInterface public void nativeAudioSetQueue(String json) { if (NativeAudio.nativeOwnsPlayback()) return; NativeAudio.setQueue(json); }
        @JavascriptInterface public void nativeAudioSetRepeat(final int mode) { NativeAudio.setRepeat(mode); }
        @JavascriptInterface public void nativeAudioSetShuffle(final boolean enabled) { if (NativeAudio.nativeOwnsPlayback()) return; NativeAudio.post(() -> NativeAudio.setShuffleEnabled(enabled)); }
        @JavascriptInterface public boolean nativeAudioGetShuffle() { return NativeAudio.isShuffleEnabled(); }

        /** Bản đầy đủ: state = playing | paused | buffering | ended | error | none; bufMs = vị trí đã đệm. Chụp elapsedRealtime ngay khi nhận để vị trí không bị trễ theo IPC. */
        @JavascriptInterface
        public void setMediaState(String state, String title, String artist, long posMs, long durMs, float speed, long bufMs) {
            String st = state == null ? "none" : state;
            boolean active = "playing".equals(st) || "buffering".equals(st);
            boolean emptyTrack = (title == null || title.isEmpty()) && durMs <= 0 && !active;
            if (MediaService.inst == null && ("none".equals(st) || emptyTrack)) return;
            final long stamp = android.os.SystemClock.elapsedRealtime();
            Intent i = new Intent(MainActivity.this, MediaService.class);
            i.setAction(MediaService.ACTION_UPDATE);
            i.putExtra("state", st);
            i.putExtra("title", title);
            i.putExtra("artist", artist);
            i.putExtra("pos", posMs);
            i.putExtra("dur", durMs);
            i.putExtra("speed", speed);
            i.putExtra("buf", bufMs);
            i.putExtra("stamp", stamp);
            startSvc(i);
        }

        @JavascriptInterface
        public void setState(boolean playing, String title, String artist, long posMs, long durMs, float speed) {
            if (MediaService.inst == null && !playing && (title == null || title.isEmpty()) && durMs <= 0) return;
            Intent i = new Intent(MainActivity.this, MediaService.class);
            i.setAction(MediaService.ACTION_UPDATE);
            i.putExtra("playing", playing);
            i.putExtra("title", title);
            i.putExtra("artist", artist);
            i.putExtra("pos", posMs);
            i.putExtra("dur", durMs);
            i.putExtra("speed", speed);
            startSvc(i);
        }

        @JavascriptInterface
        public void setState(boolean playing, String title, String artist, long posMs, long durMs) {
            setState(playing, title, artist, posMs, durMs, playing ? 1f : 0f);
        }

        @JavascriptInterface
        public void setAppLanguage(String lang) {
            if (lang == null || lang.trim().isEmpty()) return;
            String norm = normalizeLangCode(lang);
            appLang = norm;
            getSharedPreferences("app", MODE_PRIVATE).edit().putString("lang", norm).commit();
            try { MediaWidgetProvider.updateAllWidgets(MainActivity.this); } catch (Throwable ignored) {}
            try { QueueWidgetProvider.updateAllWidgets(MainActivity.this); } catch (Throwable ignored) {}
        }

        @JavascriptInterface
        public void setLanguage(String lang) {
            if (lang == null || lang.trim().isEmpty()) return;
            String norm = normalizeLangCode(lang);
            String saved = getSharedPreferences("app", MODE_PRIVATE).getString("lang", "");
            if (!norm.equals(appLang) || !norm.equals(saved)) {
                appLang = norm;
                getSharedPreferences("app", MODE_PRIVATE).edit().putString("lang", norm).commit();
                try { MediaWidgetProvider.updateAllWidgets(MainActivity.this); } catch (Throwable ignored) {}
                try { QueueWidgetProvider.updateAllWidgets(MainActivity.this); } catch (Throwable ignored) {}
            }
        }

        @JavascriptInterface
        public void pongReady() {
            pageResponded = true;
            autoRecoveries = 0;
            pingRetries = 0;
            recreateTriedAfterHang = false;
            pingHandler.removeCallbacks(loadTimeoutRunnable);
            pingHandler.removeCallbacks(pingTimeoutRunnable);
            hideMd3LoadingOverlay();
            hideUnresponsiveDialog();
        }

        @JavascriptInterface
        public String getAppVersion() {
            try {
                android.content.pm.PackageInfo pi = getPackageManager().getPackageInfo(getPackageName(), 0);
                return pi.versionName != null ? pi.versionName : "";
            } catch (Throwable ignored) {}
            return "";
        }

        @JavascriptInterface
        public int getAppVersionCode() {
            try {
                android.content.pm.PackageInfo pi = getPackageManager().getPackageInfo(getPackageName(), 0);
                return Build.VERSION.SDK_INT >= 28 ? (int) pi.getLongVersionCode() : pi.versionCode;
            } catch (Throwable ignored) {}
            return 0;
        }

        /** Màu accent hệ thống (Material You, Android 12+); trả "" nếu không có. */
        @JavascriptInterface
        public String getSystemAccent() {
            try {
                if (Build.VERSION.SDK_INT >= 31) {
                    int c = getResources().getColor(android.R.color.system_accent1_600, getTheme());
                    return String.format("#%06X", c & 0xFFFFFF);
                }
            } catch (Throwable ignored) {}
            return "";
        }

        @JavascriptInterface
        public void setWidgetColors(String bgHex, String accentHex) {
            try {
                MediaWidgetProvider.saveWidgetColors(MainActivity.this, Color.parseColor(bgHex), Color.parseColor(accentHex));
            } catch (Exception ignored) {}
        }

        /** Đã được cấp quyền "Sửa đổi cài đặt hệ thống" chưa (cần để đặt nhạc chuông / thông báo / báo thức) */
        @JavascriptInterface
        public boolean canWriteSettings() {
            try { return android.provider.Settings.System.canWrite(MainActivity.this); } catch (Throwable t) { return false; }
        }

        /** Mở trang cho phép sửa đổi cài đặt hệ thống của app */
        @JavascriptInterface
        public void openWriteSettings() {
            runOnUiThread(() -> {
                try {
                    Intent i = new Intent(android.provider.Settings.ACTION_MANAGE_WRITE_SETTINGS, Uri.parse("package:" + getPackageName()));
                    i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(i);
                } catch (Throwable t) {
                    try { startActivity(new Intent(android.provider.Settings.ACTION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); } catch (Throwable ignored) {}
                }
            });
        }

        /** Đặt lại cài đặt gốc: xóa TOÀN BỘ dữ liệu của ứng dụng (như vừa cài mới) rồi hệ thống tự kết thúc tiến trình. Nhạc trên thiết bị không bị đụng tới. */
        @JavascriptInterface
        public boolean factoryResetApp() {
            new Thread(() -> {
                boolean ok = false;
                try {
                    try { NativeAudio.pause(); } catch (Throwable ignored) {}
                    android.app.ActivityManager am = (android.app.ActivityManager) getSystemService(ACTIVITY_SERVICE);
                    ok = am != null && am.clearApplicationUserData();
                } catch (Throwable ignored) {}
                if (!ok) callJs("window.showToast&&showToast(" + JSONObject.quote(isEnglishLang() ? "Could not erase app data" : "Không xóa được dữ liệu ứng dụng") + ")");
            }, "factory-reset").start();
            return true;
        }

        /** Đặt bài làm nhạc chuông / âm thông báo / âm báo thức. type: ringtone | notification | alarm. Kết quả: window.__onSetSoundResult({ok,type,error}) */
        @JavascriptInterface
        public void setAsSound(final String id, final String loc, final String name, final String type) {
            setAsSoundImpl(id, loc, name, type);
        }

        /** Chia sẻ nhiều tệp cùng lúc: json = [{id, loc, name, mime}] */
        @JavascriptInterface
        public String shareNativeFiles(final String json) {
            try { return shareMany(new org.json.JSONArray(json)); } catch (Throwable t) { return String.valueOf(t); }
        }

        /** Xóa tệp trên máy: json = [{k, id, loc}]; kết quả trả về bất đồng bộ qua window.__onNativeDeleteResult({deleted:[k...], failed:n}) */
        @JavascriptInterface
        public void deleteNativeFiles(final String json) {
            try { deleteMany(new org.json.JSONArray(json)); } catch (Throwable t) { callJs("window.__onNativeDeleteResult&&__onNativeDeleteResult({deleted:[],failed:-1})"); }
        }

        /** Cài đặt cho sheet mini (QuickPlayActivity): {dyn, glass, mode, pal{...}} - đọc lại khi sheet mở. */
        @JavascriptInterface
        public void setQuickPlayPrefs(String json) {
            try { getSharedPreferences("app", MODE_PRIVATE).edit().putString("qp_prefs", json == null ? "" : json).apply(); } catch (Exception ignored) {}
        }

        /** Liên kết Clock: web gửi {tracks:[{p,t,a}], playlists:[{id,n,p[]}]}; ClockLinkProvider phục vụ cho app Clock. */
        @JavascriptInterface
        public void setClockLibrary(String json) {
            ClockLinkProvider.save(MainActivity.this, json);
        }

        /** Lưu tệp sao lưu (.mepl) vào thư mục Downloads/MediaPlayer/ trên thiết bị. */
        @JavascriptInterface
        public String saveBackupFile(String fileName, String content) {
            if (content == null) return "";
            return saveBackupBytesInternal(fileName, content.getBytes(java.nio.charset.StandardCharsets.UTF_8));
        }

        /** Lưu tệp sao lưu dạng nhị phân (.mepl = ZIP). Nội dung truyền vào là base64. */
        @JavascriptInterface
        public String saveBackupBytes(String fileName, String base64) {
            if (base64 == null || base64.isEmpty()) return "";
            try {
                return saveBackupBytesInternal(fileName, android.util.Base64.decode(base64, android.util.Base64.DEFAULT));
            } catch (Throwable t) { return ""; }
        }

        private String saveBackupBytesInternal(String fileName, byte[] bytes) {
            String safeName = (fileName == null || fileName.trim().isEmpty())
                    ? ("mediaplayer-backup-" + System.currentTimeMillis() + ".mepl")
                    : fileName.replaceAll("[^a-zA-Z0-9._-]", "_");
            String lower = safeName.toLowerCase(java.util.Locale.ROOT);
            if (!lower.endsWith(".mepl") && !lower.endsWith(".json") && !lower.endsWith(".png")) safeName += ".mepl";
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    android.content.ContentValues cv = new android.content.ContentValues();
                    cv.put(android.provider.MediaStore.Downloads.DISPLAY_NAME, safeName);
                    cv.put(android.provider.MediaStore.Downloads.MIME_TYPE, safeName.toLowerCase(java.util.Locale.ROOT).endsWith(".json") ? "application/json" : (safeName.toLowerCase(java.util.Locale.ROOT).endsWith(".png") ? "image/png" : "application/octet-stream"));
                    cv.put(android.provider.MediaStore.Downloads.RELATIVE_PATH, android.os.Environment.DIRECTORY_DOWNLOADS + "/MediaPlayer");
                    cv.put(android.provider.MediaStore.Downloads.IS_PENDING, 1);
                    Uri uri = getContentResolver().insert(android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
                    if (uri == null) return "";
                    try (java.io.OutputStream out = getContentResolver().openOutputStream(uri, "w")) {
                        if (out == null) return "";
                        out.write(bytes);
                        out.flush();
                    }
                    cv.clear();
                    cv.put(android.provider.MediaStore.Downloads.IS_PENDING, 0);
                    getContentResolver().update(uri, cv, null, null);
                    return "Downloads/MediaPlayer/" + safeName;
                } else {
                    File dir = new File(android.os.Environment.getExternalStoragePublicDirectory(android.os.Environment.DIRECTORY_DOWNLOADS), "MediaPlayer");
                    if (!dir.exists()) dir.mkdirs();
                    File outFile = new File(dir, safeName);
                    try (FileOutputStream fos = new FileOutputStream(outFile, false)) {
                        fos.write(bytes);
                        fos.flush();
                    }
                    return "Downloads/MediaPlayer/" + safeName;
                }
            } catch (Throwable t) {
                return "";
            }
        }

        /** [trên, dưới]: phần bị thanh hệ thống che, tính bằng px thật. */
        @JavascriptInterface
        public String getFrameMetrics() {
            return "[" + frameInsets[0] + "," + frameInsets[1] + "]";
        }

        @JavascriptInterface
        public void setBarIcons(String top, String bottom) {
            runOnUiThread(() -> {
                barTop = top == null ? "" : top;
                barBottom = bottom == null ? "" : bottom;
                if (customView == null) applyBarIcons();
            });
        }

        @JavascriptInterface
        public void setEdgeToEdge(boolean on) {
            runOnUiThread(() -> {
                if (edgeToEdge != on) { edgeToEdge = on; applyEdgeToEdge(); }
                pushFrameInsets();
            });
        }

        @JavascriptInterface
        public void setThemeColor(String hex) {
            try {
                final int c = Color.parseColor(hex);
                int fullColor = 0xFF000000 | c;
                getSharedPreferences("app", MODE_PRIVATE).edit().putInt("theme", fullColor).apply();
                MediaWidgetProvider.savePlaybackState(
                        MainActivity.this,
                        getSharedPreferences(MediaWidgetProvider.PREFS, MODE_PRIVATE).getBoolean("playing", false),
                        null, null, null, fullColor);
                QueueWidgetProvider.updateTheme(MainActivity.this, fullColor);
                runOnUiThread(() -> applyTheme(c));
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public void setWidgetLyric(String lyricLine) {
            // Đã gỡ bỏ hiển thị lời bài hát khỏi Widget
        }

        @JavascriptInterface
        public void setWidgetDetails(boolean shuffle, int repeatMode, long posMs, long durMs) {
            MediaWidgetProvider.saveModesAndProgress(MainActivity.this, shuffle, repeatMode, posMs, durMs);
        }

        @JavascriptInterface
        public void setWidgetQueue(String queueJson) {
            QueueWidgetProvider.saveQueue(MainActivity.this, queueJson == null ? "" : queueJson);
        }

        @JavascriptInterface
        public void setWidgetLyricsData(String syncedLine, String staticBlock, String trackTitle, boolean hasLyrics) {
            // Đã gỡ bỏ Lyrics Widget
        }

        @JavascriptInterface
        public void setArtwork(String b64) {
            // Album art cho MediaSession/Notification do native tự trích xuất trực tiếp từ tệp nhạc
        }

        @JavascriptInterface
        public void pickFiles() {
            runOnUiThread(() -> {
                Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType("audio/*");
                i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                i.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"audio/*", "text/*", "application/x-subrip"});
                i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
                try { startActivityForResult(i, 43); pickerState("waiting"); } catch (Exception e) { callJs("window.addBtnCancel&&addBtnCancel()"); }
            });
        }

        @JavascriptInterface
        public void pickFolder() {
            runOnUiThread(() -> {
                try {
                    Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
                    i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
                    startActivityForResult(i, 44);
                    pickerState("waiting");
                }
                catch (Exception e) { callJs("window.addBtnCancel&&addBtnCancel()"); }
            });
        }

        private FileOutputStream overwriteOut;
        private File overwriteTmpFile;
        private String overwriteTxId;

        private boolean writeTempToUri(File srcFile, Uri destUri) {
            if (srcFile == null || !srcFile.exists() || destUri == null) return false;
            java.io.OutputStream dest = null;
            for (String mode : new String[]{"wt", "w", "rwt"}) {
                try {
                    dest = getContentResolver().openOutputStream(destUri, mode);
                    if (dest != null) break;
                } catch (Throwable ignored) {}
            }
            if (dest == null) return false;
            try (java.io.InputStream in = new java.io.FileInputStream(srcFile);
                 java.io.OutputStream out = dest) {
                byte[] buf = new byte[65536];
                int r;
                while ((r = in.read(buf)) != -1) out.write(buf, 0, r);
                out.flush();
                return true;
            } catch (Throwable ignored) {
                return false;
            }
        }

        private boolean writeTempToFilePath(File srcFile, String filePath) {
            if (srcFile == null || !srcFile.exists() || filePath == null || filePath.isEmpty()) return false;
            try {
                File targetFile = filePath.startsWith("file://")
                        ? new File(Uri.parse(filePath).getPath())
                        : new File(filePath);
                if (!targetFile.exists() || !targetFile.canWrite()) return false;
                try (java.io.InputStream in = new java.io.FileInputStream(srcFile);
                     java.io.OutputStream out = new FileOutputStream(targetFile, false)) {
                    byte[] buf = new byte[65536];
                    int r;
                    while ((r = in.read(buf)) != -1) out.write(buf, 0, r);
                    out.flush();
                    return true;
                }
            } catch (Throwable ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public String overwriteFileChunk(String nativeId, String nativeLocation, String txId, String b64, boolean last, String fallbackName) {
            try {
                if (overwriteOut == null || txId == null || !txId.equals(overwriteTxId)) {
                    try { if (overwriteOut != null) overwriteOut.close(); } catch (Exception ignored) {}
                    try { if (overwriteTmpFile != null && overwriteTmpFile.exists()) overwriteTmpFile.delete(); } catch (Exception ignored) {}
                    File dir = new File(getCacheDir(), "overwrite");
                    if (!dir.exists()) dir.mkdirs();
                    overwriteTxId = (txId == null || txId.isEmpty()) ? String.valueOf(System.currentTimeMillis()) : txId;
                    overwriteTmpFile = new File(dir, overwriteTxId.replaceAll("[^a-zA-Z0-9._-]", "_") + ".tmp");
                    overwriteOut = new FileOutputStream(overwriteTmpFile);
                }
                if (b64 != null && !b64.isEmpty()) {
                    overwriteOut.write(Base64.decode(b64, Base64.DEFAULT));
                }
                if (!last) return "";

                overwriteOut.flush();
                overwriteOut.close();
                overwriteOut = null;

                Uri targetUri = (nativeId != null && !nativeId.isEmpty()) ? served.get(nativeId) : null;
                String targetLoc = (nativeLocation != null && !nativeLocation.isEmpty())
                        ? nativeLocation
                        : ((nativeId != null && !nativeId.isEmpty()) ? servedLocations.get(nativeId) : null);

                if (targetUri == null && targetLoc != null && (targetLoc.startsWith("content://") || targetLoc.startsWith("file://"))) {
                    try { targetUri = Uri.parse(targetLoc); } catch (Throwable ignored) {}
                }
                if (targetUri == null && fallbackName != null && !fallbackName.isEmpty()) {
                    for (Map.Entry<String, Uri> entry : served.entrySet()) {
                        try {
                            if (fallbackName.equalsIgnoreCase(displayName(entry.getValue()))) {
                                targetUri = entry.getValue();
                                if (targetLoc == null || targetLoc.isEmpty()) targetLoc = servedLocations.get(entry.getKey());
                                break;
                            }
                        } catch (Exception ignored) {}
                    }
                }

                boolean wrote = false;
                if (targetUri != null) {
                    wrote = writeTempToUri(overwriteTmpFile, targetUri);
                }
                if (!wrote && targetLoc != null && !targetLoc.isEmpty() && !targetLoc.startsWith("content://")) {
                    wrote = writeTempToFilePath(overwriteTmpFile, targetLoc);
                }

                try { if (overwriteTmpFile != null) overwriteTmpFile.delete(); } catch (Exception ignored) {}
                overwriteTmpFile = null;

                if (!wrote) {
                    if (Build.VERSION.SDK_INT >= 30 && !android.os.Environment.isExternalStorageManager()) {
                        runOnUiThread(() -> {
                            try {
                                Intent permIntent = new Intent(android.provider.Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION);
                                permIntent.setData(Uri.parse("package:" + getPackageName()));
                                permIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                                startActivity(permIntent);
                            } catch (Throwable ex) {
                                try {
                                    Intent fallbackPerm = new Intent(android.provider.Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION);
                                    fallbackPerm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                                    startActivity(fallbackPerm);
                                } catch (Throwable ignored) {}
                            }
                        });
                        return "NEED_FILE_PERMISSION";
                    }
                    return "Cannot open target file for writing";
                }

                if (targetUri != null) {
                    synchronized (cachedMediaFiles) {
                        File cached = cachedMediaFiles.remove(targetUri.toString());
                        if (cached != null && cached.exists()) {
                            try { cached.delete(); } catch (Exception ignored) {}
                        }
                    }
                }
                // Yêu cầu MediaScanner của Android quét lại tệp vừa ghi đè để MediaStore cập nhật ngay tiêu đề / nghệ sĩ / album / ảnh bìa mới
                String scanPath = (targetLoc != null && !targetLoc.isEmpty() && !targetLoc.startsWith("content://"))
                        ? (targetLoc.startsWith("file://") ? Uri.parse(targetLoc).getPath() : targetLoc)
                        : (targetUri != null ? resolveUriPathSimple(MainActivity.this, targetUri) : "");
                if (scanPath != null && !scanPath.isEmpty()) {
                    try {
                        android.media.MediaScannerConnection.scanFile(
                                getApplicationContext(),
                                new String[]{scanPath},
                                null,
                                null
                        );
                    } catch (Throwable ignored) {}
                }
                return "";
            } catch (Throwable e) {
                try { if (overwriteOut != null) overwriteOut.close(); } catch (Exception ignored) {}
                overwriteOut = null;
                try { if (overwriteTmpFile != null && overwriteTmpFile.exists()) overwriteTmpFile.delete(); } catch (Exception ignored) {}
                overwriteTmpFile = null;
                return String.valueOf(e);
            }
        }

        @JavascriptInterface
        public boolean hasPendingExternalOpen() {
            return pendingExternalOpen;
        }

        @JavascriptInterface
        public void onQpTransitionReady() {
            dismissQpTransitionVeil();
        }

        @JavascriptInterface
        public void openDevConsole() {
            if (devConsole != null) devConsole.show();
        }

        @JavascriptInterface
        public void closeDevConsole() {
            if (devConsole != null) devConsole.hide();
        }

        @JavascriptInterface
        public void toggleDevConsole() {
            if (devConsole != null) devConsole.toggle();
        }

        @JavascriptInterface
        public void setDevConsoleEnabled(boolean enabled) {
            if (!enabled && devConsole != null) devConsole.hide();
        }

        /** Log của chính app (logcat -d, Android chỉ cho đọc log của tiến trình mình), đã che đường dẫn tệp cá nhân. Dùng cho Developer Features. */
        @JavascriptInterface
        public String readAppLogs(int maxLines) {
            int n = Math.max(50, Math.min(3000, maxLines));
            Process pr = null;
            try {
                pr = new ProcessBuilder("logcat", "-d", "-v", "threadtime", "-t", String.valueOf(n)).redirectErrorStream(true).start();
                java.io.BufferedReader br = new java.io.BufferedReader(new java.io.InputStreamReader(pr.getInputStream(), "UTF-8"));
                StringBuilder sb = new StringBuilder();
                String line;
                while ((line = br.readLine()) != null) {
                    sb.append(line.replaceAll("/(storage|sdcard|data/user)/[^\\s\"'<>]*", "<path>")).append('\n');
                    if (sb.length() > 600000) break;
                }
                return sb.toString();
            } catch (Throwable t) {
                return "readAppLogs lỗi: " + t;
            } finally {
                if (pr != null) pr.destroy();
            }
        }

        @JavascriptInterface
        public void devConsoleLog(String level, String message) {
            if (devConsole != null) devConsole.append(level, message);
        }

        @JavascriptInterface
        public void __nativeBackFallback() {
            runOnUiThread(() -> callJs("if(window.__showExitConfirmDialog){window.__showExitConfirmDialog();}else if(window.AndroidBridge&&window.AndroidBridge.exitBackground){window.AndroidBridge.exitBackground();}"));
        }

        @JavascriptInterface
        public void exitBackground() {
            runOnUiThread(() -> moveTaskToBack(true));
        }

        @JavascriptInterface
        public void exitAppCompletely() {
            runOnUiThread(() -> {
                try { NativeAudio.saveBackupSync(MainActivity.this); } catch (Throwable ignored) {}
                try {
                    getSharedPreferences(CRASH_PREFS, MODE_PRIVATE).edit()
                            .putBoolean("clean_exit", true)
                            .remove("code").remove("reason").remove("ts")
                            .commit();
                } catch (Throwable ignored) {}
                try { MediaWidgetProvider.resetToIdle(MainActivity.this); } catch (Throwable ignored) {}
                try { MediaWidgetProvider.resetWidgetColors(MainActivity.this); } catch (Throwable ignored) {}
                try { stopService(new Intent(MainActivity.this, MediaService.class)); } catch (Exception ignored) {}
                finishAffinity();
                android.os.Process.killProcess(android.os.Process.myPid());
            });
        }

        @JavascriptInterface
        public String consumeLastCrashInfo() {
            try {
                android.content.SharedPreferences sp = getSharedPreferences(CRASH_PREFS, MODE_PRIVATE);
                String code = sp.getString("code", "");
                if (code == null || code.isEmpty()) return "";
                String reason = sp.getString("reason", "");
                long ts = sp.getLong("ts", 0L);
                boolean wasPlaying = sp.getBoolean("was_playing", false);
                sp.edit().remove("code").remove("reason").remove("ts").remove("was_playing").apply();
                if (!wasPlaying) return "";
                JSONObject o = new JSONObject();
                o.put("code", code);
                o.put("reason", reason == null ? "" : reason);
                o.put("ts", ts);
                return o.toString();
            } catch (Throwable ignored) {
                return "";
            }
        }

        @JavascriptInterface
        public void openGoogleSearch(String query) {
            final String q = query == null ? "" : query.trim();
            if (q.isEmpty()) return;
            final String googleUrl = "https://www.google.com/search?q=" + Uri.encode(q);
            runOnUiThread(() -> {
                // 1. Ưu tiên mở trực tiếp bằng App Google (WEB_SEARCH)
                try {
                    Intent gSearch = new Intent(Intent.ACTION_WEB_SEARCH);
                    gSearch.putExtra(android.app.SearchManager.QUERY, q);
                    gSearch.setPackage("com.google.android.googlequicksearchbox");
                    gSearch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(gSearch);
                    return;
                } catch (Throwable ignored) {}
                // 2. Thử mở link tìm kiếm trong App Google
                try {
                    Intent gView = new Intent(Intent.ACTION_VIEW, Uri.parse(googleUrl));
                    gView.setPackage("com.google.android.googlequicksearchbox");
                    gView.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(gView);
                    return;
                } catch (Throwable ignored) {}
                // 3. Nếu không có App Google -> mở bằng Chrome
                try {
                    Intent chrome = new Intent(Intent.ACTION_VIEW, Uri.parse(googleUrl));
                    chrome.setPackage("com.android.chrome");
                    chrome.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(chrome);
                    return;
                } catch (Throwable ignored) {}
                // 4. Fallback cuối cùng: trình duyệt mặc định của máy
                try {
                    Intent browser = new Intent(Intent.ACTION_VIEW, Uri.parse(googleUrl));
                    browser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(browser);
                } catch (Throwable ignored) {}
            });
        }

        @JavascriptInterface
        public void cancelUpdateDownload() {
            updateDownloadCancelled = true;
            updateInstallPending = false;
            waitingUnknownSourcePermission = false;
            pendingUpdateUrl = null;
            pingHandler.removeCallbacks(installerTimeoutRunnable);
        }

        @JavascriptInterface
        public boolean isIgnoringBatteryOptimizations() {
            return isIgnoringBatteryOptimizationsInternal();
        }

        @JavascriptInterface
        public void requestIgnoreBatteryOptimizations() {
            runOnUiThread(() -> {
                if (isIgnoringBatteryOptimizationsInternal()) {
                    callJs("window.__onAndroidBatteryOptResult&&window.__onAndroidBatteryOptResult(true)");
                    return;
                }
                try {
                    Intent intent = new Intent(android.provider.Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
                    intent.setData(Uri.parse("package:" + getPackageName()));
                    startActivityForResult(intent, 47);
                    return;
                } catch (Throwable ignored) {}
                try {
                    Intent fallback = new Intent(android.provider.Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                    startActivityForResult(fallback, 47);
                    return;
                } catch (Throwable ignored) {}
                callJs("window.__onAndroidBatteryOptResult&&window.__onAndroidBatteryOptResult(" + isIgnoringBatteryOptimizationsInternal() + ")");
            });
        }

        @JavascriptInterface
        public void startUpdateDownload(String url) {
            if (url == null || url.trim().isEmpty()) return;
            startUpdateDownloadInternal(url.trim());
        }

        @JavascriptInterface
        public String getPermissionsStatus() {
            return getPermissionsStatusJson();
        }

        @JavascriptInterface
        public void requestMediaPermission() {
            runOnUiThread(() -> {
                if (hasFullMediaAccessInternal()) {
                    callJs("window.__onAndroidPermissionsUpdated&&window.__onAndroidPermissionsUpdated(" + getPermissionsStatusJson() + ")");
                    return;
                }
                if (!hasMediaPermissionInternal() || !hasImagesPermissionInternal()) {
                    if (Build.VERSION.SDK_INT >= 33) {
                        List<String> req = new ArrayList<>();
                        if (!hasMediaPermissionInternal()) req.add(Manifest.permission.READ_MEDIA_AUDIO);
                        if (!hasImagesPermissionInternal()) req.add(Manifest.permission.READ_MEDIA_IMAGES);
                        requestPermissions(req.toArray(new String[0]), 101);
                    } else {
                        requestPermissions(new String[]{Manifest.permission.READ_EXTERNAL_STORAGE}, 101);
                    }
                } else {
                    openAllFilesAccessSettings();
                }
            });
        }

        @JavascriptInterface
        public void requestAudioPermission() {
            runOnUiThread(() -> {
                if (hasMediaPermissionInternal()) {
                    callJs("window.__onAndroidPermissionsUpdated&&window.__onAndroidPermissionsUpdated(" + getPermissionsStatusJson() + ")");
                    return;
                }
                if (Build.VERSION.SDK_INT >= 33) requestPermissions(new String[]{Manifest.permission.READ_MEDIA_AUDIO}, 105);
                else requestPermissions(new String[]{Manifest.permission.READ_EXTERNAL_STORAGE}, 105);
            });
        }

        @JavascriptInterface
        public void requestImagesPermission() {
            runOnUiThread(() -> {
                if (hasImagesPermissionInternal()) {
                    callJs("window.__onAndroidPermissionsUpdated&&window.__onAndroidPermissionsUpdated(" + getPermissionsStatusJson() + ")");
                    return;
                }
                if (Build.VERSION.SDK_INT >= 33) requestPermissions(new String[]{Manifest.permission.READ_MEDIA_IMAGES}, 105);
                else requestPermissions(new String[]{Manifest.permission.READ_EXTERNAL_STORAGE}, 105);
            });
        }

        @JavascriptInterface
        public void requestAllFilesPermission() {
            runOnUiThread(() -> {
                if (hasAllFilesAccessInternal()) {
                    callJs("window.__onAndroidPermissionsUpdated&&window.__onAndroidPermissionsUpdated(" + getPermissionsStatusJson() + ")");
                    return;
                }
                openAllFilesAccessSettings();
            });
        }

        @JavascriptInterface
        public boolean hasNearbyPermission() { return hasNearbyPermissionInternal(); }

        @JavascriptInterface
        public boolean hasSystemInfoPermission() { return hasSystemInfoPermissionInternal(); }

        @JavascriptInterface
        public void requestSystemInfoPermission() {
            runOnUiThread(() -> {
                if (hasSystemInfoPermissionInternal()) {
                    callJs("window.__onSystemInfoPermResult&&window.__onSystemInfoPermResult(true)");
                    return;
                }
                try {
                    requestPermissions(new String[]{Manifest.permission.READ_PHONE_STATE}, 106);
                } catch (Throwable t) {
                    callJs("window.__onSystemInfoPermResult&&window.__onSystemInfoPermResult(false)");
                }
            });
        }

        @JavascriptInterface
        public String getSystemInfoJson() {
            JSONObject o = new JSONObject();
            try {
                try {
                    android.content.pm.PackageInfo pi = getPackageManager().getPackageInfo(getPackageName(), 0);
                    o.put("appVersionName", pi.versionName == null ? "" : pi.versionName);
                    long vc = Build.VERSION.SDK_INT >= 28 ? pi.getLongVersionCode() : pi.versionCode;
                    o.put("appVersionCode", vc);
                } catch (Throwable ignored) {}
                o.put("packageName", getPackageName());
                o.put("manufacturer", Build.MANUFACTURER == null ? "" : Build.MANUFACTURER);
                o.put("brand", Build.BRAND == null ? "" : Build.BRAND);
                o.put("model", Build.MODEL == null ? "" : Build.MODEL);
                o.put("device", Build.DEVICE == null ? "" : Build.DEVICE);
                o.put("product", Build.PRODUCT == null ? "" : Build.PRODUCT);
                o.put("hardware", Build.HARDWARE == null ? "" : Build.HARDWARE);
                o.put("board", Build.BOARD == null ? "" : Build.BOARD);
                if (Build.VERSION.SDK_INT >= 31) {
                    String socMan = Build.SOC_MANUFACTURER == null ? "" : Build.SOC_MANUFACTURER.trim();
                    String socMod = Build.SOC_MODEL == null ? "" : Build.SOC_MODEL.trim();
                    String soc = (socMan + " " + socMod).trim();
                    if (!soc.isEmpty()) o.put("soc", soc);
                }
                try {
                    o.put("abis", android.text.TextUtils.join(", ", Build.SUPPORTED_ABIS));
                } catch (Throwable ignored) {}
                o.put("cpuCores", Runtime.getRuntime().availableProcessors());
                o.put("androidRelease", Build.VERSION.RELEASE == null ? "" : Build.VERSION.RELEASE);
                o.put("sdkInt", Build.VERSION.SDK_INT);
                o.put("securityPatch", Build.VERSION.SECURITY_PATCH == null ? "" : Build.VERSION.SECURITY_PATCH);
                o.put("buildDisplay", Build.DISPLAY == null ? "" : Build.DISPLAY);
                try {
                    android.app.ActivityManager am = (android.app.ActivityManager) getSystemService(ACTIVITY_SERVICE);
                    if (am != null) {
                        android.app.ActivityManager.MemoryInfo mi = new android.app.ActivityManager.MemoryInfo();
                        am.getMemoryInfo(mi);
                        o.put("ramTotalMb", Math.round(mi.totalMem / (1024.0 * 1024.0)));
                        o.put("ramAvailMb", Math.round(mi.availMem / (1024.0 * 1024.0)));
                        o.put("lowMemory", mi.lowMemory);
                    }
                } catch (Throwable ignored) {}
                try {
                    android.os.StatFs sf = new android.os.StatFs(android.os.Environment.getDataDirectory().getPath());
                    double totalGb = (sf.getBlockCountLong() * (double) sf.getBlockSizeLong()) / (1024.0 * 1024.0 * 1024.0);
                    double availGb = (sf.getAvailableBlocksLong() * (double) sf.getBlockSizeLong()) / (1024.0 * 1024.0 * 1024.0);
                    o.put("storageTotalGb", String.format(java.util.Locale.US, "%.2f", totalGb));
                    o.put("storageAvailGb", String.format(java.util.Locale.US, "%.2f", availGb));
                } catch (Throwable ignored) {}
                try {
                    android.util.DisplayMetrics dm = getResources().getDisplayMetrics();
                    float hz = 60f;
                    try {
                        android.view.Display disp = Build.VERSION.SDK_INT >= 30 ? getDisplay() : getWindowManager().getDefaultDisplay();
                        if (disp != null) hz = disp.getRefreshRate();
                    } catch (Throwable ignored) {}
                    o.put("screen", dm.widthPixels + "x" + dm.heightPixels + " px (" + dm.densityDpi + " dpi, " + Math.round(hz) + " Hz)");
                } catch (Throwable ignored) {}
                try {
                    Intent bi = registerReceiver(null, new android.content.IntentFilter(Intent.ACTION_BATTERY_CHANGED));
                    if (bi != null) {
                        int lvl = bi.getIntExtra(android.os.BatteryManager.EXTRA_LEVEL, -1);
                        int sc = bi.getIntExtra(android.os.BatteryManager.EXTRA_SCALE, 100);
                        int st = bi.getIntExtra(android.os.BatteryManager.EXTRA_STATUS, -1);
                        if (lvl >= 0 && sc > 0) o.put("batteryPct", Math.round(lvl * 100f / sc));
                        o.put("batteryCharging", st == android.os.BatteryManager.BATTERY_STATUS_CHARGING || st == android.os.BatteryManager.BATTERY_STATUS_FULL);
                    }
                } catch (Throwable ignored) {}
                try {
                    ConnectivityManager cm = (ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE);
                    android.net.Network n = cm == null ? null : cm.getActiveNetwork();
                    android.net.NetworkCapabilities nc = (cm == null || n == null) ? null : cm.getNetworkCapabilities(n);
                    String net = "Offline";
                    if (nc != null) {
                        if (nc.hasTransport(android.net.NetworkCapabilities.TRANSPORT_WIFI)) net = "Wi-Fi";
                        else if (nc.hasTransport(android.net.NetworkCapabilities.TRANSPORT_CELLULAR)) net = "Cellular";
                        else if (nc.hasTransport(android.net.NetworkCapabilities.TRANSPORT_ETHERNET)) net = "Ethernet";
                        else net = "Other";
                    }
                    o.put("networkType", net);
                } catch (Throwable ignored) {}
                boolean phonePerm = hasSystemInfoPermissionInternal();
                o.put("phoneStateGranted", phonePerm);
                if (phonePerm) {
                    try {
                        android.telephony.TelephonyManager tm = (android.telephony.TelephonyManager) getSystemService(TELEPHONY_SERVICE);
                        if (tm != null) {
                            String op = tm.getNetworkOperatorName();
                            if (op != null && !op.trim().isEmpty()) o.put("carrier", op.trim());
                            int nt = tm.getDataNetworkType();
                            String ncStr = "";
                            if (nt == android.telephony.TelephonyManager.NETWORK_TYPE_NR) ncStr = "5G";
                            else if (nt == android.telephony.TelephonyManager.NETWORK_TYPE_LTE) ncStr = "4G LTE";
                            else if (nt == android.telephony.TelephonyManager.NETWORK_TYPE_HSPAP || nt == android.telephony.TelephonyManager.NETWORK_TYPE_HSPA || nt == android.telephony.TelephonyManager.NETWORK_TYPE_UMTS) ncStr = "3G";
                            else if (nt == android.telephony.TelephonyManager.NETWORK_TYPE_EDGE || nt == android.telephony.TelephonyManager.NETWORK_TYPE_GPRS) ncStr = "2G";
                            if (!ncStr.isEmpty()) o.put("cellularGen", ncStr);
                        }
                    } catch (Throwable ignored) {}
                }
                try {
                    android.content.pm.PackageInfo wv = WebView.getCurrentWebViewPackage();
                    if (wv != null) o.put("webViewVersion", (wv.packageName == null ? "" : wv.packageName + " ") + (wv.versionName == null ? "" : wv.versionName));
                } catch (Throwable ignored) {}
                o.put("locale", java.util.Locale.getDefault().toLanguageTag());
                o.put("timezone", java.util.TimeZone.getDefault().getID());
                o.put("permissions", new JSONObject(getPermissionsStatusJson()));
            } catch (Throwable ignored) {}
            return o.toString();
        }

        @JavascriptInterface
        public boolean isPowerSaveMode() { return powerSaveOn(); }

        @JavascriptInterface
        public boolean isSystemReduceMotion() {
            try {
                if (Build.VERSION.SDK_INT >= 26 && !android.animation.ValueAnimator.areAnimatorsEnabled()) {
                    return true;
                }
            } catch (Throwable ignored) {}
            try {
                float anim = android.provider.Settings.Global.getFloat(
                        getContentResolver(), android.provider.Settings.Global.ANIMATOR_DURATION_SCALE, 1f);
                if (anim <= 0f) return true;
                float trans = android.provider.Settings.Global.getFloat(
                        getContentResolver(), android.provider.Settings.Global.TRANSITION_ANIMATION_SCALE, 1f);
                float win = android.provider.Settings.Global.getFloat(
                        getContentResolver(), android.provider.Settings.Global.WINDOW_ANIMATION_SCALE, 1f);
                if (trans <= 0f && win <= 0f) return true;
            } catch (Throwable ignored) {}
            try {
                if (android.provider.Settings.Secure.getInt(getContentResolver(), "remove_animations", 0) == 1) {
                    return true;
                }
            } catch (Throwable ignored) {}
            return false;
        }

        @JavascriptInterface
        public void requestNearbyPermission() {
            runOnUiThread(() -> {
                if (hasNearbyPermissionInternal()) {
                    callJs("window.__onNearbyPermResult&&window.__onNearbyPermResult(true)");
                    return;
                }
                if (Build.VERSION.SDK_INT >= 37) requestPermissions(new String[]{Manifest.permission.BLUETOOTH_CONNECT, Manifest.permission.BLUETOOTH_SCAN, "android.permission.ACCESS_LOCAL_NETWORK", Manifest.permission.ACCESS_FINE_LOCATION}, 104);
                else if (Build.VERSION.SDK_INT >= 31) requestPermissions(new String[]{Manifest.permission.BLUETOOTH_CONNECT, Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.ACCESS_FINE_LOCATION}, 104);
                else requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION}, 104);
            });
        }

        @JavascriptInterface
        public String getOutputDevicesJson() { return getOutputDevicesJsonInternal(); }

        @JavascriptInterface
        public void startBluetoothDiscovery() { startBluetoothDiscoveryInternal(); }

        @JavascriptInterface
        public void stopBluetoothDiscovery() { stopBluetoothDiscoveryInternal(); }

        @JavascriptInterface
        public String getBluetoothAudioDevicesJson() { return getBluetoothAudioDevicesJsonInternal(); }

        @JavascriptInterface
        public boolean connectBluetoothAudioDevice(final String address) { return connectBluetoothAudioDeviceInternal(address); }

        @JavascriptInterface
        public void openAppPermissionSettings() {
            runOnUiThread(() -> {
                try {
                    Intent i = new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                    i.setData(Uri.parse("package:" + getPackageName()));
                    startActivity(i);
                } catch (Throwable ignored) {}
            });
        }

        /** Trạng thái kết nối cho màn "Connect device": {wifi:bool, wifiName:string, bt:bool}. */
        @JavascriptInterface
        public String getConnectivityJson() {
            JSONObject o = new JSONObject();
            try {
                boolean wifi = false;
                String wifiName = "";
                try {
                    ConnectivityManager cm = (ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE);
                    ensureWifiSsidCallback(cm);
                    android.net.Network n = cm == null ? null : cm.getActiveNetwork();
                    android.net.NetworkCapabilities nc = (cm == null || n == null) ? null : cm.getNetworkCapabilities(n);
                    wifi = nc != null && nc.hasTransport(android.net.NetworkCapabilities.TRANSPORT_WIFI);
                    if (wifi) {
                        wifiName = resolveWifiSsid(nc);
                    }
                } catch (Throwable ignored) {}
                boolean bt = false;
                try { android.bluetooth.BluetoothAdapter ad = android.bluetooth.BluetoothAdapter.getDefaultAdapter(); bt = ad != null && ad.isEnabled(); } catch (Throwable ignored) {}
                o.put("wifi", wifi);
                o.put("wifiName", wifiName);
                o.put("bt", bt);
            } catch (Throwable ignored) {}
            return o.toString();
        }

        /** Thiết bị Bluetooth âm thanh đã ghép đôi: [{name, address}] (lọc bỏ vòng tay/PC không phải thiết bị âm thanh). */
        @JavascriptInterface
        public String getPairedBluetoothJson() {
            JSONArray arr = new JSONArray();
            try {
                if (!hasNearbyPermissionInternal()) return arr.toString();
                android.bluetooth.BluetoothAdapter ad = android.bluetooth.BluetoothAdapter.getDefaultAdapter();
                if (ad == null || !ad.isEnabled()) return arr.toString();
                for (android.bluetooth.BluetoothDevice d : ad.getBondedDevices()) {
                    android.bluetooth.BluetoothClass bc = d.getBluetoothClass();
                    if (bc == null || bc.getMajorDeviceClass() != android.bluetooth.BluetoothClass.Device.Major.AUDIO_VIDEO) continue;
                    JSONObject o = new JSONObject();
                    o.put("name", d.getName() == null ? "" : d.getName());
                    o.put("address", d.getAddress());
                    arr.put(o);
                }
            } catch (Throwable ignored) {}
            return arr.toString();
        }

        /** Âm lượng nhạc của máy, 0..100. */
        @JavascriptInterface
        public int getMusicVolumePercent() {
            try {
                if (CastController.isCasting() && CastController.volumePercent() >= 0) return CastController.volumePercent();
                android.media.AudioManager am = (android.media.AudioManager) getSystemService(AUDIO_SERVICE);
                int max = Math.max(1, am.getStreamMaxVolume(android.media.AudioManager.STREAM_MUSIC));
                return Math.round(am.getStreamVolume(android.media.AudioManager.STREAM_MUSIC) * 100f / max);
            } catch (Throwable t) { return 0; }
        }

        @JavascriptInterface
        public void setMusicVolumePercent(final int pct) {
            try {
                if (CastController.isCasting()) { CastController.setVolumePercent(pct); return; }
                android.media.AudioManager am = (android.media.AudioManager) getSystemService(AUDIO_SERVICE);
                int max = Math.max(1, am.getStreamMaxVolume(android.media.AudioManager.STREAM_MUSIC));
                am.setStreamVolume(android.media.AudioManager.STREAM_MUSIC, Math.round(Math.max(0, Math.min(100, pct)) * max / 100f), 0);
            } catch (Throwable ignored) {}
        }

        // ===== Google Cast =====
        @JavascriptInterface
        public void startCastDiscovery() { CastController.startDiscovery(MainActivity.this); }

        @JavascriptInterface
        public void stopCastDiscovery() { CastController.stopDiscovery(); }

        /** [{id,name,connected,connecting}] */
        @JavascriptInterface
        public String getCastDevicesJson() { return CastController.devicesJson(); }

        /** {casting:bool, name:string} */
        @JavascriptInterface
        public String getCastStateJson() {
            try { return new JSONObject().put("casting", CastController.isCasting()).put("name", CastController.castingName()).toString(); } catch (Throwable t) { return "{}"; }
        }

        @JavascriptInterface
        public void castConnect(final String routeId) { CastController.connect(MainActivity.this, routeId); }

        @JavascriptInterface
        public void castDisconnect() { CastController.disconnect(); }

        /** Mở trang cài đặt hệ thống: "wifi" hoặc "bluetooth". */
        @JavascriptInterface
        public void openConnectivitySettings(final String which) {
            runOnUiThread(() -> {
                try {
                    startActivity(new Intent("wifi".equals(which) ? android.provider.Settings.ACTION_WIFI_SETTINGS : android.provider.Settings.ACTION_BLUETOOTH_SETTINGS));
                } catch (Throwable ignored) {}
            });
        }

        /** Ép trình phát native xuất âm thanh ra thiết bị cụ thể (id từ getOutputDevicesJson); id < 0 = trả về mặc định của hệ thống. Trả về false nếu native chưa phát/không áp dụng được. */
        @JavascriptInterface
        public boolean setOutputDevice(final int id) { return NativeAudio.setPreferredOutput(MainActivity.this, id); }

        /** Mở bảng chuyển đầu ra phương tiện của hệ thống (WebView không tự ép định tuyến sang thiết bị cụ thể được). */
        @JavascriptInterface
        public void openSystemOutputSwitcher() {
            runOnUiThread(() -> {
                try {
                    Intent i = new Intent("com.android.settings.panel.action.MEDIA_OUTPUT");
                    i.putExtra("com.android.settings.panel.extra.PACKAGE_NAME", getPackageName());
                    startActivity(i);
                } catch (Throwable ex) {
                    try { startActivity(new Intent(android.provider.Settings.ACTION_BLUETOOTH_SETTINGS)); } catch (Throwable ignored) {}
                }
            });
        }

        @JavascriptInterface
        public void requestNotificationPermission() {
            runOnUiThread(() -> {
                if (hasNotificationPermissionInternal()) {
                    callJs("window.__onAndroidPermissionsUpdated&&window.__onAndroidPermissionsUpdated(" + getPermissionsStatusJson() + ")");
                    return;
                }
                if (Build.VERSION.SDK_INT >= 33) {
                    requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 102);
                }
            });
        }

        @JavascriptInterface
        public void setSetupDoneNative(boolean done) {
            getSharedPreferences("app", MODE_PRIVATE).edit().putBoolean("gs_done", done).apply();
        }

        /** Huỷ lượt quét thư viện đang chạy (vd: lúc màn hình Getting Started hiện) */
        @JavascriptInterface
        public void cancelLibraryScan() {
            scanGen.incrementAndGet();
        }

        @JavascriptInterface
        public void scanAllDeviceAudio(boolean clearExisting) {
            scanAllDeviceAudioInternal(clearExisting);
        }

        /** Đọc đầy đủ metadata (title, artist, album, year, genre, composer, cover) trực tiếp qua MediaMetadataRetriever của Android — hỗ trợ cả FLAC/M4A/OGG/OPUS/ID3v2.4 mà jsmediatags dễ bỏ sót hoặc đọc thiếu khi cắt 2MB đầu. */
        @JavascriptInterface
        public String readTrackMetadataJson(String nativeId) {
            return extractMetadataJsonInternal(nativeId, true);
        }

        /** Như readTrackMetadataJson nhưng đối chiếu thêm đường dẫn để không đọc nhầm tệp khi id cũ đã trỏ sang bài khác. */
        @JavascriptInterface
        public String readTrackMetadataJsonLoc(String nativeId, String loc) {
            String fid = reconcileId(nativeId, loc);
            return fid == null ? "" : extractMetadataJsonInternal(fid, true);
        }

        /** Hiện / cập nhật thông báo tiến trình quét metadata ở nền; tự động xóa khi done >= total hoặc total <= 0. */
        @JavascriptInterface
        public void updateScanNotification(int done, int total, String currentTitle) {
            updateScanNotificationInternal(done, total, currentTitle);
        }

        @JavascriptInterface
        public boolean openFileInSystemFiles(String filePath, String nativeId) {
            try {
                String resolved = (filePath != null && !filePath.trim().isEmpty()) ? filePath.trim() : "";
                if (resolved.isEmpty() && nativeId != null && !nativeId.isEmpty()) {
                    String loc = servedLocations.get(nativeId);
                    if (loc != null && !loc.isEmpty()) resolved = loc;
                }
                if (resolved.isEmpty()) return false;

                File target = resolved.startsWith("file://") ? new File(Uri.parse(resolved).getPath()) : new File(resolved);
                if (target.exists()) {
                    File parent = target.getParentFile();
                    Intent dirIntent = new Intent(Intent.ACTION_VIEW);
                    Uri contentDir = Uri.parse("content://com.android.externalstorage.documents/root/primary");
                    if (parent != null && parent.getAbsolutePath().startsWith("/storage/emulated/0/")) {
                        String rel = parent.getAbsolutePath().substring("/storage/emulated/0/".length());
                        String encodedDocId = Uri.encode("primary:" + rel);
                        contentDir = Uri.parse("content://com.android.externalstorage.documents/document/" + encodedDocId);
                    }
                    dirIntent.setDataAndType(contentDir, DocumentsContract.Document.MIME_TYPE_DIR);
                    dirIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    if (dirIntent.resolveActivity(getPackageManager()) != null) {
                        runOnUiThread(() -> {
                            try { startActivity(dirIntent); } catch (Throwable ignored) {}
                        });
                        return true;
                    }

                    try {
                        Uri fileUri = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".fp", target);
                        Intent viewIntent = new Intent(Intent.ACTION_VIEW);
                        viewIntent.setDataAndType(fileUri, "*/*");
                        viewIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        if (viewIntent.resolveActivity(getPackageManager()) != null) {
                            runOnUiThread(() -> {
                                try { startActivity(viewIntent); } catch (Throwable ignored) {}
                            });
                            return true;
                        }
                    } catch (Throwable ignored) {}
                }

                if (resolved.startsWith("content://")) {
                    Uri u = Uri.parse(resolved);
                    Intent vi = new Intent(Intent.ACTION_VIEW, u);
                    vi.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    if (vi.resolveActivity(getPackageManager()) != null) {
                        runOnUiThread(() -> {
                            try { startActivity(vi); } catch (Throwable ignored) {}
                        });
                        return true;
                    }
                }
                return false;
            } catch (Throwable ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public String listAudioDirectoriesJson() {
            JSONArray arr = new JSONArray();
            java.util.Set<String> excluded = getExcludedDirsSet();
            java.util.Set<String> managedSoundKeys = loadManagedSoundKeys();
            java.util.Map<String, Integer> countMap = new java.util.TreeMap<>(String.CASE_INSENSITIVE_ORDER);
            try {
                android.net.Uri audioUri = android.provider.MediaStore.Audio.Media.EXTERNAL_CONTENT_URI;
                String[] proj = new String[]{
                        android.provider.MediaStore.Audio.Media._ID,
                        android.provider.MediaStore.Audio.Media.DATA,
                        android.provider.MediaStore.Audio.Media.ALBUM,
                        android.provider.MediaStore.Audio.Media.DURATION,
                        android.provider.MediaStore.Audio.Media.MIME_TYPE
                };
                String sel = "(" + android.provider.MediaStore.Audio.Media.DURATION + " >= 3000 OR LOWER(COALESCE(" + android.provider.MediaStore.Audio.Media.MIME_TYPE + ", '')) LIKE 'audio/%')"
                        + " AND " + android.provider.MediaStore.Audio.Media.DATA + " IS NOT NULL";
                try (Cursor c = getContentResolver().query(audioUri, proj, sel, null, null)) {
                    if (c != null) {
                        int idCol = c.getColumnIndex(android.provider.MediaStore.Audio.Media._ID);
                        int dataCol = c.getColumnIndex(android.provider.MediaStore.Audio.Media.DATA);
                        int albCol = c.getColumnIndex(android.provider.MediaStore.Audio.Media.ALBUM);
                        while (c.moveToNext()) {
                            long aid = idCol >= 0 ? c.getLong(idCol) : -1L;
                            String path = dataCol >= 0 ? c.getString(dataCol) : null;
                            String alb = albCol >= 0 ? c.getString(albCol) : null;
                            if (path == null || path.isEmpty()) continue;
                            if (isManagedSoundAlbum(alb) || isManagedSoundTracked(managedSoundKeys, path, null, aid)) continue;
                            File f = new File(path);
                            String parent = f.getParent();
                            if (parent == null || parent.isEmpty() || parent.contains("/.")) continue;
                            countMap.put(parent, (countMap.get(parent) == null ? 0 : countMap.get(parent)) + 1);
                        }
                    }
                }
            } catch (Throwable ignored) {}
            for (java.util.Map.Entry<String, Integer> entry : countMap.entrySet()) {
                try {
                    String dirPath = entry.getKey();
                    File dirFile = new File(dirPath);
                    JSONObject o = new JSONObject();
                    o.put("path", dirPath);
                    o.put("name", dirFile.getName().isEmpty() ? dirPath : dirFile.getName());
                    o.put("count", entry.getValue());
                    o.put("excluded", isPathExcluded(dirPath, excluded));
                    arr.put(o);
                } catch (Throwable ignored) {}
            }
            return arr.toString();
        }

        @JavascriptInterface
        public String getExcludedDirectoriesJson() {
            JSONArray arr = new JSONArray();
            for (String p : getExcludedDirsSet()) arr.put(p);
            return arr.toString();
        }

        @JavascriptInterface
        public String getSystemLanguage() {
            return getSystemLangCode();
        }

        @JavascriptInterface
        public boolean isSystemDarkMode() {
            try {
                android.app.UiModeManager umm = (android.app.UiModeManager) getSystemService(UI_MODE_SERVICE);
                if (umm != null) {
                    int nm = umm.getNightMode();
                    if (nm == android.app.UiModeManager.MODE_NIGHT_YES) return true;
                    if (nm == android.app.UiModeManager.MODE_NIGHT_NO) return false;
                }
            } catch (Throwable ignored) {}
            try {
                int sysMode = android.content.res.Resources.getSystem().getConfiguration().uiMode
                        & android.content.res.Configuration.UI_MODE_NIGHT_MASK;
                if (sysMode == android.content.res.Configuration.UI_MODE_NIGHT_YES) return true;
                if (sysMode == android.content.res.Configuration.UI_MODE_NIGHT_NO) return false;
            } catch (Throwable ignored) {}
            int mode = getResources().getConfiguration().uiMode & android.content.res.Configuration.UI_MODE_NIGHT_MASK;
            return mode == android.content.res.Configuration.UI_MODE_NIGHT_YES;
        }

        @JavascriptInterface
        public void setScanNoMedia(boolean on) {
            getSharedPreferences("app", MODE_PRIVATE).edit().putBoolean("scan_nomedia", on).apply();
        }

        @JavascriptInterface
        public void setLibraryScanPrefs(int minDurationSec, boolean autoScanLrc) {
            getSharedPreferences("app", MODE_PRIVATE).edit()
                    .putInt("min_duration_sec", Math.max(0, minDurationSec))
                    .putBoolean("auto_scan_lrc", autoScanLrc)
                    .apply();
        }

        /** Web đẩy ảnh bìa (JPEG base64) xuống MediaSession khi native không tự trích được (vd. mở bằng Open with). */
        @JavascriptInterface
        public void setSessionArtwork(String id, String b64) {
            try {
                if (id == null || id.isEmpty() || b64 == null || b64.isEmpty()) return;
                byte[] raw = android.util.Base64.decode(b64, android.util.Base64.DEFAULT);
                MediaService.provideArt(id, raw);
            } catch (Throwable ignored) {}
        }

        /** Logo đài Radio (URL) làm ảnh bìa MediaSession/thông báo; chuỗi rỗng = không có. */
        @JavascriptInterface
        public void setRadioArtworkUrl(String url) {
            try { MediaService.provideRadioArtUrl(url); } catch (Throwable ignored) {}
        }

        /** Flags giao diện từ WebView: oldInfo = QuickPlay chỉ hiện INFO kiểu cũ (không có tab OPTIONS). */
        @JavascriptInterface
        public void setUiFlags(boolean oldInfo) {
            getSharedPreferences("app", MODE_PRIVATE).edit().putBoolean("old_info", oldInfo).apply();
        }

        /** Giới hạn bộ nhớ đệm ảnh bìa (MB); vượt thì xóa ảnh cũ nhất. */
        @JavascriptInterface
        public void setArtCacheLimit(int mb) {
            getSharedPreferences("app", MODE_PRIVATE).edit().putInt("art_cache_mb", Math.max(50, Math.min(1000, mb))).apply();
            new Thread(() -> { lastArtTrimAt = 0; trimArtCache(); }, "art-trim").start();
        }

        @JavascriptInterface
        public String getNavBarMode() {
            return navBarMode;
        }

        @JavascriptInterface
        public boolean isGestureNavigation() {
            return "gesture".equals(navBarMode);
        }

        @JavascriptInterface
        public int getNavBarBottomDp() {
            return navBarBottomDp;
        }

        @JavascriptInterface
        public String peekNativeListeningLog(int maxCount) {
            return ListeningLogStore.peekJson(getApplicationContext(), maxCount);
        }

        @JavascriptInterface
        public void ackNativeListeningLog(int count) {
            ListeningLogStore.acknowledge(getApplicationContext(), count);
        }

        @JavascriptInterface
        public String readNativeListeningHistory() {
            return ListeningLogStore.readHistoryMepl(getApplicationContext());
        }

        @JavascriptInterface
        public String geminiMcpGetConfig() {
            return GeminiMcpClient.ensureCredentials(MainActivity.this).toString();
        }

        @JavascriptInterface
        public void geminiMcpSaveConfig(String json) {
            GeminiMcpClient.saveConfig(MainActivity.this, json);
            GeminiMcpClient.get(MainActivity.this).syncFromPrefs();
            try {
                JSONObject cfg = GeminiMcpClient.ensureCredentials(MainActivity.this);
                if (cfg.optBoolean("enabled", false) && !cfg.optString("workerUrl", "").isEmpty()) {
                    Intent si = new Intent(MainActivity.this, MediaService.class)
                            .setAction(MediaService.ACTION_GEMINI_MCP_SYNC)
                            .putExtra(MediaService.EXTRA_FG_START, true);
                    startSvc(si);
                }
            } catch (Throwable ignored) {}
        }

        @JavascriptInterface
        public String geminiMcpRegenerateCredentials() {
            JSONObject cfg = GeminiMcpClient.regenerateCredentials(MainActivity.this);
            GeminiMcpClient.get(MainActivity.this).reconnect();
            return cfg.toString();
        }

        @JavascriptInterface
        public void geminiMcpReconnect() {
            GeminiMcpClient.get(MainActivity.this).reconnect();
        }

        @JavascriptInterface
        public String geminiMcpGetStatus() {
            return GeminiMcpClient.get(MainActivity.this).getStatus();
        }

        @JavascriptInterface
        public void geminiMcpPostResult(String cmdId, String resultJson) {
            GeminiMcpClient.get(MainActivity.this).postUiResult(cmdId, resultJson);
        }

        @JavascriptInterface
        public boolean writeNativeListeningHistory(String content, boolean sync) {
            return ListeningLogStore.writeHistoryMepl(getApplicationContext(), content, sync);
        }

        @JavascriptInterface
        public void setExcludedDirectoriesJson(String jsonArr) {
            try {
                JSONArray arr = new JSONArray(jsonArr == null ? "[]" : jsonArr);
                java.util.Set<String> set = new java.util.HashSet<>();
                for (int i = 0; i < arr.length(); i++) {
                    String p = arr.optString(i, "").trim();
                    if (!p.isEmpty()) set.add(p);
                }
                getSharedPreferences("app", MODE_PRIVATE).edit().putStringSet("excluded_dirs", set).apply();
            } catch (Throwable ignored) {}
        }

        // ===== Liên kết ngược với app Đồng hồ (com.tuanphong.clock) =====
        @JavascriptInterface
        public boolean isClockAppInstalled() {
            try {
                getPackageManager().getPackageInfo("com.tuanphong.clock", 0);
                return true;
            } catch (Throwable t) {
                return false;
            }
        }

        @JavascriptInterface
        public void openClockDownloadPage() {
            runOnUiThread(() -> {
                try {
                    Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse("https://github.com/Tuanphong3108/clock/releases"));
                    i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(i);
                } catch (Throwable ignored) {}
            });
        }

        @JavascriptInterface
        public String getClockAlarmsJson() {
            JSONObject res = new JSONObject();
            try {
                boolean installed = isClockAppInstalled();
                res.put("installed", installed);
                if (!installed) {
                    res.put("ok", false);
                    res.put("error", "NOT_INSTALLED");
                    res.put("alarms", new JSONArray());
                    return res.toString();
                }
                Uri u = Uri.parse("content://com.tuanphong.clock.medialink/alarms");
                try (Cursor c = getContentResolver().query(u, null, null, null, null)) {
                    if (c != null && c.moveToFirst()) {
                        String raw = c.getString(0);
                        res.put("ok", true);
                        res.put("alarms", new JSONArray(raw == null || raw.isEmpty() ? "[]" : raw));
                        return res.toString();
                    }
                }
                res.put("ok", false);
                res.put("error", "PROVIDER_UNAVAILABLE");
                res.put("alarms", new JSONArray());
            } catch (Throwable t) {
                try {
                    res.put("ok", false);
                    res.put("error", String.valueOf(t.getMessage()));
                    res.put("alarms", new JSONArray());
                } catch (Throwable ignored) {}
            }
            return res.toString();
        }

        @JavascriptInterface
        public String setClockAlarmsSound(String alarmIdsJson, String sourceId, String sourceJson) {
            JSONObject res = new JSONObject();
            try {
                if (!isClockAppInstalled()) {
                    res.put("ok", false);
                    res.put("error", "NOT_INSTALLED");
                    return res.toString();
                }
                Uri u = Uri.parse("content://com.tuanphong.clock.medialink");
                Bundle extras = new Bundle();
                extras.putString("alarmIdsJson", alarmIdsJson == null ? "[]" : alarmIdsJson);
                extras.putString("sourceId", sourceId == null ? "" : sourceId);
                extras.putString("sourceJson", sourceJson == null ? "{}" : sourceJson);
                Bundle out = getContentResolver().call(u, "setAlarmsSound", null, extras);
                if (out == null) {
                    res.put("ok", false);
                    res.put("error", "PROVIDER_UNAVAILABLE");
                    return res.toString();
                }
                res.put("ok", out.getBoolean("ok", false));
                res.put("count", out.getInt("count", 0));
                String err = out.getString("error", "");
                if (err != null && !err.isEmpty()) res.put("error", err);
            } catch (Throwable t) {
                try {
                    res.put("ok", false);
                    res.put("error", String.valueOf(t.getMessage()));
                } catch (Throwable ignored) {}
            }
            return res.toString();
        }

        @JavascriptInterface
        public String createClockAlarm(String alarmJson, String sourceId, String sourceJson) {
            JSONObject res = new JSONObject();
            try {
                if (!isClockAppInstalled()) {
                    res.put("ok", false);
                    res.put("error", "NOT_INSTALLED");
                    return res.toString();
                }
                Uri u = Uri.parse("content://com.tuanphong.clock.medialink");
                Bundle extras = new Bundle();
                extras.putString("alarmJson", alarmJson == null ? "{}" : alarmJson);
                extras.putString("sourceId", sourceId == null ? "" : sourceId);
                extras.putString("sourceJson", sourceJson == null ? "" : sourceJson);
                Bundle out = getContentResolver().call(u, "createAlarm", null, extras);
                if (out == null) {
                    res.put("ok", false);
                    res.put("error", "PROVIDER_UNAVAILABLE");
                    return res.toString();
                }
                res.put("ok", out.getBoolean("ok", false));
                int newId = out.getInt("id", 0);
                if (newId > 0) res.put("id", newId);
                String createdRaw = out.getString("alarmJson", "");
                if (createdRaw != null && !createdRaw.isEmpty()) {
                    res.put("alarm", new JSONObject(createdRaw));
                }
                String err = out.getString("error", "");
                if (err != null && !err.isEmpty()) res.put("error", err);
            } catch (Throwable t) {
                try {
                    res.put("ok", false);
                    res.put("error", String.valueOf(t.getMessage()));
                } catch (Throwable ignored) {}
            }
            return res.toString();
        }

        // ===== Đồng bộ 2 chiều an toàn giữa Media Player và Media Player MD1 =====
        @JavascriptInterface
        public boolean isPeerMediaPlayerInstalled() {
            try {
                getPackageManager().getPackageInfo(DataSyncProvider.PEER_PKG, 0);
                return true;
            } catch (Throwable ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public String getPeerAppName() {
            return DataSyncProvider.SELF_PKG.endsWith(".md1") ? "Media Player" : "Media Player MD1";
        }

        @JavascriptInterface
        public boolean getPeerSyncEnabled() {
            try {
                return getSharedPreferences(DataSyncProvider.PREFS, MODE_PRIVATE)
                        .getBoolean(DataSyncProvider.KEY_ENABLED, false);
            } catch (Throwable ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public void setPeerSyncEnabled(boolean on) {
            try {
                getSharedPreferences(DataSyncProvider.PREFS, MODE_PRIVATE)
                        .edit().putBoolean(DataSyncProvider.KEY_ENABLED, on).apply();
            } catch (Throwable ignored) {}
        }

        @JavascriptInterface
        public long getPeerPushedTs() {
            try {
                return getSharedPreferences(DataSyncProvider.PREFS, MODE_PRIVATE)
                        .getLong(DataSyncProvider.KEY_PEER_PUSHED_TS, 0L);
            } catch (Throwable ignored) {
                return 0L;
            }
        }

        @JavascriptInterface
        public String readLocalSyncSnapshot() {
            return DataSyncProvider.read(MainActivity.this);
        }

        @JavascriptInterface
        public boolean saveLocalSyncSnapshot(String json) {
            return DataSyncProvider.save(MainActivity.this, json);
        }

        @JavascriptInterface
        public String readPeerSyncData() {
            try {
                if (!isPeerMediaPlayerInstalled()) return "";
                Uri u = Uri.parse("content://" + DataSyncProvider.PEER_AUTH + "/data");
                try (Cursor c = getContentResolver().query(u, null, null, null, null)) {
                    if (c != null && c.moveToFirst()) {
                        String raw = c.getString(0);
                        return raw == null ? "" : raw;
                    }
                }
            } catch (Throwable ignored) {}
            return "";
        }

        @JavascriptInterface
        public boolean pushPeerSyncData(String json) {
            try {
                if (!isPeerMediaPlayerInstalled()) return false;
                if (json == null || json.length() < 10) return false;
                Uri u = Uri.parse("content://" + DataSyncProvider.PEER_AUTH);
                Bundle out = getContentResolver().call(u, "push", json, null);
                return out != null && out.getBoolean("ok", false);
            } catch (Throwable ignored) {
                return false;
            }
        }

        // Tự phục hồi tệp listening_history.mepl từ .bak nếu bản .bak có nhiều sự kiện hơn (an toàn tuyệt đối)
        private void maybeRestoreHistoryFromBackup(File cur, File bak) {
            try {
                if (!bak.isFile() || bak.length() <= 10) return;
                String curStr = readFileUtf8(cur);
                String bakStr = readFileUtf8(bak);
                java.util.LinkedHashMap<String, JSONObject> curMap = new java.util.LinkedHashMap<>();
                java.util.LinkedHashMap<String, JSONObject> bakMap = new java.util.LinkedHashMap<>();
                parseHistoryEventsInto(curStr, curMap);
                parseHistoryEventsInto(bakStr, bakMap);
                if (bakMap.size() > curMap.size()) {
                    ListeningLogStore.writeHistoryMepl(MainActivity.this, bakStr, true);
                }
            } catch (Throwable ignored) {}
        }

        private String readFileUtf8(File f) {
            if (f == null || !f.isFile() || f.length() == 0) return "";
            try (java.io.FileInputStream fis = new java.io.FileInputStream(f);
                 java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream((int) Math.min(f.length(), 16_000_000))) {
                byte[] buf = new byte[16384];
                int n;
                while ((n = fis.read(buf)) > 0) bo.write(buf, 0, n);
                return bo.toString("UTF-8");
            } catch (Throwable ignored) { return ""; }
        }

        private void parseHistoryEventsInto(String raw, java.util.LinkedHashMap<String, JSONObject> out) {
            if (raw == null) return;
            String s = raw.trim();
            if (s.isEmpty()) return;
            // Thử parse dạng packed v:2 hoặc JSON Array trước
            try {
                if (s.startsWith("{")) {
                    JSONObject obj = new JSONObject(s);
                    JSONArray tracks = obj.optJSONArray("tracks");
                    JSONArray events = obj.optJSONArray("events");
                    if (obj.optInt("v", 0) == 2 && tracks != null && events != null) {
                        for (int i = 0; i < events.length(); i++) {
                            JSONArray e = events.optJSONArray(i);
                            if (e == null || e.length() < 3) continue;
                            int tid = e.optInt(2, -1);
                            if (tid < 0 || tid >= tracks.length()) continue;
                            JSONArray tr = tracks.optJSONArray(tid);
                            if (tr == null || tr.length() == 0) continue;
                            String k = tr.optString(0, "");
                            if (k.isEmpty()) continue;
                            long ts = e.optLong(0, 0L);
                            int sec = e.optInt(1, 0);
                            int p = e.optInt(3, 0);
                            int src = e.length() > 4 ? e.optInt(4, 0) : 0;
                            JSONObject ev = new JSONObject();
                            ev.put("ts", ts);
                            ev.put("sec", sec);
                            ev.put("k", k);
                            ev.put("t", tr.optString(1, k));
                            ev.put("ar", tr.optString(2, "Unknown Artist"));
                            ev.put("al", tr.optString(3, "Unknown Album"));
                            ev.put("g", tr.optString(4, "Unknown"));
                            ev.put("p", p != 0 ? 1 : 0);
                            ev.put("src", src);
                            mergeOneHistoryEvent(out, ev);
                        }
                        return;
                    }
                } else if (s.startsWith("[")) {
                    JSONArray arr = new JSONArray(s);
                    for (int i = 0; i < arr.length(); i++) {
                        JSONObject ev = arr.optJSONObject(i);
                        if (ev != null) mergeOneHistoryEvent(out, ev);
                    }
                    return;
                }
            } catch (Throwable ignored) {}
            // Fallback: JSONL từng dòng (từ các bản cũ)
            for (String ln : s.split("\\r?\\n")) {
                String t = ln.trim();
                if (t.isEmpty()) continue;
                if (t.startsWith("{") && t.contains("\"events\"") && t.contains("\"tracks\"")) {
                    try { parseHistoryEventsInto(t, out); continue; } catch (Throwable ignored) {}
                }
                try {
                    JSONObject ev = new JSONObject(t);
                    if (ev.has("k")) mergeOneHistoryEvent(out, ev);
                } catch (Throwable ignored) {}
            }
        }

        private void mergeOneHistoryEvent(java.util.LinkedHashMap<String, JSONObject> out, JSONObject ev) {
            try {
                String k = ev.optString("k", "");
                if (k.isEmpty()) return;
                long ts = ev.optLong("ts", 0L);
                int p = ev.optInt("p", 0) != 0 ? 1 : 0;
                String id = ts + "|" + k.toLowerCase() + "|" + p;
                JSONObject prev = out.get(id);
                if (prev == null) {
                    out.put(id, ev);
                } else {
                    int sec = Math.max(prev.optInt("sec", 0), ev.optInt("sec", 0));
                    prev.put("sec", sec);
                    if (ev.optString("ar", "Unknown Artist").equals("Unknown Artist") == false && prev.optString("ar", "Unknown Artist").equals("Unknown Artist")) {
                        prev.put("ar", ev.optString("ar"));
                    }
                    if (ev.optString("al", "Unknown Album").equals("Unknown Album") == false && prev.optString("al", "Unknown Album").equals("Unknown Album")) {
                        prev.put("al", ev.optString("al"));
                    }
                }
            } catch (Throwable ignored) {}
        }

        private String packHistoryV2Json(java.util.Collection<JSONObject> events) {
            try {
                java.util.ArrayList<JSONObject> list = new java.util.ArrayList<>(events);
                list.sort((a, b) -> Long.compare(a.optLong("ts", 0L), b.optLong("ts", 0L)));
                java.util.HashMap<String, Integer> trackMap = new java.util.HashMap<>();
                JSONArray tracks = new JSONArray();
                JSONArray packed = new JSONArray();
                for (JSONObject ev : list) {
                    String k = ev.optString("k", "");
                    if (k.isEmpty()) continue;
                    Integer tid = trackMap.get(k);
                    if (tid == null) {
                        tid = tracks.length();
                        trackMap.put(k, tid);
                        JSONArray tr = new JSONArray();
                        tr.put(k);
                        tr.put(ev.optString("t", k));
                        tr.put(ev.optString("ar", "Unknown Artist"));
                        tr.put(ev.optString("al", "Unknown Album"));
                        tr.put(ev.optString("g", "Unknown"));
                        tracks.put(tr);
                    }
                    JSONArray e = new JSONArray();
                    e.put(ev.optLong("ts", 0L));
                    e.put(Math.max(0, Math.min(7200, ev.optInt("sec", 0))));
                    e.put(tid);
                    e.put(ev.optInt("p", 0) != 0 ? 1 : 0);
                    Object srcObj = ev.opt("src");
                    int srcCode = 0;
                    if (srcObj instanceof Number) srcCode = ((Number) srcObj).intValue();
                    else if ("native_bg".equals(String.valueOf(srcObj))) srcCode = 1;
                    else if ("quick_play".equals(String.valueOf(srcObj))) srcCode = 2;
                    e.put(srcCode);
                    packed.put(e);
                }
                JSONObject out = new JSONObject();
                out.put("v", 2);
                out.put("tracks", tracks);
                out.put("events", packed);
                return out.toString();
            } catch (Throwable ignored) {
                return "";
            }
        }

        // Gộp 2 chiều tệp lịch sử nghe nhạc native (listening_history.mepl) đúng định dạng v:2 JSON, tuyệt đối không mất dữ liệu
        @JavascriptInterface
        public String syncListeningHistoryTwoWay() {
            JSONObject res = new JSONObject();
            try {
                if (!isPeerMediaPlayerInstalled()) {
                    res.put("ok", false);
                    return res.toString();
                }
                File cur = new File(getFilesDir(), DataSyncProvider.HISTORY_FILE);
                File bak = new File(getFilesDir(), DataSyncProvider.HISTORY_BACKUP);
                File orig = new File(getFilesDir(), DataSyncProvider.HISTORY_ORIG);
                // Bước 0: nếu có bản .orig hoặc .bak lớn hơn thì phục hồi trước!
                maybeRestoreHistoryFromBackup(cur, orig);
                maybeRestoreHistoryFromBackup(cur, bak);

                java.util.LinkedHashMap<String, JSONObject> merged = new java.util.LinkedHashMap<>();
                String localRaw = ListeningLogStore.readHistoryMepl(MainActivity.this);
                parseHistoryEventsInto(localRaw, merged);
                int localCount = merged.size();

                // Đọc thêm từ .orig và .bak của chính mình để không bao giờ mất bản cũ
                if (orig.isFile() && orig.length() > 0) {
                    parseHistoryEventsInto(readFileUtf8(orig), merged);
                }
                if (bak.isFile() && bak.length() > 0) {
                    parseHistoryEventsInto(readFileUtf8(bak), merged);
                }

                // Đọc thêm từ file lịch sử dùng chung (/sdcard/.MediaPlayerSync/shared_history.mepl) nếu có quyền bộ nhớ
                File sharedHist = DataSyncProvider.getSharedHistoryFile();
                File sharedHistBak = sharedHist != null ? new File(sharedHist.getParentFile(), DataSyncProvider.SHARED_HISTORY_BAK) : null;
                int sharedCount = 0;
                if (sharedHist != null) {
                    if (sharedHist.isFile() && sharedHist.length() > 0) {
                        java.util.LinkedHashMap<String, JSONObject> sMap = new java.util.LinkedHashMap<>();
                        parseHistoryEventsInto(readFileUtf8(sharedHist), sMap);
                        sharedCount = sMap.size();
                        for (JSONObject ev : sMap.values()) mergeOneHistoryEvent(merged, ev);
                    }
                    if (sharedHistBak != null && sharedHistBak.isFile() && sharedHistBak.length() > 0) {
                        parseHistoryEventsInto(readFileUtf8(sharedHistBak), merged);
                    }
                }

                // Đọc từ app kia qua stream & đếm chính xác số sự kiện của app kia
                int peerCount = 0;
                boolean peerReadable = false;
                java.util.LinkedHashMap<String, JSONObject> peerMap = new java.util.LinkedHashMap<>();
                Uri peerHistUri = Uri.parse("content://" + DataSyncProvider.PEER_AUTH + "/history");
                try (InputStream in = getContentResolver().openInputStream(peerHistUri)) {
                    if (in != null) {
                        peerReadable = true;
                        java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream();
                        byte[] buf = new byte[16384];
                        int n;
                        while ((n = in.read(buf)) > 0) bo.write(buf, 0, n);
                        parseHistoryEventsInto(bo.toString("UTF-8"), peerMap);
                        peerCount = peerMap.size();
                        for (JSONObject ev : peerMap.values()) mergeOneHistoryEvent(merged, ev);
                    }
                } catch (java.io.FileNotFoundException e) {
                    // App kia chưa có file lịch sử -> cho phép đẩy sang
                    peerReadable = true;
                    peerCount = 0;
                } catch (Throwable ignored) {
                    // Lỗi không đọc được app kia -> KHÔNG đẩy đè!
                    peerReadable = false;
                }

                if (merged.isEmpty()) {
                    res.put("ok", true);
                    res.put("added", 0);
                    return res.toString();
                }
                String mergedStr = packHistoryV2Json(merged.values());
                if (mergedStr.isEmpty()) {
                    res.put("ok", false);
                    return res.toString();
                }
                // Chỉ ghi đè khi bản gộp STRICTLY lớn hơn bản cục bộ
                if (merged.size() > localCount) {
                    if (cur.isFile() && cur.length() > 0 && (!bak.isFile() || cur.length() > bak.length())) {
                        try (java.io.FileInputStream fis = new java.io.FileInputStream(cur);
                             FileOutputStream fos = new FileOutputStream(bak, false)) {
                            byte[] buf = new byte[16384];
                            int n;
                            while ((n = fis.read(buf)) > 0) fos.write(buf, 0, n);
                        } catch (Throwable ignored) {}
                    }
                    ListeningLogStore.writeHistoryMepl(MainActivity.this, mergedStr, true);
                }
                // Ghi vào file lịch sử dùng chung nếu lớn hơn bản hiện có trên shared storage
                boolean sharedWrote = false;
                if (sharedHist != null && merged.size() > sharedCount) {
                    if (sharedHist.isFile() && sharedHist.length() > 0 && sharedHistBak != null
                            && (!sharedHistBak.isFile() || sharedHist.length() > sharedHistBak.length())) {
                        try (java.io.FileInputStream fis = new java.io.FileInputStream(sharedHist);
                             FileOutputStream fos = new FileOutputStream(sharedHistBak, false)) {
                            byte[] buf = new byte[16384];
                            int n;
                            while ((n = fis.read(buf)) > 0) fos.write(buf, 0, n);
                        } catch (Throwable ignored) {}
                    }
                    sharedWrote = DataSyncProvider.writeFileAtomic(sharedHist, mergedStr);
                }
                // CHỈ đẩy sang app kia khi đọc được app kia VÀ bản gộp có nhiều sự kiện hơn app kia!
                boolean pushed = false;
                if (peerReadable && merged.size() > peerCount) {
                    try (java.io.OutputStream out = getContentResolver().openOutputStream(peerHistUri, "w")) {
                        if (out != null) {
                            out.write(mergedStr.getBytes(java.nio.charset.StandardCharsets.UTF_8));
                            out.flush();
                            pushed = true;
                        }
                    } catch (Throwable ignored) {}
                }
                res.put("ok", true);
                res.put("added", Math.max(0, merged.size() - localCount));
                res.put("total", merged.size());
                res.put("peerCount", peerCount);
                res.put("sharedCount", sharedCount);
                res.put("sharedWrote", sharedWrote);
                res.put("pushed", pushed);
                return res.toString();
            } catch (Throwable t) {
                try { res.put("ok", false); res.put("error", String.valueOf(t.getMessage())); } catch (Throwable ignored) {}
                return res.toString();
            }
        }

        // Lưu hình nền hiện tại xuống file nội bộ để stream sang app kia (tránh giới hạn 1MB của Binder)
        @JavascriptInterface
        public boolean saveLocalWallpaperBase64(String b64, String mime, long ts) {
            if (b64 == null || b64.isEmpty()) return false;
            try {
                byte[] bytes = Base64.decode(b64, Base64.DEFAULT);
                if (bytes == null || bytes.length == 0 || bytes.length > 25_000_000) return false;
                File tmp = new File(getFilesDir(), DataSyncProvider.WP_FILE + ".tmp");
                File dst = new File(getFilesDir(), DataSyncProvider.WP_FILE);
                try (FileOutputStream fos = new FileOutputStream(tmp, false)) {
                    fos.write(bytes);
                    fos.flush();
                }
                if (!tmp.renameTo(dst)) { dst.delete(); tmp.renameTo(dst); }
                JSONObject meta = new JSONObject();
                meta.put("mime", (mime == null || mime.isEmpty()) ? "image/jpeg" : mime);
                meta.put("ts", ts > 0 ? ts : System.currentTimeMillis());
                meta.put("size", bytes.length);
                getSharedPreferences(DataSyncProvider.PREFS, MODE_PRIVATE)
                        .edit().putString(DataSyncProvider.WP_META_KEY, meta.toString()).apply();
                return true;
            } catch (Throwable ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public String getLocalWallpaperMeta() {
            try {
                return getSharedPreferences(DataSyncProvider.PREFS, MODE_PRIVATE)
                        .getString(DataSyncProvider.WP_META_KEY, "");
            } catch (Throwable ignored) {
                return "";
            }
        }

        @JavascriptInterface
        public String getPeerWallpaperMeta() {
            try {
                if (!isPeerMediaPlayerInstalled()) return "";
                Uri u = Uri.parse("content://" + DataSyncProvider.PEER_AUTH);
                Bundle out = getContentResolver().call(u, "getWallpaperMeta", null, null);
                return out == null ? "" : (out.getString("meta", "") == null ? "" : out.getString("meta", ""));
            } catch (Throwable ignored) {
                return "";
            }
        }

        @JavascriptInterface
        public String getLocalWallpaperBase64() {
            try {
                File f = new File(getFilesDir(), DataSyncProvider.WP_FILE);
                if (!f.isFile() || f.length() == 0 || f.length() > 25_000_000) return "";
                java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream((int) f.length());
                try (java.io.FileInputStream in = new java.io.FileInputStream(f)) {
                    byte[] buf = new byte[16384];
                    int n;
                    while ((n = in.read(buf)) > 0) bo.write(buf, 0, n);
                }
                return Base64.encodeToString(bo.toByteArray(), Base64.NO_WRAP);
            } catch (Throwable ignored) {
                return "";
            }
        }

        @JavascriptInterface
        public boolean pushWallpaperToPeer() {
            try {
                if (!isPeerMediaPlayerInstalled()) return false;
                File src = new File(getFilesDir(), DataSyncProvider.WP_FILE);
                String meta = getLocalWallpaperMeta();
                if (!src.isFile() || src.length() == 0 || meta == null || meta.isEmpty()) return false;
                Uri wpUri = Uri.parse("content://" + DataSyncProvider.PEER_AUTH + "/wallpaper");
                try (java.io.FileInputStream in = new java.io.FileInputStream(src);
                     java.io.OutputStream out = getContentResolver().openOutputStream(wpUri, "w")) {
                    if (out == null) return false;
                    byte[] buf = new byte[16384];
                    int n;
                    while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                    out.flush();
                }
                Uri authUri = Uri.parse("content://" + DataSyncProvider.PEER_AUTH);
                Bundle b = getContentResolver().call(authUri, "setWallpaperMeta", meta, null);
                return b != null && b.getBoolean("ok", false);
            } catch (Throwable ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean pullWallpaperFromPeer() {
            try {
                if (!isPeerMediaPlayerInstalled()) return false;
                String peerMeta = getPeerWallpaperMeta();
                if (peerMeta == null || peerMeta.isEmpty()) return false;
                Uri wpUri = Uri.parse("content://" + DataSyncProvider.PEER_AUTH + "/wallpaper");
                File tmp = new File(getFilesDir(), DataSyncProvider.WP_FILE + ".tmp");
                File dst = new File(getFilesDir(), DataSyncProvider.WP_FILE);
                long copied = 0L;
                try (InputStream in = getContentResolver().openInputStream(wpUri);
                     FileOutputStream out = new FileOutputStream(tmp, false)) {
                    if (in == null) return false;
                    byte[] buf = new byte[16384];
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        out.write(buf, 0, n);
                        copied += n;
                    }
                    out.flush();
                }
                if (copied <= 0) { tmp.delete(); return false; }
                if (!tmp.renameTo(dst)) { dst.delete(); tmp.renameTo(dst); }
                getSharedPreferences(DataSyncProvider.PREFS, MODE_PRIVATE)
                        .edit().putString(DataSyncProvider.WP_META_KEY, peerMeta).apply();
                return true;
            } catch (Throwable ignored) {
                return false;
            }
        }

        // Đường dẫn file đồng bộ dùng chung (/sdcard/.MediaPlayerSync/shared_state.json) khi có quyền bộ nhớ
        @JavascriptInterface
        public String getSharedSyncPath() {
            try {
                return DataSyncProvider.getSharedStatePath();
            } catch (Throwable ignored) {
                return "";
            }
        }

        @JavascriptInterface
        public String readSharedSyncState() {
            try {
                return DataSyncProvider.readSharedState();
            } catch (Throwable ignored) {
                return "";
            }
        }

        @JavascriptInterface
        public boolean writeSharedSyncState(String json) {
            try {
                return DataSyncProvider.writeSharedState(json);
            } catch (Throwable ignored) {
                return false;
            }
        }
    }

    /** Phát hiện máy đang dùng thanh điều hướng Cử chỉ ("gesture") hay 3/2 nút ("buttons"). */
    private String detectNavBarMode(androidx.core.view.WindowInsetsCompat insets) {
        try {
            int mode = android.provider.Settings.Secure.getInt(getContentResolver(), "navigation_mode", -1);
            if (mode == 2) return "gesture";
            if (mode == 0 || mode == 1) return "buttons";
        } catch (Throwable ignored) {}
        if (insets != null) {
            try {
                androidx.core.graphics.Insets tap = insets.getInsets(androidx.core.view.WindowInsetsCompat.Type.tappableElement());
                androidx.core.graphics.Insets nav = insets.getInsets(androidx.core.view.WindowInsetsCompat.Type.navigationBars());
                androidx.core.graphics.Insets gest = insets.getInsets(androidx.core.view.WindowInsetsCompat.Type.systemGestures());
                float density = getResources().getDisplayMetrics().density;
                if (density <= 0f) density = 1f;
                int tapBottomDp = Math.round(tap.bottom / density);
                int navBottomDp = Math.round(nav.bottom / density);
                if (tapBottomDp >= 32) return "buttons";
                if (tapBottomDp == 0 && (gest.left > 0 || gest.right > 0)) return "gesture";
                if (navBottomDp >= 40) return "buttons";
                if (navBottomDp > 0 && navBottomDp < 36) return "gesture";
            } catch (Throwable ignored) {}
        }
        try {
            int resId = getResources().getIdentifier("config_navBarInteractionMode", "integer", "android");
            if (resId > 0) {
                int resMode = getResources().getInteger(resId);
                if (resMode == 2) return "gesture";
                if (resMode == 0 || resMode == 1) return "buttons";
            }
        } catch (Throwable ignored) {}
        return "gesture";
    }

    private void pushNavBarModeToJs() {
        if (!pageReady) return;
        callJs("window.__onAndroidNavModeChange&&window.__onAndroidNavModeChange("
                + JSONObject.quote(navBarMode) + "," + navBarBottomDp + ")");
    }

    private static final String SCAN_NOTIF_CHANNEL = "mp_scan_progress";
    private static final int SCAN_NOTIF_ID = 2026;

    private void cancelScanNotificationInternal() {
        try {
            android.app.NotificationManager nm = (android.app.NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            if (nm != null) nm.cancel(SCAN_NOTIF_ID);
        } catch (Throwable ignored) {}
    }

    private void updateScanNotificationInternal(int done, int total, String currentTitle) {
        try {
            android.app.NotificationManager nm = (android.app.NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            if (nm == null) return;
            if (total <= 0 || done >= total) {
                nm.cancel(SCAN_NOTIF_ID);
                return;
            }
            if (Build.VERSION.SDK_INT >= 33 && !hasNotificationPermissionInternal()) return;
            android.app.NotificationChannel ch = new android.app.NotificationChannel(
                    SCAN_NOTIF_CHANNEL,
                    isEnglishLang() ? "Library scanning" : "Quét thư viện nhạc",
                    android.app.NotificationManager.IMPORTANCE_LOW
            );
            ch.setShowBadge(false);
            ch.enableVibration(false);
            ch.setSound(null, null);
            nm.createNotificationChannel(ch);
            int safeDone = Math.max(0, Math.min(done, total));
            String title = isEnglishLang() ? "Scanning track metadata..." : "Đang quét thông tin bài hát...";
            String sub = safeDone + "/" + total;
            if (currentTitle != null && !currentTitle.trim().isEmpty()) {
                sub = sub + " • " + currentTitle.trim();
            }
            android.app.PendingIntent open = android.app.PendingIntent.getActivity(
                    this,
                    SCAN_NOTIF_ID,
                    new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
                    android.app.PendingIntent.FLAG_IMMUTABLE | android.app.PendingIntent.FLAG_UPDATE_CURRENT
            );
            android.app.Notification.Builder b = new android.app.Notification.Builder(this, SCAN_NOTIF_CHANNEL);
            b.setSmallIcon(R.drawable.ic_stat_music_note)
                    .setContentTitle(title)
                    .setContentText(sub)
                    .setContentIntent(open)
                    .setProgress(total, safeDone, false)
                    .setOngoing(true)
                    .setOnlyAlertOnce(true)
                    .setVisibility(android.app.Notification.VISIBILITY_PUBLIC);
            nm.notify(SCAN_NOTIF_ID, b.build());
        } catch (Throwable ignored) {}
    }

    private boolean isIgnoringBatteryOptimizationsInternal() {
        try {
            android.os.PowerManager pm = (android.os.PowerManager) getSystemService(POWER_SERVICE);
            return pm != null && pm.isIgnoringBatteryOptimizations(getPackageName());
        } catch (Throwable ignored) {
            return false;
        }
    }

    private void startUpdateDownloadInternal(final String targetUrl) {
            updateDownloadCancelled = false;
            updateInstallPending = false;
            waitingUnknownSourcePermission = false;
            pendingUpdateUrl = targetUrl;
            pingHandler.removeCallbacks(installerTimeoutRunnable);
            if (!canInstallUnknownSources()) {
                openUnknownSourcesSettings(targetUrl);
                return;
            }
            new Thread(() -> {
                java.io.InputStream in = null;
                java.io.FileOutputStream out = null;
                java.net.HttpURLConnection conn = null;
                try {
                    if (updateDownloadCancelled) return;
                    java.net.URL u = new java.net.URL(targetUrl);
                    conn = (java.net.HttpURLConnection) u.openConnection();
                    conn.setInstanceFollowRedirects(true);
                    conn.setConnectTimeout(15000);
                    conn.setReadTimeout(30000);
                    conn.setRequestProperty("User-Agent", "MediaPlayerApp/1.0");
                    conn.connect();
                    if (updateDownloadCancelled) return;
                    int code = conn.getResponseCode();
                    if (code < 200 || code >= 300) {
                        callJs("window.__onAndroidUpdateError&&window.__onAndroidUpdateError(" + JSONObject.quote("HTTP " + code) + ")");
                        return;
                    }
                    long total = conn.getContentLengthLong();
                    File dir = new File(getCacheDir(), "updates");
                    if (!dir.exists()) dir.mkdirs();
                    File apkFile = new File(dir, "MediaPlayer-update.apk");
                    in = conn.getInputStream();
                    out = new FileOutputStream(apkFile);
                    byte[] buf = new byte[16384];
                    long downloaded = 0;
                    int lastPct = -1;
                    int read;
                    while ((read = in.read(buf)) != -1) {
                        if (updateDownloadCancelled) {
                            try { out.close(); } catch (Exception ignored) {}
                            try { apkFile.delete(); } catch (Exception ignored) {}
                            return;
                        }
                        out.write(buf, 0, read);
                        downloaded += read;
                        if (total > 0) {
                            int pct = (int) Math.min(100, (downloaded * 100L) / total);
                            if (pct != lastPct) {
                                lastPct = pct;
                                callJs("window.__onAndroidUpdateProgress&&window.__onAndroidUpdateProgress(" + pct + "," + downloaded + "," + total + ")");
                            }
                        } else {
                            callJs("window.__onAndroidUpdateProgress&&window.__onAndroidUpdateProgress(-1," + downloaded + ",0)");
                        }
                    }
                    out.flush();
                    out.close(); out = null;
                    in.close(); in = null;
                    if (updateDownloadCancelled) return;
                    callJs("window.__onAndroidUpdateProgress&&window.__onAndroidUpdateProgress(100," + downloaded + "," + (total > 0 ? total : downloaded) + ")");
                    if (!canInstallUnknownSources()) {
                        openUnknownSourcesSettings(targetUrl);
                        return;
                    }
                    launchApkInstaller(apkFile);
                } catch (Throwable t) {
                    if (!updateDownloadCancelled) {
                        updateInstallPending = false;
                        pingHandler.removeCallbacks(installerTimeoutRunnable);
                        callJs("window.__onAndroidUpdateError&&window.__onAndroidUpdateError(" + JSONObject.quote(String.valueOf(t)) + ")");
                    }
                } finally {
                    try { if (out != null) out.close(); } catch (Exception ignored) {}
                    try { if (in != null) in.close(); } catch (Exception ignored) {}
                    try { if (conn != null) conn.disconnect(); } catch (Exception ignored) {}
                }
            }).start();
    }
}
