#!/usr/bin/env bash
# Trägt die Einzeldateien aus changelog.d/ in CHANGELOG.md und CHANGELOG.de.md ein, unter
# „Unreleased“ / „Unveröffentlicht“, und löscht sie danach. Schon vorhandene Einträge bleiben stehen.
# Aufgerufen vom Release-Workflow (über changelog-release.sh) und vor dem Bauen der Projektseite.
# Format der Dateien: changelog.d/README.md
set -euo pipefail
shopt -s nullglob
root="$(cd "$(dirname "$0")/.." && pwd)"
dir="$root/changelog.d"

for f in "$dir"/*.md; do
  case "$f" in
    */README.md) ;;
    *.en.md) [ -s "${f%.en.md}.de.md" ] || { echo "::error::${f#"$root"/}: deutsche Fassung (.de.md) fehlt" >&2; exit 1; } ;;
    *.de.md) [ -s "${f%.de.md}.en.md" ] || { echo "::error::${f#"$root"/}: englische Fassung (.en.md) fehlt" >&2; exit 1; } ;;
    *) echo "::error::${f#"$root"/}: Name muss auf .en.md oder .de.md enden" >&2; exit 1 ;;
  esac
done

collect() { # Changelog, offener Abschnitt, erlaubte Überschriften (mit | getrennt), Einzeldateien
  local file="$1" open="$2" kinds="$3"
  shift 3
  [ $# -gt 0 ] || return 0
  grep -qx "## $open" "$file" || { echo "::error::$file: Abschnitt „## $open“ fehlt" >&2; exit 1; }
  awk -v open="## $open" -v kinds="$kinds" '
    function fail(msg) { print "::error::" FILENAME ": " msg > "/dev/stderr"; failed = 1; exit 1 }
    # Zeile eines Eintrags unter ihrer Überschrift sammeln
    function take(line) {
      sub(/\r$/, "", line)
      if (line ~ /^[ \t]*$/) return
      if (line ~ /^### /) {
        kind = substr(line, 5)
        if (!(kind in known)) fail("unbekannte Überschrift „" kind "“, erlaubt: " kinds)
        return
      }
      if (line ~ /^#/ || kind == "") fail("Eintrag ohne Überschrift „### …“: " line)
      body[kind] = body[kind] line "\n"
    }
    function flush_open(  i) {
      print ""
      for (i = 1; i <= n; i++) if (body[order[i]] != "") printf "### %s\n%s\n", order[i], body[order[i]]
    }
    BEGIN { n = split(kinds, order, "|"); for (i = 1; i <= n; i++) known[order[i]] = 1 }
    FNR == 1 { files++; kind = "" }
    files < ARGC - 1 { take($0); next }           # Einzeldateien
    # Danach das Changelog selbst: der offene Abschnitt wird gesammelt und neu geschrieben
    $0 == open && !done { print; inside = 1; done = 1; kind = ""; next }
    inside && /^## / { inside = 0; flush_open() }
    inside { take($0); next }
    { print }
    END { if (!failed && inside) flush_open() }' "$@" "$file" > "$file.tmp" || { rm -f "$file.tmp"; exit 1; }
}
en=("$dir"/*.en.md)
de=("$dir"/*.de.md)
collect "$root/CHANGELOG.md" "Unreleased" "Added|Changed|Fixed|Removed" "${en[@]}"
collect "$root/CHANGELOG.de.md" "Unveröffentlicht" "Neu|Geändert|Behoben|Entfernt" "${de[@]}"

# Erst wenn beide Sprachen fehlerfrei sind, wird etwas geändert
if [ ${#en[@]} -gt 0 ]; then
  mv "$root/CHANGELOG.md.tmp" "$root/CHANGELOG.md"
  mv "$root/CHANGELOG.de.md.tmp" "$root/CHANGELOG.de.md"
  rm "${en[@]}" "${de[@]}"
fi
