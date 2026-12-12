package io.github.manikandaprabu99.seatradar;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.Locale;

/** BookMyShow India times are IST, whatever the phone's own time zone. */
final class Ist {
    static final ZoneId ZONE = ZoneId.of("Asia/Kolkata");
    private static final DateTimeFormatter STAMP = DateTimeFormatter.ofPattern("yyyyMMddHHmm", Locale.ROOT);
    private static final DateTimeFormatter CLOCK = DateTimeFormatter.ofPattern("HH:mm", Locale.ROOT);

    private Ist() {}

    static LocalDate today() {
        return LocalDate.now(ZONE);
    }

    static String stamp() {
        return LocalDateTime.now(ZONE).format(STAMP);
    }

    static String clock() {
        return LocalDateTime.now(ZONE).format(CLOCK);
    }
}
