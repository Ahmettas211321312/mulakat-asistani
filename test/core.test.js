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

  // 'none' modu da kalıcı kaydedilir ve yeni oturumda okunur
  api.setThinkingMode('gemini-flash-lite-latest', 'none');
  assert.strictEqual(mem.gmThinkingModes['gemini-flash-lite-latest'], 'none');
  delete api.thinkingSession['gemini-flash-lite-latest'];
  assert.strictEqual(api.getThinkingMode('gemini-flash-lite-latest'), 'none');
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
    'let lastAccIds = []; let lastAccAt = 0; const ACC_FOLLOWUP_MS = 180000;',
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
  assert.strictEqual(hrBody.generationConfig.maxOutputTokens, 280);
  assert.strictEqual(hrBody.generationConfig.thinkingConfig, undefined);

  const techJob = { q: 'KDV-2 beyannamesi ne zaman verilir?', isEn: false, isManual: false, speculative: false, cfg: { cardType: 'tech', trRule: 'teknik' } };
  const techBody = buildAnswerBody(techJob);
  const techSys = techBody.systemInstruction.parts[0].text;
  assert.ok(techSys.includes('TEKNİK SORU KALİTE KURALLARI'), 'Teknik soruda muhasebe kuralları olmalı');
  assert.ok(techJob.strip.includes('360'), 'Ö2 yevmiye şeridi oluşturulmalı');
  assert.strictEqual(techBody.generationConfig.thinkingConfig, undefined);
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
