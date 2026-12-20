// Theme colours: OKLCH maths that turns a look (style, mode, accent) into the app's full token set.

// Accents for the dark screen; light mode darkens them (accentFor).
export const PRESETS = {
  lime: '#C6F432',
  mint: '#3FE8B0',
  aqua: '#2EE0D8',
  sky: '#4CC9FF',
  blue: '#7FA6FF',
  violet: '#B39DFF',
  orchid: '#EE8AE6',
  rose: '#FF7AB6',
  coral: '#FB8A67',
  amber: '#FDA93F',
  gold: '#F6D32B',
  mono: '#ECEEEA',
};

// Launcher icon colours: every preset plus the Kinetic and Seat wave signature colours.
export const ICON_COLORS = { ...PRESETS, red: '#FF3B30', cobalt: '#2F4BE0' };

export const STYLES = ['pulse', 'radar', 'wave', 'kinetic'];
// Each style's own colour and mode, used when the colour or mode is left on the style's own.
export const SIGNATURES = {
  pulse: { accent: '#C6F432', icon: 'lime', mode: 'dark' },
  radar: { accent: '#C6F432', icon: 'lime', mode: 'dark' },
  wave: { accent: '#2F4BE0', icon: 'cobalt', mode: 'light' },
  kinetic: { accent: '#FF3B30', icon: 'red', mode: 'dark' },
};

// Hand-tuned surfaces and text per style and mode; `tint` is how strongly the accent's hue tints the surfaces.
const surfaces = (tint, bg, bg1, bg2, bg3, line, line2, fg, muted, dim) => ({
  tint, '--bg': bg, '--bg-1': bg1, '--bg-2': bg2, '--bg-3': bg3, '--line': line, '--line-2': line2, '--fg': fg, '--muted': muted, '--dim': dim,
});
export const BASES = {
  pulse: {
    dark: surfaces(1.35, '#0E1113', '#12171A', '#151A1D', '#1C2327', '#283135', '#1D2427', '#E8ECE6', '#9AA5A0', '#6B7671'),
    light: surfaces(2, '#EEF1EF', '#F6F8F6', '#FFFFFF', '#E2E6E3', '#CBD1CD', '#DDE2DF', '#0E1311', '#555E59', '#838C87'),
  },
  radar: {
    dark: surfaces(1.35, '#0D1012', '#11161A', '#161B1E', '#1D2428', '#2A3236', '#1F2629', '#E8ECE6', '#9AA5A0', '#7D8984'),
    light: surfaces(2, '#ECF0F0', '#F4F7F7', '#FFFFFF', '#DEE4E4', '#C4CDCD', '#D8DFDF', '#0D1214', '#52605F', '#7F8C8B'),
  },
  wave: {
    dark: surfaces(1.2, '#0D1018', '#121622', '#171C2A', '#212738', '#2D3447', '#1E2433', '#E8EBF3', '#9AA2B4', '#6B7387'),
    light: surfaces(1.2, '#EEF0F4', '#F5F6F9', '#FFFFFF', '#DCE0E8', '#C9CED9', '#E1E4EB', '#0D1017', '#5A6170', '#8A93A6'),
  },
  kinetic: {
    dark: surfaces(0, '#0A0A0A', '#0F0E0D', '#151412', '#1C1A18', '#3A3733', '#26231F', '#F4F1EC', '#8C8780', '#625D57'),
    light: surfaces(0, '#F4F1EC', '#EEEAE3', '#FBFAF7', '#E4DFD6', '#BDB6AA', '#DCD6CC', '#0A0A0A', '#6B655D', '#9A938A'),
  },
};
const SURFACES = BASES.pulse.dark;
const INK = '#0A0A0A';
// Light-mode accents sit at this lightness: dark enough for white text on them and for them on the light screen.
const LIGHT_ACCENT = 0.5;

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

/** The accent as used in a mode: dark mode keeps it readable on the dark screen, light mode darkens it. */
export function accentFor(hex, mode) {
  const [L, C, H] = hexToOklch(hex);
  if (mode === 'light') {
    const l = C < 0.03 ? 0.25 : LIGHT_ACCENT;
    return oklchToHex(l, Math.min(C * 1.08, maxChroma(l, H)), H);
  }
  const l = Math.min(LIGHT_MAX, Math.max(LIGHT_MIN, L));
  return oklchToHex(l, Math.min(C, maxChroma(l, H)), H);
}

/** Every colour token the stylesheet uses, worked out from one accent on a style's surfaces. */
export function themeTokens(accent, mode = 'dark', base = mode === 'light' ? BASES.pulse.light : SURFACES) {
  const [L, C, H] = hexToOklch(accent);
  const tint = Math.min(1, C / 0.12) * base.tint;
  const out = {};
  for (const [name, hex] of Object.entries(base)) {
    if (name === 'tint') continue;
    const [l, c] = hexToOklch(hex);
    const surface = name.startsWith('--bg') || name.startsWith('--line');
    out[name] = surface && base.tint ? oklchToHex(l, c * tint, H) : hex;
  }
  const light = mode === 'light';
  out['--bg-rgb'] = rgbString(out['--bg']);
  out['--fg-rgb'] = rgbString(out['--fg']);
  out['--accent'] = accent.toUpperCase();
  out['--accent-rgb'] = rgbString(accent);
  out['--accent-2'] = light ? oklchToHex(Math.min(L + 0.14, 0.8), C * 0.85, H) : oklchToHex(Math.min(L + 0.06, 0.97), C * 0.72, H);
  out['--accent-soft'] = light ? oklchToHex(0.38, Math.min(C * 0.6, 0.11), H) : oklchToHex(0.9, Math.min(C * 0.35, 0.07), H);
  out['--accent-deep'] = light ? oklchToHex(0.87, Math.min(C * 0.3, 0.05), H) : oklchToHex(0.36, Math.min(C * 0.22, 0.045), H);
  out['--on-accent'] = contrast(accent, INK) >= contrast(accent, '#FFFFFF') ? INK : '#FFFFFF';
  out['--on-accent-rgb'] = rgbString(out['--on-accent']);
  out['--warn-fg'] = light ? '#8A5300' : '#FFD58A';
  return out;
}

/** The full token set for a look: style, resolved mode ('dark' or 'light') and accent before mode adjustment. */
export function lookTokens(style, mode, accent, signature = false) {
  const sig = SIGNATURES[style] || SIGNATURES.pulse;
  const exact = signature && sig.mode === mode;
  const a = exact ? sig.accent : accentFor(accent, mode);
  const out = themeTokens(a, mode, (BASES[style] || BASES.pulse)[mode]);
  // The alarm screen's colour: Pulse floods red, Seat wave marks seats orange, Radar and Kinetic use the accent.
  const alarm = style === 'pulse' ? '#FF3D2E' : style === 'wave' ? (mode === 'light' ? '#FF6B2C' : '#FF7A3D') : a;
  out['--alarm'] = alarm;
  out['--alarm-rgb'] = rgbString(alarm);
  out['--on-alarm'] = contrast(alarm, INK) >= contrast(alarm, '#FFFFFF') ? INK : '#FFFFFF';
  out['--on-alarm-rgb'] = rgbString(out['--on-alarm']);
  // Text on the solid button that sits on the alarm colour
  out['--alarm-btn-fg'] = out['--on-alarm'] === INK ? '#F4F1EC' : alarm;
  return out;
}

function luminance(hex) {
  const [r, g, b] = hexToRgb(hex).map((v) => toLinear(v / 255));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio of two colours. */
export function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Ink for a launcher icon mark: near-black, or white on dark colours. */
export const iconInk = (bg) => (contrast(bg, INK) >= contrast(bg, '#FFFFFF') ? INK : '#FFFFFF');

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
