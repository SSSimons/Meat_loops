<h1 align="center">🎛️ Meat Loops</h1>

<p align="center">
  <a href="README.md">English</a> · <a href="README.ru.md">Русский</a> · <a href="README.tr.md">Türkçe</a> · <a href="README.es.md">Español</a> · <a href="README.fr.md">Français</a> · <a href="README.de.md">Deutsch</a> · <a href="README.it.md">Italiano</a><br>
  <a href="README.zh.md">简体中文</a> · <a href="README.zh-TW.md">繁體中文</a> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a> · <strong>Português</strong> · <a href="README.vi.md">Tiếng Việt</a> · <a href="README.th.md">ไทย</a>
</p>

<p align="center"><strong>Um estúdio de produção musical de código aberto no seu navegador.</strong><br>
  Crie batidas, grave melodias, faça a mixagem com efeitos e exporte em WAV no computador ou celular.</p>

<p align="center">
  <a href="https://music.dabox.ru"><strong>▶ Abrir o estúdio</strong></a> &nbsp;·&nbsp; <a href="https://github.com/SSSimons/Meat_loops/discussions">💬 Comunidade</a> &nbsp;·&nbsp; <a href="https://github.com/SSSimons/Meat_loops/issues">🐛 Relatar um erro</a>
</p>

<p align="center">
  <a href="docs/screenshots/desktop.png"><img src="docs/screenshots/desktop.png" width="74%" alt="Sequenciador, Playlist, Piano Roll e mesa de mixagem no computador"></a>
  <a href="docs/screenshots/mobile.png"><img src="docs/screenshots/mobile.png" width="23.3%" alt="Teclado virtual com Glass FM no celular"></a>
</p>

<h2 align="center">✨ Why Meat Loops?</h2>

<table align="center">
  <thead>
    <tr><th>Vantagem</th><th>Exemplo</th></tr>
  </thead>
  <tbody>
    <tr><td>🌐 <strong>No navegador</strong></td><td>Comece a fazer música sem instalar programas no computador.</td></tr>
    <tr><td>🎹 <strong>Ambiente familiar</strong></td><td>Channel Rack, Piano Roll, Playlist e Mixer.</td></tr>
    <tr><td>📂 <strong>Compatibilidade com FL Studio</strong></td><td>Importe arquivos FLP, FSC e FST compatíveis.</td></tr>
    <tr><td>🎚️ <strong>Efeitos integrados</strong></td><td>Dê forma ao seu som com instrumentos e efeitos de áudio.</td></tr>
    <tr><td>📱 <strong>Para dispositivos móveis</strong></td><td>Componha no celular ou tablet.</td></tr>
    <tr><td>🐳 <strong>Hospedagem própria</strong></td><td>Configure seu próprio estúdio de música com Docker.</td></tr>
    <tr><td>🔓 <strong>Código aberto</strong></td><td>Explore, modifique e amplie o código-fonte.</td></tr>
    <tr><td>💾 <strong>Exportação em WAV</strong></td><td>Exporte suas faixas finalizadas diretamente do navegador.</td></tr>
  </tbody>
</table>

## 🚀 Início rápido

Selecione **Code → Download ZIP**, extraia o arquivo e abra o terminal na pasta de `run.py`. Execute um dos comandos de inicialização abaixo. O primeiro acesso exige internet. Se usar Python, verifique se o módulo `venv` está disponível.

| Ambiente | Iniciar | Parar |
| --- | --- | --- |
| Linux / macOS · Python 3.11+ | `python3 run.py` | `Ctrl+C` |
| Windows · Python 3.11+ | `py -3 run.py` | `Ctrl+C` |
| Docker Compose v2+ | `docker compose up -d --build` | `docker compose down` |

Acesse **[127.0.0.1:8765](http://127.0.0.1:8765)** para ouvir o projeto de demonstração **Night sketch**.

> O acesso local dispensa senha. Não exponha a porta à internet. O Python guarda a biblioteca em `.meat-loops/` e o Docker usa o volume `studio-data`. Salve seus projetos separadamente.

## 🎹 Seu primeiro loop

1. **Crie uma batida.** Ative **PAT** e marque alguns passos na linha **Deep kick** do Channel Rack. Pressione ▶ para ouvir o padrão.
2. **Escreva a melodia.** Selecione **Glass FM** e desenhe notas no Piano Roll. Arraste a borda direita da nota para ajustar a duração. No celular, toque em **Играть** para usar o teclado ou os pads.
3. **Monte o arranjo.** Clique duas vezes em um espaço vazio da Playlist para inserir o padrão ou arraste um WAV para uma faixa. Ative **SONG** para ouvir o arranjo completo.
4. **Faça a mixagem e exporte.** Ajuste os níveis e adicione efeitos com **FX** no mixer. Use **Сохранить** para salvar o projeto editável e **WAV** para exportar o áudio.

## 🧩 Arquitetura

- **Navegador** · O editor em JavaScript controla quando cada nota e clipe toca. Web Audio e AudioWorklet cuidam da síntese, dos efeitos e da mixagem no seu dispositivo.
- **Servidor** · Python, Starlette e Uvicorn fornecem a interface, separam as bibliotecas dos usuários e leem projetos FLP, partituras FSC e predefinições FST.

O Meat Loops funciona sem o FL Studio ou suas DLLs. O suporte à importação e aos plugins é parcial, por isso o som pode variar. A demonstração usa sons sintetizados. Para outros projetos, adicione suas próprias amostras.

## ⚖️ Licença

O código-fonte do Meat Loops é distribuído sob a licença [Apache License 2.0](LICENSE). Conteúdos e predefinições de terceiros mantêm suas próprias licenças.

### 🛡️ Limitação de responsabilidade

O Meat Loops é fornecido no estado em que se encontra, sem garantias. Nos limites permitidos por lei, os autores e colaboradores não respondem por danos decorrentes do uso. Você é responsável pelo uso do software e por ter os direitos necessários sobre o material que importar, gravar ou compartilhar.

O Meat Loops é um projeto independente, sem vínculo ou endosso oficial da Image-Line.
