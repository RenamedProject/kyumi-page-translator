#!/usr/bin/env bash
# KYUMI Page Translator — release helper.
#
# Bumps the version everywhere, checks that the CHANGELOG has a section for it,
# runs the unit tests, builds the release ZIP and creates the git tag.
#
# Usage:
#   scripts/release.sh 1.2.0            # full local release: bump, test, pack, tag
#   scripts/release.sh 1.2.0 --push     # ... + git push main + tag
#   scripts/release.sh 1.2.0 --no-bump  # version already bumped (only test/pack/tag)
#
# After the tag is on GitHub, create the Release and attach the ZIP:
#   gh release create v1.2.0 dist/kyumi-page-translator-1.2.0.zip \
#       --title "KYUMI Page Translator 1.2.0" \
#       --notes-file <(sed -n '/^## \[1.2.0\]/,/^## \[/p' CHANGELOG.md | sed '$d')
# (or upload the ZIP by hand on the GitHub Releases page).
#
# The script never pushes by default: pushing needs GitHub credentials.

set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

VERSION="${1:-}"
if [ -z "$VERSION" ]; then
  echo "usage: scripts/release.sh <version> [--push] [--no-bump]" >&2
  exit 2
fi
if ! [[ "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "error: version must look like X.Y.Z, got '$VERSION'" >&2
  exit 2
fi

PUSH=0
NO_BUMP=0
for a in "${@:2}"; do
  case "$a" in
    --push) PUSH=1 ;;
    --no-bump) NO_BUMP=1 ;;
    *) echo "error: unknown option '$a'" >&2; exit 2 ;;
  esac
done

if [ "$NO_BUMP" -eq 0 ]; then
  echo "==> bump version to $VERSION"
  python3 - "$VERSION" <<'PY'
import json, re, sys

version = sys.argv[1]

def edit(path, fn):
    with open(path, encoding="utf-8") as f:
        data = f.read()
    out = fn(data)
    if out != data:
        with open(path, "w", encoding="utf-8") as f:
            f.write(out)

edit("manifest.json", lambda s: re.sub(r'"version"\s*:\s*"[^"]+"', f'"version": "{version}"', s, count=1))

for loc in ("en", "ru", "de", "uk"):
    def fix(s, loc=loc):
        d = json.loads(s)
        if "version" in d:
            d["version"]["message"] = version
        return json.dumps(d, ensure_ascii=False, indent=2) + "\n"
    edit(f"_locales/{loc}/messages.json", fix)

edit("README.md", lambda s: re.sub(r"badge/version-[0-9.]+-", f"badge/version-{version}-", s))
PY
fi

echo "==> check CHANGELOG has a section for $VERSION"
if ! grep -q "^## \[$VERSION\]" CHANGELOG.md; then
  echo "error: CHANGELOG.md has no '## [$VERSION]' section — add it first" >&2
  exit 1
fi

echo "==> manifest version matches"
MANIFEST_VERSION="$(python3 -c "import json;print(json.load(open('manifest.json'))['version'])")"
if [ "$MANIFEST_VERSION" != "$VERSION" ]; then
  echo "error: manifest.json is $MANIFEST_VERSION, expected $VERSION" >&2
  exit 1
fi

echo "==> unit tests"
node tests/run.js

echo "==> pack ZIP"
"$ROOT/scripts/pack.sh" "$VERSION"

if ! git rev-parse -q --verify "refs/tags/v$VERSION" >/dev/null 2>&1; then
  echo "==> commit"
  git add -A
  if ! git diff --cached --quiet; then
    git -c user.name=RenamedProject \
        -c user.email=373352375+RenamedProject@users.noreply.github.com \
        commit -q -m "Release $VERSION"
  fi
  echo "==> tag v$VERSION"
  git -c user.name=RenamedProject \
      -c user.email=373352375+RenamedProject@users.noreply.github.com \
      tag -a "v$VERSION" -m "KYUMI Page Translator $VERSION"
else
  echo "==> tag v$VERSION already exists, skipping"
fi

if [ "$PUSH" -eq 1 ]; then
  echo "==> push main + tag"
  git push origin main
  git push origin "v$VERSION"
fi

echo
echo "done: dist/kyumi-page-translator-$VERSION.zip"
echo "next: create the GitHub Release for tag v$VERSION and attach the ZIP"
