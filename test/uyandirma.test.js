'use strict';
// "Hey Copilot" sesli uyandırma: sahte sherpa-onnx-node, sahte mikrofon ve sahte pencere. Ağ, model ve gerçek ses gerekmez.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { renderer, main } = require('./canli_ortam');
const U = require('../main/uyandirma');
const { motor } = require('../main/uyandirma_surec');
const S = require('../scripts/wake_model_indir');
const R = require('../main/rehber_pencere');
const SOZ = require('../renderer/uyandirma');

const kok = path.join(__dirname, '..');
const src = (f) => fs.readFileSync(path.join(kok, f), 'utf8').replace(/\r\n/g, '\n');
const tick = () => new Promise((r) => setImmediate(r));
const TOKENS = '<blk> 0\n▁HE 49\nY 17\n▁CO 162\nP 26\nIL 90\nO 22\nT 4\n- 113\nLE 45\nPE 158\n▁IS 34\n▁HA 201\nCO 170\nLO 120\n';
const ARSIV = 'QlpoOTFBWSZTWYrZdBUAA6H/rM+QAGJgg//FYAYIIH//39AAwAAQAACByEACE5AlBzTEwAJgAmAAEwABMEUgU0yU9MTTSYh6ZQZpDJoPSPUeoBzTEwAJgAmAAEwABMCpSUaYaamgaaeoAAAGgABp9RP9HjGifg6R6NjRsJCceDvfGgCaPMCg4/THXrnNlRhCWdQ67EtTmWLWKlqiYhekSFCqBn0qJnIsRUnFz1SX0cCMqa6ZU6EZyMichKwyI0k60eqP1m3Zai9pJ0piMncOhCUah5F51ElAonb3sbvY93SgHvBIc7AXqQxqZreCThqOtdk8vY9t60xDVzQMhvWBKSgL4EjmqBhSwkMl2rY0iUMSFKCZRiELkvnUsXV3QuFlxzxVkhgORC6pUrjW63MP929TTK7XvcwlHsgTgJuL/WN5kE2YCaRq8/hwHeJUY1xERhgVGgm9yifgmjdusbAl1gopRT4R1IwIrT6S5MqLyK/cOlFExayPfUnnMafiLl/WWQv3mKwL1eRsEzY7i5myYeIyFmTGiPKOceL0Gg5WA5BYSPtGEipGNGFFkMSKBTZ0EbiPhFxH4jUfVv7SlP6mb+sRaixHyojVTcYU1UbsyOBMyK010XYm02UW2zQoBR/i7kinChIRWy6CoA==';

/* ---------- Sahteler ---------- */
// İlk örneği 1 olan çerçeve "Hey Copilot" sayılır
function sahteSherpa() {
  const iz = { ayar: [], akis: 0, cerceve: 0 };
  class KeywordSpotter {
    constructor(ayar) { iz.ayar.push(ayar); }
    createStream() { iz.akis++; return { kuyruk: [], soz: '', acceptWaveform({ sampleRate, samples }) { assert.equal(sampleRate, 16000); iz.cerceve++; this.kuyruk.push(samples[0] === 1); } }; }
    isReady(a) { return a.kuyruk.length > 0; }
    decode(a) { a.soz = a.kuyruk.shift() ? U.ETIKET : ''; }
    getResult(a) { return { keyword: a.soz }; }
    reset(a) { a.soz = ''; a.kuyruk.length = 0; }
  }
  return { iz, KeywordSpotter };
}
// main/uyandirma.js'in açtığı süreç: gerçek motor() kodu, sahte sherpa ile aynı süreçte çalışır
function sahteFork(sherpa = sahteSherpa(), { acilmaz = false } = {}) {
  const surecler = [];
  const fork = (betik) => {
    assert.match(betik, /uyandirma_surec\.js$/);
    const p = Object.assign(new EventEmitter(), { oldu: false, postMessage(m) { if (this.oldu) throw new Error('ölü süreç'); setImmediate(() => { if (!this.oldu) isle(m); }); }, kill() { if (!this.oldu) { this.oldu = true; setImmediate(() => this.emit('exit', 0)); } }, cok() { this.oldu = true; this.emit('exit', 139); } });
    const isle = acilmaz ? () => p.cok() : motor(sherpa, (m) => p.emit('message', m));
    surecler.push(p);
    return p;
  };
  return { fork, surecler, sherpa };
}
function modelKlasoru({ eksik = '', tokens = TOKENS, keywords } = {}) {
  const k = fs.mkdtempSync(path.join(os.tmpdir(), 'uyan-'));
  const m = path.join(k, U.KLASOR);
  fs.mkdirSync(m, { recursive: true });
  for (const [ad, dosya] of Object.entries(U.DOSYA)) if (ad !== eksik) fs.writeFileSync(path.join(m, dosya), ad === 'tokens' ? tokens : ad === 'keywords' ? keywords ?? U.sozMetni(TOKENS) : 'x');
  return k;
}
function nobetci(ek = {}) {
  const f = sahteFork(ek.sherpa, ek);
  const olay = []; let uyanma = 0;
  const n = U.olustur({ fork: f.fork, kok: modelKlasoru(ek), bul: () => 'var', uyandi: () => { uyanma++; return true; }, bildir: (o) => olay.push(o), ...ek.d });
  return { n, ...f, olay, uyanma: () => uyanma };
}
const kare = (soz = false) => { const k = new Float32Array(1600); if (soz) k[0] = 1; return k; };

/* ================= 1) Model, paket ve kurulum ================= */
test('Paket ya da model eksik, bozuk ya da uyumsuzsa süreç açılmaz; Ayarlar tek satır neden ve çözüm gösterir', async () => {
  const bak = async (ek) => {
    const { n, surecler } = nobetci(ek);
    const r = await n.basla('orta');
    n.ses(kare(true)); n.dur();
    assert.deepEqual([r.durum, surecler.length], ['eksik', 0]);
    assert.ok(!/\n/.test(r.mesaj) && r.mesaj.length < 130, r.mesaj);
    return r.mesaj;
  };
  const yok = () => { throw new Error('Cannot find module'); };
  assert.match(await bak({ d: { bul: yok } }), /npm install/);
  for (const eksik of ['encoder', 'decoder', 'joiner', 'tokens', 'keywords']) assert.match(await bak({ eksik }), /npm run wake:indir/, eksik);
  assert.match(await bak({ keywords: '▁HE Y ▁KOPILOT @HEY_COPILOT\n' }), /bozuk.*npm run wake:indir/); // motor bu dosyayla süreci kapatır
  assert.match(await bak({ eksik: 'encoder', d: { paketli: true } }), /npm run wake:indir ve npm run dist/);
  assert.equal(U.modelKlasoru(path.join('C:', 'x', 'resources', 'app.asar')).includes(path.join('app.asar.unpacked', 'assets', 'wake', 'sherpa-kws')), true);
});

test('keywords.txt tokens.txt ile uyumlu üretilir; uyumsuz parça, yanlış etiket ve başka söz reddedilir', () => {
  const metin = U.sozMetni(TOKENS);
  assert.equal(metin.split('\n')[0], '▁HE Y ▁CO P IL O T @HEY_COPILOT');
  assert.ok(metin.trim().split('\n').every((s) => s.endsWith(' @HEY_COPILOT')));
  assert.equal(U.sozHatasi(metin.replace(/\n/g, '\r\n'), TOKENS.replace(/\n/g, '\r\n')), '');
  assert.throws(() => U.sozMetni(TOKENS.replace('IL 90\n', '')), /"IL" tokens\.txt içinde yok/);
  assert.match(U.sozHatasi('', TOKENS), /boş/);
  assert.match(U.sozHatasi('▁HE Y ▁CO P IL O T\n', TOKENS), /geçersiz/);
  assert.match(U.sozHatasi('▁HE Y @HEY_COPILOT\n', TOKENS), /HEY COPILOT/);
});

test('Kurulum betiği arşivi harici araçsız açar; özeti tutmayan ya da yarım inen dosyayı yazmaz', () => {
  const arsiv = Buffer.from(ARSIV, 'base64');
  const cikan = S.tarAl(S.bz2Ac(arsiv), [U.DOSYA.encoder, 'tokens.txt', 'tekrar.bin']); // ilkinin yolu 100 karakteri aşar
  assert.ok(['encoder', 'decoder', 'joiner', 'tokens'].every((x) => S.tarAl(S.bz2Ac(arsiv), [U.DOSYA[x]]).size === 1)); // adlar tam, içerik sahte
  assert.deepEqual([...cikan].map(([ad, b]) => [ad, b.length > 100 ? b.equals(Buffer.alloc(700, 'a')) : b.toString()]), [[U.DOSYA.encoder, 'encoder'], ['tekrar.bin', true], ['tokens.txt', '<blk> 0\nY 17\n']]);
  const hedef = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'kur-')), 'm');
  assert.throws(() => S.kur(hedef, arsiv), /beklenen dosya değil/);
  assert.throws(() => S.kur(hedef, arsiv.subarray(0, 200)), /eksik|bozuk/);
  assert.throws(() => S.kur(hedef, Buffer.from('<html>')), /tar\.bz2 değil/);
  assert.ok(!fs.existsSync(hedef) && !S.kurulu(hedef));
  assert.deepEqual(Object.keys(S.OZET).sort(), ['encoder', 'decoder', 'joiner', 'tokens'].map((x) => U.DOSYA[x]).sort());
});

/* ================= 2) Motor ve ana süreç ================= */
test('Motor sözü bir kez bildirir, yeni nöbette eski sesi saymaz; saatlerce dinlerken yeni akış açmaz', () => {
  const sherpa = sahteSherpa(); const cikti = [];
  const isle = motor(sherpa, (m) => cikti.push(m.t));
  isle({ t: 'kur', ayar: {} });
  for (let i = 0; i < 36000; i++) isle({ t: 'ses', kare: kare() }); // 1 saat
  assert.deepEqual([cikti, sherpa.iz.akis], [['hazir'], 1]);
  isle({ t: 'ses', kare: kare(true) });
  for (let i = 0; i < 40; i++) isle({ t: 'ses', kare: kare() });
  assert.deepEqual(cikti, ['hazir', 'uyandi']);
  isle({ t: 'yeni' });
  for (let i = 0; i < 40; i++) isle({ t: 'ses', kare: kare() });
  assert.equal(cikti.length, 2);
});

test('Motor: söz, akış kendiliğinden sıfırlanırken gelse de sonraki pencerede bir kez duyulur', () => {
  // sherpa-onnx gibi: akış yalnız kesintisiz 10 çerçevelik (1 sn) sözü tanır (1..10); 16 sessiz çerçeveden sonra sıfırlanır ve o an gelen çerçeveyi kaçırır
  const gorulen = [];
  const akis = () => ({ son: 0, sus: 0, soz: '', acceptWaveform({ samples }) {
    const v = this.sus >= 16 ? 0 : samples[0];
    this.sus = this.sus >= 16 || v ? 0 : this.sus + 1;
    this.son = v && v === this.son + 1 ? v : 0;
    if (this.son === 10) this.soz = 'x';
    this.yeni = true;
  } });
  class KeywordSpotter { createStream() { return akis(); } isReady(a) { return a.yeni; } decode(a) { a.yeni = false; } getResult(a) { return { keyword: a.soz }; } reset(a) { a.son = a.sus = 0; a.soz = ''; } }
  for (let once = 0; once < 60; once++) {
    let n = 0; const isle = motor({ KeywordSpotter }, (m) => { if (m.t === 'uyandi') n++; });
    isle({ t: 'kur', ayar: {} });
    const ver = (v) => { const k = new Float32Array(1600); k[0] = v; isle({ t: 'ses', kare: k }); };
    for (let i = 0; i < once; i++) ver(0);
    for (let v = 1; v <= 10; v++) ver(v);
    for (let i = 0; i < 15; i++) ver(0);
    gorulen.push(n);
  }
  assert.ok(gorulen.every((n) => n === 1), gorulen.join(''));
});

test('Nöbet: yalnız geçerli 16 kHz çerçeve motora gider; söz gelince motor ses almaz, yeniden başlatılınca aynı süreç sürer', async () => {
  const { n, surecler, sherpa, uyanma } = nobetci();
  n.ses(kare(true)); // nöbet başlamadan gelen ses
  assert.deepEqual(await n.basla('orta'), { durum: 'nobet', mesaj: '' });
  for (const k of [null, 'x', [1], new Uint8Array(1600), new Float32Array(0), new Float32Array(20000)]) n.ses(k);
  await tick();
  assert.equal(sherpa.iz.cerceve, 0);
  n.ses(kare(true)); await tick(); await tick();
  assert.deepEqual([uyanma(), n.nobette()], [1, false]);
  const once = sherpa.iz.cerceve; n.ses(kare(true)); await tick();
  assert.equal(sherpa.iz.cerceve, once);
  await n.basla('orta');
  assert.deepEqual([surecler.length, n.nobette()], [1, true]);
  n.dur();
  assert.deepEqual([surecler[0].oldu, n.calisiyor()], [true, false]);
});

test('Tekrar engeli 2,5 sn; rehber iş üstündeyse tetikleme sayılmaz ve nöbet sürer', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1e12 });
  let acilir = true; let cagri = 0;
  const { n } = nobetci({ d: { uyandi: () => { cagri++; return acilir; } } });
  assert.deepEqual([n.tetikle(), n.tetikle()], [true, false]);
  t.mock.timers.tick(2400); assert.equal(n.tetikle(), false);
  t.mock.timers.tick(200); assert.equal(n.tetikle(), true);
  assert.equal(cagri, 2);
  t.mock.timers.tick(5000); acilir = false;
  await n.basla('orta');
  n.ses(kare(true)); await tick(); await tick();
  assert.deepEqual([cagri, n.nobette()], [3, true]);
  n.dur();
});

test('Hassasiyet üç kademedir: skor ve eşiğe çevrilir, değişince motor yeniden kurulur, bilinmeyen değer Orta sayılır', async () => {
  const { n, surecler, sherpa } = nobetci();
  for (const h of ['dusuk', 'orta', 'yuksek', 'uydurma', '__proto__']) assert.equal((await n.basla(h)).durum, 'nobet');
  const a = sherpa.iz.ayar.map((x) => [x.keywordsScore, x.keywordsThreshold]);
  assert.deepEqual(a, ['dusuk', 'orta', 'yuksek', 'orta'].map((h) => Object.values(U.HASSASIYET[h])));
  assert.ok(a[0][0] < a[1][0] && a[1][0] < a[2][0] && a[0][1] > a[1][1] && a[1][1] > a[2][1]);
  assert.deepEqual(surecler.map((p) => p.oldu), [true, true, true, false]);
  assert.match(sherpa.iz.ayar[0].modelConfig.transducer.encoder, /assets.wake.sherpa-kws/);
  n.dur();
});

test('Motor süreci kapanırsa uygulama ayakta kalır: neden yazılır, üst üste kapanınca denemeyi bırakır', async () => {
  const kotu = nobetci({ acilmaz: true });
  const r = await kotu.n.basla('orta');
  assert.deepEqual([r.durum, kotu.n.calisiyor(), kotu.olay], ['hata', false, []]);
  assert.match(r.mesaj, /motoru açılamadı/);
  const { n, surecler, olay } = nobetci();
  for (let i = 0; i < 3; i++) { await n.basla('orta'); surecler.at(-1).cok(); }
  assert.deepEqual(olay.map((o) => o.yeniden), [true, true, false]);
  assert.equal(n.nobette(), false);
  const y = nobetci({ d: { fork: () => { throw new Error('açılamadı'); } } });
  assert.equal((await y.n.basla('orta')).durum, 'hata');
});

test('Ana süreç: kanallar yalnız ana pencereden kabul edilir; Dinle, yenileme, çökme ve çıkış motor sürecini kapatır', async () => {
  const h = main(); const giden = [];
  const wc = { isDestroyed: () => false, send: (...a) => giden.push(a) };
  h.run('(w) => { win = w; }')({ webContents: wc, isDestroyed: () => false, isVisible: () => true });
  const ben = { sender: wc };
  assert.match((await h.ipc['uyandirma-durum'](ben)).mesaj, /npm (?:install|run wake:indir)|^$/);
  let acildi = 0; h.run('(r) => { rehber = r; }')({ uyan: () => { acildi++; return true; }, kapat() {} });
  const { fork, surecler } = sahteFork();
  h.run('(u) => { uyandirma = u; }')(U.olustur({ fork, kok: modelKlasoru(), bul: () => 'var', uyandi: h.run('() => rehberKur().uyan()'), bildir() {} }));
  for (const k of ['uyandirma-durum', 'uyandirma-basla']) await assert.rejects(() => h.ipc[k]({ sender: {} }), /İzin verilmeyen pencere/, k);
  assert.equal((await h.ipc['uyandirma-basla'](ben, 'orta')).durum, 'nobet');
  h.ipc['uyandirma-ses']({ sender: {} }, kare(true)); h.ipc['uyandirma-tetik']({ sender: {} }); h.ipc['uyandirma-dur']({ sender: {} }); await tick(); await tick();
  assert.deepEqual([acildi, surecler[0].oldu], [0, false]);
  h.ipc['uyandirma-ses'](ben, kare(true)); await tick(); await tick();
  assert.equal(acildi, 1);
  h.ipc['uyandirma-tetik'](ben); assert.equal(acildi, 1, 'tekrar engeli ortaktır');
  h.electron.powerSaveBlocker = Object.assign(h.electron.powerSaveBlocker, { start: () => 1, isStarted: () => true, stop() {} });
  const yeniden = async () => { assert.equal((await h.ipc['uyandirma-basla'](ben, 'orta')).durum, 'nobet'); return surecler.at(-1); };
  let p = await yeniden(); h.ipc['listening-state'](ben, true); assert.ok(p.oldu, 'Dinle');
  assert.equal((await h.ipc['uyandirma-basla'](ben, 'orta')).durum, 'kapali', 'Dinle açıkken başlamaz');
  h.ipc['listening-state'](ben, false);
  p = await yeniden(); h.run('releaseRenderer()'); assert.ok(p.oldu, 'yenileme, kapanma, çökme');
  p = await yeniden(); h.ipc['uyandirma-dur'](ben); assert.ok(p.oldu, 'ayar kapatıldı');
  h.electron.globalShortcut = Object.assign(h.electron.globalShortcut || {}, { unregisterAll() {} });
  p = await yeniden(); try { h.olay['will-quit'](); } catch { /* sahte globalShortcut */ } assert.ok(p.oldu, 'çıkış');
  for (const w of ['win = null', '(() => { const w = win; win = { isDestroyed: () => true, webContents: w && w.webContents }; })()']) { h.run(w); await assert.rejects(() => h.ipc['uyandirma-basla'](ben, 'orta'), /İzin verilmeyen pencere/, 'ana pencere yokken'); }
  h.run('(w) => { win = w; }')({ webContents: wc, isDestroyed: () => false, isVisible: () => true });
  // Rehberin durumu arayüze yalnız değişince bildirilir
  giden.length = 0; h.run("['dinliyor','dusunuyor','bitti','dinliyor','kapali','kapali'].forEach(rehberMesgulYaz)");
  assert.deepEqual(giden.map(([k, o]) => [k, o.mesgul]), [['uyandirma-olay', true], ['uyandirma-olay', false], ['uyandirma-olay', true], ['uyandirma-olay', false]]);
});

/* ================= 3) Arayüz: mikrofon, Dinle ve aday kanalı ================= */
function arayuz(seed = {}, { izin } = {}) {
  const h = renderer({ dgKey: 'demo', uyandirma: true, ...seed });
  const iz = { mikrofon: [], dugum: [], basla: [] };
  const dinleyen = {};
  for (const id of ['uyandirmaChk', 'uyandirmaHas']) h.element(id).addEventListener = (k, f) => { dinleyen[id] = f; };
  const akis = () => { const t = { readyState: 'live', stop() { this.readyState = 'ended'; } }; const s = { active: true, getTracks: () => [t], getAudioTracks: () => [t] }; iz.mikrofon.push(t); return s; };
  h.context.navigator.mediaDevices = { getUserMedia: async () => { if (izin) await izin(); return akis(); }, addEventListener() {} };
  Object.assign(h.context, {
    Blob, AudioContext: class { constructor() { this.state = 'running'; this.audioWorklet = { addModule: async () => {} }; this.destination = {}; } createMediaStreamSource() { return { connect() {}, disconnect() {} }; } createGain() { return { gain: {}, connect() {}, disconnect() {} }; } async resume() {} async close() { this.state = 'closed'; } },
    AudioWorkletNode: class { constructor(ctx, ad, o) { this.o = o.processorOptions; this.port = { close() {} }; iz.dugum.push(this); } connect() {} disconnect() {} }
  });
  h.context.URL = Object.assign(class extends URL {}, { createObjectURL: () => 'blob:x' });
  h.bridge.invoke = async (k, v) => { if (k === 'uyandirma-basla') { iz.basla.push(v); return { durum: 'nobet', mesaj: '' }; } return k === 'uyandirma-durum' ? { mesaj: '', mesgul: false } : {}; };
  h.run('window.electronAPI = { pencere: true }');
  new vm.Script(src('renderer/uyandirma.js')).runInContext(h.context);
  const bekle = async (ms) => { h.advance(ms); for (let i = 0; i < 12; i++) await tick(); };
  const gonderilen = (k) => h.events.filter((e) => e[0] === k);
  return { h, iz, dinleyen, bekle, gonderilen, etiket: () => h.element('uyandirmaDurum').textContent };
}

test('Dinle kapalıyken mikrofon yalnız ana sürece 16 kHz mono Float32 çerçeve verir; Deepgram soketi hiç açılmaz', async () => {
  const { h, iz, bekle, gonderilen, etiket } = arayuz({ uyandirmaHassasiyet: 'yuksek' });
  assert.equal(iz.mikrofon.length, 0, 'açılış beklemez');
  await bekle(1600);
  assert.deepEqual([iz.basla, iz.mikrofon.map((t) => t.readyState)], [['yuksek'], ['live']]);
  assert.match(etiket(), /^Nöbette/);
  assert.deepEqual({ ...iz.dugum[0].o }, { inputs: 1, frame: 1600, outRate: 16000 });
  for (let i = 0; i < 600; i++) iz.dugum[0].port.onmessage({ data: { i: 0, buf: new Int16Array(1600).fill(16384).buffer } });
  iz.dugum[0].port.onmessage({ data: { type: 'level', rms: [0] } });
  await bekle(60000);
  const g = gonderilen('uyandirma-ses');
  assert.equal(g.length, 600);
  assert.deepEqual([Object.prototype.toString.call(g[0][1]), g[0][1].length, g[0][1][7]], ['[object Float32Array]', 1600, 0.5]);
  assert.deepEqual([h.sockets.length, gonderilen('listening-state').length], [0, 0]);
});

test('Dinle başlarken mikrofon aynı anda bırakılır, durunca nöbet döner; geç gelen mikrofon izni hiçbir şeyi açmaz', async () => {
  const { h, iz, bekle, gonderilen, etiket } = arayuz();
  await bekle(1600);
  const dugum = iz.dugum[0];
  h.run("audioSourceSelect.value='mic';listenBtn.onclick({detail:1})");
  assert.equal(iz.mikrofon[0].readyState, 'ended', 'beklemeden');
  assert.equal(gonderilen('uyandirma-dur').length, 1);
  assert.equal(dugum.port.onmessage, null);
  assert.match(etiket(), /^Dinle açık/);
  await bekle(5000);
  assert.deepEqual([iz.basla.length, h.sockets.length, iz.mikrofon.map((t) => t.readyState)], [1, 1, ['ended', 'live']]);
  h.run('listenBtn.onclick({detail:1})');
  await bekle(1100); assert.equal(iz.basla.length, 1);
  await bekle(200);
  assert.deepEqual([iz.basla.length, iz.mikrofon.map((t) => t.readyState)], [2, ['ended', 'ended', 'live']]);
  assert.match(etiket(), /^Nöbette/);

  let ver; const gec = arayuz({}, { izin: () => new Promise((r) => { ver ||= r; if (ver !== r) r(); }) });
  await gec.bekle(1600);
  gec.h.run("audioSourceSelect.value='mic';startListening()"); // nöbetin izni hâlâ bekliyor
  await gec.bekle(10); ver(); await gec.bekle(10);
  assert.equal(gec.iz.mikrofon.filter((t) => t.readyState === 'live').length, 1, 'yalnız Dinle');
  assert.equal(gec.iz.dugum.length, 1);
});

test('Ekran Rehberi çalışırken nöbet susar, bitince döner; ayar kapanınca her şey bırakılır; motor hatası bir kez yeniden denenir', async () => {
  const { h, iz, dinleyen, bekle, gonderilen, etiket } = arayuz();
  await bekle(1600);
  h.handlers['uyandirma-olay']({ mesgul: true });
  assert.equal(iz.mikrofon[0].readyState, 'ended');
  await bekle(20000); assert.equal(iz.basla.length, 1);
  h.handlers['uyandirma-olay']({ mesgul: false }); await bekle(500);
  assert.deepEqual([iz.basla.length, iz.mikrofon.at(-1).readyState], [2, 'live']);
  h.handlers['uyandirma-olay']({ hata: 'Uyandırma motoru kapandı.', yeniden: true });
  assert.deepEqual([iz.mikrofon.at(-1).readyState, etiket()], ['ended', 'Uyandırma motoru kapandı.']);
  await bekle(5100); assert.equal(iz.basla.length, 3);
  h.handlers['uyandirma-olay']({ hata: 'Uyandırma motoru kapandı.', yeniden: false });
  await bekle(60000); assert.equal(iz.basla.length, 3);
  h.element('uyandirmaChk').checked = false; dinleyen.uyandirmaChk();
  assert.deepEqual([h.db.uyandirma, etiket(), gonderilen('uyandirma-dur').length], [false, 'Kapalı.', 1]);
  h.element('uyandirmaChk').checked = true; dinleyen.uyandirmaChk(); await bekle(10);
  assert.equal(iz.mikrofon.at(-1).readyState, 'live');
  h.element('uyandirmaHas').value = 'dusuk'; dinleyen.uyandirmaHas(); await bekle(10);
  assert.deepEqual([h.db.uyandirmaHassasiyet, iz.basla.at(-1), iz.mikrofon.filter((t) => t.readyState === 'live').length], ['dusuk', 'dusuk', 1]);
});

test('Varsayılan kapalıdır: mikrofon istenmez, motor başlamaz; Dinle akışına hiçbir şey eklenmez', async () => {
  const { h, iz, bekle, gonderilen, etiket } = arayuz({ uyandirma: undefined });
  await bekle(5000);
  assert.deepEqual([iz.mikrofon.length, iz.basla.length, h.element('uyandirmaChk').checked, h.element('uyandirmaHas').value], [0, 0, false, 'orta']);
  assert.match(etiket(), /^Kapalı/);
  h.run("audioSourceSelect.value='mic';listenBtn.onclick({detail:1})"); await bekle(100);
  h.run('listenBtn.onclick({detail:1})'); await bekle(5000);
  assert.deepEqual([iz.basla.length, gonderilen('uyandirma-dur').length, gonderilen('uyandirma-tetik').length], [0, 0, 0]);
});

function cift(seed) {
  const a = arayuz(seed);
  a.h.run("isListening=true;for (const role of ['interviewer','candidate']) { pipelines[role]={role,closed:false,kind:'pcm',stream:{active:true},ring:[],ringBytes:0}; connectChannel(role,'demo'); }");
  a.h.sockets.forEach((s) => s.open());
  const [gorusmeci, aday] = a.h.sockets;
  return { ...a, gorusmeci, aday, tetik: () => a.gonderilen('uyandirma-tetik').length };
}

test('Dinle açıkken yalnız aday kanalı tetikler: görüşmeci ve hoparlörden sızan söz tetiklemez, ara metinler bir kez sayılır', async () => {
  const { h, gorusmeci, aday, tetik } = cift();
  for (const m of ['Hey Copilot', 'hey kopaylıt YouTube aç']) { gorusmeci.result(m, { is_final: false }); gorusmeci.result(m, { is_final: true, speech_final: true }); }
  assert.equal(tetik(), 0);
  h.advance(20000);
  for (const m of ['hey', 'hey kopaylıt', 'hey kopaylıt ekranı', 'hey kopaylıt ekranı göster']) aday.result(m, { is_final: false });
  aday.result('Hey Copilot, ekranı göster', { is_final: true });
  assert.equal(tetik(), 1);
  aday.result('Hey Copilot', { is_final: true });
  assert.equal(tetik(), 2);
  h.advance(20000);
  gorusmeci.result('Did you say hey Copilot just now', { is_final: true }); aday.result('hey copilot', { is_final: true });
  assert.equal(tetik(), 2, 'görüşmecinin sözü mikrofona sızmış olabilir');
  h.advance(20000);
  gorusmeci.result('We use Copilot in our team', { is_final: true }); aday.result('hey copilot', { is_final: true });
  assert.equal(tetik(), 3, 'görüşmecinin yalnız "Copilot" demesi kullanıcının sözünü kilitlemez');
  for (const ek of [{ is_final: false }, { is_final: true, speech_final: false }]) { h.advance(20000); gorusmeci.result('so you say hey Copilot', ek); aday.result('hey copilot', { is_final: true }); assert.equal(tetik(), 3, `görüşmecinin henüz bitmemiş cümlesi de sayılır: ${JSON.stringify(ek)}`); }
  assert.equal(h.sockets.length, 2, 'ana pencerede yeni soket yok');
  const kapali = cift({ uyandirma: false }); kapali.aday.result('Hey Copilot', { is_final: true });
  assert.equal(kapali.tetik(), 0);
});

test('Söz kalıbı: Türkçe ve İngilizce yazımları tanır, benzer sözlere kanmaz; komutun başından söz atılır', () => {
  for (const s of ['Hey Copilot', 'hey copilot', 'HEY COPİLOT', 'Hey, Copilot!', 'hey co-pilot', 'hey kopaylıt', 'Hey Kopaylıt.', 'hey kopaylot', 'hey kopilot', 'ey kopaylıt', 'tamam hey copilot excel aç']) assert.ok(SOZ.soylendi(s), s);
  for (const s of ['copilot kullanıyorum', 'hey kopyala', 'hey kapıyı kilitle', 'hey pilot', 'they copilot', 'hey copy a lot', 'heyecanlı copilot', 'merhaba', '', null]) assert.ok(!SOZ.soylendi(s), String(s));
  assert.deepEqual(["Hey Copilot, Excel'i aç", 'hey kopaylıt YouTube aç', 'Hey Copilot', "Excel'i aç"].map(SOZ.at), ["Excel'i aç", 'YouTube aç', '', "Excel'i aç"]);
});

test('Telefon (PWA): window.electronAPI yokken kanca kurulmaz, kanal kullanılmaz; ayar masaüstü bölümündedir', async () => {
  const h = renderer({ dgKey: 'demo', uyandirma: true });
  let cagri = 0; h.bridge.invoke = async () => { cagri++; return {}; };
  new vm.Script(src('renderer/uyandirma.js')).runInContext(h.context);
  h.advance(10000); await tick();
  assert.deepEqual([h.run('[typeof uyandirmaSus, typeof uyandirmaDon, typeof uyandirmaAday].join()'), cagri], ['undefined,undefined,undefined', 0]);
  assert.ok(!h.events.some((e) => /^uyandirma/.test(e[0])));
  const s = src('index.html'); const bas = s.indexOf('id="rehberAyar"');
  for (const id of ['uyandirmaChk', 'uyandirmaHas', 'uyandirmaDurum']) assert.ok(s.indexOf('id="' + id + '"') > bas && s.indexOf('id="' + id + '"') < s.indexOf('id="yedekExportBtn"'), id);
  assert.match(src('pwa/mobil.js'), /'rehberAyar'/);
});

/* ================= 4) Ekran Rehberi: açılış ve Türkçe komut kilidi ================= */
function rehberOturumu(ek = {}) {
  const ipc = new EventEmitter(); const pencereler = []; const durumlar = []; const acilan = [];
  class BrowserWindow extends EventEmitter {
    constructor() { super(); this.log = []; this.webContents = Object.assign(new EventEmitter(), { send: (k, v) => this.log.push(v), setWindowOpenHandler() {} }); pencereler.push(this); }
    isDestroyed() { return !!this.oldu; } destroy() { this.oldu = true; this.emit('closed'); } loadFile() { return Promise.resolve(); }
  }
  for (const f of ['setContentProtection', 'setIgnoreMouseEvents', 'setAlwaysOnTop', 'setBounds', 'showInactive', 'focus', 'setFocusable', 'setOpacity']) BrowserWindow.prototype[f] = () => {};
  const r = R.olustur({ win32: false, kok: '/x', korumali: () => true, ayar: () => ({ dgKey: 'd' }), istek: async () => { throw new Error('ağ yok'); }, degisti: (d) => durumlar.push(d), ...ek,
    electron: { BrowserWindow, ipcMain: ipc, clipboard: {}, app: { getPath: () => '/x' }, shell: { openExternal: async (u) => { acilan.push(u); } }, globalShortcut: { register() {}, unregister() {} }, desktopCapturer: {}, screen: { getCursorScreenPoint: () => ({ x: 0, y: 0 }), getDisplayNearestPoint: () => ({ id: 1, bounds: { x: 0, y: 0, width: 1000, height: 600 } }) } } });
  const son = () => pencereler.at(-1);
  return { r, pencereler, durumlar, acilan, son, tik: (k, ...a) => ipc.emit(k, { sender: son().webContents }, ...a) };
}

test('Uyanınca rehber açılıp dinler; iş üstündeyken dokunulmaz, sonuç ekranındayken aynı pencerede yeni komut dinler', async () => {
  const o = rehberOturumu();
  assert.equal(o.r.uyan(), true);
  o.tik('rehber-hazir');
  const ilk = o.son().log.find((x) => x.basla);
  assert.deepEqual([ilk.durum, ilk.uyandirma, o.durumlar], ['dinliyor', true, ['dinliyor']]);
  assert.equal(o.r.uyan(), false, 'zaten dinliyor');
  await o.r.komut('Hey Copilot'); assert.equal(o.r.durum(), 'dinliyor', 'yalnız söz: komut beklenir');
  await o.r.komut('dosyayı sil'); assert.deepEqual([o.r.durum(), o.durumlar.at(-1)], ['bitti', 'bitti']);
  assert.equal(o.r.uyan(), true);
  assert.deepEqual([o.pencereler.length, o.son().log.at(-1).durum, o.son().log.at(-1).uyandirma], [1, 'dinliyor', true]);
  o.r.komut("Hey Copilot, Windows, YouTube'da KDV ara"); await tick(); await tick();
  assert.deepEqual(o.acilan, ['https://www.youtube.com/results?search_query=KDV']);
  o.r.kapat(); assert.equal(o.durumlar.at(-1), 'kapali');
  o.r.ac(); o.tik('rehber-hazir'); assert.equal(o.son().log.find((x) => x.basla).uyandirma, undefined, 'kısayolla açılınca süre sınırı yok'); o.r.kapat();
});

// renderer/rehber.js gerçek kodu, sahte sayfa ve sahte Deepgram ile
function rehberSayfasi() {
  const el = {}; const soket = []; const zaman = new Map(); let id = 0; let durum; const giden = []; const nedenler = [];
  const eleman = (k) => (el[k] ||= { id: k, value: '', textContent: '', hidden: false, firstChild: null, classList: { add() {}, remove() {}, toggle() {} }, addEventListener(o, f) { this['on_' + o] = f; }, focus() {}, setAttribute() {}, appendChild() {} });
  class WS { constructor(u) { this.url = new URL(u); this.readyState = 0; soket.push(this); } send() {} close() { this.readyState = 3; } yazi(t, x = {}) { this.onmessage({ data: JSON.stringify({ type: 'Results', channel: { alternatives: [{ transcript: t }] }, ...x }) }); } }
  const ctx = vm.createContext({ console, URL, URLSearchParams, WebSocket: WS, innerWidth: 1000, innerHeight: 600, MediaRecorder: Object.assign(class { start() {} stop() {} }, { isTypeSupported: () => true }),
    navigator: { language: 'en-US', mediaDevices: { getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }) } },
    document: { getElementById: eleman, addEventListener() {}, createElementNS: () => ({ setAttribute() {} }), createElement: () => ({}) }, addEventListener() {},
    setTimeout: (f, ms) => { zaman.set(++id, { f, ms }); return id; }, clearTimeout: (k) => zaman.delete(k) });
  ctx.window = ctx;
  ctx.rehber = { durum: (f) => { durum = f; return () => {}; }, komut: (s) => giden.push(['komut', s]), iptal: (neden) => { giden.push(['iptal']); nedenler.push(neden || ''); }, onay() {}, dinle() {}, fare() {} };
  new vm.Script(src('renderer/rehber.js')).runInContext(ctx);
  // 8 sn'lik sessizlik sınırı; aynı süredeki "bağlantı kurulamadı" sayacı soket açılınca etkisizdir
  const sekizSn = () => { for (const [k, z] of [...zaman]) if (z.ms === 8000) { zaman.delete(k); z.f(); } };
  // Sayfadaki ms süreli zamanlayıcıları elle çalıştırır; kaç tane çalıştığını döndürür
  const calis = (ms) => { let n = 0; for (const [k, z] of [...zaman]) if (z.ms === ms) { zaman.delete(k); z.f(); n++; } return n; };
  return { soket, giden, nedenler, el, sekizSn, calis, durum: (o) => durum(o) };
}

test('Komut dinlemesi mülakat dilinden bağımsız Türkçedir (language=tr); uyanınca 8 sn söz gelmezse kapanır, söz gelirse beklenir', async () => {
  const s = rehberSayfasi();
  s.durum({ durum: 'dinliyor', basla: true, uyandirma: true, dgKey: 'd', dil: 'en' }); await tick();
  assert.deepEqual([s.soket.length, s.soket[0].url.searchParams.get('language'), s.soket[0].url.searchParams.get('model')], [1, 'tr', 'nova-3']);
  s.soket[0].readyState = 1; s.soket[0].onopen();
  s.sekizSn();
  assert.deepEqual(s.giden, [['iptal']]);

  const k = rehberSayfasi();
  k.durum({ durum: 'dinliyor', basla: true, uyandirma: true, dgKey: 'd' }); await tick(); k.soket[0].readyState = 1; k.soket[0].onopen();
  k.soket[0].yazi('YouTube aç', { is_final: true, speech_final: true });
  k.durum({ durum: 'dusunuyor' }); k.durum({ durum: 'bitti' }); k.durum({ durum: 'dinliyor' }); k.sekizSn(); // 🎤 ile elle yeniden dinleme
  assert.deepEqual(k.giden, [['komut', 'YouTube aç']], 'komut gelince süre sınırı kalkar');

  const y = rehberSayfasi();
  y.durum({ durum: 'dinliyor', basla: true, uyandirma: true, dgKey: 'd' }); await tick(); y.soket[0].readyState = 1; y.soket[0].onopen();
  y.el.komut.on_input(); y.sekizSn();
  assert.deepEqual(y.giden, [], 'yazmaya başlayınca kapanmaz');

  const e = rehberSayfasi();
  e.durum({ durum: 'dinliyor', basla: true, dgKey: 'd' }); await tick(); e.soket[0].readyState = 1; e.soket[0].onopen(); e.sekizSn();
  assert.deepEqual([e.giden, e.soket[0].url.searchParams.get('language')], [[], 'tr'], 'kısayolla açılınca eski davranış');
});

test('P1-11: Deepgram bağlantısı koparsa rehber yeniden bağlanır; söylenen söz ve "speech_final" kaybı komutu düşürmez', async () => {
  const ac = async (ek = {}) => { const s = rehberSayfasi(); s.durum({ durum: 'dinliyor', basla: true, dgKey: 'd', ...ek }); await tick(); s.soket[0].readyState = 1; s.soket[0].onopen(); return s; }; const kop = (w) => { w.readyState = 3; w.onclose(); };
  { const s = await ac(); kop(s.soket[0]); assert.match(s.el.bilgi.textContent, /yeniden bağlanıyor/); assert.equal(s.calis(400), 1); await tick(); assert.equal(s.soket.length, 2, 'yeni bağlantı'); s.soket[1].readyState = 1; s.soket[1].onopen(); s.soket[1].yazi('hızı yavaşa al', { is_final: true, speech_final: true }); assert.deepEqual(s.giden, [['komut', 'hızı yavaşa al']]); }
  { const s = await ac(); s.soket[0].yazi('ayarları', { is_final: true }); kop(s.soket[0]); assert.deepEqual(s.giden, [['komut', 'ayarları']], 'kopmadan önce söylenen söz işlenir'); }
  { const s = await ac(); s.soket[0].yazi('ayarları aç', { is_final: true }); assert.deepEqual(s.giden, []); assert.equal(s.calis(1500), 1); assert.deepEqual(s.giden, [['komut', 'ayarları aç']], 'speech_final gelmedi'); s.soket[0].yazi('', { is_final: true, speech_final: true }); assert.equal(s.giden.length, 1, 'geç gelen işaret ikinci kez çalıştırmaz'); }
  { const s = await ac(); s.soket[0].yazi('ayarları', {}); s.soket[0].yazi('ayarları kapat', {}); assert.equal(s.calis(4000), 1); assert.deepEqual(s.giden, [['komut', 'ayarları kapat']], 'kesin metin hiç gelmedi'); }
  { const s = await ac(); for (const ms of [400, 1200, 3000]) { kop(s.soket.at(-1)); assert.equal(s.calis(ms), 1, String(ms)); await tick(); s.soket.at(-1).readyState = 1; s.soket.at(-1).onopen(); } kop(s.soket.at(-1)); assert.match(s.el.bilgi.textContent, /sürekli kopuyor/); assert.equal(s.soket.length, 4, 'sınırsız yeniden bağlanma yok'); }
  { const s = await ac(); for (const ms of [400, 1200]) { kop(s.soket.at(-1)); assert.equal(s.calis(ms), 1); await tick(); s.soket.at(-1).readyState = 1; s.soket.at(-1).onopen(); } s.soket.at(-1).yazi('ayarları', {}); kop(s.soket.at(-1)); assert.equal(s.calis(400), 1, 'söz duyulan bağlantı sağlamdır: sayaç baştan başlar'); }
  { const s = await ac(); s.durum({ durum: 'dusunuyor' }); for (const w of s.soket) w.onclose?.(); for (const ms of [400, 1200, 3000]) assert.equal(s.calis(ms), 0, 'dinlemeyen çubuk yeniden bağlanmaz'); assert.equal(s.soket.length, 1); }
  { const s = await ac({ uyandirma: true }); s.soket[0].yazi('ses kanalını değiştir', { is_final: true, speech_final: true }); s.durum({ bilgi: 'Hangisi? 1 · Yalnız mikrofon' }); assert.match(s.el.bilgi.textContent, /Hangisi/); assert.equal(s.soket.length, 1, 'aynı bağlantı dinlemeyi sürdürür'); s.soket[0].yazi('birinci', { is_final: true, speech_final: true }); assert.deepEqual(s.giden.at(-1), ['komut', 'birinci']); s.sekizSn(); assert.deepEqual([s.giden.at(-1), s.nedenler], [['iptal'], ['sure']], 'süre dolması Esc\'ten ayrıdır'); }
});

test('PR5-9: ara metin gönderildikten sonra gelen kesin metnin yalnız devamı iletilir; aynı söz yeniden söylenirse bastırılmaz', async () => {
  const ac = async () => { const s = rehberSayfasi(); s.durum({ durum: 'dinliyor', basla: true, dgKey: 'd' }); await tick(); s.soket[0].readyState = 1; s.soket[0].onopen(); return s; }; const SON = { is_final: true, speech_final: true }; const soz = (s) => s.giden.map((x) => x[1]);
  { const s = await ac(); s.soket[0].yazi('not al yarın ve', { start: 1, duration: 2 }); s.calis(4000); s.soket[0].yazi('Not al, yarın ve toplantı var.', { start: 1, duration: 5, ...SON }); assert.deepEqual(soz(s), ['not al yarın ve', 'toplantı var.']);
    const U2 = require('../renderer/sesli_komut'); assert.equal(U2.coz(soz(s).join(' ')).adimlar[0].p.metin.replace(/\.$/, ''), 'yarın ve toplantı var'); }
  { const s = await ac(); s.soket[0].yazi('yazıyı büyüt', { start: 1, duration: 2 }); s.calis(4000); s.soket[0].yazi('yazıyı büyüt', { start: 1, duration: 3 }); assert.equal(s.calis(4000), 0, 'aynı aralığın ara metni de yeniden gönderilmez'); s.soket[0].yazi('Yazıyı büyüt.', { start: 1, duration: 3, ...SON }); assert.deepEqual(soz(s), ['yazıyı büyüt']); s.soket[0].yazi('Yazıyı büyüt.', { start: 4, duration: 2, ...SON }); assert.deepEqual(soz(s), ['yazıyı büyüt', 'Yazıyı büyüt.'], 'ayrı söylenen aynı komut'); }
  { const s = await ac(); s.soket[0].yazi('hızı yavaş', { start: 0, duration: 2 }); s.calis(4000); const w = [['Hızı', 0.2, 0.8], ['yavaşa', 0.9, 1.8], ['al', 2.1, 2.4]].map(([word, start, end]) => ({ word, start, end })); s.soket[0].onmessage({ data: JSON.stringify({ type: 'Results', start: 0, duration: 3, ...SON, channel: { alternatives: [{ transcript: 'Hızı yavaşa al', words: w }] } }) }); assert.deepEqual(soz(s), ['hızı yavaş', 'al'], 'sözcük değiştiyse ses zamanına bakılır'); }
});

test('P1-12: motor hazırlanırken çökerse ya da yanıt vermezse nöbet yeniden denenir; 10 dakikada üç çökmede durur', async (t) => {
  const f = nobetci({ acilmaz: true }); const r = []; for (let i = 0; i < 3; i++) r.push(await f.n.basla('orta')); assert.deepEqual([r.map((x) => x.durum), r.map((x) => x.yeniden), f.surecler.length], [['hata', 'hata', 'hata'], [true, true, false], 3]); assert.match(r[0].mesaj, /açılamadı/);
  const { h, bekle, iz, etiket } = arayuz(); const cevap = [{ durum: 'hata', mesaj: 'Uyandırma motoru açılamadı.', yeniden: true }, { durum: 'nobet', mesaj: '' }]; const asil = h.bridge.invoke; let n = 0; h.bridge.invoke = async (k, v) => (k === 'uyandirma-basla' ? cevap[Math.min(n++, 1)] : asil(k, v));
  await bekle(1600); assert.deepEqual([n, iz.mikrofon.length, etiket()], [1, 0, 'Uyandırma motoru açılamadı.']); await bekle(5100); assert.equal(n, 2, 'arayüz 5 sn sonra yeniden dener'); assert.match(etiket(), /^Nöbette/); const k = arayuz(); let m = 0; k.h.bridge.invoke = async (x) => { if (x === 'uyandirma-basla') { m++; return { durum: 'hata', mesaj: 'Olmadı.', yeniden: false }; } return {}; }; await k.bekle(60000); assert.equal(m, 1, 'sınır dolduysa denenmez');
  // Süreç açılır ama hiç yanıt vermez: 20 sn sonra kapatılır, yeniden denenir ve aynı sınıra sayılır
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1e12 }); const y = nobetci({ d: { fork: () => { const p = Object.assign(new EventEmitter(), { postMessage() {}, kill() { p.oldu = true; } }); y.acilan = [...(y.acilan || []), p]; return p; } } }); const s = [];
  for (let i = 0; i < 3; i++) { const b = y.n.basla('orta'); t.mock.timers.tick(20000); s.push(await b); } assert.deepEqual([s.map((x) => x.yeniden), y.acilan.map((p) => p.oldu)], [[true, true, false], [true, true, true]]); assert.match(s[0].mesaj, /yanıt vermedi/);
});

test('Yerel komut sözlüğü yalnız Türkçe komutları çözer', () => {
  const K = require('../main/sesli_komut');
  for (const s of ['YouTube aç', "Google'da KDV tevkifatı ara", 'sesi biraz kıs', 'pencereyi küçült', 'yeni sekme aç', 'aşağı kaydır']) assert.ok(K.coz(s), s);
  const fiil = ['open', 'close', 'search', 'show', 'start', 'stop', 'play', 'pause', 'minimize', 'maximize', 'refresh', 'copy', 'paste', 'save', 'mute', 'type'];
  const ad = ['', 'YouTube', 'Excel', 'Google', 'the window', 'new tab', 'this page', 'the volume', 'music'];
  for (const f of fiil) for (const a of ad) for (const s of [`${f} ${a}`.trim(), `${a} ${f}`.trim()]) assert.equal(K.coz(s), null, s);
  for (const s of ['search KDV on YouTube', 'volume up', 'scroll down', 'go back', 'next song']) assert.equal(K.coz(s), null, s);
  for (const s of ['process the invoice', 'save the invoice']) assert.equal(K.belgeKomutu(s), null, s);
});

/* ================= 5) Paketleme ve kırmızı çizgiler ================= */
test('IPC beyaz listesi, asarUnpack, kuruluma giren dosyalar ve komutlar yerinde', () => {
  const pre = src('preload.js'); const liste = (ad) => pre.match(new RegExp('const ' + ad + ' = new Set\\(\\[([^\\]]*)\\]'))[1];
  assert.ok(['uyandirma-ses', 'uyandirma-dur', 'uyandirma-tetik'].every((k) => liste('SEND').includes("'" + k + "'")));
  assert.ok(['uyandirma-durum', 'uyandirma-basla'].every((k) => liste('INVOKE').includes("'" + k + "'")));
  assert.ok(liste('RECEIVE').includes("'uyandirma-olay'"));
  assert.ok(!/uyandirma/.test(src('rehber-preload.js')));
  const p = JSON.parse(src('package.json')); const kilit = JSON.parse(src('package-lock.json')).packages;
  assert.ok(['**/sherpa-onnx*/**', 'assets/wake/**'].every((x) => p.build.asarUnpack.includes(x)));
  assert.ok(p.build.files.includes('assets/wake/**'));
  assert.deepEqual(Object.keys(p.optionalDependencies), ['sherpa-onnx-node']);
  assert.ok(kilit['node_modules/sherpa-onnx-node'] && kilit['node_modules/sherpa-onnx-win-x64'].optional);
  assert.equal(p.scripts['wake:indir'], 'node scripts/wake_model_indir.js');
  assert.match(p.scripts.posttest, /node test\/uyandirma\.test\.js/);
  assert.match(src('.gitignore'), /^assets\/wake\/$/m);
});

test('Kırmızı çizgiler: canlı cevap yolunda uyandırma kodu yok; innerHTML ve eval yok; motor ağa ve diske dokunmaz', () => {
  for (const f of ['main/uyandirma.js', 'main/uyandirma_surec.js', 'renderer/uyandirma.js', 'scripts/wake_model_indir.js']) assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|\beval\(|new Function|shell:\s*true/.test(src(f)), f);
  const m = src('main/uyandirma_surec.js'); assert.ok(!/fetch|https?:|net\.|WebSocket|writeFile|appendFile/.test(m));
  assert.ok(!/fetch|https?:|WebSocket|writeFile/.test(src('main/uyandirma.js')) && !/WebSocket|fetch\(|wss?:/.test(src('renderer/uyandirma.js')));
  const app = src('renderer/app.js');
  const govde = (ad) => { const i = app.indexOf('function ' + ad + '('); return app.slice(i, app.indexOf('\n}\n', i)); };
  assert.equal(app.split('uyandirma').length - 1 - (app.match(/renderer\/uyandirma\.js/g) || []).length, 3, 'yalnız üç kanca');
  assert.match(govde('startListening'), /uyandirmaSus/); assert.match(govde('stopListening'), /uyandirmaDon/); assert.match(govde('handleCandidateResult'), /uyandirmaAday/);
  for (const ad of ['handleInterviewerResult', 'triggerNow', 'generateAnswer', 'geminiRequest']) assert.ok(govde(ad).length > 200 && !/uyandirma/i.test(govde(ad)), ad);
});
