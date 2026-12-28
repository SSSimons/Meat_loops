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
  <a href="docs/screenshots/desktop.png"><img src="docs/screenshots/desktop.png" width="74%" alt="Séquenceur, Liste de lecture, Éditeur de notes et table de mixage sur ordinateur"></a>
  <a href="docs/screenshots/mobile.png"><img src="docs/screenshots/mobile.png" width="23.3%" alt="Clavier tactile avec Glass FM sur téléphone"></a>
</p>

<h2 align="center">✨ Pourquoi choisir Meat Loops ?</h2>

| Avantage | Exemple |
| --- | --- |
| 🌐 **Dans le navigateur** | Créez de la musique sans installer de logiciel sur votre ordinateur. |
| 🎹 **Interface familière** | Canaux, Éditeur de notes, Liste de lecture et Mixeur. |
| 📂 **Compatibilité avec FL Studio** | Importez les fichiers FLP, FLM, FSC et FST pris en charge. |
| 🎧 **Aperçu des projets** | Écoutez les pistes et importez uniquement les parties qui vous intéressent. |
| 🎚️ **Effets intégrés** | Façonnez votre son avec des instruments et des effets audio. |
| 📱 **Sur mobile** | Composez sur votre téléphone ou votre tablette. |
| 🐳 **Auto-hébergement** | Déployez votre propre studio de musique avec Docker. |
| 🔓 **Code ouvert** | Explorez, modifiez et enrichissez le code source. |
| 💾 **Export WAV** | Exportez vos morceaux terminés directement depuis le navigateur. |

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

1. **Créez un rythme.** Passez en mode **PAT** et activez quelques pas sur la ligne **Deep kick** du panneau Canaux. Appuyez sur ▶ pour écouter le motif.
2. **Écrivez une mélodie.** Choisissez **Glass FM** et dessinez des notes dans l’éditeur de notes. Faites glisser leur bord droit pour modifier leur durée. Sur mobile, touchez **Jouer** pour accéder au clavier ou aux pads.
3. **Construisez le morceau.** Double-cliquez sur une zone vide de la liste de lecture pour placer le motif ou glissez votre WAV sur une piste. Passez en mode **SONG** pour écouter l’ensemble.
4. **Mixez et exportez.** Réglez les niveaux et ajoutez des effets avec **FX** dans le mixeur. **Enregistrer** enregistre le projet modifiable et **WAV** exporte le son.

## 🆕 Nouveautés de la version 0.99.21

Déposez un projet dans l’éditeur pour l’écouter sans remplacer le projet ouvert. Choisissez des pistes, des motifs ou des scènes, associez les échantillons manquants et insérez la sélection à la position du curseur.

- **FLM** · L’import FLM conserve les couches d’instruments, les motifs de batterie et une partie de l’automation. Associez les échantillons aux instruments qui en ont besoin. L’export FLM reste à venir.
- **Échange de projets** · Importez et exportez des fichiers MIDI (SMF 0/1) et des projets DAWproject avec WAV intégrés. L’export FLP est en bêta et l’export ALS pour Live 11 et 12 est expérimental.
- **Mixage** · Exportez le mixage en WAV ou téléchargez un ZIP contenant un WAV par canal ou par piste de mixage. Conservez le projet Meat Loops pour poursuivre vos modifications.

📋 [Journal des modifications](CHANGELOG.md)

## 🧩 Architecture

- **Navigateur** · L’éditeur JavaScript planifie la lecture des notes et des clips. Web Audio et AudioWorklet assurent la synthèse, les effets et le mixage sur votre appareil.
- **Serveur** · Python, Starlette et Uvicorn fournissent l’interface, séparent les bibliothèques des utilisateurs et lisent les projets FLP / FLM / ALS, partitions FSC et préréglages FST.

Meat Loops fonctionne sans FL Studio ni ses DLL. La prise en charge des imports et des plug-ins est partielle, le rendu peut donc varier. La démo utilise des sons de synthèse. Ajoutez vos propres échantillons pour les autres projets.

## ⚖️ Licence

Le code source de Meat Loops est distribué sous la licence [Apache License 2.0](LICENSE). Les contenus et préréglages tiers conservent leurs propres licences.

### 🛡️ Limitation de responsabilité

Meat Loops est fourni en l’état, sans garantie. Dans les limites autorisées par la loi, les auteurs et contributeurs déclinent toute responsabilité pour les dommages liés à son utilisation. Vous êtes responsable de votre utilisation du logiciel et devez disposer des droits nécessaires sur les contenus importés, enregistrés ou partagés.

Meat Loops est un projet indépendant, sans affiliation ni approbation officielle d’Image-Line.
