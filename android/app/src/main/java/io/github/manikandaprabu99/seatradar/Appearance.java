package io.github.manikandaprabu99.seatradar;

import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import java.util.Arrays;
import java.util.List;
import java.util.regex.Pattern;

/** The look picked in the app: which launcher icon shows, the notification icon and its accent. */
final class Appearance {
    // Icon colours and designs, in the order of ICON_COLORS in palette.js and GLYPHS in glyph.js.
    static final List<String> ICONS = Arrays.asList("lime", "mint", "aqua", "sky", "blue", "violet", "orchid",
            "rose", "coral", "amber", "gold", "mono", "red", "cobalt");
    static final List<String> DESIGNS = Arrays.asList("reel", "film", "clapper", "strip", "ticket", "radar",
            "seats", "dot", "popcorn", "chair", "bell", "glasses");
    static final int[] STAT_ICONS = {R.drawable.ic_stat_reel, R.drawable.ic_stat_film, R.drawable.ic_stat_clapper,
            R.drawable.ic_stat_strip, R.drawable.ic_stat_ticket, R.drawable.ic_stat_radar, R.drawable.ic_stat_seats,
            R.drawable.ic_stat_dot, R.drawable.ic_stat_popcorn, R.drawable.ic_stat_chair, R.drawable.ic_stat_bell,
            R.drawable.ic_stat_glasses};
    static final String DEFAULT_ICON = "lime";
    static final String DEFAULT_DESIGN = "reel";
    private static final int DEFAULT_ACCENT = 0xFFC6F432;
    private static final Pattern HEX = Pattern.compile("#[0-9a-fA-F]{6}");

    private Appearance() {}

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences("appearance", Context.MODE_PRIVATE);
    }

    static boolean save(Context ctx, String icon, String accent, String design) {
        if (design == null) design = DEFAULT_DESIGN;
        if (icon == null || !ICONS.contains(icon) || accent == null || !HEX.matcher(accent).matches()
                || !DESIGNS.contains(design)) {
            return false;
        }
        int color = 0xFF000000 | Integer.parseInt(accent.substring(1), 16);
        prefs(ctx).edit().putString("icon", icon).putInt("accent", color).putString("design", design).apply();
        return true;
    }

    static int accent(Context ctx) {
        return prefs(ctx).getInt("accent", DEFAULT_ACCENT);
    }

    static String design(Context ctx) {
        String design = prefs(ctx).getString("design", DEFAULT_DESIGN);
        return DESIGNS.contains(design) ? design : DEFAULT_DESIGN;
    }

    static int statIcon(Context ctx) {
        return STAT_ICONS[DESIGNS.indexOf(design(ctx))];
    }

    // The launcher entry's name in AndroidManifest.xml; Reel beat keeps the first names so updates keep the shortcut.
    static String alias(String design, String icon) {
        return ".Icon" + (design.equals(DEFAULT_DESIGN) ? "" : cap(design)) + cap(icon);
    }

    private static String cap(String s) {
        return Character.toUpperCase(s.charAt(0)) + s.substring(1);
    }

    /** Shows the launcher icon for the picked design and theme; called when the app leaves the screen. */
    static void applyIcon(Context ctx) {
        String icon = prefs(ctx).getString("icon", DEFAULT_ICON);
        if (!ICONS.contains(icon)) return;
        String want = alias(design(ctx), icon);
        PackageManager pm = ctx.getPackageManager();
        try {
            // Enable the new icon before hiding the others, so the launcher always has an entry.
            set(pm, ctx, want, true);
            for (String design : DESIGNS) {
                for (String name : ICONS) {
                    String other = alias(design, name);
                    if (!other.equals(want)) set(pm, ctx, other, false);
                }
            }
        } catch (RuntimeException e) {
            // the system refused or an alias is missing; keep the icon it has
        }
    }

    private static void set(PackageManager pm, Context ctx, String alias, boolean on) {
        ComponentName entry = new ComponentName(ctx, MainActivity.class.getPackage().getName() + alias);
        int now = pm.getComponentEnabledSetting(entry);
        boolean enabled = now == PackageManager.COMPONENT_ENABLED_STATE_DEFAULT
                ? alias.equals(alias(DEFAULT_DESIGN, DEFAULT_ICON))
                : now == PackageManager.COMPONENT_ENABLED_STATE_ENABLED;
        if (enabled == on) return;
        pm.setComponentEnabledSetting(entry, on
                ? PackageManager.COMPONENT_ENABLED_STATE_ENABLED
                : PackageManager.COMPONENT_ENABLED_STATE_DISABLED, PackageManager.DONT_KILL_APP);
    }
}
