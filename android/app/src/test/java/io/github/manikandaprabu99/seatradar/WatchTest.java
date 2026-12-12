package io.github.manikandaprabu99.seatradar;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

public class WatchTest {
    private static final List<Show> ALL = BmsParser.parse(Fixture.page(Fixture.DAY), Fixture.URL, "");
    private static final LocalDate TODAY = LocalDate.of(2026, 12, 12);

    private static Watch watch(String movie, String language, double min, double max) {
        return new Watch(movie, language, "2026-12-13", min, max, 1L);
    }

    private static List<String> times(List<Show> shows) {
        List<String> out = new ArrayList<>();
        for (Show s : shows) out.add(s.time + "@" + s.screen);
        return out;
    }

    @Test
    public void selectsOneEntryPerShowInTimeOrder() {
        Watch w = watch("Kaantha", "", 50, 70);
        List<Show> shows = w.select(BmsParser.filter(ALL, w.movie), "202612120000");
        assertEquals(Arrays.asList("10:30 AM@Screen 1", "01:30 PM@Screen 3", "07:00 PM@Screen 2"), times(shows));
    }

    @Test
    public void dropsClosedShowsOtherDaysAndOtherLanguages() {
        Watch tamil = watch("Kaantha", "tamil", 50, 70);
        assertEquals(Arrays.asList("07:00 PM@Screen 2"),
                times(tamil.select(BmsParser.filter(ALL, "Kaantha"), "202612131200")));
        Watch otherDay = new Watch("Kaantha", "", "2026-12-14", 50, 70, 1L);
        assertTrue(otherDay.select(ALL, "202612120000").isEmpty());
    }

    @Test
    public void knowsWhenEveryShowOfTheDayHasClosed() {
        List<Show> kaantha = BmsParser.filter(ALL, "Kaantha");
        Watch any = watch("Kaantha", "", 50, 70);
        assertFalse(any.dayOver(kaantha, "202612131200"));
        assertTrue(any.dayOver(kaantha, "202612132359"));
        assertTrue(watch("Kaantha", "tamil", 50, 70).dayOver(kaantha, "202612131890"));
        assertFalse(watch("Kaantha", "telugu", 50, 70).dayOver(kaantha, "202612131200"));
        assertFalse(new Watch("Kaantha", "", "2026-12-14", 50, 70, 1L).dayOver(kaantha, "202612150000"));
    }

    @Test
    public void pricesShowsLikeTheFlaskApp() {
        List<Show> shows = watch("Kaantha", "", 50, 70).select(ALL, "202612120000");
        Show morning = shows.get(1), telugu = shows.get(2), evening = shows.get(3);
        assertEquals("10:30 AM", morning.time);
        assertTrue(morning.matching(50, 70));
        assertEquals(60, morning.pick(50, 70).price, 0);
        assertEquals("Silver", morning.pick(50, 70).name);
        assertFalse(evening.matching(50, 70));
        assertTrue(evening.available());
        assertEquals(190, evening.pick(50, 70).price, 0);
        assertFalse(telugu.available());
        assertEquals(60, telugu.pick(50, 70).price, 0);
        assertTrue(evening.matching(150, 200));
    }

    @Test
    public void showJsonCarriesWhatTheScreenNeeds() throws Exception {
        Show morning = BmsParser.filter(ALL, "Kaantha").get(0);
        JSONObject j = morning.toJson(50, 70);
        assertEquals("202612131030|Screen 1|Kaantha", j.getString("key"));
        assertEquals("Silver", j.getString("tier"));
        assertEquals(60, j.getDouble("price"), 0);
        assertTrue(j.getBoolean("matching"));
        JSONArray cats = j.getJSONArray("categories");
        assertEquals(2, cats.length());
        assertEquals("Gold", cats.getJSONObject(1).getString("name"));
    }

    @Test
    public void validatesNewWatches() {
        assertNull(Watch.problem("Kaantha", "Tamil", "2026-12-13", 50.0, 70.0, TODAY));
        assertNull(Watch.problem("Kaantha", "", "2026-12-12", 0.0, 0.0, TODAY));
        assertNotNull(Watch.problem(" ", "", "2026-12-13", 50.0, 70.0, TODAY));
        assertEquals("Type the movie name in English letters, as BookMyShow shows it.",
                Watch.problem("காந்தா", "", "2026-12-13", 50.0, 70.0, TODAY));
        assertEquals("Pick a day.", Watch.problem("Kaantha", "", "13-12-2026", 50.0, 70.0, TODAY));
        assertNotNull(Watch.problem("Kaantha", "", "2026-12-11", 50.0, 70.0, TODAY));
        assertNull(Watch.problem("Kaantha", "", "2026-12-25", 50.0, 70.0, TODAY));
        assertNotNull(Watch.problem("Kaantha", "", "2026-12-26", 50.0, 70.0, TODAY));
        assertNotNull(Watch.problem("Kaantha", "", "2026-12-13", 80.0, 70.0, TODAY));
        assertNotNull(Watch.problem("Kaantha", "", "2026-12-13", -1.0, 70.0, TODAY));
        assertNotNull(Watch.problem("Kaantha", "", "2026-12-13", Double.NaN, 70.0, TODAY));
        assertNotNull(Watch.problem("Kaantha", "", "2026-12-13", 50.0, null, TODAY));
        assertNotNull(Watch.problem("Kaantha", "", "2026-12-13", 50.0, Double.POSITIVE_INFINITY, TODAY));
    }

    @Test
    public void roundTripsThroughJson() {
        Watch w = new Watch("Kaantha", "Tamil", "2026-12-13", 50, 70.5, 42L);
        Watch back = Watch.fromJson(w.toJson());
        assertEquals("Kaantha", back.movie);
        assertEquals("Tamil", back.language);
        assertEquals("2026-12-13", back.date);
        assertEquals(50, back.min, 0);
        assertEquals(70.5, back.max, 0);
        assertEquals(42L, back.started);
        assertEquals("₹50–70", watch("K", "", 50, 70).band());
        assertNull(Watch.fromJson(new JSONObject()));
    }
}
