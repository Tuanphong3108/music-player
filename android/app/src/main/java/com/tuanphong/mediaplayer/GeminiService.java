package com.tuanphong.mediaplayer;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;

/**
 * Dịch vụ nền nhỏ chỉ để giữ kết nối Gemini (MCP). Chạy độc lập với MediaService:
 * không phụ thuộc việc đang phát nhạc, không bị tắt khi đóng app chính, và không có màn hình nào nên không xuất hiện trong đa nhiệm.
 * Chỉ chạy khi người dùng bật "Kết nối với Gemini"; tắt công tắc thì GeminiMcpClient.stop() sẽ dừng dịch vụ này.
 */
public class GeminiService extends Service {
    static final String CH = "gemini_connection";
    static volatile GeminiService inst;

    @Override
    public void onCreate() {
        super.onCreate();
        inst = this;
    }

    private void goForeground() {
        try {
            NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            if (Build.VERSION.SDK_INT >= 26 && nm != null && nm.getNotificationChannel(CH) == null) {
                NotificationChannel ch = new NotificationChannel(CH, "Media Player - Gemini", NotificationManager.IMPORTANCE_MIN);
                ch.setShowBadge(false);
                nm.createNotificationChannel(ch);
            }
            PendingIntent open = PendingIntent.getActivity(this, 0,
                    new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE);
            Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CH) : new Notification.Builder(this);
            Notification n = b.setSmallIcon(R.drawable.ic_stat_music_note)
                    .setContentTitle("Media Player")
                    .setContentText("Đang kết nối với Gemini")
                    .setContentIntent(open)
                    .setOngoing(true)
                    .setOnlyAlertOnce(true)
                    .build();
            if (Build.VERSION.SDK_INT >= 34) startForeground(2, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
            else startForeground(2, n);
        } catch (Throwable ignored) {}
    }

    @Override
    public int onStartCommand(Intent i, int flags, int id) {
        if (!GeminiMcpClient.isEnabled(this)) {
            goForeground();   // đáp ứng hợp đồng startForegroundService trước khi tự dừng
            stopSelf();
            return START_NOT_STICKY;
        }
        goForeground();
        try { GeminiMcpClient.get(this).ensureConnected(true); } catch (Throwable ignored) {}
        return START_STICKY;
    }

    // Đóng app chính khỏi đa nhiệm: cố ý KHÔNG làm gì, để kết nối Gemini vẫn sống
    @Override public void onTaskRemoved(Intent rootIntent) { super.onTaskRemoved(rootIntent); }

    @Override
    public void onDestroy() {
        inst = null;
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent i) { return null; }
}
