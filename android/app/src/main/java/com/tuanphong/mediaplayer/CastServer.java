package com.tuanphong.mediaplayer;

import android.content.Context;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.webkit.MimeTypeMap;

import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.channels.FileChannel;
import java.util.Enumeration;
import java.util.Locale;

/** Máy chủ HTTP rất nhỏ trong máy: để thiết bị Cast (TV/loa) tải nhạc + ảnh bìa của bài đang phát qua mạng LAN. Hỗ trợ Range và CORS. */
final class CastServer {
    private static ServerSocket ss;
    private static volatile boolean running;

    static synchronized int start(Context ctx) {
        if (ss != null && !ss.isClosed()) return ss.getLocalPort();
        try {
            ss = new ServerSocket(0);
            running = true;
            final Context app = ctx.getApplicationContext();
            final ServerSocket server = ss;
            Thread t = new Thread(() -> {
                while (running && !server.isClosed()) {
                    try {
                        final Socket s = server.accept();
                        Thread h = new Thread(() -> handle(app, s), "CastHttp");
                        h.setDaemon(true);
                        h.start();
                    } catch (Throwable e) { break; }
                }
            }, "CastAccept");
            t.setDaemon(true);
            t.start();
            return ss.getLocalPort();
        } catch (Throwable e) { return -1; }
    }

    static synchronized void stop() {
        running = false;
        try { if (ss != null) ss.close(); } catch (Throwable ignored) {}
        ss = null;
    }

    /** Địa chỉ IPv4 LAN của máy (ưu tiên wlan). */
    static String localIp() {
        try {
            String fallback = null;
            for (Enumeration<NetworkInterface> en = NetworkInterface.getNetworkInterfaces(); en.hasMoreElements(); ) {
                NetworkInterface ni = en.nextElement();
                if (!ni.isUp() || ni.isLoopback()) continue;
                for (Enumeration<InetAddress> ea = ni.getInetAddresses(); ea.hasMoreElements(); ) {
                    InetAddress a = ea.nextElement();
                    if (a instanceof Inet4Address && a.isSiteLocalAddress()) {
                        if (ni.getName().startsWith("wlan")) return a.getHostAddress();
                        if (fallback == null) fallback = a.getHostAddress();
                    }
                }
            }
            return fallback;
        } catch (Throwable e) { return null; }
    }

    static String baseUrl(Context ctx) {
        int port = start(ctx);
        String ip = localIp();
        if (port <= 0 || ip == null) return null;
        return "http://" + ip + ":" + port;
    }

    private static Uri uriFor(String id) {
        try {
            String loc = MainActivity.resolveLocation(id);
            if (loc != null && !loc.isEmpty()) {
                File f = new File(loc);
                if (f.isFile() && f.canRead()) return Uri.fromFile(f);
            }
        } catch (Throwable ignored) {}
        return MainActivity.resolveServed(id);
    }

    static String mimeFor(Context ctx, String id) {
        try {
            Uri u = uriFor(id);
            if (u == null) return "audio/mpeg";
            String t = null;
            if ("content".equals(u.getScheme())) t = ctx.getContentResolver().getType(u);
            if (t == null || t.equals("application/octet-stream")) {
                String ext = MimeTypeMap.getFileExtensionFromUrl(u.toString());
                if (ext != null && !ext.isEmpty()) t = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext.toLowerCase(Locale.ROOT));
            }
            return t == null ? "audio/mpeg" : t;
        } catch (Throwable e) { return "audio/mpeg"; }
    }

    private static void handle(Context ctx, Socket s) {
        try {
            s.setSoTimeout(15000);
            InputStream in = s.getInputStream();
            StringBuilder sb = new StringBuilder();
            int c, prev = 0, nl = 0;
            while ((c = in.read()) != -1 && sb.length() < 8192) {
                sb.append((char) c);
                if (c == '\n' && prev == '\r') { nl++; if (sb.toString().endsWith("\r\n\r\n")) break; }
                prev = c;
            }
            String[] lines = sb.toString().split("\r\n");
            if (lines.length == 0) { s.close(); return; }
            String[] rl = lines[0].split(" ");
            String method = rl.length > 0 ? rl[0] : "GET";
            String path = rl.length > 1 ? rl[1] : "/";
            String range = null;
            for (String l : lines) if (l.toLowerCase(Locale.ROOT).startsWith("range:")) range = l.substring(6).trim();
            OutputStream out = s.getOutputStream();
            String cors = "Access-Control-Allow-Origin: *\r\nAccess-Control-Allow-Headers: Range, Content-Type\r\nAccess-Control-Allow-Methods: GET, HEAD, OPTIONS\r\nAccess-Control-Expose-Headers: Content-Length, Content-Range, Accept-Ranges\r\n";
            if ("OPTIONS".equals(method)) {
                out.write(("HTTP/1.1 204 No Content\r\n" + cors + "Content-Length: 0\r\nConnection: close\r\n\r\n").getBytes("UTF-8"));
                out.flush(); s.close(); return;
            }
            if (path.startsWith("/art/")) { serveArt(ctx, Uri.decode(path.substring(5)), out, cors, "HEAD".equals(method)); s.close(); return; }
            if (!path.startsWith("/t/")) { out.write(("HTTP/1.1 404 Not Found\r\n" + cors + "Content-Length: 0\r\nConnection: close\r\n\r\n").getBytes("UTF-8")); s.close(); return; }
            String id = Uri.decode(path.substring(3));
            Uri u = uriFor(id);
            if (u == null) { out.write(("HTTP/1.1 404 Not Found\r\n" + cors + "Content-Length: 0\r\nConnection: close\r\n\r\n").getBytes("UTF-8")); s.close(); return; }
            ParcelFileDescriptor pfd = ctx.getContentResolver().openFileDescriptor(u, "r");
            if (pfd == null) { out.write(("HTTP/1.1 404 Not Found\r\n" + cors + "Content-Length: 0\r\nConnection: close\r\n\r\n").getBytes("UTF-8")); s.close(); return; }
            try (FileInputStream fis = new FileInputStream(pfd.getFileDescriptor()); ParcelFileDescriptor keep = pfd) {
                FileChannel ch = fis.getChannel();
                long total = ch.size();
                long start = 0, end = total - 1;
                boolean partial = false;
                if (range != null && range.startsWith("bytes=")) {
                    String r = range.substring(6).split(",")[0].trim();
                    int dash = r.indexOf('-');
                    try {
                        if (dash == 0) { long n = Long.parseLong(r.substring(1)); start = Math.max(0, total - n); }
                        else {
                            start = Long.parseLong(r.substring(0, dash));
                            if (dash < r.length() - 1) end = Math.min(total - 1, Long.parseLong(r.substring(dash + 1)));
                        }
                        partial = true;
                    } catch (Throwable ignored) { start = 0; end = total - 1; partial = false; }
                    if (start >= total) {
                        out.write(("HTTP/1.1 416 Range Not Satisfiable\r\n" + cors + "Content-Range: bytes */" + total + "\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").getBytes("UTF-8"));
                        s.close(); return;
                    }
                }
                long len = end - start + 1;
                StringBuilder h = new StringBuilder();
                h.append(partial ? "HTTP/1.1 206 Partial Content\r\n" : "HTTP/1.1 200 OK\r\n");
                h.append("Content-Type: ").append(mimeFor(ctx, id)).append("\r\n");
                h.append("Accept-Ranges: bytes\r\n");
                if (partial) h.append("Content-Range: bytes ").append(start).append('-').append(end).append('/').append(total).append("\r\n");
                h.append("Content-Length: ").append(len).append("\r\n").append(cors).append("Connection: close\r\n\r\n");
                out.write(h.toString().getBytes("UTF-8"));
                if (!"HEAD".equals(method)) {
                    ch.position(start);
                    java.nio.ByteBuffer buf = java.nio.ByteBuffer.allocate(64 * 1024);
                    long left = len;
                    while (left > 0) {
                        buf.clear();
                        if (left < buf.capacity()) buf.limit((int) left);
                        int n = ch.read(buf);
                        if (n <= 0) break;
                        out.write(buf.array(), 0, n);
                        left -= n;
                    }
                }
                out.flush();
            }
        } catch (Throwable ignored) {
        } finally { try { s.close(); } catch (Throwable ignored) {} }
    }

    private static void serveArt(Context ctx, String id, OutputStream out, String cors, boolean head) throws Exception {
        byte[] pic = null;
        try {
            Uri u = uriFor(id);
            if (u != null) {
                MediaMetadataRetriever r = new MediaMetadataRetriever();
                try {
                    if ("file".equals(u.getScheme())) r.setDataSource(u.getPath()); else r.setDataSource(ctx, u);
                    pic = r.getEmbeddedPicture();
                } finally { try { r.release(); } catch (Throwable ignored) {} }
            }
        } catch (Throwable ignored) {}
        if (pic == null || pic.length == 0) { out.write(("HTTP/1.1 404 Not Found\r\n" + cors + "Content-Length: 0\r\nConnection: close\r\n\r\n").getBytes("UTF-8")); return; }
        String type = (pic.length > 3 && (pic[0] & 0xFF) == 0x89 && pic[1] == 'P') ? "image/png" : "image/jpeg";
        out.write(("HTTP/1.1 200 OK\r\nContent-Type: " + type + "\r\nContent-Length: " + pic.length + "\r\n" + cors + "Connection: close\r\n\r\n").getBytes("UTF-8"));
        if (!head) out.write(pic);
        out.flush();
    }
}
