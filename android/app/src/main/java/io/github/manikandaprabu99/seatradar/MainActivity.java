package io.github.manikandaprabu99.seatradar;

import android.app.KeyguardManager;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowManager;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    static final String EXTRA_ALARM = "io.github.manikandaprabu99.seatradar.ALARM";
    static final String EXTRA_BOOK = "io.github.manikandaprabu99.seatradar.BOOK";

    private boolean unlocking;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        CrashLog.install(this);
        Intent launch = getIntent();
        if (launch != null && (savedInstanceState != null
                || (launch.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0)) {
            launch.removeExtra(EXTRA_BOOK); // reopened from Recents: an old tap, not a new one
            launch.removeExtra(EXTRA_ALARM);
        }
        registerPlugin(SeatWatchPlugin.class);
        super.onCreate(savedInstanceState);
        handle(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        handle(intent);
    }

    @Override
    public void onStop() {
        super.onStop();
        Appearance.applyIcon(this); // swapping the launcher icon while the app is on screen can close it on some phones
    }

    private void handle(Intent intent) {
        if (intent == null) return;
        if (intent.getBooleanExtra(EXTRA_ALARM, false) && AlarmPlayer.ringing()) alarmMode(true);
        String url = intent.getStringExtra(EXTRA_BOOK);
        if (url != null) {
            intent.removeExtra(EXTRA_BOOK);
            if (Links.allowed(url)) openLink(url);
            WatchService.silence(this);
            alarmMode(false);
        }
    }

    // Shows the seat alarm over the lock screen while it rings; turning it off waits for an unlock request.
    void alarmMode(boolean on) {
        if (!on && unlocking) return;
        if (Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(on);
            setTurnScreenOn(on);
        } else {
            int flags = WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON;
            if (on) getWindow().addFlags(flags);
            else getWindow().clearFlags(flags);
        }
    }

    // Opens a link in the browser; on a locked phone it asks to unlock first, while still shown over the lock screen.
    void openLink(String url) {
        KeyguardManager km = getSystemService(KeyguardManager.class);
        if (km == null || !km.isKeyguardLocked()) {
            launch(url);
            return;
        }
        unlocking = true;
        km.requestDismissKeyguard(this, new KeyguardManager.KeyguardDismissCallback() {
            @Override
            public void onDismissSucceeded() {
                settle();
                launch(url);
            }

            @Override
            public void onDismissCancelled() {
                settle();
            }

            @Override
            public void onDismissError() {
                settle();
            }
        });
    }

    private void settle() {
        unlocking = false;
        if (!AlarmPlayer.ringing()) alarmMode(false);
    }

    private void launch(String url) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        } catch (ActivityNotFoundException ignored) {
            // no browser
        }
    }
}
