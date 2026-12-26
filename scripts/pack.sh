#!/usr/bin/env bash
# KYUMI Page Translator — build a release ZIP for GitHub Releases.
#
# Produces dist/kyumi-page-translator-<version>.zip containing ONLY what a
# browser needs to load the unpacked extension (manifest.json at the zip root):
# manifest, background, shared/, content/, popup/, options/, icons/, _locales/.
# Tests, docs, sources (README/CHANGELOG/LICENSE) and .git are excluded.
#
# Usage:
#   scripts/pack.sh            # version from manifest.json
#   scripts/pack.sh 1.2.0      # override (must match manifest if you pass one)
#
# The zip is what you attach to a GitHub Release:
#   gh release create v<version> dist/kyumi-page-translator-<version>.zip \
#       --title "KYUMI Page Translator <version>" \
#       --notes-file <(sed -n '/^## \[<version>\]/,/^## \[/p' CHANGELOG.md | sed '$d')

set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

VERSION="${1:-$(python3 -c "import json;print(json.load(open('manifest.json'))['version'])")}"
OUT_DIR="$ROOT/dist"
ZIP_NAME="kyumi-page-translator-$VERSION.zip"
ZIP_PATH="$OUT_DIR/$ZIP_NAME"

# Files that make up the extension (order matters for readability of `unzip -l`).
ITEMS=(
  manifest.json
  background.js
  shared
  content
  popup
  options
  icons
  _locales
)

# sanity: manifest version must match when explicitly passed
MANIFEST_VERSION="$(python3 -c "import json;print(json.load(open('manifest.json'))['version'])")"
if [ "$MANIFEST_VERSION" != "$VERSION" ]; then
  echo "error: manifest.json version is $MANIFEST_VERSION, but you asked for $VERSION" >&2
  exit 1
fi

mkdir -p "$OUT_DIR"
rm -f "$ZIP_PATH"

# zip from the repo root so manifest.json ends up at the archive root.
zip -qr "$ZIP_PATH" "${ITEMS[@]}"

echo "$ZIP_PATH"
unzip -l "$ZIP_PATH" | tail -3
