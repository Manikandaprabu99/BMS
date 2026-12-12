package io.github.manikandaprabu99.seatradar;

import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.regex.Pattern;
import org.json.JSONObject;

/** The cinema whose BookMyShow page the radar reads. */
final class Theatre {
    static final Theatre DEFAULT = new Theatre("chennai", "cinepolis-bsr-mall-omr-thoraipakkam", "CBMC",
            "Cinepolis: BSR Mall, OMR, Thoraipakkam");
    private static final Pattern CITY = Pattern.compile("[a-z0-9-]{2,60}");
    private static final Pattern SLUG = Pattern.compile("[a-z0-9-]{2,120}");
    private static final Pattern CODE = Pattern.compile("[A-Za-z0-9]{2,12}");

    final String city;
    final String slug;
    final String code;
    final String name;

    Theatre(String city, String slug, String code, String name) {
        this.city = city;
        this.slug = slug;
        this.code = code;
        this.name = name;
    }

    /** Null when these parts make a theatre page link, else what to fix. */
    static String problem(String city, String slug, String code, String name) {
        if (city == null || slug == null || code == null || !CITY.matcher(city).matches()
                || !SLUG.matcher(slug).matches() || !CODE.matcher(code).matches()) {
            return "Paste the theatre's BookMyShow link (in.bookmyshow.com/cinemas/…/buytickets/…).";
        }
        if (name == null || name.trim().isEmpty() || name.length() > 80) return "Give the theatre a short name.";
        return null;
    }

    String url(LocalDate day) {
        return "https://in.bookmyshow.com/cinemas/" + city + "/" + slug + "/buytickets/" + code + "/"
                + day.format(DateTimeFormatter.BASIC_ISO_DATE);
    }

    JSONObject toJson() {
        return Json.of("city", city, "slug", slug, "code", code, "name", name);
    }

    static Theatre fromJson(JSONObject j) {
        if (j == null) return null;
        String city = j.optString("city"), slug = j.optString("slug"), code = j.optString("code");
        String name = j.optString("name");
        return problem(city, slug, code, name) == null ? new Theatre(city, slug, code, name.trim()) : null;
    }
}
