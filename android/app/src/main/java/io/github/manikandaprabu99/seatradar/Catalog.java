package io.github.manikandaprabu99.seatradar;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import org.json.JSONArray;

/** The movies and show times on one day's theatre page, for the picker. */
final class Catalog {
    private Catalog() {}

    private static final class Movie {
        final String name;
        final Set<String> languages = new LinkedHashSet<>();
        final Map<String, Show> shows = new LinkedHashMap<>();

        Movie(String name) {
            this.name = name;
        }
    }

    static JSONArray movies(List<Show> shows, String date, String nowStamp) {
        Map<String, Movie> byName = new LinkedHashMap<>();
        for (Show s : shows) {
            if (!s.date.equals(date)) continue;
            Movie m = byName.get(s.movie);
            if (m == null) byName.put(s.movie, m = new Movie(s.movie));
            if (!s.language.isEmpty()) m.languages.add(s.language);
            String slot = s.stamp + "|" + s.screen;
            if (!m.shows.containsKey(slot)) m.shows.put(slot, s);
        }
        List<Movie> list = new ArrayList<>(byName.values());
        list.sort(Comparator.comparing((Movie m) -> m.name.toLowerCase(Locale.ROOT)));

        JSONArray out = new JSONArray();
        for (Movie m : list) {
            List<Show> ordered = new ArrayList<>(m.shows.values());
            ordered.sort(Comparator.comparing((Show s) -> s.stamp));
            JSONArray js = new JSONArray();
            for (Show s : ordered) {
                js.put(Json.of("time", s.time, "stamp", s.stamp, "screen", s.screen, "language", s.language,
                        "closed", s.closed(nowStamp), "categories", Category.toJson(s.categories)));
            }
            out.put(Json.of("name", m.name, "languages", new JSONArray(m.languages), "shows", js));
        }
        return out;
    }
}
