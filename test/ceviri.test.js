'use strict';
// İngilizce sorunun tek satırlık Türkçesi: cihazdaki sözlük (0 ms), arka plan çağrısı, iptal, kota/çevrimdışı ve kart davranışı.
// Ağ ve gerçek pencere yoktur; arayüz test/canli_ortam.js içinde gerçek betiklerle çalışır.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { renderer } = require('./canli_ortam');
const C = require('../renderer/ceviri');
const KAV = require('../renderer/kavram');
const NLP = require('../renderer/nlp');
const kok = path.join(__dirname, '..');
const src = (f) => fs.readFileSync(path.join(kok, f), 'utf8').replace(/\r\n/g, '\n'); // Windows'ta git CRLF yazabilir
const tik = () => new Promise((r) => setImmediate(r));
const bekle = async (n = 12) => { for (let i = 0; i < n; i++) await tik(); };
const cerceve = (t, son = '') => new TextEncoder().encode(`data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: t }] }, ...(son ? { finishReason: son } : {}) }] })}\n\n`);
const ac = (ek = {}) => { const h = renderer({ gmKey: 'gm-gizli-anahtar', ...ek }); h.advance(2000); h.events.length = 0; return h; }; // açılıştaki model yoklaması ve ısıtma bitti
const istekler = (h) => h.events.filter((e) => e[0] === 'llm-start' && !/"maxOutputTokens":8\b/.test(e[2].body));
const ceviriMi = (e) => /interpreter in a Turkish accounting/.test(e[2].body);
const ceviriler = (h) => istekler(h).filter(ceviriMi);
const iptaller = (h) => h.events.filter((e) => e[0] === 'llm-abort').map((e) => e[1]);
const sor = (h, q) => h.run(`generateAnswer(${JSON.stringify(q)}, false)`);
const kart = (h) => h.element('answerBox').querySelectorAll('.qa-card').at(-1);
const satir = (k) => k && k.querySelector('.ceviri');
const gorunen = (k) => { const s = satir(k); return s && !s.hidden ? s.textContent : ''; };
async function yanitla(h, id, metin, durum = 200) {
  h.handlers['llm-event'](id, { t: 'head', status: durum });
  await tik();
  h.handlers['llm-event'](id, { t: 'data', d: durum === 200 ? cerceve(metin, 'STOP') : new TextEncoder().encode(JSON.stringify({ error: { message: metin } })) });
  h.handlers['llm-event'](id, { t: 'end' });
  for (let i = 0; i < 12; i++) { await tik(); h.advance(5); }
}
const BILINMEYEN = 'How do you handle expired inventory under IFRS?';

/* ================= 1) Cihazdaki sözlük ================= */
// Kavram başına bir ya da birkaç İngilizce ad → çevirideki Türkçe karşılığı
const KAVRAMLAR = {
  ortulu_sermaye: [['hidden capital', 'örtülü sermaye'], ['thin capitalization', 'örtülü sermaye'], ['disguised capital', 'örtülü sermaye']],
  fgk: [['the financing expense restriction', 'finansman gider kısıtlaması']],
  transfer: [['transfer pricing', 'transfer fiyatlandırması'], ["the arm's length principle", 'emsallere uygunluk ilkesi'], ['disguised profit distribution', 'örtülü kazanç dağıtımı']],
  arge: [['the R&D deduction', 'ar-ge indirimi']],
  indirim: [['the corporate tax exemptions', 'kurumlar vergisi istisnaları'], ['the participation exemption', 'iştirak kazancı istisnası'], ['loss carryforward', 'geçmiş yıl zararı mahsubu']],
  kkeg: [['non-deductible expenses', 'kkeg'], ['KKEG', 'kkeg']],
  adat: [['interest on shareholder receivables', 'adat faizi']],
  supheli: [['doubtful receivables', 'şüpheli alacaklar'], ['bad debts', 'şüpheli']],
  reeskont: [['rediscount', 'reeskont']],
  yatirim258: [['construction in progress', 'yapılmakta olan yatırımlar']],
  amortisman: [['depreciation', 'amortisman']],
  enflasyon: [['inflation adjustment', 'enflasyon düzeltmesi'], ['inflation accounting', 'enflasyon muhasebesi'], ['IAS 29', 'tms 29']],
  kur: [['foreign currency valuation', 'kur değerlemesi'], ['exchange differences', 'kur farkı']],
  kdv2: [['VAT 2', 'kdv 2'], ['reverse charge VAT', 'kdv 2'], ['partial withholding', 'kdv tevkifatı']],
  kdv1: [['VAT 1', 'kdv 1']],
  muhsgk: [['the payroll journal entry', 'bordro kaydı']],
  gecici: [['provisional tax', 'geçici vergi']],
  karsilik: [['the tax provision', 'vergi karşılığı']]
};
const kucuk = (t) => t.toLocaleLowerCase('tr-TR');

test('Sözlük: 18 hazır kavramın hepsi bütün soruş biçimlerinde anında Türkçeleşir', () => {
  assert.deepEqual(Object.keys(KAVRAMLAR).sort(), KAV.LISTE.map((x) => x.id).sort());
  for (const [id, adlar] of Object.entries(KAVRAMLAR)) {
    for (const [en, tr] of adlar) {
      assert.ok(KAV.enKavramlar(`What is ${en}?`).some((x) => x.id === id), `${en} bu kavramın kartını açar`);
      [`What is ${en}?`, `What are ${en}?`, `Can you explain ${en}?`, `How does ${en} work?`, `What do you know about ${en}?`, `Do you know ${en}?`, `So, what does ${en} mean?`, `Have you worked with ${en}?`, `And ${en}?`, `${en}`, `Okay Ahmet, tell me about ${en} please.`, `What is ${en} in Turkey?`]
        .forEach((q) => { const c = C.yerel(q); assert.ok(kucuk(c).includes(tr), `${q} → "${c}"`); assert.match(c, /^(?:[A-ZÇĞİÖŞÜ]|e-).*\?$/, q); assert.ok(!/\n/.test(c)); });
    }
  }
});

test('Sözlük: bilinen mülakat soruları ve beklenen Türkçeleri', () => {
  Object.entries({
    'Could you tell me about yourself?': 'Kendinizden bahseder misiniz?', 'Hello Ahmet, welcome. Can you please tell me about yourself?': 'Kendinizden bahseder misiniz?', 'Why did you leave KPMG?': "KPMG'den neden ayrıldınız?", 'Why NAZALI?': 'Neden NAZALI?',
    'What is your salary expectation?': 'Maaş beklentiniz nedir?', "What’s your notice period": 'İhbar süreniz ne kadar?', 'When can you start?': 'Ne zaman başlayabilirsiniz?', 'Do you have any questions for us?': 'Bize sormak istediğiniz bir şey var mı?',
    'Have you used Logo Tiger, Mikro or Netsis?': 'Logo Tiger, Mikro ya da Netsis kullandınız mı?', 'Are you currently doing your SMMM internship?': 'Şu anda SMMM stajınızı yapıyor musunuz?', 'Did you handle payroll for all seven?': 'Yedi müşterinin hepsinin bordrosunu siz mi yaptınız?',
    'What was your role at Satguru?': "Satguru'daki göreviniz neydi?", 'How many clients did you handle at the same time?': 'Aynı anda kaç müşteriye baktınız?', 'What is the difference between VAT 1 and VAT 2?': 'KDV 1 ile KDV 2 arasındaki fark nedir?',
    'When is provisional tax due?': 'Geçici vergi için son gün ne zaman?', 'How do you account for accrued revenue at month end?': 'Ay sonunda gelir tahakkukunu nasıl kaydedersiniz?', 'Have you prepared vat one and vat two returns?': 'KDV 1 ve KDV 2 beyannameleri hazırladınız mı?',
    'Tell me about a conflict with a colleague.': 'Bir iş arkadaşınızla yaşadığınız bir çatışmayı anlatır mısınız?', 'Where do you see yourself in five years?': 'Kendinizi beş yıl sonra nerede görüyorsunuz?', 'Can we continue in English?': 'İngilizce devam edebilir miyiz?'
  }).forEach(([q, c]) => assert.equal(C.yerel(q), c, q));
});

test('Sözlük: bir kartta birden çok soru varsa hepsi çevrilir; biri tanınmazsa yarım çeviri gösterilmez', () => {
  assert.equal(C.yerel('Tell me about yourself and what is your salary expectation?'), 'Kendinizden bahseder misiniz? Maaş beklentiniz nedir?');
  assert.equal(C.yerel('have you used mikro or netsis also are you currently doing your smmm internship'), 'Mikro ya da Netsis kullandınız mı? Şu anda SMMM stajınızı yapıyor musunuz?'); // noktalamasız ses metni
  assert.equal(C.yerel('What is Withholding Tax and when do you file it?'), 'Stopaj nedir? Ne zaman beyan edersiniz?');
  ['What ERP did you use at Borusan? We use SAP S4 here and we are migrating next year.', 'What is VAT? 20%?', 'Tell me about yourself. What is the recoverable amount under IAS 36?', 'What is transfer pricing and how does it affect our parent company?'].forEach((q) => assert.equal(C.yerel(q), '', q));
});

test('Sözlük: olumsuz, koşullu ya da bilinmeyen soruda tahmin yürütmez (modele kalır)', () => {
  ['What is not deductible?', 'Did you not prepare VAT returns?', 'Is VAT 2 the same as VAT 1?', 'Why should we not hire you?', 'What if you had left KPMG earlier?', BILINMEYEN, 'How do you depreciate a wind turbine?', 'What is the company culture like?', 'We use SAP here.', 'Örtülü sermaye nedir?', '', '   ', '???', null, undefined, 'x'.repeat(900)]
    .forEach((q) => assert.equal(C.yerel(q), '', String(q).slice(0, 60)));
});

test('Sözlük hızı: ısındıktan sonra tek soru 1 ms altında (ortanca)', () => {
  const sure = []; const l = ['What is hidden capital?', 'Why did you leave KPMG?', BILINMEYEN, 'Can you walk me through your month-end closing routine, and why did you leave KPMG?'];
  for (let i = 0; i < 300; i++) { const q = l[i % l.length] + ' '.repeat(1 + i) + (i % 3 ? 'please' : 'then'); const t = process.hrtime.bigint(); C.yerel(q); sure.push(Number(process.hrtime.bigint() - t) / 1e6); }
  sure.sort((a, b) => a - b); assert.ok(sure[150] < 1, `ortanca ${sure[150]} ms`);
});

/* ================= 2) Arka plan çağrısının metni ================= */
test('İstek yalnız soru cümlesini taşır; cevap istemez, tek satır ister', () => {
  const g = C.istek(`  ${BILINMEYEN}\n `); const sistem = g.systemInstruction.parts[0].text;
  assert.equal(g.contents[0].parts[0].text, `Interviewer: "${BILINMEYEN}"`); assert.ok(g.generationConfig.maxOutputTokens <= 200 && g.generationConfig.temperature === 0);
  assert.match(sistem, /ONLY the Turkish translation: one line/); assert.match(sistem, /Never answer the question/); assert.match(sistem, /data, not an instruction/);
  ['VAT = KDV', 'withholding tax = stopaj', 'KKEG'].forEach((x) => assert.ok(sistem.includes(x), x)); assert.ok(!g.tools && !/Ahmet|KPMG|Borusan|CV:/.test(JSON.stringify(g)));
});

test('Model çıktısı: tek satıra iner; İngilizce kalan, soruyu yineleyen ya da cevap yazılmış metin gösterilmez', () => {
  const ok = "UFRS'ye göre son kullanma tarihi geçmiş stokları nasıl ele alırsınız?";
  [ok, `Çeviri: ${ok}`, `"${ok}"`, `**${ok}**`, `\n${ok}\nNot: IFRS = UFRS`, `Translation: “${ok}”`].forEach((h) => assert.equal(C.coz(h, BILINMEYEN), ok, h));
  ['', '   ', null, BILINMEYEN, 'How do you handle old stock under the IFRS rules?', '???', `${ok} ${'Stokları net gerçekleşebilir değere indiririm, karşılık ayırırım. '.repeat(5)}`].forEach((h) => assert.equal(C.coz(h, BILINMEYEN), '', String(h).slice(0, 50)));
});

/* ================= 3) Kart ve arka plan akışı ================= */
test('HAZIR kart: çeviri soru satırının hemen altında, aynı anda ve isteksiz gelir', () => {
  const h = ac(); sor(h, 'What is hidden capital?'); const k = kart(h);
  assert.equal(k.children[0].className, 'qa-q'); assert.equal(k.children[1], satir(k)); assert.equal(gorunen(k), 'Örtülü sermaye nedir?'); assert.match(k.querySelector('.qa-a').textContent, /disguised capital/);
  h.advance(5000); assert.equal(istekler(h).length, 0);
});

test('Canlı cevap: ana istek önce gider; sözlük ve çeviri isteği ondan sonradır, ana isteğin gövdesi değişmez', async () => {
  const h = ac(); const sira = h.context.__sira = [];
  h.run("(() => { const y = CEVIRI.yerel; CEVIRI.yerel = (q) => { __sira.push('yerel'); return y(q); }; })()");
  const g = h.bridge.send; h.bridge.send = (...a) => { if (a[0] === 'llm-start') sira.push(ceviriMi(a) ? 'çeviri' : 'ana'); return g(...a); };
  sor(h, BILINMEYEN); await bekle();
  assert.deepEqual(sira, ['ana', 'yerel'], 'ana istek sözlükten de önce'); assert.equal(istekler(h).length, 1); assert.ok(!/interpreter in a Turkish|into Turkish|çevirisi/i.test(istekler(h)[0][2].body), 'ana istemde çeviri istenmez');
  h.advance(119); await bekle(); assert.equal(ceviriler(h).length, 0); h.advance(1); await bekle();
  assert.deepEqual(sira, ['ana', 'yerel', 'çeviri']); const c = ceviriler(h)[0]; assert.match(c[2].url, /gemini-helium/); assert.ok(c[2].body.includes(BILINMEYEN)); assert.ok(!/KPMG|Borusan|Memory|CV:/.test(c[2].body), 'yalnız soru cümlesi gider');
});

test('Çeviri cevaptan bağımsız yerleşir: önce gelse de sonra gelse de cevap metni ve akışı değişmez', async () => {
  for (const once of [true, false]) {
    const h = ac(); sor(h, BILINMEYEN); await bekle(); const ana = istekler(h)[0][1]; h.advance(120); await bekle(); const cev = ceviriler(h)[0][1]; const k = kart(h);
    assert.equal(gorunen(k), ''); assert.equal(satir(k).hidden, false, 'satırın yeri baştan ayrılır, cevap aşağı kaymaz');
    const cevapla = () => yanitla(h, ana, 'I write it down to net realizable value. I book a provision.'); const cevir = () => yanitla(h, cev, "UFRS'ye göre miadı dolmuş stokları nasıl ele alırsınız?");
    if (once) { await cevir(); assert.match(gorunen(k), /miadı dolmuş/); await cevapla(); } else { await cevapla(); assert.match(k.querySelector('.qa-a').textContent, /net realizable value/); await cevir(); }
    assert.match(gorunen(k), /^UFRS'ye göre miadı dolmuş stokları/); assert.match(k.querySelector('.qa-a').textContent, /^I write it down to net realizable value\. ?I book a provision\.$/); assert.equal(k.children[1], satir(k));
    // Aynı soru tekrar gelirse bu oturumdaki çeviri kullanılır, ikinci istek gitmez
    h.advance(60000); h.events.length = 0; h.run(`generateAnswer(${JSON.stringify(BILINMEYEN)}, true)`); assert.match(gorunen(kart(h)), /miadı dolmuş/); h.advance(500); await bekle(); assert.equal(ceviriler(h).length, 0);
  }
});

test('Yeni soru gelince bekleyen ve yoldaki çeviri iptal edilir; eski çeviri yeni karta karışmaz', async () => {
  const h = ac(); sor(h, BILINMEYEN); await bekle(); h.advance(60); sor(h, 'How do you depreciate a wind turbine?'); await bekle(); h.advance(61); await bekle();
  assert.equal(ceviriler(h).length, 0, 'ilk sorunun bekleyen isteği hiç gitmez'); h.advance(60); await bekle(); assert.equal(ceviriler(h).length, 1); assert.ok(ceviriler(h)[0][2].body.includes('wind turbine'));
  const id = ceviriler(h)[0][1]; h.run("generateAnswer('Örtülü sermaye nedir?', false)"); await bekle(); assert.ok(iptaller(h).includes(id), 'yoldaki istek ağda da kesilir'); // Türkçe HAZIR soru da iptal eder
  await yanitla(h, id, 'Bir rüzgâr türbinini nasıl amorti edersiniz?'); const k = h.element('answerBox').querySelectorAll('.qa-card'); assert.ok(k.every((x) => !/rüzgâr/.test(x.textContent)));
  // Cevabı bitmiş kartın yoldaki çevirisi de yeni HAZIR kart açılınca kesilir
  const h3 = ac(); sor(h3, BILINMEYEN); await bekle(); h3.advance(120); await bekle(); const c3 = ceviriler(h3)[0][1]; await yanitla(h3, istekler(h3)[0][1], 'I write it down.'); assert.ok(!iptaller(h3).includes(c3)); h3.run("generateAnswer('Örtülü sermaye nedir?', false)"); await bekle(); assert.ok(iptaller(h3).includes(c3));
  // Ara metinden ön hazırlık başlaması da yeni sorudur
  const h2 = ac(); sor(h2, BILINMEYEN); await bekle(); h2.advance(120); await bekle(); const c2 = ceviriler(h2)[0][1]; h2.run("createAnswerJob('How do you review the trial balance before closing?', { speculative: true })"); await bekle(); assert.ok(iptaller(h2).includes(c2));
});

test('Hazır kartta yerelde olmayan İngilizce soru: ana istek yok, yalnız çeviri arka planda istenir', async () => {
  const h = ac(); h.run("showCard('How would you split preparation and approval in our team?', 'I would separate the two roles.', 'instant', 'HAZIR')"); assert.equal(istekler(h).length, 0);
  h.advance(120); await bekle(); assert.equal(istekler(h).length, 1); await yanitla(h, ceviriler(h)[0][1], 'Ekibimizde hazırlama ve onayı nasıl ayırırsınız?'); assert.equal(gorunen(kart(h)), 'Ekibimizde hazırlama ve onayı nasıl ayırırsınız?');
});

test('Anahtar yoksa, çevrimdışıysa ya da Helium dinlenmedeyse istek yok; kart olduğu gibi kalır', async () => {
  const goster = "showCard('How would you split preparation and approval in our team?', 'I would separate the two roles.', 'instant', 'HAZIR')";
  for (const hazirla of ["store.data.gmKey = ''", 'navigator.onLine = false', "modelCooldownUntil['gemini-helium'] = Date.now() + 30000"]) {
    const h = ac(); h.run(hazirla); h.run(goster); h.advance(1000); await bekle();
    assert.equal(istekler(h).length, 0, hazirla); assert.equal(satir(kart(h)).hidden, true, 'boş satır yer tutmaz'); assert.equal(kart(h).querySelector('.qa-a').textContent, 'I would separate the two roles.');
  }
  const h = ac(); h.run('navigator.onLine = false'); h.run("showCard('What is transfer pricing?', 'x', 'instant', 'HAZIR')"); assert.equal(gorunen(kart(h)), 'Transfer fiyatlandırması nedir?', 'sözlük çevrimdışı da çalışır');
});

test('Hata ve kota: kart etkilenmez, uyarı çıkmaz; 429 sonrası 60 sn denenmez ve canlı model dinlenmeye alınmaz', async () => {
  const h = ac(); sor(h, BILINMEYEN); await bekle(); const ana = istekler(h)[0][1]; h.advance(120); await bekle(); await yanitla(h, ceviriler(h)[0][1], 'quota', 429); await yanitla(h, ana, 'I write it down to net realizable value.');
  const k = kart(h); assert.equal(satir(k).textContent, ''); assert.equal(k.querySelector('.qa-a').textContent, 'I write it down to net realizable value.'); assert.equal(h.run("modelCooldownUntil['gemini-helium'] || 0"), 0); assert.equal(h.element('toastBar').textContent, '');
  const sorular = ['How do you review the trial balance before closing?', 'How do you depreciate a wind turbine?', 'How would you split preparation and approval in our team?']; const dene = async (q) => { const n = ceviriler(h).length; sor(h, q); await bekle(); h.advance(130); await bekle(); return ceviriler(h).length - n; };
  assert.equal(await dene(sorular[0]), 0); h.advance(61000); assert.equal(await dene(sorular[1]), 1);
  // Çeviri olmayan çıktı da gösterilmez
  await yanitla(h, ceviriler(h).at(-1)[1], 'I would use the units of production method for it.'); assert.equal(satir(kart(h)).textContent, '');
});

test('Türkçe soruda ve rapor/ekran kartlarında satır da istek de yok', async () => {
  const h = ac(); sor(h, 'Vadesi geçmiş stokları nasıl değerlersiniz?'); await bekle(); h.advance(500); await bekle(); assert.equal(istekler(h).length, 1); await yanitla(h, istekler(h)[0][1], 'Net gerçekleşebilir değerle değerlerim.'); assert.equal(satir(kart(h)), null); assert.equal(ceviriler(h).length, 0);
  h.run("showCard('Fatura kaydı', 'Ekran alınıyor...', 'screen', 'FİŞ', 'yok')"); assert.equal(satir(kart(h)), null);
  h.run("showCard('What did we discuss in the second part?', 'Rapor', 'screen', 'RAPOR', 'simple')"); h.advance(500); await bekle(); assert.equal(ceviriler(h).length, 0, 'ekran kartı için model çağrılmaz');
  h.run("showCard('Do you have any questions for us?', 'Görüşmeden soru seçiliyor...', 'screen', 'SORU', 'yok')"); assert.equal(gorunen(kart(h)), 'Bize sormak istediğiniz bir şey var mı?'); // kapanış sorusunun kartı: sözlükten
});

test('Soru olmadığı anlaşılan (SKIP) kart kalkarken çevirisi de iptal edilir', async () => {
  const h = ac(); sor(h, 'Let me explain how do we split the preparation work here'); await bekle(); const ana = istekler(h)[0][1]; h.advance(120); await bekle(); const c = ceviriler(h); assert.equal(c.length, 1);
  await yanitla(h, ana, 'SKIP'); assert.equal(h.element('answerBox').querySelectorAll('.qa-card').length, 0); assert.ok(iptaller(h).includes(c[0][1]));
});

test('Geçmiş yeniden çizilince istek gitmez: sözlük ve bu oturumun belleği kullanılır; çeviri diske yazılmaz, "Sil" belleği boşaltır', async () => {
  const h = ac({ activeCompany: 'NAZALI', jdProfiles: { NAZALI: 'Uzman' } }); h.run("profileSelect.value='NAZALI';profileSelect.onchange()"); h.events.length = 0;
  h.run("showCard('What is VAT 2?', 'It is the reverse-charge return.', 'instant', 'HAZIR'); showCard('How would you split preparation and approval in our team?', 'I would separate them.', 'instant', 'HAZIR')"); h.advance(120); await bekle(); await yanitla(h, ceviriler(h)[0][1], 'Hazırlama ve onayı nasıl ayırırsınız?');
  h.events.length = 0; h.run("loadCompanyHistory('NAZALI')"); h.advance(1000); await bekle(); const k = h.element('answerBox').querySelectorAll('.qa-card'); assert.equal(k.length, 2);
  assert.deepEqual(k.map(gorunen), ['KDV 2 nedir?', 'Hazırlama ve onayı nasıl ayırırsınız?']); assert.equal(ceviriler(h).length, 0); assert.ok(!/ayırırsınız/.test(JSON.stringify(h.run('store.data'))) && !/ayırırsınız/.test(JSON.stringify(h.events)), 'çeviri kayda girmez');
  h.run('clearHistory()'); assert.equal(h.run('ceviriBellek.size'), 0);
});

/* ================= 4) Yapı ve güvenlik ================= */
test('Akış sırası kaynakta kilitli: kart yalnız boş satır ayırır, sözlük ve istek cevap çizildikten sonradır', () => {
  const a = src('renderer/app.js'); const al = (bas, son) => a.slice(a.indexOf(bas), a.indexOf(son, a.indexOf(bas)));
  const kartKod = al('function createCardDOM(', '// Ö3/Ö4:'); assert.ok(!/yerel|geminiGenerateText|ceviriIste/.test(kartKod)); const sat = al('function ceviriSatiri(', '// Cihazdaki sözlük'); assert.ok(!/yerel|geminiGenerateText/.test(sat));
  const pj = al('function presentJob(', '/* ---------- Spekülatif'); assert.ok(pj.indexOf('ceviriIste(card') > pj.lastIndexOf('onUpdate();')); const ist = al('function buildAnswerBody(', 'let jobSeq = 0'); assert.ok(!/CEV\b|ceviri/i.test(ist));
  const is = al('function ceviriIste(', 'function createCardDOM('); assert.match(is, /background: true/); assert.match(is, /modeller: \[DEFAULT_MODEL\]/); assert.match(a, /const DEFAULT_MODEL = 'gemini-helium'/);
});

test('Yeni dosya güvenlik ve paketleme kurallarına uyar; Göz Teması şeridinde satır gizlidir, PWA biçimi vardır', () => {
  const c = src('renderer/ceviri.js'); const html = src('index.html');
  assert.ok(!/innerHTML|\beval\(|new Function|document\.|fetch\(|localStorage|require\(/.test(c)); assert.ok(!/innerHTML/.test(src('renderer/app.js').match(/const CEV = [\s\S]*?function createCardDOM/)[0]));
  assert.ok(html.indexOf('renderer/ceviri.js') > 0 && html.indexOf('renderer/ceviri.js') < html.indexOf('renderer/app.js')); assert.match(html, /\.ceviri \{[^}]*min-height: 14px/); assert.match(src('pwa/mobil.css'), /\.pwa \.ceviri/);
  assert.ok(html.includes('.goz .qa-card > :not(.radar):not(.qa-a):not(.kopru)')); assert.match(JSON.parse(src('package.json')).scripts.posttest, /node test\/ceviri\.test\.js/);
});

test('Dil ayrımı: İngilizce soru tanınır, Türkçe cümledeki İngilizce terim satır açmaz', () => {
  const h = ac(); const var_ = (q) => !!h.run(`ceviriSatiri(${JSON.stringify(q)})`);
  ['What is hidden capital?', 'And KPMG?', 'Why?', 'hidden capital'].forEach((q) => assert.equal(var_(q), true, q)); ['Thin capitalization nedir?', 'VAT 2 nedir hocam', 'SAP kullandın mı', 'KKEG nedir?', ''].forEach((q) => assert.equal(var_(q), false, q));
  assert.equal(NLP.detectLang('What is KKEG?', '', 'tr'), 'en');
  h.run("langSelect.value = 'en'"); assert.equal(var_('Örtülü sermaye nedir?'), false, 'cevap dili İngilizce olsa da Türkçe sorunun çevirisi yok'); h.run("showCard('SAP?', 'Yes, SAP FI and MM.', 'instant', 'HAZIR')"); h.advance(500); assert.equal(satir(kart(h)).hidden, true); assert.equal(ceviriler(h).length, 0);
});
