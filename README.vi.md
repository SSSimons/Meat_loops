<h1 align="center">🎛️ Meat Loops</h1>

<p align="center">
  <a href="README.md">English</a> · <a href="README.ru.md">Русский</a> · <a href="README.tr.md">Türkçe</a> · <a href="README.es.md">Español</a> · <a href="README.fr.md">Français</a> · <a href="README.de.md">Deutsch</a> · <a href="README.it.md">Italiano</a><br>
  <a href="README.zh.md">简体中文</a> · <a href="README.zh-TW.md">繁體中文</a> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a> · <a href="README.pt.md">Português</a> · <strong>Tiếng Việt</strong> · <a href="README.th.md">ไทย</a>
</p>

<p align="center"><strong>Phòng thu sản xuất âm nhạc mã nguồn mở ngay trong trình duyệt.</strong><br>
  Tạo nhịp, thu giai điệu, phối âm với hiệu ứng và xuất WAV trên máy tính hoặc điện thoại.</p>

<p align="center">
  <a href="https://music.dabox.ru"><strong>▶ Mở phòng thu</strong></a> &nbsp;·&nbsp; <a href="https://github.com/SSSimons/Meat_loops/discussions">💬 Cộng đồng</a> &nbsp;·&nbsp; <a href="https://github.com/SSSimons/Meat_loops/issues">🐛 Báo lỗi</a>
</p>

<p align="center">
  <a href="docs/screenshots/desktop.png"><img src="docs/screenshots/desktop.png" width="74%" alt="Bộ tạo nhịp theo bước, Playlist, Piano Roll và bàn trộn trên máy tính"></a>
  <a href="docs/screenshots/mobile.png"><img src="docs/screenshots/mobile.png" width="23.3%" alt="Bàn phím cảm ứng trên điện thoại với nhạc cụ Glass FM"></a>
</p>

<h2 align="center">✨ Why Meat Loops?</h2>

<table align="center">
  <thead>
    <tr><th>Ưu điểm</th><th>Ví dụ</th></tr>
  </thead>
  <tbody>
    <tr><td>🌐 <strong>Chạy trên trình duyệt</strong></td><td>Bắt đầu sáng tác mà không cần cài phần mềm trên máy tính.</td></tr>
    <tr><td>🎹 <strong>Giao diện quen thuộc</strong></td><td>Channel Rack, Piano Roll, Playlist và Mixer.</td></tr>
    <tr><td>📂 <strong>Tương thích với FL Studio</strong></td><td>Nhập các tệp FLP, FSC và FST được hỗ trợ.</td></tr>
    <tr><td>🎚️ <strong>Hiệu ứng tích hợp</strong></td><td>Tạo chất âm riêng bằng nhạc cụ và hiệu ứng âm thanh.</td></tr>
    <tr><td>📱 <strong>Hỗ trợ thiết bị di động</strong></td><td>Sáng tác trên điện thoại hoặc máy tính bảng.</td></tr>
    <tr><td>🐳 <strong>Tự triển khai</strong></td><td>Dùng Docker để triển khai phòng thu riêng trên máy chủ của bạn.</td></tr>
    <tr><td>🔓 <strong>Mã nguồn mở</strong></td><td>Xem, chỉnh sửa và mở rộng mã nguồn.</td></tr>
    <tr><td>💾 <strong>Xuất WAV</strong></td><td>Xuất bản nhạc đã hoàn thành ngay từ trình duyệt.</td></tr>
  </tbody>
</table>

## 🚀 Bắt đầu nhanh

Chọn **Code → Download ZIP**, giải nén rồi mở cửa sổ dòng lệnh trong thư mục chứa `run.py`. Chạy một trong các lệnh khởi động bên dưới. Lần đầu cần kết nối Internet. Nếu dùng Python, hãy đảm bảo có mô-đun `venv`.

| Môi trường | Khởi động | Dừng |
| --- | --- | --- |
| Linux / macOS · Python 3.11+ | `python3 run.py` | `Ctrl+C` |
| Windows · Python 3.11+ | `py -3 run.py` | `Ctrl+C` |
| Docker Compose v2+ | `docker compose up -d --build` | `docker compose down` |

Mở **[127.0.0.1:8765](http://127.0.0.1:8765)** để nghe dự án mẫu **Night sketch**.

> Truy cập cục bộ không cần mật khẩu. Không mở cổng này ra Internet. Python lưu thư viện trong `.meat-loops/`, còn Docker dùng volume `studio-data`. Hãy lưu riêng các tệp dự án.

## 🎹 Tạo vòng lặp đầu tiên

1. **Tạo nhịp.** Chọn **PAT** rồi bật vài ô trên hàng **Deep kick** trong Channel Rack. Nhấn ▶ để nghe đoạn nhạc.
2. **Viết giai điệu.** Chọn **Glass FM** và vẽ nốt trong Piano Roll. Kéo cạnh phải của nốt để thay đổi trường độ. Trên điện thoại, chạm **Играть** để mở bàn phím hoặc bộ pad.
3. **Phối bài.** Nhấp đúp vào chỗ trống trong Playlist để đặt đoạn nhạc hoặc kéo tệp WAV vào một rãnh. Chuyển sang **SONG** để nghe cả bài.
4. **Trộn và xuất âm thanh.** Chỉnh âm lượng và thêm hiệu ứng bằng **FX** trong bàn trộn. Dùng **Сохранить** để lưu dự án có thể chỉnh sửa và **WAV** để xuất âm thanh.

## 🧩 Kiến trúc

- **Trình duyệt** · Trình biên tập JavaScript lên lịch phát nốt và đoạn âm thanh. Web Audio và AudioWorklet tổng hợp âm thanh, xử lý hiệu ứng và trộn âm ngay trên thiết bị.
- **Máy chủ** · Python, Starlette và Uvicorn cung cấp giao diện, quản lý thư viện riêng cho từng người dùng và đọc dự án FLP, bản nhạc FSC cùng thiết lập FST.

Meat Loops chạy độc lập với FL Studio và các DLL của phần mềm này. Tính năng nhập tệp và hỗ trợ plugin còn hạn chế nên âm thanh có thể khác. Dự án mẫu dùng âm thanh tổng hợp. Hãy thêm mẫu âm thanh của bạn cho các dự án khác.

## ⚖️ Giấy phép

Mã nguồn Meat Loops được phát hành theo [Apache License 2.0](LICENSE). Nội dung và thiết lập của bên thứ ba vẫn chịu các điều khoản cấp phép riêng.

### 🛡️ Miễn trừ trách nhiệm

Meat Loops được cung cấp theo hiện trạng, không kèm bảo đảm. Trong phạm vi pháp luật cho phép, tác giả và người đóng góp không chịu trách nhiệm về thiệt hại do việc sử dụng phần mềm. Bạn chịu trách nhiệm về cách sử dụng và phải có các quyền cần thiết đối với nội dung bạn nhập, ghi âm hoặc chia sẻ.

Meat Loops là dự án độc lập, không liên kết với Image-Line và không được công ty này bảo trợ.
