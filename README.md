<h1 align="center">🎛️ Meat Loops</h1>

<p align="center">
  <strong>English</strong> · <a href="README.ru.md">Русский</a> · <a href="README.tr.md">Türkçe</a> · <a href="README.es.md">Español</a> · <a href="README.fr.md">Français</a> · <a href="README.de.md">Deutsch</a> · <a href="README.it.md">Italiano</a><br>
  <a href="README.zh.md">简体中文</a> · <a href="README.zh-TW.md">繁體中文</a> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a> · <a href="README.pt.md">Português</a> · <a href="README.vi.md">Tiếng Việt</a> · <a href="README.th.md">ไทย</a>
</p>

<p align="center"><strong>An open-source music production studio in your browser.</strong><br>
  Sequence drums, record melodies, mix with effects and export WAV on desktop or mobile.</p>

<p align="center">
  <a href="https://music.dabox.ru"><strong>▶ Launch Studio</strong></a> &nbsp;·&nbsp; <a href="https://github.com/SSSimons/Meat_loops/discussions">💬 Community</a> &nbsp;·&nbsp; <a href="https://github.com/SSSimons/Meat_loops/issues">🐛 Report a bug</a>
</p>

<p align="center">
  <a href="docs/screenshots/desktop.png"><img src="docs/screenshots/desktop.png" width="74%" alt="Meat Loops on desktop with the step sequencer, Playlist, Piano Roll and Mixer"></a>
  <a href="docs/screenshots/mobile.png"><img src="docs/screenshots/mobile.png" width="23.3%" alt="Touch keyboard on a phone with Glass FM selected"></a>
</p>

<h2 align="center">✨ Why Meat Loops?</h2>

| Advantage | Example |
| --- | --- |
| 🌐 **Browser-based** | Start making music without installing desktop software. |
| 🎹 **Familiar workflow** | Channel Rack, Piano Roll, Playlist and Mixer. |
| 📂 **FL Studio compatibility** | Import supported FLP, FLM, FSC and FST files. |
| 🎧 **Project preview** | Audition tracks and import just the parts you want. |
| 🎚️ **Built-in effects** | Shape your sound with instruments and audio effects. |
| 📱 **Mobile friendly** | Compose music from your phone or tablet. |
| 🐳 **Self-hosted** | Deploy your own music studio with Docker. |
| 🔓 **Open source** | Inspect, modify and extend the source code. |
| 💾 **WAV export** | Export your finished tracks directly from the browser. |

## 🚀 Quick start

Choose **Code → Download ZIP**, extract the archive and open a terminal next to `run.py`. Run one command below. The first launch needs internet access. For Python, make sure `venv` is available.

| Setup | Start | Stop |
| --- | --- | --- |
| Linux / macOS · Python 3.11+ | `python3 run.py` | `Ctrl+C` |
| Windows · Python 3.11+ | `py -3 run.py` | `Ctrl+C` |
| Docker Compose v2+ | `docker compose up -d --build` | `docker compose down` |

Open **[127.0.0.1:8765](http://127.0.0.1:8765)**. The **Night sketch** demo is ready to play.

> Local access is passwordless. Keep the port private. Python stores your library in `.meat-loops/`, Docker in the `studio-data` volume. Save project files separately.

## 🎹 Make your first loop

1. **Build a beat.** Switch to **PAT** and click steps in the **Deep kick** row of the Channel Rack. Press ▶ to hear the pattern.
2. **Write a melody.** Select **Glass FM** and draw notes in the Piano Roll. Drag a note’s right edge to change its length. On a phone, tap **Play** to use keys or pads.
3. **Arrange.** Double-click empty space in the Playlist to place the pattern, or drop your own WAV onto a track. Switch to **SONG** to hear the arrangement.
4. **Mix and export.** Adjust levels and add **FX** in the Mixer. Use **Save** to save an editable project and **WAV** to export audio.

## 🆕 What’s new in 0.99.21

Drop a project into the editor to preview it without replacing your work. Select tracks, patterns or scenes, link missing samples and insert the selection at the playhead.

- **FLM** · Import instrument layers, drum patterns and selected automation. Link the audio files used by sample-based instruments. FLM export is not yet available.
- **Project exchange** · Import and export MIDI (SMF 0/1) and DAWproject files. DAWproject can include embedded WAV audio. FLP export is in beta. ALS export for Live 11 and 12 is experimental.
- **Mixdown** · Export one WAV or a ZIP with separate WAV files for channels or mixer inserts. Keep the Meat Loops project for further editing.

📋 [Full changelog](CHANGELOG.md)

## 🧩 Architecture

- **Browser** · The JavaScript editor schedules notes and clips. Web Audio and AudioWorklets synthesize instruments, process effects and mix audio locally.
- **Python** · Starlette and Uvicorn serve the editor, manage separate libraries and parse FLP / FLM / ALS projects, FSC scores and FST presets.

Meat Loops runs without FL Studio or its DLLs. Import and plug-in support is partial, so playback can differ. The demo uses synthesized sounds. Bring your own samples for other projects.

## ⚖️ License

The Meat Loops source code is licensed under the [Apache License 2.0](LICENSE). Third-party media and presets retain their own licenses.

### 🛡️ Disclaimer

Meat Loops is provided “as is”, without warranties. To the extent permitted by law, the authors and contributors accept no liability for damages arising from its use. You are responsible for your use of the software and for having the rights to the material you import, record or share.

Meat Loops is an independent project. It is not affiliated with or endorsed by Image-Line.
