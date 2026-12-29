'use strict';
// Mizandan mali tablo (renderer/mali_tablo.js): bilanço grupları, gelir tablosu ara sonuçları, farkın nedenleri, oranların tek kaynağı, Excel ve ekran. Ağ yoktur.
const { test } = require('node:test'); const assert = require('node:assert/strict'); const fs = require('node:fs'); const path = require('node:path'); const ExcelJS = require('exceljs');
const T = require('../renderer/mali_tablo.js'); const B = require('../renderer/beyanname_motoru.js'); const FIN = require('../renderer/finans.js'); const XY = require('../renderer/xlsx_yaz.js'); const KOMUT = require('../renderer/sesli_komut.js');
const { sayfaAc, src } = require('./sahte_sayfa'); const kok = path.join(__dirname, '..'); const kr = (x) => Math.round(x * 100);
const bekle = async (h, ms = 1500) => { for (let t = 0; t < ms; t += 25) { await h.tik(); h.ilerlet(25); } return h.toast(); };
const dosya = (ad, metin) => ({ name: ad, size: metin.length, arrayBuffer: async () => new Uint8Array(Buffer.from(metin)).buffer });
const sec = async (h, kutu, n, f) => { const i = h.el(kutu).querySelectorAll('input').filter((x) => x.type === 'file')[n]; i.files = [f]; i.ates('change'); for (let k = 0; k < 12; k++) await h.tik(); };
const BAS = ['Hesap Kodu', 'Hesap Adı', 'Borç', 'Alacak']; const csv = (l) => l.map((r) => r.join(';')).join('\n'); const kur = (satirlar, ad = 'mizan.xlsx') => T.kur(B.oku([BAS, ...satirlar], ad));
// Elle doğrulanmış örnek: borç = alacak = 3.360.000
const ORNEK = [['100', 'Kasa', 50000, 0], ['102', 'Bankalar', 350000, 0], ['120', 'Alıcılar', 400000, 0], ['153', 'Ticari Mallar', 300000, 0], ['191', 'İndirilecek KDV', 20000, 0], ['253', 'Tesis Makine ve Cihazlar', 600000, 0], ['257', 'Birikmiş Amortismanlar', 0, 120000],
  ['300', 'Banka Kredileri', 0, 200000], ['320', 'Satıcılar', 0, 250000], ['360', 'Ödenecek Vergi ve Fonlar', 0, 30000], ['400', 'Banka Kredileri', 0, 150000], ['500', 'Sermaye', 0, 500000], ['570', 'Geçmiş Yıllar Kârları', 0, 100000],
  ['600', 'Yurtiçi Satışlar', 0, 2000000], ['610', 'Satıştan İadeler', 50000, 0], ['621', 'Satılan Ticari Mallar Maliyeti', 1200000, 0], ['632', 'Genel Yönetim Giderleri', 150000, 0], ['642', 'Faiz Gelirleri', 0, 10000], ['660', 'Kısa Vadeli Borçlanma Giderleri', 40000, 0], ['770', 'Genel Yönetim Giderleri', 200000, 0]];
const grup = (l, sinif) => Object.fromEntries(l.find((s) => s.sinif === sinif).gruplar.map((g) => [g.kod || 'sonuc', g.tutar]));

/* ================= 1) Bilanço ve gelir tablosu ================= */
test('Bilanço: hesaplar TDHP gruplarına toplanır; birikmiş amortisman kendi grubundan düşer; dönem sonucu gelir tablosundan öz kaynaklara taşınır ve aktif = pasif olur', () => {
  const r = kur(ORNEK, 'aralik.xlsx'); assert.equal(r.ad, 'aralik.xlsx'); assert.deepEqual([r.aktifToplam, r.pasifToplam, r.fark, r.nedenler, T.denk(r)], [1600000, 1600000, 0, [], true]);
  assert.deepEqual(r.aktif.map((s) => [s.sinif, s.ad, s.toplam]), [['1', 'Dönen Varlıklar', 1120000], ['2', 'Duran Varlıklar', 480000]]); assert.deepEqual(grup(r.aktif, '1'), { 10: 400000, 12: 400000, 15: 300000, 19: 20000 }); assert.deepEqual(grup(r.aktif, '2'), { 25: 480000 }, '600.000 − 120.000 birikmiş amortisman');
  assert.deepEqual(r.pasif.map((s) => [s.sinif, s.ad, s.toplam]), [['3', 'Kısa Vadeli Yabancı Kaynaklar', 480000], ['4', 'Uzun Vadeli Yabancı Kaynaklar', 150000], ['5', 'Öz Kaynaklar', 970000]]); assert.deepEqual(grup(r.pasif, '3'), { 30: 200000, 32: 250000, 36: 30000 }); assert.deepEqual(grup(r.pasif, '5'), { 50: 500000, 57: 100000, sonuc: 370000 });
  const son = r.pasif[2].gruplar.at(-1); assert.deepEqual([son.hesaplanan, son.ad], [true, 'Dönem sonucu (gelir tablosundan; kapanışta 590 / 591’e geçer)']); assert.equal(r.aktif[0].gruplar.find((g) => g.kod === '10').ad, 'Hazır Değerler'); assert.ok(r.aktif[0].gruplar.every((g) => g.tutar !== 0), 'boş grup yazılmaz');
  assert.deepEqual([r.sonuc.yabanci, r.sonuc.ozKaynak, r.sonuc.acik], [630000, 970000, true]); assert.equal(kr(r.aktifToplam), r.aktif.reduce((t, s) => t + kr(s.toplam), 0)); r.pasif.forEach((s) => assert.equal(kr(s.toplam), s.gruplar.reduce((t, g) => t + kr(g.tutar), 0), s.ad));
});
test('Gelir tablosu: ara sonuçlar zincirlenir; yansıtılmamış 75–77 faaliyet giderine, 78 finansman giderine eklenir ve söylenir; 691 vergi karşılığı düşülür, vergi hesaplanmaz', () => {
  const r = kur(ORNEK); const g = Object.fromEntries(r.gelir.map((x) => [x.kod || x.ad, x.tutar]));
  assert.deepEqual(r.gelir.map((x) => x.ad), ['Brüt Satışlar', 'Satış İndirimleri (-)', 'Net Satışlar', 'Satışların Maliyeti (-)', 'Brüt Satış Kârı veya Zararı', 'Faaliyet Giderleri (-)', 'Faaliyet Kârı veya Zararı', 'Diğer Faaliyetlerden Olağan Gelir ve Kârlar', 'Diğer Faaliyetlerden Olağan Gider ve Zararlar (-)', 'Finansman Giderleri (-)', 'Olağan Kâr veya Zarar', 'Olağandışı Gelir ve Kârlar', 'Olağandışı Gider ve Zararlar (-)', 'Dönem Kârı veya Zararı', 'Dönem Kârı Vergi ve Diğer Yasal Yükümlülük Karşılıkları (-)', 'Dönem Net Kârı veya Zararı']);
  assert.deepEqual([g['60'], g['61'], g['Net Satışlar'], g['62'], g['Brüt Satış Kârı veya Zararı'], g['63'], g['Faaliyet Kârı veya Zararı'], g['64'], g['66'], g['Olağan Kâr veya Zarar'], g['Dönem Kârı veya Zararı'], g['691'], g['Dönem Net Kârı veya Zararı']], [2000000, 50000, 1950000, 1200000, 750000, 350000, 400000, 10000, 40000, 370000, 370000, 0, 370000]);
  assert.deepEqual(r.sonuc, { netSatis: 1950000, brutKar: 750000, faaliyetKari: 400000, olaganKar: 370000, donemKari: 370000, vergiKarsiligi: 0, netKar: 370000, yabanci: 630000, ozKaynak: 970000, acik: true });
  assert.deepEqual(r.uyari, ['75–77 hesaplarında yansıtılmamış 200.000,00 TL faaliyet giderlerine eklendi.', '691 vergi karşılığı ayrılmamış: dönem net kârı vergi öncesi tutardır.']);
  // Yansıtma yapılmışsa (770 / 771 kapanmış, gider 632'de) aynı sonuç çıkar: çift sayım yok
  const y = kur([...ORNEK.filter((x) => x[0] !== '632'), ['632', 'Genel Yönetim Giderleri', 350000, 0], ['771', 'Genel Yönetim Giderleri Yansıtma', 0, 200000]]); assert.deepEqual([y.sonuc.faaliyetKari, y.sonuc.donemKari, y.fark, y.uyari.some((u) => /yansıtılmamış/.test(u))], [400000, 370000, 0, false]);
  // 780 finansmana, 691 vergi karşılığına: karşılık mizandaki tutardır, burada hesaplanmaz
  const v = kur([...ORNEK, ['780', 'Finansman Giderleri', 10000, 0], ['691', 'Dönem Kârı Vergi Karşılığı', 90000, 0], ['370', 'Dönem Kârı Vergi Karşılığı', 0, 90000], ['102', 'Bankalar', 0, 10000]]); const gv = Object.fromEntries(v.gelir.map((x) => [x.kod || x.ad, x.tutar]));
  assert.deepEqual([gv['66'], gv['Dönem Kârı veya Zararı'], gv['691'], gv['Dönem Net Kârı veya Zararı'], v.fark], [50000, 360000, 90000, 270000, 0]); assert.ok(v.uyari.includes('78 hesabında yansıtılmamış 10.000,00 TL finansman giderlerine eklendi.')); assert.ok(!v.uyari.some((u) => /691 vergi karşılığı ayrılmamış/.test(u)));
  assert.equal(grup(v.pasif, '3')['37'], 90000); assert.equal(grup(v.pasif, '5').sonuc, 270000);
});
test('Düzenleyici hesaplar ve zarar: verilen çekler, geçmiş yıl zararı ve dönem zararı eksi olarak kendi grubunda; zararda dönem sonucu öz kaynağı azaltır', () => {
  const r = kur([['102', 'Bankalar', 100000, 0], ['103', 'Verilen Çekler ve Ödeme Emirleri', 0, 30000], ['500', 'Sermaye', 0, 200000], ['580', 'Geçmiş Yıllar Zararları', 60000, 0], ['591', 'Dönem Net Zararı', 20000, 0], ['600', 'Yurtiçi Satışlar', 0, 10000], ['770', 'Genel Yönetim Giderleri', 60000, 0]]);
  assert.deepEqual(grup(r.aktif, '1'), { 10: 70000 }); assert.deepEqual(grup(r.pasif, '5'), { 50: 200000, 58: -60000, 59: -20000, sonuc: -50000 }); assert.deepEqual([r.aktifToplam, r.pasifToplam, r.fark, r.sonuc.donemKari, r.sonuc.ozKaynak], [70000, 70000, 0, -50000, 70000]);
  assert.ok(!r.uyari.some((u) => /691/.test(u)), 'zararda vergi karşılığı uyarısı yok'); assert.deepEqual(r.ters, [], 'düzenleyici hesap ters bakiye sayılmaz');
});

/* ================= 2) Fark gizlenmez ================= */
test('Aktif ≠ Pasif: tutar ve nedeni yazılır, tabloya yedirilmez; denetim kilidi farkı nedenlerin toplamına eşitler', () => {
  const kontrol = (r) => assert.equal(r.nedenler.reduce((t, n) => t + kr(n.tutar), 0), kr(r.fark));
  // Yansıtılmamış üretim maliyeti (710): 151 / 152 ya da 62'ye devredilmemiş
  const u = kur([['100', 'Kasa', 1000, 0], ['500', 'Sermaye', 0, 1000], ['710', 'Direkt İlk Madde ve Malzeme Giderleri', 300, 0], ['320', 'Satıcılar', 0, 300]]); assert.deepEqual([u.aktifToplam, u.pasifToplam, u.fark, T.denk(u)], [1000, 1300, -300, false]); kontrol(u);
  assert.deepEqual(u.nedenler, [{ ad: '70–74 hesaplarında yansıtılmamış üretim / hizmet maliyeti var (151, 152 ya da 62’ye devredilince kapanır)', tutar: -300 }]); assert.equal(u.sonuc.donemKari, 0, 'üretim maliyeti gelir tablosuna tahminle yazılmaz');
  // Denk olmayan mizan
  const d = kur([['100', 'Kasa', 1000, 0], ['500', 'Sermaye', 0, 900]]); assert.deepEqual([d.fark, d.nedenler], [100, [{ ad: 'Mizan denk değil: toplam borç ile toplam alacak eşit değil', tutar: 100 }]]); assert.ok(d.uyari.includes('Mizan denk değil: toplam borç − toplam alacak = 100,00 TL.')); kontrol(d);
  // Kapanış yarım: 6'lı hesaplar 690'a devredilmiş, 590'a geçmemiş
  const k = kur([['100', 'Kasa', 500, 0], ['690', 'Dönem Kârı veya Zararı', 0, 500]]); assert.deepEqual([k.fark, k.nedenler.map((n) => n.ad)], [500, ['690 / 692 kapanış hesaplarında bakiye var (kapanış kayıtları yarım)']]); kontrol(k);
  // 7/B ve nazım hesaplar
  const y = kur([['100', 'Kasa', 100, 0], ['500', 'Sermaye', 0, 100], ['797', 'Çeşitli Giderler', 40, 0], ['320', 'Satıcılar', 0, 40], ['900', 'Nazım', 70, 0], ['901', 'Nazım Karşılığı', 0, 70]]); assert.deepEqual([y.fark, y.nedenler], [-40, [{ ad: '79 gider çeşitleri hesaplarında yansıtılmamış bakiye var', tutar: -40 }]]); kontrol(y);
  const n = kur([['100', 'Kasa', 100, 0], ['500', 'Sermaye', 0, 100], ['900', 'Nazım', 50, 0]]); assert.equal(n.fark, 0); assert.deepEqual(n.nedenler.map((x) => x.tutar), [50, -50], 'birbirini götüren iki neden de listelenir'); assert.ok(n.uyari.some((x) => /Mizan denk değil/.test(x))); kontrol(n);
  // Kuruşlu tutarlar ve birden çok neden
  const c = kur([['100', 'Kasa', 1000.07, 0], ['500', 'Sermaye', 0, 333.33], ['600', 'Yurtiçi Satışlar', 0, 100.1], ['720', 'Direkt İşçilik Giderleri', 55.55, 0], ['796', 'Amortisman ve Tükenme Payları', 0.01, 0]]); kontrol(c); assert.equal(c.nedenler.length, 3); assert.equal(c.fark, 566.64);
  assert.throws(() => T.kur({ ad: 'bos.csv', hesaplar: [] }), /bos\.csv: karşılaştırılacak hesap bulunamadı/);
});
test('Kapanış sonrası mizan: dönem sonucu satırı eklenmez (590 mizandadır), gelir tablosu boş olduğu söylenir, oran uydurulmaz', () => {
  const r = kur([['102', 'Bankalar', 500000, 0], ['320', 'Satıcılar', 0, 100000], ['500', 'Sermaye', 0, 300000], ['590', 'Dönem Net Kârı', 0, 100000]]);
  assert.deepEqual(grup(r.pasif, '5'), { 50: 300000, 59: 100000 }); assert.deepEqual([r.fark, r.sonuc.acik, r.sonuc.donemKari, r.sonuc.netSatis], [0, false, 0, 0]); assert.ok(r.gelir.every((x) => x.tutar === 0));
  assert.ok(r.uyari.includes('Gelir tablosu hesaplarında bakiye yok: kapanış sonrası mizan olabilir. Gelir tablosu için 690 kapanışından önceki mizanı yükle.')); assert.equal(r.oran, null); assert.match(r.oranHata, /Net satışlar pozitif bir sayı olmalı/); assert.deepEqual(T.oranOzeti(r), []);
});
test('Ters bakiye ve tanımsız grup: yeniden sınıflandırma yapılmaz, hesap uyarı olarak listelenir; hesap planında olmayan grup kendi sınıfında ayrı satırdır, toplam eksilmez', () => {
  const r = kur([['100', 'Kasa', 0, 5000], ['120', 'Alıcılar', 0, 20000], ['131', 'Ortaklardan Alacaklar', 0, 1000], ['140', 'Tanımsız Hesap', 7000, 0], ['320', 'Satıcılar', 30000, 0], ['257', 'Birikmiş Amortismanlar', 0, 4000], ['500', 'Sermaye', 0, 7000]]);
  assert.deepEqual(r.ters, [{ kod: '320', ad: 'Satıcılar', tutar: 30000, yon: 'borç' }, { kod: '120', ad: 'Alıcılar', tutar: 20000, yon: 'alacak' }, { kod: '100', ad: 'Kasa', tutar: 5000, yon: 'alacak' }], 'büyükten küçüğe; 131 iki yönlü, 257 düzenleyici');
  assert.deepEqual(grup(r.aktif, '1'), { 10: -5000, 12: -20000, 13: -1000, 14: 7000 }); assert.deepEqual(r.aktif[0].gruplar.find((g) => g.kod === '14'), { kod: '14', ad: 'Hesap planında tanımlı olmayan grup', tutar: 7000, tanimsiz: true }); assert.equal(grup(r.pasif, '3')['32'], -30000, 'borç bakiyeli satıcı aktife taşınmaz');
  assert.ok(r.uyari.includes('Hesap planında tanımlı olmayan grup: 14. Tutarı kendi sınıfında ayrı satırda gösterildi.')); assert.ok(r.uyari.includes('3 ana hesap beklenen yönün tersine bakiye veriyor; yeniden sınıflandırma yapılmadı. Alt hesap ayrıntısı için Mizan Sağlığı’na bak.')); assert.equal(r.fark, 0);
  const cok = kur([...Array.from({ length: 20 }, (_, i) => [String(340 + i), 'Hesap', i + 1, 0]), ['500', 'Sermaye', 0, 210]]); assert.equal(cok.ters.length, T.TERS_EN_COK); assert.ok(cok.uyari.some((u) => u.startsWith('20 ana hesap beklenen yönün tersine')));
});
test('Alt hesaplı mizan ve muavin: ana hesaba toplanır; muavin hareketleri mizanla aynı tabloyu verir', () => {
  const alt = kur([['100', 'Kasa', 100, 0], ['102.01', 'Banka A', 700, 0], ['102.02', 'Banka B', 200, 0], ['120.01.001', 'Kaya', 500, 0], ['320.01', 'ABC', 0, 400], ['500', 'Sermaye', 0, 1000], ['600.01', 'Satış', 0, 300], ['621', 'STMM', 200, 0]]); assert.deepEqual(grup(alt.aktif, '1'), { 10: 1000, 12: 500 }); assert.deepEqual([alt.sonuc.donemKari, alt.fark], [100, 0]);
  const muavin = B.oku([['Tarih', 'Hesap Kodu', 'Hesap Adı', 'Borç', 'Alacak'], ['01.12.2026', '100', 'Kasa', 1000, 0], ['01.12.2026', '500', 'Sermaye', 0, 1000], ['05.12.2026', '100', 'Kasa', 300, 0], ['05.12.2026', '600', 'Yurtiçi Satışlar', 0, 300], ['06.12.2026', '621', 'STMM', 200, 0], ['06.12.2026', '100', 'Kasa', 0, 200]], 'muavin.xlsx'); assert.equal(muavin.tur, 'muavin');
  const m = T.kur(muavin); assert.deepEqual([m.aktifToplam, m.pasifToplam, m.sonuc.donemKari, m.fark], [1100, 1100, 100, 0]);
});

/* ================= 3) Oranlar ve çıktılar ================= */
test('Oranlar tek kaynaktan: finans.js şablonuna mizandan türetilen girdiler verilir, formül burada yazılmaz; ön koşul tutmazsa oran hesaplanmaz ve nedeni söylenir', () => {
  const r = kur(ORNEK); assert.deepEqual(r.oranGirdi, { donen: 1120000, stok: 300000, hazir: 400000, kvyk: 480000, aktif: 1600000, ozkaynak: 970000, satis: 1950000, smm: 1200000, alacak: 400000, fgider: 40000, fvok: 410000, netkar: 370000 });
  const beklenen = FIN.calistir('oranlar', r.oranGirdi); assert.deepEqual(r.oran.ozet, beklenen.ozet); assert.deepEqual(r.oran.tablolar, beklenen.tablolar); assert.deepEqual(r.oran.tablolar.map((t) => t.ad), ['Girdiler', 'Oranlar']);
  assert.deepEqual(T.oranOzeti(r), [['Cari oran', '2,33'], ['Borç / aktif', '%39,4'], ['Net kâr marjı', '%19'], ['Aktif devir hızı', '1,22'], ['Özkaynak çarpanı', '1,65'], ['ROE', '%38,1']]);
  const k = src('renderer/mali_tablo.js'); assert.match(k, /oran = FIN\.calistir\('oranlar', oranGirdi\)/); assert.doesNotMatch(k.slice(0, k.indexOf('Arayüz')), /\/ ?kvyk|\/ ?p\.kvyk|365 ?\*/, 'oran formülü yeniden yazılmadı');
  // Öz kaynak eksi: şablonun ön koşulu tutmaz
  const e = kur([['102', 'Bankalar', 100, 0], ['320', 'Satıcılar', 0, 500], ['500', 'Sermaye', 0, 100], ['600', 'Yurtiçi Satışlar', 0, 200], ['770', 'Genel Yönetim Giderleri', 700, 0]]); assert.deepEqual([e.sonuc.ozKaynak, e.fark, e.oran], [-400, 0, null]); assert.match(e.oranHata, /Özkaynak sıfır veya pozitif bir sayı olmalı/); assert.deepEqual(T.oranOzeti(e), []);
});
test('Excel ve özet metni: sınıf toplamları, AKTİF / PASİF toplamı ve gelir tablosu ara sonuçları formüldür; oran sayfaları şablondan gelir; dosya gerçekten yazılır ve geri okunur', async () => {
  const r = kur(ORNEK, 'aralik.xlsx'); const b = T.excelBelge(r); assert.equal(b.ad, 'Mali Tablolar'); assert.deepEqual(b.sayfalar.map((s) => s.ad), ['Bilanço', 'Gelir Tablosu', 'Girdiler', 'Oranlar', 'Özet']);
  const s = b.sayfalar[0].satirlar; assert.deepEqual(s[0], ['1', 'DÖNEN VARLIKLAR', { v: 1120000, f: 'SUM(C3:C6)' }]); assert.deepEqual(s[1], ['10', 'Hazır Değerler', 400000]); assert.deepEqual(s[5], ['2', 'DURAN VARLIKLAR', { v: 480000, f: 'SUM(C8:C8)' }]); assert.deepEqual(s[7], ['', 'AKTİF TOPLAMI', { v: 1600000, f: 'C2+C7' }]);
  assert.deepEqual(s[8], ['3', 'KISA VADELİ YABANCI KAYNAKLAR', { v: 480000, f: 'SUM(C11:C13)' }]); assert.deepEqual(s.at(-2), ['', 'PASİF TOPLAMI', { v: 1600000, f: 'C10+C14+C16' }]); assert.deepEqual(s.at(-1), ['', 'Aktif − Pasif farkı', { v: 0, f: 'C9-C20' }]); assert.equal(s.length, 20);
  const g = b.sayfalar[1].satirlar; assert.deepEqual(g.map((x) => (x[2] && typeof x[2] === 'object' ? x[2].f : '')), ['', '', 'C2-C3', '', 'C4-C5', '', 'C6-C7', '', '', '', 'C8+C9-C10-C11', '', '', 'C12+C13-C14', '', 'C15-C16']); assert.deepEqual(g[2], ['', 'Net Satışlar', { v: 1950000, f: 'C2-C3' }]);
  // Formüller verdiği değeri gerçekten üretir (satır numaraları kaymamış)
  const C = (n) => { const x = g[n - 2][2]; return typeof x === 'object' ? x.v : x; }; assert.equal(C(4), C(2) - C(3)); assert.equal(C(6), C(4) - C(5)); assert.equal(C(8), C(6) - C(7)); assert.equal(C(12), C(8) + C(9) - C(10) - C(11)); assert.equal(C(15), C(12) + C(13) - C(14)); assert.equal(C(17), C(15) - C(16));
  const hucre = (n) => { const x = s[n - 2][2]; return typeof x === 'object' ? x.v : x; }; assert.equal(hucre(2), [3, 4, 5, 6].reduce((t, n) => t + hucre(n), 0)); assert.equal(hucre(9), hucre(2) + hucre(7)); assert.equal(hucre(20), hucre(10) + hucre(14) + hucre(16));
  assert.ok(b.sayfalar[4].satirlar.some((x) => x[0] === 'Denklik' && x[1] === 'Aktif = Pasif') && b.sayfalar[4].satirlar.some((x) => x[0] === 'Cari oran' && x[1] === '2,33') && b.sayfalar[4].satirlar.some((x) => x[0] === 'Uyarı' && /yansıtılmamış 200\.000,00 TL/.test(x[1])));
  const w = new ExcelJS.Workbook(); await w.xlsx.load(await XY.yaz(ExcelJS, b)); assert.deepEqual(w.worksheets.map((x) => x.name), ['Bilanço', 'Gelir Tablosu', 'Girdiler', 'Oranlar', 'Özet']); assert.equal(w.worksheets[0].getRow(2).getCell(3).value.formula, 'SUM(C3:C6)'); assert.equal(w.worksheets[0].getRow(9).getCell(3).value.formula, 'C2+C7'); assert.equal(w.worksheets[1].getRow(12).getCell(3).value.formula, 'C8+C9-C10-C11');
  assert.match(String(w.worksheets[3].getRow(2).getCell(2).value.formula), /^Girdiler!\$B\$2\/Girdiler!\$B\$5$/, 'cari oran girdiler sayfasına bağlı');
  // Fark varsa özet sayfası ve metin nedenini taşır; oran yoksa oran sayfası eklenmez
  const f = kur([['100', 'Kasa', 1000, 0], ['500', 'Sermaye', 0, 1000], ['710', 'DİMM', 300, 0], ['320', 'Satıcılar', 0, 300]]); const fb = T.excelBelge(f); assert.deepEqual(fb.sayfalar.map((x) => x.ad), ['Bilanço', 'Gelir Tablosu', 'Özet']); assert.ok(fb.sayfalar[2].satirlar.some((x) => x[0] === 'Denklik' && x[1] === 'Aktif − Pasif farkı -300,00 TL') && fb.sayfalar[2].satirlar.some((x) => x[0] === 'Fark nedeni' && /70–74/.test(x[1])) && fb.sayfalar[2].satirlar.some((x) => x[0] === 'Oranlar' && /Hesaplanamadı/.test(x[1])));
  assert.deepEqual(T.metin(r).split('\r\n'), ['Mali tablo özeti — aralik.xlsx', 'Aktif toplamı: 1.600.000,00 TL · Yabancı kaynaklar: 630.000,00 TL · Öz kaynaklar: 970.000,00 TL', 'Net satışlar: 1.950.000,00 TL · Brüt satış kârı: 750.000,00 TL · Faaliyet kârı: 400.000,00 TL · Dönem kârı / zararı: 370.000,00 TL · Dönem net kârı / zararı: 370.000,00 TL', 'Cari oran: 2,33 · Borç / aktif: %39,4 · Net kâr marjı: %19 · Aktif devir hızı: 1,22 · Özkaynak çarpanı: 1,65 · ROE: %38,1', 'Denklik: Aktif = Pasif.']);
  assert.match(T.metin(f), /Oranlar hesaplanamadı: .*\r\nDenklik: Aktif − Pasif farkı -300,00 TL\. 70–74 hesaplarında/);
});

/* ================= 4) Ekran ================= */
test('Mali Tablolar ekranı: mizan Beyanname motorunun okuyucusundan geçer; özet, bilanço, gelir tablosu ve oranlar görünür; Excel iner, özet kopyalanır; fark kırmızı kutuda; mizan depoya yazılmaz (bilgisayar ve telefon)', async () => {
  for (const mobil of [false, true]) {
    const h = sayfaAc({ mobil, invoke: { 'xlsx-write': () => 'Mali Tablolar.xlsx' } }); assert.ok(h.run("MODUL.ac('beyan','malitablo')")); const k = h.el('bolum_malitablo'); assert.equal(h.el('alt_malitablo').textContent, 'Mali Tablolar'); assert.match(k.textContent, /Henüz mizan yok/); assert.equal(k.querySelectorAll('table').length, 0);
    await sec(h, 'bolum_malitablo', 0, dosya('aralik.csv', csv([BAS, ...ORNEK]))); assert.match(h.toast(), /aralik\.csv okundu/); assert.match(k.textContent, /Yüklü: aralik\.csv \(20 hesap\)/);
    assert.match(k.textContent, /Aktif toplamı1\.600\.000,00/); assert.match(k.textContent, /Yabancı kaynaklar630\.000,00/); assert.match(k.textContent, /Öz kaynaklar970\.000,00/); assert.match(k.textContent, /Net satışlar1\.950\.000,00/); assert.match(k.textContent, /Dönem kârı \/ zararı370\.000,00/); assert.match(k.textContent, /DenklikAktif = Pasif/);
    const t = k.querySelectorAll('table'); assert.equal(t.length, 4, 'aktif, pasif, gelir tablosu, oranlar'); assert.equal(t[0].querySelectorAll('tr').length, 1 + 2 + 5 + 1, 'başlık + 2 sınıf + 5 grup + toplam'); assert.match(t[0].textContent, /1DÖNEN VARLIKLAR1\.120\.000,00/); assert.match(t[0].textContent, /AKTİF TOPLAMI1\.600\.000,00/);
    assert.match(t[1].textContent, /Dönem sonucu \(gelir tablosundan; kapanışta 590 \/ 591’e geçer\)370\.000,00/); assert.match(t[1].textContent, /PASİF TOPLAMI1\.600\.000,00/); assert.equal(t[2].querySelectorAll('tr').length, 1 + 16); assert.match(t[2].textContent, /Faaliyet Kârı veya Zararı400\.000,00/); assert.match(t[3].textContent, /Cari oran2,33/);
    assert.match(k.textContent, /75–77 hesaplarında yansıtılmamış 200\.000,00 TL faaliyet giderlerine eklendi/); assert.match(k.textContent, /12 aylık mizan varsayar/); assert.equal(k.querySelectorAll('.fis-hata').length, 0); assert.ok(!JSON.stringify(h.db).includes('Tesis Makine') && !JSON.stringify(h.db).includes('1600000'), 'mizan depoya yazılmaz');
    h.dugme(k, 'Mali Tablolar (.xlsx)').click(); await h.tik(); await h.tik(); const b = h.cagri.filter((c) => c[0] === 'xlsx-write').at(-1)[1]; assert.deepEqual([b.ad, Array.from(b.sayfalar, (s) => s.ad)], ['Mali Tablolar', ['Bilanço', 'Gelir Tablosu', 'Girdiler', 'Oranlar', 'Özet']]); assert.match(h.toast(), /kaydedildi: Mali Tablolar\.xlsx/);
    h.dugme(k, 'Mali Tablo Özetini Kopyala').click(); assert.match(h.giden('clipboard-write').at(-1)[1], /^Mali tablo özeti — aralik\.csv\r\nAktif toplamı: 1\.600\.000,00 TL/); assert.match(h.toast(), /panoya kopyalandı/);
    // Fark: tutar ve neden kırmızı kutuda; oran hesaplanamıyorsa nedeni yazılır, tablo uydurulmaz
    await sec(h, 'bolum_malitablo', 0, dosya('eksik.csv', csv([BAS, ['100', 'Kasa', 1000, 0], ['500', 'Sermaye', 0, 1000], ['710', 'DİMM', 300, 0], ['320', 'Satıcılar', 0, 300]]))); const u = k.querySelector('.fis-hata'); assert.match(u.textContent, /^Aktif − Pasif farkı: -300,00 TL70–74 hesaplarında yansıtılmamış üretim \/ hizmet maliyeti var/); assert.equal(u.getAttribute('role'), 'alert');
    assert.match(k.textContent, /DenklikFark -300,00/); assert.match(k.textContent, /Oranlar hesaplanamadı: Net satışlar pozitif bir sayı olmalı/); assert.equal(k.querySelectorAll('table').length, 3);
    // Okunamayan dosya nedenini söyler, yüklü mizan yerinde kalır; kapatınca ekran boşalır
    await sec(h, 'bolum_malitablo', 0, dosya('bozuk.csv', 'a;b\n1;2\n')); assert.match(h.toast(), /Okunamadı: Sütunlar eşleştirilemedi/); assert.match(k.textContent, /Yüklü: eksik\.csv/); h.dugme(k, 'Mali Tablo Mizanını Kapat').click(); assert.match(k.textContent, /Henüz mizan yok/); assert.equal(k.querySelectorAll('table').length, 0);
  }
});
test('Sesle ve tembel yükleme: "mali tabloları aç" Beyan grubunu yükleyip sekmeyi açar; sekme açıkken "Excel indir" mali tabloları indirir', async () => {
  const soyle = async (h, m) => { h.yay('sesli-komut', m); return bekle(h, 3000); };
  const h = sayfaAc({ invoke: { 'xlsx-write': () => 'Mali Tablolar.xlsx' } }); assert.match(await soyle(h, 'mali tabloları aç'), /Mali Tablolar açıldı/); assert.ok(h.acik('beyanPanel')); assert.equal(h.el('beyanPanel').dataset.alt, 'malitablo');
  assert.match(await soyle(h, 'excel indir'), /İndirilecek hazır tablo ya da fiş yok/, 'mizan yokken uydurulmaz'); await sec(h, 'bolum_malitablo', 0, dosya('aralik.csv', csv([BAS, ...ORNEK]))); assert.match(await soyle(h, 'excel indir'), /kaydedildi: Mali Tablolar\.xlsx/); assert.equal(h.cagri.filter((c) => c[0] === 'xlsx-write').at(-1)[1].ad, 'Mali Tablolar');
  for (const soz of ['Mali tabloları aç', 'bilançoyu göster', 'gelir tablosunu aç', 'bilanço ve gelir tablosunu göster', 'open financial statements', 'open balance sheet']) assert.deepEqual(KOMUT.coz(soz).adimlar[0].p, { modul: 'malitablo' }, soz);
  assert.deepEqual(KOMUT.anla('mizandan bilanço çıkar').adimlar[0].p, { modul: 'malitablo' }); assert.deepEqual(KOMUT.coz('mizan farkını aç').adimlar[0].p, { modul: 'mizanfark' }); assert.equal(KOMUT.coz('mizan yükle').adimlar[0].id, 'dosya', 'mizan dosyası komutu değişmedi'); assert.equal(KOMUT.coz('mizan sağlığını aç').adimlar[0].id, 'bolum');
  assert.match(src('renderer/tembel.js'), /malitablo: 'beyan'/); assert.match(src('pwa/mobil.js').slice(src('pwa/mobil.js').indexOf('const MODUL_SOZ')), /\['malitablo', \//);
});

/* ================= 5) Kırmızı çizgiler ================= */
test('Kırmızı çizgiler: innerHTML / eval / ağ ve model çağrısı yok; vergi ve oran rakamı içermez, ikinci ayrıştırıcı ve ikinci oran formülü yok; Beyan grubunda tembel yüklenir; PWA kabuğu ve test zinciri doğru', () => {
  const k = src('renderer/mali_tablo.js'); assert.doesNotMatch(k, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function|setAttribute\('on|\bfetch\(|XMLHttpRequest|WebSocket/); assert.doesNotMatch(k, /geminiRequest|geminiGenerate|triggerNow|generateAnswer|buildRecentContext|restartSockets|ipcFetch|gmKey/, 'mali tablo yereldir');
  assert.doesNotMatch(k, /setInterval\(|bridge\.on\(|store\.set\(/, 'arka plan işi ve kayıt yok'); assert.doesNotMatch(k, /HADLER|BEYAN\.|ORAN\b|%\s?\d/, 'vergi oranı ya da had içermez'); assert.match(k, /B\.oku\(B\.metinOku\(DEN\.metinCoz\(u\)\), f\.name\)/); assert.match(k, /const m = MF\.topla\(veri, 'ana'\)/); assert.match(k, /D\.beklenenYon\(e\.kod\)/);
  // Bilanço grupları: her grup kendi sınıfında, kodlar tekil
  for (const taraf of [T.AKTIF, T.PASIF]) for (const [sinif, ad, gruplar] of taraf) { assert.ok(ad.length > 5); for (const [g, gad] of gruplar) { assert.ok(g.length === 2 && g[0] === sinif && gad.length > 5, g); } } const hepsi = [...T.AKTIF, ...T.PASIF].flatMap((x) => x[2].map((g) => g[0])); assert.equal(new Set(hepsi).size, hepsi.length); assert.equal(hepsi.length, 38);
  const s = src('index.html'); assert.equal(s.split('src="renderer/mali_tablo.js"').length, 2); assert.match(s, /<template class="tembel" data-grup="beyan"><script src="renderer\/mali_tablo\.js"><\/script><\/template>/);
  const yer = (f) => s.indexOf(`<script src="renderer/${f}.js"></script>`); assert.ok(yer('beyanname_motoru') < yer('mali_tablo') && yer('mizan_fark') < yer('mali_tablo') && yer('mali_tablo') < yer('tembel'), 'Mizan Farkı’ndan (topla) sonra yüklenir');
  const p = JSON.parse(fs.readFileSync(path.join(kok, 'package.json'), 'utf8')); assert.match(p.scripts.posttest, /node test\/mali_tablo\.test\.js/); assert.match(p.scripts.posttest, /node test\/sesli_komut\.test\.js$/);
  const derle = require('../scripts/build-pwa.js'); assert.ok(derle.scriptList(s).includes('renderer/mali_tablo.js'));
});
