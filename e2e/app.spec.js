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
  const serit = await kutu(); const alt = serit.y + serit.height;
  await pencere.mouse.move(2, 2); // fare cevap alanının dışında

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
    const alan = await pencere.locator('#answerBox').boundingBox(); orta = { x: Math.round(alan.x + alan.width / 2), y: Math.round(alan.y + alan.height / 2) };
    await pencere.mouse.move(orta.x, orta.y);
    await expect.poll(async () => (await olcu()).konum, { timeout: 20000, message: 'akış kendiliğinden başlar' }).toBeGreaterThan(2);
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

  const duruyor = async (ms = 700) => { const a = (await olcu()).konum; await bekle(ms); return Math.abs((await olcu()).konum - a) < 0.01; };
  const akiyor = (mesaj) => expect.poll(async () => { const a = (await olcu()).konum; await bekle(400); return (await olcu()).konum - a; }, { timeout: 15000, message: mesaj }).toBeGreaterThan(0.2);

  await test.step('Fare üstüne gelince ve tekerlekte anında durur; ayrılınca sürer', async () => {
    await akiyor('hareketsiz imleç akışı tutmaz');
    await pencere.mouse.move(orta.x + 60, orta.y + 10, { steps: 8 }); // kullanıcı imleci şeridin üstünde oynattı
    expect(await duruyor(), 'fare üstünde oynayınca durur').toBe(true);
    const tekerOnce = (await olcu()).ust;
    await pencere.mouse.wheel(0, -30); await bekle(600); // tekerleğin kendi kaydırması bitsin
    expect((await olcu()).ust, 'tekerlek kullanıcının istediği yöne kaydırır').toBeLessThan(tekerOnce);
    expect(await duruyor(), 'tekerlekten sonra kullanıcının yerinde bekler').toBe(true);
    await pencere.mouse.move(2, 2);
    await akiyor('fare ayrılınca (tekerlek beklemesi bitince) sürer');
  });

  await test.step('Duraklat / hız düğmesi ve Boşluk tuşu; mikrofon ve normal görünüm düğmeleri yerinde', async () => {
    const dugme = pencere.locator('#gozAkisBtn');
    await dugme.click(); await pencere.mouse.move(2, 2);
    await expect(pencere.locator('html')).toHaveClass(/\bgoz-durdu\b/); await expect(dugme).toHaveAttribute('aria-pressed', 'true');
    expect(await duruyor(1200), 'düğmeyle duraklatılınca fare ayrılsa da durur').toBe(true);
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
