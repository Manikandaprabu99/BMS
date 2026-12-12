package io.github.manikandaprabu99.seatradar;

import android.content.Context;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;

/** Loops the phone's alarm sound and vibrates, on the alarm volume, until silenced. */
final class AlarmPlayer {
    private static final long[] PATTERN = {0, 800, 400, 800, 1200};
    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private static final Runnable TIME_UP = AlarmPlayer::timeUp;
    private static MediaPlayer player;
    private static Vibrator vibrator;
    private static Context app;

    private AlarmPlayer() {}

    static synchronized boolean ringing() {
        return player != null || vibrator != null;
    }

    static synchronized void start(Context ctx, long forMs) {
        stop();
        app = ctx.getApplicationContext();
        AudioAttributes attrs = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ALARM)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build();
        player = play(app, attrs);
        vibrator = vibrate(app, attrs);
        MAIN.postDelayed(TIME_UP, forMs);
    }

    // Runs on the main thread when the ring time runs out; silencing also updates the app and notification.
    private static void timeUp() {
        Context ctx;
        synchronized (AlarmPlayer.class) {
            ctx = app;
        }
        if (ctx != null) WatchService.silence(ctx);
    }

    static synchronized void stop() {
        MAIN.removeCallbacks(TIME_UP);
        if (player != null) {
            try {
                player.stop();
            } catch (IllegalStateException ignored) {
                // never started
            }
            player.release();
            player = null;
        }
        if (vibrator != null) {
            vibrator.cancel();
            vibrator = null;
        }
    }

    private static MediaPlayer play(Context app, AudioAttributes attrs) {
        Uri[] sounds = {
            RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM),
            RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE),
            Uri.parse("android.resource://" + app.getPackageName() + "/" + R.raw.alarm)
        };
        for (Uri uri : sounds) {
            if (uri == null) continue;
            MediaPlayer p = new MediaPlayer();
            try {
                p.setAudioAttributes(attrs);
                p.setDataSource(app, uri);
                p.setLooping(true);
                p.prepare();
                p.start();
                return p;
            } catch (Exception e) {
                p.release();
            }
        }
        return null;
    }

    private static Vibrator vibrate(Context app, AudioAttributes attrs) {
        Vibrator v;
        if (Build.VERSION.SDK_INT >= 31) {
            VibratorManager vm = app.getSystemService(VibratorManager.class);
            v = vm == null ? null : vm.getDefaultVibrator();
        } else {
            v = (Vibrator) app.getSystemService(Context.VIBRATOR_SERVICE);
        }
        if (v == null || !v.hasVibrator()) return null;
        v.vibrate(VibrationEffect.createWaveform(PATTERN, 0), attrs);
        return v;
    }
}
