# Kampfgeräusche (Schreie und Jubel)

Quelle: CC0-Aufnahmen von Freesound aus dem FSD50K-Datensatz.

1. `python3 fetch_fsd50k.py captions` lädt alle Beschreibungen nach caps.json,
   `python3 fetch_fsd50k.py audio <Nummern>` die Aufnahmen (braucht `pip install pyarrow huggingface_hub`).
2. Zuschnitt mit ffmpeg, z. B. für Schreie:

   ```sh
   ffmpeg -i raw-104029.wav -af "silenceremove=start_periods=1:start_threshold=-40dB,atrim=0:1.6,afade=t=out:st=1.2:d=0.4,loudnorm=I=-16:TP=-1.5,aresample=44100" -ac 1 -b:a 96k scream-0.mp3
   ```

   Jubel kurz: 2,2 s mit 0,8 s Ausblenden; lang: 5 bis 6 s mit 1,5 bis 2 s Ausblenden.
3. Neue Dateien in `client/public/audio/sfx/CREDITS.md` eintragen und die
   Listen in `client/src/sound.ts` ergänzen.

Eigene Aufnahmen (z. B. von der LAN-Party) einfach unter denselben Namen ablegen.
