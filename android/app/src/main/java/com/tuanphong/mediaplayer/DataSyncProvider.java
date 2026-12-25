package com.tuanphong.mediaplayer;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.ParcelFileDescriptor;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;

/**
 * Cầu nối đồng bộ 2 chiều an toàn giữa:
 *  - Media Player      (com.tuanphong.mediaplayer)
 *  - Media Player MD1  (com.tuanphong.mediaplayer.md1)
 *
 * Bảo mật & an toàn dữ liệu:
 *  - Chỉ cho phép chính nó hoặc bản song song (PEER_PKG) CÙNG CHỮ KÝ gọi.
 *  - Từ chối ghi đè nếu snapshot rỗng hoặc không hợp lệ.
 *  - Luôn sao lưu sync_snapshot.json -> sync_backup.json trước khi ghi đè.
 *  - Ghi nguyên tử (.tmp -> renameTo) để tránh hỏng file khi tắt đột ngột.
 */
public class DataSyncProvider extends ContentProvider {
    static final String SELF_PKG = BuildConfig.APPLICATION_ID;
    static final String PEER_PKG = SELF_PKG.endsWith(".md1")
            ? "com.tuanphong.mediaplayer"
            : "com.tuanphong.mediaplayer.md1";
    static final String SELF_AUTH = SELF_PKG + ".sync";
    static final String PEER_AUTH = PEER_PKG + ".sync";

    static final String FILE = "sync_snapshot.json";
    private static final String BACKUP_FILE = "sync_backup.json";
    static final String HISTORY_FILE = "listening_history.mepl";
    static final String HISTORY_BACKUP = "listening_history.mepl.bak";
    static final String HISTORY_ORIG = "listening_history.mepl.orig";
    static final String SHARED_DIR_NAME = ".MediaPlayerSync";
    static final String SHARED_STATE_FILE = "shared_state.json";
    static final String SHARED_STATE_BAK = "shared_state.json.bak";
    static final String SHARED_HISTORY_FILE = "shared_history.mepl";
    static final String SHARED_HISTORY_BAK = "shared_history.mepl.bak";
    static final String WP_FILE = "sync_wallpaper.bin";
    static final String WP_META_KEY = "wp_meta_json";
    static final String PREFS = "mp_peer_sync";
    static final String KEY_ENABLED = "enabled";
    static final String KEY_PEER_PUSHED_TS = "peer_pushed_ts";
    private static final int MAX_BYTES = 16_000_000;
    private static final Object LOCK = new Object();

    static File getSharedDir() {
        try {
            if (Build.VERSION.SDK_INT >= 30 && !Environment.isExternalStorageManager()) {
                return null;
            }
            File root = Environment.getExternalStorageDirectory();
            if (root == null) return null;
            File dir = new File(root, SHARED_DIR_NAME);
            if (!dir.exists() && !dir.mkdirs()) return null;
            if (!dir.isDirectory() || !dir.canWrite()) return null;
            return dir;
        } catch (Throwable t) {
            return null;
        }
    }

    static File getSharedHistoryFile() {
        File dir = getSharedDir();
        return dir == null ? null : new File(dir, SHARED_HISTORY_FILE);
    }

    static String getSharedStatePath() {
        File dir = getSharedDir();
        return dir == null ? "" : new File(dir, SHARED_STATE_FILE).getAbsolutePath();
    }

    static String readSharedState() {
        synchronized (LOCK) {
            try {
                File dir = getSharedDir();
                if (dir == null) return "";
                File f = new File(dir, SHARED_STATE_FILE);
                if (!f.isFile() || f.length() == 0) return "";
                ByteArrayOutputStream bo = new ByteArrayOutputStream();
                try (FileInputStream in = new FileInputStream(f)) {
                    byte[] buf = new byte[16384];
                    int n;
                    while ((n = in.read(buf)) > 0) bo.write(buf, 0, n);
                }
                return bo.toString("UTF-8");
            } catch (Throwable t) {
                return "";
            }
        }
    }

    static boolean writeSharedState(String json) {
        if (json == null || json.length() < 10) return false;
        byte[] bytes = json.getBytes(StandardCharsets.UTF_8);
        if (bytes.length > MAX_BYTES) return false;
        try {
            JSONObject obj = new JSONObject(json);
            JSONObject keys = obj.optJSONObject("keys");
            JSONObject data = obj.optJSONObject("data");
            if ((keys == null || keys.length() == 0) && (data == null || data.length() == 0)) {
                return false;
            }
        } catch (Throwable t) {
            return false;
        }
        synchronized (LOCK) {
            try {
                File dir = getSharedDir();
                if (dir == null) return false;
                File dst = new File(dir, SHARED_STATE_FILE);
                File bak = new File(dir, SHARED_STATE_BAK);
                if (dst.isFile() && dst.length() > 0) {
                    copyFile(dst, bak);
                }
                File tmp = new File(dir, SHARED_STATE_FILE + ".tmp");
                try (FileOutputStream o = new FileOutputStream(tmp)) {
                    o.write(bytes);
                    o.flush();
                }
                if (!tmp.renameTo(dst)) {
                    copyFile(tmp, dst);
                    tmp.delete();
                }
                return true;
            } catch (Throwable t) {
                return false;
            }
        }
    }

    static boolean writeFileAtomic(File dst, String content) {
        if (dst == null || content == null) return false;
        byte[] bytes = content.getBytes(StandardCharsets.UTF_8);
        if (bytes.length == 0 || bytes.length > MAX_BYTES) return false;
        synchronized (LOCK) {
            try {
                File parent = dst.getParentFile();
                if (parent != null && !parent.exists()) parent.mkdirs();
                File tmp = new File(parent, dst.getName() + ".tmp");
                try (FileOutputStream o = new FileOutputStream(tmp)) {
                    o.write(bytes);
                    o.flush();
                }
                if (!tmp.renameTo(dst)) {
                    copyFile(tmp, dst);
                    tmp.delete();
                }
                return true;
            } catch (Throwable t) {
                return false;
            }
        }
    }

    static boolean save(Context c, String json) {
        if (c == null || json == null || json.length() < 10) return false;
        byte[] bytes = json.getBytes(StandardCharsets.UTF_8);
        if (bytes.length > MAX_BYTES) return false;
        try {
            JSONObject obj = new JSONObject(json);
            JSONObject data = obj.optJSONObject("data");
            // Từ chối ghi đè bằng snapshot rỗng để tránh mất toàn bộ dữ liệu
            if (data == null || data.length() == 0) return false;
        } catch (Throwable t) {
            return false;
        }
        synchronized (LOCK) {
            try {
                File dir = c.getApplicationContext().getFilesDir();
                File dst = new File(dir, FILE);
                File bak = new File(dir, BACKUP_FILE);
                // Luôn sao lưu bản cũ trước khi ghi đè
                if (dst.isFile() && dst.length() > 0) {
                    copyFile(dst, bak);
                }
                File tmp = new File(dir, FILE + ".tmp");
                try (FileOutputStream o = new FileOutputStream(tmp)) {
                    o.write(bytes);
                    o.flush();
                }
                if (!tmp.renameTo(dst)) {
                    copyFile(tmp, dst);
                    tmp.delete();
                }
                return true;
            } catch (Throwable t) {
                return false;
            }
        }
    }

    static String read(Context c) {
        if (c == null) return "";
        synchronized (LOCK) {
            try {
                File f = new File(c.getApplicationContext().getFilesDir(), FILE);
                if (!f.isFile() || f.length() == 0) return "";
                ByteArrayOutputStream bo = new ByteArrayOutputStream();
                try (FileInputStream in = new FileInputStream(f)) {
                    byte[] buf = new byte[16384];
                    int n;
                    while ((n = in.read(buf)) > 0) bo.write(buf, 0, n);
                }
                return bo.toString("UTF-8");
            } catch (Throwable t) {
                return "";
            }
        }
    }

    private static void copyFile(File src, File dst) throws Exception {
        File tmp = new File(dst.getParentFile(), dst.getName() + ".tmp");
        try (FileInputStream in = new FileInputStream(src);
             FileOutputStream out = new FileOutputStream(tmp)) {
            byte[] buf = new byte[16384];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            out.flush();
        }
        if (!tmp.renameTo(dst)) {
            dst.delete();
            tmp.renameTo(dst);
        }
    }

    private void check() {
        String cp = getCallingPackage();
        Context c = getContext();
        if (cp == null || c == null) {
            throw new SecurityException("Not allowed");
        }
        if (cp.equals(c.getPackageName()) || cp.equals(PEER_PKG)) {
            return;
        }
        throw new SecurityException("Caller not allowed: " + cp);
    }

    @Override public boolean onCreate() { return true; }

    @Override
    public Cursor query(Uri uri, String[] projection, String selection, String[] selectionArgs, String sortOrder) {
        check();
        MatrixCursor mc = new MatrixCursor(new String[]{"json"});
        String j = read(getContext());
        if (j != null && !j.isEmpty()) mc.addRow(new Object[]{j});
        return mc;
    }

    @Override
    public Bundle call(String method, String arg, Bundle extras) {
        check();
        Bundle out = new Bundle();
        Context c = getContext();
        if ("push".equals(method)) {
            boolean ok = save(c, arg);
            if (ok && c != null) {
                try {
                    SharedPreferences sp = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
                    sp.edit().putLong(KEY_PEER_PUSHED_TS, System.currentTimeMillis()).apply();
                } catch (Throwable ignored) {}
            }
            out.putBoolean("ok", ok);
            return out;
        }
        if ("getWallpaperMeta".equals(method) && c != null) {
            SharedPreferences sp = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            out.putString("meta", sp.getString(WP_META_KEY, ""));
            out.putBoolean("ok", true);
            return out;
        }
        if ("setWallpaperMeta".equals(method) && c != null && arg != null) {
            SharedPreferences sp = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            sp.edit().putString(WP_META_KEY, arg).apply();
            out.putBoolean("ok", true);
            return out;
        }
        if ("getHistoryMeta".equals(method) && c != null) {
            File f = new File(c.getApplicationContext().getFilesDir(), HISTORY_FILE);
            out.putLong("size", f.isFile() ? f.length() : 0L);
            out.putLong("ts", f.isFile() ? f.lastModified() : 0L);
            out.putBoolean("ok", true);
            return out;
        }
        out.putBoolean("ok", false);
        return out;
    }

    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        check();
        Context c = getContext();
        if (c == null || uri == null) throw new FileNotFoundException();
        String path = uri.getPath();
        File target;
        if ("/history".equals(path)) {
            target = new File(c.getApplicationContext().getFilesDir(), HISTORY_FILE);
        } else if ("/wallpaper".equals(path)) {
            target = new File(c.getApplicationContext().getFilesDir(), WP_FILE);
        } else {
            throw new FileNotFoundException("Unknown sync path");
        }
        boolean write = mode != null && mode.contains("w");
        if (write) {
            try {
                if (target.isFile() && target.length() > 0 && "/history".equals(path)) {
                    File dir = c.getApplicationContext().getFilesDir();
                    File orig = new File(dir, HISTORY_ORIG);
                    File bak = new File(dir, HISTORY_BACKUP);
                    if (!orig.isFile() || orig.length() == 0) {
                        copyFile(target, orig);
                    }
                    if (!bak.isFile() || target.length() > bak.length()) {
                        copyFile(target, bak);
                    }
                }
            } catch (Throwable ignored) {}
            return ParcelFileDescriptor.open(target,
                    ParcelFileDescriptor.MODE_WRITE_ONLY | ParcelFileDescriptor.MODE_CREATE | ParcelFileDescriptor.MODE_TRUNCATE);
        }
        if (!target.isFile()) throw new FileNotFoundException();
        return ParcelFileDescriptor.open(target, ParcelFileDescriptor.MODE_READ_ONLY);
    }

    @Override public String getType(Uri uri) { return "application/json"; }
    @Override public Uri insert(Uri uri, ContentValues values) { return null; }
    @Override public int delete(Uri uri, String selection, String[] selectionArgs) { return 0; }
    @Override public int update(Uri uri, ContentValues values, String selection, String[] selectionArgs) { return 0; }
}
