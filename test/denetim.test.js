'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { createRequire } = require('node:module');
const vm = require('node:vm');
const { main, renderer } = require('./canli_ortam');
const Y = require('../renderer/yedek');
const M = require('../renderer/tr_muhasebe_2026');

test('Parçalı v3 yedek her masraf dosyasını aynı sırlarla temizler', () => {
  // Gerçek bölme ve birleştirme yollarını küçük bir örnekle çalıştır.
  const yol = require.resolve('../renderer/yedek');
  const kaynak = readFileSync(yol, 'utf8').replace('20 * 1024 * 1024', '4000');
  const module = { exports: {} };
  vm.runInNewContext(kaynak, { module, require: createRequire(yol) });
  const dgKey = 'OrnekDG-ozel-2026';
  const fisler = Array.from({ length: 10 }, (_, i) => ({
    companyId: 'A', odeme: '102', id: 'f' + i, no: i + 1, belge: { satici: 'Satıcı ' + dgKey }
  }));
  for (const includeKeys of [false, true]) {
    const liste = module.exports.createAll({ dgKey, masraf: { A: { fisler } } }, { includeKeys });
    if (includeKeys) assert.equal(Y.parse(liste.shift()).veri.dgKey, dgKey);
    assert.ok(liste.length > 1);
    let db = {};
    for (const raw of liste) {
      assert.equal(JSON.parse(raw).bicim, 3);
      assert.ok(!raw.includes(dgKey) && raw.includes('[gizli]'));
      db = Y.mergeInto(db, Y.parse(raw).veri);
    }
    assert.equal(db.masraf.A.fisler.length, fisler.length);
  }
});

test('Geçersiz yedek sürümü reddedilir, eski sürümsüz kayıt okunur', () => {
  const y = JSON.parse(Y.create({ cvText: 'örnek' }));
  for (const bicim of [0, null, -1, 1.2, 'v3', [1], {}]) {
    assert.throws(() => Y.parse(JSON.stringify({ ...y, bicim })), /biçim/);
  }
  delete y.bicim;
  assert.equal(Y.parse(JSON.stringify(y)).veri.cvText, 'örnek');
});

test('IPC ana çerçeve, alt çerçeve ve pencere kapanışı ayrımı', async () => {
  const h = main();
  const wc = h.run('createWindow();win.webContents');
  const flush = h.ipc['db-flush'];
  await flush({ sender: wc, senderFrame: wc.mainFrame });
  for (const senderFrame of [null, {}, undefined]) {
    await assert.rejects(flush({ sender: wc, senderFrame }), /İzin/);
  }
  h.run('win = null');
  await assert.rejects(flush({ sender: wc, senderFrame: wc.mainFrame }), /İzin/);
});

function izinler() {
  const h = main();
  const ses = h.electron.session.defaultSession;
  ses.setPermissionRequestHandler = fn => { ses.izin = fn; };
  ses.setDisplayMediaRequestHandler = fn => { ses.ekran = fn; };
  const wc = h.run('createWindow();setupDisplayMediaHandler();win.webContents');
  return { h, ses, wc };
}
test('Yalnız ana pencere ve rehber mikrofona erişir, kamera kapalıdır', () => {
  const { h, ses, wc } = izinler();
  const izin = (w, mediaTypes, isMainFrame = true) => {
    let sonuc;
    ses.izin(w, 'media', x => { sonuc = x; }, { isMainFrame, mediaTypes });
    return sonuc;
  };
  assert.equal(izin(wc, ['audio']), true);
  assert.equal(izin(wc, ['audio'], false), false);
  assert.equal(izin(wc, ['audio', 'video']), false);
  assert.equal(izin(wc, ['video']), false);
  assert.equal(izin({}, ['audio']), false);
  const rw = h.run('rehber = { pencere: () => yardim }; const yardim = new BrowserWindow(); yardim.webContents');
  assert.equal(izin(rw, ['audio']), true);
  assert.equal(izin(rw, ['video']), false);
});
test('Ekran seçimi sırasında pencere kapanırsa kaynak döndürülmez', async () => {
  const { h, ses, wc } = izinler();
  h.electron.desktopCapturer.getSources = async () => [{ id: 'screen:0' }];
  const iste = frame => new Promise(resolve => ses.ekran({ frame }, resolve));
  assert.equal((await iste(wc.mainFrame)).audio, 'loopback');
  assert.equal((await iste({})).video, undefined);
  const bekleyen = iste(wc.mainFrame);
  h.run('win = null');
  assert.equal((await bekleyen).video, undefined);
});
test('Gemini isteği yönlendirilmez, akış kilidi hata ve bitişte serbest kalır', async () => {
  const h = main();
  const wc = h.run('createWindow();win.webContents');
  const calistir = h.run('runLlmJob');
  const host = 'generativelanguage.googleapis.com';
  let say = 0;
  let body;
  h.electron.net.fetch = async (_u, init) => {
    say++;
    assert.equal(init.redirect, 'error');
    assert.equal(init.credentials, 'omit');
    body = new ReadableStream({ start(c) { if (say === 1) c.close(); else c.error(new Error('kesik')); } });
    return { body };
  };
  for (const path of ['hesap@' + host, host + ':8080']) await calistir(wc, 1, { url: 'https://' + path });
  await calistir(wc, 1, { url: 'https://' + host + '/v1beta/files' });
  assert.equal(say, 0);
  for (const method of ['GET', 'POST']) {
    await calistir(wc, 2, { method, url: 'https://' + host + '/v1beta/models' + (method === 'POST' ? '/m:generateContent' : '') });
    assert.equal(body.locked, false);
    assert.equal(h.run('llmJobs.size'), 0);
  }
  assert.equal(say, 2);
});
test('Komut tekrarında WebSocket oluşturma, gönderim ve bağlantı hataları temizlenir', async () => {
  for (const hata of ['kur', 'gonder', 'baglanti']) {
    const h = renderer({ dgKey: 'deneme' });
    h.run('isListening=true; pipelines.candidate={ sonSes:{l:[{t:1,buf:1}]} }');
    if (hata === 'kur') h.run('WebSocket=class {constructor(){throw Error("protokol")}}');
    const p = h.run("sonSesiYaz('candidate',0)");
    assert.ok(p);
    if (hata !== 'kur') {
      const s = h.sockets.at(-1);
      if (hata === 'gonder') { s.send = () => { throw Error('kapalı'); }; s.onopen(); }
      else s.onerror();
      assert.equal(s.onmessage, null);
    }
    assert.equal(await p, '');
    h.advance(5000);
    assert.equal(h.run('sonSesDurdur.size'), 0);
  }
});
test('Büyük sabit sütunlu CRLF mizan çağrı yığınını aşmaz', () => {
  const B = require('../renderer/beyanname_motoru');
  const rows = B.metinOku('Kod   Borç  Alacak\r\n' + '100   100   0\r\n'.repeat(150000));
  assert.equal(rows.length, 150001);
  assert.deepEqual(rows.at(-1), ['100','100','0']);
});
test('Büyük tutarlı yarım kuruş iki yönde de yuvarlanır', () => {
  const { r2 } = require('../renderer/finans');
  for (const sign of [-1, 1]) {
    assert.equal(r2(sign * 10000000000.005), sign * 10000000000.01);
    assert.equal(r2(sign * 10000000000.004), sign * 10000000000);
    assert.equal(r2(sign * 1.005), sign * 1.01);
  }
});
test('Geçersiz belge tarihi had seçmez; tutar yıldan yıla devretmez: işlenen 2027 tutarı gelir, işlenmeyen ve tabloda olmayan yıl null kalır', () => {
  for (const d of ['2026-02-29', '2026-04-31', '2027-00-15']) assert.equal(M.hadDegeri('ucret.brut', d), null);
  assert.equal(M.hadDegeri('ucret.brut', '2027-01-01'), 42966);
  assert.equal(M.hadDegeri('binek.kira', '2026-12-31'), 46000);
  assert.equal(M.hadDegeri('binek.kira', '2027-01-01'), 58000);
  assert.equal(M.hadDegeri('binek.kira', '2028-01-01'), null, '2027 tutarı 2028\'e devretmez');
  assert.equal(M.hadDegeri('damga.ust', '2026-12-31'), 29115961.1);
  assert.equal(M.hadDegeri('damga.ust', '2027-01-01'), 37218933);
  assert.equal(M.hadDegeri('vuk.usulsuzluk', '2026-12-31'), 17000);
  assert.equal(M.hadDegeri('vuk.usulsuzluk', '2027-01-01'), null, 'tutarı işlenmeyen had önceki yıldan devretmez');
});
test('Builder ve yerel modül derleyicisi güncel API ile çalışır', () => {
  const req = createRequire(require.resolve('app-builder-lib'));
  assert.equal(req('minimatch').minimatch('main/win_helper.ps1', 'main/*.ps1'), true);
  assert.equal(typeof req('tar').extract, 'function');
  assert.equal(typeof req('tar').create, 'function');
  assert.equal(req('semver').gte(req('semver/package.json').version, '7.8.6'), true);
  const asar = createRequire(req.resolve('@electron/asar'));
  assert.equal(asar('minimatch')('main/win_helper.ps1', 'main/*.ps1'), true);
  const rebuild = createRequire(req.resolve('@electron/rebuild'));
  const gyp = createRequire(rebuild.resolve('node-gyp'));
  assert.equal(typeof gyp('tar').x, 'function');
});

test('Eşzamanlı TXT, Excel ve yedek dışa aktarımları önceki dosyayı ezmez', async () => {
  const h = main();
  const paths = new Map();
  h.disk.promises.writeFile = async (file, content, opt) => {
    assert.equal(opt.flag, 'wx');
    if (paths.has(file)) throw Object.assign(new Error(), { code: 'EEXIST' });
    paths.set(file, content);
  };
  const yaz = h.run('yeniDosya');
  for (const ad of ['Rapor.txt', 'Dosya.xlsx', 'Yedek.json']) {
    const names = await Promise.all([1, 2].map(x => yaz('dir', ad, String(x))));
    assert.equal(new Set(names).size, 2);
    assert.equal(paths.get(require('node:path').join('dir', ad)), '1');
  }
  h.disk.promises.writeFile = async () => { throw Object.assign(new Error('kilitli'), { code: 'EPERM' }); };
  await assert.rejects(yaz('dir', 'rapor.txt', 'x'), /kilitli/);
});
