package com.tuanphong.mediaplayer;

import android.content.Context;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.BufferedWriter;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Append-only NDJSON store for native listening events (background NativeAudio playback & QuickPlayActivity).
 * Drained and acknowledged safely by WebView (js/20-mobile-home.js) into 3-year IndexedDB listening history.
 */
final class ListeningLogStore {
    private static final String FILE_NAME = "native_listening_log.jsonl";
    private static final int MAX_PENDING_LINES = 50000;
    private static final int TRIM_KEEP_LINES = 40000;
    private static final Object LOCK = new Object();
    private static final ExecutorService IO = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "mp-listen-log");
        t.setPriority(Thread.MIN_PRIORITY);
        return t;
    });

    private ListeningLogStore() {}

    static void record(
            Context ctx,
            String key,
            String title,
            String artist,
            String album,
            String genre,
            long startedAtMs,
            int listenedSec,
            boolean countPlay,
            String source
    ) {
        if (ctx == null) return;
        final int sec = Math.max(0, Math.min(listenedSec, 7200));
        if (sec < 2 && !countPlay) return;
        final String cleanKey = key == null ? "" : key.trim();
        final String cleanTitle = title == null ? "" : title.trim();
        if (cleanKey.isEmpty() && cleanTitle.isEmpty()) return;

        final Context appCtx = ctx.getApplicationContext();
        final long ts = startedAtMs > 0 ? startedAtMs : System.currentTimeMillis();
        final String ar = (artist == null || artist.trim().isEmpty()) ? "Unknown Artist" : artist.trim();
        final String al = (album == null || album.trim().isEmpty()) ? "Unknown Album" : album.trim();
        final String gn = (genre == null || genre.trim().isEmpty()) ? "Unknown" : genre.trim();
        final String src = (source == null || source.isEmpty()) ? "native_bg" : source;
        final String effKey = cleanKey.isEmpty() ? cleanTitle.toLowerCase() : cleanKey.toLowerCase();

        IO.execute(() -> {
            try {
                JSONObject o = new JSONObject();
                o.put("ts", ts);
                o.put("sec", Math.max(1, sec));
                o.put("k", effKey);
                o.put("t", cleanTitle.isEmpty() ? effKey : cleanTitle);
                o.put("ar", ar);
                o.put("al", al);
                o.put("g", gn);
                o.put("p", countPlay ? 1 : 0);
                o.put("src", src);
                appendLine(appCtx, o.toString());
            } catch (Throwable ignored) {}
        });
    }

    private static void appendLine(Context ctx, String line) {
        synchronized (LOCK) {
            File f = new File(ctx.getFilesDir(), FILE_NAME);
            try (FileOutputStream fos = new FileOutputStream(f, true);
                 OutputStreamWriter osw = new OutputStreamWriter(fos, StandardCharsets.UTF_8)) {
                osw.write(line);
                osw.write('\n');
                osw.flush();
            } catch (Throwable ignored) {}
            // Safety cap if WebView is not opened for a very long time (> 6 MB)
            if (f.length() > 6L * 1024L * 1024L) {
                trimLocked(f);
            }
        }
    }

    private static void trimLocked(File f) {
        List<String> lines = new ArrayList<>();
        try (BufferedReader br = new BufferedReader(new InputStreamReader(new FileInputStream(f), StandardCharsets.UTF_8))) {
            String ln;
            while ((ln = br.readLine()) != null) {
                if (!ln.isEmpty()) lines.add(ln);
            }
        } catch (Throwable ignored) {
            return;
        }
        if (lines.size() <= MAX_PENDING_LINES) return;
        int start = Math.max(0, lines.size() - TRIM_KEEP_LINES);
        writeLinesAtomicLocked(f, lines.subList(start, lines.size()));
    }

    /** Returns {"count": N, "events": [...]} without deleting; call acknowledge(ctx, N) after WebView persists them. */
    static String peekJson(Context ctx, int maxCount) {
        if (ctx == null) return "{\"count\":0,\"events\":[]}";
        int limit = Math.max(1, Math.min(maxCount <= 0 ? 5000 : maxCount, 10000));
        synchronized (LOCK) {
            File f = new File(ctx.getApplicationContext().getFilesDir(), FILE_NAME);
            if (!f.isFile() || f.length() == 0) return "{\"count\":0,\"events\":[]}";
            JSONArray arr = new JSONArray();
            int rawLinesRead = 0;
            try (BufferedReader br = new BufferedReader(new InputStreamReader(new FileInputStream(f), StandardCharsets.UTF_8))) {
                String ln;
                while (rawLinesRead < limit && (ln = br.readLine()) != null) {
                    rawLinesRead++;
                    String trimmed = ln.trim();
                    if (trimmed.isEmpty()) continue;
                    try {
                        arr.put(new JSONObject(trimmed));
                    } catch (Throwable ignored) {}
                }
            } catch (Throwable ignored) {}
            try {
                JSONObject res = new JSONObject();
                res.put("count", rawLinesRead);
                res.put("events", arr);
                return res.toString();
            } catch (Throwable ignored) {
                return "{\"count\":0,\"events\":[]}";
            }
        }
    }

    /** Removes the first `count` lines from the pending native log file after WebView confirms persistence. */
    static void acknowledge(Context ctx, int count) {
        if (ctx == null || count <= 0) return;
        synchronized (LOCK) {
            File f = new File(ctx.getApplicationContext().getFilesDir(), FILE_NAME);
            if (!f.isFile() || f.length() == 0) return;
            List<String> remaining = new ArrayList<>();
            int skipped = 0;
            try (BufferedReader br = new BufferedReader(new InputStreamReader(new FileInputStream(f), StandardCharsets.UTF_8))) {
                String ln;
                while ((ln = br.readLine()) != null) {
                    if (skipped < count) {
                        skipped++;
                    } else if (!ln.trim().isEmpty()) {
                        remaining.add(ln);
                    }
                }
            } catch (Throwable ignored) {
                return;
            }
            if (remaining.isEmpty()) {
                try { f.delete(); } catch (Throwable ignored) {}
            } else {
                writeLinesAtomicLocked(f, remaining);
            }
        }
    }

    private static void writeLinesAtomicLocked(File target, List<String> lines) {
        File tmp = new File(target.getParentFile(), FILE_NAME + ".tmp");
        try (BufferedWriter bw = new BufferedWriter(new OutputStreamWriter(new FileOutputStream(tmp, false), StandardCharsets.UTF_8))) {
            for (String ln : lines) {
                bw.write(ln);
                bw.newLine();
            }
            bw.flush();
            if (!tmp.renameTo(target)) {
                try (BufferedWriter bw2 = new BufferedWriter(new OutputStreamWriter(new FileOutputStream(target, false), StandardCharsets.UTF_8))) {
                    for (String ln : lines) {
                        bw2.write(ln);
                        bw2.newLine();
                    }
                    bw2.flush();
                }
                tmp.delete();
            }
        } catch (Throwable ignored) {
            try { tmp.delete(); } catch (Throwable ignored2) {}
        }
    }
}
