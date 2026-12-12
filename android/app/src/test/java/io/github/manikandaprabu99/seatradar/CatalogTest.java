package io.github.manikandaprabu99.seatradar;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.time.LocalDate;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

public class CatalogTest {
    private static final List<Show> ALL = BmsParser.parse(Fixture.page(Fixture.DAY), Fixture.URL, "");

    @Test
    public void groupsShowsByMovieForThePicker() throws Exception {
        JSONArray movies = Catalog.movies(ALL, "2026-12-13", "202612131200");
        assertEquals(2, movies.length());
        assertEquals("Avatar", movies.getJSONObject(0).getString("name"));
        JSONObject kaantha = movies.getJSONObject(1);
        assertEquals("Kaantha", kaantha.getString("name"));
        assertEquals("[\"Tamil\",\"Telugu\"]", kaantha.getJSONArray("languages").toString());
        JSONArray shows = kaantha.getJSONArray("shows");
        assertEquals(3, shows.length());
        assertEquals("10:30 AM", shows.getJSONObject(0).getString("time"));
        assertTrue(shows.getJSONObject(0).getBoolean("closed"));
        assertEquals("Telugu", shows.getJSONObject(1).getString("language"));
        assertFalse(shows.getJSONObject(2).getBoolean("closed"));
        assertEquals(2, shows.getJSONObject(2).getJSONArray("categories").length());
    }

    @Test
    public void ignoresShowsFromAnotherDay() {
        assertEquals(0, Catalog.movies(ALL, "2026-12-14", "202612120000").length());
    }

    @Test
    public void buildsTheatreLinksAndChecksThem() {
        assertEquals("https://in.bookmyshow.com/cinemas/chennai/cinepolis-bsr-mall-omr-thoraipakkam/buytickets/CBMC/20261213",
                Theatre.DEFAULT.url(LocalDate.of(2026, 12, 13)));
        assertNull(Theatre.problem("chennai", "pvr-grand-galada", "PVGG", "PVR Grand Galada"));
        assertTrue(Theatre.problem("chennai", "x/../y", "PVGG", "PVR") != null);
        assertTrue(Theatre.problem("chennai", "pvr", "PV GG", "PVR") != null);
        assertTrue(Theatre.problem("chennai", "pvr", "PVGG", " ") != null);
        assertEquals("PVR", Theatre.fromJson(new Theatre("a1", "pvr", "PVGG", " PVR ").toJson()).name);
        assertNull(Theatre.fromJson(new JSONObject()));
    }

    @Test
    public void opensOnlyBookMyShowAndGitHub() {
        assertTrue(Links.allowed("https://in.bookmyshow.com/cinemas/chennai/x/buytickets/CBMC/20261213"));
        assertTrue(Links.allowed("https://github.com/owner/repo/releases/latest"));
        assertFalse(Links.allowed("http://in.bookmyshow.com/"));
        assertFalse(Links.allowed("https://bookmyshow.com.evil.example/"));
        assertFalse(Links.allowed("javascript:alert(1)"));
        assertFalse(Links.allowed(null));
    }

    @Test
    public void cachesPagesAndPausesAfterABlock() {
        PageCache.clear();
        PageCache.Page page = new PageCache.Page(1_000, "12:00", ALL);
        PageCache.remember("u", page);
        assertEquals(page, PageCache.get("u"));
        assertTrue(page.fresh(1_000 + PageCache.FRESH_MS - 1));
        assertFalse(page.fresh(1_000 + PageCache.FRESH_MS));
        assertFalse(PageCache.pausing(5_000));
        PageCache.noteBlocked(5_000);
        assertTrue(PageCache.pausing(5_000 + PageCache.BLOCK_PAUSE_MS - 1));
        assertFalse(PageCache.pausing(5_000 + PageCache.BLOCK_PAUSE_MS));
        PageCache.clear();
    }
}
