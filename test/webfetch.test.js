// "Bilgileri Çek / İlanı Çek" — iki aşamalı site çekme (fetch → gizli pencere), duvar tespiti, meta/JSON-LD, SSRF
// Ağ ve Electron gerektirmez: index.js'teki fonksiyonlar kaynaktan çıkarılıp sahte pencere/oturumla çalıştırılır.
// Çalıştır: node test/webfetch.test.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const W = require('../webtext');

const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'index.js'), 'utf8').replace(/\r\n/g, '\n'); // Windows'ta git CRLF yazabilir
let passed = 0;
let failed = 0;
const queue = [];
function test(name, fn) { queue.push([name, fn]); }

function extractFn(source, fnName) {
  let start = source.indexOf(`async function ${fnName}(`);
  if (start === -1) start = source.indexOf(`function ${fnName}(`);
  assert.ok(start !== -1, `Fonksiyon bulunamadı: ${fnName}`);
  const bodyStart = source.indexOf(') {\n', start) + 2;
  let depth = 0;
  for (let i = bodyStart; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}' && --depth === 0) return source.slice(start, i + 1);
  }
  throw new Error(`Fonksiyon gövdesi kapanmadı: ${fnName}`);
}
const constLine = (name) => {
  const m = name === 'RENDER_GRAB_JS' ? mainSrc.match(/const RENDER_GRAB_JS = `[\s\S]*?`;\n/) : mainSrc.match(new RegExp(`const ${name} = [\\s\\S]*?;\\n`));
  assert.ok(m, name);
  return m[0];
};

// Wix benzeri sunucu HTML'i: içerik var; betiklerde "recaptcha", "captcha", "Log In" geçiyor (eski sürüm bunu duvar sanıyordu)
const WIX_HTML = `<!DOCTYPE html><html><head><title>Deli-Deli | Sandviç</title>
<meta name="generator" content="Wix.com Website Builder">
<meta name="description" content="İstanbul, Bursa ve Ankara'da deli sandviç şubeleri.">
<meta property="og:description" content="Délifrance dünya şampiyonu şefin sandviçleri.">
<script type="application/ld+json">{"@context":"https://schema.org","@type":"Restaurant","name":"Deli-Deli","description":"Taze ekmek ve şarküteri ile sandviç zinciri."}</script>
<script>window.viewerModel={"siteFeatures":["recaptcha","captcha","login"],"labels":{"login":"Log In","signup":"Giriş yapın"}}</script>
</head><body><header><a href="/giris">Giriş yapın</a></header><main>
<h1>Öne çıkan sandviçler</h1><p>Pastırmalı, kaşarlı ve köz biberli imza sandviçimiz taze ekşi maya ekmekle hazırlanır.</p>
<p>Şubelerimiz: Nişantaşı, Moda, Bebek, Levent, Ataşehir, Bağdat Caddesi, Karaköy, Etiler; Bursa High Garden; Ankara Ayrancı yakında.</p>
<p>Şefimiz Délifrance Dünya Sandviç Şampiyonası'nda birinci olan ilk Türk şeftir.</p></main>
<form><div class="g-recaptcha" data-sitekey="x"></div></form></body></html>`;
const SPA_SHELL = '<!DOCTYPE html><html><head><title>App</title></head><body><div id="root"></div><script src="/static/js/main.js"></script></body></html>';
const CF_HTML = '<!DOCTYPE html><html><head><title>Just a moment...</title></head><body><div id="challenge-running">Checking your browser before accessing.</div><script src="/cdn-cgi/challenge-platform/h/b/orchestrate/jsch/v1"></script></body></html>';
const LONG_TEXT = 'Deli-Deli sandviç zinciri. '.repeat(60);

console.log('\n1. aşama: duvar tespiti (yanlış alarm yok) ve meta / og / JSON-LD ayıklama');
test('Wix/Shopify sayfası: betikteki recaptcha/captcha/Log In ve menüdeki "Giriş yapın" duvar SAYILMAZ (deli-deli.co hatası)', () => {
  const parsed = W.htmlToText(WIX_HTML);
  const text = [parsed.description, parsed.text].filter(Boolean).join('\n');
  assert.ok(text.length > 300 && text.length < 2500, `metin ${text.length}`);
  assert.strictEqual(W.detectWall(200, WIX_HTML, text, 'https://www.deli-deli.co/'), false);
});
test('Gerçek duvarlar hâlâ yakalanır: Cloudflare meydan okuma, 403/429, LinkedIn authwall, yalnız giriş formu', () => {
  assert.strictEqual(W.detectWall(200, CF_HTML, 'Checking your browser before accessing.', 'https://www.kariyer.net/is-ilani/x'), true);
  assert.strictEqual(W.detectWall(403, '<html></html>', '', 'https://x.com/'), true);
  assert.strictEqual(W.detectWall(429, '', LONG_TEXT, 'https://x.com/'), true);
  assert.strictEqual(W.detectWall(200, '<title>LinkedIn</title>', 'Join LinkedIn to see this job', 'https://www.linkedin.com/jobs/view/1'), true);
  assert.strictEqual(W.detectWall(200, '', 'x', 'https://www.linkedin.com/authwall?trk=1'), true);
  assert.strictEqual(W.detectWall(200, '<form>', 'Kariyer.net Üye girişi yap E-posta Şifre', 'https://www.kariyer.net/'), true);
  assert.strictEqual(W.detectWall(200, '<title>Access Denied</title>', 'Access Denied. Reference #18', 'https://x.com/'), true);
  // uzun gerçek içerikte geçen "giriş yapın" duvar değildir
  assert.strictEqual(W.detectWall(200, '<a>Giriş yapın</a>', LONG_TEXT + ' Giriş yapın', 'https://x.com/'), false);
});
test('meta description + og:description + twitter:description birlikte (tekrarsız); JSON-LD Restaurant/WebSite açıklaması', () => {
  const html = '<meta name="description" content="A açıklama"><meta property="og:description" content="B og"><meta name="twitter:description" content="A açıklama">';
  assert.strictEqual(W.htmlToText(html).description, 'A açıklama\nB og');
  const ld = W.extractLdJson(WIX_HTML);
  assert.ok(ld.org.includes('Taze ekmek ve şarküteri'), ld.org);
  const site = W.extractLdJson('<script type="application/ld+json">{"@graph":[{"@type":"WebSite","name":"X","description":"Kurumsal site açıklaması"}]}</script>');
  assert.ok(site.org.includes('Kurumsal site açıklaması'));
  // JobPosting önceliği değişmedi
  assert.ok(W.extractLdJson('<script type="application/ld+json">{"@type":"JobPosting","title":"Muhasebe Uzmanı","description":"SAP"}</script>').job.includes('Muhasebe Uzmanı'));
});

console.log('\n2. aşama kararı: ne zaman gizli pencere, hangisi kazanır');
test('needsRender: 403/503, sayfa yok, duvar, kısa metin → evet; JSON-LD ilan ya da uzun metin → hayır; 404 → hayır', () => {
  assert.strictEqual(W.needsRender({ status: 403, text: LONG_TEXT, walled: true }), true);
  assert.strictEqual(W.needsRender({ status: 503, text: LONG_TEXT }), true);
  assert.strictEqual(W.needsRender({ hasPage: false }), true);
  assert.strictEqual(W.needsRender({ status: 200, text: 'App' }), true);
  assert.strictEqual(W.needsRender({ status: 200, text: LONG_TEXT }), false);
  assert.strictEqual(W.needsRender({ status: 200, text: '', ldJob: 'Muhasebe Uzmanı ilanı' }), false);
  assert.strictEqual(W.needsRender({ status: 404, text: LONG_TEXT }), false);
});
test('preferRendered: ilk aşama duvarlıysa duvarsız render kazanır; render duvarlı/kısa ise ilk aşama korunur', () => {
  assert.strictEqual(W.preferRendered({ text: LONG_TEXT, walled: true }, { text: 'x'.repeat(400), walled: false }), true);
  assert.strictEqual(W.preferRendered({ text: 'App', walled: false }, { text: 'x'.repeat(900), walled: false }), true);
  assert.strictEqual(W.preferRendered({ text: LONG_TEXT, walled: false }, { text: 'x'.repeat(300), walled: false }), false);
  assert.strictEqual(W.preferRendered({ text: '', walled: true }, { text: 'Just a moment...'.repeat(20), walled: true }), false);
  assert.strictEqual(W.preferRendered({ text: '', walled: true }, { text: 'kısa', walled: false }), false);
});

// fetchReadable + webFetch: index.js kaynağından, sahte fetchPage / renderOffscreen ile
function pipeline({ page, render, about = null }) {
  const calls = { render: [], fetch: [] };
  const code = [constLine('WALL_MESSAGE'), extractFn(mainSrc, 'fetchReadable'), extractFn(mainSrc, 'webFetch'), 'return { fetchReadable, webFetch };'].join('\n');
  // eslint-disable-next-line no-new-func
  const api = new Function('webtext', 'fetchPage', 'renderOffscreen', code)(W,
    async (u) => {
      calls.fetch.push(u);
      if (calls.fetch.length > 1) { if (!about) throw new Error('yok'); return about; }
      if (page instanceof Error) throw page;
      return page;
    },
    async (u, ms) => { calls.render.push([u, ms]); return render || { text: '', desc: '', ld: '', url: u, title: '' }; });
  return { api, calls };
}
test('403 dönen site → gizli pencere (8 sn) devreye girer, render metni kullanılır, uyarı YOK', async () => {
  const { api, calls } = pipeline({ page: { status: 403, url: 'https://www.deli-deli.co/', html: '<html><body>Forbidden</body></html>' },
    render: { text: LONG_TEXT, desc: 'İstanbul sandviç şubeleri', ld: '', url: 'https://www.deli-deli.co/', title: 'Deli-Deli' } });
  const r = await api.webFetch({ url: 'https://www.deli-deli.co/', kind: 'company' });
  assert.deepStrictEqual(calls.render.map((x) => x[1]), [8000]);
  assert.strictEqual(r.ok, true, r.message);
  assert.ok(r.text.includes('Deli-Deli sandviç zinciri') && r.text.includes('İstanbul sandviç şubeleri'));
});
test('Boş HTML (SPA/React kabuğu) → gizli pencere; JS sonrası metin ve JSON-LD alınır', async () => {
  const { api, calls } = pipeline({ page: { status: 200, url: 'https://spa.example.com/', html: SPA_SHELL },
    render: { text: LONG_TEXT, desc: '', ld: '{"@type":"Organization","name":"SPA A.Ş.","description":"Yazılım şirketi"}', url: 'https://spa.example.com/', title: 'SPA' } });
  const r = await api.webFetch({ url: 'https://spa.example.com/', kind: 'company' });
  assert.strictEqual(calls.render.length, 1);
  assert.ok(r.ok && r.text.includes('Yazılım şirketi'), r.message);
});
test('Wix sunucu HTML\'i (deli-deli.co senaryosu): duvar sanılmaz; metin kısa olduğundan render denenir ama ilk aşama metni de kullanılabilir', async () => {
  const { api } = pipeline({ page: { status: 200, url: 'https://www.deli-deli.co/', html: WIX_HTML }, render: null });
  const r = await api.webFetch({ url: 'https://www.deli-deli.co/', kind: 'company' });
  assert.strictEqual(r.ok, true, r.message);
  assert.ok(r.text.includes('Délifrance') && r.text.includes('Taze ekmek'), r.text);
});
test('Uzun normal sayfa → gizli pencere AÇILMAZ (hızlı yol)', async () => {
  const html = `<html><head><title>Şirket</title></head><body><main><p>${LONG_TEXT}</p></main></body></html>`;
  const { api, calls } = pipeline({ page: { status: 200, url: 'https://sirket.com.tr/', html } });
  const r = await api.webFetch({ url: 'https://sirket.com.tr/', kind: 'company' });
  assert.ok(r.ok);
  assert.strictEqual(calls.render.length, 0);
});
test('Gizli pencereye rağmen Cloudflare / giriş duvarı sürerse mevcut Türkçe uyarı gösterilir', async () => {
  const { api, calls } = pipeline({ page: { status: 403, url: 'https://www.kariyer.net/is-ilani/x', html: CF_HTML },
    render: { text: 'Just a moment... Checking your browser before accessing.', desc: '', ld: '', url: 'https://www.kariyer.net/is-ilani/x', title: 'Just a moment...' } });
  const r = await api.webFetch({ url: 'https://www.kariyer.net/is-ilani/x', kind: 'jd' });
  assert.strictEqual(calls.render.length, 1);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.blocked, true);
  assert.strictEqual(r.message, 'Site giriş/bot korumalı; metin alınamadı. İlan/şirket metnini ilgili kutuya yapıştırabilirsin.');
  const li = pipeline({ page: { status: 200, url: 'https://www.linkedin.com/authwall?trk=1', html: '<title>Sign in</title>' }, render: { text: '', url: 'https://www.linkedin.com/authwall' } });
  const r2 = await li.api.webFetch({ url: 'https://www.linkedin.com/jobs/view/1', kind: 'jd' });
  assert.ok(r2.blocked && /bot korumalı/.test(r2.message));
});
test('İlk aşama ağ hatası verirse de gizli pencere denenir; yerel/özel URL hiç istenmez', async () => {
  const { api, calls } = pipeline({ page: new Error('ECONNRESET'), render: { text: LONG_TEXT, url: 'https://x.com.tr/' } });
  assert.ok((await api.webFetch({ url: 'https://x.com.tr/', kind: 'company' })).ok);
  assert.strictEqual(calls.render.length, 1);
  for (const bad of ['http://127.0.0.1/', 'http://192.168.1.1/admin', 'http://169.254.169.254/latest/meta-data', 'file:///C:/Windows/win.ini', 'http://localhost:3000', 'http://[::1]/', 'http://2130706433/']) {
    const p = pipeline({ page: { status: 200, html: '' } });
    const r = await p.api.webFetch({ url: bad, kind: 'company' });
    assert.strictEqual(r.ok, false, bad);
    assert.strictEqual(p.calls.fetch.length + p.calls.render.length, 0, bad);
  }
});

console.log('\nGizli pencere: izolasyon, zaman aşımı, SSRF ve sızıntısız kapanış (sahte BrowserWindow)');
function offscreenHarness(script) {
  const wins = [];
  class FakeWin {
    constructor(opts) {
      this.opts = opts; this.handlers = {}; this.destroyed = false; this.loaded = null;
      const self = this;
      this.webContents = {
        setAudioMuted() {}, setWindowOpenHandler(fn) { self.openHandler = fn; },
        on(ev, fn) { self.handlers[ev] = fn; },
        executeJavaScript: async () => { if (script.throwJs) throw new Error('js'); return script.grab ? script.grab(self) : { text: '' }; }
      };
      wins.push(this);
    }
    isDestroyed() { return this.destroyed; }
    destroy() { this.destroyed = true; }
    async loadURL(u, o) { this.loaded = [u, o]; if (script.onLoad) setTimeout(() => script.onLoad(this), 1); }
  }
  const fast = (fn, ms) => setTimeout(fn, Math.max(1, Math.round(ms / 100)));
  const sessions = [];
  const code = [constLine('FETCH_PARTITION'), constLine('BROWSER_UA'), constLine('RENDER_GRAB_JS'), extractFn(mainSrc, 'renderOffscreen'), 'return renderOffscreen;'].join('\n');
  // eslint-disable-next-line no-new-func
  const render = new Function('webtext', 'BrowserWindow', 'getFetchSession', 'sleep', 'setTimeout', 'process', code)(
    W, FakeWin, () => { sessions.push(1); return {}; }, (ms) => new Promise((r) => setTimeout(r, Math.max(1, Math.round(ms / 100)))), fast, process);
  return { render, wins, sessions };
}
test('Yüklendi → kısa bekleme → innerText + meta okunur; pencere izole (show:false, sandbox, contextIsolation, nodeIntegration:false) ve destroy edilir', async () => {
  const h = offscreenHarness({ onLoad: (w) => w.handlers['did-finish-load'](), grab: () => ({ text: LONG_TEXT, desc: 'Meta açıklama', ld: '', url: 'https://www.deli-deli.co/', title: 'Deli' }) });
  const r = await h.render('https://www.deli-deli.co/', 8000);
  assert.ok(r.text.startsWith('Deli-Deli') && r.desc === 'Meta açıklama');
  const w = h.wins[0];
  const wp = w.opts.webPreferences;
  assert.deepStrictEqual([w.opts.show, wp.sandbox, wp.contextIsolation, wp.nodeIntegration, wp.webviewTag], [false, true, true, false, false]);
  assert.ok(!/^persist:/.test(wp.partition), 'geçici (kalıcı olmayan) oturum');
  assert.strictEqual(w.destroyed, true);
  assert.strictEqual(h.sessions.length, 1, 'SSRF filtreli oturum hazırlanır');
  assert.deepStrictEqual(w.openHandler(), { action: 'deny' });
  assert.ok(/tr-TR,tr;q=0\.9,en;q=0\.8/.test(w.loaded[1].extraHeaders));
});
test('Yerel ağa yönlendirme / gezinme → engellenir, boş sonuç, pencere destroy', async () => {
  for (const ev of ['will-redirect', 'will-navigate']) {
    let prevented = false;
    const h = offscreenHarness({ onLoad: (w) => w.handlers[ev]({ preventDefault() { prevented = true; } }, 'http://169.254.169.254/latest/meta-data'), grab: () => ({ text: 'GİZLİ' }) });
    const r = await h.render('https://evil.example.com/', 8000);
    assert.strictEqual(prevented, true, ev);
    assert.strictEqual(r.text, '', ev);
    assert.strictEqual(h.wins[0].destroyed, true, ev);
  }
  const h2 = offscreenHarness({ onLoad: (w) => w.handlers['did-finish-load'](), grab: () => ({ text: LONG_TEXT, url: 'http://10.0.0.5/' }) });
  assert.strictEqual((await h2.render('https://x.com/', 8000)).text, '', 'son adres yerel ise içerik atılır');
  const h3 = offscreenHarness({});
  assert.strictEqual((await h3.render('http://127.0.0.1:8080/', 8000)).text, '');
  assert.strictEqual(h3.wins.length, 0, 'yerel adreste pencere hiç açılmaz');
});
test('Zaman aşımı, JS hatası, yükleme hatası, çökme, dış iptal → her yolda pencere kapanır (sızıntı yok)', async () => {
  const cases = [
    { name: 'zaman aşımı', script: { grab: () => ({ text: 'kısmi metin' }) }, expect: 'kısmi metin' },
    { name: 'JS hatası', script: { onLoad: (w) => w.handlers['did-finish-load'](), throwJs: true }, expect: '' },
    { name: 'yükleme hatası', script: { onLoad: (w) => w.handlers['did-fail-load']({}, -105, 'NAME_NOT_RESOLVED', 'u', true) }, expect: '' },
    { name: 'çökme', script: { onLoad: (w) => w.handlers['render-process-gone']() }, expect: '' }
  ];
  let created = 0;
  let destroyed = 0;
  for (const c of cases) {
    const h = offscreenHarness(c.script);
    const r = await h.render('https://x.com/', 3000);
    assert.strictEqual(r.text, c.expect, c.name);
    created += h.wins.length;
    destroyed += h.wins.filter((w) => w.destroyed).length;
  }
  const ctrl = new AbortController();
  const h = offscreenHarness({ grab: () => ({ text: 'x' }) });
  const p = h.render('https://x.com/', 8000, ctrl.signal);
  ctrl.abort();
  assert.strictEqual((await p).text, '');
  created += h.wins.length;
  destroyed += h.wins.filter((w) => w.destroyed).length;
  assert.strictEqual(created, destroyed, `açılan ${created} = kapanan ${destroyed}`);
});
test('SPA içeriği geç gelirse bir kez daha bekleyip okur', async () => {
  let n = 0;
  const h = offscreenHarness({ onLoad: (w) => w.handlers['did-finish-load'](), grab: () => (++n === 1 ? { text: 'Yükleniyor' } : { text: LONG_TEXT }) });
  const r = await h.render('https://spa.example.com/', 8000);
  assert.ok(r.text.length > 300 && n === 2);
});

console.log('\nSSRF: oturum düzeyi filtre (fetch yönlendirmesi + gizli pencere alt kaynakları) ve başlıklar');
test('webRequest filtresi: özel/yerel adresler ve file: iptal; herkese açık https, data:, blob: serbest', () => {
  let handler = null;
  const fakeSes = { setUserAgent() {}, setPermissionRequestHandler() {}, on() {}, webRequest: { onBeforeRequest: (fn) => { handler = fn; } } };
  const code = ['let fetchSession = null;', constLine('FETCH_PARTITION'), constLine('BROWSER_UA'), extractFn(mainSrc, 'getFetchSession'), 'return getFetchSession;'].join('\n');
  // eslint-disable-next-line no-new-func
  new Function('session', 'webtext', 'process', code)({ fromPartition: (p) => { assert.ok(!/^persist:/.test(p)); return fakeSes; } }, W, process)();
  assert.ok(typeof handler === 'function');
  const cancel = (u) => { let out; handler({ url: u }, (r) => { out = r.cancel; }); return out; };
  for (const u of ['http://127.0.0.1/', 'http://10.1.2.3/x', 'http://192.168.0.1/', 'http://169.254.169.254/latest', 'http://[::1]/', 'file:///etc/passwd', 'http://localhost/', 'ftp://x.com/']) assert.strictEqual(cancel(u), true, u);
  for (const u of ['https://www.deli-deli.co/', 'https://static.wixstatic.com/media/a.jpg', 'data:image/png;base64,AAAA', 'blob:https://www.deli-deli.co/uuid', 'about:blank']) assert.strictEqual(cancel(u), false, u);
});
test('1. aşama başlıkları: gerçekçi Chrome UA, Accept ve Accept-Language: tr-TR,tr;q=0.9,en;q=0.8; yönlendirme sonrası adres yine denetlenir', () => {
  const fp = extractFn(mainSrc, 'fetchPage');
  assert.ok(fp.includes("'User-Agent': BROWSER_UA") && fp.includes("Accept: 'text/html,application/xhtml+xml") && fp.includes("'Accept-Language': 'tr-TR,tr;q=0.9,en;q=0.8'"));
  assert.ok(fp.includes('if (!webtext.isSafePublicUrl(url))') && fp.includes('if (!webtext.isSafePublicUrl(res.url || url))'));
  assert.ok(/Chrome\/\$\{process\.versions\.chrome/.test(constLine('BROWSER_UA')));
  assert.ok(!/innerHTML/.test(extractFn(mainSrc, 'renderOffscreen')) && !/nodeIntegration:\s*true/.test(mainSrc));
});

(async () => {
  for (const [name, fn] of queue) {
    try { await fn(); passed++; console.log('  ✓ ' + name); } catch (err) { failed++; console.log('  ✗ ' + name + '\n      ' + err.message); }
  }
  console.log(`\n${passed} geçti, ${failed} başarısız`);
  process.exit(failed ? 1 : 0);
})();
