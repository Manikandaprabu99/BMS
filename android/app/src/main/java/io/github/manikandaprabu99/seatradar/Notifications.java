package io.github.manikandaprabu99.seatradar;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.service.notification.StatusBarNotification;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.Arrays;
import java.util.Locale;
import org.json.JSONObject;

/** The ongoing "watching" notification and the full-screen seat alarm. */
final class Notifications {
    static final String WATCH = "watch";
    static final String ALARM = "seats_open";
    static final int WATCH_ID = 1;
    static final int FOUND_ID = 2;
    static final int TEST_ID = 3;
    private static final int RED = 0xFFFF3D2E;
    private static final int FLAGS = PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT;
    private static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("EEE d MMM", Locale.ENGLISH);

    private Notifications() {}

    static void channels(Context ctx) {
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        if (nm == null) return;
        NotificationChannel watch = new NotificationChannel(WATCH, "Watching", NotificationManager.IMPORTANCE_LOW);
        watch.setDescription("Shown while " + ctx.getString(R.string.app_name) + " checks BookMyShow");
        watch.setShowBadge(false);
        NotificationChannel alarm = new NotificationChannel(ALARM, "Seats open", NotificationManager.IMPORTANCE_HIGH);
        alarm.setDescription("Rings when seats in your price band open");
        alarm.setSound(null, null); // the alarm player rings on the alarm volume instead
        alarm.enableVibration(false);
        alarm.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannels(Arrays.asList(watch, alarm));
    }

    static String day(String isoDate) {
        try {
            return LocalDate.parse(isoDate).format(DAY);
        } catch (RuntimeException e) {
            return isoDate;
        }
    }

    static String title(Watch w) {
        return w.language.isEmpty() ? w.movie : w.movie + " · " + w.language;
    }

    static Notification watching(Context ctx, Watch w, JSONObject last) {
        String state = last.optString("state");
        long next = last.optLong("nextCheck");
        String text;
        if (w == null) {
            text = "Getting ready…";
        } else if (state.equals("checking") || state.equals("starting")) {
            text = day(w.date) + " · " + w.band() + " · looking now…";
        } else if (state.equals("watching") || state.equals("found")) {
            text = day(w.date) + " · " + last.optString("message");
        } else {
            text = last.optString("message", "Watching");
        }
        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, WATCH)
                .setSmallIcon(Appearance.statIcon(ctx))
                .setColor(Appearance.accent(ctx))
                .setContentTitle(w == null ? ctx.getString(R.string.app_name) : "Watching " + title(w))
                .setContentText(text)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(text))
                .setContentIntent(openApp(ctx, false))
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setSilent(true)
                .setCategory(NotificationCompat.CATEGORY_SERVICE)
                .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
                .addAction(0, "Stop", action(ctx, ActionReceiver.STOP));
        if (next > System.currentTimeMillis()) {
            b.setWhen(next).setShowWhen(true).setUsesChronometer(true).setChronometerCountDown(true);
        } else {
            b.setShowWhen(false);
        }
        return b.build();
    }

    static Notification found(Context ctx, JSONObject alert, boolean ring) {
        JSONObject show = alert.optJSONObject("show");
        if (show == null) show = new JSONObject();
        int more = alert.optInt("count", 1) - 1;
        String screen = show.optString("screen");
        String text = show.optString("time") + " · " + day(show.optString("date")) + " · "
                + show.optString("tier") + " ₹" + Watch.whole(show.optDouble("price", 0))
                + (screen.isEmpty() ? "" : " · " + screen) + (more > 0 ? " · +" + more + " more" : "");
        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, ALARM)
                .setSmallIcon(Appearance.statIcon(ctx))
                .setColor(RED)
                .setContentTitle("Seats open · " + show.optString("movie"))
                .setContentText(text)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(text))
                .setCategory(NotificationCompat.CATEGORY_ALARM)
                .setPriority(NotificationCompat.PRIORITY_MAX)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setContentIntent(openApp(ctx, true))
                .setOngoing(ring)
                .setAutoCancel(!ring)
                .setSilent(!ring)
                .addAction(0, "Book", book(ctx, show.optString("url")));
        if (ring) {
            b.setFullScreenIntent(openApp(ctx, true), true).addAction(0, "Silence", action(ctx, ActionReceiver.SILENCE));
        }
        return b.build();
    }

    static Notification test(Context ctx) {
        return new NotificationCompat.Builder(ctx, ALARM)
                .setSmallIcon(Appearance.statIcon(ctx))
                .setColor(RED)
                .setContentTitle("Test alarm")
                .setContentText("This is how " + ctx.getString(R.string.app_name) + " rings when seats open.")
                .setCategory(NotificationCompat.CATEGORY_ALARM)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setTimeoutAfter(6_000)
                .setAutoCancel(true)
                .addAction(0, "Silence", action(ctx, ActionReceiver.SILENCE))
                .build();
    }

    static PendingIntent openApp(Context ctx, boolean alarm) {
        Intent i = new Intent(ctx, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP)
                .putExtra(MainActivity.EXTRA_ALARM, alarm);
        return PendingIntent.getActivity(ctx, alarm ? 2 : 1, i, FLAGS);
    }

    private static PendingIntent book(Context ctx, String url) {
        Intent i = new Intent(ctx, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP)
                .putExtra(MainActivity.EXTRA_BOOK, url);
        return PendingIntent.getActivity(ctx, 3, i, FLAGS);
    }

    private static PendingIntent action(Context ctx, String action) {
        Intent i = new Intent(ctx, ActionReceiver.class).setAction(action);
        return PendingIntent.getBroadcast(ctx, action.equals(ActionReceiver.STOP) ? 4 : 5, i, FLAGS);
    }

    static void show(Context ctx, int id, Notification n) {
        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) {
            return;
        }
        NotificationManagerCompat.from(ctx).notify(id, n);
    }

    static void cancel(Context ctx, int id) {
        NotificationManagerCompat.from(ctx).cancel(id);
    }

    static boolean showing(Context ctx, int id) {
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        if (nm == null) return false;
        for (StatusBarNotification n : nm.getActiveNotifications()) {
            if (n.getId() == id) return true;
        }
        return false;
    }
}
