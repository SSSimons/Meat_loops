<h1 align="center">🎛️ Meat Loops</h1>

<p align="center">
  <a href="README.md">English</a> · <a href="README.ru.md">Русский</a> · <a href="README.tr.md">Türkçe</a> · <a href="README.es.md">Español</a> · <a href="README.fr.md">Français</a> · <a href="README.de.md">Deutsch</a> · <a href="README.it.md">Italiano</a><br>
  <a href="README.zh.md">简体中文</a> · <a href="README.zh-TW.md">繁體中文</a> · <strong>日本語</strong> · <a href="README.ko.md">한국어</a> · <a href="README.pt.md">Português</a> · <a href="README.vi.md">Tiếng Việt</a> · <a href="README.th.md">ไทย</a>
</p>

<p align="center"><strong>ブラウザーで使えるオープンソースの音楽制作スタジオ。</strong><br>
  パソコンやスマホでビート作りからメロディーの録音、エフェクト処理、ミックス、WAV 書き出しまで。</p>

<p align="center">
  <a href="https://music.dabox.ru"><strong>▶ スタジオを開く</strong></a> &nbsp;·&nbsp; <a href="https://github.com/SSSimons/Meat_loops/discussions">💬 コミュニティ</a> &nbsp;·&nbsp; <a href="https://github.com/SSSimons/Meat_loops/issues">🐛 バグを報告</a>
</p>

<p align="center">
  <a href="docs/screenshots/desktop.png"><img src="docs/screenshots/desktop.png" width="74%" alt="デスクトップ版のステップシーケンサー、プレイリスト、ピアノロール、ミキサー"></a>
  <a href="docs/screenshots/mobile.png"><img src="docs/screenshots/mobile.png" width="23.3%" alt="スマートフォンで Glass FM を選択したタッチ鍵盤"></a>
</p>

<h2 align="center">✨ Why Meat Loops?</h2>

<table align="center">
  <thead>
    <tr><th>メリット</th><th>例</th></tr>
  </thead>
  <tbody>
    <tr><td>🌐 <strong>ブラウザーで制作</strong></td><td>パソコンにソフトをインストールせずに音楽制作を始められます。</td></tr>
    <tr><td>🎹 <strong>おなじみの操作画面</strong></td><td>Channel Rack、Piano Roll、Playlist、Mixer を使って制作できます。</td></tr>
    <tr><td>📂 <strong>FL Studio との互換性</strong></td><td>対応する FLP、FSC、FST ファイルを読み込めます。</td></tr>
    <tr><td>🎚️ <strong>内蔵エフェクト</strong></td><td>楽器やオーディオエフェクトで音色を作り込めます。</td></tr>
    <tr><td>📱 <strong>モバイル対応</strong></td><td>スマートフォンやタブレットでも作曲できます。</td></tr>
    <tr><td>🐳 <strong>セルフホスティング</strong></td><td>Docker で自分専用の音楽スタジオを構築できます。</td></tr>
    <tr><td>🔓 <strong>オープンソース</strong></td><td>ソースコードを調べて、変更や機能の追加ができます。</td></tr>
    <tr><td>💾 <strong>WAV 書き出し</strong></td><td>完成した曲をブラウザーから直接書き出せます。</td></tr>
  </tbody>
</table>

## 🚀 クイックスタート

**Code → Download ZIP** からダウンロードして展開し、`run.py` のあるフォルダーでターミナルを開きます。以下の起動コマンドから一つ選んで実行してください。初回はインターネット接続が必要です。Python を使う場合は `venv` も必要です。

| 環境 | 起動 | 停止 |
| --- | --- | --- |
| Linux / macOS · Python 3.11+ | `python3 run.py` | `Ctrl+C` |
| Windows · Python 3.11+ | `py -3 run.py` | `Ctrl+C` |
| Docker Compose v2+ | `docker compose up -d --build` | `docker compose down` |

**[127.0.0.1:8765](http://127.0.0.1:8765)** を開くと、デモプロジェクト **Night sketch** を再生できます。

> ローカル接続にパスワードは不要です。ポートを外部に公開しないでください。ライブラリは Python では `.meat-loops/`、Docker では `studio-data` ボリュームに保存されます。プロジェクトファイルは別途保存してください。

## 🎹 最初のループを作る

1. **ビートを作る。** **PAT** に切り替え、Channel Rack の **Deep kick** の行でステップを選びます。▶ を押すとパターンを試聴できます。
2. **メロディーを書く。** **Glass FM** を選び、Piano Roll に音符を描きます。音符の右端をドラッグすると長さが変わります。スマートフォンでは **Играть** で鍵盤やパッドを開けます。
3. **曲を組み立てる。** Playlist の空いた場所をダブルクリックしてパターンを置くか、自分の WAV をトラックにドロップします。**SONG** で曲全体を再生できます。
4. **ミックスして書き出す。** ミキサーで音量を調整し、**FX** でエフェクトを追加します。編集用のプロジェクトは **Сохранить** で保存し、音声は **WAV** で書き出します。

## 🧩 アーキテクチャ

- **ブラウザー** · JavaScript エディターが音符とクリップの再生時刻を管理します。Web Audio と AudioWorklet が端末上で音を合成し、エフェクト処理とミックスを行います。
- **サーバー** · Python、Starlette、Uvicorn が画面を配信し、ユーザーごとのライブラリを管理して、FLP プロジェクト、FSC スコア、FST プリセットを読み込みます。

FL Studio やその DLL は不要です。読み込み機能とプラグインは一部のみ対応しており、音が異なる場合があります。デモの音は合成しています。他のプロジェクトにはお手持ちのサンプルを追加してください。

## ⚖️ ライセンス

Meat Loops のソースコードには [Apache License 2.0](LICENSE) が適用されます。第三者の素材やプリセットにはそれぞれのライセンスが適用されます。

### 🛡️ 免責事項

Meat Loops は無保証で現状のまま提供されます。法令で認められる範囲で、作者および貢献者は使用に伴う損害について責任を負いません。利用者は自身の利用方法に責任を持ち、読み込み、録音、共有する素材に必要な権利を確保してください。

Meat Loops は独立したプロジェクトで、Image-Line との提携や同社による公認はありません。
