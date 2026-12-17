<h1 align="center">🎛️ Meat Loops</h1>

<p align="center">
  <a href="README.md">English</a> · <a href="README.ru.md">Русский</a> · <a href="README.tr.md">Türkçe</a> · <a href="README.es.md">Español</a> · <a href="README.fr.md">Français</a> · <a href="README.de.md">Deutsch</a> · <strong>Italiano</strong><br>
  <a href="README.zh.md">简体中文</a> · <a href="README.zh-TW.md">繁體中文</a> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a> · <a href="README.pt.md">Português</a> · <a href="README.vi.md">Tiếng Việt</a> · <a href="README.th.md">ไทย</a>
</p>

<p align="center"><strong>Uno studio di produzione musicale open source nel tuo browser.</strong><br>
  Crea ritmi, registra melodie, mixa con effetti ed esporta in WAV dal computer o dal telefono.</p>

<p align="center">
  <a href="https://music.dabox.ru"><strong>▶ Apri lo studio</strong></a> &nbsp;·&nbsp; <a href="https://github.com/SSSimons/Meat_loops/discussions">💬 Community</a> &nbsp;·&nbsp; <a href="https://github.com/SSSimons/Meat_loops/issues">🐛 Segnala un problema</a>
</p>

<p align="center">
  <a href="docs/screenshots/desktop.png"><img src="docs/screenshots/desktop.png" width="74%" alt="Sequencer, Playlist, Piano Roll e mixer sul computer"></a>
  <a href="docs/screenshots/mobile.png"><img src="docs/screenshots/mobile.png" width="23.3%" alt="Tastiera touch con Glass FM sul telefono"></a>
</p>

<h2 align="center">✨ Why Meat Loops?</h2>

<table align="center">
  <thead>
    <tr><th>Vantaggio</th><th>Esempio</th></tr>
  </thead>
  <tbody>
    <tr><td>🌐 <strong>Nel browser</strong></td><td>Inizia a creare musica senza installare programmi sul computer.</td></tr>
    <tr><td>🎹 <strong>Interfaccia familiare</strong></td><td>Channel Rack, Piano Roll, Playlist e Mixer.</td></tr>
    <tr><td>📂 <strong>Compatibilità con FL Studio</strong></td><td>Importa i file FLP, FSC e FST supportati.</td></tr>
    <tr><td>🎚️ <strong>Effetti integrati</strong></td><td>Modella il tuo suono con strumenti ed effetti audio.</td></tr>
    <tr><td>📱 <strong>Su dispositivi mobili</strong></td><td>Componi musica sul telefono o sul tablet.</td></tr>
    <tr><td>🐳 <strong>Sul tuo server</strong></td><td>Configura il tuo studio musicale con Docker.</td></tr>
    <tr><td>🔓 <strong>Open source</strong></td><td>Esplora, modifica ed estendi il codice sorgente.</td></tr>
    <tr><td>💾 <strong>Esportazione WAV</strong></td><td>Esporta i tuoi brani finiti direttamente dal browser.</td></tr>
  </tbody>
</table>

## 🚀 Avvio rapido

Seleziona **Code → Download ZIP**, estrai l’archivio e apri un terminale nella cartella che contiene `run.py`. Esegui uno dei comandi di avvio. Il primo avvio richiede Internet. Se usi Python, verifica che sia disponibile `venv`.

| Ambiente | Avvio | Arresto |
| --- | --- | --- |
| Linux / macOS · Python 3.11+ | `python3 run.py` | `Ctrl+C` |
| Windows · Python 3.11+ | `py -3 run.py` | `Ctrl+C` |
| Docker Compose v2+ | `docker compose up -d --build` | `docker compose down` |

Apri **[127.0.0.1:8765](http://127.0.0.1:8765)** per ascoltare il progetto demo **Night sketch**.

> L’accesso locale è senza password. Non esporre la porta a Internet. Python salva la libreria in `.meat-loops/`, Docker nel volume `studio-data`. Salva i progetti separatamente.

## 🎹 Il tuo primo loop

1. **Crea un ritmo.** Seleziona **PAT** e attiva alcuni passi nella riga **Deep kick** del Channel Rack. Premi ▶ per ascoltare il pattern.
2. **Scrivi una melodia.** Seleziona **Glass FM** e disegna le note nel Piano Roll. Trascina il bordo destro di una nota per cambiarne la durata. Sul telefono, tocca **Играть** per accedere a tastiera e pad.
3. **Crea l’arrangiamento.** Fai doppio clic su uno spazio vuoto della Playlist per inserire il pattern oppure trascina un WAV su una traccia. Passa a **SONG** per ascoltare il brano.
4. **Mixa ed esporta.** Regola i livelli e aggiungi effetti con **FX** nel mixer. **Сохранить** salva il progetto modificabile, **WAV** esporta l’audio.

## 🧩 Architettura

- **Browser** · L’editor JavaScript pianifica la riproduzione di note e clip. Web Audio e AudioWorklet gestiscono sintesi, effetti e mixaggio sul dispositivo.
- **Server** · Python, Starlette e Uvicorn forniscono l’interfaccia, separano le librerie degli utenti e leggono progetti FLP, partiture FSC e preset FST.

Meat Loops funziona senza FL Studio e le sue DLL. Il supporto per l’importazione e i plugin è parziale, quindi il suono può variare. La demo usa suoni sintetizzati. Per altri progetti aggiungi i tuoi campioni.

## ⚖️ Licenza

Il codice sorgente di Meat Loops è distribuito con licenza [Apache License 2.0](LICENSE). I contenuti e i preset di terzi mantengono le rispettive licenze.

### 🛡️ Limitazione di responsabilità

Meat Loops viene fornito così com’è, senza garanzie. Nei limiti consentiti dalla legge, gli autori e i collaboratori non rispondono dei danni derivanti dall’uso. Sei responsabile dell’uso del software e devi disporre dei diritti necessari per il materiale che importi, registri o condividi.

Meat Loops è un progetto indipendente, senza affiliazione o approvazione ufficiale da parte di Image-Line.
