'use strict';
/* Tam görüşme hafızası ve "Sorularım": tampon, özet sınırı, uydurmama, RAM temizliği, gizlilik */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const G = require('../renderer/gorusme.js');
const src = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n'); // Windows'ta git CRLF yazabilir
let passed = 0; let failed = 0;
const test = (n, f) => { try { f(); passed++; console.log(`  ✓ ${n}`); } catch (e) { failed++; console.log(`  ✗ ${n}\n    ${e && e.stack}`); } };
const T = 1800000000000;
const IV = 'Ekibimizde muhasebe tarafında 6 kişi çalışıyor. Kapanış takvimimiz biraz yoğun geçiyor, onu duruma göre hallediyoruz.';
const ERP = 'Şu an eski programdan Dynamics 365 geçişi yapıyoruz, santral bazında masraf merkezlerini yeniden kuruyoruz.';
const JD = 'Tüm rutin beyannameleri düzenlemek ve kontrollerini sağlamak\nMuhasebenin gerektirdiği tasnif ve arşivleme çalışmalarına destek olmak\nEn az 5 yıl tecrübeli';
const dolu = () => { const h = G.olustur(); h.ekle('gorusmeci', IV, T); h.ekle('aday', 'Bende dört yıl tecrübe var, KDV beyannamelerini hazırladım.', T + 20000); h.ekle('gorusmeci', ERP, T + 40000); return h; };
const uzat = (h, n, bas = T + 60000) => { for (let i = 0; i < n; i++) h.ekle(i % 3 === 2 ? 'aday' : 'gorusmeci', `Bölüm ${1000 + i}: kapanış sürecinde banka mutabakatı ve stok kontrolü konuşuldu, ayrıntılar sonra netleşecek dendi.`, bas + i * 15000); };
const J = (l) => JSON.stringify(l);
const den = (l, o = {}) => G.denetle(J(l), { satirlar: dolu().karsiSatirlari(), jd: JD, canli: true, ...o });

console.log('\nTranskript tamponu');
test('konuşmacı ayrımı ve zaman sırası korunur; aynı kişinin ardışık parçaları birleşir', () => {
  const h = G.olustur(); h.ekle('gorusmeci', 'Merhaba, hoş geldiniz.', T); h.ekle('gorusmeci', 'Ekip altı kişi.', T + 3000); h.ekle('aday', 'Teşekkür ederim.', T + 6000); h.ekle('gorusmeci', 'Başlayalım.', T + 60000);
  assert.strictEqual(h.metin(), 'Mülakatçı: Merhaba, hoş geldiniz. Ekip altı kişi.\nBen: Teşekkür ederim.\nMülakatçı: Başlayalım.');
  assert.strictEqual(h.durum().adet, 3); assert.ok(!h.ekle('baska', 'x', T) && !h.ekle('aday', '   ', T));
});
test('tek mikrofonda konuşmacı uydurulmaz: "Ortam"; dayanak satırlarına adayın sözü girmez', () => {
  const h = G.olustur(); h.ekle('ortam', 'Ekibimiz altı kişiden oluşuyor.', T); assert.ok(/^Ortam: /.test(h.metin()));
  assert.ok(!dolu().karsiSatirlari().some((x) => /dört yıl/.test(x)));
});
test('çok uzun tek konuşma parçalanır, hiçbir karakter kaybolmaz', () => { const h = G.olustur(); const m = 'kapanış '.repeat(400).trim(); h.ekle('gorusmeci', m, T); assert.strictEqual(h.karsiSatirlari().join('').replace(/\s/g, ''), m.replace(/\s/g, '')); });

console.log('\nUzun görüşme: özet sınırı');
test('sınır aşılmadan özet istenmez; aşılınca yalnız eski bölüm gider, son bölüm ham kalır', () => {
  const h = dolu(); assert.strictEqual(h.ozetIsi(), null); uzat(h, 95); const is = h.ozetIsi();
  assert.ok(is && is.tur === 'ham' && is.kaynak.includes('6 kişi') && !is.kaynak.includes('Bölüm 1094')); assert.strictEqual(h.ozetIsi(), null, 'aynı anda tek özet');
  h.ekle('gorusmeci', 'Özet hazırlanırken söylenen cümle.', T + 9e6);
  assert.ok(h.ozetUygula(is.id, 'Mülakatçı: Ekipte 6 kişi var\nMuğlak: Kapanış takvimi yoğun, duruma göre hallediliyor'));
  const m = h.metin(); assert.ok(m.includes('ÖNCEKİ BÖLÜM') && m.includes('SON BÖLÜM') && m.includes('Bölüm 1094') && m.includes('Özet hazırlanırken') && m.includes('Muğlak: Kapanış takvimi'));
  const d = h.durum(); assert.ok(d.hamUzunluk >= G.SINIR.hamKuyruk && d.hamUzunluk <= G.SINIR.hamUst, String(d.hamUzunluk));
});
test('özet denetimi: uydurma rakam ve kaynaksız satır atılır; notlara girmeyen rakam ve ERP cümlesi ham eklenir', () => {
  const kaynak = `Mülakatçı: ${IV}\nMülakatçı: ${ERP}\nMülakatçı: Yemek kartı günlük 450 TL, yan hak olarak özel sağlık sigortası var.`;
  const n = G.notDenetle('- Mülakatçı: Ekipte 6 kişi çalışıyor\n- Mülakatçı: Ekipte 12 kişi çalışıyor\n- Mülakatçı: Şirket uzaya roket gönderecek', kaynak).join('\n');
  assert.ok(n.includes('6 kişi') && !n.includes('12') && !n.includes('roket')); assert.ok(n.includes('Dynamics 365') && n.includes('450 TL'));
  assert.deepStrictEqual(G.notDenetle('', kaynak), []);
  assert.ok(G.notDenetle('Mülakatçı: Kapanış yoğun geçiyor', 'Mülakatçı: Kapanış yoğun geçiyor. Ekip altı kişi, hepsi aynı ofiste.').join().includes('altı kişi'), 'yazıyla sayı');
});
test('özet alınamazsa (3 deneme) yerel özet devreye girer; internet hiç yokken de bellek sınırlı, rakam ve ERP korunur', () => {
  const h = dolu(); uzat(h, 95); for (let i = 0; i < 3; i++) { const is = h.ozetIsi(); assert.ok(is); h.ozetIptal(is.id); }
  assert.strictEqual(h.ozetIsi(), null); assert.ok(h.metin().includes('6 kişi') && h.metin().includes('Dynamics 365'));
  const g = dolu(); uzat(g, 2500); const d = g.durum(); assert.ok(d.hamUzunluk <= G.SINIR.hamAzami && d.notUzunluk <= G.SINIR.notAzami, J(d)); assert.ok(g.metin().length < 50000);
});
test('notlar da büyürse birleştirilir; kısaltmayan birleştirme isteği tekrarlanmaz', () => {
  const h = G.olustur({ notUst: 300, hamUst: 900, hamKuyruk: 300 }); uzat(h, 12); let is = h.ozetIsi(); h.ozetUygula(is.id, is.kaynak); is = h.ozetIsi(); assert.strictEqual(is.tur, 'not');
  assert.ok(!h.ozetUygula(is.id, is.kaynak)); assert.strictEqual(h.ozetIsi(), null);
});

console.log('\nRAM temizliği');
test('temizle her şeyi siler; yoldaki eski özet silinen görüşmeyi geri getiremez', () => {
  const h = dolu(); uzat(h, 95); const is = h.ozetIsi(); const k = h.durum().kusak; h.temizle();
  assert.strictEqual(h.metin(), ''); assert.ok(!h.yeterli() && h.durum().adet === 0 && h.durum().son === 0 && h.durum().kusak === k + 1);
  assert.ok(!h.ozetUygula(is.id, 'Mülakatçı: Ekipte 6 kişi var')); assert.strictEqual(h.metin(), '');
});
test('gizlilik: hafıza kodunda depo/dosya/ağ yok; Kaydet, yedek ve store hafızaya dokunmaz; yankı elendikten sonra eklenir', () => {
  assert.ok(!/localStorage|sessionStorage|indexedDB|store\.|fetch\(|XMLHttp|bridge|require\('fs'\)|document\.|innerHTML|eval\(|console\./.test(src('renderer/gorusme.js')));
  const s = src('renderer/sorularim.js'); assert.ok(!/store\.(set|merge)|localStorage|innerHTML|eval\(|pushHistory|export/.test(s)); assert.ok(!/console\.\w+\([^)]*(metin|kaynak|hafiza|text)/.test(s));
  const a = src('renderer/app.js'); const kul = a.split('\n').filter((x) => /GORUSME_HAFIZA/.test(x)); assert.ok(kul.length >= 5 && !kul.some((x) => /store\.(set|merge)|lines\.push|bridge/.test(x)));
  assert.ok(!/GORUSME/.test(src('renderer/yedek.js')) && !/gorusme/i.test(src('index.js')));
  const iv = a.slice(a.indexOf('function handleInterviewerResult('), a.indexOf('function handleCandidateResult(')); assert.ok(iv.indexOf('noteEchoDropped()') < iv.indexOf("gorusmeyeEkle('interviewer'"));
  const ad = a.slice(a.indexOf('function handleCandidateResult('), a.indexOf('function handleCandidateResult(') + 1200); assert.ok(ad.indexOf('candidateIsLeak(clean)') < ad.indexOf("gorusmeyeEkle('candidate'"));
  const rs = a.slice(a.indexOf('function resetConversationState('), a.indexOf('function ensurePlaceholder(')); assert.ok(rs.includes('GORUSME_HAFIZA.temizle()'), 'Sil / şirket değişimi');
});

console.log('\n"Sorularım": uydurmama ve dil kuralları');
test('üç sinyal de geçer; dayanak doğrulanan alıntıdan kurulur', () => {
  const r = den([
    { soru: 'Kapanış takviminin yoğun geçtiğini söylediniz, pratikte orada yük ekipte nasıl dağılıyor?', sinyal: 'a', alinti: 'Kapanış takvimimiz biraz yoğun geçiyor', ilan: '' },
    { soru: 'İlanda arşivleme de yazıyor, bu işi ekipte şu an kim yürütüyor?', sinyal: 'b', alinti: '', ilan: 'tasnif ve arşivleme çalışmalarına destek olmak' },
    { soru: 'Az önce Dynamics geçişinden bahsettiniz, santral masraf merkezlerinde şu an hangi aşamadasınız?', sinyal: 'c', alinti: 'santral bazında masraf merkezlerini yeniden kuruyoruz', ilan: '' }
  ]);
  assert.strictEqual(r.sorular.length, 3, J(r.elenen)); assert.ok(/“Kapanış takvimimiz/.test(r.sorular[0].dayanak) && /ucu açık/.test(r.sorular[0].dayanak)); assert.ok(/^İlanda: /.test(r.sorular[1].dayanak) && /netleşmedi/.test(r.sorular[1].dayanak)); assert.ok(r.sorular.every((x) => x.dayanak.length <= 170 && !/\n/.test(x.dayanak)));
});
test('uydurma alıntı, uydurma rakam, adayın kendi sözü ve atıfsız dayanak elenir', () => {
  const r = den([
    { soru: 'Az önce Romanya projesinden bahsettiniz, muhasebesi nerede tutuluyor?', sinyal: 'c', alinti: 'Romanya projesinin muhasebesi' },
    { soru: 'Ekibin 14 kişi olduğunu söylediniz, ekipte iş nasıl bölünüyor?', sinyal: 'a', alinti: 'muhasebe tarafında 6 kişi çalışıyor' },
    { soru: 'KDV beyannamelerini hazırladığımdan bahsettik, bunu burada kim yapıyor?', sinyal: 'c', alinti: 'KDV beyannamelerini hazırladım' },
    { soru: 'Arşivleme yoğunluğundan bahsettiniz, bu iş nasıl yürüyor?', sinyal: 'b', alinti: '', ilan: 'arşivleme çalışmalarına destek olmak' },
    { soru: 'Peki sizde ofis kaçıncı katta bulunuyor?', sinyal: 'a', alinti: 'Kapanış takvimimiz biraz yoğun geçiyor' }
  ]);
  assert.deepStrictEqual(r.sorular, []); assert.strictEqual(r.elenen.length, 5);
});
test('kalıp İK soruları, sorgulayıcı dil, uzun ve tekrar sorular elenir', () => {
  ['Şirket kültürünüz nasıl?', 'Başarıyı nasıl ölçersiniz?', 'Bu pozisyonda başarı kriterleri neler?', 'Kariyer olanakları nasıl?', 'Tipik bir gün nasıl geçiyor?', 'İlk 90 günde ne beklersiniz?', 'En büyük zorluk nedir?', 'How do you measure success?', 'What is the company culture like?'].forEach((q) => assert.ok(G.yasakli(q), q));
  ['Kapanışta yük nasıl dağılıyor?', 'Dynamics geçişinde şu an hangi aşamadasınız?'].forEach((q) => assert.ok(!G.yasakli(q), q));
  const al = { sinyal: 'a', alinti: 'Kapanış takvimimiz biraz yoğun geçiyor' };
  const r = den([{ soru: 'Kapanış takvimi yoğun dediniz ama ilanla çelişiyor, neden?', ...al }, { soru: 'Kapanış yoğunmuş. Bunu merak ettim. Kaç gün sürüyor? Kim bakıyor?', ...al }, { soru: 'Kapanış takvimi kaç gün sürüyor?', ...al }, { soru: 'Kapanış takvimi kaç gün sürüyor peki?', ...al }]);
  assert.strictEqual(r.sorular.length, 1, J(r)); assert.ok(den([{ soru: 'Kapanış takvimi kaç gün sürüyor?', ...al }], { onceki: ['Kapanış takvimi kaç gün sürüyor?'] }).sorular.length === 0);
});
test('konuşma yokken: yeterli() false; istemde görüşme bölümü yok; görüşmeye atıf yapan ya da alıntı uyduran soru geçmez, ilan sorusu geçer', () => {
  const h = G.olustur(); assert.ok(!h.yeterli()); h.ekle('gorusmeci', 'Merhaba, sesim geliyor mu?', T); assert.ok(!h.yeterli()); h.ekle('aday', 'Evet geliyor, merhaba, ben de sizi duyuyorum, uygun olduğunuzda başlayabiliriz, teşekkür ederim, hazırım.', T + 9000); assert.ok(!h.yeterli(), 'yalnız adayın sözü yetmez'); assert.ok(dolu().yeterli());
  const p = G.soruIstemi({ jd: JD, canli: false, hafiza: 'SIZMAMALI' }); assert.ok(!p.includes('SIZMAMALI') && !p.includes('<gorusme>') && p.includes('konuşma verisi YOK'));
  const r = G.denetle(J([{ soru: 'Az önce arşivlemeden bahsettiniz, nasıl yürüyor?', sinyal: 'b', ilan: 'tasnif ve arşivleme çalışmalarına destek olmak' }, { soru: 'Kapanış nasıl geçiyor?', sinyal: 'a', alinti: 'Kapanış takvimimiz' }, { soru: 'İlanda tasnif ve arşivleme yazıyor, bu iş haftada ne kadar yer tutuyor?', sinyal: 'b', ilan: 'tasnif ve arşivleme çalışmalarına destek olmak' }]), { satirlar: ['Kapanış takvimimiz'], jd: JD, canli: false });
  assert.strictEqual(r.sorular.length, 1, J(r)); assert.ok(/henüz konuşulmadı/.test(r.sorular[0].dayanak));
});
test('bozuk / yarım JSON çökertmez; tamamlanan öğeler okunur; en çok 5 soru', () => {
  assert.deepStrictEqual(G.ayikla('üzgünüm'), []); assert.strictEqual(G.ayikla('```json\n[{"soru":"a?"},{"soru":"b').length, 1); assert.deepStrictEqual(G.denetle(null, {}).sorular, []);
  const k = ['muhasebe tarafında çalışıyor', 'Kapanış takvimimiz yoğun', 'programdan Dynamics geçişi', 'santral bazında masraf', 'merkezlerini yeniden kuruyoruz', 'Ekibimizde muhasebe tarafında']; const s = ['Muhasebe tarafında gün sonu kimde?', 'Kapanış takvimi kaç gün?', 'Dynamics geçişi ne zaman biter?', 'Santral masraflarını kim onaylıyor?', 'Merkezleri yeniden kurarken veri taşınıyor mu?', 'Ekibimizde dediğiniz grup aynı ofiste mi?'];
  assert.strictEqual(den(s.map((soru, i) => ({ soru, sinyal: 'a', alinti: k[i] }))).sorular.length, 5);
});

console.log('\nArayüz bağları');
test('betik sırası, satır içi JS yok, "Soruları Güncelle", 1024 token tavanı, eski kalıp istem kalktı', () => {
  const h = src('index.html'); const o = ['nlp.js', 'gorusme.js', 'app.js', 'ozellikler.js', 'sorularim.js'].map((f) => h.indexOf(`renderer/${f}"`)); assert.ok(o.every((x, i) => x > 0 && (!i || x > o[i - 1])), String(o)); assert.ok(!/\son(click|change|input)=/i.test(h)); assert.ok(/\.soru-dayanak \{[^}]*nowrap/.test(h));
  const s = src('renderer/sorularim.js'); assert.ok(s.includes('Soruları Güncelle') && s.includes('Dayanak: ')); (s.match(/maxOutputTokens: (\d+)/g) || []).forEach((x) => assert.ok(Number(x.match(/\d+/)[0]) <= 1024, x)); assert.ok(s.includes('background: true') && /visibleJob\.state === 'running'/.test(s));
  assert.ok(!/başarı metrikleri/.test(src('renderer/app.js')));
});

console.log(`\n${passed} geçti, ${failed} başarısız`);
process.exit(failed ? 1 : 0);
