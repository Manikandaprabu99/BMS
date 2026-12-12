package io.github.manikandaprabu99.seatradar;

import java.util.Collections;
import java.util.List;
import org.json.JSONObject;

/** One show on a theatre page. */
final class Show {
    final String movie;
    final String eventName;
    final String language;
    final String date;
    final String time;
    final String screen;
    final String cutoff;
    final String stamp;
    final String url;
    final List<Category> categories;

    Show(String movie, String eventName, String language, String date, String time, String screen,
            String cutoff, String stamp, String url, List<Category> categories) {
        this.movie = movie;
        this.eventName = eventName;
        this.language = language;
        this.date = date;
        this.time = time;
        this.screen = screen;
        this.cutoff = cutoff;
        this.stamp = stamp;
        this.url = url;
        this.categories = Collections.unmodifiableList(categories);
    }

    String key() {
        return stamp + "|" + screen + "|" + movie;
    }

    boolean closed(String nowStamp) {
        return !cutoff.isEmpty() && cutoff.compareTo(nowStamp) < 0;
    }

    boolean available() {
        for (Category c : categories) {
            if (c.available) return true;
        }
        return false;
    }

    boolean matching(double low, double high) {
        for (Category c : categories) {
            if (c.available && c.price >= low && c.price <= high) return true;
        }
        return false;
    }

    // Cheapest open seat in the band, else cheapest open seat, else cheapest listed seat.
    Category pick(double low, double high) {
        Category band = null, open = null, any = null;
        for (Category c : categories) {
            if (any == null || c.price < any.price) any = c;
            if (!c.available) continue;
            if (open == null || c.price < open.price) open = c;
            if (c.price >= low && c.price <= high && (band == null || c.price < band.price)) band = c;
        }
        return band != null ? band : open != null ? open : any;
    }

    JSONObject toJson(double low, double high) {
        Category tier = pick(low, high);
        return Json.of("key", key(), "movie", movie, "language", language, "date", date,
                "time", time, "screen", screen, "stamp", stamp, "url", url,
                "price", tier.price, "tier", tier.name, "available", available(),
                "matching", matching(low, high), "categories", Category.toJson(categories));
    }
}
