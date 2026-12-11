#!/usr/bin/env python3
"""Erzeugt die Sprecher-Ansagen als MP3 aus client/src/narrator-lines.json.

Stimmen (generische Synthesestimmen, keine Nachahmung realer Sprecher):
  de: Piper, Stimme "karlsson" (de_DE-karlsson-low)
  en: Chatterbox Multilingual, Klangvorlage ref-onyx.flac (selbst synthetisch,
      erzeugt mit der Kokoro-Stimme "am_onyx")

Chatterbox würfelt; jede englische Ansage wird deshalb mehrfach erzeugt und per
Spracherkennung (faster-whisper) der Take behalten, der dem Text am nächsten kommt.

Einrichtung (Python 3.11, einmalig; lädt beim ersten Lauf Modelle von Hugging Face):
  python3.11 -m venv .venv-narrator
  .venv-narrator/bin/pip install -r scripts/narrator/requirements.txt
  sudo apt install ffmpeg

Aufruf aus dem Repo-Wurzelverzeichnis:
  .venv-narrator/bin/python scripts/narrator/generate.py            # alles
  .venv-narrator/bin/python scripts/narrator/generate.py --lang en  # nur eine Sprache
  .venv-narrator/bin/python scripts/narrator/generate.py --lang en --only stage3-1.mp3  # einzelne Datei neu
"""
import argparse
import difflib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import urllib.request
import wave

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
LINES = os.path.join(ROOT, "client", "src", "narrator-lines.json")
OUT = os.path.join(ROOT, "client", "public", "audio", "narrator")
CACHE = os.path.join(os.path.expanduser("~"), ".cache", "risilanko-narrator")

PIPER_VOICE = "de/de_DE/karlsson/low/de_DE-karlsson-low"
PIPER_URL = "https://huggingface.co/rhasspy/piper-voices/resolve/main/"
EN_REFERENCE = os.path.join(HERE, "ref-onyx.flac")
EN_TAKES = 8  # höchstens so viele Versuche pro englischer Ansage
EN_SETTINGS = dict(exaggeration=0.75, cfg_weight=0.3, temperature=0.7)


def piper_model() -> str:
    os.makedirs(CACHE, exist_ok=True)
    model = os.path.join(CACHE, os.path.basename(PIPER_VOICE) + ".onnx")
    for suffix in (".onnx", ".onnx.json"):
        target = os.path.join(CACHE, os.path.basename(PIPER_VOICE) + suffix)
        if not os.path.exists(target):
            print(f"Lade {os.path.basename(target)} ...")
            urllib.request.urlretrieve(PIPER_URL + PIPER_VOICE + suffix, target)
    return model


class German:
    def __init__(self):
        from piper import PiperVoice
        from piper.config import SynthesisConfig

        self.voice = PiperVoice.load(piper_model())
        self.config = SynthesisConfig(length_scale=1.1)

    def render(self, text: str, wav: str) -> None:
        with wave.open(wav, "wb") as w:
            self.voice.synthesize_wav(text, w, syn_config=self.config)


class English:
    def __init__(self):
        import torch
        from chatterbox.mtl_tts import ChatterboxMultilingualTTS
        from faster_whisper import WhisperModel

        self.torch = torch
        self.tts = ChatterboxMultilingualTTS.from_pretrained(device="cuda" if torch.cuda.is_available() else "cpu")
        self.asr = WhisperModel("small", device="cpu", compute_type="int8")

    @staticmethod
    def _norm(s: str) -> str:
        return re.sub(r"[^a-z ]", "", s.lower()).strip()

    def render(self, text: str, wav: str) -> None:
        import torchaudio

        best = None
        for seed in range(EN_TAKES):
            self.torch.manual_seed(seed)
            audio = self.tts.generate(text, language_id="en", audio_prompt_path=EN_REFERENCE, **EN_SETTINGS)
            torchaudio.save(wav, audio, self.tts.sr)
            heard = "".join(s.text for s in self.asr.transcribe(wav, language="en")[0])
            score = difflib.SequenceMatcher(None, self._norm(text), self._norm(heard)).ratio()
            if best is None or score > best[0]:
                best = (score, audio)
            if score >= 0.97:
                break
        torchaudio.save(wav, best[1], self.tts.sr)
        if best[0] < 0.9:
            print(f"  Achtung, unsicherer Take ({best[0]:.2f}): {text}", file=sys.stderr)


def to_mp3(wav: str, target: str) -> None:
    subprocess.run(
        ["ffmpeg", "-loglevel", "error", "-y", "-i", wav, "-af", "loudnorm=I=-16:TP=-1.5", "-ac", "1", "-ar", "24000",
         "-b:a", "64k", "-map_metadata", "-1", "-fflags", "+bitexact", target],
        check=True,
    )


def jobs_for(data: dict, lang: str):
    continents = data["continents"][lang]
    for moment, variants in data[lang].items():
        for i, line in enumerate(variants):
            spoken = line.get("speak", line["text"])
            if "{continent}" in spoken:
                items = [(spoken.replace("{continent}", name), f"{moment}-{cid}-{i}.mp3") for cid, name in continents.items()]
            else:
                items = [(spoken, f"{moment}-{i}.mp3")]
            for text, name in items:
                if "{" in text:
                    raise ValueError(f"{lang}/{moment}[{i}]: Platzhalter in gesprochenem Text: {text}")
                yield text[0].upper() + text[1:], name


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--lang", choices=["de", "en"], action="append", help="nur diese Sprache(n) erzeugen")
    parser.add_argument("--only", action="append", metavar="DATEI", help="nur diese Datei(en) neu erzeugen, z. B. stage1-0.mp3")
    args = parser.parse_args()
    if not shutil.which("ffmpeg"):
        print("ffmpeg fehlt", file=sys.stderr)
        return 1
    with open(LINES, encoding="utf-8") as f:
        data = json.load(f)
    count = 0
    for lang in args.lang or ["de", "en"]:
        jobs = [(t, n) for t, n in jobs_for(data, lang) if not args.only or n in args.only]
        if not jobs:
            continue
        engine = German() if lang == "de" else English()
        folder = os.path.join(OUT, lang)
        if not args.only:
            shutil.rmtree(folder, ignore_errors=True)
        os.makedirs(folder, exist_ok=True)
        with tempfile.TemporaryDirectory() as tmp:
            wav = os.path.join(tmp, "take.wav")
            for text, name in jobs:
                print(f"{lang}/{name}: {text}")
                engine.render(text, wav)
                to_mp3(wav, os.path.join(folder, name))
                count += 1
    print(f"{count} Ansagen erzeugt in {os.path.relpath(OUT, ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
