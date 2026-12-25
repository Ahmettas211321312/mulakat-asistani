// Çekirdek uygulama, ek özellikler ve güncelleme modülü yerel birim testleri (sıfır API çağrısı)
// Çalıştır: node test/core.test.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const EventEmitter = require('events');

const NLP = require('../renderer/nlp.js');
const MUH = require('../renderer/tr_muhasebe_2026.js');
const OZ = require('../renderer/ozellikler.js');
const UPD = require('../updater.js');

let passed = 0;
let failed = 0;
const queue = [];
function test(name, fn) {
  queue.push({ name, fn });
}

const appSrc = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'app.js'), 'utf8');

function extractFn(source, fnName) {
  let start = source.indexOf(`async function ${fnName}(`);
  if (start === -1) start = source.indexOf(`function ${fnName}(`);
  assert.ok(start !== -1, `Fonksiyon bulunamadı: ${fnName}`);
  let depth = 0;
  let begun = false;
  for (let i = start; i < source.length; i++) {
    const ch = source[i];
    if (ch === '{') { depth++; begun = true; }
    else if (ch === '}') {
      depth--;
      if (begun && depth === 0) return source.slice(start, i + 1);
    }
  }
  throw new Error(`Fonksiyon gövdesi kapanmadı: ${fnName}`);
}

// Helium yardımcıları (withThinking / withThinkingReserve / geminiRequest bunları kullanır)
const heliumHelpers = () => [
  appSrc.match(/const HELIUM_RESERVE_TOKENS = \d+;/)[0],
  appSrc.match(/const NO_SAMPLING_MODEL_RE = .*;/)[0],
  appSrc.match(/const NEON_RESERVE_TOKENS = \d+;/)[0], extractFn(appSrc, 'isNeonModel'),
  extractFn(appSrc, 'rejectsSampling'), extractFn(appSrc, 'isHeliumModel'), extractFn(appSrc, 'thinkingOrderFor')
];
console.log('\nİ1 (P0-1 & P1-4): withThinking ve kalıcı gmThinkingModes önbelleği');
test('withThinking: mode="none" olduğunda önceden var olan thinkingConfig alanını tamamen siler', () => {
  const mem = {};
  const storeStub = {
    get: (k, d) => (k in mem ? mem[k] : d),
    set: (k, v) => { mem[k] = v; }
  };
  const code = [
    "const THINKING_MODES_KEY = 'gmThinkingModes';",
    "const THINKING_SAVED = new Set(['level', 'low', 'off']);",
    "const THINKING_ORDER = ['level', 'low', 'default'];",
    ...heliumHelpers(),
    'const thinkingSession = {};',
    extractFn(appSrc, 'savedThinkingModes'),
    extractFn(appSrc, 'getThinkingMode'),
    extractFn(appSrc, 'setThinkingMode'),
    extractFn(appSrc, 'withThinking'),
    'return { getThinkingMode, setThinkingMode, withThinking, thinkingSession };'
  ].join('\n');
  // eslint-disable-next-line no-new-func
  const api = new Function('store', code)(storeStub);

  const dirtyBody = {
    contents: [{ parts: [{ text: 'soru' }] }],
    generationConfig: { maxOutputTokens: 520, temperature: 0.15, thinkingConfig: { thinkingLevel: 'minimal' } }
  };
  const stripped = api.withThinking(dirtyBody, 'none');
  assert.strictEqual(stripped.generationConfig.thinkingConfig, undefined);
  assert.strictEqual(stripped.generationConfig.maxOutputTokens, 520);

  const leveled = api.withThinking({ generationConfig: { maxOutputTokens: 280 } }, 'level');
  assert.deepStrictEqual(leveled.generationConfig.thinkingConfig, { thinkingLevel: 'minimal' });

  // 'low' ve son çare 'off' kalıcı kaydedilir ve yeni oturumda okunur
  api.setThinkingMode('gemini-flash-lite-latest', 'off');
  assert.strictEqual(mem.gmThinkingModes['gemini-flash-lite-latest'], 'off');
  delete api.thinkingSession['gemini-flash-lite-latest'];
  assert.strictEqual(api.getThinkingMode('gemini-flash-lite-latest'), 'off');
  api.setThinkingMode('gemini-3.8-flash', 'low');
  delete api.thinkingSession['gemini-3.8-flash'];
  assert.strictEqual(api.getThinkingMode('gemini-3.8-flash'), 'low');
  // 'none' (geçici, ayarsız) kaydedilmez
  api.setThinkingMode('x-model', 'none');
  assert.strictEqual(mem.gmThinkingModes['x-model'], undefined);
});

console.log('\nRegresyon: EN cevap 8–10 kelimede kesilip "…" alıyordu (thinking 264 tok, maxOutputTokens 280)');
const THINK_CONSTS = ["const THINKING_MODES_KEY = 'gmThinkingModes';", "const THINKING_ORDER = ['level', 'low', 'default'];",
  'const THINKING_SAVED = new Set(THINKING_ORDER);', "const THINKING_LEGACY = { none: 'low', off: 'low', budget0: 'level' };",
  'const THINKING_RESERVE_TOKENS = 512; const MIN_OUTPUT_TOKENS = 1024;', 'const thinkingSession = {};', ...heliumHelpers()];

test('Kaynak sabitleri: tavan ≥ 1024, zincir minimal → low → default (bütçe yok), eski kayıt eşlemesi', () => {
  assert.ok(/const MIN_OUTPUT_TOKENS = (\d+);/.test(appSrc) && Number(appSrc.match(/const MIN_OUTPUT_TOKENS = (\d+);/)[1]) >= 1024);
  assert.ok(appSrc.includes("const THINKING_ORDER = ['level', 'low', 'default'];"));
  assert.ok(appSrc.includes("const THINKING_LEGACY = { none: 'low', off: 'low', budget0: 'level' };"));
  assert.ok(!/thinkingBudget|thinking_budget/i.test(appSrc), 'app.js bütçe parametresi içermez');
  assert.ok(appSrc.includes("const DEFAULT_MODEL = 'gemini-helium';"), 'varsayılan model: Helium');
  assert.ok(appSrc.includes("const DEFAULT_FALLBACK_MODEL = 'gemini-3-flash-preview';"), 'yedek: gemini-3-flash-preview');
  // Cevaba " …" ekleyen tek nokta MAX_TOKENS'a bağlı; başka cevap budayıcı yok
  assert.strictEqual((appSrc.match(/\$\{fin\} …/g) || []).length, 1);
  assert.ok(/finishReason === 'MAX_TOKENS' && !\/\[\.!\?…\]\$\/\.test\(fin\)/.test(appSrc));
  assert.ok(!/trimAtWordBoundary\([^)]*(job\.text|fin|finalText|fullReply)/.test(appSrc), 'cevap metni kelime sınırıyla budanmaz');
});

test('Eski gmThinkingModes kayıtları HIGH\'a kilitlenmez: "none" ve "off" → low, "budget0" → minimal; yeni kayıtlar okunur', () => {
  const mem = { gmThinkingModes: { a: 'none', b: 'off', c: 'level', d: 'budget0', e: 'default', f: 'saçma' } };
  const code = [...THINK_CONSTS, ...['savedThinkingModes', 'getThinkingMode', 'setThinkingMode', 'withThinking'].map((f) => extractFn(appSrc, f)),
    'return { getThinkingMode, setThinkingMode, withThinking };'].join('\n');
  // eslint-disable-next-line no-new-func
  const api = new Function('store', code)({ get: (k, d) => (k in mem ? mem[k] : d), set: (k, v) => { mem[k] = v; } });
  assert.deepStrictEqual(['a', 'b', 'c', 'd', 'e', 'f'].map(api.getThinkingMode), ['low', 'low', 'level', 'level', 'default', 'level']);
  assert.deepStrictEqual(api.withThinking({ generationConfig: {} }, 'level').generationConfig.thinkingConfig, { thinkingLevel: 'minimal' });
  assert.deepStrictEqual(api.withThinking({ generationConfig: {} }, 'low').generationConfig.thinkingConfig, { thinkingLevel: 'low' });
  assert.deepStrictEqual(api.withThinking({ generationConfig: {} }, 'budget0').generationConfig.thinkingConfig, { thinkingLevel: 'low' });
  assert.strictEqual(api.withThinking({ generationConfig: { thinkingConfig: { thinkingLevel: 'high' } } }, 'default').generationConfig.thinkingConfig, undefined);
  api.setThinkingMode('g', 'none');
  assert.strictEqual(mem.gmThinkingModes.g, undefined, "geçici 'none' kaydedilmez");
});

test('Tavan: her cevap isteği ≥ 1024; minimal/low düşünmede +512 pay; sondaya dokunulmaz; girdi değişmez', () => {
  // eslint-disable-next-line no-new-func
  const api = new Function([...THINK_CONSTS, extractFn(appSrc, 'withThinkingReserve'), 'return withThinkingReserve;'].join('\n'))();
  const body = { contents: [], generationConfig: { maxOutputTokens: 280, temperature: 0.15 } };
  for (const mode of ['level', 'low', 'budget0', 'default', 'none']) assert.ok(api(body, mode).generationConfig.maxOutputTokens >= 1024, mode);
  assert.strictEqual(api({ generationConfig: { maxOutputTokens: 1280 } }, 'level').generationConfig.maxOutputTokens, 1792);
  assert.strictEqual(api({ generationConfig: { maxOutputTokens: 1280 } }, 'budget0').generationConfig.maxOutputTokens, 1280);
  assert.strictEqual(api({ generationConfig: { maxOutputTokens: 8 } }, 'level').generationConfig.maxOutputTokens, 8, 'sonda');
  assert.strictEqual(body.generationConfig.maxOutputTokens, 280, 'girdi değiştirilmez');
  // Ekrandaki olay: 264 düşünme tokenı → cevaba yine ≥ 760 token kalır (65–85 kelime ≈ 120 token)
  assert.ok(api(body, 'level').generationConfig.maxOutputTokens - 264 >= 760);
});

async function thinkRequest(rejects, model, mem) {
  const sent = [];
  const code = [...THINK_CONSTS, "const GEMINI_API = 'https://x/v1beta/models';",
    ...['savedThinkingModes', 'getThinkingMode', 'setThinkingMode', 'withThinking', 'withThinkingReserve'].map((f) => extractFn(appSrc, f)),
    extractFnObjParams(appSrc, 'geminiRequest'), 'return geminiRequest;'].join('\n');
  // eslint-disable-next-line no-new-func
  const geminiRequest = new Function('store', 'ipcFetch', 'primaryModel', 'console', code)(
    { get: (k, d) => (k in mem ? mem[k] : d), set: (k, v) => { mem[k] = v; } },
    async (_url, o) => {
      const g = JSON.parse(o.body).generationConfig;
      sent.push(g);
      const tc = g.thinkingConfig || {};
      const key = tc.thinkingLevel || (tc.thinkingBudget === 0 ? 'budget0' : '');
      const bad = rejects.includes(key);
      return { ok: !bad, status: bad ? 400 : 200, clone: () => ({ text: async () => 'Invalid thinking config for this model' }) };
    }, () => 'm', { warn() {} });
  const res = await geminiRequest({ body: { generationConfig: { maxOutputTokens: 280 } }, model, fastThinking: true, key: 'k' });
  const tag = (g) => (g.thinkingConfig ? g.thinkingConfig.thinkingLevel || `budget${g.thinkingConfig.thinkingBudget}` : 'yok');
  return { res, steps: sent.map((g) => [tag(g), g.maxOutputTokens]) };
}

test('geminiRequest: Gemini 3 → minimal (tek istek); 3.x minimal\'siz → low; ikisini de reddeden → ayarsız; hepsi ≥1024', async () => {
  const mem = {};
  const g3 = await thinkRequest(['budget0'], 'gemini-3-flash-preview', mem);
  assert.deepStrictEqual(g3.steps, [['minimal', 1024]]);
  assert.strictEqual(mem.gmThinkingModes['gemini-3-flash-preview'], 'level');
  const g38 = await thinkRequest(['minimal'], 'gemini-3.8-flash', mem);
  assert.deepStrictEqual(g38.steps, [['minimal', 1024], ['low', 1024]]);
  assert.strictEqual(mem.gmThinkingModes['gemini-3.8-flash'], 'low');
  const g25 = await thinkRequest(['minimal', 'low'], 'gemini-2.5-flash', mem);
  assert.deepStrictEqual(g25.steps, [['minimal', 1024], ['low', 1024], ['yok', 1024]]);
  assert.strictEqual(mem.gmThinkingModes['gemini-2.5-flash'], 'default');
  const none = await thinkRequest(['minimal', 'low', 'budget0'], 'x-flash', mem);
  assert.deepStrictEqual(none.steps.map((x) => x[0]), ['minimal', 'low', 'yok']);
  assert.ok(none.res.ok && none.steps[2][1] >= 1024);
  assert.strictEqual(mem.gmThinkingModes['x-flash'], 'default');
  // Eski 'none' kaydı olan model: minimal'i yeniden denemeden doğrudan low (ilk canlı soruda 400 gecikmesi yok)
  const legacy = await thinkRequest(['minimal'], 'eski-model', { gmThinkingModes: { 'eski-model': 'none' } });
  assert.deepStrictEqual(legacy.steps, [['low', 1024]]);
});

test('Model geçişi: düşünmeyi azaltamayan model elle geçişte reddedilir, otomatikte son çaredir', () => {
  assert.ok(/r\.ok && r\.mode !== 'default'/.test(extractFn(appSrc, 'switchToLatestModel')));
  assert.ok(/r\.mode === 'default'\) \{ lastResort/.test(extractFn(appSrc, 'autoReplaceModel')));
});

console.log('\nİ2 (P0-2): sameQuestion ve isDuplicateQuestion tek haneli rakam kilidi');
test('KDV-1 ve KDV-2 spekülasyonda aynı soru sayılmaz ve 8 sn içinde mükerrer diye yutulmaz', () => {
  const state = { norm: '', at: 0 };
  const code = [
    'const DEDUP_WINDOW_MS = 8000;',
    'let lastAnsweredNorm = ""; let lastAnsweredAt = 0;',
    extractFn(appSrc, 'isDuplicateQuestion'),
    extractFn(appSrc, 'sameQuestion'),
    'return { sameQuestion, isDuplicateQuestion, setLast(n, t) { lastAnsweredNorm = n; lastAnsweredAt = t; } };'
  ].join('\n');
  // eslint-disable-next-line no-new-func
  const api = new Function('tokenSet', 'sameNumbers', 'jaccard', code)(NLP.tokenSet, NLP.sameNumbers, NLP.jaccard);

  const q1 = NLP.normalizeText('KDV-1 beyannamesi ne zaman verilir?');
  const q2 = NLP.normalizeText('KDV-2 beyannamesi ne zaman verilir?');
  assert.strictEqual(api.sameQuestion(q1, q2), false);
  assert.strictEqual(api.sameQuestion(q1, NLP.normalizeText('KDV 1 beyannamesi ne zaman verilir')), true);

  const now = Date.now();
  api.setLast(q1, now - 1500);
  assert.strictEqual(api.isDuplicateQuestion(q2, now), false);
  assert.strictEqual(api.isDuplicateQuestion(q1, now), true);
  void state;
});

console.log('\nİ4 (P1-3): Prompt & Token diyeti (kişisel soruda MUH_RULES yok, teknik soruda var)');
test('buildAnswerBody: İK sorusunda MUH_RULES eklenmez, teknik soruda eklenir ve thinkingConfig sabit yazılmaz', () => {
  const storeStub = { get: (_k, d) => d };
  const code = [
    'const DEFAULT_CV = "CV"; const PROMPT_CV_CHARS = 700; const PROMPT_JD_CHARS = 350; const PROMPT_NOTES_CHARS = 300; const MAX_PENDING_CHARS = 600;',
    'const activeCompanyKey = "Genel"; const MUH_RULES = MUH.PROMPT_RULES;',
    'let lastAccIds = []; let lastAccAt = 0; const ACC_FOLLOWUP_MS = 180000; const MIN_OUTPUT_TOKENS = 1024;',
    'function buildRecentContext() { return ""; }',
    'function getCompanyProfile() { return {}; }',
    extractFn(appSrc, 'accountingContextFor'),
    extractFn(appSrc, 'buildAnswerBody'),
    'return { buildAnswerBody };'
  ].join('\n');
  // eslint-disable-next-line no-new-func
  const { buildAnswerBody } = new Function('store', 'NLP', 'MUH', code)(storeStub, NLP, MUH);

  const hrJob = { q: 'En büyük zayıf yönün nedir?', isEn: false, isManual: false, speculative: false, cfg: { cardType: 'personal', trRule: '2 akıcı cümle.' } };
  const hrBody = buildAnswerBody(hrJob);
  const hrSys = hrBody.systemInstruction.parts[0].text;
  assert.ok(!hrSys.includes('TEKNİK SORU KALİTE KURALLARI'), 'İK sorusunda muhasebe kuralları olmamalı');
  assert.strictEqual(hrBody.generationConfig.maxOutputTokens, 1024, 'kişisel soruda da tavan ≥ 1024 (eskiden 280 → thinking cevabı kesiyordu)');
  assert.strictEqual(hrBody.generationConfig.thinkingConfig, undefined);

  const techJob = { q: 'KDV-2 beyannamesi ne zaman verilir?', isEn: false, isManual: false, speculative: false, cfg: { cardType: 'tech', trRule: 'teknik' } };
  const techBody = buildAnswerBody(techJob);
  const techSys = techBody.systemInstruction.parts[0].text;
  assert.ok(techSys.includes('TEKNİK SORU KALİTE KURALLARI'), 'Teknik soruda muhasebe kuralları olmalı');
  assert.ok(techJob.strip.includes('360'), 'Ö2 yevmiye şeridi oluşturulmalı');
  assert.strictEqual(techBody.generationConfig.thinkingConfig, undefined);
  assert.ok(techBody.generationConfig.maxOutputTokens >= 1024);
  const enJob = { q: 'Do you know about our company?', isEn: true, isManual: false, speculative: false, cfg: { cardType: 'personal', enRule: '2 sentences.' } };
  assert.ok(buildAnswerBody(enJob).generationConfig.maxOutputTokens >= 1024, 'EN kişisel soru (ekrandaki kesilen cevap)');

  // Teknik soruda 'ornek ver' / 'impact' STAR'a dusup mevzuat kurallarini ezmez; gercek kisisel STAR ve elle zorlanan STAR korunur
  const techEx = { q: "KDV-2'ye somut örnek verir misin?", isEn: false, isManual: false, speculative: false, cfg: { cardType: 'star', badge: 'STAR', trRule: 'STAR SAP FI/MM' } };
  const techExBody = buildAnswerBody(techEx);
  assert.strictEqual(techEx.isTech, true);
  assert.strictEqual(techEx.cfg.cardType, 'tech');
  assert.ok(techExBody.systemInstruction.parts[0].text.includes('TEKNİK SORU KALİTE KURALLARI'));
  assert.ok(!techExBody.contents[0].parts[0].text.includes('STAR SAP FI/MM'));
  const enImp = { q: 'What is the impact of IFRS 16 on EBITDA?', isEn: true, isManual: false, speculative: false, cfg: { cardType: 'star', badge: 'STAR', enRule: 'STAR SAP FI/MM' } };
  assert.strictEqual(buildAnswerBody(enImp).systemInstruction.parts[0].text.includes('TECHNICAL QUALITY RULES'), true);
  assert.strictEqual(enImp.isTech, true);
  const realStar = { q: "KPMG'de mutabakatta hata yakaladığın bir durumu örnek verir misin?", isEn: false, isManual: false, speculative: false, cfg: { cardType: 'star', badge: 'STAR', trRule: 'STAR' } };
  buildAnswerBody(realStar);
  assert.strictEqual(realStar.isTech, false);
  assert.strictEqual(realStar.cfg.cardType, 'star');
  const forcedStar = { q: 'KDV-1 nedir?', isEn: false, isManual: false, speculative: false, cfg: { cardType: 'star', badge: 'STAR', forced: true, trRule: 'STAR' } };
  buildAnswerBody(forcedStar);
  assert.strictEqual(forcedStar.isTech, false);
});

console.log('\nRegresyon (canlı test 18.12.2026): DOĞAL moda düşen teknik sorular TEKNİK olur, ERP yasağı ve referans eklenir');
test('3\'lü eşleştirme ve yazım hatalı "kapnış" soruları: NLP tech, buildAnswerBody TEKNİK rozet + MUH_RULES (ERP yasağı) + referans', () => {
  const storeStub = { get: (_k, d) => d };
  const code = [
    'const DEFAULT_CV = "CV: SAP FI/MM, Logo, Luca"; const PROMPT_CV_CHARS = 700; const PROMPT_JD_CHARS = 350; const PROMPT_NOTES_CHARS = 300; const MAX_PENDING_CHARS = 600;',
    'const activeCompanyKey = "Genel"; const MUH_RULES = MUH.PROMPT_RULES;',
    'let lastAccIds = []; let lastAccAt = 0; const ACC_FOLLOWUP_MS = 180000; const MIN_OUTPUT_TOKENS = 1024;',
    'function buildRecentContext() { return ""; }',
    'function getCompanyProfile() { return {}; }',
    extractFn(appSrc, 'accountingContextFor'),
    extractFn(appSrc, 'buildAnswerBody'),
    'return { buildAnswerBody };'
  ].join('\n');
  const { buildAnswerBody } = new Function('store', 'NLP', 'MUH', code)(storeStub, NLP, MUH);
  const cases = [
    ['Sipariş, irsaliye ve fatura arasında fiyat veya miktar farkı çıkarsa muhasebe kontrolünü nasıl yaparsın?', ['ödeme blokajı', 'alacak dekontu']],
    ['Ay sonu kapnışlarını nasıl yaparsın?', ["MUHSGK 26'sı", '120→340']]
  ];
  for (const [q, mustRef] of cases) {
    assert.strictEqual(NLP.detectQuestionType(q), 'tech', q);
    // Eski davranış: DOĞAL (personal) kartla gelse bile TEKNİK'e çekilir
    const job = { q, isEn: false, isManual: false, speculative: false, cfg: { cardType: 'personal', badge: 'DOĞAL', trRule: '2 akıcı cümle.' } };
    const body = buildAnswerBody(job);
    const sys = body.systemInstruction.parts[0].text;
    const user = body.contents[0].parts[0].text;
    assert.strictEqual(job.isTech, true, q);
    assert.strictEqual(job.cfg.cardType, 'tech', q);
    assert.strictEqual(job.cfg.badge, 'TEKNİK', q);
    assert.ok(sys.includes('TEKNİK SORU KALİTE KURALLARI') && sys.includes('sorulmadıkça SAP/Logo/Orka gibi ERP adı verme'), q);
    assert.ok(!user.includes('2 akıcı cümle.'), 'DOĞAL biçim kuralı kullanılmaz');
    mustRef.forEach((m) => assert.ok(user.includes(m), `${q}: ${m}`));
    assert.ok(body.generationConfig.maxOutputTokens >= 1024 && body.generationConfig.temperature === 0.1);
  }
  // İK sorusu DOĞAL kalır
  const hr = { q: 'Kendinizden bahseder misiniz?', isEn: false, isManual: false, speculative: false, cfg: { cardType: 'personal', badge: 'DOĞAL', trRule: '2 akıcı cümle.' } };
  buildAnswerBody(hr);
  assert.strictEqual(hr.isTech, false);
  assert.strictEqual(hr.cfg.badge, 'DOĞAL');
  assert.strictEqual(NLP.detectQuestionType('Maaş beklentiniz nedir?'), 'personal');
  assert.strictEqual(NLP.detectQuestionType('Ay sonunda maaşlar ne zaman yatar?'), 'personal');
});

console.log('\nİ5 (P1-6): Deepgram Flux TurnResumed ve 80 ms (2560 B) tampon çerçeveleme');
test('fluxToResult TurnResumed döndürür; flushPipelineRing 4×640B parçayı tek 2560B çerçevede yollar', () => {
  const code = [
    'const FLUX_CHUNK_BYTES = 2560;',
    extractFn(appSrc, 'fluxToResult'),
    extractFn(appSrc, 'fluxQueue'),
    extractFn(appSrc, 'flushPipelineRing'),
    'return { fluxToResult, fluxQueue, flushPipelineRing };'
  ].join('\n');
  // eslint-disable-next-line no-new-func
  const { fluxToResult, flushPipelineRing } = new Function(code)();

  const h = { flux: true, fluxLast: '' };
  assert.deepStrictEqual(fluxToResult(h, { event: 'TurnResumed' }), { type: 'TurnResumed' });
  assert.strictEqual(fluxToResult(h, { event: 'StartOfTurn' }).type, 'SpeechStarted');

  const sent = [];
  const fluxHandle = { flux: true, fluxBuf: [], fluxBytes: 0, socket: { send: (b) => sent.push(b.byteLength) } };
  const pipe = {
    ring: [new Uint8Array(640), new Uint8Array(640), new Uint8Array(640), new Uint8Array(640), new Uint8Array(640)],
    ringBytes: 3200
  };
  flushPipelineRing(pipe, fluxHandle);
  assert.deepStrictEqual(sent, [2560]);
  assert.strictEqual(fluxHandle.fluxBytes, 640); // kalan 20 ms sonraki sesle birleşmek üzere korunur
  assert.strictEqual(pipe.ring.length, 0);
});

console.log('\nP1-10: ozellikler.js saf fonksiyonları (trNumWordsToDigits, mzParse, pickStarStory, latencyStats)');
test('trNumWordsToDigits: Türkçe sayı sözcüklerini ve muhasebeci kısaltmalarını 3 haneli TDHP koduna çevirir', () => {
  assert.strictEqual(OZ.trNumWordsToDigits('yüz doksan bir ile üç yüz doksan bir mahsup edilir'), '191 ile 391 mahsup edilir');
  assert.strictEqual(OZ.trNumWordsToDigits('üç altmış ve altı doksan bir hesapları'), '360 ve 691 hesapları');
  assert.strictEqual(OZ.trNumWordsToDigits('dört yüz yetmiş iki kıdem karşılığı'), '472 kıdem karşılığı');
  // Ö4 checkSpokenCodes ile uçtan uca entegrasyon
  const chk = MUH.checkSpokenCodes(OZ.trNumWordsToDigits('yüz doksan bir üç doksan bir yüz doksan ve üç altmış'), ['kdv1']);
  assert.deepStrictEqual(chk.missing, []);
});
test('mzParse: yalnızca blokta tek satırda birebir geçen düzeltmeleri kabul eder', () => {
  const blockText = MUH.blockFullText('dis_ticaret');
  const raw = 'Sonuç:\n[{"eski":"31.01.2027","yeni":"31.01.2028","kaynak":"https://www.gib.gov.tr/duyuru","aciklama":"Süre uzatıldı"},{"eski":"OLMAYAN METİN","yeni":"X"}]';
  const parsed = OZ.mzParse(raw, 'dis_ticaret', blockText);
  assert.strictEqual(parsed.length, 1);
  assert.strictEqual(parsed[0].yeni, '31.01.2028');
  assert.strictEqual(parsed[0].kaynak, 'https://www.gib.gov.tr/duyuru');
});
test('pickStarStory: [rakam ekle] yer tutucusunu maskeler, alakasız soruda boş döner', () => {
  const stories = ['Mutabakat Otomasyonu | Durum: Borusan kapanış | Eylem: Power Query kurdum | Sonuç: [rakam ekle] gün kısaldı'];
  const hit = OZ.pickStarStory('Borusan mutabakat sürecinde yaptığın otomasyonu anlat', stories);
  assert.ok(hit.includes('(rakam belirtilmemiş; rakam verme)') && !hit.includes('[rakam ekle]'));
  assert.strictEqual(OZ.pickStarStory('Maaş beklentin nedir?', stories), '');
});
test('summaryTechSection & latencyStats: eksik kod raporu ve darboğaz teşhisi', () => {
  const rep = OZ.summaryTechSection([{ q: 'KDV-1 ne zaman?', a: '191 ve 391 kullanılır.', spoken: 'yüz doksan bir ve üç doksan bir hesaplarını mahsup ederek beyannameyi veririm', mevzuat: ['kdv1'] }]);
  assert.ok(rep.includes('söylemediğin kod: 190, 360'));

  // | alternatifli mustCodes: sözle söylenen "yedi yüz kırk" 770/740/153 grubunu karşılar; eksik grup okunur etiketle yazılır
  const repAlt = OZ.summaryTechSection([
    { q: 'KDV-2 nedir?', a: 'x', spoken: 'yedi yüz kırk borç, yüz doksan bir borç, üç altmış ve üç yüz yirmi alacak yazarım', mevzuat: ['kdv2_tevkifat'] },
    { q: 'Bordro kaydı?', a: 'x', spoken: 'net ücreti üç yüz otuz beş ve stopajı üç altmış hesabına yazarım burada', mevzuat: ['bordro_muhsgk'] }
  ]);
  assert.ok(!repAlt.includes('KDV-2 nedir?'), 'KDV-2 eksiksiz sayılmalı');
  assert.ok(repAlt.includes('Bordro kaydı? → söylemediğin kod: 770/720/740/760, 361'), repAlt);
  assert.ok(!repAlt.includes('|'), 'ham | gösterilmez');

  const st = OZ.latencyStats([
    { stt: 320, first: 480, total: 2100, model: 'gemini-3-flash-preview', spec: true, fallback: false },
    { stt: 400, first: 550, total: 2400, model: 'gemini-3-flash-preview', spec: false, fallback: false }
  ]);
  assert.strictEqual(st.ok, 2);
  assert.ok(st.bottleneck.includes('Dengeli'));
});

console.log('\nP1-10: updater.js otomatik güncelleme güvenlik kilitleri');
test('updater: geliştirme modunda ve yer tutucu owner ile kapalı; görüşme sürerken yeniden başlatmaz', () => {
  assert.strictEqual(UPD.setupAutoUpdate({ app: { isPackaged: false, getVersion: () => '1.3.0' } }).state.status, 'off');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'copilot-upd-'));
  try {
    fs.writeFileSync(path.join(tmpDir, 'app-update.yml'), `provider: github\nowner: ${UPD.PLACEHOLDER}\nrepo: copilot-pro-releases\n`, 'utf8');
    assert.strictEqual(UPD.setupAutoUpdate({ app: { isPackaged: true, getVersion: () => '1.3.0' }, resourcesPath: tmpDir }).state.status, 'off');

    fs.writeFileSync(path.join(tmpDir, 'app-update.yml'), 'provider: github\nowner: ahmettas\nrepo: copilot-pro-releases\n', 'utf8');
    const fakeAuto = new EventEmitter();
    let installed = false;
    fakeAuto.checkForUpdates = () => Promise.resolve();
    fakeAuto.quitAndInstall = () => { installed = true; };

    let listening = true;
    const u = UPD.setupAutoUpdate({
      app: { isPackaged: true, getVersion: () => '1.3.0' },
      resourcesPath: tmpDir,
      isListening: () => listening,
      loadUpdater: () => ({ autoUpdater: fakeAuto })
    });
    assert.strictEqual(u.state.status, 'idle');
    fakeAuto.emit('update-available', { version: '1.4.0' });
    assert.strictEqual(u.state.status, 'downloading');
    fakeAuto.emit('update-downloaded', { version: '1.4.0' });
    assert.strictEqual(u.state.status, 'ready');
    // Dinleme (canlı mülakat) aktifken ASLA yeniden başlatmaz
    assert.strictEqual(u.install(), false);
    assert.strictEqual(installed, false);
    // Dinleme kapanınca kurulum onaylanır
    listening = false;
    assert.strictEqual(u.install(), true);
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }
  assert.ok(UPD.shortError(new Error('HTTP 404 Not Found')).includes('Sürüm bulunamadı'));
});

console.log('\nÖ3 & İ8: refineAnswer ERP yasağı ve refineLatestCard kurtarma kısayolu');
test('refineAnswer: teknik soruda ERP adı dayatmaz; refineLatestCard en son meşgul olmayan kartı tetikler', async () => {
  let capturedPrompt = '';
  const code = [
    'const store = { get: () => "fake-key" };',
    'const langSelect = { value: "tr" };',
    'const lastDetectedLang = "tr";',
    'const sessionHistory = [];',
    'const teleprompter = false;',
    'const window = { KALITE: require("../renderer/kalite.js") };',
    'const MUH_RULES = MUH.PROMPT_RULES;',
    'function showToast() {}',
    'function getRaw(el) { return el.textContent || ""; }',
    'function setAnswerText(el, t) { el.textContent = t; }',
    'function saveCompanyHistory() {}',
    'function scrollCardIntoView() {}',
    'async function geminiGenerateText(opts) { onPrompt(opts.body.contents[0].parts[0].text); return { text: "Yenilenmiş cevap." }; }',
    extractFn(appSrc, 'refineAnswer'),
    extractFn(appSrc, 'refineLatestCard'),
    'return { refineAnswer, refineLatestCard };'
  ].join('\n');

  let pickedCard = null;
  const fakeCards = [
    { classList: { contains: () => false }, _refineTrigger: (act) => { pickedCard = 'first:' + act; } },
    { classList: { contains: (c) => c === 'busy' }, _refineTrigger: () => { pickedCard = 'busy'; } }
  ];
  const answerBoxStub = { querySelectorAll: () => fakeCards };
  // eslint-disable-next-line no-new-func
  const api = new Function('require', 'NLP', 'MUH', 'answerBox', 'onPrompt', code)(
    require, NLP, MUH, answerBoxStub, (p) => { capturedPrompt = p; }
  );

  api.refineLatestCard('shorten');
  assert.strictEqual(pickedCard, 'first:shorten');

  const cardStub = { classList: { contains: () => false, add() {}, remove() {} } };
  const ansStub = { textContent: '191 ve 391 hesaplar mahsup edilir.' };
  await api.refineAnswer('KDV-1 beyannamesi ne zaman verilir?', 'example', ansStub, cardStub, null, []);
  assert.ok(capturedPrompt.includes('ERP adı ASLA verme'), 'Teknik soruda ERP yasağı korunmalı');
  assert.ok(!capturedPrompt.includes('SAP FI/MM veya Excel adımı'), 'SAP FI/MM dayatılmamalı');
});

console.log('\nModel tarayıcı: en güncel kararlı Flash, "Güncel Modele Geç", 404 → otomatik düşüş');
const MODEL_LIST = ['gemini-3-flash-preview', 'gemini-3.8-flash', 'gemini-3.7-flash', 'gemini-3.7-flash-001', 'gemini-3.6-flash', 'gemini-3.5-flash',
  'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.1-flash-image', 'gemini-3.1-flash-lite-image', 'gemini-3.1-flash-live-preview', 'gemini-3.1-flash-tts-preview',
  'gemini-2.5-flash', 'gemini-2.5-flash-preview-09-2025', 'gemini-2.5-flash-native-audio-preview-12-2025', 'gemini-2.5-flash-preview-tts', 'gemini-2.5-flash-lite',
  'gemini-flash-latest', 'gemini-flash-lite-latest', 'gemini-3.1-pro-preview', 'gemini-omni-flash'];
const MODEL_FNS = ['parseGeminiModel', 'compareGeminiModels', 'rankStableFlash', 'newerStableFlash', 'isModelGoneError', 'buildModelScan'];
function modelApi(extra = [], params = {}) {
  const code = ["const MODEL_SCAN_KEY = 'gmModelScan';", "const MODEL_SWITCH_KEY = 'gmModelSwitch';", "const DEFAULT_MODEL = 'gemini-3-flash-preview';",
    ...MODEL_FNS.map((f) => extractFn(appSrc, f)), ...extra.map((f) => (f.includes('(') || f.startsWith('const') ? f : extractFn(appSrc, f))),
    `return { ${[...MODEL_FNS, ...extra.filter((f) => !f.includes('(') && !f.startsWith('const'))].join(', ')} };`].join('\n');
  // eslint-disable-next-line no-new-func
  return new Function(...Object.keys(params), code)(...Object.values(params));
}

test('Model adı ayrıştırma: yalnız metin Flash/Flash-Lite; image/live/tts/native-audio/pro/takma ad aday değil', () => {
  const A = modelApi();
  assert.deepStrictEqual(A.parseGeminiModel('models/gemini-3.7-flash'), { name: 'gemini-3.7-flash', major: 3, minor: 7, lite: false, stable: true, pinned: false });
  assert.strictEqual(A.parseGeminiModel('gemini-3-flash-preview').stable, false);
  assert.strictEqual(A.parseGeminiModel('gemini-3.5-flash-lite').lite, true);
  assert.strictEqual(A.parseGeminiModel('gemini-3.7-flash-001').pinned, true);
  for (const m of ['gemini-3.1-flash-image', 'gemini-3.1-flash-lite-image', 'gemini-3.1-flash-live-preview', 'gemini-3.1-flash-tts-preview', 'gemini-2.5-flash-native-audio-preview-12-2025',
    'gemini-2.5-flash-preview-tts', 'gemini-flash-latest', 'gemini-3.1-pro-preview', 'gemini-omni-flash', '']) assert.strictEqual(A.parseGeminiModel(m), null, m);
});

test('En güncel kararlı Flash: 3.8 > 3.7 > 3.7-001 …; Lite ayrı sıralanır; preview listeye girmez', () => {
  const A = modelApi();
  assert.deepStrictEqual(A.rankStableFlash(MODEL_LIST, false), ['gemini-3.8-flash', 'gemini-3.7-flash', 'gemini-3.7-flash-001', 'gemini-3.6-flash', 'gemini-3.5-flash', 'gemini-2.5-flash']);
  assert.deepStrictEqual(A.rankStableFlash(MODEL_LIST, true), ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-2.5-flash-lite']);
  assert.deepStrictEqual(A.rankStableFlash(null), []);
});

test('Daha yeni sürüm önerisi: preview → kararlı yeni sürüm; eskiye, takma ada ya da aynı sürüme öneri yok', () => {
  const A = modelApi();
  assert.strictEqual(A.newerStableFlash('gemini-3-flash-preview', MODEL_LIST), 'gemini-3.8-flash');
  assert.strictEqual(A.newerStableFlash('gemini-3.8-flash', MODEL_LIST), '');
  assert.strictEqual(A.newerStableFlash('gemini-3.7-flash-001', MODEL_LIST), 'gemini-3.8-flash');
  assert.strictEqual(A.newerStableFlash('gemini-3.1-flash-lite', MODEL_LIST), 'gemini-3.5-flash-lite', 'lite → lite');
  assert.strictEqual(A.newerStableFlash('gemini-flash-latest', MODEL_LIST), '', 'takma ad kıyaslanmaz');
  assert.strictEqual(A.newerStableFlash('gemini-3-flash-preview', ['gemini-2.5-flash']), '', 'eski kararlı sürüm önerilmez');
  assert.strictEqual(A.newerStableFlash('gemini-3.8-flash-preview', ['gemini-3.8-flash']), 'gemini-3.8-flash', 'aynı sürümün kararlısı önerilir');
  assert.strictEqual(A.newerStableFlash('gemini-3.8-flash', ['gemini-3.8-flash-001']), '', 'sabitlenmiş eş sürüm "yeni" sayılmaz');
});

test('Kaldırılmış model algısı: 404/410 ve "no longer available/deprecated"; 429/503/thinking hatası değil', () => {
  const A = modelApi();
  assert.ok(A.isModelGoneError(404, 'models/gemini-3-flash-preview is not found for API version v1beta'));
  assert.ok(A.isModelGoneError(410, ''));
  assert.ok(A.isModelGoneError(400, 'This model models/gemini-2.0-flash is no longer available. Please update your code'));
  assert.ok(A.isModelGoneError(403, 'Model has been deprecated'));
  assert.ok(!A.isModelGoneError(429, 'quota'));
  assert.ok(!A.isModelGoneError(503, 'overloaded'));
  assert.ok(!A.isModelGoneError(400, 'thinking_level is not supported for this model'));
});

// extractFn ilk "{...}" bloğunda durur; parametreleri nesne olarak alan fonksiyonlarda gövde ") {" sonrasından başlar
function extractFnObjParams(source, fnName) {
  const start = source.indexOf(`async function ${fnName}(`);
  assert.ok(start !== -1, `Fonksiyon bulunamadı: ${fnName}`);
  const body = source.indexOf(') {\n', start) + 2;
  let depth = 0;
  for (let i = body; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}' && --depth === 0) return source.slice(start, i + 1);
  }
  throw new Error(`Fonksiyon gövdesi kapanmadı: ${fnName}`);
}

function fallbackHarness(responses, swapTo) {
  const reqs = [];
  const swaps = [];
  const res = (status, msg = '') => ({ ok: status === 200, status, msg, headers: { get: () => null } });
  const code = ['const FIRST_TOKEN_TIMEOUT_MS = 5000;', 'const RETRYABLE_STATUS = new Set([408, 429, 500, 502, 503, 504]);', 'const modelCooldownUntil = {};', 'const thinkingObserved = {};',
    'const GROUNDING_FAIL_STATUS = new Set([400, 403, 429]); const groundingOff = {};', extractFn(appSrc, 'hasSearchTool'), extractFn(appSrc, 'withoutSearch'),
    extractFn(appSrc, 'isModelGoneError'), extractFnObjParams(appSrc, 'streamWithFallback'), 'return { streamWithFallback, modelCooldownUntil };'].join('\n');
  // eslint-disable-next-line no-new-func
  const api = new Function('modelChain', 'geminiRequest', 'readApiError', 'streamGeminiSSE', 'delay', 'abortError', 'replaceGoneModel', code)(
    () => responses.chain.slice(),
    async ({ model }) => { reqs.push(model); const r = responses[model]; return res(r ? r[0] : 404, r ? r[1] : 'not found'); },
    async (r) => `HTTP ${r.status}${r.msg ? ' — ' + r.msg : ''}`,
    async (r, onChunk) => { onChunk('cevap'); return { finishReason: 'STOP' }; },
    async () => {},
    () => Object.assign(new Error('abort'), { name: 'AbortError' }),
    async (m) => { swaps.push(m); return swapTo; }
  );
  const run = () => api.streamWithFallback({ body: {}, signal: new AbortController().signal, onChunk: () => false });
  return { run, reqs, swaps, api };
}

test('404 (birincil kaldırıldı) + yedek var → aynı cevap yedekten gelir, değişim arka planda başlar', async () => {
  const h = fallbackHarness({ chain: ['gemini-3-flash-preview', 'gemini-flash-lite-latest'], 'gemini-3-flash-preview': [404, 'not found'], 'gemini-flash-lite-latest': [200] }, 'gemini-3.8-flash');
  const meta = await h.run();
  assert.strictEqual(meta.model, 'gemini-flash-lite-latest');
  assert.deepStrictEqual(h.reqs, ['gemini-3-flash-preview', 'gemini-flash-lite-latest']);
  assert.deepStrictEqual(h.swaps, ['gemini-3-flash-preview']);
});

test('404 + yedek yok → kaldırılan model TEKRAR denenmez; listedeki en güncel kararlı modelle aynı istek tamamlanır', async () => {
  const h = fallbackHarness({ chain: ['gemini-3-flash-preview', 'gemini-3-flash-preview'], 'gemini-3-flash-preview': [404, 'not found'], 'gemini-3.8-flash': [200] }, 'gemini-3.8-flash');
  const meta = await h.run();
  assert.strictEqual(meta.model, 'gemini-3.8-flash');
  assert.deepStrictEqual(h.reqs, ['gemini-3-flash-preview', 'gemini-3.8-flash']);
});

test('Birincil ve yedek ikisi de kaldırılmış → yeni modele düşer; aday bulunamazsa 404 hatası yukarı iletilir', async () => {
  const h = fallbackHarness({ chain: ['gemini-3-flash-preview', 'gemini-2.0-flash-lite'], 'gemini-3-flash-preview': [404], 'gemini-2.0-flash-lite': [400, 'This model is no longer available.'], 'gemini-3.8-flash': [200] }, 'gemini-3.8-flash');
  assert.strictEqual((await h.run()).model, 'gemini-3.8-flash');
  const none = fallbackHarness({ chain: ['gemini-3-flash-preview', 'gemini-3-flash-preview'], 'gemini-3-flash-preview': [404] }, '');
  await assert.rejects(none.run(), (err) => err.status === 404);
  assert.deepStrictEqual(none.reqs, ['gemini-3-flash-preview']);
});

test('429 kaldırılma sayılmaz: eski yedekleme yolu ve 60 sn soğuma aynen çalışır', async () => {
  const h = fallbackHarness({ chain: ['gemini-3-flash-preview', 'gemini-flash-lite-latest'], 'gemini-3-flash-preview': [429, 'quota'], 'gemini-flash-lite-latest': [200] }, 'X');
  assert.strictEqual((await h.run()).model, 'gemini-flash-lite-latest');
  assert.deepStrictEqual(h.swaps, []);
  assert.ok(h.api.modelCooldownUntil['gemini-3-flash-preview'] > Date.now());
});

function replaceHarness(initial, listResult, probeOk) {
  const mem = { gmKey: 'k', cvText: 'CV', ...initial };
  const toasts = [];
  const probes = [];
  const storeStub = { get: (k, d) => (mem[k] !== undefined ? mem[k] : d), set: (k, v) => { mem[k] = v; }, merge: (o) => Object.assign(mem, o) };
  const inputs = { gmModelInput: { value: mem.gmModel || '' }, gmFallbackInput: { value: mem.gmFallbackModel || '' } };
  const A = modelApi(['const modelCooldownUntil = {}; const thinkingProbeDone = {}; const thinkingSession = {}; const goneSwaps = {};',
    'cleanModel', 'primaryModel', 'fallbackModel', 'modelSwitchLog', 'applyModelSwitch', 'replaceGoneModel', 'autoReplaceModel', 'modelUpgradePlan'], {
    store: storeStub, DEFAULT_FALLBACK_MODEL: 'gemini-flash-lite-latest', ...inputs,
    listGeminiModels: async () => listResult, probeThinking: async (m) => { probes.push(m); return probeOk(m) ? { ok: true, ms: 300 } : { ok: false, error: 'HTTP 404' }; },
    showToast: (m, t) => toasts.push([t, m]), renderModelNotice: () => {}
  });
  return { A, mem, toasts, probes, inputs };
}

test('Otomatik düşüş: listede görünüp 404 veren aday atlanır, doğrulanan en güncel kararlı model KALICI kaydedilir', async () => {
  const h = replaceHarness({ gmModel: 'gemini-3-flash-preview', gmFallbackModel: 'gemini-flash-lite-latest' }, MODEL_LIST, (m) => m !== 'gemini-3.8-flash');
  assert.strictEqual(await h.A.replaceGoneModel('gemini-3-flash-preview'), 'gemini-3.7-flash');
  assert.deepStrictEqual(h.probes, ['gemini-3.8-flash', 'gemini-3.7-flash']);
  assert.strictEqual(h.mem.gmModel, 'gemini-3.7-flash');
  assert.strictEqual(h.inputs.gmModelInput.value, 'gemini-3.7-flash');
  assert.strictEqual(h.mem.gmFallbackModel, 'gemini-flash-lite-latest', 'yedek model değişmez');
  assert.strictEqual(h.mem.cvText, 'CV', 'mevcut veritabanı anahtarları korunur');
  assert.deepStrictEqual({ ...h.mem.gmModelSwitch.primary, at: 0 }, { from: 'gemini-3-flash-preview', to: 'gemini-3.7-flash', how: 'auto', at: 0 });
  assert.ok(Array.isArray(h.mem.gmModelScan.flash) && h.mem.gmModelScan.flash[0] === 'gemini-3.8-flash');
  assert.strictEqual(h.toasts[0][0], 'info');
  // aynı oturumda ikinci 404 yeni liste/sonda istemez (tek değişim)
  await h.A.replaceGoneModel('gemini-3-flash-preview');
  assert.strictEqual(h.probes.length, 2);
});

test('Otomatik düşüş (yedek): Lite takma adı kaldırılırsa en güncel kararlı Flash-Lite seçilir', async () => {
  const h = replaceHarness({ gmModel: 'gemini-3.8-flash', gmFallbackModel: 'gemini-flash-lite-latest' }, MODEL_LIST, () => true);
  assert.strictEqual(await h.A.replaceGoneModel('gemini-flash-lite-latest'), 'gemini-3.5-flash-lite');
  assert.strictEqual(h.mem.gmFallbackModel, 'gemini-3.5-flash-lite');
  assert.strictEqual(h.mem.gmModel, 'gemini-3.8-flash');
});

test('Otomatik düşüş: ağ yoksa hiçbir şey değişmez ve sonraki hatada yeniden denenir; aday yoksa uyarı', async () => {
  const h = replaceHarness({ gmModel: 'gemini-3-flash-preview' }, null, () => true);
  assert.strictEqual(await h.A.replaceGoneModel('gemini-3-flash-preview'), '');
  assert.strictEqual(h.mem.gmModel, 'gemini-3-flash-preview');
  assert.strictEqual(h.mem.gmModelSwitch, undefined);
  const h2 = replaceHarness({ gmModel: 'gemini-3-flash-preview' }, ['gemini-3.1-flash-image'], () => true);
  assert.strictEqual(await h2.A.replaceGoneModel('gemini-3-flash-preview'), '');
  assert.strictEqual(h2.mem.gmModel, 'gemini-3-flash-preview');
  assert.strictEqual(h2.toasts[0][0], 'err');
});

test('"Güncel Modele Geç" planı: kutudaki modele göre (boşsa varsayılan); takma ad yedeğe öneri yok', () => {
  const h = replaceHarness({}, MODEL_LIST, () => true);
  const scan = h.A.buildModelScan(MODEL_LIST);
  assert.deepStrictEqual(h.A.modelUpgradePlan(scan).map((x) => [x.kind, x.from, x.to]), [['primary', 'gemini-3-flash-preview', 'gemini-3.8-flash']]);
  h.inputs.gmFallbackInput.value = 'gemini-3.1-flash-lite';
  assert.deepStrictEqual(h.A.modelUpgradePlan(scan).map((x) => x.to), ['gemini-3.8-flash', 'gemini-3.5-flash-lite']);
  h.inputs.gmModelInput.value = 'gemini-3.8-flash';
  h.inputs.gmFallbackInput.value = '';
  assert.deepStrictEqual(h.A.modelUpgradePlan(scan), []);
  assert.deepStrictEqual(h.A.modelUpgradePlan(null), []);
});

test('Kırmızı çizgiler: varsayılan model Helium + minimal thinking, model kendiliğinden değişmez, bildirim innerHTML kullanmaz', () => {
  assert.ok(appSrc.includes("const DEFAULT_MODEL = 'gemini-helium';"));
  assert.ok(appSrc.includes("thinkingConfig = { thinkingLevel: 'minimal' }"));
  const calls = appSrc.split('\n').filter((l) => /applyModelSwitch\(/.test(l) && !/^function /.test(l.trim()));
  assert.strictEqual(calls.length, 4, 'yalnızca: 404 otomatik düşüşü (+son çare), "Güncel Modele Geç" tıkı, "Önceki modele dön" tıkı');
  for (const f of ['renderModelNotice', 'ensureModelNotice', 'switchToLatestModel']) assert.ok(!/innerHTML/.test(extractFn(appSrc, f)), f);
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.ok(html.includes("connect-src https://generativelanguage.googleapis.com https://api.deepgram.com wss://api.deepgram.com;"), 'CSP değişmedi');
});

console.log('\nSektör ve rol odaklı muhasebe profili (Şirket Hafızası → yalnızca teknik sorularda [SEKTÖR BAĞLAMI])');
const SECTOR_RAW = [
  '**SEKTÖR:** Lojistik',
  'ROL: Genel Muhasebe & Vergi',
  'ÖZET: Taşıma geliri hizmet tamamlandıkça tahakkuk eder; dönem sonunda tamamlanmamış seferler 380 ile ertelenir.',
  'Araç filosu 254 Taşıtlar hesabında izlenir, amortisman 257 ile ayrılır; yakıt giderleri 740 ya da 760 hesaplarına yansır.',
  'KDV-1 beyannamesi izleyen ayın 26\'sında verilir.',
  'Navlun faturaları SAP üzerinden kesilir.',
  'Uluslararası taşımada KDV istisnası ve iade süreci kritiktir; acente ve gümrük mutabakatları ay sonunda yapılır.',
  'SORULAR:',
  '1. Tamamlanmamış seferlerin geliri dönem sonunda nasıl muhasebeleştirilir?',
  '2) Araç filosunun amortismanını hangi hesaplarla izlersiniz?',
  '- Uluslararası taşımacılık KDV istisnasında iade süreci nasıl işler?',
  '• Yakıt giderlerinin maliyet dağıtımını nasıl yaparsınız?',
  '5. Acente mutabakatlarında farkları nasıl kapatırsınız?',
  '6. Gümrük masraflarını hangi hesapta izlersiniz?',
  '7. Tamamlanmamış seferlerin geliri dönem sonunda nasıl muhasebeleştirilir?',
  '8. SAP üzerinde navlun faturası nasıl kesilir?',
  '9. Kiralık araçlarda TFRS 16 etkisi nedir?',
  '10. Sefer bazlı kârlılığı nasıl raporlarsınız?',
  '11. Hasar tazminatlarını nasıl kaydedersiniz?',
  'bu satır soru değil'
].join('\n');

test('Sektör ayrıştırma (metin): sektör/rol/özet/sorular; numara temizliği, tekrar ve ERP sorusu atılır, en çok 8 soru', () => {
  const r = OZ.parseSectorProfile(SECTOR_RAW);
  assert.strictEqual(r.sector, 'Lojistik');
  assert.strictEqual(r.roleFocus, 'Genel Muhasebe & Vergi');
  assert.strictEqual(r.sectorQuestions.length, 8);
  assert.strictEqual(r.sectorQuestions[0], 'Tamamlanmamış seferlerin geliri dönem sonunda nasıl muhasebeleştirilir?');
  assert.ok(r.sectorQuestions.every((q) => /\?$/.test(q) && !/^\s*(\d|[-•])/.test(q)));
  assert.strictEqual(new Set(r.sectorQuestions).size, 8);
  assert.ok(!r.sectorQuestions.some((q) => /SAP/.test(q)), 'ERP adı geçen soru atılır');
  assert.ok(r.sectorAccountingBrief.includes('380') && r.sectorAccountingBrief.includes('254'));
});

test('Sektör ayrıştırma (JSON): kod bloğu içindeki JSON da okunur; ROL/özet/sorular aynı kurallarla süzülür', () => {
  const json = '```json\n' + JSON.stringify({
    sector: 'İnşaat/Taahhüt', roleFocus: 'Proje/Hakediş',
    sectorAccountingBrief: 'Yıllara yaygın inşaat işlerinde maliyetler 170 hesabında, hakediş tahsilatları 350 hesabında izlenir. Navision ile hakediş takibi yapılır.',
    sectorQuestions: ['1. Yıllara yaygın inşaatta hakediş nasıl kaydedilir?', 'Hakediş kesintileri hangi hesaplarda izlenir?', 'Kısa', 'Hakediş kesintileri hangi hesaplarda izlenir?']
  }) + '\n```';
  const r = OZ.parseSectorProfile(json);
  assert.strictEqual(r.sector, 'İnşaat/Taahhüt');
  assert.strictEqual(r.roleFocus, 'Proje/Hakediş');
  assert.ok(r.sectorAccountingBrief.includes('170') && !/Navision/.test(r.sectorAccountingBrief));
  assert.deepStrictEqual(r.sectorQuestions, ['Yıllara yaygın inşaatta hakediş nasıl kaydedilir?', 'Hakediş kesintileri hangi hesaplarda izlenir?']);
  assert.deepStrictEqual(OZ.parseSectorProfile('{"sector":"YOK"}'), { sector: '', roleFocus: '', sectorAccountingBrief: '', sectorQuestions: [] });
});

test('Sektör özeti mevzuat kilidi: yasak kurala takılan (KDV-1 26\'sı) ve ERP adı geçen cümle kaydedilmez; ≤ 80 kelime', () => {
  const r = OZ.parseSectorProfile(SECTOR_RAW);
  assert.ok(!/26'sında/.test(r.sectorAccountingBrief), 'yanlış beyan günü atılmalı');
  assert.ok(!/SAP/.test(r.sectorAccountingBrief));
  assert.ok(r.sectorAccountingBrief.split(/\s+/).length <= 80);
  const long = OZ.sanitizeSectorBrief(Array.from({ length: 30 }, (_, i) => `Bu sektörde ${i}. önemli konu dönem sonu mutabakatıdır.`).join(' '));
  assert.ok(long.split(/\s+/).length <= 80 && /\.$/.test(long));
  assert.strictEqual(MUH.findForbidden(r.sectorAccountingBrief, MUH.BLOCKS.map((b) => b.id)).length, 0);
});

test('Sektör yok / çıktı bozuk / boş → tüm alanlar boş', () => {
  for (const raw of ['SEKTÖR: YOK', 'SEKTÖR: -', 'Bilinmeyen biçim', '', null, 'SEKTÖR: belirsiz\nROL: x\nÖZET: x\nSORULAR:\n1. Ne?']) {
    assert.deepStrictEqual(OZ.parseSectorProfile(raw), { sector: '', roleFocus: '', sectorAccountingBrief: '', sectorQuestions: [] }, String(raw));
  }
});

test('İstem: holding/belirsizde baskın faaliyet kolu; elle yazılan sektör/rol modele "aynen" verilir; ERP ve uydurma oran yasak', () => {
  const auto = OZ.sectorPrompt('Koç', 'Holding; otomotiv, enerji, perakende', 'Genel muhasebe uzmanı');
  assert.ok(/en baskın faaliyet kolunu/.test(auto) && /Genel\/Holding" YAZMA/.test(auto) && /SEKTÖR: YOK/.test(auto));
  assert.ok(/60-80 kelime/.test(auto) && /6-8 soru/.test(auto) && /ERP\/yazılım adı verme/.test(auto) && /2026 Türkiye mevzuatıyla/.test(auto));
  const man = OZ.sectorPrompt('Koç', 'x', 'y', { sector: 'Enerji', roleFocus: 'Raporlama' });
  assert.ok(man.includes('"Enerji" olarak belirlendi') && man.includes('"Raporlama" olarak belirlendi') && !/SEKTÖR: YOK/.test(man));
});

test('Kayıt ve geriye uyumluluk: ek alanlar birleşir, companyInfo/URL korunur; eski kayıt → bağlam yok; elle düzeltme ve aç/kapa seçimi korunur', () => {
  const mem = { companyProfiles: { PwC: { companyInfo: 'Denetim şirketi', companyUrl: 'https://pwc.com.tr', jdUrl: 'https://x/1', updatedAt: 1 }, Eski: { companyInfo: 'eski kayıt' } } };
  const code = [extractFn(appSrc, 'getCompanyProfiles'), extractFn(appSrc, 'getCompanyProfile'), extractFn(appSrc, 'saveCompanyProfile'), 'return { getCompanyProfile, saveCompanyProfile };'].join('\n');
  // eslint-disable-next-line no-new-func
  const A = new Function('store', code)({ get: (k, d) => (k in mem ? mem[k] : d), set: (k, v) => { mem[k] = v; } });
  A.saveCompanyProfile('PwC', OZ.mergeSectorProfile(A.getCompanyProfile('PwC'), OZ.parseSectorProfile(SECTOR_RAW)));
  let p = A.getCompanyProfile('PwC');
  assert.strictEqual(p.companyInfo, 'Denetim şirketi');
  assert.strictEqual(p.jdUrl, 'https://x/1');
  assert.strictEqual(p.sector, 'Lojistik');
  assert.strictEqual(p.roleFocus, 'Genel Muhasebe & Vergi');
  assert.strictEqual(p.sectorContextEnabled, true, 'varsayılan açık');
  assert.ok(p.sectorQuestions.length === 8 && p.sectorAt > 0);
  assert.deepStrictEqual(mem.companyProfiles.Eski, { companyInfo: 'eski kayıt' }, 'diğer şirket aynen');
  assert.strictEqual(OZ.sectorContextOn(A.getCompanyProfile('Eski')), false);
  assert.strictEqual(OZ.sectorContextBlock(A.getCompanyProfile('Eski')), '', 'eski kayıt → 0 ek token');
  // Kullanıcı kapattı → yenilemede seçimi korunur; elle yazılan sektör model çıktısını ezer
  A.saveCompanyProfile('PwC', { sectorContextEnabled: false });
  A.saveCompanyProfile('PwC', OZ.mergeSectorProfile(A.getCompanyProfile('PwC'), OZ.parseSectorProfile(SECTOR_RAW), { sector: 'Enerji', roleFocus: '' }));
  p = A.getCompanyProfile('PwC');
  assert.strictEqual(p.sectorContextEnabled, false);
  assert.strictEqual(p.sector, 'Enerji');
  assert.strictEqual(p.sectorManual, true);
  assert.strictEqual(p.roleFocus, 'Genel Muhasebe & Vergi', 'rol boş bırakıldıysa modelinki');
  // Sektör çıkarılamazsa alanlar boşalır, şirket bilgisi kalır
  A.saveCompanyProfile('PwC', OZ.mergeSectorProfile(A.getCompanyProfile('PwC'), OZ.parseSectorProfile('SEKTÖR: YOK')));
  p = A.getCompanyProfile('PwC');
  assert.ok(p.sector === '' && p.roleFocus === '' && p.sectorAccountingBrief === '' && p.sectorQuestions.length === 0);
  assert.strictEqual(p.companyInfo, 'Denetim şirketi');
});

const SECTOR_PROFILE = OZ.mergeSectorProfile({}, OZ.parseSectorProfile(SECTOR_RAW));
function sectorBuilder(profile) {
  const code = [
    'const DEFAULT_CV = "CV"; const PROMPT_CV_CHARS = 700; const PROMPT_JD_CHARS = 350; const PROMPT_NOTES_CHARS = 300; const MAX_PENDING_CHARS = 600;',
    'const activeCompanyKey = "Lojistik AŞ"; const MUH_RULES = MUH.PROMPT_RULES;',
    'let lastAccIds = []; let lastAccAt = 0; const ACC_FOLLOWUP_MS = 180000; const MIN_OUTPUT_TOKENS = 1024;',
    'function buildRecentContext() { return ""; }',
    extractFn(appSrc, 'accountingContextFor'), extractFn(appSrc, 'buildAnswerBody'), 'return buildAnswerBody;'
  ].join('\n');
  // eslint-disable-next-line no-new-func
  return new Function('store', 'NLP', 'MUH', 'getCompanyProfile', 'sectorContextBlock', code)(
    { get: (_k, d) => d }, NLP, MUH, (n) => (n === 'Lojistik AŞ' ? profile : {}), OZ.sectorContextBlock);
}
const userText = (b) => b.contents[0].parts[0].text;
const job = (q, cardType = 'tech', isEn = false) => ({ q, isEn, isManual: false, speculative: false, cfg: { cardType, trRule: 'İK kuralı.', enRule: 'HR rule.' } });

test('İK sorusunda sektör bağlamı EKLENMEZ: gövde, profilsiz gövdeyle birebir aynı (0 ek token)', () => {
  for (const [q, en] of [['En büyük zayıf yönün nedir?', false], ['Kendinden bahseder misin?', false], ['What are your strengths and weaknesses?', true]]) {
    const withP = sectorBuilder(SECTOR_PROFILE)(job(q, 'personal', en));
    assert.ok(!userText(withP).includes('[SEKTÖR BAĞLAMI]'), q);
    assert.strictEqual(JSON.stringify(withP), JSON.stringify(sectorBuilder({})(job(q, 'personal', en))), q);
  }
});

test('sectorContextEnabled: false → teknik soruda da HİÇBİR şey eklenmez', () => {
  const q = 'KDV-2 beyannamesi ne zaman verilir ve hangi hesaplar kullanılır?';
  const off = sectorBuilder({ ...SECTOR_PROFILE, sectorContextEnabled: false })(job(q));
  assert.strictEqual(JSON.stringify(off), JSON.stringify(sectorBuilder({})(job(q))));
  assert.ok(!userText(off).includes('SEKTÖR'));
});

test('Teknik soruda (açık + özet dolu) EKLENİR: referanstan SONRA, mutlak öncelik/1 kısa örnek/65-85 notu; biçim ve 1024 tavanı aynı', () => {
  const q = 'KDV-2 beyannamesi ne zaman verilir ve hangi hesaplar kullanılır?';
  const withP = sectorBuilder(SECTOR_PROFILE)(job(q));
  const without = sectorBuilder({})(job(q));
  const u = userText(withP);
  const block = OZ.sectorContextBlock(SECTOR_PROFILE, false);
  assert.ok(u.includes('[SEKTÖR BAĞLAMI] Lojistik · Genel Muhasebe & Vergi'));
  assert.ok(u.indexOf(MUH.PROMPT_RULES.refHeader.tr) !== -1 && u.indexOf(MUH.PROMPT_RULES.refHeader.tr) < u.indexOf('[SEKTÖR BAĞLAMI]'), 'mevzuat referansı önce');
  for (const must of ['DAİMA mutlak önceliklidir', 'ZORUNLU kodlar', 'yasak (forbid)', 'YALNIZCA soruyla doğrudan ilgiliyse en fazla 1 kısa örnek', 'zorla sokma', '65-85 kelime tavanını aşma']) assert.ok(block.includes(must), must);
  assert.strictEqual(u.replace(block, ''), userText(without), 'blok dışında istem birebir aynı');
  assert.strictEqual(withP.systemInstruction.parts[0].text, without.systemInstruction.parts[0].text, 'sistem kuralları (mustCodes/forbid) aynı');
  assert.ok(withP.generationConfig.maxOutputTokens >= 1024);
  assert.deepStrictEqual(withP.generationConfig, without.generationConfig, 'sıcaklık/tavan değişmez');
  const en = OZ.sectorContextBlock(SECTOR_PROFILE, true);
  const enBody = sectorBuilder(SECTOR_PROFILE)(job('How do you account for accrued revenue at month end?', 'tech', true));
  assert.ok(userText(enBody).includes(en) && /absolute priority/.test(en) && /at most 1 short example/.test(en) && /65-85 word limit/.test(en));
});

test('Boş sektör/özet teknik soruda da ek token üretmez; not kısa kalır', () => {
  const q = 'KDV-2 beyannamesi ne zaman verilir?';
  for (const p of [{}, { sector: 'Lojistik' }, { sectorAccountingBrief: 'x' }, { sector: '', roleFocus: 'Raporlama', sectorAccountingBrief: '', sectorQuestions: [], sectorContextEnabled: true }]) {
    assert.strictEqual(JSON.stringify(sectorBuilder(p)(job(q))), JSON.stringify(sectorBuilder({})(job(q))), JSON.stringify(p));
  }
  const huge = OZ.sectorContextBlock({ sector: 'X', sectorAccountingBrief: 'a '.repeat(2000) }, false);
  assert.ok(huge.length < 1100, 'özet ≤ 650 karakter + kısa kural');
});

test('Sektör arayüzü: yalnız createElement/textContent; düzenlenebilir sektör/rol, aç/kapa, soru → manuel akış; HTML/CSP değişmedi', () => {
  const oz = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'ozellikler.js'), 'utf8');
  const ui = oz.slice(oz.indexOf('6) Sektör ve rol odaklı muhasebe profili'), oz.indexOf("if (typeof module === 'object'"));
  assert.ok(ui.length > 1000 && !/innerHTML|insertAdjacentHTML|outerHTML|document\.write/.test(ui));
  for (const id of ["id: 'sectorInput'", "id: 'roleFocusInput'", "id: 'sectorCtxChk'", 'Canlı cevapta sektör bağlamı', "'Profili Yenile'"]) assert.ok(ui.includes(id), id);
  assert.ok(/generateAnswer\(q, true\)/.test(ui));
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.ok(html.includes("default-src 'none'; script-src 'self' blob:;") && html.includes('connect-src https://generativelanguage.googleapis.com https://api.deepgram.com wss://api.deepgram.com;'));
  assert.ok(/refreshSectorProfile\(name, \{ silent: true \}\)/.test(appSrc), 'site/ilan çekilince otomatik üretim');
});

console.log('\nMali Müşavir denetimi (P1-2, P1-3, P1-5): STAR izolasyonu, canlı forbid uyarısı, refineAnswer ve Türkçe ekli/sıfırlı ses çevirisi');
test('P1-3: Kişisel STAR sorusunda MEVZUAT REFERANSI ve [SEKTÖR BAĞLAMI] sızmaz (0 ek token)', () => {
  const starFn = sectorBuilder(SECTOR_PROFILE);
  const starJob = job("KPMG'de mutabakatta hata yakaladığın bir durumu örnek verir misin?", 'star', false);
  const body = starFn(starJob);
  assert.strictEqual(starJob.isTech, false);
  assert.strictEqual(starJob.strip, '');
  assert.deepStrictEqual(starJob.mevzuat, []);
  assert.ok(!userText(body).includes('MEVZUAT REFERANSI'), 'STAR soruda mevzuat referansı olmamalı');
  assert.ok(!userText(body).includes('[SEKTÖR BAĞLAMI]'), 'STAR soruda sektör bağlamı olmamalı');
});

test('P1-2: updateForbidWarning (DOM-güvenli), refineAnswer 0.1 + referans ve summaryTechSection mevzuat uyarısı', () => {
  const updFn = extractFn(appSrc, 'updateForbidWarning');
  assert.ok(updFn.includes('findForbidden') && !/innerHTML|insertAdjacentHTML|outerHTML/.test(updFn));
  const refFn = extractFn(appSrc, 'refineAnswer');
  assert.ok(refFn.includes('temperature: techQ ? 0.1 : 0.15') && refFn.includes('MUH.formatReference') && refFn.includes('updateForbidWarning'));

  const rep = OZ.summaryTechSection([
    { q: 'KDV-1 ne zaman?', a: "KDV-1 ayın 26'sında verilir. 191, 391, 190, 360 çalışır.", spoken: '', mevzuat: ['kdv1'] }
  ]);
  assert.ok(rep.includes('mevzuat uyarısı (önerilen)') && rep.includes('KDV-1 beyan günü yanlış'));
});

test('P1-5: trNumWordsToDigits Türkçe ekleri ve sıfırlı okumaları çevirir, yüzde/altın/tekil zamiri bozmaz', () => {
  assert.strictEqual(OZ.trNumWordsToDigits('yüz doksan bire yazarım'), '191 yazarım');
  assert.strictEqual(OZ.trNumWordsToDigits('üç yüz altmışa alırım'), '360 alırım');
  assert.strictEqual(OZ.trNumWordsToDigits('yüz yirmi sekize virmanlarım'), '128 virmanlarım');
  assert.strictEqual(OZ.trNumWordsToDigits('üç yüz doksan birin mahsubu'), '391 mahsubu');
  assert.strictEqual(OZ.trNumWordsToDigits('altı sıfır bir ihracat hesabı'), '601 ihracat hesabı');
  assert.strictEqual(OZ.trNumWordsToDigits('bir sıfır iki bankalar'), '102 bankalar');
  assert.strictEqual(OZ.trNumWordsToDigits('dört sıfır sıfıra alırım'), '400 alırım');
  assert.strictEqual(OZ.trNumWordsToDigits('yüzde yirmi beş oran ve altın ile birebir ona dedim'), 'yüzde 25 oran ve altın ile birebir ona dedim');
});

console.log('\nTR+EN: çok dilli Nova-3 + TR/EN ipucu (İngilizce sorular yazıya doğru dökülsün), güvenli geri dönüş');
test('TR+EN → nova-3&language=multi&language_hint=tr&language_hint=en; TR/EN/OTO değişmedi; açılamazsa Türkçe Nova-3', () => {
  const mk = (val, flags = {}) => {
    const code = [
      `let multiBroken = ${!!flags.multiBroken}; let langHintsBroken = ${!!flags.hintsBroken};`,
      "const TRAUTO_HINTS = ['tr', 'en'];",
      "const PCM_SAMPLE_RATE = 16000;",
      extractFn(appSrc, 'sttLang'), extractFn(appSrc, 'sttLangHints'), extractFn(appSrc, 'buildDeepgramUrl'),
      'return { sttLang, sttLangHints, buildDeepgramUrl };'
    ].join('\n');
    return new Function('langSelect', 'getPace', 'getKeyterms', code)({ value: val }, () => ({ endpointing: 300, utteranceEndMs: 1000 }), () => ['IFRS 16']);
  };
  const u = (val, flags) => mk(val, flags).buildDeepgramUrl('pcm', true);
  assert.ok(u('trauto').startsWith('wss://api.deepgram.com/v1/listen?model=nova-3&language=multi&language_hint=tr&language_hint=en&smart_format=true'), u('trauto'));
  assert.ok(u('trauto').includes('keyterm=IFRS%2016'));
  assert.strictEqual(mk('trauto').sttLang(), 'multi');
  assert.ok(u('trauto', { hintsBroken: true }).includes('language=multi&smart_format') && !u('trauto', { hintsBroken: true }).includes('language_hint'));
  assert.ok(u('trauto', { multiBroken: true }).includes('model=nova-3&language=tr&smart_format') && !u('trauto', { multiBroken: true }).includes('language_hint'));
  assert.ok(u('tr').includes('language=tr&smart_format'));
  assert.ok(u('en').includes('language=en&smart_format'));
  assert.ok(u('multi').includes('language=multi&smart_format') && !u('multi').includes('language_hint'), 'OTO ipucusuz kalır');
  assert.deepStrictEqual(mk('en').sttLangHints(), []);
});
test('TR+EN geri dönüş sırası: ipucu reddi → ipucusuz çok dilli → terimsiz → Türkçe Nova-3; Dinle/yeniden bağlanmada sıfırlanır', () => {
  const close = extractFn(appSrc, 'connectChannel');
  const iH = close.indexOf('handle.usedHints && navigator.onLine && !langHintsBroken');
  const iT = close.indexOf('handle.usedTerms && navigator.onLine && !keytermsBroken');
  const iM = close.indexOf('handle.trMulti && navigator.onLine && !multiBroken');
  const iR = close.indexOf('scheduleReconnect(role, handle');
  assert.ok(iH > 0 && iH < iT && iT < iM && iM < iR, `${iH} ${iT} ${iM} ${iR}`);
  assert.ok(close.includes("const trMulti = !flux && langSelect.value === 'trauto' && sttLang() === 'multi';"));
  assert.ok(close.includes('Çok dilli ses modeli açılamadı; bu oturum Türkçe modelle sürüyor'));
  for (const fn of ['startListening', 'restartSocketsOnly']) {
    const body = extractFn(appSrc, fn);
    assert.ok(/multiBroken = false;\s*langHintsBroken = false;\s*multiWarnShown = false;/.test(body), fn);
  }
  assert.ok(appSrc.indexOf('let multiBroken') < appSrc.indexOf('function sttLang()'), 'TDZ yok: bayrak fonksiyondan önce tanımlı');
  assert.ok(/return role === 'interviewer' && kind === 'pcm' && sttLang\(\) === 'en' && !fluxBroken;/.test(appSrc), 'Flux yalnız EN modunda');
});
test('Flux v1.5 (17.12.2026): EN mülakatçı kanalı flux-general-en-v1.5; açılmazsa v1.0 takma adı, o da açılmazsa Nova-3', () => {
  const mk = (v15Broken) => new Function('getFluxPace', 'getKeyterms', [
    `let fluxV15Broken = ${v15Broken};`, 'const PCM_SAMPLE_RATE = 16000;',
    "const FLUX_MODEL = 'flux-general-en-v1.5';", "const FLUX_MODEL_FALLBACK = 'flux-general-en';",
    extractFn(appSrc, 'buildFluxUrl'), 'return buildFluxUrl;'
  ].join('\n'))(() => ({ eot: 0.7, eager: 0.5, timeoutMs: 5000 }), () => ['IFRS 16']);
  assert.ok(mk(false)(true).startsWith('wss://api.deepgram.com/v2/listen?model=flux-general-en-v1.5&encoding=linear16&sample_rate=16000&eot_threshold=0.7'));
  assert.ok(mk(false)(true).includes('keyterm=IFRS%2016') && !mk(false)(false).includes('keyterm'));
  assert.ok(mk(true)(false).startsWith('wss://api.deepgram.com/v2/listen?model=flux-general-en&encoding'));
  const close = extractFn(appSrc, 'connectChannel');
  const iV = close.indexOf('handle.flux && handle.fluxV15 && navigator.onLine && !fluxV15Broken');
  const iF = close.indexOf('handle.flux && navigator.onLine && !fluxBroken');
  assert.ok(iV > 0 && iV < iF, `${iV} ${iF}`);
  assert.ok(close.includes('fluxV15: flux && !fluxV15Broken'));
  for (const fn of ['startListening', 'restartSocketsOnly']) assert.ok(/fluxWarnShown = false;\s*fluxV15Broken = false;/.test(extractFn(appSrc, fn)), fn);
});
test('İngilizce soru algılama: kesme işaretsiz/kıvrık yazım, "Talk about a time", "Is … your", "Why …", "Any questions" — ifadeler soru sayılmaz', () => {
  for (const q of ['What s your notice period', 'Whats your biggest strength', 'What’s your notice period', 'I d like to know why you are leaving',
    'Id like to hear about your audit experience', 'Talk about a time you disagreed with your manager', 'Is IFRS 9 relevant to your current job',
    'Does your current company use IFRS', 'Why accounting', 'How come you left KPMG', 'Any questions for us', 'Take us through your reconciliation process']) {
    assert.strictEqual(NLP.isRealQuestion(q), true, q);
  }
  for (const st of ['We are a fast growing company in construction', 'That s great', 'Its a hybrid role with three days in the office', 'Do take your time',
    'Why we are hiring is because we are expanding', 'Give me a second', 'Your CV looks strong', 'We d like to move quickly', 'Theyre our main auditors', 'Let me tell you about the role']) {
    assert.strictEqual(NLP.isRealQuestion(st), false, st);
  }
});
test('Türkçe soru "?" gelmese de algılanır (çok dilli model noktalamayı atlayabilir); gömülü/şartlı soru kelimesi ifade kalır', () => {
  for (const q of ['Kıdem tazminatı karşılığı nasıl ayrılır', 'KDV iadesi hangi durumlarda alınır', 'Kur farkı oluşursa nasıl kaydedilir',
    'Yıllara sari inşaatta stopaj oranı kaçtır', 'Stok değerleme yöntemleri hangileridir', 'Ay sonu kapanışta hangi kontroller yapılır', 'Damga vergisi kim tarafından ödenir']) {
    assert.strictEqual(NLP.isRealQuestion(q), true, q);
  }
  for (const st of ['Kimin ne yaptığı her ay raporlanır', 'Neyin nasıl yapılacağı prosedürde yazar', 'Size pozisyondan bahsedeyim, ekip nasıl çalışır',
    'Hangi şirkette çalışırsanız çalışın mevzuat aynıdır', 'Kapanış her ay beşinci iş gününde yapılır', 'Biz süreci nasıl yönettiğimizi anlatalım', 'Ekip beş kişiden oluşur']) {
    assert.strictEqual(NLP.isRealQuestion(st), false, st);
  }
});

console.log('\nSağ tık düzen menüsü (Kes / Kopyala / Yapıştır / Tümünü Seç)');
test('Sağ tık menüsü: yazı alanında 4 komut; şifre alanında Kes/Kopyala kapalı, Yapıştır açık; salt-okunurda Yapıştır kapalı', () => {
  const m = (c) => OZ.editMenuModel(c).filter((x) => !x.sep).map((x) => `${x.cmd}:${x.enabled ? 1 : 0}`).join(' ');
  assert.strictEqual(m({ editable: true }), 'cut:0 copy:0 paste:1 selectAll:1');
  assert.strictEqual(m({ editable: true, hasSelection: true }), 'cut:1 copy:1 paste:1 selectAll:1');
  assert.strictEqual(m({ editable: true, password: true, hasSelection: true }), 'cut:0 copy:0 paste:1 selectAll:1', 'API anahtarı alanı: kopyalanamaz ama yapıştırılabilir');
  assert.strictEqual(m({ editable: true, readOnly: true, hasSelection: true }), 'cut:0 copy:1 paste:0 selectAll:1');
  assert.strictEqual(m({ pageSelection: true }), 'copy:1', 'seçili cevap metni kopyalanabilir');
  assert.deepStrictEqual(OZ.editMenuModel({}), [], 'boş alanda menü yok');
  assert.deepStrictEqual(OZ.editMenuModel({ editable: true }).map((x) => x.label || '—'), ['Kes', 'Kopyala', 'Yapıştır', '—', 'Tümünü Seç']);
});
test('Sağ tık menüsü: pencere içi (gizlilik korunur), innerHTML yok; IPC beyaz liste + yalnız ana pencere', () => {
  const oz = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'ozellikler.js'), 'utf8');
  const ui = oz.slice(oz.indexOf('7) Sağ tık düzen menüsü'), oz.indexOf("if (typeof module === 'object'"));
  assert.ok(ui.length > 1000 && !/innerHTML|insertAdjacentHTML|outerHTML|document\.write/.test(ui));
  assert.ok(ui.includes("window.copilot.send('edit-cmd', it.cmd)") && ui.includes("'input, textarea, [contenteditable]'"));
  const pre = fs.readFileSync(path.join(__dirname, '..', 'preload.js'), 'utf8');
  assert.ok(/const SEND = new Set\(\[[^\]]*'edit-cmd'/.test(pre), 'preload SEND kanalı');
  assert.ok(!/const INVOKE = new Set\(\[[^\]]*'edit-cmd'/.test(pre));
  const main = fs.readFileSync(path.join(__dirname, '..', 'index.js'), 'utf8');
  assert.ok(main.includes("const EDIT_CMDS = new Set(['cut', 'copy', 'paste', 'selectAll']);"));
  assert.ok(main.includes('e.sender !== win.webContents || !EDIT_CMDS.has(cmd)'), 'yalnız ana pencere + beyaz liste');
  assert.ok(!/Menu\.buildFromTemplate|\.popup\(/.test(main), 'yerel (paylaşımda görünen) menü kullanılmaz');
  assert.ok(main.includes('win.setContentProtection(true);'));
});

console.log('\nÖ1/Ö3/Ö4/Ö12/Ö13: hesap motoru, takvim, emin-değilim kuralı, çevrimdışı kart ve kod-ad uyarısı (app.js bağlantıları)');
const HESAP = require('../renderer/hesap.js');
function bodyBuilder(withHesap) {
  const storeStub = { get: (_k, d) => d };
  const code = [
    'const DEFAULT_CV = "CV"; const PROMPT_CV_CHARS = 700; const PROMPT_JD_CHARS = 350; const PROMPT_NOTES_CHARS = 300; const MAX_PENDING_CHARS = 600;',
    'const activeCompanyKey = "Genel"; const MUH_RULES = MUH.PROMPT_RULES;',
    'let lastAccIds = []; let lastAccAt = 0; const ACC_FOLLOWUP_MS = 180000; const MIN_OUTPUT_TOKENS = 1024;',
    'function buildRecentContext() { return ""; }',
    'function getCompanyProfile() { return {}; }',
    withHesap ? 'const HESAP = HESAP_IN;' : '',
    extractFn(appSrc, 'accountingContextFor'),
    extractFn(appSrc, 'buildAnswerBody'),
    'return { buildAnswerBody };'
  ].join('\n');
  // eslint-disable-next-line no-new-func
  return new Function('store', 'NLP', 'MUH', 'HESAP_IN', code)(storeStub, NLP, MUH, HESAP).buildAnswerBody;
}
const mkJob = (q, isEn = false) => ({ q, isEn, isManual: false, speculative: false, cfg: { cardType: 'tech', badge: 'TEKNİK', trRule: 't', enRule: 't' } });
test('Ö3: net tutar/oranlı soruda [HESAP] istem GİRDİSİNE eklenir, kartta job.calc; çıktı tavanı 1024 ve sıcaklık 0.1 değişmez', () => {
  const build = bodyBuilder(true);
  const job = mkJob('KDV hariç 100.000 TL danışmanlık hizmeti aldık, %20 KDV ve 9/10 tevkifat var. Kaydı nasıl atarsın?');
  const body = build(job);
  const user = body.contents[0].parts[0].text;
  assert.ok(user.includes('[HESAP — uygulama hesapladı') && user.includes('360 (A) 18.000,00 TL'), user.slice(0, 400));
  assert.ok(user.indexOf('[HESAP') > user.indexOf('MEVZUAT') || !user.includes('MEVZUAT'), 'referanstan sonra');
  assert.ok(job.calc.includes('18.000,00 TL'));
  assert.strictEqual(body.generationConfig.maxOutputTokens, 1024);
  assert.strictEqual(body.generationConfig.temperature, 0.1);
  // Rakamsız soru: hesap yok
  const plain = mkJob('KDV-2 nedir, tevkifatlı işlemlerde indirimi ne zaman yaparsın?');
  const pu = build(plain).contents[0].parts[0].text;
  assert.ok(!pu.includes('[HESAP') && plain.calc === '');
  // hesap.js yüklenmemişse (eski kurulum) sessizce kapalı, hata yok
  const noH = mkJob('100.000 TL + %20 KDV ile mal alışı yaptık, kaydı nasıl?');
  assert.ok(!bodyBuilder(false)(noH).contents[0].parts[0].text.includes('[HESAP') && noH.calc === '');
});
test('Ö4: net dönemli son gün sorusunda [TAKVİM] satırı; kişisel STAR sorusunda hesap/takvim yok', () => {
  const build = bodyBuilder(true);
  const job = mkJob('Şubat 2027 KDV beyannamesi ne zaman verilir?');
  const user = build(job).contents[0].parts[0].text;
  assert.ok(user.includes('[TAKVİM — uygulama hesapladı') && user.includes('29.03.2027 Pazartesi'), user.slice(0, 500));
  assert.ok(job.calc.startsWith('📅'));
  const star = { q: 'KPMG\'de 100.000 TL farkı yakaladığın bir durumu anlatır mısın?', isEn: false, isManual: false, speculative: false, cfg: { cardType: 'star', badge: 'STAR', trRule: 'STAR' } };
  build(star);
  assert.strictEqual(star.calc, '');
});
test('Ö12: referans yok + güncel rakam sorusu → uydurma yasağı satırı; referanslı/hesaplı/İK sorusunda yok', () => {
  const build = bodyBuilder(true);
  const q1 = mkJob('Veraset ve intikal vergisi istisna tutarı ne kadar?');
  const u1 = build(q1).contents[0].parts[0].text;
  assert.strictEqual(q1.mevzuat.length, 0, 'bu soru referanssız olmalı');
  assert.ok(u1.includes('Bu rakam için referans yok') && u1.includes('güncel tutarı teyit ederim') && !u1.includes('arama net'), u1.slice(-400));
  const live = mkJob('Gecikme zammı oranı nedir?');
  const lb = build(live);
  assert.ok(lb.tools && lb.contents[0].parts[0].text.includes('(arama net doğrulamıyorsa)'), 'aramalı soruda yumuşak sürüm');
  const e1 = mkJob('What is the inheritance tax exemption amount?', true);
  assert.ok(build(e1).contents[0].parts[0].text.includes('never invent an exact amount'));
  const ref = mkJob('Damga vergisi oranı nedir?'); // referanslı (damga parçası) → satır yok
  assert.ok(!build(ref).contents[0].parts[0].text.includes('Bu rakam için referans yok'));
  const hr = { q: 'Maaş beklentiniz ne kadar?', isEn: false, isManual: false, speculative: false, cfg: { cardType: 'personal', badge: 'DOĞAL', trRule: '2 akıcı cümle.' } };
  assert.ok(!build(hr).contents[0].parts[0].text.includes('Bu rakam için referans yok'));
  // DOĞAL'a düşen vergi terimli rakam sorusu da kapsanır; STAR hikâyesi kapsanmaz
  const viv = { q: 'Veraset ve intikal vergisi istisna tutarı ne kadar?', isEn: false, isManual: false, speculative: false, cfg: { cardType: 'personal', badge: 'DOĞAL', trRule: '2 akıcı cümle.' } };
  assert.ok(build(viv).contents[0].parts[0].text.includes('Bu rakam için referans yok'));
  const st = { q: 'Vergi incelemesinde ne kadar fark bulduğun bir durumu anlatır mısın?', isEn: false, isManual: false, speculative: false, cfg: { cardType: 'star', badge: 'STAR', trRule: 'STAR', forced: true } };
  assert.ok(!build(st).contents[0].parts[0].text.includes('Bu rakam için referans yok'));
});
test('Ö13: hata/zaman aşımında çevrimdışı referans kartı; navigator.onLine=false hızlı hata; innerHTML yok', () => {
  const pj = extractFn(appSrc, 'presentJob');
  assert.ok(pj.includes('MUH.offlineFallback(job.accBlocks || [], !!job.isEn, job.calc || \'\')'));
  assert.ok(pj.includes("showError(`Zaman aşımı (${tSec} sn). Ctrl+Shift+A ile tekrar dene.`, true);"));
  assert.ok(pj.includes('showError(friendlyError(job.error), true);'));
  assert.ok(pj.includes("if (job.isManual || job.strip || job.calc) {"));
  assert.ok(pj.includes("ansEl.style.whiteSpace = 'pre-line';"), 'çevrimdışı kart satır satır okunur');
  assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML/.test(pj + extractFn(appSrc, 'addCalcLine') + extractFn(appSrc, 'updateForbidWarning')));
  const rj = extractFn(appSrc, 'runAnswerJob');
  assert.ok(rj.includes("navigator.onLine === false") && rj.indexOf('navigator.onLine') < rj.indexOf('streamWithFallback'));
  // Çalışma: hata kartı metni referans + adım içerir
  const blocks = MUH.selectAccountingContext('KDV-2 nedir?');
  const fb = MUH.offlineFallback(blocks, false, '');
  assert.ok(fb.includes('ÇEVRİMDIŞI REFERANS') && fb.includes('360'));
});
test('Ö1: canlı uyarı kutusu kod-ad hatasını referanstan bağımsız gösterir (createElement/textContent)', () => {
  const fw = extractFn(appSrc, 'updateForbidWarning');
  assert.ok(fw.includes('MUH.findCodeNameMismatches(text)') && fw.includes("'Hesap kodu-adı: '") && fw.includes('box.textContent'));
  // Basit DOM taklidiyle çalıştır
  const mk = () => ({ children: [], className: '', style: {}, textContent: '', querySelector() { return null; }, insertBefore(el) { this.children.push(el); }, appendChild(el) { this.children.push(el); } });
  const card = mk();
  const documentStub = { createElement: () => mk() };
  const fn = new Function('MUH', 'document', fw + '\nreturn updateForbidWarning;')(MUH, documentStub);
  fn(card, 'Alışı 153 Satıcılar hesabına alırım.', []);
  assert.strictEqual(card.children.length, 1);
  assert.ok(card.children[0].textContent.includes('Hesap kodu-adı: 153 = Ticari Mallar'));
  const card2 = mk();
  fn(card2, '153 Ticari Mallar (B) / 320 Satıcılar (A)', []);
  assert.strictEqual(card2.children.length, 0);
});
test('Kırmızı çizgiler: hesap.js index.html\'de app.js\'den önce, CSP değişmedi (yalnız self), varsayılan model aynı', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.ok(html.indexOf('renderer/hesap.js') > html.indexOf('renderer/kalite.js') && html.indexOf('renderer/hesap.js') < html.indexOf('renderer/app.js'));
  assert.ok(html.includes("script-src 'self' blob:;") && html.includes("connect-src https://generativelanguage.googleapis.com https://api.deepgram.com wss://api.deepgram.com;"));
  const hs = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'hesap.js'), 'utf8');
  assert.ok(!/fetch\(|XMLHttpRequest|WebSocket|require\(|innerHTML|eval\(/.test(hs), 'hesap.js saf: ağ/DOM/eval yok');
  assert.ok(appSrc.includes("const DEFAULT_MODEL = 'gemini-helium';"));
  assert.ok(appSrc.includes('const MIN_OUTPUT_TOKENS = 1024;'));
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  assert.ok(pkg.scripts.test.includes('node test/hesap.test.js'));
  assert.deepStrictEqual(Object.keys(pkg.dependencies || {}).filter((k) => !['electron-updater', 'exceljs'].includes(k)), [], 'harici paket eklenmedi');
});

test('R12: takvim kaydırması — sert kural istemin sonunda (aramadan sonra), job.cal ve canlı uyarı kutusu', () => {
  const build = bodyBuilder(true);
  const job = mkJob('2027 1. dönem geçici vergi son günü ne zaman?');
  const user = build(job).contents[0].parts[0].text;
  assert.ok(user.includes('Kurban Bayramı + 19 Mayıs nedeniyle 20.05.2027 Perşembe') && user.includes('KESİN KURAL'), user.slice(0, 600));
  const qi = user.indexOf('Mülakatçı') >= 0 ? user.indexOf('Mülakatçı') : user.lastIndexOf(job.q);
  assert.ok(user.indexOf('KESİN KURAL') < qi, 'kural sorudan önce');
  if (user.includes('Google aramasıyla')) assert.ok(user.indexOf('KESİN KURAL') > user.indexOf('Google aramasıyla'), 'arama talimatından sonra (son söz takvimde)');
  assert.deepStrictEqual(job.cal, { final: '2027-05-20', raw: '2027-05-17', shifted: true, finalSpoken: '20 Mayıs 2027 Perşembe' });
  const plain = mkJob('Nisan 2027 KDV-2 son günü?');
  build(plain);
  assert.strictEqual(plain.cal, null, 'kaydırma yoksa kontrol yok');
  // Canlı uyarı kutusu: hatalı cevapta kırmızı kutu, doğru cevapta yok; cal verilmezse eski davranış
  const fw = extractFn(appSrc, 'updateForbidWarning');
  const mk = () => ({ children: [], className: '', style: {}, textContent: '', querySelector() { return null; }, insertBefore(el) { this.children.push(el); }, appendChild(el) { this.children.push(el); } });
  const fn = new Function('MUH', 'document', 'HESAP', fw + '\nreturn updateForbidWarning;')(MUH, { createElement: () => mk() }, HESAP);
  const c1 = mk();
  fn(c1, 'VUK 18 uyarınca herhangi bir resmi tatil çakışması bulunmadığından son gün 17 Mayıs Pazartesi.', [], job.cal);
  assert.strictEqual(c1.children.length, 1);
  assert.ok(c1.children[0].textContent.includes('Takvim: cevap "tatil yok" diyor ama son gün 20 Mayıs 2027 Perşembe'), c1.children[0].textContent);
  const c2 = mk();
  fn(c2, '20 Mayıs 2027 Perşembe son gündür; 17 Mayıs Kurban Bayramı nedeniyle kayar.', [], job.cal);
  assert.strictEqual(c2.children.length, 0);
  const c3 = mk();
  fn(c3, 'Son gün 17 Mayıs Pazartesi.', []);
  assert.strictEqual(c3.children.length, 0, 'cal yoksa takvim uyarısı yok');
  // Bağlantılar: canlı cevap, geçmiş yeniden çizim ve düzeltme (refine) aynı kontrolü kullanır
  const pj = extractFn(appSrc, 'presentJob');
  assert.ok(pj.includes('if (job.cal) entry.cal = job.cal;') && pj.includes('updateForbidWarning(card, finalText, entry.mevzuat, entry.cal);'));
  assert.ok(appSrc.includes("updateForbidWarning(card, item.a || '', item.mevzuat, item.cal);"));
  assert.ok(appSrc.includes('updateForbidWarning(card, text, mevSpecs, historyEntry && historyEntry.cal);'));
  assert.ok(!/innerHTML/.test(fw));
});

console.log('\nCevap Düzenle & Hatırla: kart içi düzenleme, kalıcı kayıt, anında getirme, güvenlik kilidi (app.js bağlantıları)');
const DUZ = require('../renderer/duzeltme.js');
// Küçük sahte DOM (yalnız bu testler için)
class FakeEl {
  constructor(tag = 'div') { this.tagName = tag.toUpperCase(); this.children = []; this.className = ''; this.style = {}; this.textContent = ''; this.dataset = {}; this.parentNode = null;
    const self = this;
    this.classList = { add: (c) => { if (!self.classList.contains(c)) self.className = `${self.className} ${c}`.trim(); }, remove: (c) => { self.className = self.className.split(/\s+/).filter((x) => x !== c).join(' '); },
      contains: (c) => self.className.split(/\s+/).includes(c), toggle: (c, on) => (on === false || (on === undefined && self.classList.contains(c)) ? self.classList.remove(c) : self.classList.add(c)) }; }
  appendChild(c) { if (c.parentNode) c.remove(); c.parentNode = this; this.children.push(c); return c; }
  insertBefore(c, ref) { if (c.parentNode) c.remove(); c.parentNode = this; const i = ref ? this.children.indexOf(ref) : -1; if (i < 0) this.children.push(c); else this.children.splice(i, 0, c); return c; }
  remove() { if (this.parentNode) { const p = this.parentNode; p.children = p.children.filter((x) => x !== this); this.parentNode = null; } }
  get firstChild() { return this.children[0] || null; }
  _all() { return this.children.flatMap((c) => [c, ...c._all()]); }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  querySelectorAll(sel) { const cls = sel.split('.').filter(Boolean); return this._all().filter((e) => cls.every((c) => e.className.split(/\s+/).includes(c))); }
}
const fakeDoc = { createElement: (t) => new FakeEl(t) };
function editHarness() {
  const db = {};
  const storeStub = { get: (k, d) => (db[k] !== undefined ? db[k] : d), set: (k, v) => { db[k] = JSON.parse(JSON.stringify(v)); } };
  const calls = { save: 0, toast: [], tracker: 0 };
  const hist = [];
  const code = [
    ['getSavedEdits', 'setSavedEdits', 'deleteSavedEdit', 'findSavedEdit', 'markCardEdited', 'recheckAnswer', 'applyEditedAnswer', 'updateForbidWarning'].map((n) => extractFn(appSrc, n)).join('\n'),
    'return { getSavedEdits, setSavedEdits, findSavedEdit, applyEditedAnswer, deleteSavedEdit, recheckAnswer };'
  ].join('\n');
  // eslint-disable-next-line no-new-func
  const api = new Function('DUZ', 'HESAP', 'MUH', 'document', 'store', 'EDITS_KEY', 'sessionHistory', 'saveCompanyHistory', 'setAnswerText', 'updateCodeTracker', 'showToast', 'renderEditsList', 'isEnglishText', code)(
    DUZ, HESAP, MUH, fakeDoc, storeStub, 'answerEdits', hist, () => { calls.save++; }, (el, t) => { el.dataset.raw = t; el.textContent = t; },
    () => { calls.tracker++; }, (m) => calls.toast.push(m), () => {}, () => false);
  const mkCard = (q) => {
    const card = new FakeEl(); card.className = 'qa-card tech';
    const head = card.appendChild(new FakeEl()); head.className = 'qa-q';
    const meta = head.appendChild(new FakeEl()); meta.className = 'qa-meta';
    const ansEl = card.appendChild(new FakeEl()); ansEl.className = 'qa-a';
    const entry = { q, a: 'eski', cardType: 'tech', badge: 'TEKNİK · TR' };
    hist.push(entry);
    return { card, ansEl, entry };
  };
  return { api, db, calls, mkCard, hist };
}
test('Düzenle → Kaydet: kart metni güncellenir, geçmiş + kalıcı DB (answerEdits) yazılır, rozet eklenir, kod-ad kontrolü düzenlenmiş metinde çalışır', () => {
  const h = editHarness();
  const q = 'Mal alışında hangi hesapları kullanırsın?';
  const { card, ansEl, entry } = h.mkCard(q);
  h.api.applyEditedAnswer(card, q, ansEl, entry, 'Mal alışında 153 Satıcılar borç, 320 Satıcılar alacak yazarım.');
  assert.strictEqual(ansEl.textContent, 'Mal alışında 153 Satıcılar borç, 320 Satıcılar alacak yazarım.');
  assert.ok(entry.edited === true && entry.a.startsWith('Mal alışında 153') && h.calls.save === 1);
  assert.strictEqual(h.db.answerEdits.length, 1);
  assert.strictEqual(h.db.answerEdits[0].q, q);
  assert.ok(card._editId && card._editId === h.db.answerEdits[0].id);
  assert.ok(card.querySelector('.badge.edit-b') && card.querySelector('.badge.edit-b').textContent === '✎ Kayıtlı Düzeltme');
  const warn = card.querySelector('.forbid-warn');
  assert.ok(warn && warn.textContent.includes('Hesap kodu-adı: 153 = Ticari Mallar'), warn && warn.textContent);
  assert.ok(h.calls.tracker >= 1, 'kod rozeti yeniden çalışır');
  // Düzeltilmiş doğru metin → uyarı kalkar, aynı kayıt güncellenir (üzerine yazar)
  h.api.applyEditedAnswer(card, q, ansEl, entry, 'Mal alışında 153 Ticari Mallar borç, 191 İndirilecek KDV borç, 320 Satıcılar alacak yazarım.');
  assert.strictEqual(card.querySelector('.forbid-warn'), null);
  assert.strictEqual(h.db.answerEdits.length, 1);
  assert.ok(h.db.answerEdits[0].a.includes('153 Ticari Mallar'));
  assert.strictEqual(card.querySelectorAll('.badge.edit-b').length, 1, 'rozet tek');
});
test('Takvim kontrolü düzenlenmiş metinde çalışır; kayıt aynı soruda gelir, dönem/tutar farkında gelmez; Kaydı Sil kalıcı siler', () => {
  const h = editHarness();
  const q = '2027 1. dönem geçici vergi son günü ne zaman?';
  const { card, ansEl, entry } = h.mkCard(q);
  h.api.applyEditedAnswer(card, q, ansEl, entry, 'Son gün 17 Mayıs Pazartesi, tatil yok.');
  assert.ok(card.querySelector('.forbid-warn').textContent.includes('Takvim'), 'takvim uyarısı');
  h.api.applyEditedAnswer(card, q, ansEl, entry, '20 Mayıs 2027 Perşembe; 17 Mayıs Kurban Bayramı ve 19 Mayıs nedeniyle kayar.');
  assert.strictEqual(card.querySelector('.forbid-warn'), null);
  assert.ok(h.api.findSavedEdit('Peki 2027 1. dönem geçici vergi son günü ne zaman'));
  assert.strictEqual(h.api.findSavedEdit('2027 2. dönem geçici vergi son günü ne zaman?'), null);
  const q2 = '100.000 TL + %20 KDV ile mal alışı kaydı nasıl?';
  const c2 = h.mkCard(q2);
  h.api.applyEditedAnswer(c2.card, q2, c2.ansEl, c2.entry, '153 (B) 100.000 + 191 (B) 20.000 / 320 (A) 120.000 TL');
  assert.ok(h.api.findSavedEdit('100.000 TL + %20 KDV ile mal alışı kaydı nasıl'));
  assert.strictEqual(h.api.findSavedEdit('250.000 TL + %20 KDV ile mal alışı kaydı nasıl?'), null);
  assert.strictEqual(h.db.answerEdits.length, 2);
  h.api.deleteSavedEdit(card._editId);
  assert.strictEqual(h.db.answerEdits.length, 1);
  assert.strictEqual(h.api.findSavedEdit(q), null, 'silinen kayıt artık gelmez');
});
test('Anında getirme: generateAnswer kayıtlı düzeltmeyi Gemini/havuzdan ÖNCE kontrol eder; Yeniden Üret atlar; spekülasyon başlamaz', () => {
  const ga = extractFn(appSrc, 'generateAnswer');
  assert.ok(ga.includes("function generateAnswer(textToAnswer, isManual = false, capturedHint = '', compound = false, opts = null)"));
  const iMark = ga.indexOf('markAnswered(cleanQ);');
  const iEdit = ga.indexOf('const saved = findSavedEdit(cleanQ);');
  const iPool = ga.indexOf('matchPool(cleanQ');
  const iKey = ga.indexOf("store.get('gmKey'");
  assert.ok(iMark > 0 && iEdit > iMark && iEdit < iPool && iEdit < iKey, 'sıra: tekrar kontrolü → düzeltme → havuz → Gemini');
  assert.ok(ga.includes('if (!compound && !(opts && opts.skipEdits)) {') && ga.includes('showSavedEdit(cleanQ, saved);') && ga.includes('cancelSpeculation();\n      abortVisibleJob();'));
  assert.ok(extractFn(appSrc, 'scheduleSpeculation').includes('if (findSavedEdit(q)) return;'));
  const aa = extractFn(appSrc, 'attachActions');
  assert.ok(aa.includes("editBtn.textContent = 'Düzenle';") && aa.includes("regenBtn.textContent = 'Yeniden Üret';") && aa.includes("delEditBtn.textContent = 'Kaydı Sil';"));
  assert.ok(aa.includes("generateAnswer(questionText, true, '', false, { skipEdits: true })"));
  const sse = extractFn(appSrc, 'showSavedEdit');
  assert.ok(sse.includes("showCard(q, saved.a, 'edited', '✎ Kayıtlı Düzeltme', 'full')") && sse.includes('card._editedHit = true;') && sse.includes('recheckAnswer(card, q, saved.a, entry);'));
});
test('Kırmızı çizgiler: innerHTML/inline JS yok, düzenlenen kart kamera/temizlikte silinmez, script sırası, Ayarlar listesi, init sırası', () => {
  for (const n of ['attachActions', 'startInlineEdit', 'applyEditedAnswer', 'showSavedEdit', 'renderEditsList', 'markCardEdited', 'recheckAnswer', 'initEditsUi']) {
    assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML|eval\(|new Function/.test(extractFn(appSrc, n)), n);
  }
  const se = extractFn(appSrc, 'startInlineEdit');
  assert.ok(se.includes("document.createElement('textarea')") && se.includes("saveBtn.textContent = 'Kaydet';") && se.includes("cancelBtn.textContent = 'İptal';") && se.includes('ta.value = getRaw(ansEl);'));
  assert.ok(extractFn(appSrc, 'trimDomCards').includes(':not(.pinned):not(.editing)'));
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.ok(html.indexOf('renderer/duzeltme.js') > html.indexOf('renderer/hesap.js') && html.indexOf('renderer/duzeltme.js') < html.indexOf('renderer/app.js'));
  assert.ok(html.includes('id="editsList"') && html.includes('id="editsCount"') && html.includes('id="editsToggleBtn"'));
  assert.ok(!/\son(click|load|error|keydown|input)\s*=/i.test(html), 'HTML içinde inline olay işleyici yok');
  assert.ok(html.includes("script-src 'self' blob:;"));
  assert.ok(appSrc.trimEnd().endsWith('initEditsUi();') && appSrc.indexOf('const DUZ = ') < appSrc.lastIndexOf('initEditsUi();'));
  assert.ok(appSrc.includes("const EDITS_KEY = 'answerEdits';"));
  const ds = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'duzeltme.js'), 'utf8');
  assert.ok(!/fetch\(|XMLHttpRequest|WebSocket|require\(|innerHTML|eval\(|document\./.test(ds), 'duzeltme.js saf');
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  assert.ok(pkg.scripts.test.includes('node test/duzeltme.test.js'));
});

console.log('\nGemini Helium: payload (thinkingLevel minimal, thinkingBudget YOK, örnekleme yok), token payı, grounding ve yedek, geçiş');
test('Helium payload: thinkingConfig { thinkingLevel: "minimal" }; thinkingBudget, temperature, topP, topK GÖNDERİLMEZ; eski model aynen', () => {
  const api = new Function([...THINK_CONSTS, ...['withThinking', 'withThinkingReserve'].map((f) => extractFn(appSrc, f)), 'return { withThinking, withThinkingReserve };'].join('\n'))();
  const body = { contents: [{ role: 'user', parts: [{ text: 'q' }] }], generationConfig: { maxOutputTokens: 1024, temperature: 0.1, topP: 0.9, topK: 40 } };
  for (const mode of ['level', 'low', 'budget0', 'default']) {
    const g = api.withThinkingReserve(api.withThinking(body, mode, 'gemini-helium'), mode, 'gemini-helium').generationConfig;
    const json = JSON.stringify(g);
    assert.ok(!/thinkingBudget|thinking_budget/.test(json), `${mode}: thinkingBudget yok`);
    assert.ok(!('temperature' in g) && !('topP' in g) && !('topK' in g), `${mode}: örnekleme yok`);
  }
  const h = api.withThinkingReserve(api.withThinking(body, 'level', 'gemini-helium'), 'level', 'gemini-helium').generationConfig;
  assert.deepStrictEqual(h.thinkingConfig, { thinkingLevel: 'minimal' });
  assert.strictEqual(h.maxOutputTokens, 2048, 'Helium: 1024 cevap tavanı + 1024 düşünme payı');
  assert.strictEqual(api.withThinking(body, 'budget0', 'gemini-helium').generationConfig.thinkingConfig.thinkingLevel, 'low', 'eski budget0 kaydı Helium\'da low olur');
  // models/ önekli ve Hydrogen de örnekleme göndermez
  assert.ok(!('temperature' in api.withThinking(body, 'level', 'models/gemini-helium').generationConfig));
  assert.ok(!('temperature' in api.withThinking(body, 'low', 'gemini-4-hydrogen').generationConfig));
  // Eski model (gemini-3-flash-preview) değişmez: sıcaklık kalır, minimal + 512 pay
  const f = api.withThinkingReserve(api.withThinking(body, 'level', 'gemini-3-flash-preview'), 'level', 'gemini-3-flash-preview').generationConfig;
  assert.deepStrictEqual([f.temperature, f.topP, f.topK, f.thinkingConfig.thinkingLevel, f.maxOutputTokens], [0.1, 0.9, 40, 'minimal', 1536]);
  assert.strictEqual(body.generationConfig.temperature, 0.1, 'girdi değiştirilmez');
  // Bütçe parametresi 2.5 sınıfı modele de gönderilmez
  assert.deepStrictEqual(api.withThinking(body, 'budget0', 'gemini-2.5-flash-lite').generationConfig.thinkingConfig, { thinkingLevel: 'low' });
});
test('geminiRequest (Helium): tek istek minimal; minimal reddedilirse low → ayarsız, ASLA thinkingBudget; eski budget0 kaydı yok sayılır', async () => {
  const mem = {};
  const h = await thinkRequest([], 'gemini-helium', mem);
  assert.deepStrictEqual(h.steps, [['minimal', 2048]]);
  assert.strictEqual(mem.gmThinkingModes['gemini-helium'], 'level');
  const rej = await thinkRequest(['minimal', 'low'], 'gemini-helium', {});
  assert.deepStrictEqual(rej.steps.map((x) => x[0]), ['minimal', 'low', 'yok'], 'budget0 adımı atlanır');
  const legacy = await thinkRequest([], 'gemini-helium', { gmThinkingModes: { 'gemini-helium': 'budget0' } });
  assert.deepStrictEqual(legacy.steps, [['minimal', 2048]]);
});
test('Token payı: 1024 tavanı korunur; Helium minimal düşünmesi (ör. 900 tok) cevaba ≥ 1024 bırakır; MAX_TOKENS + metinsiz → yedek modelle tekrar', async () => {
  assert.ok(/const MIN_OUTPUT_TOKENS = 1024;/.test(appSrc) && /const HELIUM_RESERVE_TOKENS = 1024;/.test(appSrc));
  const api = new Function([...THINK_CONSTS, extractFn(appSrc, 'withThinkingReserve'), 'return withThinkingReserve;'].join('\n'))();
  const cap = api({ generationConfig: { maxOutputTokens: 1024 } }, 'level', 'gemini-helium').generationConfig.maxOutputTokens;
  assert.ok(cap - 900 >= 1024, `${cap}`);
  assert.strictEqual(api({ generationConfig: { maxOutputTokens: 1280 } }, 'level', 'gemini-helium').generationConfig.maxOutputTokens, 2304, 'birleşik soru');
  assert.strictEqual(api({ generationConfig: { maxOutputTokens: 8 } }, 'level', 'gemini-helium').generationConfig.maxOutputTokens, 8, 'sonda');
  // Akış: birincil Helium yalnız düşünüp MAX_TOKENS ile metinsiz biterse aynı istek gemini-3-flash-preview'a gider
  const reqs = [];
  const code = ['const FIRST_TOKEN_TIMEOUT_MS = 5000;', 'const RETRYABLE_STATUS = new Set([408, 429, 500, 502, 503, 504]);', 'const modelCooldownUntil = {};', 'const thinkingObserved = {};',
    'const GROUNDING_FAIL_STATUS = new Set([400, 403, 429]); const groundingOff = {};', extractFn(appSrc, 'hasSearchTool'), extractFn(appSrc, 'withoutSearch'),
    extractFn(appSrc, 'isModelGoneError'), extractFnObjParams(appSrc, 'streamWithFallback'), 'return streamWithFallback;'].join('\n');
  const swf = new Function('modelChain', 'geminiRequest', 'readApiError', 'streamGeminiSSE', 'delay', 'abortError', 'replaceGoneModel', code)(
    () => ['gemini-helium', 'gemini-3-flash-preview'],
    async ({ model }) => { reqs.push(model); return { ok: true, status: 200, model, headers: { get: () => null } }; },
    async () => '', async (r, onChunk) => (r.model === 'gemini-helium' ? { finishReason: 'MAX_TOKENS', thoughts: 2048 } : (onChunk('cevap'), { finishReason: 'STOP' })),
    async () => {}, () => Object.assign(new Error('abort'), { name: 'AbortError' }), async () => '');
  let text = '';
  const meta = await swf({ body: {}, signal: new AbortController().signal, onChunk: (c) => { text += c; return false; } });
  assert.deepStrictEqual(reqs, ['gemini-helium', 'gemini-3-flash-preview']);
  assert.strictEqual(meta.model, 'gemini-3-flash-preview');
  assert.strictEqual(text, 'cevap');
});
function groundingHarness(script) {
  const reqs = [];
  const code = ['const FIRST_TOKEN_TIMEOUT_MS = 5000;', 'const RETRYABLE_STATUS = new Set([408, 429, 500, 502, 503, 504]);', 'const modelCooldownUntil = {};', 'const thinkingObserved = {};',
    'const GROUNDING_FAIL_STATUS = new Set([400, 403, 429]); const groundingOff = {};', extractFn(appSrc, 'hasSearchTool'), extractFn(appSrc, 'withoutSearch'),
    extractFn(appSrc, 'isModelGoneError'), extractFnObjParams(appSrc, 'streamWithFallback'), 'return { streamWithFallback, groundingOff, modelCooldownUntil };'].join('\n');
  const api = new Function('modelChain', 'geminiRequest', 'readApiError', 'streamGeminiSSE', 'delay', 'abortError', 'replaceGoneModel', 'console', code)(
    () => ['gemini-helium', 'gemini-3-flash-preview'],
    async ({ model, body }) => {
      const search = !!(body.tools && body.tools.length);
      reqs.push([model, search ? 'arama' : 'aramasız', body.contents[0].parts[0].text.includes('Google araması kullanılamadı')]);
      const st = script(model, search);
      return { ok: st === 200, status: st, headers: { get: () => null } };
    },
    async (r) => `HTTP ${r.status} — Search grounding is not available on the free tier`, async (r, onChunk) => { onChunk('cevap'); return { finishReason: 'STOP' }; },
    async () => {}, () => Object.assign(new Error('abort'), { name: 'AbortError' }), async () => '', { warn() {} });
  const body = { tools: [{ google_search: {} }], contents: [{ role: 'user', parts: [{ text: 'Görüşmeci: "Asgari ücret ne kadar?"' }] }], generationConfig: { maxOutputTokens: 1024 } };
  const run = () => api.streamWithFallback({ body, signal: new AbortController().signal, onChunk: () => false });
  return { api, reqs, run, body };
}
test('Grounding (Helium ücretsiz katman): 400/403/429 → aynı model aramasız tekrar; oturumda bir daha arama istenmez; istek gövdesi değişmez', async () => {
  for (const st of [400, 403, 429]) {
    const h = groundingHarness((m, search) => (search ? st : 200));
    const meta = await h.run();
    assert.strictEqual(meta.model, 'gemini-helium', String(st));
    assert.deepStrictEqual(h.reqs, [['gemini-helium', 'arama', false], ['gemini-helium', 'aramasız', true]], String(st));
    assert.strictEqual(h.api.groundingOff['gemini-helium'], true);
    assert.ok(h.body.tools && !h.body.contents[0].parts[0].text.includes('kullanılamadı'), 'orijinal gövde değişmez');
    await h.run();
    assert.deepStrictEqual(h.reqs.slice(2), [['gemini-helium', 'aramasız', true]], 'ikinci istekte doğrudan aramasız');
  }
});
test('Grounding: aramasız da başarısızsa gemini-3-flash-preview yedeği devralır; aramasız istekte grounding dalı çalışmaz', async () => {
  const h = groundingHarness((m, search) => (m === 'gemini-helium' ? (search ? 403 : 503) : 200));
  const meta = await h.run();
  assert.strictEqual(meta.model, 'gemini-3-flash-preview');
  assert.deepStrictEqual(h.reqs.map((x) => x.slice(0, 2)), [['gemini-helium', 'arama'], ['gemini-helium', 'aramasız'], ['gemini-3-flash-preview', 'arama']]);
  // Arama olmayan istek: 400 → doğrudan hata (thinking/biçim hatası grounding sanılmaz)
  const h2 = groundingHarness(() => 400);
  h2.body.tools = undefined;
  await assert.rejects(h2.api.streamWithFallback({ body: { contents: h2.body.contents }, signal: new AbortController().signal, onChunk: () => false }), (e) => e.status === 400);
  assert.strictEqual(h2.reqs.length, 1);
});
test('Çok turlu istek yok (stateless): içerik tek kullanıcı turu → thoughtSignature saklamaya gerek yok', () => {
  assert.ok(!/role: 'model'|role: "model"|thoughtSignature/.test(appSrc), 'model rolü/imza taşıyan çok turlu istek yok');
  const bab = extractFn(appSrc, 'buildAnswerBody');
  assert.ok(bab.includes("contents: [{ role: 'user', parts: [{ text: user }] }]"));
});
function migrationHarness(initial) {
  const mem = { ...initial };
  const storeStub = { get: (k, d) => (mem[k] !== undefined ? mem[k] : d), set: (k, v) => { mem[k] = v; }, merge: (o) => Object.assign(mem, o) };
  const consts = appSrc.slice(appSrc.indexOf("const DEFAULT_MODEL = 'gemini-helium';"), appSrc.indexOf('function migrateModelDefaults()'));
  const code = [consts, extractFn(appSrc, 'cleanModel'), extractFn(appSrc, 'migrateModelDefaults'), 'return migrateModelDefaults;'].join('\n');
  const run = new Function('store', 'console', code)(storeStub, { warn() {} });
  return { mem, run };
}
test('Geçiş (migration): yeni kurulum ve eski varsayılan → Helium + yedek 3-flash; elle seçilmiş model korunur; bir kez çalışır', () => {
  const fresh = migrationHarness({ cvText: 'CV' });
  assert.strictEqual(fresh.run(), true);
  assert.deepStrictEqual([fresh.mem.gmModel, fresh.mem.gmFallbackModel, fresh.mem.gmModelMigration, fresh.mem.cvText], ['gemini-helium', 'gemini-3-flash-preview', 'helium-2026-12', 'CV']);
  const old = migrationHarness({ gmModel: 'gemini-3-flash-preview', gmFallbackModel: 'gemini-flash-lite-latest' });
  old.run();
  assert.deepStrictEqual([old.mem.gmModel, old.mem.gmFallbackModel], ['gemini-helium', 'gemini-3-flash-preview']);
  const keepFb = migrationHarness({ gmModel: 'models/gemini-3-flash-preview', gmFallbackModel: 'gemini-3.8-flash' });
  keepFb.run();
  assert.deepStrictEqual([keepFb.mem.gmModel, keepFb.mem.gmFallbackModel], ['gemini-helium', 'gemini-3.8-flash'], 'özel yedek korunur');
  const custom = migrationHarness({ gmModel: 'gemini-3.8-flash', gmFallbackModel: 'gemini-flash-lite-latest' });
  assert.strictEqual(custom.run(), false);
  assert.deepStrictEqual([custom.mem.gmModel, custom.mem.gmFallbackModel, custom.mem.gmModelMigration], ['gemini-3.8-flash', 'gemini-flash-lite-latest', 'helium-2026-12']);
  // Kullanıcı sonra Ayarlar'dan eski modele dönerse geçiş tekrar çalışıp geri almaz
  fresh.mem.gmModel = 'gemini-3-flash-preview';
  assert.strictEqual(fresh.run(), false);
  assert.strictEqual(fresh.mem.gmModel, 'gemini-3-flash-preview');
});
test('Ayarlar: Model profili seçimi (Helium Minimal ↔ 3-flash-preview) yedekle kaydedilir; HTML inline JS yok', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.ok(html.includes('<select id="gmModelPreset"') && html.includes('<option value="helium">gemini-helium (Minimal)') && html.includes('<option value="flash3">gemini-3-flash-preview</option>'));
  assert.ok(!/\son(click|change|input)\s*=/i.test(html));
  const mem = { gmModel: 'gemini-helium' };
  const inputs = { gmModelInput: { value: 'gemini-helium', focus() {} }, gmFallbackInput: { value: 'gemini-3-flash-preview' } };
  const presets = appSrc.slice(appSrc.indexOf('const MODEL_PRESETS = {'), appSrc.indexOf('/*\n * Tek seferlik geçiş'));
  const code = ["const DEFAULT_MODEL = 'gemini-helium';", presets, 'const modelCooldownUntil = { "gemini-3-flash-preview": 9e15 }; const thinkingProbeDone = {};',
    ...['cleanModel', 'presetForModel', 'applyModelPreset'].map((f) => extractFn(appSrc, f)), 'return { presetForModel, applyModelPreset, modelCooldownUntil };'].join('\n');
  const A = new Function('store', 'gmModelInput', 'gmFallbackInput', 'renderModelNotice', 'probeThinkingOnce', code)(
    { merge: (o) => Object.assign(mem, o) }, inputs.gmModelInput, inputs.gmFallbackInput, () => {}, () => {});
  assert.deepStrictEqual(['gemini-helium', 'models/gemini-helium', 'gemini-3-flash-preview', 'gemini-3.8-flash', ''].map(A.presetForModel), ['helium', 'helium', 'flash3', 'custom', 'helium']);
  assert.ok(A.applyModelPreset('flash3'));
  assert.deepStrictEqual([mem.gmModel, mem.gmFallbackModel, inputs.gmModelInput.value], ['gemini-3-flash-preview', 'gemini-flash-lite-latest', 'gemini-3-flash-preview']);
  assert.strictEqual(A.modelCooldownUntil['gemini-3-flash-preview'], undefined, 'soğuma sıfırlanır');
  assert.ok(A.applyModelPreset('helium'));
  assert.deepStrictEqual([mem.gmModel, mem.gmFallbackModel], ['gemini-helium', 'gemini-3-flash-preview']);
  assert.strictEqual(A.applyModelPreset('custom'), false);
  // Model tarayıcı Helium'u "eski sürüm" sanıp kendiliğinden değiştirmez
  assert.strictEqual(modelApi().newerStableFlash('gemini-helium', MODEL_LIST), '');
});

test('Sağ tık menüsü: kısmen görünen alana odaklanırken oluşan kayma menüyü hemen kapatmaz (preventScroll + 300 ms); sonraki kaydırma kapatır', () => {
  const oz = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'ozellikler.js'), 'utf8');
  assert.ok(oz.includes('el.focus({ preventScroll: true })'));
  assert.ok(oz.includes("document.addEventListener('scroll', () => { if (editMenuEl && Date.now() - editMenuOpenedAt < 300) return; closeEditMenu(); }, true);"));
  assert.ok(oz.includes('editMenuOpenedAt = Date.now();'));
});

console.log('\nAPI anahtarı göster/gizle (göz simgesi) ve Ayarlar kapanınca otomatik gizleme');
test('HTML: iki anahtar kutusu password + data-secret; yanında type=button göz düğmesi (aria-label, aria-pressed, aria-controls); inline JS yok', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  for (const [id, label] of [['dgKey', 'Deepgram'], ['gmKey', 'Gemini']]) {
    assert.ok(new RegExp(`<input id="${id}" type="password"[^>]*data-secret="1"`).test(html), id);
    const btn = html.match(new RegExp(`<button type="button" class="key-eye" data-target="${id}"[^>]*>`));
    assert.ok(btn, `${id} düğmesi`);
    assert.ok(/aria-pressed="false"/.test(btn[0]) && new RegExp(`aria-label="${label} anahtarını göster"`).test(btn[0]) && new RegExp(`aria-controls="${id}"`).test(btn[0]), btn[0]);
  }
  assert.ok(!/\son(click|mousedown|change|input|load)\s*=/i.test(html), 'inline olay işleyici yok');
  assert.ok(html.includes("script-src 'self' blob:;"), 'CSP aynı');
});
function keyHarness() {
  const mk = (extra = {}) => {
    const el = { attrs: {}, dataset: {}, listeners: {}, style: {}, textContent: '', title: '', ...extra };
    el.setAttribute = (k, v) => { el.attrs[k] = String(v); };
    el.getAttribute = (k) => (k in el.attrs ? el.attrs[k] : null);
    el.addEventListener = (t, fn) => { (el.listeners[t] = el.listeners[t] || []).push(fn); };
    el.fire = (t, ev = {}) => (el.listeners[t] || []).forEach((fn) => fn({ preventDefault() { ev.prevented = true; }, ...ev }));
    return el;
  };
  const inputs = { dgKey: mk({ type: 'password', value: 'dg-gizli' }), gmKey: mk({ type: 'password', value: 'gm-gizli' }) };
  const btns = [mk({ dataset: { target: 'dgKey', label: 'Deepgram anahtarını' } }), mk({ dataset: { target: 'gmKey', label: 'Gemini anahtarını' } })];
  const settingsDiv = mk({ style: { display: 'flex' } });
  settingsDiv.querySelectorAll = (sel) => (sel === '.key-eye' ? btns : []);
  let observerCb = null;
  let observed = null;
  class FakeMO { constructor(cb) { observerCb = cb; } observe(t, o) { observed = [t, o]; } }
  const code = ['setKeyVisible', 'maskApiKeys', 'initKeyToggles'].map((f) => extractFn(appSrc, f)).join('\n') + '\nreturn { setKeyVisible, maskApiKeys, initKeyToggles };';
  const api = new Function('settingsDiv', '$', 'MutationObserver', code)(settingsDiv, (id) => inputs[id] || null, FakeMO);
  api.initKeyToggles();
  return { api, inputs, btns, settingsDiv, mo: () => observerCb, observed: () => observed };
}
test('Göz düğmesi: tıklayınca password ↔ text; aria-pressed / aria-label / simge güncellenir; mousedown odağı kutuda tutar; değer değişmez', () => {
  const h = keyHarness();
  const [dgBtn, gmBtn] = h.btns;
  assert.deepStrictEqual([h.inputs.dgKey.type, dgBtn.attrs['aria-pressed'], dgBtn.attrs['aria-label'], dgBtn.textContent], ['password', 'false', 'Deepgram anahtarını göster', '👁']);
  dgBtn.fire('click');
  assert.deepStrictEqual([h.inputs.dgKey.type, dgBtn.attrs['aria-pressed'], dgBtn.attrs['aria-label'], dgBtn.title], ['text', 'true', 'Deepgram anahtarını gizle', 'Anahtarı gizle']);
  assert.strictEqual(h.inputs.gmKey.type, 'password', 'diğer kutu etkilenmez');
  dgBtn.fire('click');
  assert.deepStrictEqual([h.inputs.dgKey.type, dgBtn.attrs['aria-pressed']], ['password', 'false']);
  const ev = {};
  gmBtn.fire('mousedown', ev);
  assert.strictEqual(ev.prevented, true, 'odak yazı kutusundan kaçmaz (sağ tık / imleç düzeltmesi korunur)');
  assert.strictEqual(h.inputs.dgKey.value, 'dg-gizli');
});
test('Ekran paylaşımı koruması: Ayarlar kapanınca (gözlemci) ya da maskApiKeys ile TÜM anahtarlar password olur; açıkken dokunulmaz', () => {
  const h = keyHarness();
  h.btns.forEach((b) => b.fire('click'));
  assert.deepStrictEqual([h.inputs.dgKey.type, h.inputs.gmKey.type], ['text', 'text']);
  assert.ok(h.observed()[0] === h.settingsDiv && h.observed()[1].attributeFilter[0] === 'style');
  h.mo()(); // panel hâlâ açık (flex) → dokunma
  assert.deepStrictEqual([h.inputs.dgKey.type, h.inputs.gmKey.type], ['text', 'text']);
  h.settingsDiv.style.display = 'none';
  h.mo()();
  assert.deepStrictEqual([h.inputs.dgKey.type, h.inputs.gmKey.type, h.btns[0].attrs['aria-pressed'], h.btns[1].textContent], ['password', 'password', 'false', '👁']);
  h.btns[1].fire('click');
  h.api.maskApiKeys();
  assert.strictEqual(h.inputs.gmKey.type, 'password');
});
test('Tüm kapanış yolları maskeler: Ayarlar düğmesi, Kaydet, Esc/closePanels; Notlar/Prova açılışı gözlemciyle; sağ tık menüsü açık kutuda da Kes/Kopyala kapalı', () => {
  const btnSrc = appSrc.slice(appSrc.indexOf("$('settingsBtn').onclick"), appSrc.indexOf('/*\n * API anahtarı göster/gizle'));
  assert.ok(btnSrc.indexOf('maskApiKeys();') !== -1 && btnSrc.indexOf('maskApiKeys();') < btnSrc.indexOf("settingsDiv.style.display = open ? 'none' : 'flex';"));
  const saveSrc = appSrc.slice(appSrc.indexOf("$('saveSettings').onclick"), appSrc.indexOf('testApiBtn.onclick'));
  assert.ok(/maskApiKeys\(\);\n  settingsDiv\.style\.display = 'none';/.test(saveSrc));
  assert.ok(/function closePanels\(\) \{\n  maskApiKeys\(\);/.test(appSrc));
  assert.ok(appSrc.includes('initKeyToggles();'));
  assert.ok(!/innerHTML/.test(['setKeyVisible', 'maskApiKeys', 'initKeyToggles'].map((f) => extractFn(appSrc, f)).join('')));
  const oz = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'ozellikler.js'), 'utf8');
  assert.ok(oz.includes("const secret = el.tagName === 'INPUT' && (el.type === 'password' || (el.dataset && el.dataset.secret === '1'));"));
  const OZ = require('../renderer/ozellikler.js');
  if (typeof OZ.editMenuModel === 'function') {
    const items = OZ.editMenuModel({ editable: true, readOnly: false, password: true, hasSelection: true });
    const st = Object.fromEntries(items.filter((x) => !x.sep).map((x) => [x.cmd, x.enabled]));
    assert.deepStrictEqual([st.cut, st.copy, st.paste], [false, false, true]);
  }
});

test('R13: canlı arama satırı kesinleşmemiş had kuralını taşır (TR+EN); teknik soruda sistem kuralları 7 ve 8 gider; SKT sorusunda yalnız SKT şeridi', () => {
  const build = bodyBuilder(true);
  const live = mkJob('2027 binek araç amortisman sınırı ne kadar?');
  const lb = build(live);
  const u = lb.contents[0].parts[0].text;
  assert.ok(lb.tools && u.includes('YDO ile hesaplanmış tahmini/küsuratlı rakamı ASLA kesin kanuni had gibi sunma') && u.includes('GVK mük. md. 123'), u.slice(0, 600));
  const sys = lb.systemInstruction.parts[0].text;
  assert.ok(sys.includes('7) KONU ÖNCELİĞİ') && sys.includes('8) KESİNLEŞMEMİŞ HAD'));
  const en = mkJob('What is the 2027 company car depreciation limit?', true);
  const eb = build(en);
  if (eb.tools) assert.ok(eb.contents[0].parts[0].text.includes('never present YDO-projected'));
  const skt = mkJob('Gıda ithalatında SKT yaklaşan/değeri düşen stok VUK ve TFRS');
  const sb = build(skt);
  assert.deepStrictEqual(skt.mevzuat, ['stok_deger_dusen']);
  assert.ok(skt.strip.startsWith('VUK 278') && !skt.strip.includes('159'));
  assert.strictEqual(sb.generationConfig.maxOutputTokens, 1024);
});

test('R14: yeni blok şeritleri canlı işte (kart/masraf, ödeme listesi, NetSuite); refine ERP yasağı NetSuite/ERP geçişi bloğunda kalkar', () => {
  const build = bodyBuilder(true);
  const kk = mkJob('Şirket kredi kartı ekstresini nasıl mutabık ederim?');
  build(kk);
  assert.deepStrictEqual(kk.mevzuat, ['kredi_karti_masraf']);
  assert.ok(kk.strip.includes('309 (B) / 102 (A)'), kk.strip);
  const ap = mkJob('Tedarikçi ödeme listesi nasıl hazırlanır?');
  build(ap);
  assert.deepStrictEqual(ap.mevzuat, ['ap_odeme']);
  const ns = mkJob('ERP geçişinde neye dikkat edersin?');
  build(ns);
  assert.deepStrictEqual(ns.mevzuat, ['netsuite_erp']);
  assert.ok(/const techNoErp = techQ && !erpRe\.test\(q\) && !refCtx\.some\(\(b\) => b && b\.spec === 'netsuite_erp'\);/.test(appSrc));
});

console.log('\nR15: Genel dil saflığı kuralı tüm cevap yollarında');
test('R15-2: ana sistem istemi (TR/EN, teknik + kişisel), Google aramalı istem, Kısalt, + STAR/Rakam, Çevir, ekran analizi ve soru önerisi dil saflığı kuralını taşır', async () => {
  const L = MUH.PROMPT_RULES.lang;
  // Kural içeriği: yasak terim örnekleri + izinli istisnalar
  for (const x of ['%100 akıcı ve sade Türkçe', 'payment run→ödeme listesi', '3-way match→üçlü eşleştirme', 'expense report→masraf formu', 'write-down→', 'cutoff→', 'aging→', 'migration→', 'accrual→', 'reconciliation→',
    'ERP', 'SAP', 'NetSuite', 'Logo', 'Luca', 'VUK', 'TFRS', 'TMS', 'KDV', 'GVK', 'KVK', 'TDHP', 'KKEG', 'IBAN', 'FIFO', 'e-Fatura', 'e-Arşiv', 'Excel', 'CSV']) assert.ok(L.tr.full.includes(x), x);
  assert.ok(L.en.full.includes('100% fluent English') && L.en.full.includes('Turkish legislation'));

  // Ana istem: teknik, kişisel ve aramalı sorular
  const build = bodyBuilder(true);
  const sysOf = (b) => b.systemInstruction.parts[0].text;
  for (const q of ['Payment run nasıl yapılır?', '3-way match nedir?', 'En büyük zayıf yönün nedir?', 'NetSuite deneyiminiz var mı?']) {
    const t = sysOf(build(mkJob(q)));
    assert.ok(t.includes(L.tr.full) && !t.includes(L.en.full), q);
  }
  for (const q of ['What is a payment run?', 'What is your greatest weakness?']) {
    const t = sysOf(build(mkJob(q, true)));
    assert.ok(t.includes(L.en.full) && !t.includes(L.tr.full), q);
  }
  const live = build(mkJob('2027 binek araç amortisman sınırı ne kadar?'));
  assert.ok(live.tools && sysOf(live).includes(L.tr.full) && live.contents[0].parts[0].text.includes(L.tr.search.trim()), 'aramalı istem');
  assert.strictEqual(live.generationConfig.maxOutputTokens, 1024);

  // Yardımcı düğmeler: refineAnswer gerçekten çalıştırılır
  const run = async (lang, q, action, ans) => {
    let prompt = '';
    const code = [
      'const store = { get: () => "k" }; const langSelect = { value: LANG }; const lastDetectedLang = "tr"; const sessionHistory = [];',
      'const window = { KALITE: require("../renderer/kalite.js") }; const MUH_RULES = MUH.PROMPT_RULES;',
      'function showToast(m) { throw new Error(m); } function getRaw(el) { return el.textContent; } function setAnswerText(el, t) { el.textContent = t; } function updateForbidWarning() {}',
      'async function geminiGenerateText(o) { onPrompt(o.body.contents[0].parts[0].text); return { text: "ok" }; }',
      extractFn(appSrc, 'refineAnswer'), 'return refineAnswer;'
    ].join('\n');
    // eslint-disable-next-line no-new-func
    const fn = new Function('require', 'NLP', 'MUH', 'LANG', 'onPrompt', code)(require, NLP, MUH, lang, (p) => { prompt = p; });
    await fn(q, action, { textContent: ans }, { classList: { contains: () => false, add() {}, remove() {} } }, null, []);
    return prompt;
  };
  const trAns = 'Ödeme listesini vadesi gelen faturalardan hazırlar, çift onaydan sonra bankaya iletirim.';
  const enAns = 'I prepare the payment list from approved invoices and release it after dual approval.';
  for (const action of ['shorten', 'example']) {
    for (const q of ['Payment run nasıl yapılır?', 'NetSuite deneyiminiz var mı?', 'Zor bir durumu nasıl çözdün?']) {
      const p = await run('tr', q, action, trAns);
      assert.ok(p.endsWith(L.tr.short) && !p.includes(L.en.short), `${action}: ${q}`);
    }
    const p = await run('en', 'How do you prepare a payment run?', action, enAns);
    assert.ok(p.endsWith(L.en.short) && !p.includes(L.tr.short), `${action} EN`);
  }
  assert.ok((await run('tr', 'Payment run nasıl yapılır?', 'translate', trAns)).endsWith(L.en.short), 'TR→EN çeviri');
  assert.ok((await run('en', 'How do you prepare a payment run?', 'translate', enAns)).endsWith(L.tr.short), 'EN→TR çeviri');

  // Ekran analizi ve görüşmeciye soru önerisi
  assert.ok(appSrc.includes("langInstruction = 'SADECE Türkçe yaz.' + MUH_RULES.lang.tr.short") && appSrc.includes("langInstruction = 'STRICTLY IN ENGLISH ONLY.' + MUH_RULES.lang.en.short"));
  assert.ok(fs.readFileSync(path.join(__dirname, '..', 'renderer', 'sorularim.js'), 'utf8').includes("dil: MUH_RULES.lang[isEn ? 'en' : 'tr'].short"));
});

console.log('\nR17: Takip sorusu tahmini ve ilana göre çalışma planı');
const TAKIP = require('../renderer/takip.js');
const PLAN = require('../renderer/plan.js');
const KALITE17 = require('../renderer/kalite.js');
test('R17-2: takip tablosu her blok ve alt maddeyi kapsar; her soru Türkçe, kısa ve bir bilgi bloğuna düşer', () => {
  const EN = /\b(vendor|bill|payment|expense|report|run|match|cutoff|accrual|reconciliation|write-?down|aging|migration|coa|invoice|ledger|closing|budget|forecast|pivot|xlookup|the|and|what|how)\b/i;
  MUH.BLOCKS.forEach((b) => {
    const subs = [...(b.parts || []), ...(b.notes || [])];
    if (!b.parts) assert.ok(TAKIP.TOPICS[b.id], b.id);
    subs.forEach((x) => assert.ok(TAKIP.TOPICS[`${b.id}:${x.id}`], `${b.id}:${x.id}`));
  });
  Object.keys(TAKIP.TOPICS).forEach((k) => {
    const t = TAKIP.topic(k);
    assert.ok(t.label && t.next.length >= 2, k);
    const keys = MUH.selectAccountingContext(t.ask).flatMap((b) => TAKIP.specKeys(b.spec));
    assert.ok(keys.includes(k), `${k}: "${t.ask}" → ${keys}`);
    t.next.forEach((q) => {
      assert.ok(q.endsWith('?') && q.length <= 110 && !EN.test(q), q);
      assert.ok(MUH.selectAccountingContext(q).length, `bloksuz takip: ${q}`);
    });
  });
});
test('R17-3: localFollowUps 2 soru verir, sorulmuş soruları atlar; parseFollowUps numara/açıklama ayıklar', () => {
  const two = TAKIP.localFollowUps(['kdv1'], 'KDV-1 beyannamesi nasıl hazırlanır?');
  assert.strictEqual(two.length, 2);
  const next = TAKIP.localFollowUps(['kdv1'], 'KDV-1 nedir?', [two[0]]);
  assert.ok(!next.includes(two[0]) && next.length === 2);
  assert.strictEqual(TAKIP.localFollowUps(['ihracat_detay:parts:teslim,avans_kur'], 'x').length, 2);
  assert.deepStrictEqual(TAKIP.localFollowUps([], 'Kendinizden bahseder misiniz?'), []);
  assert.deepStrictEqual(TAKIP.parseFollowUps('1. Bu süreçte ekibiniz kaç kişiydi?\n- "Sonucu nasıl ölçtünüz?"\nAçıklama satırı\n3) Üçüncü soru nedir?', 'x'),
    ['Bu süreçte ekibiniz kaç kişiydi?', 'Sonucu nasıl ölçtünüz?']);
  const L = MUH.PROMPT_RULES.lang;
  assert.ok(TAKIP.buildPrompt('s', 'c', false, L.tr.short).endsWith(L.tr.short) && TAKIP.buildPrompt('q', 'a', true, L.en.short).endsWith(L.en.short));
});
test('R17-4: takip sorusu ana cevabı bekletmez: süre ölçüldükten sonra planlanır, yeni cevap işi onu iptal eder, istemi değiştirmez', () => {
  const pj = extractFn(appSrc, 'presentJob');
  const at = pj.indexOf('scheduleFollowUps(');
  assert.ok(at > pj.indexOf('logLatency({ total: totalMs })') && at > pj.indexOf('attachActions(card, displayQ, ansEl, false, entry)'));
  assert.ok(!/await\s+scheduleFollowUps/.test(appSrc) && !extractFn(appSrc, 'runAnswerJob').includes('FollowUps') && !extractFn(appSrc, 'buildAnswerBody').includes('TAKIP'));
  const cj = appSrc.slice(appSrc.indexOf('function createAnswerJob('), appSrc.indexOf('function emitJob('));
  assert.ok(cj.indexOf('cancelFollowUps()') > 0 && cj.indexOf('cancelFollowUps()') < cj.indexOf('runAnswerJob(job)'));
  const oz = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'ozellikler.js'), 'utf8');
  const sf = extractFn(oz, 'scheduleFollowUps');
  assert.ok(sf.includes('background: true') && sf.includes('signal: ctrl.signal') && sf.includes('modelCooldownUntil'));
  ['takip.js', 'plan.js'].forEach((f) => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'renderer', f), 'utf8');
    assert.ok(!/fetch\(|XMLHttpRequest|innerHTML|eval\(|document\./.test(src), `${f} saf`);
  });
});
test('R17-5: çalışma planı ilandaki teknik, kişisel ve bilinmeyen maddeleri ayırır; prova puanı ve CV durumu belirler', () => {
  const jd = ['Aranan Nitelikler:', '- Üniversitelerin İktisat, İşletme bölümlerinden mezun', '- Muhasebe alanında en az 3 yıl deneyimli', '- Logo veya SAP kullanabilen, tercihen NetSuite deneyimi olan',
    '- İyi derecede İngilizce bilen', 'Sorumluluklar:', '- Şirket kredi kartı ve personel masraf mutabakatlarının yapılması', '- Tedarikçi banka kayıtları ve ödeme listesinin hazırlanması',
    '- KDV, Muhtasar, Geçici Vergi ve Kurumlar Vergisi beyannamelerinin hazırlanması', '- Muhasebe altyapısının NetSuite geçişinde veri aktarımı', '- Sözleşme arşivinin düzenlenmesi ve takibi', 'Yemek kartı ve özel sağlık sigortası sunuyoruz'].join('\n');
  const opts = { cv: '6 yıl muhasebe deneyimi, SAP, Logo, İktisat mezunu', stories: [], history: [{ id: 'kdv1', score: 90 }, { id: 'plan:ap_odeme', score: 55 }], goldKeys: { kdv1: ['kdv1'] }, days: 3 };
  const p = PLAN.buildPlan(jd, opts);
  const st = {};
  [...p.topics, ...p.personal].forEach((x) => { st[x.key] = x.status; });
  ['kredi_karti_masraf', 'ap_odeme', 'gecici_vergi', 'kurumlar_vergisi', 'bordro_muhsgk', 'netsuite_erp'].forEach((k) => assert.strictEqual(st[k], 'calis', k));
  assert.strictEqual(st.kdv1, 'hazir');
  assert.deepStrictEqual([st['kisisel:Logo'], st['kisisel:SAP'], st['kisisel:NetSuite'], st['kisisel:İngilizce'], st['kisisel:Deneyim süresi'], st['kisisel:Üniversite mezuniyeti']],
    ['hazir', 'hazir', 'eksik', 'eksik', 'hazir', 'hazir']);
  assert.strictEqual(p.unknown.length, 1);
  assert.ok(/arşiv/i.test(p.unknown[0].label));
  // Her açık madde plana tam bir kez girer; hazır olan girmez
  const flat = p.days.flat();
  assert.strictEqual(flat.length, p.counts.calis + p.counts.eksik);
  assert.strictEqual(new Set(flat).size, flat.length);
  assert.ok(!flat.includes('kdv1') && p.days.length === 3);
  const p2 = PLAN.buildPlan(jd, { ...opts, marked: { ap_odeme: 1 } });
  assert.strictEqual(p2.topics.find((x) => x.key === 'ap_odeme').status, 'hazir');
  assert.strictEqual(PLAN.scoresByTopic([{ id: 'plan:kdv1', score: 95, pass: false }]).kdv1, 79, 'KALDI → hazır sayılmaz');
  assert.strictEqual(PLAN.buildPlan('', {}).counts.toplam, 0);
});
test('R17-6: plan provası her konuda ölçütlüdür: referans tam puan alır, içeriksiz cevap "hazır" sayılmaz', () => {
  Object.keys(TAKIP.TOPICS).forEach((k) => {
    const g = PLAN.practiceQuestion(k);
    assert.ok(Object.keys(g.must).length >= 2, k);
    assert.strictEqual(KALITE17.score(g, MUH.formatReference(MUH.selectAccountingContext(g.q))).score, 100, k);
    assert.ok(KALITE17.score(g, 'Bu konuda titiz çalışırım ve kayıtları düzenli tutarım.').score < PLAN.READY_SCORE, k);
  });
});
test('R17-7: arayüz bağları: betik sırası, satır içi JS yok, onay kutusu ve plan düğmeleri', () => {
  const h = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const o = ['tr_muhasebe_2026.js', 'takip.js', 'plan.js', 'app.js', 'ozellikler.js'].map((f) => h.indexOf(`renderer/${f}`));
  assert.ok(o.every((x, i) => x > 0 && (!i || x > o[i - 1])), String(o));
  ['takipChk', 'provaPlanBtn', 'planFromJdBtn', 'planBox', 'planHead', 'planDays', 'planList'].forEach((id) => assert.ok(h.includes(`id="${id}"`), id));
  assert.ok(!/\son(click|change|input)=/i.test(h));
});

const KIMLIK28 = require('../renderer/kimlik.js');
test('R28: Fiba hazırlığı: 4 yıl ve beyanname cevabı yalnız Fiba\'da; Deli Deli ve diğer şirketler etkilenmez; dürüst süre', () => {
  const H = require('../renderer/hazir.js'); const f = 'Fiba Yenilenebilir Enerji'; const id = (q, c) => { const x = H.forQuestion(q, c); return x && x.id; };
  H.FIBA.forEach((g) => { const r = KALITE17.score(g, g.cevap, { checkLength: true, specs: [] }); assert.ok(r.score === 100 && r.pass && r.words >= 60 && r.words <= 85 && r.sentences <= 7 && !KIMLIK28.uzunCumle(g.cevap, 16).length, `${g.id}: ${r.score}/${r.words}/${r.sentences}/${r.missing}`); assert.strictEqual(id(g.q, f), g.id); assert.strictEqual(id(g.q, 'Genel'), null); });
  ['Toplam kaç yıl tecrübeniz var?', 'İlanda en az beş yıl deneyim arıyoruz, sizinki yeterli mi?', 'How many years of experience do you have?'].forEach((q) => assert.strictEqual(id(q, f), 'hazir:fiba_tecrube', q));
  ['Hangi beyannameleri hazırladınız?', 'Beyanname deneyiminiz var mı?'].forEach((q) => assert.strictEqual(id(q, f), 'hazir:fiba_beyanname', q));
  ['Belgeler kaç yıl saklanır?', 'KDV-1 beyannamesi ne zaman verilir?', 'Dynamics 365 deneyiminiz kaç yıl?', 'Rüzgâr santralinin amortismanı kaç yıl?', 'Kendinizden bahseder misiniz?'].forEach((q) => assert.strictEqual(id(q, f), null, q));
  assert.ok(/dört yıl/.test(H.FIBA[0].cevap) && /beş yılın biraz altındayım/.test(H.FIBA[0].cevap)); assert.strictEqual(id('Toplam kaç yıl tecrübeniz var?', 'Deli Deli'), null);
});


console.log('\nR30: Fiba gerçek görüşme kaydı (24.12.2026): kişisel kilit, konuşma dili, STT, yarım soru, kapanış');
const KIM30 = require('../renderer/kimlik.js');
// Enerji ifadeleri yalnız enerji şirketi görüşmesinde geçerlidir (25.12.2026)
const enerjide = (f) => { KIM30.setBaglam(() => ({ ad: 'Fiba Yenilenebilir Enerji', ilan: '' })); try { return f(); } finally { KIM30.setBaglam(() => ({ ad: '', ilan: '' })); } };
const Y30 = (q, o) => { const r = KIM30.yanit(q, null, o); return r && r.konu; };
const T30 = (a, soru = '') => KIM30.temizle(a, null, { soru });
test('R30-1: SMMM stajı, lise, ikamet, süre ve program sorusu profilden cevaplanır (modelsiz)', () => {
  const c = (q) => KIM30.yanit(q).cevap;
  assert.ok(/henüz başlamadı/.test(c('Ne kadar kaldı stajınız? Onu soracaktım.')) && /Staja Giriş Sınavı/.test(c('Ne kadar kaldı stajınız?')) && !/yeterlilik|bitti/i.test(c('Ne kadar kaldı stajınız?')));
  const l = c('Bu işletmeden önce meslek lisesi mezunu musunuz yoksa normal lise mi?'); assert.ok(/^Meslek lisesi değil, düz lise/.test(l) && /Uğur Okulları/.test(l) && /Anadolu Üniversitesi/.test(l));
  assert.ok(/^Şişli'de oturuyorum/.test(c(KIM30.sttDuzelt('Siz çiftlidesiniz, hiç lokasyonunuza baktınız mı?')))); assert.ok(/Toplam dört yıl/.test(c('Toplam kaç yıl tecrübeniz var?')) && !/altındayım/.test(c('Toplam kaç yıl tecrübeniz var?')) && /biraz altındayım/.test(c('En az 5 yıl tecrübe istiyoruz, kaç yıl tecrübeniz var?')));
  assert.ok(/^Evet, SAP'yi bir buçuk yıl kullandım\. KPMG üzerinden Borusan'a/.test(c('SAP kullandınız mı?')) && /MIRO/.test(c('SAP de hangi modülleri kullandınız?'))); assert.strictEqual(KIM30.yanit('SAP yi kaç yıl kullandınız?').uyari, ''); assert.ok(/kullanım süresi yok/.test(KIM30.yanit('SAP yi kaç yıl kullandınız?', { detay: 'x' }).uyari)); assert.strictEqual(KIM30.yanit('SAP kullandınız mı?', { detay: '' }).cevap, 'Evet, SAP kullandım. Ayrıca Logo Tiger, Orka ve Luca ile de çalıştım.'); assert.ok(/SAP, Logo Tiger, Orka ve Luca kullandım\..*ileri düzeyde/.test(c('Hangi programları kullandınız?'))); ['Netsis', 'Dynamics 365'].forEach((x) => assert.ok(new RegExp(`^${x} programını doğrudan kullanmadım`).test(c(`${x} kullandınız mı?`)), x));
  ['SAP de satın alma sürecini hangi işlem kodlarıyla yürütürsün?', 'Stajyer bordrosu nasıl yapılır?', 'Yeni lokasyon açılışında muhasebe kaydı nasıl olur?', 'Belgeler kaç yıl saklanır?', 'Önümüzdeki 5 yıl içinde hedefiniz nedir?'].forEach((q) => assert.strictEqual(Y30(q), null, q));
});
test('R30-2: profilde olmayan kişisel bilgi uydurulmaz: uyarı + dürüst geçiş; bilgi eklenince uyarı kalkar; boş alan uydurulmaz', () => {
  const r = KIM30.yanit('Ehliyetiniz var mı?'); assert.ok(r.konu === 'eksik' && /ehliyet/.test(r.uyari) && !/var|yok/.test(r.cevap));
  assert.strictEqual(KIM30.yanit('Ehliyetiniz var mı?', { ek: 'Ehliyet: B sınıfı' }), null); assert.strictEqual(KIM30.yanit('Askerlik durumunuz nedir?', { askerlik: '' }).konu, 'eksik'); assert.strictEqual(KIM30.yanit('Nerede oturuyorsunuz?', { ilce: '' }).konu, 'eksik');
  assert.ok(/Kadıköy'de/.test(KIM30.yanit('Nerede oturuyorsunuz?', { ilce: 'Kadıköy' }).cevap) && KIM30.bulunma('Beşiktaş') === "Beşiktaş'ta" && KIM30.bulunma('Maslak') === "Maslak'ta");
});
test('R30-3: kayıttaki uydurma cümleler ekrana gelmeden düşer, doğrusu konur', () => {
  let r = T30('Ticaret meslek lisesi mezunuyum. Muhasebe temellerimi erken attım.', 'Meslek lisesi mezunu musunuz?'); assert.ok(!/Ticaret meslek/.test(r.metin) && /düz lise/.test(r.metin));
  r = T30('Benim staj dönemim aslında çoktan bitti ve şu an beş yılı aşkın bir mesleki tecrübeye sahibim. Çalışmaya hazırım.', 'Ne kadar kaldı stajınız?'); assert.deepStrictEqual(r.ihlaller.sort(), ['staj', 'sure']); assert.ok(!/bitti|beş yıl/.test(r.metin) && /henüz başlamadı/.test(r.metin));
  r = T30("Çengelköy'de ikamet ettiğim için sorun yaşamam.", 'Lokasyonumuza baktınız mı?'); assert.ok(!/Çengelköy/.test(r.metin) && /Şişli'de/.test(r.metin));
  r = T30('Hesaplamaları genellikle SAP ve Logo Tiger sistemleri üzerinden yaptım. Netsis ve SAP gibi sistemlerde kayıt attım.', 'Hangi platform?'); assert.ok(!/Netsis/.test(r.metin) && /SAP ve Logo Tiger/.test(r.metin), r.metin);
  r = T30("Dynamics 365'i iki yıl kullandım.", 'Dynamics 365 kullandınız mı?'); assert.ok(/doğrudan kullanmadım/.test(r.metin) && !/iki yıl/.test(r.metin));
  assert.strictEqual(KIM30.temizle("Çengelköy'de ikamet", null, { kismi: true }).metin, "Çengelköy'de ikamet"); assert.strictEqual(KIM30.temizle("Çengelköy'de ikamet ettiğim için", null, { kismi: true }).metin, '');
});
test('R30-4: doğru cümleye dokunulmaz (süre, ilan şartı, TMS/VUK numaraları, ondalık, işlem kodu)', () => {
  ['Toplam dört yıl tecrübem var; ilandaki beş yılın biraz altındayım.', "Crowe'da bir yıl çalıştım.", 'Defterler VUK md. 253 gereği 5 yıl saklanır.', 'Kur 41.250 TL, oran %27,83 olarak alınır.', 'Önümüzdeki 5 yıl içinde yönetici olmayı hedefliyorum.', 'Meslek lisesi mezunu değilim.', '333 sıra no.lu Tebliğde ömür 10 yıldır.', 'SMMM stajım henüz başlamadı.'].forEach((a) => assert.deepStrictEqual(T30(a), { metin: a, ihlaller: [] }));
  const sap = "SAP'de MIRO ile fatura girer, F110 ile ödeme listesini çalıştırırım."; assert.strictEqual(KIM30.temizle(sap, null, { soru: 'SAP de satın alma süreci nasıl?', teknik: true }).metin, sap);
  [...KALITE17.GOLD.map((g) => g.cevap).filter(Boolean), ...require('../renderer/hazir.js').LIST.map((x) => x.cevap), ...require('../renderer/hazir.js').FIBA.map((x) => x.cevap)].forEach((a) => assert.deepStrictEqual(T30(a).ihlaller, [], a.slice(0, 60)));
});
test('R30-5: robotik kalıplar yumuşatılır; istem 15 kelime sınırını ve yasak listesini taşır; TCMB döviz alış kuru', () => {
  const r = KIM30.dilDuzelt('Denetim süreçlerinin tam merkezinde yer aldım. 253 hesaba virmanlarını gerçekleştirdim. Belirlenen yetki matrisine göre onaylanır, çift kontrollü bir denetim mekanizmasıyla çalışırdık. Hata payını sıfıra indiriyordum. 590 hesapta neticelendiririm. Merkez bankası kurlarını baz aldım.');
  assert.ok(!KIM30.ROBOTIK.test(r) && /253 hesaba aktardım/.test(r) && /590 hesapta kapatırım/.test(r) && /TCMB döviz alış kurlarını/.test(r), r);
  const p = KIM30.istem(null); assert.ok(/en çok 15 kelime/.test(p) && /yetki matrisi/.test(p) && /4 yıl \(asla/.test(p) && /SAP, Logo Tiger, Orka, Luca, İleri Excel/.test(p) && !/Dynamics/.test(p) && p.length < 4100, String(p.length));
  assert.deepStrictEqual(KIM30.uzunCumle('Kısa cümle. ' + 'kelime '.repeat(16) + '.').length, 1);
});
test('R30-6: iltifat ve süreç bilgisine en çok 2 kısa cümle; gerçek sorular etkilenmez', () => {
  const S = KIM30.sohbet; assert.strictEqual(S('Hesaplara çok hakimsiniz de o yüzden merak ettim özellikle').konu, 'iltifat');
  ['Değerlendirme sürecimiz benim bir iki haftayı buluyor, onu söyleyebilirim.', "GMY'si ya da direktörü kim varsa. Onlar da hem sizi tanımaya yönelik hem de teknik anlamda", 'Bize alınmaya şekilde dönüş alacaksınız. Aklınıza takılan bir şey olursa bu süre zarfında'].forEach((q) => { const r = S(q); assert.strictEqual(r.konu, 'surec', q); assert.ok(KIM30.cumleler(r.cevap).length <= 2 && r.cevap.split(' ').length <= 12); });
  ['KDV mahsubunu nasıl yaparsınız?', 'Mevzuata ne kadar hakimsiniz?', 'İki haftada kapanışı nasıl bitirirsiniz?', 'Genel müdür için hangi raporu hazırladınız?'].forEach((q) => assert.strictEqual(S(q), null, q));
});
test('R30-7: kapanış sorusu tanınır ve görüşme hafızasına bağlanır; uydurma konu yok, tekrar yok', () => {
  ['Sizin sormak istediğiniz herhangi bir şey var mı Ahmet Bey?', 'Sizin aklınıza gelen, açmamı istediğiniz herhangi bir konu varsa açabilirim.', 'Bize sorunuz var mı?', 'Do you have any questions for us?'].forEach((q) => assert.ok(KIM30.kapanisSorusu(q), q));
  ['Size bir soru sormak istiyorum, KDV nedir?', 'Aklınıza takılan bir şey olursa bize yazın.', 'Ay sonu kapanışını nasıl yaparsınız?'].forEach((q) => assert.ok(!KIM30.kapanisSorusu(q), q));
  const s = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'sorularim.js'), 'utf8'); assert.ok(/SORULARIM_KAPANIS/.test(s) && /GORUSME\.denetle\(text/.test(s)); const G = require('../renderer/gorusme.js'); const y = s.slice(s.indexOf('const YEDEK'), s.indexOf('window.SORULARIM_KAPANIS')).match(/'[^']+\?'/g); assert.strictEqual(y.length, 6); y.forEach((q) => assert.ok(!G.yasakli(q) && !/bahsett|söyledi|aydınlat|mentioned/i.test(q), q));
});
test('R30-8: ses düzeltme: yeniden derleme, bir mal, çiftli; ticari mal ve çiftlik bozulmaz', () => {
  const d = (t) => KIM30.sttDuzelt(t); assert.strictEqual(d('hangi platform üzerinden yeniden derlemeleri yapıyordunuz?'), 'hangi platform üzerinden yeniden değerlemeleri yapıyordunuz?'); assert.strictEqual(d('yeniden derleme yaptınız mı'), 'yeniden değerleme yaptınız mı');
  assert.strictEqual(d('253 hesaplara bir mallarını gerçekleştiriyorum'), '253 hesaplara virmanlarını gerçekleştiriyorum'); ['Bir mal aldık 153 hesaba kaydettik', 'Çiftlikte çalıştım', 'Derleme toplama işi', 'Mizanı kontrol ettim'].forEach((t) => assert.strictEqual(d(t), t));
  ['Siz çiftlidesiniz', 'Siz sislidesiniz', 'Siz şişlidesiniz'].forEach((t) => assert.strictEqual(d(t), "Siz Şişli'desiniz")); assert.ok(!/Şişli/.test(KIM30.sttDuzelt('Siz çiftlidesiniz', { ilce: 'Kadıköy' })));
});
test('R30-9: ucu açık parça 1,4 sn bekletilir, tam soru bekletilmez; devamı gelince eski kart kalkar', () => {
  ['Neler yaptınız bugüne kadar? Nasıl bir kariyer', 'Kayıtları fişi üzerinden mi oluşturuyordunuz yoksa hani', 'Kayıtlar entegrasyon mu onu merak', 'Ön muhasebe mi yoksa'].forEach((t) => assert.ok(NLP.isOpenEnded(t) && NLP.isIncompleteUtterance(t), t));
  ['Nasıl bir ekip arıyorsunuz', 'Nasıl bir yol izlersiniz', 'KDV mahsubunu nasıl yaparsınız', 'Logo mu yoksa SAP mi', 'Nasıl bir kariyer hedefliyorsunuz?', 'Kaç yıl tecrübeniz var'].forEach((t) => assert.ok(!NLP.isOpenEnded(t), t));
  assert.ok(/const UCU_ACIK_MS = 1[0-5]00;/.test(appSrc) && /if \(ucuAcikBekle\(\)\) return;/.test(extractFn(appSrc, 'handleUtteranceEnd')) && /oncekininDevami\(candidateQ\)\) retirePreviousForCompound/.test(extractFn(appSrc, 'triggerNow')));
});
test('R30-10: öznesiz deneyim sorusu bağlamdan okunur; kayıtlı olmayan deneyimde uyarı çıkar', () => {
  const u = (q, b) => KIM30.deneyimUyari(q, null, '', b); ['Yatırım hesaplarını kullandınız mı?', '258 hesabını kullandınız mı?', 'Yeniden değerleme yaptınız mı?', 'Enflasyon düzeltmesi yaptınız mı?', 'Gelir ve gider tahakkuku hesaplarını kullanmış mıydınız?', 'Aktifleştirme yaptınız mı?'].forEach((q) => assert.strictEqual(u(q), '', q)); assert.strictEqual(u('Hiç yapmış mıydınız çalıştığınız kurumlarda?', 'Bizde yeniden değerleme işlemleri oluyor.'), ''); assert.strictEqual(u('Transfer fiyatlandırması çalışması yaptınız mı?'), ''); assert.ok(/kayıtlı değil/.test(u('Hisse senedi ihracı yaptınız mı?')) && /kayıtlı değil/.test(u('Hiç yapmış mıydınız çalıştığınız kurumlarda?', 'Konsolidasyon eliminasyon kayıtları oluyor.'))); assert.strictEqual(u('Banka mutabakatı yaptınız mı?'), ''); assert.strictEqual(u('KDV mahsubu nasıl yapılır?'), '');
  const b = extractFn(appSrc, 'buildAnswerBody'); assert.ok(b.includes('kimlik.istem(kayit, false, { kisa: kisaKilit })') && b.includes('kimlik.cvTemizle(') && b.includes('recentStatementContext')); const m = extractFn(appSrc, 'buildRecentContext'); assert.ok(!/String\(h\.a \|\| ''\)/.test(m) && /suz\(h\.a\)/.test(m), 'eski yanlış cevap hafızadan taşınmaz');
});
test('R30-11: uygulamanın kendi metinlerinde uydurma kaynak kalmadı: yedek CV, havuz ve biçim kuralları; profil yedeğe girer, STAR rakam dayatmaz', () => {
  const cv = appSrc.match(/const DEFAULT_CV = '([^\n]+)';/)[1]; assert.ok(!/Dynamics/.test(cv) && /KPMG bordrosunda Borusan/.test(cv) && /4 yıl/.test(cv) && /SAP/.test(cv) && /lisans/.test(cv)); const pool = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'pool.js'), 'utf8'); assert.ok(!/Dynamics/.test(pool) && /KPMG üzerinden Borusan/.test(pool)); assert.ok(!/SAP/.test(extractFn(appSrc, 'getModeConfig')) && /uydurma/.test(extractFn(appSrc, 'getModeConfig')));
  assert.strictEqual(KIM30.cvTemizle('KPMG/Crowe; SAP FI/MM, Logo, Netsis, Luca, Excel.'), 'KPMG/Crowe; SAP FI/MM, Logo, Luca, Excel.'); assert.ok(/kimlikProfil/.test(fs.readFileSync(path.join(__dirname, '..', 'renderer', 'yedek.js'), 'utf8')));
  const h = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8'); KIM30.ALANLAR.forEach((k) => assert.ok(h.includes('id="kimlik_' + k + '"'), k)); assert.ok(h.indexOf('renderer/kimlik.js') < h.indexOf('renderer/app.js')); assert.ok(!/innerHTML|eval\(|localStorage|fetch\(/.test(fs.readFileSync(path.join(__dirname, '..', 'renderer', 'kimlik.js'), 'utf8')));
});
test('R30-12: mevzuat: mahsup ayın son günü, 298/Ç oranla TMS 16 raporla, 698 → 570/580 ve 648/658, TCMB döviz alış, 180/280 ile 181/381 ayrımı', () => {
  const ref = (q) => MUH.formatReference(MUH.selectAccountingContext(q)); const has = (t, l) => l.forEach((x) => assert.ok(t.includes(x), x));
  has(ref('KDV mahsubunu ne zaman yaparsın?'), ['SON GÜNÜ', "28'i"]); has(ref('Yeniden değerleme nasıl yapılır?'), ['Yİ-ÜFE', 'uzman raporu aranmaz', 'TMS 16', 'VUK matrahını']); has(ref('Enflasyon düzeltmesi yaptınız mı?'), ['698', '570', '580', '648', '658', '2025, 2026 ve 2027']);
  has(ref('Gelir ve gider tahakkuku hesaplarını kullanmış mıydınız?'), ['PEŞİN ÖDENEN', 'TAHAKKUK', '381', '280']); ['Yeniden değerleme nasıl yapılır?', 'Enflasyon düzeltmesi yaptınız mı?', 'KDV mahsubunu ne zaman yaparsın?', 'Gider tahakkuku nasıl yapılır?'].forEach((q) => MUH.selectAccountingContext(q).forEach((b) => assert.ok(MUH.formatReference([b]).length <= 1000, q)));
  assert.ok(MUH.findForbidden("KDV mahsubunu her ayın 28'ine kadar tamamlarım.", ['kdv1']).length);
});

console.log('\nR31: kesinleşen kişisel bilgiler (24.12.2026 15:37)');
test('R31-1: askerlik, İngilizce, işe başlama ve lisans tek cümlelik kesin cevap verir (TR + EN); teknik sorular karışmaz', () => {
  const c = (q, o) => KIM30.yanit(q, null, o).cevap;
  ['Askerlik durumunuz nedir?', 'Askerliğinizi yaptınız mı?', 'Askerlikten neden muafsınız?'].forEach((q) => assert.strictEqual(c(q), 'Askerlikten muafım.', q)); assert.strictEqual(c('İngilizceniz ne düzeyde, İngilizce seviyeniz nedir?'), 'İngilizcem B1 düzeyinde.'); ['Ne zaman işe başlayabilirsiniz?', 'Hemen başlayabilir misiniz?'].forEach((q) => assert.strictEqual(c(q), 'Hemen başlayabilirim.', q));
  ['Hangi üniversiteden mezunsunuz?', 'Lisans mı ön lisans mezunu musunuz?', 'Açıköğretim mezunu musunuz?'].forEach((q) => assert.ok(/^Anadolu Üniversitesi İşletme Yönetimi lisans mezunuyum/.test(c(q)), q)); assert.ok(/İşletme Yönetimi lisansını/.test(c('Meslek lisesi mezunu musunuz?')));
  assert.strictEqual(c('When can you start?', { isEn: true }), 'I can start immediately.'); assert.ok(/bachelor's/.test(c('Which university did you attend?', { isEn: true })) && /exempt/.test(c('Did you complete your military service?', { isEn: true })) && /B1/.test(c('How is your English?', { isEn: true })));
  ['Kapanışa ne zaman başlarsınız?', 'Elektrik üretim lisans harcı ne zaman ödenir?', 'Yazılım lisansı nasıl aktifleştirilir?', 'Yüksek lisans düşünüyor musunuz?', 'KDV muafiyeti nedir?', 'Askerlik nedeniyle ayrılan personelin tazminatı nasıl hesaplanır?', 'Amortismana ne zaman başlanır?'].forEach((q) => assert.strictEqual(Y30(q), null, q));
});
test('R31-2: çelişen cümle düşer: askerlik ayrıntısı, yüksek İngilizce iddiası, ihbar süresi, ön lisans', () => {
  [['Askerliğimi 2022 yılında tamamladım.', 'Askerlik durumunuz nedir?', 'Askerlikten muafım.'], ['İngilizcem ileri düzeyde, akıcı konuşurum.', 'İngilizce seviyeniz nedir?', 'İngilizcem B1 düzeyinde.'], ['İki hafta sonra başlayabilirim, ihbar sürem var.', 'Ne zaman başlayabilirsiniz?', 'Hemen başlayabilirim.']].forEach(([a, q, d]) => assert.strictEqual(T30(a, q).metin, d));
  assert.deepStrictEqual(T30('Ön lisans mezunuyum.', 'Hangi üniversiteden mezunsunuz?').ihlaller, ['egitim']); ['İngilizcem B1 düzeyinde.', 'Excel ve İngilizce raporlarda ileri düzey Excel kullanırım.', 'Hemen başlayabilirim.', 'Askerlikten muafım.'].forEach((a) => assert.deepStrictEqual(T30(a), { metin: a, ihlaller: [] }));
});
test('R31-3: 258, yeniden değerleme ve 698 için "yaptım" denebilir; VUK uzman raporuna bağlanamaz, TMS 16 cümlesi korunur', () => {
  ['Yapılmakta olan yatırımları 258 hesapta bizzat izledim.', 'Yeniden değerlemeyi bizzat yaptım, artışı 522 hesaba aldım.', '698 hesabı enflasyon düzeltmesinde kullandım.', "VUK'ta Yİ-ÜFE oranını kullandım; uzman raporu TMS 16 içindir.", 'VUK tarafında uzman raporu aranmaz.', "SAP'de duran varlık kayıtlarını yaptım."].forEach((a) => assert.deepStrictEqual(T30(a), { metin: a, ihlaller: [] }, a));
  const r = T30('Uzman raporlarını baz alarak 252 hesabı borçlandırıp değer artışını 522 numaralı hesapta takip ettim.', 'Yeniden değerleme yaptınız mı?'); assert.deepStrictEqual(r.ihlaller, ['degerleme']); assert.ok(/Yİ-ÜFE/.test(r.metin) && /TMS 16/.test(r.metin) && !/baz alarak/.test(r.metin)); const m = T30('Evet, bizzat yaptım. Uzman raporlarını baz alarak artışı 522 hesapta takip ettim. Yeni değerden amortisman ayırdım.', 'Yeniden değerleme yaptınız mı?').metin; assert.ok(/^Evet, bizzat yaptım\. VUK'ta.*amortisman ayırdım\.$/.test(m), m); assert.deepStrictEqual(MUH.findForbidden(m, ['vergi_uygulama:parts:yeniden_degerleme']), []); assert.deepStrictEqual(T30(m).ihlaller, []); assert.ok(!KIM30.uzunCumle(m).length, m);
  const p = KIM30.istem(null); ['258', '698', 'yeniden değerleme', 'KKEG', 'Muaf', 'B1', 'Hemen', 'YENİDEN DEĞERLEME AYRIMI', '(Lisans)', 'henüz başlamadı', 'Şişli'].forEach((x) => assert.ok(p.includes(x), x));
});
test('R31-4: önceki sürümde kaydedilmiş eski varsayılanlar yenilenir; kullanıcının kendi yazdığı ve yeni sürüm kaydı korunur', () => {
  const eski = { programlar: 'Logo Tiger, Orka, Excel', universite: 'Anadolu Üniversitesi Açıköğretim Fakültesi (AÖF) İşletme Yönetimi', ilce: 'Şişli' }; const p = KIM30.profil(eski); assert.ok(/^SAP/.test(p.programlar) && /Lisans/.test(p.universite) && p.askerlik === 'Muaf'); assert.ok(/Flovo/.test(KIM30.profil({ surum: '2', programlar: 'SAP, Logo Tiger, Orka, İleri Excel' }).programlar)); assert.strictEqual(KIM30.profil({ surum: '2', programlar: 'Logo Tiger, Orka, Excel' }).programlar, 'Logo Tiger, Orka, Excel');
  assert.strictEqual(KIM30.profil({ programlar: 'Orka' }).programlar, 'Orka'); assert.strictEqual(KIM30.profil({ ...eski, surum: KIM30.SURUM }).programlar, 'Logo Tiger, Orka, Excel'); assert.strictEqual(KIM30.profil({ askerlik: '' }).askerlik, ''); assert.ok(/surum: window\.KIMLIK\.SURUM/.test(appSrc));
});

test('R32: Borusan/SAP işleri, "destek" ayrımı ve 258 + yeniden değerleme referansı; örnek uydurma yasağı', () => {
  const sp = (q) => MUH.selectAccountingContext(q).map((b) => b.spec); const ref = (q) => MUH.formatReference(MUH.selectAccountingContext(q));
  ['Yatırım hesaplarını kullandınız mı?', '258 hesabı nasıl çalışır?', 'Yapılmakta olan yatırımlar hesabını anlatır mısınız?', 'Aktifleştirme nasıl yapılır?', '259 hesabı ne için kullanılır?'].forEach((q) => assert.deepStrictEqual(sp(q), ['kayit_detay:parts:yatirim_258'], q)); assert.deepStrictEqual(sp('Santral yatırımında 258 nasıl kullanılır?'), ['enerji_uretim:parts:santral']); assert.deepStrictEqual(sp('Yatırım teşvik belgesi nedir?'), ['vergi_uygulama:parts:yatirim_tesvik']);
  ['258 (B), 191', '320 Satıcılar', '259', '252, 253', 'aktifleştirildiği hesap döneminin sonuna kadar', 'amortisman ayrılmaz'].forEach((x) => assert.ok(ref('258 hesabı nasıl çalışır?').includes(x), x)); ['o yıl aktife giren', '%27,83', 'uzman raporu aranmaz', '522'].forEach((x) => assert.ok(ref('Yeniden değerleme nasıl yapılır?').includes(x), x)); ['258 hesabı nasıl çalışır?', 'Yeniden değerleme nasıl yapılır?'].forEach((q) => assert.ok(ref(q).length <= 1000, q + ref(q).length));
  assert.ok(ref('Yeniden değerleme nasıl yapılır?').includes('ORANINDA artırılır') && ref('Yeniden değerleme nasıl yapılır?').includes('298/A') && ref('Yeniden değerleme nasıl yapılır?').includes('599'));
  assert.strictEqual(KIM30.dilDuzelt('Varlığı yeniden değerleme oranıyla çarparım.'), 'Varlığı yeniden değerleme oranında artırırım.'); assert.strictEqual(KIM30.dilDuzelt('Değer yeniden değerleme oranı ile çarpılır.'), 'Değer yeniden değerleme oranında artırılır.');
  const dg = require('../renderer/hazir.js').FIBA.find((x) => x.id === 'hazir:fiba_degerleme').cevap; assert.ok(!/çarp/.test(dg) && /oranında artırdım/.test(dg) && /enflasyon düzeltmesi uygulanmayan dönemde/.test(dg) && !/27,83/.test(dg) && /KPMG üzerinden Borusan/.test(dg));
  const p = KIM30.istem(null); ['MIRO', 'Flovo', 'DESTEK', 'destek verdim', 'örneği uydurma'].forEach((x) => assert.ok(p.includes(x), x));
  const H = require('../renderer/hazir.js'); const id = (q, c = 'Fiba Yenilenebilir Enerji') => { const x = H.forQuestion(q, c); return x && x.id; }; assert.strictEqual(id('SAP kullandınız mı?'), 'hazir:fiba_sap'); assert.strictEqual(id('Yeniden değerleme yaptınız mı?'), 'hazir:fiba_degerleme'); assert.strictEqual(id('Yatırım hesaplarını kullandınız mı?'), 'hazir:fiba_258'); assert.strictEqual(id('SAP kullandınız mı?', 'Genel'), null); assert.strictEqual(id('SAP yi kaç yıl kullandınız?'), null);
  H.FIBA.forEach((g) => { assert.deepStrictEqual(KIM30.temizle(g.cevap, null, { soru: g.q }).ihlaller, [], g.id); assert.deepStrictEqual(MUH.findCodeNameMismatches(g.cevap), [], g.id); assert.deepStrictEqual(MUH.findForbidden(g.cevap, ['vergi_uygulama:parts:yeniden_degerleme', 'kdv1']), [], g.id); });
});

console.log('\nR34: iş geçmişi (24.12.2026 16:27): KPMG–Borusan tek iş, Luca, SAP 1,5 yıl, Asset GLİ kuralı');
const G34 = (q, o) => { const r = KIM30.yanit(q, null, o); return r && r.konu === 'gecmis' ? KIM30.GECMIS.find((x) => x.cevap === r.cevap).id.slice(7) : null; };
test('R34-1: şirket bazlı ve genel sorular doğru hazır cevaba gider; teknik ve başka sorular karışmaz', () => {
  [['Daha önce çalıştığınız yerlerde neler yaptınız?', 'genel'], ["KPMG'de ne iş yaptınız?", 'kpmg'], ["Borusan'da neler yaptınız?", 'kpmg'], ['KPMG ve Borusan ayrı işyerleri mi?', 'kpmg_borusan'], ["Bordronuz KPMG'de miydi?", 'kpmg_borusan'], ["KPMG'de denetçi miydiniz?", 'kpmg_borusan'], ['Son işinizden neden ayrıldınız?', 'kpmg_ayrilma'], ["Crowe'da ne iş yaptınız?", 'crowe'], ["Crowe'dan neden ayrıldınız?", 'crowe_ayrilma'], ["Satguru'da kaç yıl çalıştınız?", 'satguru'], ["Satguru'dan neden ayrıldınız?", 'satguru_ayrilma'], ['Asset GLİ nedir?', 'asset'], ["CV'nizde bir boşluk görüyorum", 'asset'], ['Şu an çalışıyor musunuz?', 'simdi'], ["Haziran'dan beri ne yapıyorsunuz?", 'simdi']].forEach(([q, id]) => assert.strictEqual(G34(q), id, q));
  ['İşten ayrılan personelin bordrosu nasıl yapılır?', "KPMG'de KDV'yi nasıl yapıyordunuz?", 'Hiç yapmış mıydınız çalıştığınız kurumlarda?', 'Kapanıştaki boşluğu nasıl kapatırsınız?', "KPMG'de mutabakatta hata yakaladığın bir durumu örnek verir misin?", 'Geleceğe yönelik hedefleriniz neler?', 'Neden bizimle çalışmak istiyorsunuz?'].forEach((q) => assert.strictEqual(G34(q), null, q)); assert.strictEqual(KIM30.gecmis("KPMG'de ne iş yaptınız?", { detay: 'kendi metnim' }), null, 'aday metni değiştirdiyse eski hazır cevap kullanılmaz');
});
test('R34-2: hazır cevaplar kısa cümleli, ölçütünden tam puan, kendi süzgecinden temiz; Asset GLİ yalnız kendi sorusunda', () => enerjide(() => {
  KIM30.GECMIS.forEach((g) => { const r = KALITE17.score(g, g.cevap, { specs: [] }); assert.ok(r.score === 100, `${g.id} ${r.score} ${r.missing}`); assert.deepStrictEqual(KIM30.uzunCumle(g.cevap), [], g.id); assert.deepStrictEqual(KIM30.temizle(g.cevap, null, { soru: g.q }), { metin: g.cevap, ihlaller: [] }, g.id); assert.ok(!KIM30.ROBOTIK.test(g.cevap)); if (!['gecmis:asset', 'gecmis:sira'].includes(g.id)) assert.ok(!/Asset/.test(g.cevap), g.id); });
  const pool = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'pool.js'), 'utf8'); assert.ok(!/Asset/.test(pool)); assert.ok(/KIMLIK\.GECMIS/.test(fs.readFileSync(path.join(__dirname, '..', 'renderer', 'ozellikler.js'), 'utf8')), 'Prova');
}));
test('R34-3: model KPMG ile Borusan\'ı ayırırsa, KPMG\'yi denetim gösterirse, programı yanlış yere yazarsa ya da sorulmadan Asset GLİ derse düzelir', () => {
  const q = 'Kariyerinizden bahseder misiniz?'; assert.strictEqual(T30('KPMG ve Borusan gibi kurumsal yapılarda çalıştım.', q).metin, "KPMG üzerinden Borusan'da çalıştım."); assert.strictEqual(T30('Borusan, KPMG ve Crowe’da çalıştım.', q).metin, 'KPMG ve Crowe’da çalıştım.');
  assert.strictEqual(T30("KPMG'de denetim disiplini kazandım.", q).metin, 'KPMG üzerinden Borusan Holding ve grup şirketlerine genel muhasebe hizmeti verdim.'); assert.deepStrictEqual(T30("KPMG'den sonra Borusan'a geçtim. Kapanış yaptım.", q), { metin: 'Kapanış yaptım.', ihlaller: ['kpmg'] });
  assert.deepStrictEqual(T30("Crowe'da Logo Tiger kullandım.", q).ihlaller, ['isyeri']); assert.deepStrictEqual(T30("Satguru'da SAP kullandım. Fatura kaydettim.", q).metin, 'Fatura kaydettim.'); assert.strictEqual(T30("Asset GLİ'de iki ay çalıştım. Asıl alanım muhasebe.", q).metin, 'Asıl alanım muhasebe.');
  ["Crowe'da Orka ve Luca kullandım.", "Crowe'da denetçiyle iç denetim çalışmalarına katıldım.", "Satguru'da Logo Tiger, Crowe'da Orka kullandım.", 'KPMG üzerinden Borusan Holding ve grup şirketlerine genel muhasebe hizmeti verdim.', "KPMG'de denetim değil, genel muhasebe yaptım.", "KPMG'de Excel kullandım."].forEach((a) => assert.deepStrictEqual(T30(a, q), { metin: a, ihlaller: [] }, a));
});
test('R34-4: süreler tutarlı (1,5 + 1 + 1,5 = 4), Luca izinli, istem KPMG–Borusan kuralını taşır; teknik istemde iş geçmişi yok; eski varsayılanlar yenilenir', () => {
  const s = KIM30.yanit('Toplam kaç yıl tecrübeniz var?').cevap; assert.ok(/dört yıl/.test(s) && /Satguru'da bir buçuk, Crowe'da bir, KPMG'de bir buçuk/.test(s)); assert.strictEqual(KIM30.yanit('Luca kullandınız mı?').cevap, "Evet, Luca'yı Crowe'da bir yıl kullandım."); assert.deepStrictEqual(KIM30.kayitsiz('Luca, SAP, Orka, Dynamics 365'), ['Dynamics 365']);
  const p = KIM30.istem(null); assert.ok(/TEK İŞTİR/.test(p) && /yalnız sorulursa/.test(p) && /Haziran 2026/.test(p)); const k = KIM30.istem(null, false, { kisa: true }); assert.ok(!/Satguru \(1,5/.test(k) && /TEK İŞTİR/.test(k) && k.length < p.length - 900);
  const v3 = KIM30.profil({ surum: '3', sirketler: 'Borusan, KPMG, Crowe, Satguru', programlar: 'SAP, Logo Tiger, Orka, İleri Excel, Flovo' }); assert.ok(/^KPMG/.test(v3.sirketler) && /Luca/.test(v3.programlar)); assert.ok(/^KPMG/.test(KIM30.profil({ surum: '2', sirketler: 'Borusan, KPMG, Crowe, Satguru' }).sirketler)); assert.ok(KIM30.VARSAYILAN.detay.length <= 1800);
  ['askerlik', 'ingilizce', 'baslama', 'ilce', 'yil'].forEach((x) => assert.strictEqual(KIM30.VARSAYILAN[x], { askerlik: 'Muaf', ingilizce: 'B1', baslama: 'Hemen', ilce: 'Şişli', yil: '4' }[x])); assert.ok(/Lisans/.test(KIM30.VARSAYILAN.universite) && /Uğur/.test(KIM30.VARSAYILAN.lise) && /henüz başlamadı/.test(KIM30.VARSAYILAN.smmm));
});

console.log('\nR35: anahtar kasası (Electron 45/46), İngilizce iş geçmişi, zor kişisel sorular ve 24.12.2026 mevzuatı');
const KASA35 = require('../main/anahtar_kasasi.js');
const hex35 = (s) => Buffer.from('ENC:' + Buffer.from(s).toString('hex')); const coz35 = (b) => Buffer.from(b.toString().slice(4), 'hex').toString();
const eski35 = { isEncryptionAvailable: () => true, encryptString: hex35, decryptString: coz35 };
const yeni35 = (o = {}) => ({ isAsyncEncryptionAvailable: async () => true, encryptStringAsync: async (s) => hex35(s), decryptStringAsync: async (b) => ({ result: coz35(b), shouldReEncrypt: false }), ...o });
const kur35 = (safeStorage, db, o = {}) => { const g = { yazim: 0, uyari: [] }; return Object.assign(g, { db, kasa: KASA35.kasaKur({ safeStorage, readDB: () => db, degisti: () => { g.yazim++; }, uyar: (m) => g.uyari.push(m), sureMs: 40, ...o }) }); };
const bekle35 = () => new Promise((r) => setTimeout(r, 15));
test('R35-1: Electron 45 yolu aynen çalışır; 45\'te şifrelenen anahtar 46 API\'siyle okunur', async () => {
  const db = { gmKey: 'GM-1', dgKey: 'DG-1', cvText: 'x' }; const e = kur35(eski35, db);
  assert.strictEqual(await e.kasa.hazirla(), false); assert.strictEqual(e.kasa.encryptSecrets(db), true); assert.ok(!('gmKey' in db) && db.gmKeyEnc && !/GM-1/.test(JSON.stringify(db)));
  assert.deepStrictEqual(e.kasa.decryptedView(db), { cvText: 'x', gmKey: 'GM-1', dgKey: 'DG-1' });
  const y = kur35(yeni35(), db); assert.strictEqual(await y.kasa.hazirla(), true); assert.deepStrictEqual(y.kasa.decryptedView(db), { cvText: 'x', gmKey: 'GM-1', dgKey: 'DG-1' });
});
test('R35-2: Electron 46: yeni anahtar diske düz metin inmez; son girilen kazanır; silinen anahtar geri gelmez', async () => {
  const db = {}; const y = kur35(yeni35(), db); await y.kasa.hazirla();
  db.gmKey = 'A'; y.kasa.encryptSecrets(db); db.gmKey = 'B'; y.kasa.encryptSecrets(db); assert.ok(!('gmKey' in db)); assert.strictEqual(y.kasa.decryptedView(db).gmKey, 'B');
  await bekle35(); assert.strictEqual(coz35(Buffer.from(db.gmKeyEnc, 'base64')), 'B'); assert.strictEqual(y.yazim, 1);
  db.dgKey = 'C'; y.kasa.encryptSecrets(db); y.kasa.sil(db, 'dgKey'); await bekle35(); assert.ok(!('dgKeyEnc' in db)); assert.ok(!y.kasa.decryptedView(db).dgKey);
  db.gmKey = ''; y.kasa.encryptSecrets(db); await bekle35(); assert.ok(!('gmKeyEnc' in db) && y.kasa.decryptedView(db).gmKey === '');
});
test('R35-3: Electron 46: çözülemeyen veri ve yanıt vermeyen kasa açılışı kilitlemez, şifreli kayıt silinmez', async () => {
  const enc = hex35('K').toString('base64'); const d1 = { gmKeyEnc: enc }; const b = kur35(yeni35({ decryptStringAsync: async () => { throw new Error('bad'); } }), d1); assert.strictEqual(await b.kasa.hazirla(), true); assert.strictEqual(b.kasa.decryptedView(d1).gmKey, ''); assert.strictEqual(d1.gmKeyEnc, enc); assert.strictEqual(b.uyari.length, 1);
  const d2 = { gmKeyEnc: enc }; const s = kur35(yeni35({ isAsyncEncryptionAvailable: () => new Promise(() => {}) }), d2); assert.strictEqual(await s.kasa.hazirla(), false); assert.strictEqual(d2.gmKeyEnc, enc); assert.strictEqual(s.kasa.decryptedView(d2).gmKey, '');
  const d3 = { gmKey: 'DUZ' }; const h = kur35(yeni35({ encryptStringAsync: async () => { throw new Error('x'); } }), d3); await h.kasa.hazirla(); assert.strictEqual(await h.kasa.gecir(d3), true);
  assert.ok(!('gmKey' in d3) && !JSON.stringify(d3).includes('DUZ'), 'şifreleme hatasında düz anahtar diske inmez');
  assert.strictEqual(h.kasa.decryptedView(d3).gmKey, 'DUZ', 'anahtar yalnız RAM’de kalır');
  const kok = fs.readFileSync(path.join(__dirname, '..', 'index.js'), 'utf8'); assert.ok(/await migrateSecrets\(\);[\s\S]*createWindow\(\)/.test(kok) && !/safeStorage\.(en|de)cryptString/.test(kok)); assert.ok(require('../package.json').build.files.includes('main/**/*.js'));
});
test('R35-4: İngilizce iş geçmişi aynı gerçekleri kısa cümleyle söyler; Türkçe metin karışmaz', () => enerjide(() => {
  KIM30.GECMIS.forEach((g) => { assert.ok(g.cevapEn && !/[ığşçöüİ]/.test(g.cevapEn), g.id); g.cevapEn.split(/(?<=\.)\s+/).forEach((c) => assert.ok(c.split(' ').length <= 17, c)); assert.deepStrictEqual(KIM30.temizle(g.cevapEn, null, { soru: g.q, isEn: true }), { metin: g.cevapEn, ihlaller: [] }, g.id); });
  const E = (q) => { const r = KIM30.yanit(q, null, { isEn: true }); return r && (KIM30.provaGecmis().find((x) => x.cevapEn === r.cevap) || { id: `konu:${r.konu}` }).id; };
  [['Why did you leave KPMG?', 'gecmis:kpmg_ayrilma'], ['What did you do at KPMG?', 'gecmis:kpmg'], ['Can you tell me about your work at Crowe?', 'gecmis:crowe'], ['What was your role at Satguru?', 'gecmis:satguru'], ['Why did you leave Crowe?', 'gecmis:crowe_ayrilma'], ['Are you currently working?', 'gecmis:simdi'], ['Why did you change jobs so often?', 'gecmis:sik_degisim'], ['Do you have experience in the energy sector?', 'gecmis:enerji'], ['How many years of experience do you have?', 'konu:sure']].forEach(([q, id]) => assert.strictEqual(E(q), id, q));
  assert.ok(/SAP, Logo Tiger, Orka and Luca,/.test(KIM30.yanit('Which ERP systems have you used?', null, { isEn: true }).cevap));
  ['What is deferred tax?', 'How do you book energy sales?'].forEach((q) => assert.strictEqual(E(q), null, q)); assert.strictEqual(E('Tell me about yourself'), 'gecmis:tanitim');
}));
test('R35-5: zor kişisel sorular modelsiz ve doğru cevaplanır; teknik ve motivasyon soruları karışmaz', () => enerjide(() => {
  [["Satguru'dan sonra ne yaptınız?", 'sira'], ["Crowe'dan önce nerede çalıştınız?", 'sira'], ["Satguru'dan sonra neden ayrıldınız?", 'satguru_ayrilma'], ["KPMG'den sonra ne yaptınız?", 'simdi'], ['Neden bu kadar sık iş değiştirdiniz?', 'sik_degisim'], ['Enerji sektöründe deneyiminiz var mı?', 'enerji'], ['Enerji sektöründe daha önce çalıştınız mı?', 'enerji']].forEach(([q, id]) => assert.strictEqual(G34(q), id, q));
  assert.strictEqual(KIM30.yanit('İngilizceniz ne seviyede?').cevap, 'İngilizcem B1 düzeyinde.'); assert.ok(/biraz altındayım/.test(KIM30.yanit('İlanda beş yıl istiyoruz, siz dört yıl diyorsunuz, ne dersiniz?').cevap)); assert.strictEqual(KIM30.yanit('En uzun hangi şirkette çalıştınız?').konu, 'sure');
  ['Enerji sektöründe neden çalışmak istiyorsunuz?', 'Enerji şirketinde beyannameler nasıl hazırlanır?', 'Defterleri kaç yıl saklıyoruz, 5 yıl mı?', 'Amortismanı 5 yıl olarak mı istiyoruz?', 'Hesap planını neden değiştirdiniz?'].forEach((q) => assert.strictEqual(KIM30.yanit(q), null, q));
}));
test('R35-7: teknik "asset" sorusu Asset GLİ sanılmaz; işyerine göre program doğru; iş değiştirme ve önceki iş soruları', () => enerjide(() => {
  ['How do you handle fixed asset depreciation?', 'What is a right-of-use asset?', 'How do you calculate deferred tax asset?', 'Asset tag nedir?'].forEach((q) => [true, false].forEach((isEn) => assert.strictEqual(KIM30.yanit(q, null, { isEn }), null, q)));
  assert.strictEqual(G34("Asset'te ne iş yaptınız?"), 'asset'); assert.strictEqual(G34('Asset GLİ dönemini anlatır mısınız?'), 'asset');
  const P = (q, isEn) => KIM30.yanit(q, null, { isEn }).cevap; assert.strictEqual(P("Crowe'da hangi programı kullandınız?"), "Crowe'da Orka ve Luca kullandım."); assert.ok(!/SAP|Orka/.test(P("Satguru'da hangi programı kullandınız?"))); assert.ok(/SAP FI ve MM/.test(P("Borusan'da hangi programı kullanıyordunuz?")) && !/Tiger|Orka/.test(P("Borusan'da hangi programı kullanıyordunuz?")));
  assert.ok(/SAP, Logo Tiger, Orka ve Luca/.test(P('Hangi muhasebe programlarını kullandınız?'))); assert.ok(/masraf/.test(P('Flovo nedir?')));
  [["KPMG'den önce ne yapıyordunuz?", 'crowe'], ['Niçin iş değiştirmek istiyorsunuz?', 'kpmg_ayrilma'], ['Neden kısa sürelerle çalışmışsınız?', 'sik_degisim'], ['Enerji firmasında çalıştınız mı daha önce?', 'enerji'], ['Yenilenebilir enerji tecrübeniz var mı?', 'enerji']].forEach(([q, id]) => assert.strictEqual(G34(q), id, q));
  [['Did you work for Borusan or KPMG?', 'kpmg_borusan'], ['What are you doing now?', 'simdi']].forEach(([q, id]) => assert.strictEqual(KIM30.yanit(q, null, { isEn: true }).cevap, KIM30.GECMIS.find((x) => x.id === `gecmis:${id}`).cevapEn, q));
}));
test('R35-8: Borusan EnBW Enerji, EPİAŞ ve YEKDEM kayıtları bizzat yapılan işler; sürüm 4-6 kaydı yenilenir, kullanıcının metnine dokunulmaz', () => enerjide(() => {
  const { detay: YENI, isler: I } = KIM30.ENERJI; const V = 'KPMG (son işyeri, 1,5 yıl, Haziran 2026\'da ayrıldı; SAP FI, SAP MM, Flovo): bordrosu KPMG\'de, hizmeti Borusan Holding ve grup şirketlerine verdi; İKİSİ TEK İŞTİR. Bu şirketlerden biri Borusan EnBW Enerji (elektrik üretimi ve satışı): orada fatura, banka, cari mutabakat, beyanname, 258, yeniden değerleme, EPİAŞ ve YEKDEM kayıtlarını bizzat yaptı. MIRO ile alış faturası, FI\'da satış faturası ve banka ekstresi, Flovo ile personel masrafı, cari mutabakat, rutin beyannameler, geçici ve kurumlar vergisi beyannameleri, 258 yatırımlar, yeniden değerleme. DESTEK: transfer fiyatlandırması, e-Defter, ay sonu banka kur ve TFRS (IFRS) değerlemeleri. Ayrılma: ücret ve zam politikası sorumluluğuyla örtüşmedi. Crowe (1 yıl; Orka, Luca; mali müşavirlik ve denetim ofisi; 7 müşteri firmaya baktı): genel muhasebe, bordro, şirket kuruluşu, kapanış ve tasfiye, denetçiyle iç denetim çalışması, yıl sonu stok sayımı. Ayrılma: daha geniş sorumluluk. Satguru (1,5 yıl; Logo Tiger; turizm): ilk 6 ay ön muhasebe (fatura, banka kontrolü, cari mutabakat, arşiv), sonra genel muhasebe sorumlusu (rutin beyannameler, gelir gider tabloları, ek raporlar, acente komisyonu, dövizli fatura, konaklama vergisi). Ayrılma: sorumluluğunu büyütmek. Asset GLİ (2 ay; muhasebe dışı denizyolu lojistik operasyonu; YALNIZ SORULURSA söyle): gemi teslim tarihi, mal cinsi, adet ve tonaj girişi, günlük rapor. Ayrılma: şirket küçüldü'; assert.strictEqual(KIM30.profil({ surum: '8', detay: V }).detay, YENI); const E7 = (s) => s.replace('(1 yıl; Orka, Luca; mali müşavirlik ve denetim ofisi; 7 müşteri firmaya baktı)', '(1 yıl; Orka, Luca; müşteri firmalara hizmet veren mali müşavirlik ve denetim ofisi)'); assert.ok(V.includes('7 müşteri firmaya baktı')); assert.strictEqual(KIM30.profil({ surum: '7', detay: E7(V) }).detay, YENI); const EK = ', EPİAŞ satış faturaları ve uzlaştırma tahakkukları, YEKDEM gelir/tahakkuk kayıtları'; assert.ok(I.endsWith(EK) && I.length <= 700 && YENI.length <= 1800);
  const bas = V.indexOf(' Bu şirketlerden biri Borusan EnBW'); const son = V.indexOf(' MIRO ile'); assert.ok(bas > 0 && son > bas); const eski = I.slice(0, -EK.length);
  const orta = { 4: '', 5: ' Hizmet verdiği grup şirketlerinden biri enerji şirketiydi (orada genel muhasebe hizmeti verdi; santral, EPİAŞ ya da YEKDEM işi yaptığını söyleme).', 6: ' Bu şirketlerden biri Borusan EnBW Enerji Yatırımları ve Üretim A.Ş. (elektrik üretimi ve satışı): orada fatura, banka, cari mutabakat, beyanname, 258 yatırımlar ve yeniden değerleme işlerini yaptı; EPİAŞ ve YEKDEM kaydına yalnız hazırlandı, yaptığını söyleme.' };
  Object.entries(orta).forEach(([surum, o]) => { const p = KIM30.profil({ surum, isler: eski, detay: E7(V.slice(0, bas) + o + V.slice(son)) }); assert.strictEqual(p.detay, YENI, surum); assert.strictEqual(p.isler, I, surum); });
  assert.strictEqual(KIM30.profil({ surum: '6', detay: 'Kendi metnim' }).detay, 'Kendi metnim'); assert.strictEqual(KIM30.profil({ surum: '6', isler: 'Yalnız bordro' }).isler, 'Yalnız bordro');
  ['Enerji sektöründe deneyiminiz var mı?', "Borusan EnBW'de ne iş yaptınız?", 'Hangi enerji şirketine hizmet verdiniz?'].forEach((q) => assert.strictEqual(G34(q), 'enerji', q)); assert.strictEqual(G34("Borusan EnBW'den neden ayrıldınız?"), 'kpmg_ayrilma');
  ['EPİAŞ kaydı yaptınız mı?', 'EPİAŞ ve YEKDEM kayıtlarını bizzat yaptınız mı?', 'YEKDEM deneyiminiz var mı?', 'EPİAŞ faturası kestiniz mi?'].forEach((q) => { assert.strictEqual(G34(q), 'epias', q); assert.strictEqual(KIM30.deneyimUyari(q, null), '', q); });
  ['EPİAŞ satışı nasıl kaydedilir?', 'YEKDEM nedir?', 'EPİAŞ satışını nasıl kaydediyordunuz?'].forEach((q) => assert.strictEqual(KIM30.yanit(q), null, q)); assert.ok(/EPIAS/.test(KIM30.yanit('Have you recorded EPIAS invoices?', null, { isEn: true }).cevap));
  const F = require('../renderer/hazir.js').FIBA; ['fiba_tecrube', 'fiba_258', 'fiba_degerleme'].forEach((id) => assert.ok(/Borusan EnBW Enerji/.test(F.find((x) => x.id === `hazir:${id}`).cevap), id));
  const hepsi = [...F.map((x) => x.cevap), ...KIM30.GECMIS.flatMap((x) => [x.cevap, x.cevapEn]), KIM30.istem(null), KIM30.istem(null, true), KIM30.istem(null, false, { kisa: true })]; hepsi.forEach((c) => assert.ok(!/(EPİAŞ|YEKDEM)[^.]*hazırland|yaptığını söyleme|have also studied/i.test(c), c.slice(0, 80)));
  [KIM30.GECMIS.find((x) => x.id === 'gecmis:enerji'), KIM30.provaGecmis().find((x) => x.id === 'gecmis:kpmg'), F[0]].forEach((x) => { assert.ok(/EPİAŞ satış faturalarını ve YEKDEM[^.]*kaydettim/.test(x.cevap), x.id); assert.deepStrictEqual(KIM30.uzunCumle(x.cevap), [], x.id); });
  assert.ok(/EPİAŞ satış faturaları/.test(KIM30.istem(null, false, { kisa: true })) && /YEKDEM/.test(KIM30.istem(null, true))); assert.strictEqual(KIM30.sttDuzelt('Borusan en be ve tarafında'), 'Borusan EnBW tarafında'); assert.ok(/'Borusan EnBW'/.test(appSrc));
}));
test('R35-6: 24.12.2026 mevzuatı: imalat 5 puan 2027 sonu, 2027 asgari ücreti, üretim lisansı ve grup içi işlemler', () => {
  const M = require('../renderer/tr_muhasebe_2026.js'); const ref = (q) => M.formatReference(M.selectAccountingContext(q));
  const d = M.blockFullText('bordro_detay'); assert.ok(/31\.12\.2027'ye kadar 5 puan/.test(d) && !/31\.12\.2026'ya kadar 5 puan/.test(d)); assert.ok(/5 puan \(%18,75; 12145/.test(ref('İmalatta SGK prim teşviki 2027\'de devam ediyor mu?')));
  const a = ref('2027 asgari ücret ne kadar?'); assert.ok(/net 36\.521,10/.test(a) && /28\.075,50/.test(a) && /kesinleşir/.test(a)); assert.ok(Math.abs(42966 * 0.85 - 36521.10) < 0.01 && Math.abs(33030 * 0.85 - 28075.5) < 0.01 && Math.abs(42966 * 1.2375 - 53170.43) < 0.01);
  assert.ok(/260 Haklar/.test(ref('Üretim lisansı bedeli hangi hesapta?'))); assert.ok(/%20 KDV'li fatura/.test(ref('İlişkili şirkete borç faizinde KDV var mı?')) && /ilk faturadaki KDV oranı/.test(ref('Holding masraf yansıtma faturası nasıl kaydedilir?')));
  assert.ok(/örtülü sermaye/i.test(ref('Örtülü sermaye nedir?')) && !/Grup içi finansman/.test(ref('Örtülü sermaye nedir?'))); assert.ok(!/üretim lisansı: EPDK/.test(ref('Hidroelektrik santralde lisans harcı var mı?')));
  const x = M.EXPIRING.filter((r) => r.block === 'bordro_detay').map((r) => r.until); assert.deepStrictEqual(x, ['2026-12-31', '2027-12-31']);
});

console.log('\nR36: NAZALI hazırlığı — İngilizce/çift dilli mod, program ve bildirim kilidi, ses tanıma');
const HZ36 = require('../renderer/hazir.js'); const NLP36 = require('../renderer/nlp.js'); const N36 = (q, c = 'NAZALI Tax & Legal') => { const x = HZ36.forQuestion(q, c); return x && x.id.replace('hazir:nazali_', ''); };
const EN36 = (q) => KIM30.yanit(q, null, { isEn: true });
test('R36-1: soru İngilizceyse İngilizce, Türkçeyse Türkçe: önceki dilin ipucu açık metni ezmez', () => {
  ['Why NAZALI?', 'NAZALİ why?', 'Payroll experience?', 'Do you know Netsis?', 'What is EPİAŞ?', 'Tell me about yourself'].forEach((q) => ['tr', ''].forEach((h) => assert.strictEqual(NLP36.detectLang(q, h, 'tr'), 'en', q)));
  ['Neden NAZALI?', 'Mikro biliyor musunuz?', 'Peki neden KPMG?', 'Kurumlar vergisi nedir?', 'Kendinizden bahseder misiniz?'].forEach((q) => ['en', ''].forEach((h) => assert.strictEqual(NLP36.detectLang(q, h, 'en'), 'tr', q)));
  assert.strictEqual(NLP36.detectLang('VAT 2?', '', 'en'), 'en'); assert.strictEqual(NLP36.detectLang('SAP FI?', 'tr', 'en'), 'tr');
});
test('R36-2: NAZALI Hazırlığı (EN): 10 cevap; cümle ≤15 kelime, ≤7 cümle, ≤85 kelime, ölçütten geçer, süzgeçten temiz; Türkçe karşılığı var', () => {
  assert.strictEqual(HZ36.NAZALI.length, 10); assert.ok(HZ36.NAZALI.every((g) => g.konu === 'NAZALI Hazırlığı (EN)'));
  HZ36.NAZALI.forEach((g) => { const r = KALITE17.score(g, g.cevap, { checkLength: true, short: !!g.kisa, specs: [] }); assert.ok(r.score === 100 && r.pass && (g.uzun || (r.words <= 85 && r.sentences <= 7)), `${g.id} ${r.score}/${r.words}/${r.sentences}/${r.missing}`); assert.strictEqual(N36(g.q), g.id.slice(13), g.id); assert.ok(!/[ığşçöüİ]/.test(g.cevap), g.id);
    [[g.cevap, true], [g.cevapTr, false]].forEach(([c, isEn]) => { assert.deepStrictEqual(KIM30.uzunCumle(c), [], g.id); assert.deepStrictEqual(KIM30.temizle(c, null, { soru: g.q, isEn }), { metin: c, ihlaller: [] }, g.id); }); });
  assert.ok(/_HAZIR\.NAZALI/.test(fs.readFileSync(path.join(__dirname, '..', 'renderer', 'ozellikler.js'), 'utf8')));
});
test('R36-3: canlı eşleşme: iki dilde benzer sorular doğru cevaba gider; teknik sorular ve diğer şirketler etkilenmez', () => {
  [['Walk me through your CV', 'intro'], ['Why do you want to work in outsourcing?', 'why'], ['Neden dış kaynak tarafında çalışmak istiyorsunuz?', 'why'], ['What does your monthly routine look like?', 'routine'], ['Which tax returns have you prepared?', 'routine'], ['Have you prepared SSI declarations?', 'payroll'], ['SGK bildirgesi hazırladınız mı?', 'payroll'], ['Which accounting programs do you use?', 'software'], ['What if two clients have the same deadline?', 'multi'], ['Are you a CPA?', 'smmm'], ['What is your English level?', 'english'], ['Why did you leave your last job?', 'leave'], ["KPMG'den neden ayrıldınız?", 'leave'], ['Karşıt inceleme deneyiminiz var mı?', 'turkstat'], ['Is there anything you would like to ask?', 'closing'], ['Sizin sormak istediğiniz bir şey var mı?', 'closing']].forEach(([q, id]) => assert.strictEqual(N36(q), id, q));
  ['Why should we hire you?', 'Why did you leave Crowe?', 'What is VAT 2?', 'When is VAT 1 due?', 'How do you calculate payroll?', 'What is the SSI employer rate?', 'What is a tax cross-check?', 'Which exchange rate do you use, CBRT buying rate?', "Were you on Borusan's payroll?", 'Bordro nasıl hesaplanır?', 'TCMB döviz alış kurunu nerede kullanırsınız?', 'KDV-2 ne zaman verilir?'].forEach((q) => assert.strictEqual(N36(q), null, q));
  HZ36.NAZALI.forEach((g) => ['Genel', 'Deli Deli', 'Fiba Yenilenebilir Enerji', 'PwC'].forEach((c) => { const x = HZ36.forQuestion(g.q, c); assert.ok(!x || !/nazali/.test(x.id), `${c}: ${g.q}`); }));
  HZ36.setIlan(() => 'NAZALI Tax & Legal Services is hiring'); assert.ok(HZ36.isNazali('Genel') && !HZ36.isNazali('PwC')); HZ36.setIlan(() => ''); assert.ok(!HZ36.isNazali('Genel') && HZ36.isNazali('Nazalı'));
  const g = HZ36.NAZALI[0]; assert.strictEqual(HZ36.metin(g, true), g.cevap); assert.strictEqual(HZ36.metin(g, false), g.cevapTr); assert.ok(HZ36.promptBlock(g, true).includes(g.cevap) && HZ36.promptBlock(g, false).includes(g.cevapTr)); assert.ok(!HZ36.anindaMi(HZ36.forQuestion('Which tax returns have you prepared?', 'NAZALI'), 'Which tax returns have you prepared?'));
});
test('R36-8: müşteri sayısı: Crowe\'da yedi firma; sayı sorusu kısa ve anında cevaplanır, dil ve toplu durum sorusu karışmaz', () => {
  ['How many clients did you handle?', 'How many clients did you handle at the same time?', 'Kaç müşteriye bakıyordunuz?'].forEach((q) => assert.strictEqual(N36(q), 'clients', q)); assert.ok(HZ36.NAZALI_EK.every((x) => !KIM30.uzunCumle(x.cevap).length && !KIM30.uzunCumle(x.cevapTr).length && KIM30.temizle(x.cevap, null, { soru: 'x', isEn: true }).metin === x.cevap));
  assert.ok(/seven client/.test(HZ36.NAZALI.find((x) => /multi/.test(x.id)).cevap) && /yedi müşteri/.test(KIM30.GECMIS.find((x) => x.id === 'gecmis:crowe').cevap)); assert.strictEqual(N36('What is your SMMM status, English level and availability?'), 'smmm'); assert.strictEqual(N36('How do you manage multiple clients?'), 'multi'); assert.strictEqual(N36('How many clients does your team have?', 'Genel'), null);
});
test('R36-4: Mikro ve Netsis kullanıldı denmez, Logo Tiger bizzat kullanıldı; "mikro ihracat" program sanılmaz', () => {
  ['Have you used Mikro?', 'Do you know Netsis?', 'Are you comfortable with Mikro and Netsis?'].forEach((q) => { const c = EN36(q).cevap; assert.ok(/have not used/.test(c) && /adapt quickly/.test(c) && /Logo Tiger/.test(c), q); assert.deepStrictEqual(KIM30.uzunCumle(c), [], q); });
  assert.ok(/Mikro programını doğrudan kullanmadım/.test(KIM30.yanit('Mikro kullandınız mı?').cevap)); assert.ok(/I have used Logo Tiger, but not Netsis or Mikro/.test(EN36('Have you used Logo Tiger, Mikro or Netsis?').cevap)); assert.ok(/Logo Tiger at Satguru/.test(EN36('Have you used Logo Tiger?').cevap));
  assert.strictEqual(KIM30.yanit('Mikro ihracat nedir?'), null); assert.ok(!/Mikro|Netsis/.test(KIM30.temizle('I used Mikro and Netsis for a year.', null, { soru: 'Tell me about your work', isEn: true }).metin));
});
test('R36-5: TÜİK / TCMB / karşıt inceleme: dürüst cevap ve kart uyarısı; model "yaptım" derse düşer; kur sorusu ve kullanıcının eklediği bilgi etkilenmez', () => {
  ['Have you prepared TURKSTAT reports?', 'Do you have experience with CBRT reporting?', 'Have you done a tax cross-check?'].forEach((q) => { const r = EN36(q); assert.ok(r.konu === 'bildirim' && /have not prepared/.test(r.cevap) && r.uyari, q); });
  assert.ok(/bizzat yapmadım/.test(KIM30.yanit('TÜİK bildirimi hazırladınız mı?').cevap)); assert.ok(HZ36.NAZALI.find((x) => x.id === 'hazir:nazali_turkstat').uyari); assert.ok(/TÜİK/.test(KIM30.deneyimUyari('Have you prepared TURKSTAT reports?', null)));
  const t = (s, isEn = true) => KIM30.temizle(s, null, { soru: 'Tell me about your work', isEn }); assert.deepStrictEqual(t('I managed tax cross-checks for clients. I also did reconciliations.'), { metin: 'I also did reconciliations.', ihlaller: ['bildirim'] }); assert.ok(/have not prepared/.test(t('I prepared TURKSTAT and CBRT reports.').metin)); assert.strictEqual(t('TÜİK anketlerini hazırladım. Mutabakat yaptım.', false).metin, 'Mutabakat yaptım.');
  ['I used the CBRT exchange rate.', 'I have not prepared TURKSTAT reports.'].forEach((s) => assert.strictEqual(t(s).metin, s)); assert.strictEqual(t('TCMB kurunu kullanarak değerleme yaptım.', false).metin, 'TCMB kurunu kullanarak değerleme yaptım.');
  assert.strictEqual(KIM30.yanit('TCMB döviz alış kuru nedir?'), null); assert.strictEqual(KIM30.yanit('TÜİK bildirimi hazırladınız mı?', { surum: KIM30.SURUM, ek: 'TÜİK bildirimi hazırladı' }), null);
});
test('R36-6: İngilizcede de kilit: KPMG–Borusan tek iş, staj başlamadı, askerlik ayrıntısız; tecrübe uyarısı boşuna çıkmaz', () => {
  const t = (s) => KIM30.temizle(s, null, { soru: 'Tell me about your work', isEn: true }).metin; assert.strictEqual(t('I worked at KPMG and Borusan.'), 'I worked at KPMG, serving Borusan.'); assert.strictEqual(t('I joined Borusan in 2025. I did closing.'), 'I did closing.');
  assert.ok(/have not started/.test(t('I am currently doing my CPA internship.'))); assert.strictEqual(t('I completed my military service.'), 'I am exempt from military service.'); assert.strictEqual(t('I am exempt from military service because of a health report.'), 'I am exempt from military service.');
  assert.ok(/on KPMG payroll/.test(EN36("Were you on Borusan's payroll?").cevap)); assert.ok(/Business Administration/.test(EN36('What is your degree?').cevap)); assert.strictEqual(EN36('When can you start?').cevap, 'I can start immediately.');
  ['Have you prepared VAT returns?', 'Have you handled payroll?', 'Have you prepared corporate tax returns?'].forEach((q) => assert.strictEqual(KIM30.deneyimUyari(q, null), '', q)); const p = KIM30.istem(null, true); assert.ok(/max 7 sentences, max 85 words/.test(p) && /B1-B2/.test(p) && /TURKSTAT/.test(p) && /ONE job/.test(p));
});
test('R36-7: ses tanıma: NAZALI terimleri öğretilir ve yanlış yazım düzelir; genel İngilizce cevaplar kısa cümleli', () => {
  [['Have you prepared vat one and vat two returns?', 'Have you prepared VAT 1 and VAT 2 returns?'], ['Do you know micro or net sis?', 'Do you know Mikro or Netsis?'], ['with holding tax and s s i', 'Withholding Tax and SSI'], ['turk stat and c b r t reports', 'TURKSTAT and CBRT reports'], ['the uniform charter of accounts', 'the Uniform Chart of Accounts'], ['I left crow and joined k p m g', 'I left Crowe and joined KPMG'], ['nazalı tax and legal', 'NAZALI tax and legal'], ['The company is micro sized', 'The company is micro sized'], ['Kargo ve banka kaydı', 'Kargo ve banka kaydı']].forEach(([a, b]) => assert.strictEqual(KIM30.sttDuzelt(a), b));
  const m = appSrc.match(/const NAZALI_KEYTERMS = (\[[^\]]+\])/)[1]; ['NAZALI', 'Uniform Chart of Accounts', 'VAT 1', 'VAT 2', 'Withholding Tax', 'SSI', 'SGK', 'e-Ledger', 'TURKSTAT', 'CBRT', 'tax cross-check', 'Trade Registry', 'Mikro', 'Netsis', 'Logo Tiger', 'Orka', 'Luca', 'KPMG', 'Borusan', 'Crowe'].forEach((x) => assert.ok(m.includes(`'${x}'`), x)); assert.ok(/\.\.\.company, \.\.\.nazali,/.test(appSrc));
  const w = {}; new Function('window', fs.readFileSync(path.join(__dirname, '..', 'renderer', 'pool.js'), 'utf8'))(w); w.POOL.forEach((x) => assert.deepStrictEqual(KIM30.uzunCumle(x.en), [], x.id)); KIM30.GECMIS.forEach((x) => assert.deepStrictEqual(KIM30.uzunCumle(x.cevapEn), [], x.id));
});

console.log('\nR37: panel görüşme — son 6 tur, çoklu soru, konuşmacı ayrımı, bağlamlı takip');
const panel37 = (o = {}) => { // canlı fonksiyonlar gerçek modüllerle, ağsız
  const code = [`const KON = ${o.kon ? 'kon' : 'null'};`, 'let sessionHistory = []; let recentStatementContext = ""; let recentStatementAt = 0; let sonAkis = []; let lastTriggeredQ = ""; let lastTriggeredAt = 0; let ivUtteranceStartAt = 0; let lastCandidateVoiceAt = 0; let lastAutoJob = null; let sonAnlik = null; let ivKonusmaci = null; let tetikKonusmaci = null; let lastAccIds = []; let lastAccAt = 0;',
    'const CONTEXT_CHAR_BUDGET = 2600; const ROLLING_TURNS = 6; const AKIS_MS = 120000; const STATEMENT_CONTEXT_TTL_MS = 15000; const COMPOUND_GAP_MS = 2500; const PANEL_GAP_MS = 3500; const MAX_PENDING_CHARS = 600; const MAX_HISTORY = 40; const ACC_FOLLOWUP_MS = 180000; const MIN_OUTPUT_TOKENS = 1024; const PROMPT_CV_CHARS = 700; const PROMPT_JD_CHARS = 350; const PROMPT_NOTES_CHARS = 300; const DEFAULT_CV = "CV";',
    `const activeCompanyKey = ${JSON.stringify(o.sirket || 'NAZALI')}; const MUH_RULES = MUH.PROMPT_RULES; const KIM = kimlik; const kimlikKayit = () => null; const historyDocText = (h) => h.q || ""; const normalizeText = NLP.normalizeText; const trimAtWordBoundary = NLP.trimAtWordBoundary; const getAllHistories = () => ({}); const getCompanyProfile = () => ({});`,
    ...['buildRecentContext', 'accountingContextFor', 'yerelCevap', 'cokluSoru', 'buildAnswerBody', 'eksikMaddeleriTamamla', 'yerelPanel', 'kilitle', 'panelAraligi', 'compoundWithPrevious'].map((f) => extractFn(appSrc, f)),
    'return { cokluSoru, buildRecentContext, eksikMaddeleriTamamla, yerelPanel, kilitle, compoundWithPrevious, govde: (j) => { const b = buildAnswerBody(j); return { sys: b.systemInstruction.parts[0].text, user: b.contents[0].parts[0].text, max: b.generationConfig.maxOutputTokens }; }, tur: (q, a, spoken) => sessionHistory.push({ q, a, spoken: spoken || "" }), soz: (kim, metin) => sonAkis.push({ kim, metin, t: Date.now() }), kur: (v) => { ({ lastTriggeredQ, lastTriggeredAt, ivUtteranceStartAt, lastCandidateVoiceAt, ivKonusmaci, tetikKonusmaci } = { lastTriggeredQ, lastTriggeredAt, ivUtteranceStartAt, lastCandidateVoiceAt, ivKonusmaci, tetikKonusmaci, ...v }); sonAnlik = { state: "done", historyRef: sessionHistory, displayQ: lastTriggeredQ }; } };'].join('\n');
  return new Function('store', 'NLP', 'MUH', 'HESAP', 'HAZIR', 'kimlik', 'kon', code)({ get: (_k, d) => d }, NLP, MUH, HESAP, HZ36, KIM30, require('../renderer/konusma.js'));
};
const is37 = (q, isEn = true, ek = {}) => ({ q, isEn, isManual: false, cfg: { cardType: 'personal', badge: 'DOĞAL', enRule: 'EN', trRule: 'TR' }, ...ek });
test('R37-1: bağlamlı takip: B mülakatçısının "there" sorusu KPMG/Borusan turuna bağlanır; e-Defter "destek" olarak kalır', () => {
  const p = panel37(); const g = KIM30.GECMIS.find((x) => x.id === 'gecmis:kpmg'); p.tur('Tell me about your KPMG experience.', g.cevapEn); p.soz('Interviewer', 'Tell me about your KPMG experience.');
  const q = 'And did you handle VAT 2 and e-Ledger there?'; assert.deepStrictEqual(p.cokluSoru(q), []); assert.strictEqual(HZ36.forQuestion(q, 'NAZALI'), null); assert.strictEqual(EN36(q), null);
  const j = is37(q); const b = p.govde(j); assert.ok(/Prev Q: Tell me about your KPMG experience/.test(b.user) && /Borusan Holding/.test(b.user) && /FOLLOW-UP to the previous turn/.test(b.user) && /Live transcript/.test(b.user)); assert.ok(/ONE job/.test(b.sys) && /DESTEK say "I supported"/.test(b.sys) && /DESTEK[^|]*e-Defter/.test(b.sys), 'iş geçmişi ayrıntısı kısaltılmaz'); assert.strictEqual(j.deneyimNot, '');
  ['How did you handle that in SAP?', 'And what about VAT 2 there?'].forEach((x) => { assert.ok(/FOLLOW-UP/.test(p.govde(is37(x)).user), x); assert.strictEqual(HZ36.forQuestion(x, 'NAZALI'), null, x); }); assert.strictEqual(N36('Which clients were those?'), 'sectors', 'müşteri adı gizli'); assert.ok(!/FOLLOW-UP/.test(p.govde(is37('What are your strengths?')).user)); assert.ok(!/FOLLOW-UP/.test(panel37().govde(is37(q)).user), 'hafıza yoksa atıf da yok');
});
test('R37-2: çift soru: Mikro/Netsis + SMMM stajı ayrı maddelerde; atlanan ya da uydurulan madde kodla düzelir', () => {
  const p = panel37(); const q = 'Have you used Mikro or Netsis? Also, are you currently doing your SMMM internship?'; assert.strictEqual(p.cokluSoru(q).length, 2);
  const j = is37(q); const b = p.govde(j); assert.ok(/The interviewers asked 2 separate questions/.test(b.user) && /1\) Have you used Mikro/.test(b.user) && /2\) Also, are you currently/.test(b.user) && /have not used/.test(b.user) && /have not started/.test(b.user)); assert.ok(/2-3 short sentences, max 15 words per sentence, plain B1-B2/.test(b.user) && /Never skip/.test(b.user) && b.max === 1280);
  j.text = 'Let me address both points briefly.\n1) I have used Mikro for a year. I know the logic.'; j.text = p.kilitle(j.text, j); p.eksikMaddeleriTamamla(j); assert.ok(!/have used Mikro/.test(j.text) && /1\) I have not used/.test(j.text) && /\n2\) I have not started my CPA internship yet/.test(j.text), j.text);
  j.text = '1) I have not used them directly.\n2) Yes, I am currently doing my internship.'; j.text = p.kilitle(j.text, j); assert.ok(/2\) I have not started/.test(j.text) && !/currently doing/.test(j.text), j.text);
  const e = is37('What is your approach to conflicts? How do you stay organized?'); p.govde(e); assert.strictEqual(e.sorular.length, 2); e.text = '1) I stay calm.'; p.eksikMaddeleriTamamla(e); assert.ok(/Cevaplanmayan soru: 2\)/.test(e.deneyimNot)); assert.ok(/1\) I have not used[\s\S]*\n2\) I have not started/.test(p.yerelPanel(j)), 'ağ hatasında kilitli cevaplar');
});
test('R37-3: dil geçişi: Türkçe turdan sonra İngilizce takip İngilizce ve bağlamlı; hafıza cümleleri kendi dilinde süzülür', () => {
  const p = panel37(); const g = KIM30.GECMIS.find((x) => x.id === 'gecmis:kpmg'); p.tur("KPMG'de ne iş yaptınız?", g.cevap); const q = 'How did you handle that in SAP?'; assert.strictEqual(NLP36.detectLang(q, 'tr', 'tr'), 'en');
  const b = p.govde(is37(q)); assert.ok(/100% ENGLISH ONLY/.test(b.sys) && /FOLLOW-UP/.test(b.user) && /Prev Q: KPMG'de ne iş yaptınız/.test(b.user) && /MIRO|SAP FI/.test(b.user)); const t = p.govde(is37('Peki orada KDV-2 beyannamesini siz mi hazırladınız?', false)); assert.ok(/ÖNCEKİ TURA TAKİP SORUSU/.test(t.user) && /SADECE Türkçe/.test(t.sys));
});
test('R37-4: son 6 tur istemde, eskisi düşer; bütçe aşılmaz; aday sözü ve canlı akış taşınır', () => {
  const p = panel37(); for (let i = 1; i <= 9; i++) p.tur(`Question number ${i} about topic${i}?`, `Answer ${i}. ${'I checked the records. '.repeat(20)}`, i === 9 ? 'I also mentioned the audit file.' : ''); p.soz('Candidate', 'I also mentioned the audit file.');
  const m = p.buildRecentContext('Zebra?'); [4, 5, 6, 7, 8, 9].forEach((i) => assert.ok(m.includes(`topic${i}?`), `tur ${i}`)); [1, 2, 3].forEach((i) => assert.ok(!m.includes(`topic${i}?`), `eski ${i}`)); assert.ok(m.length <= 2600 && /Candidate actually said/.test(m) && /Live transcript/.test(m)); assert.ok(m.indexOf('topic4?') < m.indexOf('topic9?')); assert.ok(!/sonAkis/.test(extractFn(appSrc, 'saveCompanyHistory')), 'akış diske yazılmaz');
  const k = panel37(); k.tur('Have you used Mikro?', 'I have not used Mikro directly.'); assert.ok(k.buildRecentContext('Zebra?').includes('I have not used Mikro directly.'));
});
test('R37-5: soru ayrıştırma: tek soru bölünmez, 2-3 soru sırasıyla ayrılır, aynı konu ve prova soruları hazır cevapta kalır', () => {
  const S = NLP36.splitQuestions; [['Have you used Mikro or Netsis?', 1], ['How many years of experience do you have in accounting and tax?', 1], ['have you used mikro or netsis also are you currently doing your smmm internship', 2], ['Which ERP did you use? Have you prepared VAT 2? And e-Ledger?', 3], ['Netsis kullandınız mı? Peki SMMM stajınız başladı mı?', 2], ['Şirketimiz 1990 yılında kuruldu. Hangi programları kullandınız?', 1]].forEach(([q, n]) => assert.strictEqual(S(q).length, n, `${q} ${JSON.stringify(S(q))}`));
  const p = panel37(); HZ36.NAZALI.forEach((g) => assert.deepStrictEqual(p.cokluSoru(g.q), [], g.id)); const f = panel37({ sirket: 'Fiba Yenilenebilir Enerji' }); HZ36.FIBA.forEach((g) => assert.deepStrictEqual(f.cokluSoru(g.q), [], g.id)); KIM30.GECMIS.forEach((g) => assert.deepStrictEqual(p.cokluSoru(g.q), [], g.id));
  assert.strictEqual(p.cokluSoru('Why NAZALI? And what is your English level?').length, 2, 'tek kelime yüzünden dar hazır cevaba düşmez'); ['matchPool', 'anlikYanit'].forEach((x) => assert.ok(/cokluSoru\((text|q)\)\.length/.test(extractFn(appSrc, x)), x)); const r = NLP36.parseNumbered('Sure.\n1) A one. A two.\n2. B one.'); assert.deepStrictEqual(r, { giris: 'Sure.', maddeler: [{ no: 1, metin: 'A one. A two.' }, { no: 2, metin: 'B one.' }] });
});
test('R37-6: ikinci mülakatçı 1-2 sn içinde sorarsa anında cevapla da birleşir; geç gelirse ya da aday konuşmaya başladıysa ayrı kalır', () => {
  const T = 100000; const c = (v) => { const p = panel37(); p.kur({ lastTriggeredQ: 'Have you used Mikro?', lastTriggeredAt: T, ...v }); return p.compoundWithPrevious('Are you a CPA?'); }; const iki = 'Have you used Mikro? Are you a CPA?';
  assert.strictEqual(c({ ivUtteranceStartAt: T + 1200 }), iki); assert.strictEqual(c({ ivUtteranceStartAt: T + 2400 }), iki); assert.strictEqual(c({ ivUtteranceStartAt: T + 3000 }), 'Are you a CPA?'); assert.strictEqual(c({ ivUtteranceStartAt: T + 3000, tetikKonusmaci: 0, ivKonusmaci: 1 }), iki, 'farklı konuşmacı'); assert.strictEqual(c({ ivUtteranceStartAt: T + 2000, lastCandidateVoiceAt: T + 1500 }), 'Are you a CPA?', 'aday cevaplıyor');
});
test('R37-7: Deepgram: diarize_model yalnız mülakatçı ve Nova-3; reddedilirse etiketsiz devam; konuşmacı sınırı soruları ayırır', () => {
  const u = new Function('getPace', 'getKeyterms', 'sttLang', 'sttLangHints', 'PCM_SAMPLE_RATE', `${extractFn(appSrc, 'buildDeepgramUrl')} return buildDeepgramUrl;`)(() => ({ endpointing: 300, utteranceEndMs: 1000 }), () => [], () => 'multi', () => ['tr', 'en'], 16000); assert.ok(/language_hint=tr&language_hint=en/.test(u('pcm', false, true)) && /[&]diarize_model=latest/.test(u('pcm', false, true)) && !/diarize=/.test(u('pcm', false, true)) && !/diarize/.test(u('pcm', false)));
  const c = extractFn(appSrc, 'connectChannel'); assert.ok(c.includes("const diarize = role === 'interviewer' && !flux && !diarizeBroken;")); assert.ok(c.indexOf('!diarizeBroken) {') < c.indexOf('!langHintsBroken) {') && c.indexOf('!diarizeBroken) {') > 0); ['startListening', 'restartSocketsOnly'].forEach((f) => assert.ok(/diarizeBroken = false;/.test(extractFn(appSrc, f)), f));
  const w = (t, sp) => t.split(' ').map((x, i) => ({ word: x, punctuated_word: x, speaker: sp[i] })); assert.strictEqual(NLP36.speakerText(w('have you used SAP before what about your e-Ledger work there', [0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1])), 'have you used SAP before? what about your e-Ledger work there?'); assert.strictEqual(NLP36.speakerText(w('have you used SAP before', [0, 0, 1, 0, 0])), '', 'tek kelimelik sıçrama gürültüdür'); assert.strictEqual(NLP36.speakerText([{ word: 'x' }]), '');
});
test('R37-10: sabit İngilizce tanıtım: NAZALI ve genel kapanış; varyasyonlar aynı metin; ek soru varsa yutulmaz', () => {
  const nz = HZ36.tanitimMetni(true); const gn = HZ36.tanitimMetni(false); const G = nz.slice(0, nz.indexOf(" NAZALI's international")); assert.ok(nz.endsWith("NAZALI's international outsourcing team feels like a natural next step for me.") && gn === `${G} I'm now looking for a long-term role where I can keep growing in accounting.` && !/NAZALI/.test(gn)); assert.ok(/^Hi, I'm Ahmet\. I have four years/.test(G) && /seven clients' accounting, one payroll and one company setup\./.test(G) && !/setups for seven|payroll for seven/.test(G) && /can start immediately\.$/.test(G));
  const varyasyon = ['Tell me about yourself.', 'Tell us about yourself', 'Can you introduce yourself?', 'Could you briefly introduce yourself?', 'Walk me through your resume', 'Walk me through your CV.', 'Please walk us through your background', 'Walk me through your experience', 'So, Ahmet, could you tell us a little bit about yourself?', 'Hello Ahmet, welcome. Can you please tell me about yourself?'];
  varyasyon.forEach((q) => { assert.strictEqual(N36(q), 'intro', q); assert.strictEqual(HZ36.metin(HZ36.forQuestion(q, 'NAZALI'), true), nz); assert.strictEqual(EN36(q).cevap, gn, q); }); assert.ok(HZ36.NAZALI[0].sabit && HZ36.anindaMi(HZ36.NAZALI[0], varyasyon[0]) && /!hz\.sabit && hz\.id === hazirSon\.id/.test(extractFn(appSrc, 'anlikYanit')) && /KIM\.tanitim\(text/.test(extractFn(appSrc, 'matchPool')));
  ['Tell me about your experience at KPMG', 'Walk me through your experience with SAP', 'Tell me about yourself and your salary expectation', 'Tell me about a mistake you made', 'Why is there a gap in your CV?'].forEach((q) => { assert.ok(!HZ36.tanitimMi(q), q); const y = EN36(q); assert.ok(!y || y.cevap !== gn, q); }); assert.ok(/^Merhaba, ben Ahmet\./.test(HZ36.metin(HZ36.forQuestion('Kendinizden bahseder misiniz?', 'NAZALI'), false))); assert.strictEqual(EN36('Tell me about yourself') && KIM30.yanit('Tell me about yourself', { surum: KIM30.SURUM, detay: 'Kendi metnim' }, { isEn: true }), null);
  const p = panel37(); const q = 'Tell me about yourself and what is your salary expectation?'; assert.deepStrictEqual(p.cokluSoru(q), ['Tell me about yourself', 'what is your salary expectation?']); const j = is37(q); const b = p.govde(j); assert.ok(/asked 2 separate questions/.test(b.user) && /2-3 short sentences/.test(b.user)); j.text = '1) I have four years of accounting experience.'; p.eksikMaddeleriTamamla(j); assert.ok(/Cevaplanmayan soru: 2\)/.test(j.deneyimNot));
  const kart = KIM30.GECMIS.find((x) => x.id === 'gecmis:tanitim'); assert.ok(kart.konu === 'İş Geçmişi' && kart.cevap === gn); [HZ36.NAZALI[0], kart].forEach((g) => { const r = KALITE17.score(g, g.cevap, { checkLength: true, specs: [] }); assert.ok(r.pass && r.score === 100, `${g.id} ${r.score} ${r.words}/${r.sentences}`); });
});
test('R37-11: sabit Türkçe tanıtım: NAZALI ve genel kapanış; varyasyonlar aynı metin; ek soru varsa yutulmaz; İngilizce şablon aynı kalır', () => {
  const nz = HZ36.tanitimMetniTr(true); const gn = HZ36.tanitimMetniTr(false); const G = nz.slice(0, nz.indexOf(" NAZALI'nin uluslararası")); assert.ok(nz.endsWith("NAZALI'nin uluslararası outsource ekibi benim için çok doğal bir sonraki adım.") && gn === `${G} Şu an muhasebe alanında uzun vadeli büyüyebileceğim kurumsal bir rol arıyorum.` && !/NAZALI/.test(gn)); assert.ok(/^Merhaba, ben Ahmet\. Ağırlıklı olarak outsource/.test(G) && /birer müşterinin de bordro ve kuruluşunu/.test(G) && !/muhasebe, bordro ve kuruluş|muhasebe ve kuruluş/.test(G) && /hemen başlayabilirim\.$/.test(G)); assert.deepStrictEqual(KIM30.uzunCumle(nz), []); assert.deepStrictEqual(KIM30.uzunCumle(gn), []);
  const v = ['Kendinizden bahseder misiniz?', 'Bize biraz kendinizden bahseder misiniz?', 'Kendinizi tanıtır mısınız?', 'Kısaca kendinizi tanıtabilir misiniz?', 'İş geçmişinizden bahseder misiniz?', 'Kariyerinizden bahseder misiniz?', "CV'nizden bahseder misiniz?", 'Merhaba Ahmet Bey, hoş geldiniz, biraz kendinizden bahseder misiniz?', 'Kendinizden ve iş tecrübelerinizden bahseder misiniz?', 'Sizi tanıyabilir miyiz?'];
  v.forEach((q) => { assert.strictEqual(N36(q), 'intro', q); assert.strictEqual(HZ36.metin(HZ36.forQuestion(q, 'NAZALI'), false), nz, q); ['Genel', 'Fiba Yenilenebilir Enerji', 'PwC'].forEach((c) => assert.strictEqual(HZ36.forQuestion(q, c), null, `${c} ${q}`)); assert.strictEqual(KIM30.yanit(q).cevap, gn, q); assert.deepStrictEqual(panel37().cokluSoru(q), [], q); });
  ["KPMG'deki tecrübenizden bahseder misiniz?", 'Kariyer hedeflerinizden bahseder misiniz?', 'SAP tecrübenizden bahseder misiniz?', 'Kendinizden ve maaş beklentinizden bahseder misiniz?', "CV'nizdeki boşluktan bahseder misiniz?", 'Yaptığınız bir hatadan bahseder misiniz?', 'Zayıf yönlerinizden bahseder misiniz?'].forEach((q) => { assert.ok(!HZ36.tanitimMi(q), q); const y = KIM30.yanit(q); assert.ok(!y || y.cevap !== gn, q); });
  const p = panel37(); const q = 'Kendinizden bahseder misiniz ve maaş beklentiniz nedir?'; assert.deepStrictEqual(p.cokluSoru(q), ['Kendinizden bahseder misiniz?', 'maaş beklentiniz nedir?']); const j = is37(q, false); const b = p.govde(j); assert.ok(/2 ayrı soru sordu/.test(b.user) && /2-3 kısa cümle/.test(b.user) && /1\) Kendinizden/.test(b.user) && /2\) maaş/.test(b.user)); j.text = '1) Dört yıllık muhasebe deneyimim var.'; p.eksikMaddeleriTamamla(j); assert.ok(/Cevaplanmayan soru: 2\)/.test(j.deneyimNot)); assert.strictEqual(p.cokluSoru('Kendinizi tanıtır mısınız? KPMG’den neden ayrıldınız?').length, 2);
  const kart = KIM30.GECMIS.find((x) => x.id === 'gecmis:tanitim_tr'); const r = KALITE17.score(kart, kart.cevap, { checkLength: true, specs: [] }); assert.ok(kart.cevap === gn && r.pass && r.score === 100, `${r.score} ${r.words}/${r.sentences} ${r.missing}`); assert.strictEqual(EN36('Tell me about yourself').cevap, HZ36.tanitimMetni(false)); assert.strictEqual(KIM30.yanit('Kendinizden bahseder misiniz?', { surum: KIM30.SURUM, detay: 'Kendi metnim' }), null);
});
test('R37-12: bordro müşterisi 20-25 çalışan, SGK bildirgelerini bizzat verdi, bir şirket kuruluşu; tek müşteri kapanışı; ekip sorusu karışmaz', () => {
  ['How many employees did that client have?', 'How many employees did they have?', 'How many people were on the payroll?'].forEach((q) => { const c = EN36(q).cevap; assert.ok(/20 to 25 employees/.test(c) && /submitted the SSI/.test(c) && /It was one client, but I handled the full process myself every month\./.test(c), q); assert.strictEqual(N36(q), null, q); }); ['Kaç çalışanı vardı?', 'Kaç kişinin bordrosunu yapıyordunuz?', 'Bu müşterinin kaç çalışanı vardı?'].forEach((q) => assert.strictEqual(G34(q), 'bordro_calisan', q));
  ['How many people were in your team?', 'How many people did you manage?', 'Kaç kişilik ekiple çalıştınız?', 'Ekibinizde kaç kişi vardı?'].forEach((q) => assert.notStrictEqual(G34(q), 'bordro_calisan', q)); assert.strictEqual(G34("Crowe'da kaç şirketin kuruluşunu yaptınız?"), 'kurulus'); assert.ok(/one company/.test(EN36('How many companies did you set up?').cevap) && N36('How many companies did you set up?') === null && N36('How many companies did you handle?') === 'clients');
  const g = HZ36.NAZALI.find((x) => /payroll/.test(x.id)); assert.ok(/It was one client, but I handled the full process myself every month\./.test(g.cevap) && /prepared and submitted their SSI/.test(g.cevap) && /20 to 25/.test(g.cevap)); assert.ok(/SGK bildirgelerini de bizzat ben verdim/.test(g.cevapTr) && /20-25 çalışan/.test(g.cevapTr));
  const V = KIM30.VARSAYILAN.detay; assert.ok(/bordro ve SGK bildirgeleri \(YALNIZ perakende müşterisi, 20-25 çalışan\), 1 şirket kuruluşu/.test(V)); const v9 = 'KPMG (son işyeri, 1,5 yıl, Haziran 2026\'da ayrıldı; SAP FI, SAP MM, Flovo): bordrosu KPMG\'de, hizmeti Borusan Holding ve grup şirketlerine verdi; İKİSİ TEK İŞTİR. Bu şirketlerden biri Borusan EnBW Enerji (elektrik üretimi ve satışı): orada fatura, banka, cari mutabakat, beyanname, 258, yeniden değerleme, EPİAŞ ve YEKDEM kayıtlarını bizzat yaptı. MIRO ile alış faturası, FI\'da satış faturası ve banka ekstresi, Flovo ile personel masrafı, cari mutabakat, rutin beyannameler, geçici ve kurumlar vergisi beyannameleri. DESTEK: transfer fiyatlandırması, e-Defter, ay sonu banka kur ve TFRS (IFRS) değerlemeleri. Ayrılma: ücret ve zam politikası sorumluluğuyla örtüşmedi. Crowe (1 yıl; Orka, Luca; mali müşavirlik ve denetim ofisi; 7 müşteri: 2 lojistik, turizm, otomotiv, inşaat, e-ticaret perakende, teknoloji): genel muhasebe, bordro (YALNIZ perakende müşterisi), şirket kuruluşu, kapanış ve tasfiye, denetçiyle iç denetim çalışması, yıl sonu stok sayımı. Ayrılma: daha geniş sorumluluk. Satguru (1,5 yıl; Logo Tiger; turizm): ilk 6 ay ön muhasebe (fatura, banka kontrolü, cari mutabakat), sonra genel muhasebe sorumlusu (rutin beyannameler, gelir gider tabloları, acente komisyonu, dövizli fatura, konaklama vergisi). Ayrılma: sorumluluğunu büyütmek. Asset GLİ (2 ay; muhasebe dışı denizyolu lojistik operasyonu): gemi teslim tarihi, mal cinsi, adet ve tonaj girişi, günlük rapor. Ayrılma: şirket küçüldü'; assert.strictEqual(KIM30.profil({ surum: '9', detay: v9 }).detay, V); assert.strictEqual(KIM30.profil({ surum: '9', detay: 'Kendi metnim' }).detay, 'Kendi metnim');
  const hepsi = [...HZ36.LIST, ...HZ36.FIBA, ...HZ36.NAZALI, ...HZ36.NAZALI_EK, ...KIM30.GECMIS].flatMap((x) => [x.cevap, x.cevapTr, x.cevapEn]).filter(Boolean); hepsi.forEach((c) => assert.ok(!/setups for seven|yedi müşterinin[^.]*kuruluş süre/i.test(c), c.slice(0, 80)));
});
test('R37-9: yedi müşteri takip soruları: ad verilmez, teyitsiz bordro sayısı ve sektör uydurulmaz, kart hatırlatır; kurtarma kalıpları Notlar panelinde', () => {
  [['What kind of companies were they?', 'sectors'], ['Which sectors were your clients in?', 'sectors'], ['Hangi sektörlerde müşterileriniz vardı?', 'sectors'], ['Did you handle payroll for all seven?', 'payroll_all'], ['Hepsinin bordrosunu siz mi yaptınız?', 'payroll_all'], ['How did you manage seven clients at once?', 'seven'], ['Yedi müşteriyi aynı anda nasıl yönettiniz?', 'seven'], ['How many clients did you handle?', 'clients']].forEach(([q, id]) => assert.strictEqual(N36(q), id, q));
  ['What kind of company are you looking for?', 'Which software did your clients use?', 'What type of tax returns did you prepare?', 'What kind of work did you do for those companies?'].forEach((q) => assert.notStrictEqual(N36(q), 'sectors', q)); const ek = (id) => HZ36.NAZALI_EK.find((e) => e.id === `hazir:nazali_${id}`); assert.ok(/^Not all seven/.test(ek('payroll_all').cevap) && /one client, an e-commerce retail/.test(ek('payroll_all').cevap)); ['logistics', 'tourism', 'automotive', 'construction', 'retail', 'technology', 'cannot share client names'].forEach((x) => assert.ok(ek('sectors').cevap.includes(x), x)); ['How many clients did you do payroll for?', 'Did you handle payroll for multiple clients?'].forEach((q) => assert.strictEqual(N36(q), 'payroll_all', q));
  const hepsi = [...HZ36.LIST, ...HZ36.FIBA, ...HZ36.NAZALI, ...HZ36.NAZALI_EK, ...KIM30.GECMIS].flatMap((x) => [x.cevap, x.cevapTr, x.cevapEn]).filter(Boolean); hepsi.forEach((c) => assert.ok(!/payroll for (all |seven |client compan)|bordrosunu ve beyanname|firmaların[^.]*bordro/i.test(c), c.slice(0, 90)));
  const z = (s, isEn = true) => KIM30.temizle(s, null, { soru: 'Tell me about Crowe', isEn }); assert.ok(/one Crowe client/.test(z('I handled payroll for all seven clients.').metin)); assert.deepStrictEqual(z('Yedi müşterinin bordrosunu yaptım. Beyanname hazırladım.', false).ihlaller, ['bordro']); ['I was on KPMG payroll and served Borusan Holding and its group companies.', 'I handled payroll for one client.'].forEach((s) => assert.strictEqual(z(s).metin, s)); assert.ok(/YALNIZ perakende müşterisi/.test(KIM30.istem(null, true)));
  const h = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8'); assert.ok(/id="kaliplar"[\s\S]*could you please repeat the last part briefly/.test(h) && h.indexOf('id="kaliplar"') > h.indexOf('id="notesPanel"') && h.indexOf('id="kaliplar"') < h.indexOf('id="provaPanel"'));
});
test('R37-8: kilit "I have used Mikro" kalıbını da yakalar; olumsuz ve kayıtlı program cümlesine dokunulmaz', () => {
  const t = (s, q = 'Have you used Mikro or Netsis?') => KIM30.temizle(s, null, { soru: q, isEn: true }).metin; ['I have used Mikro for a year.', 'I also used Netsis at Crowe.', 'I have experience with Mikro.'].forEach((s) => assert.ok(/have not used/.test(t(s)) && !/for a year|at Crowe/.test(t(s)), `${s} → ${t(s)}`)); ['I have not used Mikro or Netsis directly.', 'I have used Logo Tiger for a year and a half.', 'I did not use Netsis.'].forEach((s) => assert.strictEqual(t(s), s)); assert.ok(/have not started/.test(EN36('Are you currently doing your SMMM internship?').cevap));
});

console.log('\nR38: İngilizce okuma yardımları — köprü, vurgu, konuşma dili, telaffuz, STAR');
const KON38 = require('../renderer/konusma.js');
test('R38-1: köprü cümlesi soru tipine göre seçilir; 0 ms gösterilir; hazır cevapta, Türkçede ve ön-hazır işte çıkmaz', () => {
  [['How do you handle VAT 2?', { isTech: true }, 'Good question—in my daily routine...'], ['What is Withholding Tax?', { isTech: true }, 'Sure, let me explain briefly...'], ['Tell me more about your experience at KPMG', {}, 'Sure—in my previous role...'], ['x? y?', { soruSayisi: 2 }, 'Let me address both points briefly...'], ['x? y? z?', { soruSayisi: 3, star: true }, 'Let me address each point briefly...'], ['Tell me about a time you made a mistake', {}, 'A good example comes to mind...']].forEach(([q, o, b]) => assert.strictEqual(KON38.kopru(q, o), b, q));
  const pj = extractFn(appSrc, 'presentJob'); assert.ok(/KON && job\.isEn && job\.state === 'running' && !\/\\S\/\.test\(job\.text\)/.test(pj) && /kopruEl\.classList\.add\('sonuk'\)/.test(pj) && /kopruEl\.textContent = KON\.kopru/.test(pj) && pj.indexOf('if (kopruEl && !cardAdded)') > 0); assert.ok(!/kopru/i.test(extractFn(appSrc, 'showCard')), 'hazır cevapta köprü yok');
});
test('R38-2: vurgu en çok 5 terim; metin birebir korunur; HTML düğüme dönüşmez; numaralar ve sabit tanıtım bozulmaz', () => {
  const b = (t) => { const k = KON38.vurguSec(t); assert.ok(k.size <= 5, t); const p = t.split('\n').map((s) => KON38.parcala(s, k)); assert.strictEqual(p.map((x) => x.map((y) => y.metin).join('')).join('\n'), t); return p.flat().filter((x) => x.tur === 'terim').map((x) => x.metin); };
  assert.deepStrictEqual(b('I prepare VAT 1 and VAT 2 in SAP FI for Borusan. The tax goes to 360.'), ['VAT 1', 'VAT 2', 'SAP FI', 'Borusan', '360']); assert.deepStrictEqual(b('They had around 20 to 25 employees and seven clients in June 2026.'), ['20 to 25', 'seven clients', 'June 2026']); ['The total was 335,000 and 1.360 items.', 'It is 5 mm long.', 'Invoice 2026-181 arrived.'].forEach((s) => assert.deepStrictEqual(b(s), [], s));
  const x = '<img src=x onerror=alert(1)> KPMG <b>VAT 2</b> & "Crowe"'; assert.deepStrictEqual(b(x), ['KPMG', 'VAT 2', 'Crowe']); assert.deepStrictEqual(b('1) I used SAP FI.\n2) I supported e-Ledger work.'), ['SAP FI', 'e-Ledger']);
  const u = b(HZ36.tanitimMetni(true)); assert.ok(u.length === 5 && u.includes('June 2026') && u.includes('KPMG') && u.some((s) => /seven clients/.test(s)), u.join('|')); [...HZ36.NAZALI, ...HZ36.NAZALI_EK].forEach((g) => b(g.cevap));
  // gerçek çizim: sahte DOM'da textContent girdinin aynısı, yalnız SPAN ve metin düğümü üretilir
  const el = () => { const n = { kids: [], className: '', appendChild(c) { this.kids.push(c); }, get textContent() { return this.kids.length ? this.kids.map((k) => k.textContent).join('') : (this._t || ''); }, set textContent(v) { this._t = v; this.kids = []; } }; return n; }; const tags = [];
  const yaz = new Function('document', 'KON', `${extractFn(appSrc, 'vurguluYaz')} return vurguluYaz;`)({ createElement: (t) => { tags.push(t); return el(); }, createTextNode: (t) => ({ textContent: t }) }, KON38); const k = el(); yaz(k, x, KON38.vurguSec(x)); assert.strictEqual(k.textContent, x); assert.ok(tags.length === 3 && tags.every((t) => t === 'span')); assert.ok(!/innerHTML|insertAdjacentHTML|eval\(|fetch\(|localStorage/.test(fs.readFileSync(path.join(__dirname, '..', 'renderer', 'konusma.js'), 'utf8')) && !/innerHTML/.test(extractFn(appSrc, 'telaffuzEkle') + extractFn(appSrc, 'setAnswerText')));
});
test('R38-3: konuşma dili yalnız canlı İngilizceye: kısaltma ve sade bağlaç; hazır metinler değişmez; kilit kısaltmalı cümleyi doğru okur', () => {
  [['I am responsible for VAT 2. I did not use Mikro.', "I'm responsible for VAT 2. I didn't use Mikro."], ['Furthermore, I do not post it. It is simple. I cannot share names.', "Also, I don't post it. It's simple. I can't share names."], ['I check it; moreover I ensure compliance with tax law.', 'I check it; also I follow tax law.'], ['Consequently, the VAT was correct. Nevertheless, I checked it.', 'So the VAT was correct. Still, I checked it.'], ['In conclusion, that was my role.', 'That was my role.'], ['Yes, it is. Yes, I am.', 'Yes, it is. Yes, I am.'], ['I have four years of experience. I have used SAP.', "I have four years of experience. I've used SAP."], ['Additionally, I also did payroll.', 'I also did payroll.'], ['1) I am ready.\n2) I will not guess.', "1) I'm ready.\n2) I won't guess."]].forEach(([a, c]) => assert.strictEqual(KON38.sadelestir(a), c));
  assert.ok(!/sadelestir|canliBicim/.test(['showCard', 'anlikYanit', 'matchPool', 'yerelPanel', 'eksikMaddeleriTamamla', 'kilitle'].map((f) => extractFn(appSrc, f)).join('')), 'sabit metin yolu süzgeçten geçmez'); assert.ok(/KON\.sadelestir\(job\.text\)/.test(extractFn(appSrc, 'runAnswerJob')) && /job\.isEn/.test(extractFn(appSrc, 'canliBicim'))); assert.ok(/use contractions/.test(KIM30.istem(null, true)) && !/use contractions/.test(KIM30.istem(null)));
  const t = (s) => KIM30.temizle(s, null, { soru: 'Tell me about your work', isEn: true }); ["I haven't prepared TURKSTAT reports.", "I haven't started my CPA internship.", "I didn't handle payroll for all clients."].forEach((s) => assert.deepStrictEqual(t(s), { metin: s, ihlaller: [] }, s)); assert.deepStrictEqual(t("I've prepared TURKSTAT reports. I did closing.").ihlaller, ['bildirim']); assert.ok(/have not used/.test(KIM30.temizle("I've used Mikro for a year.", null, { soru: 'Have you used Mikro?', isEn: true }).metin));
});
test('R38-4: telaffuz şeridi yalnız cevapta geçen terimler, en çok 4, sırasıyla; cevap metnine karışmaz', () => {
  const f = (s) => KON38.telaffuz(s).map((x) => x.terim); assert.deepStrictEqual(f('I book accruals after the bank reconciliation.'), ['accrual', 'reconciliation']); assert.deepStrictEqual(f('I used SAP.'), []); assert.deepStrictEqual(f('Two subsidiaries and inventories.'), ['subsidiary', 'inventory']); assert.strictEqual(f('reconciliation accrual statutory liquidation withholding payable').length, 4); assert.strictEqual(KON38.telaffuz('Withholding Tax')[0].okunus, 'vitholding'); assert.deepStrictEqual(f('unpayables'), []);
  const e = extractFn(appSrc, 'telaffuzEkle'); assert.ok(/insertAdjacentElement\('afterend', el\)/.test(e) && /el\.textContent = `Telaffuz: /.test(e) && !/pushHistory|entry|dataset/.test(e));
});
test('R38-5: davranışsal İngilizce soru 3 satır STAR ister; olay uydurulmaz; panelde çoklu soru önceliklidir; hazır cevaplar korunur', () => {
  ['Tell me about a time you made a mistake.', 'Describe a situation where you had a tight deadline.', 'How did you handle a tight deadline?', 'How do you deal with a difficult client?', 'How do you work under pressure?', 'Have you ever made a mistake in a tax return?', 'Give me an example of how you solved a problem.'].forEach((q) => { assert.ok(KON38.davranissal(q), q); assert.strictEqual(HZ36.forQuestion(q, 'NAZALI'), null, q); assert.strictEqual(EN36(q), null, q); }); ['Tell me about yourself', 'Tell me about your experience at KPMG', 'How do you handle VAT 2?', 'How do you manage multiple clients and deadlines at the same time?', 'What is a tax cross-check?'].forEach((q) => assert.ok(!KON38.davranissal(q), q)); assert.strictEqual(N36('How do you manage multiple clients and deadlines at the same time?'), 'multi'); assert.strictEqual(N36('How do you prioritize your work?'), 'multi');
  const p = panel37({ kon: true }); const j = is37('Tell me about a time you made a mistake.'); const b = p.govde(j); assert.ok(j.star3 && j.cfg.badge === 'STAR' && /EXACTLY three lines/.test(b.user) && /Situation: \.\.\.\nAction: \.\.\.\nResult: \.\.\./.test(b.user) && /do NOT invent an event/.test(b.user) && /gerçek örneğini söyle/.test(j.deneyimNot)); const c = is37('Tell me about a time you made a mistake. Also, are you currently doing your SMMM internship?'); const d = p.govde(c); assert.ok(!c.star3 && c.sorular.length === 2 && /asked 2 separate questions/.test(d.user) && !/EXACTLY three lines/.test(d.user)); assert.ok(!p.govde(is37('Bana bir hatanızı anlatır mısınız?', false)).user.includes('EXACTLY three'));
  assert.strictEqual(KON38.starDuzelt('Situation: A one. Action: B two. Result: C three.'), 'Situation: A one.\nAction: B two.\nResult: C three.'); assert.strictEqual(KON38.starDuzelt('Plain answer.'), 'Plain answer.'); assert.deepStrictEqual(KON38.parcala('Action: I used SAP.', new Set()).map((x) => x.tur), ['etiket', 'metin']);
});

console.log('\nR39: görüşme öncesi denetim — Deepgram/Gemini dayanıklılığı, kişisel gerçekler, STAR örnekleri, mevzuat');
// Sahte zaman + sahte WebSocket ile gerçek bağlantı kodu
function dg39(davran) {
  const zam = []; let no = 0; let simdi = 1e6; const acilan = []; const uyarilar = [];
  class WS { constructor(url) { this.url = url; this.readyState = 0; this.bufferedAmount = 0; acilan.push(this); this.sonuc = davran(url, acilan.length); if (this.sonuc !== 'asili') sT(() => { if (this.kapandi) return; if (this.sonuc === 'ac') { this.readyState = 1; this.onopen && this.onopen(); } else this.kapat(); }, 1); } kapat() { if (this.kapandi) return; this.kapandi = true; this.readyState = 3; this.onclose && this.onclose({}); } close() { sT(() => this.kapat(), 1); } send() {} }
  WS.OPEN = 1; WS.CONNECTING = 0;
  const sT = (f, ms) => { zam.push({ id: ++no, t: simdi + ms, f }); return no; }; const cT = (id) => { const i = zam.findIndex((x) => x.id === id); if (i >= 0) zam.splice(i, 1); };
  const kod = ['buildDeepgramUrl', 'scheduleReconnect', 'teardownChannel', 'dgYedekSifirla', 'soketNabzi', 'connectChannel', 'handleSocketMessage'].map((f) => extractFn(appSrc, f)).join('\n');
  const sabit = ['DG_ACILIS_MS', 'DG_SESSIZ_MS', 'DG_BIRIKME_BAYT', 'agSorunu'].map((k) => appSrc.match(new RegExp(`^const ${k} = .*$`, 'm'))[0]).join('\n');
  const g = new Function('WebSocket', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'console', 'uyarilar', `
    let isListening = true, keytermsBroken = false, diarizeBroken = false, diarizeEski = false, kisaKapanis = 0, fluxBroken = false, fluxV15Broken = false, multiBroken = false, langHintsBroken = false, slowRetryToastShown = false, fluxWarnShown = false, multiWarnShown = false, keytermWarnShown = false;
    const dgAcilan = new Set(); const channelHandles = {}; const pipelines = { interviewer: { kind: 'pcm', closed: false, stream: { active: true }, ring: [] } }; const audioStats = { interviewer: { lastSoundAt: 0 } }; const navigator = { onLine: true }; const langSelect = { value: 'trauto' }; const RECONNECT_DELAYS = [300, 800, 1500, 3000, 5000], SLOW_RETRY_MS = 6000, PCM_SAMPLE_RATE = 16000; const NLP = { speakerText: () => '' }; const KIM = null; const autoMode = false;
    const store = { get: () => 'k' }; const getPace = () => ({ endpointing: 300, utteranceEndMs: 1000 }); const sttLang = () => (multiBroken ? 'tr' : 'multi'); const sttLangHints = () => (langHintsBroken ? [] : ['tr', 'en']); const getKeyterms = () => ['SAP']; const useFluxFor = () => false; const refreshConnStatus = () => {}; const showToast = (m) => uyarilar.push(m); const flushPipelineRing = () => {}; const buildFluxUrl = () => ''; const handleInterviewerResult = () => {}; const handleCandidateResult = () => {};
    ${sabit}\n${kod}
    return { connectChannel, soketNabzi, channelHandles, audioStats, bayrak: () => ({ keytermsBroken, diarizeBroken, diarizeEski, langHintsBroken, multiBroken }), cevrimdisi: (v) => { navigator.onLine = !v; } };`)(WS, sT, cT, () => 0, () => {}, { now: () => simdi }, { warn() {}, info() {}, error() {}, log() {} }, uyarilar);
  const ilerle = (ms) => { const son = simdi + ms; for (let k = 0; k < 5000; k++) { zam.sort((a, b) => a.t - b.t || a.id - b.id); if (!zam.length || zam[0].t > son) break; const x = zam.shift(); simdi = x.t; x.f(); } simdi = son; };
  return { ...g, ilerle, acilan, uyarilar, son: () => acilan[acilan.length - 1], simdi: () => simdi };
}
test('R39-1: diarize_model reddedilirse önce diarize=true, o da olmazsa etiketsiz; dil ve terimler korunur', () => {
  let d = dg39((u) => (/diarize_model/.test(u) ? 'ret' : 'ac')); d.connectChannel('interviewer', 'k'); d.ilerle(1000); assert.ok(d.acilan.length === 2 && /[&]diarize=true/.test(d.son().url) && d.channelHandles.interviewer.state === 'open');
  d = dg39((u) => (/diarize/.test(u) ? 'ret' : 'ac')); d.connectChannel('interviewer', 'k'); d.ilerle(1000); assert.ok(d.acilan.length === 3 && !/diarize/.test(d.son().url) && /language=multi/.test(d.son().url) && /language_hint=en/.test(d.son().url) && /keyterm=SAP/.test(d.son().url)); assert.deepStrictEqual(d.bayrak(), { keytermsBroken: false, diarizeBroken: true, diarizeEski: true, langHintsBroken: false, multiBroken: false });
});
test('R39-2: görüşme ortasında ağ kopması özellik kapatmaz: aynı ayarla yeniden bağlanır, çok dilli model Türkçeye düşmez', () => {
  let ag = true; const d = dg39(() => (ag ? 'ac' : 'ret')); d.connectChannel('interviewer', 'k'); d.ilerle(60000); const ilk = d.son().url; ag = false; d.son().kapat(); d.ilerle(20000); assert.ok(d.acilan.length > 4, 'denemeler sürer'); ag = true; d.ilerle(8000); assert.strictEqual(d.channelHandles.interviewer.state, 'open'); assert.strictEqual(d.son().url, ilk); assert.ok(Object.values(d.bayrak()).every((x) => x === false), JSON.stringify(d.bayrak()));
  // Baştan ağ yoksa (tarayıcı "çevrimiçi" sanıyor) yedekler tükenince tam ayara dönülür
  let ag2 = false; const e = dg39(() => (ag2 ? 'ac' : 'ret')); e.connectChannel('interviewer', 'k'); e.ilerle(2000); ag2 = true; e.ilerle(20000); assert.ok(e.channelHandles.interviewer.state === 'open' && /language=multi/.test(e.son().url) && /keyterm=/.test(e.son().url), e.son().url);
});
test('R39-3: asılı kalan bağlantı 8 sn sonra yenilenir; açılıp hemen kapanan ayrımda etiketsiz devam; yarı açık soket nabızla yenilenir', () => {
  let d = dg39((u, i) => (i === 1 ? 'asili' : 'ac')); d.connectChannel('interviewer', 'k'); d.ilerle(7000); assert.strictEqual(d.acilan.length, 1); d.ilerle(3000); assert.ok(d.acilan.length === 2 && d.channelHandles.interviewer.state === 'open' && /diarize_model/.test(d.son().url));
  d = dg39(() => 'ac'); d.connectChannel('interviewer', 'k'); d.ilerle(100); for (let i = 0; i < 2; i++) { d.son().kapat(); d.ilerle(1500); } assert.ok(!/diarize/.test(d.son().url), d.son().url);
  d = dg39(() => 'ac'); d.connectChannel('interviewer', 'k'); d.ilerle(100); const n = () => { d.audioStats.interviewer.lastSoundAt = d.simdi(); d.soketNabzi(d.simdi()); d.ilerle(500); return d.acilan.length; }; d.ilerle(20000); assert.strictEqual(n(), 1); d.ilerle(12000); assert.strictEqual(n(), 2, '30 sn mesaj yok, ses var'); d.ilerle(6000); d.son().bufferedAmount = 200000; assert.strictEqual(n(), 3, 'ses birikiyor'); d.ilerle(40000); d.audioStats.interviewer.lastSoundAt = 0; d.soketNabzi(d.simdi()); d.ilerle(500); assert.strictEqual(d.acilan.length, 3, 'sessizlikte dokunulmaz');
  assert.ok(/soketNabzi\(now\)/.test(appSrc) && /handle\.sonMesajAt = Date\.now\(\);/.test(extractFn(appSrc, 'handleSocketMessage'))); ['startListening', 'restartSocketsOnly'].forEach((f) => assert.ok(/diarizeEski = false;[\s\S]*dgAcilan\.clear\(\);/.test(extractFn(appSrc, f)), f));
});
test('R39-4: Gemini: akış ortasında susarsa beklemeden kesilir; hata/zaman aşımında kilitli cevap; kart sayısı sınırlı; ana süreç göndermede çökmez', async () => {
  const run = new Function('modelChain', 'abortError', 'delay', 'hasSearchTool', 'geminiRequest', 'streamGeminiSSE', 'modelCooldownUntil', 'groundingOff', 'thinkingObserved', 'RETRYABLE_STATUS', 'FIRST_TOKEN_TIMEOUT_MS', 'setTimeout', `${extractFnObjParams(appSrc, 'streamWithFallback')} return streamWithFallback;`)(() => ['a', 'b'], () => Object.assign(new Error('Aborted'), { name: 'AbortError' }), async () => {}, () => false, async () => ({ ok: true }), (res, on, sig) => new Promise((_, ret) => { on('I prepare VAT 2.'); sig.addEventListener('abort', () => ret(Object.assign(new Error('Aborted'), { name: 'AbortError' }))); }), {}, {}, {}, new Set(), 6500, (f, ms) => setTimeout(f, ms / 100));
  const p = []; const bas = Date.now(); await assert.rejects(() => run({ body: {}, signal: new AbortController().signal, onChunk: (c) => { p.push(c); return false; } }), /yarıda kesildi/); assert.ok(p.length === 1 && Date.now() - bas < 1500);
  const y = new Function('KON', 'yerelCevap', `${extractFn(appSrc, 'yerelTek')} return yerelTek;`)(KON38, (q) => ({ cevap: `K:${q}` })); assert.ok(/^Situation: At Crowe/.test(y({ star3: true, q: 'Tell me about a time you had a tight deadline', isEn: true }))); assert.strictEqual(y({ q: 'x', isEn: true }), 'K:x'); assert.ok(/fb = yerelTek\(job\)/.test(extractFn(appSrc, 'presentJob')));
assert.ok(/trimDomCards\(\)/.test(extractFn(appSrc, 'prepareAnswerContainer')) && /MAX_HISTORY/.test(extractFn(appSrc, 'pushHistory')), 'kart ve hafıza sınırlı');
  const ana = fs.readFileSync(path.join(__dirname, '..', 'index.js'), 'utf8'); assert.ok(/try \{ if \(!sender\.isDestroyed\(\)\) sender\.send\('llm-event'/.test(ana) && /process\.on\('unhandledRejection'/.test(ana));
});
test('R39-5: kişisel gerçekler: ücret, seyahat, askerlik, eğitim, işyeri süresi, e-Defter tek doğruyla; model sapması düzeltilir', () => {
  const y = (q, en = true) => (KIM30.yanit(q, null, { isEn: en }) || {}).cevap || ''; assert.ok(/50 to 55 thousand liras net[\s\S]*65 thousand liras gross/.test(y('What is your salary expectation?')) && /50-55 bin TL[\s\S]*65 bin TL/.test(y('Maaş beklentiniz nedir?', false))); assert.ok(/no travel restrictions/.test(y('Do you have any travel restrictions?')) && /Seyahat engelim yok/.test(y('Seyahat engeliniz var mı?', false))); assert.strictEqual(y('What is your military status?'), 'I am exempt from military service.'); assert.ok(/Anadolu University/.test(y('What did you study?')));
  assert.ok(/one year/.test(y('How long did you work at Crowe?')) && /one and a half years/.test(y('How long did you work at Satguru?')) && /one and a half years/.test(y('How long did you work at KPMG?')) && /KPMG payroll/.test(y('Did you work at Borusan?'))); assert.ok(/supported/.test(y('Have you prepared e-Ledger?')) && /destek verdim/.test(y('e-Defter hazırladınız mı?', false))); assert.strictEqual(KIM30.yanit('How do you prepare the e-Ledger?', null, { isEn: true }), null); assert.strictEqual(KIM30.yanit('How do you record travel expenses?', null, { isEn: true }), null);
  const t = (s, en = true) => KIM30.temizle(s, null, { soru: 'x', isEn: en }); assert.ok(/50 to 55/.test(t('My salary expectation is 70,000 TL net.').metin) && t('I expect 50 to 55 thousand liras net.').ihlaller.length === 0); assert.ok(/supported/.test(t('I prepared the e-Ledger files every month.').metin) && t('I supported the e-Ledger process.').ihlaller.length === 0); assert.ok(/50-55/.test(t('Maaş beklentim net 60.000 TL.', false).metin));
  assert.ok(/Seyahat engeli yok/.test(KIM30.profil({ ek: '', surum: '10' }).ek) && KIM30.profil({ ek: '', surum: KIM30.SURUM }).ek === '' && KIM30.profil({ ek: 'Ehliyet B', surum: '10' }).ek === 'Ehliyet B'); assert.ok(/50-55/.test(KIM30.yanit('Maaş beklentiniz nedir?', { ek: 'Ehliyet B', surum: '10' }).cevap) && /60-70/.test(KIM30.yanit('Maaş beklentiniz nedir?', { ek: 'Maaş beklentisi net 60-70 bin TL', surum: KIM30.SURUM }).cevap)); assert.ok(KIM30.istem(null).length < 4100);
  // Hazır cevap ve Prova kartlarının tamamı kilitten ihlalsiz geçer
  [...HZ36.NAZALI, ...HZ36.NAZALI_EK, ...HZ36.FIBA, ...HZ36.LIST].forEach((g) => { [[g.cevap, !!g.en], [g.cevapTr, false]].filter((x) => x[0]).forEach(([c, en]) => { const r = KIM30.temizle(c, null, { soru: g.q || '', isEn: en, teknik: true }).ihlaller.filter((i) => !(g.en && i === 'ingilizce') && !(g.konu === 'NAZALI Hazırlığı (EN)' && i === 'ingilizce')); assert.deepStrictEqual(r, [], `${g.id}: ${r}`); }); }); KIM30.GECMIS.forEach((g) => { assert.deepStrictEqual(KIM30.temizle(g.cevap, null, { soru: g.q }).ihlaller, [], g.id); assert.deepStrictEqual(KIM30.temizle(g.cevapEn, null, { soru: g.q, isEn: true }).ihlaller, [], g.id); });
});
test('R39-8: köprü: "did you / have you" sorusunda teknik terim geçse de deneyim cümlesi', () => { assert.strictEqual(KON38.kopru('And did you prepare VAT 2 there?', { isTech: true }), 'Sure—in my previous role...'); assert.strictEqual(KON38.kopru('How did you handle VAT 2?', { isTech: true }), 'Good question—in my daily routine...'); });
test('R39-6: STAR: iki gerçek örnek bağlama girer, boş uyarı kalmaz; kilitten geçer; yönetici uyuşmazlığında örnek uydurulmaz', () => {
  const o = (q) => (KON38.starOrnek(q) || {}).id; ['Tell me about a time you had a tight deadline.', 'How do you work under pressure?', 'How do you deal with a difficult client?', 'Baskı altında çalıştığınız bir durumu anlatır mısınız?'].forEach((q) => assert.strictEqual(o(q), 'takvim', q)); ['Tell me about a time you made a mistake.', 'Describe a difficult situation at work.', 'Give me an example of how you solved a problem.', 'Yaptığınız bir hatadan bahseder misiniz?'].forEach((q) => assert.strictEqual(o(q), 'mutabakat', q)); assert.strictEqual(o('Tell me about a conflict with a colleague.'), 'uyusmazlik'); assert.strictEqual(o('Tell me about a disagreement with your manager.'), undefined); assert.strictEqual(o('What is VAT 2?'), undefined);
  KON38.ORNEK.forEach((x) => { const s = x.en.split('\n'); assert.strictEqual(s.length, 3); s.forEach((c, i) => { assert.ok(c.startsWith(['Situation: ', 'Action: ', 'Result: '][i])); assert.ok(c.split(/\s+/).length - 1 <= 15, c); }); assert.deepStrictEqual(KIM30.temizle(x.en, null, { soru: 'x', isEn: true }).ihlaller, []); assert.deepStrictEqual(KIM30.temizle(x.tr, null, { soru: 'x' }).ihlaller, []); });
  const f = new Function('getStarStories', 'KONUSMA', '_NLP', 'STAR_PLACEHOLDER_RE', 'STAR_MAX_CHARS', `${extractFn(fs.readFileSync(path.join(__dirname, '..', 'renderer', 'ozellikler.js'), 'utf8'), 'pickStarStory')} return pickStarStory;`); const p = f(() => [], KON38, NLP36, /x{9}/g, 600); assert.ok(/At Crowe, I had seven clients/.test(p('Tell me about a time you had a tight deadline.')) && /SAP FI ve MM/.test(p('Yaptığınız bir hatadan bahseder misiniz?'))); assert.strictEqual(p('KPMG\'de ne iş yaptınız?'), ''); assert.ok(/^Kendi/.test(f(() => ['Kendi hikâyem: tight deadline sırasında kapanış yaptım'], KON38, NLP36, /x{9}/g, 600)('Tell me about a tight deadline'))); assert.ok(/story \? 'Do not add any other event/.test(extractFn(appSrc, 'buildAnswerBody')));
});
test('R39-9: uyuşmazlık STAR örneği: ekip / müşteri / departman uyarlaması, 15 kelime sınırı, teyit notu ve telaffuz', () => {
  const U = KON38.UYUSMAZLIK; [['Tell me about a conflict with a colleague.', U.ekip], ['How do you handle disagreements in a team?', U.ekip], ['Have you ever disagreed with a teammate?', U.ekip], ['Describe a disagreement with a client.', U.musteri], ['Tell me about a conflict with another department.', U.departman], ['Ekip arkadaşınızla anlaşmazlık yaşadığınız bir durumu anlatır mısınız?', U.ekip]].forEach(([q, x]) => assert.strictEqual(KON38.starOrnek(q), x, q)); assert.strictEqual(KON38.starOrnek('How do you deal with a difficult client?').id, 'takvim'); ['How do you handle disagreements in a team?', 'Have you ever disagreed with a teammate?', 'Describe a disagreement with a client.', 'Give me an example of a conflict with another department.'].forEach((q) => assert.ok(KON38.davranissal(q), q));
  Object.values(U).forEach((x) => { assert.ok(x.teyit); const s = x.en.split('\n'); assert.strictEqual(s.length, 3); s.forEach((c) => assert.ok(c.split(/\s+/).length - 1 <= 15, c)); assert.deepStrictEqual(KIM30.temizle(x.en, null, { soru: 'x', isEn: true }).ihlaller, []); assert.deepStrictEqual(KIM30.temizle(x.tr, null, { soru: 'x' }).ihlaller, []); assert.ok(!/KPMG|Crowe|Borusan|Satguru/.test(x.en + x.tr)); }); assert.ok(/a client and I[\s\S]*late invoices/.test(U.musteri.en)); assert.deepStrictEqual(KON38.telaffuz(U.ekip.en).map((x) => x.okunus), ['prayorıtayz', 'rekınsilieyşın']); assert.ok(/o\.teyit && story ===/.test(extractFn(appSrc, 'buildAnswerBody')));
});
test('R39-10: vurgulu telaffuz: 22 terim kartta ve şeritte; şerit yine en çok 4 terim', () => {
  assert.ok(KON38.OKUNUS.every((x) => x[2] && (x[0] === 'debt' || /[A-ZÇĞİÖŞÜ]{2}/.test(x[2])))); const v = (s) => KON38.telaffuz(s).map((x) => x.vurgulu); assert.deepStrictEqual(v('I review the trial balance and post accruals. The journal entries and the receipt match.'), ['TRA-yıl BE-lıns', 'e-KRU-ıl', 'CÖR-nıl ENT-ri', 'ri-SİİT']); assert.deepStrictEqual(v('Reverse charge VAT and the e-Ledger'), ['ri-VÖRS çarc', 'LE-cır']); assert.ok(/x\.vurgulu/.test(extractFn(appSrc, 'telaffuzEkle')));
  const h = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8'); const k = h.slice(h.indexOf('id="telaffuzKarti"'), h.indexOf('</details>', h.indexOf('id="telaffuzKarti"'))); assert.strictEqual((k.match(/<tr>/g) || []).length, 22); assert.ok(!/onclick|<script/.test(k)); const duzK = k.replace(/<\/?b>/g, ''); ['re-kın-si-li-EY-şın', 'vit-HOL-ding teks', 'sıb-SİD-ye-ri', 'i-LE-cır', 'MOR-gıc'].forEach((x) => assert.ok(duzK.includes(x), x));
});
test('R39-11: üç NAZALI prova cevabı: soru eşleşmesi, dil sınırı, kilit, Prova ölçütü; diğer hazır cevaplar yerinde', () => {
  assert.strictEqual(HZ36.NAZALI_PROVA.length, 3); HZ36.NAZALI_PROVA.forEach((g) => { [[g.cevap, true], [g.cevapTr, false]].forEach(([c, en]) => { assert.deepStrictEqual(KIM30.uzunCumle(c), [], g.id); assert.ok(c.split(/\s+/).length <= 85, g.id); const r = KIM30.temizle(c, null, { soru: g.q, isEn: en }); assert.deepStrictEqual(r.ihlaller, [], `${g.id} ${r.ihlaller}`); Object.entries(g.must).forEach(([ad, re]) => assert.ok(re.test(c), `${g.id} ${en}: ${ad}`)); }); assert.strictEqual(HZ36.forQuestion(g.q, 'NAZALI').id, g.id); assert.strictEqual(HZ36.forQuestion(g.q, 'Fiba'), null); });
  [['Can you walk me through your month-end closing routine, especially how you review the trial balance, post accruals, and finish reconciliations before statutory deadlines?', 'kapanis'], ['Ay sonu kapanış rutininizi anlatır mısınız?', 'kapanis'], ['How do you ensure tax compliance for reverse-charge VAT, withholding tax, and provisional tax?', 'uyum'], ['In outsourcing, you worked with subsidiaries and multiple clients. Did you handle inventory counts, Trade Registry setups, or liquidation processes?', 'grup'], ['Can you describe your monthly accounting and tax routine?', 'routine'], ['Do you have experience with payroll, SSI and public authorities?', 'payroll'], ['How do you manage multiple clients and deadlines at the same time?', 'multi']].forEach(([q, id]) => assert.strictEqual(N36(q), id, q)); ['What is reverse-charge VAT?', 'What is Withholding Tax and when do you file it?', 'Tell me about a time you made a mistake in a month-end close'].forEach((q) => assert.strictEqual(HZ36.forQuestion(q, 'NAZALI'), null, q));
  assert.strictEqual(NLP36.splitQuestions('Can you walk me through your month-end closing routine, especially how you review the trial balance, post accruals, and finish reconciliations before statutory deadlines?').length, 1); assert.strictEqual(NLP36.splitQuestions('Can you walk me through your month-end closing routine, and why did you leave KPMG?').length, 2);
  assert.ok(/NAZALI_PROVA/.test(fs.readFileSync(path.join(__dirname, '..', 'renderer', 'ozellikler.js'), 'utf8')));
});
test('R39-7: İngilizce mevzuat soruları doğru bloğa gider; deneyim sorusu gitmez; güncel oranlar ve terimler tutarlı', () => {
  const c = (q) => MUH.selectAccountingContext(q).map((x) => x.spec).join(','); [['What is VAT 1?', /^kdv1$/], ['When do you file VAT 2?', /^kdv2_tevkifat$/], ['What is the difference between VAT 1 and VAT 2?', /^kdv1,kdv2_tevkifat$/], ['How do you prepare VAT 2 at month-end?', /^kdv2_tevkifat$/], ['What is Withholding Tax and when do you file it?', /^bordro_muhsgk$/], ['When do you pay SSI premiums?', /^bordro_muhsgk$/], ['How do you handle Stamp Tax?', /damga/], ['What are the statutory deadlines?', /rutin_beyan/], ['What is foreign currency valuation?', /note:kur/], ['How do you calculate depreciation?', /amortisman/], ['What is the invoice limit?', /hadler/], ['What is the late payment interest rate?', /gecikme/], ['How do you close a month?', /^kapanis/], ['What is the company car depreciation limit?', /^binek/]].forEach(([q, re]) => { assert.ok(re.test(c(q)), `${q} → ${c(q)}`); assert.ok(MUH.isTechnicalQuestion(q), q); }); ['Have you prepared VAT 2 returns?', 'Tell me about yourself', 'What are your strengths?', 'Why do you want to work here?'].forEach((q) => assert.strictEqual(c(q), '', q));
  const m = MUH.blockFullText('vergi_uygulama'); assert.ok(/aylık %3,2/.test(m) && /yıllık %29/.test(m) && /12\.000 TL/.test(m) && /%27,83/.test(m) && /2027 tutarları Resmî Gazete/.test(m)); assert.ok(/reeskontta %36,75, avansta %37,75/.test(MUH.blockFullText('diger_hesap_vergiler'))); assert.ok(/TMS 29 ayrı kuraldır/.test(MUH.formatReference(MUH.selectAccountingContext('What is inflation accounting?')))); assert.ok(/Stamp Tax/.test(MUH.glossaryFor('Damga')) && /Uniform Chart of Accounts/.test(MUH.glossaryFor('Tek Düzen Hesap Planı')) && /trial balance/.test(MUH.glossaryFor('mizan')));
});

console.log('\nR40: 25.12.2026 gerçek NAZALI görüşmesi — kavram tetikleme, STT, enerji/reel sektör sızıntısı, uydurma kilidi');
const KV40 = require('../renderer/kavram.js');
const sirkette = (ad, f, ilan = '') => { KIM30.setBaglam(() => ({ ad, ilan })); try { return f(); } finally { KIM30.setBaglam(() => ({ ad: '', ilan: '' })); } };
test('R40-1: "Örtülü sermaye ve FGK deyince ne çağrıştırıyor?": kısa ve kalıpsız kavram soruları yakalanır; anlatım cümlesi yakalanmaz', () => {
  const q = 'Örtülü sermaye ve FGK deyince ne çağrıştırıyor?'; const c = KV40.kisaCevap(q); assert.ok(NLP36.isRealQuestion(q) && /3 katını/.test(c.cevap) && /%10'u KKEG/.test(c.cevap)); assert.strictEqual(MUH.selectAccountingContext(q).length, 2);
  ['FGK deyince aklına ne geliyor', 'Peki Ar-Ge istisnası?', 'peki ar ge istisnası', 'örtülü sermaye', 'transfer fiyatlandırması', 'İndirim ve istisnalar tarafında ne biliyorsun?', 'Kur değerlemesini nasıl yapıyorsun?'].forEach((s) => { assert.ok(NLP36.isRealQuestion(s) && !NLP36.isIncompleteUtterance(s), s); assert.ok(KV40.kisaCevap(s), s); assert.ok(MUH.selectAccountingContext(s).length, s); }); assert.ok(NLP36.isRealQuestion('Bunu biraz açar mısın?'));
  ['Biz KDV danışmanlığı veriyoruz', 'Bordro hizmeti de veriyoruz', 'Örtülü sermaye konusunda müşterilerimize destek oluyoruz', 'Tamam', 'Transfer fiyatlandırması ekibimiz var'].forEach((s) => assert.ok(!NLP36.isRealQuestion(s), s)); ['KDV 2 kaydını örnekle anlat', 'Adat faizi oranı kaç?', 'KPMG\'de transfer fiyatlandırması yaptınız mı?', 'What is VAT 2?'].forEach((s) => assert.strictEqual(KV40.kisaCevap(s), null, s));
});
test('R40-2: her kavramın cevabı 2-4 kısa cümledir, bilgi tabanında karşılığı vardır, kilitten değişmeden geçer', () => {
  assert.ok(KV40.LISTE.length >= 17); KV40.LISTE.forEach((x) => { [x.cevap, x.kisa].forEach((c) => { const n = KIM30.cumleler(c).filter((s) => s.trim()).length; assert.ok(n >= 2 && n <= 4, `${x.id} ${n}`); assert.deepStrictEqual(KIM30.uzunCumle(c), [], x.id); assert.strictEqual(sirkette('Nazalı', () => KIM30.temizle(c, null, { soru: x.ara }).metin), c, x.id); }); assert.ok(MUH.selectAccountingContext(x.ara).length, x.id); assert.ok(KV40.kavramlar(x.ara).some((y) => y.id === x.id), x.id); });
  const g = (id) => KV40.LISTE.find((x) => x.id === id).cevap; [['supheli', /dava ya da icra[\s\S]*128[\s\S]*654 borç, 129/], ['kkeg', /689[\s\S]*950 ve 951/], ['adat', /131[\s\S]*331/], ['kur', /646[\s\S]*656/], ['muhsgk', /335[\s\S]*360[\s\S]*361/], ['gecici', /193[\s\S]*371/], ['karsilik', /691 borç, 370/], ['enflasyon', /TMS 29 ayrı/], ['indirim', /beş yıl/]].forEach(([id, re]) => assert.ok(re.test(g(id)), id));
});
test('R40-3: "Peki Ar-Ge istisnası veya indirimler tarafında deneyimin var mı?": dürüst + teorik', () => {
  const c = KV40.kisaCevap('Peki Ar-Ge istisnası veya indirimler tarafında deneyimin var mı?').cevap; assert.ok(/fiilen çalışmadım ama mantığını biliyorum/.test(c) && /%100/.test(c) && /iştirak kazancı/.test(c) && !/deneyimim var|tecrübeliyim/.test(c));
});
test('R40-4: ses tanıma düzeltmeleri; "kural" ve "bodrum" yalnız bağlamında', () => {
  const s = (x) => KIM30.sttDuzelt(x); [['Hiç poduro yaptın mı?', 'Hiç bordro yaptın mı?'], ['bazılarında sadece bodrum', 'bazılarında sadece bordro'], ['f g k nedir', 'FGK (Finansman Gider Kısıtlaması) nedir'], ['fegeke nedir', 'FGK (Finansman Gider Kısıtlaması) nedir'], ['kekeg nedir', 'KKEG nedir'], ['k k e g nedir', 'KKEG nedir'], ['indirim ve istihsan', 'indirim ve istisna'], ['Kural firmasında perakende', 'Crowe firmasında perakende'], ["Kural'da bir müşterim", "Crowe'da bir müşterim"], ['hangi muhasebe problemini kullandınız', 'hangi muhasebe programını kullandınız']].forEach(([a, b]) => assert.strictEqual(s(a), b)); ['Muhasebenin temel kuralı nedir?', 'Bu kural değişti mi?', 'Bodrumda otel müşteriniz var mıydı?', 'Bodrum şubesi', 'Bir problem yaşadınız mı?', 'FGK nedir?'].forEach((x) => assert.strictEqual(s(x), x));
  const q = s('Hiç poduro yaptın mı?'); const h = HZ36.forQuestion(q, 'Nazalı'); assert.ok(h.id === 'hazir:nazali_payroll' && /Crowe'da bir müşteri/.test(h.cevapTr) && !/kpmg|borusan/i.test(h.cevapTr));
});
test('R40-5: bordro kilidi: KPMG/Borusan bordrosu yazılamaz; istihdam cümlesi ve Crowe bordrosu serbest', () => sirkette('Nazalı', () => {
  const t = (s, en) => KIM30.temizle(s, null, { soru: 'Hiç bordro yaptın mı?', isEn: !!en }); ["KPMG'de Borusan grubunda bordro süreçlerine destek verdim.", 'Ayrıca KPMG bünyesinde Borusan grubuna hizmet verirken de bordro süreçlerine destek verdim.', 'Sadece bordro değil; fatura ve beyanname süreçlerinin tamamını yaptım.'].forEach((s) => assert.deepStrictEqual(t(s).ihlaller, ['bordro'], s)); assert.deepStrictEqual(t('I handled the payroll for Borusan at KPMG.', true).ihlaller, ['bordro']); ["Bordrom KPMG'deydi, Borusan grubuna hizmet verdim.", "Crowe'da bir perakende müşterisinin bordrosunu yaptım."].forEach((s) => assert.deepStrictEqual(t(s), { metin: s, ihlaller: [] }, s)); assert.deepStrictEqual(t('I was on KPMG payroll, serving Borusan Holding.', true).ihlaller, []);
  assert.ok(/Bordro\/SGK YALNIZ Crowe'da/.test(KIM30.istem(null)) && /never at KPMG\/Borusan/.test(KIM30.istem(null, true)) && KIM30.istem(null).length < 4100);
}));
test('R40-6: kariyer hedefi şirket tipine göre: NAZALI\'de "reel sektör istiyorum" denmez; reel sektörde şirket içi odağı', () => {
  const Q = ['Tekrar reel sektöre dönüş düşünüyor musunuz yoksa danışmanlık tarafında mı kalmak istiyorsunuz?', 'Danışmanlık mı reel sektör mü?', 'Anladım, peki şirketler mi yoksa reel sektör tarafında mı?']; const y = (q, en) => (KIM30.yanit(q, null, { isEn: !!en }) || {}).cevap || ''; ['Nazalı', 'NAZALI', 'KPMG', 'Crowe', 'Deloitte', 'Ak Mali Müşavirlik'].forEach((ad) => sirkette(ad, () => { assert.strictEqual(KIM30.sirketTuru(), 'danisman', ad); Q.forEach((q) => assert.ok(/Danışmanlık ve dış kaynak tarafında kalmak istiyorum/.test(y(q)) && !/reel sektör/i.test(y(q)), q)); assert.ok(/stay in outsourcing/.test(y('Do you prefer consulting or industry?', true))); const r = KIM30.temizle('Evet, kariyerime reel sektörde devam etmek istiyorum. Danışmanlık yerine şirketin mutfağında olmayı hedefliyorum.', null, { soru: Q[0] }); assert.ok(r.ihlaller.includes('kariyer') && !/reel sektör|mutfağ/i.test(r.metin) && /dış kaynak/.test(r.metin)); assert.ok(/"Reel sektör istiyorum" DEME/.test(KIM30.istem(null))); }));
  sirkette('Fiba Yenilenebilir Enerji', () => { assert.strictEqual(KIM30.sirketTuru(), 'reel'); assert.ok(/uçtan uca muhasebe/.test(y(Q[0]))); }); assert.strictEqual(KIM30.yanit(Q[0], null), null, 'şirket seçilmediyse hüküm yok'); assert.strictEqual(sirkette('Nazalı', () => KIM30.yanit('Danışmanlık faturasında KDV tevkifatı var mı yoksa yok mu?', null)), null);
});
test('R40-7: NAZALI ve genel görüşmede EPİAŞ, YEKDEM, Borusan EnBW hiçbir cevapta, istemde, CV\'de ve Prova kartında yok; enerji şirketinde duruyor', () => {
  const RE = /enbw|ep[iİ]a[şs]|yekdem/i; ['Nazalı', '', 'Migros'].forEach((ad) => sirkette(ad, () => { const eski = { surum: '11', isler: KIM30.ENERJI.isler, detay: KIM30.ENERJI.detay }; const l = [KIM30.istem(null), KIM30.istem(null, true), KIM30.istem(eski), KIM30.istem(eski, true), KIM30.istem(null, false, { kisa: true }), ...KIM30.provaGecmis().flatMap((x) => [x.q, x.cevap, x.cevapEn]), ...[...HZ36.NAZALI, ...HZ36.NAZALI_EK, ...HZ36.NAZALI_PROVA].flatMap((x) => [x.cevap, x.cevapTr]), KIM30.cvTemizle('4 yıl muhasebe: KPMG (SAP FI/MM; Borusan EnBW Enerji dahil: EPİAŞ, YEKDEM), Crowe.', null), ...["Borusan'da ne iş yaptınız?", 'Enerji sektöründe deneyiminiz var mı?', 'EPİAŞ kaydı yaptınız mı?'].map((q) => KIM30.yanit(q).cevap)]; l.forEach((x) => assert.ok(!RE.test(x), `${ad}: ${String(x).slice(0, 90)}`)); assert.strictEqual(KIM30.temizle("KPMG üzerinden Borusan EnBW Enerji'ye hizmet verdim. EPİAŞ ve YEKDEM kayıtlarını yaptım.", null, { soru: 'Son işiniz neydi?' }).metin, 'KPMG üzerinden Borusan grubuna hizmet verdim.'); assert.ok(/1,5 yıl/.test(KIM30.profil(eski).detay)); }));
  sirkette('Fiba Yenilenebilir Enerji', () => { assert.ok(RE.test(KIM30.istem(null)) && RE.test(KIM30.yanit("KPMG'de ne iş yaptınız?").cevap) && KIM30.istem(null).length < 4300); }); assert.ok(!RE.test(appSrc.match(/const DEFAULT_CV = .*/)[0])); assert.ok(sirkette('Nazalı', () => !KIM30.enerjiMi(), 'rüzgar enerjisi şirketi ilanı'), 'eski enerji ilanı NAZALI\'yi etkilemez'); assert.ok(/danisman \? String\(activeCompanyKey\)/.test(extractFn(appSrc, 'sektorKaynagi')));
});
test('R40-8: uydurma kilidi: ekip sayısı, yabancı ortaklı toplantı ve kayıt dışı olay', () => sirkette('Nazalı', () => {
  const t = (s, soru = 'x', en) => KIM30.temizle(s, null, { soru, isEn: !!en }); assert.strictEqual(t('Crowe bünyesinde yaklaşık on kişilik bir ekiptik. Yedi müşteriye baktım.', 'Kaç kişilik bir ekiptiniz burada?').metin, "Crowe'da yaklaşık elli kişiydik. Yedi müşteriye baktım."); assert.strictEqual(t("Yaklaşık on kişilik bir ekiptik. Yabancı ortaklı toplantılara katıldım. Reel sektörde çalışmak istiyorum. Kapanışı takvimle yürütürüm.", 'Yoğunluğa bakışınız nedir?').metin, 'Kapanışı takvimle yürütürüm.', 'sorulmayan bilgi eklenmez'); assert.deepStrictEqual(t("Yaklaşık 20-25 çalışanı vardı.").ihlaller, []); ["KPMG'de çalışırken yabancı ortaklı toplantılara katıldım.", 'Yazışmalarda İngilizceyi aktif olarak kullandım.', "KPMG'de yabancı ortaklı bir yapı vardı."].forEach((s) => assert.deepStrictEqual(t(s).ihlaller, ['yabanci'], s)); assert.deepStrictEqual(t('I joined meetings with foreign partners.', 'x', true).ihlaller, ['yabanci']);
  const o = t("İşler planlandığı gibi gitmezse yöneticime bilgi veririm. Crowe'da bir müşterimin stok sayım sonuçları mizanla uyuşmamıştı. Tüm faturaları tek tek kontrol ettim. Mizanı uyumlu hale getirdim."); assert.ok(o.ihlaller.includes('olay') && /^İşler planlandığı/.test(o.metin) && /cari mutabakatında bir fark/.test(o.metin) && !/stok sayım|tek tek/.test(o.metin)); assert.ok(t('One of my clients had a serious error in the VAT return.', 'x', true).ihlaller.includes('olay')); KON38.ORNEK.forEach((x) => assert.deepStrictEqual(t(x.tr).ihlaller, []));
  assert.ok(/elli kişiydik/.test(KIM30.yanit('Kaç kişilik bir ekiptiniz burada?').cevap) && /kendi rakamını/.test(KIM30.yanit('Kaç kişilik bir ekiptiniz burada?').uyari) && KIM30.yanit("KPMG'de kaç kişilik bir ekiptiniz?").konu === 'eksik'); const y = KIM30.yanit('Peki yabancı müşterilerle yaptığınız süreçler oldu mu?'); assert.ok(y.konu === 'yabanci' && /kendi gerçek örneğini/.test(y.uyari) && !/katıldım|toplant/.test(y.cevap)); assert.strictEqual(KON38.starOrnek('Somut bir örnek varsa paylaşabilir misiniz?').id, 'mutabakat'); assert.ok(!/Durum:|Eylem:|Sonuç:/.test(KON38.ornekMetni(KON38.ORNEK[0], false)));
}));
test('R40-9: önünde sohbet olan tanıtım sorusu tek parça sabit tanıtımı getirir; başka soru eklenirse getirmez', () => {
  const Q = ['Yapımızdan bahsettim. Sizleri dinlemek isteriz. Kendinizden, geçmiş kariyerinizden ve şu an neler yaptığınızdan bahsedebilir misiniz?', 'Yapımızdan bu şekilde bahsedebilirim genel itibariyle. Sizleri dinlemek isteriz. Siz neler yaptınız? Kendinizden geçmiş kariyerinizden ve şu anda da neler yaptığınızdan bahsedebilir misiniz?']; Q.forEach((q) => { assert.strictEqual(HZ36.metin(HZ36.forQuestion(q, 'Nazalı'), false), HZ36.tanitimMetniTr(true), q); assert.strictEqual(KIM30.yanit(q).cevap, HZ36.tanitimMetniTr(false), q); }); ['Kendinizden bahseder misiniz? Maaş beklentiniz nedir?', 'Yapımızdan bahsettim. KPMG\'den neden ayrıldınız?', 'Kendinizi geliştirmek için neler yapıyorsunuz? Biraz anlatın.'].forEach((q) => assert.ok(!HZ36.tanitimMi(q), q)); const c = new Function('NLP', 'HAZIR', 'KIM', 'normalizeText', 'activeCompanyKey', 'yerelCevap', `${extractFn(appSrc, 'cokluSoru')} return cokluSoru;`)(NLP36, HZ36, KIM30, NLP36.normalizeText, 'Nazalı', () => null); Q.forEach((q) => assert.deepStrictEqual(c(q), [])); assert.strictEqual(c('Kendinizden bahseder misiniz? Maaş beklentiniz nedir?').length, 2);
});

console.log('\nR18: Deli Deli hazırlığı — 5 hazır soru-cevap');
const HAZIR18 = require('../renderer/hazir.js');
test('R18-1: 5 cevap Türkçe, 65-85 kelime, kendi ölçütünden tam puan; içeriksiz cevap geçmez; altın set 52', () => {
  assert.strictEqual(HAZIR18.LIST.length, 5);
  assert.strictEqual(KALITE17.GOLD.length, 52);
  const EN = /\b(royalty|xlookup|vlookup|sumifs?|countifs?|ifs?|pivot|table|payment|report|aging|match|closing|reconciliation|franchise|the|and)\b/i;
  HAZIR18.LIST.forEach((g) => {
    const r = KALITE17.score(g, g.cevap, { checkLength: true, specs: [] });
    assert.ok(r.score === 100 && r.pass && r.words >= 65 && r.words <= 85, `${g.id}: ${r.score} / ${r.words} / ${r.missing}`);
    assert.ok(!EN.test(g.cevap) && !EN.test(g.q), g.id);
    assert.deepStrictEqual(MUH.findCodeNameMismatches(g.cevap), [], g.id);
    assert.ok(!KALITE17.score(g, 'Bu konuda titiz çalışırım ve işleri zamanında bitiririm.', { specs: [] }).pass, g.id);
  });
});
test('R18-2: doğal sorular doğru cevaba gider; ilgisiz soru ve başka şirket etkilenmez', () => {
  const id = (q, c = 'Deli Deli') => { const x = HAZIR18.forQuestion(q, c); return x && x.id; };
  for (const [q, want] of [['Ay sonunda siz neler yapıyordunuz?', 'hazir:kapanis'], ['Kapanışta bizzat hangi işlerden sorumluydunuz?', 'hazir:kapanis'],
    ['Banka hesabı muavinle tutmuyorsa ne yaparsınız?', 'hazir:banka_farki'], ['Ekstre ile 102 arasında fark çıkarsa?', 'hazir:banka_farki'],
    ['Şubelerden royalty tahsilatını nasıl takip edersiniz?', 'hazir:sube_tahsilat'], ['Reklam katılım payını nasıl faturalarsınız?', 'hazir:sube_tahsilat'],
    ['XLOOKUP ve pivot table kullanıyor musunuz?', 'hazir:excel'], ['Orka kullandınız mı?', 'hazir:program_kpmg'], ["KPMG'den neden ayrıldınız?", 'hazir:program_kpmg'], ['Why did you leave KPMG?', 'hazir:program_kpmg']]) {
    assert.strictEqual(id(q), want, q);
    assert.strictEqual(id(q, 'deli-deli'), want, q);
    assert.strictEqual(id(q, 'Genel'), null, q);
    assert.strictEqual(id(q, 'PwC'), null, q);
  }
  for (const q of ['Kendinizden bahseder misiniz?', 'KDV-2 nedir?', 'Maaş beklentiniz nedir?', "KPMG'de ne iş yaptınız?", 'Kur farkı nasıl hesaplanır?', 'Şirketimizi tanıyor musunuz?', 'Binek araç gider kısıtlaması nedir?']) assert.strictEqual(id(q), null, q);
});
test('R18-3: canlı istem yalnız Deli Deli görüşmesinde hazır cevabı taşır; dil kuralı, token ve sıcaklık ayarı aynı', () => {
  const mk = (company) => {
    const code = ['const DEFAULT_CV = "CV"; const PROMPT_CV_CHARS = 700; const PROMPT_JD_CHARS = 350; const PROMPT_NOTES_CHARS = 300; const MAX_PENDING_CHARS = 600;',
      `const activeCompanyKey = ${JSON.stringify(company)}; const MUH_RULES = MUH.PROMPT_RULES;`,
      'let lastAccIds = []; let lastAccAt = 0; const ACC_FOLLOWUP_MS = 180000; const MIN_OUTPUT_TOKENS = 1024;',
      'function buildRecentContext() { return ""; } function getCompanyProfile() { return {}; }',
      extractFn(appSrc, 'accountingContextFor'), extractFn(appSrc, 'buildAnswerBody'), 'return buildAnswerBody;'].join('\n');
    // eslint-disable-next-line no-new-func
    return new Function('store', 'NLP', 'MUH', 'HESAP', 'HAZIR', code)({ get: (_k, d) => d }, NLP, MUH, HESAP, HAZIR18);
  };
  for (const g of HAZIR18.LIST) {
    const dd = mk('Deli Deli')(mkJob(g.q));
    const other = mk('PwC')(mkJob(g.q));
    assert.ok(dd.contents[0].parts[0].text.includes(g.cevap), g.id);
    assert.ok(!other.contents[0].parts[0].text.includes('hazırladığı cevap'), g.id);
    assert.deepStrictEqual(dd.systemInstruction, other.systemInstruction, g.id);
    assert.deepStrictEqual(dd.generationConfig, other.generationConfig, g.id);
  }
  const en = mk('Deli Deli')(mkJob('Why did you leave KPMG?', true)).contents[0].parts[0].text;
  assert.ok(en.includes('say it in natural English'));
  assert.ok(extractFn(appSrc, 'matchPool').includes('HAZIR.forQuestion(text, activeCompanyKey)'));
  const h = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.ok(h.indexOf('renderer/hazir.js') > h.indexOf('renderer/tr_muhasebe_2026.js') && h.indexOf('renderer/hazir.js') < h.indexOf('renderer/app.js'));
});

console.log('\nGemini 4 Neon: doğrudan LOW, bütçe yok, Helium yedeği, sabit sistem yönergesi (R41)');
test('R41-1: Neon her modda { thinkingLevel: "LOW" } alır; minimal, bütçe ve örnekleme gitmez; 512 cevap + 2048 düşünme payı; Helium aynen minimal', () => {
  const api = new Function([...THINK_CONSTS, ...['withThinking', 'withThinkingReserve'].map((f) => extractFn(appSrc, f)), 'return { withThinking, withThinkingReserve };'].join('\n'))();
  const body = { contents: [], generationConfig: { maxOutputTokens: 1024, temperature: 0.1, topP: 0.9, topK: 40, thinkingConfig: { thinkingBudget: 0 } } };
  for (const model of ['gemini-4-neon', 'models/gemini-4-neon']) {
    for (const mode of ['level', 'low', 'budget0', 'default', 'none']) {
      const g = api.withThinkingReserve(api.withThinking(body, mode, model), mode, model).generationConfig;
      assert.deepStrictEqual(g, { maxOutputTokens: 2560, thinkingConfig: { thinkingLevel: 'LOW' } }, `${model} ${mode}`);
    }
  }
  const h = api.withThinkingReserve(api.withThinking(body, 'level', 'gemini-helium'), 'level', 'gemini-helium').generationConfig;
  assert.deepStrictEqual(h, { maxOutputTokens: 2048, thinkingConfig: { thinkingLevel: 'minimal' } });
});
test('R41-2: geminiRequest Neon\'da tek istek atar; eski "level/budget0/default" kaydı yok sayılır; LOW reddedilirse ayarsız (HIGH) denenmez', async () => {
  for (const eski of [undefined, 'level', 'budget0', 'default', 'none']) {
    const r = await thinkRequest(['minimal'], 'gemini-4-neon', { gmThinkingModes: eski ? { 'gemini-4-neon': eski } : {} });
    assert.deepStrictEqual(r.steps, [['LOW', 2560]], String(eski));
  }
  const red = await thinkRequest(['LOW'], 'gemini-4-neon', {});
  assert.deepStrictEqual([red.steps, red.res.status], [[['LOW', 2560]], 400]);
});
function neonAkis(durum, mesaj = 'hata', zincir = ['gemini-4-neon', 'gemini-helium']) {
  const reqs = [];
  const code = ['const FIRST_TOKEN_TIMEOUT_MS = 40;', 'const RETRYABLE_STATUS = new Set([408, 429, 500, 502, 503, 504]);', 'const modelCooldownUntil = {};', 'const thinkingObserved = {};',
    'const GROUNDING_FAIL_STATUS = new Set([400, 403, 429]); const groundingOff = {};', ...['hasSearchTool', 'withoutSearch', 'isModelGoneError', 'isNeonModel'].map((f) => extractFn(appSrc, f)),
    extractFnObjParams(appSrc, 'streamWithFallback'), 'return { streamWithFallback, modelCooldownUntil };'].join('\n');
  const iptal = () => Object.assign(new Error('abort'), { name: 'AbortError' });
  const api = new Function('modelChain', 'geminiRequest', 'readApiError', 'streamGeminiSSE', 'delay', 'abortError', 'replaceGoneModel', 'console', code)(
    () => zincir.slice(),
    ({ model, signal }) => {
      reqs.push(model);
      const st = model === 'gemini-4-neon' ? durum : 200;
      if (st === 'sessiz') return new Promise((_, red) => signal.addEventListener('abort', () => red(iptal())));
      return Promise.resolve({ ok: st === 200, status: st, headers: { get: () => null } });
    },
    async (r) => `HTTP ${r.status} — ${mesaj}`, async (r, onChunk) => { onChunk('cevap'); return { finishReason: 'STOP' }; },
    async () => {}, iptal, async () => '', { warn() {} });
  return { reqs, api, run: () => api.streamWithFallback({ body: { contents: [] }, signal: new AbortController().signal, onChunk: () => false }) };
}
test('R41-3: Neon 400/403/404/429/503 ya da ilk kelime gecikmesi → aynı soruyu Helium cevaplar; 400/403/429\'da 1 dk dinlenir', async () => {
  for (const st of [400, 403, 404, 429, 503, 'sessiz']) {
    const h = neonAkis(st);
    const meta = await h.run();
    assert.deepStrictEqual([meta.model, h.reqs], ['gemini-helium', ['gemini-4-neon', 'gemini-helium']], String(st));
    assert.strictEqual((h.api.modelCooldownUntil['gemini-4-neon'] || 0) > Date.now(), [400, 403, 429].includes(st), String(st));
  }
  const dusunme = neonAkis(400, 'Thinking level is unsupported');
  assert.strictEqual((await dusunme.run()).model, 'gemini-helium');
  // Geçersiz anahtar Helium'da da çalışmaz: boşuna ikinci istek yok
  const anahtar = neonAkis(400, 'API key not valid. Please pass a valid API key.');
  await assert.rejects(anahtar.run(), (e) => e.status === 400);
  assert.deepStrictEqual(anahtar.reqs, ['gemini-4-neon']);
});
test('R41-4: Neon seçilince yedek her zaman Helium; varsayılan model Helium kalır; 404\'te Neon ayarı silinmez', async () => {
  const mem = {};
  const zincir = new Function('store', ["const DEFAULT_MODEL = 'gemini-helium'; const DEFAULT_FALLBACK_MODEL = 'gemini-3-flash-preview'; const modelCooldownUntil = {};",
    appSrc.match(/const NEON_FALLBACK_MODEL = .*;/)[0], ...['cleanModel', 'primaryModel', 'fallbackModel', 'isNeonModel', 'modelChain'].map((f) => extractFn(appSrc, f)), 'return modelChain;'].join('\n'))(
    { get: (k, d) => (k in mem ? mem[k] : d) });
  assert.deepStrictEqual(zincir(), ['gemini-helium', 'gemini-3-flash-preview']);
  for (const f of ['gemini-3-flash-preview', '', 'gemini-4-neon']) {
    Object.assign(mem, { gmModel: 'gemini-4-neon', gmFallbackModel: f });
    assert.deepStrictEqual(zincir(), ['gemini-4-neon', 'gemini-helium'], f);
  }
  const p = new Function(`${appSrc.slice(appSrc.indexOf('const MODEL_PRESETS = {'), appSrc.indexOf('/*\n * Tek seferlik geçiş'))}; return MODEL_PRESETS;`)();
  assert.deepStrictEqual([p.neon.primary, p.neon.fallback, p.helium.primary, p.helium.fallback], ['gemini-4-neon', 'gemini-helium', 'gemini-helium', 'gemini-3-flash-preview']);
  assert.ok(fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').includes('<option value="neon">gemini-4-neon (LOW)'));
  assert.ok(/isNeonModel\(model\)\) return ''/.test(extractFn(appSrc, 'autoReplaceModel')));
});
const KAVR41 = require('../renderer/kavram.js');
function neonIstem(model, { jd = '', info = '' } = {}) {
  const depo = { gmModel: model, jdText: jd };
  const code = ['const DEFAULT_CV = "CV"; const PROMPT_CV_CHARS = 700; const PROMPT_JD_CHARS = 350; const PROMPT_NOTES_CHARS = 300; const MAX_PENDING_CHARS = 600;',
    'const activeCompanyKey = "Deneme AŞ"; const MUH_RULES = MUH.PROMPT_RULES; const DEFAULT_MODEL = "gemini-helium"; const STATEMENT_CONTEXT_TTL_MS = 1; const recentStatementContext = ""; const recentStatementAt = 0;',
    'let lastAccIds = []; let lastAccAt = 0; const ACC_FOLLOWUP_MS = 180000; const MIN_OUTPUT_TOKENS = 1024;',
    'let hafiza = ""; function buildRecentContext() { return hafiza; } function getCompanyProfile() { return { companyInfo: INFO }; }',
    ...['cleanModel', 'primaryModel', 'isNeonModel', 'accountingContextFor', 'buildAnswerBody'].map((f) => extractFn(appSrc, f)), 'return (j, h) => { hafiza = h || ""; return buildAnswerBody(j); };'].join('\n');
  return new Function('store', 'NLP', 'MUH', 'HESAP', 'KIM', 'KAVR', 'INFO', code)({ get: (k, d) => (k in depo && depo[k] !== '' ? depo[k] : d) }, NLP, MUH, HESAP, KIM30, KAVR41, info);
}
test('R41-5: Neon\'da Türkçe teknik yönerge soru değişse de harfi harfine aynı; soru, hafıza ve mevzuat bloğu yalnız contents\'te; kişisel ve İngilizce soruda ek blok yok', () => {
  const jd = `Genel muhasebe uzmanı aranıyor. ${'Beyanname deneyimi. '.repeat(40)}`;
  const ek = { jd, info: 'SITEBILGISI denetim ve vergi hizmeti' };
  const kur = neonIstem('gemini-4-neon', ek); const hel = neonIstem('gemini-helium', ek);
  const sys = (b) => b.systemInstruction.parts[0].text; const usr = (b) => b.contents[0].parts[0].text;
  const sorular = ['Örtülü sermaye nedir?', 'KDV-2 beyannamesi ne zaman verilir?', 'KPMG\'de mutabakatı nasıl yapıyordunuz?', '2027 binek araç amortisman sınırı ne kadar?'];
  const govde = sorular.map((q, i) => { const j = mkJob(q); const b = kur(j, `HAFIZA${i}`); assert.ok(j.isTech, q); return b; });
  govde.forEach((b, i) => {
    assert.strictEqual(sys(b), sys(govde[0]), sorular[i]);
    assert.ok(usr(b).includes(sorular[i]) && usr(b).includes(`HAFIZA${i}`) && !sys(b).includes(sorular[i]) && !sys(b).includes('HAFIZA'), sorular[i]);
  });
  assert.ok(sys(govde[0]).includes('SITEBILGISI') && !usr(govde[0]).includes('SITEBILGISI'));
  assert.ok(usr(govde[1]).includes(MUH.PROMPT_RULES.refHeader.tr) && !sys(govde[1]).includes(MUH.PROMPT_RULES.refHeader.tr), 'soruya özel mevzuat contents\'te');
  // Eşiğe ulaşmayan istemler: Helium'la birebir aynı çekirdek istem, şirket metni ve kavram listesi yok
  for (const [q, en, kart] of [['En büyük zayıf yönün nedir?', false, 'personal'], ['Neden bu işi istiyorsunuz?', false, 'personal'], ['How do you post a KDV-2 entry?', true, 'tech'], ['What is your greatest weakness?', true, 'personal']]) {
    const mk = () => { const j = mkJob(q, en); j.cfg = { cardType: kart, trRule: '2 cümle.', enRule: '2 sentences.' }; return j; };
    const n = kur(mk()); assert.deepStrictEqual(n, hel(mk()), q);
    assert.ok(!sys(n).includes('TEMEL KAVRAMLAR') && !sys(n).includes('SITEBILGISI') && sys(n).length < sys(govde[0]).length * 0.75, q);
    if (kart === 'personal') assert.ok(!sys(n).includes('TEKNİK SORU KALİTE KURALLARI') && /KİŞİSEL GERÇEKLER KİLİDİ|PERSONAL FACTS LOCK/.test(sys(n)), q);
  }
});
test('R41-6: Neon teknik yönergesi 18 kavramı, tam Kişisel Gerçekler Kilidi\'ni ve kuralları taşır; Helium istemi bu eklerin hiçbirini almaz', () => {
  const q = 'Örtülü sermaye nedir?';
  const n = neonIstem('gemini-4-neon')(mkJob(q)); const h = neonIstem('gemini-helium')(mkJob(q));
  const s = n.systemInstruction.parts[0].text; const hs = h.systemInstruction.parts[0].text;
  assert.strictEqual(KAVR41.LISTE.length, 18);
  KAVR41.LISTE.forEach((x) => assert.ok(s.includes(x.cevap), x.id));
  assert.ok(s.includes(KIM30.istem(null)) && s.includes('TEKNİK SORU KALİTE KURALLARI') && s.length > 11000, String(s.length));
  assert.ok(!hs.includes('TEMEL KAVRAMLAR') && hs.includes(KIM30.istem(null, false, { kisa: true })), 'Helium kısa kilitle ve eski istemle çalışır');
  assert.ok(!h.contents[0].parts[0].text.includes('Saf teknik soru') && n.contents[0].parts[0].text.includes('Saf teknik soru'));
});
test('R41-7: Stüdyo ve Ekran Rehberi Neon seçiliyken Helium ile çalışır; önbellek sayacı okunur', () => {
  const ST = require('../renderer/studyo.js');
  assert.deepStrictEqual(ST.modelZinciri('gemini-4-neon', 'gemini-helium'), ST.modelZinciri('gemini-helium', ''));
  assert.strictEqual(ST.modelZinciri('gemini-3.7-flash', '')[0], 'gemini-3.7-flash');
  const rp = fs.readFileSync(path.join(__dirname, '..', 'main', 'rehber_pencere.js'), 'utf8');
  const ifade = rp.match(/modeller: \[(.*?) : String\(ay\.gmModel \|\| 'gemini-helium'\)/)[1];
  const f = new Function('ay', `return ${ifade} : String(ay.gmModel || 'gemini-helium');`);
  assert.deepStrictEqual(['gemini-4-neon', 'models/gemini-4-neon', 'gemini-3.8-flash', ''].map((m) => f({ gmModel: m })), ['gemini-helium', 'gemini-helium', 'gemini-3.8-flash', 'gemini-helium']);
  const meta = new Function(`${extractFn(appSrc, 'readPayloadMeta')}; return readPayloadMeta;`)();
  assert.strictEqual(meta({ usageMetadata: { cachedContentTokenCount: 4433 } }).cached, 4433);
});

console.log('\nHız ve kavram (25.12.2026 akşam): takip sorusu ayrımı, kısa/İngilizce kavram kartları, KKEG → İngilizcesi (R42)');
const KON42 = require('../renderer/konusma.js');
test('R42-1: "örtülü ne", "fgk ne", "reeskont ne" gibi kısa sorular beklemeden soru sayılır ve hazır cevap alır; "ne zaman/ne kadar" almaz', () => {
  const beklenen = { 'örtülü ne': 'ortulu_sermaye', 'örtülü nedir': 'ortulu_sermaye', 'Örtülü ne?': 'ortulu_sermaye', 'peki örtülü ne demek': 'ortulu_sermaye', 'fgk ne': 'fgk', 'kkeg ne': 'kkeg', 'adat ne': 'adat', 'reeskont ne': 'reeskont', 'şüpheli ne': 'supheli', '258 ne': 'yatirim258', 'kur farkı ne': 'kur', 'KDV 2 nedir': 'kdv2' };
  for (const [q, id] of Object.entries(beklenen)) {
    assert.ok(NLP.isRealQuestion(q) && !NLP.isIncompleteUtterance(q), q);
    assert.strictEqual(KAVR41.kisaCevap(q).cevap, KAVR41.LISTE.find((x) => x.id === id).cevap, q);
  }
  ['reeskont ne zaman', 'örtülü ne kadar', 'örtülü kazanç ne kadar', 'kdv ne', 'bu ne', 'şüpheli bir durum var'].forEach((q) => assert.ok(!KAVR41.kisaKavram(q), q));
  assert.strictEqual(KAVR41.kisaCevap('örtülü ne kadar'), null);
});
test('R42-2: 18 kavramın hepsinin İngilizce hazır cevabı var: 2-4 kısa cümle, KKEG ve Türkçe harf yok, Türkçesiyle aynı hesap/oran, kilitten değişmeden geçer', () => {
  assert.deepStrictEqual(Object.keys(KAVR41.EN).sort(), KAVR41.LISTE.map((x) => x.id).sort());
  const sayi = (t) => new Set(t.replace(/TMS 29|IAS 29|VAT [12]\b|KDV [12]\b/g, '').match(/\d+/g) || []);
  for (const x of KAVR41.LISTE) {
    const c = KAVR41.EN[x.id].cevap; const cumle = c.split(/(?<=\.) (?=[A-Z])/);
    assert.ok(cumle.length >= 2 && cumle.length <= 4 && cumle.every((y) => y.split(/\s+/).length <= 16), `${x.id}: ${cumle.map((y) => y.split(/\s+/).length)}`);
    assert.ok(!/KKEG|[çğıöşüÇĞİÖŞÜ]/.test(c), x.id);
    for (const n of sayi(c)) assert.ok(sayi(x.cevap).has(n), `${x.id}: ${n} Türkçe cevapta yok`);
    assert.strictEqual(KIM30.temizle(c, null, { soru: 'What is it?', isEn: true, teknik: true }).metin, c, x.id);
  }
});
test('R42-3: İngilizce soruş biçimleri doğru karta gider; "What is hidden capital?" disguised capital ve thin capitalization der, KKEG demez', () => {
  const beklenen = { 'What is hidden capital?': 'ortulu_sermaye', 'hidden capital': 'ortulu_sermaye', 'Do you know disguised capital?': 'ortulu_sermaye', 'What does thin capitalization mean?': 'ortulu_sermaye', 'What is the financing expense restriction?': 'fgk', 'What are non-deductible expenses?': 'kkeg', 'What is KKEG?': 'kkeg', 'Can you give an example of non-deductible expenses?': 'kkeg',
    'What do you know about transfer pricing?': 'transfer', 'How do you record doubtful receivables?': 'supheli', 'What is inflation adjustment?': 'enflasyon', 'Can you explain the R&D deduction?': 'arge', 'What is rediscount?': 'reeskont', 'What is construction in progress?': 'yatirim258', 'How is depreciation calculated?': 'amortisman',
    'Can you explain corporate tax exemptions?': 'indirim', 'What is interest on shareholder receivables?': 'adat', 'What is foreign currency valuation?': 'kur', 'What is reverse charge VAT?': 'kdv2', 'What is VAT 1?': 'kdv1', 'How do you book the payroll journal entry?': 'muhsgk', 'What is provisional tax?': 'gecici', 'Explain the tax provision, please.': 'karsilik' };
  for (const [q, id] of Object.entries(beklenen)) {
    const c = KAVR41.kisaCevap(q, true); assert.ok(c, q); assert.strictEqual(c.id, `kavram:en:${id}`, q); assert.ok(NLP.isRealQuestion(q), q);
  }
  const h = KAVR41.kisaCevap('What is hidden capital?', true).cevap;
  assert.ok(/disguised capital/.test(h) && /thin capitalization/.test(h) && /three times opening equity/.test(h) && /non-deductible expenses/.test(h) && !/KKEG/.test(h));
  const iki = KAVR41.kisaCevap('What are hidden capital and transfer pricing?', true); assert.ok(/thin capitalization/.test(iki.cevap) && /arm's length/.test(iki.cevap));
  // Deneyim, oran, tarih, fark soruları modele gider
  ['Have you worked with transfer pricing?', 'What is your experience with depreciation?', 'What is the difference between VAT 1 and VAT 2?', 'When is provisional tax due?', 'How did you handle doubtful receivables at KPMG?', 'We offer transfer pricing services to our clients here'].forEach((q) => assert.strictEqual(KAVR41.kisaCevap(q, true), null, q));
  assert.ok(!NLP.isRealQuestion('We offer transfer pricing services to our clients here'));
});
test('R42-4: uygulama kartı: kayitliCevap İngilizce soruda İngilizce, Türkçe kısa soruda Türkçe HAZIR cevap verir', () => {
  const f = new Function('KON', 'MUH', 'KAVR', `${extractFn(appSrc, 'kayitliCevap')}; return kayitliCevap;`)(KON42, MUH, KAVR41);
  const en = f('What is hidden capital?', true); const tr = f('örtülü ne', false);
  assert.deepStrictEqual([en.konu, tr.konu], ['kavram', 'kavram']);
  assert.ok(/^Hidden capital/.test(en.cevap) && /^Örtülü sermaye/.test(tr.cevap) && en.id !== tr.id, 'farklı kimlik: İngilizcesi hemen ardından sorulsa da hazır gelir');
  assert.ok(/'hazir', 'bildirim', 'ornek', 'kavram'[^\]]*\]\.includes\(anlik\.konu\) \? 'HAZIR'/.test(appSrc));
});
test('R42-5: canlı İngilizce cevapta KKEG "non-deductible expenses" olur (tekil, parantezli, akışta yarım); Türkçe cevaba dokunulmaz', () => {
  const d = { 'We add back KKEG to profit.': 'We add back non-deductible expenses to profit.', 'KKEG are booked in 950.': 'Non-deductible expenses are booked in 950.', 'This is a KKEG.': 'This is a non-deductible expense.', 'We call non-deductible expenses (KKEG) add-backs.': 'We call non-deductible expenses add-backs.',
    'We add KKEG (non-deductible expenses) back.': 'We add non-deductible expenses back.', 'KKEG, or non-deductible expenses, are added.': 'Non-deductible expenses are added.', 'We review KKEG items.': 'We review non-deductible items.', 'I worked at KPMG.': 'I worked at KPMG.' };
  for (const [a, b] of Object.entries(d)) assert.strictEqual(KON42.enTerim(a), b);
  const cb = new Function('kilitle', 'KON', `${extractFn(appSrc, 'canliBicim')}; return canliBicim;`)((t) => t, KON42);
  assert.strictEqual(cb('The excess is KKEG.', { isEn: true }), 'The excess is non-deductible expenses.');
  assert.strictEqual(cb('The excess is KKE', { isEn: true }, true), 'The excess is');
  assert.strictEqual(cb('Aşan kısım KKEG yazılır.', { isEn: false }), 'Aşan kısım KKEG yazılır.');
  assert.ok(extractFn(appSrc, 'runAnswerJob').includes('KON.sadelestir(job.text)'), 'geçmişe de çevrilmiş metin yazılır');
  const L = MUH.PROMPT_RULES.lang.en; assert.ok(/never KKEG|Never write KKEG/.test(L.full) && /never KKEG/.test(L.short));
});
test('R42-6: takip soruları ana çağrıyı bloklamaz: ana istek takip istemez, cevap bittikten sonra yalnız Helium\'a ayrı istek gider, yeni soruda iptal edilir', async () => {
  for (const [q, en] of [['Örtülü sermaye nedir?', false], ['What is a payment run?', true]]) for (const m of ['gemini-4-neon', 'gemini-helium']) {
    const b = JSON.stringify(neonIstem(m)(mkJob(q, en))); assert.ok(!/olası takip|takip sorusu (öner|yaz|üret)|follow-up questions/i.test(b), q);
  }
  const oz = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'ozellikler.js'), 'utf8');
  const zaman = []; const istek = []; let cizilen = 0;
  const kur = new Function('setTimeout', 'clearTimeout', '_TAKIP', 'store', 'sessionHistory', 'modelCooldownUntil', 'navigator', 'MUH_RULES', 'geminiGenerateText', 'renderFollowUps',
    `const TAKIP_AI_DELAY_MS = 1200; ${oz.match(/const TAKIP_MODEL = .*;/)[0]} let takipTimer = null; let takipCtrl = null; let visibleJob = null; ${extractFn(oz, 'followUpsOn')} ${extractFn(oz, 'cancelFollowUps')} ${extractFn(oz, 'scheduleFollowUps')}; return { scheduleFollowUps, cancelFollowUps };`)(
    (f, ms) => { zaman.push({ f, ms }); return zaman.length; }, () => {}, require('../renderer/takip.js'), { get: (k, d) => (k === 'gmKey' ? 'k' : d) }, [], {}, { onLine: true }, MUH.PROMPT_RULES,
    (o) => { istek.push(o); return new Promise((r) => { o.bitir = () => r({ text: '1) What is equity?\n2) What is a dividend?' }); }); }, () => { cizilen++; });
  assert.strictEqual(kur.scheduleFollowUps({ specs: [], isEn: true }, { isConnected: true }, 'What is hidden capital?', 'x'), undefined, 'beklenen bir söz (promise) döndürmez');
  assert.strictEqual(istek.length, 0);
  zaman.shift().f(); assert.ok(istek.length === 0 && zaman[0].ms === 1200);
  zaman.shift().f(); assert.strictEqual(istek.length, 1);
  assert.deepStrictEqual([istek[0].modeller, istek[0].background], [['gemini-helium'], true]);
  kur.cancelFollowUps(); assert.ok(istek[0].signal.aborted); istek[0].bitir(); await new Promise((r) => setImmediate(r));
  assert.strictEqual(cizilen, 0, 'yeni soru gelince eski takip önerisi çizilmez');
  const h = neonAkis(200); const meta = await h.api.streamWithFallback({ body: { contents: [] }, signal: new AbortController().signal, onChunk: () => false, modeller: ['gemini-helium'] });
  assert.deepStrictEqual([meta.model, h.reqs], ['gemini-helium', ['gemini-helium']], 'Neon ana modelken bile Neon\'a gitmez');
});
test('R42-7: canlı teknik cevap 2-4 kısa cümle ister (TR/EN); eski 70-80 kelime maddesi isteme girmez; tavan 1024 kalır', () => {
  for (const m of ['gemini-helium', 'gemini-4-neon']) for (const [q, en] of [['KDV-2 beyannamesi ne zaman verilir?', false], ['Ay sonu ve yıl sonu kapanışını nasıl yaparsın?', false], ['How do you do the month-end closing?', true]]) {
    const b = neonIstem(m)(mkJob(q, en)); const t = JSON.stringify(b);
    assert.ok(!/70-80|5-7 (kısa|short)|80-95|never exceed 85/.test(t), q);
    assert.ok(/2-4 (kısa konuşma cümlesi|short spoken sentences)/.test(b.systemInstruction.parts[0].text), q);
    assert.strictEqual(b.generationConfig.maxOutputTokens, 1024);
  }
});

(async () => {
  for (const t of queue) {
    try {
      await t.fn();
      passed++;
      console.log('  ✓ ' + t.name);
    } catch (err) {
      failed++;
      console.log('  ✗ ' + t.name + '\n      ' + (err && err.message ? err.message : err));
    }
  }
  console.log(`\n${passed} geçti, ${failed} başarısız`);
  process.exit(failed ? 1 : 0);
})();
