import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DEFAULT_GLYPH, GLYPHS } from '../web/js/glyph.js';
import {
  LIGHT_MAX, LIGHT_MIN, PRESETS, hexToKnobs, hexToOklch, hexToRgb, knobsToHex, maxChroma, nearestPreset,
  oklchToHex, rgbToHex, themeTokens,
} from '../web/js/palette.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const res = (path) => new URL(`../android/app/src/main/res/${path}`, import.meta.url);
const HEX = /^#[0-9A-F]{6}$/;

function luminance(hex) {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function labGap(a, b) {
  const lab = (hex) => {
    const [L, C, H] = hexToOklch(hex);
    return [L, C * Math.cos((H * Math.PI) / 180), C * Math.sin((H * Math.PI) / 180)];
  };
  const [x, y] = [lab(a), lab(b)];
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
}

test('hex and rgb convert both ways', () => {
  for (const hex of ['#000000', '#FFFFFF', '#C6F432', '#0E1113', '#7FA6FF']) {
    assert.equal(rgbToHex(hexToRgb(hex)), hex);
  }
  assert.equal(rgbToHex([300, -4, 127.6]), '#FF0080');
});

test('every preset survives an OKLCH round trip', () => {
  for (const hex of Object.values(PRESETS)) assert.equal(oklchToHex(...hexToOklch(hex)), hex);
});

test('maxChroma finds the edge of the screen range', () => {
  for (const L of [0.3, 0.72, 0.83, 0.94]) {
    for (let H = 0; H < 360; H += 30) {
      const max = maxChroma(L, H);
      assert.ok(max > 0 && max < 0.4, `L ${L} H ${H}`);
      const [, C] = hexToOklch(oklchToHex(L, max, H));
      assert.ok(Math.abs(C - max) < 0.01, `L ${L} H ${H}: ${C} vs ${max}`);
      const [, clipped] = hexToOklch(oklchToHex(L, max + 0.1, H));
      assert.ok(clipped <= max + 0.01, 'too-vivid colours are pulled back into range');
    }
  }
});

test('any custom colour stays readable on the dark screen', () => {
  for (let h = 0; h < 360; h += 15) {
    for (let v = 0; v <= 100; v += 25) {
      for (let b = 0; b <= 100; b += 25) {
        const accent = knobsToHex({ h, v, b });
        const t = themeTokens(accent);
        for (const [name, value] of Object.entries(t)) {
          if (!name.endsWith('-rgb')) assert.match(value, HEX, `${name} for ${accent}`);
        }
        assert.ok(contrast(accent, t['--bg']) >= 4.5, `accent ${accent} on ${t['--bg']}`);
        assert.ok(contrast(accent, t['--bg-2']) >= 4.5, `accent ${accent} on ${t['--bg-2']}`);
        assert.ok(contrast(accent, '#0A0A0A') >= 4.5, `ink on ${accent}`);
      }
    }
  }
});

test('the sliders reproduce every preset closely', () => {
  for (const [name, hex] of Object.entries(PRESETS)) {
    const k = hexToKnobs(hex);
    assert.ok(k.h >= 0 && k.h < 360 && k.v >= 0 && k.v <= 100 && k.b >= 0 && k.b <= 100, name);
    assert.equal(k.lightened, false, name);
    assert.ok(labGap(knobsToHex(k), hex) < 0.03, `${name}: ${knobsToHex(k)} vs ${hex}`);
  }
});

test('dark colours are lightened, not refused', () => {
  const k = hexToKnobs('#202020');
  assert.equal(k.lightened, true);
  assert.equal(k.b, 0);
  const L = hexToOklch(knobsToHex(k))[0];
  assert.ok(L >= LIGHT_MIN - 0.01 && L <= LIGHT_MAX + 0.01);
});

test('custom colours pick the closest launcher icon', () => {
  for (const name of Object.keys(PRESETS)) assert.equal(nearestPreset(PRESETS[name]), name);
  assert.equal(nearestPreset('#9A9A9A'), 'mono');
  assert.equal(nearestPreset('#FF0000'), 'rose');
  assert.equal(nearestPreset('#00FF00'), 'lime');
});

test('presets and icon designs match the stylesheet, picker, launcher entries and Android code', () => {
  const names = Object.keys(PRESETS);
  const designs = Object.keys(GLYPHS);
  const css = read('web/css/app.css');
  for (const name of names.filter((n) => n !== 'lime')) assert.ok(css.includes(`[data-theme="${name}"]`), name);
  const radios = [...read('web/index.html').matchAll(/name="theme" value="([a-z]+)"/g)].map((m) => m[1]);
  assert.deepEqual(radios, [...names, 'custom']);

  const cap = (s) => s[0].toUpperCase() + s.slice(1);
  const want = designs.flatMap((d) => names.map((n) => ({
    name: `.Icon${d === DEFAULT_GLYPH ? '' : cap(d)}${cap(n)}`, icon: `${d}_${n}`,
  })));
  const manifest = read('android/app/src/main/AndroidManifest.xml');
  const aliases = [...manifest.matchAll(/<activity-alias\b[^>]*>/g)].map(([tag]) => ({
    name: tag.match(/android:name="([^"]+)"/)?.[1],
    on: tag.includes('android:enabled="true"'),
    icon: tag.match(/android:icon="@mipmap\/ic_launcher_([a-z_]+)"/)?.[1],
    round: tag.match(/android:roundIcon="@mipmap\/ic_launcher_([a-z_]+)"/)?.[1],
  }));
  assert.deepEqual(aliases.map(({ name, icon }) => ({ name, icon })), want);
  assert.deepEqual(aliases.map((a) => a.round), want.map((w) => w.icon));
  assert.deepEqual(aliases.filter((a) => a.on).map((a) => a.name), ['.IconLime'], 'Reel beat in lime starts on');
  for (const { icon } of want) assert.ok(existsSync(res(`mipmap-anydpi-v26/ic_launcher_${icon}.xml`)), icon);
  for (const d of designs) {
    for (const kind of ['ic_launcher_foreground_', 'ic_launcher_monochrome_', 'ic_stat_']) {
      assert.ok(existsSync(res(`drawable/${kind}${d}.xml`)), `${kind}${d}`);
    }
  }

  const java = read('android/app/src/main/java/io/github/manikandaprabu99/seatradar/Appearance.java');
  const strings = (field) => [...(java.match(new RegExp(`${field} =\\s*Arrays\\.asList\\(([^)]*)\\)`))?.[1] ?? '')
    .matchAll(/"([a-z]+)"/g)].map((m) => m[1]);
  assert.deepEqual(strings('ICONS'), names, 'Appearance.ICONS order');
  assert.deepEqual(strings('DESIGNS'), designs, 'Appearance.DESIGNS order');
  const stat = [...(java.match(/STAT_ICONS = \{([^}]*)\}/)?.[1] ?? '').matchAll(/ic_stat_([a-z]+)/g)].map((m) => m[1]);
  assert.deepEqual(stat, designs, 'Appearance.STAT_ICONS order');
  const colors = read('android/app/src/main/res/values/launcher_colors.xml');
  for (const [name, hex] of Object.entries(PRESETS)) assert.ok(colors.includes(`"launcher_${name}">${hex}<`), name);
});
