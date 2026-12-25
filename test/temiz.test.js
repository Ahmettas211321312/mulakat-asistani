// Temiz başlangıç, GİB beyanname kataloğu, ayrıştırma kenar durumları, güvenlik sertleştirmesi ve proje içi temizlik testleri
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const ExcelJS = require('exceljs');
const M = require('../renderer/beyanname_motoru.js');
const MUH = require('../renderer/tr_muhasebe_2026.js');
const DEN = require('../renderer/denetim.js');
const XY = require('../renderer/xlsx_yaz.js');
const A = require('../main/desktop_agent.js');
const TMZ = require('../scripts/temizle.js');

const kok = path.join(__dirname, '..');
const src = (f) => fs.readFileSync(path.join(kok, f), 'utf8').replace(/\r\n/g, '\n'); // Windows'ta git CRLF yazabilir
let passed = 0; let failed = 0; const queue = [];
const test = (n, f) => queue.push([n, f]); const title = (t) => queue.push([t]);
const yakin = (a, b, e = 0.011) => assert.ok(typeof a === 'number' && Math.abs(a - b) <= e, `${a} ≈ ${b}`);
const app = src('renderer/app.js');
const govde = (s, ad) => { const i = s.indexOf(`function ${ad}(`); assert.ok(i >= 0, ad); let d = 0; for (let k = s.indexOf(') {', i) + 2; k < s.length; k++) { if (s[k] === '{') d++; else if (s[k] === '}' && --d === 0) return s.slice(i, k + 1); } throw new Error(ad); };
const B = MUH.BEYAN;
const tek = (id, g = {}, ay = 3, yil = 2026, veri = null, ek = {}) => M.hazirla(veri, { ay, yil, ...ek }, Object.fromEntries(Object.entries(g).map(([k, x]) => [`${id}.${k}`, x])), [id]).beyan.find((b) => b.id === id);

title('Temiz başlangıç');
const yama = new Function(`${govde(app, 'temizBaslangicYamasi')}; return temizBaslangicYamasi;`)();
test('son şirket, ilan ve notlar boş gelir; hiçbir veri kaybolmaz', () => {
  let y = yama({ jdText: 'JD A', lastCompany: 'Deli Deli', notlar: 'not', eskiNotlar: '', profiles: { 'Deli Deli': 'JD A' } }, '23.12.2026'); assert.deepStrictEqual(y, { jdText: '', lastCompany: '', cheatSheetNotes: '', cheatSheetNotesOnceki: 'not' });
  y = yama({ jdText: 'JD yeni', lastCompany: 'X', notlar: '', eskiNotlar: 'e', profiles: { X: 'JD eski' } }, 'g'); assert.deepStrictEqual(y.jdProfiles, { X: 'JD eski', 'X (son ilan g)': 'JD yeni' }); assert.ok(!('cheatSheetNotesOnceki' in y));
  assert.deepStrictEqual(yama({ jdText: 'J', lastCompany: 'Y', profiles: {} }, 'g').jdProfiles, { Y: 'J' }); assert.deepStrictEqual(Object.keys(yama({ jdText: 'J', profiles: { 'Kayıtsız ilan g': 'K' } }, 'g').jdProfiles), ['Kayıtsız ilan g', 'Kayıtsız ilan g 2']);
  assert.strictEqual(yama({ notlar: 'yeni', eskiNotlar: 'eski', profiles: {} }, 'g').cheatSheetNotesOnceki, 'yeni\n\neski'); assert.deepStrictEqual(yama({ profiles: {} }, 'g'), {});
});
test('Genel geçmişi ekrana gelmez ama kayıtta korunur; Sil ikisini de temizler', () => {
  const kur = new Function('db', 'ses', `const MAX_HISTORY = 40; let spokenSaveTimer = null; let sessionHistory = []; let activeCompanyKey = 'Genel'; const updateMemoryBadge = () => {}; const oturumBilgi = { yaz: (k, v) => { ses[k] = v; } };
    const store = { get: (k, d) => (k in db ? db[k] : d), set: (k, v) => { db[k] = v; } }; ${govde(app, 'getAllHistories')} let acilisGenel = getAllHistories().Genel || []; let genelOturum = []; ${govde(app, 'saveCompanyHistory')}
    return { ekle(x) { sessionHistory.push(x); saveCompanyHistory(); }, durum: () => ({ genelOturum, sessionHistory }) };`);
  const db = { companyHistories: { Genel: [{ q: 'eski' }], X: [{ q: 'x' }] } }; const ses = {}; const o = kur(db, ses); o.ekle({ q: 'yeni' }); assert.deepStrictEqual(db.companyHistories.Genel.map((x) => x.q), ['eski', 'yeni']); assert.strictEqual(o.durum().genelOturum.length, 1); assert.strictEqual(ses.genelEski, 1); assert.ok(db.companyHistories.X);
  assert.ok(/activeCompanyKey === 'Genel' \? genelOturum/.test(govde(app, 'loadCompanyHistory')) && /acilisGenel = \[\]; genelOturum = \[\]/.test(govde(app, 'clearHistory')) && /activeCompanyKey !== 'Genel'/.test(govde(app, 'buildRecentContext')));
});
test('açılış sırası: temizlik, alanlar doldurulmadan önce; CV, STAR, anahtar ve düzeltmelere dokunmaz', () => { assert.ok(app.indexOf('const temizAcilis') < app.indexOf("jdInput.value = store.get('jdText'")); assert.ok(app.includes("let activeCompanyKey = temizAcilis ? 'Genel'")); assert.ok(!/cvText|starStories|gmKey|dgKey|answerEdits|companyHistories/.test(govde(app, 'temizBaslangicYamasi'))); assert.ok(src('renderer/yedek.js').includes("sessionStorage.removeItem('oturum')") && src('index.html').includes('id="notGetirBtn"')); });

title('GİB beyanname kataloğu');
const KAT = M.KATALOG.flatMap((g) => g.kalem);
test('bütün beyannameler kategorili katalogda; her biri mizansız da rehber üretir', () => {
  ['kdv1', 'kdv2', 'kdv2b', 'kdv3', 'kdv4', 'muhsgk', 'muhsgk2', 'gecici', 'kurumlar', 'gelir', 'yatkv', 'katkv', 'karpayi', 'damga', 'damgaM', 'konaklama', 'turizm', 'gekap', 'otv', 'otv2a', 'otv2', 'otv3', 'otv4', 'bsmv', 'oiv', 'dhv', 'sov', 'kkdf', 'dkv', 'viv', 'notlar'].forEach((id) => assert.ok(KAT.some((k) => k.id === id) && M.MOTOR[id], id)); assert.strictEqual(new Set(KAT.map((k) => k.id)).size, KAT.length);
  const r = M.hazirla(null, { ay: 12 }, {}, KAT.map((k) => k.id)); assert.strictEqual(r.beyan.length, KAT.length); r.beyan.forEach((b) => { assert.ok(b.gerekmez || b.id === 'notlar' || (b.kilitli && b.sonuc === null && !b.fisler.length), `${b.id} eksik veride kilitli olmalı`); assert.ok(b.sure.son || b.sure.metin, b.id); assert.ok(b.rehber.length || b.gerekmez || /^(gekap|otv|kkdf)/.test(b.id), `${b.id} rehber`); }); assert.strictEqual(r.saglik.length, 0); assert.strictEqual(r.capraz.length, 0);
  assert.ok(['kdv1', 'gecici', 'kurumlar', 'gelir'].every((id) => r.beyan.find((b) => b.id === id).kilit[0].includes('mizan')));
});
test('kullanıcı otomatik beyannameyi gizleyebilir; kurumlar ve gelir aynı anda seçilebilir', () => { const v = M.oku([['Hesap Kodu', 'Borç', 'Alacak'], ['100', 5, 0], ['500', 0, 5]], 'x'); const l = (e, h) => M.hazirla(v, { ay: 12, sektor: 'yazilim' }, {}, e, h).beyan.map((b) => b.id); assert.deepStrictEqual(l(['gelir'], ['kdv2']), ['kdv1', 'muhsgk', 'gecici', 'kurumlar', 'gelir']); });
test('beyan süreleri: KDV-3/4, ÖTV listeleri, ŞOV, DHV, KKDF, ATV, DKV', () => {
  const s = (id, ay = 3, yil = 2026) => tek(id, {}, ay, yil).sure; assert.strictEqual(s('kdv3').son, '2026-04-28'); assert.strictEqual(s('kdv4').son, '2026-04-28'); assert.strictEqual(s('kdv2b').son, '2026-04-27'); assert.ok(/25\.03\.2026.*10\.04\.2026/.test(s('otv').metin)); ['otv2', 'otv3', 'otv4', 'bsmv', 'oiv', 'kkdf'].forEach((id) => assert.strictEqual(s(id).son, '2026-04-15', id)); assert.ok(/tescil/.test(s('otv2a').metin)); assert.strictEqual(s('sov').son, '2026-04-20'); assert.strictEqual(s('dhv').son, '2026-04-30'); assert.strictEqual(s('yatkv', 12).son, '2027-12-31'); assert.strictEqual(s('katkv', 12).yasal, '2028-03-31'); assert.strictEqual(s('dkv').son, '2026-02-20');
});
test('KDV-2B, KDV-3, KDV-4 ve MUHSGK2', () => {
  let b = tek('kdv2b', { kismiM: '0', kismiK: '0', ydM: '10.000' }); yakin(b.sonuc.v, 2000); assert.ok(!b.fisler.some((f) => f.satirlar.some((x) => x.kod.startsWith('191'))), 'hasılat esasında indirim yok'); yakin(tek('kdv3', { m20: '1.000', m10: '100', m1: '0', ind: '10' }).sonuc.v, 200); yakin(tek('kdv4', { hasilat: '200.000', oran: '1,5' }).sonuc.v, 3000); assert.ok(tek('kdv4', { hasilat: '1', oran: '25' }).kilitli);
  b = tek('muhsgk2', { calisan: '1', brut: '40.000', gv: '1.000', dv: '50', sgkIsci: '6.000', sgkIsveren: '8.000', hizmet: 'evet' }); assert.ok(!b.kilitli, b.kilit.join()); assert.ok(!b.alanlar.some((a) => /kira|smk|diger/.test(a.k))); yakin(b.sonuc.v, 15050);
});
test('damga münferit, kâr payı, ÖİV, DHV, şans oyunları, KKDF', () => {
  let b = tek('damgaM', { tarih: '01.04.2026', tur: 'sozlesme', tutar: '1.000.000' }); yakin(b.sonuc.v, 9480); assert.strictEqual(b.sure.son, '2026-04-16'); yakin(tek('damgaM', { tarih: '01.04.2026', tur: 'sozlesme', tutar: '9.000.000.000' }).sonuc.v, B.damga.ust); assert.ok(tek('damgaM', { tarih: '31.02.2026', tur: 'kira', tutar: '1' }).kilitli);
  b = tek('karpayi', { brut: '100.000' }); yakin(b.sonuc.v, 15000); yakin(tek('oiv', { matrah: '1.000' }).sonuc.v, 100); yakin(tek('dhv', { matrah: '1.000' }).sonuc.v, 50); yakin(tek('dhv', { matrah: '1.000' }, 3, 2027).sonuc.v, 25); yakin(tek('sov', { matrah: '1.000', tur: 'at' }).sonuc.v, 70); yakin(tek('kkdf', { kalem: 'Kredi; 1.000; 0,15' }).sonuc.v, 150);
});
test('YATKV/KATKV, değerli konut, veraset ve intikal', () => {
  const g = { kapsam: 'evet', kazanc: '1.000.000', vergi: '100.000', ozluk: '200.000', liman: 'hayir' }; yakin(tek('yatkv', g).sonuc.v, 40000); yakin(tek('katkv', { ...g, yerel: '30.000' }).sonuc.v, 10000); assert.ok(tek('yatkv', { kapsam: 'hayir' }).gerekmez); assert.strictEqual(tek('yatkv', { ...g, liman: 'evet' }).sonuc.v, 0); assert.ok(tek('yatkv', { ...g, kazanc: '0' }).kilitli);
  yakin(M.dkvHesap(25725000), 24042); yakin(M.dkvHesap(26567000), 26568); yakin(M.dkvHesap(40000000), 26568 + 53148 + 45750); yakin(tek('dkv', { tek: 'evet', deger: '25.725.000', hisse: '50' }).sonuc.v, 12021); assert.ok(tek('dkv', { tek: 'hayir' }).gerekmez); assert.ok(tek('dkv', { tek: 'evet', deger: '1', hisse: '100' }, 3, 2027).kilitli);
  yakin(M.vivHesap(3000000, 'veraset'), 30000); yakin(M.vivHesap(12000000, 'veraset'), 30000 + 210000 + 100000); let b = tek('viv', { tur: 'cocukEs', tarih: '10.03.2026', pay: '5.907.136' }); yakin(b.sonuc.v, 30000); assert.strictEqual(b.sure.son, '2026-07-10'); b = tek('viv', { tur: 'aileBagis', tarih: '10.03.2026', pay: '1.066.935' }); yakin(b.sonuc.v, 50000); assert.strictEqual(b.sure.son, '2026-04-10'); assert.ok(tek('viv', { tur: 'bagis', tarih: '10.03.2025', pay: '1' }).kilitli);
});
test('bütün katalog seçiliyken .xlsx üretilir, mizan sayfası düşmez', () => { const v = M.oku([['Hesap Kodu', 'Hesap Adı', 'Borç', 'Alacak'], ['100', 'K', 5, 0], ['500', 'S', 0, 5]], 'x'); const r = M.hazirla(v, { ay: 12 }, {}, KAT.map((k) => k.id)); const ad = XY.kitap(ExcelJS, M.excelBelge(r, XY)).worksheets.map((w) => w.name); assert.ok(ad.includes('Mizan') && ad.includes('BDP Rehberi') && ad.includes('ÖTV IV') && ad.length > 30, ad.join()); XY.kitap(ExcelJS, M.excelBelge(M.hazirla(null, { ay: 12 }, {}, KAT.map((k) => k.id)), XY)).eachSheet((w) => w.eachRow((x) => x.eachCell((c) => assert.ok(!(c.value && c.value.formula && /Mizan!/.test(c.value.formula)), 'mizansız kitapta Mizan başvurusu olmaz')))); });

title('İki aşamalı güncellik: tek kaynak ve modeller');
test('BEYAN sayıları mevzuat bloklarının metniyle çelişmez', () => {
  const t = src('renderer/tr_muhasebe_2026.js').split('const BEYAN')[0].replace(/\\'/g, "'"); [['DHV', /Dijital Hizmet Vergisi: %5 \(1\.1\.2027'den %2,5\)/], ['konaklama', /31\.12\.2027/], ['yıllara sari', /%5 stopaj|stopaj %5|%5 .{0,30}stopaj/], ['turizm', /7,5/]].forEach(([a, r]) => assert.ok(r.test(t), a)); assert.ok(B.gvDiger.every(([alt], i) => !i || alt > B.gvDiger[i - 1][0])); assert.strictEqual(M.tarifeDiger(5300000), 1737500);
});
test('kapanan ya da başka modele yönlenen Gemini kimliği kullanılmaz', () => { const y = /gemini-(1\.|2\.|3\.7-flash|3-pro-preview|3-pro-image-preview|3\.1-flash-lite-preview|4-argon)/; ['renderer/app.js', 'renderer/studyo.js', 'main/rehber_pencere.js', 'index.html', 'index.js'].forEach((f) => src(f).split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).forEach((l) => assert.ok(!y.test(l), `${f}: ${l.trim().slice(0, 90)}`))); });
test('bağımlılık: updater içindeki semver ReDoS açığı kapalı', () => { const p = JSON.parse(src('package.json')); const k = JSON.parse(src('package-lock.json')).packages; assert.strictEqual(p.overrides['electron-updater'].semver, '^7.8.6'); const s = k['node_modules/electron-updater/node_modules/semver'] || k['node_modules/semver']; const [a, b, c] = s.version.split('.').map(Number); assert.ok(a === 7 && (b > 8 || (b === 8 && c >= 6)), s.version); });

title('Ayrıştırma kenar durumları');
const B2 = ['Hesap Kodu', 'Hesap Adı', 'Borç', 'Alacak'];
test('UTF-16 (Excel Unicode Metin), UTF-8 BOM ve Windows-1254', () => { const t = 'Hesap Kodu\tHesap Adı\tBorç\tAlacak\r\n100\tKasa Şişli\t1.000,00\t0\r\n500\tSermaye\t0\t1.000,00'; const le = new Uint8Array(Buffer.from(`\uFEFF${t}`, 'utf16le')); const be = new Uint8Array(Buffer.from(Buffer.from(`\uFEFF${t}`, 'utf16le')).swap16()); [le, le.slice(2), be, new Uint8Array(Buffer.from(`\uFEFF${t}`))].forEach((u, i) => { const r = M.oku(M.metinOku(DEN.metinCoz(u)), 'x'); assert.strictEqual(r.hesaplar[0].ad, 'Kasa Şişli', String(i)); assert.strictEqual(r.hesaplar[0].bak, 1000); }); });
test('kapanmayan tırnak dosyanın kalanını yutmaz', () => { const r = M.oku(DEN.csvOku('Hesap Kodu;Hesap Adı;Borç;Alacak\n120.01;"ABC Ltd;100;0\n500;Sermaye;0;100'), 'x'); assert.strictEqual(r.hesaplar.length, 2); assert.strictEqual(DEN.csvOku('a;"b;c"\n1;2')[0][1], 'b;c'); });
test('boş satır, tekrar başlık, sayfa başı ve alt toplam tekrarı iki kez sayılmaz', () => { const r = M.oku([[], B2, ['100', 'Kasa', 50, 0], ['100', 'Kasa Toplamı', 50, 0], [null, null, null, null], B2, ['100', 'Kasa', 50, 0], ['500', 'Sermaye', 0, 50], ['500 TOPLAM', '', 0, 50]], 'x'); assert.deepStrictEqual(r.hesaplar.map((x) => x.bak), [50, -50]); assert.ok(r.uyari.some((x) => /birebir tekrar/.test(x))); const q = M.oku([B2, ['100', 'Kasa', 50, 0], ['100', 'Kasa', 20, 0], ['500', 'S', 0, 70]], 'x'); assert.strictEqual(q.hesaplar[0].bak, 70, 'farklı tutarlı satırlar toplanır'); });
test('kaymış başlık düzeltilir ve bildirilir; sayı biçimli hesap kodu uyarır', () => { const r = M.oku([['Hesap Kodu', 'Hesap Adı', 'Borç', '', 'Alacak', ''], ['100', 'Kasa', null, 50, null, 0], ['500', 'Sermaye', null, 0, null, 50]], 'x'); assert.deepStrictEqual(r.hesaplar.map((x) => x.bak), [50, -50]); assert.ok(r.uyari.some((x) => /kaymış/.test(x))); assert.ok(M.oku([B2, [120.1, 'A', 5, 0], [500, 'S', 0, 5]], 'x').uyari.some((x) => /120\.10/.test(x))); });
test('.xlsx: bozuk, eski .xls, zip bombası ve 60.000 satır sınırı', async () => {
  const wb = new ExcelJS.Workbook(); wb.addWorksheet('M').addRows([B2, ['100', 'K', 1, 0]]); const u = new Uint8Array(await wb.xlsx.writeBuffer()); assert.strictEqual((await XY.oku(ExcelJS, u))[0].satirlar.length, 2); await assert.rejects(XY.oku(ExcelJS, u.slice(0, 900)), /bozuk/); await assert.rejects(XY.oku(ExcelJS, new Uint8Array([0xD0, 0xCF, 0x11, 0xE0])), /\.xls/);
  const z = u.slice(); const d = new DataView(z.buffer); for (let i = z.length - 46; i > 0; i--) if (d.getUint32(i, true) === 0x02014b50) { d.setUint32(i + 24, 900 * 1024 * 1024, true); break; } await assert.rejects(XY.oku(ExcelJS, z), /çok büyüyor/); assert.ok(src('renderer/beyanname.js').includes('uy.s.kesik'));
});

title('Ekran rehberi, IPC ve arayüz güvenliği');
test('Windows yardımcısı hataları Türkçe ve yol gösterici', () => { assert.ok(/yönetici/.test(A.yardimciHata('Exception: SENDINPUT'))); assert.ok(/kilitli/.test(A.yardimciHata('SETCURSOR'))); assert.ok(/reddetti/.test(A.yardimciHata(''))); assert.ok(A.yardimciHata('x'.repeat(900)).length < 220); });
test('yardımcı hiç başlayamazsa neden söylenir', async () => { const o = {}; const c = { on: (k, f) => { o[k] = f; }, stdin: { on() {}, write() {} }, stdout: { on() {} }, kill() {} }; const y = A.yardimciBaslat({ spawnFn: () => c, env: {} }); const p = y.cagir('fg'); o.exit(1); await assert.rejects(p, /PowerShell başlayamadı \(kod 1\)/); });
test('DPI / monitör değişirse eski koordinatla tıklanmaz; yanlış monitör kırpılmaz', () => { const s = src('main/rehber_pencere.js'); assert.ok(/display-metrics-changed/.test(s) && /if \(!ayniEkran\(\)\) throw/.test(s)); assert.ok(/sources\.length === 1 \? sources\[0\] : null/.test(src('index.js'))); const e = { bounds: { x: -1536, y: 0, width: 1536, height: 864 }, scaleFactor: 1.25, fiziksel: { x: -1920, y: 0 } }; assert.deepStrictEqual(A.kutuPiksel([500, 500, 500.1, 500.1], e), { x: -960, y: 540 }); });
test('IPC yalnız ana pencereden kabul edilir; arayüzde innerHTML kalmadı', () => { const s = src('index.js'); assert.strictEqual(s.split('if (yabanci(e)) throw').length, 3); fs.readdirSync(path.join(kok, 'renderer')).forEach((f) => assert.ok(!/\.(innerHTML|outerHTML)\s*[=+]|insertAdjacentHTML\(|document\.write\(/.test(src(`renderer/${f}`)), f)); assert.ok(!/\son\w+="/.test(src('index.html'))); });
test('renkliYaz: yalnız span/b düğüm olur, kaçışlı metin metin kalır', () => { const mk = (t) => ({ t, c: [], className: '', set textContent(v) { this.c = v ? [v] : []; }, appendChild(x) { this.c.push(x); } }); const f = new Function('document', `${govde(src('renderer/ozellikler.js'), 'renkliYaz')}; return renkliYaz;`)({ createTextNode: (x) => x, createElement: mk }); const e = mk('div'); f(e, 'a &lt;img&gt; <span class="bad">x &amp; y</span> <b>z</b> <img src=q>'); assert.deepStrictEqual(e.c.map((x) => (typeof x === 'string' ? x : [x.t, x.className, x.c[0]])), ['a <img> ', ['span', 'bad', 'x & y'], ' ', ['b', '', 'z'], ' <img src=q>']); });

title('Proje içi temizlik');
test('yalnız sabit kalıplar silinir; en yeni kurulum, kaynak, .git, node_modules ve dış klasör korunur', () => {
  const t = fs.mkdtempSync(path.join(os.tmpdir(), 'tmz-')); const p = path.join(t, 'proje'); const yaz = (f, x = 'veri') => { const y = path.join(p, f); fs.mkdirSync(path.dirname(y), { recursive: true }); fs.writeFileSync(y, x); };
  yaz('package.json', '{"name":"mulakat-asistani"}'); ['dist/Copilot PRO Setup 1.2.0.exe', 'dist/Copilot PRO Setup 1.2.0.exe.blockmap', 'dist/Copilot PRO Setup 1.10.0.exe', 'dist/latest.yml', 'dist/win-unpacked/a.dll', 'dist/not.txt', 'dist-pwa/index.html', 'package.json.bak', 'renderer/app.js', 'renderer/app.js.bak_2', 'node_modules/x/y.bak', '.git/z.tmp', 'test/eval-sonuc-1.json', 'pwa/kopru.js'].forEach((f) => yaz(f));
  fs.mkdirSync(path.join(t, 'dis')); fs.writeFileSync(path.join(t, 'dis', 'onemli.bak'), 'x'); fs.symlinkSync(path.join(t, 'dis'), path.join(p, 'bag'), 'junction');
  const l = TMZ.bul(p); assert.deepStrictEqual(l.map((x) => x.yol.replace(/\\/g, '/')).sort(), ['dist-pwa', 'dist/Copilot PRO Setup 1.2.0.exe', 'dist/Copilot PRO Setup 1.2.0.exe.blockmap', 'dist/win-unpacked', 'package.json.bak', 'renderer/app.js.bak_2', 'test/eval-sonuc-1.json']);
  const s = TMZ.sil(p, [...l, { yol: '../dis/onemli.bak', bayt: 0 }, { yol: 'bag/onemli.bak', bayt: 0 }]); assert.strictEqual(s.silinen.length, 7); assert.strictEqual(s.hata.length, 2); ['dist/Copilot PRO Setup 1.10.0.exe', 'dist/latest.yml', 'dist/not.txt', 'node_modules/x/y.bak', '.git/z.tmp', 'renderer/app.js', 'pwa/kopru.js', '../dis/onemli.bak'].forEach((f) => assert.ok(fs.existsSync(path.join(p, f)), f));
  fs.writeFileSync(path.join(p, 'package.json'), '{"name":"baska"}'); assert.throws(() => TMZ.bul(p), /değil/); fs.rmSync(t, { recursive: true, force: true });
});

(async () => {
  for (const [n, f] of queue) { if (!f) { console.log(`\n${n}`); continue; } try { await f(); passed++; console.log(`  ✓ ${n}`); } catch (e) { failed++; console.log(`  ✗ ${n}\n    ${e && e.stack}`); } }
  console.log(`\n${passed} geçti, ${failed} başarısız`); process.exit(failed ? 1 : 0);
})();
