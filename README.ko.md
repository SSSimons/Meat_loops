<h1 align="center">🎛️ Meat Loops</h1>

<p align="center">
  <a href="README.md">English</a> · <a href="README.ru.md">Русский</a> · <a href="README.tr.md">Türkçe</a> · <a href="README.es.md">Español</a> · <a href="README.fr.md">Français</a> · <a href="README.de.md">Deutsch</a> · <a href="README.it.md">Italiano</a><br>
  <a href="README.zh.md">简体中文</a> · <a href="README.zh-TW.md">繁體中文</a> · <a href="README.ja.md">日本語</a> · <strong>한국어</strong> · <a href="README.pt.md">Português</a> · <a href="README.vi.md">Tiếng Việt</a> · <a href="README.th.md">ไทย</a>
</p>

<p align="center"><strong>브라우저에서 바로 사용하는 오픈 소스 음악 제작 스튜디오입니다.</strong><br>
  컴퓨터와 휴대폰에서 비트를 만들고 멜로디를 녹음하고 효과를 더해 믹싱한 뒤 WAV로 내보내세요.</p>

<p align="center">
  <a href="https://music.dabox.ru"><strong>▶ 스튜디오 열기</strong></a> &nbsp;·&nbsp; <a href="https://github.com/SSSimons/Meat_loops/discussions">💬 커뮤니티</a> &nbsp;·&nbsp; <a href="https://github.com/SSSimons/Meat_loops/issues">🐛 버그 신고</a>
</p>

<p align="center">
  <a href="docs/screenshots/desktop.png"><img src="docs/screenshots/desktop.png" width="74%" alt="스텝 시퀀서, 플레이리스트, 피아노 롤과 믹서가 있는 데스크톱 화면"></a>
  <a href="docs/screenshots/mobile.png"><img src="docs/screenshots/mobile.png" width="23.3%" alt="휴대폰에서 Glass FM을 선택한 터치 건반"></a>
</p>

<h2 align="center">✨ Meat Loops를 선택하는 이유</h2>

| 장점 | 예시 |
| --- | --- |
| 🌐 **브라우저에서 작업** | 컴퓨터에 프로그램을 설치하지 않고 음악 제작을 시작하세요. |
| 🎹 **익숙한 작업 환경** | 채널 랙, 피아노 롤, 재생 목록, 믹서를 사용하세요. |
| 📂 **FL Studio 호환성** | 지원되는 FLP, FLM, FSC, FST 파일을 불러오세요. |
| 🎧 **프로젝트 미리 듣기** | 트랙을 미리 듣고 필요한 파트만 가져오세요. |
| 🎚️ **내장 이펙트** | 악기와 오디오 이펙트로 원하는 소리를 만드세요. |
| 📱 **모바일 지원** | 휴대폰이나 태블릿으로 작곡하세요. |
| 🐳 **셀프 호스팅** | Docker로 나만의 음악 스튜디오를 구축하세요. |
| 🔓 **오픈 소스** | 소스 코드를 살펴보고 수정하거나 기능을 추가하세요. |
| 💾 **WAV 내보내기** | 완성한 곡을 브라우저에서 바로 내보내세요. |

## 🚀 빠른 시작

**Code → Download ZIP** 으로 내려받아 압축을 풀고 `run.py` 가 있는 폴더에서 터미널을 여세요. 아래 시작 명령 중 하나를 실행하세요. 처음에는 인터넷 연결이 필요합니다. Python을 사용한다면 `venv` 모듈도 필요합니다.

| 환경 | 시작 | 종료 |
| --- | --- | --- |
| Linux / macOS · Python 3.11+ | `python3 run.py` | `Ctrl+C` |
| Windows · Python 3.11+ | `py -3 run.py` | `Ctrl+C` |
| Docker Compose v2+ | `docker compose up -d --build` | `docker compose down` |

**[127.0.0.1:8765](http://127.0.0.1:8765)** 에 접속하면 **Night sketch** 데모 프로젝트를 재생할 수 있습니다.

> 로컬 접속에는 암호가 필요 없습니다. 포트를 외부에 공개하지 마세요. 라이브러리는 Python에서는 `.meat-loops/` 폴더에, Docker에서는 `studio-data` 볼륨에 저장됩니다. 프로젝트 파일은 따로 저장하세요.

## 🎹 첫 루프 만들기

1. **비트 만들기.** **PAT** 모드에서 채널 랙의 **Deep kick** 행에 있는 스텝을 선택하세요. ▶ 버튼을 눌러 패턴을 들어보세요.
2. **멜로디 쓰기.** **Glass FM** 프리셋을 선택하고 피아노 롤에 음표를 그리세요. 음표 오른쪽 끝을 끌면 길이가 바뀝니다. 휴대폰에서는 **연주** 탭에서 건반과 패드를 사용할 수 있습니다.
3. **편곡하기.** 재생 목록의 빈 곳을 두 번 클릭해 패턴을 놓거나 WAV 파일을 트랙에 끌어다 놓으세요. **SONG** 모드에서 전체 곡을 들어보세요.
4. **믹싱과 내보내기.** 믹서에서 음량을 조절하고 **FX** 버튼으로 효과를 추가하세요. **저장** 버튼을 눌러 편집 가능한 프로젝트를 저장하고 **WAV** 버튼으로 오디오를 내보내세요.

## 🆕 새로운 기능 0.99.21

다른 프로젝트를 편집기로 끌어오면 현재 작업을 열어 둔 채 미리 들을 수 있습니다. 트랙, 패턴 또는 장면을 선택하고 누락된 샘플을 연결한 다음 재생 헤드 위치에 삽입하세요.

- **FLM** · FLM에서 악기 레이어, 드럼 패턴과 일부 자동화를 가져옵니다. 샘플을 사용하는 악기에는 해당 오디오 파일을 연결하세요. FLM은 가져오기만 지원합니다.
- **프로젝트 교환** · MIDI(SMF 0/1)와 WAV를 포함한 DAWproject를 가져오고 내보낼 수 있습니다. FLP 내보내기는 베타 기능이며 Live 11 및 12용 ALS 내보내기는 실험 기능입니다.
- **믹스 내보내기** · 전체 믹스를 WAV로 내보내거나 채널별 또는 믹서 트랙별 WAV 파일을 ZIP으로 받으세요. 계속 편집하려면 Meat Loops 프로젝트도 저장하세요.

📋 [변경 이력](CHANGELOG.md)

## 🧩 구조

- **브라우저** · JavaScript 편집기가 음표와 클립의 재생 시점을 정합니다. Web Audio와 AudioWorklet이 기기에서 소리 합성, 효과 처리와 믹싱을 담당합니다.
- **서버** · Python, Starlette, Uvicorn으로 편집기를 제공하고 사용자별 라이브러리를 관리하며 FLP / FLM / ALS 프로젝트, FSC 악보, FST 프리셋을 읽습니다.

FL Studio나 해당 DLL 없이 동작합니다. 일부 가져오기 기능과 플러그인만 지원하므로 소리가 다를 수 있습니다. 데모는 합성음을 사용합니다. 다른 프로젝트에는 직접 준비한 샘플을 추가하세요.

## ⚖️ 라이선스

Meat Loops 소스 코드에는 [Apache License 2.0](LICENSE) 라이선스가 적용됩니다. 타사 미디어와 프리셋에는 각각의 라이선스가 적용됩니다.

### 🛡️ 면책 조항

Meat Loops는 보증 없이 있는 그대로 제공됩니다. 법률이 허용하는 범위에서 저자와 기여자는 사용 중 발생한 손해에 대해 책임을 지지 않습니다. 사용자는 소프트웨어 사용에 책임을 지며 가져오거나 녹음하거나 공유하는 자료에 필요한 권리를 확보해야 합니다.

Meat Loops는 독립 프로젝트이며 Image-Line과 제휴 관계가 없고 공식 승인을 받지 않았습니다.
