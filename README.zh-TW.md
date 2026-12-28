<h1 align="center">🎛️ Meat Loops</h1>

<p align="center">
  <a href="README.md">English</a> · <a href="README.ru.md">Русский</a> · <a href="README.tr.md">Türkçe</a> · <a href="README.es.md">Español</a> · <a href="README.fr.md">Français</a> · <a href="README.de.md">Deutsch</a> · <a href="README.it.md">Italiano</a><br>
  <a href="README.zh.md">简体中文</a> · <strong>繁體中文</strong> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a> · <a href="README.pt.md">Português</a> · <a href="README.vi.md">Tiếng Việt</a> · <a href="README.th.md">ไทย</a>
</p>

<p align="center"><strong>在瀏覽器中使用的開源音樂製作工作室。</strong><br>
  用電腦或手機編排節奏、錄製旋律、加入效果、混音並匯出 WAV。</p>

<p align="center">
  <a href="https://music.dabox.ru"><strong>▶ 開啟工作室</strong></a> &nbsp;·&nbsp; <a href="https://github.com/SSSimons/Meat_loops/discussions">💬 社群</a> &nbsp;·&nbsp; <a href="https://github.com/SSSimons/Meat_loops/issues">🐛 回報問題</a>
</p>

<p align="center">
  <a href="docs/screenshots/desktop.png"><img src="docs/screenshots/desktop.png" width="74%" alt="桌面網頁版的步進音序器、編曲視窗、鋼琴捲軸與混音器"></a>
  <a href="docs/screenshots/mobile.png"><img src="docs/screenshots/mobile.png" width="23.3%" alt="手機觸控鍵盤，目前音色為 Glass FM"></a>
</p>

<h2 align="center">✨ 為什麼選擇 Meat Loops？</h2>

| 優點 | 範例 |
| --- | --- |
| 🌐 **瀏覽器創作** | 無需安裝桌面軟體，開啟瀏覽器即可開始創作。 |
| 🎹 **熟悉的工作流程** | 使用通道架、鋼琴捲簾、播放列表和混音器製作音樂。 |
| 📂 **相容於 FL Studio** | 匯入支援的 FLP、FLM、FSC 和 FST 檔案。 |
| 🎧 **專案預覽** | 試聽各音軌，只匯入需要的部分。 |
| 🎚️ **內建效果器** | 使用樂器與音訊效果器塑造音色。 |
| 📱 **支援行動裝置** | 在手機或平板電腦上作曲。 |
| 🐳 **自行架設** | 使用 Docker 架設自己的音樂工作室。 |
| 🔓 **開放原始碼** | 檢視、修改及擴充原始碼。 |
| 💾 **匯出 WAV** | 直接從瀏覽器匯出完成的曲目。 |

## 🚀 快速開始

選擇 **Code → Download ZIP** 並解壓縮，在 `run.py` 所在的資料夾開啟終端機。從下表選一個啟動指令。首次啟動需要連網。使用 Python 時請確認已安裝 `venv` 模組。

| 執行環境 | 啟動 | 停止 |
| --- | --- | --- |
| Linux / macOS · Python 3.11+ | `python3 run.py` | `Ctrl+C` |
| Windows · Python 3.11+ | `py -3 run.py` | `Ctrl+C` |
| Docker Compose v2+ | `docker compose up -d --build` | `docker compose down` |

開啟 **[127.0.0.1:8765](http://127.0.0.1:8765)**，即可播放範例專案 **Night sketch**。

> 本機存取無需密碼，請勿將連接埠對外開放。Python 將素材庫存放在 `.meat-loops/` 資料夾，Docker 則使用 `studio-data` 磁碟區。請另外儲存專案檔。

## 🎹 製作第一段循環

1. **編排節奏。** 切換到 **PAT**，在通道架的 **Deep kick** 那一列點亮幾個步進格。按 ▶ 試聽目前的樂段。
2. **寫下旋律。** 選擇 **Glass FM**，在鋼琴捲簾中畫出音符，拖曳右邊緣調整音長。手機上點選 **演奏** 即可使用琴鍵或打擊墊。
3. **編曲。** 在播放列表的空白處按兩下加入樂段，或將自己的 WAV 拖曳到音軌上。切換到 **SONG** 試聽整首曲子。
4. **混音與匯出。** 在混音器調整音量，透過 **FX** 加入效果。點選 **儲存** 儲存可編輯的專案，或點選 **WAV** 匯出音訊。

## 🆕 版本更新 0.99.21

將專案拖曳到編輯器即可試聽，目前的專案會保持開啟。選擇音軌、樂段或場景，重新連結遺失的取樣檔，再將所選內容插入播放游標所在位置。

- **FLM** · 匯入 FLM 可保留樂器分層、鼓組節奏和部分自動化。請為使用取樣對應表的樂器連結所需的音訊檔。FLM 目前僅支援匯入。
- **專案交換** · 可匯入及匯出 MIDI（SMF 0/1）和內嵌 WAV 的 DAWproject 專案。FLP 匯出仍在測試階段，適用於 Live 11 和 12 的 ALS 匯出為實驗性功能。
- **混音匯出** · 將混音匯出成單一 WAV，或依通道或混音器軌道分別匯出 WAV 並打包成 ZIP。請保留 Meat Loops 專案，以便繼續編輯。

📋 [更新紀錄](CHANGELOG.md)

## 🧩 架構簡介

- **瀏覽器** · JavaScript 編輯器安排音符和片段的播放時間。Web Audio 與 AudioWorklet 在裝置上進行聲音合成、效果處理與混音。
- **伺服器** · Python、Starlette 和 Uvicorn 提供網頁介面，分開管理各使用者的素材庫，並解析 FLP / FLM / ALS 專案、FSC 樂譜和 FST 預設。

Meat Loops 無需安裝 FL Studio 或其 DLL。匯入功能與外掛程式支援尚未完整，播放效果可能有差異。範例專案使用合成音色，其他專案請自行加入取樣。

## ⚖️ 授權條款

Meat Loops 原始碼採用 [Apache License 2.0](LICENSE)。第三方素材和預設仍適用各自的授權條款。

### 🛡️ 免責聲明

Meat Loops 依現況提供，不附帶任何保證。在法律允許的範圍內，作者與貢獻者不對使用本軟體造成的損失負責。請對自己的使用行為負責，並確保您擁有匯入、錄製或分享素材所需的權利。

Meat Loops 是獨立專案，與 Image-Line 沒有關聯，也未獲其官方認可。
