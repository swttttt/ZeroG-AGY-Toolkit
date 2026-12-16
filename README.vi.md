[简体中文](README.md) | [English](README.en.md) | [繁體中文](README.zh-TW.md) | [Français](README.fr.md) | [日本語](README.ja.md) | [한국어](README.ko.md) | [Deutsch](README.de.md) | [Español](README.es.md) | [Русский](README.ru.md) | **Tiếng Việt** | [Português (BR)](README.pt-BR.md) | [Türkçe](README.tr.md) | [ไทย](README.th.md)

<p align="center">
  <img src="assets/README-Banner.png" alt="ZeroG-AGY-Toolkit — Zero Gravity. Maximum Productivity.">
</p>

<p align="center">
Bộ công cụ nâng cấp ưu tiên xử lý cục bộ, được xây dựng cho <b>Google Antigravity</b>.<br>
Phân tích hạn mức và chi phí · hiệu ứng Zero-G và nâng cấp cửa sổ · chuyển đổi tài khoản một chạm · proxy độc lập không cần TUN · giao diện Antigravity bằng 12 ngôn ngữ · trợ lý AI tùy chọn
</p>

<p align="center">
  <a href="https://github.com/swttttt/ZeroG-AGY-Toolkit/releases/latest"><img src="https://img.shields.io/github/v/release/swttttt/ZeroG-AGY-Toolkit?sort=semver&style=flat-square" alt="Latest release"></a>
  <a href="https://github.com/swttttt/ZeroG-AGY-Toolkit/releases"><img src="https://img.shields.io/github/downloads/swttttt/ZeroG-AGY-Toolkit/total?style=flat-square" alt="Downloads"></a>
  <a href="https://github.com/swttttt/ZeroG-AGY-Toolkit/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/swttttt/ZeroG-AGY-Toolkit/ci.yml?branch=main&label=CI&style=flat-square" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/swttttt/ZeroG-AGY-Toolkit?style=flat-square" alt="License"></a>
  <a href="docs/COMPATIBILITY.md"><img src="https://img.shields.io/badge/platforms-Windows%20%7C%20macOS%20%7C%20Linux%20%7C%20WSL2-6d70f5?style=flat-square" alt="Platforms"></a>
  <a href="#vì-sao-chọn-zerog"><img src="https://img.shields.io/badge/languages-18-6d70f5?style=flat-square" alt="18 ngôn ngữ giao diện"></a>
</p>

<p align="center">
  <a href="#điểm-nổi-bật">Điểm nổi bật</a> ·
  <a href="#ảnh-chụp-màn-hình">Ảnh chụp màn hình</a> ·
  <a href="#hiệu-ứng-zero-g">Hiệu ứng Zero-G</a> ·
  <a href="#cài-đặt-và-gỡ-cài-đặt">Cài đặt</a> ·
  <a href="#quyền-riêng-tư-và-bảo-mật">Quyền riêng tư và bảo mật</a> ·
  <a href="docs/COMPATIBILITY.md">Tương thích</a> ·
  <a href="CHANGELOG.md">Nhật ký thay đổi</a>
</p>

---

## Điểm nổi bật

- **Hạn mức và chi phí, từ đầu đến cuối**: hạn mức, token, bộ nhớ đệm, ngữ cảnh, độ trễ token đầu tiên và chi phí ước tính trong một bảng, mỗi số liệu đều ghi rõ nguồn (Chính thức / Nhật ký / Ước tính); lệnh gọi của subagent, CLI `agy` và bước kiểm tra an toàn cũng được tính.
- **Một phần của chính Antigravity**: mở ZeroG từ thanh bên trái của Antigravity; ở chế độ nâng cao, vầng sáng hạn mức, ngăn tổng quan và số liệu dưới mỗi phản hồi xuất hiện ngay trong cửa sổ Antigravity, và giao diện của chính Antigravity có thể được dịch sang 12 ngôn ngữ.
- **Hiệu ứng Zero-G**: ánh sao chổi, màu hổ phách khi chờ, quả cầu giai đoạn — chỉ cần liếc qua là biết agent đang làm gì và có đang chờ bạn hay không.
- **Tài khoản và instance**: chuyển đổi tài khoản một chạm, đọc nền hạn mức của các tài khoản khác, gợi ý hoặc tự động chuyển khi hạn mức sắp hết; nhiều instance Antigravity; đồng bộ đăng nhập lên máy chủ SSH và WSL2.
- **Proxy độc lập không cần TUN**: toàn bộ Antigravity đi qua proxy HTTP / HTTPS / SOCKS5, thông tin xác thực đi qua bộ chuyển tiếp cục bộ thay vì dòng lệnh; quét cổng, kiểm tra kết nối, ép dùng HTTP/1.1.
- **Trợ lý AI tùy chọn (mặc định tắt)**: với nhà cung cấp mô hình của riêng bạn, dịch quá trình suy nghĩ và tiêu đề trên thanh bên, hoàn thành bằng `Tab`, tối ưu prompt, hoặc giao tác vụ cho Codex CLI / Claude Code CLI trên máy của bạn; khóa chỉ nằm trên máy tính này.

## Ảnh chụp màn hình

Mọi ảnh chụp màn hình đều là ZeroG thật với dữ liệu Antigravity thật; tài khoản, dự án, tiêu đề cuộc trò chuyện, đường dẫn và thông điệp commit đã được làm mờ.

![Trung tâm điều khiển](screenshots/en/dashboard.png)

| | |
|---|---|
| ![Mức sử dụng](screenshots/en/usage.png)<br>**Mức sử dụng**: token, bộ nhớ đệm, độ trễ và chi phí ước tính | ![Hạn mức](screenshots/en/quota.png)<br>**Hạn mức**: phần còn lại, nhịp dùng, dự báo cạn |
| ![Tài khoản](screenshots/en/accounts.png)<br>**Tài khoản**: gói, kiểm tra tình trạng, chuyển đổi một chạm | ![Giao diện gốc](screenshots/en/native-ui.png)<br>**Giao diện gốc**: các thành phần trong cửa sổ Antigravity |

<details>
<summary>Xem 6 trang còn lại</summary>

| | |
|---|---|
| ![Ngữ cảnh](screenshots/en/context.png)<br>**Ngữ cảnh**: cấu trúc cửa sổ, mức tăng và tình trạng | ![Phiên](screenshots/en/sessions.png)<br>**Phiên**: tìm kiếm, sắp xếp, tạo nhánh và xuất |
| ![Tác vụ](screenshots/en/tasks.png)<br>**Trung tâm tác vụ**: agent gốc, kế hoạch và lệnh gọi công cụ | ![Dự án](screenshots/en/projects.png)<br>**Dự án**: cuộc trò chuyện, token, dòng thời gian commit Git |
| ![Prompt](screenshots/en/prompts.png)<br>**Prompt**: mẫu theo tình huống và lịch sử prompt | ![Giao diện](screenshots/en/appearance.png)<br>**Giao diện**: chủ đề, chuyển động, mật độ, ngôn ngữ |

</details>

## Hiệu ứng Zero-G

Đẹp chỉ là phụ: mỗi vệt sáng đều đang trông chừng agent giúp bạn. Không cần quay lại đọc nhật ký; chỉ cần liếc qua ô nhập và thanh bên là biết nó đang làm gì và có đang chờ bạn hay không.

![Khi agent đang làm việc, một sao chổi chạy quanh ô nhập và dòng của cuộc trò chuyện trên thanh bên, quả cầu dưới ô nhập đổi hình theo từng bước, và mọi thứ chuyển sang màu hổ phách khi nó chờ phê duyệt](assets/showcase/en/running.gif)

- **Ánh sao chổi**: Khi agent làm việc, một sao chổi chạy dọc viền ô nhập và dòng của cuộc trò chuyện trên thanh bên cũng sáng theo, kèm thời gian đã chạy và tiến độ kế hoạch. Ánh sáng chỉ nằm trên viền và ngay bên ngoài, không bao giờ che chữ bạn đang gõ.
- **Màu hổ phách là đến lượt bạn**: Khi agent dừng ở một bước cần bạn phê duyệt, ánh sáng và bộ hẹn giờ chuyển sang màu hổ phách và viền chậm rãi “thở”. Dù nhiều cuộc trò chuyện đang chạy cùng lúc, cuộc nào đang chờ bạn cũng thấy ngay.
- **Quả cầu giai đoạn**: Chín hạt dưới ô nhập, đổi hình theo từng loại bước, bên cạnh là tệp đang được đọc hoặc lệnh đang chạy.

<p align="center">
  <img src="assets/showcase/en/phase-orb.gif" width="600" alt="Chín hình dạng của quả cầu giai đoạn: suy luận, đọc, tìm kiếm, chỉnh sửa, chạy lệnh, duyệt web, gọi MCP, cập nhật kế hoạch, chờ bạn">
</p>
<p align="center"><sub>Chín hình dạng phóng to 6 lần; quả cầu nhỏ bên dưới mỗi ô là kích thước thật của nó dưới ô nhập (16 px).</sub></p>

| ![Năm bảng màu](assets/showcase/en/palettes.gif) | ![Vầng sáng hạn mức](assets/showcase/en/quota-halo.gif) |
|---|---|
| **Năm bảng màu, ba mức cường độ**: Quỹ đạo, Bình minh, Đầm phá, Mực hoặc màu nhấn của chủ đề Antigravity; Nhẹ, Chuẩn hoặc Đậm, tốc độ từ 50 đến 200%. | **Vầng sáng hạn mức**: Đường mảnh dọc ô nhập chính là phần hạn mức còn lại của mô hình đang chọn (khi agent làm việc, nó nhường viền cho sao chổi). Nó ngắn dần từ giữa cạnh trên xuống hai bên, chuyển sang màu ấm khi còn dưới một nửa và sang đỏ khi gần hết. Cũng có thể hiện hai vòng: vòng trong là cửa sổ hạn mức ngắn hơn, vòng ngoài là cửa sổ dài hơn. |

Các hiệu ứng này thuộc chế độ nâng cao: khi bật chế độ nâng cao, tất cả đều bật, và có thể tắt riêng từng cái trong Cài đặt → Giao diện gốc. Nếu hệ thống bật giảm chuyển động, sao chổi đứng yên và viền chỉ giữ một màu tĩnh; khi cửa sổ Antigravity được thu nhỏ, hoạt ảnh tạm dừng.

<sub>Các ảnh GIF được ghi lại từ chính mã chạy trong cửa sổ của ZeroG, kết xuất trực tiếp; cửa sổ Antigravity xung quanh là bản mô phỏng giản lược, còn tiêu đề cuộc trò chuyện, tệp và lệnh đều là ví dụ.</sub>

## Tính năng

### Bảng ZeroG (thanh bên trái hoặc ngăn phụ của Antigravity)

ZeroG có lối vào riêng trên thanh bên trái của Antigravity (MCP App riêng của plugin, `zerog_panel`): một cú nhấp sẽ mở nó thành một trang đầy đủ bên trong Antigravity. Ngăn phụ vẫn hoạt động như trước.

| Trang | Nội dung hiển thị |
|---|---|
| Trung tâm điều khiển | Kết nối, tài khoản và gói, mô hình hiện tại, các phiên đang chạy, hạn mức còn lại và đếm ngược đến lúc đặt lại, token hôm nay và trong 7/30 ngày, tỷ lệ trúng bộ nhớ đệm, độ trễ token đầu tiên và tốc độ đầu ra, xu hướng sử dụng, bản đồ nhiệt hoạt động, cơ cấu mô hình; có thể sắp xếp lại và ẩn các thẻ |
| Mức sử dụng | Token đầu vào / đầu ra / suy luận / bộ nhớ đệm, từ theo giờ đến theo năm; lọc chéo theo mô hình, phiên, dự án và tài khoản; danh sách yêu cầu theo từng lệnh gọi (đánh dấu các lần thử lại, mất bộ nhớ đệm và nén ngữ cảnh); lệnh gọi của subagent (vẫn được tính sau khi Antigravity giải phóng chúng), của CLI `agy` và của bước kiểm tra an toàn; chi phí ước tính theo bảng giá chính thức tích hợp sẵn với 16 loại tiền tệ; xuất CSV / JSON; tùy chọn xem mức sử dụng trên nhiều thiết bị và từ máy chủ SSH |
| Ngữ cảnh | Mức dùng cửa sổ, cấu trúc theo các danh mục của chính Antigravity, đường cong tăng trưởng, các tin nhắn nặng nhất, tình trạng, số lượt còn lại (kèm cơ sở tính) |
| Hạn mức | Mọi cửa sổ của mọi nhóm hạn mức kèm thời gian đến lúc đặt lại, lịch sử, dự báo cạn dựa trên nhịp dùng gần đây, cảnh báo hạn mức thấp |
| Phiên | Tìm kiếm chính thức của Antigravity cùng chỉ mục toàn văn cục bộ, bộ lọc, gắn sao / ghim / lưu trữ, thẻ và nhóm, tạo nhánh từ bất kỳ lượt nào, xuất Markdown / JSON, thao tác hàng loạt |
| Trung tâm tác vụ | Agent gốc và subagent đang chạy, đang chờ phê duyệt hoặc đang rảnh; dòng thời gian song song; kế hoạch do agent viết; dòng thời gian lệnh gọi công cụ và lý do thất bại; MCP và tác vụ nền; dừng qua API chính thức sau khi xác nhận |
| Tài khoản | Tài khoản hiện tại, các tài khoản đã thấy trước đây kèm số liệu hạn mức gần nhất, ghi chú và nhóm, kiểm tra tình trạng; **chuyển đổi tài khoản một chạm** (Windows; thử nghiệm trên macOS và Linux); đọc nền hạn mức của các tài khoản chưa đăng nhập qua dịch vụ Antigravity trên máy tính (dự phòng bằng `agy`) (mặc định tắt); khi tài khoản đang đăng nhập sắp hết hạn mức, gợi ý hoặc tự động chuyển sang tài khoản đã lưu còn nhiều hạn mức nhất; proxy riêng cho từng tài khoản; đồng bộ đăng nhập lên máy chủ SSH |
| Nhiều instance | Nhiều cửa sổ Antigravity chạy song song, mỗi cửa sổ có thư mục dữ liệu riêng (`--user-data-dir`), tên, thư mục mở khi khởi động, proxy và tham số bổ sung; mọi instance dùng chung một đăng nhập Google, nên chúng tách dự án và cài đặt, không tách tài khoản |
| Dự án | Theo từng không gian làm việc: cuộc trò chuyện, token, chi phí ước tính, commit Git và số dòng, dòng thời gian hoạt động |
| Prompt | 10 mẫu tình huống tích hợp sẵn, mẫu của riêng bạn, `{{variables}}`, mẫu theo dự án, lịch sử prompt; được chèn vào ô nhập, không bao giờ tự gửi thay bạn |
| Trung tâm cập nhật | Kiểm tra phiên bản mới trên GitHub Releases, cập nhật một chạm, tiến trình, lịch sử cập nhật; tự động hoàn nguyên khi phiên bản mới không khởi động được, dùng `--restore` để quay lại thủ công |
| Cài đặt | 18 ngôn ngữ giao diện, chủ đề, chuyển động, mật độ, biểu tượng khay hệ thống / thanh menu, giao diện gốc, mạng & proxy, AI & mô hình ngoài, quy tắc cho agent, dòng lệnh và MCP, giá và tiền tệ, quyền riêng tư và thiết bị (máy chủ SSH, WSL2), cập nhật, chẩn đoán (kèm kiểm tra tương thích), nhập / xuất cài đặt và các bản sao |

`Ctrl/⌘ + K` mở bảng lệnh ở bất cứ đâu.

### Bên trong cửa sổ Antigravity (chế độ nâng cao)

Mỗi mục có công tắc riêng, tự tắt khi gặp lỗi và biến mất khi bị tắt:

- **Ô nhập và hạn mức**: pin hạn mức và thẻ hạn mức, **vầng sáng hạn mức**, mốc tham chiếu cho nhịp dùng đều trong 7 ngày và hai cửa sổ hạn mức của Gemini, hạn mức trong menu mô hình; cảnh báo ngữ cảnh kèm mục tiêu ngữ cảnh tùy chọn (256K / 500K / 1M), cảnh báo khi phản hồi dạng luồng bị kẹt.
- **Tổng quan và cuộc trò chuyện**: ngăn tổng quan (tác vụ hiện tại, kế hoạch và dấu vết từng bước, ngữ cảnh, mức sử dụng của subagent; có thể giữ ghim trong cửa sổ hẹp); thống kê cuộc trò chuyện (nhánh Git và thay đổi, biểu đồ số lượt / token / chi phí / tốc độ); mô hình, token, lượt trúng bộ nhớ đệm, chi phí ước tính và phân tích bộ nhớ đệm của từng lệnh gọi dưới mỗi phản hồi; tự động mở các khối suy nghĩ và thu gọn các thẻ MCP đã xong.
- **Thanh bên**: trạng thái chạy và hiệu ứng (bộ hẹn giờ, tiến độ kế hoạch, chờ phê duyệt), ngày tạo trước tiêu đề, nhóm ghim các tác vụ đang chạy, số dòng hiển thị cho mỗi dự án, số chưa đọc trên tiêu đề cửa sổ; thả một thư mục vào thanh bên để bắt đầu một dự án.
- **Chỉnh sửa và tệp**: sửa tin nhắn ngay tại chỗ (tạo nhánh từ bước đó); tệp lớn được thả hoặc dán vào trở thành tham chiếu tệp gốc, nội dung dán dài trở thành tệp; thanh công cụ khi di chuột lên nhãn tệp và liên kết `file://` (xem trước, mở bằng ứng dụng mặc định, hiện trong trình quản lý tệp, sao chép đường dẫn, chèn vào ô nhập); xem trước ngoại tuyến `.xlsx` / `.csv` / `.tsv` / `.docx` và tệp `.html` cục bộ trong sandbox; menu ngữ cảnh cho tệp.
- **Tìm kiếm và Git**: kết quả toàn văn cục bộ ngay trong ô tìm kiếm của chính Antigravity; tìm và chuyển nhánh Git.
- **Diện mạo và thao tác**: bộ màu cửa sổ (`native` / `oled` / `grayscale` / `nord` / `warm`) cùng màu nhấn, độ bo góc và CSS của riêng bạn; chọn phông chữ cục bộ; bảng lệnh trong cửa sổ (`Ctrl/⌘ + Shift + K`), thao tác nhanh và mức sử dụng hôm nay trên thanh tiêu đề, phím tắt tùy chỉnh; xuất cuộc trò chuyện (Markdown / JSON, có thể kèm lệnh gọi công cụ và phần suy nghĩ nếu muốn).
- **Giao diện Antigravity bằng 12 ngôn ngữ**: menu, cài đặt, hộp thoại, phê duyệt, trang hạn mức và gói, với giờ và ngày theo định dạng địa phương và từ điển tùy chỉnh; cuộc trò chuyện, mã, tên tệp và tiêu đề do bạn đặt được giữ nguyên.

### Mạng & proxy (không cần TUN)

Cài đặt → Mạng & proxy: định tuyến toàn bộ Antigravity qua proxy HTTP, HTTPS, SOCKS5 hoặc SOCKS5h mà không cần bật TUN toàn hệ thống. Proxy có tên người dùng và mật khẩu đi qua một bộ chuyển tiếp do ZeroG chạy trên `127.0.0.1`, nên thông tin xác thực không bao giờ xuất hiện trong cờ khởi động, lối tắt, nhật ký, tệp xuất hay dữ liệu đồng bộ. Quét các cổng proxy cục bộ phổ biến, kiểm tra kết nối trực tiếp và ép dùng HTTP/1.1 (`--disable-http2` + `GODEBUG=http2client=0`) để tránh kẹt HTTP/2 sau một số proxy; sau đó khởi động lại Antigravity qua proxy bằng một chạm hoặc ghi cấu hình vào trình khởi chạy trên màn hình nền. Mỗi tài khoản và mỗi instance cũng có thể có proxy riêng.

### Trợ lý AI và subagent ngoài (mặc định tắt)

Cài đặt → AI & mô hình ngoài: kết nối nhà cung cấp mô hình của riêng bạn (OpenAI Chat, OpenAI Responses, Anthropic, Gemini, hoặc URL gateway tương thích), rồi bật những gì bạn muốn: dịch quá trình suy nghĩ, dịch tiêu đề tiếng nước ngoài trên thanh bên (khôi phục khi tắt), hoàn thành bằng `Tab` trong ô nhập, nút tối ưu prompt; hoặc giao một tác vụ độc lập cho Codex CLI, Claude Code CLI hay một mô hình tùy chỉnh đã cài trên máy của bạn. Khóa API chỉ nằm trên máy tính này, được che trên giao diện và loại khỏi nhật ký, tệp xuất và đồng bộ đa thiết bị. Không có gì được gửi đi cho đến khi bạn cấu hình; các tính năng phân tích và nâng cấp của ZeroG không bao giờ phụ thuộc vào những tính năng này.

### Quy tắc cho agent (mặc định tắt)

Hai thói quen làm việc cho các agent của Antigravity: “Báo cáo tiến độ” và “Tìm kiếm và đọc hiệu quả”. Đúng như tài liệu của Antigravity mô tả, chúng được ghi vào `rules/` trong thư mục plugin riêng của ZeroG và bị xóa khi tắt; các yêu cầu và phê duyệt của Antigravity không bị động đến.

### Dòng lệnh và MCP

Khi ZeroG đang chạy, lệnh `zerog` trong terminal hiển thị trạng thái, hạn mức, tài khoản, mức sử dụng và các tác vụ đang chạy (`status`, `quota`, `accounts`, `usage`, `tasks`, lệnh nào cũng có `--json`), còn `zerog switch <tài khoản> --yes` chuyển tài khoản; máy chủ MCP chỉ đọc `zerog-mcp` cung cấp cùng dữ liệu cho các agent lập trình khác và không thể thay đổi gì. Các trình khởi chạy nằm trong `~/.zerog/bin` (do ZeroG đã cài ghi ra khi Antigravity khởi động nó); Cài đặt → Agent → Dòng lệnh và MCP hiển thị đường dẫn của chúng và một cấu hình MCP để sao chép. Lối vào trên thanh bên trái là một MCP App đi kèm plugin ZeroG, được khai báo trong `mcp_config.json` riêng của plugin; ZeroG không bao giờ sửa cấu hình MCP của Antigravity hay bất kỳ chương trình nào khác.

### Tiện ích mở rộng

Các plugin khác có thể hoạt động cùng ZeroG nếu tuân theo [quy ước mở rộng](docs/EXTENSIONS.en.md): đánh dấu các nút của riêng bạn bằng `[data-zg-ext-root]` và ZeroG sẽ không bao giờ dịch hay vẽ lại chúng; dùng các biến chủ đề `--zg-*` để theo bộ màu cửa sổ của ZeroG. Danh sách đăng ký nằm ở [plugins/registry.json](plugins/registry.json).

## Vì sao chọn ZeroG

- **Xây dựng cho Antigravity**: các tính năng phân tích và nâng cấp cốt lõi chỉ phục vụ Antigravity, mọi số liệu đều lấy từ API và tệp cục bộ của chính nó; không phải một bảng điều khiển chung cho nhiều IDE. Trợ lý AI tùy chọn và subagent ngoài mặc định tắt và chỉ hoạt động khi bạn đã cấu hình.
- **Dữ liệu đáng tin cậy**: mỗi con số đều cho biết nguồn gốc — **Chính thức** (do máy chủ ngôn ngữ trả về), **Nhật ký** (phân tích từ nhật ký cục bộ), **Ước tính** (kèm cơ sở tính và khoảng giá trị). Không bịa ra token, hạn mức, chi phí hay tiến độ.
- **Ưu tiên cục bộ, không telemetry**: lịch sử trò chuyện, mã nguồn và dữ liệu tài khoản không rời khỏi máy tính của bạn.
- **Không bao giờ làm hỏng ứng dụng chủ**: các thành phần trong cửa sổ tự tắt khi gặp lỗi; thư mục cài đặt của Antigravity, `config.json` và các cuộc trò chuyện không bao giờ bị sửa đổi, còn thông tin đăng nhập chỉ đổi khi chuyển tài khoản (do bạn, hoặc do tính năng tự động chuyển mà bạn đã bật).
- **Theo kịp Antigravity**: sau khi Antigravity cập nhật, ZeroG chạy một bước kiểm tra tương thích chỉ đọc (Cài đặt → Chẩn đoán → Tương thích); chuyển đổi tài khoản tạm chờ trên phiên bản chưa được kiểm chứng, và các thành phần mà phần cửa sổ tương ứng đã biến mất sẽ tự tắt.
- **Cập nhật tự động an toàn**: chỉ từ GitHub Releases chính thức, xác minh SHA-256 và chữ ký Ed25519 (bản phát hành không có chữ ký hợp lệ sẽ không bao giờ được cài), cài bên cạnh phiên bản đang chạy, tự động hoàn nguyên khi thất bại, không bao giờ đóng Antigravity hay agent đang chạy.
- **Nhẹ**: dịch vụ nền dùng khoảng 0,1 % của một lõi khi rảnh và 60–90 MB bộ nhớ; các thành phần trong cửa sổ hiển thị trong khoảng 1,6 ms ([số liệu đo](docs/performance.md)).
- **18 ngôn ngữ**: 简体中文, 繁體中文, English, 日本語, 한국어, Español, Français, Deutsch, Português (Brasil), Русский, Italiano, Tiếng Việt, Türkçe, Polski, Čeština, العربية (bố cục từ phải sang trái), Bahasa Indonesia, ไทย — trong bảng điều khiển và trong các thành phần của ZeroG trong cửa sổ Antigravity, mặc định theo ngôn ngữ hệ thống. Giao diện của chính Antigravity (chế độ nâng cao) có sẵn bản dịch sang 12 ngôn ngữ: 简体中文, 繁體中文, 日本語, 한국어, Español, Français, Deutsch, Português (Brasil), Русский, Tiếng Việt, Türkçe, ไทย; văn bản giao diện mới của mọi phiên bản Antigravity đều được thêm vào cả 12.

## Cài đặt và gỡ cài đặt

### Yêu cầu

> - **Antigravity** 2.38 trở lên, đã khởi động ít nhất một lần (đã kiểm chứng với 2.38.0).
> - **Windows** 10 / 11 (x64); **macOS** 11+ (Apple Silicon, Intel); **Linux**: Ubuntu 22.04 / 24.04 LTS được kiểm thử trong CI, các bản phân phối khác ở mức thử nghiệm; **WSL2**: thử nghiệm, ZeroG được cài ở phía mà Antigravity đang chạy.
> - **Node.js**: không cần cho gói phát hành — nếu không có Node.js 22.13+, trình cài đặt dùng runtime đi kèm Antigravity (chỉ đọc, không bao giờ bị thay đổi). Build từ mã nguồn cần Node.js 22.13+ và pnpm.
> - **Không** cần `npm install`, **không** cần quyền administrator / root (chỉ bước `apt install` của gói `.deb` cần `sudo`).
> - **Mạng**: chỉ để tải xuống; bản thân ZeroG chạy ngoại tuyến, việc kiểm tra cập nhật kết nối tới `api.github.com` (có thể tắt), và mọi kết nối khác đều chỉ diễn ra khi bạn tự bật — xem [Quyền riêng tư và bảo mật](#quyền-riêng-tư-và-bảo-mật).
>
> Mức độ kiểm thử của từng hệ thống: [Tương thích](#tương-thích).

### Cách 1: tải gói cài đặt (đơn giản nhất)

Tải tệp dành cho hệ thống của bạn từ [bản phát hành mới nhất](https://github.com/swttttt/ZeroG-AGY-Toolkit/releases/latest):

| Hệ thống | Tệp | Cách làm |
|---|---|---|
| Windows | `ZeroG-AGY-Toolkit-vX.Y.Z-windows-setup.exe` | Nhấp đúp vào tệp |
| macOS | `ZeroG-AGY-Toolkit-vX.Y.Z-macos.dmg` | Mở tệp, nhấp đúp vào `Install ZeroG.command` |
| macOS (Homebrew) | — | `brew tap swttttt/zerog https://github.com/swttttt/ZeroG-AGY-Toolkit && brew install --cask zerog-agy-toolkit` |
| Debian / Ubuntu | `ZeroG-AGY-Toolkit-vX.Y.Z-linux.deb` | `sudo apt install ./ZeroG-AGY-Toolkit-vX.Y.Z-linux.deb`, sau đó mỗi người dùng tự chạy `zerog-agy-install` |
| Linux khác, WSL2 | `ZeroG-AGY-Toolkit-vX.Y.Z-universal.zip` | Giải nén rồi chạy `./install.sh` (xem cách 3) |

Tất cả đều chạy cùng một trình cài đặt và đều có trong tệp `SHA256SUMS.txt` đã ký của bản phát hành. Các gói không có chữ ký Authenticode hay chữ ký Apple, nên Windows SmartScreen hoặc macOS Gatekeeper sẽ yêu cầu bạn xác nhận khi mở lần đầu; cần nhấp vào đâu: [docs/INSTALL.md](docs/INSTALL.md#packages).

### Cách 2: để agent cài đặt giúp bạn

Gửi nội dung này cho agent của Antigravity (hoặc bất kỳ agent lập trình cục bộ nào bạn đang dùng):

```text
Hãy cài đặt (hoặc cập nhật) ZeroG-AGY-Toolkit, plugin cho Google Antigravity, trên máy tính này.
Làm đúng theo https://github.com/swttttt/ZeroG-AGY-Toolkit/blob/main/docs/INSTALL_AGENT.md:
1. Đọc README của ZeroG và hướng dẫn đó trước.
2. Kiểm tra hệ điều hành, đây có phải WSL không, và thư mục hồ sơ (profile) của Antigravity có tồn tại không.
3. Kiểm tra các phụ thuộc (Node.js là tùy chọn, Linux cần unzip); không tự cài đặt bất cứ thứ gì.
4. Chỉ lấy bản phát hành ổn định mới nhất từ github.com/swttttt/ZeroG-AGY-Toolkit/releases.
5. Đối chiếu SHA-256 của tệp zip với SHA256SUMS.txt; nếu không khớp thì dừng lại và báo cho tôi.
6. Chạy trình cài đặt có sẵn trong gói với --doctor (-Doctor trên Windows) trước, rồi mới cài đặt.
7. Giữ nguyên cài đặt ZeroG, bản ghi tài khoản, lịch sử trò chuyện và các plugin khác của tôi.
8. Không sửa tệp chương trình hay cài đặt của Antigravity; không đóng hoặc khởi động lại Antigravity hay các agent đang chạy.
9. Không bao giờ pipe nội dung tải về thẳng vào shell; không bao giờ dùng quyền administrator.
10. Sau đó chạy lại doctor để kiểm tra phiên bản và xác nhận plugin được tải.
11. Báo cáo phiên bản đã cài, phiên bản bị thay thế, vị trí bản sao lưu và những việc tôi còn cần làm (bật plugin trong Customizations, hoặc khởi động lại sidecar ZeroG).
```

Toàn bộ quy tắc cho agent và lệnh cho từng bước: [docs/INSTALL_AGENT.md](docs/INSTALL_AGENT.md).

### Cách 3: dòng lệnh

Tải bản phát hành ổn định mới nhất, xác minh SHA-256, giải nén và cài đặt. Mở mục dành cho hệ thống của bạn:

<details>
<summary><b>Windows (PowerShell)</b></summary>

```powershell
$ProgressPreference = 'SilentlyContinue'
$repo = 'swttttt/ZeroG-AGY-Toolkit'
$rel  = Invoke-RestMethod "https://api.github.com/repos/$repo/releases/latest"
$zip  = $rel.assets | Where-Object { $_.name -like 'ZeroG-AGY-Toolkit-v*-universal.zip' }
$sums = $rel.assets | Where-Object { $_.name -eq 'SHA256SUMS.txt' }
$dir  = Join-Path $env:TEMP "zerog-$($rel.tag_name)"
New-Item -ItemType Directory -Force $dir | Out-Null
Invoke-WebRequest $zip.browser_download_url -OutFile "$dir\$($zip.name)"
Invoke-WebRequest $sums.browser_download_url -OutFile "$dir\SHA256SUMS.txt"
$want = ((Get-Content "$dir\SHA256SUMS.txt") -match [regex]::Escape($zip.name) -split '\s+')[0]
$have = (Get-FileHash "$dir\$($zip.name)" -Algorithm SHA256).Hash.ToLower()
if ($want -ne $have) { throw "SHA-256 mismatch for $($zip.name): do not install it" }
Expand-Archive "$dir\$($zip.name)" -DestinationPath $dir -Force
powershell -NoProfile -ExecutionPolicy Bypass -File "$dir\ZeroG-AGY-Toolkit-$($rel.tag_name)\install.ps1"
```

`-ExecutionPolicy Bypass` chỉ áp dụng cho tiến trình PowerShell đó; không có cài đặt hệ thống nào bị thay đổi.

</details>

<details>
<summary><b>macOS</b></summary>

```sh
REPO=swttttt/ZeroG-AGY-Toolkit
TAG=$(curl -fsSL "https://api.github.com/repos/$REPO/releases/latest" | sed -n 's/.*"tag_name": *"\([^"]*\)".*/\1/p' | head -n 1)
DIR=$(mktemp -d) && cd "$DIR"
curl -fLO "https://github.com/$REPO/releases/download/$TAG/ZeroG-AGY-Toolkit-$TAG-universal.zip"
curl -fLO "https://github.com/$REPO/releases/download/$TAG/SHA256SUMS.txt"
grep "ZeroG-AGY-Toolkit-$TAG-universal.zip\$" SHA256SUMS.txt | shasum -a 256 -c -
unzip -q "ZeroG-AGY-Toolkit-$TAG-universal.zip"
"./ZeroG-AGY-Toolkit-$TAG/install.sh"
```

</details>

<details>
<summary><b>Linux</b></summary>

```sh
REPO=swttttt/ZeroG-AGY-Toolkit
TAG=$(curl -fsSL "https://api.github.com/repos/$REPO/releases/latest" | sed -n 's/.*"tag_name": *"\([^"]*\)".*/\1/p' | head -n 1)
DIR=$(mktemp -d) && cd "$DIR"
curl -fLO "https://github.com/$REPO/releases/download/$TAG/ZeroG-AGY-Toolkit-$TAG-universal.zip"
curl -fLO "https://github.com/$REPO/releases/download/$TAG/SHA256SUMS.txt"
grep "ZeroG-AGY-Toolkit-$TAG-universal.zip\$" SHA256SUMS.txt | sha256sum -c -
unzip -q "ZeroG-AGY-Toolkit-$TAG-universal.zip"
"./ZeroG-AGY-Toolkit-$TAG/install.sh"
```

</details>

<details>
<summary><b>WSL2</b></summary>

ZeroG phải được cài ở phía mà Antigravity đang chạy. Kiểm tra trước, rồi chọn:

```sh
./install.sh --doctor                 # trong thư mục đã giải nén: kiểm tra WSL và Antigravity ở cả hai phía
./install.sh --target windows         # Antigravity chạy trên Windows (kể cả khi dự án của bạn nằm trong WSL)
./install.sh --target linux           # Antigravity chạy bên trong bản phân phối WSL này (WSLg)
```

Nếu không có `--target`, khi Antigravity chỉ có trên Windows, trình cài đặt sẽ giải thích rồi dừng lại thay vì cài vào hệ thống tệp Linux; khi Antigravity có ở cả hai phía, nó sẽ yêu cầu bạn chọn.

</details>

**Sau lần cài đặt đầu tiên, hãy bật plugin trong Antigravity** (ZeroG không bao giờ tự thay đổi cài đặt của Antigravity thay bạn): Antigravity → **Customizations** (hoặc mở `customization://zerog`) → bật plugin **ZeroG-AGY-Toolkit** và sidecar của nó → mở ZeroG từ lối vào của nó trên thanh bên trái hoặc từ ngăn phụ.

**Cài đè lên phiên bản hiện có** chính là cập nhật: cài đặt và bản ghi của ZeroG được giữ lại (trong `~/.gemini/antigravity/sidecar_data/zerog`), các cuộc trò chuyện của Antigravity và các plugin khác không bị động đến, và phiên bản bị thay thế được sao lưu vào `~/.zerog/backups`. Khi Antigravity đang chạy, phiên bản mới được cài bên cạnh phiên bản cũ và chỉ dịch vụ riêng của ZeroG khởi động lại — không cần khởi động lại Antigravity. Kiểm tra bản cài đặt bằng `-Doctor` / `--doctor`; khôi phục bản sao lưu mới nhất bằng `-Restore` / `--restore`. Chi tiết: [docs/INSTALL.md](docs/INSTALL.md).

### Cập nhật và gỡ cài đặt

**Cập nhật** (từ 0.4.0): khoảng 90 giây sau khi khởi động và sau đó cứ mỗi giờ, ZeroG kiểm tra GitHub Releases chính thức. Khi có phiên bản mới, góc dưới bên phải của bảng hiện “Có phiên bản mới” cùng các nút **Cập nhật ngay**, **Nhắc lại sau** và **Xem nhật ký thay đổi**; bạn cũng có thể kiểm tra thủ công qua thanh bên → Cập nhật (Trung tâm cập nhật) hoặc Cài đặt → Cập nhật. Trong cửa sổ Antigravity, phiên bản mới hiện thành một nút trên thanh tiêu đề, kèm một thẻ cập nhật tự mở một lần: cả hai phiên bản, ngày phát hành, những điểm mới bằng ngôn ngữ giao diện của bạn, gói có được ký hay không và dung lượng của gói. Sau khi bấm **Cập nhật ngay**, thẻ hiển thị tiến trình tổng thể và bốn bước (tải xuống, xác minh, cài đặt, khởi động lại), còn nút trên thanh tiêu đề hiện một vòng tiến trình; **Để sau** ẩn nó trong một ngày, **Bỏ qua phiên bản này** sẽ không đề xuất phiên bản đó nữa. Một lần cập nhật sẽ tải xuống → xác minh SHA-256 và chữ ký Ed25519 → sao lưu → cài bên cạnh phiên bản đang chạy → chỉ khởi động lại dịch vụ ZeroG. Nếu phiên bản mới không tải được, bị lỗi khi khởi động hoặc không vượt qua các bước kiểm tra của chính nó, phiên bản trước sẽ tự động quay lại. Phiên bản trước được giữ lại cho đến khi bản cập nhật tiếp theo tự xác nhận, và Cài đặt → Cập nhật → **Hoàn nguyên về v…** sẽ quay lại phiên bản đó (dữ liệu của bạn vẫn giữ nguyên). Bản sao lưu đầy đủ trong `~/.zerog/backups` cũng vẫn được giữ; để cài lại bản sao lưu đó:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1 -Restore
```

```sh
./install.sh --restore
```

0.3.x không có trình cập nhật tích hợp: hãy cài 0.4.0 một lần như hướng dẫn ở trên. Cách cập nhật hoạt động, mọi cài đặt liên quan và điều gì xảy ra khi thất bại: [docs/UPDATE.md](docs/UPDATE.md).

**Gỡ cài đặt** (chạy trong thư mục bản phát hành đã giải nén):

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\uninstall.ps1               # Windows: giữ lại cài đặt và bản ghi của ZeroG
powershell -NoProfile -ExecutionPolicy Bypass -File .\uninstall.ps1 -RemoveData   # Windows: xóa luôn cả chúng
```

```sh
./uninstall.sh                     # macOS / Linux: giữ lại cài đặt và bản ghi của ZeroG
./uninstall.sh --remove-data       # macOS / Linux: xóa luôn cả chúng
./uninstall.sh --target windows    # WSL2: gỡ bản đã cài ở phía Windows
```

Gỡ cài đặt sẽ chuyển thư mục plugin vào `~/.zerog/backups` (khôi phục bằng `--restore`), khôi phục các lối tắt Antigravity mà ZeroG đã thay đổi (Windows), xóa trình khởi chạy do ZeroG tạo (macOS) và xóa thông tin đăng nhập đã lưu cho tính năng chuyển đổi một chạm (`zerog-agy:*` trong Windows Credential Manager; các mục của dịch vụ `zerog-agy` trong Keychain của macOS hoặc keyring của Linux; `~/.zerog/vault` khi không có keyring), đồng thời đóng biểu tượng khay và xóa các trình khởi chạy dòng lệnh trong `~/.zerog/bin`. Nó **không bao giờ động đến** các cuộc trò chuyện của Antigravity, `config.json`, thông tin đăng nhập của chính Antigravity hay các plugin khác. Với Homebrew: `brew uninstall --cask zerog-agy-toolkit`; với gói `.deb`, trước tiên mỗi người dùng chạy `zerog-agy-uninstall`. Chi tiết: [docs/UNINSTALL.md](docs/UNINSTALL.md).

## Tương thích

| Hệ thống | Trạng thái | Ghi chú |
|---|---|---|
| Windows 11 x64 | **Đã kiểm chứng** | Nhóm bảo trì dùng hằng ngày với Antigravity 2.38.0; đã kiểm thử trong CI |
| Windows 10 x64 | **CI** | Runner Windows Server 2022 |
| macOS 11+ Apple Silicon | **CI** | Trình cài đặt, trình cập nhật và dịch vụ được kiểm thử trong CI; chưa chạy cùng Antigravity trên máy Mac |
| macOS 11+ Intel | Thử nghiệm | CI không có runner Intel |
| Ubuntu 22.04 / 24.04 x64 | **CI** | Chưa chạy cùng Antigravity cho Linux |
| Linux khác, ARM | Thử nghiệm | |
| WSL2 | Thử nghiệm | Đã triển khai nhận diện tình huống và `--target`, chưa kiểm thử trên máy WSL2 |

**Đã kiểm chứng** = nhóm bảo trì dùng với Antigravity thật; **CI** = trình cài đặt, cập nhật trong ứng dụng (đầu cuối) và dịch vụ ZeroG được kiểm thử trên hệ thống đó trong GitHub Actions ở mỗi lần thay đổi; **Thử nghiệm** = đã triển khai, chưa kiểm thử. Chuyển đổi tài khoản một chạm đã được kiểm chứng trên Windows và đang thử nghiệm trên macOS và Linux (mới kiểm thử với môi trường giả lập, chưa dùng với Antigravity thật); chế độ nâng cao có khởi động lại một chạm, trình khởi chạy “Antigravity (ZeroG)” và tùy chọn tự khởi động lại khi mở nguội trên macOS, cùng khởi động lại một chạm và trình khởi chạy XDG `.desktop` trên Linux — cả hai đều chưa chạy với Antigravity thật. Bảng đầy đủ theo tính năng và hệ thống: [docs/COMPATIBILITY.md](docs/COMPATIBILITY.md).

## Cấu hình

Mọi thứ nằm trên trang **Cài đặt** của ZeroG: tìm kiếm được trên mọi mục; khi nhập sẽ liệt kê những gì sẽ thay đổi; một bản sao được giữ lại trước khi ghi đè bất cứ thứ gì (10 bản gần nhất).

| Cài đặt | Mặc định | |
|---|---|---|
| Giao diện | Theo hệ thống | Chủ đề, chuyển động, mật độ, ngôn ngữ giao diện (mặc định theo ngôn ngữ hiển thị của hệ thống; tiếng Anh khi ZeroG không có) |
| Dịch giao diện Antigravity | Bật | Sang ngôn ngữ giao diện của ZeroG (tích hợp 12 ngôn ngữ); giống các thành phần trong cửa sổ, cần khởi động Antigravity với cổng gỡ lỗi; trên Windows cần khởi động lại một lần sau khi cài đặt |
| Giao diện gốc (chế độ nâng cao) | Tắt | Cần khởi động Antigravity với `--remote-debugging-port=0`: khởi động lại một chạm, tham số của lối tắt (Windows), trình khởi chạy “Antigravity (ZeroG)” hoặc tự khởi động lại khi mở nguội (tắt) trên macOS, trình khởi chạy `.desktop` trên Linux, hoặc thủ công; mỗi thành phần trong cửa sổ có công tắc riêng, bộ màu cửa sổ và CSS tùy chỉnh |
| Mạng & proxy | Tắt | Proxy độc lập (http / https / socks5 / socks5h, có thể kèm thông tin xác thực), quét cổng cục bộ, kiểm tra kết nối, ép dùng HTTP/1.1, khởi động lại qua proxy hoặc ghi vào trình khởi chạy |
| AI & mô hình ngoài | Tắt | Nhà cung cấp mô hình và khóa của riêng bạn (lưu trên máy tính này), dịch quá trình suy nghĩ, dịch tiêu đề, hoàn thành bằng `Tab`, tối ưu prompt, subagent ngoài |
| Quy tắc cho agent | Tắt | Báo cáo tiến độ, tìm kiếm và đọc hiệu quả |
| Ước tính chi phí | Bảng giá chính thức tích hợp sẵn | Cơ sở giá, bảng giá của riêng bạn, 16 loại tiền tệ và tỷ giá (tự nhập, hoặc tỷ giá tham chiếu của ECB khi bạn yêu cầu) |
| Quyền riêng tư và dữ liệu | Cục bộ | Chỉ mục tìm kiếm cục bộ, mức sử dụng trên nhiều thiết bị và đồng bộ cài đặt (tắt), mức sử dụng của CLI `agy` và bước kiểm tra an toàn, mức sử dụng từ máy chủ SSH (không cần cài ZeroG ở đó), đồng bộ đăng nhập sang WSL2 |
| Cập nhật | Tự động, Ổn định, 1 giờ | Kênh (Ổn định / Beta), khoảng thời gian kiểm tra, hỏi trước khi tải xuống, cài đặt sau khi tải xuống (tắt), hoàn nguyên khi thất bại (bật), lịch sử cập nhật |
| Chẩn đoán | — | Kiểm tra kết nối, kiểm tra tương thích, hiệu năng, xuất chẩn đoán (không có cuộc trò chuyện, prompt, địa chỉ e-mail hay thông tin xác thực) |

Vị trí lưu trữ: plugin ở `~/.gemini/config/plugins/zerog`; cài đặt và bản ghi của ZeroG ở `~/.gemini/antigravity/sidecar_data/zerog`; bản sao lưu, tệp cập nhật đã tải và trạng thái chế độ nâng cao ở `~/.zerog`.

## Kiến trúc

```mermaid
flowchart LR
  subgraph AG["Google Antigravity"]
    LS["Máy chủ ngôn ngữ<br>(Connect RPC)"]
    WIN["Cửa sổ Antigravity"]
    SC["Host sidecar"]
  end
  subgraph Z["Plugin ZeroG (zerog)"]
    BOOT["Trình nạp khởi động<br>sidecars/hub/main.mjs"]
    APP["Phiên bản đang hoạt động<br>app/{version}/server.mjs"]
    UI["Bảng ZeroG<br>React 19"]
    MCPAPP["Lối vào trên thanh bên trái<br>MCP App"]
    NAT["Thành phần trong cửa sổ<br>(chế độ nâng cao)"]
    UPD["Trình cập nhật"]
  end
  GH["GitHub Releases"]
  SC -->|khởi chạy| BOOT -->|active.json| APP
  APP -->|truy vấn chỉ đọc| LS
  APP --> UI
  MCPAPP -->|token cục bộ| APP
  APP -->|CDP, loopback| NAT --> WIN
  UPD -->|SHA-256 / Ed25519| GH
  UPD -->|slot phiên bản mới + khởi động lại sidecar| SC
```

- **Dịch vụ**: TypeScript trên Node.js 22.13+ (khởi chạy bằng runtime đi kèm Antigravity), chỉ lắng nghe trên `127.0.0.1`, mọi yêu cầu đều mang token của host; dữ liệu từ host được kiểm tra bằng các schema zod nới lỏng, thay đổi API được đánh dấu trên trang chẩn đoán.
- **Giao diện**: React 19, Vite, biểu đồ SVG thuần, design token, 18 ngôn ngữ (bước kiểm tra kiểu giữ cho khóa của mọi ngôn ngữ giống hệt nhau).
- **Chế độ nâng cao**: các thành phần được đặt vào thông qua cổng gỡ lỗi của chính Antigravity trong một isolated world; các selector cho giao diện Antigravity nằm trong `src/shared/host-anchors.ts`.
- **Slot phiên bản**: mỗi phiên bản nằm trong `sidecars/hub/app/<version>/` và trình nạp khởi động sẽ chạy phiên bản được ghi trong `active.json`; phiên bản mới ở giai đoạn thử thách cho đến khi tự xác nhận, nếu không thì phiên bản trước sẽ quay lại.
- **Bộ điều hợp nền tảng** (`src/platform/`): nhận diện hệ thống, đường dẫn, dung lượng trống và khởi động lại dịch vụ ZeroG ở cùng một chỗ.

Bố cục: `src/host` (bộ điều hợp host) · `src/core` (mức sử dụng, ngữ cảnh, hạn mức, dự án) · `src/agents` (trung tâm tác vụ) · `src/native` (chế độ nâng cao) · `src/update` (trình cập nhật) · `src/platform` (bộ điều hợp nền tảng) · `src/installer` (trình cài đặt) · `src/server` (dịch vụ HTTP và lưu trữ) · `src/cli` (dòng lệnh, MCP và MCP App) · `ui/src` (giao diện) · `tests` (vitest).

## Quyền riêng tư và bảo mật

- Chỉ chạy trên máy tính của bạn, **không telemetry**; không tải lên lịch sử trò chuyện, mã nguồn hay dữ liệu tài khoản.
- Mặc định chỉ bật một loại truy cập mạng: kiểm tra cập nhật (danh sách bản phát hành công khai và tệp phát hành trên GitHub; có thể tắt). Mọi thứ khác chỉ xảy ra khi bạn bật hoặc nhấp vào: `api.frankfurter.dev` khi bạn yêu cầu tỷ giá (chỉ gửi mã tiền tệ); khi bạn đã cấu hình nhà cung cấp mô hình và bật một tính năng AI, văn bản mà tính năng đó xử lý được gửi tới điểm cuối bạn đã nhập; kiểm tra kết nối proxy; subagent ngoài, khi Codex CLI / Claude Code CLI của chính bạn tự kết nối mạng; đọc nền, khi dịch vụ Antigravity trên máy tính (dự phòng bằng `agy`) đọc hạn mức của các tài khoản khác với tư cách ứng dụng khách của chính Antigravity; đồng bộ đăng nhập qua SSH, đọc từ xa và đồng bộ cài đặt, khi `ssh` của chính bạn kết nối tới máy chủ bạn chỉ định.
- Bản cập nhật chỉ đến từ GitHub Releases của kho này: xác minh SHA-256 và chữ ký Ed25519 (bản phát hành không có chữ ký hợp lệ sẽ không bao giờ được cài), từ chối hạ cấp, giải nén nghiêm ngặt (không path traversal, liên kết hay bom nén), cài vào thư mục phiên bản riêng, không bao giờ chạy script nào từ gói, tự động hoàn nguyên khi thất bại.
- Dịch vụ riêng của ZeroG chỉ lắng nghe trên `127.0.0.1` và yêu cầu token của host hoặc token cục bộ (xem bên dưới) cho mọi yêu cầu ở chế độ plugin; nhật ký được che thông tin nhạy cảm (token, khóa, địa chỉ e-mail); tệp được ghi nguyên tử với quyền 0600. Khóa API và thông tin xác thực proxy chỉ nằm trên máy tính này, không có trong nhật ký, tệp xuất, chẩn đoán hay đồng bộ đa thiết bị.
- Mặc định chỉ đọc đối với Antigravity; chỉ ghi khi bạn xác nhận thao tác (dừng agent, gắn sao / lưu trữ / tạo nhánh, chèn prompt, chế độ nâng cao, chuyển đổi tài khoản, quy tắc cho agent) và khi tự động chuyển mà bạn đã bật. ZeroG không bao giờ phê duyệt bất cứ điều gì thay bạn.
- Thông tin đăng nhập đã lưu cho chuyển đổi một chạm nằm trong kho thông tin xác thực của hệ thống (Windows Credential Manager, login Keychain của macOS, Secret Service của Linux); trên Linux không có keyring, chúng là các tệp chỉ bạn đọc được (`~/.zerog/vault`). Khi đọc nền, dịch vụ trên máy tính hoặc `agy` chạy trong một thư mục tạm chỉ chứa đăng nhập của tài khoản đó và thư mục bị xóa sau khi xong; ZeroG không giữ bí mật OAuth nào và không tự liên hệ Google.
- Dòng lệnh, máy chủ MCP, lối vào trên thanh bên trái và biểu tượng khay kết nối tới ZeroG trên `127.0.0.1` bằng token cục bộ trong `~/.zerog/endpoint.json`: chỉ bạn đọc được tệp này, nó được tạo mới mỗi lần khởi động và bị xóa khi thoát. Chương trình nào trên máy này đọc được tệp đó đều có thể gọi mọi tuyến API của ZeroG, kể cả chuyển tài khoản; chỉ máy chủ MCP là chỉ đọc.
- Đồng bộ đăng nhập lên máy chủ SSH và WSL2 chỉ đi qua đầu vào chuẩn, không bao giờ nằm trên dòng lệnh, ở cả máy này lẫn máy kia; SSH chỉ dùng khóa hoặc ssh-agent (không bao giờ hỏi mật khẩu; từ chối khóa máy chủ lạ). Mỗi thao tác đều cần xác nhận; nhật ký cục bộ `~/.zerog/ssh-sync.json` không bao giờ chứa thông tin đăng nhập.
- Cổng gỡ lỗi của chế độ nâng cao chỉ lắng nghe cục bộ và trang web không thể kết nối tới, nhưng các chương trình khác trên máy tính thì có thể; chỉ bật nếu bạn tin tưởng phần mềm trên máy tính của mình. Trên Windows, khi ngôn ngữ giao diện có bản dịch tích hợp, tính năng Dịch giao diện Antigravity (bật theo mặc định) sẽ tự thêm cổng này vào các lối tắt của Antigravity; nếu không muốn vậy, hãy tắt tính năng dịch trong Cài đặt → Giao diện gốc.

Báo cáo kiểm tra đầy đủ: [docs/security.en.md](docs/security.en.md). Báo cáo lỗ hổng: [SECURITY.md](SECURITY.md).

## Câu hỏi thường gặp

**ZeroG có phải là sản phẩm chính thức của Google không?**
Không. ZeroG là dự án mã nguồn mở độc lập, không liên kết với Google và không được Google bảo trợ.

**ZeroG có tải dữ liệu của tôi lên không?**
Không. Không telemetry, không máy chủ. Mặc định ZeroG chỉ kiểm tra cập nhật (có thể tắt); tỷ giá, trợ lý AI, kiểm tra proxy, đọc nền bằng Antigravity và đồng bộ qua SSH chỉ kết nối mạng khi bạn bật hoặc nhấp vào, và yêu cầu AI chỉ được gửi tới nhà cung cấp mô hình bạn đã cấu hình.

**ZeroG có sửa đổi Antigravity không?**
ZeroG không bao giờ thay đổi thư mục cài đặt của Antigravity, `config.json` hay các cuộc trò chuyện; thông tin đăng nhập chỉ đổi khi bạn chuyển tài khoản (hoặc đã bật tự động chuyển). Các thành phần trong cửa sổ chỉ được thêm vào trang ở chế độ nâng cao và biến mất khi bị tắt.

**Cập nhật có khởi động lại Antigravity không?**
Không. ZeroG chỉ yêu cầu Antigravity khởi động lại sidecar riêng của ZeroG; cửa sổ Antigravity và các agent đang chạy không bị ảnh hưởng.

**Làm sao nâng cấp từ 0.3.x?**
0.3.x không có trình cập nhật tích hợp: hãy cài một phiên bản hiện tại một lần bằng [gói cài đặt](#cách-1-tải-gói-cài-đặt-đơn-giản-nhất) hoặc [dòng lệnh](#cách-3-dòng-lệnh); các phiên bản sau sẽ được đề xuất ngay trong ứng dụng.

**ZeroG có chạy trên macOS và Linux không?**
ZeroG cài đặt và chạy được trên đó, trình cài đặt và trình cập nhật được kiểm thử trong CI, và chế độ nâng cao chỉ cần một chạm trên cả hai hệ thống; nhưng ZeroG chưa được dùng với Antigravity thật trên các hệ thống này, và chuyển đổi tài khoản một chạm ở đó vẫn đang thử nghiệm. Xem [tương thích](docs/COMPATIBILITY.md) — rất hoan nghênh các báo cáo.

**Vì sao chi phí được đánh dấu “Ước tính”?**
Antigravity không báo cáo chi phí. ZeroG tính chi phí từ bảng giá công bố của các nhà cung cấp và số token thực tế, đồng thời ghi rõ nguồn giá và cơ sở tính.

**Có sự cố — giờ phải làm gì?**
Xem [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md), sau đó mở một [issue](https://github.com/swttttt/ZeroG-AGY-Toolkit/issues) theo mẫu phù hợp và đính kèm tệp từ Cài đặt → Chẩn đoán → Xuất chẩn đoán.

## Lộ trình

Tiếp theo: chạy cùng Antigravity trên macOS, Linux và WSL2 (kể cả chuyển đổi tài khoản và chế độ nâng cao) rồi đánh dấu là đã kiểm chứng, theo kịp các phiên bản Antigravity mới, nhờ người bản ngữ rà soát bản dịch. Đang cân nhắc: quy tắc tự động hóa, báo cáo chẩn đoán mạng, báo cáo tuần cục bộ. Toàn bộ: [ROADMAP.md](ROADMAP.md).

## Đóng góp

Rất hoan nghênh mọi đóng góp! Vui lòng đọc [CONTRIBUTING.md](CONTRIBUTING.md) và [quy tắc ứng xử](CODE_OF_CONDUCT.md) trước.

```sh
pnpm install --frozen-lockfile
pnpm dev      # API 127.0.0.1:47810 + giao diện 127.0.0.1:47811 (kết nối chỉ đọc tới Antigravity của bạn)
pnpm check    # lint + kiểm tra kiểu + kiểm thử + build + smoke test
pnpm e2e      # kiểm thử cập nhật đầu cuối
```

## Giấy phép

[MIT](LICENSE) © Những người đóng góp cho ZeroG-AGY-Toolkit

## Lời cảm ơn

- [Google Antigravity](https://antigravity.google/) — thứ mà ZeroG nâng cấp. Google và Antigravity là nhãn hiệu của Google LLC; ZeroG không liên kết với Google.
- [agy-powertools](https://github.com/WhiteBr1ck/agy-powertools) — cấu trúc của README này và phần cài đặt được lấy cảm hứng từ dự án đó (không dùng mã, lệnh hay tài nguyên nào của nó).
- Các phụ thuộc mã nguồn mở: [React](https://react.dev/), [Vite](https://vite.dev/), [esbuild](https://esbuild.github.io/), [zod](https://zod.dev/), [Lucide](https://lucide.dev/), [Vitest](https://vitest.dev/), [TypeScript](https://www.typescriptlang.org/), [pnpm](https://pnpm.io/).
- Huy hiệu từ [Shields.io](https://shields.io/); quy tắc ứng xử được lấy cảm hứng từ [Contributor Covenant](https://www.contributor-covenant.org/).
