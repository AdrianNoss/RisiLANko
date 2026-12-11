"""Holt CC0-Aufnahmen (Freesound) aus dem CC0-Teil von FSD50K.

    python3 fetch_fsd50k.py captions          # Beschreibungen nach caps.json
    python3 fetch_fsd50k.py audio 104029 ...  # Audiodaten als raw-<nr>.wav (Opus)

Braucht: pip install pyarrow huggingface_hub. Passende Nummern sucht man in
caps.json (z. B. nach "scream" und "male"), siehe README.md.
"""
import json
import sys

import pyarrow.parquet as pq
from huggingface_hub import HfFileSystem

BASE = "datasets/Atotti/fsd50k-cc0-Qwen3-Omni-captioned/data/"
FILES = 3
fs = HfFileSystem()


def parquet(i):
    return pq.ParquetFile(fs.open(f"{BASE}train-{i:05d}-of-{FILES:05d}.parquet", block_size=8 * 1024 * 1024))


def captions():
    out = []
    for i in range(FILES):
        pf = parquet(i)
        for rg in range(pf.num_row_groups):
            for j, r in enumerate(pf.read_row_group(rg, columns=["name", "caption"]).to_pylist()):
                out.append({"file": i, "rg": rg, "idx": j, **r})
    json.dump(out, open("caps.json", "w"))
    print(len(out), "Beschreibungen")


def audio(names):
    caps = json.load(open("caps.json"))
    groups = {}
    for x in caps:
        if x["name"] in names:
            groups.setdefault((x["file"], x["rg"]), []).append(x)
    for (f, rg), xs in groups.items():
        t = parquet(f).read_row_group(rg, columns=["name", "audio"])
        aud = t.column("audio").to_pylist()
        for x in xs:
            open(f"raw-{x['name']}.wav", "wb").write(aud[x["idx"]]["bytes"])
            print("raw-%s.wav" % x["name"])


if __name__ == "__main__":
    if sys.argv[1:2] == ["captions"]:
        captions()
    else:
        audio(set(sys.argv[2:]))
