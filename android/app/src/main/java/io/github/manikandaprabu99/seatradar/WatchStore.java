package io.github.manikandaprabu99.seatradar;

import android.content.Context;
import android.content.SharedPreferences;
import java.util.LinkedHashSet;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

/** The watch, the settings and the last look, kept across restarts. */
final class WatchStore {
    static final Object LOCK = new Object();
    static final int DEFAULT_INTERVAL = 60;
    private static final int LOG_SIZE = 40;

    private final SharedPreferences prefs;

    private WatchStore(Context ctx) {
        prefs = ctx.getApplicationContext().getSharedPreferences("seat_radar", Context.MODE_PRIVATE);
    }

    static WatchStore of(Context ctx) {
        return new WatchStore(ctx);
    }

    Theatre theatre() {
        Theatre t = Theatre.fromJson(Json.parse(prefs.getString("theatre", null)));
        return t != null ? t : Theatre.DEFAULT;
    }

    int interval() {
        return prefs.getInt("interval", DEFAULT_INTERVAL);
    }

    void settings(Theatre theatre, int interval) {
        prefs.edit().putString("theatre", theatre.toJson().toString()).putInt("interval", interval).apply();
    }

    Watch watch() {
        return Watch.fromJson(Json.parse(prefs.getString("watch", null)));
    }

    boolean running() {
        return prefs.getBoolean("running", false);
    }

    void running(boolean on) {
        prefs.edit().putBoolean("running", on).commit();
    }

    void begin(Watch w) {
        prefs.edit()
                .putString("watch", w.toJson().toString())
                .putBoolean("running", true)
                .putString("alerted", "[]")
                .putString("last", Json.of("state", "starting").toString())
                .commit();
    }

    Set<String> alerted() {
        JSONArray a = Json.parseArray(prefs.getString("alerted", null));
        Set<String> out = new LinkedHashSet<>();
        for (int i = 0; i < a.length(); i++) out.add(a.optString(i));
        return out;
    }

    void alerted(Set<String> keys) {
        prefs.edit().putString("alerted", new JSONArray(keys).toString()).commit();
    }

    JSONObject last() {
        JSONObject j = Json.parse(prefs.getString("last", null));
        return j != null ? j : new JSONObject();
    }

    void last(JSONObject j) {
        prefs.edit().putString("last", j.toString()).apply();
    }

    JSONArray log() {
        return Json.parseArray(prefs.getString("log", null));
    }

    void log(String level, String text) {
        synchronized (LOCK) {
            JSONArray old = log();
            JSONArray out = new JSONArray();
            for (int i = Math.max(0, old.length() - LOG_SIZE + 1); i < old.length(); i++) out.put(old.opt(i));
            out.put(Json.of("at", System.currentTimeMillis(), "level", level, "text", text));
            prefs.edit().putString("log", out.toString()).apply();
        }
    }
}
