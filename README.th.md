[简体中文](README.md) | [繁體中文](README.zh-TW.md) | [English](README.en.md) | [Français](README.fr.md) | [日本語](README.ja.md) | [한국어](README.ko.md) | [Deutsch](README.de.md) | [Español](README.es.md) | [Русский](README.ru.md) | [Tiếng Việt](README.vi.md) | [Português (BR)](README.pt-BR.md) | [Türkçe](README.tr.md) | **ไทย**

<p align="center">
  <img src="assets/Logo.svg" width="88" alt="โลโก้ ZeroG">
</p>

<p align="center">
  <img src="assets/README-Banner.png" alt="ZeroG-AGY-Toolkit — Zero Gravity. Maximum Productivity.">
</p>

<h1 align="center">ZeroG-AGY-Toolkit</h1>

<p align="center"><b>Zero Gravity. Maximum Productivity.</b></p>

<p align="center">
ชุดเครื่องมือเสริมระดับพรีเมียมสำหรับ Google Antigravity ที่เน้นทำงานบนเครื่องของคุณเป็นหลัก<br>
โควตา การใช้โทเค็น บริบท เซสชัน งานของเอเจนต์ในตัว บัญชี และโปรเจกต์ รวมไว้ในแผงเดียว — และหากต้องการ ก็แสดงได้ภายในหน้าต่างของ Antigravity เองเลย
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

## ภาพหน้าจอ

ภาพหน้าจอทุกภาพมาจาก ZeroG ตัวจริงพร้อมข้อมูลจริงของ Antigravity โดยเบลอบัญชี โปรเจกต์ ชื่อบทสนทนา พาธ และข้อความคอมมิตไว้แล้ว

![Control Center](screenshots/en/dashboard.png)

| | |
|---|---|
| ![Usage](screenshots/en/usage.png)<br>**Usage** (การใช้งาน): โทเค็น แคช ความหน่วง และค่าใช้จ่ายโดยประมาณ | ![Context](screenshots/en/context.png)<br>**Context** (บริบท): โครงสร้างของหน้าต่างบริบท การเติบโต และสถานะ |
| ![Quota](screenshots/en/quota.png)<br>**Quota** (โควตา): ส่วนที่เหลือ อัตราการใช้ การคาดการณ์ว่าจะหมดเมื่อใด | ![Sessions](screenshots/en/sessions.png)<br>**Sessions** (เซสชัน): ค้นหา จัดระเบียบ แตกแขนง และส่งออก |
| ![Tasks](screenshots/en/tasks.png)<br>**Task Center** (ศูนย์งาน): เอเจนต์ในตัว แผนงาน และการเรียกใช้เครื่องมือ | ![Accounts](screenshots/en/accounts.png)<br>**Accounts** (บัญชี): แพ็กเกจ การตรวจสุขภาพ สลับบัญชีในคลิกเดียว |
| ![Projects](screenshots/en/projects.png)<br>**Projects** (โปรเจกต์): บทสนทนา โทเค็น ไทม์ไลน์คอมมิต Git | ![Prompts](screenshots/en/prompts.png)<br>**Prompts** (พรอมต์): เทมเพลตตามสถานการณ์และประวัติพรอมต์ |
| ![Appearance](screenshots/en/appearance.png)<br>**Appearance** (รูปลักษณ์): ธีม ภาพเคลื่อนไหว ความหนาแน่น ภาษา | ![Native UI](screenshots/en/native-ui.png)<br>**Native UI** (UI ในหน้าต่าง Antigravity): คอมโพเนนต์ในหน้าต่างของ Antigravity |

## เอฟเฟกต์ Zero-G

ความสวยเป็นแค่ผลพลอยได้ แสงทุกเส้นคอยจับตาเอเจนต์แทนคุณ ไม่ต้องสลับกลับไปอ่าน log แค่เหลือบดูช่องป้อนข้อความกับแถบด้านข้าง ก็รู้ว่าตอนนี้มันทำอะไรอยู่และกำลังรอคุณหรือเปล่า

![ขณะเอเจนต์ทำงาน ดาวหางวิ่งรอบช่องป้อนข้อความและแถวของบทสนทนาในแถบด้านข้าง ลูกแก้วใต้ช่องป้อนเปลี่ยนรูปตามแต่ละขั้น และทุกอย่างเปลี่ยนเป็นสีอำพันเมื่อรอการอนุมัติ](assets/showcase/en/running.gif)

- **แสงดาวหาง**: ขณะเอเจนต์ทำงาน ดาวหางจะวิ่งไปตามขอบช่องป้อนข้อความ และแถวของบทสนทนาในแถบด้านข้างก็สว่างตามไปด้วย พร้อมเวลาที่ทำงานไปแล้วและความคืบหน้าของแผน แสงอยู่บนขอบและนอกขอบเล็กน้อยเท่านั้น ไม่บังข้อความที่คุณกำลังพิมพ์
- **สีอำพันแปลว่าถึงตาคุณ**: เมื่อเอเจนต์หยุดที่ขั้นที่ต้องให้คุณอนุมัติ แสงและตัวจับเวลาจะเปลี่ยนเป็นสีอำพัน และขอบจะ “หายใจ” ช้า ๆ แม้มีหลายบทสนทนาทำงานพร้อมกัน ก็เห็นได้ทันทีว่าอันไหนกำลังรอคุณ
- **Phase orb**: อนุภาค 9 จุดใต้ช่องป้อนข้อความ ที่เปลี่ยนรูปตามชนิดของขั้นที่เอเจนต์กำลังทำ ข้าง ๆ แสดงไฟล์ที่กำลังอ่านหรือคำสั่งที่กำลังรัน

<p align="center">
  <img src="assets/showcase/en/phase-orb.gif" width="600" alt="รูปทั้งเก้าแบบของ phase orb: คิด, อ่าน, ค้นหา, แก้ไข, รันคำสั่ง, เปิดเว็บ, เรียก MCP, อัปเดตแผน, รอคุณ">
</p>
<p align="center"><sub>รูปทั้งเก้าแบบขยาย 6 เท่า ลูกเล็กใต้แต่ละช่องคือขนาดจริงใต้ช่องป้อนข้อความ (16 px)</sub></p>

| ![ห้าชุดสี](assets/showcase/en/palettes.gif) | ![Quota halo](assets/showcase/en/quota-halo.gif) |
|---|---|
| **ห้าชุดสี สามระดับความเข้ม**: Orbit, Dawn, Lagoon, Ink หรือสีหลักของธีม Antigravity (Theme accent) ความเข้ม Light, Standard หรือ Bold ปรับความเร็วได้ 50–200% | **Quota halo**: เส้นบาง ๆ รอบช่องป้อนข้อความคือโควตาที่เหลือของโมเดลที่เลือก (ขณะเอเจนต์ทำงานจะหลีกทางให้ดาวหาง) เส้นจะหดจากกึ่งกลางขอบบนลงไปทั้งสองข้าง เปลี่ยนเป็นโทนอุ่นเมื่อเหลือไม่ถึงครึ่ง และเป็นสีแดงเมื่อใกล้หมด แสดงเป็นสองวงก็ได้ วงในคือช่วงโควตาที่สั้นกว่า วงนอกคือช่วงที่ยาวกว่า |

เอฟเฟกต์เหล่านี้เป็นส่วนหนึ่งของ enhanced mode เมื่อเปิด enhanced mode จะเปิดทั้งหมด และปิดทีละอย่างได้ที่ Settings → Native UI ถ้าระบบตั้งค่าลดการเคลื่อนไหวไว้ ดาวหางจะหยุดนิ่งและขอบจะเหลือแค่สีคงที่ ระหว่างที่หน้าต่าง Antigravity ถูกย่อ แอนิเมชันจะหยุดชั่วคราว

<sub>GIF ทั้งหมดบันทึกจากโค้ดในหน้าต่างของ ZeroG เองที่เรนเดอร์แบบเรียลไทม์ ส่วนหน้าต่าง Antigravity รอบ ๆ เป็นแบบจำลองอย่างง่าย ชื่อบทสนทนา ไฟล์ และคำสั่งเป็นเพียงตัวอย่าง</sub>

## ฟีเจอร์

### แผง ZeroG (ในแผงเสริมของ Antigravity)

| หน้า | สิ่งที่แสดง |
|---|---|
| Control Center (ศูนย์ควบคุม) | การเชื่อมต่อ, บัญชีและแพ็กเกจ, โมเดลปัจจุบัน, เซสชันที่กำลังทำงาน, โควตาคงเหลือและเวลานับถอยหลังถึงการรีเซ็ต, โทเค็นวันนี้และในช่วง 7/30 วัน, อัตรา cache hit, ความหน่วงของโทเค็นแรกและความเร็วเอาต์พุต, แนวโน้มการใช้งาน, ฮีตแมปกิจกรรม, สัดส่วนโมเดล; จัดเรียงใหม่และซ่อนการ์ดได้ |
| Usage (การใช้งาน) | โทเค็นอินพุต / เอาต์พุต / การให้เหตุผล / แคช ตั้งแต่รายชั่วโมงถึงรายปี; กรองไขว้ตามโมเดล เซสชัน โปรเจกต์ และบัญชี; รายการคำขอแยกตามการเรียกแต่ละครั้ง (ทำเครื่องหมายการลองใหม่ แคชหลุด และการบีบอัดบริบท); ค่าใช้จ่ายโดยประมาณจากราคาทางการที่มีมาในตัว ใน 16 สกุลเงิน; ส่งออก CSV / JSON; ดูการใช้งานข้ามอุปกรณ์ได้ (ไม่บังคับ) |
| Context (บริบท) | การใช้หน้าต่างบริบท, โครงสร้างตามหมวดหมู่ของ Antigravity เอง, เส้นกราฟการเติบโต, ข้อความที่ใช้พื้นที่มากที่สุด, สถานะ, จำนวนเทิร์นที่เหลือ (พร้อมเกณฑ์ที่ใช้คำนวณ) |
| Quota (โควตา) | ทุกหน้าต่างเวลาของทุกกลุ่มโควตาพร้อมเวลาจนถึงการรีเซ็ต, ประวัติ, การคาดการณ์ว่าจะหมดเมื่อใดจากอัตราการใช้ล่าสุด, การแจ้งเตือนเมื่อโควตาเหลือน้อย |
| Sessions (เซสชัน) | การค้นหาทางการของ Antigravity ร่วมกับดัชนีข้อความเต็มในเครื่อง, ตัวกรอง, ติดดาว / ปักหมุด / เก็บถาวร, แท็กและกลุ่ม, แตกแขนงจากเทิร์นใดก็ได้, ส่งออก Markdown / JSON, ดำเนินการทีละหลายรายการ |
| Task Center (ศูนย์งาน) | เอเจนต์และซับเอเจนต์ในตัวที่กำลังทำงาน รออนุมัติ หรือว่างอยู่; ไทม์ไลน์แบบขนาน; แผนที่เอเจนต์เขียนไว้; ไทม์ไลน์การเรียกใช้เครื่องมือและสาเหตุที่ล้มเหลว; MCP และงานเบื้องหลัง; หยุดผ่าน API ทางการหลังจากยืนยัน |
| Accounts (บัญชี) | บัญชีปัจจุบัน, บัญชีที่เคยพบพร้อมค่าโควตาที่อ่านได้ล่าสุด, บันทึกและกลุ่ม, การตรวจสุขภาพ, **สลับบัญชีในคลิกเดียว** (Windows) |
| Projects (โปรเจกต์) | แยกตามเวิร์กสเปซ: บทสนทนา, โทเค็น, ค่าใช้จ่ายโดยประมาณ, คอมมิต Git และจำนวนบรรทัด, ไทม์ไลน์กิจกรรม |
| Prompts (พรอมต์) | เทมเพลตตามสถานการณ์ในตัว 10 แบบ, เทมเพลตของคุณเอง, `{{variables}}`, เทมเพลตเฉพาะโปรเจกต์, ประวัติพรอมต์; แทรกลงในช่องป้อนข้อความ และไม่ส่งแทนคุณเด็ดขาด |
| Update center (ศูนย์อัปเดต) | ตรวจหาเวอร์ชันใหม่จาก GitHub Releases, อัปเดตในคลิกเดียว, ความคืบหน้า, ประวัติการอัปเดต, การย้อนกลับเวอร์ชัน |
| Settings (การตั้งค่า) | ภาษาอินเทอร์เฟซ 13 ภาษา, ธีม, ภาพเคลื่อนไหว, ความหนาแน่น, Native UI, กฎของเอเจนต์, ราคาและสกุลเงิน, ความเป็นส่วนตัว, การอัปเดต, การวินิจฉัย, นำเข้า / ส่งออกการตั้งค่าและสำเนาสำรอง |

`Ctrl/⌘ + K` เปิดชุดคำสั่ง (command palette) ได้จากทุกที่

### ภายในหน้าต่าง Antigravity (enhanced mode)

ทุกรายการมีสวิตช์ของตัวเอง ปิดตัวเองเมื่อเกิดข้อผิดพลาด และหายไปเมื่อปิดสวิตช์:

- **แถบป้อนข้อความ**: แบตเตอรี่โควตาและการ์ดโควตา, คำเตือนเรื่องบริบท; **quota halo** (วงแสงโควตา) แสดงโควตาที่เหลือไปตามขอบของช่องป้อนข้อความ
- **ส่วนเพิ่มในแผงภาพรวม (overview panel)**: งานปัจจุบัน, แผนและบันทึกทีละขั้นตอน, บริบท, การใช้งานของซับเอเจนต์
- **สถิติบทสนทนา**: Git branch และการเปลี่ยนแปลง, จำนวนเทิร์น / โทเค็น / ค่าใช้จ่าย / ความเร็วของบทสนทนานี้, กราฟความเร็ว
- **ตัวเลขใต้ทุกคำตอบ**: โมเดล, โทเค็น, cache hit, ค่าใช้จ่ายโดยประมาณ, รายละเอียดแคชของการเรียกแต่ละครั้ง
- **สถานะการทำงานในแถบด้านข้าง** และ **แอนิเมชันระหว่างทำงาน**: ตัวจับเวลา, ความคืบหน้าของแผน, การรออนุมัติ, เอฟเฟกต์ดาวหางและลูกแก้วอนุภาค (ความแรงสามระดับ, ชุดสีห้าแบบ)
- **ชุดคำสั่งในหน้าต่าง** (`Ctrl/⌘ + Shift + K`), โควตาในเมนูโมเดล, ปุ่มคำสั่งด่วนและการใช้งานวันนี้บนแถบชื่อเรื่อง, จำนวนที่ยังไม่อ่านในชื่อหน้าต่าง
- **ส่งออกบทสนทนา** (Markdown / JSON โดยเลือกรวมการเรียกใช้เครื่องมือและกระบวนการคิดได้), **เมนูคลิกขวาของไฟล์**, **บันทึกข้อความยาวที่วางเป็นไฟล์**, ตัวเลือกฟอนต์ในเครื่อง, ปุ่มลัดแบบกำหนดเอง, การแปลอินเทอร์เฟซพร้อมพจนานุกรมแบบกำหนดเอง

### กฎสำหรับเอเจนต์ (ปิดไว้โดยค่าเริ่มต้น)

นิสัยการทำงานสองข้อสำหรับเอเจนต์ของ Antigravity ได้แก่ "Progress updates" (รายงานความคืบหน้า) และ "Efficient search and reading" (ค้นหาและอ่านอย่างมีประสิทธิภาพ) โดยจะเขียนลงใน `rules/` ในโฟลเดอร์ปลั๊กอินของ ZeroG เองตามที่เอกสารของ Antigravity อธิบายไว้ และจะลบออกเมื่อปิดสวิตช์ ส่วนคำขอและการอนุมัติของ Antigravity จะไม่ถูกแตะต้อง

## ทำไมต้อง ZeroG

- **สำหรับ Antigravity เท่านั้น**: ไม่รองรับเอเจนต์หรือแพลตฟอร์มโมเดลอื่น ตัวเลขทุกตัวมาจาก API และไฟล์ในเครื่องของ Antigravity เอง
- **ข้อมูลที่เชื่อถือได้**: ตัวเลขทุกตัวบอกที่มา — **Official** (ทางการ: ได้จาก language server โดยตรง), **Log** (บันทึก: แยกวิเคราะห์จากไฟล์ log ในเครื่อง), **Estimate** (ประมาณการ: พร้อมเกณฑ์และช่วงค่า) ไม่มีการกุตัวเลขโทเค็น โควตา ค่าใช้จ่าย หรือความคืบหน้าขึ้นมาเอง
- **เน้นทำงานในเครื่อง ไม่มี telemetry**: ประวัติแชต ซอร์สโค้ด และข้อมูลบัญชีไม่ออกจากคอมพิวเตอร์ของคุณ
- **ไม่ทำให้โปรแกรมหลักพัง**: คอมโพเนนต์ในหน้าต่างจะปิดตัวเองเมื่อเกิดข้อผิดพลาด และไม่มีการแก้ไขโฟลเดอร์ติดตั้งของ Antigravity, `config.json`, บทสนทนา หรือการลงชื่อเข้าใช้เด็ดขาด
- **อัปเดตอัตโนมัติอย่างปลอดภัย**: มาจาก GitHub Releases ทางการเท่านั้น, ตรวจสอบ SHA-256 (และลายเซ็น Ed25519 เมื่อรีลีสมีการลงนาม), ติดตั้งไว้ข้างเวอร์ชันที่กำลังทำงาน, ย้อนกลับอัตโนมัติเมื่อล้มเหลว, ไม่ปิด Antigravity หรือเอเจนต์ที่กำลังทำงานเด็ดขาด
- **เบา**: เซอร์วิสเบื้องหลังใช้ประมาณ 0.1 % ของหนึ่งคอร์ขณะว่าง และใช้หน่วยความจำ 60–90 MB; คอมโพเนนต์ในหน้าต่างเรนเดอร์เสร็จในราว 1.6 ms ([ผลการวัด](docs/performance.md))
- **13 ภาษา**: 简体中文, 繁體中文, English, 日本語, 한국어, Español, Français, Deutsch, Português (Brasil), Русский, Italiano, Tiếng Việt, Türkçe.

## การติดตั้งและถอนการติดตั้ง

### ข้อกำหนดของระบบ

> - **Antigravity** 2.38 ขึ้นไป และต้องเคยเปิดใช้งานอย่างน้อยหนึ่งครั้ง (ตรวจยืนยันแล้วกับ 2.38.0)
> - **Windows** 10 / 11 (x64); **macOS** 11+ (Apple Silicon, Intel); **Linux**: Ubuntu 22.04 / 24.04 LTS ทดสอบใน CI แล้ว ส่วนดิสทริบิวชันอื่นยังเป็นแบบทดลอง; **WSL2**: แบบทดลอง โดยติดตั้ง ZeroG ไว้ฝั่งเดียวกับที่ Antigravity ทำงาน
> - **Node.js**: ไม่จำเป็นสำหรับแพ็กเกจรีลีส — หากไม่มี Node.js 22.13+ ตัวติดตั้งจะใช้รันไทม์ที่มาพร้อมกับ Antigravity (อ่านอย่างเดียว ไม่มีการเปลี่ยนแปลง) การบิลด์จากซอร์สโค้ดต้องใช้ Node.js 22.13+ และ pnpm
> - **ไม่ต้อง** `npm install` (แพ็กเกจรีลีส) และ **ไม่ต้อง** ใช้สิทธิ์ผู้ดูแลระบบ / root
> - **เครือข่าย**: ใช้เพื่อดาวน์โหลดเท่านั้น ตัว ZeroG ทำงานแบบออฟไลน์ ส่วนการตรวจหาอัปเดตจะติดต่อ `api.github.com` (ปิดได้)
> - บน Linux ต้องมี `unzip` (หรือเครื่องมือจัดการไฟล์บีบอัดใดก็ได้) เพื่อแตกไฟล์
>
> ระดับการทดสอบของแต่ละระบบ: [ความเข้ากันได้](#ความเข้ากันได้)

### วิธีที่ 1 ให้เอเจนต์ติดตั้งให้ (แนะนำ)

ส่งข้อความนี้ให้เอเจนต์ของ Antigravity (หรือเอเจนต์เขียนโค้ดในเครื่องตัวใดก็ได้ที่คุณใช้):

```text
ติดตั้ง (หรืออัปเดต) ZeroG-AGY-Toolkit ซึ่งเป็นปลั๊กอินของ Google Antigravity บนคอมพิวเตอร์เครื่องนี้
ทำตาม https://github.com/swttttt/ZeroG-AGY-Toolkit/blob/main/docs/INSTALL_AGENT.md อย่างเคร่งครัด:
1. อ่าน README ของ ZeroG และคู่มือนั้นก่อน
2. ตรวจสอบระบบปฏิบัติการ ตรวจว่าเป็น WSL หรือไม่ และโฟลเดอร์โปรไฟล์ของ Antigravity มีอยู่หรือไม่
3. ตรวจสอบ dependency (Node.js เป็นตัวเลือก ส่วน Linux ต้องมี unzip) ห้ามติดตั้งอะไรเอง
4. ดาวน์โหลดรีลีสเสถียรล่าสุดจาก github.com/swttttt/ZeroG-AGY-Toolkit/releases เท่านั้น
5. ตรวจสอบ SHA-256 ของไฟล์ zip กับ SHA256SUMS.txt หากไม่ตรงกันให้หยุดและแจ้งฉัน
6. รันตัวติดตั้งที่มากับแพ็กเกจด้วย --doctor (-Doctor บน Windows) ก่อน แล้วจึงติดตั้ง
7. เก็บการตั้งค่า ZeroG บันทึกบัญชี ประวัติบทสนทนา และปลั๊กอินอื่น ๆ ของฉันไว้
8. ห้ามแก้ไขไฟล์โปรแกรมหรือการตั้งค่าของ Antigravity ห้ามปิดหรือรีสตาร์ต Antigravity หรือเอเจนต์ที่กำลังทำงาน
9. ห้ามส่งไฟล์ที่ดาวน์โหลดผ่าน pipe เข้า shell โดยตรงเด็ดขาด ห้ามใช้สิทธิ์ผู้ดูแลระบบเด็ดขาด
10. หลังติดตั้งให้รัน doctor อีกครั้งเพื่อตรวจสอบเวอร์ชันและยืนยันว่าปลั๊กอินโหลดได้
11. รายงานเวอร์ชันที่ติดตั้ง เวอร์ชันที่ถูกแทนที่ ตำแหน่งของข้อมูลสำรอง และสิ่งที่ฉันยังต้องทำ (เปิดใช้ปลั๊กอินใน Customizations หรือรีสตาร์ต sidecar ของ ZeroG)
```

กฎทั้งหมดสำหรับเอเจนต์และคำสั่งของแต่ละขั้นตอน: [docs/INSTALL_AGENT.md](docs/INSTALL_AGENT.md)

### วิธีที่ 2 บรรทัดคำสั่ง

**Windows (PowerShell)** — ดาวน์โหลดรีลีสเสถียรล่าสุด ตรวจสอบ SHA-256 แตกไฟล์ และติดตั้ง:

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

`-ExecutionPolicy Bypass` มีผลกับโปรเซส PowerShell นั้นเท่านั้น ไม่มีการเปลี่ยนการตั้งค่าระบบใด ๆ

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

**WSL2** — ต้องติดตั้ง ZeroG ไว้ฝั่งที่ Antigravity ทำงาน ตรวจสอบก่อน แล้วจึงเลือก:

```sh
./install.sh --doctor                 # ในโฟลเดอร์ที่แตกไฟล์แล้ว: ตรวจสอบ WSL และ Antigravity ทั้งสองฝั่ง
./install.sh --target windows         # Antigravity ทำงานบน Windows (รวมถึงกรณีที่โปรเจกต์ของคุณอยู่ใน WSL)
./install.sh --target linux           # Antigravity ทำงานภายในดิสทริบิวชัน WSL นี้ (WSLg)
```

หากไม่ระบุ `--target` และ Antigravity มีอยู่บน Windows เท่านั้น ตัวติดตั้งจะอธิบายสถานการณ์แล้วหยุด แทนที่จะติดตั้งลงในระบบไฟล์ Linux และหาก Antigravity มีอยู่ทั้งสองฝั่ง ตัวติดตั้งจะให้คุณเลือก

**หลังติดตั้งครั้งแรก ให้เปิดใช้งานใน Antigravity** (ZeroG ไม่เปลี่ยนการตั้งค่าของ Antigravity แทนคุณ): Antigravity → **Customizations** (หรือเปิด `customization://zerog`) → เปิดปลั๊กอิน **ZeroG-AGY-Toolkit** และ sidecar ของปลั๊กอิน → เปิด ZeroG จากแผงเสริม

**การติดตั้งทับเวอร์ชันเดิม** คือการอัปเดต: การตั้งค่าและบันทึกของ ZeroG จะยังอยู่ (ใน `~/.gemini/antigravity/sidecar_data/zerog`) บทสนทนาและปลั๊กอินอื่นของ Antigravity จะไม่ถูกแตะต้อง และเวอร์ชันที่ถูกแทนที่จะถูกสำรองไว้ที่ `~/.zerog/backups` ระหว่างที่ Antigravity ทำงานอยู่ เวอร์ชันใหม่จะถูกติดตั้งไว้ข้างเวอร์ชันเดิม และมีเพียงเซอร์วิสของ ZeroG เองที่รีสตาร์ต — ไม่ต้องรีสตาร์ต Antigravity ตรวจสอบการติดตั้งด้วย `-Doctor` / `--doctor` และนำข้อมูลสำรองล่าสุดกลับมาด้วย `-Restore` / `--restore` รายละเอียด: [docs/INSTALL.md](docs/INSTALL.md)

### การอัปเดตและถอนการติดตั้ง

**การอัปเดต** (ตั้งแต่ 0.4.0): ประมาณ 90 วินาทีหลังเริ่มทำงาน และทุก 1 ชั่วโมงหลังจากนั้น ZeroG จะตรวจสอบ GitHub Releases ทางการ เมื่อมีเวอร์ชันใหม่ มุมขวาล่างของแผงจะแสดง "New version available" (มีเวอร์ชันใหม่) พร้อม **Update now** (อัปเดตเลย), **Remind me later** (เตือนภายหลัง) และ **View changelog** (ดูบันทึกการเปลี่ยนแปลง) คุณยังตรวจสอบเองได้ที่แถบด้านข้าง → Update center (ศูนย์อัปเดต) หรือ Settings → Updates ในหน้าต่าง Antigravity เวอร์ชันใหม่จะแสดงเป็นปุ่มบนแถบชื่อเรื่องด้วย พร้อมการ์ดที่เปิดขึ้นเองหนึ่งครั้ง: **อัปเดตเลย** จะติดตั้งและรีสตาร์ตเซอร์วิสของ ZeroG ให้โดยไม่ต้องคลิกซ้ำ ส่วน **ภายหลัง** จะซ่อนไว้หนึ่งวัน การอัปเดตจะดาวน์โหลด → ตรวจสอบ SHA-256 (และลายเซ็น) → สำรองข้อมูล → ติดตั้งไว้ข้างเวอร์ชันที่กำลังทำงาน → รีสตาร์ตเฉพาะเซอร์วิสของ ZeroG หากเวอร์ชันใหม่โหลดไม่ได้ ล่มตอนเริ่มทำงาน หรือไม่ผ่านการตรวจสอบของตัวเอง เวอร์ชันก่อนหน้าจะกลับมาโดยอัตโนมัติ เมื่อเวอร์ชันใหม่เริ่มทำงานแล้ว เวอร์ชันเก่าจะถูกลบ และเก็บข้อมูลสำรองฉบับเต็มไว้เพียงชุดเดียวใน `~/.zerog/backups` หากต้องการย้อนกลับเอง ให้ติดตั้งข้อมูลสำรองนั้นใหม่:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1 -Restore
```

```sh
./install.sh --restore
```

0.3.x ไม่มีตัวอัปเดตในตัว: ให้ติดตั้ง 0.4.0 หนึ่งครั้งตามวิธีข้างต้น วิธีการทำงานของการอัปเดต การตั้งค่าทุกรายการ และสิ่งที่เกิดขึ้นเมื่อล้มเหลว: [docs/UPDATE.md](docs/UPDATE.md)

**การถอนการติดตั้ง** (รันในโฟลเดอร์รีลีสที่แตกไฟล์แล้ว):

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\uninstall.ps1               # Windows: เก็บการตั้งค่าและบันทึกของ ZeroG ไว้
powershell -NoProfile -ExecutionPolicy Bypass -File .\uninstall.ps1 -RemoveData   # Windows: ลบข้อมูลเหล่านั้นด้วย
```

```sh
./uninstall.sh                     # macOS / Linux: เก็บการตั้งค่าและบันทึกของ ZeroG ไว้
./uninstall.sh --remove-data       # macOS / Linux: ลบข้อมูลเหล่านั้นด้วย
./uninstall.sh --target windows    # WSL2: ลบสำเนาที่ติดตั้งไว้ฝั่ง Windows
```

การถอนการติดตั้งจะย้ายโฟลเดอร์ปลั๊กอินไปที่ `~/.zerog/backups` (นำกลับมาได้ด้วย `--restore`) คืนค่าช็อตคัตของ Antigravity ที่ ZeroG เปลี่ยนไว้ (Windows) ลบตัวเปิดโปรแกรม (launcher) ที่ ZeroG สร้างไว้ (macOS) และลบข้อมูลลงชื่อเข้าใช้ที่บันทึกไว้สำหรับการสลับบัญชีในคลิกเดียว (`zerog-agy:*` ใน Windows Credential Manager) โดย**ไม่แตะต้องเลย**กับบทสนทนาของ Antigravity, `config.json`, การลงชื่อเข้าใช้ของ Antigravity เอง หรือปลั๊กอินอื่น รายละเอียด: [docs/UNINSTALL.md](docs/UNINSTALL.md)

## ความเข้ากันได้

| ระบบ | สถานะ | หมายเหตุ |
|---|---|---|
| Windows 11 x64 | **ยืนยันแล้ว** | ผู้ดูแลโปรเจกต์ใช้งานทุกวันกับ Antigravity 2.38.0; ทดสอบใน CI แล้ว |
| Windows 10 x64 | **CI** | runner Windows Server 2022 |
| macOS 11+ Apple Silicon | **CI** | ทดสอบตัวติดตั้ง ตัวอัปเดต และเซอร์วิสใน CI แล้ว แต่ยังไม่เคยรันกับ Antigravity บน Mac |
| macOS 11+ Intel | ทดลอง | CI ไม่มี runner สำหรับ Intel |
| Ubuntu 22.04 / 24.04 x64 | **CI** | ยังไม่เคยรันกับ Antigravity สำหรับ Linux |
| Linux อื่น ๆ, ARM | ทดลอง | |
| WSL2 | ทดลอง | พัฒนาการตรวจจับสถานการณ์และ `--target` แล้ว แต่ยังไม่ได้ทดสอบบนเครื่อง WSL2 |

**ยืนยันแล้ว** = ผู้ดูแลโปรเจกต์ใช้งานกับ Antigravity จริง; **CI** = ตัวติดตั้ง การอัปเดตในแอป (ตั้งแต่ต้นจนจบ) และเซอร์วิสของ ZeroG ได้รับการทดสอบบนระบบนั้นใน GitHub Actions ทุกครั้งที่มีการเปลี่ยนแปลง; **ทดลอง** = พัฒนาแล้วแต่ยังไม่ได้ทดสอบ ขณะนี้การสลับบัญชีในคลิกเดียวรองรับเฉพาะ Windows ส่วน enhanced mode พัฒนาแล้วแต่ยังไม่ได้ทดสอบบน macOS และบน Linux ต้องเปิด Antigravity พร้อมแฟล็กเอง ตารางฟีเจอร์แยกตามระบบฉบับเต็ม: [docs/COMPATIBILITY.md](docs/COMPATIBILITY.md)

## การกำหนดค่า

ทุกอย่างอยู่ในหน้า **Settings** (การตั้งค่า) ของ ZeroG: ค้นหาได้ข้ามทุกหมวด การนำเข้าจะแสดงรายการสิ่งที่จะเปลี่ยน และจะเก็บสำเนาไว้ก่อนเขียนทับทุกครั้ง (10 ชุดล่าสุด)

| การตั้งค่า | ค่าเริ่มต้น | |
|---|---|---|
| Appearance (รูปลักษณ์) | ตามระบบ | ธีม ภาพเคลื่อนไหว ความหนาแน่น ภาษาอินเทอร์เฟซ |
| Native UI (enhanced mode) | ปิด | ต้องเปิด Antigravity ด้วย `--remote-debugging-port=0`: รีสตาร์ตในคลิกเดียว, พารามิเตอร์ของช็อตคัต (Windows), ตัวเปิดโปรแกรม "Antigravity (ZeroG)" (macOS) หรือทำเอง; มีสวิตช์แยกสำหรับคอมโพเนนต์ในหน้าต่างแต่ละตัว |
| Agent rules (กฎของเอเจนต์) | ปิด | Progress updates (รายงานความคืบหน้า), Efficient search and reading (ค้นหาและอ่านอย่างมีประสิทธิภาพ) |
| Cost estimates (ประมาณการค่าใช้จ่าย) | ราคาทางการที่มีมาในตัว | เกณฑ์ราคา, ตารางราคาของคุณเอง, 16 สกุลเงินและอัตราแลกเปลี่ยน (พิมพ์เอง หรือใช้อัตราอ้างอิงของ ECB เมื่อคุณขอ) |
| Privacy & data (ความเป็นส่วนตัวและข้อมูล) | ในเครื่อง | ดัชนีค้นหาในเครื่อง, การใช้งานข้ามอุปกรณ์ (ปิด), การแจ้งเตือนของระบบ |
| Updates (การอัปเดต) | อัตโนมัติ, Stable, 1 ชั่วโมง | ช่องทาง (Stable / Beta), ระยะห่างการตรวจ, ถามก่อนดาวน์โหลด, ติดตั้งหลังดาวน์โหลด (ปิด), ย้อนกลับเมื่อล้มเหลว (เปิด), ประวัติการอัปเดต |
| Diagnostics (การวินิจฉัย) | — | ตรวจการเชื่อมต่อ, ความเข้ากันได้, ประสิทธิภาพ, ส่งออกข้อมูลวินิจฉัย (ไม่รวมบทสนทนา พรอมต์ ที่อยู่อีเมล หรือข้อมูลรับรอง) |

ตำแหน่งที่เก็บข้อมูล: ปลั๊กอินอยู่ที่ `~/.gemini/config/plugins/zerog`; การตั้งค่าและบันทึกของ ZeroG อยู่ที่ `~/.gemini/antigravity/sidecar_data/zerog`; ข้อมูลสำรอง ไฟล์อัปเดตที่ดาวน์โหลด และสถานะของ enhanced mode อยู่ที่ `~/.zerog`

## สถาปัตยกรรม

```mermaid
flowchart LR
  subgraph AG["Google Antigravity"]
    LS["Language server<br>(Connect RPC)"]
    WIN["หน้าต่าง Antigravity"]
    SC["โฮสต์ sidecar"]
  end
  subgraph Z["ปลั๊กอิน ZeroG (zerog)"]
    BOOT["ตัวโหลดบูต<br>sidecars/hub/main.mjs"]
    APP["เวอร์ชันที่ใช้งานอยู่<br>app/{version}/server.mjs"]
    UI["แผง ZeroG<br>React 19"]
    NAT["คอมโพเนนต์ในหน้าต่าง<br>(enhanced mode)"]
    UPD["ตัวอัปเดต"]
  end
  GH["GitHub Releases"]
  SC -->|เริ่มทำงาน| BOOT -->|active.json| APP
  APP -->|คิวรีแบบอ่านอย่างเดียว| LS
  APP --> UI
  APP -->|CDP, loopback| NAT --> WIN
  UPD -->|SHA-256 / Ed25519| GH
  UPD -->|สล็อตเวอร์ชันใหม่ + รีสตาร์ต sidecar| SC
```

- **เซอร์วิส**: TypeScript บน Node.js 22.13+ (เริ่มด้วยรันไทม์ที่มากับ Antigravity) รับฟังเฉพาะ `127.0.0.1` และทุกคำขอต้องแนบโทเค็นของโฮสต์; ข้อมูลจากโฮสต์ตรวจสอบด้วยสคีมา zod แบบผ่อนปรน และจะแจ้งการเปลี่ยนแปลงของ API ไว้บนหน้า Diagnostics
- **อินเทอร์เฟซ**: React 19, Vite, กราฟ SVG ล้วน, design token, 13 ภาษา (การตรวจสอบชนิดข้อมูลบังคับให้คีย์ของทุกภาษาตรงกันเสมอ)
- **Enhanced mode**: วางคอมโพเนนต์ผ่านพอร์ตดีบักของ Antigravity เองใน isolated world; selector สำหรับอินเทอร์เฟซของ Antigravity อยู่ใน `src/shared/host-anchors.ts`
- **สล็อตเวอร์ชัน**: แต่ละเวอร์ชันอยู่ใน `sidecars/hub/app/<version>/` และตัวโหลดบูตจะเริ่มเวอร์ชันที่ระบุใน `active.json`; เวอร์ชันใหม่จะอยู่ในช่วงทดลองใช้จนกว่าจะยืนยันตัวเองได้ มิฉะนั้นเวอร์ชันก่อนหน้าจะกลับมา
- **ตัวปรับแพลตฟอร์ม** (`src/platform/`): การตรวจจับระบบ พาธ พื้นที่ว่าง และการรีสตาร์ตเซอร์วิสของ ZeroG รวมไว้ในที่เดียว

โครงสร้างโค้ด: `src/host` (ตัวปรับโฮสต์) · `src/core` (การใช้งาน บริบท โควตา โปรเจกต์) · `src/agents` (Task Center) · `src/native` (enhanced mode) · `src/update` (ตัวอัปเดต) · `src/platform` (ตัวปรับแพลตฟอร์ม) · `src/installer` (ตัวติดตั้ง) · `src/server` (เซอร์วิส HTTP และที่เก็บข้อมูล) · `ui/src` (อินเทอร์เฟซ) · `tests` (vitest)

## ความเป็นส่วนตัวและความปลอดภัย

- ทำงานบนคอมพิวเตอร์ของคุณเท่านั้น **ไม่มี telemetry** ไม่มีการอัปโหลดประวัติแชต ซอร์สโค้ด หรือข้อมูลบัญชี
- มีการเข้าถึงเครือข่ายเพียงสองแบบ: การตรวจหาอัปเดต (รายการรีลีสสาธารณะและไฟล์รีลีสของ GitHub; ปิดได้) และ `api.frankfurter.dev` เมื่อคุณขออัตราแลกเปลี่ยน (ส่งเฉพาะรหัสสกุลเงิน)
- อัปเดตมาจาก GitHub Releases ของรีโพนี้เท่านั้น: ตรวจสอบ SHA-256 (และลายเซ็น Ed25519 เมื่อรีลีสมีการลงนาม), ปฏิเสธการดาวน์เกรด, แตกไฟล์อย่างเข้มงวด (ไม่ยอมให้มี path traversal, ลิงก์ หรือ compression bomb), ติดตั้งลงโฟลเดอร์ของเวอร์ชันนั้นโดยเฉพาะ, ไม่รันสคริปต์ใด ๆ จากแพ็กเกจ, ย้อนกลับอัตโนมัติเมื่อล้มเหลว
- เซอร์วิสของ ZeroG เองรับฟังเฉพาะ `127.0.0.1` และในโหมดปลั๊กอินต้องมีโทเค็นของโฮสต์ในทุกคำขอ; log จะถูกปกปิดข้อมูลสำคัญ (โทเค็น คีย์ ที่อยู่อีเมล); ไฟล์ถูกเขียนแบบ atomic ด้วยสิทธิ์ 0600
- โดยค่าเริ่มต้นจะอ่านจาก Antigravity อย่างเดียว และเขียนเฉพาะเมื่อคุณยืนยันการกระทำ (หยุดเอเจนต์, ติดดาว / เก็บถาวร / แตกแขนง, แทรกพรอมต์, enhanced mode, สลับบัญชี, กฎของเอเจนต์) ZeroG ไม่อนุมัติสิ่งใดแทนคุณเด็ดขาด
- พอร์ตดีบักของ enhanced mode รับฟังเฉพาะในเครื่อง และหน้าเว็บเชื่อมต่อไม่ได้ แต่โปรแกรมอื่นบนคอมพิวเตอร์เชื่อมต่อได้ ให้เปิดใช้เฉพาะเมื่อคุณไว้ใจซอฟต์แวร์บนคอมพิวเตอร์ของคุณ

ผลการตรวจสอบฉบับเต็ม: [docs/security.md](docs/security.md) การรายงานช่องโหว่: [SECURITY.md](SECURITY.md)

## คำถามที่พบบ่อย

**ZeroG เป็นผลิตภัณฑ์ทางการของ Google หรือไม่?**
ไม่ใช่ ZeroG เป็นโปรเจกต์โอเพนซอร์สอิสระ ไม่มีส่วนเกี่ยวข้องและไม่ได้รับการรับรองจาก Google

**ZeroG อัปโหลดข้อมูลของฉันหรือไม่?**
ไม่ ไม่มี telemetry ไม่มีเซิร์ฟเวอร์ คำขอเครือข่ายมีเพียงการตรวจหาอัปเดต (ปิดได้) และอัตราแลกเปลี่ยนเมื่อคุณขอเท่านั้น

**ZeroG แก้ไข Antigravity หรือไม่?**
ไม่เคยเปลี่ยนโฟลเดอร์ติดตั้งของ Antigravity, `config.json`, บทสนทนา หรือการลงชื่อเข้าใช้ คอมโพเนนต์ในหน้าต่างจะถูกเพิ่มลงในหน้าเฉพาะใน enhanced mode และจะหายไปเมื่อปิดสวิตช์

**การอัปเดตจะรีสตาร์ต Antigravity หรือไม่?**
ไม่ ZeroG ขอให้ Antigravity รีสตาร์ตเฉพาะ sidecar ของ ZeroG เอง หน้าต่าง Antigravity และเอเจนต์ที่กำลังทำงานจะไม่ได้รับผลกระทบ

**อัปเกรดจาก 0.3.x อย่างไร?**
0.3.x ไม่มีตัวอัปเดตในตัว: ให้ติดตั้ง 0.4.0 หนึ่งครั้งด้วย [บรรทัดคำสั่ง](#วิธีที่-2-บรรทัดคำสั่ง) จากนั้นเวอร์ชันต่อ ๆ ไปจะแจ้งให้อัปเดตในแอป

**ใช้งานบน macOS และ Linux ได้หรือไม่?**
ติดตั้งและทำงานได้ และตัวติดตั้งกับตัวอัปเดตผ่านการทดสอบใน CI แล้ว แต่ยังไม่เคยใช้กับ Antigravity จริงบนระบบเหล่านั้น ดู [ความเข้ากันได้](docs/COMPATIBILITY.md) — ยินดีรับรายงานผล

**ทำไมค่าใช้จ่ายจึงมีป้าย "Estimate"?**
Antigravity ไม่รายงานค่าใช้จ่าย ZeroG คำนวณจากราคาที่ผู้ให้บริการเผยแพร่และจำนวนโทเค็นจริง พร้อมระบุแหล่งที่มาของราคาและเกณฑ์ที่ใช้

**เกิดปัญหาขึ้น — ควรทำอย่างไร?**
ดู [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) จากนั้นเปิด [issue](https://github.com/swttttt/ZeroG-AGY-Toolkit/issues) โดยใช้เทมเพลตที่ตรงกัน และแนบไฟล์จาก Settings → Diagnostics → Export diagnostics

## แผนงาน

ถัดไป: รันกับ Antigravity บน macOS และ Linux แล้วเปลี่ยนสถานะเป็นยืนยันแล้ว, ลงนามรีลีสเป็นค่าเริ่มต้น, สลับบัญชีในคลิกเดียวบน macOS, รองรับ Antigravity เวอร์ชันใหม่ ๆ อย่างต่อเนื่อง อยู่ระหว่างพิจารณา: ศูนย์เครือข่าย, กฎอัตโนมัติ, พรีเซ็ตรูปลักษณ์เพิ่มเติม ทั้งหมด: [ROADMAP.md](ROADMAP.md)

## การมีส่วนร่วม

ยินดีต้อนรับทุกการมีส่วนร่วม! โปรดอ่าน [CONTRIBUTING.md](CONTRIBUTING.md) และ [จรรยาบรรณ](CODE_OF_CONDUCT.md) ก่อน

```sh
pnpm install --frozen-lockfile
pnpm dev      # API 127.0.0.1:47810 + อินเทอร์เฟซ 127.0.0.1:47811 (เชื่อมต่อกับ Antigravity ของคุณแบบอ่านอย่างเดียว)
pnpm check    # lint + ตรวจชนิดข้อมูล + เทสต์ + บิลด์ + smoke test
pnpm e2e      # ทดสอบการอัปเดตแบบ end-to-end
```

## สัญญาอนุญาต

[MIT](LICENSE) © ผู้ร่วมพัฒนา ZeroG-AGY-Toolkit

## กิตติกรรมประกาศ

- [Google Antigravity](https://antigravity.google/) — สิ่งที่ ZeroG เสริมความสามารถให้ Google และ Antigravity เป็นเครื่องหมายการค้าของ Google LLC ส่วน ZeroG ไม่มีส่วนเกี่ยวข้องกับ Google
- [agy-powertools](https://github.com/WhiteBr1ck/agy-powertools) — โครงสร้างของ README นี้และส่วนการติดตั้งได้แรงบันดาลใจมาจากโปรเจกต์นี้ (ไม่ได้ใช้โค้ด คำสั่ง หรือแอสเซตใด ๆ ของโปรเจกต์นั้น)
- dependency โอเพนซอร์ส: [React](https://react.dev/), [Vite](https://vite.dev/), [esbuild](https://esbuild.github.io/), [zod](https://zod.dev/), [Lucide](https://lucide.dev/), [Vitest](https://vitest.dev/), [TypeScript](https://www.typescriptlang.org/), [pnpm](https://pnpm.io/)
- แบดจ์จาก [Shields.io](https://shields.io/) ส่วนจรรยาบรรณได้แรงบันดาลใจจาก [Contributor Covenant](https://www.contributor-covenant.org/)
