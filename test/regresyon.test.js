'use strict';
// Denetim regresyonları: alt sekme açık kalmışken paneli başka akışın açması, telefondaki sesli komut düğmeleri, yüzen düğmelerin yeri,
// oturumluk GitHub belirteci, Gist zaman aşımı ve çok parçalı ERP dosya adı. Gerçek index.html ve betikler sahte sayfada çalışır; ağ yoktur.
const { test } = require('node:test'); const assert = require('node:assert/strict'); const vm = require('node:vm');
const { sayfaAc, src } = require('./sahte_sayfa');
const bekle = async (h, n = 20) => { for (let i = 0; i < n; i++) await h.tik(); };

test('Alt sekme açık kalmışken kısayol ve belge akışı Stüdyo’yu ana görünümle açar; düğmeyle elle açınca alt sekme yerinde kalır', async () => {
  const h = sayfaAc(); const alt = () => h.el('studyoPanel').dataset.alt;
  assert.ok(h.run("MODUL.ac('studyo','hesaplayici')")); h.run('closePanels()'); assert.equal(alt(), 'hesaplayici');
  h.yay('trigger-screen-solve'); await bekle(h); assert.ok(h.acik('studyoPanel'), 'ekran kırpma paneli açar'); assert.equal(alt(), 'ana', 'kırpılan görsel ve sonucu gizli bölümde kalmaz');
  h.run("MODUL.ac('studyo','hesaplayici')"); h.run('STUDYO_ARAC.ac()'); assert.ok(h.acik('studyoPanel')); assert.equal(alt(), 'ana', 'fatura / belge akışı (STUDYO_ARAC.ac) ana görünüme döner');
  h.run("MODUL.ac('studyo','hesaplayici')"); h.el('studyoBtn').click(); assert.equal(h.acik('studyoPanel'), false); h.el('studyoBtn').click(); assert.ok(h.acik('studyoPanel')); assert.equal(alt(), 'hesaplayici', 'elle kapatıp açınca kaldığı yer korunur');
});

test('Mevzuat bildirimine tıklanınca duyurular görünür; vergi takvimi bildirimi kendi sekmesini açmaya devam eder', async () => {
  const h = sayfaAc({ seed: { mevzuatTakip: { bildirim: true } }, invoke: { 'bildirim-gonder': async () => true } }); const alt = () => h.el('mevzuatPanel').dataset.alt;
  h.run("MODUL.ac('mevzuat','kapanis')"); h.run('closePanels()'); h.yay('mevzuat-ac'); assert.ok(h.acik('mevzuatPanel')); assert.equal(alt(), 'ana', 'kapalı panel duyurularla açılır');
  h.run("MODUL.ac('mevzuat','kapanis')"); h.yay('mevzuat-ac'); assert.equal(alt(), 'ana', 'açık panelde de duyurulara dönülür');
  h.run("store.set('takvimBildirimGun','')"); assert.equal(await h.run('TAKVIM_UYAR()'), true); h.run('closePanels()'); h.yay('mevzuat-ac'); assert.equal(alt(), 'takvim', 'takvim bildirimi Vergi Takvimi’ni açar');
});

test('İlana göre plan: Başvurular alt sekmesi açık kalmışsa Prova ana görünüme döner', () => {
  const h = sayfaAc(); h.run("MODUL.ac('prova','basvuru')"); h.run('closePanels()'); h.el('settingsBtn').click(); h.el('jdText').value = 'IFRS ve SAP bilen, konsolidasyon deneyimli finans uzmanı aranıyor.'; h.el('planFromJdBtn').click();
  assert.ok(h.acik('provaPanel')); assert.equal(h.el('provaPanel').dataset.alt, 'ana'); assert.match(src('renderer/ozellikler.js'), /window\.provaAc = [\s\S]{0,400}MODUL\.ana\('prova'\)/, '"Provaya Ekle" de ana görünüme döner');
});

function telefon() {
  const h = sayfaAc(); delete h.ctx.electronAPI; h.bridge.mobil = true; let dinleyici; h.ctx.SpeechRecognition = class { constructor() { dinleyici = this; } start() {} abort() {} }; h.run(src('pwa/mobil.js'));
  const soyle = async (s) => { h.el('pwaVoiceCmdBtn').click(); const d = dinleyici; await d.onresult({ results: [[{ transcript: s }]] }); d.onend(); h.ilerlet(600); await h.tik(); return h.toast(); };
  return { h, soyle };
}
test('Telefonda sesli komut: açık paneli ikinci söz kapatmaz, alt sekmeden ana görünüme döner; "fiş çek" Banka sekmesindeyken de kamerayı açar', async () => {
  const { h, soyle } = telefon(); let kamera = 0; h.el('masrafKameraBtn').addEventListener('click', () => { kamera++; });
  await soyle('masraf'); assert.ok(h.acik('masrafPanel')); h.run("MODUL.ac('masraf','banka')"); assert.equal(h.el('masrafPanel').dataset.alt, 'banka');
  assert.match(await soyle('masraf'), /Masraf açıldı/); assert.ok(h.acik('masrafPanel'), 'açık panel kapanmaz'); assert.equal(h.el('masrafPanel').dataset.alt, 'ana');
  h.run("MODUL.ac('masraf','xml')"); await soyle('fiş çek'); assert.ok(h.acik('masrafPanel')); assert.equal(h.el('masrafPanel').dataset.alt, 'ana', 'kamera düğmesi görünür bölümdedir'); assert.equal(kamera, 1);
  await soyle('ayarlar'); assert.ok(h.acik('settings')); await soyle('ayarlar'); assert.ok(h.acik('settings'), 'Ayarlar ikinci sözde kapanmaz');
  await soyle('notlar'); assert.ok(h.acik('notesPanel')); await soyle('notlar'); assert.ok(h.acik('notesPanel'));
  assert.equal(h.giden('llm-start').length, 0, 'yerel komut, modele gitmez');
});
test('Telefonda "sil": yalnız görüşme geçmişi düğmesine gider, iki adımlıdır; kapalı Ayarlar’daki profil silme düğmesine dokunmaz', async () => {
  const { h, soyle } = telefon(); const sil = h.el('resetBtn'); const profil = h.el('delProfileBtn');
  assert.match(await soyle('sil'), /bir kez daha/); assert.equal(sil.dataset.armed, '1'); assert.notEqual(profil.dataset.armed, '1');
  await soyle('sil'); assert.notEqual(sil.dataset.armed, '1', 'ikinci söz onaylar'); assert.notEqual(profil.dataset.armed, '1', 'profil silme hiç kurulmaz');
  const s = src('pwa/mobil.js'); assert.match(s, /const gorunur = \(b\) => !b\.hidden && \(typeof b\.getClientRects !== 'function' \|\| b\.getClientRects\(\)\.length > 0\)/, 'metinle aranan düğme görünür olmalı'); assert.match(s, /clickById\('askBtn'\) \|\| clickByText\(\['cevapla'\]\)/);
});

test('Sesli komut ve sesli okuma düğmeleri üst başlıktadır (Ayarlar’ın solunda): içeriğin üstünde yüzmez; anahtar kutusu ortak sınıfı kullanır', () => {
  const { h } = telefon(); const ids = h.belge.querySelector('.ust-araclar').children.map((x) => x.id); const sira = (id) => ids.indexOf(id);
  assert.ok(sira('pwaTtsBtn') >= 0 && sira('pwaVoiceCmdBtn') > sira('pwaTtsBtn') && sira('settingsBtn') > sira('pwaVoiceCmdBtn'), ids.join(','));
  const js = src('pwa/mobil.js'); const css = src('pwa/mobil.css');
  assert.doesNotMatch(js, /[tv]btn\.style\.cssText/); assert.doesNotMatch(js, /lbl\.style\.cssText/); assert.match(js, /lbl\.className = 'chk'/); assert.doesNotMatch(js, /document\.body\.appendChild\([tv]btn\)/);
  assert.doesNotMatch(css, /#pwa(?:VoiceCmd|Tts)Btn[^{}]*\{[^}]*position:\s*fixed/, 'yüzen (sabit konumlu) düğme kalmadı'); assert.match(css, /\.pwa \.ust-araclar > #pwaVoiceCmdBtn, \.pwa \.ust-araclar > #pwaTtsBtn \{ width: 40px; min-width: 40px; height: 40px;/);
  assert.doesNotMatch(src('index.html'), /pwaVoiceCmdBtn|pwaTtsBtn/, 'masaüstü sayfasına sızmaz');
});

function kopru({ seed = {}, fetchImpl } = {}) {
  const m = new Map(Object.entries(seed)); const zaman = [];
  const localStorage = { get length() { return m.size; }, key: (i) => [...m.keys()][i], getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => m.delete(k) };
  const w = { localStorage, isSecureContext: true, navigator: { onLine: true }, fetch: fetchImpl || (() => Promise.reject(new TypeError('Failed to fetch'))) };
  const document = { documentElement: { classList: { add() {} } }, querySelector: () => ({ content: '9.9.9' }), addEventListener() {}, visibilityState: 'visible' };
  vm.runInContext(src('pwa/kopru.js'), vm.createContext({ window: w, document, URL, AbortController, Uint8Array, console: { warn() {}, error() {} }, setTimeout: (f, ms) => { zaman.push({ f, ms }); return zaman.length; }, clearTimeout: (k) => { if (zaman[k - 1]) zaman[k - 1].f = null; }, Blob }));
  return { c: w.copilot, m, zaman };
}
const yanit = (status, json) => ({ status, json: async () => json });
test('Telefon: kalıcı saklama kapatılınca GitHub belirteci diskten silinir ama oturumda kalır; eski düz kayıt açılışta bir kez RAM’e alınır', async () => {
  const istek = []; const ag = async (u, o) => { istek.push(o.headers.authorization); return yanit(200, []); };
  const a = kopru({ seed: { copilotpro_persist_keys: '1', 'copilotpro:gistPat': '"ghp_kalici_belirtec_0123456789"' }, fetchImpl: ag });
  assert.equal(a.c.loadDbSync().gistPat, 'ghp_kalici_belirtec_0123456789'); a.c.useSessionKeys(); assert.ok(a.m.has('copilotpro:gistPat'), 'kalıcı kipte disk durur');
  assert.equal(a.c.setPersistKeys(false), false); assert.equal(a.m.has('copilotpro:gistPat'), false, 'diskten silinir');
  assert.equal((await a.c.invoke('gist-istek', { yol: '/gists?per_page=100', yontem: 'GET' })).status, 200, 'oturum sürerken senkron çalışır'); assert.deepEqual(istek, ['Bearer ghp_kalici_belirtec_0123456789']);
  a.c.send('db-set', 'gistPat', ''); await assert.rejects(a.c.invoke('gist-istek', { yol: '/gists?per_page=100', yontem: 'GET' }), /belirteci kayıtlı değil/, 'kullanıcı silince oturumdan da gider');
  const b = kopru({ seed: { 'copilotpro:gistPat': '"ghp_eski_duz_kayit_0123456789abc"' }, fetchImpl: ag }); b.c.loadDbSync(); b.c.useSessionKeys(); assert.equal(b.m.has('copilotpro:gistPat'), false);
  assert.equal((await b.c.invoke('gist-istek', { yol: '/gists?per_page=100', yontem: 'GET' })).status, 200); assert.equal(istek.at(-1), 'Bearer ghp_eski_duz_kayit_0123456789abc');
});
test('Telefon: yanıt vermeyen Gist isteği 90 saniyede kesilir ve nedeni Türkçe yazılır; izinsiz adres hâlâ reddedilir', async () => {
  const k = kopru({ seed: { copilotpro_persist_keys: '1', 'copilotpro:gistPat': '"ghp_kalici_belirtec_0123456789"' }, fetchImpl: (u, o) => new Promise((_, red) => { o.signal.addEventListener('abort', () => red(Object.assign(new Error('aborted'), { name: 'AbortError' }))); }) });
  const s = k.c.invoke('gist-istek', { yol: '/gists', yontem: 'POST', govde: { files: { 'copilotpro-senkron.json': { content: '{}' } } } }); await new Promise((r) => setImmediate(r));
  const sure = k.zaman.find((x) => x.ms === 90000); assert.ok(sure, '90 saniyelik sınır kurulur'); sure.f(); await assert.rejects(s, /GitHub zamanında yanıt vermedi/);
  await assert.rejects(k.c.invoke('gist-istek', { yol: '/user', yontem: 'GET' }), /İzin verilmeyen Gist isteği/);
});

test('ERP: uzun adlı çok parçalı Luca dosyasında "1-3" eki kesilmez, adlar birbirinden ayrılır ve 60 karakteri aşmaz', () => {
  const E = require('../renderer/erp_aktar.js'); const FIS = [{ kod: '770', borc: 10, alacak: 0, tarih: '2026-12-01' }, { kod: '102', borc: 0, alacak: 10, tarih: '2026-12-01' }];
  const l = Array.from({ length: 120 }, (_, i) => FIS.map((x) => ({ ...x, fis: `f${i}` }))).flat(); const d = E.dosyalar('luca', l, { ad: 'Kurumlar Vergisi Dönem Sonu Kapanış ve Yansıtma Kayıtları 2026' }).map((x) => x.ad);
  assert.equal(d.length, 3); assert.equal(new Set(d).size, 3); d.forEach((ad, i) => { assert.ok(ad.endsWith(` ${i + 1}-3`), ad); assert.ok(ad.length <= 60, ad); });
  assert.deepEqual(E.dosyalar('logo', FIS, { ad: 'Banka' }).map((x) => x.ad), ['Logo Tiger Banka']); assert.deepEqual(E.dosyalar('luca', l, { ad: 'Banka' }).map((x) => x.ad), ['Luca Banka 1-3', 'Luca Banka 2-3', 'Luca Banka 3-3']);
});

test('Canlı hat: Dinle’ye basılınca süren mevzuat taraması bırakılır; hata sayılmaz, dinleme bitince yeniden denenebilir', async () => {
  const h = sayfaAc({ seed: { gmKey: 'demo' } }); h.el('mevzuatBtn').click(); h.el('mevzuatKritikBtn').click(); await bekle(h, 6);
  const giden = () => h.giden('llm-start').filter((e) => /:streamGenerateContent/.test(e[2].url)).length; const kesilen = () => h.giden('llm-abort').length; assert.equal(giden(), 1, 'tarama isteği yolda'); assert.equal(kesilen(), 0); assert.ok(h.el('mevzuatKritikBtn').disabled);
  h.run('startListening().catch(() => {})'); await bekle(h, 12);
  assert.ok(kesilen() >= 1, 'istek iptal edilir'); assert.equal(giden(), 1, 'sıradaki modele geçilmez'); assert.match(h.el('mevzuatDurum').textContent, /görüşme başladığı için durduruldu/);
  assert.equal(h.el('mevzuatKritikBtn').disabled, false); assert.ok(!(h.db.mevzuatTakip && h.db.mevzuatTakip.deneme && h.db.mevzuatTakip.deneme.kritik), 'bir saatlik hata beklemesi başlamaz'); assert.doesNotMatch(h.toast(), /yapılamadı/);
  assert.match(src('renderer/app.js'), /window\.uyandirmaSus\?\.\(\);[^\n]*\n\s*if \(typeof window !== 'undefined'\) window\.mevzuatSus\?\.\(\);/);
});

test('Excel: "History" adlı sayfa ve takvimde olmayan tarih dosyayı bozmaz; 30 Şubat sessizce 2 Mart’a kaymaz', async () => {
  const X = require('../renderer/xlsx_yaz.js'); const ExcelJS = require('exceljs'); const S = (ad) => ({ ad, sutunlar: [{ ad: 'Tarih', tur: 'tarih' }, { ad: 'Tutar', tur: 'tl' }], satirlar: [['2026-12-31', 1], ['2026-02-30', 2], ['2026-13-45', 3], ['2024-02-29', 4]] });
  const w = new ExcelJS.Workbook(); await w.xlsx.load(await X.yaz(ExcelJS, { ad: 't', sayfalar: [S('History'), S('history'), S('Çok uzun bir sayfa adı otuz bir karakteri aşan'), S('Yevmiye')] }));
  const adlar = w.worksheets.map((s) => s.name); assert.equal(adlar.length, 4); assert.equal(new Set(adlar.map((a) => a.toLowerCase())).size, 4); adlar.forEach((a) => { assert.notEqual(a.toLowerCase(), 'history'); assert.equal(a, a.trim()); assert.ok(a.length <= 31, a); }); assert.equal(adlar[3], 'Yevmiye');
  const h = [2, 3, 4, 5].map((r) => w.worksheets[0].getCell(r, 1).value); assert.ok(h[0] instanceof Date && h[0].toISOString().startsWith('2026-12-31')); assert.equal(h[1], '2026-02-30'); assert.equal(h[2], '2026-13-45'); assert.ok(h[3] instanceof Date && h[3].toISOString().startsWith('2024-02-29'), 'artık yıl günü geçerlidir');
});
