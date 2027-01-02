# Copilot PRO — Otomatik güncelleme ve kod imzası

## 1) Bir kez yapılacak kurulum

1. Node.js 22.12 veya üstü gerekir (`node -v` ile bak). Proje klasöründe
   `npm install` çalıştır (`package-lock.json` içindeki sürümler kurulur).
2. Yayın yeri `package.json` → `build.publish` içinde ayarlıdır:
   `Ahmettas211321312/mulakat-asistani`. Kurulu uygulama güncellemeyi bu
   reponun **Releases** sayfasından arar. Repo gizliyse (private) kurulu
   uygulama sürümleri göremez: güncelleme "Sürüm bulunamadı" der, uygulama
   çalışmaya devam eder. Otomatik güncelleme için repo herkese açık olmalı
   ya da sürümler ayrı, herkese açık bir repoda yayınlanmalıdır.
3. `owner` alanı `GITHUB_KULLANICI_ADIN` yer tutucusuna döndürülürse otomatik
   güncelleme kendini kapalı tutar (hata vermez). Geliştirme modunda
   (`npm start`) güncelleme hiçbir zaman çalışmaz; Ayarlar'da "Geliştirme
   modunda çalışıyorsunuz" yazar.
4. Elle yayın (aşağıdaki 2. bölüm) için GitHub → Settings → Developer settings →
   Personal access tokens → **Fine-grained token**: yalnızca `mulakat-asistani`
   reposu, izin *Contents: Read and write*. Token'ı hiçbir dosyaya yazma.
   Otomatik yayında (2a) token gerekmez.

`npm run verify` bütün testleri çalıştırır; hepsi geçerse telefon sürümünü
`dist-pwa` klasörüne derler. Hiçbir şey yayınlamaz.

## 2a) Otomatik derleme ve yayın (GitHub Actions)

İş akışının asıl kopyası `scripts\ci\windows-build.yml` dosyasıdır. GitHub onu
yalnız `.github\workflows` klasöründe görür; depoya ilk gönderimden önce bir kez kopyala:

```powershell
New-Item -ItemType Directory -Force .github\workflows | Out-Null
Copy-Item scripts\ci\windows-build.yml .github\workflows\windows-build.yml
```

`npm test` iki kopyanın aynı olduğunu denetler.

`.github/workflows/windows-build.yml` her gönderimde `windows-latest` üzerinde
`npm test`, `npm run build:pwa`, pencere testleri (`npm run test:e2e`) ve
`npm run dist` çalıştırır; Setup `.exe` dosyasını iş çıktısı (artifact) olarak
yükler. `npm run dist:dogrula` kurulumun içindeki `app.asar` dosyasını
kaynaklarla karşılaştırır; eski ya da eksik dosya varsa iş durur.

Sürüm yayınlamak için: `npm version 1.4.1 --no-git-tag-version`, değişikliği
gönder, sonra aynı numarayla etiket at (`git tag v1.4.1 && git push origin v1.4.1`).
Etiket `package.json` sürümüyle aynı değilse iş durur. Testler geçerse dosyalar
güncelleyicinin beklediği adlarla GitHub Release olarak yayınlanır.

## 2) Yeni sürüm yayınlamak (elle)

1. Sürümü yükselt: `npm version 1.4.1 --no-git-tag-version`
   (`package.json` ile `package-lock.json` birlikte değişir, commit atmaz).
2. PowerShell'de (token yalnızca bu pencerede geçerli olur). `npm run verify`
   hata verirse son komutu çalıştırma:

   ```powershell
   $env:GH_TOKEN = "github_pat_..."
   npm run verify
   npm run release
   ```

3. GitHub'daki `mulakat-asistani` → Releases sayfasında sürüm görünür.
   Kurulu uygulamalar açılıştan ~20 sn sonra (sonra 6 saatte bir) yeni sürümü
   arka planda indirir. Dinleme açıkken yeni kontrol başlatmaz ve asla yeniden
   başlatmaz; uygulama kapanınca ya da Ayarlar → "Yeniden Başlat ve Kur" ile kurulur.

Yalnızca kendin için kurulum dosyası üretmek istersen `npm run dist` yeterli
(hiçbir şey yayınlamaz).

## 3) Kod imzası (Windows "bilinmeyen yayıncı" uyarısı)

İmza için bir kod imzalama sertifikası satın alınması gerekir (ör. OV/EV
Code Signing; yıllık ücretli). Sertifika olmadan uygulama çalışır, yalnızca
kurulumda SmartScreen uyarısı görünür ("Ek bilgi → Yine de çalıştır").

Sertifika (.pfx) aldığında kodda değişiklik gerekmez; derlemeden önce:

```powershell
$env:CSC_LINK = "C:\guvenli\yol\sertifika.pfx"
$env:CSC_KEY_PASSWORD = "sertifika-sifresi"
npm run release
```

electron-builder bu iki ortam değişkenini görünce kurulum dosyasını otomatik
imzalar. Sertifika dosyasını ve şifresini proje klasörüne veya Git'e koyma.

## 4) Simge

`build/icon.ico` (16–256 px) kurulum dosyası, masaüstü kısayolu ve Başlat
menüsünde kullanılır. Değiştirmek istersen aynı adla yeni bir .ico koyman yeterli.

## 5) Yedekleme ve İmzasız Güncelleme Notu

* **Yedekleme / Taşıma:** Kalıcı veriler `%APPDATA%\CopilotPRO-Data\database.json` içinde, API anahtarlarını çözen Windows DPAPI anahtarı ise `%APPDATA%\mulakat-asistani\Local State` içindedir ve Windows kullanıcı hesabına bağlıdır. Başka bir bilgisayara geçerken yalnızca `CopilotPRO-Data` kopyalanırsa API anahtarlarının Ayarlar'dan bir kez yeniden girilmesi gerekir. Onayladığın vergi, SGK ve VUK tutarları `%APPDATA%\mulakat-asistani\mevzuat-override.json` dosyasındadır: onu da yeni bilgisayarda aynı yere kopyala ya da orada Güncellemeleri Denetle'yi yeniden çalıştır.
* **Kayıt kontrolü:** Ayarlar'da Kaydet'e basınca dosyanın diske yazılıp yazılmadığı kontrol edilir. Yazılamazsa uygulama uyarır; değişiklik o oturumda geçerli kalır ve kayıt yeniden denenir. Telefon sürümünde API anahtarları diske hiç yazılmaz, sayfa yenilenince yeniden girilir.
* **İmzasız Otomatik Güncelleme:** Kod imzalama sertifikası (`CSC_LINK`) olmadan GitHub üzerinden otomatik güncelleme açılırsa Windows SmartScreen sessiz kurulumu engelleyebilir; sertifika yoksa yeni sürümü kurulum `.exe` dosyasıyla güncellemek daha güvenlidir.

## 6) Electron / electron-builder güvenli güncelleme

Uygulamayı kapat, proje klasöründe PowerShell aç:

```powershell
npm run guncelle -- --kontrol     # yalnızca rapor: hangi sürüm var, hiçbir şey değişmez
npm run guncelle                  # uygula + npm test + testler yeni Electron'un Node'unda
npm run guncelle -- --dist        # testler geçerse kurulum dosyasını da üret
npm run guncelle -- --ayni-major  # ana sürümü değiştirmeden (ör. electron 45.x içinde) güncelle
```

Herhangi bir adım hata verirse `package.json` ve `package-lock.json` otomatik
olarak eski hâline yazılır ve `npm ci` ile `node_modules` geri kurulur.
`npm ci` de tamamlanamazsa yedekler `package.json.bak` / `package-lock.json.bak`
olarak kalır; uygulamayı kapatıp `npm ci` komutunu elle çalıştırman yeterli.
Sonra iki `.bak` dosyasını başka bir klasöre taşı: güncelleyici eski yedeğin
üzerine yazmaz, onlar durdukça yeni güncelleme başlatmaz.
Ana sürüm atlamalarında (ör. Electron 45 → 46) testler geçse bile uygulamayı
bir kez açıp Dinle / Ayarlar ekranlarını kontrol etmen önerilir.

## 7) Tek tıkla denetim: Ayarlar → Güncellemeler → "Güncellemeleri Denetle"

Düğme iki şeyi birlikte denetler. Dinleme açıkken çalışmaz; görüşme başlarsa mevzuat denetimi durur.

* **Uygulama sürümü:** Yeni sürüm varsa sürüm notu ve indirme yüzdesi görünür, inince **Yeniden Başlat ve Kur** çıkar. Electron ve npm paketleri kullanıcıya yalnız yeni uygulama sürümünün içinde gelir (6. bölüm geliştirici içindir). Gemini ve Deepgram için ayrı bir SDK yoktur; ikisine doğrudan bağlanılır.
* **Vergi, SGK ve VUK tutarları:** Ayarlar'daki Gemini anahtarıyla Google aramalı üç istek gönderilir. Bulunan her fark "Mevcut → Yeni" ve resmî kaynağıyla listelenir. **Hiçbir tutar kendiliğinden değişmez:** yalnız işaretleyip **Onayla ve Uygula** dediğin satırlar yazılır. Kuşkulu satır işaretsiz gelir ve nedeni altında yazar: değer resmî sayfanın metninde bulunamadı, kaynak PDF, yürürlük günü 2027'den önce ya da yayım gününe benziyor, tutar önceki bir yılınkiyle aynı, uygulamaya işlenmiş resmî değerle ya da brüt ücretten yapılan hesapla çelişiyor ya da olağan dışı değişiyor. Böyle bir satırı kaynağını açıp görmeden onaylama.

Onaylanan tutarlar `%APPDATA%\mulakat-asistani\mevzuat-override.json` dosyasında durur (kurulu uygulamanın kendi dosyaları salt okunurdur) ve her açılışta uygulamayla gelen tablonun üzerine birleşir:

* Dosyada tek bir geçersiz kayıt bile varsa (sayı yerine metin, mantıksız tutar, eksik kaynak) dosyanın tamamı yok sayılır; Ayarlar nedenini yazar.
* Uygulamanın yeni sürümü bir kalemi kendisi güncellediyse o kalemin eski onayı kullanılmaz; onayın uygulamanın tablosundan daha yeniyse Ayarlar yeniden denetlemeni ister.
* Bir satırı onaylamak yalnız gösterdiği günleri değiştirir. Önceden onayladığın başka bir değer o günlerin bir bölümünde ya da hemen sonrasında geçerliyse satırda yazar.
* Değeri aynı kalıp süresi uzatılan kalem de öneri olarak gelir. Süresi kısaltılan kalem yalnız bildirilir, buradan uygulanamaz.
* **Varsayılana Sıfırla** dosyayı siler; uygulamayla gelen tutarlara dönülür. Onay da sıfırlama da uygulamayı yeniden yükler. O oturumda bir panelde çalıştıysan ya da açık işin varsa (yüklü mizan, Stüdyo sonucu, yarım form, ekrandaki rapor, yarım cevap düzeltmesi) işin silinmesin diye yükleme yapılmaz; hazır olunca **Şimdi Yenile**'ye basarsın.
* KDV oranları, binek gider kısıtı (%30), SGK teşvik puanları ve kural metinleri bu yolla değişmez: fiş şablonları bunlara göre yazılıdır, yeni sürüm gerekir.
* Yıl içinde başlayan değişiklik bordro, teklif, tazminat ve amortisman şablonlarına yansımaz; bunlar 1 Ocak değerini kullanır. Hazır cevap metinleri de değişmez; onlar için "Mevzuatı Kontrol Et" düğmesi vardır.
* Telefon sürümünde bu bölüm yoktur; orada uygulamayla gelen tablo geçerlidir.

## 8) Gemini model güncellemesi (uygulama içinde)

Ayarlar açıldığında (en çok 6 saatte bir) anahtarının erişebildiği modeller
listelenir. Daha yeni **kararlı** bir Flash sürümü varsa model kutusunun altında
"Güncel Modele Geç" çıkar: tıklayınca model kısa bir istekle doğrulanır, sonra
kaydedilir; "Önceki modele dön" ile geri alınabilir. Aktif model Google
tarafından kaldırılırsa (404 / "no longer available") uygulama listedeki en
güncel kararlı Flash modelini doğrulayıp otomatik geçer ve bildirim gösterir.
Bunların dışında model kendiliğinden değişmez.
