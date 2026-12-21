package com.tuanphong.mediaplayer;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.os.Build;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.util.Locale;

public class QueueWidgetProvider extends AppWidgetProvider {
    static final String PREFS = "media_queue_widget_state";

    private static final int[] ROW_IDS = {
            R.id.queue_row_0, R.id.queue_row_1, R.id.queue_row_2, R.id.queue_row_3
    };
    private static final int[] NUM_IDS = {
            R.id.queue_row_0_num, R.id.queue_row_1_num, R.id.queue_row_2_num, R.id.queue_row_3_num
    };
    private static final int[] TITLE_IDS = {
            R.id.queue_row_0_title, R.id.queue_row_1_title, R.id.queue_row_2_title, R.id.queue_row_3_title
    };
    private static final int[] ARTIST_IDS = {
            R.id.queue_row_0_artist, R.id.queue_row_1_artist, R.id.queue_row_2_artist, R.id.queue_row_3_artist
    };

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        for (int appWidgetId : appWidgetIds) {
            updateSingleWidget(context, appWidgetManager, appWidgetId);
        }
    }

    static void saveQueue(Context context, String queueJson) {
        SharedPreferences sp = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String old = sp.getString("queue_json", "");
        String next = queueJson == null ? "" : queueJson;
        if (next.equals(old)) return;
        sp.edit().putString("queue_json", next).apply();
        updateAllWidgets(context);
    }

    static void clearQueue(Context context) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().remove("queue_json").apply();
        updateAllWidgets(context);
    }

    static void updateTheme(Context context, int themeColor) {
        if (themeColor == 0) return;
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putInt("theme", themeColor).apply();
        updateAllWidgets(context);
    }

    static void updateAllWidgets(Context context) {
        try {
            AppWidgetManager mgr = AppWidgetManager.getInstance(context);
            ComponentName cn = new ComponentName(context, QueueWidgetProvider.class);
            int[] ids = mgr.getAppWidgetIds(cn);
            if (ids == null || ids.length == 0) return;
            for (int id : ids) {
                updateSingleWidget(context, mgr, id);
            }
        } catch (Throwable ignored) {}
    }

    private static void updateSingleWidget(Context context, AppWidgetManager mgr, int widgetId) {
        SharedPreferences mainSp = context.getSharedPreferences(MediaWidgetProvider.PREFS, Context.MODE_PRIVATE);
        SharedPreferences queueSp = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);

        boolean playing = mainSp.getBoolean("playing", false);
        String nowTitle = mainSp.getString("title", "");
        int theme = MediaWidgetProvider.widgetBg(context, queueSp.getInt("theme", mainSp.getInt("theme", 0xFF1E1B24)));
        String queueJson = queueSp.getString("queue_json", "");

        String rawLang = context.getSharedPreferences("app", Context.MODE_PRIVATE).getString("lang", "vi");
        String lang = rawLang == null ? "vi" : rawLang.trim().toLowerCase(Locale.US);
        boolean isTw = lang.startsWith("zh-tw") || lang.startsWith("zh-hk") || lang.startsWith("zh-mo") || lang.contains("hant");
        boolean isCn = !isTw && lang.startsWith("zh");
        boolean isEn = lang.startsWith("en");

        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.queue_widget);

        views.setTextViewText(R.id.queue_widget_now_title, nowTitle.isEmpty() ? "Media Player" : nowTitle);
        views.setTextViewText(R.id.queue_widget_subtitle,
                isTw ? "接下來播放"
                        : isCn ? "接下来播放"
                        : isEn ? "Up next in queue"
                        : "Tiếp theo trong hàng đợi");
        views.setTextViewText(R.id.queue_widget_empty,
                isTw ? "佇列中尚無即將播放的歌曲"
                        : isCn ? "队列中暂无即将播放的歌曲"
                        : isEn ? "No upcoming tracks in queue"
                        : "Chưa có bài hát nào trong hàng đợi");

        MediaWidgetProvider.Palette pal = MediaWidgetProvider.palette(context, theme);
        int primaryText = pal.primary, secondaryText = pal.secondary, accentText = pal.accent;
        MediaWidgetProvider.stylePlay(context, views, R.id.queue_widget_play, playing, false, pal);

        MediaWidgetProvider.paintContainer(views, R.id.queue_widget_root, pal.bg);
        views.setTextColor(R.id.queue_widget_now_title, primaryText);
        views.setTextColor(R.id.queue_widget_subtitle, accentText);
        views.setTextColor(R.id.queue_widget_empty, secondaryText);

        Bitmap artBmp = MediaWidgetProvider.currentArt(context);
        if (artBmp != null) {
            views.setImageViewBitmap(R.id.queue_widget_art, artBmp);
        } else if (nowTitle.isEmpty()) {
            views.setImageViewBitmap(R.id.queue_widget_art, null);   // chưa mở bài nào: album art trống
        } else {
            views.setImageViewResource(R.id.queue_widget_art, R.drawable.ic_launcher);
        }

        Intent openIntent = new Intent(context, MainActivity.class);
        openIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent openPi = PendingIntent.getActivity(
                context, 200, openIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        views.setOnClickPendingIntent(R.id.queue_widget_header, openPi);
        views.setOnClickPendingIntent(R.id.queue_widget_empty, openPi);
        views.setOnClickPendingIntent(R.id.queue_widget_play, buildCmdPendingIntent(context, "toggle", 201));

        for (int rowId : ROW_IDS) views.setViewVisibility(rowId, View.GONE);

        int count = 0;
        if (queueJson != null && !queueJson.isEmpty()) {
            try {
                JSONArray arr = new JSONArray(queueJson);
                int max = Math.min(arr.length(), ROW_IDS.length);
                for (int k = 0; k < max; k++) {
                    JSONObject item = arr.optJSONObject(k);
                    if (item == null) continue;
                    int idx = item.optInt("index", -1);
                    String title = item.optString("title", "");
                    String artist = item.optString("artist", "");
                    if (idx < 0 || title.isEmpty()) continue;

                    views.setViewVisibility(ROW_IDS[k], View.VISIBLE);
                    views.setTextViewText(NUM_IDS[k], String.valueOf(idx + 1));
                    views.setTextViewText(TITLE_IDS[k], title);
                    views.setTextViewText(ARTIST_IDS[k], artist);
                    views.setTextColor(NUM_IDS[k], accentText);
                    views.setTextColor(TITLE_IDS[k], primaryText);
                    views.setTextColor(ARTIST_IDS[k], secondaryText);
                    views.setOnClickPendingIntent(ROW_IDS[k],
                            buildCmdPendingIntent(context, "play_index:" + idx, 210 + k));
                    count++;
                }
            } catch (Throwable ignored) {}
        }

        views.setViewVisibility(R.id.queue_widget_list, count > 0 ? View.VISIBLE : View.GONE);
        views.setViewVisibility(R.id.queue_widget_empty, count > 0 ? View.GONE : View.VISIBLE);

        mgr.updateAppWidget(widgetId, views);
    }

    private static PendingIntent buildCmdPendingIntent(Context context, String cmd, int reqCode) {
        Intent i = new Intent(context, MediaWidgetProvider.class);
        i.setAction(MediaWidgetProvider.ACTION_CMD);
        i.putExtra(MediaWidgetProvider.EXTRA_CMD, cmd);
        return PendingIntent.getBroadcast(
                context, reqCode, i,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
}
