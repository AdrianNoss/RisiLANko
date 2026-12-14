#!/bin/sh
# Neue Version vorbereiten: setzt die Versionsnummer in client/package.json
# (und package-lock.json). Danach committen, auf main mergen und auf GitHub
# ein Release mit dem Tag v<version> veröffentlichen; der Workflow
# .github/workflows/release.yml baut dann das Docker-Image.
#
#   scripts/release.sh 0.2.0
set -eu
version="${1:-}"
case "$version" in
  v*) version="${version#v}" ;;
esac
if ! echo "$version" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$'; then
  echo "Aufruf: $0 <version>, etwa $0 0.2.0" >&2
  exit 1
fi
cd "$(dirname "$0")/../client"
npm version "$version" --no-git-tag-version --allow-same-version >/dev/null
echo "Version $version gesetzt. Nächste Schritte:"
echo "  git commit -am \"Version $version\" und auf main mergen"
echo "  Release v$version auf GitHub veröffentlichen (Tag v$version auf main)"
