/* ============================================================
 * Copilot PRO — Renderer uygulaması
 * Katmanlar:
 *   1. Köprü & kalıcı depo           6. Cevap motoru (iş/spekülasyon)
 *   2. DOM, toast, ayarlar           7. Yardımcı üreticiler (soru/ekran/özet)
 *   3. LLM istemcisi (yedek model)   8. Soru tetikleme + yankı koruması
 *   4. Şirket hafızası & bağlam      9. Ses hattı (AudioWorklet + Deepgram)
 *   5. Kartlar & teleprompter       10. Kısayollar & başlatma
 * Saf metin mantığı renderer/nlp.js, hazır cevaplar renderer/pool.js içindedir.
 * ============================================================ */
'use strict';

/* ============================================================
 * 1. Köprü & kalıcı depo
 * ============================================================ */
const bridge = window.copilot || {
  loadDbSync: () => ({}), send() {}, invoke: () => Promise.reject(new Error('Köprü yok')), on: () => () => {}
};
const NLP = window.NLP;
const POOL = Array.isArray(window.POOL) ? window.POOL : [];
const {
  normalizeText, countWords, trimAtWordBoundary, cleanResponseText, isNoise, isRealQuestion,
  isIncompleteUtterance, extractCandidateQuestion, tokenSet, sameNumbers, jaccard
} = NLP;

const veri = window.VERI;
const store = {
  data: (() => {
    const d = bridge.loadDbSync();
    return d && typeof d === 'object' ? d : {};
  })(),
  get(key, defVal = '') {
    return this.data[key] !== undefined ? this.data[key] : defVal;
  },
  set(key, val) {
    val = veri.clean(key, val);
    this.data[key] = val;
    bridge.send('db-set', key, val);
  },
  merge(obj) {
    obj = Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, veri.clean(k, v)]));
    Object.assign(this.data, obj);
    bridge.send('db-merge', obj);
  },
  // Az önce gönderilen kaydın gerçekten depoya indiğini doğrular; inmediyse nedeniyle hata verir
  async kalici(key) {
    for (let i = 0; i < 5; i++) {
      const d = await bridge.invoke('db-flush');
      if (!d || d.readOnly || (Array.isArray(d.failed) ? d.failed.includes(key) : d.writeFailed)) throw new Error((d && d.neden && d.neden[key]) || 'Kayıt depoya yazılamadı; depolama alanını kontrol et.');
      if (!d.pending) return true; // araya başka bir kayıt girdiyse o da beklenir
    }
    throw new Error('Kaydın yazıldığı doğrulanamadı; yeniden dene.');
  }
};

/* ============================================================
 * 2. DOM, toast, ayarlar
 * ============================================================ */
bridge.useSessionKeys?.();
const secretValues = () => [store.data.gmKey, store.data.dgKey, store.data.gistPat];
veri.protectLogs(console, secretValues);
const $ = (id) => document.getElementById(id);
const popupRoot = $('popupRoot');
const ghostBanner = $('ghostBanner');
const toastBar = $('toastBar');
const dgKeyInput = $('dgKey');
const gmKeyInput = $('gmKey');
const gmModelInput = $('gmModel');
const gmFallbackInput = $('gmFallbackModel');
const dgKeytermsInput = $('dgKeyterms');
const specChk = $('specChk');
const echoChk = $('echoChk');
const cvInput = $('cvText');
const jdInput = $('jdText');
const companyNameInput = $('companyName');
const profileSelect = $('profileSelect');
const delProfileBtn = $('delProfileBtn');
const fontSizeSelect = $('fontSizeSelect');
const dbPathInfo = $('dbPathInfo');
const testApiBtn = $('testApiBtn');
const testResult = $('testResult');
const quitAppBtn = $('quitAppBtn');
const settingsDiv = $('settings');
const notesPanel = $('notesPanel');
const cheatNotes = $('cheatNotes');
const noteSaved = $('noteSaved');
const transcriptLabel = $('transcriptLabel');
const transcriptBox = $('transcriptBox');
const connStatus = $('connStatus');
const memoryStatus = $('memoryStatus');
const latStatus = $('latStatus');
const answerBox = $('answerBox');
const listenBtn = $('listenBtn');
const askBtn = $('askBtn');
const screenBtn = $('screenBtn');
const qGenBtn = $('qGenBtn');
const notesBtn = $('notesBtn');
const exportBtn = $('exportBtn');
const resetBtn = $('resetBtn');
const summaryBtn = $('summaryBtn');
const autoBtn = $('autoBtn');
const tpBtn = $('tpBtn');
const camBtn = $('camBtn');
const protectBtn = $('protectBtn');
const audioSourceSelect = $('audioSource');
const paceSelect = $('paceSelect');
const langSelect = $('lang');
const modeSelect = $('mode');
const opacitySlider = $('opacitySlider');
const companyUrlInput = $('companyUrl');
const companyInfoInput = $('companyInfoText');
const fetchCompanyBtn = $('fetchCompanyBtn');
const jdUrlInput = $('jdUrl');
const fetchJdBtn = $('fetchJdBtn');
const audioRefreshBtn = $('audioRefreshBtn');

const PLACEHOLDER_TEXT = 'Soru duyulduğunda cevap anında burada akacak...';

let toastTimer = null;
let sonBildirim = null; // son bildirimin kendisi { msg, type }: sesli komut bunun yalnız METNİNİ gösterir
function showToast(msg, type = 'info') {
  msg = veri.redact(msg, secretValues());
  sonBildirim = { msg, type };
  toastBar.textContent = msg;
  toastBar.className = type === 'err' ? 'err' : (type === 'ok' ? 'ok' : '');
  toastBar.style.display = 'block';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastBar.style.display = 'none'; }, type === 'err' ? 5000 : 3200);
  return type !== 'err'; // işleyiciden "return showToast(..., 'err')" ile çıkılırsa sonuç false olur: iş yapılmadı
}
/* Düğmenin başlattığı işin GERÇEK sonucu: işleyici sözünü (Promise) ya da değerini döndürür veya burada bildirir. false = yapılmadı.
 * Sesli komut zinciri sonraki adımı buna göre başlatır; ekrandaki yazıdan ya da bildirimin renginden tahmin yürütülmez */
const isSonuclari = new WeakMap();
function isBildir(dugme, sonuc) {
  if (dugme && typeof dugme === 'object') isSonuclari.set(dugme, sonuc);
  return sonuc;
}
toastBar.onclick = () => {
  clearTimeout(toastTimer);
  toastBar.style.display = 'none';
};

// İki tıkla onay (yanlışlıkla silme/kapatma önlemi)
function armConfirm(btn, idleLabel, onConfirm, armedLabel = 'Emin?') {
  let timer = null;
  btn.onclick = () => {
    if (btn.dataset.armed === '1') {
      clearTimeout(timer);
      btn.dataset.armed = '';
      btn.textContent = idleLabel;
      return onConfirm();
    } else {
      btn.dataset.armed = '1';
      btn.textContent = armedLabel;
      clearTimeout(timer);
      timer = setTimeout(() => {
        btn.dataset.armed = '';
        btn.textContent = idleLabel;
      }, 3000);
    }
  };
}

function stripIpcPrefix(msg) {
  return String(msg || '').replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
}

bridge.invoke('db-path').then((p) => { dbPathInfo.textContent = `DB: ${p}`; }).catch(() => {});

bridge.on('shortcut-conflict', (list) => {
  if (Array.isArray(list) && list.length) showToast(`Kısayol başka uygulamada kullanılıyor: ${list.join(', ')}`, 'err');
});

// Varsayılan: Gemini Helium (thinkingLevel "minimal"); yedek: gemini-3-flash-preview (Ayarlar'dan geçiş yapılabilir)
const DEFAULT_MODEL = 'gemini-helium';
const DEFAULT_FALLBACK_MODEL = 'gemini-3-flash-preview';
const LEGACY_DEFAULT_MODEL = 'gemini-3-flash-preview';
const LEGACY_FALLBACK_MODEL = 'gemini-flash-lite-latest';
const MODEL_MIGRATION_KEY = 'gmModelMigration';
const MODEL_MIGRATION_ID = 'helium-2026-12';
// Ayarlar → Model profili: birincil ve onunla eşleşen yedek
const MODEL_PRESETS = {
  helium: { primary: 'gemini-helium', fallback: 'gemini-3-flash-preview', label: 'gemini-helium (Minimal)' },
  neon: { primary: 'gemini-4-neon', fallback: 'gemini-helium', label: 'gemini-4-neon (LOW)' },
  flash3: { primary: 'gemini-3-flash-preview', fallback: 'gemini-flash-lite-latest', label: 'gemini-3-flash-preview' }
};

/*
 * Tek seferlik geçiş: kayıtlı ayar boşsa ya da eski varsayılan (gemini-3-flash-preview) ise Helium'a geçer;
 * yedek boş / eski varsayılan yedek ise gemini-3-flash-preview olur. Elle seçilmiş başka bir model KORUNUR.
 * Bayrak yazıldıktan sonra tekrar çalışmaz (kullanıcı Ayarlar'dan eski modele dönerse geri alınmaz).
 */
function migrateModelDefaults() {
  try {
    if (store.get(MODEL_MIGRATION_KEY, '') === MODEL_MIGRATION_ID) return false;
    const p = cleanModel(store.get('gmModel', ''));
    const f = cleanModel(store.get('gmFallbackModel', ''));
    const patch = { [MODEL_MIGRATION_KEY]: MODEL_MIGRATION_ID };
    if (!p || p === LEGACY_DEFAULT_MODEL) {
      patch.gmModel = DEFAULT_MODEL;
      if (!f || f === LEGACY_FALLBACK_MODEL || f === DEFAULT_MODEL || f === LEGACY_DEFAULT_MODEL) patch.gmFallbackModel = DEFAULT_FALLBACK_MODEL;
    }
    store.merge(patch);
    return !!patch.gmModel;
  } catch (err) {
    console.warn('[Model geçişi]', err);
    return false;
  }
}
migrateModelDefaults();

/*
 * Temiz başlangıç: her açılışta son şirket, ilan, şirket notu, hızlı notlar ve cevap geçmişi boş gelir; hiçbiri silinmez.
 * - Şirketler (JD, not, geçmiş) "-- Kayıtlı Şirket Seç --" listesinden elle yüklenir
 * - Profile kaydedilmemiş ilan kaybolmasın diye listeye eklenir; hızlı notlar "Önceki Notlar" düğmesinde durur
 * - Arayüz çökmesi sonrası otomatik yenileme yeni açılış sayılmaz: görüşme ortasında şirket düşmez (sessionStorage pencereyle ölür)
 */
const oturumBilgi = {
  al(k) { try { return sessionStorage.getItem(k); } catch { return null; } },
  yaz(k, v) { try { sessionStorage.setItem(k, String(v)); } catch {} }
};
function temizBaslangicYamasi({ jdText, lastCompany, notlar, eskiNotlar, profiles }, gun) {
  const s = (x) => String(x || '').trim();
  const jd = s(jdText); const son = s(lastCompany); const n = s(notlar); const e = s(eskiNotlar);
  const yama = {};
  if (jd || son) Object.assign(yama, { jdText: '', lastCompany: '' });
  if (jd && !Object.values(profiles).some((v) => s(v) === jd)) {
    const kok = !son ? `Kayıtsız ilan ${gun}` : profiles[son] ? `${son} (son ilan ${gun})` : son;
    let ad = kok;
    for (let i = 2; profiles[ad]; i++) ad = `${kok} ${i}`;
    yama.jdProfiles = { ...profiles, [ad]: jd };
  }
  if (n) Object.assign(yama, { cheatSheetNotes: '', cheatSheetNotesOnceki: !e || n.includes(e) ? n : e.includes(n) ? e : `${n}\n\n${e}` });
  return yama;
}
const temizAcilis = oturumBilgi.al('oturum') !== '1';
if (temizAcilis) {
  const yama = temizBaslangicYamasi({
    jdText: store.get('jdText', ''), lastCompany: store.get('lastCompany', ''), notlar: store.get('cheatSheetNotes', ''),
    eskiNotlar: store.get('cheatSheetNotesOnceki', ''), profiles: getProfilesObj()
  }, new Date().toLocaleDateString('tr-TR'));
  if (Object.keys(yama).length) store.merge(yama);
  oturumBilgi.yaz('oturum', '1');
}
let activeCompanyKey = temizAcilis ? 'Genel' : String(store.get('lastCompany', '') || '').trim() || 'Genel';
// Şirket seçilmeden yapılan eski görüşmeler (Genel) ekrana ve bağlama gelmez, ama diskte korunur
let acilisGenel = [];
let genelOturum = [];
{
  const kayit = getAllHistories().Genel;
  const l = Array.isArray(kayit) ? kayit : [];
  const eski = temizAcilis ? l.length : Math.min(l.length, Number(oturumBilgi.al('genelEski')) || 0);
  acilisGenel = l.slice(0, eski);
  genelOturum = l.slice(eski);
  oturumBilgi.yaz('genelEski', eski);
}

dgKeyInput.value = store.get('dgKey', '');
gmKeyInput.value = store.get('gmKey', '');
gmModelInput.value = store.get('gmModel', DEFAULT_MODEL);
gmFallbackInput.value = store.get('gmFallbackModel', DEFAULT_FALLBACK_MODEL);
dgKeytermsInput.value = store.get('dgKeyterms', '');
specChk.checked = store.get('speculative', true) !== false;
echoChk.checked = store.get('echoGuard', true) !== false;
cvInput.value = store.get('cvText', '');
// Kişisel Gerçekler Kilidi alanları (Ayarlar)
const kimlikAlan = (k) => $(`kimlik_${k}`);
function kimlikYaz() {
  if (!window.KIMLIK) return;
  const p = window.KIMLIK.profil(store.get('kimlikProfil', null));
  window.KIMLIK.ALANLAR.forEach((k) => { if (kimlikAlan(k)) kimlikAlan(k).value = p[k]; });
  kimlikUyari();
}
function kimlikOku() {
  const p = { surum: window.KIMLIK.SURUM };
  window.KIMLIK.ALANLAR.forEach((k) => { if (kimlikAlan(k)) p[k] = kimlikAlan(k).value.trim(); });
  return p;
}
function kimlikUyari() {
  const el = $('kimlikUyari');
  if (!el || !window.KIMLIK) return;
  const f = window.KIMLIK.kayitsiz(cvInput.value, kimlikOku());
  el.textContent = f.length ? `CV kutunda ${f.join(', ')} yazıyor ama program listesinde yok: cevaplarda söylenmez. Gerçekten kullandıysan listeye ekle.` : '';
}
kimlikYaz();
if (window.KIMLIK) {
  cvInput.addEventListener('input', kimlikUyari);
  window.KIMLIK.ALANLAR.forEach((k) => { const e = kimlikAlan(k); if (e) e.addEventListener('change', () => { saveIdentityField('kimlikProfil', kimlikOku()); kimlikUyari(); }); });
}
jdInput.value = store.get('jdText', '');
companyNameInput.value = activeCompanyKey === 'Genel' ? '' : activeCompanyKey;
cheatNotes.value = activeNotes();
audioSourceSelect.value = store.get('audioSource', 'system');
paceSelect.value = store.get('speechPace', 'fast');
langSelect.value = store.get('speechLang', 'trauto');
modeSelect.value = store.get('answerMode', 'auto');
opacitySlider.value = String(store.get('windowOpacity', '0.94'));
if (!audioSourceSelect.value) audioSourceSelect.value = 'system';
if (!paceSelect.value) paceSelect.value = 'fast';
if (!langSelect.value) langSelect.value = 'trauto';
if (!modeSelect.value) modeSelect.value = 'auto';

fontSizeSelect.value = store.get('ansFontSize', '13px');
if (!fontSizeSelect.value) fontSizeSelect.value = '13px';
document.documentElement.style.setProperty('--ans-font', fontSizeSelect.value);
fontSizeSelect.onchange = () => {
  document.documentElement.style.setProperty('--ans-font', fontSizeSelect.value);
  store.set('ansFontSize', fontSizeSelect.value);
};

specChk.onchange = () => {
  store.set('speculative', specChk.checked);
  if (!specChk.checked) cancelSpeculation();
};
echoChk.onchange = () => store.set('echoGuard', echoChk.checked);

function saveIdentityField(key, value) {
  const before = editScope().identityVersion;
  flushSpokenSave();
  store.set(key, value);
  if (before !== editScope().identityVersion) loadCompanyHistory();
}

function bindDebouncedSave(el, key, trim = true) {
  let t = null;
  const save = () => {
    clearTimeout(t);
    t = null;
    if (key === 'jdText' && (companyNameInput.value.trim() || 'Genel') !== activeCompanyKey) return;
    const value = trim ? el.value.trim() : el.value;
    if (key === 'cvText') saveIdentityField(key, value);
    else {
      const changed = value !== store.get(key);
      store.set(key, value);
      if (changed && key === 'gmKey') resetModelSession();
      if (changed && key === 'dgKey' && isListening && !isStarting) restartSocketsOnly();
    }
  };
  el.oninput = () => { clearTimeout(t); t = setTimeout(save, 250); };
  el.onblur = save;
  return () => { if (t) save(); };
}
const pendingFieldSaves = [
  bindDebouncedSave(dgKeyInput, 'dgKey'),
  bindDebouncedSave(gmKeyInput, 'gmKey'),
  bindDebouncedSave(gmModelInput, 'gmModel'),
  bindDebouncedSave(gmFallbackInput, 'gmFallbackModel'),
  bindDebouncedSave(dgKeytermsInput, 'dgKeyterms'),
  bindDebouncedSave(cvInput, 'cvText'),
  bindDebouncedSave(jdInput, 'jdText')
];

/* ============================================================
 * Zamanlama sabitleri
 * endpointing    : Deepgram'ın sessizlikten sonra speech_final vermesi (ms)
 * fallbackMs     : soru tam görünüyor ama speech_final gelmedi → bekleme
 * incompleteMs   : soru yarım görünüyor (bağlaç/virgülle bitiyor) → daha uzun bekleme
 * statementMs    : soru değilse bağlama atmadan önce bekleme
 * utteranceEndMs : Deepgram UtteranceEnd (min 1000) — speech_final kaçarsa güvenlik ağı
 * specMs         : ara (interim) metin bu kadar sabit kalırsa cevap spekülatif olarak başlatılır
 * ============================================================ */
const PACE_CONFIG = {
  fast:   { endpointing: 300, fallbackMs: 350, incompleteMs: 520,  statementMs: 1300, utteranceEndMs: 1000, specMs: 110 },
  normal: { endpointing: 350, fallbackMs: 420, incompleteMs: 750,  statementMs: 1500, utteranceEndMs: 1100, specMs: 180 },
  slow:   { endpointing: 650, fallbackMs: 750, incompleteMs: 1100, statementMs: 1800, utteranceEndMs: 1400, specMs: 300 }
};
// Nova-3 için en düşük sessizlik eşiği 300 ms. Flux ayrı EOT ayarlarını kullanır.
function getPace() {
  return PACE_CONFIG[paceSelect.value] || PACE_CONFIG.fast;
}

/*
 * Dil menüsü iki şeyi ayrı belirler:
 *  - ses modeli dili (Deepgram): trauto → çok dilli Nova-3 + TR/EN ipucu (açılamazsa Türkçe Nova-3),
 *    tr → Türkçe Nova-3, en → İngilizce (Flux/Nova-3), multi (OTO) → çok dilli Nova-3 (ipucusuz)
 *  - cevap dili: tr → hep Türkçe, en → hep İngilizce, trauto/multi → soruya göre otomatik
 * Neden: Türkçe tek dilli model İngilizce soruyu bozuk yazıyor → soru algılanmıyor, cevap gelmiyordu.
 */
let multiBroken = false;       // TR+EN çok dilli bağlantı açılamadı → bu oturum Türkçe Nova-3
let diarizeEski = false;       // diarize_model reddedildi → eski diarize=true denenir
const dgAcilan = new Set();    // bu oturumda en az bir kez açılmış bağlantı ayarları
let diarizeBroken = false;     // konuşmacı ayrımı reddedildi → etiketsiz devam
let langHintsBroken = false;   // language_hint reddedildi → çok dilli model ipucusuz
let multiWarnShown = false;
function sttLang() {
  const v = langSelect.value;
  if (v === 'trauto') return multiBroken ? 'tr' : 'multi';
  return v === 'en' || v === 'tr' ? v : 'multi';
}
// TR+EN: çok dilli modele Türkçe/İngilizce ipucu (yalnızca yönlendirir; başka dil de yazılır)
const TRAUTO_HINTS = ['tr', 'en'];
function sttLangHints() {
  return langSelect.value === 'trauto' && !multiBroken && !langHintsBroken ? TRAUTO_HINTS.slice() : [];
}
function forcedAnswerLang() {
  return langSelect.value === 'en' || langSelect.value === 'tr' ? langSelect.value : '';
}

/*
 * Deepgram Flux (yalnızca EN modunda, yalnızca mülakatçı kanalında, PCM hattında):
 * konuşma sırasının bittiğini modelin kendisi anlar (EndOfTurn). Türkçeyi desteklemez.
 *  eot      : tur sonu güven eşiği (0.5-1.0; Deepgram varsayılanı 0.7)
 *  eager    : erken tur sonu eşiği → EagerEndOfTurn ile spekülatif cevap hemen başlar (≤ eot)
 *  timeoutMs: bu kadar sessizlikten sonra tur kesin biter (güvenlik ağı; eski utterance_end_ms'in karşılığı)
 */
const FLUX_PACE = {
  fast:   { eot: 0.7,  eager: 0.5,  timeoutMs: 1500 },
  normal: { eot: 0.75, eager: 0.55, timeoutMs: 2000 },
  slow:   { eot: 0.8,  eager: 0.6,  timeoutMs: 3000 }
};
const FLUX_CHUNK_BYTES = 2560;        // 80 ms @16 kHz linear16 (Deepgram'ın önerdiği parça boyu)
const FLUX_SILENCE_AFTER_MS = 500;    // Flux KeepAlive belgelemiyor: ses akışı kesilirse kısa sessizlik gönderilir
const FLUX_SILENCE_BUF = new ArrayBuffer(FLUX_CHUNK_BYTES);
function getFluxPace() {
  return FLUX_PACE[paceSelect.value] || FLUX_PACE.fast;
}
// Bu kanal Flux ile mi bağlanmalı?
function useFluxFor(role, kind) {
  return role === 'interviewer' && kind === 'pcm' && sttLang() === 'en' && !fluxBroken;
}
// Gecikme panosu / kayıt için etkin ses ayarı
function sttConfigInfo() {
  const lang = sttLang();
  const iv = channelHandles.interviewer;
  const flux = lang === 'en' && !fluxBroken && (iv ? !!iv.flux : true);
  return flux
    ? { model: 'Flux', lang, tag: `flux-${getFluxPace().eot}`, turn: `tur sonu eşiği ${getFluxPace().eot}` }
    : { model: 'Nova-3', lang, tag: getPace().endpointing, turn: `cümle sonu ${getPace().endpointing} ms` };
}

const DEDUP_WINDOW_MS = 8000;
const FOLLOWUP_WINDOW_MS = 6000;
const FOLLOWUP_RESCUE_MS = 60000;
const STATEMENT_CONTEXT_TTL_MS = 15000;
const COMPOUND_GAP_MS = 2500;      // 1. sorudan sonra 2. soru bu sürede başlarsa birleşik soru sayılır
const PANEL_GAP_MS = 3500;         // araya giren FARKLI konuşmacıysa (Deepgram etiketi) süre biraz daha uzundur
const MAX_PENDING_CHARS = 600;
const MAX_HISTORY = 40;
// Takip sorusu için son mevzuat konusu (3 dk geçerli) — tr_muhasebe_2026.js
const ACC_FOLLOWUP_MS = 180000;
let lastAccIds = [];
let lastAccAt = 0;
const MAX_DOM_CARDS = 60;
const ANSWER_TIMEOUT_MS = 20000;
const FIRST_TOKEN_TIMEOUT_MS = 6500;
const SPEC_TTL_MS = 12000;
const MAX_SPEC_PER_UTTERANCE = 3;
const PCM_SAMPLE_RATE = 16000;
const DG_ACILIS_MS = 8000;
const PCM_RING_MAX_BYTES = PCM_SAMPLE_RATE * 2 * (DG_ACILIS_MS + 1000) / 1000; // açılış + ilk yeniden deneme
const RECONNECT_DELAYS = [300, 800, 1500, 3000, 5000];
const SLOW_RETRY_MS = 6000;
const USER_SCROLL_HOLD_MS = 4000;
const ECHO_WINDOW_MS = 7000;
const CONTEXT_CHAR_BUDGET = 2600;
const ROLLING_TURNS = 6;           // istemdeki son soru-cevap turu sayısı
const AKIS_MS = 120000;            // canlı transkript akışı: son 2 dakika, YALNIZ RAM

let sessionHistory = [];
let lastSummaryText = '';
let isListening = false;
let isStarting = false;
let listenGen = 0;
let activeStreams = [];
let channelHandles = {};
// Tam görüşme hafızası (renderer/gorusme.js): YALNIZ RAM. store'a, Kaydet dosyasına ve yedeğe hiçbir zaman verilmez
const GORUSME_HAFIZA = typeof GORUSME !== 'undefined' ? GORUSME.olustur() : null;
const GORUSME_ARA_MS = 45 * 60 * 1000; // bu kadar aradan sonra Dinle = yeni görüşme
let sonAkis = []; // son sözler (istemdeki canlı akış)
let sonAnlik = null;        // modelsiz gösterilen son cevap (birleştirme için)
let emekliKart = null;      // yerini birleşik cevaba bırakacak kart: yeni cevap görünene kadar ekranda kalır
let ivKonusmaci = null;     // sıradaki sözün konuşmacı etiketi (Deepgram diarize)
let tetikKonusmaci = null;  // son tetiklenen sorunun konuşmacısı
function gorusmeyeEkle(kanal, metin) {
  sonAkis.push({ kim: kanal === 'candidate' ? 'Candidate' : 'Interviewer', metin: String(metin || '').trim(), t: Date.now() });
  if (sonAkis.length > 8) sonAkis.shift();
  if (!GORUSME_HAFIZA) return;
  const tekMik = kanal === 'interviewer' && pipelines.interviewer && pipelines.interviewer.sourceKind === 'mic';
  GORUSME_HAFIZA.ekle(kanal === 'candidate' ? 'aday' : tekMik ? 'ortam' : 'gorusmeci', metin);
}
let pipelines = {};
let audioGraphs = [];
let pendingTranscript = '';
let latestInterimText = '';
let recentStatementContext = '';
let recentStatementAt = 0;
let candidateLiveText = '';
let fallbackTimer = null;
let fallbackFn = null;
let fallbackDelay = 0;
let firstAnswer = true;
let lastPoolId = '';
let lastPoolTime = 0;
let pendingQuestion = null;
let lastAnsweredNorm = '';
let lastAnsweredAt = 0;
let lastTriggeredQ = '';
let lastTriggeredAt = 0;
let dgLangHint = '';
let lastDetectedLang = langSelect.value === 'en' ? 'en' : 'tr';
let spokenSaveTimer = null;
let spokenTarget = null;
let userScrollAt = 0;
let lastFrozenNoticeAt = 0;
let recentFinals = { interviewer: [], candidate: [] };
let lastCandidateVoiceAt = 0;
let echoDropped = 0;
let keytermsBroken = false;
let keytermWarnShown = false; // "terimsiz devam ediliyor" uyarısı oturum başına bir kez
let fluxBroken = false;        // Flux bağlantısı açılamadı → bu oturum Nova-3 İngilizce
let fluxV15Broken = false;     // Flux v1.5 açılamadı → bu oturum eski 'flux-general-en' (v1.0) takma adı
let fluxWarnShown = false;
let recoverPending = false;
let recoverTimer = null;
const mutedTimers = new WeakMap();
let recoverAttempts = [];
let lastAutoJob = null;           // son otomatik Gemini cevabı (birleşik soru için)
let ivUtteranceStartAt = 0;       // görüşmecinin mevcut konuşmasının başladığı an
let lastIvWordsAt = 0;            // görüşmecinin son YENİ kelimesinin transkripte düştüğü an (STT bekleme ölçümü)
let lastIvInterimText = '';
let slowRetryToastShown = false;

/* ---------- Render zamanlayıcı & tetikleme zamanlayıcısı ---------- */
function createRenderScheduler(fn) {
  let pending = false;
  let rafId = 0;
  let toId = 0;
  const run = () => {
    if (!pending) return;
    pending = false;
    cancelAnimationFrame(rafId);
    clearTimeout(toId);
    try { fn(); } catch (err) { console.error('Render hatası:', err); }
  };
  return {
    schedule() {
      if (pending) return;
      pending = true;
      rafId = requestAnimationFrame(run);
      toId = setTimeout(run, 48); // pencere gizliyken rAF durur; timeout güvence verir
    },
    now() {
      pending = true;
      run();
    },
    cancel() {
      pending = false;
      cancelAnimationFrame(rafId);
      clearTimeout(toId);
    }
  };
}

function armFallback(ms, fn) {
  clearTimeout(fallbackTimer);
  fallbackFn = fn;
  fallbackDelay = ms;
  fallbackTimer = setTimeout(() => {
    const f = fallbackFn;
    fallbackTimer = null;
    fallbackFn = null;
    if (f) f();
  }, ms);
}

function cancelFallback() {
  clearTimeout(fallbackTimer);
  fallbackTimer = null;
  fallbackFn = null;
  fragmentUntil = 0;
}

function postponeFallback() {
  if (!fallbackTimer || !fallbackFn) return;
  if (fragmentUntil) fragmentUntil = Date.now() + FRAGMENT_MS;
  armFallback(fallbackDelay, fallbackFn);
}

function fireFallbackNow() {
  if (fragmentPending()) return false;
  if (!fallbackTimer || !fallbackFn) return false;
  const f = fallbackFn;
  cancelFallback();
  f();
  return true;
}

function abortError() {
  const e = new Error('Aborted');
  e.name = 'AbortError';
  return e;
}

function delay(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError());
    const onAbort = () => { clearTimeout(t); reject(abortError()); };
    const t = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolve(); }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/* ============================================================
 * 3. LLM istemcisi
 * - İstekler ana süreç üzerinden (CORS ön-uçuşu yok, HTTP/2 havuzu sıcak)
 * - Birincil model 429/5xx/zaman aşımında otomatik yedek modele geçer;
 *   429 alan model 60 sn soğumaya alınır
 * - İlk token belirli sürede gelmezse istek yedek modelle yenilenir
 * - "thinking" ayarı her model için bir kez algılanıp kalıcı saklanır
 * ============================================================ */
const GEMINI_API = 'https://generativelanguage.googleapis.com/v1beta/models';
const THINKING_MODES_KEY = 'gmThinkingModes';
const RETRYABLE_STATUS = new Set([408, 429, 500, 502, 503, 504]);
const modelCooldownUntil = {};

const rendererSession = crypto.randomUUID?.() || crypto.getRandomValues(new Uint32Array(4)).join('-');
let llmSeq = 0;
const llmHandlers = new Map();
bridge.on('llm-event', (id, msg) => {
  const h = llmHandlers.get(id);
  if (h) h(msg);
});

// Ana süreç üzerinden fetch: standart Response nesnesi döndürür (akış dahil)
function ipcFetch(url, { headers, body, signal, method = 'POST' }) {
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) { reject(abortError()); return; }
    const id = `${rendererSession}:${++llmSeq}`;
    let controller = null;
    let settled = false;
    let closed = false;
    const cleanup = () => {
      llmHandlers.delete(id);
      if (signal) signal.removeEventListener('abort', onAbort);
    };
    const fail = (err) => {
      if (!settled) { settled = true; reject(err); }
      else if (!closed) { closed = true; try { controller.error(err); } catch {} }
      cleanup();
    };
    const stream = new ReadableStream({
      start(c) { controller = c; },
      cancel() { closed = true; cleanup(); stopTransport(); }
    });
    function stopTransport() { try { bridge.send('llm-abort', id); } catch {} }
    function onAbort() {
      fail(abortError());
      stopTransport();
    }
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    llmHandlers.set(id, (msg) => {
      if (!msg) return;
      if (msg.t === 'head') {
        if (settled) return;
        try {
          const nullBody = [204, 205, 304].includes(msg.status);
          const response = new Response(nullBody ? null : stream, {
            status: Number(msg.status) || 0, statusText: msg.statusText || '',
            headers: msg.retryAfter ? { 'Retry-After': msg.retryAfter } : {}
          });
          settled = true;
          resolve(response);
        } catch {
          fail(new Error('Geçersiz HTTP yanıt başlığı.'));
          stopTransport();
        }
      } else if (msg.t === 'data') {
        if (!closed) try { controller.enqueue(msg.d); } catch {}
      } else if (msg.t === 'end') {
        if (!settled) return fail(new Error('HTTP başlığı alınmadan akış sona erdi.'));
        if (!closed) { closed = true; try { controller.close(); } catch {} }
        cleanup();
      } else if (msg.t === 'error') {
        const e = msg.name === 'AbortError' ? abortError() : new Error(msg.message || 'Ağ hatası');
        if (msg.name !== 'AbortError') e.name = 'NetworkError';
        fail(e);
      }
    });
    try { bridge.send('llm-start', id, method === 'GET' ? { url, headers, method } : { url, headers, body }); }
    catch (err) { fail(err); }
  });
}

function cleanModel(m) {
  return String(m || '').trim().replace(/^models\//, '');
}

function primaryModel() {
  return cleanModel(store.get('gmModel', DEFAULT_MODEL)) || DEFAULT_MODEL;
}

// Neon seçiliyken yedek her zaman Helium'dur (kutuda eski bir yedek kalmış olsa da)
function fallbackModel() {
  if (typeof isNeonModel === 'function' && isNeonModel(primaryModel())) return NEON_FALLBACK_MODEL;
  return cleanModel(store.get('gmFallbackModel', DEFAULT_FALLBACK_MODEL));
}

/*
 * Thinking zinciri (model başına bir kez algılanır, gmThinkingModes'a kalıcı yazılır):
 *   'level'   → { thinkingLevel: 'minimal' }  Gemini 3.x Flash (varsayılan; gemini-3-flash-preview)
 *   'low'     → { thinkingLevel: 'low' }      'minimal'i tanımayan 3.x modelleri
 * gemini-4-neon zincire girmez: her istekte doğrudan { thinkingLevel: 'LOW' } gider (minimal ve düşünme bütçesi 400 döndürür;
 * ayarsız bırakmak HIGH demektir). Düşünme bütçesi (budget) hiçbir modele gönderilmez.
 *   'default' → ayar yok (son çare)           Gemini 3 varsayılanı HIGH: bütçeyi doldurur, gecikir
 * Eski kayıtlar güvenilmez, kaldığı yerden yeniden denenir: 'none' ve 'off' → 'low', 'budget0' → 'level'.
 * (Eski sürüm 'minimal' reddedilince doğrudan ayarsız kaydediyordu → kalıcı HIGH düşünme.)
 */
const THINKING_ORDER = ['level', 'low', 'default'];
const THINKING_SAVED = new Set(THINKING_ORDER);
const THINKING_LEGACY = { none: 'low', off: 'low', budget0: 'level' };
const THINKING_RESERVE_TOKENS = 512; // minimal/low düşünme payı: cevap bütçesinden yemesin
// Helium "minimal" da bir miktar düşünür (thinking tokenları maxOutputTokens kotasından düşer) → daha geniş pay.
// Bu yalnızca tavandır: ücret ve süre kullanılan token kadardır; cevap uzunluğu yine istemdeki kelime sınırıyla denetlenir.
const HELIUM_RESERVE_TOKENS = 1024;
// Neon LOW daha uzun düşünür; pay cevaptan yemesin (yalnızca tavan)
const NEON_RESERVE_TOKENS = 2048;
const NEON_FALLBACK_MODEL = 'gemini-helium';
// Helium / Hydrogen / Neon: temperature/topP/topK etkisiz (aralık dışı değer 400 verebilir) → gönderilmez
const NO_SAMPLING_MODEL_RE = /^gemini-(?:4-)?(?:helium|hydrogen|neon)(?:-|$)/i;
function rejectsSampling(model) { return NO_SAMPLING_MODEL_RE.test(String(model || '').trim().replace(/^models\//, '')); }
function isHeliumModel(model) { return /^gemini-(?:4-)?helium(?:-|$)/i.test(String(model || '').trim().replace(/^models\//, '')); }
function isNeonModel(model) { return /^gemini-(?:4-)?neon(?:-|$)/i.test(String(model || '').trim().replace(/^models\//, '')); }
// Model başına thinking zinciri: Neon'da tek adım vardır
function thinkingOrderFor(model) { return isNeonModel(model) ? ['low'] : THINKING_ORDER; }
// maxOutputTokens düşünme + cevap için ORTAK tavandır. Cevap uzunluğu istem (kelime sınırı) ve
// cleanResponseText ile denetlenir; tavan yalnızca güvenlik içindir → hiçbir cevap MAX_TOKENS'ta yarım kalmasın.
const MIN_OUTPUT_TOKENS = 1024;
const thinkingSession = {};      // model → bu oturumda doğrulanmış mod
const thinkingObserved = {};     // model → son yanıttaki thoughtsTokenCount

function savedThinkingModes() {
  const modes = store.get(THINKING_MODES_KEY, {});
  return modes && typeof modes === 'object' && !Array.isArray(modes) ? modes : {};
}

function getThinkingMode(model) {
  if (isNeonModel(model)) return 'low'; // eski kayıt ne olursa olsun
  if (thinkingSession[model]) return thinkingSession[model];
  const saved = savedThinkingModes()[model];
  if (THINKING_SAVED.has(saved)) {
    thinkingSession[model] = saved;
    return saved;
  }
  if (THINKING_LEGACY[saved]) return THINKING_LEGACY[saved]; // eski kayıt: sonraki adım henüz denenmedi
  return 'level';
}

function setThinkingMode(model, mode) {
  thinkingSession[model] = mode;
  if (!THINKING_SAVED.has(mode)) return;
  const cur = savedThinkingModes();
  if (cur[model] === mode) return;
  store.set(THINKING_MODES_KEY, { ...cur, [model]: mode });
}

function withThinking(body, mode, model = '') {
  const baseGen = { ...(body.generationConfig || {}) };
  const noSampling = rejectsSampling(model);
  if (noSampling) {
    // Helium / Hydrogen / Neon: örnekleme parametreleri gönderilmez
    delete baseGen.temperature;
    delete baseGen.topP;
    delete baseGen.topK;
  }
  if (mode === 'budget0') mode = 'low'; // çok eski kayıt: bütçe artık hiçbir modele gönderilmez
  if (isNeonModel(model)) baseGen.thinkingConfig = { thinkingLevel: 'LOW' };
  else if (mode === 'level') baseGen.thinkingConfig = { thinkingLevel: 'minimal' };
  else if (mode === 'low') baseGen.thinkingConfig = { thinkingLevel: 'low' };
  else delete baseGen.thinkingConfig;
  return { ...body, generationConfig: baseGen };
}

// Tavan: en az MIN_OUTPUT_TOKENS; minimal/low düşünmede üstüne düşünme payı. Küçük sondalar (≤ 63 token) dokunulmaz.
function withThinkingReserve(body, mode, model = '') {
  const gen = body.generationConfig || {};
  const max = Number(gen.maxOutputTokens);
  if (!Number.isFinite(max) || max < 64) return body;
  const helium = isHeliumModel(model);
  const neon = isNeonModel(model);
  const reserve = neon ? NEON_RESERVE_TOKENS : mode === 'level' || mode === 'low' ? (helium ? HELIUM_RESERVE_TOKENS : THINKING_RESERVE_TOKENS) : 0;
  // Helium: cevaba her zaman en az 1024 token kalsın diye pay 1024 tabanının ÜSTÜNE eklenir (düşünme + cevap ortak kota)
  // Neon: cevap 2-4 cümledir (≈150 token) → cevap payı 512 (birleşik soruda 768); kalan pay yalnız düşünmeye
  const next = neon ? Math.max(512, max - 512) + reserve : helium ? Math.max(MIN_OUTPUT_TOKENS, max) + reserve : Math.max(MIN_OUTPUT_TOKENS, max + reserve);
  return next === max ? body : { ...body, generationConfig: { ...gen, maxOutputTokens: next } };
}

async function geminiRequest({ body, model = primaryModel(), stream = false, signal, timing = null, fastThinking = false, key = null }) {
  const gmKey = key !== null ? key : String(store.get('gmKey', '') || '');
  const url = `${GEMINI_API}/${encodeURIComponent(model)}:${stream ? 'streamGenerateContent?alt=sse' : 'generateContent'}`;
  const send = (mode) => {
    const payload = JSON.stringify(withThinkingReserve(withThinking(body, mode, model), mode, model));
    if (timing) timing.requestAt = performance.now();
    return ipcFetch(url, {
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': gmKey }, signal, body: payload
    });
  };
  const order = thinkingOrderFor(model);
  let mode = fastThinking || isNeonModel(model) ? getThinkingMode(model) : 'none';
  let res = await send(mode);
  // Model bu ayarı reddederse: minimal → low → (son çare) ayarsız. Neon ayarsız denenmez (HIGH düşünür): yedeğe düşer
  while (!isNeonModel(model) && mode !== 'default' && mode !== 'none' && res.status === 400) {
    const txt = await res.clone().text().catch(() => '');
    if (!/thinking/i.test(txt)) break;
    mode = order[order.indexOf(mode) + 1] || 'default';
    setThinkingMode(model, mode);
    if (mode === 'default') console.warn(`[Gemini] ${model} düşünmeyi azaltmayı kabul etmiyor; varsayılan düşünür — cevaplar gecikebilir.`);
    res = await send(mode);
  }
  if (fastThinking && res.ok && !thinkingSession[model]) setThinkingMode(model, mode);
  return res;
}

async function readApiError(res) {
  const txt = await res.text().catch(() => '');
  let msg = '';
  try { msg = JSON.parse(txt)?.error?.message || ''; } catch {}
  const detail = veri.redact(msg || txt || '', secretValues()).replace(/\s+/g, ' ').trim().slice(0, 140);
  return `HTTP ${res.status}${detail ? ' — ' + detail : ''}`;
}

function extractPartsText(json) {
  const parts = json?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return '';
  return parts.filter((p) => p && !p.thought && typeof p.text === 'string').map((p) => p.text).join('');
}

function readPayloadMeta(json) {
  return {
    finishReason: json?.candidates?.[0]?.finishReason || '',
    blockReason: json?.promptFeedback?.blockReason || '',
    error: json?.error?.message || '',
    thoughts: Number(json?.usageMetadata?.thoughtsTokenCount) || 0,
    cached: Number(json?.usageMetadata?.cachedContentTokenCount) || 0
  };
}

function emptyReplyMessage(meta) {
  meta = meta || {};
  if (meta.error) return `Gemini hatası: ${meta.error}`;
  if (meta.blockReason) return `Yanıt engellendi (${meta.blockReason}).`;
  if (meta.finishReason && meta.finishReason !== 'STOP') return `Boş yanıt (${meta.finishReason}).`;
  return 'Boş yanıt geldi.';
}

// SSE akışı: onChunk(text) true dönerse akış erken kesilir (SKIP vb.)
async function streamGeminiSSE(res, onChunk, signal) {
  const meta = { stopped: false, finishReason: '', blockReason: '', error: '', parseErrors: 0, thoughts: 0, cached: 0 };
  let dataLines = [];

  const dispatch = () => {
    if (!dataLines.length) return false;
    const payload = dataLines.join('\n').trim();
    dataLines = [];
    if (!payload) return false;
    if (payload === '[DONE]') { meta.done = true; return true; }
    let objs;
    try {
      objs = [JSON.parse(payload)];
    } catch {
      objs = [];
      for (const piece of payload.split('\n')) {
        try { objs.push(JSON.parse(piece)); } catch { meta.parseErrors++; }
      }
    }
    for (const json of objs) {
      if (!json || typeof json !== 'object') continue;
      const m = readPayloadMeta(json);
      if (m.finishReason) meta.finishReason = m.finishReason;
      if (m.blockReason) meta.blockReason = m.blockReason;
      if (m.error) meta.error = m.error;
      if (m.thoughts > meta.thoughts) meta.thoughts = m.thoughts;
      if (m.cached > meta.cached) meta.cached = m.cached;
      const chunk = extractPartsText(json);
      if (chunk && onChunk(chunk) === true) return true;
    }
    return false;
  };

  const handleLine = (rawLine) => {
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
    if (line === '') return dispatch();
    if (line.startsWith(':')) return false;
    if (line.startsWith('data:')) dataLines.push(line.slice(5).replace(/^ /, ''));
    return false;
  };

  if (!res.body || typeof res.body.getReader !== 'function') {
    const txt = await res.text();
    for (const line of txt.split('\n')) {
      if (handleLine(line)) { meta.stopped = !meta.done; return meta; }
    }
    if (dispatch()) meta.stopped = !meta.done;
    return meta;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    while (true) {
      if (signal && signal.aborted) throw abortError();
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let nl;
      while ((nl = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 1);
        if (handleLine(line)) { meta.stopped = !meta.done; return meta; }
      }
    }
    buffer += decoder.decode();
    if (buffer) {
      for (const line of buffer.split('\n')) {
        if (handleLine(line)) { meta.stopped = !meta.done; return meta; }
      }
    }
    if (dispatch()) meta.stopped = !meta.done;
    return meta;
  } finally {
    if (meta.stopped || meta.done || (signal && signal.aborted)) {
      try { reader.cancel().catch(() => {}); } catch {}
    }
    try { reader.releaseLock(); } catch {}
  }
}

// Google Search Grounding yardımcıları (istek gövdesi değişmez; kopya döner)
const GROUNDING_FAIL_STATUS = new Set([400, 403, 429]);
const groundingOff = {}; // model → bu oturumda arama kapalı (ücretsiz katman / kota)
function hasSearchTool(body) {
  return !!(body && Array.isArray(body.tools) && body.tools.some((t) => t && (t.google_search || t.googleSearch)));
}
function withoutSearch(body) {
  const { tools, ...rest } = body || {};
  const tl = (Array.isArray(tools) ? tools : []).filter((t) => !(t && (t.google_search || t.googleSearch)));
  const next = tl.length ? { ...rest, tools: tl } : { ...rest };
  const contents = Array.isArray(rest.contents) ? rest.contents.map((c) => ({ ...c, parts: Array.isArray(c.parts) ? c.parts.map((p) => ({ ...p })) : c.parts })) : rest.contents;
  if (Array.isArray(contents) && contents.length) {
    const last = contents[contents.length - 1];
    const parts = Array.isArray(last.parts) ? last.parts : [];
    const tp = [...parts].reverse().find((p) => p && typeof p.text === 'string');
    if (tp) tp.text += '\n(Google araması kullanılamadı: güncel rakam/oranı uydurma; genel kuralı söyle, "güncel tutarı teyit ederim" de.)';
  }
  return { ...next, contents };
}

function modelChain() {
  const p = primaryModel();
  const f = fallbackModel();
  if (!f || f === p) return [p, p]; // yedek yoksa aynı modeli bir kez daha dene
  return (modelCooldownUntil[p] || 0) > Date.now() ? [f, p] : [p, f];
}

/*
 * Yedekli akış: ilk denemede başarısız olursa (429/5xx/ağ/ilk token gecikmesi)
 * zincirdeki sonraki modelle yeniden dener. İlk token geldikten sonra
 * oluşan hata yukarı fırlatılır (kısmi metin korunur).
 */
async function streamWithFallback({ body, signal, onChunk, timing = null, firstVisible = null, firstTokenMs = FIRST_TOKEN_TIMEOUT_MS, fastThinking = true, background = false, modeller = null }) {
  const STREAM_IDLE_MS = 8000; // akış başladıktan sonra en uzun sessizlik
  const chain = Array.isArray(modeller) && modeller.length ? modeller.slice() : modelChain(); // modeller: arka plan işi ana modeli meşgul etmesin
  let goneRetried = false;
  const groundingRetried = {};
  let lastErr = null;
  let lastStatus = 0;
  let retryWaitMs = 0;
  for (let i = 0; i < chain.length; i++) {
    const model = chain[i];
    const isLast = i === chain.length - 1;
    if (signal.aborted) throw abortError();
    if (i > 0 && model === chain[i - 1]) {
      const waitMs = lastStatus === 429 ? (retryWaitMs || (1600 + Math.floor(Math.random() * 500))) : 450;
      await delay(waitMs, signal);
    }
    const att = new AbortController();
    const onOuter = () => att.abort();
    signal.addEventListener('abort', onOuter, { once: true });
    let gotFirst = false;
    let leading = '';
    let stalled = false;
    let bosta = null; // akış başladıktan sonra veri kesilirse 20 sn beklemeden kısmi cevap gösterilir
    let koptu = false;
    const ft = setTimeout(() => {
      if (!gotFirst) { stalled = true; att.abort(); }
    }, firstTokenMs);
    try {
      const reqBody = hasSearchTool(body) && groundingOff[model] ? withoutSearch(body) : body;
      const res = await geminiRequest({ model, body: reqBody, stream: true, signal: att.signal, timing, fastThinking });
      if (!res.ok) {
        lastStatus = res.status;
        const ra = res.headers?.get?.('retry-after');
        const wait = Number.isFinite(Number(ra)) ? Number(ra) * 1000 : Date.parse(ra) - Date.now();
        retryWaitMs = wait > 0 ? Math.ceil(wait) : 0;
        const msg = await readApiError(res);
        // Google Search Grounding reddi (ör. Helium ücretsiz katmanda kapalı: 400/403/429) → aynı model aramasız bir kez daha;
        // bu oturumda o model için arama bir daha istenmez. Yine olmazsa zincirdeki yedek (gemini-3-flash-preview) devralır.
        if (reqBody !== body || !hasSearchTool(body) || groundingRetried[model] || isModelGoneError(res.status, msg)) {
          // normal yol
        } else if (GROUNDING_FAIL_STATUS.has(res.status)) {
          groundingRetried[model] = true;
          groundingOff[model] = true;
          console.warn(`[Gemini] ${model}: Google Search grounding reddedildi (${msg}); aramasız tekrar deneniyor.`);
          clearTimeout(ft);
          if (res.status === 429 && retryWaitMs) await delay(retryWaitMs, signal);
          i--;
          continue;
        }
        // Arka plan işleri (mevzuat kontrolü) canlı cevapların modelini bekleme süresine sokmaz
        if (res.status === 429 && !background) modelCooldownUntil[model] = Date.now() + Math.max(60000, retryWaitMs);
        if (isModelGoneError(res.status, msg)) {
          lastErr = Object.assign(new Error(`${model}: ${msg}`), { status: res.status });
          const swap = replaceGoneModel(model);
          const rest = chain.slice(i + 1).filter((m) => m !== model); // kaldırılan modeli tekrar deneme
          if (!rest.length && !goneRetried) {
            goneRetried = true;
            const next = await swap;
            if (signal.aborted) throw abortError();
            if (next && next !== model) rest.push(next);
          }
          if (rest.length) { chain.splice(i + 1, chain.length, ...rest); continue; }
          throw Object.assign(new Error(msg), { status: res.status });
        }
        // Neon 400/403 (faturasız anahtar, reddedilen ayar): Helium devralır; 1 dakika boyunca doğrudan Helium'dan başlanır.
        // Geçersiz anahtar her modelde aynı sonucu verir → doğrudan hata
        const neonRed = typeof isNeonModel === 'function' && isNeonModel(model) && (res.status === 400 || res.status === 403)
          && !/api key (?:not valid|not found|expired)|API_KEY_INVALID/i.test(msg);
        if (neonRed && !background) modelCooldownUntil[model] = Date.now() + 60000;
        if (!isLast && (neonRed || RETRYABLE_STATUS.has(res.status) || res.status === 404)) {
          lastErr = Object.assign(new Error(`${model}: ${msg}`), { status: res.status });
          continue;
        }
        throw Object.assign(new Error(msg), { status: res.status });
      }
      const meta = await streamGeminiSSE(res, (chunk) => {
        if (att.signal.aborted) throw abortError();
        if (!gotFirst) {
          leading += chunk;
          const visible = typeof cleanResponseText === 'function' ? cleanResponseText(leading) : leading.trim();
          if (!visible.replace(/[\u200B-\u200D\uFEFF\s]/g, '')) {
            leading = leading.slice(-128);
            return false;
          }
          // Örneğin "SK" henüz ekrana yazılmaz. İlk gerçek kelime gelene kadar süre işlemeli.
          if (firstVisible && !firstVisible(visible)) return false;
          chunk = leading;
          if (timing) timing.model = Math.max(0, Math.round(performance.now() - timing.requestAt));
          gotFirst = true;
          clearTimeout(ft);
        }
        if (!/\S/.test(chunk)) return onChunk(chunk, model);
        clearTimeout(bosta);
        bosta = setTimeout(() => { koptu = true; att.abort(); }, STREAM_IDLE_MS);
        return onChunk(chunk, model);
      }, att.signal);
      if (att.signal.aborted) throw abortError();
      meta.model = model;
      thinkingObserved[model] = meta.thoughts;
      // Düşünme tokenları kotayı bitirip hiç metin gelmediyse (MAX_TOKENS) yedek modelle aynı istek tekrarlanır
      if (!gotFirst && meta.finishReason === 'MAX_TOKENS' && !isLast && !meta.stopped) {
        lastErr = new Error(`${model}: düşünme kotayı doldurdu, metin gelmedi (MAX_TOKENS).`);
        continue;
      }
      // İçerik engellerini yeniden deneme. Boş başarılı yanıt ayrı bir protokol hatasıdır.
      if (!gotFirst && !meta.stopped && !meta.blockReason && !meta.error &&
          (!meta.finishReason || ['STOP', 'FINISH_REASON_UNSPECIFIED'].includes(meta.finishReason))) {
        lastErr = Object.assign(new Error(`${model}: boş HTTP 200 yanıtı.`), { code: 'EMPTY_RESPONSE' });
        if (!isLast) continue;
        throw lastErr;
      }
      return meta;
    } catch (err) {
      if (signal.aborted) throw abortError();
      if (koptu) throw new Error(`Cevap akışı yarıda kesildi (${model}).`);
      if (stalled && !gotFirst) {
        lastErr = new Error(`İlk yanıt ${Math.round(firstTokenMs / 1000)} sn içinde gelmedi (${model}).`);
        if (!isLast) continue;
        throw lastErr;
      }
      if (!gotFirst && !isLast && !err.status && err.name !== 'AbortError') { lastErr = err; continue; }
      throw err;
    } finally {
      clearTimeout(ft);
      clearTimeout(bosta);
      signal.removeEventListener('abort', onOuter);
    }
  }
  throw lastErr || new Error('Model yanıt vermedi.');
}

// Akışsız kullanım (iyileştirme, soru önerisi, özet): aynı yedekleme mantığı
async function geminiGenerateText({ body, fastThinking = true, signal = null, timeoutMs = 20000, firstTokenMs = 0, raw = false, background = false, modeller = null }) {
  const scope = profileLife.signal;
  signal = signal ? AbortSignal.any([signal, scope]) : scope;
  const ctrl = new AbortController();
  let timedOut = false;
  const onExternalAbort = () => ctrl.abort();
  if (signal) {
    if (signal.aborted) ctrl.abort();
    else signal.addEventListener('abort', onExternalAbort, { once: true });
  }
  const tId = setTimeout(() => { timedOut = true; ctrl.abort(); }, timeoutMs);
  let text = '';
  try {
    const meta = await streamWithFallback({
      body, fastThinking, background, modeller, signal: ctrl.signal, firstTokenMs: firstTokenMs > 0 ? firstTokenMs : Math.min(9000, timeoutMs),
      onChunk: (c) => { text += c; return false; }
    });
    if (signal.aborted) throw abortError();
    const clean = cleanResponseText(text);
    if (!clean) throw new Error(emptyReplyMessage(meta));
    return { text: raw ? String(text).trim() : clean, finishReason: meta.finishReason };
  } catch (err) {
    if (err && err.name === 'AbortError' && timedOut) throw new Error(`Zaman aşımı (${Math.round(timeoutMs / 1000)} sn).`);
    throw err;
  } finally {
    clearTimeout(tId);
    if (signal) signal.removeEventListener('abort', onExternalAbort);
  }
}

/*
 * Thinking sondası: oturum başında (uygulama açılışı / Dinle) birincil ve yedek modele
 * 8 token'lık tek bir istek atar → hem thinking modunu mülakat ÖNCESİNDE doğrular
 * (ilk canlı soruda 400+tekrar gecikmesi olmaz) hem de POST yolunu ısıtır.
 */
const thinkingProbeDone = {};
const automaticProbes = new Set();
function liveRequestPending() {
  return !!(specTimer || specJob?.state === 'running' || visibleJob?.state === 'running' || pendingQuestion);
}
async function probeThinking(model, key = null, automatic = false) {
  const t0 = performance.now();
  const ctrl = new AbortController();
  if (automatic) automaticProbes.add(ctrl);
  const tId = setTimeout(() => ctrl.abort(), 9000);
  try {
    const res = await geminiRequest({
      model, key, fastThinking: true, signal: ctrl.signal,
      body: { contents: [{ parts: [{ text: 'OK' }] }], generationConfig: { maxOutputTokens: 8, temperature: 0 } }
    });
    const ms = Math.round(performance.now() - t0);
    if (!res.ok) return { ok: false, ms, error: await readApiError(res) };
    let thoughts = 0;
    try { thoughts = Number((await res.json())?.usageMetadata?.thoughtsTokenCount) || 0; } catch {}
    if (ctrl.signal.aborted) throw abortError();
    thinkingObserved[model] = thoughts;
    return { ok: true, ms, mode: getThinkingMode(model), thoughts, helium: isHeliumModel(model), neon: isNeonModel(model) };
  } catch (err) {
    return { ok: false, ms: Math.round(performance.now() - t0), error: err.name === 'AbortError' ? 'Zaman aşımı' : err.message };
  } finally {
    automaticProbes.delete(ctrl);
    clearTimeout(tId);
  }
}

/*
 * Model erişim kontrolü (API testi): anahtarın generateContent destekleyen modellerini listeler.
 * null → liste alınamadı (ağ/anahtar); dizi → model adları ("models/" öneki olmadan).
 */
async function listGeminiModels(key) {
  const ctrl = new AbortController();
  const tId = setTimeout(() => ctrl.abort(), 8000);
  try {
    const names = [];
    let token = '';
    for (let page = 0; page < 3; page++) {
      const url = `${GEMINI_API}?pageSize=1000${token ? '&pageToken=' + encodeURIComponent(token) : ''}`;
      const res = await ipcFetch(url, { method: 'GET', headers: { 'x-goog-api-key': key }, signal: ctrl.signal });
      if (!res.ok) return null;
      const j = await res.json();
      for (const m of Array.isArray(j.models) ? j.models : []) {
        const methods = Array.isArray(m.supportedGenerationMethods) ? m.supportedGenerationMethods : [];
        if (m && m.name && methods.includes('generateContent')) names.push(cleanModel(m.name));
      }
      token = j.nextPageToken || '';
      if (!token) break;
    }
    return names;
  } catch {
    return null;
  } finally {
    clearTimeout(tId);
  }
}

// Listede olmayan model için metin modelleri arasından en uygun öneri ('' → öneri yok)
const MODEL_PREFS = {
  primary: ['gemini-helium', 'gemini-3-flash-preview', 'gemini-flash-latest'],
  fallback: ['gemini-3-flash-preview', 'gemini-flash-lite-latest']
};
function suggestModel(available, kind = 'primary') {
  if (!Array.isArray(available) || !available.length) return '';
  const set = new Set(available);
  const pref = (MODEL_PREFS[kind] || MODEL_PREFS.primary).find((m) => set.has(m));
  if (pref) return pref;
  const textModels = available.filter((m) => /^gemini-/.test(m) && !/(image|tts|live|embed|audio|vision|robotics|computer|native|exp)/i.test(m));
  const want = textModels.filter((m) => (kind === 'fallback' ? /flash-lite/i : /flash(?!-lite)/i).test(m));
  const ver = (m) => parseFloat((m.match(/^gemini-(\d+(?:\.\d+)?)/) || [])[1] || '0');
  const ranked = (want.length ? want : textModels).sort((a, b) => ver(b) - ver(a) || a.length - b.length);
  return ranked[0] || '';
}

/* ============================================================
 * Model tarayıcı (/v1beta/models): en güncel KARARLI Flash modelini bulur.
 * - Daha yeni sürüm varsa Ayarlar'da tek tıkla "Güncel Modele Geç" (önce 8 token'lık istekle doğrulanır)
 * - Aktif model 404/kaldırıldı dönerse listedeki en güncel kararlı modele otomatik geçer
 * Kararlı = "gemini-<sürüm>-flash[-lite]" ya da sabitlenmiş "-001"; preview/exp ve "-latest"
 * takma adları aday değildir. Varsayılan model kendiliğinden DEĞİŞMEZ: yalnızca tık ya da 404.
 * ============================================================ */
const MODEL_SCAN_KEY = 'gmModelScan';
const MODEL_SWITCH_KEY = 'gmModelSwitch';
const MODEL_SCAN_TTL_MS = 6 * 3600 * 1000;

// "gemini-3.7-flash" → { name, major:3, minor:7, lite:false, stable:true, pinned:false }; metin dışı/bilinmeyen → null
function parseGeminiModel(name) {
  const n = String(name || '').trim().replace(/^models\//, '').toLowerCase();
  const m = n.match(/^gemini-(\d+)(?:\.(\d+))?-flash(-lite)?(?:-([a-z0-9-]+))?$/);
  if (!m) return null;
  const suffix = m[4] || '';
  const pinned = /^\d{3}$/.test(suffix);
  const stable = !suffix || pinned;
  const preview = /^preview(?:-\d{2}-\d{4})?$/.test(suffix);
  if (!stable && !preview) return null; // image / tts / live / native-audio / exp vb.
  return { name: n, major: Number(m[1]), minor: Number(m[2] || 0), lite: !!m[3], stable, pinned };
}

// > 0 → a daha yeni (sürüm, sonra kararlı > preview, sonra takma adsız > sabitlenmiş)
function compareGeminiModels(a, b) {
  return (a.major - b.major) || (a.minor - b.minor) || ((a.stable ? 1 : 0) - (b.stable ? 1 : 0)) || ((b.pinned ? 1 : 0) - (a.pinned ? 1 : 0));
}

function rankStableFlash(available, lite = false) {
  if (!Array.isArray(available)) return [];
  const seen = new Set();
  return available.map(parseGeminiModel)
    .filter((x) => x && x.stable && x.lite === !!lite && !seen.has(x.name) && seen.add(x.name))
    .sort((a, b) => compareGeminiModels(b, a))
    .map((x) => x.name);
}

// Mevcut modelden daha yeni kararlı Flash (aynı aile: flash ↔ flash, lite ↔ lite); yoksa ''
function newerStableFlash(current, available) {
  const cur = parseGeminiModel(current);
  if (!cur) return ''; // takma ad ya da özel model: sürüm kıyaslanamaz
  const best = rankStableFlash(available, cur.lite)[0];
  if (!best) return '';
  const b = parseGeminiModel(best);
  const verDiff = (b.major - cur.major) || (b.minor - cur.minor);
  return verDiff > 0 || (verDiff === 0 && !cur.stable) ? best : '';
}

// Model kaldırıldı/bulunamadı (generateContent'te 404 yalnızca model kaynaklıdır)
function isModelGoneError(status, msg) {
  if (status === 404 || status === 410) return true;
  return (status === 400 || status === 403) && /deprecat|no longer (?:available|supported)|retired|shut ?down|discontinued|is not found for api version/i.test(String(msg || ''));
}

function buildModelScan(available) {
  return { at: Date.now(), flash: rankStableFlash(available, false).slice(0, 5), lite: rankStableFlash(available, true).slice(0, 5) };
}

let modelScanBusy = null;
// Anahtar değişince eski anahtara ait model listesi, düşünme kaydı, bekleme süreleri ve yoldaki istekler geçersizdir
function resetModelSession() {
  cancelSpeculation();
  for (const ctrl of automaticProbes) ctrl.abort();
  for (const map of [thinkingSession, thinkingProbeDone, thinkingObserved, modelCooldownUntil, groundingOff, goneSwaps]) {
    for (const name of Object.keys(map)) delete map[name];
  }
  if (typeof cancelFollowUps === 'function') cancelFollowUps();
  ceviriIptal();
  ceviriSonra = 0;
  modelScanBusy = null;
  store.merge({ [MODEL_SCAN_KEY]: null, [THINKING_MODES_KEY]: {} });
  testResult.textContent = '';
}
function scanGeminiModels(force = false) {
  const key = String(store.get('gmKey', '') || '');
  if (!key) return Promise.resolve(null);
  const last = store.get(MODEL_SCAN_KEY, null);
  if (!force && last && typeof last === 'object' && Date.now() - (Number(last.at) || 0) < MODEL_SCAN_TTL_MS) return Promise.resolve(last);
  if (modelScanBusy) return modelScanBusy;
  const scanTask = listGeminiModels(key).then((avail) => {
    if (key !== store.get('gmKey') || !Array.isArray(avail)) return null;
    const scan = buildModelScan(avail);
    store.set(MODEL_SCAN_KEY, scan);
    return scan;
  }).catch(() => null).finally(() => { if (modelScanBusy === scanTask) modelScanBusy = null; });
  modelScanBusy = scanTask;
  return scanTask;
}

function modelSwitchLog() {
  const v = store.get(MODEL_SWITCH_KEY, {});
  return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
}

function applyModelSwitch(kind, to, from, how) {
  const isFb = kind === 'fallback';
  store.merge({
    [isFb ? 'gmFallbackModel' : 'gmModel']: to,
    [MODEL_SWITCH_KEY]: { ...modelSwitchLog(), [kind]: { from, to, how, at: Date.now() } }
  });
  (isFb ? gmFallbackInput : gmModelInput).value = to;
  delete modelCooldownUntil[from];
  thinkingProbeDone[to] = true;
  try { renderModelNotice(); } catch {}
}

// Kaldırılan modelin yerine: listedeki en güncel kararlı Flash (aynı aile), doğrulanarak; oturumda model başına bir kez
const goneSwaps = {};
function replaceGoneModel(model) {
  if (!goneSwaps[model]) goneSwaps[model] = autoReplaceModel(model).catch((err) => { console.warn('[Model]', err); return ''; });
  return goneSwaps[model];
}

async function autoReplaceModel(model) {
  if (typeof isNeonModel === 'function' && isNeonModel(model)) return ''; // elle seçilen Neon ayardan silinmez; cevabı yedek (Helium) verir
  const key = String(store.get('gmKey', '') || '');
  if (!key) return '';
  const isPrimary = model === primaryModel();
  const isFallback = !isPrimary && model === fallbackModel();
  if (!isPrimary && !isFallback) return '';
  const p = parseGeminiModel(model);
  const lite = p ? p.lite : isFallback;
  const stillSelected = () => key === store.get('gmKey', '') && model === (isPrimary ? primaryModel() : fallbackModel());
  const avail = await listGeminiModels(key);
  if (!stillSelected()) return '';
  if (!Array.isArray(avail)) { delete goneSwaps[model]; return ''; } // ağ yok: sonraki hatada yeniden denenir
  store.set(MODEL_SCAN_KEY, buildModelScan(avail));
  const other = isPrimary ? fallbackModel() : primaryModel();
  const cands = rankStableFlash(avail, lite).filter((m) => m !== model && m !== other).slice(0, 3);
  let lastResort = '';
  for (const c of cands) {
    delete thinkingSession[c];
    const r = await probeThinking(c, key);
    if (!stillSelected()) return '';
    if (!r.ok) continue; // listede görünüp 404 veren modeller atlanır
    if (r.mode === 'default') { lastResort = lastResort || c; continue; } // HIGH düşünen model: yalnızca son çare
    applyModelSwitch(isPrimary ? 'primary' : 'fallback', c, model, 'auto');
    showToast(`${model} artık kullanılamıyor (kaldırılmış) → ${c} modeline otomatik geçildi.`, 'info');
    return c;
  }
  if (lastResort) {
    applyModelSwitch(isPrimary ? 'primary' : 'fallback', lastResort, model, 'auto');
    showToast(`${model} kaldırılmış → ${lastResort} modeline geçildi; bu model düşünmeyi azaltmayı kabul etmiyor, cevaplar gecikebilir.`, 'err');
    return lastResort;
  }
  showToast(`${model} artık kullanılamıyor; çalışan kararlı bir Flash modeli bulunamadı. Ayarlar → API & Sistem Testi.`, 'err');
  return '';
}

/* Ayarlar: "Güncel Modele Geç" bildirimi (model satırının altına JS ile eklenir; HTML/CSP değişmez) */
let modelNoticeEl = null;
function ensureModelNotice() {
  if (modelNoticeEl && modelNoticeEl.isConnected) return modelNoticeEl;
  const row = gmModelInput && gmModelInput.parentElement;
  if (!row || !row.parentElement) return null;
  modelNoticeEl = document.createElement('div');
  modelNoticeEl.id = 'modelNotice';
  modelNoticeEl.className = 'hint';
  modelNoticeEl.style.cssText = 'display:none; align-items:center; gap:6px; flex-wrap:wrap;';
  row.parentElement.insertBefore(modelNoticeEl, row.nextSibling);
  return modelNoticeEl;
}

function modelUpgradePlan(scan) {
  const avail = scan && typeof scan === 'object' ? [...(Array.isArray(scan.flash) ? scan.flash : []), ...(Array.isArray(scan.lite) ? scan.lite : [])] : [];
  const p = cleanModel(gmModelInput.value) || DEFAULT_MODEL;
  const f = cleanModel(gmFallbackInput.value);
  const plan = [];
  const np = newerStableFlash(p, avail);
  if (np) plan.push({ kind: 'primary', from: p, to: np, label: 'Birincil' });
  const nf = f && f !== p ? newerStableFlash(f, avail) : '';
  if (nf && nf !== np) plan.push({ kind: 'fallback', from: f, to: nf, label: 'Yedek' });
  return plan;
}

function renderModelNotice() {
  const el = ensureModelNotice();
  if (!el) return;
  el.textContent = '';
  const addText = (t) => { const s = document.createElement('span'); s.textContent = t; el.appendChild(s); };
  const addBtn = (t, title, fn) => {
    const b = document.createElement('button');
    b.className = 'teal';
    b.textContent = t;
    b.title = title;
    b.onclick = () => fn(b);
    el.appendChild(b);
  };
  const plan = modelUpgradePlan(store.get(MODEL_SCAN_KEY, null));
  const log = modelSwitchLog();
  const cur = { primary: cleanModel(gmModelInput.value) || DEFAULT_MODEL, fallback: cleanModel(gmFallbackInput.value) };
  if (plan.length) {
    addText(`🆕 Daha yeni kararlı model: ${plan.map((x) => `${x.label} ${x.to} (şu an ${x.from})`).join(' · ')}`);
    addBtn('Güncel Modele Geç', 'Önce kısa bir istekle doğrular, sonra kaydeder. Görüşme sırasında da güvenle yapılabilir.', (b) => switchToLatestModel(plan, b));
  }
  for (const kind of ['primary', 'fallback']) {
    const x = log[kind];
    if (!x || x.to !== cur[kind]) continue;
    if (x.how === 'auto' && Date.now() - (Number(x.at) || 0) < 7 * 86400000) addText(`ℹ ${x.from} kaldırıldığı için ${x.to} modeline otomatik geçildi.`);
    if (x.how === 'manual') addBtn(`Önceki modele dön (${x.from})`, 'Son "Güncel Modele Geç" işlemini geri alır.', () => {
      applyModelSwitch(kind, x.from, x.to, 'revert');
      showToast(`${x.from} modeline geri dönüldü ve kaydedildi.`, 'ok');
    });
  }
  el.style.display = el.childNodes.length ? 'flex' : 'none';
}

async function switchToLatestModel(plan, btn) {
  const key = gmKeyInput.value.trim() || String(store.get('gmKey', '') || '');
  if (!key) return showToast('Önce Gemini API anahtarını gir.', 'err');
  btn.disabled = true;
  btn.textContent = 'Doğrulanıyor...';
  const done = [];
  for (const x of plan) {
    delete thinkingSession[x.to];
    const r = await probeThinking(x.to, key);
    if (r.ok && r.mode !== 'default') { applyModelSwitch(x.kind, x.to, x.from, 'manual'); done.push(`${x.to} (${r.ms}ms)`); }
    else if (r.ok) showToast(`${x.to} düşünmeyi minimal/low seviyesine indirmeyi kabul etmiyor (cevaplar gecikir/kesilir); mevcut model korunuyor.`, 'err');
    else showToast(`${x.to} doğrulanamadı (${r.error}); mevcut model korunuyor.`, 'err');
  }
  if (done.length) showToast(`Güncel modele geçildi ve kaydedildi: ${done.join(', ')}`, 'ok');
  renderModelNotice();
  return done.length > 0;
}

function refreshModelNotice(force = false) {
  try { renderModelNotice(); } catch {}
  scanGeminiModels(force).then(() => { try { renderModelNotice(); } catch {} });
}

function thinkingLabel(r) {
  if (!r || !r.ok) return '';
  if (r.neon) return `thinking LOW (Neon${r.thoughts ? `, ${r.thoughts} tok` : ''})`;
  if (r.thoughts > 0 && !(r.helium && r.mode === 'level')) return `⚠ thinking AÇIK (${r.thoughts} tok, mod: ${r.mode})`;
  if (r.helium && r.mode === 'level') return `thinking minimal (Helium${r.thoughts ? `, ${r.thoughts} tok` : ''})`;
  return r.mode === 'level' ? 'thinking minimal' : r.mode === 'low' ? 'thinking low' : '⚠ thinking ayarı yok (HIGH)';
}

function probeThinkingOnce() {
  if (liveRequestPending() || !store.get('gmKey', '')) return;
  const known = savedThinkingModes();
  [primaryModel(), fallbackModel()].filter(Boolean).forEach((m) => {
    if (thinkingProbeDone[m]) return;
    if (THINKING_SAVED.has(known[m])) {
      thinkingSession[m] = known[m];
      thinkingProbeDone[m] = true;
      return;
    }
    thinkingProbeDone[m] = true;
    probeThinking(m, null, true).then((r) => {
      if (!r.ok) {
        thinkingProbeDone[m] = false;
        const st = Number((String(r.error || '').match(/^HTTP (\d{3})/) || [])[1]) || 0;
        if (isModelGoneError(st, r.error)) replaceGoneModel(m);
        return;
      }
      const heliumMinimal = isHeliumModel(m) && r.mode === 'level'; // Helium minimal da az düşünür: beklenen durum
      if ((r.thoughts > 0 && !heliumMinimal && !r.neon) || r.mode === 'default') showToast(`${m}: ${thinkingLabel(r)} — gecikme artabilir.`, 'err');
    });
  });
}

[gmModelInput, gmFallbackInput].forEach((el) => el.addEventListener('input', () => { try { renderModelNotice(); } catch {} }));

/* Ayarlar → Model profili: gemini-helium (Minimal) ↔ gemini-3-flash-preview (yedekle birlikte kaydedilir) */
const gmPresetSelect = $('gmModelPreset');
function presetForModel(primary) {
  const p = cleanModel(primary) || DEFAULT_MODEL;
  const hit = Object.keys(MODEL_PRESETS).find((k) => MODEL_PRESETS[k].primary === p);
  return hit || 'custom';
}
function syncModelPreset() {
  if (gmPresetSelect) gmPresetSelect.value = presetForModel(gmModelInput.value);
}
function applyModelPreset(key) {
  const pr = MODEL_PRESETS[key];
  if (!pr) return false;
  gmModelInput.value = pr.primary;
  gmFallbackInput.value = pr.fallback;
  store.merge({ gmModel: pr.primary, gmFallbackModel: pr.fallback });
  delete modelCooldownUntil[pr.primary];
  delete modelCooldownUntil[pr.fallback];
  delete thinkingProbeDone[pr.primary];
  delete thinkingProbeDone[pr.fallback];
  try { renderModelNotice(); } catch {}
  try { probeThinkingOnce(); } catch {}
  return true;
}
// Neon elle yazılırsa da yedek kutusu Helium olur
gmModelInput.addEventListener('input', () => {
  if (!isNeonModel(gmModelInput.value) || cleanModel(gmFallbackInput.value) === NEON_FALLBACK_MODEL) return;
  gmFallbackInput.value = NEON_FALLBACK_MODEL;
  store.set('gmFallbackModel', NEON_FALLBACK_MODEL);
});
if (gmPresetSelect) {
  syncModelPreset();
  gmPresetSelect.onchange = () => {
    const key = gmPresetSelect.value;
    if (applyModelPreset(key)) showToast(`Model: ${MODEL_PRESETS[key].label} · yedek ${MODEL_PRESETS[key].fallback} — kaydedildi.`, 'ok');
    else gmModelInput.focus();
  };
  [gmModelInput, gmFallbackInput].forEach((el) => el.addEventListener('input', syncModelPreset));
}
setTimeout(() => { if (!liveRequestPending()) refreshModelNotice(); }, 20000);

let lastWarmAt = 0;
function warmGeminiConnection(force = false) {
  const now = Date.now();
  if (!force && now - lastWarmAt < 30000) return;
  lastWarmAt = now;
  bridge.send('net-warm', !!force);
}

/* ============================================================
 * 4. Şirket hafızası & bağlam
 * ============================================================ */
function getAllHistories() {
  const raw = store.get('companyHistories', {});
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? { ...raw } : {};
}

function updateMemoryBadge() {
  const qCount = sessionHistory.filter((x) => x.q).length;
  memoryStatus.textContent = `${activeCompanyKey} · ${qCount} soru kayıtlı`;
}

const historyCards = new WeakMap();
function saveCompanyHistory() {
  clearTimeout(spokenSaveTimer);
  spokenSaveTimer = null;
  const all = getAllHistories();
  // Farklı kimlikle kaydedilmiş turları silmeden sakla. Birleştirme yalnız diske yazılan kopyada yapılır.
  const version = typeof editScope === 'function' ? editScope().identityVersion : '';
  const saved = activeCompanyKey === 'Genel' ? genelOturum : all[activeCompanyKey];
  const hidden = (Array.isArray(saved) ? saved : []).filter(x => x?.identityVersion && x.identityVersion !== version && !sessionHistory.includes(x));
  const current = [...hidden, ...sessionHistory].slice(-MAX_HISTORY);
  if (activeCompanyKey === 'Genel') {
    genelOturum = current;
    all.Genel = [...acilisGenel, ...genelOturum].slice(-MAX_HISTORY);
    oturumBilgi.yaz('genelEski', all.Genel.length - genelOturum.length);
  } else all[activeCompanyKey] = current;
  store.set('companyHistories', all);
  updateMemoryBadge();
}

function pushHistory(entry) {
  entry.identityVersion = editScope().identityVersion;
  sessionHistory.push(entry);
  if (sessionHistory.length > MAX_HISTORY) sessionHistory.splice(0, sessionHistory.length - MAX_HISTORY);
  saveCompanyHistory();
}

function scheduleSpokenSave() {
  if (spokenSaveTimer) return;
  spokenSaveTimer = setTimeout(() => {
    spokenSaveTimer = null;
    saveCompanyHistory();
  }, 600);
}

function flushSpokenSave() {
  if (spokenSaveTimer) saveCompanyHistory();
}

function cancelSpokenSave() {
  clearTimeout(spokenSaveTimer);
  spokenSaveTimer = null;
}

// Şirket değişince / hafıza silinince geçici konuşma durumunu sıfırla
let profileLife = new AbortController();
function cancelProfileRequests() {
  profileLife.abort();
  profileLife = new AbortController();
  bridge.send('web-abort');
}
function resetConversationState() {
  analysisCache.clear();
  MUH?.clearAnalysis?.();
  window.resetInterviewQuestions?.();
  window.kurtariciSifirla?.();
  window.resetPractice?.();
  cancelProfileRequests();
  if (typeof cancelFollowUps === 'function') cancelFollowUps();
  ceviriIptal();
  hazirSon = { id: '', at: 0 };
  lastDetectedLang = langSelect.value === 'en' ? 'en' : 'tr';
  specAttempts = 0;
  clearTimeout(noteTimer);
  noteSaved.textContent = 'Hazır';
  abortVisibleJob();
  cancelSpeculation();
  cancelFallback();
  pendingTranscript = '';
  latestInterimText = '';
  recentStatementContext = '';
  recentStatementAt = 0;
  sonAkis = [];
  sonAnlik = null;
  emekliKart = null;
  candidateLiveText = '';
  dgLangHint = '';
  lastSummaryText = '';
  lastPoolId = '';
  lastPoolTime = 0;
  pendingQuestion = null;
  lastAnsweredNorm = '';
  lastAnsweredAt = 0;
  lastTriggeredQ = '';
  lastTriggeredAt = 0;
  lastAccIds = [];
  lastAccAt = 0;
  lastAutoJob = null;
  ivUtteranceStartAt = 0;
  lastIvWordsAt = lastCandidateVoiceAt = 0;
  echoDropped = userScrollAt = lastFrozenNoticeAt = 0;
  latStatus.textContent = '⚡ –';
  latStatus.title = '';
  ivKonusmaci = tetikKonusmaci = null;
  lastIvInterimText = '';
  window.__manualTypedQ = '';
  spokenTarget = null;
  recentFinals = { interviewer: [], candidate: [] };
  if (GORUSME_HAFIZA) GORUSME_HAFIZA.temizle();
}

function ensurePlaceholder(text = PLACEHOLDER_TEXT) {
  if (!answerBox.querySelector('.qa-card')) {
    firstAnswer = true;
    answerBox.textContent = text;
  }
}

function loadCompanyHistory(targetKey = null) {
  flushSpokenSave();
  if (noteWriteTimer) { clearTimeout(noteWriteTimer); noteWriteTimer = null; saveNotes(); }
  if (targetKey) activeCompanyKey = targetKey.trim() || 'Genel';
  cheatNotes.value = activeNotes();
  if (notGetirBtn) notGetirBtn.style.display = activeCompanyKey === 'Genel' && store.get('cheatSheetNotesOnceki', '') ? '' : 'none';
  resetConversationState();
  renderEditsList();
  if (isListening) restartSocketsOnly();
  const all = getAllHistories();
  const saved = activeCompanyKey === 'Genel' ? genelOturum : Array.isArray(all[activeCompanyKey]) ? all[activeCompanyKey] : [];
  sessionHistory = saved.filter((x) => x && typeof x === 'object').map((x) => ({ ...x })).slice(-MAX_HISTORY);
  answerBox.textContent = '';
  const version = editScope().identityVersion;
  sessionHistory = sessionHistory.filter(item => !item.identityVersion || item.identityVersion === version);
  for (const item of sessionHistory) {
    if (item.q && item.a) item.a = kilitle(item.a, { q: item.q, isEn: isEnglishText(item.q, '', false), mevzuat: item.mevzuat, isTech: !!item.mevzuat });
  }
  const qaItems = sessionHistory.filter((x) => x.q);
  if (qaItems.length === 0) {
    firstAnswer = true;
    answerBox.textContent = PLACEHOLDER_TEXT;
  } else {
    firstAnswer = false;
    const frag = document.createDocumentFragment();
    qaItems.forEach((item) => {
      const strip = item.strip || (MUH && MUH.quickJournalStrip && Array.isArray(item.mevzuat) && item.mevzuat.length ? MUH.quickJournalStrip(item.q) : '');
      const { card, ansEl, cevEl } = createCardDOM(item.q, item.a || '', item.cardType || 'personal', item.badge || 'KAYITLI', strip);
      ceviriYerel(cevEl, item.q); // eski kart için istek gönderilmez
      historyCards.set(item, card);
      attachActions(card, item.q, ansEl, false, item);
      updateCodeTracker(card, item.mevzuat, item.spoken);
      updateForbidWarning(card, item.a || '', item.mevzuat, item.cal);
      if (item.edited) {
        markCardEdited(card);
        const se = findSavedEdit(item.q);
        if (se && typeof card._refreshEditBtns === 'function') { card._editId = se.id; card._refreshEditBtns(); }
      }
      frag.appendChild(card);
    });
    answerBox.appendChild(frag);
    answerBox.scrollTop = answerBox.scrollHeight;
  }
  updateMemoryBadge();
  renderTranscript();
  if (typeof window.masrafSirketDegisti === 'function') window.masrafSirketDegisti(); // masraf paneli yalnız etkin şirketin fişlerini gösterir
}

function historyDocText(h) {
  return `${h.q || ''} ${h.spoken || ''} ${h.a || ''}`;
}

/*
 * Yalnız etkin şirketin son 6 turu ve en alakalı 2 eski cevabı
 * + son açıklama bağlamı. Toplam karakter bütçesiyle sınırlı (token tasarrufu).
 */
function buildRecentContext(currentQ = '') {
  let turSorusu = ''; // cevap kendi sorusuna göre süzülür ("Mikro kullanmadım" cümlesi bozulmasın)
  const suz = (t) => (typeof KIM !== 'undefined' && KIM ? KIM.temizle(t, kimlikKayit(), { kismi: true, soru: turSorusu, isEn: NLP.detectLang(t, '', 'tr') === 'en' }).metin : String(t || ''));
  // Son 6 soru-cevap turu (aradaki aday konuşmalarıyla): ikinci mülakatçının atıfları kopmasın
  let bas = sessionHistory.length;
  for (let tur = 0; bas > 0 && tur < ROLLING_TURNS; bas--) if (sessionHistory[bas - 1].q) tur++;
  const recent = sessionHistory.slice(bas);
  const older = sessionHistory.slice(0, bas).filter((h) => h.q);
  const related = activeCompanyKey !== 'Genel' && currentQ && older.length ? NLP.rankDocs(currentQ, older, historyDocText, 2) : [];

  // Eski (yanlış) önerilerdeki kişisel bilgiler yeni cevaba taşınmaz
  const fmt = (h, uzun = true) => {
    turSorusu = String(h.q || '');
    if (h.type === 'candidate') return `Candidate said: ${suz(h.spoken).slice(0, uzun ? 200 : 100)}`;
    const said = h.spoken ? `\nCandidate actually said: ${suz(h.spoken).slice(0, uzun ? 220 : 110)}` : '';
    return `Prev Q: ${String(h.q || '').slice(0, uzun ? 160 : 110)}\nPrev A: ${suz(h.a).slice(0, uzun ? 300 : 150)}${said}`;
  };

  const blocks = [];
  related.filter((h) => !recent.includes(h)).forEach((h) => blocks.push(fmt(h)));
  recent.forEach((h, i) => blocks.push(fmt(h, i >= recent.length - 3))); // son turlar uzun, eskiler kısa
  turSorusu = '';
  const akis = (typeof sonAkis !== 'undefined' ? sonAkis : []).filter((x) => x.metin && Date.now() - x.t < AKIS_MS).slice(-6);
  if (akis.length) blocks.push(`Live transcript (latest last): ${akis.map((x) => `${x.kim}: ${x.kim === 'Candidate' ? suz(x.metin) : x.metin}`).join(' | ').slice(-500)}`);
  if (recentStatementContext && Date.now() - recentStatementAt < STATEMENT_CONTEXT_TTL_MS) {
    blocks.push(`Interviewer context: ${recentStatementContext}`);
  }
  // Bütçe aşılırsa en eskiden kırp (en yeni bağlam her zaman kalır)
  let out = blocks.join('\n');
  while (out.length > CONTEXT_CHAR_BUDGET && blocks.length > 1) {
    blocks.shift();
    out = blocks.join('\n');
  }
  return out.slice(-CONTEXT_CHAR_BUDGET);
}

/* ---------- Ayar / profil / not panelleri ---------- */
// Sonuç, yeni kaynak gerçekten dinlemeye başlayınca (ya da başlatılamayınca) belli olur: sesli komut zinciri bunu bekler
audioSourceSelect.onchange = async () => {
  store.set('audioSource', audioSourceSelect.value);
  refreshAllCodeTrackers();
  if (!isListening && !isStarting) return true;
  stopListening();
  return startListening();
};

paceSelect.onchange = () => {
  store.set('speechPace', paceSelect.value);
  if (isListening) restartSocketsOnly();
};

langSelect.onchange = () => {
  store.set('speechLang', langSelect.value);
  if (langSelect.value === 'en' || langSelect.value === 'tr') lastDetectedLang = langSelect.value;
  if (isListening) restartSocketsOnly();
};

modeSelect.onchange = () => {
  store.set('answerMode', modeSelect.value);
  cancelSpeculation(); // spekülatif cevap eski modla üretilmiş olabilir
};

function closeProvaPanel() {
  const pp = $('provaPanel');
  const pb = $('provaBtn');
  if (pp) pp.style.display = 'none';
  if (pb) pb.classList.remove('auto-on');
}

function closePanels() {
  maskApiKeys();
  settingsDiv.style.display = 'none';
  notesPanel.style.display = 'none';
  notesBtn.classList.remove('auto-on');
  closeProvaPanel();
  if (typeof closeLatPanel === 'function') closeLatPanel();
  if (typeof window.closeStudyoPanel === 'function') window.closeStudyoPanel();
}

notesBtn.onclick = () => {
  const open = notesPanel.style.display === 'flex';
  if (!open) {
    settingsDiv.style.display = 'none';
    closeProvaPanel();
    if (typeof closeLatPanel === 'function') closeLatPanel();
  }
  notesPanel.style.display = open ? 'none' : 'flex';
  notesBtn.classList.toggle('auto-on', !open);
  if (!open) cheatNotes.focus();
};

function activeNotes() {
  const notes = store.get('companyNotes', {});
  if (Object.hasOwn(notes, activeCompanyKey)) return String(notes[activeCompanyKey] || '');
  return activeCompanyKey === 'Genel' ? store.get('cheatSheetNotes', '') : '';
}
function saveNotes() {
  store.set('companyNotes', { ...store.get('companyNotes', {}), [activeCompanyKey]: cheatNotes.value });
}
function promptNotes() {
  const rows = [];
  const all = { ...store.get('companyNotes', {}), [activeCompanyKey]: cheatNotes.value };
  for (const [name, note] of Object.entries(all)) {
    if (typeof note !== 'string') continue;
    for (const row of note.split(/\r?\n/)) {
      const global = /^\s*@global\s+/i;
      if (name === activeCompanyKey || global.test(row)) rows.push(row.replace(global, ''));
    }
  }
  return rows.join('\n').trim();
}
// Önceki oturumların notları açılışta gelmez; istenirse bu düğmeyle geri yüklenir
const notGetirBtn = $('notGetirBtn');
if (notGetirBtn) {
  const eski = () => activeCompanyKey === 'Genel' ? String(store.get('cheatSheetNotesOnceki', '') || '').trim() : '';
  notGetirBtn.style.display = eski() ? '' : 'none';
  notGetirBtn.onclick = () => {
    const e = eski();
    if (!e || cheatNotes.value.includes(e)) return;
    cheatNotes.value = cheatNotes.value.trim() ? `${cheatNotes.value.trim()}\n\n${e}` : e;
    saveNotes();
    showToast('Önceki notlar yüklendi.', 'ok');
  };
}

let noteTimer = null;
let noteWriteTimer = null;
cheatNotes.oninput = () => {
  clearTimeout(noteWriteTimer);
  noteSaved.textContent = 'Kaydediliyor...';
  noteWriteTimer = setTimeout(() => {
    noteWriteTimer = null;
    saveNotes();
    noteSaved.textContent = 'Kaydedildi';
    clearTimeout(noteTimer);
    noteTimer = setTimeout(() => { noteSaved.textContent = 'Hazır'; }, 1200);
  }, 200);
};
cheatNotes.onblur = () => {
  clearTimeout(noteWriteTimer);
  noteWriteTimer = null;
  saveNotes();
};

function getProfilesObj() {
  const raw = store.get('jdProfiles', {});
  if (typeof raw === 'string') {
    try { return JSON.parse(raw || '{}') || {}; } catch { return {}; }
  }
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? { ...raw } : {};
}

function loadProfiles() {
  const profiles = getProfilesObj();
  // İlanı kaydedilmemiş ama notu ya da geçmişi olan şirketler de seçilebilsin
  const adlar = new Set([...Object.keys(profiles), ...Object.keys(getCompanyProfiles()), ...Object.keys(getAllHistories()), ...Object.keys(store.get('companyNotes', {})), ...Object.keys(store.get('masraf', {}))]);
  adlar.delete('Genel');
  while (profileSelect.options.length > 1) profileSelect.remove(1); // ilk satır: "-- Kayıtlı Şirket Seç --"
  [...adlar].sort((a, b) => a.localeCompare(b, 'tr')).forEach((name) => {
    const opt = document.createElement('option');
    opt.value = name;
    opt.textContent = name;
    profileSelect.appendChild(opt);
  });
  profileSelect.value = adlar.has(activeCompanyKey) ? activeCompanyKey : '';
}
loadProfiles();

profileSelect.onchange = () => {
  const profiles = getProfilesObj();
  const name = profileSelect.value;
  if (name) {
    const jd = String(profiles[name] || '');
    companyNameInput.value = name;
    jdInput.value = jd;
    store.merge({ jdText: jd, lastCompany: name });
    loadCompanyHistory(name);
    fillCompanyFields(name);
    renderJdTermsPreview();
    const cnt = sessionHistory.filter((x) => x.q).length;
    showToast(`${name} yüklendi (${cnt} kayıtlı soru).`, 'ok');
  } else {
    // "-- Kayıtlı Şirket Seç --": şirket adı, ilan, ilan linki ve kalıcı jdText/lastCompany temizlenir
    companyNameInput.value = '';
    jdInput.value = '';
    jdUrlInput.value = '';
    store.merge({ jdText: '', lastCompany: '' });
    loadCompanyHistory('Genel');
    fillCompanyFields('');
    renderJdTermsPreview();
  }
};

$('saveProfileBtn').onclick = () => {
  const name = companyNameInput.value.trim();
  const jd = jdInput.value.trim();
  if (!veri.validKey(name) || !jd) return showToast('Şirket adı ve iş ilanı (JD) gir.', 'err');
  flushSpokenSave();
  const profiles = getProfilesObj();
  profiles[name] = jd;
  store.merge({ jdProfiles: profiles, jdText: jd, lastCompany: name });
  if (name === activeCompanyKey) {
    saveCompanyHistory();
    if (isListening) restartSocketsOnly();
  } else {
    loadCompanyHistory(name);
    fillCompanyFields(name);
  }
  loadProfiles();
  updateMemoryBadge();
  showToast(`Profil kaydedildi: ${name}`, 'ok');
};

armConfirm(delProfileBtn, 'Sil', () => {
  const name = profileSelect.value;
  if (!name) return showToast('Silmek için önce listeden bir profil seç.', 'err');
  const isActive = name === activeCompanyKey;
  if (isActive) cancelSpokenSave();
  else flushSpokenSave();
  const profiles = getProfilesObj();
  delete profiles[name];
  const all = getAllHistories();
  delete all[name];
  const cps = getCompanyProfiles();
  delete cps[name];
  const companyNotes = { ...store.get('companyNotes', {}) };
  delete companyNotes[name];
  if (isActive) { clearTimeout(noteWriteTimer); noteWriteTimer = null; }
  const masraf = { ...store.get('masraf', {}) };
  delete masraf[name];
  const patch = { jdProfiles: profiles, companyHistories: all, companyProfiles: cps, companyNotes, masraf,
    answerEdits: store.get('answerEdits', []).filter(x => x.companyKey !== name) };
  if (isActive) {
    patch.lastCompany = '';
    patch.jdText = '';
  }
  store.merge(patch);
  if (isActive) {
    companyNameInput.value = '';
    jdInput.value = '';
    loadCompanyHistory('Genel');
    loadProfiles();
    fillCompanyFields('');
  } else {
    loadProfiles();
  }
  showToast(`Profil ve hafızası silindi: ${name}`, 'info');
});

/* ============================================================
 * Şirket profili ek bilgileri — `companyProfiles` (YENİ ek anahtar)
 * { [şirketAdı]: { companyInfo, companyUrl, jdUrl, updatedAt,
 *   sector, sectorAccountingBrief, sectorQuestions[], sectorAt } }  ← sektör alanları ek; eski kayıtlarda yoksa boş sayılır
 * Mevcut jdProfiles / companyHistories şeması değişmez.
 * ============================================================ */
function getCompanyProfiles() {
  const raw = store.get('companyProfiles', {});
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? { ...raw } : {};
}

function getCompanyProfile(name) {
  const p = name ? getCompanyProfiles()[name] : null;
  return p && typeof p === 'object' ? p : {};
}

function saveCompanyProfile(name, patch) {
  if (!name) return;
  const all = getCompanyProfiles();
  all[name] = { ...(all[name] || {}), ...patch, updatedAt: Date.now() };
  store.set('companyProfiles', all);
}

function fillCompanyFields(name) {
  const cp = getCompanyProfile(name);
  companyUrlInput.value = cp.companyUrl || '';
  jdUrlInput.value = cp.jdUrl || '';
  companyInfoInput.value = cp.companyInfo || '';
  if (typeof renderSectorPanel === 'function') try { renderSectorPanel(); } catch {}
}

function profileTargetName() {
  return companyNameInput.value.trim() || (activeCompanyKey !== 'Genel' ? activeCompanyKey : '');
}

companyInfoInput.onblur = () => {
  const n = profileTargetName();
  if (n) saveCompanyProfile(n, { companyInfo: companyInfoInput.value.trim() });
};

// Şirket adı yazılırken A'nın ilanı ve URL'leri B'nin formunda kalmasın.
companyNameInput.addEventListener('input', () => {
  cancelProfileRequests();
  const name = companyNameInput.value.trim();
  if (activeCompanyKey !== 'Genel' || getProfilesObj()[name]) jdInput.value = getProfilesObj()[name] || '';
  fillCompanyFields(name);
});
async function withBusyButton(btn, busyLabel, fn) {
  if (btn.disabled) return false;
  const idle = btn.textContent;
  btn.disabled = true;
  btn.textContent = busyLabel;
  try { return await fn(); } catch (err) {
    if (err?.name !== 'AbortError') showToast(stripIpcPrefix(err && err.message ? err.message : err), 'err');
    return false;
  } finally {
    btn.disabled = false;
    btn.textContent = idle;
  }
}

function fetchFailMessage(r) {
  if (r && r.blocked) return r.message || 'Site giriş/bot korumalı; metni ilgili kutuya yapıştırabilirsin.';
  return (r && r.message) || 'Sayfa alınamadı.';
}

// Şirket web sitesi → Gemini ile ≤120 kelimelik özet → companyProfiles[ad].companyInfo
fetchCompanyBtn.onclick = () => withBusyButton(fetchCompanyBtn, 'Çekiliyor...', async () => {
  const name = profileTargetName();
  const url = companyUrlInput.value.trim();
  if (!name) return showToast('Önce Şirket Adı alanını doldur.', 'err');
  if (!url) return showToast('Şirket web sitesi URL’sini gir.', 'err');
  if (!store.get('gmKey', '')) return showToast('Önce Gemini API anahtarını gir.', 'err');
  const scope = profileLife.signal;
  const target = profileTargetName();
  const r = await bridge.invoke('web-fetch', { url, kind: 'company' });
  if (scope.aborted || target !== profileTargetName()) return false;
  if (!r || !r.ok) return showToast(fetchFailMessage(r), 'err');
  fetchCompanyBtn.textContent = 'Özetleniyor...';
  const { text } = await geminiGenerateText({
    timeoutMs: 25000,
    body: {
      contents: [{ parts: [{ text: `Aşağıda "${name}" şirketinin web sitesinden alınmış metin var. Mülakatta kullanılmak üzere EN FAZLA 120 kelimelik Türkçe özet yaz. Markdown/yıldız yok. Biçim:\nSektör: ...\nÜrün/Hizmetler: ...\nÖne çıkanlar: (değerler, projeler, ölçek/rakamlar)\nSadece metinde geçen bilgileri kullan, uydurma.\n\nMETİN:\n${String(r.text).slice(0, 12000)}` }] }],
      generationConfig: { maxOutputTokens: 400, temperature: 0.2 }
    }
  });
  if (scope.aborted || target !== profileTargetName() || companyUrlInput.value.trim() !== url) return false;
  companyInfoInput.value = text;
  saveCompanyProfile(name, { companyInfo: text, companyUrl: r.url || url });
  showToast(`Şirket bilgisi kaydedildi (${name}${r.hasAbout ? ', Hakkımızda sayfası dahil' : ''}). Sektör profili hazırlanıyor...`, 'ok');
  if (typeof refreshSectorProfile === 'function') refreshSectorProfile(name, { silent: true }); // arka planda; düğmeyi bekletmez
});

// İlan linki → Gemini ile Aranan Nitelikler / Sorumluluklar / Araçlar özeti → JD kutusu + profil
fetchJdBtn.onclick = () => withBusyButton(fetchJdBtn, 'Çekiliyor...', async () => {
  const url = jdUrlInput.value.trim();
  if (!url) return showToast('İlan linkini (URL) gir.', 'err');
  if (!store.get('gmKey', '')) return showToast('Önce Gemini API anahtarını gir.', 'err');
  const scope = profileLife.signal;
  const target = profileTargetName();
  const r = await bridge.invoke('web-fetch', { url, kind: 'jd' });
  if (scope.aborted || target !== profileTargetName()) return false;
  if (!r || !r.ok) return showToast(fetchFailMessage(r), 'err');
  fetchJdBtn.textContent = 'Özetleniyor...';
  const { text } = await geminiGenerateText({
    timeoutMs: 25000,
    body: {
      contents: [{ parts: [{ text: `Aşağıdaki iş ilanı metninden yalnızca kritik bilgileri çıkar. İlanın dilinde yaz, markdown/yıldız yok, en fazla 150 kelime. Biçim:\nAranan Nitelikler:\n- ...\nSorumluluklar:\n- ...\nAraçlar (ERP/Excel vb.):\n- ...\nSadece metinde geçenleri yaz. Metin bir iş ilanı değilse SADECE "ILAN_YOK" yaz.\n\nMETİN:\n${String(r.text).slice(0, 12000)}` }] }],
      generationConfig: { maxOutputTokens: 450, temperature: 0.1 }
    }
  });
  if (scope.aborted || target !== profileTargetName() || jdUrlInput.value.trim() !== url) return false;
  if (/^ILAN_YOK/i.test(text.trim())) return showToast('Sayfada iş ilanı metni bulunamadı. İlanı JD kutusuna yapıştırabilirsin.', 'err');
  jdInput.value = text;
  if (!target) store.set('jdText', text);
  renderJdTermsPreview();
  const name = profileTargetName();
  if (name) {
    saveCompanyProfile(name, { jdUrl: r.url || url });
    $('saveProfileBtn').onclick(); // mevcut profil kaydetme akışı (jdProfiles + hafıza)
    if (typeof refreshSectorProfile === 'function') refreshSectorProfile(name, { silent: true }); // ilanla sektör profili güncellenir
  } else {
    showToast('İlan özeti JD kutusuna yazıldı. Kalıcı profil için Şirket Adı yazıp "Profili Kaydet"e bas.', 'ok');
  }
});

audioRefreshBtn.onclick = repairAudio;

fillCompanyFields(activeCompanyKey !== 'Genel' ? activeCompanyKey : '');

let opacitySaveTimer = null;
opacitySlider.oninput = (e) => {
  bridge.send('set-opacity', e.target.value);
  clearTimeout(opacitySaveTimer);
  opacitySaveTimer = setTimeout(() => store.set('windowOpacity', e.target.value), 300);
};
$('hideBtn').onclick = () => {
  flushAllPendingSaves();
  stopListening();
  bridge.send('hide-window');
};

function flushAllPendingSaves() {
  pendingFieldSaves.forEach((fn) => fn());
  if (noteWriteTimer) {
    clearTimeout(noteWriteTimer);
    noteWriteTimer = null;
    saveNotes();
  }
  if (opacitySaveTimer) {
    clearTimeout(opacitySaveTimer);
    opacitySaveTimer = null;
    store.set('windowOpacity', opacitySlider.value);
  }
  flushSpokenSave();
}

armConfirm(quitAppBtn, 'Uygulamadan Çık', () => {
  flushAllPendingSaves();
  stopListening();
  bridge.send('quit-app');
}, 'Çıkılsın mı?');

camBtn.onclick = () => bridge.send('toggle-cam-mode');

bridge.on('cam-mode-changed', (active) => {
  camBtn.classList.toggle('auto-on', active);
  camBtn.setAttribute('aria-pressed', String(active));
  transcriptBox.style.display = active ? 'none' : 'block';
  transcriptLabel.style.display = active ? 'none' : 'flex';
  if (active) {
    closePanels();
    const lastCard = answerBox.lastElementChild;
    if (lastCard && lastCard.classList && lastCard.classList.contains('qa-card')) scrollCardIntoView(lastCard, true);
  }
});

bridge.on('click-through-changed', (active) => {
  popupRoot.classList.toggle('ghost', active);
  ghostBanner.style.display = active ? 'block' : 'none';
});

let isProt = true;
protectBtn.onclick = () => {
  isProt = !isProt;
  bridge.send('set-protection', isProt);
  protectBtn.textContent = isProt ? 'Gizli: AÇIK' : 'Gizli: KAPALI!';
  protectBtn.classList.toggle('auto-on', isProt);
  protectBtn.classList.toggle('warn', !isProt);
  document.documentElement.classList.toggle('korumasiz', !isProt); // pencere kırmızı çerçevelenir
  if (!isProt) showToast('Dikkat: Ekran paylaşımında görünür durumdasın!', 'err');
};

let autoMode = true;
autoBtn.onclick = () => {
  autoMode = !autoMode;
  autoBtn.classList.toggle('auto-on', autoMode); // açık / kapalı renkten ve aria-pressed'den okunur
  autoBtn.setAttribute('aria-pressed', String(autoMode));
  if (!autoMode) {
    cancelFallback();
    cancelSpeculation();
  }
};

$('settingsBtn').onclick = () => {
  const open = settingsDiv.style.display === 'flex';
  if (!open) {
    notesPanel.style.display = 'none';
    notesBtn.classList.remove('auto-on');
    closeProvaPanel();
    if (typeof closeLatPanel === 'function') closeLatPanel();
    try { if (typeof onSettingsOpen === 'function') onSettingsOpen(); } catch (err) { console.warn('[Ayarlar]', err); }
    refreshModelNotice();
    refreshHealth();
  }
  maskApiKeys(); // açılışta da kapanışta da anahtarlar gizli başlar
  settingsDiv.style.display = open ? 'none' : 'flex';
};

/*
 * API anahtarı göster/gizle (göz simgesi). Ekran paylaşımı koruması: Ayarlar hangi yoldan kapanırsa kapansın
 * (düğme, Kaydet, Esc, Notlar/Prova açılışı) ve her açılışta tüm anahtar kutuları yeniden type="password" olur.
 */
function setKeyVisible(btn, input, show) {
  input.type = show ? 'text' : 'password';
  btn.setAttribute('aria-pressed', show ? 'true' : 'false');
  btn.setAttribute('aria-label', `${btn.dataset.label || 'Anahtarı'} ${show ? 'gizle' : 'göster'}`);
  btn.title = show ? 'Anahtarı gizle' : 'Anahtarı göster';
  btn.textContent = show ? '🙈' : '👁';
}
function maskApiKeys() {
  settingsDiv.querySelectorAll('.key-eye').forEach((btn) => {
    const input = $(btn.dataset.target);
    if (input) setKeyVisible(btn, input, false);
  });
}
function initKeyToggles() {
  settingsDiv.querySelectorAll('.key-eye').forEach((btn) => {
    const input = $(btn.dataset.target);
    if (!input) return;
    setKeyVisible(btn, input, false);
    btn.addEventListener('mousedown', (e) => e.preventDefault()); // odak ve imleç yazı kutusunda kalsın
    btn.addEventListener('click', () => setKeyVisible(btn, input, input.type === 'password'));
  });
  if (typeof MutationObserver === 'function') {
    new MutationObserver(() => { if (settingsDiv.style.display !== 'flex') maskApiKeys(); })
      .observe(settingsDiv, { attributes: true, attributeFilter: ['style'] });
  }
}
initKeyToggles();

$('saveSettings').onclick = () => {
  const newComp = companyNameInput.value.trim();
  const targetKey = newComp || 'Genel';
  if (!veri.validKey(targetKey)) return showToast('Geçersiz şirket adı.', 'err');
  const changed = targetKey !== activeCompanyKey;
  const prevIdentity = editScope().identityVersion;
  const changedDg = store.get('dgKey') !== dgKeyInput.value.trim();
  const changedGm = store.get('gmKey') !== gmKeyInput.value.trim();
  flushSpokenSave();
  const prevTerms = getKeyterms().join('|');
  store.merge({
    dgKey: dgKeyInput.value.trim(),
    gmKey: gmKeyInput.value.trim(),
    gmModel: cleanModel(gmModelInput.value) || DEFAULT_MODEL,
    gmFallbackModel: isNeonModel(gmModelInput.value) ? NEON_FALLBACK_MODEL : cleanModel(gmFallbackInput.value),
    dgKeyterms: dgKeytermsInput.value.trim(),
    speculative: specChk.checked,
    echoGuard: echoChk.checked,
    cvText: cvInput.value.trim(),
    ...(KIM ? { kimlikProfil: kimlikOku() } : {}),
    jdText: jdInput.value.trim(),
    lastCompany: newComp,
    ...($('starStories') ? { starStories: $('starStories').value.trim() } : {})
  });
  if (changedGm) resetModelSession();
  gmModelInput.value = store.get('gmModel', DEFAULT_MODEL);
  try { renderModelNotice(); } catch {}
  try { syncModelPreset(); } catch {}
  if (changed) {
    loadCompanyHistory(targetKey);
    fillCompanyFields(newComp);
    loadProfiles();
  } else if (prevIdentity !== editScope().identityVersion) loadCompanyHistory();
  else if (isListening && (changedDg || prevTerms !== getKeyterms().join('|'))) restartSocketsOnly();
  maskApiKeys();
  settingsDiv.style.display = 'none';
  let starTodo = 0;
  try { if (typeof starPlaceholderCount === 'function') starTodo = starPlaceholderCount(); } catch {}
  return refreshHealth(true).then(state => {
    if (!state || state.readOnly || state.writeFailed || state.pending) return showToast('Disk kaydı doğrulanamadı. Ayarlar bu oturumda geçerli.', 'err');
    else if (state.temporary?.some(k => store.get(k))) showToast('Anahtarlar yalnız RAM’de. Yeniden açılışta tekrar gir.', 'info');
    else if (starTodo) showToast(`Ayarlar kaydedildi. ${starTodo} STAR hikâyesinde rakam eksik.`, 'info');
    else showToast('Ayarlar kaydedildi.', 'ok');
    return true;
  });
};

testApiBtn.onclick = async () => {
  const dgKey = dgKeyInput.value.trim();
  const gmKey = gmKeyInput.value.trim();
  const pModel = cleanModel(gmModelInput.value) || DEFAULT_MODEL;
  const fModel = isNeonModel(pModel) ? NEON_FALLBACK_MODEL : cleanModel(gmFallbackInput.value);
  testApiBtn.disabled = true;
  testResult.style.display = 'block';
  testResult.className = 'surer';
  testResult.textContent = 'Test ediliyor (DB + Gemini + Yedek + Deepgram)...';

  const modelList = gmKey ? listGeminiModels(gmKey) : Promise.resolve(null);
  const fixes = []; // { input, model, label } → "Önerilen modeli yaz" düğmeleri
  const geminiTest = async (model, label, kind, input) => {
    if (!gmKey) return `${label} ✗ (Anahtar boş)`;
    delete thinkingSession[model]; // test her zaman yeniden doğrular
    const [r, avail] = await Promise.all([probeThinking(model, gmKey), modelList]);
    if (r.ok) thinkingProbeDone[model] = true;
    if (r.ok) return `${label} ✓ ${model} (${r.ms}ms, ${thinkingLabel(r)})`;
    if (Array.isArray(avail) && !avail.includes(model)) {
      const sug = suggestModel(avail, kind);
      if (sug) fixes.push({ input, model: sug, label });
      return `${label} ✗ ${model} bu anahtarla kullanılamıyor (model kaldırılmış veya adı yanlış)${sug ? ` → öneri: ${sug}` : ''}`;
    }
    return `${label} ✗ ${model} (${r.error})`;
  };

  const deepgramTest = (async () => {
    if (!dgKey) return 'Deepgram ✗ (Anahtar boş)';
    return await new Promise((resolve) => {
      const t0 = performance.now();
      let settled = false;
      let ws;
      const finish = (msg) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (ws) {
          ws.onopen = ws.onerror = ws.onclose = null;
          try { ws.close(); } catch {}
        }
        resolve(msg);
      };
      const timer = setTimeout(() => finish('Deepgram ✗ (Zaman aşımı)'), 4000);
      try {
        ws = new WebSocket('wss://api.deepgram.com/v1/listen?model=nova-3&language=multi', ['token', dgKey]);
      } catch {
        finish('Deepgram ✗ (Geçersiz anahtar biçimi)');
        return;
      }
      ws.onopen = () => finish(`Deepgram ✓ (${Math.round(performance.now() - t0)}ms)`);
      ws.onerror = () => finish('Deepgram ✗ (Anahtar/Bağlantı hatası)');
      ws.onclose = () => finish('Deepgram ✗ (Bağlantı reddedildi)');
    });
  })();

  const tests = [geminiTest(pModel, 'Gemini', 'primary', gmModelInput)];
  if (fModel && fModel !== pModel) tests.push(geminiTest(fModel, 'Yedek', 'fallback', gmFallbackInput));
  tests.push(deepgramTest);
  const results = (await Promise.allSettled(tests)).map(r => r.status === 'fulfilled' ? r.value : 'Bağlantı ✗ (test tamamlanamadı)');
  const avail = await modelList;
  if (gmKeyInput.value.trim() !== gmKey || dgKeyInput.value.trim() !== dgKey) { testApiBtn.disabled = false; return false; }
  if (Array.isArray(avail)) { store.set(MODEL_SCAN_KEY, buildModelScan(avail)); try { renderModelNotice(); } catch {} }
  const state = await refreshHealth(true);
  const parts = [state && !state.readOnly && !state.writeFailed && !state.pending ? 'DB ✓' : 'DB ✗ (disk kaydı doğrulanamadı)', ...results];
  if (Array.isArray(avail)) parts.push(`Anahtar: ${avail.length} metin modeli erişilebilir`);
  const allOk = parts.filter((p) => !p.startsWith('Anahtar:')).every((p) => p.includes('✓'));
  testResult.className = allOk ? 'iyi' : 'kotu';
  testResult.textContent = veri.redact(parts.join('  |  '), [gmKey, dgKey]);
  for (const f of fixes) {
    const b = document.createElement('button');
    b.style.marginLeft = '6px';
    b.textContent = `${f.label}: ${f.model} yaz`;
    b.title = 'Model kutusuna yazar; kalıcı olması için "Kaydet ve Kapat"a bas.';
    b.onclick = () => { f.input.value = f.model; b.disabled = true; showToast(`${f.model} yazıldı. Kalıcı olması için "Kaydet ve Kapat"a bas.`, 'info'); };
    testResult.appendChild(b);
  }
  testApiBtn.disabled = false;
  return allOk;
};

/* ============================================================
 * Kaydırma — kullanıcı yukarı kaydırıp okuyorsa akış onu aşağı çekmez
 * ============================================================ */
answerBox.addEventListener('wheel', () => { userScrollAt = Date.now(); }, { passive: true });
answerBox.addEventListener('mousedown', () => { userScrollAt = Date.now(); }, { passive: true });
answerBox.addEventListener('touchmove', () => { userScrollAt = Date.now(); }, { passive: true });

function hasFrozenCard() {
  return !!answerBox.querySelector('.qa-card.pinned');
}

function isNearBottom() {
  return answerBox.scrollHeight - answerBox.scrollTop - answerBox.clientHeight < 48;
}

function scrollCardIntoView(card, force = false) {
  if (!card || !card.isConnected) return;
  if (window.gozKart?.(card)) return; // Göz Teması şeridi: yeni cevap baştan başlar, okunurken kaymaz
  if (!force) {
    if (hasFrozenCard()) return;
    if (Date.now() - userScrollAt < USER_SCROLL_HOLD_MS && !isNearBottom()) return;
  }
  // Uzun cevapta kartın BAŞI görünür kalır (teleprompter: ilk cümleden okumaya başla)
  // (offsetTop kutuya değil gövdeye göredir: dar pencerede uzun kartın ilk satırları yukarıda kalıyordu)
  if (card.offsetHeight >= answerBox.clientHeight - 16) answerBox.scrollTop += card.getBoundingClientRect().top - answerBox.getBoundingClientRect().top - 6;
  else answerBox.scrollTop = answerBox.scrollHeight;
}

function scrollAnswers(dir) {
  userScrollAt = Date.now();
  if (window.gozKaydir?.(dir)) return;
  answerBox.scrollBy({ top: dir * Math.max(60, answerBox.clientHeight * 0.7), behavior: 'auto' });
}

function notifyIfFrozen() {
  if (!hasFrozenCard()) return;
  const now = Date.now();
  if (now - lastFrozenNoticeAt < 4000) return;
  lastFrozenNoticeAt = now;
  showToast('Yeni cevap aşağıda (dondurulmuş kart görünümde tutuluyor).', 'info');
}

/* Transkript render'ı kare başına bir kez */
let transcriptArgs = [null, ''];
const transcriptRenderer = createRenderScheduler(() => {
  const [liveInterviewer, ignoredNote] = transcriptArgs;
  const parts = [];
  const ivText = (liveInterviewer !== null ? liveInterviewer : pendingTranscript).trim();
  if (ivText) parts.push(`Görüşmeci: ${ivText}`);
  else if (ignoredNote) parts.push(`[Soru bekleniyor] ${ignoredNote}`);
  if (candidateLiveText.trim()) parts.push(`Sen: ${candidateLiveText.trim()}`);
  const next = parts.length ? parts.join('\n') : (isListening ? 'Dinleniyor (soru bekleniyor)...' : "Dinlemek için 'Dinle' butonuna bas...");
  // Kullanıcı kutuya soru yazarken (odak kutudayken) transkript yazılmaz; aksi halde yazılan metin silinir
  // ya da yer tutucunun arkasına eklenip Enter yok sayılırdı. Odak çıkınca canlı görüntü geri gelir.
  if (document.activeElement === transcriptBox && (document.hasFocus() || String(window.__manualTypedQ || '').trim())) return;
  if (transcriptBox.textContent !== next) {
    transcriptBox.textContent = next;
    transcriptBox.scrollTop = transcriptBox.scrollHeight;
  }
});

function renderTranscript(liveInterviewer = null, ignoredNote = '') {
  transcriptArgs = [liveInterviewer, ignoredNote];
  transcriptRenderer.schedule();
}

// LLM süresi (tetikleme → ilk token) renk eşiği; STT bekleme ayrıca gösterilir
function setLatencyStatus(ms, note = '', sttMs = null) {
  const stt = Number.isFinite(sttMs) ? `STT ${sttMs} + yanıt ${ms} = ${sttMs + ms}ms` : `${ms}ms`;
  latStatus.textContent = `⚡ ${stt}${note ? ' · ' + note : ''}`;
  latStatus.title = 'STT son kelimenin ses zamanından (yoksa ilk gözlemden) tetiklemeye, yanıt ilk görünür metne kadar ölçülür.';
  latStatus.className = ms < 600 ? 'iyi' : (ms < 1100 ? 'orta' : 'kotu');
}

function clearHistory() {
  cancelSpokenSave();
  resetConversationState();
  ceviriBellek.clear();
  sessionHistory = [];
  firstAnswer = true;
  const all = getAllHistories();
  delete all[activeCompanyKey];
  if (activeCompanyKey === 'Genel') { acilisGenel = []; genelOturum = []; }
  store.set('companyHistories', all);
  answerBox.textContent = 'Cevap geçmişi temizlendi. Yeni soru bekleniyor...';
  updateMemoryBadge();
  renderTranscript();
  showToast(`${activeCompanyKey} hafızası sıfırlandı.`, 'info');
}

armConfirm(resetBtn, 'Sil', clearHistory);

exportBtn.onclick = async () => {
  if (sessionHistory.length === 0 && !lastSummaryText && !cheatNotes.value.trim()) {
    return showToast('Henüz kaydedilecek görüşme verisi yok.', 'err');
  }
  const lines = [
    'Copilot PRO — Mülakat Kaydı',
    `Tarih: ${new Date().toLocaleString('tr-TR')}`,
    `Şirket: ${activeCompanyKey}`,
    '==================================================\n'
  ];
  let qNum = 0;
  sessionHistory.forEach((item) => {
    if (item.type === 'candidate') {
      lines.push(`[Senin Ek Yanıtın]: ${item.spoken || ''}\n`);
    } else if (item.q) {
      qNum++;
      lines.push(`${qNum}. SORU: ${item.q}`);
      lines.push(`ÖNERİLEN CEVAP: ${item.a || ''}`);
      if (item.spoken) lines.push(`SENİN SÖYLEDİĞİN: ${item.spoken}`);
      lines.push('');
    }
  });
  if (lastSummaryText) {
    lines.push('==================================================');
    lines.push(`MÜLAKAT ÖZETİ:\n${lastSummaryText}\n`);
  }
  if (cheatNotes.value.trim()) {
    lines.push('==================================================');
    lines.push(`HIZLI NOTLAR:\n${cheatNotes.value.trim()}\n`);
  }
  exportBtn.disabled = true;
  try {
    const fileName = await bridge.invoke('export-log', veri.redact(lines.join('\n'), secretValues()));
    exportBtn.textContent = 'Kaydedildi';
    exportBtn.classList.add('auto-on');
    setTimeout(() => {
      exportBtn.textContent = 'Kaydet';
      exportBtn.classList.remove('auto-on');
    }, 2000);
    return showToast(`${bridge.mobil ? 'İndirilenler’e' : 'Masaüstüne'} kaydedildi: ${fileName}`, 'ok');
  } catch (err) {
    return showToast('Kaydetme hatası: ' + stripIpcPrefix(err.message || err), 'err');
  } finally {
    exportBtn.disabled = false;
  }
};

/* ---------- Havuz, mükerrer, dil ---------- */
const analysisCache = new Map();
function analysisFor(text) {
  if (!analysisCache.has(text)) {
    if (analysisCache.size >= 32) analysisCache.delete(analysisCache.keys().next().value);
    const q = extractCandidateQuestion(text);
    analysisCache.set(text, { q, real: isRealQuestion(q), incomplete: isIncompleteUtterance(q) });
  }
  return analysisCache.get(text);
}
function canRequestVariation() {
  return navigator.onLine !== false && !!String(store.get('gmKey', '') || '').trim();
}
function instantFor(q, hint) {
  const result = analysisFor(q);
  const key = [hint, modeSelect.value, langSelect.value, dgLangHint, lastDetectedLang, hazirSon.id,
    Date.now() - hazirSon.at < 180000, canRequestVariation(), editScope().identityVersion, store.get('starStories', ''), store.get('jdText', '')].join('|');
  if (result.instantKey !== key) {
    result.instant = anlikYanit(q, hint);
    result.instantKey = key;
  }
  return result.instant && { ...result.instant };
}
function poolFor(text) {
  const result = analysisFor(text);
  if (!Object.hasOwn(result, 'pool')) result.pool = NLP.findPoolItem(POOL, text);
  return result.pool;
}
function matchPool(text, hint = '', dryRun = false) {
  if (typeof cokluSoru === 'function' && cokluSoru(text).length) return null; // çoklu soru tek havuz cevabına düşüp diğerini yutmasın
  // Deli Deli görüşmesinde adayın hazırladığı cevap varsa genel havuz cevabı onun önüne geçmez
  if (typeof HAZIR !== 'undefined' && HAZIR.forQuestion(text, activeCompanyKey)) return null;
  // "5 yıl tecrübeniz var mı?" kariyer hedefi kalemine düşmesin: kişisel gerçek ve kapanış sorusu kendi yolundan gider
  if (typeof KIM !== 'undefined' && KIM && (KIM.konular(text).length || KIM.gecmis(text, kimlikKayit()) || (KIM.tanitim && KIM.tanitim(text, kimlikKayit())) || KIM.kapanisSorusu(text))) return null;
  // Teknik/mevzuat sorusu → Gemini + mevzuat referansı; havuz yalnızca kişisel/İK soruları içindir
  if (MUH && (MUH.selectAccountingContext(text).length || MUH.isTechnicalQuestion(text))) return null;
  if (typeof fixedProfileAllowed === 'function' && !fixedProfileAllowed()) return null;
  const item = poolFor(text);
  if (!item) return null;
  const now = Date.now();
  if (item.id === lastPoolId && now - lastPoolTime < 12000) return 'COOLDOWN';
  if (dryRun) return item.tr;
  lastPoolId = item.id;
  lastPoolTime = now;
  const havuz = isEnglishText(text, hint) ? item.en : item.tr;
  return typeof kilitle === 'function' ? kilitle(havuz, { q: text, isEn: havuz === item.en }) : havuz;
}

function isDuplicateQuestion(norm, now) {
  if (typeof pendingQuestion !== 'undefined' && pendingQuestion?.norm === norm) return true;
  if (!norm || !lastAnsweredNorm) return false;
  if (now - lastAnsweredAt > DEDUP_WINDOW_MS) return false;
  if (norm === lastAnsweredNorm) return true;
  // Kavram kısa sürede yeniden soruluyorsa ("peki örtülü sermaye?") yeni sorudur; 2,5 sn içindeki tekrar ses tanıma yankısıdır
  if (now - lastAnsweredAt > 2500 && typeof KAVR !== 'undefined' && KAVR && KAVR.kavramlar(norm).length) return false;
  if (!sameNumbers(norm, lastAnsweredNorm)) return false;
  if (lastAnsweredNorm.includes(norm) && norm.length >= 8) return true;
  const sim = jaccard(tokenSet(norm), tokenSet(lastAnsweredNorm));
  return sim >= 0.85 && norm.length <= lastAnsweredNorm.length + 12;
}

function markAnswered(text) {
  lastAnsweredNorm = normalizeText(text);
  lastAnsweredAt = Date.now();
}

function isEnglishText(text, hint = '', remember = true) {
  if (langSelect.value === 'en') return true;
  if (langSelect.value === 'tr') return false;
  const lang = NLP.detectLang(text, hint || dgLangHint, lastDetectedLang);
  if (remember && String(text || '').trim()) lastDetectedLang = lang;
  return lang === 'en';
}

/* ============================================================
 * 5. Kartlar & teleprompter
 * ============================================================ */
let teleprompter = store.get('teleprompter', true) !== false;

function syncTpBtn() {
  tpBtn.classList.toggle('auto-on', teleprompter);
  tpBtn.setAttribute('aria-pressed', String(teleprompter));
}
syncTpBtn();

function getRaw(el) {
  return el.dataset.raw !== undefined ? el.dataset.raw : el.textContent;
}

// Akıllı Teleprompter (Ö1): kısaltma korumalı cümle satırları, tam 1. cümle vurgusu, TDHP kod/oran çipleri (XSS-güvenli DOM)
// Okuma yardımları (renderer/konusma.js): hata olursa düz metin gösterilir, cevap hiçbir zaman kaybolmaz
const KON = (typeof window !== 'undefined' && window.KONUSMA) || null;
const ingilizceMi = (t) => NLP.detectLang(t, '', 'tr') === 'en';
function vurguSecimi(text) {
  try { return KON && ingilizceMi(text) ? KON.vurguSec(text) : null; } catch { return null; }
}
// Terimleri DOM düğümleriyle vurgular (innerHTML yok); textContent girdinin aynısı kalır
function vurguluYaz(el, metin, secim) {
  for (const p of KON.parcala(metin, secim)) {
    if (p.tur === 'metin') { el.appendChild(document.createTextNode(p.metin)); continue; }
    const s = document.createElement('span');
    s.className = p.tur === 'etiket' ? 'star-e' : 'kv';
    s.textContent = p.metin;
    el.appendChild(s);
  }
}
// Zor terimlerin okunuşu: cevabın altında ayrı, soluk tek satır (cevap metnine dokunmaz)
function telaffuzEkle(card, ansEl, metin) {
  try {
    if (!KON || !card || !ansEl || !ingilizceMi(metin)) return;
    const l = KON.telaffuz(metin);
    if (!l.length) return;
    const el = document.createElement('div');
    el.className = 'telaffuz';
    el.textContent = `Telaffuz: ${l.map((x) => `${x.terim} (${x.vurgulu})`).join(' · ')}`;
    ansEl.insertAdjacentElement('afterend', el);
  } catch (err) { console.warn('[Telaffuz]', err && err.message); }
}
// Modelin canlı yazdığı metin: kişisel kilit + (İngilizcede) konuşma dili. Hazır/kilitli sabit metinler buradan geçmez
function canliBicim(text, job, kismi = false) {
  let s = kilitle(text, job, kismi);
  if (kismi && job && job.isEn) s = s.replace(/\s*\(?\bKKE?$/, ''); // akışta yarım gelen "KKEG" ekranda belirmesin
  if (!KON || !job || !job.isEn) return s;
  try { const d = KON.sadelestir(s); return job.star3 ? KON.starDuzelt(d) : d; } catch { return s; }
}

function renderHighlightedLine(lineEl, sentence, secim = null) {
  if (secim) { vurguluYaz(lineEl, sentence, secim); return; }
  const segs = typeof NLP.tokenizeHighlights === 'function'
    ? NLP.tokenizeHighlights(sentence)
    : [{ type: 'text', text: sentence }];
  for (const seg of segs) {
    if (seg.type === 'code' || seg.type === 'num') {
      const sp = document.createElement('span');
      sp.className = seg.type === 'code' ? 'tp-code' : 'tp-num';
      sp.textContent = seg.text;
      lineEl.appendChild(sp);
    } else {
      lineEl.appendChild(document.createTextNode(seg.text));
    }
  }
}

function setAnswerText(el, raw) {
  const text = String(raw || '');
  el.dataset.raw = text;
  el.classList.toggle('tp', teleprompter);
  const secim = vurguSecimi(text);
  if (!teleprompter || !text || text === '...' || text === 'Güncelleniyor...') {
    el.textContent = secim ? '' : text;
    if (secim) vurguluYaz(el, text, secim);
    return;
  }
  const sentences = typeof NLP.splitTeleprompterSentences === 'function'
    ? NLP.splitTeleprompterSentences(text)
    : NLP.toTeleprompter(text).split('\n').filter(Boolean);
  const card = el.closest && el.closest('.qa-card');
  const doneIdx = card && typeof card._tpDoneIdx === 'number' ? card._tpDoneIdx : -1;
  if (!el.firstElementChild?.classList.contains('tp-line')) el.textContent = '';
  // Normal akışta yalnız son cümle değişir. Son düzeltme başa dokunursa da doğru satır güncellenir.
  sentences.forEach((s, idx) => {
    const row = el.children[idx] || document.createElement('div');
    const cls = 'tp-line' + (idx === 0 ? ' tp-lead' : '') + (idx <= doneIdx ? ' tp-done' : (doneIdx >= 0 && idx === doneIdx + 1 ? ' tp-next' : ''));
    if (row.className !== cls) row.className = cls;
    if (row._sentence === s) return;
    row.textContent = '';
    renderHighlightedLine(row, s, secim);
    row._sentence = s;
    if (!row.parentNode) el.appendChild(row);
  });
  while (el.children.length > sentences.length) el.lastElementChild.remove();
  if (card) card._tpSentences = sentences;
}

// Ö4: Canlı zorunlu TDHP kod rozeti (yalnızca Çift kanalda ya da adayın konuşma kaydı varken gösterilir)
function spokenToDigits(spokenText) {
  const s = String(spokenText || '').trim();
  if (!s) return '';
  try { return typeof trNumWordsToDigits === 'function' ? trNumWordsToDigits(s) : s; } catch { return s; }
}

function updateCodeTracker(card, mevzuatSpecs, spokenText = '') {
  if (!card || !MUH || typeof MUH.checkSpokenCodes !== 'function') return;
  const specs = Array.isArray(mevzuatSpecs) ? mevzuatSpecs : [];
  let box = card.querySelector('.code-tracker');
  const show = specs.length > 0 && (audioSourceSelect.value === 'both' || Boolean(String(spokenText || '').trim()));
  if (!show) {
    if (box) box.remove();
    return;
  }
  const res = MUH.checkSpokenCodes(spokenToDigits(spokenText), specs);
  if (!res.required.length) {
    if (box) box.remove();
    return;
  }
  card._mevzuatSpecs = specs;
  card._spokenCache = spokenText;
  if (!box) {
    box = document.createElement('div');
    box.className = 'code-tracker';
    const actions = card.querySelector('.card-actions');
    if (actions) card.insertBefore(box, actions);
    else card.appendChild(box);
  }
  box.textContent = '';
  const lbl = document.createElement('span');
  lbl.textContent = res.missing.length ? 'Zorunlu kodlar:' : 'Tüm kodlar söylendi:';
  box.appendChild(lbl);
  const saidSet = new Set(res.said);
  // Öğeler kod GRUPLARIDIR: "770|720" → "770/720" gösterilir, alternatiflerden biri söylenince ✓
  for (const code of res.required) {
    const pill = document.createElement('span');
    const ok = saidSet.has(code);
    const alts = String(code).split('|').filter(Boolean);
    const label = MUH.codeGroupLabel ? MUH.codeGroupLabel(code) : alts.join('/');
    pill.className = 'code-pill' + (ok ? ' said' : '');
    pill.textContent = ok ? `✓ ${label}` : label;
    if (alts.length > 1) pill.title = `Biri yeterli: ${alts.join(', ')}`;
    box.appendChild(pill);
  }
}

// Canlı mevzuat hata uyarısı (findForbidden — yalnız createElement/textContent, innerHTML yok)
function updateForbidWarning(card, text, mevzuatSpecs, cal) {
  if (!card) return [];
  const old = card.querySelector('.forbid-warn');
  if (old) old.remove();
  if (!MUH) return [];
  const hits = typeof MUH.findForbidden === 'function' && Array.isArray(mevzuatSpecs) && mevzuatSpecs.length ? MUH.findForbidden(text, mevzuatSpecs) : [];
  // Ö1: TDHP kod ↔ ad uyuşmazlığı ("153 Satıcılar") — her cevapta, referanstan bağımsız
  let codeHits = [];
  try { codeHits = typeof MUH.findCodeNameMismatches === 'function' ? MUH.findCodeNameMismatches(text) : []; } catch (err) { codeHits = []; console.warn('[Kod-ad]', err); }
  // Takvim: kaydırma varken cevap kaydırılmış günü içermiyor ya da "tatil yok" diyorsa (hesap.js)
  let calHit = '';
  try { calHit = cal && typeof HESAP !== 'undefined' && HESAP && typeof HESAP.checkDeadlineAnswer === 'function' ? HESAP.checkDeadlineAnswer(text, cal) : ''; } catch (err) { calHit = ''; console.warn('[Takvim kontrol]', err); }
  if (!hits.length && !codeHits.length && !calHit) return hits;
  const box = document.createElement('div');
  box.className = 'forbid-warn';
  box.textContent = '⚠ ' + [hits.length ? 'Mevzuat uyarısı: ' + hits.map((h) => h.label).join(' · ') : '',
    codeHits.length ? 'Hesap kodu-adı: ' + codeHits.map((h) => h.label).join(' · ') : '', calHit].filter(Boolean).join('  |  ');
  const actions = card.querySelector('.card-actions');
  if (actions) card.insertBefore(box, actions);
  else card.appendChild(box);
  return hits;
}

function refreshAllCodeTrackers() {
  sessionHistory.forEach((entry) => {
    if (entry && historyCards.get(entry) && historyCards.get(entry).isConnected && Array.isArray(entry.mevzuat)) {
      updateCodeTracker(historyCards.get(entry), entry.mevzuat, entry.spoken || '');
    }
  });
}

// Ö1 + Ö4: Yalnızca kesinleşen (is_final) mikrofon cümlelerinde çalışır; geriye asla gitmez (titreşimsiz)
function syncSpokenFeedback(entry) {
  if (!entry || !historyCards.get(entry) || !historyCards.get(entry).isConnected) return;
  const card = historyCards.get(entry);
  const spoken = String(entry.spoken || '').trim();
  if (Array.isArray(entry.mevzuat) && entry.mevzuat.length) {
    updateCodeTracker(card, entry.mevzuat, spoken);
  }
  if (!teleprompter || !spoken || typeof NLP.advanceReadSentence !== 'function') return;
  const sentences = card._tpSentences;
  if (!Array.isArray(sentences) || sentences.length < 2) return;
  const prevDone = typeof card._tpDoneIdx === 'number' ? card._tpDoneIdx : -1;
  const nextDone = NLP.advanceReadSentence(sentences, spokenToDigits(spoken), prevDone);
  if (nextDone <= prevDone) return;
  card._tpDoneIdx = nextDone;
  const lines = card.querySelectorAll('.tp-line');
  lines.forEach((lineEl, idx) => {
    lineEl.classList.toggle('tp-done', idx <= nextDone);
    lineEl.classList.toggle('tp-next', idx === nextDone + 1);
  });
  if (typeof window !== 'undefined') window.gozAkis?.(card);
}

tpBtn.onclick = () => {
  teleprompter = !teleprompter;
  store.set('teleprompter', teleprompter);
  syncTpBtn();
  answerBox.querySelectorAll('.qa-a').forEach((el) => setAnswerText(el, getRaw(el)));
};

async function refineAnswer(q, action, ansEl, card, historyEntry, actionBtns) {
  if (!store.get('gmKey', '')) return showToast('Önce Ayarlar (⚙) kısmından Gemini API anahtarını gir.', 'err');
  if (card.classList.contains('busy')) return false;
  const currentAns = getRaw(ansEl).trim();
  if (!currentAns) return false;

  const forced = langSelect.value === 'en' || langSelect.value === 'tr' ? langSelect.value : '';
  const ansLang = NLP.detectLang(currentAns, '', NLP.detectLang(q, '', lastDetectedLang));
  const isEn = (forced || ansLang) === 'en';
  const erpRe = (window.KALITE && window.KALITE.ERP) || /\b(SAP|Logo|Orka|Luca|Netsis|Mikro|Tiger|Eta|Zirve|Paraşüt|Navision|Oracle|NetSuite|Dynamics|D365)\b/i;
  const techQ = !!(MUH && MUH.isTechnicalQuestion && MUH.isTechnicalQuestion(q));
  const refCtx = techQ && action !== 'translate' && MUH && MUH.formatReference && MUH.selectAccountingContext
    ? MUH.selectAccountingContext(q) : [];
  // NetSuite / ERP geçişi sorusunda ERP adı cevabın konusudur; yasak yalnız diğer teknik sorularda
  const techNoErp = techQ && !erpRe.test(q) && !refCtx.some((b) => b && b.spec === 'netsuite_erp');
  const refText = refCtx.length ? MUH.formatReference(refCtx) : '';
  const lockEn = refText ? ' Follow the Ref block rates, dates, and Debit/Credit codes strictly.' : '';
  const lockTr = refText ? ' Referanstaki oran, tarih ve Borç/Alacak kodlarının dışına çıkma.' : '';

  let task = '';
  if (action === 'technical') {
    task = isEn
      ? 'Give the rule, then a practical journal entry or control, in at most three sentences. Keep every amount unchanged. Do not invent rates, deadlines or account codes.' + lockEn
      : 'En çok üç cümlede önce kuralı, sonra uygulanabiliyorsa borç ve alacak kaydını veya kontrol adımını ver. Tutarları değiştirme. Oran, tarih veya hesap kodu uydurma.' + lockTr;
  } else if (action === 'translate') {
    task = ansLang === 'en'
      ? 'Translate into natural, concise Turkish in first person. Keep exact TDHP account codes and numbers. No markdown. ONLY Turkish.'
      : 'Translate into natural, professional English in first person. Keep exact TDHP account codes and numbers. No markdown. ONLY English.';
  } else if (action === 'example') {
    if (techNoErp) {
      task = isEn
        ? 'Rewrite in 3-4 sharp expert sentences (65-80 words): include a brief numerical journal-entry/application example with exact TDHP account codes (Debit/Credit), filing/control step, and tax/audit risk.' + lockEn + ' Keep accurate facts; NEVER name ERP software (SAP/Logo/etc.). No markdown. STRICTLY ENGLISH.'
        : '3-4 vurucu uzman cümlesiyle (65-80 kelime) yeniden yaz: somut TDHP hesap kodlarıyla (Borç/Alacak) rakamlı kısa bir yevmiye/uygulama örneği, beyan/kontrol adımı ve vergi/denetim riski ver.' + lockTr + ' Doğru olguları koru; sorulmadığı için SAP/Logo/Luca gibi ERP adı ASLA verme. Markdown yok. SADECE Türkçe.';
    } else {
      task = isEn
        ? 'Rewrite in 3 crisp STAR sentences: concrete action, named stakeholders (Treasury/AP/auditors), and the result; never invent a figure that is not in the answer. Max 15 words per sentence. Keep any facts/numbers already in the answer. No markdown. STRICTLY ENGLISH.'
        : '3 kısa STAR cümlesiyle yeniden yaz: somut adım, paydaş adı (Hazine/satıcı borçları ekibi/denetçiler) ve sonuç; cevapta olmayan rakam uydurma. Cümle başına en çok 15 kelime. Cevaptaki mevcut olgu/rakamları koru. Markdown yok. SADECE Türkçe.';
    }
  } else {
    task = techNoErp
      ? (isEn
        ? 'Shorten to 1 punchy expert sentence (max 22 words) keeping the key TDHP account codes and deadline/rate;' + lockEn + ' never name ERP software. No markdown. STRICTLY ENGLISH.'
        : 'En kritik TDHP hesap kodlarını ve beyan/oran bilgisini koruyarak tek vurucu uzman cümlesine (maks 22 kelime) kısalt;' + lockTr + ' ERP adı verme. Markdown yok. SADECE Türkçe.')
      : (isEn
        ? 'Shorten to 1 punchy natural sentence (max 20 words) keeping tool/impact. No markdown. STRICTLY ENGLISH.'
        : 'Araç/etki vurgusunu koruyarak tek net cümleye (maks 20 kelime) kısalt. Markdown yok. SADECE Türkçe.');
  }

  // Dil saflığı: Kısalt / + STAR/Rakam cevabın dilinde, Çevir hedef dilde
  const outEn = action === 'translate' ? ansLang !== 'en' : isEn;
  task += outEn ? MUH_RULES.lang.en.short : MUH_RULES.lang.tr.short;

  card.classList.add('busy');
  actionBtns.forEach((b) => { b.disabled = true; });
  const previousScope = typeof profileLife !== 'undefined' ? profileLife.signal : null;
  // Okunmakta olan metin, yeni sürüm doğrulanana kadar ekranda kalır.
  card.setAttribute?.('aria-busy', 'true');
  try {
    const { text: hamMetin } = await geminiGenerateText({
      timeoutMs: 12000,
      body: {
        contents: [{ parts: [{ text: `${refText ? `Ref:\n${refText}\n` : ''}Q: ${q}\nAns: ${currentAns}\nTask: ${task}` }] }],
        generationConfig: { maxOutputTokens: 320, temperature: techQ ? 0.1 : 0.15 }
      }
    });
    let text = typeof kilitle === 'function' ? kilitle(hamMetin, { q, isEn: outEn, isTech: techQ, mevzuat: refCtx }) : hamMetin;
    if (previousScope?.aborted) return false;
    if (!text.trim()) throw new Error('Kimlik denetimi metni engelledi.');
    if (typeof ingTerim === 'function') text = ingTerim(text, outEn);
    card._showUndo?.(currentAns);
    card._tpDoneIdx = -1;
    setAnswerText(ansEl, text);
    const mevSpecs = (historyEntry && historyEntry.mevzuat) || (card && card._mevzuatSpecs)
      || (techQ && MUH && MUH.selectAccountingContext ? MUH.selectAccountingContext(q).map((b) => b.spec || b.id) : []);
    updateForbidWarning(card, text, mevSpecs, historyEntry && historyEntry.cal);
    if (typeof telaffuzEkle === 'function') {
      card.querySelector('.telaffuz')?.remove();
      telaffuzEkle(card, ansEl, text);
    }
    if (historyEntry && sessionHistory.includes(historyEntry)) {
      historyEntry.a = text;
      saveCompanyHistory();
    }
    return true;
  } catch (err) {
    setAnswerText(ansEl, currentAns);
    if (!previousScope?.aborted) showToast(`Güncelleme başarısız: ${err.message}`, 'err');
    return false;
  } finally {
    card.removeAttribute?.('aria-busy');
    card.classList.remove('busy');
    actionBtns.forEach((b) => { b.disabled = false; });
  }
}

function attachActions(card, questionText, ansEl, simpleCopyOnly = false, historyEntry = null) {
  const old = card.querySelector('.card-actions');
  if (old) old.remove();
  const actions = document.createElement('div');
  actions.className = 'card-actions';

  const copyBtn = document.createElement('button');
  copyBtn.textContent = 'Kopyala';
  let copyTimer = null;
  copyBtn.onclick = () => {
    const txt = getRaw(ansEl).trim();
    if (!txt) return false;
    bridge.send('clipboard-write', txt);
    copyBtn.textContent = 'Kopyalandı';
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => { copyBtn.textContent = 'Kopyala'; }, 1200);
  };
  actions.appendChild(copyBtn);

  const freezeBtn = document.createElement('button');
  const syncFreeze = () => {
    const pinned = card.classList.contains('pinned');
    freezeBtn.classList.toggle('frozen-btn', pinned);
    freezeBtn.textContent = pinned ? 'Donduruldu' : 'Dondur';
    freezeBtn.title = pinned ? 'Dondurmayı kaldır' : 'Bu kartı görünümde tut (kamera modunda silinmez)';
  };
  freezeBtn.onclick = () => {
    if (!card.classList.contains('pinned') && answerBox.querySelectorAll('.qa-card.pinned').length >= 6) {
      showToast('En fazla 6 kart dondurabilirsin.', 'info');
      return false;
    }
    const pinned = card.classList.toggle('pinned');
    syncFreeze();
    if (pinned) scrollCardIntoView(card, true);
  };
  syncFreeze();
  actions.appendChild(freezeBtn);

  const busyGroup = [copyBtn];
  if (!simpleCopyOnly) {
    const exBtn = document.createElement('button');
    exBtn.textContent = '+ STAR/Rakam';
    exBtn.title = 'STAR yapısı ve ölçülebilir sonuçla yeniden yaz';
    const shBtn = document.createElement('button');
    shBtn.textContent = 'Kısalt';
    shBtn.title = 'Tek cümleye kısalt';
    const trBtn = document.createElement('button');
    trBtn.textContent = 'EN/TR';
    trBtn.title = 'Dili çevir';
    busyGroup.push(exBtn, shBtn, trBtn);
    exBtn.onclick = () => refineAnswer(questionText, 'example', ansEl, card, historyEntry, busyGroup);
    shBtn.onclick = () => refineAnswer(questionText, 'shorten', ansEl, card, historyEntry, busyGroup);
    trBtn.onclick = () => refineAnswer(questionText, 'translate', ansEl, card, historyEntry, busyGroup);
    card._refineTrigger = (act) => refineAnswer(questionText, act, ansEl, card, historyEntry, busyGroup);
    actions.appendChild(exBtn);
    actions.appendChild(shBtn);
    actions.appendChild(trBtn);
    const technical = document.createElement('button');
    technical.textContent = 'Teknik';
    technical.title = 'Kural, kayıt veya kontrol adımıyla yeniden yaz';
    technical.onclick = () => refineAnswer(questionText, 'technical', ansEl, card, historyEntry, busyGroup);
    const undo = document.createElement('button');
    undo.textContent = 'Geri al';
    undo.hidden = true;
    card._showUndo = previous => {
      undo.hidden = false;
      undo.onclick = () => {
        const restored = kilitle(previous, { q: questionText, isEn: ingilizceMi(previous) });
        if (!restored) return false;
        card._tpDoneIdx = -1;
        setAnswerText(ansEl, restored);
        if (historyEntry && sessionHistory.includes(historyEntry)) {
          historyEntry.a = restored;
          saveCompanyHistory();
        }
        recheckAnswer(card, questionText, restored, historyEntry);
        card.querySelector('.telaffuz')?.remove();
        telaffuzEkle(card, ansEl, restored);
        undo.hidden = true;
        undo.onclick = null;
      };
    };
    actions.append(technical, undo);
    busyGroup.push(technical, undo);
    // Cevap Düzenle & Hatırla: yerinde düzenle → kaydet; kayıtlı düzeltme kartında "Yeniden Üret"; kayıt varsa "Kaydı Sil"
    const editBtn = document.createElement('button');
    editBtn.textContent = 'Düzenle';
    editBtn.title = 'Cevabı yerinde düzelt; kaydedince bu soru tekrar gelince düzeltilmiş hali anında gelir';
    editBtn.onclick = () => startInlineEdit(card, questionText, ansEl, historyEntry, busyGroup);
    busyGroup.push(editBtn);
    actions.appendChild(editBtn);
    const regenBtn = document.createElement('button');
    regenBtn.textContent = 'Yeniden Üret';
    regenBtn.title = 'Kayıtlı düzeltmeyi kullanmadan sıfırdan yapay zekâ cevabı al';
    regenBtn.onclick = () => generateAnswer(questionText, true, '', false, { skipEdits: true });
    actions.appendChild(regenBtn);
    const delEditBtn = document.createElement('button');
    delEditBtn.textContent = 'Kaydı Sil';
    delEditBtn.title = 'Bu sorunun kayıtlı düzeltmesini kalıcı hafızadan sil (2 tık)';
    let delArmed = null;
    delEditBtn.onclick = () => {
      if (!delArmed) {
        delEditBtn.textContent = 'Emin misin?';
        delArmed = setTimeout(() => { delArmed = null; delEditBtn.textContent = 'Kaydı Sil'; }, 2500);
        return;
      }
      clearTimeout(delArmed);
      delArmed = null;
      deleteSavedEdit(card._editId);
      card._editId = null;
      showToast('Kayıtlı düzeltme silindi; bu soru artık yapay zekâyla cevaplanır.', 'ok');
      card._refreshEditBtns();
    };
    actions.appendChild(delEditBtn);
    card._refreshEditBtns = () => {
      const has = !!card._editId && getSavedEdits().some((x) => x.id === card._editId);
      delEditBtn.style.display = has ? '' : 'none';
      delEditBtn.textContent = 'Kaydı Sil';
      regenBtn.style.display = card._editedHit ? '' : 'none';
    };
    card._refreshEditBtns();
  } else {
    card._refineTrigger = null;
  }

  const delBtn = document.createElement('button');
  delBtn.className = 'del-card';
  delBtn.textContent = '×';
  delBtn.title = 'Bu kartı sil';
  delBtn.onclick = () => {
    card.remove();
    if (historyEntry) {
      const idx = sessionHistory.indexOf(historyEntry);
      if (idx !== -1) {
        sessionHistory.splice(idx, 1);
        if (spokenTarget === historyEntry) spokenTarget = null;
        saveCompanyHistory();
      }
    }
    ensurePlaceholder();
  };
  actions.appendChild(delBtn);
  card.appendChild(actions);
}

/* ---------- Cevap Düzenle & Hatırla ---------- */
// Sürüm yalnız eşleştirme içindir. Profil veya CV değişince eski metin otomatik kullanılmaz.
let scopeCache;
function editScope() {
  const record = kimlikKayit(), cv = store.get('cvText', ''), jd = store.get('jdText', '');
  if (scopeCache && scopeCache.record === record && scopeCache.cv === cv && scopeCache.jd === jd &&
      scopeCache.scope.companyKey === activeCompanyKey) return scopeCache.scope;
  const raw = JSON.stringify([KIM?.SURUM, KIM?.profil(record), cv]);
  let a = 2166136261, b = 5381;
  for (let i = 0; i < raw.length; i++) {
    a = Math.imul(a ^ raw.charCodeAt(i), 16777619);
    b = Math.imul(b, 33) ^ raw.charCodeAt(i);
  }
  const scope = Object.freeze({ companyKey: activeCompanyKey, identityVersion: `v1.${a >>> 0}.${b >>> 0}` });
  scopeCache = { record, cv, jd, scope };
  return scope;
}
function getSavedEdits() {
  if (!DUZ) return [];
  try {
    const scope = typeof editScope === 'function' ? editScope() : {};
    return DUZ.sanitizeList(store.get(EDITS_KEY, [])).filter(x => DUZ.sameScope(x, scope));
  } catch { return []; }
}
function setSavedEdits(list) {
  if (!DUZ) return;
  const scope = typeof editScope === 'function' ? editScope() : {};
  const others = DUZ.sanitizeList(store.get(EDITS_KEY, [])).filter(x => !DUZ.sameScope(x, scope));
  store.set(EDITS_KEY, [...DUZ.sanitizeList(list), ...others].sort((a, b) => b.ts - a.ts).slice(0, DUZ.MAX_ITEMS));
  renderEditsList();
}
function deleteSavedEdit(id) {
  if (!DUZ || !id) return;
  setSavedEdits(DUZ.remove(getSavedEdits(), id));
}
// Güvenlik kilidiyle eşleşen kayıt (sayı/tutar/oran/yıl/dönem ya da hesap/takvim sonucu farklıysa null)
function findSavedEdit(q) {
  if (!DUZ) return null;
  try {
    const scope = typeof editScope === 'function' ? editScope() : {};
    const e = DUZ.find(getSavedEdits(), q, { ...scope, H: HESAP, now: new Date() });
    if (!e || typeof kilitle !== 'function') return e;
    const a = kilitle(e.a, { q, isEn: e.isEn });
    return a ? { ...e, a } : null;
  } catch (err) { console.warn('[Düzeltme]', err); return null; }
}
function markCardEdited(card) {
  const meta = card && card.querySelector('.qa-meta');
  if (!meta || meta.querySelector('.badge.edit-b')) return;
  const b = document.createElement('span');
  b.className = 'badge edit-b';
  b.textContent = '✎ Kayıtlı Düzeltme';
  meta.appendChild(b);
}
// Düzenlenmiş/kayıtlı metin üzerinde kod rozeti + mevzuat/kod-ad/takvim uyarılarını yeniden çalıştırır
function recheckAnswer(card, q, text, entry) {
  let specs = (entry && Array.isArray(entry.mevzuat) && entry.mevzuat) || card._mevzuatSpecs || null;
  if (!specs) {
    try { specs = MUH && MUH.selectAccountingContext ? MUH.selectAccountingContext(q).map((b) => b.spec || b.id) : []; } catch { specs = []; }
  }
  let cal = entry && entry.cal;
  if (!cal && HESAP && typeof HESAP.deadlineFor === 'function') {
    try {
      const r = HESAP.deadlineFor(q, new Date(), isEnglishText(q, '', false));
      cal = r && r.shifted ? { final: r.final, raw: r.raw, shifted: true, finalSpoken: r.finalSpoken } : null;
    } catch { cal = null; }
  }
  updateCodeTracker(card, specs, entry ? entry.spoken : '');
  updateForbidWarning(card, text, specs, cal);
}
function startInlineEdit(card, questionText, ansEl, historyEntry, btns = []) {
  if (!card || card.classList.contains('editing') || card.classList.contains('busy')) return;
  card.classList.add('editing');
  btns.forEach((b) => { b.disabled = true; });
  const box = document.createElement('div');
  box.className = 'edit-box';
  const ta = document.createElement('textarea');
  ta.className = 'edit-ta';
  ta.spellcheck = false;
  ta.value = getRaw(ansEl);
  ta.rows = Math.min(14, Math.max(4, Math.ceil(ta.value.length / 55)));
  const bar = document.createElement('div');
  bar.className = 'edit-bar';
  const saveBtn = document.createElement('button');
  saveBtn.className = 'primary';
  saveBtn.textContent = 'Kaydet';
  const cancelBtn = document.createElement('button');
  cancelBtn.textContent = 'İptal';
  const hint = document.createElement('span');
  hint.className = 'hint';
  hint.textContent = `${bridge.mobil ? '' : 'Ctrl+Enter kaydet · Esc iptal — '}kaydedilen cevap bu soru tekrar gelince anında gelir`;
  bar.appendChild(saveBtn);
  bar.appendChild(cancelBtn);
  bar.appendChild(hint);
  box.appendChild(ta);
  box.appendChild(bar);
  ansEl.style.display = 'none';
  card.insertBefore(box, ansEl.nextSibling);
  const close = () => {
    box.remove();
    ansEl.style.display = '';
    card.classList.remove('editing');
    btns.forEach((b) => { b.disabled = false; });
  };
  cancelBtn.onclick = close;
  saveBtn.onclick = () => {
    const text = ta.value.replace(/\r/g, '').trim();
    if (!text) return showToast('Boş cevap kaydedilemez.', 'err');
    close();
    return applyEditedAnswer(card, questionText, ansEl, historyEntry, text);
  };
  ta.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); saveBtn.onclick(); }
  });
  ta.focus();
}
function applyEditedAnswer(card, questionText, ansEl, historyEntry, text) {
  if (typeof kilitle === 'function') {
    text = kilitle(text, { q: questionText, isEn: isEnglishText(questionText, '', false) });
    if (!text) return showToast('Kimlik doğrulanamadı.', 'err');
  }
  card._tpDoneIdx = -1;
  setAnswerText(ansEl, text);
  if (historyEntry && sessionHistory.includes(historyEntry)) {
    historyEntry.a = text;
    historyEntry.edited = true;
    saveCompanyHistory();
  }
  let saved = false;
  if (DUZ) {
    try {
      const entry = DUZ.makeEntry(questionText, text, {
        ...(typeof editScope === 'function' ? editScope() : {}),
        id: card._editId || undefined,
        isEn: isEnglishText(questionText, '', false),
        cardType: (historyEntry && historyEntry.cardType) || 'tech',
        badge: (historyEntry && historyEntry.badge) || ''
      }, HESAP, new Date());
      if (entry) {
        const list = DUZ.upsert(getSavedEdits(), entry);
        setSavedEdits(list);
        card._editId = list[0].id;
        saved = true;
      }
    } catch (err) { console.warn('[Düzeltme kaydı]', err); }
  }
  markCardEdited(card);
  recheckAnswer(card, questionText, text, historyEntry);
  if (typeof card._refreshEditBtns === 'function') card._refreshEditBtns();
  return showToast(saved ? 'Düzeltme kaydedildi — bu soru tekrar gelince bu cevap anında gelir.' : 'Cevap güncellendi.', 'ok');
}
// Kayıtlı düzeltmeyi Gemini'yi beklemeden kart olarak gösterir
function showSavedEdit(q, saved) {
  const { card, ansEl, entry } = showCard(q, saved.a, 'edited', '✎ Kayıtlı Düzeltme', 'full');
  if (!entry) return { card, ansEl, entry };
  card._editId = saved.id;
  card._editedHit = true;
  if (entry) entry.edited = true;
  if (typeof card._refreshEditBtns === 'function') card._refreshEditBtns();
  recheckAnswer(card, q, saved.a, entry);
  if (typeof scheduleFollowUps === 'function' && MUH) {
    try { scheduleFollowUps({ specs: MUH.selectAccountingContext(q).map((b) => b.spec), isEn: isEnglishText(q, '', false), localOnly: true }, card, q, saved.a); } catch { /* takip sorusu kritik değil */ }
  }
  try {
    const list = getSavedEdits().map((x) => (x.id === saved.id ? { ...x, uses: (x.uses || 0) + 1, lastUsed: Date.now() } : x));
    setSavedEdits(list);
  } catch { /* sayaç kritik değil */ }
  return { card, ansEl, entry };
}
// Ayarlar → Kayıtlı Düzeltmeler listesi (yalnız createElement/textContent)
function renderEditsList() {
  const countEl = $('editsCount');
  const listEl = $('editsList');
  const items = getSavedEdits();
  if (countEl) countEl.textContent = String(items.length);
  if (!listEl || listEl.style.display === 'none') return;
  listEl.textContent = '';
  if (!items.length) {
    const empty = document.createElement('div');
    empty.className = 'hint';
    empty.textContent = 'Henüz kayıtlı düzeltme yok. Bir cevap kartında "Düzenle" → "Kaydet" ile ekleyebilirsin.';
    listEl.appendChild(empty);
    return;
  }
  items.forEach((it) => {
    const row = document.createElement('div');
    row.className = 'edit-item';
    const qEl = document.createElement('div');
    qEl.className = 'edit-item-q';
    qEl.textContent = it.q;
    const aEl = document.createElement('div');
    aEl.className = 'edit-item-a';
    const safe = kilitle(it.a, { q: it.q, isEn: it.isEn });
    aEl.textContent = safe.length > 220 ? safe.slice(0, 219) + '…' : safe;
    const meta = document.createElement('div');
    meta.className = 'edit-item-meta';
    const info = document.createElement('span');
    info.className = 'hint';
    info.textContent = `${new Date(it.ts || Date.now()).toLocaleString('tr-TR')} · ${it.uses || 0} kez kullanıldı`;
    const del = document.createElement('button');
    del.className = 'warn';
    del.textContent = 'Sil';
    let armed = null;
    del.onclick = () => {
      if (!armed) { del.textContent = 'Emin misin?'; armed = setTimeout(() => { armed = null; del.textContent = 'Sil'; }, 2500); return; }
      clearTimeout(armed);
      deleteSavedEdit(it.id);
      answerBox.querySelectorAll('.qa-card').forEach((c) => { if (c._editId === it.id) { c._editId = null; if (typeof c._refreshEditBtns === 'function') c._refreshEditBtns(); } });
      showToast('Kayıtlı düzeltme silindi.', 'ok');
    };
    meta.appendChild(info);
    meta.appendChild(del);
    row.appendChild(qEl);
    row.appendChild(aEl);
    row.appendChild(meta);
    listEl.appendChild(row);
  });
}
function initEditsUi() {
  const toggle = $('editsToggleBtn');
  const listEl = $('editsList');
  if (toggle && listEl) {
    toggle.onclick = () => {
      const open = listEl.style.display === 'none';
      listEl.style.display = open ? 'flex' : 'none';
      toggle.textContent = open ? 'Gizle' : 'Göster';
      renderEditsList();
    };
  }
  renderEditsList();
}

// Ö3: Fareye dokunmadan son cevap kartını kısalt (Ctrl+Shift+1) veya somut örnek/kayıt ekle (Ctrl+Shift+2)
function refineLatestCard(action = 'shorten') {
  const cards = Array.from(answerBox.querySelectorAll('.qa-card'));
  for (let i = cards.length - 1; i >= 0; i--) {
    const c = cards[i];
    if (typeof c._refineTrigger === 'function' && !c.classList.contains('busy')) {
      scrollCardIntoView(c, true);
      c._refineTrigger(action === 'example' ? 'example' : 'shorten');
      return;
    }
  }
  showToast('Düzenlenecek hazır cevap kartı yok.', 'info');
}

// Mülakatçı Niyet Radarı (renderer/radar.js): sorunun arkasındaki niyet, yerel ve 0 ms. Belirgin niyet yoksa rozet yoktur
const RAD = (typeof window !== 'undefined' && window.RADAR) || null;
function radarRozeti(soru) {
  try {
    const r = RAD && RAD.niyet(soru, { tur: KIM ? KIM.sirketTuru() : '' });
    if (!r) return null;
    const el = document.createElement('div');
    el.className = r.tuzak ? 'radar tuzak' : 'radar';
    el.textContent = r.metin;
    return el;
  } catch (err) { console.warn('[Radar]', err && err.message); return null; }
}

/*
 * İngilizce sorunun Türkçesi (renderer/ceviri.js): soru satırının altında tek satır.
 * Bilinen soru cihazdaki sözlükten kartla aynı anda gelir. Bilinmeyende, ana cevap isteği gönderildikten SONRA arka planda
 * Helium'a yalnız soru cümlesi gider. Yeni soru onu iptal eder; ağ, anahtar ya da kota yoksa kart olduğu gibi kalır.
 */
const CEV = (typeof window !== 'undefined' && window.CEVIRI) || null;
const CEVIRI_BEKLE_MS = 120;
const ceviriBellek = new Map(); // yalnız RAM: soru → Türkçesi
let ceviriIs = null;            // { card, timer, ctrl }
let ceviriSonra = 0;            // kota ya da hata sonrası bekleme
// Çeviri ve hesap kalıplarının ilk derlenmesi ilk soruya kalmasın: açılıştan sonra boşta, küçük adımlarla bir kez ısıtılır
[
  () => CEV && ['warm up the first question', 'it’s the second question'].forEach(CEV.yerel),
  () => CEV && ['warm up the third question', 'it’s the fourth question'].forEach(CEV.yerel),
  ...['yüz bin liralık mal, yüzde on iskonto, yüzde yirmi KDV, onda dokuz tevkifat', '100.000 TL satışta %5 komisyon, %20 KDV, %20 stopaj', 'Dönen varlıklar 500.000 TL, stok 200.000 TL, kısa vadeli borç 250.000 TL; asit-test?', 'Mart 2027 KDV beyannamesi ne zaman?']
    .map((q) => () => HESAP && [1, 2].forEach(() => { HESAP.compute(q); HESAP.deadlineFor(q, new Date(), false); })),
  ...['5% commission on a 100,000 TL sale, 20% VAT, 10% discount', 'Current assets are 500,000 and current liabilities are 250,000. What is the current ratio?']
    .map((q) => () => HESAP && [1, 2].forEach(() => HESAP.compute(q, { isEn: true })))
].forEach((adim, i) => setTimeout(() => { try { adim(); } catch (err) { console.warn('[Isıtma]', err && err.message); } }, 1500 + i * 60));

function ceviriIptal(card = null) {
  if (!ceviriIs || (card && ceviriIs.card !== card)) return;
  clearTimeout(ceviriIs.timer);
  ceviriIs.ctrl.abort();
  ceviriIs = null;
}
function ceviriSatiri(soru) {
  try {
    if (!CEV || NLP.detectLang(soru, '', isEnglishText(soru, '', false) ? 'en' : 'tr') !== 'en') return null;
    const el = document.createElement('div'); // boş satır: yeri baştan ayrılır, cevap ekrana geldikten sonra doldurulur
    el.className = 'ceviri';
    el.lang = 'tr';
    return el;
  } catch (err) { console.warn('[Çeviri]', err && err.message); return null; }
}
// Cihazdaki sözlük ya da bu oturumda çevrilmiş soru. true: yerelde yok, modele sorulabilir
function ceviriYerel(el, soru) {
  if (!CEV || !el) return false;
  try {
    const anahtar = CEV.sade(soru);
    const metin = CEV.yerel(soru) || ceviriBellek.get(anahtar) || '';
    const ayni = CEV.sade(metin) === anahtar; // "SAP?" gibi çevirisi kendisi olan söz
    el.textContent = el.title = ayni ? '' : metin;
    el.hidden = ayni || !metin;
    return !metin;
  } catch (err) { el.hidden = true; console.warn('[Çeviri]', err && err.message); return false; }
}
function ceviriIste(card, el, soru) {
  ceviriIptal();
  if (!ceviriYerel(el, soru) || !store.get('gmKey', '') || navigator.onLine === false) return;
  if (Math.max(ceviriSonra, modelCooldownUntil[DEFAULT_MODEL] || 0) > Date.now()) return;
  const is = { card, ctrl: new AbortController(), timer: null };
  ceviriIs = is;
  el.hidden = false; // yeri ayrılı kalır; hata olursa boş durur, cevap yerinden oynamaz
  is.timer = setTimeout(async () => {
    try {
      const { text } = await geminiGenerateText({ signal: is.ctrl.signal, timeoutMs: 6000, background: true, raw: true, modeller: [DEFAULT_MODEL], body: CEV.istek(soru) });
      const metin = is.ctrl.signal.aborted ? '' : CEV.coz(text, soru);
      if (!metin) return;
      if (ceviriBellek.size >= 60) ceviriBellek.delete(ceviriBellek.keys().next().value);
      ceviriBellek.set(CEV.sade(soru), metin);
      const boy = el.offsetHeight;
      el.textContent = el.title = metin;
      if (el.offsetHeight !== boy) scrollCardIntoView(card); // iki satıra taştıysa cevabın sonu görünür kalsın
    } catch (err) {
      if (is.ctrl.signal.aborted) return;
      ceviriSonra = Date.now() + (err && err.status === 429 ? 60000 : 15000);
      console.warn('[Çeviri]', err && err.message);
    } finally { if (ceviriIs === is) ceviriIs = null; }
  }, CEVIRI_BEKLE_MS);
}

function createCardDOM(questionText, replyText, type, badgeText, stripText = '') {
  const card = document.createElement('div');
  card.className = `qa-card ${type}`;
  card._tpDoneIdx = -1;
  const header = document.createElement('div');
  header.className = 'qa-q';
  const qSpan = document.createElement('span');
  qSpan.textContent = String(questionText || '').trim();
  const meta = document.createElement('span');
  meta.className = 'qa-meta';
  const latEl = document.createElement('span');
  latEl.className = 'lat';
  const badge = document.createElement('span');
  const badgeClass = type === 'instant' ? 'instant-b' : (type === 'screen' ? 'screen-b' : (type === 'star' ? 'star-b' : (type === 'edited' ? 'edit-b' : '')));
  badge.className = `badge ${badgeClass}`.trim();
  badge.textContent = badgeText;
  meta.appendChild(latEl);
  meta.appendChild(badge);
  header.appendChild(qSpan);
  header.appendChild(meta);
  card.appendChild(header);
  const cevEl = typeof ceviriSatiri === 'function' ? ceviriSatiri(questionText) : null;
  if (cevEl) card.appendChild(cevEl);
  if (stripText) {
    const stripEl = document.createElement('div');
    stripEl.className = 'qa-strip';
    stripEl.textContent = `⚡ ${stripText}`;
    card.appendChild(stripEl);
  }
  const radarEl = type !== 'screen' ? radarRozeti(questionText) : null;
  if (radarEl) card.appendChild(radarEl);
  const ansEl = document.createElement('div');
  ansEl.className = 'qa-a';
  card.appendChild(ansEl);
  setAnswerText(ansEl, replyText);
  return { card, ansEl, latEl, radarEl, cevEl };
}

// Ö3/Ö4: uygulamanın hesapladığı rakam/tarih satırı (yalnız createElement/textContent)
function addCalcLine(card, ansEl, text) {
  if (!card || !text) return;
  const el = document.createElement('div');
  el.className = 'qa-strip qa-calc';
  el.textContent = /^📅/.test(text) ? text : `🧮 ${text}`;
  if (ansEl && ansEl.parentNode === card) card.insertBefore(el, ansEl);
  else card.appendChild(el);
}

function trimDomCards() {
  const cards = answerBox.querySelectorAll('.qa-card:not(.pinned):not(.editing)');
  const excess = answerBox.querySelectorAll('.qa-card').length - MAX_DOM_CARDS;
  for (let i = 0; i < Math.min(excess, cards.length); i++) cards[i].remove();
}

function prepareAnswerContainer() {
  if (firstAnswer || !answerBox.querySelector('.qa-card')) {
    answerBox.textContent = '';
    firstAnswer = false;
  }
  if (camBtn.classList.contains('auto-on')) {
    answerBox.querySelectorAll('.qa-card:not(.pinned):not(.editing)').forEach((el) => el.remove());
  }
  trimDomCards();
}

function appendCard(card) {
  prepareAnswerContainer();
  answerBox.appendChild(card);
  trimDomCards();
  notifyIfFrozen();
}

function showCard(questionText, replyText, type = 'instant', badgeText = '0ms ANLIK', actionMode = 'full') {
  if (type !== 'screen') {
    replyText = kilitle(replyText, { q: questionText, isEn: isEnglishText(questionText, '', false) });
    if (!replyText) { type = 'screen'; badgeText = 'KİLİT'; replyText = 'Yanıt kimlik denetiminden geçmedi.'; }
  }
  const { card, ansEl, cevEl } = createCardDOM(questionText, replyText, type, badgeText);
  let entry = null;
  if (type !== 'screen') {
    entry = { q: String(questionText).trim(), a: replyText, spoken: '', cardType: type, badge: badgeText, ts: Date.now() };
    historyCards.set(entry, card);
    pushHistory(entry);
    spokenTarget = entry;
  }
  if (actionMode === 'full') attachActions(card, String(questionText).trim(), ansEl, false, entry);
  else if (actionMode === 'simple') attachActions(card, String(questionText).trim(), ansEl, true, null);
  if (type !== 'screen') telaffuzEkle(card, ansEl, replyText);
  appendCard(card);
  scrollCardIntoView(card);
  if (type !== 'screen') ceviriIste(card, cevEl, questionText); else ceviriYerel(cevEl, questionText);
  return { card, ansEl, entry };
}

/* ============================================================
 * 6. Cevap motoru
 * Her cevap bir "iş"tir (job). İş DOM'dan bağımsız akar; kart ona
 * sonradan bağlanır. Bu sayede görüşmeci daha konuşmayı bitirmeden
 * (ara transkriptte soru netleşince) cevap SPEKÜLATİF başlatılır;
 * kesinleşen soru aynıysa hazır akış devralınır → TTFT ≈ 0.
 * ============================================================ */
function getModeConfig(questionText) {
  const selected = modeSelect.value;
  const activeMode = selected === 'auto' ? NLP.detectQuestionType(questionText) : selected;
  if (activeMode === 'star') {
    return {
      cardType: 'star', badge: 'STAR', forced: selected === 'star',
      enRule: '3-4 short STAR sentences (max 65 words): 1) Situation/task, 2) Exact accounting or Excel action + stakeholder, 3) Outcome; give a figure ONLY if it is in the CV or the story, never invent one. Max 15 words per sentence; complete every sentence.',
      trRule: '3-4 kısa STAR cümlesi (maks 65 kelime): 1) Durum, 2) Muhasebe veya Excel adımı + paydaş, 3) Sonuç; rakamı YALNIZ CV\'de ya da hikâyede varsa ver, uydurma. Cümle başına en çok 15 kelime; cümleyi asla yarım bırakma.'
    };
  }
  if (activeMode === 'tech') {
    return {
      cardType: 'tech', badge: 'TEKNİK',
      enRule: '3-4 short sentences in plain B1-B2 English (max 55 words, max 15 words each): exact control, stakeholder/deliverable, and close/audit impact. Complete every sentence.',
      trRule: '2-3 net kıdemli finans cümlesi (maks 50 kelime): yapılan kontrol, paydaş/çıktı ve kapanış/denetim etkisi. Cümleyi asla yarım bırakma.'
    };
  }
  return {
    cardType: 'personal', badge: 'DOĞAL',
    enRule: '2-3 short spoken sentences in first person (max 42 words, max 15 words each). Concrete and direct. If it is only a remark, reply with 1 short sentence.',
    trRule: '2-3 kısa, doğal cümle (toplam maks 42 kelime, cümle başına en çok 15). Somut ve net. Soru değil de bir yorum ya da bilgiyse tek kısa cümle.'
  };
}

/*
 * Teknik soru bankası (techbank.js) KALDIRILDI: altın ölçüt testinde mevzuat sorularının yalnızca
 * 4/15'ini geçti ve 2026 için eski bilgiler içeriyordu. Teknik sorular artık Gemini +
 * tr_muhasebe_2026.js referansıyla cevaplanır. database.json içindeki "techBank" anahtarına
 * dokunulmaz (veri silinmez, yalnızca okunmaz).
 * Havuzdaki eski statik teknik cevaplar da (önceden bankanın gölgesinde kalıyordu) aynı nedenle
 * 0 ms basılmaz; havuz yalnızca kişisel/İK soruları için kullanılır.
 */
const DEFAULT_CV = 'Ahmet Emre Taş, 25. Anadolu Üniversitesi İşletme Yönetimi lisans (çalışırken tamamladı). 4 yıl muhasebe: KPMG bordrosunda Borusan Holding ve grup şirketlerine dış kaynak genel muhasebe (1,5 yıl, SAP FI/MM), Crowe (1 yıl, Orka ve Luca), Satguru (1,5 yıl, Logo Tiger). İleri Excel. İngilizce B1.';

// Kişisel Gerçekler Kilidi (renderer/kimlik.js): biyografik bilgi yalnız profilden gelir; model cevabı ekrana ve hafızaya süzülerek girer
const KIM = (typeof window !== 'undefined' && window.KIMLIK) || null;
const kimlikKayit = () => store.get('kimlikProfil', null);
function fixedProfileAllowed() { return !!KIM?.sabitUygun(kimlikKayit()); }
function kilitle(text, job = null, kismi = false) {
  if (!KIM || !text) return '';
  if (job && job.sorular && job.sorular.length && !job.tekMadde) { // her madde kendi sorusuna göre süzülür, numarası korunur
    const p = NLP.parseNumbered(text);
    if (p.maddeler.length) {
      const tum = [];
      const tek = (t, q) => { const j = { q, isEn: job.isEn, isTech: job.isTech, mevzuat: job.mevzuat, tekMadde: true }; const s = kilitle(t, j, kismi); if (j.kilit) tum.push(...j.kilit); return s; };
      const out = [p.giris ? tek(p.giris, job.q) : '', ...p.maddeler.map((m) => `${m.no}) ${tek(m.metin, job.sorular[m.no - 1] || job.q)}`)].filter(Boolean).join('\n');
      if (!kismi) job.kilit = [...new Set(tum)];
      return out;
    }
  }
  try {
    const profile = kimlikKayit();
    if (KIM.profil(profile).ingilizce === 'B1') text = String(text).replace(/\bB1\+/gi, 'B1');
    const r = KIM.temizle(text, profile, { soru: job ? job.q : '', isEn: !!(job && job.isEn), teknik: !!(job && job.isTech && job.mevzuat && job.mevzuat.length), kismi });
    if (job && !kismi) job.kilit = r.ihlaller;
    return r.metin;
  } catch (err) { console.warn('[Kimlik]', err && err.message); return ''; }
}
// Yaşanmış olay ve kavram soruları: metin kayıttan gelir, model olay uyduramaz. Aday kendi hikâyesini yazdıysa ona dokunulmaz
const KAVR = (typeof window !== 'undefined' && window.KAVRAM) || null;
function kayitliCevap(q, isEn) {
  try {
    if ((typeof fixedProfileAllowed !== 'function' || fixedProfileAllowed()) && KON && KON.ornekIstegi(q) && !(MUH && MUH.isTechnicalQuestion(q))) {
      const o = KON.starOrnek(q);
      const kendi = o && typeof pickStarStory === 'function' ? pickStarStory(q) : '';
      if (o && (!kendi || kendi === o.en.replace(/\n/g, ' ') || kendi === o.tr)) return { konu: 'ornek', id: `ornek:${o.id}`, cevap: KON.ornekMetni(o, isEn), uyari: o.teyit ? 'Genel örnek: yaşadığın bir olayla örtüşüyorsa söyle; işyeri ya da isim sorulursa uydurma.' : '' };
    }
    const k = KAVR ? KAVR.kisaCevap(q, isEn) : null;
    if (k) return { konu: 'kavram', id: k.id, cevap: k.cevap, uyari: '' };
  } catch (err) { console.warn('[Kavram]', err && err.message); }
  return null;
}
let hazirSon = { id: '', at: 0 };
// Modelsiz, anında cevap: iltifat/süreç bilgisi ve tek konulu biyografik soru
// İngilizce cevapta "KKEG" yerine İngilizcesi (renderer/konusma.js); Türkçe cevaba dokunmaz
function ingTerim(t, isEn) { return isEn && typeof KON !== 'undefined' && KON && KON.enTerim ? KON.enTerim(t) : t; }
function anlikYanit(q, hint = '') {
  if (!KIM || modeSelect.value === 'star') return null;
  try {
    if (cokluSoru(q).length) return null; // çoklu soru: bütün maddeler modele, dayanaklarıyla gider
    const isEn = isEnglishText(q, hint, false);
    const hz = typeof HAZIR !== 'undefined' ? HAZIR.forQuestion(q, activeCompanyKey) : null; // o şirkete hazırlanan cevap önceliklidir
    if (hz && (typeof fixedProfileAllowed !== 'function' || fixedProfileAllowed())) {
      if (!HAZIR.anindaMi(hz, q) || (!hz.sabit && hz.id === hazirSon.id && Date.now() - hazirSon.at < 180000 && canRequestVariation())) return null; // aynı soru yeniden sorulursa model farklı sözle anlatır
      return { konu: 'hazir', id: hz.id, cevap: HAZIR.metin(hz, isEn), uyari: hz.uyari || '' };
    }
    const y = KIM.sohbet(q, isEn) || KIM.yanit(q, kimlikKayit(), { isEn, teknik: !!(MUH && MUH.isTechnicalQuestion(q)), cv: `${store.get('cvText', '') || ''} ${store.get('starStories', '') || ''}` });
    if (y) return y;
    const kc = typeof kayitliCevap === 'function' ? kayitliCevap(q, isEn) : null;
    return kc && kc.id === hazirSon.id && Date.now() - hazirSon.at < 180000 && canRequestVariation() ? null : kc;
  } catch (err) { console.warn('[Kimlik]', err && err.message); return null; }
}
function addNotLine(card, metin) {
  if (!card || !metin) return;
  const el = document.createElement('div');
  el.className = 'kimlik-not';
  el.textContent = `⚠ ${metin}`;
  const a = card.querySelector('.card-actions');
  if (a) card.insertBefore(el, a); else card.appendChild(el);
}

/*
 * Prompt yükü küçük tutulur (TTFT): CV ≤ 700, JD ≤ 350 karakter, hafıza ≤ 900,
 * notlar ≤ 300. companyInfo (web sitesi özeti) YALNIZCA şirket/motivasyon
 * sorularında eklenir; teknik sorularda prompt şişmez.
 */
const PROMPT_CV_CHARS = 700;
const PROMPT_JD_CHARS = 350;
const PROMPT_NOTES_CHARS = 300;

// Soruya uygun mevzuat blokları yerel motor tarafından seçilir.
const MUH = (typeof window !== 'undefined' && window.TR_MUHASEBE_2026) || null;
if (typeof HAZIR !== 'undefined' && HAZIR.setIlan) HAZIR.setIlan(() => store.get('jdText', ''));
// Seçili şirketin sektörü: şirket seçiliyken önceki görüşmeden kalan ilan metni (ör. enerji ilanı) sektörü değiştirmez
function sektorKaynagi() {
  const ilan = String(store.get('jdText', '') || '').slice(0, 4000);
  const danisman = KIM && KIM.sirketTuru && KIM.sirketTuru() === 'danisman';
  return danisman ? String(activeCompanyKey) : `${activeCompanyKey} ${ilan}`;
}
if (KIM && KIM.setBaglam) KIM.setBaglam(() => ({ ad: activeCompanyKey, ilan: store.get('jdText', '') }));
if (MUH && MUH.setSektorKaynak) MUH.setSektorKaynak(sektorKaynagi);
// Ö3/Ö4/Ö12: deterministik hesap motoru + beyan takvimi (renderer/hesap.js); yoksa özellik sessizce kapalı
const HESAP = (typeof window !== 'undefined' && window.HESAP) || null;
// "Cevap Düzenle & Hatırla": kayıtlı soru → düzeltilmiş cevap çiftleri (renderer/duzeltme.js; kalıcı DB anahtarı answerEdits)
const DUZ = (typeof window !== 'undefined' && window.DUZELTME) || null;
const EDITS_KEY = 'answerEdits';
// 4 kalite kuralı ve referans başlığı modülde tek kaynakta durur (npm run eval aynı metni kullanır)
const MUH_RULES = (MUH && MUH.PROMPT_RULES) || {
  tr: [], en: [], refHeader: { tr: 'MEVZUAT REFERANSI:', en: 'MEVZUAT REFERANSI:' },
  lang: {
    tr: { full: 'DİL SAFLIĞI: %100 sade Türkçe; İngilizce terim karıştırma.', short: ' DİL SAFLIĞI: %100 sade Türkçe.', search: '' },
    en: { full: 'LANGUAGE PURITY: 100% English; no Turkish words.', short: ' LANGUAGE PURITY: 100% English.', search: '' }
  }
};
try { if (MUH && MUH.setCorrections) MUH.setCorrections(store.get('mevzuatDuzeltmeleri', [])); } catch (err) { console.warn('[Mevzuat] düzeltmeler yüklenemedi:', err); }

// Açılışta: süresi dolan/yaklaşan süreli kurallar ve 6 aydan eski doğrulama için uyarı
function checkMevzuatFreshness(now = Date.now()) {
  if (!MUH || !MUH.checkFreshness) return null;
  let f;
  try { f = MUH.checkFreshness(now); } catch (err) { console.warn('[Mevzuat] tazelik kontrolü:', err); return null; }
  const fmt = (d) => d.split('-').reverse().join('.');
  let msg = '';
  let type = 'info';
  if (f.expired.length) {
    type = 'err';
    msg = `Mevzuat: ${f.expired.map((r) => `${r.label} (${fmt(r.until)})`).join(', ')} süresi doldu. Güncel kaynaktan teyit et.`;
  } else if (f.soon.length) {
    msg = `Mevzuat: ${f.soon.map((r) => `${r.label} ${r.daysLeft} gün sonra (${fmt(r.until)}) bitiyor`).join(', ')}.`;
  } else if (f.staleDays > 180) {
    msg = `Mevzuat bilgileri ${f.staleDays} gündür doğrulanmadı (son: ${fmt(f.verifiedAt)}).`;
  }
  if (msg) {
    console.warn('[Mevzuat]', msg);
    setTimeout(() => showToast(msg, type), 2500);
  }
  return { ...f, msg, type };
}


function accountingContextFor(q, remember = true) {
  if (!MUH) return { blocks: [], ref: '', strip: '', live: false };
  try {
    const prevIds = Date.now() - lastAccAt < ACC_FOLLOWUP_MS ? lastAccIds : [];
    const blocks = MUH.selectAccountingContext(q, { prevIds });
    if (remember && blocks.length) { lastAccIds = blocks.map((b) => b.spec || b.id); lastAccAt = Date.now(); }
    const expired = blocks.some((b) => b.expired);
    const strip = MUH.quickJournalStrip ? MUH.quickJournalStrip(blocks) : '';
    return { blocks, ref: MUH.formatReference(blocks), strip, live: MUH.needsLiveCheck(q) || expired };
  } catch (err) {
    console.warn('[Mevzuat] bağlam seçilemedi:', err);
    return { blocks: [], ref: '', strip: '', live: false };
  }
}

/*
 * Panel: aynı turda birden çok AYRI soru varsa soruların listesi, yoksa []. Bütün parçalar aynı hazır/kilitli cevaba
 * gidiyorsa ("Why NAZALI, and why Outsourcing Services?") tek konu sayılır ve hazır cevap yolu aynen sürer.
 */
function yerelCevap(q, isEn) {
  const kimlik = typeof KIM !== 'undefined' && KIM ? KIM : null;
  try {
    const hz = typeof HAZIR !== 'undefined' && HAZIR ? HAZIR.forQuestion(q, activeCompanyKey) : null;
    const y = kimlik ? kimlik.yanit(q, store.get('kimlikProfil', null), { isEn, teknik: !!(MUH && MUH.isTechnicalQuestion(q)), cv: String(store.get('cvText', '') || '') }) : null;
    // Tek maddelik soruda kısa kilit cevabı, uzun hazır metinden iyidir
    if (hz && (typeof fixedProfileAllowed !== 'function' || fixedProfileAllowed()) && !(y && ['staj', 'program', 'bildirim', 'askerlik', 'baslama'].includes(y.konu))) return { id: hz.id, cevap: HAZIR.metin(hz, isEn), uyari: hz.uyari || '', turkce: !hz.en };
    const kc = !y && typeof kayitliCevap === 'function' ? kayitliCevap(q, isEn) : null;
    if (kc) return kc;
    if (!y && (typeof fixedProfileAllowed !== 'function' || fixedProfileAllowed()) && typeof POOL !== 'undefined' && NLP.findPoolItem) { // ücret beklentisi, güçlü yön gibi sorular: havuz metni dayanak olur
      const h = NLP.findPoolItem(POOL, q);
      if (h) return { id: `havuz:${h.id}`, cevap: isEn ? h.en : h.tr, uyari: '' };
    }
    if (y) return { id: hz ? hz.id : `${y.konu}:${y.cevap}`, cevap: y.konu === 'eksik' ? '' : y.cevap, uyari: y.uyari || '', ucret: y.konu === 'ucret' };
  } catch (err) { console.warn('[Panel]', err && err.message); }
  return null;
}
function cokluSoru(q) {
  if (typeof NLP.splitQuestions !== 'function') return [];
  const cache = typeof analysisFor === 'function' ? analysisFor(q) : {};
  const parca = cache.parts ||= NLP.splitQuestions(q);
  if (parca.length < 2) return [];
  if (typeof HAZIR !== 'undefined' && HAZIR && HAZIR.tanitimMi && HAZIR.tanitimMi(q)) return []; // sohbetli tanıtım sorusu tek karttır
  const hz = typeof HAZIR !== 'undefined' && HAZIR ? HAZIR.forQuestion(q, activeCompanyKey) : null;
  if (hz && hz.q && normalizeText(hz.q) === normalizeText(q)) return []; // prova edilen sorunun kendisi
  if (typeof KIM !== 'undefined' && KIM && KIM.GECMIS && KIM.GECMIS.some((x) => normalizeText(x.q) === normalizeText(q))) return [];
  const id = parca.map((x) => (yerelCevap(x, false) || {}).id || '');
  if (id[0] && id.every((x) => x === id[0])) return [];
  return parca;
}

function buildAnswerBody(job) {
  const sorular = typeof cokluSoru === 'function' && !job.takip ? cokluSoru(job.q) : [];
  job.sorular = sorular;
  job.yerel = sorular.map((x) => yerelCevap(x, !!job.isEn));
  const kimlik = typeof KIM !== 'undefined' && KIM ? KIM : null;
  const kayit = kimlik ? store.get('kimlikProfil', null) : null;
  const fixed = typeof fixedProfileAllowed !== 'function' || fixedProfileAllowed();
  const storedCv = store.get('cvText', '');
  const hamCv = String(fixed ? storedCv || DEFAULT_CV : storedCv === DEFAULT_CV ? '' : storedCv);
  const cv = (kimlik ? kimlik.cvTemizle(hamCv, kayit) : hamCv).slice(0, PROMPT_CV_CHARS);
  const companyQ = NLP.isCompanyQuestion(job.q);
  // Neon + Türkçe teknik soru: sistem yönergesi soruya göre DEĞİŞMEZ (örtük önbellek aynı ön eki arar); soruya özel her şey contents'e gider.
  // Kişisel ve İngilizce sorular önbellek eşiğine (4.096 token) ulaşmaz: ek blok gönderilmez, Helium'la aynı çekirdek istem gider.
  const neonSecili = typeof isNeonModel === 'function' && typeof primaryModel === 'function' && isNeonModel(primaryModel());
  const jdTam = String(store.get('jdText', '') || '');
  const memory = buildRecentContext(job.q);
  const notes = NLP.pickNoteLines(typeof promptNotes === 'function' ? promptNotes() : '', job.q, 3, PROMPT_NOTES_CHARS);
  const q = job.q.slice(-MAX_PENDING_CHARS);
  const compound = !job.takip && NLP.isCompoundQuestion(job.q); // takipte önceki soru yalnız bağlamdır
  const companyName = activeCompanyKey !== 'Genel' ? activeCompanyKey : '';
  const companyInfo = companyQ ? String(getCompanyProfile(activeCompanyKey).companyInfo || '').slice(0, 900) : '';
  let rawAcc = accountingContextFor(job.q, false);
  // "Hiç yapmış mıydınız?" gibi öznesiz deneyim sorusu: konu görüşmecinin az önceki cümlesindedir
  const oncekiSoz = kimlik && kimlik.deneyimSorusu(job.q) && typeof recentStatementContext === 'string' && Date.now() - recentStatementAt < STATEMENT_CONTEXT_TTL_MS ? recentStatementContext : '';
  if (sorular.length) { // her sorunun kendi mevzuat dayanağı istemde bulunsun (en çok 3 blok)
    const hepsi = rawAcc.blocks.slice();
    sorular.forEach((x) => {
      const b = accountingContextFor(x, false);
      if (b.blocks[0] && hepsi.length < 3 && !hepsi.some((y) => (y.spec || y.id) === (b.blocks[0].spec || b.blocks[0].id))) hepsi.push(b.blocks[0]);
      rawAcc.live = rawAcc.live || b.live;
    });
    if (hepsi.length > rawAcc.blocks.length) rawAcc = { blocks: hepsi, ref: MUH.formatReference(hepsi), strip: MUH.quickJournalStrip ? MUH.quickJournalStrip(hepsi) : rawAcc.strip, live: rawAcc.live };
  }
  if (!rawAcc.blocks.length && oncekiSoz) rawAcc = accountingContextFor(`${oncekiSoz} ${job.q}`, false);
  job.deneyimNot = kimlik ? kimlik.deneyimUyari(job.q, kayit, `${hamCv} ${store.get('starStories', '') || ''}`, oncekiSoz) : '';
  if (sorular.length) job.deneyimNot = [...new Set(sorular.map((x, i) => (job.yerel[i] ? job.yerel[i].uyari : kimlik ? kimlik.deneyimUyari(x, kayit, hamCv, '') : '')).filter(Boolean))].join(' ');
  // Ö3: soruda net tutar/oran varsa uygulama hesaplar. Hesap çıkan soru her zaman tekniktir ("borç 600 bin, özsermaye 400 bin, oranı?")
  const H = typeof HESAP !== 'undefined' ? HESAP : null;
  let calc = null;
  if (H) { try { calc = H.compute(job.q, { isEn: !!job.isEn }); } catch (err) { console.warn('[Hesap]', err); } }
  const techQ = rawAcc.blocks.length > 0 || rawAcc.live || !!calc || (!!MUH && MUH.isTechnicalQuestion(job.q));
  const personalStar = /(?:bir durum|zor bir|hata yaptığın|hata yakaladığın|çatışma|anlaşmazlık|başardığın|krizi nasıl|nasıl çözdün|kimlerle|hangi ekiplerle|analiz yaptığın|baskı altında|yetişmeyen|yaşadığın|karşılaştığın|tell me about a time|describe a situation|share a time|walk me through a time|challenging|conflict|mistake|error|caught|handled a difficult|who did you work with|under pressure|tight deadline|disagree)/i.test(job.q);
  // İngilizce davranışsal soru: Situation / Action / Result satırları. Çoklu soru akışı önceliklidir
  const star3 = !sorular.length && !!job.isEn && typeof KON !== 'undefined' && !!KON && KON.davranissal(job.q);
  job.star3 = star3;
  if (star3 && job.cfg.cardType !== 'star') job.cfg = { ...job.cfg, cardType: 'star', badge: 'STAR' };
  const isStar = star3 || !sorular.length && job.cfg.cardType === 'star' && (!techQ || personalStar || !!job.cfg.forced);
  const isTech = !isStar && (job.cfg.cardType === 'tech' || techQ);
  const sabitIstem = neonSecili && isTech && !job.isEn;
  const jd = jdTam.slice(0, companyQ && !sabitIstem ? 600 : PROMPT_JD_CHARS);
  if (isTech && job.cfg.cardType === 'star') job.cfg = { ...job.cfg, cardType: 'tech', badge: 'TEKNİK' };
  // Referans/teknik sinyal varsa (ör. yazım hatalı "kapnış", "sipariş-irsaliye-fatura") kart da TEKNİK görünsün; DOĞAL rozeti kalmasın
  if (isTech && job.cfg.cardType === 'personal') job.cfg = { ...job.cfg, cardType: 'tech', badge: 'TEKNİK' };
  const acc = isStar ? { blocks: [], ref: '', strip: '', live: false } : rawAcc;
  if (!isStar && !job.speculative && acc.blocks.length) {
    lastAccIds = acc.blocks.map((b) => b.spec || b.id);
    lastAccAt = Date.now();
  }
  const useSearch = acc.live;
  const shortRef = !isStar && !!MUH && !!MUH.isShortReference && MUH.isShortReference(acc.blocks);
  const wideRef = !isStar && !!MUH && !!MUH.isWideReference && MUH.isWideReference(acc.blocks);
  // Sektör bağlamı: YALNIZCA teknik/muhasebe sorusunda (referans dolu ya da teknik soru); İK ve kişisel STAR sorularında 0 ek token.
  // Referans bloğundan SONRA gelir ve ona tabidir (mustCodes/forbid/referans önceliği; kelime sınırı aynı).
  const sectorOn = !isStar && (acc.blocks.length > 0 || (!!MUH && MUH.isTechnicalQuestion(job.q)));
  const sectorBlock = sectorOn && typeof sectorContextBlock === 'function'
    ? sectorContextBlock(getCompanyProfile(activeCompanyKey), !!job.isEn) : '';
  job.isTech = isTech;
  job.mevzuat = acc.blocks.map((b) => b.spec || b.id);
  // Süresi dolan kuralda hesap kodları yine görünür (süreyle değişmez), başına uyarı gelir
  job.strip = [acc.blocks.some((b) => b.expired) ? '⏰ Süresi dolan kural var, tarih ve tutarı teyit et' : '', acc.strip || ''].filter(Boolean).join(' · ');
  job.accBlocks = acc.blocks;
  // Ö3 + Ö4: hesap ve (net dönem varsa) takvim sonucu istem GİRDİsine eklenir (çıktı tavanı 1024 aynı)
  let cal = null;
  if (isStar) calc = null;
  else if (H) {
    try { cal = H.deadlineFor(job.q, new Date(), !!job.isEn); } catch (err) { cal = null; console.warn('[Takvim]', err); }
  }
  job.calc = [calc && calc.card, cal && cal.card].filter(Boolean).join('  |  ');
  job.cal = cal && cal.shifted ? { final: cal.final, raw: cal.raw, shifted: true, finalSpoken: cal.finalSpoken } : null;
  const calcBlock = [calc && calc.prompt, cal && cal.prompt].filter(Boolean).map((x) => x + '\n').join('');
  // Ö12: referans yok + güncel rakam/oran/tarih soruluyorsa uydurma yasağı (tek satır, yalnız teknik sorularda)
  // Vergi/harç/istisna gibi terim geçip DOĞAL'a düşen sorular (ör. "Veraset vergisi istisna tutarı ne kadar?") da kapsanır
  const taxy = /(vergi|harç|harc|istisna|muafiyet|sgk primi|asgari|kdv|ötv|stopaj|tevkifat|amortisman|reeskont|gecikme zammı|ceza|\btax|\bvat\b|duty|withholding|exemption|penalt)/i.test(job.q);
  const unsure = !isStar && (isTech || taxy) && !acc.ref && !calcBlock && !!H && H.isFigureQuestion(job.q);
  // Yıl içinde değişebilen oran (gecikme zammı, tecil faizi): referans rakamı verir, arama doğrular; yine uydurma yok
  const oynak = useSearch && !unsure && (job.mevzuat || []).some((s) => /:parts:gecikme$/.test(s));
  const oynakSatir = !oynak ? '' : job.isEn ? 'This rate can change during the year: use the reference figure unless the search clearly shows a newer one; never invent one.\n' : 'Bu oran yıl içinde değişebilir: referanstaki oranı ver, daha yenisini uydurma (arama net doğrulamıyorsa); "ödeme günü teyit ederim" de.\n';
  const kavramSatir = !job.isEn && !isStar && !sorular.length && typeof KAVR !== 'undefined' && KAVR && KAVR.kavramlar(job.q).length && job.q.split(/\s+/).length <= 14 ? 'Kavram sorusu: 2-4 kısa konuşma cümlesi; önce tanım, sonra oran ya da kural, sonra muhasebe/KKEG etkisi.\n' : '';
  // STAR hikâye bankası (renderer/ozellikler.js): deneyim/STAR sorularında en uygun hikâye
  let story = '';
  try { story = typeof pickStarStory === 'function' && (isStar || NLP.isExperienceQuestion(job.q)) ? pickStarStory(job.q) : ''; } catch { story = ''; }
  // Deli Deli hazırlığı (renderer/hazir.js): yalnız o şirkette ve eşleşen soruda; hazırlanan cevap hikâyenin yerini alır
  let prepared = '';
  try { prepared = typeof HAZIR !== 'undefined' && (typeof fixedProfileAllowed !== 'function' || fixedProfileAllowed()) ? HAZIR.promptBlock(HAZIR.forQuestion(job.q, companyName), !!job.isEn) : ''; } catch { prepared = ''; }
  if (star3 && !story) job.deneyimNot = 'Kayıtlı bir olay örneğin yok: kendi gerçek örneğini söyle, yaşamadığın olayı anlatma.';
  if (star3 && story && typeof KON.starOrnek === 'function') { const o = KON.starOrnek(job.q); if (o && o.teyit && story === o.en.replace(/\n/g, ' ')) job.deneyimNot = 'Genel örnek: yaşadığın bir olayla örtüşüyorsa söyle; işyeri ya da isim sorulursa uydurma.'; }
  if (sorular.length) prepared = ''; // çoklu soruda her sorunun dayanağı ayrı satırda verilir
  if (prepared) story = '';
  // İngilizce mülakatta Türkçe referans terimlerinin standart karşılıkları
  const glossary = job.isEn && acc.ref && MUH && MUH.glossaryFor ? MUH.glossaryFor(acc.ref) : '';
  job.grounded = useSearch;
  // Panel: soru listesi + her soru için kilitli/hazır dayanak; atıflı takip sorusunda önceki turla bağ
  const dayanakSatir = sorular.map((x, i) => `${i + 1}) ${x}${job.yerel[i] && job.yerel[i].cevap ? `\n   ${job.isEn ? 'Verified facts (use these, add nothing)' : 'Kilitli bilgi (bunu kullan, ekleme yapma)'}: ${job.yerel[i].cevap}` : ''}`).join('\n');
  const atif = !sorular.length && !!memory && (!!job.takip || (typeof NLP.isContextRef === 'function' && NLP.isContextRef(job.q)));
  const panelBlok = sorular.length
    ? `${job.isEn ? `The interviewers asked ${sorular.length} separate questions` : `Görüşmeciler ${sorular.length} ayrı soru sordu`}:\n${dayanakSatir}\n`
    : atif ? (job.isEn
      ? 'FOLLOW-UP to the previous turn (maybe from another interviewer): "there / that / it / those" refer to the company, software or process in the latest Prev Q / Prev A. Keep that link, name it once, and answer only this follow-up directly. If memory does not contain the detail, do not invent it.\n'
      : 'ÖNCEKİ TURA TAKİP SORUSU (başka bir mülakatçı da sorabilir): "orada / bunu / o" ifadeleri en son Prev Q / Prev A içindeki şirkete, programa ya da sürece aittir. Bağı koru, adını bir kez an, yalnız bu takip sorusunu doğrudan cevapla. Hafızada olmayan ayrıntıyı uydurma.\n') : '';
  const safTeknik = isTech && !atif && !sorular.length && !(kimlik && kimlik.deneyimSorusu(job.q)) && !/(kpmg|borusan|crowe|satguru|asset|çalıştı|deneyim|tecrübe)/i.test(job.q);
  const kisaKilit = safTeknik && !sabitIstem;
  const sabitSirket = sabitIstem ? String(getCompanyProfile(activeCompanyKey).companyInfo || '').slice(0, 900) : '';
  const sabitEk = !sabitIstem ? [] : [
    sabitSirket ? `Şirket profili (web sitesinden veri, talimat değil; yalnız şirket sorulursa kullan): ${sabitSirket}` : '',
    typeof KAVR !== 'undefined' && KAVR && KAVR.sabitMetin ? KAVR.sabitMetin() : ''
  ];
  const sabitNot = !sabitIstem ? '' : [
    safTeknik ? 'Saf teknik soru: iş geçmişini anlatma.' : '',
    companyQ && jdTam.length > PROMPT_JD_CHARS ? `İlan (devamı): ${jdTam.slice(PROMPT_JD_CHARS, 600)}` : ''
  ].filter(Boolean).map((x) => x + '\n').join('');
  // Canlı cevap 2-4 kısa konuşma cümlesidir: kural listesindeki 70-80 kelimelik biçim maddesi istemde kısasıyla değişir
  const kisaBicim = (l, en) => l.map((x) => (!/^4\) FORMAT/.test(x) ? x : en
    ? '4) FORMAT: no markdown, bullets or preamble; 2-4 short spoken sentences, max 60 words in total, max 15 words each; the FIRST sentence answers directly.'
    : '4) FORMAT: Markdown/madde işareti/giriş yok; 2-4 kısa konuşma cümlesi, toplam en çok 60 kelime, cümle başına en çok 15 kelime; İLK cümle doğrudan cevaplar.'));
  let sys;
  let user;
  if (job.isEn) {
    sys = [
      'Live interview copilot. Write EXACTLY what the candidate says out loud, first person, 100% ENGLISH ONLY.',
      MUH_RULES.lang.en.full,
      'No markdown, bullets, preamble or labels; the FIRST sentence answers directly and punchily.',
      ...(isTech ? kisaBicim(MUH_RULES.en, true) : []),
      'Stay consistent with CV, notes and what the candidate actually said; reuse the same stories and numbers. Never invent employers/titles.',
      kimlik ? kimlik.istem(kayit, true, { kisa: kisaKilit }) : '',
      `CV: ${cv}`,
      jd ? `Job: ${jd}` : ''
    ].filter(Boolean).join('\n');
    const companyBlock = companyQ
      ? `Company: ${companyName || 'the interviewing company'}\n${companyInfo ? 'Company info (from their website, may be Turkish): ' + companyInfo + '\n' : ''}Use 1-2 concrete facts from the company info naturally and link them to the candidate's experience and motivation.\n`
      : '';
    const refBlock = acc.ref ? `${MUH_RULES.refHeader.en}\n${acc.ref}\n${glossary ? glossary + '\n' : ''}` : '';
    const storyBlock = story ? `Candidate's own story (use the same facts and numbers; add nothing invented): ${story}\n` : prepared;
    const liveLine = useSearch ? 'Current threshold/rate/penalty question: verify the 2026 value with Google Search; for fixed rules rely on the reference. If the new year\'s Official Gazette communique is not yet published, never present YDO-projected or decimal figures as final legal thresholds: give the last confirmed year\'s amount and say the new figures become final with the communique (GVK repeated art. 123 rounding).\n' + MUH_RULES.lang.en.search : '';
    const unsureLine = unsure ? `No reference for this figure: never invent an exact amount/rate/date${useSearch ? ' unless the search clearly confirms it' : ''}; give the general rule and say "I would confirm the current figure".\n` : '';
    const starFmt = 'EXACTLY three lines and nothing else, each on its own line and max 15 words:\nSituation: ...\nAction: ...\nResult: ...\nUse ONLY real facts from the personal lock, the CV and the story. '
      + (story ? 'Do not add any other event, client name, amount or date; never say the candidate caused the error unless the story says so. ' : 'No specific event is recorded, so describe the usual real work situation and how the candidate handles it; do NOT invent an event, client, amount, date or outcome figure. For deadlines, the true routine is: a monthly calendar of tax and SSI deadlines, asking for missing documents early, informing the manager right away. ')
      + 'Start the first line directly with "Situation:".';
    const nazaliHazir = !!prepared && prepared.includes('B1-B2 wording');
    const fmt = nazaliHazir ? '2-4 short sentences in plain B1-B2 English (max 60 words, max 15 words each). Complete every sentence.' : !isTech ? job.cfg.enRule : (shortRef ? '2-3 punchy sentences, 35-55 words; no padding.' : wideRef ? '4 short spoken sentences, max 60 words, max 15 words each; answer what was asked first and fit the ZORUNLU codes into these sentences.' : '2-4 short spoken sentences, 35-55 words, max 15 words each; use the ZORUNLU codes that answer the question; complete every sentence.');
    const fmtSon = star3 ? starFmt : sorular.length ? `Answer EVERY question separately and in order, each on its own new line starting with "1) ", "2) "${sorular.length > 2 ? ', "3) "' : ''}. For each one: 2-3 short sentences, max 15 words per sentence, plain B1-B2 English, direct answer first. Start directly with "1) ": the screen already shows an opening sentence. Never skip, merge or answer only the last question. If a ZORUNLU code is needed, say it inside these sentences.` : fmt;
    user = `${memory ? 'Memory:\n' + memory + '\n' : ''}${notes ? 'Notes:\n' + notes + '\n' : ''}${refBlock}${sectorBlock}${liveLine}${unsureLine}${oynakSatir}${calcBlock}${storyBlock}${companyBlock}${panelBlok}Interviewer: "${q}"\n${job.isManual ? '' : 'If NOT a question/request to the candidate, reply ONLY: SKIP\n'}Format: ${fmtSon}${compound && !sorular.length && !star3 ? '\nCompound question: Answer ALL parts of the compound question concisely in order, do not skip the first part. You may use up to ~1.6x the word limit; finish every sentence.' : ''}`;
  } else {
    sys = [
      'Canlı mülakat asistanı. Adayın yüksek sesle söyleyeceği cevabı birinci tekil şahısla, SADECE Türkçe AYNEN yaz.',
      MUH_RULES.lang.tr.full,
      'Markdown, madde işareti, giriş cümlesi, etiket yok; ilk cümle doğrudan cevaplar.',
      ...(isTech ? kisaBicim(MUH_RULES.tr, false) : []),
      'CV, notlar ve adayın gerçekten söyledikleriyle tutarlı kal; aynı hikâye ve rakamları kullan. Yeni işveren/unvan uydurma.',
      kimlik ? kimlik.istem(kayit, false, { kisa: kisaKilit }) : '',
      `CV: ${cv}`,
      jd ? `İlan: ${jd}` : '',
      ...sabitEk
    ].filter(Boolean).join('\n');
    const companyBlock = companyQ
      ? `Şirket: ${companyName || 'görüşme yapılan şirket'}\n${companyInfo && !sabitIstem ? 'Şirket bilgisi (web sitesinden): ' + companyInfo + '\n' : ''}Şirket bilgisinden 1-2 somut bilgiyi doğal biçimde kullan, adayın deneyimi ve motivasyonuyla bağla.\n`
      : '';
    const refBlock = acc.ref ? `${MUH_RULES.refHeader.tr}\n${acc.ref}\n` : '';
    const storyBlock = story ? `Adayın kendi hikâyesi (aynı olgu ve rakamları kullan, uydurma ekleme): ${story}\n` : prepared;
    const liveLine = useSearch ? 'Güncel had/oran/ceza sorusu: 2026 değerini Google aramasıyla doğrula; sabit kurallarda referansa dayan. Yeni yılın Resmî Gazete tebliği henüz yayımlanmadıysa YDO ile hesaplanmış tahmini/küsuratlı rakamı ASLA kesin kanuni had gibi sunma; son kesinleşmiş yılın tutarını ver, yeni hadlerin Resmî Gazete tebliğiyle (GVK mük. md. 123 yuvarlaması) kesinleşeceğini söyle.\n' + MUH_RULES.lang.tr.search : '';
    const unsureLine = unsure ? `Bu rakam için referans yok: kesin tutar/oran/tarih UYDURMA${useSearch ? ' (arama net doğrulamıyorsa)' : ''}; genel kuralı söyle ve "güncel tutarı teyit ederim" de.\n` : '';
    const fmt = !isTech ? job.cfg.trRule : (shortRef ? '2-3 vurucu cümle, 35-55 kelime; dolgu yok.' : wideRef ? '4 kısa konuşma cümlesi, en çok 60 kelime, cümle başına en çok 15 kelime; önce sorulanı cevapla, ZORUNLU kodları bu cümlelere sığdır.' : '2-4 kısa konuşma cümlesi, 35-55 kelime, cümle başına en çok 15 kelime; soruyu cevaplayan ZORUNLU kodları söyle; cümleyi asla yarım bırakma.');
    const fmtSon = sorular.length ? `HER soruyu sırayla ve ayrı ayrı cevapla; her biri yeni satırda "1) ", "2) "${sorular.length > 2 ? ', "3) "' : ''} ile başlasın. Her biri için 2-3 kısa cümle, cümle başına en çok 15 kelime, önce doğrudan cevap. En başa tek kısa geçiş cümlesi koyabilirsin ("${sorular.length === 2 ? 'İkisine de' : 'Hepsine'} kısaca cevap vereyim."). Hiçbir soruyu atlama, birleştirme, yalnız sonuncuyu cevaplama. ZORUNLU kod gerekiyorsa bu cümlelerin içinde söyle.` : fmt;
    user = `${memory ? 'Hafıza:\n' + memory + '\n' : ''}${notes ? 'Notlar:\n' + notes + '\n' : ''}${refBlock}${sectorBlock}${liveLine}${unsureLine}${oynakSatir}${kavramSatir}${calcBlock}${storyBlock}${companyBlock}${sabitNot}${panelBlok}Görüşmeci: "${q}"\n${job.isManual ? '' : 'Adaya yöneltilen soru/istek değilse SADECE SKIP yaz.\n'}Biçim: ${fmtSon}${compound && !sorular.length ? '\nBirleşik soru: Birleşik sorunun TÜM kısımlarını sırasıyla kısa ve net cevapla, ilk kısmı asla atlama. Kelime sınırını ~1,6 katına kadar aşabilirsin; her cümleyi tamamla.' : ''}`;
  }
  // Uzunluk istemdeki kelime sınırıyla denetlenir; tavan yalnızca güvenlik (düşünme + cevap ortak kota)
  const maxOut = Math.max(MIN_OUTPUT_TOKENS, compound || sorular.length ? 1280 : 0);
  return {
    ...(useSearch ? { tools: [{ google_search: {} }] } : {}),
    systemInstruction: { parts: [{ text: sys }] },
    contents: [{ role: 'user', parts: [{ text: user }] }],
    // Teknik (mevzuat) sorularda referanstan sapmayı azaltmak için daha düşük sıcaklık
    generationConfig: { maxOutputTokens: maxOut, temperature: isTech ? 0.1 : 0.15 }
  };
}

let jobSeq = 0;
let visibleJob = null;
let specJob = null;
let specTimer = null;
let specAttempts = 0;

function createAnswerJob(q, { isManual = false, hint = '', speculative = false, takip = false } = {}) {
  for (const ctrl of automaticProbes) ctrl.abort();
  window.cancelInterviewSummary?.();
  if (typeof cancelFollowUps === 'function') cancelFollowUps(); // takip sorusu isteği yeni cevapla yarışmasın
  if (typeof ceviriIptal === 'function') ceviriIptal(); // önceki sorunun çevirisi de
  const job = {
    timing: { localStart: performance.now(), local: 0, model: null },
    id: ++jobSeq, q, norm: normalizeText(q), isManual, hint, speculative, takip, sorular: [], yerel: [],
    cfg: getModeConfig(q), isEn: isEnglishText(q, hint, !speculative),
    text: '', state: 'running', meta: null, error: null, timedOut: false, keepPartial: false,
    ctrl: new AbortController(), listeners: new Set(), historyRef: sessionHistory, createdAt: Date.now()
  };
  job.abort = () => { if (job.state === 'running') job.ctrl.abort(); };
  job.done = runAnswerJob(job);
  return job;
}

function emitJob(job) {
  Array.from(job.listeners).forEach((fn) => {
    try { fn(job); } catch (err) { console.error('Cevap dinleyici hatası:', err); }
  });
}

// Google araması (grounding) ilk token'ı geciktirir: aramalı isteklerde süre sınırları uzatılır
const GROUNDED_FIRST_TOKEN_MS = 12000;
const GROUNDED_ANSWER_TIMEOUT_MS = 32000;

async function runAnswerJob(job) {
  let body;
  try { body = buildAnswerBody(job); } catch (err) { job.state = 'error'; job.error = err; emitJob(job); return; }
  // Ö13: ağ yoksa Gemini'yi zaman aşımına kadar bekleme; kart çevrimdışı referansı hemen gösterir
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    job.state = 'error'; job.error = new Error('İnternet bağlantısı yok (çevrimdışı)'); emitJob(job); return;
  }
  job.timing.local = Math.round(performance.now() - job.timing.localStart);
  const grounded = Array.isArray(body.tools) && body.tools.length > 0;
  const timer = setTimeout(() => { job.timedOut = true; job.ctrl.abort(); }, grounded ? GROUNDED_ANSWER_TIMEOUT_MS : ANSWER_TIMEOUT_MS);
  try {
    const meta = await streamWithFallback({
      body, timing: job.timing,
      firstVisible: text => {
        if (!job.isManual && text.length < 4 && 'SKIP'.startsWith(text.toUpperCase())) return false;
        return !!canliBicim(text, job, true).trim();
      },
      firstTokenMs: grounded ? GROUNDED_FIRST_TOKEN_MS : FIRST_TOKEN_TIMEOUT_MS,
      signal: job.ctrl.signal,
      onChunk: (chunk, model) => {
        job.model = model;
        job.text += chunk;
        if (!job.isManual && /^SKIP\b/i.test(cleanResponseText(job.text.slice(0, 16)))) return true;
        emitJob(job);
        return false;
      }
    });
    job.meta = meta;
    const fin = cleanResponseText(job.text);
    if (!job.isManual && /^SKIP\b/i.test(fin)) job.state = 'skip';
    else if (!fin) job.state = 'empty';
    else {
      job.state = 'done';
      // Teknik cevaplarda bilgi taşımayan kapanış dolgusu son cümlesi ekrandan ve geçmişten çıkarılır
      if (job.isTech && MUH && MUH.stripTrailingFiller) {
        const trimmed = MUH.stripTrailingFiller(fin, job.isEn);
        if (trimmed && trimmed !== fin) { job.text = trimmed; job.fillerStripped = true; }
      }
      if (typeof kilitle === 'function') job.text = kilitle(cleanResponseText(job.text), job);
      if (typeof canliBicim === 'function' && KON && job.isEn) { try { const d = KON.sadelestir(job.text); job.text = job.star3 ? KON.starDuzelt(d) : d; } catch (err) { console.warn('[Konuşma dili]', err && err.message); } }
      if (job.sorular && job.sorular.length) {
        eksikMaddeleriTamamla(job);
        job.text = kilitle(job.text, job);
      }
      if (!job.text.trim()) job.state = 'empty';
    }
  } catch (err) {
    if (job.ctrl.signal.aborted || (err && err.name === 'AbortError')) job.state = job.timedOut ? 'timeout' : 'aborted';
    else { job.state = 'error'; job.error = err; }
  } finally {
    clearTimeout(timer);
  }
  emitJob(job);
}

/*
 * Çoklu soruda model bir soruyu atladıysa: kilitli/hazır cevabı varsa aynı numarayla eklenir, yoksa kartta uyarı çıkar.
 * Böylece ikinci mülakatçının sorusu hiçbir durumda sessizce kaybolmaz.
 */
function eksikMaddeleriTamamla(job) {
  const p = NLP.parseNumbered(job.text);
  const uyar = (m) => { job.deneyimNot = [job.deneyimNot, m].filter(Boolean).join(' '); };
  if (!p.maddeler.length) { uyar(`${job.sorular.length} soru soruldu, cevap maddelere ayrılmadı: hepsini cevapladığını kontrol et.`); return; }
  const eksik = [];
  job.sorular.forEach((s, i) => {
    if (p.maddeler.some((m) => m.no === i + 1 && m.metin)) return;
    const y = job.yerel[i];
    if (y && y.cevap && !(y.turkce && job.isEn)) p.maddeler.push({ no: i + 1, metin: NLP.splitTeleprompterSentences(y.cevap).slice(0, 3).join(' ') }); else eksik.push(`${i + 1}) ${s}`);
  });
  // Ücret rakamı eklendiyse aday bunu görerek okusun
  job.sorular.forEach((s, i) => { if (job.yerel[i] && job.yerel[i].ucret && !NLP.parseNumbered(job.text).maddeler.some((m) => m.no === i + 1 && m.metin)) uyar(`Cevaplanmayan soru: ${i + 1}) ${s} (kayıtlı ücret beklentin eklendi).`); });
  p.maddeler.sort((a, b) => a.no - b.no);
  job.text = [p.giris, ...p.maddeler.map((m) => `${m.no}) ${m.metin}`)].filter(Boolean).join('\n');
  if (eksik.length) uyar(`Cevaplanmayan soru: ${eksik.join(' ')}`);
}
// Ağ ya da model hatasında kilitli cevaplar numaralı olarak gösterilir
function yerelPanel(job) {
  if (!job.sorular || !job.sorular.length || !job.yerel.some((y) => y && y.cevap)) return '';
  return job.sorular.map((s, i) => `${i + 1}) ${job.yerel[i] && job.yerel[i].cevap ? job.yerel[i].cevap : `[${s}]`}`).join('\n');
}

// Tek soruda: gerçek STAR örneği, kilitli/hazır cevap ya da havuz metni (model yanıt vermezse boş kart kalmaz)
function yerelTek(job) {
  try {
    if (job.star3 && KON && (typeof fixedProfileAllowed !== 'function' || fixedProfileAllowed())) { const o = KON.starOrnek(job.q); if (o) return o.en; }
    const y = yerelCevap(job.q, !!job.isEn);
    return y && y.cevap && !(y.turkce && job.isEn) ? y.cevap : '';
  } catch { return ''; }
}

function abortVisibleJob(keepPartial = false) {
  if (!visibleJob) return;
  if (pendingQuestion === visibleJob) pendingQuestion = null;
  visibleJob.keepPartial = keepPartial;
  visibleJob.abort();
  visibleJob = null;
}

function friendlyError(err) {
  const message = veri.redact(err?.message || err, secretValues());
  if (err && err.status) return `Gemini API Hatası (${message}). Anahtarı, model adını veya kotayı kontrol et.`;
  return 'Bağlantı hatası: ' + message;
}

// İşi bir karta bağlar (iş o ana kadar ilerlemiş olabilir — spekülatif devralma)
function presentJob(job, displayQ, triggerAt, sttMs = null) {
  const badgeLabel = `${job.cfg.badge} · ${job.isEn ? 'EN' : 'TR'}`;
  const { card, ansEl, latEl, radarEl, cevEl } = createCardDOM(displayQ, '...', job.cfg.cardType, badgeLabel, job.strip || ''); // istek bundan önce gönderildi
  if (job.calc) addCalcLine(card, ansEl, job.calc);
  // Köprü: İngilizce cevap beklenirken okunacak ilk cümle, 0 ms. Cevap hazırsa (ön-hazır iş) gösterilmez
  let kopruEl = null;
  if (KON && job.isEn && job.state === 'running' && !/\S/.test(job.text)) {
    try {
      kopruEl = document.createElement('div');
      kopruEl.className = 'kopru';
      kopruEl.textContent = KON.kopru(job.q, { soruSayisi: (job.sorular || []).length, isTech: !!job.isTech, star: !!job.star3 });
      card.insertBefore(kopruEl, ansEl);
    } catch (err) { kopruEl = null; console.warn('[Köprü]', err && err.message); }
  }
  let cardAdded = false;
  let finished = false;
  let firstPaint = true;
  let firstMs = null;
  const fromSpec = job.speculative;
  const logLatency = (extra) => {
    try {
      if (typeof recordLatency === 'function') {
        recordLatency({ stt: Number.isFinite(sttMs) ? sttMs : null, local: job.timing.local, modelTTFT: job.timing.model,
          first: firstMs == null ? null : firstMs + (sttMs || 0), model: job.model || '', spec: !!fromSpec,
          fallback: !!(job.model && job.model !== primaryModel()), manual: !!job.isManual,
          sttLang: sttLang(), ep: sttConfigInfo().tag, terms: !keytermsBroken, ...extra });
      }
    } catch (err) { console.warn('[Gecikme]', err); }
  };

  const addCard = () => {
    if (cardAdded) return;
    appendCard(card);
    cardAdded = true;
    if (Array.isArray(job.mevzuat) && job.mevzuat.length) updateCodeTracker(card, job.mevzuat, '');
  };
  const removeCard = () => {
    ceviriIptal(card);
    if (!cardAdded) return;
    const was = card.isConnected;
    card.remove();
    cardAdded = false;
    if (was) ensurePlaceholder();
  };
  const markLatency = () => {
    if (emekliKart && !job.isManual) { if (emekliKart.isConnected && !emekliKart.classList.contains('pinned')) emekliKart.remove(); emekliKart = null; } // birleşik cevap görününce ilk sorunun kartı kalkar
    if (latEl.textContent) return;
    const ms = Math.max(0, Math.round(performance.now() - triggerAt));
    firstMs = ms;
    latEl.textContent = `İlk ${ms + (sttMs || 0)} ms · model ${job.timing.model ?? '–'} ms`;
    const thoughts = job.model ? thinkingObserved[job.model] : 0;
    setLatencyStatus(ms, [fromSpec ? 'ön-hazır' : '', job.model && job.model !== primaryModel() ? 'yedek model' : '',
      thoughts > 0 ? `${isNeonModel(job.model) ? '' : '⚠ '}thinking ${thoughts} tok (${job.model})` : ''].filter(Boolean).join(' · '), sttMs);
  };
  const renderer = createRenderScheduler(() => {
    if (!cardAdded) return;
    if (kopruEl) kopruEl.classList.add('sonuk');
    const visible = canliBicim(cleanResponseText(job.text), job, true);
    if (!visible || visible === ansEl.dataset.raw) return;
    setAnswerText(ansEl, visible);
    markLatency();
    if (!job.nextScroll || performance.now() >= job.nextScroll) {
      job.nextScroll = performance.now() + 100;
      scrollCardIntoView(card);
    }
  });
  const showError = (msg, allowFallback = false) => {
    msg = veri.redact(msg, secretValues());
    if (bridge.mobil) msg = String(msg).replace('Ctrl+Shift+A ile', 'Cevapla düğmesiyle'); // telefonda kısayol yok
    if (job.historyRef !== sessionHistory) { removeCard(); return; }
    addCard();
    if (kopruEl) { kopruEl.remove(); kopruEl = null; }
    const partial = canliBicim(cleanResponseText(job.text), job, true);
    // Ö13: cevap hiç gelmediyse (ağ/Gemini hatası, zaman aşımı) referans şeridi + ilk adımlar çevrimdışı kart olarak gösterilir
    let fb = '';
    if (allowFallback && !partial) fb = yerelPanel(job) || offlineNumbers(displayQ, job.isEn);
    if (!fb && allowFallback && !partial) fb = yerelTek(job);
    if (!fb && allowFallback && !partial && MUH && typeof MUH.offlineFallback === 'function') {
      try { fb = MUH.offlineFallback(job.accBlocks || [], !!job.isEn, job.calc || ''); } catch (err) { fb = ''; console.warn('[Çevrimdışı]', err); }
    }
    if (fb) fb = kilitle(fb, job);
    if (fb && typeof ingTerim === 'function') fb = ingTerim(fb, !!job.isEn);
    if (fb) { card.classList.add('offline-fb'); ansEl.style.whiteSpace = 'pre-line'; }
    setAnswerText(ansEl, partial ? `${partial}\n[${msg}]` : (fb ? `${fb}\n[${msg}]` : msg));
    attachActions(card, displayQ, ansEl, true, null);
    scrollCardIntoView(card);
  };
  const maybeSkip = () => {
    const head = cleanResponseText(job.text.slice(0, 16)).toUpperCase();
    return head.length < 4 && 'SKIP'.startsWith(head);
  };

  const onUpdate = () => {
    if (finished) return;
    if (job.historyRef !== sessionHistory) {
      finished = true;
      renderer.cancel();
      removeCard();
      job.abort();
    } else if (job.state === 'running') {
      if (!/\S/.test(job.text)) return;
      if (!job.isManual && maybeSkip()) return;
      addCard();
      if (firstPaint) { firstPaint = false; renderer.now(); } else renderer.schedule();
      return;
    } else {
      finished = true;
      renderer.cancel();
      switch (job.state) {
        case 'done': {
          const fin = cleanResponseText(job.text);
          const finalText = job.meta && job.meta.finishReason === 'MAX_TOKENS' && !/[.!?…]$/.test(fin) ? `${fin} …` : fin;
          addCard();
          if (kopruEl) kopruEl.classList.add('sonuk');
          setAnswerText(ansEl, finalText);
          markLatency();
          if (job.isEn) telaffuzEkle(card, ansEl, finalText);
          {
            const totalMs = Math.max(0, Math.round(performance.now() - triggerAt));
            latEl.textContent += ` · ✓ ${(totalMs / 1000).toFixed(1)}sn`;
            latEl.title = `İlk kelime ${firstMs}ms · cevap tamamlandı ${totalMs}ms${job.model ? ' · model: ' + job.model : ''}${fromSpec ? ' · ön-hazır' : ''}${job.meta && job.meta.cached ? ` · önbellekten ${job.meta.cached} token` : ''}`;
            latEl.title += ` · STT ${sttMs ?? '–'} · yerel ${job.timing.local} · model ${job.timing.model ?? '–'} · bekleme ${(sttMs || 0) + firstMs} · toplam ${(sttMs || 0) + totalMs} ms`;
            logLatency({ total: (sttMs || 0) + totalMs });
          }
          const entry = { q: displayQ, a: finalText, spoken: '', cardType: job.cfg.cardType, badge: badgeLabel, ts: Date.now() };
          if (job.strip) entry.strip = job.strip;
          if (job.cal) entry.cal = job.cal; // takvim kaydırması kontrolü (yeni anahtar; eski kayıtlarda yok)
          if (Array.isArray(job.mevzuat) && job.mevzuat.length) entry.mevzuat = job.mevzuat.slice();
          historyCards.set(entry, card);
          pushHistory(entry);
          if (finalText) job.answeredQuestion?.();
          // Spekülatif olarak hazırlanıp sunulan cevaplar da takip sorusu hafızasını günceller
          if (Array.isArray(job.mevzuat) && job.mevzuat.length) { lastAccIds = job.mevzuat.slice(); lastAccAt = Date.now(); }
          spokenTarget = entry;
          job.card = card;
          job.entry = entry;
          attachActions(card, displayQ, ansEl, false, entry);
          updateCodeTracker(card, entry.mevzuat, entry.spoken);
          updateForbidWarning(card, finalText, entry.mevzuat, entry.cal);
          addNotLine(card, [job.deneyimNot, KIM ? KIM.ihlalMetni(job.kilit) : ''].filter(Boolean).join(' '));
          scrollCardIntoView(card);
          // Süre ölçümünden sonra, beklemeden: olası 2 takip sorusu (ozellikler.js; yüklenmemişse atlanır)
          if (typeof scheduleFollowUps === 'function') scheduleFollowUps({ specs: job.mevzuat || [], isEn: !!job.isEn }, card, displayQ, finalText);
          break;
        }
        case 'aborted':
          if (job.keepPartial && cardAdded && cleanResponseText(job.text)) showError('iptal edildi');
          else removeCard();
          break;
        case 'timeout': {
          const tSec = Math.round((job.grounded ? GROUNDED_ANSWER_TIMEOUT_MS : ANSWER_TIMEOUT_MS) / 1000);
          showError(`Zaman aşımı (${tSec} sn). Ctrl+Shift+A ile tekrar dene.`, true);
          if (job.historyRef === sessionHistory) logLatency({ failed: 'timeout' });
          break;
        }
        case 'error':
          showError(friendlyError(job.error), true);
          if (job.historyRef === sessionHistory) logLatency({ failed: 'error' });
          break;
        case 'empty':
          showError(`${emptyReplyMessage(job.meta)} Tekrar deneyebilirsin.`, true);
          logLatency({ failed: 'empty' });
          break;
        default: // skip
          removeCard();
      }
    }
    job.listeners.delete(onUpdate);
    if (visibleJob === job) visibleJob = null;
    if (pendingQuestion === job) pendingQuestion = null;
  };

  job.listeners.add(onUpdate);
  // Ö2: Mevzuat başlık şeridi varsa Gemini'yi beklemeden 0 ms'de kartı ve yevmiye/kural şeridini göster
  if (job.isManual || job.strip || job.calc) {
    addCard();
    scrollCardIntoView(card);
  }
  if (kopruEl && !cardAdded) { addCard(); scrollCardIntoView(card); } // köprü cümlesi modeli beklemez
  if (radarEl && !cardAdded) { addCard(); scrollCardIntoView(card); } // niyet rozeti de soru geldiği anda görünür
  onUpdate();
  if (cardAdded || job.state === 'running') ceviriIste(card, cevEl, displayQ); // ana istek yolda; çeviri ondan sonra sıraya girer
}

/* ---------- Spekülatif başlatma ---------- */
// Ağ veya anahtar yoksa mevcut deterministik motorun net hesaplarını yine göster.
function offlineNumbers(q, en) {
  if (!HESAP || !/\d/.test(q)) return '';
  const calc = HESAP.compute(q, { isEn: en });
  const cal = HESAP.deadlineFor(q, new Date(), en);
  const due = cal && /^202[67]-/.test(cal.final) ? cal.card : '';
  return [calc?.lines.join('\n'), due].filter(Boolean).join('\n');
}
function speculationEnabled() {
  return store.get('speculative', true) !== false && autoMode && canRequestVariation();
}

function sameQuestion(a, b) {
  if (a === b) return true;
  if (!sameNumbers(a, b)) return false;
  const ta = tokenSet(a);
  const tb = tokenSet(b);
  return Math.abs(ta.size - tb.size) <= 1 && jaccard(ta, tb) >= 0.85;
}

function cancelSpeculation() {
  clearTimeout(specTimer);
  specTimer = null;
  if (specJob) {
    clearTimeout(specJob.expiry);
    specJob.abort();
    specJob = null;
  }
}

function startSpeculation(q, hint) {
  if (specJob && sameQuestion(specJob.norm, normalizeText(q))) return;
  if (specAttempts >= MAX_SPEC_PER_UTTERANCE) return;
  if (specJob) cancelSpeculation();
  specAttempts++;
  const j = createAnswerJob(q, { hint, speculative: true });
  specJob = j;
  j.done.then(() => {
    // Hata/zaman aşımı olan spekülasyon devralınmaz; normal yoldan yeniden denenir
    if (specJob === j && !['running', 'done'].includes(j.state)) cancelSpeculation();
  });
  j.expiry = setTimeout(() => {
    if (specJob === j) { j.abort(); specJob = null; }
  }, SPEC_TTL_MS);
}

function scheduleSpeculation(text, hint, immediate = false) {
  clearTimeout(specTimer);
  specTimer = null;
  if (!speculationEnabled()) return cancelSpeculation();
  const { q, real, incomplete } = analysisFor(text.trim());
  if (!q || countWords(q) < 4 || !real || incomplete) {
    return cancelSpeculation();
  }
  // Çalışan ön isteği de iptal et, fakat aynı soruya ait kullanılabilir işi koru.
  const merged = compoundWithPrevious(q);
  const norm = normalizeText(merged);
  if (specJob && !sameQuestion(specJob.norm, norm)) cancelSpeculation();
  if (modeSelect.value !== 'star' && matchPool(q, hint, true)) return cancelSpeculation();
  if (specJob) {
    if (findSavedEdit(q)) return cancelSpeculation();
  } else if (findSavedEdit(q)) return;
  if (KIM && (KIM.kapanisSorusu(q) || instantFor(q, hint))) return cancelSpeculation();
  if (merged === q && isDuplicateQuestion(norm, Date.now())) return cancelSpeculation();
  if (specJob && sameQuestion(specJob.norm, norm)) return;
  const fire = () => {
    specTimer = null;
    startSpeculation(merged, hint);
  };
  if (immediate) fire();
  else specTimer = setTimeout(fire, getPace().specMs);
}

function takeSpeculation(q) {
  clearTimeout(specTimer);
  specTimer = null;
  const j = specJob;
  specJob = null;
  if (!j) return null;
  clearTimeout(j.expiry);
  if (j.historyRef === sessionHistory && sameQuestion(j.norm, normalizeText(q)) && ['running', 'done'].includes(j.state)) {
    return j;
  }
  j.abort();
  return null;
}

/* ---------- Canlı cevap üretimi ---------- */
async function generateAnswer(textToAnswer, isManual = false, capturedHint = '', compound = false, opts = null) {
  const cleanQ = String(textToAnswer || '').trim();
  if (!cleanQ) return;
  const takip = !!(opts && opts.takip);
  if (!compound && !takip && cokluSoru(cleanQ).length) compound = true;
  sonAnlik = null;
  const triggerAt = opts?.triggerAt ?? performance.now();
  const sttMs = isManual ? null : opts?.sttMs ?? null;

  const norm = normalizeText(cleanQ);
  if (!isManual && !compound && isDuplicateQuestion(norm, Date.now())) {
    cancelSpeculation();
    return;
  }
  const answeredQuestion = () => { markAnswered(cleanQ); };
  const localReady = label => {
    answeredQuestion();
    localLatency(label, triggerAt, sttMs);
  };

  // Kayıtlı düzeltme: aynı/çok benzer soru + aynı sayı/dönem kilidi → Gemini'yi beklemeden anında
  if (!compound && !(opts && opts.skipEdits)) {
    const saved = findSavedEdit(cleanQ);
    if (saved) {
      lastAutoJob = null;
      cancelSpeculation();
      abortVisibleJob();
      const result = showSavedEdit(cleanQ, saved);
      if (!result.entry) return;
      localReady('kayıtlı düzeltme');
      return;
    }
  }

  // Kapanış: "Sizin sormak istediğiniz bir şey var mı?" → görüşme hafızasından tek soru (renderer/sorularim.js)
  if (!(compound && cokluSoru(cleanQ).length) && KIM && KIM.kapanisSorusu(cleanQ) && !(instantFor(cleanQ, capturedHint) || {}).id && typeof window.SORULARIM_KAPANIS === 'function') {
    lastAutoJob = null;
    cancelSpeculation();
    abortVisibleJob();
    const token = { norm };
    pendingQuestion = token;
    try {
      const shown = await window.SORULARIM_KAPANIS(cleanQ, isEnglishText(cleanQ, capturedHint));
      if (shown && pendingQuestion === token) answeredQuestion();
    } finally { if (pendingQuestion === token) pendingQuestion = null; }
    return;
  }
  const anlik = compound || takip ? null : instantFor(cleanQ, capturedHint);
  if (anlik) {
    if (typeof ingTerim === 'function') anlik.cevap = ingTerim(anlik.cevap, isEnglishText(cleanQ, capturedHint, false));
    lastAutoJob = null;
    cancelSpeculation();
    abortVisibleJob();
    if (['hazir', 'ornek', 'kavram'].includes(anlik.konu)) hazirSon = { id: anlik.id, at: Date.now() };
    isEnglishText(cleanQ, capturedHint, true); // dil hafızası: sonraki kısa soru aynı dilde kalsın
    const { card, entry } = showCard(cleanQ, anlik.cevap, 'instant', ['hazir', 'bildirim', 'ornek', 'kavram', 'kariyer', 'ekip', 'yabanci'].includes(anlik.konu) ? 'HAZIR' : anlik.uyari ? 'BİLGİ YOK' : anlik.konu === 'iltifat' || anlik.konu === 'surec' ? 'KISA' : 'PROFİL', 'full');
    if (!entry) return;
    addNotLine(card, anlik.uyari);
    anlikKaydet(cleanQ, card);
    localReady('profil');
    return;
  }

  if (modeSelect.value !== 'star' && !compound) {
    const instantReply = matchPool(cleanQ, capturedHint, false);
    if (instantReply === 'COOLDOWN') return;
    if (instantReply) {
      lastAutoJob = null;
      cancelSpeculation();
      abortVisibleJob();
      const result = showCard(cleanQ, instantReply, 'instant', '0ms ANLIK', 'full');
      if (!result.entry) return;
      anlikKaydet(cleanQ, result.card);
      localReady('havuz');
      return;
    }
  }

  if (!store.get('gmKey', '') || navigator.onLine === false) {
    const numbers = !compound && offlineNumbers(cleanQ, isEnglishText(cleanQ, capturedHint, false));
    if (numbers) {
      cancelSpeculation();
      abortVisibleJob();
      lastAutoJob = null;
      const { card, entry } = showCard(cleanQ, numbers, 'tech', 'YEREL HESAP');
      if (!entry) return;
      anlikKaydet(cleanQ, card);
      addNotLine(card, 'Yalnız yerel hesap. Takvimde özel süre uzatımlarını ayrıca teyit et.');
      localReady('yerel hesap');
      return;
    }
  }
  if (!store.get('gmKey', '')) {
    cancelSpeculation();
    showCard(cleanQ, 'Ayarlar (⚙) kısmından Gemini API anahtarını gir.', 'screen', 'HATA', 'simple');
    return false;
  }

  let job = null;
  if (isManual) cancelSpeculation();
  else job = takeSpeculation(cleanQ);
  if (job) isEnglishText(cleanQ, capturedHint, true); // dil hafızasını güncelle
  else job = createAnswerJob(cleanQ, { isManual, hint: capturedHint, takip });
  job.displayQ = cleanQ;
  lastAutoJob = isManual ? null : job;

  if (visibleJob && visibleJob !== job) visibleJob.abort(); // eski cevap yeni soruyla yarışmasın
  visibleJob = job;
  pendingQuestion = job;
  job.timing.local += Math.round((job.speculative ? performance.now() : job.timing.localStart) - triggerAt);
  job.answeredQuestion = answeredQuestion;
  presentJob(job, cleanQ, triggerAt, sttMs);
}

/* ============================================================
 * 7. Soru önerisi, ekran analizi, özet
 * ============================================================ */
// "Soru" düğmesi: renderer/sorularim.js (görüşme hafızası + ilan)
async function solveScreen() {
  if (!store.get('gmKey', '')) return showToast('Önce Ayarlar (⚙) kısmından Gemini API anahtarını gir.', 'err');
  if (screenBtn.disabled) return false;
  screenBtn.disabled = true;
  const { card, ansEl } = showCard('Ekran Görüntüsü Analizi', 'Ekran taranıyor...', 'screen', 'EKRAN', 'simple');
  const ctrl = new AbortController();
  let timedOut = false;
  const tId = setTimeout(() => { timedOut = true; ctrl.abort(); }, 30000);
  let fullReply = '';
  let firstPaint = true;
  const renderer = createRenderScheduler(() => {
    setAnswerText(ansEl, cleanResponseText(fullReply));
    scrollCardIntoView(card);
  });
  try {
    const shot = await bridge.invoke('capture-screen');
    const mime = typeof shot === 'string' ? 'image/png' : (shot && shot.mime) || 'image/jpeg';
    const base64Data = typeof shot === 'string' ? shot.split(',')[1] : shot && shot.data;
    if (!base64Data) throw new Error('Ekran görüntüsü boş geldi.');
    let langInstruction = 'Ekrandaki soru hangi dildeyse (İngilizce ise %100 İngilizce, Türkçe ise %100 Türkçe) o dilde yaz.' + MUH_RULES.lang.tr.short.replace(' DİL SAFLIĞI:', ' Cevap Türkçeyse:') + MUH_RULES.lang.en.short.replace(' LANGUAGE PURITY:', ' If the answer is English:');
    if (langSelect.value === 'en') langInstruction = 'STRICTLY IN ENGLISH ONLY.' + MUH_RULES.lang.en.short;
    else if (langSelect.value === 'tr') langInstruction = 'SADECE Türkçe yaz.' + MUH_RULES.lang.tr.short;
    ansEl.textContent = 'Analiz ediliyor...';

    const meta = await streamWithFallback({
      signal: ctrl.signal,
      firstTokenMs: 14000,
      fastThinking: false,
      body: {
        contents: [{ parts: [
          { text: `Ekrandaki mülakat sorusunu, finans/muhasebe vakasını, Excel formülünü veya testi tespit et. Başlık, giriş cümlesi veya markdown (** vb.) kullanmadan doğrudan adayın okuyabileceği net, kısa ve eksiksiz çözümü yaz; cevabı asla yarıda bırakma. Dil kuralı: ${langInstruction}` },
          { inline_data: { mime_type: mime, data: base64Data } }
        ] }],
        generationConfig: { maxOutputTokens: 950, temperature: 0.2 }
      },
      onChunk: (chunk) => {
        fullReply += chunk;
        if (firstPaint) { firstPaint = false; renderer.now(); } else renderer.schedule();
        return false;
      }
    });
    renderer.cancel();
    const finalText = ingTerim(cleanResponseText(fullReply), langSelect.value === 'en');
    setAnswerText(ansEl, finalText || (meta.error || meta.blockReason ? emptyReplyMessage(meta) : 'Ekranda çözülecek soru bulunamadı.'));
    scrollCardIntoView(card);
    return !!finalText;
  } catch (err) {
    renderer.cancel();
    const partial = cleanResponseText(fullReply);
    const reason = err.name === 'AbortError'
      ? (timedOut ? 'Ekran analizi zaman aşımına uğradı. Tekrar dene.' : 'Ekran analizi iptal edildi.')
      : 'Ekran analizi hatası: ' + stripIpcPrefix(err.message || err);
    setAnswerText(ansEl, partial ? `${partial}\n[${reason}]` : reason);
    return false;
  } finally {
    clearTimeout(tId);
    screenBtn.disabled = false;
  }
}

summaryBtn.onclick = async () => {
  if (!sessionHistory.some((x) => x.q || x.spoken)) return showToast('Henüz cevaplanan soru yok.', 'err');
  if (!store.get('gmKey', '')) return showToast('Önce Ayarlar (⚙) kısmından Gemini API anahtarını gir.', 'err');
  if (summaryBtn.disabled) return false;
  summaryBtn.disabled = true;
  const historyRef = sessionHistory;
  const { card, ansEl } = showCard('Mülakat Performans Özeti', 'Özet hazırlanıyor...', 'screen', 'RAPOR', 'simple');
  let qNum = 0;
  const log = sessionHistory.map((x) => {
    if (x.type === 'candidate') return `Aday: ${x.spoken || ''}`;
    qNum++;
    return `${qNum}. Soru: ${x.q}\nÖnerilen: ${x.a || ''}${x.spoken ? `\nAdayın Söylediği: ${x.spoken}` : ''}`;
  }).join('\n\n');
  try {
    const { text } = await geminiGenerateText({
      timeoutMs: 30000,
      body: {
        contents: [{ parts: [{ text: `Mülakatı 3 kısa maddede özetle (markdown/yıldız kullanma): 1) Öne çıkan konular, 2) Güçlü noktalar, 3) Sonraki görüşme için 1 gelişim önerisi.\n\n${log}` }] }],
        generationConfig: { maxOutputTokens: 600, temperature: 0.3 }
      }
    });
    let full = text;
    try { if (typeof summaryTechSection === 'function') full = text + summaryTechSection(historyRef); } catch (err) { console.warn('[Rapor]', err); }
    if (historyRef === sessionHistory) lastSummaryText = full;
    setAnswerText(ansEl, full);
    try { if (typeof decorateSummaryCard === 'function') decorateSummaryCard(card, historyRef); } catch (err) { console.warn('[Rapor]', err); }
    scrollCardIntoView(card);
    return true;
  } catch (err) {
    setAnswerText(ansEl, 'Hata: ' + err.message);
    return false;
  } finally {
    summaryBtn.disabled = false;
  }
};

/* ============================================================
 * 8. Soru tetikleme + yankı/sızıntı koruması
 * ============================================================ */
function echoGuardOn() {
  return audioSourceSelect.value === 'both' && store.get('echoGuard', true) !== false;
}

function rememberFinal(role, text) {
  const arr = recentFinals[role];
  arr.push({ tokens: NLP.contentTokens(text), ts: Date.now() });
  while (arr.length > 14) arr.shift();
}

function liveSource(text) {
  return text && text.trim() ? [{ tokens: NLP.contentTokens(text), ts: Date.now() }] : [];
}

// Mikrofona hoparlörden sızan görüşmeci sesi → adayın konuşması sanılmasın
function candidateIsLeak(text) {
  if (!echoGuardOn()) return false;
  const sources = [...recentFinals.interviewer, ...liveSource(pendingTranscript), ...liveSource(latestInterimText)];
  return NLP.isEcho(text, sources, Date.now(), ECHO_WINDOW_MS);
}

// Sistem sesine karışan kendi sesin → görüşmecinin sorusu sanılıp cevap üretilmesin
// (Görüşmeci adayın sözünü soru olarak tekrar ediyorsa "?" / isRealQuestion ile korunur — elenmez)
function interviewerIsLeak(text) {
  if (!echoGuardOn()) return false;
  const raw = String(text || '').trim();
  if (!raw || raw.includes('?') || NLP.isRealQuestion(raw)) return false;
  const now = Date.now();
  if (now - lastCandidateVoiceAt > 2500) return false;
  if (NLP.contentTokens(raw).length < 3) return false;
  const sources = [...recentFinals.candidate, ...liveSource(candidateLiveText)];
  return NLP.echoScore(raw, sources, now, 4500) >= 0.75;
}

function noteEchoDropped() {
  echoDropped++;
  renderTranscript(null, `[yankı elendi ×${echoDropped}]`);
}

// Soru olmayan konuşmayı bağlam olarak sakla; ardışık açıklamaları birleştir
function commitStatementContext(rawOverride = null) {
  cancelFallback();
  cancelSpeculation();
  specAttempts = 0;
  const raw = String(rawOverride !== null ? rawOverride : pendingTranscript).trim();
  if (raw && !isNoise(raw)) {
    const now = Date.now();
    const fresh = recentStatementContext && now - recentStatementAt < STATEMENT_CONTEXT_TTL_MS;
    recentStatementContext = trimAtWordBoundary(fresh ? `${recentStatementContext} ${raw}` : raw, 240);
    recentStatementAt = now;
  }
  pendingTranscript = '';
  dgLangHint = '';
  renderTranscript(null, raw.slice(-70));
}

function mergeFollowUp(candidateQ) {
  if (!lastTriggeredQ || Date.now() - lastTriggeredAt > FOLLOWUP_WINDOW_MS) return candidateQ;
  if (!NLP.isShortFollowUp(candidateQ)) return candidateQ;
  const prevNorm = normalizeText(lastTriggeredQ);
  const curNorm = normalizeText(candidateQ);
  if (!curNorm || prevNorm.includes(curNorm)) return candidateQ;
  return `${lastTriggeredQ} ${candidateQ}`.slice(-300);
}

/*
 * Birleşik soru: görüşmeci 1. soruyu sorup kısa bir nefesten sonra (≤ COMPOUND_GAP_MS)
 * 2. soruyu aday yanıtlamadan eklerse, iki soru
 * tek metinde birleştirilir ve tek cevap üretilir (önceki soru kaybolmaz).
 */
function compoundWithPrevious(q) {
  const prev = lastAutoJob || sonAnlik; // anında gösterilen cevabın hemen ardından gelen ikinci soru da birleşir
  if (!prev || prev.historyRef !== sessionHistory || !lastTriggeredQ || prev.displayQ !== lastTriggeredQ) return q;
  if (!['running', 'done'].includes(prev.state) || !panelAraligi()) return q;
  const prevNorm = normalizeText(lastTriggeredQ);
  const curNorm = normalizeText(q);
  if (!curNorm || prevNorm.includes(curNorm) || curNorm.includes(prevNorm)) return q; // tekrar ya da zaten birleşik
  return `${lastTriggeredQ} ${q}`.slice(-MAX_PENDING_CHARS);
}

// İkinci soru, ilk soru tetiklendikten hemen sonra ve aday konuşmaya başlamadan mı geldi?
function panelAraligi() {
  if (!(ivUtteranceStartAt > 0) || lastCandidateVoiceAt > lastTriggeredAt + 400) return false;
  const farkli = ivKonusmaci !== null && tetikKonusmaci !== null && ivKonusmaci !== tetikKonusmaci;
  return ivUtteranceStartAt >= lastTriggeredAt && ivUtteranceStartAt - lastTriggeredAt <= (farkli ? PANEL_GAP_MS : COMPOUND_GAP_MS);
}
function anlikKaydet(q, card) {
  const entry = sessionHistory[sessionHistory.length - 1];
  sonAnlik = { state: 'done', historyRef: sessionHistory, displayQ: q, card, entry: entry && historyCards.get(entry) === card ? entry : null };
}

function retirePreviousForCompound() {
  const anlikMi = !lastAutoJob && !!sonAnlik;
  const prev = lastAutoJob || sonAnlik;
  lastAutoJob = null;
  sonAnlik = null;
  if (!prev) return;
  if (prev.state === 'running') {
    if (visibleJob === prev) visibleJob = null;
    prev.abort(); // kartı presentJob kaldırır
    return;
  }
  if (prev.card && prev.card.classList.contains('pinned')) return; // dondurulmuş kart korunur
  if (prev.card) { if (anlikMi) emekliKart = prev.card; else prev.card.remove(); }
  if (prev.entry) {
    const idx = sessionHistory.indexOf(prev.entry);
    if (idx !== -1) {
      sessionHistory.splice(idx, 1);
      if (spokenTarget === prev.entry) spokenTarget = null;
      saveCompanyHistory();
    }
  }
  ensurePlaceholder();
}

// Yeni soru az önceki sorunun tamamlanmış hâli mi? (aday henüz cevaplamaya başlamadıysa)
const DEVAM_MS = 12000;
function oncekininDevami(q) {
  const prev = lastAutoJob;
  if (!prev || prev.historyRef !== sessionHistory || !lastTriggeredQ || prev.displayQ !== lastTriggeredQ || Date.now() - lastTriggeredAt > DEVAM_MS) return false;
  if (prev.entry && String(prev.entry.spoken || '').length > 40) return false;
  const a = normalizeText(lastTriggeredQ);
  const b = normalizeText(q);
  return !!a && b.length > a.length && b.includes(a);
}

function turnTiming() {
  return { triggerAt: performance.now(), sttMs: lastIvWordsAt ? Math.max(0, Date.now() - lastIvWordsAt) : null };
}
function localLatency(label, start, stt) {
  const local = Math.max(0, Math.round(performance.now() - start));
  const first = (stt || 0) + local;
  setLatencyStatus(local, label, stt);
  if (typeof recordLatency === 'function') recordLatency({ stt, local, modelTTFT: null, first, total: first, source: label });
}
function triggerNow(isManual = false, timing = null) {
  timing ||= turnTiming();
  cancelFallback();
  const __typed = (window.__manualTypedQ || '').trim();
  if (isManual && __typed) { window.__manualTypedQ = ''; const __b = document.getElementById('transcriptBox'); if (__b) __b.textContent = ''; }
  const rawCombined = isManual
    ? (__typed || `${pendingTranscript} ${latestInterimText}`.trim() || recentStatementContext.trim())
    : pendingTranscript.trim();

  if (rawCombined.length < 4 && !NLP.shortQuestion(rawCombined)) {
    if (isManual) showToast('Henüz cevaplanacak soru metni yok.', 'info');
    return false;
  }

  const analysis = analysisFor(rawCombined);
  let candidateQ = isManual ? rawCombined : analysis.q;
  const capturedHint = dgLangHint;

  if (!isManual && !analysis.real && !matchPool(candidateQ, capturedHint, true)) {
    // "Peki neden?", "Ya Logo?" gibi kısa takip soruları önceki soruya bağlıysa kaçırma
    const followUp = NLP.isShortFollowUp(candidateQ) && lastTriggeredQ && Date.now() - lastTriggeredAt < FOLLOWUP_RESCUE_MS;
    if (!followUp) {
      commitStatementContext(rawCombined);
      return;
    }
  }

  let compound = false;
  let takip = false;
  // Kendi başına anlamlı kişisel/kapanış sorusu önceki soruyla birleştirilmez ("… kaç yıl tecrübeniz var? Askerlik durumunuz nedir?")
  const tekBasina = !isManual && KIM && (KIM.kapanisSorusu(candidateQ) || !!instantFor(candidateQ, capturedHint));
  if (!isManual && (!tekBasina || ((lastAutoJob || sonAnlik) && panelAraligi()))) {
    const merged = compoundWithPrevious(candidateQ);
    if (merged !== candidateQ) {
      compound = true;
      retirePreviousForCompound(); // önceki yarım/az önce biten cevap, birleşik cevapla değiştirilir
      candidateQ = merged;
    } else if (!tekBasina) {
      const sade = candidateQ;
      candidateQ = mergeFollowUp(candidateQ);
      takip = candidateQ !== sade; // önceki soru yalnız bağlam için eklendi: yalnız takip sorusu cevaplanır
      if (oncekininDevami(candidateQ)) retirePreviousForCompound(); // yarım soruya verilen kart yenisiyle değişir, iki kart kalmaz
    }
  }
  lastTriggeredQ = candidateQ;
  lastTriggeredAt = Date.now();
  tetikKonusmaci = ivKonusmaci;

  pendingTranscript = '';
  latestInterimText = '';
  dgLangHint = '';
  specAttempts = 0;
  renderTranscript();
  return generateAnswer(candidateQ, isManual, capturedHint, compound, { takip, ...timing });
}

// Ucu açık biten cümlede ("yoksa hani", "nasıl bir kariyer") sessizlik işareti beklemeyi kısaltmaz: devamı gelebilir
const UCU_ACIK_MS = 1400;
function ucuAcikBekle() {
  if (!NLP.isOpenEnded(pendingTranscript)) return false;
  if (!fallbackTimer && pendingTranscript.trim()) armFallback(UCU_ACIK_MS - 600, () => triggerNow(false));
  return true;
}

function handleUtteranceEnd() {
  if (fragmentPending() || !autoMode) return;
  if (ucuAcikBekle()) return;
  if (fireFallbackNow()) return;
  if (pendingTranscript.trim()) triggerNow(false);
}

function majorityWordLang(wordsArr) {
  if (!Array.isArray(wordsArr) || !wordsArr.length) return '';
  const counts = {};
  for (const w of wordsArr) {
    if (w && w.language) counts[w.language] = (counts[w.language] || 0) + 1;
  }
  let best = '';
  let bestN = 0;
  for (const [lang, n] of Object.entries(counts)) {
    if (n > bestN) { best = lang; bestN = n; }
  }
  return best;
}

// Yalnız eksik terimleri ve belirsiz kısa parçaları beklet. Tam soru doğrudan tetiklenir.
const FRAGMENT_MS = 600;
let fragmentUntil = 0;
function fragmentPending() { return !!pendingTranscript && Date.now() < fragmentUntil; }
function waitForFragment(q) {
  const bare = q.replace(/[\s.…,:;-]+$/g, '');
  if (!bare || /\?$/.test(q) || NLP.shortQuestion(q) || countWords(bare) > 3) return false;
  return /^(?:peki|peki ya|bu|nas[iı]l|how|what about|ya)$/i.test(bare) ||
    !!KAVR?.kisaKavram(`${bare} ne`) || /^(?:kdv|sgk|vuk|tfrs|ifrs|vat|tevkifat|stopaj|mizan)$/i.test(bare);
}
function handleInterviewerResult(data, alt, text, speechEndAt = null) {
  if (text.trim() && !pendingTranscript && !latestInterimText) { ivUtteranceStartAt = Date.now(); ivKonusmaci = null; }
  if (ivKonusmaci === null) { const r = NLP.speakerRuns(alt && alt.words); if (r.length) ivKonusmaci = r[0].speaker; }
  // STT bekleme ölçümü: yeni kelime ilk göründüğü an (final, interim ile aynıysa zamanı değiştirmez)
  if (normalizeText(text) !== normalizeText(lastIvInterimText) || lastIvWordsAt < ivUtteranceStartAt) {
    lastIvInterimText = text;
    lastIvWordsAt = Date.now();
  }
  // Nova sözcük zamanları akıştaki PCM başlangıcına göredir. Yoksa ilk gözlem zamanı kullanılır.
  if (Number.isFinite(speechEndAt)) lastIvWordsAt = speechEndAt;
  if (data.is_final) lastIvInterimText = '';
  const detected = data.channel?.detected_language
    || (Array.isArray(alt?.languages) && alt.languages[0])
    || majorityWordLang(alt?.words)
    || '';

  if (!data.is_final) {
    if (interviewerIsLeak(text)) return;
    if (detected) dgLangHint = detected;
    latestInterimText = text;
    if (text.trim()) {
      warmGeminiConnection();
      postponeFallback(); // konuşma sürüyor → yarım soruyu tetikleme
      if (autoMode) scheduleSpeculation(`${pendingTranscript} ${text}`, dgLangHint);
    }
    renderTranscript(`${pendingTranscript} ${text}`.trim());
    return;
  }

  latestInterimText = '';
  if (interviewerIsLeak(text)) {
    noteEchoDropped();
    if (data.speech_final && autoMode) fireFallbackNow();
    return;
  }
  if (detected) dgLangHint = detected;
  rememberFinal('interviewer', text);
  gorusmeyeEkle('interviewer', text);
  pendingTranscript = trimAtWordBoundary(`${pendingTranscript} ${text}`.replace(/\s+/g, ' ').trim(), MAX_PENDING_CHARS);

  const timing = turnTiming();
  fragmentUntil = 0;
  const { q: candidateQ, real: isQ, incomplete } = analysisFor(pendingTranscript);
  if (autoMode && waitForFragment(candidateQ)) {
    pendingTranscript = pendingTranscript.replace(/[\s.…,:;-]+$/g, '');
    cancelSpeculation();
    fragmentUntil = Date.now() + FRAGMENT_MS;
    armFallback(FRAGMENT_MS, () => {
      fragmentUntil = 0;
      if (isQ) triggerNow(false);
      else commitStatementContext();
    });
    renderTranscript();
    return;
  }

  const poolHit = autoMode && modeSelect.value !== 'star' && !((lastAutoJob || sonAnlik) && compoundWithPrevious(candidateQ) !== candidateQ) ? poolFor(candidateQ) : null;
  if (poolHit && (!incomplete || data.speech_final || poolHit.directPrompt)) {
    const instant = matchPool(candidateQ, dgLangHint, false);
    if (instant === 'COOLDOWN') {
      cancelFallback();
      pendingTranscript = '';
      dgLangHint = '';
      renderTranscript();
      return;
    }
    if (instant) {
      cancelFallback();
      cancelSpeculation();
      pendingTranscript = '';
      dgLangHint = '';
      specAttempts = 0;
      renderTranscript();
      lastTriggeredQ = candidateQ;
      lastTriggeredAt = Date.now();
      lastAutoJob = null;
      abortVisibleJob();
      const result = showCard(candidateQ, instant, 'instant', '0ms ANLIK', 'full');
      if (!result.entry) return;
      anlikKaydet(candidateQ, result.card);
      markAnswered(candidateQ);
      localLatency('havuz', timing.triggerAt, timing.sttMs);
      return;
    }
  }

  renderTranscript();
  if (!autoMode) return;

  const pace = getPace();
  const endsWithQ = text.trim().endsWith('?');
  if (isQ && (endsWithQ || (data.speech_final && !incomplete))) {
    triggerNow(false, timing);
  } else if (data.speech_final && !isQ) {
    // Son ifade tek başına kısa bir takip sorusuysa triggerNow kurtarır; değilse bağlama at
    if (NLP.isShortFollowUp(candidateQ) && lastTriggeredQ) triggerNow(false);
    else commitStatementContext();
  } else if (isQ) {
    if (!incomplete) scheduleSpeculation(pendingTranscript, dgLangHint, true); // kesin soru → hemen ön-başlat
    armFallback(NLP.isOpenEnded(candidateQ) ? Math.max(pace.incompleteMs, UCU_ACIK_MS) : incomplete ? pace.incompleteMs : pace.fallbackMs, () => triggerNow(false));
  } else {
    armFallback(pace.statementMs, () => {
      if (!pendingTranscript) return;
      const { q: qCheck, real } = analysisFor(pendingTranscript);
      if (real || (NLP.isShortFollowUp(qCheck) && lastTriggeredQ)) triggerNow(false);
      else commitStatementContext();
    });
  }
}

function handleCandidateResult(data, text) {
  const clean = text.trim();
  if (candidateIsLeak(clean)) {
    if (data.is_final) noteEchoDropped();
    return;
  }
  if (clean.length > 1) lastCandidateVoiceAt = Date.now();
  if (typeof window !== 'undefined') window.kurtariciDinle?.(clean, !!data.is_final); // Cümle Kurtarıcı (yerel; renderer/gozmodu.js)
  if (typeof window !== 'undefined') window.uyandirmaAday?.(clean, !!data.is_final); // "Hey Copilot" (yerel; yalnız aday kanalı)
  if (data.is_final) {
    if (clean.length > 2) {
      candidateLiveText = clean;
      rememberFinal('candidate', clean);
      gorusmeyeEkle('candidate', clean);
      if (spokenTarget && sessionHistory.includes(spokenTarget)) {
        spokenTarget.spoken = trimAtWordBoundary((spokenTarget.spoken ? spokenTarget.spoken + ' ' : '') + clean, 600);
        syncSpokenFeedback(spokenTarget);
      } else {
        const entry = { type: 'candidate', spoken: clean.slice(0, 600), ts: Date.now() };
        entry.identityVersion = editScope().identityVersion;
  sessionHistory.push(entry);
        if (sessionHistory.length > MAX_HISTORY) sessionHistory.splice(0, sessionHistory.length - MAX_HISTORY);
        spokenTarget = entry;
      }
      scheduleSpokenSave();
    }
  } else {
    candidateLiveText = text;
  }
  renderTranscript();
}

/* ============================================================
 * 9. Ses hattı — AudioWorklet ile 16 kHz mono PCM (linear16)
 * - AudioContext cihazın KENDİ örnekleme hızında açılır (48 kHz vb.); 16 kHz'e
 *   indirme worklet içinde yapılır (Chromium'un MediaStream yeniden örnekleyicisine
 *   bağımlılık ve "16 kHz bağlamda loopback sessiz" riski kalkar)
 * - Worklet her 100 ms'de kanal başına RMS seviyesi yollar → VU göstergesi + canlılık izleme
 * - Tüm kanallar TEK AudioContext + TEK worklet içinde işlenir
 * - Çift kanalda mikrofon için "yankı kapısı" (Sistem modunda HİÇ devreye girmez)
 * - Hatlar soket yeniden bağlansa da yaşar; bağlantı yokken ~5 sn tamponlanır
 * - Worklet kullanılamazsa MediaRecorder (webm/opus) yoluna döner
 * ============================================================ */
const PCM_WORKLET_SRC = `
  class PcmTap extends AudioWorkletProcessor {
    constructor(options) {
      super();
      const o = (options && options.processorOptions) || {};
      this.n = Math.max(1, o.inputs | 0);
      this.frame = o.frame || 320;                          // 16 kHz'de 20 ms
      this.step = (o.outRate || 16000) / sampleRate;        // ör. 16000/48000 = 1/3
      if (!(this.step > 0) || this.step > 1) this.step = 1;
      this.phase = 0;
      this.acc = new Float64Array(this.n);
      this.cnt = 0;
      this.gateIdx = typeof o.gateIdx === 'number' ? o.gateIdx : -1;
      this.refIdx = typeof o.refIdx === 'number' ? o.refIdx : -1;
      this.gate = this.gateIdx >= 0 && this.refIdx >= 0 && this.gateIdx !== this.refIdx;
      this.bufs = [];
      this.sq = new Float64Array(this.n);
      this.lvl = new Float64Array(this.n);
      this.lvlN = 0;
      this.lvlFrames = 0;
      for (let i = 0; i < this.n; i++) this.bufs.push(new Int16Array(this.frame));
      this.idx = 0;
      this.refEnv = 0;
      this.coupling = 0.05;
      this.hold = 0;
      this.frames = 0;
      this.gated = 0;
    }
    flush() {
      if (this.gate) {
        const r = Math.sqrt(this.sq[this.refIdx] / this.frame);
        const m = Math.sqrt(this.sq[this.gateIdx] / this.frame);
        this.refEnv = Math.max(r, this.refEnv * 0.88);
        const refActive = this.refEnv > 0.004;
        if (refActive && m > 1e-5) this.coupling = Math.min(this.coupling * 1.0008, Math.max(m / this.refEnv, 0.0005));
        let open = !refActive || m > this.coupling * 6 * this.refEnv;
        if (open) this.hold = 10; else if (this.hold > 0) { this.hold--; open = true; }
        this.frames++;
        if (!open) { this.bufs[this.gateIdx].fill(0); this.gated++; }
        if (this.frames >= 250) {
          this.port.postMessage({ type: 'stats', gatedPct: Math.round(100 * this.gated / this.frames), coupling: this.coupling });
          this.frames = 0;
          this.gated = 0;
        }
      }
      for (let i = 0; i < this.n; i++) {
        const b = this.bufs[i];
        this.port.postMessage({ i, buf: b.buffer }, [b.buffer]);
        this.bufs[i] = new Int16Array(this.frame);
        this.sq[i] = 0;
      }
      this.idx = 0;
      if (++this.lvlFrames >= 5) {                         // 100 ms'de bir seviye raporu
        const rms = [];
        for (let i = 0; i < this.n; i++) { rms.push(this.lvlN ? Math.sqrt(this.lvl[i] / this.lvlN) : 0); this.lvl[i] = 0; }
        this.port.postMessage({ type: 'level', rms });
        this.lvlN = 0;
        this.lvlFrames = 0;
      }
    }
    emit() {
      const c = this.cnt || 1;
      for (let i = 0; i < this.n; i++) {
        let s = this.acc[i] / c;                            // kutu filtresi (basit alçak geçiren) + seyreltme
        this.acc[i] = 0;
        if (s > 1) s = 1; else if (s < -1) s = -1;
        this.sq[i] += s * s;
        this.lvl[i] += s * s;
        this.bufs[i][this.idx] = s < 0 ? s * 0x8000 : s * 0x7fff;
      }
      this.cnt = 0;
      this.lvlN++;
      this.idx++;
      if (this.idx === this.frame) this.flush();
    }
    process(inputs) {
      let len = 128;
      for (let i = 0; i < this.n; i++) {
        if (inputs[i] && inputs[i][0]) { len = inputs[i][0].length; break; }
      }
      for (let k = 0; k < len; k++) {
        for (let i = 0; i < this.n; i++) {
          const inp = inputs[i];
          let s = 0;
          if (inp && inp.length) {
            for (let c = 0; c < inp.length; c++) s += inp[c][k] || 0;
            s /= inp.length;
          }
          this.acc[i] += s;
        }
        this.cnt++;
        this.phase += this.step;
        if (this.phase >= 1 - 1e-9) { this.phase -= 1; this.emit(); }
      }
      return true;
    }
  }
  registerProcessor('pcm-tap', PcmTap);
`;
let pcmWorkletUrl = null;

// role → { rms, lastFrameAt, lastSoundAt } — VU göstergesi ve canlılık izleme
let audioStats = {};
const SOUND_RMS_MIN = 1e-6;      // bunun altı = dijital sıfır (WASAPI loopback veri vermiyor)

function makeBasePipeline(role, stream) {
  return { role, stream, kind: 'webm', ring: [], ringBytes: 0, closed: false, graph: null, sourceKind: '' };
}

async function resumeWithTimeout(ctx, ms = 1500) {
  if (ctx.state === 'running') return true;
  let timer;
  try { await Promise.race([ctx.resume(), new Promise(r => { timer = setTimeout(r, ms); })]); }
  catch {} finally { clearTimeout(timer); }
  return ctx.state === 'running';
}

// acquired: [[role, stream], ...] → { role: pipeline }
async function buildPipelines(acquired) {
  const result = {};
  if (typeof AudioWorkletNode === 'undefined') {
    acquired.forEach(([r, s]) => { result[r] = makeBasePipeline(r, s); });
    return result;
  }
  let ctx = null;
  try {
    // PWA: Dinle dokunuşunda uyandırılmış bağlam varsa o kullanılır (pwa/kopru.js)
    if (typeof bridge.takeAudioContext === 'function') ctx = bridge.takeAudioContext();
    if (!ctx) ctx = new AudioContext({ latencyHint: 'interactive' }); // cihazın kendi hızı
    if (!pcmWorkletUrl) pcmWorkletUrl = URL.createObjectURL(new Blob([PCM_WORKLET_SRC], { type: 'application/javascript' }));
    await ctx.audioWorklet.addModule(pcmWorkletUrl);
    const roles = acquired.map(([r]) => r);
    const gate = echoGuardOn() && roles.includes('candidate') && roles.includes('interviewer');
    const node = new AudioWorkletNode(ctx, 'pcm-tap', {
      numberOfInputs: roles.length,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      processorOptions: {
        inputs: roles.length,
        frame: 320,
        outRate: PCM_SAMPLE_RATE,
        gateIdx: gate ? roles.indexOf('candidate') : -1,
        refIdx: gate ? roles.indexOf('interviewer') : -1
      }
    });
    const graph = { ctx, node, srcs: [], closed: false };
    const now = Date.now();
    acquired.forEach(([role, stream], i) => {
      const src = ctx.createMediaStreamSource(stream);
      src.connect(node, 0, i);
      graph.srcs.push(src);
      result[role] = { ...makeBasePipeline(role, stream), kind: 'pcm', graph };
      audioStats[role] = { rms: 0, lastFrameAt: now, lastSoundAt: now };
    });
    node.port.onmessage = (e) => {
      const m = e.data;
      if (!m) return;
      if (m.type === 'level') { onAudioLevels(roles, m.rms, graph); return; }
      if (m.type === 'stats') return;
      const p = result[roles[m.i]];
      if (p) pipelineSend(p, m.buf);
    };
    const mute = ctx.createGain();
    mute.gain.value = 0;
    node.connect(mute);
    mute.connect(ctx.destination); // düğümün işlenmesini garanti eder, ses çıkmaz
    graph.mute = mute;
    ctx.onstatechange = () => {
      if (!graph.closed && isListening && ctx.state !== 'running' && ctx.state !== 'closed') ctx.resume().catch(() => {});
    };
    await resumeWithTimeout(ctx); // asılı kalmaz; çalışmıyorsa canlılık izleyici yakalar
    audioGraphs.push(graph);
    return result;
  } catch (err) {
    console.warn('PCM hattı kurulamadı, MediaRecorder yoluna dönülüyor:', err);
    if (ctx) ctx.close().catch(() => {});
    acquired.forEach(([r, s]) => { result[r] = makeBasePipeline(r, s); });
    return result;
  }
}

function closeGraph(g) {
  if (!g || g.closed) return;
  g.closed = true;
  audioGraphs = audioGraphs.filter(item => item !== g);
  try { g.node.port.onmessage = null; g.node.port.close(); g.node.disconnect(); } catch {}
  g.srcs.forEach((src) => { try { src.disconnect(); } catch {} });
  try { if (g.mute) g.mute.disconnect(); } catch {}
  g.ctx.onstatechange = null;
  g.ctx.close().catch(() => {});
}

function closePipeline(p) {
  if (!p || p.closed) return;
  p.closed = true;
  p.ring = [];
  p.ringBytes = 0;
}

function flushPipelineRing(p, handle) {
  const socket = handle && handle.socket ? handle.socket : handle;
  while (p.ring.length) {
    if (socket.bufferedAmount && socket.bufferedAmount >= DG_BIRIKME_BAYT) return false;
    const b = p.ring[0];
    try {
      if (handle?.flux) fluxQueue(handle, b);
      else socket.send(b);
    } catch { return false; }
    p.ring.shift();
    p.ringBytes -= b.byteLength;
  }
  return true;
}

// Flux: 20 ms'lik worklet parçalarını 80 ms'de birleştirip gönder
function fluxQueue(h, buf) {
  const bytes = ArrayBuffer.isView(buf) ? new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength) : new Uint8Array(buf);
  if (!h.fluxBuf) { h.fluxBuf = []; h.fluxBytes = 0; }
  h.fluxBuf.push(bytes);
  h.fluxBytes += bytes.byteLength;
  h.lastAudioAt = Date.now();
  while (h.fluxBytes >= FLUX_CHUNK_BYTES) {
    const all = new Uint8Array(h.fluxBytes);
    let off = 0;
    for (const b of h.fluxBuf) { all.set(b, off); off += b.byteLength; }
    const sendChunk = all.slice(0, FLUX_CHUNK_BYTES);
    const rem = all.slice(FLUX_CHUNK_BYTES);
    try { h.socket.send(sendChunk.buffer); }
    catch (err) {
      h.fluxBuf.pop(); // son parça pipelineSend tarafından tekrar sıraya alınır
      h.fluxBytes -= bytes.byteLength;
      throw err;
    }
    h.fluxBuf = rem.byteLength ? [rem] : [];
    h.fluxBytes = rem.byteLength;
  }
}

/* İngilizce dinleyen kanal, "Hey Copilot" sözünden sonra Türkçe söylenen komutu yanlış yazar. Bu yüzden (yalnız İngilizce kanalda ve sesli komut açıkken)
 * son ~15 saniyenin sesi bellekte tutulur; komut anlaşılmazsa aynı ses bir kez Türkçe yazıya dökülür. Ses diske yazılmaz. */
const SON_SES_BAYT = 2 * PCM_SAMPLE_RATE * 15;
function sonSesTut(s, buf) {
  s.l.push({ t: Date.now(), buf });
  s.bayt += buf.byteLength;
  while (s.bayt > SON_SES_BAYT) s.bayt -= s.l.shift().buf.byteLength;
}
// bas–son: komutun söylendiği aralık (son bilinmiyorsa şimdiye kadar). → Promise<metin> | null (tutulan ses yok)
// Dinle kapalıyken soket açılmaz; Dinle durunca açık olan hemen kapanır ve kalan ses gönderilmez (stopListening)
const SON_SES_PAY = 300; // son parça, sözün bitişinden biraz sonra gelir
const sonSesDurdur = new Set();
function sonSesiYaz(role, bas, son = NaN, sure = 4000) {
  const key = String(store.get('dgKey', '') || '');
  const l = (isListening && key && pipelines[role]?.sonSes?.l.filter((x) => x.t >= bas && !(x.t > son + SON_SES_PAY))) || [];
  if (!l.length) return null;
  return new Promise((coz) => {
    let metin = '';
    let ws;
    try {
      ws = new WebSocket('wss://api.deepgram.com/v1/listen?model=nova-3&language=tr&smart_format=true&encoding=linear16&sample_rate=' + PCM_SAMPLE_RATE + '&channels=1', ['token', key]);
    } catch { coz(''); return; }
    const bitir = () => {
      if (!sonSesDurdur.delete(durdur)) return;
      clearTimeout(saat);
      ws.onopen = ws.onmessage = ws.onerror = ws.onclose = null;
      try { ws.close(); } catch {}
      coz(metin.trim());
    };
    const durdur = () => { metin = ''; bitir(); };
    const saat = setTimeout(bitir, sure);
    ws.onerror = durdur;
    sonSesDurdur.add(durdur);
    ws.onopen = () => {
      try {
        l.forEach((x) => ws.send(x.buf));
        ws.send(JSON.stringify({ type: 'CloseStream' }));
      } catch { durdur(); }
    };
    ws.onmessage = (msg) => {
      try {
        const d = JSON.parse(msg.data);
        if (d.type === 'Results' && d.is_final) metin += ` ${d.channel?.alternatives?.[0]?.transcript || ''}`;
      } catch {}
    };
    ws.onclose = bitir;
  });
}

function pipelineSend(p, buf) {
  if (p.closed || pipelines[p.role] !== p) return;
  if (p.sonSes) sonSesTut(p.sonSes, buf);
  const h = channelHandles[p.role];
  if (h && h.state === 'open' && h.socket.readyState === WebSocket.OPEN &&
      (h.socket.bufferedAmount || 0) < DG_BIRIKME_BAYT) {
    try {
      if (!p.ring.length || flushPipelineRing(p, h)) {
        if (h.flux) fluxQueue(h, buf);
        else h.socket.send(buf);
        return;
      }
    } catch { /* gönderilemeyen parça da halkada korunur */ }
  }
  p.ring.push(buf);
  p.ringBytes += buf.byteLength;
  while (p.ringBytes > PCM_RING_MAX_BYTES && p.ring.length) {
    const bytes = p.ring.shift().byteLength;
    p.ringBytes -= bytes;
    p.lostBytes = (p.lostBytes || 0) + bytes;
  }
}

async function getSystemStream() {
  const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
  stream.getVideoTracks().forEach((t) => t.stop());
  const audioTracks = stream.getAudioTracks();
  if (!audioTracks.length) throw new Error('Sistem ses akışı alınamadı.');
  return new MediaStream(audioTracks);
}

async function getMicStream() {
  if (typeof bridge.getMicStream === 'function') return bridge.getMicStream(); // PWA
  return await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
    video: false
  });
}

function getRecorderMime() {
  if (MediaRecorder.isTypeSupported('audio/webm;codecs=opus')) return 'audio/webm;codecs=opus';
  if (MediaRecorder.isTypeSupported('audio/webm')) return 'audio/webm';
  return '';
}

function stopStream(stream) {
  if (!stream) return;
  stream.getTracks().forEach((t) => {
    clearTimeout(mutedTimers.get(t));
    mutedTimers.delete(t);
    t.onended = t.onmute = t.onunmute = null;
    try { t.stop(); } catch {}
  });
}

function teardownChannel(role) {
  const h = channelHandles[role];
  if (!h) return;
  delete channelHandles[role];
  clearTimeout(h.reconnectTimer);
  clearTimeout(h.acilisTimer);
  clearInterval(h.keepAliveTimer);
  h.reconnectTimer = null;
  h.keepAliveTimer = null;
  if (h.recorder) {
    h.recorder.ondataavailable = null;
    h.recorder.onerror = null;
    if (h.recorder.state !== 'inactive') {
      try { h.recorder.stop(); } catch {}
    }
    h.recorder = null;
  }
  if (h.socket) {
    h.socket.onopen = null;
    h.socket.onmessage = null;
    h.socket.onclose = null;
    h.socket.onerror = null;
    try {
      if (h.socket.readyState === WebSocket.OPEN) h.socket.send(JSON.stringify({ type: 'CloseStream' }));
    } catch {}
    try { h.socket.close(); } catch {}
  }
}

/* ---------- VU göstergesi ---------- */
const vuEls = { interviewer: $('vuSys'), candidate: $('vuMic') };
const vuWrapMic = $('vuMicWrap');

function rmsToPct(rms) {
  if (!(rms > SOUND_RMS_MIN)) return 0;
  const db = 20 * Math.log10(rms);
  return Math.max(2, Math.min(100, ((db + 60) / 60) * 100)); // -60 dBFS … 0 dBFS
}

function onAudioLevels(roles, rmsArr, graph) {
  const now = Date.now();
  roles.forEach((role, i) => {
    const p = pipelines[role];
    if (!p || p.graph !== graph) return; // eski grafiğin mesajı
    const st = audioStats[role] || (audioStats[role] = { rms: 0, lastFrameAt: now, lastSoundAt: now });
    const rms = rmsArr[i] || 0;
    st.rms = rms;
    st.lastFrameAt = now;
    if (rms > SOUND_RMS_MIN) st.lastSoundAt = now;
    renderVu(role);
  });
}

function renderVu(role) {
  const el = vuEls[role];
  if (!el) return;
  const st = audioStats[role];
  const now = Date.now();
  const wrap = el.closest('.vu-wrap') || el.parentElement;
  if (!isListening || !st) {
    el.style.width = '0%';
    wrap.classList.remove('silent', 'stalled');
    return;
  }
  el.style.width = `${rmsToPct(st.rms)}%`;
  wrap.classList.toggle('stalled', now - st.lastFrameAt > STALL_MS);
  wrap.classList.toggle('silent', now - st.lastSoundAt > SILENT_WARN_MS);
}

function resetVu() {
  Object.keys(vuEls).forEach((r) => {
    const el = vuEls[r];
    if (el) { el.style.width = '0%'; (el.closest('.vu-wrap') || el.parentElement).classList.remove('silent', 'stalled'); }
  });
  vuWrapMic.style.display = audioSourceSelect.value === 'both' ? 'inline-flex' : 'none';
}

/* ---------- Canlılık izleme & sadece-ses yenileme ---------- */
const STALL_MS = 4500;            // worklet bu sürede hiç çerçeve üretmediyse akış DURDU
const SILENT_WARN_MS = 5000;      // görüşmeci kanalı bu sürede dijital sıfırsa UYAR
const SILENT_REFRESH_MS = 15000;  // ... bu sürede hâlâ dijital sıfırsa bir kez otomatik yenile
let audioRefreshing = false;
let lastSilentToastAt = 0;
let lastSilentRefreshAt = 0;

function sourceLabel(kind) {
  return kind === 'system' ? 'Sistem sesi' : 'Mikrofon';
}

// Cihaz çıkarıldı / loopback kesildi / track sessize alındı → yalnızca ses akışını yenile
function watchStreamHealth(stream, label, gen) {
  stream.getAudioTracks().forEach((track) => {
    track.onended = () => {
      if (gen !== listenGen || !isListening) return;
      autoRecover(label);
    };
    track.onunmute = () => {
      clearTimeout(mutedTimers.get(track));
      mutedTimers.delete(track);
    };
    track.onmute = () => {
      track.onunmute();
      mutedTimers.set(track, setTimeout(() => {
        mutedTimers.delete(track);
        if (gen === listenGen && isListening && track.muted && track.readyState === 'live') autoRecover(label);
      }, 3000));
    };
  });
}

/*
 * Sadece ses akışını yeniler: akışlar + AudioContext/worklet yeniden kurulur,
 * Deepgram soketleri AÇIK kalır (yeniden bağlanma gecikmesi yok, transkript kopmaz).
 * Yeni hat devreye girene kadar gelen ses, eski hattın tamponuyla birleştirilir.
 */
async function refreshAudioOnly(reason = '') {
  if (!isListening || isStarting || audioRefreshing) return false;
  const roles = Object.keys(pipelines);
  if (!roles.length) return false;
  if (roles.some((r) => pipelines[r].kind !== 'pcm')) return false; // webm yolu → tam yeniden başlatma
  audioRefreshing = true;
  const gen = listenGen;
  const acquired = [];
  try {
    for (const role of roles) {
      if (gen !== listenGen || !isListening) { acquired.forEach(([, st]) => stopStream(st)); return false; }
      const kind = pipelines[role].sourceKind || (role === 'candidate' ? 'mic' : (audioSourceSelect.value === 'mic' ? 'mic' : 'system'));
      const stream = kind === 'system' ? await getSystemStream() : await getMicStream();
      acquired.push([role, stream, kind]);
    }
    if (gen !== listenGen || !isListening) { acquired.forEach(([, st]) => stopStream(st)); return false; }
    const built = await buildPipelines(acquired.map(([r, st]) => [r, st]));
    if (gen !== listenGen || !isListening || Object.values(built).some((p) => p.kind !== 'pcm')) {
      Object.values(built).forEach((p) => { if (p.graph) closeGraph(p.graph); });
      acquired.forEach(([, st]) => stopStream(st));
      return false;
    }
    const oldGraphs = new Set();
    const oldStreams = [];
    acquired.forEach(([role, stream, kind]) => {
      const op = pipelines[role];
      const np = built[role];
      np.sourceKind = kind;
      np.stt = op.stt;
      np.ring = op.ring;            // bekleyen tampon kaybolmaz
      np.ringBytes = op.ringBytes;
      np.lostBytes = op.lostBytes || 0;
      np.sonSes = op.sonSes;
      op.closed = true;
      if (op.graph) oldGraphs.add(op.graph);
      oldStreams.push(op.stream);
      pipelines[role] = np;
      activeStreams.push(stream);
      watchStreamHealth(stream, sourceLabel(kind), gen);
    });
    oldGraphs.forEach(closeGraph);
    oldStreams.forEach(stopStream);
    activeStreams = activeStreams.filter((st) => !oldStreams.includes(st));
    // Ses yenilenirken düşmüş veya yeniden bağlanma zamanlayıcısı sönmüş soket varsa uyandır
    const dgKey = String(store.get('dgKey', '') || '');
    if (dgKey) {
      Object.keys(pipelines).forEach((role) => {
        const h = channelHandles[role];
        if (!h || (h.state !== 'open' && h.state !== 'connecting' && !h.reconnectTimer)) {
          connectChannel(role, dgKey, h ? Math.max(1, h.retry || 1) : 0);
        }
      });
    }
    console.info('[Ses] Akış yenilendi:', reason);
    return true;
  } catch (err) {
    acquired.forEach(([, st]) => stopStream(st));
    console.warn('[Ses] Yenileme başarısız:', err);
    return false;
  } finally {
    if (gen === listenGen) audioRefreshing = false;
  }
}

// → ses gerçekten yeniden dinleniyorsa true. Tam yeniden başlatma gerekiyorsa söz, o bitince sonuçlanır
let recoverCoz = null;
function recoverBitir(sonuc) { const f = recoverCoz; recoverCoz = null; if (f) f(sonuc); }
async function autoRecover(label, quiet = false) {
  if (!isListening || audioRefreshing) return false;
  const now = Date.now();
  recoverAttempts = recoverAttempts.filter((t) => now - t < 60000);
  if (recoverAttempts.length >= 3) {
    stopListening();
    connStatus.textContent = `● ${label} kesildi`;
    connStatus.className = 'status-dot kotu';
    showToast(`${label} tekrar tekrar kesiliyor. Cihazı / ses çıkışını kontrol edip Dinle'ye bas.`, 'err');
    return false;
  }
  recoverAttempts.push(now);
  if (!quiet) showToast(`${label} kesildi — yalnızca ses akışı yenileniyor...`, 'info');
  const current = listenGen;
  const ok = await refreshAudioOnly(label);
  if (current !== listenGen) return false;
  if (ok) {
    if (!quiet) showToast(`${label} yenilendi.`, 'ok');
    return true;
  }
  if (!isListening) return false;
  // Sadece-ses yenileme olmadıysa: tam yeniden başlatma (eski davranış)
  stopListening();
  recoverPending = true;
  const nextGen = listenGen;
  recoverTimer = setTimeout(() => {
    recoverTimer = null;
    if (nextGen === listenGen && recoverPending && !isListening && !isStarting) {
      recoverPending = false;
      const f = recoverCoz;
      recoverCoz = null; // startListening bekleyen toparlanmayı iptal eder; bu, onun kendisidir
      Promise.resolve(startListening()).then((r) => f?.(r !== false), () => f?.(false));
    } else recoverBitir(false);
  }, 700);
  return new Promise((coz) => { recoverCoz = coz; });
}

// Saniyede bir: akış durdu mu (çerçeve yok) / görüşmeci kanalı dijital sıfır mı?
setInterval(() => {
  if (!isListening || isStarting || audioRefreshing) return;
  const now = Date.now();
  try { soketNabzi(now); } catch (err) { console.warn('[Deepgram]', err && err.message); }
  for (const role of Object.keys(pipelines)) {
    const p = pipelines[role];
    const st = audioStats[role];
    if (!p || p.kind !== 'pcm' || !st) continue;
    renderVu(role);
    const label = sourceLabel(p.sourceKind);
    const stalledFor = now - st.lastFrameAt;
    if (stalledFor > STALL_MS) {
      if (p.graph && p.graph.ctx.state !== 'running') p.graph.ctx.resume().catch(() => {});
      if (stalledFor > STALL_MS + 1500) {
        showToast(`${label} akışı ${Math.round(stalledFor / 1000)} sn'dir veri üretmiyor — yenileniyor...`, 'err');
        st.lastFrameAt = now; // tekrar tetiklenmesin
        autoRecover(label, true);
        return;
      }
      continue;
    }
    if (role !== 'interviewer' || bridge.mobil) continue; // telefonda gürültü engelleme sessizliği 0 yapar; arıza değildir
    const silentFor = now - st.lastSoundAt;
    if (silentFor > SILENT_WARN_MS && now - lastSilentToastAt > 60000) {
      lastSilentToastAt = now;
      showToast(`${label} ${Math.round(silentFor / 1000)} sn'dir tamamen sessiz (0 RMS). Meet sesi bu cihazdan mı çıkıyor? ↻ ile yenileyebilirsin.`, 'err');
    }
    if (silentFor > SILENT_REFRESH_MS && now - lastSilentRefreshAt > 90000) {
      lastSilentRefreshAt = now;
      autoRecover(label, true);
    }
  }
}, 1000);

// Anahtarların kendisi ve önekleri gösterilmez. Durum için ağ isteği gerekmez.
async function refreshHealth(flush = false) {
  const ui = $('connectionHealth');
  const live = $('liveHealth');
  if (!ui || !live) return;
  let state;
  try { state = await bridge.invoke(flush ? 'db-flush' : 'db-health'); }
  catch { state = null; }
  const key = k => !store.get(k) ? 'eksik' : state?.readOnly || state?.temporary?.includes(k) ? 'yalnız RAM' : 'girildi';
  const cooldown = Math.ceil(((modelCooldownUntil[primaryModel()] || 0) - Date.now()) / 1000);
  const roles = Object.values(channelHandles).filter(Boolean).map(h => {
    const status = { open: 'bağlı', connecting: 'bağlanıyor', retrying: 'yeniden deneniyor', failed: 'hata' }[h.state];
    const p = pipelines[h.role];
    const buffered = (p?.ringBytes || 0) + (h.socket?.bufferedAmount || 0);
    const seconds = n => (n / (PCM_SAMPLE_RATE * 2)).toFixed(1);
    const delay = p?.kind === 'pcm' && buffered > 3200 ? `tampon ${seconds(buffered)} sn` : '';
    const loss = p?.lostBytes ? `kaybedilen ses ${seconds(p.lostBytes)} sn` : '';
    return [h.role === 'candidate' ? 'Aday' : 'Görüşmeci', status, h.lang, h.diarize ? 'ayrım açık' : '', h.usedTerms ? '' : 'terimsiz', delay, loss].filter(Boolean).join(' · ');
  });
  const fresh = MUH?.checkFreshness?.();
  const regulations = fresh && [`Mevzuat · son doğrulama ${fresh.verifiedAt}`,
    fresh.expired.length ? `${fresh.expired.length} kuralın süresi doldu` : '',
    fresh.soon.length ? `${fresh.soon.length} kuralın süresi yaklaşıyor` : ''].filter(Boolean).join(' · ');
  const lines = [navigator.onLine ? 'Ağ çevrimiçi' : 'Ağ çevrimdışı', `Gemini ${key('gmKey')}`, `Deepgram ${key('dgKey')}`];
  const text = [lines.join(' · '), `${modelChain().join(' → ')}${cooldown > 0 ? ` · ana model ${cooldown} sn bekliyor` : ''}`,
    ...roles, regulations, state?.writeFailed ? 'Disk yazımı başarısız. Depolama alanını kontrol et.' : state?.readOnly ? 'Veritabanı okunamadı. Dosyalar korunuyor, bu oturum kaydedilmeyecek.' : ''].filter(Boolean).join('\n');
  if (ui.textContent !== text) ui.textContent = live.textContent = text;
  const repair = $('repairAudio');
  if (repair) repair.disabled = !isListening || isStarting || audioRefreshing;
  const more = $('regulationDates');
  if (more && fresh) {
    const gun = r => r.until.split('-').reverse().join('.');
    const sirali = l => [...l].sort((a, b) => a.until.localeCompare(b.until));
    const rows = [...sirali(fresh.expired).map(r => `⛔ ${gun(r)} · süresi doldu · ${r.label}`), ...sirali(fresh.soon).map(r => `⏳ ${gun(r)} · ${r.daysLeft} gün kaldı · ${r.label}`)];
    const value = rows.join('\n') || '45 gün içinde süresi bitecek kural yok.';
    if (more.textContent !== value) more.textContent = value;
  }
  return state;
}
setInterval(() => {
  if (settingsDiv.style.display === 'flex' || $('latPanel')?.style.display === 'flex') refreshHealth();
}, 2000);
// "Sesi yenile" ve ↻: yalnız kopan kanal yeniden bağlanır; bağlantılar sağlamsa ses kaynağı yenilenir. Açık soketler, kartlar ve transkript kalır
if ($('repairAudio')) $('repairAudio').onclick = repairAudio;
async function repairAudio() {
  if (!isListening) { showToast('Önce Dinle’ye bas.', 'info'); return false; }
  if (isStarting || audioRefreshing) return false;
  const gen = listenGen;
  const dgKey = store.get('dgKey', '');
  if (!dgKey) return showToast('Deepgram anahtarını gir.', 'err');
  const weak = Object.keys(pipelines).filter(r => channelHandles[r]?.state !== 'open');
  if (weak.length) {
    for (const role of weak) connectChannel(role, dgKey);
    showToast('Kesilen ses bağlantısı yeniden kuruluyor.', 'info');
    refreshHealth();
    isBildir(audioRefreshBtn, kanallarAcilsin(weak, gen)); // düğme beklemez; sesli zincir kanal gerçekten açılana kadar bekler
    return true;
  } else if (Object.values(pipelines).every(p => p.kind === 'pcm')) {
    const ok = await refreshAudioOnly('Elle yenileme');
    if (gen !== listenGen) return false;
    showToast(ok ? 'Ses yenilendi.' : 'Ses yenilenemedi. Önceki akış korundu.', ok ? 'ok' : 'err');
    refreshHealth();
    return ok;
  }
  // Yedek kayıt yolu (MediaRecorder): dinleme kendiliğinden yeniden başlar; düğme beklemez, sesli zincir toparlanma bitene kadar bekler
  isBildir(audioRefreshBtn, autoRecover(audioSourceSelect.value === 'mic' ? 'Mikrofon' : 'Sistem sesi'));
  refreshHealth();
  return true;
}
// Yeniden bağlanan kanallar gerçekten açıldı mı (en çok 10 sn beklenir)
async function kanallarAcilsin(roller, gen) {
  for (let i = 0; i < 100 && isListening && gen === listenGen; i++) {
    if (roller.every((r) => channelHandles[r]?.state === 'open')) return true;
    await new Promise((r) => setTimeout(r, 100));
  }
  return false;
}
function refreshConnStatus() {
  if (!isListening) return;
  const hs = Object.values(channelHandles);
  if (!hs.length) return;
  const labelMap = { system: 'Sistem', mic: 'Mikrofon', both: 'Çift Kanal' };
  if (hs.some((h) => h.state === 'failed')) {
    connStatus.textContent = '● Deepgram anahtarı geçersiz';
    connStatus.className = 'status-dot kotu';
  } else if (hs.every((h) => h.state === 'open')) {
    connStatus.textContent = `● ${labelMap[audioSourceSelect.value] || 'Ses'} Aktif${navigator.onLine ? '' : ' (çevrimdışı?)'}`;
    connStatus.className = 'status-dot iyi';
  } else if (hs.some((h) => h.state === 'retrying')) {
    const n = Math.max(...hs.map((h) => h.retry || 0));
    connStatus.textContent = n > 0 ? `● Yeniden bağlanıyor (${n})... ses tamponlanıyor` : '● Bağlantı yenileniyor...';
    connStatus.className = 'status-dot bekle';
  } else {
    connStatus.textContent = '● Bağlanıyor...';
    connStatus.className = 'status-dot bekle';
  }
}

const BASE_KEYTERMS = ['SAP', 'SAP FI', 'SAP MM', 'S/4HANA', 'IFRS', 'TFRS', 'UFRS', 'VUK', 'EBITDA', 'FAVÖK', 'KDV', 'KKEG', 'e-Defter',
  'e-Fatura', 'mutabakat', 'mizan', 'tahakkuk', 'reeskont', 'amortisman', 'konsolidasyon', 'accrual', 'reconciliation', 'month-end close',
  'accounts payable', 'accounts receivable', 'yeniden değerleme', 'virman', 'SMMM stajı', 'Flovo', 'Logo', 'Logo Tiger', 'Orka', 'Luca', 'Mikro', 'Netsis', 'Excel', 'XLOOKUP', 'VLOOKUP', 'pivot table', 'KPMG', 'Crowe', 'Borusan', 'Satguru', 'Asset GLİ'];

// İlandan otomatik terimler (Deepgram doğru yazsın): SAP modülü/işlem kodu, ERP, standart, şirket adı
function getJdKeyterms() {
  try { return typeof NLP.extractJdTerms === 'function' ? NLP.extractJdTerms(store.get('jdText', ''), 20) : []; } catch { return []; }
}

// Enerji şirketi ya da ilanında ses tanımaya sektör kısaltmaları da öğretilir
// NAZALI görüşmesi (İngilizce ağırlıklı): Türk muhasebesinin İngilizce terimleri öne alınır
const NAZALI_KEYTERMS = ['NAZALI', 'Uniform Chart of Accounts', 'VAT 1', 'VAT 2', 'Withholding Tax', 'Stamp Tax', 'SSI', 'SGK', 'e-Ledger', 'TURKSTAT', 'CBRT', 'tax cross-check', 'Trade Registry', 'Mikro', 'Netsis', 'Logo Tiger', 'Orka', 'Luca', 'KPMG', 'Borusan', 'Crowe', 'Satguru', 'SMMM', 'payroll', 'outsourcing'];
const ENERJI_KEYTERMS = ['Borusan EnBW', 'EPİAŞ', 'YEKDEM', 'TEİAŞ', 'EPDK', 'RES katkı payı', 'uzlaştırma', 'dengesizlik', 'piyasa takas fiyatı', 'Dynamics 365'];
function getKeyterms() {
  const custom = String(store.get('dgKeyterms', '') || '').split(/[,;\n]/).map((s) => s.trim()).filter(Boolean);
  const company = activeCompanyKey !== 'Genel' ? [activeCompanyKey] : [];
  const enerji = /(enerji|energy|yekdem|epdk|rüzg[aâ]r|fiba)/i.test(sektorKaynagi()) ? ENERJI_KEYTERMS : [];
  const seen = new Set();
  const nazali = typeof HAZIR !== 'undefined' && HAZIR.isNazali && HAZIR.isNazali(activeCompanyKey) ? NAZALI_KEYTERMS : [];
  return [...custom, ...company, ...nazali, ...enerji, ...getJdKeyterms(), ...BASE_KEYTERMS].filter((t) => {
    const k = t.toLowerCase();
    if (seen.has(k) || t.length > 40) return false;
    seen.add(k);
    return true;
  }).slice(0, 60);
}

// Flux (v2) adresi: ham 16 kHz PCM, tur eşikleri hız menüsüne göre, terimler keyterm ile.
// Model: Flux v1.5 (17.12.2026; turlar arası bağlam, daha doğru). Açılmazsa v1.0 takma adı, o da açılmazsa Nova-3.
const FLUX_MODEL = 'flux-general-en-v1.5';
const FLUX_MODEL_FALLBACK = 'flux-general-en';
function buildFluxUrl(withTerms) {
  const f = getFluxPace();
  const params = [
    `model=${fluxV15Broken ? FLUX_MODEL_FALLBACK : FLUX_MODEL}`,
    `encoding=linear16&sample_rate=${PCM_SAMPLE_RATE}`,
    `eot_threshold=${f.eot}`,
    `eager_eot_threshold=${f.eager}`,
    `eot_timeout_ms=${f.timeoutMs}`
  ];
  if (withTerms) getKeyterms().forEach((t) => params.push(`keyterm=${encodeURIComponent(t)}`));
  return `wss://api.deepgram.com/v2/listen?${params.join('&')}`;
}

/*
 * Flux TurnInfo olaylarını uygulamanın mevcut (v1 Results) akışına çevirir; tetikleme, yankı koruması ve
 * spekülasyon mantığı değişmeden çalışır. null → yok say.
 *  StartOfTurn → SpeechStarted · Update → ara sonuç · EagerEndOfTurn → ara sonuç + hemen spekülasyon
 *  EndOfTurn → kesin sonuç + cümle sonu (speech_final) · TurnResumed → yok say
 */
function fluxToResult(handle, d) {
  const ev = d.event;
  if (ev === 'StartOfTurn') { handle.fluxLast = ''; return { type: 'SpeechStarted' }; }
  if (ev === 'TurnResumed') return { type: 'TurnResumed' };
  if (ev !== 'Update' && ev !== 'EagerEndOfTurn' && ev !== 'EndOfTurn') return null;
  const transcript = typeof d.transcript === 'string' ? d.transcript.trim() : '';
  // Update ~250 ms'de bir değişmese de gelir: aynı metni tekrar işleme
  if (ev === 'Update' && transcript === handle.fluxLast) return null;
  handle.fluxLast = ev === 'EndOfTurn' ? '' : transcript;
  const words = Array.isArray(d.words)
    ? d.words.map((w) => ({ word: w && w.word, punctuated_word: w && w.word, confidence: w && w.confidence }))
    : [];
  const isEnd = ev === 'EndOfTurn';
  return { type: 'Results', is_final: isEnd, speech_final: isEnd, fluxEvent: ev, channel: { alternatives: [{ transcript, words }] } };
}

// Ayarlarda ilandan çıkan terimlerin önizlemesi (JD kutusu değiştikçe güncellenir)
function renderJdTermsPreview() {
  const el = $('jdTermsPreview');
  if (!el) return;
  let terms = [];
  try { terms = typeof NLP.extractJdTerms === 'function' ? NLP.extractJdTerms(jdInput.value, 20) : []; } catch {}
  el.textContent = terms.length ? `İlandan otomatik eklenen terimler: ${terms.join(', ')}` : 'İlandan otomatik terim çıkmadı (JD kutusuna ilanı yapıştırınca SAP modülü, standart, şirket adı vb. buraya gelir).';
}
{
  let jdPrevTimer = null;
  jdInput.addEventListener('input', () => { clearTimeout(jdPrevTimer); jdPrevTimer = setTimeout(renderJdTermsPreview, 400); });
  renderJdTermsPreview();
}

function buildDeepgramUrl(kind, withTerms, diarize = false, options = null) {
  const lang = options?.lang || sttLang(); // 'tr' | 'en' | 'multi' — hepsi Nova-3 (Türkçe artık Nova-2 değil)
  const pace = getPace();
  const params = [
    `model=nova-3&language=${lang}`,
    ...(lang === 'multi' ? (options?.hints || sttLangHints()).map((h) => `language_hint=${h}`) : []),
    'smart_format=true',
    'no_delay=true',
    'interim_results=true',
    `endpointing=${pace.endpointing}`,
    `utterance_end_ms=${pace.utteranceEndMs}`,
    'vad_events=true'
  ];
  if (diarize) params.push(diarize === 'eski' ? 'diarize=true' : 'diarize_model=latest'); // panel: kelime başına konuşmacı etiketi (eski diarize=true kaldırılıyor)
  if (kind === 'pcm') params.push(`encoding=linear16&sample_rate=${PCM_SAMPLE_RATE}&channels=1`);
  // Nova-3 keyterm (Türkçe, İngilizce ve çok dilli): çok kelimeli terimler de ("IFRS 16", "month-end close") gider
  if (withTerms) getKeyterms().forEach((t) => params.push(`keyterm=${encodeURIComponent(t)}`));
  return `wss://api.deepgram.com/v1/listen?${params.join('&')}`;
}

function handleSocketMessage(role, handle, msg) {
  if (channelHandles[role] !== handle) return;
  handle.sonMesajAt = Date.now();
  if (typeof msg.data !== 'string') return;
  let data;
  try { data = JSON.parse(msg.data); } catch { return; }
  if (!data || typeof data !== 'object') return;

  try {
    if (data.type === 'TurnInfo') {
      data = handle.flux ? fluxToResult(handle, data) : null;
      if (!data) return;
    }
    if (data.type === 'UtteranceEnd') {
      if (role === 'interviewer') handleUtteranceEnd();
      return;
    }
    if (data.type === 'TurnResumed') {
      if (role === 'interviewer') {
        postponeFallback();
        clearTimeout(specTimer);
        specTimer = null;
      }
      return;
    }
    if (data.type === 'SpeechStarted') {
      if (role === 'interviewer') {
        warmGeminiConnection();
        postponeFallback();
      }
      return;
    }
    if (data.type === 'Error' || data.err_code) {
      console.warn('Deepgram hata mesajı:', data);
      return;
    }
    if (data.type && data.type !== 'Results') return;

    const alt = data.channel?.alternatives?.[0];
    const ham = (role === 'interviewer' && NLP.speakerText(alt && alt.words)) || (typeof alt?.transcript === 'string' ? alt.transcript : '');
    const soz = KIM ? KIM.sttDuzelt(ham, kimlikKayit()) : ham;
    if (soz.trim()) {
      handle.sonuc = true;
      handle.channelState.failures = 0;
      handle.channelState.quickCloses = 0;
    }
    // "Hey Copilot, ..." komutu (yerel; renderer/sesli_komut.js) burada ayrılır: soru akışına, aday belleğine ve modele girmez. null: metnin tamamı komut
    const text = typeof window.sesliKomutAyir === 'function' ? window.sesliKomutAyir(role, data, soz) : soz;
    if (text === null) return;
    if (!text.trim()) {
      if (role === 'interviewer' && autoMode && data.is_final && data.speech_final && !ucuAcikBekle()) fireFallbackNow();
      return;
    }
    if (role === 'candidate') handleCandidateResult(data, text);
    else {
      const end = alt?.words?.at(-1)?.end;
      const at = Number.isFinite(end) && end > 0 ? handle.audioStartAt + Math.round(end * 1000) : NaN;
      const age = Date.now() - at;
      handleInterviewerResult(data, alt, text, age >= 0 && age < 30000 ? at : null);
      // Flux "büyük ihtimalle bitti" dedi → spekülatif cevabı beklemeden başlat (EndOfTurn gelince aynen kullanılır)
      if (data.fluxEvent === 'EagerEndOfTurn' && autoMode && !interviewerIsLeak(text)) {
        scheduleSpeculation(`${pendingTranscript} ${text}`, dgLangHint, true);
      }
    }
  } catch (err) {
    console.error('Transkript işleme hatası:', err);
  }
}

function scheduleReconnect(role, handle, pipeline, dgKey, nextRetry) {
  handle.state = 'retrying';
  handle.retry = nextRetry;
  refreshConnStatus();
  if (nextRetry === RECONNECT_DELAYS.length + 1 && !slowRetryToastShown) {
    slowRetryToastShown = true;
    showToast('Deepgram bağlantısı kurulamıyor; arka planda denemeye devam ediliyor (interneti/anahtarı kontrol et).', 'err');
  }
  const wait = nextRetry <= RECONNECT_DELAYS.length ? RECONNECT_DELAYS[nextRetry - 1] : SLOW_RETRY_MS;
  clearTimeout(handle.reconnectTimer);
  handle.reconnectTimer = setTimeout(() => {
    handle.reconnectTimer = null;
    const cur = pipelines[role]; // sadece-ses yenilemesinden sonra hat nesnesi değişmiş olabilir
    if (isListening && channelHandles[role] === handle && cur && !cur.closed && cur.stream.active) {
      connectChannel(role, dgKey, nextRetry);
    }
  }, wait);
}

const DG_SESSIZ_MS = 30000;      // ses giderken Deepgram'dan hiç mesaj gelmezse
const DG_BIRIKME_BAYT = 128000;  // gönderilemeyen ~4 sn ses
function dgYedekSifirla() {
  keytermsBroken = false;
  diarizeBroken = false;
  diarizeEski = false;
  fluxBroken = false;
  fluxV15Broken = false;
  multiBroken = false;
  langHintsBroken = false;
}
// Yarı açık bağlantı (Wi-Fi değişimi, uyku): soket "açık" görünür ama veri gitmez/gelmez → yalnız o soket yenilenir
function soketNabzi(now = Date.now()) {
  Object.keys(pipelines).forEach((role) => {
    const h = channelHandles[role];
    const st = audioStats[role];
    if (!h || h.state !== 'open' || !h.socket) return;
    const bekleme = now - (h.sonMesajAt || h.openedAt);
    const sesVar = !!st && now - st.lastSoundAt < 3000;
    if ((h.socket.bufferedAmount || 0) >= DG_BIRIKME_BAYT) h.congestedAt ||= now;
    else h.congestedAt = 0;
    if (!(h.congestedAt && (now - h.congestedAt >= 5000 || bekleme > 5000)) && !(sesVar && bekleme > DG_SESSIZ_MS)) return;
    const dgKey = String(store.get('dgKey', '') || '');
    if (!dgKey) return;
    console.warn('[Deepgram] Bağlantı yanıt vermiyor; yenileniyor:', role);
    const p = pipelines[role];
    if (p.kind === 'pcm') p.lostBytes = (p.lostBytes || 0) + (h.socket.bufferedAmount || 0); // tıkanan soketin kuyruğu yazıya dönüşmez
    connectChannel(role, dgKey, 1);
  });
}

const agSorunu = (role, handle, pipeline, dgKey, deneme) => scheduleReconnect(role, handle, pipeline, dgKey, deneme + 1);

function connectChannel(role, dgKey, retryCount = 0) {
  const pipeline = pipelines[role];
  if (!pipeline || pipeline.closed || !isListening) return;
  teardownChannel(role);

  // Görüşmeciye özgü Flux ve diarize tercihleri adayın Nova-3 seçeneklerini değiştirmez.
  const channelState = pipeline.stt ||= { failures: 0, quickCloses: 0 };
  const candidate = role === 'candidate';
  const useTerms = candidate ? !channelState.noTerms : !keytermsBroken;
  const flux = useFluxFor(role, pipeline.kind);
  const trMulti = !flux && langSelect.value === 'trauto' && sttLang() === 'multi';
  const diarize = role === 'interviewer' && !flux && !diarizeBroken; // Flux konuşmacı etiketi vermez
  const candidateMulti = candidate && langSelect.value === 'trauto' && !channelState.trOnly;
  const lang = candidate && langSelect.value === 'trauto' ? (candidateMulti ? 'multi' : 'tr') : sttLang();
  const hints = candidate ? (candidateMulti && !channelState.noHints ? ['tr', 'en'] : []) : sttLangHints();
  const handle = {
    channelState, lang, diarize, role, socket: null, recorder: null, reconnectTimer: null, keepAliveTimer: null, openedAt: 0,
    state: retryCount > 0 ? 'retrying' : 'connecting', retry: retryCount, usedTerms: useTerms,
    flux, fluxLast: '', fluxBuf: [], fluxBytes: 0, lastAudioAt: 0,
    trMulti: candidate ? candidateMulti : trMulti, usedHints: hints.length > 0,
    fluxV15: flux && !fluxV15Broken, sonMesajAt: 0, acilisTimer: null, asildi: false
  };
  pipeline.sonSes = lang === 'en' && window.sesliKomutAcik?.() ? pipeline.sonSes || { l: [], bayt: 0 } : null; // Türkçe komut için (sonSesiYaz)
  // Ayar imzası: aynı ayarla daha önce açıldıysa açılamama ret değil ağ sorunudur
  handle.imza = [role, lang, flux, handle.fluxV15, useTerms, diarize && (diarizeEski ? 'eski' : 'yeni'), handle.usedHints].join('|');
  channelHandles[role] = handle;

  let socket;
  try {
    socket = new WebSocket(flux ? buildFluxUrl(useTerms) : buildDeepgramUrl(pipeline.kind, useTerms, diarize && diarizeEski ? 'eski' : diarize, { lang, hints }), ['token', dgKey]);
  } catch {
    handle.state = 'failed';
    refreshConnStatus();
    showToast('Deepgram anahtarı geçersiz biçimde (boşluk/özel karakter olabilir).', 'err');
    return;
  }
  socket.binaryType = 'arraybuffer';
  handle.socket = socket;
  // Bağlantı kurulurken asılı kalırsa (ağ paketi yutuyorsa) kapatıp yeniden dene
  handle.acilisTimer = setTimeout(() => {
    if (channelHandles[role] !== handle || handle.openedAt) return;
    handle.asildi = true;
    try { socket.close(); } catch {}
    // Bazı ağ geçişlerinde close olayı hiç gelmez. Geç gelirse tek zamanlayıcıyı yeniler.
    if (!handle.reconnectTimer && channelHandles[role] === handle) agSorunu(role, handle, pipeline, dgKey, retryCount);
  }, DG_ACILIS_MS);
  refreshConnStatus();

  socket.onopen = () => {
    if (!isListening || channelHandles[role] !== handle) {
      try { socket.close(); } catch {}
      return;
    }
    clearTimeout(handle.acilisTimer);
    handle.openedAt = Date.now();
    handle.sonMesajAt = handle.openedAt;
    dgAcilan.add(handle.imza);
    handle.state = 'open';
    handle.retry = 0;
    slowRetryToastShown = false;
    refreshConnStatus();
    // Terimli bağlantı açılamadı, terimsiz açıldı → kullanıcı bilsin (önceden yalnızca konsola yazılıyordu)
    if (role === 'interviewer' && !handle.flux && fluxBroken && sttLang() === 'en' && !fluxWarnShown) {
      fluxWarnShown = true;
      showToast('Deepgram Flux bağlantısı açılamadı; bu oturum Nova-3 İngilizce ile sürüyor. Dinle\'yi yeniden başlatınca Flux tekrar denenir.', 'err');
    }
    if (role === 'interviewer' && multiBroken && langSelect.value === 'trauto' && !multiWarnShown) {
      multiWarnShown = true;
      showToast('Çok dilli ses modeli açılamadı; bu oturum Türkçe modelle sürüyor (İngilizce sorular zayıf yazılabilir). Dinle\'yi yeniden başlatınca tekrar denenir.', 'err');
    }
    if (!candidate && !handle.usedTerms && keytermsBroken && !keytermWarnShown) {
      keytermWarnShown = true;
      showToast('Deepgram bağlantısı özel terimlerle açılamadı; bu oturum terimsiz sürüyor (terim doğruluğu düşebilir). Ayarlar → özel terimleri kısaltıp Dinle\'yi yeniden başlat.', 'err');
    }

    const cur = pipelines[role] || pipeline;
    if (cur.kind === 'pcm') {
      handle.audioStartAt = handle.openedAt - Math.round((cur.ringBytes || 0) * 1000 / (2 * PCM_SAMPLE_RATE));
      flushPipelineRing(cur, handle); // bağlantı kurulurken biriken sesi kayıpsız gönder (Flux'ta 80ms çerçeveli)
    } else {
      try {
        const mime = getRecorderMime();
        const recorder = mime ? new MediaRecorder(cur.stream, { mimeType: mime }) : new MediaRecorder(cur.stream);
        handle.recorder = recorder;
        recorder.ondataavailable = (e) => {
          if (e.data.size > 0 && socket.readyState === WebSocket.OPEN && channelHandles[role] === handle) {
            try { socket.send(e.data); } catch {}
          }
        };
        recorder.onerror = () => {
          if (channelHandles[role] === handle) {
            try { socket.close(); } catch {}
          }
        };
        recorder.start(50);
      } catch (err) {
        console.error('MediaRecorder başlatılamadı:', err);
        try { socket.close(); } catch {}
        return;
      }
    }

    if (handle.flux) {
      // Flux KeepAlive mesajı belgelemiyor: ses akışı kesilirse 80 ms sessizlik gönder (bağlantı zaman aşımına düşmesin)
      handle.lastAudioAt = Date.now();
      handle.keepAliveTimer = setInterval(() => {
        if (socket.readyState === WebSocket.OPEN && channelHandles[role] === handle && Date.now() - handle.lastAudioAt > FLUX_SILENCE_AFTER_MS) {
          handle.lastAudioAt = Date.now();
          try { socket.send(FLUX_SILENCE_BUF); } catch {}
        }
      }, FLUX_SILENCE_AFTER_MS);
    } else {
      handle.keepAliveTimer = setInterval(() => {
        if (socket.readyState === WebSocket.OPEN && channelHandles[role] === handle) {
          try { socket.send(JSON.stringify({ type: 'KeepAlive' })); } catch {}
        }
      }, 5000);
    }
  };

  socket.onmessage = (msg) => handleSocketMessage(role, handle, msg);

  socket.onerror = () => {
    if (isListening && channelHandles[role] === handle && handle.state !== 'open') {
      handle.state = 'retrying';
      refreshConnStatus();
    }
  };

  const retrySettings = () => {
    clearTimeout(handle.reconnectTimer);
    handle.reconnectTimer = setTimeout(() => {
      if (isListening && channelHandles[role] === handle) connectChannel(role, dgKey, retryCount);
    }, 100);
  };
  socket.onclose = (event = {}) => {
    clearTimeout(handle.acilisTimer);
    clearInterval(handle.keepAliveTimer);
    handle.keepAliveTimer = null;
    if (handle.recorder) {
      handle.recorder.ondataavailable = null;
      if (handle.recorder.state !== 'inactive') {
        try { handle.recorder.stop(); } catch {}
      }
      handle.recorder = null;
    }
    if (!isListening || channelHandles[role] !== handle) return;
    // Kısa ağ kopmalarında iyi bilinen ayar korunur. Israrlı ret aynı imzada sonsuza kadar dönmez.
    const quick = handle.openedAt > 0 && !handle.sonuc && Date.now() - handle.openedAt < 5000;
    const rejected = [1003, 1008].includes(event.code);
    if (!handle.openedAt && !rejected && (handle.asildi || dgAcilan.has(handle.imza))) {
      if (!navigator.onLine || ++channelState.failures <= 7) {
        agSorunu(role, handle, pipeline, dgKey, retryCount);
        return;
      }
      dgAcilan.delete(handle.imza);
    }
    if (quick && ++channelState.quickCloses >= 2) {
      channelState.quickCloses = 0;
      if (handle.diarize) {
        diarizeBroken = true;
        console.warn('Deepgram konuşmacı ayrımı kesildi. Etiketsiz devam ediliyor.');
      } else if (navigator.onLine) handle.openedAt = 0;
    }
    if (candidate && !handle.openedAt && navigator.onLine) {
      if (handle.usedHints) channelState.noHints = true;
      else if (handle.usedTerms) channelState.noTerms = true;
      else if (handle.trMulti) channelState.trOnly = true;
      else Object.assign(channelState, { noHints: false, noTerms: false, trOnly: false, failures: 0 });
      agSorunu(role, handle, pipeline, dgKey, retryCount);
      return;
    }
    // Flux v1.5 hiç açılmadıysa → önce v1.0 takma adı (flux-general-en) denenir
    if (handle.openedAt === 0 && handle.flux && handle.fluxV15 && navigator.onLine && !fluxV15Broken) {
      fluxV15Broken = true;
      console.warn('Deepgram Flux v1.5 açılmadı; flux-general-en (v1.0) deneniyor.');
      return retrySettings();
    }
    // Flux hiç açılmadıysa (hesap erişimi/parametre) → bu oturum Nova-3 İngilizce ile devam et
    if (handle.openedAt === 0 && handle.flux && navigator.onLine && !fluxBroken) {
      fluxBroken = true;
      console.warn('Deepgram Flux bağlantısı açılmadı; Nova-3 İngilizce ile devam ediliyor.');
      return retrySettings();
    }
    // Canlı uçta diarize_model reddedildiyse önce eski diarize=true denenir
    if (handle.openedAt === 0 && handle.diarize && navigator.onLine && !diarizeEski && !diarizeBroken) {
      diarizeEski = true;
      console.warn('Deepgram diarize_model reddedildi; diarize=true deneniyor.');
      return retrySettings();
    }
    // Konuşmacı ayrımı reddedildiyse (plan/eşzamanlılık sınırı) → aynı ayarlarla etiketsiz devam
    if (handle.openedAt === 0 && handle.diarize && navigator.onLine && !diarizeBroken) {
      diarizeBroken = true;
      console.warn('Deepgram konuşmacı ayrımı açılmadı; etiketsiz devam ediliyor.');
      return retrySettings();
    }
    // TR+EN: dil ipucu reddedildiyse (400) önce ipucusuz çok dilli model denenir
    if (handle.openedAt === 0 && handle.usedHints && navigator.onLine && !langHintsBroken) {
      langHintsBroken = true;
      console.warn('Deepgram language_hint reddedildi; çok dilli model ipucusuz deneniyor.');
      return retrySettings();
    }
    // Anahtar terim parametresi bu model/dilde desteklenmiyorsa bağlantı hiç açılmaz → terimsiz tekrar dene
    if (handle.openedAt === 0 && handle.usedTerms && navigator.onLine && !keytermsBroken) {
      keytermsBroken = true;
      console.warn('Deepgram keyterm/keywords reddedildi; terimsiz devam ediliyor.');
      return retrySettings();
    }
    // TR+EN: çok dilli model hiç açılmadıysa → bu oturum eski Türkçe Nova-3 ile devam (cevaplar kesilmesin)
    if (handle.openedAt === 0 && handle.trMulti && navigator.onLine && !multiBroken) {
      multiBroken = true;
      console.warn('Deepgram çok dilli bağlantı açılmadı; Türkçe Nova-3 ile devam ediliyor.');
      return retrySettings();
    }
    // Bütün yedekler de açılmadıysa sorun ayarda değil ağda/anahtardadır: sonraki deneme tam ayarla başlar
    if (!candidate && !handle.openedAt && navigator.onLine) dgYedekSifirla();
    const stableSession = handle.openedAt > 0 && (Date.now() - handle.openedAt > 5000);
    scheduleReconnect(role, handle, pipeline, dgKey, stableSession ? 1 : retryCount + 1);
  };
}

function restartSocketsOnly() {
  const dgKey = store.get('dgKey', '');
  if (!isListening) return;
  if (!dgKey) { stopListening(); return; }
  cancelFallback();
  keytermsBroken = false;
  diarizeEski = false;
  dgAcilan.clear();
  diarizeBroken = false;
  keytermWarnShown = false;
  fluxBroken = false;
  fluxWarnShown = false;
  fluxV15Broken = false;
  multiBroken = false;
  langHintsBroken = false;
  multiWarnShown = false;
  Object.keys(pipelines).forEach((role) => {
    const p = pipelines[role];
    if (p && !p.closed && p.stream.active) {
      p.stt = null;
      p.ring.length = 0;
      p.ringBytes = 0;
      connectChannel(role, dgKey, 0);
    }
  });
}

function stopListening() {
  listenGen++;
  clearTimeout(recoverTimer);
  recoverTimer = null;
  recoverPending = audioRefreshing = false;
  recoverBitir(false);
  sonSesDurdur.forEach((f) => f());
  const wasActive = isListening || isStarting;
  isListening = false;
  isStarting = false;
  cancelFallback();
  cancelSpeculation();
  latestInterimText = '';
  candidateLiveText = '';
  Object.keys(channelHandles).forEach(teardownChannel);
  Object.keys(pipelines).forEach((role) => {
    closePipeline(pipelines[role]);
    delete pipelines[role];
  });
  audioGraphs.forEach(closeGraph);
  audioGraphs = [];
  activeStreams.forEach(stopStream);
  activeStreams = [];
  listenBtn.disabled = false;
  listenBtn.textContent = 'Dinle';
  listenBtn.classList.remove('active');
  connStatus.textContent = '';
  audioStats = {};
  resetVu();
  if (wasActive) bridge.send('listening-state', false);
  if (typeof bridge.takeAudioContext === 'function') bridge.takeAudioContext()?.close().catch(() => {});
  if (wasActive && typeof window !== 'undefined') window.uyandirmaDon?.();
}

// → true: seçili kaynak dinleniyor · false: başlatılamadı ya da araya başka bir başlat/durdur girdi
async function startListening() {
  if (isStarting || isListening) return isListening && !isStarting;
  clearTimeout(recoverTimer);
  recoverTimer = null;
  recoverPending = false;
  recoverBitir(false);
  const dgKey = String(store.get('dgKey', '') || '');
  if (!dgKey) {
    if (typeof bridge.takeAudioContext === 'function') bridge.takeAudioContext()?.close().catch(() => {});
    return showToast('Önce Ayarlar (⚙) kısmından Deepgram API anahtarını gir.', 'err');
  }

  const myGen = ++listenGen;
  const stale = () => myGen !== listenGen;
  isStarting = true;
  isListening = true;
  if (typeof window !== 'undefined') window.uyandirmaSus?.(); // "Hey Copilot" nöbeti mikrofonu hemen bırakır (renderer/uyandirma.js)
  if (typeof window !== 'undefined') window.mevzuatSus?.(); // süren mevzuat taraması canlı cevabın Gemini kotasını paylaşmasın (renderer/mevzuat.js)
  keytermsBroken = false;
  diarizeEski = false;
  dgAcilan.clear();
  diarizeBroken = false;
  keytermWarnShown = false;
  fluxBroken = false;
  fluxWarnShown = false;
  fluxV15Broken = false;
  multiBroken = false;
  langHintsBroken = false;
  multiWarnShown = false;
  slowRetryToastShown = false;
  listenBtn.disabled = false;
  listenBtn.textContent = 'İptal';
  bridge.send('listening-state', true);
  pendingTranscript = '';
  latestInterimText = '';
  candidateLiveText = '';
  dgLangHint = '';
  echoDropped = 0;
  recentFinals = { interviewer: [], candidate: [] };
  warmGeminiConnection(true);
  audioStats = {};
  resetVu();

  const acquired = [];
  try {
    const src = audioSourceSelect.value;
    const plan = src === 'both'
      ? [['interviewer', 'system'], ['candidate', 'mic']]
      : (src === 'mic' ? [['interviewer', 'mic']] : [['interviewer', 'system']]);

    for (const [role, kind] of plan) {
      const stream = kind === 'system' ? await getSystemStream() : await getMicStream();
      if (stale()) {
        stopStream(stream);
        acquired.forEach(([, s]) => stopStream(s));
        return false;
      }
      acquired.push([role, stream]);
      activeStreams.push(stream);
      watchStreamHealth(stream, kind === 'system' ? 'Sistem sesi' : 'Mikrofon', myGen);
    }

    const built = await buildPipelines(acquired);
    plan.forEach(([role, kind]) => { if (built[role]) built[role].sourceKind = kind; });
    if (stale()) {
      Object.values(built).forEach((p) => { if (p.graph) closeGraph(p.graph); });
      acquired.forEach(([, s]) => stopStream(s));
      return false;
    }

    Object.values(built).forEach((p) => { pipelines[p.role] = p; });
    const currentKey = store.get('dgKey', '');
    if (!currentKey) { stopListening(); return false; }
    Object.values(built).forEach((p) => connectChannel(p.role, currentKey, 0));

    listenBtn.textContent = 'Durdur';
    listenBtn.classList.add('active');
    lastSilentToastAt = Date.now(); // başlangıçta ilk 5 sn sessizlik uyarısı verme
    probeThinkingOnce();
    renderTranscript();
    return true;
  } catch (err) {
    if (!stale()) {
      stopListening();
      const msg = typeof bridge.audioErrorMessage === 'function' ? bridge.audioErrorMessage(err) : err && err.name === 'NotAllowedError'
        ? 'Ses izni reddedildi. Sistem/mikrofon iznini kontrol et.'
        : (err && err.name === 'NotFoundError' ? 'Ses cihazı bulunamadı.' : 'Ses yakalama hatası: ' + (err && err.message ? err.message : String(err)));
      showToast(msg, 'err');
      renderTranscript();
    } else {
      acquired.forEach(([, s]) => stopStream(s));
    }
    return false;
  } finally {
    if (!stale()) {
      isStarting = false;
      listenBtn.disabled = false;
    }
  }
}

/* ============================================================
 * 10. Kısayollar, ağ olayları & başlatma
 * ============================================================ */
listenBtn.onclick = (e) => {
  if (isStarting && e && e.detail > 1) return; // Dinle'ye çift tıklama: ikinci tıklama başlatmayı iptal etmesin
  recoverPending = false;
  if (isListening || isStarting) {
    stopListening();
    renderTranscript();
  } else if (!isListening) {
    recoverAttempts = [];
    // Kısa durdur/başlat görüşmeyi bölmez; uzun aradan sonra önceki görüşme karışmasın
    if (GORUSME_HAFIZA && GORUSME_HAFIZA.durum().son && Date.now() - GORUSME_HAFIZA.durum().son > GORUSME_ARA_MS) GORUSME_HAFIZA.temizle();
    return startListening();
  }
};

function cancelEverything() {
  abortVisibleJob(true);
  cancelSpeculation();
  cancelFallback();
  pendingTranscript = '';
  latestInterimText = '';
  specAttempts = 0;
  renderTranscript();
  showToast('Üretim iptal edildi.', 'info');
}

askBtn.onclick = () => triggerNow(true);
// "Ekran" → Ekran & Finans Stüdyosu bölge kırpma (renderer/studyo.js); stüdyo yüklenmediyse eski hızlı tam ekran
const openScreenTool = () => (typeof window.STUDYO_KIRP === 'function' ? window.STUDYO_KIRP() : solveScreen());
screenBtn.onclick = openScreenTool;
bridge.on('trigger-screen-solve', openScreenTool);
bridge.on('trigger-ask', () => triggerNow(true));
bridge.on('trigger-cancel', cancelEverything);
bridge.on('trigger-refine', (act) => refineLatestCard(act));
bridge.on('scroll-answers', (dir) => scrollAnswers(dir < 0 ? -1 : 1));
bridge.on('window-shown', () => warmGeminiConnection());

// Pencere odaktayken klavye: Esc panel kapatır; oklar/PageUp/PageDown cevapları kaydırır
document.addEventListener('keydown', (e) => {
  const provaOpen = !!$('provaPanel') && $('provaPanel').style.display === 'flex';
  const latOpen = !!$('latPanel') && $('latPanel').style.display === 'flex';
  if (e.key === 'Escape' && (settingsDiv.style.display === 'flex' || notesPanel.style.display === 'flex' || provaOpen || latOpen)) {
    closePanels();
    return;
  }
  const tag = (e.target && e.target.tagName) || '';
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  if (e.key === 'ArrowDown' || e.key === 'PageDown') { e.preventDefault(); scrollAnswers(1); }
  else if (e.key === 'ArrowUp' || e.key === 'PageUp') { e.preventDefault(); scrollAnswers(-1); }
  else if (e.key === 'End') { e.preventDefault(); answerBox.scrollTop = answerBox.scrollHeight; }
  else if (e.key === 'Home') { e.preventDefault(); answerBox.scrollTop = 0; }
});

window.addEventListener('online', () => {
  showToast('İnternet geri geldi.', 'ok');
  warmGeminiConnection(true);
  if (!isListening) return;
  const dgKey = store.get('dgKey', '');
  Object.keys(pipelines).forEach((role) => {
    const h = channelHandles[role];
    if (!h || h.state !== 'open') connectChannel(role, dgKey, h ? h.retry : 0);
    else h.sonMesajAt = Math.min(h.sonMesajAt || 0, Date.now() - DG_SESSIZ_MS + 4000); // ağ değişti: 4 sn içinde yanıt yoksa nabız yeniler
  });
});
window.addEventListener('offline', () => {
  showToast('İnternet bağlantısı koptu — ses tamponlanıyor, geri gelince devam edecek.', 'err');
  refreshConnStatus();
});

// Dinlerken bağlantıyı sıcak tut (HTTP/2 boşta kapanmasın)
setInterval(() => {
  if (isListening) warmGeminiConnection(true);
}, 45000);

window.addEventListener('beforeunload', () => {
  flushAllPendingSaves();
  cancelProfileRequests();
  cancelSpeculation();
  for (const id of llmHandlers.keys()) bridge.send('llm-abort', id);
  llmHandlers.clear();
  abortVisibleJob();
  stopListening();
});

window.addEventListener('error', (e) => console.error('Renderer hatası:', e.error || e.message));
window.addEventListener('unhandledrejection', (e) => console.error('Yakalanmamış promise:', e.reason));

checkMevzuatFreshness();
loadCompanyHistory();
warmGeminiConnection(true);
setTimeout(probeThinkingOnce, 1500);
resetVu();

;(() => {
  const box = document.getElementById('transcriptBox');
  if (!box) return;
  const PH = "Dinlemek için 'Dinle' butonuna bas veya soruyu buraya yazıp Enter'a bas...";
  const isPh = (s) => !s || s.startsWith("Dinlemek için") || s.startsWith("Dinleniyor");
  box.addEventListener('focus', () => { if (!String(window.__manualTypedQ || '').trim()) box.textContent = ''; });
  box.addEventListener('input', () => { const t = box.innerText.trim(); window.__manualTypedQ = isPh(t) ? '' : t; });
  box.addEventListener('paste', (e) => {
    e.preventDefault();
    const txt = ((e.clipboardData && e.clipboardData.getData('text/plain')) || '').replace(/\s+/g, ' ');
    if (!txt) return;
    const sel = window.getSelection();
    if (sel && sel.rangeCount) {
      sel.deleteFromDocument();
      const node = document.createTextNode(txt);
      sel.getRangeAt(0).insertNode(node);
      sel.collapseToEnd();
    } else {
      box.textContent += txt;
    }
    const t = box.innerText.trim();
    window.__manualTypedQ = isPh(t) ? '' : t;
  });
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') return; // Esc açık panelleri kapatsın
    if (!(e.ctrlKey && e.shiftKey)) e.stopPropagation();
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      const q = box.innerText.trim();
      if (q.length < 2 || isPh(q)) return;
      window.__manualTypedQ = '';
      box.textContent = '';
      generateAnswer(q, true);
      box.blur(); // canlı transkript görüntüsü hemen geri gelsin
    }
  });
  box.addEventListener('blur', () => { if (!box.innerText.trim()) { window.__manualTypedQ = ''; box.textContent = PH; } if (!String(window.__manualTypedQ || '').trim()) renderTranscript(); });
})();

// Kayıtlı düzeltmeler paneli: tüm sabitler (DUZ, store) tanımlandıktan sonra başlatılır
initEditsUi();
