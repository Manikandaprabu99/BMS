// Copies Capacitor's browser runtime into web/vendor (the page has no bundler).
import { copyFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const core = dirname(createRequire(import.meta.url).resolve('@capacitor/core/package.json'));
mkdirSync(join(root, 'web', 'vendor'), { recursive: true });
copyFileSync(join(core, 'dist', 'capacitor.js'), join(root, 'web', 'vendor', 'capacitor.js'));
console.log('web/vendor/capacitor.js ready');
