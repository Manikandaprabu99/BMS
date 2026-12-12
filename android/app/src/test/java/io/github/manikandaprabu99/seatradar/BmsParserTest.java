package io.github.manikandaprabu99.seatradar;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import org.junit.Test;

public class BmsParserTest {
    private static final String HTML = Fixture.page(Fixture.DAY);

    private static List<String> keys(List<Show> shows) {
        List<String> out = new ArrayList<>();
        for (Show s : shows) out.add(s.movie + "/" + s.language + "/" + s.time);
        return out;
    }

    @Test
    public void readsEveryShowWithItsFields() {
        List<Show> all = BmsParser.parse(HTML, Fixture.URL, "");
        assertEquals(5, all.size());
        Show first = all.get(0);
        assertEquals("Kaantha", first.movie);
        assertEquals("Kaantha - Tamil", first.eventName);
        assertEquals("Tamil", first.language);
        assertEquals("2026-12-13", first.date);
        assertEquals("10:30 AM", first.time);
        assertEquals("Screen 1", first.screen);
        assertEquals("202612131015", first.cutoff);
        assertEquals("202612131030", first.stamp);
        assertEquals(Fixture.URL, first.url);
        assertEquals(2, first.categories.size());
        assertEquals("Silver", first.categories.get(0).name);
        assertEquals(60.0, first.categories.get(0).price, 0);
        assertTrue(first.categories.get(0).available);
        assertEquals("Avatar", all.get(4).movie);
        assertEquals("English", all.get(4).language);
        assertFalse(all.get(3).available());
    }

    @Test
    public void matchesTheMovieFilterLikeTheFlaskApp() {
        assertEquals(4, BmsParser.parse(HTML, Fixture.URL, "kaantha").size());
        assertEquals(4, BmsParser.parse(HTML, Fixture.URL, "  KAAN tha ").size());
        assertEquals(1, BmsParser.parse(HTML, Fixture.URL, "Avatar").size());
        assertEquals(Arrays.asList("Kaantha/Tamil/10:30 AM", "Kaantha/Tamil/07:00 PM", "Kaantha/Tamil/07:00 PM"),
                keys(BmsParser.parse(HTML, Fixture.URL, "Kaantha Tamil")));
        assertEquals(0, BmsParser.parse(HTML, Fixture.URL, "Tamil").size());
        assertEquals(0, BmsParser.parse(HTML, Fixture.URL, "!!!").size());
        assertEquals(0, BmsParser.parse(HTML, Fixture.URL, "Ramayana").size());
    }

    @Test
    public void spotsBlockPages() {
        assertTrue(BmsParser.blocked(403, ""));
        assertTrue(BmsParser.blocked(429, HTML));
        assertTrue(BmsParser.blocked(503, ""));
        assertTrue(BmsParser.blocked(200, "<title>Just a moment...</title>"));
        assertTrue(BmsParser.blocked(200, "Sorry, you have been blocked"));
        assertFalse(BmsParser.blocked(200, HTML + "Attention Required"));
        assertFalse(BmsParser.blocked(200, HTML));
        assertFalse(BmsParser.blocked(404, "Not found"));
    }

    @Test
    public void skipsBrokenShowsAndPrices() {
        String html = "{\"EventTitle\":\"Kaantha\",\"EventName\":\"Kaantha - Tamil\",\"ShowTimes\":["
                + "{\"ShowDateTime\":\"2026121\",\"Categories\":[{\"PriceDesc\":\"A\",\"CurPrice\":\"60\",\"AvailStatus\":\"1\"}]},"
                + "{\"ShowDateTime\":\"202612131030\",\"Categories\":[{\"PriceDesc\":\"A\",\"CurPrice\":\"\",\"AvailStatus\":\"1\"}]},"
                + "{\"ShowDateTime\":\"202612131400\",\"Categories\":[{\"CurPrice\":\"NaN\"},{\"CurPrice\":\"75.5\",\"AvailStatus\":\"\"}]},"
                + "{\"ShowDateTime\":\"202612131600\"}]}";
        List<Show> shows = BmsParser.parse(html, "u", "");
        assertEquals(1, shows.size());
        Show s = shows.get(0);
        assertEquals("14:00", s.time);
        assertEquals("", s.screen);
        assertEquals("Seat", s.categories.get(0).name);
        assertEquals(75.5, s.categories.get(0).price, 0);
        assertFalse(s.categories.get(0).available);
    }

    @Test
    public void unescapesNamesAndKeepsUnknownTitles() {
        String html = "{\"EventName\":\"Tom \\u0026 Jerry - English\",\"ShowTimes\":["
                + Fixture.show("202612131030", "10:30 AM", "Audi 1\\/2", new String[][] {{"Club \\u0026 Co", "99", "2"}}) + "]}";
        Show s = BmsParser.parse(html, "u", "").get(0);
        assertEquals("Unknown", s.movie);
        assertEquals("Tom & Jerry - English", s.eventName);
        assertEquals("English", s.language);
        assertEquals("Audi 1/2", s.screen);
        assertEquals("Club & Co", s.categories.get(0).name);
        assertTrue(s.categories.get(0).available);
        assertEquals(1, BmsParser.parse(html, "u", "Unknown").size());
    }

    @Test
    public void countsShowsAndListsTitles() {
        assertEquals(5, BmsParser.count(HTML));
        assertEquals(Arrays.asList("Avatar", "Kaantha"), new ArrayList<>(BmsParser.titles(HTML)));
        assertEquals("kaanthatamil", BmsParser.norm("Kaantha (Tamil)!"));
    }
}
