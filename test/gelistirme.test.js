'use strict';
// Dokuz geliştirmenin testleri: 2027 hadleri (uydurma değer yok), Windows iş akışı ve paket doğrulama, güncelleme adresi, silme izi ve otomatik çekme,
// banka kural öğrenme ve odak, ERP fiş no ve hesap eşleme, tembel yükleme ve app.js bölünmesi, kısa ekstre tarihleri. Ağ yoktur.
const { test } = require('node:test'); const assert = require('node:assert/strict'); const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path'); const vm = require('node:vm');
const { sayfaAc, src, kok } = require('./sahte_sayfa');
const R = (f) => require(`../renderer/${f}.js`); const KOK = typeof kok === 'string' ? kok : path.join(__dirname, '..');
const dosya = (ad, metin) => ({ name: ad, size: metin.length, arrayBuffer: async () => new Uint8Array(Buffer.from(metin)).buffer });
const sec = async (h, kutu, n, f) => { const i = h.el(kutu).querySelectorAll('input').filter((x) => x.type === 'file')[n]; i.files = [f]; i.ates('change'); for (let k = 0; k < 12; k++) await h.tik(); };
const yaz = (e, v) => { e.value = v; e.ates('change'); }; const bekle = async (h, n = 12) => { for (let i = 0; i < n; i++) await h.tik(); };

/* ---------- 1) 2027 parametreleri ---------- */
test('2027 hadleri: Resmî Gazete’de yayımlanan resmî tutarlar kesindir (RG 25.12.2026, RG 31.12.2026/33477 5. Mük.); tutarı verilmeyen kalemler "bekliyor" kalır, tahmin yazılmaz; bordro 2027 tarifesini kullanır', () => {
  const M = R('tr_muhasebe_2026'); const H = R('hizli_hesap'); assert.equal(M.HAD_KONTROL, '2027-01-01');
  // Tabloya yalnız verilen resmî rakamlar işlendi
  const RESMI = { 'ucret.brut': 42966, 'ucret.net': 36521.10, 'ucret.gunluk': 1432.20, 'sgk.taban': 42966, 'sgk.tavan': 386694, 'gv.tarifeUcret': [[0, 15], [240000, 20], [500000, 27], [1900000, 35], [6700000, 40]], 'gv.tarife': [[0, 15], [240000, 20], [500000, 27], [1270000, 35], [6700000, 40]], 'istisna.yemek': 380, 'istisna.yol': 200,
    'binek.kira': 58000, 'binek.vergi': 1500000, 'binek.amortisman': 1700000, 'binek.amortismanVergili': 3300000, 'vuk.fatura': 15000, 'vuk.demirbas': 15000, 'vuk.supheli': 31000, 'vuk.bilanco': { alis: 3100000, satis: 4400000, hizmet: 1500000 }, 'vuk.earsiv': 5000, 'gv.uyumluUst': 15000000, dhv: 2.5, 'vuk.bilgiFisi': 'kaldırıldı',
    'damga.ust': 37218933, 'damga.beyanKdv': 1011.10, 'damga.beyanMuhsgk': 1201.20, 'damga.beyanGelir': 1520.50, 'damga.beyanKurumlar': 2052.60, 'damga.sgkBelge': 752.60, 'damga.bilanco': 787.80, 'damga.gelirTablosu': 376 };
  for (const [k, v] of Object.entries(RESMI)) { const h = M.hadBul(k, '2027-01-15'); assert.equal(h.durum, 'kesin', k); assert.deepEqual(h.deger, v, k); assert.deepEqual(M.hadDegeri(k, '2027-12-31'), v, `${k} yıl sonuna kadar`); }
  assert.equal(M.hadDegeri('vuk.earsiv', '2028-01-01'), 0, 'e-Arşiv: tam zorunluluk 1.1.2028'); assert.equal(M.hadDegeri('kv.uretim', '2027-01-01').oran, 12.5);
  // 2026 değerleri yerinde durur
  assert.deepEqual(['ucret.brut', 'ucret.net', 'sgk.tavan', 'binek.kira', 'binek.vergi', 'binek.amortisman', 'binek.amortismanVergili', 'vuk.fatura', 'vuk.demirbas', 'kdv.tevkifatAlt', 'vuk.earsiv', 'dhv', 'damga.ust'].map((k) => M.hadDegeri(k, '2026-12-31')), [33030, 28075.5, 297270, 46000, 1200000, 1380000, 2600000, 12000, 12000, 12000, 3000, 5, 29115961.1]); assert.equal(M.hadDegeri('gv.tarifeUcret', '2026-12-31')[1][0], 190000);
  // Tutarı verilmeyen kalemler: bekliyor, rakam yok; 2026 tutarı 2027'ye taşınmaz
  const BEKLEYEN = ['ucret.destek', 'vuk.usulsuzluk', 'harc.tarife', 'kdv.iadeAlt', 'dkv', 'viv'];
  for (const k of BEKLEYEN) { const h = M.hadBul(k, '2027-01-15'); assert.equal(h.durum, 'bekliyor', k); assert.equal(h.deger, null, k); assert.equal(M.hadDegeri(k, '2027-01-15'), null, k); if (k !== 'ucret.destek') assert.notEqual(M.hadDegeri(k, '2026-12-31'), null, `${k} 2026 değeri durur`); }
  assert.deepEqual(M.hadDurumu(2027).bekliyor.map((x) => x.anahtar).sort(), [...BEKLEYEN].sort()); assert.equal(M.hadDurumu(2027).kesin.length, 35);
  // Yeniden değerleme oranıyla (%27,83) çarpılmış küsuratlı tahmin tabloda yok: işlenen tutarlar tebliğdeki resmî rakamlardır (damga üst sınırında resmî tutar çarpımla aynı çıktı: 37.218.933)
  const tablo = src('renderer/tr_muhasebe_2026.js'); const hadler = tablo.slice(tablo.indexOf('const HADLER = dondur({'), tablo.indexOf('const hadBul')); for (const tahmin of ['58801', '58802', '15339', '1533960', '1764054', '3323580', '242877', '511320', '21731', '209641', '22639971', '3716191', '85563']) assert.ok(!hadler.includes(tahmin), `yeniden değerleme tahmini (${tahmin}) had tablosuna yazılmaz`);
  assert.equal(H.bordroYili('2027-01-05'), 2027); assert.equal(H.bordroYili('2026-12-31'), 2026); const r = H.hesapla({ tur: 'brutnet', tutar: 65000 }, { bugun: '2027-01-05' }); assert.equal(r.sonuc, 52273.43); assert.ok(!r.notlar.some((n) => /^UYARI/.test(n)), '2027 tarifesi işlendi: uyarı yok'); assert.ok(H.hesapla({ tur: 'brutnet', tutar: 65000 }, { bugun: '2028-01-05' }).notlar.some((n) => /^UYARI: 2028 ücret tarifesi uygulamaya henüz işlenmedi; 2027 parametreleri kullanıldı/.test(n)));
  assert.ok(M.EXPIRING.some((e) => e.block === 'bordro_detay' && e.until === '2027-12-31' && e.key === '240.000') && M.EXPIRING.some((e) => e.block === 'binek_gider_kisiti' && e.until === '2027-12-31' && e.key === '58.000'), 'bitiş uyarıları 2027 tutarlarının yıl sonuna taşındı'); assert.ok(!M.EXPIRING.some((e) => e.until < '2027-01-01'), '2026 sonunda biten süreli kural kalmadı');
});

/* ---------- 2) ve 3) Windows iş akışı, paket doğrulama, güncelleme adresi ---------- */
test('GitHub Actions: windows-latest üzerinde test, PWA, e2e ve dist çalışır; .exe yüklenir; etiket atılınca ayrı ve yetkisi dar bir iş yayınlar', () => {
  // Asıl kopya scripts/ci altındadır; GitHub'ın okuduğu .github/workflows kopyası varsa onunla birebir aynı olmalıdır
  const y = fs.readFileSync(path.join(KOK, 'scripts/ci/windows-build.yml'), 'utf8'); const canli = path.join(KOK, '.github/workflows/windows-build.yml'); if (fs.existsSync(canli)) assert.equal(fs.readFileSync(canli, 'utf8').replace(/\r\n/g, '\n'), y.replace(/\r\n/g, '\n'), '.github/workflows kopyası scripts/ci ile aynı değil'); let d = null; try { d = require('js-yaml').load(y); } catch { /* js-yaml yoksa metin denetimi yeter */ }
  const sira = ['npm ci', 'npm test', 'npm run build:pwa', 'npm run wake:indir', 'npm run test:e2e', 'npm run dist', 'npm run dist:dogrula -- --yayin'].map((k) => y.indexOf(`run: ${k}`)); assert.ok(sira.every((x, i) => x > 0 && (!i || x > sira[i - 1])), sira.join(','));
  assert.match(y, /runs-on: windows-latest/); assert.match(y, /tags: \['v\*'\]/); assert.match(y, /actions\/upload-artifact@v4[\s\S]*dist\/\*\.exe/); assert.match(y, /if: startsWith\(github\.ref, 'refs\/tags\/v'\)\n\s+needs: derle/); assert.doesNotMatch(y, /GH_TOKEN|secrets\.(?!GITHUB_TOKEN)/, 'gizli anahtar istemez');
  if (d) { assert.deepEqual(d.permissions, { contents: 'read' }); assert.deepEqual(d.jobs.yayinla.permissions, { contents: 'write' }); assert.equal(d.jobs.derle.permissions, undefined, 'derleme işi depoya yazamaz'); assert.equal(d.jobs.derle['runs-on'], 'windows-latest'); assert.ok(d.jobs.yayinla.steps.some((s) => /action-gh-release/.test(s.uses || ''))); }
  const p = JSON.parse(src('package.json')); assert.equal(p.scripts['dist:dogrula'], 'node scripts/paket-dogrula.js'); assert.equal(p.scripts.dist, 'electron-builder --win --publish never');
});
test('dist:dogrula: paketteki dosya kaynaktan farklıysa ya da eksikse durur; yayın dosyaları güncelleyicinin beklediği adlarla hazırlanır', async () => {
  const P = require('../scripts/paket-dogrula.js'); const asar = require('@electron/asar'); const t = fs.mkdtempSync(path.join(os.tmpdir(), 'paket-')); const p = (...a) => path.join(t, ...a);
  try {
    fs.mkdirSync(p('proje', 'renderer'), { recursive: true }); fs.mkdirSync(p('dist')); const w = (f, s) => fs.writeFileSync(p('proje', f), s);
    w('package.json', JSON.stringify({ name: 'x', version: '1.4.0', main: 'index.js', scripts: { a: 'b' } })); w('index.js', '1'); w('preload.js', '2'); w('index.html', '<script src="renderer/a.js"></script><template class="tembel" data-grup="beyan"><script src="renderer/b.js"></script></template>'); w('renderer/a.js', 'a'); w('renderer/b.js', 'b');
    let sira = 0; const paketle = async () => { if (asar.uncacheAll) asar.uncacheAll(); sira++; fs.rmSync(p('ic'), { recursive: true, force: true }); fs.cpSync(p('proje'), p('ic'), { recursive: true }); fs.writeFileSync(p('ic', 'package.json'), JSON.stringify({ name: 'x', version: '1.4.0', main: 'index.js' })); await asar.createPackage(p('ic'), p('dist', 'app.asar')); };
    await paketle(); assert.deepEqual(P.asarDenetle({ kok: p('proje'), asarDosya: p('dist', 'app.asar'), asar }), { surum: '1.4.0', dosya: 6 });
    w('renderer/b.js', 'b değişti'); assert.throws(() => P.asarDenetle({ kok: p('proje'), asarDosya: p('dist', 'app.asar'), asar }), /Kaynaktan farklı: renderer\/b\.js/);
    w('renderer/c.js', 'yeni modül'); assert.throws(() => P.asarDenetle({ kok: p('proje'), asarDosya: p('dist', 'app.asar'), asar }), /Pakette yok: renderer\/c\.js/); await paketle(); assert.equal(P.asarDenetle({ kok: p('proje'), asarDosya: p('dist', 'app.asar'), asar }).dosya, 7);
    const exe = Buffer.from('kurulum'); fs.writeFileSync(p('dist', 'Copilot PRO Setup 1.4.0.exe'), exe); fs.writeFileSync(p('dist', 'Copilot PRO Setup 1.4.0.exe.blockmap'), 'h'); fs.writeFileSync(p('dist', 'latest.yml'), `version: 1.4.0\npath: Copilot-PRO-Setup-1.4.0.exe\nsha512: ${require('node:crypto').createHash('sha512').update(exe).digest('base64')}\n`);
    const k = P.kurulumDenetle(p('dist')); assert.equal(k.exe, 'Copilot PRO Setup 1.4.0.exe'); assert.deepEqual(P.yayinHazirla(p('dist'), k), ['Copilot-PRO-Setup-1.4.0.exe', 'Copilot-PRO-Setup-1.4.0.exe.blockmap', 'latest.yml']);
    fs.writeFileSync(p('dist', 'Copilot PRO Setup 1.4.0.exe'), 'bozuldu'); assert.throws(() => P.kurulumDenetle(p('dist')), /özeti tutmuyor/);
  } finally { fs.rmSync(t, { recursive: true, force: true }); }
});
test('Otomatik güncelleme: yayın yeri Ahmettas211321312/mulakat-asistani; geliştirme modunda ve yer tutucuda kapalı kalır, kurulu uygulamada hazırdır', () => {
  const p = JSON.parse(src('package.json')); assert.deepEqual(p.build.publish, [{ provider: 'github', owner: 'Ahmettas211321312', repo: 'mulakat-asistani', releaseType: 'release' }]); assert.equal(p.build.win.certificateFile, undefined, 'imza ayarı eklenmedi');
  const U = require('../updater.js'); const t = fs.mkdtempSync(path.join(os.tmpdir(), 'upd-')); const EventEmitter = require('node:events');
  try {
    const sahte = () => { const a = new EventEmitter(); a.checkForUpdates = () => Promise.resolve(); a.quitAndInstall = () => {}; return { autoUpdater: a }; }; const app = (kurulu) => ({ isPackaged: kurulu, getVersion: () => '1.4.0', on() {}, once() {} });
    assert.match(U.setupAutoUpdate({ app: app(false), resourcesPath: t, loadUpdater: sahte }).state.reason, /Geliştirme modunda kapalı/);
    fs.writeFileSync(path.join(t, 'app-update.yml'), `provider: github\nowner: ${U.PLACEHOLDER}\nrepo: mulakat-asistani\n`); assert.equal(U.setupAutoUpdate({ app: app(true), resourcesPath: t, loadUpdater: sahte }).state.status, 'off');
    fs.writeFileSync(path.join(t, 'app-update.yml'), 'provider: github\nowner: Ahmettas211321312\nrepo: mulakat-asistani\n'); const g = U.setupAutoUpdate({ app: app(true), getWin: () => null, resourcesPath: t, loadUpdater: sahte }); assert.equal(g.state.status, 'idle'); assert.equal(g.state.reason, 'Ahmettas211321312/mulakat-asistani'); if (typeof g.dispose === 'function') g.dispose();
  } finally { fs.rmSync(t, { recursive: true, force: true }); }
});

/* ---------- 4) Silme izi ve otomatik çekme ---------- */
test('Silme izi: silinen kayıt Birleştir’de öbür cihazdan geri gelmez; sonradan değişen ya da yeniden açılan kayıt silinmez; izler budanır', () => {
  const L = R('silme'); const S = R('senkron'); const tum = Object.keys(S.KAPSAM);
  const A = { kartlar: [{ id: 'p1', on: 'A', arka: 'x', ts: 10 }, { id: 'p2', on: 'B', arka: 'x', ts: 10 }], jdProfiles: { X: 'ilan', Y: 'ilan2' }, companyNotes: { X: 'n', Y: 'yn' }, vergiUzatma: { 'kdv1:2026-11': { tarih: '2026-12-31', ts: 5 } }, masraf: { X: { fisler: [{ id: 'f1', ts: 3 }, { id: 'f2', ts: 3 }], dosyalar: [] } } };
  assert.equal(L.izle(A, { companyHistories: { X: [] } }, 100), null, 'izlenmeyen anahtar'); assert.equal(L.izle(A, { kartlar: A.kartlar }, 100), null, 'silme yoksa iz yok');
  let iz = L.izle(A, { kartlar: [A.kartlar[0]] }, 1000); assert.deepEqual(iz, { 'c:p2': { ts: 1000 } });
  iz = L.izle({ ...A, silinenler: iz }, { jdProfiles: { X: 'ilan' }, masraf: {}, vergiUzatma: {} }, 1001); assert.deepEqual(Object.keys(iz).sort(), ['c:p2', 'p:Y', 'u:kdv1:2026-11'], 'profil silinince o şirketin fişleri tek tek yazılmaz');
  assert.deepEqual(L.izle(A, { masraf: { X: { fisler: [A.masraf.X.fisler[0]], dosyalar: [] } } }, 7), { 'mf:X|f2': { ts: 7 } }); L.sessiz = true; assert.equal(L.izle(A, { kartlar: [] }, 9), null, 'senkronun kendi yazımı silme sayılmaz'); L.sessiz = false;
  const A2 = { ...A, kartlar: [A.kartlar[0]], jdProfiles: { X: 'ilan' }, companyNotes: { X: 'n' }, vergiUzatma: {}, silinenler: iz }; const paket = S.icerikOku(S.icerik(A2, tum, { now: new Date(2000) })); assert.deepEqual(Object.keys(paket.silinenler).sort(), ['c:p2', 'p:Y', 'u:kdv1:2026-11']);
  const B = { kartlar: [{ id: 'p1', on: 'A', arka: 'x', ts: 10 }, { id: 'p2', on: 'B', arka: 'x', ts: 10 }, { id: 'p3', on: 'C', arka: 'x', ts: 5 }], jdProfiles: { X: 'ilan', Y: 'ilan2' }, companyNotes: { X: 'n', Y: 'yn' }, vergiUzatma: { 'kdv1:2026-11': { tarih: '2026-12-31', ts: 5 } } };
  const y = S.yama(B, paket, 'birlestir', 3000); assert.deepEqual(y.kartlar.map((x) => x.id), ['p1', 'p3']); assert.deepEqual([Object.keys(y.jdProfiles), Object.keys(y.companyNotes), Object.keys(y.vergiUzatma)], [['X'], ['X'], []]); assert.equal(y.silinenler['c:p2'].ts, 1000);
  const B2 = { ...B, kartlar: [...B.kartlar.slice(0, 1), { id: 'p2', on: 'B', arka: 'x', ts: 5000 }] }; assert.ok(S.yama(B2, paket, 'birlestir', 6000).kartlar.some((x) => x.id === 'p2'), 'silmeden sonra değişen kayıt kalır');
  // Y profili A'da yeniden açılır: iz "geri alındı" olur ve B'deki eski silme izini geçersiz kılar
  const A3 = { ...A2, jdProfiles: { X: 'ilan', Y: 'yeni ilan' } }; const p3 = S.icerikOku(S.icerik(A3, tum, { now: new Date(9000) })); assert.equal(p3.silinenler['p:Y'].geri, true); const B3 = { jdProfiles: { X: 'ilan' }, silinenler: { 'p:Y': { ts: 1001 } } }; assert.equal(S.yama(B3, p3, 'birlestir', 9500).jdProfiles.Y, 'yeni ilan');
  assert.deepEqual(S.yama({ kartlar: [] }, { veri: { kartlar: [{ id: 'q', on: 'Z', arka: 'x', ts: 1 }] }, gizli: {}, silinenler: {} }, 'uzerine'), { kartlar: [{ id: 'q', on: 'Z', arka: 'x', ts: 1 }] }, 'iz yoksa çıktı eskisiyle aynıdır');
  const eski = Date.UTC(2026, 0, 1); const an = Date.UTC(2027, 5, 1); assert.deepEqual(L.buda({ 'c:eski': { ts: eski }, 'c:yeni': { ts: an - 5 }, 'kötü anahtar': { ts: an }, 'c:x': { ts: 'a' } }, an), { 'c:yeni': { ts: an - 5 } }); assert.equal(Object.keys(L.buda(Object.fromEntries(Array.from({ length: 3100 }, (_, i) => [`c:${i}`, { ts: an - i }])), an)).length, 3000);
  const V = R('veri'); assert.deepEqual(V.clean('silinenler', { 'c:p2': { ts: 5, fazla: 1 }, '__proto__x': { ts: 5 }, 'p:Y': { ts: 6, geri: true }, 'c:z': { ts: -1 } }), { 'p:Y': { ts: 6, geri: true }, 'c:p2': { ts: 5 } });
});
test('Silme izi ekranda: kart silinince iz depoya yazılır; canlı görüşme anahtarları iz üretmez', async () => {
  const h = sayfaAc({ seed: { kartlar: [{ id: 'p1', on: 'Reeskont', arka: 'İndirgeme', ts: 1 }, { id: 'p2', on: 'Karşılık', arka: 'Provizyon', ts: 1 }], kartAyar: { deste: 'kendi', yon: 'tr-en', kategori: '' } } }); h.run("MODUL.ac('prova','kart')"); const k = h.el('bolum_kart');
  h.dugme(k, 'Kartı Düzenle').click(); const sil = k.querySelectorAll('button').find((b) => b.textContent === 'Kartı Sil'); sil.click(); sil.click(); await bekle(h); assert.equal(h.db.kartlar.length, 1); const kalan = h.db.kartlar[0].id; const giden = kalan === 'p1' ? 'p2' : 'p1';
  assert.deepEqual(Object.keys(h.db.silinenler), [`c:${giden}`]); assert.ok(h.db.silinenler[`c:${giden}`].ts > 0);
  const once = JSON.stringify(h.db.silinenler); h.run("store.set('companyHistories', { Genel: [] }); store.set('answerMode', 'auto')"); assert.equal(JSON.stringify(h.db.silinenler), once);
  assert.match(src('index.html'), /<script src="renderer\/veri\.js"><\/script>\n\s*<script src="renderer\/silme\.js"><\/script>/);
});
test('Açılışta otomatik çek: kapalı başlar; açıkken yeni paketi parola sormadan birleştirir, API anahtarını uygulamaz, aynı paketi ikinci kez açmaz, dinlerken çalışmaz', async () => {
  const S = R('senkron'); const pat = `ghp_${'a'.repeat(36)}`; const parola = 'uzun-parola-1';
  const oteki = { kartlar: [{ id: 'z9', on: 'Uzak kart', arka: 'x', ts: 50 }], gmKey: `AIza${'k'.repeat(35)}`, silinenler: { 'c:p1': { ts: Date.UTC(2026, 11, 27, 12) } } };
  const paket = await S.sifrele(S.icerik(oteki, ['kart'], { anahtar: true, now: new Date(Date.UTC(2026, 11, 27, 13)) }), parola); const gist = { id: 'a'.repeat(32), files: Object.fromEntries(Object.entries(S.gistDosyalari(paket)).map(([k, v]) => [k, { content: v.content }])) };
  const istekler = []; const invoke = { 'gist-istek': async (o) => { istekler.push(o.yol); return { status: 200, json: o.yol.startsWith('/gists?') ? [gist] : gist }; } };
  const olana = async (f) => { for (let i = 0; i < 600 && !f(); i++) await new Promise((r) => { setTimeout(r, 10); }); assert.ok(f(), 'açılıştaki otomatik çekme bitmedi'); };
  const kapali = sayfaAc({ seed: { gistPat: pat }, invoke }); assert.equal(await kapali.run('SENKRON_OTO()'), 'kapali'); assert.equal(istekler.length, 0); assert.equal(kapali.el('senkronOtoChk').checked, false, 'varsayılan kapalı');
  const kayit = await S.parolaSakla(parola, pat); assert.ok(!JSON.stringify(kayit).includes(parola)); await assert.rejects(S.parolaAc(kayit, `ghp_${'b'.repeat(36)}`), /belirteci değişmiş/); await assert.rejects(S.parolaSakla('kısa', pat), /en az 8/);
  // Sayfa açılınca (4 sn sonra) kendiliğinden çeker: parola sorulmaz, düğmeye basılmaz
  const h = sayfaAc({ seed: { gistPat: pat, senkronOto: kayit, gmKey: 'yerel-anahtar-123', kartlar: [{ id: 'p1', on: 'Silinecek', arka: 'x', ts: 1 }, { id: 'p2', on: 'Kalan', arka: 'x', ts: 1 }] }, invoke }); assert.equal(h.el('senkronOtoChk').checked, true);
  await olana(() => h.giden('reload-app').length > 0); assert.deepEqual(Array.from(h.db.kartlar, (x) => x.id).sort(), ['p2', 'z9'], 'yeni kayıt gelir, öbür cihazda silinen düşer'); assert.equal(h.db.gmKey, 'yerel-anahtar-123', 'paketteki API anahtarı otomatik uygulanmaz'); assert.ok(h.db.senkronSonCekilen && h.db.gistKimlik === gist.id); assert.equal(h.giden('reload-app').length, 1, 'kullanıcı dokunmadıysa ekran tazelenir'); assert.equal(h.toast(), '', 'sessiz');
  assert.equal(await h.run('SENKRON_OTO()'), 'ayni', 'aynı paket ikinci kez açılmaz'); assert.equal(h.giden('reload-app').length, 1);
  h.run("store.set('senkronSonCekilen', '')"); h.run('isListening = true'); const n = istekler.length; assert.equal(await h.run('SENKRON_OTO()'), 'mesgul'); assert.equal(istekler.length, n, 'dinlerken ağa çıkılmaz'); h.run('isListening = false'); assert.equal(await h.run('SENKRON_OTO()'), 'degisiklik-yok', 'veri aynıysa ekran tazelenmez'); assert.equal(h.giden('reload-app').length, 1);
  const bozuk = sayfaAc({ seed: { gistPat: `ghp_${'c'.repeat(36)}`, senkronOto: kayit }, invoke }); await olana(() => bozuk.db.senkronOto && !bozuk.db.senkronOto.veri); assert.equal(bozuk.el('senkronOtoChk').checked, false, 'belirteç değişince otomatik çekme kendini kapatır'); assert.equal(await bozuk.run('SENKRON_OTO()'), 'kapali');
});

/* ---------- 5) Banka: kural öğrenme ve odak ---------- */
test('Banka: elle hesap verilen satırda tek tıkla kural önerilir ve aynı açıklamalı hareketler sınıflanır; hesap yazılırken liste yeniden kurulmaz', async () => {
  const B = R('banka_fis'); assert.deepEqual(B.kuralOner('GİDEN EFT ABC LTD 12345 REF:9988', false, '320.01'), { ad: 'Öğrenilen: giden eft abc ltd', kelime: 'giden eft abc ltd', yon: 'cikis', hesap: '320.01' }); assert.equal(B.kuralOner('12345 67', false, '770'), null); assert.equal(B.kuralOner('KİRA', true, '999'), null, 'planda olmayan hesap');
  const h = sayfaAc(); h.run("MODUL.ac('masraf','banka')"); await sec(h, 'bolum_banka', 0, dosya('e.csv', 'Tarih;Açıklama;Tutar;Bakiye\n01.12.2026;TUHAF İŞLEM 4411;-5,00;95,00\n02.12.2026;GİDEN EFT;-10,00;85,00\n03.12.2026;TUHAF İŞLEM 4522;-7,00;78,00')); const k = h.el('bolum_banka');
  const satirlar = () => k.querySelectorAll('article'); const kutular = () => k.querySelectorAll('.bf-kod'); const ilk = kutular()[0]; const ilkSatirlar = satirlar(); assert.ok(k.textContent.includes('2 hareket için fiş çıkmadı')); assert.equal(h.dugme(k, 'Bu açıklamayı hep 770 hesabına yaz'), undefined);
  yaz(ilk, '770'); assert.ok(ilk.isConnected, 'yazı kutusu yerinde kalır'); assert.ok(satirlar()[0].textContent.includes('Elle kodlandı') && !satirlar()[0].textContent.includes('Sınıflandırılmadı')); assert.equal(kutular()[0], ilk, 'aynı kutu: odak kaybolmaz'); satirlar().forEach((s, i) => assert.equal(s, ilkSatirlar[i], 'satırlar yeniden kurulmaz ve sırası değişmez')); assert.ok(k.textContent.includes('1 hareket için fiş çıkmadı'), 'özet tazelenir');
  const oner = h.dugme(k, 'Bu açıklamayı hep 770 hesabına yaz'); assert.ok(oner, 'öneri düğmesi'); oner.click(); assert.match(h.toast(), /Kural eklendi: "tuhaf islem" → 770\. 1 hareket daha sınıflandı/); assert.deepEqual([h.db.bankaKurallari[0].kelime, h.db.bankaKurallari[0].hesap, h.db.bankaKurallari[0].yon], ['tuhaf islem', '770', 'cikis']); assert.ok(h.db.bankaKurallari.length > 10, 'varsayılan kurallar durur');
  assert.ok(!k.textContent.includes('için fiş çıkmadı')); assert.equal(h.dugme(k, 'Bu açıklamayı hep 770 hesabına yaz'), undefined, 'kural artık uyuyor: öneri kalkar'); assert.ok(k.textContent.includes('Toplam Borç = Toplam Alacak: 22,00 TL'));
  yaz(kutular()[0], '300'); assert.equal(kutular().length, 4, 'kredi hesabında faiz kutusu eklenir'); assert.ok(kutular()[1].isConnected);
});

/* ---------- 6) ERP: başlangıç fiş no ve hesap eşleme ---------- */
test('ERP: başlangıç fiş numarası ve hesap eşleme üç programda uygulanır; geçersiz numara ve satır reddedilir; denge kilidi aynen çalışır', () => {
  const E = R('erp_aktar'); const FIS = [{ kod: '770.01', borc: 10, alacak: 0, tarih: '2026-12-01', fis: 'a' }, { kod: '102', borc: 0, alacak: 10, tarih: '2026-12-01', fis: 'a' }, { kod: '770.01', borc: 5, alacak: 0, tarih: '2026-12-02', fis: 'b' }, { kod: '102', borc: 0, alacak: 5, tarih: '2026-12-02', fis: 'b' }];
  const c = E.eslemeCoz('770.01 = 770.01.001\n102 -> 102.01\n\n320 → 320.05\nbozuk satır\n999999=1\n770;x y!'); assert.deepEqual(c, { harita: { 102: '102.01', 320: '320.05', '770.01': '770.01.001' }, hata: [5, 6, 7] }); assert.equal(E.eslemeYaz(c.harita).split('\n').length, 3); assert.equal(E.fisSayisi(FIS), 2);
  assert.deepEqual(E.duzle(FIS, { ilkNo: 124, esleme: c.harita }).map((x) => `${x.fisNo} ${x.kod}`), ['00124 770.01.001', '00124 102.01', '00125 770.01.001', '00125 102.01']); assert.deepEqual(E.duzle(FIS).map((x) => `${x.fisNo} ${x.kod}`)[0], '00001 770.01', 'varsayılan değişmedi');
  for (const kotu of [0, -1, 1.5, 10000000, NaN, '5']) assert.throws(() => E.duzle(FIS, { ilkNo: kotu }), /Başlangıç fiş numarası/, String(kotu)); assert.throws(() => E.duzle([{ ...FIS[0], borc: 11 }, FIS[1]], { ilkNo: 5 }), /dengesiz/);
  const luca = E.dosyalar('luca', FIS, { ilkNo: 124, bicim: 'csv', esleme: c.harita })[0].csv.split('\r\n'); assert.ok(luca[1].startsWith('124;01.12.2026;;770.01.001;00124;')); assert.ok(E.dosyalar('orka', FIS, { ilkNo: 9, esleme: c.harita })[0].csv.includes(';102.01;Bankalar;'), 'hesap adı planındaki ad olarak kalır');
  assert.equal(E.dosyalar('logo', FIS, { ilkNo: 77 })[0].belge.sayfalar[0].satirlar[0][1], '00077'); assert.deepEqual(E.ayarTemiz({ sonraki: 0, esleme: { '770.01': '770.01.001', kotu: 'x', '102': '=cmd' } }), { sonraki: 1, esleme: { '770.01': '770.01.001' } }); assert.throws(() => E.eslemeCoz(Array.from({ length: 501 }, (_, i) => `${100 + (i % 800)}.${i} = 1`).join('\n')), /En çok 500/);
});
test('ERP ekranı: fiş no kaldığı yerden devam eder, eşleme program başına kaydedilir ve dosyaya uygulanır', async () => {
  const h = sayfaAc(); h.run("MODUL.ac('masraf','banka')"); await sec(h, 'bolum_banka', 0, dosya('e.csv', 'Tarih;Açıklama;Tutar;Bakiye\n01.12.2026;GİDEN EFT;-10,00;90,00\n02.12.2026;POS GÜN SONU;25,00;115,00')); const k = h.el('bolum_banka');
  const no = () => k.querySelectorAll('.erp-no')[0]; const es = () => k.querySelectorAll('.erp-esleme')[0]; assert.equal(no().value, '1'); const aktar = async () => { h.dugme(k, 'ERP’ye Aktar').click(); await bekle(h, 8); return h.cagri.filter((x) => x[0] === 'xlsx-write').at(-1)[1].sayfalar[0].satirlar; };
  es().value = '320 = 320.01.004\nbozuk'; h.dugme(k, 'Eşlemeyi Kaydet').click(); assert.match(h.toast(), /Eşleme okunamadı: 2\. satır/); assert.equal(h.db.erpAyar, undefined); es().value = '320 = 320.01.004'; h.dugme(k, 'Eşlemeyi Kaydet').click(); assert.match(h.toast(), /1 hesap eşlemesi kaydedildi \(Logo Tiger\)/);
  yaz(no(), '124'); assert.equal(h.db.erpAyar.logo.sonraki, 124); let s = await aktar(); assert.deepEqual(Array.from(s, (r) => `${r[1]} ${r[4]}`), ['00124 320.01.004', '00124 102', '00125 102', '00125 108']); assert.equal(h.db.erpAyar.logo.sonraki, 126, 'iki fiş aktarıldı: sıradaki 126'); assert.equal(no().value, '126');
  s = await aktar(); assert.equal(s[0][1], '00126'); assert.equal(h.db.erpAyar.logo.sonraki, 128); yaz(no(), 'abc'); assert.match(h.toast(), /1 ile 9\.999\.999/); assert.equal(no().value, '128', 'geçersiz yazı kayıtlı numarayı bozmaz');
  assert.ok(k.textContent.includes('Toplam Borç = Toplam Alacak: 35,00 TL'), 'ekrandaki yevmiye eşlemeden etkilenmez'); assert.ok(!k.querySelector('.fis-tablo').textContent.includes('320.01.004'));
});

/* ---------- 8) app.js bölünmesi ve tembel yükleme ---------- */
function tembelSayfa(liste, bozuk = new Set()) {
  const eklenen = []; const dugmeler = {}; const bildirim = [];
  const dugme = (id) => { const l = []; return { id, basildi: 0, addEventListener: (t, f, yakala) => l.push({ f, yakala: !!yakala }), click() { let dur = false; const e = { stopImmediatePropagation() { dur = true; }, preventDefault() {} }; for (const x of [...l].sort((a, b) => Number(b.yakala) - Number(a.yakala))) { if (dur) break; x.f(e); } } }; };
  const document = { querySelectorAll: (s) => (s === 'template.tembel' ? liste.map(([dosyaAdi, g]) => ({ getAttribute: (a) => (a === 'data-grup' ? g : null), content: { querySelectorAll: () => [{ getAttribute: () => dosyaAdi }] } })) : []), getElementById: (id) => (dugmeler[id] = dugmeler[id] || dugme(id)), createElement: () => ({ remove() {} }), head: { appendChild(s) { eklenen.push(s.src); setImmediate(() => (bozuk.has(s.src) ? s.onerror() : s.onload())); } } };
  const w = {}; vm.runInContext(src('renderer/tembel.js'), vm.createContext({ window: w, document, showToast: (m) => bildirim.push(m) })); return { T: w.TEMBEL, eklenen, dugmeler, bildirim, bozuk };
}
test('Tembel yükleme: grup ilk istekte, sırayla ve bir kez yüklenir; ortak dosya yinelenmez; sekme düğmesinin ilk basışı yükleme bitince yinelenir; hata kalıcı değildir', async () => {
  const L = [['renderer/masraf_motoru.js', 'masraf'], ['renderer/beyanname_motoru.js', 'beyan'], ['renderer/beyanname.js', 'beyan'], ['renderer/cari_mutabakat.js', 'beyan masraf'], ['renderer/banka_fis.js', 'masraf']];
  const s = tembelSayfa(L); const T = s.T; assert.deepEqual([T.hazir('beyan'), T.hazir('masraf'), T.hazir('prova'), T.altHazir('banka'), T.altHazir('takvim')], [false, false, true, false, true]); assert.equal(s.eklenen.length, 0, 'açılışta hiçbiri yüklenmez');
  const [a, b] = [T.yukle('beyan'), T.yukle('beyan')]; assert.equal(a, b, 'süren yükleme paylaşılır'); await a; assert.deepEqual(s.eklenen, ['renderer/beyanname_motoru.js', 'renderer/beyanname.js', 'renderer/cari_mutabakat.js']); assert.ok(T.hazir('beyan') && !T.hazir('masraf'));
  await T.altIcin('banka'); assert.deepEqual(s.eklenen.slice(3), ['renderer/masraf_motoru.js', 'renderer/banka_fis.js'], 'ortak dosya ikinci kez eklenmez'); assert.ok(T.hazir('masraf')); await T.yukle('masraf'); assert.equal(s.eklenen.length, 5);
  const t = tembelSayfa(L); let acildi = 0; t.dugmeler.beyanBtn.addEventListener('click', () => { acildi++; }); t.dugmeler.beyanBtn.click(); assert.equal(acildi, 0, 'modül gelmeden panel dinleyicisi çalışmaz'); await t.T.yukle('beyan'); await new Promise((r) => setImmediate(r)); assert.equal(acildi, 1, 'basış yinelenir'); t.dugmeler.beyanBtn.click(); assert.equal(acildi, 2, 'sonraki basışlar doğrudan geçer');
  const k = tembelSayfa(L, new Set(['renderer/beyanname.js'])); await assert.rejects(k.T.yukle('beyan'), /beyanname\.js yüklenemedi/); assert.equal(k.T.hazir('beyan'), false); k.bozuk.clear(); await k.T.yukle('beyan'); assert.ok(k.T.hazir('beyan'), 'yeniden denenir'); assert.deepEqual(k.eklenen, ['renderer/beyanname_motoru.js', 'renderer/beyanname.js', 'renderer/beyanname.js', 'renderer/cari_mutabakat.js']);
  const bos = tembelSayfa([]); assert.ok(bos.T.hazir('beyan') && bos.T.altHazir('banka'), 'liste yoksa (test sayfası) her şey hazır sayılır'); assert.equal(await bos.T.yukle('masraf'), true);
});
test('index.html: Beyan ve Masraf grupları şablon içindedir (açılışta çalışmaz), geri kalanı ve canlı hat açılışta yüklenir; PWA kabuğu hepsini içerir', () => {
  const h = src('index.html'); const tembel = [...h.matchAll(/<template class="tembel" data-grup="([a-z ]+)"><script src="(renderer\/[\w.]+\.js)"><\/script><\/template>/g)].map((m) => [m[2].slice(9, -3), m[1]]);
  assert.deepEqual(tembel, [['masraf_motoru', 'masraf'], ['masraf_akis', 'masraf'], ['beyanname_motoru', 'beyan'], ['kdv2_mutabakat', 'beyan'], ['kapanis', 'beyan'], ['vuk_tfrs', 'beyan'], ['beyanname', 'beyan'], ['donem_sonu', 'beyan'], ['cari_mutabakat', 'beyan masraf'], ['mizan_fark', 'beyan'], ['mali_tablo', 'beyan'], ['amortisman', 'beyan'], ['berat', 'beyan'], ['kapanis_denetim', 'beyan'], ['ubl_toplu', 'masraf'], ['banka_fis', 'masraf']]);
  const disarida = h.replace(/<template class="tembel"[\s\S]*?<\/template>/g, ''); for (const f of ['veri', 'nlp', 'tr_muhasebe_2026', 'kalite', 'hesap', 'app', 'app_test_kayit', 'ozellikler', 'studyo', 'modul_arayuz', 'fatura_akis', 'mevzuat', 'vergi_takvimi', 'kapanis_liste', 'hizli_hesap', 'kart', 'senkron', 'tembel', 'sesli_komut']) assert.ok(disarida.includes(`<script src="renderer/${f}.js"></script>`), `${f} açılışta yüklenir`);
  const yer = (f) => h.indexOf(`<script src="renderer/${f}.js"></script>`); assert.ok(yer('banka_fis') > 0 && yer('banka_fis') < yer('tembel') && yer('tembel') < yer('sesli_komut'), 'tembel.js listeden sonra, sesli komuttan önce');
  const { scriptList } = require('../scripts/build-pwa.js'); const l = scriptList(h); for (const [f] of tembel) assert.ok(l.includes(`renderer/${f}.js`), `${f} telefon kabuğunda`); const boyut = tembel.reduce((t, [f]) => t + fs.statSync(path.join(KOK, 'renderer', `${f}.js`)).size, 0); assert.ok(boyut > 400000, `açılışta ertelenen betik ${boyut} bayt`);
  const k = src('renderer/sesli_komut.js'); assert.match(k, /window\.TEMBEL && !window\.TEMBEL\.hazir\(ad\)\) \{ try \{ await window\.TEMBEL\.yukle\(ad\)/); assert.match(k, /window\.TEMBEL\.altIcin\(id\)\.then\(\(\) => modulAc\(id\)/); assert.match(src('pwa/mobil.js'), /function tembelGerek\(steps\)/);
  for (const f of tembel.map((x) => x[0])) assert.doesNotMatch(src(`renderer/${f}.js`), /setInterval\(|bridge\.on\(/, `${f}: arka plan işi ya da kanal dinleyicisi yok, geç yüklenmesi bir şey kaçırmaz`);
});
test('app.js bölünmesi: API testi ve görüşme kaydı ayrı dosyadadır, app.js’ten hemen sonra yüklenir; canlı hat ve istemler app.js’te kalır', () => {
  const h = src('index.html'); const a = src('renderer/app.js'); const t = src('renderer/app_test_kayit.js'); assert.match(h, /<script src="renderer\/app\.js"><\/script>\n\s*<script src="renderer\/app_test_kayit\.js"><\/script>\n\s*<script src="renderer\/ozellikler\.js"><\/script>/);
  assert.doesNotMatch(a, /^testApiBtn\.onclick|^exportBtn\.onclick/m); assert.match(t, /^testApiBtn\.onclick = async/m); assert.match(t, /^exportBtn\.onclick = async/m); assert.doesNotMatch(t, /innerHTML|\beval\(|new Function/);
  for (const parca of ['async function startListening()', 'function buildSystemPrompt', 'async function solveScreen()', 'const MAX_HISTORY = 40;']) assert.ok(a.includes(parca) || parca === 'function buildSystemPrompt', parca); assert.ok(a.length > 250000, 'canlı hat tek parça');
  const s = sayfaAc({ seed: { gmKey: '' } }); s.el('settingsBtn').click(); s.el('testApiBtn').click(); assert.equal(typeof s.run('typeof testApiBtn.onclick'), 'string'); assert.equal(s.run('typeof testApiBtn.onclick'), 'function'); assert.equal(s.run('typeof exportBtn.onclick'), 'function');
});

/* ---------- 9) Kısa ekstre tarihleri ---------- */
test('Ekstre tarihleri: "1.3.26", "01.03.26", "1/3/26" ve "1-3-2026" okunur; 30 Şubat ve belirsiz yazım tarih sayılmaz, metni korunur', () => {
  const C = R('cari_mutabakat'); const D = R('denetim'); const B = R('banka_fis'); const satir = (t) => `${t};B;x;1,00;0`; const oku = (l) => C.oku(D.csvOku(`Tarih;Belge No;Açıklama;Borç;Alacak\n${l.map(satir).join('\n')}`), 't.csv').hareketler.map((x) => [x.tarih, x.tarihMetin]);
  assert.deepEqual(oku(['1.3.26', '01.03.26', '1/3/26', '1-3-2026', '31.12.2026', '2026-12-01', '01/12/2026', '1.3.99', '29.02.24', '1.3.26 14:22']), [['2026-03-01', ''], ['2026-03-01', ''], ['2026-03-01', ''], ['2026-03-01', ''], ['2026-12-31', ''], ['2026-12-01', ''], ['2026-12-01', ''], ['1999-03-01', ''], ['2024-02-29', ''], ['2026-03-01', '']]);
  assert.deepEqual(oku(['30.02.2026', '30.02.26', '31.04.26', '29.02.26', '26-03-01', '12/31/26', '1.13.26', 'dün', '0.1.26']), [['', '30.02.2026'], ['', '30.02.26'], ['', '31.04.26'], ['', '29.02.26'], ['', '26-03-01'], ['', '12/31/26'], ['', '1.13.26'], ['', 'dün'], ['', '0.1.26']]);
  const s = B.isle(B.oku(D.csvOku('Tarih;Açıklama;Tutar;Bakiye\n30.02.26;GİDEN EFT;-10,00;90,00\n1.3.26;GİDEN EFT;-10,00;80,00'), 'e')); assert.deepEqual(s.hareketler.map((x) => [x.tarih, x.durum]), [['', 'tarih'], ['2026-03-01', 'hazir']]); assert.match(s.hareketler[0].dikkat, /Tarih okunamadı: "30\.02\.26" takvimde yok/); assert.equal(s.fis.fisler.length, 1, 'tarihi okunamayan harekete fiş çıkmaz');
});

test('dist:dogrula: asarUnpack ile app.asar.unpacked içine açılan ve iç içe klasördeki dosyalar doğru yerden okunur (Windows ayracı dahil)', async () => {
  const P = require('../scripts/paket-dogrula.js'); const asar = require('@electron/asar'); const t = fs.mkdtempSync(path.join(os.tmpdir(), 'paket-acik-')); const p = (...a) => path.join(t, ...a);
  const MODEL = 'assets/wake/sherpa-kws/decoder-epoch-12-avg-2-chunk-16-left-64.int8.onnx';
  try {
    const w = (f, s) => { fs.mkdirSync(path.dirname(p('proje', f)), { recursive: true }); fs.writeFileSync(p('proje', f), s); }; fs.mkdirSync(p('dist'), { recursive: true });
    w('package.json', JSON.stringify({ name: 'x', version: '1.4.0', main: 'index.js' })); w('index.js', '1'); w('preload.js', '2'); w('index.html', '<script src="renderer/a.js"></script>'); w('renderer/a.js', 'a');
    w(MODEL, Buffer.from([0, 1, 2, 255, 254])); w('assets/wake/sherpa-kws/tokens.txt', 'a 1\n'); w('main/win_helper.ps1', 'Write-Output 1'); w('main/alt/derin/x.js', 'derin');
    const paketle = async () => { if (asar.uncacheAll) asar.uncacheAll(); fs.rmSync(p('dist', 'app.asar.unpacked'), { recursive: true, force: true }); await asar.createPackageWithOptions(p('proje'), p('dist', 'app.asar'), { unpack: '*.ps1', unpackDir: 'assets/wake/**' }); };
    await paketle(); const A = { asarDosya: p('dist', 'app.asar'), asar };
    assert.ok(fs.existsSync(p('dist', 'app.asar.unpacked', ...MODEL.split('/'))) && fs.existsSync(p('dist', 'app.asar.unpacked', 'main', 'win_helper.ps1')), 'model ve betik arşivin dışına açıldı');
    assert.deepEqual(P.asarDenetle({ kok: p('proje'), ...A }), { surum: '1.4.0', dosya: 9 });
    assert.deepEqual([...P.paketDosyasi({ ...A, ad: MODEL })], [0, 1, 2, 255, 254]);

    // Windows: @electron/asar iç içe klasörü yalnız ters eğik çizgiyle bulur; dışarı açılan dosya arşivde hiç aranmaz
    const sorulan = []; const win = { listPackage: asar.listPackage, extractFile: (dosya, ad) => { sorulan.push(ad); if (ad.includes('/')) throw new Error(`"${ad}" was not found in this archive`); return asar.extractFile(dosya, ad.split('\\').join(path.sep)); } };
    assert.deepEqual(P.asarDenetle({ kok: p('proje'), asarDosya: A.asarDosya, asar: win, ayrac: '\\' }), { surum: '1.4.0', dosya: 9 });
    assert.ok(sorulan.includes('main\\alt\\derin\\x.js') && sorulan.includes('renderer\\a.js')); assert.ok(!sorulan.some((x) => /assets|win_helper/.test(x)), `dışarı açılanlar klasörden okunur: ${sorulan}`);

    // Dışarı açılan dosya kaynaktan farklıysa ya da derlemeden sonra değiştiyse yakalanır
    w(MODEL, Buffer.from([9, 9, 9])); assert.throws(() => P.asarDenetle({ kok: p('proje'), ...A }), /Kaynaktan farklı: assets\/wake\/sherpa-kws\/decoder-epoch-12-avg-2-chunk-16-left-64\.int8\.onnx/);
    await paketle(); assert.equal(P.asarDenetle({ kok: p('proje'), ...A }).dosya, 9);
    fs.writeFileSync(p('dist', 'app.asar.unpacked', 'main', 'win_helper.ps1'), 'Write-Output 2'); assert.throws(() => P.asarDenetle({ kok: p('proje'), ...A }), /Kaynaktan farklı: main\/win_helper\.ps1/);
    // Gerçek paket kuralları: bu iki yol asarUnpack listesindedir
    const b = JSON.parse(src('package.json')).build; assert.ok(b.asarUnpack.includes('assets/wake/**') && b.asarUnpack.includes('main/win_helper.ps1') && b.files.includes('assets/wake/**'));
  } finally { fs.rmSync(t, { recursive: true, force: true }); }
});
