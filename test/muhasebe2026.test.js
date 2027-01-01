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
    ['geçmiş yıl zararları (son 5 yıl, KVK md. 9)', 'KKEG', '%25', '%30', '691 (B) / 370 (A)', '371 (B) / 193 (A)', '4 dönem geçici vergi', 'Nisan ayı sonuna kadar', '370 (B) / 371 (A) / 360 (A)'],
    ['BA-BS', 'Hafta', 'Turizm', 'Mutabakat', 'enflasyon']],
  ['Yıllık gelir vergisi nasıl hesaplanır, ne zaman beyan edilip ödenir?', ['gelir_vergisi'],
    ['Şahıs işletmesinde', 'geçmiş yıl zararları', 'GVK md. 103 artan oranlı tarife (%15-%40)', '193', 'Mart ayında beyan, Mart ve Temmuz aylarında 2 eşit taksitte ödeme'],
    ["Mart'ta 2 taksit", 'Nisan ayı sonuna', 'BA-BS']],
  ['Aylık, 3 aylık ve yıllık kapanışta hangi kayıtları yaparsın?', ['kapanis_aylik_3aylik_yillik'],
    ['120→340', '320→159', '180→7xx', '380→6xx', '381', '646/656', '711/721/731→151→152→620', '770→771→632', '193 (B) / 360 (A)', '691 (B) / 370 (A)', '371 (B) / 193 (A)', '690→691→692→590'],
    ['BA-BS', 'Turizm', 'Hafta']],
  ['Şahıs şirketi ile limited şirket arasında vergi açısından fark nedir?', ['gelir_vergisi', 'kurumlar_vergisi'],
    ['Mart ve Temmuz aylarında 2 eşit taksitte', 'artan oranlı tarife (%15-%40)', '%25', 'Nisan ayı sonuna kadar', '691 (B) / 370 (A)'],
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
  ['İthalatta KDV nasıl takip edilir?', ['ithalat_detay', 'dis_ticaret']],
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
  has(t, ["Sürekli Damga Vergisi izleyen ayın 26'sı", 'MUHSGK ile']);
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
test('checkFreshness: 22.12.2026 → 2027 tutarları işlendiği için yıl sonunda biten süreli kural yok; yalnız İBKB yaklaşıyor', () => {
  const f = M.checkFreshness(at('2026-12-22'));
  assert.deepStrictEqual([f.expired.length, f.soon.map((r) => r.block), f.staleDays], [0, ['dis_ticaret'], -10]); // içerik 01.01.2027'de doğrulandı
  assert.strictEqual(f.soon[0].daysLeft, 41);
});
test('checkFreshness: 15.12.2027 → 2027 tutarlı kurallar (binek, ücret tarifesi) ve yıl sonu kuralları yaklaşıyor; 05.01.2028 → süresi doldu', () => {
  const f = M.checkFreshness(at('2027-12-15'));
  assert.deepStrictEqual([f.expired.map((r) => r.block), f.soon.map((r) => r.block)], [['dis_ticaret'], ['binek_gider_kisiti', 'diger_hesap_vergiler', 'bordro_detay', 'bordro_detay', 'vergi_uygulama', 'kurumlar_vergisi']]);
  assert.ok(f.soon.every((r) => r.daysLeft === 17 && r.until === '2027-12-31')); assert.deepStrictEqual(f.soon.filter((r) => /2027/.test(r.label) && /2028/.test(r.label)).map((r) => r.key), ['58.000', '240.000']);
  assert.deepStrictEqual(M.checkFreshness(at('2028-01-05')).expired.map((r) => r.block), ['binek_gider_kisiti', 'dis_ticaret', 'diger_hesap_vergiler', 'bordro_detay', 'bordro_detay', 'vergi_uygulama', 'kurumlar_vergisi']);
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
  has(t, ['120→340', '320→159', '646/656', '770/257', '711/721/731→151→152→620', '770→771→632', '400→303', '193 (B) / 360 (A)', '691 (B) / 370 (A)', '371 (B) / 193 (A)', '6xx→690→691→692→590']);
  lacks(t, ['400→300', '150→710-720-730→151→152']);
});
test('İthalat sorusu → yalnız ithalat parçası (İBKB/601 yok)', () => {
  const t = ref('İthalatta KDV nasıl takip edilir?');
  has(t, ['191', '159', '153']);
  lacks(t, ['İBKB', '601', 'İhraç kayıtlı']);
});
test('İhraç kayıtlı satış sorusu → 3 takvim ayı + GÇB + terkin', () => { const t = ref('İhraç kayıtlı satışta süre ne kadar?'); has(t, ['teslim tarihini takip eden ay başından itibaren 3 ay içinde GÇB', 'terkin']); lacks(t, ['90 gün']); });
test('Genel dış ticaret sorusu → tüm parçalar', () => has(ref('Dış ticaret süreçlerini anlatır mısın?'), ['İthalat', 'Mal ihracatı', 'İhraç kayıtlı', 'KDV iadesi']));
test('KDV-2 kapsamı: kısmi/yurt dışı hizmet ayrımı, 770/740/153 borç ayağı, ödeme şartlı 191/198 ve şerit', () => {
  const k = ref('KDV-2 nedir?');
  has(k, ['kısmi ve tam tevkifatlı', 'KDVK md. 9', '770/740/153', 'yurt dışı hizmet alımında satıcıya KDV ödenmez', 'ödeme şartlı 191 alt hesabında (veya 198 takip hesabında)', '360 (B) / 102 (A)', "28'indeki KDV-1"]);
  assert.strictEqual(M.quickJournalStrip('KDV-2 nedir?'), "770/740/153 + 191 (B) / 360 Sorumlu KDV + 320 (A) · 25'i 360→102 öde → 28'i indir");
});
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
  ['Bütçe sapma analizi nasıl yapılır?', ['finansal_analiz']], // Ö9: bütçe-fiili sapma artık finansal analiz bloğunda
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
test('"sapma" kelimesi SAP sanılmaz (kelime sonu eşleşmesi); bütçe-fiili sapma Ö9 finansal analiz bloğuna gider', () => {
  assert.deepStrictEqual(ids('Bütçe ile fiili arasındaki sapmayı nasıl açıklarsın?'), ['finansal_analiz']);
  assert.ok(!ids('Sapma olursa ne yaparsın?').includes('sap_fi'));
});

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
  assert.deepStrictEqual(M.checkFreshness(at).expired.map((r) => r.block), []);
  assert.ok(!/doldu/.test(M.formatReference(M.selectAccountingContext('İhracatta döviz bozdurma zorunlu mu?', { now: at }))));
  M.setCorrections([]);
  // 2028'de 2027 tutarlı kurallar dolar; tutarı düzeltilen kural listeden çıkar, öbürleri kalır
  const y28 = new Date('2028-01-05T12:00:00+03:00'); assert.strictEqual(M.checkFreshness(y28).expired.length, 7);
  M.setCorrections([{ block: 'binek_gider_kisiti', eski: '58.000', yeni: '99.000' }]);
  assert.deepStrictEqual(M.checkFreshness(y28).expired.map((r) => r.block), ['dis_ticaret', 'diger_hesap_vergiler', 'bordro_detay', 'bordro_detay', 'vergi_uygulama', 'kurumlar_vergisi']);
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
test('52 altın soru, her birinde konu etiketi ve tüm 41 blok kapsanır; eval_gold aynı modülü kullanır', () => {
  assert.strictEqual(K.GOLD.length, 52);
  assert.ok(K.GOLD.every((g) => g.id && g.konu && g.q && Object.keys(g.must).length));
  assert.strictEqual(require('./eval_gold.js'), K);
  const covered = new Set();
  K.GOLD.forEach((g) => M.selectAccountingContext(g.q).forEach((b) => covered.add(b.id)));
  assert.deepStrictEqual(M.BLOCKS.map((b) => b.id).filter((id) => !covered.has(id)), []);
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
test('41 izole blok, benzersiz id', () => {
  assert.deepStrictEqual(M.BLOCKS.map((b) => b.id), ['kdv1', 'kdv2_tevkifat', 'bordro_muhsgk', 'gecici_vergi', 'kurumlar_vergisi', 'gelir_vergisi',
    'kapanis_aylik_3aylik_yillik', 'yillara_sari_insaat', 'edefter_etds', 'aylik_4_hafta', 'mutabakat_babs', 'uclu_eslestirme', 'dis_ticaret', 'ithalat_detay', 'ihracat_detay', 'diger_hesap_vergiler',
    'ufrs_vuk', 'kidem_izin', 'ertelenmis_vergi', 'sap_fi', 'tfrs16', 'tfrs15', 'tms36', 'excel',
    'stok_tms2', 'efatura_earsiv', 'binek_gider_kisiti', 'sabit_kiymet_yenileme', 'finansal_analiz', 'ic_kontrol', 'stok_deger_dusen', 'kredi_karti_masraf', 'ap_odeme', 'netsuite_erp',
    'vergi_uygulama', 'kayit_detay', 'bordro_detay', 'denetim_tfrs', 'maliyet_butce', 'enerji_uretim', 'dynamics365']);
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

console.log('\nİ7: Yeni konular (Stok/TMS 2, e-Fatura, Binek Araç, Sabit Kıymet/549, Örtülü Sermaye, Transfer Fiyatlandırması) & takip alt-bağlamı');
test('Stok değerleme ve TMS 2 soruları stok_tms2 bloğuna gider (LIFO yasak, 153/158/621/197/397)', () => {
  for (const q of ['Stok değerleme yöntemleri nelerdir, LIFO kullanılır mı?', 'Stok değer düşüklüğü nasıl yapılır?', 'Envanter sayım noksanı ve fazlası nasıl kaydedilir?', 'How do you value inventory under IAS 2?']) {
    assert.deepStrictEqual(ids(q), ['stok_tms2'], q);
  }
  has(ref('Stok değerleme yöntemleri nelerdir?'), ['FIFO', 'LIFO', '158', '621', '197', '397']);
});
test('Zayi mal: 689 (B) / 153 + 391 (A); belgeli zayi gider (KDVK 58), çalınma/belgesiz KKEG (+950/951), mücbir sebepte KDV düzeltilmez', () => {
  for (const q of ['Zayi olan mal nasıl kaydedilir?', 'Depodan çalınan mal nasıl muhasebeleştirilir?', 'Hırsızlık sonucu kaybolan stokun KDV\'si ne olur?', 'Depremde zayi olan malın KDV\'si düzeltilir mi?']) {
    assert.deepStrictEqual(ids(q), ['stok_tms2'], q);
  }
  // İmha (SKT/bozulma) artık daha özel "değeri düşen / SKT stok" bloğunda: Takdir Komisyonu + KDVK 30/c düzeltmesi
  assert.deepStrictEqual(ids('İmha tutanağıyla imha edilen ürünler gider yazılır mı?'), ['stok_deger_dusen']);
  const z = ref('Zayi olan mal nasıl kaydedilir?');
  has(z, ['689 (B) / 153 + 391 İlave Edilecek KDV (A)', 'Takdir Komisyonu/imha tutanağıyla belgeli zayide mal ve düzeltilen KDV gider (KDVK md. 58)',
    'çalınma/belgesiz zayide ikisi de KKEG (+ 950/951)', 'deprem/sel/mücbir sebep yangında KDV düzeltilmez']);
  lacks(z, ['KKEG (950/951) (B)', 'aynı aydaysa 191']);
  assert.deepStrictEqual(M.checkSpokenCodes('', ['stok_tms2']).required, ['153', '158', '621', '654', '197|397', '391']);
  for (const q of ['En büyük zayıf yönün nedir?', 'Zayıf olduğun bir konu var mı?']) assert.deepStrictEqual(ids(q), [], q); // "zayıf" ≠ "zayi"
  assert.deepStrictEqual(ids('Yangında zayiat olan stok nasıl kaydedilir?'), ['stok_tms2']);
});
test('e-Fatura / e-Arşiv / Temel-Ticari fatura soruları efatura_earsiv bloğuna gider (7 gün / 8 gün)', () => {
  for (const q of ['Temel fatura ile ticari fatura arasındaki fark nedir?', 'Fatura düzenleme süresi kaç gündür?', 'e-İrsaliye ne zaman düzenlenir?']) {
    assert.deepStrictEqual(ids(q), ['efatura_earsiv'], q);
  }
  has(ref('Temel fatura ile ticari fatura farkı nedir?'), ['7 gün', '8 gün', 'KEP', 'e-Arşiv']);
});
test('Binek araç gider kısıtlaması soruları binek_gider_kisiti bloğuna gider (%70/%30 KKEG, GVK 40/1, 950/951, 254 ve 5. yıl kıst itfası)', () => {
  for (const q of ['Binek araç gider kısıtlaması nasıl muhasebeleştirilir?', 'Kıst amortisman hangi araçlarda uygulanır?']) {
    assert.deepStrictEqual(ids(q), ['binek_gider_kisiti'], q);
  }
  const b = ref('Binek araç gider kısıtlaması nedir?');
  has(b, ['%70', '%30', '770/760 KKEG alt hesabına', '950 (B) / 951 (A)', '191', 'MTV', 'GVK md. 40/1', '254 Taşıtlar', 'kıst amortisman', '5. yılda itfa edilir']);
  lacks(b, ['689', "VUK'un belirlediği"]);
  const codes = M.checkSpokenCodes('770 191 254 257 950', ['binek_gider_kisiti']);
  assert.deepStrictEqual(codes.required, ['770|760', '191', '254', '257', '950|951']);
  assert.ok(!codes.required.some((g) => /\b(689|320|102)\b/.test(g)), 'karşı bacak/689 zorunlu değil');
  assert.deepStrictEqual(codes.missing, []);
  assert.ok(M.quickJournalStrip('Binek araç gider kısıtlaması nedir?').includes('GVK 40/1') && M.quickJournalStrip('Binek araç gider kısıtlaması nedir?').includes('950/951'));
});
test('Sabit kıymet satışı ve yenileme fonu soruları sabit_kiymet_yenileme bloğuna gider (549, 3 yıl, 679/689)', () => {
  for (const q of ['Yenileme fonu nedir ve nasıl muhasebeleştirilir?', 'Demirbaş satış kaydı nasıl yapılır?']) {
    assert.deepStrictEqual(ids(q), ['sabit_kiymet_yenileme'], q);
  }
  has(ref('Yenileme fonu nasıl uygulanır?'), ['549', '3 yıl', '257', '679', '689']);
});
test('Örtülü sermaye ve transfer fiyatlandırması karma bloktan yalnızca kendi alt maddesini alır (Turizm/Damga sızmaz)', () => {
  const os = ref('Örtülü sermaye şartları nelerdir?');
  has(os, ['öz sermayenin 3 katını', 'KKEG']);
  lacks(os, ['Turizm', 'Damga', 'Transfer fiyatlandırması']);
  const tf = ref('Transfer fiyatlandırması ve emsallere uygunluk nedir?');
  has(tf, ['emsallere uygun', 'ilişkili kişi']);
  lacks(tf, ['Turizm', 'Damga', 'Örtülü sermaye (KVK m.12)']);
});
test('Yıl sonu amortisman sorusu tüm kapanış bloğunu sızdırmaz', () => {
  assert.deepStrictEqual(ids('Yıl sonunda amortisman kaydı nasıl yapılır?'), ['diger_hesap_vergiler']);
  lacks(ref('Yıl sonunda amortisman kaydı nasıl yapılır?'), ['120→340', '150→710']);
});
test('Takip sorusunda alt-parça ve not bağlamı korunur (Şüpheli alacak takibinde Damga/Turizm sızmaz)', () => {
  const first = sel('Şüpheli alacak karşılığı nasıl ayrılır?');
  assert.strictEqual(first[0].spec, 'diger_hesap_vergiler:parts:supheli');
  const follow = M.selectAccountingContext('Peki tahsil edilirse kaydı nasıl?', { prevIds: [first[0].spec] });
  const followRef = M.formatReference(follow);
  has(followRef, ['129', '644']);
  lacks(followRef, ['Damga', 'Turizm', 'GEKAP', 'MTV']);

  const infFirst = sel('Enflasyon muhasebesi 2026 yılında uygulanıyor mu?');
  assert.strictEqual(infFirst[0].spec, 'kurumlar_vergisi:note:enflasyon');
  const infFollow = M.selectAccountingContext('Peki bu durumda kaydı yapılır mı?', { prevIds: [infFirst[0].spec] });
  assert.strictEqual(M.isShortReference(infFollow), true);
  has(M.formatReference(infFollow), ['2025, 2026 ve 2027']);
  lacks(M.formatReference(infFollow), ['691', '370']);
});

console.log('\nÖ2 (0 ms Yevmiye Şeridi), Ö4 (Canlı Zorunlu Kod Kontrolü) ve İ8 (kalite.js kuralları)');
test('Ö2 quickJournalStrip: tüm 41 blok, alt parça ve notlarda ≤ 125 karakter, İK sorusunda boş', () => {
  M.BLOCKS.forEach((b) => {
    assert.ok(b.strip && b.strip.length >= 20 && b.strip.length <= 125, `${b.id} strip (${b.strip && b.strip.length}): ${b.strip}`);
    (b.parts || []).forEach((p) => { if (p.strip) assert.ok(p.strip.length <= 125, `${b.id}:parts:${p.id} strip (${p.strip.length})`); });
    (b.notes || []).forEach((n) => { if (n.strip) assert.ok(n.strip.length <= 125, `${b.id}:note:${n.id} strip (${n.strip.length})`); });
  });
  assert.ok(M.quickJournalStrip('KDV-2 nedir?').includes('360'));
  assert.ok(M.quickJournalStrip('Şüpheli alacak karşılığı nasıl ayrılır?').includes('129'));
  assert.ok(M.quickJournalStrip('Enflasyon muhasebesi uygulanıyor mu?').includes('2025'));
  assert.strictEqual(M.quickJournalStrip('Kendinden bahseder misin?'), '');
});
test('Ö4 checkSpokenCodes: tam blok ve alt-parça kodlarını takip eder, 180 gün süresini kod saymaz', () => {
  const r1 = M.checkSpokenCodes('191 ile 391 mahsup edilir, 360 ödenir', ['kdv1']);
  assert.deepStrictEqual(r1, { required: ['191', '391', '190', '360'], said: ['191', '391', '360'], missing: ['190'] });
  const r2 = M.checkSpokenCodes('120 den 128 e alırım, 654 borç 129 alacak', ['diger_hesap_vergiler:parts:supheli']);
  assert.deepStrictEqual(r2, { required: ['120', '128', '654', '129', '644'], said: ['120', '128', '654', '129'], missing: ['644'] });
  const r3 = M.checkSpokenCodes('601 hesabına yazarım', ['dis_ticaret:parts:ihracat']);
  assert.deepStrictEqual(r3, { required: ['120', '601'], said: ['601'], missing: ['120'] });
  assert.deepStrictEqual(M.checkSpokenCodes('120 borç 601 alacak; 180 gün içinde', ['dis_ticaret:parts:ihracat']).missing, []);
  assert.deepStrictEqual(M.checkSpokenCodes('berat yüklenir', ['edefter_etds']).required, []);
});
test('İ8 kalite.js: 65-85 kelime tavanı, cümle sayısı, büyük/küçük harf ERP yasağı ve markdown cezası', () => {
  const g = K.GOLD[0]; // kdv1
  const good70 = "Ay sonunda e-Fatura listeleriyle mizandaki 191 İndirilecek KDV ve 391 Hesaplanan KDV bakiyelerinin mutabakatını yaparım. Tahakkuk kaydında 391 borç ve 191 alacak çalıştırarak 191 büyükse farkı 190 Devreden KDV hesabına, 391 büyükse 360 Ödenecek Vergi hesabına alırım. KDV-1 beyannamesini izleyen ayın 28'inde onaylayıp ödemesini aynı gün tamamlarım. Kanunen kabul edilmeyen giderlere ait KDV ile ödenmemiş sorumlu sıfatıyla KDV tutarlarını 191 hesapta kesinlikle indirim konusu yapmam.";
  const sGood = K.score(g, good70, { checkLength: true });
  assert.strictEqual(sGood.pass, true);
  assert.strictEqual(sGood.sentences, 4);
  assert.ok(sGood.words >= 65 && sGood.words <= 85, `kelime: ${sGood.words}`);

  // Küçük harfle "logo" veya "netsis" geçerse ERP yasağı devreye girer ve pass=false olur
  const sErp = K.score(g, good70 + ' Kayıtları logo üzerinden kontrol ederim.', { checkLength: true });
  assert.strictEqual(sErp.erp, true);
  assert.strictEqual(sErp.pass, false);

  // 85 kelimeyi aşan cevap checkLength açıkken long=true ve pass=false olur
  const tooLong = good70 + ' Ayrıca her ay beyanname öncesinde tüm alış ve satış faturalarının vergi numarası kontrollerini tek tek yeniden gözden geçirerek arşivlerim ve dosyalarım.';
  const sLong = K.score(g, tooLong, { checkLength: true });
  assert.strictEqual(sLong.long, true);
  assert.strictEqual(sLong.pass, false);
});

console.log('\nmustCodes (| alternatif grupları) ve forbid (yasaklı yanlış mevzuat) kilidi');
test('mustCodes tek kaynak: istisnai iade/ödeme bacakları (136, 102, 320) zorunlu sayılmaz, metinde kalır', () => {
  assert.deepStrictEqual(M.checkSpokenCodes('', ['kurumlar_vergisi']).required, ['691', '370', '371', '193', '360']);
  has(ref('Kurumlar vergisi yıl sonu kaydı nasıl yapılır?'), ['136']);
  assert.deepStrictEqual(M.checkSpokenCodes('', ['kdv1']).required, ['191', '391', '190', '360']);
  has(ref('KDV-1 ne zaman verilir?'), ['102']);
  assert.deepStrictEqual(M.checkSpokenCodes('', ['kdv2_tevkifat']).required, ['770|740|153', '191', '360', '320']);
  has(ref('KDV-2 nedir?'), ['102 Bankalar']);
  has(ref('Binek araç gider kısıtlaması nedir?'), ['320/102']);
});
test('| alternatif grup: biri yeterli; okunur etiket "770/740/153"', () => {
  assert.strictEqual(M.codeGroupSatisfied('740 borç', '770|740|153'), true);
  assert.strictEqual(M.codeGroupSatisfied('7400 borç', '770|740|153'), false); // 3 hane sınırı
  assert.strictEqual(M.codeGroupLabel('770|740|153'), '770/740/153');
  assert.deepStrictEqual(M.missingCodes('740 191 360 320', ['kdv2_tevkifat']), []);
  assert.deepStrictEqual(M.missingCodes('191 360 320', ['kdv2_tevkifat']), [{ id: 'kdv2_tevkifat', title: 'KDV-2 ve Tevkifat', missing: ['770|740|153'] }]);
  const r = M.checkSpokenCodes('üç altmış: 360, 770 ve 335 ile 361', ['bordro_muhsgk']);
  assert.deepStrictEqual(r, { required: ['770|720|740|760', '335', '360', '361'], said: ['770|720|740|760', '335', '360', '361'], missing: [] });
});
test('Madde numaraları kod sayılmaz; mustCodes olmayan not/parça zorunlu kod istemez', () => {
  assert.deepStrictEqual(M.checkSpokenCodes('', ['kurumlar_vergisi:note:enflasyon']).required, []); // VUK mük. 298 kod değil
  assert.deepStrictEqual(M.checkSpokenCodes('', ['kapanis_aylik_3aylik_yillik:note:kur']).required, ['646', '656']);
  assert.deepStrictEqual(M.checkSpokenCodes('', ['diger_hesap_vergiler:parts:damga']).required, []);
  assert.deepStrictEqual(M.checkSpokenCodes('', ['edefter_etds', 'sap_fi', 'excel']).required, []);
});
test('Her mustCodes kodu kendi bloğunun referans metninde gerçekten geçer (uydurma zorunlu kod yok)', () => {
  M.BLOCKS.forEach((b) => {
    const items = [['', b], ...(b.parts || []).map((p) => [':parts:' + p.id, p]), ...(b.notes || []).map((n) => [':note:' + n.id, n])];
    for (const [suffix, item] of items) {
      for (const grp of item.mustCodes || []) {
        assert.ok(/^\d{3}(\|\d{3})*$/.test(grp), `${b.id}${suffix}: biçim ${grp}`);
        const text = suffix.startsWith(':note:') ? item.text : (suffix ? item.text : M.blockFullText(b.id));
        for (const c of grp.split('|')) assert.ok(new RegExp(`(^|\\D)${c}(\\D|$)`).test(text), `${b.id}${suffix}: ${c} metinde yok`);
      }
    }
  });
});
const FORBID_CASES = [
  ['kdv1', "KDV mahsubunu 391 ve 191 üzerinden her ayın 28'ine kadar tamamlarım.", "KDV mahsubunu ayın son günü yaparım, 28'inde beyan ederim."],
  ['kapanis_aylik_3aylik_yillik', "KDV mahsubunu 391 ve 191 üzerinden her ayın 28'ine kadar tamamlarım.", "KDV mahsubunu ayın son günü yaparım; beyan ve ödeme 28'inde."],
  ['vergi_uygulama:parts:yeniden_degerleme', 'Makineler için uzman raporlarını baz alarak değer artışını 522 hesaba alırım.', 'VUK yeniden değerlemesinde uzman raporu aranmaz; artış 522 hesaba alınır. TMS 16 modelinde uzman raporu kullanılır.'],
  ['enerji_uretim:parts:beyanname', 'Rüzgâr santrali elektrik satışı için ÖTV beyannamesi verir.', 'Rüzgâr ve güneş santrali elektrik satışı için ÖTV beyannamesi vermez.'],
  ['kdv1', "KKEG'ye ait KDV de 191'de indirim konusu yapılır.", "KKEG niteliğindeki giderlerin KDV'si 191'de indirim konusu yapılamaz."],
  ['kdv1', "KDV-1 beyannamesi izleyen ayın 26'sında verilir.", "KDV-1 beyannamesi izleyen ayın 28'inde verilir."],
  ['kdv1', "KDV-1 ayın 24'ü verilir.", "Beyan günleri: KDV-1 28'i, MUHSGK 26'sı, KDV-2 25'i."],
  ['kdv2_tevkifat', 'Tevkif edilen KDV ödenmeden de indirim konusu yapılır.', "Ödenmeyen KDV-2 indirim konusu yapılamaz; 25'inde ödenince indirilir."],
  ['kdv2_tevkifat', 'KDV-2 sadece tam tevkifat için verilir.', 'KDV-2 kısmi ve tam tevkifatta verilir; sadece tam tevkifat değil.'],
  ['kdv2_tevkifat', 'Yurt dışı hizmet alımında satıcıya KDV ödenir.', 'Yurt dışı hizmet alımında satıcıya KDV ödenmez.'],
  ['bordro_muhsgk', "SGK primleri ayın 26'sında ödenir.", "SGK primleri izleyen ayın son günü ödenir; MUHSGK 26'sında verilir."],
  ['bordro_muhsgk', 'Asgari ücret istisnası kaldırıldı.', 'Asgari ücret GV ve damga vergisi istisnası uygulanır.'],
  ['gecici_vergi', 'Geçici vergi tahakkukunda 370 ve 371 kullanılır.', 'Geçici vergi tahakkuku 193 (B) / 360 (A) yapılır; 370-371 kullanılmaz.'],
  ['gecici_vergi', 'Artık üç dönem geçici vergi veriliyor.', 'Yılda 4 dönem geçici vergi verilir.'],
  ['kurumlar_vergisi', "193'ün 370'i aşan kısmı 371'e yazılır.", "193 > 370 ise aşan kısım 136'ya alınır."],
  ['kurumlar_vergisi', 'Kurumlar vergisi üç taksitte ödenir.', 'Kurumlar vergisi Nisan ayı sonuna kadar tek seferde ödenir.'],
  ['kurumlar_vergisi:note:enflasyon', '2026 yılında enflasyon düzeltmesi tüm mükelleflerde uygulanır.', "Enflasyon düzeltmesi 2025, 2026 ve 2027 hesap dönemlerinde uygulanmaz; 2028'de tekrar uygulanacak."],
  ['ithalat_detay:parts:kur_stok', "VUK 238 uyarınca stok girişinden sonraki kur farkları maliyete eklenmez.", "VUK'ta stok girişinden sonraki kur farkı 646/656'ya yazılır, stokta kalana isabet eden kısım ihtiyari maliyete eklenebilir."],
  ['ithalat_detay:parts:kur_stok', 'Kur farkı ödeme kuru ile fatura tarihi arasındaki farktır.', 'Kur farkı, borcun kayıtlı kuru ile ödeme günü kuru arasındaki farktır.'],
  ['kapanis_aylik_3aylik_yillik', "Ay sonunda Muhtasar beyannamesini 26'sında veririm.", "Ay sonunda MUHSGK'yı (Muhtasar ve Prim Hizmet Beyannamesi) 26'sında veririm."],
  ['uclu_eslestirme', 'Fiyat farkı olan faturayı önce öderim, sonra satıcıyla düzeltirim.', 'Fiyat farkı olan faturaya ödeme blokajı koyar, satıcıyla düzeltmeden ödemem.'],
  ['ithalat_detay:parts:maliyet', 'İthalatta gümrükte ödenen KDV maliyete eklenir.', 'Gümrükte ödenen KDV maliyete eklenmez, 191 ile indirilir.'],
  ['ithalat_detay:parts:matrah_kkdf', 'Peşin ithalatta KKDF yüzde 6 olarak kesilir.', 'Peşin ithalatta KKDF alınmaz; kabul kredili ithalatta alınır.'],
  ['kurumlar_vergisi:note:indirimli', '2026 yılında imalat kazancına %12,5 kurumlar vergisi uygulanır.', "İmalat kazancına 2026'da 1 puan indirim, 2027'den itibaren %12,5 oran uygulanır."],
  ['kurumlar_vergisi:note:indirimli', 'İhracat indirimi 5 puan ile üretim indirimi 12,5 puan birlikte uygulanır.', 'Üretim kazancının ihracata isabet eden kısmında 5 puan ve 12,5 puan indirim birleşmez.'],
  ['gelir_vergisi', "Gelir vergisi Mart'ta 2 taksitte ödenir.", 'Mart ve Temmuz aylarında 2 eşit taksitte ödenir.'],
  ['gelir_vergisi', 'Şahıs işletmesinde 691 ve 370 karşılığı ayrılır.', 'Şahıs işletmesinde 691/370 karşılığı ayrılmaz.'],
  ['kapanis_aylik_3aylik_yillik', 'Net kâr 591 hesabına aktarılır.', 'Net kâr 590 Dönem Net Kârı hesabına aktarılır.'],
  ['kapanis_aylik_3aylik_yillik:note:kur', 'Dövizli kalemler döviz satış kuruyla değerlenir.', 'Dövizli kalemler TCMB döviz alış kuruyla değerlenir.'],
  ['edefter_etds', "Kebir XML GİB'e yüklenir.", 'Kebir XML yüklenmez, 10 yıl saklanır.'],
  ['edefter_etds', 'İkincil kopyalar oluşturulur.', 'Ayrı ikincil kopya kaldırıldı.'],
  ['edefter_etds', "Genel Kurul Karar Defteri ETDS'de tutulur.", "Genel Kurul Toplantı ve Müzakere Defteri ETDS'de tutulur."],
  ['mutabakat_babs', 'Form BA ve BS her ay verilir.', 'BA-BS formları kaldırıldı; mutabakat cari ekstreyle yapılır.'],
  ['dis_ticaret:parts:ihracat', "GÇB kapanmadan hasılat 601'e yazılır.", "Hasılat GÇB kapandıktan sonra 601'e yazılır."],
  ['dis_ticaret:parts:ihrac_kayitli', "İhraç kayıtlı satışta KDV'siz fatura kesilir.", 'İhraç kayıtlı satışta KDV hesaplanır ve tecil edilir.'],
  ['diger_hesap_vergiler:parts:supheli', 'Dava açılmadan karşılık vergi matrahından indirilir.', 'Dava veya icra aşamasındaki alacak için karşılık ayrılır.'],
  ['diger_hesap_vergiler:parts:reeskont', 'Dönem başında 657 alacaklandırılır.', 'Dönem başında 122 (B) / 647 (A) ile iptal edilir.'],
  ['diger_hesap_vergiler:parts:konaklama', "Konaklama vergisi 2026'da %2 uygulanır.", "Konaklama vergisi 31.12.2027'ye kadar %1 uygulanır."],
  ['diger_hesap_vergiler:parts:konaklama', "Konaklama vergisini 6802 sayılı Kanun uyarınca 31 Aralık 2027 tarihine kadar yüzde 1 oranıyla hesaplayıp izleyen ayın 26'sında beyan ederek 600 hesap altında takip ederim.", "Konaklama vergisi 600 hasılata yazılmaz, 360 Ödenecek Vergi ve Fonlar hesabında takip edilir."],
  ['kidem_izin', 'Kıdem tazminatı karşılığı ayrıldığı yıl vergi matrahından indirilir.', "Kıdem karşılığı KKEG'dir; ödendiği yıl gider yazılır."],
  ['kidem_izin', 'Kıdem tazminatı damga vergisinden istisnadır.', 'Kıdem tazminatında binde 7,59 damga vergisi kesilir.'],
  ['tms36', 'Geri kazanılabilir tutar, iki değerin düşük olanıdır.', 'Geri kazanılabilir tutar, iki değerin yüksek olanıdır.'],
  ['stok_tms2', 'LIFO yöntemi kullanılabilir.', "LIFO yöntemi VUK ve TMS 2'de yasaktır."],
  ['stok_tms2', 'Takdir komisyonu olmadan stok karşılığı vergi matrahından indirilir.', 'Takdir komisyonu kararıyla değeri düşen mal emsal bedelle değerlenir.'],
  ['efatura_earsiv', 'Temel fatura sistem üzerinden reddedilebilir.', 'Yalnız Ticari fatura 8 gün içinde reddedilebilir.'],
  ['efatura_earsiv', 'Fatura düzenleme süresi 10 gündür.', 'Fatura düzenleme süresi 7 gündür; teslim ayın sonundaysa fatura izleyen aya sarkabilir, KDV teslim ayına aittir.'],
  ['binek_gider_kisiti', "VUK'un belirlediği kira tavanı uygulanır.", "GVK md. 40/1 uyarınca kira tavanı 46.000 TL'dir."],
  ['binek_gider_kisiti', "%30'luk kısım 689 hesabına alınır.", "%30'luk kısım 770 KKEG alt hesabına alınır."],
  ['binek_gider_kisiti', "Binek araç MTV'si gider yazılır.", "Binek araç MTV'sinin tamamı KKEG'dir."],
  ['sabit_kiymet_yenileme', 'Serbest meslek erbabı yenileme fonu ayırabilir.', 'Yenileme fonunu yalnız bilanço esasındakiler ayırabilir.'],
  ['sabit_kiymet_yenileme', 'Satış yapıldığı yıl dahil üç yıl içinde kullanılmalı.', 'Satışı izleyen 3. takvim yılı sonuna kadar kullanılmalı.'],
  ['diger_hesap_vergiler', 'Vadesi 1 yılın altına inen kısım 400 (B) / 300 (A) ile virmanlanır.', 'Vadesi 1 yılın altına inen kısım 400 (B) / 303 (A) ile virmanlanır.'],
  ['diger_hesap_vergiler', 'Kısa vadeye inen kredi 400→300 aktarılır.', 'Kısa vadeye inen kredi 400→303 aktarılır.'],
  ['kapanis_aylik_3aylik_yillik:note:uretim_7a', 'Üretim maliyetleri dönem sonunda 771 ile yansıtılır.', 'Üretim maliyetleri dönem sonunda 711/721/731 ile 151 hesabına yansıtılır.'],
  ['yillara_sari_insaat', 'Hakedişlerden doğan kâr her yıl hakediş tutarına göre vergilendirilir.', 'Kâr işin bittiği geçici kabul yılında vergilendirilir.'],
  ['yillara_sari_insaat', 'Yıllara sari inşaatta hakediş stopajı %3 oranında kesilir.', 'Yıllara sari inşaatta hakediş stopajı genel olarak %5 oranında kesilir.'],
  ['diger_hesap_vergiler', 'Kira stopajı %20 oranında net tutar üzerinden hesaplanır.', 'Kira stopajı %20 oranında brüt tutar üzerinden hesaplanır.'],
  ['diger_hesap_vergiler', "Serbest meslek stopajı izleyen ayın 28'inde beyan edilir.", "Serbest meslek stopajı izleyen ayın 26'sında MUHSGK ile beyan edilir."]
];
test('Regresyon (canlı sektör testi) 1: uzun vadeli kredinin kısa vadeye inen kısmı 400 (B) / 303 (A) — şerit, metin, mustCodes', () => {
  const q = 'Uzun vadeli kredinin vadesi 1 yılın altına inen kısmı nasıl virman edilir?';
  assert.deepStrictEqual(ids(q), ['diger_hesap_vergiler'], 'kapanış bloğu "virman" ile sızmaz');
  const blocks = M.selectAccountingContext(q);
  assert.strictEqual(blocks[0].spec, 'diger_hesap_vergiler:parts:kredi');
  const r = M.formatReference(blocks);
  has(r, ['400 Banka Kredileri (B) / 303 Uzun Vadeli Kredilerin Anapara Taksitleri ve Faizleri (A)', '780 Finansman Giderleri (B) / 381']);
  assert.ok(!/\b400\b[^.]{0,30}(?:→|\/)\s*300\b/.test(r), '400→300 kalmadı');
  assert.ok(blocks[0].strip.includes('400 (B) / 303 (A)') && !blocks[0].strip.includes('/ 300 (A)'));
  assert.deepStrictEqual(M.checkSpokenCodes('', ['diger_hesap_vergiler:parts:kredi']).required, ['400', '303', '780', '381|102']);
  const kap = M.BLOCKS.find((b) => b.id === 'kapanis_aylik_3aylik_yillik');
  assert.ok(kap.steps.join(' ').includes('400→303') && !kap.steps.join(' ').includes('400→300'), 'kapanış yıl sonu adımı da 303');
  assert.ok(K.score({ id: 'x', q, must: {} }, 'Kısa vadeye inen kısım 400 (B) / 300 (A) ile virmanlanır.', { specs: ['diger_hesap_vergiler:parts:kredi'] }).forbidden.length > 0, 'kalite kilidi 300\'ü yakalar');
});

test('Regresyon 2: inşaat/hakediş sorusunda "stopaj" bordroyu, "kapanış" tam kapanış bloğunu sızdırmaz', () => {
  for (const q of ['Yıllara sari inşaat işinde hakedişlerden yapılan stopaj ve geçici kabul sonrası kapanış nasıl yapılır?',
    'Hakediş faturasında stopaj kesintisi ve kesin kabul kapanışı nasıl kaydedilir?', 'Kira stopajı nasıl beyan edilir?']) {
    const got = ids(q);
    assert.ok(!got.includes('bordro_muhsgk'), `bordro sızdı: ${q}`);
    assert.ok(!got.includes('kapanis_aylik_3aylik_yillik'), `kapanış sızdı: ${q}`);
  }
  // Bordro bağlamı varken bordro bloğu yine açılır; açık "ay/yıl sonu kapanış" ifadesinde kapanış yine gelir
  for (const q of ['Bordroda stopaj nasıl hesaplanır?', 'Muhtasar beyannamede stopaj ne zaman ödenir?', 'SGK primleri ne zaman ödenir?', 'Ücret tahakkukunda stopaj ve SGK kaydı nasıl yapılır?']) {
    assert.ok(ids(q).includes('bordro_muhsgk'), q);
  }
  for (const q of ['Ay sonu kapanışta neler yaparsın?', 'Yıl sonu kapanış işlemlerini anlatır mısın?', 'İnşaat şirketinde ay sonu kapanışı nasıl yapılır?']) {
    assert.ok(ids(q).includes('kapanis_aylik_3aylik_yillik'), q);
  }
});

test('Regresyon 3: 7/A üretim sorusunda "dönem sonu" tam kapanışı sızdırmaz; 711/721/731→151→152→620, 770→771→632 karışmaz', () => {
  const q = '7/A maliyet hesaplarının dönem sonu yansıtma akışı nasıl, normal fire ve zayi mal nasıl kaydedilir?';
  const blocks = M.selectAccountingContext(q);
  assert.deepStrictEqual(blocks.map((b) => b.spec || b.id), ['kapanis_aylik_3aylik_yillik:note:uretim_7a', 'stok_tms2'], 'yalnız 7/A notu + zayi');
  const r = M.formatReference(blocks);
  has(r, ['151 Yarı Mamuller–Üretim (B) / 711, 721, 731 Yansıtma Hesapları (A)', '152 Mamuller (B) / 151 (A)', '620 Satılan Mamuller Maliyeti (B) / 152 (A)',
    'Normal üretim firesi mamul maliyetine dahil edilir', '689 (B) / 153 + 391 İlave Edilecek KDV (A)']);
  lacks(r, ['690→691→692→590', '120→340', '691 (B) / 370 (A)', '193 (B) / 360 (A)']);
  assert.ok(r.includes('770→771→632 yalnızca genel yönetim giderlerinin yansıtmasıdır'), '770→771→632 üretimden açıkça ayrılır');
  assert.deepStrictEqual(M.checkSpokenCodes('', ['kapanis_aylik_3aylik_yillik:note:uretim_7a']).required, ['710|720|730', '711|721|731', '151', '152', '620']);
  assert.deepStrictEqual(M.findForbidden(r, blocks.map((b) => b.spec)), [], 'referans kendi yasağını tetiklemez');
  // Açık kapanış sorusunda tam blok + 7/A notu birlikte gelir
  const full = M.formatReference(M.selectAccountingContext('Ay sonu kapanışında üretim maliyetleri nasıl yansıtılır?'));
  assert.ok(full.includes('690→691→692→590') && full.includes('7/A Üretim Maliyeti Yansıtma'));
});

test('Regresyon 4: yıllara sari inşaat bloğu — GVK 42-44, 170-177 / 350-357, %5 (raylı/gemi/nükleer %1) stopaj 295 → 193 → 371, bitişte 170→622 ve 350→600', () => {
  for (const q of ['Yıllara sari inşaat işinde hakedişlerden yapılan stopaj ve geçici kabul sonrası kapanış nasıl yapılır?',
    'Hakediş faturasında stopaj kesintisi ve kesin kabul kapanışı nasıl kaydedilir?', 'Yıllara yaygın inşaatta maliyetler hangi hesapta izlenir?']) {
    assert.deepStrictEqual(ids(q), ['yillara_sari_insaat'], q);
  }
  const r = ref('Yıllara sari inşaat işinde hakedişlerden yapılan stopaj ve geçici kabul sonrası kapanış nasıl yapılır?');
  has(r, ['GVK md. 42–44', 'işin bittiği (geçici kabul) yılda vergilendirilir', '170-177 (B)', '120 (B) / 350-357 + 391 (A)', '178/358 enflasyon düzeltme', '%5 stopaj',
    'raylı sistem, gemi ve 1.6.2026\'dan itibaren nükleer santral işlerinde %1', '295 (B) / 120 (A)', '622 (B) / 170 (A)', '350 (B) / 600 (A)', '193 (B) / 295 (A)', '371 (B) / 193 (A)']);
  lacks(r, ['170-178', '350-358', 'bordro', 'MUHSGK', '690→691']);
  assert.deepStrictEqual(M.checkSpokenCodes('', ['yillara_sari_insaat']).required, ['170', '350', '295', '193', '371', '622', '600']);
  const b = M.BLOCKS.find((x) => x.id === 'yillara_sari_insaat');
  assert.ok(M.formatReference([{ ...b, codesLabel: 'X', parts: [] }]).length <= 1000, '≤ 1000 karakter');
  assert.ok(ids('İnşaat şirketinde ay sonu kapanışı nasıl yapılır?').includes('kapanis_aylik_3aylik_yillik'), 'açık kapanış sorusu kapanışa gider');
});

test('Regresyon 5: kira/serbest meslek stopajı (diger_hesap_vergiler alt maddesi) — GVK 94 brüt %20, 770/740 (B) / 360 + 320/102 (A), 26\'sı MUHSGK; bordro sızmaz', () => {
  for (const q of ['Kira stopajı nasıl beyan edilir?', 'Avukata ödenen serbest meslek ücretinde stopaj nasıl kaydedilir?', 'Kira stopajı muhtasar beyannamede ne zaman beyan edilir?', 'İşyeri kira ödemesinde stopaj kaydı nasıl yapılır?']) {
    const bl = M.selectAccountingContext(q);
    assert.deepStrictEqual(bl.map((x) => x.spec), ['diger_hesap_vergiler:parts:kira_sm_stopaj'], q);
  }
  const r = ref('Kira stopajı nasıl beyan edilir?');
  has(r, ['GVK 94/5-a', '94/2-b, noter hariç', 'brüt bedel üzerinden %20 stopaj', '770/740/760 (B) / 360 Ödenecek Vergi ve Fonlar (A) + net tutar 320 ya da 102 (A)', 'net / 0,80', "izleyen ayın 26'sında MUHSGK"]);
  lacks(r, ['Turizm Payı', 'GEKAP', 'Sürekli Damga']);
  assert.deepStrictEqual(M.checkSpokenCodes('', ['diger_hesap_vergiler:parts:kira_sm_stopaj']).required, ['770|740|760', '360', '320|102']);
  // Bordro bağlamı varsa bordro yine açılır; genel "muhtasar stopaj" bordroda kalır; vergi alt maddeleri varsayılanına kira/SM karışmaz
  assert.ok(ids('Personel maaşları ve kira stopajı aynı muhtasarda mı?').includes('bordro_muhsgk'));
  assert.ok(ids('Muhtasar beyannamede stopaj ne zaman ödenir?').includes('bordro_muhsgk'));
  assert.ok(!ref('Emlak vergisi ne zaman ödenir?').includes('brüt bedel üzerinden %20'));
});

test('Regresyon 6: Konaklama Vergisi 360 kilidi (600 hasılat yasağı, KDV matrahı dışı)', () => {
  const bl = M.selectAccountingContext('Bir otel işletmesinde güncel konaklama vergisi nasıl muhasebeleştirilir?');
  assert.deepStrictEqual(bl.map((x) => x.spec), ['diger_hesap_vergiler:parts:konaklama']);
  const r = M.formatReference(bl);
  has(r, ['12059 sayılı CK', "31.12.2027'ye kadar %1", 'KDV matrahına dahil edilmez', 'hasılat sayılmaz', '360 Ödenecek Vergi ve Fonlar (A)', "izleyen ayın 26'sında"]);
  assert.ok(M.quickJournalStrip('Konaklama vergisi oranı nedir?').includes('360'));
  assert.deepStrictEqual(M.checkSpokenCodes('', ['diger_hesap_vergiler:parts:konaklama']).required, ['360']);
  assert.deepStrictEqual(M.findForbidden(r, ['diger_hesap_vergiler:parts:konaklama']), []);
  assert.ok(M.findForbidden("Konaklama vergisi 31.12.2027'ye kadar %1 olup 600 Yurt İçi Satışlar hesabında takip edilir.", ['diger_hesap_vergiler:parts:konaklama']).length > 0);
  assert.deepStrictEqual(M.findForbidden('Konaklama vergisi 360 hesapta izlenir. Oda hasılatı 600 hesapta takip edilir.', ['diger_hesap_vergiler:parts:konaklama']), []);
  const sc = K.score({ id: 'x', q: 'Konaklama vergisi nasıl kaydedilir?', must: {} }, "Konaklama vergisini yüzde 1 hesaplayıp 600 hesap altında takip ederim.", { specs: ['diger_hesap_vergiler:parts:konaklama'] });
  assert.strictEqual(sc.score, 0);
  assert.strictEqual(sc.pass, false);
});

test('Regresyon 7 (mali müşavir denetimi): stokta kredi faizi seçimlik, kur farkı stoka girişe kadar maliyete; blok ≤ 1000', () => {
  const r = ref('Stok sayım farkları nasıl kaydedilir?');
  has(r, ["VUK'ta stoka girişe kadarki kur farkı maliyete eklenir, kredi faizi seçimliktir (maliyet ya da gider)"]);
  lacks(r, ['kur farkı ve kredi faizi maliyete eklenir']);
  const b = M.BLOCKS.find((x) => x.id === 'stok_tms2');
  assert.ok(M.formatReference([{ ...b, codesLabel: 'X', parts: [] }]).length <= 1000);
  assert.deepStrictEqual(M.checkSpokenCodes('', ['stok_tms2']).required, ['153', '158', '621', '654', '197|397', '391']);
});

test('Regresyon 8 (mali müşavir denetimi): İngilizce/Türkçe sık sorular doğru bloğa; kurumlar sorusuna şahıs bloğu sızmaz', () => {
  const cases = [
    ['What is the VAT filing deadline in Turkey?', ['kdv1']],
    ['KDV ne zaman ödenir?', ['kdv1']],
    ['KDV ne zaman beyan edilir?', ['kdv1']],
    ['KDV-2 ne zaman ödenir?', ['kdv2_tevkifat']],
    ['How do you account for inventory write-down?', ['stok_tms2']],
    ['How do you calculate corporate income tax?', ['kurumlar_vergisi']],
    ['What is personal income tax in Turkey?', ['gelir_vergisi']],
    ['Yıllık gelir vergisi ne zaman ödenir?', ['gelir_vergisi']]
  ];
  for (const [q, want] of cases) assert.deepStrictEqual(ids(q), want, q);
  assert.deepStrictEqual(M.selectAccountingContext('How do you handle fixed asset depreciation?').map((x) => x.spec), ['diger_hesap_vergiler:parts:amortisman']);
  assert.deepStrictEqual(ids('Şahıs şirketi mi limited mi daha avantajlı?'), ['gelir_vergisi', 'kurumlar_vergisi'], 'karşılaştırma iki bloğu da alır');
});

test('forbid: her kural kendi yanlış cümlesini yakalar, doğru cümlede alarm vermez (59 kural, 58 vaka)', () => {
  let rules = 0;
  M.BLOCKS.forEach((b) => { rules += (b.forbid || []).length; (b.parts || []).forEach((p) => { rules += (p.forbid || []).length; }); (b.notes || []).forEach((n) => { rules += (n.forbid || []).length; }); });
  assert.strictEqual(rules, 59);
  for (const [spec, wrong, right] of FORBID_CASES) {
    assert.ok(M.findForbidden(wrong, [spec]).length > 0, `${spec} yakalamadı: ${wrong}`);
    assert.deepStrictEqual(M.findForbidden(right, [spec]), [], `${spec} yanlış alarm: ${right}`);
  }
});
test('forbid: hiçbir bloğun kendi referansı kendi yasağını tetiklemez; büyük "İ" ile başlayan cümle de yakalanır', () => {
  M.BLOCKS.forEach((b) => assert.deepStrictEqual(M.findForbidden(M.formatReference([{ ...b }]), [b.id]), [], b.id));
  assert.strictEqual(M.findForbidden("İhraç kayıtlı satışta KDV'siz fatura kesilir.", ['dis_ticaret']).length, 1);
  assert.strictEqual(M.findForbidden("İkincil kopya oluşturulur ve saklanır.", ['edefter_etds']).length, 1);
  assert.deepStrictEqual(M.findForbidden('LIFO kullanılabilir', ['kdv1']), []); // başka bloğun kuralı karışmaz
});
test('kalite.js kilidi: forbid → puan 0 ve pass:false; zorunlu kod gruplarının ≥%80\'i şart; alternatif kabul', () => {
  const g = K.GOLD.find((x) => x.id === 'kdv1');
  const good = "Ay sonunda e-Fatura listeleriyle mizandaki 191 İndirilecek KDV ve 391 Hesaplanan KDV bakiyelerinin mutabakatını yaparım. Tahakkuk kaydında 391 borç ve 191 alacak çalıştırarak 191 büyükse farkı 190 Devreden KDV hesabına, 391 büyükse 360 Ödenecek Vergi hesabına alırım. KDV-1 beyannamesini izleyen ayın 28'inde onaylayıp ödemesini aynı gün tamamlarım. Kanunen kabul edilmeyen giderlere ait KDV ile ödenmemiş sorumlu sıfatıyla KDV tutarlarını 191 hesapta kesinlikle indirim konusu yapmam.";
  const ok = K.score(g, good, { checkLength: true });
  assert.ok(ok.pass && ok.score === 100 && ok.codesMissing.length === 0 && ok.forbidden.length === 0);
  const bad = K.score(g, good + " Ancak KKEG'ye ait KDV 191'de indirim konusu yapılır.");
  assert.strictEqual(bad.pass, false);
  assert.strictEqual(bad.score, 0);
  assert.ok(bad.forbidden[0].includes('KDVK md. 30/d'));
  const fewCodes = K.score(g, good.replace(/190/g, 'x').replace(/360/g, 'y'));
  assert.deepStrictEqual(fewCodes.codesMissingLabels, ['190', '360']);
  assert.strictEqual(fewCodes.pass, false); // 2/4 kod
  const kdv2 = K.GOLD.find((x) => x.id === 'kdv2');
  assert.deepStrictEqual(K.score(kdv2, "KDV-2'de 740 ve 191 borç, 360 ve 320 alacak; 25'i ödenir.").codesMissing, []);
  assert.deepStrictEqual(K.score(g, good, { specs: [] }).codeGroups, []); // kilit kapatılabilir
});
test('Kural 5 (referans kilidi) TR/EN sistem promptunda', () => {
  has(M.PROMPT_RULES.tr.join(' '), ['REFERANS KİLİDİ', 'kanun adı, oran, beyan günü ve Borç/Alacak kodlarının dışına çıkma', 'zorunlu kod listesindeki her kodu metinde doğal biçimde kullan']);
  has(M.PROMPT_RULES.en.join(' '), ['REFERENCE LOCK', 'mandatory code list']);
});
test('Kural 6 (STT sessiz düzeltme + güncel tutar/oran uydurmama) TR/EN sistem promptunda', () => {
  has(M.PROMPT_RULES.tr.join(' '), ['6) SES DÜZELTME VE TAHMİN YASAĞI', 'sessizce düzelt', 'TFRS 15', 'ezberden uydurma', 'teyit edilmelidir']);
  has(M.PROMPT_RULES.en.join(' '), ['6) STT CLEANUP & NO GUESSING', 'silently fix speech-recognition errors', 'Never invent current thresholds', 'current figure should be verified']);
});
test('Konaklama %1 (12059 s. CK, 31.12.2027), KDV-2 25\'i, MUHSGK 26\'sı / SGK izleyen ay sonu, binek 2026 tutarları', () => {
  has(ref('Konaklama vergisi oranı nedir?'), ['12059 sayılı CK', "31.12.2027'ye kadar %1", "izleyen ayın 26'sında"]);
  has(ref('KDV-2 nedir?'), ["İzleyen ayın 25'i KDV-2"]);
  has(ref('Bordro nasıl yapılır?'), ["Ayın 26'sı MUHSGK", 'izleyen ayın son günü ödenir']);
  has(ref('Binek araç gider kısıtlaması nedir?'), ['GVK md. 40/5', '68/5', '46.000 TL', '1.200.000 TL', 'GVK md. 40/7', '1.380.000 TL', '2.600.000 TL', '68/4', 'tam iktisap bedeliyle 254', 'KDVK md. 30/b', 'KDVK md. 30/d', 'MTVK md. 14']);
});

test('Mali Müşavir denetimi (P0/P1/P2): Kâr dağıtımı %15, Ortaklar adat 131, Kıdem önceliği, Kurumlar 3+4 dönem, GEKAP 3 aylık, hasCode sayı/madde koruması ve false positive yok', () => {
  // P0-1: Kâr dağıtımı & Ortaklar Cari/Adat (%20 kira stopajına düşmez)
  const kd = M.selectAccountingContext('Kâr dağıtımı stopajı oranı nedir ve nasıl muhasebeleştirilir?');
  assert.deepStrictEqual(kd.map((x) => x.spec), ['diger_hesap_vergiler:parts:kar_dagitimi']);
  has(M.formatReference(kd), ['9286 s. CK', '%15 stopaj', '570', '540', '331', '360', '%0 stopaj']);
  assert.ok(M.findForbidden('Gerçek kişi ortaklara kâr dağıtımında %10 stopaj kesilir.', ['diger_hesap_vergiler:parts:kar_dagitimi']).length > 0);
  assert.deepStrictEqual(M.findForbidden('9286 sayılı CK ile kâr dağıtımı stopajı %10 yerine %15 uygulanır.', ['diger_hesap_vergiler:parts:kar_dagitimi']), []);

  const adat = M.selectAccountingContext('Ortaklardan alacaklar adat faizi nasıl hesaplanır?');
  assert.deepStrictEqual(adat.map((x) => x.spec), ['diger_hesap_vergiler:parts:ortaklar_adat']);
  has(M.formatReference(adat), ['131', '642', '391', '%20 KDV']);
  assert.ok(M.findForbidden('Ortaklara adat faizinde KDV hesaplanmaz.', ['diger_hesap_vergiler:parts:ortaklar_adat']).length > 0);

  // P0-2: Kıdem vergi sorularında kidem_izin gelir_vergisi/damga tarafından ezilmez
  assert.deepStrictEqual(ids('Kıdem tazminatında damga vergisi ve gelir vergisi kesilir mi?'), ['kidem_izin']);
  assert.deepStrictEqual(ids('Kıdem tazminatında gelir vergisi kesilir mi?'), ['kidem_izin']);

  // P0-3: Kurumlar vergisi 31 Aralık ilk 3 dönem + 17 Şubat 4. dönem ayrımı
  has(ref('Kurumlar vergisi nasıl hesaplanır?'), ['31 Aralık\'ta', 'ilk 3 dönem geçici verginin', '17 Şubat\'ta ödenen 4. dönem dahil']);

  // P0-5: hasCode / checkSpokenCodes noktalı TL tutarı ve kanun maddesini TDHP kodu sanmaz
  assert.strictEqual(M.codeGroupSatisfied('1.380.000 TL amortisman tavanı', '380'), false);
  assert.strictEqual(M.codeGroupSatisfied('2.600.000 TL iktisap bedeli', '600'), false);
  assert.strictEqual(M.codeGroupSatisfied('1.200.000 TL ÖTV+KDV', '200'), false);
  assert.strictEqual(M.codeGroupSatisfied('VUK md. 320 kıst amortisman', '320'), false);
  assert.strictEqual(M.codeGroupSatisfied('VUK md. 323 şüpheli alacak', '323'), false);
  assert.strictEqual(M.codeGroupSatisfied('380 hesabından 600 hesabına ve 320 Satıcılar', '380'), true);
  assert.strictEqual(M.codeGroupSatisfied('2.600.000 TL tutarındaki satış 600 hesabında', '600'), true);

  // P1-1 & GEKAP: Damga ayrı beyanname; GEKAP 3 aylık (2020'de 6 aylıktı) + 6 aylık forbid
  has(ref('Sürekli damga vergisi beyannamesi ne zaman verilir?'), ['ayrı Damga Vergisi Beyannamesi']);
  const gekap = M.selectAccountingContext('GEKAP beyannamesi ne zaman verilir?');
  has(M.formatReference(gekap), ['3 aylık dönemler', '30 Nisan', '31 Temmuz', '31 Ekim', '31 Ocak']);
  assert.ok(M.findForbidden('GEKAP beyannamesi 6 aylık dönemlerde verilir.', ['diger_hesap_vergiler:parts:gekap']).length > 0);
  assert.deepStrictEqual(M.findForbidden("GEKAP 3 aylık verilir; 6 aylık yalnız 2020'deydi.", ['diger_hesap_vergiler:parts:gekap']), []);

  // P1-4: Sık SMMM soru yönlendirmeleri
  assert.deepStrictEqual(ids('120 alacak bakiyesi verirse ne yaparsın?'), ['mutabakat_babs']);
  assert.deepStrictEqual(ids('320 borç bakiyesi verirse nasıl düzeltirsin?'), ['mutabakat_babs']);
  assert.deepStrictEqual(ids('Fatura kesildikten sonra iptal ve itiraz süresi kaç gündür?'), ['efatura_earsiv']);
  assert.deepStrictEqual(ids('Bilanço esasına tabi şirket kağıt fatura kesebilir mi?'), ['efatura_earsiv']);
  assert.ok(ids('Binek araç satışında 254 ve 257 nasıl kapatılır?').includes('sabit_kiymet_yenileme'));

  // P2-1: Doğru SMMM cümlelerinde forbid yanlış alarm (false positive) üretmez
  const cleanValid = [
    ['binek_gider_kisiti', "Binek araç yakıt ve bakım giderlerinin %70'i indirilir, %30'u 770 KKEG alt hesabında izlenir; 689 kullanılmaz."],
    ['diger_hesap_vergiler:parts:konaklama', 'Konaklama vergisi kanunen %2 olmakla birlikte 12059 sayılı CK ile 31.12.2027 tarihine kadar %1 olarak uygulanır ve 360 hesapta izlenir.'],
    ['yillara_sari_insaat', 'Yıllara sari inşaat işlerinde hakediş stopajı eskiden %3 iken güncel olarak %5 uygulanır.'],
    ['mutabakat_babs', 'Eskiden 5.000 TL sınırı ile verilen BA-BS formları 565 Sıra No.lu VUK Tebliği ile kaldırıldı; mutabakat 120/320 ile sürer.'],
    ['diger_hesap_vergiler:parts:kredi', 'Uzun vadeli kredinin kısa vadeye inen kısmı 400/300 değil 400 (B) / 303 (A) ile virmanlanır.']
  ];
  for (const [sp, ans] of cleanValid) assert.deepStrictEqual(M.findForbidden(ans, [sp]), [], `${sp}: ${ans}`);
});

test('Regresyon 9 (güncellik 01.01.2027): 2027 değişiklikleri — e-Arşiv 5.000 TL ve 2028, DHV, KVK 32/8, binek süreli kural', () => {
  // e-Arşiv (603 sıra no.lu VUK GT): basit usul/işletme hesabında 2027 boyunca vergiler dahil 5.000 TL'yi aşan fatura e-Arşiv; 1.1.2028'den tümü
  const ea = ref('Basit usul mükellefi 2027de kağıt fatura kesebilir mi? e-Arşiv');
  has(ea, ["basit usul/işletme hesabında 2027'de vergiler dahil 5.000 TL'yi aşan fatura e-Arşiv", "1.1.2028'den tümü", '603 sıra no.lu VUK GT']);
  lacks(ea, ['2026 sonuna dek', '3.000 TL', "31.12.2026'da"]);
  const eb = M.BLOCKS.find((b) => b.id === 'efatura_earsiv');
  assert.ok(M.formatReference([{ ...eb, codesLabel: 'X', parts: [] }]).length <= 1000);
  assert.deepStrictEqual(['2026-12-31', '2027-01-01', '2027-12-31', '2028-01-01'].map((t) => M.hadDegeri('vuk.earsiv', t)), [3000, 5000, 5000, 0], 'metin ve tablo aynı');
  // DHV: 2026 %5, 2027 %2,5
  has(ref('Dijital hizmet vergisi oranı nedir?'), ['%5;', '1.1.2027\'den %2,5']);
  // KVK 32/7-8 notu: yalnız sorulunca; sade KV sorusunda dolgu yok
  const n = sel('KVK 32/8 indirimi nedir?');
  assert.deepStrictEqual(n.map((b) => b.spec), ['kurumlar_vergisi:note:indirimli']);
  has(M.formatReference(n), ['5 puan indirimli (%20)', "2026'da 1 puan", '2027 ve sonrası kazançlarda %12,5', 'birleşmez', '7599']);
  has(ref('İhracat kazancında indirimli kurumlar vergisi oranı nedir?'), ['32/7', '%12,5']);
  lacks(ref('Kurumlar vergisi nasıl hesaplanır?'), ['%12,5', '7599']);
  assert.deepStrictEqual(ids('İhracat bedelini döviz olarak bozdurmak zorunlu mu?'), ['dis_ticaret']);
  const sp = ['kurumlar_vergisi:note:indirimli'];
  assert.ok(M.findForbidden("2026 yılında üretim kazancına %12,5 oran uygulanır.", sp).length > 0);
  assert.ok(M.findForbidden('İhracat indirimi 5 puan ile üretim indirimi 12,5 puan aynı kazançta birlikte uygulanır.', sp).length > 0);
  assert.deepStrictEqual(M.findForbidden("Üretim kazancına 2026'da 1 puan indirim, 2027'den itibaren %12,5 oran uygulanır; ihracat indiriminin aynı kazançta birleşmez.", sp), []);
  // Enflasyon yasağı KV oranı cümlesinde yanlış alarm vermez, enflasyon cümlesinde verir
  assert.deepStrictEqual(M.findForbidden("2026'da genel kurumlar vergisi oranı %25 uygulanır.", ['kurumlar_vergisi']), []);
  assert.ok(M.findForbidden('2026 yılında enflasyon düzeltmesi tüm mükelleflerde uygulanır.', ['kurumlar_vergisi']).length > 0);
  // Ertelenmiş vergi: 2027 üretim kazancı oranı hatırlatması, blok ≤ 1000
  has(ref('Ertelenmiş vergi nasıl hesaplanır?'), ['genel oran %25', "2027'den %12,5"]);
  // Binek: metin 2027 tutarlarını (337 seri no.lu GVK Tebliği) taşır, 2026 tutarları karşılaştırma olarak kalır; 2027 boyunca "süresi doldu" demez
  const binek = (t) => M.formatReference(M.selectAccountingContext('Binek araç kira gideri sınırı?', { now: at(t) }));
  has(binek('2027-01-02'), ['2027 aylık kira tavanı 58.000 TL (2026: 46.000 TL', 'ÖTV+KDV gider tavanı 1.500.000 TL (2026: 1.200.000 TL)', 'vergisiz 1.700.000, ÖTV+KDV dahil 3.300.000 TL (2026: 1.380.000 TL ve 2.600.000 TL']);
  assert.ok(!/doldu/.test(binek('2026-12-31')) && !/doldu/.test(binek('2027-01-02')) && !/doldu/.test(binek('2027-12-31')));
  // 2027 tutarları 31.12.2027'den sonra "süresi doldu" + Google doğrulaması alır; tutar düzeltilince (2028 tutarı işlenince) uyarı kalkar
  has(binek('2028-01-02'), ['Binek araç 2027', '31.12.2027 tarihinde doldu', 'Google ile doğrula']);
  M.setCorrections([{ block: 'binek_gider_kisiti', eski: '58.000', yeni: '99.000' }]);
  assert.ok(!M.checkFreshness(at('2028-01-02')).expired.some((r) => r.block === 'binek_gider_kisiti'));
  M.setCorrections([]);
});

test('Regresyon 10 (dış ticaret ayrıntısı): ithalat/ihracat soruları doğru parçaya, yön karışmaz, içerik doğru', () => {
  const sp = (q) => M.selectAccountingContext(q).map((b) => b.spec);
  assert.deepStrictEqual(sp('İthalat muhasebesi nasıl yapılır?'), ['ithalat_detay', 'dis_ticaret:parts:ithalat']);
  assert.deepStrictEqual(sp('İhracat muhasebesi nasıl yapılır?'), ['ihracat_detay', 'dis_ticaret:parts:ihracat']);
  assert.deepStrictEqual(sp('KKDF hangi ithalatlarda alınır?')[0], 'ithalat_detay:parts:matrah_kkdf');
  assert.deepStrictEqual(sp('Akreditifli ithalat nasıl muhasebeleştirilir?')[0], 'ithalat_detay:parts:odeme_sekli');
  assert.deepStrictEqual(sp('İhracatta akreditif nasıl işler?')[0], 'ihracat_detay:parts:odeme');
  assert.ok(!sp('İhracatta akreditif nasıl işler?').some((x) => x.startsWith('ithalat_detay')), 'ihracat sorusunda ithalat ayrıntısı yok');
  assert.ok(!sp('Akreditifli ithalat nasıl muhasebeleştirilir?').some((x) => x.startsWith('ihracat_detay')), 'ithalat sorusunda ihracat ayrıntısı yok');
  assert.deepStrictEqual(sp('Yurt dışından alınan yazılım lisansında KDV nasıl beyan edilir?'), ['ithalat_detay:parts:hizmet_ithalati']);
  assert.deepStrictEqual(sp('DİİB kapsamında ihracat taahhüdü nasıl kapatılır?')[0], 'ithalat_detay:parts:dir');
  assert.deepStrictEqual(sp('Incoterms nedir?'), ['ihracat_detay:parts:teslim']);
  assert.deepStrictEqual(sp('Mikro ihracat ETGB nedir?'), ['ihracat_detay:parts:belge']);
  assert.deepStrictEqual(sp('Transit ticaret nasıl muhasebeleştirilir?'), ['ihracat_detay:parts:hizmet_transit']);
  assert.deepStrictEqual(sp('İhracatta KDV iadesi nasıl alınır, döviz bozdurma zorunluluğu var mı?'), ['dis_ticaret:parts:ihracat,kdv_iade']);
  assert.deepStrictEqual(sp('İhraç kayıtlı satış nasıl yapılır?'), ['dis_ticaret:parts:ihrac_kayitli']);
  assert.deepStrictEqual(sp('Dövizli hesaplarda kur değerlemesini nasıl yaparsın?'), ['kapanis_aylik_3aylik_yillik:note:kur']);
  // İçerik
  has(ref('İthalatta KDV matrahı nasıl hesaplanır?'), ['KDVK md. 21', 'CIF', 'KKDF dahil', 'sonraki kur farkları matraha girmez']);
  has(ref('KKDF hangi ithalatlarda alınır?'), ['kabul kredili, vadeli akreditif ve mal mukabili', 'peşin, akreditifli ve vesaik mukabili ithalatta alınmaz']);
  has(ref('İthalat muhasebesi nasıl yapılır?'), ['159', '153', '191 İndirilecek KDV', 'maliyete girmez']);
  has(ref('Hizmet ithalatında KDV nasıl hesaplanır?'), ['KDVK md. 9', '191 (B) / 360 (A)', "25'inde", 'ödendikten sonra', 'KVK md. 30']);
  has(ref('FOB ve CIF teslimde navlun kime aittir?'), ['EXW, FCA ve FOB', 'CFR, CIF, DAP ve DDP', '760', 'TFRS 15', 'fiili ihracat']);
  has(ref('İhracat için alınan avans nasıl kaydedilir?'), ['340 Alınan Sipariş Avansları', 'TFRS Yorum 22', 'avans tarihindeki kurla', 'VUK md. 280']);
  has(ref('İhracatta damga vergisi var mı?'), ['ek md. 2', 'damga vergisinden istisnadır']);
  has(ref('Hizmet ihracatında KDV istisnası şartları nelerdir?'), ['12/2', 'yurt dışında yararlanılırsa', '10/1-ğ']);
  lacks(ref('Akreditifli ithalat nasıl muhasebeleştirilir?'), ['Yorum 22', '601']);
  // Boyut: varsayılan ve tek parça ≤ 1000; şeritler ≤ 125
  for (const id of ['ithalat_detay', 'ihracat_detay']) {
    const b = M.BLOCKS.find((x) => x.id === id);
    const def = b.parts.filter((p) => p.group === b.defaultParts).map((p) => p.text);
    assert.ok(M.formatReference([{ ...b, codesLabel: 'X', parts: def }]).length <= 1000, id);
    b.parts.forEach((p) => assert.ok(p.strip.length <= 125 && p.text.length <= 500, `${id}:${p.id}`));
  }
  // Yanlış kalıplar
  assert.ok(M.findForbidden('İthalatta gümrükte ödenen KDV maliyete eklenir.', ['ithalat_detay']).length > 0);
  assert.deepStrictEqual(M.findForbidden('Gümrükte ödenen KDV maliyete eklenmez, 191 ile indirilir.', ['ithalat_detay']), []);
});

console.log('\nRegresyon 11 (canlı test 18.12.2026): stok sonrası kur farkı, 3\'lü eşleştirme, yazım hatalı kapanış');
test('R11-1: Stoka girişten sonraki ödeme kur farkı → kur_stok parçası + kur notu; 238 S.No. VUK GT, ihtiyari maliyet, kayıtlı kur', () => {
  const q = 'Mal stoka girdikten sonra yabancı tedarikçiye yapılan ödemede oluşan kur farkı maliyete mi yoksa gider/gelire mi yazılır?';
  assert.deepStrictEqual(M.selectAccountingContext(q).map((b) => b.spec), ['ithalat_detay:parts:kur_stok', 'kapanis_aylik_3aylik_yillik:note:kur']);
  const t = ref(q);
  has(t, ['238 Sıra No.lu VUK Genel Tebliği', 'VUK md. 262', 'maliyete eklenmek zorundadır', '646 Kambiyo Kârları / 656 Kambiyo Zararları',
    'stokta kalan emtiaya isabet eden kısmı', 'ihtiyari', 'TMS 2/TMS 21', 'borcun kayıtlı kuru', 'son değerleme kuru', 'ödeme günü kuru']);
  lacks(t, ['fatura tarihi', 'VUK 238 uyarınca']);
  // Canlı testte modelin söylediği iki yanlış cümle yakalanır; doğru ifadeler alarm vermez
  const sp = ['ithalat_detay:parts:kur_stok'];
  assert.ok(M.findForbidden('VUK 238 uyarınca stok girişinden sonraki kur farkları maliyete eklenmez.', sp).length > 0);
  assert.ok(M.findForbidden('Kur farkı ödeme kuru ile fatura tarihi arasındaki farktır.', sp).length > 0);
  assert.ok(M.findForbidden('Fatura tarihi kuru ile ödeme tarihi kuru arasındaki fark gider yazılır.', sp).length > 0);
  assert.deepStrictEqual(M.findForbidden("Stoka girişten sonraki kur farkı 656'ya yazılır; TMS 2'de maliyete eklenmez, VUK'ta stokta kalana isabet eden kısım ihtiyari eklenebilir.", sp), []);
  // Diğer ifade biçimleri de aynı parçaya gelir; ödeme şekli parçası da 238 kuralını doğru özetler
  for (const q2 of ['Stok girişinden sonra oluşan kur farkı maliyete eklenir mi?', 'İthalat kur farkı maliyete mi gidere mi yazılır?']) {
    assert.ok(M.selectAccountingContext(q2).some((b) => b.spec === 'ithalat_detay:parts:kur_stok'), q2);
  }
  has(ref('Akreditifli ithalat nasıl muhasebeleştirilir?'), ['238 Sıra No.lu VUK Genel Tebliği', 'stokta kalana isabet eden kısım ihtiyari']);
  lacks(ref('Akreditifli ithalat nasıl muhasebeleştirilir?'), ['sonrası 646 Kambiyo Kârları / 656 Kambiyo Zararları\'na yazılır.']);
});
test('R11-2: Sipariş-irsaliye-fatura farkı → 3\'lü eşleştirme bloğu (TEKNİK), ERP adı yok; blokaj, teyit, fiyat farkı/iade, alacak/borç dekontu, gümrük', () => {
  const q = 'Sipariş, irsaliye ve fatura arasında fiyat veya miktar farkı çıkarsa muhasebe kontrolünü nasıl yaparsın?';
  assert.deepStrictEqual(ids(q), ['uclu_eslestirme']);
  assert.strictEqual(M.isTechnicalQuestion(q), true);
  const t = ref(q);
  has(t, ['ödeme blokajı', 'satın alma', 'depo', 'tutanak', 'fiyat farkı faturası', 'iade faturası', '320 (B) / 153 (A)', '153 + 191 (B) / 320 (A)',
    'alacak dekontu', 'borç dekontu', 'gümrük beyannamesi düzeltilir']);
  assert.ok(!/\b(SAP|Logo|Luca|Orka|Netsis|Mikro)\b/.test(t), 'referansta ERP adı yok');
  assert.ok(t.length <= 1000);
  for (const q2 of ['Üçlü eşleştirme nasıl yapılır?', "3'lü eşleştirmede miktar farkı çıkarsa ne yaparsın?", 'How do you handle a three way match exception?']) {
    assert.ok(ids(q2).includes('uclu_eslestirme'), q2);
  }
  assert.deepStrictEqual(ids('e-İrsaliye ne zaman düzenlenir?'), ['efatura_earsiv']);
  assert.ok(M.findForbidden('Fiyat farkı olan faturayı önce öderim, sonra satıcıyla düzeltirim.', ['uclu_eslestirme']).length > 0);
});
test('R11-3: "kapnış"/"kapanşı"/"kpanış" (ay/dönem/yıl sonu bağlamı) → kapanış bloğu + MUHSGK; İK sorularında tetiklenmez', () => {
  for (const q of ['Ay sonu kapnışlarını nasıl yaparsın?', 'Dönem sonu kapanşı nasıl yapılır?', 'Yıl sonu kpanış işlemleri nelerdir?', 'Ay sonu kapanıs nasıl yapılır?', 'Ay sonu kapanışlarını nasıl yaparsın?']) {
    assert.deepStrictEqual(ids(q), ['kapanis_aylik_3aylik_yillik'], q);
    assert.strictEqual(M.isTechnicalQuestion(q), true, q);
  }
  const t = ref('Ay sonu kapnışlarını nasıl yaparsın?');
  has(t, ['MUHSGK 26\'sı', 'KDV-1 28\'i', '120→340', '320→159', '391/191', '646/656', '193 (B) / 360 (A)']);
  lacks(t, ['Muhtasar beyannamesi']);
  for (const q of ['Ay sonu ofis kapanır mı?', 'Ay sonunda maaşlar ne zaman yatar?', 'Ay sonu prim sistemi var mı?', 'Kapasite planlaması ay sonu nasıl yapılır?', 'Kendinizden bahseder misiniz?']) {
    assert.deepStrictEqual(ids(q), [], q);
    assert.strictEqual(M.isTechnicalQuestion(q), false, q);
  }
  // Düzeltme yalnız ay/dönem/yıl sonu bağlamında; "kapanır" fiili düzeltilmez
  assert.ok(M.norm('Ay sonu kapnışı').includes(' kapanis'));
  assert.ok(!M.norm('Kapnış nedir').includes(' kapanis'));
  assert.ok(!M.norm('Ay sonu ofis kapanır mı').includes(' kapanis'));
  assert.ok(M.findForbidden("Ay sonunda Muhtasar beyannamesini 26'sında veririm.", ['kapanis_aylik_3aylik_yillik']).length > 0);
  assert.deepStrictEqual(M.findForbidden("Ay sonunda MUHSGK'yı (Muhtasar ve Prim Hizmet Beyannamesi) 26'sında veririm.", ['kapanis_aylik_3aylik_yillik']), []);
});

console.log('\nÖ1: TDHP hesap kodu ↔ adı kontrolü');
test('Ö1: yanlış kod-ad eşleşmesi yakalanır (153 Satıcılar, 391 İndirilecek, 646 Kambiyo Zararları, 340 Verilen Avans, 300 Bankalar)', () => {
  const C = (t) => M.findCodeNameMismatches(t).map((x) => `${x.code}>${x.others.join('/')}`);
  assert.deepStrictEqual(C('Mal alışında 153 Satıcılar hesabına alacak yazarım.'), ['153>320/420']);
  assert.deepStrictEqual(C("Faturayı 391 İndirilecek KDV'ye alırım."), ['391>191']);
  assert.deepStrictEqual(C('191 Hesaplanan KDV'), ['191>391']);
  assert.deepStrictEqual(C('Lehe farkı 646 Kambiyo Zararları hesabına yazarım.'), ['646>656']);
  assert.deepStrictEqual(C('770 Genel Üretim Giderleri'), ['770>730']);
  assert.deepStrictEqual(C('340 Verilen Sipariş Avansları'), ['340>159']);
  assert.deepStrictEqual(C('300 Bankalar hesabından ödedim'), ['300>102']);
  assert.deepStrictEqual(C('600 Yurt Dışı Satışlar'), ['600>601']);
  const lab = M.findCodeNameMismatches('153 Satıcılar')[0].label;
  assert.ok(lab.includes('153 = Ticari Mallar') && lab.includes('320/420'), lab);
  assert.strictEqual(M.tdhpName('153'), 'Ticari Mallar');
});
test('Ö1: yanlış alarm yok — doğru adlar, kanun/madde/tebliğ numaraları, büyük sayılar, alt hesap, gider alt adı, İngilizce', () => {
  const ok = ['153 Ticari Mallar (B) / 320 Satıcılar (A)', '191 İndirilecek KDV ve 391 Hesaplanan KDV', '632 Genel Yönetim Giderleri', '770 taşıt giderleri',
    '770 demirbaş amortismanı', 'VUK md. 274 uyarınca', '565 Sıra No.lu VUK Genel Tebliği', '213 sayılı VUK', '1.200.000 TL', '320.01 Satıcılar', '100 bin TL bankaya',
    '102 banka kredisi', '136 diğer alacaklar', '120 gün vade', '360 Sorumlu KDV', 'Hesap 120 alıcılar', 'I booked it to 153 Trade Goods', '102 Bankalar',
    '257 Birikmiş Amortismanlar', '159 Verilen Sipariş Avansları', '220 Alıcılar', '770/740/153 + 191 (B)', '689 KKEG', '120→340', '193 (B) / 360 (A)'];
  for (const t of ok) assert.deepStrictEqual(M.findCodeNameMismatches(t), [], t);
  // Hiçbir bloğun (parçalar dahil) kendi referansı ve hiçbir altın sorunun referansı alarm üretmez
  M.BLOCKS.forEach((b) => assert.deepStrictEqual(M.findCodeNameMismatches(M.blockFullText(b.id)), [], b.id));
  K.GOLD.forEach((g) => assert.deepStrictEqual(M.findCodeNameMismatches(ref(g.q)), [], g.id));
});
test('Ö1 kalite: kod-ad hatası puanı düşürür ve geçirmez; doğru cevap etkilenmez', () => {
  const g = K.GOLD.find((x) => x.id === 'kdv1');
  const good = "Ay sonunda mizandaki 191 İndirilecek KDV ve 391 Hesaplanan KDV bakiyelerini e-Fatura listeleriyle mutabık kılarım. Tahakkukta 391 borç, 191 alacak çalıştırıp 191 büyükse farkı 190 Devreden KDV, 391 büyükse 360 Ödenecek Vergi hesabına alırım. KDV-1 beyannamesini izleyen ayın 28'inde verip ödemesini aynı gün yaparım. KKEG'ye ait KDV ile ödenmemiş KDV-2 tutarlarını indirim konusu yapmam.";
  const r1 = K.score(g, good);
  assert.deepStrictEqual(r1.codeName, []);
  const r2 = K.score(g, good.replace('191 İndirilecek KDV ve 391 Hesaplanan KDV', '191 Hesaplanan KDV ve 391 Hesaplanan KDV'));
  assert.strictEqual(r2.pass, false);
  assert.strictEqual(r2.codeName.length, 1);
  assert.ok(r2.score <= r1.score - 15, `${r1.score} → ${r2.score}`);
});

console.log('\nÖ9: Finansal tablo analizi ve iç kontrol blokları');
test('Ö9: oran/nakit döngüsü/NAT/bütçe-sapma → finansal_analiz; görevler ayrılığı/COSO → ic_kontrol; İK ve mutabakat karışmaz', () => {
  for (const q of ['Cari oran nedir, nasıl yorumlanır?', 'Nakit dönüşüm süresi nasıl hesaplanır?', 'Nakit akış tablosu nasıl hazırlanır?', 'Bütçe sapma analizi nasıl yapılır?',
    'Stok devir hızı nasıl hesaplanır?', 'How do you read a cash flow statement?', 'What is a good current ratio?']) assert.deepStrictEqual(ids(q), ['finansal_analiz'], q);
  for (const q of ['Görevler ayrılığı nedir?', 'İç kontrol sistemini nasıl kurarsın?', 'COSO bileşenleri nelerdir?', 'How do you ensure segregation of duties?', 'Onay matrisi nasıl olmalı?']) {
    assert.deepStrictEqual(ids(q), ['ic_kontrol'], q);
  }
  assert.deepStrictEqual(ids('Cari hesap mutabakatı nasıl yapılır?'), ['mutabakat_babs']);
  assert.deepStrictEqual(ids('Kendinizden bahseder misiniz?'), []);
  assert.deepStrictEqual(ids('Maaş beklentiniz nedir?'), []);
});
test('Ö9: yeni bloklar ≤ 1000 karakter, şerit 20-125, ERP adı yok, mevzuat araması tetiklemez, kendi forbid/kod-ad alarmı yok', () => {
  for (const id of ['finansal_analiz', 'ic_kontrol']) {
    const b = M.BLOCKS.find((x) => x.id === id);
    const t = M.formatReference([{ ...b }]);
    assert.ok(t.length <= 1000, `${id}: ${t.length}`);
    assert.ok(b.strip.length >= 20 && b.strip.length <= 125, id);
    assert.ok(!K.ERP.test(t), id);
    assert.strictEqual(b.noCheck, true, id);
    assert.deepStrictEqual(M.findForbidden(t, [id]), []);
  }
  has(ref('Nakit dönüşüm süresi nedir?'), ['alacak tahsil süresi', 'stok devir süresi', 'borç ödeme süresi', 'TMS 7', 'dolaylı yöntem', 'Asit-test'.toLowerCase()]);
  has(ref('Görevler ayrılığı nedir?'), ['Görevler ayrılığı', 'dört göz', 'COSO', 'mutabakat']);
});

console.log('\nÖ13: Çevrimdışı / LLM hata kartı');
test('Ö13 offlineFallback: başlık + şerit + ilk 2 adım, ≤ 900 karakter; blok yoksa boş; hesap satırı eklenebilir', () => {
  const blocks = sel('KDV-2 nedir, tevkifatlı işlemlerde indirimi ne zaman yaparsın?');
  const t = M.offlineFallback(blocks, false);
  assert.ok(t.startsWith('ÇEVRİMDIŞI REFERANS'), t);
  assert.ok(t.includes(blocks[0].strip) && t.includes('1) ') && t.includes('2) ') && !t.includes('3) '));
  assert.ok(t.length <= 900);
  assert.strictEqual(M.offlineFallback([], false), '');
  assert.ok(M.offlineFallback([], true, '🧮 Base 100 TL').startsWith('OFFLINE REFERENCE'));
  const dt = M.offlineFallback(sel('İthalatta kur farkı stok sonrası nasıl?'), false);
  assert.ok(dt.includes('1) ') && dt.length <= 900, dt);
  // İki blokta da en çok 2 blok × 2 adım
  assert.ok((dt.match(/^\d\) /gm) || []).length <= 4);
});

console.log('\nR13: SKT / değeri düşen stok önceliği, konu önceliği ve kesinleşmemiş had kuralları');
test('R13-1: "Gıda ithalatında SKT yaklaşan/değeri düşen stok VUK ve TFRS" → yalnız stok_deger_dusen; ithalat ve genel VUK-TFRS şeridi bastırılır', () => {
  const q = 'Gıda ithalatında SKT yaklaşan/değeri düşen stok VUK ve TFRS';
  assert.deepStrictEqual(ids(q), ['stok_deger_dusen']);
  const strip = M.quickJournalStrip(sel(q));
  has(strip, ['VUK 278', 'Takdir Kom.', '157', '654(B)/158(A)', 'KKEG', 'TMS 2', 'NGD', 'TMS 12']);
  lacks(strip, ['159', 'Gümrük KDV', 'gerçeğe uygun sunum']);
  const r = ref(q);
  has(r, ['VUK md. 278', 'emsal bedel', 'Takdir Komisyonu', '157 Diğer Stoklar (B) / 153 (A)', '654 Karşılık Giderleri (B) / 158 Stok Değer Düşüklüğü Karşılığı (A)',
    "Takdir Komisyonu kararı olmadan ayrılan karşılık KKEG'dir", 'net gerçekleşebilir değerin (NGD)', 'TMS 12 ertelenmiş vergi', 'KDVK md. 30/c']);
  assert.ok(r.length <= 1000, String(r.length));
  for (const x of ['Son kullanma tarihi geçen ürünleri nasıl imha edersin?', 'Miadı dolan ilaçlar nasıl gider yazılır?', 'Kıymeti düşen mallar nasıl değerlenir?',
    'Bozulan mallar için ne yaparsın?', 'İthalat edilen gıdanın SKT si yaklaşırsa ne yaparsın?', 'How do you handle expired inventory under IFRS?']) assert.deepStrictEqual(ids(x), ['stok_deger_dusen'], x);
});
test('R13-2: genel sorular yerinde kalır (ithalat, VUK-TFRS farkı, genel stok/NGD, write-down, zayi/çalınma); sabit kıymet imhası stok bloğunu açmaz', () => {
  assert.ok(ids('İthalat muhasebesi nasıl yapılır?').includes('ithalat_detay'));
  assert.deepStrictEqual(ids('VUK ile TFRS farkları nelerdir?'), ['ufrs_vuk']);
  assert.deepStrictEqual(ids('Stok değer düşüklüğü karşılığı nasıl ayrılır?'), ['stok_tms2']);
  assert.deepStrictEqual(ids('Net gerçekleşebilir değer nedir?'), ['stok_tms2']);
  assert.deepStrictEqual(ids('How do you account for inventory write-down?'), ['stok_tms2']);
  assert.deepStrictEqual(ids('Depodan çalınan mal nasıl muhasebeleştirilir?'), ['stok_tms2']);
  assert.ok(!ids('Sabit kıymet imha nasıl yapılır?').includes('stok_deger_dusen'));
  assert.ok(!ids('Demirbaş hurdaya çıkarma ve imha').includes('stok_deger_dusen'));
  assert.deepStrictEqual(ids('Kendinizden bahseder misiniz?'), []);
});
test('R13-3: istem kuralları — 7) konu önceliği (şeridi ezberden okuma) ve 8) kesinleşmemiş had (YDO tahmini ≠ resmî had, GVK mük. 123) TR+EN', () => {
  const tr = M.PROMPT_RULES.tr.join(' ');
  has(tr, ['7) KONU ÖNCELİĞİ', 'yalnızca sorunun ana konusuna doğrudan uyuyorsa', 'genel şeridi ezberden okuma', 'SKT/değeri düşen stok',
    '8) KESİNLEŞMEMİŞ HAD', 'Resmî Gazete tebliği', 'YDO oranıyla hesaplanmış tahmini/küsuratlı', 'ASLA kesinleşmiş kanuni had gibi sunma', 'son kesinleşmiş yılın tutarını', 'GVK mükerrer md. 123']);
  const en = M.PROMPT_RULES.en.join(' ');
  has(en, ['7) TOPIC PRIORITY', 'do not recite the general strip', '8) UNCONFIRMED THRESHOLDS', 'NEVER present projected', 'last confirmed year', 'GVK repeated art. 123']);
  assert.strictEqual(M.PROMPT_RULES.tr.length, M.PROMPT_RULES.en.length);
});
test('R13-4: binek şeridi %30 KKEG kısmına düşen KDV\'nin KDVK 30/d ile indirilemeyeceğini (191 yalnız %70) açıkça gösterir', () => {
  const strip = M.quickJournalStrip(sel('Binek araç gider kısıtlaması nedir?'));
  has(strip, ['191 yalnız %70', '%30 KDV indirilmez', 'KDVK 30/d', '%30 KKEG', 'GVK 40/1', '950/951']);
  assert.ok(M.BLOCKS.find((b) => b.id === 'binek_gider_kisiti').strip.length <= 125);
  has(ref('Binek araç gider kısıtlaması nedir?'), ["KDVK md. 30/d: %30 KKEG ve tavan aşımı KDV'si 191'de indirilmez"]);
});

console.log('\nR14: İş ilanı uyumu — şirket kartı/masraf, AP ödeme listesi, NetSuite/ERP geçişi, geçici/kurumlar vergisi');
test('R14-1: şirket kartı / masraf / iş avansı soruları kredi_karti_masraf bloğuna; 309-195-335-191-381 ve KDVK 30/d referansta', () => {
  for (const q of ['Şirket kredi kartı ekstresini nasıl mutabık ederim?', 'Personel masraf formlarını nasıl kontrol edersin?', 'İş avansı nasıl kapatılır?',
    'Expense report nasıl onaylanır?', 'Kredi kartı ekstresi ay sonu nasıl kapatılır?', 'How do you reconcile the corporate card statement?', '195 iş avansları hesabı nasıl çalışır?']) {
    assert.deepStrictEqual(ids(q), ['kredi_karti_masraf'], q);
  }
  const r = ref('Şirket kredi kartı ekstresini nasıl mutabık ederim?');
  has(r, ['191 (B) / 309 Diğer Mali Borçlar (A)', '300/329 alt hesabı', '309 (B) / 102 (A)', '195 (B) / 102 (A)', 'gider + 191 (B) / 195 (A)', '335 Personele Borçlar (A)',
    'VUK md. 227', "KKEG'dir (950/951)", 'KDVK md. 30/d', '381 Gider Tahakkukları (A)']);
  assert.ok(r.length <= 1000, String(r.length));
});
test('R14-2: ödeme listesi / tedarikçi banka / AP / payment run → ap_odeme; 3-way match iki bloğu birlikte getirir; banka/cari mutabakatı yerinde', () => {
  for (const q of ['Tedarikçi ödeme listesi nasıl hazırlanır?', 'Payment run nasıl yapılır?', 'Tedarikçi banka kayıtlarını nasıl tutarsın?', 'AP sürecini anlatır mısın?', 'Accounts payable sürecinde nelere dikkat edersin?']) {
    assert.deepStrictEqual(ids(q), ['ap_odeme'], q);
  }
  assert.deepStrictEqual(ids('3-way match nedir?'), ['uclu_eslestirme', 'ap_odeme']);
  assert.deepStrictEqual(ids('Sipariş irsaliye fatura farkı olursa ne yaparsın?'), ['uclu_eslestirme']);
  assert.deepStrictEqual(ids('Banka mutabakatı nasıl yapılır?'), ['mutabakat_babs']);
  has(ref('Tedarikçi ödeme listesi nasıl hazırlanır?'), ['sipariş-irsaliye-fatura üçlü eşleştirmesinden', 'e-Fatura/e-Arşiv', 'tevkifat (KDV-2, 360)', '320 cari yaşlandırma', 'nakit akışı', 'Çift onay', '320 (B) / 102 (A)', 'günlük olarak ekstreyle mutabık']);
});
test('R14-3: NetSuite / ERP geçişi → netsuite_erp; tamamen Türkçe: hesap planı eşleştirme, ana veri, açılış mizanı, paralel çalışma ve "uydurma, hızlı adapte" aday notu; SAP sorusu sap_fi\'de kalır', () => {
  for (const q of ['NetSuite deneyiminiz var mı?', 'ERP geçişinde neye dikkat edersin?', 'Muhasebe altyapısı kurulumunda nasıl bir yol izlersin?', 'Yeni ERP sistemine veri aktarımı nasıl yapılır?', 'Have you used Oracle NetSuite?']) {
    assert.deepStrictEqual(ids(q), ['netsuite_erp'], q);
  }
  assert.deepStrictEqual(ids('SAP de satın alma süreci nasıl?'), ['sap_fi']);
  const r = ref('NetSuite deneyiminiz var mı?');
  has(r, ['TDHP–grup hesap planı eşleştirme', 'bağlı ortaklık yapısı', 'ana verisi temizlenir', 'Toplu veri aktarımıyla', 'açılış mizanı devredilir', 'paralel çalışılıp', 'mutabık kılınır',
    'tedarikçi faturası ve ödeme akışı', 'personel masraf formu', 'kur değerleme', 'ay sonu kapanış kontrol listesi',
    'doğrudan kullanmadığını dürüstçe söyle', 'özel modül veya ekran adı ASLA sayma', 'profilinde kayıtlı programlardaki süreç bilgisiyle', 'hızla adapte']);
  assert.ok(r.length <= 1000);
  // ERP adı yalnız bu blokta; diğer yeni bloklarda yok
  for (const q of ['Şirket kredi kartı ekstresini nasıl mutabık ederim?', 'Tedarikçi ödeme listesi nasıl hazırlanır?']) assert.ok(!K.ERP.test(ref(q)), q);
  assert.strictEqual(K.score(K.GOLD.find((g) => g.id === 'netsuite_erp'), r).erp, false);
});
test('R14-4: geçici/kurumlar vergisi — mali kâr formülü (KKEG 950/951, istisna, geçmiş yıl zararı, indirim), 691/370 ve 371/193; 370/371/193/691 tetikler', () => {
  has(ref('Kurumlar vergisi karşılığı nasıl ayrılır?'), ['Ticari kâr + KKEG (950/951) - istisnalar - geçmiş yıl zararları (son 5 yıl, KVK md. 9) - indirimler = mali kâr', '691 (B) / 370 (A)', '371 (B) / 193 (A)', 'Nisan ayı sonuna kadar']);
  has(ref('Geçici vergi hesaplaması nasıl yapılır?'), ['KKEG (950/951)', '193 (B) / 360 (A)', "371'e devredilebilir"]);
  assert.deepStrictEqual(ids('Mali kâr ticari kâr farkı nedir?'), ['kurumlar_vergisi']);
  assert.ok(ids('371 ve 193 mahsubu nasıl yapılır?')[0] === 'kurumlar_vergisi');
  assert.ok(ids('691 ve 370 kaydı nedir?').includes('kurumlar_vergisi'));
  assert.ok(M.formatReference(sel('Kurumlar vergisi karşılığı nasıl ayrılır?')).length <= 1000);
});
test('R14-5: yeni bloklar şerit 20-125, kod-ad uyuşmazlığı ve yanlış alarm yok; önceki öncelikler (SKT, binek, İK) bozulmadı', () => {
  for (const id of ['kredi_karti_masraf', 'ap_odeme', 'netsuite_erp']) {
    const b = M.BLOCKS.find((x) => x.id === id);
    assert.ok(b.strip.length >= 20 && b.strip.length <= 125, id);
    assert.deepStrictEqual(M.findCodeNameMismatches(M.blockFullText(id)), [], id);
  }
  assert.deepStrictEqual(ids('Gıda ithalatında SKT yaklaşan/değeri düşen stok VUK ve TFRS'), ['stok_deger_dusen']);
  assert.deepStrictEqual(ids('Binek araç gider kısıtlaması nedir?'), ['binek_gider_kisiti']);
  for (const q of ['Kendinizden bahseder misiniz?', 'Maaş beklentiniz nedir?', 'Neden bu pozisyona başvurdunuz?']) assert.deepStrictEqual(ids(q), [], q);
});

console.log('\nR15: Dil saflığı — blok metinleri ve ⚡ şeritleri tamamen Türkçe, İngilizce tetikleyiciler çalışır');
test('R15-1: hiçbir blok/parça/not metni, başlığı, şeridi veya uyarı etiketi İngilizce terim sızdırmaz; İngilizce tetikleyiciler doğru bloğa düşer', () => {
  const EN = new RegExp('\\b(?:' + ['oneworld', 'subsidiar\\w*', 'vendor', 'bill', 'payment', 'expense', 'report', 'fixed', 'assets?', 'currency', 'revaluation', 'period', 'close', 'closing',
    'check-?list', 'saved', 'search', 'import', 'export', 'coa', 'mapping', 'match(?:ing)?', 'run', 'way', 'write-?(?:down|off)', 'cut-?off', 'accruals?', 'reconciliation', 'aging', 'ageing', 'migration',
    'credit', 'debit', 'note', 'invoice', 'ledger', 'journal', 'balance', 'statement', 'cash', 'flow', 'budget', 'variance', 'forecast', 'revenue', 'lease', 'inventory', 'impairment', 'goodwill',
    'deferred', 'tax', 'payroll', 'accounts?', 'payable', 'receivable', 'royalty', 'incoterms', 'gr[/-]ir', 'l/c', 'cad', 'dso', 'dio', 'dpo', 'ap', 'ar(?!-ge)', 'ecc', 'ifric', 'ifrs', 'ias', 'ebitda',
    '[xv]lookup', 'sumifs?', 'iferror', 'index', 'pivot', 'table', 'append', 'merge', 'global', 'master', 'data', 'parallel', 'go-?live', 'workflow', 'dashboard', 'the', 'and', 'of', 'for', 'with'].join('|') + ')\\b', 'i');
  // Türkçe harfler \b sınırını bozmasın ("AR" ↔ "artış" gibi): önce Türkçe karakterli harfler tek harfe katlanır
  const fold = (t) => String(t).replace(/[çğıöşüâîûÇĞİÖŞÜÂÎÛ]/g, 'q');
  let checked = 0;
  for (const b of M.BLOCKS) {
    for (const it of [b, ...(b.parts || []), ...(b.notes || [])]) {
      const texts = [it.title, it.strip, it.codesLabel, it.codes, it.text, ...(it.steps || []), ...(it.forbid || []).map((f) => f.label)].filter(Boolean);
      for (const t of texts) {
        const m = fold(t).match(EN);
        assert.ok(!m, `${b.id}${it.id !== b.id ? ':' + it.id : ''} → "${m && m[0]}" · ${t.slice(0, 90)}`);
        checked++;
      }
    }
  }
  assert.ok(checked > 250, String(checked));
  assert.ok(EN.test(fold('Vendor Bill → Bill Payment')) && EN.test('GR/IR') && EN.test('CoA'), 'tarama gerçekten yakalıyor');

  // Tetikleyiciler İngilizce kalır; modele giden referans ve ekrandaki şerit Türkçedir
  for (const [q, id] of [['Payment run nasıl yapılır?', 'ap_odeme'], ['Accounts payable sürecini anlatır mısın?', 'ap_odeme'], ['3-way match nedir?', 'uclu_eslestirme'],
    ['Expense report nasıl onaylanır?', 'kredi_karti_masraf'], ['Oracle NetSuite kullandın mı?', 'netsuite_erp'], ['Migration sürecinde ne yaparsın?', 'netsuite_erp'],
    ['Vendor bill ve bill payment akışı nasıl?', 'netsuite_erp'], ['XLOOKUP nedir?', 'excel'], ['Pivot table ile ne yaparsın?', 'excel'], ['Incoterms nedir?', 'ihracat_detay'],
    ['How do you account for inventory write-down?', 'stok_tms2'], ['How do you ensure segregation of duties?', 'ic_kontrol']]) {
    const sl = sel(q);
    assert.ok(sl.length && sl[0].id === id, `${q} → ${sl.map((b) => b.id)}`);
    for (const t of [M.formatReference(sl), M.quickJournalStrip(sl)]) assert.ok(t && !EN.test(fold(t)), `${q}: ${(fold(t).match(EN) || [])[0]}`);
  }
  // NetSuite cevabında ekran/modül adı sayılırsa kalite puanı sıfırlanır
  const ns = K.GOLD.find((g) => g.id === 'netsuite_erp');
  assert.strictEqual(K.score(ns, ref(ns.q)).score, 100);
  assert.strictEqual(K.score(ns, ref(ns.q) + ' Vendor Bill ekranını açarım.').score, 0);
  // İngilizce mülakatta doğru terim sözlükten gelir
  has(M.glossaryFor(ref('XLOOKUP nedir?')), ['ÇAPRAZARA = XLOOKUP', 'Özet Tablo = PivotTable']);
  has(M.glossaryFor(ref('3-way match nedir?')), ['üçlü eşleştirme = three-way match', 'alacak dekontu = credit note']);
});

console.log('\nR16: Mali müşavir taraması — eksik konular, yanlış yönlendirme ve güncel oranlar (22.12.2026)');
test('R16-1: önceden bloksuz kalan ya da yanlış bloğa düşen mali müşavir soruları doğru alt maddeye gider', () => {
  const V = { vergi_uygulama: {
    finansman_gider: ['Finansman gider kısıtlaması nedir?'], ceza: ['Vergi ziyaı cezası ne zaman kesilir?', 'Pişmanlık ve ıslah nedir?', 'İzaha davet nedir?', 'Uzlaşma nasıl yapılır?'],
    inceleme: ['Vergi incelemesinde ne yaparsın?', 'Zamanaşımı süresi kaç yıl?'], tevsik: ['30.000 TL üstü nakit ödeme yapılabilir mi?'],
    istirak_tasinmaz: ['İştirak kazancı istisnası nedir?', 'Taşınmaz satış kazancı istisnası nedir?'], bagis_arge: ['Bağış ve yardımlar nasıl indirilir?', 'Ar-Ge indirimi nasıl uygulanır?'],
    yeniden_degerleme: ['Yeniden değerleme nasıl yapılır?'], sermaye: ['Sermaye artırımı kaydı nasıl yapılır?'], ttk376: ['Teknik iflas nedir?'], sorumluluk: ['Limited şirket ortağı vergi borcundan sorumlu mu?'],
    kdv_oran: ['KDV oranları nelerdir?'], kur_farki_kdv: ["Kur farkı faturası KDV'ye tabi mi?", 'Vade farkı faturası nasıl kaydedilir?'], damga_sozlesme: ['Sözleşmede damga vergisi oranı nedir?'],
    yatirim_tesvik: ['Yatırım teşvik belgesi indirimli kurumlar vergisi nedir?'], dijital_reklam: ['Google reklam ödemesinde stopaj var mı?'] },
  kayit_detay: { mizan_temel: ['Mizan kontrolü nasıl yapılır?'], temel_kavram: ['Muhasebenin temel kavramları nelerdir?'], cek_senet: ['Çek ve senet kayıtları nasıl yapılır?'], kasa: ['Kasa noksanı nasıl kaydedilir?'],
    pesin_tahakkuk: ['Peşin ödenen sigorta nasıl kaydedilir?'], iskonto_prim: ['Ciro primi nasıl kaydedilir?'], hata_duzeltme: ['Kapanmış dönemde hata bulursan ne yaparsın?'], gider_pusulasi: ['Gider pusulası ne zaman düzenlenir?'],
    ozkaynak: ['Yasal yedek akçe nasıl ayrılır?'] },
  bordro_detay: { brut_net: ['Brütten nete maaş nasıl hesaplanır?'], fazla_mesai: ['Fazla mesai nasıl hesaplanır?'], ihbar_cikis: ['İhbar tazminatı nasıl hesaplanır?', 'İşten çıkışta hangi ödemeler yapılır?'], yillik_izin: ['Yıllık izin ücreti nasıl hesaplanır?'], huzur_hakki: ['Huzur hakkı nasıl vergilendirilir?'] },
  denetim_tfrs: { denetim_kapsam: ['Bağımsız denetime hangi şirketler tabidir?'], denetim_teknik: ['Denetim kanıtı nasıl toplanır?'], tms37: ['Dava karşılığı nasıl ayrılır?'], tfrs9: ['TFRS 9 beklenen kredi zararı nedir?'], konsolidasyon: ['Grup içi işlemler nasıl elimine edilir?'], tms21: ['TMS 21 kur farkları nasıl muhasebeleşir?'] },
  maliyet_butce: { maliyet_yontem: ['Maliyet yöntemleri nelerdir?'], basabas: ['Başa baş noktası nasıl hesaplanır?'], butce: ['Bütçe nasıl hazırlanır?'], nakit_tahmin: ['Nakit akış tahmini nasıl yaparsın?'] } };
  for (const [id, parts] of Object.entries(V)) {
    for (const [pid, qs] of Object.entries(parts)) for (const q of qs) assert.deepStrictEqual(sel(q).map((b) => b.spec), [`${id}:parts:${pid}`], q);
  }
  assert.deepStrictEqual(ids('Finansal kiralama kaydı nasıl yapılır?'), ['kayit_detay', 'tfrs16']);
});
test('R16-2: komşu konular yerinde kalır (binek, kredi, kur değerlemesi, bordro/MUHSGK, sürekli damga, UFRS-VUK, kıdem, İK)', () => {
  for (const [q, id] of [['Binek araç gider kısıtlaması nedir?', 'binek_gider_kisiti'], ['Kur değerlemesini nasıl yaparsın?', 'kapanis_aylik_3aylik_yillik'], ['Bordro ve MUHSGK nasıl hazırlanır?', 'bordro_muhsgk'],
    ['UFRS ile VUK arasındaki temel farklar nelerdir?', 'ufrs_vuk'], ['Kıdem tazminatı karşılığı nasıl ayrılır?', 'kidem_izin'], ['Damga vergisi ne zaman beyan edilir?', 'diger_hesap_vergiler'],
    ['Kurumlar vergisi nasıl hesaplanır?', 'kurumlar_vergisi'], ['İç kontrol sistemini nasıl kurarsın?', 'ic_kontrol'], ['Nakit dönüşüm süresi nedir?', 'finansal_analiz']]) assert.strictEqual(ids(q)[0], id, q);
  for (const q of ['Kendinizden bahseder misiniz?', 'Maaş beklentiniz nedir?', 'Zor bir durumu nasıl çözdün?', 'Ekip içinde anlaşmazlık yaşadın mı?', 'Neden işten ayrıldınız?', 'Fazla mesaiye kalır mısınız?', 'Hata yaptığın bir durumu anlatır mısın?',
    'İşten çıkış sebebiniz nedir?', 'İşten çıkarıldınız mı?', 'Ekipte uzlaşmayı nasıl sağlarsın?', 'Are you willing to work overtime?']) {
    assert.deepStrictEqual(ids(q), [], q);
  }
});
test('R16-3: güncel oran ve hadler (2027; 2026 karşılaştırmasıyla) metinde; eski değerler yok', () => {
  has(ref('Uzlaşma nasıl yapılır?'), ['vergi aslı uzlaşma konusu değildir']);
  has(ref('Brütten nete maaş nasıl hesaplanır?'), ['%21,75', '%23,75', "9 katıdır: 2027'de 386.694 TL (2026: 297.270 TL)", '2027 ücret dilimleri 240.000, 500.000, 1.900.000 ve 6.700.000 TL', 'brüt ücrete binde 7,59']);
  has(ref('Bağımsız denetime hangi şirketler tabidir?'), ['500 milyon TL', '1 milyar TL', '150 çalışan', 'art arda iki hesap döneminde']);
  has(ref('İştirak hissesi satışında istisna nedir?'), ["%50'si istisnadır", '15.7.2023', '%25']);
  has(ref('Yeniden değerleme nasıl yapılır?'), ['%27,83', '522']);
  has(ref('Teknik iflas nedir?'), ['1.1.2028']);
  has(ref('Transit ticaret nasıl muhasebeleştirilir?'), ['%95', '7582']);
  has(ref('Yurt dışına yazılım hizmeti ihraç eden firmanın vergi avantajı nedir?'), ["%100'ü", '10/1-ğ']);
  // 2027 hadleri (602 sıra no.lu VUK Tebliği, 337 seri no.lu GVK Tebliği): fatura ve doğrudan gider 15.000 TL, yemek 380 TL, ulaşım 200 TL
  has(ref('Fatura düzenleme sınırı ne kadar?'), ["sınırı 12.000 TL'den 2027'de 15.000 TL'ye çıktı", 'küçük alacak sınırı 31.000 TL', 'alış 3.100.000, satış 4.400.000, hizmet 1.500.000 TL', 'günlük yemek istisnası 380 TL, ulaşım 200 TL']);
});
test('R16-4: yeni alt maddeler — şerit 20-125, metin ≤ 720, kod-ad ve kendi yasak alarmı yok; süresi dolan ücret tarifesi ve SGK bilgisi işaretlenir', () => {
  for (const id of ['vergi_uygulama', 'kayit_detay', 'bordro_detay', 'denetim_tfrs', 'maliyet_butce']) {
    const b = M.BLOCKS.find((x) => x.id === id);
    assert.deepStrictEqual(M.findCodeNameMismatches(M.blockFullText(id)), [], id);
    for (const p of b.parts) {
      assert.ok(p.strip.length >= 20 && p.strip.length <= 125, `${id}:${p.id} şerit ${p.strip.length}`);
      assert.ok(p.text.length <= 720, `${id}:${p.id} metin ${p.text.length}`);
      assert.ok(!K.ERP.test(p.text + p.strip), `${id}:${p.id} ERP adı`);
      (p.mustCodes || []).forEach((g) => assert.ok(M.codeGroupSatisfied(p.text, g), `${id}:${p.id} ${g}`));
    }
  }
  // 2027 ücret tarifesi ve SGK tavanı işlendi: 2027 boyunca uyarı yok; 2028'de tutarlar güncellenmediyse işaretlenir
  const simdi = M.selectAccountingContext('Brütten nete maaş nasıl hesaplanır?', { now: at('2027-01-05') });
  assert.ok(!simdi[0].expired && !/doldu/.test(M.formatReference(simdi)));
  const later = M.selectAccountingContext('Brütten nete maaş nasıl hesaplanır?', { now: at('2028-01-05') });
  assert.ok(later[0].expired && /doldu/.test(M.formatReference(later)));
});

console.log('\nR17: Resmî dayanaklar (22.12.2026 kontrolü)');
test('R17-1: hizmet ihracı %100, transit %95, bağımsız denetim eşikleri ve SGK payı Resmî Gazete dayanağı ve şartıyla yazılı; ihracat 5 puan ayrı kalır', () => {
  has(ref('Hizmet ihracatında kazanç indirimi nasıl uygulanır?'), ["%100'ü KVK md. 10/1-ğ", '11257 sayılı CK, RG 30.04.2026', "2025'te %80", "Türkiye'ye transfer"]);
  has(ref('Transit ticaret nasıl muhasebeleştirilir?'), ["%95'i KVK md. 10/1-i", '7582 sayılı Kanun md. 7, RG 04.06.2026', "Türkiye'ye transfer", '601']);
  has(ref('Hangi şirketler bağımsız denetime tabidir?'), ['11066 sayılı CK', 'RG 17.03.2026', '500 milyon TL', '1 milyar TL', '150 çalışan', 'en az ikisini']);
  has(ref('SGK teşviki işveren maliyetini nasıl etkiler?'), ["%23,75", '7566 sayılı Kanun, RG 19.12.2025', 'Hazine teşviki (5510 md. 81/ı)', '2 puan (yük %21,75)', "31.12.2027'ye kadar 5 puan (%18,75; 12145 sayılı CK"]);
  has(ref('KVK 32/7 ihracat kazancı indirimli kurumlar vergisi nedir?'), ['32/7', '5 puan']);
});

console.log('\nR27: Enerji üretimi (RES/GES), Dynamics 365 ve ilan maddeleri');
const E27 = (q) => M.selectAccountingContext(q).map((b) => b.spec);
test('R27-1: enerji soruları doğru alt maddeye gider (TR + EN); İK, şirket ve genel vergi soruları etkilenmez', () => {
  [['Enerji sektöründe hangi beyannameler verilir?', 'beyanname'], ['Elektrik üretim şirketi ÖTV beyannamesi verir mi?', 'beyanname'], ['Elektrik ve havagazı tüketim vergisini kim öder?', 'beyanname'], ['What tax returns does a wind energy company file?', 'beyanname'],
    ['EPİAŞ faturası ne zaman kesilir?', 'epias'], ['Dengesizlik maliyeti nasıl kaydedilir?', 'epias'], ['YEKDEM nedir?', 'yekdem'], ['RES katkı payı nedir?', 'katki_payi'], ['Rüzgâr santralinin amortismanı kaç yıl?', 'santral'],
    ['How do you depreciate a wind turbine?', 'santral'], ['Enerji yatırımlarında teşvik belgesi nasıl uygulanır?', 'tesvik_vergi'], ['Santral arazisi kiralandığında kayıt nasıl olur?', 'saha'], ['Enerji şirketinde muhasebe diğer sektörlerden nasıl farklıdır?', 'genel']]
    .forEach(([q, p]) => assert.deepStrictEqual(E27(q), [`enerji_uretim:parts:${p}`], q));
  ['Neden enerji sektöründe çalışmak istiyorsunuz?', 'Fiba Yenilenebilir Enerji hakkında ne biliyorsunuz?', 'Enerjinizi nasıl yüksek tutarsınız?', 'Bu işe harcadığınız enerjiyi nasıl yönetirsiniz?', 'Kendinizden bahseder misiniz?'].forEach((q) => assert.deepStrictEqual(E27(q), [], q));
  assert.deepStrictEqual(E27('Kurumlar vergisi nasıl hesaplanır?'), ['kurumlar_vergisi']); assert.deepStrictEqual(E27('Yatırım teşvik belgesi nedir?'), ['vergi_uygulama:parts:yatirim_tesvik']); assert.deepStrictEqual(E27('KDV-1 beyannamesi ne zaman verilir?'), ['kdv1']);
});
test('R27-2: şirket/ilan enerji ise sektör adı geçmeyen beyanname sorusu enerji maddesine gider; başka şirkette rutin beyanname maddesi kalır', () => {
  const q = 'Hangi beyannameleri vereceğimizi biliyor musunuz?';
  assert.deepStrictEqual(E27(q), ['kayit_detay:parts:rutin_beyan']);
  try {
    M.setSektorKaynak(() => 'Fiba Yenilenebilir Enerji'); assert.deepStrictEqual(E27(q), ['enerji_uretim:parts:beyanname']); assert.deepStrictEqual(E27('Kurumlar vergisi nasıl hesaplanır?'), ['kurumlar_vergisi']); assert.deepStrictEqual(E27('Kendinizden bahseder misiniz?'), []);
    M.setSektorKaynak(() => 'Deli Deli Gıda'); assert.deepStrictEqual(E27(q), ['kayit_detay:parts:rutin_beyan']);
    M.setSektorKaynak(() => { throw new Error('x'); }); assert.deepStrictEqual(E27(q), ['kayit_detay:parts:rutin_beyan']);
  } finally { M.setSektorKaynak(null); }
});
test('R27-3: içerik: ÖTV yok, tüketim vergisi 20\'si ve yalnız son tüketici, lisans harcı yalnız hidrolik, 10 yıl amortisman; referans ≤ 1000 karakter', () => {
  has(ref('Enerji sektöründe hangi beyannameler verilir?'), ['ÖTV beyannamesi vermez', "20'sine kadar belediyeye", 'yalnız hidrolik', '17 Şubat']);
  has(ref('Enerji yatırımında vergi teşviki nasıl uygulanır?'), ['KVK md. 32/8) üretim lisansı, sanayi sicil belgesi', 'IV/43', 'geçici md. 4']);
  has(ref('EPİAŞ uzlaştırma kaydı nasıl yapılır?'), ['181 Gelir Tahakkukları (B) / 600', '7 gün']); has(ref('Rüzgâr santralinin amortismanı kaç yıl?'), ['10 yıl ve %10', '258 (A)', '257']);
  ['YEKDEM gelirini hangi hesapta izlersiniz?', 'Enerji yatırımlarında yatırım teşvik belgesi nasıl uygulanır?', 'Enerji şirketinde santral yatırımı, kira ve satış gelirini anlatın', 'Dynamics 365 kullandınız mı?', 'Rutin beyannameler nelerdir?'].forEach((q) => M.selectAccountingContext(q).forEach((b) => { const t = M.formatReference([b]); assert.ok(t.length > 100 && t.length <= 1000, `${q}: ${t.length}`); }));
  ['enerji_uretim', 'kayit_detay'].forEach((id) => { assert.deepStrictEqual(M.findCodeNameMismatches(M.blockFullText(id)), [], id); M.BLOCKS.find((b) => b.id === id).parts.forEach((p) => { assert.ok(p.strip.length >= 20 && p.strip.length <= 125 && p.text.length <= 720, p.id); assert.ok(!K.ERP.test(p.text + p.strip), p.id); (p.mustCodes || []).forEach((g) => assert.ok(M.codeGroupSatisfied(p.text, g), `${p.id} ${g}`)); }); });
});
test('R27-4: Dynamics 365 sorusu kendi bloğunda; deneyim uydurmama notu var; sorulmadan adı geçen cevap ceza alır', () => {
  ['Dynamics 365 kullandınız mı?', 'Microsoft Dynamics biliyor musunuz?', 'Have you used Dynamics 365?'].forEach((q) => assert.deepStrictEqual(E27(q), ['dynamics365'], q)); has(ref('Dynamics 365 kullandınız mı?'), ['uydurma', 'adapte']); assert.deepStrictEqual(E27('NetSuite deneyiminiz var mı?'), ['netsuite_erp']);
  assert.strictEqual(K.score(K.GOLD[0], 'Dynamics 365 ile 28 191 391 190 360').erp, true);
});
test('R27-5: ilan maddeleri: rutin beyanname, geçici + kurumlar, fatura/masraf akışı, mizan, arşiv', () => {
  assert.deepStrictEqual(E27('Tüm rutin beyannameleri nasıl düzenler ve kontrol edersiniz?'), ['kayit_detay:parts:rutin_beyan']); assert.deepStrictEqual(E27('Fatura ve masraf belgelerinin sistem akışını nasıl sağlarsınız?'), ['kayit_detay:parts:belge_akisi']);
  assert.deepStrictEqual(E27('Geçici ve kurumlar vergisi beyannamesini nasıl hazırlarsınız?').sort(), ['gecici_vergi', 'kurumlar_vergisi']); assert.deepStrictEqual(E27('Belgeleri nasıl tasnif edip arşivlersiniz?'), ['kayit_detay:parts:arsiv']); assert.deepStrictEqual(E27('Mizan ve hesap kontrollerini nasıl yaparsınız?'), ['kayit_detay:parts:mizan_temel']);
});

console.log(`
${passed} geçti, ${failed} başarısız`);
process.exit(failed ? 1 : 0);
