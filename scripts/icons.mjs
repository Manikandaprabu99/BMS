// Writes the launcher icons (one per design and icon colour) with their manifest entries, the notification icons and the favicon from web/js/glyph.js.
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_GLYPH, GLYPHS, iconSvg } from '../web/js/glyph.js';
import { ICON_COLORS, iconInk } from '../web/js/palette.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const res = join(root, 'android/app/src/main/res');
const manifestPath = join(root, 'android/app/src/main/AndroidManifest.xml');
const INK = '#0A0A0A';
const DEFAULT_COLOR = 'lime';
const START = '        <!-- Launcher entries';
const END = '        <!-- End of launcher entries -->';
const designs = Object.keys(GLYPHS);
const colors = Object.keys(ICON_COLORS);

const cap = (s) => s[0].toUpperCase() + s.slice(1);
// Must match Appearance.alias: Reel beat keeps its first names so updates keep the home-screen shortcut.
const alias = (design, color) => `.Icon${design === DEFAULT_GLYPH ? '' : cap(design)}${cap(color)}`;

function write(path, text) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

function clear(dir, pattern) {
  for (const name of readdirSync(dir)) if (pattern.test(name)) rmSync(join(dir, name));
}

function vector(size, viewport, paths) {
  return `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="${size}dp"
    android:height="${size}dp"
    android:viewportWidth="${viewport}"
    android:viewportHeight="${viewport}">
${paths.join('')}</vector>
`;
}

const fill = (color, d) => `    <path
        android:fillColor="${color}"
        android:fillType="evenOdd"
        android:pathData="${d}" />
`;

const stroke = (color, width, d) => `    <path
        android:pathData="${d}"
        android:strokeColor="${color}"
        android:strokeWidth="${width}"
        android:strokeLineCap="round"
        android:strokeLineJoin="round" />
`;

const group = ([x, y], paths) => `    <group android:translateX="${-x}" android:translateY="${-y}">
${paths.join('')}    </group>
`;

const mark = (g, color) => [
  ...g.fills.map((d) => fill(color, d)),
  ...(g.strokes.length ? [stroke(color, g.width, g.strokes.join(' '))] : []),
];

const adaptive = (design, color) => `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/launcher_${color}" />
    <foreground android:drawable="@drawable/ic_launcher_foreground_${design}${iconInk(ICON_COLORS[color]) === INK ? '' : '_white'}" />
    <monochrome android:drawable="@drawable/ic_launcher_monochrome_${design}" />
</adaptive-icon>
`;

const entry = (design, color) => `        <activity-alias
            android:name="${alias(design, color)}"
            android:enabled="${design === DEFAULT_GLYPH && color === DEFAULT_COLOR}"
            android:exported="true"
            android:icon="@mipmap/ic_launcher_${design}_${color}"
            android:label="@string/app_name"
            android:roundIcon="@mipmap/ic_launcher_${design}_${color}"
            android:targetActivity=".MainActivity">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity-alias>
`;

clear(join(res, 'drawable'), /^ic_(launcher_(foreground|monochrome)|stat)(_[a-z_]+)?\.xml$/);
clear(join(res, 'mipmap-anydpi-v26'), /^ic_launcher(_[a-z_]+)?\.xml$/);
for (const design of designs) {
  const g = GLYPHS[design];
  write(join(res, `drawable/ic_launcher_foreground_${design}.xml`), vector(108, 108, mark(g, INK)));
  write(join(res, `drawable/ic_launcher_foreground_${design}_white.xml`), vector(108, 108, mark(g, '#FFFFFF')));
  write(join(res, `drawable/ic_launcher_monochrome_${design}.xml`), vector(108, 108, mark(g, '#FFFFFF')));
  write(join(res, `drawable/ic_stat_${design}.xml`), vector(24, g.box[2], [group(g.box, mark(g, '#FFFFFF'))]));
  for (const color of colors) write(join(res, `mipmap-anydpi-v26/ic_launcher_${design}_${color}.xml`), adaptive(design, color));
}
write(join(res, 'mipmap-anydpi-v26/ic_launcher.xml'), adaptive(DEFAULT_GLYPH, DEFAULT_COLOR));
write(join(res, 'mipmap-anydpi-v26/ic_launcher_round.xml'), adaptive(DEFAULT_GLYPH, DEFAULT_COLOR));
write(join(res, 'values/launcher_colors.xml'), `<?xml version="1.0" encoding="utf-8"?>
<resources>
${Object.entries(ICON_COLORS).map(([name, hex]) => `    <color name="launcher_${name}">${hex}</color>`).join('\n')}
</resources>
`);

const manifest = readFileSync(manifestPath, 'utf8');
const from = manifest.indexOf(START);
const to = manifest.indexOf(END);
if (from < 0 || to < from) throw new Error('AndroidManifest.xml has lost its launcher entry markers.');
const block = `${START}: one per icon design and icon colour, written by scripts/icons.mjs. Appearance.applyIcon turns on the picked one. -->
${designs.flatMap((d) => colors.map((c) => entry(d, c))).join('\n')}`;
writeFileSync(manifestPath, manifest.slice(0, from) + block + manifest.slice(to));

write(join(root, 'web/icons/favicon.svg'), `${iconSvg(ICON_COLORS[DEFAULT_COLOR], DEFAULT_GLYPH, INK)}\n`);
console.log(`Wrote ${designs.length * colors.length} launcher icons with their manifest entries, ${designs.length} notification icons and the favicon.`);
