// Hesap motoru (Ö3), beyan takvimi (Ö4) ve "emin değilim" sinyali (Ö12) — yerel birim testleri (sıfır API çağrısı)
// Çalıştır: node test/hesap.test.js
'use strict';
const assert = require('assert');
const H = require('../renderer/hesap.js');

let passed = 0;
let failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ✓ ' + name); } catch (err) { failed++; console.log('  ✗ ' + name + '\n      ' + err.message); }
}
const C = (q, isEn = false) => H.compute(q, { isEn });
const NOW = new Date(2026, 11, 20); // 20.12.2026
const D = (q, isEn) => H.deadlineFor(q, NOW, isEn);

console.log('\nÖ3: Sayı ayrıştırma (belirsizde null)');
test('parseNum: TR binlik/ondalık, EN binlik yalnız İngilizcede, belirsiz biçim null', () => {
  assert.strictEqual(H.parseNum('100.000'), 100000);
  assert.strictEqual(H.parseNum('100.000,50'), 100000.5);
  assert.strictEqual(H.parseNum('1,5'), 1.5);
  assert.strictEqual(H.parseNum('35.20'), 35.2);
  assert.strictEqual(H.parseNum('250000'), 250000);
  assert.strictEqual(H.parseNum('100,000'), null, 'TR: 100,000 belirsiz');
  assert.strictEqual(H.parseNum('100,000', true), 100000);
  assert.strictEqual(H.parseNum('1.2.3'), null);
});
test('extractMoney: para birimi olmayan sayı (hesap kodu, yıl, gün) alınmaz; bin/milyon çarpanı', () => {
  assert.deepStrictEqual(H.extractMoney('153 ve 320 hesap, 2026 yılı, 30 gün').map((x) => x.value), []);
  assert.deepStrictEqual(H.extractMoney('100 bin TL ve 1,5 milyon TL').map((x) => [x.value, x.cur]), [[100000, 'TL'], [1500000, 'TL']]);
  assert.deepStrictEqual(H.extractMoney('1.000 USD, 2.500 EUR, $300').map((x) => [x.value, x.cur]), [[1000, 'USD'], [2500, 'EUR'], [300, 'USD']]);
});

console.log('\nÖ3: KDV ve tevkifat');
test('KDV hariç alış: matrah × %20 ve 153/191/320 kaydı', () => {
  const r = C('100.000 TL + %20 KDV ile mal alışı yaptık, kaydı nasıl?');
  assert.strictEqual(r.kind, 'kdv');
  assert.deepStrictEqual([r.values.base, r.values.kdv], [100000, 20000]);
  assert.ok(r.card.includes('153 (B) 100.000,00 TL + 191 (B) 20.000,00 TL / 320 (A) 120.000,00 TL'), r.card);
  assert.ok(r.prompt.startsWith('[HESAP — uygulama hesapladı'));
});
test('Tevkifat 9/10 hizmet alışı: 360 (A) tevkif, satıcıya net KDV', () => {
  const r = C('KDV hariç 100.000 TL danışmanlık hizmeti aldık, %20 KDV ve 9/10 tevkifat var. Kaydı nasıl atarsın?');
  assert.strictEqual(r.kind, 'kdv_tevkifat');
  assert.deepStrictEqual([r.values.kdv, r.values.tevkifat], [20000, 18000]);
  assert.ok(r.card.includes('740/770 (B) 100.000,00 TL + 191 (B) 20.000,00 TL / 320 (A) 102.000,00 TL + 360 (A) 18.000,00 TL'), r.card);
});
test('Tevkifat yüzde yazımı (%50) KDV oranıyla karışmaz', () => {
  const r = C("%20 KDV'li, %50 tevkifatlı 200 bin TL temizlik hizmeti alışında KDV ne olur?");
  assert.deepStrictEqual([r.values.rate, r.values.tev, r.values.kdv, r.values.tevkifat], [0.2, 0.5, 40000, 20000]);
});
test('KDV dahil satış: tutardan matrah ayrıştırılır, 120/600/391', () => {
  const r = C('KDV dahil 120.000 TL satış faturası kestik, %20 KDV. Kaydı?');
  assert.deepStrictEqual([r.values.base, r.values.kdv], [100000, 20000]);
  assert.ok(r.card.includes('120 (B) 120.000,00 TL / 600 (A) 100.000,00 TL + 391 (A) 20.000,00 TL'));
});
test('İngilizce soru: EN biçim ve ayrıştırma', () => {
  const r = C('How do I book a 100,000 TL purchase with 20% VAT?', true);
  assert.ok(r && r.values.kdv === 20000 && r.prompt.startsWith('[CALC'));
  assert.ok(r.card.includes('20,000.00 TL'));
});
test('Belirsiz/eksik veri → hesap YOK (yanlış sayı üretilmez)', () => {
  for (const q of [
    "KDV'si 20.000 TL olan faturanın matrahı?", // tutar KDV'nin kendisi
    '100.000 TL alış, %20 ve %10 KDV karışık', // iki oran
    'KDV oranı kaç?', // tutar yok
    '100.000 TL mal aldık KDV kaydı?', // oran yok
    '100,000 TL + %20 KDV alış', // TR'de belirsiz sayı
    '100.000 TL + %18 KDV alış', // geçersiz/eski oran
    '100.000 TL hizmet, %20 KDV, tevkifat var', // tevkifat oranı yok
    '100.000 TL ve 50.000 TL faturalar %20 KDV', // iki tutar
    'Binek araç 1.000.000 TL %20 KDV ne kadar indirilir?', // kısıt hesabı kapsam dışı
    '%20 KDV ile 1.000 USD ithalat' // döviz
  ]) assert.strictEqual(C(q), null, q);
});

console.log('\nÖ3: Kur farkı ve amortisman');
test('Kur farkı: borçta kur artışı 656 (B) / 320 (A); alacakta kur düşüşü 656 (B) / 120 (A)', () => {
  const r = C('1.000 USD satıcı borcumuz var; kayıt kuru 35,20, ödeme günü kur 36,10. Kur farkı kaydı?');
  assert.strictEqual(r.kind, 'kur');
  assert.strictEqual(r.values.diff, 900);
  assert.ok(r.card.includes('656 (B) / 320 (A) 900,00 TL'), r.card);
  const a = C('10.000 EUR ihracat alacağı, fatura kuru 40, tahsilat kuru 39,5 ise kur farkı?');
  assert.strictEqual(a.values.diff, -5000);
  assert.ok(a.card.includes('656 (B) / 120 (A) 5.000,00 TL'), a.card);
  const g = C('2.000 USD alacağımız var, kayıt kuru 35, değerleme kuru 36 ise kur farkı?');
  assert.ok(g.card.includes('120 (B) / 646 (A) 2.000,00 TL'), g.card);
});
test('Kur farkı: tek kur ya da yön belirsizse kayıt yok / hesap yok', () => {
  assert.strictEqual(C('5.000 USD kur farkı nasıl hesaplanır?'), null);
  assert.strictEqual(C('1.000 USD, kur 35, kur farkı?'), null);
  const amb = C('1.000 USD için kur 35 iken kur 36 olursa kur farkı?');
  assert.ok(amb && !amb.card.includes('Kayıt:') && amb.card.includes('Kural:'), amb && amb.card);
});
test('Amortisman: normal + azalan (2 kat, en çok %50); kıst/binek/yıl sayısı karışmaz', () => {
  const r = C('250.000 TL makine, faydalı ömrü 5 yıl, azalan bakiyeler amortismanı?');
  assert.strictEqual(r.values.yearly, 50000);
  assert.ok(r.card.includes('%40') && r.card.includes('100.000,00 TL') && r.card.includes('770 (B) / 257 (A)'));
  const big = C('Faydalı ömrü 2 yıl olan 100.000 TL demirbaş için azalan bakiyeler amortismanı?');
  assert.ok(big.card.includes('%50'), 'azalan oran %50 ile sınırlı');
  assert.strictEqual(C('2026 yılında 100.000 TL demirbaş aldık amortisman ne olur?'), null);
  assert.strictEqual(C('Binek araç 2.000.000 TL kıst amortisman?'), null);
  assert.strictEqual(C('Kıdem tazminatı 10 yıl çalışan için 50.000 TL brüt maaşla ne olur?'), null, 'kıdem kapsam dışı');
  assert.strictEqual(C('Kendinizden bahseder misiniz?'), null);
});

console.log('\nÖ4: Beyan takvimi (VUK md. 18 kaydırma)');
test('Hafta sonu ve bayram kaydırması: Şubat 2027 KDV-1, 2027/1 geçici vergi (Kurban), Kasım MUHSGK', () => {
  const a = D('Şubat 2027 KDV beyannamesi ne zaman verilir?');
  assert.deepStrictEqual([a.raw, a.final, a.shifted], ['2027-03-28', '2027-03-29', true]);
  const g = D('2027 1. dönem geçici vergi ne zaman ödenir?');
  assert.deepStrictEqual([g.raw, g.final], ['2027-05-17', '2027-05-20'], 'Kurban Bayramı 16-19 Mayıs');
  const m = D('Kasım MUHSGK ne zaman verilir?');
  assert.deepStrictEqual([m.period, m.final], ['Kasım 2026', '2026-12-28']);
  const o = D('Ocak 2027 KDV-1 ne zaman');
  assert.strictEqual(o.final, '2027-03-01');
  assert.ok(a.prompt.startsWith('[TAKVİM') && a.card.includes('VUK md. 18') && a.card.includes('GİB süre uzatımı yoksa'));
});
test('Kaydırmasız gün, yılsız dönem (ileriye dönük), 4. dönem ertesi yıl, arife notu', () => {
  assert.deepStrictEqual([D('Nisan 2027 KDV-2 son günü?').final, D('Nisan 2027 KDV-2 son günü?').shifted], ['2027-05-25', false]);
  assert.strictEqual(D('Mart KDV-1 son günü ne zaman?').period, 'Mart 2027');
  assert.strictEqual(D('2026 4. dönem geçici vergi son günü').final, '2027-02-17');
  const e = D('Eylül 2027 KDV-1 son günü');
  assert.strictEqual(e.final, '2027-10-28');
  assert.ok(e.notes.length === 1 && e.card.includes('yarım gün'));
  const en = D('When is the February 2027 VAT return due?', true);
  assert.ok(en.final === '2027-03-29' && en.prompt.startsWith('[CALENDAR'));
});
test('Belirsizde takvim YOK: dönem yok, iki beyan, gün+ay tarihi, liste dışı yıl, son gün sorusu değil', () => {
  for (const q of ['KDV beyannamesi ayın kaçında verilir?', 'Şubat KDV ve MUHSGK ne zaman?', "KDV-1 28 Mart'ta mı verilir?", 'Aralık 2027 KDV ne zaman?',
    'Şubat 2027 KDV beyannamesi nasıl hazırlanır?', 'Mart ve Nisan KDV ne zaman?', 'Geçici vergi ne zaman?', 'Kendinizden bahseder misiniz?']) assert.strictEqual(D(q), null, q);
});
test('Tatil listesi: 2026-2027 tam günler; arife ve 28 Ekim yarım gün (kaydırmaz)', () => {
  ['2026-03-20', '2026-05-27', '2026-10-29', '2027-03-09', '2027-05-16', '2027-05-19', '2027-07-15'].forEach((d) => assert.ok(H.HOLIDAYS.has(d), d));
  ['2027-03-08', '2027-05-15', '2027-10-28', '2026-05-26'].forEach((d) => { assert.ok(H.HALF_DAYS.has(d), d); assert.ok(!H.HOLIDAYS.has(d), d); });
  const nb = (s) => { const [y, m, d] = s.split('-').map(Number); const x = H.nextBusinessDay(new Date(Date.UTC(y, m - 1, d))); return x.toISOString().slice(0, 10); };
  assert.strictEqual(nb('2027-03-09'), '2027-03-12');
  assert.strictEqual(nb('2027-10-28'), '2027-10-28');
});

console.log('\nÖ12: Güncel rakam/oran/tarih sorusu');
test('isFigureQuestion: oran/tutar/had/tarih soruları true; kavram ve İK soruları false', () => {
  for (const q of ['Damga vergisi oranı nedir?', 'Kıdem tavanı ne kadar?', 'What is the VAT rate?', 'Beyanname ne zaman verilir?', 'Fatura sınırı kaç TL?']) assert.strictEqual(H.isFigureQuestion(q), true, q);
  for (const q of ['Stok değerleme nasıl yapılır?', 'Kendinizden bahseder misiniz?', 'Görevler ayrılığı nedir?']) assert.strictEqual(H.isFigureQuestion(q), false, q);
});

console.log('\nR12: Takvim kaydırması — tatil adı, sert kural, canlı cevap kontrolü');
test('R12-1: kaydırma gerekçesinde tatil adı açıkça yazılır (Kurban Bayramı + 19 Mayıs / hafta sonu / Ramazan Bayramı)', () => {
  const g = D('2027 1. dönem geçici vergi son günü ne zaman?');
  assert.deepStrictEqual(g.reasons, ['Kurban Bayramı', '19 Mayıs']);
  assert.ok(g.card.includes('Kurban Bayramı + 19 Mayıs nedeniyle 20.05.2027 Perşembe'), g.card);
  assert.strictEqual(g.finalSpoken, '20 Mayıs 2027 Perşembe');
  const w = D('Şubat 2027 KDV beyannamesi ne zaman verilir?');
  assert.ok(w.card.includes('hafta sonu nedeniyle 29.03.2027 Pazartesi'), w.card);
  // Şubat 2027 MUHSGK: 26 Mart Cuma → kaydırma yok
  assert.strictEqual(D('Şubat 2027 MUHSGK ne zaman?').shifted, false);
  // Mart 2026 Ramazan Bayramı (20-22 Mart) ile hafta sonu birlikte: Şubat 2026 MUHSGK 26 Mart → kaymaz; Şubat 2026 KDV-2 25 Mart → kaymaz
  assert.strictEqual(D('Şubat 2026 KDV-2 ne zaman?').shifted, false);
  const en = D('When is the 2027 Q1 provisional tax due?', true);
  assert.ok(en && en.card.includes('because of Sacrifice Feast + 19 May holiday') && en.finalSpoken === 'Thursday, 20 May 2027', en && en.card);
});
test('R12-2: istemde sert kural — ilk cümlede kaydırılmış tarih, "tatil yok" ve kanuni gün yasak', () => {
  const g = D('2027 1. dönem geçici vergi son günü ne zaman?');
  assert.ok(g.prompt.startsWith('[TAKVİM — uygulama hesapladı; kesin]'));
  assert.ok(g.prompt.includes('KESİN KURAL: Bu tarih uygulama tarafından kesin olarak hesaplanmıştır.'));
  assert.ok(g.prompt.includes('Cevabın İLK cümlesinde kaydırılmış tarihi (20 Mayıs 2027 Perşembe)'));
  assert.ok(g.prompt.includes('asla "tatil yok/çakışma yok" deme') && g.prompt.includes("17 Mayıs'ı son gün olarak verme"));
  const en = D('When is the 2027 Q1 provisional tax due?', true);
  assert.ok(en.prompt.includes('HARD RULE') && en.prompt.includes('FIRST sentence') && en.prompt.includes('NEVER say there is no holiday'));
  const plain = D('Nisan 2027 KDV-2 son günü?');
  assert.ok(plain.prompt.includes('son gün olarak 25 Mayıs 2027 Salı yaz') && !plain.prompt.includes('İLK cümlesinde'));
  assert.ok(g.prompt.length < 600, 'istem girdisi kısa kalır');
});
test('R12-3: canlı kontrol — canlı testteki hatalı cevap ve kaydırılmış günü içermeyen cevap uyarılır; doğru cevaplar uyarılmaz', () => {
  const g = D('2027 1. dönem geçici vergi son günü ne zaman?');
  const bad = 'VUK 18 uyarınca herhangi bir resmi tatil çakışması bulunmadığından son gün 17 Mayıs Pazartesi.';
  assert.ok(H.checkDeadlineAnswer(bad, g).includes('tatil yok'), 'canlı testteki cevap');
  assert.ok(H.checkDeadlineAnswer('Son gün 17 Mayıs 2027.', g).includes('cevapta yok'));
  assert.ok(H.checkDeadlineAnswer('Tatil yok, son gün 20 Mayıs.', g));
  assert.ok(H.checkDeadlineAnswer('There is no holiday, so 17 May.', g));
  assert.ok(H.checkDeadlineAnswer('Son gün 120 Mayıs', g), '120 Mayıs ≠ 20 Mayıs');
  for (const ok of ['20 Mayıs 2027 Perşembe son gündür; 17 Mayıs Kurban Bayramı ve 19 Mayıs nedeniyle kayar.', 'Son gün 20.05.2027.',
    "Kurban Bayramı nedeniyle 20 Mayıs'a kayar.", '17 Mayıs bayramla çakışması nedeniyle son gün 20 Mayıs 2027 Perşembe.',
    '17 Mayıs tatile rastlamasından dolayı son gün 20 Mayıs.', '17 Mayıs Kurban Bayramına denk gelmesi nedeniyle 20 Mayıs.',
    'The deadline moves to Thursday, 20 May 2027.', 'It is due May 20th.', 'Son gün 20/05/2027.']) assert.strictEqual(H.checkDeadlineAnswer(ok, g), '', ok);
  // Kaydırma yoksa, takvim yoksa ya da cevap boşsa kontrol sessiz
  assert.strictEqual(H.checkDeadlineAnswer('Son gün 25 Mayıs.', D('Nisan 2027 KDV-2 son günü?')), '');
  assert.strictEqual(H.checkDeadlineAnswer('herhangi bir şey', null), '');
  assert.strictEqual(H.checkDeadlineAnswer('', g), '');
  // Geçmiş kaydındaki kısa biçim ({ final, shifted, finalSpoken }) da çalışır
  assert.ok(H.checkDeadlineAnswer(bad, { final: '2027-05-20', raw: '2027-05-17', shifted: true, finalSpoken: '20 Mayıs 2027 Perşembe' }));
});

console.log('\nÖ3 ek: iskonto, komisyon ve finansal oranlar (veri eksik ya da belirsizse null)');
const deger = (q, tur, beklenen, isEn = false) => {
  const r = C(q, isEn);
  assert.ok(r, `hesap çıkmalıydı: ${q}`);
  assert.strictEqual(r.kind, tur, q);
  Object.entries(beklenen).forEach(([k, v]) => assert.strictEqual(Math.round(r.values[k] * 10000) / 10000, v, `${q} → ${k}: ${r.values[k]}`));
  assert.ok(r.prompt.startsWith('[HESAP') || r.prompt.startsWith('[CALC'), r.prompt.slice(0, 40));
  assert.strictEqual(r.card, r.lines.join(' · '), 'kart satırı ile işlem adımları aynı');
  return r;
};
const yok = (l, isEn = false) => l.forEach((q) => assert.strictEqual(C(q, isEn), null, `tahmin yürütülmemeli: ${q}`));

test('İskonto tekli: net matrah, KDV ve genel toplam; işlem adımı kartta görünür', () => {
  const r = deger('10.000 TL mal alışında %10 iskonto var, %20 KDV ile toplam ne olur?', 'iskonto', { brut: 10000, iskonto: 1000, oran: 10, net: 9000, kdv: 1800, toplam: 10800, odenecek: 10800 });
  assert.ok(r.lines[0].includes('10.000,00 TL × %10 = 1.000,00 TL; net matrah 9.000,00 TL'), r.lines[0]);
  assert.ok(r.lines.some((x) => x === 'Kayıt: 153 (B) 9.000,00 TL + 191 (B) 1.800,00 TL / 320 (A) 10.800,00 TL'), r.lines.join('\n'));
  deger('KDV %20, iskonto %10, tutar 100.000 TL', 'iskonto', { net: 90000, kdv: 18000, toplam: 108000 }); // sıra önemsiz
  deger('100.000 TL satışta 5.000 TL iskonto yaptık, KDV %20, kayıt?', 'iskonto', { iskonto: 5000, oran: 5, net: 95000, kdv: 19000, toplam: 114000 });
  deger('KDV dahil 12.000 TL ürüne %10 iskonto, KDV %20', 'iskonto', { brut: 10000, net: 9000, kdv: 1800, toplam: 10800 });
  deger("1.000 USD'lik alışta %10 iskonto, net tutar?", 'iskonto', { net: 900 });
});
test('İskonto kademeli: oranlar toplanmaz, sırayla uygulanır (%20 + %10 = %28)', () => {
  const r = deger('Liste fiyatı 1.000 TL, %20 ve %10 kademeli iskonto uygulanırsa net fiyat ne olur?', 'iskonto', { net: 720, iskonto: 280, oran: 28 });
  assert.ok(r.card.includes('(1 − %20) × (1 − %10)') && r.card.includes('%30 değil'), r.card);
  deger("50.000 TL'lik mala önce %10, sonra %5 iskonto yaptık. KDV %20, genel toplam?", 'iskonto', { net: 42750, kdv: 8550, toplam: 51300 });
  deger('50.000 TL mal, 10+5 iskonto, KDV %20', 'iskonto', { net: 42750, toplam: 51300 });
  deger('50.000 TL mal, %10 + %5 + %2 iskonto, %20 KDV', 'iskonto', { net: 41895, kdv: 8379, toplam: 50274 });
});
test('İskonto + tevkifat: 9/10 kesinti KDV-2, satıcıya kalan ödenir; fiş dengeli', () => {
  const r = deger('100.000 TL danışmanlık hizmeti aldık, %10 iskonto, %20 KDV, 9/10 tevkifat var', 'iskonto', { net: 90000, kdv: 18000, tevkifat: 16200, toplam: 108000, odenecek: 91800 });
  assert.ok(r.lines.some((x) => x === 'Kayıt: 740/770 (B) 90.000,00 TL + 191 (B) 18.000,00 TL / 320 (A) 91.800,00 TL + 360 (A) 16.200,00 TL'), r.lines.join('\n'));
  assert.strictEqual(90000 + 18000, 91800 + 16200);
});
test('İskonto kilidi: eksik oran, adet × fiyat, ters soru, geçersiz oran ve senet iskontosunda null', () => {
  yok(['100.000 TL mal, %10 ve %5 iskonto', '100 adet, birim fiyatı 50 TL, %10 iskonto', '%10 iskontodan sonra 90.000 TL ödedik, liste fiyatı neydi?', "%10 iskontoyla 90.000 TL'ye aldık, iskontosuz fiyat ne?",
    'Senedi %40 iskonto ettirdik, 100.000 TL senet', '100.000 TL mal, %10 iskonto, KDV ne kadar?', '100.000 TL mal, %10 iskonto, %18 KDV', '100.000 TL ve 50.000 TL mal, %10 iskonto', '100.000 TL mal, %110 iskonto',
    '100.000 TL mal, iskonto %20 KDV', '5.000 TL iskonto aldık, kaydı?', '100.000 TL faturada %2 erken ödeme iskontosu', '100.000 USD ithalatta %5 iskonto, kur 35', '100.000 TL temizlik hizmeti, %10 iskonto, tevkifat var, %20 KDV', 'İskonto nedir, 611 hesap nasıl çalışır?']);
  yok(['We paid 90,000 TL after the 10% discount. What was the list price?', 'Discount rate is 10%, cash flow of 100,000 TL in 2 years, NPV?'], true);
});
test('Komisyon: oransal tutar + KDV; tevkifat ve stopaj etkisiyle aracıya kalan net', () => {
  deger('100.000 TL satışta %5 komisyon ve %20 KDV ne kadar?', 'komisyon', { komisyon: 5000, kdv: 1000 });
  deger('%5 komisyon keserse 100.000 TL satıştan ne kalır?', 'komisyon', { komisyon: 5000 });
  deger('Aracıya 200.000 TL satış için %3 komisyon ödüyoruz, %20 KDV, 9/10 tevkifat', 'komisyon', { komisyon: 6000, kdv: 1200, tevkifat: 1080, net: 6120 });
  deger('Acenteye 100.000 TL üzerinden %10 komisyon, %20 KDV ve %20 stopaj', 'komisyon', { komisyon: 10000, kdv: 2000, stopaj: 2000, net: 10000 });
});
test('Pazaryeri komisyonu: %1 e-ticaret stopajının matrahı KDV hariç satıştır, komisyon düşülmez (193)', () => {
  const r = deger('Pazaryeri 50.000 TL satıştan %15 komisyon kesti, KDV %20, stopaj %1', 'komisyon', { komisyon: 7500, kdv: 1500, stopaj: 500 });
  assert.ok(/50\.000,00 TL × %1 = 500,00 TL/.test(r.card) && /193/.test(r.card), r.card);
});
test('Komisyon kilidi: KDV dahil matrah, eksik oran, BSMV, Takdir Komisyonu ve ters soruda null', () => {
  yok(['100.000 TL satış, 5.000 TL komisyon, %20 KDV', '100.000 TL satışta %5 komisyon, KDV ne olur?', 'KDV dahil 120.000 TL satışta %5 komisyon, %20 KDV', 'Takdir Komisyonu kararıyla 100.000 TL stokta %20 değer düşüklüğü',
    'Banka 100.000 TL tahsilattan %2 komisyon kesti, %5 BSMV', '100.000 TL satışta %5 komisyon, %8 KDV', '100.000 TL satışta %5 komisyon, stopaj var', '100.000 TL satışa %5 komisyon, %10 iskonto', 'komisyon 5.000 TL ve oranı %5 ise satış tutarı kaç?']);
});
test('Finansal oranlar: cari, asit-test, brüt ve net kâr marjı, borç/özsermaye (formül + adım + sonuç)', () => {
  const r = deger('500.000 TL dönen varlık, 200.000 TL stok ve 250.000 TL kısa vadeli borç var. Cari oranı ve asit-test oranını hesaplar mısın?', 'oran', { cari: 2, asit: 1.2 });
  assert.deepStrictEqual(r.lines, ['Cari oran = dönen varlıklar / kısa vadeli borçlar = 500.000 / 250.000 = 2,00', 'Asit-test = (dönen varlıklar − stoklar) / kısa vadeli borçlar = (500.000 − 200.000) / 250.000 = 1,20']);
  deger('Dönen varlıklarımız 500.000, stoklarımız 200.000, kısa vadeli yabancı kaynaklarımız 250.000. Likidite oranı nedir?', 'oran', { asit: 1.2 });
  assert.ok(deger('Net satışlar 1.000.000 TL, satışların maliyeti 700.000 TL ise brüt kâr marjı kaç?', 'oran', { brutMarj: 0.3 }).card.endsWith(' = %30'));
  assert.ok(deger('Ciromuz 2,5 milyon TL, net kârımız 200 bin TL. Net kar marjı ne?', 'oran', { netMarj: 0.08 }).card.endsWith(' = %8'));
  deger('Toplam borç 600.000, özsermaye 400.000 ise borç özsermaye oranı nedir?', 'oran', { borcOz: 1.5 });
  deger('Kısa vadeli borç 200.000 TL, uzun vadeli borç 400.000 TL, özsermaye 400.000 TL; borç/özsermaye oranı?', 'oran', { borcOz: 1.5 });
  deger('2025 yılında dönen varlıklar 500.000 TL, kısa vadeli borçlar 200.000 TL, cari oran kaç?', 'oran', { cari: 2.5 }); // yıl tutar sayılmaz
});
test('Oran kilidi: eksik kalem, iki dönem, karışık para birimi, eksi pay, sıfır payda ve ters soruda null', () => {
  yok(['Cari oran nedir?', 'Dönen varlıklar 500.000 TL ise cari oran kaç?', 'Geçen yıl dönen varlık 400.000, bu yıl dönen varlık 500.000, KVYK 250.000; cari oran?', 'Dönen varlıklar 500.000 TL, KVYK 250.000 USD, cari oran?',
    'Dönen varlık 200.000, stok 300.000, KVYK 100.000 asit test oranı?', 'Brüt kâr marjı %30, net satış 1.000.000 TL ise brüt kâr kaç?', 'Kâr marjı kaç, satış 1.000.000 TL, kâr 100.000 TL?', 'Net satışlar 1.000.000, net zarar 50.000, net kâr marjı?',
    'Cari oran ve net kâr marjı? Dönen varlık 500.000, KVYK 250.000', 'KVYK 0 TL, dönen varlık 100.000 TL cari oran?', 'Dönen varlıklar 500.000, KVYK 250.000, stok yok; asit test?']);
  yok(['What is a good current ratio?'], true);
});
test('İngilizce soruda iskonto, komisyon ve oranlar İngilizce adımlarla çıkar', () => {
  const r = deger('We bought goods for 100,000 TL with chain discounts of 20% and 10%, VAT 20%. What is the net base?', 'iskonto', { net: 72000, kdv: 14400, toplam: 86400 }, true);
  assert.ok(/^Chain discount: /.test(r.card) && !/İskonto|genel toplam/.test(r.card), r.card);
  deger('Commission of 5% on a 100,000 TL sale, 20% VAT and 9/10 withholding', 'komisyon', { komisyon: 5000, kdv: 1000, tevkifat: 900, net: 5100 }, true);
  deger('Current assets are 500,000 and current liabilities are 250,000. What is the current ratio?', 'oran', { cari: 2 }, true);
  assert.ok(deger("Net profit is 80,000 and sales are 1,000,000. What's the net profit margin?", 'oran', { netMarj: 0.08 }, true).card.endsWith(' = 8%'));
  deger('Total debt is 600,000 and equity is 400,000. What is the debt-to-equity ratio?', 'oran', { borcOz: 1.5 }, true);
});
test('Ses tanımanın yazıyla verdiği Türkçe sayılar rakama çevrilir; belirsiz ya da günlük söz olduğu gibi kalır', () => {
  [['yüz bin liralık malı yüzde on iskontoyla aldık, KDV yüzde yirmi', '100000 liralık malı %10 iskontoyla aldık, KDV %20'], ['iki yüz elli bin TL', '250000 TL'], ['bir milyon iki yüz bin lira', '1200000 lira'], ['onda dokuz tevkifat', '9/10 tevkifat'],
    ['yüzde iki buçuk', '%2,5'], ['on artı beş iskonto', '%10 + %5 iskonto']].forEach(([a, b]) => assert.strictEqual(H.sozRakam(a), b, a));
  ['200 bin TL', 'yüz bin yüz bin TL', 'iki müşterim var', 'üç yıl çalıştım', 'bir gün geldi', 'beş yüz', 'KPMG bordrosundaydım', ''].forEach((a) => assert.strictEqual(H.sozRakam(a), a, a));
  deger('Yüz bin liralık malı yüzde on iskontoyla aldık, KDV yüzde yirmi, kaydı nasıl?', 'iskonto', { net: 90000, kdv: 18000, toplam: 108000 });
  deger('Yüz bin liralık satıştan yüzde iki buçuk komisyon alıyoruz, KDV yüzde yirmi', 'komisyon', { komisyon: 2500, kdv: 500 });
  deger('Dönen varlıklar beş yüz bin, kısa vadeli borçlar iki yüz elli bin ise cari oran ne olur?', 'oran', { cari: 2 });
  deger('Yüz bin lira yüzde yirmi KDV ne kadar?', 'kdv', { kdv: 20000 });
});
test('Alış kaydında gider hesabı: mal 153, hizmet 740/770, komisyon 760/770; türü belli olmayan gidere hesap yazılmaz', () => {
  const kayit = (q) => (C(q).lines.find((x) => x.startsWith('Kayıt:')) || '').split(' (B)')[0];
  assert.strictEqual(kayit('100.000 TL + %20 KDV mal aldık, indirilecek KDV kaydı nasıl?'), 'Kayıt: 153');
  assert.strictEqual(kayit('5.000 TL komisyon faturası geldi, %20 KDV, kaydı?'), 'Kayıt: 760/770');
  ['5.000 TL kırtasiye aldık, %20 KDV, kaydı?', '50.000 TL demirbaş aldık, %20 KDV, kaydı?', '3.000 TL yakıt aldık, %20 KDV, kaydı?'].forEach((q) => assert.ok(!/153/.test(C(q).card), `${q}: ${C(q).card}`));
});
test('Takvim: "2 No.lu KDV", "KDV iki", "sorumlu sıfatıyla", "VAT 2", "reverse-charge" → KDV-2 (ayın 25\'i); düz KDV → KDV-1 (28\'i)', () => {
  ['Mart 2027 2 No.lu KDV beyannamesi ne zaman?', 'Mart 2027 KDV iki beyannamesinin son günü ne zaman', 'Mart 2027 iki numaralı KDV son gün', 'Mart 2027 sorumlu sıfatıyla KDV ne zaman ödenir'].forEach((q) => { const d = D(q, false); assert.ok(d && d.type === 'kdv2' && d.raw === '2027-04-25', `${q}: ${d && d.card}`); });
  ['When is the VAT 2 return for March 2027 due?', 'When is the reverse-charge VAT for March 2027 due?'].forEach((q) => { const d = D(q, true); assert.ok(d && d.type === 'kdv2' && d.raw === '2027-04-25', `${q}: ${d && d.card}`); });
  ['Mart 2027 KDV beyannamesi ne zaman verilir', 'Mart 2027 1 No.lu KDV beyannamesi ne zaman'].forEach((q) => { const d = D(q, false); assert.ok(d && d.type === 'kdv1' && d.raw === '2027-04-28', `${q}: ${d && d.card}`); });
});

test('Canlı akış: oran, komisyon ve iskonto sorusu TEKNİK kart açar; hesap modeli beklemeden görünür, isteme eklenir, çevrimdışı da çalışır', () => {
  const { renderer } = require('./canli_ortam');
  const ac = (ek) => { const h = renderer({ gmKey: 'gm-gizli-anahtar', ...ek }); h.advance(3000); h.events.length = 0; return h; };
  const govde = (h) => h.events.filter((e) => e[0] === 'llm-start').map((e) => e[2].body);
  [['Toplam borç 600.000, özsermaye 400.000 ise borç özsermaye oranı nedir?', '600.000 / 400.000 = 1,50'], ["%5 komisyon keserse 100.000 TL satıştan ne kalır?", 'Komisyon: 100.000,00 TL × %5 = 5.000,00 TL'],
    ['Yüz bin liralık malı yüzde on iskontoyla aldık, KDV yüzde yirmi, kaydı nasıl?', 'genel toplam 108.000,00 TL'], ["Net profit is 80,000 and sales are 1,000,000. What's the net profit margin?", '80,000 / 1,000,000 = 8%']].forEach(([q, adim]) => {
    const h = ac(); h.run(`generateAnswer(${JSON.stringify(q)}, false)`);
    const k = h.element('answerBox').querySelectorAll('.qa-card').at(-1);
    assert.ok(k, `kart hemen açılır: ${q}`); assert.ok(k.className.split(' ').includes('tech'), `${q}: ${k.className}`);
    assert.ok(k.querySelector('.qa-calc').textContent.includes(adim), k.querySelector('.qa-calc').textContent);
    const g = govde(h); assert.strictEqual(g.length, 1); assert.ok(g[0].includes('[HESAP') || g[0].includes('[CALC'), q); assert.ok(g[0].includes(adim), q);
  });
  const h = ac(); h.run('navigator.onLine = false'); h.run("generateAnswer('Dönen varlıklar 500.000 TL, kısa vadeli borçlar 250.000 TL ise cari oran kaç?', false)");
  assert.ok(h.element('answerBox').querySelectorAll('.qa-card').at(-1).querySelector('.qa-a').textContent.includes('500.000 / 250.000 = 2,00')); assert.strictEqual(govde(h).length, 0);
});

console.log(`\n${passed} geçti, ${failed} başarısız`);
process.exit(failed ? 1 : 0);
