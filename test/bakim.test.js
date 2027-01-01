'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { renderer, main } = require('./canli_ortam');
const { kasaKur } = require('../main/anahtar_kasasi');
const { setupAutoUpdate } = require('../updater');
const { mergeInto } = require('../renderer/yedek');
const muh = require('../renderer/tr_muhasebe_2026');
const { deadlineFor } = require('../renderer/hesap');
const tick = () => new Promise(resolve => setImmediate(resolve));

function makeVault(db, opts = {}) {
  const safeStorage = {
    isEncryptionAvailable: () => true,
    isAsyncEncryptionAvailable: async () => true,
    encryptStringAsync: async s => Buffer.from('v2-' + s),
    decryptStringAsync: async () => ({ result: 'test', shouldReEncrypt: true }),
    ...opts
  };
  return kasaKur({ safeStorage, readDB: () => db, uyar() {} });
}

test('Kasa güncel API ile eski kaydı yeniler, sıradan kayıtta yeniden şifrelemez', async () => {
  const db = { gmKeyEnc: 'YWJj' };
  let calls = 0;
  const v = makeVault(db, { encryptStringAsync: async s => { calls++; return Buffer.from('v2-' + s); } });
  assert.ok(await v.hazirla());
  assert.equal(db.gmKeyEnc, Buffer.from('v2-test').toString('base64'));
  assert.equal(v.decryptedView(db).gmKey, 'test');
  db.gmKey = 'test';
  v.encryptSecrets(db);
  await v.settled();
  assert.equal(calls, 1);
  assert.equal(Object.hasOwn(db, 'gmKey'), false);
});

test('Kasa geç biten ilk yazımı ve silinen anahtarı geri getirmez', async () => {
  const db = {}, done = {};
  const v = makeVault(db, { encryptStringAsync: s => new Promise(resolve => { done[s] = resolve; }) });
  await v.hazirla();
  for (const key of ['ilk', 'son']) { db.dgKey = key; v.encryptSecrets(db); }
  assert.ok(v.pending());
  done.son(Buffer.from('new'));
  await v.settled();
  done.ilk(Buffer.from('old'));
  await tick();
  assert.equal(db.dgKeyEnc, Buffer.from('new').toString('base64'));
  db.dgKey = 'uc';
  v.encryptSecrets(db);
  v.sil(db, 'dgKey');
  done.uc(Buffer.from('deleted'));
  await v.settled();
  assert.deepEqual(db, {});
});

test('Çözülemeyen kayıt boş ayar kaydıyla kaybolmaz', async () => {
  const db = { gmKeyEnc: 'YWJj' };
  const v = makeVault(db, { decryptStringAsync: async () => { throw new Error('unavailable'); } });
  await v.hazirla();
  db.gmKey = '';
  v.encryptSecrets(db);
  assert.deepEqual(db, { gmKeyEnc: 'YWJj' });
  assert.equal(v.decryptedView(db).gmKey, '');
});

test('Disk hatası son başarılı kaydı korur, yeniden deneme bekleyen değişikliği yazar', async () => {
  const m = main();
  const write = m.disk.promises.writeFile;
  const flush = () => m.ipc['db-flush']({});
  const saved = () => JSON.parse(m.docs.get('database.json')).cvText;
  m.ipc['db-set']({}, 'cvText', 'bir');
  assert.equal((await flush()).pending, false);
  assert.equal(saved(), 'bir');
  m.disk.promises.writeFile = async () => { throw new Error('ENOSPC'); };
  m.ipc['db-set']({}, 'cvText', 'iki');
  assert.equal((await flush()).writeFailed, true);
  assert.equal(saved(), 'bir');
  m.disk.promises.writeFile = write;
  const state = await flush();
  assert.equal(state.pending || state.writeFailed, false);
  assert.equal(saved(), 'iki');
});

test('Pencere yenilenirken dinleme ve güç kilidi bırakılır', () => {
  const m = main(), stopped = [];
  Object.assign(m.electron.powerSaveBlocker, { start: () => 42, isStarted: () => true, stop: id => stopped.push(id) });
  m.run('createWindow();listeningState(true);win.webContents.emit("did-start-navigation",{}, {isMainFrame:true,isSameDocument:false})');
  assert.equal(m.run('listeningActive'), false);
  assert.deepEqual(stopped, [42]);
});

test('Güncelleme kurulum tıklamasından sonra başlayan görüşmeyi kesmez, çift çalışmaz', async t => {
  const resourcesPath = fs.mkdtempSync(path.join(os.tmpdir(), 'copilot-bakim-'));
  t.after(() => fs.rmSync(resourcesPath, { recursive: true, force: true }));
  fs.writeFileSync(path.join(resourcesPath, 'app-update.yml'), 'provider: github\nowner: demo\nrepo: demo\n');
  let busy = false, calls = 0;
  const autoUpdater = new EventEmitter();
  autoUpdater.quitAndInstall = () => { calls++; };
  const update = setupAutoUpdate({ app: { isPackaged: true }, resourcesPath,
    loadUpdater: () => ({ autoUpdater }), isListening: () => busy });
  t.after(() => update.dispose());
  autoUpdater.emit('update-downloaded', { version: '2.0.0' });
  assert.equal(update.install(), true);
  busy = true;
  await tick();
  assert.equal(calls, 0);
  busy = false;
  assert.equal(update.install(), true);
  assert.equal(update.install(), false);
  await tick();
  assert.equal(calls, 1);
  update.dispose();
  assert.deepEqual(autoUpdater.eventNames(), []);
});

test('Mikrofon izni geç geldiğinde durdurulmuş görüşme yeniden açılmaz', async () => {
  const h = renderer({ dgKey: 'demo' });
  let grant, stopped = 0;
  h.bridge.getMicStream = () => new Promise(r => { grant = r; });
  const listening = h.run("audioSourceSelect.value='mic';startListening()");
  h.run("listenBtn.onclick()");
  grant({ getTracks: () => [{ stop() { stopped++; } }] });
  await listening;
  assert.equal(stopped, 1);
  assert.equal(h.run('isListening || isStarting'), false);
  assert.equal(h.sockets.length, 0);
});

test('Kısa ses kesintisi kalıcı kesintinin zamanlayıcısını etkilemez', () => {
  const h = renderer();
  const track = h.context.track = { readyState: 'live', muted: true };
  h.run("isListening=true;let attempts=0;autoRecover=()=>{attempts++};watchStreamHealth({getAudioTracks:()=>[track]},'mic',listenGen)");
  track.onmute();
  h.advance(2500);
  track.onunmute();
  track.onmute();
  h.advance(600);
  assert.equal(h.run('attempts'), 0);
  h.advance(2400);
  assert.equal(h.run('attempts'), 1);
});

function audio() {
  const h = renderer({ dgKey: 'demo' });
  h.run(`isListening=true;
    function attach(role){
      pipelines[role]={role,closed:false,kind:'pcm',stream:{active:true},ring:[],ringBytes:0};
      connectChannel(role,'demo');
    }
    attach('interviewer');`);
  h.sockets[0].open();
  return h;
}

test('Geri basınç altında PCM belleği sınırlanır ve kayıp bayt sayılır', () => {
  const h = audio();
  const socket = h.sockets[0];
  socket.bufferedAmount = 150000;
  h.run('const pipe=pipelines.interviewer;for(let i=0;i<500;i++) pipelineSend(pipe,new ArrayBuffer(640))');
  assert.equal(h.run('pipe.ringBytes'), 288000);
  assert.equal(h.run('pipe.lostBytes'), 32000);
  socket.bufferedAmount = 0;
  let bytes = 0;
  socket.send = buf => { bytes += buf.byteLength; };
  h.run('pipelineSend(pipe,new ArrayBuffer(640))');
  assert.equal(h.run('pipe.ringBytes'), 0);
  assert.equal(bytes, 288640);
});

test('Elle ses onarımı yalnız kesilen kanala bağlanır', async () => {
  const h = audio();
  h.run("attach('candidate')");
  h.sockets[1].open();
  h.sockets[1].close();
  await h.run('repairAudio()');
  h.sockets[2].open();
  h.advance(4000);
  assert.equal(h.sockets.length, 3);
  assert.equal(h.sockets[0].readyState, 1);
  assert.equal(h.run('channelHandles.interviewer.socket'), h.sockets[0]);
});

test('Şirket değişince eski provanın sorusu, metni ve özel havuzu temizlenir', () => {
  const h = renderer();
  const count = () => h.run("provaPool().filter(g=>g.id.startsWith('hazir:')).length");
  h.run("loadCompanyHistory('NAZALI')");
  assert.ok(count() > 0);
  h.run("provaCurrent={q:'ilk'}; $('provaAnswer').value='önceki'; $('planList').textContent='önceki';loadCompanyHistory('Migros')");
  assert.equal(count(), 0);
  assert.equal(h.run('provaCurrent'), null);
  assert.equal(h.element('provaAnswer').value, '');
  assert.equal(h.element('planList').textContent, '');
});

test('Yedek birleştirme aynı zamandaki farklı profil sürümlerini ezmez', () => {
  const data = identityVersion => ({ companyHistories: { A: [{ type: 'qa', ts: 42, q: 'Soru', a: 'Yanıt', identityVersion }] } });
  const merged = mergeInto(data('v1'), data('v2'));
  assert.deepEqual(merged.companyHistories.A.map(e => e.identityVersion).sort(), ['v1','v2']);
});

test('Eski anahtarın geç model taraması yeni oturuma yazılmaz', async () => {
  const h = renderer({ gmKey: 'old' });
  const result = h.run('let done;listGeminiModels=()=>new Promise(r=>done=r);scanGeminiModels(true)');
  h.run("store.data.gmKey='new';resetModelSession();done(['gemini-4-flash'])");
  assert.equal(await result, null);
  assert.equal(h.db.gmModelScan, null);
});

test('SSE DONE açık kalmış taşıyıcıyı kapatır, sonrasındaki veriyi işlemez', async () => {
  const h = renderer();
  let cancelled = false;
  const row = 'data: {"candidates":[{"content":{"parts":[{"text":"tek"}]}}]}\n\n';
  h.context.res = new Response(new ReadableStream({
    start(c) { c.enqueue(new TextEncoder().encode(row + 'data: [DONE]\r\n\r\n' + row)); },
    cancel() { cancelled = true; }
  }));
  const meta = await h.run("let output='';streamGeminiSSE(res,t=>{output+=t})");
  assert.equal(meta.stopped, false);
  assert.equal(h.run('output'), 'tek');
  assert.equal(cancelled, true);
});

test('Başlıksız veya geçersiz IPC yanıtı yetim dinleyici bırakmaz', async () => {
  const h = renderer();
  for (const msg of [{ t: 'end' }, { t: 'head', status: 700 }]) {
    const req = h.run("ipcFetch('https://example.invalid',{})");
    const id = h.events.filter(e => e[0] === 'llm-start').at(-1)[1];
    h.handlers['llm-event'](id, msg);
    await assert.rejects(req, /HTTP/);
    assert.equal(h.run('llmHandlers.size'), 0);
  }
  h.bridge.send = () => { throw new Error('kapalı'); };
  await assert.rejects(h.run("ipcFetch('https://example.invalid',{})"), /kapalı/);
  assert.equal(h.run('llmHandlers.size'), 0);
});

test('Mobil depolama doluluğu yalnız başarısız alan tekrar yazılınca kalkar', async () => {
  let full = true;
  const window = { localStorage: { setItem() { if (full) throw new Error('quota'); } } };
  const document = { addEventListener() {}, querySelector: () => null, documentElement: { classList: new Set() } };
  vm.runInNewContext(fs.readFileSync(require.resolve('../pwa/kopru'),'utf8').replace(/\r\n/g, '\n'), { window, document, setTimeout() {} });
  const b = window.copilot;
  b.send('db-set','cvText','a');
  full = false;
  b.send('db-set','company','b');
  assert.equal((await b.invoke('db-flush')).writeFailed, true);
  b.send('db-set','cvText','a');
  assert.equal((await b.invoke('db-health')).writeFailed, false);
});

test('Mevzuat süresi Türkiye saatiyle gün sonunda biter, eşleşmeyen düzeltme uzatamaz', () => {
  // 2027 tutarları işlendi: 2026 sonunda biten süreli kural kalmadı. İlk bitiş 31.01.2027 (İBKB), diğer altı kural 31.12.2027
  assert.equal(muh.checkFreshness(new Date('2026-12-31T23:59:59.999+03:00')).expired.length, 0);
  assert.equal(muh.checkFreshness(new Date('2027-01-01T00:00:00+03:00')).expired.length, 0);
  assert.equal(muh.checkFreshness(new Date('2027-01-31T23:59:59.999+03:00')).expired.length, 0);
  assert.equal(muh.checkFreshness(new Date('2027-02-01T00:00:00+03:00')).expired.length, 1);
  assert.equal(muh.checkFreshness(new Date('2027-12-31T23:59:59.999+03:00')).expired.length, 1);
  assert.equal(muh.checkFreshness(new Date('2028-01-01T00:00:00+03:00')).expired.length, 7);
  try {
    muh.setCorrections([{ block: 'dis_ticaret', eski: 'OLMAYAN 31.01.2027', yeni: '31.01.2028' }]);
    assert.ok(muh.checkFreshness(new Date('2027-02-01T00:00:00+03:00')).expired.some(x => x.block === 'dis_ticaret'));
  } finally { muh.setCorrections([]); }
});

test('Yıl belirtilmeyen son tarih, tatilden sonraki ilk iş gününü atlamaz', () => {
  const result = deadlineFor('1. dönem geçici vergi son günü ne zaman?', new Date('2027-05-19T12:00:00+03:00'));
  assert.equal(result.final, '2027-05-20');
});

test('Tekrarlanan kavram, anahtarsız veya çevrimdışı görüşmede yeniden yerel yanıt alır', async () => {
  const h = renderer();
  const ask = () => h.run("generateAnswer('FGK ne?')");
  await ask();
  h.advance(30000);
  await ask();
  assert.equal(h.run('sessionHistory.length'), 2);
  assert.equal(h.run("sessionHistory[0].a === sessionHistory[1].a"), true);
  h.run("store.data.gmKey='test'; navigator.onLine=false");
  h.advance(30000);
  await ask();
  assert.equal(h.run('sessionHistory.length'), 3);
  assert.equal(h.events.some(e => e[0] === 'llm-start'), false);
  h.run('navigator.onLine=true');
  h.advance(30000);
  await ask();
  assert.equal(h.events.filter(e => e[0] === 'llm-start').length, 1);
  h.run('abortVisibleJob()');
});

test('60 sanal dakika çift PCM, 12 kanal onarımı ve 120 yerel soru', async () => {
  const h = audio();
  h.run(`attach('candidate');
    function oneSecond() {
      for (let i=0; i<50; i++) {
        for (const p of Object.values(pipelines)) pipelineSend(p, new ArrayBuffer(640));
      }
    }`);
  let sent = 0;
  const count = buf => { sent += buf.byteLength || 0; };
  const interviewer = h.sockets[0];
  interviewer.send = count;
  h.sockets[1].send = count;
  h.sockets[1].open();
  for (let sec = 0; sec < 3600; sec++) {
    // 6 ayrı 12 saniyelik tıkanmada her defasında 9 saniye tamponlanabilir.
    interviewer.bufferedAmount = sec % 600 < 12 ? 150000 : 0;
    h.run('oneSecond()');
    if (sec % 30 === 16) interviewer.result('FGK ne?', { is_final: true, speech_final: true });
    if (sec % 300 === 125) {
      h.run('channelHandles.candidate.socket.close()');
      await h.run('repairAudio()');
      const socket = h.sockets.at(-1);
      socket.send = count;
      socket.open();
    }
    h.advance(1000);
    h.events.length = 0;
  }
  const lost = h.run('pipelines.interviewer.lostBytes');
  assert.equal(lost, 6 * 3 * 32000);
  assert.equal(sent + lost, 2 * 3600 * 32000);
  assert.equal(h.run('pipelines.interviewer.ringBytes + pipelines.candidate.ringBytes'), 0);
  assert.equal(h.sockets.length, 14);
  assert.equal(h.run('channelHandles.interviewer.socket'), interviewer);
  assert.equal(h.run('latencyLog.length'), 120);
  assert.equal(h.run('sessionHistory.length'), 40);
  assert.equal(h.run("answerBox.querySelectorAll('.qa-card').length"), 60);
  assert.equal(h.run('llmHandlers.size'), 0);
});

/* ================= 951 testlik tabana uyarlamalar ================= */
test('Uyarlama: asenkron kasa hazır değilse, kaydı açamazsa ya da şifreleyemezse eşzamanlı API devralır', async () => {
  const eski = { encryptString: s => Buffer.from('v1-' + s), decryptString: b => b.toString().replace('v1-', '') };
  const kayit = s => Buffer.from('v1-' + s).toString('base64');
  const patla = async () => { throw new Error('unavailable'); };
  let db = { gmKeyEnc: kayit('gm') };
  let v = makeVault(db, { ...eski, isAsyncEncryptionAvailable: async () => false });
  assert.equal(await v.hazirla(), false);
  assert.equal(v.decryptedView(db).gmKey, 'gm');
  db.dgKey = 'dg';
  v.encryptSecrets(db);
  assert.deepEqual([db.dgKeyEnc, 'dgKey' in db, v.temporary()], [kayit('dg'), false, []]);
  db = { gmKeyEnc: kayit('gm') };
  v = makeVault(db, { ...eski, decryptStringAsync: patla });
  assert.equal(await v.hazirla(), true);
  assert.deepEqual([v.decryptedView(db).gmKey, db.gmKeyEnc], ['gm', kayit('gm')]);
  db = {};
  v = makeVault(db, { ...eski, encryptStringAsync: patla });
  await v.hazirla();
  db.gmKey = 'yeni';
  v.encryptSecrets(db);
  await v.settled();
  assert.deepEqual([db.gmKeyEnc, v.temporary()], [kayit('yeni'), []]);
});

test('Uyarlama: kilitli dosyada içerik kopyalanıp doğrulanır (kapanışta da); disk dolu ya da kopya eksikse sağlam kayıt ve uyarı kalır', async () => {
  const m = main();
  const ad = f => path.basename(f);
  const flush = () => m.ipc['db-flush']({});
  const cv = () => JSON.parse(m.docs.get('database.json')).cvText;
  const hata = kod => () => { throw Object.assign(new Error(kod), { code: kod }); };
  const kopyala = (a, b) => m.docs.set(ad(b), m.docs.get(ad(a)));
  const rename = m.disk.renameSync;
  m.run('setTimeout = (f, ms) => { if (ms < 500) Promise.resolve().then(f); return 1; }');
  m.disk.copyFileSync = kopyala;
  m.disk.unlinkSync = f => m.docs.delete(ad(f));
  m.ipc['db-set']({}, 'cvText', 'bir');
  await flush();
  m.disk.renameSync = hata('EPERM');
  m.ipc['db-set']({}, 'cvText', 'iki');
  assert.equal((await flush()).writeFailed, false);
  assert.equal(cv(), 'iki');
  m.run("readDB().cvText = 'üç'; dirty = shuttingDown = true; flushSync(); shuttingDown = false");
  assert.equal(cv(), 'üç');
  m.disk.renameSync = hata('ENOSPC');
  m.ipc['db-set']({}, 'cvText', 'dört');
  assert.equal((await flush()).writeFailed, true);
  assert.equal(cv(), 'üç');
  m.disk.renameSync = hata('EBUSY');
  m.disk.copyFileSync = () => {};
  assert.equal((await flush()).writeFailed, true);
  m.disk.renameSync = rename;
  const s = await flush();
  assert.deepEqual([s.writeFailed, s.pending, cv()], [false, false, 'dört']);
});

test('Uyarlama: anahtar şifrelenirken kapatma bekletilir; anahtar diske şifreli yazılmadan uygulama kapanmaz', async () => {
  const m = main();
  let bitir, engel = 0, cikis = 0;
  Object.assign(m.electron.safeStorage, { isAsyncEncryptionAvailable: async () => true, decryptStringAsync: async () => ({ result: '' }), encryptStringAsync: s => new Promise(r => { bitir = () => r(Buffer.from('sifre-' + s.length)); }) });
  m.electron.app.quit = () => { cikis++; };
  await m.run('kasa.hazirla()');
  m.ipc['db-set']({}, 'gmKey', 'gm-cok-gizli');
  const kapat = () => m.olay['before-quit']({ preventDefault() { engel++; } });
  kapat();
  kapat();
  assert.deepEqual([engel, cikis, m.docs.has('database.json')], [2, 0, false]);
  bitir();
  for (let i = 0; i < 5; i++) await tick();
  assert.equal(cikis, 1, 'şifreleme bitince bir kez kapanır');
  kapat();
  assert.equal(engel, 2);
  const kayit = m.docs.get('database.json');
  assert.ok(!kayit.includes('gm-cok-gizli'));
  assert.equal(JSON.parse(kayit).gmKeyEnc, Buffer.from('sifre-12').toString('base64'));
});

test('Uyarlama: Dinle’ye çift tıklama başlatmayı iptal etmez, ayrı tıklama eder', async () => {
  const h = renderer({ dgKey: 'demo' });
  h.bridge.getMicStream = () => new Promise(() => {});
  h.run("audioSourceSelect.value='mic';listenBtn.onclick({detail:1});listenBtn.onclick({detail:2})");
  assert.deepEqual([h.run('isStarting'), h.run('listenBtn.textContent')], [true, 'İptal']);
  h.run('listenBtn.onclick({detail:1})');
  assert.deepEqual([h.run('isStarting || isListening'), h.run('listenBtn.textContent')], [false, 'Dinle']);
  assert.deepEqual(h.events.filter(e => e[0] === 'listening-state').map(e => e[1]), [true, false]);
});

test('Uyarlama: tıkanan soket 5 sn sonra yenilenir, kuyruğunda kalan ses kayıp sayılır', () => {
  const h = audio();
  const socket = h.sockets[0];
  socket.bufferedAmount = 128000;
  h.run('soketNabzi(Date.now())');
  h.advance(4000);
  h.run('soketNabzi(Date.now())');
  assert.equal(h.sockets.length, 1);
  h.advance(1000);
  h.run('soketNabzi(Date.now())');
  assert.equal(h.sockets.length, 2);
  assert.equal(h.run('pipelines.interviewer.lostBytes'), 128000);
});

test('Uyarlama: yedek kayıt yolunda (MediaRecorder) "Sesi yenile" dinlemeyi kendiliğinden yeniden başlatır', async () => {
  const h = audio();
  h.run("pipelines.interviewer.kind='webm';let yeniden=0;startListening=()=>{yeniden++}");
  await h.run('repairAudio()');
  await tick();
  assert.equal(h.run('isListening'), false);
  h.advance(700);
  assert.equal(h.run('yeniden'), 1);
});

test('Uyarlama: yeni anahtar çeviri beklemesini ve yoldaki çeviriyi de sıfırlar; durumsuz HTTP başlığı 200 sayılmaz', async () => {
  const h = renderer({ gmKey: 'eski' });
  h.advance(3000);
  h.events.length = 0;
  h.run("showCard('How would you split preparation and approval in our team?', 'x', 'instant', 'HAZIR')");
  h.advance(120);
  await tick();
  const id = h.events.find(e => e[0] === 'llm-start')[1];
  h.run('ceviriSonra = Date.now() + 60000; modelCooldownUntil["gemini-helium"] = Date.now() + 60000; resetModelSession()');
  await tick();
  assert.ok(h.events.some(e => e[0] === 'llm-abort' && e[1] === id));
  assert.deepEqual([h.run('ceviriSonra'), h.run('Object.keys(modelCooldownUntil).length')], [0, 0]);
  const req = h.run("ipcFetch('https://example.invalid',{})");
  h.handlers['llm-event'](h.events.filter(e => e[0] === 'llm-start').at(-1)[1], { t: 'head' });
  await assert.rejects(req, /HTTP/);
});

test('Uyarlama: süresi dolan kuralda hesap kodu şeridi kalır, başına uyarı gelir; panel dolan ve yaklaşan kuralları ayırır', async () => {
  const h = renderer({ gmKey: 'demo' });
  const serit = () => h.run("(() => { const j = { q: 'Binek otomobil gider kısıtlaması nedir?', isEn: false, cfg: getModeConfig('Binek otomobil gider kısıtlaması nedir?') }; buildAnswerBody(j); return j.strip; })()");
  const once = serit();
  assert.match(once, /^GVK 40\/5.*KKEG/);
  h.advance(174 * 86400000); // 28.12.2026: İBKB kuralı (31.01.2027) 45 gün içinde
  await h.run('refreshHealth()');
  assert.match(h.element('regulationDates').textContent, /^⏳ 31\.01\.2027 · \d+ gün kaldı · /);
  h.advance(26 * 86400000); // 23.01.2027: 2027 tutarları işlendiği için binek kuralının süresi dolmadı (31.12.2027)
  assert.equal(serit(), once);
  h.advance(317 * 86400000); // 06.12.2027
  await h.run('refreshHealth()');
  assert.match(h.element('regulationDates').textContent, /^⛔ 31\.01\.2027 · süresi doldu · [\s\S]*⏳ 31\.12\.2027 · \d+ gün kaldı · Binek araç 2027/);
  assert.match(h.element('connectionHealth').textContent, /1 kuralın süresi doldu · 6 kuralın süresi yaklaşıyor/);
  assert.equal(serit(), once);
  h.advance(48 * 86400000); // 23.01.2028: 2028 tutarları işlenmediyse binek şeridi uyarıyla gelir
  assert.equal(serit(), `⏰ Süresi dolan kural var, tarih ve tutarı teyit et · ${once}`);
  await h.run('refreshHealth()');
  assert.match(h.element('regulationDates').textContent, /^⛔ 31\.01\.2027 · süresi doldu · [\s\S]*⛔ 31\.12\.2027 · süresi doldu · Binek araç 2027/);
  assert.match(h.element('connectionHealth').textContent, /7 kuralın süresi doldu/);
});

test('Uyarlama: ilk mizandan önce katalogdan seçilen beyannameler durur; kırmızı çizgiler ve sürüm yerinde', () => {
  const src = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
  assert.match(src('renderer/beyanname.js'), /if \(veri\) \{ giris = \{\}; ek = \[\]; acik\.clear\(\); \}\s*veri = v;/);
  const app = src('renderer/app.js');
  assert.match(app, /endpointing=/);
  assert.match(app, /const FIRST_TOKEN_TIMEOUT_MS = 6500/);
  assert.match(app, /const DEFAULT_MODEL = 'gemini-helium'/);
  assert.match(app, /const NEON_FALLBACK_MODEL = 'gemini-helium'/);
  assert.match(src('index.js'), /setContentProtection\(isContentProtected\)/);
  assert.match(src('index.js'), /GOZ_SIZE = \{ width: 640, height: 120 \}/);
  for (const f of ['renderer/app.js', 'renderer/ozellikler.js', 'renderer/yedek.js', 'renderer/gozmodu.js', 'pwa/kopru.js']) assert.ok(!/\.innerHTML\s*=|\beval\(|new Function\(/.test(src(f)), f);
  const p = JSON.parse(src('package.json'));
  const kilit = JSON.parse(src('package-lock.json'));
  assert.deepEqual([p.version, kilit.version, kilit.packages[''].version], ['1.4.0', '1.4.0', '1.4.0']);
  assert.deepEqual([kilit.packages['node_modules/electron'].version, kilit.packages['node_modules/uuid'].version], ['45.8.2', '14.0.3']);
  assert.equal(p.build.win.icon, 'build/icon.ico');
  for (const f of ['canli', 'pro', 'fatura', 'ceviri', 'bakim']) assert.ok(p.scripts.posttest.includes(`node test/${f}.test.js`), f);
});
