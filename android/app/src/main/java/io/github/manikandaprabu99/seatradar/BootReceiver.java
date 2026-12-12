package io.github.manikandaprabu99.seatradar;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Picks a running watch back up after a restart or an app update. */
public class BootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context ctx, Intent intent) {
        String action = intent.getAction();
        if (Intent.ACTION_BOOT_COMPLETED.equals(action) || Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)) {
            WatchService.resumeIfNeeded(ctx);
        }
    }
}
