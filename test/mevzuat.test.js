'use strict';
// Mevzuat sekmesi: yanıt çözümü, resmî bağlantı süzgeci, boş yanıt / düşünme / kota yedekleri, zamanlama, bildirim ve sesli komut. Ağ yoktur.
const test = require('node:test');
const assert = require('node:assert/strict');
const EventEmitter = require('node:events');
const vm = require('node:vm');
const M = require('../renderer/mevzuat.js');
const { sayfaAc, src } = require('./sahte_sayfa.js');
const { main } = require('./canli_ortam.js');

const AN = Date.UTC(2026, 11, 28, 9); // Pazartesi 28.12.2026 12:00 (Türkiye)
const YON = 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/abc';
const MADDE = (ek = {}) => { const o = { BAŞLIK: 'VUK Sirküleri 190: KDV beyanname süresi uzatıldı', STATÜ: 'YÜRÜRLÜKTE', YAYIM: '28.12.2026', YÜRÜRLÜK: '28.12.2026', 'SON TARİH': '31.12.2026', KAYNAK: 'https://www.gib.gov.tr/mevzuat/190', ÖZET: 'Süre uzatıldı.', ETKİ: 'Beyanname 31 Aralık’a kadar verilebilir.', ...ek }; return Object.entries(o).map(([k, v]) => `${k}: ${v}`).join('\n'); };
const ARAMA = { webSearchQueries: ['site:gib.gov.tr sirküler'], groundingChunks: [{ web: { uri: `${YON}2`, title: 'haber.example' } }, { web: { uri: YON, title: 'gib.gov.tr' } }] };
const yanit = (text, { bitis = 'STOP', arama = ARAMA } = {}) => ({ ok: true, status: 200, parcalar: [{ candidates: [{ content: { parts: text === null ? [] : [{ text: 'gizli düşünce', thought: true }, { text }] } }] }, { candidates: [{ finishReason: bitis, ...(arama ? { groundingMetadata: arama } : {}) }] }] });
const red = (status, hata) => ({ ok: false, status, hata });
async function kos(yanitlar, modeller = ['gemini-helium', 'gemini-3-flash-preview'], ek = {}) {
  const istek = []; const l = [...yanitlar]; const gonder = async (model, govde) => { istek.push({ model, dusunme: govde.generationConfig.thinkingConfig?.thinkingLevel || '', govde }); const y = l.shift(); if (y instanceof Error) throw y; return y; };
  const r = await M.calistir({ gonder, modeller, tur: 'kritik', an: AN, ...ek }).catch((e) => e); return { r, istek, sira: istek.map((x) => `${x.model}:${x.dusunme}`) };
}

test('Yanıt maddelere ayrılır; taslak, ileri tarihli yürürlük ve resmî olmayan bağlantı koddan denetlenir', () => {
  const l = M.coz([MADDE(), MADDE({ BAŞLIK: 'KDV Genel Uygulama Tebliğ Taslağı' }), MADDE({ BAŞLIK: 'Stopaj kararı', YÜRÜRLÜK: '01.01.2027' }), MADDE({ BAŞLIK: 'Haber', KAYNAK: 'https://haber.example/gib.gov.tr', STATÜ: 'YÜRÜRLÜKTE DEĞİL', 'SON TARİH': 'yok' })].join('\n###\n'), AN);
  assert.deepEqual(l.map((x) => x.statu), ['yururlukte', 'taslak', 'ileri', 'belirsiz']); assert.deepEqual(l.map((x) => !!x.link), [true, true, true, false]);
  assert.deepEqual([l[0].yayim, l[0].son, l[3].son], ['28.12.2026', '31.12.2026', '']); assert.match(l[0].etki, /31 Aralık/);
  assert.equal(M.coz(`**BAŞLIK:** A tebliği\n- STATÜ: TASLAK\n1. ÖZET: bir\niki`, AN)[0].ozet, 'bir iki', 'biçim sapmaları hoş görülür'); assert.equal(M.coz(MADDE({ YAYIM: '31.02.2026' }), AN)[0].yayim, '', 'olmayan tarih gösterilmez');
});

test('Bağlantı süzgeci: yalnız resmî alan adları, Google kaynak yönlendirmesi ve Google araması açılır', () => {
  for (const u of ['https://www.resmigazete.gov.tr/eskiler/2026/12/20261228-1.htm', 'https://ebelge.gib.gov.tr/duyuru', 'https://www.hmb.gov.tr/x', YON, 'https://www.google.com/search?q=a']) assert.equal(M.acilabilir(u), u);
  assert.equal(M.acilabilir('http://www.gib.gov.tr/a'), 'https://www.gib.gov.tr/a');
  for (const u of ['https://gib.gov.tr.example.com/', 'https://sahtegib.gov.tr/', 'https://gib.gov.tr@example.com/', 'https://gib.gov.tr:8443/', 'javascript:alert(1)', 'file:///C:/Windows', 'https://www.google.com/url?q=x', 'https://vertexaisearch.cloud.google.com/baska', '', null]) assert.equal(M.acilabilir(u), '', String(u));
});

test('İstek: Google araması açık, düşünme sınırlı, geniş kota; sıcaklık ve kapanmış gemini-2.5-flash gönderilmez', async () => {
  const { istek } = await kos([yanit(MADDE())]); const g = istek[0].govde; assert.deepEqual(g.tools, [{ google_search: {} }]); assert.deepEqual(g.generationConfig, { maxOutputTokens: 16384, thinkingConfig: { thinkingLevel: 'low' } });
  const t = g.systemInstruction.parts[0].text; for (const x of ['resmigazete.gov.tr', 'gib.gov.tr', 'ebelge.gib.gov.tr', 'hmb.gov.tr', 'TASLAK', 'YÜRÜRLÜK', 'KAYNAK', 'ETKİ']) assert.ok(t.includes(x), x); assert.match(g.contents[0].parts[0].text, /26\.12\.2026 - 28\.12\.2026/);
  assert.deepEqual(M.modelZinciri('gemini-4-neon', 'gemini-2.5-flash'), ['gemini-helium', 'gemini-3.8-flash', 'gemini-2.5-flash-lite']);
});

test('Boş yanıt: aynı model daha az düşünmeyle, sonra sıradaki model denenir; düşünme metni cevap sayılmaz', async () => {
  const a = await kos([yanit(null, { bitis: 'MAX_TOKENS' }), yanit(MADDE())]); assert.deepEqual(a.sira, ['gemini-helium:low', 'gemini-helium:minimal']); assert.equal(a.r.maddeler.length, 1);
  const b = await kos([yanit(null), yanit(''), yanit('DÜZENLEME YOK')]); assert.deepEqual(b.sira, ['gemini-helium:low', 'gemini-helium:minimal', 'gemini-3-flash-preview:low']); assert.deepEqual(b.r.maddeler, []);
  const c = await kos([yanit(null), yanit(null), yanit(null), yanit(null)]); assert.match(c.r.message, /boş yanıt \(STOP\)/); assert.equal(c.istek.length, 4, 'sonsuz deneme yok');
});

test('Hatalar: düşünme reddi düşürülür, kota ve ağ hatası sıradaki modele geçer, geçersiz anahtar hemen durur', async () => {
  const a = await kos([red(400, 'thinking level low is not supported'), red(400, 'thinking_level unsupported'), yanit(MADDE())]); assert.deepEqual(a.sira, ['gemini-helium:low', 'gemini-helium:minimal', 'gemini-helium:']);
  const b = await kos([red(429, 'quota'), new Error('75 sn içinde yanıt gelmedi')]); assert.equal(b.istek.length, 2); assert.match(b.r.message, /quota[\s\S]*75 sn[\s\S]*ücretli katman/);
  const c = await kos([red(400, 'API key not valid')]); assert.equal(c.istek.length, 1); assert.match(c.r.message, /anahtarı geçersiz/);
  assert.equal((await kos([red(429, 'quota'), yanit(MADDE())], ['gemini-3.8-flash', 'gemini-2.5-flash-lite'])).sira[1], 'gemini-2.5-flash-lite:', '2.5 ailesine düşünme düzeyi gönderilmez');
  assert.match((await kos([new Error('x')], undefined, { cevrimici: () => false })).r.message, /İnternet bağlantısı yok/);
});

test('Google araması yapılmadıysa sonuç doğrulanmamış sayılır; kesilen yanıtta yarım madde atılır; kaynaklarda resmî olan öndedir', async () => {
  const a = await kos([yanit(MADDE(), { arama: null }), yanit(MADDE())]); assert.equal(a.r.aramasiz, undefined); assert.equal(a.r.model, 'gemini-3-flash-preview'); const b = await kos([yanit(MADDE(), { arama: null }), yanit(MADDE(), { arama: null })]); assert.equal(b.r.aramasiz, true);
  assert.equal((await kos([yanit(`${MADDE()}\n###\nBAŞLIK: Yarım\nÖZET: ke`, { bitis: 'MAX_TOKENS' })])).r.maddeler.length, 1); assert.deepEqual(a.r.kaynaklar.map((x) => [x.ad, x.resmi]), [['gib.gov.tr', true], ['haber.example', false]]);
});

test('Yeni duyuru: başka sözcüklerle yazılan aynı duyuru, eski tarihli ve bağlantısız olan yeniden bildirilmez', () => {
  const [m] = M.coz(MADDE(), AN); assert.equal(M.yeniler([m], [], AN).length, 1); assert.equal(M.yeniler([{ ...m, baslik: 'Bambaşka anlatım' }], [m], AN).length, 0, 'aynı belge'); assert.equal(M.yeniler([{ ...m, link: 'https://www.gib.gov.tr/baska', baslik: 'KDV beyanname süresi uzatıldı (VUK Sirküleri 190)' }], [m], AN).length, 0, 'benzer başlık');
  assert.equal(M.yeniler([{ ...m, yayim: '01.12.2026' }, { ...m, link: '' }, { ...m, yayim: '' }], [], AN).length, 0);
});

test('Zamanlama: kritik 4 saatte bir; kaçan Pazartesi özeti haftanın sonraki açılışında; hatadan sonra 1 saat beklenir', () => {
  const SAAT = 3600000; assert.equal(M.trGun(M.haftaBasi(AN)), '28.12.2026'); assert.equal(M.trGun(M.haftaBasi(AN + 6 * 86400000)), '28.12.2026'); assert.equal(M.sira({}, AN), 'kritik');
  const d = { kritik: { an: AN - SAAT }, haftalik: { an: AN - 7 * 86400000 } }; assert.equal(M.sira(d, AN), 'haftalik'); assert.equal(M.sira(d, AN + 2 * 86400000), 'kritik'); assert.equal(M.sira({ kritik: { an: AN }, haftalik: { an: AN } }, AN + SAAT), '');
  assert.equal(M.sira({ ...d, deneme: { haftalik: { an: AN - 1000 } } }, AN), ''); assert.equal(M.sira({ ...d, deneme: { haftalik: { an: AN - SAAT } } }, AN), 'haftalik');
});

/* ================= Arayüz ================= */
const sse = (y) => y.parcalar.map((p) => `data: ${JSON.stringify(p)}\r\n\r\n`).join('');
function ac(o = {}) {
  const h = sayfaAc({ seed: { gmKey: 'anahtar-1234' }, ...o }); h.istek = []; h.ctx.__ag = async (url, x) => { h.istek.push({ url, x }); const y = typeof h.yanit === 'function' ? h.yanit() : h.yanit; return new Response(y.ok ? sse(y) : JSON.stringify({ error: { message: y.hata } }), { status: y.status }); }; h.run('ipcFetch = __ag'); h.yanit = yanit(MADDE({ YAYIM: '27.12.2026', YÜRÜRLÜK: '27.12.2026' })); return h; // sahte saat 27.12.2026
}
const tara = async (h, id = 'mevzuatKritikBtn') => { h.el(id).click(); return h.bitir(h.run(`isSonuclari.get($('${id}'))`)); };

test('Sekme index.html’dedir: Masraf’tan sonra gelir, paneli açar; öbür paneller, Esc ve ana menü kapatır', () => {
  const s = src('index.html'); const bas = s.slice(s.indexOf('class="mod-secici"'), s.indexOf('class="ust-araclar"')); assert.ok(bas.indexOf('id="mevzuatBtn"') > bas.indexOf('id="masrafBtn"')); for (const id of ['mevzuatBtn', 'mevzuatPanel', 'mevzuatKritikBtn', 'mevzuatHaftalikBtn', 'mevzuatBildirimBtn']) assert.equal(s.split(`id="${id}"`).length, 2, id);
  const k = src('renderer/mevzuat.js'); assert.doesNotMatch(k, /innerHTML|insertAdjacentHTML|createElement\('button'\)|document\.write|\beval\(|new Function|localStorage|new Notification|window\.open|\bfetch\(/, 'enjeksiyon ve masaüstünde kapalı API yok');
  const h = ac(); h.el('mevzuatBtn').click(); assert.ok(h.acik('mevzuatPanel')); for (const id of ['masrafBtn', 'beyanBtn', 'studyoBtn', 'provaBtn', 'settingsBtn', 'notesBtn', 'anaMenuBtn']) { if (!h.acik('mevzuatPanel')) h.el('mevzuatBtn').click(); assert.ok(h.acik('mevzuatPanel'), id); h.el(id).click(); assert.equal(h.acik('mevzuatPanel'), false, id); h.run('closePanels()'); }
  const p = JSON.parse(src('package.json')); assert.ok(p.build.files.includes('renderer/**/*.js') && p.build.files.includes('index.html')); assert.match(p.scripts.posttest, /node test\/mevzuat\.test\.js/);
});

test('Kritik tarama: kart, statü, tarih, etki ve resmî bağlantı çizilir; bağlantı PC’de ana süreçten açılır; sonuç kaydedilir', async () => {
  const h = ac({ invoke: { 'baglanti-ac': () => true } }); h.el('mevzuatBtn').click(); assert.equal(await tara(h), true); const t = h.el('mevzuatKritik').textContent; for (const re of [/Yürürlükte/, /Yayım: 27\.12\.2026/, /Son tarih: 31\.12\.2026/, /Muhasebeye etkisi: /, /haber\.example \(resmî değil\)/]) assert.match(t, re); assert.doesNotMatch(t, /gizli düşünce/);
  assert.match(h.istek[0].url, /gemini-helium:streamGenerateContent\?alt=sse$/); assert.equal(h.istek[0].x.headers['x-goog-api-key'], 'anahtar-1234'); const a = h.el('mevzuatKritik').querySelectorAll('a')[0]; assert.equal(a.getAttribute('href'), 'https://www.gib.gov.tr/mevzuat/190'); a.click(); assert.deepEqual(h.cagri.filter((c) => c[0] === 'baglanti-ac'), [['baglanti-ac', 'https://www.gib.gov.tr/mevzuat/190']]);
  assert.equal(h.db.mevzuatTakip.kritik.maddeler.length, 1); assert.equal(h.el('mevzuatKritikBtn').disabled, false); h.yanit = red(500, 'sunucu hatası'); assert.equal(await tara(h, 'mevzuatHaftalikBtn'), false); assert.match(h.el('mevzuatHaftalik').textContent, /Son deneme başarısız[\s\S]*sunucu hatası/);
});

test('Bildirim: kapalı başlar; açılınca yeni duyuru bir kez bildirilir, dinlerken tarama da bildirim de olmaz; tıklama sekmeyi açar', async () => {
  const h = ac({ invoke: { 'bildirim-izin': () => 'granted', 'bildirim-gonder': () => true } }); const say = () => h.cagri.filter((c) => c[0] === 'bildirim-gonder').length; await tara(h); assert.equal(say(), 0); assert.equal(h.el('mevzuatRozet').hidden, false);
  h.el('mevzuatBildirimBtn').click(); await h.bitir(h.run("isSonuclari.get($('mevzuatBildirimBtn'))")); assert.equal(say(), 1, 'deneme bildirimi'); assert.equal(h.el('mevzuatBildirimBtn').textContent, 'Bildirim: Açık'); await tara(h); assert.equal(say(), 1, 'aynı duyuru');
  h.yanit = yanit(MADDE({ BAŞLIK: 'Damga vergisi oranı değişti', KAYNAK: 'https://www.resmigazete.gov.tr/a.htm', YAYIM: '27.12.2026' })); await tara(h); assert.equal(say(), 2); assert.match(h.cagri.at(-1)[1].metin, /Damga vergisi/);
  h.yay('mevzuat-ac'); assert.ok(h.acik('mevzuatPanel')); assert.equal(h.el('mevzuatRozet').hidden, true); const n = h.istek.length; h.run('isListening = true'); await tara(h); assert.equal(h.istek.length, n);
});

test('Ana süreç: bildirim dinlerken çıkmaz, gösterilemezse false döner, tıklama pencereyi açar; yalnız resmî adres tarayıcıya gider', async () => {
  const acilan = []; const olan = []; let olay = 'show'; class Bildirim extends EventEmitter { constructor(o) { super(); this.o = o; olan.push(this); } static isSupported() { return true; } show() { this.emit(olay, {}, 'kapalı'); } }
  const h = main({}, { Notification: Bildirim, shell: { openExternal: async (u) => { acilan.push(u); } } }); const o = { baslik: 'Kritik mevzuat duyurusu', metin: 'x'.repeat(900) }; assert.equal(await h.ipc['bildirim-izin']({}), 'granted'); assert.equal(await h.ipc['bildirim-gonder']({}, o), true); assert.equal(olan[0].o.body.length, 220);
  const giden = []; h.run('win').webContents.send = (...a) => giden.push(a[0]); h.run('win').showInactive = () => {}; olan[0].emit('click'); assert.ok(giden.includes('mevzuat-ac')); olay = 'failed'; assert.equal(await h.ipc['bildirim-gonder']({}, o), false); h.run('listeningActive = true'); assert.equal(await h.ipc['bildirim-gonder']({}, o), false); assert.equal(olan.length, 2);
  await h.ipc['baglanti-ac']({}, 'https://www.gib.gov.tr/a'); for (const u of ['https://example.com/', 'file:///C:/a.exe', 'ms-settings:']) await assert.rejects(async () => h.ipc['baglanti-ac']({}, u), /İzin verilmeyen adres/); assert.deepEqual(acilan, ['https://www.gib.gov.tr/a']);
  const pre = src('preload.js'); for (const k of ['baglanti-ac', 'bildirim-izin', 'bildirim-gonder']) assert.match(pre, new RegExp(`const INVOKE = new Set\\(\\[[^\\]]*'${k}'`)); assert.match(pre, /const RECEIVE = new Set\(\[[^\]]*'mevzuat-ac'/); assert.ok(src('index.js').includes(`setAppUserModelId('${JSON.parse(src('package.json')).build.appId}')`), 'Windows bildirimi kısayolun kimliğini ister');
});

test('Telefon: bildirim service worker’dan gösterilir (Android’de new Notification hata verir); dokununca uygulama öne gelir', async () => {
  const gosterilen = []; const window = { Notification: { permission: 'granted' }, navigator: { serviceWorker: { addEventListener() {}, getRegistration: async () => ({ active: {}, showNotification: async (...a) => { gosterilen.push(a); } }) } }, localStorage: { getItem: () => null } };
  vm.runInNewContext(src('pwa/kopru.js'), { window, document: { documentElement: { classList: { add() {} } }, querySelector: () => null, addEventListener() {} } }); assert.equal(await window.copilot.invoke('bildirim-izin'), 'granted'); assert.equal(await window.copilot.invoke('bildirim-gonder', { baslik: 'B', metin: 'M' }), true); assert.deepEqual([gosterilen[0][0], gosterilen[0][1].body], ['B', 'M']);
  const on = {}; const mesaj = []; const istemci = { url: 'https://a.dev/app/', postMessage: (m) => mesaj.push(m), focus: () => mesaj.push('focus') }; vm.runInNewContext(src('pwa/sw.js'), { URL, Set, self: { registration: { scope: 'https://a.dev/app/' }, location: { origin: 'https://a.dev' }, clients: { matchAll: async () => [istemci] }, addEventListener: (k, f) => { on[k] = f; } } });
  let soz; on.notificationclick({ notification: { close() {} }, waitUntil: (p) => { soz = p; } }); await soz; assert.deepEqual(mesaj, ['mevzuat-ac', 'focus']);
});

test('Sesli komut: telefonda "mevzuat" sekmeyi açar; masaüstünde aç, kritik tara ve haftalık özet kendi işine gider', async () => {
  const h = ac(); delete h.ctx.electronAPI; h.bridge.mobil = true; let dinleyici; h.ctx.SpeechRecognition = class { constructor() { dinleyici = this; } start() {} abort() {} }; h.run(src('pwa/mobil.js'));
  const soyle = async (s) => { h.el('pwaVoiceCmdBtn').click(); const d = dinleyici; await d.onresult({ results: [[{ transcript: s }]] }); d.onend(); h.ilerlet(600); await h.tik(); }; for (const s of ['Mevzuat', 'mevzuatı aç', 'Resmi Gazete']) { h.run('closePanels()'); await soyle(s); assert.ok(h.acik('mevzuatPanel'), s); } assert.equal(h.istek.length, 0, 'yerel komut, modele gitmez');
  const p = ac(); const de = async (s) => { p.yay('sesli-komut', s); for (let t = 0; t < 4000; t += 25) { await p.tik(); p.ilerlet(25); } }; await de('mevzuatı aç'); assert.ok(p.acik('mevzuatPanel')); await de('kritik mevzuatı tara'); assert.ok(p.db.mevzuatTakip.kritik); await de('haftalık mevzuat özetini hazırla'); assert.ok(p.db.mevzuatTakip.haftalik); await de('mevzuatı kapat'); assert.equal(p.acik('mevzuatPanel'), false);
});
