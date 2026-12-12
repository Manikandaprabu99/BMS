package io.github.manikandaprabu99.seatradar;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.TreeSet;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Reads the shows out of a BookMyShow theatre page (the Flask app's parse_shows). */
final class BmsParser {
    static final String SHOW_START = "{\"ShowDateTime\":\"";
    private static final String[] BLOCK_MARKERS = {"you have been blocked", "Just a moment", "Attention Required"};
    private static final Pattern TITLE = Pattern.compile("\"EventTitle\":\"([^\"]+)\"");
    private static final Pattern NAME = Pattern.compile("\"EventName\":\"([^\"]+)\"");
    private static final Pattern STAMP = field("ShowDateTime");
    private static final Pattern TIME = field("ShowTime");
    private static final Pattern SCREEN = field("ScreenName");
    private static final Pattern CUTOFF = field("CutOffDateTime");
    private static final Pattern PRICE = field("CurPrice");
    private static final Pattern DESC = field("PriceDesc");
    private static final Pattern AVAIL = field("AvailStatus");
    private static final Pattern CATEGORIES = Pattern.compile("\"Categories\":\\[(.*?)\\]", Pattern.DOTALL);
    private static final Pattern OBJECT = Pattern.compile("\\{[^{}]*\\}");
    private static final Pattern NOT_ALNUM = Pattern.compile("[^a-z0-9]");
    private static final Pattern ESCAPE = Pattern.compile("\\\\(?:u([0-9a-fA-F]{4})|([\\\\/\"]))");

    private BmsParser() {}

    private static Pattern field(String key) {
        return Pattern.compile("\"" + key + "\":\"([^\"]*)\"");
    }

    static boolean blocked(int status, String body) {
        if (status == 403 || status == 429 || status == 503) return true;
        if (body == null || body.contains(SHOW_START)) return false;
        for (String marker : BLOCK_MARKERS) {
            if (body.contains(marker)) return true;
        }
        return false;
    }

    static String norm(String text) {
        return NOT_ALNUM.matcher(text.toLowerCase(Locale.ROOT)).replaceAll("");
    }

    static int count(String html) {
        int n = 0;
        for (int i = html.indexOf(SHOW_START); i >= 0; i = html.indexOf(SHOW_START, i + 1)) n++;
        return n;
    }

    static Set<String> titles(String html) {
        Set<String> out = new TreeSet<>(String.CASE_INSENSITIVE_ORDER);
        Matcher m = TITLE.matcher(html);
        while (m.find()) {
            String title = unescape(m.group(1)).trim();
            if (!title.isEmpty()) out.add(title);
        }
        return out;
    }

    static List<Show> parse(String html, String url, String movieFilter) {
        return filter(parseAll(html, url), movieFilter);
    }

    static List<Show> filter(List<Show> shows, String movieFilter) {
        if (movieFilter == null || movieFilter.isEmpty()) return shows;
        String wanted = norm(movieFilter);
        if (wanted.isEmpty()) return Collections.emptyList(); // must not match every movie
        List<Show> out = new ArrayList<>();
        for (Show s : shows) {
            if (matches(wanted, s)) out.add(s);
        }
        return out;
    }

    // Part of the title, or the whole title plus language/format words ("Ramayana Tamil", "Ramayana 3D").
    static boolean matches(String wanted, Show s) {
        String title = norm(s.movie);
        if (title.contains(wanted)) return true;
        return !title.isEmpty() && wanted.contains(title)
                && (norm(s.eventName).contains(wanted) || norm(s.movie + " " + s.language).contains(wanted));
    }

    private static List<Show> parseAll(String html, String url) {
        Marks titles = new Marks(TITLE, html);
        Marks names = new Marks(NAME, html);
        List<Integer> starts = new ArrayList<>();
        for (int i = html.indexOf(SHOW_START); i >= 0; i = html.indexOf(SHOW_START, i + 1)) starts.add(i);

        List<Show> shows = new ArrayList<>();
        for (int i = 0; i < starts.size(); i++) {
            int start = starts.get(i);
            String movie = unescape(titles.before(start)).trim();
            if (movie.isEmpty()) movie = "Unknown";
            String eventName = unescape(names.before(start));
            int dash = eventName.lastIndexOf(" - ");
            String language = dash >= 0 ? eventName.substring(dash + 3).trim() : "";
            String chunk = html.substring(start, i + 1 < starts.size() ? starts.get(i + 1) : html.length());
            String stamp = find(STAMP, chunk);
            Matcher cats = CATEGORIES.matcher(chunk);
            if (stamp.length() < 12 || !cats.find()) continue;

            List<Category> categories = new ArrayList<>();
            Matcher obj = OBJECT.matcher(cats.group(1));
            while (obj.find()) {
                String o = obj.group();
                double price;
                try {
                    price = Double.parseDouble(find(PRICE, o));
                } catch (NumberFormatException e) {
                    continue;
                }
                if (Double.isNaN(price) || Double.isInfinite(price)) continue;
                String name = unescape(find(DESC, o));
                String avail = find(AVAIL, o);
                categories.add(new Category(name.isEmpty() ? "Seat" : name, price,
                        !avail.isEmpty() && !avail.equals("0")));
            }
            if (categories.isEmpty()) continue;

            String time = unescape(find(TIME, chunk));
            shows.add(new Show(movie, eventName, language,
                    stamp.substring(0, 4) + "-" + stamp.substring(4, 6) + "-" + stamp.substring(6, 8),
                    time.isEmpty() ? stamp.substring(8, 10) + ":" + stamp.substring(10, 12) : time,
                    unescape(find(SCREEN, chunk)), find(CUTOFF, chunk), stamp, url, categories));
        }
        return shows;
    }

    private static String find(Pattern p, String text) {
        Matcher m = p.matcher(text);
        return m.find() ? m.group(1) : "";
    }

    static String unescape(String s) {
        if (s.indexOf('\\') < 0) return s;
        Matcher m = ESCAPE.matcher(s);
        StringBuffer out = new StringBuffer();
        while (m.find()) {
            String rep = m.group(1) != null ? String.valueOf((char) Integer.parseInt(m.group(1), 16)) : m.group(2);
            m.appendReplacement(out, Matcher.quoteReplacement(rep));
        }
        m.appendTail(out);
        return out.toString();
    }

    /** Where each match of a pattern starts, to find the one just before a show. */
    private static final class Marks {
        private final List<Integer> at = new ArrayList<>();
        private final List<String> values = new ArrayList<>();

        Marks(Pattern p, String html) {
            Matcher m = p.matcher(html);
            while (m.find()) {
                at.add(m.start());
                values.add(m.group(1));
            }
        }

        String before(int pos) {
            int i = Collections.binarySearch(at, pos);
            int last = (i >= 0 ? i : -i - 1) - 1;
            return last >= 0 ? values.get(last) : "";
        }
    }
}
