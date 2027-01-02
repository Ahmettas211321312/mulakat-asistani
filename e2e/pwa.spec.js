'use strict';
/* ============================================================
 * Telefon (PWA) uçtan uca testleri:  npm run test:e2e  (masaüstü testleriyle birlikte çalışır)
 * - Derlenmiş PWA (scripts/build-pwa.js, geçici klasöre) gerçek Chromium'da telefon ölçüsünde açılır: 412 × 915, dokunmatik, kaba işaretçi.
 *   Kabuk e2e/pwa-kabuk.js'tir: preload yoktur, window.copilot'u telefondaki gibi pwa/kopru.js kurar; depo tarayıcının localStorage'ıdır;
 *   indirilen dosyalar (Excel, takvim) test klasörüne düşer ve oradan okunur. Ek tarayıcı indirmek gerekmez (Electron'un Chromium'u).
 * - Her test taze profille başlar; internet kapalıdır (Gemini ısınma isteği bu yüzden düşer: beklenen tek ağ hatası odur).
 * - Sayfada ya da kabukta çıkan başka her hata o anki testi düşürür. Düşen testin ekran görüntüsü test-results/ içine yazılır.
 * Ses tanıma telefonda Google'ın hizmetidir; testte yerine sahte tanıyıcı konur ve söz elle verilir.
 * ============================================================ */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { test: temel, expect, _electron } = require('playwright/test');
const ExcelJS = require('exceljs');

const KOK = path.join(__dirname, '..'); const EN = 412; const BOY = 915;
const bekle = (ms) => new Promise((r) => setTimeout(r, ms));
const gecici = (onEk) => fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), onEk));
const sil = (klasor) => { try { fs.rmSync(klasor, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch (e) { console.warn(`Geçici klasör silinemedi: ${klasor} (${e.code})`); } };
// Sahte ses tanıyıcı: mobil.js "new SpeechRecognition()" der; test son örneğe onresult ile söz verir
const SAHTE_SES = () => { window.__ses = []; window.webkitSpeechRecognition = class { constructor() { window.__ses.push(this); } start() { this.basladi = true; } abort() { if (this.onend) this.onend(); } stop() { this.abort(); } }; window.SpeechRecognition = window.webkitSpeechRecognition; };
// Pano: sayfanın kopyaladığı metin kaydedilir (window.__pano). İşletim sisteminin panosuna yalnız pencere odaktayken yazılabilir; o yüzden ayrıca ve yalnız o zaman sınanır
const PANO_IZI = () => { window.__pano = null; const c = navigator.clipboard; if (c && typeof c.writeText === 'function') { const asil = c.writeText.bind(c); c.writeText = (t) => { window.__pano = String(t); return asil(t); }; } };
const BEKLENEN_AG_HATASI = (m) => /^Failed to load resource/.test(m.text()) && /^https:\/\/generativelanguage\.googleapis\.com\//.test(m.location().url || ''); // internet kapalı: Gemini ısınma isteği

const test = temel.extend({
  // PWA her işçi için bir kez, geçici klasöre derlenir: projedeki dist-pwa/ klasörüne dokunulmaz
  derleme: [async ({}, use) => { const out = gecici('copilot-e2e-pwa-'); const r = require('../scripts/build-pwa.js').build({ out }); await use(r); sil(out); }, { scope: 'worker' }],
  tel: async ({ derleme }, use, bilgi) => {
    const profil = gecici('copilot-e2e-'); const indir = path.join(profil, 'indirilen'); fs.mkdirSync(indir); const hatalar = []; let app; let anaPid;
    try {
      app = await _electron.launch({ cwd: KOK, args: [path.join(__dirname, 'pwa-kabuk.js')], env: { ...process.env, COPILOT_E2E_PROFIL: profil, COPILOT_PWA_KOK: derleme.out, COPILOT_PWA_INDIR: indir }, timeout: 60000 });
      app.on('console', (m) => { if (m.type() === 'error') hatalar.push(`kabuk: ${m.text()}`); }); anaPid = await app.evaluate(() => process.pid);
      const pencere = await app.firstWindow(); const baglam = pencere.context();
      pencere.on('pageerror', (e) => hatalar.push(`sayfa hatası: ${e.stack || e.message}`)); pencere.on('console', (m) => { if (m.type() === 'error' && !BEKLENEN_AG_HATASI(m)) hatalar.push(`konsol: ${m.text()} @ ${m.location().url || ''}`); });
      await baglam.addInitScript(SAHTE_SES); await baglam.addInitScript(PANO_IZI); const cdp = await baglam.newCDPSession(pencere);
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: EN, height: BOY, deviceScaleFactor: 2, mobile: true }); await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
      const adres = await app.evaluate(() => globalThis.pwa.adres); await pencere.goto(adres); await expect(pencere.locator('html')).toHaveClass(/\bpwa\b/); await expect(pencere.locator('#menuBtn')).toBeVisible();

      await use({ app, pencere, cdp, hatalar, profil, indir, adres, derleme, gorulen: new Set() });

      if (bilgi.status !== bilgi.expectedStatus) { const dosya = path.join(profil, 'telefon.png'); await pencere.screenshot({ path: dosya }).then(() => bilgi.attach('ekran görüntüsü', { path: dosya })).catch(() => {}); }
    } finally {
      const kapandi = !app || await Promise.race([app.close().then(() => true, () => true), bekle(10000)]);
      if (!kapandi) try { process.kill(anaPid); } catch { /* bu arada kapanmış */ }
      sil(profil);
    }
  }
});
test.afterEach(async ({ tel }) => { expect(tel.hatalar, 'beklenmeyen konsol, sayfa ya da kabuk hatası').toEqual([]); });

/* ---------- Yardımcılar ---------- */
const gunIso = (fark = 0) => new Date(Date.now() + 3 * 3600000 + fark * 86400000).toISOString().slice(0, 10); // Türkiye saatiyle gün
const trTarih = (iso) => iso.split('-').reverse().join('.');
const dugme = (kutu, ad) => kutu.getByRole('button', { name: ad, exact: true });
const kutucuk = (kutu, ad) => kutu.locator('.st-ozet > div').filter({ hasText: new RegExp(`^${ad}`) }).locator('b'); // özet kutusundaki değer
const alanDoldur = async (kutu, etiket, deger) => { const i = kutu.locator('label', { hasText: etiket }).locator('input, textarea').first(); await i.fill(deger); await i.press('Tab'); };
const XLSX_TUR = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const dosyaSec = async (pencere, d, ad, icerik) => { const [secici] = await Promise.all([pencere.waitForEvent('filechooser'), d.click()]); await secici.setFiles({ name: ad, mimeType: /\.xlsx$/.test(ad) ? XLSX_TUR : 'text/csv', buffer: Buffer.isBuffer(icerik) ? icerik : Buffer.from(icerik) }); };
const depo = (pencere, anahtar) => pencere.evaluate((k) => { const v = localStorage.getItem(`copilotpro:${k}`); return v === null ? null : JSON.parse(v); }, anahtar); // telefonun kalıcı deposu
const komut = (pencere, soz) => pencere.evaluate((m) => window.sesliKomutYaz(m), soz); // Komut Ara'ya yazılan sözle aynı yol
// Sayfanın son kopyaladığı metin (satır sonları \n). Pencere odaktaysa işletim sisteminin panosunda da aynı metin beklenir
const kopyalanan = async (tel) => {
  const duz = (x) => String(x).replace(/\r\n/g, '\n'); await expect.poll(() => tel.pencere.evaluate(() => window.__pano), { message: 'sayfa metni kopyaladı' }).not.toBeNull(); const m = duz(await tel.pencere.evaluate(() => { const x = window.__pano; window.__pano = null; return x; }));
  if (await tel.pencere.evaluate(() => document.hasFocus())) await expect.poll(async () => duz(await tel.app.evaluate(({ clipboard }) => clipboard.readText())), { message: 'metin işletim sisteminin panosunda' }).toBe(m);
  return m;
};
const tasma = (pencere) => pencere.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - innerWidth); // > 0: sayfa yana kayıyor
const paletAc = async (pencere) => { await pencere.locator('#paletBtn').click(); await expect(pencere.locator('#paletKutu')).toBeVisible(); };
// İndirme bitene kadar bekler → dosyanın test klasöründeki yolu. Kabuk dosyayı sıra numarasıyla yazar (indirilen-1.xlsx): dosya uzantısı ve
// sırasıyla bulunur; adın doğruluğu uygulamanın kendi bildiriminden sınanır ("İndirilenler’e kaydedildi: ...")
const indirilen = async (tel, uzanti) => { let ad = ''; await expect.poll(async () => { ad = (await tel.app.evaluate(() => globalThis.pwa.indirilen.filter((x) => x.sonuc === 'completed').map((x) => x.ad))).find((x) => x.endsWith(uzanti) && !tel.gorulen.has(x)) || ''; return ad; }, { message: `${uzanti} dosyası indirildi` }).not.toBe(''); tel.gorulen.add(ad); return path.join(tel.indir, ad); };
const kitapAc = async (dosya) => { const w = new ExcelJS.Workbook(); await w.xlsx.readFile(dosya); return w; };
const MIZAN = ['Hesap Kodu;Hesap Adı;Borç;Alacak', '100;Kasa;50000;0', '102;Bankalar;350000;0', '120;Alıcılar;400000;0', '153;Ticari Mallar;300000;0', '191;İndirilecek KDV;20000;0', '253;Tesis Makine ve Cihazlar;600000;0', '257;Birikmiş Amortismanlar;0;120000', '300;Banka Kredileri;0;200000', '320;Satıcılar;0;250000', '360;Ödenecek Vergi ve Fonlar;0;30000', '400;Banka Kredileri;0;150000',
  '500;Sermaye;0;500000', '570;Geçmiş Yıllar Kârları;0;100000', '600;Yurtiçi Satışlar;0;2000000', '610;Satıştan İadeler;50000;0', '621;Satılan Ticari Mallar Maliyeti;1200000;0', '632;Genel Yönetim Giderleri;150000;0', '642;Faiz Gelirleri;0;10000', '660;Kısa Vadeli Borçlanma Giderleri;40000;0', '770;Genel Yönetim Giderleri;200000;0'].join('\n'); // borç = alacak = 3.360.000
const ALT_SEKMELER = { prova: ['basvuru', 'teklif', 'kart'], studyo: ['hesaplayici', 'nakit', 'yaslandirma', 'asistan'], beyan: ['mutabakat', 'sozlesme', 'mizanfark', 'malitablo'], masraf: ['xml', 'banka'], mevzuat: ['takvim', 'kapanis', 'mukellef', 'ajanda'] };

/* ---------- Kabuk ---------- */
test('Telefon kabuğu: PWA telefon ölçüsünde açılır; service worker kabuğun tamamını önbelleğe alır; bütün paneller ve alt sekmeler yana taşmadan açılır', async ({ tel: { pencere, cdp, derleme } }) => {
  await test.step('Açılış: telefon görünümü, köprü pwa/kopru.js, sürüm derlemeden', async () => {
    expect(await pencere.evaluate(() => ({ en: innerWidth, boy: innerHeight, kaba: matchMedia('(pointer: coarse)').matches, dokunma: 'ontouchstart' in window, mobil: window.copilot.mobil === true, masaustu: typeof window.electronAPI, surum: document.querySelector('meta[name="application-version"]').content })))
      .toEqual({ en: EN, boy: BOY, kaba: true, dokunma: true, mobil: true, masaustu: 'undefined', surum: require('../package.json').version });
    for (const id of ['canliBtn', 'provaBtn', 'studyoBtn', 'beyanBtn', 'masrafBtn', 'mevzuatBtn', 'menuBtn', 'paletBtn', 'pwaTtsBtn', 'pwaVoiceCmdBtn', 'settingsBtn']) await expect(pencere.locator(`#${id}`), id).toBeVisible();
    await expect(pencere.locator('#canliBtn')).toHaveAttribute('aria-pressed', 'true'); expect(await tasma(pencere), 'ana ekran yana taşmaz').toBeLessThanOrEqual(0);
    expect(await pencere.evaluate(() => [typeof window.MIZANFARK, typeof window.MALITABLO, window.TEMBEL.hazir('beyan'), window.TEMBEL.hazir('masraf')]), 'tembel gruplar açılışta inmez').toEqual(['undefined', 'undefined', false, false]);
  });
  await test.step('Service worker: sayfayı denetler; kabuk listesinin tamamı (tembel modüller ve Excel bileşeni dahil) önbellekte', async () => {
    await expect.poll(() => pencere.evaluate(() => navigator.serviceWorker.ready.then((r) => !!r.active && r.active.state === 'activated' && !!navigator.serviceWorker.controller)), { message: 'service worker etkin ve sayfayı denetliyor' }).toBe(true);
    const onbellek = await pencere.evaluate(async () => { const adlar = await caches.keys(); const c = await caches.open(adlar[0]); return { adlar, yollar: (await c.keys()).map((r) => new URL(r.url).pathname).sort() }; });
    expect(onbellek.adlar).toEqual([`copilotpro-kabuk-${derleme.surum}`]); expect(onbellek.yollar).toEqual(derleme.shell.map((p) => p.slice(1)).sort());
    for (const yol of ['/', '/renderer/app.js', '/renderer/palet.js', '/renderer/mali_tablo.js', '/renderer/mizan_fark.js', '/pwa/kopru.js', '/pwa/mobil.js', '/vendor/exceljs.min.js', '/manifest.webmanifest']) expect(onbellek.yollar, yol).toContain(yol);
  });
  await test.step('Paneller ve alt sekmeler: her biri açılır, bölümü görünür, sayfa yana kaymaz', async () => {
    const paneller = await pencere.evaluate(() => window.MODUL.PANEL);
    for (const [ad, altlar] of Object.entries(ALT_SEKMELER)) {
      await pencere.locator(`#${ad}Btn`).click(); await expect(pencere.locator(`#${paneller[ad][0]}`), ad).toBeVisible();
      await expect(pencere.locator('#menuBtn'), 'panel açıkken ☰ menüsü yok').toBeHidden(); for (const id of ['paletBtn', 'pwaVoiceCmdBtn', 'settingsBtn']) await expect(pencere.locator(`#${id}`), `${ad}: başlıktaki ${id} her panelde erişilir`).toBeVisible();
      await expect.poll(() => pencere.evaluate((p) => [...document.querySelectorAll(`#${p} [id^="alt_"]`)].filter((b) => b.offsetParent).map((b) => b.id.slice(4)), paneller[ad][0]), { message: `${ad} alt sekmeleri` }).toEqual([ad, ...altlar]);
      expect(await tasma(pencere), `${ad} ana görünüm`).toBeLessThanOrEqual(0);
      for (const alt of altlar) {
        await pencere.locator(`#alt_${alt}`).click(); const bolum = pencere.locator(`#bolum_${alt}`); await expect(bolum, alt).toBeVisible(); expect(await tasma(pencere), `${ad} → ${alt}`).toBeLessThanOrEqual(0);
        const k = await bolum.boundingBox(); expect(k.x >= 0 && k.x + k.width <= EN + 0.5, `${alt} bölümü ekranın içinde`).toBe(true);
      }
    }
    await pencere.locator('#canliBtn').click(); await expect(pencere.locator('#canliBtn')).toHaveAttribute('aria-pressed', 'true');
  });
  await test.step('Dar telefon (360 px): başlıktaki beş düğme ve mod seçici ekranın içinde, sayfa yana kaymaz', async () => {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 360, height: 740, deviceScaleFactor: 3, mobile: true }); await expect.poll(() => pencere.evaluate(() => innerWidth)).toBe(360); expect(await tasma(pencere)).toBeLessThanOrEqual(0);
    for (const id of ['paletBtn', 'pwaTtsBtn', 'pwaVoiceCmdBtn', 'settingsBtn', 'canliBtn', 'mevzuatBtn', 'menuBtn']) { const k = await pencere.locator(`#${id}`).boundingBox(); expect(k && k.x >= 0 && k.x + k.width <= 360.5 && k.width >= 30 && k.height >= 30, `${id} 360 px'te ekranın içinde ve dokunulabilir`).toBe(true); }
    await pencere.locator('#paletBtn').click(); const k = await pencere.locator('#paletKutu').boundingBox(); expect(k.x >= 0 && k.x + k.width <= 360, 'palet 360 px ekrana sığar').toBe(true); await pencere.keyboard.press('Escape'); await expect(pencere.locator('#paletKutu')).toBeHidden();
  });
});

/* ---------- Komut Ara ---------- */
test('Telefonda Komut Ara: başlıktaki düğmeyle her panelden açılır ve ekrana sığar; yazılan ya da dokunulan komut çalışır; telefonda olmayan komut listelenmez; silen komut onay ister', async ({ tel: { pencere } }) => {
  const kutu = pencere.locator('#paletKutu'); const girdi = pencere.locator('#paletGirdi'); const satir = kutu.locator('.pl-satir'); const bildirim = pencere.locator('#toastBar'); const kart = pencere.locator('#sesliKart'); const kartSay = () => pencere.locator('#answerBox .qa-card').count();
  await test.step('Başlıktaki düğme: açık ☰ menüsü kapanır, kutu ekranın içinde, odak arama kutusunda', async () => {
    await expect(pencere.locator('#paletBtn')).toHaveAttribute('aria-label', 'Komut ara'); await pencere.locator('#menuBtn').click(); await expect(pencere.locator('html')).toHaveClass(/\bmenu-acik\b/);
    await pencere.locator('#paletBtn').click(); await expect(kutu).toBeVisible(); await expect(pencere.locator('html')).not.toHaveClass(/\bmenu-acik\b/); await expect(girdi).toBeFocused(); await expect(satir).toHaveCount(12);
    const k = await kutu.boundingBox(); expect(k.x >= 0 && k.x + k.width <= EN && k.y >= 0 && k.y + k.height <= BOY, 'kutu ekranın içinde').toBe(true); expect(await tasma(pencere)).toBeLessThanOrEqual(0);
  });
  await test.step('Arama ve Enter; son kullanılan telefonda saklanır; satıra dokunmak da çalıştırır', async () => {
    await girdi.fill('opaklık'); await expect(kutu, 'pencere opaklığı telefonda yok').not.toContainText('Opaklığı');
    await girdi.fill('nakit akisi'); await expect(satir.first()).toContainText('Nakit akışını göster'); await pencere.keyboard.press('Enter'); await expect(kutu).toBeHidden(); await expect(pencere.locator('#bolum_nakit')).toBeVisible(); await expect(bildirim).toContainText('Nakit Akışı açıldı');
    await expect.poll(() => depo(pencere, 'paletSon')).toEqual(['Nakit akışını göster']);
    // Panel açıkken ☰ menüsü yoktur: palet yine başlıktan açılır (Stüdyo → Nakit Akışı içinden Mevzuat → Ajanda'ya)
    await expect(pencere.locator('#menuBtn')).toBeHidden(); await paletAc(pencere); await expect(satir.first()).toContainText('son kullanılan'); await girdi.fill('ajanda'); await satir.first().click(); await expect(kutu).toBeHidden(); await expect(pencere.locator('#bolum_ajanda')).toBeVisible();
  });
  await test.step('Silen komut onay kartı açar; vazgeçince hiçbir şey silinmez, "onayla" yazınca silinir', async () => {
    await pencere.locator('#canliBtn').click(); await pencere.evaluate(() => showCard('Soru bir', 'Cevap bir', 'tech', 'TEKNİK', 'full')); expect(await kartSay()).toBe(1); // eslint-disable-line no-undef
    await paletAc(pencere); await girdi.fill('sohbeti temizle'); await pencere.keyboard.press('Enter'); await expect(kart).toBeVisible(); const k = await kart.boundingBox(); expect(k.x >= 0 && k.x + k.width <= EN, 'onay kartı ekranın içinde').toBe(true); expect(await kartSay(), 'onaysız silinmez').toBe(1);
    await kart.getByText('Vazgeç').click(); await expect(kart).toBeHidden(); expect(await kartSay()).toBe(1);
    await paletAc(pencere); await girdi.fill('sohbeti temizle'); await pencere.keyboard.press('Enter'); await expect(kart).toBeVisible(); await paletAc(pencere); await girdi.fill('onayla'); await pencere.keyboard.press('Enter'); await expect.poll(kartSay).toBe(0);
  });
});

/* ---------- Ajanda ve Kartlar ---------- */
test('Telefonda Ajanda ve Kartlar: takvim dosyası telefona iner ve geçerlidir; kart ilerlemesi ve kendi kartı sayfa yenilenince yerinde', async ({ tel }) => {
  const { pencere } = tel; const bildirim = pencere.locator('#toastBar'); const duz = (t) => t.replace(/-/g, '');
  await test.step('Ajanda: görüşme listede; .ics İndirilenler’e iner, tam gün olay ve hatırlatma taşır', async () => {
    await pencere.evaluate((t) => { store.set('basvurular', [{ id: 'b1', sirket: 'Setur', pozisyon: 'Muhasebe Uzmanı', asama: 'teknik', tarih: t, ts: 1 }]); }, gunIso(3)); // eslint-disable-line no-undef
    await komut(pencere, 'ajandayı aç'); const a = pencere.locator('#bolum_ajanda'); await expect(a).toBeVisible(); await expect(a.locator('.aj-kalem', { hasText: 'Teknik görüşme: Setur' })).toContainText('Muhasebe Uzmanı'); expect(await tasma(pencere)).toBeLessThanOrEqual(0);
    await dugme(a, 'Takvim Dosyası (.ics)').click(); await expect(bildirim).toContainText('İndirilenler’e kaydedildi: CopilotPRO Ajanda'); const ham = fs.readFileSync(await indirilen(tel, '.ics'), 'utf8');
    expect(ham.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n') && ham.endsWith('END:VCALENDAR\r\n')).toBe(true); const m = ham.replace(/\r\n /g, '');
    expect(m).toContain(`UID:b:b1@copilotpro.local\r\n`); expect(m).toContain(`DTSTART;VALUE=DATE:${duz(gunIso(3))}\r\nDTEND;VALUE=DATE:${duz(gunIso(4))}\r\nSUMMARY:Teknik görüşme: Setur\r\n`); expect(m).toContain('TRIGGER:-PT15H');
  });
  await test.step('Kartlar: puan telefonun deposuna yazılır; kendi kartı eklenir', async () => {
    await komut(pencere, 'terim kartlarını aç'); const k = pencere.locator('#bolum_kart'); await expect(k).toBeVisible(); await expect(kutucuk(k, 'Bugün sorulacak')).toHaveText('10'); expect(await tasma(pencere)).toBeLessThanOrEqual(0);
    await dugme(k, 'Arka Yüzü Göster').click(); await expect(k.locator('.kt-arka')).toBeVisible(); await dugme(k, 'Bildim').click(); await expect(kutucuk(k, 'Bugün sorulacak')).toHaveText('9');
    const ilerleme = await depo(pencere, 'kartIlerleme'); expect(Object.keys(ilerleme)).toHaveLength(1); expect(Object.values(ilerleme)[0]).toMatchObject({ k: 1, son: gunIso(1), n: 1 });
    await dugme(k, 'Kart Ekle').click(); await alanDoldur(k, 'Ön yüz', 'Şerefiye nedir?'); await alanDoldur(k, 'Arka yüz', 'Satın alma bedelinin net varlıkların gerçeğe uygun değerini aşan kısmı.'); await dugme(k, 'Kartı Kaydet').click(); await expect(bildirim).toContainText('Kart kaydedildi');
    expect((await depo(pencere, 'kartlar')).map((x) => x.on)).toEqual(['Şerefiye nedir?']);
  });
  await test.step('Sayfa yenilenince (uygulama yeniden açılınca) kayıtlar yerinde', async () => {
    await pencere.reload(); await expect(pencere.locator('#menuBtn')).toBeVisible(); await komut(pencere, 'terim kartlarını aç'); const k = pencere.locator('#bolum_kart'); await expect(k).toBeVisible();
    await expect(k.locator('.kt-on'), 'son seçilen deste: kendi kartlarım').toHaveText('Şerefiye nedir?'); await k.locator('label', { hasText: 'Deste' }).locator('select').selectOption('terim'); await expect(kutucuk(k, 'Bugün sorulacak')).toHaveText('9'); await expect(kutucuk(k, 'Bugün çalışılan')).toHaveText('1');
    await komut(pencere, 'ajandayı aç'); await expect(pencere.locator('#bolum_ajanda')).toContainText('Teknik görüşme: Setur');
  });
  await test.step('Zayıf konular destesi: telefondaki prova kayıtlarından kendiliğinden kurulur; uzun arka yüz kutusunda kayar, sayfa taşmaz; ilerleme yenilemeden sonra yerinde', async () => {
    const GUN = 86400000; await pencere.evaluate((G) => { const t = Date.now(); store.set('provaHistory', [['kdv1', 50, 3], ['kdv1', 60, 2], ['kur', 75, 2], ['kur', 80, 1], ['tfrs16', 95, 1]].map(([id, score, g]) => ({ id, score, pass: score >= 70, ts: t - g * G }))); }, GUN); // eslint-disable-line no-undef
    await komut(pencere, 'zayıf konu kartlarını aç'); const k = pencere.locator('#bolum_kart'); await expect(k).toBeVisible(); await expect(bildirim).toContainText('Zayıf konular (prova): bugün 2 kart.'); await expect(k.locator('#kartDesteSec')).toHaveValue('zayif');
    await expect(k.locator('.kt-on')).toHaveText('KDV-1 beyannamesi ne zaman verilir ve hangi hesaplar kullanılır?'); await expect(k.locator('.kt-ust')).toContainText('KDV-1 · zayıf · son provalar 55'); expect(await tasma(pencere)).toBeLessThanOrEqual(0);
    const referans = await pencere.evaluate(() => provaReference(provaPool().find((g) => g.id === 'kdv1'))); // eslint-disable-line no-undef
    await dugme(k, 'Arka Yüzü Göster').click(); const arka = k.locator('.kt-arka'); expect(await arka.textContent()).toBe(`Cevapta geçmesi beklenenler: 191 · 391 · 28'i · 190/devreden · 360/ödenecek\n\n${referans}`); expect(await tasma(pencere), 'uzun referans sayfayı yana kaydırmaz').toBeLessThanOrEqual(0);
    expect(await arka.evaluate((e) => e.scrollWidth <= e.clientWidth + 1 && e.clientHeight <= 342), 'arka yüz kendi kutusunda, en çok 340 px').toBe(true);
    await dugme(k, 'Bildim').click(); await expect(k.locator('.kt-on')).toHaveText('Dövizli hesaplarda kur değerlemesini nasıl yaparsın?'); const z = async () => Object.entries(await depo(pencere, 'kartIlerleme')).filter(([x]) => x.startsWith('z:')).map(([, e]) => [e.k, e.n]); expect(await z()).toEqual([[1, 1]]);
    expect(JSON.stringify(await pencere.evaluate(() => ({ ...localStorage }))), 'referans telefonun deposuna yazılmaz').not.toMatch(/ZORUNLU TDHP|Devreden KDV \(B\)/);
    await pencere.reload(); await expect(pencere.locator('#menuBtn')).toBeVisible(); await komut(pencere, 'terim kartlarını aç'); await expect(k.locator('#kartDesteSec')).toHaveValue('zayif'); await expect(k.locator('.kt-on'), 'bilinen kart bugün yeniden sorulmaz').toHaveText('Dövizli hesaplarda kur değerlemesini nasıl yaparsın?'); expect(await z()).toEqual([[1, 1]]);
  });
});

/* ---------- Yaşlandırma ---------- */
test('Telefonda Yaşlandırma: .csv ve .xlsx tarayıcıda okunur; Excel raporu tarayıcıda üretilip iner; vade farkı ve nakit planına aktarım telefonun deposuna yazılır', async ({ tel }) => {
  const { pencere } = tel; const y = pencere.locator('#bolum_yaslandirma'); const bildirim = pencere.locator('#toastBar'); const g = (n) => trTarih(gunIso(n));
  const ekstre = ['Cari Adı;Tarih;Vade Tarihi;Belge No;Borç;Alacak', `Kaya Tekstil;${g(-90)};${g(-59)};A1;100.000,00;`, `Kaya Tekstil;${g(-44)};${g(-14)};A2;50.000,00;`, `Kaya Tekstil;${g(-40)};;;;60.000,00`, `Demir Büfe;${g(-20)};${g(10)};B1;30.000,00;`, `Demir Büfe;${g(-5)};;b-1;;10.000,00`].join('\n');
  await test.step('.csv: dilimler, öncelik ve vade farkı; tablo ekrana sığar ya da kendi içinde kayar', async () => {
    await komut(pencere, 'yaşlandırma raporunu aç'); await expect(y).toBeVisible(); await dosyaSec(pencere, y.getByRole('button', { name: 'Cari Ekstre / Açık Fatura Listesi Seç' }), 'cari.csv', ekstre); await expect(bildirim).toContainText('cari.csv: 5 satır okundu');
    await expect(kutucuk(y, 'Toplam açık')).toHaveText('110.000,00'); await expect(kutucuk(y, 'Vadesi gelmemiş')).toHaveText('20.000,00'); await expect(y.locator('.ys-oncelik')).toHaveText([/^1\. Kaya Tekstil: 90\.000,00 TL gecikmiş · en eski 59 gün/]); expect(await tasma(pencere), 'geniş tablo sayfayı yana kaydırmaz').toBeLessThanOrEqual(0);
    await alanDoldur(y, 'Yıllık faiz oranı', '36'); await expect(kutucuk(y, 'Vade farkı toplamı')).toHaveText('3.060,00'); expect((await depo(pencere, 'yaslandirmaAyar')).faiz).toBe(36);
  });
  await test.step('Tahsilat hatırlatması: metin ekrana sığar; ton dokunarak seçilir, imza telefonda saklanır; kopyalanan metin önizlemeyle aynıdır', async () => {
    const metin = y.locator('.ys-metin'); await expect(metin).toContainText('Konu: Ödeme hatırlatması: vadesi geçen 2 belge, 90.000,00 TL'); await expect(metin).toContainText(`• A1 — belge tarihi ${g(-90)}, vade ${g(-59)}, kalan 40.000,00 TL (59 gün gecikme)`); await expect(metin).not.toContainText('vade farkı');
    expect(await tasma(pencere), 'uzun satırlar kutuya sığar').toBeLessThanOrEqual(0); expect(await metin.evaluate((e) => e.scrollWidth <= e.clientWidth + 1), 'metin kendi kutusunda yana taşmaz').toBe(true);
    await y.locator('#ysHatirlatmaTon').selectOption('son'); await expect(metin).toContainText('Bu yazı son hatırlatmamızdır.'); await alanDoldur(y, 'Gönderen (imza)', 'Ahmet Yılmaz'); await expect.poll(async () => (await depo(pencere, 'yaslandirmaAyar')).gonderen).toBe('Ahmet Yılmaz'); await expect(metin).toContainText('Saygılarımızla,');
    await dugme(y, 'Hatırlatma Metnini Kopyala').click(); await expect(bildirim).toContainText('Kaya Tekstil: hatırlatma metni panoya kopyalandı'); const duz = (x) => x.replace(/\r\n/g, '\n');
    expect(await kopyalanan(tel), 'kopyalanan metin önizlemeyle aynı').toBe(duz(await metin.textContent())); expect(duz(await metin.textContent())).toMatch(/^Konu: Son hatırlatma: [\s\S]*\nSaygılarımızla,\nAhmet Yılmaz$/);
    expect(JSON.stringify(await depo(pencere, 'yaslandirmaAyar')), 'cari telefonun deposuna yazılmaz').not.toMatch(/Kaya/);
  });
  await test.step('Excel: tarayıcıdaki Excel bileşeniyle üretilir, formülleriyle iner', async () => {
    await dugme(y, 'Yaşlandırma Raporu (.xlsx)').click(); await expect(bildirim).toContainText('İndirilenler’e kaydedildi: CopilotPRO Yaşlandırma Alacak'); const w = await kitapAc(await indirilen(tel, '.xlsx'));
    expect(w.worksheets.map((s) => s.name)).toEqual(['Yaşlandırma', 'Açık Belgeler', 'Vade Farkı', 'Özet']); const s = w.worksheets[0]; expect([1, 2, 3, 4].map((c) => s.getRow(2).getCell(c).value)).toEqual(['Kaya Tekstil', 0, 50000, 40000]); expect(s.getRow(2).getCell(8).value.formula).toBe('SUM(B2:G2)');
  });
  await test.step('Nakit Planına Aktar: kalem telefonun deposunda, Nakit Akışı’nda görünür', async () => {
    await dugme(y, 'Nakit Planına Aktar').click(); await expect(bildirim).toContainText('1 haftalık kalem Nakit Akışı planına yazıldı: 20.000,00 TL beklenen tahsilat');
    expect(((await depo(pencere, 'nakitPlan')).genel.kalemler).map((x) => [x.id.slice(0, 10), x.yon, x.tutar, x.tarih])).toEqual([['ys-alacak-', 'giris', 20000, gunIso(10)]]);
    await komut(pencere, 'nakit akışını göster'); await expect(pencere.locator('#bolum_nakit')).toContainText('Yaşlandırma: vadesi gelen alacaklar (1 belge)');
  });
  await test.step('.xlsx: kapak sayfası atlanır, Excel tarih hücreleri tarayıcıda okunur', async () => {
    const tarih = (n) => new Date(`${gunIso(n)}T00:00:00Z`); const kitap = new ExcelJS.Workbook(); kitap.addWorksheet('Kapak').addRows([['Cari Hesap Ekstresi'], ['Tarih', 'Hazırlayan'], [tarih(0), 'Muhasebe']]);
    kitap.addWorksheet('Açık Faturalar').addRows([['Müşteri', 'Fatura Tarihi', 'Vade', 'Fatura No', 'Kalan Tutar'], ['Kaya Tekstil', tarih(-90), tarih(-59), 'A1', 40000], ['Demir Büfe', tarih(-20), tarih(10), 'B1', 20000.5]]);
    await komut(pencere, 'yaşlandırma raporunu aç'); await dosyaSec(pencere, y.getByRole('button', { name: 'Cari Ekstre / Açık Fatura Listesi Seç' }), 'acik.xlsx', Buffer.from(await kitap.xlsx.writeBuffer())); await expect(bildirim).toContainText('acik.xlsx: 2 satır okundu');
    await expect(kutucuk(y, 'Toplam açık')).toHaveText('60.000,50'); await expect(kutucuk(y, 'Vadesi gelmemiş')).toHaveText('20.000,50');
  });
});

/* ---------- Mizan Farkı ve Mali Tablolar ---------- */
test('Telefonda Mizan Farkı ve Mali Tablolar: tembel modüller ilk kullanımda iner; sonuçlar doğru, Excel formülleriyle iner, tablolar sayfayı yana kaydırmaz', async ({ tel }) => {
  const { pencere } = tel; const bildirim = pencere.locator('#toastBar'); const onceki = MIZAN.replace('770;Genel Yönetim Giderleri;200000;0', '770;Genel Yönetim Giderleri;90000;0').replace('102;Bankalar;350000;0', '102;Bankalar;460000;0');
  await test.step('Mizan Farkı: komutla açılınca modül iner; iki dosya okunur, fark Excel’e yazılır', async () => {
    expect(await pencere.evaluate(() => typeof window.MIZANFARK)).toBe('undefined'); await komut(pencere, 'mizan farkını aç'); const m = pencere.locator('#bolum_mizanfark'); await expect(m).toBeVisible(); expect(await pencere.evaluate(() => typeof window.MIZANFARK)).toBe('object');
    await dosyaSec(pencere, m.getByRole('button', { name: 'Önceki Dönem Mizanını Seç' }), 'kasim.csv', onceki); await expect(m).toContainText('Yüklü: kasim.csv (20 hesap)'); await dosyaSec(pencere, m.getByRole('button', { name: 'Cari Dönem Mizanını Seç' }), 'aralik.csv', MIZAN); await expect(m).toContainText('Yüklü: aralik.csv (20 hesap)');
    await expect(kutucuk(m, 'Değişen')).toHaveText('2'); await expect(kutucuk(m, 'Eşiği aşan')).toHaveText('2'); await expect(m.locator('table').nth(1).locator('tbody tr').first()).toContainText('110.000,00'); expect(await tasma(pencere)).toBeLessThanOrEqual(0);
    await dugme(m, 'Mizan Farkı (.xlsx)').click(); await expect(bildirim).toContainText('İndirilenler’e kaydedildi: CopilotPRO Mizan Farkı Ana Hesap'); const w = await kitapAc(await indirilen(tel, '.xlsx')); expect(w.worksheets.map((s) => s.name)).toEqual(['Hesap Farkları', 'Sınıf Özeti', 'Özet']); expect(w.worksheets[0].getRow(2).getCell(5).value.formula).toBe('D2-C2');
  });
  await test.step('Mali Tablolar: bilanço denk, gelir tablosu ve oranlar; Excel beş sayfa', async () => {
    await komut(pencere, 'mali tabloları aç'); const t = pencere.locator('#bolum_malitablo'); await expect(t).toBeVisible(); await dosyaSec(pencere, t.getByRole('button', { name: 'Mali Tablo İçin Mizan Seç' }), 'aralik.csv', MIZAN); await expect(t).toContainText('Yüklü: aralik.csv (20 hesap)');
    for (const [ad, v] of [['Aktif toplamı', '1.600.000,00'], ['Öz kaynaklar', '970.000,00'], ['Dönem kârı', '370.000,00'], ['Denklik', 'Aktif = Pasif']]) await expect(kutucuk(t, ad), ad).toHaveText(v);
    await expect(t.locator('table')).toHaveCount(4); await expect(t.locator('table').nth(3).locator('tr', { hasText: 'Cari oran' })).toContainText('2,33'); expect(await tasma(pencere)).toBeLessThanOrEqual(0);
    await dugme(t, 'Mali Tablolar (.xlsx)').click(); await expect(bildirim).toContainText('İndirilenler’e kaydedildi: CopilotPRO Mali Tablolar'); const w = await kitapAc(await indirilen(tel, '.xlsx'));
    expect(w.worksheets.map((s) => s.name)).toEqual(['Bilanço', 'Gelir Tablosu', 'Girdiler', 'Oranlar', 'Özet']); expect(w.worksheets[0].getRow(2).getCell(3).value.formula).toBe('SUM(C3:C6)'); expect(w.worksheets[1].getRow(17).getCell(3).value.formula).toBe('C15-C16');
    expect(JSON.stringify(await pencere.evaluate(() => ({ ...localStorage }))), 'mizan telefonun deposuna yazılmaz').not.toMatch(/Tesis Makine|1600000/);
  });
});

test('Telefonda mali tablolar, iki dönem ve yeniden sınıflandırma: seçenek dokunarak açılır ve telefonda saklanır; önceki dönem .xlsx tarayıcıda okunur, altı sütunlu tablolar sayfayı yana kaydırmaz; karşılaştırmalı Excel tarayıcıda üretilir', async ({ tel }) => {
  const { pencere } = tel; const bildirim = pencere.locator('#toastBar'); const t = pencere.locator('#bolum_malitablo'); const tablo = t.locator('table'); const B = 'Hesap Kodu;Hesap Adı;Borç;Alacak';
  // Kapalı: aktif = pasif = 1.030.000 · açık: 1.125.000. Önceki dönem: 870.000
  const cari = [B, '100;Kasa;50000;0', '102.01;Banka A;350000;0', '102.02;Banka B (KMH);0;40000', '120.01;Kaya Tekstil;400000;0', '120.02;Demir Büfe;0;30000', '153;Ticari Mallar;300000;0', '320.01;ABC Ltd;0;250000', '320.02;XYZ A.Ş.;25000;0', '500;Sermaye;0;500000', '600;Yurtiçi Satışlar;0;2000000', '621;STMM;1200000;0', '770;Genel Yönetim Giderleri;495000;0'].join('\n');
  const w0 = new ExcelJS.Workbook(); w0.addWorksheet('Mizan').addRows([['Hesap Kodu', 'Hesap Adı', 'Borç', 'Alacak'], ['100', 'Kasa', 20000, 0], ['102.01', 'Banka A', 200000, 0], ['120.01', 'Kaya Tekstil', 300000, 0], ['153', 'Ticari Mallar', 250000, 0], ['254', 'Taşıtlar', 100000, 0], ['320.01', 'ABC Ltd', 0, 200000], ['500', 'Sermaye', 0, 500000], ['600', 'Yurtiçi Satışlar', 0, 1500000], ['621', 'STMM', 1000000, 0], ['770', 'Genel Yönetim Giderleri', 330000, 0]]); const onceki = Buffer.from(await w0.xlsx.writeBuffer());

  await test.step('Seçenek kapalı gelir; dokunarak açılınca toplamlar değişir, aktarılan alt hesaplar listelenir, tercih telefonun deposuna yazılır', async () => {
    await komut(pencere, 'mali tabloları aç'); await expect(t).toBeVisible(); await expect(t.locator('#maliSiniflaSec')).toHaveValue(''); await dosyaSec(pencere, t.getByRole('button', { name: 'Mali Tablo İçin Mizan Seç' }), 'cari.csv', cari); await expect(kutucuk(t, 'Aktif toplamı')).toHaveText('1.030.000,00'); await expect(t).toContainText('3 ters bakiyeli kalem var');
    await t.locator('#maliSiniflaSec').selectOption('aktar'); await expect(kutucuk(t, 'Aktif toplamı')).toHaveText('1.125.000,00'); await expect(kutucuk(t, 'Denklik')).toHaveText('Aktif = Pasif'); expect(await depo(pencere, 'maliTabloAyar')).toEqual({ sinifla: true });
    await expect(tablo).toHaveCount(5); await expect(tablo.nth(4).locator('tr', { hasText: '320.02' })).toContainText('159 Verilen Sipariş Avansları'); await expect(t).toContainText('mevzuat hükmü olarak sunulmaz'); expect(await tasma(pencere)).toBeLessThanOrEqual(0);
  });
  await test.step('Önceki dönem (.xlsx): altı sütun; geniş tablo kendi içinde kayar, sayfa taşmaz; Excel karşılaştırmalı iner', async () => {
    await dosyaSec(pencere, t.getByRole('button', { name: 'Karşılaştırma İçin Önceki Dönem Mizanı Seç' }), 'once.xlsx', onceki); await expect(bildirim).toContainText('once.xlsx okundu (önceki dönem)'); await expect(kutucuk(t, 'Aktif değişimi')).toHaveText('%29,3');
    await expect(tablo.nth(0).locator('th')).toHaveText(['Kod', 'Kalem', 'Önceki dönem', 'Cari dönem', 'Fark', 'Değişim']); await expect(tablo.nth(0).locator('tr', { hasText: 'AKTİF TOPLAMI' })).toContainText('%29,31'); await expect(tablo.nth(3).locator('tr', { hasText: 'Cari oran' }).locator('td')).toHaveText(['Cari oran', '3,85', '3,52', '-0,33']);
    expect(await tasma(pencere), 'altı sütunlu tablo sayfayı yana kaydırmaz').toBeLessThanOrEqual(0); expect(await tablo.nth(0).evaluate((e) => { const k = e.closest('.st-tablo'); return k.scrollWidth >= k.clientWidth && k.clientWidth <= innerWidth; }), 'tablo kendi kutusunda kayar').toBe(true);
    await dugme(t, 'Mali Tablolar (.xlsx)').click(); await expect(bildirim).toContainText(/İndirilenler’e kaydedildi: .*Mali Tablolar Karşılaştırmalı/); const w = await kitapAc(await indirilen(tel, '.xlsx')); expect(w.worksheets.map((s) => s.name)).toEqual(['Bilanço', 'Gelir Tablosu', 'Girdiler', 'Oranlar', 'Oran Karşılaştırma', 'Sınıflandırma', 'Özet']);
    expect([3, 4, 5, 6].map((n) => w.worksheets[0].getRow(2).getCell(n).value.formula)).toEqual(['SUM(C3:C5)', 'SUM(D3:D5)', 'D2-C2', 'IF(C2=0,"",(D2-C2)/ABS(C2))']); expect([w.worksheets[0].getRow(2).getCell(3).value.result, w.worksheets[0].getRow(2).getCell(4).value.result]).toEqual([770000, 1125000]); expect(w.worksheets[5].getRow(2).getCell(1).value).toBe('102.02');
    expect(JSON.stringify(await pencere.evaluate(() => ({ ...localStorage }))), 'mizanlar telefonun deposuna yazılmaz').not.toMatch(/Kaya Tekstil|Banka B|1125000/);
  });
  await test.step('Sözle: önceki dönem kaldırılır; sayfa yenilenince tercih yerinde, mizanlar yok', async () => {
    await komut(pencere, 'önceki dönemi kaldır'); await expect(bildirim).toContainText('Önceki dönem kaldırıldı'); await expect(tablo.nth(0).locator('th')).toHaveText(['Kod', 'Kalem', 'Tutar']);
    await pencere.reload(); await expect(pencere.locator('html')).toHaveClass(/\bpwa\b/); await komut(pencere, 'mali tabloları aç'); await expect(t).toBeVisible(); await expect(t.locator('#maliSiniflaSec')).toHaveValue('aktar'); await expect(t).toContainText('Henüz mizan yok');
    await komut(pencere, 'yeniden sınıflandırmayı kapat'); await expect(t.locator('#maliSiniflaSec')).toHaveValue(''); await expect.poll(() => depo(pencere, 'maliTabloAyar')).toEqual({ sinifla: false });
  });
});

/* ---------- Çevrimdışı ---------- */
test('Telefonda 2027: had tablosu aynı tek kaynaktan; Teklif tarifesi işlenmiş güncel yılla açılır ve 2027 bordrosuyla hesaplar, elle seçilen yıl telefonda saklanır; Stüdyo bordrosu 2027 asgari ücretini verir', async ({ tel }) => {
  const { pencere } = tel; const FIN = require('../renderer/finans.js'); const aktif = FIN.aktifYil(gunIso());
  await test.step('Had tablosu: PWA paketindeki tek kaynak 2027 tutarlarını taşır', async () => {
    const t = await pencere.evaluate(() => { const M = window.TR_MUHASEBE_2026; const d = (k, g) => M.hadDegeri(k, g); return [M.HAD_KONTROL, d('ucret.brut', '2027-01-01'), d('ucret.net', '2027-01-01'), d('sgk.tavan', '2027-01-01'), d('gv.tarifeUcret', '2027-01-01')[3][0], d('vuk.fatura', '2027-01-05'), d('binek.kira', '2027-01-05'), d('vuk.earsiv', '2027-06-01'), d('vuk.earsiv', '2028-01-01'), d('vuk.fatura', '2026-12-31'), d('damga.ust', '2027-01-05'), d('damga.beyanKdv', '2027-01-05'), M.hadDurumu(2027).bekliyor.length]; });
    expect(t).toEqual(['2027-01-01', 42966, 36521.1, 386694, 1900000, 15000, 58000, 5000, 0, 12000, 37218933, 1011.1, 6]);
  });
  await test.step('Teklif: 2026\'da yazılmış eski ayar yılı 2026\'da tutmaz; 2027\'de 120.000 brütün Ocak neti 91.593,48; tablo yana taşmaz', async () => {
    await pencere.evaluate(() => { store.set('teklifler', [{ id: 't1', ad: 'Kaya Tekstil', tur: 'brut', maas: 120000, ts: 1 }, { id: 't2', ad: 'Setur', tur: 'net', maas: 95000, ts: 2 }]); store.set('teklifAyar', { yil: 2026, hedef: 95000 }); }); // eslint-disable-line no-undef
    await pencere.locator('#provaBtn').click(); await pencere.locator('#alt_teklif').click(); const k = pencere.locator('#bolum_teklif'); await expect(k).toBeVisible(); const yil = k.locator('label', { hasText: 'Yıl' }).locator('select');
    if (gunIso() >= '2027-01-01') expect(aktif, '2027 tarifesi işlendi').toBeGreaterThanOrEqual(2027); await expect(yil).toHaveValue(String(aktif)); await expect(k.locator('label', { hasText: 'Hedef aylık net' }).locator('input')).toHaveValue('95.000');
    await yil.selectOption('2027'); await expect(k).toContainText('2027 · Ocak–Aralık (12 ay)'); await expect(k).not.toContainText('Hesaplanamayan teklif'); const satirlar = k.locator('.st-tablo').first().locator('tbody tr'); await expect(satirlar).toHaveCount(2);
    await expect(satirlar.first()).toContainText('Setur (net)'); await expect(satirlar.nth(1)).toContainText('91.593,48'); await expect(satirlar.nth(1)).toContainText('1.009.154,39'); await expect(satirlar.nth(1)).toContainText('-130.845,61'); expect(await tasma(pencere)).toBeLessThanOrEqual(0);
    await expect.poll(async () => { const a = await depo(pencere, 'teklifAyar'); return a ? [a.yil, a.yilElle] : null; }, { message: 'seçilen yıl telefonun deposunda; açılış yılıysa elle seçim işareti yok' }).toEqual([2027, aktif !== 2027]);
    await yil.selectOption('2026'); await expect(k).toContainText('2026 · Ocak–Aralık (12 ay)'); await expect(satirlar.nth(1)).toContainText('980.980,03'); await expect.poll(async () => { const a = await depo(pencere, 'teklifAyar'); return [a.yil, a.yilElle]; }, { message: 'açılış yılından farklı yıl elle seçim olarak saklanır' }).toEqual([2026, aktif !== 2026]);
    await pencere.reload(); await expect(pencere.locator('#menuBtn')).toBeVisible(); await pencere.locator('#provaBtn').click(); await pencere.locator('#alt_teklif').click(); await expect(pencere.locator('#bolum_teklif').locator('label', { hasText: 'Yıl' }).locator('select'), 'elle seçilen yıl yenilemeden sonra korunur').toHaveValue('2026');
  });
  await test.step('Stüdyo: bordro şablonu güncel yılla açılır; 2027 asgari ücreti 42.966,00 → 36.521,10', async () => {
    await pencere.locator('#studyoBtn').click(); await pencere.locator('#alt_studyo').click(); const s = pencere.locator('#studyoPanel'); await s.locator('summary', { hasText: 'Finans şablonları' }).click(); await s.locator('#studyoSablon').selectOption('bordro');
    const f = s.locator('#studyoSablonForm'); const yil = f.locator('label', { hasText: 'Yıl' }).locator('select'); await expect(yil).toHaveValue(String(aktif)); await yil.selectOption('2027'); await f.locator('label', { hasText: 'Aylık brüt' }).locator('input').fill('42.966'); await s.locator('#studyoHesapla').click();
    const sonuc = s.locator('#studyoSonuc'); await expect(sonuc).toContainText('Ocak net36.521,10'); await expect(sonuc).toContainText('SGK tavanı 386.694 TL'); expect(await tasma(pencere)).toBeLessThanOrEqual(0);
  });
});
test('Çevrimdışı: sunucu kapanınca uygulama önbellekten açılır; kayıtlar yerinde, tembel modül ve Excel bileşeni ağ olmadan çalışır', async ({ tel }) => {
  const { app, pencere, adres } = tel; const bildirim = pencere.locator('#toastBar'); const sunucu = () => new Promise((r) => { require('http').get(adres, (y) => { y.resume(); r('açık'); }).on('error', () => r('kapalı')); });
  await pencere.evaluate((t) => { store.set('basvurular', [{ id: 'b1', sirket: 'Setur', pozisyon: 'Muhasebe Uzmanı', asama: 'teknik', tarih: t, ts: 1 }]); }, gunIso(3)); // eslint-disable-line no-undef
  await expect.poll(() => pencere.evaluate(() => navigator.serviceWorker.ready.then((r) => !!r.active && r.active.state === 'activated' && !!navigator.serviceWorker.controller)), { message: 'service worker hazır' }).toBe(true);
  expect(await sunucu()).toBe('açık'); expect(await app.evaluate(() => globalThis.pwa.kapat()), 'sunucu kapandı').toBe(true); expect(await sunucu(), 'ağ gerçekten yok').toBe('kapalı');
  await test.step('Yeniden açılış: kabuk önbellekten, kayıt depodan', async () => {
    await pencere.reload(); await expect(pencere.locator('html')).toHaveClass(/\bpwa\b/); await expect(pencere.locator('#menuBtn')).toBeVisible(); expect(await pencere.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
    await komut(pencere, 'ajandayı aç'); await expect(pencere.locator('#bolum_ajanda')).toContainText('Teknik görüşme: Setur');
  });
  await test.step('Tembel modül ve Excel bileşeni önbellekten gelir: mali tablo çıkar, Excel iner', async () => {
    await komut(pencere, 'mali tabloları aç'); const t = pencere.locator('#bolum_malitablo'); await expect(t).toBeVisible(); await dosyaSec(pencere, t.getByRole('button', { name: 'Mali Tablo İçin Mizan Seç' }), 'aralik.csv', MIZAN); await expect(kutucuk(t, 'Denklik')).toHaveText('Aktif = Pasif');
    await dugme(t, 'Mali Tablolar (.xlsx)').click(); await expect(bildirim).toContainText('İndirilenler’e kaydedildi'); const w = await kitapAc(await indirilen(tel, '.xlsx')); expect(w.worksheets).toHaveLength(5);
  });
});

/* ---------- Mikrofon düğmesi ---------- */
test('Telefonda mikrofon düğmesi: defterdeki güvenli komut cihazda çalışır ve sesli yanıt verir; "onayla" sözü bekleyen silmeyi onaylamaz', async ({ tel: { pencere } }) => {
  const mik = pencere.locator('#pwaVoiceCmdBtn'); const bildirim = pencere.locator('#toastBar'); const kartSay = () => pencere.locator('#answerBox .qa-card').count();
  // Düğmeye basılır, tanıyıcı başlar; söz tanıyıcının sonucu olarak verilir (telefonda bunu Chrome'un ses tanıması yapar)
  const soyle = async (soz) => { await mik.click(); await expect(mik).toHaveAttribute('aria-pressed', 'true'); expect(await pencere.evaluate(() => { const r = window.__ses.at(-1); return [r.basladi, r.lang, r.continuous]; })).toEqual([true, 'tr-TR', false]); await pencere.evaluate(async (m) => { const r = window.__ses.at(-1); await r.onresult({ results: [[{ transcript: m }]] }); r.onend(); }, soz); };
  const istekler = []; pencere.on('request', (r) => { if (/generativelanguage/.test(r.url()) && r.method() === 'POST') istekler.push(r.url()); });
  await test.step('Güvenli komut: sekme açılır, komut bildirimi gelir, model isteği gitmez', async () => {
    await soyle('ajandayı aç'); await expect(pencere.locator('#bolum_ajanda')).toBeVisible(); await expect(mik).toHaveAttribute('aria-pressed', 'false'); // alt sekme sözleri: telefonun hızlı söz listesi
    await soyle('terim kartlarını aç'); await expect(pencere.locator('#bolum_kart')).toBeVisible();
    await soyle('arka yüzü göster'); await expect(pencere.locator('#bolum_kart .kt-arka')).toBeVisible(); await expect(bildirim).toHaveClass(/\bkomut\b/); // komut defteri: kart komutu yalnız orada var
    await soyle('hızı yavaşa al'); await expect.poll(() => pencere.locator('#paceSelect').inputValue()).toBe('slow'); expect(istekler, 'cihazda çalışan komut için model çağrılmaz').toEqual([]);
  });
  await test.step('Yazıyla istenen silme onay bekliyor: mikrofondan duyulan "onayla" silmez', async () => {
    await pencere.locator('#canliBtn').click(); await pencere.evaluate(() => showCard('Soru bir', 'Cevap bir', 'tech', 'TEKNİK', 'full')); expect(await kartSay()).toBe(1); // eslint-disable-line no-undef
    await komut(pencere, 'sohbeti temizle'); await expect(pencere.locator('#sesliKart')).toBeVisible(); await soyle('onayla'); await bekle(600); expect(await kartSay(), 'mikrofondan gelen onay sayılmaz').toBe(1);
    await komut(pencere, 'vazgeç'); expect(await kartSay()).toBe(1);
  });
});

test('Telefonda sesle alt sekme işleri: yazılan ve mikrofondan söylenen söz aynı işi yapar; "… yükle" dokunulacak düğmeyi işaretler; özet kopyalanır, tutar nakit planına aktarılır, dosya kapanır; kendi kartını silmek onay ister', async ({ tel }) => {
  const { pencere } = tel; const bildirim = pencere.locator('#toastBar'); const mik = pencere.locator('#pwaVoiceCmdBtn'); const g = (n) => trTarih(gunIso(n));
  // Mikrofon: düğmeye basılır, söz tanıyıcının sonucu olarak verilir. Dosya seçici bekleyen komut bitmeden döner; beklenmez
  const soyle = async (soz) => { await mik.click(); await expect(mik).toHaveAttribute('aria-pressed', 'true'); await pencere.evaluate((m) => { const r = window.__ses.at(-1); r.onresult({ results: [[{ transcript: m }]] }); r.onend(); }, soz); };
  const istekler = []; pencere.on('request', (r) => { if (/generativelanguage/.test(r.url()) && r.method() === 'POST') istekler.push(r.url()); });

  await test.step('Yaşlandırma: "cari ekstre yükle" sekmeyi açar ve düğmeyi işaretler; dokununca seçici açılır; kopyala, aktar ve kapat mikrofondan çalışır, sekme yerinde kalır', async () => {
    const y = pencere.locator('#bolum_yaslandirma'); const b = pencere.locator('#yaslandirmaDosyaBtn'); await komut(pencere, 'yaşlandırma özetini kopyala'); await expect(y).toBeVisible(); await expect(bildirim).toContainText('Kopyalanacak özet yok: önce dosyayı yükle');
    pencere.evaluate((m) => { window.sesliKomutYaz(m); }, 'cari ekstre yükle'); await expect(bildirim).toContainText('Dosya seçici dokunuş ister: işaretli düğmeye dokun'); await expect(b).toHaveClass(/sesli-isaret/); await expect(b).toBeInViewport();
    await dosyaSec(pencere, b, 'cari.csv', ['Cari Adı;Tarih;Vade Tarihi;Belge No;Borç;Alacak', `Kaya Tekstil;${g(-70)};${g(-40)};A1;100.000,00;`, `Demir Büfe;${g(-10)};${g(20)};B2;30.000;`].join('\n')); await expect(bildirim).toContainText('cari.csv: 2 satır okundu');
    await soyle('yaşlandırma özetini kopyala'); await expect(bildirim).toContainText('Yaşlandırma özeti panoya kopyalandı'); expect(await kopyalanan(tel), 'özet kopyalandı').toMatch(/^Alacaklar \(müşteri\) yaşlandırma/);
    await soyle('nakit planına aktar'); await expect(bildirim).toContainText('30.000,00 TL beklenen tahsilat'); await expect.poll(async () => ((await depo(pencere, 'nakitPlan')) || { genel: { kalemler: [] } }).genel.kalemler.map((x) => [x.yon, x.tutar])).toEqual([['giris', 30000]]); await expect(y, '"nakit planı" sözü Nakit sekmesine götürmez').toBeVisible();
    await soyle('dosyayı kapat'); await expect(bildirim).toContainText('Yüklü dosya kapatıldı'); await expect(y, '"kapat" sözü ana ekrana döndürmez').toBeVisible(); await expect(y).toContainText('Henüz dosya yok'); expect(istekler, 'hiçbiri modele gitmez').toEqual([]);
  });
  await test.step('Öbür seçiciler: her söz kendi sekmesini açar, düğmesini işaretler; sayfa yana taşmaz', async () => {
    for (const [soz, bolum, id] of [['önceki dönem mizanını yükle', 'mizanfark', 'mizanOncekiDosyaBtn'], ['cari dönem mizanını yükle', 'mizanfark', 'mizanCariDosyaBtn'], ['mali tablo için mizan yükle', 'malitablo', 'maliTabloDosyaBtn'], ['banka ekstresi yükle', 'banka', 'bankaEkstreDosyaBtn'], ['toplu xml yükle', 'xml', 'topluXmlDosyaBtn'], ['bizim muavini yükle', 'mutabakat', 'mutabakatBizDosyaBtn'], ['karşı taraf ekstresini yükle', 'mutabakat', 'mutabakatKarsiDosyaBtn']]) {
      pencere.evaluate((m) => { window.sesliKomutYaz(m); }, soz); await expect(pencere.locator(`#bolum_${bolum}`), soz).toBeVisible(); await expect(pencere.locator(`#${id}`), soz).toHaveClass(/sesli-isaret/); await expect(pencere.locator(`#${id}`), soz).toBeInViewport(); expect(await tasma(pencere), soz).toBeLessThanOrEqual(0);
    }
    await soyle('mizan yükle'); await expect(pencere.locator('#beyanDosyaBtn'), 'mikrofondan: Beyanname’deki mizan seçici').toHaveClass(/sesli-isaret/); await expect(pencere.locator('#beyanPanel')).toBeVisible(); await komut(pencere, 'vazgeç');
  });
  await test.step('Kendi kartı: form sözle açılır, kayıt mikrofondan yapılır; silme mikrofondan başlamaz, yazınca kartın adıyla onay ister ve karttaki düğmeyle onaylanır', async () => {
    const k = pencere.locator('#bolum_kart'); const kart = pencere.locator('#sesliKart'); const soru = 'Şerefiye hangi durumda doğar?'; await soyle('kart ekle'); await expect(k).toBeVisible(); await expect(bildirim).toContainText('Kart formu açıldı');
    await alanDoldur(k, 'Ön yüz', soru); await alanDoldur(k, 'Arka yüz', 'Ödenen bedel, alınan net varlıkların gerçeğe uygun değerini aşınca.'); await soyle('kartı kaydet'); await expect(bildirim).toContainText('Kart kaydedildi'); await expect.poll(async () => ((await depo(pencere, 'kartlar')) || []).map((x) => x.on)).toEqual([soru]);
    await soyle('kendi kartımı sil'); await expect(bildirim).toContainText('Bu komut onay ister; mikrofon düğmesinden çalışmaz'); await expect(kart).toBeHidden(); expect(await pencere.locator('#resetBtn').getAttribute('data-armed'), '"sil" sözü sohbeti silmeyi kurmaz').not.toBe('1'); expect((await depo(pencere, 'kartlar')).length).toBe(1);
    await komut(pencere, 'kendi kartımı sil'); await expect(kart).toBeVisible(); await expect(kart).toContainText(`"${soru}" kartın ve ilerlemesi silinecek.`); expect((await depo(pencere, 'kartlar')).length, 'onaysız silinmez').toBe(1); expect(await tasma(pencere), 'onay kartı ekrana sığar').toBeLessThanOrEqual(0);
    await kart.getByRole('button', { name: 'Onayla' }).click(); await expect(bildirim).toContainText('Kart silindi'); await expect.poll(async () => [(await depo(pencere, 'kartlar')).length, Object.keys((await depo(pencere, 'silinenler')) || {}).filter((x) => x.startsWith('c:')).length]).toEqual([0, 1]); expect(istekler).toEqual([]);
  });
  await test.step('Mikrofondan sınıflandırma ve deste: içinde "kapat" geçen söz ana ekrana döndürmez, seçimi değiştirir', async () => {
    const t = pencere.locator('#bolum_malitablo'); await soyle('ters bakiyeleri aktar'); await expect(t).toBeVisible(); await expect(t.locator('#maliSiniflaSec')).toHaveValue('aktar'); await soyle('yeniden sınıflandırmayı kapat'); await expect(t.locator('#maliSiniflaSec')).toHaveValue(''); await expect(t, 'sekme yerinde').toBeVisible();
    await soyle('zayıf konu kartlarını aç'); await expect(pencere.locator('#bolum_kart')).toBeVisible(); await expect(pencere.locator('#kartDesteSec')).toHaveValue('zayif'); await expect(bildirim).toContainText('Zayıf konular (prova): bugün 0 kart.'); expect(istekler).toEqual([]);
  });
});
