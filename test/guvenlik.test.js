'use strict';
// CodeRabbit Deep Scan (26.12.2026): 14 güvenlik ve kararlılık bulgusunun regresyon testleri. Test numarası = bulgu numarası.
// Gerçek ağ, DNS, pencere ve model gerekmez.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { EventEmitter } = require('node:events');
const { Readable } = require('node:stream');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ExcelJS = require('exceljs');
const W = require('../webtext');
const A = require('../main/desktop_agent');
const FE = require('../main/fis_ekran');
const B = require('../renderer/beyanname_motoru');
const D = require('../renderer/denetim');
const N = require('../renderer/nlp');
const M = require('../renderer/tr_muhasebe_2026');
const XY = require('../renderer/xlsx_yaz');
const S = require('../scripts/wake_model_indir');

const kok = path.join(__dirname, '..');
const src = (f) => fs.readFileSync(path.join(kok, f), 'utf8').replace(/\r\n/g, '\n');
// İş süresinde bitmezse yarıda kesilir: geri gelen bir kilitlenme test koşusunu asmaz, testi kırmızıya çevirir
function sureli(is, ms = 2000) {
  globalThis.sureliIs = is;
  try { return vm.runInThisContext('sureliIs()', { timeout: ms }); } finally { delete globalThis.sureliIs; }
}

/* ---------- 1) SSRF ---------- */
const mainSrc = src('index.js');
function parca(bas, son) { const a = mainSrc.indexOf(bas); const b = mainSrc.indexOf(son, a); assert.ok(a >= 0 && b > a, bas); return mainSrc.slice(a, b); }
const cekirdek = (kapsam) => { const ad = Object.keys(kapsam); return new Function(...ad, `${parca('const FETCH_PARTITION', '// 2. aşama')}; return { getFetchSession, fetchPage };`)(...ad.map((k) => kapsam[k])); }; // eslint-disable-line no-new-func
// ic.* adları yerel ağa, karisik.* hem açık hem yerel adrese çözülür; yok.* çözülmez
const coz = async (ad) => { if (/^yok\./.test(ad)) throw new Error('ENOTFOUND'); return [...(/^ic\./.test(ad) ? [] : [{ address: '93.184.216.34' }]), ...(/^(ic|karisik)\./.test(ad) ? [{ address: '192.168.1.1' }] : [])]; };

test('1a) Çözümlenen her IP herkese açık olmalı: yerel, özel, CGNAT, bağlantı-yerel ve IPv4 taşıyan IPv6 biçimleri reddedilir', async () => {
  for (const ip of ['127.0.0.1', '10.0.0.5', '172.20.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255', '198.18.0.1', '::1', '::', 'fe80::1', 'fd00::1', 'ff02::1', '::ffff:127.0.0.1', '::ffff:c0a8:101', '64:ff9b::a00:1', '2002:7f00:1::', '2001:db8::1', '', 'x']) assert.equal(W.isPublicAddress(ip), false, ip);
  for (const ip of ['8.8.8.8', '172.32.0.1', '100.128.0.1', '2606:4700:4700::1111', '2a02:e0::1', '64:ff9b::808:808']) assert.equal(W.isPublicAddress(ip), true, ip);
  const g = (ad) => W.resolvesPublic(`https://${ad}/`, coz);
  assert.deepEqual([await g('www.sirket.com'), await g('ic.sirket.com'), await g('karisik.sirket.com'), await g('yok.sirket.com'), await g('8.8.8.8'), await g('127.0.0.1')], [true, false, false, false, true, false]);
  assert.equal(await W.resolvesPublic('https://bos.com/', async () => []), false);
});

test('1b) Oturum süzgeci: gizli pencere ve alt kaynak istekleri de bağlantıdan önce çözümlenen adrese göre kesilir', async () => {
  const f = {}; const kur = (vekil) => cekirdek({ session: { fromPartition: () => ({ setUserAgent() {}, setPermissionRequestHandler() {}, on() {}, resolveHost: async (ad) => ({ endpoints: await coz(ad) }), resolveProxy: async () => vekil, webRequest: Object.fromEntries(['onBeforeRequest', 'onBeforeSendHeaders', 'onHeadersReceived'].map((k) => [k, (...a) => { f[k] = a.at(-1); }])) }) }, webtext: W, process, net: {}, dns: {}, Readable, Buffer }).getFetchSession();
  const iptal = (ad, d) => new Promise((r) => f[ad](d, (y) => r(!!y.cancel)));
  kur('DIRECT');
  assert.deepEqual([await iptal('onBeforeSendHeaders', { url: 'https://cdn.sirket.com/a.js' }), await iptal('onBeforeSendHeaders', { url: 'http://ic.sirket.com/yonetim' }), await iptal('onBeforeSendHeaders', { url: 'http://karisik.sirket.com/' }), await iptal('onBeforeSendHeaders', { url: 'http://yok.sirket.com/' })], [false, true, true, true]);
  // Ad iki sorgu arasında yerel adrese çevrildiyse (DNS rebinding) yanıt okunmadan kesilir; vekil sunucunun kendi adresi buna takılmaz
  assert.deepEqual([await iptal('onHeadersReceived', { url: 'https://a.com/', ip: '93.184.216.34' }), await iptal('onHeadersReceived', { url: 'https://a.com/', ip: '127.0.0.1' }), await iptal('onHeadersReceived', { url: 'https://a.com/' })], [false, true, false]);
  kur('PROXY 127.0.0.1:8080'); assert.equal(await iptal('onHeadersReceived', { url: 'https://a.com/', ip: '127.0.0.1' }), false);
});

test('1c) fetchPage yönlendirmeyi adım adım izler: yerel ağa çözülen durağa istek hiç gitmez, döngü sınırlıdır', async () => {
  const istek = []; const sorgu = [];
  const YOL = { 'https://www.sirket.com/': 'https://sirket.com/tr', 'https://sirket.com/tr': '/tr/', 'https://kotu.com/': 'http://ic.sirket.com/gizli', 'https://kotu.com/ip': 'http://169.254.169.254/latest', 'https://kotu.com/dongu': '/dongu' };
  const net = { request: (o) => { assert.equal(o.redirect, 'manual'); istek.push(o.url); const q = new EventEmitter(); q.setHeader = () => {}; q.abort = () => {}; q.end = () => setImmediate(() => { if (YOL[o.url]) { q.emit('redirect', 302, 'GET', YOL[o.url], {}); q.emit('error', new Error('Redirect was cancelled')); return; } const r = Readable.from([Buffer.from('<p>Merhaba</p>')]); r.statusCode = 200; r.headers = { 'content-type': 'text/html' }; q.emit('response', r); }); return q; } };
  const dns = { promises: { lookup: (ad, o) => { assert.deepEqual(o, { all: true }); sorgu.push(ad); return coz(ad); } } };
  const oturum = { setUserAgent() {}, setPermissionRequestHandler() {}, on() {}, webRequest: { onBeforeRequest() {} } };
  const { fetchPage } = cekirdek({ session: { fromPartition: () => oturum }, webtext: W, process, net, dns, Readable, Buffer });
  const s = await fetchPage('https://www.sirket.com/'); assert.deepEqual([s.status, s.url, s.html, s.contentType], [200, 'https://sirket.com/tr/', '<p>Merhaba</p>', 'text/html']); assert.deepEqual(sorgu, ['www.sirket.com', 'sirket.com', 'sirket.com']);
  istek.length = 0;
  for (const u of ['https://kotu.com/', 'https://kotu.com/ip', 'https://ic.sirket.com/', 'https://karisik.sirket.com/', 'https://yok.sirket.com/']) await assert.rejects(fetchPage(u), /yerel ağa çıkıyor/, u);
  assert.deepEqual(istek, ['https://kotu.com/', 'https://kotu.com/ip']);
  await assert.rejects(fetchPage('https://kotu.com/dongu'), /Çok fazla yönlendirme/);
});

/* ---------- 2) Web adresi onayı ---------- */
test('2) Modelin adresi yalnız TAM alan adı eşleşirse onaysız açılır; benzeyen, içeren ya da adı geçmeyen alan onaya düşer', () => {
  const k = (url, komut) => A.kapi(A.planCoz({ adimlar: [{ eylem: 'open_url', url }] }), komut).karar;
  for (const [u, c] of [['https://trendyol.evil.com/', "Trendyol'u aç"], ['https://trendyol.com.evil.net/', "Trendyol'u aç"], ['https://ara.com/', 'arabayı aç'], ['https://kotu.com/', 'kötü bir şey var mı bak'], ['https://evil.com/', 'ali@evil.com yazan yeri bul'], ['https://alt.ornekfirma.com/', 'ornekfirma.com sayfasına bakıver'], ['https://ornekfirma.com.tr/', 'ornekfirma.com sayfasına bakıver'], ['https://ornekfirma.com/', 'ornekfirma.company sayfasına bakıver'], ['https://www.google.com/amp/s/evil.com/', "Google'a bakıver"]]) assert.equal(k(u, c), 'onay', u);
  for (const [u, c] of [['https://www.trendyol.com/', 'şu trendyola bir bakıver'], ['https://www.ornekfirma.com/', 'ornekfirma.com sayfasına bakıver'], ['https://ornekfirma.com.tr/', 'Örnekfirma nokta com nokta tr adresine bakıver'], ['https://www.gib.gov.tr/', 'bakıver']]) assert.equal(k(u, c), 'otomatik', u);
});

/* ---------- 3) Formül enjeksiyonu ---------- */
test('3) Excel\'e giden metin hücresi hiçbir yazılışta formül olarak başlamaz; tutar formülü ve düz metin korunur', () => {
  const kotu = ['- =1+1', '  =CMD', '\u00a0+1', '\u200b@SUM(1)', '\r\n\t=1', '"=1+1"', '＝1', '+-=@=x']; const S7 = ['kod', 'ad', 'aciklama', 'tarih', 'fis'];
  for (const x of kotu) {
    const h = FE.tablo({ tarih: x, satirlar: [{ kod: x, ad: `${x} – ${x}`, not: x, fis: x, borc: 1, alacak: 0 }] }, S7, false).split('\t');
    assert.equal(h.length, S7.length); h.forEach((y, i) => assert.ok(!/^[\s\p{Cc}\p{Cf}"]*[=+\-@＝＋－＠]/u.test(y), `${JSON.stringify(x)} → ${S7[i]}: ${JSON.stringify(y)}`));
    if (!/^"/.test(x)) assert.match(D.csvYaz(['A'], [[x]]).split('\r\n').slice(1).join('\n'), /^"?'/, JSON.stringify(x));
  }
  assert.equal(FE.tablo({ tarih: '2026-03-05', satirlar: [{ kod: '153.01', ad: 'Mal "A" Ltd', fis: '7', borc: 1000.42, alacak: 0 }] }, ['kod', 'ad', 'borc', 'tarih', 'fis'], false), '153.01\tMal "A" Ltd\t=100042/100\t05.03.2026\t7');
});

/* ---------- 4–5) Beyanname motoru ---------- */
test('4) Hesap kodu desenleri uzun ve bozuk hücrede kilitlenmez; geçerli kodlar yine tanınır', () => {
  const s = (kod) => [['', '', 'Borç', 'Alacak'], ...Array.from({ length: 5 }, () => [kod, 'x', 1, 1])];
  sureli(() => { for (const k of [`${'1'.repeat(40)}x`, `${'1.'.repeat(5e4)}x`]) assert.equal(B.sutunBul(s(k)).m.kod, undefined); });
  for (const k of ['120', '120.01', '120-01-001', '120 01', 120]) assert.equal(B.sutunBul(s(k)).m.kod, 0, String(k));
  const kayik = (kod) => () => B.oku([['Hesap Kodu', 'Hesap Adı', 'Borç', 'Alacak'], ...Array.from({ length: 3 }, () => [kod, 'x', 1, 1])]);
  assert.throws(() => sureli(kayik(`1${'a'.repeat(40)}!`)), /hesap satırı bulunamadı/);
  const muavin = (baslik, kez = 1) => B.oku([['Tarih', 'Fiş No', 'Açıklama', 'Borç', 'Alacak'], ...Array(kez).fill([baslik, '', '', '', '']), ['01.02.2026', '1', 'x', 5, 0]]);
  assert.throws(() => sureli(() => muavin(`hesap${' '.repeat(490)}x`, 1000)), /hareket satırı bulunamadı/); // aynı dosyadaki hesap başlığı deseni de geri izliyordu
  assert.deepEqual(muavin('Hesap Kodu : 120.01 - ABC Ltd 1.250,00').hareketler.map((x) => [x.kod, x.ad]), [['120.01', 'ABC Ltd']]);
});

test('5) Üst hesap toplamları tek geçişte bulunur: 80.000 hesap saniyenin altında, iç içe eksik alt hesap uyarısı doğru, üst sınır var', () => {
  const bas = ['Hesap Kodu', 'Hesap Adı', 'Borç', 'Alacak']; const l = [bas]; for (let i = 0; i < 40000; i++) l.push([String(100000 + i), 'Üst', 2, 0], [`${100000 + i}.1`, 'Alt', i ? 2 : 9, 0]);
  const o = sureli(() => B.oku(l), 3000); assert.equal(o.hesaplar.length, 40000); assert.deepEqual(o.uyari.map((x) => x.slice(0, 6)), ['100000']);
  const y = B.oku([bas, ['120', 'Alıcılar', 100, 0], ['120.01', 'Yurt içi', 60, 0], ['120.01.001', 'A', 25, 0], ['120.01.002', 'B', 25, 0], ['120.02', 'Yurt dışı', 40, 0]]).uyari;
  assert.equal(y.length, 2); assert.match(y[0], /^120 ana hesabı 100,00 TL, alt hesap toplamı 90,00 TL/); assert.match(y[1], /^120\.01 ana hesabı 60,00 TL, alt hesap toplamı 50,00 TL/);
  assert.throws(() => B.oku([bas, ...Array.from({ length: 100001 }, (_, i) => [String(1000000 + i), 'x', 1, 0])]), /En çok 100\.000 hesap/);
});

/* ---------- 6) Excel denetimi ---------- */
test('6) Denetim doğrusal: aynı kod 49.000 kez gelse de biter, satır sınırı işe başlamadan uygulanır, kaynak satır numarası doğru', () => {
  const bas = ['Hesap Kodu', 'Hesap Adı', 'Borç', 'Alacak']; const cok = (n, k) => [bas, ...Array.from({ length: n }, (_, i) => [k(i), 'x', 1, 1])];
  assert.equal(sureli(() => D.denetle(cok(49000, () => '120')), 4000).satir, 49000);
  let okunan = 0; const izli = cok(50001, String); izli.slice(1).forEach((r) => Object.defineProperty(r, 2, { get() { okunan++; return 1; } }));
  assert.throws(() => D.denetle(izli), /En çok 50\.000 satır/); assert.ok(okunan < 30, `sınır dönüşümden önce: yalnız başlık aranırken ilk satırlar okunur (${okunan})`);
  const r = D.denetle([['Rapor'], [], bas, ['100', 'Kasa', 5, 0], ['', '', '', ''], ['100.01', 'TL', 'abc', 0], ['10', 'Hazır', 5, 0], ['320', 'Satıcı', 0, 5]]);
  assert.deepEqual(r.bulgular.filter((x) => x.tip === 'Sayı okunamadı').map((x) => x.satir), [6]);
  assert.deepEqual(r.tablolar[2].satirlar.map((x) => [x[0], x[1], /üst hesap/.test(x.at(-1))]), [[4, '100', true], [6, '100.01', false], [7, '10', true], [8, '320', false]]);
});

/* ---------- 7) Dolgu filtresi ---------- */
test('7) Dolgu sözü filtresi uzun dizide anında biter; kararları değişmez', () => {
  sureli(() => { assert.equal(N.isNoise(`${'e'.repeat(5e4)}x`), false); assert.equal(N.isNoise(`${'hmm hm ee eee '.repeat(5e3)}zz`), false); assert.equal(N.isNoise('teşekkür ederim, tamam… '.repeat(5e3)), true); }, 1000);
  for (const t of ['Teşekkür ederim, çok güzel.', 'okay, great… thanks!', 'evet evet', 'hmmhm', 'THANK YOU so much', 'Hoş geldiniz']) assert.equal(N.isNoise(t), true, t);
  for (const t of ['Tamam, KDV nedir?', 'thank you, next question', 'evetler geldi', 'okay so why']) assert.equal(N.isNoise(t), false, t);
});

/* ---------- 8) Mevzuat düzeltmeleri ---------- */
test('8) Birbirini büyüten mevzuat düzeltmeleri metni şişiremez; sınırı aşan kural atlanır, diğerleri uygulanır', () => {
  const ilk = M.BLOCKS.find((b) => b.id === 'kdv1').codes.match(/\S{4,}/)[0]; const katla = (a, b) => ({ block: 'kdv1', eski: a, yeni: `${b} `.repeat(100).trim() });
  try {
    M.setCorrections([]); const once = M.blockFullText('kdv1');
    M.setCorrections([{ block: 'kdv1', eski: ilk, yeni: 'aaaa' }, ...Array.from({ length: 60 }, (_, i) => (i % 2 ? katla('bbbb', 'aaaa') : katla('aaaa', 'bbbb'))), { block: 'kdv1', eski: 'aaaa', yeni: 'son hâli' }, { block: 'kdv1', eski: 'bbbb', yeni: 'son hâli' }]);
    const t = sureli(() => M.blockFullText('kdv1')); assert.ok(t.length < once.length + 5000, String(t.length)); assert.ok(t.includes('son hâli') && !t.includes(ilk));
  } finally { M.setCorrections([]); }
});

/* ---------- 9–11) Excel dosyası okuma ---------- */
// Küçük .xlsx kurucu: boy → merkez dizindeki (yalan olabilen) açık boyut, yer → başka bir kaydın baytlarını gösteren kayıt
function zip(kayit) {
  const govde = []; const dizin = []; let k = 0;
  kayit.forEach(({ ad, veri, boy, yer }) => {
    const n = Buffer.from(ad); const v = Buffer.from(veri); const q = yer === undefined ? k : yer;
    if (yer === undefined) { const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt32LE(v.length, 18); h.writeUInt32LE(v.length, 22); h.writeUInt16LE(n.length, 26); govde.push(h, n, v); k += 30 + n.length + v.length; }
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt32LE(v.length, 20); c.writeUInt32LE(boy === undefined ? v.length : boy, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(q, 42); dizin.push(c, n);
  });
  const dz = Buffer.concat(dizin); const e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(kayit.length, 8); e.writeUInt16LE(kayit.length, 10); e.writeUInt32LE(dz.length, 12); e.writeUInt32LE(k, 16);
  return new Uint8Array(Buffer.concat([...govde, dz, e]));
}
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const kitapci = ({ on = '', satir = '<row r="1"><c r="A1"><v>7</v></c><c r="B1"><v>8</v></c></row>', son = '', kitap = '', ek = [] } = {}) => [
  { ad: 'xl/workbook.xml', veri: `<workbook xmlns:r="${REL}"><sheets><sheet name="S" sheetId="1" r:id="r1"/></sheets>${kitap}</workbook>` },
  { ad: 'xl/_rels/workbook.xml.rels', veri: `<Relationships><Relationship Id="r1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>` },
  { ad: 'xl/worksheets/sheet1.xml', veri: `<worksheet>${on}<sheetData>${satir}</sheetData>${son}</worksheet>` }, ...ek];
// Kilitlenme olasılığı olan dosyalar ayrı süreçte, süre sınırıyla okunur → her dosya için ilk satır ya da hata iletisi
function ayriOku(dosyalar) {
  const kod = `const X=require('./renderer/xlsx_yaz.js'),J=require('exceljs');const l=JSON.parse(require('fs').readFileSync(0,'utf8'));(async()=>{const o=[];for(const b of l)o.push(await X.oku(J,new Uint8Array(Buffer.from(b,'base64'))).then((s)=>[s[0].satirlar.length,s[0].satirlar[0]],(e)=>e.message));process.stdout.write(JSON.stringify(o))})()`;
  const r = spawnSync(process.execPath, ['-e', kod], { cwd: kok, timeout: 30000, encoding: 'utf8', input: JSON.stringify(dosyalar.map((u) => Buffer.from(u).toString('base64'))) });
  assert.ok(!r.error, 'dosya okuma kilitlendi'); return JSON.parse(r.stdout);
}

test('9) Sıkıştırılmamış ZIP kayıtları da bellek bütçesinden düşer: aynı baytları tekrar tekrar gösteren arşiv reddedilir', async () => {
  const sayfa = `<worksheet><sheetData><row r="1"><c r="A1"><v>7</v></c></row></sheetData>${' '.repeat(3e5)}</worksheet>`; const n = kitapci(); const yer = n.slice(0, 2).reduce((t, x) => t + 30 + Buffer.byteLength(x.ad) + Buffer.byteLength(x.veri), 0);
  const dosya = (kez) => zip([...n.slice(0, 2), { ad: 'xl/worksheets/sheet1.xml', veri: sayfa, boy: 1 }, ...Array.from({ length: kez }, (_, i) => ({ ad: `xl/worksheets/sheet${i + 2}.xml`, veri: sayfa, boy: 1, yer }))]);
  const eski = XY.MAX.acik; XY.MAX.acik = 1e6;
  try { assert.equal((await XY.oku(ExcelJS, dosya(1)))[0].satirlar[0][0], 7); await assert.rejects(XY.oku(ExcelJS, dosya(4)), /açılamadı/); } finally { XY.MAX.acik = eski; }
});

test('10) Kapanmayan çizim etiketleri okumayı yavaşlatmaz; sayfa eklentileri hücre değerini etkilemez', async () => {
  const t = Date.now(); const s = await XY.oku(ExcelJS, zip(kitapci({ son: `<hyperlinks><hyperlink ref="A1" r:id="yok"/></hyperlinks>${'<drawing>'.repeat(6e4)}<legacyDrawing r:id="yok"/>` })));
  assert.deepEqual(s, [{ ad: 'S', satirlar: [[7, 8]] }]); assert.ok(Date.now() - t < 2000, `${Date.now() - t} ms`);
});

test('11) Dev birleştirme, tam sütun doğrulama, ad tanımı, sütun genişliği ve satır numarası uygulamayı kilitlemez', async () => {
  const dogrula = '<dataValidations><dataValidation type="whole" sqref="A1:XFD1048576"><formula1>1</formula1></dataValidation></dataValidations>'; const birles = (l) => `<mergeCells>${l.map((x) => `<mergeCell ref="${x}"/>`).join('')}</mergeCells>`;
  const rapor = Array.from({ length: 40000 }, (_, i) => `<row r="${i + 1}"><c r="A${i + 1}"><v>7</v></c><c r="B${i + 1}"><v>8</v></c><c r="C${i + 1}"><v>999</v></c></row>`).join('');
  const r = ayriOku([
    kitapci({ son: birles(['A1:XFD1048576']) }), kitapci({ son: birles(['A1:J1048576', 'K1:T1048576', 'U1:AD1048576', 'AE1:AN1048576', 'A1:AN1048576']) }), kitapci({ son: dogrula }), kitapci({ satir: `<row r="1"><c r="A1"><v>7</v></c><c r="B1"><v>8</v></c></row></sheetData>${dogrula}<sheetData>` }),
    kitapci({ kitap: '<definedNames><definedName name="X">S!$A$1:$XFD$1048576</definedName></definedNames >' }), kitapci({ on: '<cols><col min="1" max="4000000000"/></cols>' }), kitapci({ satir: '<row r="1"><c r="A1"><v>7</v></c><c r="B1"><v>8</v></c></row><row r="4294967294"><c r="A4294967294"><v>1</v></c></row>' }), kitapci({ satir: rapor, son: birles(Array.from({ length: 40000 }, (_, i) => `B${i + 1}:D${i + 1}`)) })
  ].map(zip));
  assert.deepEqual(r[0], [1, [7]]); assert.match(r[1], /birleştirilmiş hücre alanı çok büyük/); assert.deepEqual(r.slice(2, 6), Array(4).fill([1, [7, 8]]));
  assert.deepEqual(r[6], [60000, [7, 8]], 'geçersiz satır numarası okunan pencereyi büyütmez'); assert.deepEqual(r[7], [40000, [7, 8]], 'çok birleştirmeli raporda örtülü hücredeki kalıntı değer okunmaz');
  // Az birleştirmede exceljs, çok birleştirmede kendi yolumuz: ikisi aynı veriyi verir
  const u = zip(kitapci({ satir: '<row r="1"><c r="A1"><v>1</v></c><c r="B1"><v>2</v></c><c r="C1"><v>3</v></c><c r="D1"><v>4</v></c></row><row r="2"><c r="A2"><v>5</v></c><c r="B2"><v>6</v></c><c r="C2"><v>7</v></c><c r="D2"><v>8</v></c></row>', son: birles(['B1:C2']) }));
  const eski = XY.MAX.birlesim; try { for (const n of [1000, 0]) { XY.MAX.birlesim = n; assert.deepEqual((await XY.oku(ExcelJS, u))[0].satirlar, [[1, 2, null, 4], [5, null, null, 8]], String(n)); } } finally { XY.MAX.birlesim = eski; }
});

/* ---------- 12) HTML temizleyici ---------- */
test('12) Sayfa metni çıkarma doğrusal: kapanmayan etiket yığını uygulamayı kilitlemez, çıktı değişmez', () => {
  const uzun = (x) => x.repeat(Math.ceil(1.5e6 / x.length));
  for (const x of ['<', '<li ', '<br', '<title>', '<title ', '<!--', '<head ', '<nav></div>', '<script ', '<meta name="description" ']) sureli(() => W.htmlToText(uzun(x)));
  for (const x of ['<script ', '<script type="application/ld+json">']) sureli(() => W.extractLdJson(uzun(x)));
  for (const x of ['<a href="x" ', '<a href="x">', '<a href="']) sureli(() => W.findAboutLink(uzun(x), 'https://x.com/'));
  const h = '<html><head><title> Örnek &amp; Ltd </title><meta property="og:description" content="Tanıtım"><style>p{}</style></head><body><!-- gizli --><nav>Menü</nav><script>var a = "<p>betik</p>";</script><p>Birinci<br>ikinci satır</p><ul><li class="x">madde <b>bir</b></li><li>madde iki</li></ul><p>a <> b</p><a href="/hakkimizda">Hakkımızda</a></body></html>';
  assert.deepEqual(W.htmlToText(h), { title: 'Örnek & Ltd', description: 'Tanıtım', text: 'Birinci\nikinci satır\n• madde bir\n• madde iki\na <> b\nHakkımızda' });
  assert.equal(W.findAboutLink(h, 'https://x.com/'), 'https://x.com/hakkimizda');
});

/* ---------- 13–14) Model arşivi ---------- */
test('13) bzip2: 32 basamağı aşan RUNA/RUNB tekrarı taşma ya da sonsuz döngü yerine hata verir', () => {
  const blok = (tekrar) => { // tek simgeli blok: RUNA = "0", RUNB = "10", blok sonu = "11"
    const bit = [[0x42, 8], [0x5a, 8], [0x68, 8], [0x31, 8], [0x314159, 24], [0x265359, 24], [0, 32], [0, 25], [0x8000, 16], [0x4000, 16], [2, 3], [1, 15], [0, 1]]; for (let t = 0; t < 2; t++) bit.push([1, 5], [0, 1], [2, 2], [0, 1], [0, 1]);
    const t = `${bit.map(([v, n]) => v.toString(2).padStart(n, '0')).join('')}${tekrar}11${(0x177245).toString(2).padStart(24, '0')}${(0x385090).toString(2).padStart(24, '0')}${'0'.repeat(48)}`; return Buffer.from(t.match(/.{8}/g).map((x) => parseInt(x, 2)));
  };
  assert.equal(S.bz2Ac(blok('00')).toString(), '\x01'.repeat(3)); // 1 + 2 tekrar
  for (const x of ['0'.repeat(31), '0'.repeat(32), '0'.repeat(40), '10'.repeat(33), '0'.repeat(45)]) assert.throws(() => sureli(() => S.bz2Ac(blok(x))), /Arşiv bozuk/, x);
});

test('14) tar: eksi, işaretli, sekizli olmayan ya da arşivi aşan boyut reddedilir; imleç hep ileri gider', () => {
  const kayit = (boy, veri = 'merha') => { const b = Buffer.alloc(512); b.write('k/a.txt'); b.write(boy, 124); b.write('0', 156); return Buffer.concat([b, Buffer.from(veri), Buffer.alloc(512 - veri.length), Buffer.alloc(1024)]); };
  for (const boy of ['-0000001000', '-0000002000', '+5', '0x10', '00000000009', '5 5', '77777777777']) assert.throws(() => sureli(() => S.tarAl(kayit(boy), ['a.txt'])), /Arşiv bozuk/, boy);
  for (const boy of ['00000000005', '         5 ', '5']) assert.equal(S.tarAl(kayit(boy), ['a.txt']).get('a.txt').toString(), 'merha', boy);
});

test('Kırmızı çizgiler: yeni paket, işçi süreç, innerHTML ve eval yok; bu dosya npm test zincirinde', () => {
  const p = JSON.parse(src('package.json')); assert.deepEqual([Object.keys(p.dependencies), Object.keys(p.optionalDependencies), Object.keys(p.devDependencies)], [['electron-updater', 'exceljs'], ['sherpa-onnx-node'], ['electron', 'electron-builder', 'playwright']]);
  assert.match(p.scripts.posttest, /node test\/guvenlik\.test\.js/);
  for (const f of ['webtext.js', 'main/sesli_komut.js', 'main/desktop_agent.js', 'main/fis_ekran.js', 'renderer/beyanname_motoru.js', 'renderer/denetim.js', 'renderer/nlp.js', 'renderer/xlsx_yaz.js', 'scripts/wake_model_indir.js']) assert.ok(!/innerHTML|\beval\(|new Function|new Worker|worker_threads/.test(src(f)), f);
});
