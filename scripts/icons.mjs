// Writes the launcher icons (one per colour theme), the notification icon and the favicon from web/js/glyph.js.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GLYPH, iconSvg } from '../web/js/glyph.js';
import { PRESETS } from '../web/js/palette.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const res = join(root, 'android/app/src/main/res');
const INK = '#0A0A0A';

function write(path, text) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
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

const stroke = (color, d) => `    <path
        android:pathData="${d}"
        android:strokeColor="${color}"
        android:strokeWidth="${GLYPH.width}"
        android:strokeLineCap="round"
        android:strokeLineJoin="round" />
`;

const group = ([x, y], paths) => `    <group android:translateX="${-x}" android:translateY="${-y}">
${paths.join('')}    </group>
`;

const mark = (color) => [
  ...GLYPH.fills.map((d) => fill(color, d)),
  ...(GLYPH.strokes.length ? [stroke(color, GLYPH.strokes.join(' '))] : []),
];

const adaptive = (name) => `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/launcher_${name}" />
    <foreground android:drawable="@drawable/ic_launcher_foreground" />
    <monochrome android:drawable="@drawable/ic_launcher_monochrome" />
</adaptive-icon>
`;

write(join(res, 'drawable/ic_launcher_foreground.xml'), vector(108, 108, mark(INK)));
write(join(res, 'drawable/ic_launcher_monochrome.xml'), vector(108, 108, mark('#FFFFFF')));
write(join(res, 'drawable/ic_stat_mark.xml'), vector(24, GLYPH.box[2], [group(GLYPH.box, mark('#FFFFFF'))]));
write(join(res, 'values/launcher_colors.xml'), `<?xml version="1.0" encoding="utf-8"?>
<resources>
${Object.entries(PRESETS).map(([name, hex]) => `    <color name="launcher_${name}">${hex}</color>`).join('\n')}
</resources>
`);
for (const name of Object.keys(PRESETS)) write(join(res, `mipmap-anydpi-v26/ic_launcher_${name}.xml`), adaptive(name));
write(join(res, 'mipmap-anydpi-v26/ic_launcher.xml'), adaptive('lime'));
write(join(res, 'mipmap-anydpi-v26/ic_launcher_round.xml'), adaptive('lime'));
write(join(root, 'web/icons/favicon.svg'), `${iconSvg(PRESETS.lime, INK)}\n`);
console.log(`Wrote ${Object.keys(PRESETS).length} launcher icons, the notification icon and the favicon.`);
