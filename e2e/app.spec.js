'use strict';
/* ============================================================
 * Gerçek pencere testleri (Playwright + Electron):  npm run test:e2e
 * - Her test uygulamayı boş bir geçici profille açar ve bitince profili siler. Gerçek ayarlar ve anahtarlar okunmaz, yazılmaz;
 *   mikrofon sahte, internet kapalıdır (e2e/ortam.js). Kurulu Copilot PRO açıkken de çalışır.
 * - Herhangi bir pencerede ya da ana süreçte çıkan hata, o anki testi düşürür. Düşen testin ekran görüntüsü test-results/ içine yazılır.
 * ============================================================ */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { test: temel, expect, _electron } = require('playwright/test');

const KOK = path.join(__dirname, '..');
const bekle = (ms) => new Promise((r) => setTimeout(r, ms));
const yasiyor = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const yakin = (a, b) => Object.keys(b).every((k) => Math.abs(a[k] - b[k]) <= 4); // ekran ölçeği (%125, %150) yuvarlaması
// Kapatan tıklama ya da tuş tamamlanmadan pencere gider; Playwright bunu hata sayar
const kapatarak = (p) => p.catch((e) => { if (!/closed|destroyed/i.test(e.message)) throw e; });

const test = temel.extend({
  uyg: async ({}, use, bilgi) => {
    const profil = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'copilot-e2e-'));
    const hatalar = [];
    let app; let anaPid;
    try {
      app = await _electron.launch({ cwd: KOK, args: ['-r', path.join(__dirname, 'ortam.js'), KOK], env: { ...process.env, COPILOT_E2E_PROFIL: profil }, timeout: 60000 });
      app.context().on('weberror', (e) => hatalar.push(`pageerror: ${e.error().stack || e.error()}`));
      app.context().on('console', (m) => { if (m.type() === 'error') hatalar.push(`konsol: ${m.text()}`); });
      app.on('console', (m) => { if (m.type() === 'error') hatalar.push(`ana süreç: ${m.text()}`); });
      anaPid = await app.evaluate(() => process.pid);
      const pencere = await app.firstWindow();
      await pencere.waitForLoadState();
      await pencere.evaluate(() => navigator.mediaDevices.enumerateDevices()); // açılıştaki aygıt taraması bitsin: hizmet süreçleri doğarken kapatılmasın

      await use({ app, pencere, hatalar, profil, db: path.join(profil, 'CopilotPRO-Data', 'database.json') });

      if (bilgi.status !== bilgi.expectedStatus) {
        for (const [i, p] of app.windows().entries()) {
          const dosya = path.join(profil, `pencere-${i + 1}.png`); // attach, test-results/ içine kopyalar
          await p.screenshot({ path: dosya }).then(() => bilgi.attach('ekran görüntüsü', { path: dosya })).catch(() => {});
        }
      }
    } finally {
      const kapandi = !app || await Promise.race([app.close().then(() => true, () => true), bekle(10000)]);
      if (!kapandi) try { process.kill(anaPid); } catch { /* bu arada kapanmış */ } // test düşüp uygulama askıda kaldıysa
      try { fs.rmSync(profil, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch (e) { console.warn(`Geçici profil silinemedi: ${profil} (${e.code})`); }
    }
  }
});
test.afterEach(({ uyg }) => { expect(uyg.hatalar, 'test sırasında çıkan hatalar').toEqual([]); });

// Sherpa-ONNX motoru ve modeli bu bilgisayarda kurulu mu? Değilse uygulamanın Ayarlar'da gösterdiği tek satırlık neden döner
const uyandirmaEksigi = (pencere) => pencere.evaluate(async () => (await window.copilot.invoke('uyandirma-durum')).mesaj);
const ayarlariAc = async (pencere) => { await pencere.locator('#settingsBtn').click(); await expect(pencere.locator('#settings')).toBeVisible(); };

test('Açılış: pencere temiz profille, 0 sayfa hatası ve 0 konsol hatasıyla açılır', async ({ uyg: { app, pencere, profil, db } }) => {
  const klasorler = await app.evaluate(({ app: a }) => ['userData', 'sessionData', 'desktop'].map((ad) => a.getPath(ad)));
  for (const k of klasorler) expect(path.relative(profil, k), k).not.toMatch(/^\.\.|^[A-Z]:/i);

  await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => w.isVisible()))).toEqual([true]);
  await expect(pencere.locator('#listenBtn')).toHaveText('Dinle');
  await bekle(2500); // açılıştan sonra kendiliğinden çalışan işler de hata vermemeli
  expect(await pencere.pageErrors()).toEqual([]);
  expect((await pencere.consoleMessages()).filter((m) => m.type() === 'error').map((m) => m.text())).toEqual([]);
  expect(fs.existsSync(db), 'ayar dosyası geçici profilde').toBe(true);
});

test('Güvenlik: electronAPI var; require ve Node erişimi yok, izinsiz kanal ve eval çalışmaz', async ({ uyg: { app, pencere } }) => {
  const sayfa = await pencere.evaluate(async () => ({
    kopru: [typeof window.electronAPI, typeof window.copilot],
    node: ['require', 'process', 'module', 'exports', 'Buffer', 'global', '__dirname'].filter((ad) => ad in window),
    izinsiz: await window.copilot.invoke('izinsiz-kanal').then(() => 'çalıştı', (e) => e.message),
    // Playwright'ın kendi çağrısı CSP'den muaftır; bu yüzden eval sayfanın kendi sırasında denenir
    eval: await new Promise((r) => setTimeout(() => { try { r(eval('1')); } catch (e) { r(e.name); } }))
  }));
  expect(sayfa).toEqual({ kopru: ['object', 'object'], node: [], izinsiz: 'İzinsiz kanal: izinsiz-kanal', eval: 'EvalError' });
  const tercih = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences());
  expect(tercih).toMatchObject({ contextIsolation: true, nodeIntegration: false, sandbox: true });
});

test('Ayarlar açılıp kapanır; "Hey Copilot" anahtarı görünür, tıklanır ve seçim kaydedilir', async ({ uyg: { pencere } }) => {
  const ayarlar = pencere.locator('#settings'); const anahtar = pencere.locator('#uyandirmaChk'); const durum = pencere.locator('#uyandirmaDurum');
  await expect(ayarlar).toBeHidden();
  await ayarlariAc(pencere);
  await anahtar.scrollIntoViewIfNeeded();
  await expect(anahtar).toBeVisible();
  await expect(anahtar).not.toBeChecked(); // varsayılan kapalı

  await anahtar.click();
  await expect(anahtar).toBeChecked();
  await expect(durum).toHaveText((await uyandirmaEksigi(pencere)) || /^Nöbette/, { timeout: 30000 });
  await expect.poll(() => pencere.evaluate(() => window.copilot.loadDbSync().uyandirma), { message: 'ana süreçteki kayıt' }).toBe(true);
  await anahtar.click();
  await expect(anahtar).not.toBeChecked();
  await expect(durum).toHaveText(/^Kapalı/);

  await pencere.locator('#settingsBtn').click();
  await expect(ayarlar).toBeHidden();
});

test('Modlar arası geçiş: Fatura, Beyanname/Mizan, Ekran Rehberi ve Göz Teması hatasız açılıp kapanır', async ({ uyg: { app, pencere } }) => {
  const studyo = pencere.locator('#studyoPanel'); const beyan = pencere.locator('#beyanPanel'); const ayarlar = pencere.locator('#settings');

  await test.step('Fatura', async () => {
    await pencere.locator('#studyoBtn').click();
    await expect(studyo).toBeVisible();
    await pencere.locator('#faturaBtn').click(); // anahtar yok: ekran alınmaz, ne yapılacağı yazılır
    await expect(pencere.locator('#toastBar')).toContainText('Gemini API anahtarını gir');
  });
  await test.step('Beyanname/Mizan', async () => {
    await pencere.locator('#beyanBtn').click();
    await expect(beyan).toBeVisible();
    await expect(studyo).toBeHidden(); // aynı anda tek panel açık
    await expect(pencere.locator('#beyanKatalogIc button').first()).toBeVisible();
  });
  await test.step('Ekran Rehberi', async () => {
    await ayarlariAc(pencere);
    await expect(beyan).toBeHidden();
    const [rehber] = await Promise.all([app.waitForEvent('window'), pencere.locator('#rehberAcBtn').click()]);
    await expect(rehber.locator('#komut')).toBeVisible();
    await expect(rehber.locator('#bilgi')).not.toBeEmpty();
    expect(await rehber.evaluate(() => typeof window.require)).toBe('undefined');
    await Promise.all([rehber.waitForEvent('close'), kapatarak(rehber.keyboard.press('Escape'))]);
    expect(app.windows()).toHaveLength(1);
  });
  await test.step('Göz Teması', async () => {
    const kutu = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds());
    const once = await kutu();
    await pencere.locator('#gozBtn').click();
    await expect(pencere.locator('html')).toHaveClass(/\bgoz\b/);
    await expect(ayarlar).toBeHidden();
    await expect.poll(async () => yakin(await kutu(), { width: 640, height: 120 }), { message: '640×120 şerit' }).toBe(true);
    await pencere.locator('#gozNormalBtn').click();
    await expect(pencere.locator('html')).not.toHaveClass(/\bgoz\b/);
    await expect.poll(async () => yakin(await kutu(), once), { message: 'pencere eski yerine ve boyutuna döner' }).toBe(true);
  });
  await test.step('Fatura (dönüş)', async () => {
    await pencere.locator('#studyoBtn').click();
    await expect(studyo).toBeVisible();
    await pencere.locator('#studyoKapat').click();
    await expect(studyo).toBeHidden();
  });
});

// Çalışan bütün süreçleri alır, uygulamayı kapatır; hepsinin bittiğini ve çökmeden (kod 0) çıkıldığını doğrular
async function kapat(app, eylem) {
  const cikis = app.process();
  let kalan = await app.evaluate(({ app: a }) => [
    { ad: 'Ana süreç', pid: process.pid },
    ...a.getAppMetrics().map((m) => ({ ad: m.name || m.serviceName || m.type, pid: m.pid })),
    ...process._getActiveHandles().filter((h) => h.constructor.name === 'ChildProcess').map((h) => ({ ad: h.spawnfile, pid: h.pid })) // Ekran Rehberi'nin PowerShell yardımcısı
  ]);
  const adlar = kalan.map((s) => s.ad);
  await kapatarak(eylem());
  // Bittiği görülen süreç listeden düşer: Windows aynı numarayı hemen başka bir programa verebilir
  await expect.poll(() => { kalan = kalan.filter((s) => yasiyor(s.pid)); return kalan.map((s) => s.ad); }, { message: 'kapanıştan sonra yaşayan süreçler', intervals: [100] }).toEqual([]);
  await expect.poll(() => cikis.exitCode, { message: 'çıkış kodu' }).toBe(0);
  return adlar;
}

test('Kapanış: × ile çıkınca Sherpa-ONNX dahil hiçbir süreç askıda kalmaz, son ayar diske yazılır', async ({ uyg: { app, pencere, db } }) => {
  await ayarlariAc(pencere);
  const eksik = await uyandirmaEksigi(pencere);
  await pencere.locator('#uyandirmaChk').click();
  await expect(pencere.locator('#uyandirmaDurum')).toHaveText(eksik || /^Nöbette/, { timeout: 30000 });
  await pencere.locator('#fontSizeSelect').selectOption('15px'); // hemen ardından çıkılır: bekleyen kayıt kaybolmamalı

  const surecler = await kapat(app, () => pencere.locator('#hideBtn').click());
  if (eksik) console.log(`  Not: Sherpa-ONNX süreci denenmedi. ${eksik}`);
  else expect(surecler).toContain('Copilot PRO Uyandirma');
  expect(JSON.parse(fs.readFileSync(db, 'utf8'))).toMatchObject({ uyandirma: true, ansFontSize: '15px' });
});

test('Kapanış: pencere Ekran Rehberi açıkken kapatılırsa (Alt+F4) rehber ve yardımcısı da kapanır', async ({ uyg: { app, pencere } }) => {
  await ayarlariAc(pencere);
  const [rehber] = await Promise.all([app.waitForEvent('window'), pencere.locator('#rehberAcBtn').click()]);
  await expect(rehber.locator('#bilgi')).not.toBeEmpty();
  const w = await app.browserWindow(pencere);
  await kapat(app, () => w.evaluate((x) => x.close()));
});
