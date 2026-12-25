// Çalıştır:  node test/nlp.test.js
'use strict';
const N = require('../renderer/nlp.js');

let pass = 0;
let fail = 0;
function check(name, actual, expected) {
  if (actual === expected) { pass++; return; }
  fail++;
  console.log(`✗ ${name}\n   beklenen: ${JSON.stringify(expected)}\n   gelen   : ${JSON.stringify(actual)}`);
}

/* ---- Soru olmalı (kaçırılmamalı) ---- */
const QUESTIONS = [
  'Tell me about yourself.',
  'Can you walk me through your month-end close process',
  'What tools did you use for bank reconciliations',
  'How would you handle a variance of 5% in accruals',
  'So, um, what does your typical day look like',
  'Have you ever worked with SAP FI',
  'Kendinizden bahseder misiniz',
  'SAP tecrübeni anlatır mısın',
  'Hangi modülleri kullandın',
  'Kullandın mı hiç Logo',
  'Anlatır mısın SAP tecrübeni',
  'KKEG nedir',
  'UFRS ile VUK arasındaki temel farklar neler',
  'Mutabakat sürecini anlat',
  'SAP tarafındaki tecrübeni merak ediyorum',
  'Biraz da Excel tecrübenden konuşalım',
  "I'm curious how you handled the audit adjustments",
  "I'd love to hear about a time you caught an error",
  'Bizim şirkette SAP kullanıyoruz, sen hangi modülleri kullandın',
  'We use Oracle here. How comfortable are you with switching ERPs',
  'Peki neden ayrıldın',
  'Bir hata yakaladığın bir durumu örnek verir misin',
  'Maaş beklentiniz nedir',
  'Why should we hire you',
  'Konsolidasyon tecrüben var mı',
  'SAP biliyorsun, değil mi?',
  'Okay, next question. What was your biggest challenge at KPMG?',
  'How many entities did you consolidate',
  'Sence bu durumda ne yapılmalı',
  'Describe your experience with VAT returns'
];
QUESTIONS.forEach((q) => check(`soru: ${q}`, N.isRealQuestion(q), true));

/* ---- Soru OLMAMALI (yanlış tetikleme yok) ---- */
const STATEMENTS = [
  'Merhaba, hoş geldiniz.',
  'Tamam, teşekkürler.',
  'Okay great thanks',
  'Can you hear me?',
  'Sesim geliyor mu?',
  'How are you doing today?',
  'Nasılsınız?',
  'Ben size kısaca şirketimizden bahsedeyim.',
  'Let me tell you a bit about our team and the role.',
  'We are looking for someone who has SAP experience and who can handle month-end close.',
  'Bizim ekipte on iki kişi var ve aylık kapanışı beş günde tamamlıyoruz.',
  'Our team handles the consolidation of twelve entities across Europe.',
  'Ben size biraz pozisyonu anlatayım, olur mu?',
  "Let me explain our process, okay?",
  'Şirketimiz 1990 yılında kuruldu ve şu anda 3000 çalışanımız var, Türkiye genelinde 40 şubemiz bulunuyor ve finans ekibimiz merkezde çalışıyor ve raporlamayı biz yapıyoruz ve süreçlerimizi SAP üzerinde yönetiyoruz ve yakında S4 geçişi yapacağız ve bu projede çok yoğun bir dönem olacak.',
  'That makes sense.',
  'Harika, çok güzel.',
  'The reason why we use SAP is integration.'
];
STATEMENTS.forEach((s) => check(`ifade: ${s.slice(0, 60)}`, N.isRealQuestion(s), false));

/* ---- Monolog içinden soru çıkarma ---- */
const ex1 = N.extractCandidateQuestion('Şirketimiz 1990 yılında kuruldu. Finans ekibimiz 20 kişi. Sen hangi ERP sistemlerini kullandın?');
check('monolog sonu soru', ex1, 'Sen hangi ERP sistemlerini kullandın?');
check('monolog sonu soru tetikler', N.isRealQuestion(ex1), true);

const ex2 = N.extractCandidateQuestion('Why do we reconcile every week? Because errors pile up and auditors always find them at year end.');
check('retorik soru tetiklemez', N.isRealQuestion(ex2), false);

const ex3 = N.extractCandidateQuestion('Neden bu kadar önemli bu süreç? Çünkü bizde denetim çok sıkı ve her ay rapor veriyoruz.');
check('TR retorik soru tetiklemez', N.isRealQuestion(ex3), false);

const ex4 = N.extractCandidateQuestion('Can you tell me about your SAP experience? Especially how you used the FI module during month-end close.');
check('soru + açıklayıcı kuyruk birlikte', ex4, 'Can you tell me about your SAP experience? Especially how you used the FI module during month-end close.');

const ex5 = N.extractCandidateQuestion('What tools did you use? And why?');
check('ardışık kısa sorular', ex5, 'What tools did you use? And why?');

const ex6 = N.extractCandidateQuestion('Nasıl çözdün? Kısaca.');
check('kısa kuyruk', ex6, 'Nasıl çözdün? Kısaca.');

/* ---- P0-2: soru + görüşmecinin kendi şirket anlatımı → soru KAÇMAMALI ---- */
const p0en = N.extractCandidateQuestion('What tools did you use for consolidation? We use SAP BPC here and we are moving to S4 next year.');
check('P0-2 EN: soru + "we" anlatımı tetikler', N.isRealQuestion(p0en), true);
const p0tr = N.extractCandidateQuestion('Hangi ERP sistemlerini kullandın? Biz burada SAP kullanıyoruz ve önümüzdeki yıl S4 geçişini yapacağız.');
check('P0-2 TR: soru + "biz" anlatımı tetikler', N.isRealQuestion(p0tr), true);

/* ---- P0-1: adayın sözünü tekrar eden görüşmeci sorusu yankı sayılıp ELENMEMELİ ---- */
{
  const fs = require('fs');
  const path = require('path');
  const src = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'app.js'), 'utf8').replace(/\r\n/g, '\n');
  const m = src.match(/function interviewerIsLeak\(text\) \{[\s\S]*?\n\}/);
  const t0 = Date.now();
  const stub = {
    echoGuardOn: () => true,
    lastCandidateVoiceAt: t0,
    recentFinals: { candidate: [{ tokens: N.contentTokens('I reconciled one hundred twenty accounts every month at KPMG'), ts: t0 - 1500 }] },
    candidateLiveText: '',
    liveSource: () => [],
    NLP: N
  };
  // eslint-disable-next-line no-new-func
  const fn = new Function(...Object.keys(stub), `${m[0]}; return interviewerIsLeak;`)(...Object.values(stub));
  check('P0-1: tekrar eden görüşmeci sorusu elenmez (?)', fn('So you reconciled one hundred twenty accounts every month at KPMG?'), false);
  check('P0-1 TR: soru kalıplı görüşmeci tekrarı elenmez', fn('Yani KPMG tarafında her ay yüz yirmi mutabakat mı yaptın'), false);
  check('P0-3: soru olmayan hoparlör/sistem yankısı elenir', fn('I reconciled one hundred twenty accounts every month at KPMG'), true);
}

/* ---- Birleşik / çoklu sorular: ilk soru ATLANMAMALI ---- */
const c1 = 'What ERP did you use? And how did you handle FX revaluation at month end in that system?';
check('Birleşik EN: iki soru birlikte', N.extractCandidateQuestion(c1), c1);
check('Birleşik EN: compound algılandı', N.isCompoundQuestion(c1), true);

const c2 = 'Hangi modülleri kullandın? Ay kapanışında nasıl bir rolün vardı ve kimlerle koordine oldun?';
check('Birleşik TR: iki soru birlikte', N.extractCandidateQuestion(c2), c2);

const c3 = 'Hangi modülleri kullandın, ay kapanışında nasıl bir rolün vardı?';
check('Birleşik TR (virgüllü tek cümle): tamamı', N.extractCandidateQuestion(c3), c3);
check('Birleşik TR (virgüllü): compound algılandı', N.isCompoundQuestion(c3), true);

check('Birleşik EN (aradaki anlatım elenir)',
  N.extractCandidateQuestion('What ERP did you use at Borusan? We use SAP S4 here and we are migrating all our entities next year. How did you handle intercompany reconciliations?'),
  'What ERP did you use at Borusan? How did you handle intercompany reconciliations?');

check('Birleşik TR (aradaki anlatım elenir)',
  N.extractCandidateQuestion('KPMG’de hangi müşterilere baktın? Biz burada daha çok perakende sektöründe çalışıyoruz ve ekibimiz on kişi. Vergi tarafında hangi beyannameleri hazırladın?'),
  'KPMG’de hangi müşterilere baktın? Vergi tarafında hangi beyannameleri hazırladın?');

check('Birleşik EN (and ile tek cümle): compound algılandı', N.isCompoundQuestion('What ERP did you use and how did you handle FX revaluation?'), true);

check('Birleşik: retorik ilk soru yine elenir',
  N.extractCandidateQuestion('Why do we reconcile weekly? Because errors pile up and auditors always find them at year end. So which tools did you use for reconciliations?'),
  'So which tools did you use for reconciliations?');

check('Tek soru compound değil', N.isCompoundQuestion('What ERP did you use at Borusan?'), false);
check('Tek soru + anlatım compound değil', N.isCompoundQuestion('Şirketimiz 1990 yılında kuruldu. Sen hangi ERP sistemlerini kullandın?'), false);

/* ---- Şirket / motivasyon soruları (companyInfo yalnızca bunlarda eklenir) ---- */
[
  'Firmamız hakkında ne biliyorsun?',
  'Firmamız hakkında ne biliyorsun',
  'Neden bizimle çalışmak istiyorsun?',
  'Şirketimizi neden seçtin?',
  'Bizim hakkımızda neler biliyorsunuz',
  'Bu pozisyona neden başvurdun?',
  'What do you know about us?',
  'Why do you want to join our company?',
  'Why are you interested in this role?',
  'What attracts you to this position?'
].forEach((q) => {
  check(`şirket sorusu: ${q}`, N.isCompanyQuestion(q), true);
  check(`şirket sorusu soru sayılır: ${q}`, N.isRealQuestion(q), true);
});
[
  'Hangi ERP sistemlerini kullandın?',
  'Bizim şirkette SAP kullanıyoruz, sen hangi modülleri kullandın',
  'What tools did you use at KPMG?',
  'Why did you leave KPMG?',
  'Mutabakat sürecini anlat'
].forEach((q) => check(`şirket sorusu DEĞİL: ${q}`, N.isCompanyQuestion(q), false));

/* ---- 0 ms havuz: İK tanışma varyantları ---- */
{
  const fs = require('fs');
  const vm = require('vm');
  const path = require('path');
  const ctx = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'renderer', 'pool.js'), 'utf8').replace(/\r\n/g, '\n'), ctx);
  const POOL = ctx.window.POOL;
  const id = (t) => (N.findPoolItem(POOL, t) || {}).id || null;
  check('havuz: Tell us about yourself', id('So, tell us about yourself.'), 'intro');
  check('havuz: a bit about yourself', id('Could you tell me a bit about yourself?'), 'intro');
  check('havuz: Kendinizi tanıtır mısınız', id('Kendinizi kısaca tanıtır mısınız?'), 'intro');
  check('havuz: Kendinden bahset (2 kelime)', id('Kendinden bahset'), 'intro');
  check('havuz: uzun selamlama + soru', id('Merhaba Ahmet, hoş geldin, ben İK’dan Ayşe, bugün kısa bir tanışma yapacağız. Öncelikle biraz kendinden bahseder misin?'), 'intro');
  check('havuz: maaş beklentisi', id('Maaş beklentiniz nedir?'), 'salary');
  check('havuz: neden ayrıldın', id("KPMG'den neden ayrıldın?"), 'leave');
  check('havuz: şirket sorusu havuza düşmez', id('Firmamız hakkında ne biliyorsun?'), null);
  check('havuz: motivasyon sorusu havuza düşmez', id('Why do you want to join our company?'), null);
  check('havuz: yalnızca 8 kişisel/İK kalemi (ölü teknik kalem yok)', POOL.length, 8);
  // Birleşik güçlü + zayıf yön sorusu tekil kaleme düşmez
  const both = (t) => { const x = N.findPoolItem(POOL, t); return x ? x.id : null; };
  const comboOk = (t) => { const x = both(t); return x !== 'weakness' && x !== 'strength' && (x === null || x === 'guclu_zayif'); };
  check('havuz: "Güçlü ve zayıf yönleriniz neler?" yalnız zayıf yön kalemine DÜŞMEZ', comboOk('Güçlü ve zayıf yönleriniz neler?') && both('Güçlü ve zayıf yönleriniz neler?') === 'guclu_zayif', true);
  check('havuz: "En büyük zayıf yönün nedir?" → tekil zayıf yön kalemi', both('En büyük zayıf yönün nedir?'), 'weakness');
  check('havuz: "What are your strengths and weaknesses?" yalnız weakness kalemine DÜŞMEZ', comboOk('What are your strengths and weaknesses?') && both('What are your strengths and weaknesses?') === 'guclu_zayif', true);
  check('havuz: birleşik kalem iki yönü de veriyor (TR/EN)', (() => { const g = POOL.find((i) => i.id === 'guclu_zayif'); return /güçlü yönüm/i.test(g.tr) && /gelişime açık yönüm/i.test(g.tr) && /strength/i.test(g.en) && /development area/i.test(g.en); })(), true);
  check('havuz: başka bir şeyin artı/eksisi havuza düşmez (LLM)', both('Uzaktan çalışmanın artı ve eksi yönleri neler?') === null && both('What are the strengths and weaknesses of remote work?') === null, true);
  check('havuz: KPMG denetim işi ya da Borusan ayrı işyeri gibi anlatılmaz (tek iş: KPMG üzerinden Borusan)', POOL.every((i) => !/big ?4 (?:audit )?(?:rigor )?from kpmg and crowe|crowe \(big ?4\)|big ?4 firms? (?:kpmg and )?crowe/i.test(i.tr + ' ' + i.en)) && POOL.every((i) => !/big ?4|audit rigor|denetim disiplin/i.test(i.tr + ' ' + i.en)) && /through KPMG, for the Borusan group/.test(POOL.find((i) => i.id === 'hire').en), true);
  check('havuz: "güçlü" geçen tekil zayıf yön sorusu birleşik sayılmaz', both('Güçlü ve dinamik bir ekibiz, zayıf yönün nedir?'), 'weakness');
}

/* ---- Web sayfası metin çıkarma (Bilgileri Çek / İlanı Çek) ---- */
{
  const W = require('../webtext.js');
  const html = '<html><head><title>Setur | Hakkımızda</title><meta name="description" content="Setur, seyahat perakendesi lideri."><script>var x=1;</script><style>.a{}</style></head><body><nav>Menü Ana Sayfa</nav><h1>Biz Kimiz</h1><p>Setur 1964&#39;ten beri faaliyet g&ouml;steriyor.</p><ul><li>Duty Free</li><li>Seyahat</li></ul><footer>© 2026</footer><a href="/hakkimizda">Hakkımızda</a></body></html>';
  const r = W.htmlToText(html);
  check('webtext: başlık', r.title, 'Setur | Hakkımızda');
  check('webtext: meta açıklama', r.description, 'Setur, seyahat perakendesi lideri.');
  check('webtext: script/nav/footer temiz, entity çözülmüş', /var x|Menü|© 2026/.test(r.text) === false && r.text.includes("1964'ten beri faaliyet gösteriyor") && r.text.includes('• Duty Free'), true);
  check('webtext: Hakkımızda linki', W.findAboutLink(html, 'https://www.setur.com.tr/'), 'https://www.setur.com.tr/hakkimizda');
  const ld = W.extractLdJson('<script type="application/ld+json">{"@type":"JobPosting","title":"Muhasebe Uzmanı","description":"<p>SAP FI bilen</p><ul><li>Ay sonu kapanış</li></ul>"}</script>');
  check('webtext: JSON-LD iş ilanı', ld.job.includes('Muhasebe Uzmanı') && ld.job.includes('SAP FI bilen') && ld.job.includes('Ay sonu kapanış'), true);
  check('webtext: LinkedIn authwall', W.detectWall(200, '<title>Sign in</title> authwall', 'Join LinkedIn', 'https://www.linkedin.com/authwall?trk=x'), true);
  check('webtext: Cloudflare/bot', W.detectWall(403, '<title>Just a moment...</title>', '', 'https://www.kariyer.net/is-ilani/x'), true);
  check('webtext: normal sayfa duvar değil', W.detectWall(200, html, 'x'.repeat(3000), 'https://www.setur.com.tr/'), false);
  check('webtext: URL normalize', W.normalizeUrl('setur.com.tr'), 'https://setur.com.tr/');
  check('webtext: geçersiz şema reddedilir', W.normalizeUrl('javascript:alert(1)'), '');
  check('webtext SSRF: localhost engellenir', W.normalizeUrl('http://localhost:3000/admin'), '');
  check('webtext SSRF: 127.0.0.1 engellenir', W.normalizeUrl('http://127.0.0.1:8080/'), '');
  check('webtext SSRF: bulut metadata 169.254.169.254 engellenir', W.normalizeUrl('http://169.254.169.254/latest/meta-data'), '');
  check('webtext SSRF: özel ağ 192.168 / 10.x / 172.16-31 engellenir',
    [W.isSafePublicUrl('http://192.168.1.1'), W.isSafePublicUrl('http://10.0.0.5'), W.isSafePublicUrl('http://172.20.0.1'), W.isSafePublicUrl('http://172.32.0.1')].join(','),
    'false,false,false,true');
  check('webtext SSRF: IPv6 loopback ve mapped IPv4 engellenir',
    [W.isSafePublicUrl('http://[::1]:8000'), W.isSafePublicUrl('http://[::ffff:127.0.0.1]'), W.isSafePublicUrl('http://2130706433'), W.isSafePublicUrl('https://intranet.local')].join(','),
    'false,false,false,false');
}

/* ---- İ2 (P0-2): Tek haneli rakam körlüğü koruması ---- */
check('tokenSet: tek haneli rakamları korur', N.tokenSet('kdv 1 beyannamesi').has('1') && !N.tokenSet('kdv 1 beyannamesi').has('2'), true);
check('sameNumbers: KDV-1 ≠ KDV-2', N.sameNumbers('kdv 1 beyannamesi ne zaman verilir', 'kdv 2 beyannamesi ne zaman verilir'), false);
check('sameNumbers: TFRS 9 ≠ TFRS 15', N.sameNumbers('tfrs 9 nedir', 'tfrs 15 nedir'), false);
check('sameNumbers: aynı rakamlar eşleşir', N.sameNumbers('kdv 1 ayın 28 i', '28 inde kdv 1 beyanı'), true);

/* ---- Yarım cümle ---- */
check('yarım: and', N.isIncompleteUtterance('Tell me about your experience with SAP and'), true);
check('yarım: virgül', N.isIncompleteUtterance('Peki şunu sorayım,'), true);
check('yarım: my question is', N.isIncompleteUtterance('Okay so my question is'), true);
check('tam', N.isIncompleteUtterance('Tell me about your experience with SAP'), false);

/* ---- Takip ---- */
check('takip: why?', N.isShortFollowUp('Why?'), true);
check('takip: peki neden', N.isShortFollowUp('Peki neden'), true);
check('takip değil', N.isShortFollowUp('Tell me about your biggest weakness please'), false);
check('takip değil: ya anladım', N.isShortFollowUp('Ya anladım'), false);
check('takip değil: peki', N.isShortFollowUp('Peki.'), false);
check('takip: ya Logo', N.isShortFollowUp('Ya Logo?'), true);
check('takip: mesela', N.isShortFollowUp('Mesela?'), true);
check('takip değil: mesela biz...', N.isShortFollowUp('Mesela biz SAP kullanıyoruz'), false);

/* ---- Dil ---- */
check('dil EN', N.detectLang('What tools did you use for reconciliation?'), 'en');
check('dil TR (aksansız)', N.detectLang('Hangi programlari kullandin peki'), 'tr');
check('dil TR', N.detectLang('Mutabakat sürecini anlatır mısın?'), 'tr');

/* ---- Yankı ---- */
const now = Date.now();
const recent = [{ tokens: N.contentTokens('Can you tell me about your SAP experience in month end close'), ts: now - 1500 }];
check('yankı: kopya', N.isEcho('tell me about your SAP experience in month end', recent, now), true);
check('yankı: farklı', N.isEcho('I worked at KPMG for two years in audit', recent, now), false);
check('yankı: süresi geçmiş', N.isEcho('tell me about your SAP experience in month end', [{ tokens: recent[0].tokens, ts: now - 20000 }], now), false);

/* ---- Bağlam getirme ---- */
const docs = [
  { q: 'Mutabakat sürecini anlat', a: 'Banka mutabakatlarını SAP FI ile haftalık yaptım.' },
  { q: 'Neden ayrıldın', a: 'Kariyer hedefim nedeniyle.' },
  { q: 'Excel tecrüben', a: 'Pivot ve XLOOKUP ile raporlama yaptım.' }
];
const top = N.rankDocs('Banka mutabakatlarında hangi araçları kullandın', docs, (d) => `${d.q} ${d.a}`, 1);
check('rankDocs en alakalı', top[0] && top[0].q, 'Mutabakat sürecini anlat');
check('notlar: pinned + alakalı', N.pickNoteLines('! Hedef maaş 60-70K\nKPMG: 120 mutabakat/ay\nHobiler: koşu', 'KPMG mutabakat sayısı'), 'Hedef maaş 60-70K\nKPMG: 120 mutabakat/ay');

/* ---- Akıllı Teleprompter (Ö1 & P1-9) ---- */
check('teleprompter', N.toTeleprompter('İlk cümle. İkinci cümle! Üçüncü?'), 'İlk cümle.\nİkinci cümle!\nÜçüncü?');
check('teleprompter: kısaltma ve sıra sayısında cümle bölünmez (ör., A.Ş., 1. Hafta)',
  N.splitTeleprompterSentences('1. Hafta e-Fatura (ör. 191 ve 391) aktarılır. Arçelik A.Ş. Genel Kurul defteri ETDS ile tutulur.').length, 2);
{
  const s = "İhracat bedeli 180 gün içinde gelir, %35 İBKB satışı ve 191/601 kaydı ayın 28'inde kontrol edilir.";
  const segs = N.tokenizeHighlights(s);
  check('teleprompter çip: metin kayıpsız birleşir', segs.map((x) => x.text).join(''), s);
  const codes = segs.filter((x) => x.type === 'code').map((x) => x.text);
  const nums = segs.filter((x) => x.type === 'num').map((x) => x.text);
  check('teleprompter çip: 191 ve 601 kod, 180 gün süre (kod değil!)', codes.includes('191') && codes.includes('601') && !codes.includes('180'), true);
  check('teleprompter çip: 180 gün, %35 ve 28\'inde num vurgusu alır', nums.some((x) => x.startsWith('180 gün')) && nums.includes('%35') && nums.some((x) => x.startsWith("28'i")), true);
  const s2 = '950/951 hesaplarda KKEG, 565 Sıra No.lu VUK Tebliği ve VUK md. 323 ile 128/129 kaydı 500 TL için yapılır.';
  const segs2 = N.tokenizeHighlights(s2);
  const codes2 = segs2.filter((x) => x.type === 'code').map((x) => x.text);
  check('teleprompter çip: nazım/tebliğ metni kayıpsız', segs2.map((x) => x.text).join(''), s2);
  check('teleprompter çip: 950/951 ve 128/129 kod; 565 Tebliğ, md. 323 ve 500 TL kod değil', ['950', '951', '128', '129'].every((c) => codes2.includes(c)) && ['565', '323', '500'].every((c) => !codes2.includes(c)), true);

  const s3 = '2026 aylık kira tavanı 46.000 TL, ÖTV+KDV 1.200.000 TL, vergisiz 1.380.000 TL, dahil 2.600.000 TL; VUK md. 281, 285 ve 323 ile 770 B / 257 A kaydı.';
  const segs3 = N.tokenizeHighlights(s3);
  const codes3 = segs3.filter((x) => x.type === 'code').map((x) => x.text);
  const nums3 = segs3.filter((x) => x.type === 'num').map((x) => x.text);
  check('teleprompter çip: binlik TL tutarları num, 200/380/600 ve md. 285/323 kod sayılmaz; yalnız 770 ve 257 kod',
    codes3.join('|') === '770|257' && ['46.000 TL', '1.200.000 TL', '1.380.000 TL', '2.600.000 TL'].every((x) => nums3.includes(x)), true);

  const lines = [
    'Ay sonunda 391 Hesaplanan KDV ile 191 İndirilecek KDV mahsup edilir.',
    'İndirilecek KDV fazlaysa fark 190 Devreden KDV hesabına alınır.',
    "Beyanname izleyen ayın 28'inde verilir ve ödenir."
  ];
  let idx = -1;
  idx = N.advanceReadSentence(lines, 'ay sonunda 391 hesaplanan ile 191 indirilecek mahsup edilir', idx);
  check('teleprompter ses senkronu: 1. cümle okundu → idx 0', idx, 0);
  idx = N.advanceReadSentence(lines, 'alakasız kısa ses', idx);
  check('teleprompter ses senkronu: geriye düşmez (titreşimsiz)', idx, 0);
  idx = N.advanceReadSentence(lines, 'ay sonunda 391 191 mahsup edilir devreden fark 190 hesabına alınır', idx);
  check('teleprompter ses senkronu: 2. cümle okundu → idx 1', idx, 1);
}

/* ---- İlandan anahtar terim (Deepgram) ---- */
{
  const jd = 'Arçelik A.Ş. Finans ekibimize SAP FI/CO ve S/4HANA deneyimli, IFRS 16 ve TFRS 15 bilgisine sahip, MUHSGK ve KDV beyannamelerini hazırlayabilen, Power BI ve ileri düzey Excel (XLOOKUP, Pivot) bilen, SMMM ruhsatlı Muhasebe Uzmanı arıyoruz. FB50 ve FBL3N işlemlerine hakim. Koç Holding bünyesinde. Big Four tecrübesi tercih sebebidir. Transfer fiyatlandırması ve konsolidasyon.';
  const t = N.extractJdTerms(jd);
  const has = (x) => t.some((y) => y.toLowerCase() === x.toLowerCase());
  check('JD terim: SAP modülü, standart, işlem kodu, şirket', ['SAP FI/CO', 'S/4HANA', 'IFRS 16', 'TFRS 15', 'FB50', 'FBL3N', 'Arçelik', 'Koç Holding', 'SMMM', 'konsolidasyon'].every(has), true);
  check('JD terim: kapsanan kısa biçim tekrarlanmaz (SAP, IFRS)', !has('SAP') && !has('IFRS') && !has('TFRS'), true);
  check('JD terim: sıra ilandaki geçiş sırası', t[0], 'Arçelik');
  check('JD terim: tekil ve sınırlı', new Set(t.map((x) => x.toLowerCase())).size === t.length && N.extractJdTerms(jd, 5).length === 5, true);
  const en = N.extractJdTerms('Accountant with Oracle NetSuite and US GAAP, IAS 36 knowledge. CPA preferred. SAP knowledge is a plus.');
  check('JD terim (EN): NetSuite, US GAAP, IAS 36, CPA, SAP', ['Oracle NetSuite', 'US GAAP', 'IAS 36', 'CPA', 'SAP'].every((x) => en.includes(x)) && !en.includes('Oracle') && !en.includes('GAAP'), true);
  check('JD terim: boş/terimsiz ilan → boş', N.extractJdTerms('').length + N.extractJdTerms('Muhasebe uzmanı arıyoruz, ekip çalışmasına yatkın.').length, 0);
  check('JD terim: büyük harfli başlıklar alınmaz, kısaltmalar alınır', N.extractJdTerms('GENEL NİTELİKLER: DENEYİM VE CV İLE BAŞVURU. BDDK, KKEG ve SGK bilgisi.').join('|'), 'BDDK|KKEG|SGK');
}

{
  console.log('\nR12: sıra sayısı cümle sonu sayılmaz ("2027 1. dönem")');
  check('sıra sayısı: soru bütün kalır', N.extractCandidateQuestion('2027 1. dönem geçici vergi son günü ne zaman?'), '2027 1. dönem geçici vergi son günü ne zaman?');
  check('sıra sayısı: 3. çeyrek birleşir', N.splitSentences('Peki 3. çeyrek kapanışını nasıl yaparsın?').length, 1);
  check('gerçek cümle sonu hâlâ bölünür', N.splitSentences('Bunu 2019. Sonra ne yaptın?').length, 2);
  check('sayı sonrası büyük harf bölünür', N.splitSentences('Toplam 15. Peki kapanış nasıl?').length, 2);
}

console.log(`\n${pass} başarılı, ${fail} başarısız`);
process.exit(fail ? 1 : 0);
