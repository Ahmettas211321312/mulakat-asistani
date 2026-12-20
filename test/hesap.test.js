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

console.log(`\n${passed} geçti, ${failed} başarısız`);
process.exit(failed ? 1 : 0);
