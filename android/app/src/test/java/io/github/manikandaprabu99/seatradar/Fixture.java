package io.github.manikandaprabu99.seatradar;

import java.util.Locale;

/** A theatre page shaped like BookMyShow's: three Kaantha Tamil shows (one listed twice), Telugu, Avatar. */
final class Fixture {
    static final String DAY = "20261213";
    static final String URL = "https://in.bookmyshow.com/cinemas/chennai/x/buytickets/CBMC/" + DAY;

    private Fixture() {}

    static String show(String stamp, String time, String screen, String[][] cats) {
        StringBuilder c = new StringBuilder();
        for (String[] x : cats) {
            if (c.length() > 0) c.append(',');
            c.append(String.format("{\"PriceDesc\":\"%s\",\"CurPrice\":\"%s\",\"AvailStatus\":\"%s\"}", x[0], x[1], x[2]));
        }
        String cutoff = stamp.substring(0, 8) + String.format(Locale.ROOT, "%04d", Integer.parseInt(stamp.substring(8)) - 15);
        return String.format("{\"ShowDateTime\":\"%s\",\"ShowTime\":\"%s\",\"ScreenName\":\"%s\","
                + "\"CutOffDateTime\":\"%s\",\"Categories\":[%s]}", stamp, time, screen, cutoff, c);
    }

    static String page(String d) {
        String[][] tamilMorning = {{"Silver", "60.00", "1"}, {"Gold", "190.00", "1"}};
        String[][] tamilEvening = {{"Silver", "60.00", "0"}, {"Gold", "190.00", "1"}};
        String[][] telugu = {{"Silver", "60.00", "0"}, {"Gold", "190.00", "0"}};
        return "<html><script>{\"EventTitle\":\"Kaantha\",\"EventName\":\"Kaantha - Tamil\",\"ShowTimes\":["
                + show(d + "1030", "10:30 AM", "Screen 1", tamilMorning) + ","
                + show(d + "1900", "07:00 PM", "Screen 2", tamilEvening) + ","
                + show(d + "1900", "07:00 PM", "Screen 2", tamilEvening)
                + "]},{\"EventTitle\":\"Kaantha\",\"EventName\":\"Kaantha - Telugu\",\"ShowTimes\":["
                + show(d + "1330", "01:30 PM", "Screen 3", telugu)
                + "]},{\"EventTitle\":\"Avatar\",\"EventName\":\"Avatar - English\",\"ShowTimes\":["
                + show(d + "0900", "09:00 AM", "IMAX", new String[][] {{"Recliner", "350.00", "1"}})
                + "]}</script></html>";
    }
}
