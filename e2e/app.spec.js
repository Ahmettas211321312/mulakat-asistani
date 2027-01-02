'use strict';
/* ============================================================
 * Gerçek pencere testleri (Playwright + Electron):  npm run test:e2e
 * - Her test uygulamayı boş bir geçici profille açar ve bitince profili siler. Gerçek ayarlar ve anahtarlar okunmaz, yazılmaz;
 *   mikrofon sahte, internet kapalıdır; yalnız bu bilgisayarın kendisi (127.0.0.1: ikinci ekran testi) açıktır (e2e/ortam.js). Kurulu Copilot PRO açıkken de çalışır.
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

test('Üst başlık: = ana görünüme döner, alt şerit açılıp kapanır, ❐ büyütüp aynı yere döner, — görev çubuğuna indirir', async ({ uyg: { app, pencere } }) => {
  const arac = pencere.locator('.aracbar'); const cevaplar = pencere.locator('#answerBox'); const serit = pencere.locator('#altSeritBtn'); const buyut = pencere.locator('#buyutBtn');
  const bak = (ad) => app.evaluate(({ BrowserWindow, screen }, x) => { const w = BrowserWindow.getAllWindows()[0]; return x === 'kucuk' ? w.isMinimized() : x === 'alan' ? screen.getDisplayMatching(w.getBounds()).workArea : w.getBounds(); }, ad);

  await test.step('Mod seçici ve =', async () => {
    for (const [dugme, panel] of [['#masrafBtn', '#masrafPanel'], ['#beyanBtn', '#beyanPanel'], ['#studyoBtn', '#studyoPanel']]) {
      await pencere.locator(dugme).click(); await expect(pencere.locator(panel)).toBeVisible(); await expect(pencere.locator(dugme)).toHaveAttribute('aria-pressed', 'true');
      await expect(arac).toBeHidden(); await expect(cevaplar).toBeHidden(); // mülakat düğmeleri ve cevap alanı çalışma ekranını daraltmaz
      await pencere.locator('#anaMenuBtn').click(); await expect(pencere.locator(panel)).toBeHidden(); await expect(arac).toBeVisible(); await expect(cevaplar).toBeVisible();
    }
  });
  await test.step('Alt şerit: kapalıyken gelen cevap sayılır, açılınca son cevap görünür', async () => {
    await pencere.locator('#masrafBtn').click(); await pencere.evaluate(() => { /* eslint-disable no-undef */ for (let i = 1; i < 9; i++) showCard(`Soru ${i}`, `Cevap ${i}`, 'tech', 'TEKNİK', 'full'); });
    await expect(serit).toHaveText('Cevaplar (8 yeni)'); await serit.click(); await expect(pencere.getByText('Cevap 8')).toBeInViewport(); await expect(serit).toHaveText('Cevaplar');
    await serit.click(); await expect(cevaplar).toBeHidden(); await pencere.locator('#canliBtn').click(); await expect(cevaplar).toBeVisible();
  });
  await test.step('Dört düğme her genişlikte pencerenin içinde ve görünür kalır', async () => {
    const boyut = (g) => app.evaluate(({ BrowserWindow }, x) => { const w = BrowserWindow.getAllWindows()[0]; w.setBounds({ ...w.getBounds(), width: x }); }, g); const { width } = await bak('kutu');
    for (const g of [320, 460, 580, 680, 840, 1100, width]) {
      await boyut(g); await expect.poll(() => pencere.evaluate((x) => { const r = ['anaMenuBtn', 'kucultBtn', 'buyutBtn', 'hideBtn'].map((id) => document.getElementById(id).getBoundingClientRect()); return Math.abs(innerWidth - x) <= 4 && r.every((k) => k.width >= 20 && k.left >= 0 && k.right <= innerWidth); }, g), { message: `${g} px` }).toBe(true);
    }
  });
  await test.step('Büyüt / eski boyut ve küçült', async () => {
    const once = await bak('kutu'); await buyut.click(); const buyudu = await expect(buyut).toHaveAttribute('title', 'Eski boyuta dön', { timeout: 5000 }).then(() => true, () => false);
    if (!buyudu && process.platform === 'linux') { test.info().annotations.push({ type: 'atlandı', description: 'Bu sanal ekranda pencere yöneticisi yok: büyütme ve küçültme işletim sisteminde çalışmaz' }); return; }
    expect(buyudu).toBe(true); await expect.poll(async () => yakin(await bak('kutu'), await bak('alan'))).toBe(true);
    await buyut.click(); await expect(buyut).toHaveAttribute('title', 'Büyüt'); await expect.poll(async () => yakin(await bak('kutu'), once)).toBe(true);
    await pencere.evaluate(() => { window.sayac = 0; setInterval(() => { window.sayac++; }, 50); }); const say = () => pencere.evaluate(() => window.sayac);
    await pencere.locator('#kucultBtn').click(); await expect.poll(() => bak('kucuk')).toBe(true); const n = await say(); await expect.poll(say).toBeGreaterThan(n + 10); // küçükken sayfa durmaz
    await app.evaluate(({ app: a }) => { a.emit('second-instance'); }); await expect.poll(() => bak('kucuk')).toBe(false); await expect.poll(async () => yakin(await bak('kutu'), once)).toBe(true); // ikinci açılış, Ctrl+Shift+H ile aynı yoldan geri getirir
  });
});

test('Opaklık: kutu yalnız düğmesiyle açılır; tutamaç dışarı sürüklenip bırakılınca ve pencere odağı gidince açık kalır; dış basış, ikinci tıklama ve Esc kapatır', async ({ uyg: { app, pencere, db } }) => {
  const [dugme, kutu, kaydirici, yazi] = ['#opaklikBtn', '#opaklikKutu', '#opacitySlider', '#opaklikDeger'].map((x) => pencere.locator(x)); const fare = pencere.mouse; const deger = async () => Number(await kaydirici.inputValue());
  const esit = async () => { const v = await deger(); await expect(yazi).toHaveText(`%${Math.round(v * 100)}`); return v; }; const acikKal = async (ne) => { await bekle(350); await expect(kutu, ne).toBeVisible(); await expect(dugme).toHaveAttribute('aria-expanded', 'true'); };

  await test.step('Üzerine gelmek açmaz, tıklamak açar; fare uzaklaşınca ve odak gidince açık kalır', async () => {
    await expect(kutu).toBeHidden(); await dugme.hover(); await bekle(350); await expect(kutu).toBeHidden(); await dugme.click(); await expect(kutu).toBeVisible(); await esit();
    await fare.move(40, 420, { steps: 8 }); await acikKal('fare uzaklaştı'); await fare.move(2, 2); await acikKal('fare pencere kenarında');
    await pencere.evaluate(() => { document.activeElement.blur(); window.dispatchEvent(new Event('blur')); }); await acikKal('odak gitti'); await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].blur(); }); await acikKal('pencere odağı gitti');
  });
  await test.step('Çerçeveli ve gölgeli kutu her şeyin üstünde; kutu, kaydırıcı ve açıkken başlık pencereyi sürüklemez', async () => {
    const g = await pencere.evaluate(() => { const st = (x) => getComputedStyle(document.querySelector(x)); const bolge = (x) => st(x).getPropertyValue('-webkit-app-region'); const k = opaklikKutu.getBoundingClientRect(); const r = opacitySlider.getBoundingClientRect(); const c = st('#opaklikKutu'); // eslint-disable-line no-undef
      return { zemin: c.backgroundColor, cizgi: c.borderTopWidth, golge: c.boxShadow !== 'none', z: Number(c.zIndex), bolge: ['#opaklikKutu', '#opacitySlider', '.topbar', '.aracbar'].map(bolge), ustte: [0.02, 0.5, 0.98].map((x) => document.elementFromPoint(r.left + r.width * x, r.top + r.height / 2).id), icinde: k.left >= 0 && k.right <= innerWidth && k.top >= dugmeAlt(), tutma: [r.width, r.height] }; function dugmeAlt() { return document.getElementById('opaklikBtn').getBoundingClientRect().bottom; } });
    expect(g).toMatchObject({ zemin: expect.stringMatching(/^rgb\(/), cizgi: '1px', golge: true, bolge: ['no-drag', 'no-drag', 'no-drag', 'no-drag'], ustte: ['opacitySlider', 'opacitySlider', 'opacitySlider'], icinde: true }); expect(g.z).toBeGreaterThanOrEqual(100); expect(Math.min(...g.tutma)).toBeGreaterThanOrEqual(30);
  });
  await test.step('Tutamaç tutulup kutunun dışına sürüklenir ve orada bırakılır: değer ve yüzde birlikte değişir, kutu kapanmaz', async () => {
    const r = await kaydirici.boundingBox(); const y = r.y + r.height / 2; const once = await deger(); await fare.move(r.x + 9 + (r.width - 18) * ((once - 0.35) / 0.65), y); await fare.down();
    for (const x of [0.8, 0.6, 0.45]) { await fare.move(r.x + r.width * x, y, { steps: 6 }); await expect(kutu).toBeVisible(); expect(await esit()).toBeLessThan(once); }
    await fare.move(r.x + r.width * 0.5, y + 220, { steps: 10 }); await acikKal('basılıyken kutunun dışında'); await fare.up(); await acikKal('dışarıda bırakıldı'); const v = await esit(); expect(v).toBeGreaterThan(0.6); expect(v).toBeLessThan(0.75);
    await expect.poll(() => Number(JSON.parse(fs.readFileSync(db, 'utf8')).windowOpacity), { message: 'disk' }).toBe(v);
    await pencere.locator('#opacitySlider').focus(); await pencere.keyboard.press('ArrowRight'); await expect(yazi).toHaveText(`%${Math.round(v * 100) + 1}`); await acikKal('ok tuşu');
  });
  await test.step('Dışarı basış, bırakmayı beklemeden kapatır; ikinci tıklama kapatır', async () => {
    await fare.move(120, 480); await fare.down(); await expect(kutu).toBeHidden(); await fare.up(); await expect(kutu).toBeHidden();
    await dugme.click(); await expect(kutu).toBeVisible(); await dugme.click(); await expect(kutu).toBeHidden(); expect(await pencere.evaluate(() => getComputedStyle(document.querySelector('.topbar')).getPropertyValue('-webkit-app-region'))).toBe('drag'); // kapanınca başlık yine taşır
  });
  await test.step('Esc önce yalnız kutuyu kapatır, altındaki panel açık kalır', async () => {
    const panel = pencere.locator('#masrafPanel'); await pencere.locator('#masrafBtn').click(); await dugme.click(); await expect(kutu).toBeVisible(); await pencere.keyboard.press('Escape'); await expect(kutu).toBeHidden(); await expect(panel).toBeVisible(); await pencere.keyboard.press('Escape'); await expect(panel).toBeHidden();
  });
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

/* ---------- Sesli komutlar: söz, ana sürecin gerçek kanalından ("sesli-komut") gelir; ses tanımanın kendisi denenmez ---------- */
// Sıra numarası, ana sürecin her rehber açılışında verdiği numaradır: aynı sözün gerçekten yeniden söylendiğini gösterir
let sira = 0;
const soyle = (app, soz) => app.evaluate(({ BrowserWindow }, [m, no]) => { BrowserWindow.getAllWindows().find((w) => /index\.html$/.test(w.webContents.getURL())).webContents.send('sesli-komut', m, { no }); }, [soz, ++sira]);
// Bilgisayara dokunan her yol sayılır: adres ve dosya açma (gerçekten açılmaz), alt süreç, ekran görüntüsü
const osSayaci = async (app) => {
  await app.evaluate(({ shell, desktopCapturer }) => {
    const iz = global.__osIzi = { adres: [], surec: [], goruntu: 0 }; const surec = process.mainModule.require('child_process').ChildProcess.prototype; const { spawn } = surec; const { getSources } = desktopCapturer;
    shell.openExternal = async (u) => { iz.adres.push(u); }; shell.openPath = async (p) => { iz.adres.push(p); return ''; };
    surec.spawn = function say(o) { iz.surec.push(o.file); return spawn.call(this, o); }; // modüllerin yüklenirken aldığı spawn da buradan geçer
    desktopCapturer.getSources = function say(...a) { iz.goruntu++; return getSources.apply(this, a); };
  });
  return () => app.evaluate(() => global.__osIzi);
};
const rehberYaz = async (rehber, soz) => { await rehber.locator('#komut').fill(soz); await kapatarak(rehber.locator('#komut').press('Enter')); };

test('Sesli komut: gerçek düğmelere bağlanır; seçim kartı ve onay fareyle, klavyeyle ve sözle çalışır, şirket değişince onay düşer', async ({ uyg: { app, pencere } }) => {
  const kart = pencere.locator('#sesliKart'); const bildirim = pencere.locator('#toastBar'); const deger = (id) => pencere.locator(id).inputValue();
  await soyle(app, 'göz temasını aç ve yazıyı büyüt');
  await expect(pencere.locator('html')).toHaveClass(/\bgoz\b/);
  await expect.poll(() => pencere.evaluate(() => window.copilot.loadDbSync().ansFontSize)).toBe('14px');

  await test.step('Seçim kartı (şeritte ve normal görünümde)', async () => {
    await soyle(app, 'ses kanalını değiştir');
    await expect(kart).toBeVisible();
    await expect(kart.locator('button')).toHaveText(['1 · Yalnız mikrofon', '2 · Yalnız sistem sesi', '3 · Çift kanal', 'İptal']);
    await soyle(app, 'yazıyı büyüt'); // seçim açıkken başka komut kabul edilmez
    await expect(bildirim).toContainText('Önce seç');
    await kart.getByText('3 · Çift kanal').click();
    await expect(kart).toBeHidden();
    await expect.poll(() => deger('#audioSource')).toBe('both');
    expect(await deger('#fontSizeSelect')).toBe('14px');
    await soyle(app, 'göz temasını kapat');
    await expect(pencere.locator('html')).not.toHaveClass(/\bgoz\b/);
    await soyle(app, 'hızı değiştir'); await expect(kart).toBeVisible(); await pencere.keyboard.press('1');
    await expect.poll(() => deger('#paceSelect')).toBe('slow');
    await soyle(app, 'ses kanalını değiştir'); await expect(kart).toBeVisible(); await soyle(app, 'mikrofon');
    await expect.poll(() => deger('#audioSource')).toBe('mic');
  });
  await test.step('Onay', async () => {
    for (const ad of ['Kaya Tekstil', 'Deniz Gıda']) { await soyle(app, `${ad} şirketini kaydet`); await expect(bildirim).toContainText(`Şirket kaydedildi: ${ad}`); }
    await soyle(app, 'Kaya Tekstil şirketini sil'); await expect(kart).toContainText('Kaya Tekstil profili');
    await kart.getByText('Vazgeç').click(); await expect(kart).toBeHidden();
    await soyle(app, 'Kaya Tekstil şirketini sil'); await expect(kart).toBeVisible();
    await ayarlariAc(pencere); await pencere.locator('#profileSelect').selectOption('Kaya Tekstil'); // onay başka şirket açıkken istenmişti
    await expect(kart).toBeHidden(); await soyle(app, 'onayla'); await expect(bildirim).toContainText('Onay bekleyen işlem yok');
    expect(await pencere.evaluate(() => Object.keys(window.copilot.loadDbSync().companyProfiles).sort())).toEqual(['Deniz Gıda', 'Kaya Tekstil']);
    await soyle(app, 'Deniz Gıda şirketini sil'); await expect(kart).toBeVisible(); await soyle(app, 'onayla');
    await expect(bildirim).toContainText('Şirket silindi: Deniz Gıda');
    await expect.poll(() => pencere.evaluate(() => Object.keys(window.copilot.loadDbSync().companyProfiles))).toEqual(['Kaya Tekstil']);
  });
});

test('Windows yalıtımı: ön eksiz söz 0 bilgisayar eylemi yapar; rehber açmak yetki vermez, "Windows" yalnız kendi sözünü yetkilendirir', async ({ uyg: { app, pencere } }) => {
  const iz = await osSayaci(app); const TEMIZ = { adres: [], surec: [], goruntu: 0 };
  for (const soz of ["YouTube'u aç", 'sesi kıs', "Excel'i aç", 'fişi ekranda göster', "göz temasını aç ve YouTube'u aç"]) await soyle(app, soz);
  await expect(pencere.locator('#toastBar')).toContainText(/Windows|Hiçbir adım/);
  expect(await pencere.evaluate(() => window.copilot.invoke('sesli-islem', 'windows', "YouTube'u aç"))).toMatchObject({ ok: false });

  const [rehber] = await Promise.all([app.waitForEvent('window'), soyle(app, 'ekran rehberini aç')]);
  await expect(rehber.locator('#komut')).toBeVisible();
  for (const soz of ["YouTube'u aç", 'sesi kıs', 'şu hatayı işaretle']) { await rehberYaz(rehber, soz); await expect(rehber.locator('#bilgi')).toContainText('"Windows'); }
  expect(await iz()).toEqual(TEMIZ);
  await rehberYaz(rehber, "Windows, YouTube'u aç");
  await expect.poll(iz).toEqual({ ...TEMIZ, adres: ['https://www.youtube.com/'] });
  if (!rehber.isClosed()) await rehber.waitForEvent('close');

  await pencere.evaluate(() => window.copilot.send('uyandirma-tetik', "Twitter'ı aç")); // ön eksiz söz ana süreçten de geçmez: çubuk boş açılır
  await expect.poll(() => app.windows().length).toBe(2);
  await bekle(800);
  expect(await iz()).toEqual({ ...TEMIZ, adres: ['https://www.youtube.com/'] });
});

test('Dinlerken: komut sözü transkripte, hafızaya ve modele girmez; zincir gerçek mikrofon hattı yenilenmeden ilerlemez', async ({ uyg: { app, pencere } }) => {
  // Deepgram yerine sahte soket: gerçek mikrofon, AudioWorklet ve ileti işleyicisi çalışır
  await pencere.evaluate(() => {
    window.__soket = []; window.__model = 0;
    window.WebSocket = Object.assign(class { constructor() { this.readyState = 0; this.bufferedAmount = 0; this.bayt = 0; window.__soket.push(this); setTimeout(() => { this.readyState = 1; this.onopen?.(); }, 20); } send(b) { this.bayt += b.byteLength || 0; } close() { this.readyState = 3; this.onclose?.({ code: 1000 }); } de(metin) { this.onmessage({ data: JSON.stringify({ type: 'Results', is_final: true, speech_final: true, channel: { alternatives: [{ transcript: metin }] } }) }); } }, { CONNECTING: 0, OPEN: 1 });
    /* eslint-disable no-undef */ store.set('uyandirma', true); store.set('dgKey', 'demo'); $('audioSource').value = 'mic'; store.set('audioSource', 'mic'); geminiRequest = async () => { window.__model++; throw new Error('model kapalı'); };
  });
  await pencere.locator('#listenBtn').click();
  await expect.poll(() => pencere.evaluate(() => window.__soket.at(-1)?.bayt || 0), { message: 'gerçek mikrofon hattı ses gönderir' }).toBeGreaterThan(3000);
  const de = (metin) => pencere.evaluate((m) => window.__soket.at(-1).de(m), metin);
  await de('Hey Copilot, göz temasını aç.');
  await expect(pencere.locator('html')).toHaveClass(/\bgoz\b/);
  await de('Hey Copilot, göz temasını kapat.');
  await expect(pencere.locator('#toastBar')).toContainText('Göz Teması kapandı');
  await de('Hey Copilot, zambak lale menekşe papatya karanfil sümbül nergis yasemin orkide begonya petunya sardunya zinya kadife.');
  await expect(pencere.locator('#toastBar')).toContainText('tanımadım');
  expect(await pencere.evaluate(() => JSON.stringify([$('transcriptBox').textContent, pendingTranscript, latestInterimText, recentFinals, sessionHistory, recentStatementContext, GORUSME_HAFIZA.durum(), window.__model]))).not.toMatch(/copilot|zambak|göz temas|\b[1-9]\d*\]$/i);

  await de('Hey Copilot, uygulamayı kapat.'); // tek mikrofon: karşı tarafın sesi de olabilir
  await expect(pencere.locator('#sesliKart')).toContainText(/kod \d\d/);
  await pencere.locator('#sesliKart').getByText('Vazgeç').click();

  await pencere.evaluate(() => { const asil = refreshAudioOnly; window.__sira = []; refreshAudioOnly = async (...a) => { const r = await asil(...a); window.__sira.push(`ses ${r}`); return r; }; fontSizeSelect.addEventListener('change', () => window.__sira.push('yazı')); });
  await de('Hey Copilot, sesi yenile ve yazıyı büyüt.');
  await expect.poll(() => pencere.evaluate(() => window.__sira)).toEqual(['ses true', 'yazı']);
  await pencere.locator('#listenBtn').click();
  await expect(pencere.locator('#listenBtn')).toHaveText('Dinle');
  expect(app.windows()).toHaveLength(1);
});

test('Kaydet ve kapat: kayıt diske yazılamazsa uygulama kapanmaz ve nedeni yazar; yazılınca kapanır, şirket diskte kalır', async ({ uyg: { app, pencere, hatalar, db } }) => {
  await app.evaluate(() => { const { promises: f } = process.mainModule.require('fs'); global.__yaz = f.writeFile; f.writeFile = async () => { throw new Error('disk dolu (deneme)'); }; });
  await soyle(app, 'Kaya Tekstil şirketini kaydet ve kapat');
  await expect(pencere.locator('#toastBar')).toContainText(/diske kaydedilemedi.*Sonraki adım çalıştırılmadı: Uygulamayı kapat/);
  await bekle(800);
  expect(app.windows()).toHaveLength(1);
  await app.evaluate(() => { process.mainModule.require('fs').promises.writeFile = global.__yaz; });
  expect(hatalar.splice(0).filter((h) => !/\[DB\] Yazma hatası: disk dolu \(deneme\)/.test(h)), 'yalnız beklenen hata').toEqual([]);
  await kapat(app, () => soyle(app, 'Kaya Tekstil şirketini kaydet ve kapat'));
  expect(JSON.parse(fs.readFileSync(db, 'utf8'))).toMatchObject({ lastCompany: 'Kaya Tekstil' });
});

test('Masraf: sesle açılan panelde yüklenen fişin kırmızı uyarısı ve denk yevmiyesi görünür; kayıt yalnız etkin şirkete ve diske yazılır', async ({ uyg: { app, pencere, profil, db } }) => {
  const panel = pencere.locator('#masrafPanel'); const kart = pencere.locator('#masrafIcerik .ms-kart'); const bildirim = pencere.locator('#toastBar');
  const yemek = { belgeTuru: 'okc_fisi', satici: 'Lezzet Lokantası', vkn: '1460415308', tarih: '15.12.2026', belgeNo: '0046', kalemler: [{ ad: 'Izgara köfte', kategori: 'yemek', kdvOrani: '10', tutar: '*550,00' }, { ad: 'Bira 50 cl', kategori: 'yemek', kdvOrani: '20', tutar: '*240,00' }], toplamKdv: '*90,00', toplam: '*790,00' };
  const okuma = [yemek, { belgeTuru: 'pos_slip', satici: 'Kafe', tarih: '16.12.2026', toplam: '400,00' }, yemek];
  // Yalnız Gemini'nin yanıtı hazırdır; dosya seçici, görsel açma, denetim, ekran, Excel ve disk gerçektir
  await pencere.evaluate((l) => { /* eslint-disable no-undef */ store.set('gmKey', 'demo'); let i = 0; window.STUDYO_ARAC.gonder = async () => ({ ok: true, status: 200, json: { candidates: [{ content: { parts: [{ text: JSON.stringify({ belgeler: [l[i++]] }) }] } }] } }); }, okuma);
  await soyle(app, 'Kaya Tekstil şirketini kaydet'); await expect(bildirim).toContainText('Şirket kaydedildi: Kaya Tekstil');
  await soyle(app, 'masraf fişi modunu aç'); await expect(panel).toBeVisible();
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const yukle = async (ad) => { const [secici] = await Promise.all([pencere.waitForEvent('filechooser'), pencere.locator('#masrafYukleBtn').click()]); await secici.setFiles({ name: ad, mimeType: 'image/png', buffer: png }); await expect(pencere.locator('#masrafDurum')).toContainText('1 fiş okundu'); };

  await test.step('Karma fiş: kırmızı uyarı, bölünmüş ve denk yevmiye, .xlsx', async () => {
    await yukle('fis-1.png');
    await expect(kart).toContainText('Bu gider mahsuplaştırılamaz'); await expect(kart).toContainText('Karma fiş bölündü: 550,00 TL gider ve KDV, 240,00 TL KKEG');
    const satirlar = await kart.locator('.fis-tablo tbody tr').evaluateAll((l) => l.map((r) => [...r.cells].map((c) => c.textContent)).filter((r) => /^\d{3}(?:\.\d{2})?$/.test(r[0])).map((r) => [r[0], r[2], r[3]]));
    expect(satirlar).toEqual([['770.01', '500,00', ''], ['191.10', '50,00', ''], ['689', '200,00', ''], ['689', '40,00', ''], ['335', '', '790,00'], ['950', '240,00', ''], ['951', '', '240,00'], ['335', '790,00', ''], ['102', '', '790,00']]);
    await expect(kart).toContainText('2. Kayıt: Personele Ödeme Yevmiyesi');
    await kart.getByText('Masraf Yevmiyesi (.xlsx)').click(); await expect(bildirim).toContainText('.xlsx');
    const masaustu = await app.evaluate(({ app: a }) => a.getPath('desktop')); expect(path.relative(profil, masaustu)).not.toMatch(/^\.\./); expect(fs.readdirSync(masaustu).filter((x) => /\.xlsx$/.test(x))).toHaveLength(1);
    await kart.getByText('Fişi Onayla').click(); await expect(kart).toContainText('Onaylandı');
  });
  await test.step('POS slipi onaylanamaz, aynı fiş ikinci kez mükerrerdir', async () => {
    await yukle('slip.png'); await expect(kart).toContainText('POS slipi yalnız ödemeyi gösterir'); await expect(kart.getByText('Fişi Onayla')).toBeDisabled(); await expect(kart.locator('.fis-tablo')).toHaveCount(0);
    const anahtar = kart.getByLabel('Belgesiz harcamayı %100 KKEG olarak çalışana öde'); await expect(kart).toContainText('Bu gider mahsuplaştırılamaz (mali belge değil, KDV indirilemez)');
    await anahtar.click(); await expect(bildirim).toContainText('önce onaylayan yöneticinin adını yaz'); await expect(anahtar).not.toBeChecked(); // adsız açılmaz
    await kart.getByLabel('Belgesiz ödemeyi onaylayan yönetici').fill('Zeynep Arslan'); await anahtar.click(); await expect(kart.locator('.fis-tablo')).toHaveCount(3); await expect(kart).toContainText('KKEG (belgesiz harcama)400,00');
    await kart.getByText('Yevmiyeyi Kopyala').click(); await expect(bildirim).toContainText('onaylanmadan kopyalanamaz'); expect(await app.evaluate(({ clipboard }) => clipboard.readText())).not.toContain('belgesiz harcama'); // önizleme görünür, dışarı çıkmaz
    await anahtar.click(); await expect(kart.locator('.fis-tablo')).toHaveCount(0);
    await yukle('fis-1-tekrar.png'); await expect(kart).toContainText('Mükerrer fiş: aynı belge numarası M-1'); await expect(kart.getByText('Fişi Onayla')).toBeDisabled();
  });
  await test.step('Pano ve şirket yalıtımı', async () => {
    await soyle(app, 'masraf panosunu göster'); await expect(pencere.locator('#masrafPanoSekme')).toHaveAttribute('aria-pressed', 'true');
    await expect(pencere.locator('#masrafIcerik')).toContainText(/İndirilebilir gider500,00 TL.*Mahsup dışı \/ KKEG640,00 TL/);
    await soyle(app, 'Deniz Gıda şirketini kaydet'); await expect(pencere.locator('#masrafSirket')).toContainText('Deniz Gıda · 0 fiş'); await expect(pencere.locator('#masrafIcerik')).not.toContainText('500,00');
    await expect.poll(() => { const m = JSON.parse(fs.readFileSync(db, 'utf8')).masraf; return Object.entries(m || {}).filter(([, v]) => v.fisler.length).map(([ad, v]) => [ad, v.fisler.map((f) => f.durum)]); }, { message: 'disk' }).toEqual([['Kaya Tekstil', ['onaylandi', 'uyarili', 'uyarili']]]);
    expect(fs.readFileSync(db, 'utf8')).not.toMatch(/iVBORw0KGgo|base64/); // belge görüntüsü saklanmaz
  });
});

// Yeni modüller gerçek pencerede: dosya seçici, sürükle-bırak alanı, Excel yazımı ve disk gerçektir; internet ve yapay zekâ kullanılmaz
const gonder = (app, kanal) => app.evaluate(({ BrowserWindow }, k) => { BrowserWindow.getAllWindows().find((w) => /index\.html$/.test(w.webContents.getURL())).webContents.send(k); }, kanal);
// Ana süreç dosyayı önce oluşturur, sonra yazar: dosya göründüğü an boş olabilir. Okumadan önce içeriğin de yazılmış olması beklenir
const doluDosya = async (klasor, re) => { let ad = ''; await expect.poll(() => { ad = fs.readdirSync(klasor).find((x) => re.test(x)) || ''; return ad ? fs.statSync(path.join(klasor, ad)).size : 0; }, { message: `${re} dosyası yazıldı` }).toBeGreaterThan(0); return ad; };
const dosyaSec = async (pencere, dugme, ad, metin) => { const [secici] = await Promise.all([pencere.waitForEvent('filechooser'), dugme.click()]); await secici.setFiles({ name: ad, mimeType: 'text/csv', buffer: Buffer.from(metin) }); };
test('Banka ve mutabakat: ekstre fişlenir; .xlsx ile Logo, Orka ve Luca dosyaları diske denk yazılır; fark raporu iner', async ({ uyg: { app, pencere, profil } }) => {
  const ExcelJS = require('exceljs'); const bildirim = pencere.locator('#toastBar'); const banka = pencere.locator('#bolum_banka'); const masaustu = await app.evaluate(({ app: a }) => a.getPath('desktop')); expect(path.relative(profil, masaustu)).not.toMatch(/^\.\./);
  const dosya = (re) => fs.readdirSync(masaustu).filter((x) => re.test(x));
  await pencere.locator('#masrafBtn').click(); await pencere.locator('#alt_banka').click(); await expect(banka).toBeVisible(); await expect(pencere.locator('#masrafYukleBtn')).toBeHidden(); // alt sekmede yalnız kendi bölümü görünür

  await test.step('Ekstre: sınıflandırma, elle hesap, kredi taksiti ayrımı', async () => {
    await dosyaSec(pencere, banka.getByRole('button', { name: 'Banka Ekstresi Seç' }), 'ekstre.csv', 'Tarih;Açıklama;Tutar;Bakiye\n01.12.2026;GİDEN EFT ABC LTD;-10,00;90,00\n02.12.2026;TUHAF İŞLEM;-5,00;85,00\n03.12.2026;POS GÜN SONU;250,00;335,00\n04.12.2026;KREDİ TAKSİT ANAPARA 80,00 FAİZ 15,00 BSMV 5,00;-100,00;235,00');
    await expect(banka).toContainText('1 hareket için fiş çıkmadı'); await banka.locator('.bf-kod').first().fill('770'); await banka.locator('.bf-kod').first().press('Tab');
    await expect(banka).not.toContainText('için fiş çıkmadı'); await expect(banka).toContainText('Toplam Borç = Toplam Alacak: 365,00 TL');
  });
  await test.step('Dört dosya: borç = alacak, tarih ve ondalık biçimi', async () => {
    await banka.getByText('Banka Fişleri (.xlsx)').click(); await expect.poll(() => dosya(/Banka Fişleri.*\.xlsx$/).length).toBe(1);
    const satir = banka.locator('.erp-satir');
    for (const [hedef, re] of [['logo', /Logo Tiger Banka.*\.xlsx$/], ['orka', /Orka Banka.*\.csv$/], ['luca', /Luca Banka.*\.xlsx$/]]) { await satir.locator('select').first().selectOption(hedef); await satir.getByText('ERP’ye Aktar').click(); await expect.poll(() => dosya(re).length, { message: hedef }).toBe(1); await expect(bildirim).toContainText('Masaüstüne kaydedildi'); }
    const kitap = async (re) => { const w = new ExcelJS.Workbook(); await w.xlsx.readFile(path.join(masaustu, dosya(re)[0])); return w; };
    const logo = (await kitap(/Logo Tiger/)).worksheets[0]; const baslik = logo.getRow(1).values.slice(1); const B = baslik.indexOf('Borç') + 1; const A = baslik.indexOf('Alacak') + 1; let borc = 0; let alacak = 0; logo.eachRow((r, i) => { if (i > 1) { borc += Number(r.getCell(B).value) || 0; alacak += Number(r.getCell(A).value) || 0; } });
    expect([Math.round(borc * 100), Math.round(alacak * 100)]).toEqual([36500, 36500]); expect(logo.getRow(2).getCell(baslik.indexOf('Fiş Tarihi') + 1).value).toBeInstanceOf(Date);
    const orka = fs.readFileSync(path.join(masaustu, dosya(/Orka Banka/)[0]), 'utf8'); expect(orka.charCodeAt(0)).toBe(0xFEFF); expect(orka).toContain('01.12.2026;M;320;Satıcılar;01.12.2026;00001;'); expect(orka).toMatch(/;10\.00;0\.00\r\n/);
    expect((await kitap(/Luca Banka/)).worksheets[0].getRow(2).getCell(1).value).toBe(1);
  });
  await test.step('Mutabakat: iki dosya, fark raporu', async () => {
    const m = pencere.locator('#bolum_mutabakat'); await pencere.locator('#beyanBtn').click(); await pencere.locator('#alt_mutabakat').click();
    await dosyaSec(pencere, m.getByRole('button', { name: 'Bizim Muavin / Ekstre' }), 'biz.csv', 'Tarih;Belge No;Borç;Alacak\n01.12.2026;A1;100,00;0\n02.12.2026;A2;50,00;0'); await dosyaSec(pencere, m.getByRole('button', { name: 'Karşı Tarafın Ekstresi' }), 'karsi.csv', 'Tarih;Belge No;Borç;Alacak\n01.12.2026;A1;0;100,00');
    await expect(m).toContainText('Bizde Var Karşıda Yok (1)'); await m.getByText('Fark Raporu (.xlsx)').click(); await expect.poll(() => dosya(/Cari Mutabakat.*\.xlsx$/).length).toBe(1);
  });
});

test('Alt sekme açık kalmışken bildirim ve sesli komut ana görünümü açar; takvim, kapanış listesi ve başvuru kaydı diske yazılır', async ({ uyg: { app, pencere, db } }) => {
  const mevzuat = pencere.locator('#mevzuatPanel'); const kayit = () => JSON.parse(fs.readFileSync(db, 'utf8'));
  await pencere.locator('#mevzuatBtn').click(); await pencere.locator('#alt_takvim').click(); await expect(pencere.locator('#bolum_takvim .tk-kalem').first()).toBeVisible();
  await pencere.locator('#alt_kapanis').click(); await pencere.locator('#bolum_kapanis input[type=checkbox]').first().check(); await expect.poll(() => Object.keys((kayit().kapanisListesi || {}).donem || {}).length, { message: 'kapanış listesi diskte' }).toBe(1);
  await expect(pencere.locator('#mevzuatKritikBtn')).toBeHidden(); // Kapanış Listesi açıkken duyurular gizlidir

  await test.step('Bildirime tıklanınca (mevzuat-ac) duyurular görünür: kapalı panelde de açık panelde de', async () => {
    await pencere.locator('#mevzuatKapat').click(); await expect(mevzuat).toBeHidden(); await gonder(app, 'mevzuat-ac'); await expect(mevzuat).toBeVisible(); await expect(pencere.locator('#mevzuatKritikBtn')).toBeVisible(); await expect(pencere.locator('#bolum_kapanis')).toBeHidden();
    await pencere.locator('#alt_takvim').click(); await expect(pencere.locator('#mevzuatKritikBtn')).toBeHidden(); await gonder(app, 'mevzuat-ac'); await expect(pencere.locator('#mevzuatKritikBtn')).toBeVisible();
  });
  await test.step('Başvuru kaydedilir; sesle açılan Prova ana görünümdedir', async () => {
    const b = pencere.locator('#bolum_basvuru'); await pencere.locator('#provaBtn').click(); await pencere.locator('#alt_basvuru').click(); await b.getByText('Yeni Başvuru').click();
    await b.locator('label', { hasText: 'Şirket adı' }).locator('input').fill('Kaya A.Ş.'); await b.locator('label', { hasText: 'Pozisyon' }).locator('input').fill('Finans Uzmanı'); await b.getByText('Başvuruyu Kaydet').click();
    await expect(pencere.locator('#toastBar')).toContainText('Başvuru kaydedildi'); await expect.poll(() => (kayit().basvurular || []).map((x) => x.sirket), { message: 'başvuru diskte' }).toEqual(['Kaya A.Ş.']);
    await pencere.locator('#anaMenuBtn').click(); await soyle(app, 'provayı aç'); await expect(pencere.locator('#provaPanel')).toBeVisible(); await expect(pencere.locator('#provaNextBtn')).toBeVisible(); await expect(b).toBeHidden();
  });
});

test('Tembel yükleme ve yeni geliştirmeler: Beyan ve Masraf açılışta yüklenmez, ilk kullanımda gelir; kısa tarih, kural öğrenme, odak ve fiş no gerçek pencerede çalışır', async ({ uyg: { app, pencere, profil } }) => {
  const ExcelJS = require('exceljs'); const bildirim = pencere.locator('#toastBar'); const banka = pencere.locator('#bolum_banka'); const masaustu = await app.evaluate(({ app: a }) => a.getPath('desktop')); expect(path.relative(profil, masaustu)).not.toMatch(/^\.\./);
  const tur = () => pencere.evaluate(() => ['BEYANNAME', 'SOZLESME', 'CARIMUT', 'MASRAF', 'BANKA', 'UBLTOPLU'].map((k) => typeof window[k]));
  await test.step('Açılış: ağır modüller yok, canlı hat ve her zaman gereken modüller hazır', async () => {
    expect(await tur()).toEqual(['undefined', 'undefined', 'undefined', 'undefined', 'undefined', 'undefined']);
    expect(await pencere.evaluate(() => [window.TEMBEL.hazir('beyan'), window.TEMBEL.hazir('masraf'), typeof window.STUDYO_ARAC, typeof window.MODUL, typeof window.HIZLI, typeof window.TAKVIM, typeof window.SENKRON, typeof window.SILME, typeof startListening])).toEqual([false, false, 'object', 'object', 'object', 'object', 'object', 'object', 'function']);
  });
  await test.step('Beyan düğmesine ilk basış modülü yükler ve paneli açar; Masraf dokunulmadan kalır', async () => {
    await pencere.locator('#beyanBtn').click(); await expect(pencere.locator('#beyanPanel')).toBeVisible(); await expect(pencere.locator('#beyanKatalogIc button').first()).toBeVisible(); await expect(pencere.locator('#alt_mutabakat')).toBeVisible(); await expect(pencere.locator('#alt_sozlesme')).toBeVisible();
    expect(await tur()).toEqual(['object', 'object', 'object', 'undefined', 'undefined', 'undefined']); await pencere.locator('#beyanBtn').click(); await expect(pencere.locator('#beyanPanel')).toBeHidden(); // ikinci basış her zamanki gibi kapatır
  });
  await test.step('Sesli komut Masraf modülünü yükleyip açar; alt sekmeler gelir', async () => {
    await soyle(app, 'masraf fişi modunu aç'); await expect(pencere.locator('#masrafPanel')).toBeVisible(); expect(await tur()).toEqual(['object', 'object', 'object', 'object', 'object', 'object']); await pencere.locator('#alt_banka').click(); await expect(banka).toBeVisible();
  });
  await test.step('Banka: kısa tarih okunur, 30 Şubat fişlenmez; hesap yazılırken kutu yerinde kalır; tek tıkla kural öğrenilir', async () => {
    await dosyaSec(pencere, banka.getByRole('button', { name: 'Banka Ekstresi Seç' }), 'ekstre.csv', 'Tarih;Açıklama;Tutar;Bakiye\n1.3.26;TUHAF İŞLEM 4411;-5,00;95,00\n02.03.26;GİDEN EFT ABC;-10,00;85,00\n3/3/26;TUHAF İŞLEM 4522;-7,00;78,00\n30.02.26;GİDEN EFT XYZ;-1,00;77,00');
    await expect(banka).toContainText('3 hareket için fiş çıkmadı'); await expect(banka).toContainText('Tarih okunamadı: "30.02.26"'); await expect(banka).toContainText('01.03.2026');
    const kutu = banka.locator('article', { hasText: 'TUHAF İŞLEM 4411' }).locator('.bf-kod'); const tutamac = await kutu.elementHandle(); await kutu.click(); await pencere.keyboard.type('770'); await pencere.keyboard.press('Tab');
    await expect(banka).toContainText('2 hareket için fiş çıkmadı'); expect(await tutamac.evaluate((e) => e.isConnected && e.value === '770')).toBe(true); expect(await pencere.evaluate(() => document.activeElement && document.activeElement.classList.contains('bf-kod'))).toBe(true); // odak sıradaki kutuya geçti, sayfaya düşmedi
    await banka.getByRole('button', { name: 'Bu açıklamayı hep 770 hesabına yaz' }).click(); await expect(bildirim).toContainText('Kural eklendi: "tuhaf islem" → 770'); await expect(banka).toContainText('1 hareket için fiş çıkmadı'); await expect(banka.getByRole('button', { name: 'Bu açıklamayı hep 770 hesabına yaz' })).toHaveCount(0);
  });
  await test.step('ERP: başlangıç fiş no ve hesap eşleme dosyaya yazılır, sıradaki numara ilerler', async () => {
    const ayar = banka.locator('.erp-ayar'); await ayar.locator('summary').click(); await ayar.locator('.erp-esleme').fill('320 = 320.01.004'); await ayar.getByRole('button', { name: 'Eşlemeyi Kaydet' }).click(); await expect(bildirim).toContainText('1 hesap eşlemesi kaydedildi');
    await ayar.locator('.erp-no').fill('124'); await ayar.locator('.erp-no').press('Tab'); await banka.locator('.erp-satir').getByText('ERP’ye Aktar').click(); const dosya = () => fs.readdirSync(masaustu).filter((x) => /Logo Tiger Banka.*\.xlsx$/.test(x)); await expect.poll(() => dosya().length).toBe(1); await doluDosya(masaustu, /Logo Tiger Banka.*\.xlsx$/);
    const w = new ExcelJS.Workbook(); await w.xlsx.readFile(path.join(masaustu, dosya()[0])); const s = w.worksheets[0]; const satirlar = []; s.eachRow((r, i) => { if (i > 1) satirlar.push(`${r.getCell(2).value} ${r.getCell(5).value}`); });
    expect(satirlar).toEqual(['00124 770', '00124 102', '00125 320.01.004', '00125 102', '00126 770', '00126 102']); await expect(ayar.locator('.erp-no')).toHaveValue('127'); await expect(ayar).toContainText('sıradaki fiş 00127 · 1 hesap eşlemesi kayıtlı');
  });
});

test('Göz Teması: cevap tek bakışta sığar (yazı boyu + şerit yüksekliği); uzun cevap pürüzsüz akar, fare / tekerlek / düğme ile durur', async ({ uyg: { app, pencere } }) => {
  test.setTimeout(120000);
  const kutu = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds());
  const cumle = 'Dönem sonunda önce mizanı çıkarır, sonra envanter ve mutabakat kayıtlarını tek tek kontrol ederim. ';
  const cevapla = (soru, n) => pencere.evaluate(([q, t]) => { showCard(q, t); }, [soru, cumle.repeat(n).trim()]); // eslint-disable-line no-undef
  const olcu = () => pencere.evaluate(() => {
    const a = document.getElementById('answerBox'); const kart = a.querySelector('.qa-card:last-child'); const cs = getComputedStyle(kart.querySelector('.qa-a'));
    const kesir = new DOMMatrixReadOnly(getComputedStyle(kart).transform).m42;
    return { sinif: document.documentElement.className, font: parseFloat(cs.fontSize), satir: parseFloat(cs.lineHeight), ust: a.scrollTop, konum: a.scrollTop - kesir, yuk: a.clientHeight, icerik: a.scrollHeight,
      kart: kart.getBoundingClientRect().height, cubuk: a.offsetWidth - a.clientWidth, maske: getComputedStyle(a).maskImage || getComputedStyle(a).webkitMaskImage, dugme: getComputedStyle(document.getElementById('gozAkisBtn')).display };
  });
  const once = await kutu(); let orta = { x: 0, y: 0 };
  await pencere.locator('#gozBtn').click();
  await expect(pencere.locator('html')).toHaveClass(/\bgoz\b/);
  await expect.poll(async () => yakin(await kutu(), { width: 640, height: 120 })).toBe(true);
  // Gerçek fare imleci şeridin üstünde ya da büyüyeceği alanda duruyorsa şerit ondan uzağa taşınır (kullanıcı sürüklemiş gibi; şerit yeni yerinde büyür).
  // Pencere boyutu değişince işletim sistemi duran imleç için de fare olayı yollar. Uygulamada bu sorun değildir (konum değişmez), ama testin kendi
  // fare olaylarıyla karışınca imleç "iki yer arasında gidip geliyor" görünür ve fare duraklatması devreye girer: Windows'taki
  // "akış kendiliğinden başlar — Received: 0" hatasının nedeni buydu (imleç şeridin açıldığı yerde bırakılmıştı).
  const tasima = await app.evaluate(({ BrowserWindow, screen }) => {
    const w = BrowserWindow.getAllWindows()[0]; const b = w.getBounds(); const c = screen.getCursorScreenPoint(); const wa = screen.getDisplayMatching(b).workArea;
    // Şerit 240 px'e kadar yukarı büyür: imleç o alanın da dışında kalmalı. pay: çevrede bırakılan güvenlik boşluğu
    const yakinda = (k, pay) => c.x >= k.x - pay && c.x <= k.x + k.width + pay && c.y >= k.y + k.height - 250 - pay && c.y <= k.y + k.height + pay;
    if (!yakinda(b, 80)) return { imlec: c, tasindi: false };
    // Sol / sağ kenar × aynı yükseklik / üst / alt; geniş boşlukla yer bulunamazsa (küçük ekran) dar boşlukla yeniden denenir
    const adaylar = [wa.x, wa.x + wa.width - b.width].flatMap((x) => [b.y, wa.y + 340, wa.y + wa.height - b.height].map((y) => ({ ...b, x, y })));
    const hedef = adaylar.find((k) => !yakinda(k, 80)) || adaylar.find((k) => !yakinda(k, 16));
    if (hedef) w.setBounds(hedef);
    return { imlec: c, tasindi: !!hedef, hedef };
  });
  test.info().annotations.push({ type: 'gerçek imleç', description: JSON.stringify(tasima) });
  if (tasima.tasindi) await expect.poll(async () => yakin(await kutu(), tasima.hedef), { message: 'şerit gerçek imleçten uzağa taşındı' }).toBe(true);
  const serit = await kutu(); const alt = serit.y + serit.height;
  await pencere.mouse.move(2, 2); // fare cevap alanının dışında
  // Akış beklenen durumda değilse hata iletisine NEDEN durduğu (fare / elle / bekleme / söz takibi) ve şeride gelen son fare olayları yazılır
  await pencere.evaluate(() => {
    window.__fare = []; const a = document.getElementById('answerBox');
    for (const ad of ['pointerenter', 'pointermove', 'pointerleave']) a.addEventListener(ad, (e) => { window.__fare.push(`${Math.round(performance.now())} ${ad.slice(7)} ${Math.round(e.screenX)},${Math.round(e.screenY)}${e.isTrusted ? '' : ' (test)'}`); if (window.__fare.length > 40) window.__fare.shift(); });
  });
  const bilgi = async () => {
    const sayfa = await pencere.evaluate(() => `${JSON.stringify(window.gozAkisDurum())} · şimdi ${Math.round(performance.now())} · şeride gelen son fare olayları: ${window.__fare.slice(-10).join(' | ') || 'yok'}`);
    const g = await app.evaluate(({ BrowserWindow, screen }) => { const k = BrowserWindow.getAllWindows()[0].getBounds(); const c = screen.getCursorScreenPoint(); return { c, k, ust: c.x >= k.x && c.x <= k.x + k.width && c.y >= k.y && c.y <= k.y + k.height }; });
    return `${sayfa} · gerçek imleç ${g.c.x},${g.c.y}: ${g.ust ? 'ŞERİDİN ÜSTÜNDE (test sürerken fareye dokunulmuş olabilir)' : 'şeridin dışında'} · şerit ${JSON.stringify(g.k)}`;
  };

  await test.step('Kısa cevap: 120 px şerit, büyük yazı, kaydırma yok', async () => {
    await cevapla('Kısa soru?', 1);
    await expect.poll(async () => (await olcu()).font).toBeGreaterThanOrEqual(17);
    const o = await olcu();
    expect(o.font).toBeLessThanOrEqual(18); expect(o.kart).toBeLessThanOrEqual(o.yuk + 0.5); expect(o.cubuk).toBe(0); expect(o.dugme).toBe('none'); expect(o.sinif).not.toMatch(/goz-akis/);
    expect(yakin(await kutu(), { width: 640, height: 120 })).toBe(true);
  });

  await test.step('Orta cevap: şerit yukarı doğru yükselir (en çok 240 px), cevabın tamamı görünür, hiçbir satır kesilmez', async () => {
    await cevapla('Orta soru?', 4);
    await expect.poll(async () => (await kutu()).height).toBeGreaterThan(150);
    await expect.poll(async () => { const o = await olcu(); return o.kart <= o.yuk + 0.5; }, { message: 'cevabın tamamı tek bakışta' }).toBe(true);
    const k = await kutu(); const o = await olcu();
    expect(k.height).toBeLessThanOrEqual(244); expect(Math.abs(k.y + k.height - alt)).toBeLessThanOrEqual(4); expect(yakin(k, { x: serit.x, width: serit.width }), 'yatay yer ve genişlik aynı').toBe(true);
    expect(o.font).toBeGreaterThanOrEqual(13); expect(o.font).toBeLessThanOrEqual(18); expect(o.ust).toBe(0); expect(o.cubuk).toBe(0); expect(o.sinif).not.toMatch(/goz-akis/);
  });

  await test.step('Uzun cevap: tam satıra oturan pencere, gizli kaydırma çubuğu, kenar geçişi ve 60 kare/sn pürüzsüz akış', async () => {
    await cevapla('Uzun soru?', 16);
    await expect(pencere.locator('html')).toHaveClass(/\bgoz-akis\b/);
    await expect(pencere.locator('#gozAkisBtn')).toBeVisible();
    await expect.poll(async () => { const o = await olcu(); const satirSayisi = o.yuk / o.satir; return Math.abs(satirSayisi - Math.round(satirSayisi)) * o.satir; }, { message: 'görünen alan tam satır' }).toBeLessThan(1.5);
    const ilk = await olcu();
    expect((await kutu()).height).toBeLessThanOrEqual(244); expect(ilk.icerik).toBeGreaterThan(ilk.yuk + 20); expect(ilk.cubuk).toBe(0); expect(ilk.maske).toMatch(/linear-gradient/); expect(ilk.font).toBeGreaterThanOrEqual(13);
    expect(ilk.ust, 'akış hemen değil, kısa bir süre sonra başlar').toBe(0);
    // İmleç şeridin üstünde hareketsiz duruyor (şerit imlecin altında açıldı / yükseldi): akış yine kendiliğinden başlar
    let onceki = null; await expect.poll(async () => { const k = await kutu(); const ayni = !!onceki && yakin(k, onceki) && yakin(onceki, k); onceki = k; return ayni; }, { intervals: [250], message: 'şerit son boyutuna oturdu' }).toBe(true);
    const alan = await pencere.locator('#answerBox').boundingBox(); orta = { x: Math.round(alan.x + alan.width / 2), y: Math.round(alan.y + alan.height / 2) };
    // Önce imleç şeridin dışına alınır ve beklenir: izleyici, hangi kaynaktan gelirse gelsin (gerçek imleç, önceki adımlar) eski konumu unutur
    await pencere.mouse.move(3, 3); await bekle(500);
    await pencere.mouse.move(orta.x, orta.y);
    // Tek bir konum sıçraması da tutmaz (pencere boyutu değişince duran imleç için gelen olay). Önceki olaydan 400 ms'den uzun süre sonra gelir:
    // art arda iki yer değiştirme bilerek "imleç oynuyor" sayılır
    await bekle(700);
    await pencere.evaluate(([x, y]) => document.getElementById('answerBox').dispatchEvent(new PointerEvent('pointermove', { pointerType: 'mouse', screenX: x + 400, screenY: y - 300, clientX: x, clientY: y, bubbles: true })), [orta.x, orta.y]);
    await expect.poll(async () => ((await olcu()).konum > 2 ? 'akıyor' : `akmıyor → ${await bilgi()}`), { timeout: 20000, message: 'akış kendiliğinden başlar' }).toBe('akıyor');
    await expect(pencere.locator('html')).toHaveClass(/\bgoz-yukari\b/);
    // Bir saniye boyunca her karede konum: geri gitmez, sıçramaz, ekran tazeleme hızında ilerler
    const iz = await pencere.evaluate(() => new Promise((bitti) => {
      const a = document.getElementById('answerBox'); const kart = a.querySelector('.qa-card:last-child'); const l = []; const t0 = performance.now();
      const kare = () => { l.push(a.scrollTop - new DOMMatrixReadOnly(getComputedStyle(kart).transform).m42); if (performance.now() - t0 < 1000) requestAnimationFrame(kare); else bitti(l); };
      requestAnimationFrame(kare);
    }));
    const adim = iz.slice(1).map((v, i) => v - iz[i]);
    expect(iz.length, 'kare sayısı').toBeGreaterThan(25);
    expect(Math.min(...adim), 'geri gitmez').toBeGreaterThanOrEqual(-0.01); expect(Math.max(...adim), 'sıçramaz').toBeLessThan(3);
    expect(adim.filter((d) => d > 0).length, 'karelerin çoğunda kesirli piksel ilerler').toBeGreaterThan(iz.length * 0.6);
  });

  const duruyor = async (ms = 700) => { const a = (await olcu()).konum; await bekle(ms); const b = (await olcu()).konum; return Math.abs(b - a) < 0.01 ? 'duruyor' : `kaydı (${a} → ${b}) → ${await bilgi()}`; };
  const akiyor = (mesaj) => expect.poll(async () => { const a = (await olcu()).konum; await bekle(400); return (await olcu()).konum - a > 0.2 ? 'akıyor' : `akmıyor → ${await bilgi()}`; }, { timeout: 15000, message: mesaj }).toBe('akıyor');

  await test.step('Fare üstüne gelince ve tekerlekte anında durur; ayrılınca sürer', async () => {
    await akiyor('hareketsiz imleç akışı tutmaz');
    await pencere.mouse.move(orta.x + 60, orta.y + 10, { steps: 8 }); // kullanıcı imleci şeridin üstünde oynattı
    expect(await duruyor(), 'fare üstünde oynayınca durur').toBe('duruyor');
    const tekerOnce = (await olcu()).ust;
    await pencere.mouse.wheel(0, -30); await bekle(600); // tekerleğin kendi kaydırması bitsin
    expect((await olcu()).ust, 'tekerlek kullanıcının istediği yöne kaydırır').toBeLessThan(tekerOnce);
    expect(await duruyor(), 'tekerlekten sonra kullanıcının yerinde bekler').toBe('duruyor');
    await pencere.mouse.move(2, 2);
    await akiyor('fare ayrılınca (tekerlek beklemesi bitince) sürer');
  });

  await test.step('Duraklat / hız düğmesi ve Boşluk tuşu; mikrofon ve normal görünüm düğmeleri yerinde', async () => {
    const dugme = pencere.locator('#gozAkisBtn');
    await dugme.click(); await pencere.mouse.move(2, 2);
    await expect(pencere.locator('html')).toHaveClass(/\bgoz-durdu\b/); await expect(dugme).toHaveAttribute('aria-pressed', 'true');
    expect(await duruyor(1200), 'düğmeyle duraklatılınca fare ayrılsa da durur').toBe('duruyor');
    await pencere.evaluate(() => document.activeElement && document.activeElement.blur());
    await pencere.keyboard.press('Space');
    await expect(pencere.locator('html')).not.toHaveClass(/\bgoz-durdu\b/); await akiyor('Boşluk sürdürür');
    await expect(pencere.locator('#gozHizEtiket')).toHaveText('1×');
    const satirOnce = (await olcu()).yuk;
    await dugme.click({ button: 'right' }); await expect(pencere.locator('#gozHizEtiket')).toHaveText('1.25×'); await pencere.mouse.move(2, 2);
    await bekle(300); expect((await olcu()).yuk, 'yeniden ölçümde görünen satır sayısı değişmez').toBe(satirOnce);
    await expect(pencere.locator('html')).not.toHaveClass(/\bgoz-durdu\b/); await akiyor('hız değişince akış sürer');
    await expect(pencere.locator('#gozDinleBtn')).toBeVisible(); await expect(pencere.locator('#gozNormalBtn')).toBeVisible();
    const [d, n, a] = await Promise.all(['#gozDinleBtn', '#gozNormalBtn', '#gozAkisBtn'].map((s) => pencere.locator(s).boundingBox()));
    expect(d.y + d.height).toBeLessThanOrEqual(n.y + 0.5); expect(n.y + n.height, 'düğmeler üst üste binmez').toBeLessThanOrEqual(a.y + 0.5);
  });

  await test.step('Söz takibi: şerit adayın okuduğu satıra gelir, susunca bekler; söz kopunca okuma hızına döner', async () => {
    const cevap = ['Dönem sonunda önce mizanı çıkarır, sonra envanter kayıtlarını kontrol ederim.', 'Kasa ve banka mutabakatlarını tek tek yaparım.', 'Geçen yıl 12.000 lira tutarında bir farkı bu şekilde yakaladım.', 'Amortisman ve reeskont kayıtlarını atarım.', 'Şüpheli alacaklar için karşılık ayırırım.', 'Stok sayım farklarını ilgili hesaplara aktarırım.', 'Gelir ve gider tahakkuklarını dönemsellik ilkesine göre kaydederim.', 'Kur farklarını değerleme günü kuruyla hesaplarım.', 'Yansıtma hesaplarını kapatır, gelir tablosu hesaplarını devrederim.', 'Geçici vergi beyannamesini hazırlar, yüzde 20 oranını kontrol ederim.', 'Son olarak mizanı yeniden alır ve bilanço ile karşılaştırırım.', 'Bu süreç genelde 3 gün sürer.', 'Yönetime kısa bir kapanış raporu sunarım.', 'Denetçinin sorularına hazırlıklı olurum.', 'Eksik belgeleri ilgili birimlerden yazılı olarak isterim.', 'Kapanış sonrası kontrol listesini imzalayıp arşivlerim.'];
    const soyle = (soz, kesin = true) => pencere.evaluate(([s, k]) => { window.gozSoz(s, k); }, [soz, kesin]);
    const satirUstu = (i) => pencere.evaluate((n) => { const a = document.getElementById('answerBox'); const s = a.querySelectorAll('.qa-card:last-child .tp-line')[n]; return s.getBoundingClientRect().top - a.getBoundingClientRect().top; }, i);
    await pencere.mouse.move(2, 2);
    await pencere.evaluate((t) => { showCard('Dönem sonu?', t); }, cevap.join(' ')); // eslint-disable-line no-undef
    await expect.poll(async () => { const o = await olcu(); return o.ust === 0 && /goz-akis/.test(o.sinif) && !/goz-yukari/.test(o.sinif); }, { message: 'yeni cevap baştan başlar' }).toBe(true);
    await soyle('dönem sonunda önce mizanı', false);
    await expect(pencere.locator('html')).toHaveClass(/\bgoz-soz\b/); await expect(pencere.locator('#gozHizEtiket')).toHaveText('söz');
    expect(await duruyor(1500), 'ilk satırlar okunurken şerit yerinde bekler (süreli akış devrede değil)').toBe('duruyor');
    await soyle('kur farklarını değerleme günü kuruyla hesaplarım');
    await expect.poll(async () => (await olcu()).ust, { message: 'şerit okunan satıra gelir' }).toBeGreaterThan(30);
    await expect.poll(() => duruyor(500)).toBe('duruyor');
    const o = await olcu(); const ust = await satirUstu(7);
    expect(ust, 'okunan satır görünen alanın üst yarısında').toBeGreaterThanOrEqual(0); expect(ust).toBeLessThan(o.yuk * 0.5);
    expect(Math.abs(o.ust / o.satir - Math.round(o.ust / o.satir)) * o.satir, 'dururken tam satırda').toBeLessThan(1.5);
    expect(await duruyor(2500), 'aday susunca bekler').toBe('duruyor');
    for (let i = 0; i < 5; i++) await soyle('aslında ben o dönemde başka bir şirkette çalışıyordum');
    await expect(pencere.locator('html')).not.toHaveClass(/\bgoz-soz\b/); await expect(pencere.locator('#gozHizEtiket')).toHaveText('1.25×');
    await akiyor('söz cevaptan kopunca okuma hızında sürer');
  });

  await test.step('Konuşma iskeleti: düğmeyle 3–4 kısa ifade, şerit küçülür; cevaba tıklayınca tam metin; kartın metni hiç değişmez', async () => {
    const metin = () => pencere.evaluate(() => { const a = document.querySelector('#answerBox .qa-card:last-child .qa-a'); return { tam: a.textContent, ozet: a.getAttribute('data-ozet'), gorunen: getComputedStyle(a, '::before').content, satirGizli: getComputedStyle(a.firstElementChild).display }; });
    const once = await metin(); expect(once.ozet).toBeNull();
    await pencere.locator('#gozOzetBtn').click(); await pencere.mouse.move(2, 2);
    await expect(pencere.locator('html')).toHaveClass(/\bgoz-ozet\b/); await expect(pencere.locator('#gozOzetBtn')).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(async () => yakin(await kutu(), { width: 640, height: 120 }), { message: 'iskelet 120 px şeride sığar' }).toBe(true);
    const m = await metin(); const satirlar = m.ozet.split('\n');
    expect(satirlar.length).toBeGreaterThanOrEqual(3); expect(satirlar.length).toBeLessThanOrEqual(4); expect(satirlar[0]).toBe('• Dönem sonunda önce mizanı çıkarır'); expect(m.ozet).toContain('12.000 lira');
    expect(m.tam, 'kartın metni aynı (kopyalama ve kayıt etkilenmez)').toBe(once.tam); expect(m.satirGizli).toBe('none'); expect(m.gorunen).toContain('Dönem sonunda');
    const o = await olcu(); expect(o.kart).toBeLessThanOrEqual(o.yuk + 0.5); expect(o.sinif).not.toMatch(/goz-akis/); await expect(pencere.locator('#gozAkisBtn')).toBeHidden();
    const [n, z] = await Promise.all(['#gozNormalBtn', '#gozOzetBtn'].map((s) => pencere.locator(s).boundingBox())); expect(n.y + n.height, 'düğmeler üst üste binmez').toBeLessThanOrEqual(z.y + 0.5);
    await pencere.locator('#answerBox').click(); await pencere.mouse.move(2, 2);
    await expect(pencere.locator('html')).toHaveClass(/\bgoz-akis\b/); expect((await metin()).ozet, 'takılınca tam metin açılır').toBeNull();
    await pencere.locator('#gozOzetBtn').click(); await pencere.mouse.move(2, 2);
    await expect(pencere.locator('html')).not.toHaveClass(/\bgoz-ozet\b/);
  });

  await test.step('Yeni kısa cevap şeridi 120 px’e indirir; normal görünüme dönünce pencere eski yerinde, ölçüler temiz', async () => {
    await cevapla('Yine kısa?', 1);
    await expect.poll(async () => yakin(await kutu(), serit), { message: 'şerit eski boyut ve yerine döner' }).toBe(true);
    await expect(pencere.locator('html')).not.toHaveClass(/goz-akis/); await expect(pencere.locator('#gozAkisBtn')).toBeHidden();
    expect((await olcu()).ust).toBe(0);
    await pencere.locator('#gozNormalBtn').click();
    await expect(pencere.locator('html')).not.toHaveClass(/\bgoz\b/);
    await expect.poll(async () => yakin(await kutu(), once), { message: 'pencere eski yerine ve boyutuna döner' }).toBe(true);
    expect(await pencere.evaluate(() => [document.documentElement.style.getPropertyValue('--goz-font'), document.documentElement.className.includes('goz-')])).toEqual(['', false]);
  });
});

test('Prova ölçümleri ve zayıf nokta haritası: puanlayınca süre, hız, dolgu görünür ve diske yalnız sayılar yazılır; harita, grafik ve "Zayıftan sor" çalışır', async ({ uyg: { pencere, db } }) => {
  const GUN = 86400000;
  await pencere.evaluate((G) => { /* eslint-disable no-undef */
    const t = Date.now(); store.set('provaHistory', [['kdv1', 50, 9], ['kdv1', 58, 6], ['muhsgk', 95, 1], ['kdv2', 76, 2]].map(([id, score, g], i) => ({ id, score, pass: score >= 70, ts: t - g * G, dolgu: 8 - i * 2 })));
    window.zayifIz('kisalt', 'Kur değerlemesini dönem sonunda nasıl yaparsın?'); /* eslint-enable no-undef */
  }, GUN);
  await pencere.locator('#provaBtn').click(); await expect(pencere.locator('#provaPanel')).toBeVisible();
  await pencere.locator('#provaTopic').selectOption('KDV-1'); await pencere.locator('#provaNextBtn').click();
  await expect(pencere.locator('#provaQ')).toContainText('[KDV-1]');
  const METIN = 'Yani KDV-1 beyannamesi şey takip eden ayın yirmi sekizine kadar verilir. Yani 391 hesaplanan KDV ile 191 indirilecek KDV karşılaştırılır, işte fark 360 hesaba aktarılır ve 190 devreden KDV olarak izlenir.';
  await pencere.locator('#provaAnswer').pressSequentially(METIN, { delay: 35 }); // ≈ 7 sn: dikte hızında
  await pencere.locator('#provaScoreBtn').click();
  const olcum = pencere.locator('#provaResult .prova-olcum');
  await expect(olcum).toBeVisible(); await expect(pencere.locator('#provaResult')).toContainText(/Puan: \d+\/100/);
  await expect(olcum.locator('.olcum-etiket').first()).toHaveText(/^\d+ sn$/); await expect(olcum.locator('.olcum-etiket.uyari').filter({ hasText: 'dolgu' })).toHaveText(/^dolgu %1\d/);
  await expect(olcum).toContainText(/\d+ kelime\/dk/); await expect(olcum.locator('.olcum-oneri').filter({ hasText: 'Dolgu' })).toContainText('Dolgu sözcük çok: “yani” ×2');
  const etiket = await olcum.locator('.olcum-etiket').first().boundingBox(); expect(etiket.height, 'etiketler tek satır yüksekliğinde').toBeLessThan(24);

  await pencere.locator('#provaHaritaBtn').click();
  await expect(pencere.locator('#haritaBox')).toBeVisible(); await expect(pencere.locator('#haritaHead')).toHaveText(/^2 zayıf · 1 gelişiyor · 1 hazır · \d+ denenmedi$/);
  await expect(pencere.locator('#haritaGrafik svg')).toBeVisible(); await expect(pencere.locator('#haritaGrafik')).toContainText('Son 5 prova');
  const satir = pencere.locator('.harita-satir');
  await expect(satir.nth(0)).toContainText('Kur Değerlemesi'); await expect(satir.nth(0)).toContainText('canlıda 1 kez kısalttın / düzelttin');
  await expect(satir.nth(1)).toContainText('KDV-1'); await expect(satir.nth(1).locator('.harita-durum')).toHaveText('zayıf'); await expect(satir.nth(1)).toContainText('3 prova');
  const dolu = await satir.nth(1).locator('.harita-dolu').boundingBox(); const cubuk = await satir.nth(1).locator('.harita-cubuk').boundingBox(); expect(dolu.width).toBeGreaterThan(cubuk.width * 0.3); expect(dolu.width).toBeLessThan(cubuk.width * 0.75);
  await satir.filter({ hasText: 'Bordro ve MUHSGK' }).locator('.harita-sor').click();
  await expect(pencere.locator('#provaQ')).toContainText('[Bordro ve MUHSGK]'); await expect(pencere.locator('#provaResult')).toBeEmpty();
  await pencere.locator('#provaZayifBtn').click(); await expect(pencere.locator('#provaZayifBtn')).toHaveAttribute('aria-pressed', 'true');
  const secim = await pencere.evaluate(() => { const c = { zayif: 0, hazir: 0 }; for (let i = 0; i < 500; i++) { const g = provaPick(''); if (g.id === 'kdv1') c.zayif++; if (g.id === 'muhsgk') c.hazir++; } return c; }); // eslint-disable-line no-undef
  expect(secim.zayif, 'zayıf konu sık gelir').toBeGreaterThan(60); expect(secim.zayif).toBeGreaterThan(secim.hazir * 5);

  await pencere.evaluate(() => window.copilot.invoke('db-flush'));
  const disk = JSON.parse(fs.readFileSync(db, 'utf8')); const son = disk.provaHistory.at(-1);
  expect(Object.keys(son).sort()).toEqual(expect.arrayContaining(['dolgu', 'id', 'kelime', 'konu', 'pass', 'score', 'sn', 'ts'])); expect(son.konu).toBe('KDV-1'); expect(son.kelime).toBeGreaterThan(30); expect(son.dolgu).toBeGreaterThan(9);
  expect(disk.zayifIzler.map((x) => [x.konu, x.tur, Object.keys(x).length])).toEqual([['Kur Değerlemesi', 'kisalt', 3]]); expect(disk.provaZayifOncelik).toBe(true);
  expect(JSON.stringify([disk.provaHistory, disk.zayifIzler]), 'cevap ve soru metni diske yazılmaz').not.toMatch(/beyannamesi|dönem sonunda/);
});

// Yalnız bu bilgisayardaki (127.0.0.1) ikinci ekran sunucusuna istek; uygulamanın dışından, test sürecinden
const yerelIstek = (port, yol) => new Promise((resolve, reject) => { require('http').get({ host: '127.0.0.1', port, path: yol, agent: false }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); }).on('error', reject); });
const yerelAkis = (port, yol) => new Promise((resolve, reject) => {
  const r = require('http').get({ host: '127.0.0.1', port, path: yol, agent: false }, (res) => { const a = { kod: res.statusCode, ham: '', veriler: () => [...a.ham.matchAll(/^data: (.+)$/gm)].map((m) => m[1]), kapat: () => r.destroy() }; res.setEncoding('utf8'); res.on('data', (c) => { a.ham += c; }); res.on('error', () => {}); resolve(a); });
  r.on('error', reject);
});

test('İkinci ekran: Ayarlar\'dan açılır, karekod adresi taşır; telefon sayfası şifreli cevabı açar, tek bakışta sığdırır, uzun cevabı akıtır; kapatınca sunucu durur', async ({ uyg: { app, pencere, hatalar } }) => {
  test.setTimeout(120000);
  const E2 = require('../main/ikinci_ekran.js'); const KAREKOD = require('../renderer/karekod.js');
  await ayarlariAc(pencere);
  const kutu = pencere.locator('#ekran2Kutu'); const dugme = kutu.locator('button').first(); const durum = kutu.locator('[role=status]');
  await dugme.scrollIntoViewIfNeeded(); await expect(dugme).toHaveText('Telefonu İkinci Ekran Yap'); await expect(durum).toHaveText('Kapalı'); await expect(kutu.locator('svg')).toHaveCount(0);
  expect(await pencere.evaluate(async () => (await window.copilot.invoke('ekran2-bilgi')).acik), 'uygulama açıldığında sunucu kapalıdır').toBe(false);

  await dugme.click(); await expect(dugme).toHaveText('İkinci Ekranı Kapat'); await expect(durum).toHaveText('Açık: telefon bekleniyor');
  const adres = await kutu.locator('.ekran2-adres').textContent(); const m = adres.match(/^http:\/\/127\.0\.0\.1:(\d+)\/([\w-]{22})\/#([\w-]{43})$/); expect(m, `adres biçimi: ${adres.replace(/#.*/, '#…')}`).toBeTruthy();
  const port = Number(m[1]); const yol = m[2]; const anahtar = Buffer.from(m[3], 'base64url');
  expect(await kutu.locator('.ekran2-kare svg path').getAttribute('d'), 'karekod ekrandaki adresi taşır').toBe(KAREKOD.yol(KAREKOD.matris(adres), 4).d);
  const kare = await kutu.locator('.ekran2-kare svg').boundingBox(); expect(kare.width).toBeGreaterThan(150); expect(Math.abs(kare.width - kare.height)).toBeLessThan(2);
  expect(await kutu.locator('.ekran2-kare').evaluate((e) => getComputedStyle(e).backgroundColor), 'koyu temada da beyaz zemin: kamera okuyabilsin').toBe('rgb(255, 255, 255)');
  expect(await yerelIstek(port, '/'), 'yolu bilmeyen istek').toBe(404); expect(await yerelIstek(port, `/${yol.split('').reverse().join('')}/`)).toBe(404);

  // Ağdan geçen veri (uygulamanın dışından dinlenir)
  const ag = await yerelAkis(port, `/${yol}/akis`); expect(ag.kod).toBe(200); await expect(durum).toHaveText('1 telefon bağlı');
  const KISA = 'Dönem sonunda önce mizanı çıkarırım.';
  await pencere.evaluate((t) => showCard('Kısa soru?', t), KISA); // eslint-disable-line no-undef
  await expect.poll(() => { const v = ag.veriler(); return v.length ? E2.sifreCoz(anahtar, v.at(-1)).c : null; }, { timeout: 5000, message: 'şifreli cevap ağdan geçer ve anahtarla açılır' }).toEqual([KISA]);
  expect(ag.ham, 'ağda açık metin yok').not.toMatch(/mizan|Kısa soru/);
  expect(() => E2.sifreCoz(Buffer.alloc(32, 7), ag.veriler().at(-1)), 'anahtarı bilmeyen açamaz').toThrow(/İleti açılamadı/);
  ag.kapat(); await expect(durum).toHaveText('Açık: telefon bekleniyor');

  // Telefon: ön yükleyicisi olmayan, telefon boyunda ayrı bir pencere
  const [telefon] = await Promise.all([app.waitForEvent('window'), app.evaluate(({ BrowserWindow }, u) => { const w = new BrowserWindow({ width: 390, height: 780, x: 700, y: 20, useContentSize: true, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } }); w.loadURL(u); }, adres)]);
  await telefon.waitForLoadState(); await expect(telefon.locator('#baglanti')).toHaveText('Bağlı'); await expect(durum).toHaveText('1 telefon bağlı');
  expect(await telefon.evaluate(() => [typeof window.copilot, typeof window.electronAPI, typeof window.require, document.scripts.length, [...document.scripts].every((s) => s.src && !s.textContent)]), 'telefon sayfası uygulamaya erişemez; satır içi betik yok').toEqual(['undefined', 'undefined', 'undefined', 3, true]);
  await expect(telefon.locator('.satir')).toHaveText([KISA]); // geç bağlanan telefon son cevabı alır
  const tel = () => telefon.evaluate(() => { const k = document.getElementById('kutu'); const s = document.querySelector('.satir'); const kok = getComputedStyle(document.documentElement); return { ust: k.scrollTop, yuk: k.clientHeight, icerik: k.scrollHeight, satir: parseFloat(kok.getPropertyValue('--satir')), font: s ? getComputedStyle(s).fontSize : '', akis: document.documentElement.classList.contains('akis'), tasan: document.documentElement.scrollWidth > innerWidth }; });
  await expect.poll(async () => (await tel()).font).toBe('30px'); // kısa cevap büyür
  let o = await tel(); expect(o.akis).toBe(false); expect(o.icerik, 'kısa cevap kaydırmasız sığar').toBeLessThanOrEqual(o.yuk); expect(o.tasan).toBe(false); await expect(telefon.locator('#durBtn')).toBeDisabled();

  const UZUN = Array.from({ length: 14 }, (_, i) => `${i + 1}. adımda dönem sonunda önce mizanı çıkarır, sonra envanter ve mutabakat kayıtlarını tek tek kontrol ederim.`).join(' ');
  await pencere.evaluate((t) => showCard('Uzun soru?', t), UZUN); // eslint-disable-line no-undef
  await expect(telefon.locator('.satir')).toHaveCount(14); await expect.poll(async () => (await tel()).akis).toBe(true);
  o = await tel(); expect(o.font).toBe('24px'); expect(o.icerik).toBeGreaterThan(o.yuk); expect(Math.abs(o.yuk / o.satir - Math.round(o.yuk / o.satir)), 'görünen alan tam satır: yarım kesilmiş satır yok').toBeLessThan(0.05); expect(o.ust).toBe(0);
  await expect.poll(async () => (await tel()).ust, { timeout: 20000, message: 'uzun cevap kendiliğinden akar' }).toBeGreaterThan(30);
  await telefon.locator('#durBtn').click(); await expect(telefon.locator('#durBtn')).toHaveText('Sürdür'); const durdu = (await tel()).ust; await bekle(900); expect((await tel()).ust, 'duraklatınca durur').toBe(durdu);
  await telefon.locator('#durBtn').click(); await expect(telefon.locator('#durBtn')).toHaveText('Duraklat'); await expect.poll(async () => (await tel()).ust, { timeout: 15000 }).toBeGreaterThan(durdu);
  await telefon.locator('#buyukBtn').click(); await expect.poll(async () => (await tel()).font).toBe('26px'); expect(await telefon.evaluate(() => localStorage.getItem('ekran2-boy'))).toBe('26');

  // Cevaptaki işaretleme telefonda da düz yazıdır
  await pencere.evaluate(() => showCard('İşaretleme?', '<img src=x onerror="window.__saldiri=1"> yazısı düz metin olarak görünür.')); // eslint-disable-line no-undef
  await expect(telefon.locator('.satir').first()).toContainText('<img src=x'); expect(await telefon.evaluate(() => [document.querySelectorAll('#kart img').length, typeof window.__saldiri])).toEqual([0, 'undefined']);

  // Kapat: karekod silinir, port kapanır, telefon bağlantının koptuğunu yazar.
  // Bu noktadan sonra telefondaki sayfa yeniden bağlanmayı dener; tarayıcı her denemeyi konsola ağ hatası olarak yazar (beklenen tek hata türü)
  const hataEkle = hatalar.push.bind(hatalar); Object.defineProperty(hatalar, 'push', { configurable: true, value: (h) => (/net::ERR_/.test(h) ? hatalar.length : hataEkle(h)) }); // sayılamayan özellik: dizi yine [] ile eşit
  await dugme.scrollIntoViewIfNeeded(); await dugme.click(); await expect(dugme).toHaveText('Telefonu İkinci Ekran Yap'); await expect(durum).toHaveText('Kapalı'); await expect(kutu.locator('svg')).toHaveCount(0);
  await expect(telefon.locator('#baglanti')).toHaveText('Bağlantı koptu, yeniden deneniyor…'); await expect(yerelIstek(port, `/${yol}/`)).rejects.toThrow(/ECONNREFUSED|ECONNRESET|socket hang up/);
  await pencere.evaluate(() => showCard('Kapalıyken?', 'Bu cevap telefona gitmez.')); await bekle(400); await expect(telefon.locator('.satir').first()).toContainText('<img src=x'); // eslint-disable-line no-undef
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter((w) => !/index\.html$/.test(w.webContents.getURL())).forEach((w) => w.destroy()));
  await expect.poll(() => app.windows().length, { message: 'telefon penceresi kapandı' }).toBe(1);
});

test('Mülakatçı simülasyonu: ayar kapalıyken başlamaz; açılınca soru sorar, cevaba göre takip sorar ve zorluğu değiştirir; özet ve zayıf nokta haritası güncellenir', async ({ uyg: { pencere, db } }) => {
  await pencere.locator('#provaBtn').click(); await expect(pencere.locator('#provaPanel')).toBeVisible();
  await pencere.locator('#simBaslatBtn').click(); await expect(pencere.locator('#toastBar')).toContainText('Simülasyon kapalı. Ayarlar → "Mülakatçı simülasyonu"nu aç'); await expect(pencere.locator('#simKutu')).toBeHidden();
  await ayarlariAc(pencere); const ayar = pencere.locator('#simChk'); await ayar.scrollIntoViewIfNeeded(); await expect(ayar).not.toBeChecked(); await ayar.check();
  // Sahte mülakatçı: internet kapalıdır, model yerine sayfadaki bu işlev yanıt verir. Gönderilen istemler kaydedilir
  await pencere.evaluate(() => { /* eslint-disable no-undef */
    store.set('gmKey', 'gm-e2e-gizli-anahtar'); store.set('jdText', 'Muhasebe uzmanı: KDV, bordro, dönem sonu.'); window.__istem = [];
    const sorular = [['KDV-1', 'KDV-1 beyannamesini hangi tarihe kadar verirsiniz?'], ['KDV-1', 'Devreden KDV oluşursa 190 hesabı nasıl çalıştırırsınız?'], ['Kur Değerlemesi', 'Dönem sonunda dövizli cari hesapları nasıl değerlersiniz?'], ['Kur Değerlemesi', 'Değerlemede hangi kuru kullanırsınız?']];
    const puanlar = [72, 88, 40, 90]; let n = 0;
    geminiGenerateText = async ({ body, background, raw }) => { const istem = body.contents[0].parts[0].text; window.__istem.push({ istem, background, raw });
      if (!n) { n++; return { text: '```json\n' + JSON.stringify({ sonraki: { tur: 'yeni', konu: sorular[0][0], soru: sorular[0][1] } }) + '\n```' }; }
      const i = n++; const son = /"sonraki" alanına null yaz/.test(istem);
      return { text: JSON.stringify({ puan: puanlar[i - 1], guclu: 'Tarihi ve hesap kodlarını doğru söyledin.', eksik: i === 3 ? 'Değerleme kurunun TCMB döviz alış kuru olduğunu söylemedin.' : '', sonraki: son ? null : { tur: i === 2 ? 'yeni' : 'takip', konu: sorular[i][0], soru: sorular[i][1] } }) }; };
  }); /* eslint-enable no-undef */
  await pencere.locator('#provaBtn').click(); await expect(pencere.locator('#provaPanel')).toBeVisible();
  await pencere.evaluate(() => { document.getElementById('simSesChk').checked = false; }); // test sırasında hoparlörden soru okunmasın
  await pencere.locator('#simSoruSayisi').selectOption('4'); await pencere.locator('#simBaslatBtn').click();
  await expect(pencere.locator('#simKutu')).toBeVisible(); await expect(pencere.locator('#simSoru')).toHaveText('[KDV-1] KDV-1 beyannamesini hangi tarihe kadar verirsiniz?'); await expect(pencere.locator('#simDurum')).toHaveText('Soru 1/4 · zorluk: orta');
  await expect(pencere.locator('#provaQ'), 'simülasyon açıkken olağan prova alanı gizlenir').toBeHidden();
  const CEVAP = 'Yani KDV-1 beyannamesini takip eden ayın yirmi sekizine kadar veririm ve 391 ile 191 hesaplarını karşılaştırıp farkı 360 hesaba alırım.';
  const cevapla = async () => { await pencere.locator('#simCevap').fill(CEVAP); await pencere.locator('#simGonderBtn').click(); };
  await cevapla(); await expect(pencere.locator('#simDurum')).toHaveText('Soru 2/4 · zorluk: orta · takip sorusu'); await expect(pencere.locator('#simSoru')).toContainText('[KDV-1] Devreden KDV'); await expect(pencere.locator('#simCevap')).toHaveValue('');
  const ilkTur = pencere.locator('#simGecmis .sim-tur').first(); await expect(ilkTur.locator('.sim-puan')).toHaveText('72/100'); await expect(ilkTur).toContainText('Tarihi ve hesap kodlarını doğru söyledin.'); await expect(ilkTur.locator('.olcum-etiket').filter({ hasText: 'dolgu' })).toHaveText(/^dolgu %\d/);
  await cevapla(); await expect(pencere.locator('#simDurum')).toHaveText('Soru 3/4 · zorluk: zor'); await expect(pencere.locator('#simSoru')).toContainText('[Kur Değerlemesi]');
  await cevapla(); await expect(pencere.locator('#simDurum')).toHaveText('Soru 4/4 · zorluk: orta · takip sorusu');
  await cevapla(); await expect(pencere.locator('#simDurum')).toHaveText('Simülasyon bitti');
  await expect(pencere.locator('#simSonuc')).toContainText('Simülasyon bitti: ortalama 73/100 · 3/4 soru geçer puan aldı · en yüksek zorluk: zor'); await expect(pencere.locator('#simSonuc')).toContainText('En zayıf konu: Kur Değerlemesi (65) · en iyi: KDV-1 (80)');
  await expect(pencere.locator('#simSonuc')).toContainText('Değerleme kurunun TCMB döviz alış kuru olduğunu söylemedin.'); await expect(pencere.locator('#simGecmis .sim-tur')).toHaveCount(4); await expect(pencere.locator('#simCevap')).toBeHidden(); await expect(pencere.locator('#simGonderBtn')).toBeHidden();
  const istemler = await pencere.evaluate(() => window.__istem);
  expect(istemler.length, '4 soruluk oturum 5 istek gönderir').toBe(5); expect(istemler.every((x) => x.background === true && x.raw === true), 'istekler arka plan önceliğiyle gider').toBe(true);
  expect(istemler[1].istem).toContain(`ADAYIN CEVABI:\n"""${CEVAP}"""`); expect(istemler[4].istem).toContain('Bu son soruydu'); expect(JSON.stringify(istemler), 'API anahtarı isteme girmez').not.toContain('gm-e2e-gizli-anahtar');
  const tasma = await pencere.locator('#simKutu').evaluate((e) => [...e.querySelectorAll('*')].filter((x) => x.scrollWidth > x.clientWidth + 1 && getComputedStyle(x).overflowX === 'visible').map((x) => x.id || x.className)); expect(tasma, 'dar pencerede yatay taşma yok').toEqual([]);

  await pencere.locator('#simBitirBtn').click(); await expect(pencere.locator('#simKutu')).toBeHidden(); await expect(pencere.locator('#provaStats')).toContainText('4 prova · son 4 ort. 73');
  await pencere.locator('#provaHaritaBtn').click(); const satir = pencere.locator('.harita-satir');
  await expect(satir.nth(0)).toContainText('Kur Değerlemesi'); await expect(satir.nth(0).locator('.harita-durum')).toHaveText('zayıf'); await expect(satir.nth(0)).toContainText('2 prova');
  const kdv = satir.filter({ hasText: /^KDV-1/ }); await expect(kdv.locator('.harita-durum')).toHaveText('gelişiyor'); await expect(kdv).toContainText('2 prova');
  await pencere.evaluate(() => window.copilot.invoke('db-flush'));
  const disk = JSON.parse(fs.readFileSync(db, 'utf8'));
  expect(disk.simulasyon).toBe(true); expect(disk.provaHistory.map((x) => [x.id, x.konu, x.score, x.pass])).toEqual([['sim:KDV-1', 'KDV-1', 72, true], ['sim:KDV-1', 'KDV-1', 88, true], ['sim:Kur Değerlemesi', 'Kur Değerlemesi', 40, false], ['sim:Kur Değerlemesi', 'Kur Değerlemesi', 90, true]]);
  expect(JSON.stringify(disk.provaHistory), 'soru ve cevap metni diske yazılmaz').not.toMatch(/beyannamesini|hesaplarını|Devreden/);
});

test('Gecikme eğilimi: canlı cevap süreleri gün gün birikir; Ayarlar ve gecikme panosu önceki günlerle karşılaştırır; diske yalnız sayılar yazılır', async ({ uyg: { pencere, db } }) => {
  const ilkOzet = await pencere.evaluate(() => document.getElementById('gecikmeOzet').textContent); expect(ilkOzet).toMatch(/^Gecikme: henüz ölçüm yok/);
  expect(await pencere.evaluate(() => [document.getElementById('specChk').checked, store.get('speculative', true)]), 'mevcut ön hazırlık (spekülatif ön-cevap) varsayılan açık kalır').toEqual([true, true]); // eslint-disable-line no-undef
  await pencere.evaluate(() => { /* eslint-disable no-undef */
    const G = 86400000; const t = Date.now(); const gun = (i) => window.GECIKME.gunAnahtari(t - i * G); const kova = (ms, n) => { const k = new Array(60).fill(0); k[Math.floor(ms / 100)] = n; return k; };
    store.set('gecikmeGunluk', { [gun(3)]: { n: 6, hata: 0, spec: 1, ilk: kova(1450, 6), stt: kova(520, 6), model: kova(700, 6) }, [gun(2)]: { n: 8, hata: 1, spec: 3, ilk: kova(1250, 7), stt: kova(480, 7), model: kova(600, 7) }, [gun(1)]: { n: 5, hata: 0, spec: 3, ilk: kova(1050, 5), stt: kova(450, 5), model: kova(500, 5) } });
    recordLatency({ stt: 420, local: 12, modelTTFT: 380, first: 830, total: 2400, model: 'gizli-model', spec: true }); recordLatency({ stt: 400, local: 10, modelTTFT: 420, first: 870, total: 2600, spec: true }); recordLatency({ stt: 460, local: 11, modelTTFT: 500, first: 980, total: 3000 });
  }); /* eslint-enable no-undef */
  await ayarlariAc(pencere); const ozet = pencere.locator('#gecikmeOzet'); await ozet.scrollIntoViewIfNeeded();
  await expect(ozet).toHaveText(/^İlk görünüm \(medyan\): bugün 850 ms \(3 cevap\) · son 7 gün 1,3 sn, 10 cevaptan 9'u 1,5 sn altında · ön-hazır %43 · 1 hata$/);
  const grafik = pencere.locator('#gecikmeGrafik svg'); await expect(grafik).toBeVisible(); await expect(pencere.locator('#gecikmeGrafik')).toContainText('son 4 gün'); await expect(pencere.locator('#gecikmeGrafik')).toContainText('Medyan');
  const g = await grafik.boundingBox(); const kutu = await pencere.locator('#settings').boundingBox(); expect(g.width, 'grafik Ayarlar kutusuna sığar').toBeLessThanOrEqual(kutu.width); expect(g.height).toBeGreaterThan(80);
  await pencere.locator('#settingsBtn').click(); await pencere.locator('#latStatus').click(); await expect(pencere.locator('#latPanel')).toBeVisible();
  await expect(pencere.locator('#latGecmis')).toContainText('Önceki günlerle karşılaştırma (yalnız süreler saklanır): İlk görünüm (medyan): bugün 850 ms'); await expect(pencere.locator('#latGecmis svg')).toBeVisible();
  await pencere.evaluate(() => window.copilot.invoke('db-flush'));
  const disk = JSON.parse(fs.readFileSync(db, 'utf8')).gecikmeGunluk; const gunler = Object.keys(disk).sort(); expect(gunler.length).toBe(4);
  const bugun = disk[gunler.at(-1)]; expect(Object.keys(bugun).sort()).toEqual(['hata', 'ilk', 'model', 'n', 'spec', 'stt']); expect([bugun.n, bugun.hata, bugun.spec, bugun.ilk[8], bugun.ilk[9]]).toEqual([3, 0, 2, 2, 1]);
  expect(JSON.stringify(disk), 'model adı, soru ve cevap saklanmaz').toMatch(/^[\d{}\[\]:,"a-z-]+$/);
  await pencere.locator('#latStatus').click(); await ayarlariAc(pencere); await pencere.locator('#gecikmeSilBtn').scrollIntoViewIfNeeded(); await pencere.locator('#gecikmeSilBtn').click();
  await expect(ozet).toHaveText(/^Gecikme: henüz ölçüm yok/); await expect(pencere.locator('#gecikmeSilBtn')).toBeDisabled(); expect(await pencere.evaluate(() => store.get('gecikmeGunluk'))).toEqual({}); // eslint-disable-line no-undef
});

test('Kapanış: ikinci ekran açık ve bir telefon bağlıyken × ile çıkılırsa sunucu durur, hiçbir süreç askıda kalmaz', async ({ uyg: { app, pencere } }) => {
  await ayarlariAc(pencere);
  const dugme = pencere.locator('#ekran2Kutu button').first(); await dugme.scrollIntoViewIfNeeded(); await dugme.click();
  const m = (await pencere.locator('.ekran2-adres').textContent()).match(/^http:\/\/127\.0\.0\.1:(\d+)\/([\w-]{22})\/#/); expect(m).toBeTruthy();
  const ag = await yerelAkis(Number(m[1]), `/${m[2]}/akis`); await expect(pencere.locator('#ekran2Kutu [role=status]')).toHaveText('1 telefon bağlı');
  try {
    await kapat(app, () => pencere.locator('#hideBtn').click());
    await expect(yerelIstek(Number(m[1]), `/${m[2]}/`)).rejects.toThrow(/ECONNREFUSED|ECONNRESET|socket hang up/);
  } finally { ag.kapat(); }
});

/* ============================================================
 * Teklif simülatörü, mükellef panosu, nakit akışı, asistan ve telefondan belge alma (gerçek pencere, gerçek disk; model ve internet yok)
 * ============================================================ */
const dugme = (kutu, ad) => kutu.getByRole('button', { name: ad, exact: true });
const alanDoldur = async (kutu, etiket, deger) => { const i = kutu.locator('label', { hasText: etiket }).locator('input, textarea').first(); await i.fill(deger); await i.press('Tab'); };
const odakEtiketi = (pencere) => () => pencere.evaluate(() => { const l = document.activeElement && document.activeElement.closest('label'); const e = l && l.querySelector('span'); return e ? e.textContent : ''; });
const gunIso = (fark = 0) => { const d = new Date(Date.now() + 3 * 3600000 + fark * 86400000); return d.toISOString().slice(0, 10); }; // Türkiye saati (uygulamayla aynı)

test('Teklif: ekran tarifesi işlenmiş güncel yılla açılır ve 2027 bordrosuyla hesaplar; iki teklif ay ay karşılaştırılır, pazarlık planı kopyalanır, Excel diske yazılır; model provası Ayarlar’dan açılmadıkça görünmez', async ({ uyg: { app, pencere, db } }) => {
  const ExcelJS = require('exceljs'); const FIN = require('../renderer/finans.js'); const bugunTR = new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10); const aktifYil = FIN.aktifYil(bugunTR); const k = pencere.locator('#bolum_teklif'); const yilSec = k.locator('label', { hasText: 'Yıl' }).locator('select'); const bildirim = pencere.locator('#toastBar'); const kayit = () => JSON.parse(fs.readFileSync(db, 'utf8')); const masaustu = await app.evaluate(({ app: a }) => a.getPath('desktop'));
  await soyle(app, 'teklif karşılaştırmayı aç'); await expect(k).toBeVisible(); await expect(k).toContainText('Henüz teklif yok'); await expect(pencere.locator('#provaNextBtn')).toBeHidden(); // alt sekmede yalnız kendi bölümü

  await test.step('İki teklif: brüt ve net anlaşma', async () => {
    await dugme(k, 'Yeni Teklif').click(); await alanDoldur(k, 'Şirket / teklif adı', 'Kaya Tekstil'); await alanDoldur(k, 'Aylık maaş', '120.000'); await dugme(k, 'Teklifi Kaydet').click(); await expect(bildirim).toContainText('Teklif kaydedildi');
    await dugme(k, 'Yeni Teklif').click(); await alanDoldur(k, 'Şirket / teklif adı', 'Setur'); await k.locator('label', { hasText: 'Tutarlar' }).locator('select').selectOption('net'); await alanDoldur(k, 'Aylık maaş', '90.000'); await alanDoldur(k, 'Aylık yan haklar', '6.000'); await dugme(k, 'Teklifi Kaydet').click();
    await expect.poll(() => (kayit().teklifler || []).map((x) => [x.ad, x.tur, x.maas, x.yanAylik]), { message: 'teklifler diskte' }).toEqual([['Kaya Tekstil', 'brut', 120000, 0], ['Setur', 'net', 90000, 6000]]);
    // Açılış yılı: bugünün yılı, ücret tarifesi o yıl için işlendiyse (1.1.2027'den beri 2027); kayıtta elle seçim işareti yok
    if (bugunTR >= '2027-01-01') expect(aktifYil, '2027 tarifesi işlendi').toBeGreaterThanOrEqual(2027); await expect(yilSec).toHaveValue(String(aktifYil)); expect(await yilSec.locator('option').allTextContents()).toEqual(expect.arrayContaining(['2026', '2027'])); expect((kayit().teklifAyar || {}).yilElle).not.toBe(true);
    await expect(k).not.toContainText('Hesaplanamayan teklif'); await expect(k.locator('.st-ozet').first()).toContainText('Setur'); await expect(k.locator('svg').first()).toBeVisible(); // aylara göre net grafiği
  });
  await test.step('2027: kilit açık; 2027 ücret tarifesi, asgari ücret istisnası ve SGK tavanıyla hesaplanır; Excel 2027 bordrosunu taşır', async () => {
    // 2027 açılış yılıysa seçim gerekmez (kilit yok, hiçbir ayar yazılmadan hesaplanır); değilse 2027 elle seçilir
    if (aktifYil !== 2027) await yilSec.selectOption('2027'); await expect(yilSec).toHaveValue('2027'); await expect(k).toContainText('2027 · Ocak–Aralık (12 ay)'); await expect(k).not.toContainText('Hesaplanamayan teklif');
    const satirlar = k.locator('.st-tablo').first().locator('tbody tr'); await expect(satirlar).toHaveCount(2); await expect(satirlar.first()).toContainText('Setur (net)'); await expect(satirlar.first()).toContainText('1.152.000,00'); // 12 × 90.000 + 12 × 6.000
    // 120.000 brüt, Ocak 2027: matrah 102.000 × %15 = 15.300 − asgari ücret istisnası 5.478,17; damga 584,69 → net 91.593,48
    await expect(satirlar.nth(1)).toContainText('91.593,48'); await expect(satirlar.nth(1)).toContainText('81.179,53'); await expect(satirlar.nth(1)).toContainText('1.009.154,39'); await expect(satirlar.nth(1)).toContainText('-142.845,61');
    await dugme(k, 'Karşılaştırma (.xlsx)').click(); await expect(bildirim).toContainText('Masaüstüne kaydedildi'); const dosya = fs.readdirSync(masaustu).find((x) => /Teklif Karşılaştırma 2027.*\.xlsx$/.test(x)); expect(dosya).toBeTruthy();
    const w = new ExcelJS.Workbook(); await w.xlsx.readFile(path.join(masaustu, dosya)); expect(w.worksheets.map((s) => s.name)).toEqual(['Karşılaştırma', '1-Setur', '2-Kaya Tekstil']); const kaya = w.worksheets[2]; expect(kaya.getRow(13).getCell(1).value).toBe('Aralık'); expect(kaya.getRow(13).getCell(13).value).toBe(81179.53); expect(kaya.getRow(2).getCell(13).value).toBe(91593.48);
    // 2026 asgari ücretinin (33.030) biraz üstündeki teklif 2027'de hesaplanamaz: 2027 brüt asgari ücreti 42.966,00 TL
    await dugme(k, 'Yeni Teklif').click(); await alanDoldur(k, 'Şirket / teklif adı', 'Düşük'); await alanDoldur(k, 'Aylık maaş', '40.000'); await dugme(k, 'Teklifi Kaydet').click(); await expect(k).toContainText('Hesaplanamayan teklif'); await expect(k).toContainText('Düşük: 2027 brüt asgari ücreti 42.966,00 TL');
  });
  await test.step('2026: yıl elle seçilince 2026 sonuçları aynen; Excel: özet ve her teklifin 12 aylık bordrosu', async () => {
    await yilSec.selectOption('2026'); await expect(k).toContainText('2026 · Ocak–Aralık (12 ay)'); await expect(k).not.toContainText('Hesaplanamayan teklif'); // 40.000 TL 2026 asgari ücretinin üstünde
    await expect.poll(() => { const a = kayit().teklifAyar || {}; return [a.yil, a.yilElle]; }, { message: 'elle seçilen yıl diske yazılır' }).toEqual([2026, true]);
    await dugme(k.locator('article', { hasText: 'Düşük' }), 'Teklifi Düzenle').click(); await dugme(k, 'Teklifi Sil').click(); await k.getByRole('button', { name: 'Emin?' }).click(); await expect.poll(() => kayit().teklifler.map((x) => x.ad)).toEqual(['Kaya Tekstil', 'Setur']);
    const satirlar = k.locator('.st-tablo').first().locator('tbody tr'); await expect(satirlar).toHaveCount(2); await expect(satirlar.first()).toContainText('Setur (net)'); await expect(satirlar.first()).toContainText('1.152.000,00');
    await expect(satirlar.nth(1)).toContainText('980.980,03'); await expect(satirlar.nth(1)).toContainText('-171.019,97');
    await dugme(k, 'Karşılaştırma (.xlsx)').click(); await expect(bildirim).toContainText('Masaüstüne kaydedildi'); const dosya = fs.readdirSync(masaustu).find((x) => /Teklif Karşılaştırma 2026.*\.xlsx$/.test(x)); expect(dosya).toBeTruthy();
    const w = new ExcelJS.Workbook(); await w.xlsx.readFile(path.join(masaustu, dosya)); expect(w.worksheets.map((s) => s.name)).toEqual(['Karşılaştırma', '1-Setur', '2-Kaya Tekstil']); expect(w.worksheets[0].getRow(2).getCell(1).value).toBe('Setur');
    const kaya = w.worksheets[2]; expect(kaya.getRow(13).getCell(1).value).toBe('Aralık'); expect(kaya.getRow(13).getCell(13).value).toBe(79415); expect(kaya.getRow(2).getCell(13).value).toBe(90251.23); // finans şablonundaki Ocak ve Aralık neti
  });
  await test.step('Pazarlık planı: hedef yazılır, rakamlar ve cümleler çıkar, panoya kopyalanır', async () => {
    await alanDoldur(k, 'Hedef aylık net', '95.000'); await expect.poll(() => (kayit().teklifAyar || {}).hedef).toBe(95000); await expect.poll(odakEtiketi(pencere), { message: 'bölüm yeniden kurulurken odak Tab ile geçilen kutuda kalır' }).toBe('Alt sınır net (TL)');
    // Kutudan çıkmadan doğrudan düğmeye basılır: değer kaydedilir ve tek tıklama kaybolmaz
    await k.locator('label', { hasText: 'Alt sınır net' }).locator('input').fill('85.000'); await dugme(k.locator('article', { hasText: 'Kaya Tekstil' }), 'Pazarlık Planı').click(); await expect(k).toContainText('Pazarlık planı: Kaya Tekstil'); await expect.poll(() => kayit().teklifAyar.alt).toBe(85000); await expect(k).toContainText('İlk söyleyeceğin rakam (çapa)'); await expect(k).toContainText('102.000,00'); await expect(k).toContainText('Opening: "Thank you for the offer.');
    await dugme(k, 'Planı Kopyala').click(); await expect(bildirim).toContainText('panoya kopyalandı'); expect(await app.evaluate(({ clipboard }) => clipboard.readText())).toMatch(/^Pazarlık planı: Kaya Tekstil\n[\s\S]*Hedef: net 95\.000,00 TL → brüt [\d.]+,\d\d TL/);
    await expect(k).toContainText('Model destekli pazarlık provası kapalı'); await expect(dugme(k, 'Provayı Başlat')).toHaveCount(0);
  });
  await test.step('Ayar varsayılan kapalıdır, açılınca prova düğmesi gelir; elle seçilen yıl korunur', async () => {
    await expect(yilSec).toHaveValue('2026'); expect(kayit().teklifAyar.yilElle).toBe(true);
    await ayarlariAc(pencere); const chk = pencere.locator('#pazarlikChk'); await chk.scrollIntoViewIfNeeded(); await expect(chk).not.toBeChecked(); expect(kayit().pazarlikProva).not.toBe(true); await chk.check(); await expect.poll(() => kayit().pazarlikProva).toBe(true);
    await soyle(app, 'teklif karşılaştırmayı aç'); await expect(k).toBeVisible(); await expect(k).toContainText('Pazarlık planı: Kaya Tekstil'); await expect(dugme(k, 'Provayı Başlat')).toBeVisible(); // açık plan yerinde, prova kutusu geldi
  });
  await test.step('Prova: yalnız modelin yanıtı hazırdır; her tur tek istek, istem teklifi ve cevabı taşır, konuşma diske yazılmaz', async () => {
    await dugme(k, 'Provayı Başlat').click(); await expect(bildirim).toContainText('Gemini API anahtarını gir'); await expect(k.locator('.pz-ik')).toHaveCount(0); // anahtar yokken istek yok
    await pencere.evaluate(() => { /* eslint-disable no-undef */ store.set('gmKey', 'demo'); window.__istek = []; const y = ['{"ik":"Bütçemiz bu pozisyon için sınırlı; beklentiniz nedir?","not":"Önce çapayı söyle.","bitti":false}', 'Tabii: {"ik":"Yüzde beş artış ve yemek kartı önerebilirim.","not":"Somut gerekçe iyi.","bitti":true} <script>window.__saldiri=1</script>']; geminiGenerateText = async (o) => { window.__istek.push({ metin: o.body.contents[0].parts[0].text, arka: o.background, ham: o.raw, cikti: o.body.generationConfig.maxOutputTokens }); return { text: y[window.__istek.length - 1] }; }; });
    await dugme(k, 'Provayı Başlat').click(); await expect(k.locator('.pz-ik')).toHaveText(['İK: Bütçemiz bu pozisyon için sınırlı; beklentiniz nedir?']); await expect(k).toContainText('Koç: Önce çapayı söyle.');
    await k.locator('textarea.pz-cevap').fill('Sorumluluk alanıma göre aylık net 102.000 TL bekliyorum.'); await dugme(k, 'Cevabı İK’ya Gönder').click(); await expect(k.locator('.pz-ik')).toHaveCount(2); await expect(k.locator('.pz-aday')).toHaveText(['Sen: Sorumluluk alanıma göre aylık net 102.000 TL bekliyorum.']); await expect(k).toContainText('Prova bitti');
    const istek = await pencere.evaluate(() => [window.__istek, typeof window.__saldiri, document.querySelectorAll('#bolum_teklif script').length]); expect(istek[0].map((x) => [x.arka, x.ham, x.cikti])).toEqual([[true, true, 500], [true, true, 500]]); expect(istek.slice(1)).toEqual(['undefined', 0]);
    expect(istek[0][0].metin).toContain('Sen Kaya Tekstil şirketinin deneyimli İK iş ortağısın'); expect(istek[0][0].metin).toContain('aylık brüt 120.000,00 TL'); expect(istek[0][1].metin).toContain('ADAY: Sorumluluk alanıma göre aylık net 102.000 TL bekliyorum.');
    await dugme(k, 'Provayı Sıfırla').click(); await expect(dugme(k, 'Provayı Başlat')).toBeVisible(); await bekle(500); expect(JSON.stringify(kayit()), 'prova konuşması diske yazılmaz').not.toMatch(/Bütçemiz bu pozisyon|102\.000 TL bekliyorum/);
  });
});

test('2027 geçişi: had tablosu, Stüdyo bordrosu, Beyanname had kartı ve takvim gerçek pencerede 2027 tutarlarını ve son günlerini taşır; 2026 hesabı aynen durur', async ({ uyg: { pencere } }) => {
  const FIN = require('../renderer/finans.js'); const aktif = FIN.aktifYil(new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10)); const CSV = 'Hesap Kodu;Hesap Adı;Borç;Alacak\n120;Alıcılar;110000,00;\n391.01;Hesaplanan KDV %20;;10000,00\n600;Satışlar;;100000,00';
  await test.step('Tek kaynak: yalnız verilen resmî 2027 tutarları işlendi; tutarı verilmeyen 6 kalem bekliyor; 2026 tutarları yerinde', async () => {
    const t = await pencere.evaluate(() => {
      const M = window.TR_MUHASEBE_2026; const d = (k, g) => M.hadDegeri(k, g); const h = M.hadDurumu(2027);
      return { kontrol: M.HAD_KONTROL, ucret: [d('ucret.brut', '2027-01-01'), d('ucret.net', '2027-01-01'), d('ucret.gunluk', '2027-01-01'), d('sgk.taban', '2027-01-01'), d('sgk.tavan', '2027-01-01')], ucretDilim: d('gv.tarifeUcret', '2027-06-30').map((x) => x[0]), digerDilim: d('gv.tarife', '2027-06-30').map((x) => x[0]), oran: d('gv.tarife', '2027-06-30').map((x) => x[1]), istisna: [d('istisna.yemek', '2027-01-05'), d('istisna.yol', '2027-01-05'), d('gv.uyumluUst', '2027-01-05')],
        binek: [d('binek.kira', '2027-01-05'), d('binek.vergi', '2027-01-05'), d('binek.amortisman', '2027-01-05'), d('binek.amortismanVergili', '2027-01-05')], vuk: [d('vuk.fatura', '2027-01-05'), d('vuk.demirbas', '2027-01-05'), d('vuk.supheli', '2027-01-05'), d('vuk.earsiv', '2027-12-31'), d('vuk.earsiv', '2028-01-01'), d('vuk.bilgiFisi', '2027-01-05'), d('dhv', '2027-01-05')], bilanco: d('vuk.bilanco', '2027-01-05'), damga: ['ust', 'beyanKdv', 'beyanMuhsgk', 'beyanGelir', 'beyanKurumlar', 'sgkBelge', 'bilanco', 'gelirTablosu'].map((k) => d(`damga.${k}`, '2027-01-05')),
        eski: [d('ucret.brut', '2026-12-31'), d('sgk.tavan', '2026-12-31'), d('binek.kira', '2026-12-31'), d('vuk.fatura', '2026-12-31'), d('vuk.earsiv', '2026-12-31'), d('dhv', '2026-12-31'), d('damga.ust', '2026-12-31')], kesin: h.kesin.length, bekleyen: h.bekliyor.map((x) => x.anahtar).sort(), bekleyenTutar: h.bekliyor.map((x) => x.deger), aktif: window.FINANS.aktifYil('2027-01-01') };
    });
    expect(t).toEqual({ kontrol: '2027-01-01', ucret: [42966, 36521.1, 1432.2, 42966, 386694], ucretDilim: [0, 240000, 500000, 1900000, 6700000], digerDilim: [0, 240000, 500000, 1270000, 6700000], oran: [15, 20, 27, 35, 40], istisna: [380, 200, 15000000], binek: [58000, 1500000, 1700000, 3300000], vuk: [15000, 15000, 31000, 5000, 0, 'kaldırıldı', 2.5], bilanco: { alis: 3100000, satis: 4400000, hizmet: 1500000 }, damga: [37218933, 1011.1, 1201.2, 1520.5, 2052.6, 752.6, 787.8, 376],
      eski: [33030, 297270, 46000, 12000, 3000, 5, 29115961.1], kesin: 35, bekleyen: ['dkv', 'harc.tarife', 'kdv.iadeAlt', 'ucret.destek', 'viv', 'vuk.usulsuzluk'], bekleyenTutar: [null, null, null, null, null, null], aktif: 2027 });
  });
  await test.step('Stüdyo: bordro şablonu güncel yılla açılır; 2027 asgari ücreti 42.966,00 → 36.521,10, SGK tavanı 386.694; 2026 sonucu 33.030 → 28.075,50', async () => {
    await pencere.locator('#studyoBtn').click(); const s = pencere.locator('#studyoPanel'); await expect(s).toBeVisible(); await s.locator('summary', { hasText: 'Finans şablonları' }).click(); await s.locator('#studyoSablon').selectOption('bordro');
    const f = s.locator('#studyoSablonForm'); const yil = f.locator('label', { hasText: 'Yıl' }).locator('select'); const brut = f.locator('label', { hasText: 'Aylık brüt' }).locator('input'); const sonuc = s.locator('#studyoSonuc'); await expect(yil).toHaveValue(String(aktif));
    await yil.selectOption('2027'); await brut.fill('42.966'); await s.locator('#studyoHesapla').click(); await expect(sonuc).toContainText('Ocak net36.521,10'); await expect(sonuc).toContainText('2027 parametreleri: ücret tarifesi GVK md. 103 (337 S.No. GVK GT, RG 31.12.2026/33477 5. Mük.), SGK tavanı 386.694 TL.');
    await brut.fill('60.000'); await s.locator('#studyoHesapla').click(); await expect(sonuc).toContainText('Ocak net48.698,88'); // matrah 51.000 × %15 − 5.478,17 istisna; damga 129,29
    await yil.selectOption('2026'); await brut.fill('33.030'); await s.locator('#studyoHesapla').click(); await expect(sonuc).toContainText('Ocak net28.075,50'); await expect(sonuc).toContainText('SGK tavanı 297.270 TL');
    await s.locator('#studyoSablon').selectOption('amortisman'); await expect(f.locator('label', { hasText: 'Alım yılı' }).locator('select')).toHaveValue(String(aktif));
  });
  await test.step('Beyanname: Ocak 2027 son günleri (28 Şubat Pazar → KDV-1 1 Mart) ve had kartı: 35 kural kesin, 6 had işlenmedi; işlenmeyen için rakam yok', async () => {
    await pencere.locator('#beyanBtn').click(); const b = pencere.locator('#beyanPanel'); await expect(b).toBeVisible(); await expect.poll(() => pencere.evaluate(() => typeof window.BEYAN_ARAC), { message: 'Beyan grubu yüklendi' }).toBe('object');
    await pencere.locator('#beyanYil').selectOption('2027'); await pencere.locator('#beyanAy').selectOption('1'); await dosyaSec(pencere, pencere.locator('#beyanDosyaBtn'), 'mizan.csv', CSV); const kok = pencere.locator('#beyanSonuc');
    const beyanname = (id) => kok.locator(`.st-kart[data-beyan="${id}"]`); // kimlikle bulunur: had kartı da "muhtasar ve prim hizmet beyannamesi" adını (damga tutarı) taşır
    for (const [id, ad, son] of [['kdv1', '1 No.lu KDV Beyannamesi', '01.03.2027'], ['muhsgk', 'Muhtasar ve Prim Hizmet Beyannamesi', '26.02.2027'], ['kdv2', '2 No.lu KDV Beyannamesi', '25.02.2027']]) { await expect(beyanname(id)).toContainText(ad); await expect(beyanname(id)).toContainText(`Son gün ${son}`); }
    const kart = kok.locator('.st-kart', { hasText: '2027 oran ve hadleri' }); await expect(kart).toContainText('35 kural kesinleşti'); await expect(kart).toContainText('2027 için 6 had uygulamaya henüz işlenmedi: tahmin yazılmaz');
    const kesin = kart.locator('details', { hasText: 'Kesinleşen 2027 kuralları' }); for (const x of ['Fatura düzenleme sınırı15.000 TL', 'Binek araç aylık kira gider sınırı (KDV hariç)58.000 TL', 'Gelir vergisi tarifesi (ücret)240.000 TL\'ye kadar %15; 500.000 TL\'ye kadar %20; 1.900.000 TL\'ye kadar %27; 6.700.000 TL\'ye kadar %35; üzeri %40', 'Günlük yemek bedeli istisnası380 TL', 'Günlük ulaşım bedeli istisnası200 TL', 'Vergiye uyumlu mükellef indirimi üst sınırı15.000.000 TL', 'Şüpheli alacakta küçük alacak sınırı31.000 TL', 'alış 3.100.000 TL; satış 4.400.000 TL; hizmet 1.500.000 TL', 'Basit usul ve işletme hesabında kâğıt fatura sınırı5.000 TL', 'ÖKC bilgi fişikaldırıldı', 'Dijital hizmet vergisi%2,5', 'Kâğıt başına damga vergisi üst sınırı37.218.933 TL', 'Damga vergisi, KDV (1 ve 2 No.lu) ve geçici vergi beyannamesi1.011,10 TL', 'Damga vergisi, kurumlar vergisi beyannamesi2.052,60 TL', 'Damga vergisi, gelir tablosu376 TL']) await expect(kesin).toContainText(x);
    const bekleyen = kart.locator('details', { hasText: 'Uygulamaya işlenmeyen 2027 hadleri' }); for (const x of ['Değerli konut vergisi dilimleriİşlenmedi', 'Faturada asgari özel usulsüzlük cezasıİşlenmedi', 'Harç tarifeleriİşlenmedi', 'İndirimli oranda KDV iadesi alt sınırıİşlenmedi']) await expect(bekleyen).toContainText(x); expect(await bekleyen.textContent()).not.toMatch(/29\.115|37\.2|17\.000|21\.7|164\.000|209\.6/);
    // Damga beyannamesi 2027'de açık (72 Seri No.lu DVK GT): 1.000.000 TL sözleşme + 100.000 TL kira → 9.669,00 TL
    const cip = pencere.locator('#beyanKatalogIc button[data-beyan="damga"]'); const damga = beyanname('damga'); const yaz = async (k, v, sonuc) => { const a = damga.locator(`[data-k="damga.${k}"]`); await a.fill(v); await a.press('Tab'); await expect(damga).toContainText(sonuc); }; // kart her yazışta yeniden çizilir: sonuç görünmeden sıradaki alana geçilmez
    await pencere.locator('#beyanKatalog summary').click(); await cip.click(); await expect(damga).toContainText('Üst sınır 37.218.933,00 TL vergi'); await expect(damga).not.toContainText('henüz işlenmedi');
    await yaz('sozlesme', '1.000.000', '9.480,00'); await yaz('kira', '100.000', '189,00'); await damga.locator('[data-k="damga.enBuyuk"]').selectOption('hayir'); await expect(damga).toContainText('Ödenecek damga vergisi: 9.669,00 TL'); await expect(damga).not.toContainText('Kilitli'); await cip.click(); await expect(damga).toHaveCount(0);
    // 2026 dönemi seçilince kart kalkar: 2026'nın bütün hadleri tabloda
    await pencere.locator('#beyanYil').selectOption('2026'); await pencere.locator('#beyanAy').selectOption('12'); await expect(beyanname('kdv1')).toContainText('Son gün 28.01.2027'); await expect(kok).not.toContainText('oran ve hadleri');
  });
  await test.step('Takvim: 2027 son günleri resmî tatil ve hafta sonuna göre kayar (bayramdaki geçici vergi 20 Mayıs, 28 Ağustos Cumartesi + 30 Ağustos → 31 Ağustos)', async () => {
    await expect.poll(() => pencere.evaluate(() => typeof window.TAKVIM), { message: 'takvim motoru yüklü' }).toBe('object');
    const g = await pencere.evaluate(() => { const son = (gun, id) => { const k = window.TAKVIM.tumu(Date.parse(`${gun}T09:00:00+03:00`), { mukellef: 'kurum', berat: 'ay' }, {}).find((x) => x.id === id); return k ? [k.yasal, k.son, k.kaydi, k.tatilBilinir] : null; }; return [son('2027-05-18', 'gecici:2027-1'), son('2027-02-20', 'kdv1:2027-01'), son('2027-08-20', 'kdv1:2027-07'), son('2027-04-20', 'kurumlar:2026'), son('2027-12-20', 'muhsgk:2027-11')]; });
    expect(g).toEqual([['2027-05-17', '2027-05-20', true, true], ['2027-02-28', '2027-03-01', true, true], ['2027-08-28', '2027-08-31', true, true], ['2027-04-30', '2027-04-30', false, true], ['2027-12-26', '2027-12-27', true, true]]);
  });
});
test('Güncellemeleri Denetle: geliştirme modunda bilgi verir; mevzuat farkı onaylanmadan uygulanmaz, onaylanınca kullanıcı klasörüne yazılıp yeniden yüklemede geçerli olur; sıfırlanınca ve dosya bozulunca yerleşik tutar kullanılır; yüklü mizan sorulmadan silinmez', async ({ uyg: { app, pencere, profil } }) => {
  const sonuc = pencere.locator('#guncelleSonuc'); const denetle = pencere.locator('#guncelleDenetleBtn'); const rozet = pencere.locator('#guncelleRozet'); const klasor = await app.evaluate(({ app: a }) => a.getPath('userData')); const dosya = path.join(klasor, 'mevzuat-override.json'); expect(path.relative(profil, dosya)).not.toMatch(/^\.\.|^[A-Z]:/i);
  const had = () => pencere.evaluate(() => [['ucret.brut', '2027-06-30'], ['ucret.brut', '2027-07-01'], ['sgk.tavan', '2027-08-01'], ['stopaj.kira', '2027-08-01']].map(([a, g]) => window.TR_MUHASEBE_2026.hadDegeri(a, g))); const YERLESIK = [42966, 42966, 386694, 20];
  const yenilenerek = async (is) => { const y = pencere.waitForEvent('load'); await is(); await y; await pencere.waitForLoadState(); };
  // Sahte ağ: Gemini'nin üç bölüm yanıtı ve Resmî Gazete sayfası. Gerçek internet bu testlerde zaten kapalıdır
  await app.evaluate(({ net }) => {
    const url = 'https://www.resmigazete.gov.tr/eskiler/2027/06/20270630-1.htm'; const X = (anahtar, deger) => ({ anahtar, deger, baslangic: '2027-07-01', bitis: '2027-12-31', kaynak: 'Deneme Kararı (RG 30.06.2027/33650)', url }); const yanit = [[X('ucret.brut', 50000)], [], [{ ...X('stopaj.kira', 10), bitis: null }]]; let n = 0; const gercek = process.mainModule.require.bind(process.mainModule);
    net.isOnline = () => true; net.fetch = async () => new Response(`data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(yanit[n++ % 3]) }] }, finishReason: 'STOP', groundingMetadata: { webSearchQueries: ['a'] } }] })}\n\n`, { status: 200 });
    gercek('dns').promises.lookup = async () => [{ address: '93.184.216.34', family: 4 }]; const { EventEmitter } = gercek('events'); const { PassThrough } = gercek('stream'); const sayfa = Array.from({ length: 12 }, (_, i) => `<p>Madde ${i + 1} – Bu Kararın ${i + 1}. maddesi deneme metnidir ve yalnız testte kullanılır.</p>`).join('');
    net.request = () => { const r = new EventEmitter(); r.setHeader = r.abort = () => {}; r.end = () => { const g = new PassThrough(); g.statusCode = 200; g.headers = { 'content-type': 'text/html; charset=utf-8' }; r.emit('response', g); g.end(`<html><body>${sayfa}<p>Aylık brüt asgari ücret 50.000,00 TL.</p></body></html>`); }; return r; };
  });
  await test.step('Geliştirme modu bilgisi ve anahtar yokken uyarı', async () => {
    await ayarlariAc(pencere); await expect(pencere.locator('#updateStatus')).toContainText('Geliştirme modunda çalışıyorsunuz'); await expect(pencere.locator('#mevzuatSifirlaBtn')).toBeDisabled(); await expect(rozet).toBeHidden(); await denetle.click(); await expect(sonuc).toContainText('Önce Gemini API anahtarını gir'); await expect(denetle).toHaveText('Güncellemeleri Denetle');
  });
  await test.step('Fark listesi: mevcut → yeni ve resmî kaynak; İptal hiçbir şey yazmaz', async () => {
    await pencere.evaluate(() => { /* eslint-disable no-undef */ store.set('gmKey', 'SAHTE_ANAHTAR_0123456789'); }); await denetle.dblclick(); /* çift tıklamanın ikincisi denetimi durdurmaz */ await expect(sonuc).toContainText('2 değişiklik bulundu'); await expect(sonuc).toContainText('Mevcut: 42.966 TL'); await expect(sonuc).toContainText('Yeni: 50.000 TL'); await expect(sonuc.getByRole('link', { name: /resmigazete\.gov\.tr/ }).first()).toBeVisible();
    const kutu = sonuc.getByRole('checkbox'); await expect(kutu.nth(0)).toBeChecked(); await expect(kutu.nth(1)).not.toBeChecked(); await expect(rozet).toBeVisible(); expect(await had()).toEqual(YERLESIK); expect(fs.existsSync(dosya)).toBe(false); await sonuc.getByRole('button', { name: 'İptal' }).click(); await expect(sonuc).toBeEmpty(); await expect(rozet).toBeHidden(); expect(fs.existsSync(dosya)).toBe(false);
  });
  await test.step('Onay: yalnız işaretli grup yazılır ve sayfa yeni tutarla açılır', async () => {
    await denetle.click(); await expect(sonuc).toContainText('2 değişiklik bulundu'); const ad = pencere.locator('#companyName'); const uygula = sonuc.getByRole('button', { name: 'Onayla ve Uygula' }); await ad.fill('Kaydedilmemiş Şirket'); await uygula.click(); await expect(pencere.locator('#toastBar')).toContainText('kaydedilmemiş'); expect(fs.existsSync(dosya)).toBe(false); await expect(ad).toHaveValue('Kaydedilmemiş Şirket'); await ad.fill('');
    await yenilenerek(() => uygula.click()); expect(await had()).toEqual([42966, 50000, 450000, 20]); expect(JSON.parse(fs.readFileSync(dosya, 'utf8')).kayitlar.map((k) => k.anahtar)).toEqual(['ucret.brut', 'ucret.net', 'ucret.gunluk', 'sgk.taban', 'sgk.tavan']);
    await ayarlariAc(pencere); await expect(pencere.locator('#mevzuatTabloDurum')).toContainText('5 onaylı güncelleme geçerli');
  });
  await test.step('Varsayılana Sıfırla: mizan yüklüyken sayfa kendiliğinden yenilenmez; "Şimdi Yenile" ile yerleşik tutara dönülür', async () => {
    const yuklu = () => pencere.evaluate(() => !!(window.BEYAN_ARAC && window.BEYAN_ARAC.veri())); await pencere.locator('#beyanBtn').click(); await expect.poll(() => pencere.evaluate(() => typeof window.BEYAN_ARAC), { message: 'Beyan grubu yüklendi' }).toBe('object'); await dosyaSec(pencere, pencere.locator('#beyanDosyaBtn'), 'mizan.csv', 'Hesap Kodu;Hesap Adı;Borç;Alacak\n100;Kasa;1000;0\n500;Sermaye;0;1000'); await expect.poll(yuklu, { message: 'mizan yüklendi' }).toBe(true);
    await ayarlariAc(pencere); const sifirla = pencere.locator('#mevzuatSifirlaBtn'); await sifirla.click(); await expect(sifirla).toHaveText('Emin?'); expect(fs.existsSync(dosya)).toBe(true); await sifirla.click(); const yenile = sonuc.getByRole('button', { name: 'Şimdi Yenile' }); await expect(yenile).toBeVisible(); await expect(pencere.locator('#toastBar')).toContainText('Açık işin olabileceği için'); expect([await yuklu(), fs.existsSync(dosya)]).toEqual([true, false]); expect(await had()).toEqual([42966, 50000, 450000, 20]);
    await yenilenerek(() => yenile.click()); expect(await yuklu()).toBe(false); expect(await had()).toEqual(YERLESIK);
  });
  await test.step('Bozuk dosya açılışı engellemez', async () => {
    fs.writeFileSync(dosya, '{"sema":1,"kayitlar":[{"anahtar":"ucret.brut","deger":"elli bin"}]}'); await yenilenerek(() => pencere.reload()); expect(await had()).toEqual(YERLESIK); await expect(rozet).toBeVisible(); await expect(pencere.locator('#toastBar')).toContainText('Onaylı mevzuat dosyası geçersiz');
  });
});

test('Mükellef panosu ve nakit akışı: durum ilerler ve diske yazılır; nakit açığı ve takvimden gelen vergi görünür; iki Excel diske iner', async ({ uyg: { app, pencere, db } }) => {
  const ExcelJS = require('exceljs'); const m = pencere.locator('#bolum_mukellef'); const n = pencere.locator('#bolum_nakit'); const bildirim = pencere.locator('#toastBar'); const kayit = () => JSON.parse(fs.readFileSync(db, 'utf8')); const masaustu = await app.evaluate(({ app: a }) => a.getPath('desktop'));
  await test.step('Mükellef: eklenir, geçmiş 60 günün yükümlülükleri gecikmiş görünür, durum düğmesi ilerletir', async () => {
    await pencere.locator('#mevzuatBtn').click(); await pencere.locator('#alt_mukellef').click(); await expect(m).toContainText('Henüz mükellef yok'); await expect(pencere.locator('#mevzuatKritikBtn')).toBeHidden();
    await dugme(m, 'Yeni Mükellef').click(); await alanDoldur(m, 'Ad / unvan', 'Kaya Tekstil A.Ş.'); await m.locator('label', { hasText: 'Takip başlangıcı' }).locator('input').fill(gunIso(-60)); await dugme(m, 'Mükellefi Kaydet').click(); await expect(bildirim).toContainText('Mükellef kaydedildi');
    await expect.poll(() => (kayit().mukellefler || []).map((x) => [x.ad, x.tur, x.bas])).toEqual([['Kaya Tekstil A.Ş.', 'kurum', gunIso(-60)]]); await expect(m.locator('.tk-kalem').first()).toContainText('gecikmiş'); await expect(m.locator('.st-ozet')).toContainText('Gecikmiş');
    const durum = m.locator('button.ms-durum').first(); await expect(durum).toHaveText('Bekliyor'); await durum.click(); await expect(m.locator('button.ms-durum').first()).toHaveText('Hazır'); await m.locator('button.ms-durum').first().click();
    await expect.poll(() => Object.values(kayit().mukellefDurum || {}).map((x) => x.d), { message: 'durum diskte' }).toEqual(['verildi']);
    await dugme(m, 'Mükellef Panosu (.xlsx)').click(); await expect.poll(() => fs.readdirSync(masaustu).filter((x) => /Mükellef Panosu.*\.xlsx$/.test(x)).length).toBe(1); await doluDosya(masaustu, /Mükellef Panosu.*\.xlsx$/);
    const w = new ExcelJS.Workbook(); await w.xlsx.readFile(path.join(masaustu, fs.readdirSync(masaustu).find((x) => /Mükellef Panosu/.test(x)))); expect(w.worksheets.map((s) => s.name)).toEqual(['Yükümlülükler', 'Özet']); expect(w.worksheets[0].getRow(2).getCell(1).value).toBe('Kaya Tekstil A.Ş.');
  });
  await test.step('Nakit: sesle açılır; maaş kalemi açık verir; mükellefe bağlı planda vergi takvimin son gününe düşer', async () => {
    await soyle(app, 'nakit akışını göster'); await expect(n).toBeVisible(); await expect(n).toContainText('Henüz nakit kalemi yok'); await alanDoldur(n, 'Açılış bakiyesi', '100.000'); await expect.poll(() => ((kayit().nakitPlan || {}).genel || {}).acilis).toBe(100000);
    await dugme(n, 'Yeni Nakit Kalemi').click(); await alanDoldur(n, 'Kalem', 'Maaşlar'); await alanDoldur(n, 'Tutar', '500.000'); await n.locator('label', { hasText: 'Tarih' }).locator('input').fill(gunIso(1)); await n.locator('label', { hasText: 'Tekrar' }).locator('select').selectOption('ay'); await dugme(n, 'Kalemi Kaydet').click();
    await expect(bildirim).toContainText('Nakit kalemi kaydedildi'); await expect(n.locator('.fis-hata')).toContainText('Nakit açığı:'); await expect(n.locator('.fis-hata')).toContainText('400.000,00 TL açık'); await expect(n.locator('.st-tablo').first().locator('tbody tr')).toHaveCount(13); await expect(n.locator('svg').first()).toBeVisible();
    await expect.poll(() => kayit().nakitPlan.genel.kalemler.map((x) => [x.ad, x.yon, x.tutar, x.tekrar, x.tarih])).toEqual([['Maaşlar', 'cikis', 500000, 'ay', gunIso(1)]]);
    await n.locator('label', { hasText: 'Plan' }).locator('select').selectOption({ label: 'Kaya Tekstil A.Ş.' }); await alanDoldur(n, 'KDV-1', '70.000'); await expect(n).toContainText(/KDV-1 · \S+ \d{4} \(vergi\)/); expect([await odakEtiketi(pencere)(), await n.locator('details').evaluate((d) => d.open)], 'tahmin yazarken bölüm kapanmaz, odak sıradaki kutuya geçer').toEqual(['KDV-2 (aylık) (TL)', true]); await expect(n.locator('.st-ozet').first()).toContainText('Toplam vergi');
    await expect.poll(() => { const plan = Object.entries(kayit().nakitPlan).find(([a]) => a !== 'genel'); return plan ? plan[1].vergi : null; }, { message: 'mükellefin planı diskte, genel plandan ayrı' }).toEqual({ kdv1: 70000 }); expect(kayit().nakitPlan.genel.vergi).toEqual({});
    await dugme(n, 'Nakit Planı (.xlsx)').click(); await expect.poll(() => fs.readdirSync(masaustu).filter((x) => /Nakit Akışı Kaya Tekstil.*\.xlsx$/.test(x)).length).toBe(1); await doluDosya(masaustu, /Nakit Akışı Kaya Tekstil.*\.xlsx$/);
    const w = new ExcelJS.Workbook(); await w.xlsx.readFile(path.join(masaustu, fs.readdirSync(masaustu).find((x) => /Nakit Akışı/.test(x)))); const s = w.worksheets[0]; expect(s.name).toBe('Haftalık Nakit'); expect(s.getRow(3).getCell(6).value.formula).toBe('B3+C3-D3-E3'); expect(s.getRow(3).getCell(2).value.formula).toBe('F2'); expect(s.rowCount).toBe(15); // başlık + 13 hafta + toplam
  });
  await test.step('Yeniden açılışta kayıtlar yerinde: mükellef silinince durumu da gider', async () => {
    await soyle(app, 'mükellef panosunu aç'); await expect(m).toBeVisible(); await dugme(m, 'Mükellefi Düzenle').click(); const sil = dugme(m, 'Mükellefi Sil'); await sil.click(); await expect(m.getByRole('button', { name: 'Emin?' })).toBeVisible(); await m.getByRole('button', { name: 'Emin?' }).click();
    await expect.poll(() => [kayit().mukellefler.length, Object.keys(kayit().mukellefDurum).length, Object.keys(kayit().silinenler || {}).filter((x) => x.startsWith('m:')).length]).toEqual([0, 0, 1]);
  });
});

test('Asistan: kayıtlar arasında doğal dille sorgu (yazıyla ve sesle), günlük brifing ve günde bir hatırlatma; soru ve kayıt bilgisayardan çıkmaz', async ({ uyg: { app, pencere, db } }) => {
  const a = pencere.locator('#bolum_asistan'); const sonuc = pencere.locator('#asistanSonuc'); const bildirim = pencere.locator('#toastBar'); const kayit = () => JSON.parse(fs.readFileSync(db, 'utf8'));
  const gecenAy = (() => { const d = new Date(Date.now() + 3 * 3600000); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 15)).toISOString().slice(0, 10); })();
  await pencere.evaluate(([tarih, bugun]) => { /* eslint-disable no-undef */
    const fis = (id, no, t, satici, toplam, kalemler, durum) => ({ id, companyId: 'Kaya Tekstil', no, durum, personel: 'Ali Kaya', an: 1, ts: 1, gecmis: [], kaynak: 'elle', belge: { tur: 'okc_fisi', tarih: t, satici, toplam, toplamKdv: 10, kalemler } });
    store.set('masraf', { 'Kaya Tekstil': { politika: {}, sira: 2, siraD: 0, dosyalar: [], fisler: [fis('f1', 1, tarih, 'Lezzet Lokantası', 1200, [{ ad: 'Yemek', kat: 'yemek', o: 10, t: 1200 }], 'onaylandi'), fis('f2', 2, tarih, 'Shell', 3000, [{ ad: 'Benzin', kat: 'binek_yakit', o: 20, t: 2500 }, { ad: 'Sandviç', kat: 'yemek', o: 10, t: 500 }], 'taslak')] } });
    store.set('basvurular', [{ id: 'b1', sirket: 'Setur', pozisyon: 'Muhasebe Uzmanı', asama: 'teknik', tarih: bugun, ts: 1 }]);
  }, [gecenAy, gunIso(0)]);

  await test.step('Sesle sorgu: şirket + geçen ay + kategori + toplam', async () => {
    await soyle(app, 'asistana sor kaya tekstil geçen ay yemek giderleri toplamı'); await expect(a).toBeVisible(); await expect(sonuc).toContainText('Şöyle anladım: Masraf fişleri · Kaya Tekstil · geçen ay · Yemek · toplam'); await expect(sonuc).toContainText('2 fiş, toplam 1.700,00 TL.');
    await expect(bildirim).toContainText('2 fiş, toplam 1.700,00 TL.'); await expect(sonuc.locator('tbody tr')).toHaveCount(3); // 2 fiş + toplam satırı
  });
  await test.step('Yazıyla sorgu ve örnek çipi; anlaşılmayan soruda tahmin yok', async () => {
    const giris = a.locator('.as-soru input'); await giris.fill('onay bekleyen fişler'); await giris.press('Enter'); await expect(sonuc).toContainText('Masraf fişleri · Taslak / Uyarılı'); await expect(sonuc).toContainText('1 fiş, toplam 3.000,00 TL.');
    expect(await pencere.evaluate(() => { const e = document.activeElement; return [e.matches('.as-soru input'), e.value, e.selectionStart]; }), 'Enter sonrası imleç soru kutusunun sonunda: soru art arda daraltılabilir').toEqual([true, 'onay bekleyen fişler', 20]);
    await pencere.keyboard.type(' toplamı'); await pencere.keyboard.press('Enter'); await expect(sonuc).toContainText('Masraf fişleri · Taslak / Uyarılı · toplam');
    await a.locator('.as-soru input').fill('yarın hava nasıl'); await dugme(a, 'Asistana Sor').click(); await expect(sonuc).toContainText('Soruyu anlayamadım'); await expect(sonuc.locator('table')).toHaveCount(0);
    await a.locator('.by-cip button', { hasText: 'teklif aşamasındaki başvurular' }).click(); await expect(sonuc).toContainText('Başvurular · Teklif'); await expect(sonuc).toContainText('Bu süzgece uyan kayıt yok.');
  });
  await test.step('Brifing: bugünkü görüşme ve onay bekleyen fiş listede; madde bölümüne götürür; sesle okunur', async () => {
    const liste = pencere.locator('#brifingListe'); await expect(liste).toContainText('Bugün 1 görüşme / aşama tarihi'); await expect(liste).toContainText('Onay bekleyen masraf fişleri'); await expect(liste.locator('.tk-acil').first()).toBeVisible();
    await dugme(liste.locator('article', { hasText: 'Bugün 1 görüşme' }), 'Bölüme Git').click(); await expect(pencere.locator('#bolum_basvuru')).toBeVisible(); await expect(pencere.locator('#bolum_basvuru')).toContainText('Setur');
    await soyle(app, 'bugün ne var'); await expect(a).toBeVisible(); await expect(bildirim).toContainText('acil iş var'); await expect(bildirim).toContainText('Bugün 1 görüşme / aşama tarihi');
  });
  await test.step('Hatırlatma günde bir kezdir, dinlerken çıkmaz; kapatılabilir', async () => {
    expect(await pencere.evaluate(() => { store.set('brifingGun', ''); isListening = true; const r = BRIFING_HATIRLAT(); isListening = false; return [r, store.get('brifingGun', '')]; })).toEqual([false, '']); // eslint-disable-line no-undef
    expect(await pencere.evaluate(() => BRIFING_HATIRLAT())).toBe(true); await expect(bildirim).toContainText('Günlük brifing —'); await expect.poll(() => kayit().brifingGun).toBe(gunIso(0)); expect(await pencere.evaluate(() => BRIFING_HATIRLAT())).toBe(false); // eslint-disable-line no-undef
    await a.locator('label.chk input').uncheck(); await expect.poll(() => kayit().brifingHatirlat).toBe(false); await pencere.evaluate(() => store.set('brifingGun', '')); expect(await pencere.evaluate(() => BRIFING_HATIRLAT())).toBe(false); // eslint-disable-line no-undef
  });
});

test('Telefondan belge: köprü Masraf’tan açılır; telefon sayfası fotoğrafı küçültüp şifreli gönderir; belge Stüdyo’da açılır ve masraf fişi olarak okunur; otomatik okuma ayarla açılır', async ({ uyg: { app, pencere, db } }) => {
  test.setTimeout(150000);
  const K = require('../main/belge_kopru.js'); const KAREKOD = require('../renderer/karekod.js'); const http = require('http'); const kutu = pencere.locator('#bolum_telefon'); const bildirim = pencere.locator('#toastBar'); const kayit = () => JSON.parse(fs.readFileSync(db, 'utf8'));
  const fisler = () => (((kayit().masraf || {})['Kaya Tekstil'] || {}).fisler || []).map((f) => f.belge.satici);
  const okuma = [{ belgeTuru: 'okc_fisi', satici: 'Lezzet Lokantası', vkn: '1460415308', tarih: '15.12.2026', belgeNo: '0046', kalemler: [{ ad: 'Izgara köfte', kategori: 'yemek', kdvOrani: '10', tutar: '*550,00' }], toplamKdv: '*50,00', toplam: '*550,00' }, { belgeTuru: 'okc_fisi', satici: 'Kırtasiye Dünyası', vkn: '1460415308', tarih: '16.12.2026', belgeNo: '0102', kalemler: [{ ad: 'Toner', kategori: 'kirtasiye', kdvOrani: '20', tutar: '*1.200,00' }], toplamKdv: '*200,00', toplam: '*1.200,00' }];
  // Yalnız Gemini'nin yanıtı hazırdır; sunucu, şifreleme, telefon sayfası, görsel küçültme, dosya kutusu, denetim ve disk gerçektir
  await pencere.evaluate((l) => { /* eslint-disable no-undef */ store.set('gmKey', 'demo'); let i = 0; window.STUDYO_ARAC.gonder = async () => ({ ok: true, status: 200, json: { candidates: [{ content: { parts: [{ text: JSON.stringify({ belgeler: [l[Math.min(i++, l.length - 1)]] }) }] } }] } }); }, okuma);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const bmp = (w, h) => { const satir = Math.ceil(w * 3 / 4) * 4; const v = Buffer.alloc(54 + satir * h); v.write('BM'); v.writeUInt32LE(v.length, 2); v.writeUInt32LE(54, 10); v.writeUInt32LE(40, 14); v.writeInt32LE(w, 18); v.writeInt32LE(h, 22); v.writeUInt16LE(1, 26); v.writeUInt16LE(24, 28); v.writeUInt32LE(satir * h, 34); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = 54 + y * satir + x * 3; v[i] = x & 255; v[i + 1] = (y * 3) & 255; v[i + 2] = (x + y) & 255; } return v; };
  await soyle(app, 'Kaya Tekstil şirketini kaydet'); await expect(bildirim).toContainText('Şirket kaydedildi: Kaya Tekstil');

  let adres; let port; let taban; let telefon;
  await test.step('Köprü: varsayılan kapalı; açılınca karekod adresi taşır; yolu ya da anahtarı bilmeyen bir şey gönderemez', async () => {
    await soyle(app, 'telefondan belge almayı aç'); await expect(kutu).toBeVisible(); await expect(kutu).toContainText('Kapalı'); await expect(kutu.locator('svg')).toHaveCount(0); expect(await pencere.evaluate(async () => (await window.copilot.invoke('kopru-bilgi')).acik), 'uygulama açıldığında köprü kapalıdır').toBe(false);
    await dugme(kutu, 'Telefondan Belge Almayı Aç').click(); await expect(bildirim).toContainText('karekodu telefonunla okut'); adres = await kutu.locator('.ekran2-adres').textContent(); const m = adres.match(/^http:\/\/127\.0\.0\.1:(\d+)\/([\w-]{22})\/#([\w-]{43})$/); expect(m, `adres biçimi: ${adres.replace(/#.*/, '#…')}`).toBeTruthy(); port = Number(m[1]); taban = adres.split('#')[0];
    expect(await kutu.locator('.ekran2-kare svg path').getAttribute('d'), 'karekod ekrandaki adresi taşır').toBe(KAREKOD.yol(KAREKOD.matris(adres), 4).d); expect(await yerelIstek(port, '/'), 'yolu bilmeyen istek').toBe(404); expect(await yerelIstek(port, `/${m[2]}/b`), 'yazma ucu okunmaz').toBe(404);
    const post = (govde) => new Promise((coz, red) => { const r = http.request({ host: '127.0.0.1', port, path: `/${m[2]}/b`, method: 'POST', agent: false, headers: { 'Content-Length': govde.length } }, (res) => { res.resume(); res.on('end', () => coz(res.statusCode)); }); r.on('error', red); r.end(govde); });
    expect(await post(K.parcaKur(Buffer.alloc(32, 7), { k: 'a'.repeat(16), i: 0, n: 1, b: png.length, tur: 'image/png', ad: 'sahte.png' }, png)), 'anahtarı bilmeyen belge koyamaz').toBe(403); await expect(kutu).toContainText('Gelen kutusu (0)');
  });
  await test.step('Telefon sayfası: uygulamaya erişemez; küçük görsel olduğu gibi, büyük görsel küçültülüp JPEG olarak gider', async () => {
    [telefon] = await Promise.all([app.waitForEvent('window'), app.evaluate(({ BrowserWindow }, u) => { const w = new BrowserWindow({ width: 390, height: 780, x: 700, y: 20, useContentSize: true, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } }); w.loadURL(u); }, adres)]);
    await telefon.waitForLoadState(); await expect(telefon.locator('#baglanti')).toHaveText('Bilgisayara bağlı'); await expect(telefon.locator('#cekBtn')).toBeEnabled();
    expect(await telefon.evaluate(() => [typeof window.copilot, typeof window.electronAPI, typeof window.require, document.scripts.length, [...document.scripts].every((s) => s.src && !s.textContent), localStorage.length]), 'telefon sayfası uygulamaya erişemez; satır içi betik ve depo yok').toEqual(['undefined', 'undefined', 'undefined', 2, true, 0]);
    await telefon.locator('#dosya').setInputFiles([{ name: 'fis-1.png', mimeType: 'image/png', buffer: png }, { name: 'fis-buyuk.bmp', mimeType: 'image/bmp', buffer: bmp(2600, 100) }]);
    await expect(telefon.locator('#durum')).toHaveText(/2 belge bilgisayara gönderildi/, { timeout: 30000 }); await expect(telefon.locator('#liste li')).toHaveCount(2); await expect(telefon.locator('#liste li .iyi')).toHaveCount(2);
    await expect(kutu).toContainText('Gelen kutusu (2)'); await expect(kutu).toContainText('fis-1.png'); await expect(kutu).toContainText('fis-buyuk.jpg'); await expect(bildirim).toContainText('Telefondan belge geldi');
    await bekle(600); expect(fisler(), 'gelen belge kendiliğinden okunmaz').toEqual([]); expect(JSON.stringify(kayit())).not.toContain('fis-buyuk');
  });
  await test.step('Stüdyo’da Aç: küçültülmüş görsel bozulmadan gelir (2600 → 2000 px)', async () => {
    await dugme(kutu.locator('article', { hasText: 'fis-buyuk.jpg' }), 'Stüdyo’da Aç').click(); await expect(pencere.locator('#studyoPanel')).toBeVisible(); const img = pencere.locator('#studyoOnizleme img'); await expect(img).toBeVisible();
    await expect.poll(() => img.evaluate((e) => [e.naturalWidth, e.naturalHeight, e.src.slice(0, 22)])).toEqual([2000, 77, 'data:image/jpeg;base64']); await expect(pencere.locator('#faturaBtn')).toHaveText('Görseldeki Faturayı / Belgeyi Kaydet');
  });
  await test.step('Masraf Fişi Olarak Oku: belge masraf panelinin kendi yolundan okunur, etkin şirkete yazılır, kutudan çıkar', async () => {
    await pencere.locator('#masrafBtn').click(); await pencere.locator('#alt_telefon').click(); await expect(kutu).toContainText('Gelen kutusu (1)'); await dugme(kutu, 'Masraf Fişi Olarak Oku').click();
    await expect(pencere.locator('#masrafDurum')).toContainText('1 fiş okundu'); await expect.poll(fisler, { message: 'fiş diskte' }).toEqual(['Lezzet Lokantası']); await pencere.locator('#alt_telefon').click(); await expect(kutu).toContainText('Gelen kutusu (0)');
  });
  await test.step('Otomatik okuma: Ayarlar’da varsayılan kapalı; açılınca telefondan gelen belge kendiliğinden okunur', async () => {
    await ayarlariAc(pencere); const chk = pencere.locator('#kopruOtoChk'); await chk.scrollIntoViewIfNeeded(); await expect(chk).not.toBeChecked(); await chk.check(); await expect.poll(() => kayit().kopruOto).toBe(true); await pencere.locator('#anaMenuBtn').click();
    await telefon.locator('#dosya').setInputFiles([{ name: 'fis-2.png', mimeType: 'image/png', buffer: png }]); await expect(telefon.locator('#durum')).toHaveText(/Belge bilgisayara gönderildi/, { timeout: 30000 });
    await expect.poll(fisler, { timeout: 20000, message: 'otomatik okunan fiş diskte' }).toEqual(['Lezzet Lokantası', 'Kırtasiye Dünyası']); expect(await pencere.evaluate(async () => (await window.copilot.invoke('kopru-bilgi')).bekleyen)).toBe(0);
  });
  await test.step('Kapat: telefon penceresi kapanır, port dinlenmez; uygulama hatasız sürer', async () => {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter((w) => !/index\.html$/.test(w.webContents.getURL())).forEach((w) => w.destroy())); await expect.poll(() => app.windows().length, { message: 'telefon penceresi kapandı' }).toBe(1);
    await soyle(app, 'telefondan belge almayı aç'); await expect(kutu).toBeVisible(); await dugme(kutu, 'Belge Almayı Kapat').click(); await expect(bildirim).toContainText('kapatıldı'); await expect(kutu.locator('svg')).toHaveCount(0);
    await expect(yerelIstek(port, `/${taban.split('/')[3]}/`)).rejects.toThrow(/ECONNREFUSED|ECONNRESET|socket hang up/); expect(await pencere.evaluate(async () => (await window.copilot.invoke('kopru-bilgi')).acik)).toBe(false);
  });
});

test('Kapanış: telefondan belge alma açık ve kutuda belge varken × ile çıkılırsa sunucu durur, hiçbir süreç askıda kalmaz', async ({ uyg: { app, pencere } }) => {
  const K = require('../main/belge_kopru.js'); const http = require('http'); const kutu = pencere.locator('#bolum_telefon');
  await soyle(app, 'telefondan belge almayı aç'); await expect(kutu).toBeVisible(); await dugme(kutu, 'Telefondan Belge Almayı Aç').click();
  const m = (await kutu.locator('.ekran2-adres').textContent()).match(/^http:\/\/127\.0\.0\.1:(\d+)\/([\w-]{22})\/#([\w-]{43})$/); expect(m).toBeTruthy(); const port = Number(m[1]);
  // Telefonun yaptığı gibi: karekoddaki anahtarla mühürlenmiş tek parçalık belge
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'); const govde = K.parcaKur(Buffer.from(m[3], 'base64url'), { k: 'ab'.repeat(8), i: 0, n: 1, b: png.length, tur: 'image/png', ad: 'fis.png' }, png);
  const kod = await new Promise((coz, red) => { const r = http.request({ host: '127.0.0.1', port, path: `/${m[2]}/b`, method: 'POST', agent: false, headers: { 'Content-Length': govde.length } }, (res) => { res.resume(); res.on('end', () => coz(res.statusCode)); }); r.on('error', red); r.end(govde); });
  expect(kod, 'anahtarı bilen telefon belgeyi bırakır').toBe(200); await expect(kutu).toContainText('Gelen kutusu (1)'); await expect(kutu).toContainText('fis.png');
  await kapat(app, () => pencere.locator('#hideBtn').click());
  await expect(yerelIstek(port, `/${m[2]}/`)).rejects.toThrow(/ECONNREFUSED|ECONNRESET|socket hang up/);
});

/* ---------- Komut paleti, ajanda, terim kartları, yaşlandırma ve mizan farkı ---------- */
const kutucuk = (kutu, ad) => kutu.locator('.st-ozet > div').filter({ hasText: new RegExp(`^${ad}`) }).locator('b'); // özet kutusundaki değer
// Ana sürecin BEKLENEN ret günlükleri: satırlar, sayfaya dönen hatadan sonra da düşebilir. Beklenen sayıya ulaşıp durulana kadar beklenir; yalnız onlar ayıklanır
const beklenenRetler = async (hatalar, re, enAz) => {
  await expect.poll(() => hatalar.filter((h) => re.test(h)).length, { message: `${enAz} ret ana süreç günlüğünde` }).toBeGreaterThanOrEqual(enAz);
  let once; do { once = hatalar.length; await new Promise((r) => { setTimeout(r, 250); }); } while (hatalar.length !== once);
  expect(hatalar.splice(0).filter((h) => !re.test(h)), 'yalnız beklenen retler').toEqual([]);
};
const trTarih = (iso) => iso.split('-').reverse().join('.');

test('Komut paleti: Ctrl+K açar; yazılan söz gerçek komutu çalıştırır, zincir çalışır; ok tuşu, Tab, Esc ve dış basış çalışır; silen komut onay ister; son kullanılanlar diske yazılır', async ({ uyg: { app, pencere, db } }) => {
  const kutu = pencere.locator('#paletKutu'); const girdi = pencere.locator('#paletGirdi'); const satir = kutu.locator('.pl-satir'); const ac = pencere.locator('#paletBtn'); const bildirim = pencere.locator('#toastBar'); const kart = pencere.locator('#sesliKart'); const kayit = () => JSON.parse(fs.readFileSync(db, 'utf8'));
  const bolge = () => pencere.evaluate(() => getComputedStyle(document.querySelector('.topbar')).getPropertyValue('-webkit-app-region')); const sirketler = () => pencere.evaluate(() => Object.keys(window.copilot.loadDbSync().companyProfiles || {}).sort());

  await test.step('Ctrl+K: odak arama kutusunda; arama süzer, Enter gerçek sekmeyi açar; son kullanılan diske yazılır', async () => {
    await expect(kutu).toBeHidden(); expect(await bolge()).toBe('drag'); await pencere.keyboard.press('Control+k'); await expect(kutu).toBeVisible(); await expect(girdi).toBeFocused(); await expect(ac).toHaveAttribute('aria-expanded', 'true'); await expect(satir).toHaveCount(12);
    expect(await bolge(), 'açıkken başlığa basış pencereyi taşımaz').toBe('no-drag'); expect(await pencere.evaluate(() => { const k = document.getElementById('paletKutu').getBoundingClientRect(); const e = document.elementFromPoint(k.left + k.width / 2, k.top + 12); return [!!e && !!e.closest('#paletKutu'), k.left >= 0 && k.right <= innerWidth && k.bottom <= innerHeight]; }), 'kutu her şeyin üstünde ve pencerenin içinde').toEqual([true, true]);
    await pencere.keyboard.type('nakit akisi'); await expect(satir.first()).toContainText('Nakit akışını göster'); await expect(satir.first()).toHaveAttribute('aria-selected', 'true');
    await pencere.keyboard.press('Enter'); await expect(kutu).toBeHidden(); await expect(pencere.locator('#bolum_nakit')).toBeVisible(); await expect(bildirim).toContainText('Nakit Akışı açıldı'); expect(await bolge()).toBe('drag');
    await expect.poll(() => kayit().paletSon, { message: 'son kullanılan diskte' }).toEqual(['Nakit akışını göster']);
  });
  await test.step('Düğme, ok tuşları, Tab ve Esc; kutunun dışına basış kapatır, alttaki panel açık kalır', async () => {
    await ac.click(); await expect(kutu).toBeVisible(); await expect(satir.first()).toContainText('Nakit akışını göster'); await expect(satir.first()).toContainText('son kullanılan');
    await girdi.fill('opak'); await expect(satir).toHaveCount(5); await pencere.keyboard.press('ArrowDown'); await expect(satir.nth(1)).toHaveAttribute('aria-selected', 'true'); await expect(satir.first()).toHaveAttribute('aria-selected', 'false');
    await pencere.keyboard.press('Tab'); await expect(girdi).toHaveValue('Opaklığı artır'); await expect(girdi).toBeFocused(); await pencere.keyboard.press('Escape'); await expect(kutu).toBeHidden(); await expect(pencere.locator('#studyoPanel')).toBeVisible(); await expect(ac).toBeFocused();
    await pencere.keyboard.press('Control+k'); await expect(kutu).toBeVisible(); await girdi.fill('ajanda'); await expect(satir).toHaveText([/^Ajandayı aç/, /^Ajandayı kopyala/, /^“ajanda”/]); // iki komut + yazılanı olduğu gibi çalıştırma satırı
    const nokta = await pencere.evaluate(() => { const k = document.getElementById('paletKutu').getBoundingClientRect(); for (let y = Math.ceil(k.bottom) + 8; y < innerHeight - 4; y += 6) for (let x = 12; x < innerWidth - 12; x += 16) { const e = document.elementFromPoint(x, y); if (e && !e.closest('button, input, select, textarea, a, summary, label, #paletKutu')) return [x, y]; } return null; });
    expect(nokta, 'kutunun dışında boş bir nokta').not.toBeNull(); await pencere.mouse.move(nokta[0], nokta[1]); await pencere.mouse.down(); await expect(kutu).toBeHidden(); await pencere.mouse.up(); await expect(pencere.locator('#studyoPanel')).toBeVisible();
    await pencere.keyboard.press('Control+k'); await expect(kutu).toBeVisible(); await pencere.keyboard.press('Control+k'); await expect(kutu).toBeHidden(); // ikinci basış kapatır
    await pencere.keyboard.press('Control+k'); await pencere.evaluate(() => document.activeElement.blur()); await pencere.keyboard.press('Escape'); await expect(kutu).toBeHidden(); await expect(pencere.locator('#studyoPanel'), 'odak kutudan çıkmışken de Esc önce paleti kapatır').toBeVisible();
  });
  await test.step('Yazılan cümle de komuttur: zincir iki ayarı değiştirir; anlaşılmayan söz hiçbir şeyi değiştirmez', async () => {
    await pencere.keyboard.press('Control+k'); await girdi.fill('hızı yavaşa al ve yazıyı büyüt'); await expect(satir.first()).toContainText('Yazdığını komut olarak çalıştır'); await pencere.keyboard.press('Enter');
    await expect.poll(() => pencere.locator('#paceSelect').inputValue()).toBe('slow'); await expect.poll(() => pencere.locator('#fontSizeSelect').inputValue()).toBe('14px'); await expect.poll(() => kayit().paletSon[0]).toBe('hızı yavaşa al ve yazıyı büyüt');
    await pencere.keyboard.press('Control+k'); await girdi.fill('bulutları mora boya'); await expect(satir).toHaveCount(1); await pencere.keyboard.press('Enter'); await expect(bildirim).toContainText('tanımadım'); expect(await pencere.locator('#paceSelect').inputValue()).toBe('slow'); await expect(pencere.locator('#studyoPanel')).toBeVisible();
  });
  await test.step('Serbest metinli komut önce kutuya yazılır; silen komut paletten de onaysız çalışmaz', async () => {
    await pencere.keyboard.press('Control+k'); await girdi.fill('şirket sil'); await expect(satir.first()).toContainText('Kaya Tekstil şirketini sil'); await expect(satir.first()).toContainText('onay ister'); await pencere.keyboard.press('Enter'); await expect(kutu).toBeVisible(); await expect(girdi).toHaveValue('Kaya Tekstil şirketini sil'); await expect(kart, 'örnek söz çalıştırılmadı, kutuya yazıldı').toBeHidden(); await expect(satir.first()).toContainText('Enter: çalıştırır');
    await girdi.fill('Deniz Gıda şirketini kaydet'); await pencere.keyboard.press('Enter'); await expect(bildirim).toContainText('Şirket kaydedildi: Deniz Gıda'); await expect(kutu).toBeHidden(); expect(await sirketler()).toEqual(['Deniz Gıda']);
    await pencere.keyboard.press('Control+k'); await girdi.fill('Deniz Gıda şirketini sil'); await pencere.keyboard.press('Enter'); await expect(kart).toContainText('Deniz Gıda profili'); expect(await sirketler(), 'onaysız silinmez').toEqual(['Deniz Gıda']);
    await kart.getByText('Vazgeç').click(); await expect(kart).toBeHidden(); expect(await sirketler()).toEqual(['Deniz Gıda']);
    await pencere.keyboard.press('Control+k'); await girdi.fill('Deniz Gıda şirketini sil'); await pencere.keyboard.press('Enter'); await expect(kart).toBeVisible(); await pencere.keyboard.press('Control+k'); await girdi.fill('onayla'); await pencere.keyboard.press('Enter');
    await expect(bildirim).toContainText('Şirket silindi: Deniz Gıda'); await expect.poll(sirketler).toEqual([]);
  });
  await test.step('Sesle açılır; Göz Teması şeridinde Ctrl+K önce şeritten çıkar, sonra paleti açar', async () => {
    await soyle(app, 'komut paletini aç'); await expect(kutu).toBeVisible(); await expect(girdi).toBeFocused(); await soyle(app, 'kapat'); await expect(kutu).toBeHidden(); await expect(pencere.locator('#studyoPanel'), 'yalın "kapat" önce paleti kapatır').toBeVisible();
    await soyle(app, 'göz temasını aç'); await expect(pencere.locator('html')).toHaveClass(/\bgoz\b/); await expect(kutu).toBeHidden(); await pencere.keyboard.press('Control+k');
    await expect(pencere.locator('html'), 'şeride kutu sığmaz: normal görünüme dönülür').not.toHaveClass(/\bgoz\b/); await expect(kutu).toBeVisible(); await expect(girdi).toBeFocused(); await expect(satir).toHaveCount(12);
    await girdi.fill('göz temasını aç'); await pencere.keyboard.press('Enter'); await expect(pencere.locator('html'), 'paletten şeride dönülür').toHaveClass(/\bgoz\b/); await expect(kutu).toBeHidden(); await soyle(app, 'göz temasını kapat'); await expect(pencere.locator('html')).not.toHaveClass(/\bgoz\b/);
  });
});

test('Ajanda: görüşme, nakit açığı ve vergi son günleri tek çizgide; takvim dosyası (.ics) diske yazılır ve takvim motoruyla aynı günleri taşır; ana süreç takvim olmayan içeriği yazmaz', async ({ uyg: { app, pencere, hatalar, db } }) => {
  const a = pencere.locator('#bolum_ajanda'); const bildirim = pencere.locator('#toastBar'); const kayit = () => JSON.parse(fs.readFileSync(db, 'utf8')); const masaustu = await app.evaluate(({ app: x }) => x.getPath('desktop')); const duz = (t) => t.replace(/-/g, '');
  const icsler = () => fs.readdirSync(masaustu).filter((x) => /^CopilotPRO Ajanda .*\.ics$/.test(x)); const oku = (ad) => fs.readFileSync(path.join(masaustu, ad), 'utf8'); const olay = (m) => m.split('BEGIN:VEVENT').length - 1;
  await pencere.evaluate(([t1, t2]) => { /* eslint-disable no-undef */
    store.set('basvurular', [{ id: 'b1', sirket: 'Setur', pozisyon: 'Muhasebe Uzmanı', asama: 'teknik', tarih: t1, ts: 1 }, { id: 'b2', sirket: 'Reddeden A.Ş.', pozisyon: 'Uzman', asama: 'ret', tarih: t1, ts: 1 }]);
    store.set('nakitPlan', { genel: { acilis: 1000, kalemler: [{ id: 'k1', ad: 'Kira', yon: 'cikis', tutar: 5000, tarih: t2, tekrar: 'yok', bitis: '', ts: 1 }], vergi: {}, ts: 1 } });
  }, [gunIso(3), gunIso(5)]);
  let vergi = [];

  await test.step('Sesle açılır: görüşme, nakit açığı ve vergi takvimindeki son günler listede; Ret girmez', async () => {
    await soyle(app, 'ajandayı aç'); await expect(a).toBeVisible(); await expect(pencere.locator('#mevzuatKritikBtn')).toBeHidden(); // alt sekmede yalnız kendi bölümü
    await expect(a.locator('.aj-kalem', { hasText: 'Teknik görüşme: Setur' })).toContainText('Muhasebe Uzmanı'); await expect(a).not.toContainText('Reddeden'); await expect(a.locator('.aj-kalem', { hasText: 'Nakit açığı' })).toContainText('4.000,00 TL eksiye düşüyor');
    vergi = await pencere.evaluate(() => { const an = Date.now(); const b = TAKVIM.bugun(an); const ufuk = TAKVIM.ek(b, 60); return TAKVIM.tumu(an, { mukellef: 'kurum', berat: 'ay', ...(store.get('takvimAyar', null) || {}) }, store.get('vergiUzatma', null) || {}).filter((k) => k.kalan >= 0 && k.son >= b && k.son <= ufuk).map((k) => ({ ad: `${k.ad} · ${k.donem}`, son: k.son })); });
    expect(vergi.length, 'takvim motoru önümüzdeki 60 günde son gün veriyor').toBeGreaterThan(0); await expect(a.locator('.aj-kalem .aj-vergi')).toHaveCount(vergi.length); for (const v of vergi.slice(0, 3)) await expect(a).toContainText(v.ad);
    await expect(kutucuk(a, 'Toplam tarih')).toHaveText(String(vergi.length + 2)); await expect(kutucuk(a, 'Görüşme')).toHaveText('1'); await expect(kutucuk(a, 'Nakit uyarısı')).toHaveText('1');
  });
  await test.step('Takvim dosyası Masaüstüne yazılır: tam gün olaylar, sabit kimlik, 75 baytlık satırlar, 1 gün önce hatırlatma', async () => {
    await dugme(a, 'Takvim Dosyası (.ics)').click(); await expect(bildirim).toContainText('Masaüstüne kaydedildi'); await expect.poll(() => icsler().length).toBe(1); const ham = oku(await doluDosya(masaustu, /^CopilotPRO Ajanda .*\.ics$/));
    expect(ham.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n')).toBe(true); expect(ham.endsWith('END:VCALENDAR\r\n')).toBe(true); expect(ham.split('\r\n').every((s) => Buffer.byteLength(s) <= 75), 'satırlar 75 baytı aşmaz').toBe(true); expect(ham.replace(/\r\n/g, ''), 'yalın satır sonu yok').not.toMatch(/[\r\n]/);
    const m = ham.replace(/\r\n /g, ''); // katlanmış satırlar birleştirilir
    expect(m).toMatch(new RegExp(`UID:b:b1@copilotpro\\.local\\r\\nDTSTAMP:\\d{8}T\\d{6}Z\\r\\nDTSTART;VALUE=DATE:${duz(gunIso(3))}\\r\\nDTEND;VALUE=DATE:${duz(gunIso(4))}\\r\\nSUMMARY:Teknik görüşme: Setur\\r\\nDESCRIPTION:Muhasebe Uzmanı\\r\\n`));
    expect(m).toContain(`UID:n:genel@copilotpro.local\r\n`); expect(m).toContain(`DTSTART;VALUE=DATE:${duz(gunIso(5))}\r\nDTEND;VALUE=DATE:${duz(gunIso(6))}\r\nSUMMARY:Nakit açığı\r\n`); expect(m).not.toContain('Reddeden');
    for (const v of vergi) expect(m, `${v.ad} takvim motorundaki gününde`).toContain(`DTSTART;VALUE=DATE:${duz(v.son)}\r\n`); expect(olay(m)).toBe(vergi.length + 2); expect(m.split('TRIGGER:-PT15H').length - 1, 'her olayda 1 gün önce 09:00 hatırlatması').toBe(olay(m));
  });
  await test.step('Ayar diske yazılır; sesle indirilen dosya yeni ayarı taşır', async () => {
    await a.locator('label', { hasText: 'Takvim hatırlatması' }).locator('select').selectOption('gun13'); await expect.poll(() => (kayit().ajandaAyar || {}).hatirlat).toBe('gun13');
    await a.locator('label.chk', { hasText: 'Vergi son günleri' }).locator('input').uncheck(); await expect.poll(() => kayit().ajandaAyar.vergi).toBe(false); await expect(a.locator('.aj-kalem')).toHaveCount(2);
    const once = icsler(); await pencere.locator('#studyoBtn').click(); await expect(a).toBeHidden(); await soyle(app, 'takvim dosyasını indir'); await expect.poll(() => icsler().length).toBe(2); await expect(a, 'başka paneldeyken Ajanda açılır').toBeVisible(); const yeni = icsler().find((x) => !once.includes(x)); await expect.poll(() => oku(yeni).endsWith('END:VCALENDAR\r\n'), { message: 'dosya yazıldı' }).toBe(true);
    const m = oku(yeni).replace(/\r\n /g, ''); expect(olay(m)).toBe(2); expect([...m.matchAll(/TRIGGER:(\S+)/g)].map((x) => x[1])).toEqual(['-PT15H', '-P2DT15H', '-PT15H', '-P2DT15H']);
    await dugme(a, 'Ajandayı Kopyala').click(); await expect(bildirim).toContainText('Ajanda panoya kopyalandı'); expect(await app.evaluate(({ clipboard }) => clipboard.readText())).toMatch(/^Ajanda: \d\d\.\d\d\.\d{4} – \d\d\.\d\d\.\d{4}\r?\n[\s\S]*\[Görüşme\] Teknik görüşme: Setur — Muhasebe Uzmanı/);
  });
  await test.step('Ana süreç yalnız geçerli takvim metnini yazar', async () => {
    const sonuc = await pencere.evaluate(async () => { const dene = async (data) => { try { return await window.copilot.invoke('studio-save', { tur: 'ics', ad: 'Sahte', data }); } catch (e) { return `HATA: ${e.message}`; } }; return [await dene('<html><script>alert(1)</script></html>'), await dene('BEGIN:VCALENDAR\nVERSION:2.0\nEND:VCALENDAR\n'), await dene(`BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${'X'.repeat(2 * 1024 * 1024)}\r\nEND:VCALENDAR\r\n`)]; });
    for (const x of sonuc) expect(x).toMatch(/^HATA: .*Takvim dosyası geçersiz/); expect(fs.readdirSync(masaustu).filter((x) => /Sahte/.test(x))).toEqual([]);
    await beklenenRetler(hatalar, /studio-save[\s\S]*Takvim dosyası geçersiz/, 3);
  });
});

test('Terim kartları: yazılan cevap denetlenir; puan aralıklı tekrara ve diske yazılır; sesle gösterilir ve puanlanır; kendi kartı eklenir, silinince ilerlemesi de gider', async ({ uyg: { app, pencere, db } }) => {
  const k = pencere.locator('#bolum_kart'); const bildirim = pencere.locator('#toastBar'); const kayit = () => JSON.parse(fs.readFileSync(db, 'utf8')); const ilerleme = (anahtar) => (kayit().kartIlerleme || {})[anahtar];
  const sozluk = await pencere.evaluate(() => KART.SOZLUK.map((x) => ({ anahtar: `t:${x[0]}`, tr: x[2], en: x[3] }))); // eslint-disable-line no-undef
  const bul = async () => { const on = await k.locator('.kt-on').textContent(); const x = sozluk.find((y) => y.tr === on); expect(x, `ön yüz sözlükte: ${on}`).toBeTruthy(); return x; }; const cevap = () => k.locator('label', { hasText: 'Cevabını yaz' }).locator('input');

  await test.step('Sesle açılır; bugünün sırası 10 yeni karttır; yazılan doğru cevap onaylanır ve kart yarına ertelenir', async () => {
    await soyle(app, 'terim kartlarını aç'); await expect(k).toBeVisible(); await expect(pencere.locator('#provaNextBtn')).toBeHidden(); await expect(kutucuk(k, 'Bugün sorulacak')).toHaveText('10'); await expect(kutucuk(k, 'Yeni')).toHaveText(String(sozluk.length)); await expect(k.locator('.kt-arka')).toHaveCount(0);
    const x = await bul(); await cevap().fill(x.en.toUpperCase()); await cevap().press('Enter'); await expect(k.locator('.kt-arka')).toHaveText(x.en); await expect(k.locator('.st-rozet.ok')).toContainText('Yazdığın cevap doğru'); await dugme(k, 'Bildim').click();
    await expect.poll(() => ilerleme(x.anahtar), { message: 'ilerleme diskte' }).toMatchObject({ k: 1, son: gunIso(1), n: 1 }); await expect(kutucuk(k, 'Bugün sorulacak')).toHaveText('9'); await expect(kutucuk(k, 'Bugün çalışılan')).toHaveText('1'); await expect(k.locator('.kt-arka')).toHaveCount(0);
  });
  await test.step('Yanlış cevap uyarılır, puanı kullanıcı verir; bilinmeyen kart oturumun sonuna eklenir', async () => {
    const x = await bul(); await cevap().fill('kesinlikle yanlış'); await dugme(k, 'Arka Yüzü Göster').click(); await expect(k.locator('.st-rozet.bad')).toContainText('Yazdığın: "kesinlikle yanlış"'); await expect(k.locator('.kt-arka')).toHaveText(x.en);
    await dugme(k, 'Bilemedim').click(); await expect.poll(() => ilerleme(x.anahtar)).toMatchObject({ k: 1, son: gunIso(1), n: 1 }); await expect(kutucuk(k, 'Bugün sorulacak')).toHaveText('9'); // 8 yeni + sona eklenen kart
  });
  await test.step('Sesle: arka yüz görülmeden puan verilmez; "arka yüzü göster" ve "bildim" aynı düğmelerin işini yapar', async () => {
    const x = await bul(); await soyle(app, 'bildim'); await expect(bildirim).toContainText('Önce arka yüzü göster'); expect(ilerleme(x.anahtar)).toBeUndefined();
    await soyle(app, 'arka yüzü göster'); await expect(k.locator('.kt-arka')).toHaveText(x.en); await soyle(app, 'bildim'); await expect.poll(() => ilerleme(x.anahtar)).toMatchObject({ k: 1, n: 1 }); await expect(kutucuk(k, 'Bugün sorulacak')).toHaveText('8');
    await k.locator('label', { hasText: 'Yön' }).locator('select').selectOption('en-tr'); await expect.poll(() => (kayit().kartAyar || {}).yon).toBe('en-tr'); const on = await k.locator('.kt-on').textContent(); expect(sozluk.some((y) => y.en === on), 'yön değişince ön yüz İngilizce').toBe(true);
  });
  await test.step('Kendi kartı: eklenir ve diske yazılır; ilerlemesiyle birlikte silinir ve silindi olarak işaretlenir', async () => {
    const soru = 'TFRS 16 kiralamalarda kullanım hakkı varlığı nedir?'; await dugme(k, 'Kart Ekle').click(); await alanDoldur(k, 'Ön yüz', soru); await alanDoldur(k, 'Arka yüz', 'Kiracının kiralanan varlığı kullanma hakkını gösteren varlık.'); await dugme(k, 'Kartı Kaydet').click(); await expect(bildirim).toContainText('Kart kaydedildi');
    await expect.poll(() => (kayit().kartlar || []).map((x) => x.on), { message: 'kart diskte' }).toEqual([soru]); const id = kayit().kartlar[0].id; expect(kayit().kartAyar.deste).toBe('kendi'); await expect(k.locator('.kt-on')).toHaveText(soru);
    await dugme(k, 'Arka Yüzü Göster').click(); await expect(k.locator('.kt-arka')).toContainText('kullanma hakkını gösteren varlık'); await dugme(k, 'Bildim').click(); await expect.poll(() => ilerleme(`k:${id}`)).toMatchObject({ k: 1, n: 1 }); await expect(k).toContainText('Bugünlük bu destede sorulacak kart kalmadı');
    await k.locator('details.kt-liste summary').click(); await dugme(k, 'Kartı Düzenle').click(); await dugme(k, 'Kartı Sil').click(); await k.getByRole('button', { name: 'Emin?' }).click();
    await expect.poll(() => [kayit().kartlar.length, Object.keys(kayit().kartIlerleme).filter((x) => x.startsWith('k:')).length, Object.keys(kayit().silinenler || {}).filter((x) => x.startsWith('c:')).length], { message: 'kart, ilerlemesi ve silme işareti diskte' }).toEqual([0, 0, 1]);
    expect(Object.keys(kayit().kartIlerleme).filter((x) => x.startsWith('t:')).length, 'terim ilerlemesi yerinde').toBe(3); await expect(k).toContainText('Henüz kendi kartın yok');
  });
});

test('Yaşlandırma: cari ekstre gerçek dosyadan okunur, ödemeler belgelere düşer; rapor Excel’e formülle yazılır; vadesi gelmemiş tutar nakit planına aktarılır ve diske yazılır', async ({ uyg: { app, pencere, db } }) => {
  const ExcelJS = require('exceljs'); const y = pencere.locator('#bolum_yaslandirma'); const bildirim = pencere.locator('#toastBar'); const kayit = () => JSON.parse(fs.readFileSync(db, 'utf8')); const masaustu = await app.evaluate(({ app: a }) => a.getPath('desktop')); const g = (n) => trTarih(gunIso(n));
  // Kaya: A1 100.000 (59 gün gecikmiş) − 60.000 belgesiz ödeme = 40.000; A2 50.000 (14 gün gecikmiş). Demir: B1 30.000 (vadesi 10 gün sonra) − belge numaralı 10.000 ödeme = 20.000
  const ekstre = ['Cari Adı;Tarih;Vade Tarihi;Belge No;Borç;Alacak', `Kaya Tekstil;${g(-90)};${g(-59)};A1;100.000,00;`, `Kaya Tekstil;${g(-44)};${g(-14)};A2;50.000,00;`, `Kaya Tekstil;${g(-40)};;;;60.000,00`, `Demir Büfe;${g(-20)};${g(10)};B1;30.000,00;`, `Demir Büfe;${g(-5)};;b-1;;10.000,00`].join('\n');

  await test.step('Sesle açılan sekmede dosya okunur; kapama, dilimler ve takip önceliği doğru', async () => {
    await soyle(app, 'yaşlandırma raporunu aç'); await expect(y).toBeVisible(); await expect(y).toContainText('Henüz dosya yok');
    await dosyaSec(pencere, y.getByRole('button', { name: 'Cari Ekstre / Açık Fatura Listesi Seç' }), 'cari.csv', ekstre); await expect(bildirim).toContainText('cari.csv: 5 satır okundu');
    await expect(kutucuk(y, 'Toplam açık')).toHaveText('110.000,00'); await expect(kutucuk(y, 'Vadesi gelmemiş')).toHaveText('20.000,00'); await expect(kutucuk(y, 'Gecikmiş(?! oranı)')).toHaveText('90.000,00'); await expect(kutucuk(y, 'Gecikmiş oranı')).toHaveText('%82'); await expect(kutucuk(y, 'Cari / belge')).toHaveText('2 / 3');
    await expect(y.locator('.ys-oncelik')).toHaveText([/^1\. Kaya Tekstil: 90\.000,00 TL gecikmiş · en eski 59 gün/]); const kaya = y.locator('table').first().locator('tr', { hasText: 'Kaya Tekstil' }); await expect(kaya).toContainText('50.000,00'); await expect(kaya).toContainText('40.000,00'); await expect(kaya).toContainText('90.000,00');
  });
  await test.step('Vade farkı: oran yazılmadıkça tutar yok; yazılınca hesaplanır ve diske yalnız oran yazılır', async () => {
    await expect(y).not.toContainText('Vade farkı toplamı'); await expect(y.locator('label', { hasText: 'Yıllık faiz oranı' }).locator('input')).toHaveValue(''); await alanDoldur(y, 'Yıllık faiz oranı', '36'); await expect.poll(() => (kayit().yaslandirmaAyar || {}).faiz).toBe(36);
    await expect(kutucuk(y, 'Vade farkı toplamı')).toHaveText('3.060,00'); await expect(y.locator('.ys-fark')).toHaveText(['Kaya Tekstil: 3.060,00 TL (2 belge)']); // 40.000 × %36 × 59 / 360 + 50.000 × %36 × 14 / 360
  });
  await test.step('Tahsilat hatırlatması: gecikmiş carinin metni dosyadaki belgelerden üretilir; ton sesle seçilip kopyalanır; vade farkı yalnız istenince eklenir; diske yalnız imza yazılır', async () => {
    const metin = y.locator('.ys-metin'); await expect(y.locator('#ysHatirlatmaCari option')).toHaveText([/^Kaya Tekstil — 90\.000,00 TL · en eski 59 gün$/]); await expect(metin).toContainText('Konu: Ödeme hatırlatması: vadesi geçen 2 belge, 90.000,00 TL');
    await expect(metin).toContainText(`• A1 — belge tarihi ${g(-90)}, vade ${g(-59)}, kalan 40.000,00 TL (59 gün gecikme)`); await expect(metin).toContainText(`• A2 — belge tarihi ${g(-44)}, vade ${g(-14)}, kalan 50.000,00 TL (14 gün gecikme)`); await expect(metin).not.toContainText('vade farkı'); await expect(metin).not.toContainText('B1');
    await alanDoldur(y, 'Gönderen (imza)', 'Ahmet Yılmaz · Yılmaz Mali Müşavirlik'); await expect.poll(() => (kayit().yaslandirmaAyar || {}).gonderen, { message: 'imza diskte' }).toBe('Ahmet Yılmaz · Yılmaz Mali Müşavirlik'); await expect(metin).toContainText('Ahmet Yılmaz · Yılmaz Mali Müşavirlik');
    await y.locator('label', { hasText: /^Vade farkı/ }).locator('select').selectOption('ekle'); await expect(metin).toContainText('hesaplanan vade farkı 3.060,00 TL’dir (yıllık %36 basit faiz, 360 gün esası)');
    await soyle(app, 'ikinci hatırlatmayı kopyala'); await expect(bildirim).toContainText('Kaya Tekstil: hatırlatma metni panoya kopyalandı'); await expect(y.locator('#ysHatirlatmaTon')).toHaveValue('ikinci'); const duz = (x) => x.replace(/\r\n/g, '\n'); const pano = duz(await app.evaluate(({ clipboard }) => clipboard.readText()));
    expect(pano).toMatch(/^Konu: İkinci hatırlatma: vadesi geçen 2 belge, 90\.000,00 TL\n\nSayın Kaya Tekstil Yetkilisi,\n\nDaha önce de hatırlattığımız üzere/); expect(pano).toMatch(/\nSaygılarımızla,\nAhmet Yılmaz · Yılmaz Mali Müşavirlik$/); expect(pano, 'kopyalanan metin önizlemeyle aynı').toBe(duz(await metin.textContent()));
    await dugme(y, 'Hatırlatma Metnini Kopyala').click(); await expect(bildirim).toContainText('hatırlatma metni panoya kopyalandı'); expect(JSON.stringify(kayit()), 'cari ve belgeler diske yazılmaz').not.toMatch(/Kaya Tekstil|Demir Büfe/);
  });
  await test.step('Excel: dört sayfa, cari satırında toplam ve vade farkında faiz formülü; dilimler dosyada', async () => {
    await dugme(y, 'Yaşlandırma Raporu (.xlsx)').click(); await expect(bildirim).toContainText('Masaüstüne kaydedildi'); const dosya = await doluDosya(masaustu, /Yaşlandırma Alacak.*\.xlsx$/);
    const w = new ExcelJS.Workbook(); await w.xlsx.readFile(path.join(masaustu, dosya)); expect(w.worksheets.map((s) => s.name)).toEqual(['Yaşlandırma', 'Açık Belgeler', 'Vade Farkı', 'Özet']); const s = w.worksheets[0]; expect([w.worksheets[2].getRow(2).getCell(1).value, w.worksheets[2].getRow(2).getCell(6).value.formula]).toEqual(['Kaya Tekstil', 'ROUND(D2*36*E2/36000,2)']); expect([1, 2, 3, 4].map((c) => s.getRow(2).getCell(c).value)).toEqual(['Kaya Tekstil', 0, 50000, 40000]);
    expect(s.getRow(2).getCell(8).value.formula).toBe('SUM(B2:G2)'); expect(s.getRow(2).getCell(9).value.formula).toBe('SUM(C2:G2)'); expect([s.getRow(3).getCell(1).value, s.getRow(3).getCell(2).value]).toEqual(['Demir Büfe', 20000]); expect(w.worksheets[1].rowCount).toBe(1 + 3 + 1); // başlık + 3 açık belge + toplam
  });
  await test.step('Nakit Planına Aktar: yalnız vadesi gelmemiş tutar, vade gününde; yeniden aktarım çoğaltmaz; Nakit Akışı’nda görünür', async () => {
    await dugme(y, 'Nakit Planına Aktar').click(); await expect(bildirim).toContainText('1 haftalık kalem Nakit Akışı planına yazıldı: 20.000,00 TL beklenen tahsilat'); const kalemler = () => (((kayit().nakitPlan || {}).genel || {}).kalemler || []).map((x) => [x.id.slice(0, 10), x.yon, x.tutar, x.tarih, x.ad]);
    await expect.poll(kalemler, { message: 'kalem diskte' }).toEqual([['ys-alacak-', 'giris', 20000, gunIso(10), 'Yaşlandırma: vadesi gelen alacaklar (1 belge)']]); await dugme(y, 'Nakit Planına Aktar').click(); await bekle(600); expect(kalemler()).toHaveLength(1);
    await soyle(app, 'nakit akışını göster'); const n = pencere.locator('#bolum_nakit'); await expect(n).toBeVisible(); await expect(n).toContainText('Yaşlandırma: vadesi gelen alacaklar (1 belge)');
  });
  await test.step('Yön tercihi diske yazılır; dosyanın içeriği yazılmaz; dosya kapatılınca ekran boşalır', async () => {
    await soyle(app, 'yaşlandırma raporunu aç'); await expect(y).toBeVisible(); await expect(y, 'sekme değişince yüklü dosya yerinde').toContainText('cari.csv · Alacaklar (müşteri)'); await y.locator('label', { hasText: 'Yön' }).locator('select').selectOption('borc'); await expect.poll(() => (kayit().yaslandirmaAyar || {}).yon).toBe('borc'); await expect(y).toContainText('cari.csv · Borçlar (satıcı)');
    expect(JSON.stringify(kayit()), 'ekstre diske yazılmaz').not.toMatch(/Kaya Tekstil|Demir Büfe/); await dugme(y, 'Dosyayı Kapat').click(); await expect(y).toContainText('Henüz dosya yok'); await expect(y.locator('table')).toHaveCount(0);
  });
  await test.step('Gerçek .xlsx: kapak sayfası atlanır, Excel tarih hücreleri ve "Kalan Tutar" sütunu okunur', async () => {
    const tarih = (n) => new Date(`${gunIso(n)}T00:00:00Z`); const kitap = new ExcelJS.Workbook(); kitap.addWorksheet('Kapak').addRows([['Cari Hesap Ekstresi'], ['Tarih', 'Hazırlayan'], [tarih(0), 'Muhasebe']]);
    kitap.addWorksheet('Açık Faturalar').addRows([['Müşteri', 'Fatura Tarihi', 'Vade', 'Fatura No', 'Kalan Tutar'], ['Kaya Tekstil', tarih(-90), tarih(-59), 'A1', 40000], ['Demir Büfe', tarih(-20), tarih(10), 'B1', 20000.5]]); const icerik = Buffer.from(await kitap.xlsx.writeBuffer());
    await y.locator('label', { hasText: 'Yön' }).locator('select').selectOption('alacak'); const [secici] = await Promise.all([pencere.waitForEvent('filechooser'), y.getByRole('button', { name: 'Cari Ekstre / Açık Fatura Listesi Seç' }).click()]);
    await secici.setFiles({ name: 'acik.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: icerik }); await expect(bildirim).toContainText('acik.xlsx: 2 satır okundu');
    await expect(kutucuk(y, 'Toplam açık')).toHaveText('60.000,50'); await expect(kutucuk(y, 'Vadesi gelmemiş')).toHaveText('20.000,50'); await expect(y.locator('.ys-oncelik')).toHaveText([/^1\. Kaya Tekstil: 40\.000,00 TL gecikmiş · en eski 59 gün/]);
  });
});

test('Mizan farkı: sesle açılınca Beyan grubu yüklenir; iki dönemin mizanı gerçek dosyadan okunur; işaretler, süzgeç ve eşik çalışır; fark Excel’e formülle yazılır, mizan diske yazılmaz', async ({ uyg: { app, pencere, db } }) => {
  const ExcelJS = require('exceljs'); const m = pencere.locator('#bolum_mizanfark'); const bildirim = pencere.locator('#toastBar'); const kayit = () => JSON.parse(fs.readFileSync(db, 'utf8')); const masaustu = await app.evaluate(({ app: a }) => a.getPath('desktop')); const yuklu = () => pencere.evaluate(() => [typeof window.MIZANFARK, window.TEMBEL.hazir('beyan')]);
  const bas = 'Hesap Kodu;Hesap Adı;Borç;Alacak';
  const once = [bas, '100;Kasa;50000;0', '102.01;Banka A;300000;0', '102.02;Banka B;100000;0', '120.01;Kaya Tekstil;250000;0', '320.01;ABC Ltd;0;180000', '340;Alınan Sipariş Avansları;0;20000', '500;Sermaye;0;400000', '600;Yurtiçi Satışlar;0;900000', '770;Genel Yönetim Giderleri;800000;0'].join('\n');
  const simdi = [bas, '100;Kasa;52000;0', '102.01;Banka A;120000;0', '102.03;Banka C;90000;0', '120.01;Kaya Tekstil;0;30000', '159;Verilen Sipariş Avansları;75000;0', '320.01;ABC Ltd;0;187000', '500;Sermaye;0;400000', '600;Yurtiçi Satışlar;0;1100000', '770;Genel Yönetim Giderleri;1380000;0'].join('\n');

  await test.step('Tembel yükleme: modül açılışta yok, sesli komutla gelir', async () => {
    expect(await yuklu()).toEqual(['undefined', false]); await soyle(app, 'mizan farkını aç'); await expect(m).toBeVisible(); expect(await yuklu()).toEqual(['object', true]); await expect(m).toContainText('İki dönemin mizanını seç'); await expect(pencere.locator('#beyanKatalogIc')).toBeHidden(); // alt sekmede yalnız kendi bölümü
  });
  await test.step('İki dosya: özet, sınıf tablosu ve işaretler', async () => {
    await dosyaSec(pencere, m.getByRole('button', { name: 'Önceki Dönem Mizanını Seç' }), 'kasim.csv', once); await expect(bildirim).toContainText('kasim.csv okundu'); await expect(m).toContainText('Yüklü: kasim.csv (9 hesap)'); await expect(m).toContainText('öbür dönemin mizanını da seç');
    await dosyaSec(pencere, m.getByRole('button', { name: 'Cari Dönem Mizanını Seç' }), 'aralik.csv', simdi); await expect(m).toContainText('Yüklü: aralik.csv (9 hesap)');
    for (const [ad, v] of [['Karşılaştırılan hesap', '9'], ['Değişen', '8'], ['Eşiği aşan', '6'], ['Yeni hesap', '1'], ['Kapanan hesap', '1'], ['Yön değiştiren', '1']]) await expect(kutucuk(m, ad), ad).toHaveText(v);
    const hesaplar = m.locator('table').nth(1).locator('tbody tr'); await expect(hesaplar).toHaveCount(8); await expect(hesaplar.first()).toContainText('770'); await expect(hesaplar.first()).toContainText('580.000,00'); // farkı en büyük olan başta
    await m.locator('.by-cip button', { hasText: 'Yön değiştiren' }).click(); await expect(m.locator('table').nth(1).locator('tbody tr')).toHaveCount(1); await expect(m.locator('table').nth(1).locator('tbody tr')).toContainText('-280.000,00'); await expect(m.locator('.by-cip button', { hasText: 'Yön değiştiren' })).toHaveAttribute('aria-pressed', 'true');
  });
  await test.step('Eşik ve düzey diske yazılır, sonuç yeniden hesaplanır', async () => {
    await alanDoldur(m, 'TL eşiği', '250.000'); await expect.poll(() => (kayit().mizanFarkAyar || {}).esikTl).toBe(250000); await expect(kutucuk(m, 'Eşiği aşan')).toHaveText('2');
    await m.locator('label', { hasText: 'Düzey' }).locator('select').selectOption('alt'); await expect.poll(() => kayit().mizanFarkAyar.duzey).toBe('alt'); await expect(kutucuk(m, 'Karşılaştırılan hesap')).toHaveText('11'); await expect(kutucuk(m, 'Yeni hesap')).toHaveText('2');
  });
  await test.step('Excel: fark ve yüzde formül, Açıklama sütunu boş; özet panoya kopyalanır; mizan diske yazılmaz', async () => {
    await dugme(m, 'Mizan Farkı (.xlsx)').click(); await expect(bildirim).toContainText('Masaüstüne kaydedildi'); const dosya = await doluDosya(masaustu, /Mizan Farkı Alt Hesap.*\.xlsx$/);
    const w = new ExcelJS.Workbook(); await w.xlsx.readFile(path.join(masaustu, dosya)); expect(w.worksheets.map((s) => s.name)).toEqual(['Hesap Farkları', 'Sınıf Özeti', 'Özet']); const s = w.worksheets[0]; expect(s.getRow(1).values.slice(1)).toEqual(['Hesap kodu', 'Hesap adı', 'Önceki dönem', 'Cari dönem', 'Fark', 'Değişim', 'İşaret', 'Açıklama']);
    expect([String(s.getRow(2).getCell(1).value), s.getRow(2).getCell(3).value, s.getRow(2).getCell(4).value]).toEqual(['770', 800000, 1380000]); expect(s.getRow(2).getCell(5).value.formula).toBe('D2-C2'); expect(s.getRow(2).getCell(6).value.formula).toBe('IF(C2=0,"",(D2-C2)/ABS(C2))'); expect(s.getRow(2).getCell(8).value || '').toBe(''); expect(s.rowCount).toBe(1 + 11 + 1); // başlık + 11 hesap + toplam
    await dugme(m, 'Değişim Özetini Kopyala').click(); await expect(bildirim).toContainText('panoya kopyalandı'); expect(await app.evaluate(({ clipboard }) => clipboard.readText())).toMatch(/^Mizan farkı \(Alt hesap[^)]*\)\): 10 hesap değişti/);
    expect(JSON.stringify(kayit()), 'mizan diske yazılmaz').not.toMatch(/Kaya Tekstil|Genel Yönetim|1380000/); await dugme(m, 'Mizanları Kapat').click(); await expect(m).toContainText('İki dönemin mizanını seç'); await expect(m.locator('table')).toHaveCount(0);
  });
});

test('Mali tablolar: mizandan bilanço ve gelir tablosu çıkar, aktif = pasif; oranlar finans şablonundan gelir; Excel formülle yazılır; fark varsa nedeni kırmızı kutuda, mizan diske yazılmaz', async ({ uyg: { app, pencere, db } }) => {
  const ExcelJS = require('exceljs'); const t = pencere.locator('#bolum_malitablo'); const bildirim = pencere.locator('#toastBar'); const kayit = () => JSON.parse(fs.readFileSync(db, 'utf8')); const masaustu = await app.evaluate(({ app: a }) => a.getPath('desktop')); const dosyalar = () => fs.readdirSync(masaustu).filter((x) => /Mali Tablolar.*\.xlsx$/.test(x));
  // Borç = alacak = 3.360.000; 770 yansıtılmamış 200.000 faaliyet giderine eklenir → dönem kârı 370.000, aktif = pasif = 1.600.000
  const mizan = ['Hesap Kodu;Hesap Adı;Borç;Alacak', '100;Kasa;50000;0', '102;Bankalar;350000;0', '120;Alıcılar;400000;0', '153;Ticari Mallar;300000;0', '191;İndirilecek KDV;20000;0', '253;Tesis Makine ve Cihazlar;600000;0', '257;Birikmiş Amortismanlar;0;120000', '300;Banka Kredileri;0;200000', '320;Satıcılar;0;250000', '360;Ödenecek Vergi ve Fonlar;0;30000', '400;Banka Kredileri;0;150000',
    '500;Sermaye;0;500000', '570;Geçmiş Yıllar Kârları;0;100000', '600;Yurtiçi Satışlar;0;2000000', '610;Satıştan İadeler;50000;0', '621;Satılan Ticari Mallar Maliyeti;1200000;0', '632;Genel Yönetim Giderleri;150000;0', '642;Faiz Gelirleri;0;10000', '660;Kısa Vadeli Borçlanma Giderleri;40000;0', '770;Genel Yönetim Giderleri;200000;0'].join('\n');

  await test.step('Sesle açılınca modül yüklenir; mizan okunur, bilanço denk, gelir tablosu ve oranlar görünür', async () => {
    expect(await pencere.evaluate(() => typeof window.MALITABLO)).toBe('undefined'); await soyle(app, 'mali tabloları aç'); await expect(t).toBeVisible(); expect(await pencere.evaluate(() => typeof window.MALITABLO)).toBe('object'); await expect(t).toContainText('Henüz mizan yok');
    await dosyaSec(pencere, t.getByRole('button', { name: 'Mali Tablo İçin Mizan Seç' }), 'aralik.csv', mizan); await expect(bildirim).toContainText('aralik.csv okundu'); await expect(t).toContainText('Yüklü: aralik.csv (20 hesap)');
    for (const [ad, v] of [['Aktif toplamı', '1.600.000,00'], ['Yabancı kaynaklar', '630.000,00'], ['Öz kaynaklar', '970.000,00'], ['Net satışlar', '1.950.000,00'], ['Dönem kârı', '370.000,00'], ['Denklik', 'Aktif = Pasif']]) await expect(kutucuk(t, ad), ad).toHaveText(v);
    const tablo = t.locator('table'); await expect(tablo).toHaveCount(4); await expect(tablo.nth(0).locator('tr', { hasText: 'Maddi Duran Varlıklar' })).toContainText('480.000,00'); await expect(tablo.nth(1).locator('tr', { hasText: 'Dönem sonucu (gelir tablosundan' })).toContainText('370.000,00');
    await expect(tablo.nth(2).locator('tr', { hasText: 'Faaliyet Giderleri (-)' })).toContainText('350.000,00'); await expect(tablo.nth(3).locator('tr', { hasText: 'Cari oran' })).toContainText('2,33'); await expect(t).toContainText('75–77 hesaplarında yansıtılmamış 200.000,00 TL faaliyet giderlerine eklendi'); await expect(t.locator('.fis-hata')).toHaveCount(0);
  });
  await test.step('Excel: toplamlar ve ara sonuçlar formül, oran sayfası girdilere bağlı; sesle de iner; özet kopyalanır', async () => {
    await dugme(t, 'Mali Tablolar (.xlsx)').click(); await expect(bildirim).toContainText('Masaüstüne kaydedildi'); await expect.poll(() => dosyalar().length).toBe(1); await doluDosya(masaustu, /Mali Tablolar.*\.xlsx$/);
    const w = new ExcelJS.Workbook(); await w.xlsx.readFile(path.join(masaustu, dosyalar()[0])); expect(w.worksheets.map((s) => s.name)).toEqual(['Bilanço', 'Gelir Tablosu', 'Girdiler', 'Oranlar', 'Özet']); const b = w.worksheets[0]; const g = w.worksheets[1];
    expect([b.getRow(2).getCell(2).value, b.getRow(2).getCell(3).value.formula, b.getRow(9).getCell(2).value, b.getRow(9).getCell(3).value.formula]).toEqual(['DÖNEN VARLIKLAR', 'SUM(C3:C6)', 'AKTİF TOPLAMI', 'C2+C7']); expect([b.getRow(3).getCell(1).value, b.getRow(3).getCell(3).value]).toEqual(['10', 400000]);
    expect([g.getRow(4).getCell(3).value.formula, g.getRow(12).getCell(3).value.formula, g.getRow(17).getCell(2).value, g.getRow(17).getCell(3).value.formula]).toEqual(['C2-C3', 'C8+C9-C10-C11', 'Dönem Net Kârı veya Zararı', 'C15-C16']); expect(String(w.worksheets[3].getRow(2).getCell(2).value.formula)).toBe('Girdiler!$B$2/Girdiler!$B$5');
    await bekle(1100); await soyle(app, 'excel indir'); await expect.poll(() => dosyalar().length, { message: 'sesle ikinci dosya' }).toBe(2);
    await dugme(t, 'Mali Tablo Özetini Kopyala').click(); await expect(bildirim).toContainText('panoya kopyalandı'); expect(await app.evaluate(({ clipboard }) => clipboard.readText())).toMatch(/^Mali tablo özeti — aralik\.csv\r?\nAktif toplamı: 1\.600\.000,00 TL[\s\S]*Cari oran: 2,33[\s\S]*Denklik: Aktif = Pasif\.$/);
  });
  await test.step('Fark gizlenmez: yansıtılmamış üretim maliyeti kırmızı kutuda; oran uydurulmaz; mizan diske yazılmaz', async () => {
    // Gerçek .xlsx: kapak sayfası atlanır, sayısal hesap kodu ve tutar hücreleri okunur
    const kitap = new ExcelJS.Workbook(); kitap.addWorksheet('Kapak').addRows([['Kaya Tekstil A.Ş.'], ['Geçici mizan']]); kitap.addWorksheet('Mizan').addRows([['Hesap Kodu', 'Hesap Adı', 'Borç', 'Alacak'], [100, 'Kasa', 1000, 0], [500, 'Sermaye', 0, 1000], [710, 'Direkt İlk Madde ve Malzeme Giderleri', 300, 0], [320, 'Satıcılar', 0, 300]]);
    const [secici] = await Promise.all([pencere.waitForEvent('filechooser'), t.getByRole('button', { name: 'Mali Tablo İçin Mizan Seç' }).click()]); await secici.setFiles({ name: 'eksik.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from(await kitap.xlsx.writeBuffer()) }); await expect(bildirim).toContainText('eksik.xlsx okundu'); await expect(t).toContainText('Yüklü: eksik.xlsx (4 hesap)');
    const kutu = t.locator('.fis-hata'); await expect(kutu).toContainText('Aktif − Pasif farkı: -300,00 TL'); await expect(kutu).toContainText('70–74 hesaplarında yansıtılmamış üretim / hizmet maliyeti var'); await expect(kutucuk(t, 'Denklik')).toHaveText('Fark -300,00'); await expect(t).toContainText('Oranlar hesaplanamadı: Net satışlar pozitif bir sayı olmalı'); await expect(t.locator('table')).toHaveCount(3);
    expect(JSON.stringify(kayit()), 'mizan diske yazılmaz').not.toMatch(/Tesis Makine|Direkt İlk Madde|1600000/); await dugme(t, 'Mali Tablo Mizanını Kapat').click(); await expect(t).toContainText('Henüz mizan yok'); await expect(t.locator('table')).toHaveCount(0);
  });
});

test('Mali tablolar, iki dönem ve yeniden sınıflandırma: seçenek kapalı gelir, sesle açılır ve diske yazılır; ters bakiyeli alt hesaplar karşı hesapta görünür; önceki dönem sesle yüklenir, karşılaştırmalı Excel formülle yazılır', async ({ uyg: { app, pencere, db } }) => {
  const ExcelJS = require('exceljs'); const t = pencere.locator('#bolum_malitablo'); const bildirim = pencere.locator('#toastBar'); const kayit = () => JSON.parse(fs.readFileSync(db, 'utf8')); const masaustu = await app.evaluate(({ app: a }) => a.getPath('desktop')); const tablo = t.locator('table');
  const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'; const kitap = async (satirlar) => { const w = new ExcelJS.Workbook(); w.addWorksheet('Mizan').addRows([['Hesap Kodu', 'Hesap Adı', 'Borç', 'Alacak'], ...satirlar]); return Buffer.from(await w.xlsx.writeBuffer()); };
  // Kapalı: aktif = pasif = 1.030.000 · açık: 1.125.000 (+40.000 kredili banka, +30.000 alacaklı müşteri, +25.000 borçlu satıcı). Önceki dönem: 870.000
  const cari = [['100', 'Kasa', 50000, 0], ['102.01', 'Banka A', 350000, 0], ['102.02', 'Banka B (KMH)', 0, 40000], ['120.01', 'Kaya Tekstil', 400000, 0], ['120.02', 'Demir Büfe', 0, 30000], ['153', 'Ticari Mallar', 300000, 0], ['320.01', 'ABC Ltd', 0, 250000], ['320.02', 'XYZ A.Ş.', 25000, 0], ['500', 'Sermaye', 0, 500000], ['600', 'Yurtiçi Satışlar', 0, 2000000], ['621', 'STMM', 1200000, 0], ['770', 'Genel Yönetim Giderleri', 495000, 0]];
  const onceki = [['100', 'Kasa', 20000, 0], ['102.01', 'Banka A', 200000, 0], ['120.01', 'Kaya Tekstil', 300000, 0], ['153', 'Ticari Mallar', 250000, 0], ['254', 'Taşıtlar', 100000, 0], ['320.01', 'ABC Ltd', 0, 200000], ['500', 'Sermaye', 0, 500000], ['600', 'Yurtiçi Satışlar', 0, 1500000], ['621', 'STMM', 1000000, 0], ['770', 'Genel Yönetim Giderleri', 330000, 0]];
  const sesleSec = async (soz, ad, tampon) => { const [secici] = await Promise.all([pencere.waitForEvent('filechooser'), soyle(app, soz)]); await secici.setFiles({ name: ad, mimeType: XLSX, buffer: tampon }); };

  await test.step('Seçenek kapalı gelir: ters bakiyeli alt hesaplar yalnız listelenir; sesle açılınca tablo yeniden kurulur ve tercih diske yazılır', async () => {
    await sesleSec('mali tablo için mizan yükle', 'cari.xlsx', await kitap(cari)); await expect(t).toBeVisible(); await expect(bildirim).toContainText('cari.xlsx okundu'); await expect(t.locator('#maliSiniflaSec')).toHaveValue(''); expect(kayit().maliTabloAyar).toBeUndefined();
    await expect(kutucuk(t, 'Aktif toplamı')).toHaveText('1.030.000,00'); await expect(t).toContainText('3 ters bakiyeli kalem var (102, 120, 320 alt hesapları): toplam 95.000,00 TL karşı hesaba aktarılmadı'); await expect(tablo).toHaveCount(5); await expect(tablo.nth(4).locator('tr', { hasText: '120.02' })).toContainText('340 Alınan Sipariş Avansları');
    await soyle(app, 'ters bakiyeleri aktar'); await expect(bildirim).toContainText('Ters bakiyeli alt hesaplar: Karşı hesaba aktar'); await expect(t.locator('#maliSiniflaSec')).toHaveValue('aktar'); await expect.poll(() => kayit().maliTabloAyar, { message: 'tercih diskte' }).toEqual({ sinifla: true });
    for (const [ad, v] of [['Aktif toplamı', '1.125.000,00'], ['Yabancı kaynaklar', '320.000,00'], ['Öz kaynaklar', '805.000,00'], ['Denklik', 'Aktif = Pasif']]) await expect(kutucuk(t, ad), ad).toHaveText(v);
    await expect(tablo.nth(0).locator('tr', { hasText: 'Stoklar' })).toContainText('325.000,00'); await expect(tablo.nth(1).locator('tr', { hasText: 'Mali Borçlar' })).toContainText('40.000,00'); await expect(tablo.nth(1).locator('tr', { hasText: 'Alınan Avanslar' })).toContainText('30.000,00'); await expect(t).toContainText('mevzuat hükmü olarak sunulmaz');
  });
  await test.step('Önceki dönem sesle yüklenir: tablolar altı sütun olur; karşılaştırmalı Excel diske formülle yazılır ve geri okunur', async () => {
    await sesleSec('mali tablo için önceki dönem mizanını yükle', 'once.xlsx', await kitap(onceki)); await expect(bildirim).toContainText('once.xlsx okundu (önceki dönem)'); await expect(kutucuk(t, 'Aktif değişimi')).toHaveText('%29,3'); await expect(tablo.nth(0).locator('th')).toHaveText(['Kod', 'Kalem', 'Önceki dönem', 'Cari dönem', 'Fark', 'Değişim']);
    await expect(tablo.nth(0).locator('tr', { hasText: 'AKTİF TOPLAMI' }).locator('td')).toHaveText(['', 'AKTİF TOPLAMI', '870.000,00', '1.125.000,00', '255.000,00', '%29,31']); await expect(tablo.nth(1).locator('tr', { hasText: 'Mali Borçlar' }).locator('td')).toHaveText(['30', 'Mali Borçlar', '0,00', '40.000,00', '40.000,00', '']);
    await expect(tablo.nth(2).locator('tr', { hasText: 'Dönem Net Kârı veya Zararı' })).toContainText('%79,41'); await expect(tablo.nth(3).locator('tr', { hasText: 'Cari oran' }).locator('td')).toHaveText(['Cari oran', '3,85', '3,52', '-0,33']);
    await soyle(app, 'excel indir'); await expect(bildirim).toContainText(/Masaüstüne kaydedildi: .*Mali Tablolar Karşılaştırmalı/); const ad = await doluDosya(masaustu, /Mali Tablolar Karşılaştırmalı.*\.xlsx$/); const w = new ExcelJS.Workbook(); await w.xlsx.readFile(path.join(masaustu, ad));
    expect(w.worksheets.map((x) => x.name)).toEqual(['Bilanço', 'Gelir Tablosu', 'Girdiler', 'Oranlar', 'Oran Karşılaştırma', 'Sınıflandırma', 'Özet']); const b = w.worksheets[0]; const satir = (ws, re) => { let n = 0; ws.eachRow((r, i) => { if (re.test(String(r.getCell(2).value))) n = i; }); return ws.getRow(n); };
    const at = satir(b, /^AKTİF TOPLAMI$/); expect([3, 4, 5, 6].map((n) => at.getCell(n).value.formula)).toEqual(['C2+C6', 'D2+D6', `D${at.number}-C${at.number}`, `IF(C${at.number}=0,"",(D${at.number}-C${at.number})/ABS(C${at.number}))`]); expect([at.getCell(3).value.result, at.getCell(4).value.result, at.getCell(5).value.result]).toEqual([870000, 1125000, 255000]);
    expect([3, 4].map((n) => b.getRow(2).getCell(n).value.formula)).toEqual(['SUM(C3:C5)', 'SUM(D3:D5)']); expect([b.getRow(3).getCell(3).value, b.getRow(3).getCell(4).value]).toEqual([220000, 400000]); expect(b.getRow(2).getCell(6).numFmt).toBe('0.00%');
    const net = satir(w.worksheets[1], /^Dönem Net Kârı veya Zararı$/); expect([net.getCell(3).value.formula, net.getCell(4).value.formula, net.getCell(3).value.result, net.getCell(4).value.result]).toEqual(['C15-C16', 'D15-D16', 170000, 305000]);
    expect(w.worksheets[4].getRow(2).getCell(4).value.formula).toBe('C2-B2'); expect(w.worksheets[5].getRow(2).values.slice(1)).toEqual(['102.02', 'Banka B (KMH)', 40000, 'alacak', '102', '300 Banka Kredileri']); expect(w.worksheets[6].getColumn(2).values.filter((x) => /^Yapıldı: 3 kalem, toplam 95\.000,00 TL/.test(String(x))).length).toBe(1);
    expect(JSON.stringify(kayit()), 'mizanlar diske yazılmaz').not.toMatch(/Kaya Tekstil|Banka B|1125000/);
  });
  await test.step('Önceki dönem sesle kaldırılır; seçenek sesle kapatılınca tablo ilk hâline döner', async () => {
    await soyle(app, 'önceki dönemi kaldır'); await expect(bildirim).toContainText('Önceki dönem kaldırıldı; tablolar tek dönem'); await expect(tablo.nth(0).locator('th')).toHaveText(['Kod', 'Kalem', 'Tutar']); await expect(dugme(t, 'Önceki Dönemi Kaldır')).toHaveCount(0); await soyle(app, 'önceki dönemi kaldır'); await expect(bildirim).toContainText('Kaldırılacak önceki dönem mizanı yok');
    await soyle(app, 'yeniden sınıflandırmayı kapat'); await expect(bildirim).toContainText('Olduğu gibi göster'); await expect(kutucuk(t, 'Aktif toplamı')).toHaveText('1.030.000,00'); await expect.poll(() => kayit().maliTabloAyar).toEqual({ sinifla: false });
  });
});

test('Zayıf konular destesi: provada düşük puan alan konunun sorusu kendiliğinden kart olur; arka yüz Prova’daki referansla aynıdır ve diske yazılmaz; konu düzelince soru desteden çıkar', async ({ uyg: { app, pencere, db } }) => {
  const k = pencere.locator('#bolum_kart'); const bildirim = pencere.locator('#toastBar'); const kayit = () => JSON.parse(fs.readFileSync(db, 'utf8')); const SORU = 'Dövizli hesaplarda kur değerlemesini nasıl yaparsın?';
  await test.step('Prova yokken deste boştur ve ne yapılacağı söylenir', async () => {
    await soyle(app, 'zayıf konu kartlarını aç'); await expect(k).toBeVisible(); await expect(bildirim).toContainText('Zayıf konular (prova): bugün 0 kart.'); await expect(k.locator('#kartDesteSec')).toHaveValue('zayif'); await expect(k.locator('.bos')).toContainText('Prova’da zayıf ya da gelişmekte olan konu yok');
  });
  let puan = 0;
  await test.step('Provada yetersiz cevap: konu zayıf sayılır', async () => {
    await soyle(app, 'provayı aç'); await pencere.locator('#alt_prova').click(); await pencere.locator('#provaTopic').selectOption('Kur Değerlemesi'); await pencere.locator('#provaNextBtn').click(); await expect(pencere.locator('#provaQ')).toContainText(SORU);
    await pencere.locator('#provaAnswer').fill('Bu konuyu tam hatırlamıyorum, genelde muhasebe programı kendisi yapıyor.'); await pencere.locator('#provaScoreBtn').click(); const sonuc = pencere.locator('#provaResult'); await expect(sonuc).toContainText(/Puan: \d+\/100/);
    puan = Number(/Puan: (\d+)\/100/.exec(await sonuc.textContent())[1]); expect(puan, 'yetersiz cevap hazır sayılmaz').toBeLessThan(70); await expect.poll(() => (kayit().provaHistory || []).length, { message: 'prova diskte' }).toBe(1);
  });
  await test.step('Deste kendiliğinden kurulur: soru karttır, arka yüz Prova referansıdır; puan diske yazılır, referans yazılmaz', async () => {
    await soyle(app, 'zayıf konu kartlarını aç'); await expect(bildirim).toContainText('Zayıf konular (prova): bugün 1 kart.'); await expect(k.locator('#kartDesteSec option').nth(3)).toHaveText('Zayıf konular (prova) (1)'); await expect(k.locator('.kt-on')).toHaveText(SORU);
    await expect(k.locator('.kt-ust')).toContainText(new RegExp(`^Kur Değerlemesi · zayıf · son provalar ${puan}`)); await expect(k.locator('label', { hasText: 'Cevabını yaz' })).toHaveCount(0);
    const referans = await pencere.evaluate(() => provaReference(provaPool().find((g) => g.id === 'kur'))); // eslint-disable-line no-undef
    expect(referans.length).toBeGreaterThan(100); await soyle(app, 'arka yüzü göster'); const arka = k.locator('.kt-arka'); await expect(arka).toHaveClass(/\buzun\b/); expect(await arka.textContent()).toBe(`Cevapta geçmesi beklenenler: 646 · 656 · TCMB · dönem sonu\n\n${referans}`);
    await soyle(app, 'bilemedim'); await expect.poll(() => Object.entries(kayit().kartIlerleme || {}).filter(([x]) => x.startsWith('z:')).map(([, e]) => [e.k, e.n]), { message: 'ilerleme diskte' }).toEqual([[1, 1]]);
    expect(JSON.stringify(kayit()), 'referans metni diske yazılmaz').not.toMatch(/Kambiyo|VUK md|TCMB/);
  });
  await test.step('Konu provada düzelince (son üç provanın ortalaması eşiğin üstünde) soru desteden çıkar', async () => {
    await pencere.evaluate(() => { const t = Date.now(); store.set('provaHistory', [...provaHistory(), ...[96, 97, 98].map((score, i) => ({ id: 'kur', score, pass: true, ts: t + i }))]); }); // eslint-disable-line no-undef
    await soyle(app, 'kendi kartlarımı aç'); await expect(bildirim).toContainText('Kendi kartlarım: bugün 0 kart.'); await soyle(app, 'zayıf konu kartlarını aç'); await expect(bildirim).toContainText('Zayıf konular (prova): bugün 0 kart.'); await expect(k.locator('#kartDesteSec option').nth(3)).toHaveText('Zayıf konular (prova) (0)'); await expect(k.locator('.kt-on')).toHaveCount(0);
  });
});

test('Sesle alt sekme işleri: dosya seçici sesle açılır (ana süreç yalnız sabit listedeki düğmeye basar), özet panoya kopyalanır, tutar nakit planına aktarılır, dosya kapanır; kendi kartı sesle eklenir, düzenlenir ve onayla silinir', async ({ uyg: { app, pencere, db, hatalar } }) => {
  const bildirim = pencere.locator('#toastBar'); const kart = pencere.locator('#sesliKart'); const kayit = () => JSON.parse(fs.readFileSync(db, 'utf8')); const pano = () => app.evaluate(({ clipboard }) => clipboard.readText());
  // Söz ana sürecin kanalından gelir; seçiciyi açan basış da ana süreçten gelir (sayfanın kendi tıklaması dosya seçici açamaz)
  const sesleSec = async (soz, ad, metin) => { const [secici] = await Promise.all([pencere.waitForEvent('filechooser'), soyle(app, soz)]); if (ad) await secici.setFiles({ name: ad, mimeType: 'text/csv', buffer: Buffer.from(metin) }); return secici; };
  const bas = 'Hesap Kodu;Hesap Adı;Borç;Alacak'; const mizan = (kasa) => [bas, `100;Kasa;${kasa};0`, '102;Bankalar;5000;0', '320;Satıcılar;0;3000', `500;Sermaye;0;${kasa + 2000}`].join('\n');

  await test.step('Yaşlandırma: "cari ekstre yükle" sekmeyi açar ve dosya seçiciyi getirir; özet, aktarım ve kapatma sesle yapılır', async () => {
    const y = pencere.locator('#bolum_yaslandirma'); await soyle(app, 'yaşlandırma özetini kopyala'); await expect(y).toBeVisible(); await expect(bildirim).toContainText('Kopyalanacak özet yok: önce dosyayı yükle'); await soyle(app, 'nakit planına aktar'); await expect(bildirim).toContainText('Aktarılacak yaşlandırma yok');
    const csv = ['Cari Adı;Tarih;Vade Tarihi;Belge No;Borç;Alacak', `Kaya Tekstil;${trTarih(gunIso(-70))};${trTarih(gunIso(-40))};A1;100.000,00;`, `Demir Büfe;${trTarih(gunIso(-10))};${trTarih(gunIso(20))};B2;30.000;`].join('\n');
    const secici = await sesleSec('cari ekstre yükle', 'cari.csv', csv); expect(secici.isMultiple()).toBe(false); await expect(bildirim).toContainText('cari.csv: 2 satır okundu'); await expect(y).toContainText('cari.csv');
    await soyle(app, 'yaşlandırma özetini kopyala'); await expect(bildirim).toContainText('Yaşlandırma özeti panoya kopyalandı'); expect(await pano()).toMatch(/^Alacaklar \(müşteri\) yaşlandırma — \d\d\.\d\d\.\d{4}\r?\nToplam açık: 130\.000,00 TL/);
    await soyle(app, 'nakit planına aktar'); await expect(bildirim).toContainText('30.000,00 TL beklenen tahsilat'); await expect.poll(() => ((kayit().nakitPlan || {}).genel || { kalemler: [] }).kalemler.map((x) => [x.yon, x.tutar]), { message: 'aktarılan kalem diskte' }).toEqual([['giris', 30000]]);
    await soyle(app, 'canlı mülakata dön'); await expect(y).toBeHidden(); await soyle(app, 'yaşlandırmayı panoya kopyala'); await expect(y).toBeVisible(); await expect(y).toContainText('cari.csv'); // başka ekrandan söylenince sekme açılır, yüklü dosya durur
    await soyle(app, 'dosyayı kapat'); await expect(bildirim).toContainText('Yüklü dosya kapatıldı'); await expect(y).toContainText('Henüz dosya yok'); await soyle(app, 'dosyayı kapat'); await expect(bildirim).toContainText('Bu ekranda kapatılacak yüklü dosya yok');
  });
  await test.step('Mizan farkı ve mali tablolar: komut Beyan grubunu yükler, seçiciyi açar; özetler sesle kopyalanır, mizan sesle kapanır', async () => {
    const m = pencere.locator('#bolum_mizanfark'); await sesleSec('önceki dönem mizanını yükle', 'once.csv', mizan(1000)); await expect(m).toBeVisible(); await expect(bildirim).toContainText('once.csv okundu'); await sesleSec('cari dönem mizanını yükle', 'simdi.csv', mizan(4000)); await expect(bildirim).toContainText('simdi.csv okundu');
    await soyle(app, 'mizan farkı özetini kopyala'); await expect(bildirim).toContainText('Değişim özeti panoya kopyalandı'); expect(await pano()).toMatch(/^Mizan farkı \(/); await soyle(app, 'mizanları kapat'); await expect(bildirim).toContainText('Yüklü dosya kapatıldı'); await expect(dugme(m, 'Mizanları Kapat')).toHaveCount(0);
    const t = pencere.locator('#bolum_malitablo'); await sesleSec('mali tablo için mizan yükle', 'mizan.csv', mizan(1000)); await expect(t).toBeVisible(); await expect(bildirim).toContainText('mizan.csv okundu'); await soyle(app, 'mali tablo özetini kopyala'); await expect(bildirim).toContainText('Mali tablo özeti panoya kopyalandı'); expect(await pano()).toMatch(/^Mali tablo özeti — mizan\.csv/);
    await soyle(app, 'mizanı kapat'); await expect(bildirim).toContainText('Yüklü dosya kapatıldı'); await expect(t).toContainText('Henüz mizan yok');
  });
  await test.step('Öbür alt sekme seçicileri de kendi sözüyle açılır; ana süreç listede olmayan düğmeye basmaz', async () => {
    for (const [soz, bolum, coklu] of [['banka ekstresi yükle', 'banka', false], ['toplu xml yükle', 'xml', true], ['bizim muavini yükle', 'mutabakat', false], ['karşı taraf ekstresini yükle', 'mutabakat', false]]) { const secici = await sesleSec(soz); await expect(pencere.locator(`#bolum_${bolum}`), soz).toBeVisible(); expect(secici.isMultiple(), soz).toBe(coklu); }
    await soyle(app, 'vazgeç'); for (const id of ['provaNextBtn', 'olmayanDosyaBtn', 'yaslandirmaDosya']) await expect(pencere.evaluate((x) => window.copilot.invoke('sesli-islem', 'dosya', x), id), id).rejects.toThrow(/Bilinmeyen dosya düğmesi/);
    await beklenenRetler(hatalar, /sesli-islem[\s\S]*Bilinmeyen dosya düğmesi/, 3);
  });
  await test.step('Kendi kartı: sesle eklenir, kaydedilir, düzenlenir; silme kartın adıyla onay ister, onaysız silinmez', async () => {
    const k = pencere.locator('#bolum_kart'); const soru = 'Şerefiye hangi durumda doğar?'; await soyle(app, 'kart ekle'); await expect(k).toBeVisible(); await expect(bildirim).toContainText('Kart formu açıldı'); await soyle(app, 'kartı kaydet'); await expect(bildirim).toContainText('Kartın ön yüzünü yaz');
    await alanDoldur(k, 'Ön yüz', soru); await alanDoldur(k, 'Arka yüz', 'Satın alma bedeli, net varlıkların gerçeğe uygun değerini aşınca.'); await soyle(app, 'kartı kaydet'); await expect(bildirim).toContainText('Kart kaydedildi'); await expect.poll(() => (kayit().kartlar || []).map((x) => x.on), { message: 'kart diskte' }).toEqual([soru]);
    await soyle(app, 'kendi kartımı düzenle'); await expect(bildirim).toContainText('Kart düzenlemeye açıldı'); await alanDoldur(k, 'Arka yüz', 'Ödenen bedel, alınan net varlıkların gerçeğe uygun değerini aşınca.'); await soyle(app, 'kartı kaydet'); await expect.poll(() => kayit().kartlar.map((x) => x.arka)).toEqual(['Ödenen bedel, alınan net varlıkların gerçeğe uygun değerini aşınca.']);
    await soyle(app, 'kendi kartımı sil'); await expect(kart).toBeVisible(); await expect(kart).toContainText(`"${soru}" kartın ve ilerlemesi silinecek.`); expect(kayit().kartlar.length, 'onaysız silinmez').toBe(1); await soyle(app, 'vazgeç'); await expect(kart).toBeHidden(); expect(kayit().kartlar.length).toBe(1);
    await soyle(app, 'kendi kartımı sil'); await expect(kart).toBeVisible(); await soyle(app, 'onayla'); await expect(bildirim).toContainText('Kart silindi'); await expect.poll(() => [kayit().kartlar.length, Object.keys(kayit().silinenler || {}).filter((x) => x.startsWith('c:')).length], { message: 'kart silindi, izi yazıldı' }).toEqual([0, 1]);
    await soyle(app, 'kart ilerlemesini sıfırla'); await expect(bildirim).toContainText('Bu destede sıfırlanacak ilerleme yok'); await expect(kart).toBeHidden();
  });
});
