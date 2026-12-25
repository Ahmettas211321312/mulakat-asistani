'use strict';
// Canlı mülakat yardımları: Niyet Radarı, Cümle Kurtarıcı, Göz Teması şeridi, 2. Tur raporu.
// Ağ, mikrofon ve gerçek pencere yoktur; arayüz test/canli_ortam.js içinde gerçek betiklerle çalışır.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { renderer, main } = require('./canli_ortam');
const RADAR = require('../renderer/radar');
const KUR = require('../renderer/kurtarici');
const KIM = require('../renderer/kimlik');
const KAV = require('../renderer/kavram');
const TUR2 = require('../renderer/tur2');
const kok = path.join(__dirname, '..');
const src = (f) => fs.readFileSync(path.join(kok, f), 'utf8').replace(/\r\n/g, '\n'); // Windows'ta git CRLF yazabilir
const D = { tur: 'danisman' }; const R = { tur: 'reel' };
const etiket = (q, o = D) => { const r = RADAR.niyet(q, o); return r ? r.metin : ''; };
const uyari = (t, o = D) => { const r = KUR.kontrol(t, o); return r ? r.id : ''; };
const sec = (h, ad) => h.run(`profileSelect.value=${JSON.stringify(ad)};profileSelect.onchange()`);
const sirketli = (ek = {}) => { const h = renderer({ gmKey: 'gm-gizli-anahtar', jdProfiles: { NAZALI: 'Outsourcing uzmanı', 'ABC Gıda A.Ş.': 'Muhasebe uzmanı' }, ...ek }); sec(h, 'NAZALI'); return h; };
const istekler = (h) => h.events.filter((e) => e[0] === 'llm-start' && !/"maxOutputTokens":8\b/.test(e[2].body)); // açılıştaki model yoklaması sayılmaz
const tik = () => new Promise((r) => setImmediate(r));
const cerceve = (t, son = '') => new TextEncoder().encode(`data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: t }] }, ...(son ? { finishReason: son } : {}) }] })}\n\n`);
async function yanitla(h, id, metin) {
  h.handlers['llm-event'](id, { t: 'head', status: 200 });
  await tik();
  h.handlers['llm-event'](id, { t: 'data', d: cerceve(metin, 'STOP') });
  h.handlers['llm-event'](id, { t: 'end' });
  for (let i = 0; i < 12; i++) { await tik(); h.advance(5); }
}

/* ================= 1) Niyet Radarı ================= */
test('Radar: istenen Türkçe etiketler birebir', () => {
  const T = [
    ['🎯 Tuzak: Danışmanlıkta kalıcı mı?', ['Reel sektörde çalışmayı düşünmüyor musunuz?', 'Reel sektör mü danışmanlık mı tercih edersiniz?', 'Tek bir şirkette çalışmak istemez misiniz?', 'Tekrar böyle bir reel sektöre dönüş düşünüyor musunuz?']],
    ['🎯 Ölçüm: Bağlılık & tutarlılık', ["KPMG'den neden ayrıldınız?", 'Zam mı istediniz?', "Haziran'dan beri ne yapıyorsunuz?", 'Şu an çalışıyor musunuz?', 'Neden bu kadar sık iş değiştirdiniz?', "CV'nizde bir boşluk var, açıklar mısınız?"]],
    ['🎯 Ölçüm: Ezber mi fiili iş mi?', ['FGK ne?', 'Örtülü sermaye nedir?', 'KKEG nedir?', 'KDV-2 nedir?']],
    ['🎯 Tuzak: Dürüstlük & abartı testi', ['Hiç Mikro kullandınız mı?', 'TÜİK bildirimi hazırladınız mı?', 'TCMB bildirimleri yaptınız mı?', 'Hiç bordro yaptınız mı?', 'Ar-Ge teşviki tarafında deneyiminiz var mı?', 'Hiç yaptın mı?']],
    ['🎯 Ölçüm: Uyum & gerçekçilik', ['Maaş beklentiniz nedir?', "Ofisimiz Levent'te, ulaşım sizin için sorun olur mu?", 'Yoğun tempoda çalışabilir misiniz?', 'Beyanname dönemlerinde fazla mesai oluyor, uygun musunuz?']],
    ['🎯 Ölçüm: Özgüven & akıcılık', ['Speaking tarafınız nasıl?', 'Yabancı müşterilerle çalıştınız mı?', 'İngilizce devam edebilir miyiz?']],
    ['🎯 Ölçüm: Kriz yönetimi (STAR)', ['Ekip arkadaşınızla anlaşmazlık yaşadınız mı?', 'Zor bir müşteriyle yaşadığınız bir olayı anlatır mısınız?', 'Ekip içerisinde farklı yaklaşımlara sahip kişilerle nasıl çalışırsınız?']]
  ];
  T.forEach(([e, l]) => l.forEach((q) => assert.equal(etiket(q), e, q)));
});

test('Radar: İngilizce soruya İngilizce etiket', () => {
  [['Would you prefer consulting or industry?', '🎯 Trap: Staying in consulting?'], ['Why did you leave KPMG?', '🎯 Testing: Loyalty & consistency'], ['What is hidden capital?', '🎯 Testing: Memorised or hands-on?'],
    ['Have you ever used Mikro or Netsis?', '🎯 Trap: Honesty & overclaiming test'], ['What is your salary expectation?', '🎯 Testing: Fit & realism'], ['How is your English?', '🎯 Testing: Confidence & fluency'],
    ['How do you handle difficult clients?', '🎯 Testing: Crisis handling (STAR)']].forEach(([q, e]) => assert.equal(etiket(q), e, q));
});

test('Radar: kariyer etiketi aktif şirket tipine göre değişir', () => {
  const q = 'Danışmanlıktan geliyorsunuz, tek şirkette sıkılmaz mısınız?';
  assert.equal(etiket(q, R), '🎯 Tuzak: Şirket içinde kalıcı mı?');
  assert.equal(etiket(q, D), '🎯 Tuzak: Danışmanlıkta kalıcı mı?');
  assert.equal(etiket('Danışmanlık mı reel sektör mü?', { tur: '' }), '🎯 Ölçüm: Kariyer yönü net mi?');
});

test('Radar: belirgin niyet yoksa etiket yok; teknik bağlamdaki aynı kelimeler yanıltmaz', () => {
  ['Kendinizden bahseder misiniz?', 'Merhaba, nasılsınız?', 'En güçlü yönünüz nedir?', 'Ekipte kaç kişiydiniz?', 'Bize sorunuz var mı?', 'Evli misiniz?', 'Neden NAZALI?', 'Could you tell me about yourself?', 'What do you know about our industry?', 'SAP kullandınız mı?', '', 'Evet.',
    'Danışmanlık faturasında tevkifat neden uygulanır?', 'Danışmanlık gideri hangi hesaba kaydedilir?', 'Seyahat gideri nasıl kaydedilir?', 'Yabancı müşteriye kesilen faturada KDV olur mu?', 'Yedek akçe ayrılması zorunlu mu?', 'Gecikme zammı oranı kaç?',
    'Bir müşteriniz kapanışta 191 hesabını yanlış kullanmış, bunu tespit ettiğinizde hangi düzeltme kaydını yaparsınız ve beyannameyi nasıl düzeltirsiniz?'].forEach((q) => assert.equal(etiket(q), '', q));
});

test('Radar: görüşmecinin kendi anlatımı etiket üretmez; bağlama dayalı kısa soru önceki cümleyle okunur', () => {
  assert.equal(etiket('Bizim uluslararası müşterilerimiz var, ekibimiz de genç. Kendinizden bahseder misiniz?'), '');
  assert.equal(etiket('Ekibimiz on kişi. Zor müşterilerimiz de oluyor. Orka kullandınız mı?'), '');
  assert.equal(etiket('Yoğun bir tempomuz var. Uygun musunuz?'), '🎯 Ölçüm: Uyum & gerçekçilik');
  assert.equal(etiket('You left KPMG in June. Why?'), '🎯 Testing: Loyalty & consistency');
});

test('Radar: etiket tek satır, en çok 5 kelime; modül yerel ve hızlı', () => {
  Object.values(RADAR.ETIKET).forEach(([tr, en]) => [tr, en].forEach((t) => { const k = t.split(' ').filter((w) => w !== '&'); assert.ok(k.length >= 2 && k.length <= 5 && t.length <= 30 && !/\n/.test(t), t); }));
  assert.doesNotMatch(src('renderer/radar.js').replace(/\/\*[\s\S]*?\*\//g, ''), /fetch|document|setTimeout|store\b|bridge|innerHTML|eval\(/);
  const l = ['KDV-2 nedir?', 'Neden ayrıldınız?', 'Bir müşteriniz kapanışta 191 hesabını yanlış kullanmış, hangi düzeltme kaydını yaparsınız?'];
  const t = performance.now();
  for (let i = 0; i < 3000; i++) RADAR.niyet(l[i % 3], D);
  assert.ok((performance.now() - t) / 3000 < 1, 'soru başına 1 ms altında');
});

test('Radar canlıda: önce Gemini isteği gider, rozet aynı anda cevabın hemen üstünde görünür; ek istek ve ek token yok', () => {
  const h = sirketli();
  h.run("globalThis.__n = RADAR.niyet; RADAR.niyet = (...a) => { copilot.send('radar-hesap'); return __n(...a); }");
  const q = 'Tek bir şirkette çalışmak istemez misiniz, danışmanlıkta sizi ne tutuyor?';
  h.run(`generateAnswer(${JSON.stringify(q)}, false)`);
  const sira = h.events.map((e) => e[0]).filter((x) => x === 'llm-start' || x === 'radar-hesap');
  assert.deepEqual(sira.slice(0, 2), ['llm-start', 'radar-hesap']);
  assert.equal(istekler(h).length, 1);
  assert.doesNotMatch(JSON.stringify(istekler(h)[0]), /🎯|Tuzak:|kalıcı mı/);
  const kart = h.run('answerBox').lastElementChild; // ilk kelime gelmeden kart ekrandadır
  const ad = kart.children.map((c) => c.className);
  assert.equal(kart.querySelector('.radar').textContent, '🎯 Tuzak: Danışmanlıkta kalıcı mı?');
  assert.equal(ad.indexOf('radar tuzak') + 1, ad.findIndex((x) => /\bqa-a\b/.test(x)), String(ad));
});

test('Radar: hazır cevapta da görünür; niyet yoksa ve rapor/ekran kartında rozet yok', () => {
  const h = sirketli();
  const rozet = (q, tur = 'instant') => h.run(`(showCard(${JSON.stringify(q)}, 'Cevap metni burada.', '${tur}').card.querySelector('.radar') || {}).textContent || ''`);
  assert.equal(rozet("KPMG'den neden ayrıldınız?"), '🎯 Ölçüm: Bağlılık & tutarlılık');
  assert.equal(rozet('Kendinizden bahseder misiniz?'), '');
  assert.equal(rozet("KPMG'den neden ayrıldınız?", 'screen'), '');
  sec(h, 'ABC Gıda A.Ş.');
  assert.equal(rozet('Danışmanlığa dönmek ister misiniz?'), '🎯 Tuzak: Şirket içinde kalıcı mı?');
});

/* ================= 2) Cümle Kurtarıcı ================= */
const ONERI = {
  sirket: 'Çoklu müşteri ve mevzuat derinliği için danışmanlık tarafında devam etmek istiyorum.',
  yillik: 'Yılda bir yapıldığı için işlem öncesi güncel mevzuattan hızlıca teyit ederim.'
};
test('Kurtarıcı: şirket tipi çelişkisi, istenen cümleyle', () => {
  ['Ben artık reel sektör istiyorum', 'Danışmanlık yerine tek şirkette çalışmak istiyorum', 'Ya danışmanlık yerine doğrudan mutfağı olan reel sektörlerde devam etmeyi daha doğru buluyorum', 'Reel sektöre geçmeyi düşünüyorum', 'Danışmanlıktan sıkıldım biraz']
    .forEach((t) => { const r = KUR.kontrol(t, D); assert.equal(r && r.id, 'sirket', t); assert.equal(r.oneri, ONERI.sirket); });
  assert.match(KUR.kontrol('I want to move to industry', D).oneri, /^I want to stay in advisory/);
  ['Danışmanlık tarafında kalmak istiyorum', 'Danışmanlığa geri dönmek istiyorum'].forEach((t) => assert.equal(uyari(t, R), 'sirket', t));
  assert.equal(uyari('Danışmanlığı bırakmak istiyorum'), 'sirket');
  assert.equal(uyari('Reel sektör istiyorum', R), '');
  assert.equal(uyari('Reel sektör istiyorum', { tur: '' }), '', 'şirket tipi bilinmiyorsa susar');
});

test('Kurtarıcı: özeleştiri; sık yapılan işte ve bilgi sorusunda "yılda bir" denmez', () => {
  ['Bunlar hep hafızamdan siliniyor', 'Bunu hep unutuyorum', 'Pek hatırlamıyorum açıkçası', 'Şu an tam hatırlayamadım', 'I always forget this one', "I don't remember the rule"].forEach((t) => assert.equal(uyari(t), 'ozelestiri', t));
  assert.equal(KUR.kontrol('Hafızamdan siliniyor', D).oneri, ONERI.yillik);
  assert.equal(KUR.kontrol('Pek hatırlamıyorum', { ...D, soru: 'FGK oranı kaç?' }).oneri, ONERI.yillik);
  assert.match(KUR.kontrol('Hep unutuyorum', { ...D, soru: 'KDV tevkifat oranı kaç?' }).oneri, /^Oranlar sık değiştiği için/);
  assert.match(KUR.kontrol('Pek hatırlamıyorum', { ...D, soru: 'Ekipte kaç kişiydiniz?' }).oneri, /^Net bilgiyi kayıtlarımdan/);
  ['Bir de şunu söylemeyi unuttum', 'I forgot to mention my Excel skills', 'Bunu hiç unutmam', 'Müşteriye eksik belgeyi hatırlatırım', 'O günü iyi hatırlıyorum'].forEach((t) => assert.equal(uyari(t), '', t));
});

const CELISKI = [
  ['Netsis kullandım', 'program'], ['Mikro ve Netsis programlarını da kullandım', 'program'], ['Netsis tecrübem var', 'program'], ['I used Mikro at my last job', 'program'], ['I have experience with Netsis', 'program'],
  ["KPMG'de bordro yaptım", 'bordro:kpmg'], ["KPMG'de bordro ve SGK işlerine bakıyordum", 'bordro:kpmg'], ["Bordroyu KPMG'de yapıyordum", 'bordro:kpmg'], ['I handled payroll at KPMG', 'bordro:kpmg'], ["Crowe'da bütün müşterilerin bordrosunu yaptım", 'bordro:tek'],
  ["KPMG'de iki yıl çalıştım", 'sure:kpmg'], ["Crowe'da iki yıl çalıştım", 'sure:crowe'], ["Satguru'da bir buçuk yıl, Crowe'da iki yıl, KPMG'de bir buçuk yıl çalıştım", 'sure:crowe'], ['I worked at KPMG for two years', 'sure:kpmg'], ['Toplam beş yıl tecrübem var', 'sure:toplam'], ['Altı yıldır muhasebe yapıyorum', 'sure:toplam'],
  ['Yaklaşık on kişilik bir ekiptik', 'ekip'], ["Crowe'da SAP kullandım", 'isyeri:SAP'], ["Logo'yu Crowe'da kullandım", 'isyeri:Logo'], ['TÜİK bildirimlerini ben hazırladım', 'bildirim'], ['Karşıt inceleme yaptım', 'bildirim:karsit'],
  ['SMMM stajımı yapıyorum', 'staj'], ["KPMG'den sonra Borusan'a geçtim", 'kpmg:borusan'], ["KPMG'de denetçiydim", 'kpmg:denetim'], ['e-Defteri ben hazırladım', 'edefter']
];
test('Kurtarıcı: kişisel kilit çelişkileri tek cümlelik düzeltmeyle yakalanır', () => {
  CELISKI.forEach(([t, id]) => { const r = KUR.kontrol(t, D); assert.ok(r && r.id.startsWith(id), `${t} → ${r && r.id}`); });
  assert.equal(KUR.kontrol('Netsis kullandım', D).oneri, 'Netsis kullanmadım; SAP, Logo Tiger, Orka ve Luca kullandım, hızla uyum sağlarım.');
  assert.equal(KUR.kontrol("KPMG'de bordro yaptım", D).oneri, "Bordroyu KPMG'de değil, Crowe'da bir e-ticaret perakende müşterisine yaptım.");
  assert.equal(KUR.kontrol('Yaklaşık on kişilik bir ekiptik', D).oneri, "Crowe'da yaklaşık elli kişiydik.");
});

test('Kurtarıcı: doğru, olumsuz ve başka konudaki cümlelerde susar', () => {
  ['Netsis kullanmadım', 'Mikro kullandım diyemem', 'Mikro yerine Orka kullandım', 'Mikro kullanan bir müşterimiz vardı, ben Orka kullandım', 'I have not used Mikro or Netsis', 'I used Orka and Luca, but not Mikro', 'Mikro ihracat kaydı yaptım',
    'KPMG bordrosundaydım, genel muhasebe yaptım', "KPMG'de bordro yapmadım, Crowe'da bir müşteriye yaptım", 'I did payroll at Crowe for one client',
    "KPMG'de bir buçuk yıl çalıştım", "KPMG'de 1,5 yıl çalıştım", "Bir buçuk yıl Satguru'da, bir yıl Crowe'da, bir buçuk yıl da KPMG'de çalıştım", "İki yıl önce Crowe'daydım", "KPMG'de iki yıllık kayıtları kontrol ettim", "Dört yıldır muhasebe yapıyorum en son KPMG'deydim", 'Toplam dört yıl tecrübem var',
    'İlanda beş yıl istiyorsunuz, benim dört yıl tecrübem var', 'Beş yıl burada çalışmayı planlıyorum', 'Belgeler beş yıl saklanır', 'Bir yıl bordro tecrübem var', 'Yani yaklaşık elli kişi vardı', "KPMG'de beş kişilik ekipteydim", 'Müşterinin yirmi beş çalışanı vardı',
    "Crowe'da Orka ve Luca kullandım, KPMG'de SAP kullandım", "Crowe'dan sonra SAP kullandım", 'TCMB kuru ile değerleme yaptım', 'TÜİK bildirimi hazırlamadım', 'SMMM stajım henüz başlamadı', 'Üniversitede zorunlu stajımı tamamladım', 'e-Defter sürecinde destek verdim',
    'Reel sektör istemiyorum, danışmanlıkta kalmak istiyorum', 'Reel sektörde de çalıştım ama danışmanlık istiyorum', "KPMG'de danışmanlık yerine genel muhasebe yapıyordum", 'I do not want to move to industry', 'Now I want to stay with one company for a long time.']
    .forEach((t) => assert.equal(uyari(t), '', t));
});

test('Kurtarıcı: yalnız muhasebe ekibi ya da başka işyeri soruluyorsa aday kendi rakamını söyleyebilir', () => {
  const t = 'Orada on kişiydik';
  assert.equal(KUR.kontrol(t, { ...D, soru: 'Crowe\'da kaç kişiydiniz?' }).id, 'ekip');
  ['Outsource muhasebe tarafında da mı bu kadar kalabalıktınız?', 'KPMG\'de kaç kişilik bir ekiptiniz?', 'How big was your accounting team?'].forEach((soru) => assert.equal(uyari(t, { ...D, soru }), '', soru));
  assert.equal(uyari('Muhasebe ekibinde altı kişiydik'), '');
});

test('Kurtarıcı: uygulamanın kendi hazır cevapları ve önerileri çubuğu tetiklemez', () => {
  const l = [...KAV.LISTE.flatMap((x) => [x.cevap, x.kisa]), ...Object.values(KAV.EN).map((x) => x.cevap), ...KIM.GECMIS.flatMap((x) => [x.cevap, x.cevapEn])];
  Object.values(require('../renderer/hazir')).forEach((v) => { if (Array.isArray(v)) v.forEach((x) => l.push(x && x.cevap, x && x.cevapTr)); });
  const dolu = l.filter((x) => typeof x === 'string' && x);
  assert.ok(dolu.length > 120, String(dolu.length));
  dolu.forEach((t) => ['danisman', ''].forEach((tur) => { const r = KUR.kontrol(t, { tur }); assert.equal(r, null, `${r && r.id}: ${r && r.soz}`); }));
  // Öneriler: tek cümle, tek satır, kendisi risk üretmez
  const o = [...CELISKI.map(([t]) => KUR.kontrol(t, D)), KUR.kontrol('Reel sektör istiyorum', D), KUR.kontrol('I want to move to industry', D), KUR.kontrol('Hep unutuyorum', D), KUR.kontrol('I always forget it', { ...D, soru: 'What is the VAT rate?' })];
  o.forEach((r) => { assert.ok(r.oneri.length <= 86 && !/\n/.test(r.oneri) && /\.$/.test(r.oneri), r.oneri); assert.equal(KUR.kontrol(r.oneri, D), null, r.oneri); });
});

test('Kurtarıcı izleyici: kesin metinde hemen, ara metinde iki kez üst üste; 15 sn tekrar yok; bölünmüş cümle birleşir', () => {
  const z = KUR.izleyici(); const t = 'Danışmanlık yerine reel sektör istiyorum'; const at = (simdi) => ({ ...D, simdi });
  assert.equal(z.aday(t, false, at(0)), null, 'tek ara metin yetmez');
  assert.equal(z.aday(`${t} yani`, false, at(200)).id, 'sirket');
  assert.equal(z.aday(`${t}.`, true, at(900)), null, 'kesin metin aynı uyarıyı yinelemez');
  assert.equal(z.aday(`${t}.`, true, at(15100)), null);
  assert.equal(z.aday('Hep unutuyorum.', true, at(15100)).id, 'ozelestiri', 'başka uyarı beklemez');
  assert.equal(z.aday(`${t}.`, true, at(15300)).id, 'sirket', '15 sn sonra yeniden');
  const y = KUR.izleyici();
  assert.equal(y.aday("KPMG'de", true, at(0)), null);
  assert.equal(y.aday('bordro yaptım', true, at(1500)).id, 'bordro:kpmg');
  const x = KUR.izleyici();
  x.aday("KPMG'de çalıştım.", true, at(0));
  assert.equal(x.aday('bordro yaptım', true, at(1500)), null, 'biten cümle sonrakine bağlanmaz');
  assert.equal(z.kayitlar().length, 3);
  z.sifirla();
  assert.equal(z.kayitlar().length, 0);
  assert.equal(z.aday(`${t}.`, true, at(15400)).id, 'sirket');
});

const adayDer = (h, t, kesin = true) => h.run(`handleCandidateResult({is_final:${kesin}}, ${JSON.stringify(t)})`);
const cubukAcik = (h) => h.element('kurtarma').classList.contains('acik');
test('Kurtarma çubuğu: Çift modda 8 sn görünür, tek tıkla kapanır, 15 sn yinelenmez; model çağrısı yok', () => {
  const h = sirketli();
  h.element('audioSource').value = 'both';
  h.run("showCard('Tekrar reel sektöre döner misiniz?', 'Danışmanlıkta kalmak istiyorum.')");
  const kart = h.run('answerBox').lastElementChild; const once = kart.textContent; const istek = istekler(h).length;
  adayDer(h, 'Danışmanlık yerine reel sektör istiyorum.');
  assert.ok(cubukAcik(h));
  assert.equal(h.element('kurtarma').textContent, `Toparla: ${ONERI.sirket}`);
  assert.equal(h.run('answerBox').lastElementChild, kart); assert.equal(kart.textContent, once);
  h.advance(7900); assert.ok(cubukAcik(h)); h.advance(200); assert.ok(!cubukAcik(h), '8 sn sonra kapanır');
  adayDer(h, 'Danışmanlık yerine reel sektör istiyorum.'); assert.ok(!cubukAcik(h), '15 sn dolmadı');
  h.advance(7500);
  adayDer(h, 'Danışmanlık yerine reel sektör istiyorum.'); assert.ok(cubukAcik(h));
  h.element('kurtarma').onclick(); assert.ok(!cubukAcik(h));
  assert.equal(istekler(h).length, istek);
});

test('Kurtarma çubuğu: tek mikrofonda ve sistem sesinde kapalı; hoparlörden sızan görüşmeci sesi uyarı üretmez', () => {
  for (const kaynak of ['mic', 'system']) {
    const h = sirketli(); h.element('audioSource').value = kaynak;
    adayDer(h, 'Danışmanlık yerine reel sektör istiyorum.');
    assert.ok(!cubukAcik(h), kaynak);
  }
  const h = sirketli(); h.element('audioSource').value = 'both';
  h.run("rememberFinal('interviewer', 'Danışmanlık yerine reel sektör istiyorum diyen çok aday oluyor')");
  adayDer(h, 'Danışmanlık yerine reel sektör istiyorum diyen çok aday oluyor');
  assert.ok(!cubukAcik(h), 'yankı');
});

test('Kurtarma çubuğu: şirket değişince kapanır ve kayıt silinir; kayıt diske yazılmaz', () => {
  const h = sirketli(); h.element('audioSource').value = 'both';
  adayDer(h, 'Netsis kullandım.');
  assert.equal(h.run('kurtariciKayitlari().length'), 1);
  assert.doesNotMatch(JSON.stringify(h.db), /hızla uyum sağlarım/);
  sec(h, 'ABC Gıda A.Ş.');
  assert.ok(!cubukAcik(h));
  assert.equal(h.run('kurtariciKayitlari().length'), 0);
});

test('Kişisel kilit: "1,5 yıl" artık "5 yıl" sanılıp doğru cümle silinmez; 4,5 ve 5 yıl yine düzeltilir', () => {
  for (const t of ["KPMG'de 1,5 yıl çalıştım.", "Satguru'da 1.5 yıl muhasebe deneyimim oldu."]) assert.deepEqual(KIM.temizle(t, null, { soru: "KPMG'de ne kadar çalıştınız?" }), { metin: t, ihlaller: [] });
  for (const t of ['Toplam 4,5 yıl deneyimim var.', 'Toplam 5 yıl deneyimim var.']) assert.deepEqual(KIM.temizle(t, null, { soru: 'Kaç yıl deneyiminiz var?' }).ihlaller, ['sure']);
});

/* ================= 3) Göz Teması ================= */
// Windows davranışı: en küçük boyutun altına inilmez; farklı ölçekli monitöre ilk geçişte boyut bozulabilir
function pencere(h, { bounds = { x: 1407, y: 33, width: 471, height: 655 }, monitorler = [{ x: 0, y: 0, width: 1920, height: 1040 }], imlec = { x: 900, y: 500 }, dpi = false } = {}) {
  const w = { b: { ...bounds }, min: [320, 240], koruma: [], ust: [], gorunur: true, giden: [], olay: {}, oynak: dpi };
  const ekranlar = monitorler.map((a) => ({ workArea: a, bounds: a }));
  const icinde = (p) => ekranlar.find(({ workArea: a }) => p.x >= a.x && p.x < a.x + a.width && p.y >= a.y && p.y < a.y + a.height) || ekranlar[0];
  Object.assign(h.electron.screen, { getAllDisplays: () => ekranlar, getCursorScreenPoint: () => imlec, getDisplayNearestPoint: icinde, getDisplayMatching: (b) => icinde({ x: b.x + b.width / 2, y: b.y + b.height / 2 }) });
  const wc = { isDestroyed: () => false, send: (...a) => w.giden.push(a) };
  Object.assign(w, { webContents: wc, isDestroyed: () => false, isMinimized: () => false, isVisible: () => w.gorunur, showInactive: () => { w.gorunur = true; }, getBounds: () => ({ ...w.b }),
    setMinimumSize: (x, y) => { w.min = [x, y]; }, setResizable: (v) => { w.boyutlanir = v; }, setContentProtection: (v) => w.koruma.push(v), setAlwaysOnTop: (...a) => w.ust.push(a), on: (k, f) => { w.olay[k] = f; },
    setBounds: (b) => { const ilk = w.oynak; w.oynak = false; w.b = { ...b, width: Math.max(b.width, w.min[0]) + (ilk ? 37 : 0), height: Math.max(b.height, w.min[1]) }; if (w.olay.moved) w.olay.moved(); } });
  h.run('(w) => { win = w; }')(w);
  return w;
}
test('Göz Teması: alt ortada 640×120, koruma ve üstte kalma aynen; kapanınca konum ve boyut birebir döner', () => {
  const h = main(); const w = pencere(h); const once = w.getBounds();
  h.run('isContentProtected = true; gozModuDegistir()');
  assert.deepEqual(w.b, { x: 640, y: 1040 - 120 - 8, width: 640, height: 120 }); // çalışma alanının (görev çubuğunun) 8 px üstü
  assert.deepEqual([w.koruma.at(-1), w.ust.at(-1)], [true, [true, 'screen-saver']]);
  assert.deepEqual(w.giden.at(-1), ['goz-modu-changed', true]);
  assert.deepEqual({ ...h.run('readDB().windowBounds') }, once, 'şeritteyken kapanırsa sonraki açılış normal boyutta');
  h.run('gozModuDegistir()');
  assert.deepEqual(w.b, once);
  assert.deepEqual(w.min, [320, 240]);
  assert.deepEqual(w.giden.at(-1), ['goz-modu-changed', false]);
});

test('Göz Teması: ekran paylaşımı koruması kullanıcı ne seçtiyse öyle kalır; gizli pencere kısayolla görünür', () => {
  const h = main(); const w = pencere(h); w.gorunur = false;
  h.run('isContentProtected = false; gozModuDegistir()');
  assert.ok(w.koruma.every((v) => v === false));
  assert.ok(w.gorunur);
  w.gorunur = false; h.run('gozModuDegistir()'); // şerit gizlenmişse ilk basış şeridi gösterir, ikincisi kapatır
  assert.deepEqual([w.gorunur, w.b.height], [true, 120]);
  h.run('gozModuDegistir()'); assert.equal(w.b.height, 655);
});

test('Göz Teması: imlecin olduğu monitör kullanılır; kısmen ekran dışındaki pencere de birebir döner; DPI bozulması düzeltilir', () => {
  const iki = [{ x: 0, y: 0, width: 1920, height: 1040 }, { x: 1920, y: 40, width: 1536, height: 824 }];
  const h = main(); const w = pencere(h, { bounds: { x: -73, y: 411, width: 517, height: 701 }, monitorler: iki, imlec: { x: 2500, y: 300 } });
  h.run('gozModuDegistir()');
  assert.deepEqual(w.b, { x: 1920 + 448, y: 40 + 824 - 120 - 8, width: 640, height: 120 });
  w.oynak = true; // dönüşte ilk setBounds eski ölçekle uygulanır
  h.run('gozModuDegistir()');
  assert.deepEqual(w.b, { x: -73, y: 411, width: 517, height: 701 });
});

test('Göz Teması: monitör çıkarılırsa pencere görünür alana döner; şeritteyken kamera modu ve konum kaydı karışmaz', () => {
  const h = main(); const w = pencere(h, { bounds: { x: 2100, y: 100, width: 460, height: 620 }, monitorler: [{ x: 0, y: 0, width: 1920, height: 1040 }, { x: 1920, y: 0, width: 1920, height: 1040 }] });
  h.run('gozModuDegistir()');
  h.ipc['toggle-cam-mode']({ sender: w.webContents });
  assert.deepEqual([w.b.width, w.b.height, h.run('isCamMode')], [640, 120, false]);
  h.run('rememberNormalBounds()');
  assert.equal(h.run('readDB().windowBounds').x, 2100);
  const kalan = [{ workArea: { x: 0, y: 0, width: 1920, height: 1040 } }];
  h.electron.screen.getAllDisplays = () => kalan; h.electron.screen.getPrimaryDisplay = () => kalan[0]; h.electron.screen.getDisplayMatching = () => kalan[0];
  h.run('ensureOnScreen()'); assert.deepEqual([w.b.y, w.b.height], [912, 120]);
  h.run('gozModuDegistir()');
  assert.ok(w.b.x >= 0 && w.b.x + w.b.width <= 1920 && w.b.height >= 240, JSON.stringify(w.b));
});

// createWindow'un kaydettiği gerçek olay dinleyicileriyle; fare sürüklemesi Windows'taki sırayla: will-move → taşıma → moved
function suruklenen(h, ayar) {
  h.run('setTimeout = (f) => { f(); return 1; }'); pencere(h, ayar); h.run('createWindow()'); const kaynak = h.run('win'); const w = pencere(h, ayar);
  kaynak.eventNames().forEach((k) => { w.olay[k] = (...a) => kaynak.emit(k, ...a); });
  const dene = (olay) => { let izin = true; w.olay[olay]({ preventDefault: () => { izin = false; } }, {}); return izin; };
  w.surukle = (x, y) => { const izin = dene('will-move'); if (izin) { w.b = { ...w.b, x, y }; w.olay.moved(); } return izin; };
  w.boyutla = () => dene('will-resize');
  return w;
}
const ALT_ORTA = { x: 640, y: 912, width: 640, height: 120 };
test('Göz Teması: şerit fareyle istenen yere taşınır, boyutu değişmez; taşınan yer kaydedilmez, her açılış yine alt ortadadır', () => {
  const h = main(); const w = suruklenen(h); const once = w.getBounds();
  h.run('gozModuDegistir()'); assert.deepEqual(w.b, ALT_ORTA);
  assert.equal(w.surukle(100, 200), true, 'sürükleme engellenmez'); assert.deepEqual(w.b, { ...ALT_ORTA, x: 100, y: 200 });
  assert.deepEqual([w.boyutlanir, w.boyutla()], [false, false], 'kenardan boyutlandırma kapalıdır, tutamacı kapatmaz');
  assert.deepEqual({ ...h.run('readDB().windowBounds') }, once, 'taşınan yer kayda girmez');
  h.run('gozModuDegistir()'); assert.deepEqual(w.b, once); assert.deepEqual([w.boyutlanir, w.min], [true, [320, 240]]);
  h.run('gozModuDegistir()'); assert.deepEqual(w.b, ALT_ORTA, 'kapatıp açınca sıfırlanır');
  w.surukle(5, 5); h.run('flushSync(true)');
  // Uygulama şerit taşınmışken kapandı: yeniden açılışta pencere normal yerinde, şerit yine alt ortada
  const h2 = main(Object.fromEntries(h.docs)); assert.deepEqual({ ...h2.run('readDB().windowBounds') }, once); assert.equal(h2.run('gozOnce'), null);
  const w2 = suruklenen(h2, { bounds: once }); h2.run('gozModuDegistir()'); assert.deepEqual(w2.b, ALT_ORTA);
  assert.match(src('index.js'), /movable: true/); assert.doesNotMatch(src('index.js'), /setMovable/);
});

test('Göz Teması: ekran düzeni değişince elle taşınan şerit yerinde kalır (taşarsa içeri alınır), taşınmayan yeni alt ortaya oturur', () => {
  const h = main(); const w = suruklenen(h); h.run('gozModuDegistir()');
  const ekran = (width, height) => { const l = [{ workArea: { x: 0, y: 0, width, height } }]; h.electron.screen.getAllDisplays = () => l; h.electron.screen.getPrimaryDisplay = () => l[0]; h.electron.screen.getDisplayMatching = () => l[0]; h.run('ensureOnScreen()'); };
  ekran(1920, 1000); assert.deepEqual(w.b, { ...ALT_ORTA, y: 872 }, 'görev çubuğu büyüdü');
  w.surukle(100, 200); ekran(1920, 1040); assert.deepEqual(w.b, { ...ALT_ORTA, x: 100, y: 200 });
  w.surukle(1700, 990); ekran(1366, 728); assert.ok(w.b.x + w.b.width <= 1366 && w.b.y + w.b.height <= 728 && w.b.height === 120, JSON.stringify(w.b));
});

test('Göz Teması tutamacı: üst satır ve sol kenar sürükler; cevap, kurtarma cümlesi, uyarı ve düğmeler sürüklemez. PWA şeridi altta', () => {
  const html = src('index.html'); const kural = (s) => (html.match(new RegExp(`^\\s*${s.replace(/[.#]/g, '\\$&')} \\{([^}]*)\\}`, 'm')) || [])[1] || '';
  assert.match(kural('.goz .popup'), /-webkit-app-region: drag/); assert.match(kural('.goz .popup::before'), /left: 3px/);
  assert.match(kural('.goz #answerBox, .goz #kurtarma, .goz #toastBar, .goz #gozKenar button'), /-webkit-app-region: no-drag/); assert.match(kural('.goz #answerBox'), /margin: 22px 0 0/);
  const css = src('pwa/mobil.css').split('\n').find((x) => x.startsWith('.pwa.goz .popup {')); assert.match(css, /position: fixed;.*top: auto; bottom: 0;/); assert.match(css, /safe-area-inset-bottom/); assert.doesNotMatch(css, /top: 0/);
});

test('Göz Teması kanalı: yalnız ana pencereden kabul edilir, beyaz listededir; G = Göz Teması, R = Ekran Rehberi', () => {
  const h = main(); const w = pencere(h); const once = w.getBounds();
  h.ipc['goz-modu']({ sender: { baska: true } }); assert.deepEqual(w.b, once);
  h.ipc['goz-modu']({ sender: w.webContents }); assert.equal(w.b.height, 120);
  const pre = src('preload.js');
  assert.match(pre, /const SEND = new Set\(\[[^\]]*'goz-modu'/); assert.match(pre, /const RECEIVE = new Set\(\[[^\]]*'goz-modu-changed'/);
  assert.match(pre, /exposeInMainWorld\('electronAPI', \{ pencere: true \}\)/);
  const m = src('index.js');
  assert.ok(m.includes("safeRegister('CommandOrControl+Shift+G', gozModuDegistir)") && m.includes("safeRegister('CommandOrControl+Shift+R', rehberAc)"));
  const acc = [...m.matchAll(/safeRegister\('([^']+)'/g)].map((x) => x[1]); assert.equal(new Set(acc).size, acc.length, 'kısayol çakışması yok');
});

test('Göz Teması arayüzü: PWA\'da (window.electronAPI yok) pencere kanalı kullanılmaz, yalnız görünüm değişir', () => {
  const h = sirketli();
  assert.equal(h.run('typeof window.electronAPI'), 'undefined');
  const kokEl = h.run('document.documentElement');
  h.element('gozBtn').onclick(); assert.ok(kokEl.classList.contains('goz'));
  h.element('gozNormalBtn').onclick(); assert.ok(!kokEl.classList.contains('goz'));
  assert.equal(h.events.filter((e) => e[0] === 'goz-modu').length, 0);
});

test('Göz Teması arayüzü: masaüstünde düğme ana sürece sorar, görünüm ancak onay gelince değişir', () => {
  const { run, events, handlers, element } = masaustu();
  const kokEl = run('document.documentElement');
  element('gozBtn').onclick();
  assert.deepEqual(events.filter((e) => e[0] === 'goz-modu').length, 1);
  assert.ok(!kokEl.classList.contains('goz'));
  handlers['goz-modu-changed'](true); assert.ok(kokEl.classList.contains('goz') && element('gozBtn').classList.contains('auto-on'));
  handlers['goz-modu-changed'](false); assert.ok(!kokEl.classList.contains('goz'));
});
// gozmodu.js, preload'un yaptığı gibi electronAPI varken yeniden çalıştırılır
function masaustu() {
  const h = renderer({ jdProfiles: { NAZALI: 'x' } });
  h.run('window.electronAPI = { pencere: true }');
  new (require('node:vm').Script)(src('renderer/gozmodu.js')).runInContext(h.context);
  return h;
}

test('Göz Teması görünümü: şeritte yalnız rozet, cevap, kurtarma cümlesi ve 2 düğme kalır; Dinle düğmesi asıl düğmeye bağlıdır', () => {
  const h = src('index.html');
  assert.equal((h.slice(h.indexOf('id="gozKenar"'), h.indexOf('</div>', h.indexOf('id="gozKenar"'))).match(/<button/g) || []).length, 2);
  assert.match(h, /\.goz \.popup > :not\(#answerBox\):not\(#kurtarmaYuva\):not\(#gozKenar\):not\(#toastBar\) \{ display: none !important; \}/);
  assert.match(h, /\.goz \.qa-card > :not\(\.radar\):not\(\.qa-a\):not\(\.kopru\), \.goz \.kopru\.sonuk \{ display: none !important; \}/);
  assert.match(h, /\.goz #answerBox > \.qa-card:not\(:last-child\) \{ display: none; \}/);
  assert.match(h, /id="gozBtn"[^>]*Ctrl\+Shift\+G[^>]*>Göz Teması</);
  assert.ok(!/<script(?![^>]*src=)|\son\w+="/.test(h), 'satır içi betik yok');
  const r = sirketli(); let n = 0; r.element('listenBtn').click = () => { n++; };
  r.element('gozDinleBtn').onclick(); assert.equal(n, 1);
});

/* ================= 4) 2. Tur raporu ================= */
const T0 = Date.UTC(2026, 6, 7);
const GECMIS = [
  { q: 'Eski görüşmenin sorusu nedir?', a: 'eski cevap', spoken: 'Netsis kullandım.', ts: T0 - 5 * 3600e3 },
  { q: 'Kendinizden bahseder misiniz?', a: 'Merhaba, ben Ahmet.', spoken: 'Merhabalar. Dört yıldır muhasebe yapıyorum.', ts: T0 },
  { q: 'Tekrar reel sektöre dönüş düşünüyor musunuz?', a: 'Danışmanlıkta kalmak istiyorum.', spoken: 'Ya danışmanlık yerine doğrudan reel sektörlerde devam etmeyi istiyorum. Kapanışta dosyalar çok yoğundu, bazen fişleri geç girdim.', ts: T0 + 60e3 },
  { q: 'Örtülü sermaye nedir?', a: 'Ortaktan alınan borçla ilgilidir.', spoken: 'Hep unutuyorum bunu.', ts: T0 + 120e3, mevzuat: ['diger_hesap_vergiler:parts:ortulu_sermaye'] }
];
const CTX = { sirket: 'NAZALI', tur: 'danisman', en: false };
test('2. Tur: yalnız son görüşme alınır; aday konuşması sorusuna bağlanır; sonraki tek deneme sorusu raporu bozmaz', () => {
  const l = TUR2.sonGorusme([...GECMIS, { type: 'candidate', spoken: 'Bir de Excel kullanıyorum.', ts: T0 + 130e3 }, { q: 'deneme', a: 'x', ts: T0 + 9 * 3600e3 }]);
  assert.deepEqual(l.map((x) => x.soru), GECMIS.slice(1).map((x) => x.q));
  assert.match(l[2].sen, /Hep unutuyorum bunu\. Bir de Excel/);
  assert.deepEqual(TUR2.sonGorusme([]), []);
});

test('2. Tur yerel rapor: riskler gerçek sözden, en çok 3 madde; takip soruları ve şablon mesaj hazır', () => {
  const l = TUR2.sonGorusme(GECMIS); const r = TUR2.yerel(l, CTX);
  assert.deepEqual(r.riskler.map((x) => x.id), ['sirket', 'ozelestiri']);
  const sozler = l.map((x) => x.sen).join(' ');
  r.riskler.forEach((x) => assert.ok(sozler.includes(x.alinti), x.alinti));
  assert.equal(r.riskler[0].hamle, ONERI.sirket);
  assert.equal(r.sorular.length, 3); r.sorular.forEach((x) => assert.ok(x.soru.endsWith('?') && x.cevap.length > 10, JSON.stringify(x)));
  assert.match(r.mesaj, /NAZALI ekibini/); assert.match(r.mesaj, /örtülü sermaye/); assert.match(r.mesaj, /\[Adınız\]$/);
  // Eski sürümden kalan, kilitle çelişen öneri rapora taşınmaz; kapanış sorusu takip sorusu sayılmaz
  const eski = TUR2.yerel(TUR2.sonGorusme([{ q: 'Hiç poduro yaptın mı?', a: "Crowe'da bir müşteriye bordro yaptım. KPMG'de de bordro süreçlerine destek verdim.", ts: 1 }, { q: 'Yoğun dönemde nasıl çalışırsınız?', a: 'Takvim tutarım.', ts: 2 }, { q: 'Bunlara istinaden bir sorunuz var mıdır?', a: 'Hayır, sorum yok.', ts: 3 }]), CTX);
  assert.deepEqual(eski.sorular, [{ soru: 'Hiç bordro yaptın mı?', cevap: "Crowe'da bir müşteriye bordro yaptım." }, { soru: 'Yoğun dönemde nasıl çalışırsınız?', cevap: 'Takvim tutarım.' }]);
  const cok = TUR2.yerel([{ soru: 'x', sen: "Netsis kullandım. KPMG'de bordro yaptım. Toplam altı yıl tecrübem var. Crowe'da on kişiydik. Hep unutuyorum.", onerilen: '', mevzuat: [], ts: 1 }], CTX);
  assert.deepEqual(cok.riskler.map((x) => x.id.split(':')[0]), ['program', 'bordro', 'sure']);
  assert.match(TUR2.yerel(l, { ...CTX, en: true }).mesaj, /^Hello,/);
});

test('2. Tur model çıktısı: uydurma alıntı atılır, gerçek söz birebir yazılır, eksik bölüm yerelden dolar', () => {
  const l = TUR2.sonGorusme(GECMIS); const y = TUR2.yerel(l, CTX);
  const m = TUR2.ayristir([
    'RISK|dosyalar çok yoğundu bazen fişleri geç girdim|Düzensizlik izlenimi|Yoğun dönemde fişleri gün içinde giriyorum.',
    'RİSK|yöneticimle kavga ettim diye anlatmıştım|uydurma|Bu madde görünmemeli.',
    '- SORU|FGK nedir?|Yabancı kaynak öz sermayeyi aşınca devreye girer.', 'SORU|Netsis bilir misiniz?|Evet, Netsis kullandım.',
    'MESAJ|Merhaba, bugün zaman ayırdığınız için teşekkür ederim.', 'Ekibinizle çalışmayı çok isterim. [Adınız]'].join('\n'), l);
  assert.deepEqual(m.riskler.map((x) => x.alinti), ['Kapanışta dosyalar çok yoğundu, bazen fişleri geç girdim.']);
  const r = TUR2.birlestir(y, m, CTX);
  assert.equal(r.riskler.length, 3); assert.equal(r.riskler[2].hamle, 'Yoğun dönemde fişleri gün içinde giriyorum.');
  assert.equal(r.sorular.length, 3); assert.equal(r.sorular[0].soru, 'FGK nedir?');
  assert.ok(!r.sorular.some((x) => /Netsis kullandım/.test(x.cevap)), 'kilitle çelişen cevap girmez');
  assert.match(r.mesaj, /^Merhaba, bugün[\s\S]*\nEkibinizle/);
  const bos = TUR2.birlestir(y, TUR2.ayristir('Üzgünüm, yardımcı olamam.', l), CTX);
  assert.deepEqual([bos.riskler.length, bos.sorular.length, bos.mesaj], [y.riskler.length, 3, y.mesaj]);
  const sinir = TUR2.birlestir({ ...y, riskler: [1, 2, 3].map((i) => ({ id: `x${i}`, alinti: `söz ${i}`, neden: '', hamle: '' })) }, m, CTX);
  assert.equal(sinir.riskler.length, 3, 'en çok 3 risk');
});

test('2. Tur: hazır/kilitli cevap modelin cevabından üstündür; mevzuat hatası taşıyan cevap girmez', () => {
  const l = TUR2.sonGorusme(GECMIS); const y = TUR2.yerel(l, CTX);
  const m = { riskler: [], mesaj: '', sorular: [{ soru: 'Bordro yaptınız mı?', cevap: 'Evet, her yerde yaptım.' }, { soru: 'KDV-2 ne zaman verilir?', cevap: 'Ayın 28\'inde verilir.' }] };
  const r = TUR2.birlestir(y, m, { ...CTX, cevapBul: (q) => (/Bordro/.test(q) ? 'Bordroyu Crowe\'da bir müşteriye yaptım.' : ''), muh: { selectAccountingContext: () => [{ spec: 'kdv2' }], findForbidden: (t) => (/28/.test(t) ? [{ label: 'KDV-2 günü' }] : []) } });
  assert.equal(r.sorular[0].cevap, 'Bordroyu Crowe\'da bir müşteriye yaptım.');
  assert.ok(!r.sorular.some((x) => /28/.test(x.cevap)));
});

const raporKarti = (h) => h.run('answerBox').lastElementChild;
const dugmesi = (k, ad) => k.querySelector('.card-actions').children.find((b) => b.textContent === ad);
const gorusmeli = (ek) => { const h = sirketli(ek); h.run(`sessionHistory.push(...${JSON.stringify(GECMIS.slice(1))})`); return h; };
test('2. Tur düğmesi: anahtar yoksa ya da çevrimdışıysa istek gitmez, yerel rapor çıkar', async () => {
  for (const kur of [() => gorusmeli({ gmKey: '' }), () => { const h = gorusmeli(); h.context.navigator.onLine = false; return h; }]) {
    const h = kur(); await h.element('tur2Btn').onclick();
    const t = raporKarti(h).textContent;
    assert.equal(istekler(h).length, 0);
    assert.match(t, /Yerel rapor/); assert.match(t, /Riskli anlar/); assert.match(t, /reel sektörlerde devam etmeyi istiyorum/); assert.match(t, /takip soruları/); assert.match(t, /Teşekkür \/ takip mesajı/);
    assert.equal(h.element('tur2Btn').disabled, false);
  }
  const bos = sirketli(); bos.element('tur2Btn').onclick(); assert.match(bos.element('toastBar').textContent, /görüşme kaydı yok/);
});

test('2. Tur düğmesi: yalnız basılınca tek Helium isteği; tam görüşme hafızası ve anahtar isteme girmez; Kopyala ve TXT çalışır', async () => {
  const h = gorusmeli(); h.run("gorusmeyeEkle('interviewer', 'RAM HAFIZASI GİZLİ CÜMLE burada geçti')");
  assert.equal(istekler(h).length, 0);
  h.element('tur2Btn').onclick(); await tik();
  assert.equal(istekler(h).length, 1);
  const [, id, req] = istekler(h)[0]; const govde = JSON.parse(req.body);
  assert.match(req.url, /models\/gemini-helium:/);
  assert.match(req.body, /Tekrar reel sektöre dönüş/); assert.doesNotMatch(req.body, /gm-gizli-anahtar|RAM HAFIZASI|Eski görüşmenin/);
  assert.equal(govde.contents.length, 1);
  assert.match(src('renderer/tur2.js'), /maxOutputTokens: 1024/);
  await yanitla(h, id, 'SORU|Danışmanlıkta uzun süre kalır mısınız?|Evet, uzun vadeli düşünüyorum.\nMESAJ|Merhaba, zaman ayırdığınız için teşekkür ederim. Görüşmemiz benim için çok verimliydi. [Adınız]');
  const k = raporKarti(h); assert.match(k.textContent, /Helium/); assert.match(k.textContent, /Danışmanlıkta uzun süre kalır mısınız\?/); assert.match(k.textContent, /çok verimliydi/);
  dugmesi(k, 'Kopyala').onclick(); const pano = h.events.filter((e) => e[0] === 'clipboard-write').at(-1)[1];
  assert.match(pano, /2\. TUR KARŞI HAMLE · NAZALI/); assert.match(pano, /3\) TEŞEKKÜR/);
  const cagri = []; h.bridge.invoke = async (...a) => { cagri.push(a); return 'CopilotPRO_2Tur_x.txt'; };
  await dugmesi(k, 'TXT İndir').onclick();
  assert.deepEqual([cagri[0][0], cagri[0][2]], ['export-log', '2tur']); assert.equal(cagri[0][1], pano);
  assert.equal(h.run('sessionHistory.length'), 3, 'rapor görüşme geçmişine yazılmaz');
});

test('2. Tur düğmesi: canlı soru gelince rapor isteği bırakılır, cevap bitince yeniden denenir', async () => {
  const h = gorusmeli();
  h.element('tur2Btn').onclick(); await tik();
  const ilk = istekler(h)[0][1];
  h.run("generateAnswer('Banka mutabakatını hangi sıklıkla yaparsınız ve farkı nasıl kapatırsınız?', false)");
  await tik();
  assert.ok(h.events.some((e) => e[0] === 'llm-abort' && e[1] === ilk), 'rapor isteği iptal');
  const canli = istekler(h)[1]; assert.match(canli[2].body, /mutabakat/);
  for (let i = 0; i < 6; i++) { h.advance(600); await tik(); }
  assert.equal(istekler(h).length, 2, 'canlı cevap sürerken rapor istemez');
  await yanitla(h, canli[1], 'Banka mutabakatını haftalık yaparım. Farkı aynı gün kapatırım.');
  for (let i = 0; i < 8 && istekler(h).length < 3; i++) { h.advance(700); await tik(); }
  const son = istekler(h).at(-1); assert.match(son[2].body, /SORU\|/);
  await yanitla(h, son[1], 'SORU|Danışmanlıkta uzun süre kalır mısınız?|Evet, uzun vadeli düşünüyorum.');
  assert.match(h.run("[...answerBox.children].map((c) => c.textContent).join(' ')"), /Danışmanlıkta uzun süre kalır mısınız\?/);
});

test('2. Tur düğmesi: şirket değişirse rapor yazılmaz; model hatasında yerel rapor kalır', async () => {
  const h = gorusmeli(); h.element('tur2Btn').onclick(); await tik(); sec(h, 'ABC Gıda A.Ş.');
  for (let i = 0; i < 6; i++) { h.advance(1500); await tik(); }
  assert.doesNotMatch(h.run('answerBox').textContent, /Riskli anlar/); assert.equal(h.element('tur2Btn').disabled, false);
  const g = gorusmeli(); g.element('tur2Btn').onclick(); await tik();
  g.handlers['llm-event'](istekler(g)[0][1], { t: 'head', status: 400 }); g.handlers['llm-event'](istekler(g)[0][1], { t: 'end' });
  for (let i = 0; i < 8; i++) { await tik(); g.advance(500); }
  assert.match(raporKarti(g).textContent, /Yerel rapor \(/); assert.match(raporKarti(g).textContent, /Riskli anlar/);
});

test('TXT dosya adı sabit listeden gelir; anahtar metinden maskelenir', async () => {
  const h = main({ 'database.json': '{"gmKey":"AIza-ornek-123456"}' });
  await h.run('migrateSecrets()');
  await h.ipc['export-log']({}, 'metin AIza-ornek-123456', '../../kotu');
  await h.ipc['export-log']({}, 'metin', '2tur');
  const [a, b] = h.calls.slice(-2);
  assert.match(path.basename(a[0]), /^CopilotPRO_Mulakat_[\d_-]+\.txt$/); assert.doesNotMatch(a[1], /AIza/);
  assert.match(path.basename(b[0]), /^CopilotPRO_2Tur_[\d_-]+\.txt$/);
});

/* ================= Bütünlük ================= */
test('Yeni dosyalar: index.html sırası, PWA çıktısı ve güvenlik kuralları', () => {
  const { build, scriptList } = require('../scripts/build-pwa.js');
  const l = scriptList(src('index.html')); const s = (f) => l.indexOf(`renderer/${f}.js`);
  assert.ok(s('kavram') < s('radar') && s('kimlik') < s('kurtarici') && s('radar') < s('app') && s('kurtarici') < s('app') && s('app') < s('tur2') && s('sorularim') < s('tur2') && s('tur2') < s('gozmodu') && s('gozmodu') < s('yedek'));
  const out = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'pro-pwa-'));
  const r = build({ out: path.join(out, 'dist-pwa') });
  ['radar', 'kurtarici', 'tur2', 'gozmodu'].forEach((f) => {
    assert.ok(r.files.includes(`renderer/${f}.js`), f);
    assert.doesNotMatch(src(`renderer/${f}.js`), /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function/);
  });
  fs.rmSync(out, { recursive: true, force: true });
  const m = src('pwa/mobil.js'); assert.ok(m.includes("'tur2Btn', 'gozBtn'"));
  assert.match(src('pwa/mobil.css'), /\.pwa\.goz \.popup \{/);
  assert.match(src('index.html'), /default-src 'none'; script-src 'self' blob:;/);
  assert.match(JSON.parse(src('package.json')).scripts.posttest, /node test\/pro\.test\.js/);
});
