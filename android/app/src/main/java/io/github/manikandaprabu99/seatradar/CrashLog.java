package io.github.manikandaprabu99.seatradar;

import android.content.Context;
import android.os.Build;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.PrintWriter;
import java.io.StringWriter;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.time.Instant;

/** Keeps the last crash on the phone so the user can share it from the app; it is never sent anywhere by itself. */
final class CrashLog {
    private static final int MAX_CHARS = 16_000;
    private static boolean installed;

    private CrashLog() {}

    static synchronized void install(Context ctx) {
        if (installed) return;
        installed = true;
        Context app = ctx.getApplicationContext();
        Thread.UncaughtExceptionHandler previous = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler((thread, error) -> {
            try {
                write(app, thread, error);
            } catch (Throwable ignored) {
                // never hide the original crash
            }
            try {
                BmsClient.noteCrash(app, thread, error);
            } catch (Throwable ignored) {
                // same
            }
            if (previous != null) previous.uncaughtException(thread, error);
        });
    }

    static String read(Context ctx) {
        File f = file(ctx);
        if (!f.isFile()) return "";
        try {
            return new String(Files.readAllBytes(f.toPath()), StandardCharsets.UTF_8);
        } catch (IOException e) {
            return "";
        }
    }

    static void clear(Context ctx) {
        File f = file(ctx);
        if (f.isFile() && !f.delete()) f.deleteOnExit();
    }

    private static void write(Context ctx, Thread thread, Throwable error) throws IOException {
        StringWriter trace = new StringWriter();
        error.printStackTrace(new PrintWriter(trace));
        String text = header(ctx) + "\nThread: " + thread.getName() + "\n" + trace;
        if (text.length() > MAX_CHARS) text = text.substring(0, MAX_CHARS);
        try (FileOutputStream out = new FileOutputStream(file(ctx))) {
            out.write(text.getBytes(StandardCharsets.UTF_8));
        }
    }

    private static File file(Context ctx) {
        return new File(ctx.getFilesDir(), "last-crash.txt");
    }

    private static String header(Context ctx) {
        String version = "";
        try {
            version = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0).versionName;
        } catch (Exception ignored) {
            // version stays blank
        }
        return ctx.getString(R.string.app_name) + " " + version + " · Android " + Build.VERSION.RELEASE
                + " (API " + Build.VERSION.SDK_INT + ") · " + Build.MANUFACTURER + " " + Build.MODEL + " · " + Instant.now();
    }
}
