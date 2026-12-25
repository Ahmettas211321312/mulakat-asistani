// Canlı kalite testi: mevzuat sorularını gerçek Gemini'ye sorar ve altın ölçütlerle puanlar.
//   npm run eval                 → Gemini + mevzuat modülü (uygulamanın gerçek yolu; Electron üzerinden, şifreli anahtar çözülür)
//   npm run eval:node            → aynı test düz Node ile (yalnızca GEMINI_API_KEY ortam değişkeniyle)
//   npm run eval -- --baseline   → ek olarak referanssız Gemini (modülün katkısını ölçer)
//   npm run eval -- --only kdv1,kurumlar
// Sonuçlar test/eval-sonuc-*.json dosyasına yazılır (API anahtarı yazılmaz).
// API anahtarı: GEMINI_API_KEY ortam değişkeni ya da %APPDATA%\CopilotPRO-Data\database.json → gmKey
'use strict';
const fs = require('fs');
const path = require('path');
const M = require('../renderer/tr_muhasebe_2026.js');
const { GOLD, score } = require('./eval_gold.js');

const ROOT = path.join(__dirname, '..');
const GEMINI_API = 'https://generativelanguage.googleapis.com/v1beta/models';
const DEFAULT_MODEL = 'gemini-helium';
const DEFAULT_CV = 'Ahmet Emre Tas, 25, Business Administration (working full-time), 4 years of accounting: KPMG payroll serving Borusan Holding group (outsourced general accounting, SAP FI/MM), Crowe (Orka, Luca), Satguru (Logo Tiger); advanced Excel.';
const args = process.argv.slice(2);
const BASELINE = args.includes('--baseline');
const onlyArg = args[args.indexOf('--only') + 1];
const ONLY = args.includes('--only') && onlyArg ? new Set(onlyArg.split(',').map((x) => x.trim())) : null;

function loadDb() {
  const file = process.env.APPDATA ? path.join(process.env.APPDATA, 'CopilotPRO-Data', 'database.json') : '';
  try { return file && fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {}; } catch (err) {
    console.warn('database.json okunamadı:', err.message);
    return {};
  }
}

// app.js buildAnswerBody ile aynı yapı (elle yazılmış soru; hafıza/notlar hariç)
function buildBody(q, cv, withReference) {
  const blocks = withReference ? M.selectAccountingContext(q) : [];
  const ref = M.formatReference(blocks);
  const live = withReference && M.needsLiveCheck(q);
  const short = M.isShortReference(blocks);
  const wide = M.isWideReference(blocks);
  const sys = [
    'Canlı mülakat asistanı. Adayın yüksek sesle söyleyeceği cevabı birinci tekil şahısla, SADECE Türkçe AYNEN yaz.',
    M.PROMPT_RULES.lang.tr.full,
    'Markdown, madde işareti, giriş cümlesi, etiket yok; ilk cümle doğrudan ve vurucu cevaplar.',
    ...M.PROMPT_RULES.tr,
    'CV, notlar ve önceki cevaplarla tutarlı kal; aynı hikâye ve rakamları kullan. Yeni işveren/unvan uydurma.',
    `CV: ${cv}`
  ].join('\n');
  const user = `${ref ? M.PROMPT_RULES.refHeader.tr + '\n' + ref + '\n' : ''}${live ? 'Güncel had/oran/ceza sorusu: 2026 değerini Google aramasıyla doğrula; sabit kurallarda referansa dayan. Yeni yılın Resmî Gazete tebliği henüz yayımlanmadıysa YDO ile hesaplanmış tahmini/küsuratlı rakamı ASLA kesin kanuni had gibi sunma; son kesinleşmiş yılın tutarını ver, yeni hadlerin Resmî Gazete tebliğiyle (GVK mük. md. 123 yuvarlaması) kesinleşeceğini söyle.\n' + M.PROMPT_RULES.lang.tr.search : ''}Görüşmeci: "${q}"\nBiçim: ${short ? '2-3 vurucu cümle, 35-55 kelime; dolgu yok.' : wide ? '85-95 kelime (95\'i asla aşma), 4 vurucu cümle; hiçbir ZORUNLU kodu atlama.' : '70-80 kelime (85\'i asla aşma), tek ekrana sığan 4 vurucu cümle; cümleyi asla yarım bırakma.'}`;
  return {
    short,
    wide,
    blocks: blocks.map((b) => b.id + (b.note ? ':' + b.note : '')),
    body: {
      ...(live ? { tools: [{ google_search: {} }] } : {}),
      systemInstruction: { parts: [{ text: sys }] },
      contents: [{ role: 'user', parts: [{ text: user }] }],
      generationConfig: { maxOutputTokens: 1000, temperature: 0.1, thinkingConfig: { thinkingLevel: 'minimal' } } // uygulamadaki teknik soru ayarıyla aynı
    }
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Uygulamayla aynı: Helium/Neon'da temperature/topP/topK gönderilmez; Helium minimal (+1024 pay), Neon LOW (+2048 pay)
function adaptBody(model, body) {
  if (body._adapted) return body;
  if (!/^gemini-(?:4-)?(?:helium|hydrogen|neon)(?:-|$)/i.test(model)) return body;
  const neon = /neon/i.test(model);
  const { temperature, topP, topK, ...gen } = body.generationConfig || {};
  if (neon) gen.thinkingConfig = { thinkingLevel: 'LOW' };
  if ((neon || /helium/i.test(model)) && Number(gen.maxOutputTokens) >= 64) gen.maxOutputTokens = Math.max(1024, Number(gen.maxOutputTokens)) + (neon ? 2048 : 1024);
  return { ...body, generationConfig: gen, _adapted: true };
}

async function callGemini(key, model, body, attempt = 0) {
  body = adaptBody(model, body);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 45000);
  const t0 = Date.now();
  try {
    const res = await fetch(`${GEMINI_API}/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify((({ _noSearch, _adapted, ...b }) => b)(body)),
      signal: ctrl.signal
    });
    const txt = await res.text();
    if ([400, 403, 429].includes(res.status) && body.tools && !body._noSearch) {
      const { tools, ...rest } = body; // grounding ücretsiz katmanda kapalı → aramasız tekrar
      return callGemini(key, model, { ...rest, _noSearch: true }, attempt);
    }
    if (res.status === 429 && attempt < 2) { console.log('   429 kota — 30 sn bekleniyor…'); await sleep(30000); return callGemini(key, model, body, attempt + 1); }
    if (res.status === 400 && /thinking/i.test(txt) && !/neon/i.test(model) && body.generationConfig.thinkingConfig) {
      const { thinkingConfig, ...gen } = body.generationConfig;
      return callGemini(key, model, { ...body, generationConfig: gen }, attempt);
    }
    if (!res.ok) {
      let msg = txt;
      try { msg = JSON.parse(txt).error.message; } catch {}
      return { text: '', ms: Date.now() - t0, error: `HTTP ${res.status} ${String(msg).slice(0, 160)}` };
    }
    const json = JSON.parse(txt);
    const parts = (json.candidates && json.candidates[0] && json.candidates[0].content && json.candidates[0].content.parts) || [];
    const text = parts.filter((p) => p && !p.thought && typeof p.text === 'string').map((p) => p.text).join('').trim();
    return { text, ms: Date.now() - t0, error: text ? '' : 'boş yanıt' };
  } catch (err) {
    return { text: '', ms: Date.now() - t0, error: err.name === 'AbortError' ? 'zaman aşımı (45 sn)' : err.message };
  } finally {
    clearTimeout(timer);
  }
}

function fmtRow(name, r) {
  const flags = [r.missing.length ? 'eksik: ' + r.missing.join(', ') : '', r.wrong.length ? 'YANLIŞ: ' + r.wrong.join(', ') : '',
    (r.forbidden || []).length ? 'MEVZUAT HATASI: ' + r.forbidden.join(', ') : '', (r.codesMissingLabels || []).length ? 'eksik kod: ' + r.codesMissingLabels.join(', ') : '',
    r.off.length ? 'dolgu: ' + r.off.join(', ') : '', r.vague ? 'yuvarlak/kapanış dolgusu' : '', r.erp ? 'ERP adı' : '', r.long ? '85+ kelime' : ''].filter(Boolean).join(' | ');
  return `   ${name.padEnd(8)} ${String(r.score).padStart(3)}  ${r.pass ? 'GEÇTİ' : 'KALDI'}  ${String(r.words).padStart(3)} kelime${flags ? '  ' + flags : ''}`;
}

(async () => {
  const db = loadDb();
  const key = String(process.env.GEMINI_API_KEY || db.gmKey || '').trim();
  const model = String(db.gmModel || DEFAULT_MODEL).trim();
  const cv = String(db.cvText || DEFAULT_CV).slice(0, 700);
  if (!key) {
    if (db.gmKeyEnc) console.error('Gemini anahtarı şifreli saklanıyor; testi `npm run eval` ile (Electron üzerinden) çalıştır ya da GEMINI_API_KEY ortam değişkenini ayarla.');
    else console.error('Gemini API anahtarı bulunamadı. Uygulamada Ayarlar > Gemini anahtarını kaydet ya da GEMINI_API_KEY ortam değişkenini ayarla.');
    process.exit(2);
  }
  const gold = GOLD.filter((g) => !ONLY || ONLY.has(g.id));
  console.log(`\nCanlı kalite testi — model: ${model} | ${gold.length} soru | mevzuat ${M.VERSION}${BASELINE ? ' | referanssız karşılaştırma: açık' : ''}\n`);

  const rows = [];
  const sums = { modul: [], ref_yok: [] };
  for (const g of gold) {
    console.log(`■ ${g.id}: ${g.q}`);
    const row = { id: g.id, q: g.q };
    const a = buildBody(g.q, cv, true);
    const r1 = await callGemini(key, model, a.body);
    // Uygulamadaki gibi: bilgi taşımayan kapanış dolgusu son cümlesi ekrandan çıkarılır
    const shown = r1.text ? M.stripTrailingFiller(r1.text, false) : r1.text;
    const s1 = score(g, shown, { checkLength: true, short: a.short, wide: a.wide });
    row.modul = { blocks: a.blocks, ms: r1.ms, error: r1.error, text: shown, ...(shown !== r1.text ? { ham_text: r1.text, filtre: 'son dolgu cümlesi silindi' } : {}), ...s1 };
    sums.modul.push(s1);
    console.log(fmtRow('MODÜL', s1) + `  ${r1.ms} ms${shown !== r1.text ? '  [filtre: dolgu cümlesi silindi]' : ''}${r1.error ? '  HATA: ' + r1.error : ''}`);

    if (BASELINE) {
      await sleep(1200);
      const b = buildBody(g.q, cv, false);
      const r2 = await callGemini(key, model, b.body);
      const s2 = score(g, r2.text, { checkLength: true });
      row.ref_yok = { ms: r2.ms, error: r2.error, text: r2.text, ...s2 };
      sums.ref_yok.push(s2);
      console.log(fmtRow('REF YOK', s2) + `  ${r2.ms} ms`);
    }
    rows.push(row);
    await sleep(1200);
  }

  const avg = (arr) => (arr.length ? Math.round(arr.reduce((t, x) => t + x.score, 0) / arr.length) : null);
  const pass = (arr) => arr.filter((x) => x.pass).length;
  const wrongs = (arr) => arr.filter((x) => x.wrong.length || (x.forbidden || []).length).length;
  console.log('\n──────── ÖZET ────────');
  const summary = {};
  for (const [k, label] of [['modul', 'Gemini + mevzuat modülü'], ['ref_yok', 'Gemini (referanssız)']]) {
    if (!sums[k].length) continue;
    summary[k] = { ortalama: avg(sums[k]), gecen: pass(sums[k]), toplam: sums[k].length, yanlis_bilgi: wrongs(sums[k]) };
    console.log(`${label.padEnd(26)} ort ${String(summary[k].ortalama).padStart(3)}/100 | geçen ${summary[k].gecen}/${summary[k].toplam} | yanlış bilgi içeren ${summary[k].yanlis_bilgi}`);
  }
  const best = Object.entries(summary).sort((x, y) => y[1].ortalama - x[1].ortalama || y[1].gecen - x[1].gecen)[0];
  if (best) console.log(`\nKazanan: ${best[0] === 'modul' ? 'Gemini + mevzuat modülü' : 'Referanssız Gemini'}`);
  const msAll = rows.map((r) => r.modul.ms).filter(Boolean).sort((x, y) => x - y);
  if (msAll.length) console.log(`Modül yanıt süresi (tam cevap): medyan ${msAll[Math.floor(msAll.length / 2)]} ms`);

  const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 16);
  const out = path.join(__dirname, `eval-sonuc-${stamp}.json`);
  fs.writeFileSync(out, JSON.stringify({ model, mevzuat: M.VERSION, tarih: new Date().toISOString(), summary, rows }, null, 2), 'utf8');
  console.log(`Ayrıntılı sonuç: ${path.relative(ROOT, out)}`);
  const modulOk = summary.modul && summary.modul.yanlis_bilgi === 0 && summary.modul.gecen >= Math.ceil(summary.modul.toplam * 0.8);
  process.exit(modulOk ? 0 : 1);
})().catch((err) => { console.error(err); process.exit(2); });
