'use strict';
// Alacak / borç yaşlandırma (renderer/yaslandirma.js): başlık tanıma, kapama (belge no → ilk giren ilk çıkar), dilimler, denetim kilidi, Excel, nakit planına aktarım ve ekran.
const { test } = require('node:test'); const assert = require('node:assert/strict'); const fs = require('node:fs'); const path = require('node:path'); const ExcelJS = require('exceljs');
const Y = require('../renderer/yaslandirma.js'); const N = require('../renderer/nakit.js'); const XY = require('../renderer/xlsx_yaz.js'); const KOMUT = require('../renderer/sesli_komut.js');
const { sayfaAc, src } = require('./sahte_sayfa'); const kok = path.join(__dirname, '..'); const kr = (x) => Math.round(x * 100); const RAPOR = '2026-12-29';
const bekle = async (h, ms = 1500) => { for (let t = 0; t < ms; t += 25) { await h.tik(); h.ilerlet(25); } return h.toast(); };
const dosya = (ad, metin) => ({ name: ad, size: metin.length, arrayBuffer: async () => new Uint8Array(Buffer.from(metin)).buffer });
const sec = async (h, kutu, n, f) => { const i = h.el(kutu).querySelectorAll('input').filter((x) => x.type === 'file')[n]; i.files = [f]; i.ates('change'); for (let k = 0; k < 12; k++) await h.tik(); };
const alan = (k, ad) => k.querySelectorAll('label').find((l) => l.textContent.startsWith(ad)).querySelector('input, select, textarea'); const yaz = (h, e, v) => { e.value = v; e.ates('change'); h.ilerlet(5); };
const BAS = ['Cari Adı', 'Tarih', 'Vade Tarihi', 'Belge No', 'Borç', 'Alacak'];
const CARI = [BAS,
  ['Kaya Tekstil', '01.10.2026', '31.10.2026', 'A1', '100.000,00', ''], ['Kaya Tekstil', '15.11.2026', '15.12.2026', 'A2', '50.000,00', ''], ['Kaya Tekstil', '20.11.2026', '', '', '', '60.000,00'],
  ['Demir Büfe', '01.06.2026', '01.07.2026', 'B1', '20.000', ''], ['Demir Büfe', '05.12.2026', '04.01.2027', 'B2', '30.000', ''], ['Demir Büfe', '10.12.2026', '', 'b-2', '', '10.000'],
  ['Avans A.Ş.', '01.12.2026', '', '', '', '5.000'], ['Toplam', '', '', '', '200.000', '75.000']];
const csv = (l) => l.map((r) => r.join(';')).join('\n');

/* ================= 1) Okuma ================= */
test('Başlık tanıma: "Vade Tarihi" belge tarihi sanılmaz, "Borç Bakiye" borç sanılmaz; kalan ve tutar sütunları tanınır; tarih ya da tutar yoksa dosya okunmaz', () => {
  const m = (...b) => { const r = Y.basliklar([b]); return r ? r.m : null; };
  assert.deepEqual(m(...BAS), { cari: 0, tarih: 1, vade: 2, belge: 3, borc: 4, alacak: 5 }); assert.deepEqual(m('Vade Tarihi', 'Belge Tarihi', 'Müşteri Kodu', 'Müşteri', 'Fatura No', 'Tutar'), { vade: 0, tarih: 1, kod: 2, cari: 3, belge: 4, tutar: 5 });
  assert.deepEqual(m('Hesap Kodu', 'Hesap Adı', 'Tarih', 'Borç', 'Alacak', 'Borç Bakiye', 'Alacak Bakiye', 'Açıklama'), { kod: 0, cari: 1, tarih: 2, borc: 3, alacak: 4, aciklama: 7 }); assert.deepEqual(m('Unvan', 'Fatura Tarihi', 'Vade', 'Fatura Tutarı', 'Kalan Tutar'), { cari: 0, tarih: 1, vade: 2, tutar: 3, kalan: 4 });
  assert.deepEqual(m('CUSTOMER', 'DATE', 'DUE DATE', 'AMOUNT'), { cari: 0, tarih: 1, vade: 2, tutar: 3 }); assert.equal(m('Cari', 'Borç', 'Alacak'), null, 'tarih yok'); assert.equal(m('Cari', 'Tarih', 'Borç'), null, 'tek taraf yetmez'); assert.equal(m('a', 'b'), null);
  // Başlık ilk satırda olmayabilir: en çok başlığı tanınan satır alınır
  const r = Y.basliklar([['ABC Ltd. Cari Hesap Ekstresi'], [], BAS, ['Kaya', '01.10.2026', '', 'A1', 5, 0]]); assert.equal(r.i, 2);
  assert.throws(() => Y.oku([['x', 'y'], [1, 2]], 'kotu.csv'), /kotu\.csv: başlık satırı bulunamadı/); assert.throws(() => Y.oku([BAS], 'bos.csv'), /tutarı olan satır bulunamadı/);
});
test('Satır okuma: toplam satırı alınmaz; tarih biçimleri okunur; belge tarihi okunamayan satır tahminle yaşlandırılmaz, dosya reddedilir', () => {
  const v = Y.oku(CARI, 'cari.xlsx'); assert.equal(v.kayitlar.length, 7, 'toplam satırı yok'); assert.deepEqual([v.vadeVar, v.kalanVar, v.uyari], [true, false, []]);
  assert.deepEqual(v.kayitlar[0], { no: 2, cari: 'Kaya Tekstil', tarih: '2026-10-01', vade: '2026-10-31', belge: 'A1', borc: 10000000, alacak: 0, kalan: null }); assert.deepEqual([v.kayitlar[2].vade, v.kayitlar[2].alacak], ['', 6000000]);
  const d = Y.oku([BAS, ['K', new Date(Date.UTC(2026, 9, 1)), '2026-10-31', 7, 5, 0], ['K', '2026-10-02 14:30', '1/11/2026', 'B', -3, 0]], 'x'); assert.deepEqual(d.kayitlar.map((x) => [x.tarih, x.vade, x.belge, x.borc, x.alacak]), [['2026-10-01', '2026-10-31', '7', 500, 0], ['2026-10-02', '2026-11-01', 'B', 0, 300]], 'Excel tarihi, saatli tarih, eksi borç alacağa geçer');
  assert.throws(() => Y.oku([BAS, ['K', '31.02.2026', '', 'A', 5, 0], ['K', '', '', 'B', 5, 0], ['K', 'ocak', '', 'C', 5, 0], ['K', '01.03.2026', '', 'D', 5, 0]], 'bozuk.csv'), /bozuk\.csv: 3 satırda belge tarihi okunamadı \(satır 2, 3, 4\)\..*tahminle hesaplanmaz/);
  const u = Y.oku([['Tarih', 'Borç', 'Alacak'], ['01.10.2026', 'abc', 0], ['02.10.2026', 10, 0]], 'x'); assert.equal(u.kayitlar.length, 1); assert.match(u.uyari.join(' '), /1 hücrede tutar okunamadı/); assert.match(u.uyari.join(' '), /bütün satırlar tek cari sayıldı/); assert.equal(u.kayitlar[0].cari, 'Cari belirtilmemiş');
  const cok = [BAS]; for (let i = 0; i < Y.EN_COK + 1; i++) cok.push(['K', '01.10.2026', '', '', 1, 0]); assert.throws(() => Y.oku(cok, 'buyuk'), /en çok 20\.000 satır/);
});

/* ================= 2) Kapama ve dilimler ================= */
test('Kapama: ödeme önce aynı belge numarasına, sonra en eski belgeye düşer; fazla ödeme yaşlandırılmaz; dilimler ve ağırlıklı gecikme kuruşu kuruşuna doğrudur', () => {
  const r = Y.yaslandir(Y.oku(CARI, 'cari.xlsx'), { yon: 'alacak', vadeGun: 30, rapor: RAPOR }); const c = Object.fromEntries(r.cariler.map((x) => [x.ad, x]));
  // Kaya: A1 100.000 (vade 31.10) − 60.000 belgesiz ödeme = 40.000 → 59 gün; A2 50.000 (vade 15.12) → 14 gün
  assert.deepEqual([c['Kaya Tekstil'].dilim, c['Kaya Tekstil'].toplam, c['Kaya Tekstil'].gecikmis, c['Kaya Tekstil'].enEski, c['Kaya Tekstil'].ortGun, c['Kaya Tekstil'].adet], [{ vadesiz: 0, g30: 50000, g60: 40000, g90: 0, g180: 0, g181: 0 }, 90000, 90000, 59, Math.round((40000 * 59 + 50000 * 14) / 90000), 2]);
  // Demir: 10.000 ödeme belge no ile (yazım farkı: "b-2") B2'yi kapatır, en eski B1'e düşmez: B1 20.000 → 181 gün, B2 20.000 vadesi gelmemiş
  assert.deepEqual([c['Demir Büfe'].dilim, c['Demir Büfe'].toplam, c['Demir Büfe'].gecikmis, c['Demir Büfe'].enEski], [{ vadesiz: 20000, g30: 0, g60: 0, g90: 0, g180: 0, g181: 20000 }, 40000, 20000, 181]);
  assert.deepEqual([c['Avans A.Ş.'].toplam, c['Avans A.Ş.'].fazla, c['Avans A.Ş.'].adet], [0, 5000, 0]); assert.deepEqual(r.cariler.map((x) => x.ad), ['Demir Büfe', 'Kaya Tekstil', 'Avans A.Ş.'], 'sıra: gecikmiş tutar × gün');
  assert.deepEqual(r.ozet, { yon: 'alacak', rapor: RAPOR, vadeGun: 30, toplam: 130000, vadesiz: 20000, gecikmis: 110000, gecikmisOran: 110000 / 130000, eski: 20000, fazla: 5000, cari: 2, belge: 4, ortGun: Math.round((40000 * 59 + 50000 * 14 + 20000 * 181) / 110000), ilk5Oran: 1 });
  assert.deepEqual(r.toplam, { vadesiz: 20000, g30: 50000, g60: 40000, g90: 0, g180: 0, g181: 20000 }); assert.deepEqual(r.acik.map((x) => [x.cari, x.belge, x.kalan, x.gun, x.dilim]), [['Demir Büfe', 'B1', 20000, 181, 'g181'], ['Kaya Tekstil', 'A1', 40000, 59, 'g60'], ['Kaya Tekstil', 'A2', 50000, 14, 'g30'], ['Demir Büfe', 'B2', 20000, -6, 'vadesiz']]);
  // Denetim: dilimler = açık belgeler = belgeler − ödemeler + fazla ödeme
  const top = (o) => Object.values(o).reduce((t, x) => t + kr(x), 0); assert.equal(top(r.toplam), kr(r.ozet.toplam)); assert.equal(kr(r.ozet.toplam), kr(200000) - kr(75000) + kr(r.ozet.fazla)); assert.equal(r.acik.reduce((t, x) => t + kr(x.kalan), 0), kr(r.ozet.toplam));
  assert.match(r.uyari.join(' '), /5\.000,00 TL fazla tahsilat \/ alınan avans belgeyle eşleşmedi/); assert.deepEqual(Y.oncelik(r).map((x) => x.ad), ['Demir Büfe', 'Kaya Tekstil']);
});
test('Dilim sınırları: vade günü ve öncesi "vadesi gelmemiş"; 1, 30, 31, 60, 61, 90, 91, 180 ve 181. gün doğru dilime düşer; vade sütunu yoksa belge tarihi + gün', () => {
  const gun = [0, -5, 1, 30, 31, 60, 61, 90, 91, 180, 181, 400]; const ek = (n) => new Date(Date.parse(`${RAPOR}T00:00:00Z`) - n * 86400000).toISOString().slice(0, 10);
  const v = Y.oku([BAS, ...gun.map((g, i) => ['K', ek(g + 10), ek(g), `F${i}`, 100, 0])], 'x'); const r = Y.yaslandir(v, { rapor: RAPOR }); const d = Object.fromEntries(r.acik.map((x) => [x.gun, x.dilim]));
  assert.deepEqual(gun.map((g) => d[g]), ['vadesiz', 'vadesiz', 'g30', 'g30', 'g60', 'g60', 'g90', 'g90', 'g180', 'g180', 'g181', 'g181']); assert.deepEqual(r.toplam, { vadesiz: 200, g30: 200, g60: 200, g90: 200, g180: 200, g181: 200 }); assert.equal(r.ozet.eski, 400, '90 günü aşan: 91–180 ve 180+');
  assert.deepEqual(Y.DILIM.map((x) => x[1]), ['Vadesi gelmemiş', '1–30 gün', '31–60 gün', '61–90 gün', '91–180 gün', '180+ gün']); assert.equal(Y.dilimAdi('g60'), '31–60 gün');
  // Vade sütunu yok: belge tarihi + vade günü; hücresi boş olan satırda da aynı kural
  const s = Y.oku([['Cari', 'Tarih', 'Borç', 'Alacak'], ['K', '01.12.2026', 100, 0]], 'x'); const a = Y.yaslandir(s, { vadeGun: 30, rapor: RAPOR }); assert.deepEqual([a.acik[0].vade, a.acik[0].gun, a.acik[0].dilim], ['2026-12-31', -2, 'vadesiz']); assert.match(a.uyari.join(' '), /vade sütunu yok: vade, belge tarihi \+ 30 gün alındı/);
  const b = Y.yaslandir(s, { vadeGun: 0, rapor: RAPOR }); assert.deepEqual([b.acik[0].vade, b.acik[0].gun, b.acik[0].dilim], ['2026-12-01', 28, 'g30']); assert.equal(Y.yaslandir(Y.oku([BAS, ['K', '01.12.2026', '', 'A', 100, 0]], 'x'), { vadeGun: 10, rapor: RAPOR }).acik[0].vade, '2026-12-11');
  assert.throws(() => Y.yaslandir(s, { vadeGun: 400, rapor: RAPOR }), /0 ile 365/); assert.throws(() => Y.yaslandir(s, { vadeGun: 1.5, rapor: RAPOR }), /0 ile 365/); assert.throws(() => Y.yaslandir(s, { rapor: '29.12.2026' }), /Rapor tarihini/); assert.throws(() => Y.yaslandir(s, { rapor: '2026-02-30' }), /Rapor tarihini/); assert.throws(() => Y.yaslandir(s, { yon: 'uydurma', rapor: RAPOR }), /Yön/);
  assert.match(Y.yaslandir(Y.oku([BAS, ['K', '05.01.2027', '', 'A', 100, 0]], 'x'), { rapor: RAPOR }).uyari.join(' '), /1 açık belgenin tarihi rapor tarihinden sonra/);
});
test('Borç yönü, açık kalem listesi ve tek tutar sütunu: satıcıda belge alacak, ödeme borçtur; "Kalan" sütunu doğrudan açıktır; eksi tutar ödemedir', () => {
  const sat = Y.oku([BAS, ['ABC Ltd', '01.11.2026', '01.12.2026', 'S1', '', '80.000'], ['ABC Ltd', '10.11.2026', '', '', '30.000', ''], ['XYZ', '20.12.2026', '19.01.2027', 'S2', '', '5.000']], 'satici'); const r = Y.yaslandir(sat, { yon: 'borc', rapor: RAPOR });
  assert.deepEqual(r.acik.map((x) => [x.cari, x.kalan, x.gun]), [['ABC Ltd', 50000, 28], ['XYZ', 5000, -21]]); assert.equal(r.ozet.toplam, 55000); const ters = Y.yaslandir(sat, { yon: 'alacak', rapor: RAPOR }); assert.equal(ters.ozet.toplam, 0); assert.equal(ters.ozet.fazla, 55000, 'yön yanlış seçilirse hepsi fazla ödeme görünür ve uyarılır');
  const acik = Y.oku([['Müşteri', 'Fatura Tarihi', 'Vade', 'Fatura No', 'Fatura Tutarı', 'Kalan Tutar'], ['Kaya', '01.10.2026', '31.10.2026', 'A1', '100.000', '40.000'], ['Kaya', '01.11.2026', '01.12.2026', 'A2', '50.000', ''], ['Kaya', '05.11.2026', '05.12.2026', 'A3', '20.000', '0'], ['Demir', '01.12.2026', '31.12.2026', 'B1', '10.000', '-2.500']], 'acik'); assert.equal(acik.kalanVar, true);
  const k = Y.yaslandir(acik, { rapor: RAPOR }); assert.deepEqual(k.acik.map((x) => [x.belge, x.tutar, x.kalan, x.dilim]), [['A1', 40000, 40000, 'g60']], 'kapalı kalem (boş ya da 0) girmez'); assert.deepEqual([k.ozet.toplam, k.ozet.fazla], [40000, 2500]);
  const tek = Y.yaslandir(Y.oku([['Cari', 'Tarih', 'Tutar'], ['K', '01.10.2026', '1.000,50'], ['K', '15.10.2026', '-400,25'], ['K', '01.11.2026', '(100)']], 'tek'), { vadeGun: 0, rapor: RAPOR }); assert.deepEqual([tek.ozet.toplam, tek.acik[0].kalan, tek.acik[0].gun], [500.25, 500.25, 89], 'kuruş kaybı yok');
  // Ödeme belgeden önce gelmiş olsa da (avans) sonraki belgeye düşer; kuruşlu büyük tutarlarda denetim tutar
  const avans = Y.yaslandir(Y.oku([BAS, ['K', '01.09.2026', '', '', 0, '333.333,33'], ['K', '01.10.2026', '31.10.2026', 'A', '1.000.000,01', 0], ['K', '01.11.2026', '01.12.2026', 'B', '0,02', 0]], 'x'), { rapor: RAPOR }); assert.deepEqual(avans.acik.map((x) => kr(x.kalan)), [66666668, 2]); assert.equal(kr(avans.ozet.toplam), 66666670);
});

/* ================= 3) Çıktılar ================= */
test('Excel: cari satırında toplam ve gecikmiş formüldür; açık belgeler ve özet sayfaları eksiksizdir; dosya gerçekten yazılır ve geri okunur', async () => {
  const r = Y.yaslandir(Y.oku(CARI, 'cari.xlsx'), { rapor: RAPOR }); const b = Y.excelBelge(r); assert.equal(b.ad, 'Yaşlandırma Alacak 2026-12-29'); assert.deepEqual(b.sayfalar.map((s) => s.ad), ['Yaşlandırma', 'Açık Belgeler', 'Özet']);
  assert.deepEqual(b.sayfalar[0].sutunlar.map((s) => s.ad), ['Cari', 'Vadesi gelmemiş', '1–30 gün', '31–60 gün', '61–90 gün', '91–180 gün', '180+ gün', 'Toplam açık', 'Gecikmiş', 'En eski gecikme (gün)', 'Avans / fazla ödeme']);
  assert.deepEqual(b.sayfalar[0].satirlar[0], ['Demir Büfe', 20000, 0, 0, 0, 0, 20000, { v: 40000, f: 'SUM(B2:G2)' }, { v: 20000, f: 'SUM(C2:G2)' }, 181, 0]); assert.deepEqual(b.sayfalar[0].toplam, [1, 2, 3, 4, 5, 6, 7, 8, 10]); assert.equal(b.sayfalar[1].satirlar.length, 4); assert.deepEqual(b.sayfalar[1].satirlar[3].slice(5), [20000, 0, 'Vadesi gelmemiş'], 'vadesi gelmemiş belgede gecikme 0 yazılır');
  assert.ok(b.sayfalar[2].satirlar.some((x) => x[0] === 'Gecikmiş oranı' && x[1] === '%84.6') && b.sayfalar[2].satirlar.some((x) => x[0] === 'Uyarı' && /fazla tahsilat/.test(x[1])));
  const w = new ExcelJS.Workbook(); await w.xlsx.load(await XY.yaz(ExcelJS, b)); const s = w.worksheets[0]; assert.equal(s.getRow(2).getCell(8).value.formula, 'SUM(B2:G2)'); assert.equal(s.getRow(2).getCell(9).value.formula, 'SUM(C2:G2)'); assert.equal(s.getRow(3).getCell(1).value, 'Kaya Tekstil'); assert.equal(w.worksheets[1].rowCount, 4 + 2, 'başlık + 4 belge + toplam');
  assert.equal(Y.excelBelge(Y.yaslandir(Y.oku([BAS, ['S', '01.11.2026', '', 'S1', 0, 5]], 'x'), { yon: 'borc', rapor: RAPOR })).ad, 'Yaşlandırma Borç 2026-12-29');
  assert.deepEqual(Y.metin(r).split('\r\n'), ['Alacaklar (müşteri) yaşlandırma — 29.12.2026', 'Toplam açık: 130.000,00 TL (2 cari, 4 belge)', 'Vadesi gelmemiş: 20.000,00 TL · Gecikmiş: 110.000,00 TL (%85) · 90 günü aşan: 20.000,00 TL', 'Takip önceliği:', '1. Demir Büfe: 20.000,00 TL gecikmiş, en eski 181 gün', '2. Kaya Tekstil: 90.000,00 TL gecikmiş, en eski 59 gün']);
});
test('Nakit planına aktarım: yalnız vadesi gelmemiş tutarlar, vade haftasına göre; alacakta haftanın son, borçta ilk vadesi; gecikmiş ve 13 haftadan uzak belge girmez; kimlik sabittir', () => {
  const v = Y.oku([BAS, ['A', '01.12.2026', '04.01.2027', 'F1', 1000, 0], ['B', '02.12.2026', '08.01.2027', 'F2', 2500.5, 0], ['C', '03.12.2026', '12.01.2027', 'F3', 300, 0], ['D', '01.10.2026', '01.11.2026', 'F4', 9999, 0], ['E', '01.12.2026', '29.12.2026', 'F5', 50, 0], ['F', '01.12.2026', '01.06.2027', 'F6', 777, 0]], 'x');
  const l = Y.nakitKalemleri(Y.yaslandir(v, { rapor: RAPOR }), RAPOR, { an: 5 });
  assert.deepEqual(l, [{ id: 'ys-alacak-2026-12-28', ad: 'Yaşlandırma: vadesi gelen alacaklar (1 belge)', yon: 'giris', tutar: 50, tarih: '2026-12-29', tekrar: 'yok', bitis: '', ts: 5 }, { id: 'ys-alacak-2027-01-04', ad: 'Yaşlandırma: vadesi gelen alacaklar (2 belge)', yon: 'giris', tutar: 3500.5, tarih: '2027-01-08', tekrar: 'yok', bitis: '', ts: 5 }, { id: 'ys-alacak-2027-01-11', ad: 'Yaşlandırma: vadesi gelen alacaklar (1 belge)', yon: 'giris', tutar: 300, tarih: '2027-01-12', tekrar: 'yok', bitis: '', ts: 5 }]);
  l.forEach((k) => assert.deepEqual(N.kalemTemiz(k, 9), { ...k, ts: 9 }, 'nakit planının kendi kuralından geçer')); assert.equal(Y.NAKIT_ON_EK('alacak'), 'ys-alacak-');
  const borc = Y.nakitKalemleri(Y.yaslandir(Y.oku([BAS, ['S', '01.12.2026', '06.01.2027', 'S1', 0, 100], ['S', '01.12.2026', '05.01.2027', 'S2', 0, 200]], 'x'), { yon: 'borc', rapor: RAPOR }), RAPOR); assert.deepEqual(borc.map((k) => [k.id, k.yon, k.tutar, k.tarih, k.ad]), [['ys-borc-2027-01-04', 'cikis', 300, '2027-01-05', 'Yaşlandırma: vadesi gelen borçlar (2 belge)']], 'ödeme erken, tahsilat geç varsayılır');
  assert.deepEqual(Y.nakitKalemleri(Y.yaslandir(Y.oku([BAS, ['D', '01.10.2026', '01.11.2026', 'F4', 9999, 0]], 'x'), { rapor: RAPOR }), RAPOR), [], 'gecikmiş tutar aktarılmaz');
});

test('Vade farkı: yalnız gecikmiş belgeler, kalan × oran × gün / (esas × 100), belge belge kuruşa yuvarlanır; oran kullanıcıdan gelir, varsayılmaz; Excel’de formüldür', async () => {
  const r = Y.yaslandir(Y.oku(CARI, 'cari.xlsx'), { rapor: RAPOR }); const v = Y.vadeFarki(r, { oran: 36, esas: 360 });
  // B1 20.000 × 181 gün, A1 40.000 × 59 gün, A2 50.000 × 14 gün; vadesi gelmemiş B2 girmez
  assert.deepEqual(v.belgeler.map((x) => [x.cari, x.belge, x.kalan, x.gun, x.tutar]), [['Demir Büfe', 'B1', 20000, 181, 3620], ['Kaya Tekstil', 'A1', 40000, 59, 2360], ['Kaya Tekstil', 'A2', 50000, 14, 700]]); assert.deepEqual([v.oran, v.esas, v.toplam], [36, 360, 6680]);
  assert.deepEqual(v.cariler, [{ ad: 'Demir Büfe', tutar: 3620, adet: 1 }, { ad: 'Kaya Tekstil', tutar: 3060, adet: 2 }]); assert.equal(v.cariler.reduce((t, c) => t + kr(c.tutar), 0), kr(v.toplam)); assert.equal(v.belgeler.reduce((t, x) => t + kr(x.tutar), 0), kr(v.toplam));
  // 365 gün esası ve kesirli oran: her belge ayrı yuvarlanır
  const k = Y.vadeFarki(r, { oran: '42,5', esas: 365 }); assert.deepEqual(k.belgeler.map((x) => x.tutar), [Math.round(2000000 * 42.5 * 181 / 36500) / 100, Math.round(4000000 * 42.5 * 59 / 36500) / 100, Math.round(5000000 * 42.5 * 14 / 36500) / 100]); assert.equal(k.oran, 42.5);
  for (const o of [0, -5, '', 'abc', 1001, null, undefined]) assert.throws(() => Y.vadeFarki(r, { oran: o }), /Yıllık faiz oranı 0 ile 1000 arasında/, String(o)); assert.throws(() => Y.vadeFarki(r, { oran: 10, esas: 366 }), /Gün esası 360 ya da 365/); assert.deepEqual(Y.ESAS, [360, 365]);
  const yok = Y.vadeFarki(Y.yaslandir(Y.oku([BAS, ['D', '05.12.2026', '04.01.2027', 'B2', 100, 0]], 'x'), { rapor: RAPOR }), { oran: 36 }); assert.deepEqual([yok.toplam, yok.belgeler, yok.cariler], [0, [], []], 'gecikmiş belge yoksa faiz yok');
  // Excel: oran verilmişse ayrı sayfa, tutar formülle; verilmemişse sayfa da özet satırı da yok
  const b = Y.excelBelge(r, v); assert.deepEqual(b.sayfalar.map((x) => x.ad), ['Yaşlandırma', 'Açık Belgeler', 'Vade Farkı', 'Özet']); assert.deepEqual(b.sayfalar[2].satirlar[0], ['Demir Büfe', 'B1', '2026-07-01', 20000, 181, { v: 3620, f: 'ROUND(D2*36*E2/36000,2)' }]); assert.deepEqual(b.sayfalar[2].toplam, [3, 5]);
  assert.ok(b.sayfalar[3].satirlar.some((x) => x[0] === 'Vade farkı' && x[1] === '6.680,00 TL (yıllık %36 basit faiz, 360 gün esası, rapor tarihine kadar)')); const w = new ExcelJS.Workbook(); await w.xlsx.load(await XY.yaz(ExcelJS, b)); assert.equal(w.worksheets[2].name, 'Vade Farkı'); assert.equal(w.worksheets[2].getRow(3).getCell(6).value.formula, 'ROUND(D3*36*E3/36000,2)');
  const duz = Y.excelBelge(r); assert.deepEqual(duz.sayfalar.map((x) => x.ad), ['Yaşlandırma', 'Açık Belgeler', 'Özet']); assert.ok(!duz.sayfalar[2].satirlar.some((x) => x[0] === 'Vade farkı')); assert.equal(Y.excelBelge(r, k).sayfalar[2].satirlar[0][5].f, 'ROUND(D2*42.5*E2/36500,2)');
  assert.equal(Y.metin(r, v).split('\r\n').at(-1), 'Vade farkı (yıllık %36 basit faiz, 360 gün esası): 6.680,00 TL — Demir Büfe 3.620,00 TL, Kaya Tekstil 3.060,00 TL'); assert.ok(!/Vade farkı/.test(Y.metin(r)));
  const kod = src('renderer/yaslandirma.js'); assert.match(kod, /uygulama oran VARSAYMAZ/); assert.match(kod, /faiz: typeof o\.faiz === 'number' && o\.faiz > 0 && o\.faiz <= 1000 \? o\.faiz : 0/, 'kayıtlı oran yoksa 0: hesap yapılmaz');
});

/* ================= 4) Ekran ================= */
test('Yaşlandırma ekranı: dosya okunur, özet ve tablo görünür, Excel iner, özet kopyalanır; yön, vade günü ve rapor tarihi yeniden hesaplatır; dosya depoya yazılmaz (bilgisayar ve telefon)', async () => {
  for (const mobil of [false, true]) {
    const h = sayfaAc({ mobil, invoke: { 'xlsx-write': () => 'Yaşlandırma.xlsx' } }); assert.ok(h.run("MODUL.ac('studyo','yaslandirma')")); const k = h.el('bolum_yaslandirma'); assert.equal(h.el('alt_yaslandirma').textContent, 'Yaşlandırma'); assert.match(k.textContent, /Henüz dosya yok/);
    await sec(h, 'bolum_yaslandirma', 0, dosya('cari.csv', csv(CARI))); assert.match(h.toast(), /cari\.csv: 7 satır okundu/); assert.match(k.textContent, /cari\.csv · Alacaklar \(müşteri\) · 27\.12\.2026/);
    yaz(h, alan(k, 'Rapor tarihi'), RAPOR); assert.match(k.textContent, /Toplam açık130\.000,00/); assert.match(k.textContent, /Gecikmiş110\.000,00/); assert.match(k.textContent, /Gecikmiş oranı%85/); assert.match(k.textContent, /90 günü aşan20\.000,00/); assert.match(k.textContent, /Cari \/ belge2 \/ 4/);
    assert.match(k.textContent, /1\. Demir Büfe: 20\.000,00 TL gecikmiş · en eski 181 gün/); assert.match(k.textContent, /5\.000,00 TL fazla tahsilat/); assert.equal(k.querySelectorAll('table').length, 2); assert.equal(k.querySelectorAll('table')[0].querySelectorAll('tr').length, 1 + 3 + 1, 'başlık + 3 cari + toplam');
    assert.ok(!JSON.stringify(h.db).includes('Kaya Tekstil') && !JSON.stringify(h.db).includes('Demir'), 'dosya içeriği depoya yazılmaz'); assert.deepEqual({ ...h.run('YASLANDIRMA_DURUM()') }, { dosya: 'cari.csv', satir: 7 });
    h.dugme(k, 'Yaşlandırma Raporu (.xlsx)').click(); await h.tik(); await h.tik(); const b = h.cagri.filter((c) => c[0] === 'xlsx-write').at(-1)[1]; assert.deepEqual([b.ad, b.sayfalar.length, b.sayfalar[0].satirlar.length], ['Yaşlandırma Alacak 2026-12-29', 3, 3]); assert.match(h.toast(), /kaydedildi: Yaşlandırma\.xlsx/);
    h.dugme(k, 'Yaşlandırma Özetini Kopyala').click(); assert.match(h.giden('clipboard-write').at(-1)[1], /^Alacaklar \(müşteri\) yaşlandırma — 29\.12\.2026\r\nToplam açık: 130\.000,00 TL/);
    // Yön, vade günü: tercih saklanır, sonuç yeniden hesaplanır; geçersiz vade günü reddedilir
    yaz(h, alan(k, 'Yön'), 'borc'); assert.equal(h.db.yaslandirmaAyar.yon, 'borc'); assert.match(k.textContent, /Borçlar \(satıcı\)/); assert.match(k.textContent, /Toplam açık5\.000,00/, 'ters yönde yalnız avans satırı belge sayılır'); assert.match(k.textContent, /130\.000,00 TL fazla ödeme \/ verilen avans/); yaz(h, alan(k, 'Yön'), 'alacak');
    yaz(h, alan(k, 'Vade günü'), '999'); assert.match(h.toast(), /0 ile 365/); assert.equal(h.db.yaslandirmaAyar.vadeGun, 30, 'geçersiz değer yazılmaz'); assert.equal(alan(k, 'Vade günü').value, '30'); yaz(h, alan(k, 'Vade günü'), '45'); assert.equal(h.db.yaslandirmaAyar.vadeGun, 45); assert.equal(alan(k, 'Vade günü').value, '45');
    // Bozuk dosya: neden söylenir, eski sonuç gösterilmeye devam eder
    await sec(h, 'bolum_yaslandirma', 0, dosya('bozuk.csv', 'Cari;Tarih;Borç;Alacak\nK;31.02.2026;5;0\n')); assert.match(h.toast(), /Okunamadı: bozuk\.csv: 1 satırda belge tarihi okunamadı/); assert.match(k.textContent, /cari\.csv/);
    h.dugme(k, 'Dosyayı Kapat').click(); assert.match(k.textContent, /Henüz dosya yok/); assert.deepEqual({ ...h.run('YASLANDIRMA_DURUM()') }, { dosya: '', satir: 0 });
  }
});
test('Vade farkı ekranı: oran yazılmadıkça faiz tutarı görünmez; yazılınca toplam ve cari kırılımı gelir, Excel ve özet onu taşır; tercih cihazda saklanır, geçersiz oran reddedilir (bilgisayar ve telefon)', async () => {
  for (const mobil of [false, true]) {
    const h = sayfaAc({ mobil, invoke: { 'xlsx-write': () => 'Yaşlandırma.xlsx' } }); h.run("MODUL.ac('studyo','yaslandirma')"); const k = h.el('bolum_yaslandirma'); await sec(h, 'bolum_yaslandirma', 0, dosya('cari.csv', csv(CARI))); yaz(h, alan(k, 'Rapor tarihi'), RAPOR);
    assert.equal(alan(k, 'Yıllık faiz oranı').value, '', 'oran boş gelir'); assert.doesNotMatch(k.textContent, /Vade farkı toplamı/); h.dugme(k, 'Yaşlandırma Raporu (.xlsx)').click(); await h.tik(); await h.tik(); assert.deepEqual(Array.from(h.cagri.filter((c) => c[0] === 'xlsx-write').at(-1)[1].sayfalar, (x) => x.ad), ['Yaşlandırma', 'Açık Belgeler', 'Özet']);
    yaz(h, alan(k, 'Yıllık faiz oranı'), '36'); assert.equal(h.db.yaslandirmaAyar.faiz, 36); assert.match(k.textContent, /Vade farkı toplamı6\.680,00/); assert.match(k.textContent, /Gecikmiş belge3/); assert.match(k.textContent, /Demir Büfe: 3\.620,00 TL \(1 belge\)/); assert.match(k.textContent, /Kaya Tekstil: 3\.060,00 TL \(2 belge\)/); assert.equal(alan(k, 'Yıllık faiz oranı').value, '36');
    yaz(h, alan(k, 'Gün esası'), '365'); assert.equal(h.db.yaslandirmaAyar.esas, 365); assert.match(k.textContent, /Vade farkı toplamı6\.588,49/); // 3.570,41 + 2.327,67 + 690,41
    h.dugme(k, 'Yaşlandırma Raporu (.xlsx)').click(); await h.tik(); await h.tik(); const b = h.cagri.filter((c) => c[0] === 'xlsx-write').at(-1)[1]; assert.deepEqual(Array.from(b.sayfalar, (x) => x.ad), ['Yaşlandırma', 'Açık Belgeler', 'Vade Farkı', 'Özet']); assert.equal(b.sayfalar[2].satirlar.length, 3);
    h.dugme(k, 'Yaşlandırma Özetini Kopyala').click(); assert.match(h.giden('clipboard-write').at(-1)[1], /Vade farkı \(yıllık %36 basit faiz, 365 gün esası\): 6\.588,49 TL/);
    yaz(h, alan(k, 'Yıllık faiz oranı'), 'abc'); assert.match(h.toast(), /Yıllık faiz oranı 0 ile 1000 arasında/); assert.equal(h.db.yaslandirmaAyar.faiz, 36, 'geçersiz oran yazılmaz'); yaz(h, alan(k, 'Yıllık faiz oranı'), '42,5'); assert.equal(h.db.yaslandirmaAyar.faiz, 42.5); assert.equal(alan(k, 'Yıllık faiz oranı').value, '42,5');
    yaz(h, alan(k, 'Yıllık faiz oranı'), ''); assert.equal(h.db.yaslandirmaAyar.faiz, 0); assert.doesNotMatch(k.textContent, /Vade farkı toplamı/, 'oran silinince hesap kalkar');
  }
});
test('Nakit Planına Aktar: vadesi gelmemiş tutar plana haftalık kalem olarak yazılır ve projeksiyona girer; yeniden aktarım yeniler, elle girilen kaleme dokunmaz', async () => {
  const elle = { id: 'k1', ad: 'Kira', yon: 'cikis', tutar: 500, tarih: '2027-01-05', tekrar: 'yok', bitis: '', ts: 1 };
  const h = sayfaAc({ seed: { nakitPlan: { genel: { acilis: 100, kalemler: [elle], ts: 1 } }, mukellefler: [{ id: 'm1', ad: 'Kaya Tekstil A.Ş.', tur: 'kurum', berat: 'ay', bas: '2026-12-01', ts: 1 }] } }); h.run("MODUL.ac('studyo','yaslandirma')"); const k = h.el('bolum_yaslandirma');
  await sec(h, 'bolum_yaslandirma', 0, dosya('cari.csv', csv([BAS, ['A', '01.12.2026', '04.01.2027', 'F1', '1.000', ''], ['B', '02.12.2026', '08.01.2027', 'F2', '2.500,50', ''], ['D', '01.10.2026', '01.11.2026', 'F4', '9.999', '']])));
  h.dugme(k, 'Nakit Planına Aktar').click(); assert.match(h.toast(), /1 haftalık kalem Nakit Akışı planına yazıldı: 3\.500,50 TL beklenen tahsilat\. Gecikmiş tutar aktarılmadı/);
  assert.deepEqual(h.db.nakitPlan.genel.kalemler.map((x) => [x.id, x.yon, x.tutar, x.tarih]), [['k1', 'cikis', 500, '2027-01-05'], ['ys-alacak-2027-01-04', 'giris', 3500.5, '2027-01-08']]); assert.equal(h.db.nakitPlan.genel.acilis, 100);
  h.dugme(k, 'Nakit Planına Aktar').click(); assert.equal(h.db.nakitPlan.genel.kalemler.length, 2, 'yeniden aktarım çoğaltmaz'); assert.ok(!h.db.silinenler || !Object.keys(h.db.silinenler).some((x) => x.includes('ys-alacak')), 'yenilenen kalem silinmiş sayılmaz');
  const r = N.projeksiyon(h.db.nakitPlan.genel, { an: Date.UTC(2026, 11, 27, 9) }); assert.ok(r.hareketler.some((x) => x.ad.startsWith('Yaşlandırma: vadesi gelen alacaklar') && x.tutar === 3500.5 && x.tarih === '2027-01-08'));
  // Mükellefin planına da yazılabilir; gecikmişten başka belge yoksa aktarım yapılmaz
  yaz(h, alan(k, 'Nakit planı'), 'm1'); h.dugme(k, 'Nakit Planına Aktar').click(); assert.deepEqual(h.db.nakitPlan.m1.kalemler.map((x) => x.id), ['ys-alacak-2027-01-04']); assert.equal(h.db.nakitPlan.genel.kalemler.length, 2);
  await sec(h, 'bolum_yaslandirma', 0, dosya('eski.csv', csv([BAS, ['D', '01.10.2026', '01.11.2026', 'F4', '9.999', '']]))); h.dugme(k, 'Nakit Planına Aktar').click(); assert.match(h.toast(), /aktarılacak tutar bulunamadı/); assert.equal(h.db.nakitPlan.m1.kalemler.length, 1, 'boş aktarım eski kalemleri silmez');
});
test('Excel dosyası: sayfa bu modülün kendi başlık kuralıyla seçilir (kapak sayfası atlanır), Excel tarih hücresi okunur; tanınan sayfa yoksa nedeni söylenir', async () => {
  const gun = (y, a, g) => new Date(Date.UTC(y, a - 1, g)); const kitap = [{ ad: 'Kapak', satirlar: [['Cari Hesap Ekstresi'], ['Tarih', 'Hazırlayan'], [gun(2026, 12, 29), 'Muhasebe']] }, { ad: 'Açık Faturalar', satirlar: [['Müşteri', 'Fatura Tarihi', 'Vade', 'Fatura No', 'Kalan Tutar'], ['Kaya Tekstil', gun(2026, 10, 1), gun(2026, 10, 31), 'A1', 40000], ['Demir Büfe', gun(2026, 12, 5), gun(2027, 1, 4), 'B2', 20000.5]] }];
  let istek = null; const h = sayfaAc({ invoke: { 'xlsx-read': (u) => { istek = u; return kitap; } } }); h.run("MODUL.ac('studyo','yaslandirma')"); const k = h.el('bolum_yaslandirma');
  await sec(h, 'bolum_yaslandirma', 0, dosya('acik.xlsx', 'PK-sahte')); assert.ok(istek && istek.length === 8, 'dosyanın baytları okuyucuya gider'); assert.match(h.toast(), /acik\.xlsx: 2 satır okundu/); alan(k, 'Rapor tarihi').value = RAPOR; alan(k, 'Rapor tarihi').ates('change'); h.ilerlet(5);
  assert.match(k.textContent, /Toplam açık60\.000,50/); assert.match(k.textContent, /Vadesi gelmemiş20\.000,50/); assert.match(k.textContent, /1\. Kaya Tekstil: 40\.000,00 TL gecikmiş · en eski 59 gün/);
  // Başka pencere bağlamından gelen tarih nesnesi de tarihtir (instanceof tutmasa bile)
  const yabanci = require('node:vm').runInNewContext('new Date(Date.UTC(2026, 9, 1))'); assert.equal(yabanci instanceof Date, false); assert.equal(Y.oku([BAS, ['K', yabanci, '', 'A', 5, 0]], 'x').kayitlar[0].tarih, '2026-10-01');
  kitap.length = 0; kitap.push({ ad: 'Notlar', satirlar: [['Not'], ['Bu dosyada tablo yok']] }); await sec(h, 'bolum_yaslandirma', 0, dosya('bos.xlsx', 'PK-sahte')); assert.match(h.toast(), /Okunamadı: Hiçbir sayfada tarih ve tutar sütunu bulunamadı/); assert.match(k.textContent, /acik\.xlsx/, 'önceki dosya yerinde');
  kitap.length = 0; kitap.push({ ad: 'Dev', kesik: true, satirlar: [BAS, ['K', '01.10.2026', '', 'A', 5, 0]] }); await sec(h, 'bolum_yaslandirma', 0, dosya('dev.xlsx', 'PK-sahte')); assert.match(h.toast(), /60\.000 satırı aşıyor/);
  assert.match(src('renderer/yaslandirma.js'), /b: Y\.basliklar\(s\.satirlar\)/); assert.doesNotMatch(src('renderer/yaslandirma.js'), /M\.dosyaSatirlari/, 'ortak okuyucunun başlık kuralı Cari / Vade / Kalan sütunlarını tanımaz');
});
test('Sesle: "yaşlandırma raporunu aç" sekmeyi açar; sekme açıkken "Excel indir" yaşlandırma raporunu indirir', async () => {
  const soyle = async (h, m) => { h.yay('sesli-komut', m); return bekle(h, 3000); };
  const h = sayfaAc({ invoke: { 'xlsx-write': () => 'Yaşlandırma.xlsx' } }); assert.match(await soyle(h, 'yaşlandırma raporunu aç'), /Yaşlandırma açıldı/); assert.ok(h.acik('studyoPanel')); assert.equal(h.el('studyoPanel').dataset.alt, 'yaslandirma');
  assert.match(await soyle(h, 'excel indir'), /İndirilecek hazır tablo ya da fiş yok/, 'dosya yokken uydurulmaz'); await sec(h, 'bolum_yaslandirma', 0, dosya('cari.csv', csv(CARI)));
  assert.match(await soyle(h, 'excel indir'), /kaydedildi: Yaşlandırma\.xlsx/); assert.match(h.cagri.filter((c) => c[0] === 'xlsx-write').at(-1)[1].ad, /^Yaşlandırma Alacak/);
  for (const soz of ['Yaşlandırma raporunu aç', 'alacak yaşlandırmasını göster', 'cari yaşlandırma tablosunu aç', 'open aging report']) assert.deepEqual(KOMUT.coz(soz).adimlar[0].p, { modul: 'yaslandirma' }, soz);
});

/* ================= 4b) Tahsilat hatırlatması ================= */
// Kaya Tekstil: A1 100.000 (vade 31.10, 60.000 ödendi → kalan 40.000, 59 gün), A2 50.000 (vade 15.12, 14 gün), A3 12.500,50 (vade 19.01.2027, vadesi gelmemiş)
const HAT = [BAS, ['Kaya Tekstil', '01.10.2026', '31.10.2026', 'A1', '100.000,00', ''], ['Kaya Tekstil', '15.11.2026', '15.12.2026', 'A2', '50.000,00', ''], ['Kaya Tekstil', '20.11.2026', '', '', '', '60.000,00'], ['Kaya Tekstil', '20.12.2026', '19.01.2027', 'A3', '12.500,50', ''],
  ['Demir Büfe', '01.06.2026', '01.07.2026', 'B1', '20.000', ''], ['120.01.007', '01.09.2026', '01.10.2026', '', '7.000', ''], ['Yeni Müşteri', '20.12.2026', '19.01.2027', 'Y1', '900', '']];
const hatR = (yon = 'alacak') => Y.yaslandir(Y.oku(HAT, 'cari.csv'), { yon, vadeGun: 30, rapor: RAPOR });
test('Tahsilat hatırlatma metni: carinin yalnız gecikmiş açık belgeleri, kalan tutar ve gecikme günüyle; üç ton; vadesi gelmemiş tutar ayrıca söylenir; imza temizlenir, boşsa yer tutucu kalır', () => {
  const r = hatR(); const h = Y.hatirlatma(r, 'Kaya Tekstil', { gonderen: '  Ahmet Yılmaz ·\n Yılmaz Mali Müşavirlik ' }); assert.deepEqual([h.cari, h.ton, h.adet, h.tutar, h.konu], ['Kaya Tekstil', 'nazik', 2, 90000, 'Ödeme hatırlatması: vadesi geçen 2 belge, 90.000,00 TL']);
  assert.deepEqual(h.metin.split('\r\n'), ['Konu: Ödeme hatırlatması: vadesi geçen 2 belge, 90.000,00 TL', '', 'Sayın Kaya Tekstil Yetkilisi,', '', 'Kayıtlarımıza göre 29.12.2026 tarihi itibarıyla aşağıdaki 2 belgenin vadesi geçmiş, toplam 90.000,00 TL ödenmemiş görünmektedir:', '',
    '• A1 — belge tarihi 01.10.2026, vade 31.10.2026, kalan 40.000,00 TL (59 gün gecikme)', '• A2 — belge tarihi 15.11.2026, vade 15.12.2026, kalan 50.000,00 TL (14 gün gecikme)', '', 'Vadesi henüz gelmemiş 12.500,50 TL tutarındaki belgeleriniz bu toplama dahil değildir.', '',
    'Gözden kaçmış olabileceğini düşünerek hatırlatmak istedik. Ödemeyi yaptıysanız bu mesajı dikkate almayınız; dekontu iletmeniz yeterlidir. Kayıtlarınızda farklı bir tutar görünüyorsa mutabakat için bize yazabilirsiniz.', '', 'İyi çalışmalar dileriz.', 'Ahmet Yılmaz · Yılmaz Mali Müşavirlik']);
  assert.equal(h.metin, `Konu: ${h.konu}\r\n\r\n${h.govde}`); assert.ok(!h.metin.includes('A3'), 'vadesi gelmemiş belge listelenmez');
  // Tonlar: aynı belgeler, farklı giriş, kapanış ve konu
  const i = Y.hatirlatma(r, 'Kaya Tekstil', { ton: 'ikinci' }); const s = Y.hatirlatma(r, 'Kaya Tekstil', { ton: 'son' }); assert.deepEqual(Object.keys(Y.TON), ['nazik', 'ikinci', 'son']);
  assert.equal(i.konu, 'İkinci hatırlatma: vadesi geçen 2 belge, 90.000,00 TL'); assert.match(i.govde, /Daha önce de hatırlattığımız üzere, 29\.12\.2026 tarihi itibarıyla aşağıdaki 2 belgenin vadesi geçmiştir; toplam 90\.000,00 TL hâlâ ödenmemiş görünmektedir \(en eski gecikme 59 gün\):/); assert.match(i.govde, /ödeme tarihinizi bize bildirmenizi rica ederiz/); assert.match(i.govde, /\r\nSaygılarımızla,\r\n\[Ad Soyad · Firma\]$/, 'imza yoksa yer tutucu');
  assert.equal(s.konu, 'Son hatırlatma: vadesi geçen 2 belge, 90.000,00 TL'); assert.match(s.govde, /Önceki hatırlatmalarımıza rağmen/); assert.match(s.govde, /Bu yazı son hatırlatmamızdır\./); for (const x of [h, i, s]) assert.deepEqual(x.govde.split('\r\n').filter((y) => y.startsWith('• ')), h.govde.split('\r\n').filter((y) => y.startsWith('• ')));
  // Cari adı kod ya da belirsizse genel hitap; belge numarası yoksa söylenir
  const kod = Y.hatirlatma(r, '120.01.007'); assert.match(kod.govde, /^Sayın Yetkili,\r\n/); assert.match(kod.govde, /• Belge no yok — belge tarihi 01\.09\.2026, vade 01\.10\.2026, kalan 7\.000,00 TL \(89 gün gecikme\)/); assert.doesNotMatch(kod.govde, /Vadesi henüz gelmemiş/);
  const adsiz = Y.yaslandir(Y.oku([['Tarih', 'Vade', 'Belge No', 'Borç', 'Alacak'], ['01.10.2026', '31.10.2026', 'F1', '500', '']], 'c.csv'), { rapor: RAPOR }); assert.match(Y.hatirlatma(adsiz, 'Cari belirtilmemiş').govde, /^Sayın Yetkili,/);
  assert.equal(Y.gonderenTemiz('a\r\nb\t c'), 'a b c'); assert.equal(Y.gonderenTemiz('x'.repeat(200)).length, Y.GONDEREN_EN_COK); assert.equal(Y.gonderenTemiz(null), '');
  // Hazırlanamayan durumlar: neden söylenir, metin uydurulmaz
  assert.throws(() => Y.hatirlatma(r, 'Yeni Müşteri'), /Yeni Müşteri: gecikmiş açık belge yok; hatırlatma hazırlanmadı/); assert.throws(() => Y.hatirlatma(r, 'Yok A.Ş.'), /gecikmiş açık belge yok/); assert.throws(() => Y.hatirlatma(r, 'Kaya Tekstil', { ton: 'sert' }), /tonu geçersiz/);
  assert.throws(() => Y.hatirlatma(hatR('borc'), 'Kaya Tekstil'), /alacak yönünde hazırlanır/);
});
test('Hatırlatmada vade farkı yalnız istenirse ve kullanıcının oranıyla yazılır; uzun listede ilk 15 belge ve kalanların toplamı; denetim kilidi listeyi carinin gecikmiş tutarına eşitler', () => {
  const r = hatR(); const yalin = Y.hatirlatma(r, 'Kaya Tekstil', { ton: 'son' }); assert.doesNotMatch(yalin.metin, /vade farkı|faiz|%/i, 'istenmedikçe faiz ve oran yok');
  const vf = Y.vadeFarki(r, { oran: 36, esas: 360 }); const f = Y.hatirlatma(r, 'Kaya Tekstil', { ton: 'son', vf }); assert.match(f.govde, /\r\nBilginize: 29\.12\.2026 tarihine kadar hesaplanan vade farkı 3\.060,00 TL’dir \(yıllık %36 basit faiz, 360 gün esası\)\.\r\n/); // 40.000 × 36 × 59 / 36000 + 50.000 × 36 × 14 / 36000
  assert.match(Y.hatirlatma(r, 'Kaya Tekstil', { vf: Y.vadeFarki(r, { oran: 42.5, esas: 365 }) }).govde, /yıllık %42,5 basit faiz, 365 gün esası/, 'oran ve esas kullanıcının girdiğidir');
  // 20 gecikmiş belge: 15'i listelenir, kalan 5'in toplamı tek satırda; hepsi birlikte carinin gecikmiş tutarıdır
  const cok = [BAS, ...Array.from({ length: 20 }, (_, i) => ['Çok Belgeli A.Ş.', '01.09.2026', `${String(i + 1).padStart(2, '0')}.10.2026`, `F${i + 1}`, String(1000 + i), ''])]; const rc = Y.yaslandir(Y.oku(cok, 'cok.csv'), { rapor: RAPOR }); const hc = Y.hatirlatma(rc, 'Çok Belgeli A.Ş.');
  const satir = hc.govde.split('\r\n').filter((x) => x.startsWith('• ')); assert.equal(satir.length, Y.HATIRLATMA_BELGE + 1); assert.equal(satir[0].slice(0, 6), '• F1 —', 'en eski gecikme başta'); assert.equal(satir.at(-1), '• … ve 5 belge daha: 5.085,00 TL'); assert.deepEqual([hc.adet, hc.tutar], [20, 20190]);
  const listelenen = satir.slice(0, 15).reduce((t, x) => t + kr(Number(/kalan ([\d.]+),(\d\d) TL/.exec(x).slice(1).join('.').replace(/\.(?=\d{3})/g, ''))), 0); assert.equal(listelenen + kr(5085), kr(rc.cariler[0].gecikmis));
  // Kilit: liste ile carinin gecikmiş tutarı ayrışırsa metin hazırlanmaz
  const bozuk = structuredClone(r); bozuk.cariler.find((c) => c.ad === 'Kaya Tekstil').gecikmis = 90000.01; assert.throws(() => Y.hatirlatma(bozuk, 'Kaya Tekstil'), /Hatırlatma denetimi tutmadı/);
  // Şablon cümleleri rakam, süre, oran ve hukuki terim taşımaz: bütün rakamlar dosyadan gelir
  const k = src('renderer/yaslandirma.js'); const govde = k.slice(k.indexOf('function hatirlatma('), k.indexOf('return { YON, DILIM')); assert.doesNotMatch(govde, /icra|temerrüt|yasal faiz|avukat|dava|ihtar|noter|TTK|TBK|\bmadde\b|gün içinde|iş günü/i, 'hukuki süre ve yaptırım yok');
  for (const ton of Object.keys(Y.TON)) { const m = Y.hatirlatma(r, 'Demir Büfe', { ton }).govde.split('\r\n').filter((x) => !x.startsWith('• ') && !/^Kayıtlarımıza|^Daha önce|^Önceki hatırlatmalarımıza/.test(x)).join(' '); assert.doesNotMatch(m, /\d/, `${ton}: giriş ve liste dışındaki cümlelerde rakam yok`); }
});
test('Hatırlatma ekranı: yalnız alacak yönünde ve gecikmiş cari varsa görünür; cari ve ton seçilir, imza cihazda saklanır, vade farkı seçeneği oran girilince çıkar; metin panoya kopyalanır, gönderilmez (bilgisayar ve telefon)', async () => {
  for (const mobil of [false, true]) {
    const h = sayfaAc({ mobil }); h.run("MODUL.ac('studyo','yaslandirma')"); const k = h.el('bolum_yaslandirma'); assert.equal(k.querySelector('.ys-metin'), null); await sec(h, 'bolum_yaslandirma', 0, dosya('cari.csv', csv(HAT))); yaz(h, alan(k, 'Rapor tarihi'), RAPOR);
    const metin = () => k.querySelector('.ys-metin').textContent; const cari = () => h.el('ysHatirlatmaCari'); const ton = () => h.el('ysHatirlatmaTon'); assert.match(k.textContent, /Tahsilat hatırlatması/);
    assert.deepEqual(cari().querySelectorAll('option').map((o) => o.value), ['Demir Büfe', 'Kaya Tekstil', '120.01.007'], 'takip önceliği sırası: gecikmiş tutar × gün; gecikmişi olmayan cari listede yok'); assert.match(cari().querySelectorAll('option')[0].textContent, /^Demir Büfe — 20\.000,00 TL · en eski 181 gün$/);
    assert.equal(cari().value, 'Demir Büfe'); assert.equal(ton().value, 'nazik'); assert.match(metin(), /^Konu: Ödeme hatırlatması: vadesi geçen 1 belge, 20\.000,00 TL\r?\n\r?\nSayın Demir Büfe Yetkilisi,/); assert.match(metin(), /\[Ad Soyad · Firma\]$/);
    yaz(h, cari(), 'Kaya Tekstil'); assert.match(metin(), /Sayın Kaya Tekstil Yetkilisi,/); assert.match(metin(), /kalan 40\.000,00 TL \(59 gün gecikme\)/); yaz(h, ton(), 'ikinci'); assert.equal(ton().value, 'ikinci'); assert.match(metin(), /^Konu: İkinci hatırlatma: vadesi geçen 2 belge, 90\.000,00 TL/); assert.equal(cari().value, 'Kaya Tekstil', 'ton değişince cari seçimi durur');
    // İmza: temizlenip cihazda saklanır; öbür tercihleri ezmez
    yaz(h, alan(k, 'Gönderen (imza)'), '  Ahmet Yılmaz ·   Yılmaz Mali Müşavirlik '); assert.equal(h.db.yaslandirmaAyar.gonderen, 'Ahmet Yılmaz · Yılmaz Mali Müşavirlik'); assert.equal(h.db.yaslandirmaAyar.yon, 'alacak'); assert.match(metin(), /Saygılarımızla,\r?\nAhmet Yılmaz · Yılmaz Mali Müşavirlik$/);
    // Vade farkı seçeneği yalnız oran girilince görünür ve varsayılan "ekleme"dir
    assert.ok(!k.querySelectorAll('label').some((l) => l.textContent.startsWith('Vade farkıMetne')), 'oran yokken seçenek yok'); assert.doesNotMatch(metin(), /vade farkı/); yaz(h, alan(k, 'Yıllık faiz oranı'), '36'); const vfSec = () => k.querySelectorAll('label').find((l) => l.querySelector('span').textContent === 'Vade farkı').querySelector('select');
    assert.equal(vfSec().value, ''); assert.doesNotMatch(metin(), /vade farkı/, 'oran girildi ama istenmedi'); yaz(h, vfSec(), 'ekle'); assert.match(metin(), /Bilginize: 29\.12\.2026 tarihine kadar hesaplanan vade farkı 3\.060,00 TL’dir \(yıllık %36 basit faiz, 360 gün esası\)\./);
    // Kopyalanan metin önizlemeyle aynıdır; hiçbir yere gönderilmez
    const once = h.giden('clipboard-write').length; h.dugme(k, 'Hatırlatma Metnini Kopyala').click(); assert.equal(h.giden('clipboard-write').length, once + 1); assert.equal(h.giden('clipboard-write').at(-1)[1], metin()); assert.match(h.toast(), /Kaya Tekstil: hatırlatma metni panoya kopyalandı/); assert.equal(h.giden('llm-start').length, 0);
    assert.ok(!JSON.stringify(h.db).includes('Kaya Tekstil') && !JSON.stringify(h.db).includes('Demir'), 'cari ve belge depoya yazılmaz; yalnız imza saklanır');
    // Borç yönünde ve gecikmiş cari yokken kart görünmez; dosya kapanınca seçimler sıfırlanır, imza kalır
    yaz(h, alan(k, 'Yön'), 'borc'); assert.equal(k.querySelector('.ys-metin'), null); assert.doesNotMatch(k.textContent, /Tahsilat hatırlatması/); yaz(h, alan(k, 'Yön'), 'alacak'); assert.ok(k.querySelector('.ys-metin'));
    h.dugme(k, 'Dosyayı Kapat').click(); await sec(h, 'bolum_yaslandirma', 0, dosya('yeni.csv', csv([BAS, ['Yeni Müşteri', '20.12.2026', '19.01.2027', 'Y1', '900', '']]))); assert.equal(k.querySelector('.ys-metin'), null, 'gecikmiş cari yok');
    await sec(h, 'bolum_yaslandirma', 0, dosya('cari.csv', csv(HAT))); assert.equal(ton().value, 'nazik'); assert.equal(cari().value, 'Demir Büfe'); assert.match(metin(), /Ahmet Yılmaz · Yılmaz Mali Müşavirlik$/);
  }
});
test('Sesle hatırlatma: "hatırlatma metnini kopyala" sekmeyi açar ve seçili carinin metnini kopyalar; "ikinci hatırlatmayı kopyala" tonu da seçer; dosya yokken neden söylenir (bilgisayar ve telefon)', async () => {
  for (const mobil of [false, true]) {
    const h = sayfaAc({ mobil }); const soyle = async (m) => { h.run(`window.sesliKomutYaz(${JSON.stringify(m)})`); return bekle(h, 2000); }; const pano = () => h.giden('clipboard-write');
    assert.match(await soyle('hatırlatma metnini kopyala'), /Hatırlatma hazırlanacak gecikmiş cari yok: Stüdyo → Yaşlandırma’da cari ekstreyi yükle \(yön: alacaklar\)/); assert.equal(h.el('studyoPanel').dataset.alt, 'yaslandirma'); assert.equal(pano().length, 0);
    await sec(h, 'bolum_yaslandirma', 0, dosya('cari.csv', csv(HAT))); yaz(h, alan(h.el('bolum_yaslandirma'), 'Rapor tarihi'), RAPOR);
    assert.match(await soyle('hatırlatma metnini kopyala'), /Demir Büfe: hatırlatma metni panoya kopyalandı/); assert.match(pano().at(-1)[1], /^Konu: Ödeme hatırlatması: vadesi geçen 1 belge, 20\.000,00 TL/);
    assert.match(await soyle('ikinci hatırlatmayı kopyala'), /Demir Büfe: hatırlatma metni panoya kopyalandı/); assert.equal(h.el('ysHatirlatmaTon').value, 'ikinci'); assert.match(pano().at(-1)[1], /^Konu: İkinci hatırlatma: /);
    h.run('closePanels()'); assert.match(await soyle('son hatırlatma metnini kopyala'), /hatırlatma metni panoya kopyalandı/); assert.ok(h.acik('studyoPanel')); assert.match(pano().at(-1)[1], /^Konu: Son hatırlatma: [\s\S]*Bu yazı son hatırlatmamızdır\./); assert.equal(pano().length, 3);
    assert.equal(h.run("YASLANDIRMA_TON('sert')"), false, 'geçersiz ton reddedilir'); assert.equal(h.el('ysHatirlatmaTon').value, 'son');
  }
  for (const [soz, ton] of [['Hatırlatma metnini kopyala', ''], ['tahsilat hatırlatmasını kopyala', ''], ['İkinci hatırlatmayı kopyala', 'ikinci'], ['son hatırlatma mesajını kopyala', 'son'], ['ilk hatırlatmayı panoya kopyala', 'nazik'], ['copy the payment reminder', '']]) { const r = KOMUT.coz(soz); assert.deepEqual([r.adimlar[0].id, r.adimlar[0].p], ['kopyala.ozet', { d: 'hatirlatma', ton }], soz); }
  for (const [soz, id] of [['son cevabı kopyala', 'kopyala.cevap'], ['mesajı kopyala', 'rapor'], ['yaşlandırma özetini kopyala', 'kopyala.ozet'], ['yevmiye fişini kopyala', 'kopyala.fis']]) assert.equal(KOMUT.coz(soz).adimlar[0].id, id, `${soz}: eski komut değişmedi`); assert.deepEqual(KOMUT.coz('yaşlandırma özetini kopyala').adimlar[0].p, { d: 'yaslandirma' });
});

/* ================= 5) Kırmızı çizgiler ================= */
test('Kırmızı çizgiler: innerHTML / eval / ağ ve model çağrısı yok; oran ve karşılık kararı içermez; sayfada bir kez, Nakit Akışı’ndan sonra; PWA kabuğu ve test zinciri doğru', () => {
  const k = src('renderer/yaslandirma.js'); assert.doesNotMatch(k, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function|setAttribute\('on|\bfetch\(|XMLHttpRequest|WebSocket/); assert.doesNotMatch(k, /geminiRequest|geminiGenerate|triggerNow|generateAnswer|buildRecentContext|restartSockets|ipcFetch|gmKey/, 'yaşlandırma yereldir');
  assert.doesNotMatch(k, /HADLER|BEYAN\.|ORAN\b|%\s?\d+ karşılık|karşılık ayır/, 'oran ya da karşılık kararı yok'); assert.match(k, /şüpheli alacak karşılığı ya da değersiz alacak kararı vermez/); assert.doesNotMatch(k, /store\.set\('yaslandirma(?!Ayar)/, 'dosya içeriği saklanmaz');
  const s = src('index.html'); const sira = (ad) => s.indexOf(`<script src="renderer/${ad}.js">`); assert.equal(s.split('src="renderer/yaslandirma.js"').length, 2); assert.ok(sira('hizli_hesap') < sira('nakit') && sira('nakit') < sira('yaslandirma') && sira('yaslandirma') < sira('asistan') && sira('yaslandirma') < sira('sesli_niyet'), 'Stüdyo: Hesaplayıcı → Nakit Akışı → Yaşlandırma → Asistan');
  assert.ok(!/<template class="tembel"[^>]*><script src="renderer\/yaslandirma\.js">/.test(s), 'açılışta yüklenir (Stüdyo tembel grup değildir)');
  const p = JSON.parse(fs.readFileSync(path.join(kok, 'package.json'), 'utf8')); assert.match(p.scripts.posttest, /node test\/yaslandirma\.test\.js/); assert.match(p.scripts.posttest, /node test\/sesli_komut\.test\.js$/);
  const derle = require('../scripts/build-pwa.js'); assert.ok(derle.scriptList(s).includes('renderer/yaslandirma.js')); assert.match(src('pwa/mobil.js').slice(src('pwa/mobil.js').indexOf('const MODUL_SOZ')), /\['yaslandirma', \//);
});
