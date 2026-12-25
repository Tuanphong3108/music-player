package com.tuanphong.mediaplayer;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.os.ParcelFileDescriptor;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.FileNotFoundException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;

/**
 * Cầu nối cho app Clock (com.tuanphong.clock) chọn nhạc làm chuông.
 *  - query  content://com.tuanphong.mediaplayer.clocklink/library  -> 1 hàng, cột "json" = thư viện web đã đẩy xuống.
 *  - openFile content://com.tuanphong.mediaplayer.clocklink/track?p=<đường dẫn>  -> chỉ đọc, và chỉ khi đường dẫn có trong thư viện.
 *  - openFile content://com.tuanphong.mediaplayer.clocklink/cover?p=<đường dẫn>  -> ảnh bìa JPEG thu nhỏ (cache), chỉ khi có trong thư viện.
 * Chỉ gói Clock (hoặc chính Media Player) được gọi; gói khác nhận SecurityException.
 */
public class ClockLinkProvider extends ContentProvider {
    static final String AUTH = BuildConfig.APPLICATION_ID + ".clocklink";
    private static final String FILE = "clock_link.json";
    private static final String ALLOWED = "com.tuanphong.clock";

    static void save(Context c, String json) {
        if (json == null || json.length() < 2 || json.length() > 4_000_000) return;
        try {
            File tmp = new File(c.getFilesDir(), FILE + ".tmp");
            try (FileOutputStream o = new FileOutputStream(tmp)) { o.write(json.getBytes(StandardCharsets.UTF_8)); }
            File dst = new File(c.getFilesDir(), FILE);
            if (!tmp.renameTo(dst)) { dst.delete(); tmp.renameTo(dst); }
        } catch (Throwable ignored) {}
    }

    private static String read(Context c) {
        try {
            File f = new File(c.getFilesDir(), FILE);
            if (!f.isFile()) return null;
            java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream();
            try (java.io.FileInputStream in = new java.io.FileInputStream(f)) {
                byte[] buf = new byte[16384]; int n;
                while ((n = in.read(buf)) > 0) bo.write(buf, 0, n);
            }
            return bo.toString("UTF-8");
        } catch (Throwable t) { return null; }
    }

    private void check() {
        String cp = getCallingPackage();
        Context c = getContext();
        if (cp == null || !(cp.equals(ALLOWED) || (c != null && cp.equals(c.getPackageName())))) {
            throw new SecurityException("Not allowed");
        }
    }

    @Override public boolean onCreate() { return true; }

    @Override public Cursor query(Uri uri, String[] projection, String selection, String[] selectionArgs, String sortOrder) {
        check();
        MatrixCursor mc = new MatrixCursor(new String[]{"json"});
        if ("/syncstate".equals(uri.getPath())) {
            // Cho app Đồng hồ biết đồng bộ 2 chiều std <-> MD1 đang bật hay tắt
            boolean on = false;
            try {
                on = getContext().getSharedPreferences(DataSyncProvider.PREFS, android.content.Context.MODE_PRIVATE)
                        .getBoolean(DataSyncProvider.KEY_ENABLED, false);
            } catch (Throwable ignored) {}
            mc.addRow(new Object[]{on ? "1" : "0"});
            return mc;
        }
        String j = read(getContext());
        if (j != null) mc.addRow(new Object[]{j});
        return mc;
    }

    @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        check();
        if (!"r".equals(mode)) throw new SecurityException("Read only");
        String p = uri.getQueryParameter("p");
        if (p == null || p.isEmpty()) throw new FileNotFoundException();
        String j = read(getContext());
        if (j == null) throw new FileNotFoundException();
        boolean ok = false;
        try {
            JSONArray ts = new JSONObject(j).optJSONArray("tracks");
            for (int i = 0; ts != null && i < ts.length(); i++) {
                if (p.equals(ts.getJSONObject(i).optString("p"))) { ok = true; break; }
            }
        } catch (Throwable ignored) {}
        if (!ok) throw new FileNotFoundException();
        File f = new File(p);
        if (!f.isFile() || !f.canRead()) throw new FileNotFoundException();
        if ("/cover".equals(uri.getPath())) {
            File cover = getOrCreateCover(getContext(), p);
            if (cover == null || !cover.isFile()) throw new FileNotFoundException();
            return ParcelFileDescriptor.open(cover, ParcelFileDescriptor.MODE_READ_ONLY);
        }
        return ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY);
    }

    private static String sha1Hex(String s) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-1");
            byte[] d = md.digest(s.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder(d.length * 2);
            for (byte b : d) sb.append(String.format("%02x", b));
            return sb.toString();
        } catch (Throwable t) {
            return String.valueOf(Math.abs(s.hashCode()));
        }
    }

    private static File getOrCreateCover(Context c, String path) {
        if (c == null) return null;
        File dir = new File(c.getCacheDir(), "clock_covers");
        if (!dir.exists()) dir.mkdirs();
        File out = new File(dir, sha1Hex(path) + ".jpg");
        if (out.isFile() && out.length() > 0) return out;
        File miss = new File(dir, sha1Hex(path) + ".none");
        if (miss.isFile()) return null;

        MediaMetadataRetriever mmr = new MediaMetadataRetriever();
        try {
            mmr.setDataSource(path);
            byte[] art = mmr.getEmbeddedPicture();
            if (art == null || art.length == 0) {
                try { miss.createNewFile(); } catch (Throwable ignored) {}
                return null;
            }
            Bitmap raw = BitmapFactory.decodeByteArray(art, 0, art.length);
            if (raw == null) {
                try { miss.createNewFile(); } catch (Throwable ignored) {}
                return null;
            }
            int max = 160;
            int w = raw.getWidth(), h = raw.getHeight();
            Bitmap scaled = raw;
            if (w > max || h > max) {
                float sc = Math.min((float) max / w, (float) max / h);
                scaled = Bitmap.createScaledBitmap(raw, Math.max(1, Math.round(w * sc)), Math.max(1, Math.round(h * sc)), true);
                if (scaled != raw) raw.recycle();
            }
            File tmp = new File(dir, out.getName() + ".tmp");
            try (FileOutputStream fos = new FileOutputStream(tmp)) {
                scaled.compress(Bitmap.CompressFormat.JPEG, 82, fos);
            }
            scaled.recycle();
            if (!tmp.renameTo(out)) { out.delete(); tmp.renameTo(out); }
            return out.isFile() ? out : null;
        } catch (Throwable t) {
            return null;
        } finally {
            try { mmr.release(); } catch (Throwable ignored) {}
        }
    }

    @Override public String getType(Uri uri) {
        return (uri != null && "/cover".equals(uri.getPath())) ? "image/jpeg" : null;
    }
    @Override public Uri insert(Uri uri, ContentValues values) { return null; }
    @Override public int delete(Uri uri, String selection, String[] selectionArgs) { return 0; }
    @Override public int update(Uri uri, ContentValues values, String selection, String[] selectionArgs) { return 0; }
}
