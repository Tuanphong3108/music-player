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
    static final String AUTH = "com.tuanphong.mediaplayer.clocklink";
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
        return ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY);
    }

    @Override public String getType(Uri uri) { return null; }
    @Override public Uri insert(Uri uri, ContentValues values) { return null; }
    @Override public int delete(Uri uri, String selection, String[] selectionArgs) { return 0; }
    @Override public int update(Uri uri, ContentValues values, String selection, String[] selectionArgs) { return 0; }
}
