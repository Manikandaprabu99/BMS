// Dates and prices the way BookMyShow India shows them (IST).
const IST = 'Asia/Kolkata';
const fmtDate = new Intl.DateTimeFormat('en-CA', { timeZone: IST, year: 'numeric', month: '2-digit', day: '2-digit' });
const fmtClock = new Intl.DateTimeFormat('en-US', { timeZone: IST, hour: 'numeric', minute: '2-digit' });
const fmtHm = new Intl.DateTimeFormat('en-GB', { timeZone: IST, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

export const istToday = () => fmtDate.format(new Date());
export const istClock = (ms = Date.now()) => fmtClock.format(new Date(ms));
export const istHm = (ms = Date.now()) => fmtHm.format(new Date(ms));
export const istStamp = (ms = Date.now()) => new Date(ms + 330 * 60000).toISOString().slice(0, 16).replace(/[-T:]/g, '');

export function addDays(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

export function dayParts(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  const f = (o) => t.toLocaleDateString('en-GB', { timeZone: 'UTC', ...o });
  return { wd: f({ weekday: 'short' }), dt: d, mon: f({ month: 'short' }), long: f({ weekday: 'long', day: 'numeric', month: 'long' }) };
}

export const dayShort = (iso) => {
  const p = dayParts(iso);
  return `${p.wd} ${p.dt} ${p.mon}`;
};

export const hhmm = (stamp) => `${stamp.slice(8, 10)}:${stamp.slice(10, 12)}`;
export const minutesOfDay = (stamp) => Number(stamp.slice(8, 10)) * 60 + Number(stamp.slice(10, 12));

export function stampEpoch(stamp) {
  const n = (a, b) => Number(stamp.slice(a, b));
  return Date.UTC(n(0, 4), n(4, 6) - 1, n(6, 8), n(8, 10), n(10, 12)) - 330 * 60000;
}

export const rupees = (n) => `₹${Math.round(Number(n) || 0)}`;
export const norm = (text) => String(text).toLowerCase().replace(/[^a-z0-9]/g, '');

export const theatreUrl = (t, iso) =>
  `https://in.bookmyshow.com/cinemas/${t.city}/${t.slug}/buytickets/${t.code}/${iso.replaceAll('-', '')}`;

export function parseTheatreLink(text) {
  const m = /bookmyshow\.com\/(?:[a-z-]+\/)?cinemas\/([a-z0-9-]+)\/([a-z0-9-]+)\/buytickets\/([a-z0-9]+)/i.exec(text || '');
  return m ? { city: m[1].toLowerCase(), slug: m[2].toLowerCase(), code: m[3].toUpperCase() } : null;
}

export const nameFromSlug = (slug) =>
  slug.split('-').filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');

// open: a seat in the band is free · avail: only other prices · full: sold out · closed: booking over
export function showState(categories, min, max, closed) {
  if (closed) return 'closed';
  if (categories.some((c) => c.available && c.price >= min && c.price <= max)) return 'open';
  if (categories.some((c) => c.available)) return 'avail';
  return 'full';
}

export function tiersOf(shows) {
  const map = new Map();
  for (const s of shows) {
    for (const c of s.categories) {
      const key = c.name.toLowerCase();
      const t = map.get(key);
      if (!t || c.price < t.price) map.set(key, { name: c.name, price: c.price, available: c.available || Boolean(t?.available) });
      else if (c.available) t.available = true;
    }
  }
  return [...map.values()].sort((a, b) => a.price - b.price);
}
