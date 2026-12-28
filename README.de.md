<h1 align="center">🎛️ Meat Loops</h1>

<p align="center">
  <a href="README.md">English</a> · <a href="README.ru.md">Русский</a> · <a href="README.tr.md">Türkçe</a> · <a href="README.es.md">Español</a> · <a href="README.fr.md">Français</a> · <strong>Deutsch</strong> · <a href="README.it.md">Italiano</a><br>
  <a href="README.zh.md">简体中文</a> · <a href="README.zh-TW.md">繁體中文</a> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a> · <a href="README.pt.md">Português</a> · <a href="README.vi.md">Tiếng Việt</a> · <a href="README.th.md">ไทย</a>
</p>

<p align="center"><strong>Ein Open-Source-Studio für Musikproduktion direkt im Browser.</strong><br>
  Erstelle Beats, nimm Melodien auf, mische mit Effekten und exportiere WAV-Dateien am Computer oder auf dem Smartphone.</p>

<p align="center">
  <a href="https://music.dabox.ru"><strong>▶ Studio öffnen</strong></a> &nbsp;·&nbsp; <a href="https://github.com/SSSimons/Meat_loops/discussions">💬 Community</a> &nbsp;·&nbsp; <a href="https://github.com/SSSimons/Meat_loops/issues">🐛 Fehler melden</a>
</p>

<p align="center">
  <a href="docs/screenshots/desktop.png"><img src="docs/screenshots/desktop.png" width="74%" alt="Step-Sequencer, Playlist, Pianorolle und Mixer auf dem Desktop"></a>
  <a href="docs/screenshots/mobile.png"><img src="docs/screenshots/mobile.png" width="23.3%" alt="Touch-Keyboard mit Glass FM auf dem Smartphone"></a>
</p>

<h2 align="center">✨ Warum Meat Loops?</h2>

| Vorteil | Beispiel |
| --- | --- |
| 🌐 **Im Browser** | Mach Musik, ohne ein Programm auf deinem Computer zu installieren. |
| 🎹 **Vertraute Oberfläche** | Kanalrack, Pianorolle, Playlist und Mixer. |
| 📂 **Kompatibilität mit FL Studio** | Importiere unterstützte FLP-, FLM-, FSC- und FST-Dateien. |
| 🎧 **Projektvorschau** | Hör dir Spuren an und importiere nur die gewünschten Parts. |
| 🎚️ **Integrierte Effekte** | Gestalte deinen Sound mit Instrumenten und Audioeffekten. |
| 📱 **Für Mobilgeräte** | Komponiere auf deinem Smartphone oder Tablet. |
| 🐳 **Selbst hosten** | Richte dein eigenes Musikstudio mit Docker ein. |
| 🔓 **Open Source** | Lies, ändere und erweitere den Quellcode. |
| 💾 **WAV-Export** | Exportiere deine fertigen Tracks direkt aus dem Browser. |

## 🚀 Schnellstart

Lade das Archiv über **Code → Download ZIP** herunter, entpacke es und öffne ein Terminal im Ordner mit `run.py`. Wähle einen Startbefehl aus der Tabelle. Beim ersten Start brauchst du Internet. Für Python muss `venv` verfügbar sein.

| Umgebung | Start | Stopp |
| --- | --- | --- |
| Linux / macOS · Python 3.11+ | `python3 run.py` | `Ctrl+C` |
| Windows · Python 3.11+ | `py -3 run.py` | `Ctrl+C` |
| Docker Compose v2+ | `docker compose up -d --build` | `docker compose down` |

Öffne **[127.0.0.1:8765](http://127.0.0.1:8765)** und spiele das Demoprojekt **Night sketch** ab.

> Der lokale Zugriff ist ohne Passwort möglich. Gib den Port nicht im Internet frei. Python speichert die Bibliothek in `.meat-loops/`, Docker im Volume `studio-data`. Sichere deine Projekte separat.

## 🎹 Dein erster Loop

1. **Beat erstellen.** Wechsle zu **PAT** und aktiviere im Kanalrack ein paar Schritte in der Zeile **Deep kick**. Mit ▶ hörst du das Pattern.
2. **Melodie schreiben.** Wähle **Glass FM** und zeichne Noten in die Pianorolle. Ziehe am rechten Rand einer Note, um ihre Länge zu ändern. Auf dem Smartphone öffnet **Spielen** die Tasten und Pads.
3. **Arrangieren.** Platziere das Pattern per Doppelklick auf eine freie Stelle in der Playlist oder ziehe eine WAV-Datei auf eine Spur. In **SONG** hörst du das ganze Arrangement.
4. **Mischen und exportieren.** Passe im Mixer die Pegel an und füge über **FX** Effekte hinzu. **Speichern** speichert das bearbeitbare Projekt, **WAV** exportiert den Ton.

## 🆕 Neu in Version 0.99.21

Ziehe ein Projekt zum Vorhören in den Editor. Dein aktuelles Projekt bleibt geöffnet. Wähle Spuren, Patterns oder Szenen, verknüpfe fehlende Samples und füge die Auswahl an der Abspielposition ein.

- **FLM** · Der FLM-Import übernimmt Instrumentenebenen, Drum-Patterns und einen Teil der Automation. Verknüpfe die passenden Samples für samplebasierte Instrumente. Der FLM-Export ist noch nicht verfügbar.
- **Projektaustausch** · Importiere und exportiere MIDI (SMF 0/1) und DAWproject mit eingebetteten WAV-Dateien. Der FLP-Export ist in der Betaphase, der ALS-Export für Live 11 und 12 ist experimentell.
- **Abmischen** · Exportiere den Mix als WAV-Datei oder lade ein ZIP mit einer WAV-Datei pro Kanal oder Mixer-Spur herunter. Speichere das Meat Loops-Projekt zur weiteren Bearbeitung.

📋 [Änderungsprotokoll](CHANGELOG.md)

## 🧩 Architektur

- **Browser** · Der JavaScript-Editor plant die Wiedergabe von Noten und Clips. Web Audio und AudioWorklet übernehmen Synthese, Effekte und Mischung auf deinem Gerät.
- **Server** · Python, Starlette und Uvicorn liefern die Oberfläche aus, verwalten getrennte Bibliotheken und lesen FLP / FLM / ALS-Projekte, FSC-Notenfolgen und FST-Presets.

Meat Loops läuft ohne FL Studio oder dessen DLLs. Import und Plug-ins werden teilweise unterstützt, daher kann der Klang abweichen. Die Demo nutzt synthetisch erzeugte Klänge. Füge für andere Projekte eigene Samples hinzu.

## ⚖️ Lizenz

Der Quellcode von Meat Loops steht unter der [Apache License 2.0](LICENSE). Für Medien und Presets Dritter gelten deren eigene Lizenzen.

### 🛡️ Haftungsausschluss

Meat Loops wird ohne Gewähr bereitgestellt. Soweit gesetzlich zulässig, haften die Autoren und Mitwirkenden nicht für Schäden aus der Nutzung. Du bist für deine Nutzung der Software verantwortlich und musst die nötigen Rechte an importierten, aufgenommenen oder geteilten Inhalten besitzen.

Meat Loops ist ein unabhängiges Projekt. Es besteht keine Verbindung zu Image-Line und keine offizielle Unterstützung durch das Unternehmen.
