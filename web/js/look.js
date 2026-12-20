// The look: style, mode, colour, motion and app icon. Kept on this device; the Android app also gets the icon.
import api, { native } from './api.js';
import {
  ICON_COLORS, LIGHT_MAX, LIGHT_MIN, PRESETS, SIGNATURES, STYLES, accentFor, hexToKnobs, iconInk, knobsToHex,
  lookTokens, maxChroma, nearestPreset, oklchToHex,
} from './palette.js';
import { GLYPHS, glyphOf, iconSvg } from './glyph.js';

const $ = (sel) => document.querySelector(sel);
const root = document.documentElement;
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)');
const LIGHT = matchMedia('(prefers-color-scheme: light)');
const KEY = {
  style: 'pinpop:style', color: 'pinpop:theme', mode: 'pinpop:mode', motion: 'pinpop:motion',
  custom: 'pinpop:custom', icon: 'pinpop:icon', paint: 'pinpop:look',
};
export const STYLE_INFO = {
  pulse: { name: 'Pulse', blurb: 'The mix: seat wave, radar dial and kinetic type.' },
  radar: { name: 'Radar', blurb: 'Graphite and lime. A sweep finds your shows.' },
  wave: { name: 'Seat wave', blurb: 'Light and calm. Your rows ripple.' },
  kinetic: { name: 'Kinetic', blurb: 'Black, red and loud, with a giant countdown.' },
};
const MODES = ['auto', 'dark', 'light', 'system'];
const MODE_HINT = {
  auto: (s) => `${STYLE_INFO[s].name} is ${SIGNATURES[s].mode} by design.`,
  dark: () => 'Dark in every style.',
  light: () => 'Light in every style.',
  system: () => 'Follows the phone’s dark theme.',
};
const CUSTOM_HINT = 'Mix any colour; it always stays readable.';
const cap = (s) => s[0].toUpperCase() + s.slice(1);

const look = load();
let onChange = () => {};
let saveTimer = 0;

function read(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null; // storage blocked: defaults
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // storage blocked: the look lasts until the app closes
  }
}

function load() {
  let custom = null;
  try {
    const k = JSON.parse(read(KEY.custom) || 'null');
    if (k && [k.h, k.v, k.b].every(Number.isFinite)) custom = { h: k.h, v: k.v, b: k.b };
  } catch {
    // unreadable: Custom starts from the colour in use
  }
  const style = read(KEY.style);
  const color = read(KEY.color);
  const mode = read(KEY.mode);
  return {
    style: STYLES.includes(style) ? style : 'pulse',
    color: color === 'auto' || Object.hasOwn(PRESETS, color || '') || (color === 'custom' && custom) ? color : 'auto',
    mode: MODES.includes(mode) ? mode : 'auto',
    motion: read(KEY.motion) === 'calm' ? 'calm' : 'full',
    icon: glyphOf(read(KEY.icon)),
    custom,
  };
}

export const lookStyle = () => look.style;
export const calm = () => REDUCED.matches || look.motion === 'calm';

/** 'dark' or 'light', for a style under the chosen mode. */
function modeOf(style = look.style) {
  if (look.mode === 'auto') return SIGNATURES[style].mode;
  if (look.mode === 'system') return LIGHT.matches ? 'light' : 'dark';
  return look.mode;
}

function baseAccent(style = look.style, color = look.color) {
  if (color === 'auto') return SIGNATURES[style].accent;
  if (color === 'custom') return knobsToHex(look.custom);
  return PRESETS[color];
}

const tokensFor = (style, mode, color = look.color) => lookTokens(style, mode, baseAccent(style, color), color === 'auto');

function iconColor() {
  if (look.color === 'auto') return SIGNATURES[look.style].icon;
  if (look.color === 'custom') return nearestPreset(knobsToHex(look.custom));
  return look.color;
}

export function haptic(kind = 'tick') {
  if (native && !REDUCED.matches) api.haptic(kind).catch(() => {});
}

/* ---------------- paint ---------------- */

function paint() {
  const mode = modeOf();
  const tokens = tokensFor(look.style, mode);
  for (const [k, v] of Object.entries(tokens)) root.style.setProperty(k, v);
  Object.assign(root.dataset, { style: look.style, mode, motion: look.motion });
  delete root.dataset.theme; // older saves named only a colour
  root.style.colorScheme = mode;
  $('meta[name="theme-color"]')?.setAttribute('content', tokens['--bg']);
  $('meta[name="color-scheme"]')?.setAttribute('content', mode);
  if (native) globalThis.Capacitor?.Plugins?.SystemBars?.setStyle({ style: mode === 'light' ? 'LIGHT' : 'DARK' }).catch?.(() => {});
  else $('link[rel="icon"]')?.setAttribute('href', `data:image/svg+xml,${encodeURIComponent(iconArt())}`);
  // theme.js reads this before the next first paint
  const prefMode = look.mode === 'auto' ? SIGNATURES[look.style].mode : look.mode;
  write(KEY.paint, JSON.stringify({
    style: look.style, mode: prefMode, motion: look.motion,
    dark: tokensFor(look.style, 'dark'), light: tokensFor(look.style, 'light'),
  }));
  renderSheet();
  onChange(look.style);
}

function iconArt(design = look.icon) {
  const bg = ICON_COLORS[iconColor()];
  return iconSvg(bg, design, iconInk(bg));
}

function pushAppearance() {
  const accent = tokensFor(look.style, 'dark')['--accent'];
  api.setAppearance({ icon: iconColor(), accent, design: look.icon }).catch(() => {});
}

function save() {
  write(KEY.style, look.style);
  write(KEY.color, look.color);
  write(KEY.mode, look.mode);
  write(KEY.motion, look.motion);
  write(KEY.icon, look.icon);
  if (look.custom) write(KEY.custom, JSON.stringify(look.custom));
  pushAppearance();
}

// The new look grows out of the tapped control, as a circle.
function change(update, from) {
  update();
  save();
  haptic('tick');
  if (!document.startViewTransition || calm() || !from) {
    paint();
    return;
  }
  const r = from.getBoundingClientRect();
  const x = r.left + r.width / 2;
  const y = r.top + r.height / 2;
  root.style.setProperty('--tx', `${x}px`);
  root.style.setProperty('--ty', `${y}px`);
  root.style.setProperty('--tr', `${Math.ceil(Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)))}px`);
  root.classList.add('theme-swap');
  const t = document.startViewTransition(paint);
  t.ready.catch(() => {});
  t.finished.finally(() => root.classList.remove('theme-swap'));
}

/* ---------------- the Look sheet ---------------- */

const PREVIEW = {
  pulse: '<i class="pv-radar"></i><b class="pv-title"></b><span class="pv-seats"><i></i><i></i><i></i></span><span class="pv-cta"></span>',
  radar: '<i class="pv-dial"><i></i><i></i><i></i></i><b class="pv-mono"></b><span class="pv-rows"><i></i><i></i></span><span class="pv-cta"></span>',
  wave: '<span class="pv-card"><i class="pv-arc"></i><span class="pv-seats"><i></i><i></i><i></i></span></span><span class="pv-chips"><i></i><i></i></span><span class="pv-cta"></span>',
  kinetic: '<b class="pv-big">SEATS.<br><em>NOW.</em></b><span class="pv-count">0:42</span><span class="pv-cta"></span>',
};

function buildSheet() {
  $('#styles').replaceChildren(...STYLES.map((id) => {
    const card = document.createElement('label');
    card.className = `style-card is-${id}`;
    card.innerHTML = `<input type="radio" name="style" value="${id}"><span class="pv" aria-hidden="true">${PREVIEW[id]}</span>`
      + `<span class="style-name">${STYLE_INFO[id].name}</span><span class="style-blurb">${STYLE_INFO[id].blurb}</span>`;
    return card;
  }));
  $('#icons').replaceChildren(...Object.entries(GLYPHS).map(([id, g]) => {
    const tile = document.createElement('label');
    tile.className = 'icon-pick';
    tile.title = g.name;
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = 'icon';
    input.value = id;
    input.setAttribute('aria-label', g.name);
    const art = document.createElement('span');
    art.className = 'icon-art';
    tile.append(input, art);
    return tile;
  }));
}

function renderSheet() {
  for (const card of $('#styles').children) {
    const id = card.firstElementChild.value;
    const t = tokensFor(id, modeOf(id));
    for (const k of ['--bg', '--bg-2', '--bg-3', '--fg', '--muted', '--line', '--accent', '--accent-2', '--on-accent', '--alarm']) {
      card.style.setProperty(`--pv${k.slice(1)}`, t[k]);
    }
    card.firstElementChild.checked = id === look.style;
    card.classList.toggle('on', id === look.style);
  }
  const mode = modeOf();
  for (const b of $('#modes').children) b.setAttribute('aria-pressed', String(b.dataset.mode === look.mode));
  $('#mode-hint').textContent = MODE_HINT[look.mode](look.style);
  for (const input of $('#themes').querySelectorAll('input')) {
    const name = input.value;
    const label = input.parentElement;
    if (name !== 'custom' || look.custom) {
      const hex = name === 'auto' ? tokensFor(look.style, mode, 'auto')['--accent'] : accentFor(name === 'custom' ? knobsToHex(look.custom) : PRESETS[name], mode);
      label.style.setProperty('--sw', hex);
    }
    input.checked = name === look.color;
    label.classList.toggle('on', input.checked);
  }
  renderCustom();
  for (const b of $('#motion').children) b.setAttribute('aria-pressed', String(b.dataset.motion === look.motion));
  for (const tile of $('#icons').children) {
    const input = tile.firstElementChild;
    const art = tile.lastElementChild;
    const key = `${iconColor()}:${input.value}`;
    input.checked = input.value === look.icon;
    tile.classList.toggle('on', input.checked);
    if (art.dataset.key !== key) {
      art.dataset.key = key;
      art.innerHTML = iconArt(input.value);
    }
  }
  $('#icon-hint').textContent = `${GLYPHS[look.icon].name}. ${native
    ? 'Takes the look’s colour. Android swaps the home-screen icon when you leave the app; some launchers move the shortcut.'
    : 'Takes the look’s colour. The Android app shows it on the home screen; here it is the tab icon.'}`;
  const summary = [STYLE_INFO[look.style].name, look.color === 'auto' ? 'own colour' : cap(look.color), look.mode === 'auto' ? '' : cap(look.mode === 'system' ? 'phone' : look.mode)];
  $('#look-summary').textContent = summary.filter(Boolean).join(' · ');
  $('#look-row-art').innerHTML = iconArt();
}

function renderCustom() {
  const panel = $('#custom-panel');
  panel.hidden = look.color !== 'custom';
  if (panel.hidden || !look.custom) return;
  const hex = knobsToHex(look.custom);
  const { h, v, b } = look.custom;
  const L = LIGHT_MIN + (b / 100) * (LIGHT_MAX - LIGHT_MIN);
  const hues = Array.from({ length: 13 }, (_, i) => oklchToHex(L, (v / 100) * maxChroma(L, i * 30), i * 30));
  const knobs = [
    ['#knob-h', h, `linear-gradient(90deg, ${hues.join(', ')})`],
    ['#knob-v', v, `linear-gradient(90deg, ${oklchToHex(L, 0, h)}, ${oklchToHex(L, maxChroma(L, h), h)})`],
    ['#knob-b', b, `linear-gradient(90deg, ${[0, 50, 100].map((x) => knobsToHex({ h, v, b: x })).join(', ')})`],
  ];
  for (const [sel, value, track] of knobs) {
    const k = $(sel);
    k.value = String(value);
    k.style.setProperty('--track', track);
    k.style.setProperty('--thumb', hex);
  }
  const box = $('#custom-hex');
  if (document.activeElement !== box) box.value = hex;
}

function shuffle(from) {
  const pick = (list, not) => {
    const pool = list.filter((x) => x !== not);
    return pool[Math.floor(Math.random() * pool.length)];
  };
  change(() => {
    look.style = pick(STYLES, look.style);
    look.color = Math.random() < 0.35 ? 'auto' : pick(Object.keys(PRESETS), look.color);
  }, from);
}

function wireSheet() {
  const dialog = $('#look');
  dialog.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => dialog.close()));
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) dialog.close();
  });
  $('#styles').addEventListener('change', (e) => change(() => {
    look.style = e.target.value;
  }, e.target.nextElementSibling));
  $('#modes').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-mode]');
    if (b && b.dataset.mode !== look.mode) change(() => {
      look.mode = b.dataset.mode;
    }, b);
  });
  $('#motion').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-motion]');
    if (b && b.dataset.motion !== look.motion) change(() => {
      look.motion = b.dataset.motion;
    }, null);
  });
  $('#themes').addEventListener('change', (e) => change(() => {
    const name = e.target.value;
    if (name === 'custom' && !look.custom) {
      const { h, v, b } = hexToKnobs(accentFor(baseAccent(), 'dark'));
      look.custom = { h, v, b };
    }
    look.color = name;
  }, e.target.nextElementSibling));
  $('#icons').addEventListener('change', (e) => {
    look.icon = glyphOf(e.target.value);
    save();
    haptic('tick');
    paint();
  });
  $('#shuffle').addEventListener('click', (e) => shuffle(e.currentTarget));

  let frame = 0;
  for (const sel of ['#knob-h', '#knob-v', '#knob-b']) {
    const knob = $(sel);
    knob.addEventListener('input', () => {
      look.custom = { h: Number($('#knob-h').value), v: Number($('#knob-v').value), b: Number($('#knob-b').value) };
      $('#custom-hint').textContent = CUSTOM_HINT;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(paint);
      clearTimeout(saveTimer);
    });
    knob.addEventListener('change', () => {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(save, 150);
    });
  }
  $('#custom-hex').addEventListener('change', () => {
    const box = $('#custom-hex');
    const m = box.value.trim().match(/^#?([0-9a-f]{6}|[0-9a-f]{3})$/i);
    if (!m) {
      box.value = knobsToHex(look.custom);
      $('#custom-hint').textContent = 'Type a colour like #FF7AB6.';
      return;
    }
    const raw = m[1].length === 3 ? m[1].replace(/./g, (c) => c + c) : m[1];
    const { h, v, b, lightened } = hexToKnobs(`#${raw.toUpperCase()}`);
    look.custom = { h, v, b };
    $('#custom-hint').textContent = lightened ? 'Lightened a little so text stays readable on the dark screen.' : CUSTOM_HINT;
    paint();
    box.value = knobsToHex(look.custom);
    save();
  });
}

export function openLook() {
  renderSheet();
  $('#look').showModal();
}

/** Paints the saved look and wires the sheet; `changed(style)` runs after every repaint. */
export function initLook(changed) {
  onChange = changed;
  buildSheet();
  wireSheet();
  const repaint = () => {
    if (look.mode === 'system') paint();
  };
  LIGHT.addEventListener?.('change', repaint);
  REDUCED.addEventListener?.('change', () => onChange(look.style));
  paint();
  pushAppearance();
}
