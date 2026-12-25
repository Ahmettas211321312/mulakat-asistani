// Ekran & Finans Stüdyosu testleri: sektör yevmiyeleri, finans şablonları, gerçek .xlsx, SVG grafik, istek gövdesi, denetim
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ExcelJS = require('exceljs');
const SEK = require('../renderer/tr_sektor_yevmiye.js');
const FIN = require('../renderer/finans.js');
const DEN = require('../renderer/denetim.js');
const GR = require('../renderer/grafik.js');
const XY = require('../renderer/xlsx_yaz.js');
const ST = require('../renderer/studyo.js');

const src = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n'); // Windows'ta git CRLF yazabilir
let passed = 0; let failed = 0; const queue = [];
const test = (n, f) => queue.push([n, f]); const title = (t) => queue.push([t]);
const yakin = (a, b, e = 0.011) => assert.ok(Math.abs(a - b) <= e, `${a} ≈ ${b}`);
const oz = (r, ad) => r.ozet.find((x) => x.ad === ad).v;
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

title('Canlı mülakat hattından yalıtım');
test('sektör kütüphanesi canlı istemlere girmez; canlı ayarlar aynı', () => {
  const app = src('renderer/app.js'); const oz_ = src('renderer/ozellikler.js');
  [app, oz_, src('renderer/tr_muhasebe_2026.js')].forEach((s) => assert.ok(!/SEKTOR\b\.|tr_sektor|istemBaglami|FINANS\b\.|window\.STUDYO\b/.test(s)));
  assert.ok(app.includes("thinkingConfig = { thinkingLevel: 'minimal' }") && app.includes('const MIN_OUTPUT_TOKENS = 1024;') && !/codeExecution|mediaResolution/.test(app));
  const st = src('renderer/studyo.js');
  assert.ok(!/setThinkingMode|modelCooldown|withThinking|streamWithFallback|saveCompanyHistory|sessionHistory/.test(st), 'stüdyo canlı durumlara yazmaz');
});
test('yeni dosyalarda innerHTML/eval yok; betikler index.html sonunda; kırpma penceresi CSP\'li', () => {
  ['studyo', 'finans', 'tr_sektor_yevmiye', 'denetim', 'grafik', 'xlsx_yaz', 'kirp'].forEach((f) => assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function/.test(src(`renderer/${f}.js`)), f));
  const h = src('index.html'); assert.ok(h.indexOf('renderer/studyo.js') > h.indexOf('renderer/xlsx_yaz.js') && h.indexOf('renderer/finans.js') > h.indexOf('renderer/ozellikler.js'));
  assert.ok(/img-src 'self' data: blob:/.test(h));
  const k = src('kirp.html'); assert.ok(/default-src 'none'; script-src 'self'/.test(k) && !/<script(?![^>]*src=)/.test(k) && !/\son[a-z]+="/.test(k));
});

title('Ekran analiz isteği');
const ISTEK = { gorsel: { mime: 'image/png', data: PNG }, metin: 'çöz' };
test('gövde: codeExecution + yüksek çözünürlük + yüksek düşünme + 8192; sistem talimatı aynen', () => {
  const b = ST.istekKur({ ...ISTEK, dusunme: 'high' });
  assert.deepStrictEqual(b.tools, [{ codeExecution: {} }]);
  assert.deepStrictEqual(b.generationConfig, { maxOutputTokens: 8192, mediaResolution: 'MEDIA_RESOLUTION_HIGH', thinkingConfig: { thinkingLevel: 'high' } });
  assert.strictEqual(b.contents[0].parts[0].inlineData.mimeType, 'image/png');
  const s = b.systemInstruction.parts[0].text;
  assert.ok(s.startsWith('Her türlü aritmetik, yüzde, KDV/tevkifat, kur farkı, amortisman, NBD/İVO, kredi itfa, başabaş, mutabakat ve tablo doğrulama işlemini ASLA zihinden yapma; her zaman Python codeExecution ile çalıştırıp kesin sonucu, formülünü ve adım adım açıklamasını yaz. Küçük yazılar veya sıkışık tablolar varsa önce Python ile kırpıp yakınlaştırarak oku.'));
});
const cevap = (parts, finishReason = 'STOP') => ({ ok: true, status: 200, json: { candidates: [{ content: { parts }, finishReason }] } });
test('güvenli düşüş: mediaResolution → thinking (yüksek→orta) → sonraki model → yerel doğrulama', async () => {
  const iz = [];
  const r = await ST.calistir({
    modeller: ST.modelZinciri('gemini-helium', 'gemini-3-flash-preview'), istek: ISTEK,
    gonder: async (m, b) => {
      const g = b.generationConfig; iz.push([m, !!g.mediaResolution, g.thinkingConfig && g.thinkingConfig.thinkingLevel, !!b.tools]);
      if (g.mediaResolution) return { ok: false, status: 400, hata: 'media_resolution is not supported' };
      if (g.thinkingConfig.thinkingLevel === 'high') return { ok: false, status: 400, hata: 'thinking level HIGH is not supported' };
      if (m === 'gemini-helium') return { ok: false, status: 400, hata: 'Code execution is not enabled for this model' };
      return cevap([{ text: 'tamam' }]);
    }
  });
  assert.deepStrictEqual(iz.slice(0, 4), [['gemini-helium', true, 'high', true], ['gemini-helium', false, 'high', true], ['gemini-helium', false, 'medium', true], ['gemini-3.8-flash', true, 'high', true]]);
  assert.strictEqual(r.model, 'gemini-3.8-flash');
  const y = await ST.calistir({ modeller: ['a', 'b'], istek: ISTEK, gonder: async (m, b) => (b.tools ? { ok: false, status: 400, hata: 'tools unsupported' } : cevap([{ text: 'x' }])) });
  assert.strictEqual(y.ayar.kod, false);
  await assert.rejects(() => ST.calistir({ modeller: ['a', 'b'], istek: ISTEK, gonder: async () => ({ ok: false, status: 403, hata: 'HTTP 403' }) }), /anahtarı kabul edilmedi/);
});
test('cevap 8192 sınırında kesilirse bir kez orta düşünmeyle yenilenir', async () => {
  const d = []; const r = await ST.calistir({ modeller: ['a'], istek: ISTEK, gonder: async (m, b) => { d.push(b.generationConfig.thinkingConfig.thinkingLevel); return cevap([{ text: 'x' }], d.length === 1 ? 'MAX_TOKENS' : 'STOP'); } });
  assert.deepStrictEqual(d, ['high', 'medium']); assert.strictEqual(r.kesildi, false);
});
test('yanıt: kod, çıktı, Matplotlib PNG, JSON tablo ayrıştırılır; düşünce ve görsel olmayan veri alınmaz', () => {
  const c = ST.coz(cevap([
    { thought: true, text: 'gizli' }, { executableCode: { language: 'PYTHON', code: 'print(2)' } }, { codeExecutionResult: { outcome: 'OUTCOME_OK', output: '2\n' } }, { inlineData: { mimeType: 'image/png', data: PNG } }, { inlineData: { mimeType: 'text/html', data: 'PGI+' } },
    { text: '**Sonuç** 2\n```json\n{"yevmiye":[{"fis":1,"kod":"100","ad":"Kasa","borc":"120.5","alacak":0},{"kod":"600","ad":"Satış","borc":0,"alacak":120.5}],"tablolar":[{"baslik":"T","sutunlar":[{"ad":"A","tur":"sayi"},{"ad":"B","tur":"tl"}],"satirlar":[[2,{"deger":4,"formul":"A2*2"}],[3,{"deger":7,"formul":"A3*2"}]]}]}\n```' }
  ]).json);
  assert.strictEqual(c.metin, 'Sonuç 2'); assert.deepStrictEqual(c.kodlar, [{ kod: 'print(2)', cikti: '2\n', tamam: true }]); assert.strictEqual(c.gorseller.length, 1);
  assert.ok(SEK.denge(c.veri.yevmiye).denk);
  assert.deepStrictEqual(ST.formulKontrol(c.veri.tablolar[0]), { bakilan: 2, hata: [{ hucre: 'B3', model: 7, dogru: 6 }] });
  assert.deepStrictEqual(ST.coz({}).kodlar, []);
});

title('Sektörel yevmiye');
SEK.SEKTORLER.forEach((s) => test(`${s.ad}: ${s.senaryolar.length} senaryoda her fişte Toplam Borç === Toplam Alacak (varsayılan ve küsuratlı tutar)`, () => {
  s.senaryolar.forEach((n) => [1, 1.0373, 0.9181].forEach((k) => {
    const d = Object.fromEntries(n.alanlar.map(([a, , v]) => [a, v > 100 ? Math.round(v * k * 100) / 100 : v]));
    const r = SEK.uret(s.id, n.id, d);
    assert.strictEqual(r.denge.borc, r.denge.alacak, n.id); assert.ok(r.denge.denk && r.denge.borc > 0, `${n.id} ${JSON.stringify(r.denge.fisler)}`);
    r.satirlar.forEach((x) => { assert.ok(x.ad && x.kod); if (!s.ozelPlan) assert.match(x.kod, /^\d{3}(\.\d+)?$/); });
  }));
}));
test('12 sektörün tamamı var; özel hesap planı uyarısı bankacılık-sigortada', () => { assert.strictEqual(SEK.SEKTORLER.length, 12); assert.ok(/BDDK/.test(SEK.uret('finans', 'banka').uyari)); });
test('bilinen tutarlar: pazaryeri stopajı, 4/10 tevkifat, konaklama %1', () => {
  const al = (s, n, kod, t) => SEK.uret(s, n).satirlar.find((x) => x.kod === kod)[t];
  assert.strictEqual(al('ticaret', 'pazaryeri', '193', 'borc'), 1000); assert.strictEqual(al('ticaret', 'pazaryeri', '102', 'borc'), 96200);
  assert.strictEqual(al('insaat', 'hakedis', '391', 'alacak'), 120000); assert.strictEqual(al('turizm', 'konaklama', '360', 'alacak'), 1000);
});
test('sektör algılama: net eşleşmede bulur, belirsizde boş döner', () => {
  assert.strictEqual(SEK.algila('Trendyol komisyon faturası'), 'ticaret'); assert.strictEqual(SEK.algila('EPİAŞ uzlaştırma tahakkuku'), 'enerji'); assert.strictEqual(SEK.algila('Çiftçiden müstahsil makbuzu'), 'tarim'); assert.strictEqual(SEK.algila('CIF ithalat dosyası'), 'disticaret');
  assert.strictEqual(SEK.algila('KDV nedir, yukarı yuvarla'), ''); assert.strictEqual(SEK.algila(''), '');
});
test('denge denetimi fiş bazındadır: birbirini götüren iki bozuk fiş yakalanır', () => {
  const d = SEK.denge([{ fis: '1', borc: 10, alacak: 0 }, { fis: '1', borc: 0, alacak: 9 }, { fis: '2', borc: 9, alacak: 0 }, { fis: '2', borc: 0, alacak: 10 }]);
  assert.strictEqual(d.fark, 0); assert.strictEqual(d.denk, false);
});

title('Finans şablonları (bağımsız yoldan doğrulama)');
test('kredi: taksitlerin vergili faizle bugünkü değeri anaparaya eşit; son bakiye 0', () => {
  const r = FIN.calistir('kredi', { anapara: '1.000.000', faiz: '3,5', vade: '12', kkdf: '0', bsmv: '5' }); const t = r.tablolar[1].satirlar;
  yakin(t.reduce((a, x) => a + x[1].v / Math.pow(1.03675, x[0]), 0), 1000000, 0.1); assert.strictEqual(t[11][5].v, 0); yakin(t.reduce((a, x) => a + x[4].v, 0), 1000000);
  assert.strictEqual(oz(FIN.calistir('kredi', { faiz: '0', bsmv: '0' }), 'Toplam faiz'), 0);
});
test('amortisman: toplam her yöntemde bedele eşit; azalan 2 kat/%50; binek kıst ve tavan', () => {
  const t = (p) => FIN.calistir('amortisman', p).tablolar[1].satirlar.map((x) => x[2].v);
  assert.deepStrictEqual(t({ bedel: '100.000', omur: '5' }), [20000, 20000, 20000, 20000, 20000]);
  assert.deepStrictEqual(t({ bedel: '100.000', omur: '5', yontem: 'azalan' }), [40000, 24000, 14400, 8640, 12960]);
  assert.deepStrictEqual(t({ bedel: '1.200.000', omur: '5', binek: 'vergisiz', ay: '10' }), [60000, 240000, 240000, 240000, 420000]);
  const r = FIN.calistir('amortisman', { bedel: '2.760.000', omur: '5', binek: 'vergisiz', ay: '1' }); yakin(oz(r, 'Toplam gider kabul'), 1380000); yakin(oz(r, 'Toplam KKEG'), 1380000);
});
test('NBD/İVO: İVO\'da NBD sıfır; işaret değişmezse hesaplamaz', () => {
  yakin(FIN.nbd(0.1, [-1000, 500, 400, 300, 100]), 78.8198, 0.001); const a = [-1000000, 450000, 600000, 750000]; yakin(FIN.nbd(FIN.ivo(a), a), 0, 0.01);
  assert.strictEqual(FIN.ivo([1, 2]), null); assert.throws(() => FIN.calistir('yatirim', { akislar: '100' }), /Nakit akış/);
});
test('başabaş, kur, reeskont, DuPont', () => {
  assert.strictEqual(oz(FIN.calistir('basabas'), 'Başabaş adedi (yukarı yuvarlanmış)'), 5000); assert.throws(() => FIN.calistir('basabas', { degisken: '300' }), /katkı payı negatif/);
  assert.deepStrictEqual(FIN.calistir('kur').fis.map((x) => [x.kod, x.borc, x.alacak]), [['120', 25000, 0], ['646', 0, 25000]]); assert.deepStrictEqual(FIN.calistir('kur', { yon: 'borc' }).fis.map((x) => x.kod), ['656', '320']);
  yakin(oz(FIN.calistir('reeskont', { nominal: '100.000', faiz: '36', gun: '100' }), 'Reeskont tutarı'), 9090.91); assert.throws(() => FIN.calistir('reeskont'), /faiz/);
  const d = FIN.calistir('oranlar'); yakin(oz(d, 'ROE'), oz(d, 'Net kâr marjı') * oz(d, 'Aktif devir hızı') * oz(d, 'Özkaynak çarpanı'), 1e-9);
});
test('bordro: 2026 asgari ücret neti 28.075,50; istisna Temmuz 4.537,75 ve Ağustos 5.615,10; SGK tavanı', () => {
  const t = FIN.calistir('bordro', { brut: '33.030' }).tablolar[1].satirlar; assert.ok(t.every((x) => x[10].v === 28075.5)); assert.deepStrictEqual([t[0][7].v, t[6][7].v, t[7][7].v], [4211.33, 4537.75, 5615.1]);
  assert.strictEqual(FIN.calistir('bordro', { brut: '500.000' }).tablolar[1].satirlar[0][2].v, 41617.8); yakin(FIN.gelirVergisi(5300000), 1697500); yakin(FIN.gelirVergisi(1500000), 367500); assert.throws(() => FIN.calistir('bordro', { brut: '20.000' }), /asgari/);
});
test('kıdem: tavan döneme göre, son gün dahil tam yıl, ihbar haftaları', () => {
  const k = (g, c, x = {}) => FIN.calistir('kidem', { giris: g, cikis: c, giydirilmis: '100.000', ...x });
  assert.strictEqual(k('2025-07-01', '2026-06-30').tablolar[0].satirlar[10][1].v, 64948.77); assert.strictEqual(k('2025-07-02', '2026-07-01').tablolar[0].satirlar[10][1].v, 73729.87);
  assert.strictEqual(oz(k('2026-01-02', '2026-12-31'), 'Kıdem net'), 0);
  [['2026-03-01', 2], ['2026-01-01', 4], ['2024-07-01', 6], ['2023-07-01', 6], ['2023-06-30', 8]].forEach(([g, h]) => assert.strictEqual(oz(k(g, '2026-06-30'), 'İhbar süresi'), `${h} hafta`, g));
  assert.throws(() => k('2020-01-01', '2027-03-01'), /tavanı elle/);
});
test('TFRS 16: yükümlülük sıfıra iner; ay başı ödemede ilk taksit iskonto edilmez', () => {
  ['sonu', 'basi'].forEach((zaman) => { const r = FIN.calistir('tfrs16', { zaman }); const t = r.tablolar[1].satirlar; assert.strictEqual(t[35][4].v, 0); yakin(t[35][6].v, 0, 0.01); yakin(oz(r, 'Toplam faiz gideri') + oz(r, 'Kira yükümlülüğü'), 1800000, 0.05); });
  yakin(oz(FIN.calistir('tfrs16', { zaman: 'basi', ay: '1' }), 'Kira yükümlülüğü'), 50000);
});
test('Türkçe sayı okuma', () => { [['1.234,56', 1234.56], ['1.234', 1234], ['3.5', 3.5], ['0.035', 0.035], ['%4', 4], ['(120)', -120], ['-1.000.000', -1000000], ['1,234.56', 1234.56], ['12 TL', 12]].forEach(([a, b]) => assert.strictEqual(FIN.sayi(a), b, a)); assert.ok(Number.isNaN(FIN.sayi('abc'))); });

title('Gerçek .xlsx');
const ac = async (belge) => { const wb = new ExcelJS.Workbook(); await wb.xlsx.load(await XY.yaz(ExcelJS, belge)); return wb; };
test('yevmiye: SUM, SUMIFS, XLOOKUP, IF denge hücresi; donmuş başlık, TL biçimi, sütun genişliği', async () => {
  const wb = await ac({ ad: 'x', sayfalar: XY.yevmiyeSayfalari(SEK.uret('ticaret', 'pazaryeri').satirlar) }); const w = wb.getWorksheet('Yevmiye'); const n = w.rowCount;
  assert.match(w.getCell(`D${n - 1}`).value.formula, /^ROUND\(SUM\(D2:D\d+\),2\)$/); assert.strictEqual(w.getCell(`E${n}`).value.formula, `IF(D${n}=0,"DENK","FARK VAR")`); assert.strictEqual(w.getCell(`E${n}`).value.result, 'DENK');
  assert.strictEqual(w.getCell('D2').numFmt, '#,##0.00 "TL"'); assert.strictEqual(w.views[0].ySplit, 1); assert.ok(w.getCell('A1').font.bold && w.getColumn(3).width > 20); assert.strictEqual(w.getCell('B2').value, '120.01');
  const o = wb.getWorksheet('Hesap Özeti'); assert.match(o.getCell('B2').value.formula, /^IFERROR\(_xlfn\.XLOOKUP\(/); assert.match(o.getCell('C2').value.formula, /^SUMIFS\(/);
});
test('dengesiz fişte hücre FARK VAR', async () => { const wb = await ac({ sayfalar: XY.yevmiyeSayfalari([{ kod: '100', ad: 'Kasa', borc: 10, alacak: 0 }, { kod: '600', ad: 'Satış', borc: 0, alacak: 9 }]) }); const w = wb.getWorksheet('Yevmiye'); assert.strictEqual(w.getCell(`E${w.rowCount}`).value.result, 'FARK VAR'); });
test('her şablon gerçek formüllerle yazılır (PMT, IRR, NPV, PV, DATEDIF, IF)', async () => {
  const hepsi = [];
  for (const s of FIN.SABLONLAR) { const wb = await ac({ sayfalar: FIN.calistir(s.id, s.id === 'reeskont' ? { faiz: '40' } : {}).tablolar }); let n = 0; wb.eachSheet((w) => w.eachRow((r) => r.eachCell((h) => { if (h.value && h.value.formula) { n++; hepsi.push(h.value.formula); assert.notStrictEqual(h.result, undefined, `${s.id} ${h.address}`); } }))); assert.ok(n > 0, s.id); }
  const t = hepsi.join('\n'); ['PMT(', 'IRR(', 'NPV(', 'PV(', 'DATEDIF(', 'IF(', 'SUM(', 'MIN('].forEach((f) => assert.ok(t.includes(f), f));
});
test('Matplotlib PNG ayrı sayfaya gömülür; OOXML grafik yazılmaz; PNG olmayan atlanır', async () => {
  const buf = await XY.yaz(ExcelJS, { sayfalar: [{ ad: 'T', sutunlar: [{ ad: 'A' }], satirlar: [['x']] }], gorseller: [PNG, 'PGh0bWw+'] }); const wb = new ExcelJS.Workbook(); await wb.xlsx.load(buf);
  assert.deepStrictEqual(wb.worksheets.map((w) => w.name), ['T', 'Grafik']); assert.strictEqual(wb.getWorksheet('Grafik').getImages().length, 1); assert.ok(!Buffer.from(buf).includes('xl/charts'));
});
test('formül güvenliği: dış bağlantı/komut formülü reddedilir, "=" ile başlayan metin metin kalır, CSV\'de etkisizleştirilir', async () => {
  ['HYPERLINK("http://x")', 'WEBSERVICE("http://x")', "cmd|'/c calc'!A1", '[a.xlsx]S!A1', 'CALL("x")', 'SUM(A1){'].forEach((f) => assert.strictEqual(XY.formulTemiz(f), '', f)); assert.strictEqual(XY.formulTemiz('=B2*C2'), 'B2*C2');
  const wb = await ac({ sayfalar: [{ ad: 'T', sutunlar: [{ ad: 'A' }], satirlar: [['=1+1'], [{ v: 5, f: 'HYPERLINK("http://x")' }]] }] }); const w = wb.getWorksheet('T'); assert.strictEqual(w.getCell('A2').value, '=1+1'); assert.strictEqual(w.getCell('A3').value, 5);
  assert.ok(DEN.csvYaz([{ ad: 'A' }], [['=cmd()']]).includes("'=cmd()"));
});

title('Excel/CSV denetimi');
test('mizan: denge, üst hesapta çift sayım yok, ters bakiye, mükerrer, eksik kod', () => {
  const r = DEN.denetle(DEN.csvOku('Hesap Kodu;Hesap Adı;Borç;Alacak\n100;Kasa;500,00;700,00\n120;Alıcılar;1.000,00;0\n120.01;A Ltd;1.000,00;0\n257;Bir. Amort.;0;300,00\n320;Satıcılar;0;500,00\n320;Satıcılar;0;500,00\n;Boş;10;0\nToplam;;2.510;2.000'));
  assert.strictEqual(r.tur, 'mizan'); assert.strictEqual(r.borc, 1510); assert.strictEqual(r.alacak, 2000); assert.strictEqual(r.denk, false);
  const t = r.bulgular.map((x) => x.tip); ['Borç ≠ Alacak', 'Ters bakiye', 'Olası mükerrer', 'Eksik alan', 'Toplam satırı'].forEach((x) => assert.ok(t.includes(x), x)); assert.strictEqual(t.filter((x) => x === 'Ters bakiye').length, 1, '257 ters sayılmaz');
  assert.strictEqual(r.tablolar[2].satirlar.length, 7, 'satır silinmez');
});
test('muavin: dengesiz fiş; ekstre: bakiye zinciri ve ters sıralı ekstre', () => {
  const m = DEN.denetle([['Tarih', 'Fiş No', 'Hesap Kodu', 'Borç', 'Alacak'], ['01.12.2026', '1', '100', 100, 0], ['01.12.2026', '1', '600', 0, 100], ['02.12.2026', '2', '770', 50, 0], ['02.12.2026', '2', '320', 0, 40]]); assert.deepStrictEqual(m.bulgular.filter((x) => x.tip === 'Fiş dengesiz').map((x) => x.satir), [4]);
  const e = [['Tarih', 'Açıklama', 'Tutar', 'Bakiye'], ['01.12.2026', 'a', 100, 1100], ['02.12.2026', 'b', -50, 1050], ['03.12.2026', 'c', 20, 1070]]; const zin = (x) => DEN.denetle(x).bulgular.filter((b) => b.tip === 'Bakiye zinciri kopuk').length;
  assert.strictEqual(zin(e), 0); assert.strictEqual(zin([e[0], e[3], e[2], e[1]]), 0); assert.strictEqual(zin([e[0], e[1], e[3]]), 1);
});
test('xlsx yükle → denetle → özet xlsx indir; .xls ve bozuk dosyada anlaşılır hata', async () => {
  const buf = await XY.yaz(ExcelJS, { sayfalar: [{ ad: 'Mizan', sutunlar: [{ ad: 'Hesap Kodu', tur: 'metin' }, { ad: 'Borç', tur: 'tl' }, { ad: 'Alacak', tur: 'tl' }], satirlar: [['100', 50, 0], ['500', 0, { v: 50, f: 'B2' }]] }] });
  const s = await XY.oku(ExcelJS, new Uint8Array(buf)); const r = DEN.denetle(s[0].satirlar, 'a.xlsx'); assert.strictEqual(r.denk, true); assert.ok((await XY.yaz(ExcelJS, { sayfalar: r.tablolar })).byteLength > 3000);
  await assert.rejects(() => XY.oku(ExcelJS, new Uint8Array([1, 2, 3, 4])), /\.xlsx değil/); await assert.rejects(() => XY.oku(ExcelJS, new Uint8Array([0x50, 0x4b, 3, 4, 0])), /açılamadı/); assert.throws(() => DEN.denetle([['a', 'b'], [1, 2]]), /Başlık/);
});
test('windows-1254 CSV Türkçe harfleri bozmaz', () => { assert.strictEqual(DEN.metinCoz(new Uint8Array([0xDE, 0xFD, 0xF0])), 'Şığ'); });

title('SVG grafik');
function sahteDoc() { const yap = (t) => ({ t, a: {}, c: [], style: {}, setAttribute(k, v) { this.a[k] = v; }, appendChild(x) { this.c.push(x); return x; }, removeChild(x) { this.c.splice(this.c.indexOf(x), 1); }, get firstChild() { return this.c[0]; }, addEventListener(o, f) { (this.o = this.o || {})[o] = f; }, get childNodes() { return this.c; } }); return { createElement: yap, createElementNS: (n, t) => { assert.strictEqual(n, 'http://www.w3.org/2000/svg'); return yap(t); }, createTextNode: (x) => ({ x, c: [], a: {} }) }; }
const bul = (e, f, o = []) => { if (f(e)) o.push(e); (e.c || []).forEach((x) => bul(x, f, o)); return o; }; const sinif = (k, s) => bul(k, (e) => e.a && e.a.class === s);
test('sütun, çizgi, pasta çizilir; koordinatlar sayı; göstergeyle seri gizlenir, renk değişmez', () => {
  const v = { etiketler: ['Oca', 'Şub', 'Mar'], seriler: [{ ad: 'A', degerler: [10, -5, 0] }, { ad: 'B', degerler: [3, null, 8] }] };
  const s = GR.ciz({ tur: 'sutun', ...v }, sahteDoc()); assert.strictEqual(sinif(s, 'gr-sutun').length, 5);
  const [, b] = bul(s, (e) => e.t === 'button'); const [a] = bul(s, (e) => e.t === 'button'); a.o.click(); assert.strictEqual(sinif(s, 'gr-sutun').length, 2); assert.ok(sinif(s, 'gr-sutun').every((x) => x.a.fill === GR.RENK[1])); b.o.click(); assert.strictEqual(sinif(s, 'gr-sutun').length, 2, 'son seri gizlenmez');
  const c = GR.ciz({ tur: 'cizgi', ...v }, sahteDoc()); assert.strictEqual(sinif(c, 'gr-cizgi').length, 2); assert.strictEqual(sinif(c, 'gr-hedef').length, 3);
  const p = GR.ciz({ tur: 'pasta', etiketler: ['x', 'y'], seriler: [{ degerler: [1, 3] }] }, sahteDoc()); assert.strictEqual(sinif(p, 'gr-dilim').length, 2);
  [s, c, p].forEach((k) => bul(k, (e) => e.a && e.a.d).forEach((e) => assert.ok(!/NaN|Infinity/.test(e.a.d))));
});
test('bozuk model verisi çizilmez, tek dilim ve tümü sıfır çökertmez', () => {
  [null, {}, { tur: 'x', etiketler: [], seriler: [] }, { tur: 'sutun', etiketler: ['a'], seriler: [{ degerler: ['x'] }] }].forEach((g) => assert.strictEqual(GR.ciz(g, sahteDoc()), null));
  assert.ok(GR.ciz({ tur: 'pasta', etiketler: ['a'], seriler: [{ degerler: [5] }] }, sahteDoc())); assert.ok(GR.ciz({ tur: 'cizgi', etiketler: ['a'], seriler: [{ degerler: [0] }] }, sahteDoc()));
});

title('Paketleme ve kanallar');
test('exceljs tek yeni paket; tarayıcı paketi kurulum dosyasına girmez; kırpma dosyaları girer; kanallar beyaz listede', () => {
  const p = JSON.parse(src('package.json')); assert.deepStrictEqual(Object.keys(p.dependencies), ['electron-updater', 'exceljs']); ['kirp.html', 'kirp-preload.js', '!node_modules/exceljs/dist/**'].forEach((f) => assert.ok(p.build.files.includes(f), f));
  const pre = src('preload.js'); const m = src('index.js'); ['crop-screen', 'xlsx-write', 'xlsx-read', 'studio-save'].forEach((k) => assert.ok(pre.includes(`'${k}'`) && m.includes(`safeHandle('${k}'`), k)); assert.ok(m.indexOf("require('exceljs')") > m.indexOf('function excelJs()'), 'exceljs tembel yüklenir');
});

test('enerji senaryoları: RES katkı payı farkı iki yönde ve santral aktifleştirme + %10 amortisman denk', () => {
  const S = require('../renderer/tr_sektor_yevmiye.js'); const e = S.SEKTORLER.find((x) => x.id === 'enerji'); const al = (id) => e.senaryolar.find((x) => x.id === id);
  const denk = (r) => [...new Set(r.map((x) => x[0]))].forEach((no) => { const t = r.filter((x) => x[0] === no).reduce((a, x) => a + (x[1] === 'B' ? x[4] : -x[4]), 0); assert.ok(Math.abs(t) < 0.011 && r.every((x) => x[4] > 0), String(t)); });
  const k = al('res_katki'); [4100000, 3900000, 4000000].forEach((f) => denk(k.fis({ mwh: 100000, birim: 40, fatura: f, kdv: 20 }))); const s = al('santral').fis({ maliyet: 50000000, omur: 10 }); denk(s); assert.ok(s.some((x) => x[2] === '257' && x[4] === 5000000));
});

(async () => {
  for (const [n, f] of queue) { if (!f) { console.log(`\n${n}`); continue; } try { await f(); passed++; console.log(`  ✓ ${n}`); } catch (e) { failed++; console.log(`  ✗ ${n}\n    ${e && e.stack}`); } }
  console.log(`\n${passed} geçti, ${failed} başarısız`); process.exit(failed ? 1 : 0);
})();
