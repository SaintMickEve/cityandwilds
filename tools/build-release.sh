#!/usr/bin/env bash
# Builds every deliverable for a release of City and Wilds Info from this repository:
#   1. the Windows app (installer + portable exe), stored in windows/ in the repo
#   2. city-and-wilds-info.zip          - the website, ready to upload to the web host
#   3. City-and-Wilds-Info-<v>-Windows.zip - the two Windows files
#   4. city-and-wilds-info-github.zip   - the whole repository (site + desktop app + windows/)
#
# Usage: tools/build-release.sh [output-folder]      (default: ./release-out)
# Needs: Node 22, Rust with the x86_64-pc-windows-msvc target, cargo-xwin, clang/lld,
#        NSIS (makensis) and zip. On Windows, use `npm run tauri build` in desktop/ instead.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="${1:-$ROOT/release-out}"
mkdir -p "$OUT"
V="$(sed -n "s/^\$v = '\([^']*\)';/\1/p" "$ROOT/index.php")"
[ -n "$V" ] || { echo "Could not read \$v from index.php" >&2; exit 1; }

# Every version number must match index.php.
for f in desktop/package.json desktop/src-tauri/tauri.conf.json; do
  grep -q "\"version\": \"$V\"" "$ROOT/$f" || { echo "Version in $f does not match $V" >&2; exit 1; }
done
grep -q "^version = \"$V\"" "$ROOT/desktop/src-tauri/Cargo.toml" || { echo "Version in Cargo.toml does not match $V" >&2; exit 1; }

echo "== Building the Windows app $V"
cd "$ROOT/desktop"
npm ci --no-audit --no-fund
XWIN_ACCEPT_LICENSE=1 npx tauri build --runner cargo-xwin --target x86_64-pc-windows-msvc
REL="$ROOT/desktop/src-tauri/target/x86_64-pc-windows-msvc/release"
rm -rf "$ROOT/windows" && mkdir -p "$ROOT/windows"
cp "$REL/city-and-wilds-info.exe" "$ROOT/windows/City-and-Wilds-Info-$V-portable.exe"
cp "$REL/bundle/nsis/City and Wilds Info_${V}_x64-setup.exe" "$ROOT/windows/City-and-Wilds-Info_${V}_x64-setup.exe"

cd "$ROOT"
echo "== Website zip"
rm -f "$OUT/city-and-wilds-info.zip"
zip -qr "$OUT/city-and-wilds-info.zip" . \
  -x 'desktop/*' 'windows/*' 'tools/*' '.github/*' 'release-out/*' '.git/*' \
     'README.md' '.gitignore' '.gitattributes' 'storage/.gitkeep' 'storage/sessions/*' 'storage/ratelimit/*' 'storage/cw*'

echo "== Windows zip"
rm -f "$OUT"/City-and-Wilds-Info-*-Windows.zip
(cd windows && zip -q "$OUT/City-and-Wilds-Info-$V-Windows.zip" ./*.exe)

echo "== Repository zip"
STAGE="$(mktemp -d)"
mkdir -p "$STAGE/city-and-wilds-info"
tar -C "$ROOT" \
  --exclude='./desktop/node_modules' --exclude='./desktop/dist' --exclude='./desktop/out' \
  --exclude='./desktop/src-tauri/target' --exclude='./desktop/src-tauri/gen' \
  --exclude='./storage/sessions' --exclude='./storage/ratelimit' --exclude='./storage/cw*' \
  --exclude='./release-out' --exclude='./.git' --exclude='*.new' -cf - . | tar -C "$STAGE/city-and-wilds-info" -xf -
rm -f "$OUT/city-and-wilds-info-github.zip"
(cd "$STAGE" && zip -qr "$OUT/city-and-wilds-info-github.zip" city-and-wilds-info)
rm -rf "$STAGE"

echo "== Done: version $V"
ls -la "$OUT"
