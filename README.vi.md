[简体中文](README.md) | [繁體中文](README.zh-TW.md) | [English](README.en.md) | [Français](README.fr.md) | [日本語](README.ja.md) | [한국어](README.ko.md) | [Deutsch](README.de.md) | [Español](README.es.md) | [Русский](README.ru.md) | **Tiếng Việt** | [Português (BR)](README.pt-BR.md) | [Türkçe](README.tr.md) | [ไทย](README.th.md)

<p align="center">
  <img src="assets/Logo.svg" width="88" alt="Logo ZeroG">
</p>

<p align="center">
  <img src="assets/README-Banner.png" alt="ZeroG-AGY-Toolkit — Zero Gravity. Maximum Productivity.">
</p>

<h1 align="center">ZeroG-AGY-Toolkit</h1>

<p align="center"><b>Zero Gravity. Maximum Productivity.</b></p>

<p align="center">
Bộ công cụ nâng cấp cao cấp cho Google Antigravity, ưu tiên xử lý cục bộ.<br>
Hạn mức, lượng token, ngữ cảnh, phiên, tác vụ của agent gốc, tài khoản và dự án gom trong một bảng — và nếu muốn, ngay bên trong cửa sổ của chính Antigravity.
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/github/license/swttttt/ZeroG-AGY-Toolkit?style=flat-square" alt="License"></a>
  <a href="https://github.com/swttttt/ZeroG-AGY-Toolkit/releases/latest"><img src="https://img.shields.io/github/v/release/swttttt/ZeroG-AGY-Toolkit?sort=semver&style=flat-square" alt="Latest release"></a>
  <a href="https://github.com/swttttt/ZeroG-AGY-Toolkit/stargazers"><img src="https://img.shields.io/github/stars/swttttt/ZeroG-AGY-Toolkit?style=flat-square" alt="Stars"></a>
  <a href="https://github.com/swttttt/ZeroG-AGY-Toolkit/network/members"><img src="https://img.shields.io/github/forks/swttttt/ZeroG-AGY-Toolkit?style=flat-square" alt="Forks"></a>
  <a href="https://github.com/swttttt/ZeroG-AGY-Toolkit/issues"><img src="https://img.shields.io/github/issues/swttttt/ZeroG-AGY-Toolkit?style=flat-square" alt="Issues"></a>
  <a href="https://github.com/swttttt/ZeroG-AGY-Toolkit/pulls"><img src="https://img.shields.io/github/issues-pr/swttttt/ZeroG-AGY-Toolkit?style=flat-square" alt="Pull requests"></a>
  <a href="https://github.com/swttttt/ZeroG-AGY-Toolkit/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/swttttt/ZeroG-AGY-Toolkit/ci.yml?branch=main&label=CI&style=flat-square" alt="CI"></a>
  <a href="docs/COMPATIBILITY.md"><img src="https://img.shields.io/badge/platforms-Windows%20%7C%20macOS%20%7C%20Linux%20%7C%20WSL2-6d70f5?style=flat-square" alt="Platforms"></a>
</p>

---

## Ảnh chụp màn hình

Mọi ảnh chụp màn hình đều là ZeroG thật với dữ liệu Antigravity thật; tài khoản, dự án, tiêu đề cuộc trò chuyện, đường dẫn và thông điệp commit đã được làm mờ.

![Trung tâm điều khiển](screenshots/en/dashboard.png)

| | |
|---|---|
| ![Mức sử dụng](screenshots/en/usage.png)<br>**Mức sử dụng**: token, bộ nhớ đệm, độ trễ và chi phí ước tính | ![Ngữ cảnh](screenshots/en/context.png)<br>**Ngữ cảnh**: cấu trúc cửa sổ, mức tăng và tình trạng |
| ![Hạn mức](screenshots/en/quota.png)<br>**Hạn mức**: phần còn lại, nhịp dùng, dự báo cạn | ![Phiên](screenshots/en/sessions.png)<br>**Phiên**: tìm kiếm, sắp xếp, tạo nhánh và xuất |
| ![Tác vụ](screenshots/en/tasks.png)<br>**Trung tâm tác vụ**: agent gốc, kế hoạch và lệnh gọi công cụ | ![Tài khoản](screenshots/en/accounts.png)<br>**Tài khoản**: gói, kiểm tra tình trạng, chuyển đổi một chạm |
| ![Dự án](screenshots/en/projects.png)<br>**Dự án**: cuộc trò chuyện, token, dòng thời gian commit Git | ![Prompt](screenshots/en/prompts.png)<br>**Prompt**: mẫu theo tình huống và lịch sử prompt |
| ![Giao diện](screenshots/en/appearance.png)<br>**Giao diện**: chủ đề, chuyển động, mật độ, ngôn ngữ | ![Giao diện gốc](screenshots/en/native-ui.png)<br>**Giao diện gốc**: các thành phần trong cửa sổ Antigravity |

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

### Bảng ZeroG (trong ngăn phụ của Antigravity)

| Trang | Nội dung hiển thị |
|---|---|
| Trung tâm điều khiển | Kết nối, tài khoản và gói, mô hình hiện tại, các phiên đang chạy, hạn mức còn lại và đếm ngược đến lúc đặt lại, token hôm nay và trong 7/30 ngày, tỷ lệ trúng bộ nhớ đệm, độ trễ token đầu tiên và tốc độ đầu ra, xu hướng sử dụng, bản đồ nhiệt hoạt động, cơ cấu mô hình; có thể sắp xếp lại và ẩn các thẻ |
| Mức sử dụng | Token đầu vào / đầu ra / suy luận / bộ nhớ đệm, từ theo giờ đến theo năm; lọc chéo theo mô hình, phiên, dự án và tài khoản; danh sách yêu cầu theo từng lệnh gọi (đánh dấu các lần thử lại, mất bộ nhớ đệm và nén ngữ cảnh); chi phí ước tính theo bảng giá chính thức tích hợp sẵn với 16 loại tiền tệ; xuất CSV / JSON; tùy chọn xem mức sử dụng trên nhiều thiết bị |
| Ngữ cảnh | Mức dùng cửa sổ, cấu trúc theo các danh mục của chính Antigravity, đường cong tăng trưởng, các tin nhắn nặng nhất, tình trạng, số lượt còn lại (kèm cơ sở tính) |
| Hạn mức | Mọi cửa sổ của mọi nhóm hạn mức kèm thời gian đến lúc đặt lại, lịch sử, dự báo cạn dựa trên nhịp dùng gần đây, cảnh báo hạn mức thấp |
| Phiên | Tìm kiếm chính thức của Antigravity cùng chỉ mục toàn văn cục bộ, bộ lọc, gắn sao / ghim / lưu trữ, thẻ và nhóm, tạo nhánh từ bất kỳ lượt nào, xuất Markdown / JSON, thao tác hàng loạt |
| Trung tâm tác vụ | Agent gốc và subagent đang chạy, đang chờ phê duyệt hoặc đang rảnh; dòng thời gian song song; kế hoạch do agent viết; dòng thời gian lệnh gọi công cụ và lý do thất bại; MCP và tác vụ nền; dừng qua API chính thức sau khi xác nhận |
| Tài khoản | Tài khoản hiện tại, các tài khoản đã thấy trước đây kèm số liệu hạn mức gần nhất, ghi chú và nhóm, kiểm tra tình trạng; **chuyển đổi tài khoản một chạm** (Windows; thử nghiệm trên macOS và Linux); đọc nền hạn mức của các tài khoản chưa đăng nhập qua CLI chính thức của Antigravity là `agy` (mặc định tắt); khi tài khoản đang đăng nhập sắp hết hạn mức, gợi ý hoặc tự động chuyển sang tài khoản đã lưu còn nhiều hạn mức nhất; proxy riêng cho từng tài khoản; đồng bộ đăng nhập lên máy chủ SSH |
| Nhiều instance | Nhiều cửa sổ Antigravity chạy song song, mỗi cửa sổ có thư mục dữ liệu riêng (`--user-data-dir`), tên, thư mục mở khi khởi động, proxy và tham số bổ sung; mọi instance dùng chung một đăng nhập Google, nên chúng tách dự án và cài đặt, không tách tài khoản |
| Dự án | Theo từng không gian làm việc: cuộc trò chuyện, token, chi phí ước tính, commit Git và số dòng, dòng thời gian hoạt động |
| Prompt | 10 mẫu tình huống tích hợp sẵn, mẫu của riêng bạn, `{{variables}}`, mẫu theo dự án, lịch sử prompt; được chèn vào ô nhập, không bao giờ tự gửi thay bạn |
| Trung tâm cập nhật | Kiểm tra phiên bản mới trên GitHub Releases, cập nhật một chạm, tiến trình, lịch sử cập nhật, hoàn nguyên |
| Cài đặt | 18 ngôn ngữ giao diện, chủ đề, chuyển động, mật độ, biểu tượng khay hệ thống / thanh menu, giao diện gốc, quy tắc cho agent, dòng lệnh và MCP, giá và tiền tệ, quyền riêng tư, cập nhật, chẩn đoán, nhập / xuất cài đặt và các bản sao |

`Ctrl/⌘ + K` mở bảng lệnh ở bất cứ đâu.

### Bên trong cửa sổ Antigravity (chế độ nâng cao)

Mỗi mục có công tắc riêng, tự tắt khi gặp lỗi và biến mất khi bị tắt:

- **Thanh nhập**: pin hạn mức và thẻ hạn mức, cảnh báo ngữ cảnh; **vầng sáng hạn mức** vẽ phần hạn mức còn lại dọc theo viền ô nhập.
- **Các mục trong ngăn tổng quan**: tác vụ hiện tại, kế hoạch và dấu vết từng bước, ngữ cảnh, mức sử dụng của subagent.
- **Thống kê cuộc trò chuyện**: nhánh Git và thay đổi, số lượt / token / chi phí / tốc độ của cuộc trò chuyện này, biểu đồ tốc độ.
- **Số liệu dưới mỗi phản hồi**: mô hình, token, lượt trúng bộ nhớ đệm, chi phí ước tính, phân tích bộ nhớ đệm của từng lệnh gọi.
- **Trạng thái chạy trên thanh bên** và **hiệu ứng khi chạy**: bộ hẹn giờ, tiến độ kế hoạch, chờ phê duyệt, hiệu ứng sao chổi và quả cầu hạt (ba mức cường độ, năm bảng màu).
- **Bảng lệnh trong cửa sổ** (`Ctrl/⌘ + Shift + K`), hạn mức trong menu mô hình, thao tác nhanh và mức sử dụng hôm nay trên thanh tiêu đề, số chưa đọc trên tiêu đề cửa sổ.
- **Xuất cuộc trò chuyện** (Markdown / JSON, có thể kèm lệnh gọi công cụ và phần suy nghĩ nếu muốn), **menu ngữ cảnh cho tệp**, **lưu nội dung dán dài thành tệp**, chọn phông chữ cục bộ, phím tắt tùy chỉnh, **dịch giao diện của Antigravity** (12 ngôn ngữ) kèm từ điển tùy chỉnh.

### Quy tắc cho agent (mặc định tắt)

Hai thói quen làm việc cho các agent của Antigravity: “Báo cáo tiến độ” và “Tìm kiếm và đọc hiệu quả”. Đúng như tài liệu của Antigravity mô tả, chúng được ghi vào `rules/` trong thư mục plugin riêng của ZeroG và bị xóa khi tắt; các yêu cầu và phê duyệt của Antigravity không bị động đến.

### Dòng lệnh và MCP

Khi ZeroG đang chạy, lệnh `zerog` trong terminal hiển thị trạng thái, hạn mức, tài khoản, mức sử dụng và các tác vụ đang chạy (`status`, `quota`, `accounts`, `usage`, `tasks`, lệnh nào cũng có `--json`), còn `zerog switch <tài khoản> --yes` chuyển tài khoản; máy chủ MCP chỉ đọc `zerog-mcp` cung cấp cùng dữ liệu cho các agent lập trình khác và không thể thay đổi gì. Các trình khởi chạy nằm trong `~/.zerog/bin` (do ZeroG đã cài ghi ra khi Antigravity khởi động nó); Cài đặt → Agent → Dòng lệnh và MCP hiển thị đường dẫn của chúng và một cấu hình MCP để sao chép. ZeroG không bao giờ sửa cấu hình MCP của Antigravity hay bất kỳ chương trình nào khác.

## Vì sao chọn ZeroG

- **Chỉ dành cho Antigravity**: không có agent hay nền tảng mô hình nào khác; mọi số liệu đều lấy từ API và tệp cục bộ của chính Antigravity.
- **Dữ liệu đáng tin cậy**: mỗi con số đều cho biết nguồn gốc — **Chính thức** (do máy chủ ngôn ngữ trả về), **Nhật ký** (phân tích từ nhật ký cục bộ), **Ước tính** (kèm cơ sở tính và khoảng giá trị). Không bịa ra token, hạn mức, chi phí hay tiến độ.
- **Ưu tiên cục bộ, không telemetry**: lịch sử trò chuyện, mã nguồn và dữ liệu tài khoản không rời khỏi máy tính của bạn.
- **Không bao giờ làm hỏng ứng dụng chủ**: các thành phần trong cửa sổ tự tắt khi gặp lỗi; thư mục cài đặt của Antigravity, `config.json` và các cuộc trò chuyện không bao giờ bị sửa đổi, còn thông tin đăng nhập chỉ đổi khi chuyển tài khoản (do bạn, hoặc do tính năng tự động chuyển mà bạn đã bật).
- **Cập nhật tự động an toàn**: chỉ từ GitHub Releases chính thức, xác minh SHA-256 và chữ ký Ed25519 (bản phát hành không có chữ ký hợp lệ sẽ không bao giờ được cài), cài bên cạnh phiên bản đang chạy, tự động hoàn nguyên khi thất bại, không bao giờ đóng Antigravity hay agent đang chạy.
- **Nhẹ**: dịch vụ nền dùng khoảng 0,1 % của một lõi khi rảnh và 60–90 MB bộ nhớ; các thành phần trong cửa sổ hiển thị trong khoảng 1,6 ms ([số liệu đo](docs/performance.md)).
- **18 ngôn ngữ**: 简体中文, 繁體中文, English, 日本語, 한국어, Español, Français, Deutsch, Português (Brasil), Русский, Italiano, Tiếng Việt, Türkçe, Polski, Čeština, العربية (bố cục từ phải sang trái), Bahasa Indonesia, ไทย — trong bảng điều khiển và trong các thành phần của ZeroG trong cửa sổ Antigravity, mặc định theo ngôn ngữ hệ thống. Giao diện của chính Antigravity (chế độ nâng cao) có sẵn bản dịch sang 12 ngôn ngữ: 简体中文, 繁體中文, 日本語, 한국어, Español, Français, Deutsch, Português (Brasil), Русский, Tiếng Việt, Türkçe, ไทย; văn bản giao diện mới của mọi phiên bản Antigravity đều được thêm vào cả 12.

## Cài đặt và gỡ cài đặt

Ngoài hai cách bên dưới, còn có các gói cài đặt: `…-windows-setup.exe` cho Windows, `.dmg` cho macOS, `.deb` cho Debian / Ubuntu (`sudo apt install`, sau đó mỗi người dùng tự chạy `zerog-agy-install`), một Homebrew cask, và `Install ZeroG.cmd` / `Install ZeroG.command` để nhấp đúp trong tệp zip. Tất cả đều chạy cùng một trình cài đặt; cách dùng và những gì hệ thống hỏi khi mở lần đầu: [docs/INSTALL.md](docs/INSTALL.md#packages).

### Yêu cầu

> - **Antigravity** 2.38 trở lên, đã khởi động ít nhất một lần (đã kiểm chứng với 2.38.0).
> - **Windows** 10 / 11 (x64); **macOS** 11+ (Apple Silicon, Intel); **Linux**: Ubuntu 22.04 / 24.04 LTS được kiểm thử trong CI, các bản phân phối khác ở mức thử nghiệm; **WSL2**: thử nghiệm, ZeroG được cài ở phía mà Antigravity đang chạy.
> - **Node.js**: không cần cho gói phát hành — nếu không có Node.js 22.13+, trình cài đặt dùng runtime đi kèm Antigravity (chỉ đọc, không bao giờ bị thay đổi). Build từ mã nguồn cần Node.js 22.13+ và pnpm.
> - **Không** cần `npm install` (gói phát hành), **không** cần quyền administrator / root.
> - **Mạng**: chỉ để tải xuống; bản thân ZeroG chạy ngoại tuyến, còn việc kiểm tra cập nhật kết nối tới `api.github.com` (có thể tắt).
> - Trên Linux, cần `unzip` (hoặc bất kỳ công cụ nén nào) để giải nén.
>
> Mức độ kiểm thử của từng hệ thống: [Tương thích](#tương-thích).

### Cách 1: để agent cài đặt giúp bạn (khuyên dùng)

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

### Cách 2: dòng lệnh

**Windows (PowerShell)** — tải bản phát hành ổn định mới nhất, xác minh SHA-256, giải nén và cài đặt:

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

**macOS**:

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

**Linux**:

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

**WSL2** — ZeroG phải được cài ở phía mà Antigravity đang chạy. Kiểm tra trước, rồi chọn:

```sh
./install.sh --doctor                 # trong thư mục đã giải nén: kiểm tra WSL và Antigravity ở cả hai phía
./install.sh --target windows         # Antigravity chạy trên Windows (kể cả khi dự án của bạn nằm trong WSL)
./install.sh --target linux           # Antigravity chạy bên trong bản phân phối WSL này (WSLg)
```

Nếu không có `--target`, khi Antigravity chỉ có trên Windows, trình cài đặt sẽ giải thích rồi dừng lại thay vì cài vào hệ thống tệp Linux; khi Antigravity có ở cả hai phía, nó sẽ yêu cầu bạn chọn.

**Sau lần cài đặt đầu tiên, hãy bật plugin trong Antigravity** (ZeroG không bao giờ tự thay đổi cài đặt của Antigravity thay bạn): Antigravity → **Customizations** (hoặc mở `customization://zerog`) → bật plugin **ZeroG-AGY-Toolkit** và sidecar của nó → mở ZeroG từ ngăn phụ.

**Cài đè lên phiên bản hiện có** chính là cập nhật: cài đặt và bản ghi của ZeroG được giữ lại (trong `~/.gemini/antigravity/sidecar_data/zerog`), các cuộc trò chuyện của Antigravity và các plugin khác không bị động đến, và phiên bản bị thay thế được sao lưu vào `~/.zerog/backups`. Khi Antigravity đang chạy, phiên bản mới được cài bên cạnh phiên bản cũ và chỉ dịch vụ riêng của ZeroG khởi động lại — không cần khởi động lại Antigravity. Kiểm tra bản cài đặt bằng `-Doctor` / `--doctor`; khôi phục bản sao lưu mới nhất bằng `-Restore` / `--restore`. Chi tiết: [docs/INSTALL.md](docs/INSTALL.md).

### Cập nhật và gỡ cài đặt

**Cập nhật** (từ 0.4.0): khoảng 90 giây sau khi khởi động và sau đó cứ mỗi giờ, ZeroG kiểm tra GitHub Releases chính thức. Khi có phiên bản mới, góc dưới bên phải của bảng hiện “Có phiên bản mới” cùng các nút **Cập nhật ngay**, **Nhắc lại sau** và **Xem nhật ký thay đổi**; bạn cũng có thể kiểm tra thủ công qua thanh bên → Cập nhật (Trung tâm cập nhật) hoặc Cài đặt → Cập nhật. Trong cửa sổ Antigravity, phiên bản mới còn hiện thành một nút trên thanh tiêu đề, kèm một thẻ tự mở một lần: **Cập nhật ngay** cài đặt và tự khởi động lại dịch vụ ZeroG mà không cần bấm lần nữa, **Để sau** ẩn nó trong một ngày. Một lần cập nhật sẽ tải xuống → xác minh SHA-256 và chữ ký Ed25519 → sao lưu → cài bên cạnh phiên bản đang chạy → chỉ khởi động lại dịch vụ ZeroG. Nếu phiên bản mới không tải được, bị lỗi khi khởi động hoặc không vượt qua các bước kiểm tra của chính nó, phiên bản trước sẽ tự động quay lại. Khi phiên bản mới đã khởi động, phiên bản cũ bị xóa và chỉ giữ lại một bản sao lưu đầy đủ trong `~/.zerog/backups`; để quay lại thủ công, hãy cài lại bản sao lưu đó:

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

Gỡ cài đặt sẽ chuyển thư mục plugin vào `~/.zerog/backups` (khôi phục bằng `--restore`), khôi phục các lối tắt Antigravity mà ZeroG đã thay đổi (Windows), xóa trình khởi chạy do ZeroG tạo (macOS) và xóa thông tin đăng nhập đã lưu cho tính năng chuyển đổi một chạm (`zerog-agy:*` trong Windows Credential Manager; các mục của dịch vụ `zerog-agy` trong Keychain của macOS hoặc keyring của Linux; `~/.zerog/vault` khi không có keyring), đồng thời đóng biểu tượng khay và xóa các trình khởi chạy dòng lệnh trong `~/.zerog/bin`. Nó **không bao giờ động đến** các cuộc trò chuyện của Antigravity, `config.json`, thông tin đăng nhập của chính Antigravity hay các plugin khác. Chi tiết: [docs/UNINSTALL.md](docs/UNINSTALL.md).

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

**Đã kiểm chứng** = nhóm bảo trì dùng với Antigravity thật; **CI** = trình cài đặt, cập nhật trong ứng dụng (đầu cuối) và dịch vụ ZeroG được kiểm thử trên hệ thống đó trong GitHub Actions ở mỗi lần thay đổi; **Thử nghiệm** = đã triển khai, chưa kiểm thử. Chuyển đổi tài khoản một chạm đã được kiểm chứng trên Windows và đang thử nghiệm trên macOS và Linux (mới kiểm thử với môi trường giả lập, chưa dùng với Antigravity thật); chế độ nâng cao đã được triển khai nhưng chưa kiểm thử trên macOS, còn trên Linux phải tự khởi động Antigravity kèm cờ. Bảng đầy đủ theo tính năng và hệ thống: [docs/COMPATIBILITY.md](docs/COMPATIBILITY.md).

## Cấu hình

Mọi thứ nằm trên trang **Cài đặt** của ZeroG: tìm kiếm được trên mọi mục; khi nhập sẽ liệt kê những gì sẽ thay đổi; một bản sao được giữ lại trước khi ghi đè bất cứ thứ gì (10 bản gần nhất).

| Cài đặt | Mặc định | |
|---|---|---|
| Giao diện | Theo hệ thống | Chủ đề, chuyển động, mật độ, ngôn ngữ giao diện (mặc định theo ngôn ngữ hiển thị của hệ thống; tiếng Anh khi ZeroG không có) |
| Dịch giao diện Antigravity | Bật | Sang ngôn ngữ giao diện của ZeroG (tích hợp 12 ngôn ngữ); giống các thành phần trong cửa sổ, cần khởi động Antigravity với cổng gỡ lỗi; trên Windows cần khởi động lại một lần sau khi cài đặt |
| Giao diện gốc (chế độ nâng cao) | Tắt | Cần khởi động Antigravity với `--remote-debugging-port=0`: khởi động lại một chạm, tham số của lối tắt (Windows), trình khởi chạy “Antigravity (ZeroG)” (macOS), hoặc thủ công; mỗi thành phần trong cửa sổ có công tắc riêng |
| Quy tắc cho agent | Tắt | Báo cáo tiến độ, tìm kiếm và đọc hiệu quả |
| Ước tính chi phí | Bảng giá chính thức tích hợp sẵn | Cơ sở giá, bảng giá của riêng bạn, 16 loại tiền tệ và tỷ giá (tự nhập, hoặc tỷ giá tham chiếu của ECB khi bạn yêu cầu) |
| Quyền riêng tư và dữ liệu | Cục bộ | Chỉ mục tìm kiếm cục bộ, mức sử dụng trên nhiều thiết bị (tắt), thông báo hệ thống |
| Cập nhật | Tự động, Ổn định, 1 giờ | Kênh (Ổn định / Beta), khoảng thời gian kiểm tra, hỏi trước khi tải xuống, cài đặt sau khi tải xuống (tắt), hoàn nguyên khi thất bại (bật), lịch sử cập nhật |
| Chẩn đoán | — | Kiểm tra kết nối, tương thích, hiệu năng, xuất chẩn đoán (không có cuộc trò chuyện, prompt, địa chỉ e-mail hay thông tin xác thực) |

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
    NAT["Thành phần trong cửa sổ<br>(chế độ nâng cao)"]
    UPD["Trình cập nhật"]
  end
  GH["GitHub Releases"]
  SC -->|khởi chạy| BOOT -->|active.json| APP
  APP -->|truy vấn chỉ đọc| LS
  APP --> UI
  APP -->|CDP, loopback| NAT --> WIN
  UPD -->|SHA-256 / Ed25519| GH
  UPD -->|slot phiên bản mới + khởi động lại sidecar| SC
```

- **Dịch vụ**: TypeScript trên Node.js 22.13+ (khởi chạy bằng runtime đi kèm Antigravity), chỉ lắng nghe trên `127.0.0.1`, mọi yêu cầu đều mang token của host; dữ liệu từ host được kiểm tra bằng các schema zod nới lỏng, thay đổi API được đánh dấu trên trang chẩn đoán.
- **Giao diện**: React 19, Vite, biểu đồ SVG thuần, design token, 18 ngôn ngữ (bước kiểm tra kiểu giữ cho khóa của mọi ngôn ngữ giống hệt nhau).
- **Chế độ nâng cao**: các thành phần được đặt vào thông qua cổng gỡ lỗi của chính Antigravity trong một isolated world; các selector cho giao diện Antigravity nằm trong `src/shared/host-anchors.ts`.
- **Slot phiên bản**: mỗi phiên bản nằm trong `sidecars/hub/app/<version>/` và trình nạp khởi động sẽ chạy phiên bản được ghi trong `active.json`; phiên bản mới ở giai đoạn thử thách cho đến khi tự xác nhận, nếu không thì phiên bản trước sẽ quay lại.
- **Bộ điều hợp nền tảng** (`src/platform/`): nhận diện hệ thống, đường dẫn, dung lượng trống và khởi động lại dịch vụ ZeroG ở cùng một chỗ.

Bố cục: `src/host` (bộ điều hợp host) · `src/core` (mức sử dụng, ngữ cảnh, hạn mức, dự án) · `src/agents` (trung tâm tác vụ) · `src/native` (chế độ nâng cao) · `src/update` (trình cập nhật) · `src/platform` (bộ điều hợp nền tảng) · `src/installer` (trình cài đặt) · `src/server` (dịch vụ HTTP và lưu trữ) · `ui/src` (giao diện) · `tests` (vitest).

## Quyền riêng tư và bảo mật

- Chỉ chạy trên máy tính của bạn, **không telemetry**; không tải lên lịch sử trò chuyện, mã nguồn hay dữ liệu tài khoản.
- Bản thân ZeroG chỉ có hai loại truy cập mạng: kiểm tra cập nhật (danh sách bản phát hành công khai và tệp phát hành trên GitHub; có thể tắt), và `api.frankfurter.dev` khi bạn yêu cầu tỷ giá (chỉ gửi mã tiền tệ). Có thêm hai loại do chương trình khác thực hiện, chỉ khi bạn bật: khi bật đọc nền, CLI chính thức của Antigravity là `agy` đọc hạn mức của các tài khoản khác từ Google với tư cách ứng dụng khách của chính Antigravity; khi bạn đồng bộ đăng nhập lên máy chủ SSH, `ssh` của chính bạn kết nối tới máy chủ bạn chỉ định.
- Bản cập nhật chỉ đến từ GitHub Releases của kho này: xác minh SHA-256 và chữ ký Ed25519 (bản phát hành không có chữ ký hợp lệ sẽ không bao giờ được cài), từ chối hạ cấp, giải nén nghiêm ngặt (không path traversal, liên kết hay bom nén), cài vào thư mục phiên bản riêng, không bao giờ chạy script nào từ gói, tự động hoàn nguyên khi thất bại.
- Dịch vụ riêng của ZeroG chỉ lắng nghe trên `127.0.0.1` và yêu cầu token của host hoặc token cục bộ (xem bên dưới) cho mọi yêu cầu ở chế độ plugin; nhật ký được che thông tin nhạy cảm (token, khóa, địa chỉ e-mail); tệp được ghi nguyên tử với quyền 0600.
- Mặc định chỉ đọc đối với Antigravity; chỉ ghi khi bạn xác nhận thao tác (dừng agent, gắn sao / lưu trữ / tạo nhánh, chèn prompt, chế độ nâng cao, chuyển đổi tài khoản, quy tắc cho agent) và khi tự động chuyển mà bạn đã bật. ZeroG không bao giờ phê duyệt bất cứ điều gì thay bạn.
- Thông tin đăng nhập đã lưu cho chuyển đổi một chạm nằm trong kho thông tin xác thực của hệ thống (Windows Credential Manager, login Keychain của macOS, Secret Service của Linux); trên Linux không có keyring, chúng là các tệp chỉ bạn đọc được (`~/.zerog/vault`). Khi đọc nền, `agy` chạy trong một thư mục tạm chỉ chứa đăng nhập của tài khoản đó và thư mục bị xóa sau khi xong; ZeroG không giữ bí mật OAuth nào và không tự liên hệ Google.
- Dòng lệnh, máy chủ MCP và biểu tượng khay kết nối tới ZeroG trên `127.0.0.1` bằng token cục bộ trong `~/.zerog/endpoint.json`: chỉ bạn đọc được tệp này, nó được tạo mới mỗi lần khởi động và bị xóa khi thoát. Chương trình nào trên máy này đọc được tệp đó đều có thể gọi mọi tuyến API của ZeroG, kể cả chuyển tài khoản; chỉ máy chủ MCP là chỉ đọc.
- Đồng bộ đăng nhập lên máy chủ SSH dùng `ssh` của chính bạn, chỉ với khóa hoặc ssh-agent (không bao giờ hỏi mật khẩu; từ chối khóa máy chủ lạ); thông tin đăng nhập chỉ đi qua đầu vào chuẩn của ssh, không bao giờ nằm trên dòng lệnh, ở cả máy này lẫn máy kia. Mỗi thao tác đều cần xác nhận; nhật ký cục bộ `~/.zerog/ssh-sync.json` không bao giờ chứa thông tin đăng nhập.
- Cổng gỡ lỗi của chế độ nâng cao chỉ lắng nghe cục bộ và trang web không thể kết nối tới, nhưng các chương trình khác trên máy tính thì có thể; chỉ bật nếu bạn tin tưởng phần mềm trên máy tính của mình.

Báo cáo kiểm tra đầy đủ: [docs/security.md](docs/security.md). Báo cáo lỗ hổng: [SECURITY.md](SECURITY.md).

## Câu hỏi thường gặp

**ZeroG có phải là sản phẩm chính thức của Google không?**
Không. ZeroG là dự án mã nguồn mở độc lập, không liên kết với Google và không được Google bảo trợ.

**ZeroG có tải dữ liệu của tôi lên không?**
Không. Không telemetry, không máy chủ. Các yêu cầu mạng của chính ZeroG là kiểm tra cập nhật (có thể tắt) và tỷ giá khi bạn yêu cầu; khi bật đọc nền, `agy` liên hệ Google với tư cách ứng dụng khách của chính Antigravity, và đồng bộ đăng nhập chỉ kết nối tới máy chủ SSH bạn chỉ định.

**ZeroG có sửa đổi Antigravity không?**
ZeroG không bao giờ thay đổi thư mục cài đặt của Antigravity, `config.json` hay các cuộc trò chuyện; thông tin đăng nhập chỉ đổi khi bạn chuyển tài khoản (hoặc đã bật tự động chuyển). Các thành phần trong cửa sổ chỉ được thêm vào trang ở chế độ nâng cao và biến mất khi bị tắt.

**Cập nhật có khởi động lại Antigravity không?**
Không. ZeroG chỉ yêu cầu Antigravity khởi động lại sidecar riêng của ZeroG; cửa sổ Antigravity và các agent đang chạy không bị ảnh hưởng.

**Làm sao nâng cấp từ 0.3.x?**
0.3.x không có trình cập nhật tích hợp: hãy cài 0.4.0 một lần bằng [dòng lệnh](#cách-2-dòng-lệnh); các phiên bản sau sẽ được đề xuất ngay trong ứng dụng.

**ZeroG có chạy trên macOS và Linux không?**
ZeroG cài đặt và chạy được trên đó, trình cài đặt và trình cập nhật được kiểm thử trong CI, nhưng chưa được dùng với Antigravity thật trên các hệ thống này; chuyển đổi tài khoản một chạm ở đó vẫn đang thử nghiệm. Xem [tương thích](docs/COMPATIBILITY.md) — rất hoan nghênh các báo cáo.

**Vì sao chi phí được đánh dấu “Ước tính”?**
Antigravity không báo cáo chi phí. ZeroG tính chi phí từ bảng giá công bố của các nhà cung cấp và số token thực tế, đồng thời ghi rõ nguồn giá và cơ sở tính.

**Có sự cố — giờ phải làm gì?**
Xem [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md), sau đó mở một [issue](https://github.com/swttttt/ZeroG-AGY-Toolkit/issues) theo mẫu phù hợp và đính kèm tệp từ Cài đặt → Chẩn đoán → Xuất chẩn đoán.

## Lộ trình

Tiếp theo: chạy cùng Antigravity trên macOS và Linux (kể cả chuyển đổi tài khoản một chạm) rồi đánh dấu là đã kiểm chứng, theo kịp các phiên bản Antigravity mới. Đang cân nhắc: trung tâm mạng, quy tắc tự động hóa, thêm preset giao diện. Toàn bộ: [ROADMAP.md](ROADMAP.md).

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
