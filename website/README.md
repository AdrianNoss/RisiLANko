# Projektseite (Hugo)

Quelle der Seite <https://adriannoss.github.io/RisiLANko/> (Englisch) und `/de/` (Deutsch). Hugo ohne Extended,
eigenes Theme `themes/risilanko` im Look des Spiels (Pergament, Tinte, Siegellack), kein Node, keine fremden Hosts.
Veröffentlicht wird über `.github/workflows/pages.yml`; einmalig in den Repo-Einstellungen
Settings → Pages → Source „GitHub Actions“ wählen.

```bash
cd website
hugo server                     # http://localhost:1313/RisiLANko/
hugo --minify --panicOnWarning  # vor dem Commit
```

| Pfad | Inhalt |
|---|---|
| `hugo.toml` | Konfiguration; Domain-Wechsel: `baseURL` (+ `static/CNAME`) |
| `i18n/{en,de}.yaml` | Texte der Seite |
| `data/features.yaml` | große Funktionen mit Screenshot (Feld `shot` = Dateiname in `docs/screenshots/`) |
| `data/more.yaml`, `round.yaml`, `ai.yaml`, `gallery.yaml`, `install.yaml` | weitere Abschnitte der Startseite (Felder `de`/`en`) |
| `../CHANGELOG.md`, `../CHANGELOG.de.md` | Seite `/changelog/` bzw. `/de/changelog/` (per Mount, Titel per `cascade` in `content/_index.*.md`) |
| `themes/risilanko/` | Layouts, CSS, Lightbox-Skript, Strich-Icons |

Bilder kommen per Mount direkt aus dem Repo: Screenshots aus `docs/screenshots/` (Deutsch) und
`docs/screenshots/en/` (Englisch), Banner aus `docs/banner.jpg` und `docs/banner-en.jpg` (Vorschaubild für Links),
Logo und Favicons, und die Pergamentkarte `maps/erde/map.svg` als Hintergrund (Beschriftungen entfernt das Theme
beim Bauen). Neue Screenshots: siehe „Screenshots“ in der README; die Seite übernimmt sie beim nächsten Bauen.
