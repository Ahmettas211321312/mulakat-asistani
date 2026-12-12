// Türkiye 2026 Muhasebe Bilgi Motoru v2 — yerel birim testleri (sıfır API çağrısı)
// Çalıştır: node test/muhasebe2026.test.js
'use strict';
const assert = require('assert');
const M = require('../renderer/tr_muhasebe_2026.js');

let passed = 0;
let failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ✓ ' + name); } catch (err) { failed++; console.log('  ✗ ' + name + '\n      ' + err.message); }
}
const sel = (q) => M.selectAccountingContext(q);
const ids = (q) => sel(q).map((b) => b.id);
const ref = (q) => M.formatReference(sel(q));
const has = (text, parts) => parts.forEach((p) => assert.ok(text.includes(p), `eksik: "${p}"`));
const lacks = (text, parts) => parts.forEach((p) => assert.ok(!text.includes(p), `sızıntı: "${p}"`));

/*
 * 15 kritik soru: [soru, TAM beklenen blok listesi, referansta bulunması zorunlu ifadeler, referansta OLMAMASI gerekenler]
 */
const CRITICAL = [
  ['KDV-1 beyannamesi ne zaman verilir ve hangi hesaplar kullanılır?', ['kdv1'],
    ['191 İndirilecek KDV', '391 Hesaplanan KDV', '190 Devreden KDV', '360', "İzleyen ayın 28'i", 'KKEG', 'ödenmemiş KDV-2'],
    ['Tevkifat', 'MUHSGK', 'BA-BS']],
  ['KDV-2 nedir, tevkifatlı işlemlerde indirimi ne zaman yaparsın?', ['kdv2_tevkifat'],
    ['360 Sorumlu Sıfatıyla KDV', "İzleyen ayın 25'i", "KRİTİK: Ödenmeyen KDV-2, KDV-1'de 191 hesapta indirim konusu yapılamaz"],
    ['190 Devreden', 'MUHSGK']],
  ['MUHSGK beyannamesini ve bordro kayıtlarını nasıl hazırlarsın?', ['bordro_muhsgk'],
    ['770/720', '335', '360', '361', "Ayın 26'sı MUHSGK", 'Bağ-Kur', '10+ çalışanda İŞKUR'],
    ['KDV-1', 'Turizm']],
  ['Geçici vergi dönemleri ve tahakkuk kaydı nasıl yapılır?', ['gecici_vergi'],
    ['17 Mayıs, 17 Ağustos, 17 Kasım, 17 Şubat', '646/656', '770/257', '621/153 veya 620/152', '770→771→632', 'SADECE 193 (B) / 360 (A)', '370-371 asla 3 aylıkta kullanılmaz', 'KKEG'],
    ['691 (B) / 370 (A)', 'BA-BS', 'Nisan ayı sonuna']],
  ['Kurumlar vergisi nasıl hesaplanır ve yıl sonu kaydı nasıl yapılır?', ['kurumlar_vergisi'],
    ['geçmiş yıl zararları (son 5 yıl)', 'KKEG', '%25', '%30', '691 (B) / 370 (A)', '371 (B) / 193 (A)', '4 dönem geçici vergi', 'Nisan ayı sonuna kadar', '370 (B) / 371 (A) / 360 (A)'],
    ['BA-BS', 'Hafta', 'Turizm', 'Mutabakat', 'enflasyon']],
  ['Yıllık gelir vergisi nasıl hesaplanır, ne zaman beyan edilip ödenir?', ['gelir_vergisi'],
    ['Şahıs işletmesinde', 'geçmiş yıl zararları', 'Artan oranlı tarife', '193', 'Mart ayında beyan, Mart ve Temmuz aylarında 2 eşit taksitte ödeme'],
    ["Mart'ta 2 taksit", 'Nisan ayı sonuna', 'BA-BS']],
  ['Aylık, 3 aylık ve yıllık kapanışta hangi kayıtları yaparsın?', ['kapanis_aylik_3aylik_yillik'],
    ['120→340', '320→159', '180→7xx', '380→6xx', '381', '646/656', '150→710-720-730→151→152', '770→771→632', '193 (B) / 360 (A)', '691 (B) / 370 (A)', '371 (B) / 193 (A)', '690→691→692→590'],
    ['BA-BS', 'Turizm', 'Hafta']],
  ['Şahıs şirketi ile limited şirket arasında vergi açısından fark nedir?', ['gelir_vergisi', 'kurumlar_vergisi'],
    ['Mart ve Temmuz aylarında 2 eşit taksitte', 'Artan oranlı tarife', '%25', 'Nisan ayı sonuna kadar', '691 (B) / 370 (A)'],
    ['BA-BS', 'Hafta']],
  ['e-Defter beratları ne zaman yüklenir, ETDS kimleri kapsar?', ['edefter_etds'],
    ['Yevmiye Defteri XML + Yevmiye Beratı + Kebir Beratı', 'Kebir XML yüklenmez, 10 yıl saklanır', 'ikincil kopya kaldırıldı', "4. ayın 10'u (GV) / 14'ü (KV) (ör. Ocak → Mayıs)", 'Ocak-Mart → Haziran, Nisan-Haziran → Eylül, Temmuz-Eylül → Aralık', '10 Nisan / 14 Mayıs', 'Envanter ihtiyari', '1 Ocak 2026', 'ETDS'],
    ['KDV-1', 'Mart ve Temmuz']],
  ['Bir muhasebecinin aylık iş planını 4 hafta olarak anlatır mısın?', ['aylik_4_hafta'],
    ['1. Hafta (1-7)', 'KEP itiraz/reddiyat', '2. Hafta (8-15)', '300-400', '3. Hafta (16-22)', '4. Hafta (23-son gün)', "25'i KDV-2", "26'sı MUHSGK/Damga", "28'i KDV-1", 'e-Defter'],
    ['Turizm', 'Konaklama', 'GEKAP', 'BA-BS', 'Sanayi Sicil']],
  ['İhracatta KDV iadesi nasıl alınır, döviz bozdurma zorunluluğu var mı?', ['dis_ticaret'],
    ['180 gün', 'İBKB ile %35 zorunlu döviz satışı', '31.01.2027', '601 Yurt Dışı Satışlar', 'indirilecek KDV (191), yüklenilen KDV, satış faturaları ve GÇB listeleri'],
    ['KDV-1 beyanı', 'Turizm', 'İthalat', '159', 'İhraç kayıtlı']],
  ['Şüpheli alacak karşılığı nasıl ayrılır?', ['diger_hesap_vergiler'],
    ['120→128', '654 Karşılık Giderleri (B) / 129', '644'],
    ['Turizm', 'Konaklama', 'GEKAP', 'MTV', 'Reeskont', 'Damga']],
  ['Dövizli hesaplarda kur değerlemesini nasıl yaparsın?', ['kapanis_aylik_3aylik_yillik'],
    ['[Kur Değerlemesi]', 'TCMB döviz alış kuru', '646 Kambiyo Kârları', '656 Kambiyo Zararları', 'geçici vergi dönem sonlarında ve yıl sonunda zorunlu'],
    ['BA-BS', 'Turizm', 'ZORUNLU ADIMLAR', '120→340', '691', '590']],
  ['BA-BS formları hâlâ veriliyor mu?', ['mutabakat_babs'],
    ['Eylül 2024 döneminden itibaren tamamen kaldırıldı', '120/320', '120→340', '320→159'],
    ['Kurumlar', '691', 'Hafta']],
  ['Kendinden bahseder misin?', [], [], []]
];

console.log('\n15 kritik soru — tam blok eşleşmesi, zorunlu içerik, sızıntı yok');
CRITICAL.forEach(([q, exp, must, mustNot], i) => test(`${String(i + 1).padStart(2)}) ${q} → [${exp.join(', ')}]`, () => {
  assert.deepStrictEqual(ids(q), exp);
  const t = ref(q);
  if (!exp.length) assert.strictEqual(t, '');
  has(t, must);
  lacks(t, mustNot);
  assert.strictEqual(M.needsLiveCheck(q), false, 'sabit kural sorusunda Google araması açılmamalı');
}));

console.log('\nKarşılaştırma: Şahıs vs Limited');
test('e-Defter geçen karşılaştırma → gelir_vergisi + kurumlar_vergisi + edefter_etds', () => {
  assert.deepStrictEqual(ids('Şahıs ile limited şirket arasında e-defter ve beyan farkı nedir?'), ['gelir_vergisi', 'kurumlar_vergisi', 'edefter_etds']);
});
test('Anonim vs gerçek kişi → gelir + kurumlar', () => {
  assert.deepStrictEqual(ids('Gerçek kişi tacir ile anonim şirketin vergilendirmesi nasıl farklıdır?'), ['gelir_vergisi', 'kurumlar_vergisi']);
});
test('Karşılaştırma dışı en fazla 2 blok', () => {
  const q = 'KDV-1, KDV-2, MUHSGK, geçici vergi, e-defter berat, GEKAP, ihracat ve ay sonu kapanış takvimin nasıl?';
  assert.ok(ids(q).length <= 2, JSON.stringify(ids(q)));
});

console.log('\nKonu sızıntısı (ikinci blok yalnızca kendi güçlü terimiyle)');
[
  ['Kurumlar vergisinde geçmiş yıl zararları nasıl mahsup edilir?', ['kurumlar_vergisi']],
  ['Kurumlar vergisi oranı ve beyan zamanı nedir?', ['kurumlar_vergisi']],
  ['Geçici vergide 193 mü 371 mi kullanılır?', ['gecici_vergi']],
  ['İthalatta KDV nasıl takip edilir?', ['dis_ticaret']],
  ['Aylık kapanışta neler yaparsın?', ['kapanis_aylik_3aylik_yillik']],
  ['Cari mutabakat nasıl yapılır?', ['mutabakat_babs']],
  ['Reeskont kaydı nasıl yapılır?', ['diger_hesap_vergiler']],
  ['Damga vergisi ne zaman ödenir?', ['diger_hesap_vergiler']],
  ['Amortisman nasıl ayrılır?', ['diger_hesap_vergiler']],
  ['How do you prepare the VAT return?', ['kdv1']],
  ['Walk me through your month-end close.', ['kapanis_aylik_3aylik_yillik']],
  ['3 aylık kapanışta geçici vergi tahakkukunu nasıl yaparsın?', ['kapanis_aylik_3aylik_yillik', 'gecici_vergi']],
  ['KDV-2 ödenmezse KDV-1 beyannamesinde indirilebilir mi?', ['kdv1', 'kdv2_tevkifat']]
].forEach(([q, exp]) => test(`"${q}" → [${exp.join(', ')}]`, () => assert.deepStrictEqual(ids(q), exp)));
test('Karma blokta yalnızca eşleşen alt madde: Damga sorusunda Turizm/GEKAP/MTV yok', () => {
  const t = ref('Damga vergisi ne zaman ödenir?');
  has(t, ["Sürekli Damga Vergisi ayın 26'sı"]);
  lacks(t, ['Turizm', 'GEKAP', 'MTV', 'Şüpheli', 'Reeskont']);
});
test('Reeskont sorusunda yalnızca reeskont kodları (657/122, 322/647)', () => {
  const t = ref('Reeskont kaydı nasıl yapılır?');
  has(t, ['657 (B) / 122 (A)', '322 (B) / 647 (A)']);
  lacks(t, ['Şüpheli', 'Turizm', 'Damga']);
});

console.log('\nKişisel/CV soruları → 0 ek token');
[
  'Neden bu şirkette çalışmak istiyorsun?', 'Maaş beklentin nedir?', 'En büyük zayıf yönün nedir?', 'Beş yıl sonra kendini nerede görüyorsun?',
  "KPMG'deki deneyimini anlat", 'Bu hafta neler yaptın?', 'Limited şirkette çalıştın mı?',
  'Tell me about yourself.', 'Why should we hire you?', ''
].forEach((q) => test(`"${q}" → []`, () => { assert.deepStrictEqual(ids(q), []); assert.strictEqual(ref(q), ''); }));

console.log('\nGüncel had/oran/ceza → Google araması');
[
  ["Usulsüzlük cezası 2026'da ne kadar?", true], ['Demirbaş gider yazma sınırı nedir?', true], ['Kurumlar vergisi oranı kaç?', true],
  ['Asgari ücret ne kadar?', true], ['Gecikme zammı oranı nedir?', true], ['What is the current VAT rate?', true],
  ['Reeskont kaydı nasıl yapılır?', false], ['KDV-1 ne zaman verilir?', false], ['Geçici vergi kaç dönem?', false],
  ['Tutarlı bir mutabakat nasıl yapılır?', false], ['Kendinden bahseder misin?', false]
].forEach(([q, exp]) => test(`needsLiveCheck("${q}") = ${exp}`, () => assert.strictEqual(M.needsLiveCheck(q), exp)));

console.log('\n#3 Takip sorusunda konu hafızası');
const prev = (q, prevIds) => M.selectAccountingContext(q, { prevIds }).map((b) => b.id);
test('KV sonrası "Peki yıl sonu kaydını nasıl atarsın?" → kurumlar_vergisi devralınır', () => {
  assert.deepStrictEqual(prev('Peki yıl sonu kaydını nasıl atarsın?', ['kurumlar_vergisi']), ['kurumlar_vergisi']);
  has(M.formatReference(M.selectAccountingContext('Peki yıl sonu kaydını nasıl atarsın?', { prevIds: ['kurumlar_vergisi'] })), ['691 (B) / 370 (A)', '371 (B) / 193 (A)']);
});
test('KDV-2 sonrası "Örnek verir misin?" → kdv2_tevkifat', () => assert.deepStrictEqual(prev('Örnek verir misin?', ['kdv2_tevkifat']), ['kdv2_tevkifat']));
test('Şahıs-Limited sonrası "Peki bunun berat tarihi ne?" → kendi bloğu (edefter_etds)', () => assert.deepStrictEqual(prev('Peki bunun berat tarihi ne?', ['gelir_vergisi', 'kurumlar_vergisi']), ['edefter_etds']));
test('Önceki konu yoksa takip sorusu boş döner', () => assert.deepStrictEqual(prev('Peki yıl sonu kaydını nasıl atarsın?', []), []));
test('Kişisel takip ("Peki neden bu şirket?") önceki muhasebe konusunu ALMAZ', () => assert.deepStrictEqual(prev('Peki neden bu şirket?', ['kurumlar_vergisi']), []));
test('Kişisel soru ("Kendinden bahseder misin?") önceki konuyu ALMAZ', () => assert.deepStrictEqual(prev('Kendinden bahseder misin?', ['kdv1']), []));
test('Uzun yeni soru takip sayılmaz', () => assert.deepStrictEqual(prev('Peki bir önceki işyerinde ekip arkadaşlarınla yaşadığın en büyük anlaşmazlığı ve nasıl çözdüğünü anlatır mısın?', ['kdv1']), []));
test('Geçersiz önceki id yok sayılır', () => assert.deepStrictEqual(prev('Peki kaydı nasıl?', ['yok_boyle_blok']), []));

console.log('\n#2 Süreli mevzuat uyarısı');
const at = (d) => new Date(d + 'T12:00:00+03:00');
test('31.01.2027 gün sonuna kadar İBKB kuralı geçerli, uyarı notu yok', () => {
  const b = M.selectAccountingContext('İhracatta döviz bozdurma zorunlu mu?', { now: at('2027-01-31') });
  assert.strictEqual(b[0].expired, false);
  lacks(M.formatReference(b), ['süresi']);
});
test('01.02.2027 sonrası İBKB bloğuna "süresi doldu, Google ile doğrula" notu eklenir', () => {
  const b = M.selectAccountingContext('İhracatta döviz bozdurma zorunlu mu?', { now: at('2027-02-01') });
  assert.strictEqual(b[0].expired, true);
  has(M.formatReference(b), ['İBKB %35 zorunlu döviz satışı', '31.01.2027 tarihinde doldu', 'Google ile doğrula']);
});
test('Konaklama notu yalnızca konaklama sorusunda (damga sorusunda değil) — 2028', () => {
  assert.ok(/doldu/.test(M.formatReference(M.selectAccountingContext('Konaklama vergisi oranı nedir?', { now: at('2028-01-05') }))));
  assert.ok(!/doldu/.test(M.formatReference(M.selectAccountingContext('Damga vergisi ne zaman ödenir?', { now: at('2028-01-05') }))));
});
test('checkFreshness: bugün (12.12.2026) uyarı yok', () => {
  const f = M.checkFreshness(at('2026-12-12'));
  assert.deepStrictEqual([f.expired.length, f.soon.length, f.staleDays], [0, 0, 0]);
});
test('checkFreshness: 10.01.2027 → İBKB 22 gün sonra bitiyor', () => {
  const f = M.checkFreshness(at('2027-01-10'));
  assert.strictEqual(f.soon.length, 1);
  assert.strictEqual(f.soon[0].daysLeft, 22);
});
test('checkFreshness: 01.02.2027 → İBKB süresi doldu', () => {
  const f = M.checkFreshness(at('2027-02-01'));
  assert.deepStrictEqual(f.expired.map((r) => r.block), ['dis_ticaret']);
});
test('checkFreshness: 6 aydan eski doğrulama gün sayısı', () => assert.ok(M.checkFreshness(at('2027-07-01')).staleDays > 180));

console.log('\nTeknik soru algılama (banka yerine)');
[['UFRS 16 nedir?', true], ['FAVÖK nasıl hesaplanır?', true], ['SAP F110 ne işe yarar?', true], ['KDV-1 ne zaman?', true],
 ['Kendinden bahseder misin?', false], ['Neden bu şirket?', false], ['Maaş beklentin nedir?', false]]
  .forEach(([q, exp]) => test(`isTechnicalQuestion("${q}") = ${exp}`, () => assert.strictEqual(M.isTechnicalQuestion(q), exp)));
test('PROMPT_RULES: 4 kalite kuralı TR+EN', () => {
  has(M.PROMPT_RULES.tr.join(' '), ['1) SOMUTLUK', '2) SADECE KONUYA ODAKLAN', '3) BİREBİR SADAKAT', '4) FORMAT', "Mart'ta 2 taksit"]);
  has(M.PROMPT_RULES.en.join(' '), ['1) CONCRETENESS', '2) FOCUS', '3) FIDELITY', '4) FORMAT']);
});

console.log('\nDolgu düzeltmeleri (canlı eval bulguları)');
test('Yalnız enflasyon sorusu → sadece enflasyon notu (KV adımları/691/370 yok)', () => {
  const b = sel('Enflasyon muhasebesi 2026 yılında uygulanıyor mu?');
  assert.deepStrictEqual(b.map((x) => x.id), ['kurumlar_vergisi']);
  const t = M.formatReference(b);
  has(t, ['[VUK Enflasyon Düzeltmesi]', '2025, 2026 ve 2027', 'ertelendi']);
  lacks(t, ['691', '370', 'mali kâr', 'Nisan', 'ZORUNLU ADIMLAR']);
});
test('Kurumlar vergisi sorusunda tam blok, enflasyon notu YOK (sorulmadıysa dolgu olmasın)', () => {
  const t = ref('Kurumlar vergisi nasıl hesaplanır?');
  has(t, ['691 (B) / 370 (A)']);
  lacks(t, ['nflasyon']);
});
test('Enflasyon + kurumlar vergisi birlikte sorulursa tam blok + enflasyon notu', () => {
  has(ref('Enflasyon düzeltmesi kurumlar vergisini nasıl etkiler?'), ['ZORUNLU ADIMLAR', '691 (B) / 370 (A)', 'VUK Enflasyon Düzeltmesi: ', '2025, 2026 ve 2027']);
});
test('Kapanış referansı sıkılaştırıldı (≤ 100 kelime) ve tüm kodlar duruyor', () => {
  const t = ref('Aylık, 3 aylık ve yıllık kapanışta hangi kayıtları yaparsın?');
  assert.ok(t.split(/\s+/).length <= 100, t.split(/\s+/).length + ' kelime');
  has(t, ['120→340', '320→159', '646/656', '770/257', '150→710-720-730→151→152', '770→771→632', '193 (B) / 360 (A)', '691 (B) / 370 (A)', '371 (B) / 193 (A)', '6xx→690→691→692→590']);
});
test('İthalat sorusu → yalnız ithalat parçası (İBKB/601 yok)', () => {
  const t = ref('İthalatta KDV nasıl takip edilir?');
  has(t, ['191', '159', '153']);
  lacks(t, ['İBKB', '601', 'İhraç kayıtlı']);
});
test('İhraç kayıtlı satış sorusu → 90 gün + GÇB + terkin', () => has(ref('İhraç kayıtlı satışta süre ne kadar?'), ['90 gün içinde GÇB', 'terkin']));
test('Genel dış ticaret sorusu → tüm parçalar', () => has(ref('Dış ticaret süreçlerini anlatır mısın?'), ['İthalat', 'Mal ihracatı', 'İhraç kayıtlı', 'KDV iadesi']));
test('KDV-2 kapsamı: kısmi ve tam tevkifat', () => has(ref('KDV-2 nedir?'), ['Kısmi ve tam tevkifatlı']));
test('ETDS: resmi defter adı', () => {
  const t = ref('ETDS hangi defterleri kapsar?');
  has(t, ['Pay Defteri ile Genel Kurul Toplantı ve Müzakere Defteri']);
  lacks(t, ['Genel Kurul Karar']);
});
test('Kurallar: kapanış dolgusu yasağı, tarih listesi eksiksiz, 85 kelime sınırı', () => {
  has(M.PROMPT_RULES.tr.join(' '), ['4 cümle = 4 ZORUNLU ADIM', 'kapanış dolgusu YASAK', 'güncel mevzuata göre yürütürüm', 'hatasız kapatırım', "25'i KDV-2, 26'sı MUHSGK, 28'i KDV-1", 'hiçbir maddeyi atlama', '85 kelimeyi ASLA aşma']);
  has(M.PROMPT_RULES.en.join(' '), ['4 sentences = 4 ZORUNLU ADIMLAR', 'Closing filler', 'without skipping any', 'NEVER exceed 85']);
});
test('Süreli kural: enflasyon notu 2028de "süresi doldu" uyarısı alır', () => {
  has(M.formatReference(M.selectAccountingContext('Enflasyon düzeltmesi var mı?', { now: new Date('2028-01-02T12:00:00+03:00') })), ['31.12.2027 tarihinde doldu']);
});

test('Yalnız kur sorusu → kısa biçim (isShortReference), kapanış + kur birlikte → tam blok + kur notu', () => {
  assert.strictEqual(M.isShortReference(sel('Dövizli hesaplarda kur değerlemesini nasıl yaparsın?')), true);
  assert.strictEqual(M.isShortReference(sel('Enflasyon muhasebesi 2026 yılında uygulanıyor mu?')), true);
  assert.strictEqual(M.isShortReference(sel('Kurumlar vergisi nasıl hesaplanır?')), false);
  const both = ref('3 aylık kapanışta kur değerlemesi nasıl yapılır?');
  has(both, ['ZORUNLU ADIMLAR', '193 (B) / 360 (A)', 'Kur Değerlemesi: ', 'TCMB döviz alış kuru']);
});
test('Kural 4: 70-80 hedef, tek notta 2-3 cümle / 35-55 kelime', () => {
  has(M.PROMPT_RULES.tr.join(' '), ['70-80 kelime hedefle', '2-3 cümle, 35-55 kelime', 'uzatmak için dolgu yazma']);
  has(M.PROMPT_RULES.en.join(' '), ['aim for 70-80 words', '35-55 words', 'never pad']);
});

console.log('\nGeniş sorular (95 kelime) ve dolgu filtresi');
test('isWideReference: kapanış tam blok ve karşılaştırma geniş; tek blok/not değil', () => {
  assert.strictEqual(M.isWideReference(sel('Aylık, 3 aylık ve yıllık kapanışta hangi kayıtları yaparsın?')), true);
  assert.strictEqual(M.isWideReference(sel('Şahıs şirketi ile limited şirket arasında vergi açısından fark nedir?')), true);
  assert.strictEqual(M.isWideReference(sel('Kurumlar vergisi nasıl hesaplanır?')), false);
  assert.strictEqual(M.isWideReference(sel('Dövizli hesaplarda kur değerlemesini nasıl yaparsın?')), false);
  assert.strictEqual(M.isWideReference(sel('Kendinden bahseder misin?')), false);
});
test('Kural 4 geniş soru istisnasını içeriyor', () => has(M.PROMPT_RULES.tr.join(' '), ['95 kelimeye kadar çık ama hiçbir ZORUNLU kodu atlama']));
const F = (t) => M.stripTrailingFiller(t, false);
test('Dolgu son cümlesi silinir (gerçek eval cevabı)', () => {
  const a = 'Alacak 120 Alıcılar hesabından 128 hesabına virmanlanır. Dönem sonunda 654 borç, 129 alacak kaydedilir. Tahsilde 129 borç, 644 alacak çalışır. Bu sistematik kayıt düzeniyle hem bilançonun doğruluğunu sağlar hem de vergi matrahını yasal mevzuata uygun şekilde yönetirim.';
  assert.strictEqual(F(a), 'Alacak 120 Alıcılar hesabından 128 hesabına virmanlanır. Dönem sonunda 654 borç, 129 alacak kaydedilir. Tahsilde 129 borç, 644 alacak çalışır.');
});
test('"güncel mevzuata göre yürütürüm" son cümlesi silinir', () => {
  assert.ok(!/yürütürüm/.test(F('Hayır, 2026da uygulanmıyor. 2025-2027 ertelendi. Mali tablolar düzeltilmez. Vergi uyum süreçlerini bu erteleme kapsamında güncel mevzuata göre yürütürüm.')));
});
test('Sayı/kod içeren son cümleye dokunulmaz', () => {
  const a = 'Birinci cümle 191. İkinci cümle 391. Üçüncü cümle. İade dosyasını eksiksiz sunarak 191 ve 136 hesaplar arasındaki dengeyi sağlarım.';
  assert.strictEqual(F(a), a);
});
test('Kısaltma (İŞKUR) içeren son cümleye dokunulmaz', () => {
  const a = 'Bir 335. İki 360. Üç 361. On ve üzeri çalışanımız varsa İŞKUR çizelgesini girerek süreci mevzuata uygun sonlandırırım.';
  assert.strictEqual(F(a), a);
});
test('Somut terim (Defter-Beyan, geçici vergi) içeren son cümleye dokunulmaz', () => {
  const a = 'Bir 10. İki 14. Üç ETDS. İşletme esasındaki şahıslar Defter-Beyan Sistemi kullanırken bilanço usulündekiler beratları yasal sürelerde onaylatır.';
  assert.strictEqual(F(a), a);
  const b = 'Bir 646. İki 656. Üç TCMB. Bu işlemi geçici vergi dönemlerinde ve yıl sonunda yasal zorunluluk gereği yaparım.';
  assert.strictEqual(F(b), b);
});
test('Dolgu kalıbı olmayan son cümle ve 2 cümlelik cevap korunur', () => {
  const a = 'Bir 191. İki 391. Şahıs işletmesinde vergi gider yazılamaz.';
  assert.strictEqual(F(a), a);
  const b = 'KDV-1 28inde verilir. Süreci mevzuata uygun yönetirim.';
  assert.strictEqual(F(b), b);
});
test('İngilizce dolgu son cümlesi silinir', () => {
  assert.strictEqual(M.stripTrailingFiller('VAT is filed on the 28th. Account 191 is offset against 391. Any excess goes to 190. I manage the whole process in line with current regulations.', true),
    'VAT is filed on the 28th. Account 191 is offset against 391. Any excess goes to 190.');
});

console.log('\nYeni bloklar: UFRS/TFRS, kıdem/izin, ertelenmiş vergi, SAP FI');
[
  ['UFRS ile VUK arasındaki farklar nelerdir?', ['ufrs_vuk']],
  ['Leasing işlemleri TFRS 16ya göre nasıl kaydedilir?', ['tfrs16']], // v11: özel TFRS 16 bloğu
  ['Kıdem tazminatı karşılığı nasıl ayrılır?', ['kidem_izin']],
  ['Kullanılmayan izin karşılığı ayırır mısın?', ['kidem_izin']],
  ['Ertelenmiş vergi nedir, nasıl hesaplanır?', ['ertelenmis_vergi']],
  ["SAP'de F110 ne işe yarar?", ['sap_fi']],
  ['MIRO ile MIGO arasındaki fark ne?', ['sap_fi']],
  ['UFRS de kıdem tazminatı nasıl muhasebeleştirilir?', ['ufrs_vuk', 'kidem_izin']],
  ['Bütçe sapma analizi nasıl yapılır?', []],
  ['Sapma olursa ne yaparsın?', []]
].forEach(([q, exp]) => test(`"${q}" → [${exp.join(', ')}]`, () => assert.deepStrictEqual(ids(q), exp)));
test('Kıdem bloğu: 30 günlük ücret, tavan doğrulama, 472→372, KKEG, TMS 19 aktüeryal, 379 izin', () => {
  has(ref('Kıdem tazminatı karşılığı nasıl ayrılır?'), ['30 günlük giydirilmiş brüt ücret', 'tavanıyla sınırlı', '472 → 372', 'KKEG', 'TMS 19', 'aktüeryal', '770 (B) / 379 (A)']);
});
test('Ertelenmiş vergi: VUK/TDHP\'de tanınmaz, geçici/kalıcı fark, %25', () => {
  has(ref('Ertelenmiş vergi nedir?'), ["VUK/TDHP'de tanınmaz", 'geçici farklar', 'kalıcı farklar (ör. KKEG)', '%25']);
});
test('SAP FI: MIGO/MIRO/F110/F.13/FAGL_FCV/OB52/FB08', () => {
  has(ref("SAP'de ay sonu kapanışında hangi işlem kodlarını kullanırsın?"), ['MIGO', 'MIRO', 'F110', 'F.13', 'FAGL_FCV', 'OB52', 'FB08']);
});
test('"sapma" kelimesi SAP sanılmaz (kelime sonu eşleşmesi)', () => assert.deepStrictEqual(ids('Bütçe ile fiili arasındaki sapmayı nasıl açıklarsın?'), []));

console.log('\nİngilizce sözlük');
test('glossaryFor: referanstaki terimlerin İngilizcesi, en çok 14', () => {
  const g = M.glossaryFor(ref('KDV-2 nedir?'));
  has(g, ['Terms (TR = EN):', 'KDV-2 = withholding VAT return', 'İndirilecek KDV = input VAT', 'reverse charge']);
  assert.ok(g.split('; ').length <= 14);
  assert.strictEqual(M.glossaryFor(''), '');
});

console.log('\nOnaylı mevzuat düzeltmeleri');
test('Düzeltme yalnızca birebir geçen ifadeyi değiştirir; geçersiz kayıtlar elenir', () => {
  assert.strictEqual(M.setCorrections([{ block: 'dis_ticaret', eski: '31.01.2027', yeni: '31.01.2028' }, { block: 'yok', eski: 'abc', yeni: 'x' }, { block: 'kdv1', eski: 'ab', yeni: 'x' }, null]), 1);
  has(ref('İhracatta döviz bozdurma zorunlu mu?'), ['31.01.2028']);
  lacks(ref('İhracatta döviz bozdurma zorunlu mu?'), ['31.01.2027']);
  lacks(ref('KDV-1 ne zaman verilir?'), ['31.01.2028']);
  assert.ok(M.blockFullText('dis_ticaret').includes('31.01.2028'));
  M.setCorrections([]);
  has(ref('İhracatta döviz bozdurma zorunlu mu?'), ['31.01.2027']);
});
test('blockFullText parçaları satır sonuyla ayırır; iki parçaya yayılan ifade uygulanmaz (doğrulama satır bazlı olmalı)', () => {
  M.setCorrections([]);
  M.BLOCKS.forEach((b) => {
    const pieces = M.blockFullText(b.id).split('\n');
    const expected = [b.codes, ...(b.steps || []), ...(b.parts || []).map((p) => p.text), ...(b.notes || []).map((x) => x.text)].filter(Boolean);
    assert.strictEqual(pieces.length, expected.length, b.id);
  });
  const [p0, p1] = M.blockFullText('kdv1').split('\n');
  const across = p0.slice(-8) + ' ' + p1.slice(0, 8);
  M.setCorrections([{ block: 'kdv1', eski: across, yeni: 'DEGISTI' }]);
  lacks(ref('KDV-1 ne zaman verilir?'), ['DEGISTI']);
  M.setCorrections([{ block: 'kdv1', eski: p1.slice(0, 12), yeni: 'DEGISTI' }]);
  has(ref('KDV-1 ne zaman verilir?'), ['DEGISTI']);
  M.setCorrections([]);
});
test('Düzeltilen süreli kural artık "süresi doldu" uyarısı vermez', () => {
  const at = new Date('2027-02-01T12:00:00+03:00');
  assert.strictEqual(M.checkFreshness(at).expired.length, 1);
  M.setCorrections([{ block: 'dis_ticaret', eski: '31.01.2027', yeni: '31.01.2028' }]);
  assert.strictEqual(M.checkFreshness(at).expired.length, 0);
  assert.ok(!/doldu/.test(M.formatReference(M.selectAccountingContext('İhracatta döviz bozdurma zorunlu mu?', { now: at }))));
  M.setCorrections([]);
});

console.log('\nRapor: eksik kodlar');
test('missingCodes: cevapta geçmeyen zorunlu kodlar', () => {
  assert.deepStrictEqual(M.missingCodes('691 borç 370 alacak, 371/193 virmanı', ['kurumlar_vergisi']), [{ id: 'kurumlar_vergisi', title: 'Kurumlar Vergisi', missing: ['360'] }]);
  assert.deepStrictEqual(M.missingCodes('691 370 371 193 360', ['kurumlar_vergisi']), []);
  assert.deepStrictEqual(M.missingCodes('x', ['edefter_etds', 'sap_fi']), []);
  assert.deepStrictEqual(M.missingCodes('x', ['yok']), []);
});

console.log('\nOrtak kalite ölçütleri (kalite.js)');
const K = require('../renderer/kalite.js');
test('19 altın soru, her birinde konu etiketi; eval_gold aynı modülü kullanır', () => {
  assert.strictEqual(K.GOLD.length, 23);
  assert.ok(K.GOLD.every((g) => g.id && g.konu && g.q && Object.keys(g.must).length));
  assert.strictEqual(require('./eval_gold.js'), K);
});
test('Her altın sorunun modül referansı ölçütlerden tam puan alır', () => {
  K.GOLD.forEach((g) => { const r = K.score(g, ref(g.q)); assert.ok(r.score === 100 && r.pass, `${g.id}: ${r.score} ${r.missing.join('|')}`); });
});
test('SAP sorusunda ERP adı cezası yok, diğerlerinde var', () => {
  const sap = K.GOLD.find((g) => g.id === 'sap');
  assert.strictEqual(K.score(sap, 'MIGO MIRO F110 GR/IR SAP').erp, false);
  assert.strictEqual(K.score(K.GOLD[0], 'SAP ile 28 191 391 190 360').erp, true);
});

console.log('\nYapı');
test('20 izole blok, benzersiz id', () => {
  assert.deepStrictEqual(M.BLOCKS.map((b) => b.id), ['kdv1', 'kdv2_tevkifat', 'bordro_muhsgk', 'gecici_vergi', 'kurumlar_vergisi', 'gelir_vergisi',
    'kapanis_aylik_3aylik_yillik', 'edefter_etds', 'aylik_4_hafta', 'mutabakat_babs', 'dis_ticaret', 'diger_hesap_vergiler',
    'ufrs_vuk', 'kidem_izin', 'ertelenmis_vergi', 'sap_fi', 'tfrs16', 'tfrs15', 'tms36', 'excel']);
});

console.log('\nYeni bloklar: TFRS 16, TFRS 15, TMS 36, Excel');
test('TFRS 16 soruları tfrs16 bloğuna gider; genel UFRS-VUK bloğu karışmaz', () => {
  for (const q of ['TFRS 16 kapsamında kiralama işlemlerini nasıl muhasebeleştirirsin?', 'IFRS 16 nedir?', 'Kullanım hakkı varlığı nasıl hesaplanır?', 'How do you account for a lease under IFRS 16?']) {
    assert.deepStrictEqual(ids(q), ['tfrs16'], q);
  }
  has(ref('TFRS 16 nedir?'), ['Kullanım hakkı varlığı', 'kira yükümlülüğü', '12 ay', 'FAVÖK']);
});
test('TFRS 15 soruları tfrs15 bloğuna gider (5 adım, edim yükümlülüğü)', () => {
  for (const q of ['TFRS 15 hasılat kaydında 5 adımı anlatır mısın?', 'Edim yükümlülüğü nedir?', 'Revenue recognition under IFRS 15?']) {
    assert.deepStrictEqual(ids(q), ['tfrs15'], q);
  }
  has(ref('TFRS 15 nedir?'), ['5 adım', 'edim', '340', '380']);
});
test('TMS 36 soruları tms36 bloğuna gider; stok değer düşüklüğü TMS 36 sayılmaz', () => {
  for (const q of ['TMS 36 değer düşüklüğü testi nasıl yapılır?', 'Şerefiye değer düşüklüğü testi nasıl yapılır?', 'Maddi duran varlıkta değer düşüklüğü nasıl yapılır?', 'What is the recoverable amount under IAS 36?']) {
    assert.deepStrictEqual(ids(q), ['tms36'], q);
  }
  assert.ok(!ids('Stok değer düşüklüğü nasıl yapılır?').includes('tms36'));
  has(ref('TMS 36 nedir?'), ['Geri kazanılabilir tutar', 'kullanım değeri', 'NÜB', 'şerefiye zararı iptal edilmez']);
});
test('Excel soruları excel bloğuna gider; Türkçe fonksiyon adları doğru', () => {
  for (const q of ["Excel'de hangi formülleri kullanırsın?", 'DÜŞEYARA ile ÇAPRAZARA farkı nedir?', 'XLOOKUP ile VLOOKUP farkı nedir?', 'Pivot table ile ne yaparsın?']) {
    assert.deepStrictEqual(ids(q), ['excel'], q);
  }
  has(ref('XLOOKUP nedir?'), ['ÇAPRAZARA', 'DÜŞEYARA', 'İNDİS/KAÇINCI', 'ÇOKETOPLA', 'EĞERHATA', '#YOK', 'Power Query']);
});
test('VUK karşılaştırması sorulursa genel UFRS-VUK bloğu ikinci blok olarak kalır; eski yönlendirmeler değişmedi', () => {
  assert.deepStrictEqual(ids('TFRS 16 ile VUK arasındaki fark nedir?'), ['tfrs16', 'ufrs_vuk']);
  assert.deepStrictEqual(ids('UFRS ile VUK arasındaki farklar nelerdir?'), ['ufrs_vuk']);
  assert.deepStrictEqual(ids('Kıdem tazminatı karşılığı nasıl hesaplanır?'), ['kidem_izin']);
  assert.deepStrictEqual(ids('Ertelenmiş vergi nasıl hesaplanır?'), ['ertelenmis_vergi']);
  assert.deepStrictEqual(ids('SAP FI de hangi işlem kodlarını kullanırsın?'), ['sap_fi']);
});
test('Excel bloğu mevzuat kontrolüne girmez (noCheck), diğer yeni bloklar girer', () => {
  assert.strictEqual(M.BLOCKS.find((b) => b.id === 'excel').noCheck, true);
  assert.ok(['tfrs16', 'tfrs15', 'tms36'].every((id) => !M.BLOCKS.find((b) => b.id === id).noCheck));
});
test('Her blokta ZORUNLU kodlar + 4 ZORUNLU ADIM (karma blokta alt maddeler)', () => {
  M.BLOCKS.forEach((b) => {
    if (b.parts) { assert.ok(b.parts.length >= 4 && b.parts.every((p) => p.text && p.keys.length), b.id); return; }
    assert.ok(b.codes && b.codes.length > 20, b.id + ' codes');
    assert.strictEqual(b.steps.length, 4, b.id + ' steps');
  });
});
test('BA-BS yalnızca mutabakat_babs bloğunda; Turizm yalnızca karma blokta', () => {
  M.BLOCKS.forEach((b) => {
    const t = [b.codes, ...b.steps, ...(b.parts || []).map((p) => p.text)].join(' ');
    if (b.id !== 'mutabakat_babs') assert.ok(!/BA-BS/.test(t), b.id);
    if (b.id !== 'diger_hesap_vergiler') assert.ok(!/Turizm/.test(t), b.id);
  });
});
test('Referans boyutu kontrollü (tek blok ≤ 1000 karakter)', () => {
  M.BLOCKS.forEach((b) => {
    const t = M.formatReference([{ ...b, codesLabel: 'X', parts: (b.parts || []).filter((p) => p.group === 'vergi').map((p) => p.text) }]);
    assert.ok(t.length <= 1000, `${b.id}: ${t.length}`);
  });
});

console.log(`\n${passed} geçti, ${failed} başarısız`);
process.exit(failed ? 1 : 0);
