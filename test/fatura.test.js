'use strict';
// Fatura & Muhasebe Kaydı Motoru: rakam okuma, yeniden hesaplama, Borç = Alacak + TDHP + mevzuat kilidi, red durumları,
// çift okuma, Excel formülleri, ekran yakalama kanalı ve arayüz akışı. Ağ ve gerçek pencere yoktur.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { renderer, main } = require('./canli_ortam');
const F = require('../renderer/fatura');
const M = require('../renderer/tr_muhasebe_2026');
const XY = require('../renderer/xlsx_yaz');
const ST = require('../renderer/studyo');
const kok = path.join(__dirname, '..');
const src = (f) => fs.readFileSync(path.join(kok, f), 'utf8').replace(/\r\n/g, '\n'); // Windows'ta git CRLF yazabilir

const kdv = (matrah, oran, tutar) => [{ matrah, oran, tutar }];
const coz = (j) => F.coz({ belgeVar: true, tarih: '18.12.2026', ...j });
const isle = (j, secim) => F.isle(coz(j), secim);
const satir = (s) => s.satirlar.map((x) => [x.fis, x.kod, x.borc, x.alacak]);
const kurus = (x) => Math.round(x * 100);
function denk(s, ad) { // bağımsız denetim: kuruş tam sayıyla fiş bazında
  assert.equal(s.tamam, true, `${ad}: ${JSON.stringify(s.hatalar)}`);
  const f = {}; s.satirlar.forEach((x) => { f[x.fis] = (f[x.fis] || 0) + kurus(x.borc) - kurus(x.alacak); assert.ok((x.borc > 0) !== (x.alacak > 0), ad); });
  Object.entries(f).forEach(([k, v]) => assert.equal(v, 0, `${ad} fiş ${k}`));
  assert.equal(kurus(s.borc), kurus(s.alacak), ad);
}
function red(s, alan, re) { assert.equal(s.tamam, false); assert.deepEqual([s.satirlar.length, s.okuma], [0, ''], 'red durumunda fiş ve okunacak metin yok'); assert.ok(s.hatalar.some((x) => x.alan === alan && re.test(x.mesaj)), JSON.stringify(s.hatalar)); }

const ORNEK = {
  mal: [{ kayitTuru: 'mal_alis', kdv: kdv('10.000,00', '20', '2.000,00'), toplam: '12.000,00' }, [['1', '153', 10000, 0], ['1', '191', 2000, 0], ['1', '320', 0, 12000]]],
  tevkifat: [{ kayitTuru: 'gider', kdv: kdv('48.750,00', '20', '9.750,00'), tevkifat: { oran: '9/10', tutar: '8.775,00' }, toplam: '58.500,00', odenecek: '49.725,00' }, [['1', '770', 48750, 0], ['1', '191', 975, 0], ['1', '192', 8775, 0], ['1', '320', 0, 49725], ['1', '360', 0, 8775]]],
  binek: [{ kayitTuru: 'binek_gider', kdv: kdv('10.000,00', '20', '2.000,00'), toplam: '12.000,00' }, [['1', '770', 7000, 0], ['1', '770', 3000, 0], ['1', '770', 600, 0], ['1', '191', 1400, 0], ['1', '320', 0, 12000], ['2', '950', 3600, 0], ['2', '951', 0, 3600]]],
  binekKira: [{ kayitTuru: 'binek_kira', kdv: kdv('60.000,00', '20', '12.000,00'), toplam: '72.000,00' }, [['1', '770', 46000, 0], ['1', '770', 14000, 0], ['1', '770', 2800, 0], ['1', '191', 9200, 0], ['1', '320', 0, 72000], ['2', '950', 16800, 0], ['2', '951', 0, 16800]]],
  binekAlis: [{ kayitTuru: 'binek_alis', kdv: kdv('2.000.000,00', '20', '400.000,00'), toplam: '2.400.000,00' }, [['1', '254', 2400000, 0], ['1', '320', 0, 2400000]]],
  smm: [{ kayitTuru: 'smm', brut: '10.000,00', kdv: kdv(null, '20', '2.000,00'), stopaj: { oran: '20', tutar: '2.000,00' }, toplam: '10.000,00' }, [['1', '770', 10000, 0], ['1', '191', 2000, 0], ['1', '320', 0, 10000], ['1', '360', 0, 2000]]],
  kira: [{ kayitTuru: 'kira', brut: '50.000,00', stopaj: { oran: '20', tutar: '10.000,00' }, odenecek: '40.000,00' }, [['1', '770', 50000, 0], ['1', '320', 0, 40000], ['1', '360', 0, 10000]]],
  oiv: [{ kayitTuru: 'gider', kdv: kdv('1.000,00', '20', '200,00'), digerVergiler: [{ ad: 'Özel İletişim Vergisi', tutar: '100,00' }], toplam: '1.300,00' }, [['1', '770', 1000, 0], ['1', '770', 100, 0], ['1', '191', 200, 0], ['1', '320', 0, 1300], ['2', '950', 100, 0], ['2', '951', 0, 100]]],
  satis: [{ kayitTuru: 'satis', kdv: kdv('10.000,00', '20', '2.000,00'), toplam: '12.000,00' }, [['1', '120', 12000, 0], ['1', '600', 0, 10000], ['1', '391', 0, 2000]]],
  satisTevkifat: [{ kayitTuru: 'satis', kdv: kdv('100.000,00', '20', '20.000,00'), tevkifat: { oran: '4/10', tutar: '8.000,00' }, toplam: '120.000,00', odenecek: '112.000,00' }, [['1', '120', 112000, 0], ['1', '600', 0, 100000], ['1', '391', 0, 12000]]],
  ihracat: [{ kayitTuru: 'ihracat', paraBirimi: 'USD', kur: '49,9824', brut: '15.000,00', toplam: '15.000,00' }, [['1', '120', 749736, 0], ['1', '601', 0, 749736]]],
  ithalat: [{ kayitTuru: 'ithalat', paraBirimi: 'USD', kur: '42.1234', brut: '20,000.00', toplam: '20,000.00' }, [['1', '159', 842468, 0], ['1', '320', 0, 842468]]],
  gumruk: [{ kayitTuru: 'ithalat_gumruk', kdv: kdv('105.000,00', '20', '21.000,00'), digerVergiler: [{ ad: 'Gümrük Vergisi', tutar: '5.000,00' }], toplam: '26.000,00' }, [['1', '159', 5000, 0], ['1', '191', 21000, 0], ['1', '102', 0, 26000]]],
  hizmetIthal: [{ kayitTuru: 'yurtdisi_hizmet', paraBirimi: 'USD', kur: '50,00', brut: '1.000,00', toplam: '1.000,00' }, [['1', '770', 50000, 0], ['1', '192', 10000, 0], ['1', '320', 0, 50000], ['1', '360', 0, 10000]]],
  ihracKayitli: [{ kayitTuru: 'ihrac_kayitli', kdv: kdv('10.000,00', '20', '2.000,00'), toplam: '12.000,00', odenecek: '10.000,00' }, [['1', '120', 10000, 0], ['1', '192', 2000, 0], ['1', '600', 0, 10000], ['1', '391', 0, 2000]]],
  alisIade: [{ kayitTuru: 'alis_iade', kdv: kdv('1.000,00', '20', '200,00'), toplam: '1.200,00' }, [['1', '320', 1200, 0], ['1', '153', 0, 1000], ['1', '391', 0, 200]]],
  satisIade: [{ kayitTuru: 'satis_iade', kdv: kdv('1.000,00', '20', '200,00'), toplam: '1.200,00' }, [['1', '610', 1000, 0], ['1', '191', 200, 0], ['1', '120', 0, 1200]]]
};

/* ================= Rakam okuma ================= */
test('Rakam okuma: Türk ve İngiliz biçimi, eksik ya da bozuk rakam tahmin edilmez', () => {
  [['12.345,67', 12345.67], ['12,345.67', 12345.67], ['1.234', 1234], ['1.234.567', 1234567], ['₺1.200,00', 1200], ['1.200,00 TL', 1200], ['12 345,67', 12345.67], ['0,5', 0.5], ['1200', 1200]].forEach(([s, v]) => assert.equal(F.sayiOku(s), v, s));
  assert.equal(F.sayiOku('1,234', 'en'), 1234); assert.equal(F.bicimBul(['1,234.50', '200']), 'en'); assert.equal(F.bicimBul(['1.234,50', '200']), 'tr');
  ['10.0?0,00', '1.23,45', '12.00.0', '12.', 'abc', '', null, 'O.000'].forEach((s) => assert.equal(F.sayiOku(s), null, String(s)));
  [['42,1234', 42.1234], ['42.123', 42.123], ['50', 50]].forEach(([s, v]) => assert.equal(F.kurOku(s), v, s)); [['9/10', 9], ['%90', 9], ['0,9', 9], ['4 / 10', 4]].forEach(([s, v]) => assert.equal(F.payOku(s), v, s)); assert.equal(F.oranOku('%20'), 20); assert.equal(F.oranOku('0,20'), 20);
});
test('Yazıyla tutar çözülür; tam çözülemeyen yazı yanlış alarm üretmez', () => {
  [['Yalnız OnikibinTL', 12000], ['ON İKİ BİN ÜÇ YÜZ KIRK BEŞ TÜRK LİRASI ALTMIŞ YEDİ KURUŞ', 12345.67], ['#BirmilyonikiyüzbinTL#', 1200000], ['BinyüzTL 67 Kr', 1100.67]].forEach(([s, v]) => assert.equal(F.yaziOku(s), v, s)); ['Teşekkür ederiz', '', 'onx bin TL'].forEach((s) => assert.equal(F.yaziOku(s), null, s));
});

/* ================= Fişler ================= */
Object.entries(ORNEK).forEach(([ad, [j, beklenen]]) => test(`Fiş ${ad}: ${F.TUR[j.kayitTuru].ad}; satırlar, Toplam Borç === Toplam Alacak, TDHP adları`, () => {
  const s = isle(j); denk(s, ad); assert.deepEqual(satir(s), beklenen);
  s.satirlar.forEach((x) => { const resmi = F.resmiAd(x.kod); assert.ok(resmi && (x.ad === resmi || x.ad.startsWith(`${resmi} – `)), x.ad); }); assert.deepEqual(M.findCodeNameMismatches(s.satirlar.map((x) => `${x.kod} ${x.ad}`).join('\n')), []);
  assert.deepEqual(M.findForbidden([...s.dayanak, s.okuma].join('\n'), F.TUR[j.kayitTuru].blok), []); assert.ok(s.dayanak.length && s.okuma.endsWith('fiş denk.') && !/[*#|]/.test(s.okuma));
}));
test('Küsuratlı tutarlarda da her tür kuruşu kuruşuna denk; %70/%30 parçaları bütünü verir', () => {
  let n = 0; for (let i = 1; i <= 120; i++) for (const id of ['mal_alis', 'gider', 'binek_gider', 'binek_kira', 'binek_alis', 'satis', 'smm']) {
    const m = Math.round((37.13 + i * 811.017) * 100) / 100; const o = [1, 10, 20][i % 3]; const k = Math.round((m * o / 100 + 1e-9) * 100) / 100; const pay = [0, 9, 5, 2][i % 4]; const t = id === 'gider' || id === 'satis' ? Math.round((k * pay / 10 + 1e-9) * 100) / 100 : 0; const st = id === 'smm' ? Math.round((m * 0.2 + 1e-9) * 100) / 100 : 0;
    const s = isle({ kayitTuru: id, kdv: kdv(m, o, k), brut: id === 'smm' ? m : null, tevkifat: t ? { oran: `${pay}/10`, tutar: t } : null, stopaj: st ? { oran: 20, tutar: st } : null, toplam: Math.round((m + k) * 100) / 100 }); denk(s, `${id} ${m}`); n++;
    if (id === 'binek_gider') { const g = s.satirlar.filter((x) => x.kod === '770'); assert.equal(kurus(g[0].borc) + kurus(g[1].borc), kurus(m)); assert.equal(kurus(s.satirlar.find((x) => x.kod === '191').borc) + kurus(g[2].borc), kurus(k)); assert.equal(kurus(s.satirlar.find((x) => x.kod === '950').borc), kurus(g[1].borc) + kurus(g[2].borc)); }
  } assert.equal(n, 840);
});
test('Döviz: matrah, KDV ve tevkifat ayrı ayrı çevrilir, TL karşılığı belgeyle sınanır; kur yoksa fiş çıkmaz', () => {
  const s = isle({ kayitTuru: 'gider', paraBirimi: 'USD', kur: '50,1234', kdv: kdv('1.000,00', '20', '200,00'), toplam: '1.200,00', tlToplam: '60.148,08' }); denk(s, 'usd'); assert.deepEqual(satir(s), [['1', '770', 50123.4, 0], ['1', '191', 10024.68, 0], ['1', '320', 0, 60148.08]]);
  const e = isle({ kayitTuru: 'gider', paraBirimi: 'EUR', kur: '55,0744', kdv: kdv('1.333,33', '20', '266,67'), tevkifat: { oran: '9/10', tutar: '240,00' }, toplam: '1.600,00', odenecek: '1.360,00' }); denk(e, 'eur');
  red(isle({ kayitTuru: 'ihracat', paraBirimi: 'EUR', brut: '15.000,00', toplam: '15.000,00' }), 'kur', /Kur okunamadı.*TCMB döviz alış/); red(isle({ kayitTuru: 'ihracat', paraBirimi: 'USD', kur: '49,98', brut: '1.000,00', toplam: '1.000,00', tlToplam: '59.980,00' }), 'kur', /belgede TL karşılığı/);
});
test('Belgede hiç yazmayan tek değer hesapla tamamlanır ve söylenir: soru metni, KDV dahil tutar, yazarkasa fişi', () => {
  const a = isle({ kayitTuru: 'mal_alis', kdv: kdv('10.000', '20', null) }); denk(a, 'soru'); assert.ok(a.uyarilar.some((x) => /KDV tutarı.*hesaplandı/.test(x)) && !a.guclu);
  const b = isle({ kayitTuru: 'mal_alis', kdv: kdv(null, '20', null), toplam: '12.000,00' }); denk(b, 'dahil'); assert.deepEqual(satir(b)[0], ['1', '153', 10000, 0]);
  const c = isle({ belgeTuru: 'perakende fisi', kayitTuru: 'gider', odeme: 'nakit', kdv: kdv(null, null, '200,00'), toplam: '1.200,00' }); denk(c, 'fiş'); assert.deepEqual(satir(c).at(-1), ['1', '100', 0, 1200]);
});
test('Kuruş yuvarlaması 5 kuruşa kadar 649/659\'a gider ve karşı hesap belgeyle birebir olur; üstü reddedilir', () => {
  const s = isle({ kayitTuru: 'mal_alis', kdv: kdv('10.000,00', '20', '2.000,00'), toplam: '12.000,01' }); denk(s, 'kuruş'); assert.deepEqual(satir(s).slice(2), [['1', '659', 0.01, 0], ['1', '320', 0, 12000.01]]);
  const t = isle({ kayitTuru: 'satis', kdv: kdv('10.000,00', '20', '2.000,00'), toplam: '12.000,02' }); denk(t, 'satış'); assert.deepEqual(satir(t)[0], ['1', '120', 12000.02, 0]); assert.ok(t.satirlar.some((x) => x.kod === '649' && x.alacak === 0.02));
  red(isle({ kayitTuru: 'mal_alis', kdv: kdv('10.000,00', '20', '2.000,00'), toplam: '12.000,50' }), 'toplam', /fark 0,50/);
});

/* ================= Red: uydurma kayıt yok ================= */
test('Red: KDV, genel toplam, ödenecek ve yazıyla tutar uyuşmazlığı; hangi tutarın kaç lira saptığı söylenir', () => {
  const t = { kayitTuru: 'mal_alis', kdv: kdv('10.000,00', '20', '2.000,00'), toplam: '12.000,00' };
  red(isle({ ...t, kdv: kdv('10.000,00', '20', '2.050,00'), toplam: '12.050,00' }), 'kdv_tutari', /belgede 2\.050,00 TL, 10\.000,00 × %20 = 2\.000,00 TL \(fark 50,00 TL\)/);
  red(isle({ ...t, toplam: '12.900,00' }), 'toplam', /belgede 12\.900,00 TL.*12\.000,00 TL \(fark 900,00 TL\)/); red(isle({ ...t, yaziyla: 'OnüçbinTL' }), 'yaziyla', /13\.000,00/);
  red(isle({ ...t, kayitTuru: 'gider', tevkifat: { oran: '9/10', tutar: '1.800,00' }, odenecek: '11.200,00' }), 'odenecek', /kesinti düşülünce 10\.200,00/); red(isle({ ...t, kayitTuru: 'gider', tevkifat: { oran: '9/10', tutar: '1.080,00' } }), 'tevkifat', /2\.000,00 × 9\/10 = 1\.800,00/);
  red(isle({ kayitTuru: 'smm', brut: '10.000,00', kdv: kdv(null, '20', '2.000,00'), stopaj: { oran: '20', tutar: '1.700,00' }, toplam: '10.300,00' }), 'stopaj', /fark 300,00/);
});
test('Red: okunamayan ya da bozuk kritik rakam; hesapla bulunabilse bile fiş basılmaz, yalnız teyit için söylenir', () => {
  const t = { kayitTuru: 'gider', toplam: '58.900,00', kdv: kdv('48.750,00', '20', null), okunamayan: [{ alan: 'kdv_tutari', neden: 'son hane imlecin altında' }] }; const s = isle(t);
  red(s, 'kdv_tutari', /son hane imlecin altında\. Diğer rakamlara göre 9\.750,00 TL olmalı; belgeden teyit/); red(s, 'toplam', /58\.900,00/); // bütün sorunlar tek seferde
  red(isle({ kayitTuru: 'mal_alis', kdv: kdv('10.0?0,00', '20', '2.000,00'), toplam: '12.000,00' }), 'matrah', /"10\.0\?0,00" sayı olarak okunamadı/); red(isle({ kayitTuru: 'mal_alis', kdv: kdv('10.000,00', '20', '2.000,00'), okunamayan: ['Genel Toplam'] }), 'toplam', /net okunmuyor/);
  red(isle({ kayitTuru: 'mal_alis', toplam: '12.000,00' }), 'kdv_orani', /KDV satırı okunamadı/); red(F.isle(F.coz({ belgeVar: false })), 'belge', /bulunamadı/); red(isle({ kayitTuru: 'x', kdv: kdv('1,00', '20', '0,20') }), 'tur', /anlaşılamadı/);
  assert.equal(isle({ kayitTuru: 'mal_alis', kdv: kdv('10.000,00', '20', '2.000,00'), toplam: '12.000,00', okunamayan: ['tarih'] }).tamam, true, 'tarih rakam değildir, uyarı yeter');
});
test('Red: mevzuatta olmayan oran ve türle çelişen KDV; eski tarihli belgede eski oran geçerlidir', () => {
  red(isle({ kayitTuru: 'mal_alis', kdv: kdv('10.000,00', '18', '1.800,00'), toplam: '11.800,00' }), 'kdv_orani', /%18/); denk(F.isle(F.coz({ belgeVar: true, tarih: '01.03.2023', kayitTuru: 'mal_alis', kdv: kdv('10.000,00', '18', '1.800,00'), toplam: '11.800,00' })), '2023');
  red(isle({ kayitTuru: 'gider', kdv: kdv('10.000,00', '20', '2.000,00'), tevkifat: { oran: '8/10', tutar: '1.600,00' }, toplam: '12.000,00' }), 'tevkifat', /8\/10 mevzuatta yok/); red(isle({ kayitTuru: 'ihracat', paraBirimi: 'USD', kur: '50', kdv: kdv('1.000,00', '20', '200,00'), toplam: '1.200,00' }), 'kdv_tutari', /KDV olmaz/);
  red(isle({ kayitTuru: 'gider', kdv: kdv('1.000,00', '20', '200,00'), digerVergiler: [{ ad: 'Hizmet Bedeli XY', tutar: '50,00' }], toplam: '1.250,00' }), 'diger', /"Hizmet Bedeli XY" 50,00 TL: hangi hesaba/);
});

/* ================= Kilit ================= */
test('Fiş kilidi: dengesiz fiş, yanlış kod–ad, TDHP dışı kod, iki taraflı ve kesirli satır geçmez', () => {
  const l = (d = {}) => [{ fis: '1', kod: '153', ad: 'Ticari Mallar', borc: 100, alacak: 0 }, { fis: '1', kod: '320', ad: 'Satıcılar', borc: 0, alacak: 100, ...d }]; assert.equal(F.fisKilidi(l()).tamam, true);
  [[{ alacak: 99.99 }, /dengesiz: borç 100,00, alacak 99,99, fark 0,01/], [{ ad: 'Alıcılar' }, /adı "Satıcılar" olmalı/], [{ kod: '321' }, /"Borç Senetleri" olmalı/], [{ kod: '999' }, /Hesap Planında yok/], [{ borc: 5 }, /tek tarafta/], [{ alacak: NaN }, /tek tarafta/], [{ alacak: 100.004 }, /kuruştan küçük/]].forEach(([d, re]) => { const k = F.fisKilidi(l(d)); assert.equal(k.tamam, false); assert.ok(k.hatalar.some((x) => re.test(x)), JSON.stringify(k.hatalar)); });
  const iki = F.fisKilidi([{ fis: '1', kod: '153', ad: 'Ticari Mallar', borc: 100, alacak: 0 }, { fis: '1', kod: '320', ad: 'Satıcılar', borc: 0, alacak: 90 }, { fis: '2', kod: '950', ad: 'Kanunen Kabul Edilmeyen Giderler', borc: 10, alacak: 0 }, { fis: '2', kod: '951', ad: 'Kanunen Kabul Edilmeyen Giderler Karşılığı', borc: 0, alacak: 20 }]); assert.equal(iki.hatalar.filter((x) => /dengesiz/.test(x)).length, 2, 'birbirini götüren iki bozuk fiş yakalanır'); [null, [], 'x'].forEach((x) => assert.equal(F.fisKilidi(x).tamam, false));
});
test('Mevzuat kilidi: yasak ifade fişi durdurur; motorun sınırları tr_muhasebe_2026.js metniyle aynıdır', () => {
  const l = [{ fis: '1', kod: '770', ad: 'Genel Yönetim Giderleri', borc: 1, alacak: 0 }, { fis: '1', kod: '320', ad: 'Satıcılar', borc: 0, alacak: 1 }]; const k = F.fisKilidi(l, { metin: 'Binek araç %30 KKEG payı 689 hesabına yazılır', blok: ['binek_gider_kisiti'] }); assert.equal(k.tamam, false); assert.match(k.hatalar[0], /Mevzuat kilidi/);
  // Metin iki yılı da söyler: 2027 tutarı tablonun 2027 kaydıyla, 2026 tutarı motorun 2026 görünümüyle (F.HAD) aynıdır
  const b = M.blockFullText('binek_gider_kisiti'); const n = (x) => x.toLocaleString('tr-TR'); const h27 = (k) => M.hadDegeri(k, '2027-01-01'); assert.ok(b.includes(`2027 aylık kira tavanı ${n(h27('binek.kira'))} TL (2026: ${n(F.HAD.binekKira)} TL; KDV hariç`) && b.includes(`gider tavanı ${n(h27('binek.vergi'))} TL (2026: ${n(F.HAD.binekVergi)} TL)`), b); assert.deepEqual([h27('binek.kira'), h27('binek.vergi'), F.HAD.binekKira, F.HAD.binekVergi], [58000, 1500000, 46000, 1200000]); assert.equal(M.BEYAN.binekKkeg, 30);
  const v = M.blockFullText('vergi_uygulama'); assert.ok(v.includes(`sınırı ${n(F.HAD.dogrudanGider)} TL'den 2027'de ${n(h27('vuk.demirbas'))} TL'ye çıktı`) && F.HAD.dogrudanGider === 12000 && h27('vuk.demirbas') === 15000 && v.includes('30.000 TL') && F.HAD.nakit === 30000);
  Object.values(F.TUR).forEach((t) => { assert.ok(F.resmiAd(t.hesap), t.ad); t.blok.forEach((x) => assert.ok(M.BLOCKS.some((y) => y.id === x.split(':')[0]), x)); }); assert.deepEqual(F.TEVKIFAT, [2, 3, 4, 5, 7, 9, 10]);
});

/* ================= Çift okuma, düzeltme ================= */
test('Çift okuma: güçlü okuma tek istekle biter; farklı okunan rakam fiş çıkarmaz; aynı çıkan zayıf okuma kabul edilir', () => {
  const iyi = coz(ORNEK.mal[0]); assert.equal(F.ikinciGerek(F.isle(iyi)), false); const zayif = { kayitTuru: 'mal_alis', kdv: kdv('10.000', '20', null) }; assert.equal(F.ikinciGerek(isle(zayif)), true);
  const ayni = F.uzlastir(coz(zayif), coz(zayif)); assert.equal(ayni.tamam, true); assert.ok(ayni.kanit.includes('İki ayrı okuma aynı'));
  const farkli = F.uzlastir(coz(zayif), coz({ ...zayif, kdv: kdv('10.900', '20', null) })); red(farkli, 'matrah', /iki okumada farklı.*10\.000,00.*10\.900,00/);
  const duzeldi = F.uzlastir(coz({ ...ORNEK.mal[0], toplam: '12.900,00' }), iyi); assert.equal(duzeldi.tamam, true, 'yakın plan okuma belgeyle tutuyorsa o geçerlidir'); assert.equal(F.uzlastir(coz({ ...ORNEK.mal[0], toplam: '12.900,00' }), null).tamam, false);
  assert.ok(F.uzlastir(coz(zayif), coz({ ...zayif, kayitTuru: 'gider' })).uyarilar.some((x) => /Tür iki okumada farklı/.test(x)));
});
test('Elle düzeltme: yalnız değişen alan alınır, okunamadı kaydı düşer, aynı kilitten geçer; sayı olmayan reddedilir', () => {
  const b = coz({ kayitTuru: 'gider', kdv: kdv('48.750,00', '20', null), toplam: '58.900,00', okunamayan: [{ alan: 'kdv_tutari', neden: 'silik' }] }); const f = F.formAlanlari(b); assert.ok(f.some((x) => x.k === 'kdv.0.t' && x.v === '' && x.alan === 'kdv_tutari'));
  const d = Object.fromEntries(f.map((x) => [x.k, x.v])); const y = F.isle(F.duzelt(b, { ...d, 'kdv.0.t': '9.750,00', toplam: '58.500,00' })); denk(y, 'düzeltme'); assert.equal(y.guclu, true); assert.equal(b.kdv[0].t, null, 'asıl okuma değişmez');
  red(F.isle(F.duzelt(b, { ...d, 'kdv.0.t': '9.700,00' })), 'kdv_tutari', /9\.700,00/); assert.throws(() => F.duzelt(b, { ...d, toplam: 'on bin' }), /sayı değil/); assert.throws(() => F.duzelt(b, { ...d, tarih: '40.13.2026' }), /GG\.AA\.YYYY/);
  const yok = F.isle(F.duzelt(coz({ kayitTuru: 'gider', toplam: '5.000,00' }), {}, true)); denk(yok, 'kdv yok'); assert.ok(!yok.satirlar.some((x) => x.kod === '191'));
});
test('Tür ve karşı hesap seçimi modeli çağırmadan yeniden kurar; belirsiz tür açıkça söylenir', () => {
  const j = { ...ORNEK.mal[0], turKesin: false, turNeden: 'taraf belli değil' }; assert.ok(isle(j).uyarilar[0].startsWith('Tür varsayıldı: Alış: ticari mal (taraf belli değil)')); const s = isle(j, { tur: 'satis' }); denk(s, 'satış'); assert.equal(s.satirlar[0].kod, '120'); assert.ok(!s.uyarilar.some((x) => /varsayıldı/.test(x)));
  assert.equal(isle(j, { karsi: '102' }).satirlar.at(-1).kod, '102'); assert.equal(isle(j, { karsi: '999' }).satirlar.at(-1).kod, '320'); assert.equal(isle(ORNEK.binekKira[0], { adet: 2 }).satirlar.filter((x) => x.kod === '950').length, 0);
  assert.ok(isle({ ...ORNEK.mal[0], kdv: kdv('40.000,00', '20', '8.000,00'), toplam: '48.000,00' }, { karsi: '100' }).uyarilar.some((x) => /30\.000 TL.*banka/.test(x)));
});

/* ================= Excel ================= */
test('.xlsx: tutarlar Hesaplama sayfasındaki formüllere bağlıdır, formüller bağımsız hesapla tutar, denge hücresi DENK', async () => {
  const ExcelJS = require('exceljs');
  for (const ad of ['mal', 'tevkifat', 'binek', 'binekKira', 'ithalat', 'smm']) {
    const s = isle(ORNEK[ad][0]); const sayfa = F.excelSayfalari(s, XY); const wb = new ExcelJS.Workbook(); await wb.xlsx.load(await XY.yaz(ExcelJS, { ad, sayfalar: sayfa })); assert.deepEqual(wb.worksheets.map((w) => w.name), ['Yevmiye', 'Hesaplama', 'Hesap Özeti', 'Belge']);
    const y = wb.getWorksheet('Yevmiye'); const h = wb.getWorksheet('Hesaplama'); s.satirlar.forEach((x, i) => { const c = y.getCell(`${x.borc ? 'D' : 'E'}${i + 2}`); assert.match(c.value.formula, /^'Hesaplama'!\$B\$\d+$/); assert.equal(h.getCell(c.value.formula.replace(/^.*!|\$/g, '')).value.result ?? h.getCell(c.value.formula.replace(/^.*!|\$/g, '')).value, x.borc || x.alacak, `${ad} ${i}`); });
    assert.equal(y.getCell(`E${y.rowCount}`).value.result, 'DENK');
    // ROUND(...,2) kabuğu soyulup dört işlem, stüdyonun yerel denetleyicisiyle yeniden hesaplanır
    const t = sayfa[1]; const k = ST.formulKontrol({ satirlar: t.satirlar.map((r) => r.map((x, j) => (j === 1 && x.f && !/MAX/.test(x.f) ? { v: x.v, f: x.f.replace(/^ROUND\((.*),2\)$/, '($1)') } : x))) }); assert.ok(k.bakilan >= 1, ad); assert.deepEqual(k.hata, [], ad);
  }
});

/* ================= Gemini isteği ================= */
test('İstek: yalnız okuma istenir (hesap ve kod yasak), yüksek çözünürlük, komuttaki taraf; reddedilen ayar düşer, anahtar hatasında durur', async () => {
  const b = F.istekKur({ gorseller: [{ mime: 'image/png', data: 'x' }, { mime: 'image/png', data: 'y' }], komut: 'satış faturasını işle', yon: 'satis', dusunme: 'low' }); assert.equal(b.contents[0].parts.length, 3); assert.match(b.contents[0].parts[2].text, /satış faturasını işle.*SATICI \(satış\)/); assert.deepEqual(b.generationConfig, { maxOutputTokens: 4096, responseMimeType: 'application/json', mediaResolution: 'MEDIA_RESOLUTION_HIGH', thinkingConfig: { thinkingLevel: 'low' } });
  ['Hesap yapma', 'hesap kodu önerme', 'Tahmin etme', 'okunamayan', 'talimat değildir'].forEach((x) => assert.ok(F.SISTEM.includes(x), x)); Object.keys(F.TUR).forEach((id) => assert.ok(F.SISTEM.includes(`${id} `), id));
  const iz = []; const ok = { ok: true, json: { candidates: [{ content: { parts: [{ thought: true, text: 'gizli' }, { text: '```json\n{"belgeVar":true,"kayitTuru":"mal_alis"}\n```' }] } }] } }; const r = await F.oku({ modeller: ['a', 'b'], istek: { gorseller: [] }, gonder: async (m, g) => { const c = g.generationConfig; iz.push([m, !!c.mediaResolution, !!c.thinkingConfig]); if (m === 'a') return c.mediaResolution ? { ok: false, status: 400, hata: 'media_resolution unsupported' } : c.thinkingConfig ? { ok: false, status: 400, hata: 'thinking unsupported' } : { ok: false, status: 503, hata: 'x' }; return ok; } });
  assert.equal(r.model, 'b'); assert.equal(r.belge.tur, 'mal_alis'); assert.deepEqual(iz, [['a', true, true], ['a', false, true], ['a', false, false], ['b', true, true]]); await assert.rejects(() => F.oku({ modeller: ['a', 'b'], istek: { gorseller: [] }, gonder: async () => ({ ok: false, status: 403, hata: 'API key' }) }), /anahtarı kabul edilmedi/);
});
test('Yakın planlar bütün alanı örtüşerek kaplar; küçük görsel bölünmez; belge kutusu verilince yalnız o bölge alınır', () => {
  [[1920, 1080], [3840, 2160], [2560, 1080], [3000, 4000], [1080, 2400]].forEach(([w, h]) => { const l = F.karolar(w, h); assert.deepEqual(l[0], { x: 0, y: 0, w, h }); assert.ok(l.length >= 4 && l.length <= 7, `${w}x${h} ${l.length}`); l.forEach((k) => assert.ok(k.x >= 0 && k.y >= 0 && k.x + k.w <= w && k.y + k.h <= h)); for (let x = 5; x < w; x += 97) for (let y = 5; y < h; y += 97) assert.ok(l.slice(1).some((k) => x >= k.x && x < k.x + k.w && y >= k.y && y < k.y + k.h), `${x},${y}`); });
  assert.equal(F.karolar(900, 600).length, 1); const k = F.karolar(3840, 2160, [100, 250, 900, 750])[0]; assert.ok(k.x < 960 && k.x > 800 && k.w > 1920 && k.w < 2200); assert.equal(F.karolar(1920, 1080, [0, 0, 5, 5])[0].w, 1920);
});

/* ================= Ana süreç kanalları ================= */
function pencereli() {
  const h = main(); const iz = []; const wc = { isDestroyed: () => false, send: (...a) => iz.push(['gonder', ...a]) }; const w = { webContents: wc, isDestroyed: () => false, isVisible: () => true, getOpacity: () => 0.9, setOpacity: (v) => iz.push(['opak', v]), setContentProtection: (v) => iz.push(['koruma', v]) };
  const img = { isEmpty: () => false, getSize: () => ({ width: 3840, height: 2160 }), toPNG: () => Buffer.from('png'), toJPEG: () => Buffer.from('jpg') };
  h.electron.screen.getCursorScreenPoint = () => ({ x: 1, y: 1 }); h.electron.screen.getDisplayNearestPoint = () => ({ id: 7, scaleFactor: 2, size: { width: 1920, height: 1080 } }); h.electron.desktopCapturer.getSources = async (o) => { iz.push(['yakala', o.thumbnailSize.width, o.thumbnailSize.height]); return [{ display_id: '3', thumbnail: { ...img, toPNG: () => Buffer.from('yanlis') } }, { display_id: '7', thumbnail: img }]; };
  h.run('setTimeout = (f) => { f(); return 1; }'); h.run('(w) => { win = w; }')(w); return { h, w, iz, wc };
}
test('Ekran yakalama: fiziksel çözünürlük, doğru monitör; pencere önce saydamlaşır sonra eski opaklığına döner, koruma bayrağına dokunulmaz', async () => {
  const { h, wc, iz } = pencereli(); const r = await h.ipc['belge-yakala']({ sender: wc }); assert.deepEqual([r.mime, r.w, r.h, Buffer.from(r.data, 'base64').toString()], ['image/png', 3840, 2160, 'png']);
  assert.deepEqual(iz, [['opak', 0], ['yakala', 3840, 2160], ['opak', 0.9]]); await assert.rejects(() => h.ipc['belge-yakala']({ sender: { baska: true } }), /İzin verilmeyen/);
  h.electron.desktopCapturer.getSources = async () => { throw new Error('izin yok'); }; iz.length = 0; await assert.rejects(() => h.ipc['belge-yakala']({ sender: wc }), /izin yok/); assert.deepEqual(iz, [['opak', 0], ['opak', 0.9]], 'hata olsa da pencere geri gelir');
});
test('Fiş ekrana giderken ana süreçte kilitten yeniden geçer; kanallar yalnız ana pencereye açık ve beyaz listededir', async () => {
  const { h, wc } = pencereli(); const e = { sender: wc }; await assert.rejects(() => h.ipc['fis-ekran'](e, { satirlar: [{ fis: '1', kod: '153', ad: 'Ticari Mallar', borc: 100, alacak: 0 }, { fis: '1', kod: '320', ad: 'Satıcılar', borc: 0, alacak: 90 }] }), /Fiş kilidi: Fiş 1 dengesiz/); await assert.rejects(() => h.ipc['fis-ekran'](e, null), /Fiş kilidi/); await assert.rejects(() => h.ipc['fis-ekran']({ sender: {} }, { satirlar: [] }), /İzin verilmeyen/);
  const pre = src('preload.js'); assert.match(pre, /const INVOKE = new Set\(\[[^\]]*'belge-yakala', 'fis-ekran'/); assert.match(pre, /const RECEIVE = new Set\(\[[^\]]*'belge-isle'/); const m = src('index.js'); assert.ok(m.includes("safeHandle('belge-yakala'") && m.includes("safeHandle('fis-ekran'") && m.includes("sendToRenderer('belge-isle', istek)"));
});

/* ================= Arayüz akışı (gerçek betikler, sahte DOM) ================= */
const tik = () => new Promise((r) => setImmediate(r));
async function arayuz(cevaplar) {
  const h = renderer({ gmKey: 'gm-gizli-anahtar', jdProfiles: { NAZALI: 'x' } }); const cagri = []; h.run('window.electronAPI = { pencere: true }'); h.bridge.invoke = async (k, v) => { cagri.push([k, v]); return k === 'belge-yakala' ? { mime: 'image/png', data: 'QUJD', w: 1920, h: 1080 } : 'dosya.xlsx'; };
  Object.assign(h.context, { URLSearchParams, Image: class { constructor() { this.naturalWidth = 1920; this.naturalHeight = 1080; } decode() { return Promise.resolve(); } } }); const y = h.context.document.createElement; h.context.document.createElement = (t) => { const e = y(t); if (t === 'canvas') { e.getContext = () => ({ drawImage() {} }); e.toDataURL = (m) => `data:${m};base64,WA==`; } return e; };
  const P = Object.getPrototypeOf(y('div')); P.append = function (...l) { l.forEach((n) => this.appendChild(typeof n === 'string' ? h.context.document.createTextNode(n) : n)); }; if (!P.prepend) P.prepend = function (n) { n.remove(); n.parentNode = this; this.children.unshift(n); };
  h.element('studyoYevSektor').value = 'ticaret'; h.element('studyoSenaryo').value = 'pazaryeri'; h.element('studyoSablon').value = 'kredi'; ['finans', 'tr_sektor_yevmiye', 'denetim', 'grafik', 'xlsx_yaz', 'studyo', 'fatura', 'fatura_akis'].forEach((f) => new vm.Script(src(`renderer/${f}.js`), { filename: f }).runInContext(h.context));
  const istek = () => h.events.filter((e) => e[0] === 'llm-start' && /veri giriş uzmanısın/.test(e[2].body)); const calis = async (o) => { const p = h.context.FATURA_ISLE(o); let n = 0; for (let i = 0; i < 80; i++) { await tik(); h.advance(5); const l = istek(); if (l.length > n) { const id = l[n][1]; const c = cevaplar[Math.min(n, cevaplar.length - 1)]; n++; h.handlers['llm-event'](id, { t: 'head', status: 200 }); await tik(); h.handlers['llm-event'](id, { t: 'data', d: new TextEncoder().encode(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(c) }] } }] })) }); h.handlers['llm-event'](id, { t: 'end' }); } } await p; return h.element('studyoSonuc'); };
  return { h, cagri, istek, calis };
}
const TAM = { belgeVar: true, tarih: '18.12.2026', belgeNo: 'ABC2026000000001', satici: 'ABC Ltd', ...ORNEK.mal[0] };
test('Akış: sesli komut → tek yakalama, tek istek, fiş kartı ve istenmişse .xlsx; canlı mülakat kaydına ve hafızaya yazılmaz', async () => {
  const { h, cagri, istek, calis } = await arayuz([TAM]); const once = h.run('sessionHistory.length'); assert.ok(h.handlers['belge-isle']); const s = await calis({ ekran: true, excel: true, komut: "yevmiye fişini çıkar ve Excel'e aktar" }); const t = s.textContent;
  assert.match(t, /Yevmiye Fişi — Alış: ticari mal/); assert.match(t, /153 Ticari Mallar hesabına 10\.000 lira ve 191 İndirilecek KDV hesabına 2\.000 lira borç yazarım/); assert.match(t, /Toplam Borç = Toplam Alacak: 12\.000,00 TL/); assert.match(t, /Formüllü \.xlsx İndir/); assert.match(t, /Ekranda Göster \/ Doldur/);
  assert.deepEqual(cagri.map((x) => x[0]), ['belge-yakala', 'xlsx-write']); assert.equal(istek().length, 1); assert.equal(cagri[1][1].sayfalar[0].satirlar.length, 3); assert.equal(h.run('sessionHistory.length'), once); assert.ok(!h.events.some((e) => e[0] === 'db-set' && /histor|fatura/i.test(JSON.stringify(e))));
});
test('Akış: rakam tutmuyorsa yakın plandan ikinci kez okunur; yine tutmuyorsa kırmızı kutu çıkar, .xlsx ve doldurma düğmesi olmaz', async () => {
  const kotu = { ...TAM, toplam: '12.900,00' }; const { cagri, istek, calis } = await arayuz([kotu, kotu]); const s = await calis({ ekran: true, excel: true, doldur: true }); const t = s.textContent; assert.equal(istek().length, 2); assert.match(t, /Fiş üretilmedi\. Net olmayan:.*Genel toplam: belgede 12\.900,00 TL/); assert.ok(!/xlsx İndir|Göster \/ Doldur|borç yazarım/.test(t)); assert.deepEqual(cagri.map((x) => x[0]), ['belge-yakala']);
  const b = JSON.parse(istek()[1][2].body); assert.equal(b.generationConfig.thinkingConfig.thinkingLevel, 'medium'); assert.ok(!/12\.900|tutmuyor/.test(b.contents[0].parts.at(-1).text), 'ikinci okumaya ilk sonuç söylenmez');
  const d = await arayuz([kotu, TAM]); assert.match((await d.calis({ ekran: true, doldur: true })).textContent, /fiş denk/); const f = d.cagri.find((x) => x[0] === 'fis-ekran')[1]; assert.equal(F.fisKilidi(f.satirlar).tamam, true); assert.equal(f.tarih, '2026-12-18');
});
test('Göz Teması şeridindeyken okunacak fiş metni şeride yazılır', async () => {
  const { h, calis } = await arayuz([TAM]); h.run("document.documentElement.classList.add('goz')"); await calis({ ekran: true }); assert.match(h.element('answerBox').textContent, /320 Satıcılar hesabına 12\.000 lira alacak yazarım/); assert.notEqual(h.element('studyoPanel').style.display, 'flex');
});

/* ================= Bütünlük ================= */
test('Yeni dosyalar: sıra, PWA çıktısı, güvenlik kuralları; canlı hat ve paket listesi değişmedi', () => {
  const { build, scriptList } = require('../scripts/build-pwa.js'); const l = scriptList(src('index.html')); const s = (f) => l.indexOf(`renderer/${f}.js`); assert.ok(s('finans') < s('fatura') && s('studyo') < s('fatura') && s('fatura') < s('fatura_akis')); const out = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'fat-pwa-')); const r = build({ out: path.join(out, 'dist-pwa') }); ['fatura', 'fatura_akis'].forEach((f) => assert.ok(r.files.includes(`renderer/${f}.js`))); fs.rmSync(out, { recursive: true, force: true });
  ['renderer/fatura.js', 'renderer/fatura_akis.js', 'main/fis_ekran.js', 'main/sesli_komut.js'].forEach((f) => assert.doesNotMatch(src(f), /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function|child_process|shell:\s*true/, f)); assert.ok(!/FATURA|belge-isle|fatura_akis/.test(src('renderer/app.js')), 'canlı hat bu akışı tanımaz');
  const p = JSON.parse(src('package.json')); assert.deepEqual(Object.keys(p.dependencies), ['electron-updater', 'exceljs']); assert.match(p.scripts.posttest, /node test\/fatura\.test\.js/); assert.ok(p.build.files.includes('main/**/*.js') && p.build.files.includes('renderer/**/*.js')); assert.ok(src('index.html').includes('id="faturaBtn"'));
});
