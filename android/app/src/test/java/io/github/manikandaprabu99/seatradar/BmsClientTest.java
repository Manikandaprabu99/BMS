package io.github.manikandaprabu99.seatradar;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class BmsClientTest {
    private static Throwable thrownAt(String className) {
        Throwable t = new SecurityException("ConnectivityService");
        t.setStackTrace(new StackTraceElement[] {
            new StackTraceElement("android.os.Parcel", "readException", "Parcel.java", 1),
            new StackTraceElement(className, "getDefaultNetwork", "X.java", 1),
        });
        return t;
    }

    @Test
    public void spotsCrashesInsideTheBuiltInEngine() {
        assertTrue(BmsClient.fromEngine(thrownAt("android.net.connectivity.org.chromium.net.NetworkChangeNotifierAutoDetect")));
        assertTrue(BmsClient.fromEngine(new RuntimeException("wrapped", thrownAt("android.net.http.HttpEngine"))));
    }

    @Test
    public void leavesWebViewAndAppCrashesAlone() {
        assertFalse(BmsClient.fromEngine(thrownAt("org.chromium.net.NetworkChangeNotifier")));
        assertFalse(BmsClient.fromEngine(thrownAt("io.github.manikandaprabu99.seatradar.BmsParser")));
    }

    @Test
    public void blocksAreKnownFromTheStatusAlone() {
        for (int status : new int[] {403, 429, 503}) assertTrue(BmsParser.blocked(status, null));
        for (int status : new int[] {200, 404, 500}) assertFalse(BmsParser.blocked(status, null));
    }
}
