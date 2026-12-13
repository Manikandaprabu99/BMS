package io.github.manikandaprabu99.seatradar;

import static org.junit.Assert.assertEquals;

import java.util.HashSet;
import java.util.Set;
import org.junit.Test;

public class AppearanceTest {
    @Test
    public void reelBeatKeepsTheFirstLauncherNames() {
        assertEquals(".IconLime", Appearance.alias("reel", "lime"));
        assertEquals(".IconMono", Appearance.alias("reel", "mono"));
    }

    @Test
    public void otherDesignsNameTheirOwnEntries() {
        assertEquals(".IconFilmSky", Appearance.alias("film", "sky"));
        assertEquals(".IconTicketRose", Appearance.alias("ticket", "rose"));
    }

    @Test
    public void everyDesignAndColourHasItsOwnEntry() {
        Set<String> names = new HashSet<>();
        for (String design : Appearance.DESIGNS) {
            for (String icon : Appearance.ICONS) names.add(Appearance.alias(design, icon));
        }
        assertEquals(Appearance.DESIGNS.size() * Appearance.ICONS.size(), names.size());
    }

    @Test
    public void everyDesignHasANotificationIcon() {
        assertEquals(Appearance.DESIGNS.size(), Appearance.STAT_ICONS.length);
        Set<Integer> ids = new HashSet<>();
        for (int id : Appearance.STAT_ICONS) ids.add(id);
        assertEquals(Appearance.STAT_ICONS.length, ids.size());
    }
}
