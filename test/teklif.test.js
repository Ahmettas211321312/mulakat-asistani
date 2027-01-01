'use strict';
// Teklif karşılaştırma ve pazarlık simülatörü: ay ay bordro motoru, net anlaşma, SGK tavan devri, pazarlık planı, model provası (istem ve yanıt denetimi) ve ekran
const { test } = require('node:test'); const assert = require('node:assert/strict'); const fs = require('node:fs'); const path = require('node:path'); const ExcelJS = require('exceljs');
const T = require('../renderer/teklif.js'); const F = require('../renderer/finans.js'); const XY = require('../renderer/xlsx_yaz.js'); const V = require('../renderer/veri.js'); const Y = require('../renderer/yedek.js'); const { sayfaAc, src } = require('./sahte_sayfa'); const { bekleyenle } = require('./had_bekleyen');
const h = (x) => (x && typeof x === 'object' ? x.v : x); const kr = (x) => Math.round(x * 100); const kok = path.join(__dirname, '..');
const bordro = (brut) => F.calistir('bordro', { yil: '2026', brut, tesvik: 'genel' }).tablolar.find((t) => t.ad === 'Bordro').satirlar;
const alan = (k, ad) => k.querySelectorAll('label').find((l) => l.textContent.startsWith(ad)).querySelector('input, select, textarea'); const yaz = (e, v) => { e.value = v; e.ates('change'); };

test('Sabit brütte sonuç finans.js bordro şablonuyla kuruşu kuruşuna aynıdır (net, kesilen vergi, işveren maliyeti; 12 ay)', () => {
  for (const brut of [33030, 47500.55, 60000, 120000, 297270, 450000]) {
    const b = bordro(brut); const r = T.hesapla({ ad: 'A', maas: brut }, { yil: 2026 }); assert.equal(r.aylar.length, 12);
    r.aylar.forEach((y, i) => { assert.equal(y.net, h(b[i][10]), `${brut} ${y.ad} net`); assert.equal(y.kesilen, h(b[i][8]), `${brut} ${y.ad} GV`); assert.equal(y.isveren, h(b[i][13]), `${brut} ${y.ad} maliyet`); assert.equal(y.sgk, h(b[i][2])); assert.equal(y.damga, h(b[i][9])); });
    assert.equal(kr(r.ozet.net), r.aylar.reduce((t, y) => t + kr(y.net), 0)); assert.equal(r.ozet.paket, r.ozet.net); assert.equal(r.ozet.netOrt, Math.round(kr(r.ozet.net) / 12) / 100);
  }
  assert.ok(T.hesapla({ ad: 'A', maas: 120000 }, { yil: 2026 }).ozet.ilkNet > T.hesapla({ ad: 'A', maas: 120000 }, { yil: 2026 }).ozet.sonNet, 'dilim yükseldikçe net düşer');
});

test('Net anlaşma: her ay yazılan net ele geçer; brüt ve işveren maliyeti dilimle birlikte artar; ters hesap kuruşu kuruşuna tutar', () => {
  const r = T.hesapla({ ad: 'N', tur: 'net', maas: 90000 }, { yil: 2026 }); assert.ok(r.aylar.every((y) => y.net === 90000), r.aylar.map((y) => y.net).join());
  assert.ok(r.aylar[11].brut > r.aylar[0].brut && r.aylar[11].isveren > r.aylar[0].isveren); assert.equal(r.ozet.net, 1080000); assert.equal(r.ozet.netOrt, 90000);
  // Bulunan brüt bir kuruş azalırsa net hedefin altında kalır: en küçük brüt bulundu
  const ilk = r.aylar[0].brut; assert.equal(T.hesapla({ ad: 'B', maas: ilk }, { yil: 2026 }).aylar[0].net, 90000); assert.ok(T.hesapla({ ad: 'B', maas: Math.round(ilk * 100 - 1) / 100 }, { yil: 2026 }).aylar[0].net < 90000);
  const ikr = T.hesapla({ ad: 'N', tur: 'net', maas: 80000, maasSayisi: 14 }, { yil: 2026 }); assert.deepEqual(ikr.aylar.map((y) => y.net), [80000, 80000, 80000, 80000, 80000, 160000, 80000, 80000, 80000, 80000, 80000, 160000]);
});

test('İkramiye, prim ve işe giriş primi ödendiği ayın matrahına girer; tavanı aşan ücret dışı ödeme izleyen iki aya devreder (5510 md. 80)', () => {
  const tavan = F.yilOran(2026).sgkTavan; const r = T.hesapla({ ad: 'K', maas: 150000, maasSayisi: 16, prim: 300000, primAy: 3, imza: 100000 }, { yil: 2026 });
  assert.deepEqual(r.aylar.map((y) => y.brut), [250000, 150000, 600000, 150000, 150000, 300000, 150000, 150000, 300000, 150000, 150000, 300000]); assert.equal(r.ozet.brut, 2800000);
  assert.equal(r.aylar[2].sgkMatrah, tavan); assert.equal(r.aylar[3].sgkMatrah, tavan, 'Mart’ta tavanı aşan prim Nisan matrahına eklendi'); assert.equal(r.aylar[4].sgkMatrah, tavan); assert.equal(r.aylar[1].sgkMatrah, 150000);
  assert.equal(r.aylar[6].sgkMatrah, 150000 + (300000 - tavan), 'Haziran ikramiyesinin aşan kısmı Temmuz’a devretti'); assert.equal(r.ozet.devirKalan, 300000 - tavan, 'Aralık’ta aşan kısım yıl sonunda devir olarak kalır');
  // Ücretin kendisi tavanı aşıyorsa devir olmaz: yalnız ücret DIŞI ödeme devreder
  assert.deepEqual(T.sgkMatrahi(400000, 0, [], tavan), { sm: tavan, kuyruk: [] }); const m = T.sgkMatrahi(100000, 300000, [], tavan); assert.equal(m.sm, tavan); assert.deepEqual(m.kuyruk, [{ t: 400000 - tavan, kalan: 2 }]);
  const iki = T.sgkMatrahi(100000, 0, [{ t: 500000, kalan: 1 }], tavan); assert.equal(iki.sm, tavan); assert.deepEqual(iki.kuyruk, [], 'iki ayı dolan devir düşer');
  // Yıl içinde iş değişimi: devreden matrah dilimi yükseltir, ilk ay neti düşer; başlangıç ayı kalan ayları hesaplar ve önceki prim sayılmaz
  const d = T.hesapla({ ad: 'D', maas: 120000, prim: 50000, primAy: 3 }, { yil: 2026, bas: 7, devir: 600000 }); assert.equal(d.aylar.length, 6); assert.equal(d.aylar[0].ad, 'Temmuz'); assert.equal(d.ozet.brut, 720000); assert.ok(d.aylar[0].net < T.hesapla({ ad: 'D', maas: 120000 }, { yil: 2026, bas: 7 }).aylar[0].net, 'devreden matrah dilimi yükseltti');
});

test('Yıl ve had kilidi: 2027 açık; tarifesi işlenmemiş yıl ve asgari ücretin altı hesaplanmaz; tahmin yazılmaz', () => {
  // Tabloda olmayan yıl ve tutarı işlenmemiş yıl (sınama kaydı): önceki yılın tarifesi kullanılmaz, kullanıcı tarifesi bilinen son yıla yönlendirilir
  assert.throws(() => T.hesapla({ ad: 'X', maas: 100000 }, { yil: 2028 }), /2028 ücret gelir vergisi tarifesi \(GVK md\. 103\) uygulamaya henüz işlenmedi: teklif hesaplanmadı, önceki yılın tarifesi kullanılmadı\. Yılı 2027 seçerek/); bekleyenle(['gv.tarifeUcret'], 2028, () => assert.throws(() => T.hesapla({ ad: 'X', maas: 100000 }, { yil: 2028 }), /2028 ücret gelir vergisi tarifesi.*işlenmedi/));
  assert.throws(() => T.hesapla({ ad: 'X', maas: 20000 }, { yil: 2026 }), /brüt asgari ücreti 33\.030,00 TL/); assert.throws(() => T.hesapla({ ad: 'X', tur: 'net', maas: 20000 }, { yil: 2026 }), /net asgari ücreti 28\.075,50 TL/);
  assert.throws(() => T.hesapla({ ad: 'X', maas: 40000 }, { yil: 2027 }), /X: 2027 brüt asgari ücreti 42\.966,00 TL; altında teklif hesaplanamaz/); assert.throws(() => T.hesapla({ ad: 'X', tur: 'net', maas: 30000 }, { yil: 2027 }), /X: 2027 net asgari ücreti 36\.521,10 TL/);
  assert.throws(() => T.temiz({ ad: '', maas: 5 }), /adını/); assert.throws(() => T.temiz({ ad: '__proto__', maas: 5 }), /adını/); assert.throws(() => T.temiz({ ad: 'A', maas: 0 }), /sıfırdan büyük/); assert.throws(() => T.temiz({ ad: 'A', maas: 5e4, prim: 'abc' }), /yıllık prim geçersiz/);
  const t = T.temiz({ id: 'a', ad: '  Kaya   Tekstil ', tur: 'x', maas: '120.000,50', maasSayisi: 99, primAy: 0, uzaktan: 9, not: 'n'.repeat(900) }, 7); assert.deepEqual([t.ad, t.tur, t.maas, t.maasSayisi, t.primAy, t.uzaktan, t.not.length, t.ts], ['Kaya Tekstil', 'brut', 120000.5, 12, 3, 0, 300, 7]);
  let l = []; for (let i = 0; i < T.EN_COK; i++) l = T.kaydet(l, { id: `t${i}`, ad: `Ş${i}`, maas: 50000 }, i); assert.throws(() => T.kaydet(l, { id: 'yeni', ad: 'Fazla', maas: 50000 }, 1), /En çok 12 teklif/); assert.equal(T.kaydet(l, { id: 't0', ad: 'Değişti', maas: 60000 }, 5).length, 12);
});

test('2027 bordrosu: sabit brütte finans.js 2027 şablonuyla kuruşu kuruşuna aynı; asgari ücret 42.966,00 → 36.521,10; SGK tavanı 386.694 TL; 2026 sonucu değişmez', () => {
  const bordro27 = (brut) => F.calistir('bordro', { yil: '2027', brut, tesvik: 'genel' }).tablolar.find((x) => x.ad === 'Bordro').satirlar;
  for (const brut of [42966, 47500.55, 60000, 120000, 386694, 500000]) {
    const b = bordro27(brut); const r = T.hesapla({ ad: 'A', maas: brut }, { yil: 2027 }); assert.equal(r.aylar.length, 12);
    r.aylar.forEach((y, i) => { assert.equal(y.net, h(b[i][10]), `${brut} ${y.ad} net`); assert.equal(y.kesilen, h(b[i][8]), `${brut} ${y.ad} GV`); assert.equal(y.isveren, h(b[i][13]), `${brut} ${y.ad} maliyet`); assert.equal(y.sgk, h(b[i][2])); assert.equal(y.damga, h(b[i][9])); });
  }
  // Asgari ücret (RG 25.12.2026): brüt 42.966,00 TL'nin neti her ay 36.521,10 TL; gelir ve damga vergisi istisna
  const a = T.hesapla({ ad: 'Asgari', maas: 42966 }, { yil: 2027 }); assert.ok(a.aylar.every((y) => y.net === 36521.1 && y.kesilen === 0 && y.damga === 0), a.aylar.map((y) => y.net).join()); assert.equal(a.ozet.net, 438253.2); assert.equal(T.hesapla({ ad: 'Asgari', tur: 'net', maas: 36521.1 }, { yil: 2027 }).aylar[0].brut, 42966);
  // 60.000 brüt, Ocak 2027: matrah 51.000 × %15 = 7.650 − asgari ücret istisnası 5.478,17 = 2.171,83; damga 129,29 → net 48.698,88. Aynı brüt 2026'da 47.356,63 idi
  const o = T.hesapla({ ad: 'B', maas: 60000 }, { yil: 2027 }); assert.deepEqual([o.aylar[0].net, o.aylar[0].kesilen, o.aylar[0].damga, o.aylar[0].sgk], [48698.88, 2171.83, 129.29, 8400]); assert.equal(T.hesapla({ ad: 'B', maas: 60000 }, { yil: 2026 }).aylar[0].net, 47356.63);
  // 2027 ücret dilimleri (337 S.No. GVK GT): 240.000 / 500.000 / 1.900.000 / 6.700.000. 100.000 brütte (matrah 85.000) Mart'ta kümülatif 255.000 ile %20'ye geçilir
  const y = T.hesapla({ ad: 'C', maas: 100000 }, { yil: 2027 }); assert.deepEqual(y.aylar.slice(0, 3).map((x) => x.kesilen), [7271.83, 7271.83, 8021.83]); assert.equal(y.ozet.net, 862055.99); assert.equal(T.hesapla({ ad: 'C', maas: 100000 }, { yil: 2026 }).aylar[2].kesilen > y.aylar[2].kesilen, true, '2026\'da ilk dilim 190.000 TL idi');
  // SGK tavanı 2027: 386.694 TL (asgari ücretin 9 katı); üstündeki brütte prim tavandan kesilir
  assert.equal(T.hesapla({ ad: 'D', maas: 500000 }, { yil: 2027 }).aylar[0].sgk, Math.round(386694 * 14) / 100); assert.equal(T.hesapla({ ad: 'D', maas: 500000 }, { yil: 2026 }).aylar[0].sgk, Math.round(297270 * 14) / 100);
  // Karşılaştırma ve pazarlık planı 2027 yılıyla kurulur; yılı verilmeyen motor çağrısı 2026'da kalır (geriye dönük hesaplar)
  const k = T.karsilastir([{ id: '1', ad: 'Kaya', maas: 120000 }, { id: '2', ad: 'Setur', tur: 'net', maas: 95000 }, { id: '3', ad: 'Eski asgari', maas: 33030 }], { yil: 2027 }); assert.deepEqual([k.satirlar.map((x) => x.teklif.ad), k.hata.map((x) => x.ad), k.ayar.yil], [['Setur', 'Kaya'], ['Eski asgari'], 2027]); assert.match(k.hata[0].mesaj, /2027 brüt asgari ücreti 42\.966,00 TL/);
  const pz = T.pazarlik({ id: '1', ad: 'Kaya', maas: 120000 }, { yil: 2027, hedef: 110000 }); assert.ok(pz.capa > pz.hedef && pz.hedef >= pz.alt); assert.equal(T.ayarTemiz(null).yil, 2026); assert.equal(T.ayarTemiz({ yil: 2027 }).yil, 2027);
});

test('Açılış yılı: ekran tarifesi işlenmiş güncel yılla açılır; 1.1.2027\'den beri 2027. Eski kayıttaki 2026 taşınmaz, elle seçilen yıl korunur', () => {
  assert.deepEqual(['2026-12-27', '2026-12-31', '2027-01-01', '2027-06-30', '2028-02-04'].map((t) => T.varsayilanYil(t)), [2026, 2026, 2027, 2027, 2027]); assert.deepEqual([T.yillar('2026-12-27'), T.yillar('2027-01-01'), T.yillar('2028-02-04')], [[2026, 2027], [2026, 2027], [2026, 2027, 2028]]);
  // Kayıt yok ya da 2026'da yazılmış eski ayar (yilElle yok): 2027'de 2027 ile açılır; diğer alanlar korunur
  assert.deepEqual(T.ekranAyari(null, '2027-01-04'), { yil: 2027, bas: 1, devir: 0, mevcut: 0, hedef: 0, alt: 0, tesvik: 'genel', yilElle: false }); assert.deepEqual(T.ekranAyari({ yil: 2026, bas: 3, hedef: 95000, tesvik: 'imalat' }, '2027-01-04'), { yil: 2027, bas: 3, devir: 0, mevcut: 0, hedef: 95000, alt: 0, tesvik: 'imalat', yilElle: false });
  // Kullanıcı yılı kendi seçtiyse (2026 teklifini görmek için) o yıl kalır; 2026'da varsayılan 2026'ydı
  assert.equal(T.ekranAyari({ yil: 2026, yilElle: true }, '2027-01-04').yil, 2026); assert.equal(T.ekranAyari({ yil: 2027, yilElle: true }, '2026-12-27').yil, 2027); assert.equal(T.ekranAyari(null, '2026-12-27').yil, 2026); assert.equal(T.ekranAyari({ yil: 2026, yilElle: 'evet' }, '2027-01-04').yil, 2027, 'yalnız true işaret sayılır');
});

test('Karşılaştırma: yan haklarla yıllık paket sıralanır, fark en iyiye göredir; hesaplanamayan teklif nedeniyle ayrı döner', () => {
  const k = T.karsilastir([{ id: '1', ad: 'A', maas: 120000 }, { id: '2', ad: 'B', tur: 'net', maas: 80000, yanAylik: 6000, yanYillik: 24000 }, { id: '3', ad: 'C', maas: 10 }], { yil: 2026 });
  assert.deepEqual(k.satirlar.map((r) => r.teklif.ad), ['B', 'A']); assert.equal(k.satirlar[0].ozet.yan, 96000); assert.equal(k.satirlar[0].ozet.paket, 960000 + 96000); assert.equal(k.satirlar[0].fark, 0);
  assert.equal(kr(k.satirlar[1].fark), kr(k.satirlar[1].ozet.paket) - kr(k.satirlar[0].ozet.paket)); assert.ok(k.satirlar[1].fark < 0); assert.equal(k.hata.length, 1); assert.match(k.hata[0].mesaj, /^C: .*asgari/);
  // Başka teklifin paketini yakalamak için gereken brüt: bulunan maaş hedefi tutturur, bir kuruş azı tutturmaz
  const g = T.esdegerMaas({ ad: 'A', maas: 120000 }, { yil: 2026 }, 1056000); assert.ok(T.hesapla({ ad: 'A', maas: g }, { yil: 2026 }).ozet.paket >= 1056000); assert.ok(T.hesapla({ ad: 'A', maas: Math.round(g * 100 - 1) / 100 }, { yil: 2026 }).ozet.paket < 1056000);
  assert.deepEqual([T.tutarOku('120.000 brüt'), T.tutarOku('95 bin net'), T.tutarOku('110k'), T.tutarOku('net 85.500 TL'), T.tutarOku('görüşülecek'), T.tutarOku('5')], [{ maas: 120000, tur: 'brut' }, { maas: 95000, tur: 'net' }, { maas: 110000, tur: 'brut' }, { maas: 85500, tur: 'net' }, null, null]);
});

test('Pazarlık planı: çapa > hedef ≥ alt sınır; gereken brüt o neti verir; takas seçenekleri aynı farkı kapatır; cümleler rakamları taşır', () => {
  const t = { id: '1', ad: 'Setur', maas: 120000 }; const a = { yil: 2026, mevcut: 70000, hedef: 95000 }; const p = T.pazarlik(t, a); const taban = T.hesapla(t, a);
  assert.equal(p.teklifNet, taban.ozet.netOrt); assert.equal(p.hedef, 95000); assert.equal(p.capa, 102000); assert.equal(p.alt, p.teklifNet); assert.equal(p.artis, Math.round((p.teklifNet / 70000 - 1) * 1000) / 10); assert.ok(!p.zaten);
  for (const s of p.seviye.slice(0, 2)) { const r = T.hesapla({ ...t, maas: s.maas }, a).ozet.netOrt; assert.ok(r >= s.net && r - s.net < 1, `${s.ad}: ${r} ≈ ${s.net}`); } assert.equal(p.seviye[2].maas, 120000);
  assert.equal(p.acik, Math.round((95000 - p.teklifNet) * 12 * 100) / 100); const imza = p.takas.find((x) => x.ad === 'İşe giriş primi'); const netIle = T.hesapla({ ...t, imza: imza.tutar }, a).ozet.net; assert.ok(netIle >= taban.ozet.net + p.acik && netIle - (taban.ozet.net + p.acik) < 1);
  assert.equal(p.takas.find((x) => x.ad === 'Aylık yan hak').tutar, Math.round(p.acik / 12 * 100) / 100); assert.ok(p.takas.some((x) => x.ad === 'Yıllık prim artışı'));
  assert.match(p.cumle.tr[0], /aylık net 102\.000 TL/); assert.match(p.cumle.tr[2], /net 95\.000 TL/); assert.equal(p.cumle.tr[3], `Alt sınır: "Net ${Math.round(p.alt).toLocaleString('tr-TR')} TL'nin altı benim için ileri bir adım olmuyor."`, 'tekliften düşük mevcut maaş cümleye girmez'); assert.ok(!/70[.,]000/.test([...p.cumle.tr, ...p.cumle.en].join(' ')) && p.uyari.some((u) => /mevcut maaşını söyleme/.test(u)));
  const ust = T.pazarlik(t, { yil: 2026, mevcut: 90000, hedef: 100000 }); assert.equal(ust.alt, 90000, 'teklif mevcut maaşın altındaysa alt sınır mevcut maaştır'); assert.match(ust.cumle.tr[3], /Şu an aylık net 90\.000 TL alıyorum; net 90\.000 TL'nin altı/); assert.match(ust.cumle.en[3], /I currently earn 90,000 TRY net per month; below 90,000 TRY net/); assert.ok(!ust.uyari.some((u) => /söyleme/.test(u))); assert.match(p.cumle.en[0], /102,000 TRY net per month/); assert.match(T.planMetni(p), /Hedef: net 95\.000,00 TL → brüt [\d.]+,\d\d TL/);
  // Hedef yazılmadıysa teklifin %10 üstü ve uyarı; teklif hedefin üstündeyse rakam zorlanmaz
  const q = T.pazarlik(t, { yil: 2026 }); assert.equal(q.hedef, Math.ceil(q.teklifNet * 1.1 / 500) * 500); assert.match(q.uyari[0], /Hedef net yazılmadı/); const z = T.pazarlik(t, { yil: 2026, hedef: 50000, alt: 40000 }); assert.ok(z.zaten && !z.takas.length); assert.match(z.cumle.tr[0], /Teklif hedefinin üstünde/);
  assert.equal(T.pazarlik(t, { yil: 2026, hedef: 60000, alt: 90000 }).hedef, 90000, 'hedef alt sınırın altında kalamaz'); assert.equal(T.pazarlik({ ...t, tur: 'net', maas: 90000 }, { yil: 2026, hedef: 100000 }).seviye[1].birim, 'net');
});

test('Pazarlık provası: istem yalnız teklif özetini ve görüşmeyi taşır; modelin yanıtı alan alan ve sınırıyla alınır, bozuk yanıt reddedilir', () => {
  const p = T.pazarlik({ id: '1', ad: 'Setur', maas: 120000, not: 'GİZLİ NOT' }, { yil: 2026, mevcut: 70000, hedef: 95000 }); const i = T.provaIstemi(p, [{ kim: 'ik', metin: 'Teklifimiz bu.' }, { kim: 'aday', metin: 'x'.repeat(5000) }], false);
  assert.match(i, /Setur şirketinin deneyimli İK iş ortağısın/); assert.match(i, /aylık brüt 120\.000,00 TL/); assert.match(i, /YALNIZ şu JSON nesnesini yaz/); assert.match(i, /İK: Teklifimiz bu\./); assert.ok(i.length < 2600, 'aday cevabı sınırlanır'); assert.ok(!/GİZLİ NOT|70\.000|95\.000/.test(i), 'not, mevcut maaş ve hedef modele gitmez');
  assert.match(T.provaIstemi(p, [], true), /İngilizce yaz[\s\S]*Görüşmeyi sen başlat/);
  assert.deepEqual(T.provaCoz('```json\n{"ik":"Bütçemiz sınırlı.","not":"Gerekçeni somutlaştır.","bitti":false,"fazla":"<script>"}\n```'), { ik: 'Bütçemiz sınırlı.', not: 'Gerekçeni somutlaştır.', bitti: false });
  assert.equal(T.provaCoz(JSON.stringify({ ik: 'a'.repeat(900), bitti: 'evet' })).ik.length, T.PROVA.yanit); assert.equal(T.provaCoz('{"ik":"x","bitti":"true"}').bitti, false);
  for (const kotu of ['', 'merhaba', '{"ik":""}', '{bozuk', `{"ik":"x"}${' '.repeat(30000)}`]) assert.throws(() => T.provaCoz(kotu), /yeniden dene/);
});

test('Excel ve grafik: özet ve her teklifin bordrosu ayrı sayfada, toplamlar tutar; depo şeması ve yedek yeni kayıtları taşır', async () => {
  const k = T.karsilastir([{ id: '1', ad: 'Kaya [Tekstil]: A/Ş', maas: 120000, prim: 60000 }, { id: '2', ad: 'B', tur: 'net', maas: 90000 }], { yil: 2026 }); const b = T.excelBelge(k); assert.deepEqual(b.sayfalar.map((s) => s.ad.length <= 31 && !/[[\]:*?/\\]/.test(s.ad)), [true, true, true]);
  const w = new ExcelJS.Workbook(); await w.xlsx.load(await XY.yaz(ExcelJS, b)); assert.equal(w.worksheets.length, 3); assert.equal(w.worksheets[0].name, 'Karşılaştırma'); assert.equal(w.worksheets[0].getRow(2).getCell(1).value, 'B'); assert.equal(w.worksheets[1].rowCount, 14, 'başlık + 12 ay + toplam');
  const g = T.grafik(k); assert.equal(g.tur, 'cizgi'); assert.equal(g.seriler.length, 2); assert.equal(g.etiketler.length, 12); assert.equal(T.grafik({ satirlar: [] }), null);
  // 2027 karşılaştırması da aynı biçimde Excel'e çıkar
  const k27 = T.karsilastir([{ id: '1', ad: 'Kaya', maas: 120000 }, { id: '2', ad: 'B', tur: 'net', maas: 90000 }], { yil: 2027 }); const w27 = new ExcelJS.Workbook(); await w27.xlsx.load(await XY.yaz(ExcelJS, T.excelBelge(k27))); assert.equal(w27.worksheets.length, 3); assert.equal(w27.worksheets[1].rowCount, 14); assert.equal(T.grafik(k27).seriler.length, 2);
  const temiz = V.clean('teklifler', [{ id: 't1', ad: 'A', maas: 120000, tur: 'net', maasSayisi: 14, fazla: 1 }, { id: 'kötü id', ad: 'B', maas: 5e4 }, { id: 't3', ad: '__proto__', maas: 5e4 }, { id: 't4', ad: 'C', maas: -1 }]); assert.deepEqual(temiz.map((x) => x.id), ['t1']); assert.ok(!('fazla' in temiz[0]) && temiz[0].maasSayisi === 14);
  assert.deepEqual(V.clean('teklifAyar', { yil: 2027, bas: 13, hedef: 95000, x: 1 }), { yil: 2027, yilElle: false, bas: 1, devir: 0, mevcut: 0, hedef: 95000, alt: 0, tesvik: 'genel' }); assert.deepEqual([V.clean('teklifAyar', { yil: 2026, yilElle: true }).yilElle, V.clean('teklifAyar', { yil: 2026, yilElle: 'evet' }).yilElle, V.clean('teklifAyar', { yil: 2026 }).yilElle], [true, false, false], 'elle seçim işareti yalnız true olarak saklanır');
  const yedek = Y.create({ teklifler: [{ id: 't1', ad: 'A', maas: 120000, ts: 5 }], teklifAyar: { yil: 2026, hedef: 95000 } }); assert.equal(JSON.parse(yedek).bicim, 5); assert.equal(JSON.parse(Y.create({ teklifAyar: { yil: 2026 } })).bicim, 1, 'ayar tek başına biçimi yükseltmez');
  const m = Y.mergeInto({ teklifler: [{ id: 't1', ad: 'ESKİ', maas: 1e5, ts: 1 }, { id: 't2', ad: 'B', maas: 9e4, ts: 2 }] }, Y.parse(yedek).veri); assert.deepEqual(m.teklifler.map((x) => x.ad), ['B', 'A'], 'aynı kimlikte en yeni kalır, öbür kayıt silinmez'); assert.match(Y.summary(Y.parse(yedek).veri), /1 teklif/);
  assert.throws(() => Y.parse(JSON.stringify({ uygulama: 'CopilotPRO', tur: 'yedek', bicim: 6, veri: { teklifler: [{ id: 't', ad: 'A', maas: 5e4 }] } })), /yeni bir sürüm/);
});

test('Ekran: teklif eklenir, karşılaştırma tablosu ve Excel çıkar, pazarlık planı kopyalanır; başvurudan alınır, silinince iz yazılır (bilgisayar ve telefon)', async () => {
  for (const mobil of [false, true]) {
    const p = sayfaAc({ mobil, seed: { basvurular: [{ id: 'b1', sirket: 'Setur', pozisyon: 'Uzman', asama: 'teklif', teklif: '95 bin net', ts: 1 }, { id: 'b2', sirket: 'PwC', asama: 'ik', teklif: '80.000', ts: 1 }] } });
    assert.ok(p.run("MODUL.ac('prova','teklif')")); const k = p.el('bolum_teklif'); assert.ok(k.textContent.includes('Henüz teklif yok')); p.dugme(k, 'Yeni Teklif').click();
    yaz(alan(k, 'Şirket / teklif adı'), 'Kaya Tekstil'); yaz(alan(k, 'Aylık maaş'), '120.000'); yaz(alan(k, 'Yıllık prim'), '60.000'); p.dugme(k, 'Teklifi Kaydet').click(); assert.match(p.toast(), /Teklif kaydedildi/);
    assert.equal(p.db.teklifler.length, 1); assert.deepEqual([p.db.teklifler[0].ad, p.db.teklifler[0].maas, p.db.teklifler[0].prim, p.db.teklifler[0].tur], ['Kaya Tekstil', 120000, 60000, 'brut']);
    p.dugme(k, 'Başvurulardan Al').click(); assert.match(p.toast(), /1 teklif başvuru panosundan alındı/); assert.deepEqual(p.db.teklifler.map((x) => [x.ad, x.tur, x.maas]), [['Kaya Tekstil', 'brut', 120000], ['Setur', 'net', 95000]]); assert.ok(!p.dugme(k, 'Başvurulardan Al'), 'aynı başvuru ikinci kez alınmaz');
    assert.ok(k.textContent.includes('En yüksek paket') && k.textContent.includes('Setur (net)')); const tablo = k.querySelectorAll('table')[0]; assert.equal(tablo.querySelectorAll('tr').length, 3);
    p.dugme(k, 'Karşılaştırma (.xlsx)').click(); await p.tik(); const x = p.cagri.find((c) => c[0] === 'xlsx-write'); assert.equal(x[1].sayfalar.length, 3); assert.equal(x[1].sayfalar[0].satirlar[0][0], 'Setur');
    // Ayar değişince bölüm bir tur sonra yeniden kurulur: Tab ile geçilen kutu odakta kalır, basılmış düğmenin tıklaması kaybolmaz
    const eski = alan(k, 'Hedef aylık net'); const plan0 = p.dugme(k, 'Pazarlık Planı'); yaz(eski, '95.000'); assert.equal(p.db.teklifAyar.hedef, 95000, 'değer hemen kaydedilir'); alan(k, 'Alt sınır net').focus(); assert.ok(k.contains(eski) && k.contains(plan0), 'kurulum ertelendi');
    p.ilerlet(1); assert.ok(!k.contains(eski) && alan(k, 'Hedef aylık net').value === '95.000'); assert.equal(p.sayfa.document.activeElement, alan(k, 'Alt sınır net'), 'odak sıradaki kutuda'); assert.ok(k.contains(p.sayfa.document.activeElement));
    const olay = (ad) => (p.sayfa.belgeOlay[ad] || []).forEach((f) => f({})); const eski2 = alan(k, 'Mevcut aylık net'); olay('pointerdown'); yaz(eski2, '70.000'); p.ilerlet(5); assert.ok(k.contains(eski2), 'fare basılıyken kurulmaz: tıklanan düğme yerinde kalır'); olay('pointerup'); p.ilerlet(1); assert.ok(!k.contains(eski2) && alan(k, 'Mevcut aylık net').value === '70.000');
    const eski3 = alan(k, 'Mevcut aylık net'); olay('pointerdown'); yaz(eski3, ''); p.ilerlet(1400); assert.ok(k.contains(eski3)); p.ilerlet(200); assert.ok(!k.contains(eski3), 'fare bırakılmadıysa 1,5 sn sonra yine de kurulur'); olay('pointerup'); assert.equal(p.db.teklifAyar.mevcut, 0);
    p.dugme(k, 'Pazarlık Planı').click(); assert.ok(k.textContent.includes('Pazarlık planı:') && k.textContent.includes('İlk söyleyeceğin rakam (çapa)') && k.textContent.includes('Opening:'));
    p.dugme(k, 'Planı Kopyala').click(); assert.match(p.giden('clipboard-write').at(-1)[1], /Pazarlık planı: /); assert.ok(k.textContent.includes('Model destekli pazarlık provası kapalı'), 'ayar kapalıyken prova düğmesi yok'); assert.ok(!p.dugme(k, 'Provayı Başlat'));
    assert.equal(alan(k, 'Yıl').value, '2026', 'sahte saat 27.12.2026: açılış yılı 2026'); yaz(alan(k, 'Yıl'), '2027'); p.ilerlet(1); assert.ok(!k.textContent.includes('Hesaplanamayan teklif') && k.textContent.includes('2027 · Ocak–Aralık (12 ay)'), '2027 kilidi açık: 2027 tarifesiyle hesaplanır'); assert.deepEqual([p.db.teklifAyar.yil, p.db.teklifAyar.yilElle], [2027, true]); yaz(alan(k, 'Yıl'), '2026'); p.ilerlet(1); assert.ok(k.textContent.includes('2026 · Ocak–Aralık (12 ay)') && !k.textContent.includes('Hesaplanamayan teklif')); assert.deepEqual([p.db.teklifAyar.yil, p.db.teklifAyar.yilElle], [2026, false], 'açılış yılına dönülünce elle seçim işareti kalkar');
    p.dugme(k, 'Teklifi Düzenle').click(); const sil = p.dugme(k, 'Teklifi Sil'); sil.click(); assert.equal(sil.textContent, 'Emin?'); sil.click(); assert.equal(p.db.teklifler.length, 1); assert.ok(Object.keys(p.db.silinenler).some((x) => x.startsWith('t:')), 'silme izi');
    assert.equal(p.cagri.filter((c) => /llm|gemini/i.test(String(c[0]))).length, 0, 'karşılaştırma ve plan model çağırmaz');
  }
});

test('Ekran 2027: saat 2027 olunca Teklif 2027 ile açılır ve 2027 bordrosuyla hesaplar; eski kayıttaki 2026 taşınmaz, elle seçim kalıcıdır; Stüdyo şablonları da 2027 ile açılır (bilgisayar ve telefon)', async () => {
  const T27 = [{ id: 't1', ad: 'Kaya Tekstil', tur: 'brut', maas: 120000, ts: 1 }, { id: 't2', ad: 'Setur', tur: 'net', maas: 95000, ts: 2 }]; const an = Date.UTC(2027, 0, 4, 9); const basliklar = (k) => k.textContent.match(/20\d\d · [^ ]+–Aralık \(\d+ ay\)/)[0];
  for (const mobil of [false, true]) {
    // Kayıtta 2026'da yazılmış eski ayar var (yıl 2026, elle seçim işareti yok): 2027'de ekran 2027 ile açılır, öbür alanlar korunur
    const p = sayfaAc({ mobil, an, seed: { teklifler: T27, teklifAyar: { yil: 2026, hedef: 95000 } } }); assert.ok(p.run("MODUL.ac('prova','teklif')")); const k = p.el('bolum_teklif');
    assert.equal(alan(k, 'Yıl').value, '2027'); assert.deepEqual(alan(k, 'Yıl').querySelectorAll('option').map((o) => o.value), ['2026', '2027']); assert.equal(basliklar(k), '2027 · Ocak–Aralık (12 ay)'); assert.ok(!k.textContent.includes('Hesaplanamayan teklif')); assert.equal(alan(k, 'Hedef aylık net').value, '95.000');
    // 120.000 brüt, Ocak 2027: matrah 102.000 × %15 = 15.300 − 5.478,17 = 9.821,83; damga 584,69 → net 91.593,48. Net anlaşma her ay 95.000
    const satirlar = k.querySelectorAll('table')[0].querySelectorAll('tr').map((r) => r.querySelectorAll('td,th').map((c) => c.textContent)); assert.deepEqual(satirlar.slice(1), [['Setur (net)', '95.000,00', '95.000,00', '95.000,00', '95.000,00', '1.140.000,00', '0,00', '1.140.000,00', '0,00'], ['Kaya Tekstil', '120.000,00', '84.096,20', '91.593,48', '81.179,53', '1.009.154,39', '0,00', '1.009.154,39', '-130.845,61']]);
    p.dugme(k, 'Karşılaştırma (.xlsx)').click(); await p.tik(); const x = p.cagri.find((c) => c[0] === 'xlsx-write'); assert.equal(x[1].ad, 'Teklif Karşılaştırma 2027'); assert.equal(x[1].sayfalar.map((s) => s.ad).join(), 'Karşılaştırma,1-Setur,2-Kaya Tekstil');
    p.dugme(k, 'Pazarlık Planı').click(); assert.ok(k.textContent.includes('teklifin ortalama neti 84.096,20 TL') && k.textContent.includes('Hedef95.000,00137.790,21'), 'plan 2027 bordrosuyla: 95.000 net için gereken brüt');
    // 2026 asgari ücretiyle (33.030) ya da altında teklif 2027'de hesaplanamaz: 2027 brüt asgari ücreti 42.966,00 TL
    p.dugme(k, 'Yeni Teklif').click(); yaz(alan(k, 'Şirket / teklif adı'), 'Düşük'); yaz(alan(k, 'Aylık maaş'), '40.000'); p.dugme(k, 'Teklifi Kaydet').click(); assert.ok(k.textContent.includes('Hesaplanamayan teklif') && k.textContent.includes('Düşük: 2027 brüt asgari ücreti 42.966,00 TL'));
    // Ayar değişince elle seçim işareti gelmez; yıl elle 2026 yapılınca kalıcı olur ve sonraki açılışta korunur
    yaz(alan(k, 'Hedef aylık net'), '99.000'); p.ilerlet(1); assert.deepEqual([p.db.teklifAyar.yil, p.db.teklifAyar.yilElle, p.db.teklifAyar.hedef], [2027, false, 99000]); yaz(alan(k, 'Yıl'), '2026'); p.ilerlet(1); assert.deepEqual([p.db.teklifAyar.yil, p.db.teklifAyar.yilElle], [2026, true]); assert.equal(basliklar(k), '2026 · Ocak–Aralık (12 ay)'); assert.ok(!k.textContent.includes('Hesaplanamayan teklif'), '40.000 TL 2026 asgari ücretinin üstünde');
    // Açılış yılına (2027) dönülünce işaret kalkar: ekran sonraki yıl yine takvimi izler. Sonra 2026 yeniden elle seçilir
    yaz(alan(k, 'Yıl'), '2027'); p.ilerlet(1); assert.deepEqual([p.db.teklifAyar.yil, p.db.teklifAyar.yilElle], [2027, false]); yaz(alan(k, 'Yıl'), '2026'); p.ilerlet(1); assert.deepEqual([p.db.teklifAyar.yil, p.db.teklifAyar.yilElle], [2026, true]);
    const p2 = sayfaAc({ mobil, an, seed: { teklifler: T27, teklifAyar: structuredClone(p.db.teklifAyar) } }); p2.run("MODUL.ac('prova','teklif')"); assert.equal(alan(p2.el('bolum_teklif'), 'Yıl').value, '2026', 'elle seçilen yıl korunur'); assert.equal(basliklar(p2.el('bolum_teklif')), '2026 · Ocak–Aralık (12 ay)');
    // Stüdyo: bordro ve amortisman şablonlarının yılı 2027 ile açılır; varsayılan 60.000 brütün Ocak 2027 neti 48.698,88 TL
    const s = p.el('studyoSablon'); const f = p.el('studyoSablonForm'); s.value = 'amortisman'; s.ates('change'); assert.equal(alan(f, 'Alım yılı').value, '2027'); s.value = 'bordro'; s.ates('change'); assert.equal(alan(f, 'Yıl').value, '2027'); p.el('studyoHesapla').click(); await p.tik(); assert.match(p.el('studyoSonuc').textContent, /Ocak net48\.698,88Aralık net44\.404,93/);
    assert.equal(p.cagri.filter((c) => /llm|gemini/i.test(String(c[0]))).length, 0, 'hesap model çağırmaz');
  }
  // Saat 2026'dayken (sahte saatin varsayılanı 27.12.2026) ekran ve Stüdyo 2026 ile açılır: geriye dönük davranış aynı
  const e = sayfaAc({ seed: { teklifler: T27 } }); e.run("MODUL.ac('prova','teklif')"); assert.equal(alan(e.el('bolum_teklif'), 'Yıl').value, '2026'); assert.equal(basliklar(e.el('bolum_teklif')), '2026 · Ocak–Aralık (12 ay)'); e.el('studyoSablon').value = 'bordro'; e.el('studyoSablon').ates('change'); assert.equal(alan(e.el('studyoSablonForm'), 'Yıl').value, '2026');
  // Tarifesi işlenmemiş bir yılda (2028) ekran tarifesi bilinen son yılla açılır; 2028 seçilince hesap yapılmaz, önceki yılın tarifesi kullanılmaz
  const g = sayfaAc({ an: Date.UTC(2028, 1, 4, 9), seed: { teklifler: T27 } }); g.run("MODUL.ac('prova','teklif')"); const kg = g.el('bolum_teklif'); assert.equal(alan(kg, 'Yıl').value, '2027'); assert.deepEqual(alan(kg, 'Yıl').querySelectorAll('option').map((o) => o.value), ['2026', '2027', '2028']); yaz(alan(kg, 'Yıl'), '2028'); g.ilerlet(1); assert.ok(kg.textContent.includes('Hesaplanamayan teklif') && kg.textContent.includes('2028 ücret gelir vergisi tarifesi (GVK md. 103) uygulamaya henüz işlenmedi'));
});
test('Pazarlık provası ekranı: Ayarlar’da varsayılan kapalı; açılınca her tur tek istek gider, dinlerken ve anahtarsız çalışmaz', async () => {
  const p = sayfaAc({ seed: { gmKey: 'AIza-test-anahtar', teklifler: [{ id: 't1', ad: 'Setur', maas: 120000, ts: 1 }] } }); const chk = p.el('pazarlikChk'); assert.equal(chk.checked, false); assert.notEqual(p.db.pazarlikProva, true);
  const istekler = []; p.run('var __cevaplar = []'); p.ctx.__kayit = istekler; p.run('geminiGenerateText = async (o) => { __kayit.push(o); const c = __cevaplar.shift(); if (c instanceof Error) throw c; return { text: c }; }');
  p.run("MODUL.ac('prova','teklif')"); const k = p.el('bolum_teklif'); p.dugme(k, 'Pazarlık Planı').click(); assert.ok(!p.dugme(k, 'Provayı Başlat')); chk.click(); assert.equal(p.db.pazarlikProva, true); assert.ok(p.dugme(k, 'Provayı Başlat'));
  p.run('isListening = true'); p.dugme(k, 'Provayı Başlat').click(); await p.tik(); assert.match(p.toast(), /önce Dinlemeyi durdur/); assert.equal(istekler.length, 0); p.run('isListening = false');
  p.run('__cevaplar.push(JSON.stringify({ ik: "Teklifimiz 120 bin brüt, ne düşünüyorsunuz?", not: "", bitti: false }))'); p.dugme(k, 'Provayı Başlat').click(); for (let i = 0; i < 6; i++) await p.tik();
  assert.equal(istekler.length, 1); assert.equal(istekler[0].background, true); assert.ok(istekler[0].body.contents[0].parts[0].text.includes('İK iş ortağısın')); assert.ok(k.textContent.includes('İK: Teklifimiz 120 bin brüt'));
  const t = k.querySelectorAll('textarea').find((x) => x.className === 'pz-cevap'); p.dugme(k, 'Cevabı İK’ya Gönder').click(); assert.match(p.toast(), /Önce cevabını yaz/); assert.equal(istekler.length, 1);
  t.value = 'Beklentim net 102 bin.'; p.run('__cevaplar.push(new Error("kota doldu"))'); p.dugme(k, 'Cevabı İK’ya Gönder').click(); for (let i = 0; i < 6; i++) await p.tik(); assert.match(p.toast(), /Prova yanıtı alınamadı: kota doldu/); assert.ok(!k.textContent.includes('Sen: Beklentim'), 'başarısız turda cevap geçmişe yazılmaz');
  const t2 = k.querySelectorAll('textarea').find((x) => x.className === 'pz-cevap'); t2.value = 'Beklentim net 102 bin.'; p.run('__cevaplar.push(JSON.stringify({ ik: "En çok 125 bin brüt.", not: "Gerekçeni somutlaştır.", bitti: true }))'); p.dugme(k, 'Cevabı İK’ya Gönder').click(); for (let i = 0; i < 6; i++) await p.tik();
  assert.equal(istekler.length, 3); assert.ok(istekler[2].body.contents[0].parts[0].text.includes('ADAY: Beklentim net 102 bin.')); assert.ok(k.textContent.includes('Koç: Gerekçeni somutlaştır.') && k.textContent.includes('Prova bitti')); assert.ok(!JSON.stringify(p.db).includes('Beklentim net 102'), 'prova metni depoya yazılmaz');
  p.dugme(k, 'Provayı Sıfırla').click(); assert.ok(p.dugme(k, 'Provayı Başlat')); const a = sayfaAc({ seed: { dgKey: 'demo', pazarlikProva: true, teklifler: [{ id: 't1', ad: 'Setur', maas: 120000, ts: 1 }] } }); a.run("MODUL.ac('prova','teklif')"); a.dugme(a.el('bolum_teklif'), 'Pazarlık Planı').click(); a.dugme(a.el('bolum_teklif'), 'Provayı Başlat').click(); await a.tik(); assert.match(a.toast(), /Gemini API anahtarını gir/);
});

test('Kırmızı çizgiler: yeni dosyada innerHTML / eval / doğrudan ağ yok; sayfada bir kez ve doğru sırada yüklenir; canlı hat adları geçmez; test zincirinde', () => {
  const k = src('renderer/teklif.js'); assert.doesNotMatch(k, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function|setAttribute\('on|\bfetch\(|XMLHttpRequest|WebSocket/); assert.doesNotMatch(k, /geminiRequest|triggerNow|generateAnswer|buildRecentContext|restartSockets/);
  assert.equal((k.match(/geminiGenerateText\(/g) || []).length, 1, 'tek model çağrısı: pazarlık provası'); assert.match(k, /if \(!provaAcik\(\)\) \{[^\n]*return; \}/, 'ayar kapalıyken prova kutusu kurulmaz'); assert.match(k, /if \(isListening \|\| isStarting\) return showToast\('Prova için önce Dinlemeyi durdur\.'/);
  const s = src('index.html'); const sira = (ad) => s.indexOf(`<script src="renderer/${ad}.js">`); assert.equal(s.split('src="renderer/teklif.js"').length, 2); assert.ok(sira('basvuru') > 0 && sira('basvuru') < sira('teklif') && sira('teklif') < sira('sesli_niyet'));
  assert.match(s, /<input id="pazarlikChk" type="checkbox"> Pazarlık provası<\/label>/); assert.ok(!/id="pazarlikChk"[^>]*checked/.test(s), 'varsayılan kapalı');
  for (const f of ['renderer/app.js', 'renderer/ozellikler.js']) assert.ok(!/TEKLIF\b|teklifler/.test(src(f)), `${f} canlı hat teklif modülünü çağırmaz`);
  const p = JSON.parse(fs.readFileSync(path.join(kok, 'package.json'), 'utf8')); assert.match(p.scripts.posttest, /node test\/teklif\.test\.js/); assert.deepEqual(Object.keys(p.dependencies), ['electron-updater', 'exceljs']);
});
