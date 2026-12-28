# Regeln für Pull Requests

Damit offene Pull Requests nicht nach jedem Merge kollidieren:

- **Changelog:** `CHANGELOG.md` und `CHANGELOG.de.md` nicht anfassen. Stattdessen zwei neue Dateien in
  `changelog.d/` anlegen (`<name>.en.md` und `<name>.de.md`), Format in `changelog.d/README.md`.
- **Screenshots:** vorhandene Bilder in `docs/screenshots/` nicht neu erzeugen oder committen. Das macht der
  Workflow `screenshots.yml` nach jedem Release oder auf Knopfdruck. Nur ganz neue Bilder (neuer Dateiname)
  gehören in den Pull Request. Wenn sich die Bedienung ändert, `scripts/screenshots/take.cjs` anpassen.
- **Code:** neue Texte, Stile und Tests neben den verwandten Code setzen, nicht ans Dateiende hängen.
