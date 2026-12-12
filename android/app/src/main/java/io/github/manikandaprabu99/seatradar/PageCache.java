package io.github.manikandaprabu99.seatradar;

import java.util.HashMap;
import java.util.List;
import java.util.Map;

/** Theatre pages read in the last few minutes, and the pause after BookMyShow refuses a request. */
final class PageCache {
    static final long FRESH_MS = 5 * 60_000L;
    static final long BLOCK_PAUSE_MS = 5 * 60_000L;
    private static final int MAX_PAGES = 20;

    static final class Page {
        final long at;
        final String readAt;
        final List<Show> shows;

        Page(long at, String readAt, List<Show> shows) {
            this.at = at;
            this.readAt = readAt;
            this.shows = shows;
        }

        boolean fresh(long now) {
            return now - at < FRESH_MS;
        }
    }

    private static final Map<String, Page> pages = new HashMap<>();
    private static long blockedUntil;

    private PageCache() {}

    static synchronized Page get(String url) {
        return pages.get(url);
    }

    static synchronized void remember(String url, Page page) {
        if (pages.size() >= MAX_PAGES) pages.clear();
        pages.put(url, page);
        blockedUntil = 0;
    }

    static synchronized void noteBlocked(long now) {
        blockedUntil = now + BLOCK_PAUSE_MS;
    }

    static synchronized boolean pausing(long now) {
        return now < blockedUntil;
    }

    static synchronized void clear() {
        pages.clear();
        blockedUntil = 0;
    }
}
