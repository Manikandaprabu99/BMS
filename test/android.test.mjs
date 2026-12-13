import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const manifest = readFileSync(new URL('../android/app/src/main/AndroidManifest.xml', import.meta.url), 'utf8');

test('the phone network engine gets the permissions it needs to start', () => {
  for (const p of ['INTERNET', 'ACCESS_NETWORK_STATE']) {
    assert.match(manifest, new RegExp(`<uses-permission android:name="android\\.permission\\.${p}"`), p);
  }
});

test('every interval the settings offer is one the app accepts', () => {
  const plugin = readFileSync(new URL('../android/app/src/main/java/io/github/manikandaprabu99/seatradar/SeatWatchPlugin.java', import.meta.url), 'utf8');
  const [, lo, hi] = plugin.match(/interval < (\d+) \|\| interval > (\d+)/).map(Number);
  const html = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8');
  const offered = [...html.matchAll(/data-s="(\d+)"/g)].map((m) => Number(m[1]));
  assert.deepEqual(offered, [10, 20, 30, 60, 120, 300]);
  for (const s of offered) assert.ok(s >= lo && s <= hi, `${s} s`);
});

test('only the icon entries put the app on the home screen', () => {
  const main = manifest.slice(manifest.indexOf('android:name=".MainActivity"'), manifest.indexOf('<activity-alias'));
  assert.ok(main.length > 0 && !main.includes('category.LAUNCHER'), 'MainActivity has no launcher entry of its own');
  assert.equal(manifest.match(/category\.LAUNCHER/g).length, manifest.match(/<activity-alias\b/g).length);
});
