<h1 align="center">🎛️ Meat Loops</h1>

<p align="center">
  <a href="README.md">English</a> · <a href="README.ru.md">Русский</a> · <a href="README.tr.md">Türkçe</a> · <a href="README.es.md">Español</a> · <a href="README.fr.md">Français</a> · <a href="README.de.md">Deutsch</a> · <a href="README.it.md">Italiano</a><br>
  <a href="README.zh.md">简体中文</a> · <a href="README.zh-TW.md">繁體中文</a> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a> · <a href="README.pt.md">Português</a> · <a href="README.vi.md">Tiếng Việt</a> · <strong>ไทย</strong>
</p>

<p align="center"><strong>สตูดิโอผลิตเพลงแบบโอเพนซอร์สในเบราว์เซอร์ของคุณ</strong><br>
  สร้างบีต อัดทำนอง มิกซ์เสียงด้วยเอฟเฟกต์ และส่งออกเป็น WAV บนคอมพิวเตอร์หรือโทรศัพท์</p>

<p align="center">
  <a href="https://music.dabox.ru"><strong>▶ เปิดสตูดิโอ</strong></a> &nbsp;·&nbsp; <a href="https://github.com/SSSimons/Meat_loops/discussions">💬 ชุมชน</a> &nbsp;·&nbsp; <a href="https://github.com/SSSimons/Meat_loops/issues">🐛 รายงานข้อผิดพลาด</a>
</p>

<p align="center">
  <a href="docs/screenshots/desktop.png"><img src="docs/screenshots/desktop.png" width="74%" alt="หน้าจอคอมพิวเตอร์ที่แสดงซีเควนเซอร์ Playlist, Piano Roll และมิกเซอร์"></a>
  <a href="docs/screenshots/mobile.png"><img src="docs/screenshots/mobile.png" width="23.3%" alt="คีย์บอร์ดสัมผัสบนโทรศัพท์ที่เลือกเสียง Glass FM"></a>
</p>

<h2 align="center">✨ Why Meat Loops?</h2>

<table align="center">
  <thead>
    <tr><th>ข้อได้เปรียบ</th><th>ตัวอย่าง</th></tr>
  </thead>
  <tbody>
    <tr><td>🌐 <strong>ใช้งานผ่านเบราว์เซอร์</strong></td><td>เริ่มทำเพลงได้โดยไม่ต้องติดตั้งโปรแกรมบนคอมพิวเตอร์</td></tr>
    <tr><td>🎹 <strong>เครื่องมือที่คุ้นเคย</strong></td><td>Channel Rack, Piano Roll, Playlist และ Mixer</td></tr>
    <tr><td>📂 <strong>รองรับไฟล์จาก FL Studio</strong></td><td>นำเข้าไฟล์ FLP, FSC และ FST ที่รองรับ</td></tr>
    <tr><td>🎚️ <strong>เอฟเฟกต์ในตัว</strong></td><td>ปรับแต่งเสียงด้วยเครื่องดนตรีและเอฟเฟกต์เสียง</td></tr>
    <tr><td>📱 <strong>รองรับอุปกรณ์เคลื่อนที่</strong></td><td>แต่งเพลงบนโทรศัพท์หรือแท็บเล็ต</td></tr>
    <tr><td>🐳 <strong>ติดตั้งบนเซิร์ฟเวอร์ของคุณ</strong></td><td>ใช้ Docker เพื่อติดตั้งสตูดิโอเพลงของคุณเอง</td></tr>
    <tr><td>🔓 <strong>โอเพนซอร์ส</strong></td><td>ตรวจสอบ แก้ไข และต่อยอดซอร์สโค้ดได้</td></tr>
    <tr><td>💾 <strong>ส่งออก WAV</strong></td><td>ส่งออกเพลงที่ทำเสร็จแล้วได้โดยตรงจากเบราว์เซอร์</td></tr>
  </tbody>
</table>

## 🚀 เริ่มต้นอย่างรวดเร็ว

เลือก **Code → Download ZIP** แล้วแตกไฟล์ เปิดเทอร์มินัลในโฟลเดอร์ที่มี `run.py` และเลือกใช้คำสั่งเริ่มต้นเพียงหนึ่งคำสั่งจากตาราง การเปิดครั้งแรกต้องใช้อินเทอร์เน็ต หากใช้ Python ให้ตรวจสอบว่ามีโมดูล `venv`

| สภาพแวดล้อม | เริ่ม | หยุด |
| --- | --- | --- |
| Linux / macOS · Python 3.11+ | `python3 run.py` | `Ctrl+C` |
| Windows · Python 3.11+ | `py -3 run.py` | `Ctrl+C` |
| Docker Compose v2+ | `docker compose up -d --build` | `docker compose down` |

เปิด **[127.0.0.1:8765](http://127.0.0.1:8765)** เพื่อฟังโปรเจกต์ตัวอย่าง **Night sketch**

> การใช้งานในเครื่องไม่ต้องใช้รหัสผ่าน อย่าเปิดพอร์ตนี้สู่อินเทอร์เน็ต Python เก็บคลังเสียงใน `.meat-loops/` ส่วน Docker ใช้โวลุ่ม `studio-data` โปรดบันทึกไฟล์โปรเจกต์แยกไว้ด้วย

## 🎹 สร้างลูปแรก

1. **สร้างบีต** เลือก **PAT** แล้วเปิดบางช่องในแถว **Deep kick** ของ Channel Rack กด ▶ เพื่อฟังแพตเทิร์น
2. **เขียนทำนอง** เลือก **Glass FM** แล้ววาดโน้ตใน Piano Roll ลากขอบขวาของโน้ตเพื่อปรับความยาว บนโทรศัพท์ให้แตะ **Играть** เพื่อใช้คีย์บอร์ดหรือแพด
3. **เรียบเรียงเพลง** ดับเบิลคลิกพื้นที่ว่างใน Playlist เพื่อวางแพตเทิร์น หรือลากไฟล์ WAV ลงบนแทร็ก เลือก **SONG** เพื่อฟังทั้งเพลง
4. **มิกซ์และส่งออก** ปรับระดับเสียงและเพิ่มเอฟเฟกต์ด้วย **FX** ในมิกเซอร์ ใช้ **Сохранить** เพื่อบันทึกโปรเจกต์ที่แก้ไขต่อได้ หรือ **WAV** เพื่อส่งออกเสียง

## 🧩 สถาปัตยกรรม

- **เบราว์เซอร์** · โปรแกรมแก้ไขที่เขียนด้วย JavaScript กำหนดเวลาเล่นโน้ตและคลิป ส่วน Web Audio และ AudioWorklet สังเคราะห์เสียง ประมวลผลเอฟเฟกต์ และมิกซ์เสียงบนอุปกรณ์ของคุณ
- **เซิร์ฟเวอร์** · Python, Starlette และ Uvicorn ให้บริการหน้าเว็บ แยกคลังเสียงของผู้ใช้แต่ละคน และอ่านโปรเจกต์ FLP โน้ต FSC และพรีเซ็ต FST

Meat Loops ทำงานได้โดยไม่ต้องติดตั้ง FL Studio หรือ DLL ที่เกี่ยวข้อง การนำเข้าและปลั๊กอินรองรับเพียงบางส่วน เสียงจึงอาจแตกต่างกัน เดโมใช้เสียงสังเคราะห์ สำหรับโปรเจกต์อื่นให้เพิ่มแซมเปิลของคุณเอง

## ⚖️ สัญญาอนุญาต

ซอร์สโค้ด Meat Loops เผยแพร่ภายใต้ [Apache License 2.0](LICENSE) สื่อและพรีเซ็ตของบุคคลอื่นยังอยู่ภายใต้สัญญาอนุญาตของเจ้าของแต่ละราย

### 🛡️ ข้อจำกัดความรับผิด

Meat Loops ให้บริการตามสภาพโดยไม่มีการรับประกัน ภายในขอบเขตที่กฎหมายอนุญาต ผู้เขียนและผู้ร่วมพัฒนาไม่รับผิดชอบต่อความเสียหายที่เกิดจากการใช้งาน คุณต้องรับผิดชอบต่อการใช้ซอฟต์แวร์และต้องมีสิทธิ์ที่จำเป็นในเนื้อหาที่นำเข้า บันทึก หรือเผยแพร่

Meat Loops เป็นโครงการอิสระ ไม่มีความเกี่ยวข้องกับ Image-Line และไม่ได้รับการรับรองจากบริษัทดังกล่าว
