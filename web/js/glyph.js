// The app's mark on the 108-unit adaptive-icon canvas: drawn in ink on the theme colour.
export const GLYPH = {
  fills: [
    'M 24.5 49 A 17.5 17.5 0 1 0 59.5 49 A 17.5 17.5 0 1 0 24.5 49 Z M 39.4 49 A 2.6 2.6 0 1 0 44.6 49 A 2.6 2.6 0 1 0 39.4 49 Z M 38.15 39 A 3.85 3.85 0 1 0 45.85 39 A 3.85 3.85 0 1 0 38.15 39 Z M 47.66 45.91 A 3.85 3.85 0 1 0 55.36 45.91 A 3.85 3.85 0 1 0 47.66 45.91 Z M 44.03 57.09 A 3.85 3.85 0 1 0 51.73 57.09 A 3.85 3.85 0 1 0 44.03 57.09 Z M 32.27 57.09 A 3.85 3.85 0 1 0 39.97 57.09 A 3.85 3.85 0 1 0 32.27 57.09 Z M 28.64 45.91 A 3.85 3.85 0 1 0 36.34 45.91 A 3.85 3.85 0 1 0 28.64 45.91 Z',
  ],
  strokes: [
    'M 42 63.75 L 63.5 63.75 L 69 31 L 73.5 76.5 L 78 63.75 L 82 63.75',
  ],
  width: 5.5,
  box: [18.48, 17.62, 72.24], // the square the 24dp notification icon is cut from
};

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

/** The icon as SVG: a rounded square in `bg` with the mark in `ink`. */
export function iconSvg(bg, ink = '#0A0A0A') {
  const fills = GLYPH.fills.map((d) => `<path fill="${ink}" fill-rule="evenodd" d="${esc(d)}"/>`).join('');
  const strokes = GLYPH.strokes.length
    ? `<path fill="none" stroke="${ink}" stroke-width="${GLYPH.width}" stroke-linecap="round" stroke-linejoin="round" d="${esc(GLYPH.strokes.join(' '))}"/>`
    : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="18 18 72 72"><rect x="18" y="18" width="72" height="72" rx="16" fill="${bg}"/>${fills}${strokes}</svg>`;
}
