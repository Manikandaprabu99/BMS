package io.github.manikandaprabu99.seatradar;

import android.Manifest;
import android.app.Activity;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.os.SystemClock;
import android.provider.Settings;
import android.view.HapticFeedbackConstants;
import androidx.activity.OnBackPressedCallback;
import androidx.core.app.NotificationManagerCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.IOException;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import org.json.JSONException;
import org.json.JSONObject;

/** The web app's bridge to the watch service. */
@CapacitorPlugin(
        name = "SeatWatch",
        permissions = @Permission(alias = "notifications", strings = {Manifest.permission.POST_NOTIFICATIONS}))
public class SeatWatchPlugin extends Plugin {
    private static final String BLOCKED = "BookMyShow is refusing requests right now. Try again in a few minutes.";
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    // Also leaves lock-screen mode once nothing rings (Silence in the shade, the 10-minute stop, the day ending).
    private final WatchBus.Listener listener = status -> {
        notifyListeners("status", js(status));
        if (!status.optBoolean("alarm")) alarmMode(false);
    };
    // On while the web app has a sheet or screen to step back from; otherwise back leaves the app as usual.
    private final OnBackPressedCallback back = new OnBackPressedCallback(false) {
        @Override
        public void handleOnBackPressed() {
            notifyListeners("back", new JSObject());
        }
    };

    @Override
    public void load() {
        Notifications.channels(getContext());
        WatchBus.listen(listener);
        WatchService.resumeIfNeeded(getContext());
        getActivity().getOnBackPressedDispatcher().addCallback(getActivity(), back);
    }

    @Override
    protected void handleOnResume() {
        notifyListeners("resume", perms());
    }

    @Override
    protected void handleOnDestroy() {
        WatchBus.unlisten(listener);
        io.shutdownNow();
    }

    private static JSObject js(JSONObject o) {
        try {
            return JSObject.fromJSONObject(o);
        } catch (JSONException e) {
            return new JSObject();
        }
    }

    private WatchStore store() {
        return WatchStore.of(getContext());
    }

    @PluginMethod
    public void config(PluginCall call) {
        WatchStore st = store();
        JSObject r = new JSObject();
        r.put("theatre", js(st.theatre().toJson()));
        r.put("interval", st.interval());
        r.put("today", Ist.today().toString());
        r.put("version", version());
        call.resolve(r);
    }

    @PluginMethod
    public void saveSettings(PluginCall call) {
        String city = call.getString("city"), slug = call.getString("slug"), code = call.getString("code");
        String name = call.getString("name");
        Integer interval = call.getInt("interval");
        String problem = Theatre.problem(city, slug, code, name);
        if (problem == null && (interval == null || interval < 10 || interval > 3600)) {
            problem = "Check every 10 seconds to 60 minutes.";
        }
        if (problem != null) {
            call.reject(problem, "INVALID");
            return;
        }
        store().settings(new Theatre(city, slug, code, name.trim()), interval);
        config(call);
    }

    @PluginMethod
    public void theatre(PluginCall call) {
        String date = call.getString("date", "");
        LocalDate day;
        try {
            day = LocalDate.parse(date);
        } catch (DateTimeParseException e) {
            call.reject("Pick a day.", "INVALID");
            return;
        }
        LocalDate today = Ist.today();
        if (day.isBefore(today) || day.isAfter(today.plusDays(Watch.MAX_DAYS_AHEAD))) {
            call.reject("Pick a date from today up to two weeks ahead.", "INVALID");
            return;
        }
        String url = store().theatre().url(day);
        try {
            io.execute(() -> {
                try {
                    readTheatre(call, date, url);
                } catch (Throwable e) { // nothing in a background read may close the app
                    call.reject("Couldn't read the theatre page (" + e.getClass().getSimpleName() + ").", "NETWORK");
                }
            });
        } catch (RejectedExecutionException e) {
            call.reject("The app is closing.", "UNAVAILABLE");
        }
    }

    private void readTheatre(PluginCall call, String date, String url) {
        long now = SystemClock.elapsedRealtime();
        PageCache.Page page = PageCache.get(url);
        boolean stale = false;
        if (page == null || !page.fresh(now)) {
            if (PageCache.pausing(now)) {
                stale = true;
            } else {
                try {
                    String html = BmsClient.fetch(getContext(), url);
                    page = new PageCache.Page(now, Ist.clock(), BmsParser.parse(html, url, ""));
                    PageCache.remember(url, page);
                } catch (BmsClient.Blocked e) {
                    PageCache.noteBlocked(now);
                    stale = true;
                } catch (IOException | RuntimeException e) {
                    if (page == null) {
                        call.reject("Couldn't read the theatre page (" + e.getClass().getSimpleName() + ").", "NETWORK");
                        return;
                    }
                    stale = true;
                }
            }
            if (page == null) {
                call.reject(BLOCKED + BmsClient.refusedHint(), "BLOCKED");
                return;
            }
        }
        JSObject r = new JSObject();
        r.put("date", date);
        r.put("readAt", page.readAt);
        r.put("stale", stale);
        r.put("url", url);
        r.put("movies", Catalog.movies(page.shows, date, Ist.stamp()));
        call.resolve(r);
    }

    @PluginMethod
    public void start(PluginCall call) {
        String movie = call.getString("movie", "").trim();
        String language = call.getString("language", "").trim();
        String date = call.getString("date", "");
        Double min = call.getDouble("min"), max = call.getDouble("max");
        String problem = Watch.problem(movie, language, date, min, max, Ist.today());
        if (problem != null) {
            call.reject(problem, "INVALID");
            return;
        }
        Context ctx = getContext();
        Watch w = new Watch(movie, language, date, min, max, System.currentTimeMillis());
        AlarmPlayer.stop();
        Notifications.cancel(ctx, Notifications.FOUND_ID);
        WatchStore st = store();
        synchronized (WatchStore.LOCK) {
            st.begin(w);
        }
        st.log("info", "Watching " + Notifications.title(w) + " on " + Notifications.day(w.date) + " for "
                + w.band() + ".");
        WatchService.start(ctx, true);
        call.resolve(js(WatchService.status(ctx)));
    }

    @PluginMethod
    public void stop(PluginCall call) {
        WatchService.stop(getContext(), "Stopped.");
        alarmMode(false);
        call.resolve(js(WatchService.status(getContext())));
    }

    @PluginMethod
    public void status(PluginCall call) {
        call.resolve(js(WatchService.status(getContext())));
    }

    @PluginMethod
    public void silence(PluginCall call) {
        WatchService.silence(getContext());
        alarmMode(false);
        call.resolve(js(WatchService.status(getContext())));
    }

    @PluginMethod
    public void testAlarm(PluginCall call) {
        Context ctx = getContext();
        AlarmPlayer.start(ctx, 6_000);
        Notifications.show(ctx, Notifications.TEST_ID, Notifications.test(ctx));
        call.resolve();
    }

    @PluginMethod
    public void permissions(PluginCall call) {
        call.resolve(perms());
    }

    @PluginMethod
    public void requestNotifications(PluginCall call) {
        if (Build.VERSION.SDK_INT < 33 || getPermissionState("notifications") == PermissionState.GRANTED) {
            call.resolve(perms());
            return;
        }
        requestPermissionForAlias("notifications", call, "notificationsAnswered");
    }

    @PermissionCallback
    private void notificationsAnswered(PluginCall call) {
        call.resolve(perms());
    }

    @PluginMethod
    public void openSettings(PluginCall call) {
        Context ctx = getContext();
        String pkg = ctx.getPackageName();
        String what = call.getString("what", "");
        Intent intent;
        switch (what) {
            case "notifications":
                intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, pkg);
                break;
            case "fullScreen":
                intent = Build.VERSION.SDK_INT >= 34
                        ? new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, Uri.parse("package:" + pkg))
                        : null;
                break;
            case "battery":
                intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + pkg));
                break;
            case "volume":
                AudioManager am = ctx.getSystemService(AudioManager.class);
                am.adjustStreamVolume(AudioManager.STREAM_ALARM, AudioManager.ADJUST_SAME, AudioManager.FLAG_SHOW_UI);
                call.resolve(perms());
                return;
            default:
                call.reject("Unknown setting.", "INVALID");
                return;
        }
        if (intent != null) {
            try {
                getActivity().startActivity(intent);
            } catch (ActivityNotFoundException e) {
                getActivity().startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                        Uri.parse("package:" + pkg)));
            }
        }
        call.resolve(perms());
    }

    @PluginMethod
    public void openUrl(PluginCall call) {
        String url = call.getString("url", "");
        if (!Links.allowed(url)) {
            call.reject("That link isn't one this app opens.", "INVALID");
            return;
        }
        Activity activity = getActivity();
        if (!(activity instanceof MainActivity)) {
            call.reject("The app isn't open.", "UNAVAILABLE");
            return;
        }
        activity.runOnUiThread(() -> {
            ((MainActivity) activity).openLink(url);
            call.resolve();
        });
    }

    @PluginMethod
    public void setAppearance(PluginCall call) {
        if (!Appearance.save(getContext(), call.getString("icon"), call.getString("accent"), call.getString("design"))) {
            call.reject("Unknown theme or icon.", "INVALID");
            return;
        }
        call.resolve();
    }

    @PluginMethod
    public void haptic(PluginCall call) {
        String kind = call.getString("kind", "tick");
        final int type = "confirm".equals(kind)
                ? (Build.VERSION.SDK_INT >= 30 ? HapticFeedbackConstants.CONFIRM : HapticFeedbackConstants.VIRTUAL_KEY)
                : "click".equals(kind) ? HapticFeedbackConstants.VIRTUAL_KEY : HapticFeedbackConstants.CLOCK_TICK;
        getActivity().runOnUiThread(() -> getBridge().getWebView().performHapticFeedback(type));
        call.resolve();
    }

    @PluginMethod
    public void setBack(PluginCall call) {
        boolean on = call.getBoolean("enabled", false);
        getActivity().runOnUiThread(() -> back.setEnabled(on));
        call.resolve();
    }

    @PluginMethod
    public void lastCrash(PluginCall call) {
        JSObject r = new JSObject();
        r.put("text", CrashLog.read(getContext()));
        call.resolve(r);
    }

    @PluginMethod
    public void clearCrash(PluginCall call) {
        CrashLog.clear(getContext());
        call.resolve();
    }

    @PluginMethod
    public void shareCrash(PluginCall call) {
        Context ctx = getContext();
        String name = ctx.getString(R.string.app_name);
        Intent send = new Intent(Intent.ACTION_SEND)
                .setType("text/plain")
                .putExtra(Intent.EXTRA_SUBJECT, name + " crash report")
                .putExtra(Intent.EXTRA_TEXT, CrashLog.read(ctx));
        try {
            getActivity().startActivity(Intent.createChooser(send, "Share the crash report"));
            call.resolve();
        } catch (ActivityNotFoundException e) {
            call.reject("No app on this phone can share text.", "UNAVAILABLE");
        }
    }

    private void alarmMode(boolean on) {
        Activity a = getActivity();
        if (a instanceof MainActivity) a.runOnUiThread(() -> ((MainActivity) a).alarmMode(on));
    }

    private JSObject perms() {
        Context ctx = getContext();
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        NotificationChannel alarm = nm.getNotificationChannel(Notifications.ALARM);
        boolean on = NotificationManagerCompat.from(ctx).areNotificationsEnabled()
                && (alarm == null || alarm.getImportance() != NotificationManager.IMPORTANCE_NONE);
        String notifications;
        if (on) {
            notifications = "granted";
        } else if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED
                && getPermissionState("notifications") != PermissionState.DENIED) {
            notifications = "prompt";
        } else {
            notifications = "denied";
        }
        PowerManager pm = ctx.getSystemService(PowerManager.class);
        AudioManager am = ctx.getSystemService(AudioManager.class);
        int max = am.getStreamMaxVolume(AudioManager.STREAM_ALARM);
        JSObject r = new JSObject();
        r.put("notifications", notifications);
        r.put("fullScreen", Build.VERSION.SDK_INT < 34 || nm.canUseFullScreenIntent());
        r.put("battery", pm.isIgnoringBatteryOptimizations(ctx.getPackageName()));
        r.put("alarmVolume", max > 0 ? (double) am.getStreamVolume(AudioManager.STREAM_ALARM) / max : 1.0);
        return r;
    }

    private String version() {
        try {
            Context ctx = getContext();
            return ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0).versionName;
        } catch (Exception e) {
            return "";
        }
    }
}
