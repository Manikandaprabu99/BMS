package io.github.manikandaprabu99.seatradar;

import android.app.Notification;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.os.SystemClock;
import androidx.core.content.ContextCompat;
import java.io.IOException;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;

/** Looks at the theatre page every interval while a watch runs, and rings when band seats open. */
public class WatchService extends Service {
    static final String EXTRA_FRESH = "fresh";
    private static final long MAX_BACKOFF_S = 900;
    private static final long MIN_BACKOFF_S = 60; // a refusal waits at least this long, even on a 10 s interval
    private static final long RING_MS = 10 * 60_000L;
    static volatile boolean alive;

    private ScheduledExecutorService loop;
    private ScheduledFuture<?> next;
    private PowerManager.WakeLock wake;
    private WatchStore store;
    private long watchId = -1;
    private long delay;
    private boolean destroyed;

    static void start(Context ctx, boolean fresh) {
        Intent i = new Intent(ctx, WatchService.class).putExtra(EXTRA_FRESH, fresh);
        try {
            ContextCompat.startForegroundService(ctx, i);
        } catch (RuntimeException e) { // a start from the background that Android refused
            mark(ctx, "paused", paused(ctx));
        }
    }

    static void resumeIfNeeded(Context ctx) {
        WatchStore st = WatchStore.of(ctx);
        if (!alive && st.running() && st.watch() != null) start(ctx, false);
    }

    static void stop(Context ctx, String message) {
        WatchStore st = WatchStore.of(ctx);
        synchronized (WatchStore.LOCK) {
            st.running(false);
            st.last(Json.put(st.last(), "state", "stopped", "message", message, "nextCheck", 0));
        }
        st.log("info", message);
        AlarmPlayer.stop();
        Notifications.cancel(ctx, Notifications.FOUND_ID);
        ctx.stopService(new Intent(ctx, WatchService.class));
        Notifications.cancel(ctx, Notifications.WATCH_ID);
        WatchBus.post(status(ctx));
    }

    // Stops the ringing; a ringing "Seats open" notice turns quiet, or goes once the watch is over.
    static void silence(Context ctx) {
        AlarmPlayer.stop();
        Notifications.cancel(ctx, Notifications.TEST_ID);
        if (Notifications.showing(ctx, Notifications.FOUND_ID)) {
            WatchStore st = WatchStore.of(ctx);
            JSONObject alert = st.last().optJSONObject("alert");
            if (alert != null && st.running()) {
                Notifications.show(ctx, Notifications.FOUND_ID, Notifications.found(ctx, alert, false));
            } else {
                Notifications.cancel(ctx, Notifications.FOUND_ID);
            }
        }
        WatchBus.post(status(ctx));
    }

    private static void mark(Context ctx, String state, String message) {
        WatchStore st = WatchStore.of(ctx);
        synchronized (WatchStore.LOCK) {
            st.last(Json.put(st.last(), "state", state, "message", message, "nextCheck", 0));
        }
        WatchBus.post(status(ctx));
    }

    static JSONObject status(Context ctx) {
        WatchStore st = WatchStore.of(ctx);
        Watch w = st.watch();
        JSONObject s = st.last();
        if (!s.has("state")) Json.put(s, "state", "idle");
        return Json.put(s, "running", st.running() && w != null, "watch", w == null ? null : w.toJson(),
                "theatre", st.theatre().toJson(), "interval", st.interval(), "alarm", AlarmPlayer.ringing(),
                "log", st.log());
    }

    @Override
    public void onCreate() {
        super.onCreate();
        alive = true;
        store = WatchStore.of(this);
        CrashLog.install(this);
        Notifications.channels(this);
        loop = Executors.newSingleThreadScheduledExecutor();
        PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
        wake = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "SeatWatch:watch");
        wake.setReferenceCounted(false);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        Watch w = store.watch();
        if (!foreground(w)) {
            stopSelf();
            return START_NOT_STICKY;
        }
        if (w == null || !store.running()) {
            stopForeground(STOP_FOREGROUND_REMOVE);
            stopSelf();
            return START_NOT_STICKY;
        }
        boolean fresh = intent != null && intent.getBooleanExtra(EXTRA_FRESH, false);
        loop.execute(() -> {
            Watch now = store.watch();
            if (now != null && (fresh || next == null || now.started != watchId)) {
                watchId = now.started;
                delay = store.interval();
                schedule(0);
            }
        });
        return START_STICKY;
    }

    private boolean foreground(Watch w) {
        Notification n = Notifications.watching(this, w, store.last());
        try {
            if (Build.VERSION.SDK_INT >= 34) {
                startForeground(Notifications.WATCH_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
            } else {
                startForeground(Notifications.WATCH_ID, n);
            }
            return true;
        } catch (RuntimeException e) {
            mark(this, "paused", paused(this));
            return false;
        }
    }

    // Synchronized with onDestroy, so a look ending after Stop can't wake the loop or the CPU again.
    private synchronized void schedule(long seconds) {
        if (destroyed) return;
        if (next != null) next.cancel(false);
        next = loop.schedule(this::look, seconds, TimeUnit.SECONDS);
        wake.acquire((seconds + 90) * 1000L);
    }

    private void look() {
        try {
            check();
        } catch (Throwable e) { // one bad look must not end the watch
            store.log("warn", "Look failed (" + e.getClass().getSimpleName() + ").");
            schedule(store.interval());
        }
    }

    private void check() {
        Watch w = store.watch();
        if (w == null || !store.running() || w.started != watchId) return;
        LocalDate day = LocalDate.parse(w.date);
        if (day.isBefore(Ist.today())) {
            end(w, "The watched day has passed, so the watch stopped.");
            return;
        }
        int interval = store.interval();
        JSONObject last = store.last();
        int checks = last.optInt("checks") + 1;
        Json.put(last, "state", "checking", "checks", checks, "nextCheck", 0);
        if (!save(w, last)) return;

        String url = store.theatre().url(day);
        List<Show> fresh = new ArrayList<>();
        String state, message, note;
        try {
            String html = BmsClient.fetch(this, url);
            List<Show> all = BmsParser.parse(html, url, "");
            PageCache.remember(url, new PageCache.Page(SystemClock.elapsedRealtime(), Ist.clock(), all));
            List<Show> movie = BmsParser.filter(all, w.movie);
            if (w.dayOver(movie, Ist.stamp())) {
                end(w, "Every show that day has stopped selling, so the watch stopped.");
                return;
            }
            List<Show> mine = w.select(movie, Ist.stamp());
            List<Show> open = new ArrayList<>();
            JSONArray shows = new JSONArray();
            for (Show s : mine) {
                shows.put(s.toJson(w.min, w.max));
                if (s.matching(w.min, w.max)) open.add(s);
            }
            Set<String> alerted = store.alerted();
            for (Show s : open) {
                if (!alerted.contains(s.key())) fresh.add(s);
            }
            delay = interval;
            Json.put(last, "shows", shows, "lastCheck", System.currentTimeMillis(), "readAt", Ist.clock(),
                    "titles", new JSONArray(mine.isEmpty() ? BmsParser.titles(html) : new ArrayList<String>()));
            if (BmsParser.count(html) == 0) {
                state = "error";
                message = "No show times on the theatre page. BookMyShow may have changed it.";
            } else if (!open.isEmpty()) {
                state = "found";
                message = w.band() + " seats open in " + open.size() + (open.size() == 1 ? " show." : " shows.");
            } else {
                state = "watching";
                message = mine.isEmpty() ? "Booking isn't open for this day yet." : "No " + w.band() + " seats yet.";
            }
            note = message;
            if (!fresh.isEmpty()) {
                Show first = fresh.get(0);
                Json.put(last, "alert", Json.of("show", first.toJson(w.min, w.max), "count", open.size(),
                        "at", System.currentTimeMillis()));
                note = "Seats open: " + first.time + " · " + first.pick(w.min, w.max).name + " ₹"
                        + Watch.whole(first.pick(w.min, w.max).price);
            }
        } catch (BmsClient.Blocked e) {
            PageCache.noteBlocked(SystemClock.elapsedRealtime());
            delay = Math.max(Math.max(interval, MIN_BACKOFF_S), Math.min(delay * 2, MAX_BACKOFF_S));
            state = "blocked";
            message = "BookMyShow is refusing requests (" + e.getMessage() + "). Next try in " + later(delay) + "."
                    + BmsClient.refusedHint();
            note = message;
        } catch (IOException e) {
            delay = interval;
            state = "error";
            message = "Couldn't reach BookMyShow (" + e.getClass().getSimpleName() + "). Next try in "
                    + later(delay) + ".";
            note = message;
        }

        Json.put(last, "state", state, "message", message, "nextCheck", System.currentTimeMillis() + delay * 1000);
        // One locked step, so a Stop or a new watch can't land between saving and ringing.
        synchronized (WatchStore.LOCK) {
            if (!current(w)) return;
            store.last(last);
            if (!fresh.isEmpty()) {
                Set<String> alerted = store.alerted();
                for (Show s : fresh) alerted.add(s.key());
                store.alerted(alerted);
                AlarmPlayer.start(this, RING_MS);
                Notifications.show(this, Notifications.FOUND_ID,
                        Notifications.found(this, last.optJSONObject("alert"), true));
            }
            Notifications.show(this, Notifications.WATCH_ID, Notifications.watching(this, w, last));
        }
        store.log(fresh.isEmpty() ? (state.equals("watching") || state.equals("found") ? "info" : "warn") : "found",
                "Look " + checks + " · " + note);
        WatchBus.post(status(this));
        schedule(delay);
    }

    // Call while holding WatchStore.LOCK. False when the watch was stopped or replaced while this look ran.
    private boolean current(Watch w) {
        Watch now = store.watch();
        return store.running() && now != null && now.started == w.started;
    }

    private boolean save(Watch w, JSONObject last) {
        synchronized (WatchStore.LOCK) {
            if (!current(w)) return false;
            store.last(last);
            Notifications.show(this, Notifications.WATCH_ID, Notifications.watching(this, w, last));
        }
        WatchBus.post(status(this));
        return true;
    }

    private void end(Watch w, String message) {
        synchronized (WatchStore.LOCK) {
            if (!current(w)) return;
            store.running(false);
            store.last(Json.put(store.last(), "state", "ended", "message", message, "nextCheck", 0));
        }
        store.log("info", message);
        AlarmPlayer.stop();
        Notifications.cancel(this, Notifications.FOUND_ID);
        WatchBus.post(status(this));
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    private static String later(long seconds) {
        return seconds >= 120 ? (seconds / 60) + " min" : seconds + " s";
    }

    @Override
    public void onDestroy() {
        alive = false;
        synchronized (this) {
            destroyed = true;
            loop.shutdownNow();
            if (wake.isHeld()) wake.release();
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private static String paused(Context ctx) {
        return "Android paused the watch. Open " + ctx.getString(R.string.app_name) + " to resume it.";
    }
}
