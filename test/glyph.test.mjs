import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_GLYPH, GLYPHS, glyphOf, iconSvg } from '../web/js/glyph.js';

// Absolute M/L/H/V/A/Z paths only: returns every point a segment ends on.
function points(d) {
  const tokens = d.match(/[MLHVAZ]|-?\d*\.?\d+/gi);
  const out = [];
  let cmd = '';
  let x = 0;
  let y = 0;
  for (let i = 0; i < tokens.length;) {
    if (/[A-Z]/i.test(tokens[i])) {
      cmd = tokens[i++];
      assert.match(cmd, /[MLHVAZ]/, `only absolute commands: ${cmd}`);
      if (cmd === 'Z') continue;
    }
    const n = (k) => Number(tokens[i + k]);
    if (cmd === 'H') [x, i] = [n(0), i + 1];
    else if (cmd === 'V') [y, i] = [n(0), i + 1];
    else if (cmd === 'A') [x, y, i] = [n(5), n(6), i + 7];
    else [x, y, i] = [n(0), n(1), i + 2];
    out.push([x, y]);
  }
  return out;
}

test('every icon design is complete', () => {
  assert.ok(Object.hasOwn(GLYPHS, DEFAULT_GLYPH));
  for (const [id, g] of Object.entries(GLYPHS)) {
    assert.match(id, /^[a-z]+$/, 'ids become Android resource and component names');
    assert.ok(g.name, id);
    assert.ok(g.fills.length + g.strokes.length > 0, id);
    if (g.strokes.length) assert.ok(g.width > 0, `${id} stroke width`);
    const [x, y, size] = g.box;
    assert.ok([x, y, size].every(Number.isFinite) && x >= 0 && y >= 0 && x + size <= 108 && y + size <= 108, `${id} box`);
  }
});

test('every mark stays inside the launcher icon safe zone', () => {
  for (const [id, g] of Object.entries(GLYPHS)) {
    const paths = [...g.fills.map((d) => [d, 0]), ...g.strokes.map((d) => [d, g.width / 2])];
    for (const [d, pad] of paths) {
      for (const [x, y] of points(d)) assert.ok(Math.hypot(x - 54, y - 54) + pad <= 33, `${id} reaches ${x},${y}`);
    }
  }
});

test('icons draw the picked design and fall back to the default', () => {
  for (const [id, g] of Object.entries(GLYPHS)) {
    const svg = iconSvg('#C6F432', id);
    assert.ok(svg.startsWith('<svg') && svg.includes('fill="#C6F432"'), id);
    assert.ok(svg.includes((g.fills[0] ?? g.strokes[0]).slice(0, 24)), id);
  }
  for (const bad of ['', 'nope', '__proto__', 'constructor', null, undefined]) {
    assert.equal(glyphOf(bad), DEFAULT_GLYPH, String(bad));
  }
  assert.equal(iconSvg('#000000', 'constructor'), iconSvg('#000000'));
});
