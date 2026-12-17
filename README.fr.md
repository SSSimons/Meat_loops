<h1 align="center">🎛️ Meat Loops</h1>

<p align="center">
  <a href="README.md">English</a> · <a href="README.ru.md">Русский</a> · <a href="README.tr.md">Türkçe</a> · <a href="README.es.md">Español</a> · <strong>Français</strong> · <a href="README.de.md">Deutsch</a> · <a href="README.it.md">Italiano</a><br>
  <a href="README.zh.md">简体中文</a> · <a href="README.zh-TW.md">繁體中文</a> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a> · <a href="README.pt.md">Português</a> · <a href="README.vi.md">Tiếng Việt</a> · <a href="README.th.md">ไทย</a>
</p>

<p align="center"><strong>Un studio de production musicale open source dans votre navigateur.</strong><br>
  Créez des rythmes, enregistrez des mélodies, mixez avec des effets et exportez en WAV sur ordinateur ou sur mobile.</p>

<p align="center">
  <a href="https://music.dabox.ru"><strong>▶ Ouvrir le studio</strong></a> &nbsp;·&nbsp; <a href="https://github.com/SSSimons/Meat_loops/discussions">💬 Communauté</a> &nbsp;·&nbsp; <a href="https://github.com/SSSimons/Meat_loops/issues">🐛 Signaler un bug</a>
</p>

<p align="center">
  <a href="docs/screenshots/desktop.png"><img src="docs/screenshots/desktop.png" width="74%" alt="Séquenceur, Playlist, Piano Roll et table de mixage sur ordinateur"></a>
  <a href="docs/screenshots/mobile.png"><img src="docs/screenshots/mobile.png" width="23.3%" alt="Clavier tactile avec Glass FM sur téléphone"></a>
</p>

<h2 align="center">✨ Why Meat Loops?</h2>

<table align="center">
  <thead>
    <tr><th>Avantage</th><th>Exemple</th></tr>
  </thead>
  <tbody>
    <tr><td>🌐 <strong>Dans le navigateur</strong></td><td>Créez de la musique sans installer de logiciel sur votre ordinateur.</td></tr>
    <tr><td>🎹 <strong>Interface familière</strong></td><td>Channel Rack, Piano Roll, Playlist et Mixer.</td></tr>
    <tr><td>📂 <strong>Compatibilité avec FL Studio</strong></td><td>Importez les fichiers FLP, FSC et FST pris en charge.</td></tr>
    <tr><td>🎚️ <strong>Effets intégrés</strong></td><td>Façonnez votre son avec des instruments et des effets audio.</td></tr>
    <tr><td>📱 <strong>Sur mobile</strong></td><td>Composez sur votre téléphone ou votre tablette.</td></tr>
    <tr><td>🐳 <strong>Auto-hébergement</strong></td><td>Déployez votre propre studio de musique avec Docker.</td></tr>
    <tr><td>🔓 <strong>Code ouvert</strong></td><td>Explorez, modifiez et enrichissez le code source.</td></tr>
    <tr><td>💾 <strong>Export WAV</strong></td><td>Exportez vos morceaux terminés directement depuis le navigateur.</td></tr>
  </tbody>
</table>

## 🚀 Démarrage rapide

Choisissez **Code → Download ZIP**, décompressez l’archive et ouvrez un terminal dans le dossier contenant `run.py`. Exécutez une seule commande de démarrage. La première installation nécessite Internet. Avec Python, vérifiez que le module `venv` est disponible.

| Environnement | Démarrer | Arrêter |
| --- | --- | --- |
| Linux / macOS · Python 3.11+ | `python3 run.py` | `Ctrl+C` |
| Windows · Python 3.11+ | `py -3 run.py` | `Ctrl+C` |
| Docker Compose v2+ | `docker compose up -d --build` | `docker compose down` |

Ouvrez **[127.0.0.1:8765](http://127.0.0.1:8765)** pour écouter le projet de démonstration **Night sketch**.

> L’accès local se fait sans mot de passe. N’exposez pas ce port à Internet. Python stocke la bibliothèque dans `.meat-loops/` et Docker dans le volume `studio-data`. Sauvegardez vos projets séparément.

## 🎹 Votre première boucle

1. **Créez un rythme.** Passez en mode **PAT** et activez quelques pas sur la ligne **Deep kick** du Channel Rack. Appuyez sur ▶ pour écouter le motif.
2. **Écrivez une mélodie.** Choisissez **Glass FM** et dessinez des notes dans le Piano Roll. Faites glisser leur bord droit pour modifier leur durée. Sur mobile, touchez **Играть** pour accéder au clavier ou aux pads.
3. **Construisez le morceau.** Double-cliquez sur une zone vide de la Playlist pour placer le motif ou glissez votre WAV sur une piste. Passez en mode **SONG** pour écouter l’ensemble.
4. **Mixez et exportez.** Réglez les niveaux et ajoutez des effets avec **FX** dans la table de mixage. **Сохранить** enregistre le projet modifiable et **WAV** exporte le son.

## 🧩 Architecture

- **Navigateur** · L’éditeur JavaScript planifie la lecture des notes et des clips. Web Audio et AudioWorklet assurent la synthèse, les effets et le mixage sur votre appareil.
- **Serveur** · Python, Starlette et Uvicorn fournissent l’interface, séparent les bibliothèques des utilisateurs et lisent les projets FLP, partitions FSC et préréglages FST.

Meat Loops fonctionne sans FL Studio ni ses DLL. La prise en charge des imports et des plug-ins est partielle, le rendu peut donc varier. La démo utilise des sons de synthèse. Ajoutez vos propres échantillons pour les autres projets.

## ⚖️ Licence

Le code source de Meat Loops est distribué sous la licence [Apache License 2.0](LICENSE). Les contenus et préréglages tiers conservent leurs propres licences.

### 🛡️ Limitation de responsabilité

Meat Loops est fourni en l’état, sans garantie. Dans les limites autorisées par la loi, les auteurs et contributeurs déclinent toute responsabilité pour les dommages liés à son utilisation. Vous êtes responsable de votre utilisation du logiciel et devez disposer des droits nécessaires sur les contenus importés, enregistrés ou partagés.

Meat Loops est un projet indépendant, sans affiliation ni approbation officielle d’Image-Line.
