// Beyanname & Mizan/Muavin Motoru testleri: okuma, sağlık, bütün beyannameler, eksik veri kilidi, çapraz kontrol, fiş denkliği, gizlilik
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ExcelJS = require('exceljs');
const M = require('../renderer/beyanname_motoru.js');
const MUH = require('../renderer/tr_muhasebe_2026.js');
const DEN = require('../renderer/denetim.js');
const SEK = require('../renderer/tr_sektor_yevmiye.js');
const XY = require('../renderer/xlsx_yaz.js');

const src = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n'); // Windows'ta git CRLF yazabilir
let passed = 0; let failed = 0; const queue = [];
const test = (n, f) => queue.push([n, f]); const title = (t) => queue.push([t]);
const yakin = (a, b, e = 0.011) => assert.ok(typeof a === 'number' && Math.abs(a - b) <= e, `${a} ≈ ${b}`);
const tl = (n) => n.toLocaleString('tr-TR', { minimumFractionDigits: 2 });
const v = (b, k) => { const x = b.satirlar.find((y) => y.k === k); assert.ok(x, `${b.id}.${k} satırı yok`); return x.v; };

// [kod, ad, bakiye (+ borç, − alacak)] → dengeli CSV mizan (fark 500 Sermaye'ye)
function csv(l) { const t = l.reduce((n, x) => n + x[2], 0); return ['Hesap Kodu;Hesap Adı;Borç;Alacak;Borç Bakiye;Alacak Bakiye', ...[...l, ['500', 'Sermaye', -t]].map(([k, a, b]) => [k, a, tl(Math.max(0, b)), tl(Math.max(0, -b)), tl(Math.max(0, b)), tl(Math.max(0, -b))].join(';'))].join('\r\n'); }
const miz = (l) => M.oku(M.metinOku(csv(l)), 'mizan.csv');
const MART = [['100', 'Kasa', 30000], ['102', 'Bankalar', 600000], ['120', 'Alıcılar', 300000], ['153', 'Ticari Mallar', 200000], ['190', 'Devreden KDV', 10000], ['191.01', 'İndirilecek KDV %20', 60000], ['191.02', 'Ödeme Şartlı KDV', 4000], ['193.01', 'Banka Stopajı', 1500], ['320', 'Satıcılar', -300000], ['335', 'Personele Borçlar', -70000],
  ['360.01', 'Ücret Gelir Vergisi Stopajı', -6000], ['360.02', 'Ücret Damga Vergisi', -300], ['360.03', 'Kira Stopajı', -5000], ['360.04', 'Sorumlu Sıfatıyla KDV', -4000], ['361', 'Ödenecek SGK', -35000], ['391.01', 'Hesaplanan KDV %20', -100000], ['600', 'Yurt İçi Satışlar', -1500000], ['621', 'Satılan Ticari Mallar Maliyeti', 900000], ['632', 'Genel Yönetim Giderleri', 200000]];
const BUL = (r, id) => r.beyan.find((b) => b.id === id);
const KDV2G = { 'kdv2.kismiM': '0', 'kdv2.kismiK': '0', 'kdv2.ydM': '20.000' };
const MUHG = { 'muhsgk.calisan': '3', 'muhsgk.brut': '90.000', 'muhsgk.gv': '6.000', 'muhsgk.dv': '300', 'muhsgk.sgkIsci': '13.700', 'muhsgk.sgkIsveren': '21.300', 'muhsgk.hizmet': 'evet', 'muhsgk.kira': '25.000', 'muhsgk.smk': '0', 'muhsgk.digerM': '0', 'muhsgk.digerS': '0' };
const KAZ = (id, o = {}) => Object.fromEntries(Object.entries({ donemSonu: 'evet', binek: '0', kkeg: '0', kkegFin: '0', istisna: '0', zarar: '0', indirim: '0', ihracat: '0', uretimK: '0', ilk3: 'hayir', asgIst: '0', stopaj: '0', onceki: '0', gecici3: '0', gecici4: '0', bagkur: '0', ...o }).map(([k, x]) => [`${id}.${k}`, x]));
const kar = (n, ek = []) => miz([['102', 'Bankalar', n], ['600', 'Satışlar', -n - 1000000], ['621', 'STMM', 1000000], ...ek]);

title('Tek kaynak ve yalıtım');
test('BEYAN oranları tr_muhasebe_2026 metinleriyle aynı', () => {
  const t = src('renderer/tr_muhasebe_2026.js').split('const BEYAN')[0].replace(/\\'/g, "'"); const B = MUH.BEYAN; assert.ok(Object.isFrozen(B));
  ['binde 9,48', 'binde 1,89', 'binde 7,59', "KDV-1 28'i", "MUHSGK 26'sı", '%12,5', '%25', '%30'].forEach((x) => assert.ok(t.includes(x), x));
  assert.deepStrictEqual([B.damga.sozlesme, B.damga.kira, B.damga.ucret, B.kv, B.kvFinans, B.kvAsgari, B.uretimOran2027, B.ihracatPuan, B.gun.kdv1, B.gun.kdv2, B.gun.muhsgk], [9.48, 1.89, 7.59, 25, 30, 10, 12.5, 5, 28, 25, 26]); assert.strictEqual(M.ORAN, B);
});
test('canlı istemlere girmez; dosyada ağ, yapay zekâ, depolama, innerHTML ve eval yok', () => {
  ['renderer/beyanname_motoru.js', 'renderer/beyanname.js'].forEach((f) => { const s = src(f); assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function/.test(s), f); assert.ok(!/\bfetch\(|ipcFetch|XMLHttpRequest|WebSocket|sendBeacon|https?:|googleapis|gemini|localStorage|indexedDB|store\.(set|get)/i.test(s), `${f}: veri dışarı çıkmamalı`); });
  const kanal = [...src('renderer/beyanname.js').matchAll(/bridge\.(?:invoke|send)\('([^']+)'/g)].map((x) => x[1]); assert.deepStrictEqual([...new Set(kanal)].sort(), ['rapor-pdf', 'xlsx-read', 'xlsx-write']);
  ['app', 'ozellikler', 'studyo'].forEach((f) => assert.ok(!/BEYANNAME|beyanPanel/.test(src(`renderer/${f}.js`)), f));
});
test('arayüz bağlı: betik sırası, inline JS yok, CSP aynı, PDF kanalı yalnız ana pencereye', () => {
  const h = src('index.html'); ['beyanBtn', 'beyanPanel', 'beyanDosya', 'beyanSonuc', 'beyanXlsx', 'beyanPdf', 'beyanYazdir'].forEach((i) => assert.strictEqual(h.split(`id="${i}"`).length, 2, i)); assert.ok(!/\son\w+="/.test(h));
  const sira = ['tr_muhasebe_2026', 'hesap', 'app', 'finans', 'tr_sektor_yevmiye', 'denetim', 'xlsx_yaz', 'studyo', 'beyanname_motoru', 'beyanname'].map((x) => h.indexOf(`renderer/${x}.js`)); assert.ok(sira.every((x, i) => x > 0 && (!i || x > sira[i - 1])));
  assert.ok(src('preload.js').includes("'rapor-pdf'") && src('pwa/kopru.js').includes("'rapor-pdf'")); assert.ok(/safeHandle\('rapor-pdf'[\s\S]{0,120}e\.sender !== win\.webContents/.test(src('index.js')));
  assert.deepStrictEqual(Object.keys(JSON.parse(src('package.json')).dependencies).sort(), ['electron-updater', 'exceljs']);
});

title('Mizan / muavin okuma');
test('Logo, Luca, Mikro, Orka, SAP başlıkları otomatik eşleşir', () => {
  const S = [
    [['ABC LTD. ŞTİ. MİZAN'], ['Hesap Kodu', 'Hesap Açıklaması', 'Borç', 'Alacak', 'Borç Bakiyesi', 'Alacak Bakiyesi'], ['100.01', 'Kasa', '1.234,56', '234,56', '1.000,00', '0,00'], ['500', 'Sermaye', 0, 1000, 0, 1000]],
    [['HESAP KODU', 'HESAP ADI', 'BORÇ TOPLAMI', 'ALACAK TOPLAMI', 'BORÇ BAKİYE', 'ALACAK BAKİYE'], ['100.01', 'Kasa', '1.234,56', '234,56', '1.000,00', ''], ['500', 'Sermaye', '', '1.000,00', '', '1.000,00']],
    [['Hesap No', 'Hesap İsmi', 'Borç', 'Alacak', 'Bakiye'], ['100-01', 'Kasa', 1234.56, 234.56, 1000], ['500', 'Sermaye', 0, 1000, -1000]],
    [['', '', 'Toplam', '', 'Bakiye', ''], ['Hesap Kodu', 'Hesap Adı', 'Borç', 'Alacak', 'Borç', 'Alacak'], ['100 01', 'Kasa', '1.234,56', '234,56', '1.000,00', ''], ['500', 'Sermaye', '', '1.000,00', '', '1.000,00']],
    [['G/L Account', 'Description', 'Debit', 'Credit', 'Balance'], ['1000001', 'Kasa', 1234.56, 234.56, 1000], ['5000000', 'Sermaye', 0, 1000, '1.000,00-']]
  ];
  S.forEach((s, i) => { const r = M.oku(s, 'x'); assert.strictEqual(r.tur, 'mizan'); assert.strictEqual(r.hesaplar.length, 2, `${i}`); yakin(r.hesaplar[0].bak, 1000); yakin(r.hesaplar[1].bak, -1000); yakin(r.hesaplar[0].b, 1234.56); assert.ok(r.hesaplar[0].ad === 'Kasa', `${i} ${r.hesaplar[0].ad}`); });
});
test('.txt: Windows-1254, sabit genişlikli rapor, ayraç çizgisi ve toplam satırı', () => {
  const p = (a, n, sag) => (sag ? a.padStart(n) : a.padEnd(n)); const s = (k, a, b, c) => p(k, 14) + p(a, 32) + p(b, 16, 1) + p(c, 16, 1);
  const t = ['                     ŞİRKET MİZANI', s('Hesap Kodu', 'Hesap Adı', 'Borç', 'Alacak'), '-'.repeat(78), s('100', 'Kasa Hesabı', '12.345,60', '345,60'), s('360.01', 'Ödenecek Gelir Vergisi', '0,00', '2.000,00'), s('500', 'Sermaye', '0,00', '10.000,00'), '-'.repeat(78), s('', 'Genel Toplam', '12.345,60', '12.345,60')].join('\r\n');
  const T = { ş: 0xFE, Ş: 0xDE, ı: 0xFD, İ: 0xDD, ç: 0xE7, Ç: 0xC7, ö: 0xF6, Ö: 0xD6, ü: 0xFC, ğ: 0xF0 }; const u = Uint8Array.from([...t].map((c) => T[c] || c.charCodeAt(0)));
  const r = M.oku(M.metinOku(DEN.metinCoz(u)), 'm.txt'); assert.deepStrictEqual(r.hesaplar.map((x) => [x.kod, x.ad, x.bak]), [['100', 'Kasa Hesabı', 12000], ['360.01', 'Ödenecek Gelir Vergisi', -2000], ['500', 'Sermaye', -10000]]);
});
test('üst hesap çift sayılmaz, eksik alt hesap uyarısı verilir, harfli alt kod okunur', () => {
  const r = M.oku([['Hesap Kodu', 'Hesap Adı', 'Borç', 'Alacak'], ['1', 'Dönen', 300, 0], ['12', 'Ticari', 300, 0], ['120', 'Alıcılar', 300, 0], ['120.01', 'A', 100, 0], ['120.01.001', 'A1', 100, 0], ['120.B02', 'B', 150, 0], ['500', 'S', 0, 300], ['Genel Toplam', '', 300, 300]], 'x');
  assert.deepStrictEqual(r.hesaplar.map((x) => x.kod), ['120.01.001', '120.B02', '500']); assert.ok(r.uyari.some((x) => /120 ana hesabı/.test(x)));
});
test('başlıksız ya da boş dosya uydurulmaz, açık hata verir', () => { assert.throws(() => M.oku([['a', 'b'], [1, 2]], 'x'), /eşleştirilemedi/); assert.throws(() => M.metinOku('  \n'), /boş/); assert.throws(() => M.oku([['Hesap Kodu', 'Borç', 'Alacak'], ['abc', 1, 1]], 'x'), /bulunamadı/); });
const MUAVIN = ['Tarih;Fiş No;Hesap Kodu;Hesap Adı;Borç;Alacak',
  '05.01.2026;1;120;Alıcılar;120.000,00;', '05.01.2026;1;600;Satışlar;;100.000,00', '05.01.2026;1;391.20;Hesaplanan KDV %20;;20.000,00', '10.01.2026;2;153;Mal;200.000,00;', '10.01.2026;2;191;İndirilecek KDV;40.000,00;', '10.01.2026;2;320;Satıcılar;;240.000,00',
  '31.01.2026;3;391.20;Hesaplanan KDV %20;20.000,00;', '31.01.2026;3;190;Devreden KDV;20.000,00;', '31.01.2026;3;191;İndirilecek KDV;;40.000,00',
  '08.02.2026;4;120;Alıcılar;360.000,00;', '08.02.2026;4;600;Satışlar;;300.000,00', '08.02.2026;4;391.20;Hesaplanan KDV %20;;60.000,00', '15.02.2026;5;153;Mal;50.000,00;', '15.02.2026;5;191;İndirilecek KDV;10.000,00;', '15.02.2026;5;320;Satıcılar;;60.000,00', '16.02.2026;6;131;Ortak;50.000,00;', '16.02.2026;6;102;Banka;;50.000,00',
  '28.02.2026;7;391.20;Hesaplanan KDV %20;60.000,00;', '28.02.2026;7;191;İndirilecek KDV;;10.000,00', '28.02.2026;7;190;Devreden KDV;;20.000,00', '28.02.2026;7;360;Ödenecek KDV;;30.000,00'].join('\n');
test('muavin: ay süzülür, mahsup fişi hariç tutulur, 190 devri önceki aydan gelir', () => {
  const m = M.oku(M.metinOku(MUAVIN), 'muavin.csv'); assert.strictEqual(m.tur, 'muavin'); const b = BUL(M.hazirla(m, { yil: 2026, ay: 2 }, {}), 'kdv1'); assert.deepStrictEqual(b.kilit, []); yakin(v(b, 'hes'), 60000); yakin(v(b, 'dev'), 20000); yakin(v(b, 'ode'), 30000); assert.strictEqual(b.capraz.find((x) => /600/.test(x.ad)).durum, 'tamam');
  const o = BUL(M.hazirla(m, { yil: 2026, ay: 1 }, {}), 'kdv1'); yakin(v(o, 'yeni'), 20000); yakin(M.adat(m, '131', '2026-01-01', '2026-02-28'), 50000 * 13); assert.throws(() => M.hazirla(m, { yil: 2027, ay: 1 }, {}), /2027/);
});
test('hesap başlıklı muavin (Luca/Orka: "120.01 ABC") okunur', () => { const r = M.oku([['Tarih', 'Fiş No', 'Açıklama', 'Borç', 'Alacak', 'Bakiye'], ['120.01 ABC Ltd'], ['05.01.2026', '1', 'satış', '120,00', '', '120,00'], ['', '', 'Toplam', '120,00', '', ''], ['600.01 Satış'], ['05.01.2026', '1', 'satış', '', '120,00', '']], 'x'); assert.deepStrictEqual(r.hareketler.map((x) => [x.kod, x.b, x.a]), [['120.01', 120, 0], ['600.01', 0, 120]]); });

title('Mizan sağlığı');
const sag = (l) => M.saglik(miz(l), { yil: 2026, ay: 3 });
test('Borç ≠ Alacak → bütün beyannameler kilitli, fiş yok', () => {
  const r = M.hazirla(M.oku([['Hesap Kodu', 'Hesap Adı', 'Borç', 'Alacak'], ['100', 'Kasa', 500, 0], ['391', 'KDV %20', 0, 100], ['600', 'S', 0, 300]], 'x'), { ay: 1 }, {}); assert.ok(r.saglik.some((x) => x.ad === 'Borç ≠ Alacak' && x.durum === 'hata')); assert.ok(r.beyan.filter((b) => !b.gerekmez).every((b) => b.kilitli && !b.fisler.length && b.sonuc === null)); assert.strictEqual(r.fisler.length, 0);
});
test('100/102/120/320/131/331 ters bakiye, kasa ve adat riski', () => {
  const s = sag([['100', 'Kasa', -5], ['102', 'Banka', -7], ['120', 'Alıcı', -9], ['320', 'Satıcı', 11], ['131', 'Ortak', -3], ['331', 'Ortak', 4]]); ['100', '102', '120', '320', '131', '331'].forEach((k) => assert.ok(s.some((x) => x.ad === 'Ters bakiye' && x.durum === 'hata' && x.mesaj.startsWith(k)), k));
  const q = sag([['100', 'Kasa', 900000], ['102', 'Banka', 100000], ['131', 'Ortak', 50000]]); assert.ok(q.some((x) => x.ad === 'Kasa riski') && q.some((x) => x.ad === 'Adat riski (131)')); assert.ok(sag([['102', 'Banka', 1], ['331', 'Ortak', -4000], ['253', 'Makine', 5000]]).some((x) => /331/.test(x.ad)));
});
test('190–191–391 tutarlılığı; temiz mizanda hata yok', () => { assert.ok(sag([['190', 'Devreden KDV', -5]]).some((x) => x.ad === 'KDV (190)')); assert.ok(sag([['190', 'Devreden KDV', 5000], ['360.01', 'Ödenecek KDV', -4000]]).some((x) => /190 ↔ 360/.test(x.ad))); assert.ok(sag([['391', 'KDV', 50]]).some((x) => x.ad === 'KDV (391)')); assert.ok(!sag(MART).some((x) => x.durum === 'hata')); });

title('Sektör ve beyanname listesi');
test('12 sektörün hepsi destekli; ilgili beyannameler otomatik', () => {
  const m = miz(MART); assert.strictEqual(SEK.SEKTORLER.length, 12); SEK.SEKTORLER.forEach((s) => { assert.ok(M.SEKTOR_EK[s.id], s.id); assert.ok(M.hazirla(m, { sektor: s.id, ay: 12 }, {}).beyan.length >= 5); });
  const l = (sektor, ay) => M.aktifler(m, { sektor, ay }); assert.deepStrictEqual(l('ticaret', 2), ['kdv1', 'kdv2', 'muhsgk']); assert.ok(l('ticaret', 3).includes('gecici') && l('ticaret', 3).includes('gekap')); assert.ok(l('turizm', 1).includes('konaklama') && l('turizm', 1).includes('turizm')); assert.ok(!l('enerji', 1).includes('otv') && l('enerji', 1).includes('notlar')); assert.ok(M.aktifler(miz([['600.01', 'Motorin Satışları', -5], ['102', 'B', 5]]), { sektor: 'enerji', ay: 1 }).includes('otv')); assert.ok(l('finans', 1).includes('bsmv')); assert.ok(l('ticaret', 12).includes('yillik'));
});
test('sektör hesap yapısından bulunur; 360 alt hesabı beyannameyi açar', () => { assert.strictEqual(M.sektorBul(miz([['170', 'Yıllara Yaygın', 5]])), 'insaat'); assert.strictEqual(M.sektorBul(miz([['360.05', 'Konaklama Vergisi', -5], ['102', 'B', 5]])), 'turizm'); assert.ok(M.aktifler(miz([['360.05', 'GEKAP', -5]]), { sektor: 'yazilim', ay: 2 }).includes('gekap')); });

title('KDV');
test('KDV-1: 391 − 191 − 190 → ödenecek; ödeme şartlı KDV sorulmadan sonuç yok', () => {
  const m = miz(MART); let b = BUL(M.hazirla(m, { ay: 3 }, {}), 'kdv1'); assert.ok(b.kilitli && b.sonuc === null && !b.fisler.length && b.kilit.some((x) => /KDV-2/.test(x))); assert.strictEqual(v(b, 'ode'), null);
  b = BUL(M.hazirla(m, { ay: 3 }, { 'kdv1.kdv2Odendi': 'evet', 'kdv1.oncekiMatrah': '1.000.000' }), 'kdv1'); assert.ok(!b.kilitli, b.kilit.join()); yakin(v(b, 'm20'), 500000); yakin(v(b, 'ind'), 74000); yakin(v(b, 'ode'), 26000); assert.strictEqual(b.capraz.find((x) => /kümülatif/.test(x.ad)).durum, 'tamam'); assert.strictEqual(b.sure.son, '2026-04-28');
  assert.deepStrictEqual(b.fisler[0].satirlar.map((x) => [x.kod, x.borc, x.alacak]), [['391', 100000, 0], ['191', 0, 64000], ['190', 0, 10000], ['360', 0, 26000]]);
  b = BUL(M.hazirla(m, { ay: 3 }, { 'kdv1.kdv2Odendi': 'hayir' }), 'kdv1'); yakin(v(b, 'ode'), 30000); assert.ok(b.fisler[0].satirlar.some((x) => x.kod === '191' && x.alacak === 60000));
});
test('KDV-1: kümülatif matrah farkı raporlanır; devreden ve ihracat iadesi 136\'ya', () => {
  const m = miz([['102', 'B', 1000000], ['191', 'İndirilecek KDV', 90000], ['391', 'Hesaplanan KDV %20', -20000], ['600', 'Satış', -100000], ['601', 'Yurt Dışı Satış', -500000]]); let b = BUL(M.hazirla(m, { ay: 1 }, {}), 'kdv1'); assert.ok(b.kilit.some((x) => /stisna kapsam/.test(x)) && b.kilit.some((x) => /iadesi/.test(x)), 'istisna ve iade istenir');
  b = BUL(M.hazirla(m, { ay: 1 }, { 'kdv1.istisna': '500.000', 'kdv1.iade': '50.000' }), 'kdv1'); yakin(v(b, 'yeni'), 20000); assert.ok(b.fisler.some((f) => f.satirlar.some((x) => x.kod === '136' && x.borc === 50000))); assert.strictEqual(b.capraz.find((x) => /600/.test(x.ad)).durum, 'tamam');
  b = BUL(M.hazirla(m, { ay: 1 }, { 'kdv1.istisna': '400.000', 'kdv1.iade': '0' }), 'kdv1'); const c = b.capraz.find((x) => /600/.test(x.ad)); assert.strictEqual(c.durum, 'hata'); yakin(c.fark, -100000); assert.ok(BUL(M.hazirla(m, { ay: 1 }, { 'kdv1.istisna': '500.000', 'kdv1.iade': '80.000' }), 'kdv1').kilitli);
});
test('KDV-1: oran adı yoksa kırılım istenir, 391 ile tutmazsa kilitli; mahsup sonrası mizan reddedilir', () => {
  const m = miz([['102', 'B', 1000000], ['191', 'KDV', 10], ['391.01', 'Hesaplanan KDV', -21000], ['600', 'Satış', -110000]]); const g = { 'kdv1.m20': '100.000', 'kdv1.m10': '10.000', 'kdv1.m1': '0', 'kdv1.tevM': '0', 'kdv1.tevK': '0', 'kdv1.ilave': '0' }; assert.strictEqual(BUL(M.hazirla(m, { ay: 1 }, {}), 'kdv1').alanlar.filter((a) => a.eksik && a.zorunlu).length, 6);
  assert.ok(!BUL(M.hazirla(m, { ay: 1 }, g), 'kdv1').kilitli); assert.ok(BUL(M.hazirla(m, { ay: 1 }, { ...g, 'kdv1.m10': '5.000' }), 'kdv1').kilit.some((x) => /tutmuyor/.test(x))); assert.ok(BUL(M.hazirla(m, { ay: 1 }, { ...g, 'kdv1.m1': 'abc' }), 'kdv1').kilitli); assert.ok(BUL(M.hazirla(miz([['102', 'B', 5], ['600', 'S', -5]]), { ay: 1 }, {}), 'kdv1').kilit.some((x) => /mahsub/i.test(x)));
});
test('KDV-2: 360 alt hesabı + yurt dışı hizmet + ödeme şartlı 191', () => {
  const m = miz(MART); assert.ok(BUL(M.hazirla(m, { ay: 3 }, {}), 'kdv2').kilitli); const b = BUL(M.hazirla(m, { ay: 3 }, KDV2G), 'kdv2'); assert.ok(!b.kilitli, b.kilit.join()); yakin(b.sonuc.v, 4000); assert.ok(b.capraz.every((x) => x.durum === 'tamam')); assert.strictEqual(b.fisler.length, 2); assert.strictEqual(b.sure.son, '2026-04-27', '25 Nisan 2026 cumartesi');
  assert.ok(BUL(M.hazirla(m, { ay: 3 }, { ...KDV2G, 'kdv2.ydM': '30.000' }), 'kdv2').kilitli); assert.ok(BUL(M.hazirla(miz([['102', 'B', 1]]), { ay: 1 }, {}), 'kdv2').gerekmez);
});

title('MUHSGK');
test('bordro ve hizmet listesi istenir; 360/361/335 ile karşılaştırılır', () => {
  const m = miz(MART); const bos = BUL(M.hazirla(m, { ay: 3 }, {}), 'muhsgk'); assert.ok(bos.kilitli && bos.kilit.some((x) => /hizmet listesi/.test(x)) && bos.kilit.some((x) => /94\/5/.test(x)));
  const b = BUL(M.hazirla(m, { ay: 3 }, MUHG), 'muhsgk'); assert.ok(!b.kilitli, b.kilit.join()); yakin(v(b, 'kiraS'), 5000); yakin(v(b, 'vergi'), 11300); yakin(v(b, 'prim'), 35000); yakin(v(b, 'net'), 70000); assert.ok(b.capraz.every((x) => x.durum === 'tamam'), JSON.stringify(b.capraz)); assert.ok(BUL(M.hazirla(m, { ay: 3 }, { ...MUHG, 'muhsgk.hizmet': 'hayir' }), 'muhsgk').kilitli);
  assert.strictEqual(BUL(M.hazirla(m, { ay: 3 }, { ...MUHG, 'muhsgk.kira': '0' }), 'muhsgk').capraz[0].durum, 'hata'); assert.ok(!BUL(M.hazirla(m, { ay: 3 }, { 'muhsgk.calisan': '0', 'muhsgk.kira': '25.000', 'muhsgk.smk': '0', 'muhsgk.digerM': '0', 'muhsgk.digerS': '0' }), 'muhsgk').kilitli);
});

title('Geçici, kurumlar, gelir');
test('geçici: KKEG, binek %30, zarar sınırı, önceki dönem ve stopaj mahsubu; yalnız 193/360', () => {
  const m = kar(400000, [['950', 'KKEG', 10000], ['951', 'KKEG Karşılık', -10000], ['580', 'Geçmiş Yıl Zararları', 60000]]); const b = BUL(M.hazirla(m, { ay: 6 }, KAZ('gecici', { binek: '100.000', kkeg: '20.000', zarar: '60.000', onceki: '30.000', stopaj: '5.000' })), 'gecici'); assert.ok(!b.kilitli, b.kilit.join());
  yakin(v(b, 'mat'), 400000); yakin(v(b, 'nor'), 100000); yakin(v(b, 'asg'), 40000); yakin(b.sonuc.v, 65000); assert.strictEqual(b.sure.son, '2026-08-17'); assert.deepStrictEqual(b.fisler[0].satirlar.map((x) => x.kod), ['193', '360']); assert.ok(!b.fisler.some((f) => f.satirlar.some((x) => /^37[01]|691/.test(x.kod))));
  assert.ok(BUL(M.hazirla(m, { ay: 6 }, KAZ('gecici', { zarar: '' })), 'gecici').kilit.some((x) => /zarar/.test(x)), '580 varken mali zarar sorulur'); assert.ok(BUL(M.hazirla(m, { ay: 5 }, KAZ('gecici'), ['gecici']), 'gecici').kilitli); yakin(BUL(M.hazirla(m, { ay: 6, tur: 'sahis' }, KAZ('gecici')), 'gecici').sonuc.v, 410000 * 0.15);
});
test('dönem sonu kaydı yok, kapanmış mizan ya da 7/B bakiyesi → kilit', () => { assert.ok(BUL(M.hazirla(kar(1000), { ay: 3 }, KAZ('gecici', { donemSonu: 'hayir' })), 'gecici').kilitli); assert.ok(BUL(M.hazirla(miz([['102', 'B', 100], ['590', 'Net Kâr', -100]]), { ay: 12 }, KAZ('kurumlar')), 'kurumlar').kilit.some((x) => /kapanmış/i.test(x))); assert.ok(BUL(M.hazirla(kar(1000, [['791', 'İşçi', 50]]), { ay: 3 }, KAZ('gecici')), 'gecici').kilit.some((x) => /7\/B/.test(x))); });
test('kurumlar: %25, 691/370/371 kapanışı, 4. dönem geçici ve Nisan tahakkuku', () => {
  const m = kar(1000000, [['193', 'Peşin Vergi', 160000]]); const b = BUL(M.hazirla(m, { ay: 12 }, KAZ('kurumlar', { gecici3: '150.000', gecici4: '40.000', stopaj: '10.000' })), 'kurumlar'); assert.ok(!b.kilitli, b.kilit.join()); yakin(v(b, 'vergi'), 250000); yakin(b.sonuc.v, 50000); assert.strictEqual(b.sure.son, '2027-04-30');
  const net = {}; b.fisler.forEach((f) => f.satirlar.forEach((x) => { net[x.kod] = Math.round(((net[x.kod] || 0) + x.borc - x.alacak) * 100) / 100; })); ['370', '371', '690', '691', '692'].forEach((k) => assert.strictEqual(net[k], 0, `${k} kapanmalı`)); assert.strictEqual(net['590'], -750000); assert.strictEqual(net['360'], -50000); assert.strictEqual(net['193'], -200000); assert.strictEqual(b.capraz.find((x) => /193/.test(x.ad)).durum, 'tamam');
});
test('kurumlar: ihracat 5 puan, üretim 1 puan, finans %30, asgari %10, ilk 3 yıl, fazla ödeme 136', () => {
  const m = kar(1000000); const q = (o, p = {}) => BUL(M.hazirla(m, { ay: 12, sektor: 'uretim', ...p }, KAZ('kurumlar', o)), 'kurumlar'); yakin(v(q({ ihracat: '400.000', uretimK: '600.000' }), 'nor'), 250000 - 20000 - 6000); yakin(v(q({}, { sektor: 'finans' }), 'nor'), 300000);
  let b = q({ indirim: '1.000.000' }); yakin(v(b, 'nor'), 0); yakin(b.sonuc.v, 100000); assert.ok(b.uyarilar.some((x) => /Asgari/.test(x))); yakin(q({ indirim: '1.000.000', ilk3: 'evet' }).sonuc.v, 0); assert.ok(q({ ilk3: '' }).kilitli && q({ asgIst: '' }).kilitli);
  b = q({ gecici3: '300.000' }); assert.strictEqual(b.sonuc.ad, 'İade / mahsup'); yakin(b.sonuc.v, 50000); assert.ok(b.fisler.some((f) => f.satirlar.some((x) => x.kod === '136' && x.borc === 50000)));
});
test('zararda vergi yok; istisna zararı artırır, indirim artırmaz; fişler denk', () => { const m = miz([['102', 'B', 1], ['600', 'S', -100000], ['632', 'GYG', 300000]]); const b = BUL(M.hazirla(m, { ay: 12 }, KAZ('kurumlar', { istisna: '50.000', indirim: '70.000', zarar: '10' })), 'kurumlar'); yakin(v(b, 'mat'), 0); yakin(v(b, 'mz'), 250000); yakin(b.sonuc.v, 0); assert.ok(b.fisler.some((f) => f.satirlar.some((x) => x.kod === '591' && x.borc === 200000))); });
test('şahıs: ücret dışı tarife dilimleri ve 193 kapanışı; 691/370 yok', () => {
  [[190000, 28500], [400000, 70500], [1000000, 232500], [5300000, 1737500], [6300000, 2137500]].forEach(([a, x]) => yakin(M.tarifeDiger(a), x)); const b = BUL(M.hazirla(kar(1000000, [['193', 'Peşin', 100000]]), { ay: 12, tur: 'sahis' }, KAZ('gelir', { gecici3: '100.000' })), 'gelir'); yakin(b.sonuc.v, 132500); assert.strictEqual(b.sure.son, '2027-03-31'); assert.deepStrictEqual(b.fisler[0].satirlar.map((x) => x.kod), ['131', '193']);
});
test('inşaat: GVK 42 uyarısı; 2027: gelir vergisi 2027 tarifesiyle hesaplanır, uyarı yalnız tutarı işlenmeyen hadde kalır', () => {
  assert.ok(BUL(M.hazirla(kar(1000, [['170', 'Yıllara Yaygın', 100], ['350', 'Hakediş', -100]]), { ay: 12 }, KAZ('kurumlar')), 'kurumlar').uyarilar.some((x) => /GVK 42/.test(x)));
  // 2027 ücret dışı tarife (337 S.No. GVK GT): 240.000 × %15 + 260.000 × %20 + 500.000 × %27 = 223.000 TL (2026 tarifesiyle 232.500 TL)
  const r = M.hazirla(kar(1000000), { ay: 12, yil: 2027, tur: 'sahis' }, KAZ('gelir')); const g = BUL(r, 'gelir'); assert.deepStrictEqual(g.kilit, []); yakin(v(g, 'vergi'), 223000); yakin(g.sonuc.v, 223000); assert.ok(!g.uyarilar.some((x) => /işlenmedi|kesinleşmedi/.test(x)), 'binek ve demirbaş hadleri de işlendi');
  yakin(v(BUL(M.hazirla(kar(1000000), { ay: 12, yil: 2026, tur: 'sahis' }, KAZ('gelir')), 'gelir'), 'vergi'), 232500); [[240000, 36000], [500000, 88000], [1270000, 295900], [6700000, 2196400]].forEach(([m, x]) => yakin(M.tarifeDiger(m, MUH.hadDegeri('gv.tarife', '2027-12-31')), x));
  // Tutarı işlenmeyen 2027 hadleri kartı açık kalır; uyarı yalnız ilgili beyannamededir (KDV-1: iade alt sınırı)
  assert.ok(r.gelecekYil && r.hadler.bekliyor.length === 6); assert.ok(BUL(r, 'kdv1').uyarilar.some((x) => /^2027 için uygulamaya henüz işlenmedi: İndirimli oranda KDV iadesi alt sınırı\./.test(x))); assert.ok(r.beyan.filter((b) => b.id !== 'kdv1').every((b) => !b.uyarilar.some((x) => /işlenmedi|kesinleşmedi/.test(x))));
  yakin(v(BUL(M.hazirla(kar(1000000), { ay: 12, yil: 2027 }, KAZ('kurumlar', { uretimK: '1.000.000' })), 'kurumlar'), 'nor'), 125000);
});

title('Sektörel beyannameler');
test('damga, konaklama, turizm payı, BSMV, GEKAP, ÖTV: girdi yoksa kilit, varsa hesap', () => {
  const m = miz([['102', 'B', 5000], ['360.01', 'Konaklama Vergisi', -2000]]); const q = (id, g) => BUL(M.hazirla(m, { ay: 3 }, Object.fromEntries(Object.entries(g).map(([k, x]) => [`${id}.${k}`, x])), [id]), id); ['damga', 'konaklama', 'turizm', 'bsmv', 'gekap', 'otv'].forEach((id) => { const b = q(id, {}); assert.ok(b.kilitli && b.sonuc === null && !b.fisler.length, id); });
  yakin(q('damga', { sozlesme: '1.000.000', kira: '100.000', enBuyuk: 'hayir' }).sonuc.v, 9669); assert.ok(q('damga', { sozlesme: '1', kira: '0', enBuyuk: 'evet' }).kilitli); const k = q('konaklama', { matrah: '200.000' }); yakin(k.sonuc.v, 2000); assert.strictEqual(k.capraz[0].durum, 'tamam');
  yakin(q('turizm', { matrah: '1.000.000', tesis: 'konaklama', tesvik: 'hayir' }).sonuc.v, 7500); yakin(q('turizm', { matrah: '1.000.000', tesis: 'acente', tesvik: 'hayir' }).sonuc.v, 750); yakin(q('bsmv', { matrah: '10.000' }).sonuc.v, 500);
  const g = q('gekap', { kalem: 'Plastik; 1.250; 2,5\nKâğıt; 100; 1,125' }); yakin(g.sonuc.v, 3237.5); assert.strictEqual(g.sure.son, '2026-04-30'); assert.ok(q('gekap', { kalem: 'Plastik 1250' }).kilitli); yakin(q('otv', { kalem: 'Araç; 500.000; 0,8' }).sonuc.v, 400000);
});

title('Fiş kilidi ve çalışma kâğıdı');
test('denk olmayan ya da negatif fiş üretilemez; üretilen bütün fişler Borç = Alacak', () => {
  assert.throws(() => M.fis('x', [['B', '100', 'K', 10], ['A', '102', 'B', 9]]), /Borç ≠ Alacak/); assert.throws(() => M.fis('x', [['B', '100', 'K', -10], ['A', '102', 'B', -10]]), /negatif/); const r = M.hazirla(miz(MART), { ay: 12 }, { 'kdv1.kdv2Odendi': 'evet', ...KDV2G, ...MUHG, ...KAZ('gecici'), ...KAZ('kurumlar', { gecici3: '33.333,33', stopaj: '1.500' }) }); assert.ok(r.fisler.length >= 12); r.fisler.forEach((f) => assert.ok(SEK.denge(f.satirlar).denk, f.ad));
});
test('.xlsx: formüller canlı, mizana SUMIFS ile bağlı; kilitli satır "EKSİK BİLGİ"', async () => {
  const g = { 'kdv1.kdv2Odendi': 'evet', ...KDV2G, ...MUHG, ...KAZ('gecici') }; const r = M.hazirla(miz(MART), { ay: 3 }, g); const wb = XY.kitap(ExcelJS, M.excelBelge(r, XY)); const ad = wb.worksheets.map((w) => w.name); ['Özet', 'KDV-1', 'KDV-2', 'MUHSGK', 'Geçici Vergi', 'GEKAP', 'Fişler', 'Çapraz Kontrol', 'BDP Rehberi', 'Mizan'].forEach((x) => assert.ok(ad.includes(x), x));
  const f = []; wb.eachSheet((w) => w.eachRow((s) => s.eachCell((c) => { if (c.value && c.value.formula) f.push([w.name, c.value.formula]); }))); assert.ok(f.some(([s, x]) => s === 'KDV-1' && /SUMIFS\(Mizan!/.test(x))); assert.ok(f.some(([s, x]) => s === 'Geçici Vergi' && /MAX/.test(x))); f.forEach(([, x]) => assert.ok(!/[{}[\]]|undefined|NaN/.test(x), x)); let eksik = 0; wb.getWorksheet('GEKAP').eachRow((s) => s.eachCell((c) => { if (c.value === 'EKSİK BİLGİ') eksik++; })); assert.ok(eksik);
  const u = await XY.oku(ExcelJS, await XY.yaz(ExcelJS, M.excelBelge(r, XY))); assert.ok(u.some((s) => s.ad === 'Mizan'));
});
test('kilitli beyannamede rapor ve rehber tutarı boş kalır, tahmin yazılmaz', () => { const r = M.hazirla(miz(MART), { ay: 3 }, {}); r.beyan.filter((b) => b.kilitli).forEach((b) => { assert.strictEqual(b.sonuc, null, b.id); assert.strictEqual(b.fisler.length, 0, b.id); }); assert.ok(BUL(r, 'muhsgk').rehber.some((x) => x.v === null)); assert.strictEqual(v(BUL(r, 'gecici'), 'ode'), null); });

title('MUHSGK ↔ damga çapraz kontrolü');
const dam = (l, ek = {}, sec = [], haric = []) => { const r = M.hazirla(miz([...MART.filter((x) => !/^360\.0[12]/.test(x[0])), ...l]), { ay: 3, sektor: 'yazilim' }, { ...MUHG, ...ek }, sec, haric); return { r, st: r.capraz.find((c) => c.ad === 'MUHSGK stopaj ↔ 360 stopaj'), dt: r.capraz.find((c) => /^Toplam damga/.test(c.ad)) }; };
const GV = ['360.01', 'Ücret Gelir Vergisi Stopajı', -6000];
test('ücret damgası "360 Damga Vergisi"nde: stopaj damgasız, toplam damga ayrı karşılaştırılır; ikisi de uyumlu', () => { const { st, dt } = dam([GV, ['360.02', 'Damga Vergisi', -300]], {}, [], ['damga']); assert.deepStrictEqual([st.beyan, st.mizan, st.durum], [11000, 11000, 'tamam']); assert.deepStrictEqual([dt.beyan, dt.mizan, dt.durum], [300, 300, 'tamam']); const o = dam([GV, ['360.02', 'Damga Vergisi', -300]]).dt; assert.deepStrictEqual([o.beyan, o.durum], [300, 'bilgi'], 'kendiliğinden açılan boş damga beyannamesi sonucu bekletmez'); });
test('ücret damgası 360 stopaj içindeyse fark tam damga kadardır → bilgi, hata değil', () => { [['360.01', 'Ücret Stopajı', -6300], ['360.01', 'Gelir ve Damga Vergisi', -6300]].forEach((h) => { const { st, dt, r } = dam([h]); assert.strictEqual(st.durum, 'bilgi', h[1]); assert.ok(/300,00/.test(st.aciklama)); assert.strictEqual(dt.durum, 'bilgi'); assert.ok(JSON.stringify(M.excelBelge(r, XY)).includes('Uyumlu (bilgi)')); }); assert.ok(src('renderer/beyanname.js').includes("bilgi: '✓ Uyumlu (bilgi)'")); });
test('Damga beyannamesi + MUHSGK damgası toplanır; doldurulmadan sıfır sayılmaz', () => { const l = [GV, ['360.02', 'Damga Vergisi', -9969]]; const g = { 'damga.sozlesme': '1.000.000', 'damga.kira': '100.000', 'damga.enBuyuk': 'hayir' }; let x = dam(l, g, ['damga']); assert.deepStrictEqual([x.dt.beyan, x.dt.mizan, x.dt.durum], [9969, 9969, 'tamam']); x = dam(l, {}, ['damga']); assert.deepStrictEqual([x.dt.beyan, x.dt.durum], [null, 'eksik']); assert.ok(/9\.669,00/.test(x.dt.aciklama)); x = dam(l, {}, [], ['damga']); assert.strictEqual(x.dt.durum, 'hata'); assert.ok(/katalogdan Damga/.test(x.dt.aciklama)); assert.strictEqual(dam([GV, ['360.02', 'Damga Vergisi', -300]], { 'muhsgk.dv': '' }).dt.durum, 'eksik'); });
test('gerçek farklar gizlenmez: damga iki hesapta, fark damgaya eşit değil, damga hiç kayıtlı değil', () => { const x = dam([['360.01', 'Ücret Stopajı', -6300], ['360.02', 'Damga Vergisi', -300]]); assert.strictEqual(x.st.durum, 'hata'); assert.ok(/iki kez/.test(x.st.aciklama)); assert.strictEqual(dam([['360.01', 'Ücret Stopajı', -6300], ['360.02', 'Ücret Damga Vergisi', -300]]).st.durum, 'hata'); assert.strictEqual(dam([['360.01', 'Ücret Stopajı', -6450]]).st.durum, 'hata'); const y = dam([GV]); assert.deepStrictEqual([y.st.durum, y.dt.durum], ['tamam', 'hata']); });

title('Grafikli / çizimli .xlsx');
const veri = (f) => new Uint8Array(fs.readFileSync(path.join(__dirname, 'veri', f)));
test('openpyxl dosyaları (grafik, yorum, grafik sayfası, tablo, köprü) exceljs reddetse de okunur', async () => {
  for (const f of ['openpyxl_grafik.xlsx', 'openpyxl_tablo.xlsx']) { const u = veri(f); const once = Buffer.from(u); await assert.rejects(new ExcelJS.Workbook().xlsx.load(u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength)), f); const s = await XY.oku(ExcelJS, u); assert.ok(once.equals(Buffer.from(u)), 'asıl veri değişmez'); assert.strictEqual(s[0].ad, 'Mizan'); assert.deepStrictEqual(s[0].satirlar[1].slice(0, 4), ['100', 'Kasa & "Şube" <1>', 1500.5, 0]); const m = M.oku(s[0].satirlar.slice(0, 4), f); assert.deepStrictEqual(m.hesaplar.map((x) => [x.kod, x.bak]), [['100', 1500.5], ['120.10', 250], ['500', -1750.5]]); }
  const g = (await XY.oku(ExcelJS, veri('openpyxl_grafik.xlsx')))[0].satirlar; assert.ok(g[0][5] instanceof Date && g[0][5].toISOString().startsWith('2026-03-31')); assert.strictEqual((await XY.oku(ExcelJS, veri('openpyxl_tablo.xlsx')))[1].ad, 'İkinci');
});
test('yedek okuyucu bozuk dosyayı kabul etmez; açılan boyut başlık yalan söylese de sınırlı', async () => {
  const u = veri('openpyxl_grafik.xlsx'); const d = new DataView(u.buffer, u.byteOffset, u.byteLength); for (let i = u.length - 46; i >= 0; i--) if (d.getUint32(i, true) === 0x02014b50) d.setUint32(i + 24, 1, true); const eski = XY.MAX.acik; XY.MAX.acik = 1000; try { await assert.rejects(XY.oku(ExcelJS, u), /açılamadı/); } finally { XY.MAX.acik = eski; }
  const b = veri('openpyxl_grafik.xlsx'); b.fill(0, 30, 4000); await assert.rejects(XY.oku(ExcelJS, b), /açılamadı/);
});

title('Yardımcı fişler: serbest meslek tahakkuku ve damga ödemesi');
const fisi = (b, ad) => b.fisler.filter((f) => f.ad === ad); const ozetF = (f) => f.satirlar.map((x) => [x.kod, x.borc, x.alacak]); const SMF = 'Serbest meslek tahakkuku (kayıtlı değilse)'; const DOF = 'Damga vergisi ödemesi';
const SMV = [['102', 'Bankalar', 1000000], ['360.03', 'Kira Stopajı', -5000]]; const mu = (smk, id = 'muhsgk') => BUL(M.hazirla(miz(SMV), { ay: 3, sektor: 'yazilim' }, { ...MUHG, 'muhsgk.smk': smk }, [id]), id);
test('SMM: 770 brüt / 360 %20 stopaj / 320 net, ay sonu tarihli; KDV uydurulmaz, notta hatırlatılır', () => {
  const b = mu('10.000'); assert.ok(!b.kilitli, b.kilit.join()); const [f, ...fazla] = fisi(b, SMF); assert.strictEqual(fazla.length, 0); assert.strictEqual(f.tarih, '2026-03-31'); assert.deepStrictEqual(ozetF(f), [['770', 10000, 0], ['360', 0, 2000], ['320', 0, 8000]]); assert.ok(f.satirlar.some((x) => x.not === 'KDV hariçtir; makbuzdaki KDV (genellikle %20, bazı hizmetlerde %10) ayrıca 191 (B) / 320 (A) olarak eklenir')); assert.ok(!f.satirlar.some((x) => x.kod.startsWith('191')));
  ['0,01', '0,03', '333,33', '12.345,67', '999.999,99'].forEach((t) => fisi(mu(t), SMF).forEach((x) => assert.ok(SEK.denge(x.satirlar).denk, t)));
});
test('SMM 0, boş ya da kilitli beyannamede fiş yok; MUHSGK2 serbest meslek fişi üretmez', () => { assert.strictEqual(fisi(mu('0'), SMF).length, 0); const k = mu(''); assert.ok(k.kilitli && !k.fisler.length); const g = Object.fromEntries(Object.entries(MUHG).map(([a, x]) => [a.replace('muhsgk.', 'muhsgk2.'), x])); const b = BUL(M.hazirla(miz(SMV), { ay: 3 }, { ...g, 'muhsgk2.smk': '10.000' }, ['muhsgk2']), 'muhsgk2'); assert.ok(!b.kilitli && !fisi(b, SMF).length); });
const dv = (g, ay = 3, id = 'damga') => BUL(M.hazirla(miz(SMV), { ay, sektor: 'yazilim' }, Object.fromEntries(Object.entries(g).map(([a, x]) => [`${id}.${a}`, x])), [id]), id);
test('damga ödemesi: 360 / 102, kaydırılmış son gün; sürekli ve münferit', () => {
  let b = dv({ sozlesme: '1.000.000', kira: '100.000', enBuyuk: 'hayir' }); let f = fisi(b, DOF); assert.strictEqual(f.length, 1); assert.deepStrictEqual(ozetF(f[0]), [['360', 9669, 0], ['102', 0, 9669]]); assert.strictEqual(b.sure.yasal, '2026-04-26', 'pazar'); assert.strictEqual(f[0].tarih, '2026-04-27');
  b = dv({ tarih: '03.04.2026', tur: 'kira', tutar: '1.234.567' }, 4, 'damgaM'); f = fisi(b, DOF); assert.strictEqual(f.length, 1); assert.strictEqual(b.sure.yasal, '2026-04-18', 'cumartesi'); assert.strictEqual(f[0].tarih, '2026-04-20'); assert.deepStrictEqual(ozetF(f[0]), [['360', 2333.33, 0], ['102', 0, 2333.33]]); b.fisler.forEach((x) => assert.ok(SEK.denge(x.satirlar).denk));
});
test('damga 0, eksik ya da kilitliyse ödeme fişi yok', () => { [dv({ sozlesme: '0', kira: '0', enBuyuk: 'hayir' }), dv({ sozlesme: '1.000', enBuyuk: 'hayir' }), dv({ sozlesme: '1.000', kira: '0', enBuyuk: 'evet' }), dv({ tarih: '03.04.2026', tur: 'kira', tutar: '0' }, 4, 'damgaM')].forEach((b) => assert.strictEqual(b.fisler.length, 0)); });
test('yeni fişler çalışma kâğıdının Fişler sayfasında, tarih ve notuyla; toplam denk', async () => {
  const r = M.hazirla(miz(SMV), { ay: 3, sektor: 'yazilim' }, { ...MUHG, 'muhsgk.smk': '10.000', 'damga.sozlesme': '1.000.000', 'damga.kira': '0', 'damga.enBuyuk': 'hayir' }, ['damga']); const s = (await XY.oku(ExcelJS, await XY.yaz(ExcelJS, M.excelBelge(r, XY)))).find((x) => x.ad === 'Fişler').satirlar; const al = (ad) => s.filter((x) => String(x[0]).endsWith(ad)); assert.deepStrictEqual(al(SMF).map((x) => [x[1], x[3], x[4]]), [['770', 10000, null], ['360', null, 2000], ['320', null, 8000]]); assert.ok(/^2026-03-31 · KDV hariçtir/.test(al(SMF)[0][5])); assert.deepStrictEqual(al(DOF).map((x) => [x[1], x[3], x[4], x[5]]), [['360', 9480, null, '2026-04-27'], ['102', null, 9480, '2026-04-27']]); assert.ok(s.some((x) => x.includes('DENK'))); const ui = src('renderer/beyanname.js'); assert.ok(ui.includes('TB.fis(f, true), ...f.satirlar.filter((x) => x.not)') && ui.includes("t.className = 'fis'") && src('index.html').includes('table.fis { break-inside: avoid; }'), 'önizlemede not kesilmez, PDF fişi bölünmez');
});

test('enerji: RES/GES\'te ÖTV önerilmez, sektör notları gelir; Elektrik ve Havagazı Tüketim Vergisi %1 / %5, izleyen ayın 20\'si, fiş denk', () => {
  const m = miz([['102', 'B', 1000000], ['360.09', 'Elektrik Tüketim Vergisi', -5000], ['600', 'Elektrik Satışı', -995000]]);
  assert.ok(M.aktifler(m, { sektor: 'enerji', ay: 3 }).includes('etv')); const r = M.hazirla(m, { ay: 3, yil: 2026, sektor: 'enerji' }, { 'etv.matrah': '100.000', 'etv.tur': 'diger' }, ['etv', 'notlar']); const b = BUL(r, 'etv');
  assert.ok(!b.kilitli, b.kilit.join()); yakin(b.sonuc.v, 5000); assert.ok(/20/.test(JSON.stringify(b.sonGun || b.tarih || b)), 'son gün'); b.fisler.forEach((f) => yakin(f.satirlar.reduce((t, x) => t + x.borc - x.alacak, 0), 0));
  yakin(BUL(M.hazirla(m, { ay: 3, sektor: 'enerji' }, { 'etv.matrah': '100.000', 'etv.tur': 'sanayi' }, ['etv']), 'etv').sonuc.v, 1000); assert.ok(BUL(M.hazirla(m, { ay: 3, sektor: 'enerji' }, { 'etv.matrah': '100.000' }, ['etv']), 'etv').kilitli, 'tür seçilmeden tutar yok');
  const n = JSON.stringify(BUL(r, 'notlar')); assert.ok(/hidrolik/.test(n) && /TEİAŞ/.test(n)); assert.ok(!/hidrolik/.test(JSON.stringify(BUL(M.hazirla(m, { ay: 3, sektor: 'uretim' }, {}, ['notlar']), 'notlar'))));
});

(async () => {
  for (const [n, f] of queue) { if (!f) { console.log(`\n${n}`); continue; } try { await f(); passed++; console.log(`  ✓ ${n}`); } catch (e) { failed++; console.log(`  ✗ ${n}\n    ${e && e.stack}`); } }
  console.log(`\n${passed} geçti, ${failed} başarısız`); process.exit(failed ? 1 : 0);
})();
