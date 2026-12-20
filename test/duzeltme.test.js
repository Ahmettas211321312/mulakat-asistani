// "Cevap Düzenle & Hatırla" — eşleştirme, sayı/dönem güvenlik kilidi, kaydet/güncelle/sil (sıfır API çağrısı)
// Çalıştır: node test/duzeltme.test.js
'use strict';
const assert = require('assert');
const D = require('../renderer/duzeltme.js');
const H = require('../renderer/hesap.js');

let passed = 0;
let failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ✓ ' + name); } catch (err) { failed++; console.log('  ✗ ' + name + '\n      ' + err.message); }
}
const NOW = new Date(2026, 11, 20);
const mk = (q, a, meta = {}, now = NOW) => D.makeEntry(q, a, meta, H, now);
const F = (list, q, now = NOW) => D.find(list, q, { H, now });

console.log('\nEşleştirme: aynı / canlı deşifre farkı (yazım, noktalama, dolgu)');
test('aynı soru ve deşifre farkları eşleşir', () => {
  const ok = [
    ['Ay sonu kapanışlarını nasıl yaparsın?', 'Peki ay sonu kapnışlarını nasıl yaparsınız'],
    ['Ay sonu kapanışlarını nasıl yaparsın?', 'ay sonu kapanışlarını, nasıl yaparsın?'],
    ['KDV-2 nedir, tevkifatlı işlemlerde indirimi ne zaman yaparsın?', 'KDV 2 nedir tevkifatlı işlemlerde indirimi ne zaman yaparsın'],
    ['Can you walk me through your month-end close?', 'So can you walk me through your month end close?'],
    ['Kendinizden bahseder misiniz?', 'Kendinizden bahseder misin?'],
    ["Şirketimiz hakkında ne biliyorsunuz?", 'Şirketimiz hakkında ne biliyorsunuz']
  ];
  for (const [a, b] of ok) assert.strictEqual(D.similar(a, b), true, `${a} ~ ${b}`);
});
test('anlamı değişen tek kelime bile eşleşmeyi reddeder (alış/satış, olumsuzluk, ithalat/ihracat, güçlü/zayıf)', () => {
  const bad = [
    ['Mal alışında hangi hesapları kullanırsın?', 'Mal satışında hangi hesapları kullanırsın?'],
    ['Kur farkı maliyete eklenir mi?', 'Kur farkı maliyete eklenmez mi?'],
    ['İthalatta kur farkı nasıl kaydedilir?', 'İhracatta kur farkı nasıl kaydedilir?'],
    ['Gider tahakkuku nasıl yapılır?', 'Gider tahakkuku nasıl yapılmaz?'],
    ['Zayıf yönleriniz neler?', 'Güçlü yönleriniz neler?'],
    ['Neden bizi seçtiniz?', 'Neden bizi seçmediniz?'],
    ['Kapanışı nasıl yaparsın?', 'Kapanışı nasıl yaparsın ve mutabakatı nasıl kontrol edersin?'],
    ['Do you reconcile the bank?', "Don't you reconcile the bank?"],
    ['Neden?', 'Nasıl?']
  ];
  for (const [a, b] of bad) assert.strictEqual(D.similar(a, b), false, `${a} ≁ ${b}`);
});

console.log('\nGÜVENLİK KİLİDİ: sayı / tutar / oran / yıl / dönem / para birimi');
test('kilit imzası: dönem, tutar, oran, para birimi, ay, sıra sayısı kelimesi, çeyrek', () => {
  assert.notStrictEqual(D.lockSignature('2027 1. dönem geçici vergi'), D.lockSignature('2027 2. dönem geçici vergi'));
  assert.notStrictEqual(D.lockSignature('100.000 TL + %20 KDV'), D.lockSignature('250.000 TL + %20 KDV'));
  assert.notStrictEqual(D.lockSignature('100.000 TL + %20 KDV'), D.lockSignature('100.000 TL + %10 KDV'));
  assert.notStrictEqual(D.lockSignature('1.000 USD kur farkı'), D.lockSignature('1.000 EUR kur farkı'));
  assert.notStrictEqual(D.lockSignature('Mart KDV ne zaman?'), D.lockSignature('Nisan KDV ne zaman?'));
  assert.notStrictEqual(D.lockSignature("Mart'ta verilen KDV"), D.lockSignature("Nisan'da verilen KDV"));
  assert.notStrictEqual(D.lockSignature('Birinci dönem geçici vergi'), D.lockSignature('İkinci dönem geçici vergi'));
  assert.notStrictEqual(D.lockSignature('2027 Q1 provisional tax'), D.lockSignature('2027 Q2 provisional tax'));
  assert.notStrictEqual(D.lockSignature('Yüz bin TL'), D.lockSignature('İki yüz bin TL'));
  assert.notStrictEqual(D.lockSignature('KDV-1 ne zaman'), D.lockSignature('KDV-2 ne zaman'));
  // Aynı değerler farklı yazımla: noktalama / ondalık
  assert.strictEqual(D.lockSignature('100.000 TL, %20'), D.lockSignature('100.000 TL %20?'));
  assert.strictEqual(D.lockSignature('1,5 milyon TL'), D.lockSignature('1,5 milyon TL.'));
});
test('kayıtlı cevap kilit farkında ASLA gelmez; aynı kilitte gelir', () => {
  let list = [];
  list = D.upsert(list, mk('2027 1. dönem geçici vergi son günü ne zaman?', '20 Mayıs 2027 Perşembe; 17 Mayıs Kurban Bayramı.'));
  list = D.upsert(list, mk('100.000 TL + %20 KDV ile mal alışı kaydı nasıl?', '153 (B) 100.000 + 191 (B) 20.000 / 320 (A) 120.000'));
  list = D.upsert(list, mk('1.000 USD satıcı borcunda kayıt kuru 35, ödeme kuru 36 ise kur farkı?', '656 (B) / 320 (A) 1.000 TL'));
  assert.ok(F(list, 'Peki 2027 1. dönem geçici vergi son günü ne zaman'), 'aynı dönem');
  assert.strictEqual(F(list, '2027 2. dönem geçici vergi son günü ne zaman?'), null, '2. dönem');
  assert.strictEqual(F(list, '2026 1. dönem geçici vergi son günü ne zaman?'), null, 'başka yıl');
  assert.strictEqual(F(list, 'Birinci dönem geçici vergi son günü ne zaman?'), null, 'yazıyla dönem');
  assert.ok(F(list, '100.000 TL + %20 KDV ile mal alışı kaydı nasıl'), 'aynı tutar');
  assert.strictEqual(F(list, '250.000 TL + %20 KDV ile mal alışı kaydı nasıl?'), null, 'farklı tutar');
  assert.strictEqual(F(list, '100.000 TL + %10 KDV ile mal alışı kaydı nasıl?'), null, 'farklı oran');
  assert.strictEqual(F(list, '100.000 TL KDV ile mal alışı kaydı nasıl?'), null, 'oran eksik');
  assert.strictEqual(F(list, '1.000 USD satıcı borcunda kayıt kuru 35, ödeme kuru 37 ise kur farkı?'), null, 'farklı kur');
  assert.strictEqual(F(list, '1.000 EUR satıcı borcunda kayıt kuru 35, ödeme kuru 36 ise kur farkı?'), null, 'farklı döviz');
});
test('hesap.js takvim imzası: yılsız dönem bugün başka yıla düşüyorsa (son gün değişti) kayıt gelmez', () => {
  const saved = mk('Mart KDV beyannamesi ne zaman verilir?', '28 Nisan 2027 Çarşamba.', {}, NOW);
  assert.ok(saved.calSig.includes('2027-04-28'), saved.calSig);
  assert.ok(F([saved], 'Mart KDV beyannamesi ne zaman verilir', NOW));
  assert.strictEqual(F([saved], 'Mart KDV beyannamesi ne zaman verilir', new Date(2027, 4, 10)), null, 'Mayıs 2027: Mart 2027 son günü geçti');
  const calc = mk('100.000 TL + %20 KDV ile mal alışı kaydı nasıl?', 'x');
  assert.ok(calc.calcSig.startsWith('kdv:'), calc.calcSig);
});

console.log('\nKaydet / güncelle / sil');
test('aynı soru tekrar düzenlenince üzerine yazar (id ve kullanım sayısı korunur); farklı kilit ayrı kayıt', () => {
  let list = D.upsert([], mk('Ay sonu kapanışlarını nasıl yaparsın?', 'Eski cevap'));
  const id = list[0].id;
  list[0].uses = 3;
  list = D.upsert(list, mk('Peki ay sonu kapnışlarını nasıl yaparsınız?', 'Yeni cevap'));
  assert.strictEqual(list.length, 1);
  assert.deepStrictEqual([list[0].id, list[0].a, list[0].uses], [id, 'Yeni cevap', 3]);
  list = D.upsert(list, mk('2027 1. dönem geçici vergi son günü ne zaman?', 'A'));
  list = D.upsert(list, mk('2027 2. dönem geçici vergi son günü ne zaman?', 'B'));
  assert.strictEqual(list.length, 3, 'dönemi farklı sorular ayrı tutulur');
  // id ile güncelleme (kayıtlı düzeltme kartı yeniden düzenlenince)
  list = D.upsert(list, { ...mk('Ay sonu kapanışlarını nasıl yaparsın?', 'Üçüncü'), id });
  assert.strictEqual(list.filter((x) => x.id === id).length, 1);
  assert.strictEqual(list[0].a, 'Üçüncü');
});
test('silme, en çok 300 kayıt, bozuk kayıtları ayıklama, boş soru/cevap kaydedilmez, uzun cevap kırpılır', () => {
  let list = D.upsert([], mk('Ay sonu kapanışlarını nasıl yaparsın?', 'x'));
  list = D.upsert(list, mk('Stok sayım farkları nasıl kaydedilir?', 'y'));
  const id = list.find((x) => x.q.startsWith('Stok')).id;
  list = D.remove(list, id);
  assert.strictEqual(F(list, 'Stok sayım farkları nasıl kaydedilir?'), null, 'silinen gelmez');
  assert.strictEqual(list.length, 1);
  assert.strictEqual(F(list, 'Ay sonu kapanışlarını nasıl yaparsın?').a, 'x');
  let big = [];
  for (let i = 0; i < 320; i++) big = D.upsert(big, mk(`Soru numarası ${i} hakkında ne düşünürsün?`, `c${i}`, { id: `id${i}` }));
  assert.strictEqual(big.length, D.MAX_ITEMS);
  assert.strictEqual(big[0].a, 'c319', 'en yeni başta');
  assert.deepStrictEqual(D.sanitizeList([null, 5, { q: 'a' }, { q: 'Soru?', a: 'Cevap' }, 'x']).length, 1);
  assert.deepStrictEqual(D.sanitizeList('bozuk'), []);
  assert.strictEqual(mk('', 'a'), null);
  assert.strictEqual(mk('Soru?', '   '), null);
  assert.strictEqual(mk('Soru?', 'x'.repeat(5000)).a.length, 4000);
});
test('kayıt JSON ile kalıcı DB\'ye yazılıp okunabilir (yalnız düz veri)', () => {
  const e = mk('Ay sonu kapanışlarını nasıl yaparsın?', 'Cevap', { isEn: false, cardType: 'tech', badge: 'TEKNİK · TR' });
  const back = JSON.parse(JSON.stringify([e]));
  assert.deepStrictEqual(back[0], e);
  assert.ok(F(back, 'ay sonu kapanışlarını nasıl yaparsın'));
  assert.deepStrictEqual(Object.keys(e).sort(), ['a', 'badge', 'calSig', 'calcSig', 'cardType', 'id', 'isEn', 'lock', 'norm', 'q', 'ts', 'uses']);
});

console.log(`\n${passed} geçti, ${failed} başarısız`);
process.exit(failed ? 1 : 0);
