// Prints the preset theme blocks for web/css/app.css, worked out by web/js/palette.js.
import { PRESETS, themeTokens } from '../web/js/palette.js';

const ORDER = ['--bg', '--bg-rgb', '--bg-1', '--bg-2', '--bg-3', '--line', '--line-2',
  '--accent', '--accent-2', '--accent-soft', '--accent-deep', '--accent-rgb'];

for (const [name, hex] of Object.entries(PRESETS)) {
  if (name === 'lime') continue; // the default, hand-tuned in :root
  const t = themeTokens(hex);
  console.log(`[data-theme="${name}"] {\n${ORDER.map((k) => `  ${k}: ${t[k]};`).join('\n')}\n}`);
}
