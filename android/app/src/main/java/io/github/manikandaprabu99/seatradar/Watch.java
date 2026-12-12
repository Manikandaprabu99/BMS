package io.github.manikandaprabu99.seatradar;

import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.json.JSONObject;

/** What the user asked the radar to find. */
final class Watch {
    static final double MAX_PRICE = 100_000;
    static final int MAX_DAYS_AHEAD = 13;

    final String movie;
    final String language;
    final String date;
    final double min;
    final double max;
    final long started;

    Watch(String movie, String language, String date, double min, double max, long started) {
        this.movie = movie;
        this.language = language;
        this.date = date;
        this.min = min;
        this.max = max;
        this.started = started;
    }

    /** Null when a watch can start, else what to fix. */
    static String problem(String movie, String language, String date, Double min, Double max, LocalDate today) {
        if (movie == null || movie.trim().isEmpty()) return "Enter a movie name.";
        if (movie.length() > 80 || (language != null && language.length() > 40)) return "That name is too long.";
        if (BmsParser.norm(movie).isEmpty()) {
            return "Type the movie name in English letters, as BookMyShow shows it.";
        }
        LocalDate day;
        try {
            day = LocalDate.parse(date == null ? "" : date);
        } catch (DateTimeParseException e) {
            return "Pick a day.";
        }
        if (day.isBefore(today) || day.isAfter(today.plusDays(MAX_DAYS_AHEAD))) {
            return "Pick a date from today up to two weeks ahead.";
        }
        if (min == null || max == null || !(min >= 0) || !(max >= min) || max > MAX_PRICE) {
            return "Min price must be 0 or more and not above max price.";
        }
        return null;
    }

    /** This watch's bookable shows on its day, one per show, in show-time order. */
    List<Show> select(List<Show> shows, String nowStamp) {
        Map<String, Show> found = new LinkedHashMap<>();
        for (Show s : shows) {
            if (s.closed(nowStamp)) continue;
            if (!s.date.equals(date)) continue; // BookMyShow redirects a day without shows to today
            if (!language.isEmpty() && !language.equalsIgnoreCase(s.language)) continue;
            if (!found.containsKey(s.key())) found.put(s.key(), s);
        }
        List<Show> out = new ArrayList<>(found.values());
        out.sort(Comparator.comparing((Show s) -> s.stamp));
        return out;
    }

    /** True when the day lists shows for this watch and every one of them has stopped selling. */
    boolean dayOver(List<Show> shows, String nowStamp) {
        boolean any = false;
        for (Show s : shows) {
            if (!s.date.equals(date)) continue;
            if (!language.isEmpty() && !language.equalsIgnoreCase(s.language)) continue;
            if (!s.closed(nowStamp)) return false;
            any = true;
        }
        return any;
    }

    String band() {
        return "₹" + whole(min) + "–" + whole(max);
    }

    static String whole(double value) {
        return String.format(Locale.ROOT, "%.0f", value);
    }

    JSONObject toJson() {
        return Json.of("movie", movie, "language", language, "date", date, "min", min, "max", max,
                "started", started);
    }

    static Watch fromJson(JSONObject j) {
        if (j == null || j.optString("movie").isEmpty() || j.optString("date").isEmpty()) return null;
        return new Watch(j.optString("movie"), j.optString("language"), j.optString("date"),
                j.optDouble("min", 0), j.optDouble("max", 0), j.optLong("started"));
    }
}
