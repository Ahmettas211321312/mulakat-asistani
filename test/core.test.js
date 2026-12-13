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
const THINK_CONSTS = ["const THINKING_MODES_KEY = 'gmThinkingModes';", "const THINKING_ORDER = ['level', 'low', 'budget0', 'default'];",
  'const THINKING_SAVED = new Set(THINKING_ORDER);', "const THINKING_LEGACY = { none: 'low', off: 'budget0' };",
  'const THINKING_RESERVE_TOKENS = 512; const MIN_OUTPUT_TOKENS = 1024;', 'const thinkingSession = {};'];

test('Kaynak sabitleri: tavan ≥ 1024, zincir minimal → low → budget0 → default, eski kayıt eşlemesi', () => {
  assert.ok(/const MIN_OUTPUT_TOKENS = (\d+);/.test(appSrc) && Number(appSrc.match(/const MIN_OUTPUT_TOKENS = (\d+);/)[1]) >= 1024);
  assert.ok(appSrc.includes("const THINKING_ORDER = ['level', 'low', 'budget0', 'default'];"));
  assert.ok(appSrc.includes("const THINKING_LEGACY = { none: 'low', off: 'budget0' };"));
  assert.ok(appSrc.includes("const DEFAULT_MODEL = 'gemini-3-flash-preview';"), 'varsayılan model değişmedi');
  // Cevaba " …" ekleyen tek nokta MAX_TOKENS'a bağlı; başka cevap budayıcı yok
  assert.strictEqual((appSrc.match(/\$\{fin\} …/g) || []).length, 1);
  assert.ok(/finishReason === 'MAX_TOKENS' && !\/\[\.!\?…\]\$\/\.test\(fin\)/.test(appSrc));
  assert.ok(!/trimAtWordBoundary\([^)]*(job\.text|fin|finalText|fullReply)/.test(appSrc), 'cevap metni kelime sınırıyla budanmaz');
});

test('Eski gmThinkingModes kayıtları HIGH\'a kilitlenmez: "none" → low, "off" → budget0; yeni kayıtlar okunur', () => {
  const mem = { gmThinkingModes: { a: 'none', b: 'off', c: 'level', d: 'budget0', e: 'default', f: 'saçma' } };
  const code = [...THINK_CONSTS, ...['savedThinkingModes', 'getThinkingMode', 'setThinkingMode', 'withThinking'].map((f) => extractFn(appSrc, f)),
    'return { getThinkingMode, setThinkingMode, withThinking };'].join('\n');
  // eslint-disable-next-line no-new-func
  const api = new Function('store', code)({ get: (k, d) => (k in mem ? mem[k] : d), set: (k, v) => { mem[k] = v; } });
  assert.deepStrictEqual(['a', 'b', 'c', 'd', 'e', 'f'].map(api.getThinkingMode), ['low', 'budget0', 'level', 'budget0', 'default', 'level']);
  assert.deepStrictEqual(api.withThinking({ generationConfig: {} }, 'level').generationConfig.thinkingConfig, { thinkingLevel: 'minimal' });
  assert.deepStrictEqual(api.withThinking({ generationConfig: {} }, 'low').generationConfig.thinkingConfig, { thinkingLevel: 'low' });
  assert.deepStrictEqual(api.withThinking({ generationConfig: {} }, 'budget0').generationConfig.thinkingConfig, { thinkingBudget: 0 });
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

test('geminiRequest: Gemini 3 → minimal (tek istek); 3.x minimal\'siz → low; 2.5 → thinkingBudget:0; hepsi ≥1024', async () => {
  const mem = {};
  const g3 = await thinkRequest(['budget0'], 'gemini-3-flash-preview', mem);
  assert.deepStrictEqual(g3.steps, [['minimal', 1024]]);
  assert.strictEqual(mem.gmThinkingModes['gemini-3-flash-preview'], 'level');
  const g38 = await thinkRequest(['minimal'], 'gemini-3.8-flash', mem);
  assert.deepStrictEqual(g38.steps, [['minimal', 1024], ['low', 1024]]);
  assert.strictEqual(mem.gmThinkingModes['gemini-3.8-flash'], 'low');
  const g25 = await thinkRequest(['minimal', 'low'], 'gemini-2.5-flash', mem);
  assert.deepStrictEqual(g25.steps, [['minimal', 1024], ['low', 1024], ['budget0', 1024]]);
  assert.strictEqual(mem.gmThinkingModes['gemini-2.5-flash'], 'budget0');
  const none = await thinkRequest(['minimal', 'low', 'budget0'], 'x-flash', mem);
  assert.deepStrictEqual(none.steps.map((x) => x[0]), ['minimal', 'low', 'budget0', 'yok']);
  assert.ok(none.res.ok && none.steps[3][1] >= 1024);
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

test('Kırmızı çizgiler: varsayılan model/thinking aynı, model kendiliğinden değişmez, bildirim innerHTML kullanmaz', () => {
  assert.ok(appSrc.includes("const DEFAULT_MODEL = 'gemini-3-flash-preview';"));
  assert.ok(appSrc.includes("thinkingConfig = { thinkingLevel: 'minimal' }"));
  const calls = appSrc.split('\n').filter((l) => /applyModelSwitch\(/.test(l) && !/^function /.test(l.trim()));
  assert.strictEqual(calls.length, 4, 'yalnızca: 404 otomatik düşüşü (+son çare), "Güncel Modele Geç" tıkı, "Önceki modele dön" tıkı');
  for (const f of ['renderModelNotice', 'ensureModelNotice', 'switchToLatestModel']) assert.ok(!/innerHTML/.test(extractFn(appSrc, f)), f);
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.ok(html.includes("connect-src https://generativelanguage.googleapis.com https://api.deepgram.com wss://api.deepgram.com;"), 'CSP değişmedi');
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
