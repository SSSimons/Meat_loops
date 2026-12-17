<h1 align="center">🎛️ Meat Loops</h1>

<p align="center">
  <a href="README.md">English</a> · <a href="README.ru.md">Русский</a> · <a href="README.tr.md">Türkçe</a> · <a href="README.es.md">Español</a> · <a href="README.fr.md">Français</a> · <a href="README.de.md">Deutsch</a> · <a href="README.it.md">Italiano</a><br>
  <strong>简体中文</strong> · <a href="README.zh-TW.md">繁體中文</a> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a> · <a href="README.pt.md">Português</a> · <a href="README.vi.md">Tiếng Việt</a> · <a href="README.th.md">ไทย</a>
</p>

<p align="center"><strong>在浏览器中使用的开源音乐制作工作室。</strong><br>
  在电脑或手机上编写节拍、录制旋律、添加效果、混音并导出 WAV。</p>

<p align="center">
  <a href="https://music.dabox.ru"><strong>▶ 打开工作室</strong></a> &nbsp;·&nbsp; <a href="https://github.com/SSSimons/Meat_loops/discussions">💬 社区</a> &nbsp;·&nbsp; <a href="https://github.com/SSSimons/Meat_loops/issues">🐛 报告问题</a>
</p>

<p align="center">
  <a href="docs/screenshots/desktop.png"><img src="docs/screenshots/desktop.png" width="74%" alt="桌面网页版的步进音序器、编曲窗口、钢琴卷帘和混音器"></a>
  <a href="docs/screenshots/mobile.png"><img src="docs/screenshots/mobile.png" width="23.3%" alt="手机触控键盘，当前音色为 Glass FM"></a>
</p>

<h2 align="center">✨ Why Meat Loops?</h2>

<table align="center">
  <thead>
    <tr><th>优势</th><th>示例</th></tr>
  </thead>
  <tbody>
    <tr><td>🌐 <strong>浏览器创作</strong></td><td>无需安装桌面软件，打开浏览器即可开始创作。</td></tr>
    <tr><td>🎹 <strong>熟悉的工作流程</strong></td><td>使用 Channel Rack、Piano Roll、Playlist 和 Mixer 制作音乐。</td></tr>
    <tr><td>📂 <strong>兼容 FL Studio</strong></td><td>导入受支持的 FLP、FSC 和 FST 文件。</td></tr>
    <tr><td>🎚️ <strong>内置效果器</strong></td><td>使用乐器和音频效果器塑造音色。</td></tr>
    <tr><td>📱 <strong>移动端支持</strong></td><td>在手机或平板电脑上作曲。</td></tr>
    <tr><td>🐳 <strong>自行部署</strong></td><td>使用 Docker 部署自己的音乐工作室。</td></tr>
    <tr><td>🔓 <strong>开放源代码</strong></td><td>查看、修改和扩展源代码。</td></tr>
    <tr><td>💾 <strong>导出 WAV</strong></td><td>直接从浏览器导出完成的曲目。</td></tr>
  </tbody>
</table>

## 🚀 快速开始

选择 **Code → Download ZIP**，解压后在 `run.py` 所在目录打开终端。任选下方一条启动命令。首次启动需要联网。使用 Python 时请确保已安装 `venv` 模块。

| 运行环境 | 启动 | 停止 |
| --- | --- | --- |
| Linux / macOS · Python 3.11+ | `python3 run.py` | `Ctrl+C` |
| Windows · Python 3.11+ | `py -3 run.py` | `Ctrl+C` |
| Docker Compose v2+ | `docker compose up -d --build` | `docker compose down` |

打开 **[127.0.0.1:8765](http://127.0.0.1:8765)**，即可播放示例工程 **Night sketch**。

> 本地访问无需密码，请勿将端口暴露到公网。Python 将素材库保存在 `.meat-loops/` 目录，Docker 使用 `studio-data` 卷。请另行保存工程文件。

## 🎹 制作第一个循环

1. **编写节拍。** 切换到 **PAT**，在 Channel Rack 的 **Deep kick** 行点亮几个步进格。按 ▶ 试听当前乐段。
2. **创作旋律。** 选择 **Glass FM**，在 Piano Roll 中画出音符，拖动右边缘调整时值。手机上轻触 **Играть** 即可使用琴键或打击垫。
3. **编排乐曲。** 双击 Playlist 空白处放置乐段，也可以将自己的 WAV 拖到音轨上。切换到 **SONG** 试听整首曲子。
4. **混音与导出。** 在混音器中调整电平，通过 **FX** 添加效果。点击 **Сохранить** 保存可编辑的工程，或点击 **WAV** 导出音频。

## 🧩 架构概览

- **浏览器** · JavaScript 编辑器负责安排音符与片段的播放时间。Web Audio 和 AudioWorklet 在本机完成声音合成、效果处理与混音。
- **服务器** · Python、Starlette 和 Uvicorn 提供网页界面，隔离各用户的素材库，并解析 FLP 工程、FSC 乐谱和 FST 预设。

Meat Loops 无需安装 FL Studio 或其 DLL。导入和插件支持尚不完整，实际音色可能有差异。示例工程使用合成音色，其他工程请自行添加采样。

## ⚖️ 许可证

Meat Loops 源代码采用 [Apache License 2.0](LICENSE)。第三方素材和预设仍受各自许可证约束。

### 🛡️ 免责声明

Meat Loops 按原样提供，不附带任何保证。在法律允许的范围内，作者和贡献者不对使用本软件造成的损失承担责任。请对自己的使用行为负责，并确保对导入、录制或分享的内容拥有必要的权利。

Meat Loops 是独立项目，与 Image-Line 无关联，也未获其官方认可。
