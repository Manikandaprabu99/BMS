package io.github.manikandaprabu99.seatradar;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.nio.charset.StandardCharsets;

/** Reads a theatre page the way a desktop browser asks for it; no login, no cookies. */
final class BmsClient {
    static final String USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
            + "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
    private static final int TIMEOUT_MS = 20_000;
    private static final int MAX_BYTES = 8 << 20;

    /** BookMyShow refused the request (a block page or HTTP 403/429/503). */
    static final class Blocked extends IOException {
        Blocked(String message) {
            super(message);
        }
    }

    private BmsClient() {}

    static String fetch(String url) throws IOException {
        HttpURLConnection c = (HttpURLConnection) URI.create(url).toURL().openConnection();
        try {
            c.setConnectTimeout(TIMEOUT_MS);
            c.setReadTimeout(TIMEOUT_MS);
            c.setRequestProperty("User-Agent", USER_AGENT);
            c.setRequestProperty("Accept", "*/*");
            int status = c.getResponseCode();
            InputStream in = status >= 400 ? c.getErrorStream() : c.getInputStream();
            String body = in == null ? "" : read(in);
            if (BmsParser.blocked(status, body)) throw new Blocked("HTTP " + status);
            if (status >= 400) throw new IOException("HTTP " + status);
            return body;
        } finally {
            c.disconnect();
        }
    }

    private static String read(InputStream in) throws IOException {
        try (InputStream s = in) {
            ByteArrayOutputStream out = new ByteArrayOutputStream(1 << 16);
            byte[] buf = new byte[1 << 14];
            int n;
            while ((n = s.read(buf)) > 0) {
                if (out.size() + n > MAX_BYTES) throw new IOException("Page too large");
                out.write(buf, 0, n);
            }
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        }
    }
}
