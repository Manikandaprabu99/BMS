package io.github.manikandaprabu99.seatradar;

import org.json.JSONObject;

/** Hands the watch's status to the open app, if there is one. */
final class WatchBus {
    interface Listener {
        void onStatus(JSONObject status);
    }

    private static volatile Listener listener;

    private WatchBus() {}

    static void listen(Listener l) {
        listener = l;
    }

    static void unlisten(Listener l) {
        if (listener == l) listener = null;
    }

    static void post(JSONObject status) {
        Listener l = listener;
        if (l != null) l.onStatus(status);
    }
}
