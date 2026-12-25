# Copilot PRO — Otomatik güncelleme ve kod imzası

## 1) Bir kez yapılacak kurulum

1. Node.js 22.12 veya üstü gerekir (`node -v` ile bak). Proje klasöründe
   `npm install` çalıştır (`package-lock.json` içindeki sürümler kurulur).
2. GitHub'da **herkese açık** yeni bir repo aç: `copilot-pro-releases`.
   İçine kod koyma; bu repo yalnızca kurulum dosyalarını (Releases) taşır.
3. `package.json` içinde `build.publish` → `owner` alanındaki
   `GITHUB_KULLANICI_ADIN` yazısını kendi GitHub kullanıcı adınla değiştir.
   Bu alan doldurulmadan otomatik güncelleme kendini kapalı tutar (hata vermez).
4. GitHub → Settings → Developer settings → Personal access tokens →
   **Fine-grained token**: yalnızca `copilot-pro-releases` reposu, izin
   *Contents: Read and write*. Token'ı hiçbir dosyaya yazma.

`npm run verify` bütün testleri çalıştırır; hepsi geçerse telefon sürümünü
`dist-pwa` klasörüne derler. Hiçbir şey yayınlamaz.

## 2) Yeni sürüm yayınlamak

1. Sürümü yükselt: `npm version 1.4.1 --no-git-tag-version`
   (`package.json` ile `package-lock.json` birlikte değişir, commit atmaz).
2. PowerShell'de (token yalnızca bu pencerede geçerli olur). `npm run verify`
   hata verirse son komutu çalıştırma:

   ```powershell
   $env:GH_TOKEN = "github_pat_..."
   npm run verify
   npm run release
   ```

3. GitHub'daki `copilot-pro-releases` → Releases sayfasında sürüm görünür.
   Kurulu uygulamalar açılıştan ~20 sn sonra (sonra 6 saatte bir) yeni sürümü
   arka planda indirir. Dinleme açıkken yeni kontrol başlatmaz ve asla yeniden
   başlatmaz; uygulama kapanınca ya da Ayarlar → "Şimdi yeniden başlat" ile kurulur.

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

* **Yedekleme / Taşıma:** Kalıcı veriler `%APPDATA%\CopilotPRO-Data\database.json` içinde, API anahtarlarını çözen Windows DPAPI anahtarı ise `%APPDATA%\mulakat-asistani\Local State` içindedir ve Windows kullanıcı hesabına bağlıdır. Başka bir bilgisayara geçerken yalnızca `CopilotPRO-Data` kopyalanırsa API anahtarlarının Ayarlar'dan bir kez yeniden girilmesi gerekir.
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

## 7) Gemini model güncellemesi (uygulama içinde)

Ayarlar açıldığında (en çok 6 saatte bir) anahtarının erişebildiği modeller
listelenir. Daha yeni **kararlı** bir Flash sürümü varsa model kutusunun altında
"Güncel Modele Geç" çıkar: tıklayınca model kısa bir istekle doğrulanır, sonra
kaydedilir; "Önceki modele dön" ile geri alınabilir. Aktif model Google
tarafından kaldırılırsa (404 / "no longer available") uygulama listedeki en
güncel kararlı Flash modelini doğrulayıp otomatik geçer ve bildirim gösterir.
Bunların dışında model kendiliğinden değişmez.
