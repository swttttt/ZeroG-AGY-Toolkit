[简体中文](README.md) | [English](README.en.md) | [繁體中文](README.zh-TW.md) | [Français](README.fr.md) | [日本語](README.ja.md) | [한국어](README.ko.md) | [Deutsch](README.de.md) | [Español](README.es.md) | [Русский](README.ru.md) | [Tiếng Việt](README.vi.md) | [Português (BR)](README.pt-BR.md) | **Türkçe** | [ไทย](README.th.md)

<p align="center">
  <img src="assets/README-Banner.png" alt="ZeroG-AGY-Toolkit — Zero Gravity. Maximum Productivity.">
</p>

<p align="center">
<b>Google Antigravity</b> için geliştirilmiş, yerel öncelikli bir iyileştirme araç seti.<br>
Kota ve maliyet analizi · Zero-G efektleri ve pencere iyileştirmeleri · tek tıkla hesap değiştirme · TUN gerektirmeyen bağımsız proxy · 12 dilde Antigravity arayüzü · isteğe bağlı yapay zekâ yardımcıları
</p>

<p align="center">
  <a href="https://github.com/swttttt/ZeroG-AGY-Toolkit/releases/latest"><img src="https://img.shields.io/github/v/release/swttttt/ZeroG-AGY-Toolkit?sort=semver&style=flat-square" alt="Latest release"></a>
  <a href="https://github.com/swttttt/ZeroG-AGY-Toolkit/releases"><img src="https://img.shields.io/github/downloads/swttttt/ZeroG-AGY-Toolkit/total?style=flat-square" alt="Downloads"></a>
  <a href="https://github.com/swttttt/ZeroG-AGY-Toolkit/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/swttttt/ZeroG-AGY-Toolkit/ci.yml?branch=main&label=CI&style=flat-square" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/swttttt/ZeroG-AGY-Toolkit?style=flat-square" alt="License"></a>
  <a href="docs/COMPATIBILITY.md"><img src="https://img.shields.io/badge/platforms-Windows%20%7C%20macOS%20%7C%20Linux%20%7C%20WSL2-6d70f5?style=flat-square" alt="Platforms"></a>
  <a href="#neden-zerog"><img src="https://img.shields.io/badge/languages-18-6d70f5?style=flat-square" alt="18 arayüz dili"></a>
</p>

<p align="center">
  <a href="#öne-çıkanlar">Öne çıkanlar</a> ·
  <a href="#ekran-görüntüleri">Ekran görüntüleri</a> ·
  <a href="#zero-g-efektleri">Zero-G efektleri</a> ·
  <a href="#kurulum-ve-kaldırma">Kurulum</a> ·
  <a href="#gizlilik-ve-güvenlik">Gizlilik ve güvenlik</a> ·
  <a href="docs/COMPATIBILITY.md">Uyumluluk</a> ·
  <a href="CHANGELOG.md">Değişiklik günlüğü</a>
</p>

---

## Öne çıkanlar

- **Uçtan uca kota ve maliyet**: kota, tokenlar, önbellek, bağlam, ilk token gecikmesi ve maliyet tahminleri tek bir panelde, her rakamın kaynağı belirtilir (Resmî / Günlük / Tahmin); alt ajanların, `agy` CLI’ın ve güvenlik ön kontrollerinin çağrıları da sayılır.
- **Antigravity’nin bir parçası**: ZeroG’yi Antigravity’nin sol kenar çubuğundan açın; gelişmiş modda kota halesi, genel bakış paneli ve her yanıtın altındaki rakamlar doğrudan Antigravity penceresinde görünür, Antigravity’nin kendi arayüzü de 12 dile çevrilebilir.
- **Zero-G efektleri**: kuyruklu yıldız ışığı, kehribar bekleme, aşama küresi — tek bir bakış, ajanın ne yaptığını ve sizi bekleyip beklemediğini söyler.
- **Hesaplar ve örnekler**: tek tıkla hesap değiştirme, diğer hesapların kotasının arka planda okunması, kota azaldığında öneri ya da otomatik geçiş; birden çok Antigravity örneği; SSH ana makinelerine ve WSL2’ye oturum eşitleme.
- **TUN gerektirmeyen bağımsız proxy**: Antigravity’nin tamamı bir HTTP / HTTPS / SOCKS5 proxy’si üzerinden, kimlik bilgileri komut satırı yerine yerel bir aktarıcı üzerinden; bağlantı noktası algılama, bağlantı testi, zorunlu HTTP/1.1.
- **İsteğe bağlı yapay zekâ yardımcıları (varsayılan olarak kapalı)**: kendi model sağlayıcınızla düşünme sürecini ve kenar çubuğu başlıklarını çevirin, `Tab` ile tamamlayın, istemleri geliştirin ya da bir görevi bilgisayarınızdaki Codex CLI / Claude Code CLI’a devredin; anahtarlar bu bilgisayarda kalır.

## Ekran görüntüleri

Tüm ekran görüntüleri, gerçek Antigravity verileriyle çalışan gerçek ZeroG’yi gösterir; hesaplar, projeler, konuşma başlıkları, yollar ve commit mesajları bulanıklaştırılmıştır.

![Kontrol Merkezi](screenshots/en/dashboard.png)

| | |
|---|---|
| ![Kullanım](screenshots/en/usage.png)<br>**Kullanım**: tokenlar, önbellek, gecikme ve maliyet tahminleri | ![Kota](screenshots/en/quota.png)<br>**Kota**: kalan miktar, tüketim hızı, tükenme tahmini |
| ![Hesaplar](screenshots/en/accounts.png)<br>**Hesaplar**: plan, sağlık denetimi, tek tıkla geçiş | ![Yerel arayüz](screenshots/en/native-ui.png)<br>**Yerel arayüz**: Antigravity penceresindeki bileşenler |

<details>
<summary>Diğer 6 sayfayı göster</summary>

| | |
|---|---|
| ![Bağlam](screenshots/en/context.png)<br>**Bağlam**: pencere yapısı, büyüme ve sağlık | ![Oturumlar](screenshots/en/sessions.png)<br>**Oturumlar**: arama, düzenleme, dallandırma ve dışa aktarma |
| ![Görev Merkezi](screenshots/en/tasks.png)<br>**Görev Merkezi**: yerleşik ajanlar, planlar ve araç çağrıları | ![Projeler](screenshots/en/projects.png)<br>**Projeler**: konuşmalar, tokenlar, Git commit zaman çizelgesi |
| ![İstemler](screenshots/en/prompts.png)<br>**İstemler**: senaryo şablonları ve istem geçmişi | ![Görünüm](screenshots/en/appearance.png)<br>**Görünüm**: tema, hareket, yoğunluk, dil |

</details>

## Zero-G efektleri

Güzel görünmeleri işin yan etkisi: her ışık ajanı sizin yerinize gözetliyor. Günlüğü okumak için geri dönmenize gerek yok; giriş kutusuna ve kenar çubuğuna bir bakış, ne yaptığını ve sizi bekleyip beklemediğini söyler.

![Ajan çalışırken bir kuyruklu yıldız giriş kutusunun ve kenar çubuğundaki konuşma satırının çevresinde döner, giriş kutusunun altındaki küre her adımda biçim değiştirir ve onay beklediğinde her şey kehribar rengine döner](assets/showcase/en/running.gif)

- **Kuyruklu yıldız ışığı**: Ajan çalışırken bir kuyruklu yıldız giriş kutusunun kenarı boyunca ilerler, kenar çubuğundaki konuşma satırı da onunla birlikte yanar ve çalışma süresini ve plan ilerlemesini gösterir. Işık kenarın üzerinde ve hemen dışında kalır, yazdıklarınızın üstüne asla gelmez.
- **Kehribar, sıra sizde demek**: Ajan onayınızı gerektiren bir adımda durduğunda ışık ve zamanlayıcı kehribar rengine döner, kenar yavaşça nefes alır. Birden fazla konuşma aynı anda çalışırken sizi bekleyeni hemen görürsünüz.
- **Aşama küresi**: Giriş kutusunun altında, her adım türü için farklı bir biçim alan dokuz parçacık; yanında okunan dosya ya da çalışan komut yazar.

<p align="center">
  <img src="assets/showcase/en/phase-orb.gif" width="600" alt="Aşama küresinin dokuz biçimi: düşünüyor, okuyor, arıyor, düzenliyor, komut çalıştırıyor, web’de geziniyor, MCP çağırıyor, planı güncelliyor, sizi bekliyor">
</p>
<p align="center"><sub>Dokuz biçim 6 kat büyütülmüş hâliyle; her hücrenin altındaki küçük küre, giriş kutusunun altındaki gerçek boyutudur (16 px).</sub></p>

| ![Beş palet](assets/showcase/en/palettes.gif) | ![Kota halesi](assets/showcase/en/quota-halo.gif) |
|---|---|
| **Beş palet, üç yoğunluk**: Yörünge, Şafak, Lagün, Mürekkep ya da Antigravity’nin tema vurgusu; Hafif, Standart veya Güçlü, %50–200 hızda. | **Kota halesi**: Giriş kutusu boyunca uzanan ince çizgi, seçili modelin kalan kotasıdır (ajan çalışırken kenarı kuyruklu yıldıza bırakır). Üst kenarın ortasından iki yana doğru kısalır, yarının altına inince sıcak bir renge, neredeyse bitince kırmızıya döner. İki halka da gösterebilir: içte kısa kota penceresi, dışta uzun olanı. |

Bu efektler gelişmiş modun parçasıdır: gelişmiş mod açıldığında hepsi açık gelir ve her biri Ayarlar → Yerel arayüz bölümünden ayrı ayrı kapatılabilir. Sisteminizde hareketi azaltma açıksa kuyruklu yıldız durur ve kenarda sabit bir renk kalır; Antigravity penceresi simge durumundayken animasyon duraklar.

<sub>GIF’ler, ZeroG’nin pencere içi kodunun canlı olarak çizdiği görüntülerin kaydıdır; çevredeki Antigravity penceresi sadeleştirilmiş bir canlandırmadır, konuşma başlıkları, dosyalar ve komutlar örnektir.</sub>

## Özellikler

### ZeroG paneli (Antigravity’nin sol kenar çubuğu veya yardımcı bölmesi)

ZeroG’nin Antigravity’nin sol kenar çubuğunda kendi girişi vardır (eklentinin kendi MCP App’i, `zerog_panel`): tek tıkla Antigravity içinde tam sayfa olarak açılır. Yardımcı bölme eskisi gibi çalışır.

| Sayfa | Gösterdikleri |
|---|---|
| Kontrol Merkezi | Bağlantı, hesap ve plan, geçerli model, çalışan oturumlar, kalan kota ve sıfırlanma geri sayımları, bugünün ve son 7/30 günün tokenları, önbellek isabet oranı, ilk token gecikmesi ve çıktı hızı, kullanım eğilimi, etkinlik ısı haritası, model dağılımı; kartlar yeniden sıralanabilir ve gizlenebilir |
| Kullanım | Girdi / çıktı / akıl yürütme / önbellek tokenları, saatlikten yıllığa; model, oturum, proje ve hesaba göre çapraz filtreler; çağrı başına istek listesi (yeniden denemeler, önbellek kayıpları ve sıkıştırmalar işaretli); alt ajanlar (Antigravity onları boşalttıktan sonra da sayılır), `agy` CLI ve güvenlik ön kontrolü çağrıları; yerleşik resmî fiyatlarla 16 para biriminde maliyet tahminleri; CSV / JSON dışa aktarma; isteğe bağlı cihazlar arası ve SSH ana makinelerinden kullanım |
| Bağlam | Pencere kullanımı, Antigravity’nin kendi kategorilerine göre yapı, büyüme eğrisi, en ağır mesajlar, sağlık, kalan tur sayısı (dayanağıyla birlikte) |
| Kota | Her kota grubunun her penceresi, sıfırlanmaya kalan süre, geçmiş, son tüketim hızına göre tükenme tahmini, düşük kota uyarıları |
| Oturumlar | Antigravity’nin resmî araması ve yerel tam metin dizini, filtreler, yıldızlama / sabitleme / arşivleme, etiketler ve gruplar, herhangi bir turdan dallandırma, Markdown / JSON dışa aktarma, toplu işlemler |
| Görev Merkezi | Çalışan, onay bekleyen veya boşta olan yerleşik ajanlar ve alt ajanlar; paralel zaman çizelgesi; ajanın yazdığı plan; araç çağrısı zaman çizelgesi ve hata nedenleri; MCP ve arka plan görevleri; onaydan sonra resmî API üzerinden durdurma |
| Hesaplar | Geçerli hesap, daha önce görülen hesaplar ve son kota ölçümleri, notlar ve gruplar, sağlık denetimi; **tek tıkla hesap değiştirme** (Windows; macOS ve Linux’ta deneysel); oturum açılmamış hesapların kotasının Antigravity masaüstü hizmeti veya yedek araç `agy` ile arka planda okunması (varsayılan olarak kapalı); oturum açık hesabın kotası azaldığında en çok kotası kalan kayıtlı hesaba geçiş önerisi ya da otomatik geçiş; hesap başına proxy; SSH ana makinelerinde oturum |
| Örnekler | Yan yana birden çok Antigravity penceresi; her birinin kendi veri klasörü (`--user-data-dir`), adı, açılacak klasörü, proxy’si ve ek bağımsız değişkenleri vardır; tüm örnekler tek bir Google oturumunu paylaşır, yani hesapları değil projeleri ve ayarları ayırır |
| Projeler | Çalışma alanı başına: konuşmalar, tokenlar, tahmini maliyet, Git commit’leri ve satır sayıları, etkinlik zaman çizelgesi |
| İstemler | 10 yerleşik senaryo şablonu, kendi şablonlarınız, `{{variables}}`, projeye özel şablonlar, istem geçmişi; giriş kutusuna eklenir, sizin yerinize asla gönderilmez |
| Güncelleme merkezi | GitHub Releases üzerinden yeni sürümleri denetler, tek tıkla güncelleme, ilerleme, güncelleme geçmişi; yeni bir sürüm başlatılamazsa otomatik geri alma, elle geri dönmek için `--restore` |
| Ayarlar | 18 arayüz dili, tema, hareket, yoğunluk, sistem tepsisi / menü çubuğu simgesi, yerel arayüz, ağ ve proxy, yapay zekâ ve harici modeller, ajan kuralları, komut satırı ve MCP, fiyatlar ve para birimleri, gizlilik ve cihazlar (SSH ana makineleri, WSL2), güncellemeler, tanılama (uyumluluk denetimiyle birlikte), ayarları içe / dışa aktarma ve kopyalar |

`Ctrl/⌘ + K` her yerden komut paletini açar.

### Antigravity penceresinin içinde (gelişmiş mod)

Her öğenin kendi anahtarı vardır; hata olduğunda kendini kapatır ve kapatıldığında kaybolur:

- **Giriş kutusu ve kota**: kota pili ve kota kartı, **kota halesi**, 7 günlük eşit hız referansı ve Gemini’nin iki kota penceresi, model menüsünde kota; isteğe bağlı bir bağlam hedefiyle (256K / 500K / 1M) bağlam uyarıları, akış takıldığında bir uyarı.
- **Genel bakış ve konuşma**: genel bakış paneli (geçerli görev, plan ve adım adım iz, bağlam, alt ajan kullanımı; dar pencerelerde sabitlenebilir); konuşma istatistikleri (Git dalı ve değişiklikler, turlar / tokenlar / maliyet / hız grafiği); her yanıtın altında model, tokenlar, önbellek isabetleri, tahmini maliyet ve her çağrının önbellek dökümü; düşünme blokları otomatik olarak açılır, biten MCP kartları otomatik olarak daraltılır.
- **Kenar çubuğu**: çalışma durumu ve animasyonlar (zamanlayıcı, plan ilerlemesi, onay bekleme), başlıklardan önce oluşturulma tarihleri, çalışan görevler için sabitlenmiş bir grup, her projenin kaç satır gösterdiği, pencere başlığında okunmamış sayısı; bir proje başlatmak için kenar çubuğuna bir klasör bırakın.
- **Düzenleme ve dosyalar**: bir mesajı yerinde düzenleme (o adımdan dallandırarak); bırakılan veya yapıştırılan büyük dosyalar Antigravity’nin kendi dosya başvurularına, uzun yapıştırmalar dosyalara dönüşür; dosya etiketleri ve `file://` bağlantıları üzerine gelince açılan bir araç çubuğu (önizleme, varsayılan uygulamada açma, dosya yöneticisinde gösterme, yolu kopyalama, giriş kutusuna ekleme); `.xlsx` / `.csv` / `.tsv` / `.docx` dosyalarının ve korumalı alanda yerel `.html` dosyalarının çevrimdışı önizlemesi; bir dosya bağlam menüsü.
- **Arama ve Git**: Antigravity’nin kendi arama kutusunda yerel tam metin sonuçları; Git dallarını arama ve değiştirme.
- **Görünüm ve denetimler**: kendi vurgu renginiz, köşe yarıçapı ve CSS ile tema ön ayarları (`native` / `oled` / `grayscale` / `nord` / `warm`); bilgisayardaki yazı tipleri için seçici; pencere içi komut paleti (`Ctrl/⌘ + Shift + K`), başlık çubuğunda hızlı eylemler ve bugünkü kullanım, özel kısayollar; konuşma dışa aktarma (Markdown / JSON, isterseniz araç çağrıları ve düşünme süreciyle birlikte).
- **12 dilde Antigravity arayüzü**: menüler, ayarlar, iletişim kutuları, onaylar, kota ve plan sayfaları, yerel saat ve tarih biçimleriyle ve özel bir sözlükle; konuşmalar, kod, dosya adları ve kendi başlıklarınız olduğu gibi kalır.

### Ağ ve proxy (TUN gerekmez)

Ayarlar → Ağ ve proxy: Antigravity’nin tamamını, sistem genelinde TUN açmadan bir HTTP, HTTPS, SOCKS5 veya SOCKS5h proxy’si üzerinden yönlendirin. Kullanıcı adı ve parola içeren bir proxy, ZeroG’nin `127.0.0.1` üzerinde çalıştırdığı bir aktarıcıdan geçer; böylece kimlik bilgileri başlatma bayraklarında, kısayollarda, günlüklerde, dışa aktarmalarda veya eşitlemede asla görünmez. Yaygın yerel proxy bağlantı noktalarını algılayın, bağlantıyı canlı test edin ve bazı proxy’lerin arkasındaki HTTP/2 takılmalarını önlemek için HTTP/1.1’i zorlayın (`--disable-http2` + `GODEBUG=http2client=0`); ardından Antigravity’yi tek tıkla proxy üzerinden yeniden başlatın veya proxy’yi masaüstü başlatıcısına yazın. Her hesabın ve her örneğin de kendi proxy’si olabilir.

### Yapay zekâ yardımcıları ve harici alt ajanlar (varsayılan olarak kapalı)

Ayarlar → Yapay zekâ ve harici modeller: kendi model sağlayıcınızı bağlayın (OpenAI Chat, OpenAI Responses, Anthropic, Gemini veya uyumlu bir ağ geçidinin URL’si), sonra istediklerinizi açın: düşünme sürecinin çevirisi, kenar çubuğundaki yabancı dildeki başlıkların çevirisi (kapatılınca eski hâline döner), giriş kutusunda `Tab` ile tamamlama, bir istem geliştirme düğmesi; ya da bağımsız bir görevi bilgisayarınızda kurulu Codex CLI’a, Claude Code CLI’a veya özel bir modele devredin. API anahtarları bu bilgisayarda kalır, arayüzde maskelenir ve günlüklerin, dışa aktarmaların ve cihazlar arası eşitlemenin dışında tutulur. Siz yapılandırana kadar hiçbir şey gönderilmez; ZeroG’nin analizleri ve iyileştirmeleri bu özelliklere asla bağlı değildir.

### Ajan kuralları (varsayılan olarak kapalı)

Antigravity ajanları için iki çalışma alışkanlığı: "İlerleme bildirimleri" ve "Verimli arama ve okuma". Antigravity’nin belgelerinde açıklandığı şekilde ZeroG’nin kendi eklenti klasöründeki `rules/` içine yazılır ve kapatıldığında silinir; Antigravity’nin istekleri ve onayları değişmez.

### Komut satırı ve MCP

ZeroG çalışırken terminaldeki `zerog` komutu durumu, kotayı, hesapları, kullanımı ve çalışan görevleri gösterir (`status`, `quota`, `accounts`, `usage`, `tasks`, hepsi `--json` ile), `zerog switch <hesap> --yes` ise hesabı değiştirir; salt okunur MCP sunucusu `zerog-mcp` aynı verileri diğer kodlama ajanlarına sunar ve hiçbir şeyi değiştiremez. Başlatıcılar `~/.zerog/bin` içindedir (Antigravity’nin başlattığı kurulu ZeroG yazar); Ayarlar → Ajan → Komut satırı ve MCP, yollarını ve kopyalanacak bir MCP yapılandırmasını gösterir. Sol kenar çubuğundaki giriş, ZeroG eklentisiyle birlikte gelen ve eklentinin kendi `mcp_config.json` dosyasında tanımlanan bir MCP App’tir; ZeroG, Antigravity’nin veya başka bir programın MCP yapılandırmasını asla düzenlemez.

### Uzantılar

Diğer eklentiler [uzantı sözleşmesine](docs/EXTENSIONS.en.md) uyarak ZeroG ile birlikte çalışabilir: kendi düğümlerinizi `[data-zg-ext-root]` ile işaretleyin, ZeroG onları asla çevirmez veya yeniden çizmez; ZeroG’nin tema ön ayarlarına uymak için `--zg-*` tema değişkenlerini kullanın. Kayıt defteri: [plugins/registry.json](plugins/registry.json).

## Neden ZeroG

- **Antigravity için geliştirildi**: temel analizler ve iyileştirmeler yalnızca Antigravity’ye hizmet eder, her rakam onun kendi API’sinden ve yerel dosyalarından gelir; genel amaçlı, çoklu IDE kontrol paneli değildir. İsteğe bağlı yapay zekâ yardımcıları ve harici alt ajanlar varsayılan olarak kapalıdır ve yalnızca siz yapılandırdıktan sonra çalışır.
- **Güvenilir veriler**: her sayı nereden geldiğini söyler — **Resmî** (dil sunucusunun döndürdüğü), **Günlük** (yerel günlüklerden çözümlenen), **Tahmin** (dayanağı ve aralığıyla). Uydurma token, kota, maliyet veya ilerleme yok.
- **Önce yerel, telemetri yok**: sohbet geçmişi, kaynak kodu veya hesap verileri bilgisayarınızdan çıkmaz.
- **Ana uygulamayı asla bozmaz**: pencere bileşenleri hata olduğunda kendilerini kapatır; Antigravity’nin kurulum klasörü, `config.json` ve konuşmalar asla değiştirilmez; oturum açma bilgileri yalnızca hesap değiştirildiğinde (sizin tarafınızdan ya da açtığınız otomatik geçişle) değişir.
- **Antigravity’ye ayak uydurur**: Antigravity güncellendikten sonra ZeroG salt okunur bir uyumluluk denetimi çalıştırır (Ayarlar → Tanılama → Uyumluluk); henüz doğrulanmamış bir sürümde hesap değiştirme duraklatılır, pencere parçaları ortadan kalkan bileşenler kendilerini kapatır.
- **Güvenli otomatik güncellemeler**: yalnızca resmî GitHub Releases, SHA-256 ve Ed25519 imza doğrulaması (geçerli imzası olmayan bir sürüm asla kurulmaz), çalışan sürümün yanına kurulum, hata olursa otomatik geri alma; Antigravity’yi veya çalışan bir ajanı asla kapatmaz.
- **Hafif**: arka plan hizmeti boştayken bir çekirdeğin yaklaşık %0,1’ini ve 60–90 MB bellek kullanır; pencere bileşenleri yaklaşık 1,6 ms’de çizilir ([ölçümler](docs/performance.md)).
- **18 dil**: 简体中文, 繁體中文, English, 日本語, 한국어, Español, Français, Deutsch, Português (Brasil), Русский, Italiano, Tiếng Việt, Türkçe, Polski, Čeština, العربية (sağdan sola düzen), Bahasa Indonesia, ไทย — panelde ve ZeroG’nin Antigravity penceresindeki bileşenlerinde, varsayılan olarak sistem diline uyar. Antigravity’nin kendi arayüzünde (gelişmiş mod) 12 dile yerleşik çeviri vardır: 简体中文, 繁體中文, 日本語, 한국어, Español, Français, Deutsch, Português (Brasil), Русский, Tiếng Việt, Türkçe, ไทย; her Antigravity sürümündeki yeni arayüz metinleri 12 dilin hepsine eklenir.

## Kurulum ve kaldırma

### Gereksinimler

> - **Antigravity** 2.38 veya üstü, en az bir kez başlatılmış olmalı (2.38.0 ile doğrulandı).
> - **Windows** 10 / 11 (x64); **macOS** 11+ (Apple Silicon, Intel); **Linux**: Ubuntu 22.04 / 24.04 LTS CI’da test edildi, diğer dağıtımlar deneysel; **WSL2**: deneysel, ZeroG, Antigravity hangi tarafta çalışıyorsa oraya kurulur.
> - **Node.js**: sürüm paketi için gerekmez — Node.js 22.13+ yoksa yükleyici Antigravity ile gelen çalışma zamanını kullanır (salt okunur, asla değiştirilmez). Kaynak koddan derlemek için Node.js 22.13+ ve pnpm gerekir.
> - `npm install` **yok**, yönetici / root hakları **gerekmez** (yalnızca `.deb` paketinin `apt install` adımı `sudo` ister).
> - **Ağ**: yalnızca indirmek için; ZeroG’nin kendisi çevrimdışı çalışır, güncelleme denetimi `api.github.com` adresine bağlanır (kapatılabilir), geri kalan her şey yalnızca siz açarsanız çalışır — bkz. [Gizlilik ve güvenlik](#gizlilik-ve-güvenlik).
>
> Her sistemin ne kadar test edildiği: [Uyumluluk](#uyumluluk).

### Seçenek 1: bir paket indirin (en kolayı)

Sisteminize uygun dosyayı [en son sürümden](https://github.com/swttttt/ZeroG-AGY-Toolkit/releases/latest) indirin:

| Sistem | Dosya | Nasıl |
|---|---|---|
| Windows | `ZeroG-AGY-Toolkit-vX.Y.Z-windows-setup.exe` | Çift tıklayın |
| macOS | `ZeroG-AGY-Toolkit-vX.Y.Z-macos.dmg` | Açın ve `Install ZeroG.command` dosyasına çift tıklayın |
| macOS (Homebrew) | — | `brew tap swttttt/zerog https://github.com/swttttt/ZeroG-AGY-Toolkit && brew install --cask zerog-agy-toolkit` |
| Debian / Ubuntu | `ZeroG-AGY-Toolkit-vX.Y.Z-linux.deb` | `sudo apt install ./ZeroG-AGY-Toolkit-vX.Y.Z-linux.deb`, ardından her kullanıcı `zerog-agy-install` çalıştırır |
| Diğer Linux, WSL2 | `ZeroG-AGY-Toolkit-vX.Y.Z-universal.zip` | Paketi açın ve `./install.sh` çalıştırın (bkz. seçenek 3) |

Hepsi aynı yükleyiciyi çalıştırır ve sürümün imzalı `SHA256SUMS.txt` dosyasında listelenir. Paketlerde Authenticode veya Apple imzası yoktur, bu yüzden ilk açılışta Windows SmartScreen veya macOS Gatekeeper onay ister; nereye tıklanacağı: [docs/INSTALL.md](docs/INSTALL.md#packages).

### Seçenek 2: kurulumu ajanınıza bırakın

Bunu Antigravity’nin ajanına (veya kullandığınız herhangi bir yerel kodlama ajanına) gönderin:

```text
Google Antigravity eklentisi ZeroG-AGY-Toolkit’i bu bilgisayara kur (veya güncelle).
https://github.com/swttttt/ZeroG-AGY-Toolkit/blob/main/docs/INSTALL_AGENT.md adresindeki adımları harfiyen izle:
1. Önce ZeroG README’sini ve bu kılavuzu oku.
2. İşletim sistemini, bunun WSL olup olmadığını ve Antigravity’nin profil klasörünün var olup olmadığını denetle.
3. Bağımlılıkları denetle (Node.js isteğe bağlıdır, Linux’ta unzip gerekir); kendin hiçbir şey kurma.
4. En son kararlı sürümü yalnızca github.com/swttttt/ZeroG-AGY-Toolkit/releases adresinden al.
5. Zip dosyasının SHA-256 değerini SHA256SUMS.txt ile doğrula; eşleşmezse dur ve bana bildir.
6. Önce paketin kendi yükleyicisini --doctor ile (Windows’ta -Doctor) çalıştır, ardından kur.
7. ZeroG ayarlarımı, hesap kayıtlarımı, konuşma geçmişimi ve diğer eklentilerimi koru.
8. Antigravity’nin program dosyalarını veya ayarlarını değiştirme; Antigravity’yi ya da çalışan ajanları kapatma veya yeniden başlatma.
9. İndirilen bir dosyayı asla doğrudan bir kabuğa yönlendirme (pipe); asla yönetici hakları kullanma.
10. Sonrasında sürümü ve eklentinin yüklendiğini denetlemek için doctor’ı yeniden çalıştır.
11. Kurulan sürümü, yerine geçtiği sürümü, yedeğin nerede olduğunu ve benim hâlâ yapmam gerekenleri (eklentiyi Customizations bölümünde etkinleştirmek veya ZeroG sidecar’ını yeniden başlatmak) bildir.
```

Ajana yönelik tüm kurallar ve her adımın komutu: [docs/INSTALL_AGENT.md](docs/INSTALL_AGENT.md).

### Seçenek 3: komut satırı

En son kararlı sürümü indirin, SHA-256 değerini doğrulayın, paketi açın ve kurun. Sisteminize ait bölümü açın:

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

`-ExecutionPolicy Bypass` yalnızca o tek PowerShell işlemi için geçerlidir; hiçbir sistem ayarı değişmez.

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

ZeroG, Antigravity’nin çalıştığı tarafa kurulmalıdır. Önce denetleyin, sonra seçin:

```sh
./install.sh --doctor                 # açılan klasörde: iki taraftaki WSL ve Antigravity’yi denetler
./install.sh --target windows         # Antigravity Windows’ta çalışıyor (projeleriniz WSL’de olsa bile)
./install.sh --target linux           # Antigravity bu WSL dağıtımının içinde çalışıyor (WSLg)
```

`--target` verilmezse ve Antigravity yalnızca Windows’taysa, yükleyici Linux dosya sistemine kurmak yerine durumu açıklar ve durur; Antigravity iki tarafta da varsa sizden seçim yapmanızı ister.

</details>

**İlk kurulumdan sonra Antigravity’de etkinleştirin** (ZeroG, Antigravity’nin ayarlarını sizin yerinize asla değiştirmez): Antigravity → **Customizations** (veya `customization://zerog` adresini açın) → **ZeroG-AGY-Toolkit** eklentisini ve sidecar’ını açın → ZeroG’yi sol kenar çubuğundaki girişinden veya yardımcı bölmeden açın.

**Mevcut bir sürümün üzerine kurmak** bir güncellemedir: ZeroG’nin ayarları ve kayıtları korunur (`~/.gemini/antigravity/sidecar_data/zerog` içinde), Antigravity’nin konuşmalarına ve diğer eklentilere dokunulmaz, değiştirilen sürüm `~/.zerog/backups` klasörüne yedeklenir. Antigravity çalışırken yeni sürüm eskisinin yanına kurulur ve yalnızca ZeroG’nin kendi hizmeti yeniden başlar — Antigravity’yi yeniden başlatmak gerekmez. Kurulumu `-Doctor` / `--doctor` ile denetleyin; en yeni yedeği `-Restore` / `--restore` ile geri yükleyin. Ayrıntılar: [docs/INSTALL.md](docs/INSTALL.md).

### Güncelleme ve kaldırma

**Güncellemeler** (0.4.0’dan itibaren): ZeroG, başladıktan yaklaşık 90 saniye sonra ve ardından saatte bir resmî GitHub Releases sayfasını denetler. Yeni bir sürüm, panelin sağ alt köşesinde "Yeni sürüm mevcut" olarak **Şimdi güncelle**, **Daha sonra hatırlat** ve **Değişiklik günlüğünü görüntüle** düğmeleriyle görünür; kenar çubuğu → Güncelleme merkezi veya Ayarlar → Güncellemeler üzerinden elle de denetleyebilirsiniz. Antigravity penceresinde yeni sürüm başlık çubuğunda bir düğme olarak görünür ve bir güncelleme kartı bir kez kendiliğinden açılır: iki sürüm, yayın tarihi, arayüz dilinizde yenilikler, paketin imzalı olup olmadığı ve boyutu. **Şimdi güncelle** düğmesine bastıktan sonra kart genel ilerlemeyi ve dört adımı (indir, doğrula, kur, yeniden başlat), başlık çubuğundaki düğme ise bir ilerleme halkası gösterir; **Daha sonra** kartı bir gün gizler, **Bu sürümü atla** o sürümü artık önermez. Bir güncelleme şöyle ilerler: indirir → SHA-256’yı ve Ed25519 imzasını doğrular → yedekler → çalışan sürümün yanına kurar → yalnızca ZeroG hizmetini yeniden başlatır. Yeni sürüm yüklenemezse, başlangıçta çökerse veya kendi denetimlerinden geçemezse önceki sürüm otomatik olarak geri gelir. Önceki sürüm, bir sonraki güncelleme kendini doğrulayana kadar saklanır ve Ayarlar → Güncellemeler → **v… sürümüne geri dön** ona geri döner (verileriniz olduğu gibi kalır). `~/.zerog/backups` içindeki tam yedek de saklanmaya devam eder; yeniden kurmak için:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1 -Restore
```

```sh
./install.sh --restore
```

0.3.x’te yerleşik güncelleyici yoktur: 0.4.0’ı bir kez yukarıdaki gibi kurun. Güncellemelerin nasıl çalıştığı, tüm ayarlar ve hata durumunda ne olduğu: [docs/UPDATE.md](docs/UPDATE.md).

**Kaldırma** (açılmış sürüm klasöründe çalıştırın):

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\uninstall.ps1               # Windows: ZeroG’nin ayarlarını ve kayıtlarını korur
powershell -NoProfile -ExecutionPolicy Bypass -File .\uninstall.ps1 -RemoveData   # Windows: bunları da siler
```

```sh
./uninstall.sh                     # macOS / Linux: ZeroG’nin ayarlarını ve kayıtlarını korur
./uninstall.sh --remove-data       # macOS / Linux: bunları da siler
./uninstall.sh --target windows    # WSL2: Windows tarafına kurulan kopyayı kaldırır
```

Kaldırma işlemi eklenti klasörünü `~/.zerog/backups` klasörüne taşır (`--restore` ile geri getirebilirsiniz), ZeroG’nin değiştirdiği Antigravity kısayollarını eski hâline getirir (Windows), ZeroG’nin oluşturduğu başlatıcıyı kaldırır (macOS) ve tek tıkla geçiş için kaydedilen oturum açma bilgilerini siler (Windows Kimlik Bilgileri Yöneticisi’ndeki `zerog-agy:*`; macOS Anahtar Zinciri’nde veya Linux anahtarlığında `zerog-agy` hizmetine ait girdiler; anahtarlık yoksa `~/.zerog/vault`); ayrıca tepsi simgesini kapatır ve `~/.zerog/bin` içindeki komut satırı başlatıcılarını kaldırır. Antigravity’nin konuşmalarına, `config.json` dosyasına, Antigravity’nin kendi oturum açma bilgilerine veya diğer eklentilere **asla dokunmaz**. Homebrew ile: `brew uninstall --cask zerog-agy-toolkit`; `.deb` ile her kullanıcı önce `zerog-agy-uninstall` çalıştırır. Ayrıntılar: [docs/UNINSTALL.md](docs/UNINSTALL.md).

## Uyumluluk

| Sistem | Durum | Notlar |
|---|---|---|
| Windows 11 x64 | **Doğrulandı** | Bakımcılar tarafından Antigravity 2.38.0 ile her gün kullanılıyor; CI’da test edildi |
| Windows 10 x64 | **CI** | Windows Server 2022 runner’ı |
| macOS 11+ Apple Silicon | **CI** | Yükleyici, güncelleyici ve hizmet CI’da test edildi; henüz bir Mac’te Antigravity ile çalıştırılmadı |
| macOS 11+ Intel | Deneysel | CI’da Intel runner’ı yok |
| Ubuntu 22.04 / 24.04 x64 | **CI** | Henüz Linux için Antigravity ile çalıştırılmadı |
| Diğer Linux, ARM | Deneysel | |
| WSL2 | Deneysel | Senaryo algılama ve `--target` uygulandı, henüz bir WSL2 makinesinde test edilmedi |

**Doğrulandı** = bakımcılar tarafından gerçek bir Antigravity ile kullanıldı; **CI** = yükleyici, uygulama içi güncellemeler (uçtan uca) ve ZeroG hizmeti her değişiklikte GitHub Actions üzerinde o sistemde test edilir; **Deneysel** = uygulandı, test edilmedi. Tek tıkla hesap değiştirme Windows’ta doğrulandı, macOS ve Linux’ta deneyseldir (yalnızca taklit ortamlarla test edildi, henüz gerçek bir Antigravity ile değil); gelişmiş mod için macOS’te tek tıkla yeniden başlatma, "Antigravity (ZeroG)" başlatıcısı ve isteğe bağlı soğuk başlatmada yeniden açma, Linux’ta ise tek tıkla yeniden başlatma ve bir XDG `.desktop` başlatıcısı vardır — ikisi de henüz gerçek bir Antigravity ile çalıştırılmadı. Sistem bazında tam özellik tablosu: [docs/COMPATIBILITY.md](docs/COMPATIBILITY.md).

## Yapılandırma

Her şey ZeroG’nin **Ayarlar** sayfasındadır: bölümler arasında aranabilir; bir içe aktarma neleri değiştireceğini listeler; herhangi bir şeyin üzerine yazılmadan önce bir kopya saklanır (son 10 kopya).

| Ayar | Varsayılan | |
|---|---|---|
| Görünüm | Sistemi izle | Tema, hareket, yoğunluk, arayüz dili (varsayılan olarak sistemin görüntüleme dilini izler; ZeroG’de yoksa İngilizce) |
| Antigravity arayüz çevirisi | Açık | ZeroG’nin arayüz diline (12 yerleşik); pencere bileşenleri gibi Antigravity’nin hata ayıklama bağlantı noktasıyla başlatılmasını gerektirir; Windows’ta kurulumdan sonra bir yeniden başlatma |
| Yerel arayüz (gelişmiş mod) | Kapalı | Antigravity’nin `--remote-debugging-port=0` ile başlatılması gerekir: tek tıkla yeniden başlatma, kısayol parametresi (Windows), macOS’te "Antigravity (ZeroG)" başlatıcısı veya soğuk başlatmada yeniden açma (kapalı), Linux’ta bir `.desktop` başlatıcısı ya da elle; her pencere bileşeni için ayrı bir anahtar, tema ön ayarları ve özel CSS |
| Ağ ve proxy | Kapalı | Bağımsız proxy (http / https / socks5 / socks5h, kimlik bilgileri desteklenir), yerel bağlantı noktası algılama, bağlantı testi, zorunlu HTTP/1.1, proxy üzerinden yeniden başlatma veya başlatıcıya yazma |
| Yapay zekâ ve harici modeller | Kapalı | Kendi model sağlayıcılarınız ve anahtarlarınız (bu bilgisayarda tutulur), düşünme çevirisi, başlık çevirisi, `Tab` ile tamamlama, istem geliştirme, harici alt ajanlar |
| Ajan kuralları | Kapalı | İlerleme bildirimleri, verimli arama ve okuma |
| Maliyet tahminleri | Yerleşik resmî fiyatlar | Fiyat dayanağı, kendi fiyat tablonuz, 16 para birimi ve kurlar (elle girilen veya istek üzerine Avrupa Merkez Bankası referans kurları) |
| Gizlilik ve veriler | Yerel | Yerel arama dizini, cihazlar arası kullanım ve ayar eşitleme (kapalı), `agy` CLI ve güvenlik ön kontrolü kullanımı, SSH ana makinelerinden kullanım (orada ZeroG gerekmez), WSL2 oturum eşitleme |
| Güncellemeler | Otomatik, Kararlı, 1 saat | Kanal (Kararlı / Beta), aralık, indirmeden önce sor, indirdikten sonra kur (kapalı), hata olursa geri al (açık), güncelleme geçmişi |
| Tanılama | — | Bağlantı denetimleri, uyumluluk denetimi, performans, tanılama dışa aktarma (konuşmalar, istemler, e-posta adresleri veya kimlik bilgileri içermez) |

Dosyaların yeri: eklenti `~/.gemini/config/plugins/zerog` içinde; ZeroG’nin ayarları ve kayıtları `~/.gemini/antigravity/sidecar_data/zerog` içinde; yedekler, güncelleme indirmeleri ve gelişmiş mod durumu `~/.zerog` içinde.

## Mimari

```mermaid
flowchart LR
  subgraph AG["Google Antigravity"]
    LS["Dil sunucusu<br>(Connect RPC)"]
    WIN["Antigravity penceresi"]
    SC["Sidecar barındırıcısı"]
  end
  subgraph Z["ZeroG eklentisi (zerog)"]
    BOOT["Önyükleyici<br>sidecars/hub/main.mjs"]
    APP["Etkin sürüm<br>app/{sürüm}/server.mjs"]
    UI["ZeroG paneli<br>React 19"]
    MCPAPP["Sol kenar çubuğu girişi<br>MCP App"]
    NAT["Pencere içi bileşenler<br>(gelişmiş mod)"]
    UPD["Güncelleyici"]
  end
  GH["GitHub Releases"]
  SC -->|başlatır| BOOT -->|active.json| APP
  APP -->|salt okunur sorgular| LS
  APP --> UI
  MCPAPP -->|yerel belirteç| APP
  APP -->|CDP, loopback| NAT --> WIN
  UPD -->|SHA-256 / Ed25519| GH
  UPD -->|yeni sürüm yuvası + sidecar yeniden başlatma| SC
```

- **Hizmet**: Node.js 22.13+ üzerinde TypeScript (Antigravity’nin kendi çalışma zamanıyla başlatılır), yalnızca `127.0.0.1` üzerinde dinler, her istek ana uygulamanın belirtecini taşır; ana uygulamadan gelen veriler esnek zod şemalarıyla denetlenir, API değişiklikleri tanılama sayfasında işaretlenir.
- **Arayüz**: React 19, Vite, sade SVG grafikleri, tasarım belirteçleri (design tokens), 18 dil (tür denetimi her dilin anahtarlarını birebir aynı tutar).
- **Gelişmiş mod**: bileşenler, Antigravity’nin kendi hata ayıklama bağlantı noktası üzerinden yalıtılmış bir ortamda (isolated world) yerleştirilir; Antigravity arayüzünün seçicileri `src/shared/host-anchors.ts` dosyasında bulunur.
- **Sürüm yuvaları**: her sürüm `sidecars/hub/app/<version>/` içinde yer alır ve önyükleyici `active.json` dosyasında adı geçen sürümü başlatır; yeni bir sürüm kendini doğrulayana kadar deneme sürecindedir, aksi hâlde önceki sürüm geri gelir.
- **Platform bağdaştırıcısı** (`src/platform/`): sistem algılama, yollar, boş alan ve ZeroG hizmetinin yeniden başlatılması tek bir yerde.

Düzen: `src/host` (ana uygulama bağdaştırıcısı) · `src/core` (kullanım, bağlam, kota, projeler) · `src/agents` (görev merkezi) · `src/native` (gelişmiş mod) · `src/update` (güncelleyici) · `src/platform` (platform bağdaştırıcısı) · `src/installer` (yükleyici) · `src/server` (HTTP hizmeti ve depolama) · `src/cli` (komut satırı, MCP ve MCP App) · `ui/src` (arayüz) · `tests` (vitest).

## Gizlilik ve güvenlik

- Yalnızca bilgisayarınızda çalışır, **telemetri yok**; sohbet geçmişi, kaynak kodu veya hesap verileri yüklenmez.
- Varsayılan olarak yalnızca bir tür ağ erişimi açıktır: güncelleme denetimleri (GitHub’ın herkese açık sürüm listesi ve sürüm dosyaları; kapatılabilir). Geri kalan her şey yalnızca siz açtığınızda veya tıkladığınızda olur: döviz kuru istediğinizde `api.frankfurter.dev` (yalnızca para birimi kodları); bir model sağlayıcısı yapılandırıp bir yapay zekâ özelliğini açtığınızda, o özelliğin işlediği metin girdiğiniz uç noktaya gider; proxy bağlantı testi; kendi Codex CLI / Claude Code CLI’ınızın ağa kendisinin bağlandığı harici alt ajanlar; Antigravity masaüstü hizmeti veya yedek araç `agy`’nin diğer hesapların kotasını Antigravity’nin kendi istemcisi olarak okuduğu arka plan okumaları; kendi `ssh` programınızın belirttiğiniz ana makineye bağlandığı SSH oturum eşitleme, uzaktan okuma ve ayar eşitleme.
- Güncellemeler yalnızca bu deponun GitHub Releases sayfasından gelir: SHA-256 ve Ed25519 imzası doğrulanır (geçerli imzası olmayan bir sürüm asla kurulmaz), sürüm düşürmeler reddedilir, paketler katı biçimde açılır (yol geçişi, bağlantılar veya sıkıştırma bombaları yok), kendi sürüm klasörlerine kurulur, paketteki hiçbir betik çalıştırılmaz, hata olursa otomatik olarak geri alınır.
- ZeroG’nin kendi hizmeti yalnızca `127.0.0.1` üzerinde dinler ve eklenti modunda her istek için ana uygulamanın belirtecini ya da yerel belirteci (aşağıya bakın) ister; günlüklerdeki hassas bilgiler gizlenir (belirteçler, anahtarlar, e-posta adresleri); dosyalar 0600 izniyle atomik olarak yazılır. API anahtarları ve proxy kimlik bilgileri bu bilgisayarda kalır; günlüklere, dışa aktarmalara, tanılamaya ve cihazlar arası eşitlemeye girmez.
- Varsayılan olarak Antigravity’ye karşı salt okunurdur; yalnızca sizin onayladığınız işlemlerde (bir ajanı durdurma, yıldızlama / arşivleme / dallandırma, istem ekleme, gelişmiş mod, hesap değiştirme, ajan kuralları) ve açtığınız otomatik geçişte yazar. ZeroG sizin adınıza hiçbir şeyi onaylamaz.
- Tek tıkla geçiş için kaydedilen oturumlar sistemin kimlik bilgisi deposunda kalır (Windows Kimlik Bilgileri Yöneticisi, macOS giriş anahtar zinciri, Linux’ta Secret Service); anahtarlığı olmayan Linux’ta yalnızca sizin okuyabildiğiniz dosyalardır (`~/.zerog/vault`). Arka plan okumalarında masaüstü hizmeti veya `agy`, yalnızca o hesabın oturumunu içeren ve sonra silinen geçici bir klasörde çalışır; ZeroG hiçbir OAuth sırrı tutmaz ve Google’a kendisi bağlanmaz.
- Komut satırı, MCP sunucusu, sol kenar çubuğu girişi ve tepsi simgesi ZeroG’ye `127.0.0.1` üzerinden `~/.zerog/endpoint.json` içindeki yerel belirteçle ulaşır: dosyayı yalnızca siz okuyabilirsiniz, her başlangıçta yenilenir ve çıkışta silinir. Bu bilgisayarda onu okuyabilen bir program, hesap değiştirme dâhil ZeroG’nin tüm API yollarını çağırabilir; yalnızca MCP sunucusu salt okunurdur.
- SSH ana makinelerine ve WSL2’ye oturum eşitlemede oturum bilgisi yalnızca standart girdiden geçer, ne burada ne orada bir komut satırında görünür; SSH yalnızca anahtarları veya ssh-agent’ı kullanır (asla parola sormaz; bilinmeyen ana makine anahtarlarını reddeder). Her işlem onay ister; yerel günlük `~/.zerog/ssh-sync.json` oturum bilgisini asla içermez.
- Gelişmiş modun hata ayıklama bağlantı noktası yalnızca yerelde dinler ve web sayfaları ona bağlanamaz, ancak bilgisayardaki diğer programlar bağlanabilir; yalnızca bilgisayarınızdaki yazılımlara güveniyorsanız açın. Windows’ta arayüz dilinin yerleşik bir çevirisi varsa, varsayılan olarak açık olan Antigravity arayüz çevirisi bu bağlantı noktasını Antigravity kısayollarına kendiliğinden ekler; bunu istemiyorsanız çeviriyi Ayarlar → Yerel arayüz bölümünden kapatın.

Tam denetim raporu: [docs/security.en.md](docs/security.en.md). Güvenlik açığı bildirme: [SECURITY.md](SECURITY.md).

## SSS

**ZeroG resmî bir Google ürünü mü?**
Hayır. ZeroG bağımsız bir açık kaynak projesidir; Google ile bağlantılı değildir ve Google tarafından onaylanmamıştır.

**Verilerimi yüklüyor mu?**
Hayır. Telemetri yok, sunucu yok. Varsayılan olarak yalnızca güncellemeleri denetler (kapatılabilir); döviz kurları, yapay zekâ yardımcıları, proxy testi, Antigravity arka plan okumaları ve SSH eşitleme yalnızca siz açtığınızda veya tıkladığınızda ağa bağlanır, yapay zekâ istekleri de yalnızca yapılandırdığınız model sağlayıcısına gider.

**Antigravity’yi değiştiriyor mu?**
Antigravity’nin kurulum klasörünü, `config.json` dosyasını veya konuşmalarını asla değiştirmez; oturum açma bilgileri yalnızca hesap değiştirdiğinizde (ya da otomatik geçişi açtıysanız) değişir. Pencere bileşenleri sayfaya yalnızca gelişmiş modda eklenir ve kapatıldığında kaybolur.

**Bir güncelleme Antigravity’yi yeniden başlatır mı?**
Hayır. ZeroG, Antigravity’den yalnızca ZeroG’nin kendi sidecar’ını yeniden başlatmasını ister; Antigravity’nin penceresi ve çalışan ajanlar etkilenmez.

**0.3.x’ten nasıl yükseltirim?**
0.3.x’te yerleşik güncelleyici yoktur: güncel bir sürümü bir kez bir [paketle](#seçenek-1-bir-paket-indirin-en-kolayı) veya [komut satırıyla](#seçenek-3-komut-satırı) kurun; sonraki sürümler uygulama içinde sunulur.

**macOS ve Linux’ta çalışıyor mu?**
Bu sistemlerde kurulur ve çalışır, yükleyici ile güncelleyici CI’da test edilir ve gelişmiş mod her ikisinde de tek tıkla açılır; ancak henüz bu sistemlerde gerçek bir Antigravity ile kullanılmadı ve tek tıkla hesap değiştirme orada deneyseldir. [Uyumluluk](docs/COMPATIBILITY.md) belgesine bakın — geri bildirimlerinizi bekliyoruz.

**Maliyetler neden "Tahmin" olarak işaretli?**
Antigravity maliyet bildirmez. ZeroG bunları sağlayıcıların yayımladığı fiyatlardan ve gerçek token sayılarından hesaplar, fiyat kaynağını ve dayanağını da belirtir.

**Bir şeyler ters gitti — şimdi ne yapmalıyım?**
[docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) belgesine bakın, ardından uygun şablonla bir [issue](https://github.com/swttttt/ZeroG-AGY-Toolkit/issues) açın ve Ayarlar → Tanılama → Tanılamayı dışa aktar ile oluşturduğunuz dosyayı ekleyin.

## Yol haritası

Sırada: macOS, Linux ve WSL2’de Antigravity ile çalıştırıp (hesap değiştirme ve gelişmiş mod dâhil) doğrulandı olarak işaretlemek, yeni Antigravity sürümlerine ayak uydurmak, çevirilerin anadili konuşanlarca gözden geçirilmesi. Değerlendirilenler: otomasyon kuralları, bir ağ tanılama raporu, yerel haftalık raporlar. Tamamı: [ROADMAP.md](ROADMAP.md).

## Katkıda bulunma

Katkılarınızı bekliyoruz! Lütfen önce [CONTRIBUTING.md](CONTRIBUTING.md) dosyasını ve [davranış kurallarını](CODE_OF_CONDUCT.md) okuyun.

```sh
pnpm install --frozen-lockfile
pnpm dev      # API 127.0.0.1:47810 + arayüz 127.0.0.1:47811 (Antigravity’nize salt okunur bağlantı)
pnpm check    # lint + tür denetimi + testler + derleme + duman testi
pnpm e2e      # uçtan uca güncelleme testi
```

## Lisans

[MIT](LICENSE) © ZeroG-AGY-Toolkit katkıcıları

## Teşekkürler

- [Google Antigravity](https://antigravity.google/) — ZeroG’nin iyileştirdiği ürün. Google ve Antigravity, Google LLC’nin ticari markalarıdır; ZeroG’nin Google ile bir bağlantısı yoktur.
- [agy-powertools](https://github.com/WhiteBr1ck/agy-powertools) — bu README’nin ve kurulum bölümünün yapısı ondan esinlenmiştir (onun kodlarından, komutlarından veya varlıklarından hiçbiri kullanılmamıştır).
- Açık kaynak bağımlılıkları: [React](https://react.dev/), [Vite](https://vite.dev/), [esbuild](https://esbuild.github.io/), [zod](https://zod.dev/), [Lucide](https://lucide.dev/), [Vitest](https://vitest.dev/), [TypeScript](https://www.typescriptlang.org/), [pnpm](https://pnpm.io/).
- Rozetler [Shields.io](https://shields.io/) tarafından sağlanır; davranış kuralları [Contributor Covenant](https://www.contributor-covenant.org/) metninden esinlenmiştir.
