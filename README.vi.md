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
  <a href="docs/screenshots/desktop.png"><img src="docs/screenshots/desktop.png" width="74%" alt="Bộ tạo nhịp theo bước, Danh sách phát, Piano roll và bàn trộn trên máy tính"></a>
  <a href="docs/screenshots/mobile.png"><img src="docs/screenshots/mobile.png" width="23.3%" alt="Bàn phím cảm ứng trên điện thoại với nhạc cụ Glass FM"></a>
</p>

<h2 align="center">✨ Vì sao nên chọn Meat Loops?</h2>

| Ưu điểm | Ví dụ |
| --- | --- |
| 🌐 **Chạy trên trình duyệt** | Bắt đầu sáng tác mà không cần cài phần mềm trên máy tính. |
| 🎹 **Giao diện quen thuộc** | Giá kênh, Piano roll, Danh sách phát và Bàn trộn. |
| 📂 **Tương thích với FL Studio** | Nhập các tệp FLP, FLM, FSC và FST được hỗ trợ. |
| 🎧 **Nghe thử dự án** | Nghe thử từng rãnh và chỉ nhập những phần bạn cần. |
| 🎚️ **Hiệu ứng tích hợp** | Tạo chất âm riêng bằng nhạc cụ và hiệu ứng âm thanh. |
| 📱 **Hỗ trợ thiết bị di động** | Sáng tác trên điện thoại hoặc máy tính bảng. |
| 🐳 **Tự triển khai** | Dùng Docker để triển khai phòng thu riêng trên máy chủ của bạn. |
| 🔓 **Mã nguồn mở** | Xem, chỉnh sửa và mở rộng mã nguồn. |
| 💾 **Xuất WAV** | Xuất bản nhạc đã hoàn thành ngay từ trình duyệt. |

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

1. **Tạo nhịp.** Chọn **PAT** rồi bật vài ô trên hàng **Deep kick** trong Giá kênh. Nhấn ▶ để nghe đoạn nhạc.
2. **Viết giai điệu.** Chọn **Glass FM** và vẽ nốt trong Piano roll. Kéo cạnh phải của nốt để thay đổi trường độ. Trên điện thoại, chạm **Chơi** để mở bàn phím hoặc bộ pad.
3. **Phối bài.** Nhấp đúp vào chỗ trống trong Danh sách phát để đặt đoạn nhạc hoặc kéo tệp WAV vào một rãnh. Chuyển sang **SONG** để nghe cả bài.
4. **Trộn và xuất âm thanh.** Chỉnh âm lượng và thêm hiệu ứng bằng **FX** trong bàn trộn. Dùng **Lưu** để lưu dự án có thể chỉnh sửa và **WAV** để xuất âm thanh.

## 🆕 Điểm mới trong phiên bản 0.99.21

Kéo dự án vào trình biên tập để nghe thử mà vẫn giữ dự án đang mở. Chọn rãnh, mẫu nhạc hoặc cảnh, liên kết các tệp âm thanh còn thiếu rồi chèn phần đã chọn tại vị trí con trỏ phát.

- **FLM** · Khi nhập FLM, ứng dụng giữ lại các lớp nhạc cụ, mẫu trống và một phần dữ liệu tự động hóa. Hãy liên kết tệp âm thanh tương ứng cho các nhạc cụ dùng mẫu. FLM chỉ hỗ trợ nhập.
- **Trao đổi dự án** · Nhập và xuất MIDI (SMF 0/1) và DAWproject có nhúng WAV. Tính năng xuất FLP đang ở giai đoạn beta, còn tính năng xuất ALS cho Live 11 và 12 đang được thử nghiệm.
- **Xuất bản phối** · Xuất toàn bộ bản phối ra WAV hoặc tải ZIP chứa các tệp WAV riêng cho từng kênh hoặc rãnh của bàn trộn. Hãy lưu dự án Meat Loops để tiếp tục chỉnh sửa.

📋 [Nhật ký thay đổi](CHANGELOG.md)

## 🧩 Kiến trúc

- **Trình duyệt** · Trình biên tập JavaScript lên lịch phát nốt và đoạn âm thanh. Web Audio và AudioWorklet tổng hợp âm thanh, xử lý hiệu ứng và trộn âm ngay trên thiết bị.
- **Máy chủ** · Python, Starlette và Uvicorn cung cấp giao diện, quản lý thư viện riêng cho từng người dùng và đọc dự án FLP / FLM / ALS, bản nhạc FSC cùng thiết lập FST.

Meat Loops chạy độc lập với FL Studio và các DLL của phần mềm này. Tính năng nhập tệp và hỗ trợ plugin còn hạn chế nên âm thanh có thể khác. Dự án mẫu dùng âm thanh tổng hợp. Hãy thêm mẫu âm thanh của bạn cho các dự án khác.

## ⚖️ Giấy phép

Mã nguồn Meat Loops được phát hành theo [Apache License 2.0](LICENSE). Nội dung và thiết lập của bên thứ ba vẫn chịu các điều khoản cấp phép riêng.

### 🛡️ Miễn trừ trách nhiệm

Meat Loops được cung cấp theo hiện trạng, không kèm bảo đảm. Trong phạm vi pháp luật cho phép, tác giả và người đóng góp không chịu trách nhiệm về thiệt hại do việc sử dụng phần mềm. Bạn chịu trách nhiệm về cách sử dụng và phải có các quyền cần thiết đối với nội dung bạn nhập, ghi âm hoặc chia sẻ.

Meat Loops là dự án độc lập, không liên kết với Image-Line và không được công ty này bảo trợ.
