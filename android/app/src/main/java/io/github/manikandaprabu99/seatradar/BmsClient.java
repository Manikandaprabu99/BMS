package io.github.manikandaprabu99.seatradar;

import android.annotation.SuppressLint;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.http.HttpEngine;
import android.os.Build;
import android.os.ext.SdkExtensions;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;

/** Reads a public theatre page over HTTP/2, which BookMyShow requires; no login, no cookies. */
final class BmsClient {
    static final String USER_AGENT = "Pulse/2 (Android; personal seat alert)";
    private static final int TIMEOUT_MS = 20_000;
    private static final int DEADLINE_MS = 45_000;
    private static final int MAX_BYTES = 8 << 20;
    private static final String ENGINE_OFF = "engineOffForInstall";
    private static final String[] ENGINE_CODE = {"android.net.connectivity.org.chromium.", "android.net.http."};
    // The built-in engine ignores connect timeouts, so a stalled request is cut off from here.
    private static final ScheduledExecutorService DEADLINES = Executors.newSingleThreadScheduledExecutor(r -> {
        Thread t = new Thread(r, "fetch-deadline");
        t.setDaemon(true);
        return t;
    });
    private static HttpEngine engine;
    private static boolean engineFailed;

    /** BookMyShow refused the request (a block page or HTTP 403/429/503). */
    static final class Blocked extends IOException {
        Blocked(String message) {
            super(message);
        }
    }

    private BmsClient() {}

    /** Android's built-in HTTP/2 stack: Android 14+, or 12-13 with current Google Play system updates. */
    static boolean http2() {
        return Build.VERSION.SDK_INT >= 34
                || (Build.VERSION.SDK_INT >= 31 && SdkExtensions.getExtensionVersion(Build.VERSION_CODES.S) >= 7);
    }

    /** What to add to a "refused" message on phones without HTTP/2; empty otherwise. */
    static String refusedHint() {
        if (http2() && !engineFailed) return "";
        return Build.VERSION.SDK_INT >= 31
                ? " BookMyShow only answers HTTP/2: install the latest Google Play system update, then restart the phone."
                : " BookMyShow only answers HTTP/2, which needs Android 12 or newer.";
    }

    static String fetch(Context ctx, String url) throws IOException {
        HttpURLConnection c = open(ctx, URI.create(url).toURL());
        ScheduledFuture<?> deadline = DEADLINES.schedule(c::disconnect, DEADLINE_MS, TimeUnit.MILLISECONDS);
        try {
            c.setConnectTimeout(TIMEOUT_MS);
            c.setReadTimeout(TIMEOUT_MS);
            c.setRequestProperty("User-Agent", USER_AGENT);
            c.setRequestProperty("Accept", "*/*");
            int status = c.getResponseCode();
            if (BmsParser.blocked(status, null)) throw new Blocked("HTTP " + status);
            if (status >= 400) throw new IOException("HTTP " + status);
            InputStream in = c.getInputStream();
            String body = in == null ? "" : read(in);
            if (BmsParser.blocked(status, body)) throw new Blocked("HTTP " + status);
            return body;
        } finally {
            deadline.cancel(false);
            c.disconnect();
        }
    }

    @SuppressLint("NewApi") // engine() is only non-null where http2() holds
    private static HttpURLConnection open(Context ctx, URL url) throws IOException {
        HttpEngine e = engine(ctx);
        return (HttpURLConnection) (e != null ? e.openConnection(url) : url.openConnection());
    }

    @SuppressLint("NewApi")
    private static synchronized HttpEngine engine(Context ctx) {
        if (engine == null && !engineFailed && http2()) {
            if (prefs(ctx).getLong(ENGINE_OFF, -1) == installedAt(ctx)) {
                engineFailed = true;
                return null;
            }
            try {
                engine = new HttpEngine.Builder(ctx.getApplicationContext())
                        .setUserAgent(USER_AGENT)
                        .setEnableHttp2(true)
                        .setEnableBrotli(true)
                        .build();
            } catch (RuntimeException | LinkageError e) {
                engineFailed = true; // falls back to HTTP/1.1, which BookMyShow refuses
            }
        }
        return engine;
    }

    /** After a crash inside the built-in engine, this install sticks to the plain client so it can't crash on every launch. */
    @SuppressLint("ApplySharedPref") // the process is about to die, so write now
    static void noteCrash(Context ctx, Thread thread, Throwable error) {
        if (!"CronetInit".equals(thread.getName()) && !fromEngine(error)) return;
        prefs(ctx).edit().putLong(ENGINE_OFF, installedAt(ctx)).commit();
    }

    static boolean fromEngine(Throwable error) {
        Throwable e = error;
        for (int depth = 0; e != null && depth < 8; depth++, e = e.getCause()) {
            for (StackTraceElement frame : e.getStackTrace()) {
                for (String pkg : ENGINE_CODE) {
                    if (frame.getClassName().startsWith(pkg)) return true;
                }
            }
        }
        return false;
    }

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences("http", Context.MODE_PRIVATE);
    }

    private static long installedAt(Context ctx) {
        try {
            return ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0).lastUpdateTime;
        } catch (PackageManager.NameNotFoundException e) {
            return 0;
        }
    }

    private static String read(InputStream in) throws IOException {
        try (InputStream s = in) {
            ByteArrayOutputStream out = new ByteArrayOutputStream(1 << 16);
            byte[] buf = new byte[1 << 14];
            int n;
            while ((n = s.read(buf)) > 0) {
                if (out.size() + n > MAX_BYTES) throw new IOException("Page too large");
                out.write(buf, 0, n);
            }
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        }
    }
}
