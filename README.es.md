<h1 align="center">🎛️ Meat Loops</h1>

<p align="center">
  <a href="README.md">English</a> · <a href="README.ru.md">Русский</a> · <a href="README.tr.md">Türkçe</a> · <strong>Español</strong> · <a href="README.fr.md">Français</a> · <a href="README.de.md">Deutsch</a> · <a href="README.it.md">Italiano</a><br>
  <a href="README.zh.md">简体中文</a> · <a href="README.zh-TW.md">繁體中文</a> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a> · <a href="README.pt.md">Português</a> · <a href="README.vi.md">Tiếng Việt</a> · <a href="README.th.md">ไทย</a>
</p>

<p align="center"><strong>Un estudio de producción musical de código abierto en tu navegador.</strong><br>
  Crea ritmos, graba melodías, mezcla con efectos y exporta en WAV desde el ordenador o el móvil.</p>

<p align="center">
  <a href="https://music.dabox.ru"><strong>▶ Abrir el estudio</strong></a> &nbsp;·&nbsp; <a href="https://github.com/SSSimons/Meat_loops/discussions">💬 Comunidad</a> &nbsp;·&nbsp; <a href="https://github.com/SSSimons/Meat_loops/issues">🐛 Informar de un error</a>
</p>

<p align="center">
  <a href="docs/screenshots/desktop.png"><img src="docs/screenshots/desktop.png" width="74%" alt="Secuenciador, Lista de reproducción, Editor de notas y mezclador en la versión de escritorio"></a>
  <a href="docs/screenshots/mobile.png"><img src="docs/screenshots/mobile.png" width="23.3%" alt="Teclado táctil con Glass FM en el móvil"></a>
</p>

<h2 align="center">✨ ¿Por qué Meat Loops?</h2>

| Ventaja | Ejemplo |
| --- | --- |
| 🌐 **Desde el navegador** | Empieza a crear música sin instalar programas en tu ordenador. |
| 🎹 **Entorno familiar** | Canales, Editor de notas, Lista de reproducción y Mezclador. |
| 📂 **Compatibilidad con FL Studio** | Importa archivos FLP, FLM, FSC y FST compatibles. |
| 🎧 **Vista previa de proyectos** | Escucha las pistas e importa solo las partes que necesites. |
| 🎚️ **Efectos integrados** | Dale forma a tu sonido con instrumentos y efectos de audio. |
| 📱 **Para móviles** | Compón música en tu móvil o tableta. |
| 🐳 **Alojamiento propio** | Instala tu propio estudio de música con Docker. |
| 🔓 **Código abierto** | Explora, modifica y amplía el código fuente. |
| 💾 **Exportación a WAV** | Exporta tus pistas terminadas directamente desde el navegador. |

## 🚀 Inicio rápido

Selecciona **Code → Download ZIP**, descomprime el archivo y abre una terminal en la carpeta de `run.py`. Ejecuta uno de los comandos de inicio. La primera vez necesitas internet. Si usas Python, comprueba que tengas `venv`.

| Entorno | Iniciar | Detener |
| --- | --- | --- |
| Linux / macOS · Python 3.11+ | `python3 run.py` | `Ctrl+C` |
| Windows · Python 3.11+ | `py -3 run.py` | `Ctrl+C` |
| Docker Compose v2+ | `docker compose up -d --build` | `docker compose down` |

Abre **[127.0.0.1:8765](http://127.0.0.1:8765)** para escuchar el proyecto de ejemplo **Night sketch**.

> El acceso local no requiere contraseña. No expongas el puerto a internet. Python guarda la biblioteca en `.meat-loops/` y Docker en el volumen `studio-data`. Guarda los archivos de proyecto por separado.

## 🎹 Tu primer bucle

1. **Crea un ritmo.** Activa **PAT** y marca algunos pasos en la fila **Deep kick** del panel Canales. Pulsa ▶ para escuchar el patrón.
2. **Escribe la melodía.** Selecciona **Glass FM** y dibuja notas en el editor de notas. Arrastra el borde derecho de una nota para ajustar su duración. En el móvil, toca **Tocar** para usar el teclado o los pads.
3. **Organiza el tema.** Haz doble clic en un espacio vacío de la lista de reproducción para colocar el patrón o arrastra un WAV a una pista. Activa **SONG** para escuchar el arreglo completo.
4. **Mezcla y exporta.** Ajusta los niveles y añade efectos con **FX** en el mezclador. Pulsa **Guardar** para guardar el proyecto editable o **WAV** para exportar el audio.

## 🆕 Novedades de la versión 0.99.21

Arrastra un proyecto al editor para escucharlo sin sustituir el que tienes abierto. Elige pistas, patrones o escenas, vincula las muestras que falten e inserta la selección en la posición del cursor.

- **FLM** · Al importar FLM se conservan las capas de instrumentos, los patrones de batería y parte de la automatización. Vincula las muestras de cada instrumento para escucharlo. FLM solo admite importación.
- **Intercambio de proyectos** · Importa y exporta MIDI (SMF 0/1) y DAWproject con WAV integrados. La exportación a FLP está en fase beta y la de ALS para Live 11 y 12 es experimental.
- **Mezcla** · Exporta la mezcla a WAV o descarga un ZIP con archivos WAV separados por canal o pista del mezclador. Guarda el proyecto de Meat Loops para seguir editándolo.

📋 [Registro de cambios](CHANGELOG.md)

## 🧩 Arquitectura

- **Navegador** · El editor en JavaScript programa la reproducción de las notas y los clips. Web Audio y AudioWorklet se encargan de la síntesis, los efectos y la mezcla en tu dispositivo.
- **Servidor** · Python, Starlette y Uvicorn sirven la interfaz, separan las bibliotecas de cada usuario e interpretan proyectos FLP / FLM / ALS, partituras FSC y ajustes FST.

Meat Loops funciona sin FL Studio ni sus DLL. La compatibilidad con los formatos de importación y los plugins es parcial, por lo que el sonido puede variar. La demo usa sonidos sintetizados. Añade tus propias muestras para otros proyectos.

## ⚖️ Licencia

El código fuente de Meat Loops se distribuye bajo la licencia [Apache License 2.0](LICENSE). Los contenidos y ajustes de terceros conservan sus propias licencias.

### 🛡️ Exención de responsabilidad

Meat Loops se ofrece tal cual, sin garantías. En la medida que permita la ley, los autores y colaboradores no responden por los daños derivados de su uso. Eres responsable del uso del programa y de contar con los derechos necesarios sobre el material que importes, grabes o compartas.

Meat Loops es un proyecto independiente, sin afiliación ni respaldo oficial de Image-Line.
