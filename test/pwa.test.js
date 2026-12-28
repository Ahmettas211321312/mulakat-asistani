// PWA (mobil sürüm) regresyon testleri: build çıktısı, manifest, service worker, localStorage köprüsü, yedek
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { build, pwaHtml, scriptList } = require('../scripts/build-pwa.js');
const YEDEK = require('../renderer/yedek.js');

const ROOT = path.join(__dirname, '..');
const src = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n'); // Windows'ta git CRLF yazabilir
let passed = 0;
let failed = 0;
const queue = [];
const test = (name, fn) => queue.push([name, fn]);
const title = (t) => queue.push([t]);
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'copilot-pwa-'));
const OUT = path.join(tmp, 'dist-pwa');
const result = build({ out: OUT });
const outFile = (f) => fs.readFileSync(path.join(OUT, f), 'utf8').replace(/\r\n/g, '\n');

title('build:pwa çıktısı');
test('renderer dosyaları birebir aynı (çatallama yok) ve index.html\'deki sıra korunur', () => {
  const list = scriptList(src('index.html'));
  assert.ok(list.length >= 12 && list.includes('renderer/app.js') && list.includes('renderer/hazir.js') && list.includes('renderer/yedek.js'));
  list.forEach((f) => assert.ok(fs.readFileSync(path.join(OUT, f)).equals(fs.readFileSync(path.join(ROOT, f))), f));
  const order = [...outFile('index.html').matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]);
  assert.deepStrictEqual(order, ['pwa/kopru.js', ...list, 'pwa/mobil.js']);
  order.forEach((f) => assert.ok(fs.existsSync(path.join(OUT, f)), f));
});
test('CSP: masaüstü satırına yalnızca manifest-src ve senkron için api.github.com eklenir; masaüstü index.html PWA izi taşımaz', () => {
  const csp = (h) => h.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
  assert.strictEqual(csp(outFile('index.html')), `${csp(src('index.html')).replace('wss://api.deepgram.com;', 'wss://api.deepgram.com https://api.github.com;')}; manifest-src 'self'`);
  assert.ok(!/manifest\.webmanifest|serviceWorker|kopru\.js|mobil\.(?:css|js)/.test(src('index.html')));
});
test('viewport-fit=cover, klavye düzeni, koyu tema, dizine eklenmeme; satır içi betik/olay yok', () => {
  const h = outFile('index.html');
  assert.ok(/name="viewport" content="[^"]*viewport-fit=cover[^"]*interactive-widget=resizes-content/.test(h));
  assert.ok(h.includes('name="theme-color" content="#121216"') && h.includes('content="noindex, nofollow, noarchive"'));
  assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/.test(h) && !/\son[a-z]+="/i.test(h));
});
test('yapı bozuksa, satır içi betik varsa ya da çıktı klasörü başka bir klasörse durur', () => {
  const h = src('index.html');
  assert.throws(() => pwaHtml(h.replace("form-action 'none'", ''), '1'), /CSP/);
  assert.throws(() => pwaHtml(h.replace('</body>', '<script>alert(1)</script></body>'), '1'), /satır içi/);
  assert.throws(() => pwaHtml(h.replace('id="listenBtn"', 'id="listenBtn" onclick="x()"'), '1'), /olay/);
  const other = path.join(tmp, 'baska');
  fs.mkdirSync(other);
  fs.writeFileSync(path.join(other, 'onemli.txt'), 'x');
  assert.throws(() => build({ out: other }), /önceki bir PWA/);
  assert.ok(fs.existsSync(path.join(other, 'onemli.txt')));
});
test('tekrar derleme aynı sürümü verir ve eski artıkları temizler; içerik değişince sürüm değişir', () => {
  fs.writeFileSync(path.join(OUT, 'eski.js'), 'x');
  assert.strictEqual(build({ out: OUT }).surum, result.surum);
  assert.ok(!fs.existsSync(path.join(OUT, 'eski.js')));
  const copy = path.join(tmp, 'proje');
  ['index.html', 'package.json', 'renderer', 'pwa'].forEach((f) => fs.cpSync(path.join(ROOT, f), path.join(copy, f), { recursive: true }));
  fs.appendFileSync(path.join(copy, 'renderer', 'hesap.js'), '\n// değişti\n');
  assert.notStrictEqual(build({ root: copy }).surum, result.surum);
  fs.appendFileSync(path.join(copy, 'renderer', 'hesap.js'), `// AIza${'x'.repeat(35)}\n`);
  assert.throws(() => build({ root: copy }), /anahtar/);
});
test('Electron paketi ve npm run dist etkilenmez; yeni bağımlılık yok', () => {
  const pkg = JSON.parse(src('package.json'));
  assert.strictEqual(pkg.scripts['build:pwa'], 'node scripts/build-pwa.js');
  assert.strictEqual(pkg.scripts.dist.includes('electron-builder'), true);
  assert.ok(!pkg.build.files.some((f) => /pwa/.test(f)));
  assert.deepStrictEqual(Object.keys(pkg.dependencies), ['electron-updater', 'exceljs']);
  assert.deepStrictEqual(Object.keys(pkg.devDependencies).sort(), ['electron', 'electron-builder', 'playwright']); // playwright: yalnız npm run test:e2e
  const reqs = [...src('scripts/build-pwa.js').matchAll(/require\('([^']+)'\)/g)].map((m) => m[1]).sort();
  assert.deepStrictEqual(reqs, ['crypto', 'fs', 'path']);
});
test('yeni dosyalarda innerHTML / eval / satır içi olay yok', () => {
  ['pwa/kopru.js', 'pwa/mobil.js', 'pwa/sw.js', 'renderer/yedek.js'].forEach((f) => assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function|setAttribute\('on/.test(src(f)), f));
});

title('manifest');
test('standalone, koyu tema, Türkçe ad; ikonlar yerel ve boyutları doğru', () => {
  const m = JSON.parse(outFile('manifest.webmanifest'));
  assert.strictEqual(m.display, 'standalone');
  assert.strictEqual(m.lang, 'tr');
  assert.ok(/Mülakat Asistanı/.test(m.name));
  assert.strictEqual(m.theme_color, '#121216');
  assert.strictEqual(m.start_url, './');
  assert.ok(m.icons.some((i) => i.purpose === 'maskable'));
  m.icons.forEach((i) => {
    assert.ok(!/^https?:|^\//.test(i.src), i.src);
    const b = fs.readFileSync(path.join(OUT, i.src));
    assert.strictEqual(`${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`, i.sizes);
  });
});

title('service worker');
function loadSw() {
  const handlers = {};
  const added = [];
  const deleted = [];
  const names = ['copilotpro-kabuk-eski', 'baska-uygulama'];
  const cache = { addAll: async (rs) => { rs.forEach((r) => added.push(r)); }, match: async (u) => ({ onbellek: u }) };
  const self = {
    registration: { scope: 'https://ornek.dev/app/' }, location: { origin: 'https://ornek.dev' },
    clients: { claim: async () => {} }, addEventListener: (t, f) => { handlers[t] = f; }
  };
  const ctx = vm.createContext({
    self, URL, Set, Promise,
    Request: class { constructor(u, o) { this.url = u; Object.assign(this, o); } },
    caches: { open: async (n) => { names.push(n); return cache; }, keys: async () => names, delete: async (n) => { deleted.push(n); } },
    fetch: async () => ({ ag: true })
  });
  vm.runInContext(outFile('sw.js'), ctx);
  return { handlers, added, deleted };
}
const swFetch = (h, url, extra = {}) => {
  let resp = null;
  h.fetch({ request: { url, method: 'GET', mode: 'cors', ...extra }, respondWith: (p) => { resp = p; } });
  return resp;
};
test('Gemini, Deepgram ve başka kökenli hiçbir isteğe dokunmaz', () => {
  const { handlers } = loadSw();
  ['https://generativelanguage.googleapis.com/v1beta/models/gemini-helium:streamGenerateContent?alt=sse', 'https://generativelanguage.googleapis.com/v1beta/models',
    'https://api.deepgram.com/v1/listen', 'https://baska.site/renderer/app.js'].forEach((u) => {
    assert.strictEqual(swFetch(handlers, u), null, u);
    assert.strictEqual(swFetch(handlers, u, { method: 'POST' }), null, u);
  });
  assert.strictEqual(swFetch(handlers, 'https://ornek.dev/app/renderer/app.js', { method: 'POST' }), null);
  assert.strictEqual(swFetch(handlers, 'https://ornek.dev/app/baska.json'), null, 'listede olmayan yerel istek de ağa gider');
});
test('kabuk önbellekten gelir; açılış adresi ./ ve index.html aynı kopyayı kullanır', async () => {
  const { handlers } = loadSw();
  assert.strictEqual((await swFetch(handlers, 'https://ornek.dev/app/renderer/tr_muhasebe_2026.js')).onbellek, 'https://ornek.dev/app/renderer/tr_muhasebe_2026.js');
  for (const u of ['https://ornek.dev/app/', 'https://ornek.dev/app/index.html', 'https://ornek.dev/app/?x=1']) {
    assert.strictEqual((await swFetch(handlers, u, { mode: 'navigate' })).onbellek, 'https://ornek.dev/app/');
  }
});
test('önbellek listesi tüm kabuğu kapsar, dış adres içermez; çalışma anında önbelleğe yazma yok', async () => {
  const { handlers, added } = loadSw();
  let p;
  handlers.install({ waitUntil: (x) => { p = x; } });
  await p;
  const urls = added.map((r) => r.url);
  assert.deepStrictEqual(urls.slice().sort(), result.files.filter((f) => f !== 'sw.js').map((f) => (f === 'index.html' ? './' : `./${f}`)).sort());
  assert.ok(added.every((r) => r.cache === 'reload'));
  urls.filter((u) => u !== './').forEach((u) => assert.ok(fs.existsSync(path.join(OUT, u)), u));
  assert.ok(!/cache\.put|\.put\(|googleapis|api\.deepgram/.test(outFile('sw.js')));
  assert.ok(!/__SURUM__|__KABUK__/.test(outFile('sw.js')));
});
test('etkinleşince yalnızca kendi eski önbelleğini siler', async () => {
  const { handlers, deleted } = loadSw();
  let p;
  handlers.activate({ waitUntil: (x) => { p = x; } });
  await p;
  assert.deepStrictEqual(deleted, ['copilotpro-kabuk-eski']);
});

title('PWA köprüsü (!window.electronAPI → localStorage)');
function loadBridge({ preset = {}, seed = {}, fetchImpl, secure = true, gum, onLine = true, quota = false } = {}) {
  const m = new Map(Object.entries(seed));
  const localStorage = {
    get length() { return m.size; }, key: (i) => [...m.keys()][i], getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { if (quota) throw Object.assign(new Error('full'), { name: 'QuotaExceededError' }); m.set(k, String(v)); }, removeItem: (k) => m.delete(k)
  };
  const calls = [];
  const cls = new Set();
  const w = {
    ...preset, localStorage, isSecureContext: secure, calls,
    navigator: { onLine, mediaDevices: gum === null ? undefined : { getUserMedia: gum || (async (c) => c) } },
    fetch: (u, o) => { calls.push([u, o]); return fetchImpl ? fetchImpl(u, o) : Promise.reject(new TypeError('Failed to fetch')); },
    AudioContext: class { constructor() { this.state = 'suspended'; } resume() { this.state = 'running'; return Promise.resolve(); } close() { this.state = 'closed'; return Promise.resolve(); } }
  };
  const document = { documentElement: { classList: cls }, querySelector: () => ({ content: '9.9.9' }), addEventListener() {}, visibilityState: 'visible' };
  vm.runInContext(src('pwa/kopru.js'), vm.createContext({ window: w, document, URL, AbortController, Uint8Array, console: { warn() {}, error() {} }, setTimeout, clearTimeout, Blob }));
  return { w, m, cls };
}
test('Electron köprüsü varsa hiçbir şeye dokunmaz', () => {
  const real = { send() {} };
  assert.strictEqual(loadBridge({ preset: { copilot: real } }).w.copilot, real);
  assert.strictEqual(loadBridge({ preset: { electronAPI: {} } }).w.copilot, undefined);
});
test('ayarlar, anahtarlar, profiller, düzeltmeler localStorage\'a yazılır, yeniden açılışta aynen okunur; ağ çağrısı yok', () => {
  const { w, m, cls } = loadBridge();
  const data = { gmKey: 'gm', dgKey: 'dg', cvText: 'CV ğüş', jdProfiles: { 'Deli Deli': 'JD' }, answerEdits: [{ q: 'a', a: 'b' }], provaHistory: [{ id: 'x', score: 80 }] };
  w.copilot.send('db-merge', data);
  w.copilot.send('db-set', 'teleprompter', false);
  w.copilot.send('db-set', 'gmKeyEnc', 'x');
  assert.ok(![...m.keys()].some((k) => /Enc$/.test(k)));
  const again = loadBridge({ seed: Object.fromEntries(m) }).w.copilot.loadDbSync();
  Object.entries({ ...data, teleprompter: false }).forEach(([k, v]) => assert.strictEqual(JSON.stringify(again[k]), JSON.stringify(v), k));
  assert.strictEqual(w.calls.length, 0);
  assert.ok(cls.has('pwa'));
  w.copilot.send('db-set', 'cvText', undefined);
  assert.ok(!m.has('copilotpro:cvText'));
});
test('ses kaynağı hep mikrofon; bozuk kayıt diğerlerini etkilemez, başka uygulamanın kaydı okunmaz', () => {
  const db = loadBridge({ seed: { 'copilotpro:audioSource': '"both"', 'copilotpro:cvText': '{bozuk', 'copilotpro:jdText': '"ilan"', baska: '"x"' } }).w.copilot.loadDbSync();
  assert.strictEqual(db.audioSource, 'mic');
  assert.strictEqual(db.jdText, 'ilan');
  assert.ok(!('cvText' in db) && !('baska' in db));
});
test('depolama dolarsa çökmez, Türkçe uyarı verir', async () => {
  const { w } = loadBridge({ quota: true });
  const msgs = [];
  w.copilot.on('pwa-uyari', (x) => msgs.push(x));
  w.copilot.send('db-set', 'cvText', 'x');
  w.copilot.send('db-set', 'jdText', 'y');
  await tick(350);
  assert.strictEqual(msgs.length, 1);
  assert.ok(/depolama alanı doldu/.test(msgs[0]));
});
test('Gemini isteği doğrudan ağa, önbelleksiz gider ve akış olaylarına çevrilir; başka adrese izin yok', async () => {
  const enc = new TextEncoder();
  const { w } = loadBridge({ fetchImpl: async () => new Response(new ReadableStream({ start(c) { c.enqueue(enc.encode('a')); c.enqueue(enc.encode('b')); c.close(); } }), { status: 200 }) });
  const ev = [];
  w.copilot.on('llm-event', (id, x) => ev.push([id, x.t, x.name]));
  w.copilot.send('llm-start', 1, { url: 'https://generativelanguage.googleapis.com/v1beta/models/m:streamGenerateContent', headers: { 'x-goog-api-key': 'k', Cookie: 'x' }, body: '{}' });
  w.copilot.send('llm-start', 2, { url: 'https://kotu.site/v1beta/models/m', body: '{}' });
  w.copilot.send('llm-start', 3, { url: 'https://generativelanguage.googleapis.com/baska', method: 'GET' });
  await tick(20);
  assert.deepStrictEqual(ev.filter((e) => e[0] === 1).map((e) => e[1]), ['head', 'data', 'data', 'end']);
  assert.deepStrictEqual(ev.filter((e) => e[0] !== 1).map((e) => e[1]), ['error', 'error']);
  assert.strictEqual(w.calls.length, 1);
  assert.strictEqual(w.calls[0][1].cache, 'no-store');
  assert.deepStrictEqual(Object.keys(w.calls[0][1].headers), ['x-goog-api-key']);
});
test('iptal AbortError verir; internet yoksa mesaj Türkçe', async () => {
  const a = loadBridge({ fetchImpl: (u, o) => new Promise((_, rej) => o.signal.addEventListener('abort', () => rej(Object.assign(new Error('x'), { name: 'AbortError' })))) }).w;
  const ev = [];
  a.copilot.on('llm-event', (id, x) => ev.push(x));
  const url = 'https://generativelanguage.googleapis.com/v1beta/models/m:generateContent';
  a.copilot.send('llm-start', 1, { url, body: '{}' });
  a.copilot.send('llm-abort', 1);
  const b = loadBridge({ onLine: false }).w;
  b.copilot.on('llm-event', (id, x) => ev.push(x));
  b.copilot.send('llm-start', 1, { url, body: '{}' });
  await tick(20);
  assert.strictEqual(ev[0].name, 'AbortError');
  assert.strictEqual(ev[1].message, 'İnternet bağlantısı yok.');
});
test('site çekme "Mobilde ilanı JD kutusuna yapıştırın" der; güncelleyici ve ekran yakalama kapalı', async () => {
  const { copilot } = loadBridge().w;
  const r = await copilot.invoke('web-fetch', { url: 'https://x.com', kind: 'jd' });
  assert.ok(!r.ok && /Mobilde ilanı JD kutusuna yapıştırın/.test(r.message));
  assert.strictEqual((await copilot.invoke('update-status')).status, 'off');
  await assert.rejects(() => copilot.invoke('capture-screen'), /bilgisayar sürümünde/);
});
test('mikrofon: dokunuşta uyanan bağlam bir kez devredilir; kısıt desteklenmezse {audio:true}; hatalar Türkçe', async () => {
  const asked = [];
  const { copilot } = loadBridge({ gum: async (c) => { asked.push(c); if (asked.length === 1) throw Object.assign(new Error(), { name: 'OverconstrainedError' }); return 'akis'; } }).w;
  const ctx = copilot.wakeAudio();
  assert.strictEqual(ctx.state, 'running');
  assert.strictEqual(copilot.takeAudioContext(), ctx);
  assert.strictEqual(copilot.takeAudioContext(), null);
  assert.strictEqual(await copilot.getMicStream(), 'akis');
  assert.strictEqual(JSON.stringify(asked[1]), '{"audio":true}');
  const msg = async (o) => { const c = loadBridge(o).w.copilot; try { await c.getMicStream(); } catch (e) { return c.audioErrorMessage(e); } return ''; };
  assert.ok(/https/.test(await msg({ secure: false })));
  assert.ok(/Android Chrome/.test(await msg({ gum: null })));
  assert.ok(/izni verilmedi/.test(await msg({ gum: async () => { throw Object.assign(new Error(), { name: 'NotAllowedError' }); } })));
  assert.ok(/başka bir uygulamada/.test(await msg({ gum: async () => { throw Object.assign(new Error(), { name: 'NotReadableError' }); } })));
});
test('Bozuk şirket kaydında sağlam tek parça geri alınır ve doğrulanana kadar saklanır', () => {
  for (const bozuk of ['2.xyz|{', '2.xyz|null', '2.xyz|[]', '{"sira":0}']) {
    const eski = JSON.stringify({ A: { sira: 7 }, B: { sira: 8 } });
    const { w, m } = loadBridge({ seed: { 'copilotpro:masraf': eski, 'copilotpro:masraf:A': bozuk, 'copilotpro:masraf:B': '2.x|{"sira":9}' } });
    const a = w.copilot;
    assert.strictEqual(a.loadDbSync().masraf.A.sira, 7);
    assert.strictEqual(a.loadDbSync().masraf.B.sira, 9);
    assert.strictEqual(m.get('copilotpro:masraf:A'), bozuk);
    assert.strictEqual(JSON.parse(m.get('copilotpro:masraf')).A.sira, 7);
    a.send('db-set', 'masraf', { A: { sira: 10 }, B: { sira: 9 } });
    assert.strictEqual(a.loadDbSync().masraf.A.sira, 10);
    assert.ok(!m.has('copilotpro:masraf'));
  }
});
test('PWA doğrudan şirket alt anahtarına ve nesne prototipine yazmaz', () => {
  const { w, m } = loadBridge({ seed: { 'copilotpro:__proto__': '{"kabul":true}', 'copilotpro:gmKeyEnc': '"eski"' } });
  const db = w.copilot.loadDbSync();
  assert.strictEqual(db.kabul, undefined);
  assert.strictEqual(db.gmKeyEnc, undefined);
  w.copilot.send('db-set', 'masraf:A', { sira: 1 });
  assert.ok(!m.has('copilotpro:masraf:A'));
});
test('PWA Gemini bağlantısı özel port, kimlik bilgisi ve yönlendirmeye kapalıdır', async () => {
  const { w } = loadBridge({ fetchImpl: async () => new Response('ok') });
  const host = 'generativelanguage.googleapis.com';
  for (const [i, u] of [host + ':8443', 'ad@' + host, host].entries()) {
    w.copilot.send('llm-start', i, { url: 'https://' + u + '/v1beta/models/m:generateContent' });
  }
  await tick(10);
  assert.strictEqual(w.calls.length, 1);
  assert.strictEqual(w.calls[0][1].redirect, 'error');
});
test('masraf şirket şirket saklanır: eski tek kayıt taşınır, iki sekme birbirinin şirketini ezmez, aynı şirkette eski kopya reddedilir', async () => {
  const eski = { A: { sira: 1 }, B: { sira: 1 } };
  const bir = loadBridge({ seed: { 'copilotpro:masraf': JSON.stringify(eski), 'copilotpro:cvText': '"cv"' } });
  assert.strictEqual(JSON.stringify(bir.w.copilot.loadDbSync().masraf), JSON.stringify(eski));
  assert.ok(!bir.m.has('copilotpro:masraf') && bir.m.has('copilotpro:masraf:A') && bir.m.has('copilotpro:masraf:B'));
  const iki = loadBridge();
  iki.w.localStorage = bir.w.localStorage; // aynı depo, ikinci sekme
  const oku = () => { const c = loadBridge(); c.w.localStorage = bir.w.localStorage; const d = c.w.copilot.loadDbSync(); assert.ok(!Object.keys(d).some((k) => k.startsWith('masraf:'))); return JSON.parse(JSON.stringify(d.masraf)); };
  iki.w.copilot.loadDbSync();
  bir.w.copilot.send('db-set', 'masraf', { ...eski, A: { sira: 2 } });
  iki.w.copilot.send('db-set', 'masraf', { ...eski, B: { sira: 5 } });
  assert.deepStrictEqual(oku(), { A: { sira: 2 }, B: { sira: 5 } });
  const uyari = []; iki.w.copilot.on('pwa-uyari', (x) => uyari.push(x));
  iki.w.copilot.send('db-set', 'masraf', { A: { sira: 9 }, B: { sira: 6 } });
  const d = await iki.w.copilot.invoke('db-flush');
  assert.ok(d.writeFailed && [...d.failed].join() === 'masraf' && /A şirketinin masraf kaydı başka bir sekmede değişmiş/.test(d.neden.masraf) && uyari.length === 1);
  assert.deepStrictEqual(oku(), { A: { sira: 2 }, B: { sira: 5 } }, 'çakışmada hiçbir şirket yarım yazılmaz');
  iki.w.copilot.send('db-set', 'masraf', { ...eski, B: { sira: 5 } }); // geri alma: değişen yok
  assert.strictEqual((await iki.w.copilot.invoke('db-flush')).writeFailed, false);
  bir.w.copilot.send('db-set', 'masraf', { B: { sira: 1 } }); // A silindi
  assert.deepStrictEqual(oku(), { B: { sira: 5 } });
});
test('masraf yazımında yer yetmezse hiçbir şirket yarım yazılmaz ve hata bildirilir', async () => {
  const { w, m } = loadBridge(); w.copilot.loadDbSync(); w.copilot.send('db-set', 'masraf', { A: { x: 1 }, B: { x: 1 } }); const once = JSON.stringify([...m]);
  const asil = w.localStorage.setItem; w.localStorage.setItem = (k, v) => { if (v.length > 60) throw Object.assign(new Error('full'), { name: 'QuotaExceededError' }); asil(k, v); };
  w.copilot.send('db-set', 'masraf', { A: { x: 2 }, B: { x: 'y'.repeat(80) } });
  assert.strictEqual(JSON.stringify([...m]), once); assert.ok((await w.copilot.invoke('db-flush')).failed.includes('masraf'));
});

title('Yedek dışa/içe aktarma');
const FULL = {
  gmKey: 'AIzaTestAnahtar123', dgKey: 'dgTestAnahtar123', cvText: 'CV', starStories: 'Hikâye', lastCompany: 'Deli Deli', jdProfiles: { 'Deli Deli': 'JD' },
  companyProfiles: { 'Deli Deli': { companyInfo: 'bilgi' } }, companyHistories: { 'Deli Deli': [{ q: 's', a: 'c', ts: 5 }] },
  answerEdits: [{ id: 'e1', q: 'KDV?', a: 'düzeltilmiş', ts: 10 }], provaHistory: [{ id: 'p', score: 90, ts: 1 }], windowOpacity: 0.5, audioSource: 'both', techBank: {}
};
test('varsayılan: anahtar dosyaya girmez; kutu işaretliyse girer; cihaza özel ayarlar hiç girmez', () => {
  const plain = YEDEK.create(FULL);
  assert.ok(!plain.includes('AIzaTest') && !plain.includes('dgTest') && JSON.parse(plain).anahtarDahil === false);
  const withKeys = JSON.parse(YEDEK.create(FULL, { includeKeys: true }));
  assert.strictEqual(withKeys.veri.gmKey, FULL.gmKey);
  assert.strictEqual(withKeys.anahtarDahil, true);
  ['windowOpacity', 'audioSource', 'techBank'].forEach((k) => assert.ok(!(k in withKeys.veri), k));
  const box = src('index.html').match(/<input id="yedekKeysChk"[^>]*>/)[0];
  assert.ok(!/checked/.test(box), 'kutu varsayılan olarak boş');
});
test('bilgisayar → telefon turu: tüm veriler aynen gelir', () => {
  const y = YEDEK.parse(`\uFEFF${YEDEK.create(FULL, { includeKeys: true })}`);
  const got = YEDEK.mergeInto({}, y.veri);
  ['gmKey', 'dgKey', 'cvText', 'starStories', 'lastCompany', 'jdProfiles', 'companyProfiles', 'companyHistories', 'answerEdits', 'provaHistory'].forEach((k) => assert.deepStrictEqual(got[k], FULL[k], k));
  assert.ok(/1 şirket profili/.test(YEDEK.summary(y.veri)) && /Gemini \+ Deepgram/.test(YEDEK.summary(y.veri)));
});
test('içe aktarma silmez: diğer şirketler kalır, boş metin/eksik anahtar mevcut değeri ezmez, en yeni düzeltme kalır', () => {
  const cur = { gmKey: 'mevcutanahtar', cvText: 'Telefondaki CV', jdProfiles: { PwC: 'p' }, companyHistories: { 'Deli Deli': [{ q: 'telefon', a: 'x', ts: 9 }] },
    answerEdits: [{ id: 'e2', q: 'KDV?', a: 'telefonda daha yeni', ts: 20 }, { id: 'e3', q: 'Stopaj?', a: 'x', ts: 2 }] };
  const y = YEDEK.parse(YEDEK.create({ ...FULL, cvText: '' }));
  const p = YEDEK.mergeInto(cur, y.veri);
  assert.ok(!('gmKey' in p) && !('cvText' in p));
  assert.deepStrictEqual(Object.keys(p.jdProfiles).sort(), ['Deli Deli', 'PwC']);
  assert.deepStrictEqual(p.companyHistories['Deli Deli'].map((x) => x.q), ['s', 'telefon']);
  assert.deepStrictEqual(p.answerEdits.map((x) => x.id), ['e2', 'e3']);
});
test('bozuk / yabancı / zararlı dosya reddedilir ya da ayıklanır', () => {
  ['', '{', '[]', '{"a":1}', '{"uygulama":"CopilotPRO","tur":"yedek","veri":{}}'].forEach((s) => assert.throws(() => YEDEK.parse(s)));
  assert.throws(() => YEDEK.parse('{"uygulama":"CopilotPRO","tur":"yedek","bicim":2,"veri":{"cvText":"x"}}'), /yeni bir sürüm/);
  const y = YEDEK.parse('{"uygulama":"CopilotPRO","tur":"yedek","bicim":1,"veri":{"cvText":"x","gmKey":"boşluk var","jdProfiles":{"__proto__":"k","A":"b","C":5},"speechLang":"xx","bilinmeyen":1,"answerEdits":[1,{"q":"a"}]}}');
  assert.deepStrictEqual(y.veri, { cvText: 'x', jdProfiles: { A: 'b' }, answerEdits: [] });
  assert.strictEqual({}.k, undefined);
});
test('sınırlar uygulamanınkiyle aynı (geçmiş 40, düzeltme 300, prova 100)', () => {
  assert.ok(src('renderer/app.js').includes('const MAX_HISTORY = 40;') && src('renderer/duzeltme.js').includes('const MAX_ITEMS = 300;') && src('renderer/ozellikler.js').includes('const PROVA_HISTORY_MAX = 100;'));
  const many = (n) => Array.from({ length: n }, (_, i) => ({ id: `i${i}`, q: `q${i}`, a: 'a', score: 1, ts: i + 1 }));
  const p = YEDEK.mergeInto({}, { answerEdits: many(400), provaHistory: many(400), companyHistories: { A: many(400) } });
  assert.deepStrictEqual([p.answerEdits.length, p.provaHistory.length, p.companyHistories.A.length], [300, 100, 40]);
  assert.strictEqual(p.answerEdits[0].id, 'i399');
  assert.strictEqual(p.provaHistory[99].id, 'i399');
});
test('masaüstü: export-backup kanalı beyaz listede, içerik doğrulanır', () => {
  assert.ok(/INVOKE = new Set\(\[[^\]]*'export-backup'/.test(src('preload.js')) && /SEND = new Set\(\[[^\]]*'reload-app'/.test(src('preload.js')));
  assert.ok(/safeOn\('reload-app'[^\n]*webContents\.reload\(\)/.test(src('index.js')) && src('renderer/yedek.js').includes("bridge.send('reload-app')"), 'içe aktarma sonrası ekran eski veriyle kalmasın');
  const h = src('index.js').split("safeHandle('export-backup'")[1].split('\n});')[0];
  assert.ok(/uygulama !== 'CopilotPRO'/.test(h) && /getPath\('desktop'\)/.test(h));
});

title('Mobil arayüz');
test('mobil CSS: 768px kırılımı, 44px dokunma hedefi, güvenli alan, dvh; masaüstü index.html\'e sızmaz', () => {
  const css = src('pwa/mobil.css');
  ['@media (max-width: 768px)', 'min-height: 44px', 'env(safe-area-inset-bottom)', '100dvh', 'overscroll-behavior: none'].forEach((s) => assert.ok(css.includes(s), s));
  assert.ok(!src('index.html').includes('max-width: 768px'));
});
test('masaüstüne özel öğeler gizlenir; sağ tık menüsü PWA\'da bağlanmaz; app.js kancaları yalnızca köprüde varsa çalışır', () => {
  const m = src('pwa/mobil.js');
  ['screenBtn', 'camBtn', 'protectBtn', 'hideBtn', 'quitAppBtn', 'opacitySlider', 'updateInstallBtn', 'audioSource'].forEach((id) => assert.ok(m.includes(`'${id}'`), id));
  assert.ok(src('renderer/ozellikler.js').includes('window.copilot && !window.copilot.mobil && typeof window.copilot.send'));
  const app = src('renderer/app.js');
  ['takeAudioContext', 'getMicStream', 'audioErrorMessage'].forEach((f) => assert.ok(app.includes(`typeof bridge.${f} === 'function'`), f));
  assert.ok(!/mobil|getMicStream|takeAudioContext/.test(src('preload.js')), 'masaüstü köprüsünde bu kancalar yok');
});

(async () => {
  for (const [name, fn] of queue) {
    if (!fn) { console.log(`\n${name}`); continue; }
    try { await fn(); passed++; console.log(`  ✓ ${name}`); } catch (err) { failed++; console.log(`  ✗ ${name}\n    ${err && err.stack}`); }
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`\n${passed} geçti, ${failed} başarısız`);
  process.exit(failed ? 1 : 0);
})();
