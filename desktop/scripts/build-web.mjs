// Builds the desktop app's front end (desktop/dist) from the website in the
// repository root, so the site and the app always share one copy of the code
// and content. Run automatically by `npm run tauri build` / `tauri dev`.
//
// - index.php becomes a static index.html (no PHP, no server).
// - Google Fonts are swapped for the bundled copies in desktop/fonts.
// - JSZip and offline.js are added so Word and Excel files are built in the app.
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const desktop = resolve(here, '..');
const site = resolve(desktop, '..');
const dist = join(desktop, 'dist');

const fail = (msg) => { console.error(`build-web: ${msg}`); process.exit(1); };
if (!existsSync(join(site, 'index.php'))) fail(`index.php not found in ${site}`);

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });

// Content and assets the app needs. Server-only code (api.php, lib/, storage/) is left out.
for (const dir of ['assets', 'data', 'templates', 'downloads']) {
  cpSync(join(site, dir), join(dist, dir), {
    recursive: true,
    filter: (src) => !/(^|[\\/])\.htaccess$/.test(src),
  });
}
cpSync(join(desktop, 'fonts'), join(dist, 'assets', 'fonts'), { recursive: true });

// index.php -> index.html
let html = readFileSync(join(site, 'index.php'), 'utf8');
const version = (html.match(/\$v\s*=\s*'([^']+)'/) || [])[1];
if (!version) fail('could not find $v in index.php');
const start = html.indexOf('<!doctype html>');
if (start < 0) fail('could not find <!doctype html> in index.php');
html = html.slice(start)
  .replace(/<\?=\s*\$v\s*\?>/g, version)
  .replace(/<html lang="en-GB">/, '<html lang="en-GB" data-desktop="1">')
  .replace(/\n<meta name="csrf-token"[^\n]*/, '')
  .replace(/\s*<link rel="preconnect"[^>]*>/g, '')
  .replace(/<link rel="stylesheet" href="https:\/\/fonts\.googleapis\.com[^>]*>/, '<link rel="stylesheet" href="assets/fonts/fonts.css">')
  .replace(/(<script src="assets\/js\/app\.js)/, '<script src="assets/vendor/jszip-3.10.1.min.js" defer></script>\n<script src="assets/js/offline.js?v=' + version + '" defer></script>\n$1');
if (html.includes('<?')) fail('index.php still contains PHP after conversion');
if (!html.includes('offline.js')) fail('could not add offline.js to the page');
writeFileSync(join(dist, 'index.html'), html);

console.log(`build-web: desktop front end ${version} written to ${dist}`);
