'use strict';
// Mizan karşılaştırma (renderer/mizan_fark.js): iki dönemin hesap hesap farkı, işaretler, sınıf özeti, denetim kilidi, Excel ve ekran. Ağ yoktur.
const { test } = require('node:test'); const assert = require('node:assert/strict'); const fs = require('node:fs'); const path = require('node:path'); const ExcelJS = require('exceljs');
const F = require('../renderer/mizan_fark.js'); const B = require('../renderer/beyanname_motoru.js'); const XY = require('../renderer/xlsx_yaz.js'); const KOMUT = require('../renderer/sesli_komut.js');
const { sayfaAc, src } = require('./sahte_sayfa'); const kok = path.join(__dirname, '..'); const kr = (x) => Math.round(x * 100);
const bekle = async (h, ms = 1500) => { for (let t = 0; t < ms; t += 25) { await h.tik(); h.ilerlet(25); } return h.toast(); };
const dosya = (ad, metin) => ({ name: ad, size: metin.length, arrayBuffer: async () => new Uint8Array(Buffer.from(metin)).buffer });
const sec = async (h, kutu, n, f) => { const i = h.el(kutu).querySelectorAll('input').filter((x) => x.type === 'file')[n]; i.files = [f]; i.ates('change'); for (let k = 0; k < 12; k++) await h.tik(); };
const alan = (k, ad) => k.querySelectorAll('label').find((l) => l.textContent.startsWith(ad)).querySelector('input, select, textarea'); const yaz = (h, e, v) => { e.value = v; e.ates('change'); h.ilerlet(5); };
const BAS = ['Hesap Kodu', 'Hesap Adı', 'Borç', 'Alacak'];
const ONCE = [BAS, ['100', 'Kasa', 50000, 0], ['102.01', 'Banka A', 300000, 0], ['102.02', 'Banka B', 100000, 0], ['120.01', 'Kaya Tekstil', 250000, 0], ['320.01', 'ABC Ltd', 0, 180000], ['340', 'Alınan Sipariş Avansları', 0, 20000], ['500', 'Sermaye', 0, 400000], ['600', 'Yurtiçi Satışlar', 0, 900000], ['770', 'Genel Yönetim Giderleri', 800000, 0]];
const SIMDI = [BAS, ['100', 'Kasa', 52000, 0], ['102.01', 'Banka A', 120000, 0], ['102.03', 'Banka C', 90000, 0], ['120.01', 'Kaya Tekstil', 0, 30000], ['159', 'Verilen Sipariş Avansları', 75000, 0], ['320.01', 'ABC Ltd', 0, 187000], ['500', 'Sermaye', 0, 400000], ['600', 'Yurtiçi Satışlar', 0, 1100000], ['770', 'Genel Yönetim Giderleri', 1380000, 0]];
const M1 = B.oku(ONCE, 'kasim.xlsx'); const M2 = B.oku(SIMDI, 'aralik.xlsx'); const csv = (l) => l.map((r) => r.join(';')).join('\n');

/* ================= 1) Karşılaştırma ================= */
test('Ana hesap düzeyi: alt hesaplar ilk 3 haneye toplanır; fark, yüzde ve işaretler doğrudur; önceki bakiye sıfırsa yüzde yazılmaz', () => {
  const r = F.karsilastir(M1, M2, { duzey: 'ana', esikTl: 10000, esikYuzde: 10 }); const s = Object.fromEntries(r.satirlar.map((x) => [x.kod, x]));
  assert.deepEqual([s['102'].once, s['102'].simdi, s['102'].fark, s['102'].yuzde, s['102'].isaret], [400000, 210000, -190000, -0.475, ['onemli']], '102.01 + 102.02 → 102.01 + 102.03');
  assert.deepEqual([s['120'].once, s['120'].simdi, s['120'].fark, s['120'].isaret], [250000, -30000, -280000, ['yon', 'onemli']], 'borç bakiyesi alacak bakiyesine döndü'); assert.equal(s['120'].yuzde, -1.12);
  assert.deepEqual([s['159'].once, s['159'].simdi, s['159'].yuzde, s['159'].isaret], [0, 75000, null, ['yeni', 'onemli']], 'yeni hesapta yüzde uydurulmaz, yüzde eşiği aranmaz'); assert.deepEqual([s['340'].simdi, s['340'].fark, s['340'].yuzde, s['340'].isaret], [0, 20000, 1, ['kapanan', 'onemli']]);
  assert.deepEqual([s['100'].fark, s['100'].isaret], [2000, []], 'TL eşiğinin altında'); assert.deepEqual([s['320'].fark, s['320'].isaret], [-7000, []]); assert.deepEqual([s['500'].fark, s['500'].yuzde, s['500'].isaret], [0, 0, []]);
  assert.deepEqual([s['600'].once, s['600'].simdi, s['600'].fark, s['600'].isaret], [-900000, -1100000, -200000, ['onemli']]); assert.deepEqual([s['770'].fark, s['770'].yuzde, s['770'].isaret], [580000, 0.725, ['onemli']]);
  assert.deepEqual(r.satirlar.map((x) => x.kod), ['770', '120', '600', '102', '159', '340', '320', '100', '500'], 'farkın büyüklüğüne göre'); assert.deepEqual(r.ozet, { hesap: 9, degisen: 8, onemli: 6, yeni: 1, kapanan: 1, yon: 1, onceNet: 0, simdiNet: 0 });
  assert.equal(s['102'].ad, 'Bankalar', 'ana hesapta ad hesap planından gelir'); assert.equal(s['770'].ad, 'Genel Yönetim Giderleri'); assert.deepEqual([r.onceAd, r.simdiAd, r.duzey, r.esikTl, r.esikYuzde, r.uyari], ['kasim.xlsx', 'aralik.xlsx', 'ana', 10000, 10, []]);
});
test('Alt hesap düzeyi: hesaplar dosyadaki kodla karşılaştırılır; kapanan ve açılan alt hesap ayrı görünür, ad dosyadan gelir', () => {
  const r = F.karsilastir(M1, M2, { duzey: 'alt', esikTl: 0, esikYuzde: 0 }); const s = Object.fromEntries(r.satirlar.map((x) => [x.kod, x]));
  assert.deepEqual([s['102.02'].once, s['102.02'].simdi, s['102.02'].isaret, s['102.02'].ad], [100000, 0, ['kapanan', 'onemli'], 'Banka B']); assert.deepEqual([s['102.03'].simdi, s['102.03'].isaret, s['102.03'].ad], [90000, ['yeni', 'onemli'], 'Banka C']); assert.deepEqual([s['102.01'].fark, s['102.01'].isaret], [-180000, ['onemli']]);
  assert.equal(r.ozet.hesap, 11); assert.deepEqual([r.ozet.yeni, r.ozet.kapanan, r.ozet.degisen, r.ozet.onemli], [2, 2, 10, 10], 'eşik 0 iken değişen her hesap listelenir'); assert.deepEqual(s['500'].isaret, []);
  assert.equal(r.satirlar.reduce((t, x) => t + kr(x.fark), 0), 0, 'iki mizan da denkse farkların toplamı sıfırdır'); assert.equal(F.karsilastir(M1, M1).ozet.degisen, 0);
});
test('Eşik: TL ve yüzde birlikte aranır; sınıf özeti hesaplarla aynı toplamı verir; denk olmayan mizan uyarılır, denetim kilidi kuruşu kuruşuna tutar', () => {
  const say = (o) => F.karsilastir(M1, M2, o).ozet.onemli; assert.equal(say({ esikTl: 0, esikYuzde: 0 }), 8); assert.equal(say({ esikTl: 100000, esikYuzde: 0 }), 4); assert.equal(say({ esikTl: 0, esikYuzde: 50 }), 4, '770 (%72,5), 120 (%112), 159 (yeni), 340 (%100)'); assert.equal(say({ esikTl: 250000, esikYuzde: 100 }), 1); assert.equal(say({ esikTl: '100.000', esikYuzde: '47,5' }), 3, 'eşik metinle de verilebilir');
  for (const o of [{ esikTl: -1 }, { esikTl: 'abc' }, { esikYuzde: -5 }, { duzey: 'uydurma' }]) assert.throws(() => F.karsilastir(M1, M2, o), /eşiği|düzeyi/);
  const r = F.karsilastir(M1, M2, { esikTl: 10000, esikYuzde: 10 }); assert.deepEqual(r.siniflar.map((x) => [x.sinif, x.ad, x.hesap, x.once, x.simdi, x.fark]), [['1', 'Dönen Varlıklar', 4, 700000, 307000, -393000], ['3', 'Kısa Vadeli Yabancı Kaynaklar', 2, -200000, -187000, 13000], ['5', 'Öz Kaynaklar', 1, -400000, -400000, 0], ['6', 'Gelir Tablosu Hesapları', 1, -900000, -1100000, -200000], ['7', 'Maliyet Hesapları', 1, 800000, 1380000, 580000]]);
  assert.equal(r.siniflar.reduce((t, x) => t + kr(x.fark), 0), r.satirlar.reduce((t, x) => t + kr(x.fark), 0)); assert.equal(r.siniflar[0].yuzde, -393000 / 700000);
  // Denk olmayan mizan: karşılaştırma yapılır ama uyarılır; kuruşlu tutarlarda kilit tutar
  const eksik = B.oku([BAS, ['100', 'Kasa', 100.1, 0], ['500', 'Sermaye', 0, 50.05]], 'eksik.csv'); const tam = B.oku([BAS, ['100', 'Kasa', 0.3, 0], ['500', 'Sermaye', 0, 0.3]], 'tam.csv'); const d = F.karsilastir(eksik, tam);
  assert.deepEqual([d.ozet.onceNet, d.ozet.simdiNet], [50.05, 0]); assert.match(d.uyari.join(' '), /Önceki dönem mizanının net toplamı sıfır değil \(50,05 TL\)/); assert.ok(!/Cari dönem mizanının net/.test(d.uyari.join(' '))); assert.deepEqual(d.satirlar.map((x) => [x.kod, x.fark]), [['100', -99.8], ['500', 49.75]]);
  assert.throws(() => F.karsilastir({ ad: 'bos', hesaplar: [] }, M2), /bos: karşılaştırılacak hesap bulunamadı/); assert.throws(() => F.karsilastir(M1, { ad: 'x', hesaplar: [{ kod: 'AB', bak: 5 }] }), /x: karşılaştırılacak hesap/);
});
test('Muavin de karşılaştırılır: hareketler hesap bazında toplanır; mizanla aynı sonucu verir', () => {
  const muavin = B.oku([['Tarih', 'Hesap Kodu', 'Hesap Adı', 'Borç', 'Alacak'], ['01.12.2026', '100', 'Kasa', 60000, 0], ['05.12.2026', '100', 'Kasa', 0, 8000], ['05.12.2026', '500', 'Sermaye', 0, 52000]], 'muavin.xlsx'); assert.equal(muavin.tur, 'muavin');
  const r = F.karsilastir(M1, muavin, { duzey: 'ana' }); const s = Object.fromEntries(r.satirlar.map((x) => [x.kod, x])); assert.deepEqual([s['100'].once, s['100'].simdi, s['100'].fark], [50000, 52000, 2000]); assert.deepEqual([s['500'].simdi, s['500'].fark], [-52000, 348000]); assert.equal(r.ozet.simdiNet, 0);
  assert.equal(F.topla(muavin, 'alt').get('100').bak, 5200000); assert.equal(F.topla(M1, 'ana').get('102').bak, 40000000); assert.equal(F.topla(M1, 'alt').has('102'), false);
});

/* ================= 2) Çıktılar ================= */
test('Süzgeçler, Excel ve özet metni: fark ve yüzde formüldür, Açıklama sütunu boştur; dosya gerçekten yazılır ve geri okunur', async () => {
  const r = F.karsilastir(M1, M2, { duzey: 'ana', esikTl: 10000, esikYuzde: 10 });
  assert.deepEqual(Object.keys(F.SUZGEC).map((k) => F.suz(r, k).length), [8, 6, 1, 1, 1]); assert.deepEqual(F.suz(r, 'yon').map((x) => x.kod), ['120']); assert.equal(F.isaretMetni(r.satirlar[1]), 'Yön değiştirdi, Eşiği aştı');
  assert.deepEqual([F.yuzdeMetni(null), F.yuzdeMetni(0.725), F.yuzdeMetni(-0.475), F.yuzdeMetni(0)], ['—', '%72,5', '−%47,5', '%0']);
  const b = F.excelBelge(r); assert.equal(b.ad, 'Mizan Farkı Ana Hesap'); assert.deepEqual(b.sayfalar.map((s) => s.ad), ['Hesap Farkları', 'Sınıf Özeti', 'Özet']); assert.deepEqual(b.sayfalar[0].sutunlar.map((s) => s.ad), ['Hesap kodu', 'Hesap adı', 'Önceki dönem', 'Cari dönem', 'Fark', 'Değişim', 'İşaret', 'Açıklama']);
  assert.deepEqual(b.sayfalar[0].satirlar[0], ['770', 'Genel Yönetim Giderleri', 800000, 1380000, { v: 580000, f: 'D2-C2' }, { v: 0.725, f: 'IF(C2=0,"",(D2-C2)/ABS(C2))' }, 'Eşiği aştı', '']); assert.equal(b.sayfalar[0].satirlar.find((x) => x[0] === '159')[5], null, 'önceki bakiye yoksa yüzde hücresi boştur');
  assert.ok(b.sayfalar[0].satirlar.every((x) => x[7] === ''), 'neden yazılmaz'); assert.equal(b.sayfalar[0].satirlar.length, 9); assert.deepEqual(b.sayfalar[1].satirlar[0].slice(0, 6), ['1', 'Dönen Varlıklar', 4, 700000, 307000, { v: -393000, f: 'E2-D2' }]);
  assert.ok(b.sayfalar[2].satirlar.some((x) => x[0] === 'Eşik' && x[1] === '10.000,00 TL ve %10') && b.sayfalar[2].satirlar.some((x) => x[0] === 'Tutarlar' && /eksi tutar alacak bakiyesidir/.test(x[1])));
  const w = new ExcelJS.Workbook(); await w.xlsx.load(await XY.yaz(ExcelJS, b)); const s = w.worksheets[0]; assert.equal(s.getRow(2).getCell(5).value.formula, 'D2-C2'); assert.equal(s.getRow(2).getCell(6).value.formula, 'IF(C2=0,"",(D2-C2)/ABS(C2))'); assert.equal(s.getRow(2).getCell(1).value, '770'); assert.equal(w.worksheets[1].getRow(2).getCell(6).value.formula, 'E2-D2');
  const m = F.metin(r).split('\r\n'); assert.equal(m[0], 'Mizan farkı (Ana hesap (ilk 3 hane)): 8 hesap değişti, 6 hesap eşiği aştı, 1 yeni, 1 kapanan, 1 yön değiştiren.'); assert.equal(m[1], '770 Genel Yönetim Giderleri: 800.000,00 → 1.380.000,00 TL (fark 580.000,00 TL, %72,5)'); assert.equal(m[2], '120 Alıcılar: 250.000,00 → -30.000,00 TL (fark -280.000,00 TL, −%112) [Yön değiştirdi]'); assert.equal(m.length, 7);
  assert.match(F.metin(F.karsilastir(M1, M2, { esikTl: 1e9 })), /0 hesap eşiği aştı/); assert.equal(F.metin(F.karsilastir(M1, M2, { esikTl: 1e9 })).split('\r\n').length, 9, 'eşiği aşan yoksa en büyük 8 değişim');
});

/* ================= 3) Ekran ================= */
test('Mizan Farkı ekranı: iki dosya Beyanname motorunun okuyucusundan geçer; özet, sınıf tablosu ve süzgeçler görünür; Excel iner, özet kopyalanır; dosya depoya yazılmaz (bilgisayar ve telefon)', async () => {
  for (const mobil of [false, true]) {
    const h = sayfaAc({ mobil, invoke: { 'xlsx-write': () => 'Mizan Farkı.xlsx' } }); assert.ok(h.run("MODUL.ac('beyan','mizanfark')")); const k = h.el('bolum_mizanfark'); assert.equal(h.el('alt_mizanfark').textContent, 'Mizan Farkı'); assert.match(k.textContent, /İki dönemin mizanını seç/);
    await sec(h, 'bolum_mizanfark', 0, dosya('kasim.csv', csv(ONCE))); assert.match(h.toast(), /kasim\.csv okundu/); assert.match(k.textContent, /Yüklü: kasim\.csv \(9 hesap\)/); assert.match(k.textContent, /öbür dönemin mizanını da seç/); assert.equal(k.querySelectorAll('table').length, 0);
    await sec(h, 'bolum_mizanfark', 1, dosya('aralik.csv', csv(SIMDI))); assert.match(k.textContent, /Karşılaştırılan hesap9/); assert.match(k.textContent, /Değişen8/); assert.match(k.textContent, /Eşiği aşan6/); assert.match(k.textContent, /Yeni hesap1/); assert.match(k.textContent, /Kapanan hesap1/); assert.match(k.textContent, /Yön değiştiren1/);
    assert.equal(k.querySelectorAll('table').length, 2); assert.equal(k.querySelectorAll('table')[0].querySelectorAll('tr').length, 1 + 5 + 1, 'sınıf özeti: başlık + 5 sınıf + toplam'); assert.equal(k.querySelectorAll('table')[1].querySelectorAll('tr').length, 1 + 8, 'değişen 8 hesap'); assert.ok(!JSON.stringify(h.db).includes('Kaya Tekstil') && !JSON.stringify(h.db).includes('1380000'), 'mizan depoya yazılmaz');
    const cip = (ad) => k.querySelectorAll('.by-cip button').find((b) => b.textContent.startsWith(ad)); assert.deepEqual(k.querySelectorAll('.by-cip button').map((b) => b.textContent), ['Değişenler 8', 'Eşiği aşan 6', 'Yeni 1', 'Kapanan 1', 'Yön değiştiren 1']);
    cip('Yön değiştiren').click(); assert.equal(k.querySelectorAll('table')[1].querySelectorAll('tr').length, 2); assert.match(k.querySelectorAll('table')[1].textContent, /120Alıcılar250\.000,00-30\.000,00-280\.000,00/); assert.equal(cip('Yön değiştiren').getAttribute('aria-pressed'), 'true');
    // Eşik ve düzey: tercih cihazda saklanır, sonuç yeniden hesaplanır; geçersiz eşik reddedilir
    yaz(h, alan(k, 'TL eşiği'), '250.000'); assert.equal(h.db.mizanFarkAyar.esikTl, 250000); assert.match(k.textContent, /Eşiği aşan2/, '770 ve 120'); yaz(h, alan(k, 'TL eşiği'), 'abc'); assert.match(h.toast(), /TL eşiği sıfır ya da pozitif/); assert.equal(h.db.mizanFarkAyar.esikTl, 250000);
    yaz(h, alan(k, 'Yüzde eşiği'), '100'); assert.equal(h.db.mizanFarkAyar.esikYuzde, 100); assert.match(k.textContent, /Eşiği aşan1/); yaz(h, alan(k, 'Düzey'), 'alt'); assert.equal(h.db.mizanFarkAyar.duzey, 'alt'); assert.match(k.textContent, /Karşılaştırılan hesap11/); assert.match(k.textContent, /Yeni hesap2/);
    h.dugme(k, 'Mizan Farkı (.xlsx)').click(); await h.tik(); await h.tik(); const b = h.cagri.filter((c) => c[0] === 'xlsx-write').at(-1)[1]; assert.deepEqual([b.ad, b.sayfalar.length, b.sayfalar[0].satirlar.length], ['Mizan Farkı Alt Hesap', 3, 11]); assert.match(h.toast(), /kaydedildi: Mizan Farkı\.xlsx/);
    h.dugme(k, 'Değişim Özetini Kopyala').click(); assert.match(h.giden('clipboard-write').at(-1)[1], /^Mizan farkı \(Alt hesap/); assert.match(h.toast(), /panoya kopyalandı/);
    // Okunamayan dosya nedenini söyler, yüklü mizan yerinde kalır
    await sec(h, 'bolum_mizanfark', 1, dosya('bozuk.csv', 'a;b\n1;2\n')); assert.match(h.toast(), /Okunamadı: Sütunlar eşleştirilemedi/); assert.match(k.textContent, /Yüklü: aralik\.csv/);
    h.dugme(k, 'Mizanları Kapat').click(); assert.match(k.textContent, /İki dönemin mizanını seç/); assert.equal(k.querySelectorAll('table').length, 0);
  }
});
test('Sesle ve tembel yükleme: "mizan farkını aç" Beyan grubunu yükleyip sekmeyi açar; sekme açıkken "Excel indir" fark dosyasını indirir, Beyanname çalışma kâğıdına gitmez', async () => {
  const soyle = async (h, m) => { h.yay('sesli-komut', m); return bekle(h, 3000); };
  const h = sayfaAc({ invoke: { 'xlsx-write': () => 'Mizan Farkı.xlsx' } }); assert.match(await soyle(h, 'mizan farkını aç'), /Mizan Farkı açıldı/); assert.ok(h.acik('beyanPanel')); assert.equal(h.el('beyanPanel').dataset.alt, 'mizanfark');
  assert.match(await soyle(h, 'excel indir'), /İndirilecek hazır tablo ya da fiş yok/); await sec(h, 'bolum_mizanfark', 0, dosya('kasim.csv', csv(ONCE))); await sec(h, 'bolum_mizanfark', 1, dosya('aralik.csv', csv(SIMDI)));
  assert.match(await soyle(h, 'excel indir'), /kaydedildi: Mizan Farkı\.xlsx/); assert.match(h.cagri.filter((c) => c[0] === 'xlsx-write').at(-1)[1].ad, /^Mizan Farkı/);
  for (const soz of ['Mizan farkını aç', 'mizan karşılaştırmasına geç', 'mizan kıyasını göster', 'open trial balance comparison']) assert.deepEqual(KOMUT.coz(soz).adimlar[0].p, { modul: 'mizanfark' }, soz); assert.equal(KOMUT.coz('mizan yükle').adimlar[0].id, 'dosya', 'mizan dosyası komutu değişmedi'); assert.equal(KOMUT.coz('mizan sağlığını aç').adimlar[0].id, 'bolum');
  const t = src('renderer/tembel.js'); assert.match(t, /const ALT = \{ mutabakat: 'beyan', sozlesme: 'beyan', mizanfark: 'beyan', malitablo: 'beyan', xml: 'masraf', banka: 'masraf', telefon: 'masraf' \};/); assert.match(src('pwa/mobil.js').slice(src('pwa/mobil.js').indexOf('const MODUL_SOZ')), /\['mizanfark', \//);
});

/* ================= 4) Kırmızı çizgiler ================= */
test('Kırmızı çizgiler: innerHTML / eval / ağ ve model çağrısı yok; ikinci ayrıştırıcı yok; Beyan grubunda tembel yüklenir, arka plan işi yok; PWA kabuğu ve test zinciri doğru', () => {
  const k = src('renderer/mizan_fark.js'); assert.doesNotMatch(k, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function|setAttribute\('on|\bfetch\(|XMLHttpRequest|WebSocket/); assert.doesNotMatch(k, /geminiRequest|geminiGenerate|triggerNow|generateAnswer|buildRecentContext|restartSockets|ipcFetch|gmKey/, 'mizan farkı yereldir');
  assert.doesNotMatch(k, /setInterval\(|bridge\.on\(/, 'geç yüklenmesi bir şey kaçırmaz'); assert.match(k, /B\.oku\(B\.metinOku\(DEN\.metinCoz\(u\)\), f\.name\)/); assert.match(k, /B\.sutunBul\(s\.satirlar\)/); assert.doesNotMatch(k, /store\.set\('mizanFark(?!Ayar)/, 'mizan saklanmaz'); assert.doesNotMatch(k, /HADLER|BEYAN\.|ORAN\b/, 'oran ve had içermez');
  const s = src('index.html'); assert.equal(s.split('src="renderer/mizan_fark.js"').length, 2); assert.match(s, /<template class="tembel" data-grup="beyan"><script src="renderer\/mizan_fark\.js"><\/script><\/template>/);
  const yer = (f) => s.indexOf(`<script src="renderer/${f}.js"></script>`); assert.ok(yer('beyanname_motoru') < yer('mizan_fark') && yer('sozlesme') < yer('mizan_fark') && yer('mizan_fark') < yer('tembel'), 'Beyan: Beyanname → Ekstre Mutabakatı → Sözleşme → Mizan Farkı');
  const p = JSON.parse(fs.readFileSync(path.join(kok, 'package.json'), 'utf8')); assert.match(p.scripts.posttest, /node test\/mizan_fark\.test\.js/); assert.match(p.scripts.posttest, /node test\/sesli_komut\.test\.js$/);
  const derle = require('../scripts/build-pwa.js'); assert.ok(derle.scriptList(s).includes('renderer/mizan_fark.js'));
});
