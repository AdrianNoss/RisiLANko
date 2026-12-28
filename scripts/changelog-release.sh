#!/usr/bin/env bash
# Vom Release-Workflow aufgerufen: sammelt zuerst die Einträge aus changelog.d/ ein, macht dann in CHANGELOG.md und CHANGELOG.de.md aus dem Abschnitt
# „Unreleased“ / „Unveröffentlicht“ die neue Version und legt darüber einen leeren Abschnitt an.
# Gibt die englischen Einträge der neuen Version aus (für die Notizen des GitHub-Release).
#
#   scripts/changelog-release.sh 1.2.3 [2026-12-15]
set -euo pipefail
version="$1"
date="${2:-$(date -u +%F)}"
root="$(cd "$(dirname "$0")/.." && pwd)"

"$root/scripts/changelog-collect.sh"

promote() { # Datei, Überschrift des offenen Abschnitts
  local file="$1" open="$2"
  grep -qx "## $open" "$file" || { echo "::error::$file: Abschnitt „## $open“ fehlt" >&2; exit 1; }
  awk -v open="## $open" -v head="## $version – $date" '
    $0 == open && !done { print; print ""; print head; done = 1; next }
    { print }' "$file" > "$file.tmp"
  mv "$file.tmp" "$file"
}
promote "$root/CHANGELOG.md" "Unreleased"
promote "$root/CHANGELOG.de.md" "Unveröffentlicht"

# Einträge der neuen Version (bis zur nächsten Versionsüberschrift), ohne Leerzeilen am Rand
awk -v head="## $version – $date" '
  $0 == head { on = 1; next }
  on && /^## / { exit }
  on { print }' "$root/CHANGELOG.md" | sed -e '/./,$!d' | tac | sed -e '/./,$!d' | tac
