<h1 align="center">🎛️ Meat Loops</h1>

<p align="center">
  <a href="README.md">English</a> · <strong>Русский</strong> · <a href="README.tr.md">Türkçe</a> · <a href="README.es.md">Español</a> · <a href="README.fr.md">Français</a> · <a href="README.de.md">Deutsch</a> · <a href="README.it.md">Italiano</a><br>
  <a href="README.zh.md">简体中文</a> · <a href="README.zh-TW.md">繁體中文</a> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a> · <a href="README.pt.md">Português</a> · <a href="README.vi.md">Tiếng Việt</a> · <a href="README.th.md">ไทย</a>
</p>

<p align="center"><strong>Музыкальная студия с открытым исходным кодом прямо в браузере.</strong><br>
  Собирайте биты, записывайте мелодии, сводите треки с эффектами и экспортируйте WAV на компьютере или телефоне.</p>

<p align="center">
  <a href="https://music.dabox.ru"><strong>▶ Открыть студию</strong></a> &nbsp;·&nbsp; <a href="https://github.com/SSSimons/Meat_loops/discussions">💬 Сообщество</a> &nbsp;·&nbsp; <a href="https://github.com/SSSimons/Meat_loops/issues">🐛 Сообщить об ошибке</a>
</p>

<p align="center">
  <a href="docs/screenshots/desktop.png"><img src="docs/screenshots/desktop.png" width="74%" alt="Веб-студия Meat Loops на компьютере с секвенсором, плейлистом, редактором нот и микшером"></a>
  <a href="docs/screenshots/mobile.png"><img src="docs/screenshots/mobile.png" width="23.3%" alt="Сенсорная клавиатура на телефоне с выбранным инструментом Glass FM"></a>
</p>

<h2 align="center">✨ Why Meat Loops?</h2>

<table align="center">
  <thead>
    <tr><th>Преимущество</th><th>Пример</th></tr>
  </thead>
  <tbody>
    <tr><td>🌐 <strong>Работа в браузере</strong></td><td>Создавайте музыку без установки программ на компьютер.</td></tr>
    <tr><td>🎹 <strong>Привычный интерфейс</strong></td><td>Channel Rack, Piano Roll, Playlist и Mixer.</td></tr>
    <tr><td>📂 <strong>Совместимость с FL Studio</strong></td><td>Импортируйте поддерживаемые файлы FLP, FSC и FST.</td></tr>
    <tr><td>🎚️ <strong>Встроенные эффекты</strong></td><td>Меняйте звучание с помощью инструментов и аудиоэффектов.</td></tr>
    <tr><td>📱 <strong>Мобильная версия</strong></td><td>Сочиняйте музыку на телефоне или планшете.</td></tr>
    <tr><td>🐳 <strong>Свой сервер</strong></td><td>Разверните собственную студию с помощью Docker.</td></tr>
    <tr><td>🔓 <strong>Открытый код</strong></td><td>Изучайте, изменяйте и дополняйте исходный код.</td></tr>
    <tr><td>💾 <strong>Экспорт в WAV</strong></td><td>Экспортируйте готовые треки прямо из браузера.</td></tr>
  </tbody>
</table>

## 🚀 Быстрый старт

Выберите **Code → Download ZIP**, распакуйте архив и откройте терминал в папке с `run.py`. Выполните одну из команд ниже. Для первого запуска нужен интернет. Если выбрали Python, проверьте наличие модуля `venv`.

| Способ | Запуск | Остановка |
| --- | --- | --- |
| Linux / macOS · Python 3.11+ | `python3 run.py` | `Ctrl+C` |
| Windows · Python 3.11+ | `py -3 run.py` | `Ctrl+C` |
| Docker Compose v2+ | `docker compose up -d --build` | `docker compose down` |

Откройте **[127.0.0.1:8765](http://127.0.0.1:8765)**. Демопроект **Night sketch** уже готов к воспроизведению.

> Студия запускается локально без пароля. Не открывайте порт в интернет. Python хранит библиотеку в `.meat-loops/`, Docker — в томе `studio-data`. Сохраняйте файлы проектов отдельно.

## 🎹 Ваш первый луп

1. **Соберите бит.** Переключитесь в **PAT** и нажмите несколько шагов в строке **Deep kick** в Channel Rack. Нажмите ▶, чтобы послушать паттерн.
2. **Напишите мелодию.** Выберите **Glass FM** и нарисуйте ноты в Piano Roll. Потяните за правый край ноты, чтобы изменить длину. На телефоне вкладка **Играть** открывает клавиши и пэды.
3. **Соберите трек.** Дважды щёлкните по пустому месту в Playlist, чтобы добавить паттерн, или перетащите свой WAV на дорожку. Включите **SONG**, чтобы послушать всю аранжировку.
4. **Сведите и сохраните.** Настройте уровни и добавьте эффекты через **FX** в микшере. Кнопка **Сохранить** создаёт редактируемый проект, а **WAV** экспортирует звук.

## 🧩 Архитектура

- **Браузер** · Редактор на JavaScript планирует воспроизведение нот и клипов. Web Audio и AudioWorklet отвечают за синтез, эффекты и сведение на вашем устройстве.
- **Сервер** · Python, Starlette и Uvicorn обслуживают интерфейс, разделяют библиотеки пользователей и разбирают проекты FLP, партии FSC и пресеты FST.

Meat Loops работает без FL Studio и её DLL. Импорт и поддержка плагинов частичные, поэтому звучание может отличаться. Звуки демопроекта синтезируются. Для других проектов добавьте свои сэмплы.

## ⚖️ Лицензия

Исходный код Meat Loops распространяется по лицензии [Apache License 2.0](LICENSE). Для сторонних материалов и пресетов действуют их собственные лицензии.

### 🛡️ Отказ от гарантий и ограничение ответственности

Meat Loops предоставляется «как есть», без гарантий. В пределах, допускаемых законом, авторы и участники проекта не отвечают за ущерб от использования программы. Вы отвечаете за свои действия и за наличие прав на материалы, которые импортируете, записываете или публикуете.

Meat Loops — независимый проект. Он не связан с Image-Line и не имеет её официального одобрения.
