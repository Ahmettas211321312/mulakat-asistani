'use strict';
// Telefondan belge alma: şifreli parça protokolü, yerel ağ sunucusu (main/belge_kopru.js), telefondaki sayfa (main/belge_kopru_istemci.js),
// ana süreç kanalları ve Masraf → Telefondan Al ekranı (renderer/telefon_belge.js). Ağ yalnız 127.0.0.1'dir; gerçek telefon ve model yoktur.
const { test } = require('node:test'); const assert = require('node:assert/strict'); const fs = require('node:fs'); const path = require('node:path'); const http = require('node:http'); const crypto = require('node:crypto'); const vm = require('node:vm');
const K = require('../main/belge_kopru.js'); const SIFRE = require('../main/ikinci_ekran_sifre.js'); const { main } = require('./canli_ortam'); const { sayfaAc, src } = require('./sahte_sayfa');
const kok = path.join(__dirname, '..'); const duz = (x) => JSON.parse(JSON.stringify(x)); const ADRES = /^http:\/\/127\.0\.0\.1:(\d+)\/([\w-]{22})\/#([\w-]{43})$/;
const istek = (yontem, url, govde, ek = {}) => new Promise((coz, red) => { const u = new URL(url); const r = http.request({ host: u.hostname, port: u.port, path: u.pathname, method: yontem, headers: govde ? { 'Content-Length': govde.length, 'Content-Type': 'application/octet-stream', ...ek } : ek }, (res) => { const l = []; res.on('data', (c) => l.push(c)); res.on('end', () => { const metin = Buffer.concat(l).toString('utf8'); let j = null; try { j = JSON.parse(metin); } catch { /* metin */ } coz({ kod: res.statusCode, metin, j, baslik: res.headers }); }); }); r.on('error', red); r.end(govde); });
const JPG = (n) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), crypto.randomBytes(n)]); const PDF = (n) => Buffer.concat([Buffer.from('%PDF-1.7\n'), crypto.randomBytes(n)]); const kimlik = () => crypto.randomBytes(8).toString('hex');
async function ac(ek = {}) { const olay = []; const k = K.olustur({ kok, bildir: (o) => olay.push(o), bagla: '127.0.0.1', ...ek }); const b = await k.ac(); const m = b.adresler[0].match(ADRES); assert.ok(m, b.adresler[0]); return { k, olay, taban: b.adresler[0].split('#')[0], anahtar: Buffer.from(m[3], 'base64url') }; }
// Bir dosyayı telefonun yaptığı gibi parçalar ve gönderir → her parçanın yanıtı
async function gonder(o, veri, tur, ad, id = kimlik()) { const n = Math.ceil(veri.length / K.SINIR.parca); const l = []; for (let i = 0; i < n; i++) l.push(await istek('POST', `${o.taban}b`, K.parcaKur(o.anahtar, { k: id, i, n, b: veri.length, tur, ad }, veri.subarray(i * K.SINIR.parca, (i + 1) * K.SINIR.parca)))); return { id, l, son: l.at(-1) }; }

test('Parça: şifreli ve kimlik doğrulamalı; tek bit değişse, anahtar ya da ek veri farklı olsa açılmaz; başlık alan alan denetlenir', () => {
  const a = crypto.randomBytes(32); const h = { k: 'a'.repeat(16), i: 0, n: 1, b: 5, tur: 'image/jpeg', ad: 'fiş.jpg' }; const p = K.parcaKur(a, h, Buffer.from('merha')); const c = K.parcaAc(a, p);
  assert.deepEqual(c.baslik, h); assert.equal(c.veri.toString(), 'merha'); assert.ok(!p.includes(Buffer.from('merha')) && !p.includes(Buffer.from('fiş')), 'açık metin pakette yok'); assert.notDeepEqual(K.parcaKur(a, h, Buffer.from('merha')), p, 'her parça rastgele nonce ile');
  for (let i = 0; i < p.length; i += 7) { const b = Buffer.from(p); b[i] ^= 1; assert.equal(K.parcaAc(a, b), null, `${i}. bayt`); } assert.equal(K.parcaAc(crypto.randomBytes(32), p), null); assert.equal(K.parcaAc(a, p.subarray(0, 20)), null); assert.equal(K.parcaAc(a, 'metin'), null);
  assert.equal(K.parcaAc(a, Buffer.from(SIFRE.muhurle(a, crypto.randomBytes(12), Buffer.from('xx'), SIFRE.EK))), null, 'ikinci ekranın ek verisiyle mühürlenen ileti belge sayılmaz'); assert.equal(K.parcaAc(a, Buffer.alloc(K.SINIR.parca + K.SINIR.baslik + 31)), null, 'sınırı aşan paket açılmaya çalışılmaz');
  assert.equal(K.parcaAc(a, Buffer.from(SIFRE.muhurle(a, crypto.randomBytes(12), Buffer.from([0, 5, 123, 125, 1, 2, 3]), K.EK))), null, 'başlık boyu veriyi aşıyor'); assert.equal(K.parcaAc(a, Buffer.from(SIFRE.muhurle(a, crypto.randomBytes(12), Buffer.concat([Buffer.from([0, 2]), Buffer.from('[]x')]), K.EK))), null, 'başlık nesne değil');
  assert.throws(() => K.parcaKur(a, { ad: 'x'.repeat(900) }, Buffer.alloc(1)), /Başlık çok uzun/);
  const iyi = { k: 'a1b2c3d4e5f60718', i: 0, n: 2, b: 200000, tur: 'application/pdf', ad: 'x.pdf' }; assert.deepEqual(K.baslikTemiz({ ...iyi, fazla: 1, __proto__: { z: 1 } }), iyi);
  for (const kotu of [{ k: 'KISA' }, { k: 'g'.repeat(16) }, { n: 0 }, { n: K.SINIR.parcaSayisi + 1 }, { i: 2 }, { i: -1 }, { i: 0.5 }, { b: 0 }, { b: K.SINIR.dosya + 1 }, { tur: 'image/gif' }, { tur: 'text/html' }, { tur: 'constructor' }]) assert.equal(K.baslikTemiz({ ...iyi, ...kotu }), null, JSON.stringify(kotu));
});

test('Dosya adı ve tür: yol ayırıcı ve denetim karakteri temizlenir, uzantı türden gelir; tür ilk baytlarla doğrulanır', () => {
  assert.equal(K.adTemiz('../../etc/passwd', 'image/jpeg'), 'etc passwd.jpg'); assert.equal(K.adTemiz('C:\\Users\\a\\fiş<1>.JPG', 'image/jpeg'), 'C Users a fiş 1.jpg'); assert.equal(K.adTemiz('rapor.exe', 'application/pdf'), 'rapor.pdf'); assert.equal(K.adTemiz('', 'image/png'), 'belge.png'); assert.equal(K.adTemiz(null, 'image/webp'), 'belge.webp'); assert.equal(K.adTemiz('...', 'image/png'), 'belge.png');
  assert.equal(K.adTemiz(`a\u0000b\nc${'x'.repeat(300)}`, 'image/jpeg').length <= K.SINIR.ad, true); assert.ok(!/[\u0000-\u001f<>:"/\\|?*]/.test(K.adTemiz('a\u0000b\n<c>:"/\\|?*', 'image/jpeg')));
  assert.ok(K.turDogru('image/jpeg', JPG(20)) && K.turDogru('application/pdf', PDF(20)) && K.turDogru('image/png', Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(8)])) && K.turDogru('image/webp', Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(4)])));
  assert.ok(!K.turDogru('application/pdf', JPG(20)) && !K.turDogru('image/jpeg', PDF(20)) && !K.turDogru('image/png', Buffer.from('<script>alert(1)</script>')) && !K.turDogru('image/jpeg', Buffer.from([0xff, 0xd8])) && !K.turDogru('text/html', PDF(20)));
});

test('Sunucu: adres rastgeledir; sayfa, stil ve betikler sıkı başlıklarla gelir; yolu bilmeyene 404, başka yönteme 405; kapalıyken port dinlenmez', async () => {
  const o = await ac(); const o2 = await ac();
  try {
    assert.notEqual(o.taban, o2.taban); assert.ok(!o.anahtar.equals(o2.anahtar), 'her açılışta yeni yol ve anahtar'); assert.deepEqual(duz(await o.k.ac()).adresler, duz(o.k.durum()).adresler, 'ikinci aç aynı sunucuyu verir');
    const s = await istek('GET', o.taban); assert.equal(s.kod, 200); assert.match(s.baslik['content-type'], /text\/html/); assert.equal(s.baslik['content-security-policy'], K.CSP); assert.equal(s.baslik['cache-control'], 'no-store'); assert.equal(s.baslik['x-content-type-options'], 'nosniff'); assert.equal(s.baslik['x-frame-options'], 'DENY'); assert.equal(s.baslik['referrer-policy'], 'no-referrer');
    assert.match(K.CSP, /^default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'$/); assert.ok(s.metin.includes('id="cekBtn"') && s.metin.includes('capture="environment"') && !/\son\w+="|<script>[^<]/.test(s.metin), 'satır içi betik ve olay yok');
    assert.equal((await istek('GET', `${o.taban}i.js`)).metin, src('main/belge_kopru_istemci.js')); assert.equal((await istek('GET', `${o.taban}k.js`)).metin, src('main/ikinci_ekran_sifre.js')); assert.match((await istek('GET', `${o.taban}s.css`)).baslik['content-type'], /text\/css/);
    const kokAdres = o.taban.replace(/\/[^/]+\/$/, '/'); for (const yol of ['', 'yanlis/', `${'A'.repeat(22)}/`, `${o.taban.split('/')[3]}`, `${o.taban.split('/')[3]}/x/y`, `${o.taban.split('/')[3]}/../index.js`]) { const r = await istek('GET', `${kokAdres}${yol}`); assert.equal(r.kod, 404, yol); assert.equal(r.metin, ''); }
    assert.equal((await istek('GET', `${o.taban}b`)).kod, 404, 'yazma ucu okunmaz'); assert.equal((await istek('POST', `${o.taban}i.js`, Buffer.alloc(40))).kod, 404); assert.equal((await istek('PUT', o.taban, Buffer.alloc(40))).kod, 405); assert.equal((await istek('DELETE', `${o.taban}b`)).kod, 405); assert.equal((await istek('POST', `${kokAdres}yanlis/b`, Buffer.alloc(40))).kod, 404, 'yolu bilmeyen istek hiç açılmaz');
    assert.equal(s.baslik['access-control-allow-origin'], undefined, 'başka kaynağa izin yok');
  } finally { o.k.temizle(); o2.k.temizle(); }
  assert.deepEqual(duz(o.k.durum()), { acik: false, adresler: [], port: 0, bekleyen: 0, alinan: 0 }); await assert.rejects(istek('GET', o.taban), /ECONNREFUSED/, 'kapatılınca port dinlenmez');
});

test('Aktarım: çok parçalı belge kutuya birebir düşer ve bildirilir; tekrar oynatma, sıra dışı parça, sahte tür ve yanlış boy reddedilir', async () => {
  const o = await ac();
  try {
    const veri = JPG(250000); const g = await gonder(o, veri, 'image/jpeg', '../../fiş<1>.JPG'); assert.equal(g.l.length, 3); assert.deepEqual(g.l.map((r) => [r.kod, r.j.bitti]), [[200, false], [200, false], [200, true]]);
    assert.deepEqual(duz(o.k.liste()).map((x) => [x.id, x.ad, x.tur, x.boy]), [[g.id, 'fiş 1.jpg', 'image/jpeg', veri.length]]); assert.ok(Buffer.from(o.k.al(g.id).veri).equals(veri), 'bayt bayt aynı'); assert.deepEqual(duz(o.olay.at(-1)), { acik: true, bekleyen: 1, alinan: 1, son: { ad: 'fiş 1.jpg', boy: veri.length } });
    const kopya = o.k.al(g.id); kopya.veri.fill(0); assert.ok(Buffer.from(o.k.al(g.id).veri).equals(veri), 'arayüze kopya gider; kutudaki belge değişmez'); assert.throws(() => o.k.al('yok'), /gelen kutusunda yok/);
    // Yeniden oynatma ve sıra
    assert.deepEqual((await gonder(o, veri.subarray(0, 50), 'image/jpeg', 'x', g.id)).son.j, { hata: 'bitmis' }, 'biten aktarımın kimliği yeniden kabul edilmez');
    const p = (h, v) => istek('POST', `${o.taban}b`, K.parcaKur(o.anahtar, h, v)); const id = kimlik(); assert.deepEqual((await p({ k: id, i: 1, n: 2, b: 150000, tur: 'image/jpeg', ad: 'x' }, veri.subarray(0, 100))).j, { hata: 'sira' }, 'ilk parça gelmeden ikinci');
    const id2 = kimlik(); const ilk = K.parcaKur(o.anahtar, { k: id2, i: 0, n: 2, b: 150000, tur: 'image/jpeg', ad: 'x' }, veri.subarray(0, K.SINIR.parca)); assert.equal((await istek('POST', `${o.taban}b`, ilk)).kod, 200); assert.deepEqual((await istek('POST', `${o.taban}b`, ilk)).j, { hata: 'sira' }, 'aynı parça ikinci kez'); assert.deepEqual((await p({ k: id2, i: 1, n: 2, b: 150000, tur: 'image/jpeg', ad: 'x' }, veri.subarray(0, 10))).j, { hata: 'bitmis' }, 'sıra bozulunca aktarım düşer');
    const id3 = kimlik(); assert.deepEqual((await p({ k: id3, i: 0, n: 2, b: 150000, tur: 'image/jpeg', ad: 'x' }, veri.subarray(0, 500))).j, { hata: 'sira' }, 'son parça dışındakiler tam boyda olmalı');
    assert.deepEqual((await gonder(o, veri.subarray(0, 60), 'application/pdf', 'sahte.pdf')).son.j, { hata: 'tur' }, 'JPEG baytları PDF diye geçemez'); assert.deepEqual((await gonder(o, Buffer.from('<script>alert(1)</script>'.repeat(3)), 'image/png', 'x.png')).son.j, { hata: 'tur' });
    assert.deepEqual((await p({ k: kimlik(), i: 0, n: 1, b: 9999, tur: 'image/jpeg', ad: 'x' }, veri.subarray(0, 100))).j, { hata: 'boy' }, 'beyan edilen boy tutmuyor'); assert.equal((await p({ k: kimlik(), i: 0, n: 1, b: 100, tur: 'image/gif', ad: 'x' }, veri.subarray(0, 100))).kod, 403, 'bozuk başlık');
    assert.equal(o.k.liste().length, 1, 'reddedilenlerin hiçbiri kutuya girmedi'); assert.equal((await gonder(o, PDF(5000), 'application/pdf', 'fatura.pdf')).son.j.bitti, true); assert.deepEqual(duz(o.k.liste()).map((x) => x.ad), ['fiş 1.jpg', 'fatura.pdf']);
    // Gövde sınırı ve bozuk istek
    assert.equal((await istek('POST', `${o.taban}b`, Buffer.alloc(K.SINIR.parca + 2000))).kod, 413); assert.equal((await istek('POST', `${o.taban}b`, Buffer.alloc(10))).kod, 413);
    // Sil ve kapat: kapatınca kutu durur, sunucu durur; temizle kutuyu da siler
    assert.equal(duz(o.k.sil(g.id)).bekleyen, 1); assert.equal(o.k.sil('yok').bekleyen, 1); const kapali = duz(o.k.kapat()); assert.deepEqual([kapali.acik, kapali.bekleyen, kapali.adresler], [false, 1, []]); assert.equal(o.k.liste().length, 1, 'bekleyen belge sunucu kapalıyken de işlenebilir'); assert.ok(o.k.al(o.k.liste()[0].id).veri.length > 5000);
  } finally { o.k.temizle(); } assert.equal(o.k.liste().length, 0);
});

test('Sınırlar: yanlış anahtarla 24 istek sunucuyu kapatır (kutu durur); kutu dolunca yeni belge alınmaz; yarım kalan aktarım 60 sn sonra düşer; dakikada 240 parça', async () => {
  // 1) Anahtarı bilmeyen biri: her istek 403, 24.'de sunucu kendini kapatır ve nedeni bildirir
  let o = await ac(); try {
    await gonder(o, JPG(900), 'image/jpeg', 'iyi.jpg'); const sahte = crypto.randomBytes(32); for (let i = 0; i < K.SINIR.gecersiz - 1; i++) assert.equal((await istek('POST', `${o.taban}b`, K.parcaKur(sahte, { k: kimlik(), i: 0, n: 1, b: 100, tur: 'image/jpeg', ad: 'x' }, JPG(96)))).kod, 403);
    assert.equal(o.k.durum().acik, true); assert.equal((await istek('POST', `${o.taban}b`, crypto.randomBytes(300))).kod, 403); assert.equal(o.k.durum().acik, false, 'art arda geçersiz istekte sunucu kapanır'); assert.match(o.olay.at(-1).neden, /Çok sayıda geçersiz istek/); assert.equal(o.k.liste().length, 1, 'daha önce gelen belge kaybolmaz');
  } finally { o.k.temizle(); }
  // 2) Kutu sınırı: 20 belge
  o = await ac(); try {
    for (let i = 0; i < K.SINIR.kutu; i++) assert.equal((await gonder(o, JPG(200), 'image/jpeg', `f${i}.jpg`)).son.kod, 200); assert.deepEqual((await gonder(o, JPG(200), 'image/jpeg', 'fazla.jpg')).son.j, { hata: 'dolu' }); assert.equal(o.k.liste().length, K.SINIR.kutu);
    o.k.sil(o.k.liste()[0].id); assert.equal((await gonder(o, JPG(200), 'image/jpeg', 'yer-acildi.jpg')).son.kod, 200);
  } finally { o.k.temizle(); }
  // 3) Zaman aşımı ve eşzamanlı aktarım sınırı (saat elle ilerletilir)
  let saat = 1000000; o = await ac({ simdi: () => saat }); try {
    const v = JPG(150000); const p = (id, i) => istek('POST', `${o.taban}b`, K.parcaKur(o.anahtar, { k: id, i, n: 2, b: v.length, tur: 'image/jpeg', ad: 'x' }, v.subarray(i * K.SINIR.parca, (i + 1) * K.SINIR.parca)));
    const [a, b, c, d] = [kimlik(), kimlik(), kimlik(), kimlik()]; for (const id of [a, b, c]) assert.equal((await p(id, 0)).kod, 200); assert.deepEqual((await p(d, 0)).j, { hata: 'mesgul' }, 'aynı anda en çok 3 aktarım');
    saat += K.SINIR.bekleMs + 1; assert.deepEqual((await p(a, 1)).j, { hata: 'bitmis' }, 'yarım kalan aktarım süresi dolunca düşer'); assert.equal((await p(d, 0)).kod, 200, 'yer açıldı'); assert.equal((await p(d, 1)).j.bitti, true); assert.equal(o.k.liste().length, 1);
    // 4) Hız sınırı: aynı dakikada 240 parçadan sonrası 429
    saat += 120000; let son = null; for (let i = 0; i < K.SINIR.dakikada + 1; i++) son = await istek('POST', `${o.taban}b`, Buffer.alloc(8)); assert.equal(son.kod, 429); assert.deepEqual(son.j, { hata: 'hiz' }); saat += 61000; assert.equal((await istek('POST', `${o.taban}b`, Buffer.alloc(8))).kod, 413, 'pencere dolunca sayaç sıfırlanır');
  } finally { o.k.temizle(); }
});

/* ---------- Telefondaki sayfa betiği: gerçek dosya, sahte sayfa, gerçek sunucu ---------- */
function telefon(adres) {
  const [taban, anahtar] = adres.split('#'); const olay = {}; const ogeler = {};
  const oge = (id) => (ogeler[id] ||= { id, disabled: false, hidden: false, textContent: '', className: '', style: {}, value: '', files: [], children: [], get firstChild() { return this.children[0] || null; }, get lastChild() { return this.children.at(-1) || null; }, addEventListener(k, f) { (olay[`${id}:${k}`] ||= []).push(f); }, click() {}, appendChild(c) { this.children.push(c); return c; }, insertBefore(c) { this.children.unshift(c); return c; }, removeChild(c) { this.children.splice(this.children.indexOf(c), 1); } });
  const gidenler = []; const zaman = [];
  const ctx = vm.createContext({ console, BigInt, TextEncoder, atob, Uint8Array, Array, Math, JSON, Promise, Error, String, Number, setTimeout: (f) => { zaman.push(f); return 0; },
    FileReader: class { readAsArrayBuffer(b) { Promise.resolve().then(() => { this.result = b.buf.buffer.slice(b.buf.byteOffset, b.buf.byteOffset + b.buf.byteLength); this.onload(); }); } },
    document: { getElementById: oge, createElement: () => ({ textContent: '', className: '', children: [], appendChild(c) { this.children.push(c); } }), addEventListener() {}, visibilityState: 'visible' } });
  ctx.self = ctx; ctx.location = { hash: `#${anahtar}` }; ctx.crypto = crypto.webcrypto; ctx.navigator = {};
  ctx.fetch = async (yol, o = {}) => { gidenler.push([yol, o.method || 'GET', o.body ? o.body.length : 0, o]); const r = await istek(o.method || 'GET', `${taban}${yol}`, o.body ? Buffer.from(o.body) : undefined); return { ok: r.kod >= 200 && r.kod < 300, status: r.kod, json: async () => { if (!r.j) throw new Error('json değil'); return r.j; } }; };
  new vm.Script(src('main/ikinci_ekran_sifre.js'), { filename: 'k.js' }).runInContext(ctx); new vm.Script(src('main/belge_kopru_istemci.js'), { filename: 'i.js' }).runInContext(ctx);
  const sec = (id, dosyalar) => { oge(id).files = dosyalar; olay[`${id}:change`].forEach((f) => f()); }; const bekle = async (kosul, ad) => { for (let i = 0; i < 400; i++) { if (kosul()) return; await new Promise((r) => setTimeout(r, 10)); zaman.splice(0).forEach((f) => f()); } throw new Error(`Beklenen olmadı: ${ad}`); };
  return { oge, sec, bekle, gidenler, ctx };
}
test('Telefondaki sayfa: seçilen PDF ve küçük görsel parçalanıp şifreli gider, bilgisayara birebir düşer; yalnız kendi sunucusuna istek atar', async () => {
  const o = await ac();
  try {
    const t = telefon(o.k.durum().adresler[0]); await t.bekle(() => t.oge('baglanti').textContent === 'Bilgisayara bağlı', 'bağlantı'); assert.equal(t.oge('cekBtn').disabled, false);
    const pdf = PDF(230000); const jpg = JPG(5000); t.sec('dosya', [{ name: 'Fatura Kasım.pdf', type: 'application/pdf', size: pdf.length, buf: pdf }, { name: 'fis.jpg', type: 'image/jpeg', size: jpg.length, buf: jpg }]);
    await t.bekle(() => /2 belge bilgisayara gönderildi/.test(t.oge('durum').textContent), `gönderim: ${t.oge('durum').textContent}`); assert.equal(t.oge('durum').className, 'iyi');
    const l = duz(o.k.liste()); assert.deepEqual(l.map((x) => [x.ad, x.tur, x.boy]), [['Fatura Kasım.pdf', 'application/pdf', pdf.length], ['fis.jpg', 'image/jpeg', jpg.length]]); assert.ok(Buffer.from(o.k.al(l[0].id).veri).equals(pdf) && Buffer.from(o.k.al(l[1].id).veri).equals(jpg));
    const post = t.gidenler.filter((g) => g[1] === 'POST'); assert.equal(post.length, 4, '3 parça PDF + 1 parça görsel'); assert.ok(post.every((g) => g[0] === 'b' && g[3].credentials === 'omit' && g[3].redirect === 'error' && g[3].cache === 'no-store')); assert.ok(t.gidenler.every((g) => ['b', 's.css'].includes(g[0])), 'başka adrese istek yok');
    assert.ok(!post.some((g) => Buffer.from(g[3].body).includes(Buffer.from('%PDF')) || Buffer.from(g[3].body).includes(Buffer.from('Fatura'))), 'ağdan geçen gövdede açık metin yok'); assert.equal(t.oge('liste').children.length, 2);
    // Kabul edilmeyen tür, 8 MB üstü dosya ve kapatılmış köprü: Türkçe ve yol gösteren hata
    t.sec('dosya', [{ name: 'a.txt', type: 'text/plain', size: 5, buf: Buffer.from('merha') }]); await t.bekle(() => t.oge('durum').className === 'hata', 'tür hatası'); assert.match(t.oge('durum').textContent, /JPEG, PNG, WebP ya da PDF/);
    t.sec('dosya', [{ name: 'dev.pdf', type: 'application/pdf', size: 9 * 1024 * 1024, buf: Buffer.alloc(8) }]); await t.bekle(() => /8 MB/.test(t.oge('durum').textContent), 'boy hatası'); o.k.kapat();
    t.sec('dosya', [{ name: 'b.pdf', type: 'application/pdf', size: 20, buf: PDF(11) }]); await t.bekle(() => /Bilgisayara ulaşılamıyor/.test(t.oge('durum').textContent), 'bağlantı hatası'); assert.equal(o.k.liste().length, 2);
    const eski = telefon(`${o.taban}#${Buffer.alloc(32).toString('base64url')}`); assert.equal(eski.oge('cekBtn').disabled, false); const kisa = telefon(`${o.taban}#kisa`); assert.match(kisa.oge('durum').textContent, /karekodu yeniden okut/, 'anahtarsız adres çalışmaz');
  } finally { o.k.temizle(); }
});
test('Telefondaki sayfa: karekod eskiyse (anahtar tutmuyorsa) belge gitmez ve yeniden okutması söylenir', async () => {
  const o = await ac();
  try { const t = telefon(`${o.taban}#${crypto.randomBytes(32).toString('base64url')}`); await t.bekle(() => t.oge('baglanti').textContent === 'Bilgisayara bağlı', 'bağlantı'); t.sec('kamera', [{ name: 'fis.jpg', type: 'image/jpeg', size: 400, buf: JPG(396) }]); await t.bekle(() => t.oge('durum').className === 'hata', 'anahtar hatası'); assert.match(t.oge('durum').textContent, /Karekod eski.*karekodu yeniden okut/); assert.equal(o.k.liste().length, 0); } finally { o.k.temizle(); }
});

test('Ana süreç: köprü yalnız ana pencereden ve istenince açılır; belge yalnız ana pencereye verilir; uygulama kapanırken sunucu durur ve kutu silinir', async () => {
  const m = main(); m.run("process.env = { COPILOT_EKRAN2_BAGLA: '127.0.0.1' }"); const KAPALI = { acik: false, adresler: [], port: 0, bekleyen: 0, alinan: 0, liste: [] };
  assert.equal(m.run('belgeKopru'), null, 'açılışta modül yüklenmez, port dinlenmez'); assert.deepEqual(duz(await m.ipc['kopru-bilgi']({})), KAPALI); assert.deepEqual(duz(await m.ipc['kopru-kapat']({})), { acik: false, adresler: [], port: 0, bekleyen: 0, alinan: 0 }); assert.equal(m.run('belgeKopru'), null);
  for (const kanal of ['kopru-ac', 'kopru-kapat', 'kopru-bilgi', 'kopru-al', 'kopru-sil']) await assert.rejects(m.ipc[kanal]({ sender: {} }, 'a'.repeat(16)), /İzin verilmeyen pencere/, `${kanal}: yabancı pencere`); assert.equal(m.run('belgeKopru'), null, 'yabancı pencere sunucuyu açamaz');
  await assert.rejects(m.ipc['kopru-al']({}, 'a'.repeat(16)), /gelen kutusunda yok/);
  try {
    const b = await m.ipc['kopru-ac']({}); const adres = b.adresler[0].match(ADRES); assert.ok(adres, 'COPILOT_EKRAN2_BAGLA=127.0.0.1 → yalnız yerel adres'); assert.equal(b.adresler.length, 1); const o = { taban: b.adresler[0].split('#')[0], anahtar: Buffer.from(adres[3], 'base64url') };
    const veri = JPG(3000); const g = await gonder(o, veri, 'image/jpeg', 'fis.jpg'); assert.equal(g.son.j.bitti, true); const bilgi = duz(await m.ipc['kopru-bilgi']({})); assert.deepEqual([bilgi.acik, bilgi.bekleyen, bilgi.liste.map((x) => x.ad)], [true, 1, ['fis.jpg']]);
    assert.ok(Buffer.from((await m.ipc['kopru-al']({}, g.id)).veri).equals(veri)); for (const kotu of ['../x', 'A'.repeat(16), '', null, { id: g.id }]) await assert.rejects(m.ipc['kopru-al']({}, kotu), /Belge kimliği geçersiz/); await assert.rejects(m.ipc['kopru-sil']({}, 'x'), /Belge kimliği geçersiz/);
    await assert.rejects(m.ipc['kopru-al']({ sender: {} }, g.id), /İzin verilmeyen pencere/, 'yabancı pencere belgeyi okuyamaz'); assert.equal(duz(await m.ipc['kopru-sil']({}, g.id)).bekleyen, 0);
    await gonder(o, veri, 'image/jpeg', 'ikinci.jpg'); try { m.olay['will-quit'](); } catch { /* sahte ortamda kısayol kaydı yok */ } assert.deepEqual(duz(await m.ipc['kopru-bilgi']({})), { ...KAPALI, alinan: 0 }, 'çıkışta sunucu durur, kutu silinir'); await assert.rejects(istek('GET', o.taban), /ECONNREFUSED/);
  } finally { await m.ipc['kopru-kapat']({}); }
  const index = src('index.js'); assert.equal((index.match(/require\('\.\/main\/belge_kopru\.js'\)/g) || []).length, 1); assert.match(index, /function belgeKopruKur\(\) \{\n  if \(!belgeKopru\) \{\n    belgeKopru = require\('\.\/main\/belge_kopru\.js'\)\.olustur\(/, 'tembel yükleme');
  assert.match(index, /app\.on\('will-quit', \(\) => \{\n\s*if \(ikinciEkran\) ikinciEkran\.kapat\(\);\n\s*if \(belgeKopru\) belgeKopru\.temizle\(\);/); for (const kanal of ['kopru-ac', 'kopru-kapat', 'kopru-bilgi', 'kopru-al', 'kopru-sil']) assert.match(index, new RegExp(`safeHandle\\('${kanal}', anaPencereden\\(`));
  const preload = src('preload.js'); const liste = (ad) => (preload.match(new RegExp(`const ${ad} = new Set\\(\\[([\\s\\S]*?)\\]\\)`)) || ['', ''])[1]; assert.match(liste('INVOKE'), /'kopru-ac', 'kopru-kapat', 'kopru-bilgi', 'kopru-al', 'kopru-sil'/); assert.match(liste('RECEIVE'), /'kopru-olay'/); assert.ok(!/kopru/.test(liste('SEND')), 'arayüz köprüye veri gönderemez');
  assert.deepEqual([...new Set(preload.match(/'kopru-[a-z]+'/g))].sort(), ["'kopru-ac'", "'kopru-al'", "'kopru-bilgi'", "'kopru-kapat'", "'kopru-olay'", "'kopru-sil'"]); assert.ok(!/kopru-/.test(src('pwa/kopru.js')), 'telefon sürümünde köprü kanalı yok');
});

/* ---------- Ekran: Masraf → Telefondan Al ---------- */
function ekran({ seed = {}, belgeler = [] } = {}) {
  const kutu = belgeler.map((x) => ({ ...x })); let acik = false; const cagrilar = [];
  const bilgi = () => ({ acik, adresler: acik ? ['http://192.168.1.20:5123/AAAAAAAAAAAAAAAAAAAAAA/#BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB', 'http://10.0.0.5:5123/AAAAAAAAAAAAAAAAAAAAAA/#BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB'] : [], port: acik ? 5123 : 0, bekleyen: kutu.length, alinan: kutu.length });
  const h = sayfaAc({ seed, invoke: { 'kopru-bilgi': async () => ({ ...bilgi(), liste: kutu.map(({ veri, ...x }) => x) }), 'kopru-ac': async () => { acik = true; return bilgi(); }, 'kopru-kapat': async () => { acik = false; return bilgi(); },
    'kopru-al': async (id) => { cagrilar.push(['al', id]); const x = kutu.find((y) => y.id === id); if (!x) throw new Error('Belge gelen kutusunda yok.'); return { ...x, veri: new Uint8Array(x.veri) }; }, 'kopru-sil': async (id) => { cagrilar.push(['sil', id]); const i = kutu.findIndex((y) => y.id === id); if (i >= 0) kutu.splice(i, 1); return { ...bilgi(), liste: kutu.map(({ veri, ...x }) => x) }; } } });
  const bekle = async (n = 12) => { for (let i = 0; i < n; i++) await h.tik(); }; return { h, kutu, cagrilar, bekle, gelen: (x) => { kutu.push(x); h.yay('kopru-olay', { acik, bekleyen: kutu.length, alinan: kutu.length, son: { ad: x.ad, boy: x.boy } }); } };
}
const BELGE = (id, ad = 'fis.pdf', tur = 'application/pdf') => ({ id, ad, tur, boy: 2048, an: Date.UTC(2026, 11, 27, 9, 5), veri: [...PDF(40)] });
test('Ekran: varsayılan kapalıdır; açılınca karekod ve adres görünür; gelen belge bildirilir, masraf kutusundan okunur ve başarılıysa kutudan çıkar', async () => {
  const e = ekran({ seed: { gmKey: 'AIza-test' } }); const { h } = e; assert.ok(h.run("MODUL.ac('masraf','telefon')")); await e.bekle(); const k = h.el('bolum_telefon'); assert.ok(k.textContent.includes('Kapalı') && k.textContent.includes('Gelen kutusu (0)') && !k.querySelector('svg'));
  assert.equal(h.cagri.filter((c) => c[0] === 'kopru-ac').length, 0, 'sekmeyi açmak sunucuyu açmaz'); h.dugme(k, 'Telefondan Belge Almayı Aç').click(); await e.bekle(); assert.match(h.toast(), /karekodu telefonunla okut/); assert.ok(k.querySelector('svg'), 'karekod'); assert.ok(k.textContent.includes('http://192.168.1.20:5123/') && k.textContent.includes('Telefon bu bilgisayara komut gönderemez'));
  k.querySelectorAll('button').find((b) => b.textContent === '10.0.0.5').click(); assert.ok(k.querySelector('.ekran2-adres').textContent.startsWith('http://10.0.0.5:5123/'), 'başka ağ adresi seçilir');
  // Belge geldi
  e.gelen(BELGE('a1b2c3d4e5f60718')); await e.bekle(); assert.match(h.toast(), /Telefondan belge geldi: fis\.pdf \(2 KB\)/); assert.ok(k.textContent.includes('Gelen kutusu (1)') && k.textContent.includes('fis.pdf')); assert.equal(h.run('KOPRU_BEKLEYEN()'), 1);
  assert.equal(e.cagrilar.length, 0, 'gelen belge kendiliğinden alınmaz ve okunmaz (otomatik okuma kapalı)'); assert.equal(h.el('kopruOtoChk').checked, false);
  // Masraf fişi olarak oku: belge masraf panelinin kendi dosya kutusuna konur; işleyicinin sonucu başarılıysa kutudan silinir
  const giris = h.el('masrafDosya'); let konan = null; giris.addEventListener('change', (o) => { konan = o.target.files[0]; h.run('isBildir')(giris, Promise.resolve(true)); });
  h.dugme(k, 'Masraf Fişi Olarak Oku').click(); await e.bekle(20); assert.deepEqual(e.cagrilar, [['al', 'a1b2c3d4e5f60718'], ['sil', 'a1b2c3d4e5f60718']]); assert.deepEqual([konan.name, konan.type, konan.size], ['fis.pdf', 'application/pdf', 49]); assert.equal(Buffer.from(await konan.arrayBuffer()).subarray(0, 5).toString(), '%PDF-');
  assert.equal(h.el('masrafPanel').dataset.alt, 'ana', 'okuma masraf ana görünümünde izlenir'); assert.equal(h.run('KOPRU_BEKLEYEN()'), 0); assert.ok(!JSON.stringify(h.db).includes('fis.pdf'), 'belge depoya yazılmaz');
  h.run("MODUL.ac('masraf','telefon')"); await e.bekle(); h.dugme(k, 'Belge Almayı Kapat').click(); await e.bekle(); assert.match(h.toast(), /kapatıldı/); assert.ok(!k.querySelector('svg'));
});
test('Ekran: okunamayan belge kutuda kalır; anahtarsız ve dinlerken okunmaz; Stüdyo yalnız görsel açar; belge elle silinir', async () => {
  const e = ekran({ belgeler: [BELGE('1111111111111111', 'bozuk.gif', 'image/gif'), BELGE('2222222222222222')] }); const { h } = e; h.run("MODUL.ac('masraf','telefon')"); await e.bekle(); const k = h.el('bolum_telefon'); assert.ok(k.textContent.includes('Gelen kutusu (2)'));
  const dugmeler = (ad) => k.querySelectorAll('button').filter((b) => b.textContent === ad); dugmeler('Masraf Fişi Olarak Oku')[0].click(); await e.bekle(); assert.match(h.toast(), /Gemini API anahtarını gir\. Belge gelen kutusunda bekliyor/); assert.equal(e.cagrilar.length, 0);
  h.run("store.set('gmKey', 'AIza-test')"); h.run('isListening = true'); dugmeler('Masraf Fişi Olarak Oku')[0].click(); await e.bekle(); assert.match(h.toast(), /önce Dinlemeyi durdur/); assert.equal(e.cagrilar.length, 0); h.run('isListening = false');
  // Masraf panelinin gerçek işleyicisi GIF'i reddeder: sonuç false, belge kutuda kalır
  dugmeler('Masraf Fişi Olarak Oku')[0].click(); await e.bekle(30); assert.deepEqual(e.cagrilar, [['al', '1111111111111111']]); assert.match(h.toast(), /yalnız JPG, PNG, WebP ya da PDF yüklenir/); assert.equal(e.kutu.length, 2); h.run("MODUL.ac('masraf','telefon')"); await e.bekle();
  dugmeler('Stüdyo’da Aç')[1].click(); await e.bekle(); assert.match(h.toast(), /Stüdyo yalnız görsel açar/); dugmeler('Belgeyi Sil')[0].click(); await e.bekle(); assert.deepEqual(e.cagrilar.at(-1), ['sil', '1111111111111111']); assert.ok(k.textContent.includes('Gelen kutusu (1)') && !k.textContent.includes('bozuk.gif'));
  // Dinlerken gelen belge bildirim göstermez; sunucunun kapanma nedeni kullanıcıya yazılır
  h.el('toastBar').textContent = ''; h.run('isListening = true'); e.gelen(BELGE('3333333333333333', 'sessiz.pdf')); await e.bekle(); assert.equal(h.toast(), '', 'canlı görüşmede bildirim yok'); h.run('isListening = false'); h.yay('kopru-olay', { acik: false, bekleyen: 2, alinan: 3, neden: 'Çok sayıda geçersiz istek geldi; telefondan belge alma kapatıldı.' }); await e.bekle(); assert.match(h.toast(), /geçersiz istek/); assert.ok(k.textContent.includes('geçersiz istek'));
});
test('Otomatik okuma: Ayarlar’da varsayılan kapalı; açılınca gelen belgeler sırayla okunur, dinlerken bekler; telefon sürümünde bölüm ve ayar yoktur', async () => {
  const e = ekran({ seed: { gmKey: 'AIza-test' } }); const { h } = e; h.run("MODUL.ac('masraf','telefon')"); await e.bekle(); const chk = h.el('kopruOtoChk'); assert.equal(chk.checked, false); assert.notEqual(h.db.kopruOto, true);
  const okunan = []; const giris = h.el('masrafDosya'); giris.addEventListener('change', (o) => { okunan.push(o.target.files[0].name); h.run('isBildir')(giris, Promise.resolve(true)); });
  e.gelen(BELGE('aaaaaaaaaaaaaaaa', 'bir.pdf')); await e.bekle(20); assert.deepEqual(okunan, [], 'kapalıyken gelen belge okunmaz'); chk.click(); assert.equal(h.db.kopruOto, true); assert.ok(h.el('bolum_telefon').textContent.includes('Otomatik okuma AÇIK'));
  h.run('isListening = true'); e.gelen(BELGE('bbbbbbbbbbbbbbbb', 'iki.pdf')); await e.bekle(20); assert.deepEqual(okunan, [], 'dinlerken okunmaz'); h.run('isListening = false'); e.gelen(BELGE('cccccccccccccccc', 'uc.pdf')); await e.bekle(60); assert.deepEqual(okunan, ['bir.pdf', 'iki.pdf', 'uc.pdf'], 'bekleyenler de sırayla okunur'); assert.equal(e.kutu.length, 0);
  assert.equal(await h.run('KOPRU_OTO()'), false, 'kutu boşken iş yok');
  const p = sayfaAc({ mobil: true }); assert.equal(p.el('bolum_telefon'), null); assert.equal(p.run("MODUL.nerede('telefon')"), ''); assert.ok(p.el('kopruOtoChk').closest('label').hidden && p.el('kopruOtoChk').disabled, 'telefonda ayar gizli'); assert.equal(p.run('typeof KOPRU_BEKLEYEN'), 'undefined');
});

test('Kırmızı çizgiler: yeni dosyalarda innerHTML / eval / satır içi betik yok; telefon yalnız belge parçası gönderir; gelen bayt çalıştırılmaz, diske yazılmaz, kendiliğinden modele gitmez', () => {
  const yeni = ['main/belge_kopru.js', 'main/belge_kopru_istemci.js', 'renderer/telefon_belge.js']; for (const f of yeni) assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|\beval\(|new Function\(|document\.write|setAttribute\('on|\.on[a-z]+ = "|javascript:/.test(src(f)), f);
  const istemci = src('main/belge_kopru_istemci.js'); assert.equal((istemci.match(/\.fetch\(/g) || []).length, 2); assert.match(istemci, /root\.fetch\('b', \{ method: 'POST'/); assert.match(istemci, /root\.fetch\('s\.css', \{ cache: 'no-store'/, 'yalnız kendi sunucusunun iki göreli adresi');
  assert.doesNotMatch(istemci, /https?:\/\/|XMLHttpRequest|WebSocket|EventSource|sendBeacon|\.submit\(|\bimport\(/); assert.doesNotMatch(istemci, /localStorage|sessionStorage|indexedDB|document\.cookie|caches\./, 'telefonda iz kalmaz'); assert.doesNotMatch(istemci, /location\.(?:href|assign|replace)\s*[=(]/); assert.doesNotMatch(istemci, /hash[^\n]*(?:textContent|console|setItem)/, 'anahtar ekrana ya da günlüğe yazılmaz');
  assert.match(istemci, /const PARCA = 96 \* 1024;/); assert.equal(K.SINIR.parca, 96 * 1024, 'telefon ve sunucu aynı parça boyunu kullanır'); assert.match(istemci, /const EN_BUYUK = 8 \* 1024 \* 1024;/); assert.equal(K.SINIR.dosya, 8 * 1024 * 1024); assert.match(istemci, /new TextEncoder\(\)\.encode\('copilot-belge-v1'\)/); assert.equal(K.EK.toString(), 'copilot-belge-v1');
  const sunucu = src('main/belge_kopru.js'); assert.match(sunucu, /crypto\.timingSafeEqual\(gelen, beklenen\)/); assert.match(sunucu, /yol = b64url\(crypto\.randomBytes\(16\)\); anahtar = crypto\.randomBytes\(32\)/); assert.match(sunucu, /if \(req\.method === 'POST'\) \{ if \(parca\[2\] === 'b'\) return yukle\(req, res\);/, 'tek yazma ucu');
  assert.doesNotMatch(sunucu, /Access-Control-Allow|writeFile|createWriteStream|appendFile|child_process|\bexec\(|\bspawn\(|shell\.|require\('electron'\)/, 'gelen belge diske yazılmaz, çalıştırılmaz, başka kaynağa açılmaz'); assert.doesNotMatch(sunucu, /path\.join\(kok, (?!ad\))/, 'dosya adı istekten türetilmez');
  assert.doesNotMatch(sunucu, /console\.(?:log|error|warn)\([^)]*(?:anahtar|yol\b)/, 'anahtar ve adres günlüğe yazılmaz'); assert.ok(sunucu.indexOf('const p = parcaAc(anahtar') < sunucu.indexOf('const r = parcaIsle(h, p.veri)'), 'etiket doğrulanmadan parça işlenmez'); assert.doesNotMatch(sunucu, /require\('\.\/ikinci_ekran\.js'\)/, 'ikinci ekran sunucusu yüklenmez');
  const arayuz = src('renderer/telefon_belge.js'); assert.match(arayuz, /if \(typeof document === 'undefined' \|\| !window\.electronAPI \|\| typeof bridge === 'undefined'/, 'yalnız masaüstü'); assert.doesNotMatch(arayuz, /\bfetch\(|XMLHttpRequest|WebSocket|geminiRequest|geminiGenerate|triggerNow|generateAnswer|ipcFetch/, 'arayüz ağa ve modele kendisi çıkmaz');
  assert.match(arayuz, /const otoAcik = \(\) => store\.get\('kopruOto', false\) === true;/); assert.match(arayuz, /async function otoOku\(\) \{ if \(otoSirada \|\| !otoAcik\(\) \|\| dinliyor\(\) \|\| calisan\) return false;/, 'otomatik okuma yalnız ayar açıkken ve dinleme yokken');
  const ie = src('main/ikinci_ekran.js'); assert.match(ie, /if \(req\.method !== 'GET'\) return yanit\(res, 405/, 'ikinci ekran sunucusu yalnız okunur kalır'); assert.doesNotMatch(src('main/ikinci_ekran_istemci.js'), /\bfetch\(|method:\s*'POST'/);
  const html = src('index.html'); const s = (ad) => html.indexOf(`<script src="renderer/${ad}.js">`); assert.equal(html.split('src="renderer/telefon_belge.js"').length, 2); assert.ok(s('karekod') > 0 && s('karekod') < s('telefon_belge') && s('modul_arayuz') < s('telefon_belge') && s('telefon_belge') < s('sesli_niyet')); assert.ok(!/id="kopruOtoChk"[^>]*checked/.test(html), 'varsayılan kapalı');
  assert.match(html, /http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self' blob:; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; connect-src https:\/\/generativelanguage\.googleapis\.com https:\/\/api\.deepgram\.com wss:\/\/api\.deepgram\.com; /, 'uygulamanın CSP satırı değişmedi');
  assert.equal(require('../renderer/tembel.js') && src('renderer/tembel.js').includes("telefon: 'masraf'"), true); assert.match(src('pwa/mobil.js'), /'rehberAyar', 'kopruOtoChk'\]/);
  const paket = JSON.parse(fs.readFileSync(path.join(kok, 'package.json'), 'utf8')); assert.ok(paket.build.files.includes('main/**/*.js') && paket.build.files.includes('renderer/**/*.js')); assert.match(paket.scripts.posttest, /node test\/telefon_belge\.test\.js && /); assert.match(paket.scripts.posttest, /&& node test\/sesli_komut\.test\.js$/, 'sesli komut envanteri zincirin sonunda');
  assert.deepEqual([Object.keys(paket.dependencies), Object.keys(paket.optionalDependencies)], [['electron-updater', 'exceljs'], ['sherpa-onnx-node']], 'yeni bağımlılık yok');
  assert.match(src('e2e/ortam.js'), /process\.env\.COPILOT_EKRAN2_BAGLA = '127\.0\.0\.1';/, 'pencere testleri ağa açılmaz');
});
