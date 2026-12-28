<h1 align="center">🎛️ Meat Loops</h1>

<p align="center">
  <a href="README.md">English</a> · <a href="README.ru.md">Русский</a> · <strong>Türkçe</strong> · <a href="README.es.md">Español</a> · <a href="README.fr.md">Français</a> · <a href="README.de.md">Deutsch</a> · <a href="README.it.md">Italiano</a><br>
  <a href="README.zh.md">简体中文</a> · <a href="README.zh-TW.md">繁體中文</a> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a> · <a href="README.pt.md">Português</a> · <a href="README.vi.md">Tiếng Việt</a> · <a href="README.th.md">ไทย</a>
</p>

<p align="center"><strong>Doğrudan tarayıcınızda çalışan açık kaynaklı müzik prodüksiyon stüdyosu.</strong><br>
  Bilgisayarda veya telefonda ritim oluşturun, melodi kaydedin, efektlerle miks yapın ve WAV olarak dışa aktarın.</p>

<p align="center">
  <a href="https://music.dabox.ru"><strong>▶ Stüdyoyu aç</strong></a> &nbsp;·&nbsp; <a href="https://github.com/SSSimons/Meat_loops/discussions">💬 Topluluk</a> &nbsp;·&nbsp; <a href="https://github.com/SSSimons/Meat_loops/issues">🐛 Hata bildir</a>
</p>

<p align="center">
  <a href="docs/screenshots/desktop.png"><img src="docs/screenshots/desktop.png" width="74%" alt="Masaüstünde adım dizileyici, Çalma listesi, Piyano rulosu ve mikser"></a>
  <a href="docs/screenshots/mobile.png"><img src="docs/screenshots/mobile.png" width="23.3%" alt="Telefonda Glass FM seçiliyken dokunmatik klavye"></a>
</p>

<h2 align="center">✨ Neden Meat Loops?</h2>

| Avantaj | Örnek |
| --- | --- |
| 🌐 **Tarayıcıda çalışır** | Bilgisayarınıza program kurmadan müzik yapmaya başlayın. |
| 🎹 **Tanıdık arayüz** | Kanal rafı, Piyano rulosu, Çalma listesi ve Mikser. |
| 📂 **FL Studio uyumluluğu** | Desteklenen FLP, FLM, FSC ve FST dosyalarını içe aktarın. |
| 🎧 **Proje önizlemesi** | Parçaları dinleyin ve yalnızca istediklerinizi içe aktarın. |
| 🎚️ **Dahili efektler** | Enstrümanlar ve ses efektleriyle sesinizi şekillendirin. |
| 📱 **Mobil uyumlu** | Telefonunuzda veya tabletinizde beste yapın. |
| 🐳 **Kendi sunucunuzda** | Docker ile kendi müzik stüdyonuzu kurun. |
| 🔓 **Açık kaynak** | Kaynak kodunu inceleyin, değiştirin ve geliştirin. |
| 💾 **WAV olarak dışa aktarma** | Tamamladığınız parçaları doğrudan tarayıcınızdan dışa aktarın. |

## 🚀 Hızlı başlangıç

**Code → Download ZIP** seçeneğiyle arşivi indirip açın. `run.py` dosyasının bulunduğu klasörde bir terminal açıp aşağıdaki komutlardan birini çalıştırın. İlk çalıştırmada internet bağlantısı gerekir. Python kullanıyorsanız `venv` modülünün kurulu olduğundan emin olun.

| Yöntem | Başlat | Durdur |
| --- | --- | --- |
| Linux / macOS · Python 3.11+ | `python3 run.py` | `Ctrl+C` |
| Windows · Python 3.11+ | `py -3 run.py` | `Ctrl+C` |
| Docker Compose v2+ | `docker compose up -d --build` | `docker compose down` |

**[127.0.0.1:8765](http://127.0.0.1:8765)** adresini açın. **Night sketch** demo projesi çalmaya hazır.

> Yerel erişim parolasızdır. Bağlantı noktasını internete açmayın. Python ses kitaplığını `.meat-loops/` klasöründe, Docker ise `studio-data` biriminde tutar. Proje dosyalarınızı ayrıca kaydedin.

## 🎹 İlk döngünüz

1. **Ritmi oluşturun.** **PAT** modunda kanal rafındaki **Deep kick** satırında birkaç adımı seçin. Deseni dinlemek için ▶ düğmesine basın.
2. **Melodiyi yazın.** **Glass FM** seçin ve piyano rulosunda notalar çizin. Süreyi değiştirmek için notanın sağ kenarını sürükleyin. Telefonda tuşlara ve pedlere **Çal** sekmesinden ulaşabilirsiniz.
3. **Parçayı düzenleyin.** Deseni eklemek için çalma listesinde boş bir yere çift tıklayın veya bir WAV dosyasını kanala sürükleyin. Tüm düzenlemeyi **SONG** modunda dinleyin.
4. **Miks yapın ve kaydedin.** Mikserde ses seviyelerini ayarlayın ve **FX** ile efekt ekleyin. Düzenlenebilir projeyi **Kaydet**, ses dosyasını ise **WAV** ile kaydedin.

## 🆕 Bu sürümdeki yenilikler 0.99.21

Açık projenizi değiştirmeden dinlemek için başka bir projeyi düzenleyiciye sürükleyin. Kanalları, kalıpları veya sahneleri seçin, eksik ses dosyalarını eşleştirin ve seçiminizi imlecin olduğu yere ekleyin.

- **FLM** · FLM dosyalarından enstrüman katmanları, davul kalıpları ve otomasyonun bir kısmı alınır. Örnek tabanlı enstrümanlar için ilgili ses dosyalarını eşleştirin. FLM yalnızca içe aktarılabilir.
- **Proje aktarımı** · MIDI (SMF 0/1) ve gömülü WAV içeren DAWproject dosyalarını içe ve dışa aktarın. FLP dışa aktarımı beta aşamasında. Live 11 ve 12 için ALS dışa aktarımı deneyseldir.
- **Miks** · Miksin tamamını WAV olarak veya her kanal ya da mikser hattı için ayrı WAV dosyalarını ZIP olarak indirin. Düzenlemeye devam etmek için Meat Loops projenizi kaydedin.

📋 [Değişiklik günlüğü](CHANGELOG.md)

## 🧩 Mimari

- **Tarayıcı** · JavaScript editörü notaların ve kliplerin zamanlamasını yönetir. Web Audio ve AudioWorklet ses sentezi, efektler ve miks işlemlerini cihazınızda gerçekleştirir.
- **Sunucu** · Python, Starlette ve Uvicorn arayüzü sunar, kullanıcı kitaplıklarını ayrı tutar ve FLP / FLM / ALS projelerini, FSC nota dizilerini ve FST ön ayarlarını okur.

Meat Loops, FL Studio veya DLL dosyaları olmadan çalışır. İçe aktarma ve eklenti desteği kısmi olduğundan ses farklı olabilir. Demo sesleri sentezlenir. Diğer projeler için kendi ses örneklerinizi ekleyin.

## ⚖️ Lisans

Meat Loops kaynak kodu [Apache License 2.0](LICENSE) kapsamında sunulur. Üçüncü taraf içerikler ve ön ayarlar kendi lisanslarına tabidir.

### 🛡️ Garanti ve sorumluluk sınırları

Meat Loops herhangi bir garanti olmaksızın olduğu gibi sunulur. Yasaların izin verdiği ölçüde, yazarlar ve katkıda bulunanlar kullanımdan doğan zararlardan sorumlu değildir. Yazılımı nasıl kullandığınız ve içe aktardığınız, kaydettiğiniz veya paylaştığınız içerikler için gerekli haklara sahip olmak sizin sorumluluğunuzdadır.

Meat Loops bağımsız bir projedir. Image-Line ile bağlantısı yoktur ve Image-Line tarafından onaylanmamıştır.
