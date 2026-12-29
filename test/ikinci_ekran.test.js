'use strict';
// Telefonu ikinci ekran yapma: şifre (main/ikinci_ekran_sifre.js), yerel ağ sunucusu (main/ikinci_ekran.js), telefondaki sayfa
// (main/ikinci_ekran_istemci.js), karekod (renderer/karekod.js) ve Ayarlar bölümü (renderer/ikinci_ekran.js).
// Sunucu testleri yalnız 127.0.0.1'i dinler: ağa açılmaz, güvenlik duvarı sorusu çıkmaz. Gerçek telefon ve tarayıcı yoktur.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const net = require('node:net');
const vm = require('node:vm');
const crypto = require('node:crypto');
const { sayfaAc } = require('./sahte_sayfa');
const { main } = require('./canli_ortam');
const SIFRE = require('../main/ikinci_ekran_sifre');
const E2 = require('../main/ikinci_ekran');
const K = require('../renderer/karekod');
const kok = path.join(__dirname, '..');
const src = (f) => fs.readFileSync(path.join(kok, f), 'utf8').replace(/\r\n/g, '\n');
const hex = (b) => Buffer.from(b).toString('hex');
const duz = (x) => JSON.parse(JSON.stringify(x));
const YEREL = crypto.getCiphers().includes('chacha20-poly1305'); // Node'un OpenSSL'inde var; Electron'un BoringSSL'inde yok (o yüzden saf JS)
const ADRES_BICIMI = /^http:\/\/127\.0\.0\.1:(\d+)\/([A-Za-z0-9_-]{22})\/#([A-Za-z0-9_-]{43})$/;

/* ================= 1) Şifre ================= */
test('Şifre: ChaCha20-Poly1305, RFC 8439 örnekleriyle birebir (blok §2.3.2, Poly1305 §2.5.2, AEAD §2.8.2)', () => {
  const w = (b, n) => { const o = new Uint32Array(n); for (let i = 0; i < n; i++) o[i] = b.readUInt32LE(4 * i); return o; };
  assert.equal(hex(SIFRE.chacha20Blok(w(Buffer.from(Array.from({ length: 32 }, (_, i) => i)), 8), 1, w(Buffer.from('000000090000004a00000000', 'hex'), 3))),
    '10f1e7e4d13b5915500fdd1fa32071c4c7d1f4c733c068030422aa9ac3d46c4ed2826446079faa0914c2d705d98b02a2b5129cd1de164eb9cbd083e8a2503c4e');
  assert.equal(hex(SIFRE.poly1305(Buffer.from('85d6be7857556d337f4452fe42d506a80103808afb0db2fd4abff6af4149f51b', 'hex'), Buffer.from('Cryptographic Forum Research Group'))), 'a8061dc1305136c6c22b8baf0c0127a9');
  const anahtar = Buffer.from(Array.from({ length: 32 }, (_, i) => 0x80 + i)); const nonce = Buffer.from('070000004041424344454647', 'hex'); const ek = Buffer.from('50515253c0c1c2c3c4c5c6c7', 'hex');
  const acik = Buffer.from("Ladies and Gentlemen of the class of '99: If I could offer you only one tip for the future, sunscreen would be it.");
  const paket = Buffer.from(SIFRE.muhurle(anahtar, nonce, acik, ek));
  assert.equal(paket.length, 12 + 114 + 16); assert.equal(hex(paket.subarray(0, 12)), hex(nonce), 'paket nonce ile başlar');
  assert.equal(hex(paket.subarray(12, 44)), 'd31a8d34648e60db7b86afbc53ef7ec2a4aded51296e08fea9e2b5a736ee62d6'); assert.equal(hex(paket.subarray(paket.length - 16)), '1ae10b594f09e26a7e902ecbd0600691');
  assert.equal(Buffer.from(SIFRE.coz(anahtar, paket, ek)).toString(), acik.toString());
});

test('Şifre: Node\'un kendi ChaCha20-Poly1305\'iyle iki yönde aynı; değişen tek bit, yanlış anahtar ya da ek veri iletiyi açtırmaz', () => {
  const yerelMuhur = (k, n, a, ek) => { const c = crypto.createCipheriv('chacha20-poly1305', k, n, { authTagLength: 16 }); c.setAAD(Buffer.from(ek), { plaintextLength: a.length }); const s = Buffer.concat([c.update(a), c.final()]); return Buffer.concat([n, s, c.getAuthTag()]); };
  const yerelCoz = (k, p, ek) => { const d = crypto.createDecipheriv('chacha20-poly1305', k, p.subarray(0, 12), { authTagLength: 16 }); d.setAAD(Buffer.from(ek), { plaintextLength: p.length - 28 }); d.setAuthTag(p.subarray(p.length - 16)); return Buffer.concat([d.update(p.subarray(12, p.length - 16)), d.final()]); };
  for (const n of [0, 1, 15, 16, 17, 31, 32, 33, 63, 64, 65, 127, 128, 129, 255, 256, 1000, 4097]) {
    const k = crypto.randomBytes(32); const nonce = crypto.randomBytes(12); const a = crypto.randomBytes(n);
    const paket = Buffer.from(SIFRE.muhurle(k, nonce, a, SIFRE.EK));
    assert.equal(paket.length, n + 28); assert.equal(hex(SIFRE.coz(k, paket, SIFRE.EK)), hex(a), `gidiş-dönüş: ${n} bayt`);
    if (!YEREL) continue;
    assert.equal(hex(paket), hex(yerelMuhur(k, nonce, a, SIFRE.EK)), `saf JS ile Node aynı paketi üretir: ${n} bayt`);
    assert.equal(hex(yerelCoz(k, paket, SIFRE.EK)), hex(a), 'saf JS mühürler, Node açar'); assert.equal(hex(SIFRE.coz(k, yerelMuhur(k, nonce, a, SIFRE.EK), SIFRE.EK)), hex(a), 'Node mühürler, saf JS açar');
  }
  const k = crypto.randomBytes(32); const paket = Buffer.from(SIFRE.muhurle(k, crypto.randomBytes(12), Buffer.from('Dönem sonunda mizanı çıkarırım.'), SIFRE.EK));
  for (let i = 0; i < paket.length; i++) { const b = Buffer.from(paket); b[i] ^= 1; assert.equal(SIFRE.coz(k, b, SIFRE.EK), null, `${i}. baytı değişen ileti açılmaz`); }
  const baska = Buffer.from(k); baska[31] ^= 0x80;
  assert.equal(SIFRE.coz(baska, paket, SIFRE.EK), null); assert.equal(SIFRE.coz(k, paket, Buffer.from('baska-ek')), null); assert.equal(SIFRE.coz(k, paket.subarray(0, 27), SIFRE.EK), null); assert.equal(SIFRE.coz(k.subarray(0, 31), paket, SIFRE.EK), null); assert.equal(SIFRE.coz(null, paket, SIFRE.EK), null);
  assert.throws(() => SIFRE.muhurle(k.subarray(0, 16), crypto.randomBytes(12), Buffer.alloc(1), SIFRE.EK), /Anahtar 32, nonce 12/); assert.throws(() => SIFRE.muhurle(k, crypto.randomBytes(8), Buffer.alloc(1), SIFRE.EK), /nonce 12/);
  const ham = crypto.randomBytes(32); assert.equal(hex(SIFRE.b64(ham.toString('base64'))), hex(ham)); assert.equal(hex(SIFRE.b64(ham.toString('base64url'))), hex(ham), 'adresteki anahtar (base64url) da okunur'); assert.equal(SIFRE.b64('').length, 0);
  assert.equal(Buffer.from(SIFRE.EK).toString(), 'copilot-ekran2-v1');
  // Sunucunun sarmalayıcıları: her ileti yeni nonce ile mühürlenir
  const d = { k: 3, r: 'etiket', b: '', u: '', c: ['Bir.', 'İki ğüşöçı €.'], i: null }; const m1 = E2.sifrele(k, d); const m2 = E2.sifrele(k, d);
  assert.notEqual(m1, m2); assert.match(m1, /^[A-Za-z0-9+/]+=*$/); assert.deepEqual(E2.sifreCoz(k, m1), d); assert.deepEqual(E2.sifreCoz(k, m2), d);
  assert.throws(() => E2.sifreCoz(baska, m1), /İleti açılamadı/); assert.throws(() => E2.sifreCoz(k, 'bozuk'), /İleti açılamadı/);
});

/* ================= 2) Sunucu ================= */
test('Giden veri: yalnız bilinen alanlar, türü ve sınırıyla; ağ adreslerinde ev / ofis ağı önce, sanal bağdaştırıcılar sonda', () => {
  assert.deepEqual(E2.temizDurum({ k: 7, r: 'r', b: 'b', u: 'u', c: ['a', '', '  ', 5, null, 'b'], i: [1, 0.5], gizli: 'x', gmKey: 'anahtar', soru: 'soru' }), { k: 7, r: 'r', b: 'b', u: 'u', c: ['a', 'b'], i: [1, 0.5] });
  for (const kotu of [null, undefined, 'metin', 5, [], () => {}]) assert.equal(E2.temizDurum(kotu), null);
  const buyuk = E2.temizDurum({ k: -1, r: 'r'.repeat(999), b: 5, u: {}, c: Array.from({ length: 200 }, () => 'c'.repeat(2000)), i: [0, 9] });
  assert.deepEqual([buyuk.k, buyuk.r.length, buyuk.b, buyuk.u, buyuk.c.length, buyuk.c[0].length, buyuk.i], [0, 240, '', '', 80, 700, [0, 1]]);
  for (const i of [[5, 0.5], [-1, 0.5], [0.5, 0.5], [0, NaN], [0], 'x', [0, 0.5, 1]]) assert.equal(E2.temizDurum({ c: ['a'], i }).i, null, JSON.stringify(i));
  assert.equal(E2.temizDurum({ k: 2e9 + 5 }).k, 5); assert.equal(E2.temizDurum({ k: 1.5 }).k, 0); assert.deepEqual(E2.temizDurum({}), { k: 0, r: '', b: '', u: '', c: [], i: null });
  const a = (address, ek = {}) => ({ address, family: 'IPv4', internal: false, ...ek });
  assert.deepEqual(E2.adresler({ 'vEthernet (WSL)': [a('172.20.0.1')], 'Wi-Fi': [a('192.168.1.23'), a('fe80::1', { family: 'IPv6' })], Ethernet: [a('85.1.2.3')], 'Loopback Pseudo-Interface 1': [a('127.0.0.1', { internal: true })], 'Bluetooth Ağ Bağlantısı': [a('169.254.10.10')], Tailscale: [a('100.64.0.5')] }),
    ['192.168.1.23', '172.20.0.1', '85.1.2.3', '100.64.0.5']);
  assert.deepEqual(E2.adresler({ a: [a('10.0.0.5', { family: 4 })], b: [a('10.0.0.5')] }), ['10.0.0.5'], 'aynı adres bir kez; eski Node "family: 4" yazar'); assert.deepEqual(E2.adresler({}), []); assert.deepEqual(E2.adresler(null), []);
});

const iste = (port, yol, { method = 'GET' } = {}) => new Promise((resolve, reject) => {
  const r = http.request({ host: '127.0.0.1', port, path: yol, method, agent: false }, (res) => { const p = []; res.on('data', (c) => p.push(c)); res.on('end', () => resolve({ kod: res.statusCode, baslik: res.headers, govde: Buffer.concat(p) })); });
  r.on('error', reject); r.end();
});
// Akış (SSE) istemcisi: gelen "data:" satırlarını toplar
const akisAc = (port, yol) => new Promise((resolve, reject) => {
  const r = http.get({ host: '127.0.0.1', port, path: yol, agent: false }, (res) => {
    const a = { kod: res.statusCode, baslik: res.headers, ham: '', veriler: [], bitti: false, kapat: () => r.destroy() };
    res.setEncoding('utf8'); res.on('data', (c) => { a.ham += c; a.veriler = [...a.ham.matchAll(/^data: (.+)$/gm)].map((m) => m[1]); });
    for (const olay of ['end', 'close', 'error']) res.on(olay, () => { a.bitti = true; });
    resolve(a);
  });
  r.on('error', reject);
});
const bekle = async (kosul, ne, ms = 4000) => { const son = Date.now() + ms; while (!kosul()) { if (Date.now() > son) throw new Error(`Zaman aşımı: ${ne}`); await new Promise((r) => setTimeout(r, 10)); } };

test('Sunucu: adres her açılışta rastgele; yolu bilmeyene boş 404; sayfa katı içerik politikasıyla gelir ve anahtarı içermez; yalnız GET', async () => {
  const olaylar = []; const s = E2.olustur({ kok, bildir: (o) => olaylar.push(o), bagla: '127.0.0.1' });
  try {
    assert.deepEqual(s.durum(), { acik: false, adresler: [], istemci: 0, port: 0 }); assert.equal(s.gonder({ c: ['x'] }), false, 'kapalıyken veri alınmaz');
    const [b1, b2] = await Promise.all([s.ac(), s.ac()]); assert.deepEqual(b1, b2, 'eşzamanlı iki açma tek sunucu açar'); assert.deepEqual(await s.ac(), b1);
    const m = b1.adresler[0].match(ADRES_BICIMI); assert.ok(m, b1.adresler[0]); const port = Number(m[1]); const yol = m[2]; const anahtarMetin = m[3];
    assert.deepEqual([b1.acik, b1.port, b1.istemci, b1.adresler.length], [true, port, 0, 1]); assert.deepEqual(olaylar.at(-1), { acik: true, istemci: 0 });

    const sayfa = await iste(port, `/${yol}/`); const html = sayfa.govde.toString('utf8');
    assert.equal(sayfa.kod, 200); assert.equal(sayfa.baslik['content-type'], 'text/html; charset=utf-8');
    assert.deepEqual([sayfa.baslik['content-security-policy'], sayfa.baslik['cache-control'], sayfa.baslik['x-content-type-options'], sayfa.baslik['referrer-policy'], sayfa.baslik['x-frame-options']], [E2.CSP, 'no-store', 'nosniff', 'no-referrer', 'DENY']);
    assert.equal(sayfa.baslik['access-control-allow-origin'], undefined, 'başka bir site bu sayfayı okuyamaz');
    assert.match(E2.CSP, /^default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'$/);
    assert.ok(!html.includes(anahtarMetin) && !html.includes(yol), 'sayfada anahtar ve yol yazmaz');
    assert.deepEqual([...html.matchAll(/<script\b([^>]*)>([^<]*)<\/script>/g)].map((x) => [x[1].trim(), x[2]]), [['src="k.js"', ''], ['src="a.js"', ''], ['src="i.js"', '']], 'satır içi betik yok');
    assert.doesNotMatch(html, /\son[a-z]+\s*=|<style|\sstyle\s*=|javascript:|https?:\/\//i, 'satır içi olay / stil ve dış adres yok');
    for (const [ad, dosya] of [['i.js', 'main/ikinci_ekran_istemci.js'], ['k.js', 'main/ikinci_ekran_sifre.js'], ['a.js', 'renderer/goz_akis.js']]) {
      const r = await iste(port, `/${yol}/${ad}`); assert.equal(r.kod, 200, ad); assert.equal(r.baslik['content-type'], 'text/javascript; charset=utf-8'); assert.equal(r.baslik['content-security-policy'], E2.CSP);
      assert.ok(r.govde.equals(fs.readFileSync(path.join(kok, dosya))), `${ad} diskteki ${dosya} ile aynı`);
    }
    const css = await iste(port, `/${yol}/s.css`); assert.equal(css.kod, 200); assert.equal(css.baslik['content-type'], 'text/css; charset=utf-8'); assert.doesNotMatch(css.govde.toString(), /url\(|@import|expression\(/i);

    const yanlis = `${yol.slice(0, -1)}${yol.endsWith('A') ? 'B' : 'A'}`;
    for (const adres of ['/', `/${yanlis}/`, `/${yanlis}/akis`, `/${yol}`, `/${yol.slice(0, 10)}/`, `/${yol}x/`, `//${yol}/`, `/${yol}/bilinmeyen.js`, `/${yol}/i.js/x`, `/${yol}/../${yol}/x/`, `/${yol}/..%2f..%2fpackage.json`, `/${yol}/%2e%2e/index.js`, '/index.js', '/package.json', '/renderer/app.js']) {
      const r = await iste(port, adres); assert.equal(r.kod, 404, adres); assert.equal(r.govde.length, 0, `${adres}: gövde boş`);
    }
    assert.equal((await iste(port, `/${yol}/?x=1`)).kod, 200, 'sorgu dizgisi yok sayılır'); assert.equal((await iste(port, '/favicon.ico')).kod, 204);
    for (const method of ['POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS', 'HEAD']) { const r = await iste(port, `/${yol}/`, { method }); assert.equal(r.kod, 405, method); assert.equal(r.govde.length, 0); }
    // Bozuk istek sunucuyu düşürmez
    await new Promise((resolve) => { const c = net.connect(port, '127.0.0.1', () => c.write('ÇÖP\r\n\r\n')); const bitti = () => { c.destroy(); resolve(); }; c.on('data', () => {}); c.on('close', bitti); c.on('error', bitti); setTimeout(bitti, 1500); });
    assert.equal((await iste(port, `/${yol}/`)).kod, 200);

    s.kapat(); assert.deepEqual(olaylar.at(-1), { acik: false, istemci: 0 });
    await assert.rejects(iste(port, `/${yol}/`), /ECONNREFUSED|ECONNRESET|socket hang up/, 'kapatınca port dinlenmez');
    const b3 = await s.ac(); const m3 = b3.adresler[0].match(ADRES_BICIMI); assert.ok(m3);
    assert.notEqual(m3[2], yol, 'her açılışta yeni yol'); assert.notEqual(m3[3], anahtarMetin, 'her açılışta yeni anahtar'); assert.equal((await iste(Number(m3[1]), `/${yol}/`)).kod, 404, 'eski adres geçersiz');
  } finally { s.kapat(); }
});

test('Sunucu: cevap uçtan uca şifreli akar; ağda açık metin yok; geç bağlanan telefon son durumu alır; en çok 4 telefon; kapatınca akışlar biter', async () => {
  const olaylar = []; const s = E2.olustur({ kok, bildir: (o) => olaylar.push(o), bagla: '127.0.0.1' });
  const acik = [];
  try {
    const m = (await s.ac()).adresler[0].match(ADRES_BICIMI); const port = Number(m[1]); const yol = m[2]; const anahtar = Buffer.from(m[3], 'base64url'); assert.equal(anahtar.length, 32);
    const baglan = async () => { const a = await akisAc(port, `/${yol}/akis`); acik.push(a); return a; };
    const a1 = await baglan(); assert.equal(a1.kod, 200); assert.equal(a1.baslik['content-type'], 'text/event-stream; charset=utf-8'); assert.equal(a1.baslik['cache-control'], 'no-store');
    await bekle(() => a1.ham.includes('retry: 2000'), 'akışın ilk satırı'); await bekle(() => olaylar.at(-1).istemci === 1, 'bağlı telefon sayısı 1'); assert.equal(a1.veriler.length, 0, 'henüz cevap yok');

    const cumleler = ['Dönem sonunda mizanı çıkarırım.', 'Sonra envanter kayıtlarını kontrol ederim.'];
    assert.equal(s.gonder({ k: 1, r: 'Ölçüm etiketi', b: '', u: '', c: cumleler, i: null, gizli: 'sızmamalı', gmKey: 'AIza-gizli-anahtar' }), true);
    await bekle(() => a1.veriler.length === 1, 'ilk ileti');
    assert.deepEqual(E2.sifreCoz(anahtar, a1.veriler[0]), { k: 1, r: 'Ölçüm etiketi', b: '', u: '', c: cumleler, i: null, s: 1 }, 'bilinmeyen alanlar (gizli, gmKey) gitmez');
    assert.ok(!/mizan|envanter|Ölçüm|AIza|sızmamalı/.test(a1.ham), 'ağdan geçen veride açık metin yok');
    if (YEREL) { const p = Buffer.from(a1.veriler[0], 'base64'); const d = crypto.createDecipheriv('chacha20-poly1305', anahtar, p.subarray(0, 12), { authTagLength: 16 }); d.setAAD(Buffer.from(SIFRE.EK), { plaintextLength: p.length - 28 }); d.setAuthTag(p.subarray(p.length - 16)); assert.deepEqual(JSON.parse(Buffer.concat([d.update(p.subarray(12, p.length - 16)), d.final()]).toString('utf8')).c, cumleler, 'standart bir ChaCha20-Poly1305 de açar'); }
    assert.throws(() => E2.sifreCoz(crypto.randomBytes(32), a1.veriler[0]), /İleti açılamadı/, 'anahtarı bilmeyen açamaz');
    assert.equal(s.gonder(null), false); assert.equal(s.gonder('metin'), false); assert.equal(s.gonder([]), false);

    s.gonder({ k: 1, c: ['Aynı.'] }); s.gonder({ k: 1, c: ['Aynı.'] }); await bekle(() => a1.veriler.length === 3, 'üç ileti');
    assert.notEqual(a1.veriler[1], a1.veriler[2], 'aynı içerik iki kez aynı şifreli metni vermez'); assert.deepEqual([E2.sifreCoz(anahtar, a1.veriler[1]).s, E2.sifreCoz(anahtar, a1.veriler[2]).s], [2, 3], 'sıra numarası artar');

    const a2 = await baglan(); await bekle(() => a2.veriler.length === 1, 'geç bağlanan son durumu alır'); assert.deepEqual(E2.sifreCoz(anahtar, a2.veriler[0]).c, ['Aynı.']);
    const a3 = await baglan(); const a4 = await baglan(); await bekle(() => olaylar.at(-1).istemci === 4, 'dört telefon'); assert.equal(s.durum().istemci, 4);
    const besinci = await iste(port, `/${yol}/akis`); assert.equal(besinci.kod, 503, 'beşinci telefon kabul edilmez'); assert.equal(besinci.govde.length, 0);
    a3.kapat(); a4.kapat(); await bekle(() => olaylar.at(-1).istemci === 2, 'ayrılan telefon sayıdan düşer'); assert.equal(s.durum().istemci, 2);
    s.gonder({ k: 2, c: ['Yeni cevap.'] }); await bekle(() => a1.veriler.length === 4 && a2.veriler.length === 2, 'kalan iki telefon yeni cevabı alır'); assert.equal(a3.veriler.length, 1, 'ayrılan telefona yazılmaz');

    assert.deepEqual(s.kapat(), { acik: false, adresler: [], istemci: 0, port: 0 }); await bekle(() => a1.bitti && a2.bitti, 'kapatınca akışlar biter');
    assert.equal(s.gonder({ c: ['x'] }), false); assert.deepEqual(s.kapat(), { acik: false, adresler: [], istemci: 0, port: 0 }, 'iki kez kapatmak zararsız');
    // Yeni oturum eski cevabı taşımaz
    const m2 = (await s.ac()).adresler[0].match(ADRES_BICIMI); const a5 = await akisAc(Number(m2[1]), `/${m2[2]}/akis`); acik.push(a5);
    await bekle(() => a5.ham.includes('retry: 2000'), 'yeni oturumun akışı'); await new Promise((r) => setTimeout(r, 60)); assert.equal(a5.veriler.length, 0);
  } finally { acik.forEach((a) => a.kapat()); s.kapat(); }
});

/* ================= 3) Telefondaki sayfa ================= */
// Küçük sahte sayfa: satır sayısı harf sayısından hesaplanır; saat ve kareler elle ilerletilir
function telefon({ hash = '', destek = true, depo = {}, genislik = 390, yukseklik = 560 } = {}) {
  let saat = 0; let kareNo = 0; let ust = 0; const kareler = new Map(); const kaynaklar = [];
  const px = (v, yoksa) => { const n = parseFloat(v); return Number.isFinite(n) ? n : yoksa; };
  class El {
    constructor() {
      this.children = []; this.metin = ''; this.className = ''; this.hidden = false; this.disabled = false; this.nitelik = {}; this.dinleyen = {}; this.ust = null;
      const oz = {}; this.style = { transform: '', setProperty: (k, v) => { oz[k] = String(v); }, getPropertyValue: (k) => oz[k] || '' };
      const sinif = new Set(); this.classList = { toggle: (c, on) => { if (on) sinif.add(c); else sinif.delete(c); }, contains: (c) => sinif.has(c) };
    }
    get textContent() { return this.metin; } set textContent(v) { this.metin = String(v); this.children = []; }
    appendChild(c) { c.ust = this; this.children.push(c); return c; } removeChild(c) { this.children.splice(this.children.indexOf(c), 1); return c; } get lastChild() { return this.children[this.children.length - 1] || null; }
    setAttribute(k, v) { this.nitelik[k] = String(v); } addEventListener(k, f) { (this.dinleyen[k] = this.dinleyen[k] || []).push(f); } tikla() { (this.dinleyen.click || []).forEach((f) => f({})); }
  }
  const html = new El(); const el = {}; for (const id of ['kutu', 'kart', 'cevap', 'kopru', 'rozet', 'uyari', 'bos', 'baglanti', 'durBtn', 'hizBtn', 'kucukBtn', 'buyukBtn']) el[id] = new El();
  const satir = () => px(html.style.getPropertyValue('--satir'), 33);
  const satirSayisi = (metin) => (metin ? Math.max(1, Math.ceil(metin.length / Math.max(1, Math.floor((genislik - 28) / (px(html.style.getPropertyValue('--boy'), 24) * 0.52))))) : 0);
  const kartYuk = () => (satirSayisi(el.kopru.textContent) + el.cevap.children.reduce((t, c) => t + satirSayisi(c.textContent), 0)) * satir();
  const gorunen = () => Math.min(yukseklik, px(html.style.getPropertyValue('--gorunen'), yukseklik));
  Object.defineProperties(el.kutu, { clientHeight: { get: gorunen }, clientWidth: { get: () => genislik - 28 }, scrollHeight: { get: () => Math.max(gorunen(), kartYuk()) }, scrollTop: { get: () => ust, set: (v) => { ust = Math.max(0, Math.min(Math.max(0, kartYuk() - gorunen()), Math.floor(Number(v) || 0))); } } });
  el.kutu.getBoundingClientRect = () => ({ top: 40, height: gorunen() }); el.kart.getBoundingClientRect = () => ({ top: 40 - ust, height: kartYuk() });
  const cumleEl = () => { const e = new El(); e.getBoundingClientRect = () => { let y = satirSayisi(el.kopru.textContent) * satir(); for (const k of (e.ust ? e.ust.children : [])) { if (k === e) break; y += satirSayisi(k.textContent) * satir(); } return { top: 40 - ust + y, height: satirSayisi(e.textContent) * satir() }; }; return e; };
  class Kaynak { constructor(adres) { this.adres = adres; kaynaklar.push(this); } }
  const ctx = vm.createContext({
    document: { documentElement: html, hidden: false, getElementById: (id) => el[id] || null, createElement: cumleEl, addEventListener: () => {} },
    location: { hash }, localStorage: { getItem: (k) => (k in depo ? depo[k] : null), setItem: (k, v) => { depo[k] = String(v); } }, navigator: {}, TextDecoder, atob,
    performance: { now: () => saat }, requestAnimationFrame: (f) => { kareler.set(++kareNo, f); return kareNo; }, cancelAnimationFrame: (k) => kareler.delete(k), getComputedStyle: (e) => e.style, addEventListener: () => {},
    ...(destek ? { EventSource: Kaynak } : {})
  });
  ctx.self = ctx;
  for (const f of ['main/ikinci_ekran_sifre.js', 'renderer/goz_akis.js', 'main/ikinci_ekran_istemci.js']) vm.runInContext(src(f), ctx, { filename: f }); // sunucunun k.js, a.js, i.js sırası
  const ilerlet = (ms) => { for (let t = 0; t < ms; t += 16) { saat += 16; const l = [...kareler.values()]; kareler.clear(); l.forEach((f) => f(saat)); } };
  return { el, html, kaynaklar, depo, ilerlet, ust: () => ust, boy: () => html.style.getPropertyValue('--boy'), akiyor: () => html.classList.contains('akis') };
}
const UZUN = Array.from({ length: 14 }, (_, i) => `${i + 1}. cümle: dönem sonunda önce mizanı çıkarır, sonra envanter ve mutabakat kayıtlarını tek tek kontrol ederim.`);

test('Telefondaki sayfa: iletiyi açar, cümleleri düz metin olarak yazar; kısa cevap büyür, sığmayan cevap okuma hızında akar; düğmeler çalışır', () => {
  const anahtar = crypto.randomBytes(32); const t = telefon({ hash: `#${anahtar.toString('base64url')}` });
  assert.deepEqual(t.kaynaklar.map((k) => k.adres), ['akis'], 'akış sayfanın kendi adresinden, göreli yolla açılır'); assert.equal(t.el.durBtn.disabled, true); assert.equal(t.el.hizBtn.textContent, 'Hız 1×');
  const yolla = (d) => { t.kaynaklar[0].onmessage({ data: E2.sifrele(anahtar, E2.temizDurum(d)) }); t.ilerlet(64); };
  t.kaynaklar[0].onopen(); assert.deepEqual([t.el.baglanti.textContent, t.el.baglanti.className], ['Bağlı', 'iyi']);

  yolla({ k: 1, r: '🎯 Ölçüm', b: '', u: '', c: ["Takip eden ayın 28'ine kadar veririm.", '<img src=x onerror=alert(1)> Sonra kontrol ederim.'], i: null });
  assert.deepEqual(t.el.cevap.children.map((c) => [c.className, c.textContent]), [['satir bas', "Takip eden ayın 28'ine kadar veririm."], ['satir', '<img src=x onerror=alert(1)> Sonra kontrol ederim.']], 'işaretleme yorumlanmaz, metin olarak görünür');
  assert.deepEqual([t.el.rozet.textContent, t.el.bos.hidden, t.el.uyari.hidden, t.el.kopru.textContent], ['🎯 Ölçüm', true, true, '']);
  assert.equal(t.boy(), '30px', 'kısa cevap seçilen boydan 6 px büyür'); assert.equal(t.akiyor(), false); assert.equal(t.el.durBtn.disabled, true, 'akış yokken duraklatma düğmesi kapalı');

  yolla({ k: 2, r: '', b: '', u: 'Kısaca toparlayayım.', c: UZUN, i: null });
  assert.equal(t.el.cevap.children.length, 14); assert.equal(t.akiyor(), true); assert.equal(t.boy(), '24px', 'sığmayan cevap seçilen boyda akar');
  assert.deepEqual([t.el.uyari.hidden, t.el.uyari.textContent, t.el.durBtn.disabled, t.el.durBtn.textContent], [false, 'Toparla: Kısaca toparlayayım.', false, 'Duraklat']);
  assert.equal(t.ust(), 0, 'ilk satırlar okunurken bekler'); t.ilerlet(12000); const u1 = t.ust(); assert.ok(u1 > 20, `akış başladı: ${u1}`);
  t.el.durBtn.tikla(); assert.deepEqual([t.el.durBtn.textContent, t.el.durBtn.nitelik['aria-pressed']], ['Sürdür', 'true']); const u2 = t.ust(); t.ilerlet(3000); assert.equal(t.ust(), u2, 'duraklatılınca durur');
  t.el.durBtn.tikla(); assert.equal(t.el.durBtn.textContent, 'Duraklat'); t.ilerlet(4000); assert.ok(t.ust() > u2, 'sürdürülünce akar');

  t.el.buyukBtn.tikla(); t.ilerlet(64); assert.deepEqual([t.boy(), t.depo['ekran2-boy']], ['26px', '26'], 'yazı boyu telefonda saklanır');
  t.el.kucukBtn.tikla(); t.el.kucukBtn.tikla(); t.ilerlet(64); assert.deepEqual([t.boy(), t.depo['ekran2-boy']], ['22px', '22']);
  t.el.hizBtn.tikla(); assert.deepEqual([t.el.hizBtn.textContent, t.depo['ekran2-hiz']], ['Hız 1.25×', '1.25']);

  // Söz takibi: bilgisayar adayın okuduğu cümleyi bildirir, o satır görünen alana gelir
  const once = t.ust(); yolla({ k: 2, r: '', b: '', u: '', c: UZUN, i: [10, 0.5] }); t.ilerlet(4000);
  assert.equal(t.el.hizBtn.textContent, 'Söz takibi'); assert.ok(t.ust() > once + 100, `10. cümleye ilerler: ${once} → ${t.ust()}`); assert.equal(t.el.uyari.hidden, true);
  yolla({ k: 2, r: '', b: '', u: '', c: UZUN, i: null }); t.ilerlet(200); assert.equal(t.el.hizBtn.textContent, 'Hız 1.25×', 'söz kesilince süreye göre akışa döner');

  // Yeni cevap: baştan başlar
  yolla({ k: 3, r: '', b: '', u: '', c: ['Yeni kısa cevap.'], i: null });
  assert.deepEqual([t.ust(), t.akiyor(), t.el.cevap.children.length, t.el.durBtn.disabled], [0, false, 1, true]);
  yolla({ k: 4, r: '', b: 'Bir saniye, toparlıyorum.', u: '', c: [], i: null }); assert.deepEqual([t.el.kopru.textContent, t.el.cevap.children.length, t.el.bos.hidden], ['Bir saniye, toparlıyorum.', 0, true]);
  yolla({ k: 5, r: '', b: '', u: '', c: [], i: null }); assert.equal(t.el.bos.hidden, false, 'cevap yokken bekleme yazısı');
});

test('Telefondaki sayfa: yanlış anahtar ya da bozuk ileti hiçbir şey yazmaz ve nedenini söyler; anahtarsız adres ve eski tarayıcı açık bir uyarı görür', () => {
  const anahtar = crypto.randomBytes(32); const t = telefon({ hash: `#${anahtar.toString('base64url')}`, depo: { 'ekran2-boy': '32', 'ekran2-hiz': '1.5' } });
  assert.equal(t.el.hizBtn.textContent, 'Hız 1.5×', 'saklanan hız okunur');
  t.kaynaklar[0].onmessage({ data: E2.sifrele(anahtar, E2.temizDurum({ k: 1, c: ['Doğru anahtarla gelen cevap.'] })) }); t.ilerlet(64);
  assert.equal(t.el.cevap.children.length, 1); assert.equal(t.boy(), '38px', 'saklanan boy (32) + kısa cevap payı');
  for (const kotu of [E2.sifrele(crypto.randomBytes(32), E2.temizDurum({ k: 2, c: ['Yabancı anahtar.'] })), '!!!', '', 'AAAA', Buffer.from(SIFRE.muhurle(anahtar, crypto.randomBytes(12), Buffer.from('json değil'), SIFRE.EK)).toString('base64')]) {
    t.kaynaklar[0].onmessage({ data: kotu }); t.ilerlet(64);
    assert.equal(t.el.baglanti.className, 'hata', kotu.slice(0, 12)); assert.match(t.el.baglanti.textContent, /^(?:Şifre çözülemedi: karekodu yeniden okut|Veri okunamadı)$/);
    assert.deepEqual(t.el.cevap.children.map((c) => c.textContent), ['Doğru anahtarla gelen cevap.'], 'ekrandaki cevap değişmez');
  }
  t.kaynaklar[0].onerror(); assert.deepEqual([t.el.baglanti.textContent, t.el.baglanti.className], ['Bağlantı koptu, yeniden deneniyor…', 'hata']);
  t.kaynaklar[0].onopen(); assert.equal(t.el.baglanti.textContent, 'Bağlı');
  // Sınır dışı saklanan değerler
  assert.equal(telefon({ hash: `#${anahtar.toString('base64url')}`, depo: { 'ekran2-boy': '999', 'ekran2-hiz': 'abc' } }).el.hizBtn.textContent, 'Hız 1×');
  for (const hash of ['', '#', '#abc', `#${crypto.randomBytes(16).toString('base64url')}`, '#%%%']) { const e = telefon({ hash }); assert.equal(e.kaynaklar.length, 0, `"${hash}": akış açılmaz`); assert.match(e.el.bos.textContent, /^Adres eksik: bilgisayardaki karekodu yeniden okut\.$/); assert.deepEqual([e.el.baglanti.textContent, e.el.baglanti.className], ['Anahtar yok', 'hata']); }
  const eski = telefon({ hash: `#${anahtar.toString('base64url')}`, destek: false }); assert.equal(eski.kaynaklar.length, 0); assert.match(eski.el.bos.textContent, /^Bu tarayıcı desteklenmiyor\./); assert.equal(eski.el.baglanti.textContent, 'Desteklenmiyor');
});

/* ================= 4) Karekod ================= */
test('Karekod: sürüm metnin boyuna göre seçilir; bulucu desenler, zamanlama çizgisi ve biçim bilgisi standarda uyar; çıktı başvuru kitaplığıyla aynı', () => {
  // Bayt kipi, düzey L: sürüm 1–6 en çok 17 / 32 / 53 / 78 / 106 / 134 bayt taşır
  for (const [bayt, surum] of [[1, 1], [17, 1], [18, 2], [32, 2], [33, 3], [53, 3], [54, 4], [78, 4], [79, 5], [106, 5], [107, 6], [134, 6]]) { const m = K.matris('x'.repeat(bayt)); assert.deepEqual([m.surum, m.boyut, m.hucre.length], [surum, 17 + 4 * surum, (17 + 4 * surum) ** 2], `${bayt} bayt`); }
  assert.equal(K.EN_COK, 134); assert.throws(() => K.matris('x'.repeat(135)), /Karekod için metin çok uzun \(135 bayt; en çok 134\)/); assert.throws(() => K.matris('ş'.repeat(68)), /136 bayt/, 'sınır harf değil bayt sayısıdır');
  const adres = `http://192.168.1.23:47321/AbCdEfGhIjKlMnOpQrStUv/#${'A-b_9'.repeat(8)}xyz`;
  for (const metin of ['a', 'Merhaba dünya! ĞÜŞİÖÇ ığüşöç', adres]) {
    const m = K.matris(metin); const n = m.boyut; const h = (x, y) => m.hucre[y * n + x];
    for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]]) for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) assert.equal(h(cx + dx, cy + dy), Math.max(Math.abs(dx), Math.abs(dy)) === 2 ? 0 : 1, `bulucu desen ${cx},${cy}`);
    for (let i = 0; i < 8; i++) { assert.equal(h(7, i), 0); assert.equal(h(i, 7), 0); assert.equal(h(n - 8, i), 0); assert.equal(h(i, n - 8), 0); } // ayırıcı boşluk
    for (let i = 8; i < n - 8; i++) { assert.equal(h(i, 6), i % 2 === 0 ? 1 : 0, 'yatay zamanlama'); assert.equal(h(6, i), i % 2 === 0 ? 1 : 0, 'dikey zamanlama'); }
    assert.equal(h(8, n - 8), 1, 'sabit koyu modül'); assert.ok(m.hucre.every((v) => v === 0 || v === 1));
    // Biçim bilgisi: iki kopya aynı; BCH(15,5) tutar; düzey L (01) ve seçilen maske yazar
    const bir = [...[0, 1, 2, 3, 4, 5].map((i) => h(8, i)), h(8, 7), h(8, 8), h(7, 8), ...[9, 10, 11, 12, 13, 14].map((i) => h(14 - i, 8))];
    const iki = [...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => h(n - 1 - i, 8)), ...[8, 9, 10, 11, 12, 13, 14].map((i) => h(8, n - 15 + i))];
    assert.deepEqual(bir, iki, 'biçim bilgisinin iki kopyası');
    const b = bir.reduce((t, v, i) => t | (v << i), 0) ^ 0x5412; let kalan = b; for (let i = 14; i >= 10; i--) if ((kalan >>> i) & 1) kalan ^= 0x537 << (i - 10);
    assert.equal(kalan, 0, 'BCH artığı sıfır'); assert.equal(b >>> 13, 1, 'hata düzeltme düzeyi L'); assert.equal((b >>> 10) & 7, m.maske);
  }
  // Altın değerler: bu üç çıktı Python "qrcode" kitaplığıyla modül modül karşılaştırılıp OpenCV ile okunarak doğrulandı (29.12.2026)
  const iz = (metin) => { const m = K.matris(metin); return [m.surum, m.maske, m.hucre.reduce((a, v) => a + v, 0), crypto.createHash('sha256').update(Buffer.from(m.hucre)).digest('hex').slice(0, 32)]; };
  assert.deepEqual(iz('a'), [1, 3, 222, 'becbf8de70b53eefd4fc82a706553a31']);
  assert.deepEqual(iz('Merhaba dünya! ĞÜŞİÖÇ ığüşöç'), [3, 2, 429, 'a5d72fda7adf9d44340755ca3bdee393']);
  assert.deepEqual(iz(adres), [5, 2, 686, 'f2117b85c36085a28f09e7c64f695776']);
  for (let maske = 0; maske < 8; maske++) assert.equal(K.matris('a', { maske }).maske, maske);
  assert.notEqual(hex(K.matris(adres).hucre), hex(K.matris(`${adres}!`).hucre));
  // SVG yolu: çizilen kareler matrisle birebir aynı; çevrede 4 modül açık boşluk
  const m = K.matris(adres); const y = K.yol(m); assert.equal(y.boyut, m.boyut + 8); assert.match(y.d, /^(?:M\d+ \d+h\d+v1h-\d+z)+$/);
  const cizim = new Uint8Array(m.hucre.length); for (const [, x, yy, en] of y.d.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)) for (let i = 0; i < Number(en); i++) cizim[(Number(yy) - 4) * m.boyut + Number(x) - 4 + i] += 1;
  assert.equal(hex(cizim), hex(m.hucre)); assert.equal(K.yol(m, 2).boyut, m.boyut + 4);
  assert.doesNotMatch(src('renderer/karekod.js'), /\b(?:document|window|fetch|XMLHttpRequest|store|bridge|require)\b\s*[.(]/, 'saf hesap: DOM, ağ ve depo yok');
});

/* ================= 5) Ayarlar bölümü ve yayıncı (masaüstü) ================= */
const ADRES = `http://192.168.1.23:4321/AAAAAAAAAAAAAAAAAAAAAA/#${'k'.repeat(43)}`;
const KAPALI = { acik: false, adresler: [], istemci: 0, port: 0 };
const masaustu = (ek = {}) => sayfaAc({ seed: { audioSource: 'both' }, invoke: { 'ekran2-ac': () => ({ acik: true, port: 4321, istemci: 0, adresler: [ADRES, ADRES.replace('192.168.1.23', '10.0.0.7')] }), 'ekran2-kapat': () => KAPALI, 'ekran2-bilgi': () => KAPALI, ...ek } });
const durumYazisi = (h) => h.el('ekran2Kutu').querySelector('[role=status]').textContent;

test('Ayarlar: ikinci ekran kapalı gelir ve kapalıyken hiçbir şey gönderilmez; açınca karekod ve adres görünür, son cevap yayınlanır', async () => {
  const h = masaustu(); const kutu = h.el('ekran2Kutu');
  assert.deepEqual(kutu.querySelectorAll('button').map((b) => b.textContent), ['Telefonu İkinci Ekran Yap']); assert.equal(durumYazisi(h), 'Kapalı'); assert.equal(kutu.querySelector('svg'), null); assert.equal(kutu.querySelector('.ayar-bas').textContent, 'Telefonu ikinci ekran yap');
  assert.deepEqual(h.cagri.filter((c) => /^ekran2/.test(c[0])), [['ekran2-bilgi']], 'açılışta yalnız durum sorulur; sunucu kendiliğinden başlatılmaz');
  h.run("showCard('KDV-1 ne zaman verilir?', 'Takip eden ayın yirmi sekizine kadar veririm. Sonra tahakkuku kontrol ederim. En son ödemeyi yaparım.')"); h.ilerlet(600);
  h.run("gozSoz('takip eden ayın yirmi sekizine kadar veririm', true)"); h.ilerlet(600);
  assert.equal(h.giden('ekran2-durum').length, 0, 'kapalıyken cevap toplanmaz ve gönderilmez');

  const dugme = h.dugme('ekran2Kutu', 'Telefonu İkinci Ekran Yap'); assert.equal(await h.bitir(dugme.onclick()), true);
  assert.deepEqual(h.cagri.filter((c) => /^ekran2/.test(c[0])).map((c) => c[0]), ['ekran2-bilgi', 'ekran2-ac']); assert.match(h.toast(), /İkinci ekran açık: karekodu telefonla okut/);
  assert.equal(dugme.textContent, 'İkinci Ekranı Kapat'); assert.ok(dugme.classList.contains('auto-on')); assert.equal(durumYazisi(h), 'Açık: telefon bekleniyor');
  const svg = kutu.querySelector('svg'); assert.ok(svg, 'karekod çizildi'); const beklenen = K.yol(K.matris(ADRES), 4);
  assert.equal(svg.querySelector('path').getAttribute('d'), beklenen.d, 'karekod gösterilen adresi taşır'); assert.equal(svg.getAttribute('viewBox'), `0 0 ${beklenen.boyut} ${beklenen.boyut}`); assert.equal(svg.querySelector('rect').getAttribute('fill'), '#fff', 'koyu temada da beyaz zemin');
  assert.equal(kutu.querySelector('.ekran2-adres').textContent, ADRES); assert.deepEqual(kutu.querySelectorAll('button').map((b) => b.textContent), ['İkinci Ekranı Kapat', '192.168.1.23', '10.0.0.7']);
  assert.deepEqual(duz(h.giden('ekran2-durum')), [['ekran2-durum', { k: 1, r: h.el('answerBox').querySelector('.radar').textContent, b: '', u: '', c: ['Takip eden ayın yirmi sekizine kadar veririm.', 'Sonra tahakkuku kontrol ederim.', 'En son ödemeyi yaparım.'], i: null }]], 'açılır açılmaz ekrandaki son cevap gider');
  assert.ok(!JSON.stringify(h.giden('ekran2-durum')).includes('KDV-1 ne zaman'), 'soru metni gönderilmez');

  // Başka ağ adresi seçilince karekod değişir
  h.dugme('ekran2Kutu', '10.0.0.7').onclick(); assert.equal(kutu.querySelector('.ekran2-adres').textContent, ADRES.replace('192.168.1.23', '10.0.0.7')); assert.equal(kutu.querySelector('svg').querySelector('path').getAttribute('d'), K.yol(K.matris(ADRES.replace('192.168.1.23', '10.0.0.7')), 4).d);
  assert.ok(h.dugme('ekran2Kutu', '10.0.0.7').classList.contains('auto-on')); assert.equal(duz(h.run('ekran2Durum()')).adres, ADRES.replace('192.168.1.23', '10.0.0.7'));

  // Yeni cevap: kart numarası artar; değişmeyen durum yeniden gönderilmez
  h.run("showCard('Kur farkı?', 'Dönem sonunda değerlerim. Farkı 646 ya da 656 hesaba alırım.')"); h.ilerlet(600);
  assert.equal(h.giden('ekran2-durum').length, 2); assert.deepEqual([h.giden('ekran2-durum')[1][1].k, duz(h.giden('ekran2-durum')[1][1].c)], [2, ['Dönem sonunda değerlerim.', 'Farkı 646 ya da 656 hesaba alırım.']]);
  h.run('gozKart(answerBox.lastElementChild)'); h.ilerlet(600); assert.equal(h.giden('ekran2-durum').length, 2, 'aynı durum bir kez gider');

  // Bağlı telefon sayısı ana süreçten gelir; söz takibi yalnız telefon bağlıyken yayınlanır
  h.run("gozSoz('dönem sonunda değerlerim', true)"); h.ilerlet(600); assert.equal(h.giden('ekran2-durum').length, 2, 'telefon bağlı değilken söz takibi hesaplanmaz');
  h.yay('ekran2-olay', { acik: true, istemci: 1 }); assert.equal(durumYazisi(h), '1 telefon bağlı');
  h.run("gozSoz('dönem sonunda değerlerim', true)"); h.ilerlet(600); assert.deepEqual(duz(h.giden('ekran2-durum').at(-1)[1].i), [0, 1]);
  h.run("gozSoz('farkı altı yüz kırk altı', false)"); h.ilerlet(600); const i = duz(h.giden('ekran2-durum').at(-1)[1].i); assert.equal(i[0], 1, 'okunan cümle telefona bildirilir'); assert.ok(i[1] > 0 && i[1] < 1);

  // Kapat: karekod silinir, yayın durur
  const once = h.giden('ekran2-durum').length; assert.equal(await h.bitir(dugme.onclick()), false);
  assert.equal(h.cagri.filter((c) => /^ekran2/.test(c[0])).at(-1)[0], 'ekran2-kapat'); assert.equal(dugme.textContent, 'Telefonu İkinci Ekran Yap'); assert.equal(durumYazisi(h), 'Kapalı'); assert.equal(kutu.querySelector('svg'), null); assert.equal(kutu.querySelector('.ekran2-adres'), null);
  h.run("showCard('Üçüncü soru?', 'Kapalıyken verilen cevap.')"); h.ilerlet(600); assert.equal(h.giden('ekran2-durum').length, once, 'kapatınca yayın durur');
  assert.deepEqual(duz(h.run('ekran2Durum()')), { acik: false, istemci: 0, adres: '' });
});

test('Ayarlar: sunucu açılamazsa neden gösterilir ve kapalı kalır; ana süreç kapatırsa arayüz de kapanır; yeniden yüklemede gerçek durum okunur; ağ yoksa uyarır', async () => {
  const h = masaustu({ 'ekran2-ac': () => { throw new Error('İkinci ekran başlatılamadı: EACCES'); } }); const dugme = h.dugme('ekran2Kutu', 'Telefonu İkinci Ekran Yap');
  assert.equal(await h.bitir(dugme.onclick()), false); assert.match(h.toast(), /İkinci ekran: İkinci ekran başlatılamadı: EACCES/); assert.equal(durumYazisi(h), 'Kapalı'); assert.equal(dugme.disabled, false); assert.equal(h.giden('ekran2-durum').length, 0);
  const a = masaustu(); await a.bitir(a.dugme('ekran2Kutu', 'Telefonu İkinci Ekran Yap').onclick()); assert.equal(durumYazisi(a), 'Açık: telefon bekleniyor');
  a.yay('ekran2-olay', { acik: false, istemci: 0 }); assert.equal(durumYazisi(a), 'Kapalı'); assert.equal(a.el('ekran2Kutu').querySelector('svg'), null); a.yay('ekran2-olay', null);
  const y = masaustu({ 'ekran2-bilgi': () => ({ acik: true, port: 4321, istemci: 2, adresler: [ADRES] }) }); await y.tik(); await y.tik();
  assert.equal(durumYazisi(y), '2 telefon bağlı'); assert.ok(y.el('ekran2Kutu').querySelector('svg'), 'Ctrl+R sonrası açık sunucunun karekodu yeniden görünür'); assert.equal(y.el('ekran2Kutu').querySelectorAll('button').length, 1, 'tek adreste seçenek düğmesi yok');
  const agsiz = masaustu({ 'ekran2-ac': () => ({ acik: true, port: 4321, istemci: 0, adresler: [] }) }); await agsiz.bitir(agsiz.dugme('ekran2Kutu', 'Telefonu İkinci Ekran Yap').onclick());
  assert.match(agsiz.el('ekran2Kutu').textContent, /Yerel ağ adresi bulunamadı/); assert.equal(agsiz.el('ekran2Kutu').querySelector('svg'), null);
  const uzun = masaustu({ 'ekran2-ac': () => ({ acik: true, port: 4321, istemci: 0, adresler: [`${ADRES}${'x'.repeat(80)}`] }) }); await uzun.bitir(uzun.dugme('ekran2Kutu', 'Telefonu İkinci Ekran Yap').onclick());
  assert.match(uzun.el('ekran2Kutu').textContent, /Karekod çizilemedi; adresi telefona elle yaz/); assert.equal(uzun.el('ekran2Kutu').querySelector('.ekran2-adres').textContent.length, ADRES.length + 80, 'karekod çizilemese de adres görünür');
});

test('Telefon sürümünde (PWA) bölüm yoktur: telefon sunucu olamaz; köprüye hiçbir ikinci ekran çağrısı gitmez', () => {
  const m = sayfaAc({ mobil: true });
  assert.equal(m.el('ekran2Kutu').children.length, 0, 'başlığı da yok: Ayarlar\'da boş bölüm kalmaz'); assert.ok(!/ikinci ekran/i.test(m.el('settings').textContent)); assert.equal(m.run('typeof window.ekran2Durum'), 'undefined'); assert.deepEqual(m.cagri.filter((c) => /^ekran2/.test(c[0])), []);
  m.run("showCard('Soru?', 'Cevap bir. Cevap iki.')"); m.ilerlet(600); assert.equal(m.giden('ekran2-durum').length, 0);
});

/* ================= 6) Bağlantılar ve kırmızı çizgiler ================= */
test('Ana süreç: sunucu yalnız ana pencereden ve istenince açılır; uygulama kapanırken durur; köprüde yalnız dört kanal vardır', async () => {
  const m = main(); m.run("process.env = { COPILOT_EKRAN2_BAGLA: '127.0.0.1' }"); // test yalnız bu bilgisayarı dinler
  assert.equal(m.run('ikinciEkran'), null, 'açılışta modül yüklenmez, port dinlenmez'); assert.deepEqual(duz(await m.ipc['ekran2-bilgi']({})), KAPALI); assert.deepEqual(duz(await m.ipc['ekran2-kapat']({})), KAPALI); assert.equal(m.run('ikinciEkran'), null);
  m.ipc['ekran2-durum']({}, { k: 1, c: ['Sunucu yokken gelen durum.'] }); assert.equal(m.run('ikinciEkran'), null, 'durum iletisi sunucuyu başlatmaz');
  for (const kanal of ['ekran2-ac', 'ekran2-kapat', 'ekran2-bilgi']) await assert.rejects(m.ipc[kanal]({ sender: {} }), /İzin verilmeyen pencere/, `${kanal}: yabancı pencere`);
  assert.equal(m.run('ikinciEkran'), null, 'yabancı pencere sunucuyu açamaz');
  try {
    const b = await m.ipc['ekran2-ac']({}); const adres = b.adresler[0].match(ADRES_BICIMI); assert.ok(adres, 'COPILOT_EKRAN2_BAGLA=127.0.0.1 → yalnız yerel adres'); assert.equal(b.adresler.length, 1);
    const a = await akisAc(Number(adres[1]), `/${adres[2]}/akis`);
    try {
      m.ipc['ekran2-durum']({}, { k: 4, c: ['Ana süreçten geçen cevap.'], gmKey: 'gizli' }); await bekle(() => a.veriler.length === 1, 'ana süreçten ileti');
      assert.deepEqual(E2.sifreCoz(Buffer.from(adres[3], 'base64url'), a.veriler[0]), { k: 4, r: '', b: '', u: '', c: ['Ana süreçten geçen cevap.'], i: null, s: 1 });
      m.ipc['ekran2-durum']({ sender: {} }, { k: 5, c: ['Yabancı pencereden gelen metin.'] }); await new Promise((r) => setTimeout(r, 80)); assert.equal(a.veriler.length, 1, 'yabancı pencere telefona veri gönderemez');
      await assert.rejects(m.ipc['ekran2-kapat']({ sender: {} }), /İzin verilmeyen pencere/); assert.deepEqual(duz(await m.ipc['ekran2-bilgi']({})).adresler, b.adresler, 'yabancı pencere kapatamaz');
      try { m.olay['will-quit'](); } catch { /* sahte ortamda kısayol kaydı yok */ }
      await bekle(() => a.bitti, 'çıkışta akış kapanır'); assert.deepEqual(duz(await m.ipc['ekran2-bilgi']({})), KAPALI);
    } finally { a.kapat(); }
  } finally { await m.ipc['ekran2-kapat']({}); }
  const index = src('index.js');
  assert.equal((index.match(/require\('\.\/main\/ikinci_ekran\.js'\)/g) || []).length, 1); assert.match(index, /function ikinciEkranKur\(\) \{\n  if \(!ikinciEkran\) \{\n    ikinciEkran = require\('\.\/main\/ikinci_ekran\.js'\)\.olustur\(/, 'tembel yükleme');
  assert.match(index, /bagla: \(process\.env \|\| \{\}\)\.COPILOT_EKRAN2_BAGLA === '127\.0\.0\.1' \? '127\.0\.0\.1' : '0\.0\.0\.0'/);
  assert.match(index, /app\.on\('will-quit', \(\) => \{\n\s*if \(ikinciEkran\) ikinciEkran\.kapat\(\);/, 'çıkışta sunucu durur');
  for (const kanal of ['ekran2-ac', 'ekran2-kapat', 'ekran2-bilgi']) assert.match(index, new RegExp(`safeHandle\\('${kanal}', anaPencereden\\(`)); assert.match(index, /safeOn\('ekran2-durum', anaPencereden\(/);
  const preload = src('preload.js'); const liste = (ad) => (preload.match(new RegExp(`const ${ad} = new Set\\(\\[([\\s\\S]*?)\\]\\)`)) || ['', ''])[1];
  assert.match(liste('SEND'), /'ekran2-durum'/); assert.match(liste('INVOKE'), /'ekran2-ac', 'ekran2-kapat', 'ekran2-bilgi'/); assert.match(liste('RECEIVE'), /'ekran2-olay'/);
  assert.deepEqual([...new Set(preload.match(/'ekran2-[a-z]+'/g))].sort(), ["'ekran2-ac'", "'ekran2-bilgi'", "'ekran2-durum'", "'ekran2-kapat'", "'ekran2-olay'"]);
  assert.match(src('e2e/ortam.js'), /process\.env\.COPILOT_EKRAN2_BAGLA = '127\.0\.0\.1';/, 'pencere testleri ağa açılmaz');
});

test('Kırmızı çizgiler: yeni dosyalarda innerHTML / eval / satır içi betik yok; telefon bilgisayara komut gönderemez; dosyalar pakete girer', () => {
  const yeni = ['main/ikinci_ekran.js', 'main/ikinci_ekran_sifre.js', 'main/ikinci_ekran_istemci.js', 'renderer/ikinci_ekran.js', 'renderer/karekod.js'];
  for (const f of yeni) assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|\beval\(|new Function\(|document\.write|setAttribute\('on|\.on[a-z]+ = "|javascript:/.test(src(f)), f);
  const istemci = src('main/ikinci_ekran_istemci.js');
  assert.doesNotMatch(istemci, /\bfetch\(|XMLHttpRequest|WebSocket|sendBeacon|\.submit\(|method:\s*'POST'/, 'telefon yalnız dinler'); assert.equal((istemci.match(/new EventSource\(/g) || []).length, 1); assert.match(istemci, /new EventSource\('akis'\)/, 'başka adrese bağlanmaz');
  assert.doesNotMatch(istemci, /location\.(?:href|assign|replace)\s*[=(]|document\.cookie|\bimport\(/); assert.doesNotMatch(istemci, /hash[^\n]*(?:textContent|console|setItem)/, 'anahtar ekrana, günlüğe ya da depoya yazılmaz');
  const sifre = src('main/ikinci_ekran_sifre.js'); assert.doesNotMatch(sifre.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, ''), /\b\d+n\b/, 'BigInt sabiti yok: eski tarayıcı dosyayı okuyup anlamlı uyarı gösterebilsin'); assert.doesNotMatch(sifre, /\b(?:document|window|require|fetch|localStorage)\b\s*[.(]/, 'saf hesap');
  const sunucu = src('main/ikinci_ekran.js'); assert.match(sunucu, /if \(req\.method !== 'GET'\) return yanit\(res, 405/); assert.match(sunucu, /crypto\.timingSafeEqual\(gelen, beklenen\)/); assert.match(sunucu, /yol = b64url\(crypto\.randomBytes\(16\)\); anahtar = crypto\.randomBytes\(32\)/);
  assert.doesNotMatch(sunucu, /req\.on\('data'|JSON\.parse\(req|Access-Control-Allow/, 'istek gövdesi okunmaz, başka kaynağa izin verilmez'); assert.doesNotMatch(sunucu, /path\.join\(kok, (?!ad\))/, 'dosya adı istekten türetilmez');
  assert.doesNotMatch(sunucu, /console\.(?:log|error|warn)\([^)]*(?:anahtar|yol\b|son\b)/, 'anahtar ve adres günlüğe yazılmaz');
  const glue = src('renderer/ikinci_ekran.js'); assert.match(glue, /if \(!kutu \|\| typeof window === 'undefined' \|\| !window\.electronAPI \|\| typeof bridge === 'undefined' \|\| !K\) return;/); assert.match(glue, /if \(!acik\) return;\n    let d;/, 'kapalıyken durum toplanmaz');
  assert.doesNotMatch(glue, /store\.get\(|gmKey|dgKey|\bhistory\b|cvText|jdText/, 'anahtar, geçmiş ve profil okunmaz');
  assert.equal((glue.match(/new MutationObserver\(/g) || []).length, 2); assert.match(glue, /function gozle\(ac\) \{\n    gozlemciler\.forEach\(\(g\) => g\.disconnect\(\)\); gozlemciler = \[\];\n    if \(!ac \|\| /, 'cevap alanı yalnız ikinci ekran açıkken izlenir');
  const html = src('index.html'); const s = (ad) => html.indexOf(`<script src="renderer/${ad}.js">`);
  assert.ok(s('gozmodu') > 0 && s('gozmodu') < s('karekod') && s('karekod') < s('ikinci_ekran') && s('ikinci_ekran') < s('yedek'), 'betik sırası: gozmodu → karekod → ikinci_ekran'); assert.ok(html.includes('id="ekran2Kutu"'));
  const paket = JSON.parse(src('package.json')); assert.ok(paket.build.files.includes('main/**/*.js') && paket.build.files.includes('renderer/**/*.js')); assert.match(paket.scripts.posttest, /node test\/ikinci_ekran\.test\.js/);
  assert.deepEqual(Object.keys(paket.dependencies || {}).filter((d) => /qr|chacha|sse|express|ws$/i.test(d)), [], 'yeni bağımlılık eklenmedi');
  assert.match(src('scripts/paket-dogrula.js'), /readdirSync\(path\.join\(kok, 'main'\)\)\.filter\(\(f\) => f\.endsWith\('\.js'\)\)\.forEach\(\(f\) => beklenen\.add\(`main\/\$\{f\}`\)\)/, 'dist:dogrula ana süreç modüllerinin pakette olduğunu da denetler');
  // Paket denetimi: ana süreç modülü pakette yoksa durur
  const P = require('../scripts/paket-dogrula.js'); const os = require('node:os'); const gecici = fs.mkdtempSync(path.join(os.tmpdir(), 'ekran2-paket-'));
  try {
    const yaz = (ad, metin) => { fs.mkdirSync(path.dirname(path.join(gecici, ad)), { recursive: true }); fs.writeFileSync(path.join(gecici, ad), metin); };
    const dosyalar = { 'index.js': 'a', 'preload.js': 'b', 'index.html': '<script src="renderer/x.js"></script>', 'renderer/x.js': 'c', 'main/ikinci_ekran.js': 'd', 'package.json': '{"version":"1.4.0","main":"index.js"}' };
    Object.entries(dosyalar).forEach(([ad, metin]) => yaz(ad, metin)); yaz('dist/app.asar', 'sahte');
    const asar = (liste) => ({ listPackage: () => liste.map((x) => `/${x}`), extractFile: (_, ad) => Buffer.from(dosyalar[ad.split(path.sep).join('/')]) });
    assert.deepEqual(P.asarDenetle({ kok: gecici, asarDosya: path.join(gecici, 'dist', 'app.asar'), asar: asar(Object.keys(dosyalar)) }), { surum: '1.4.0', dosya: 6 });
    assert.throws(() => P.asarDenetle({ kok: gecici, asarDosya: path.join(gecici, 'dist', 'app.asar'), asar: asar(Object.keys(dosyalar).filter((x) => x !== 'main/ikinci_ekran.js')) }), /Pakette yok: main\/ikinci_ekran\.js/);
  } finally { fs.rmSync(gecici, { recursive: true, force: true }); }
});

test('Kapalıyken canlı cevap alanına gözlemci eklenmez; açınca eklenir, kapatınca kaldırılır', async () => {
  const h = masaustu(); const kayit = [];
  h.ctx.MutationObserver = class { constructor() { this.no = kayit.length; kayit.push({ acik: false }); } observe(hedef) { kayit[this.no].acik = true; kayit[this.no].hedef = hedef.id; } disconnect() { kayit[this.no].acik = false; } };
  h.run("showCard('Soru?', 'Cevap bir. Cevap iki.')"); h.ilerlet(600); assert.equal(kayit.length, 0, 'kapalıyken gözlemci yok');
  const dugme = h.dugme('ekran2Kutu', 'Telefonu İkinci Ekran Yap'); await h.bitir(dugme.onclick());
  assert.deepEqual(kayit.map((k) => [k.hedef, k.acik]), [['answerBox', true], ['kurtarma', true]]);
  await h.bitir(dugme.onclick()); assert.deepEqual(kayit.map((k) => k.acik), [false, false], 'kapatınca gözlemciler ayrılır');
  await h.bitir(dugme.onclick()); assert.equal(kayit.filter((k) => k.acik).length, 2, 'yeniden açınca yenileri bağlanır'); h.yay('ekran2-olay', { acik: false, istemci: 0 }); assert.equal(kayit.filter((k) => k.acik).length, 0, 'sunucu ana süreçte kapanırsa da ayrılır');
});
