// Theme colours: OKLCH maths that turns one accent colour into the app's full token set.

export const PRESETS = {
  lime: '#C6F432',
  mint: '#3FE8B0',
  aqua: '#2EE0D8',
  sky: '#4CC9FF',
  blue: '#7FA6FF',
  violet: '#B39DFF',
  orchid: '#EE8AE6',
  rose: '#FF7AB6',
  mono: '#ECEEEA',
};

// The lime theme's hand-tuned surfaces; other themes keep their lightness and take the accent's hue.
const SURFACES = {
  '--bg': '#0E1113',
  '--bg-1': '#12171A',
  '--bg-2': '#151A1D',
  '--bg-3': '#1C2327',
  '--line': '#283135',
  '--line-2': '#1D2427',
};

// Custom colours stay light enough for dark text on them and for them on the dark background.
export const LIGHT_MIN = 0.72;
export const LIGHT_MAX = 0.94;

const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toGamma = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

export function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex(rgb) {
  return `#${rgb.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}

export function hexToOklch(hex) {
  const [r, g, b] = hexToRgb(hex).map((v) => toLinear(v / 255));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [L, Math.hypot(A, B), ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360];
}

// Linear sRGB, unclipped, so callers can tell when a colour falls outside the screen's range.
function oklchToLinear(L, C, H) {
  const a = C * Math.cos((H * Math.PI) / 180);
  const b = C * Math.sin((H * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

const inGamut = (rgb) => rgb.every((v) => v >= -1e-4 && v <= 1 + 1e-4);

/** The most saturated chroma the screen can show at this lightness and hue. */
export function maxChroma(L, H) {
  let lo = 0;
  let hi = 0.4;
  for (let i = 0; i < 24; i += 1) {
    const mid = (lo + hi) / 2;
    if (inGamut(oklchToLinear(L, mid, H))) lo = mid;
    else hi = mid;
  }
  return lo;
}

/** OKLCH to hex; out-of-range colours lose chroma, keeping lightness and hue. */
export function oklchToHex(L, C, H) {
  const c = inGamut(oklchToLinear(L, C, H)) ? C : Math.min(C, maxChroma(L, H));
  return rgbToHex(oklchToLinear(L, c, H).map((v) => toGamma(Math.min(1, Math.max(0, v))) * 255));
}

const rgbString = (hex) => hexToRgb(hex).join(' ');

/** Every colour token the stylesheet uses, worked out from one accent. */
export function themeTokens(accent) {
  const [L, C, H] = hexToOklch(accent);
  const tint = Math.min(1, C / 0.12);
  const out = {};
  for (const [name, hex] of Object.entries(SURFACES)) {
    const [l, c] = hexToOklch(hex);
    out[name] = oklchToHex(l, c * 1.35 * tint, H);
  }
  out['--bg-rgb'] = rgbString(out['--bg']);
  out['--accent'] = accent.toUpperCase();
  out['--accent-2'] = oklchToHex(Math.min(L + 0.06, 0.97), C * 0.72, H);
  out['--accent-soft'] = oklchToHex(0.9, Math.min(C * 0.35, 0.07), H);
  out['--accent-deep'] = oklchToHex(0.36, Math.min(C * 0.22, 0.045), H);
  out['--accent-rgb'] = rgbString(accent);
  return out;
}

/** Custom colour from the three sliders: hue 0-359, vivid and bright 0-100. */
export function knobsToHex({ h, v, b }) {
  const L = LIGHT_MIN + (b / 100) * (LIGHT_MAX - LIGHT_MIN);
  return oklchToHex(L, (v / 100) * maxChroma(L, h), h);
}

/** The sliders for any colour; `lightened` says it had to be brightened to stay readable. */
export function hexToKnobs(hex) {
  const [L0, C, H] = hexToOklch(hex);
  const L = Math.min(LIGHT_MAX, Math.max(LIGHT_MIN, L0));
  const max = maxChroma(L, H);
  return {
    h: Math.round(H) % 360,
    v: max > 0 ? Math.round(Math.min(1, C / max) * 100) : 0,
    b: Math.round(((L - LIGHT_MIN) / (LIGHT_MAX - LIGHT_MIN)) * 100),
    lightened: L0 < LIGHT_MIN - 0.005,
  };
}

/** The launcher icon closest to a colour: its preset by hue, or mono for greys. */
export function nearestPreset(hex) {
  const [, C, H] = hexToOklch(hex);
  if (C < 0.05) return 'mono';
  let best = 'lime';
  let gap = 360;
  for (const [name, preset] of Object.entries(PRESETS)) {
    if (name === 'mono') continue;
    const d = Math.abs(((hexToOklch(preset)[2] - H + 540) % 360) - 180);
    if (d < gap) {
      gap = d;
      best = name;
    }
  }
  return best;
}
