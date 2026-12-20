import api, { native } from './api.js';
import {
  addDays, dayParts, dayShort, hhmm, istClock, istHm, istToday, minutesOfDay, nameFromSlug,
  parseTheatreLink, rupees, showState, stampEpoch, theatreUrl, tiersOf,
} from './util.js';
import { calm, haptic, initLook, lookStyle, openLook } from './look.js';

const $ = (sel) => document.querySelector(sel);
const SWEEP_MS = 4000;
const RING = 175.93; // the Seat wave countdown ring's length
const REPO = 'Manikandaprabu99/BMS';
const STORE_KEY = 'seat-radar:pick';
const CTA = { pulse: 'Start the radar', radar: 'Start the radar', wave: 'Start watching', kinetic: 'Start watching' };
const PICK_TITLE = { pulse: 'What should the radar find?', radar: 'What should the radar find?', wave: 'Where do you want to sit?' };
const PLACEHOLDER_TIERS = [{ name: '', price: -1 }, { name: '', price: -1 }, { name: '', price: -1 }];
const HIT = [
  { transform: 'scale(2.5)', opacity: 1 },
  { transform: 'scale(1)', opacity: 0.85, offset: 0.22 },
  { transform: 'scale(1)', opacity: 0.85 },
];

const state = {
  config: null,
  days: [],
  pick: { date: '', movie: '', language: '', min: 50, max: 70 },
  catalogs: new Map(),
  tiers: [],
  priceTop: 500,
  status: null,
  perms: null,
  screen: 'pick',
  options: [],
  active: -1,
  listOpen: false,
  nextCheck: 0,
  nextTotal: 1,
  preview: false,
  alertAt: 0,
  foundShow: null,
  found: null,
  waveKey: '',
  drawnLook: null,
  interval: 60,
  browsing: false, // stepped back from a running radar to the pick screen
};
let sweepAnim = null;
let toastTimer = 0;
let drawnStyle = '';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function toast(message) {
  const t = $('#toast');
  // An open sheet covers the page, so the toast moves into it to stay visible.
  const host = topSheet() || $('#app');
  if (t.parentElement !== host) {
    host.append(t);
    void t.offsetWidth; // keeps the slide-in after the move
  }
  t.textContent = message;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3600);
}

const errorText = (e) => (e && e.message) || 'Something went wrong. Try again.';
const topSheet = () => [...document.querySelectorAll('dialog[open]')].pop() || null;

// Splits a line into letters that rise in, and optionally keep bobbing.
function kinetic(node, text, bob = false) {
  node.classList.toggle('bob', bob && !calm());
  if (node.dataset.text === text) return;
  node.dataset.text = text;
  node.setAttribute('aria-label', text);
  const parts = [];
  let i = 0;
  text.split(' ').forEach((word, w) => {
    if (w) parts.push(document.createTextNode(' '));
    const span = el('span', 'word');
    span.setAttribute('aria-hidden', 'true');
    for (const ch of word) {
      const c = el('span', 'ch', ch);
      c.style.setProperty('--i', i++);
      span.append(c);
    }
    parts.push(span);
  });
  node.replaceChildren(...parts);
}

function releasesUrl() {
  const host = location.hostname;
  if (host.endsWith('.github.io')) {
    const owner = host.split('.')[0];
    const repo = location.pathname.split('/').filter(Boolean)[0] || host;
    return `https://github.com/${owner}/${repo}/releases/latest`;
  }
  return `https://github.com/${REPO}/releases/latest`;
}

function openExternal(url) {
  if (native) api.openUrl(url).catch((e) => toast(errorText(e)));
  else window.open(url, '_blank', 'noopener');
}

const fmtInterval = (s) => (s % 60 === 0 ? `${s / 60} min` : `${s} s`);
const cityName = (c) => c.replace(/-/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase());

/* ---------------- pick ---------------- */

function savePick() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(state.pick));
  } catch {
    // storage unavailable
  }
}

function restorePick() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
    if (saved && typeof saved === 'object') {
      const num = (v, d) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : d);
      state.pick.movie = String(saved.movie || '').slice(0, 80);
      state.pick.language = String(saved.language || '');
      state.pick.min = num(saved.min, 50);
      state.pick.max = Math.max(state.pick.min, num(saved.max, 70));
      if (state.days.some((d) => d.iso === saved.date)) state.pick.date = saved.date;
    }
  } catch {
    // ignore a broken saved pick
  }
}

function buildDays(today) {
  state.days = Array.from({ length: 7 }, (_, i) => {
    const iso = addDays(today, i);
    return { iso, ...dayParts(iso) };
  });
  state.pick.date = state.days[0].iso;
}

function renderDays() {
  const box = $('#days');
  if (box.children.length !== state.days.length) {
    box.replaceChildren(...state.days.map((d, i) => {
      const b = el('button', i === 0 ? 'day today' : 'day');
      b.type = 'button';
      b.setAttribute('aria-label', i === 0 ? `Today, ${d.long}` : d.long);
      b.append(el('span', 'wd', d.wd.toUpperCase()), el('span', 'dt', String(d.dt)));
      b.addEventListener('click', () => pickDay(d.iso));
      return b;
    }));
    const first = state.days[0];
    const last = state.days[state.days.length - 1];
    $('#day-label').textContent = first.mon === last.mon ? `Day · ${first.mon}` : `Day · ${first.mon}–${last.mon}`;
  }
  const sel = Math.max(0, state.days.findIndex((d) => d.iso === state.pick.date));
  [...box.children].forEach((b, i) => b.setAttribute('aria-pressed', String(i === sel)));
  box.style.setProperty('--sel', sel);
}

function pickDay(iso) {
  if (state.pick.date === iso) return;
  haptic('tick');
  state.pick.date = iso;
  savePick();
  renderDays();
  loadCatalog(iso);
}

const catalog = () => state.catalogs.get(state.pick.date) || {};
const movies = () => catalog().movies || [];
function currentMovie() {
  const q = state.pick.movie.trim().toLowerCase();
  return q ? movies().find((m) => m.name.toLowerCase() === q) || null : null;
}

async function loadCatalog(date, force = false) {
  const have = state.catalogs.get(date);
  if (!force && have && (have.movies || have.loading)) {
    renderPickData();
    return;
  }
  state.catalogs.set(date, { loading: true });
  renderPickData();
  let result;
  try {
    result = await api.theatre(date);
  } catch (e) {
    result = { error: errorText(e), code: e?.code || '' };
  }
  state.catalogs.set(date, result);
  if (state.pick.date === date) renderPickData();
}

function renderPickData() {
  const c = catalog();
  $('#movie-count').textContent = c.movies ? `${c.movies.length} playing` : c.loading ? 'Reading…' : '';
  renderList();
  renderLangs();
  renderMovieHint();
  renderSeatmap();
  renderPickNotice();
}

function renderPickNotice() {
  const c = catalog();
  const box = $('#pick-notice');
  box.hidden = !c.error;
  if (!c.error) return;
  const retry = el('button', '', 'Try again');
  retry.type = 'button';
  retry.addEventListener('click', () => loadCatalog(state.pick.date, true));
  box.replaceChildren(el('span', '', `${c.error} You can still start: the radar keeps trying.`), retry);
}

function renderMovieHint() {
  const hint = $('#movie-hint');
  const typed = state.pick.movie.trim();
  const show = typed && catalog().movies && !currentMovie();
  hint.hidden = !show;
  if (show) hint.textContent = `Not on ${dayShort(state.pick.date)}'s page yet. The radar will watch for “${typed}”.`;
}

function renderList() {
  const input = $('#movie');
  const list = $('#movie-list');
  const all = movies();
  const q = input.value.trim().toLowerCase();
  const exact = all.some((m) => m.name.toLowerCase() === q);
  const hits = !q || exact ? all : all.filter((m) => m.name.toLowerCase().includes(q));
  state.options = hits.map((m) => ({ name: m.name, sub: m.languages.join(' · '), free: false }));
  if (q && !exact) state.options.push({ name: input.value.trim(), sub: 'Not listed yet · watch for this name', free: true });
  if (state.active >= state.options.length) state.active = state.options.length - 1;

  const items = state.options.map((o, i) => {
    const li = el('li', `option${o.free ? ' free' : ''}${i === state.active ? ' active' : ''}`);
    li.id = `opt-${i}`;
    li.setAttribute('role', 'option');
    const on = !o.free && o.name.toLowerCase() === state.pick.movie.trim().toLowerCase();
    li.setAttribute('aria-selected', String(i === state.active || (state.active < 0 && on)));
    const col = el('span', 'text-col');
    col.append(el('span', 'name', o.name), el('span', 'sub', o.sub || ' '));
    li.append(col);
    if (on) li.append(el('span', 'tick', '✓'));
    li.addEventListener('pointerdown', (e) => e.preventDefault());
    li.addEventListener('click', () => choose(o));
    return li;
  });
  const c = catalog();
  if (!items.length && state.listOpen) {
    items.push(el('li', 'none', c.loading ? 'Reading the theatre page…' : c.error ? 'The movie list is not available right now. Type the name.' : 'No movies listed for this day yet. Type the name.'));
  }
  list.replaceChildren(...items);
  const open = state.listOpen && items.length > 0 && lookStyle() !== 'wave';
  list.hidden = !open;
  $('#combo').classList.toggle('open', open);
  input.setAttribute('aria-expanded', String(open));
  if (open && state.active >= 0) {
    input.setAttribute('aria-activedescendant', `opt-${state.active}`);
    $(`#opt-${state.active}`)?.scrollIntoView({ block: 'nearest' });
  } else {
    input.removeAttribute('aria-activedescendant');
  }
  renderChips();
}

// Seat wave picks a movie from chips; typing filters them.
function renderChips() {
  const box = $('#movie-chips');
  if (lookStyle() !== 'wave') {
    if (box.firstChild) box.replaceChildren();
    return;
  }
  const c = catalog();
  if (c.loading) {
    box.replaceChildren(...Array.from({ length: 3 }, () => el('span', 'movie-chip skeleton')));
    return;
  }
  const all = movies();
  if (!all.length) {
    box.replaceChildren(el('span', 'none', c.error ? 'The movie list is not available right now. Type the name.' : 'No movies listed for this day yet. Type the name.'));
    return;
  }
  const q = $('#movie').value.trim().toLowerCase();
  const hits = all.filter((m) => m.name.toLowerCase().includes(q));
  const exact = all.some((m) => m.name.toLowerCase() === q);
  const now = state.pick.movie.trim().toLowerCase();
  box.replaceChildren(...(!q || exact || !hits.length ? all : hits).map((m) => {
    const b = el('button', 'movie-chip', m.name);
    b.type = 'button';
    b.setAttribute('aria-pressed', String(m.name.toLowerCase() === now));
    if (m.languages.length) b.append(el('small', '', m.languages.join(' · ')));
    b.addEventListener('click', () => {
      haptic('tick');
      choose({ name: m.name });
    });
    return b;
  }));
}

function renderPickTitle() {
  const style = lookStyle();
  const node = $('#pick-title');
  if (style !== 'kinetic') {
    node.style.removeProperty('--len');
    kinetic(node, PICK_TITLE[style] || PICK_TITLE.pulse);
    return;
  }
  // Kinetic: the movie itself, as large as its longest word allows
  const name = currentMovie()?.name || state.pick.movie.trim() || 'Pick a movie';
  const longest = Math.max(...name.split(/\s+/).map((w) => w.length));
  node.style.setProperty('--len', String(Math.max(6, longest, Math.ceil(name.length / 2))));
  kinetic(node, name, true);
}

function setMovie(name) {
  state.pick.movie = name.trim();
  const m = currentMovie();
  if (state.pick.language && !(m && m.languages.some((l) => l.toLowerCase() === state.pick.language.toLowerCase()))) {
    state.pick.language = '';
  }
  savePick();
  renderLangs();
  renderMovieHint();
  renderSeatmap();
}

function choose(o) {
  $('#movie').value = o.name;
  state.listOpen = false;
  state.active = -1;
  setMovie(o.name);
  renderList();
  renderPickTitle();
}

function renderLangs() {
  const box = $('#langs');
  const m = currentMovie();
  const langs = m ? m.languages : [];
  box.hidden = langs.length < 2;
  box.replaceChildren(...['', ...langs].map((l) => {
    const b = el('button', 'chip', l || 'Any language');
    b.type = 'button';
    b.setAttribute('aria-pressed', String(state.pick.language.toLowerCase() === l.toLowerCase()));
    b.addEventListener('click', () => {
      state.pick.language = l;
      savePick();
      renderLangs();
      renderSeatmap();
    });
    return b;
  }));
}

function pickShows() {
  const m = currentMovie();
  if (!m) return [];
  const lang = state.pick.language.toLowerCase();
  return m.shows.filter((s) => !lang || s.language.toLowerCase() === lang);
}

// The seat map: one block of rows per price tier, cheapest nearest the screen. kind(tier) gives its classes.
function buildSeatmap(box, tiers, kind) {
  const rowsPer = tiers.length <= 2 ? 3 : tiers.length === 3 ? 2 : 1;
  let r = 0;
  box.replaceChildren(...tiers.slice(0, 7).map((t) => {
    const k = kind(t);
    const group = el('div', k ? `tier ${k}` : 'tier');
    group.dataset.price = String(t.price);
    for (let k = 0; k < rowsPer; k += 1, r += 1) {
      const row = el('div', 'seat-row');
      const letter = String.fromCharCode(65 + r);
      const seats = el('div', 'seats');
      for (let c = 0; c < 12; c += 1) {
        if (c === 6) seats.append(el('span', 'aisle'));
        const seat = el('span', 'seat');
        seat.style.setProperty('--c', c);
        seat.style.setProperty('--r', r);
        seats.append(seat);
      }
      row.append(el('span', 'row-letter', letter), seats, el('span', 'row-letter', letter));
      group.append(row);
    }
    return group;
  }));
}

function renderSeatmap() {
  let tiers = tiersOf(pickShows());
  if (!tiers.length) tiers = tiersOf(movies().flatMap((m) => m.shows));
  state.tiers = tiers;
  const highest = tiers.reduce((top, t) => Math.max(top, t.price), 0);
  state.priceTop = Math.max(500, Math.ceil((highest + 50) / 50) * 50);
  for (const id of ['#min', '#max']) $(id).max = String(state.priceTop);
  const box = $('#seatmap');
  box.classList.toggle('placeholder', !tiers.length);
  buildSeatmap(box, tiers.length ? tiers : PLACEHOLDER_TIERS, (t) => (inBand(t.price) ? 'lit band' : ''));
  renderBand();
}

const inBand = (price) => price >= state.pick.min && price <= state.pick.max;
// Seats of a show: open in the band, open outside it, or sold
const seatKind = (min, max) => (c) => {
  const band = c.price >= min && c.price <= max;
  return `${c.available ? (band ? 'lit' : 'free') : 'sold'}${band ? ' band' : ''}`;
};

function renderBand() {
  const { min, max } = state.pick;
  const top = state.priceTop;
  $('#min').value = String(min);
  $('#max').value = String(max);
  $('#min').setAttribute('aria-valuetext', rupees(min));
  $('#max').setAttribute('aria-valuetext', rupees(max));
  $('#band-readout').textContent = `${rupees(min)} – ${rupees(max)}`;
  const fill = $('#range-fill');
  fill.style.left = `${(min / top) * 100}%`;
  fill.style.right = `${100 - (max / top) * 100}%`;

  const tiers = state.tiers;
  $('#range-ticks').replaceChildren(...tiers.map((t) => {
    const i = el('i', inBand(t.price) ? 'in' : '');
    i.style.left = `${Math.min(100, (t.price / top) * 100)}%`;
    return i;
  }));
  for (const g of $('#seatmap').children) {
    const on = inBand(Number(g.dataset.price));
    g.classList.toggle('lit', on);
    g.classList.toggle('band', on);
  }
  $('#legend').replaceChildren(...tiers.map((t) => {
    const s = el('span', inBand(t.price) ? 'lit' : '');
    s.append(el('i'), `${t.name} ${rupees(t.price)}`);
    return s;
  }));

  const lit = tiers.filter((t) => inBand(t.price));
  let hint;
  if (!tiers.length) hint = 'Seat prices appear once BookMyShow lists this movie. The band still works.';
  else if (!lit.length) hint = `No seats here cost ${rupees(min)}–${rupees(max)}. Widen the band to include a tier.`;
  else hint = `Rings for ${lit.map((t) => `${t.name} (${rupees(t.price)})`).join(', ')} seats.`;
  $('#band-hint').textContent = hint;
  $('#seatmap').setAttribute('aria-label', tiers.length
    ? `Seat map by price: ${tiers.map((t) => `${t.name} ${rupees(t.price)}${inBand(t.price) ? ', in your band' : ''}`).join('; ')}.`
    : 'Seat map. Prices not listed yet.');
  renderPills();
}

function renderPills() {
  const c = catalog();
  const box = $('#pills');
  $('#shows-label').textContent = `Shows · ${dayShort(state.pick.date)}`;
  $('#shows-read').textContent = c.readAt ? `Read ${c.readAt}${c.stale ? ' · older' : ''}` : '';
  if (c.loading) {
    box.replaceChildren(...Array.from({ length: 4 }, () => el('li', 'pill skeleton')));
    return;
  }
  const shows = pickShows();
  if (!shows.length) {
    const text = !state.pick.movie.trim()
      ? 'Pick a movie to see its show times.'
      : c.error
        ? 'Show times appear once BookMyShow answers.'
        : `No shows listed for this on ${dayShort(state.pick.date)} yet. The radar can still watch for them.`;
    box.replaceChildren(el('li', 'pill-empty', text));
    return;
  }
  const words = { open: 'your band is open', avail: 'other prices open', full: 'sold out', closed: 'booking closed' };
  box.replaceChildren(...shows.map((s, i) => {
    const kind = showState(s.categories, state.pick.min, state.pick.max, s.closed);
    const li = el('li', `pill ${kind}`);
    li.style.setProperty('--i', i);
    li.title = `${s.screen}${s.language ? ` · ${s.language}` : ''}`;
    const sr = el('span', 'sr-only', `, ${words[kind]}`);
    sr.style.cssText = 'position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)';
    li.append(el('i'), el('span', '', s.time.replace(/^0/, '')), sr);
    return li;
  }));
}

function renderTheatre() {
  const t = state.config.theatre;
  const btn = $('#theatre-name');
  btn.textContent = t.name;
  btn.setAttribute('aria-label', `Cinema: ${t.name}. Change in settings`);
  renderCta();
}

function renderCta() {
  const running = state.browsing && Boolean(state.status?.running);
  $('#start-text').textContent = running ? 'Watch this instead' : CTA[lookStyle()];
  $('#cta-note').textContent = running
    ? 'Replaces the radar that’s on now'
    : native
      ? `Looks every ${fmtInterval(state.interval)} · rings even when locked`
      : 'Demo looks every 9 s and beeps when it finds seats';
}

// Shown on the pick screen after stepping back from a radar that is still running.
function renderRadarOn() {
  const s = state.status;
  const on = Boolean(state.browsing && s?.running && s.watch);
  $('#radar-on').hidden = !on;
  renderCta();
  if (!on) return;
  const w = s.watch;
  const live = liveFor(s);
  $('#radar-on-live').className = `live ${live.cls}`;
  $('#radar-on-state').textContent = live.text;
  $('#radar-on-what').textContent = [w.movie, w.language, dayShort(w.date), `${rupees(w.min)}–${rupees(w.max)}`].filter(Boolean).join(' · ');
}

async function start() {
  const p = state.pick;
  if (!p.movie.trim()) {
    const combo = $('#combo');
    combo.classList.remove('shake');
    void combo.offsetWidth;
    combo.classList.add('shake');
    $('#movie').focus();
    toast('Type or pick a movie first.');
    return;
  }
  haptic('click');
  if (native) {
    try {
      state.perms = await api.permissions();
    } catch {
      state.perms = null;
    }
    if (state.perms && !permsOk(state.perms)) {
      renderPerms();
      $('#perms').showModal();
      return;
    }
  }
  await doStart();
}

async function doStart() {
  const p = state.pick;
  const btn = $('#start');
  btn.disabled = true;
  try {
    const s = await api.start({ movie: p.movie.trim(), language: p.language, date: p.date, min: p.min, max: p.max });
    onStatus(s);
    go('watch');
  } catch (e) {
    toast(errorText(e));
  } finally {
    btn.disabled = false;
  }
}

function wirePick() {
  const input = $('#movie');
  input.value = state.pick.movie;
  input.addEventListener('input', () => {
    state.active = -1;
    state.listOpen = true;
    setMovie(input.value);
    renderList();
  });
  input.addEventListener('focus', () => {
    state.listOpen = true;
    renderList();
  });
  input.addEventListener('blur', () => setTimeout(() => {
    state.listOpen = false;
    state.active = -1;
    renderList();
    renderPickTitle();
  }, 120));
  input.addEventListener('keydown', (e) => {
    const n = state.options.length;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      state.listOpen = true;
      state.active = n ? (state.active + 1) % n : -1;
      renderList();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      state.listOpen = true;
      state.active = n ? (state.active - 1 + n) % n : -1;
      renderList();
    } else if (e.key === 'Enter') {
      if (state.listOpen && state.active >= 0) {
        e.preventDefault();
        choose(state.options[state.active]);
      } else {
        state.listOpen = false;
        renderList();
        input.blur();
      }
    } else if (e.key === 'Escape') {
      state.listOpen = false;
      state.active = -1;
      renderList();
    }
  });
  $('#movie-toggle').addEventListener('click', () => {
    state.listOpen = !state.listOpen;
    renderList();
    input.focus();
  });

  const lo = $('#min');
  const hi = $('#max');
  const onRange = (which) => {
    let a = Number(lo.value);
    let b = Number(hi.value);
    if (a > b) {
      if (which === 'min') b = a;
      else a = b;
    }
    state.pick.min = a;
    state.pick.max = b;
    savePick();
    renderBand();
  };
  lo.addEventListener('input', () => onRange('min'));
  hi.addEventListener('input', () => onRange('max'));

  $('#start').addEventListener('click', start);
  $('#radar-on').addEventListener('click', () => go('watch'));
  $('#theatre-name').addEventListener('click', openSettings);
  $('#open-settings').addEventListener('click', openSettings);
  $('#open-look').addEventListener('click', openLook);
}

/* ---------------- screens ---------------- */

let target = 'pick';

function go(screen, animate = true) {
  if (target === screen) return;
  target = screen;
  if (screen !== 'pick') state.browsing = false;
  const swap = () => {
    for (const id of ['pick', 'watch', 'found']) $(`#screen-${id}`).hidden = id !== screen;
    state.screen = screen;
    document.documentElement.dataset.screen = screen;
    window.scrollTo(0, 0);
    if (screen === 'watch') {
      syncSweep();
      renderWatch(null, true);
    }
  };
  if (animate && screen !== 'found' && document.startViewTransition && !calm()) {
    document.startViewTransition(swap).ready.catch(() => {});
  } else {
    swap();
  }
}

/* ---------------- back ---------------- */

let backOn = null;

// Android's back gesture comes here only while there is a sheet, list or screen to step back from.
function syncBack() {
  const on = state.screen !== 'pick' || !$('#movie-list').hidden || Boolean(document.querySelector('dialog[open]'));
  if (on === backOn) return;
  backOn = on;
  api.setBack(on).catch(() => {});
}

function onBack() {
  const sheet = topSheet();
  if (sheet) {
    sheet.close();
  } else if (!$('#movie-list').hidden) {
    state.listOpen = false;
    state.active = -1;
    renderList();
    $('#movie').blur(); // a later tap on the field opens the list again
  } else if (state.screen === 'found') {
    $('#keep').click();
  } else if (state.screen === 'watch') {
    state.browsing = Boolean(state.status?.running); // the radar keeps running; a banner leads back to it
    renderRadarOn();
    go('pick');
  }
}

function wireBack() {
  const watch = new MutationObserver(syncBack);
  watch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-screen'] });
  for (const node of document.querySelectorAll('dialog, #movie-list')) {
    watch.observe(node, { attributes: true, attributeFilter: ['open', 'hidden'] });
  }
  api.on('back', onBack);
  syncBack();
}

/* ---------------- watch ---------------- */

function syncSweep() {
  if (calm() || !['pulse', 'radar'].includes(lookStyle())) {
    sweepAnim?.cancel();
    sweepAnim = null;
    return;
  }
  if (!sweepAnim) {
    sweepAnim = $('#sweep').animate([{ transform: 'rotate(0turn)' }, { transform: 'rotate(1turn)' }], { duration: SWEEP_MS, iterations: Infinity });
  }
}

function rowWords(sh, min, max) {
  const open = sh.categories.filter((c) => c.available);
  const band = open.filter((c) => c.price >= min && c.price <= max);
  if (band.length) {
    const c = band.reduce((a, b) => (b.price < a.price ? b : a));
    return [`${c.name} ${rupees(c.price)} open`, `Open ${rupees(c.price)}`];
  }
  if (open.length) {
    const lo = Math.min(...open.map((c) => c.price));
    const hi = Math.max(...open.map((c) => c.price));
    if (lo > max) return [`Only ${rupees(lo)} and up left`, `${rupees(lo)}+`];
    if (hi < min) return [`Only ${rupees(hi)} and under left`, `≤${rupees(hi)}`];
    return ['Open outside your band', 'Other'];
  }
  return ['Sold out', 'Full'];
}

function renderRows(s) {
  const w = s.watch;
  const shows = s.shows || [];
  const rows = $('#rows');
  const mixed = !w.language && new Set(shows.map((sh) => sh.language)).size > 1;
  rows.replaceChildren(...shows.map((sh, i) => {
    const kind = showState(sh.categories, w.min, w.max, false);
    const [words, tag] = rowWords(sh, w.min, w.max);
    const what = mixed && sh.language ? `${sh.language} · ${words}` : words;
    const li = el('li', `row ${kind}`);
    li.style.setProperty('--i', i);
    const time = el('span', 'row-time', hhmm(sh.stamp));
    time.append(el('small', '', sh.screen || sh.language || ''));
    const mid = el('div', 'row-mid');
    const strip = el('div', 'strip');
    strip.setAttribute('aria-hidden', 'true');
    [...sh.categories].sort((a, b) => a.price - b.price).forEach((c, ci) => {
      const lit = c.available && c.price >= w.min && c.price <= w.max;
      const t = el('span', `t${lit ? ' lit' : c.available ? ' on' : ''}`);
      for (let k = 0; k < 4; k += 1) {
        const seat = el('i');
        seat.style.setProperty('--k', ci * 4 + k);
        t.append(seat);
      }
      strip.append(t);
    });
    mid.append(el('span', 'row-what', what), strip);
    li.append(time, mid, el('span', 'tag', tag));
    return li;
  }));
  const empty = $('#rows-empty');
  if (shows.length) {
    empty.hidden = true;
  } else {
    empty.hidden = false;
    const titles = (s.titles || []).slice(0, 6);
    empty.textContent = !s.lastCheck
      ? 'First look on its way…'
      : `No bookable shows for this on ${dayShort(w.date)} yet. The radar keeps looking.${titles.length ? ` On the page now: ${titles.join(', ')}.` : ''}`;
  }
  rows.style.setProperty('--h', `${rows.offsetHeight || 300}px`);
}

function renderBlips(s) {
  const box = $('#blips');
  const w = s.watch;
  const shows = (s.shows || []).slice(0, 10);
  const t0 = sweepAnim ? Number(sweepAnim.currentTime) || 0 : 0;
  const parts = [];
  shows.forEach((sh, i) => {
    const deg = (minutesOfDay(sh.stamp) / 1440) * 360;
    const r = i % 2 ? 30 : 39;
    const x = 50 + r * Math.sin((deg * Math.PI) / 180);
    const y = 50 - r * Math.cos((deg * Math.PI) / 180);
    const kind = showState(sh.categories, w.min, w.max, false);
    const blip = el('span', `blip ${kind}`);
    blip.style.left = `${x}%`;
    blip.style.top = `${y}%`;
    parts.push(blip);
    if (shows.length <= 6) {
      const label = el('span', `blip-label ${kind}${x > 50 ? ' left' : ''}`, hhmm(sh.stamp));
      label.style.left = `${x}%`;
      label.style.top = `${y}%`;
      parts.push(label);
    }
    if (sweepAnim) {
      const a = blip.animate(HIT, { duration: SWEEP_MS, iterations: Infinity });
      a.currentTime = (((t0 - (deg / 360) * SWEEP_MS) % SWEEP_MS) + SWEEP_MS) % SWEEP_MS;
    }
  });
  box.replaceChildren(...parts);
  const desc = shows.map((sh) => `${sh.time}: ${rowWords(sh, w.min, w.max)[0]}`).join('; ');
  $('#radar').setAttribute('aria-label', `Radar for ${dayShort(w.date)}. ${shows.length ? desc : 'No shows on the dial yet.'}`);
}

function headlineFor(s) {
  switch (s.state) {
    case 'starting':
    case 'checking': return 'Looking…';
    case 'found': return 'Seats open.';
    case 'blocked': return 'Blocked. Backing off.';
    case 'error': return 'Can’t reach it.';
    case 'paused': return 'Paused.';
    case 'ended': return 'Day’s over.';
    case 'stopped': return 'Stopped.';
    default:
      if (lookStyle() === 'wave' && s.running) return waitingFor(s);
      return (s.shows || []).length ? 'Nothing yet.' : 'Not open yet.';
  }
}

function waitingFor(s) {
  const w = s.watch;
  const names = [...new Set((s.shows || []).flatMap((sh) => sh.categories)
    .filter((c) => c.price >= w.min && c.price <= w.max).map((c) => c.name))];
  return names.length ? `Waiting for ${names.slice(0, 2).join(' & ')} seats` : `Waiting for ${rupees(w.min)}–${rupees(w.max)} seats`;
}

// Seat wave: a tab per show, and the seat map of the chosen one.
function renderWave(s) {
  if (lookStyle() !== 'wave') return;
  const w = s.watch;
  const shows = s.shows || [];
  if (!shows.some((sh) => sh.stamp === state.waveKey)) {
    const open = shows.find((sh) => showState(sh.categories, w.min, w.max, false) === 'open');
    state.waveKey = (open || shows[0])?.stamp || '';
  }
  $('#tabs').replaceChildren(...(shows.length ? shows.map((sh) => {
    const b = el('button', `tab ${showState(sh.categories, w.min, w.max, false)}`);
    b.type = 'button';
    b.setAttribute('aria-pressed', String(sh.stamp === state.waveKey));
    b.append(el('b', '', sh.time.replace(/^0/, '')), el('small', '', rowWords(sh, w.min, w.max)[1]));
    b.addEventListener('click', () => {
      if (state.waveKey === sh.stamp) return;
      haptic('tick');
      state.waveKey = sh.stamp;
      for (const t of $('#tabs').children) t.setAttribute('aria-pressed', String(t === b));
      renderWaveMap(state.status);
    });
    return b;
  }) : [el('span', 'tab-none', s.lastCheck ? `No bookable shows on ${dayShort(w.date)} yet.` : 'First look on its way…')]));
  renderWaveMap(s);
}

function renderWaveMap(s) {
  const w = s.watch;
  const sh = (s.shows || []).find((x) => x.stamp === state.waveKey);
  const map = $('#watchmap');
  map.classList.toggle('placeholder', !sh);
  if (!sh) {
    buildSeatmap(map, PLACEHOLDER_TIERS, () => '');
    $('#map-status').textContent = s.lastCheck ? 'The radar keeps looking' : 'Looking…';
    map.setAttribute('aria-label', 'Seat map. No show to draw yet.');
    return;
  }
  const tiers = [...sh.categories].sort((a, b) => a.price - b.price);
  buildSeatmap(map, tiers, seatKind(w.min, w.max));
  $('#map-status').textContent = `${sh.time.replace(/^0/, '')} · ${rowWords(sh, w.min, w.max)[0]}`;
  map.setAttribute('aria-label', `Seats for the ${sh.time} show: ${tiers.map((c) => `${c.name} ${rupees(c.price)} ${c.available ? 'open' : 'sold out'}`).join('; ')}.`);
}

function liveFor(s) {
  if (!s.running) return { text: s.state === 'ended' ? 'Ended' : 'Off', cls: 'off' };
  if (s.state === 'paused') return { text: 'Paused', cls: 'warn' };
  if (s.state === 'blocked' || s.state === 'error') return { text: 'Retrying', cls: 'warn' };
  if (s.state === 'checking' || s.state === 'starting') return { text: 'Looking', cls: '' };
  return { text: 'Live', cls: '' };
}

function renderWatchNotice(s) {
  const box = $('#watch-notice');
  const show = ['blocked', 'error', 'paused', 'ended'].includes(s.state) && s.message;
  box.hidden = !show;
  if (!show) return;
  const parts = [el('span', '', s.message)];
  if ((s.state === 'blocked' || s.state === 'error') && s.watch && s.theatre) {
    const link = el('button', '', 'Open BookMyShow');
    link.type = 'button';
    link.addEventListener('click', () => openExternal(theatreUrl(s.theatre, s.watch.date)));
    parts.push(link);
  }
  if (s.state === 'paused' && s.watch) {
    const resume = el('button', '', 'Resume');
    resume.type = 'button';
    resume.addEventListener('click', () => api.start(s.watch).then(onStatus).catch((e) => toast(errorText(e))));
    parts.push(resume);
  }
  box.replaceChildren(...parts);
}

function renderLog(entries) {
  $('#log-list').replaceChildren(...[...entries].reverse().map((e) => {
    const li = el('li', e.level || '');
    const t = el('time', '', istHm(e.at));
    t.dateTime = new Date(e.at).toISOString();
    li.append(t, el('span', '', e.text));
    return li;
  }));
}

function pulse() {
  if (calm()) return;
  $('#ping').animate([{ transform: 'scale(.08)', opacity: 0.95 }, { transform: 'scale(1)', opacity: 0 }], { duration: 1500, easing: 'cubic-bezier(.2,.8,.2,1)' });
  const rows = $('#rows');
  rows.classList.remove('scan');
  void rows.offsetWidth;
  rows.classList.add('scan');
}

function renderWatch(prev, force = false) {
  const s = state.status;
  if (!s || !s.watch) return;
  const w = s.watch;
  $('#watch-theatre').textContent = s.theatre?.name || state.config?.theatre?.name || '';
  const live = liveFor(s);
  $('#live').className = `live ${live.cls}`;
  $('#live-text').textContent = live.text;
  $('#radar').classList.toggle('warn', live.cls === 'warn');
  $('#radar').classList.toggle('off', live.cls === 'off');
  $('#screen-watch').classList.toggle('warn', live.cls === 'warn');
  $('#screen-watch').classList.toggle('off', live.cls === 'off');

  const looking = s.state === 'checking' || s.state === 'starting';
  if (!looking || !s.lastCheck || !$('#headline').dataset.text) kinetic($('#headline'), headlineFor(s), s.running && !looking);
  $('#watch-meta').textContent = [w.movie, w.language, dayShort(w.date), `${rupees(w.min)}–${rupees(w.max)}`].filter(Boolean).join(' · ');
  $('#looks').textContent = `Look ${s.checks || 0}`;
  $('#ring-looks').textContent = [`Look ${s.checks || 0}`, s.readAt ? `read ${s.readAt}` : ''].filter(Boolean).join(' · ');
  $('#read-at').textContent = s.readAt ? `Read ${s.readAt} IST` : '';
  renderWatchNotice(s);

  const look = `${w.started}:${s.lastCheck || 0}`;
  if (force || state.drawnLook !== look) {
    state.drawnLook = look;
    renderRows(s);
    renderBlips(s);
    renderWave(s);
  }
  if (s.state === 'checking' && prev && prev.state !== 'checking') pulse();
  renderLog(s.log || []);
  $('#stop-text').textContent = s.running ? 'Stop' : 'New watch';
  tick();
}

function setCount(text) {
  for (const node of document.querySelectorAll('[data-count]')) {
    if (node.dataset.v === text) continue;
    const prev = node.dataset.v || '';
    node.dataset.v = text;
    node.replaceChildren(...[...text].map((ch, i) => {
      const d = el('span', ch === ':' ? 'dg colon' : 'dg', ch);
      if (prev.length === text.length && prev[i] !== ch && !calm()) d.classList.add('roll');
      return d;
    }));
  }
}

function tick() {
  const s = state.status;
  if (state.screen !== 'watch' || !s) return;
  let done = 0;
  let mode = 'next';
  if (s.running && (s.state === 'checking' || s.state === 'starting')) {
    setCount('··');
    mode = 'looking';
    done = 1;
  } else if (!s.running || !state.nextCheck) {
    setCount('-:--');
    if (!s.running) mode = 'off';
  } else {
    const left = Math.max(0, state.nextCheck - Date.now());
    const sec = Math.ceil(left / 1000);
    setCount(`${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`);
    done = Math.min(1, Math.max(0, 1 - left / state.nextTotal));
  }
  for (const bar of document.querySelectorAll('[data-bar]')) bar.style.transform = `scaleX(${done})`;
  $('#ring-fg').style.strokeDashoffset = String(RING * (1 - done));
  const looks = `Look ${s.checks || 0}`;
  $('#count-label').textContent = { next: 'Next look', looking: 'Looking', off: 'Off' }[mode];
  $('#ring-label').textContent = { next: 'Next look at BookMyShow', looking: 'Looking at BookMyShow…', off: 'Not watching' }[mode];
  $('#k-label').textContent = { next: `Until the next look · ${looks}`, looking: `Looking now · ${looks}`, off: `Off · ${looks}` }[mode];
}

function wireWatch() {
  $('#stop').addEventListener('click', async () => {
    if (!state.status?.running) {
      go('pick');
      return;
    }
    try {
      onStatus(await api.stop());
    } catch (e) {
      toast(errorText(e));
    }
    go('pick');
  });
  $('#test').addEventListener('click', testAlarm);
}

/* ---------------- found ---------------- */

function sampleShow(s) {
  const w = s.watch;
  const real = (s.shows || []).find((x) => x.matching) || (s.shows || [])[0];
  if (real) return real;
  return {
    stamp: `${w.date.replaceAll('-', '')}1900`, date: w.date, time: '07:00 PM', movie: w.movie, language: w.language,
    tier: 'Seat', price: w.min, screen: '', url: theatreUrl(s.theatre || state.config.theatre, w.date),
    categories: [{ name: 'Seat', price: w.min, available: true }],
  };
}

function showFound(alert, watch, preview) {
  state.preview = preview;
  state.foundShow = alert.show;
  state.found = { alert, watch };
  renderFound();

  const found = $('#screen-found');
  const r = state.screen === 'watch' ? $('#radar').getBoundingClientRect() : null;
  found.style.setProperty('--fx', r ? `${r.left + r.width / 2}px` : '50%');
  found.style.setProperty('--fy', r ? `${r.top + r.height / 2}px` : '30%');
  go('found', false);
  $('#book').focus({ preventScroll: true });
}

function renderFound() {
  const { alert, watch } = state.found;
  const sh = alert.show;
  const style = lookStyle();
  const time = sh.time.replace(/^0/, '');
  const generic = !sh.tier || /^seats?$/i.test(sh.tier);
  const title = style === 'radar' ? ['Seats just opened.']
    : style === 'wave' ? [generic ? 'Seats just opened' : `${sh.tier} seats just opened`]
      : ['Seats.', 'Now.'];
  $('#found-title').replaceChildren(...title.flatMap((t, i) => (i ? [' ', el('span', '', t)] : [el('span', '', t)])));
  $('#found-sub').textContent = [sh.movie, sh.language, `${dayShort(sh.date)}, ${time}`].filter(Boolean).join(' · ');
  $('#lock-label').textContent = `LOCKED · ${hhmm(sh.stamp)}`;
  $('#found-time').textContent = hhmm(sh.stamp);
  $('#found-what').textContent = [dayShort(sh.date), sh.movie, sh.language].filter(Boolean).join(' · ');
  $('#found-tier').textContent = [`${sh.tier} ${rupees(sh.price)}`, sh.screen].filter(Boolean).join(' · ');
  const mins = Math.round((stampEpoch(sh.stamp) - Date.now()) / 60000);
  const meta = [state.preview ? 'Test alarm · not real seats' : `Found ${istClock(alert.at)}`];
  if (mins > 0) meta.push(mins < 120 ? `${mins} min to showtime` : `${Math.floor(mins / 60)} h ${mins % 60} min to showtime`);
  if (alert.count > 1) meta.push(`+${alert.count - 1} more ${alert.count === 2 ? 'show' : 'shows'} open`);
  $('#found-meta').textContent = meta.join(' · ');
  $('#alarm-tag-text').textContent = state.preview ? 'Test' : style === 'pulse' || style === 'kinetic' ? 'Alarm' : 'Ringing';
  const day = dayParts(sh.date);
  const stats = style === 'wave'
    ? [['Price', `${rupees(sh.price)} each`], ['Seats', sh.tier || 'Open'], ['Show', time]]
    : [['Show', time], ['Day', `${day.wd} ${day.dt}`], ['Price', rupees(sh.price), true], ['Seats', sh.tier || 'Open', true]];
  $('#found-stats').replaceChildren(...stats.map(([k, v, hot], i) => {
    const d = el('div', hot ? 'stat hot' : 'stat');
    d.style.setProperty('--i', i);
    d.append(el('dt', '', k), el('dd', '', v));
    return d;
  }));
  // The alarm's own tier lights up too, so a test alarm on any show still shows where the seats are
  const tiers = [...sh.categories].sort((a, b) => a.price - b.price);
  const kind = seatKind(watch.min, watch.max);
  buildSeatmap($('#pop'), tiers, (c) => (c.name === sh.tier && c.price === sh.price ? 'lit band' : kind(c)));
}

async function testAlarm() {
  const s = state.status;
  if (!s?.watch) return;
  api.testAlarm().catch(() => {});
  showFound({ show: sampleShow(s), count: 1, at: Date.now() }, s.watch, true);
}

function wireFound() {
  $('#book').addEventListener('click', async () => {
    const sh = state.foundShow;
    if (!sh) return;
    if (!native) {
      if (!state.preview) await api.silence().catch(() => {});
      toast('In the Android app this opens BookMyShow so you can book.');
      return;
    }
    // Open first: on a locked phone Android asks to unlock while the alarm still shows over the lock screen.
    try {
      await api.openUrl(sh.url);
    } catch (e) {
      toast(errorText(e));
    }
    if (!state.preview) api.silence().then(onStatus).catch(() => {});
  });
  $('#keep').addEventListener('click', async () => {
    if (!state.preview) {
      try {
        onStatus(await api.silence());
      } catch (e) {
        toast(errorText(e));
      }
    }
    state.preview = false;
    go(state.status?.running ? 'watch' : 'pick');
  });
  $('#stop-found').addEventListener('click', async () => {
    state.preview = false;
    try {
      onStatus(await api.stop());
    } catch (e) {
      toast(errorText(e));
    }
    go('pick');
  });
}

/* ---------------- status ---------------- */

function onStatus(s) {
  if (!s) return;
  const prev = state.status;
  state.status = s;
  if (Number(s.interval)) state.interval = Number(s.interval);
  const next = Number(s.nextCheck) || 0;
  if (next !== state.nextCheck) {
    state.nextCheck = next;
    state.nextTotal = Math.max(1000, next - Date.now());
  }
  if (s.alarm && s.alert?.show && s.watch && (state.screen !== 'found' || state.preview || s.alert.at !== state.alertAt)) {
    state.alertAt = s.alert.at;
    showFound(s.alert, s.watch, false);
  } else if (!s.alarm && state.screen === 'found' && !state.preview) {
    go(s.running ? 'watch' : 'pick');
  }
  if (!s.running) state.browsing = false;
  if (s.running && state.screen === 'pick' && !state.browsing) go('watch');
  else if (!s.running && s.state === 'stopped' && state.screen === 'watch') go('pick');
  renderWatch(prev);
  renderRadarOn();
}

/* ---------------- settings + permissions ---------------- */

const permsOk = (p) => p.notifications === 'granted' && p.fullScreen && p.battery && p.alarmVolume > 0;

function permRows(p) {
  return [
    {
      ok: p.notifications === 'granted', title: 'Notifications',
      body: 'Carries the alarm and the “watching” notice.',
      action: p.notifications === 'prompt' ? 'Allow' : 'Open',
      run: () => (p.notifications === 'prompt' ? api.requestNotifications() : api.openSettings('notifications')),
    },
    {
      ok: p.fullScreen, title: 'Ring over the lock screen',
      body: 'Lets the alarm wake the screen, like a clock app.',
      action: 'Allow', run: () => api.openSettings('fullScreen'),
    },
    {
      ok: p.battery, title: 'Keep looking while asleep',
      body: 'Battery: Unrestricted, so Android doesn’t pause the radar.',
      action: 'Allow', run: () => api.openSettings('battery'),
    },
    {
      ok: p.alarmVolume > 0, title: 'Alarm volume',
      body: p.alarmVolume > 0 ? `${Math.round(p.alarmVolume * 100)}% · the radar rings on the alarm volume.` : 'The alarm volume is off.',
      action: 'Turn up', run: () => api.openSettings('volume'),
    },
  ];
}

function renderChecklist(box, p) {
  box.replaceChildren(...permRows(p).map((r) => {
    const li = el('li', r.ok ? 'check ok' : 'check');
    const mark = el('span', 'mark', r.ok ? '✓' : '!');
    mark.setAttribute('aria-hidden', 'true');
    const text = el('span');
    text.append(el('b', '', r.title), el('small', '', r.body));
    li.append(mark, text);
    if (!r.ok) {
      const b = el('button', '', r.action);
      b.type = 'button';
      b.setAttribute('aria-label', `${r.action}: ${r.title}`);
      b.addEventListener('click', async () => {
        try {
          const next = await r.run();
          if (next && typeof next.notifications === 'string') {
            state.perms = next;
            renderPerms();
          }
        } catch (e) {
          toast(errorText(e));
        }
      });
      li.append(b);
    } else {
      li.setAttribute('aria-label', `${r.title}: on`);
    }
    return li;
  }));
}

function renderPerms() {
  const p = state.perms;
  if (!p) return;
  renderChecklist($('#perm-checks'), p);
  renderChecklist($('#settings-checks'), p);
  $('#perms-go').disabled = !permsOk(p);
}

async function refreshPerms() {
  if (!native) return;
  try {
    state.perms = await api.permissions();
    renderPerms();
  } catch {
    // keep the last answer
  }
}

function wirePerms() {
  $('#perms-go').addEventListener('click', () => {
    $('#perms').close();
    doStart();
  });
  $('#perms-anyway').addEventListener('click', () => {
    $('#perms').close();
    doStart();
  });
}

let settingsInterval = 60;

function openSettings() {
  const t = state.config.theatre;
  $('#theatre-link').value = theatreUrl(t, state.pick.date);
  $('#theatre-link').classList.remove('bad');
  $('#theatre-input-name').value = t.name;
  $('#theatre-parsed').textContent = `${cityName(t.city)} · ${t.code}`;
  settingsInterval = state.interval;
  renderIntervals();
  const version = state.config.version ? `Pulse ${state.config.version}. ` : '';
  const about = $('#about');
  about.replaceChildren(`${version}Reads one cinema's public BookMyShow page; it never logs in, books or pays. Fonts: Space Grotesk, Manrope, Inter Tight, JetBrains Mono and Doto (SIL Open Font License). `);
  const link = el('a', '', native ? 'Check for a newer version' : 'Get the Android app');
  link.href = releasesUrl();
  link.target = '_blank';
  link.rel = 'noopener';
  link.addEventListener('click', (e) => {
    if (native) {
      e.preventDefault();
      openExternal(releasesUrl());
    }
  });
  about.append(link);
  refreshPerms();
  $('#settings').showModal();
}

function renderIntervals() {
  for (const b of $('#interval').children) b.setAttribute('aria-pressed', String(Number(b.dataset.s) === settingsInterval));
  $('#interval-hint').textContent = settingsInterval < 30
    ? 'Looking this often uses more battery and data, and BookMyShow is quicker to refuse. If it does, the radar waits longer by itself.'
    : 'Longer gaps are gentler on BookMyShow and on your battery.';
}

async function checkCrash() {
  if (!native) return;
  let text = '';
  try {
    ({ text } = await api.lastCrash());
  } catch {
    return;
  }
  if (!text) return;
  const box = $('#crash-notice');
  const share = el('button', '', 'Share report');
  share.type = 'button';
  share.addEventListener('click', () => api.shareCrash().catch((e) => toast(errorText(e))));
  const dismiss = el('button', '', 'Dismiss');
  dismiss.type = 'button';
  dismiss.addEventListener('click', () => {
    box.hidden = true;
    api.clearCrash().catch(() => {});
  });
  box.replaceChildren(el('span', '', 'The app closed unexpectedly last time. Sharing the report helps fix it.'), share, dismiss);
  box.hidden = false;
}

function wireSettings() {
  const dialog = $('#settings');
  dialog.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => dialog.close()));
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) dialog.close();
  });
  $('#perms').addEventListener('click', (e) => {
    if (e.target === $('#perms')) $('#perms').close();
  });
  for (const b of $('#interval').children) {
    b.addEventListener('click', () => {
      settingsInterval = Number(b.dataset.s);
      renderIntervals();
    });
  }
  $('#open-look-2').addEventListener('click', openLook);
  $('#theatre-link').addEventListener('input', () => {
    const parsed = parseTheatreLink($('#theatre-link').value);
    $('#theatre-link').classList.toggle('bad', !parsed && Boolean($('#theatre-link').value.trim()));
    $('#theatre-parsed').textContent = parsed
      ? `${cityName(parsed.city)} · ${parsed.code}`
      : 'That doesn’t look like a cinema link. It should contain /cinemas/…/buytickets/….';
    const current = state.config.theatre;
    if (parsed && parsed.slug !== current.slug) $('#theatre-input-name').value = nameFromSlug(parsed.slug);
  });
  $('#settings-test').addEventListener('click', () => {
    api.testAlarm().catch(() => {});
    toast(native ? 'Ringing for 6 seconds on the alarm volume.' : 'Beeping for 4 seconds.');
  });
  $('#settings-save').addEventListener('click', async () => {
    const parsed = parseTheatreLink($('#theatre-link').value);
    const name = $('#theatre-input-name').value.trim();
    if (!parsed) {
      $('#theatre-link').classList.add('bad');
      $('#theatre-link').focus();
      return;
    }
    if (!name) {
      $('#theatre-input-name').focus();
      toast('Give the cinema a name.');
      return;
    }
    try {
      const old = state.config.theatre;
      state.config = await api.saveSettings({ ...parsed, name, interval: settingsInterval });
      state.interval = state.config.interval;
      dialog.close();
      renderTheatre();
      if (old.slug !== parsed.slug || old.code !== parsed.code || old.city !== parsed.city) {
        state.catalogs.clear();
        loadCatalog(state.pick.date, true);
      }
      toast(state.status?.running ? 'Saved. The radar uses it from the next look.' : 'Saved.');
    } catch (e) {
      toast(errorText(e));
    }
  });
}

/* ---------------- boot ---------------- */

async function boot() {
  document.documentElement.classList.toggle('native', native);
  initLook(onLook);
  checkCrash();
  if (!native) {
    $('#demo-banner').hidden = false;
    $('#get-app').href = releasesUrl();
  }
  try {
    state.config = await api.config();
  } catch {
    state.config = { theatre: { city: 'chennai', slug: 'cinepolis-bsr-mall-omr-thoraipakkam', code: 'CBMC', name: 'Cinepolis' }, interval: 60, today: istToday() };
  }
  state.interval = Number(state.config.interval) || 60;
  buildDays(state.config.today || istToday());
  restorePick();
  renderDays();
  renderPickTitle();
  renderTheatre();
  wirePick();
  wireWatch();
  wireFound();
  wireSettings();
  wirePerms();
  wireBack();
  renderSeatmap();

  api.on('status', onStatus);
  api.on('resume', (p) => {
    state.perms = p;
    renderPerms();
    api.status().then(onStatus).catch(() => {});
  });
  try {
    onStatus(await api.status());
  } catch {
    // no status yet
  }
  loadCatalog(state.pick.date);
  setInterval(tick, 250);
  drawnStyle = `${lookStyle()}:${calm()}`;
}

// After each repaint of the look; only a new style or motion setting changes what is drawn.
function onLook(style) {
  const key = `${style}:${calm()}`;
  if (!state.config || key === drawnStyle) return;
  drawnStyle = key;
  renderPickTitle();
  renderList();
  renderCta();
  sweepAnim?.cancel();
  sweepAnim = null;
  if (state.screen === 'watch') {
    syncSweep();
    renderWatch(null, true);
  }
  if (state.screen === 'found' && state.found) renderFound();
}

boot();
