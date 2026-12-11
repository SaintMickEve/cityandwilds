# City and Wilds Info

A fan site based on the Labyrinthe City and Wilds Game: a rules wiki, the start-up and turn forms, an interactive character sheet guide, a base calculator, and guides to the Wilds and the Ocean.

For more information and all copyright please visit [labyrinthe.co.uk](https://www.labyrinthe.co.uk). This site holds no copyright claims and is a complement to the publications created by Labyrinthe.

## Sections

| # | Section | Route | What it does |
|---|---|---|---|
| 1 | Basic Rules | `#/wiki` | Searchable encyclopaedia of the rulebook (`data/wiki.json`) |
| 2 | Start your character | `#/character` | Character form, exported to Word |
| 3 | Your starting spend | `#/resources` | Starting resource form, exported to Word |
| 4 | Submit your turn | `#/turn` | Turn submission form, exported to Word |
| 5 | Understanding your character sheet | `#/sheet` | Hotspot guide to an example character sheet |
| 6 | Base Calculator | `#/base` | Up to six bases, upkeep/output totals, wear, JSON save/load, Excel export |
| 7 | The Wilds | `#/wilds` | Hotspot maps and wilderness actions |
| 8 | The Ocean | `#/ocean` | Hotspot map, ships, crews and ocean actions |
| 9 | Non-Standards | `#/nonstandard` | Non-standard application form, exported to Word |

## How it works

- **PHP 8.3, no database, no build step.** All content is JSON in `data/`. The front end is one vanilla JavaScript single-page app (`assets/js/app.js`) with a hash router.
- **Nothing is stored on the server.** Word and Excel files are generated on request by `api.php` and streamed straight back. Base layouts live in the visitor's browser (localStorage) or in JSON files they save.
- **Word export** (`lib/DocxBuilder.php`) fills placeholders in the templates in `templates/`: `{{key}}` scalars, `[[LIST:key:n]]` repeating paragraphs, `[[OPT:key]]` paragraphs dropped when empty, `[[BOX]]`/`[[BOXPAD]]` box content and padding.
- **Excel export** (`lib/XlsxWriter.php`, `lib/BaseExport.php`) writes .xlsx with ZipArchive. Text is always written as text and formulas only through `formula()`, so user input can't become a formula.
- **Libraries** are vendored in `assets/vendor/` (DOMPurify, Floating UI, and JSZip for the desktop app). No CDN calls.

## Security

- All input is checked on the client and again on the server (`lib/Sanitiser.php`, `lib/ProfanityFilter.php`): length limits, code/injection patterns and a swear filter (handles leet speak, spaced letters and Unicode look-alikes).
- CSRF token (meta tag → `X-CSRF-Token` header), same-origin check, JSON-only requests, body size limit, honeypot field and a file-based rate limiter.
- Content Security Policy and security headers are set in `lib/bootstrap.php`. `.htaccess` files block direct access to `lib/`, `templates/`, `storage/` and anything in `data/` that isn't JSON.

## Folder layout

```
index.php          Page shell (version number $v busts browser caches)
api.php            Document and spreadsheet endpoint (POST only)
assets/            css, js, images, icons, vendored libraries
data/              All site content as JSON
downloads/         Blank forms offered for download
lib/               PHP classes
storage/           Sessions, rate-limit files and temp exports (must be writable; not in git)
templates/         Word templates used for exports
desktop/           Windows desktop app (Tauri source); not uploaded to the web host
windows/           Ready-built Windows installer and portable exe for the current version
tools/             build-release.sh: rebuilds every deliverable for a release
.github/workflows/ GitHub Actions workflow that builds the Windows app
```

## Deploying (Fasthosts or any Apache + PHP 8.3 host)

1. Upload everything except `desktop/`, `windows/`, `tools/`, `.github/`, `README.md`, `.gitignore`, `.gitattributes` and `.git/` to the web root (or use the website zip that `tools/build-release.sh` makes).
2. Make sure `storage/` is writable by PHP. The site creates `storage/sessions/` and `storage/ratelimit/` itself.
3. PHP needs the `zip`, `mbstring` and `json` extensions (standard on Fasthosts).
4. After changing any JS, CSS or JSON, bump `$v` in `index.php` so browsers pick up the new files.

## Windows desktop app

The `desktop/` folder turns the site into a Windows app with [Tauri](https://tauri.app). It works offline, and builds the Word and Excel files itself instead of using `api.php`.

- **Ready-built files** are in `windows/`: `City-and-Wilds-Info_<version>_x64-setup.exe` (installer) and `City-and-Wilds-Info-<version>-portable.exe` (no install needed). They are rebuilt with every release, so they always match the site in this repository.
- **GitHub also builds them** on every push (see `.github/workflows/desktop-windows.yml`): open the **Actions** tab, run **Windows desktop app**, and download the **City-and-Wilds-Info-Windows** artifact. Push a tag such as `v1.9.6` to publish a Release.

See [desktop/README.md](desktop/README.md) for details.

## Making a release

`tools/build-release.sh` rebuilds everything from this repository in one go: the Windows app (into `windows/`), the website upload zip, a zip of the Windows files, and a zip of the whole repository. Bump the version first in `index.php` (`$v`), `desktop/package.json`, `desktop/src-tauri/tauri.conf.json` and `desktop/src-tauri/Cargo.toml`; the script stops if they don't match.

## Running locally

```bash
php -S 127.0.0.1:8080
```

Then open <http://127.0.0.1:8080/>.
