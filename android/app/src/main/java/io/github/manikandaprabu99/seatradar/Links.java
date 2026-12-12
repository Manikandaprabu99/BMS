package io.github.manikandaprabu99.seatradar;

import java.net.URI;
import java.net.URISyntaxException;

/** The only sites the app opens in the browser. */
final class Links {
    private Links() {}

    static boolean allowed(String url) {
        if (url == null) return false;
        try {
            URI u = new URI(url);
            String host = u.getHost();
            return "https".equals(u.getScheme()) && host != null
                    && (host.equals("bookmyshow.com") || host.endsWith(".bookmyshow.com") || host.equals("github.com"));
        } catch (URISyntaxException e) {
            return false;
        }
    }
}
