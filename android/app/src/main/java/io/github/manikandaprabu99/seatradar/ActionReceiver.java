package io.github.manikandaprabu99.seatradar;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** The Silence and Stop buttons on the notifications. */
public class ActionReceiver extends BroadcastReceiver {
    static final String SILENCE = "io.github.manikandaprabu99.seatradar.SILENCE";
    static final String STOP = "io.github.manikandaprabu99.seatradar.STOP";

    @Override
    public void onReceive(Context ctx, Intent intent) {
        String action = intent.getAction();
        if (SILENCE.equals(action)) {
            WatchService.silence(ctx);
        } else if (STOP.equals(action)) {
            WatchService.stop(ctx, "Stopped from the notification.");
        }
    }
}
