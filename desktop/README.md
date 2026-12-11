# City and Wilds Info – Windows desktop app

The whole City and Wilds Info site as a Windows app, built with [Tauri 2](https://tauri.app). It works fully offline: nothing is sent anywhere.

## Getting the .exe (no setup needed)

The current version is already built in the repository's `windows/` folder: the installer and a portable exe.

GitHub also builds the app for you using the workflow in `.github/workflows/desktop-windows.yml`.

1. Push to the repository, or open the **Actions** tab, pick **Windows desktop app** and click **Run workflow**.
2. Wait for the run to finish (about 10–15 minutes the first time, faster after that).
3. Open the run and download the **City-and-Wilds-Info-Windows** artifact. It contains:
   - `City-and-Wilds-Info_<version>_x64-setup.exe`: an installer that adds the app to the Start menu.
   - `City-and-Wilds-Info-<version>-portable.exe`: a single file you can run without installing.

To publish a proper **Release** with both files attached, push a tag such as `v1.9.6`.

The app uses Microsoft Edge WebView2, which is already part of Windows 10 and 11. The installer adds it automatically on the rare PC that doesn't have it.

Windows SmartScreen may warn that the app is from an unknown publisher, because it isn't code-signed. Choose **More info → Run anyway**.

## How it differs from the website

- `scripts/build-web.mjs` builds the app's pages (`dist/`) from the website in the repository root, so both always share the same code and content.
- The Word and Excel exports are built inside the app by `assets/js/offline.js` (a JavaScript port of the PHP export code) instead of by `api.php`. The output is identical to the website's.
- Files are saved through a normal Windows **Save As** dialog.
- Links to labyrinthe.co.uk and the GWM email address open in your own browser and mail program.
- The site fonts are bundled in `fonts/` (SIL Open Font License) instead of loading from Google.

## Building on your own Windows PC (optional)

Install [Node.js 22](https://nodejs.org), [Rust](https://rustup.rs) and the Microsoft C++ Build Tools, then:

```bash
cd desktop
npm ci
npm run tauri dev      # run the app with live reload
npm run tauri build    # build the .exe and installer into src-tauri/target/release
```

## Releasing a new version

`tools/build-release.sh` (in the repository root) rebuilds the Windows files into `windows/` and makes the website, Windows and repository zips. It cross-compiles from Linux, so it needs Rust with the `x86_64-pc-windows-msvc` target, `cargo-xwin`, clang/lld and NSIS.

Bump the version in all of these together first:

- `index.php` (`$v`)
- `desktop/package.json`
- `desktop/src-tauri/tauri.conf.json`
- `desktop/src-tauri/Cargo.toml`

Then push, and optionally tag `v<version>`.
