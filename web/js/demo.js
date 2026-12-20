// A pretend theatre for the web demo: browsers can't read BookMyShow (CORS), so nothing here is real.
import { dayShort, istHm, istStamp, istToday, norm, theatreUrl } from './util.js';

const DEFAULT_THEATRE = {
  city: 'chennai',
  slug: 'cinepolis-bsr-mall-omr-thoraipakkam',
  code: 'CBMC',
  name: 'Cinepolis: BSR Mall, OMR, Thoraipakkam',
};
const LOOK_MS = 9000;
const MOVIES = [
  { name: 'Midnight Monsoon', languages: ['Tamil', 'Telugu'] },
  { name: 'Paper Rockets', languages: ['English', 'Hindi'] },
  { name: 'The Last Ferry', languages: ['Tamil'] },
  { name: 'Velvet Circuit', languages: ['English', 'Tamil'] },
];
const SLOTS = [['1030', '10:30 AM'], ['1345', '01:45 PM'], ['1650', '04:50 PM'], ['1900', '07:00 PM'], ['2215', '10:15 PM']];
const TIERS = [['Silver', 60], ['Gold', 190], ['Recliner', 350]];

function seeded(seed) {
  let x = seed % 2147483647 || 1;
  return () => (x = (x * 16807) % 2147483647) / 2147483647;
}

function moviesOn(date) {
  const day = date.replaceAll('-', '');
  const r = seeded(Number(day));
  const now = istStamp();
  return MOVIES.map((m, mi) => ({
    name: m.name,
    languages: m.languages,
    shows: SLOTS.filter((_, si) => (si + mi) % 4 !== 3).map(([hm, time], si) => ({
      time,
      stamp: day + hm,
      screen: `Screen ${((si + mi) % 4) + 1}`,
      language: m.languages[(si + mi) % m.languages.length],
      closed: day + hm < now,
      categories: TIERS.slice(0, mi % 2 ? 3 : 2).map(([name, price]) => ({ name, price, available: r() > (price < 100 ? 0.7 : 0.3) })),
    })),
  }));
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function createDemo() {
  const listeners = new Map();
  let theatre = { ...DEFAULT_THEATRE };
  let interval = 60;
  let st = { state: 'idle', running: false, checks: 0, shows: [], titles: [], log: [], alarm: false, alert: null, watch: null, nextCheck: 0 };
  let timer = 0;
  let alerted = new Set();
  let audio = null;

  const snapshot = () => JSON.parse(JSON.stringify({ ...st, theatre, interval }));
  const emit = () => (listeners.get('status') || new Set()).forEach((fn) => fn(snapshot()));
  const log = (level, text) => {
    st.log = [...st.log.slice(-39), { at: Date.now(), level, text }];
  };

  function toShow(movie, w, s, categories) {
    const open = categories.filter((c) => c.available);
    const band = open.filter((c) => c.price >= w.min && c.price <= w.max);
    const from = band.length ? band : open.length ? open : categories;
    const tier = from.reduce((a, b) => (b.price < a.price ? b : a));
    return {
      key: `${s.stamp}|${s.screen}|${movie}`, movie, language: s.language, date: w.date, time: s.time, screen: s.screen,
      stamp: s.stamp, url: theatreUrl(theatre, w.date), price: tier.price, tier: tier.name,
      available: open.length > 0, matching: band.length > 0, categories,
    };
  }

  function look() {
    const w = st.watch;
    if (!st.running || !w) return;
    st.checks += 1;
    st.state = 'checking';
    st.nextCheck = 0;
    emit();
    timer = setTimeout(() => {
      if (!st.running) return;
      const wanted = norm(w.movie);
      const movie = moviesOn(w.date).find((m) => norm(m.name).includes(wanted) || wanted.startsWith(norm(m.name)));
      const lang = w.language.toLowerCase();
      const list = (movie?.shows || []).filter((s) => !s.closed && (!lang || s.language.toLowerCase() === lang));
      // Band seats stay sold out for two looks, then one show opens up.
      const lucky = Math.min(1, list.length - 1);
      const shows = list.map((s, i) => toShow(movie.name, w, s, s.categories.map((c) => ({
        ...c,
        available: c.price >= w.min && c.price <= w.max ? st.checks >= 3 && i === lucky : c.available,
      }))));
      const open = shows.filter((s) => s.matching);
      const fresh = open.filter((s) => !alerted.has(s.key));
      const band = `₹${w.min}–${w.max}`;
      Object.assign(st, { shows, lastCheck: Date.now(), readAt: istHm(), titles: shows.length ? [] : MOVIES.map((m) => m.name) });
      if (open.length) {
        st.state = 'found';
        st.message = `${band} seats open in ${open.length} ${open.length === 1 ? 'show' : 'shows'}.`;
      } else {
        st.state = 'watching';
        st.message = shows.length ? `No ${band} seats yet.` : "Booking isn't open for this day yet.";
      }
      st.nextCheck = Date.now() + LOOK_MS;
      const first = fresh[0];
      log(first ? 'found' : 'info', `Look ${st.checks} · ${first ? `Seats open: ${first.time} · ${first.tier} ₹${first.price}` : st.message}`);
      if (first) {
        fresh.forEach((s) => alerted.add(s.key));
        st.alert = { show: first, count: open.length, at: Date.now() };
        st.alarm = true;
        ring(8000);
      }
      emit();
      timer = setTimeout(look, LOOK_MS);
    }, 1200);
  }

  function ring(ms) {
    stopRing();
    try {
      const ctx = new AudioContext();
      const beep = (t, f) => {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = 'square';
        o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.06, t + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);
        o.connect(g).connect(ctx.destination);
        o.start(t);
        o.stop(t + 0.14);
      };
      for (let t = ctx.currentTime + 0.05, k = 0; k < ms / 1000; k += 1, t += 1) {
        beep(t, 880);
        beep(t + 0.18, 1175);
        beep(t + 0.36, 1568);
      }
      audio = ctx;
      setTimeout(() => audio === ctx && stopRing(), ms + 200);
    } catch {
      // no audio in this browser
    }
    navigator.vibrate?.([300, 150, 300, 150, 300]);
  }

  function stopRing() {
    audio?.close().catch(() => {});
    audio = null;
  }

  const config = () => ({ theatre: { ...theatre }, interval, today: istToday(), version: 'web demo' });

  return {
    config: async () => config(),
    saveSettings: async (s) => {
      theatre = { city: s.city, slug: s.slug, code: s.code, name: s.name.trim() };
      interval = s.interval;
      return config();
    },
    theatre: async (date) => {
      await wait(650);
      return { date, readAt: istHm(), stale: false, url: theatreUrl(theatre, date), movies: moviesOn(date) };
    },
    start: async (w) => {
      const movie = String(w.movie || '').trim();
      if (!movie) throw new Error('Enter a movie name.');
      if (!norm(movie)) throw new Error('Type the movie name in English letters, as BookMyShow shows it.');
      if (!(w.min >= 0) || !(w.max >= w.min)) throw new Error('Min price must be 0 or more and not above max price.');
      clearTimeout(timer);
      stopRing();
      alerted = new Set();
      const watch = { movie, language: w.language || '', date: w.date, min: w.min, max: w.max, started: Date.now() };
      st = { ...st, running: true, state: 'starting', message: '', checks: 0, shows: [], titles: [], alarm: false, alert: null, nextCheck: 0, lastCheck: 0, readAt: '', watch };
      log('info', `Watching ${movie}${watch.language ? ` · ${watch.language}` : ''} on ${dayShort(w.date)} for ₹${w.min}–${w.max}.`);
      timer = setTimeout(look, 500);
      return snapshot();
    },
    stop: async () => {
      clearTimeout(timer);
      stopRing();
      Object.assign(st, { running: false, state: 'stopped', message: 'Stopped.', alarm: false, nextCheck: 0 });
      log('info', 'Stopped.');
      emit();
      return snapshot();
    },
    status: async () => snapshot(),
    silence: async () => {
      stopRing();
      st.alarm = false;
      emit();
      return snapshot();
    },
    testAlarm: async () => ring(4000),
    permissions: async () => ({ notifications: 'granted', fullScreen: true, battery: true, alarmVolume: 1 }),
    requestNotifications: async () => ({ notifications: 'granted', fullScreen: true, battery: true, alarmVolume: 1 }),
    openSettings: async () => ({ notifications: 'granted', fullScreen: true, battery: true, alarmVolume: 1 }),
    openUrl: async (url) => {
      window.open(url, '_blank', 'noopener');
    },
    setAppearance: async () => {},
    setBack: async () => {},
    haptic: async () => {},
    lastCrash: async () => ({ text: '' }),
    clearCrash: async () => {},
    shareCrash: async () => {},
    on: (event, fn) => {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(fn);
      return { remove: () => listeners.get(event).delete(fn) };
    },
  };
}
