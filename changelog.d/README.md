# Einträge fürs Änderungsprotokoll

Jeder Pull Request legt hier zwei eigene Dateien an, statt `CHANGELOG.md` und `CHANGELOG.de.md` zu ändern.
So gibt es dort keine Merge-Konflikte mehr.

- `kurzer-name.en.md` (Englisch), Überschriften `### Added`, `### Changed`, `### Fixed`, `### Removed`
- `kurzer-name.de.md` (Deutsch), Überschriften `### Neu`, `### Geändert`, `### Behoben`, `### Entfernt`

Beispiel `lobby-farben.de.md`:

```markdown
### Neu
- In der Lobby lassen sich eigene Farben wählen.
```

Beim Release trägt `scripts/changelog-collect.sh` alle Einträge in die beiden Changelogs ein und löscht die Dateien.
Die Projektseite zeigt sie schon vorher unter „Unveröffentlicht“.
