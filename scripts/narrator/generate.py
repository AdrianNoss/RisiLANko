#!/usr/bin/env python3
"""Erzeugt die Sprecher-Ansagen als MP3 aus client/src/narrator-lines.json.

Stimme: generische Synthesestimme (espeak-ng mit MBROLA-Diphonen), mit sox
tiefer und rauer gemacht. Keine Nachahmung realer Sprecher.

Benötigt: espeak-ng, mbrola, mbrola-de6, mbrola-us2, sox, ffmpeg
(Debian/Ubuntu: apt install espeak-ng mbrola mbrola-de6 mbrola-us2 sox libsox-fmt-all ffmpeg)

Aufruf aus dem Repo-Wurzelverzeichnis:  python3 scripts/narrator/generate.py
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
LINES = os.path.join(ROOT, "client", "src", "narrator-lines.json")
OUT = os.path.join(ROOT, "client", "public", "audio", "narrator")

VOICES = {
    # Sprache: (espeak-Stimme, Tempo, Grundton)
    "de": ("mb-de6", "135", "25"),
    "en": ("mb-us2", "140", "25"),
}
# Tiefer, etwas Bass, leichte Verzerrung (rau), kurzer Hall, normalisiert.
SOX_EFFECTS = ["gain", "-8", "pitch", "-180", "bass", "+5", "overdrive", "4", "10", "reverb", "15", "40", "50", "norm", "-1"]


def render(lang: str, text: str, target: str) -> None:
    voice, speed, pitch = VOICES[lang]
    with tempfile.TemporaryDirectory() as tmp:
        raw = os.path.join(tmp, "raw.wav")
        rough = os.path.join(tmp, "rough.wav")
        subprocess.run(["espeak-ng", "-v", voice, "-s", speed, "-p", pitch, "-w", raw, text], check=True)
        subprocess.run(["sox", "-R", raw, rough, *SOX_EFFECTS], check=True)
        subprocess.run(
            ["ffmpeg", "-loglevel", "error", "-y", "-i", rough, "-ac", "1", "-b:a", "48k", "-map_metadata", "-1", "-fflags", "+bitexact", target],
            check=True,
        )


def main() -> int:
    for tool in ("espeak-ng", "sox", "ffmpeg"):
        if not shutil.which(tool):
            print(f"{tool} fehlt", file=sys.stderr)
            return 1
    with open(LINES, encoding="utf-8") as f:
        data = json.load(f)
    count = 0
    for lang in VOICES:
        folder = os.path.join(OUT, lang)
        shutil.rmtree(folder, ignore_errors=True)
        os.makedirs(folder)
        continents = data["continents"][lang]
        for moment, variants in data[lang].items():
            for i, line in enumerate(variants):
                spoken = line.get("speak", line["text"])
                if "{continent}" in spoken:
                    jobs = [(spoken.replace("{continent}", name), f"{moment}-{cid}-{i}.mp3") for cid, name in continents.items()]
                else:
                    jobs = [(spoken, f"{moment}-{i}.mp3")]
                for text, name in jobs:
                    if "{" in text:
                        print(f"{lang}/{moment}[{i}]: Platzhalter in gesprochenem Text: {text}", file=sys.stderr)
                        return 1
                    text = text[0].upper() + text[1:]
                    render(lang, text, os.path.join(folder, name))
                    count += 1
    print(f"{count} Ansagen erzeugt in {os.path.relpath(OUT, ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
