package io.github.manikandaprabu99.seatradar;

import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import java.util.Arrays;
import java.util.List;
import java.util.regex.Pattern;

/** The colour theme picked in the app: which launcher icon shows and the notification accent. */
final class Appearance {
    // One launcher activity-alias per preset theme, named ".Icon" + Name in AndroidManifest.xml.
    static final List<String> ICONS =
            Arrays.asList("lime", "mint", "aqua", "sky", "blue", "violet", "orchid", "rose", "mono");
    static final String DEFAULT_ICON = "lime";
    private static final int DEFAULT_ACCENT = 0xFFC6F432;
    private static final Pattern HEX = Pattern.compile("#[0-9a-fA-F]{6}");

    private Appearance() {}

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences("appearance", Context.MODE_PRIVATE);
    }

    static boolean save(Context ctx, String icon, String accent) {
        if (icon == null || !ICONS.contains(icon) || accent == null || !HEX.matcher(accent).matches()) return false;
        int color = 0xFF000000 | Integer.parseInt(accent.substring(1), 16);
        prefs(ctx).edit().putString("icon", icon).putInt("accent", color).apply();
        return true;
    }

    static int accent(Context ctx) {
        return prefs(ctx).getInt("accent", DEFAULT_ACCENT);
    }

    /** Shows the launcher icon for the picked theme; called when the app leaves the screen. */
    static void applyIcon(Context ctx) {
        String want = prefs(ctx).getString("icon", DEFAULT_ICON);
        if (!ICONS.contains(want)) return;
        PackageManager pm = ctx.getPackageManager();
        try {
            // Enable the new icon before hiding the others, so the launcher always has an entry.
            set(pm, ctx, want, true);
            for (String name : ICONS) {
                if (!name.equals(want)) set(pm, ctx, name, false);
            }
        } catch (RuntimeException e) {
            // the system refused or an alias is missing; keep the icon it has
        }
    }

    private static void set(PackageManager pm, Context ctx, String name, boolean on) {
        ComponentName alias = new ComponentName(ctx, MainActivity.class.getPackage().getName() + ".Icon"
                + Character.toUpperCase(name.charAt(0)) + name.substring(1));
        int now = pm.getComponentEnabledSetting(alias);
        boolean enabled = now == PackageManager.COMPONENT_ENABLED_STATE_DEFAULT
                ? name.equals(DEFAULT_ICON)
                : now == PackageManager.COMPONENT_ENABLED_STATE_ENABLED;
        if (enabled == on) return;
        pm.setComponentEnabledSetting(alias, on
                ? PackageManager.COMPONENT_ENABLED_STATE_ENABLED
                : PackageManager.COMPONENT_ENABLED_STATE_DISABLED, PackageManager.DONT_KILL_APP);
    }
}
