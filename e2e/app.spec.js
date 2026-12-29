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
    await ayar.locator('.erp-no').fill('124'); await ayar.locator('.erp-no').press('Tab'); await banka.locator('.erp-satir').getByText('ERP’ye Aktar').click(); const dosya = () => fs.readdirSync(masaustu).filter((x) => /Logo Tiger Banka.*\.xlsx$/.test(x)); await expect.poll(() => dosya().length).toBe(1);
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

test('Teklif: iki teklif ay ay bordroyla karşılaştırılır, pazarlık planı kopyalanır, Excel diske yazılır; model provası Ayarlar’dan açılmadıkça görünmez', async ({ uyg: { app, pencere, db } }) => {
  const ExcelJS = require('exceljs'); const k = pencere.locator('#bolum_teklif'); const bildirim = pencere.locator('#toastBar'); const kayit = () => JSON.parse(fs.readFileSync(db, 'utf8')); const masaustu = await app.evaluate(({ app: a }) => a.getPath('desktop'));
  await soyle(app, 'teklif karşılaştırmayı aç'); await expect(k).toBeVisible(); await expect(k).toContainText('Henüz teklif yok'); await expect(pencere.locator('#provaNextBtn')).toBeHidden(); // alt sekmede yalnız kendi bölümü

  await test.step('İki teklif: brüt ve net anlaşma', async () => {
    await dugme(k, 'Yeni Teklif').click(); await alanDoldur(k, 'Şirket / teklif adı', 'Kaya Tekstil'); await alanDoldur(k, 'Aylık maaş', '120.000'); await dugme(k, 'Teklifi Kaydet').click(); await expect(bildirim).toContainText('Teklif kaydedildi');
    await dugme(k, 'Yeni Teklif').click(); await alanDoldur(k, 'Şirket / teklif adı', 'Setur'); await k.locator('label', { hasText: 'Tutarlar' }).locator('select').selectOption('net'); await alanDoldur(k, 'Aylık maaş', '90.000'); await alanDoldur(k, 'Aylık yan haklar', '6.000'); await dugme(k, 'Teklifi Kaydet').click();
    await expect.poll(() => (kayit().teklifler || []).map((x) => [x.ad, x.tur, x.maas, x.yanAylik]), { message: 'teklifler diskte' }).toEqual([['Kaya Tekstil', 'brut', 120000, 0], ['Setur', 'net', 90000, 6000]]);
    const satirlar = k.locator('.st-tablo').first().locator('tbody tr'); await expect(satirlar).toHaveCount(2); await expect(satirlar.first()).toContainText('Setur (net)'); await expect(satirlar.first()).toContainText('1.152.000,00'); // 12 × 90.000 + 12 × 6.000
    await expect(satirlar.nth(1)).toContainText('980.980,03'); await expect(satirlar.nth(1)).toContainText('-171.019,97'); await expect(k.locator('.st-ozet').first()).toContainText('Setur'); await expect(k.locator('svg').first()).toBeVisible(); // aylara göre net grafiği
  });
  await test.step('Excel: özet ve her teklifin 12 aylık bordrosu', async () => {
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
  await test.step('Yayımlanmamış yıl kilitlidir; ayar varsayılan kapalıdır, açılınca prova düğmesi gelir', async () => {
    await k.locator('label', { hasText: 'Yıl' }).locator('select').selectOption('2027'); await expect(k).toContainText('Hesaplanamayan teklif'); await expect(k).toContainText('2027 ücret gelir vergisi tarifesi'); await k.locator('label', { hasText: 'Yıl' }).locator('select').selectOption('2026'); await expect(k).not.toContainText('Hesaplanamayan teklif');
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

test('Mükellef panosu ve nakit akışı: durum ilerler ve diske yazılır; nakit açığı ve takvimden gelen vergi görünür; iki Excel diske iner', async ({ uyg: { app, pencere, db } }) => {
  const ExcelJS = require('exceljs'); const m = pencere.locator('#bolum_mukellef'); const n = pencere.locator('#bolum_nakit'); const bildirim = pencere.locator('#toastBar'); const kayit = () => JSON.parse(fs.readFileSync(db, 'utf8')); const masaustu = await app.evaluate(({ app: a }) => a.getPath('desktop'));
  await test.step('Mükellef: eklenir, geçmiş 60 günün yükümlülükleri gecikmiş görünür, durum düğmesi ilerletir', async () => {
    await pencere.locator('#mevzuatBtn').click(); await pencere.locator('#alt_mukellef').click(); await expect(m).toContainText('Henüz mükellef yok'); await expect(pencere.locator('#mevzuatKritikBtn')).toBeHidden();
    await dugme(m, 'Yeni Mükellef').click(); await alanDoldur(m, 'Ad / unvan', 'Kaya Tekstil A.Ş.'); await m.locator('label', { hasText: 'Takip başlangıcı' }).locator('input').fill(gunIso(-60)); await dugme(m, 'Mükellefi Kaydet').click(); await expect(bildirim).toContainText('Mükellef kaydedildi');
    await expect.poll(() => (kayit().mukellefler || []).map((x) => [x.ad, x.tur, x.bas])).toEqual([['Kaya Tekstil A.Ş.', 'kurum', gunIso(-60)]]); await expect(m.locator('.tk-kalem').first()).toContainText('gecikmiş'); await expect(m.locator('.st-ozet')).toContainText('Gecikmiş');
    const durum = m.locator('button.ms-durum').first(); await expect(durum).toHaveText('Bekliyor'); await durum.click(); await expect(m.locator('button.ms-durum').first()).toHaveText('Hazır'); await m.locator('button.ms-durum').first().click();
    await expect.poll(() => Object.values(kayit().mukellefDurum || {}).map((x) => x.d), { message: 'durum diskte' }).toEqual(['verildi']);
    await dugme(m, 'Mükellef Panosu (.xlsx)').click(); await expect.poll(() => fs.readdirSync(masaustu).filter((x) => /Mükellef Panosu.*\.xlsx$/.test(x)).length).toBe(1);
    const w = new ExcelJS.Workbook(); await w.xlsx.readFile(path.join(masaustu, fs.readdirSync(masaustu).find((x) => /Mükellef Panosu/.test(x)))); expect(w.worksheets.map((s) => s.name)).toEqual(['Yükümlülükler', 'Özet']); expect(w.worksheets[0].getRow(2).getCell(1).value).toBe('Kaya Tekstil A.Ş.');
  });
  await test.step('Nakit: sesle açılır; maaş kalemi açık verir; mükellefe bağlı planda vergi takvimin son gününe düşer', async () => {
    await soyle(app, 'nakit akışını göster'); await expect(n).toBeVisible(); await expect(n).toContainText('Henüz nakit kalemi yok'); await alanDoldur(n, 'Açılış bakiyesi', '100.000'); await expect.poll(() => ((kayit().nakitPlan || {}).genel || {}).acilis).toBe(100000);
    await dugme(n, 'Yeni Nakit Kalemi').click(); await alanDoldur(n, 'Kalem', 'Maaşlar'); await alanDoldur(n, 'Tutar', '500.000'); await n.locator('label', { hasText: 'Tarih' }).locator('input').fill(gunIso(1)); await n.locator('label', { hasText: 'Tekrar' }).locator('select').selectOption('ay'); await dugme(n, 'Kalemi Kaydet').click();
    await expect(bildirim).toContainText('Nakit kalemi kaydedildi'); await expect(n.locator('.fis-hata')).toContainText('Nakit açığı:'); await expect(n.locator('.fis-hata')).toContainText('400.000,00 TL açık'); await expect(n.locator('.st-tablo').first().locator('tbody tr')).toHaveCount(13); await expect(n.locator('svg').first()).toBeVisible();
    await expect.poll(() => kayit().nakitPlan.genel.kalemler.map((x) => [x.ad, x.yon, x.tutar, x.tekrar, x.tarih])).toEqual([['Maaşlar', 'cikis', 500000, 'ay', gunIso(1)]]);
    await n.locator('label', { hasText: 'Plan' }).locator('select').selectOption({ label: 'Kaya Tekstil A.Ş.' }); await alanDoldur(n, 'KDV-1', '70.000'); await expect(n).toContainText(/KDV-1 · \S+ \d{4} \(vergi\)/); expect([await odakEtiketi(pencere)(), await n.locator('details').evaluate((d) => d.open)], 'tahmin yazarken bölüm kapanmaz, odak sıradaki kutuya geçer').toEqual(['KDV-2 (aylık) (TL)', true]); await expect(n.locator('.st-ozet').first()).toContainText('Toplam vergi');
    await expect.poll(() => { const plan = Object.entries(kayit().nakitPlan).find(([a]) => a !== 'genel'); return plan ? plan[1].vergi : null; }, { message: 'mükellefin planı diskte, genel plandan ayrı' }).toEqual({ kdv1: 70000 }); expect(kayit().nakitPlan.genel.vergi).toEqual({});
    await dugme(n, 'Nakit Planı (.xlsx)').click(); await expect.poll(() => fs.readdirSync(masaustu).filter((x) => /Nakit Akışı Kaya Tekstil.*\.xlsx$/.test(x)).length).toBe(1);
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
